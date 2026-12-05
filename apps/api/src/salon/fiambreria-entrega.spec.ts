// Fiambrería entrega lo que armó y nunca cobra (Leandro, 5/12/2026: «que sean ellas las que toquen
// entregado, no el dueño del negocio… Nunca cobran ellas, pero sí la picada la tienen ellas y
// entregan»). Con los pedidos de picada de ese día, tal como estaban en la base.
import 'reflect-metadata';
import { cobroAlEntregar, leTocaAFiambreria, paraEntregar } from './fiambreria-entrega';
import { esDeFiambreria, SalonService } from './salon.service';
import { SalonController } from './salon.controller';
import { ROLES } from '../auth/decorators';

const AHORA = Date.parse('2026-12-05T17:10:00Z'); // 14:10 en Buenos Aires
const FIAMBRE_ODB = 'e6946fbf-42d7-4a06-b643-b51125bb1871';
const MATIAS = '550b8cca-b4eb-4a89-914f-281ae4f42d18';
const deFiambreria = new Set([FIAMBRE_ODB]);
const o = { esDeFiambreria, deFiambreria, ahora: AHORA };
const PICADA = (n: number) => ({ producto_id: '1a7c5f4a', cantidad: n, precio_unitario: 79500, producto: { sku: 'L4418', nombre: 'Picada ODB XL', categoria: { nombre: 'Fiambres' } } });

// PICKUP-53C0921BE319: Fabiana, 1 Picada XL, retira hoy a la tarde; no dijo cómo paga
const FABIANA = {
  id: 'a1d56782-24c5-4cd1-a40c-ff3dda12890a', estado: 'listo', canal: 'pickup', origen: 'bot', qr_retiro: 'PICKUP-53C0921BE319', total: 79500,
  forma_pago: null, pagado_en: null, entregado_en: null, retirado_en: null, asignado_a: FIAMBRE_ODB, fiambreria_por: FIAMBRE_ODB,
  notas: 'Retira: Fabiana · Retira a la tarde', entrega_fecha: '2026-12-05', entrega_franja: 'tarde', listo_en: '2026-12-05T13:19:14Z',
  cliente: { nombre: 'Fabiana Degustación Lista St Este 72', telefono: '1132819239', mayorista: false }, sucursal: { nombre: 'Suc Sant Thomas' },
  items: [PICADA(1)],
};

describe('a quién le toca entregarlo', () => {
  it('la picada de Fabiana, armada por fiambrería y lista: le toca a fiambrería', () => {
    expect(leTocaAFiambreria(FABIANA, o)).toBe(true);
  });

  it('el envío de las 3 picadas XXL (DOM-E3FEB494ACD5) no: lo lleva el repartidor', () => {
    expect(leTocaAFiambreria({ ...FABIANA, canal: 'domicilio', qr_retiro: 'DOM-E3FEB494ACD5' }, o)).toBe(false);
  });

  it('lo que armó la caja sin fiambrería (Matías, vinos) no: lo entrega la caja', () => {
    expect(leTocaAFiambreria({ ...FABIANA, asignado_a: MATIAS, fiambreria_por: null }, o)).toBe(false);
    expect(leTocaAFiambreria({ ...FABIANA, items: [{ producto_id: 'v', cantidad: 4, precio_unitario: 33500, producto: { nombre: 'Angelica Zapata Cabernet Franc', categoria: { nombre: 'Vinos Tintos Cabernet Franc' } } }] }, o)).toBe(false);
  });

  it('si fiambrería lo preparó («Lo preparo») aunque el armado lo tenga otro, le toca a fiambrería', () => {
    expect(leTocaAFiambreria({ ...FABIANA, asignado_a: MATIAS, fiambreria_por: FIAMBRE_ODB }, o)).toBe(true);
  });

  it('todavía armándose no; ya retirado no; cobrado por la caja hace menos de 12 h sí (pagó antes de retirar)', () => {
    expect(leTocaAFiambreria({ ...FABIANA, estado: 'en_preparacion' }, o)).toBe(false);
    expect(leTocaAFiambreria({ ...FABIANA, retirado_en: '2026-12-05T17:00:00Z' }, o)).toBe(false);
    expect(leTocaAFiambreria({ ...FABIANA, estado: 'entregado', entregado_en: '2026-12-05T16:00:00Z' }, o)).toBe(true);
    expect(leTocaAFiambreria({ ...FABIANA, estado: 'entregado', entregado_en: '2026-12-04T16:00:00Z' }, o)).toBe(false);
  });
});

describe('ellas nunca cobran', () => {
  it('falta cobrar: lo cobra la caja, con el importe; su «Entregado» no cierra el pedido', () => {
    expect(cobroAlEntregar(FABIANA)).toEqual({ pagado: false, cierra: false, texto: 'Lo cobra la caja: que pase a pagar $79.500. Vos no cobrás.' });
  });

  it('pagado por Mercado Pago o PedidosYa: se cierra con su «Entregado», sin tocar plata', () => {
    expect(cobroAlEntregar({ ...FABIANA, pagado_en: '2026-12-05T12:00:00Z' })).toMatchObject({ pagado: true, cierra: true });
    expect(cobroAlEntregar({ ...FABIANA, origen: 'pedidosya', qr_retiro: 'PY-123' })).toMatchObject({ pagado: true, cierra: true });
  });

  it('ya lo cobró la caja: «Ya pagó en la caja: entregáselo»', () => {
    expect(cobroAlEntregar({ ...FABIANA, estado: 'entregado' })).toEqual({ pagado: true, cierra: false, texto: 'Ya pagó en la caja: entregáselo.' });
  });

  it('la tarjeta: la picada, lo demás del pedido aparte, y quién retira', () => {
    const t = paraEntregar({ ...FABIANA, items: [PICADA(1), { producto_id: 'v', cantidad: 2, precio_unitario: 33500, producto: { nombre: 'Luca Malbec', categoria: { nombre: 'Vinos Tintos Malbec' } } }] }, { esDeFiambreria, ahora: new Date(AHORA) });
    expect(t.codigo).toBe('PICKUP-53C0921BE319');
    expect(t.suyos).toEqual([{ cantidad: 1, nombre: 'Picada ODB XL' }]);
    expect(t.otros).toEqual([{ cantidad: 2, nombre: 'Luca Malbec' }]);
    expect(t.ficha).toMatchObject({ rotuloQuien: 'Retira', quien: 'Fabiana', entrega: 'Retiro en Sant Thomas, hoy por la tarde' });
  });
});

describe('«Entregado» de fiambrería', () => {
  function base(pedido: any) {
    const updates: any[] = [];
    const historial: any[] = [];
    const db: any = {
      from: (tabla: string) => {
        const q: any = {
          _tabla: tabla,
          select: () => q, eq: () => q, is: () => q, neq: () => q, or: () => q, order: () => q, overlaps: () => q,
          maybeSingle: async () => ({ data: tabla === 'pedidos' ? pedido : null, error: null }),
          update: (v: any) => { updates.push(v); return q; },
          insert: async (v: any) => { historial.push(v); return { error: null }; },
          then: (ok: any) => ok(tabla === 'usuarios' ? { data: [{ id: FIAMBRE_ODB }], error: null } : { data: [{ id: pedido.id }], error: null }),
        };
        return q;
      },
    };
    const pedidos = { avanzar: jest.fn(async () => ({})) };
    const s = new SalonService(db, pedidos as any, {} as any, {} as any);
    jest.spyOn(s as any, 'sucursalDe').mockResolvedValue(null);
    return { s, updates, historial, pedidos };
  }

  it('falta cobrar: anota quién se lo dio y deja el pedido en Listos para la caja (no lo entrega ni cobra)', async () => {
    const { s, updates, historial, pedidos } = base(FABIANA);
    const r = await s.fiambreriaEntregue(FABIANA.id, { sub: FIAMBRE_ODB, rol: 'fiambreria', roles: ['fiambreria'] });
    expect(r).toEqual({ yaEstaba: false, cerrado: false, faltaCobrar: true });
    expect(pedidos.avanzar).not.toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ retirado_por: FIAMBRE_ODB });
    expect(historial[0]).toMatchObject({ evento: 'retirado', usuario_id: FIAMBRE_ODB, detalle: { por: 'fiambreria', falta_cobrar: true } });
  });

  it('pagado por Mercado Pago: lo cierra (la base pone el medio) y anota el retiro', async () => {
    const { s, pedidos } = base({ ...FABIANA, pagado_en: '2026-12-05T12:00:00Z' });
    const r = await s.fiambreriaEntregue(FABIANA.id, { sub: FIAMBRE_ODB, rol: 'fiambreria', roles: ['fiambreria'] });
    expect(pedidos.avanzar).toHaveBeenCalledWith(FABIANA.id, 'entregado', FIAMBRE_ODB);
    expect(r).toMatchObject({ cerrado: true, faltaCobrar: false });
  });

  it('un pedido que no armó fiambrería no se puede marcar desde fiambrería', async () => {
    const { s } = base({ ...FABIANA, asignado_a: MATIAS, fiambreria_por: null });
    await expect(s.fiambreriaEntregue(FABIANA.id, { sub: FIAMBRE_ODB, rol: 'fiambreria', roles: ['fiambreria'] })).rejects.toThrow('lo entrega la caja');
  });

  it('quién puede: fiambrería (y dueño y gerente); la caja no por acá', () => {
    expect(Reflect.getMetadata(ROLES, SalonController.prototype.fiambreriaEntregue)).toEqual(['fiambreria', 'gerente', 'dueno']);
    expect(Reflect.getMetadata(ROLES, SalonController.prototype.fiambreriaParaEntregar)).toEqual(['fiambreria', 'gerente', 'dueno']);
  });
});
