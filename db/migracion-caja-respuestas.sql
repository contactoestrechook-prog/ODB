-- LA CAJA SEGÚN LAS RESPUESTAS DE JUAN PABLO (1/12/2026)
--
-- Juan Pablo, en la página de imprevistos de la caja:
--  1. Sin stock, con el producto en la mano: «Se deja facturar pero se arma un informe
--     diario a administración para que haga los controles y correcciones necesarias».
--  2. «Sin precio no se factura no se vende. Sin código si» (no cambia la base).
--  3. Góndola más barata: «Se cobra el de góndola con pin autorizante de encargado».
--  4. Anular: «La cajera puede anularlo con pin supervisor no del dueño».
--  5. Plata al anular: «Según mercado pago». Leandro: «mercado pago está interno, así que
--     las devoluciones entiendo que también serán de la misma manera».
--  12. Leandro: «el punto 12 está mal hecho, no puede perder ventas el sistema si se
--     corta el sistema».
--
-- Va ANTES que la API. La API anterior sigue andando igual con esto aplicado: nadie
-- vende en negativo ni cambia un precio si el servidor no manda las marcas nuevas.

begin;

-- ---------------------------------------------------------------------------
-- 1. Lo que administración tiene que mirar (el informe diario sale de acá)
-- ---------------------------------------------------------------------------
create table if not exists caja_controles (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('sin_stock', 'precio_gondola', 'anulacion', 'sin_red')),
  venta_id uuid not null references ventas(id),
  producto_id uuid references productos(id),
  sucursal_id uuid references sucursales(id),
  datos jsonb not null default '{}'::jsonb,
  cajero_id uuid references usuarios(id),
  autorizado_por uuid references usuarios(id),
  creado_en timestamptz not null default now(),
  revisado_por uuid references usuarios(id),
  revisado_en timestamptz,
  revision_nota text
);
create index if not exists caja_controles_por_dia on caja_controles (creado_en desc);
create index if not exists caja_controles_sin_revisar on caja_controles (creado_en) where revisado_en is null;
alter table caja_controles enable row level security;
revoke all on caja_controles from anon, authenticated;
grant all on caja_controles to service_role;

-- ---------------------------------------------------------------------------
-- 2. Cada devolución de plata por Mercado Pago queda anotada ANTES de pedirla.
--    El id es la clave de repetición: reintentar la misma no devuelve dos veces, y
--    dos devoluciones iguales del mismo pago son dos (antes la clave era pago + monto
--    y Mercado Pago tomaba la segunda como repetida: no devolvía).
-- ---------------------------------------------------------------------------
create table if not exists ventas_reembolsos_mp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id),
  motivo text not null check (motivo in ('anulacion', 'devolucion')),
  mp_payment_id text not null,
  cuenta text not null,
  monto numeric not null check (monto > 0),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'devuelto', 'error')),
  mp_refund_id text,
  intento int not null default 1,   -- sube solo si Mercado Pago RECHAZÓ; si no contestó, se repite con la misma clave
  error text,
  usuario_id uuid references usuarios(id),
  autorizado_por uuid references usuarios(id),
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz
);
create index if not exists ventas_reembolsos_mp_venta on ventas_reembolsos_mp (venta_id);
-- una venta se anula una sola vez: dos pedidos a la vez no crean dos reembolsos
create unique index if not exists ventas_reembolsos_mp_una_anulacion
  on ventas_reembolsos_mp (venta_id) where motivo = 'anulacion';
alter table ventas_reembolsos_mp enable row level security;
revoke all on ventas_reembolsos_mp from anon, authenticated;
grant all on ventas_reembolsos_mp to service_role;

-- ---------------------------------------------------------------------------
-- 3. El PIN del encargado. Vale SOLO para anular y para el precio de góndola.
--    verificar_pin_supervisor no se toca: descuentos, devoluciones, stock y compras
--    siguen pidiendo gerente o dueño.
-- ---------------------------------------------------------------------------
-- para = null: la autorización de siempre. Con valor, sirve solo para eso.
alter table autorizaciones_caja add column if not exists para text;
alter table autorizaciones_caja add column if not exists datos jsonb;

-- Encargado = gerente, o quien tenga el permiso «encargado_caja». El dueño no entra
-- («no del dueño»): sigue anulando con su propio usuario, como hasta hoy.
create or replace function verificar_pin_encargado(p_pin text)
returns table(id uuid, nombre text, rol rol_usuario)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_u record;
  v_ok boolean;
begin
  if coalesce(trim(p_pin), '') = '' then return; end if;
  for v_u in
    select u.id, u.nombre, u.rol, u.pin_firma
    from usuarios u
    where u.activo and u.pin_firma is not null and u.rol <> 'dueno'
      and (u.rol = 'gerente' or 'encargado_caja' = any(coalesce(u.permisos::text[], '{}'::text[])))
    order by u.creado_en
  loop
    if length(v_u.pin_firma) = 60 then
      v_ok := v_u.pin_firma = crypt(p_pin, v_u.pin_firma);
    else
      v_ok := v_u.pin_firma = encode(digest(p_pin, 'sha256'), 'hex');
    end if;
    if v_ok then
      id := v_u.id; nombre := v_u.nombre; rol := v_u.rol;
      return next;
      return;
    end if;
  end loop;
end $function$;
revoke all on function verificar_pin_encargado(text) from public, anon, authenticated;
grant execute on function verificar_pin_encargado(text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. registrar_movimiento: igual que la del 28/11, con dos cambios en el freno:
--    a) una venta de la caja puede dejar el stock en negativo (solo mientras
--       registrar_venta tiene prendida la marca, dentro de la misma operación);
--    b) lo que SUMA stock nunca se frena. Si quedó en −5 y entran 3, queda en −2:
--       antes daba «Stock insuficiente» y no se podía ni cargar la factura.
-- ---------------------------------------------------------------------------
create or replace function registrar_movimiento(
  p_producto_id uuid, p_sucursal_id uuid, p_tipo tipo_movimiento, p_cantidad numeric,
  p_motivo text default null, p_referencia_tipo text default null,
  p_referencia_id text default null, p_usuario_id uuid default null)
returns bigint
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_nueva numeric;
  v_id bigint;
begin
  if p_cantidad = 0 then
    raise exception 'La cantidad no puede ser 0';
  end if;
  if p_tipo in ('ajuste','merma') and coalesce(trim(p_motivo),'') = '' then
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

  if v_nueva < 0 and p_cantidad < 0
     and not (p_tipo = 'venta' and coalesce(current_setting('odb.vender_sin_stock', true), '') = 'si') then
    raise exception 'Stock insuficiente: la operación dejaría % unidades', v_nueva;
  end if;

  insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
  values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
  returning id into v_id;
  return v_id;
end $function$;
revoke all on function registrar_movimiento(uuid, uuid, tipo_movimiento, numeric, text, text, text, uuid) from public, anon, authenticated;
grant execute on function registrar_movimiento(uuid, uuid, tipo_movimiento, numeric, text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. registrar_venta: misma firma. Cada renglón puede traer, y los pone SOLO el
--    servidor (nunca lo que manda la caja):
--      vender_sin_stock        true = si no alcanza, se vende igual y queda el control
--      precio_gondola          precio final por unidad (o por kilo) de la góndola
--      gondola_autorizado_por  quién puso el PIN; sin esto, el precio se rechaza
--    Sin precio de lista no se vende, ni con precio de góndola.
--    entregar_pedido no manda ninguna de las tres: los pedidos siguen igual.
-- ---------------------------------------------------------------------------
create or replace function registrar_venta(
  p_sucursal uuid, p_items jsonb, p_pagos jsonb,
  p_canal canal_venta default 'mostrador', p_cliente_dni text default null,
  p_sesion_caja uuid default null, p_usuario uuid default null, p_venta_id uuid default null,
  p_descuento_extra numeric default 0, p_autorizado_por uuid default null, p_mayorista boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_id uuid := coalesce(p_venta_id, gen_random_uuid());
  v_cliente_id uuid; v_segmento tipo_cliente; v_verificado boolean := false;
  v_mayorista boolean := coalesce(p_mayorista, false);
  v_medio text; v_item record; v_pv record; v_pago record;
  v_lista numeric; v_final numeric; v_factor numeric;
  v_subtotal numeric := 0; v_total numeric := 0; v_suma_pagos numeric := 0;
  v_tipo_cliente tipo_cliente; v_pto_venta int; v_costo numeric;
  v_normal numeric; v_con_gondola boolean; v_hay numeric; v_a_pedido boolean;
begin
  if exists (select 1 from ventas where id = v_id) then
    return jsonb_build_object('venta_id', v_id, 'duplicada', true);
  end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'La venta no tiene renglones'; end if;

  if p_cliente_dni is not null and trim(p_cliente_dni) <> '' then
    select id, tipo, verificado, mayorista into v_cliente_id, v_segmento, v_verificado, v_mayorista
    from clientes where dni = trim(p_cliente_dni);
    if not found then
      insert into clientes (dni) values (trim(p_cliente_dni))
      returning id, tipo, verificado into v_cliente_id, v_segmento, v_verificado;
      v_mayorista := coalesce(p_mayorista, false);
    else
      v_mayorista := coalesce(v_mayorista, false) or coalesce(p_mayorista, false);
    end if;
  end if;

  select p->>'medio' into v_medio from jsonb_array_elements(p_pagos) p order by (p->>'monto')::numeric desc limit 1;

  insert into ventas (id, sucursal_id, sesion_caja_id, cliente_id, canal, subtotal, descuento, total)
  values (v_id, p_sucursal, p_sesion_caja, v_cliente_id, p_canal, 0, 0, 0);

  for v_item in
    select (i->>'producto_id')::uuid producto_id,
           (i->>'cantidad')::numeric cantidad,
           (i->>'precio_unitario')::numeric precio_congelado,
           coalesce((i->>'vender_sin_stock')::boolean, false) vender_sin_stock,
           (i->>'precio_gondola')::numeric precio_gondola,
           (i->>'gondola_autorizado_por')::uuid gondola_autorizado_por
    from jsonb_array_elements(p_items) i
  loop
    if v_item.cantidad <= 0 then raise exception 'Cantidad invalida'; end if;
    v_con_gondola := false;

    if v_item.precio_congelado is not null then
      if v_item.precio_congelado < 0 then raise exception 'Precio invalido'; end if;
      v_lista := v_item.precio_congelado;
      v_final := v_item.precio_congelado;
    else
      select * into v_pv from precio_vigente(v_item.producto_id, now(), v_segmento, v_medio, v_verificado, v_mayorista);
      if v_pv.precio_lista is null then raise exception 'El producto % no tiene precio de lista', v_item.producto_id; end if;
      v_lista := v_pv.precio_lista;
      v_normal := v_pv.precio_final;
      v_final := v_normal;

      if v_item.precio_gondola is not null then
        if v_item.gondola_autorizado_por is null then
          raise exception 'El precio de la góndola requiere el PIN de un encargado';
        end if;
        if v_item.precio_gondola <= 0 then raise exception 'Precio invalido'; end if;
        -- se cobra el más bajo: si con el medio de pago ya salía menos, queda ése
        if v_item.precio_gondola < v_normal then
          v_final := v_item.precio_gondola;
          v_con_gondola := true;
        end if;
      end if;

      -- el PIN del encargado autoriza ese precio aunque quede bajo el costo (por ley
      -- se cobra el de la góndola); si no hay góndola, el freno de siempre
      select costo into v_costo from productos where id = v_item.producto_id;
      if not v_con_gondola and coalesce(v_costo, 0) > 0 and v_final < v_costo and p_autorizado_por is null then
        raise exception 'El producto % se estaria vendiendo por debajo del costo (precio % < costo %). Requiere autorizacion de un supervisor (PIN).',
          v_item.producto_id, round(v_final, 2), v_costo;
      end if;
    end if;

    insert into ventas_items (venta_id, producto_id, cantidad, precio_unitario, costo_unitario, promocion_id)
    select v_id, v_item.producto_id, v_item.cantidad, round(v_final, 2), p.costo, null from productos p where p.id = v_item.producto_id;
    v_subtotal := v_subtotal + round(v_item.cantidad * v_lista, 2);
    v_total := v_total + round(v_item.cantidad * v_final, 2);

    if v_con_gondola then
      insert into caja_controles (tipo, venta_id, producto_id, sucursal_id, datos, cajero_id, autorizado_por)
      values ('precio_gondola', v_id, v_item.producto_id, p_sucursal,
              jsonb_build_object('cantidad', v_item.cantidad, 'precio_caja', round(v_normal, 2),
                                 'precio_gondola', round(v_final, 2),
                                 'bajo_costo', coalesce(v_costo, 0) > 0 and v_final < v_costo),
              p_usuario, v_item.gondola_autorizado_por);
    end if;

    if v_item.vender_sin_stock then
      v_hay := null;
      select cantidad into v_hay from stock
      where producto_id = v_item.producto_id and sucursal_id = p_sucursal for update;
      select coalesce(se_arma_a_pedido, false) into v_a_pedido from productos where id = v_item.producto_id;
      perform set_config('odb.vender_sin_stock', 'si', true);
      perform registrar_movimiento(v_item.producto_id, p_sucursal, 'venta', -v_item.cantidad, null, 'venta', v_id::text, p_usuario);
      perform set_config('odb.vender_sin_stock', '', true);
      if not coalesce(v_a_pedido, false) and v_item.cantidad > coalesce(v_hay, 0) then
        insert into caja_controles (tipo, venta_id, producto_id, sucursal_id, datos, cajero_id)
        values ('sin_stock', v_id, v_item.producto_id, p_sucursal,
                jsonb_build_object('vendido', v_item.cantidad, 'habia', coalesce(v_hay, 0),
                                   'quedo', coalesce(v_hay, 0) - v_item.cantidad),
                p_usuario);
      end if;
    else
      perform registrar_movimiento(v_item.producto_id, p_sucursal, 'venta', -v_item.cantidad, null, 'venta', v_id::text, p_usuario);
    end if;
  end loop;

  if coalesce(p_descuento_extra, 0) > 0 then
    if p_autorizado_por is null then raise exception 'El descuento manual requiere autorizacion de un supervisor'; end if;
    if p_descuento_extra >= v_total then raise exception 'El descuento (%) no puede superar el total (%)', p_descuento_extra, v_total; end if;
    -- el descuento BAJA AL RENGLÓN: si no, cada devolución se acredita sobre el
    -- precio sin descontar y se devuelve más plata de la que entró
    v_factor := (v_total - p_descuento_extra) / v_total;
    update ventas_items set precio_unitario = round(precio_unitario * v_factor, 2) where venta_id = v_id;
    v_total := round(v_total - p_descuento_extra, 2);
  end if;

  for v_pago in select p->>'medio' medio, (p->>'monto')::numeric monto, nullif(trim(coalesce(p->>'terminal', '')), '') terminal from jsonb_array_elements(p_pagos) p
  loop
    if v_pago.monto <= 0 then raise exception 'Monto de pago invalido'; end if;
    insert into pagos (venta_id, medio, monto, terminal) values (v_id, v_pago.medio, v_pago.monto, v_pago.terminal);
    v_suma_pagos := v_suma_pagos + v_pago.monto;
  end loop;
  if round(v_suma_pagos, 2) <> round(v_total, 2) then raise exception 'Los pagos (%) no coinciden con el total (%)', v_suma_pagos, v_total; end if;

  update ventas set subtotal = v_subtotal, descuento = v_subtotal - v_total, total = v_total where id = v_id;

  if coalesce(p_descuento_extra, 0) > 0 then
    insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
    values (p_autorizado_por, 'descuento_caja', 'venta', v_id::text,
            jsonb_build_object('descuento_extra', p_descuento_extra, 'cajero', p_usuario, 'total_final', v_total));
  end if;

  select coalesce(punto_venta_arca, 1) into v_pto_venta from sucursales where id = p_sucursal;
  insert into comprobantes_arca (venta_id, tipo, punto_venta, estado) values (v_id, 'FB', v_pto_venta, 'pendiente');

  if v_cliente_id is not null then v_tipo_cliente := clasificar_cliente(v_cliente_id); end if;

  return jsonb_build_object('venta_id', v_id, 'subtotal', v_subtotal, 'descuento', v_subtotal - v_total,
    'total', v_total, 'tipo_cliente', v_tipo_cliente, 'mayorista', v_mayorista);
end $function$;
revoke all on function registrar_venta(uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, uuid, numeric, uuid, boolean) from public, anon, authenticated;
grant execute on function registrar_venta(uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, uuid, numeric, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. anular_venta: igual que antes, salvo que una venta de PRUEBA no manda nota de
--    crédito a ARCA (nunca tuvo factura). Antes la encolaba siempre, y ahora que
--    también anula la cajera, con las sucursales en modo prueba, iban a juntarse.
-- ---------------------------------------------------------------------------
create or replace function anular_venta(p_venta uuid, p_usuario uuid default null)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_venta ventas%rowtype;
  v_item record;
  v_pv integer;
  v_devuelta numeric;
  v_resto numeric;
  v_acreditado numeric;
  v_nc numeric;
begin
  select * into v_venta from ventas where id = p_venta for update;
  if not found then raise exception 'No existe la venta'; end if;
  if v_venta.estado <> 'completada' then
    raise exception 'La venta ya esta %', v_venta.estado;
  end if;

  for v_item in
    select producto_id, sum(cantidad) as cantidad
    from ventas_items where venta_id = p_venta group by producto_id
  loop
    select coalesce(sum(m.cantidad), 0) into v_devuelta
    from movimientos_stock m
    where m.tipo = 'devolucion'
      and m.referencia_tipo = 'devolucion_parcial'
      and m.referencia_id = p_venta::text
      and m.producto_id = v_item.producto_id;

    v_resto := v_item.cantidad - v_devuelta;
    if v_resto > 0 then
      perform registrar_movimiento(
        v_item.producto_id, v_venta.sucursal_id, 'devolucion', v_resto,
        null, 'venta_anulada', p_venta::text, p_usuario);
    end if;
  end loop;

  update ventas set estado = 'anulada' where id = p_venta;

  if coalesce(v_venta.es_prueba, false) then
    return jsonb_build_object('anulada', true, 'total', v_venta.total, 'nota_credito', 0);
  end if;

  select coalesce(sum(coalesce(monto, v_venta.total)), 0) into v_acreditado
  from comprobantes_arca where venta_id = p_venta and tipo in ('NCA', 'NCB');
  v_nc := round(greatest(v_venta.total - v_acreditado, 0), 2);

  if v_nc > 0 then
    select coalesce(punto_venta_arca, 1) into v_pv from sucursales where id = v_venta.sucursal_id;
    insert into comprobantes_arca (venta_id, tipo, punto_venta, estado, monto)
    values (p_venta, 'NCB', v_pv, 'pendiente', v_nc);
  end if;

  return jsonb_build_object('anulada', true, 'total', v_venta.total, 'nota_credito', v_nc);
end $function$;
revoke all on function anular_venta(uuid, uuid) from public, anon, authenticated;
grant execute on function anular_venta(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. NINGUNA VENTA SE PIERDE (Leandro, 1/12/2026)
--    Una venta que no salió en el momento (corte de internet, de luz o del servidor)
--    ya pasó: el cliente pagó y se fue. Nunca se rechaza.
-- ---------------------------------------------------------------------------
-- La copia de lo que mandó la caja, tal cual, apenas llega y antes de procesarla.
-- No se borra: si algo falla después, la venta sigue acá.
create table if not exists caja_ventas_entrantes (
  venta_id uuid primary key,
  cuerpo jsonb not null,
  sesion_caja_id uuid,
  usuario_id uuid,
  estado text not null default 'recibida' check (estado in ('recibida', 'registrada', 'con_problema')),
  problema text,
  intentos int not null default 1,
  recibida_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create index if not exists caja_ventas_entrantes_abiertas on caja_ventas_entrantes (recibida_en) where estado <> 'registrada';
alter table caja_ventas_entrantes enable row level security;
revoke all on caja_ventas_entrantes from anon, authenticated;
grant all on caja_ventas_entrantes to service_role;

create or replace function guardar_venta_entrante(p_venta uuid, p_cuerpo jsonb, p_sesion uuid, p_usuario uuid)
returns void language sql security definer set search_path to 'public'
as $function$
  insert into caja_ventas_entrantes (venta_id, cuerpo, sesion_caja_id, usuario_id)
  values (p_venta, p_cuerpo, p_sesion, p_usuario)
  on conflict (venta_id) do update
    set intentos = caja_ventas_entrantes.intentos + 1, actualizada_en = now();
$function$;
revoke all on function guardar_venta_entrante(uuid, jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function guardar_venta_entrante(uuid, jsonb, uuid, uuid) to service_role;

-- Registra una venta demorada POR LO QUE SE COBRÓ. Se usa solo si la manera de siempre
-- la rechaza (cambió un precio, se cerró la caja, venció un PIN, no alcanza el stock).
-- Manda la plata que entró: si los renglones no dan justo, se ajustan a lo cobrado.
-- Siempre deja un control con el motivo y cuánto hubiera sido a precio de hoy.
create or replace function registrar_venta_ya_cobrada(
  p_venta_id uuid, p_sucursal uuid, p_items jsonb, p_pagos jsonb,
  p_canal canal_venta default 'mostrador', p_cliente_dni text default null,
  p_sesion_caja uuid default null, p_usuario uuid default null,
  p_vendida_en timestamptz default null, p_motivo text default null, p_mayorista boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_prueba boolean := coalesce((select caja_modo_prueba from sucursales where id = p_sucursal), false);
  v_cuando timestamptz := least(coalesce(p_vendida_en, now()), now());
  v_cerrada boolean := coalesce((select cerrada_en is not null from sesiones_caja where id = p_sesion_caja), false);
  v_cliente_id uuid; v_segmento tipo_cliente; v_verificado boolean := false; v_mayorista boolean := coalesce(p_mayorista, false);
  v_medio text; v_item record; v_pv record; v_pago record;
  v_cobrado numeric := 0; v_renglones numeric := 0; v_de_lista numeric := 0; v_factor numeric := 1;
  v_hay numeric; v_a_pedido boolean; v_pto_venta int; v_sin_precio int := 0;
begin
  if p_venta_id is null then raise exception 'Falta el número de la venta'; end if;
  if exists (select 1 from ventas where id = p_venta_id) then
    return jsonb_build_object('venta_id', p_venta_id, 'duplicada', true);
  end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then raise exception 'La venta no tiene renglones'; end if;

  for v_pago in select (p->>'monto')::numeric monto from jsonb_array_elements(p_pagos) p loop
    if coalesce(v_pago.monto, 0) <= 0 then raise exception 'Monto de pago invalido'; end if;
    v_cobrado := v_cobrado + v_pago.monto;
  end loop;
  v_cobrado := round(v_cobrado, 2);
  if v_cobrado <= 0 then raise exception 'La venta no tiene pagos'; end if;

  -- en modo prueba no lleva cliente (sin puntos ni deuda), como siempre
  if not v_prueba and coalesce(trim(p_cliente_dni), '') <> '' then
    select id, tipo, verificado, coalesce(mayorista, false) or v_mayorista
      into v_cliente_id, v_segmento, v_verificado, v_mayorista
    from clientes where dni = trim(p_cliente_dni);
    if not found then
      v_mayorista := coalesce(p_mayorista, false);
      insert into clientes (dni) values (trim(p_cliente_dni))
      returning id, tipo, verificado into v_cliente_id, v_segmento, v_verificado;
    end if;
  end if;
  select p->>'medio' into v_medio from jsonb_array_elements(p_pagos) p order by (p->>'monto')::numeric desc limit 1;

  select coalesce(sum(round((i->>'cantidad')::numeric * (i->>'precio_unitario')::numeric, 2)), 0) into v_renglones
  from jsonb_array_elements(p_items) i;
  -- con descuento, los renglones suman más que lo cobrado: el descuento baja a cada
  -- uno, para que una devolución nunca devuelva de más
  if v_renglones > v_cobrado then v_factor := v_cobrado / v_renglones; end if;

  insert into ventas (id, sucursal_id, sesion_caja_id, cliente_id, canal, subtotal, descuento, total, vendida_en, sincronizada_en, es_prueba)
  values (p_venta_id, p_sucursal, p_sesion_caja, v_cliente_id, p_canal, 0, 0, 0, v_cuando, now(), v_prueba);

  -- un producto va una sola vez por venta
  for v_item in
    select (i->>'producto_id')::uuid producto_id, sum((i->>'cantidad')::numeric) cantidad,
           sum((i->>'cantidad')::numeric * (i->>'precio_unitario')::numeric) importe
    from jsonb_array_elements(p_items) i group by 1
  loop
    if coalesce(v_item.cantidad, 0) <= 0 then raise exception 'Cantidad invalida'; end if;
    if v_item.importe is null or v_item.importe < 0 then raise exception 'Precio invalido'; end if;

    insert into ventas_items (venta_id, producto_id, cantidad, precio_unitario, costo_unitario, promocion_id)
    select p_venta_id, v_item.producto_id, v_item.cantidad, round(v_item.importe / v_item.cantidad * v_factor, 2), p.costo, null
    from productos p where p.id = v_item.producto_id;
    if not found then raise exception 'No existe el producto %', v_item.producto_id; end if;

    v_pv := null;
    select * into v_pv from precio_vigente(v_item.producto_id, v_cuando, v_segmento, v_medio, v_verificado, v_mayorista);
    if v_pv.precio_final is null then
      v_sin_precio := v_sin_precio + 1;
      v_de_lista := v_de_lista + round(v_item.importe, 2);
    else
      v_de_lista := v_de_lista + round(v_item.cantidad * v_pv.precio_final, 2);
    end if;

    v_hay := null;
    select cantidad into v_hay from stock
    where producto_id = v_item.producto_id and sucursal_id = p_sucursal for update;
    select coalesce(se_arma_a_pedido, false) into v_a_pedido from productos where id = v_item.producto_id;

    if v_prueba and not v_a_pedido and v_item.cantidad > coalesce(v_hay, 0) then
      -- igual que registrar_venta_prueba: el faltante queda como ajuste a la vista
      perform registrar_movimiento(v_item.producto_id, p_sucursal, 'ajuste', v_item.cantidad - greatest(coalesce(v_hay, 0), 0),
        'Modo prueba de caja: faltante detectado (ODB tenía menos que lo vendido)', 'venta_prueba', p_venta_id::text, p_usuario);
    end if;
    perform set_config('odb.vender_sin_stock', 'si', true);
    perform registrar_movimiento(v_item.producto_id, p_sucursal, 'venta', -v_item.cantidad, null, 'venta', p_venta_id::text, p_usuario);
    perform set_config('odb.vender_sin_stock', '', true);
    if not v_prueba and not v_a_pedido and v_item.cantidad > coalesce(v_hay, 0) then
      insert into caja_controles (tipo, venta_id, producto_id, sucursal_id, datos, cajero_id)
      values ('sin_stock', p_venta_id, v_item.producto_id, p_sucursal,
              jsonb_build_object('vendido', v_item.cantidad, 'habia', coalesce(v_hay, 0),
                                 'quedo', coalesce(v_hay, 0) - v_item.cantidad), p_usuario);
    end if;
  end loop;

  insert into pagos (venta_id, medio, monto, terminal)
  select p_venta_id, p->>'medio', (p->>'monto')::numeric, nullif(trim(coalesce(p->>'terminal', '')), '')
  from jsonb_array_elements(p_pagos) p;

  update ventas set subtotal = greatest(round(v_renglones, 2), v_cobrado),
                    descuento = greatest(round(v_renglones, 2) - v_cobrado, 0), total = v_cobrado
  where id = p_venta_id;

  insert into caja_controles (tipo, venta_id, sucursal_id, datos, cajero_id)
  values ('sin_red', p_venta_id, p_sucursal,
          jsonb_build_object('motivo', coalesce(nullif(trim(p_motivo), ''), 'La venta llegó demorada'),
                             'cobrado', v_cobrado, 'a_precio_de_lista', round(v_de_lista, 2),
                             'renglones', round(v_renglones, 2), 'sin_precio', v_sin_precio,
                             'vendida_en', v_cuando, 'caja_cerrada', v_cerrada, 'por_lo_cobrado', true),
          p_usuario);

  if v_prueba then
    delete from acreditaciones where venta_id = p_venta_id;
  else
    select coalesce(punto_venta_arca, 1) into v_pto_venta from sucursales where id = p_sucursal;
    insert into comprobantes_arca (venta_id, tipo, punto_venta, estado) values (p_venta_id, 'FB', v_pto_venta, 'pendiente');
    if v_cliente_id is not null then perform clasificar_cliente(v_cliente_id); end if;
  end if;

  return jsonb_build_object('venta_id', p_venta_id, 'subtotal', greatest(round(v_renglones, 2), v_cobrado),
    'descuento', greatest(round(v_renglones, 2) - v_cobrado, 0), 'total', v_cobrado, 'por_lo_cobrado', true, 'prueba', v_prueba);
end $function$;
revoke all on function registrar_venta_ya_cobrada(uuid, uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, timestamptz, text, boolean) from public, anon, authenticated;
grant execute on function registrar_venta_ya_cobrada(uuid, uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, timestamptz, text, boolean) to service_role;

commit;
