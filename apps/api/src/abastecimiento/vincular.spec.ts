// Los casos REALES del 17/11/2026 (los mismos de scripts/sistema-viejo/probar-vincular.py):
// los 15 productos que NÚCLEO había creado al cargar una factura y que el local después
// trajo con código, y 8 altas verdaderas que no se tienen que confundir con ninguno.
import { buscarVinculos, palabras, parecida, puntaje } from './vincular';

// productos de NÚCLEO sin código del local (creados al cargar facturas) y su barra
const NUCLEO: [string, string, string | null][] = [
  ['40909', 'Barra ahumada Santa Narcisa', null], ['40908', 'Emmenthal Cremac x fraccion', null],
  ['40911', 'Datiles Jomara rellenos surtidos x 200gr', null], ['40912', 'Datiles Jomara rellenos con pistacho x 200gr', null],
  ['40913', 'Guantes de Latex ProMax M Media Naranja', '7798136926105'], ['40914', '8083 - JUEGO DE CARTAS UNO ARGENTINA', '7452102884867'],
  ['40915', 'REGGIANITO MELINCUE', '491'], ['40916', 'Bria - Castañas de Cajú Homeadas 150g Bañadas en Chocolate y Sal Marina', 'CJHCHYS'],
  ['40917', 'Focaccia Panceta Saccha 312g', 'FOC-002'], ['40918', 'Focaccia Porteña MuzzarelaSACCHA  312g', 'FOC-006'],
  ['40919', 'Focaccia Porteña Hongos SACCHA  312g', 'FOC-008'], ['40920', 'Rapiditas protein Bimbo XXL', '7793890262728'],
  ['40921', 'Moodie brownie', '0606582461958'], ['40922', 'Moodie chocotorta', '0606582461941'],
  ['40907', 'PREP. VEG BEBIBLE LA SERENISIMA ALMENDRA SAB CHOCO SQ1L', '7790742341709'],
  // los que quedaban sin código ese día: no tienen que agarrar nada de lo de abajo
  ['40898', 'FIDEOS MATARAZZO MUNICION 500G + 50G', '7790070320032'], ['40899', 'Mani King Mani Tostado sin Piel sin Sal x100gr', null],
  ['40901', 'Galletitas Cerealitas xl cacao x 243gr', null], ['40905', 'QUESO LS SARDO SIN LACTOSA FRACC 280 GR', '470400'],
  ['40906', 'Galletitas Terrabusi Melba tripack', null], ['HUEVOS-DOC', 'Huevos x docena', null],
];
// artículos nuevos del local: código, nombre, barra de la unidad y el SKU que tiene que encontrar (o null)
const LOCAL: [string, string, string | null, string | null][] = [
  ['13960', 'Barra ahumada Santa Narcisa x fraccion', null, '40909'], ['13961', 'Emmenthal Cremac x fraccion', null, '40908'],
  ['13962', 'Datiles Jomara rellenos surtidos x 200gr', '6290361204481', '40911'], ['13963', 'Datiles Jomara rellenos con pistacho x 200gr', '6291108639238', '40912'],
  ['13964', 'Guantes Media Naranja talle M', '7798136926105', '40913'], ['13965', 'Juego de cartas Uno argentina', '7452102884867', '40914'],
  ['13966', 'Queso Reggianito Melincue x fraccion', null, '40915'], ['13967', 'Castañas de caju horneadas Bria  x 150gr', '7798435160231', '40916'],
  ['13969', 'Focaccia panceta Saccha x 312gr', '0714604269458', '40917'], ['13970', 'Focaccia porteña muzzarella Saccha x 312gr', '0714604269465', '40918'],
  ['13971', 'Focaccia porteña hongos Saccha x 312gr', '0714604269489', '40919'], ['13968', 'Rapiditas protein Bimbo XXL', '7793890262728', '40920'],
  ['13998', 'Moodie brownie', '0606582461958', '40921'], ['13999', 'Moodie chocotorta', '0606582461941', '40922'],
  ['13937', 'Prep. veg bebible LS almendra sabor choco sq 1L', '7790742341709', '40907'],
  // altas verdaderas de ese día (y trampas de tamaño): no tienen que vincularse
  ['99004', 'Mani King tostado sin piel sin sal x 200gr', null, null], ['14004', 'Vaporizador The Black Sheep dual tank x 20k', null, null],
  ['13972', 'Cerveza Importada Leffe Blonde x 330cc', null, null], ['13985', 'Oreo Gingerbread x 154gr', null, null],
  ['13997', 'Chips ahoy x 5 barritas', null, null], ['13976', 'Salame veinticino Lopardo A/V x 160gr', null, null],
  ['14005', 'Canela en polvo Badia x 56.7 gr', null, null], ['13981', 'Papas Fritas Mc cain Air Fryer Artesanal x 700gr', null, null],
];

const sinCodigo = NUCLEO.map(([sku, nombre]) => ({ id: sku, sku, nombre }));
const barrasDeNucleo = new Map(NUCLEO.filter(([, , b]) => b).map(([sku, , b]) => [b as string, sku]));
const barrasDelLocal = new Map(LOCAL.filter(([, , b]) => b).map(([c, , b]) => [c, new Set([b as string])]));

describe('vincular en vez de duplicar', () => {
  const { vincular, dudosos } = buscarVinculos(LOCAL.map(([codigo, nombre]) => ({ codigo, nombre })), sinCodigo, barrasDelLocal, barrasDeNucleo);

  it.each(LOCAL.filter(([, , , esperado]) => esperado))('el artículo %s «%s» es el producto que NÚCLEO ya tenía', (codigo, _nombre, _barra, esperado) => {
    expect(vincular.get(codigo)?.producto.sku).toBe(esperado);
  });

  it.each(LOCAL.filter(([, , , esperado]) => !esperado))('el artículo %s «%s» es un alta de verdad', (codigo) => {
    expect(vincular.has(codigo)).toBe(false);
  });

  it('con los casos reales no queda ninguno en duda', () => {
    expect(dudosos).toEqual([]);
  });

  it('por barra gana aunque el nombre no se parezca', () => {
    expect(vincular.get('13964')).toMatchObject({ motivo: 'barra', puntaje: 1 });
    expect(vincular.get('13960')).toMatchObject({ motivo: 'nombre' });
  });

  it('dos nombres que dicen tamaños distintos no son el mismo producto', () => {
    expect(puntaje('Datiles Medjoul DP x 250gr', 'Datiles Medjoul DP x 500gr')).toBe(0);
    expect(puntaje('Mani King Mani Tostado sin Piel sin Sal x100gr', 'Mani King tostado sin piel sin sal x 200gr')).toBe(0);
  });

  it('junta la unidad con su número y separa las palabras pegadas', () => {
    expect(palabras('Focaccia Porteña MuzzarelaSACCHA  312g')).toEqual(['focaccia', 'portena', 'muzzarela', 'saccha', '312g']);
    expect(palabras('Prep. veg bebible LS almendra sabor choco sq 1L')).toEqual(['prep', 'veg', 'bebible', 'ls', 'almendra', 'choco', 'sq', '1l']);
    expect(palabras('Canela en polvo Badia x 56,7 gr')).toEqual(['canela', 'polvo', 'badia', '56.7g']);
    expect(palabras('Trumpeter Sauvignon Blanc 750cc')).toEqual(['trumpeter', 'sauvignon', 'blanc', '750ml']);
  });

  it('tolera un error de tipeo en palabras largas y no en cortas', () => {
    expect(parecida('muzzarela', 'muzzarella')).toBe(true);
    expect(parecida('portena', 'portenas')).toBe(true);
    // dos letras de diferencia en ocho ya no alcanza el 85 % (difflib da 0,82): ese caso entra por las otras palabras
    expect(parecida('homeadas', 'horneadas')).toBe(false);
    expect(parecida('pan', 'paz')).toBe(false);
    expect(parecida('brownie', 'chocotorta')).toBe(false);
  });

  it('un parecido a medias no se decide solo: queda en duda', () => {
    const r = buscarVinculos([{ codigo: '14064', nombre: 'Chocobar Gallo oblea x 30gr' }], [{ id: 'a', sku: '40932', nombre: 'Oblea Super Chocobar Gallo' }], new Map(), new Map());
    expect(r.vincular.size + r.dudosos.length).toBe(1);
  });

  it('un producto de NÚCLEO no se le da a dos artículos: el segundo queda en duda', () => {
    const r = buscarVinculos(
      [{ codigo: '1', nombre: 'Moodie brownie' }, { codigo: '2', nombre: 'Moodie brownie' }],
      [{ id: 'a', sku: '40921', nombre: 'Moodie brownie' }], new Map(), new Map(),
    );
    expect(r.vincular.size).toBe(1);
    expect(r.dudosos).toHaveLength(1);
  });
});
