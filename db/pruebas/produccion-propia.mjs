// Prueba migracion-produccion-propia.sql (Salón › «Producción», 18/12/2026) en una base local
// (PGlite: Postgres de verdad, adentro de Node). NO se conecta a ninguna base de ODB.
//
// Uso: PGLITE=<ruta a @electric-sql/pglite> node db/pruebas/produccion-propia.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const aca = dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(join(process.env.PGLITE, 'dist/index.js')).href : '@electric-sql/pglite');
const leer = (f) => readFileSync(join(aca, '..', f), 'utf8');

const U = '00000000-0000-0000-0000-0000000000';
const id = (n) => U + String(n).padStart(2, '0');
const [st, si, cerrada] = [id(11), id(12), id(13)];
const [jaqui, brenda] = [id(21), id(22)];
const [box, xl, miga, vino, sanValentin, vieja] = [id(31), id(32), id(33), id(34), id(35), id(36)];

// las tablas que las funciones usan, con la misma forma que producción (18/12/2026)
const BASE = `
create type tipo_movimiento as enum ('venta','compra','ajuste','merma','devolucion','transferencia_entrada','transferencia_salida','reserva','liberacion_reserva','retiro_socio');
create table sucursales (id uuid primary key, nombre text, activa boolean default true);
create table usuarios (id uuid primary key, nombre text);
create table productos (id uuid primary key, sku text unique, nombre text, activo boolean default true, se_arma_a_pedido boolean default false);
create table stock (producto_id uuid, sucursal_id uuid, cantidad numeric not null default 0, primary key (producto_id, sucursal_id));
create table movimientos_stock (id bigserial primary key, producto_id uuid, sucursal_id uuid, tipo tipo_movimiento, cantidad numeric, motivo text, referencia_tipo text, referencia_id text, usuario_id uuid, creado_en timestamptz default now());
create role anon; create role authenticated; create role service_role;
insert into sucursales values ('${st}', 'Suc Sant Thomas', true), ('${si}', 'Suc Santa Ines', true), ('${cerrada}', 'Vieja', false);
insert into usuarios values ('${jaqui}', 'Jaqueline'), ('${brenda}', 'Brenda');
insert into productos values
  ('${box}', 'L3652', 'Combo Picada Box', true, true),
  ('${xl}', 'L4418', 'Picada ODB XL', true, true),
  ('${miga}', 'L13720', 'Sandwich de Miga Clasico x 12', true, false),
  ('${vino}', 'L1307', 'Saint Felicien', true, false),
  ('${sanValentin}', 'L10157', 'Picada San Valentin', true, true),
  ('${vieja}', '3652', 'Combo Picada Box', false, false);
insert into stock values ('${box}', '${st}', 35);
`;

const db = new PGlite();
await db.exec(BASE);
await db.exec(leer('migracion-picadas-con-stock.sql'));
await db.exec(leer('migracion-produccion-propia.sql'));

const anotar = (items, quien = jaqui, suc = st) => db.query(`select anotar_produccion($1, $2, $3::jsonb) n`, [suc, quien, JSON.stringify(items)]);
const deshacer = (carga, quien = jaqui, jefe = false) => db.query(`select deshacer_produccion($1, $2, $3)`, [carga, quien, jefe]);
const hay = async (prod, suc = st) => Number((await db.query(`select coalesce((select cantidad from stock where producto_id = $1 and sucursal_id = $2), 0) c`, [prod, suc])).rows[0].c);
const cargas = async () => (await db.query(`select * from produccion_propia_cargas order by creado_en, id`)).rows;
const movs = async () => (await db.query(`select tipo, cantidad::float8 c, motivo, referencia_tipo, referencia_id, usuario_id from movimientos_stock order by id`)).rows;
let n = 0;
const prueba = async (nombre, fn) => { await fn(); n++; console.log('ok', nombre); };

await prueba('marca solo lo que se hace en ODB y se vende: ni San Valentín, ni el vino, ni el código viejo', async () => {
  const r = (await db.query(`select sku from productos where produccion_propia order by sku`)).rows.map((x) => x.sku);
  assert.deepEqual(r, ['L3652', 'L4418', 'L13720'].sort());
});

await prueba('las chicas suman 10 Box y 6 de miga: el stock sube y queda quién y cuándo', async () => {
  const r = await anotar([{ productoId: box, cantidad: 10 }, { productoId: miga, cantidad: 6 }]);
  assert.equal(r.rows[0].n, 2);
  assert.equal(await hay(box), 45);
  assert.equal(await hay(miga), 6);
  const c = await cargas();
  assert.equal(c.length, 2);
  assert.ok(c.every((x) => x.usuario_id === jaqui && x.sucursal_id === st && x.movimiento_id != null && x.deshecho_en == null));
  const m = (await movs()).filter((x) => x.referencia_tipo === 'produccion_propia');
  assert.deepEqual(m.map((x) => [x.tipo, x.c, x.motivo]), [['compra', 10, 'Producción propia'], ['compra', 6, 'Producción propia']]);
  assert.deepEqual(m.map((x) => x.referencia_id).sort(), c.map((x) => x.id).sort());
});

await prueba('en la otra sucursal suma en la otra', async () => {
  await anotar([{ productoId: xl, cantidad: 3 }], brenda, si);
  assert.equal(await hay(xl, si), 3);
  assert.equal(await hay(xl, st), 0);
});

await prueba('todo o nada: si un renglón está mal no se anota ninguno', async () => {
  const antes = [await hay(box), (await cargas()).length, (await movs()).length];
  await assert.rejects(anotar([{ productoId: box, cantidad: 5 }, { productoId: vino, cantidad: 1 }]), /no es de producción propia/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 5 }, { productoId: sanValentin, cantidad: 1 }]), /no es de producción propia/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 5 }, { productoId: vieja, cantidad: 1 }]), /no es de producción propia/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 5 }, { productoId: miga, cantidad: 1.5 }]), /Revisá la cantidad de Sandwich de Miga Clasico x 12/);
  assert.deepEqual([await hay(box), (await cargas()).length, (await movs()).length], antes);
});

await prueba('lo que no se puede anotar', async () => {
  await assert.rejects(anotar([]), /Poné cuánto hicieron/);
  await assert.rejects(db.query(`select anotar_produccion($1, $2, $3::jsonb)`, [st, jaqui, '{}']), /Poné cuánto hicieron/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 0 }]), /va de 1 a 500/);
  await assert.rejects(anotar([{ productoId: box, cantidad: -2 }]), /va de 1 a 500/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 501 }]), /va de 1 a 500/);
  await assert.rejects(anotar([{ productoId: 'cualquiera', cantidad: 1 }]), /Revisá lo que cargaste/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 1 }], jaqui, cerrada), /Elegí la sucursal/);
  await assert.rejects(anotar([{ productoId: box, cantidad: 1 }], null), /Volvé a entrar/);
  await assert.rejects(anotar(Array.from({ length: 31 }, () => ({ productoId: box, cantidad: 1 }))), /en dos veces/);
});

await prueba('deshacer: lo saca del stock, queda tachado y anotado', async () => {
  const c = (await cargas()).find((x) => x.producto_id === miga);
  await deshacer(c.id);
  assert.equal(await hay(miga), 0);
  const d = (await cargas()).find((x) => x.id === c.id);
  assert.ok(d.deshecho_en && d.deshecho_por === jaqui);
  const m = (await movs()).at(-1);
  assert.deepEqual([m.tipo, m.c, m.referencia_tipo, m.referencia_id], ['ajuste', -6, 'produccion_propia_deshecha', c.id]);
  await assert.rejects(deshacer(c.id), /ya se deshizo/);
});

await prueba('otra persona no la deshace; el dueño sí', async () => {
  const [c] = (await anotar([{ productoId: miga, cantidad: 4 }]), (await cargas()).filter((x) => x.producto_id === miga && !x.deshecho_en));
  await assert.rejects(deshacer(c.id, brenda), /quien la cargó, o el dueño/);
  await deshacer(c.id, brenda, true);
  assert.equal(await hay(miga), 0);
});

await prueba('la de otro día la deshace solo el dueño', async () => {
  await anotar([{ productoId: miga, cantidad: 2 }]);
  const c = (await cargas()).find((x) => x.producto_id === miga && !x.deshecho_en);
  await db.query(`update produccion_propia_cargas set creado_en = now() - interval '2 days' where id = $1`, [c.id]);
  await assert.rejects(deshacer(c.id), /otro día/);
  await deshacer(c.id, jaqui, true);
  assert.equal(await hay(miga), 0);
});

await prueba('si ya se vendieron, no deja deshacer: el stock nunca queda negativo', async () => {
  await anotar([{ productoId: miga, cantidad: 5 }]);
  const c = (await cargas()).find((x) => x.producto_id === miga && !x.deshecho_en);
  await db.query(`select registrar_movimiento($1, $2, 'venta', -3, null, 'venta', 'v1', null)`, [miga, st]);
  await assert.rejects(deshacer(c.id), /en el stock quedan 2 y esta carga fue de 5/);
  assert.equal(await hay(miga), 2);
});

await prueba('con picadas vendidas armadas a pedido (stock en 0), tampoco', async () => {
  await anotar([{ productoId: xl, cantidad: 2 }]);
  const c = (await cargas()).find((x) => x.producto_id === xl && x.sucursal_id === st);
  await db.query(`select registrar_movimiento($1, $2, 'venta', -5, null, 'venta', 'v2', null)`, [xl, st]);
  assert.equal(await hay(xl), 0);
  await assert.rejects(deshacer(c.id), /quedan 0 y esta carga fue de 2/);
});

await prueba('no existe', async () => {
  await assert.rejects(deshacer(id(99)), /No encontré esa carga/);
});

await prueba('solo la API las usa: ni la tabla ni las funciones quedan abiertas', async () => {
  const r = (await db.query(`select has_function_privilege('anon', 'anotar_produccion(uuid,uuid,jsonb)', 'execute') a,
    has_function_privilege('authenticated', 'deshacer_produccion(uuid,uuid,boolean)', 'execute') b,
    has_function_privilege('service_role', 'anotar_produccion(uuid,uuid,jsonb)', 'execute') c,
    has_table_privilege('anon', 'produccion_propia_cargas', 'select') d`)).rows[0];
  assert.deepEqual(r, { a: false, b: false, c: true, d: false });
});

console.log(`\n${n} pruebas bien`);
