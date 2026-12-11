import { describe, expect, it } from 'vitest'
import { ATRASO_AVISO, diasDeAtraso, hoyEnBuenosAires } from './atraso'

describe('atraso de la edición', () => {
  it('cuenta días enteros entre la edición y hoy', () => {
    expect(diasDeAtraso('2026-12-11', '2026-12-11')).toBe(0)
    expect(diasDeAtraso('2026-11-27', '2026-12-11')).toBe(14)
    expect(diasDeAtraso('2026-12-31', '2027-01-01')).toBe(1)
    expect(diasDeAtraso('cualquier cosa', '2026-12-11')).toBeNull()
  })

  it('hoy se calcula en hora de Buenos Aires', () => {
    // 01:30 UTC del 12 son las 22:30 del 11 en Buenos Aires.
    expect(hoyEnBuenosAires(new Date('2026-12-12T01:30:00Z'))).toBe('2026-12-11')
    expect(hoyEnBuenosAires(new Date('2026-12-12T03:30:00Z'))).toBe('2026-12-12')
  })

  it('se avisa recién desde el segundo día', () => {
    expect(ATRASO_AVISO).toBe(2)
  })
})
