import { describe, expect, it } from 'vitest'
import { retAccion } from './calculo'
import type { EscenarioAcciones } from './escenarios'
import { concentracion, descomponer, palancaDominante, resultadoPosiciones, type PosicionBase } from './posiciones'
import type { Accion } from './universo'

const BANCO: Accion = { ticker: 'BAN', nombre: 'Banco', grupo: 'merval', sector: 'Bancos', rp: 10, beta: 0.5, tasas: 0, oil: 0, dolar: -7 }
const TECH: Accion = { ticker: 'TEC', nombre: 'Tecnológica', grupo: 'cedears', sector: 'Tecnología', rp: 0, beta: 1.2, tasas: -8, oil: 0, dolar: 0 }
const UNIVERSO = [BANCO, TECH]

const esc = (id: string, prob: number, p: Partial<EscenarioAcciones>): EscenarioAcciones => ({
  id,
  nombre: id,
  descripcion: '',
  senales: [],
  prob,
  riesgoPais: 0,
  spx: 0,
  tasas: 0,
  petroleo: 0,
  dolar: 0,
  ...p,
})

// Baja el riesgo país 200 pb, el S&P sube 3%, la Fed sube 25 pb y el peso se devalúa 5%.
const MEJORA = esc('mejora', 60, { riesgoPais: -200, spx: 3, tasas: 25, dolar: 5 })
const ESTRES = esc('estres', 40, { riesgoPais: 400, spx: -6, tasas: 50, dolar: 20 })

const POS: PosicionBase[] = [
  { ticker: 'BAN', nombre: 'Banco', clase: 'Acciones', valor: 1000 },
  { ticker: 'TEC', nombre: 'Tecnológica', clase: 'Cedear', valor: 3000 },
]

describe('descomposición por palanca', () => {
  it('los cinco aportes suman el retorno', () => {
    for (const a of UNIVERSO) {
      for (const e of [MEJORA, ESTRES]) {
        const suma = descomponer(a, e).reduce((s, x) => s + x.aporte, 0)
        expect(suma).toBeCloseTo(retAccion(a, e), 10)
      }
    }
  })

  it('vienen ordenados por peso, sin importar el signo', () => {
    const d = descomponer(BANCO, MEJORA)
    const abs = d.map((x) => Math.abs(x.aporte))
    expect(abs).toEqual([...abs].sort((x, y) => y - x))
  })

  it('al banco lo mueve el riesgo país y a la tecnológica el S&P', () => {
    expect(palancaDominante(BANCO, MEJORA)?.palanca).toBe('rp')
    expect(palancaDominante(TECH, MEJORA)?.palanca).toBe('beta')
  })

  it('sin movimiento de ninguna palanca no hay dominante', () => {
    expect(palancaDominante(BANCO, esc('quieto', 100, {}))).toBeNull()
  })
})

describe('resultado sobre las posiciones reales', () => {
  const r = resultadoPosiciones(POS, UNIVERSO, [MEJORA, ESTRES])!

  it('pondera por la plata invertida, no por partes iguales', () => {
    // Banco +18% y tecnológica +1,6%: por plata da 5,7%; por partes iguales daría 9,8%.
    expect(r.rets[0]).toBeCloseTo(0.057, 10)
    expect(r.rets[0]).not.toBeCloseTo(0.098, 3)
    expect(r.filas.map((f) => f.peso)).toEqual([0.25, 0.75])
  })

  it('pasa el retorno a plata con el valor de la cartera', () => {
    expect(r.valor).toBe(4000)
    expect(r.montos[0]).toBeCloseTo(0.057 * 4000, 8)
  })

  it('el esperado pondera por probabilidad y el peor es el mínimo', () => {
    const esperado = r.rets[0] * 0.6 + r.rets[1] * 0.4
    expect(r.esperado).toBeCloseTo(esperado, 10)
    expect(r.peor).toBe(Math.min(...r.rets))
    expect(r.iPeor).toBe(r.rets.indexOf(r.peor))
  })

  it('una acción que no está en el universo entra igual, con perfil estimado', () => {
    const conDesconocida = resultadoPosiciones([...POS, { ticker: 'XXX', nombre: 'Rara', clase: 'Cedear', valor: 1000 }], UNIVERSO, [MEJORA])!
    expect(conDesconocida.filas).toHaveLength(3)
    expect(conDesconocida.filas[2].accion.estimada).toBe(true)
    expect(conDesconocida.valor).toBe(5000)
  })

  it('sin posiciones con valor o sin escenarios devuelve null', () => {
    expect(resultadoPosiciones([], UNIVERSO, [MEJORA])).toBeNull()
    expect(resultadoPosiciones([{ ...POS[0], valor: 0 }], UNIVERSO, [MEJORA])).toBeNull()
    expect(resultadoPosiciones(POS, UNIVERSO, [])).toBeNull()
  })
})

describe('concentración', () => {
  it('una cartera de puros bancos depende sobre todo del riesgo país', () => {
    const soloBancos = resultadoPosiciones([{ ticker: 'BAN', nombre: 'Banco', clase: 'Acciones', valor: 1000 }], UNIVERSO, [MEJORA])!
    const c = concentracion(soloBancos.filas, MEJORA)!
    expect(c.palanca).toBe('rp')
    expect(c.parte).toBeGreaterThan(0.7)
  })

  it('mezclando bancos y tecnológicas la dependencia se reparte', () => {
    const r = resultadoPosiciones(POS, UNIVERSO, [MEJORA])!
    const c = concentracion(r.filas, MEJORA)!
    expect(c.parte).toBeLessThan(0.7)
  })
})
