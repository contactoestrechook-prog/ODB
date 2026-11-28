-- ============================================================
-- ODB — Las picadas se venden aunque no haya stock + la caja le habla al bot (28/11/2026)
--
-- Leandro, 28/11/2026, después de la charla de Alexandra («dos picadas chicas sin
-- roquefort», tres consultas a la caja en 7 minutos y ningún pedido): «Sí, las cuatro».
--
-- 1) LO QUE SE ARMA A PEDIDO NO CUENTA STOCK. productos.se_arma_a_pedido existe desde el
--    5/10/2026 (migracion-bot-pedido-completo.sql) y está prendido en las 6 picadas, pero
--    nada lo miraba: con stock 0 el bot no las podía cotizar y el pedido no se podía crear
--    («Stock insuficiente» al reservar). Ahora registrar_movimiento deja el movimiento
--    anotado (se sigue viendo quién reservó, vendió o ajustó) pero no toca el stock de esos
--    productos. Reservar, entregar, cancelar, sumar al pedido y la puesta al día con el
--    Crack pasan todos por acá, así que todo el circuito queda parejo: la reserva cuenta
--    como hecha (faltantes no las marca) y el stock queda en lo que estaba.
--
-- 2) «PICADA CHICA» = COMBO PICADA BOX (L3652, $44.500 de lista, lo mismo que contestó
--    Jaqueline). Se suma al alias de búsqueda: el bot la encuentra por «chica».
--
-- 3) LA CAJA LE PUEDE HABLAR AL BOT. bot_consultas_internas.para_el_bot: la respuesta de
--    la caja fue una indicación para el bot («sí, confirmalo», «salen $44.500 c/u»), no un
--    texto para el cliente. No se le manda al cliente tal cual: el bot la usa y le escribe él.
-- ============================================================

create or replace function public.registrar_movimiento(p_producto_id uuid, p_sucursal_id uuid, p_tipo tipo_movimiento, p_cantidad numeric, p_motivo text DEFAULT NULL::text, p_referencia_tipo text DEFAULT NULL::text, p_referencia_id text DEFAULT NULL::text, p_usuario_id uuid DEFAULT NULL::uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if v_nueva < 0 then
    raise exception 'Stock insuficiente: la operación dejaría % unidades', v_nueva;
  end if;

  insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
  values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
  returning id into v_id;
  return v_id;
end $function$;

-- «picada chica»: la Combo Picada Box (una sola vez, aunque se corra de nuevo)
update public.productos
   set alias_busqueda = trim(concat_ws(' ', alias_busqueda, 'picada chica chiquita pequeña'))
 where sku = 'L3652' and coalesce(alias_busqueda, '') !~* '\mchica\M';

alter table public.bot_consultas_internas add column if not exists para_el_bot boolean not null default false;
comment on column public.bot_consultas_internas.para_el_bot is
  'La caja la contestó con una indicación para el bot (28/11/2026): no se le manda al cliente tal cual; el bot la usa y le escribe él.';
