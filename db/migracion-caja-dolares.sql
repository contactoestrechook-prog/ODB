-- COBRO EN DÓLARES EN LA CAJA (3/12/2026). Leandro: «pagos en dolares en odb, necesitamos la
-- cotizacion dolar blu ambito financiero de todos los dias en caja y que el sistema haga sola la
-- conversion para las cajas cuando el cliente paga en dolares».
--
-- - cotizaciones_dolar: el dólar blue de Ámbito, cada vez que cambia (lo lee la API cada 10 min).
-- - Un pago «dolares» guarda los dólares que entregó el cliente (monto_usd), la cotización usada
--   (cotizacion, cotizacion_id) y el vuelto en pesos que salió del cajón (vuelto). «monto» sigue
--   siendo lo que el pago cubre de la venta, en pesos: los totales, la factura y los informes no
--   cambian. US$ 100 a $1.675 por una compra de $120.000 = monto 120.000, vuelto 47.500.
-- - La cotización la pone la base (pagos_en_dolares), con la VENTA del blue de esa lectura (Leandro,
--   3/12/2026: «Con la venta»). La caja la muestra igual antes de cobrar.
-- - El arqueo cuenta los pesos y los dólares por separado: los pesos esperados restan los vueltos
--   de los cobros en dólares; los dólares esperados son la suma de lo entregado.
-- - Los dólares en billete son contado (mismo precio que en efectivo).
--
-- APLICADA el 3/12/2026 ~14:15 en utemmsmuwocerhmuxrbs (caja_dolares, 20261203171500), en un solo bloque
-- que antes comprobó el md5 de las 7 funciones vivas; ensayada antes en la base real y deshecha.

-- ---------- cotizaciones ----------
create table if not exists public.cotizaciones_dolar (
  id uuid primary key default gen_random_uuid(),
  tipo text not null default 'blue' check (tipo = 'blue'),
  compra numeric(12,2) not null check (compra > 0),
  venta numeric(12,2) not null check (venta >= compra),
  -- la hora que publica Ámbito («03/12/2026 - 13:30»)
  fecha_fuente timestamptz not null,
  -- 'ambito' (mercados.ambito.com) o 'dolarapi' (su copia de Ámbito, si Ámbito no contesta)
  via text not null default 'ambito',
  leida_en timestamptz not null default now(),
  -- la última vez que se volvió a leer y seguía igual: si queda vieja, la lectura está fallando
  verificada_en timestamptz not null default now(),
  unique (tipo, fecha_fuente, compra, venta)
);
create index if not exists cotizaciones_dolar_ultima on public.cotizaciones_dolar (tipo, fecha_fuente desc, leida_en desc);
alter table public.cotizaciones_dolar enable row level security;
revoke all on public.cotizaciones_dolar from anon, authenticated;
grant all on public.cotizaciones_dolar to service_role;

-- ---------- pagos en dólares ----------
alter table public.pagos
  add column if not exists monto_usd numeric(12,2),
  add column if not exists cotizacion numeric(12,2),
  add column if not exists cotizacion_id uuid references public.cotizaciones_dolar(id),
  add column if not exists vuelto numeric(14,2);

alter table public.pagos drop constraint if exists pagos_medio_valido;
alter table public.pagos add constraint pagos_medio_valido
  check (medio = any (array['efectivo','tarjeta','transferencia','mercadopago','pedidosya','cheque','cta_cte','dolares']));

alter table public.pagos drop constraint if exists pagos_dolares_completo;
alter table public.pagos add constraint pagos_dolares_completo check (
  case when medio = 'dolares'
       then monto_usd > 0 and cotizacion > 0 and cotizacion_id is not null and vuelto >= 0
       else monto_usd is null and cotizacion is null and cotizacion_id is null and vuelto is null
  end);

-- «US$ 100»
create or replace function public.dolares_legibles(p numeric)
returns text
language sql
immutable
as $$
  select 'US$ ' || replace(replace(replace(
           case when round(coalesce(p, 0), 2) = trunc(coalesce(p, 0)) then to_char(trunc(coalesce(p, 0)), 'FM999G999G990')
                else to_char(round(coalesce(p, 0), 2), 'FM999G999G990D00') end,
           ',', '#'), '.', ','), '#', '.')
$$;
revoke all on function public.dolares_legibles(numeric) from public, anon, authenticated;

-- La base pone la cotización y el vuelto: quien manda el pago dice cuántos dólares entregó el
-- cliente y qué lectura le mostró la caja; nunca el valor del dólar.
create or replace function public.pagos_en_dolares()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_cotizacion numeric;
  v_recibido numeric;
begin
  if new.medio is distinct from 'dolares' then
    if new.monto_usd is not null or new.cotizacion_id is not null then
      raise exception 'Solo un cobro en dólares lleva dólares y cotización' using errcode = 'P0001';
    end if;
    new.cotizacion := null; new.vuelto := null;
    return new;
  end if;
  if coalesce(new.monto_usd, 0) <= 0 then
    raise exception 'Cobro en dólares: falta cuántos dólares entregó el cliente' using errcode = 'P0001', hint = 'dolares_sin_monto';
  end if;
  if new.cotizacion_id is null then
    raise exception 'Cobro en dólares: falta la cotización del dólar' using errcode = 'P0001', hint = 'dolares_sin_cotizacion';
  end if;
  -- la VENTA del blue de Ámbito (Leandro, 3/12/2026: «Con la venta»)
  select venta into v_cotizacion from cotizaciones_dolar where id = new.cotizacion_id;
  if v_cotizacion is null then
    raise exception 'Cobro en dólares: esa cotización del dólar no existe' using errcode = 'P0001', hint = 'dolares_sin_cotizacion';
  end if;
  new.cotizacion := v_cotizacion;
  v_recibido := round(new.monto_usd * v_cotizacion, 2);
  if new.monto > v_recibido + 0.01 then
    raise exception 'Cobro en dólares: % a % son %, no alcanzan para los % del pago',
      dolares_legibles(new.monto_usd), pesos_legibles(v_cotizacion), pesos_legibles(v_recibido), pesos_legibles(new.monto)
      using errcode = 'P0001', hint = 'dolares_no_alcanzan';
  end if;
  new.vuelto := greatest(round(v_recibido - new.monto, 2), 0);
  return new;
end;
$function$;
revoke all on function public.pagos_en_dolares() from public, anon, authenticated;

drop trigger if exists pagos_en_dolares on public.pagos;
create trigger pagos_en_dolares
  before insert or update of medio, monto, monto_usd, cotizacion_id on public.pagos
  for each row execute function public.pagos_en_dolares();

-- ---------- arqueo en pesos y en dólares ----------
alter table public.sesiones_caja
  add column if not exists esperado_usd numeric(12,2),
  add column if not exists monto_cierre_usd numeric(12,2),
  add column if not exists diferencia_usd numeric(12,2);

-- Lo que hay en PESOS en el cajón: los vueltos de los cobros en dólares salen de acá.
create or replace function public.efectivo_en_caja(p_sesion uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select round(coalesce(s.monto_inicial, 0)
    + coalesce((select sum(case when p.medio = 'efectivo' then p.monto else -coalesce(p.vuelto, 0) end)
                  from pagos p join ventas v on v.id = p.venta_id
                 where v.sesion_caja_id = s.id and v.estado = 'completada' and p.medio in ('efectivo', 'dolares')), 0)
    + coalesce((select sum(case when m.tipo = 'ingreso' then m.monto else -m.monto end)
                  from caja_movimientos m where m.sesion_id = s.id), 0), 2)
  from sesiones_caja s where s.id = p_sesion
$$;
revoke all on function public.efectivo_en_caja(uuid) from public, anon, authenticated;

-- Cerrar: pesos contados (como siempre) y, si entraron dólares, los dólares contados.
drop function if exists public.cerrar_sesion_caja(uuid, numeric);
create or replace function public.cerrar_sesion_caja(p_sesion uuid, p_monto_cierre numeric, p_contado_usd numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_sesion sesiones_caja%rowtype;
  v_efectivo numeric;
  v_vueltos numeric;
  v_usd numeric;
  v_ingresos numeric;
  v_egresos numeric;
  v_esperado numeric;
  v_dif_usd numeric;
begin
  select * into v_sesion from sesiones_caja where id = p_sesion for update;
  if not found then raise exception 'No existe la sesion'; end if;
  if v_sesion.cerrada_en is not null then raise exception 'La sesion ya esta cerrada'; end if;

  select coalesce(sum(p.monto) filter (where p.medio = 'efectivo'), 0),
         coalesce(sum(p.vuelto) filter (where p.medio = 'dolares'), 0),
         coalesce(sum(p.monto_usd) filter (where p.medio = 'dolares'), 0)
    into v_efectivo, v_vueltos, v_usd
  from pagos p
  join ventas v on v.id = p.venta_id
  where v.sesion_caja_id = p_sesion and v.estado = 'completada' and p.medio in ('efectivo', 'dolares');

  if v_usd > 0 and p_contado_usd is null then
    raise exception 'En esta caja entraron %: contá los dólares del cajón para cerrar', dolares_legibles(v_usd)
      using errcode = 'P0001', hint = 'faltan_dolares_contados';
  end if;
  if p_contado_usd is not null and p_contado_usd < 0 then raise exception 'Los dólares contados no pueden ser negativos'; end if;

  -- ingresos y retiros de efectivo hechos durante la sesion (cambio, retiros a
  -- tesoreria, reintegros de devoluciones): entran al arqueo
  select coalesce(sum(monto) filter (where tipo = 'ingreso'), 0),
         coalesce(sum(monto) filter (where tipo = 'egreso'), 0)
    into v_ingresos, v_egresos
  from caja_movimientos where sesion_id = p_sesion;

  v_esperado := v_sesion.monto_inicial + v_efectivo - v_vueltos + v_ingresos - v_egresos;
  v_dif_usd := case when p_contado_usd is null then null else round(p_contado_usd - v_usd, 2) end;

  update sesiones_caja
  set cerrada_en = now(),
      monto_cierre = p_monto_cierre,
      diferencia = p_monto_cierre - v_esperado,
      esperado_usd = case when v_usd > 0 or p_contado_usd is not null then v_usd end,
      monto_cierre_usd = p_contado_usd,
      diferencia_usd = v_dif_usd
  where id = p_sesion;

  return jsonb_build_object(
    'esperado', v_esperado,
    'contado', p_monto_cierre,
    'diferencia', p_monto_cierre - v_esperado,
    'efectivoVentas', v_efectivo,
    'vueltosDolares', v_vueltos,
    'ingresos', v_ingresos,
    'egresos', v_egresos,
    'dolares', case when v_usd > 0 or p_contado_usd is not null
                    then jsonb_build_object('esperado', v_usd, 'contado', p_contado_usd, 'diferencia', v_dif_usd) end
  );
end $function$;
revoke all on function public.cerrar_sesion_caja(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.cerrar_sesion_caja(uuid, numeric, numeric) to service_role;

-- Mi turno y la planilla de cierre: los dólares entregados y los vueltos en pesos.
create or replace function public.caja_turno_resumen(p_sesion uuid)
returns jsonb
language sql
stable
as $function$
with v as (
  select id, total, estado
    from public.ventas
   where sesion_caja_id = p_sesion
),
completadas as (select * from v where estado = 'completada'),
p as (
  select pg.medio, pg.terminal, pg.monto, pg.monto_usd, pg.vuelto
    from public.pagos pg
    join completadas c on c.id = pg.venta_id
),
medios as (
  select medio,
         terminal,
         round(sum(monto)::numeric, 2) as monto,
         count(*)::int                 as pagos,
         round(sum(monto_usd)::numeric, 2) as usd
    from p
   group by medio, terminal
),
movs as (
  select coalesce(sum(monto) filter (where tipo = 'ingreso'), 0) as ingresos,
         coalesce(sum(monto) filter (where tipo = 'egreso'),  0) as egresos
    from public.caja_movimientos
   where sesion_id = p_sesion
),
comp as (
  select c.tipo::text as tipo, count(*)::int as cantidad,
         count(*) filter (where c.cae is null)::int as sin_cae
    from public.comprobantes c
    join completadas v2 on v2.id = c.venta_id
   group by c.tipo
)
select jsonb_build_object(
  'tickets',        (select count(*)::int from completadas),
  'anuladas',       (select count(*)::int from v where estado <> 'completada'),
  'total',          (select coalesce(round(sum(total)::numeric, 2), 0) from completadas),
  'ticketPromedio', (select case when count(*) = 0 then 0
                          else round((sum(total) / count(*))::numeric, 2) end from completadas),
  'medios',         (select coalesce(jsonb_agg(jsonb_build_object(
                       'medio', medio, 'terminal', terminal,
                       'monto', monto, 'pagos', pagos, 'usd', usd) order by monto desc), '[]'::jsonb) from medios),
  'efectivoVentas', (select coalesce(sum(monto), 0) from p where medio = 'efectivo'),
  'dolares',        (select coalesce(round(sum(monto_usd)::numeric, 2), 0) from p where medio = 'dolares'),
  'vueltosDolares', (select coalesce(round(sum(vuelto)::numeric, 2), 0) from p where medio = 'dolares'),
  'ingresos',       (select ingresos from movs),
  'egresos',        (select egresos  from movs),
  'comprobantes',   (select coalesce(jsonb_agg(jsonb_build_object(
                       'tipo', tipo, 'cantidad', cantidad, 'sinCae', sin_cae) order by tipo), '[]'::jsonb) from comp)
);
$function$;

-- ---------- las funciones que anotan pagos y la lista del turno ----------
-- (armadas sobre la versión viva del 3/12/2026 ~13:40: las de la sesión del CUIT ya estaban)

-- registrar_venta: la versión viva del 3/12/2026 con los datos del dólar
CREATE OR REPLACE FUNCTION public.registrar_venta(p_sucursal uuid, p_items jsonb, p_pagos jsonb, p_canal canal_venta DEFAULT 'mostrador'::canal_venta, p_cliente_dni text DEFAULT NULL::text, p_sesion_caja uuid DEFAULT NULL::uuid, p_usuario uuid DEFAULT NULL::uuid, p_venta_id uuid DEFAULT NULL::uuid, p_descuento_extra numeric DEFAULT 0, p_autorizado_por uuid DEFAULT NULL::uuid, p_mayorista boolean DEFAULT false, p_cliente_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- El cliente elegido en la caja llega por su id: los de cuenta corriente y las empresas
  -- casi siempre tienen CUIT y no DNI, y un mismo CUIT puede ser varias cuentas. Si no
  -- vino o ya no existe, se sigue por el DNI como siempre.
  if p_cliente_id is not null then
    select id, tipo, verificado, coalesce(mayorista, false) or coalesce(p_mayorista, false)
      into v_cliente_id, v_segmento, v_verificado, v_mayorista
    from clientes where id = p_cliente_id;
    if not found then
      v_cliente_id := null; v_segmento := null; v_verificado := false; v_mayorista := coalesce(p_mayorista, false);
    end if;
  end if;

  if v_cliente_id is null and p_cliente_dni is not null and trim(p_cliente_dni) <> '' then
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

  -- los dólares en billete son contado: mismo precio que en efectivo (3/12/2026)
  if v_medio = 'dolares' then v_medio := 'efectivo'; end if;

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

  for v_pago in select p->>'medio' medio, (p->>'monto')::numeric monto, nullif(trim(coalesce(p->>'terminal', '')), '') terminal,
                       (p->>'usd')::numeric usd, nullif(p->>'cotizacion_id', '')::uuid cotizacion_id
                  from jsonb_array_elements(p_pagos) p
  loop
    if v_pago.monto <= 0 then raise exception 'Monto de pago invalido'; end if;
    -- en dólares: cuántos entregó y con qué cotización; el vuelto lo calcula pagos_en_dolares()
    insert into pagos (venta_id, medio, monto, terminal, monto_usd, cotizacion_id)
    values (v_id, v_pago.medio, v_pago.monto, v_pago.terminal, v_pago.usd, v_pago.cotizacion_id);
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

-- registrar_venta_ya_cobrada: la versión viva del 3/12/2026 con los datos del dólar
CREATE OR REPLACE FUNCTION public.registrar_venta_ya_cobrada(p_venta_id uuid, p_sucursal uuid, p_items jsonb, p_pagos jsonb, p_canal canal_venta DEFAULT 'mostrador'::canal_venta, p_cliente_dni text DEFAULT NULL::text, p_sesion_caja uuid DEFAULT NULL::uuid, p_usuario uuid DEFAULT NULL::uuid, p_vendida_en timestamp with time zone DEFAULT NULL::timestamp with time zone, p_motivo text DEFAULT NULL::text, p_mayorista boolean DEFAULT false, p_cliente_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- El cliente elegido en la caja llega por su id: los de cuenta corriente y las empresas
  -- casi siempre tienen CUIT y no DNI, y un mismo CUIT puede ser varias cuentas. Si no
  -- vino o ya no existe, se sigue por el DNI como siempre.
  if not v_prueba and p_cliente_id is not null then
    select id, tipo, verificado, coalesce(mayorista, false) or coalesce(p_mayorista, false)
      into v_cliente_id, v_segmento, v_verificado, v_mayorista
    from clientes where id = p_cliente_id;
    if not found then
      v_cliente_id := null; v_segmento := null; v_verificado := false; v_mayorista := coalesce(p_mayorista, false);
    end if;
  end if;

  if not v_prueba and v_cliente_id is null and coalesce(trim(p_cliente_dni), '') <> '' then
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

  -- los dólares en billete son contado: mismo precio que en efectivo (3/12/2026)
  if v_medio = 'dolares' then v_medio := 'efectivo'; end if;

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

  insert into pagos (venta_id, medio, monto, terminal, monto_usd, cotizacion_id)
  select p_venta_id, p->>'medio', (p->>'monto')::numeric, nullif(trim(coalesce(p->>'terminal', '')), ''),
         (p->>'usd')::numeric, nullif(p->>'cotizacion_id', '')::uuid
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

-- cambiar_medio_pago_venta: la versión viva del 3/12/2026 con los datos del dólar
CREATE OR REPLACE FUNCTION public.cambiar_medio_pago_venta(p_venta uuid, p_pagos jsonb, p_usuario uuid, p_autorizado_por uuid, p_motivo text DEFAULT NULL::text, p_mp jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
  v_venta   public.ventas%rowtype;
  v_antes   jsonb;
  v_suma    numeric;
  v_item    jsonb;
begin
  select * into v_venta from public.ventas where id = p_venta for update;
  if not found then
    raise exception 'La venta no existe';
  end if;
  if v_venta.estado <> 'completada' then
    raise exception 'Solo se puede cambiar el medio de pago de una venta completada';
  end if;
  if p_autorizado_por is null then
    raise exception 'Falta la autorización del supervisor';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'medio', medio, 'monto', monto, 'terminal', terminal,
           'mpPaymentId', mp_payment_id, 'usd', monto_usd, 'cotizacion', cotizacion,
           'cotizacion_id', cotizacion_id, 'vuelto', vuelto)), '[]'::jsonb)
    into v_antes
    from public.pagos where venta_id = p_venta;

  select coalesce(sum((x->>'monto')::numeric), 0) into v_suma
    from jsonb_array_elements(p_pagos) x;
  if round(v_suma, 2) <> round(v_venta.total, 2) then
    raise exception 'Los pagos suman % y la venta es de %', round(v_suma, 2), round(v_venta.total, 2);
  end if;

  delete from public.pagos where venta_id = p_venta;
  for v_item in select * from jsonb_array_elements(p_pagos) loop
    if coalesce((v_item->>'monto')::numeric, 0) <= 0 then
      raise exception 'Hay un pago con importe cero o negativo';
    end if;
    insert into public.pagos (venta_id, medio, monto, terminal, monto_usd, cotizacion_id)
    values (p_venta,
            v_item->>'medio',
            (v_item->>'monto')::numeric,
            nullif(v_item->>'terminal', ''),
            (v_item->>'usd')::numeric,
            nullif(v_item->>'cotizacion_id', '')::uuid);
  end loop;

  insert into public.ventas_cambios_pago
    (venta_id, sesion_caja_id, pagos_antes, pagos_despues, motivo,
     mp_payment_id, mp_refund_id, mp_estado, usuario_id, autorizado_por)
  values
    (p_venta, v_venta.sesion_caja_id, v_antes, p_pagos, nullif(btrim(coalesce(p_motivo, '')), ''),
     p_mp->>'paymentId', p_mp->>'refundId', p_mp->>'estado', p_usuario, p_autorizado_por);

  return jsonb_build_object('ok', true, 'antes', v_antes, 'despues', p_pagos, 'total', v_venta.total);
end;
$function$;

-- caja_turno_ventas: la versión viva del 3/12/2026 con los datos del dólar
CREATE OR REPLACE FUNCTION public.caja_turno_ventas(p_sesion uuid, p_buscar text DEFAULT NULL::text, p_medio text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
with base as (
  select v.id, v.total, v.estado, v.vendida_en, v.descuento,
         cl.nombre as cliente_nombre, cl.dni as cliente_dni
    from public.ventas v
    left join public.clientes cl on cl.id = v.cliente_id
   where v.sesion_caja_id = p_sesion
),
conpagos as (
  select b.*,
         coalesce((select jsonb_agg(jsonb_build_object(
                            'medio', pg.medio, 'terminal', pg.terminal,
                            'monto', pg.monto, 'mpPaymentId', pg.mp_payment_id,
                            'usd', pg.monto_usd, 'cotizacion', pg.cotizacion, 'vuelto', pg.vuelto)
                          order by pg.monto desc)
                     from public.pagos pg where pg.venta_id = b.id), '[]'::jsonb) as pagos,
         (select string_agg(distinct pg.medio, ',') from public.pagos pg where pg.venta_id = b.id) as medios_txt,
         (select jsonb_build_object('tipo', c.tipo, 'puntoVenta', c.punto_venta,
                                    'numero', c.numero, 'cae', c.cae, 'estado', c.estado)
            from public.comprobantes c
           where c.venta_id = b.id and c.tipo::text in ('FA','FB','FC','REM')
           order by c.emitido_en desc limit 1) as comprobante,
         (select count(*) from public.ventas_cambios_pago cp where cp.venta_id = b.id) as cambios
    from base b
),
filtrado as (
  select * from conpagos
   where (p_medio is null or medios_txt like '%' || p_medio || '%')
     and (
       p_buscar is null or btrim(p_buscar) = '' or
       right(id::text, 8) ilike '%' || btrim(p_buscar) || '%' or
       coalesce(cliente_nombre, '') ilike '%' || btrim(p_buscar) || '%' or
       coalesce(cliente_dni, '')    ilike btrim(p_buscar) || '%' or
       (p_buscar ~ '^[0-9]+(\.[0-9]+)?$' and total = p_buscar::numeric) or
       (p_buscar ~ '^[0-9]+$' and (comprobante->>'numero') = ltrim(btrim(p_buscar), '0'))
     )
)
select jsonb_build_object(
  'total', (select count(*)::int from filtrado),
  'items', coalesce((
     select jsonb_agg(jsonb_build_object(
              'id', id,
              'ticket', upper(right(id::text, 8)),
              'total', total,
              'descuento', descuento,
              'estado', estado,
              'vendidaEn', vendida_en,
              'cliente', case when cliente_nombre is null and cliente_dni is null then null
                              else jsonb_build_object('nombre', cliente_nombre, 'dni', cliente_dni) end,
              'pagos', pagos,
              'comprobante', comprobante,
              'cambiosPago', cambios)
            order by vendida_en desc)
     from (select * from filtrado order by vendida_en desc
            limit greatest(least(coalesce(p_limite, 50), 200), 1)
           offset greatest(coalesce(p_offset, 0), 0)) pag), '[]'::jsonb)
);
$function$;

notify pgrst, 'reload schema';
