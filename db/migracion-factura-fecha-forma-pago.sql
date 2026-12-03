-- FECHA Y FORMA DE PAGO DESDE LA CARGA DE LA FACTURA (3/12/2026). Leandro: «que en la carga de la
-- factura tb podamos poner la fecha de pago de la factura y la forma de pago de la misma asi cuando
-- pasa al otro modulo ya pasa con la informacion completa».
--
--  · facturas_proveedor.fecha_pago y forma_pago: cuándo se paga (o se pagó) y cómo. Se anotan al
--    cargarla y llegan precargados al registrar el pago (Facturas de compra) y a la orden de pago.
--    Las formas son las del pago: transferencia, efectivo, cheque, mp (Mercado Pago) y otro.
--  · La factura «ya pagada» al cargarla nace pagada, como antes, con la fecha y la forma anotadas
--    en ella: NO se agrega un pago aparte (con un pago cargado la factura ya no se podría anular).
--  · facturas_proveedor_pagos.fecha: el día en que se pagó (antes solo quedaba cuándo se anotó).
--    Los pagos que ya estaban toman el día en que se anotaron.
--  · registrar_pago_factura recibe la fecha (nunca después de hoy) y, cuando el pago completa la
--    factura, deja en ella la fecha y la forma con que se terminó de pagar.
-- APLICADA por MCP en utemmsmuwocerhmuxrbs (factura_fecha_forma_pago).

alter table public.facturas_proveedor
  add column if not exists fecha_pago date,
  add column if not exists forma_pago text;

alter table public.facturas_proveedor_pagos add column if not exists fecha date;
update public.facturas_proveedor_pagos
  set fecha = (creado_en at time zone 'America/Argentina/Buenos_Aires')::date
  where fecha is null;
alter table public.facturas_proveedor_pagos
  alter column fecha set default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  alter column fecha set not null;

-- la de 5 datos se reemplaza: con las dos juntas, la API no sabría a cuál llamar
drop function if exists public.registrar_pago_factura(uuid, numeric, text, text, uuid);

create or replace function public.registrar_pago_factura(
  p_factura uuid,
  p_monto numeric,
  p_medio text DEFAULT 'transferencia'::text,
  p_nota text DEFAULT NULL::text,
  p_usuario uuid DEFAULT NULL::uuid,
  p_fecha date DEFAULT NULL::date
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  f record;
  v_saldo numeric;
  v_monto numeric;
  v_pagado numeric;
  v_estado text;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
  v_medio text := coalesce(nullif(trim(p_medio), ''), 'transferencia');
begin
  if p_monto is null or p_monto <= 0 then
    raise exception 'El pago debe ser mayor a cero';
  end if;
  if v_fecha > v_hoy then
    raise exception 'La fecha del pago no puede ser posterior a hoy';
  end if;

  select id, monto, monto_pagado, estado into f
  from facturas_proveedor where id = p_factura for update;
  if not found then raise exception 'Factura inexistente'; end if;
  if f.estado = 'anulada' then raise exception 'La factura está anulada'; end if;
  if f.estado = 'en_pago' then raise exception 'La factura está dentro de una orden de pago: registrá el pago por ese circuito'; end if;

  v_saldo := round(f.monto - coalesce(f.monto_pagado, 0), 2);
  v_monto := round(p_monto, 2);
  -- lo que se pasa por el redondeo de la pantalla (menos de $ 1) es pagar el saldo justo
  if v_monto > v_saldo and v_monto - v_saldo < 1 then v_monto := v_saldo; end if;
  if v_monto <= 0 then raise exception 'Esta factura no tiene saldo para pagar'; end if;
  if v_monto > v_saldo then
    raise exception 'El pago supera el saldo pendiente ($ %)',
      translate(to_char(v_saldo, 'FM999,999,999,990.00'), ',.', '.,');
  end if;

  insert into facturas_proveedor_pagos (factura_id, monto, medio, nota, usuario_id, fecha)
  values (p_factura, v_monto, v_medio, p_nota, p_usuario, v_fecha);

  v_pagado := coalesce(f.monto_pagado, 0) + v_monto;
  v_estado := case when v_pagado >= f.monto - 0.01 then 'pagada' else 'parcial' end;
  update facturas_proveedor
    set monto_pagado = v_pagado,
        estado = v_estado,
        -- pagada del todo: queda cuándo y cómo se terminó de pagar
        fecha_pago = case when v_estado = 'pagada' then v_fecha else fecha_pago end,
        forma_pago = case when v_estado = 'pagada' then v_medio else forma_pago end
    where id = p_factura;

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (p_usuario, 'pago_factura_proveedor', 'facturas_proveedor', p_factura::text,
          jsonb_build_object('monto', v_monto, 'medio', v_medio, 'fecha', v_fecha, 'estado', v_estado));

  return jsonb_build_object('ok', true, 'estado', v_estado, 'pagado', v_pagado, 'monto', v_monto, 'fecha', v_fecha);
end $function$;

-- cerrada como la anterior: solo la API (seguridad-funciones-anon)
revoke all on function public.registrar_pago_factura(uuid, numeric, text, text, uuid, date) from public, anon, authenticated;
grant execute on function public.registrar_pago_factura(uuid, numeric, text, text, uuid, date) to service_role;
