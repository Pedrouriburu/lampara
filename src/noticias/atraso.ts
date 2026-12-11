// Cuántos días lleva sin salir una edición nueva. Sirve para avisar si el agente dejó de publicar.

/** Fecha de hoy en Buenos Aires, como AAAA-MM-DD. */
export function hoyEnBuenosAires(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** Días enteros entre la fecha de la edición y hoy (0 si es de hoy). Null si la fecha no se entiende. */
export function diasDeAtraso(fecha: string, hoy: string = hoyEnBuenosAires()): number | null {
  const a = Date.parse(fecha + 'T00:00:00Z')
  const b = Date.parse(hoy + 'T00:00:00Z')
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

/** A partir de dos días sin edición nueva se avisa: un día puede ser que todavía no salió la de hoy. */
export const ATRASO_AVISO = 2
