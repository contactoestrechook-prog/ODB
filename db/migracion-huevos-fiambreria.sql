-- ============================================================
-- ODB — Fiambrería fracciona los huevos (1/12/2026)
--
-- Leandro, 1/12/2026: «falta todo el fraccionamiento de huevos que llevan por cajones,
-- de cajones los pasan a maple y de maple lo pasan a docena y media docena, a ellos».
-- Es la regla del dueño del 3/9/2026 («las chicas de fiambrería fraccionan por docena,
-- media docena o maple»), que quedó en la pantalla Fraccionar para caja y depósito
-- porque el rol Fiambrería todavía no existía.
--
-- Las medidas: cajón = 12 maples (las compras del 13/11 y del 24/11: medio cajón
-- entró como 6 maples y uno entero como 12), maple = 30 huevos, docena = 12, media = 6.
--
-- EL STOCK:
--   · Cajón → maples NO mueve stock: la factura ya entra como 12 maples.
--   · Maple → docenas y medias mueve stock SOLO si la sucursal vende con ODB
--     (caja_modo_prueba = false), con las mismas fracciones de la pantalla Fraccionar.
--   · Mientras venda con el sistema anterior queda anotado y el stock no se toca: cada
--     carga deja ODB = lo que dice ese sistema (regla del 24/11/2026). El pozo y la
--     docena no están en ese sistema: moverlos dejaría huevos contados dos veces.
-- ============================================================

create table if not exists public.huevos_fraccionados (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid not null references public.sucursales(id),
  usuario_id uuid not null references public.usuarios(id),
  creado_en timestamptz not null default now(),
  paso text not null check (paso in ('cajon', 'maple')),
  cajones numeric not null default 0 check (cajones >= 0),
  -- cajón: los maples que salieron; maple: los maples que se abrieron
  maples integer not null default 0 check (maples >= 0),
  docenas integer not null default 0 check (docenas >= 0),
  medias integer not null default 0 check (medias >= 0),
  rotos integer not null default 0 check (rotos >= 0),
  -- cuánto cambió la cuenta de huevos sueltos
  sueltos integer not null generated always as
    (case when paso = 'maple' then maples * 30 - docenas * 12 - medias * 6 - rotos else 0 end) stored,
  movio_stock boolean not null default false,
  anulado_en timestamptz,
  anulado_por uuid references public.usuarios(id)
);
create index if not exists huevos_fraccionados_por_sucursal on public.huevos_fraccionados (sucursal_id, creado_en desc);

-- solo el servidor (service_role)
alter table public.huevos_fraccionados enable row level security;
revoke all on public.huevos_fraccionados from anon, authenticated;

-- El pozo y sus presentaciones, por lo que lleva cada una (no por código).
create or replace function public.huevos_productos(out pozo uuid, out maple uuid, out docena uuid, out media uuid)
language sql stable security definer set search_path to 'public'
as $function$
  select z.id,
         (select p.id from productos p where p.fraccion_de = z.id and p.activo and p.unidades_por_fraccion = 30 order by p.sku limit 1),
         (select p.id from productos p where p.fraccion_de = z.id and p.activo and p.unidades_por_fraccion = 12 order by p.sku limit 1),
         (select p.id from productos p where p.fraccion_de = z.id and p.activo and p.unidades_por_fraccion = 6 order by p.sku limit 1)
    from productos z where z.sku = 'HUEVOS-GRANEL'
$function$;

-- Los huevos sueltos que hay: el pozo si la sucursal vende con ODB; si no, la cuenta de lo anotado.
create or replace function public.huevos_sueltos(p_sucursal uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $function$
  select case when (select s.caja_modo_prueba is false from sucursales s where s.id = p_sucursal)
    then coalesce((select st.cantidad from stock st where st.sucursal_id = p_sucursal and st.producto_id = (select pozo from huevos_productos())), 0)::integer
    else coalesce((select sum(h.sueltos) from huevos_fraccionados h where h.sucursal_id = p_sucursal and not h.movio_stock and h.anulado_en is null), 0)::integer
  end
$function$;

create or replace function public.anotar_huevos(
  p_sucursal uuid,
  p_usuario uuid,
  p_paso text,
  p_cajones numeric default 0,
  p_maples integer default 0,
  p_docenas integer default 0,
  p_medias integer default 0,
  p_rotos integer default 0
) returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_vende_con_odb boolean;
  v_quedan integer;
  v_p record;
  v_id uuid;
begin
  -- dos personas anotando a la vez en la misma sucursal: de a una
  perform pg_advisory_xact_lock(hashtext('huevos:' || p_sucursal::text));
  select caja_modo_prueba is false into v_vende_con_odb from sucursales where id = p_sucursal and activa;
  if not found then raise exception 'Elegí la sucursal'; end if;

  if p_paso = 'cajon' then
    if coalesce(p_cajones, 0) <= 0 or p_cajones > 50 or p_cajones * 2 <> trunc(p_cajones * 2) then
      raise exception 'Poné cuántos cajones abriste (de a medio cajón, hasta 50)';
    end if;
    insert into huevos_fraccionados (sucursal_id, usuario_id, paso, cajones, maples)
    values (p_sucursal, p_usuario, 'cajon', p_cajones, (p_cajones * 12)::integer)
    returning id into v_id;
    return v_id;
  end if;

  if p_paso is distinct from 'maple' then raise exception 'No entendí qué se anota'; end if;
  if least(p_maples, p_docenas, p_medias, p_rotos) < 0 or greatest(p_maples, p_docenas, p_medias) > 1000 or p_rotos > 10000
     or p_maples is null or p_docenas is null or p_medias is null or p_rotos is null then
    raise exception 'Revisá las cantidades';
  end if;
  if p_maples + p_docenas + p_medias + p_rotos = 0 then raise exception 'Poné qué abriste o qué armaste'; end if;

  v_quedan := huevos_sueltos(p_sucursal) + p_maples * 30 - p_docenas * 12 - p_medias * 6 - p_rotos;
  if v_quedan < 0 then
    raise exception 'Faltan % huevos: abrí otro maple o armá menos', -v_quedan;
  end if;

  if v_vende_con_odb then
    select * into v_p from huevos_productos();
    if v_p.pozo is null or (p_maples > 0 and v_p.maple is null) or (p_docenas > 0 and v_p.docena is null) or (p_medias > 0 and v_p.media is null) then
      raise exception 'Falta cargar el maple, la docena o la media docena en Fraccionar';
    end if;
    if p_maples > 0 then perform fraccionar_producto(v_p.maple, -p_maples, p_sucursal, p_usuario); end if;
    if p_docenas > 0 then perform fraccionar_producto(v_p.docena, p_docenas, p_sucursal, p_usuario); end if;
    if p_medias > 0 then perform fraccionar_producto(v_p.media, p_medias, p_sucursal, p_usuario); end if;
    if p_rotos > 0 then
      perform registrar_movimiento(v_p.pozo, p_sucursal, 'merma', -p_rotos, 'Huevos rotos al fraccionar', 'huevos_rotos', gen_random_uuid()::text, p_usuario);
    end if;
  end if;

  insert into huevos_fraccionados (sucursal_id, usuario_id, paso, maples, docenas, medias, rotos, movio_stock)
  values (p_sucursal, p_usuario, 'maple', p_maples, p_docenas, p_medias, p_rotos, v_vende_con_odb)
  returning id into v_id;
  return v_id;
end;
$function$;

-- «Deshacer»: quien lo anotó, el mismo día; el dueño y el gerente, siempre. Si movió
-- stock, hace los movimientos al revés (nada se borra).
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
  elsif coalesce((select sum(x.sueltos) from huevos_fraccionados x where x.sucursal_id = h.sucursal_id and not x.movio_stock and x.anulado_en is null), 0) - h.sueltos < 0 then
    raise exception 'Esos huevos ya se usaron: primero deshacé lo que se anotó después';
  end if;

  update huevos_fraccionados set anulado_en = now(), anulado_por = p_usuario where id = p_id;
end;
$function$;

revoke all on function public.huevos_productos() from public, anon, authenticated;
revoke all on function public.huevos_sueltos(uuid) from public, anon, authenticated;
revoke all on function public.anotar_huevos(uuid, uuid, text, numeric, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.deshacer_huevos(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.huevos_productos() to service_role;
grant execute on function public.huevos_sueltos(uuid) to service_role;
grant execute on function public.anotar_huevos(uuid, uuid, text, numeric, integer, integer, integer, integer) to service_role;
grant execute on function public.deshacer_huevos(uuid, uuid, boolean) to service_role;

comment on table public.huevos_fraccionados is
  'Lo que fiambrería hace con los huevos: cajón a maples y maple a docenas y medias, con quién y cuándo. Mueve stock solo si la sucursal vende con ODB (1/12/2026).';
