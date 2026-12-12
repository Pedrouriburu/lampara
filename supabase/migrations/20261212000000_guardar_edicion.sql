-- Guarda la edición del día sin pasar por GitHub ni por la clave de servicio.
--
-- La tarea programada valida la edición con `node agente/publicar.mjs --seco` y después la guarda
-- llamando a esta función con el conector de Supabase:
--   select public.guardar_edicion($edicion$ {...la edición en JSON...} $edicion$::jsonb);
-- Hace lo mismo que agente/publicar.mjs: completa las fuentes si faltan, guarda (o reemplaza) la
-- edición de esa fecha y borra las de más de 60 días. Ni anon ni authenticated pueden llamarla.

create or replace function public.guardar_edicion(e jsonb)
returns date
language plpgsql
set search_path = ''
as $$
declare
  dia date;
  fuentes jsonb;
begin
  if jsonb_typeof(e) is distinct from 'object' then
    raise exception 'La edición tiene que ser un objeto JSON.';
  end if;
  if coalesce(e->>'fecha', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Falta la fecha de la edición (AAAA-MM-DD).';
  end if;
  dia := (e->>'fecha')::date;
  if length(coalesce(e->>'panorama', '')) < 60 then
    raise exception 'El panorama falta o es demasiado corto.';
  end if;
  if jsonb_typeof(e->'escenario') is distinct from 'object' then
    raise exception 'Falta el escenario combinado.';
  end if;
  if jsonb_typeof(e->'items') is distinct from 'array' or jsonb_array_length(e->'items') = 0 then
    raise exception 'La edición no tiene noticias.';
  end if;
  if jsonb_typeof(e->'escenariosAcciones') is distinct from 'array' or jsonb_array_length(e->'escenariosAcciones') = 0 then
    raise exception 'La edición no tiene escenarios para acciones.';
  end if;

  -- Si no vienen fuentes, se deducen de las noticias: un par (portal, url) por nota, sin repetir.
  fuentes := e->'fuentes';
  if jsonb_typeof(fuentes) is distinct from 'array' or jsonb_array_length(fuentes) = 0 then
    select coalesce(jsonb_agg(jsonb_build_object('portal', portal, 'url', url) order by primera), '[]'::jsonb)
      into fuentes
      from (
        select it->>'url' as url,
               min(coalesce(nullif(it->>'fuente', ''), split_part(it->>'url', '/', 3))) as portal,
               min(n) as primera
          from jsonb_array_elements(e->'items') with ordinality as t(it, n)
         where it->>'url' like 'https://%'
         group by it->>'url'
      ) f;
  end if;

  insert into public.ediciones (fecha, generada, panorama, escenario, items, escenarios_acciones, fuentes)
  values (
    dia,
    coalesce((e->>'generada')::timestamptz, now()),
    e->>'panorama',
    e->'escenario',
    e->'items',
    e->'escenariosAcciones',
    fuentes
  )
  on conflict (fecha) do update set
    generada = excluded.generada,
    panorama = excluded.panorama,
    escenario = excluded.escenario,
    items = excluded.items,
    escenarios_acciones = excluded.escenarios_acciones,
    fuentes = excluded.fuentes;

  delete from public.ediciones where fecha < dia - 60;
  return dia;
end;
$$;

revoke all on function public.guardar_edicion(jsonb) from public;
revoke all on function public.guardar_edicion(jsonb) from anon, authenticated;
grant execute on function public.guardar_edicion(jsonb) to service_role;
