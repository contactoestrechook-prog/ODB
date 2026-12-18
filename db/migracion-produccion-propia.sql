-- ============================================================
-- ODB — Salón › «Producción»: las chicas suman lo que hacen (18/12/2026)
--
-- Juan Pablo, 18/12/2026, con foto del Salón de Sant Thomas (Armar pedidos · Para entregar ·
-- Armados · Huevos · Stock): «me faltaría agregarlo de picadas, sándwich de miga, picadas
-- chicas, grandes, para que las chicas ingresen… que sea más fácil, porque si no yo tengo que
-- entrar ahora por remito y todo, y no me interesa».
--
-- Hasta hoy lo hecho en casa entraba por «Sumar mercadería por remito» con el proveedor
-- «Produccion Propia ODB» (OC #407 y #408 del 18/12). Ahora:
--   · productos.produccion_propia marca lo que se hace en ODB (las picadas y los sándwiches
--     de miga): es lo que aparece en la pestaña;
--   · anotar_produccion() suma al stock de la sucursal (movimiento «compra», referencia
--     «produccion_propia») y deja anotado quién y cuándo, todo junto o nada;
--   · deshacer_produccion() lo saca si se equivocaron: quien lo cargó, el mismo día; otro
--     día, el dueño o el gerente. Si ya se vendieron, no deja: el stock no queda negativo.
-- Necesita registrar_movimiento() de migracion-picadas-con-stock.sql (las picadas suman).
-- ============================================================

alter table public.productos add column if not exists produccion_propia boolean not null default false;

-- lo que se hace en ODB y se vende hoy (las dos «Picada San Valentin» quedan afuera: se
-- marcan cuando vuelvan)
update public.productos set produccion_propia = true
 where activo and sku in (
   'L3652',  -- Combo Picada Box
   'L4418',  -- Picada ODB XL
   'L4429',  -- Picada ODB XXL
   'L10001', -- Picada Solo quesos
   'L13393', -- Sandwich de Miga Clasico x4
   'L13521', -- Sandwich de Miga Clasico x 10
   'L13720'  -- Sandwich de Miga Clasico x 12
 );

create table if not exists public.produccion_propia_cargas (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid not null references public.sucursales(id),
  producto_id uuid not null references public.productos(id),
  cantidad integer not null check (cantidad > 0 and cantidad <= 500),
  usuario_id uuid not null references public.usuarios(id),
  creado_en timestamptz not null default now(),
  movimiento_id bigint,
  deshecho_en timestamptz,
  deshecho_por uuid references public.usuarios(id),
  check ((deshecho_en is null) = (deshecho_por is null))
);
create index if not exists produccion_propia_cargas_por_sucursal on public.produccion_propia_cargas (sucursal_id, creado_en desc);
alter table public.produccion_propia_cargas enable row level security;
revoke all on public.produccion_propia_cargas from anon, authenticated;

-- Suma lo que se hizo. p_items: [{"productoId": "…", "cantidad": 10}, …]. Todo o nada.
create or replace function public.anotar_produccion(p_sucursal uuid, p_usuario uuid, p_items jsonb)
returns integer
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_item jsonb;
  v_producto uuid;
  v_cantidad numeric;
  v_nombre text;
  v_id uuid;
  v_mov bigint;
  v_n integer := 0;
begin
  if p_usuario is null then raise exception 'Volvé a entrar al sistema'; end if;
  if not exists (select 1 from sucursales where id = p_sucursal and activa) then raise exception 'Elegí la sucursal'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Poné cuánto hicieron';
  end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Son demasiados renglones juntos: cargalos en dos veces'; end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    begin
      v_producto := (v_item->>'productoId')::uuid;
      v_cantidad := (v_item->>'cantidad')::numeric;
    exception when others then
      raise exception 'Revisá lo que cargaste';
    end;
    select nombre into v_nombre from productos where id = v_producto and activo and produccion_propia;
    if not found then raise exception 'Eso no es de producción propia: avisale al dueño'; end if;
    if v_cantidad is null or v_cantidad <= 0 or v_cantidad > 500 or v_cantidad <> trunc(v_cantidad) then
      raise exception 'Revisá la cantidad de %: va de 1 a 500, sin decimales', v_nombre;
    end if;

    v_id := gen_random_uuid();
    v_mov := registrar_movimiento(v_producto, p_sucursal, 'compra', v_cantidad, 'Producción propia', 'produccion_propia', v_id::text, p_usuario);
    insert into produccion_propia_cargas (id, sucursal_id, producto_id, cantidad, usuario_id, movimiento_id)
    values (v_id, p_sucursal, v_producto, v_cantidad::integer, p_usuario, v_mov);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

-- Se equivocaron: lo saca del stock y queda tachado.
create or replace function public.deshacer_produccion(p_id uuid, p_usuario uuid, p_jefe boolean default false)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  c produccion_propia_cargas%rowtype;
  v_hay numeric;
begin
  select * into c from produccion_propia_cargas where id = p_id for update;
  if not found then raise exception 'No encontré esa carga'; end if;
  if c.deshecho_en is not null then raise exception 'Esa carga ya se deshizo'; end if;
  if not coalesce(p_jefe, false) then
    if c.usuario_id is distinct from p_usuario then raise exception 'Solo la puede deshacer quien la cargó, o el dueño'; end if;
    if (c.creado_en at time zone 'America/Argentina/Buenos_Aires')::date <> (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      raise exception 'Es de otro día: la deshace el dueño';
    end if;
  end if;

  select coalesce((select cantidad from stock where producto_id = c.producto_id and sucursal_id = c.sucursal_id for update), 0) into v_hay;
  if v_hay < c.cantidad then
    raise exception 'No se puede deshacer: en el stock quedan % y esta carga fue de %. Se vendieron o se movieron', trim_scale(v_hay), c.cantidad;
  end if;

  perform registrar_movimiento(c.producto_id, c.sucursal_id, 'ajuste', -c.cantidad, 'Se deshizo una carga de producción propia', 'produccion_propia_deshecha', c.id::text, p_usuario);
  update produccion_propia_cargas set deshecho_en = now(), deshecho_por = p_usuario where id = p_id;
end;
$function$;

revoke all on function public.anotar_produccion(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.deshacer_produccion(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.anotar_produccion(uuid, uuid, jsonb) to service_role;
grant execute on function public.deshacer_produccion(uuid, uuid, boolean) to service_role;
