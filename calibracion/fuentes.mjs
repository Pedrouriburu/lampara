// Descarga de series públicas y gratuitas, sin claves. Cada fuente devuelve [{ fecha, valor }].
// Si una falla, la calibración sigue con las demás y lo anota en el resultado.
//
// - argentinadatos.com: riesgo país y dólar contado con liquidación (API comunitaria, sin clave).
// - Yahoo Finance: Merval en pesos, SPY y ARGT, precios mensuales (API pública no oficial).
// - FRED (Reserva Federal de St. Louis): tasa del bono del Tesoro a 10 años (CSV oficial).
// - BCRA: tasa BADLAR de bancos privados (API oficial de estadísticas).

const AGENTE = 'Mozilla/5.0 (compatible; lampara-calibracion)'
const ESPERA_MS = 30_000

async function traer(url, tipo = 'json') {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ESPERA_MS)
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': AGENTE, accept: tipo === 'json' ? 'application/json' : 'text/csv,text/plain' } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return tipo === 'json' ? await r.json() : await r.text()
  } finally {
    clearTimeout(t)
  }
}

const num = (x) => (typeof x === 'number' ? x : Number(String(x ?? '').replace(',', '.')))

/** Riesgo país (EMBI de JP Morgan para Argentina), en puntos básicos. */
export async function riesgoPais() {
  const j = await traer('https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais')
  return (Array.isArray(j) ? j : []).map((x) => ({ fecha: String(x.fecha), valor: num(x.valor) }))
}

/** Dólar de una casa de argentinadatos ('contadoconliqui', 'bolsa', 'oficial'), precio de venta. */
export async function dolar(casa) {
  const j = await traer(`https://api.argentinadatos.com/v1/cotizaciones/dolares/${casa}`)
  return (Array.isArray(j) ? j : []).map((x) => ({ fecha: String(x.fecha), valor: num(x.venta ?? x.compra) }))
}

/** Precios mensuales de Yahoo Finance: cierre ajustado por dividendos si lo hay. */
export async function yahoo(simbolo, desde = '2010-01-01') {
  const p1 = Math.floor(Date.parse(desde + 'T00:00:00Z') / 1000)
  const p2 = Math.floor(Date.now() / 1000)
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?period1=${p1}&period2=${p2}&interval=1mo&events=div`
  const j = await traer(url)
  const r = j?.chart?.result?.[0]
  if (!r) throw new Error(j?.chart?.error?.description || 'respuesta sin datos')
  const ts = r.timestamp ?? []
  const ajustado = r.indicators?.adjclose?.[0]?.adjclose
  const cierre = r.indicators?.quote?.[0]?.close ?? []
  return ts.map((t, i) => ({ fecha: new Date(t * 1000).toISOString().slice(0, 10), valor: num((ajustado ?? cierre)[i]) }))
}

/** Una serie de FRED en CSV (fecha,valor; los días sin dato vienen con un punto). */
export async function fred(serie) {
  const csv = await traer(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(serie)}`, 'csv')
  return csv
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split(','))
    .map(([fecha, valor]) => ({ fecha, valor: num(valor) }))
}

/** Tasa BADLAR de bancos privados, en % nominal anual. Busca la variable por su nombre. */
export async function badlar(desde = '2010-01-01') {
  const base = 'https://api.bcra.gob.ar/estadisticas/v3.0/monetarias'
  const lista = await traer(base)
  const vars = lista?.results ?? []
  const v = vars.find((x) => /badlar/i.test(x.descripcion ?? '') && /privad/i.test(x.descripcion ?? '') && /%|n\.?a\.?|anual/i.test(x.descripcion ?? ''))
  if (!v) throw new Error('no se encontró la variable BADLAR')
  const hoy = new Date().toISOString().slice(0, 10)
  const out = []
  for (let offset = 0; offset < 20000; offset += 3000) {
    const j = await traer(`${base}/${v.idVariable}?desde=${desde}&hasta=${hoy}&limit=3000&offset=${offset}`)
    const filas = (j?.results ?? []).flatMap((x) => (Array.isArray(x.detalle) ? x.detalle : [x]))
    out.push(...filas.map((x) => ({ fecha: String(x.fecha), valor: num(x.valor) })))
    if (filas.length < 3000) break
  }
  return out
}

/** Todas las series que usa la calibración. Devuelve los datos y el estado de cada fuente. */
export async function descargarTodo() {
  const pedidos = {
    riesgoPais: { fuente: 'argentinadatos.com', fn: () => riesgoPais() },
    ccl: { fuente: 'argentinadatos.com', fn: () => dolar('contadoconliqui') },
    mervalPesos: { fuente: 'Yahoo Finance (^MERV)', fn: () => yahoo('^MERV') },
    spy: { fuente: 'Yahoo Finance (SPY)', fn: () => yahoo('SPY') },
    argt: { fuente: 'Yahoo Finance (ARGT)', fn: () => yahoo('ARGT') },
    tasaEEUU: { fuente: 'FRED (DGS10)', fn: () => fred('DGS10') },
    spxRespaldo: { fuente: 'FRED (SP500)', fn: () => fred('SP500') },
    badlar: { fuente: 'BCRA (BADLAR privados)', fn: () => badlar() },
  }
  const datos = {}
  const estado = {}
  await Promise.all(
    Object.entries(pedidos).map(async ([clave, p]) => {
      try {
        const puntos = (await p.fn()).filter((x) => x.fecha && Number.isFinite(x.valor))
        if (!puntos.length) throw new Error('vino vacía')
        datos[clave] = puntos
        estado[clave] = { fuente: p.fuente, ok: true, puntos: puntos.length, desde: puntos.map((x) => x.fecha).sort()[0], hasta: puntos.map((x) => x.fecha).sort().at(-1) }
      } catch (e) {
        estado[clave] = { fuente: p.fuente, ok: false, error: String(e?.message || e) }
      }
    }),
  )
  return { datos, estado }
}
