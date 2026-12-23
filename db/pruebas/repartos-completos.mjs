// Prueba la migración «repartos completos» en una base local (PGlite). NO se conecta a ODB.
// Uso: PGLITE=<ruta a @electric-sql/pglite> node db/pruebas/repartos-completos.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const aca = dirname(fileURLToPath(import.meta.url));
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(join(process.env.PGLITE, 'dist/index.js')).href : '@electric-sql/pglite');
const migracion = readFileSync(join(aca, '../migracion-repartos-completos.sql'), 'utf8');
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table sucursales (nombre text, direccion text, activa boolean default true, pickup boolean, abre time, cierra time, dias_abierta smallint[], horario_por_dia jsonb, delivery_desde time, delivery_hasta time, delivery_dias smallint[]);
create function horario_semana(time, time, smallint[], jsonb) returns text language sql as $$ select ''::text $$;
insert into sucursales values
 ('Suc Sant Thomas','Castex',true,true,'08:00','21:00','{0,1,2,3,4,5,6}','{"0":{"cierra":"20:00"}}','11:00','19:45','{1,2,3,4,5,6}'),
 ('Suc Santa Ines','Juana',true,false,'08:30','20:30','{0,1,2,3,4,5,6}','{"0":{"cierra":"14:00"}}','11:00','19:45','{1,2,3,4,5,6}');`);
await db.exec(`begin; ${migracion} commit;`);
await db.exec(`begin; ${migracion} commit;`); // dos veces no rompe ni repite el día
const uno = async (sql, p = []) => Object.values((await db.query(sql, p)).rows[0])[0];
const en = (t) => uno('select repartos_completos($1::timestamptz)', [`${t}-03:00`]);
for (const [t, sin_dia, dias] of [
  ['2026-12-23 09:00', '2026-12-23', ['2026-12-24']],
  ['2026-12-23 19:44', '2026-12-23', ['2026-12-24']],
  ['2026-12-23 19:45', '2026-12-24', ['2026-12-24']],
  ['2026-12-23 23:59', '2026-12-24', ['2026-12-24']],
  ['2026-12-24 10:00', '2026-12-24', ['2026-12-24']],
  ['2026-12-24 19:45', '2026-12-25', ['2026-12-24']],
  ['2026-12-25 00:01', '2026-12-25', []],
]) assert.deepEqual(await en(t), { dias, sin_dia }, t);
assert.equal(await uno(`select cardinality(delivery_completo) from sucursales where not pickup`), 0);

// estado_atencion() usa now(): se prueba con el día de hoy completo y sin completar
const reparto = async () => (await uno('select estado_atencion()')).reparto;
await db.exec(`update sucursales set delivery_dias='{0,1,2,3,4,5,6}', delivery_hasta='23:59:59', delivery_completo='{}'`);
let r = await reparto();
assert.deepEqual([r.hay_reparto_hoy, r.si_pide_ahora_sale, r.dias_con_repartos_completos], [true, 'hoy', []]);
await db.exec(`update sucursales set delivery_completo = array[(now() at time zone 'America/Argentina/Buenos_Aires')::date]`);
r = await reparto();
assert.equal(r.hay_reparto_hoy, false);
assert.match(r.si_pide_ahora_sale, /^mañana /);
assert.match(r.motivo, /^Los repartos de hoy ya están completos: hoy es todo para retirar por el local\./);
for (const rol of ['anon', 'authenticated']) assert.equal(await uno(`select has_function_privilege('${rol}','repartos_completos(timestamptz)','execute')`), false);
await db.close();
console.log('repartos completos: ok');
