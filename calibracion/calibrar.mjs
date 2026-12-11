// Calibra los supuestos de Lámpara con precios históricos reales, de fuentes públicas y sin claves.
//
// No cambia nada de la app: compara los supuestos actuales con lo que dicen los datos y deja el
// resultado en calibracion/resultado.json y en un resumen legible. Adoptar o no los números es
// una decisión aparte.
//
// Uso:
//   node calibracion/calibrar.mjs                          descarga y calcula
//   node calibracion/calibrar.mjs --guardar-crudos x.json  además guarda lo descargado
//   node calibracion/calibrar.mjs --datos x.json           calcula con datos ya descargados, sin red
// Variables opcionales: DESDE (AAAA-MM, por defecto 2016-01), PLAZO (años del bono soberano modelo, 8)
// y CUPON (cupón anual del bono modelo, 0.07).

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ESCENARIOS_HISTORICOS, RUBROS_BASE } from '../src/riesgo/supuestos.ts'
import { calibrarRubro, canasta, cierresMensuales, diferencias, dividir, factores, indiceSoberano, mesesComunes, retornosLog, variacion } from './estadistica.mjs'
import { descargarTodo } from './fuentes.mjs'

/** Meses de inicio y fin de cada episodio histórico que la app usa como stress test. */
export const EPISODIOS = {
  paso2019: ['2019-07', '2019-08'],
  corrida2018: ['2018-03', '2018-09'],
  crisis2001: ['2001-06', '2002-06'],
  global2008: ['2008-08', '2009-02'],
  tasas2022: ['2021-12', '2022-09'],
  rally2024: ['2023-10', '2024-12'],
}

const mesActual = () => new Date().toISOString().slice(0, 7)

/** Hace todas las cuentas con los datos ya descargados. No toca la red ni el disco. */
export function calcular(datos, { desde = '2016-01', hasta = mesActual(), plazo = 8, cupon = 0.07 } = {}) {
  const avisos = []
  const m = Object.fromEntries(Object.entries(datos).filter(([k]) => k !== 'adrs').map(([k, v]) => [k, cierresMensuales(v)]))
  const spx = m.spy?.size ? m.spy : m.spxRespaldo
  if (!m.spy?.size && m.spxRespaldo?.size) avisos.push('SPY no respondió: se usa el S&P 500 de FRED, sin dividendos.')

  // Merval en dólares: canasta de ADR si alcanza; si no, el índice en pesos dividido por el CCL.
  const adrs = canasta(Object.values(datos.adrs ?? {}).map(cierresMensuales))
  const mervalCcl = m.mervalPesos?.size && m.ccl?.size ? dividir(m.mervalPesos, m.ccl) : new Map()
  const merval = adrs.size >= mervalCcl.size ? adrs : mervalCcl
  if (merval.size) avisos.push(merval === adrs ? 'Merval en dólares: canasta de igual peso de ADR argentinos.' : 'Merval en dólares: índice en pesos dividido por el contado con liquidación.')

  const faltan = ['riesgoPais', 'tasaEEUU'].filter((k) => !m[k]?.size)
  if (!spx?.size) faltan.push('spy')
  if (!merval.size) faltan.push('merval')
  if (faltan.length) return { ok: false, avisos: [...avisos, 'Faltan series para calibrar: ' + faltan.join(', ') + '.'] }

  // Series en dólares, mensuales.
  const series = { cedears: spx, merval }
  const meses = mesesComunes([spx, m.riesgoPais, merval, m.tasaEEUU], desde, hasta)
  if (meses.length < 36) return { ok: false, avisos: [...avisos, `Hay solo ${meses.length} meses en común; hacen falta al menos 36.`] }
  series.soberanos = indiceSoberano(meses, m.tasaEEUU, m.riesgoPais, { cupon, plazo })
  if (m.badlar?.size && m.ccl?.size && meses.every((x) => m.badlar.has(x) && m.ccl.has(x))) {
    // Pesos a plazo fijo medidos en dólares: cobran BADLAR y se convierten al contado con liquidación.
    const pesos = new Map()
    let nivel = 100
    meses.forEach((x, i) => {
      if (i > 0) nivel *= (1 + m.badlar.get(meses[i - 1]) / 1200) * (m.ccl.get(meses[i - 1]) / m.ccl.get(x))
      pesos.set(x, nivel)
    })
    series.pesos = pesos
  } else avisos.push('Sin la tasa BADLAR completa no se calibra el rubro Pesos.')

  const f = factores(retornosLog(spx, meses), diferencias(m.riesgoPais, meses))
  const rubros = {}
  for (const [id, serie] of Object.entries(series)) {
    const actual = RUBROS_BASE.find((r) => r.id === id)
    rubros[id] = { ...calibrarRubro(retornosLog(serie, meses), f), actual: actual && { ret: actual.ret, vol: actual.vol, betaAr: actual.betaAr, betaGlobal: actual.betaGlobal, golpeCrisis: actual.golpeCrisis } }
  }

  // Control cruzado del Merval en dólares con un ETF que cotiza en Nueva York.
  if (m.argt?.size) {
    const mm = mesesComunes([spx, m.riesgoPais, m.argt], desde, hasta)
    if (mm.length >= 36) rubros.merval.controlArgt = calibrarRubro(retornosLog(m.argt, mm), factores(retornosLog(spx, mm), diferencias(m.riesgoPais, mm)))
  }

  // Episodios históricos con toda la historia disponible (no solo la ventana).
  const historia = { cedears: spx, merval }
  const episodios = ESCENARIOS_HISTORICOS.map((e) => {
    const [a, b] = EPISODIOS[e.id] ?? []
    const medido = {}
    for (const id of Object.keys(historia)) {
      const v = a && b ? variacion(historia[id], a, b) : null
      if (v != null) medido[id] = v
    }
    const rp = a && b && m.riesgoPais.has(a) && m.riesgoPais.has(b) ? { desde: m.riesgoPais.get(a), hasta: m.riesgoPais.get(b) } : null
    return { id: e.id, nombre: e.nombre, meses: a && b ? [a, b] : null, supuesto: e.shocks, medido, riesgoPais: rp }
  })

  return { ok: true, avisos, ventana: { desde: meses[0], hasta: meses.at(-1), meses: meses.length }, bonoSoberano: { cupon, plazo }, rubros, episodios }
}

const pct = (x) => (x == null || !Number.isFinite(x) ? '–' : (x * 100).toFixed(1).replace('.', ',') + '%')
const dos = (x) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(2).replace('.', ','))

/** Resumen en Markdown para leer en GitHub. */
export function resumen(res, estado = {}) {
  const l = ['# Calibración de Lámpara con precios reales', '']
  const fuentes = Object.entries(estado)
  if (fuentes.length) {
    l.push('## Fuentes', '', '| Serie | Fuente | Estado |', '|---|---|---|')
    for (const [k, e] of fuentes) l.push(`| ${k} | ${e.fuente} | ${e.ok ? `${e.puntos} datos, ${e.desde} a ${e.hasta}` : 'falló: ' + e.error} |`)
    l.push('')
  }
  for (const a of res.avisos ?? []) l.push('> ' + a, '')
  if (!res.ok) return l.join('\n')
  l.push(`## Rubros (${res.ventana.desde} a ${res.ventana.hasta}, ${res.ventana.meses} meses)`, '')
  l.push('Cada celda: supuesto actual → lo que dicen los datos. El rendimiento histórico no es un pronóstico.', '')
  l.push('| Rubro | Volatilidad | Rendimiento anual | Sens. Argentina | Sens. global | Peor mes | Peor 3 meses | Peor 12 meses |', '|---|---|---|---|---|---|---|---|')
  for (const [id, r] of Object.entries(res.rubros)) {
    const a = r.actual ?? {}
    l.push(`| ${id} | ${pct(a.vol)} → ${pct(r.vol)} | ${pct(a.ret)} → ${pct(r.ret)} | ${dos(a.betaAr)} → ${dos(r.betaAr)} | ${dos(a.betaGlobal)} → ${dos(r.betaGlobal)} | ${pct(r.peorMes)} | ${pct(r.peor3Meses)} | ${pct(r.peor12Meses)} |`)
  }
  if (res.rubros.merval?.controlArgt) {
    const c = res.rubros.merval.controlArgt
    l.push('', `Control con el ETF ARGT en dólares: volatilidad ${pct(c.vol)}, sens. Argentina ${dos(c.betaAr)}, sens. global ${dos(c.betaGlobal)}.`)
  }
  l.push('', `Soberanos: bono modelo de ${res.bonoSoberano.plazo} años y cupón ${pct(res.bonoSoberano.cupon)} valuado a la tasa a 10 años de EE.UU. más el riesgo país; no es el precio de AL30 ni GD30.`, '')
  l.push('## Episodios históricos', '', '| Episodio | Meses | Merval: supuesto → datos | CEDEARs: supuesto → datos | Riesgo país |', '|---|---|---|---|---|')
  for (const e of res.episodios) {
    const rp = e.riesgoPais ? `${Math.round(e.riesgoPais.desde)} → ${Math.round(e.riesgoPais.hasta)} pb` : '–'
    l.push(`| ${e.nombre} | ${e.meses ? e.meses.join(' a ') : '–'} | ${pct(e.supuesto.merval)} → ${pct(e.medido.merval)} | ${pct(e.supuesto.cedears)} → ${pct(e.medido.cedears)} | ${rp} |`)
  }
  return l.join('\n') + '\n'
}

async function principal() {
  const args = process.argv.slice(2)
  const valor = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)
  let datos
  let estado = {}
  if (valor('--datos')) {
    ;({ datos, estado = {} } = JSON.parse(readFileSync(valor('--datos'), 'utf8')))
  } else {
    ;({ datos, estado } = await descargarTodo())
    if (valor('--guardar-crudos')) writeFileSync(valor('--guardar-crudos'), JSON.stringify({ descargado: new Date().toISOString(), estado, datos }))
  }
  const res = calcular(datos, { desde: process.env.DESDE || '2016-01', plazo: Number(process.env.PLAZO) || 8, cupon: Number(process.env.CUPON) || 0.07 })
  const salida = { generado: new Date().toISOString(), fuentes: estado, ...res }
  writeFileSync(new URL('./resultado.json', import.meta.url), JSON.stringify(salida, null, 2) + '\n')
  const md = resumen(res, estado)
  console.log(md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md)
  if (!res.ok) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal()
