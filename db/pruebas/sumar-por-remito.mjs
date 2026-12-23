// Prueba la migración «Sumar mercadería por remito» en una base local (PGlite: Postgres de verdad,
// adentro de Node). NO se conecta a ninguna base de ODB.
//
// Uso: PGLITE=<ruta a @electric-sql/pglite> node db/pruebas/sumar-por-remito.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const aca = dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(join(process.env.PGLITE, 'dist/index.js')).href : '@electric-sql/pglite');
const migracion = readFileSync(join(aca, '../migracion-sumar-por-remito.sql'), 'utf8');
// el mismo número escrito distinto: la función de la migración de recepción, tal cual
const recepcion = readFileSync(join(aca, '../migracion-recepcion-conciliacion.sql'), 'utf8');
const claveComprobante = recepcion.match(/create or replace function clave_comprobante[\s\S]*?end \$\$;/)[0];
// la caja nunca queda en negativo (3/12/2026): el disparador de producción, tal cual
const sinNegativo = readFileSync(join(aca, '../migracion-caja-sin-negativo.sql'), 'utf8');

const U = '00000000-0000-0000-0000-0000000000';
const id = (n) => U + String(n).padStart(2, '0');
const [romina, jaqui, juan, brenda, ailin] = [id(1), id(2), id(3), id(4), id(5)];
const [santThomas, santaInes] = [id(11), id(12)];
const [farina, varios, luvik] = [id(21), id(22), id(23)];
const [pan, medialuna] = [id(31), id(32)];
const [cajaAdm, caja1, caja1SI] = [id(41), id(42), id(43)];
const [sesAdm, sesBrenda, sesAilin, sesCerrada] = [id(51), id(52), id(53), id(54)];

// Las tablas y funciones que la migración usa, con la misma forma que producción (3/12/2026).
// recibir_compra_directa y aplicar_lista_con_precio son copia de las de producción.
const BASE = `
create role anon; create role authenticated; create role service_role;
create type tipo_movimiento as enum ('venta','compra','ajuste','merma','devolucion','transferencia_entrada','transferencia_salida','reserva','liberacion_reserva');
create type rol_usuario as enum ('dueno','gerente','administrativo','comprador','cajero','deposito','repartidor','op_salon','fiambreria');
create table usuarios (id uuid primary key, nombre text, rol rol_usuario, roles rol_usuario[], permisos text[] default '{}', activo boolean default true);
create table sucursales (id uuid primary key, nombre text);
create table proveedores (id uuid primary key, razon_social text, rubro text);
create table productos (id uuid primary key, sku text unique, nombre text, costo numeric);
create table stock (producto_id uuid, sucursal_id uuid, cantidad numeric not null default 0, primary key (producto_id, sucursal_id));
create table movimientos_stock (id bigserial primary key, producto_id uuid, sucursal_id uuid, tipo tipo_movimiento, cantidad numeric, motivo text, referencia_tipo text, referencia_id text, usuario_id uuid, creado_en timestamptz default now());
create table ordenes_compra (id uuid primary key default gen_random_uuid(), numero bigserial, proveedor_id uuid, sucursal_id uuid, estado text, total numeric default 0, origen text, creada_por uuid, aprobada_por uuid, aprobada_en timestamptz);
create table ordenes_compra_items (oc_id uuid, producto_id uuid, cantidad numeric, cantidad_recibida numeric, costo_unitario numeric);
create table lotes (id bigserial primary key, producto_id uuid, sucursal_id uuid, lote text, vencimiento date, cantidad numeric);
create table facturas_proveedor (id uuid primary key default gen_random_uuid());
create table remitos (id uuid primary key default gen_random_uuid(), proveedor_id uuid not null references proveedores(id), oc_id uuid references ordenes_compra(id), sucursal_id uuid not null references sucursales(id),
  numero text, archivo_url text, estado text not null default 'pendiente', confirmado_por uuid references usuarios(id), creado_en timestamptz not null default now(),
  factura_id uuid references facturas_proveedor(id), conciliado_en timestamptz, conciliado_por uuid, diferencias jsonb);
create table cajas (id uuid primary key, sucursal_id uuid, nombre text, permiso text);
create table sesiones_caja (id uuid primary key, caja_id uuid references cajas(id), usuario_id uuid references usuarios(id), monto_inicial numeric, abierta_en timestamptz default now(), cerrada_en timestamptz);
create table ventas (id uuid primary key default gen_random_uuid(), sesion_caja_id uuid, estado text);
create table pagos (id bigserial primary key, venta_id uuid, monto numeric, medio text);
create table caja_movimientos (id bigint generated always as identity primary key, sesion_id uuid not null references sesiones_caja(id), tipo text not null check (tipo in ('ingreso','egreso')), monto numeric not null check (monto > 0), motivo text not null, usuario_id uuid references usuarios(id), creado_en timestamptz not null default now());
create table caja_dueno_movimientos (id uuid primary key default gen_random_uuid(), tipo text not null, cuadro_id uuid, fecha date not null, motivo text not null default '' check (length(motivo) <= 200), monto numeric not null check (monto > 0), creado_por uuid, creado_en timestamptz default now(),
  constraint caja_dueno_ingreso_con_cuadro check ((tipo = 'ingreso') = (cuadro_id is not null)));
create table proveedor_productos (proveedor_id uuid, producto_id uuid, ultimo_costo numeric, actualizado_en timestamptz, primary key (proveedor_id, producto_id));
create table costos_historial (id bigserial primary key, proveedor_id uuid, producto_id uuid, costo numeric, origen text);
create table listas_precios (id uuid primary key default gen_random_uuid(), nombre text);
create table precios (id bigserial primary key, lista_id uuid, producto_id uuid, precio numeric, creado_por uuid);
create table auditoria (id bigserial primary key, usuario_id uuid, accion text, entidad text, entidad_id text, datos_antes jsonb, datos_despues jsonb, creado_en timestamptz default now());
create table ingresos_puerta (
  id uuid primary key default gen_random_uuid(), numero serial, proveedor_id uuid not null references proveedores(id), sucursal_id uuid not null references sucursales(id),
  numero_remito text not null, estado text not null default 'espera_factura' check (estado in ('espera_factura','ingresado','rechazado','anulado')),
  creado_en timestamptz not null default now(), confirmado_por uuid references usuarios(id), confirmado_en timestamptz,
  numero_factura text, remito_id uuid, factura_id uuid, cruce text check (cruce is null or cruce in ('numero','foto','persona')),
  revisado_por uuid, revisado_en timestamptz, revisado_nota text);
create function registrar_movimiento(p_producto_id uuid, p_sucursal_id uuid, p_tipo tipo_movimiento, p_cantidad numeric, p_motivo text default null, p_referencia_tipo text default null, p_referencia_id text default null, p_usuario_id uuid default null) returns bigint language plpgsql as $f$
declare v_id bigint;
begin
  insert into stock values (p_producto_id, p_sucursal_id, 0) on conflict do nothing;
  update stock set cantidad = cantidad + p_cantidad where producto_id = p_producto_id and sucursal_id = p_sucursal_id;
  insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
  values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id) returning id into v_id;
  return v_id;
end $f$;
CREATE OR REPLACE FUNCTION public.aplicar_lista_con_precio(p_proveedor uuid, p_items jsonb, p_usuario uuid DEFAULT NULL::uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare v_item record; v_pid uuid; v_lista uuid; v_n int := 0;
begin
  select id into v_lista from listas_precios where nombre = 'Minorista' limit 1;
  for v_item in
    select i->>'sku' as sku, (i->>'costo')::numeric as costo, (i->>'precio')::numeric as precio
    from jsonb_array_elements(p_items) i
  loop
    select id into v_pid from productos where sku = v_item.sku;
    if v_pid is null then continue; end if;
    update productos set costo = v_item.costo where id = v_pid;
    insert into proveedor_productos (proveedor_id, producto_id, ultimo_costo, actualizado_en)
      values (p_proveedor, v_pid, v_item.costo, now())
      on conflict (proveedor_id, producto_id) do update set ultimo_costo = excluded.ultimo_costo, actualizado_en = now();
    insert into costos_historial (proveedor_id, producto_id, costo, origen)
      values (p_proveedor, v_pid, v_item.costo, 'lista_pdf');
    if v_lista is not null and v_item.precio is not null then
      insert into precios (lista_id, producto_id, precio, creado_por)
        values (v_lista, v_pid, v_item.precio, p_usuario);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;
CREATE OR REPLACE FUNCTION public.recibir_compra_directa(p_proveedor uuid, p_sucursal uuid, p_items jsonb, p_numero_remito text DEFAULT NULL::text, p_usuario uuid DEFAULT NULL::uuid, p_items_precio jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  v_oc uuid;
  v_remito uuid;
  v_item record;
  v_total numeric := 0;
  v_repreciados integer := 0;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'La entrada no tiene renglones';
  end if;
  insert into ordenes_compra (proveedor_id, sucursal_id, estado, total, origen, creada_por, aprobada_por, aprobada_en)
  values (p_proveedor, p_sucursal, 'recibida', 0, 'directa', p_usuario, p_usuario, now())
  returning id into v_oc;
  insert into remitos (proveedor_id, oc_id, sucursal_id, numero, estado, confirmado_por)
  values (p_proveedor, v_oc, p_sucursal, p_numero_remito, 'confirmado', p_usuario)
  returning id into v_remito;
  for v_item in
    select (i->>'producto_id')::uuid producto_id,
           (i->>'cantidad')::numeric cantidad,
           coalesce((i->>'costo_unitario')::numeric, 0) costo,
           i->>'lote' lote,
           (i->>'vencimiento')::date vencimiento
    from jsonb_array_elements(p_items) i
  loop
    if v_item.cantidad <= 0 or v_item.costo < 0 then
      raise exception 'Renglon invalido (cantidad o costo)';
    end if;
    insert into ordenes_compra_items (oc_id, producto_id, cantidad, costo_unitario, cantidad_recibida)
    values (v_oc, v_item.producto_id, v_item.cantidad, v_item.costo, v_item.cantidad);
    v_total := v_total + v_item.cantidad * v_item.costo;
    perform registrar_movimiento(
      v_item.producto_id, p_sucursal, 'compra', v_item.cantidad,
      null, 'compra_directa', v_oc::text, p_usuario);
    if v_item.vencimiento is not null then
      insert into lotes (producto_id, sucursal_id, lote, vencimiento, cantidad)
      values (v_item.producto_id, p_sucursal, coalesce(nullif(trim(v_item.lote), ''), 'S/L'), v_item.vencimiento, v_item.cantidad);
    end if;
  end loop;
  update ordenes_compra set total = v_total where id = v_oc;
  if p_items_precio is not null and jsonb_array_length(p_items_precio) > 0 then
    select aplicar_lista_con_precio(p_proveedor, p_items_precio, p_usuario) into v_repreciados;
  end if;
  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_despues)
  values (p_usuario, 'compra_directa', 'orden_compra', v_oc::text,
          jsonb_build_object('total', v_total, 'remito', p_numero_remito, 'renglones', jsonb_array_length(p_items)));
  return jsonb_build_object('oc_id', v_oc, 'remito_id', v_remito, 'total', v_total, 'repreciados', v_repreciados);
end $function$;
${claveComprobante}
insert into usuarios (id, nombre, rol, roles, permisos) values
  ('${romina}', 'Romina', 'administrativo', '{administrativo,cajero}', '{caja_administracion}'),
  ('${jaqui}', 'Jaqueline', 'dueno', '{dueno}', '{caja_administracion}'),
  ('${juan}', 'Juan Pablo', 'dueno', '{dueno}', '{caja_dueno,caja_administracion}'),
  ('${brenda}', 'Brenda', 'cajero', '{cajero}', '{}'),
  ('${ailin}', 'Ailin', 'cajero', '{cajero}', '{}');
insert into sucursales values ('${santThomas}', 'Suc Sant Thomas'), ('${santaInes}', 'Suc Santa Ines');
insert into proveedores values ('${farina}', 'La Farina', null), ('${varios}', 'Proveedores varios (sin clasificar)', 'varios'), ('${luvik}', 'Luvik', null);
insert into productos values ('${pan}', 'P1', 'Pan de campo', 900), ('${medialuna}', 'P2', 'Medialuna', 300);
insert into listas_precios (nombre) values ('Minorista');
insert into cajas values ('${cajaAdm}', '${santThomas}', 'Caja Administración', 'caja_administracion'), ('${caja1}', '${santThomas}', 'Caja 1', null), ('${caja1SI}', '${santaInes}', 'Caja 1', null);
insert into sesiones_caja (id, caja_id, usuario_id, monto_inicial) values
  ('${sesAdm}', '${cajaAdm}', '${romina}', 50000), ('${sesBrenda}', '${caja1}', '${brenda}', 10000), ('${sesAilin}', '${caja1SI}', '${ailin}', 10000);
insert into sesiones_caja (id, caja_id, usuario_id, monto_inicial, cerrada_en) values ('${sesCerrada}', '${caja1}', '${romina}', 0, now());
`;

let hechas = 0;
async function probar(nombre, fn) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(sinNegativo);
  await db.exec(migracion);
  await db.exec(migracion); // correrla dos veces no rompe nada
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  const sumar = async (datos) => (await q('select sumar_por_remito($1::jsonb) r', [JSON.stringify({
    usuario_id: romina, proveedor_id: farina, sucursal_id: santThomas, numero_remito: '0001-00004567',
    items: [{ producto_id: pan, cantidad: 10, costo_unitario: 1000 }, { producto_id: medialuna, cantidad: 24, costo_unitario: 250 }],
    items_precio: [{ sku: 'P1', costo: 1000, precio: 1500 }, { sku: 'P2', costo: 250, precio: 400 }],
    pago: { forma: 'a_pagar', monto: 16000 },
    ...datos,
  })]))[0].r;
  const stock = async (p, s = santThomas) => Number((await q('select cantidad from stock where producto_id=$1 and sucursal_id=$2', [p, s]))[0]?.cantidad ?? 0);
  const cuantos = async (tabla) => (await q(`select count(*)::int n from ${tabla}`))[0].n;
  const nada = async () => {
    assert.equal(await stock(pan), 0, 'el stock no tiene que sumar');
    for (const t of ['remitos', 'ordenes_compra', 'movimientos_stock', 'caja_movimientos', 'caja_dueno_movimientos', 'precios']) assert.equal(await cuantos(t), 0, `${t} tiene que quedar vacía`);
  };
  try { await fn({ db, q, sumar, stock, cuantos, nada }); hechas++; console.log(`  ok  ${nombre}`); }
  catch (e) { console.error(`  FALLA  ${nombre}\n`, e); process.exitCode = 1; }
  finally { await db.close(); }
}
const falla = (promesa, texto) => assert.rejects(promesa, (e) => { assert.match(e.message, texto); return true; });

await probar('queda a pagar: suma el stock, el remito no espera factura y no toca cajas', async ({ q, sumar, stock, cuantos }) => {
  const r = await sumar({});
  assert.equal(await stock(pan), 10);
  assert.equal(await stock(medialuna), 24);
  const [rem] = await q('select * from remitos where id=$1', [r.remito_id]);
  assert.equal(rem.estado, 'sin_factura');
  assert.equal(rem.pago_forma, 'a_pagar');
  assert.equal(Number(rem.pago_monto), 16000);
  assert.equal(rem.pagado_en, null);
  assert.equal(rem.pago_registrado_por, romina);
  assert.equal(Number(r.total), 16000);
  assert.equal(await cuantos('caja_movimientos'), 0);
  // con proveedor, cambia costo y precio como siempre
  assert.equal(Number((await q('select costo from productos where id=$1', [pan]))[0].costo), 1000);
  assert.equal(await cuantos('precios'), 2);
  const acciones = (await q('select accion from auditoria order by id')).map((a) => a.accion);
  assert.deepEqual(acciones, ['compra_directa', 'remito_queda_a_pagar', 'sumar_por_remito']);
});

await probar('efectivo de Caja Administración: egreso con el remito, quien lo hizo y el motivo; entra en el arqueo', async ({ q, sumar }) => {
  const r = await sumar({ pago: { forma: 'caja', monto: 15500, sesion_id: sesAdm, motivo_caja: 'Pago del remito 0001-00004567\nProveedor: La Farina\n10 × Pan de campo' } });
  const [m] = await q('select * from caja_movimientos');
  assert.equal(m.sesion_id, sesAdm);
  assert.equal(m.tipo, 'egreso');
  assert.equal(Number(m.monto), 15500);
  assert.equal(m.usuario_id, romina);
  assert.equal(m.remito_id, r.remito_id);
  assert.match(m.motivo, /La Farina/);
  const [rem] = await q('select * from remitos where id=$1', [r.remito_id]);
  assert.equal(rem.pago_forma, 'caja');
  assert.equal(rem.pago_medio, 'efectivo');
  assert.equal(Number(rem.pago_caja_movimiento_id), Number(m.id));
  assert.ok(rem.pagado_en);
  assert.equal(r.pago.caja, 'Caja Administración');
});

await probar('la llave de Caja Administración: sin el permiso no se toca, ni siendo dueño; y no queda NADA', async ({ q, sumar, nada }) => {
  await q(`update usuarios set permisos='{}' where id=$1`, [jaqui]);
  await falla(sumar({ usuario_id: jaqui, pago: { forma: 'caja', monto: 16000, sesion_id: sesAdm } }), /Caja Administración la usan solo las personas habilitadas/);
  await nada();
});

await probar('una caja sin llave: la toca quien la abrió, un gerente o un dueño', async ({ sumar, nada, cuantos }) => {
  // Romina (administrativa) no saca de la caja que abrió Brenda
  await falla(sumar({ pago: { forma: 'caja', monto: 16000, sesion_id: sesBrenda } }), /saca plata quien la abrió, un gerente o un dueño/);
  await nada();
  // un dueño sí
  await sumar({ usuario_id: jaqui, pago: { forma: 'caja', monto: 8000, sesion_id: sesBrenda } });
  assert.equal(await cuantos('caja_movimientos'), 1);
});

await probar('si en la caja no alcanza el efectivo, no suma nada (la caja nunca queda en negativo)', async ({ q, sumar, nada }) => {
  // Brenda abrió con $10.000 y vendió $2.500 en efectivo: hay $12.500
  const [v] = await q(`insert into ventas (sesion_caja_id, estado) values ($1, 'completada') returning id`, [sesBrenda]);
  await q(`insert into pagos (venta_id, monto, medio) values ($1, 2500, 'efectivo')`, [v.id]);
  await falla(sumar({ usuario_id: jaqui, pago: { forma: 'caja', monto: 16000, sesion_id: sesBrenda } }), /En la caja hay \$12\.500 en efectivo: no se puede retirar \$16\.000/);
  await nada();
  await sumar({ usuario_id: jaqui, pago: { forma: 'caja', monto: 12500, sesion_id: sesBrenda } });
  assert.equal(Number((await q('select efectivo_en_caja($1) e', [sesBrenda]))[0].e), 0);
});

await probar('caja cerrada o inexistente: no suma nada', async ({ sumar, nada }) => {
  await falla(sumar({ pago: { forma: 'caja', monto: 16000, sesion_id: sesCerrada } }), /Caja 1 ya se cerró/);
  await nada();
  await falla(sumar({ pago: { forma: 'caja', monto: 16000, sesion_id: id(99) } }), /Esa caja no existe/);
  await falla(sumar({ pago: { forma: 'caja', monto: 16000 } }), /Elegí de qué caja/);
  await falla(sumar({ pago: { forma: 'caja', monto: 16000, sesion_id: 'cualquiera' } }), /Esa caja no existe/);
  await nada();
});

await probar('lo pagó el dueño: salida en su caja, solo quien la lleva', async ({ q, sumar, nada }) => {
  await falla(sumar({ usuario_id: jaqui, pago: { forma: 'caja_dueno', monto: 16000 } }), /caja del dueño la usa solo quien la lleva/);
  await nada();
  const r = await sumar({ usuario_id: juan, pago: { forma: 'caja_dueno', monto: 16000, motivo_dueno: 'Remito 0001-00004567 de La Farina (2 productos)' } });
  const [m] = await q('select * from caja_dueno_movimientos');
  assert.equal(m.tipo, 'egreso');
  assert.equal(m.cuadro_id, null);
  assert.equal(Number(m.monto), 16000);
  assert.equal(m.creado_por, juan);
  assert.match(m.motivo, /La Farina/);
  assert.equal((await q('select pago_caja_dueno_id from remitos where id=$1', [r.remito_id]))[0].pago_caja_dueno_id, m.id);
});

await probar('el motivo larguísimo de la caja del dueño se corta en 200 letras, no frena', async ({ q, sumar }) => {
  await sumar({ usuario_id: juan, pago: { forma: 'caja_dueno', monto: 16000, motivo_dueno: 'x'.repeat(500) } });
  assert.equal((await q('select length(motivo) n from caja_dueno_movimientos'))[0].n, 200);
});

await probar('transferencia u otro medio: queda anotado, sin tocar cajas', async ({ q, sumar, cuantos, nada }) => {
  await falla(sumar({ pago: { forma: 'otro', monto: 16000 } }), /Elegí con qué se pagó/);
  await falla(sumar({ pago: { forma: 'otro', monto: 16000, medio: 'bitcoin' } }), /Elegí con qué se pagó/);
  await falla(sumar({ pago: { forma: 'otro', monto: 16000, medio: 'otro' } }), /Contá con qué se pagó/);
  await nada();
  const r = await sumar({ pago: { forma: 'otro', monto: 15000, medio: 'transferencia', nota: 'Galicia' } });
  const [rem] = await q('select * from remitos where id=$1', [r.remito_id]);
  assert.deepEqual([rem.pago_forma, rem.pago_medio, rem.pago_nota, Number(rem.pago_monto)], ['otro', 'transferencia', 'Galicia', 15000]);
  assert.equal(await cuantos('caja_movimientos'), 0);
  assert.equal(await cuantos('caja_dueno_movimientos'), 0);
});

await probar('sin forma de pago o con un monto que no sirve, no suma nada', async ({ sumar, nada }) => {
  await falla(sumar({ pago: null }), /Elegí cómo se pagó/);
  await falla(sumar({ pago: { forma: 'fiado', monto: 1 } }), /Elegí cómo se pagó/);
  await falla(sumar({ pago: { forma: 'a_pagar', monto: 0 } }), /mayor a cero/);
  await falla(sumar({ pago: { forma: 'a_pagar', monto: -5 } }), /mayor a cero/);
  await falla(sumar({ pago: { forma: 'a_pagar', monto: 'mil' } }), /no es un número/);
  await nada();
});

await probar('sin proveedor (Proveedores varios) y sin items_precio: suma, pero no cambia costo ni precio ni lo vincula', async ({ q, sumar, stock, cuantos }) => {
  await sumar({ proveedor_id: varios, numero_remito: null, items_precio: null, pago: { forma: 'otro', monto: 16000, medio: 'mp' } });
  assert.equal(await stock(pan), 10);
  assert.equal(Number((await q('select costo from productos where id=$1', [pan]))[0].costo), 900);
  assert.equal(await cuantos('precios'), 0);
  assert.equal(await cuantos('proveedor_productos'), 0);
  const [rem] = await q('select numero, estado from remitos');
  assert.deepEqual([rem.numero, rem.estado], [null, 'sin_factura']);
});

await probar('un renglón malo frena todo, también el pago', async ({ sumar, nada }) => {
  await falla(sumar({ items: [{ producto_id: pan, cantidad: 0, costo_unitario: 10 }], pago: { forma: 'caja', monto: 100, sesion_id: sesAdm } }), /Renglon invalido/);
  await nada();
});

await probar('lo recibido en la puerta se cierra con el remito, sin sumar otra vez', async ({ q, sumar, stock }) => {
  const [r1] = await q(`insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito) values ($1,$2,'1-4567') returning id`, [farina, santThomas]);
  const [r2] = await q(`insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito) values ($1,$2,'otro') returning id`, [farina, santThomas]);
  const r = await sumar({ recepciones: [r1.id, r2.id, r1.id] });
  assert.equal(r.recepciones_cerradas, 2);
  assert.equal(await stock(pan), 10);
  const filas = await q('select id, estado, remito_id, cruce, factura_id from ingresos_puerta order by numero');
  assert.deepEqual(filas.map((f) => [f.estado, f.remito_id, f.cruce, f.factura_id]), [['ingresado', r.remito_id, 'numero', null], ['ingresado', r.remito_id, 'persona', null]]);
});

await probar('una recepción de otro proveedor, de otra sucursal o ya cerrada frena todo', async ({ q, sumar, nada }) => {
  const [otroProv] = await q(`insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito) values ($1,$2,'x') returning id`, [luvik, santThomas]);
  await falla(sumar({ recepciones: [otroProv.id] }), /es de otro proveedor/);
  const [otraSuc] = await q(`insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito) values ($1,$2,'x') returning id`, [farina, santaInes]);
  await falla(sumar({ recepciones: [otraSuc.id] }), /es de otra sucursal/);
  const [cerrada] = await q(`insert into ingresos_puerta (proveedor_id, sucursal_id, numero_remito, estado) values ($1,$2,'x','ingresado') returning id`, [farina, santThomas]);
  await falla(sumar({ recepciones: [cerrada.id] }), /ya no espera su comprobante/);
  await falla(sumar({ recepciones: [id(98)] }), /no existe/);
  await nada();
});

await probar('pagar después lo que quedó a pagar; dos veces no', async ({ q, sumar }) => {
  const r = await sumar({});
  await falla(q('select pagar_remito($1,$2::jsonb,$3)', [r.remito_id, JSON.stringify({ forma: 'a_pagar', monto: 16000 }), romina]), /Elegí cómo se pagó/);
  const p = (await q('select pagar_remito($1,$2::jsonb,$3) r', [r.remito_id, JSON.stringify({ forma: 'caja', monto: 16000, sesion_id: sesAdm, motivo_caja: 'Pago del remito' }), romina]))[0].r;
  assert.equal(p.forma, 'caja');
  const [rem] = await q('select * from remitos where id=$1', [r.remito_id]);
  assert.equal(rem.pago_forma, 'caja');
  assert.ok(rem.pagado_en);
  await falla(q('select pagar_remito($1,$2::jsonb,$3)', [r.remito_id, JSON.stringify({ forma: 'caja', monto: 16000, sesion_id: sesAdm }), romina]), /ya no está a pagar/);
  assert.equal((await q('select count(*)::int n from caja_movimientos'))[0].n, 1);
});

await probar('si el pago de después falla, el remito sigue a pagar', async ({ q, sumar }) => {
  const r = await sumar({});
  await falla(q('select pagar_remito($1,$2::jsonb,$3)', [r.remito_id, JSON.stringify({ forma: 'caja', monto: 16000, sesion_id: sesCerrada }), romina]), /ya se cerró/);
  assert.equal((await q('select pago_forma from remitos where id=$1', [r.remito_id]))[0].pago_forma, 'a_pagar');
});

await probar('con la factura ya cruzada no se paga el remito: se paga la factura', async ({ q, sumar }) => {
  const r = await sumar({});
  const [f] = await q('insert into facturas_proveedor default values returning id');
  await q(`update remitos set factura_id=$1, estado='conciliado' where id=$2`, [f.id, r.remito_id]);
  await falla(q('select pagar_remito($1,$2::jsonb,$3)', [r.remito_id, JSON.stringify({ forma: 'otro', medio: 'transferencia', monto: 16000 }), romina]), /ya tiene su factura/);
});

await probar('nadie de afuera puede usar las funciones nuevas', async ({ q }) => {
  for (const rol of ['anon', 'authenticated']) {
    for (const f of ['sumar_por_remito(jsonb)', 'pagar_remito(uuid,jsonb,uuid)', '_registrar_pago_remito(uuid,jsonb,uuid)']) {
      assert.equal((await q('select has_function_privilege($1,$2,$3) p', [rol, f, 'execute']))[0].p, false, `${rol} ${f}`);
    }
  }
  assert.equal((await q(`select has_function_privilege('service_role','sumar_por_remito(jsonb)','execute') p`))[0].p, true);
});

// PRODUCCIÓN PROPIA SIN COSTO NI PAGO (23/12/2026): la migración nueva va encima de la anterior
const sinPago = readFileSync(join(aca, '../migracion-produccion-propia-sin-pago.sql'), 'utf8');
const conPropia = async (db, exec) => {
  await exec('alter table productos add column if not exists produccion_propia boolean not null default false');
  await exec(`begin; ${sinPago} commit;`);
};
await probar('producción propia: suma sin pago, sin caja y sin deuda; lo comprado no puede usarla', async ({ q, sumar, stock, nada, db }) => {
  await conPropia(db, (s) => db.exec(s));
  const propia = { pago: { forma: 'produccion_propia', monto: 0 } };
  await falla(sumar(propia), /Elegí cómo se pagó/);
  await q('update productos set produccion_propia = true where id=$1', [pan]);
  await falla(sumar({ ...propia, items: [{ producto_id: pan, cantidad: 1, costo_unitario: 0 }, { producto_id: medialuna, cantidad: 1, costo_unitario: 5 }] }), /Elegí cómo se pagó/);
  await nada();
  const r = await sumar({ ...propia, items: [{ producto_id: pan, cantidad: 20, costo_unitario: 0 }], items_precio: null });
  assert.equal(await stock(pan), 20);
  const [rem] = await q('select * from remitos where id=$1', [r.remito_id]);
  assert.deepEqual([rem.estado, rem.pago_forma, rem.pago_monto, rem.pagado_en], ['sin_factura', 'produccion_propia', null, null]);
  assert.equal((await q('select count(*)::int n from caja_movimientos'))[0].n, 0);
  // por el proveedor, aunque el producto no esté marcado
  await q(`update proveedores set razon_social='Producción Propia ODB' where id=$1`, [farina]);
  await sumar({ ...propia, items: [{ producto_id: medialuna, cantidad: 3, costo_unitario: 0 }], items_precio: null });
  assert.equal(await stock(medialuna), 3);
  // las otras formas siguen pidiendo el monto
  await falla(sumar({ pago: { forma: 'a_pagar', monto: 0 } }), /mayor a cero/);
  assert.equal((await q(`select has_function_privilege('anon','sumar_por_remito(jsonb)','execute') p`))[0].p, false);
});

console.log(process.exitCode ? 'HAY FALLAS' : `${hechas} pruebas de la base: ok`);
