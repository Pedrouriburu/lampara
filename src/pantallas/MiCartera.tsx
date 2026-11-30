// Pantalla "Mi cartera": subir los reportes de Inviu y ver las posiciones reales.
//
// Inviu no tiene API, así que los datos entran por los dos Excel que exporta:
// Reportes > Portfolio (tenencias) y Reportes > Cuenta corriente (movimientos).
// El archivo se lee acá, en el navegador: a la base suben solo las filas leídas.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { normalizarEscenarios } from '../acciones/calculo'
import { ESCENARIOS_RESPALDO } from '../acciones/escenarios'
import { concentracion, palancaDominante, resultadoPosiciones } from '../acciones/posiciones'
import { accionDe } from '../acciones/universo'
import { BarraDivergente, claseSigno, MarcaEjemplo } from '../componentes/basicos'
import { cargarTenencias, esEfectivo, guardarMovimientos, guardarTenencias, listarImportaciones, type Importacion, type Posicion } from '../datos/inviu'
import { useSesion } from '../datos/sesion'
import { supabase } from '../datos/supabase'
import { useEstado } from '../estado/almacen'
import { useEdiciones } from '../noticias/ediciones'
import { urlSegura } from '../noticias/tipos'
import { noticiasQueTocan } from '../noticias/tocan'
import { decimal1, entero, fechaCorta, pct, pctS } from '../util/formato'

type Estado = { tipo: 'quieto' } | { tipo: 'leyendo'; archivo: string } | { tipo: 'listo'; mensajes: string[] } | { tipo: 'error'; mensaje: string }

/** Monto de Inviu en la moneda que el usuario eligió ver. Son los números del broker, sin reconvertir. */
const montoDe = (p: Posicion, moneda: 'ARS' | 'USD') => (moneda === 'ARS' ? p.montoArs : p.montoUsd)
const simboloDe = (moneda: 'ARS' | 'USD') => (moneda === 'ARS' ? '$' : 'US$')
const signoMonto = (v: number, moneda: 'ARS' | 'USD') => (v > 0 ? '+' : v < 0 ? '−' : '') + simboloDe(moneda) + ' ' + entero(Math.abs(v))

export function MiCartera() {
  const { modo, referencia, irAIngreso } = useSesion()
  const { estado: app } = useEstado()
  const [posiciones, setPosiciones] = useState<Posicion[]>([])
  const [importaciones, setImportaciones] = useState<Importacion[]>([])
  const [estado, setEstado] = useState<Estado>({ tipo: 'quieto' })

  const refrescar = useCallback(async () => {
    if (!supabase) return
    const [p, i] = await Promise.all([cargarTenencias(supabase), listarImportaciones(supabase)])
    setPosiciones(p)
    setImportaciones(i)
  }, [])

  useEffect(() => {
    if (modo === 'cuenta') void refrescar().catch(() => setEstado({ tipo: 'error', mensaje: 'No pude leer tus posiciones guardadas.' }))
  }, [modo, refrescar])

  async function subir(archivos: FileList | null) {
    if (!archivos?.length || !supabase) return
    const mensajes: string[] = []
    try {
      // La librería que abre el .xlsx se descarga recién acá, no al abrir la app.
      const { leerReporte } = await import('../inviu/leer')
      for (const archivo of Array.from(archivos)) {
        setEstado({ tipo: 'leyendo', archivo: archivo.name })
        const r = await leerReporte(archivo)
        if (r.tipo === 'tenencias') {
          const n = await guardarTenencias(supabase, r.datos, archivo.name)
          mensajes.push(`Tenencias al ${fechaCorta(r.datos.fecha)}: ${n} líneas. Dólar MEP del archivo: $ ${entero(r.datos.tcMep)}.`)
        } else {
          const n = await guardarMovimientos(supabase, r.datos, archivo.name)
          mensajes.push(`Movimientos hasta ${fechaCorta(r.datos.fecha)}: ${n} líneas.`)
        }
      }
      await refrescar()
      setEstado({ tipo: 'listo', mensajes })
    } catch (e) {
      setEstado({ tipo: 'error', mensaje: e instanceof Error ? e.message : 'No pude leer el archivo.' })
    }
  }

  if (modo !== 'cuenta') {
    return (
      <div className="vista">
        <section className="panel">
          <h2>Mi cartera</h2>
          <p className="vacio">
            Tus posiciones son privadas, así que para cargarlas hace falta entrar con tu mail: quedan guardadas en tu cuenta y nadie más las ve.{' '}
            <button type="button" className="link" onClick={irAIngreso}>
              Entrar
            </button>
          </p>
        </section>
      </div>
    )
  }

  const instrumentos = posiciones.filter((p) => !esEfectivo(p))
  const efectivo = posiciones.filter(esEfectivo)
  const universo = referencia?.universo ?? []
  const moneda = app.moneda
  // Tipo de cambio implícito del propio archivo, para mostrar en dólares sin traer otra fuente.
  const conDolares = instrumentos.find((p) => p.montoUsd > 0)
  const tc = conDolares ? conDolares.montoArs / conDolares.montoUsd : 0
  const enVista = (ars: number) => (moneda === 'ARS' ? ars : tc ? ars / tc : 0)
  const total = instrumentos.reduce((s, p) => s + montoDe(p, moneda), 0)
  const resultado = instrumentos.reduce((s, p) => s + enVista(p.resultadoArs), 0)

  return (
    <div className="vista">
      <section className="panel" aria-labelledby="h-subir">
        <div className="panel-head">
          <h2 id="h-subir">Traer mi cartera de Inviu</h2>
          {importaciones[0] && <span className="small muted">última subida {fechaCorta(importaciones[0].subida)}</span>}
        </div>
        <p className="small muted">
          En Inviu, menú de la izquierda, sección <strong>Reportes</strong>. <strong>Portfolio</strong> baja tus tenencias; <strong>Cuenta corriente</strong> baja tus movimientos y se descarga con el
          nombre <span className="num">inviu-voucher-…xlsx</span>. Podés subir los dos juntos: reconozco cuál es cuál por el contenido.
        </p>
        <p>
          {/* El campo va adentro de la etiqueta para que el foco del teclado se vea (ver .act:focus-within). */}
          <label className="act">
            Elegir archivos
            <input
              type="file"
              accept=".xlsx"
              multiple
              className="sr"
              onChange={(e) => {
                const archivos = e.target.files
                // Se limpia para que elegir el mismo archivo otra vez vuelva a disparar la carga.
                e.target.value = ''
                void subir(archivos)
              }}
            />
          </label>
        </p>
        {estado.tipo === 'leyendo' && (
          <p className="small" role="status">
            Leyendo {estado.archivo}…
          </p>
        )}
        {estado.tipo === 'listo' && (
          <div role="status">
            {estado.mensajes.map((m) => (
              <p key={m} className="small gain">
                {m}
              </p>
            ))}
          </div>
        )}
        {estado.tipo === 'error' && (
          <p className="small loss" role="alert">
            {estado.mensaje}
          </p>
        )}
        <p className="small muted">El archivo se lee en tu navegador. A tu cuenta suben solo las posiciones, nunca el archivo.</p>
      </section>

      {instrumentos.length > 0 && (
        <section className="panel" aria-labelledby="h-pos">
          <div className="panel-head">
            <h2 id="h-pos">Mis posiciones</h2>
            <span className="small muted">al {fechaCorta(posiciones[0].fecha)} · según Inviu</span>
          </div>
          <div className="tbl-scroll">
            <table className="tabla-hist">
              <thead>
                <tr>
                  <th>Activo</th>
                  <th className="r">Cantidad</th>
                  <th className="r">Precio</th>
                  <th className="r">Costo</th>
                  <th className="r">Valor</th>
                  <th className="r">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {instrumentos.map((p) => {
                  const a = accionDe(universo, p.ticker, p.nombre, p.clase)
                  return (
                    <tr key={p.ticker}>
                      <td>
                        <span className="num">{p.ticker}</span> <span className="small muted">{p.nombre}</span>
                        {a.estimada && (
                          <>
                            {' '}
                            <span className="small muted" title={`Sin calibrar: se usa el perfil típico de ${a.sector}.`}>
                              (sensibilidad estimada)
                            </span>
                          </>
                        )}
                      </td>
                      <td className="r num">{decimal1(p.cantidad)}</td>
                      <td className="r num">{entero(p.precio)}</td>
                      <td className="r num">{entero(p.costo)}</td>
                      <td className="r num">
                        {simboloDe(moneda)} {entero(montoDe(p, moneda))}
                      </td>
                      <td className={'r num ' + claseSigno(p.resultadoArs)}>
                        {signoMonto(enVista(p.resultadoArs), moneda)} <span className="small">{pctS(p.varPct / 100)}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total en instrumentos</td>
                  <td className="r num">
                    {simboloDe(moneda)} {entero(total)}
                  </td>
                  <td className={'r num ' + claseSigno(resultado)}>{signoMonto(resultado, moneda)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {efectivo.length > 0 && (
            <p className="small muted">
              Más efectivo en la cuenta:{' '}
              {efectivo.map((p) => `${p.moneda} ${entero(p.cantidad)}`).join(' · ')}.
            </p>
          )}
          <p className="small muted">
            Los montos son los de Inviu, con el dólar MEP que traía el archivo. No los recalculo con otra fuente para que coincidan con lo que ves en tu broker.
          </p>
        </section>
      )}

      {instrumentos.length > 0 && <NoticiasEnMisPosiciones instrumentos={instrumentos} moneda={moneda} />}
      {instrumentos.length > 0 && <EscenariosDeMiCartera instrumentos={instrumentos} moneda={moneda} />}
    </div>
  )
}

/** Qué le pasaría a las posiciones reales en cada escenario del día, y por qué. */
function EscenariosDeMiCartera({ instrumentos, moneda }: { instrumentos: Posicion[]; moneda: 'ARS' | 'USD' }) {
  const { estado } = useEstado()
  const { seleccionada } = useEdiciones()

  const propios = !!seleccionada && Array.isArray(seleccionada.escenariosAcciones) && seleccionada.escenariosAcciones.length > 0
  const delAgente = propios && !seleccionada.esEjemplo
  const escs = useMemo(
    () => normalizarEscenarios(propios ? seleccionada.escenariosAcciones! : [...ESCENARIOS_RESPALDO], propios ? seleccionada.fecha : 'ejemplo', estado.probs),
    [propios, seleccionada, estado.probs],
  )

  const base = useMemo(() => instrumentos.map((p) => ({ ticker: p.ticker, nombre: p.nombre, clase: p.clase, valor: montoDe(p, moneda) })), [instrumentos, moneda])
  const r = useMemo(() => resultadoPosiciones(base, estado.universo, escs), [base, estado.universo, escs])
  if (!r) return null

  const peorEsc = escs[r.iPeor]
  const conc = concentracion(r.filas, peorEsc)
  const maxMonto = Math.max(...r.montos.map(Math.abs), 1)

  return (
    <section className="panel" aria-labelledby="h-esc-cartera">
      <div className="panel-head">
        <h2 id="h-esc-cartera">Qué le pasaría a tu cartera</h2>
        <span className="small muted">{delAgente ? `escenarios del ${fechaCorta(seleccionada!.fecha)}` : <MarcaEjemplo>escenarios de ejemplo</MarcaEjemplo>}</span>
      </div>
      <p className="small muted">
        Cada escenario mueve cinco palancas: riesgo país, S&amp;P 500, tasas de EE.UU., petróleo y dólar. Esto aplica esos movimientos a lo que realmente tenés, ponderado por la plata puesta en cada
        papel. Es una estimación por sensibilidades, no un pronóstico.
      </p>

      <div className="selres">
        {escs.map((e, i) => (
          <div className="srr" key={e.clave}>
            <span>
              {e.nombre} <span className="small muted">{pct(e.prob / 100)}</span>
            </span>
            <BarraDivergente valor={r.montos[i]} maximo={maxMonto} />
            <span className={'v ' + claseSigno(r.rets[i])}>
              {signoMonto(r.montos[i], moneda)} <span className="small">{pctS(r.rets[i])}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="selkpi">
        <div>
          <span className="small muted">Esperado</span>
          <span className={'big ' + claseSigno(r.esperado)}>{pctS(r.esperado)}</span>
        </div>
        <div>
          <span className="small muted">Peor escenario ({peorEsc.nombre})</span>
          <span className={'big ' + claseSigno(r.peor)}>{signoMonto(r.montos[r.iPeor], moneda)}</span>
        </div>
        {conc && (
          <div>
            <span className="small muted">Depende sobre todo de</span>
            <span className="big">{conc.etiqueta}</span>
          </div>
        )}
      </div>

      {conc && conc.parte > 0.6 && (
        <p className="small">
          <strong>Estás concentrado:</strong> alrededor del {pct(conc.parte)} de lo que mueve a tu cartera en ese escenario viene de una sola palanca, {conc.etiqueta}. Si esa se mueve en contra, no
          tenés nada que lo compense.
        </p>
      )}

      <h3>Posición por posición, en el peor escenario</h3>
      <div className="selres">
        {r.filas
          .slice()
          .sort((a, b) => a.rets[r.iPeor] - b.rets[r.iPeor])
          .map((f) => {
            const dom = palancaDominante(f.accion, peorEsc)
            return (
              <div className="srr" key={f.accion.ticker}>
                <span>
                  <span className="num">{f.accion.ticker}</span> <span className="small muted">{pct(f.peso)} de la cartera</span>
                  {f.accion.estimada && <span className="small muted"> · sensibilidad estimada</span>}
                </span>
                <span className="small muted">{dom ? `la mueve sobre todo ${dom.etiqueta}` : 'no la mueve ninguna palanca de este escenario'}</span>
                <span className={'v ' + claseSigno(f.rets[r.iPeor])}>
                  {signoMonto(f.rets[r.iPeor] * f.valor, moneda)} <span className="small">{pctS(f.rets[r.iPeor])}</span>
                </span>
              </div>
            )
          })}
      </div>
      <p className="small muted">
        Las sensibilidades son aproximaciones por sector, no medidas con datos de cada empresa, y no incluyen balances, valuación ni noticias propias de cada compañía. Las probabilidades de cada
        escenario las podés cambiar en <a href="#acciones">Acciones por escenario</a>.
      </p>
    </section>
  )
}

/** Las noticias de la edición del día que alcanzan a cada posición, y por qué. */
function NoticiasEnMisPosiciones({ instrumentos, moneda }: { instrumentos: Posicion[]; moneda: 'ARS' | 'USD' }) {
  const { estado } = useEstado()
  const { seleccionada } = useEdiciones()
  // Memoizado: si se arma en cada render, el useMemo de abajo no sirve de nada.
  const items = useMemo(() => seleccionada?.items ?? [], [seleccionada])

  const porPosicion = useMemo(
    () =>
      instrumentos
        .slice()
        .sort((a, b) => montoDe(b, moneda) - montoDe(a, moneda))
        .map((p) => {
          const accion = accionDe(estado.universo, p.ticker, p.nombre, p.clase)
          return { p, accion, toques: noticiasQueTocan(accion, items).slice(0, 3) }
        }),
    [instrumentos, moneda, estado.universo, items],
  )

  if (!seleccionada || items.length === 0) return null
  const alcanzadas = porPosicion.filter((x) => x.toques.length).length

  return (
    <section className="panel" aria-labelledby="h-noti-pos">
      <div className="panel-head">
        <div>
          <div className="eyebrow">{seleccionada.esEjemplo ? <MarcaEjemplo>Noticias de ejemplo</MarcaEjemplo> : `Edición del ${fechaCorta(seleccionada.fecha)}`}</div>
          <h2 id="h-noti-pos">Las noticias de hoy en tus posiciones</h2>
        </div>
        <span className="small muted">
          {alcanzadas} de {porPosicion.length} alcanzadas
        </span>
      </div>
      <p className="small muted">
        Una noticia puede llegarle a una acción de dos maneras: nombrándola, o moviendo una palanca a la que esa acción es sensible. La segunda es la que no se ve sola — una suba de tasas en EE.UU. no
        nombra a ninguna empresa y las mueve a todas.
      </p>
      {porPosicion.map(({ p, accion, toques }) => (
        <div className="item" key={p.ticker}>
          <div className="item-top">
            <span className="num">{p.ticker}</span>
            <span className="small muted">{p.nombre}</span>
            {accion.estimada && <span className="small muted">· sensibilidad estimada</span>}
          </div>
          {toques.length === 0 ? (
            <p className="small muted">Ninguna noticia de esta edición la alcanza.</p>
          ) : (
            <ul className="senales">
              {toques.map((t) => {
                const href = urlSegura(t.noticia.url)
                return (
                  <li key={(t.noticia.id ?? '') + t.noticia.titulo}>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {t.noticia.titulo}
                      </a>
                    ) : (
                      t.noticia.titulo
                    )}{' '}
                    <span className="muted">— {t.porque}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ))}
    </section>
  )
}
