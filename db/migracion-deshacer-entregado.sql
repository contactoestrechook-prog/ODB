-- ============================================================
-- DESHACER UN «ENTREGADO» MARCADO POR ERROR
-- (Leandro, 8/12/2026, con la foto de PICKUP-D85021EB6F7D: 12 Baron B Brut Nature marcados
-- «Entregado» el 7/12 y el cliente no los había retirado. «Cómo hago para volver este pedido al
-- estado anterior… lo puse por error» → «Sí, agregalo»: un botón solo para dueños.)
--
-- Hasta ahora un entregado no volvía desde la app (transiciones.ts: «lo que vuelve se hace con
-- Devolución en la Caja»), pero la devolución anula el ticket y deja el pedido entregado.
--
-- deshacer_entrega_pedido hace lo inverso de entregar_pedido, en una sola transacción:
--  1. anula el ticket de la entrega con anular_venta, así el stock vuelve;
--  2. borra la cola de ARCA de ese ticket si nada salió todavía (todo «pendiente»): la factura
--     y la nota de crédito que agrega anular_venta. Si algo ya salió ante ARCA, frena;
--  3. borra las acreditaciones pendientes de ese ticket;
--  4. vuelve a reservar lo que liberó entregar_pedido (reservado_del_renglon, renglón por renglón);
--  5. el pedido vuelve al estado que tenía antes de entregarlo (Listo o En camino) y sin venta,
--     así se entrega de nuevo como siempre;
--  6. deja constancia en tres lugares:
--     - el historial: el trigger escribe el paso y acá se le suma el motivo;
--     - un control de caja «anulacion»;
--     - la auditoría `pedido_entregado_deshecho`, con todo lo de antes.
--
-- No se deshace, y frena diciendo por qué, cuando:
--  - se cobró con Mercado Pago (la plata está atada al ticket);
--  - fue a cuenta corriente (la deuda ya se asentó con la factura);
--  - lo cobró PedidosYa;
--  - el ticket ya tuvo una devolución;
--  - la factura ya se emitió;
--  - la plata ya se acreditó.
-- Quién puede: lo frena la API (solo rol dueño); la base solo la llama la API (service_role).
--
-- p_corregir (Leandro, 8/12/2026: «deshacer o editar» → dos botones): true cuando el cliente SÍ
-- se lo llevó pero algo quedó mal (cantidades, productos, cómo pagó). Lo de la base es lo mismo;
-- cambia la constancia (historial, control de caja y auditoría dicen «para corregir») y lo que la
-- pantalla le dice a quien lo hizo. Después se edita y se entrega de nuevo: sale un ticket nuevo.
-- ============================================================

drop function if exists public.deshacer_entrega_pedido(uuid, uuid, text);

create or replace function public.deshacer_entrega_pedido(p_pedido uuid, p_usuario uuid default null, p_motivo text default null, p_corregir boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_pedido pedidos%rowtype;
  v_venta ventas%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_vuelve text;
  v_pagos jsonb;
  v_arca jsonb;
  v_acred jsonb;
  v_item record;
  v_r numeric;
  v_anulada jsonb;
  v_hist bigint;
  v_caja_cerrada boolean := false;
  v_revisar jsonb;
begin
  if v_motivo is null then
    raise exception 'Escribí por qué se deshace la entrega';
  end if;

  select * into v_pedido from pedidos where id = p_pedido for update;
  if not found then raise exception 'No existe el pedido'; end if;
  if v_pedido.estado <> 'entregado' then
    raise exception 'Ese pedido no está entregado: no hay entrega para deshacer';
  end if;
  if v_pedido.venta_id is null then
    raise exception 'Ese pedido no tiene el ticket de la entrega: no se puede deshacer desde acá';
  end if;

  select * into v_venta from ventas where id = v_pedido.venta_id for update;
  if not found then
    raise exception 'No encuentro el ticket de esa entrega: no se puede deshacer desde acá';
  end if;
  if v_venta.estado <> 'completada' then
    raise exception 'El ticket de esa entrega ya está %: no se puede deshacer desde acá', v_venta.estado;
  end if;

  -- lo que no se deshace desde acá
  if v_pedido.pagado_en is not null or exists (select 1 from pagos where venta_id = v_venta.id and medio = 'mercadopago') then
    raise exception 'Se cobró con Mercado Pago y la plata está atada al ticket: esta entrega no se deshace desde acá';
  end if;
  if exists (select 1 from pagos where venta_id = v_venta.id and medio = 'cta_cte') then
    raise exception 'Se entregó a cuenta corriente y la deuda ya se cargó con la factura: esta entrega no se deshace desde acá';
  end if;
  if coalesce(v_pedido.qr_retiro, '') like 'PY-%' or exists (select 1 from pagos where venta_id = v_venta.id and medio = 'pedidosya') then
    raise exception 'Lo cobró PedidosYa: esta entrega no se deshace desde acá';
  end if;
  if exists (select 1 from movimientos_stock where referencia_tipo = 'devolucion_parcial' and referencia_id = v_venta.id::text) then
    raise exception 'Ese ticket ya tuvo una devolución en la caja: esta entrega no se deshace desde acá';
  end if;
  if exists (select 1 from comprobantes_arca where venta_id = v_venta.id and estado <> 'pendiente')
     or exists (select 1 from comprobantes where venta_id = v_venta.id) then
    raise exception 'La factura de esa entrega ya se emitió: lo que vuelve se hace con «Devolución» en la Caja, que saca la nota de crédito';
  end if;
  if exists (select 1 from acreditaciones where venta_id = v_venta.id and estado <> 'pendiente') then
    raise exception 'La plata de esa entrega ya se acreditó: esta entrega no se deshace desde acá';
  end if;

  -- a qué vuelve: el estado que tenía cuando lo marcaron entregado
  select h.estado_antes into v_vuelve
    from pedidos_historial h
   where h.pedido_id = p_pedido and h.evento = 'estado' and h.estado_despues = 'entregado'
   order by h.creado_en desc, h.id desc
   limit 1;
  if v_vuelve is null or v_vuelve not in ('listo', 'en_camino') then
    v_vuelve := case when v_pedido.canal = 'domicilio' and v_pedido.en_camino_en is not null then 'en_camino' else 'listo' end;
  end if;

  -- lo de antes, para la auditoría
  select coalesce(jsonb_agg(jsonb_build_object('medio', medio, 'monto', monto, 'terminal', terminal) order by creado_en), '[]'::jsonb)
    into v_pagos from pagos where venta_id = v_venta.id;
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_arca from comprobantes_arca c where c.venta_id = v_venta.id;
  select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) into v_acred from acreditaciones a where a.venta_id = v_venta.id;
  select s.cerrada_en is not null into v_caja_cerrada from sesiones_caja s where s.id = v_venta.sesion_caja_id;

  -- 1. el ticket, anulado: el stock vuelve
  v_anulada := anular_venta(v_venta.id, p_usuario);
  -- 2. y 3. nada salió: ni factura ni nota de crédito ni acreditación por esperar
  delete from comprobantes_arca where venta_id = v_venta.id and estado = 'pendiente';
  delete from acreditaciones where venta_id = v_venta.id and estado = 'pendiente';
  -- 4. lo que liberó entregar_pedido, reservado otra vez
  for v_item in
    select producto_id, cantidad, reservado from pedidos_items where pedido_id = p_pedido
  loop
    v_r := reservado_del_renglon(v_pedido.reserva_stock, v_item.cantidad, v_item.reservado);
    if v_r > 0 then
      perform registrar_movimiento(v_item.producto_id, v_pedido.sucursal_id, 'reserva', -v_r,
                                   null, 'pedido', p_pedido::text, p_usuario);
    end if;
  end loop;

  -- 5. el pedido, como estaba antes de entregarlo
  update pedidos
     set estado = v_vuelve::estado_pedido, venta_id = null, entregado_en = null, entregado_por = null,
         cambio_por = p_usuario, cambio_en = now()
   where id = p_pedido;

  -- 6. constancia. El trigger del historial ya escribió el paso (entregado → v_vuelve): se le suma el motivo
  update pedidos_historial
     set detalle = coalesce(detalle, '{}'::jsonb)
                   || jsonb_build_object('deshecho', true, 'corregir', coalesce(p_corregir, false), 'motivo', v_motivo, 'venta_anulada', v_venta.id, 'total', v_venta.total)
   where id = (select max(id) from pedidos_historial
                where pedido_id = p_pedido and evento = 'estado' and estado_antes = 'entregado'
                  and estado_despues = v_vuelve and creado_en >= now())
  returning id into v_hist;
  if v_hist is null then
    insert into pedidos_historial (pedido_id, evento, estado_antes, estado_despues, usuario_id, detalle)
    values (p_pedido, 'estado', 'entregado', v_vuelve, p_usuario,
            jsonb_build_object('deshecho', true, 'corregir', coalesce(p_corregir, false), 'motivo', v_motivo, 'venta_anulada', v_venta.id, 'total', v_venta.total));
  end if;

  insert into caja_controles (tipo, venta_id, sucursal_id, datos, cajero_id, autorizado_por)
  values ('anulacion', v_venta.id, v_venta.sucursal_id,
          jsonb_build_object('motivo', v_motivo, 'total', v_venta.total, 'pagos', v_pagos, 'por_mercado_pago', 0,
                             'entrega_deshecha', coalesce(v_pedido.qr_retiro, p_pedido::text), 'para_corregir', coalesce(p_corregir, false)),
          p_usuario, p_usuario);

  -- si después de la entrega se cargó el stock del Crack, ese número ya no contaba la reserva
  select coalesce(jsonb_agg(distinct pr.nombre), '[]'::jsonb) into v_revisar
    from pedidos_items pi join productos pr on pr.id = pi.producto_id
   where pi.pedido_id = p_pedido
     and exists (select 1 from movimientos_stock m
                  where m.producto_id = pi.producto_id and m.sucursal_id = v_pedido.sucursal_id
                    and m.referencia_tipo = 'importacion' and m.creado_en > v_pedido.entregado_en);

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'pedido_entregado_deshecho', 'pedidos', p_pedido::text,
          jsonb_build_object('pedido', to_jsonb(v_pedido), 'venta', to_jsonb(v_venta), 'pagos', v_pagos,
                             'comprobantes_arca', v_arca, 'acreditaciones', v_acred),
          jsonb_build_object('estado', v_vuelve, 'motivo', v_motivo, 'corregir', coalesce(p_corregir, false), 'anular_venta', v_anulada, 'revisar_stock', v_revisar));

  return jsonb_build_object(
    'estado', v_vuelve,
    'codigo', v_pedido.qr_retiro,
    'venta_anulada', v_venta.id,
    'total', v_venta.total,
    'pagos', v_pagos,
    'caja_cerrada', coalesce(v_caja_cerrada, false),
    'corregir', coalesce(p_corregir, false),
    'revisar_stock', v_revisar);
end $function$;

revoke all on function public.deshacer_entrega_pedido(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.deshacer_entrega_pedido(uuid, uuid, text, boolean) to service_role;

notify pgrst, 'reload schema';
