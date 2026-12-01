// RECIBIR Y CONCILIAR (Leandro, 1/12/2026). Las cuentas, el servicio y los permisos con el
// guardia real. Las funciones de la base se prueban en db/pruebas/recepcion-conciliacion.mjs.
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module';
import { ComprasController } from '../compras/compras.controller';
import { ComprasService } from '../compras/compras.service';
import { MesaComprasService } from '../compras/mesa-compras.service';
import { ListasService } from '../listas/listas.service';
import { SUPABASE } from '../supabase.provider';
import { ConciliacionesController, RecepcionController } from './recepcion.controller';
import { RecepcionService } from './recepcion.service';
import { coincidencia, cruzar, facturasQueVolvieronASumar, parecidaReciente, proponer, pruebaDeCruce, renglonesDelPapel, sinReclamar, textoDelReclamo, type Comprobante, type RecepcionParaCruzar } from './recepcion';

const item = (x: any) => ({ descripcion: 'ALGO', cantidad: 12, precio: 100, importe: 1200, interpretado: { decision: 'cierra', cantidad: 12 }, ...x });
const match = (x: any = {}) => ({ sku: 'L2683', nombre: 'Algodon Doncella x 140 gr', metodo: 'codigo_proveedor', costoActual: 900, precioActual: 1500, ...x });

describe('lo que se lee de la foto', () => {
  it('no manda precios, costos ni márgenes a quien recibe', () => {
    const r = renglonesDelPapel({ items: [item({ match: match(), margenPct: 60 })] });
    expect(Object.keys(r[0]).sort()).toEqual(['codigo', 'dice', 'duda', 'indice', 'parecido', 'producto', 'texto', 'unidad']);
    expect(JSON.stringify(r)).not.toMatch(/900|1500|1200|60|costo|precio|margen/i);
  });

  it.each([
    ['el código del proveedor', {}, true],
    ['el código de barras', { metodo: 'codigo_barras' }, true],
    ['una compra anterior confirmada (alias)', { metodo: 'alias' }, true],
    ['un nombre parecido que ya se registró así', { metodo: 'similitud', registradoAsi: 2 }, true],
    ['un nombre parecido', { metodo: 'similitud' }, false],
    ['lo que sugirió la IA', { metodo: 'ia', sugerido: true }, false],
    ['lo que sugirió la IA, aunque no venga marcado', { metodo: 'ia' }, false],
    ['un código que quedó en duda', { sugerido: true }, false],
  ])('por %s: reconocido = %s', (_que, cambios, reconocido) => {
    const [r] = renglonesDelPapel({ items: [item({ match: match(cambios) })] });
    expect(!!r.producto).toBe(reconocido);
    expect(!!r.parecido).toBe(!reconocido);
  });

  it('un código leído con un dígito corregido lo confirma una persona', () => {
    const [r] = renglonesDelPapel({ items: [item({ match: match(), codigoConocido: '1068' })] });
    expect([r.producto, r.parecido?.sku]).toEqual([null, 'L2683']);
  });

  it('cajas o unidades: no propone ningún número, explica la duda', () => {
    const [r] = renglonesDelPapel({ items: [item({ cantidad: 2, interpretado: { decision: 'bulto_pendiente', cantidad: 2, unidadesPorBulto: 12 } })] });
    expect(r.dice).toBeNull();
    expect(r.duda).toBe('El papel dice 2: pueden ser 2 unidades o 2 bultos de 12 (24).');
    // un remito sin precios tampoco alcanza para saberlo
    const [remito] = renglonesDelPapel({ items: [item({ cantidad: 3, precio: null, importe: null, unidadesPorBulto: 6, interpretado: { decision: 'incompleto', cantidad: 3, unidadesPorBulto: 6 } })] });
    expect([remito.dice, remito.duda]).toEqual([null, 'El papel dice 3: pueden ser 3 unidades o 3 bultos de 6 (18).']);
  });

  it('un remito sin precios y sin bultos sí dice la cantidad; y los quesos van en kilos', () => {
    const r = renglonesDelPapel({ items: [
      item({ cantidad: 20, precio: null, importe: null, interpretado: { decision: 'incompleto', cantidad: 20 } }),
      item({ descripcion: 'SARDO', cantidad: 1, interpretado: { decision: 'peso_columna', cantidad: 3.405, porPeso: true } }),
      item({ descripcion: 'ILEGIBLE', cantidad: null, interpretado: { decision: 'incompleto', cantidad: null } }),
    ] });
    expect(r.map((x) => [x.dice, x.unidad, x.duda])).toEqual([[20, 'u.', null], [3.405, 'kg', null], [null, 'u.', 'No se lee la cantidad.']]);
  });

  it('si el catálogo dice que se vende por peso, la pantalla se entera (reconocido o parecido)', () => {
    const r = renglonesDelPapel({ items: [item({ match: match({ vendidoPorPeso: true }) }), item({ match: match({ vendidoPorPeso: true, metodo: 'similitud' }) }), item({ match: match() })] });
    expect(r.map((x) => (x.producto ?? x.parecido)!.porKilo)).toEqual([true, true, undefined]);
  });

  it('las rebajas, lo devuelto y lo vacío no son mercadería; una foto sin renglones no rompe', () => {
    expect(renglonesDelPapel({ items: [item({ esDescuento: true }), item({ esDevolucion: true }), item({ interpretado: { decision: 'descuento' } }), item({ descripcion: '  ' })] })).toEqual([]);
    for (const l of [null, undefined, {}, { items: null }]) expect(renglonesDelPapel(l)).toEqual([]);
  });
});

const rec = (id: string, cantidad: number) => ({ productoId: id, cantidad, nombre: id });
const comp = (id: string, cantidad: number, precio: number | null = 100) => ({ productoId: id, cantidad, precio, nombre: id });

describe('el cruce', () => {
  it('todo igual, aunque haya llegado en dos entregas y la factura lo traiga en dos renglones', () => {
    const c = cruzar([rec('a', 12), rec('a', 8), rec('b', 1.05)], [comp('a', 15), comp('a', 5), comp('b', 1.05)]);
    expect([c.coincide, c.iguales, c.conDiferencia, c.aReclamar]).toEqual([true, 2, 0, 0]);
  });

  it('cada diferencia con su nombre, su plata y en orden', () => {
    const c = cruzar([rec('igual', 5), rec('falta', 10), rec('sobra', 7), rec('nofigura', 3), rec('nollego', 0)],
      [comp('igual', 5), comp('falta', 12, 1000), comp('sobra', 6, 500), comp('nollego', 4, 250)]);
    expect(c.renglones.map((r) => [r.nombre, r.tipo, r.diferencia, r.importe])).toEqual([
      ['nollego', 'no_llego', -4, -1000], ['falta', 'falta', -2, -2000], ['nofigura', 'no_figura', 3, null], ['sobra', 'sobra', 1, 500], ['igual', 'igual', 0, null],
    ]);
    // sólo lo que cobran y no llegó: lo que vino de más no lo compensa
    expect([c.coincide, c.aReclamar]).toEqual([false, 3000]);
  });

  it('el mismo producto a dos precios se reclama al promedio; sin precio, sin plata', () => {
    expect(cruzar([rec('a', 9)], [comp('a', 5, 100), comp('a', 5, 200)]).aReclamar).toBe(150);
    const c = cruzar([rec('a', 9)], [comp('a', 10, null)]);
    expect([c.aReclamar, c.renglones[0].importe, c.renglones[0].tipo]).toEqual([0, null, 'falta']);
  });

  it('los decimales no inventan diferencias y vacío no es «coincide»', () => {
    expect(cruzar([rec('q', 0.1), rec('q', 0.2)], [comp('q', 0.3)]).coincide).toBe(true);
    expect(cruzar([], []).coincide).toBe(false);
  });

  it('con algo sin reconocer no hay plata para reclamar, y la factura no se frena', async () => {
    const c = cruzar([rec('Mayonesa', 34)], [comp('Mayonesa', 36)]);
    expect([c.aReclamar, sinReclamar(c, 1).aReclamar, sinReclamar(c, 0).aReclamar]).toEqual([200, 0, 200]);
    const { db, ops } = base({ tablas: {
      facturas_proveedor: () => ({ data: [{ id: 'f1', numero: '1-1', proveedor_id: 'luvik', remito_id: 'rem', remito: { numero: '1-1', sucursal_id: 'st' }, items: [{ producto_id: 'p-alg', cantidad: 20, precio: 100 }], creado_en: '2026-12-01T14:00:00Z' }], error: null }),
      ingresos_puerta: () => ({ data: [{ id: 'r1', proveedor_id: 'luvik', sucursal_id: 'st', items: [], sin_producto: [{ id: 's1', resuelto_en: null }] }], error: null }),
    } });
    await expect(new RecepcionService(db, {} as any).esperarNotaDeCredito('f1', juan)).rejects.toThrow(/Primero hay que decir qué productos/);
    expect(ops.some((o) => o.metodos?.some(([m]) => m === 'update'))).toBe(false);
  });

  it('el reclamo dice un producto por renglón, y sin faltantes no hay reclamo', () => {
    const t = textoDelReclamo('Luvik Mayorista', '0005-00012353', cruzar([rec('Mayonesa', 34), rec('Algodón', 20)], [comp('Mayonesa', 36), comp('Algodón', 20)]));
    expect(t.split('\n')[2]).toBe('- Mayonesa: cobraron 36 y llegaron 34 (faltan 2)');
    expect(t).not.toMatch(/Algodón/);
    expect(textoDelReclamo('X', '1', cruzar([rec('a', 2)], [comp('a', 1)]))).toBe('');
  });
});

describe('la prueba: el mismo número o la misma foto. Parecerse no alcanza', () => {
  const r: RecepcionParaCruzar = { id: 'r', proveedorId: 'luvik', sucursalId: 'st', numero: '0005-00012353', archivoUrl: null, creadoEn: '2026-12-01T14:00:00Z', contenido: [rec('a', 20), rec('b', 16)] };
  const c = (x: Partial<Comprobante> = {}): Comprobante => ({ id: 'f', proveedorId: 'luvik', sucursalId: 'st', numeros: ['5-12353'], archivoUrl: null, creadoEn: '2026-12-02T14:00:00Z', contenido: [comp('a', 20), comp('b', 16)], ...x });

  it('cruza con prueba y sólo del mismo proveedor y sucursal', () => {
    expect(pruebaDeCruce(r, c())).toBe('numero');
    expect(pruebaDeCruce({ ...r, archivoUrl: 'facturas/1.jpg' }, c({ numeros: ['9-9'], archivoUrl: 'facturas/1.jpg' }))).toBe('foto');
    expect(pruebaDeCruce(r, c({ numeros: ['9-9'] }))).toBeNull(); // idéntica en productos y cantidades
    expect(pruebaDeCruce(r, c({ proveedorId: 'farina' }))).toBeNull();
    expect(pruebaDeCruce(r, c({ sucursalId: 'si' }))).toBeNull();
    expect(pruebaDeCruce({ ...r, numero: '12353' }, c())).toBeNull(); // un número suelto no prueba nada
    expect(pruebaDeCruce(r, c({ numeros: [] }))).toBeNull();
  });

  it('lo parecido se propone, ordenado, dentro de las fechas y nunca más de tres', () => {
    const igual = c({ id: 'igual', numeros: ['9-1'] });
    const conDiferencia = c({ id: 'dif', numeros: ['9-2'], contenido: [comp('a', 20), comp('b', 10)] });
    const mitad = c({ id: 'mitad', numeros: ['9-3'], contenido: [comp('a', 20), comp('z', 1)] });
    const nada = c({ id: 'nada', numeros: ['9-4'], contenido: [comp('x', 1), comp('y', 1), comp('a', 1), comp('w', 1), comp('v', 1)] });
    const vieja = c({ id: 'vieja', creadoEn: '2026-11-01T14:00:00Z' });
    const tarde = c({ id: 'tarde', creadoEn: '2027-03-01T14:00:00Z' });
    expect(proponer(r, [nada, mitad, vieja, conDiferencia, tarde, igual, c({ id: 'otra', sucursalId: 'si' })]).map((p) => [p.comprobante.id, p.cruce.coincide])).toEqual([['igual', true], ['dif', false], ['mitad', false]]);
    expect(proponer(r, [1, 2, 3, 4, 5].map((n) => c({ id: `f${n}` })))).toHaveLength(3);
  });

  it('EL CASO REAL: 1 producto a las 11:03 y 4 a las 11:07 comparten poco; 3 y 4, sí se pregunta', () => {
    const de = (...ids: string[]) => ids.map((productoId) => ({ productoId, cantidad: 1 }));
    expect(coincidencia(de('algodon'), de('algodon', 'mayonesa', 'magistral', 'ayudin'))).toBe(0.25); // lo frena el número
    const recientes = [{ id: 'x', sucursalId: 'st', creadoEn: '2026-12-01T14:03:00Z', contenido: de('algodon', 'mayonesa', 'magistral') }];
    const ahora = new Date('2026-12-01T14:07:00Z').getTime();
    const nueva = { sucursalId: 'st', contenido: de('algodon', 'mayonesa', 'magistral', 'ayudin') };
    expect(parecidaReciente(nueva, recientes, ahora)?.id).toBe('x');
    expect(parecidaReciente({ ...nueva, sucursalId: 'si' }, recientes, ahora)).toBeNull();
    expect(parecidaReciente(nueva, recientes, ahora + 49 * 3600_000)).toBeNull();
    expect(parecidaReciente({ ...nueva, contenido: [] }, recientes, ahora)).toBeNull();
  });
});

describe('un ingreso viejo y una factura que volvió a sumar lo mismo', () => {
  const todos = [comp('mayonesa', 36), comp('magistral', 21), comp('ayudin', 16), comp('algodon', 20)];
  const factura = (x: Partial<Comprobante> = {}): Comprobante => ({ id: 'f', proveedorId: 'luvik', sucursalId: 'st', numeros: ['0005-00016370'], archivoUrl: null, creadoEn: '2026-12-01T14:19:42Z', contenido: todos, ...x });
  const ingreso = (creadoEn: string, contenido: any[]) => ({ proveedorId: 'luvik', sucursalId: 'st', creadoEn, contenido });
  const de1103 = ingreso('2026-12-01T14:03:23Z', [rec('algodon', 20)]);
  const de1107 = ingreso('2026-12-01T14:07:28Z', [rec('mayonesa', 36), rec('magistral', 21), rec('ayudin', 16), rec('algodon', 20)]);

  it('EL CASO REAL: la factura 0005-00016370 marca los DOS ingresos del 16370 (por número no se encontraba)', () => {
    expect(facturasQueVolvieronASumar(de1103, [factura()])).toHaveLength(1);
    expect(facturasQueVolvieronASumar(de1107, [factura()])).toHaveLength(1);
    expect(pruebaDeCruce({ id: 'r', numero: '16370', archivoUrl: null, ...de1107 }, factura())).toBeNull();
  });

  it('no avisa si cambia una cantidad, falta un producto, o es de otro proveedor, sucursal o fecha', () => {
    for (const x of [
      { contenido: [comp('algodon', 19)] }, { contenido: [comp('ayudin', 16)] }, { proveedorId: 'farina' }, { sucursalId: 'si' },
      { creadoEn: '2026-12-25T14:00:00Z' }, { creadoEn: '2026-11-20T14:00:00Z' },
    ]) expect(facturasQueVolvieronASumar(de1103, [factura(x)])).toEqual([]);
    expect(facturasQueVolvieronASumar(ingreso('2026-12-01T14:03:23Z', []), [factura()])).toEqual([]);
  });
});

/* ------------------------------------------------ el servicio */

type Op = { tabla?: string; rpc?: string; args?: any; metodos?: [string, any[]][] };
function base(o: { tablas?: Record<string, (metodos: [string, any[]][]) => any>; rpc?: Record<string, any> } = {}) {
  const ops: Op[] = [];
  const db: any = {
    rpc: async (rpc: string, args: any) => { ops.push({ rpc, args }); return o.rpc?.[rpc] ?? { data: null, error: null }; },
    from(tabla: string) {
      const metodos: [string, any[]][] = [];
      ops.push({ tabla, metodos });
      const responder = async () => o.tablas?.[tabla]?.(metodos) ?? { data: [], error: null };
      const b: any = new Proxy({}, {
        get: (_t, m: string) => m === 'then' ? (ok: any, mal: any) => responder().then(ok, mal) : (...args: any[]) => { metodos.push([m, args]); return b; },
      });
      return b;
    },
  };
  return { db, ops };
}
const PRODUCTOS = [{ id: 'p-alg', sku: 'L2683', nombre: 'Algodon Doncella' }, { id: 'p-ayu', sku: 'L2502', nombre: 'Ayudin' }];
const juan = { sub: 'u-juan', rol: 'dueno' };
const camila = { sub: 'u-camila', rol: 'fiambreria' };
const entrega = { proveedorId: 'luvik', sucursalId: 'st', numero: ' 16370 ', clave: 'c-1', forma: 'escaneo' as const, items: [{ sku: 'L2683', cantidad: 20 }] };
const conProductos = (extra: any = {}) => ({ productos: () => ({ data: PRODUCTOS, error: null }), ...extra });

describe('guardar lo que llegó', () => {
  it('todo en una sola llamada a la base, y ningún camino que mueva stock', async () => {
    const { db, ops } = base({ tablas: conProductos(), rpc: { guardar_recepcion: { data: { id: 'r1', numero: 7 }, error: null } } });
    const r = await new RecepcionService(db, {} as any).guardar({ ...entrega, items: [{ sku: 'L2683', cantidad: 20, papel: 24 }, { sku: 'L2502', cantidad: 1.05 }], sinProducto: [{ descripcion: ' BOLSA ', codigo: ' 779 ', cantidad: 2 }] }, juan);
    expect(r).toEqual({ ok: true, id: 'r1', numero: 7, cruzada: false });
    expect(ops.filter((x) => x.rpc).map((x) => x.rpc)).toEqual(['guardar_recepcion']);
    expect(ops.find((x) => x.rpc)!.args.p_datos).toMatchObject({
      proveedor_id: 'luvik', sucursal_id: 'st', numero: '16370', clave: 'c-1', usuario_id: 'u-juan', otra_entrega: false,
      items: [{ producto_id: 'p-alg', cantidad: 20, cantidad_papel: 24 }, { producto_id: 'p-ayu', cantidad: 1.05, cantidad_papel: null }],
      sin_producto: [{ descripcion: 'BOLSA', codigo: '779', cantidad: 2, cantidad_papel: null, unidad: 'u.', del_papel: false }],
    });
  });

  it('A MANO: sólo con lo escrito alcanza, queda anotado así y NO crea ningún producto', async () => {
    const { db, ops } = base({ tablas: conProductos(), rpc: { guardar_recepcion: { data: { id: 'r1', numero: 7 }, error: null } } });
    const s = new RecepcionService(db, {} as any);
    await s.guardar({ ...entrega, forma: 'mano', items: [], sinProducto: [{ descripcion: 'Sardo nuevo', cantidad: 1.05, unidad: 'kg' }, { descripcion: 'SERVILLETA', cantidad: 2, delPapel: true }] }, juan);
    const datos = ops.find((x) => x.rpc)!.args.p_datos;
    expect([datos.forma, datos.items]).toEqual(['mano', []]);
    expect(datos.sin_producto).toEqual([
      { descripcion: 'Sardo nuevo', codigo: null, cantidad: 1.05, cantidad_papel: null, unidad: 'kg', del_papel: false },
      { descripcion: 'SERVILLETA', codigo: null, cantidad: 2, cantidad_papel: null, unidad: 'u.', del_papel: true },
    ]);
    expect(ops.some((x) => x.metodos?.some(([m]) => ['insert', 'update', 'upsert', 'delete'].includes(m)))).toBe(false);
    // algo que no es ninguna de las tres no se anota como escaneado
    await s.guardar({ ...entrega, forma: 'otra' as any }, juan);
    expect(ops.filter((x) => x.rpc)[1].args.p_datos.forma).toBeNull();
  });

  it('una cargada toda a mano también avisa si parece la misma entrega con otro número', async () => {
    const sueltos = [{ descripcion: 'ALFAJOR  Triplé', codigo: null, cantidad: 20, resuelto_en: null }];
    const con = (sin_producto: any[]) => base({
      tablas: conProductos({ ingresos_puerta: () => ({ data: [{ id: 'r1', numero: 7, numero_remito: 'R-1', clave: 'otra', estado: 'espera_factura', sucursal_id: 'st', creado_en: new Date().toISOString(), creado_por: null, items: [], sin_producto }], error: null }) }),
      rpc: { guardar_recepcion: { data: { id: 'r2', numero: 8 }, error: null } },
    });
    const dto = { ...entrega, items: [], sinProducto: [{ descripcion: 'Alfajor triple', cantidad: 20 }] };
    const e: any = await new RecepcionService(con(sueltos).db, {} as any).guardar(dto, juan).catch((x) => x);
    expect(e.getResponse().codigo).toBe('PARECIDA');
    // otro nombre, o uno que administración ya resolvió: sigue de largo
    for (const otros of [[{ ...sueltos[0], descripcion: 'Alfajor triple blanco' }], [{ ...sueltos[0], resuelto_en: '2026-12-01T15:00:00Z' }]]) {
      await expect(new RecepcionService(con(otros).db, {} as any).guardar(dto, juan)).resolves.toMatchObject({ id: 'r2' });
    }
  });

  it('al leer un código dice si va por kilo, y al abrirla vuelve con su unidad', async () => {
    const cb = (p: any) => new RecepcionService(base({ tablas: { codigos_barras: () => ({ data: p && { producto: p }, error: null }) } }).db, {} as any).codigo('779');
    await expect(cb({ sku: 'Q', nombre: 'Sardo', activo: true, vendido_por_peso: true })).resolves.toEqual({ encontrado: true, sku: 'Q', nombre: 'Sardo', porKilo: true });
    await expect(cb({ sku: 'A', nombre: 'Algodon', activo: true, vendido_por_peso: null })).resolves.toMatchObject({ porKilo: false });
    await expect(cb({ sku: 'A', nombre: 'Algodon', activo: false })).resolves.toEqual({ encontrado: false, deBaja: 'Algodon' });
    const fila = {
      id: 'r1', numero: 7, estado: 'espera_factura', creado_en: '2026-12-01T14:00:00Z', items: [{ cantidad: 1.05, producto: { sku: 'Q', nombre: 'Sardo', vendido_por_peso: true } }, { cantidad: 2, producto: { sku: 'Z', nombre: 'Zeta' } }],
      sin_producto: [{ id: 's1', descripcion: 'Pan', cantidad: 3, unidad: 'kg', del_papel: false, resuelto_en: null }, { id: 's2', descripcion: 'YA', cantidad: 1, resuelto_en: 'x' }],
    };
    const r = await new RecepcionService(base({ tablas: { ingresos_puerta: () => ({ data: fila, error: null }) } }).db, {} as any).una('r1', juan);
    expect(r.items.map((i) => i.unidad)).toEqual(['kg', 'u.']);
    expect(r.sinResolver.map((s) => [s.id, s.unidad, s.delPapel])).toEqual([['s1', 'kg', false]]);
  });

  it('al decir qué producto es, la cantidad corregida viaja a la base y una que no es cantidad no', async () => {
    const { db, ops } = base({ tablas: { productos: () => ({ data: { id: 'p-q', activo: true }, error: null }) } });
    const s = new RecepcionService(db, {} as any);
    await s.resolverSinProducto('s1', { sku: 'Q', cantidad: 7.3 }, juan);
    await s.resolverSinProducto('s1', { sku: 'Q' }, juan);
    expect(ops.filter((x) => x.rpc).map((x) => [x.args.p_producto, x.args.p_cantidad])).toEqual([['p-q', 7.3], ['p-q', null]]);
    for (const cantidad of [-1, 'dos' as any, 7790001234567]) await expect(s.resolverSinProducto('s1', { sku: 'Q', cantidad }, juan)).rejects.toThrow('no es una cantidad');
    expect(ops.filter((x) => x.rpc)).toHaveLength(2);
  });

  it.each([
    ['sin proveedor', { proveedorId: '' }, /proveedor/], ['sin número', { numero: '  ' }, /número/], ['sin productos', { items: [] }, /ningún producto/],
    ['sin cantidad', { items: [{ sku: 'L2683', cantidad: '' as any }] }, /Falta la cantidad de Algodon/],
    ['con la cantidad en blanco', { items: [{ sku: 'L2683', cantidad: null as any }] }, /Falta la cantidad/],
    ['negativa', { items: [{ sku: 'L2683', cantidad: -1 }] }, /Falta la cantidad/],
    ['con un código de barras en la cantidad', { items: [{ sku: 'L2683', cantidad: 7790001234567 }] }, /parece un código de barras/],
    ['todo en 0', { items: [{ sku: 'L2683', cantidad: 0 }] }, /están en 0/],
    ['un producto que no existe', { items: [{ sku: 'NO-ESTA', cantidad: 1 }] }, /No encuentro el producto NO-ESTA/],
  ])('%s no guarda nada', async (_que, cambio, error) => {
    const { db, ops } = base({ tablas: conProductos() });
    await expect(new RecepcionService(db, {} as any).guardar({ ...entrega, ...cambio } as any, juan)).rejects.toThrow(error as RegExp);
    expect(ops.some((x) => x.rpc)).toBe(false);
  });

  it('EL CASO REAL: el mismo número avisa y ofrece seguir con esa', async () => {
    const previa = { id: 'r1', numero: 7, estado: 'espera_factura', creado_en: '2026-12-01T14:03:23Z', creado_por: 'u-juan', productos: 1 };
    const { db } = base({
      tablas: conProductos({ usuarios: () => ({ data: { nombre: 'Juan Pablo Fernandez' }, error: null }) }),
      rpc: { guardar_recepcion: { data: { repetida: previa }, error: null } },
    });
    const e: any = await new RecepcionService(db, {} as any).guardar(entrega, juan).catch((x) => x);
    expect(e.getStatus()).toBe(409);
    expect(e.getResponse()).toMatchObject({ codigo: 'REPETIDA', previa: { id: 'r1', numero: 7, productos: 1, creadoPor: 'Juan Pablo Fernandez', sePuedeSeguir: true } });
  });

  it('con otro número pero casi los mismos productos, pregunta antes de guardar (y el mismo envío no cuenta)', async () => {
    const reciente = (x: any = {}) => ({ id: 'r1', numero: 7, numero_remito: 'R-1', clave: 'otra', estado: 'espera_factura', sucursal_id: 'st', creado_en: new Date().toISOString(), creado_por: null, items: [{ producto_id: 'p-alg', cantidad: 20 }], ...x });
    const con = (fila: any) => base({ tablas: conProductos({ ingresos_puerta: () => ({ data: [fila], error: null }) }), rpc: { guardar_recepcion: { data: { id: 'r2', numero: 8 }, error: null } } });
    const a = con(reciente());
    const e: any = await new RecepcionService(a.db, {} as any).guardar(entrega, juan).catch((x) => x);
    expect([e.getResponse().codigo, a.ops.some((x) => x.rpc)]).toEqual(['PARECIDA', false]);
    // «es otra entrega», corregir una, el mismo envío repetido: sigue de largo
    for (const [fila, dto] of [[reciente(), { otraEntrega: true }], [reciente(), { id: 'r9' }], [reciente({ clave: 'c-1' }), {}], [reciente({ sucursal_id: 'si' }), {}]] as const) {
      const b = con(fila);
      await new RecepcionService(b.db, {} as any).guardar({ ...entrega, ...dto }, juan);
      expect(b.ops.some((x) => x.rpc === 'guardar_recepcion')).toBe(true);
    }
  });

  it('fiambrería y salón guardan en SU sucursal, aunque el pedido diga otra, y no tocan las de otra', async () => {
    const tablas = conProductos({ usuarios: () => ({ data: { sucursal_id: 'st' }, error: null }) });
    const a = base({ tablas, rpc: { guardar_recepcion: { data: { id: 'r1', numero: 7 }, error: null } } });
    await new RecepcionService(a.db, {} as any).guardar({ ...entrega, sucursalId: 'si' }, camila);
    expect(a.ops.find((x) => x.rpc)!.args.p_datos.sucursal_id).toBe('st');
    const b = base({ tablas: { ...tablas, ingresos_puerta: () => ({ data: { sucursal_id: 'si' }, error: null }) } });
    const s = new RecepcionService(b.db, {} as any);
    for (const accion of [s.guardar({ ...entrega, id: 'r5' }, camila), s.anular('r5', 'me equivoqué', camila), s.recuperar('r5', camila), s.una('r5', camila)]) {
      await expect(accion).rejects.toThrow('otra sucursal');
    }
    expect(b.ops.some((x) => x.rpc)).toBe(false);
  });

  it('la foto de otra persona no se ve desde fiambrería o salón', async () => {
    const { db } = base({ tablas: { lecturas_comprobante: () => ({ data: { usuario_id: 'u-juan' }, error: null }) } });
    const listas: any = { estadoLecturaComprobante: async () => ({ estado: 'listo', items: [item({ match: match() })], proveedor: { match: { id: 'luvik', razon_social: 'Luvik' } }, comprobante: { numero: '16370' }, impuestos: { total: 999 } }) };
    const s = new RecepcionService(db, listas);
    await expect(s.leida('l1', camila)).rejects.toThrow('otra persona');
    const r: any = await s.leida('l1', juan);
    expect([r.proveedor, r.numero, r.renglones.length]).toEqual([{ id: 'luvik', nombre: 'Luvik' }, '16370', 1]);
    expect(JSON.stringify(r)).not.toContain('999');
  });

  it('si falta la migración, lo dice en castellano y no muestra el error técnico', async () => {
    const { db } = base({ tablas: conProductos(), rpc: { guardar_recepcion: { data: null, error: { message: 'Could not find the function public.guardar_recepcion(p_datos) in the schema cache' } } } });
    await expect(new RecepcionService(db, {} as any).guardar(entrega, juan)).rejects.toThrow('Falta actualizar la base para usar esta pantalla: avisale a MetoGroup.');
  });
});

describe('al cargar la factura, lo recibido se cruza solo', () => {
  const fila = (id: string, x: any = {}) => ({ id, proveedor_id: 'luvik', sucursal_id: 'st', numero_remito: id, creado_en: '2026-12-01T14:00:00Z', items: [], sin_producto: [], lectura: null, ...x });
  const abiertas = [fila('0005-00012353'), fila('con-foto', { lectura: { archivo: 'facturas/a.jpg' } }), fila('elegida'), fila('ajena'), fila('5-12353', { sucursal_id: 'si' })];
  const carga = { facturaId: 'f1', proveedorId: 'luvik', sucursalId: 'st', numeros: ['5-12353', null], archivoUrl: 'facturas/a.jpg', elegidas: ['elegida'], usuarioId: 'u-ana' };

  it('por número, por foto y la que eligió la persona; las demás siguen esperando', async () => {
    const { db, ops } = base({ tablas: { ingresos_puerta: () => ({ data: abiertas, error: null }) }, rpc: { cerrar_recepciones: { data: { cerradas: 1 }, error: null } } });
    expect(await new RecepcionService(db, {} as any).cruzarAlCargar(carga)).toEqual({ cerradas: 3 });
    expect(ops.filter((x) => x.rpc).map((x) => [x.rpc, x.args.p_cruce, x.args.p_ids, x.args.p_factura])).toEqual([
      ['cerrar_recepciones', 'numero', ['0005-00012353'], 'f1'],
      ['cerrar_recepciones', 'foto', ['con-foto'], 'f1'],
      ['cerrar_recepciones', 'persona', ['elegida'], 'f1'],
    ]);
  });

  it('un remito con precios, sin factura, NO pasa nada a bodega (Leandro dijo que no)', async () => {
    const { db, ops } = base({ tablas: { ingresos_puerta: () => ({ data: abiertas, error: null }) } });
    expect(await new RecepcionService(db, {} as any).cruzarAlCargar({ ...carga, facturaId: null })).toEqual({ cerradas: 0 });
    await expect(new RecepcionService(db, {} as any).cerrar(['r1'], undefined, juan)).rejects.toThrow('Elegí la factura');
    expect(ops.some((x) => x.rpc)).toBe(false);
  });

  it('si el cruce falla, la carga no se cae: avisa dónde confirmarlo', async () => {
    const { db } = base({ tablas: { ingresos_puerta: () => ({ data: abiertas, error: null }) }, rpc: { cerrar_recepciones: { data: null, error: { message: 'se cortó' } } } });
    const s = new RecepcionService(db, {} as any);
    (s as any).log = { error: () => null };
    expect(await s.cruzarAlCargar(carga)).toMatchObject({ cerradas: 0, aviso: expect.stringContaining('Conciliaciones') });
  });

  it('«Puerta de depósito» con el número: sólo cierra si la factura está cargada, y nunca suma', async () => {
    const tablas = (facturas: any[]) => ({
      ingresos_puerta: () => ({ data: { proveedor_id: 'luvik' }, error: null }),
      facturas_proveedor: () => ({ data: facturas, error: null }),
    });
    const factura = (id: string) => ({ id, numero: '0005-00012353', proveedor_id: 'luvik', remito_id: 'rem', remito: { numero: '0005-00012353', sucursal_id: 'st' }, items: [], creado_en: '2026-12-01T14:00:00Z', monto: 1 });
    const sin = base({ tablas: tablas([]) });
    await expect(new RecepcionService(sin.db, {} as any).cerrarPorNumero('r1', '5-12353', juan)).rejects.toThrow(/todavía no está cargada\. Cargala en Compras/);
    const una = base({ tablas: tablas([factura('f1')]), rpc: { cerrar_recepciones: { data: { cerradas: 1 }, error: null } } });
    await new RecepcionService(una.db, {} as any).cerrarPorNumero('r1', '5-12353', juan);
    expect(una.ops.filter((x) => x.rpc).map((x) => [x.rpc, x.args.p_factura])).toEqual([['cerrar_recepciones', 'f1']]);
    const dos = base({ tablas: tablas([factura('f1'), factura('f2')]) });
    await expect(new RecepcionService(dos.db, {} as any).cerrarPorNumero('r1', '5-12353', juan)).rejects.toThrow(/Hay 2 facturas/);
    expect([...sin.ops, ...dos.ops].some((x) => x.rpc)).toBe(false);
  });
});

/* ------------------------------------------------ el candado y los permisos */

describe('recibir nunca suma al stock', () => {
  const leer = (r: string) => readFileSync(join(__dirname, r), 'utf8');

  it('ningún archivo de recepción llama a lo que suma', () => {
    for (const f of ['recepcion.ts', 'recepcion.service.ts', 'recepcion.controller.ts']) {
      expect(leer(f)).not.toMatch(/registrar_movimiento|recibir_compra|recibir_oc|entradaDirecta|from\('stock'\)|from\('movimientos_stock'\)/);
    }
    expect(leer('../salon/salon.service.ts')).not.toMatch(/recibir_compra|recibir_oc|recepcionPistola|entradaDirecta/);
  });

  it('en la migración, sólo «deshacer» toca el stock, y siempre para sacar', () => {
    const sql = leer('../../../../db/migracion-recepcion-conciliacion.sql').replace(/^--.*$/gm, '');
    expect(sql).not.toMatch(/perform registrar_movimiento|update stock|insert into stock|insert into movimientos_stock/i);
    expect(sql.match(/_restar_stock_hasta_cero\(/g)).toHaveLength(1);
  });
});

describe('la lista de conciliaciones, con lo que ya había sumado', () => {
  const remito = (id: string, numero: string, orden: number, x: any = {}) => ({
    id, numero, estado: 'pendiente_conciliar', creado_en: '2026-11-26T21:27:45Z', oc_id: `oc-${id}`, proveedor_id: 'prov', sucursal_id: 'st', confirmado_por: null,
    proveedor: { id: 'prov', nombre: 'Proveedor' }, sucursal: { id: 'st', nombre: 'Sant Thomas' }, oc: { numero: orden, total: 100 }, ...x,
  });
  const linea = (oc: string, sku: string) => ({ oc_id: oc, producto_id: `p-${sku}`, cantidad_recibida: 12, costo_unitario: 50, producto: { sku, nombre: sku } });
  const tablero = (remitos: any[], factura: any = null) => {
    const elegido = (m: [string, any[]][]) => String(m.find(([que]) => que === 'select')?.[1][0] ?? '');
    const { db, ops } = base({ tablas: {
      remitos: (m) => ({ data: elegido(m).startsWith('id, numero') ? remitos : [], error: null }),
      ordenes_compra_items: () => ({ data: remitos.flatMap((r) => [linea(r.oc_id, 'A'), ...(r.extra ? [linea(r.oc_id, r.extra)] : [])]), error: null }),
      facturas_proveedor: (m) => ({ data: !factura || elegido(m).includes('categoria_gasto') ? [] : elegido(m) === 'id' ? [{ id: factura.id }] : [factura], error: null }),
    } });
    return new RecepcionService(db, {} as any).tablero().then((t: any) => ({ t, ops }));
  };
  const suFactura = { id: 'f1', numero: '0056-00600274', estado: 'pendiente', creado_en: '2026-11-26T21:34:58Z', proveedor_id: 'prov', monto: 100, items: [], remito_id: 'r290', remito: { numero: '0071-00011466', sucursal_id: 'st' } };

  // visto con los datos reales antes de publicar: decía «Falta cargar la factura»
  it('LA ORDEN 290: un remito que ya tiene su factura no la pide otra vez; el que no la tiene, sí', async () => {
    const { t } = await tablero([remito('r290', '0071-00011466', 290), remito('r291', '0071-00011999', 291)], suFactura);
    expect(t.tarjetas.map((x: any) => [x.remito.orden, x.estado])).toEqual([[291, 'espera']]);
  });

  it('el mismo número dos veces avisa qué se repite, sin darlo por hecho y sin tocar nada', async () => {
    const { t, ops } = await tablero([remito('a', 'uM382', 128), remito('b', 'uM382', 129, { extra: 'B' }), remito('c', 'uM999', 130)], { ...suFactura, remito_id: null, remito: null });
    const avisos = t.tarjetas.map((x: any) => [x.remito.orden, x.estado, x.alertas.map((a: any) => [a.tipo, a.repetidos.map((p: any) => p.nombre), a.con.map((c: any) => c.orden)])]);
    expect(avisos).toEqual([[128, 'revisar', [['repetido', ['A'], [129]]]], [129, 'revisar', [['repetido', ['A'], [128]]]], [130, 'espera', []]]);
    expect(t.tarjetas[0].alertas[0].texto).toMatch(/^El número uM382 de este proveedor está cargado 2 veces\. Si es la misma entrega, .* también puede ser otra parte que llegó después\.$/);
    expect(ops.some((x) => x.rpc || x.metodos?.some(([m]) => ['insert', 'update', 'upsert', 'delete'].includes(m)))).toBe(false);
  });
});

describe('quién entra a cada cosa', () => {
  let app: INestApplication;
  let rolesHoy: string[] = [];
  const claveAntes = process.env.JWT_SECRET;
  beforeAll(async () => {
    process.env.JWT_SECRET = 'clave-de-prueba-de-recepcion';
    const db = { rpc: async () => ({ data: null, error: null }), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { activo: true, nombre: 'Ana', rol: rolesHoy[0], roles: rolesHoy, sucursal_id: 'st' }, error: null }) }) }) }) };
    const todo = new Proxy({}, { get: (_t, m) => (m === 'then' ? undefined : async () => ({})) });
    const modulo = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [RecepcionController, ConciliacionesController, ComprasController],
      providers: [RecepcionService, ComprasService, ListasService, MesaComprasService].map((provide) => ({ provide, useValue: todo })),
    }).overrideProvider(SUPABASE).useValue(db).compile();
    app = modulo.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    if (claveAntes === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = claveAntes;
  });
  let n = 0;
  const pedir = async (roles: string[], metodo: 'get' | 'post', ruta: string) => {
    rolesHoy = roles; n += 1;
    const token = await app.get(JwtService).signAsync({ sub: `persona-${n}`, rol: roles[0], roles });
    return (request(app.getHttpServer()) as any)[metodo](ruta).set('Authorization', `Bearer ${token}`).send(metodo === 'get' ? undefined : {});
  };
  const puede = async (roles: string[], rutas: readonly (readonly ['get' | 'post', string])[]) => {
    const r: boolean[] = [];
    for (const [m, ruta] of rutas) r.push((await pedir(roles, m, ruta)).status !== 403);
    return [...new Set(r)];
  };

  const RECIBIR = [['post', '/recepciones'], ['get', '/recepciones'], ['get', '/recepciones/r1'], ['post', '/recepciones/r1/anular'], ['post', '/recepciones/r1/recuperar'], ['post', '/recepciones/foto'], ['get', '/recepciones/foto/l1'], ['get', '/recepciones/codigo/779'], ['get', '/proveedores']] as const;
  const CONCILIAR = [['get', '/conciliaciones'], ['get', '/conciliaciones/comprobantes?proveedorId=x'], ['get', '/conciliaciones/cruce'], ['post', '/conciliaciones/cerrar'], ['post', '/conciliaciones/revisar'], ['post', '/conciliaciones/volver-a-revisar'], ['post', '/conciliaciones/sin-factura'], ['post', '/conciliaciones/facturas/f/esperar-nc'], ['post', '/conciliaciones/sin-producto/s'], ['post', '/conciliaciones/r1/deshacer'], ['post', '/conciliaciones/r1/separar']] as const;
  const SACAR = [['post', '/conciliaciones/remitos/rem/deshacer']] as const;
  const SUMAN = [['post', '/compras/entrada-directa'], ['post', '/compras/ordenes/o/recibir'], ['post', '/compras/ordenes/o/corregir-ingreso']] as const;

  it.each([['fiambreria'], ['op_salon'], ['deposito'], ['administrativo'], ['gerente'], ['dueno']])('%s recibe', async (rol) => {
    expect(await puede([rol], RECIBIR)).toEqual([true]);
  });

  it.each([['cajero'], ['repartidor']])('%s no recibe ni concilia', async (rol) => {
    expect(await puede([rol], [...RECIBIR, ...CONCILIAR, ...SACAR, ...SUMAN])).toEqual([false]);
  });

  it.each([['fiambreria'], ['op_salon'], ['deposito']])('%s recibe, pero no concilia ni llega a NADA que sume al stock', async (rol) => {
    expect(await puede([rol], [...CONCILIAR, ...SACAR, ...SUMAN])).toEqual([false]);
  });

  it('administración concilia, suma al cargar y puede deshacer; compras no saca stock', async () => {
    for (const rol of ['administrativo', 'gerente', 'dueno']) expect(await puede([rol], [...CONCILIAR, ...SACAR, ...SUMAN])).toEqual([true]);
    expect(await puede(['comprador'], CONCILIAR)).toEqual([true]);
    expect(await puede(['comprador'], SACAR)).toEqual([false]);
  });

  it('una pantalla de Recepción abierta desde antes ya no suma: pide que se actualice', async () => {
    for (const rol of ['deposito', 'administrativo', 'dueno']) {
      const r = await pedir([rol], 'post', '/compras/recepcion');
      expect([r.status, r.body.message]).toEqual([400, expect.stringMatching(/actualizala.*No se guardó ni sumó nada/)]);
    }
  });
});
