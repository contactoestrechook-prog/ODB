-- ============================================================
-- EL PEDIDO COBRADO EN EFECTIVO O POR TRANSFERENCIA SE REGISTRA CON EL DESCUENTO
-- (Leandro, 5/12/2026: «lo cotiza y le ponen en efectivo 176.100, en transferencia 158.490. De
-- hecho, la clienta ya transfirió… no me está tomando el descuento, me está poniendo como que es
-- a 176.100»).
--
-- Los renglones del pedido guardan el precio de lista (precio_unitario congelado) y
-- registrar_venta usa el congelado tal cual: el descuento «Contado 10%» de la caja (precio_vigente
-- con el medio) nunca se aplicaba a un pedido. DOM-89B2B4B0C7C1: el bot cotizó $176.100 o
-- $158.490 por transferencia, le pidió $158.490 con el alias, la clienta transfirió $158.490 y
-- «Entregar» registraba una venta de $176.100 por transferencia.
--
-- p_contado (nuevo, opcional): {"porcentaje": 10, "productos": ["<producto_id>", …]}. Lo arma la
-- API con la MISMA regla con que el bot cotizó (apps/api/src/pedidos/cobro-contado.ts) y solo si
-- el medio es efectivo o transferencia. La base lo vuelve a mirar: solo con medio efectivo o
-- transferencia (no Mercado Pago, PedidosYa, tarjeta ni cuenta corriente), solo a renglones con
-- precio congelado (los que no tienen ya llevan el descuento por precio_vigente) y con un
-- porcentaje entre 0 y 50. Sin p_contado, todo igual que antes.
-- ============================================================

drop function if exists public.entregar_pedido(uuid, uuid, text);

create or replace function public.entregar_pedido(p_pedido uuid, p_usuario uuid default null::uuid, p_medio text default null::text, p_contado jsonb default null::jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_pedido pedidos%rowtype;
  v_item record;
  v_medio text;
  v_segmento tipo_cliente;
  v_verificado boolean := false;
  v_dni text;
  v_precio numeric;
  v_total numeric := 0;
  v_sesion uuid;
  v_venta_id uuid;
  v_venta jsonb;
  v_r numeric;
  v_items jsonb := '[]'::jsonb;
  v_pct numeric := 0;
  v_con_descuento uuid[] := '{}';
begin
  select * into v_pedido from pedidos where id = p_pedido for update;
  if not found then raise exception 'No existe el pedido'; end if;

  if v_pedido.estado = 'entregado' and v_pedido.venta_id is not null then
    return jsonb_build_object('pedido_id', p_pedido, 'venta_id', v_pedido.venta_id, 'estado', 'entregado', 'duplicada', true);
  end if;
  if v_pedido.estado not in ('listo', 'en_camino') then
    raise exception 'Transicion invalida: % -> entregado', v_pedido.estado;
  end if;

  if v_pedido.cliente_id is not null then
    select tipo, verificado, dni into v_segmento, v_verificado, v_dni
    from clientes where id = v_pedido.cliente_id;
  end if;

  v_medio := case
    when v_pedido.qr_retiro like 'PY-%' then 'pedidosya'
    when v_pedido.pagado_en is not null then 'mercadopago'
    else coalesce(nullif(trim(p_medio), ''), 'efectivo')
  end;
  -- cuenta corriente (25/11/2026): la valida la API antes (cuenta habilitada y tope) y la
  -- deuda la asienta el comprobante que emite después de la entrega
  if v_medio not in ('efectivo', 'tarjeta', 'transferencia', 'mercadopago', 'pedidosya', 'cta_cte') then
    raise exception 'Medio de pago % no válido para entregar un pedido', v_medio;
  end if;

  -- en efectivo o por transferencia, el descuento de contado (5/12/2026)
  if v_medio in ('efectivo', 'transferencia') and p_contado is not null and jsonb_typeof(p_contado) = 'object' then
    v_pct := coalesce(nullif(p_contado->>'porcentaje', '')::numeric, 0);
    if v_pct <= 0 or v_pct > 50 then
      v_pct := 0;
    elsif jsonb_typeof(p_contado->'productos') = 'array' then
      select coalesce(array_agg(x::uuid), '{}') into v_con_descuento
        from jsonb_array_elements_text(p_contado->'productos') x;
    end if;
  end if;

  -- la plata del mostrador tiene que caer en una caja abierta
  select s.id into v_sesion
  from sesiones_caja s join cajas c on c.id = s.caja_id
  where s.cerrada_en is null and c.sucursal_id = v_pedido.sucursal_id
  order by (s.usuario_id = p_usuario) desc, s.abierta_en desc
  limit 1;
  if v_medio = 'efectivo' and v_sesion is null then
    raise exception 'Abrí la caja de la sucursal antes de entregar un pedido cobrando en efectivo';
  end if;

  v_venta_id := coalesce(v_pedido.venta_id, gen_random_uuid());

  for v_item in
    select producto_id, cantidad, precio_unitario, reservado from pedidos_items where pedido_id = p_pedido
  loop
    v_r := reservado_del_renglon(v_pedido.reserva_stock, v_item.cantidad, v_item.reservado);
    if v_r > 0 then
      perform registrar_movimiento(
        v_item.producto_id, v_pedido.sucursal_id, 'liberacion_reserva', v_r,
        null, 'pedido', p_pedido::text, p_usuario);
    end if;
    if v_item.precio_unitario is not null then
      v_precio := v_item.precio_unitario;
      if v_pct > 0 and v_item.producto_id = any(v_con_descuento) then
        v_precio := round(v_precio * (1 - v_pct / 100), 2);
      end if;
    else
      select pv.precio_final into v_precio
      from precio_vigente(v_item.producto_id, now(), v_segmento, v_medio, v_verificado, false) pv;
    end if;
    v_total := v_total + round(v_item.cantidad * coalesce(v_precio, 0), 2);
    -- a la venta va el precio congelado (con el descuento, si corresponde); sin congelado, null
    -- como siempre: registrar_venta lo busca con el medio
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'producto_id', v_item.producto_id, 'cantidad', v_item.cantidad,
      'precio_unitario', case when v_item.precio_unitario is null then null else v_precio end));
  end loop;

  perform liberar_estacionamiento(p_pedido);

  v_venta := registrar_venta(
    v_pedido.sucursal_id,
    v_items,
    jsonb_build_array(jsonb_build_object('medio', v_medio, 'monto', v_total)),
    v_pedido.canal, v_dni, v_sesion, p_usuario, v_venta_id, 0, null, false);

  update pedidos
    set estado = 'entregado', venta_id = v_venta_id, entregado_en = now(), entregado_por = p_usuario,
        cambio_por = p_usuario, cambio_en = now()
    where id = p_pedido;

  return jsonb_build_object('pedido_id', p_pedido, 'venta_id', v_venta_id, 'estado', 'entregado',
                            'total', v_total, 'medio', v_medio, 'sesion_caja', v_sesion,
                            'descuento_contado', v_pct > 0 and cardinality(v_con_descuento) > 0);
end $function$;

revoke all on function public.entregar_pedido(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.entregar_pedido(uuid, uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';
