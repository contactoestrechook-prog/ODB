// LOS HUEVOS, EN FIAMBRERÍA, Y LO QUE FIAMBRERÍA YA NO TIENE (Leandro, 1/12/2026: «Sí [sacale
// Stock y ubicación y Puerta de depósito], falta todo el fraccionamiento de huevos»).
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module';
import { SUPABASE } from '../supabase.provider';
import { HuevosController } from './huevos.controller';
import { HuevosService, porQueNoSePudo } from './huevos.service';
import { SalonController } from './salon.controller';
import { SalonService } from './salon.service';
import { cuentaDeHuevos, HUEVOS_POR_DOCENA, HUEVOS_POR_MAPLE, HUEVOS_POR_MEDIA, MAPLES_POR_CAJON, sePuedeAnotar } from '../../../admin/app/lib/huevos';
import { pestanasDelSalon } from '../../../admin/app/lib/permisos';

const ST = '5f0c1111-2222-3333-4444-000000000001';
const SI = '5f0c1111-2222-3333-4444-000000000002';

describe('la cuenta que se ve mientras se carga', () => {
  it('1 maple son 2 docenas y 1 media, justo', () => {
    expect(cuentaDeHuevos(0, { maples: 1, docenas: 2, medias: 1, rotos: 0 })).toEqual({ hay: 30, van: 30, quedan: 0 });
  });

  it('cuenta los sueltos de antes y los rotos; si faltan, no deja anotar', () => {
    expect(cuentaDeHuevos(4, { maples: 1, docenas: 2, medias: 1, rotos: 1 }).quedan).toBe(3);
    expect(sePuedeAnotar(0, { maples: 1, docenas: 3, medias: 0, rotos: 0 })).toBe(false);
    expect(sePuedeAnotar(6, { maples: 1, docenas: 3, medias: 0, rotos: 0 })).toBe(true);
    expect(sePuedeAnotar(50, { maples: 0, docenas: 0, medias: 0, rotos: 0 })).toBe(false);
  });

  it('la pantalla y la base usan las mismas medidas', () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-huevos-fiambreria.sql'), 'utf8');
    expect([MAPLES_POR_CAJON, HUEVOS_POR_MAPLE, HUEVOS_POR_DOCENA, HUEVOS_POR_MEDIA]).toEqual([12, 30, 12, 6]);
    expect(sql).toContain(`(p_cajones * ${MAPLES_POR_CAJON})::integer`);
    expect(sql).toContain(`maples * ${HUEVOS_POR_MAPLE} - docenas * ${HUEVOS_POR_DOCENA} - medias * ${HUEVOS_POR_MEDIA} - rotos`);
    expect(sql).toContain(`p_maples * ${HUEVOS_POR_MAPLE} - p_docenas * ${HUEVOS_POR_DOCENA} - p_medias * ${HUEVOS_POR_MEDIA} - p_rotos`);
  });
});

describe('las pestañas de Salón', () => {
  it.each([
    [['fiambreria'], ['armar', 'huevos']],
    [['op_salon', 'fiambreria'], ['armar', 'huevos', 'stock', 'puerta']],
    [['op_salon'], ['armar', 'stock', 'puerta']],
    [['deposito'], ['armar', 'stock', 'puerta']],
    [['cajero', 'op_salon'], ['armar', 'stock', 'puerta']],
    [['administrativo', 'cajero'], ['armar', 'stock', 'puerta']],
    [['gerente'], ['armar', 'huevos', 'stock', 'puerta']],
    [['dueno'], ['armar', 'huevos', 'stock', 'puerta']],
  ])('%j ve %j', (roles, pestanas) => { expect(pestanasDelSalon(roles)).toEqual(pestanas); });
});

/* ------------------------------------------------------------ el servicio */

function base({ propia = ST as string | null, rpc = {} as Record<string, any>, filas = [] as any[], hoy = [] as any[], fallaFicha = false } = {}) {
  const llamadas: [string, any][] = [];
  const db: any = {
    rpc: async (nombre: string, args: any) => { llamadas.push([nombre, args]); return rpc[nombre] ?? { data: 0, error: null }; },
    from: (tabla: string) => {
      let resultado: any = { data: [], error: null };
      const q: any = { then: (ok: any, mal: any) => Promise.resolve(resultado).then(ok, mal) };
      for (const m of ['eq', 'order', 'is']) q[m] = () => q;
      q.limit = () => { resultado = { data: filas, error: null }; return q; };
      q.gte = () => { resultado = { data: hoy, error: null }; return q; };
      q.select = () => {
        if (tabla === 'sucursales') resultado = { data: [{ id: ST, nombre: 'Suc Sant Thomas', caja_modo_prueba: true }, { id: SI, nombre: 'Suc Santa Ines', caja_modo_prueba: false }], error: null };
        return q;
      };
      q.maybeSingle = async () => (fallaFicha ? { data: null, error: { message: 'no contesta' } } : { data: { sucursal_id: propia }, error: null });
      return q;
    },
  };
  return { db, llamadas };
}
const fiambrera = { sub: 'ana', rol: 'fiambreria' };

describe('el servicio', () => {
  it('con sucursal fija anota en la suya, y en otra no puede', async () => {
    const { db, llamadas } = base({ rpc: { anotar_huevos: { data: 'id-1', error: null } } });
    const s = new HuevosService(db);
    await expect(s.anotar({ paso: 'maple', maples: 1, docenas: 2, medias: 1 }, fiambrera)).resolves.toEqual({ id: 'id-1' });
    expect(llamadas).toEqual([['anotar_huevos', { p_sucursal: ST, p_usuario: 'ana', p_paso: 'maple', p_cajones: 0, p_maples: 1, p_docenas: 2, p_medias: 1, p_rotos: 0 }]]);
    await expect(s.anotar({ sucursalId: SI, paso: 'cajon', cajones: 1 }, fiambrera)).rejects.toThrow('no es la tuya');
    await expect(s.ver(SI, fiambrera)).rejects.toThrow('no es la tuya');
    expect(llamadas).toHaveLength(1);
  });

  it('sin sucursal fija (o el dueño) tiene que elegirla: no se adivina', async () => {
    const { db, llamadas } = base({ propia: null });
    const s = new HuevosService(db);
    expect(await s.ver(undefined, fiambrera)).toEqual({ sucursales: [{ id: ST, nombre: 'Suc Sant Thomas' }, { id: SI, nombre: 'Suc Santa Ines' }], sucursalId: null });
    await expect(s.anotar({ paso: 'cajon', cajones: 1 }, fiambrera)).rejects.toThrow('Elegí la sucursal');
    expect(await s.ver(undefined, { sub: 'jefe', rol: 'dueno' })).toMatchObject({ sucursalId: null });
    expect(llamadas).toEqual([]);
  });

  it('si no se puede leer su sucursal, no se abre a todas', async () => {
    const { db, llamadas } = base({ fallaFicha: true });
    await expect(new HuevosService(db).anotar({ sucursalId: SI, paso: 'cajon', cajones: 1 }, fiambrera)).rejects.toThrow('Probá de nuevo');
    expect(llamadas).toEqual([]);
  });

  it('medio cajón sí; medio maple, texto o negativos, no llegan a la base', async () => {
    const { db, llamadas } = base();
    const s = new HuevosService(db);
    await s.anotar({ paso: 'cajon', cajones: 0.5 }, fiambrera);
    for (const malo of [{ maples: 0.5 }, { docenas: -1 }, { medias: 'muchas' as any }, { rotos: Number.NaN }]) {
      await expect(s.anotar({ paso: 'maple', ...malo }, fiambrera)).rejects.toThrow('Revisá la cantidad');
    }
    await expect(s.anotar({ paso: 'otra-cosa' }, fiambrera)).rejects.toThrow('No entendí');
    expect(llamadas.map(([, a]) => a.p_cajones)).toEqual([0.5]);
  });

  it('dice si mueve stock, suma lo de hoy y deja deshacer solo lo que corresponde', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-12-01T15:00:00-03:00'), doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const fila = (id: string, usuario_id: string, creado_en: string, anulado_en: string | null = null) => ({ id, paso: 'maple', cajones: '0', maples: 1, docenas: 2, medias: 1, rotos: 0, creado_en, anulado_en, usuario_id, usuario: { nombre: usuario_id } });
      const { db } = base({
        filas: [fila('mia-hoy', 'ana', '2026-12-01T10:00:00-03:00'), fila('de-otra', 'beto', '2026-12-01T09:00:00-03:00'), fila('mia-ayer', 'ana', '2026-11-30T22:30:00-03:00'), fila('deshecha', 'ana', '2026-12-01T08:00:00-03:00', '2026-12-01T08:01:00-03:00')],
        hoy: [{ paso: 'cajon', cajones: '1.5', maples: 18, docenas: 0, medias: 0, rotos: 0 }, { paso: 'maple', cajones: '0', maples: 2, docenas: 3, medias: 2, rotos: 1 }],
        rpc: { huevos_sueltos: { data: 11, error: null } },
      });
      const r: any = await new HuevosService(db).ver(undefined, fiambrera);
      expect(r).toMatchObject({ sucursal: 'Suc Sant Thomas', mueveStock: false, sueltos: 11, hoy: { cajones: 1.5, maples: 2, docenas: 3, medias: 2, rotos: 1 } });
      expect(r.ultimos.map((u: any) => [u.id, u.puedeDeshacer])).toEqual([['mia-hoy', true], ['de-otra', false], ['mia-ayer', false], ['deshecha', false]]);
      const jefe: any = await new HuevosService(db).ver(SI, { sub: 'jefe', rol: 'dueno' });
      expect(jefe.mueveStock).toBe(true);
      expect(jefe.ultimos.map((u: any) => u.puedeDeshacer)).toEqual([true, true, true, false]);
    } finally { jest.useRealTimers(); }
  });

  it('lo que frena la base se entiende, y un error técnico no se muestra', async () => {
    expect(porQueNoSePudo('Faltan 6 huevos: abrí otro maple o armá menos')).toBe('Faltan 6 huevos: abrí otro maple o armá menos');
    expect(porQueNoSePudo('Stock insuficiente: la operación dejaría -42 unidades')).toMatch(/^No alcanza el stock/);
    expect(porQueNoSePudo('relation "huevos_fraccionados" does not exist')).toBe('No se pudo guardar. Probá de nuevo.');
    const { db } = base({ rpc: { deshacer_huevos: { data: null, error: { message: 'Es de otro día: la deshace el dueño' } } } });
    const s = new HuevosService(db);
    await expect(s.deshacer(ST, fiambrera)).rejects.toThrow('la deshace el dueño');
    await expect(s.deshacer('cualquiera', fiambrera)).rejects.toThrow('No encontré');
  });
});

/* ------------------------------------------ los permisos, con el guardia real */

describe('quién entra a cada cosa', () => {
  let app: INestApplication;
  let rolesHoy: string[] = [];
  const claveAntes = process.env.JWT_SECRET;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'clave-de-prueba-de-los-huevos';
    const db = { rpc: async () => ({ data: null, error: null }), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { activo: true, nombre: 'Ana', rol: rolesHoy[0], roles: rolesHoy, sucursal_id: ST }, error: null }) }) }) }) };
    const todo = new Proxy({}, { get: (_t, metodo) => (metodo === 'then' ? undefined : async () => ({})) });
    const modulo = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [SalonController, HuevosController],
      providers: [{ provide: SalonService, useValue: todo }, { provide: HuevosService, useValue: todo }],
    }).overrideProvider(SUPABASE).useValue(db).compile();
    app = modulo.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    if (claveAntes === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = claveAntes;
  });

  let n = 0;
  const entra = async (roles: string[], metodo: 'get' | 'post' | 'patch', ruta: string) => {
    rolesHoy = roles; n += 1;
    const token = await app.get(JwtService).signAsync({ sub: `persona-${n}`, rol: roles[0], roles });
    const r = await (request(app.getHttpServer()) as any)[metodo](ruta).set('Authorization', `Bearer ${token}`).send(metodo === 'get' ? undefined : {});
    return r.status < 400;
  };

  const STOCK_Y_PUERTA = [['patch', '/salon/ubicacion'], ['patch', '/salon/ubicacion/categoria'], ['get', '/salon/lugares'], ['get', '/salon/sin-lugar'], ['post', '/salon/ingresos'], ['get', '/salon/ingresos']] as const;
  const HUEVOS = [['get', '/salon/huevos'], ['post', '/salon/huevos'], ['post', `/salon/huevos/${ST}/deshacer`]] as const;
  // lo que fiambrería necesita para armar y para su ventana
  const ARMAR = [['get', '/salon/pedidos'], ['post', '/salon/pedidos/x/carro'], ['post', '/salon/pedidos/x/falta'], ['post', '/salon/pedidos/x/terminar'], ['post', '/salon/pedidos/x/devolver'], ['get', '/salon/stock?q=queso'], ['get', '/salon/fiambreria'], ['post', '/salon/fiambreria/x/preparo'], ['post', '/salon/fiambreria/x/falta']] as const;

  it('solo fiambrería: los huevos y el armado sí; Stock y Puerta, no', async () => {
    for (const [m, r] of [...HUEVOS, ...ARMAR]) expect([r, await entra(['fiambreria'], m, r)]).toEqual([r, true]);
    for (const [m, r] of STOCK_Y_PUERTA) expect([r, await entra(['fiambreria'], m, r)]).toEqual([r, false]);
  });

  it('quien además es op salón (Belén, Sabrina) conserva todo', async () => {
    for (const [m, r] of [...HUEVOS, ...ARMAR, ...STOCK_Y_PUERTA]) expect([r, await entra(['op_salon', 'fiambreria'], m, r)]).toEqual([r, true]);
  });

  it('los demás siguen entrando a lo mismo que antes en Stock y Puerta', async () => {
    // [ubicacion, ubicacion/categoria, lugares, sin-lugar, cargar ingreso, ver ingresos]
    const ANTES: Record<string, boolean[]> = {
      op_salon: [true, true, true, true, true, true],
      deposito: [true, true, true, true, true, true],
      administrativo: [true, true, true, true, true, true],
      cajero: [false, false, true, true, false, false],
      comprador: [false, false, false, false, false, true],
      repartidor: [false, false, false, false, false, false],
      gerente: [true, true, true, true, true, true],
      dueno: [true, true, true, true, true, true],
    };
    for (const [rol, esperado] of Object.entries(ANTES)) {
      const puede: boolean[] = [];
      for (const [m, r] of STOCK_Y_PUERTA) puede.push(await entra([rol], m, r));
      expect([rol, puede]).toEqual([rol, esperado]);
    }
  });

  it('los huevos son de fiambrería: del resto, solo el gerente y el dueño', async () => {
    for (const rol of ['gerente', 'dueno']) for (const [m, r] of HUEVOS) expect([rol, r, await entra([rol], m, r)]).toEqual([rol, r, true]);
    for (const rol of ['cajero', 'op_salon', 'deposito', 'administrativo', 'comprador', 'repartidor', 'cliente']) {
      for (const [m, r] of HUEVOS) expect([rol, r, await entra([rol], m, r)]).toEqual([rol, r, false]);
    }
  });
});
