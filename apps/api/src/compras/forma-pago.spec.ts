// FECHA Y FORMA DE PAGO DESDE LA CARGA DE LA FACTURA (3/12/2026). Leandro: «que en la carga de
// la factura tb podamos poner la fecha de pago de la factura y la forma de pago de la misma asi
// cuando pasa al otro modulo ya pasa con la informacion completa».
import { readFileSync } from 'fs';
import { join } from 'path';
import { ComprasService } from './compras.service';
import { FORMAS_PAGO, formaDePagoEnPalabras, hoyEnArgentina, pagoAnotadoEnLaCarga } from './forma-pago';

const HOY = '2026-12-03';

describe('la fecha y la forma de pago que se anotan en la factura', () => {
  it('son opcionales: vacías quedan vacías', () => {
    expect(pagoAnotadoEnLaCarga({}, false, HOY)).toEqual({ fecha_pago: null, forma_pago: null });
    expect(pagoAnotadoEnLaCarga({ fechaPago: '', formaPago: '  ' }, true, HOY)).toEqual({ fecha_pago: null, forma_pago: null });
    expect(pagoAnotadoEnLaCarga(null, false, HOY)).toEqual({ fecha_pago: null, forma_pago: null });
  });
  it('la que todavía no se pagó puede llevar una fecha que viene', () => {
    expect(pagoAnotadoEnLaCarga({ fechaPago: '2026-12-15', formaPago: 'transferencia' }, false, HOY)).toEqual({ fecha_pago: '2026-12-15', forma_pago: 'transferencia' });
  });
  it('la que ya está pagada no puede tener una fecha posterior a hoy', () => {
    expect(() => pagoAnotadoEnLaCarga({ fechaPago: '2026-12-04' }, true, HOY)).toThrow('La factura figura como pagada: la fecha de pago no puede ser posterior a hoy.');
    expect(pagoAnotadoEnLaCarga({ fechaPago: HOY, formaPago: 'efectivo' }, true, HOY)).toEqual({ fecha_pago: HOY, forma_pago: 'efectivo' });
  });
  it('solo las formas del pago de la factura; nada inventado', () => {
    for (const forma of Object.keys(FORMAS_PAGO)) expect(pagoAnotadoEnLaCarga({ formaPago: forma }, false, HOY).forma_pago).toBe(forma);
    expect(() => pagoAnotadoEnLaCarga({ formaPago: 'bitcoin' }, false, HOY)).toThrow(/transferencia, efectivo, cheque, Mercado Pago u otro/);
  });
  it('una fecha que no existe no pasa', () => {
    expect(() => pagoAnotadoEnLaCarga({ fechaPago: '2026-02-30' }, false, HOY)).toThrow('La fecha de pago no es una fecha válida.');
    expect(() => pagoAnotadoEnLaCarga({ fechaPago: '10/12/2026' }, false, HOY)).toThrow('La fecha de pago no es una fecha válida.');
  });
  it('en palabras, nunca el código', () => {
    expect(formaDePagoEnPalabras('mp')).toBe('Mercado Pago');
    expect(formaDePagoEnPalabras('transferencia')).toBe('Transferencia');
    expect(formaDePagoEnPalabras('cheque_tercero')).toBe('cheque tercero');
    expect(formaDePagoEnPalabras(null)).toBe('');
  });
  it('hoy es el de Buenos Aires, no el de Londres', () => {
    // 3/12 a las 22:30 en Buenos Aires ya es 4/12 en UTC
    expect(hoyEnArgentina(new Date('2026-12-04T01:30:00Z'))).toBe('2026-12-03');
  });
  it('la pantalla usa la misma lista (apps/admin/app/lib/forma-pago.ts)', () => {
    const panel = readFileSync(join(__dirname, '../../../admin/app/lib/forma-pago.ts'), 'utf8');
    const pares = [...panel.matchAll(/\{ valor: '([a-z_]+)', etiqueta: '([^']+)' \}/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pares)).toEqual(FORMAS_PAGO);
  });
});

// una base de mentira que anota lo que se guarda en cada tabla y las RPC que se llaman
function dbFalsa(factura: Record<string, unknown> | null = { estado: 'pendiente' }) {
  const guardado: { tabla: string; fila: any }[] = [];
  const cambiado: { tabla: string; fila: any }[] = [];
  const rpcs: { nombre: string; args: any }[] = [];
  const db: any = {
    from: jest.fn((tabla: string) => {
      const q: any = {
        select: () => q, upsert: () => q,
        insert: (fila: any) => { guardado.push({ tabla, fila }); return q; },
        update: (fila: any) => { cambiado.push({ tabla, fila }); return q; },
        eq: () => q, neq: () => q, in: () => q, is: () => q, gt: () => q, gte: () => q, lt: () => q, not: () => q, order: () => q, limit: () => q, range: () => q,
        maybeSingle: () => Promise.resolve({ data: tabla === 'productos' ? { id: 'p-1' } : tabla === 'facturas_proveedor' ? factura : null, error: null }),
        single: () => Promise.resolve({ data: { id: 'f-nueva' }, error: null }),
        then: (ok: any, mal: any) => Promise.resolve({ data: [], error: null }).then(ok, mal),
      };
      return q;
    }),
    rpc: jest.fn((nombre: string, args: any) => {
      rpcs.push({ nombre, args });
      return Promise.resolve({ data: nombre === 'recibir_compra_directa' ? { oc_id: 'oc-1', remito_id: 'rem-1' } : { ok: true }, error: null });
    }),
  };
  return { db, guardado, cambiado, rpcs };
}

const entrada = (factura: Record<string, unknown>) => ({
  proveedorId: 'prov-1', sucursalId: 's-1', usuarioId: 'u-anabella',
  items: [{ sku: 'Q1', cantidad: 12, costo: 1000 }],
  factura: { numero: '0001-00000123', total: 12000, ...factura },
});

describe('la carga por foto guarda la fecha y la forma de pago', () => {
  it('pagada al cargarla: nace pagada con el día y la forma, sin un pago aparte (así se puede anular)', async () => {
    const { db, guardado } = dbFalsa();
    await new ComprasService(db).entradaDirecta(entrada({ pagada: true, fechaPago: '2026-12-01', formaPago: 'efectivo' }) as any);
    const f = guardado.find((g) => g.tabla === 'facturas_proveedor')?.fila;
    expect(f).toMatchObject({ estado: 'pagada', monto_pagado: 12000, fecha_pago: '2026-12-01', forma_pago: 'efectivo' });
    expect(guardado.some((g) => g.tabla === 'facturas_proveedor_pagos')).toBe(false);
  });
  it('sin pagar: queda pendiente con cuándo y cómo se piensa pagar', async () => {
    const { db, guardado } = dbFalsa();
    await new ComprasService(db).entradaDirecta(entrada({ fechaPago: '2027-01-10', formaPago: 'transferencia' }) as any);
    expect(guardado.find((g) => g.tabla === 'facturas_proveedor')?.fila).toMatchObject({ estado: 'pendiente', monto_pagado: 0, fecha_pago: '2027-01-10', forma_pago: 'transferencia' });
  });
  it('sin datos de pago, como siempre', async () => {
    const { db, guardado } = dbFalsa();
    await new ComprasService(db).entradaDirecta(entrada({}) as any);
    expect(guardado.find((g) => g.tabla === 'facturas_proveedor')?.fila).toMatchObject({ estado: 'pendiente', fecha_pago: null, forma_pago: null });
  });
  it('una forma que no existe o una pagada con fecha que viene frenan ANTES de tocar el stock', async () => {
    for (const mal of [{ formaPago: 'bitcoin' }, { pagada: true, fechaPago: '2099-01-01' }]) {
      const { db, rpcs, guardado } = dbFalsa();
      await expect(new ComprasService(db).entradaDirecta(entrada(mal) as any)).rejects.toThrow();
      expect(rpcs).toEqual([]);
      expect(guardado).toEqual([]);
    }
  });
});

describe('la carga a mano guarda la fecha y la forma de pago', () => {
  it('factura pagada: con su día y su forma', async () => {
    const { db, guardado } = dbFalsa();
    await new ComprasService(db).registrarFactura({ proveedorId: 'prov-1', numero: 'A-1', monto: 5000, pagada: true, fechaPago: '2026-12-02', formaPago: 'mp' }, 'u-romina');
    expect(guardado.find((g) => g.tabla === 'facturas_proveedor')?.fila).toMatchObject({ estado: 'pagada', monto_pagado: 5000, fecha_pago: '2026-12-02', forma_pago: 'mp' });
    expect(guardado.some((g) => g.tabla === 'facturas_proveedor_pagos')).toBe(false);
  });
  it('una nota de crédito no se paga: no se anota', async () => {
    const { db, guardado } = dbFalsa();
    await new ComprasService(db).registrarFactura({ proveedorId: 'prov-1', numero: 'NC-1', tipo: 'nota_credito', monto: 500, fechaPago: '2026-12-02', formaPago: 'mp' }, 'u-romina');
    expect(guardado.find((g) => g.tabla === 'facturas_proveedor')?.fila).toMatchObject({ fecha_pago: null, forma_pago: null });
  });
});

describe('el pago desde Facturas de compra lleva su día y su forma', () => {
  it('pasa la fecha y la forma elegidas a la base', async () => {
    const { db, rpcs } = dbFalsa();
    await new ComprasService(db).pagoFactura('f-1', { monto: 1000, medio: 'cheque', fecha: '2026-12-01', nota: 'ch 123' }, 'u-anabella');
    expect(rpcs).toEqual([{ nombre: 'registrar_pago_factura', args: { p_factura: 'f-1', p_monto: 1000, p_medio: 'cheque', p_nota: 'ch 123', p_usuario: 'u-anabella', p_fecha: '2026-12-01' } }]);
  });
  it('sin fecha, la pone la base (hoy); sin forma, transferencia como antes', async () => {
    const { db, rpcs } = dbFalsa();
    await new ComprasService(db).pagoFactura('f-1', { monto: 1000 }, 'u-anabella');
    expect(rpcs[0].args).toMatchObject({ p_medio: 'transferencia', p_fecha: null });
  });
  it('una forma inventada no llega a la base', async () => {
    const { db, rpcs } = dbFalsa();
    await expect(new ComprasService(db).pagoFactura('f-1', { monto: 1000, medio: 'trueque' }, 'u-anabella')).rejects.toThrow(/Mercado Pago u otro/);
    expect(rpcs).toEqual([]);
  });
});

describe('la fecha y la forma se corrigen en la ficha de la factura', () => {
  it('se guardan como cualquier otro dato', async () => {
    const { db, cambiado } = dbFalsa({ estado: 'pendiente' });
    await new ComprasService(db).editarFactura('f-1', { fechaPago: '2027-02-01', formaPago: 'cheque' }, 'u-jp');
    expect(cambiado.find((c) => c.tabla === 'facturas_proveedor')?.fila).toEqual({ fecha_pago: '2027-02-01', forma_pago: 'cheque' });
  });
  it('una pagada no pasa a tener una fecha de pago que viene', async () => {
    const { db, cambiado } = dbFalsa({ estado: 'pagada' });
    await expect(new ComprasService(db).editarFactura('f-1', { fechaPago: '2099-01-01' }, 'u-jp')).rejects.toThrow(/no puede ser posterior a hoy/);
    expect(cambiado).toEqual([]);
  });
  it('borrar la forma la deja vacía', async () => {
    const { db, cambiado } = dbFalsa({ estado: 'pendiente' });
    await new ComprasService(db).editarFactura('f-1', { formaPago: '' }, 'u-jp');
    expect(cambiado.find((c) => c.tabla === 'facturas_proveedor')?.fila).toEqual({ forma_pago: null });
  });
});
