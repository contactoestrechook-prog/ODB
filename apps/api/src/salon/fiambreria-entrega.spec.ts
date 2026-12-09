// Fiambrería entrega lo que armó y nunca cobra (Leandro, 5/12/2026: «que sean ellas las que toquen
// entregado, no el dueño del negocio… Nunca cobran ellas, pero sí la picada la tienen ellas y
// entregan»). Con los pedidos de picada de ese día, tal como estaban en la base.
import 'reflect-metadata';
import { armado, cobroAlEntregar, cobroDeLaEntregada, cobroDelArmado, entregada, leTocaAFiambreria, limitesDelDia, loArmoFiambreria, ordenarArmados, paraEntregar, situacionDelArmado } from './fiambreria-entrega';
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

// «Y que figuren las entregadas también del día… o que puedan filtrar por día y que busquen las que
// entregaron los días pasados… con los datos del cliente, todo» (Leandro, 5/12/2026)
describe('las entregadas', () => {
  it('el día de Buenos Aires: de 0 a 24 h (-03:00); una fecha mal escrita no sirve', () => {
    expect(limitesDelDia('2026-12-05')).toEqual({ desde: '2026-12-05T03:00:00.000Z', hasta: '2026-12-06T03:00:00.000Z' });
    expect(limitesDelDia('2026-13-40')).toBeNull();
    expect(limitesDelDia('5/12')).toBeNull();
  });

  it('cómo quedó el cobro: con qué se cobró, falta cobrar o PedidosYa', () => {
    const cobrada = { ...FABIANA, estado: 'entregado' };
    expect(cobroDeLaEntregada(cobrada, [{ medio: 'efectivo', monto: '79500.00' }])).toEqual({ cobrado: true, texto: 'Cobrado: efectivo $79.500' });
    expect(cobroDeLaEntregada(cobrada, [{ medio: 'efectivo', monto: 50000 }, { medio: 'tarjeta', monto: 29500 }]).texto).toBe('Cobrado: efectivo $50.000 + tarjeta $29.500');
    expect(cobroDeLaEntregada(FABIANA, [])).toEqual({ cobrado: false, texto: 'Falta cobrar en la caja' });
    expect(cobroDeLaEntregada({ ...cobrada, origen: 'pedidosya', qr_retiro: 'PY-9' }, []).texto).toBe('Lo cobró PedidosYa');
  });

  it('la fila: el cliente con su teléfono, quién retiró, quién se lo dio y a qué hora', () => {
    const e = entregada(
      { ...FABIANA, estado: 'entregado', retirado_en: '2026-12-05T18:20:00Z', retirado_por: FIAMBRE_ODB, entregado_por: MATIAS },
      { esDeFiambreria, pagos: [{ medio: 'tarjeta', monto: 79500 }], nombres: new Map([[FIAMBRE_ODB, 'Fiambre ODB'], [MATIAS, 'Matias Ezequiel Bartacovich']]) },
    );
    expect(e).toMatchObject({
      codigo: 'PICKUP-53C0921BE319', retiradoEn: '2026-12-05T18:20:00Z', entregoNombre: 'Fiambre ODB',
      cliente: { nombre: 'Fabiana Degustación Lista St Este 72', telefono: '11 3281-9239' },
      cobro: { cobrado: true, texto: 'Cobrado: tarjeta $79.500' }, total: 79500, suyos: [{ cantidad: 1, nombre: 'Picada ODB XL' }],
    });
    expect(e.ficha.quien).toBe('Fabiana');
  });

  it('las de antes del 5/12 (las daba la caja): «se lo dio» quien la entregó en la caja', () => {
    const e = entregada(
      { ...FABIANA, estado: 'entregado', retirado_en: '2026-12-02T19:28:00Z', retirado_por: null, entregado_por: MATIAS },
      { esDeFiambreria, pagos: [{ medio: 'efectivo', monto: 44500 }], nombres: new Map([[MATIAS, 'Matias Ezequiel Bartacovich']]) },
    );
    expect(e.entregoNombre).toBe('Matias Ezequiel Bartacovich');
  });

  it('el servicio: solo lo que armó fiambrería, con los pagos de cada venta; sin día, hoy', async () => {
    const pedidos = [
      { ...FABIANA, estado: 'entregado', retirado_en: '2026-12-05T18:20:00Z', retirado_por: FIAMBRE_ODB, entregado_por: MATIAS, venta_id: 'v1' },
      { ...FABIANA, id: 'otro', qr_retiro: 'PICKUP-D85021EB6F7D', asignado_a: MATIAS, fiambreria_por: null, retirado_en: '2026-12-05T17:00:00Z', items: [{ producto_id: 'b', cantidad: 12, precio_unitario: 54000, producto: { nombre: 'Baron B Brut Nature', categoria: { nombre: 'Espumantes Brut Nature' } } }] },
    ];
    const filtros: any[] = [];
    const db: any = {
      from: (tabla: string) => {
        const q: any = {
          select: () => q, order: () => q, neq: () => q, or: () => q, overlaps: () => q,
          gte: (c: string, v: string) => { filtros.push(['gte', c, v]); return q; },
          lt: (c: string, v: string) => { filtros.push(['lt', c, v]); return q; },
          in: () => q,
          then: (ok: any) => ok({
            data: tabla === 'pedidos' ? pedidos : tabla === 'usuarios' ? [{ id: FIAMBRE_ODB, nombre: 'Fiambre ODB' }] : tabla === 'pagos' ? [{ venta_id: 'v1', medio: 'efectivo', monto: 79500 }] : [],
            error: null,
          }),
        };
        return q;
      },
    };
    const s = new SalonService(db, {} as any, {} as any, {} as any);
    jest.spyOn(s as any, 'sucursalDe').mockResolvedValue(null);
    const r = await s.fiambreriaEntregadas({ sub: FIAMBRE_ODB, rol: 'fiambreria', roles: ['fiambreria'] }, '2026-12-05');
    expect(filtros).toEqual([['gte', 'retirado_en', '2026-12-05T03:00:00.000Z'], ['lt', 'retirado_en', '2026-12-06T03:00:00.000Z']]);
    expect(r.dia).toBe('2026-12-05');
    expect(r.entregadas.map((e) => [e.codigo, e.cobro.texto, e.entregoNombre])).toEqual([['PICKUP-53C0921BE319', 'Cobrado: efectivo $79.500', 'Fiambre ODB']]);
    await expect(s.fiambreriaEntregadas({ sub: FIAMBRE_ODB, rol: 'fiambreria' }, 'mañana')).rejects.toThrow('fecha');
    expect(Reflect.getMetadata(ROLES, SalonController.prototype.fiambreriaEntregadas)).toEqual(['fiambreria', 'gerente', 'dueno']);
  });
});

// «¿Dónde están ahí los pedidos que ya están armados para verlos, las últimas 24, 48 horas…?» (Leandro, 9/12/2026)
describe('los armados', () => {
  const nombres = new Map([[FIAMBRE_ODB, 'Fiambre ODB'], [MATIAS, 'Matias Ezequiel Bartacovich']]);
  // PICKUP-FBC5C891CB4D: asignado a fiambrería hace 48 h y nunca arrancó
  const TRABADO = { ...FABIANA, id: 'trabado', qr_retiro: 'PICKUP-FBC5C891CB4D', estado: 'pagado', fiambreria_por: null, listo_en: null, creado_en: '2026-12-03T14:00:00Z' };
  const ENVIO = { ...FABIANA, id: 'envio', canal: 'domicilio', qr_retiro: null, estado: 'en_camino', creado_en: '2026-12-05T12:00:00Z' };

  it('cuentan los envíos y lo asignado a fiambrería; no lo que no tiene fiambre ni lo de otro', () => {
    expect(loArmoFiambreria(ENVIO, o)).toBe(true);
    expect(loArmoFiambreria(TRABADO, o)).toBe(true);
    expect(loArmoFiambreria({ ...FABIANA, fiambreria_por: null, asignado_a: MATIAS }, o)).toBe(false);
    expect(loArmoFiambreria({ ...FABIANA, items: [{ producto_id: 'b', cantidad: 1, precio_unitario: 1, producto: { nombre: 'Vino', categoria: { nombre: 'Vinos' } } }] }, o)).toBe(false);
  });

  it('en qué quedó, en palabras', () => {
    expect(situacionDelArmado(FABIANA)).toEqual({ texto: 'Armado. Espera que lo retiren', tono: 'espera' });
    expect(situacionDelArmado({ ...FABIANA, retirado_en: '2026-12-05T18:00:00Z' }).texto).toBe('Se lo llevó el cliente. Falta cobrar en la caja');
    expect(situacionDelArmado({ ...FABIANA, estado: 'entregado' }).texto).toBe('Se lo llevó el cliente');
    expect(situacionDelArmado(ENVIO).texto).toBe('En camino con el repartidor');
    expect(situacionDelArmado({ ...ENVIO, estado: 'entregado' }).texto).toBe('Entregado por el repartidor');
    expect(situacionDelArmado(TRABADO)).toEqual({ texto: 'Todavía no se armó', tono: 'pendiente' });
    expect(situacionDelArmado({ ...FABIANA, estado: 'cancelado' }).tono).toBe('cancelado');
  });

  it('el cobro: pagado por Mercado Pago, falta cobrar o con qué se cobró', () => {
    expect(cobroDelArmado(FABIANA, [])).toEqual({ cobrado: false, texto: 'Falta cobrar' });
    expect(cobroDelArmado({ ...FABIANA, pagado_en: '2026-12-05T10:00:00Z' }, []).texto).toBe('Pagado con Mercado Pago');
    expect(cobroDelArmado({ ...FABIANA, estado: 'entregado' }, [{ medio: 'efectivo', monto: 79500 }]).texto).toBe('Cobrado: efectivo $79.500');
  });

  it('la tarjeta: quién lo armó y cuándo, quién lo entregó (aunque haya sido la caja)', () => {
    const a = armado(
      { ...FABIANA, estado: 'entregado', creado_en: '2026-12-05T11:00:00Z', retirado_en: '2026-12-05T18:20:00Z', retirado_por: null, entregado_por: MATIAS },
      { esDeFiambreria, pagos: [{ medio: 'tarjeta', monto: 79500 }], nombres, ahora: new Date(AHORA) },
    );
    expect(a).toMatchObject({
      codigo: 'PICKUP-53C0921BE319', envio: false, armadoEn: '2026-12-05T13:19:14Z', entregadoEn: '2026-12-05T18:20:00Z',
      armoNombre: 'Fiambre ODB', entregoNombre: 'Matias Ezequiel Bartacovich', cobro: { cobrado: true, texto: 'Cobrado: tarjeta $79.500' },
    });
    const t = armado(TRABADO, { esDeFiambreria, pagos: [], nombres });
    expect([t.armadoEn, t.entregadoEn, t.armoNombre]).toEqual([null, null, 'Fiambre ODB']);
  });

  it('primero lo que quedó sin armar (lo más viejo arriba), después lo último que pasó', () => {
    const op = { esDeFiambreria, pagos: [], nombres };
    const lista = ordenarArmados([
      armado(FABIANA, op),
      armado({ ...FABIANA, id: 'entregado', estado: 'entregado', retirado_en: '2026-12-05T16:00:00Z' }, op),
      armado({ ...TRABADO, id: 'nuevo', creado_en: '2026-12-05T10:00:00Z' }, op),
      armado(TRABADO, op),
    ]);
    expect(lista.map((a) => a.id)).toEqual(['trabado', 'nuevo', 'entregado', FABIANA.id]);
  });

  it('el servicio: la ventana pedida (24, 48 o 7 días; otra cosa = 24) y solo lo de fiambrería', async () => {
    const pedidos = [FABIANA, ENVIO, { ...FABIANA, id: 'ajeno', fiambreria_por: null, asignado_a: MATIAS }];
    const ors: string[] = [];
    const db: any = {
      from: (tabla: string) => {
        const q: any = {
          select: () => q, order: () => q, limit: () => q, neq: () => q, overlaps: () => q, in: () => q, eq: () => q, contains: () => q,
          or: (f: string) => { if (tabla === 'pedidos') ors.push(f); return q; },
          then: (ok: any) => ok({ data: tabla === 'pedidos' ? pedidos : tabla === 'usuarios' ? [{ id: FIAMBRE_ODB, nombre: 'Fiambre ODB', roles: ['fiambreria'], rol: 'fiambreria' }] : [], error: null }),
        };
        return q;
      },
    };
    const s = new SalonService(db, {} as any, {} as any, {} as any);
    jest.spyOn(s as any, 'sucursalDe').mockResolvedValue(null);
    jest.spyOn(s as any, 'losDeFiambreria').mockResolvedValue(new Set([FIAMBRE_ODB]));
    const r = await s.fiambreriaArmados({ sub: FIAMBRE_ODB, rol: 'fiambreria' }, 48);
    expect(r.horas).toBe(48);
    expect(r.armados.map((a) => a.id).sort()).toEqual([FABIANA.id, 'envio'].sort());
    expect(ors[1]).toBe(`fiambreria_por.not.is.null,asignado_a.in.(${FIAMBRE_ODB})`);
    // lo que sigue sin armar entra siempre, sea del día que sea (PICKUP-FBC5C891CB4D, del 7/12, se caía de 48 h)
    expect(ors[0]).toMatch(/^creado_en\.gte\..+,estado\.in\.\(recibido,pagado,en_preparacion\)$/);
    expect((await s.fiambreriaArmados({ sub: FIAMBRE_ODB, rol: 'fiambreria' }, 5)).horas).toBe(24);
    expect(Reflect.getMetadata(ROLES, SalonController.prototype.fiambreriaArmados)).toEqual(['fiambreria', 'gerente', 'dueno']);
  });
});
