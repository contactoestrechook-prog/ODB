// La carga que hacen los dueños con los archivos del local (carga-del-local.ts). Cada
// prueba es una regla que ya se aplicó a mano en las cargas del 10/11 al 11/12/2026.
import {
  cuerpoParaLaBase, hayCambios, planDeArticulos, planDeCarga, repetidosDelLocal,
  type ArticuloDelLocal, type BarraDelLocal, type BaseArticulos, type BaseCarga, type EntradaCarga, type ProductoDeNucleo,
} from './carga-del-local';

const ST = '229906e6-df69-48eb-b027-2b57fefb89fe';
const AHORA = new Date('2026-12-12T18:00:00-03:00');
const CORTE = '2026-12-12T16:35:40-03:00';

const art = (codigo: string, nombre: string, precio: number | null, mas: Partial<ArticuloDelLocal> = {}): ArticuloDelLocal =>
  ({ codigo, nombre, rubro: 'Almacen', iva: 21, costo: 0, precio, plu: codigo, ...mas });
const prod = (id: string, codigo: string | null, nombre: string, mas: Partial<ProductoDeNucleo> = {}): ProductoDeNucleo =>
  ({ id, sku: codigo ? `L${codigo}` : `409${id}`, nombre, codigo_legacy: codigo, activo: true, costo: 0, categoria_id: 'cat-almacen', plu: null, ...mas });
const baseDe = (productos: ProductoDeNucleo[], precios: Record<string, number> = {}, barras: Record<string, string> = {}): BaseArticulos =>
  ({ productos, precios: new Map(Object.entries(precios)), preciosAMano: new Set(['b']), barras: new Map(Object.entries(barras)) });
const planDe = (articulos: ArticuloDelLocal[], base: BaseArticulos, mas: { barras?: BarraDelLocal[] | null; stock?: { codigo: string; cantidad: number }[]; decisiones?: Record<string, 'mismo' | 'otro'> } = {}) =>
  planDeArticulos({ articulos, barras: mas.barras ?? null, stock: mas.stock ?? [], decisiones: mas.decisiones ?? {} }, base);

describe('precios: el local manda, sin interpretar', () => {
  const base = baseDe(
    [prod('a', '10', 'Trumpeter Sauvignon Blanc', { costo: 6500 }), prod('b', '20', 'Hielo 5 kg', { costo: 2000 }), prod('c', '30', 'Servilletas Sussex', { costo: 50000 }),
      prod('d', '40', 'Jamón crudo', { costo: 5000 }), prod('e', '50', 'Cabrales grano'), prod('f', '60', 'Sin precio todavía')],
    { a: 10900, b: 3900, c: 80900, d: 5790, e: 4500 },
  );
  const plan = planDe([
    art('10', 'Trumpeter Sauvignon Blanc 750cc', 10900), art('20', 'Hielo x 5kg', 8000), art('30', 'Servilletas Sussex', 2800),
    art('40', 'Jamon crudo Las Dinas', 94000), art('50', 'Cabrales grano 500g', 0.01), art('60', 'Sin precio', 1500), art('70', 'Vacío', null),
  ], base);
  const precio = (id: string) => plan.precios.find((p) => p.producto_id === id);

  it('el que está igual no se toca', () => expect(precio('a')).toBeUndefined());
  it('el que cambió toma el del local, aunque en NÚCLEO lo hayan remarcado a mano; y lo marca para que el dueño lo vea', () => {
    expect(precio('b')).toMatchObject({ antes: 3900, precio: 8000, ojo: null, aMano: true });
    expect(precio('c')).toMatchObject({ aMano: false });
  });
  it('por debajo del costo se copia igual, marcado para mirar', () => expect(precio('c')).toMatchObject({ precio: 2800, ojo: 'debajo_del_costo' }));
  it('a más de diez veces el costo se copia igual, marcado para mirar', () => expect(precio('d')).toMatchObject({ precio: 94000, ojo: 'mas_de_10_veces_el_costo' }));
  it('un precio de relleno ($ 0,01) no se copia: queda el de NÚCLEO', () => {
    expect(precio('e')).toBeUndefined();
    expect(plan.fuera.preciosDeRelleno).toEqual([{ codigo: '50', nombre: 'Cabrales grano', precioLocal: 0.01, precioNucleo: 4500 }]);
  });
  it('un producto que no tenía precio en NÚCLEO lo recibe', () => expect(precio('f')).toMatchObject({ antes: null, precio: 1500 }));
  it('una diferencia de menos de un centavo no es un cambio', () => {
    expect(planDe([art('10', 'x', 10900.004)], base).precios).toEqual([]);
  });
});

describe('códigos que el local tiene repetidos', () => {
  const base = baseDe([prod('v', '10610', 'Domain Bousquet Reserva'), prod('m', '11347', 'Mogul'), prod('g', '555', 'Gillette')], { v: 12500, m: 2600, g: 5000 }, {});
  const articulos = [
    art('10610', 'Domain Bousquet Reserva Cabernet Franc x750cc', 13000), art('10610', 'Limpiador liquido Procenex x 1800ml', 5900),
    art('11347', 'Mogul Bañados en Chocolates x 80gr', 2900), art('11347', 'Mogul Bañados en Chocolates x 80gr', 2600),
    art('555', 'Gillette Mach 3', 5500), art('555', 'Gillette  mach 3', 5500),
  ];

  it('los reconoce: dos artículos distintos, el mismo dos veces, y el mismo con el mismo precio', () => {
    expect(repetidosDelLocal(articulos)).toEqual([
      { codigo: '10610', nombres: ['Domain Bousquet Reserva Cabernet Franc x750cc', 'Limpiador liquido Procenex x 1800ml'], mismoArticulo: false, mismoPrecio: false },
      { codigo: '11347', nombres: ['Mogul Bañados en Chocolates x 80gr', 'Mogul Bañados en Chocolates x 80gr'], mismoArticulo: true, mismoPrecio: false },
      { codigo: '555', nombres: ['Gillette Mach 3', 'Gillette  mach 3'], mismoArticulo: true, mismoPrecio: true },
    ]);
  });

  const entrada: EntradaCarga = {
    sucursalId: ST, corte: CORTE, articulos, barras: [{ codigo: '10610', barra: '7790000000017', unidades: 1 }], decisiones: {},
    stock: [{ codigo: '10610', cantidad: 12 }, { codigo: '10610', cantidad: 0 }, { codigo: '11347', cantidad: -3 }, { codigo: '11347', cantidad: 12 }, { codigo: '555', cantidad: 4 }, { codigo: '555', cantidad: 1 }],
    ventas: [{ fecha: '2026-12-11', codigo: '10610', unidades: 2 }, { fecha: '2026-12-11', codigo: '11347', unidades: 5 }],
  };
  const puesta = { productos: [], stock: new Map([['v', 3], ['m', 1], ['g', 0]]), movimientos: [], reservado: new Map(), ultimaSincronizacion: '2026-12-11T19:47:40Z', ventasHasta: '2026-12-10' };
  const plan = planDeCarga(entrada, { puesta, articulos: base }, AHORA);

  it('a dos artículos distintos en un código no se les toca stock, ventas, precio ni barras', () => {
    expect(plan.puesta.stock.find((s) => s.producto_id === 'v')).toBeUndefined();
    expect(plan.puesta.ventas.find((v) => v.producto_id === 'v')).toBeUndefined();
    expect(plan.articulos!.precios.find((p) => p.producto_id === 'v')).toBeUndefined();
    expect(plan.articulos!.barrasNuevas).toEqual([]);
  });
  it('el mismo artículo cargado dos veces: el stock se suma (−3 + 12 = 9) y el precio, que son dos, no se toca', () => {
    expect(plan.puesta.stock.find((s) => s.producto_id === 'm')).toMatchObject({ antes: 1, objetivo: 9 });
    expect(plan.puesta.ventas.find((v) => v.producto_id === 'm')).toMatchObject({ unidades: 5 });
    expect(plan.articulos!.precios.find((p) => p.producto_id === 'm')).toBeUndefined();
    expect(plan.articulos!.fuera.repetidosConDosPrecios).toEqual([{ codigo: '11347', nombre: 'Mogul Bañados en Chocolates x 80gr' }]);
  });
  it('el mismo artículo dos veces con el mismo precio sigue como uno normal', () => {
    expect(plan.puesta.stock.find((s) => s.producto_id === 'g')).toMatchObject({ objetivo: 5 });
    expect(plan.articulos!.precios.find((p) => p.producto_id === 'g')).toMatchObject({ antes: 5000, precio: 5500 });
  });
  it('lo que no se toca tampoco entra en el control contra el archivo', () => {
    expect(plan.entradaPuesta.stock.map((s) => s.codigo)).toEqual(['11347', '11347', '555', '555']);
  });
});

describe('productos nuevos', () => {
  const base = baseDe(
    [prod('a', '10', 'Trumpeter Malbec', { categoria_id: 'cat-vinos' }), prod('b', '11', 'Alamos Malbec', { categoria_id: 'cat-vinos' }), prod('c', '12', 'Otro vino', { categoria_id: 'cat-otra' }),
      prod('s1', null, 'Moodie brownie'), prod('s2', null, 'Limonada La Frutta jengibre x 500 ml'), prod('s3', null, 'Aceite Cocinero 900ml'), prod('viejo', null, 'Dado de baja sin código', { activo: false }),
      prod('conL', null, 'Ya tenía el SKU', { sku: 'L900' })],
    { a: 9000, b: 9000, c: 9000 },
    { '0606582461958': 's1', '7790000000055': 'a' },
  );
  const articulos = [
    art('10', 'Trumpeter Malbec', 9000, { rubro: 'Vinos Tintos Malbec' }), art('11', 'Alamos Malbec', 9000, { rubro: 'Vinos Tintos Malbec' }), art('12', 'Otro vino', 9000, { rubro: 'Vinos Tintos Malbec' }),
    art('14100', 'Luigi Bosca Malbec 750cc', 21000, { rubro: 'Vinos Tintos Malbec', costo: 12000, iva: 21, plu: '14100' }),
    art('14101', 'Galletitas nuevas x 200gr', 1800, { rubro: 'Galletitas', iva: 10.5, plu: '' }),
    art('14102', 'Sin precio en el local', 0.01),
    art('14103', 'Brownie Moodie', 4200),
    art('14104', 'La Frutta limonada menta 500ml', 900),
    art('14105', 'Aceite Cocinero x 900 ml', 3500),
    art('900', 'El del SKU', 700),
  ];
  const barras: BarraDelLocal[] = [
    { codigo: '14100', barra: '7791234567890', unidades: 1 }, { codigo: '14100', barra: '7791234567891', unidades: 6 }, { codigo: '14100', barra: '77912', unidades: 1 },
    { codigo: '14101', barra: '7790000000055', unidades: 1 }, // en NÚCLEO es del Trumpeter
    { codigo: '14103', barra: '0606582461958', unidades: 0 },
  ];
  const stock = [{ codigo: '14100', cantidad: 12 }, { codigo: '14101', cantidad: -2 }, { codigo: '14103', cantidad: 5 }];
  const plan = planDe(articulos, base, { barras, stock });
  const alta = (codigo: string) => plan.altas.find((a) => a.codigo === codigo);

  it('se crea con su precio, su costo, su stock, sus barras de unidad, la categoría de su rubro y si es alcohol', () => {
    expect(alta('14100')).toEqual({
      codigo: '14100', sku: 'L14100', nombre: 'Luigi Bosca Malbec 750cc', rubro: 'Vinos Tintos Malbec', categoria_id: 'cat-vinos', es_alcohol: true,
      precio: 21000, costo: 12000, alicuota_iva: 21, plu: '14100', stock: 12, barras: ['7791234567890'],
    });
  });
  it('un stock negativo del local entra en cero; sin rubro conocido queda sin categoría; la barra que es de otro producto no se le pone', () => {
    expect(alta('14101')).toMatchObject({ stock: 0, categoria_id: null, es_alcohol: false, alicuota_iva: 10.5, plu: null, barras: [] });
    expect(plan.fuera.barrasDeOtroProducto).toEqual([{ barra: '7790000000055', codigo: '14101', nombre: 'Galletitas nuevas x 200gr', nombreDelOtro: 'Trumpeter Malbec' }]);
  });
  it('sin un precio de verdad no se crea', () => {
    expect(alta('14102')).toBeUndefined();
    expect(plan.fuera.nuevosSinPrecio).toEqual([{ codigo: '14102', nombre: 'Sin precio en el local', precioLocal: 0.01 }]);
  });
  it('el que NÚCLEO ya tenía sin código (misma barra) se une en vez de duplicarse', () => {
    expect(alta('14103')).toBeUndefined();
    expect(plan.unidos.find((u) => u.codigo === '14103')).toMatchObject({ producto_id: 's1', motivo: 'barra' });
    expect(plan.productoDe.get('14103')?.id).toBe('s1');
    expect(plan.precios.find((p) => p.producto_id === 's1')).toMatchObject({ antes: null, precio: 4200 });
  });
  it('el que se llama casi igual se une por el nombre', () => {
    expect(plan.unidos.find((u) => u.codigo === '14105')).toMatchObject({ producto_id: 's3', motivo: 'nombre' });
  });
  it('el parecido a medias no se decide solo: ni se crea ni se une hasta que el dueño conteste', () => {
    expect(alta('14104')).toBeUndefined();
    expect(plan.unidos.find((u) => u.codigo === '14104')).toBeUndefined();
    expect(plan.dudas).toEqual([expect.objectContaining({ codigo: '14104', nombreLocal: 'La Frutta limonada menta 500ml', sku: '409s2', nombreNucleo: 'Limonada La Frutta jengibre x 500 ml', puntaje: 0.75, ocupado: false })]);
  });
  it('si el dueño dice que es el mismo, se une; si dice que es otro, se crea', () => {
    const mismo = planDe(articulos, base, { barras, stock, decisiones: { '14104': 'mismo' } });
    expect(mismo.dudas).toEqual([]);
    expect(mismo.unidos.find((u) => u.codigo === '14104')).toMatchObject({ producto_id: 's2', motivo: 'decidido' });
    const otro = planDe(articulos, base, { barras, stock, decisiones: { '14104': 'otro' } });
    expect(otro.dudas).toEqual([]);
    expect(otro.altas.find((a) => a.codigo === '14104')).toMatchObject({ precio: 900 });
  });
  it('si el producto al que se parecía ya quedó unido con su artículo de verdad, no hay nada que preguntar: es otro y se crea', () => {
    // el 3/12/2026: la Moretti de NÚCLEO se unió con su artículo; la Peroni 0,0%, que se le parecía, era un alta
    const b = baseDe([prod('m', null, 'CERVEZA IMPORTADA BIRRA MORETTI X330CC')], {}, { '8002150001200': 'm' });
    const r = planDe([art('14090', 'Cerveza Importada Birra Moretti x330cc', 4900), art('14103', 'Cerveza Importada Peroni 0,0% x330cc', 4900)], b,
      { barras: [{ codigo: '14090', barra: '8002150001200', unidades: 1 }] });
    expect(r.unidos.map((u) => u.codigo)).toEqual(['14090']);
    expect(r.dudas).toEqual([]);
    expect(r.altas.map((x) => x.codigo)).toEqual(['14103']);
  });
  it('dos artículos en duda con el mismo producto: si el dueño dice «es el mismo» en los dos, el segundo vuelve a preguntar', () => {
    const b = baseDe([prod('s2', null, 'Limonada La Frutta jengibre x 500 ml')]);
    const dos = [art('1', 'La Frutta limonada menta 500ml', 900), art('2', 'La Frutta limonada pomelo 500ml', 900)];
    const r = planDe(dos, b, { decisiones: { '1': 'mismo', '2': 'mismo' } });
    expect(r.unidos.map((u) => u.codigo)).toEqual(['1']);
    expect(r.dudas).toEqual([expect.objectContaining({ codigo: '2', ocupado: true })]);
  });
  it('si el SKU que le tocaría ya existe sin código, es ese producto', () => {
    expect(alta('900')).toBeUndefined();
    expect(plan.unidos.find((u) => u.codigo === '900')).toMatchObject({ producto_id: 'conL', motivo: 'sku' });
  });
  it('un producto dado de baja no se usa para unir', () => {
    expect(plan.unidos.some((u) => u.producto_id === 'viejo')).toBe(false);
  });
});

describe('lo que faltaba y las barras de lo que ya existe', () => {
  const base = baseDe(
    [prod('a', '10', 'Con costo', { costo: 500 }), prod('b', '20', 'Sin costo'), prod('c', '30', 'Levite'), prod('d', '40', 'De baja', { activo: false }), prod('e', '50', 'Otro')],
    { a: 1000, b: 1000, c: 1000, d: 1000, e: 1000 },
    { '7790000000017': 'a', '7790000000024': 'a', '7790000000031': 'c', '7790000000062': 'e' },
  );
  const plan = planDe(
    [art('10', 'Con costo', 1000, { costo: 900 }), art('20', 'Sin costo', 1000, { costo: 650 }), art('30', 'Levite', 1000), art('40', 'De baja', 1000), art('50', 'Otro', 1000), art('60', 'Sexto', 1000)],
    baseDe([...base.productos, prod('f', '60', 'Sexto')], { a: 1000, b: 1000, c: 1000, d: 1000, e: 1000, f: 1000 }, Object.fromEntries(base.barras)),
    {
      stock: [{ codigo: '40', cantidad: 6 }],
      barras: [
        { codigo: '10', barra: '7790000000017', unidades: 1 }, // ya está
        { codigo: '10', barra: '7790000000024', unidades: 6 }, // la de la caja, puesta como unidad: se saca
        { codigo: '20', barra: '7790000000048', unidades: 1 }, // nueva
        { codigo: '20', barra: '7790000000048', unidades: 1 }, // la misma dos veces: una sola
        { codigo: '30', barra: '7790000000031', unidades: 1 }, { codigo: '30', barra: '7790000000031', unidades: 6 }, // unidad y caja a la vez
        { codigo: '20', barra: '7790000000062', unidades: 1 }, // en NÚCLEO es de «Otro»
        { codigo: '50', barra: '7790000000079', unidades: 1 }, { codigo: '60', barra: '7790000000079', unidades: 1 }, // en dos artículos del local
        { codigo: '50', barra: '123', unidades: 1 }, // no es una barra
      ],
    },
  );

  it('el costo solo se completa si en NÚCLEO está vacío', () => expect(plan.costos).toEqual([{ producto_id: 'b', costo: 650 }]));
  it('agrega la barra nueva de la unidad, una sola vez', () => expect(plan.barrasNuevas).toEqual([{ barra: '7790000000048', producto_id: 'b' }]));
  it('saca la barra de la caja que estaba puesta como unidad', () => expect(plan.barrasDeCaja).toEqual([{ barra: '7790000000024', producto_id: 'a', unidades: 6 }]));
  it('no mueve la barra que en NÚCLEO es de otro producto', () => expect(plan.fuera.barrasDeOtroProducto).toEqual([{ barra: '7790000000062', codigo: '20', nombre: 'Sin costo', nombreDelOtro: 'Otro' }]));
  it('no saca la que el local tiene como unidad y como caja a la vez', () => expect(plan.fuera.barrasUnidadYCaja).toEqual([{ barra: '7790000000031', codigo: '30', nombre: 'Levite', unidades: 6 }]));
  it('no pone la barra que el local tiene en dos artículos: no se sabe de cuál es', () => {
    expect(plan.fuera.barrasEnDosArticulos.map((b) => b.codigo)).toEqual(['50', '60']);
    expect(plan.barrasNuevas.some((b) => b.barra === '7790000000079')).toBe(false);
  });
  it('avisa el producto dado de baja que el local tiene con stock', () => expect(plan.fuera.deBajaConStock).toEqual([{ codigo: '40', nombre: 'De baja', stock: 6 }]));
});

describe('la carga entera', () => {
  const productos = [prod('a', '10', 'Trumpeter'), prod('b', '20', 'Hielo'), prod('s1', null, 'Moodie brownie')];
  const base = (conLista = true): BaseCarga => ({
    puesta: {
      productos: productos.filter((p) => p.codigo_legacy).map(({ id, sku, nombre, codigo_legacy, activo }) => ({ id, sku, nombre, codigo_legacy, activo })),
      stock: new Map([['a', 30], ['b', 4], ['s1', 7]]), movimientos: [], reservado: new Map([['a', 2]]),
      ultimaSincronizacion: '2026-12-11T19:47:40Z', ventasHasta: '2026-12-10',
    },
    articulos: conLista ? baseDe(productos, { a: 10900, b: 3900 }, { '0606582461958': 's1' }) : null,
  });
  const entrada = (mas: Partial<EntradaCarga> = {}): EntradaCarga => ({
    sucursalId: ST, corte: CORTE, decisiones: {},
    articulos: [art('10', 'Trumpeter', 10900), art('20', 'Hielo', 8000), art('14103', 'Brownie Moodie', 4200), art('14100', 'Vino nuevo', 21000)],
    stock: [{ codigo: '10', cantidad: 35.855 }, { codigo: '20', cantidad: -1 }, { codigo: '14103', cantidad: 5 }, { codigo: '14100', cantidad: 12 }],
    ventas: [{ fecha: '2026-12-11', codigo: '10', unidades: 3 }, { fecha: '2026-12-12', codigo: '10', unidades: 1 }, { fecha: '2026-12-11', codigo: '14100', unidades: 2 }],
    barras: [{ codigo: '14103', barra: '0606582461958', unidades: 1 }, { codigo: '14100', barra: '7791234567890', unidades: 1 }],
    ...mas,
  });

  it('arma todo junto: stock (con el producto que se une), ventas de los días completos, precios y el producto nuevo', () => {
    const plan = planDeCarga(entrada(), base(), AHORA);
    expect(plan.frenos).toEqual([]);
    expect(plan.puesta.referencia).toBe('crack-20261212-1635');
    // el Trumpeter: 35,855 del local − 2 reservados; el hielo, negativo → 0; el brownie que NÚCLEO tenía sin código toma el stock del local
    expect(plan.puesta.stock).toEqual([
      { producto_id: 'a', objetivo: 33.855, antes: 30, crack: 35.855, reservado: 2 },
      { producto_id: 'b', objetivo: 0, antes: 4, crack: -1, reservado: 0 },
      { producto_id: 's1', objetivo: 5, antes: 7, crack: 5, reservado: 0 },
    ]);
    // el día del corte queda para la próxima; las ventas del producto nuevo no entran
    expect(plan.puesta.ventas).toEqual([{ producto_id: 'a', sku: 'L10', codigo: '10', nombre: 'Trumpeter', fecha: '2026-12-11', unidades: 3 }]);
    expect(plan.articulos!.precios.map((p) => [p.producto_id, p.precio])).toEqual([['b', 8000], ['s1', 4200]]);
    expect(plan.articulos!.altas.map((a) => [a.codigo, a.stock, a.barras])).toEqual([['14100', 12, ['7791234567890']]]);
    expect(hayCambios(plan)).toBe(true);
  });

  it('lo que le llega a la base: el stock por diferencia y cada parte de los artículos', () => {
    const cuerpo = cuerpoParaLaBase(planDeCarga(entrada(), base(), AHORA));
    expect(cuerpo.puesta).toMatchObject({ sucursal_id: ST, referencia: 'crack-20261212-1635', corte: CORTE });
    expect(cuerpo.puesta.stock[0]).toEqual({ producto_id: 'a', objetivo: 33.855, antes: 30 });
    expect(cuerpo.articulos).toEqual({
      unir: [{ codigo: '14103', producto_id: 's1' }],
      altas: [{ codigo: '14100', nombre: 'Vino nuevo', categoria_id: 'cat-almacen', es_alcohol: false, precio: 21000, costo: 0, alicuota_iva: 21, plu: '14100', stock: 12, barras: ['7791234567890'] }],
      costos: [],
      precios: [{ producto_id: 'b', precio: 8000 }, { producto_id: 's1', precio: 4200 }],
      barras_nuevas: [], barras_de_caja: [],
    });
  });

  it('frena si el archivo de artículos y el de stock no son de la misma bajada', () => {
    const otros = Array.from({ length: 30 }, (_, i) => art(String(5000 + i), `Solo en artículos ${i}`, 1000));
    const plan = planDeCarga(entrada({ articulos: [...entrada().articulos, ...otros] }), base(), AHORA);
    expect(plan.frenos.join(' ')).toMatch(/no son de la misma bajada: el de artículos trae 30 que no están en el de stock/);
  });

  it('frena si el archivo de barras es de otra bajada', () => {
    const barras = Array.from({ length: 8 }, (_, i) => ({ codigo: String(7000 + i), barra: `77900000000${i}0`, unidades: 1 }));
    expect(planDeCarga(entrada({ barras }), base(), AHORA).frenos.join(' ')).toMatch(/códigos de barras no es de la misma bajada/);
  });

  it('frena con un archivo anterior a la última carga', () => {
    expect(planDeCarga(entrada({ corte: '2026-12-11T16:35:40-03:00' }), base(), AHORA).frenos.join(' ')).toMatch(/anterior a la última carga/);
  });

  it('sin el archivo de ventas se puede: el stock y los precios entran, y avisa', () => {
    const plan = planDeCarga(entrada({ ventas: null }), base(), AHORA);
    expect(plan.frenos).toEqual([]);
    expect(plan.puesta.ventas).toEqual([]);
    expect(plan.avisos.join(' ')).toMatch(/No subiste el archivo de ventas/);
  });

  it('el local que no manda la lista: solo stock y ventas; ni precios ni productos nuevos', () => {
    const plan = planDeCarga(entrada(), base(false), AHORA);
    expect(plan.articulos).toBeNull();
    expect(plan.puesta.stock.map((s) => s.producto_id)).toEqual(['a', 'b']);
    expect(plan.soloEnEsteLocal).toEqual([{ codigo: '14100', nombre: 'Vino nuevo', stock: 12 }, { codigo: '14103', nombre: 'Brownie Moodie', stock: 5 }]);
    expect(cuerpoParaLaBase(plan).articulos).toBeNull();
  });

  it('con todo igual no hay nada para aplicar', () => {
    const igual = base();
    igual.puesta.stock = new Map([['a', 33.855], ['b', 0], ['s1', 5]]);
    igual.puesta.ventasHasta = '2026-12-11';
    const plan = planDeCarga(entrada({
      articulos: [art('10', 'Trumpeter', 10900), art('20', 'Hielo', 3900)],
      stock: [{ codigo: '10', cantidad: 35.855 }, { codigo: '20', cantidad: -1 }], barras: [],
    }), igual, AHORA);
    expect(hayCambios(plan)).toBe(false);
  });
});
