-- RETIRO DE MERCADERÍA DE LOS SOCIOS (3/12/2026). Leandro: «retiro de mercaderia de socios, como
-- retiro, hay que hacerlo como baja de stock contemplarlo y publicarlo y ordenarlo bien con criterio».
--
-- Criterio: lo que se lleva un socio no es una venta (no hay cobro ni factura) ni una merma (no se
-- perdió: lo tiene el socio). Es un RETIRO DEL SOCIO en mercadería, como un retiro de plata:
--   · sale del stock de la sucursal, con su propio tipo de movimiento (`retiro_socio`), así no
--     ensucia las mermas ni las ventas;
--   · queda a nombre del socio, valuado AL COSTO del día (lo que le costó a la empresa) y, como
--     referencia, a precio de góndola (lista Minorista);
--   · se anula devolviendo el stock, nunca se borra.
--
-- Los socios son los usuarios con `es_socio` (hoy Juan Pablo, Jaqueline y Melina).
-- Si el sistema tiene menos de lo que se llevó, el retiro entra igual y el stock queda en negativo,
-- a la vista en «Stock negativo» para contarlo: lo que se llevó un socio nunca se pierde.
--
-- APLICADA por MCP en utemmsmuwocerhmuxrbs en dos partes: retiro_socios_tipo (el valor nuevo del
-- enum tiene que existir antes de usarlo) y retiro_socios.

-- ===== Parte 1 (retiro_socios_tipo) =====
alter type public.tipo_movimiento add value if not exists 'retiro_socio';

-- ===== Parte 2 (retiro_socios) =====
alter table public.usuarios add column if not exists es_socio boolean not null default false;

create table if not exists public.retiros_socios (
  id bigint generated always as identity primary key,
  socio_id uuid not null references public.usuarios(id),
  sucursal_id uuid not null references public.sucursales(id),
  nota text,
  total_costo numeric(14,2) not null default 0,
  total_precio numeric(14,2) not null default 0,
  creado_por uuid references public.usuarios(id),
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por uuid references public.usuarios(id),
  motivo_anulacion text
);
create index if not exists retiros_socios_creado_idx on public.retiros_socios (creado_en desc);
create index if not exists retiros_socios_socio_idx on public.retiros_socios (socio_id, creado_en desc);

create table if not exists public.retiros_socios_items (
  id bigint generated always as identity primary key,
  retiro_id bigint not null references public.retiros_socios(id) on delete cascade,
  producto_id uuid not null references public.productos(id),
  cantidad numeric(12,3) not null check (cantidad > 0),
  costo_unitario numeric(14,2) not null default 0,
  precio_unitario numeric(14,2),
  movimiento_id bigint references public.movimientos_stock(id)
);
create index if not exists retiros_socios_items_retiro_idx on public.retiros_socios_items (retiro_id);

alter table public.retiros_socios enable row level security;
alter table public.retiros_socios_items enable row level security;
revoke all on public.retiros_socios from anon, authenticated;
revoke all on public.retiros_socios_items from anon, authenticated;

-- registrar_movimiento: el retiro del socio pide motivo (como el ajuste y la merma) y puede dejar
-- el stock en negativo (como la venta con «vender sin stock»). Lo demás, igual a la versión viva.
create or replace function public.registrar_movimiento(p_producto_id uuid, p_sucursal_id uuid, p_tipo tipo_movimiento, p_cantidad numeric, p_motivo text default null::text, p_referencia_tipo text default null::text, p_referencia_id text default null::text, p_usuario_id uuid default null::uuid)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_nueva numeric;
  v_id bigint;
begin
  if p_cantidad = 0 then
    raise exception 'La cantidad no puede ser 0';
  end if;
  if p_tipo in ('ajuste','merma','retiro_socio') and coalesce(trim(p_motivo),'') = '' then
    raise exception 'Los movimientos de tipo % requieren motivo', p_tipo;
  end if;
  if p_tipo in ('venta','merma','transferencia_salida','reserva') and p_cantidad > 0 then
    raise exception 'El tipo % debe tener cantidad negativa', p_tipo;
  end if;
  if p_tipo in ('compra','devolucion','transferencia_entrada','liberacion_reserva') and p_cantidad < 0 then
    raise exception 'El tipo % debe tener cantidad positiva', p_tipo;
  end if;

  -- lo que se arma a pedido (las picadas) no lleva stock: el movimiento queda
  -- anotado y el stock no se toca (28/11/2026)
  if exists (select 1 from productos where id = p_producto_id and se_arma_a_pedido) then
    insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
    values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
    returning id into v_id;
    return v_id;
  end if;

  insert into stock (producto_id, sucursal_id, cantidad)
  values (p_producto_id, p_sucursal_id, 0)
  on conflict (producto_id, sucursal_id) do nothing;

  update stock set cantidad = cantidad + p_cantidad
  where producto_id = p_producto_id and sucursal_id = p_sucursal_id
  returning cantidad into v_nueva;

  -- el retiro de un socio entra aunque el sistema tenga menos (3/12/2026): la mercadería ya salió
  if v_nueva < 0 and p_cantidad < 0
     and not (p_tipo = 'venta' and coalesce(current_setting('odb.vender_sin_stock', true), '') = 'si')
     and p_tipo <> 'retiro_socio' then
    raise exception 'Stock insuficiente: la operación dejaría % unidades', v_nueva;
  end if;

  insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
  values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
  returning id into v_id;
  return v_id;
end $function$;

-- Anotar un retiro: todo o nada. p_items = [{ "producto_id": uuid, "cantidad": n }, …]
-- (el mismo producto dos veces se suma). Devuelve el número, los totales y lo que quedó en negativo.
create or replace function public.registrar_retiro_socio(p_socio uuid, p_sucursal uuid, p_items jsonb, p_nota text, p_usuario uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_socio text;
  v_sucursal text;
  v_id bigint;
  v_it record;
  v_costo numeric;
  v_precio numeric;
  v_mov bigint;
  v_queda numeric;
  v_total_costo numeric := 0;
  v_total_precio numeric := 0;
  v_negativos jsonb := '[]'::jsonb;
  v_renglones jsonb := '[]'::jsonb;
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
begin
  select nombre into v_socio from usuarios where id = p_socio and es_socio and activo;
  if v_socio is null then
    raise exception 'Elegí uno de los socios';
  end if;
  select nombre into v_sucursal from sucursales where id = p_sucursal;
  if v_sucursal is null then
    raise exception 'Elegí la sucursal de donde salió';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Sumá al menos un producto';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Son demasiados productos para un solo retiro (más de 200)';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where coalesce((e->>'cantidad')::numeric, 0) <= 0) then
    raise exception 'Cada producto tiene que llevar una cantidad mayor a 0';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              left join productos p on p.id = (e->>'producto_id')::uuid
              where p.id is null) then
    raise exception 'Uno de los productos no existe';
  end if;

  insert into retiros_socios (socio_id, sucursal_id, nota, creado_por)
  values (p_socio, p_sucursal, v_nota, p_usuario)
  returning id into v_id;

  for v_it in
    select p.id as producto_id, p.nombre, p.sku, round(sum((e->>'cantidad')::numeric), 3) as cantidad,
           coalesce(p.costo, 0) as costo
      from jsonb_array_elements(p_items) e
      join productos p on p.id = (e->>'producto_id')::uuid
     group by p.id, p.nombre, p.sku, p.costo
     order by p.nombre
  loop
    v_costo := round(v_it.costo, 2);
    select round(pv.precio_lista, 2) into v_precio from precio_vigente(v_it.producto_id) pv;
    v_mov := registrar_movimiento(
      v_it.producto_id, p_sucursal, 'retiro_socio', -v_it.cantidad,
      format('Retiro de socio N.º %s: %s', v_id, v_socio), 'retiro_socio', v_id::text, p_usuario);
    insert into retiros_socios_items (retiro_id, producto_id, cantidad, costo_unitario, precio_unitario, movimiento_id)
    values (v_id, v_it.producto_id, v_it.cantidad, v_costo, v_precio, v_mov);
    v_total_costo := v_total_costo + round(v_it.cantidad * v_costo, 2);
    v_total_precio := v_total_precio + round(v_it.cantidad * coalesce(v_precio, 0), 2);
    v_renglones := v_renglones || jsonb_build_object('sku', v_it.sku, 'nombre', v_it.nombre, 'cantidad', v_it.cantidad,
      'costo', v_costo, 'precio', v_precio);
    select cantidad into v_queda from stock where producto_id = v_it.producto_id and sucursal_id = p_sucursal;
    if v_queda < 0 then
      v_negativos := v_negativos || jsonb_build_object('nombre', v_it.nombre, 'queda', v_queda);
    end if;
  end loop;

  update retiros_socios set total_costo = v_total_costo, total_precio = v_total_precio where id = v_id;

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (p_usuario, 'retiro_socio', 'retiro_socio', v_id::text, jsonb_build_object(
    'socio', v_socio, 'sucursal', v_sucursal, 'nota', v_nota,
    'total_costo', v_total_costo, 'total_precio', v_total_precio, 'productos', v_renglones));

  return jsonb_build_object('id', v_id, 'socio', v_socio, 'sucursal', v_sucursal,
    'totalCosto', v_total_costo, 'totalPrecio', v_total_precio, 'negativos', v_negativos);
end $$;
revoke all on function public.registrar_retiro_socio(uuid, uuid, jsonb, text, uuid) from public, anon, authenticated;

-- Anular: el stock vuelve a la sucursal y el retiro queda tachado con quién, cuándo y por qué.
create or replace function public.anular_retiro_socio(p_retiro bigint, p_usuario uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_r retiros_socios%rowtype;
  v_it record;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  if v_motivo is null then
    raise exception 'Escribí por qué se anula';
  end if;
  select * into v_r from retiros_socios where id = p_retiro for update;
  if not found then
    raise exception 'Ese retiro no existe';
  end if;
  if v_r.anulado_en is not null then
    raise exception 'Ese retiro ya estaba anulado';
  end if;
  for v_it in select producto_id, cantidad from retiros_socios_items where retiro_id = p_retiro loop
    perform registrar_movimiento(
      v_it.producto_id, v_r.sucursal_id, 'retiro_socio', v_it.cantidad,
      format('Se anuló el retiro de socio N.º %s: %s', p_retiro, v_motivo), 'retiro_socio_anulado', p_retiro::text, p_usuario);
  end loop;
  update retiros_socios set anulado_en = now(), anulado_por = p_usuario, motivo_anulacion = v_motivo where id = p_retiro;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'retiro_socio_anulado', 'retiro_socio', p_retiro::text,
    jsonb_build_object('total_costo', v_r.total_costo, 'socio_id', v_r.socio_id),
    jsonb_build_object('motivo', v_motivo));
  return jsonb_build_object('id', p_retiro, 'anulado', true);
end $$;
revoke all on function public.anular_retiro_socio(bigint, uuid, text) from public, anon, authenticated;

-- ===== Datos (por MCP, no en la migración) =====
-- update usuarios set es_socio = true where nombre in ('Juan Pablo Fernandez', 'Jaqueline cuadrado', 'Melina Orsi');
