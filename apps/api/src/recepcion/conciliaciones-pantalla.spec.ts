import { agrupar, enCualFalta, sePuedeConVarias, type Tarjeta } from '../../../admin/app/lib/conciliaciones';

const t = (x: Partial<Tarjeta> & { p?: string; s?: string } = {}): Tarjeta => ({
  id: Math.random().toString(), clase: 'recepcion', estado: 'espera', fecha: '2026-12-01T14:03:00Z',
  proveedor: { id: x.p ?? 'luvik', nombre: x.p ?? 'luvik' }, sucursal: { id: x.s ?? 'st', nombre: x.s ?? 'st' },
  recepciones: [], comprobante: null, cruce: null, propuestas: [], alertas: [], ...x,
});
const remito = (x: Partial<NonNullable<Tarjeta['remito']>> = {}) => ({ id: 'r', numero: '1', orden: 1, total: 1, quien: null, sinPrecio: false, marcadoSinFactura: false, nuncaFactura: false, items: [], ...x });

it('agrupa por proveedor, por día de Buenos Aires y por sucursal', () => {
  const lista = [t({ p: 'Zeta' }), t({ p: 'Álamo' }), t({ p: 'Zeta', s: 'si', fecha: '2026-12-01T02:30:00Z' })];
  expect(agrupar(lista, 'nada').map((g) => [g.titulo, g.tarjetas.length])).toEqual([[null, 3]]);
  expect(agrupar(lista, 'proveedor').map((g) => [g.titulo, g.tarjetas.length])).toEqual([['Álamo', 1], ['Zeta', 2]]);
  // a las 23:30 del 30/11 en Buenos Aires ya es 1/12 en el servidor
  expect(agrupar(lista, 'dia').map((g) => [g.clave, g.tarjetas.length])).toEqual([['2026-12-01', 2], ['2026-11-30', 1]]);
  expect(agrupar(lista, 'sucursal').map((g) => g.tarjetas.length)).toEqual([1, 2]);
  expect(agrupar([], 'proveedor')).toEqual([]);
});

it('juntar en una factura: sólo entregas del mismo proveedor y la misma sucursal', () => {
  expect(sePuedeConVarias([t(), t()]).unir).toBe(true);
  expect(sePuedeConVarias([t(), t({ p: 'farina' })])).toMatchObject({ unir: false, porque: expect.stringContaining('mismo proveedor') });
  expect(sePuedeConVarias([t(), t({ s: 'si' })])).toMatchObject({ unir: false, porque: expect.stringContaining('misma sucursal') });
});

it('lo que entró sin precio nunca se marca «no va a venir factura»: quedaría sin costo', () => {
  const de = (x = {}) => t({ clase: 'remito', remito: remito(x) });
  expect(sePuedeConVarias([de(), de()]).sinFactura).toBe(true);
  expect(sePuedeConVarias([de(), de({ sinPrecio: true })]).sinFactura).toBe(false);
  expect(sePuedeConVarias([t({ clase: 'remito', estado: 'sin_factura', remito: remito({ marcadoSinFactura: true }) })]).esperar).toBe(true);
  // el que nunca facturó está ahí por sí solo: no hay nada que volver atrás
  expect(sePuedeConVarias([t({ clase: 'remito', estado: 'sin_factura', remito: remito({ nuncaFactura: true }) })]).esperar).toBe(false);
});

it('revisar de a varias: sólo cruces con algo para revisar; mezcladas, dice por qué no', () => {
  const c = t({ clase: 'cruce', estado: 'revisar' });
  expect(sePuedeConVarias([c, c]).revisar).toBe(true);
  expect(sePuedeConVarias([c, t({ clase: 'cruce', estado: 'lista' })])).toMatchObject({ revisar: false, porque: expect.stringContaining('en común') });
  expect(sePuedeConVarias([])).toEqual({ unir: false, revisar: false, sinFactura: false, esperar: false, porque: null });
});

it('si lo buscado está en otro estado, dice en cuál', () => {
  expect(enCualFalta([t({ estado: 'espera' }), t({ estado: 'lista' })], 'revisar')).toBe('Sí hay en «En espera» y en «Conciliadas».');
  expect(enCualFalta([], 'revisar')).toBeUndefined();
});
