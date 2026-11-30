import { describe, expect, it } from 'vitest'
import type { Accion } from '../acciones/universo'
import type { Noticia } from './tipos'
import { nombrada, noticiasQueTocan, palabrasClave } from './tocan'

const PAMP: Accion = { ticker: 'PAMP', nombre: 'Pampa Energía', grupo: 'merval', sector: 'Energía', rp: 7, beta: 0.5, tasas: -1, oil: 0.25, dolar: -2 }
const ASML: Accion = { ticker: 'ASML', nombre: 'ASML Holding', grupo: 'cedears', sector: 'Equipos para semiconductores', rp: 0, beta: 1.35, tasas: -8, oil: 0, dolar: 0 }
const KO: Accion = { ticker: 'KO', nombre: 'Coca-Cola', grupo: 'cedears', sector: 'Consumo defensivo', rp: 0, beta: 0.6, tasas: -2, oil: 0, dolar: 0 }

const noticia = (p: Partial<Noticia>): Noticia => ({ titulo: '', resumen: '', canal: '', factorAR: 0, factorGlobal: 0, ...p })

describe('reconocer a la empresa en el texto', () => {
  it('saca las palabras genéricas del nombre', () => {
    expect(palabrasClave('Pampa Energía')).toEqual(['pampa'])
    expect(palabrasClave('Grupo Financiero Galicia')).toEqual(['financiero', 'galicia'])
    expect(palabrasClave('ASML Holding')).toEqual([])
  })

  it('encuentra el ticker y el nombre, con y sin tildes', () => {
    expect(nombrada(PAMP, 'PAMP subió 3% en la rueda')).toBe(true)
    expect(nombrada(PAMP, 'Pampa Energia anunció una inversión')).toBe(true)
    expect(nombrada(ASML, 'ASML recortó su guía')).toBe(true)
  })

  it('un ticker corto no entra dentro de cualquier palabra', () => {
    // "KO" en minúscula o pegado a otra palabra no cuenta.
    expect(nombrada(KO, 'el dato de inflación fue ok para el mercado')).toBe(false)
    expect(nombrada(KO, 'KO cerró en alza')).toBe(true)
  })
})

describe('qué noticia toca qué posición', () => {
  const tasas = noticia({ titulo: 'La Fed sube las tasas', factorGlobal: -0.4 })
  const riesgo = noticia({ titulo: 'El riesgo país supera los 1.000 puntos', factorAR: -0.4 })
  const propia = noticia({ titulo: 'Pampa anuncia una inversión en Vaca Muerta', factorAR: 0.1 })
  const cedears = noticia({ titulo: 'Cambia el ratio de los CEDEARs', factorGlobal: 0.1, ajustes: { cedears: -0.03 } })

  it('la que la nombra gana sobre cualquier otra', () => {
    const t = noticiasQueTocan(PAMP, [tasas, riesgo, propia])
    expect(t[0].noticia).toBe(propia)
    expect(t[0].motivo).toBe('nombrada')
  })

  it('a una tecnológica sin mención la alcanza la noticia de tasas', () => {
    const t = noticiasQueTocan(ASML, [tasas])
    expect(t).toHaveLength(1)
    expect(t[0].motivo).toBe('global')
    expect(t[0].porque).toMatch(/S&P 500/)
  })

  it('a una acción argentina la alcanza el riesgo país y nombra la vía', () => {
    const t = noticiasQueTocan(PAMP, [riesgo])
    expect(t[0].motivo).toBe('argentina')
    expect(t[0].porque).toMatch(/riesgo país/)
  })

  it('un ajuste por rubro alcanza solo al rubro que corresponde', () => {
    expect(noticiasQueTocan(ASML, [cedears])[0].motivo).toBe('rubro')
    expect(noticiasQueTocan(PAMP, [cedears]).some((t) => t.motivo === 'rubro')).toBe(false)
  })

  it('una noticia sin efecto no toca nada', () => {
    const nada = noticia({ titulo: 'Se juega la final del mundial' })
    expect(noticiasQueTocan(PAMP, [nada])).toEqual([])
    expect(noticiasQueTocan(ASML, [nada])).toEqual([])
  })

  it('el riesgo país no alcanza a una tecnológica de EE.UU.', () => {
    expect(noticiasQueTocan(ASML, [riesgo])).toEqual([])
  })
})
