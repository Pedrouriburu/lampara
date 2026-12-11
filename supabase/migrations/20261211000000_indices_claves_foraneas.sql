-- Índices para las tres claves foráneas que Supabase marcaba sin índice (Mi cartera / Inviu).
-- Sin ellos, borrar una importación o listar las de un usuario recorre la tabla entera.
create index if not exists importaciones_por_usuario on public.importaciones (user_id);
create index if not exists tenencias_por_importacion on public.tenencias (importacion_id);
create index if not exists movimientos_por_importacion on public.movimientos (importacion_id);
