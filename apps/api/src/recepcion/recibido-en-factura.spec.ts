import { avisosDeLoRecibido, diferenciasConLoRecibido, recepcionesPosibles, volverALaFactura, type RecepcionEsperando } from '../../../admin/app/lib/recibido-en-factura';
import { aplicarCambiosIA, cantidadQueEntra } from '../../../admin/app/lib/tabla-factura';

const fila = (sku: string, cantidad: number, x: any = {}) => ({ sku, nombre: `Producto ${sku}`, descripcion: sku, cantidad, precio: 100, incluir: true, ...x });
const rec = (items: [string, number][], x: Partial<RecepcionEsperando> = {}): RecepcionEsperando => ({
  id: 'r1', numero: 7, comprobante: '16370', sucursalId: 'st', creadoEn: '2026-12-01T14:00:00Z', quien: 'Camila', sinResolver: [], prueba: null,
  items: items.map(([sku, cantidad]) => ({ sku, nombre: `Producto ${sku}`, cantidad })), ...x,
});

describe('lo que se recibió, al cargar la factura', () => {
  it('con prueba va sola; parecida la confirma una persona; de otra sucursal, no', () => {
    const filas = [fila('A', 1), fila('B', 1)];
    const r = recepcionesPosibles(filas, [
      rec([['Z', 1]], { id: 'probada', prueba: 'numero' }), rec([['A', 5]], { id: 'mitad' }), rec([['A', 1], ['B', 1]], { id: 'igual' }),
      rec([['Z', 1]], { id: 'nada' }), rec([['A', 1], ['B', 1]], { id: 'otra', sucursalId: 'si' }),
    ], 'st');
    expect([r.probadas.map((x) => x.id), r.posibles.map((x) => x.id)]).toEqual([['probada'], ['igual', 'mitad']]);
  });

  it('cada diferencia, con lo que se puede arreglar con un toque', () => {
    const d = diferenciasConLoRecibido([fila('IGUAL', 5), fila('FALTA', 12), fila('NADA', 4), fila('SOBRA', 6)], [rec([['IGUAL', 5], ['FALTA', 10], ['SOBRA', 7], ['EXTRA', 3]])]);
    expect(d.map((x) => [x.sku, x.tipo, x.factura, x.llego, x.cambio && [x.cambio.renglon, x.cambio.campo, x.cambio.valor]])).toEqual([
      ['NADA', 'no_llego', 4, 0, [3, 'ingresa', false]],
      ['FALTA', 'falta', 12, 10, [2, 'recibidas', 10]],
      ['EXTRA', 'no_figura', 0, 3, null],
      ['SOBRA', 'sobra', 6, 7, null],
    ]);
  });

  it('el cambio, aplicado con la función real de la factura, deja entrar lo que llegó; después no queda nada que cambiar', () => {
    const filas = [fila('A', 12), fila('B', 4), fila('C', 3.405, { porPeso: true })];
    const recepciones = [rec([['A', 10], ['C', 3.2]])];
    const cambios = diferenciasConLoRecibido(filas, recepciones).map((d) => d.cambio).filter(Boolean);
    const r = aplicarCambiosIA(filas as any, cambios as any, () => false);
    expect(r.descartados).toEqual([]);
    expect(r.items.map((f: any) => (f.incluir === false ? 0 : cantidadQueEntra(f)))).toEqual([10, 0, 3.2]);
    const despues = diferenciasConLoRecibido(r.items as any, recepciones);
    expect(despues.map((d) => [d.sku, d.entra, d.cambio])).toEqual([['B', 0, null], ['A', 10, null], ['C', 3.2, null]]);
  });

  it('dos entregas se suman; el mismo producto en dos renglones se ve a mano', () => {
    const d = diferenciasConLoRecibido([fila('A', 12), fila('R', 10), fila('R', 2)], [rec([['A', 5], ['R', 11]]), rec([['A', 6]], { id: 'r2', numero: 8 })]);
    expect(d.map((x) => [x.sku, x.factura, x.llego, x.cambio?.valor ?? null])).toEqual([['A', 12, 11, 11], ['R', 12, 11, null]]);
    expect(d[0].cambio!.motivo).toBe('lo que se contó al recibir (recepción 7, recepción 8)');
  });

  it('los descuentos, las devoluciones, lo juntado y lo que falta confirmar no cuentan', () => {
    const filas = [fila('A', 5), fila('A', 5, { esDescuento: true }), fila('A', 2, { esDevolucion: true }), fila('A', 3, { juntadoEn: 1 }), fila('A', 9, { sugerido: true }), fila('', 9)];
    expect(diferenciasConLoRecibido(filas, [rec([['A', 5]])])).toEqual([]);
    expect(diferenciasConLoRecibido(filas, [])).toEqual([]);
  });
});

describe('antes de registrar', () => {
  it('avisa cuando va a entrar algo distinto de lo que llegó, y deja de avisar al corregirlo; se puede volver atrás', () => {
    const filas = [fila('A', 12), fila('B', 4), fila('C', 5)];
    const recepciones = [rec([['A', 10], ['C', 6], ['EXTRA', 1]])];
    const d = diferenciasConLoRecibido(filas, recepciones);
    expect(avisosDeLoRecibido(d, recepciones, () => 1).map((a) => [a.renglon, a.texto])).toEqual([
      [2, '«Producto B» no llegó y van a entrar 4 al stock.'],
      [1, 'De «Producto A» llegaron 10 y van a entrar 12 al stock.'],
      [3, 'De «Producto C» llegaron 6 y van a entrar 5 al stock.'],
    ]);
    expect(d.map(volverALaFactura)).toEqual([null, null, null, null]); // todavía entra lo de la factura
    const r = aplicarCambiosIA(filas as any, d.map((x) => x.cambio).filter(Boolean) as any, () => false);
    const despues = diferenciasConLoRecibido(r.items as any, recepciones);
    expect(avisosDeLoRecibido(despues, recepciones, () => 1).map((a) => a.clave)).toEqual(['recibido-C']);
    const vuelta = aplicarCambiosIA(r.items as any, despues.map(volverALaFactura).filter(Boolean) as any, () => false);
    expect(vuelta.descartados).toEqual([]);
    expect(vuelta.items.map((f: any) => (f.incluir === false ? 0 : cantidadQueEntra(f)))).toEqual([12, 4, 5]);
  });
});

describe('con algo sin reconocer no se sabe qué falta', () => {
  // se vio mirando la pantalla: el Magistral había llegado sin reconocer y un toque lo dejaba afuera
  const filas = [fila('algodon', 20), fila('mayonesa', 36), fila('magistral', 21), fila('ayudin', 16)];
  const suelto = [{ descripcion: 'Código 7500435', codigo: '7500435', cantidad: 21 }];
  const r = rec([['algodon', 25], ['mayonesa', 34], ['ayudin', 16]], { sinResolver: suelto });

  it('nada de lo que parece faltar se saca con un toque, ni se dice que no llegó', () => {
    const d = diferenciasConLoRecibido(filas, [r]);
    expect(d.filter((x) => x.enDuda).map((x) => [x.sku, x.cambio])).toEqual([['magistral', null], ['mayonesa', null]]);
    const avisos = avisosDeLoRecibido(d, [r], () => 1).map((a) => a.texto);
    expect(avisos[0]).toBe('Llegó un producto nuevo que el sistema no reconoce: 21 de «Código 7500435». Decí qué es en la conciliación. Pueden ser «Producto magistral», «Producto mayonesa».');
    expect(avisos.join(' ')).not.toMatch(/no llegó/);
    // lo que llegó de más sí se sabe
    expect(avisos[1]).toBe('De «Producto algodon» llegaron 25 y van a entrar 20 al stock.');
  });

  it('avisa a administración aunque el producto nuevo tampoco esté reconocido en la factura (antes se salteaba)', () => {
    const conNuevo = [rec([['algodon', 20]], { sinResolver: suelto })];
    const d = diferenciasConLoRecibido([fila('algodon', 20), fila('', 21)], conNuevo);
    expect(d).toEqual([]);
    expect(avisosDeLoRecibido(d, conNuevo, () => 1).map((a) => a.texto)).toEqual(['Llegó un producto nuevo que el sistema no reconoce: 21 de «Código 7500435». Decí qué es en la conciliación.']);
  });

  it('lo escrito a mano en kilos dice que son kilos', () => {
    const conKilos = [rec([['algodon', 20]], { sinResolver: [{ descripcion: 'Sardo nuevo', codigo: null, cantidad: 1.05, unidad: 'kg' }] })];
    expect(avisosDeLoRecibido([], conKilos, () => 1)[0].texto).toBe('Llegó un producto nuevo que el sistema no reconoce: 1,05 kg de «Sardo nuevo». Decí qué es en la conciliación.');
  });

  it('al decir qué era, queda la diferencia de verdad y se puede corregir', () => {
    const d = diferenciasConLoRecibido(filas, [rec([['algodon', 20], ['mayonesa', 34], ['ayudin', 16], ['magistral', 21]])]);
    expect(d.map((x) => [x.sku, x.enDuda, x.cambio?.valor])).toEqual([['mayonesa', false, 34]]);
  });

  it('si está en una de dos entregas juntas, también', () => {
    expect(diferenciasConLoRecibido([fila('A', 10)], [rec([['A', 4]]), rec([['A', 5]], { id: 'r2', sinResolver: suelto })])[0]).toMatchObject({ enDuda: true, cambio: null });
  });
});
