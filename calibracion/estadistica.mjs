// Cuentas de la calibración: funciones puras, sin red. Se prueban en estadistica.test.mjs.
//
// Todo trabaja con series mensuales: un Map de 'AAAA-MM' al último valor del mes.

/** Último valor de cada mes. Acepta fechas 'AAAA-MM-DD' o 'AAAA-MM' y descarta valores no positivos. */
export function cierresMensuales(puntos) {
  const ordenados = puntos
    .filter((p) => p && typeof p.fecha === 'string' && Number.isFinite(p.valor) && p.valor > 0)
    .slice()
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
  const out = new Map()
  for (const p of ordenados) out.set(p.fecha.slice(0, 7), p.valor)
  return out
}

/** Divide dos series mes a mes (por ejemplo, Merval en pesos sobre el dólar CCL). */
export function dividir(a, b) {
  const out = new Map()
  for (const [mes, v] of a) if (b.has(mes)) out.set(mes, v / b.get(mes))
  return out
}

/**
 * Índice de igual peso a partir de varias series de precios: cada mes promedia la variación de
 * las que tienen dato ese mes y el anterior. Arranca en 100 cuando hay al menos `minimo` series.
 */
export function canasta(series, minimo = 4) {
  const meses = [...new Set(series.flatMap((s) => [...s.keys()]))].sort()
  const out = new Map()
  let nivel = null
  for (let i = 1; i < meses.length; i++) {
    const [ant, mes] = [meses[i - 1], meses[i]]
    const vars = series.filter((s) => s.has(ant) && s.has(mes)).map((s) => s.get(mes) / s.get(ant) - 1)
    if (vars.length < minimo) {
      if (nivel != null) break
      continue
    }
    if (nivel == null) {
      nivel = 100
      out.set(ant, nivel)
    }
    nivel *= 1 + media(vars)
    out.set(mes, nivel)
  }
  return out
}

/** Meses presentes en todas las series, en orden, desde `desde` y antes de `hasta` (sin incluirlo). */
export function mesesComunes(series, desde = '0000-00', hasta = '9999-99') {
  const [primera, ...resto] = series
  if (!primera) return []
  return [...primera.keys()].filter((m) => m >= desde && m < hasta && resto.every((s) => s.has(m))).sort()
}

/** Variaciones logarítmicas entre meses consecutivos de la lista. */
export function retornosLog(serie, meses) {
  const out = []
  for (let i = 1; i < meses.length; i++) out.push(Math.log(serie.get(meses[i]) / serie.get(meses[i - 1])))
  return out
}

/** Diferencias simples entre meses consecutivos (para el riesgo país, en puntos básicos). */
export function diferencias(serie, meses) {
  const out = []
  for (let i = 1; i < meses.length; i++) out.push(serie.get(meses[i]) - serie.get(meses[i - 1]))
  return out
}

export const media = (x) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : NaN)

/** Desvío estándar muestral (n − 1). */
export function desvio(x) {
  if (x.length < 2) return NaN
  const m = media(x)
  return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1))
}

export function correlacion(x, y) {
  const mx = media(x)
  const my = media(y)
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my)
    sxx += (x[i] - mx) ** 2
    syy += (y[i] - my) ** 2
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0
}

/** Lleva una serie a media 0 y desvío 1. */
export function estandarizar(x) {
  const m = media(x)
  const s = desvio(x)
  return x.map((v) => (s ? (v - m) / s : 0))
}

/** Lo que queda de y después de sacarle la parte que explica x (regresión lineal simple). */
export function residuos(y, x) {
  const mx = media(x)
  const my = media(y)
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my)
    sxx += (x[i] - mx) ** 2
  }
  const b = sxx ? sxy / sxx : 0
  return y.map((v, i) => v - my - b * (x[i] - mx))
}

/**
 * Factores del modelo a partir de los datos.
 * - Global: retorno mensual del S&P 500, estandarizado.
 * - Argentina: baja del riesgo país (−Δ en pb), sin la parte que ya explica el factor global, estandarizada.
 * Así los dos factores quedan sin correlación entre sí, como en la simulación.
 */
export function factores(retSpx, deltaRiesgoPais) {
  const zG = estandarizar(retSpx)
  const zA = estandarizar(residuos(deltaRiesgoPais.map((d) => -d), zG))
  return { zA, zG }
}

/** Peor variación acumulada en `ventana` meses seguidos, a partir de retornos logarítmicos. */
export function peorVentana(rets, ventana) {
  let peor = Infinity
  for (let i = 0; i + ventana <= rets.length; i++) {
    let s = 0
    for (let j = i; j < i + ventana; j++) s += rets[j]
    if (s < peor) peor = s
  }
  return Number.isFinite(peor) ? Math.expm1(peor) : NaN
}

/**
 * Parámetros de un rubro en el lenguaje del modelo de Lámpara:
 * vol anual, rendimiento anual histórico, sensibilidad a cada factor y peores caídas.
 * Las sensibilidades son correlaciones con factores que no se correlacionan entre sí, así que
 * betaAr² + betaGlobal² ≤ 1 y el resto es el componente propio del rubro.
 */
export function calibrarRubro(rets, { zA, zG }) {
  const m = media(rets)
  const s = desvio(rets)
  const vol = s * Math.sqrt(12)
  return {
    meses: rets.length,
    vol,
    ret: Math.exp(m * 12 + (vol * vol) / 2) - 1,
    betaAr: correlacion(rets, zA),
    betaGlobal: correlacion(rets, zG),
    peorMes: peorVentana(rets, 1),
    peor3Meses: peorVentana(rets, 3),
    peor12Meses: peorVentana(rets, 12),
  }
}

/** Variación entre dos meses de una serie (null si falta alguno). */
export function variacion(serie, desde, hasta) {
  return serie.has(desde) && serie.has(hasta) ? serie.get(hasta) / serie.get(desde) - 1 : null
}

/** Precio de un bono de `plazo` años con cupón anual `cupon` (por 100 de nominal) a la tasa `y`. */
export function precioBono(y, cupon = 0.07, plazo = 8) {
  let p = 0
  for (let t = 1; t <= plazo; t++) p += (cupon * 100) / (1 + y) ** t
  return p + 100 / (1 + y) ** plazo
}

/**
 * Índice aproximado de un bono soberano en dólares a partir de la tasa de EE.UU. y el riesgo país:
 * cada mes se valúa un bono de plazo fijo a la tasa total (tasa + spread) y se suma el cupón del mes.
 * Al valuar el bono entero, una suba fuerte del riesgo país pega menos que con la duración sola,
 * como pasa con los precios reales. Es una aproximación de libro, no el precio de AL30 o GD30.
 */
export function indiceSoberano(meses, tasaEEUU, riesgoPais, { cupon = 0.07, plazo = 8 } = {}) {
  const out = new Map()
  const y = (m) => tasaEEUU.get(m) / 100 + riesgoPais.get(m) / 10000
  let nivel = 100
  meses.forEach((m, i) => {
    if (i > 0) {
      const antes = precioBono(y(meses[i - 1]), cupon, plazo)
      nivel *= (precioBono(y(m), cupon, plazo) + (cupon * 100) / 12) / antes
    }
    out.set(m, nivel)
  })
  return out
}
