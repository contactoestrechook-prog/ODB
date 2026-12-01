// Prueba la migración de recepción y conciliación en una base local (PGlite: Postgres de
// verdad, adentro de Node). NO se conecta a ninguna base de ODB.
//
// Uso: PGLITE=<ruta a @electric-sql/pglite> node db/pruebas/recepcion-conciliacion.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const aca = dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(join(process.env.PGLITE, 'dist/index.js')).href : '@electric-sql/pglite');
const migracion = readFileSync(join(aca, '../migracion-recepcion-conciliacion.sql'), 'utf8');

const U = '00000000-0000-0000-0000-0000000000';
const id = (n) => U + String(n).padStart(2, '0');
const [juan, camila] = [id(1), id(2)];
const [santThomas, santaInes] = [id(11), id(12)];
const [luvik, farina] = [id(21), id(22)];
const [algodon, ayudin, mayonesa, magistral, queso] = [id(31), id(32), id(33), id(34), id(35)];

// Las tablas y funciones que la migración usa, con la misma forma que producción (1/12/2026)
const BASE = `
create role anon; create role authenticated; create role service_role;
create type tipo_movimiento as enum ('venta','compra','ajuste','merma','devolucion','transferencia_entrada','transferencia_salida','reserva','liberacion_reserva');
create table usuarios (id uuid primary key, nombre text);
create table sucursales (id uuid primary key, nombre text);
create table proveedores (id uuid primary key, razon_social text);
create table productos (id uuid primary key, sku text, nombre text, se_arma_a_pedido boolean default false, vendido_por_peso boolean default false);
create table stock (producto_id uuid, sucursal_id uuid, cantidad numeric not null default 0, primary key (producto_id, sucursal_id));
create table movimientos_stock (id bigserial primary key, producto_id uuid, sucursal_id uuid, tipo tipo_movimiento, cantidad numeric, motivo text, referencia_tipo text, referencia_id text, usuario_id uuid, creado_en timestamptz default now());
create table lecturas_comprobante (id uuid primary key default gen_random_uuid(), resultado jsonb);
create table ordenes_compra (id uuid primary key default gen_random_uuid(), numero bigserial, proveedor_id uuid, sucursal_id uuid, estado text, total numeric default 0, origen text);
create table ordenes_compra_items (oc_id uuid, producto_id uuid, cantidad numeric, cantidad_recibida numeric, costo_unitario numeric);
create table remitos (id uuid primary key default gen_random_uuid(), proveedor_id uuid, oc_id uuid, sucursal_id uuid, numero text, estado text, factura_id uuid, creado_en timestamptz default now());
create table facturas_proveedor (id uuid primary key default gen_random_uuid(), proveedor_id uuid, numero text, tipo text default 'factura', estado text default 'pendiente', remito_id uuid, oc_id uuid, monto numeric);
create table valorizaciones_precio_cero (id uuid primary key default gen_random_uuid(), oc_id uuid);
create table auditoria (id bigserial primary key, usuario_id uuid, accion text, entidad text, entidad_id text, datos_antes jsonb, datos_despues jsonb, creado_en timestamptz default now());
create table ingresos_puerta (
  id uuid primary key default gen_random_uuid(), numero serial, proveedor_id uuid not null references proveedores(id), sucursal_id uuid not null references sucursales(id),
  numero_remito text not null, notas text, estado text not null default 'espera_factura' check (estado in ('espera_factura','ingresado','rechazado')),
  creado_por uuid references usuarios(id), creado_en timestamptz not null default now(), confirmado_por uuid references usuarios(id), confirmado_en timestamptz,
  numero_factura text, remito_id uuid, motivo_rechazo text);
create table ingresos_puerta_items (
  ingreso_id uuid not null references ingresos_puerta(id) on delete cascade, producto_id uuid not null references productos(id),
  cantidad numeric not null check (cantidad > 0), cantidad_confirmada numeric, lote text, vencimiento date, primary key (ingreso_id, producto_id));
create function registrar_movimiento(p_producto_id uuid, p_sucursal_id uuid, p_tipo tipo_movimiento, p_cantidad numeric, p_motivo text default null, p_referencia_tipo text default null, p_referencia_id text default null, p_usuario_id uuid default null) returns bigint language plpgsql as $f$
declare v_nueva numeric; v_id bigint;
begin
  insert into stock values (p_producto_id, p_sucursal_id, 0) on conflict do nothing;
  update stock set cantidad = cantidad + p_cantidad where producto_id = p_producto_id and sucursal_id = p_sucursal_id returning cantidad into v_nueva;
  if v_nueva < 0 and p_cantidad < 0 then raise exception 'Stock insuficiente: la operación dejaría % unidades', v_nueva; end if;
  insert into movimientos_stock (producto_id, sucursal_id, tipo, cantidad, motivo, referencia_tipo, referencia_id, usuario_id)
  values (p_producto_id, p_sucursal_id, p_tipo, p_cantidad, p_motivo, p_referencia_tipo, p_referencia_id, p_usuario_id) returning id into v_id;
  return v_id;
end $f$;
create function _restar_stock_hasta_cero(p_producto uuid, p_sucursal uuid, p_cantidad numeric, p_motivo text, p_ref_tipo text, p_ref_id text, p_usuario uuid) returns numeric language plpgsql as $f$
declare v_hay numeric; v_resta numeric;
begin
  select greatest(coalesce(cantidad, 0), 0) into v_hay from stock where producto_id = p_producto and sucursal_id = p_sucursal for update;
  v_resta := round(least(p_cantidad, coalesce(v_hay, 0)), 3);
  if v_resta > 0 then perform registrar_movimiento(p_producto, p_sucursal, 'ajuste', -v_resta, p_motivo, p_ref_tipo, p_ref_id, p_usuario); end if;
  return v_resta;
end $f$;
insert into usuarios values ('${juan}', 'Juan Pablo'), ('${camila}', 'Camila');
insert into sucursales values ('${santThomas}', 'Suc Sant Thomas'), ('${santaInes}', 'Suc Santa Ines');
insert into proveedores values ('${luvik}', 'Luvik Mayorista'), ('${farina}', 'La Farina');
insert into productos (id, sku, nombre) values ('${algodon}', 'L2683', 'Algodon Doncella x 140 gr'), ('${ayudin}', 'L2502', 'Quitamanchas Ayudin'), ('${mayonesa}', 'L2409', 'Mayonesa Natura x 500 gr'), ('${magistral}', 'L2495', 'Lavavajillas Magistral'), ('${queso}', 'L10021', 'Queso Sardo');
update productos set vendido_por_peso = true where id = '${queso}';
`;

let hechas = 0;
async function probar(nombre, fn) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(migracion);
  await db.exec(migracion); // correrla dos veces no rompe nada
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  const guardar = async (datos) => (await q('select guardar_recepcion($1::jsonb) r', [JSON.stringify({ proveedor_id: luvik, sucursal_id: santThomas, numero: '16370', usuario_id: juan, forma: 'escaneo', ...datos })]))[0].r;
  // la carga de la factura o del remito con precios: la única que suma (recibir_compra_directa)
  const cargar = async ({ proveedor = luvik, sucursal = santThomas, numero, items, conFactura = true, estado = null }) => {
    const [oc] = await q(`insert into ordenes_compra (proveedor_id, sucursal_id, estado, origen) values ($1,$2,'recibida','directa') returning id, numero`, [proveedor, sucursal]);
    const [rem] = await q(`insert into remitos (proveedor_id, oc_id, sucursal_id, numero, estado) values ($1,$2,$3,$4,$5) returning id`, [proveedor, oc.id, sucursal, numero, estado ?? (conFactura ? 'confirmado' : 'pendiente_conciliar')]);
    for (const [p, cant, costo = 100] of items) {
      await q('insert into ordenes_compra_items values ($1,$2,$3,$3,$4)', [oc.id, p, cant, costo]);
      await q(`select registrar_movimiento($1,$2,'compra',$3,null,'compra_directa',$4,$5)`, [p, sucursal, cant, oc.id, juan]);
    }
    const [fac] = conFactura ? await q('insert into facturas_proveedor (proveedor_id, numero, remito_id, oc_id) values ($1,$2,$3,$4) returning id', [proveedor, numero, rem.id, oc.id]) : [null];
    return { oc, remito: rem.id, factura: fac?.id ?? null };
  };
  const cerrar = async (ids, factura, cruce = 'persona') => (await q('select cerrar_recepciones($1::uuid[],$2,$3,$4) r', [ids, factura, cruce, juan]))[0].r;
  const stock = async (p, s = santThomas) => Number((await q('select cantidad from stock where producto_id=$1 and sucursal_id=$2', [p, s]))[0]?.cantidad ?? 0);
  const una = async (x) => (await q('select * from ingresos_puerta where id=$1', [x]))[0];
  try { await fn({ db, q, guardar, cargar, cerrar, stock, una }); hechas++; console.log(`  ok  ${nombre}`); }
  catch (e) { console.error(`  FALLA  ${nombre}\n`, e); process.exitCode = 1; }
  finally { await db.close(); }
}
const falla = (promesa, texto) => assert.rejects(promesa, (e) => { assert.match(e.message, texto); return true; });

await probar('recibir no mueve stock: ni guardar, ni corregir, ni cerrar, ni deshacer', async ({ q, guardar, cargar, cerrar, stock }) => {
  const r = await guardar({ items: [{ producto_id: algodon, cantidad: 20 }] });
  await guardar({ id: r.id, items: [{ producto_id: algodon, cantidad: 25 }] });
  assert.equal(await stock(algodon), 0);
  const f = await cargar({ numero: '0005-00016370', items: [[algodon, 25]] });
  assert.equal(await stock(algodon), 25);
  await cerrar([r.id], f.factura);
  assert.equal(await stock(algodon), 25);
  await q('select deshacer_cruce_recepcion($1,$2)', [r.id, juan]);
  assert.equal(await stock(algodon), 25);
  assert.equal((await q('select count(*)::int n from movimientos_stock'))[0].n, 1);
});

await probar('EL CASO REAL: el 16370 a las 11:03 con 1 producto y a las 11:07 entero no son dos', async ({ q, guardar, cargar, cerrar, stock }) => {
  const primera = await guardar({ clave: id(91), items: [{ producto_id: algodon, cantidad: 20 }] });
  const segunda = await guardar({ clave: id(92), items: [[mayonesa, 36], [magistral, 21], [ayudin, 16], [algodon, 20]].map(([producto_id, cantidad]) => ({ producto_id, cantidad })) });
  assert.equal(segunda.id, undefined);
  assert.equal(segunda.repetida.id, primera.id);
  assert.equal(segunda.repetida.productos, 1);
  assert.equal(segunda.repetida.estado, 'espera_factura');
  assert.equal((await q('select count(*)::int n from ingresos_puerta'))[0].n, 1);
  // «Seguir cargando esa»
  const seguida = await guardar({ id: primera.id, items: [[mayonesa, 36], [magistral, 21], [ayudin, 16], [algodon, 20]].map(([producto_id, cantidad]) => ({ producto_id, cantidad })) });
  assert.equal(seguida.id, primera.id);
  assert.equal((await q('select count(*)::int n from ingresos_puerta_items'))[0].n, 4);
  // llega la factura: suma una sola vez
  const f = await cargar({ numero: '0005-00099999', items: [[mayonesa, 36], [magistral, 21], [ayudin, 16], [algodon, 20]] });
  await cerrar([primera.id], f.factura);
  assert.equal(await stock(algodon), 20);
  // y queda escrito qué había antes de seguir cargando
  const [a] = await q(`select datos_antes from auditoria where accion='recepcion_corregida'`);
  assert.equal(a.datos_antes.items.length, 1);
});

await probar('el doble toque (mismo envío) devuelve la misma, sin avisar repetida', async ({ q, guardar }) => {
  const a = await guardar({ clave: id(91), items: [{ producto_id: algodon, cantidad: 20 }] });
  const b = await guardar({ clave: id(91), items: [{ producto_id: algodon, cantidad: 20 }] });
  assert.equal(b.id, a.id); assert.equal(b.ya_estaba, true);
  assert.equal((await q('select count(*)::int n from ingresos_puerta'))[0].n, 1);
});

await probar('el mismo número escrito distinto es el mismo; un número suelto sólo si es igual', async ({ q, guardar }) => {
  const clave = async (t) => (await q('select clave_comprobante($1) c', [t]))[0].c;
  assert.equal(await clave('06376-00001075'), '6376-1075');
  assert.equal(await clave('6376-1075'), '6376-1075');
  assert.equal(await clave('0637600001075'), '6376-1075');
  assert.equal(await clave('R 0005-00012353'), '5-12353');
  assert.equal(await clave(' uM382 '), '=UM382');
  assert.equal(await clave('16370'), '=16370');
  assert.equal(await clave(''), null); assert.equal(await clave(null), null);
  await guardar({ numero: '06376-00001075', items: [{ producto_id: algodon, cantidad: 1 }] });
  assert.ok((await guardar({ numero: '6376-1075', items: [{ producto_id: algodon, cantidad: 1 }] })).repetida);
  // otro proveedor puede tener el mismo número
  assert.ok((await guardar({ proveedor_id: farina, numero: '6376-1075', items: [{ producto_id: algodon, cantidad: 1 }] })).id);
  // «16370» y «0005-00016370» no son prueba de ser el mismo
  assert.ok((await guardar({ numero: '16370', items: [{ producto_id: algodon, cantidad: 1 }] })).id);
  assert.ok((await guardar({ numero: '0005-00016370', items: [{ producto_id: algodon, cantidad: 1 }] })).id);
});

await probar('otra parte de la misma entrega entra si una persona lo dice, y se puede corregir después', async ({ guardar, cargar, cerrar, stock, una }) => {
  const a = await guardar({ items: [{ producto_id: algodon, cantidad: 12 }] });
  const b = await guardar({ otra_entrega: true, items: [{ producto_id: algodon, cantidad: 8 }] });
  assert.notEqual(a.id, b.id);
  assert.equal((await guardar({ id: b.id, items: [{ producto_id: algodon, cantidad: 9 }] })).id, b.id);
  // las dos se cierran juntas con una factura
  const f = await cargar({ numero: '16370', items: [[algodon, 21]] });
  assert.equal((await cerrar([a.id, b.id], f.factura)).cerradas, 2);
  assert.equal((await una(a.id)).factura_id, f.factura); assert.equal((await una(b.id)).factura_id, f.factura);
  assert.equal(await stock(algodon), 21);
});

await probar('una deshecha no frena volver a cargar ese número', async ({ q, guardar }) => {
  const a = await guardar({ items: [{ producto_id: algodon, cantidad: 12 }] });
  await q(`update ingresos_puerta set estado='anulado' where id=$1`, [a.id]);
  assert.ok((await guardar({ items: [{ producto_id: algodon, cantidad: 12 }] })).id);
});

await probar('el mismo producto en dos renglones va junto, con decimales, 0 y lo que decía el papel', async ({ q, guardar }) => {
  const r = await guardar({ items: [
    { producto_id: queso, cantidad: 1.05, cantidad_papel: 1.1 }, { producto_id: queso, cantidad: 2.25, cantidad_papel: 2.2, vencimiento: '2027-03-01' },
    { producto_id: ayudin, cantidad: 0, cantidad_papel: 6 },
  ] });
  const filas = await q('select producto_id, cantidad::float c, cantidad_papel::float p, vencimiento::text v from ingresos_puerta_items where ingreso_id=$1 order by 2 desc', [r.id]);
  assert.deepEqual(filas, [{ producto_id: queso, c: 3.3, p: 3.3, v: '2027-03-01' }, { producto_id: ayudin, c: 0, p: 6, v: null }]);
});

await probar('si un renglón falla no queda nada a medias', async ({ q, guardar }) => {
  await falla(guardar({ items: [{ producto_id: algodon, cantidad: 5 }, { producto_id: ayudin, cantidad: -1 }] }), /cantidad_check/);
  await falla(guardar({ items: [{ producto_id: id(77), cantidad: 5 }] }), /foreign key|fkey/);
  assert.equal((await q('select (select count(*) from ingresos_puerta)::int + (select count(*) from ingresos_puerta_items)::int + (select count(*) from auditoria)::int n'))[0].n, 0);
  await falla(guardar({ items: [] }), /ningún producto/);
  await falla(guardar({ numero: '  ', items: [{ producto_id: algodon, cantidad: 5 }] }), /número/);
});

await probar('lo no reconocido queda contado; una persona lo resuelve una sola vez', async ({ q, guardar }) => {
  const r = await guardar({ items: [{ producto_id: queso, cantidad: 2, cantidad_papel: 2 }], sin_producto: [
    { descripcion: 'HORMA SARDO EST.', codigo: '7790001', cantidad: 3, cantidad_papel: 4, unidad: 'kg' }, { descripcion: 'BOLSA DE REGALO', cantidad: 1 },
  ] });
  const sueltos = await q('select id, descripcion from ingresos_puerta_sin_producto where ingreso_id=$1 order by descripcion', [r.id]);
  const [bolsa, horma] = sueltos;
  await q('select resolver_sin_producto($1,$2,null,$3)', [horma.id, queso, juan]);
  const [item] = await q('select cantidad::float c, cantidad_papel::float p from ingresos_puerta_items where ingreso_id=$1', [r.id]);
  assert.deepEqual(item, { c: 5, p: 6 });
  await falla(q('select resolver_sin_producto($1,$2,null,$3)', [horma.id, queso, juan]), /ya lo resolvió/);
  await falla(q('select resolver_sin_producto($1,null,$2,$3)', [bolsa.id, ' ', juan]), /por qué se descarta/);
  await q('select resolver_sin_producto($1,null,$2,$3)', [bolsa.id, 'venía de regalo', juan]);
  assert.equal((await q('select count(*)::int n from ingresos_puerta_sin_producto where resuelto_en is null'))[0].n, 0);
});

await probar('A MANO: se guarda con su unidad, sin crear productos ni mover stock; dos hormas no son dos kilos', async ({ q, guardar, una }) => {
  const productos = async () => (await q('select count(*)::int n from productos'))[0].n;
  const antes = await productos();
  const r = await guardar({ forma: 'mano', items: [], sin_producto: [
    { descripcion: 'Alfajor triple', cantidad: 12 }, { descripcion: 'Horma de sardo', cantidad: 2, cantidad_papel: 2, unidad: 'u.', del_papel: true },
    { descripcion: 'Pan suelto', cantidad: 1.05, unidad: 'kg' }, { descripcion: 'Sardo que no vino', cantidad: 0, unidad: 'u.' },
  ] });
  assert.equal((await una(r.id)).forma, 'mano');
  const [alfajor, horma, pan, noVino] = await q('select id, unidad, del_papel from ingresos_puerta_sin_producto where ingreso_id=$1 order by descripcion', [r.id]);
  assert.deepEqual([alfajor, horma, pan].map((x) => [x.unidad, x.del_papel]), [['u.', false], ['u.', true], ['kg', false]]);
  assert.equal(await productos(), antes);
  assert.equal((await q('select count(*)::int n from movimientos_stock'))[0].n, 0);

  const es = (x, p, cantidad = null) => q('select resolver_sin_producto($1,$2,null,$3,$4)', [x.id, p, juan, cantidad]);
  const items = async () => Object.fromEntries((await q('select p.sku, i.cantidad::float c, i.cantidad_papel::float papel from ingresos_puerta_items i join productos p on p.id=i.producto_id where ingreso_id=$1', [r.id])).map((i) => [i.sku, [i.c, i.papel]]));
  // sin la cantidad en la unidad del producto no se resuelve, y queda pendiente
  await falla(es(horma, queso), /Se contó en unidades y «Queso Sardo» se lleva por kilo: poné cuánto llegó/);
  await falla(es(pan, algodon), /Se contó en kilos y «Algodon Doncella x 140 gr» se lleva por unidad/);
  await falla(es(horma, queso, -1), /negativa/);
  await falla(es(alfajor, id(99)), /no existe/);
  assert.equal((await q('select count(*)::int n from ingresos_puerta_sin_producto where resuelto_en is null'))[0].n, 4);
  // con la cantidad sí; lo que decía el papel estaba en la otra unidad y no se compara
  await es(horma, queso, 7.3);
  // con la misma unidad vale lo contado, aunque llegue otra cantidad
  await es(alfajor, algodon, 999);
  // lo que no llegó es 0 en cualquier unidad
  await es(noVino, queso);
  assert.deepEqual(await items(), { L10021: [7.3, null], L2683: [12, null] });
  assert.equal((await q('select count(*)::int n from movimientos_stock'))[0].n, 0);
  const [a] = await q(`select datos_antes->>'cantidad' antes, datos_antes->>'unidad' unidad, datos_despues->>'cantidad' despues from auditoria where accion='recepcion_producto_resuelto' order by id limit 1`);
  assert.deepEqual(a, { antes: '2', unidad: 'u.', despues: '7.3' });
  await falla(guardar({ numero: 'otra', items: [], sin_producto: [{ descripcion: 'x', cantidad: 1, unidad: 'cajas' }] }), /check constraint/);
});

await probar('no se cierra con un comprobante de otro proveedor, de otra sucursal, anulado o sin mercadería', async ({ q, guardar, cargar, cerrar, una }) => {
  const r = await guardar({ items: [{ producto_id: algodon, cantidad: 20 }] });
  const deFarina = await cargar({ proveedor: farina, numero: 'F1', items: [[algodon, 20]] });
  const deInes = await cargar({ sucursal: santaInes, numero: 'I1', items: [[algodon, 20]] });
  const anulada = await cargar({ numero: 'A1', items: [[algodon, 20]] });
  await q(`update facturas_proveedor set estado='anulada' where id=$1`, [anulada.factura]);
  const [sola] = await q(`insert into facturas_proveedor (proveedor_id, numero) values ($1,'0005-1') returning id`, [luvik]);
  await falla(cerrar([r.id], deFarina.factura), /otro proveedor/);
  await falla(cerrar([r.id], deInes.factura), /otra sucursal/);
  await falla(cerrar([r.id], anulada.factura), /anulada/);
  await falla(cerrar([r.id], sola.id), /no entró mercadería/);
  await falla(cerrar([r.id], null), /hace falta la factura/);
  await falla(cerrar([r.id, id(99)], (await cargar({ numero: 'B1', items: [[algodon, 20]] })).factura), /no existe/);
  await falla(cerrar([], deFarina.factura), /al menos una/);
  assert.equal((await una(r.id)).estado, 'espera_factura');
  // la factura sola sirve si antes se cruzó con el remito con el que entró la mercadería
  const rem = await cargar({ numero: 'R9', items: [[algodon, 20]], conFactura: false });
  await q(`update remitos set factura_id=$1, estado='conciliado' where id=$2`, [sola.id, rem.remito]);
  await cerrar([r.id], sola.id);
  assert.equal((await una(r.id)).remito_id, rem.remito);
});

await probar('un remito con precios NO pasa a bodega: sólo la factura (Leandro, 1/12/2026: «no»)', async ({ guardar, cargar, cerrar, una }) => {
  const r = await guardar({ proveedor_id: farina, numero: '0001-00000103', items: [{ producto_id: queso, cantidad: 4 }] });
  const rem = await cargar({ proveedor: farina, numero: '0001-00000103', items: [[queso, 4]], conFactura: false });
  await falla(cerrar([r.id], null), /hace falta la factura/);
  await falla(cerrar([r.id], rem.remito), /no existe/);
  assert.equal((await una(r.id)).estado, 'espera_factura');
});

await probar('cerrada no se corrige ni se cierra de nuevo; deshacer el cruce la abre', async ({ q, guardar, cargar, cerrar, una }) => {
  const r = await guardar({ items: [{ producto_id: algodon, cantidad: 20 }] });
  const f = await cargar({ numero: '1-1', items: [[algodon, 20]] });
  await cerrar([r.id], f.factura, 'numero');
  await falla(guardar({ id: r.id, items: [{ producto_id: algodon, cantidad: 1 }] }), /ya está cerrada/);
  await falla(cerrar([r.id], f.factura), /ya no espera/);
  await q('select deshacer_cruce_recepcion($1,$2)', [r.id, juan]);
  const fila = await una(r.id);
  assert.deepEqual([fila.estado, fila.factura_id, fila.remito_id, fila.numero_factura, fila.cruce, fila.confirmado_en], ['espera_factura', null, null, null, null, null]);
  await falla(q('select deshacer_cruce_recepcion($1,$2)', [r.id, juan]), /no tiene un cruce/);
  assert.ok((await guardar({ id: r.id, items: [{ producto_id: algodon, cantidad: 1 }] })).id);
});

await probar('si se anula la factura, la recepción vuelve a esperar (y otro cambio no la toca)', async ({ q, guardar, cargar, cerrar, una }) => {
  const r = await guardar({ items: [{ producto_id: algodon, cantidad: 20 }] });
  const f = await cargar({ numero: '1-1', items: [[algodon, 20]] });
  await cerrar([r.id], f.factura);
  await q(`update facturas_proveedor set estado='pagada' where id=$1`, [f.factura]);
  assert.equal((await una(r.id)).estado, 'ingresado');
  await q(`update facturas_proveedor set estado='anulada' where id=$1`, [f.factura]);
  assert.deepEqual([(await una(r.id)).estado, (await una(r.id)).factura_id], ['espera_factura', null]);
});

await probar('deshacer el 16370 repetido: saca los 20 de más y deja el ingreso completo', async ({ q, cargar, stock }) => {
  await q('insert into stock values ($1,$2,1)', [algodon, santThomas]); // 1 + 20 + 20 = 41, como hoy
  const de1103 = await cargar({ numero: '16370', conFactura: false, items: [[algodon, 20, 0]] });
  const de1107 = await cargar({ numero: '16370', conFactura: false, items: [[mayonesa, 36, 0], [magistral, 21, 0], [ayudin, 16, 0], [algodon, 20, 0]] });
  assert.equal(await stock(algodon), 41);
  await falla(q('select anular_ingreso_sin_precio($1,$2,$3)', [de1103.remito, ' ', juan]), /por qué/);
  const [{ r }] = await q('select anular_ingreso_sin_precio($1,$2,$3) r', [de1103.remito, 'se cargó dos veces', juan]);
  assert.deepEqual(r.sacado, [{ producto: 'Algodon Doncella x 140 gr', cantidad: 20 }]);
  assert.deepEqual(r.falto, []);
  assert.deepEqual([await stock(algodon), await stock(mayonesa), await stock(magistral), await stock(ayudin)], [21, 36, 21, 16]);
  assert.deepEqual((await q('select estado from remitos where id=$1', [de1103.remito]))[0].estado, 'anulado');
  assert.deepEqual((await q('select estado from remitos where id=$1', [de1107.remito]))[0].estado, 'pendiente_conciliar');
  await falla(q('select anular_ingreso_sin_precio($1,$2,$3)', [de1103.remito, 'otra vez', juan]), /ya no espera factura/);
  assert.equal(await stock(algodon), 21);
});

await probar('EL CASO COMPLETO DE HOY: dos ingresos y la factura; al deshacer los dos queda sólo la factura', async ({ q, cargar, stock }) => {
  // el stock de las 11:35: algodón 61, Magistral 43, mayonesa 86, Ayudín 41
  for (const [p, antes] of [[algodon, 1], [magistral, 1], [mayonesa, 14], [ayudin, 9]]) await q('insert into stock values ($1,$2,$3)', [p, santThomas, antes]);
  const los4 = (costo) => [[mayonesa, 36, costo], [magistral, 21, costo], [ayudin, 16, costo], [algodon, 20, costo]];
  const oc298 = await cargar({ numero: '16370', conFactura: false, items: [[algodon, 20, 0]] });
  const oc299 = await cargar({ numero: '16370', conFactura: false, items: los4(0) });
  const oc300 = await cargar({ numero: '0005-00016370', items: los4(1000) });
  const hay = async () => [await stock(algodon), await stock(magistral), await stock(mayonesa), await stock(ayudin)];
  assert.deepEqual(await hay(), [61, 43, 86, 41]);
  for (const x of [oc298, oc299]) {
    const [{ r }] = await q('select anular_ingreso_sin_precio($1,$2,$3) r', [x.remito, 'ya lo sumó la factura', juan]);
    assert.deepEqual(r.falto, []);
  }
  assert.deepEqual(await hay(), [21, 22, 50, 25]);
  // la factura y su mercadería no se tocan
  await falla(q('select anular_ingreso_sin_precio($1,$2,$3)', [oc300.remito, 'no', juan]), /ya no espera factura/);
  assert.equal((await q('select estado from ordenes_compra where id=$1', [oc300.oc.id]))[0].estado, 'recibida');
  assert.deepEqual(await hay(), [21, 22, 50, 25]);
});

await probar('deshacer no toca lo que entró con precio, con factura o ya valorizado; y avisa lo que ya se vendió', async ({ q, cargar, stock }) => {
  const anular = (r) => q('select anular_ingreso_sin_precio($1,$2,$3) r', [r, 'error', juan]);
  const conPrecio = await cargar({ numero: 'P1', conFactura: false, items: [[algodon, 5, 900]] });
  await falla(anular(conPrecio.remito), /con precios/);
  const conFactura = await cargar({ numero: 'P2', items: [[algodon, 5, 0]], estado: 'pendiente_conciliar' });
  await falla(anular(conFactura.remito), /ya le puso precio/);
  const valorizado = await cargar({ numero: 'P3', conFactura: false, items: [[algodon, 5, 0]] });
  await q('insert into valorizaciones_precio_cero (oc_id) values ($1)', [valorizado.oc.id]);
  await falla(anular(valorizado.remito), /ya le puso precio/);
  assert.equal(await stock(algodon), 15);
  const vendido = await cargar({ numero: 'P4', conFactura: false, items: [[queso, 10, 0]] });
  await q(`select registrar_movimiento($1,$2,'venta',-7)`, [queso, santThomas]);
  const [{ r }] = await anular(vendido.remito);
  assert.deepEqual([r.sacado[0].cantidad, r.falto[0].falta, await stock(queso)], [3, 7, 0]);
});

await probar('una entrega con dos facturas: lo que no figura en la primera espera la otra', async ({ q, guardar, cargar, cerrar, una, stock }) => {
  const r = await guardar({ numero: '0005-00011900', items: [{ producto_id: algodon, cantidad: 20 }, { producto_id: ayudin, cantidad: 16 }, { producto_id: queso, cantidad: 1.05, cantidad_papel: 1.1 }] });
  const separar = (ids) => q('select separar_recepcion($1,$2::uuid[],$3) r', [r.id, ids, camila]);
  await falla(separar([]), /Elegí qué productos/);
  await falla(separar([mayonesa]), /Elegí qué productos/);
  await falla(separar([algodon, ayudin, queso]), /Son todos/);
  const [{ r: nueva }] = await separar([queso]);
  const fila = await una(nueva.id);
  assert.deepEqual([fila.numero_remito, fila.estado, fila.creado_por, fila.clave, fila.lectura_id], [`Resto de la recepción ${r.numero}`, 'espera_factura', juan, null, null]);
  assert.deepEqual(await q('select producto_id, cantidad::float c, cantidad_papel::float p from ingresos_puerta_items where ingreso_id=$1', [nueva.id]), [{ producto_id: queso, c: 1.05, p: 1.1 }]);
  // el número nuevo no es «el mismo» que el de la factura
  assert.notEqual((await q('select clave_comprobante($1) c', [fila.numero_remito]))[0].c, '5-11900');
  const a = await cargar({ numero: '0005-00011900', items: [[algodon, 20], [ayudin, 16]] });
  await cerrar([r.id], a.factura, 'numero');
  await falla(separar([ayudin]), /ya está cerrada/);
  const b = await cargar({ numero: '0005-00011901', items: [[queso, 1.05]] });
  await cerrar([nueva.id], b.factura);
  assert.deepEqual([await stock(algodon), await stock(ayudin), await stock(queso)], [20, 16, 1.05]);
  // la parte separada también se puede corregir si se deshace el cruce
  await q('select deshacer_cruce_recepcion($1,$2)', [nueva.id, juan]);
  assert.ok((await guardar({ id: nueva.id, numero: fila.numero_remito, items: [{ producto_id: queso, cantidad: 1 }] })).id);
});

await probar('nadie de afuera puede usar las funciones ni la tabla nueva', async ({ q }) => {
  for (const rol of ['anon', 'authenticated']) {
    for (const f of ['guardar_recepcion(jsonb)', 'cerrar_recepciones(uuid[],uuid,text,uuid)', 'deshacer_cruce_recepcion(uuid,uuid)', 'resolver_sin_producto(uuid,uuid,text,uuid,numeric)', 'anular_ingreso_sin_precio(uuid,text,uuid)', 'separar_recepcion(uuid,uuid[],uuid)', 'clave_comprobante(text)', 'liberar_recepciones_de_factura()']) {
      assert.equal((await q('select has_function_privilege($1,$2,$3) p', [rol, f, 'execute']))[0].p, false, `${rol} ${f}`);
    }
    assert.equal((await q(`select has_table_privilege($1,'ingresos_puerta_sin_producto','select') p`, [rol]))[0].p, false);
  }
  assert.equal((await q(`select has_function_privilege('service_role','guardar_recepcion(jsonb)','execute') p`))[0].p, true);
  assert.equal((await q(`select relrowsecurity r from pg_class where relname='ingresos_puerta_sin_producto'`))[0].r, true);
});

console.log(process.exitCode ? 'HAY FALLAS' : `${hechas} pruebas de la base: ok`);
