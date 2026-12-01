import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { VentasService } from './ventas.service';
import { ReembolsosMP } from './reembolsos-mp';
import { esCorte, esRechazo, horaDeLaVenta, motivoClaro, yaEstaba } from './venta-segura';

// NINGUNA VENTA SE PIERDE (Leandro, 1/12/2026) y lo que respondió Juan Pablo ese día:
// vender sin stock, precio de la góndola con PIN de encargado, anular con PIN de
// encargado y la plata por Mercado Pago. Estas reglas no se aflojan.

const VENTA = '11111111-1111-4111-8111-111111111111';
const OTRA = '22222222-2222-4222-8222-222222222222';
const SESION = '33333333-3333-4333-8333-333333333333';
const CORTE = { message: 'TypeError: fetch failed', code: '' };
const NO = (message: string) => ({ message, code: 'P0001' });

/** Base falsa: cada tabla o función contesta lo que diga la prueba; guarda lo escrito. */
function base(r: { rpc?: Record<string, any>; tablas?: Record<string, any> }) {
  const log = { rpc: [] as [string, any][], insert: [] as [string, any][], update: [] as [string, any][] };
  const salida = (v: any) => (v && v.__error ? { data: null, error: v.__error } : { data: v ?? null, error: null });
  const db: any = {
    rpc: (fn: string, args: any) => {
      log.rpc.push([fn, args]);
      const def = r.rpc?.[fn];
      const res = salida(typeof def === 'function' ? def(args) : def);
      return Object.assign(Promise.resolve(res), { maybeSingle: () => Promise.resolve(res) });
    },
    from: (tabla: string) => {
      let escrito: any = null;
      const leer = () => { const def = r.tablas?.[tabla]; return salida(typeof def === 'function' ? def(escrito) : def); };
      const q: any = {};
      for (const m of ['select', 'eq', 'neq', 'in', 'is', 'gt', 'limit', 'order']) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(leer());
      q.single = () => Promise.resolve(leer());
      q.insert = (v: any) => { escrito = { insert: v }; log.insert.push([tabla, v]); return q; };
      q.update = (v: any) => { escrito = { update: v }; log.update.push([tabla, v]); return q; };
      q.then = (ok: any, no: any) => Promise.resolve(leer()).then(ok, no);
      return q;
    },
  };
  return { db, log };
}

function servicio(r: Parameters<typeof base>[0], extra: { caja?: any; mp?: any } = {}) {
  const { db, log } = base(r);
  const caja = {
    consumirAutorizacion: jest.fn().mockResolvedValue(null),
    consumirEncargado: jest.fn(),
    liberarEncargado: jest.fn().mockResolvedValue(undefined),
    ...extra.caja,
  };
  const mp = { pagoMPDeVenta: jest.fn().mockResolvedValue(null), reembolsar: jest.fn(), ...extra.mp };
  const fact = { emitir: jest.fn().mockResolvedValue({ id: 'c', tipo: 'FB', punto_venta: 1, numero: 1 }) };
  const svc = new VentasService(db, fact as any, caja as any, mp as any);
  (svc as any).log = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  (svc as any).reembolsos.log = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  return { svc, log, caja, mp, fact };
}

const demorada = {
  ventaId: VENTA, sucursalId: 'suc', sesionCajaId: SESION, usuarioId: 'caj',
  items: [{ sku: 'A', cantidad: 2 }], pagos: [{ medio: 'efectivo', monto: 2000 }],
  demorada: { vendidaEn: '2026-11-30T20:00:00.000Z', items: [{ sku: 'A', cantidad: 2, precioUnitario: 1000 }] },
} as any;
const tablas = (x: any = {}) => ({
  ventas: null, productos: { id: 'p-1', nombre: 'Cindor' }, ventas_items: [],
  sesiones_caja: { cerrada_en: null, caja: { sucursal_id: 'suc' } }, sucursales: { caja_modo_prueba: false }, ...x,
});

describe('un corte no es un rechazo', () => {
  it('la red, la base caída o una demora son un corte; una regla o un dato, no', () => {
    for (const e of [CORTE, { code: '57014', message: 'canceling statement' }, { code: '08006' }, { code: 'PGRST002', message: 'x' }, { code: '40P01' }, { status: 502, message: '' }, { message: '<html>502 Bad Gateway' }]) expect(esCorte(e)).toBe(true);
    for (const e of [null, NO('Los pagos (1) no coinciden con el total (2)'), { code: '23505', message: 'duplicate key' }, NO('timeout del cliente'), { message: 'permission denied' }]) expect(esCorte(e)).toBe(false);
  });
  it('solo un 400 o un 403 son un rechazo', () => {
    expect(esRechazo(new BadRequestException('x'))).toBe(true);
    expect(esRechazo(new ForbiddenException('x'))).toBe(true);
    expect(esRechazo(new ServiceUnavailableException('x'))).toBe(false);
    expect(esRechazo(new TypeError('x'))).toBe(false);
  });
  it('dos envíos a la vez: el segundo se reconoce como la misma venta', () => {
    expect(yaEstaba({ code: '23505', message: 'duplicate key value violates unique constraint "ventas_pkey"' })).toBe(true);
    expect(yaEstaba({ code: '23505', message: 'duplicate key value violates unique constraint "otra"' })).toBe(false);
  });
  it('la hora de la venta nunca queda en el futuro', () => {
    const ahora = new Date('2026-12-01T12:00:00Z');
    expect(horaDeLaVenta('2026-11-30T20:00:00Z', ahora)).toBe('2026-11-30T20:00:00.000Z');
    for (const x of ['2027-01-01T00:00:00Z', 'cualquier cosa', undefined, 5]) expect(horaDeLaVenta(x, ahora)).toBe(ahora.toISOString());
  });
  it('el motivo para administración no muestra textos técnicos', () => {
    for (const m of ['Los pagos (1) no coinciden con el total (2)', 'Autorización de supervisor inválida, vencida o ya utilizada', 'El producto 1-2 no tiene precio de lista', 'otra cosa rara']) {
      expect(motivoClaro(m)).toMatch(/^[A-Z][^()_]+\.$/);
    }
  });
});

describe('venta demorada', () => {
  it('guarda la copia ANTES de registrar y sin los tokens de los PIN', async () => {
    const { svc, log } = servicio({ rpc: { guardar_venta_entrante: {}, registrar_venta: { venta_id: VENTA, total: 2000 } }, tablas: tablas() });
    await svc.registrar({ ...demorada, autorizacionToken: 'secreto', items: [{ sku: 'A', cantidad: 2, gondolaToken: 'secreto' }] });
    expect(log.rpc.map(([f]) => f)).toEqual(['guardar_venta_entrante', 'registrar_venta']);
    expect(JSON.stringify(log.rpc[0][1])).not.toContain('secreto');
    expect(log.update).toContainEqual(['ventas', expect.objectContaining({ vendida_en: '2026-11-30T20:00:00.000Z' })]);
    expect(log.update).toContainEqual(['caja_ventas_entrantes', expect.objectContaining({ estado: 'registrada' })]);
  });

  it('si no puede guardar la copia contesta 503 (la caja no la borra) y no registra nada', async () => {
    const { svc, log } = servicio({ rpc: { guardar_venta_entrante: { __error: CORTE } }, tablas: tablas() });
    await expect(svc.registrar(demorada)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(log.rpc).toHaveLength(1);
  });

  it('cambió un precio: entra por lo que se cobró, con su motivo', async () => {
    const { svc, log } = servicio({
      rpc: { guardar_venta_entrante: {}, registrar_venta: { __error: NO('Los pagos (2000) no coinciden con el total (3000)') }, registrar_venta_ya_cobrada: { venta_id: VENTA, total: 2000 } },
      tablas: tablas(),
    });
    const r = await svc.registrar(demorada);
    expect(r.total).toBe(2000);
    expect(log.rpc[2][1]).toMatchObject({
      p_venta_id: VENTA, p_sesion_caja: SESION, p_vendida_en: '2026-11-30T20:00:00.000Z',
      p_items: [{ producto_id: 'p-1', cantidad: 2, precio_unitario: 1000 }], p_motivo: 'Cambió un precio entre que se cobró y que se mandó.',
    });
  });

  it('caja ya cerrada: entra igual y administración se entera', async () => {
    const { svc, log } = servicio({
      rpc: { guardar_venta_entrante: {}, registrar_venta: { venta_id: VENTA, total: 2000 } },
      tablas: tablas({ sesiones_caja: { cerrada_en: '2026-11-30', caja: { sucursal_id: 'suc' } } }),
    });
    await svc.registrar(demorada);
    expect(log.insert).toContainEqual(['caja_controles', expect.objectContaining({ tipo: 'sin_red', datos: expect.objectContaining({ caja_cerrada: true, cobrado: 2000 }) })]);
  });

  it('en el momento, con la caja cerrada, sigue sin poder venderse', async () => {
    const { svc } = servicio({ tablas: tablas({ sesiones_caja: { cerrada_en: '2026-11-30', caja: { sucursal_id: 'suc' } } }) });
    const { demorada: _d, ...normal } = demorada;
    await expect(svc.registrar(normal)).rejects.toThrow(/está cerrada/);
  });

  it('venció el PIN del descuento: entra por lo cobrado', async () => {
    const { svc, log } = servicio(
      { rpc: { guardar_venta_entrante: {}, registrar_venta_ya_cobrada: { venta_id: VENTA, total: 1800 } }, tablas: tablas() },
      { caja: { consumirAutorizacion: jest.fn().mockRejectedValue(new BadRequestException('Autorización de supervisor inválida, vencida o ya utilizada')) } },
    );
    await svc.registrar({ ...demorada, descuentoExtra: 200, autorizacionToken: 'viejo', pagos: [{ medio: 'efectivo', monto: 1800 }] });
    expect(log.rpc.map(([f]) => f)).toEqual(['guardar_venta_entrante', 'registrar_venta_ya_cobrada']);
  });

  it('un corte a mitad de camino contesta 503 y NO la registra por otro camino', async () => {
    for (const caso of [
      { rpc: { guardar_venta_entrante: {}, registrar_venta: { __error: CORTE } }, tablas: tablas() },
      { rpc: { guardar_venta_entrante: {} }, tablas: tablas({ sesiones_caja: { __error: CORTE } }) },
      { rpc: { guardar_venta_entrante: {} }, tablas: tablas({ productos: { __error: CORTE } }) },
      { rpc: { guardar_venta_entrante: {} }, tablas: tablas({ sucursales: { __error: CORTE } }) },
      { rpc: { guardar_venta_entrante: {} }, tablas: tablas({ ventas: { __error: CORTE } }) },
    ]) {
      const { svc, log } = servicio(caso);
      await expect(svc.registrar(demorada)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(log.rpc.map(([f]) => f)).not.toContain('registrar_venta_ya_cobrada');
    }
  });

  it('si de ninguna manera se puede registrar, la copia queda marcada y la caja se entera', async () => {
    const { svc, log } = servicio({
      rpc: { guardar_venta_entrante: {}, registrar_venta: { __error: NO('x') }, registrar_venta_ya_cobrada: { __error: NO('La venta no tiene pagos') } }, tablas: tablas(),
    });
    const e: any = await svc.registrar(demorada).catch((x) => x);
    expect(e.getStatus()).toBe(400);
    expect(e.getResponse()).toMatchObject({ recibida: true });
    expect(log.update).toContainEqual(['caja_ventas_entrantes', expect.objectContaining({ estado: 'con_problema' })]);
  });

  it('una que ya entró (o que entra a la vez) no se duplica ni gasta un PIN', async () => {
    const a = servicio({ rpc: { guardar_venta_entrante: {} }, tablas: tablas({ ventas: { id: VENTA } }) });
    expect((await a.svc.registrar({ ...demorada, autorizacionToken: 't' })).duplicada).toBe(true);
    expect(a.caja.consumirAutorizacion).not.toHaveBeenCalled();
    const b = servicio({ rpc: { guardar_venta_entrante: {}, registrar_venta: { __error: { code: '23505', message: 'unique constraint "ventas_pkey"' } } }, tablas: tablas() });
    expect((await b.svc.registrar(demorada)).duplicada).toBe(true);
  });
});

describe('vender sin stock y precio de la góndola', () => {
  const normal = { ...demorada, demorada: undefined };
  it('la marca la pone el servidor y solo en el mostrador con una caja abierta', async () => {
    const items = async (dto: any) => {
      const { svc, log } = servicio({ rpc: { registrar_venta: { venta_id: VENTA } }, tablas: tablas() });
      await svc.registrar(dto);
      return log.rpc[0][1].p_items[0];
    };
    expect(await items(normal)).toEqual({ producto_id: 'p-1', cantidad: 2, vender_sin_stock: true });
    expect(await items({ ...normal, canal: 'web' })).toEqual({ producto_id: 'p-1', cantidad: 2 });
    // lo que mande la pantalla no cuenta
    expect(await items({ ...normal, sesionCajaId: undefined, items: [{ sku: 'A', cantidad: 2, vender_sin_stock: true, gondola_autorizado_por: 'yo', precio_unitario: 1 }] }))
      .toEqual({ producto_id: 'p-1', cantidad: 2 });
  });

  it('con el PIN de ese producto a ese precio, viaja quién firmó', async () => {
    const { svc, log } = servicio({ rpc: { registrar_venta: { venta_id: VENTA } }, tablas: tablas() },
      { caja: { consumirEncargado: jest.fn().mockResolvedValue({ usuarioId: 'enc', datos: { sku: 'A', precio: 900 } }) } });
    await svc.registrar({ ...normal, items: [{ sku: 'A', cantidad: 2, precioGondola: 900, gondolaToken: 't1' }] });
    expect(log.rpc[0][1].p_items[0]).toMatchObject({ precio_gondola: 900, gondola_autorizado_por: 'enc' });
  });

  it('sin PIN, para otro producto o para otro precio, no; y el PIN vuelve a servir', async () => {
    const sinPin = servicio({ tablas: tablas() });
    await expect(sinPin.svc.registrar({ ...normal, items: [{ sku: 'A', cantidad: 1, precioGondola: 900 }] })).rejects.toThrow(/PIN de un encargado/);
    for (const datos of [{ sku: 'B', precio: 900 }, { sku: 'A', precio: 950 }]) {
      const s = servicio({ tablas: tablas() }, { caja: { consumirEncargado: jest.fn().mockResolvedValue({ usuarioId: 'enc', datos }) } });
      await expect(s.svc.registrar({ ...normal, items: [{ sku: 'A', cantidad: 1, precioGondola: 900, gondolaToken: 't1' }] })).rejects.toThrow(/otro producto o para otro precio/);
      expect(s.caja.liberarEncargado).toHaveBeenCalledWith(['t1']);
      expect(s.log.rpc).toHaveLength(0);
    }
  });

  it('sin precio no se vende y lo dice con el nombre, no con el código interno', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    const { svc } = servicio({ rpc: { registrar_venta: { __error: NO(`El producto ${id} no tiene precio de lista`) } }, tablas: tablas() });
    const e = await svc.registrar(normal).catch((x) => x);
    expect(e.message).toMatch(/^«Cindor» no tiene precio cargado/);
    expect(e.message).not.toContain(id);
  });
});

describe('anular un ticket', () => {
  const venta = (x: any = {}) => ({ id: VENTA, total: 1000, estado: 'completada', es_prueba: false, sucursal_id: 'suc', sesion: { usuario_id: 'caj', cerrada_en: null }, pagos: [{ medio: 'efectivo', monto: 1000 }], ...x });
  const encargado = { consumirEncargado: jest.fn().mockResolvedValue({ usuarioId: 'enc', datos: { ventaId: VENTA } }) };
  const cajera = { usuarioId: 'caj', esJefe: false, autorizacionToken: 't', motivo: 'Se equivocó de producto' };
  const caso = (v: any, x: any = {}, extra: any = {}) => servicio(
    { rpc: { anular_venta: { total: 1000 } }, tablas: { ventas: v, movimientos_stock: [], pagos: v?.pagos ?? [], ventas_reembolsos_mp: [], ...x } },
    { caja: { consumirEncargado: jest.fn().mockResolvedValue({ usuarioId: 'enc', datos: { ventaId: VENTA } }) }, ...extra });

  it('la cajera anula lo suyo con motivo y PIN: queda quién fue y quién autorizó', async () => {
    const { svc, log, caja } = caso(venta());
    const r = await svc.anular(VENTA, cajera);
    expect(caja.consumirEncargado).toHaveBeenCalledWith('t', 'anular');
    expect(r.queHacer).toEqual([expect.stringMatching(/^Devolvele \$1\.000 en efectivo/)]);
    expect(log.insert).toContainEqual(['caja_controles', expect.objectContaining({ tipo: 'anulacion', cajero_id: 'caj', autorizado_por: 'enc' })]);
  });

  it.each([
    ['sin motivo', venta(), { motivo: ' ' }, /por qué/],
    ['sin PIN', venta(), { autorizacionToken: undefined }, /PIN de un encargado/],
    ['de otra caja', venta({ sesion: { usuario_id: 'otra', cerrada_en: null } }), {}, /tu caja/],
    ['sin caja', venta({ sesion: null }), {}, /tu caja/],
    ['caja cerrada', venta({ sesion: { usuario_id: 'caj', cerrada_en: 'x' } }), {}, /ya se cerró/],
    ['cuenta corriente', venta({ pagos: [{ medio: 'cta_cte', monto: 1000 }] }), {}, /cuenta corriente/],
    ['ya anulado', venta({ estado: 'anulada' }), {}, /ya está anulado/],
  ])('la cajera no puede: %s', async (_n, v, x, error) => {
    const { svc, log } = caso(v);
    await expect(svc.anular(VENTA, { ...cajera, ...x })).rejects.toThrow(error);
    expect(log.rpc).toHaveLength(0);
  });

  it('el PIN de otro ticket no sirve, y con una devolución previa tampoco se puede', async () => {
    const a = caso(venta(), {}, { caja: { consumirEncargado: jest.fn().mockResolvedValue({ usuarioId: 'enc', datos: { ventaId: OTRA } }) } });
    await expect(a.svc.anular(VENTA, cajera)).rejects.toThrow(/otro ticket/);
    const b = caso(venta(), { movimientos_stock: [{ id: 1 }] });
    await expect(b.svc.anular(VENTA, cajera)).rejects.toThrow(/ya tuvo una devolución/);
    expect([...a.log.rpc, ...b.log.rpc]).toHaveLength(0);
  });

  it('el dueño sigue anulando con su usuario, sin PIN', async () => {
    const { svc, caja } = caso(venta({ sesion: { usuario_id: 'otra', cerrada_en: 'x' } }));
    expect((await svc.anular(VENTA, { usuarioId: 'dueno', esJefe: true })).anulada).toBe(true);
    expect(caja.consumirEncargado).not.toHaveBeenCalled();
  });

  const dueno = { usuarioId: 'd', esJefe: true, esDueno: true };
  const conMP = () => venta({ pagos: [{ medio: 'mercadopago', monto: 1000 }] });
  const filaMP = { id: 'r-1', venta_id: VENTA, mp_payment_id: '99', cuenta: 'principal', monto: 1000, estado: 'pendiente', intento: 1 };
  const reembolsos = (previa: any = null) => (escrito: any) => (escrito?.insert ? filaMP : escrito?.update ? null : previa);
  const pagoMP = { paymentId: '99', cuenta: 'principal', monto: 1000 };

  it('Mercado Pago devuelve primero, con la clave de esa devolución, y después se anula', async () => {
    const mp = { pagoMPDeVenta: jest.fn().mockResolvedValue(pagoMP), reembolsar: jest.fn().mockResolvedValue({ refundId: 'x', estado: 'approved', monto: 1000 }) };
    const { svc, log } = caso(conMP(), { ventas_reembolsos_mp: reembolsos() }, { mp, caja: encargado });
    const r = await svc.anular(VENTA, dueno);
    expect(mp.reembolsar).toHaveBeenCalledWith('99', 1000, 'principal', 'odb-r-1-1');
    expect(log.rpc.map(([f]) => f)).toEqual(['anular_venta']);
    expect(r.queHacer[0]).toMatch(/Mercado Pago ya devolvió/);
  });

  it('si Mercado Pago no devuelve, el ticket NO se anula', async () => {
    for (const e of [Object.assign(new BadRequestException('x'), { mpStatus: 400 }), new Error('aborted')]) {
      const mp = { pagoMPDeVenta: jest.fn().mockResolvedValue(pagoMP), reembolsar: jest.fn().mockRejectedValue(e) };
      const { svc, log } = caso(conMP(), { ventas_reembolsos_mp: reembolsos() }, { mp, caja: encargado });
      await expect(svc.anular(VENTA, dueno)).rejects.toThrow(/El ticket no se anuló/);
      expect(log.rpc).toHaveLength(0);
    }
  });

  it('si ya había devuelto y falló la anulación, al reintentar NO devuelve otra vez', async () => {
    const mp = { pagoMPDeVenta: jest.fn().mockResolvedValue(pagoMP), reembolsar: jest.fn() };
    // la lista (plan) y la fila (maybeSingle) salen del mismo lugar en la base falsa
    const { svc, log } = caso(conMP(), { ventas_reembolsos_mp: () => Object.assign([], { ...filaMP, motivo: 'anulacion', estado: 'devuelto' }) }, { mp, caja: encargado });
    expect((await svc.anular(VENTA, dueno)).anulada).toBe(true);
    expect(mp.reembolsar).not.toHaveBeenCalled();
    expect(log.rpc.map(([f]) => f)).toEqual(['anular_venta']);
  });

  it('pagado con Mercado Pago: ni la cajera con PIN ni el gerente; solo un dueño', async () => {
    for (const quien of [cajera, { usuarioId: 'g', esJefe: true, esDueno: false }]) {
      const mp = { pagoMPDeVenta: jest.fn().mockResolvedValue(pagoMP), reembolsar: jest.fn() };
      const { svc, log, caja } = caso(venta({ pagos: [{ medio: 'efectivo', monto: 500 }, { medio: 'mercadopago', monto: 500 }] }), {}, { mp });
      await expect(svc.anular(VENTA, quien)).rejects.toThrow(/lo anula un dueño/);
      expect(mp.reembolsar).not.toHaveBeenCalled();
      expect(caja.consumirEncargado).not.toHaveBeenCalled();
      expect(log.rpc).toHaveLength(0);
    }
  });

  it('operación sin identificar: el dueño anula y se le dice que la plata no vuelve sola', async () => {
    const b = caso(conMP());
    expect((await b.svc.anular(VENTA, dueno)).queHacer[0]).toMatch(/no vuelven solos/);
  });
});

describe('devolver productos por Mercado Pago', () => {
  const pagoMP = { paymentId: '99', cuenta: 'principal', monto: 2000 };
  const fila = { id: 'r-1', venta_id: VENTA, mp_payment_id: '99', cuenta: 'principal', monto: 1000, estado: 'pendiente', intento: 1 };
  const caso = (rol: string, mp: any) => servicio({
    rpc: { devolver_venta_parcial: { monto: 1000 } },
    tablas: {
      productos: { id: 'p-1' }, usuarios: { rol, activo: true }, ventas: { es_prueba: true },
      pagos: [{ medio: 'mercadopago', monto: 2000 }], ventas_items: [{ producto_id: 'p-1', precio_unitario: 1000 }],
      ventas_reembolsos_mp: (e: any) => (e?.insert ? fila : e?.update ? null : []),
    },
  }, { mp: { pagoMPDeVenta: jest.fn().mockResolvedValue(pagoMP), ...mp } });
  const pedido = (cantidad = 1) => ({ items: [{ sku: 'A', cantidad }], reintegro: 'mercadopago' as const, autorizadoPor: 'x', usuarioId: 'caj' });

  it('con la firma de un dueño vuelve sola', async () => {
    const mp = { reembolsar: jest.fn().mockResolvedValue({ refundId: 'z', estado: 'approved', monto: 1000 }) };
    const r: any = await caso('dueno', mp).svc.devolver(VENTA, pedido());
    expect(r.mp).toMatchObject({ estado: 'devuelto', monto: 1000 });
    expect(mp.reembolsar).toHaveBeenCalledTimes(1);
  });
  it('con la de un gerente no se mueve ni el stock ni la plata', async () => {
    const mp = { reembolsar: jest.fn() };
    const { svc, log } = caso('gerente', mp);
    await expect(svc.devolver(VENTA, pedido())).rejects.toThrow(/la devuelve un dueño/);
    expect(mp.reembolsar).not.toHaveBeenCalled();
    expect(log.rpc).toHaveLength(0);
  });
  it('si suma más de lo que queda, se dice antes de mover stock', async () => {
    const { svc, log } = caso('dueno', { reembolsar: jest.fn() });
    await expect(svc.devolver(VENTA, pedido(3))).rejects.toThrow(/quedan \$2\.000/);
    expect(log.rpc).toHaveLength(0);
  });
  it('si Mercado Pago no contesta, los dueños se enteran', async () => {
    const { svc, log } = caso('dueno', { reembolsar: jest.fn().mockRejectedValue(new Error('timeout')) });
    const r: any = await svc.devolver(VENTA, pedido());
    expect(r.mp.estado).toBe('pendiente');
    expect(log.insert).toContainEqual(['alertas_internas', expect.objectContaining({ titulo: 'Falta devolver $1.000 por Mercado Pago' })]);
  });
});

describe('reembolsos por Mercado Pago', () => {
  const pago = { paymentId: '99', cuenta: 'principal', monto: 1000 };
  const armar = (previos: any[], mp: any = {}) => {
    const { db, log } = base({ tablas: { pagos: [{ medio: 'mercadopago', monto: 1000 }, { medio: 'efectivo', monto: 500 }], ventas_reembolsos_mp: previos } });
    const r = new ReembolsosMP(db, { pagoMPDeVenta: async () => pago, reembolsar: jest.fn(), ...mp });
    (r as any).log = { log: jest.fn(), error: jest.fn() };
    return { r, log };
  };
  it('lo pendiente cuenta como devuelto; lo rechazado, no', async () => {
    const { r } = armar([{ motivo: 'devolucion', estado: 'devuelto', monto: 300 }, { motivo: 'devolucion', estado: 'pendiente', monto: 200 }, { motivo: 'devolucion', estado: 'error', monto: 400 }]);
    expect(await r.plan(VENTA, 'devolucion')).toMatchObject({ cobrado: 1000, disponible: 500 });
  });
  it('con una anulación pedida no queda nada para devolver (ni si MP la rechazó)', async () => {
    for (const estado of ['devuelto', 'pendiente', 'error']) {
      const { r } = armar([{ motivo: 'anulacion', estado, monto: 1000 }]);
      expect((await r.plan(VENTA, 'devolucion')).disponible).toBe(0);
      expect((await r.plan(VENTA, 'anulacion')).disponible).toBe(1000);
    }
  });
  it('si la operación no cubre lo cobrado, no se usa', async () => {
    const { r } = armar([], { pagoMPDeVenta: async () => ({ ...pago, monto: 400 }) });
    expect((await r.plan(VENTA, 'devolucion')).pago).toBeNull();
  });
  it('si no puede leer lo ya devuelto, no mueve plata', async () => {
    const { db } = base({ tablas: { pagos: [], ventas_reembolsos_mp: { __error: { message: 'x', code: '42P01' } } } });
    await expect(new ReembolsosMP(db, {} as any).plan(VENTA, 'devolucion')).rejects.toThrow(/No se pudo revisar/);
  });
  it('si no contesta se repite con la MISMA clave; si la rechaza, con otra', async () => {
    const fila = { id: 'r-9', venta_id: VENTA, mp_payment_id: '99', cuenta: 'p', monto: 100, estado: 'pendiente', intento: 1 };
    for (const [error, estado, intento] of [[new Error('timeout'), 'pendiente', undefined], [Object.assign(new Error('no'), { mpStatus: 422 }), 'error', 2], [Object.assign(new Error('no'), { mpStatus: 500 }), 'pendiente', undefined]] as any[]) {
      const { db, log } = base({ tablas: { ventas_reembolsos_mp: fila } });
      const reembolsar = jest.fn().mockRejectedValue(error);
      const r = new ReembolsosMP(db, { pagoMPDeVenta: async () => pago, reembolsar });
      (r as any).log = { error: jest.fn() };
      expect((await r.reintentar('r-9')).estado).toBe(estado);
      expect(reembolsar.mock.calls[0][3]).toBe('odb-r-9-1');
      expect(log.update[0][1].intento).toBe(intento);
    }
  });
});
