import { describe, expect, it } from 'vitest'
import {
  calibrarRubro,
  canasta,
  cierresMensuales,
  correlacion,
  desvio,
  diferencias,
  dividir,
  factores,
  indiceSoberano,
  precioBono,
  mesesComunes,
  peorVentana,
  retornosLog,
  variacion,
} from './estadistica.mjs'

describe('calibración: series mensuales', () => {
  it('se queda con el último valor de cada mes y descarta valores rotos', () => {
    const s = cierresMensuales([
      { fecha: '2024-01-31', valor: 3 },
      { fecha: '2024-01-02', valor: 1 },
      { fecha: '2024-02-15', valor: 5 },
      { fecha: '2024-02-20', valor: 0 },
      { fecha: '2024-03', valor: NaN },
    ])
    expect([...s]).toEqual([
      ['2024-01', 3],
      ['2024-02', 5],
    ])
  })

  it('pasa a dólares y alinea meses comunes', () => {
    const merval = new Map([
      ['2024-01', 1000],
      ['2024-02', 1200],
      ['2024-03', 1500],
    ])
    const ccl = new Map([
      ['2024-02', 1000],
      ['2024-03', 1000],
    ])
    expect([...dividir(merval, ccl)]).toEqual([
      ['2024-02', 1.2],
      ['2024-03', 1.5],
    ])
    expect(mesesComunes([merval, ccl])).toEqual(['2024-02', '2024-03'])
    expect(mesesComunes([merval, ccl], '2024-01', '2024-03')).toEqual(['2024-02'])
    expect(variacion(merval, '2024-01', '2024-03')).toBeCloseTo(0.5, 12)
    expect(variacion(merval, '2023-12', '2024-03')).toBeNull()
  })

  it('la canasta promedia las variaciones de las series con dato', () => {
    const a = new Map([
      ['1', 100],
      ['2', 110],
      ['3', 121],
    ])
    const b = new Map([
      ['1', 50],
      ['2', 45],
    ])
    const c = canasta([a, b], 2)
    // Mes 2: (+10% − 10%) / 2 = 0. Mes 3 tiene una sola serie: no alcanza el mínimo y se corta.
    expect([...c]).toEqual([
      ['1', 100],
      ['2', 100],
    ])
    expect([...canasta([a, b], 1)].at(-1)[1]).toBeCloseTo(110, 10)
  })

  it('retornos y diferencias entre meses seguidos', () => {
    const s = new Map([
      ['a', 100],
      ['b', 110],
      ['c', 99],
    ])
    const r = retornosLog(s, ['a', 'b', 'c'])
    expect(r[0]).toBeCloseTo(Math.log(1.1), 12)
    expect(r[1]).toBeCloseTo(Math.log(0.9), 12)
    expect(diferencias(s, ['a', 'b', 'c'])).toEqual([10, -11])
  })
})

describe('calibración: parámetros', () => {
  // Datos sintéticos con relaciones conocidas.
  const n = 240
  const rand = (() => {
    let a = 7
    return () => {
      a = (a * 1103515245 + 12345) % 2147483648
      return a / 2147483648
    }
  })()
  const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand())
  const g = Array.from({ length: n }, normal)
  const a = Array.from({ length: n }, normal)
  const spx = g.map((v) => 0.04 * v)
  // El riesgo país sube cuando cae el mundo y por razones propias.
  const dRp = g.map((v, i) => -30 * v - 80 * a[i])

  it('los factores quedan estandarizados y sin correlación entre sí', () => {
    const { zA, zG } = factores(spx, dRp)
    expect(desvio(zA)).toBeCloseTo(1, 10)
    expect(desvio(zG)).toBeCloseTo(1, 10)
    expect(Math.abs(correlacion(zA, zG))).toBeLessThan(1e-10)
  })

  it('recupera las sensibilidades de un activo armado con ellas', () => {
    const f = factores(spx, dRp)
    const propio = Array.from({ length: n }, normal)
    const rets = f.zA.map((za, i) => 0.1 * (0.8 * za + 0.3 * f.zG[i] + Math.sqrt(1 - 0.64 - 0.09) * propio[i]))
    const c = calibrarRubro(rets, f)
    expect(c.betaAr).toBeGreaterThan(0.7)
    expect(c.betaAr).toBeLessThan(0.9)
    expect(c.betaGlobal).toBeGreaterThan(0.18)
    expect(c.betaGlobal).toBeLessThan(0.42)
    expect(c.betaAr ** 2 + c.betaGlobal ** 2).toBeLessThanOrEqual(1)
    expect(c.vol).toBeGreaterThan(0.3)
    expect(c.vol).toBeLessThan(0.4)
  })

  it('la peor ventana acumula meses seguidos', () => {
    const rets = [0.1, Math.log(0.5), Math.log(0.8), 0.2]
    expect(peorVentana(rets, 1)).toBeCloseTo(-0.5, 12)
    expect(peorVentana(rets, 2)).toBeCloseTo(-0.6, 12)
    expect(peorVentana(rets, 5)).toBeNaN()
  })

  it('el índice de soberanos cae cuando sube el riesgo país, con convexidad', () => {
    expect(precioBono(0.07, 0.07, 8)).toBeCloseTo(100, 10)
    const meses = ['a', 'b', 'c']
    const tasa = new Map(meses.map((m) => [m, 4]))
    const rp = new Map([
      ['a', 300],
      ['b', 300],
      ['c', 2300],
    ])
    const s = indiceSoberano(meses, tasa, rp)
    // Sin cambios de tasa, el bono a la par rinde el cupón del mes.
    expect(s.get('b')).toBeCloseTo(100 * (1 + 0.07 / 12), 10)
    // Dos mil puntos más de riesgo país: cae ~62%, fuerte pero lejos del −100% que da duración × suba.
    const caida = s.get('c') / s.get('b') - 1
    expect(caida).toBeLessThan(-0.5)
    expect(caida).toBeGreaterThan(-0.7)
  })
})
