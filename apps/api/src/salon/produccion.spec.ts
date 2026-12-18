// SALÓN › «PRODUCCIÓN» (Juan Pablo, 18/12/2026: «me faltaría agregarlo de picadas, sándwich de
// miga… para que las chicas ingresen… que sea más fácil, porque si no yo tengo que entrar ahora
// por remito y todo»). La base se prueba aparte, en Postgres: db/pruebas/produccion-propia.mjs.
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module';
import { SUPABASE } from '../supabase.provider';
import { ProduccionController } from './produccion.controller';
import { enOrden, grupoDe, ProduccionService, porQueNoSePudo } from './produccion.service';
import { queFue } from '../inventario/series';

const ST = '5f0c1111-2222-3333-4444-000000000001';
const SI = '5f0c1111-2222-3333-4444-000000000002';
const BOX = '5f0c1111-2222-3333-4444-0000000000b1';
const XL = '5f0c1111-2222-3333-4444-0000000000b2';
const MIGA4 = '5f0c1111-2222-3333-4444-0000000000c4';
const MIGA12 = '5f0c1111-2222-3333-4444-0000000000c2';
const CARGA = '5f0c1111-2222-3333-4444-0000000000aa';

describe('cómo se ve la lista', () => {
  it('primero las picadas, después los de miga de menor a mayor', () => {
    const nombres = ['Sandwich de Miga Clasico x 12', 'Picada ODB XXL', 'Sandwich de Miga Clasico x4', 'Combo Picada Box', 'Sandwich de Miga Clasico x 10', 'Picada ODB XL', 'Picada Solo quesos'];
    expect(enOrden(nombres.map((nombre) => ({ nombre }))).map((p) => p.nombre)).toEqual([
      'Combo Picada Box', 'Picada ODB XL', 'Picada ODB XXL', 'Picada Solo quesos',
      'Sandwich de Miga Clasico x4', 'Sandwich de Miga Clasico x 10', 'Sandwich de Miga Clasico x 12',
    ]);
    expect([grupoDe('Combo Picada Box'), grupoDe('Sandwich de Miga Clasico x4'), grupoDe('Empanadas')]).toEqual(['Picadas', 'Sándwiches de miga', 'Otros']);
  });

  it('en Inventario cada movimiento dice qué fue', () => {
    expect(queFue({ tipo: 'compra', referencia_tipo: 'produccion_propia', motivo: 'Producción propia' } as any)).toBe('Producción propia');
    expect(queFue({ tipo: 'ajuste', referencia_tipo: 'produccion_propia_deshecha', motivo: 'x' } as any)).toBe('Se deshizo una carga de producción propia');
    expect(queFue({ tipo: 'compra', referencia_tipo: 'compra_directa', motivo: null } as any)).toBe('Compra');
  });
});

/* ------------------------------------------------------------ el servicio */

type Opciones = { suya?: string | null; rpc?: Record<string, any>; tablas?: Record<string, any[]>; falla?: string };
function base({ suya = ST, rpc = {}, tablas = {}, falla = '' }: Opciones = {}) {
  const llamadas: [string, any][] = [];
  const db: any = {
    rpc: async (nombre: string, args: any) => { llamadas.push([nombre, args]); return rpc[nombre] ?? { data: 1, error: null }; },
    from: (tabla: string) => {
      const datos = () => {
        if (falla === tabla) return { data: null, error: { message: 'no contesta' } };
        if (tabla === 'sucursales') return { data: [{ id: ST, nombre: 'Suc Sant Thomas' }, { id: SI, nombre: 'Suc Santa Ines' }], error: null };
        if (tabla === 'usuarios') return { data: [{ sucursal_id: suya }], error: null };
        return { data: tablas[tabla] ?? [], error: null };
      };
      const q: any = { then: (ok: any, mal: any) => Promise.resolve(datos()).then(ok, mal) };
      for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = () => q;
      return q;
    },
  };
  return { db, llamadas };
}
const fiambreria = { sub: 'camila', rol: 'fiambreria' };
const administracion = { sub: 'jaqueline', rol: 'administrativo' };
const dueno = { sub: 'juanpablo', rol: 'dueno' };

describe('sumar lo que se hizo', () => {
  it('va a su sucursal, sin los renglones en 0', async () => {
    const { db, llamadas } = base({ rpc: { anotar_produccion: { data: 2, error: null } } });
    const r = await new ProduccionService(db).anotar({ items: [{ productoId: BOX, cantidad: 10 }, { productoId: XL, cantidad: 0 }, { productoId: MIGA12, cantidad: '6' }] }, fiambreria);
    expect(r).toEqual({ ok: true, renglones: 2, unidades: 16 });
    expect(llamadas).toEqual([['anotar_produccion', { p_sucursal: ST, p_usuario: 'camila', p_items: [{ productoId: BOX, cantidad: 10 }, { productoId: MIGA12, cantidad: 6 }] }]]);
  });

  it('a la otra sucursal, no; el dueño elige', async () => {
    const { db, llamadas } = base();
    await expect(new ProduccionService(db).anotar({ sucursalId: SI, items: [{ productoId: BOX, cantidad: 1 }] }, fiambreria)).rejects.toThrow('no es la tuya');
    await expect(new ProduccionService(db).anotar({ items: [{ productoId: BOX, cantidad: 1 }] }, dueno)).rejects.toThrow('Elegí la sucursal');
    await new ProduccionService(db).anotar({ sucursalId: SI, items: [{ productoId: BOX, cantidad: 1 }] }, dueno);
    expect(llamadas).toEqual([['anotar_produccion', { p_sucursal: SI, p_usuario: 'juanpablo', p_items: [{ productoId: BOX, cantidad: 1 }] }]]);
  });

  it('administración sin sucursal fija carga en cualquiera', async () => {
    const { db, llamadas } = base({ suya: null });
    await new ProduccionService(db).anotar({ sucursalId: SI, items: [{ productoId: BOX, cantidad: 3 }] }, administracion);
    expect(llamadas[0][1].p_sucursal).toBe(SI);
  });

  it('lo que no se puede mandar no llega a la base', async () => {
    const { db, llamadas } = base();
    const s = new ProduccionService(db);
    for (const malo of [{}, { items: [] }, { items: [{ productoId: BOX, cantidad: 0 }] }]) await expect(s.anotar(malo as any, fiambreria)).rejects.toThrow('Poné cuánto hicieron');
    for (const cantidad of [1.5, -1, 501, 'muchas', Number.NaN]) await expect(s.anotar({ items: [{ productoId: BOX, cantidad: cantidad as any }] }, fiambreria)).rejects.toThrow('Revisá las cantidades');
    await expect(s.anotar({ items: [{ productoId: 'cualquiera', cantidad: 1 }] }, fiambreria)).rejects.toThrow('Revisá lo que cargaste');
    await expect(s.anotar({ items: [{ productoId: BOX, cantidad: 1 }] }, {})).rejects.toThrow('Volvé a entrar');
    expect(llamadas).toEqual([]);
  });

  it('si no se puede leer dónde trabaja, no se abre a todas', async () => {
    const { db, llamadas } = base({ falla: 'usuarios' });
    await expect(new ProduccionService(db).anotar({ sucursalId: SI, items: [{ productoId: BOX, cantidad: 1 }] }, fiambreria)).rejects.toThrow('Probá de nuevo');
    expect(llamadas).toEqual([]);
  });
});

describe('deshacer', () => {
  it('quien la cargó, o el dueño (la base decide cuál)', async () => {
    const { db, llamadas } = base();
    const s = new ProduccionService(db);
    await s.deshacer(CARGA, fiambreria);
    await s.deshacer(CARGA, dueno);
    await expect(s.deshacer('cualquiera', dueno)).rejects.toThrow('No encontré esa carga');
    expect(llamadas).toEqual([
      ['deshacer_produccion', { p_id: CARGA, p_usuario: 'camila', p_jefe: false }],
      ['deshacer_produccion', { p_id: CARGA, p_usuario: 'juanpablo', p_jefe: true }],
    ]);
  });

  it('lo que frena la base se entiende, y un error técnico no se muestra', async () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-produccion-propia.sql'), 'utf8');
    const mensajes = [...sql.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1].replace(/%/g, '6'));
    expect(mensajes.length).toBeGreaterThanOrEqual(12);
    for (const m of mensajes) expect(porQueNoSePudo(m)).toBe(m);
    expect(porQueNoSePudo('Stock insuficiente: la operación dejaría -2 unidades')).toMatch(/^No alcanza el stock/);
    expect(porQueNoSePudo('relation "produccion_propia_cargas" does not exist')).toBe('No se pudo guardar. Probá de nuevo.');
    const s = new ProduccionService(base({ rpc: { deshacer_produccion: { data: null, error: { message: 'No se puede deshacer: en el stock quedan 2 y esta carga fue de 5. Se vendieron o se movieron' } } } }).db);
    await expect(s.deshacer(CARGA, fiambreria)).rejects.toThrow('en el stock quedan 2');
  });
});

describe('lo que ve cada uno', () => {
  it('cuánto hay, cuánto piden los pedidos, lo cargado hoy y qué puede deshacer', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-12-18T19:00:00-03:00'), doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const carga = (id: string, usuario_id: string, creado_en: string, cantidad = 10, deshecho_en: string | null = null) => ({
        id, producto_id: BOX, cantidad, creado_en, usuario_id, deshecho_en, producto: { nombre: 'Combo Picada Box' }, usuario: { nombre: usuario_id }, deshizo: deshecho_en ? { nombre: 'juanpablo' } : null,
      });
      const tablas = {
        productos: [{ id: MIGA12, nombre: 'Sandwich de Miga Clasico x 12' }, { id: XL, nombre: 'Picada ODB XL' }, { id: BOX, nombre: 'Combo Picada Box' }, { id: MIGA4, nombre: 'Sandwich de Miga Clasico x4' }],
        stock: [{ producto_id: BOX, cantidad: '35.000' }, { producto_id: XL, cantidad: '-2.000' }],
        pedidos_items: [{ producto_id: BOX, cantidad: 1 }, { producto_id: BOX, cantidad: 2 }, { producto_id: BOX, cantidad: 1 }],
        produccion_propia_cargas: [
          carga('mia-hoy', 'camila', '2026-12-18T18:30:00-03:00', 15),
          carga('de-otra', 'yesica', '2026-12-18T18:20:00-03:00', 20),
          carga('deshecha', 'camila', '2026-12-18T10:00:00-03:00', 5, '2026-12-18T10:05:00-03:00'),
          carga('mia-ayer', 'camila', '2026-12-17T21:00:00-03:00', 8),
        ],
      };
      const ver = async (quien: any, sucursalId?: string): Promise<any> => new ProduccionService(base({ tablas }).db).ver(sucursalId, quien);
      const f = await ver(fiambreria);
      expect(f).toMatchObject({ sucursalId: ST, sucursal: 'Suc Sant Thomas', hoy: 35 });
      expect(f.productos).toEqual([
        { id: BOX, nombre: 'Combo Picada Box', grupo: 'Picadas', hay: 35, enPedidos: 4 },
        { id: XL, nombre: 'Picada ODB XL', grupo: 'Picadas', hay: 0, enPedidos: 0 },
        { id: MIGA4, nombre: 'Sandwich de Miga Clasico x4', grupo: 'Sándwiches de miga', hay: 0, enPedidos: 0 },
        { id: MIGA12, nombre: 'Sandwich de Miga Clasico x 12', grupo: 'Sándwiches de miga', hay: 0, enPedidos: 0 },
      ]);
      const puede = (r: any) => r.cargas.filter((c: any) => c.puedeDeshacer).map((c: any) => c.id);
      expect(puede(f)).toEqual(['mia-hoy']);
      expect(f.cargas.find((c: any) => c.id === 'deshecha')).toMatchObject({ deshecho: true, deshizo: 'juanpablo', cantidad: 5 });
      expect(puede(await ver(dueno, ST))).toEqual(['mia-hoy', 'de-otra', 'mia-ayer']);
      expect(await ver(dueno)).toEqual({ sucursales: [{ id: ST, nombre: 'Suc Sant Thomas' }, { id: SI, nombre: 'Suc Santa Ines' }], sucursalId: null });
    } finally { jest.useRealTimers(); }
  });

  it('si la base no contesta, lo dice', async () => {
    await expect(new ProduccionService(base({ falla: 'produccion_propia_cargas' }).db).ver(undefined, fiambreria)).rejects.toThrow('No pude leer la producción');
  });
});

/* ------------------------------------------ los permisos, con el guardia real */

describe('quién entra', () => {
  let app: INestApplication;
  let rolesHoy: string[] = [];
  const claveAntes = process.env.JWT_SECRET;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'clave-de-prueba-de-la-produccion';
    const db = { rpc: async () => ({ data: null, error: null }), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { activo: true, nombre: 'Ana', rol: rolesHoy[0], roles: rolesHoy, sucursal_id: ST }, error: null }) }) }) }) };
    const todo = new Proxy({}, { get: (_t, metodo) => (metodo === 'then' ? undefined : async () => ({})) });
    const modulo = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [ProduccionController],
      providers: [{ provide: ProduccionService, useValue: todo }],
    }).overrideProvider(SUPABASE).useValue(db).compile();
    app = modulo.createNestApplication();
    // un solo puerto y en 127.0.0.1 (ver huevos.spec.ts)
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    if (claveAntes === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = claveAntes;
  });

  let n = 0;
  const entra = async (roles: string[], metodo: 'get' | 'post', ruta: string) => {
    rolesHoy = roles; n += 1;
    const token = await app.get(JwtService).signAsync({ sub: `persona-${n}`, rol: roles[0], roles });
    const r = await (request(app.getHttpServer()) as any)[metodo](ruta).set('Authorization', `Bearer ${token}`).send(metodo === 'get' ? undefined : {});
    return r.status < 400;
  };
  const RUTAS = [['get', '/salon/produccion'], ['post', '/salon/produccion'], ['post', `/salon/produccion/${CARGA}/deshacer`]] as const;

  it.each([
    [['fiambreria'], true],
    [['op_salon', 'fiambreria'], true],
    [['administrativo'], true],
    [['administrativo', 'cajero'], true],
    [['gerente'], true],
    [['dueno'], true],
    [['op_salon'], false],
    [['cajero'], false],
    [['deposito'], false],
    [['comprador'], false],
    [['repartidor'], false],
    [['cliente'], false],
  ])('%j: %s', async (roles, puede) => {
    for (const [m, r] of RUTAS) expect([r, await entra(roles, m, r)]).toEqual([r, puede]);
  });
});
