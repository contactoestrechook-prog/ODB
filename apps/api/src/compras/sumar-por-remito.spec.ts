// SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026: «sumar mercaderia por remito que se llame»).
// El stock suma con el remito, queda «por remito, sin factura» y se dice cómo se pagó. Lo que hace
// la base (todo o nada) se prueba en db/pruebas/sumar-por-remito.mjs; acá, lo que la API manda,
// lo que frena antes de tocar nada y quién puede usarlo.
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '../auth/auth.guard';
import { ComprasService } from './compras.service';
import { ComprasController } from './compras.controller';
import { motivosDelPago, puedeSacarDeLaCaja, revisarPago, textoDelPago, PRODUCTOS_EN_EL_MOTIVO } from './remito-pago';

const VARIOS = { id: 'prov-varios', razon_social: 'Proveedores varios (sin clasificar)', rubro: 'varios', activo: true };
const FARINA = { id: 'prov-farina', razon_social: 'La Farina', rubro: null, activo: true };

const PROPIA = { id: 'prov-propia', razon_social: 'Produccion Propia ODB', rubro: null, activo: true };

type Opciones = { remitosPrevios?: any[]; rpcError?: string; factura?: any; cruzados?: any[]; sesiones?: any[]; persona?: any; efectivo?: Record<string, number> };

/** Una base de mentira: anota cada rpc, cada upsert y cada update. */
function base(op: Opciones = {}) {
  const rpcs: { nombre: string; args: any }[] = [];
  const upserts: { tabla: string; filas: any }[] = [];
  const db: any = {
    from: jest.fn((tabla: string) => {
      const filtros: Record<string, unknown> = {};
      let accion = 'select';
      const q: any = {
        select: () => q, insert: () => { accion = 'insert'; return q; }, update: () => { accion = 'update'; return q; },
        upsert: (filas: any) => { upserts.push({ tabla, filas }); return Promise.resolve({ data: null, error: null }); },
        eq: (c: string, v: unknown) => { filtros[c] = v; return q; }, neq: () => q, ilike: (c: string, v: unknown) => { filtros[c] = v; return q; }, in: () => q, is: () => q, gte: () => q, order: () => q, limit: () => q, range: () => q,
        maybeSingle: () => {
          if (tabla === 'proveedores') return Promise.resolve({ data: filtros.id === FARINA.id ? FARINA : filtros.id === PROPIA.id ? PROPIA : filtros.id === VARIOS.id ? VARIOS : null, error: null });
          if (tabla === 'productos') return Promise.resolve({ data: { id: `id-${String(filtros.sku)}` }, error: null });
          if (tabla === 'facturas_proveedor') return Promise.resolve({ data: op.factura ?? null, error: null });
          if (tabla === 'usuarios') return Promise.resolve({ data: op.persona ?? null, error: null });
          if (tabla === 'remitos') return Promise.resolve({ data: { id: 'rem-1', numero: '0001-4567', oc_id: 'oc-1', proveedor: { razon_social: 'La Farina', rubro: null } }, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then: (ok: any, mal: any) => {
          let data: any = [];
          if (tabla === 'proveedores' && filtros.rubro === 'varios') data = [VARIOS];
          if (tabla === 'proveedores' && filtros.razon_social) data = [PROPIA, { id: 'prov-otra', razon_social: 'La Propia SRL' }];
          if (tabla === 'remitos' && accion === 'select') data = op.remitosPrevios ?? [];
          if (tabla === 'remitos' && accion === 'update') data = op.cruzados ?? [];
          if (tabla === 'productos') data = [{ sku: 'P1', nombre: 'Pan de campo', categoria: { margen_sugerido: 50 } }, { sku: 'P2', nombre: 'Medialuna', categoria: { margen_sugerido: 40 } }];
          if (tabla === 'productos' && filtros.produccion_propia) data = [{ sku: 'BOX' }];
          else if (tabla === 'productos') data = [...data, { sku: 'BOX', nombre: 'Combo Picada Box', costo: 29919, categoria: { margen_sugerido: 50 } }];
          if (tabla === 'ordenes_compra_items') data = [{ cantidad_recibida: 10, producto: { nombre: 'Pan de campo' } }];
          if (tabla === 'facturas_proveedor_items') data = [];
          if (tabla === 'sesiones_caja') data = op.sesiones ?? [];
          return Promise.resolve({ data, error: null }).then(ok, mal);
        },
      };
      return q;
    }),
    rpc: jest.fn((nombre: string, args: any) => {
      rpcs.push({ nombre, args });
      if (nombre === 'sumar_por_remito') {
        if (op.rpcError) return Promise.resolve({ data: null, error: { message: op.rpcError } });
        return Promise.resolve({ data: { oc_id: 'oc-1', remito_id: 'rem-1', total: 16000, repreciados: 2, recepciones_cerradas: args.p_datos.recepciones.length, pago: { forma: args.p_datos.pago.forma, monto: args.p_datos.pago.monto, medio: args.p_datos.pago.medio ?? null, caja: args.p_datos.pago.forma === 'caja' ? 'Caja Administración' : null } }, error: null });
      }
      if (nombre === 'efectivo_en_caja') return Promise.resolve({ data: op.efectivo?.[args.p_sesion] ?? 0, error: null });
      if (nombre === 'pagar_remito') return Promise.resolve({ data: { forma: args.p_pago.forma, monto: args.p_pago.monto, medio: args.p_pago.medio ?? null, caja: null }, error: null });
      return Promise.resolve({ data: { ok: true }, error: null });
    }),
  };
  return { db, rpcs, upserts };
}

const SESION = '11111111-2222-3333-4444-555555555555';
const remito = (extra: Record<string, unknown> = {}) => ({
  proveedorId: FARINA.id, sucursalId: 'suc-st', numeroRemito: '0001-4567',
  items: [{ sku: 'P1', cantidad: 10, costo: 1000 }, { sku: 'P2', cantidad: 24, costo: 250 }],
  pago: { forma: 'a_pagar', monto: 16000 },
  ...extra,
}) as any;
const datosDe = (rpcs: { nombre: string; args: any }[]) => rpcs.find((r) => r.nombre === 'sumar_por_remito')!.args.p_datos;

describe('¿cómo se pagó? (antes de tocar nada)', () => {
  it('las cuatro formas', () => {
    expect(revisarPago({ forma: 'a_pagar', monto: 16000 })).toEqual({ forma: 'a_pagar', monto: 16000, medio: null, nota: null, sesionId: null });
    expect(revisarPago({ forma: 'caja', monto: '15500.5', sesionId: SESION })).toMatchObject({ forma: 'caja', monto: 15500.5, sesionId: SESION });
    expect(revisarPago({ forma: 'caja_dueno', monto: 16000 })).toMatchObject({ forma: 'caja_dueno' });
    expect(revisarPago({ forma: 'otro', monto: 16000, medio: 'transferencia', nota: '  Galicia  ' })).toMatchObject({ medio: 'transferencia', nota: 'Galicia' });
  });
  it('lo que falta, en castellano', () => {
    expect(revisarPago(undefined)).toBe('Elegí cómo se pagó');
    expect(revisarPago({ forma: 'fiado', monto: 1 })).toBe('Elegí cómo se pagó');
    expect(revisarPago({ forma: 'a_pagar', monto: 0 })).toBe('Poné cuánto queda a pagar (mayor a cero)');
    expect(revisarPago({ forma: 'otro', monto: 'mil', medio: 'cheque' })).toBe('Poné cuánto se pagó (mayor a cero)');
    expect(revisarPago({ forma: 'caja', monto: 10 })).toBe('Elegí de qué caja salió la plata');
    expect(revisarPago({ forma: 'caja', monto: 10, sesionId: 'cualquiera' })).toBe('Elegí de qué caja salió la plata');
    expect(revisarPago({ forma: 'otro', monto: 10 })).toBe('Elegí con qué se pagó');
    expect(revisarPago({ forma: 'otro', monto: 10, medio: 'otro' })).toBe('Contá con qué se pagó');
    // al pagar algo que quedó a pagar, «todavía no» no vale
    expect(revisarPago({ forma: 'a_pagar', monto: 10 }, { aPagar: false })).toBe('Elegí cómo se pagó');
  });
  it('los centavos no se pierden', () => {
    expect(revisarPago({ forma: 'a_pagar', monto: 288723.404 })).toMatchObject({ monto: 288723.4 });
  });
});

describe('quién saca plata de qué caja', () => {
  const romina = { id: 'u-romina', roles: ['administrativo', 'cajero'], permisos: ['caja_administracion'] };
  const jaqui = { id: 'u-jaqui', roles: ['dueno'], permisos: ['caja_administracion'] };
  const sinLlave = { id: 'u-otro', roles: ['dueno'], permisos: [] };
  it('Caja Administración: solo con la llave, ni el rol de dueño alcanza', () => {
    const adm = { usuarioId: 'u-romina', permiso: 'caja_administracion' };
    expect(puedeSacarDeLaCaja(adm, romina)).toBe(true);
    expect(puedeSacarDeLaCaja(adm, jaqui)).toBe(true);
    expect(puedeSacarDeLaCaja(adm, sinLlave)).toBe(false);
  });
  it('una caja sin llave: quien la abrió, un gerente o un dueño', () => {
    const deBrenda = { usuarioId: 'u-brenda', permiso: null };
    expect(puedeSacarDeLaCaja(deBrenda, romina)).toBe(false);
    expect(puedeSacarDeLaCaja({ usuarioId: 'u-romina', permiso: null }, romina)).toBe(true);
    expect(puedeSacarDeLaCaja(deBrenda, jaqui)).toBe(true);
    expect(puedeSacarDeLaCaja(deBrenda, { id: 'u-g', roles: ['gerente'], permisos: [] })).toBe(true);
  });
});

describe('lo que queda escrito en la caja', () => {
  it('en renglones: el remito, el proveedor y lo que entró', () => {
    const { caja, dueno } = motivosDelPago({ numero: '0001-4567', proveedor: 'La Farina', renglones: [{ nombre: 'Pan de campo', cantidad: 10 }, { nombre: 'Queso', cantidad: 1.05 }] });
    expect(caja.split('\n')).toEqual(['Pago de mercadería por el remito 0001-4567', 'Proveedor: La Farina', '10 × Pan de campo', '1,05 × Queso']);
    expect(dueno).toBe('Mercadería por el remito 0001-4567 · La Farina · 2 productos');
  });
  it('sin número y sin proveedor también se entiende; con muchos productos se corta', () => {
    const muchos = Array.from({ length: PRODUCTOS_EN_EL_MOTIVO + 3 }, (_, i) => ({ nombre: `Producto ${i + 1}`, cantidad: 1 }));
    const { caja, dueno } = motivosDelPago({ numero: null, proveedor: null, renglones: muchos });
    expect(caja).toMatch(/^Pago de mercadería por un remito sin número\nProveedor: sin proveedor\n/);
    expect(caja.split('\n').at(-1)).toBe('y 3 productos más');
    expect(dueno.length).toBeLessThanOrEqual(200);
  });
  it('cómo se pagó, para una persona', () => {
    expect(textoDelPago({ forma: 'a_pagar' })).toBe('Queda a pagar');
    expect(textoDelPago({ forma: 'caja', caja: 'Caja Administración' })).toBe('En efectivo de la Caja Administración');
    expect(textoDelPago({ forma: 'caja_dueno' })).toBe('Lo pagó el dueño (caja del dueño)');
    expect(textoDelPago({ forma: 'otro', medio: 'mp' })).toBe('Con Mercado Pago');
    expect(textoDelPago({ forma: 'otro', medio: 'otro', nota: 'canje' })).toBe('Con otro medio: canje');
  });
});

describe('sumar por remito', () => {
  it('con proveedor: manda todo junto a la base, con el costo y el precio, y aprende el vínculo', async () => {
    const { db, rpcs, upserts } = base();
    const r = await new ComprasService(db).sumarPorRemito(remito(), 'u-romina');
    const d = datosDe(rpcs);
    expect(d).toMatchObject({ usuario_id: 'u-romina', proveedor_id: FARINA.id, sucursal_id: 'suc-st', numero_remito: '0001-4567', archivo_url: null, recepciones: [] });
    expect(d.items).toEqual([
      { producto_id: 'id-P1', cantidad: 10, costo_unitario: 1000, lote: null, vencimiento: null },
      { producto_id: 'id-P2', cantidad: 24, costo_unitario: 250, lote: null, vencimiento: null },
    ]);
    expect(d.items_precio.map((x: any) => x.sku)).toEqual(['P1', 'P2']);
    expect(d.pago).toMatchObject({ forma: 'a_pagar', monto: 16000 });
    expect(d.pago.motivo_caja).toMatch(/Proveedor: La Farina\n10 × Pan de campo\n24 × Medialuna/);
    expect(upserts.some((u) => u.tabla === 'proveedor_productos')).toBe(true);
    expect(r).toMatchObject({ ok: true, remitoId: 'rem-1', total: 16000, proveedor: 'La Farina', pago: { forma: 'a_pagar', texto: 'Queda a pagar' } });
  });

  it('sin proveedor: va a «Proveedores varios», no cambia costo ni precio, no aprende y no cierra recepciones', async () => {
    const { db, rpcs, upserts } = base();
    const r = await new ComprasService(db).sumarPorRemito(remito({ proveedorId: null, recepcionIds: ['rec-1'], pago: { forma: 'otro', monto: 16000, medio: 'transferencia' } }), 'u-romina');
    const d = datosDe(rpcs);
    expect(d.proveedor_id).toBe(VARIOS.id);
    expect(d.items_precio).toBeNull();
    expect(d.recepciones).toEqual([]);
    expect(d.pago.motivo_caja).toMatch(/Proveedor: sin proveedor/);
    expect(upserts).toEqual([]);
    expect(r.proveedor).toBeNull();
    expect(r.pago.texto).toBe('Con transferencia');
  });

  // Leandro, 23/12/2026: «tienen que poder avanzar sin poner costo y sin marcar quién pagó»
  describe('producción propia: sin costo y sin decir cómo se pagó', () => {
    const picada = { sku: 'BOX', cantidad: 20, costo: null };
    it('con el proveedor de producción propia, cualquier producto', async () => {
      const { db, rpcs } = base();
      const r = await new ComprasService(db).sumarPorRemito(remito({ proveedorId: PROPIA.id, items: [picada, { sku: 'P1', cantidad: 2, costo: '' }], pago: undefined }), 'u-romina');
      const d = datosDe(rpcs);
      expect(d.pago).toMatchObject({ forma: 'produccion_propia', sesion_id: null });
      // queda anotado el costo del catálogo, y ni el costo ni el precio cambian
      expect(d.items[0]).toMatchObject({ producto_id: 'id-BOX', cantidad: 20, costo_unitario: 29919 });
      expect(d.items_precio).toBeNull();
      expect(r.pago).toMatchObject({ forma: 'produccion_propia', monto: 0, texto: 'Producción propia: no se paga' });
    });
    it('con otro proveedor o sin proveedor, si todos los productos se hacen en ODB', async () => {
      for (const proveedorId of [FARINA.id, null]) {
        const { db, rpcs } = base();
        await new ComprasService(db).sumarPorRemito(remito({ proveedorId, items: [picada], pago: undefined }), 'u-romina');
        expect(datosDe(rpcs).pago.forma).toBe('produccion_propia');
      }
    });
    it('mezclado con mercadería comprada: la picada va sin costo, pero lo comprado pide costo y pago', async () => {
      const { db, rpcs } = base();
      const s = new ComprasService(db);
      await expect(s.sumarPorRemito(remito({ items: [picada, { sku: 'P1', cantidad: 1, costo: 100 }], pago: undefined }), 'u-romina')).rejects.toThrow(/Elegí cómo se pagó/);
      await expect(s.sumarPorRemito(remito({ items: [picada, { sku: 'P1', cantidad: 1, costo: null }] }), 'u-romina')).rejects.toThrow(/P1: falta el costo/);
      expect(rpcs).toEqual([]);
      await s.sumarPorRemito(remito({ items: [picada, { sku: 'P1', cantidad: 1, costo: 100 }], pago: { forma: 'a_pagar', monto: 100 } }), 'u-romina');
      expect(datosDe(rpcs).items_precio.map((x: any) => x.sku)).toEqual(['P1']);
    });
    it('si igual ponen costo o dicen cómo se pagó, vale lo que pusieron', async () => {
      const { db, rpcs } = base();
      await new ComprasService(db).sumarPorRemito(remito({ proveedorId: PROPIA.id, items: [{ ...picada, costo: 30000 }], pago: { forma: 'a_pagar', monto: 600000 } }), 'u-romina');
      expect(datosDe(rpcs).items[0].costo_unitario).toBe(30000);
      expect(datosDe(rpcs).pago.forma).toBe('a_pagar');
    });
    it('la cantidad se sigue pidiendo, y nadie puede mandar esa forma a mano', async () => {
      const { db, rpcs } = base();
      const s = new ComprasService(db);
      await expect(s.sumarPorRemito(remito({ proveedorId: PROPIA.id, items: [{ ...picada, cantidad: 0 }], pago: undefined }), 'u-romina')).rejects.toThrow(/cantidad/);
      await expect(s.sumarPorRemito(remito({ pago: { forma: 'produccion_propia' } }), 'u-romina')).rejects.toThrow(/Elegí cómo se pagó/);
      expect(rpcs).toEqual([]);
    });
    it('la pantalla sabe cuáles son; «La Propia SRL» no', async () => {
      const { db } = base({ persona: { id: 'u-romina', rol: 'administrativo', activo: true } });
      expect((await new ComprasService(db).opcionesPagoRemito('u-romina')).produccionPropia).toEqual({ proveedores: [PROPIA.id], skus: ['BOX'] });
    });
  });

  it('cada forma de pago llega a la base como corresponde', async () => {
    for (const [pago, esperado] of [
      [{ forma: 'caja', monto: 16000, sesionId: SESION }, { forma: 'caja', sesion_id: SESION, medio: null }],
      [{ forma: 'caja_dueno', monto: 16000 }, { forma: 'caja_dueno', sesion_id: null }],
      [{ forma: 'otro', monto: 15000, medio: 'cheque', nota: 'Cheque 123' }, { forma: 'otro', monto: 15000, medio: 'cheque', nota: 'Cheque 123' }],
      [{ forma: 'a_pagar', monto: 16000 }, { forma: 'a_pagar', sesion_id: null, medio: null }],
    ] as const) {
      const { db, rpcs } = base();
      await new ComprasService(db).sumarPorRemito(remito({ pago }), 'u-romina');
      expect(datosDe(rpcs).pago).toMatchObject(esperado);
      expect(datosDe(rpcs).pago.motivo_dueno).toMatch(/^Mercadería por el remito 0001-4567 · La Farina · 2 productos$/);
    }
  });

  it('lo que está mal frena ANTES de tocar la base (ni stock, ni pago, ni foto)', async () => {
    const casos: [any, RegExp][] = [
      [remito({ pago: undefined }), /Elegí cómo se pagó/],
      [remito({ pago: { forma: 'caja', monto: 100 } }), /de qué caja/],
      [remito({ items: [] }), /al menos un producto/],
      [remito({ items: [{ sku: 'P1', cantidad: 10, costo: '' }] }), /falta el costo/],
      [remito({ items: [{ sku: 'P1', cantidad: 0, costo: 10 }] }), /cantidad tiene que ser un número mayor a cero/],
      [remito({ items: [{ sku: '', cantidad: 1, costo: 10 }] }), /falta elegir a qué producto/],
      [remito({ sucursalId: '' }), /Elegí la sucursal/],
      [remito({ proveedorId: 'no-existe' }), /no existe/],
    ];
    for (const [dto, error] of casos) {
      const { db, rpcs } = base();
      const subir = jest.fn(async () => 'remitos/2026-12/x.jpg');
      await expect(new ComprasService(db).sumarPorRemito(dto, 'u-romina', subir)).rejects.toThrow(error);
      expect(rpcs).toEqual([]);
      expect(subir).not.toHaveBeenCalled();
    }
    // sin saber quién es, tampoco
    const { db } = base();
    await expect(new ComprasService(db).sumarPorRemito(remito(), undefined)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('el mismo remito del mismo proveedor no entra dos veces, salvo que digan que es otro', async () => {
    const previos = [{ id: 'r-viejo', numero: '1-4567', creado_en: '2026-12-02T15:00:00Z', estado: 'sin_factura', quien: { nombre: 'Romina' } }];
    const { db, rpcs } = base({ remitosPrevios: previos });
    const err = await new ComprasService(db).sumarPorRemito(remito(), 'u-romina').catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ repetido: true, message: expect.stringMatching(/El remito 0001-4567 de La Farina ya se cargó el 2\/12 \(Romina\)/) });
    expect(rpcs).toEqual([]);
    await new ComprasService(db).sumarPorRemito(remito({ permitirDuplicado: true }), 'u-romina');
    expect(rpcs.map((r) => r.nombre)).toContain('sumar_por_remito');
  });

  it('la foto se sube recién cuando todo está bien, y va con el remito', async () => {
    const { db, rpcs } = base();
    const subir = jest.fn(async () => 'remitos/2026-12/foto.jpg');
    await new ComprasService(db).sumarPorRemito(remito(), 'u-romina', subir);
    expect(subir).toHaveBeenCalledTimes(1);
    expect(datosDe(rpcs).archivo_url).toBe('remitos/2026-12/foto.jpg');
  });

  it('si la base no lo acepta, no aprende nada y lo dice en castellano', async () => {
    const { db, upserts } = base({ rpcError: 'La Caja 1 ya se cerró: elegí otra caja abierta' });
    await expect(new ComprasService(db).sumarPorRemito(remito({ pago: { forma: 'caja', monto: 1, sesionId: SESION } }), 'u-romina')).rejects.toThrow('La Caja 1 ya se cerró: elegí otra caja abierta');
    expect(upserts).toEqual([]);
    const otra = base({ rpcError: 'Renglon invalido (cantidad o costo)' });
    await expect(new ComprasService(otra.db).sumarPorRemito(remito(), 'u-romina')).rejects.toThrow('Hay un renglón con la cantidad o el costo mal: revisalo');
  });

  it('dos renglones del mismo producto se juntan (el costo no se pisa)', async () => {
    const { db, rpcs } = base();
    await new ComprasService(db).sumarPorRemito(remito({ items: [{ sku: 'P1', cantidad: 10, costo: 1000 }, { sku: 'P1', cantidad: 2, costo: 0 }] }), 'u-romina');
    expect(datosDe(rpcs).items).toEqual([{ producto_id: 'id-P1', cantidad: 12, costo_unitario: 833.33, lote: null, vencimiento: null }]);
  });
});

describe('las cajas que ofrece «¿Cómo se pagó?»', () => {
  const sesiones = [
    { id: 's-adm', usuario_id: 'u-romina', abierta_en: '2026-12-03T11:00:00Z', caja: { nombre: 'Caja Administración', permiso: 'caja_administracion', sucursal: { id: 'st', nombre: 'Suc Sant Thomas' } }, usuario: { nombre: 'Romina' } },
    { id: 's-brenda', usuario_id: 'u-brenda', abierta_en: '2026-11-27T15:28:00Z', caja: { nombre: 'Caja 1', permiso: null, sucursal: { id: 'st', nombre: 'Suc Sant Thomas' } }, usuario: { nombre: 'Brenda' } },
  ];
  it('Romina (administración): la Caja Administración, con cuánto hay; la de Brenda no', async () => {
    const { db } = base({ sesiones, persona: { id: 'u-romina', rol: 'administrativo', roles: ['administrativo', 'cajero'], permisos: ['caja_administracion'], activo: true }, efectivo: { 's-adm': 35200.5 } });
    const o = await new ComprasService(db).opcionesPagoRemito('u-romina');
    expect(o.cajas).toEqual([expect.objectContaining({ sesionId: 's-adm', caja: 'Caja Administración', propia: true, hay: 35200.5 })]);
    expect(o.cajaDueno).toBe(false);
    expect(o.sinProveedor).toEqual({ id: VARIOS.id, nombre: VARIOS.razon_social });
  });
  it('Juan Pablo (dueño, con las dos llaves): las dos cajas y la caja del dueño', async () => {
    const { db } = base({ sesiones, persona: { id: 'u-juan', rol: 'dueno', roles: ['dueno'], permisos: ['caja_dueno', 'caja_administracion'], activo: true } });
    const o = await new ComprasService(db).opcionesPagoRemito('u-juan');
    expect(o.cajas.map((c) => c.sesionId)).toEqual(['s-adm', 's-brenda']);
    expect(o.cajaDueno).toBe(true);
  });
  it('dado de baja o sin sesión: nada', async () => {
    const { db } = base({ sesiones, persona: { id: 'u-x', rol: 'dueno', activo: false } });
    await expect(new ComprasService(db).opcionesPagoRemito('u-x')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('pagar después lo que quedó a pagar', () => {
  it('no se puede «pagar» con «todavía no»', async () => {
    const { db, rpcs } = base();
    await expect(new ComprasService(db).pagarRemito('rem-1', { forma: 'a_pagar', monto: 1 }, 'u-romina')).rejects.toBeInstanceOf(BadRequestException);
    expect(rpcs).toEqual([]);
  });
  it('con la caja: el motivo nombra el remito, el proveedor y lo que entró', async () => {
    const { db, rpcs } = base();
    const r = await new ComprasService(db).pagarRemito('rem-1', { forma: 'caja', monto: 16000, sesionId: SESION }, 'u-romina');
    const p = rpcs.find((x) => x.nombre === 'pagar_remito')!.args;
    expect(p).toMatchObject({ p_remito: 'rem-1', p_usuario: 'u-romina', p_pago: { forma: 'caja', sesion_id: SESION, monto: 16000 } });
    expect(p.p_pago.motivo_caja).toBe('Pago de mercadería por el remito 0001-4567\nProveedor: La Farina\n10 × Pan de campo');
    expect(r.ok).toBe(true);
  });
});

describe('cuando llega la factura de un remito ya pagado', () => {
  it('lo pagado con el remito queda como pago de la factura, hasta el saldo', async () => {
    const { db, rpcs } = base({ factura: { monto: 18000, monto_pagado: 0, estado: 'pendiente' }, cruzados: [{ id: 'rem-1', numero: '0001-4567', pago_forma: 'caja', pago_monto: 16000, pago_medio: 'efectivo' }] });
    const r = await new ComprasService(db).confirmarConciliacion('fac-1', ['rem-1'], 'u-ana');
    const pago = rpcs.find((x) => x.nombre === 'registrar_pago_factura')!.args;
    expect(pago).toMatchObject({ p_factura: 'fac-1', p_monto: 16000, p_medio: 'efectivo', p_usuario: 'u-ana' });
    expect(pago.p_nota).toBe('Pagado al recibir la mercadería con el remito 0001-4567');
    expect(r.pagoDelRemito).toEqual({ monto: 16000 });
  });
  it('si se pagó de más, solo hasta el saldo', async () => {
    const { db, rpcs } = base({ factura: { monto: 15000, monto_pagado: 5000, estado: 'parcial' }, cruzados: [{ numero: null, pago_forma: 'otro', pago_monto: 16000, pago_medio: 'transferencia' }] });
    await new ComprasService(db).confirmarConciliacion('fac-1', ['rem-1'], 'u-ana');
    expect(rpcs.find((x) => x.nombre === 'registrar_pago_factura')!.args).toMatchObject({ p_monto: 10000, p_medio: 'transferencia' });
  });
  it('lo que quedó a pagar, una factura ya pagada o un remito que ya estaba cruzado: no se toca nada', async () => {
    for (const op of [
      { factura: { monto: 1000, monto_pagado: 0, estado: 'pendiente' }, cruzados: [{ pago_forma: 'a_pagar', pago_monto: 1000 }] },
      { factura: { monto: 1000, monto_pagado: 1000, estado: 'pagada' }, cruzados: [{ pago_forma: 'caja', pago_monto: 1000 }] },
      { factura: { monto: 1000, monto_pagado: 0, estado: 'pendiente' }, cruzados: [] },
    ]) {
      const { db, rpcs } = base(op);
      const r = await new ComprasService(db).confirmarConciliacion('fac-1', ['rem-1'], 'u-ana');
      expect(rpcs.map((x) => x.nombre)).not.toContain('registrar_pago_factura');
      expect(r.pagoDelRemito).toBeUndefined();
    }
  });
});

// Quién puede: los mismos que la entrada directa. Administración entra por comprador.
async function entrar(handler: (...a: any[]) => unknown, usuario: Record<string, unknown>) {
  const req: any = { headers: { authorization: 'Bearer x' } };
  const guard = new AuthGuard({ verifyAsync: async () => ({ sub: 'u', ...usuario }) } as any, new Reflector());
  const ctx: any = { getHandler: () => handler, getClass: () => ComprasController, switchToHttp: () => ({ getRequest: () => req }) };
  await guard.canActivate(ctx);
  return req.usuario;
}

describe('quién puede sumar por remito', () => {
  const rutas = ['sumarPorRemito', 'opcionesSumarPorRemito', 'remitosAPagar', 'pagarRemito', 'fotoRemito'] as const;
  it('Romina y Ana (administración + caja), Jaqueline y Juan Pablo (dueños), comprador y gerente', async () => {
    for (const ruta of rutas) {
      const h = (ComprasController.prototype as any)[ruta];
      expect((await entrar(h, { rol: 'administrativo', roles: ['administrativo', 'cajero'] })).rol).toBe('administrativo');
      expect((await entrar(h, { rol: 'dueno', roles: ['dueno'] })).rol).toBe('dueno');
      expect((await entrar(h, { rol: 'comprador' })).rol).toBe('comprador');
      expect((await entrar(h, { rol: 'gerente' })).rol).toBe('gerente');
    }
  });
  it('caja, depósito, fiambrería y salón, no', async () => {
    for (const ruta of rutas) {
      const h = (ComprasController.prototype as any)[ruta];
      for (const rol of ['cajero', 'deposito', 'fiambreria', 'op_salon', 'repartidor']) {
        await expect(entrar(h, { rol, roles: [rol] })).rejects.toBeInstanceOf(ForbiddenException);
      }
    }
  });
});
