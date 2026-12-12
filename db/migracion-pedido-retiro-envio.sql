-- RETIRO ↔ ENVÍO EN UN PEDIDO QUE YA ENTRÓ (12/12/2026). Leandro, con la captura de la charla de
-- Nadina (St Oeste 509): «odb bot con errores arreglar sin parches, desde la base».
--
-- La clienta pidió delivery; el bot armó el pedido para retirar. Cuando pasó la dirección, le
-- contestó «Listo, anotado en el pedido PICKUP-85E43F341D9E. Va con envío a St Thomas Oeste lote
-- 509», pero el pedido siguió siendo de retiro: el sistema no tenía cómo pasar un pedido de retiro
-- a envío (ni el bot ni la pantalla). Solo quedaba una nota «OJO: cambiá a mano retiro/envío» que
-- nadie podía hacer. Al marcarlo listo le llegó «está listo para retirar». 5 pedidos así desde el
-- 8/12 (3 el 12/12), todos entregados como «retiro».
--
-- Ahora editar_pedido (la misma función de la pantalla «Editar pedido» y del bot) cambia el canal:
--   · p_campos.canal = 'pickup' | 'domicilio', mientras el pedido no salió (recibido, pagado, en
--     preparación o listo) y nunca en uno de PedidosYa;
--   · a envío pide la dirección (viene en el mismo cambio o ya estaba);
--   · a retiro borra la dirección del envío (queda en el historial);
--   · devuelve el canal y la dirección como QUEDARON: con eso se le contesta al cliente.
-- El código del pedido (PICKUP-/DOM-) no cambia: es el que ya tienen el cliente y la comanda.
--
-- Sobre la versión aplicada el 3/12 (md5 de antes 78919e66…).
create or replace function public.editar_pedido(p_pedido uuid, p_renglones jsonb default '[]'::jsonb, p_campos jsonb default '{}'::jsonb, p_usuario uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_pedido pedidos%rowtype;
  v_py boolean;
  v_r jsonb;
  v_prod productos%rowtype;
  v_id uuid; v_vistos uuid[] := '{}';
  v_antes numeric; v_cant numeric; v_cur numeric; v_precio numeric; v_res_viejo numeric; v_res numeric;
  v_inc numeric; v_hay numeric; v_queda_r numeric; v_n int; v_anulados int := 0; v_quedan int;
  v_segmento tipo_cliente; v_verificado boolean := false;
  v_total_antes numeric; v_total numeric;
  v_productos jsonb := '[]'::jsonb;
  v_antes_c jsonb := '{}'::jsonb; v_despues_c jsonb := '{}'::jsonb;
  v_txt text; v_fecha date; v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_notas text; v_dir text; v_canal text; v_dir_final text;
begin
  select * into v_pedido from pedidos where id = p_pedido for update;
  if not found then raise exception 'No existe el pedido'; end if;
  if v_pedido.estado = 'entregado' or v_pedido.venta_id is not null then
    raise exception 'El pedido ya se entregó y tiene su venta: lo que vuelve se hace con «Devolución» en la Caja';
  end if;
  if v_pedido.estado = 'cancelado' then
    raise exception 'El pedido está cancelado: no se puede editar';
  end if;
  v_py := coalesce(v_pedido.qr_retiro, '') like 'PY-%' or v_pedido.origen = 'pedidosya';
  v_canal := v_pedido.canal::text;
  v_total_antes := coalesce(v_pedido.total, 0);
  v_total := v_total_antes;

  -- ---------- productos ----------
  if p_renglones is not null and jsonb_typeof(p_renglones) <> 'array' then
    raise exception 'Los productos no se entienden: actualizá la pantalla';
  end if;
  if coalesce(jsonb_array_length(p_renglones), 0) > 0 then
    if v_pedido.estado not in ('recibido', 'pagado', 'en_preparacion', 'listo') then
      raise exception 'El pedido ya salió: los productos no se cambian. Si no salió, volvelo a Listos («No salió»)';
    end if;
    if v_pedido.pagado_en is not null or v_py then
      raise exception 'El pedido ya está pagado: los productos no se cambian (lo nuevo va en otro pedido)';
    end if;
    if v_pedido.cliente_id is not null then
      select tipo, verificado into v_segmento, v_verificado from clientes where id = v_pedido.cliente_id;
    end if;

    for v_r in select value from jsonb_array_elements(p_renglones) loop
      v_id := nullif(v_r->>'producto_id', '')::uuid;
      if v_id is null then raise exception 'Falta decir qué producto'; end if;
      if v_id = any(v_vistos) then raise exception 'Un producto vino dos veces: actualizá la pantalla'; end if;
      v_vistos := v_vistos || v_id;
      v_cant := (v_r->>'cantidad')::numeric;
      v_antes := coalesce((v_r->>'antes')::numeric, 0);
      if v_cant is null or v_cant < 0 or v_cant > 9999 then raise exception 'La cantidad tiene que ser de 0 a 9999'; end if;
      select * into v_prod from productos where id = v_id;
      if not found then raise exception 'Ese producto no existe'; end if;

      select i.cantidad, i.precio_unitario, i.reservado into v_cur, v_precio, v_res_viejo
        from pedidos_items i where i.pedido_id = p_pedido and i.producto_id = v_id;
      if not found then v_cur := 0; v_precio := null; v_res_viejo := null; end if;
      if v_cur <> v_antes then
        -- «6» y «1,5», no «6.000» (que en Argentina se lee seis mil)
        raise exception '% cambió mientras lo editabas (ahora lleva %): cerrá y volvé a abrir el pedido',
          v_prod.nombre, replace(trim_scale(v_cur)::text, '.', ',');
      end if;
      continue when v_cant = v_cur;

      v_res := case when v_cur > 0 then reservado_del_renglon(v_pedido.reserva_stock, v_cur, v_res_viejo) else 0 end;
      if v_precio is null then
        select pv.precio_final into v_precio
          from precio_vigente(v_id, now(), v_segmento, null, coalesce(v_verificado, false), false) pv;
        if v_precio is null then raise exception '% no tiene precio cargado', v_prod.nombre; end if;
        v_precio := round(v_precio, 2);
      end if;

      if v_cant > v_cur then
        if v_cur = 0 and v_prod.activo is false then raise exception '% está dado de baja', v_prod.nombre; end if;
        v_inc := v_cant - v_cur;
        select greatest(coalesce(s.cantidad, 0), 0) into v_hay
          from (select 1) x left join stock s on s.producto_id = v_id and s.sucursal_id = v_pedido.sucursal_id;
        -- lo libre en la sucursal más lo que este pedido ya tiene reservado. Lo que se arma a
        -- pedido (las picadas) no lleva stock: no se mira (como registrar_movimiento)
        if v_hay + v_res < v_cant and not coalesce(v_prod.se_arma_a_pedido, false) then
          raise exception 'No alcanza % en la sucursal: para este pedido hay %', v_prod.nombre, replace(trim_scale(v_hay + v_res)::text, '.', ',');
        end if;
        if v_cur = 0 then
          insert into pedidos_items (pedido_id, producto_id, cantidad, precio_unitario, reservado)
          values (p_pedido, v_id, v_cant, v_precio, case when v_pedido.reserva_stock then v_cant end);
        else
          update pedidos_items set cantidad = v_cant,
                 reservado = case when v_pedido.reserva_stock then v_res + v_inc else reservado end
           where pedido_id = p_pedido and producto_id = v_id;
        end if;
        if v_pedido.reserva_stock then
          perform registrar_movimiento(v_id, v_pedido.sucursal_id, 'reserva', -v_inc, null, 'pedido', p_pedido::text, p_usuario);
        end if;
      else
        v_queda_r := least(v_res, v_cant);
        if v_cant = 0 then
          delete from pedidos_items where pedido_id = p_pedido and producto_id = v_id;
          -- lo que se le iba a preguntar al cliente de ese producto ya no corre
          update pedidos_reemplazos set estado = 'anulado', cerrado_en = now()
           where pedido_id = p_pedido and producto_id = v_id and estado in ('propuesto', 'en_cola', 'preguntado');
          get diagnostics v_n = row_count;
          v_anulados := v_anulados + v_n;
        else
          update pedidos_items set cantidad = v_cant,
                 reservado = case when v_res_viejo is null and not v_pedido.reserva_stock then null else v_queda_r end
           where pedido_id = p_pedido and producto_id = v_id;
        end if;
        if v_res - v_queda_r > 0 then
          perform registrar_movimiento(v_id, v_pedido.sucursal_id, 'liberacion_reserva', v_res - v_queda_r, null, 'pedido', p_pedido::text, p_usuario);
        end if;
      end if;

      v_total := v_total + round((v_cant - v_cur) * v_precio, 2);
      v_productos := v_productos || jsonb_build_object('producto_id', v_id, 'nombre', v_prod.nombre, 'sku', v_prod.sku,
        'antes', v_cur, 'despues', v_cant, 'precio', v_precio);
    end loop;

    select count(*) into v_quedan from pedidos_items where pedido_id = p_pedido;
    if v_quedan = 0 then
      raise exception 'No queda ningún producto en el pedido: si no lleva nada, cancelá el pedido';
    end if;
    v_total := greatest(round(v_total, 2), 0);
  end if;

  -- ---------- entrega, pago y notas ----------
  if p_campos is not null and jsonb_typeof(p_campos) <> 'object' then
    raise exception 'Los datos no se entienden: actualizá la pantalla';
  end if;
  if coalesce(p_campos, '{}'::jsonb) ?| array['entrega_fecha', 'entrega_franja', 'destino_direccion', 'canal'] and v_py then
    raise exception 'Un pedido de PedidosYa lo retira PedidosYa: la entrega no se cambia';
  end if;
  if p_campos ? 'entrega_fecha' then
    v_txt := nullif(trim(p_campos->>'entrega_fecha'), '');
    v_fecha := case when v_txt is null then null else v_txt::date end;
    if v_fecha is distinct from v_pedido.entrega_fecha then
      if v_fecha < v_hoy then raise exception 'La fecha nueva no puede ser anterior a hoy'; end if;
      v_antes_c := v_antes_c || jsonb_build_object('entrega_fecha', v_pedido.entrega_fecha);
      v_despues_c := v_despues_c || jsonb_build_object('entrega_fecha', v_fecha);
    end if;
  end if;
  if p_campos ? 'entrega_franja' then
    v_txt := nullif(trim(p_campos->>'entrega_franja'), '');
    if v_txt is not null and v_txt not in ('mañana', 'tarde') then raise exception 'La franja es «mañana» o «tarde» (o sin franja)'; end if;
    if v_txt is distinct from v_pedido.entrega_franja then
      v_antes_c := v_antes_c || jsonb_build_object('entrega_franja', v_pedido.entrega_franja);
      v_despues_c := v_despues_c || jsonb_build_object('entrega_franja', v_txt);
    end if;
  end if;
  -- RETIRO ↔ ENVÍO (12/12/2026): el pedido pasa de retiro a envío (o al revés) DE VERDAD, no en una
  -- nota. Hasta ese día el bot le contestaba al cliente «Va con envío a…» y el pedido seguía siendo
  -- de retiro: no entraba a Envíos y al marcarlo listo le llegaba «está listo para retirar»
  -- (PICKUP-85E43F341D9E, St Thomas Oeste 509; 5 pedidos desde el 8/12). Mientras no haya salido;
  -- nunca uno de PedidosYa.
  if p_campos ? 'canal' then
    v_txt := nullif(trim(p_campos->>'canal'), '');
    if v_txt is null or v_txt not in ('pickup', 'domicilio') then raise exception 'Elegí retiro en la sucursal o envío a domicilio'; end if;
    if v_txt is distinct from v_pedido.canal::text then
      if v_pedido.estado not in ('recibido', 'pagado', 'en_preparacion', 'listo') then
        raise exception 'El pedido ya salió: no se pasa de retiro a envío ni al revés. Si no salió, volvelo a Listos («No salió»)';
      end if;
      v_canal := v_txt;
      v_antes_c := v_antes_c || jsonb_build_object('canal', v_pedido.canal::text);
      v_despues_c := v_despues_c || jsonb_build_object('canal', v_canal);
    end if;
  end if;
  if p_campos ? 'destino_direccion' then
    v_dir := left(nullif(trim(p_campos->>'destino_direccion'), ''), 300);
    if v_dir is distinct from v_pedido.destino_direccion then
      if v_canal <> 'domicilio' then raise exception 'La dirección es para los envíos a domicilio'; end if;
      if v_dir is null then raise exception 'Falta la dirección'; end if;
      v_antes_c := v_antes_c || jsonb_build_object('destino_direccion', v_pedido.destino_direccion);
      v_despues_c := v_despues_c || jsonb_build_object('destino_direccion', v_dir);
    end if;
  end if;
  if v_despues_c ? 'canal' then
    if v_canal = 'domicilio' then
      -- un envío sin dirección no sale: la dirección viene con el cambio o ya estaba
      v_dir_final := case when v_despues_c ? 'destino_direccion' then v_despues_c->>'destino_direccion' else v_pedido.destino_direccion end;
      if coalesce(v_dir_final, '') !~ '[[:alnum:]]' then raise exception 'Para pasarlo a envío falta la dirección'; end if;
    elsif v_pedido.destino_direccion is not null then
      -- pasa a retiro: la dirección del envío ya no va (queda en el historial)
      v_antes_c := v_antes_c || jsonb_build_object('destino_direccion', v_pedido.destino_direccion);
      v_despues_c := v_despues_c || jsonb_build_object('destino_direccion', null);
    end if;
  end if;
  if p_campos ? 'forma_pago' then
    v_txt := nullif(trim(p_campos->>'forma_pago'), '');
    if v_txt is null or v_txt not in ('efectivo', 'tarjeta', 'transferencia', 'mercadopago', 'cuenta_corriente') then
      raise exception 'Elegí cómo paga: efectivo, tarjeta, transferencia, Mercado Pago o cuenta corriente';
    end if;
    if v_txt is distinct from v_pedido.forma_pago then
      if v_pedido.pagado_en is not null or v_py then raise exception 'El pedido ya está pagado: la forma de pago no se cambia'; end if;
      v_antes_c := v_antes_c || jsonb_build_object('forma_pago', v_pedido.forma_pago);
      v_despues_c := v_despues_c || jsonb_build_object('forma_pago', v_txt);
    end if;
  end if;
  if p_campos ? 'notas' then
    v_notas := left(nullif(trim(p_campos->>'notas'), ''), 2000);
    if v_notas is distinct from v_pedido.notas then
      v_antes_c := v_antes_c || jsonb_build_object('notas', v_pedido.notas);
      v_despues_c := v_despues_c || jsonb_build_object('notas', v_notas);
    end if;
  end if;

  if jsonb_array_length(v_productos) = 0 and v_despues_c = '{}'::jsonb then
    return jsonb_build_object('cambios', 0, 'total', v_total_antes, 'totalAntes', v_total_antes, 'estado', v_pedido.estado,
                              'asignadoA', v_pedido.asignado_a, 'canal', v_pedido.canal, 'direccion', v_pedido.destino_direccion);
  end if;

  update pedidos set
    total = v_total,
    canal = case when v_despues_c ? 'canal' then (v_despues_c->>'canal')::canal_venta else canal end,
    entrega_fecha = case when v_despues_c ? 'entrega_fecha' then (v_despues_c->>'entrega_fecha')::date else entrega_fecha end,
    entrega_franja = case when v_despues_c ? 'entrega_franja' then v_despues_c->>'entrega_franja' else entrega_franja end,
    destino_direccion = case when v_despues_c ? 'destino_direccion' then v_despues_c->>'destino_direccion' else destino_direccion end,
    -- las coordenadas eran de la dirección vieja: el mapa usa la nueva
    destino_lat = case when v_despues_c ? 'destino_direccion' then null else destino_lat end,
    destino_lng = case when v_despues_c ? 'destino_direccion' then null else destino_lng end,
    forma_pago = case when v_despues_c ? 'forma_pago' then v_despues_c->>'forma_pago' else forma_pago end,
    notas = case when v_despues_c ? 'notas' then v_despues_c->>'notas' else notas end,
    cambio_por = coalesce(p_usuario, cambio_por), cambio_en = now()
  where id = p_pedido
  returning notas, destino_direccion into v_notas, v_dir_final;
  -- lo que quedó guardado, después de la limpieza de textos de la base
  if v_despues_c ? 'notas' then v_despues_c := v_despues_c || jsonb_build_object('notas', v_notas); end if;
  if v_despues_c ? 'destino_direccion' then v_despues_c := v_despues_c || jsonb_build_object('destino_direccion', v_dir_final); end if;

  insert into pedidos_historial(pedido_id, evento, estado_despues, usuario_id, detalle)
  values (p_pedido, 'editado', v_pedido.estado::text, p_usuario, jsonb_build_object(
    'productos', v_productos, 'antes', v_antes_c, 'despues', v_despues_c,
    'total_antes', v_total_antes, 'total', v_total, 'cambios_anulados', v_anulados));

  return jsonb_build_object(
    'cambios', jsonb_array_length(v_productos) + (select count(*) from jsonb_object_keys(v_despues_c))::int,
    'productos', v_productos, 'antes', v_antes_c, 'despues', v_despues_c,
    'totalAntes', v_total_antes, 'total', v_total, 'anulados', v_anulados,
    'estado', v_pedido.estado, 'asignadoA', v_pedido.asignado_a, 'canal', v_canal, 'direccion', v_dir_final);
end;
$function$;
revoke all on function public.editar_pedido(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
