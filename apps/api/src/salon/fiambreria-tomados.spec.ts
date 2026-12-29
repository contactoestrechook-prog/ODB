import { parteDe } from '../../../admin/app/lib/cocina';
import { ROLES } from '../auth/decorators';
import { SalonController } from './salon.controller';
import { SalonService } from './salon.service';

// Leandro, 29/12/2026, con la foto del tablero en cero: «los pedidos están en la base pero se me borró
// todo de acá». A las 15:45 tocaron «Lo preparo» en tres picadas para el 31 y no quedaron en ningún lado.
const iso = (s: string) => new Date(`${s}:00-03:00`).toISOString();
const fiambre = { producto_id: 'box', cantidad: 1, producto: { sku: 'P', nombre: 'Combo Picada Box', categoria: { nombre: 'Fiambres' } } };
const bebida = { producto_id: 'coca', cantidad: 2, producto: { sku: 'C', nombre: 'Coca', categoria: { nombre: 'Gaseosas' } } };
const base = { canal: 'pickup', estado: 'recibido', items: [fiambre], fiambreria_por: 'yo', asignado_a: null, entrega_fecha: null };
const PEDIDOS = [
  { ...base, id: 'para-el-31', creado_en: iso('2026-12-28T13:40'), fiambreria_en: iso('2026-12-29T15:45'), entrega_fecha: '2026-12-31' },
  { ...base, id: 'lo-arma-otra', creado_en: iso('2026-12-29T11:27'), fiambreria_en: iso('2026-12-29T15:45'), entrega_fecha: '2026-12-31', asignado_a: 'belen', estado: 'en_preparacion' },
  { ...base, id: 'de-hoy', creado_en: iso('2026-12-29T12:19'), fiambreria_en: iso('2026-12-29T12:22'), asignado_a: 'mati', items: [fiambre, bebida] },
  { ...base, id: 'viejo', creado_en: iso('2026-12-22T10:00'), fiambreria_en: iso('2026-12-22T10:05') },
  { ...base, id: 'asignado-a-mi', creado_en: iso('2026-12-29T10:00'), fiambreria_en: iso('2026-12-29T10:05'), asignado_a: 'yo' },
  { ...base, id: 'bebidas', creado_en: iso('2026-12-29T10:00'), fiambreria_en: iso('2026-12-29T10:05'), items: [bebida] },
];

function armar(historial: any[] = [], uno: any = null) {
  const puestos: any[] = [];
  const filtros: string[] = [];
  const db: any = { from: (tabla: string) => {
    const q: any = {
      select: () => q, in: () => q, eq: () => q, not: () => q, order: () => q, or: (x: string) => { filtros.push(x); return q; },
      insert: (x: any) => { puestos.push(x); return Promise.resolve({ error: null }); },
      maybeSingle: async () => ({ data: tabla === 'usuarios' ? { sucursal_id: 'st' } : uno, error: null }),
      then: (ok: any) => ok({ data: tabla === 'pedidos' ? PEDIDOS : tabla === 'usuarios' ? [{ id: 'mati', nombre: 'Mati' }] : tabla === 'pedidos_historial' ? historial : [], error: null }),
    };
    return q;
  } };
  return { s: new SalonService(db, {} as any, {} as any, {} as any), puestos, filtros };
}
const yo = { sub: 'yo', rol: 'fiambreria', roles: ['fiambreria'] };
const alas = (h: string) => jest.useFakeTimers({ now: Date.parse(`${h}:00-03:00`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
const partes = async (s: SalonService) => Object.fromEntries((await s.fiambreriaTomados(yo)).map((p) => [p.id, parteDe({ ...p, items: p.items.map((i) => ({ ...i, enCarro: 0 })) } as any, Date.now())]));
afterEach(() => jest.useRealTimers());

it('lo que tomé está en el tablero, y lo asignado a mí no se repite', async () => {
  alas('2026-12-29T16:00');
  expect(await partes(armar().s)).toEqual({ 'para-el-31': 'adelante', 'lo-arma-otra': 'adelante', 'de-hoy': 'preparando', viejo: 'viejo' });
});

it('el 31 pasa solo a «Para hacer»', async () => {
  alas('2026-12-31T08:00');
  expect(await partes(armar().s)).toMatchObject({ 'para-el-31': 'hacer', 'lo-arma-otra': 'hacer' });
});

it('trae sólo lo de fiambrería, cuánto más tiene y quién lo arma', async () => {
  alas('2026-12-29T16:00');
  const p = (await armar().s.fiambreriaTomados(yo)).find((x) => x.id === 'de-hoy')!;
  expect([p.items.map((i) => i.nombre), p.otros, p.armaNombre]).toEqual([['Combo Picada Box'], 1, 'Mati']);
});

it('«Listo» manda la última marca: listo, y si lo deshizo, no', async () => {
  alas('2026-12-29T16:00');
  const lista = { pedido_id: 'de-hoy', evento: 'fiambreria_lista', creado_en: iso('2026-12-29T15:00') };
  const no = { pedido_id: 'de-hoy', evento: 'fiambreria_no_lista', creado_en: iso('2026-12-29T15:10') };
  const ver = async (h: any[]) => (await armar(h).s.fiambreriaTomados(yo)).find((p) => p.id === 'de-hoy')!.listaEn;
  expect(await ver([lista])).toBe(lista.creado_en);
  expect(await ver([lista, no])).toBeNull();
});

it('lo ve toda la fiambrería de la sucursal, y dice quién lo tomó', async () => {
  alas('2026-12-29T16:00');
  const { s, filtros } = armar();
  const deOtra = await s.fiambreriaTomados({ ...yo, sub: 'mati' });
  expect(deOtra.map((p) => p.id)).toContain('para-el-31');
  expect(deOtra.find((p) => p.id === 'para-el-31')!.tomoNombre).toBe('Otra persona');
  expect((await s.fiambreriaTomados(yo)).every((p) => p.tomoNombre === null)).toBe(true);
  expect(filtros[0]).toBe('sucursal_id.eq.st,sucursal_id.is.null');
});

it('«Listo» se guarda, también si lo tomó otra; el de otra sucursal, el que nadie tomó o el cerrado, no', async () => {
  const mio = armar([], { id: 'x', estado: 'recibido', fiambreria_por: 'yo' });
  await mio.s.fiambreriaLista('x', false, yo);
  expect(mio.puestos).toEqual([expect.objectContaining({ pedido_id: 'x', evento: 'fiambreria_lista', usuario_id: 'yo' })]);
  const deOtra = armar([], { id: 'x', estado: 'recibido', fiambreria_por: 'otra', sucursal_id: 'st' });
  await deOtra.s.fiambreriaLista('x', false, yo);
  expect(deOtra.puestos).toHaveLength(1);
  const ajeno = armar([], { id: 'x', estado: 'recibido', fiambreria_por: 'otra', sucursal_id: 'si' });
  await expect(ajeno.s.fiambreriaLista('x', false, yo)).rejects.toThrow('otra sucursal');
  const libre = armar([], { id: 'x', estado: 'recibido', fiambreria_por: null });
  await expect(libre.s.fiambreriaLista('x', false, yo)).rejects.toThrow('Lo preparo');
  const cerrado = armar([], { id: 'x', estado: 'entregado', fiambreria_por: 'yo' });
  await expect(cerrado.s.fiambreriaLista('x', false, yo)).rejects.toThrow('ya no se está armando');
  expect([...ajeno.puestos, ...cerrado.puestos]).toEqual([]);
});

it('es para fiambrería, gerente y dueños', () => {
  for (const m of ['fiambreriaTomados', 'fiambreriaLista'] as const) expect(Reflect.getMetadata(ROLES, SalonController.prototype[m])).toEqual(['fiambreria', 'gerente', 'dueno']);
});
