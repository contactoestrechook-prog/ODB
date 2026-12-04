-- LO QUE LA CASA DICE QUE HAY ENTRA AL PEDIDO (Leandro, 4/12/2026: «el tema son las cosas que está
-- hablando el bot y ella aclara algo porque el bot se equivoca: que el bot pueda leer, interpretar
-- y seguir la charla»).
--
-- El caso de todos los días: la mercadería entró y el sistema todavía no la tiene, el bot dice «de
-- esto no tengo», Jaqueline escribe desde el teléfono «sí hay, son 2 packs». El bot ahora arma el
-- pedido con lo que dijo ella (el renglón va con "hayPorLaCasa": true en la cotización), pero al
-- confirmarlo la base reservaba la cantidad entera y frenaba con «Stock insuficiente»: el pedido
-- no entraba.
--
-- Cambio: SOLO en los renglones marcados por la casa, se reserva lo que figura (como
-- reservar_lo_que_hay, el «Pasar a pedido» desde la charla) y pedidos_items.reservado dice cuánto;
-- lo que falta lo ve quien arma, como cualquier faltante. Los demás renglones, igual que siempre.
-- La API solo pone la marca si en esa charla escribió una persona de la casa.
--
-- Se aplica como parche sobre la función que está en la base (no sobre un archivo viejo): busca el
-- renglón exacto de la reserva y, si no está una sola vez, frena sin tocar nada. Si ya se aplicó,
-- no hace nada.

do $migracion$
declare
  d text := pg_get_functiondef('public.confirmar_cotizacion_bot(uuid,text,text,text,text,numeric)'::regprocedure);
  viejo constant text := $v$perform registrar_movimiento((item->>'producto_id')::uuid,q.sucursal_id,'reserva',-(item->>'cantidad')::numeric,null,'pedido',pedido::text,null);$v$;
  nuevo constant text := $n$if coalesce((item->>'hayPorLaCasa')::boolean, false) then
    -- (4/12/2026) la casa dijo que hay aunque el sistema lo dé sin stock: se reserva lo que figura
    -- (primero se anota cuánto, porque la reserva baja el stock) y el resto lo ve quien arma
    -- (con alias: dentro de la función, «cantidad» también es una variable)
    update pedidos_items pit set reservado = least(pit.cantidad, greatest(coalesce((select s.cantidad from stock s where s.producto_id = (item->>'producto_id')::uuid and s.sucursal_id = q.sucursal_id), 0), 0))
     where pit.pedido_id = pedido and pit.producto_id = (item->>'producto_id')::uuid;
    perform registrar_movimiento(pi.producto_id, q.sucursal_id, 'reserva', -pi.reservado, null, 'pedido', pedido::text, null)
       from pedidos_items pi
      where pi.pedido_id = pedido and pi.producto_id = (item->>'producto_id')::uuid and pi.reservado > 0;
  else
    perform registrar_movimiento((item->>'producto_id')::uuid,q.sucursal_id,'reserva',-(item->>'cantidad')::numeric,null,'pedido',pedido::text,null);
  end if;$n$;
  veces int;
begin
  if position('hayPorLaCasa' in d) > 0 then
    raise notice 'confirmar_cotizacion_bot ya tiene lo de la casa: no se toca';
    return;
  end if;
  veces := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
  if veces <> 1 then
    raise exception 'No encontré una sola vez el renglón de la reserva (está % veces): no se toca nada', veces;
  end if;
  execute replace(d, viejo, nuevo);
end
$migracion$;
