import { puedeArmarlo, SalonService } from './salon.service';

// «Se mezcló un pedido de bebidas en fiambrería, nada que ver» (Leandro, 23/12/2026).
const item = (categoria: string | null, propia = false) => ({ producto: { produccion_propia: propia, categoria: categoria ? { nombre: categoria } : null } });
const BEBIDAS = [item('Aguas Minerales'), item('Espumantes Rose'), item('Vinos Tintos Malbec')];
const SOLO_FIAMBRE = { id: 'f', nombre: 'Fiambre ODB', rol: 'fiambreria', roles: ['fiambreria'], activo: true, sucursal_id: 's' };
const LAS_DOS = { id: 'd', nombre: 'Belen', rol: 'op_salon', roles: ['op_salon', 'fiambreria'], activo: true, sucursal_id: 's' };
const SALON = { id: 'n', nombre: 'Alexis', rol: 'cajero', roles: ['cajero', 'op_salon'], activo: true, sucursal_id: 's' };

describe('puedeArmarlo', () => {
  it('bebidas: fiambrería sola no; quien también es de salón, sí', () => {
    expect(puedeArmarlo(SOLO_FIAMBRE, BEBIDAS)).toBe(false);
    expect(puedeArmarlo(LAS_DOS, BEBIDAS)).toBe(true);
    expect(puedeArmarlo(SALON, BEBIDAS)).toBe(true);
  });
  it.each([['picada', item('Fiambres')], ['queso', item('quesos')], ['burrata', item('Tambitos y mas')], ['miga', item('Panaderia', true)]])(
    'con %s entre las bebidas, sí', (_n, i) => expect(puedeArmarlo(SOLO_FIAMBRE, [...BEBIDAS, i])).toBe(true));
  it('pan común no es de fiambrería; sin renglones no se frena', () => {
    expect(puedeArmarlo(SOLO_FIAMBRE, [item('Panaderia'), item(null)])).toBe(false);
    expect(puedeArmarlo(SOLO_FIAMBRE, [])).toBe(true);
  });
});

function servicio(items: any[], asignado_a: string | null = null) {
  const gente = [SOLO_FIAMBRE, LAS_DOS, SALON];
  const guardados: any[] = [];
  const db = { from: (tabla: string) => {
    let id: any = null;
    const una = () => (tabla === 'usuarios' ? gente.find((g) => g.id === id) : tabla === 'pedidos' ? { id: 'p', estado: 'en_preparacion', sucursal_id: 's', asignado_a, items } : null);
    const q: any = {
      select: () => q, overlaps: () => q, order: () => q, in: () => q,
      eq: (c: string, v: any) => { if (c === 'id') id = v; return q; },
      update: (d: any) => { if (tabla === 'pedidos') guardados.push(d); return q; },
      insert: async () => ({ error: null }),
      maybeSingle: async () => ({ data: una(), error: null }),
      then: (ok: any, mal: any) => Promise.resolve({ data: tabla === 'usuarios' ? gente : [], error: null }).then(ok, mal),
    };
    return q;
  } };
  const s: any = Object.create(SalonService.prototype);
  Object.assign(s, { db, log: { warn() {}, error() {} }, pedidos: { avanzar: async () => {} }, encolarAvisoAsignado: async () => {} });
  return { s, guardados };
}

describe('asignar y la lista', () => {
  it('bebidas a fiambrería: se rechaza y no toca el pedido', async () => {
    const { s, guardados } = servicio(BEBIDAS);
    await expect(s.asignar('p', 'f', { sub: 'j' })).rejects.toThrow('no trae nada de fiambrería');
    expect(guardados).toEqual([]);
  });
  it('bebidas a salón y picada a fiambrería: entran', async () => {
    const a = servicio(BEBIDAS); await a.s.asignar('p', 'n', { sub: 'j' });
    const b = servicio([item('Fiambres')]); await b.s.asignar('p', 'f', { sub: 'j' });
    expect([a.guardados[0].asignado_a, b.guardados[0].asignado_a]).toEqual(['n', 'f']);
  });
  it('la lista no ofrece fiambrería para bebidas, salvo que ya lo tenga', async () => {
    const ids = async (x: any) => (await x.s.preparadores('p')).map((g: any) => g.id).sort();
    expect(await ids(servicio(BEBIDAS))).toEqual(['d', 'n']);
    expect(await ids(servicio(BEBIDAS, 'f'))).toEqual(['d', 'f', 'n']);
    expect(await ids(servicio([item('Fiambres')]))).toEqual(['d', 'f', 'n']);
  });
});
