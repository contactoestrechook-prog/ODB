-- CAJA: EL CLIENTE QUE SE ELIGE, AUNQUE NO TENGA DNI (3/12/2026). Leandro: «en caja cuando pongo
-- el cuit de los clientes de odb no me los trae».
--
-- La venta enganchaba al cliente solo por el DNI (`clientes.dni`): si no lo encontraba, creaba uno
-- nuevo, vacío, con ese número. Los clientes que vinieron del sistema anterior (cuentas corrientes,
-- empresas, consorcios) están por CUIT: el 3/12 eran 1.084 con CUIT y 770 sin DNI, y 110 CUIT son de
-- más de una cuenta (una administración con varios edificios). Elegido por CUIT, la venta no
-- quedaba a su nombre ni le cargaba la cuenta corriente.
--
-- Ahora la caja manda el cliente que se eligió por su id (`p_cliente_id`, al final y opcional, como
-- en crear_pedido). Si no viene o ya no existe, se sigue por el DNI como siempre. Las llamadas que
-- ya existían (pedidos, Compra Fácil, la caja en modo prueba) no cambian.
--
-- Se borra y se vuelve a crear cada función (cambia la firma); los permisos quedan como estaban:
-- solo el servidor (service_role).
drop function public.registrar_venta(uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, uuid, numeric, uuid, boolean);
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
revoke all on function public.registrar_venta(uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, uuid, numeric, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.registrar_venta(uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, uuid, numeric, uuid, boolean, uuid) to service_role;

drop function public.registrar_venta_ya_cobrada(uuid, uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, timestamp with time zone, text, boolean);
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
revoke all on function public.registrar_venta_ya_cobrada(uuid, uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, timestamp with time zone, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.registrar_venta_ya_cobrada(uuid, uuid, jsonb, jsonb, canal_venta, text, uuid, uuid, timestamp with time zone, text, boolean, uuid) to service_role;

notify pgrst, 'reload schema';
