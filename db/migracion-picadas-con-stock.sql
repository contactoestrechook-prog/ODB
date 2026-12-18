-- ============================================================
-- ODB — Las picadas de producción propia SUMAN stock (18/12/2026)
--
-- Juan Pablo, grupo «Metagroup + ODB», 18/12/2026 18:32: «Chicos acabamos de ingresar dos
-- veces picadas de producción propia al sistema. Pero vamos a stock y están en 0». Jaqueline
-- había cargado por «Sumar mercadería por remito» (proveedor «Produccion Propia ODB») la
-- OC #407 (15 Combo Picada Box, L3652) y la OC #408 (20 más). El 5/12 pasó lo mismo con la
-- OC #365 (2 Picada ODB XL) y nadie lo notó.
--
-- LA CAUSA: el 28/11 (migracion-picadas-a-pedido-caja-al-bot.sql) registrar_movimiento dejó
-- de tocar el stock de TODO lo que tiene productos.se_arma_a_pedido (las 6 picadas): servía
-- para que el bot las cotice y el pedido se cree sin stock, pero también tiró lo que entra.
-- Los movimientos quedaban anotados («compra 15», «compra 20») y el stock seguía en 0.
--
-- AHORA, para lo que se arma a pedido:
--   · RESERVAR y LIBERAR siguen sin tocar el stock: un pedido de picada no aparta las que
--     ya están hechas (se pueden armar más), y cada reserva vieja se libera igual que se
--     hizo, sin dejar picadas de más ni de menos.
--   · LA VENTA resta lo que hay y nunca deja el stock abajo de 0: lo que faltaba se armó a
--     pedido. El movimiento guarda lo vendido y el motivo dice cuántas se armaron sin stock.
--   · TODO LO DEMÁS (compra, remito, producción propia, devolución, ajuste, merma,
--     traspasos, carga del Crack) mueve el stock como en cualquier producto.
-- El bot y la caja no cambian: las picadas se cotizan y se venden aunque el stock esté en 0.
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
  v_hay numeric;
  v_resta numeric;
  v_motivo text := p_motivo;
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

  -- lo que se arma a pedido (las picadas), 18/12/2026: lo que entra suma como siempre;
  -- las reservas no apartan stock y la venta resta lo que hay, sin bajar de 0
  if exists (select 1 from productos where id = p_producto_id and se_arma_a_pedido) then
    if p_tipo in ('reserva', 'liberacion_reserva') then
      insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
      values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
      returning id into v_id;
      return v_id;
    end if;

    if p_tipo = 'venta' then
      insert into stock (producto_id, sucursal_id, cantidad)
      values (p_producto_id, p_sucursal_id, 0)
      on conflict (producto_id, sucursal_id) do nothing;
      select greatest(coalesce(cantidad, 0), 0) into v_hay
        from stock where producto_id = p_producto_id and sucursal_id = p_sucursal_id for update;
      v_resta := least(-p_cantidad, v_hay);
      if v_resta > 0 then
        update stock set cantidad = cantidad - v_resta
         where producto_id = p_producto_id and sucursal_id = p_sucursal_id;
      end if;
      if v_resta < -p_cantidad then
        v_motivo := concat_ws(' · ', nullif(trim(p_motivo), ''),
          'se armó a pedido: ' || trim_scale(-p_cantidad - v_resta) || ' sin stock');
      end if;
      insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
      values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, v_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id)
      returning id into v_id;
      return v_id;
    end if;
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
