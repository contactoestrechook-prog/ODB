// Prueba migracion-picadas-con-stock.sql en una base local (PGlite: Postgres de verdad, adentro
// de Node). NO se conecta a ninguna base de ODB.
//
// Uso: PGLITE=<ruta a @electric-sql/pglite> node db/pruebas/picadas-con-stock.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const aca = dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(join(process.env.PGLITE, 'dist/index.js')).href : '@electric-sql/pglite');
const migracion = readFileSync(join(aca, '../migracion-picadas-con-stock.sql'), 'utf8');

const U = '00000000-0000-0000-0000-0000000000';
const id = (n) => U + String(n).padStart(2, '0');
const [st, box, vino] = [id(11), id(31), id(32)];

// las tablas que la función usa, con la misma forma que producción (18/12/2026)
const BASE = `
create type tipo_movimiento as enum ('venta','compra','ajuste','merma','devolucion','transferencia_entrada','transferencia_salida','reserva','liberacion_reserva','retiro_socio');
create table productos (id uuid primary key, sku text unique, nombre text, se_arma_a_pedido boolean default false);
create table stock (producto_id uuid, sucursal_id uuid, cantidad numeric not null default 0, primary key (producto_id, sucursal_id));
create table movimientos_stock (id bigserial primary key, producto_id uuid, sucursal_id uuid, tipo tipo_movimiento, cantidad numeric, motivo text, referencia_tipo text, referencia_id text, usuario_id uuid, creado_en timestamptz default now());
insert into productos values ('${box}', 'L3652', 'Combo Picada Box', true), ('${vino}', 'L1307', 'Saint Felicien', false);
insert into stock values ('${box}', '${st}', 0);
`;

const db = new PGlite();
await db.exec(BASE);
await db.exec(migracion);

const mov = (prod, tipo, cant, motivo = null, ref = 'prueba') =>
  db.query(`select registrar_movimiento($1, $2, $3::tipo_movimiento, $4, $5, $6, 'x', null) id`, [prod, st, tipo, cant, motivo, ref]);
const hay = async (prod) => Number((await db.query(`select coalesce((select cantidad from stock where producto_id = $1 and sucursal_id = $2), 0) c`, [prod, st])).rows[0].c);
const ultimo = async (prod) => (await db.query(`select tipo, cantidad::float8 c, motivo from movimientos_stock where producto_id = $1 order by id desc limit 1`, [prod])).rows[0];
let n = 0;
const prueba = async (nombre, fn) => { await fn(); n++; console.log('ok', nombre); };

await prueba('lo que entra suma: OC #407 (15) y OC #408 (20) → 35', async () => {
  await mov(box, 'compra', 15, null, 'compra_directa');
  await mov(box, 'compra', 20, null, 'compra_directa');
  assert.equal(await hay(box), 35);
});

await prueba('reservar y liberar no tocan el stock de la picada, pero quedan anotados', async () => {
  await mov(box, 'reserva', -2, null, 'pedido');
  assert.equal(await hay(box), 35);
  assert.equal((await ultimo(box)).tipo, 'reserva');
  await mov(box, 'liberacion_reserva', 2, null, 'pedido');
  assert.equal(await hay(box), 35);
});

await prueba('la venta resta lo que hay', async () => {
  await mov(box, 'venta', -3, null, 'venta');
  assert.equal(await hay(box), 32);
  const m = await ultimo(box);
  assert.equal(m.c, -3);
  assert.equal(m.motivo, null);
});

await prueba('vender más de lo hecho deja 0 y dice cuántas se armaron a pedido', async () => {
  await mov(box, 'venta', -40, null, 'venta');
  assert.equal(await hay(box), 0);
  const m = await ultimo(box);
  assert.equal(m.c, -40);
  assert.equal(m.motivo, 'se armó a pedido: 8 sin stock');
});

await prueba('con 0, la venta sale igual (armada a pedido) y el stock sigue en 0', async () => {
  await mov(box, 'venta', -1, null, 'venta');
  assert.equal(await hay(box), 0);
  assert.equal((await ultimo(box)).motivo, 'se armó a pedido: 1 sin stock');
});

await prueba('una picada sin fila de stock en ese local también se puede vender', async () => {
  await db.exec(`insert into productos values ('${id(33)}', 'L4429', 'Picada ODB XXL', true)`);
  await mov(id(33), 'venta', -2, null, 'venta');
  assert.equal(await hay(id(33)), 0);
});

await prueba('decimales: con 1 hecha, vender 1,5 deja 0 y 0,5 a pedido', async () => {
  await mov(box, 'ajuste', 1, 'conteo');
  await mov(box, 'venta', -1.5, null, 'venta');
  assert.equal(await hay(box), 0);
  assert.equal((await ultimo(box)).motivo, 'se armó a pedido: 0.5 sin stock');
});

await prueba('un ajuste que baja más de lo que hay frena, como en cualquier producto', async () => {
  await assert.rejects(mov(box, 'ajuste', -5, 'conteo'), /Stock insuficiente/);
  assert.equal(await hay(box), 0);
});

await prueba('la carga del Crack (ajuste importación) mueve el stock de la picada', async () => {
  await mov(box, 'ajuste', 7, 'Sincronización con el sistema del local (crack-x)', 'importacion');
  assert.equal(await hay(box), 7);
  await mov(box, 'ajuste', -7, 'Sincronización con el sistema del local (crack-y)', 'importacion');
  assert.equal(await hay(box), 0);
});

await prueba('un producto común sigue igual: reserva aparta, venta sin stock frena', async () => {
  await mov(vino, 'compra', 4);
  await mov(vino, 'reserva', -3, null, 'pedido');
  assert.equal(await hay(vino), 1);
  await assert.rejects(mov(vino, 'venta', -2, null, 'venta'), /Stock insuficiente/);
  await mov(vino, 'liberacion_reserva', 3, null, 'pedido');
  await mov(vino, 'venta', -4, null, 'venta');
  assert.equal(await hay(vino), 0);
});

await prueba('un producto común con «vender sin stock» de la caja queda negativo, como antes', async () => {
  await db.exec(`select set_config('odb.vender_sin_stock', 'si', false)`);
  await mov(vino, 'venta', -1, null, 'venta');
  await db.exec(`select set_config('odb.vender_sin_stock', '', false)`);
  assert.equal(await hay(vino), -1);
});

await prueba('las validaciones de siempre', async () => {
  await assert.rejects(mov(box, 'venta', 0), /no puede ser 0/);
  await assert.rejects(mov(box, 'venta', 1), /negativa/);
  await assert.rejects(mov(box, 'compra', -1), /positiva/);
  await assert.rejects(mov(box, 'ajuste', 1), /requieren motivo/);
});

console.log(`\n${n} pruebas bien`);
