// Corre la migración de Supabase en un Postgres en memoria (PGlite) y prueba la seguridad por filas.
// `auth.users`, `auth.uid()` y los roles de Supabase se simulan con lo mínimo necesario.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { UNIVERSO_BASE } from '../acciones/universo'
import { RUBROS_BASE } from '../riesgo/supuestos'

// Todas las migraciones, en orden: así se prueba la cadena entera y no solo la primera.
const CARPETA = new URL('../../supabase/migrations/', import.meta.url)
const SQL = readdirSync(CARPETA)
  .filter((n) => n.endsWith('.sql'))
  .sort()
  .map((n) => readFileSync(new URL(n, CARPETA), 'utf8'))
  .join('\n;\n')
const ANA = '11111111-1111-1111-1111-111111111111'
const BETO = '22222222-2222-2222-2222-222222222222'

let db: PGlite

async function como(rol: 'anon' | 'authenticated' | 'service_role', usuario?: string) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${usuario ?? ''}'; set role ${rol};`)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema auth to anon, authenticated, service_role;
    insert into auth.users (id) values ('${ANA}'), ('${BETO}');
  `)
  await db.exec(SQL)
})

describe('migración de Supabase', () => {
  it('se puede correr dos veces sin romper nada', async () => {
    await db.exec('reset role')
    await db.exec(SQL)
    const r = await db.query<{ n: number }>('select count(*)::int as n from public.universo_acciones')
    expect(r.rows[0].n).toBe(UNIVERSO_BASE.length)
  })

  it('la carga inicial coincide con los supuestos del código', async () => {
    await db.exec('reset role')
    const rubros = await db.query<Record<string, string>>('select * from public.supuestos_rubros order by orden')
    expect(rubros.rows.map((r) => r.id)).toEqual(RUBROS_BASE.map((r) => r.id))
    for (const fila of rubros.rows) {
      const r = RUBROS_BASE.find((x) => x.id === fila.id)!
      expect([fila.nombre, fila.corto, +fila.ret, +fila.vol, +fila.beta_ar, +fila.beta_global, +fila.golpe_crisis]).toEqual([r.nombre, r.corto, r.ret, r.vol, r.betaAr, r.betaGlobal, r.golpeCrisis])
    }
    const acciones = await db.query<Record<string, string>>('select * from public.universo_acciones')
    expect(acciones.rows).toHaveLength(UNIVERSO_BASE.length)
    for (const a of UNIVERSO_BASE) {
      const f = acciones.rows.find((x) => x.ticker === a.ticker)!
      expect([f.nombre, f.grupo, f.sector, +f.rp, +f.beta, +f.tasas, +f.oil, +f.dolar]).toEqual([a.nombre, a.grupo, a.sector, a.rp, a.beta, a.tasas, a.oil, a.dolar])
    }
  })

  it('un usuario guarda y recupera su cartera, sus selecciones y sus corridas', async () => {
    await como('authenticated', ANA)
    const c = await db.query<{ id: string; user_id: string }>(
      `insert into public.carteras (total_usd, pct, moneda_vista) values (20000, '{"pesos":10,"cedears":90}', 'ARS') returning id, user_id`,
    )
    expect(c.rows[0].user_id).toBe(ANA)
    const id = c.rows[0].id
    await db.query(`insert into public.selecciones (cartera_id, grupo, pesos) values ($1, 'merval', '{"GGAL":100}')`, [id])
    await db.query(`insert into public.corridas (cartera_id, opciones, resultados) values ($1, '{"anios":3}', '{"var95":1290}')`, [id])
    await db.query(`update public.carteras set total_usd = 25000 where id = $1`, [id])

    const leida = await db.query<{ total_usd: string; pct: Record<string, number> }>('select total_usd, pct from public.carteras')
    expect(leida.rows).toHaveLength(1)
    expect(+leida.rows[0].total_usd).toBe(25000)
    expect(leida.rows[0].pct).toEqual({ pesos: 10, cedears: 90 })
    expect((await db.query('select * from public.selecciones')).rows).toHaveLength(1)
    expect((await db.query('select * from public.corridas')).rows).toHaveLength(1)
  })

  it('otro usuario no ve ni puede tocar la cartera ajena', async () => {
    await como('authenticated', BETO)
    expect((await db.query('select * from public.carteras')).rows).toHaveLength(0)
    expect((await db.query('select * from public.selecciones')).rows).toHaveLength(0)
    expect((await db.query('select * from public.corridas')).rows).toHaveLength(0)
    const upd = await db.query('update public.carteras set total_usd = 1')
    expect(upd.affectedRows).toBe(0)
    const del = await db.query('delete from public.carteras')
    expect(del.affectedRows).toBe(0)
    // No puede crear una cartera a nombre de otro ni colgar corridas de una cartera ajena.
    await expect(db.query(`insert into public.carteras (user_id, total_usd) values ('${ANA}', 5)`)).rejects.toThrow()
    await como('service_role')
    const ajena = (await db.query<{ id: string }>('select id from public.carteras')).rows[0].id
    await como('authenticated', BETO)
    await expect(db.query(`insert into public.corridas (cartera_id) values ($1)`, [ajena])).rejects.toThrow()
    // La cartera de Ana sigue intacta.
    await como('authenticated', ANA)
    expect(+(await db.query<{ total_usd: string }>('select total_usd from public.carteras')).rows[0].total_usd).toBe(25000)
  })

  it('sin cuenta no se ven carteras, pero sí las ediciones, cotizaciones y tablas de referencia', async () => {
    await como('service_role')
    await db.exec(`
      insert into public.ediciones (fecha, panorama) values ('2026-11-12', 'Edición de prueba');
      insert into public.cotizaciones (fecha, mep, fuente) values ('2026-11-12', 1500, 'prueba');
    `)
    await como('anon')
    await expect(db.query('select * from public.carteras')).rejects.toThrow()
    expect((await db.query('select * from public.ediciones')).rows).toHaveLength(1)
    expect((await db.query('select * from public.cotizaciones')).rows).toHaveLength(1)
    expect((await db.query('select * from public.supuestos_rubros')).rows).toHaveLength(7)
    expect((await db.query('select * from public.universo_acciones')).rows).toHaveLength(32)
  })

  it('solo la clave de servicio escribe ediciones, cotizaciones y tablas de referencia', async () => {
    for (const rol of ['anon', 'authenticated'] as const) {
      await como(rol, rol === 'authenticated' ? ANA : undefined)
      await expect(db.query(`insert into public.ediciones (fecha) values ('2026-11-13')`)).rejects.toThrow()
      await expect(db.query(`update public.cotizaciones set mep = 1`)).rejects.toThrow()
      await expect(db.query(`delete from public.universo_acciones`)).rejects.toThrow()
      await expect(db.query(`update public.supuestos_rubros set ret = 9`)).rejects.toThrow()
      await expect(db.query(`select * from public.uso_explicar`)).rejects.toThrow()
    }
    await como('service_role')
    // El agente reemplaza la edición del día y borra las viejas.
    await db.exec(`
      insert into public.ediciones (fecha, panorama) values ('2026-11-12', 'Reemplazada')
        on conflict (fecha) do update set panorama = excluded.panorama;
      insert into public.ediciones (fecha, panorama) values ('2026-08-01', 'Vieja');
      delete from public.ediciones where fecha < date '2026-11-12' - 60;
    `)
    const e = await db.query<{ panorama: string }>('select panorama from public.ediciones')
    expect(e.rows.map((x) => x.panorama)).toEqual(['Reemplazada'])
  })

  // Esta prueba existe por un error real: las tablas de Inviu quedaron con las
  // políticas de RLS bien puestas pero sin el GRANT para `authenticated`, así que la
  // app recibía "permission denied" y no guardaba nada. Las políticas no alcanzan:
  // hay que comprobar que el rol de la app puede efectivamente leer y escribir.
  it('un usuario sube sus tenencias y movimientos de Inviu y los recupera', async () => {
    await como('authenticated', ANA)
    const imp = await db.query<{ id: string; user_id: string }>(
      `insert into public.importaciones (tipo, archivo, cuenta, fecha, tc_mep, tc_ccl, filas)
       values ('tenencias', 'Portfolio.xlsx', '123456', '2026-11-27', 1480, 1520, 2) returning id, user_id`,
    )
    expect(imp.rows[0].user_id).toBe(ANA)
    const impId = imp.rows[0].id
    await db.query(
      `insert into public.tenencias (fecha, ticker, importacion_id, nombre, clase, cantidad, precio, monto_ars)
       values ('2026-11-27', 'PAMP', $1, 'Pampa Energía', 'Acciones', 10, 4500, 45000)`,
      [impId],
    )
    await db.query(
      `insert into public.movimientos (comprobante, seccion, ticker, importacion_id, liquidacion, operacion, neto)
       values ('987654', 'instrumentos', 'PAMP', $1, '2026-11-26', 'CPRA', -45000)`,
      [impId],
    )

    // Resubir el mismo día reemplaza la foto en vez de duplicarla.
    await db.query(`delete from public.tenencias where fecha = '2026-11-27'`)
    await db.query(
      `insert into public.tenencias (fecha, ticker, nombre, clase, cantidad, precio, monto_ars)
       values ('2026-11-27', 'PAMP', 'Pampa Energía', 'Acciones', 12, 4500, 54000)`,
    )
    const t = await db.query<{ ticker: string; monto_ars: string; user_id: string }>('select * from public.tenencias')
    expect(t.rows).toHaveLength(1)
    expect([t.rows[0].ticker, +t.rows[0].monto_ars, t.rows[0].user_id]).toEqual(['PAMP', 54000, ANA])
    expect((await db.query('select * from public.movimientos')).rows).toHaveLength(1)
    expect((await db.query('select * from public.importaciones')).rows).toHaveLength(1)
  })

  it('nadie más ve ni toca las tenencias de otro, y sin cuenta no se entra', async () => {
    await como('authenticated', BETO)
    for (const tabla of ['importaciones', 'tenencias', 'movimientos']) {
      expect((await db.query(`select * from public.${tabla}`)).rows).toHaveLength(0)
      expect((await db.query(`delete from public.${tabla}`)).affectedRows).toBe(0)
    }
    expect((await db.query(`update public.tenencias set cantidad = 1`)).affectedRows).toBe(0)
    await expect(
      db.query(`insert into public.tenencias (user_id, fecha, ticker) values ('${ANA}', '2026-11-27', 'GGAL')`),
    ).rejects.toThrow()

    await como('anon')
    for (const tabla of ['importaciones', 'tenencias', 'movimientos']) {
      await expect(db.query(`select * from public.${tabla}`)).rejects.toThrow()
    }

    // Lo de Ana quedó intacto.
    await como('authenticated', ANA)
    expect((await db.query('select * from public.tenencias')).rows).toHaveLength(1)
  })

  it('guardar_edicion guarda la edición del día sin la clave, completa las fuentes y solo la llama el servidor', async () => {
    const ejemplo = JSON.parse(readFileSync(new URL('../../agente/edicion-ejemplo.json', import.meta.url), 'utf8'))
    const { fuentes: _, ...sinFuentes } = { ...ejemplo, fecha: '2026-12-12' }
    await db.exec('reset role')
    await db.query('insert into public.ediciones (fecha) values ($1)', ['2026-09-01'])
    const r = await db.query<{ dia: string }>('select public.guardar_edicion($1::jsonb)::text as dia', [JSON.stringify(sinFuentes)])
    expect(r.rows[0].dia).toBe('2026-12-12')
    const fila = await db.query<{ panorama: string; items: unknown[]; escenarios_acciones: unknown[]; fuentes: { portal: string; url: string }[] }>(
      `select panorama, items, escenarios_acciones, fuentes from public.ediciones where fecha = '2026-12-12'`,
    )
    expect(fila.rows[0].panorama).toBe(ejemplo.panorama)
    expect(fila.rows[0].items).toHaveLength(ejemplo.items.length)
    expect(fila.rows[0].escenarios_acciones).toHaveLength(ejemplo.escenariosAcciones.length)
    const urls = new Set(ejemplo.items.map((i: { url: string }) => i.url))
    expect(fila.rows[0].fuentes).toHaveLength(urls.size)
    // La de más de 60 días se borra; guardar de nuevo la misma fecha la reemplaza.
    expect((await db.query(`select * from public.ediciones where fecha = '2026-09-01'`)).rows).toHaveLength(0)
    await db.query('select public.guardar_edicion($1::jsonb)', [JSON.stringify({ ...sinFuentes, panorama: 'x'.repeat(80) })])
    expect((await db.query<{ n: number }>(`select count(*)::int as n from public.ediciones where fecha = '2026-12-12'`)).rows[0].n).toBe(1)
    // Una edición rota no se guarda.
    await expect(db.query('select public.guardar_edicion($1::jsonb)', [JSON.stringify({ fecha: '2026-12-13' })])).rejects.toThrow(/panorama/)
    // Desde la app no se puede llamar.
    for (const rol of ['anon', 'authenticated'] as const) {
      await como(rol, rol === 'authenticated' ? BETO : undefined)
      await expect(db.query('select public.guardar_edicion($1::jsonb)', [JSON.stringify(sinFuentes)])).rejects.toThrow()
    }
    await db.exec('reset role')
    await db.exec(`delete from public.ediciones where fecha = '2026-12-12'`)
  })

  it('al borrar un usuario se borra todo lo suyo', async () => {
    await db.exec('reset role')
    await db.exec(`delete from auth.users where id = '${ANA}'`)
    for (const tabla of ['carteras', 'selecciones', 'corridas', 'importaciones', 'tenencias', 'movimientos']) {
      expect((await db.query(`select * from public.${tabla}`)).rows).toHaveLength(0)
    }
  })
})
