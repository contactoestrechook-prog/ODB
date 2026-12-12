// ACTUALIZAR STOCK Y PRECIOS (12/12/2026): lee, en el navegador, los archivos que exporta
// el sistema del local (el Crack) y arma lo que viaja a la API. El dueño elige todos los
// que bajó, juntos, con el nombre que tengan («stock (14).csv»): cada uno se reconoce por
// sus columnas, no por su nombre.
//
// Se usan cuatro: stock, artículos (los precios), ventas y códigos de barras. Los otros
// cinco de la bajada (clientes, cuenta corriente, proveedores…) se reconocen y se dice
// que no hacen falta.
//
// Lo que se controla acá, antes de mandar nada (a MetoGroup le pasó más de una vez tener
// en la misma carpeta los archivos de los dos locales, o un ventas viejo):
//  - un solo archivo de cada tipo;
//  - el de stock dice de qué local es, y tiene que ser un local de NÚCLEO;
//  - el de ventas tiene que ser de ese mismo local y llegar hasta el día del stock;
//  - ningún renglón a medio leer.
// Que el de artículos y el de barras sean de la misma bajada que el de stock lo controla
// la API (traen exactamente los mismos códigos): carga-del-local.ts de apps/api.

import { columnas, corteDelLocal, leerStock, leerVentas, llave, mismoLocal, type StockLeido, type VentasLeidas } from './puesta-al-dia';

export type TipoDeArchivo =
  | 'stock' | 'articulos' | 'ventas' | 'barras'
  | 'clientes' | 'cuenta_corriente' | 'proveedores' | 'productos_por_proveedor' | 'lista_de_precios'
  | 'desconocido';

/** Los cuatro que usa esta carga, en el orden en que se muestran. */
export const ARCHIVOS_QUE_SE_USAN: { tipo: TipoDeArchivo; nombre: string; archivo: string; paraQue: string; obligatorio: boolean }[] = [
  { tipo: 'stock', nombre: 'Stock', archivo: 'stock.csv', paraQue: 'Lo que hay de cada producto, con la fecha y la hora del corte.', obligatorio: true },
  { tipo: 'articulos', nombre: 'Artículos', archivo: 'articulos.csv', paraQue: 'Los productos con su precio de lista.', obligatorio: true },
  { tipo: 'ventas', nombre: 'Ventas', archivo: 'ventas.csv', paraQue: 'Los tickets. Trae el año entero: se cargan solo los días que faltan.', obligatorio: false },
  { tipo: 'barras', nombre: 'Códigos de barras', archivo: 'codigobarras.csv', paraQue: 'Las barras de los productos nuevos.', obligatorio: false },
];

export const NOMBRE_DE_ARCHIVO: Record<TipoDeArchivo, string> = {
  stock: 'Stock', articulos: 'Artículos', ventas: 'Ventas', barras: 'Códigos de barras',
  clientes: 'Clientes', cuenta_corriente: 'Cuenta corriente de clientes', proveedores: 'Proveedores',
  productos_por_proveedor: 'Productos por proveedor', lista_de_precios: 'Lista de precios',
  desconocido: 'No es un archivo del sistema del local',
};

/** Qué archivo es, por las columnas de su primer renglón. */
export function reconocerArchivo(texto: string): TipoDeArchivo {
  const cols = (texto.split(/\r?\n/, 1)[0] ?? '').split(';').map(llave);
  const tiene = (...buscadas: string[]) => buscadas.every((b) => cols.some((c) => c === b || c.startsWith(b)));
  if (tiene('cantidad a la fecha', 'fecha y hora del corte')) return 'stock';
  if (tiene('descripcion', 'lista precio 1')) return 'articulos';
  if (tiene('codigo de barras', 'cantidad que representa')) return 'barras';
  if (tiene('numero de ticket', 'codigo del producto', 'cantidad')) return 'ventas';
  if (tiene('codigo del cliente', 'importe', 'saldo')) return 'cuenta_corriente';
  if (tiene('condicion ante el iva', 'saldo actual')) return 'clientes';
  if (tiene('codigo del proveedor', 'ultimo costo')) return 'productos_por_proveedor';
  if (tiene('razon social', 'descuento')) return 'proveedores';
  if (tiene('nombre de lista', 'ultimo precio')) return 'lista_de_precios';
  return 'desconocido';
}

/** «6510,23» → 6510.23; vacío o «-» → null (no es lo mismo que cero: un precio vacío no es un precio). */
export function numeroONada(s: string | undefined): number | null {
  const t = String(s ?? '').trim();
  if (!t || t === '-') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export type ArticuloLeido = { codigo: string; nombre: string; rubro: string; iva: number | null; costo: number | null; precio: number | null; plu: string };
export type ArticulosLeidos = { filas: ArticuloLeido[]; lineas: number; malLeidas: number };

// Los renglones se cortan por «;» y nada más: el Crack no pone comillas alrededor de un
// campo, y las que trae son parte del nombre («Delhi Ventilador 18"»). Un renglón con otra
// cantidad de campos que el encabezado está roto (un «;» en un nombre): se cuenta y no se usa.
function renglones(texto: string): { encabezado: string; filas: string[][]; malLeidas: number } {
  const lineas = texto.split(/\r?\n/);
  const encabezado = lineas[0] ?? '';
  const campos = encabezado.split(';').length;
  const filas: string[][] = [];
  let malLeidas = 0;
  for (let i = 1; i < lineas.length; i++) {
    if (!lineas[i].trim()) continue;
    const c = lineas[i].split(';');
    if (c.length !== campos) { malLeidas++; continue; }
    filas.push(c);
  }
  return { encabezado, filas, malLeidas };
}

/** articulos.csv: Código interno; Descripcion; RUBRO; …; alícuota de IVA; costo actual; Lista Precio 1; …; PLU de balanza; … */
export function leerArticulos(texto: string): ArticulosLeidos | { error: string } {
  const { encabezado, filas, malLeidas } = renglones(texto);
  const col = columnas(encabezado, { codigo: ['codigo interno', 'codigo'], nombre: ['descripcion'], rubro: ['rubro'], iva: ['alicuota de iva', 'alicuota'], costo: ['costo actual', 'costo'], precio: ['lista precio 1'], plu: ['plu de balanza', 'plu'] });
  if (!col) return { error: 'No es el archivo de artículos: tiene que traer las columnas «Código interno», «Descripcion», «RUBRO», «alícuota de IVA», «costo actual», «Lista Precio 1» y «PLU de balanza».' };
  const leidas: ArticuloLeido[] = [];
  for (const c of filas) {
    const codigo = (c[col.codigo] ?? '').trim();
    if (!codigo) continue;
    leidas.push({
      codigo, nombre: (c[col.nombre] ?? '').trim(), rubro: (c[col.rubro] ?? '').trim(),
      iva: numeroONada(c[col.iva]), costo: numeroONada(c[col.costo]), precio: numeroONada(c[col.precio]), plu: (c[col.plu] ?? '').trim(),
    });
  }
  return { filas: leidas, lineas: filas.length, malLeidas };
}

export type BarraLeida = { codigo: string; barra: string; unidades: number };
export type BarrasLeidas = { filas: BarraLeida[]; lineas: number; malLeidas: number };

/** codigobarras.csv: Código interno del producto; código de barras (EAN); descripción del código; cantidad que representa */
export function leerBarras(texto: string): BarrasLeidas | { error: string } {
  const { encabezado, filas, malLeidas } = renglones(texto);
  const col = columnas(encabezado, { codigo: ['codigo interno'], barra: ['codigo de barras'], unidades: ['cantidad que representa', 'cantidad'] });
  if (!col) return { error: 'No es el archivo de códigos de barras: tiene que traer las columnas «Código interno del producto», «código de barras (EAN)» y «cantidad que representa».' };
  const leidas: BarraLeida[] = [];
  for (const c of filas) {
    const codigo = (c[col.codigo] ?? '').trim(), barra = (c[col.barra] ?? '').trim();
    if (!codigo || !barra) continue;
    leidas.push({ codigo, barra, unidades: numeroONada(c[col.unidades]) ?? 0 });
  }
  return { filas: leidas, lineas: filas.length, malLeidas };
}

// ============================================================
// Todos los archivos juntos
// ============================================================

export type LocalDeCarga = {
  sucursalId: string;
  /** como está en la base: «Suc Sant Thomas» */
  nombre: string;
  /** como se muestra: «Saint Thomas» */
  sucursal: string;
  ventasHasta: string | null;
  /** de este local salen el catálogo y la lista de precios */
  mandaLaLista: boolean;
  ultimoCorte: string | null;
  cargadoEn: string | null;
};

export type ArchivoElegido = { nombre: string; texto: string };

export type ArchivoVisto = {
  nombre: string;
  tipo: TipoDeArchivo;
  /** se_usa: entra en esta carga · no_hace_falta: es de la bajada pero acá no se usa · no_se_reconoce */
  estado: 'se_usa' | 'no_hace_falta' | 'no_se_reconoce';
};

export type CargaLeida = {
  archivos: ArchivoVisto[];
  /** con alguno de estos no se puede seguir */
  errores: string[];
  local: LocalDeCarga | null;
  stock: StockLeido | null;
  articulos: ArticulosLeidos | null;
  ventas: VentasLeidas | null;
  barras: BarrasLeidas | null;
};

const SE_USAN = new Set<TipoDeArchivo>(['stock', 'articulos', 'ventas', 'barras']);
const diaCorto = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}` : 'sin fecha');
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400_000);
/** De qué local es un archivo de stock o de ventas: lo dice la columna «sucursal» de su primer renglón. */
function localDelTexto(texto: string): string {
  const [encabezado = '', primero = ''] = texto.split(/\r?\n/, 2);
  const i = encabezado.split(';').findIndex((c) => llave(c) === 'sucursal');
  return i < 0 ? '' : (primero.split(';')[i] ?? '').trim();
}
/** Para decir cuál es cuál cuando eligieron dos del mismo tipo. */
function senasDe(tipo: TipoDeArchivo, texto: string): string {
  if (tipo !== 'stock' && tipo !== 'ventas') return '';
  const local = localDelTexto(texto);
  if (tipo === 'ventas') return local ? `, de ${local}` : '';
  const [encabezado = '', primero = ''] = texto.split(/\r?\n/, 2);
  const i = encabezado.split(';').findIndex((c) => llave(c).startsWith('fecha y hora del corte'));
  const corte = i < 0 ? null : corteDelLocal(primero.split(';')[i]);
  return `${local ? `, de ${local}` : ''}${corte ? `, del ${diaCorto(corte)} a las ${corte.slice(11, 16)}` : ''}`;
}

/**
 * Lee todos los archivos elegidos y dice si con eso se puede armar la carga.
 * `locales`: los de NÚCLEO, con hasta qué día tiene ventas cada uno (del archivo de
 * ventas, que trae un año, viajan solo los días que faltan).
 */
export function leerCarga(elegidos: ArchivoElegido[], locales: LocalDeCarga[]): CargaLeida {
  const errores: string[] = [];
  const vistos = elegidos.map((a) => ({ ...a, tipo: reconocerArchivo(a.texto) }));
  const archivos: ArchivoVisto[] = vistos.map(({ nombre, tipo }) => ({ nombre, tipo, estado: tipo === 'desconocido' ? 'no_se_reconoce' : SE_USAN.has(tipo) ? 'se_usa' : 'no_hace_falta' }));
  const salida: CargaLeida = { archivos, errores, local: null, stock: null, articulos: null, ventas: null, barras: null };

  // ---------- uno solo de cada tipo ----------
  const unoDe = (tipo: TipoDeArchivo) => {
    const de = vistos.filter((v) => v.tipo === tipo);
    if (de.length > 1) {
      errores.push(`Elegiste ${de.length} archivos de ${NOMBRE_DE_ARCHIVO[tipo].toLowerCase()}: ${de.map((d) => `«${d.nombre}»${senasDe(tipo, d.texto)}`).join(' y ')}. Elegí los de una sola bajada, de un solo local.`);
      return null;
    }
    return de[0] ?? null;
  };
  const aStock = unoDe('stock'), aArticulos = unoDe('articulos'), aVentas = unoDe('ventas'), aBarras = unoDe('barras');
  if (errores.length) return salida;
  const faltan = ARCHIVOS_QUE_SE_USAN.filter((a) => a.obligatorio && !vistos.some((v) => v.tipo === a.tipo));
  if (faltan.length) {
    errores.push(`${faltan.length === 1 ? 'Falta el archivo' : 'Faltan los archivos'} de ${faltan.map((f) => `${f.nombre.toLowerCase()} («${f.archivo}»)`).join(' y de ')}. Elegí todos los archivos que bajaste del sistema del local, juntos.`);
    return salida;
  }

  // ---------- stock: dice de qué local es ----------
  const stock = leerStock(aStock!.texto);
  if ('error' in stock) { errores.push(stock.error); return salida; }
  if (stock.otrasSucursales.length) { errores.push(`El archivo de stock trae productos de más de un local (${[stock.sucursal, ...stock.otrasSucursales].join(', ')}). Bajalo de nuevo del sistema del local.`); return salida; }
  const local = locales.find((l) => mismoLocal(stock.sucursal, l.nombre) || mismoLocal(stock.sucursal, l.sucursal)) ?? null;
  if (!local) { errores.push(`El archivo de stock dice que es de «${stock.sucursal || 'un local sin nombre'}», que no es ningún local de NÚCLEO.`); return salida; }
  if (!stock.corte) { errores.push('El archivo de stock no trae la fecha y la hora del corte: no se puede saber de cuándo es. Bajalo de nuevo.'); return salida; }
  salida.local = local;
  salida.stock = stock;

  // ---------- artículos ----------
  const articulos = leerArticulos(aArticulos!.texto);
  if ('error' in articulos) { errores.push(articulos.error); return salida; }
  if (articulos.malLeidas) errores.push(`${articulos.malLeidas} ${articulos.malLeidas === 1 ? 'renglón' : 'renglones'} del archivo de artículos no se ${articulos.malLeidas === 1 ? 'pudo' : 'pudieron'} leer. No se carga a medias: avisale a MetoGroup.`);
  salida.articulos = articulos;

  // ---------- ventas: del mismo local y de la misma bajada ----------
  if (aVentas) {
    const ventas = leerVentas(aVentas.texto, local.ventasHasta);
    if ('error' in ventas) errores.push(ventas.error);
    else if (!mismoLocal(ventas.sucursal, stock.sucursal)) errores.push(`El archivo de ventas es de ${ventas.sucursal || 'otro local'} y el de stock es de ${stock.sucursal}. Elegí los de un solo local.`);
    else if (ventas.otrasSucursales.length) errores.push(`El archivo de ventas trae tickets de más de un local (${[ventas.sucursal, ...ventas.otrasSucursales].join(', ')}). Bajalo de nuevo del sistema del local.`);
    else if (!ventas.hasta || diasEntre(ventas.hasta, stock.corte.slice(0, 10)) > 3) {
      errores.push(`El archivo de ventas llega hasta el ${diaCorto(ventas.hasta)} y el de stock es del ${diaCorto(stock.corte)}: no son de la misma bajada. Bajá de nuevo todos los archivos, juntos.`);
    } else salida.ventas = ventas;
  }

  // ---------- códigos de barras ----------
  if (aBarras) {
    const barras = leerBarras(aBarras.texto);
    if ('error' in barras) errores.push(barras.error);
    else if (barras.malLeidas) errores.push(`${barras.malLeidas} ${barras.malLeidas === 1 ? 'renglón' : 'renglones'} del archivo de códigos de barras no se ${barras.malLeidas === 1 ? 'pudo' : 'pudieron'} leer. No se carga a medias: avisale a MetoGroup.`);
    else salida.barras = barras;
  }
  return salida;
}

export type Decision = 'mismo' | 'otro';

/** Lo que viaja a la API (abastecimiento/carga/simular y /aplicar). null si todavía no se puede. */
export function cuerpoDeCarga(leida: CargaLeida, decisiones: Record<string, Decision> = {}) {
  if (leida.errores.length || !leida.local || !leida.stock || !leida.articulos) return null;
  return {
    sucursalId: leida.local.sucursalId,
    corte: leida.stock.corte,
    stock: leida.stock.filas,
    articulos: leida.articulos.filas,
    ventas: leida.ventas ? leida.ventas.ventas : null,
    barras: leida.barras ? leida.barras.filas : null,
    decisiones,
  };
}
