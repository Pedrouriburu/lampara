// Escenarios aplicados a las posiciones reales del usuario.
//
// La pestaña "Acciones por escenario" trabaja con una selección hipotética y pesos que el
// usuario elige. Esto trabaja con lo que efectivamente tiene: los pesos salen de la plata
// invertida en cada papel, no de porcentajes a mano. Funciones puras.

import { retAccion, type Palancas } from './calculo'
import type { EscenarioAcciones } from './escenarios'
import { accionDe, type Accion } from './universo'

/** Una posición, en la moneda que elija quien llama. */
export interface PosicionBase {
  ticker: string
  nombre: string
  clase: string
  valor: number
}

export type Palanca = 'rp' | 'beta' | 'tasas' | 'oil' | 'dolar'

export const ETIQUETA_PALANCA: Record<Palanca, string> = {
  rp: 'riesgo país',
  beta: 'S&P 500',
  tasas: 'tasas de EE.UU.',
  oil: 'petróleo',
  dolar: 'dólar',
}

export interface Aporte {
  palanca: Palanca
  etiqueta: string
  /** Parte del retorno que explica esta palanca (0,05 = 5 puntos). */
  aporte: number
}

/**
 * Parte el retorno de una acción en lo que aporta cada palanca.
 * Los cinco aportes suman el retorno sin acotar, así se puede decir qué lo mueve y por qué.
 */
export function descomponer(a: Accion, e: Palancas): Aporte[] {
  const partes: Record<Palanca, number> = {
    rp: a.rp * (-(e.riesgoPais || 0) / 100),
    beta: a.beta * (e.spx || 0),
    tasas: a.tasas * ((e.tasas || 0) / 100),
    oil: a.oil * (e.petroleo || 0),
    dolar: a.dolar * ((e.dolar || 0) / 10),
  }
  return (Object.keys(partes) as Palanca[])
    .map((palanca) => ({ palanca, etiqueta: ETIQUETA_PALANCA[palanca], aporte: partes[palanca] / 100 }))
    .sort((x, y) => Math.abs(y.aporte) - Math.abs(x.aporte))
}

/** La palanca que más mueve a esta acción en este escenario; null si no la mueve nada. */
export function palancaDominante(a: Accion, e: Palancas): Aporte | null {
  const [primera] = descomponer(a, e)
  return primera && Math.abs(primera.aporte) > 0.0005 ? primera : null
}

export interface FilaPosicion {
  accion: Accion
  valor: number
  /** Fracción de la cartera de instrumentos. */
  peso: number
  /** Retorno estimado en cada escenario. */
  rets: number[]
  esperado: number
  peor: number
}

export interface ResultadoPosiciones {
  filas: FilaPosicion[]
  valor: number
  /** Retorno de la cartera en cada escenario. */
  rets: number[]
  /** Variación en plata en cada escenario, en la misma moneda que `valor`. */
  montos: number[]
  esperado: number
  peor: number
  /** Escenario de peor resultado. */
  iPeor: number
}

const probValida = (e: { prob: number }) => Math.max(0, e.prob || 0)

/**
 * Qué le pasaría a la cartera real en cada escenario.
 * Devuelve null si no hay posiciones con valor o no hay escenarios.
 */
export function resultadoPosiciones(posiciones: readonly PosicionBase[], universo: readonly Accion[], escs: readonly EscenarioAcciones[]): ResultadoPosiciones | null {
  const conValor = posiciones.filter((p) => p.valor > 0)
  const valor = conValor.reduce((s, p) => s + p.valor, 0)
  if (!valor || !escs.length) return null

  const tot = escs.reduce((s, e) => s + probValida(e), 0) || 1
  const filas: FilaPosicion[] = conValor.map((p) => {
    const accion = accionDe(universo, p.ticker, p.nombre, p.clase)
    const rets = escs.map((e) => retAccion(accion, e))
    return {
      accion,
      valor: p.valor,
      peso: p.valor / valor,
      rets,
      esperado: rets.reduce((s, r, i) => s + (r * probValida(escs[i])) / tot, 0),
      peor: Math.min(...rets),
    }
  })

  const rets = escs.map((_, i) => filas.reduce((s, f) => s + f.peso * f.rets[i], 0))
  const peor = Math.min(...rets)
  return {
    filas,
    valor,
    rets,
    montos: rets.map((r) => r * valor),
    esperado: rets.reduce((s, r, i) => s + (r * probValida(escs[i])) / tot, 0),
    peor,
    iPeor: rets.indexOf(peor),
  }
}

/**
 * Concentración de la cartera en una sola palanca: cuánto del movimiento total viene de la
 * palanca que más pesa, ponderado por plata. Es la respuesta a "¿estoy apostando a una sola cosa?".
 */
export function concentracion(filas: readonly FilaPosicion[], e: Palancas): { palanca: Palanca; etiqueta: string; parte: number } | null {
  const suma = new Map<Palanca, number>()
  let total = 0
  for (const f of filas) {
    for (const a of descomponer(f.accion, e)) {
      const v = Math.abs(a.aporte) * f.peso
      suma.set(a.palanca, (suma.get(a.palanca) ?? 0) + v)
      total += v
    }
  }
  if (!total) return null
  const [palanca, v] = [...suma.entries()].sort((x, y) => y[1] - x[1])[0]
  return { palanca, etiqueta: ETIQUETA_PALANCA[palanca], parte: v / total }
}
