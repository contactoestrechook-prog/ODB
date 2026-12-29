-- UN PEDIDO QUE CAMBIA NO SE DUPLICA (29/12/2026). ODB, por Leandro: «se me están duplicando los
-- pedidos: el cliente agrega algo o cambia algo y me aparece dos veces».
--   · Ayelen: confirmó DOM-EADFE5563C6C a las 22:45, a las 00:54 sumó una Savora → DOM-2AE0CF7726F8,
--     con 22 de los 23 productos iguales (el bot solo miraba los pedidos «de hoy»).
--   · Aldana: confirmó la picada (PICKUP-78B304AB720C), la caja contestó el precio de las bebidas y el
--     resumen con todo junto creó PICKUP-0A6D0C773D16 (lo que contesta la caja se salteaba el control).
-- confirmar_cotizacion_bot es la única puerta por la que entra un pedido de una charla (el sí del
-- cliente, el comprobante y «Cargar el pedido» de la caja): si el cliente ya tiene uno abierto de esa
-- charla y el resumen confirmado trae por lo menos la mitad de sus productos, se cambia ESE.
-- otro_pedido: el cliente pidió uno nuevo y aparte («otra picada para el sábado»): nunca se une.
-- ORDEN: primero la columna, después la API que la escribe, y al final las funciones.
alter table public.bot_cotizaciones add column if not exists otro_pedido boolean not null default false;

create or replace function public.unir_al_pedido_abierto(q bot_cotizaciones, p_nota_pago text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  p pedidos%rowtype; r jsonb; v_renglones jsonb; v_campos jsonb := '{}'::jsonb;
  v_tiene int; v_comun int; v_notas text; v_parte text; v_texto text;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if coalesce(q.otro_pedido, false) then return null; end if;
  -- el último pedido abierto de ESTA charla: sin pagar, sin entregar, y que todavía se arma
  select pe.* into p
    from bot_cotizaciones c join pedidos pe on pe.id = c.pedido_id
   where c.telefono = q.telefono and c.linea = q.linea and c.id <> q.id
     and pe.estado in ('recibido', 'en_preparacion')
     and pe.pagado_en is null and pe.venta_id is null and pe.retirado_en is null
     and pe.sucursal_id = q.sucursal_id
     and (pe.creado_en > now() - interval '72 hours' or pe.entrega_fecha >= v_hoy)
     and (pe.entrega_fecha is null or pe.entrega_fecha >= v_hoy)
   order by pe.creado_en desc limit 1;
  if not found then return null; end if;
  -- para otro día es otro pedido
  if p.entrega_fecha is not null and q.entrega_fecha is not null and p.entrega_fecha <> q.entrega_fecha then return null; end if;

  select count(*), count(x.id) into v_tiene, v_comun
    from pedidos_items i
    left join (select distinct (e->>'producto_id')::uuid id from jsonb_array_elements(q.items) e) x on x.id = i.producto_id
   where i.pedido_id = p.id;
  if v_comun = 0 or v_comun * 2 < v_tiene then return null; end if;

  select jsonb_agg(jsonb_build_object('producto_id', producto_id, 'antes', coalesce(a.cantidad, 0), 'cantidad', coalesce(b.cantidad, 0)))
    into v_renglones
    from (select producto_id, cantidad from pedidos_items where pedido_id = p.id) a
    full join (select (e->>'producto_id')::uuid producto_id, sum((e->>'cantidad')::numeric) cantidad
                 from jsonb_array_elements(q.items) e group by 1) b using (producto_id)
   where a.cantidad is distinct from b.cantidad;
  -- exactamente lo mismo no es un cambio: puede querer dos iguales
  if v_renglones is null then return null; end if;

  if q.tipo in ('pickup', 'domicilio') and q.tipo <> p.canal::text then v_campos := v_campos || jsonb_build_object('canal', q.tipo); end if;
  if q.tipo = 'domicilio' and nullif(trim(q.direccion), '') is not null then v_campos := v_campos || jsonb_build_object('destino_direccion', q.direccion); end if;
  if q.entrega_fecha is not null then v_campos := v_campos || jsonb_build_object('entrega_fecha', q.entrega_fecha); end if;
  if q.entrega_franja is not null then v_campos := v_campos || jsonb_build_object('entrega_franja', q.entrega_franja); end if;
  -- las notas: se suma lo que no estaba
  v_notas := coalesce(p.notas, '');
  foreach v_parte in array regexp_split_to_array(coalesce(q.notas, ''), '\s+·\s+') loop
    if trim(v_parte) <> '' and position(lower(trim(trailing '.' from trim(v_parte))) in lower(v_notas)) = 0 then
      v_notas := concat_ws(' · ', nullif(v_notas, ''), trim(v_parte));
    end if;
  end loop;
  -- la nota del pago va primero, como en un pedido nuevo
  if p_nota_pago is not null then v_notas := concat_ws(' · ', p_nota_pago, nullif(v_notas, '')); end if;
  if v_notas <> coalesce(p.notas, '') then v_campos := v_campos || jsonb_build_object('notas', v_notas); end if;

  r := editar_pedido(p.id, v_renglones, v_campos, null);
  -- queda con los precios y el total del resumen que el cliente aceptó
  update pedidos_items i set precio_unitario = (e->>'precioUnitario')::numeric
    from jsonb_array_elements(q.items) e
   where i.pedido_id = p.id and i.producto_id = (e->>'producto_id')::uuid
     and i.precio_unitario is distinct from (e->>'precioUnitario')::numeric;
  update pedidos set total = q.total where id = p.id and total is distinct from q.total;

  -- quien lo está armando se entera en su pantalla
  if p.asignado_a is not null then
    select string_agg(case when (x->>'despues')::numeric = 0 then 'sacá ' || (x->>'nombre')
                           when (x->>'antes')::numeric = 0 then 'sumá ' || replace(trim_scale((x->>'despues')::numeric)::text, '.', ',') || ' × ' || (x->>'nombre')
                           else (x->>'nombre') || ': ahora ' || replace(trim_scale((x->>'despues')::numeric)::text, '.', ',') end, ' · ')
      into v_texto from jsonb_array_elements(r->'productos') x;
    insert into pedidos_mensajes(pedido_id, de, lado, texto) values (p.id, null, 'caja', left('El cliente cambió el pedido: ' || v_texto, 500));
  end if;
  return p.id;
exception when others then
  -- nunca se pierde un pedido: si no se puede unir, entra aparte como siempre
  raise warning 'unir_al_pedido_abierto (cotización %): %', q.id, sqlerrm;
  return null;
end;
$function$;
revoke all on function public.unir_al_pedido_abierto(bot_cotizaciones, text) from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.confirmar_cotizacion_bot(uuid,text,text,text,text,numeric)'::regprocedure); n text;
begin
  if position('unir_al_pedido_abierto' in d) > 0 then return; end if;
  n := replace(d, ' insert into pedidos(canal,sucursal_id,cliente_id',
' -- 29/12/2026: si es un cambio del pedido que ya tiene abierto, se cambia ese; no entra otro
 pedido := unir_al_pedido_abierto(q, v_nota_pago);
 if pedido is null then
 insert into pedidos(canal,sucursal_id,cliente_id');
  n := replace(n, E' end loop;\n update bot_cotizaciones set pedido_id=pedido,', E' end loop;\n end if;\n update bot_cotizaciones set pedido_id=pedido,');
  if position('if pedido is null then' in n) = 0 or position(E' end if;\n update bot_cotizaciones set pedido_id=pedido,' in n) = 0 then
    raise exception 'confirmar_cotizacion_bot cambió: revisar a mano';
  end if;
  execute n;
end $$;
notify pgrst, 'reload schema';
