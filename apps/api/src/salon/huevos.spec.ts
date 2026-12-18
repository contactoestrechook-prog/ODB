// LA RUTA DE LOS HUEVOS (Leandro, 1/12/2026: «entran a administración por cajón, cajón 12
// maples, administración lo pasa a fiambrería y ellos lo dividen»). Quien es solo fiambrería ve el
// stock («que tengan acceso a stock también») y recibe cualquier mercadería por la Puerta de
// depósito («fiambreria tb puede recibir cualquier tipo de mercaderia»).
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
import { cuentaDeHuevos, HUEVOS_POR_DOCENA, HUEVOS_POR_MAPLE, HUEVOS_POR_MEDIA, MAPLES_POR_CAJON, SIN_DIVIDIR } from '../../../admin/app/lib/huevos';
import { pestanasDelSalon, puedeVer } from '../../../admin/app/lib/permisos';

const ST = '5f0c1111-2222-3333-4444-000000000001';
const SI = '5f0c1111-2222-3333-4444-000000000002';
const PASE = '5f0c1111-2222-3333-4444-0000000000aa';

describe('la cuenta que se ve mientras se divide', () => {
  it('de 12 maples: 4 enteros, 2 docenas y 1 media abren 1 maple solo y quedan 7', () => {
    expect(cuentaDeHuevos(12, 0, { enteros: 4, docenas: 2, medias: 1, rotos: 0 })).toEqual({ van: 150, faltan: 0, maples: 7, sueltos: 0 });
  });

  it('primero se usan los sueltos', () => {
    expect(cuentaDeHuevos(11, 18, { ...SIN_DIVIDIR, docenas: 1, medias: 1 })).toEqual({ van: 18, faltan: 0, maples: 11, sueltos: 0 });
    expect(cuentaDeHuevos(1, 18, { enteros: 1, docenas: 1, medias: 1, rotos: 0 })).toEqual({ van: 48, faltan: 0, maples: 0, sueltos: 0 });
    expect(cuentaDeHuevos(2, 0, { ...SIN_DIVIDIR, rotos: 1 })).toEqual({ van: 1, faltan: 0, maples: 1, sueltos: 29 });
  });

  it('si no alcanzan, dice cuántos faltan', () => {
    expect(cuentaDeHuevos(1, 6, { enteros: 1, docenas: 1, medias: 0, rotos: 0 }).faltan).toBe(6);
    expect(cuentaDeHuevos(0, 0, { ...SIN_DIVIDIR, medias: 1 }).faltan).toBe(6);
  });

  it('nunca aparece ni se pierde un huevo, en ninguna combinación', () => {
    for (let m = 0; m <= 3; m += 1) for (const s of [0, 5, 29]) for (let e = 0; e <= 3; e += 1) for (let d = 0; d <= 4; d += 1) for (let h = 0; h <= 3; h += 1) for (const r of [0, 1]) {
      const c = cuentaDeHuevos(m, s, { enteros: e, docenas: d, medias: h, rotos: r });
      const hay = m * 30 + s;
      if (c.van > hay) { expect(c.faltan).toBe(c.van - hay); continue; }
      expect(c.faltan).toBe(0);
      expect(c.maples * 30 + c.sueltos).toBe(hay - c.van);
      expect(Math.min(c.maples, c.sueltos)).toBeGreaterThanOrEqual(0);
    }
  });

  it('la pantalla y la base usan las mismas medidas', () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-huevos-ruta.sql'), 'utf8');
    expect([MAPLES_POR_CAJON, HUEVOS_POR_MAPLE, HUEVOS_POR_DOCENA, HUEVOS_POR_MEDIA]).toEqual([12, 30, 12, 6]);
    expect(sql).toContain(`(p_cajones * ${MAPLES_POR_CAJON})::integer`);
    expect(sql).toContain(`check (maples = cajones * ${MAPLES_POR_CAJON})`);
    expect(sql).toContain(`v_van := p_docenas * ${HUEVOS_POR_DOCENA} + p_medias * ${HUEVOS_POR_MEDIA} + p_rotos;`);
    expect(sql).toContain(`v_abrir := ceil(greatest(v_van - v_sueltos, 0) / ${HUEVOS_POR_MAPLE}.0)::integer;`);
  });
});

describe('dónde está cada cosa', () => {
  it.each([
    // «Producción» (18/12/2026): fiambrería, administración, el gerente y los dueños
    [['fiambreria'], ['armar', 'entregar', 'armados', 'huevos', 'produccion', 'stock', 'puerta']],
    [['op_salon', 'fiambreria'], ['armar', 'entregar', 'armados', 'huevos', 'produccion', 'stock', 'puerta']],
    [['op_salon'], ['armar', 'stock', 'puerta']],
    [['deposito'], ['armar', 'stock', 'puerta']],
    [['cajero', 'op_salon'], ['armar', 'stock', 'puerta']],
    [['administrativo', 'cajero'], ['armar', 'produccion', 'stock', 'puerta']],
    [['gerente'], ['armar', 'produccion', 'stock', 'puerta']],
    [['dueno'], ['armar', 'produccion', 'stock', 'puerta']],
  ])('en Salón, %j ve %j', (roles, pestanas) => { expect(pestanasDelSalon(roles)).toEqual(pestanas); });

  it('la pantalla para pasarlos (/huevos): administración, gerente y dueños; nadie más', () => {
    for (const r of [['administrativo', 'cajero'], ['administrativo'], ['gerente'], ['dueno']]) expect([r, puedeVer(r, '/huevos')]).toEqual([r, true]);
    for (const r of [['fiambreria'], ['op_salon'], ['cajero'], ['deposito'], ['comprador'], ['repartidor']]) expect([r, puedeVer(r, '/huevos')]).toEqual([r, false]);
  });
});

/* ------------------------------------------------------------ el servicio */

type Opciones = { gente?: (string | null)[]; rpc?: Record<string, any>; tablas?: Record<string, any[]>; pase?: any; falla?: string };
function base({ gente = [ST], rpc = {}, tablas = {}, pase = null, falla = '' }: Opciones = {}) {
  const llamadas: [string, any][] = [];
  const avisos: any[] = [];
  const db: any = {
    rpc: async (nombre: string, args: any) => { llamadas.push([nombre, args]); return rpc[nombre] ?? { data: 0, error: null }; },
    from: (tabla: string) => {
      let pedido = '';
      const datos = () => {
        if (falla === tabla) return { data: null, error: { message: 'no contesta' } };
        if (tabla === 'sucursales') return { data: [{ id: ST, nombre: 'Suc Sant Thomas', caja_modo_prueba: true }, { id: SI, nombre: 'Suc Santa Ines', caja_modo_prueba: false }], error: null };
        if (tabla === 'usuarios') return { data: gente.map((sucursal_id) => ({ sucursal_id })), error: null };
        return { data: tablas[`${tabla}:${pedido}`] ?? tablas[tabla] ?? [], error: null };
      };
      const q: any = { then: (ok: any, mal: any) => Promise.resolve(datos()).then(ok, mal) };
      for (const m of ['select', 'eq', 'order', 'overlaps', 'not']) q[m] = () => q;
      q.is = (campo: string) => { if (campo === 'recibidos') pedido = 'porRecibir'; return q; };
      q.gte = () => { pedido = 'hoy'; return q; };
      q.limit = () => q;
      q.insert = async (fila: any) => { avisos.push(fila); return falla === 'aviso' ? { error: { message: 'no se pudo' } } : { error: null }; };
      q.maybeSingle = async () => (falla === tabla ? { data: null, error: { message: 'no contesta' } } : { data: pase, error: null });
      return q;
    },
  };
  return { db, llamadas, avisos };
}
const fiambreria = { sub: 'camila', rol: 'fiambreria' };
const administracion = { sub: 'anabella', rol: 'administrativo' };
const dueno = { sub: 'jefe', rol: 'dueno' };
const elPase = { id: PASE, sucursal_id: ST, cajones: '1', maples: 12, pasado_por: 'anabella' };

describe('1. administración pasa', () => {
  it('a la única sucursal que tiene fiambrería, sin preguntar', async () => {
    const { db, llamadas } = base({ rpc: { pasar_huevos: { data: 'p1', error: null } } });
    await expect(new HuevosService(db).pasar({ cajones: 1.5 }, administracion)).resolves.toEqual({ id: 'p1' });
    expect(llamadas).toEqual([['pasar_huevos', { p_sucursal: ST, p_usuario: 'anabella', p_cajones: 1.5 }]]);
  });

  it('a una sucursal donde nadie los puede recibir, no', async () => {
    const { db, llamadas } = base();
    await expect(new HuevosService(db).pasar({ sucursalId: SI, cajones: 1 }, administracion)).rejects.toThrow('no hay nadie de fiambrería');
    await expect(new HuevosService(base({ gente: [] }).db).pasar({ cajones: 1 }, administracion)).rejects.toThrow('No hay nadie de fiambrería');
    expect(llamadas).toEqual([]);
  });

  it('con fiambrería en las dos, hay que elegir', async () => {
    for (const gente of [[ST, SI], [null]]) {
      const { db, llamadas } = base({ gente });
      const s = new HuevosService(db);
      await expect(s.pasar({ cajones: 1 }, administracion)).rejects.toThrow('Elegí la sucursal');
      expect(await s.ver(undefined, dueno)).toEqual({ sucursales: [{ id: ST, nombre: 'Suc Sant Thomas' }, { id: SI, nombre: 'Suc Santa Ines' }], sucursalId: null });
      expect(llamadas).toEqual([]);
    }
  });
});

describe('2. fiambrería recibe', () => {
  it('si llegaron todos, no molesta a nadie', async () => {
    const { db, llamadas, avisos } = base({ pase: elPase });
    await expect(new HuevosService(db).recibir(PASE, { recibidos: 12 }, fiambreria)).resolves.toEqual({ ok: true, faltan: 0 });
    expect(llamadas).toEqual([['recibir_huevos', { p_pase: PASE, p_usuario: 'camila', p_recibidos: 12 }]]);
    expect(avisos).toEqual([]);
  });

  it('si faltan, se entera quien los pasó; y aunque el aviso falle, lo recibido queda', async () => {
    const { db, avisos } = base({ pase: elPase });
    await expect(new HuevosService(db).recibir(PASE, { recibidos: 11 }, fiambreria)).resolves.toEqual({ ok: true, faltan: 1 });
    expect(avisos).toEqual([{ para_usuario: 'anabella', tipo: 'huevos', titulo: 'Huevos: falta 1 maple', detalle: 'Pasaste 12 maples a fiambrería.\nRecibieron 11 maples.', referencia: { link: '/huevos' } }]);
    const roto = new HuevosService(base({ pase: elPase, falla: 'aviso' }).db);
    jest.spyOn((roto as any).log, 'warn').mockImplementation(() => undefined);
    await expect(roto.recibir(PASE, { recibidos: 0 }, fiambreria)).resolves.toEqual({ ok: true, faltan: 12 });
  });

  it('lo de otra sucursal, sin decir cuántos o inventado, no', async () => {
    const otra = base({ pase: { ...elPase, sucursal_id: SI } });
    await expect(new HuevosService(otra.db).recibir(PASE, { recibidos: 12 }, fiambreria)).rejects.toThrow('otra sucursal');
    const { db, llamadas } = base({ pase: elPase });
    const s = new HuevosService(db);
    await expect(s.recibir(PASE, {}, fiambreria)).rejects.toThrow('cuántos maples llegaron');
    await expect(s.recibir(PASE, { recibidos: 2.5 }, fiambreria)).rejects.toThrow('Revisá la cantidad');
    await expect(s.recibir('cualquiera', { recibidos: 1 }, fiambreria)).rejects.toThrow('No encontré');
    await expect(new HuevosService(base().db).recibir(PASE, { recibidos: 1 }, fiambreria)).rejects.toThrow('No encontré ese pase');
    expect([...llamadas, ...otra.llamadas]).toEqual([]);
  });
});

describe('3. fiambrería divide', () => {
  it('en su sucursal, y los maples que se abren los calcula la base', async () => {
    const { db, llamadas } = base({ rpc: { dividir_huevos: { data: 'd1', error: null } } });
    const s = new HuevosService(db);
    await expect(s.dividir({ enteros: 4, docenas: 2, medias: 1 }, fiambreria)).resolves.toEqual({ id: 'd1' });
    expect(llamadas).toEqual([['dividir_huevos', { p_sucursal: ST, p_usuario: 'camila', p_enteros: 4, p_docenas: 2, p_medias: 1, p_rotos: 0 }]]);
    await expect(s.dividir({ sucursalId: SI, docenas: 1 }, fiambreria)).rejects.toThrow('no es la tuya');
    for (const malo of [{ enteros: 0.5 }, { docenas: -1 }, { medias: 'muchas' as any }, { rotos: Number.NaN }]) await expect(s.dividir(malo, fiambreria)).rejects.toThrow('Revisá la cantidad');
    expect(llamadas).toHaveLength(1);
  });

  it('si no se puede leer dónde trabaja, no se abre a todas', async () => {
    const { db, llamadas } = base({ falla: 'usuarios' });
    await expect(new HuevosService(db).dividir({ sucursalId: SI, docenas: 1 }, fiambreria)).rejects.toThrow('Probá de nuevo');
    expect(llamadas).toEqual([]);
  });
});

describe('lo que ve cada uno', () => {
  it('los pases, lo dividido, lo que queda, y deshacer solo lo que corresponde', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-12-01T15:00:00-03:00'), doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const pase = (id: string, x: any = {}) => ({ id, cajones: '1', maples: 12, recibidos: null, pasado_en: '2026-12-01T09:00:00-03:00', recibido_en: null, recibido_por: null, anulado_en: null, paso: { nombre: 'Anabella' }, recibio: null, ...x });
      const recibido = (id: string, por: string, en: string) => pase(id, { recibidos: 11, recibido_por: por, recibido_en: en, recibio: { nombre: por } });
      const division = (id: string, usuario_id: string, creado_en: string, anulado_en: string | null = null) => ({ id, enteros: 1, docenas: 2, medias: 1, rotos: 0, creado_en, anulado_en, usuario_id, usuario: { nombre: usuario_id } });
      const tablas = {
        'huevos_pases:porRecibir': [pase('pendiente')],
        'huevos_pases:hoy': [{ recibidos: 11 }, { recibidos: 6 }],
        huevos_pases: [pase('pendiente'), recibido('mio-hoy', 'camila', '2026-12-01T10:00:00-03:00'), recibido('mio-ayer', 'camila', '2026-11-30T22:30:00-03:00'), recibido('de-otra', 'yesica', '2026-12-01T10:00:00-03:00'), pase('anulado', { anulado_en: '2026-12-01T09:30:00-03:00' })],
        'huevos_fraccionados:hoy': [{ enteros: 4, docenas: 2, medias: 1, rotos: 0 }, { enteros: 0, docenas: 3, medias: 0, rotos: 2 }],
        huevos_fraccionados: [division('mia-hoy', 'camila', '2026-12-01T11:00:00-03:00'), division('de-otra', 'yesica', '2026-12-01T11:00:00-03:00'), division('mia-ayer', 'camila', '2026-11-30T22:30:00-03:00'), division('deshecha', 'camila', '2026-12-01T08:00:00-03:00', '2026-12-01T08:01:00-03:00')],
      };
      const rpc = { huevos_maples: { data: 7, error: null }, huevos_sueltos: { data: 18, error: null } };
      const ver = async (quien: any): Promise<any> => new HuevosService(base({ tablas, rpc }).db).ver(undefined, quien);
      const puede = (r: any) => ({
        anular: r.pases.filter((p: any) => p.puedeAnular).map((p: any) => p.id),
        recepcion: r.pases.filter((p: any) => p.puedeDeshacer).map((p: any) => p.id),
        division: r.divisiones.filter((d: any) => d.puedeDeshacer).map((d: any) => d.id),
      });
      const f = await ver(fiambreria);
      expect(f).toMatchObject({ sucursal: 'Suc Sant Thomas', mueveStock: false, maples: 7, sueltos: 18, hoy: { recibidos: 17, enteros: 4, docenas: 5, medias: 1, rotos: 2 } });
      expect(f.porRecibir.map((p: any) => p.id)).toEqual(['pendiente']);
      expect(puede(f)).toEqual({ anular: [], recepcion: ['mio-hoy'], division: ['mia-hoy'] });
      expect(puede(await ver(administracion))).toEqual({ anular: ['pendiente'], recepcion: [], division: [] });
      expect(puede(await ver(dueno))).toEqual({ anular: ['pendiente'], recepcion: ['mio-hoy', 'mio-ayer', 'de-otra'], division: ['mia-hoy', 'de-otra', 'mia-ayer'] });
    } finally { jest.useRealTimers(); }
  });

  it('lo que frena la base se entiende, y un error técnico no se muestra', async () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-huevos-ruta.sql'), 'utf8');
    const mensajes = [...sql.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1].replace('%', '6'));
    expect(mensajes.length).toBeGreaterThan(20);
    for (const m of mensajes) expect(porQueNoSePudo(m)).toBe(m);
    expect(porQueNoSePudo('Stock insuficiente: la operación dejaría -42 unidades')).toMatch(/^No alcanza el stock/);
    expect(porQueNoSePudo('relation "huevos_pases" does not exist')).toBe('No se pudo guardar. Probá de nuevo.');
    const s = new HuevosService(base({ rpc: { anular_pase_huevos: { data: null, error: { message: 'Ese pase ya lo recibió fiambrería: no se puede anular' } } } }).db);
    await expect(s.anularPase(PASE, administracion)).rejects.toThrow('no se puede anular');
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
    // un solo puerto y en 127.0.0.1: si no, supertest abre uno por pedido en todas las direcciones y
    // puede contestarle otro programa que tenga ese número en 127.0.0.1 (medido: 6 de 1.600 pedidos)
    await app.listen(0, '127.0.0.1');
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

  const STOCK = [['patch', '/salon/ubicacion'], ['patch', '/salon/ubicacion/categoria'], ['get', '/salon/lugares'], ['get', '/salon/sin-lugar']] as const;
  const PUERTA = [['post', '/salon/ingresos'], ['get', '/salon/ingresos']] as const;
  const STOCK_Y_PUERTA = [...STOCK, ...PUERTA];
  const VER = [['get', '/salon/huevos']] as const;
  const PASAR = [['post', '/salon/huevos/pases'], ['post', `/salon/huevos/pases/${PASE}/anular`]] as const;
  const RECIBIR_Y_DIVIDIR = [['post', `/salon/huevos/pases/${PASE}/recibir`], ['post', '/salon/huevos']] as const;
  const DESHACER = [['post', `/salon/huevos/pases/${PASE}/deshacer`], ['post', `/salon/huevos/${PASE}/deshacer`]] as const;
  const HUEVOS = [...VER, ...RECIBIR_Y_DIVIDIR, ...DESHACER];
  // lo que fiambrería necesita para armar y para su ventana
  const ARMAR = [['get', '/salon/pedidos'], ['post', '/salon/pedidos/x/carro'], ['post', '/salon/pedidos/x/falta'], ['post', '/salon/pedidos/x/terminar'], ['post', '/salon/pedidos/x/devolver'], ['get', '/salon/stock?q=queso'], ['get', '/salon/fiambreria'], ['post', '/salon/fiambreria/x/preparo'], ['post', '/salon/fiambreria/x/falta']] as const;

  it('solo fiambrería: huevos, armado, stock y recibir mercadería; confirmarla con la factura, no', async () => {
    for (const [m, r] of [...HUEVOS, ...ARMAR, ...STOCK_Y_PUERTA]) expect([r, await entra(['fiambreria'], m, r)]).toEqual([r, true]);
    for (const r of [`/salon/ingresos/${PASE}/confirmar`, `/salon/ingresos/${PASE}/rechazar`]) expect([r, await entra(['fiambreria'], 'post', r)]).toEqual([r, false]);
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

  it('cada paso de los huevos lo hace quien corresponde', async () => {
    //                        ver, pasar, recibir y dividir, deshacer
    const PUEDE: [string[], boolean[]][] = [
      [['administrativo', 'cajero'], [true, true, false, false]],
      [['administrativo'], [true, true, false, false]],
      [['fiambreria'], [true, false, true, true]],
      [['op_salon', 'fiambreria'], [true, false, true, true]],
      [['gerente'], [true, true, false, true]],
      [['dueno'], [true, true, false, true]],
      [['cajero'], [false, false, false, false]],
      [['op_salon'], [false, false, false, false]],
      [['deposito'], [false, false, false, false]],
      [['comprador'], [false, false, false, false]],
      [['repartidor'], [false, false, false, false]],
      [['cliente'], [false, false, false, false]],
    ];
    for (const [roles, esperado] of PUEDE) {
      for (const [i, grupo] of [VER, PASAR, RECIBIR_Y_DIVIDIR, DESHACER].entries()) {
        for (const [m, r] of grupo) expect([roles, r, await entra(roles, m, r)]).toEqual([roles, r, esperado[i]]);
      }
    }
  });
});
