import { BadRequestException } from '@nestjs/common';
import { CajaService, mensajeSinEfectivo } from './caja.service';
import { VentasService } from '../ventas/ventas.service';

// LA CAJA NUNCA QUEDA EN NEGATIVO (Leandro, 3/12/2026: «en la caja no tienen que poder hacer
// retiros si la caja esta en 0 o permitir que la caja quede en negativo»). El caso: un retiro de
// $2.500.000 en una caja que tenía $0. Lo frena la base en cada retiro (caja_movimiento_sin_negativo,
// ensayado en la base real con las dos cajas abiertas y deshecho); acá: el mensaje, el efectivo que
// ve la pantalla, que el freno de la base llegue tal cual y la devolución en efectivo, que se mira
// ANTES de devolver (después ya volvió el stock y salió la nota de crédito).

const SESION = '33333333-3333-4333-8333-333333333333';
const VENTA = '11111111-1111-4111-8111-111111111111';

describe('el mensaje', () => {
  it('con la caja en $0 (o en negativo) no se retira nada', () => {
    expect(mensajeSinEfectivo(0, 100)).toBe('En la caja hay $0 en efectivo: no se puede retirar');
    expect(mensajeSinEfectivo(-2500000, 100)).toBe('En la caja hay $0 en efectivo: no se puede retirar');
  });
  it('no se retira más de lo que hay; lo justo, sí', () => {
    expect(mensajeSinEfectivo(20000, 30000)).toBe('En la caja hay $20.000 en efectivo: no se puede retirar $30.000, la caja quedaría en negativo');
    expect(mensajeSinEfectivo(20000, 20000)).toBeNull();
    expect(mensajeSinEfectivo(20000, 0.5)).toBeNull();
  });
  it('la devolución en efectivo dice que se devuelva por otro medio', () => {
    expect(mensajeSinEfectivo(500, 1000, 'devolver')).toBe('En la caja hay $500 en efectivo: no alcanza para devolver $1.000 en efectivo. Devolvelo por otro medio.');
    expect(mensajeSinEfectivo(1000, 1000, 'devolver')).toBeNull();
  });
});

describe('la caja', () => {
  function caja(rpc: any, insertError: any = null) {
    const db: any = {
      rpc: jest.fn(rpc),
      from: jest.fn(() => {
        const q: any = {};
        for (const m of ['select', 'eq', 'order']) q[m] = () => q;
        q.maybeSingle = () => Promise.resolve({ data: { id: SESION, cerrada_en: null, caja: { nombre: 'Caja 1', permiso: null } }, error: null });
        q.insert = () => q;
        q.single = () => Promise.resolve(insertError ? { data: null, error: insertError } : { data: { id: 9 }, error: null });
        return q;
      }),
    };
    return { s: new CajaService(db), db };
  }

  it('el efectivo del turno sale de la misma cuenta que el arqueo (efectivo_en_caja)', async () => {
    const { s, db } = caja(async () => ({ data: '20000.004', error: null }));
    expect(await s.efectivoEnCaja(SESION)).toBe(20000);
    expect(db.rpc).toHaveBeenCalledWith('efectivo_en_caja', { p_sesion: SESION });
  });

  it('el freno de la base llega a la cajera tal cual', async () => {
    const { s } = caja(async () => ({ data: 0, error: null }), { message: 'En la caja hay $0 en efectivo: no se puede retirar' });
    await expect(s.registrarMovimiento({ sesionId: SESION, tipo: 'egreso', monto: 2500000, motivo: 'retiro' }, 'jp'))
      .rejects.toThrow(new BadRequestException('En la caja hay $0 en efectivo: no se puede retirar'));
  });
});

describe('la devolución en efectivo', () => {
  function ventas(hay: number, opciones: { total?: number; ncs?: { monto: number | null }[] } = {}) {
    const rpcs: string[] = [];
    const inserts: [string, any][] = [];
    const datos: Record<string, any> = {
      productos: { id: 'p-1' },
      ventas_items: [{ producto_id: 'p-1', precio_unitario: 1000 }],
      ventas: { total: opciones.total ?? 1000, es_prueba: true },
      comprobantes_arca: opciones.ncs ?? [],
      comprobantes: null,
    };
    const db: any = {
      rpc: (fn: string) => { rpcs.push(fn); return Promise.resolve({ data: { monto: 1000 }, error: null }); },
      from: (tabla: string) => {
        const q: any = {};
        for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit']) q[m] = () => q;
        q.insert = (v: any) => { inserts.push([tabla, v]); return q; };
        q.maybeSingle = () => Promise.resolve({ data: datos[tabla] ?? null, error: null });
        q.single = q.maybeSingle;
        q.then = (ok: any, no: any) => Promise.resolve({ data: datos[tabla] ?? null, error: null }).then(ok, no);
        return q;
      },
    };
    const cajaFalsa = { consumirAutorizacion: jest.fn(), efectivoEnCaja: jest.fn().mockResolvedValue(hay) };
    const svc = new VentasService(db, { emitir: jest.fn() } as any, cajaFalsa as any, { pagoMPDeVenta: jest.fn() } as any);
    (svc as any).log = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { svc, rpcs, inserts, cajaFalsa };
  }
  const pedido = { items: [{ sku: 'A', cantidad: 1 }], reintegro: 'efectivo' as const, sesionCajaId: SESION, autorizadoPor: 'jp', usuarioId: 'caj' };

  it('si en la caja no alcanza, no se devuelve nada (ni stock ni nota de crédito)', async () => {
    const { svc, rpcs, inserts } = ventas(500);
    await expect(svc.devolver(VENTA, pedido)).rejects.toThrow('En la caja hay $500 en efectivo: no alcanza para devolver $1.000 en efectivo. Devolvelo por otro medio.');
    expect(rpcs).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it('si alcanza, se devuelve y el retiro queda en la caja', async () => {
    const { svc, rpcs, inserts } = ventas(5000);
    await svc.devolver(VENTA, pedido);
    expect(rpcs).toEqual(['devolver_venta_parcial']);
    expect(inserts).toEqual([['caja_movimientos', expect.objectContaining({ sesion_id: SESION, tipo: 'egreso', monto: 1000 })]]);
  });

  it('se cuenta como la base: nunca más de lo cobrado menos las notas de crédito que ya tiene', async () => {
    // cobró $1.000 y ya tiene una nota de crédito de $600: se devuelven $400, y con $500 en la caja alcanza
    const { svc, rpcs } = ventas(500, { ncs: [{ monto: 600 }] });
    await svc.devolver(VENTA, pedido);
    expect(rpcs).toEqual(['devolver_venta_parcial']);
  });

  it('por otro medio no se mira la caja', async () => {
    const { svc, cajaFalsa } = ventas(0);
    await svc.devolver(VENTA, { ...pedido, reintegro: 'otro' });
    expect(cajaFalsa.efectivoEnCaja).not.toHaveBeenCalled();
  });
});
