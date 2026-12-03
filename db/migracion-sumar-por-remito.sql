-- SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026).
-- Preguntó cómo se suma stock «sin proveedor» y «¿en dónde lo pagás?». Eran dos caminos que no
-- se conectaban: Stock › «+ Ajustar stock» sumaba sin costo ni plata, y el pago iba aparte por la
-- caja. Se le propuso un solo paso y contestó: «sumar mercaderia por remito que se llame».
--
-- Es la EXCEPCIÓN aprobada a la regla del 1/12 («el stock suma recién cuando administración aprueba
-- la factura»): acá suma con el remito, en el momento, y queda «por remito, sin factura»
-- (remitos.estado = 'sin_factura'), así no queda esperando. Si un día llega la factura, se cruza
-- con el remito como siempre (Compras la encuentra y carga sólo la factura): no suma dos veces.
--
-- «¿Cómo se pagó?» es obligatorio y va en la MISMA transacción que el stock: o entra todo o no
-- entra nada. Si la caja se cerró, falta la llave o el monto no sirve, no suma ni una unidad.
--   a_pagar    → queda a pagar: Compras › Órdenes de pago lo muestra hasta que se paga o llega la factura
--   caja       → egreso en una caja abierta (entra en el arqueo); respeta la llave de Caja Administración
--   caja_dueno → salida en la caja del dueño (sólo quien la lleva)
--   otro       → transferencia, Mercado Pago, cheque u otro: queda anotado, sin tocar cajas
--                (los mismos códigos del pago de una factura: compras/forma-pago.ts)
--
-- Agrega columnas, un índice y funciones. No cambia ni borra ningún dato.

set local lock_timeout = '5s';

-- ---------- 1. El pago, en el remito ----------
alter table remitos
  add column if not exists pago_forma text,
  add column if not exists pago_monto numeric(14,2),
  add column if not exists pago_medio text,
  add column if not exists pago_nota text,
  add column if not exists pago_caja_movimiento_id bigint references caja_movimientos(id),
  add column if not exists pago_caja_dueno_id uuid references caja_dueno_movimientos(id),
  add column if not exists pago_registrado_por uuid references usuarios(id),
  add column if not exists pago_registrado_en timestamptz,
  add column if not exists pagado_en timestamptz;

alter table remitos drop constraint if exists remitos_pago_forma_check;
alter table remitos add constraint remitos_pago_forma_check
  check (pago_forma is null or pago_forma in ('a_pagar', 'caja', 'caja_dueno', 'otro'));
alter table remitos drop constraint if exists remitos_pago_medio_check;
alter table remitos add constraint remitos_pago_medio_check
  check (pago_medio is null or pago_medio in ('efectivo', 'transferencia', 'mp', 'cheque', 'otro'));
alter table remitos drop constraint if exists remitos_pago_monto_check;
alter table remitos add constraint remitos_pago_monto_check
  check (pago_forma is null or pago_monto > 0);

-- lo que queda a pagar se busca así (Compras › Órdenes de pago)
create index if not exists remitos_a_pagar on remitos (creado_en desc) where pago_forma = 'a_pagar' and factura_id is null;

-- el egreso de la caja sabe de qué remito es
alter table caja_movimientos add column if not exists remito_id uuid references remitos(id);

-- ---------- 2. Registrar el pago de un remito (lo usan las dos funciones de abajo) ----------
-- La caja: abierta, con la llave si la tiene (ni el rol de dueño alcanza, igual que caja.service.ts);
-- una caja sin llave la toca quien la abrió, un gerente o un dueño. Se traba la sesión para que
-- nadie la cierre en el medio. Si no alcanza el efectivo, lo frena caja_movimiento_sin_negativo (3/12) y
-- no entra nada. La caja del dueño: sólo quien tiene el permiso caja_dueno.
create or replace function _registrar_pago_remito(p_remito uuid, p_pago jsonb, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_forma text := nullif(trim(coalesce(p_pago->>'forma', '')), '');
  v_monto numeric;
  v_medio text := nullif(trim(coalesce(p_pago->>'medio', '')), '');
  v_nota text := nullif(left(trim(coalesce(p_pago->>'nota', '')), 200), '');
  v_sesion uuid;
  v_usuario usuarios%rowtype;
  v_roles text[];
  v_permisos text[];
  v_caja text;
  v_llave text;
  v_dueno_de_la_caja uuid;
  v_cerrada timestamptz;
  v_mov bigint;
  v_dueno uuid;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if v_forma is null or v_forma not in ('a_pagar', 'caja', 'caja_dueno', 'otro') then raise exception 'Elegí cómo se pagó'; end if;
  begin
    v_monto := round((p_pago->>'monto')::numeric, 2);
  exception when others then
    raise exception 'El monto no es un número';
  end;
  if v_monto is null or v_monto <= 0 then raise exception 'Poné cuánto se pagó (mayor a cero)'; end if;
  if v_monto >= 10000000000 then raise exception 'El monto es demasiado grande: revisalo'; end if;

  select * into v_usuario from usuarios where id = p_usuario;
  if not found or v_usuario.activo is false then raise exception 'No sé quién sos: volvé a entrar al sistema'; end if;
  v_roles := coalesce(v_usuario.roles::text[], '{}') || array[v_usuario.rol::text];
  v_permisos := coalesce(v_usuario.permisos, '{}');

  if v_forma = 'caja' then
    begin
      v_sesion := nullif(p_pago->>'sesion_id', '')::uuid;
    exception when others then
      raise exception 'Esa caja no existe';
    end;
    if v_sesion is null then raise exception 'Elegí de qué caja salió la plata'; end if;
    select c.nombre, nullif(trim(coalesce(c.permiso, '')), ''), sc.usuario_id, sc.cerrada_en
      into v_caja, v_llave, v_dueno_de_la_caja, v_cerrada
      from sesiones_caja sc join cajas c on c.id = sc.caja_id
     where sc.id = v_sesion
       for update of sc;
    if not found then raise exception 'Esa caja no existe'; end if;
    if v_cerrada is not null then raise exception 'La % ya se cerró: elegí otra caja abierta', v_caja; end if;
    if v_llave is not null then
      if not (v_llave = any (v_permisos)) then raise exception 'La % la usan solo las personas habilitadas', v_caja; end if;
    elsif v_dueno_de_la_caja is distinct from p_usuario and not (v_roles && array['gerente', 'dueno']) then
      raise exception 'De la % saca plata quien la abrió, un gerente o un dueño', v_caja;
    end if;
    insert into caja_movimientos (sesion_id, tipo, monto, motivo, usuario_id, remito_id)
    values (v_sesion, 'egreso', v_monto,
            coalesce(nullif(trim(coalesce(p_pago->>'motivo_caja', '')), ''), 'Pago de mercadería por remito'),
            p_usuario, p_remito)
    returning id into v_mov;
    v_medio := 'efectivo';
  elsif v_forma = 'caja_dueno' then
    if not ('caja_dueno' = any (v_permisos)) then raise exception 'La caja del dueño la usa solo quien la lleva'; end if;
    insert into caja_dueno_movimientos (tipo, cuadro_id, fecha, motivo, monto, creado_por)
    values ('egreso', null, v_hoy,
            left(coalesce(nullif(trim(coalesce(p_pago->>'motivo_dueno', '')), ''), 'Mercadería por remito'), 200),
            v_monto, p_usuario)
    returning id into v_dueno;
    v_medio := 'efectivo';
  elsif v_forma = 'otro' then
    if v_medio is null or v_medio not in ('transferencia', 'mp', 'cheque', 'otro') then
      raise exception 'Elegí con qué se pagó';
    end if;
    if v_medio = 'otro' and v_nota is null then raise exception 'Contá con qué se pagó'; end if;
  else
    v_medio := null;
  end if;

  update remitos
     set pago_forma = v_forma, pago_monto = v_monto, pago_medio = v_medio, pago_nota = v_nota,
         pago_caja_movimiento_id = v_mov, pago_caja_dueno_id = v_dueno,
         pago_registrado_por = p_usuario, pago_registrado_en = now(),
         pagado_en = case when v_forma = 'a_pagar' then null else now() end
   where id = p_remito;
  if not found then raise exception 'Ese remito no existe'; end if;

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (p_usuario, case when v_forma = 'a_pagar' then 'remito_queda_a_pagar' else 'remito_pagado' end, 'remitos', p_remito::text,
          jsonb_build_object('forma', v_forma, 'monto', v_monto, 'medio', v_medio, 'nota', v_nota,
                             'sesion_caja', v_sesion, 'caja', v_caja, 'caja_movimiento_id', v_mov, 'caja_dueno_id', v_dueno));

  return jsonb_build_object('forma', v_forma, 'monto', v_monto, 'medio', v_medio, 'caja', v_caja,
                            'caja_movimiento_id', v_mov, 'caja_dueno_id', v_dueno);
end $$;

-- ---------- 3. Sumar mercadería por remito: stock + pago + lo recibido en la puerta, todo junto ----------
-- p_datos: usuario_id, proveedor_id, sucursal_id, numero_remito, archivo_url,
--          items (como recibir_compra_directa), items_precio (null = no cambia costo ni precio),
--          pago {forma, monto, medio, nota, sesion_id, motivo_caja, motivo_dueno}, recepciones [uuid]
create or replace function sumar_por_remito(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid;
  v_prov uuid;
  v_suc uuid;
  v_numero text := nullif(trim(coalesce(p_datos->>'numero_remito', '')), '');
  v_precios jsonb := case when jsonb_typeof(p_datos->'items_precio') = 'array' and jsonb_array_length(p_datos->'items_precio') > 0 then p_datos->'items_precio' end;
  v_entrada jsonb;
  v_remito uuid;
  v_pago jsonb;
  v_ids uuid[];
  v_fila ingresos_puerta%rowtype;
  v_cerradas int := 0;
begin
  begin
    v_usuario := (p_datos->>'usuario_id')::uuid;
    v_prov := (p_datos->>'proveedor_id')::uuid;
    v_suc := (p_datos->>'sucursal_id')::uuid;
  exception when others then
    raise exception 'Faltan datos del remito';
  end;
  if v_usuario is null then raise exception 'No sé quién sos: volvé a entrar al sistema'; end if;
  if v_prov is null or not exists (select 1 from proveedores where id = v_prov) then raise exception 'Ese proveedor no existe'; end if;
  if v_suc is null or not exists (select 1 from sucursales where id = v_suc) then raise exception 'Elegí la sucursal'; end if;
  if jsonb_typeof(p_datos->'pago') is distinct from 'object' then raise exception 'Elegí cómo se pagó'; end if;

  -- 1. el stock, igual que siempre: orden retroactiva, remito, lotes y (con proveedor) costo y precio
  v_entrada := recibir_compra_directa(v_prov, v_suc, p_datos->'items', v_numero, v_usuario, v_precios);
  v_remito := (v_entrada->>'remito_id')::uuid;

  -- 2. por remito, sin factura: no espera nada. Si la factura llega, se cruza igual.
  update remitos set estado = 'sin_factura', archivo_url = nullif(trim(coalesce(p_datos->>'archivo_url', '')), '') where id = v_remito;

  -- 3. cómo se pagó (si falla, no queda nada de lo anterior)
  v_pago := _registrar_pago_remito(v_remito, p_datos->'pago', v_usuario);

  -- 4. lo que se recibió en la puerta y esperaba su comprobante: se cierra con este remito
  begin
    select coalesce(array_agg(distinct x::uuid), '{}') into v_ids
      from jsonb_array_elements_text(case when jsonb_typeof(p_datos->'recepciones') = 'array' then p_datos->'recepciones' else '[]'::jsonb end) x;
  exception when others then
    raise exception 'Alguna de las recepciones no existe';
  end;
  for v_fila in select * from ingresos_puerta where id = any (v_ids) order by id for update loop
    if v_fila.estado <> 'espera_factura' then raise exception 'La recepción #% ya no espera su comprobante', v_fila.numero; end if;
    if v_fila.proveedor_id <> v_prov then raise exception 'La recepción #% es de otro proveedor', v_fila.numero; end if;
    if v_fila.sucursal_id <> v_suc then raise exception 'La recepción #% es de otra sucursal', v_fila.numero; end if;
    update ingresos_puerta
       set estado = 'ingresado', remito_id = v_remito, factura_id = null, numero_factura = null,
           cruce = case when v_numero is not null and clave_comprobante(v_fila.numero_remito) = clave_comprobante(v_numero) then 'numero' else 'persona' end,
           confirmado_por = v_usuario, confirmado_en = now(), revisado_por = null, revisado_en = null, revisado_nota = null
     where id = v_fila.id;
    insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
    values (v_usuario, 'recepcion_cerrada_con_remito', 'ingresos_puerta', v_fila.id::text, jsonb_build_object('estado', v_fila.estado),
            jsonb_build_object('remito_id', v_remito, 'remito', v_numero));
    v_cerradas := v_cerradas + 1;
  end loop;
  if v_cerradas <> coalesce(array_length(v_ids, 1), 0) then raise exception 'Alguna de las recepciones no existe'; end if;

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (v_usuario, 'sumar_por_remito', 'remitos', v_remito::text,
          jsonb_build_object('oc_id', v_entrada->'oc_id', 'remito', v_numero, 'proveedor_id', v_prov, 'sucursal_id', v_suc,
                             'total', v_entrada->'total', 'cambia_precios', v_precios is not null, 'pago', v_pago,
                             'recepciones', to_jsonb(v_ids), 'con_foto', nullif(trim(coalesce(p_datos->>'archivo_url', '')), '') is not null));

  return v_entrada || jsonb_build_object('pago', v_pago, 'recepciones_cerradas', v_cerradas);
end $$;

-- ---------- 4. Pagar después lo que quedó a pagar ----------
create or replace function pagar_remito(p_remito uuid, p_pago jsonb, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v remitos%rowtype;
begin
  select * into v from remitos where id = p_remito for update;
  if not found then raise exception 'Ese remito no existe'; end if;
  if v.estado = 'anulado' then raise exception 'Ese remito está anulado'; end if;
  if v.pago_forma is distinct from 'a_pagar' then raise exception 'Ese remito ya no está a pagar'; end if;
  if v.factura_id is not null then raise exception 'Ese remito ya tiene su factura: pagala desde Órdenes de pago'; end if;
  if coalesce(p_pago->>'forma', '') = 'a_pagar' then raise exception 'Elegí cómo se pagó'; end if;
  return _registrar_pago_remito(p_remito, p_pago, p_usuario);
end $$;

-- ---------- 5. Nadie de afuera ----------
revoke all on function _registrar_pago_remito(uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function sumar_por_remito(jsonb) from public, anon, authenticated;
revoke all on function pagar_remito(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function _registrar_pago_remito(uuid, jsonb, uuid) to service_role;
grant execute on function sumar_por_remito(jsonb) to service_role;
grant execute on function pagar_remito(uuid, jsonb, uuid) to service_role;

notify pgrst, 'reload schema';
