import { describe, expect, it } from 'vitest'
import { RUBROS_BASE } from '../src/riesgo/supuestos.ts'
import { calcular, resumen } from './calibrar.mjs'

// Diez años de datos inventados, con un Merval que depende del riesgo país y del mundo.
function datosDePrueba(meses = 130) {
  const d = { riesgoPais: [], ccl: [], mervalPesos: [], spy: [], tasaEEUU: [] }
  let rp = 800
  let ccl = 10
  let mv = 10000
  let spy = 200
  for (let i = 0; i < meses; i++) {
    const fecha = `${2014 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-28`
    const g = Math.sin(i * 1.3) * 0.04
    const a = Math.cos(i * 0.7) * 0.06
    rp = Math.max(300, rp * (1 - a))
    ccl *= 1.02
    spy *= Math.exp(0.007 + g)
    mv *= Math.exp(0.02 + a + 0.3 * g)
    d.riesgoPais.push({ fecha, valor: rp })
    d.ccl.push({ fecha, valor: ccl })
    d.mervalPesos.push({ fecha, valor: mv })
    d.spy.push({ fecha, valor: spy })
    d.tasaEEUU.push({ fecha, valor: 3 })
  }
  return d
}

describe('calibración completa', () => {
  it('calcula los rubros y los compara con los supuestos', () => {
    const r = calcular(datosDePrueba(), { desde: '2016-01', hasta: '2030-01' })
    expect(r.ok).toBe(true)
    expect(Object.keys(r.rubros).sort()).toEqual(['cedears', 'merval', 'soberanos'])
    expect(r.rubros.merval.actual.vol).toBe(RUBROS_BASE.find((x) => x.id === 'merval').vol)
    expect(r.rubros.merval.betaAr).toBeGreaterThan(0.8)
    expect(r.avisos.join(' ')).toMatch(/BADLAR/)
    expect(resumen(r)).toContain('| merval |')
  })

  it('con ADR usa la canasta como Merval en dólares', () => {
    const d = datosDePrueba()
    const base = d.mervalPesos.map((x, i) => ({ fecha: x.fecha, valor: x.valor / d.ccl[i].valor }))
    d.adrs = Object.fromEntries(['A', 'B', 'C', 'D'].map((t, k) => [t, base.map((x) => ({ fecha: x.fecha, valor: x.valor * (1 + k) }))]))
    const r = calcular(d, { desde: '2016-01', hasta: '2030-01' })
    expect(r.avisos.join(' ')).toMatch(/canasta/)
    // Los cuatro ADR se mueven igual que el Merval en dólares: mismos parámetros.
    const sinAdr = calcular(datosDePrueba(), { desde: '2016-01', hasta: '2030-01' })
    expect(r.rubros.merval.vol).toBeCloseTo(sinAdr.rubros.merval.vol, 10)
  })

  it('si falta una serie clave lo dice y no inventa números', () => {
    const d = datosDePrueba()
    delete d.riesgoPais
    const r = calcular(d)
    expect(r.ok).toBe(false)
    expect(r.avisos.join(' ')).toMatch(/riesgoPais/)
  })

  it('con pocos meses en común no calibra', () => {
    const r = calcular(datosDePrueba(30), { desde: '2014-01', hasta: '2030-01' })
    expect(r.ok).toBe(false)
  })
})
