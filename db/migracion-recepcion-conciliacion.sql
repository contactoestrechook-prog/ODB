-- RECIBIR MERCADERÍA Y CONCILIARLA (Leandro, 1/12/2026):
--   «que ingresen por foto o tienen que escanear uno por uno y poner las cantidades»
--   «odb tienen que poder cargar productos de forma manual» (también al recibir)
--   «la mercaderia se suma al stock en odb recien cuando administracion carga la factura
--    no cuando deposito recibe»
--   «ese ingreso de puerta no suma stock solo recibime mercaderia prebodega, pasa a bodega
--    cuando administracion aprueba factura» (y NO a que valga un remito con precios)
--   «no se puede volver para atras»
--   «igual prepara bien la conciliacion»
--
-- Todo lo que se recibe (Recepción y Puerta de depósito) queda en ingresos_puerta y NUNCA
-- suma stock. La única función que lo toca es anular_ingreso_sin_precio (punto 7), que sólo
-- SACA lo que la pantalla vieja había sumado. El stock lo suma la carga de la factura en Compras,
-- una sola vez: ahí la mercadería pasa de prebodega (espera_factura) a bodega (ingresado). Acá se anota qué comprobante fue y se compara producto por producto.
--
-- El caso que la motivó: el 1/12/2026 el remito 16370 de Luvik se cargó a las 11:03 con un
-- producto (el botón rojo parecía «agregar» y cerraba todo) y a las 11:07 entero: 20 algodones
-- sumaron dos veces al stock.
--
-- Agrega columnas, una tabla y funciones. No cambia ni borra ningún dato.

-- si la base está ocupada se cancela, en vez de dejar al equipo esperando
set local lock_timeout = '5s';

-- ---------- 1. La recepción ----------
alter table ingresos_puerta
  -- una por cada carga: si el envío se repite (doble toque, mala señal) no se crea otra
  add column if not exists clave uuid,
  add column if not exists forma text,
  -- la foto con la que se recibió: administración la usa para cargar la factura, sin leerla otra vez
  add column if not exists lectura_id uuid references lecturas_comprobante(id) on delete set null,
  -- el mismo número, pero una persona confirmó que es otra parte de la entrega
  add column if not exists otra_entrega boolean not null default false,
  -- la factura que la pasó a bodega. remito_id (ya existía): con qué entrada sumó esa factura
  add column if not exists factura_id uuid references facturas_proveedor(id) on delete set null,
  -- qué prueba hubo para cruzarlos: el mismo número, la misma foto o lo dijo una persona
  add column if not exists cruce text,
  add column if not exists revisado_por uuid references usuarios(id),
  add column if not exists revisado_en timestamptz,
  add column if not exists revisado_nota text,
  add column if not exists modificado_por uuid references usuarios(id),
  add column if not exists modificado_en timestamptz;

create unique index if not exists ingresos_puerta_clave on ingresos_puerta (clave) where clave is not null;
create index if not exists ingresos_puerta_proveedor on ingresos_puerta (proveedor_id, creado_en desc);
create index if not exists ingresos_puerta_factura on ingresos_puerta (factura_id) where factura_id is not null;

alter table ingresos_puerta drop constraint if exists ingresos_puerta_estado_check;
alter table ingresos_puerta add constraint ingresos_puerta_estado_check
  check (estado in ('espera_factura', 'ingresado', 'rechazado', 'anulado'));
alter table ingresos_puerta drop constraint if exists ingresos_puerta_forma_check;
alter table ingresos_puerta add constraint ingresos_puerta_forma_check
  check (forma is null or forma in ('foto', 'escaneo', 'mano'));
alter table ingresos_puerta drop constraint if exists ingresos_puerta_cruce_check;
alter table ingresos_puerta add constraint ingresos_puerta_cruce_check
  check (cruce is null or cruce in ('numero', 'foto', 'persona'));

-- lo que decía el papel al lado de lo que se contó; 0 = figuraba en el papel y no llegó
alter table ingresos_puerta_items add column if not exists cantidad_papel numeric;
alter table ingresos_puerta_items drop constraint if exists ingresos_puerta_items_cantidad_check;
alter table ingresos_puerta_items add constraint ingresos_puerta_items_cantidad_check check (cantidad >= 0);

-- Lo que llegó y el sistema no reconoció: queda contado y lo resuelve una persona
create table if not exists ingresos_puerta_sin_producto (
  id uuid primary key default gen_random_uuid(),
  ingreso_id uuid not null references ingresos_puerta(id) on delete cascade,
  descripcion text not null,
  codigo text,
  cantidad numeric not null check (cantidad >= 0),
  cantidad_papel numeric,
  -- en qué se contó, y si la descripción es la del papel o la escribió quien recibió
  unidad text not null default 'u.' check (unidad in ('u.', 'kg')),
  del_papel boolean not null default false,
  -- resuelto: pasó a ser este producto, o se descartó con un motivo
  producto_id uuid references productos(id),
  descartado text,
  resuelto_por uuid references usuarios(id),
  resuelto_en timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists ingresos_puerta_sin_producto_ingreso on ingresos_puerta_sin_producto (ingreso_id);
alter table ingresos_puerta_sin_producto enable row level security;
revoke all on ingresos_puerta_sin_producto from anon, authenticated;

-- ---------- 2. El mismo número aunque esté escrito distinto ----------
-- La misma regla que compras/numero-comprobante.ts: punto de venta y número, sin ceros
-- adelante. Un número suelto («16370») sólo es igual a otro escrito igual.
create or replace function clave_comprobante(p_numero text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_grupos text[];
  v_n int;
  v_ultimo text;
begin
  select coalesce(array_agg(m[1] order by ord), '{}') into v_grupos
    from regexp_matches(coalesce(p_numero, ''), '[0-9]+', 'g') with ordinality as t(m, ord);
  v_n := coalesce(array_length(v_grupos, 1), 0);
  if v_n >= 2 then
    return (v_grupos[v_n - 1]::numeric)::text || '-' || (v_grupos[v_n]::numeric)::text;
  end if;
  if v_n = 1 and length(v_grupos[1]) > 8 then
    v_ultimo := v_grupos[1];
    return (left(v_ultimo, length(v_ultimo) - 8)::numeric)::text || '-' || (right(v_ultimo, 8)::numeric)::text;
  end if;
  -- un número suelto, o sin números: tal cual, sin espacios ni mayúsculas
  return nullif('=' || upper(regexp_replace(coalesce(p_numero, ''), '\s', '', 'g')), '=');
end $$;

-- ---------- 3. Guardar una recepción (nueva, o seguir cargando una abierta) ----------
-- Todo o nada. Devuelve {id, numero} o, sin guardar nada, {repetida: {…}} si ese
-- proveedor ya tiene ese número cargado. p_datos.otra_entrega = true lo permite.
create or replace function guardar_recepcion(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p_datos->>'id', '')::uuid;
  v_clave uuid := nullif(p_datos->>'clave', '')::uuid;
  v_prov uuid := nullif(p_datos->>'proveedor_id', '')::uuid;
  v_suc uuid := nullif(p_datos->>'sucursal_id', '')::uuid;
  v_numero text := nullif(trim(p_datos->>'numero'), '');
  v_usuario uuid := nullif(p_datos->>'usuario_id', '')::uuid;
  v_otra boolean := coalesce((p_datos->>'otra_entrega')::boolean, false);
  v_previa ingresos_puerta%rowtype;
  v_fila ingresos_puerta%rowtype;
  v_antes jsonb;
begin
  if v_usuario is null then raise exception 'No sé quién sos: volvé a entrar al sistema'; end if;
  if v_prov is null then raise exception 'Elegí el proveedor'; end if;
  if v_suc is null then raise exception 'Elegí la sucursal'; end if;
  if v_numero is null then raise exception 'Falta el número del remito o de la factura'; end if;
  if coalesce(jsonb_array_length(p_datos->'items'), 0) + coalesce(jsonb_array_length(p_datos->'sin_producto'), 0) = 0 then
    raise exception 'No cargaste ningún producto';
  end if;

  -- de a uno por proveedor: dos personas cargando el mismo remito a la vez no crean dos
  perform pg_advisory_xact_lock(hashtextextended('recepcion:' || v_prov::text, 0));

  -- el mismo envío, otra vez: se devuelve la que ya está
  if v_id is null and v_clave is not null then
    select * into v_previa from ingresos_puerta where clave = v_clave;
    if found then return jsonb_build_object('id', v_previa.id, 'numero', v_previa.numero, 'ya_estaba', true); end if;
  end if;

  if v_id is not null then
    select * into v_fila from ingresos_puerta where id = v_id for update;
    if not found then raise exception 'Esa recepción no existe'; end if;
    if v_fila.estado <> 'espera_factura' then
      raise exception 'Esa recepción ya está cerrada con su comprobante: primero hay que deshacer el cruce en Conciliaciones';
    end if;
    -- se guarda lo que había, para poder verlo después
    select jsonb_build_object('proveedor_id', v_fila.proveedor_id, 'sucursal_id', v_fila.sucursal_id, 'numero', v_fila.numero_remito,
             'items', coalesce((select jsonb_agg(jsonb_build_object('producto_id', i.producto_id, 'cantidad', i.cantidad)) from ingresos_puerta_items i where i.ingreso_id = v_id), '[]'::jsonb),
             'sin_producto', coalesce((select jsonb_agg(jsonb_build_object('descripcion', s.descripcion, 'cantidad', s.cantidad, 'unidad', s.unidad)) from ingresos_puerta_sin_producto s where s.ingreso_id = v_id and s.resuelto_en is null), '[]'::jsonb))
      into v_antes;
  end if;

  select * into v_previa from ingresos_puerta
   where proveedor_id = v_prov and estado in ('espera_factura', 'ingresado')
     and id is distinct from v_id
     and clave_comprobante(numero_remito) = clave_comprobante(v_numero)
   order by (estado = 'espera_factura') desc, creado_en desc limit 1;
  if found and not v_otra and not coalesce(v_fila.otra_entrega, false) then
    return jsonb_build_object('repetida', jsonb_build_object(
      'id', v_previa.id, 'numero', v_previa.numero, 'estado', v_previa.estado, 'creado_en', v_previa.creado_en,
      'creado_por', v_previa.creado_por, 'sucursal_id', v_previa.sucursal_id,
      'productos', (select count(*) from ingresos_puerta_items i where i.ingreso_id = v_previa.id)
                 + (select count(*) from ingresos_puerta_sin_producto s where s.ingreso_id = v_previa.id and s.resuelto_en is null)));
  end if;

  if v_id is null then
    insert into ingresos_puerta (clave, proveedor_id, sucursal_id, numero_remito, notas, forma, lectura_id, otra_entrega, creado_por)
    values (v_clave, v_prov, v_suc, v_numero, nullif(trim(p_datos->>'notas'), ''), nullif(p_datos->>'forma', ''),
            nullif(p_datos->>'lectura_id', '')::uuid, v_otra, v_usuario)
    returning * into v_fila;
  else
    update ingresos_puerta
       set proveedor_id = v_prov, sucursal_id = v_suc, numero_remito = v_numero, notas = nullif(trim(p_datos->>'notas'), ''),
           lectura_id = coalesce(nullif(p_datos->>'lectura_id', '')::uuid, lectura_id),
           otra_entrega = otra_entrega or v_otra,
           modificado_por = v_usuario, modificado_en = now()
     where id = v_id
     returning * into v_fila;
    delete from ingresos_puerta_items where ingreso_id = v_id;
    -- lo ya resuelto por administración no se toca
    delete from ingresos_puerta_sin_producto where ingreso_id = v_id and resuelto_en is null;
  end if;

  -- el mismo producto en dos renglones va junto
  insert into ingresos_puerta_items (ingreso_id, producto_id, cantidad, cantidad_papel, vencimiento)
  select v_fila.id, (i->>'producto_id')::uuid, sum((i->>'cantidad')::numeric),
         sum(nullif(i->>'cantidad_papel', '')::numeric), min(nullif(i->>'vencimiento', '')::date)
    from jsonb_array_elements(coalesce(p_datos->'items', '[]'::jsonb)) i
   group by (i->>'producto_id')::uuid;

  insert into ingresos_puerta_sin_producto (ingreso_id, descripcion, codigo, cantidad, cantidad_papel, unidad, del_papel)
  select v_fila.id, left(coalesce(nullif(trim(s->>'descripcion'), ''), 'Producto sin nombre'), 200), nullif(trim(s->>'codigo'), ''),
         (s->>'cantidad')::numeric, nullif(s->>'cantidad_papel', '')::numeric,
         coalesce(nullif(s->>'unidad', ''), 'u.'), coalesce((s->>'del_papel')::boolean, false)
    from jsonb_array_elements(coalesce(p_datos->'sin_producto', '[]'::jsonb)) s;

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (v_usuario, case when v_id is null then 'recepcion_nueva' else 'recepcion_corregida' end, 'ingresos_puerta', v_fila.id::text, v_antes,
          jsonb_build_object('numero', v_numero, 'items', coalesce(p_datos->'items', '[]'::jsonb), 'sin_producto', coalesce(p_datos->'sin_producto', '[]'::jsonb)));

  return jsonb_build_object('id', v_fila.id, 'numero', v_fila.numero);
end $$;

-- ---------- 4. De prebodega a bodega, con la factura que sumó al stock ----------
-- NO mueve stock: ya lo sumó la carga de la factura. Un remito solo no alcanza. Se niega si la
-- factura es de otro proveedor o de otra sucursal, o si con ella no entró mercadería: cerrar ahí
-- dejaría lo recibido sin sumar nunca.
create or replace function cerrar_recepciones(p_ids uuid[], p_factura uuid, p_cruce text, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_factura facturas_proveedor%rowtype;
  v_remito remitos%rowtype;
  v_prov uuid;
  v_suc uuid;
  v_numero text;
  v_fila ingresos_puerta%rowtype;
  v_cerradas int := 0;
begin
  if p_cruce not in ('numero', 'foto', 'persona') then raise exception 'Falta decir cómo se cruzaron'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Elegí al menos una recepción'; end if;

  if p_factura is null then raise exception 'Para pasar a bodega hace falta la factura'; end if;
  select * into v_factura from facturas_proveedor where id = p_factura for share;
  if not found or v_factura.tipo <> 'factura' then raise exception 'Esa factura no existe'; end if;
  if v_factura.estado = 'anulada' then raise exception 'Esa factura está anulada'; end if;
  -- con qué entró la mercadería: con la factura, o antes con un remito ya cruzado con ella
  if v_factura.remito_id is not null then
    select * into v_remito from remitos where id = v_factura.remito_id;
  else
    select * into v_remito from remitos where factura_id = p_factura order by creado_en limit 1;
  end if;
  if v_remito.id is null then
    raise exception 'Con la factura % no entró mercadería al stock: primero hay que cargarla con sus productos en Compras', v_factura.numero;
  end if;
  v_prov := v_factura.proveedor_id;
  v_numero := v_factura.numero;
  v_suc := v_remito.sucursal_id;

  for v_fila in select * from ingresos_puerta where id = any (p_ids) order by id for update loop
    if v_fila.estado <> 'espera_factura' then raise exception 'La recepción #% ya no espera su comprobante', v_fila.numero; end if;
    if v_fila.proveedor_id <> v_prov then raise exception 'La recepción #% es de otro proveedor', v_fila.numero; end if;
    if v_suc is not null and v_fila.sucursal_id <> v_suc then raise exception 'La recepción #% es de otra sucursal', v_fila.numero; end if;
    update ingresos_puerta
       set estado = 'ingresado', factura_id = p_factura, remito_id = v_remito.id, numero_factura = v_numero, cruce = p_cruce,
           confirmado_por = p_usuario, confirmado_en = now(), revisado_por = null, revisado_en = null, revisado_nota = null
     where id = v_fila.id;
    insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
    values (p_usuario, 'recepcion_cerrada', 'ingresos_puerta', v_fila.id::text, jsonb_build_object('estado', v_fila.estado),
            jsonb_build_object('factura_id', p_factura, 'remito_id', v_remito.id, 'comprobante', v_numero, 'cruce', p_cruce));
    v_cerradas := v_cerradas + 1;
  end loop;
  if v_cerradas <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'Alguna de las recepciones no existe'; end if;
  return jsonb_build_object('cerradas', v_cerradas, 'comprobante', v_numero);
end $$;

-- ---------- 5. Volver para atrás ----------
-- Deshace un cruce: la recepción vuelve a esperar su comprobante. No mueve stock, porque
-- cerrarla tampoco lo movió.
create or replace function deshacer_cruce_recepcion(p_id uuid, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_fila ingresos_puerta%rowtype;
begin
  select * into v_fila from ingresos_puerta where id = p_id for update;
  if not found then raise exception 'Esa recepción no existe'; end if;
  if v_fila.estado <> 'ingresado' or v_fila.cruce is null then raise exception 'Esa recepción no tiene un cruce para deshacer'; end if;
  update ingresos_puerta
     set estado = 'espera_factura', factura_id = null, remito_id = null, numero_factura = null, cruce = null,
         confirmado_por = null, confirmado_en = null, revisado_por = null, revisado_en = null, revisado_nota = null
   where id = p_id;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'recepcion_cruce_deshecho', 'ingresos_puerta', p_id::text,
          jsonb_build_object('factura_id', v_fila.factura_id, 'remito_id', v_fila.remito_id, 'comprobante', v_fila.numero_factura, 'cruce', v_fila.cruce),
          jsonb_build_object('estado', 'espera_factura'));
  return jsonb_build_object('ok', true);
end $$;

-- Si se anula la factura, sus recepciones vuelven a esperar (el stock lo devuelve la anulación)
create or replace function liberar_recepciones_de_factura() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'anulada' and old.estado is distinct from 'anulada' then
    update ingresos_puerta
       set estado = 'espera_factura', factura_id = null, remito_id = null, numero_factura = null, cruce = null,
           confirmado_por = null, confirmado_en = null, revisado_por = null, revisado_en = null, revisado_nota = null
     where factura_id = new.id and estado = 'ingresado';
  end if;
  return new;
end $$;
drop trigger if exists liberar_recepciones on facturas_proveedor;
create trigger liberar_recepciones after update of estado on facturas_proveedor
  for each row execute function liberar_recepciones_de_factura();

-- ---------- 6. Lo que no se reconoció ----------
-- Una persona dice qué producto es (pasa a contar en la recepción) o lo descarta con un motivo.
-- Dos hormas no son dos kilos: si se contó en una unidad y el producto se lleva en la otra, la
-- cantidad la tiene que poner una persona (p_cantidad). Si la unidad es la misma, vale lo contado.
create or replace function resolver_sin_producto(p_id uuid, p_producto uuid, p_descartar text, p_usuario uuid, p_cantidad numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fila ingresos_puerta_sin_producto%rowtype;
  v_nombre text;
  v_por_kilo boolean;
  v_otra_unidad boolean := false;
  v_cantidad numeric;
begin
  select * into v_fila from ingresos_puerta_sin_producto where id = p_id for update;
  if not found then raise exception 'Ese renglón no existe'; end if;
  if v_fila.resuelto_en is not null then raise exception 'Ese renglón ya lo resolvió otra persona'; end if;
  if p_producto is null and coalesce(trim(p_descartar), '') = '' then raise exception 'Elegí qué producto es, o contá por qué se descarta'; end if;
  v_cantidad := v_fila.cantidad;
  if p_producto is not null then
    select nombre, coalesce(vendido_por_peso, false) into v_nombre, v_por_kilo from productos where id = p_producto;
    if not found then raise exception 'Ese producto no existe'; end if;
    v_otra_unidad := (v_fila.unidad = 'kg') <> v_por_kilo and v_fila.cantidad > 0;
    if v_otra_unidad then
      if p_cantidad is null then
        raise exception 'Se contó en % y «%» se lleva por %: poné cuánto llegó',
          case when v_por_kilo then 'unidades' else 'kilos' end, v_nombre, case when v_por_kilo then 'kilo' else 'unidad' end;
      end if;
      if p_cantidad < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
      v_cantidad := p_cantidad;
    end if;
  end if;
  update ingresos_puerta_sin_producto
     set producto_id = p_producto, descartado = case when p_producto is null then left(trim(p_descartar), 300) end,
         resuelto_por = p_usuario, resuelto_en = now()
   where id = p_id;
  if p_producto is not null then
    insert into ingresos_puerta_items (ingreso_id, producto_id, cantidad, cantidad_papel)
    -- lo que decía el papel estaba en la otra unidad: no se puede comparar
    values (v_fila.ingreso_id, p_producto, v_cantidad, case when v_otra_unidad then null else v_fila.cantidad_papel end)
    on conflict (ingreso_id, producto_id) do update
      set cantidad = ingresos_puerta_items.cantidad + excluded.cantidad,
          cantidad_papel = case when ingresos_puerta_items.cantidad_papel is null and excluded.cantidad_papel is null then null
                                else coalesce(ingresos_puerta_items.cantidad_papel, 0) + coalesce(excluded.cantidad_papel, 0) end;
  end if;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'recepcion_producto_resuelto', 'ingresos_puerta', v_fila.ingreso_id::text,
          jsonb_build_object('descripcion', v_fila.descripcion, 'codigo', v_fila.codigo, 'cantidad', v_fila.cantidad, 'unidad', v_fila.unidad),
          jsonb_build_object('producto_id', p_producto, 'descartado', p_descartar, 'cantidad', case when p_producto is not null then v_cantidad end));
  return jsonb_build_object('ok', true, 'ingreso_id', v_fila.ingreso_id);
end $$;

-- ---------- 7. Deshacer un ingreso de la pantalla vieja ----------
-- ÚNICA función de este archivo que toca el stock, y sólo para SACAR lo que la pantalla
-- anterior había sumado al recibir. Vale si entró sin precio, sin factura y sin que otra
-- factura le haya puesto el precio después: si no, se corrige desde Compras.
create or replace function anular_ingreso_sin_precio(p_remito uuid, p_motivo text, p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_remito remitos%rowtype;
  v_oc ordenes_compra%rowtype;
  v_mov record;
  v_restado numeric;
  v_sacado jsonb := '[]'::jsonb;
  v_falto jsonb := '[]'::jsonb;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Contá por qué se deshace'; end if;
  select * into v_remito from remitos where id = p_remito for update;
  if not found then raise exception 'Ese remito no existe'; end if;
  if v_remito.estado not in ('pendiente_conciliar', 'sin_factura') or v_remito.factura_id is not null then
    raise exception 'Ese ingreso ya no espera factura: no se puede deshacer desde acá';
  end if;
  select * into v_oc from ordenes_compra where id = v_remito.oc_id for update;
  if not found or v_oc.origen <> 'directa' or v_oc.estado <> 'recibida' then raise exception 'Ese ingreso no es de Recepción: corregilo desde Compras'; end if;
  if exists (select 1 from ordenes_compra_items where oc_id = v_oc.id and coalesce(costo_unitario, 0) > 0) then
    raise exception 'Ese ingreso entró con precios: corregilo desde Compras';
  end if;
  if exists (select 1 from facturas_proveedor where (oc_id = v_oc.id or remito_id = p_remito) and estado <> 'anulada')
     or exists (select 1 from valorizaciones_precio_cero where oc_id = v_oc.id) then
    raise exception 'Una factura ya le puso precio a ese ingreso: corregilo desde la factura';
  end if;

  for v_mov in
    select ms.producto_id, ms.sucursal_id, round(sum(ms.cantidad), 3) neto, max(pr.nombre) nombre
      from movimientos_stock ms join productos pr on pr.id = ms.producto_id
     where ms.referencia_id = v_oc.id::text
     group by ms.producto_id, ms.sucursal_id
    having round(sum(ms.cantidad), 3) > 0
     order by ms.producto_id, ms.sucursal_id
  loop
    v_restado := _restar_stock_hasta_cero(v_mov.producto_id, v_mov.sucursal_id, v_mov.neto,
      'Se deshizo el ingreso del remito ' || coalesce(v_remito.numero, 's/n') || ': ' || trim(p_motivo),
      'ingreso_deshecho', v_oc.id::text, p_usuario);
    if v_restado > 0 then v_sacado := v_sacado || jsonb_build_object('producto', v_mov.nombre, 'cantidad', v_restado); end if;
    if v_restado < v_mov.neto then
      v_falto := v_falto || jsonb_build_object('producto', v_mov.nombre, 'falta', round(v_mov.neto - v_restado, 3));
    end if;
  end loop;

  update ordenes_compra set estado = 'cancelada' where id = v_oc.id;
  update remitos set estado = 'anulado' where id = p_remito;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'ingreso_deshecho', 'remitos', p_remito::text,
          jsonb_build_object('remito', v_remito.numero, 'estado', v_remito.estado, 'oc', v_oc.numero),
          jsonb_build_object('motivo', trim(p_motivo), 'sacado', v_sacado, 'no_se_pudo_sacar', v_falto));
  return jsonb_build_object('sacado', v_sacado, 'falto', v_falto, 'oc', v_oc.numero);
end $$;

-- ---------- 8. Una entrega con dos facturas ----------
-- Lo que no figura en la primera factura pasa a otra recepción, que espera la segunda. No
-- cambia ninguna cantidad ni el stock. El número nuevo no tiene punto de venta, así la primera
-- factura no se la lleva por «el mismo número».
create or replace function separar_recepcion(p_id uuid, p_productos uuid[], p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fila ingresos_puerta%rowtype;
  v_nueva ingresos_puerta%rowtype;
  v_pasan int;
begin
  select * into v_fila from ingresos_puerta where id = p_id for update;
  if not found then raise exception 'Esa recepción no existe'; end if;
  if v_fila.estado <> 'espera_factura' then raise exception 'Esa recepción ya está cerrada con su comprobante: primero hay que deshacer el cruce'; end if;
  select count(*) into v_pasan from ingresos_puerta_items where ingreso_id = p_id and producto_id = any (p_productos);
  if v_pasan = 0 then raise exception 'Elegí qué productos son de la otra factura'; end if;
  if v_pasan = (select count(*) from ingresos_puerta_items where ingreso_id = p_id) then
    raise exception 'Son todos los productos: esta recepción entera es de la otra factura';
  end if;
  insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito, notas, forma, otra_entrega, creado_por, creado_en, modificado_por, modificado_en)
  values (v_fila.proveedor_id, v_fila.sucursal_id, 'Resto de la recepción ' || v_fila.numero, v_fila.notas, v_fila.forma, true,
          v_fila.creado_por, v_fila.creado_en, p_usuario, now())
  returning * into v_nueva;
  update ingresos_puerta_items set ingreso_id = v_nueva.id where ingreso_id = p_id and producto_id = any (p_productos);
  update ingresos_puerta set modificado_por = p_usuario, modificado_en = now() where id = p_id;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (p_usuario, 'recepcion_separada', 'ingresos_puerta', p_id::text,
          jsonb_build_object('nueva', v_nueva.id, 'numero', v_nueva.numero, 'productos', to_jsonb(p_productos)));
  return jsonb_build_object('id', v_nueva.id, 'numero', v_nueva.numero, 'productos', v_pasan);
end $$;

-- ---------- 9. Solo la API ----------
revoke all on function separar_recepcion(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function separar_recepcion(uuid, uuid[], uuid) to service_role;
revoke all on function resolver_sin_producto(uuid, uuid, text, uuid, numeric) from public, anon, authenticated;
revoke all on function anular_ingreso_sin_precio(uuid, text, uuid) from public, anon, authenticated;
grant execute on function resolver_sin_producto(uuid, uuid, text, uuid, numeric) to service_role;
grant execute on function anular_ingreso_sin_precio(uuid, text, uuid) to service_role;
revoke all on function clave_comprobante(text) from public, anon, authenticated;
revoke all on function guardar_recepcion(jsonb) from public, anon, authenticated;
revoke all on function cerrar_recepciones(uuid[], uuid, text, uuid) from public, anon, authenticated;
revoke all on function deshacer_cruce_recepcion(uuid, uuid) from public, anon, authenticated;
revoke all on function liberar_recepciones_de_factura() from public, anon, authenticated;
grant execute on function clave_comprobante(text) to service_role;
grant execute on function guardar_recepcion(jsonb) to service_role;
grant execute on function cerrar_recepciones(uuid[], uuid, text, uuid) to service_role;
grant execute on function deshacer_cruce_recepcion(uuid, uuid) to service_role;
