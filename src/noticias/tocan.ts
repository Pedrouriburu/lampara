// Qué noticia del día toca qué posición, y por qué.
//
// Hay dos maneras de que una noticia alcance a una acción: que la nombre, o que mueva una
// palanca a la que esa acción es sensible. La segunda es la que importa y la que no se ve
// a simple vista: una suba de tasas en EE.UU. no nombra a ninguna empresa y mueve a todas.
// Funciones puras.

import type { Accion } from '../acciones/universo'
import type { Noticia } from './tipos'

export type Motivo = 'nombrada' | 'rubro' | 'argentina' | 'global'

export interface Toque {
  noticia: Noticia
  motivo: Motivo
  /** Por qué esta noticia alcanza a esta posición, en una línea. */
  porque: string
  /** Peso del toque, para ordenar. */
  fuerza: number
}

/** Palabras del nombre de una empresa que no la identifican. */
const GENERICAS = new Set([
  'grupo',
  'banco',
  'holding',
  'cedear',
  'argentina',
  'argentinos',
  'energia',
  'energía',
  'sociedad',
  'anonima',
  'anónima',
  'compania',
  'compañía',
  'corporation',
  'company',
  'inc',
  'etf',
  'index',
  'indice',
  'índice',
  'oro',
  'del',
  'los',
  'las',
  'para',
])

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Palabras del nombre que sirven para reconocer a la empresa en un texto. */
export function palabrasClave(nombre: string): string[] {
  return sinTildes(nombre)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5 && !GENERICAS.has(w))
}

/** ¿El texto nombra a esta acción, por ticker o por nombre? */
export function nombrada(a: Accion, texto: string): boolean {
  // El ticker se busca respetando mayúsculas: así "KO" no entra en cualquier palabra.
  if (a.ticker.length >= 2 && new RegExp(`\\b${a.ticker}\\b`).test(texto)) return true
  const plano = sinTildes(texto).toLowerCase()
  return palabrasClave(a.nombre).some((w) => plano.includes(w))
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

/** Las noticias que alcanzan a esta acción, de la más fuerte a la más débil. */
export function noticiasQueTocan(a: Accion, noticias: readonly Noticia[]): Toque[] {
  const toques: Toque[] = []
  for (const n of noticias) {
    const texto = [n.titulo, n.resumen, n.canal].filter(Boolean).join(' \n ')
    const fAR = num(n.factorAR)
    const fG = num(n.factorGlobal)
    const ajuste = num(n.ajustes?.[a.grupo])

    if (nombrada(a, texto)) {
      toques.push({ noticia: n, motivo: 'nombrada', porque: 'la nombra', fuerza: 3 })
      continue
    }
    if (ajuste !== 0) {
      toques.push({ noticia: n, motivo: 'rubro', porque: `mueve ${a.grupo === 'merval' ? 'al Merval' : 'a los CEDEARs'} en particular`, fuerza: 2 + Math.abs(ajuste) })
      continue
    }
    // Sensibilidad a lo local: riesgo país o dólar.
    const local = Math.max(Math.abs(a.rp) / 10, Math.abs(a.dolar) / 10)
    if (Math.abs(fAR) >= 0.1 && local >= 0.3) {
      const via = Math.abs(a.rp) >= Math.abs(a.dolar) ? 'el riesgo país' : 'el dólar'
      toques.push({ noticia: n, motivo: 'argentina', porque: `mueve lo local, y esta acción sigue ${via}`, fuerza: Math.abs(fAR) * local })
      continue
    }
    // Sensibilidad a lo global: bolsas o tasas de EE.UU.
    const global = Math.max(Math.abs(a.beta), Math.abs(a.tasas) / 10)
    if (Math.abs(fG) >= 0.1 && global >= 0.3) {
      const via = Math.abs(a.beta) >= Math.abs(a.tasas) / 10 ? 'al S&P 500' : 'a las tasas de EE.UU.'
      toques.push({ noticia: n, motivo: 'global', porque: `mueve al mundo, y esta acción sigue ${via}`, fuerza: Math.abs(fG) * global })
    }
  }
  return toques.sort((x, y) => y.fuerza - x.fuerza)
}
