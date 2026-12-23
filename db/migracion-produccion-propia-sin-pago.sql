-- PRODUCCIÓN PROPIA SIN COSTO NI PAGO (Leandro, 23/12/2026: «cuando hay un producto de produccion
-- propia tienen que poder avanzar sin poner costo y sin marcar quién pagó»).
-- «Sumar mercadería por remito» exigía las dos cosas: las cargas de «Produccion Propia ODB»
-- (OC #365, #407 a #410) tuvieron que inventar un pago, y tres quedaron «a pagar» sin deberse.
--
-- Agrega la forma «produccion_propia» (sin monto, sin caja, no queda a pagar). La base la acepta
-- sólo si el proveedor es «Produccion Propia ODB» o si TODOS los productos están marcados
-- productos.produccion_propia. El resto de sumar_por_remito() es igual a
-- migracion-sumar-por-remito.sql. No cambia ni borra ningún dato.
-- Necesita migracion-sumar-por-remito.sql y migracion-produccion-propia.sql.

set local lock_timeout = '5s';

alter table remitos drop constraint if exists remitos_pago_forma_check;
alter table remitos add constraint remitos_pago_forma_check
  check (pago_forma is null or pago_forma in ('a_pagar', 'caja', 'caja_dueno', 'otro', 'produccion_propia'));
alter table remitos drop constraint if exists remitos_pago_monto_check;
alter table remitos add constraint remitos_pago_monto_check
  check (pago_forma is null or pago_forma = 'produccion_propia' or pago_monto > 0);

create or replace function _es_produccion_propia(p_proveedor uuid, p_items jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from proveedores where id = p_proveedor
                  and translate(lower(razon_social), 'ó', 'o') ~ 'produccion\s+propia')
      or (jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0
          and not exists (
            select 1 from jsonb_array_elements(p_items) i
              left join productos p on p.id = (i->>'producto_id')::uuid
             where p.produccion_propia is not true));
$$;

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
  --    Lo que se hace en ODB no se le paga a nadie: no toca cajas ni queda a pagar.
  if p_datos->'pago'->>'forma' = 'produccion_propia' then
    if not _es_produccion_propia(v_prov, p_datos->'items') then raise exception 'Elegí cómo se pagó'; end if;
    update remitos
       set pago_forma = 'produccion_propia', pago_monto = null, pago_registrado_por = v_usuario, pago_registrado_en = now()
     where id = v_remito;
    v_pago := jsonb_build_object('forma', 'produccion_propia', 'monto', 0);
  else
    v_pago := _registrar_pago_remito(v_remito, p_datos->'pago', v_usuario);
  end if;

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

revoke all on function _es_produccion_propia(uuid, jsonb) from public, anon, authenticated;
revoke all on function sumar_por_remito(jsonb) from public, anon, authenticated;
grant execute on function _es_produccion_propia(uuid, jsonb) to service_role;
grant execute on function sumar_por_remito(jsonb) to service_role;

notify pgrst, 'reload schema';
