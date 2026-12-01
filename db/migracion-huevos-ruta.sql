-- ============================================================
-- ODB — La ruta de los huevos: administración → fiambrería (1/12/2026)
--
-- Leandro, 1/12/2026: «la ruta es: entran a administración por cajón, cajón 12 maples,
-- administración lo pasa a fiambrería y ellos lo dividen».
--
--   1. Administración PASA cajones (12 maples cada uno, de a medio cajón).
--   2. Fiambrería los RECIBE y dice cuántos maples llegaron: si faltan, queda la diferencia.
--   3. Fiambrería los DIVIDE en maples enteros para vender, docenas, medias docenas y
--      rotos, solo con lo que recibió. Cuántos maples hay que abrir lo calcula la base.
--
-- Corrige la primera versión (migracion-huevos-fiambreria.sql), donde el cajón lo abría
-- fiambrería. Lo anotado con aquella versión (enteros en null) no entra en esta cuenta.
--
-- EL STOCK no cambia de regla: pasar y recibir no lo mueven (la factura ya entró como 12
-- maples) y el maple entero tampoco (ya está como maple). Las docenas, las medias y los
-- rotos lo mueven solo si la sucursal vende con ODB.
-- ============================================================

create table if not exists public.huevos_pases (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid not null references public.sucursales(id),
  cajones numeric not null check (cajones > 0 and cajones <= 50 and cajones * 2 = trunc(cajones * 2)),
  maples integer not null check (maples = cajones * 12),
  pasado_por uuid not null references public.usuarios(id),
  pasado_en timestamptz not null default now(),
  -- los maples que llegaron de verdad; null: falta que lo reciban
  recibidos integer check (recibidos between 0 and maples),
  recibido_por uuid references public.usuarios(id),
  recibido_en timestamptz,
  anulado_en timestamptz,
  anulado_por uuid references public.usuarios(id),
  check ((recibidos is null) = (recibido_en is null)),
  check (anulado_en is null or recibidos is null)
);
create index if not exists huevos_pases_por_sucursal on public.huevos_pases (sucursal_id, pasado_en desc);
alter table public.huevos_pases enable row level security;
revoke all on public.huevos_pases from anon, authenticated;

-- los maples que quedan enteros para vender (null: anotado con la primera versión)
alter table public.huevos_fraccionados add column if not exists enteros integer check (enteros >= 0);

-- Los maples que fiambrería recibió y todavía no dividió.
create or replace function public.huevos_maples(p_sucursal uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $function$
  select (coalesce((select sum(p.recibidos) from huevos_pases p where p.sucursal_id = p_sucursal and p.anulado_en is null), 0)
        - coalesce((select sum(h.enteros + h.maples) from huevos_fraccionados h where h.sucursal_id = p_sucursal and h.enteros is not null and h.anulado_en is null), 0))::integer
$function$;

-- Los sueltos: el pozo si la sucursal vende con ODB; si no, la cuenta de lo dividido.
create or replace function public.huevos_sueltos(p_sucursal uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $function$
  select case when (select s.caja_modo_prueba is false from sucursales s where s.id = p_sucursal)
    then coalesce((select st.cantidad from stock st where st.sucursal_id = p_sucursal and st.producto_id = (select pozo from huevos_productos())), 0)::integer
    else coalesce((select sum(h.sueltos) from huevos_fraccionados h where h.sucursal_id = p_sucursal and h.enteros is not null and not h.movio_stock and h.anulado_en is null), 0)::integer
  end
$function$;

-- 1. Administración pasa cajones.
create or replace function public.pasar_huevos(p_sucursal uuid, p_usuario uuid, p_cajones numeric)
returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare v_id uuid;
begin
  if not exists (select 1 from sucursales where id = p_sucursal and activa) then raise exception 'Elegí la sucursal'; end if;
  if coalesce(p_cajones, 0) <= 0 or p_cajones > 50 or p_cajones * 2 <> trunc(p_cajones * 2) then
    raise exception 'Poné cuántos cajones pasás (de a medio cajón, hasta 50)';
  end if;
  insert into huevos_pases (sucursal_id, cajones, maples, pasado_por)
  values (p_sucursal, p_cajones, (p_cajones * 12)::integer, p_usuario)
  returning id into v_id;
  return v_id;
end;
$function$;

-- Se equivocó y todavía no lo recibieron.
create or replace function public.anular_pase_huevos(p_pase uuid, p_usuario uuid)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v huevos_pases%rowtype;
begin
  select * into v from huevos_pases where id = p_pase for update;
  if not found then raise exception 'No encontré ese pase'; end if;
  if v.anulado_en is not null then raise exception 'Ese pase ya se anuló'; end if;
  if v.recibidos is not null then raise exception 'Ese pase ya lo recibió fiambrería: no se puede anular'; end if;
  update huevos_pases set anulado_en = now(), anulado_por = p_usuario where id = p_pase;
end;
$function$;

-- 2. Fiambrería lo recibe y dice cuántos maples llegaron.
create or replace function public.recibir_huevos(p_pase uuid, p_usuario uuid, p_recibidos integer)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v huevos_pases%rowtype;
begin
  select * into v from huevos_pases where id = p_pase for update;
  if not found then raise exception 'No encontré ese pase'; end if;
  if v.anulado_en is not null then raise exception 'Ese pase se anuló: administración no lo pasó'; end if;
  if v.recibidos is not null then raise exception 'Ese pase ya se recibió'; end if;
  if p_recibidos is null or p_recibidos < 0 or p_recibidos > v.maples then
    raise exception 'Poné cuántos maples llegaron (hasta %)', v.maples;
  end if;
  update huevos_pases set recibidos = p_recibidos, recibido_por = p_usuario, recibido_en = now() where id = p_pase;
end;
$function$;

-- Contó mal al recibir: vuelve a «falta recibir», si esos maples no se dividieron.
create or replace function public.deshacer_recepcion_huevos(p_pase uuid, p_usuario uuid, p_jefe boolean default false)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_suc uuid;
  v huevos_pases%rowtype;
begin
  select sucursal_id into v_suc from huevos_pases where id = p_pase;
  if not found then raise exception 'No encontré ese pase'; end if;
  perform pg_advisory_xact_lock(hashtext('huevos:' || v_suc::text));
  select * into v from huevos_pases where id = p_pase for update;
  if v.recibidos is null then raise exception 'Ese pase todavía no se recibió'; end if;
  if not coalesce(p_jefe, false) then
    if v.recibido_por <> p_usuario then raise exception 'Solo lo puede deshacer quien lo recibió, o el dueño'; end if;
    if (v.recibido_en at time zone 'America/Argentina/Buenos_Aires')::date <> (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      raise exception 'Es de otro día: lo deshace el dueño';
    end if;
  end if;
  if huevos_maples(v_suc) - v.recibidos < 0 then
    raise exception 'Esos maples ya se dividieron: primero deshacé lo que se anotó después';
  end if;
  update huevos_pases set recibidos = null, recibido_por = null, recibido_en = null where id = p_pase;
end;
$function$;

-- 3. Fiambrería divide lo que recibió.
create or replace function public.dividir_huevos(
  p_sucursal uuid,
  p_usuario uuid,
  p_enteros integer default 0,
  p_docenas integer default 0,
  p_medias integer default 0,
  p_rotos integer default 0
) returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_vende_con_odb boolean;
  v_maples integer;
  v_sueltos integer;
  v_van integer;
  v_faltan integer;
  v_abrir integer;
  v_p record;
  v_id uuid;
begin
  -- dos personas dividiendo a la vez en la misma sucursal: de a una
  perform pg_advisory_xact_lock(hashtext('huevos:' || p_sucursal::text));
  select caja_modo_prueba is false into v_vende_con_odb from sucursales where id = p_sucursal and activa;
  if not found then raise exception 'Elegí la sucursal'; end if;
  if p_enteros is null or p_docenas is null or p_medias is null or p_rotos is null
     or least(p_enteros, p_docenas, p_medias, p_rotos) < 0 or greatest(p_enteros, p_docenas, p_medias) > 1000 or p_rotos > 10000 then
    raise exception 'Revisá las cantidades';
  end if;
  if p_enteros + p_docenas + p_medias + p_rotos = 0 then raise exception 'Poné en qué los dividiste'; end if;

  v_maples := huevos_maples(p_sucursal);
  v_sueltos := huevos_sueltos(p_sucursal);
  v_van := p_docenas * 12 + p_medias * 6 + p_rotos;
  v_faltan := p_enteros * 30 + v_van - v_maples * 30 - v_sueltos;
  if v_faltan > 0 then
    if v_maples * 30 + v_sueltos <= 0 then raise exception 'No hay huevos para dividir: administración te los tiene que pasar primero'; end if;
    if v_faltan = 1 then raise exception 'Falta 1 huevo: revisá las cantidades'; end if;
    raise exception 'Faltan % huevos: revisá las cantidades', v_faltan;
  end if;
  -- primero los sueltos; después, los maples justos
  v_abrir := ceil(greatest(v_van - v_sueltos, 0) / 30.0)::integer;

  if v_vende_con_odb then
    select * into v_p from huevos_productos();
    if v_p.pozo is null or (v_abrir > 0 and v_p.maple is null) or (p_docenas > 0 and v_p.docena is null) or (p_medias > 0 and v_p.media is null) then
      raise exception 'Falta cargar el maple, la docena o la media docena en Fraccionar';
    end if;
    if v_abrir > 0 then perform fraccionar_producto(v_p.maple, -v_abrir, p_sucursal, p_usuario); end if;
    if p_docenas > 0 then perform fraccionar_producto(v_p.docena, p_docenas, p_sucursal, p_usuario); end if;
    if p_medias > 0 then perform fraccionar_producto(v_p.media, p_medias, p_sucursal, p_usuario); end if;
    if p_rotos > 0 then
      perform registrar_movimiento(v_p.pozo, p_sucursal, 'merma', -p_rotos, 'Huevos rotos al fraccionar', 'huevos_rotos', gen_random_uuid()::text, p_usuario);
    end if;
  end if;

  insert into huevos_fraccionados (sucursal_id, usuario_id, paso, maples, enteros, docenas, medias, rotos, movio_stock)
  values (p_sucursal, p_usuario, 'maple', v_abrir, p_enteros, p_docenas, p_medias, p_rotos, v_vende_con_odb)
  returning id into v_id;
  return v_id;
end;
$function$;

-- «Deshacer» una división: igual que antes, contando solo lo de esta ruta.
create or replace function public.deshacer_huevos(p_id uuid, p_usuario uuid, p_jefe boolean default false)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_suc uuid;
  h huevos_fraccionados%rowtype;
  v_p record;
begin
  select sucursal_id into v_suc from huevos_fraccionados where id = p_id;
  if not found then raise exception 'No encontré esa anotación'; end if;
  perform pg_advisory_xact_lock(hashtext('huevos:' || v_suc::text));
  select * into h from huevos_fraccionados where id = p_id for update;
  if h.anulado_en is not null then raise exception 'Esa anotación ya se deshizo'; end if;
  if not coalesce(p_jefe, false) then
    if h.usuario_id <> p_usuario then raise exception 'Solo la puede deshacer quien la anotó, o el dueño'; end if;
    if (h.creado_en at time zone 'America/Argentina/Buenos_Aires')::date <> (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      raise exception 'Es de otro día: la deshace el dueño';
    end if;
  end if;

  if h.movio_stock then
    select * into v_p from huevos_productos();
    if h.medias > 0 then perform fraccionar_producto(v_p.media, -h.medias, h.sucursal_id, p_usuario); end if;
    if h.docenas > 0 then perform fraccionar_producto(v_p.docena, -h.docenas, h.sucursal_id, p_usuario); end if;
    if h.rotos > 0 then
      perform registrar_movimiento(v_p.pozo, h.sucursal_id, 'ajuste', h.rotos, 'Se deshizo: huevos rotos al fraccionar', 'huevos_rotos', gen_random_uuid()::text, p_usuario);
    end if;
    if h.maples > 0 then perform fraccionar_producto(v_p.maple, h.maples, h.sucursal_id, p_usuario); end if;
  elsif h.enteros is not null
    and coalesce((select sum(x.sueltos) from huevos_fraccionados x where x.sucursal_id = h.sucursal_id and x.enteros is not null and not x.movio_stock and x.anulado_en is null), 0) - h.sueltos < 0 then
    raise exception 'Esos huevos ya se usaron: primero deshacé lo que se anotó después';
  end if;

  update huevos_fraccionados set anulado_en = now(), anulado_por = p_usuario where id = p_id;
end;
$function$;

revoke all on function public.huevos_maples(uuid) from public, anon, authenticated;
revoke all on function public.huevos_sueltos(uuid) from public, anon, authenticated;
revoke all on function public.pasar_huevos(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.anular_pase_huevos(uuid, uuid) from public, anon, authenticated;
revoke all on function public.recibir_huevos(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.deshacer_recepcion_huevos(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.dividir_huevos(uuid, uuid, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.deshacer_huevos(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.huevos_maples(uuid) to service_role;
grant execute on function public.huevos_sueltos(uuid) to service_role;
grant execute on function public.pasar_huevos(uuid, uuid, numeric) to service_role;
grant execute on function public.anular_pase_huevos(uuid, uuid) to service_role;
grant execute on function public.recibir_huevos(uuid, uuid, integer) to service_role;
grant execute on function public.deshacer_recepcion_huevos(uuid, uuid, boolean) to service_role;
grant execute on function public.dividir_huevos(uuid, uuid, integer, integer, integer, integer) to service_role;
grant execute on function public.deshacer_huevos(uuid, uuid, boolean) to service_role;

comment on table public.huevos_pases is
  'Los cajones de huevos que administración le pasa a fiambrería (12 maples cada uno) y cuántos maples recibió fiambrería (1/12/2026).';

-- La primera versión anotaba con esta función. Se borra DESPUÉS de publicar la API nueva:
-- hasta entonces la usa la que está publicada.
-- drop function if exists public.anotar_huevos(uuid, uuid, text, numeric, integer, integer, integer, integer);
