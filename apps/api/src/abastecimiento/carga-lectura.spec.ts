// La lectura de los archivos del local que hace el panel (apps/admin/app/lib/carga-del-local.ts):
// reconocer cada archivo por sus columnas, leerlo, y no dejar pasar bajadas mezcladas. Los
// encabezados son los de los archivos reales del Crack del 11/12/2026.
import { cuerpoDeCarga, leerArticulos, leerBarras, leerCarga, numeroONada, reconocerArchivo, type LocalDeCarga } from '../../../admin/app/lib/carga-del-local';
import { textoDelArchivo } from '../../../admin/app/lib/puesta-al-dia';

const ENC = {
  articulos: 'Código interno;Descripcion;RUBRO;unidades por pack o caja;alícuota de IVA;costo actual;Lista Precio 1;Lista Precio 2;Lista Precio 3;Lista Precio 4;PLU de balanza;proveedor habitual',
  stock: 'Código interno;sucursal;cantidad a la fecha;fecha y hora del corte;stock mínimo;último costo de compra',
  barras: 'Código interno del producto;código de barras (EAN);descripción del código;cantidad que representa',
  ventas: 'Fecha;sucursal;número de ticket o factura;código del producto;CANTIDAD;precio unitario;medio de pago;cliente',
  clientes: 'Código interno;nombre y apellido o razón social;CUIT;condición ante el IVA;teléfono;email;domicilio;barrio;zona;saldo actual;vendedor',
  cuenta: 'Código del cliente;fecha;tipo;número de comprobante;importe;saldo',
  proveedores: 'Código interno;razón social;CUIT;teléfono;email;descuento',
  porProveedor: 'Código interno;código del proveedor;último costo;fecha costo',
  lista: 'Nombre de Lista;código del producto;último precio',
};
const archivo = (...lineas: string[]) => lineas.join('\r\n') + '\r\n';

const ARTICULOS = archivo(ENC.articulos,
  '10;Trumpeter Sauvignon Blanc 750cc;Vinos Blancos Sauvignon Blanc;6;21;6510,23;10900;10900;10900;9114,32;10;DRINK SOLUTIONS',
  '8269;Delhi Ventilador 18" ;Varios;0;21;29500;53.100,5;53100;53100;38350;8269;DRINK SOLUTIONS',
  '357;Articulos Varios para Barra;Varios;1;21;;0;0;0;0;;',
);
const stockDe = (local: string, corte: string) => archivo(ENC.stock, `10;${local};35,855;${corte};12;6510,23`, `8269;${local};-2;${corte};0;29500`, `357;${local};0;${corte};0;0`);
const ventasDe = (local: string, ...dias: string[]) => archivo(ENC.ventas, ...dias.map((d) => `${d};${local};FAC - R1-1;10;2;10900;EFECTIVO;Clientes Local`));
const BARRAS = archivo(ENC.barras, '10;7790577040525;UNIDAD;1', '10;7790577040532;CAJA;6', '8269;;UNIDAD;1');

const LOCALES: LocalDeCarga[] = [
  { sucursalId: 'st', nombre: 'Suc Sant Thomas', sucursal: 'Saint Thomas', ventasHasta: '2026-12-10', mandaLaLista: true, ultimoCorte: '2026-12-11T19:35:40+00:00', cargadoEn: '2026-12-11T19:47:40+00:00' },
  { sucursalId: 'si', nombre: 'Suc Santa Ines', sucursal: 'Santa Inés', ventasHasta: '2026-12-10', mandaLaLista: false, ultimoCorte: null, cargadoEn: null },
];
const CORTE = '12/12/2026 18:40:00';
const bajada = () => [
  { nombre: 'stock (16).csv', texto: stockDe('Sant Thomas', CORTE) }, { nombre: 'articulos (16).csv', texto: ARTICULOS },
  { nombre: 'ventas (16).csv', texto: ventasDe('Sant Thomas', '9/12/2026', '11/12/2026', '12/12/2026') }, { nombre: 'codigobarras (16).csv', texto: BARRAS },
  { nombre: 'clientes (15).csv', texto: archivo(ENC.clientes, '4;Malibu lote 101;;CONSUMIDOR FINAL;42957723;;;;;0;Juan Pablo') },
];

describe('reconocer cada archivo por sus columnas, se llame como se llame', () => {
  it.each([
    ['stock', ENC.stock], ['articulos', ENC.articulos], ['barras', ENC.barras], ['ventas', ENC.ventas], ['clientes', ENC.clientes],
    ['cuenta_corriente', ENC.cuenta], ['proveedores', ENC.proveedores], ['productos_por_proveedor', ENC.porProveedor], ['lista_de_precios', ENC.lista],
    ['desconocido', 'nombre;apellido;edad'], ['desconocido', ''],
  ])('%s', (tipo, encabezado) => expect(reconocerArchivo(`${encabezado}\r\n1;2;3`)).toBe(tipo));
});

describe('leer los artículos y las barras', () => {
  it('toma el código, el nombre, el rubro, el IVA, el costo, la lista 1 y el PLU, con la coma decimal y el punto de miles', () => {
    const r = leerArticulos(ARTICULOS);
    if ('error' in r) throw new Error(r.error);
    expect(r).toMatchObject({ lineas: 3, malLeidas: 0 });
    expect(r.filas[0]).toEqual({ codigo: '10', nombre: 'Trumpeter Sauvignon Blanc 750cc', rubro: 'Vinos Blancos Sauvignon Blanc', iva: 21, costo: 6510.23, precio: 10900, plu: '10' });
    // las comillas del Crack son parte del nombre, no un campo entre comillas
    expect(r.filas[1]).toMatchObject({ nombre: 'Delhi Ventilador 18"', precio: 53100.5 });
    // vacío no es cero: un costo vacío es «no tiene»
    expect(r.filas[2]).toMatchObject({ costo: null, precio: 0, plu: '' });
  });
  it('busca las columnas por su encabezado, no por su lugar', () => {
    const r = leerArticulos(archivo('Lista Precio 1;PLU de balanza;RUBRO;Descripcion;costo actual;alícuota de IVA;Código interno', '2000;100;Energizantes;Speed;1225;21;100'));
    if ('error' in r) throw new Error(r.error);
    expect(r.filas).toEqual([{ codigo: '100', nombre: 'Speed', rubro: 'Energizantes', iva: 21, costo: 1225, precio: 2000, plu: '100' }]);
  });
  it('un renglón con un «;» de más está roto: se cuenta y no se usa', () => {
    const r = leerArticulos(archivo(ENC.articulos, '10;Vino; con punto y coma;Vinos;6;21;6510;10900;10900;10900;9114;10;X', '20;Otro;Varios;1;21;100;200;200;200;200;20;X'));
    if ('error' in r) throw new Error(r.error);
    expect(r).toMatchObject({ lineas: 1, malLeidas: 1 });
  });
  it('si no es el archivo de artículos, lo dice', () => expect(leerArticulos(stockDe('Sant Thomas', CORTE))).toHaveProperty('error'));
  it('las barras: código, barra y cuántas unidades representa; sin barra no cuenta', () => {
    const r = leerBarras(BARRAS);
    if ('error' in r) throw new Error(r.error);
    expect(r.filas).toEqual([{ codigo: '10', barra: '7790577040525', unidades: 1 }, { codigo: '10', barra: '7790577040532', unidades: 6 }]);
  });
  it('los números del local', () => {
    expect([numeroONada('6510,23'), numeroONada('1.250,5'), numeroONada('-3'), numeroONada(''), numeroONada('-'), numeroONada('abc'), numeroONada(undefined)]).toEqual([6510.23, 1250.5, -3, null, null, null, null]);
  });
});

describe('la codificación del archivo', () => {
  const texto = `${ENC.stock}\r\n10;Santa Inés;11;${CORTE};12;6510,23\r\n`;
  // Windows-1252: una letra con tilde es un solo byte (ó = 0xF3, é = 0xE9, í = 0xED, ú = 0xFA)
  const enWindows = Uint8Array.from([...texto].map((c) => c.charCodeAt(0)));
  it('lee igual un archivo en Windows-1252 (como sale del Crack) que uno ya pasado a UTF-8', () => {
    expect(textoDelArchivo(enWindows)).toBe(texto);
    expect(textoDelArchivo(new TextEncoder().encode(texto))).toBe(texto);
    expect(textoDelArchivo(new TextEncoder().encode(`﻿${texto}`))).toBe(texto);
    expect(reconocerArchivo(textoDelArchivo(enWindows))).toBe('stock');
  });
});

describe('todos los archivos juntos', () => {
  it('con la bajada completa de un local arma lo que viaja a la API', () => {
    const leida = leerCarga(bajada(), LOCALES);
    expect(leida.errores).toEqual([]);
    expect(leida.local?.sucursalId).toBe('st');
    expect(leida.archivos.map((a) => [a.tipo, a.estado])).toEqual([['stock', 'se_usa'], ['articulos', 'se_usa'], ['ventas', 'se_usa'], ['barras', 'se_usa'], ['clientes', 'no_hace_falta']]);
    expect(cuerpoDeCarga(leida, { '14064': 'mismo' })).toEqual({
      sucursalId: 'st', corte: '2026-12-12T18:40:00-03:00',
      stock: [{ codigo: '10', cantidad: 35.855 }, { codigo: '8269', cantidad: -2 }, { codigo: '357', cantidad: 0 }],
      articulos: expect.arrayContaining([expect.objectContaining({ codigo: '10', precio: 10900 })]),
      // del archivo de ventas viajan solo los días posteriores a lo ya cargado (hasta el 10/12)
      ventas: [{ fecha: '2026-12-11', codigo: '10', unidades: 2 }, { fecha: '2026-12-12', codigo: '10', unidades: 2 }],
      barras: [{ codigo: '10', barra: '7790577040525', unidades: 1 }, { codigo: '10', barra: '7790577040532', unidades: 6 }],
      decisiones: { '14064': 'mismo' },
    });
  });
  it('sin ventas ni barras se puede: van como «no subido»', () => {
    const leida = leerCarga(bajada().slice(0, 2), LOCALES);
    expect(leida.errores).toEqual([]);
    expect(cuerpoDeCarga(leida)).toMatchObject({ ventas: null, barras: null });
  });
  it('reconoce el otro local por lo que dice el archivo de stock', () => {
    const leida = leerCarga([{ nombre: 'a.csv', texto: stockDe('Santa Inés', CORTE) }, { nombre: 'b.csv', texto: ARTICULOS }], LOCALES);
    expect(leida.errores).toEqual([]);
    expect(leida.local?.sucursalId).toBe('si');
  });
  it('dos archivos de stock (los dos locales en la misma carpeta): dice cuál es cuál y no sigue', () => {
    const leida = leerCarga([...bajada(), { nombre: 'stock (15).csv', texto: stockDe('Santa Inés', '11/12/2026 16:44:07') }], LOCALES);
    expect(leida.errores).toEqual(['Elegiste 2 archivos de stock: «stock (16).csv», de Sant Thomas, del 12/12 a las 18:40 y «stock (15).csv», de Santa Inés, del 11/12 a las 16:44. Elegí los de una sola bajada, de un solo local.']);
    expect(cuerpoDeCarga(leida)).toBeNull();
  });
  it('falta un archivo obligatorio', () => {
    expect(leerCarga(bajada().slice(2), LOCALES).errores.join(' ')).toMatch(/Faltan los archivos de stock \(«stock.csv»\) y de artículos \(«articulos.csv»\)/);
    expect(leerCarga([bajada()[0]], LOCALES).errores.join(' ')).toMatch(/Falta el archivo de artículos/);
  });
  it('el archivo de ventas de otro local', () => {
    const elegidos = bajada();
    elegidos[2] = { nombre: 'ventas (15).csv', texto: ventasDe('Santa Inés', '11/12/2026') };
    expect(leerCarga(elegidos, LOCALES).errores).toEqual(['El archivo de ventas es de Santa Inés y el de stock es de Sant Thomas. Elegí los de un solo local.']);
  });
  it('un archivo de ventas viejo (termina días antes del corte del stock)', () => {
    const elegidos = bajada();
    elegidos[2] = { nombre: 'ventas (9).csv', texto: ventasDe('Sant Thomas', '26/11/2026') };
    expect(leerCarga(elegidos, LOCALES).errores).toEqual(['El archivo de ventas llega hasta el 26/11 y el de stock es del 12/12: no son de la misma bajada. Bajá de nuevo todos los archivos, juntos.']);
  });
  it('un fin de semana largo sin ventas no es un archivo viejo', () => {
    const elegidos = bajada();
    elegidos[2] = { nombre: 'ventas.csv', texto: ventasDe('Sant Thomas', '9/12/2026') };
    expect(leerCarga(elegidos, LOCALES).errores).toEqual([]);
  });
  it('un local que NÚCLEO no conoce, y un stock sin fecha de corte', () => {
    expect(leerCarga([{ nombre: 's.csv', texto: stockDe('Sucursal Pilar', CORTE) }, { nombre: 'a.csv', texto: ARTICULOS }], LOCALES).errores.join(' ')).toMatch(/«Sucursal Pilar», que no es ningún local de NÚCLEO/);
    expect(leerCarga([{ nombre: 's.csv', texto: stockDe('Sant Thomas', '') }, { nombre: 'a.csv', texto: ARTICULOS }], LOCALES).errores.join(' ')).toMatch(/no trae la fecha y la hora del corte/);
  });
  it('un archivo que no es del sistema del local se nombra y no se usa', () => {
    const leida = leerCarga([...bajada(), { nombre: 'presupuesto.csv', texto: 'cliente;total\r\nJuan;100' }], LOCALES);
    expect(leida.errores).toEqual([]);
    expect(leida.archivos.at(-1)).toEqual({ nombre: 'presupuesto.csv', tipo: 'desconocido', estado: 'no_se_reconoce' });
  });
});
