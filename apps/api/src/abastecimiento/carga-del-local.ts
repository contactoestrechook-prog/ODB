// ACTUALIZAR STOCK Y PRECIOS CON LOS ARCHIVOS DEL LOCAL (Leandro, 12/12/2026: «un módulo
// para que puedan subir ellos archivos como los que subo por acá y se actualice stock y
// lista de precios, solo dueños lo pueden hacer, tiene que funcionar a la perfección»).
//
// Hasta hoy cada carga la hacía MetoGroup en una sesión, con los archivos que exporta el
// sistema del local (el Crack) y los scripts de scripts/sistema-viejo. Esto deja esa misma
// carga en manos de los dueños, desde «Actualizar stock y precios». Las reglas son LAS
// MISMAS que se aplicaron en las cargas del 10/11 al 11/12/2026 (simular-csv.py, secciones
// 1 a 5, y puesta-al-dia.ts), una por una:
//
//  STOCK Y VENTAS  → puesta-al-dia.ts, sin cambios: el local manda; Stock = lo que dice el
//                    local − lo reservado para pedidos abiertos; negativos a cero; ventas
//                    de los días completos que faltan.
//  PRECIOS         → EL LOCAL MANDA (Leandro, 4/12/2026: «todo tiene que ser los precios
//                    del crack») y SIN INTERPRETAR (7/12/2026: «tomalos como los verdaderos
//                    no interpretes nada»): la lista 1 pisa la Minorista aunque quede por
//                    debajo del costo o muy por encima. Lo único que no se copia es lo que
//                    no es un precio: menos de $ 100 (el Crack usa $ 0,01 de relleno).
//                    Los que quedan debajo del costo o a más de 10 veces se copian igual y
//                    se le MUESTRAN al dueño antes de aplicar, marcados.
//  PRODUCTOS NUEVOS→ el artículo que NÚCLEO no tiene se crea con su precio, su stock y sus
//                    barras. Antes se busca entre los productos que NÚCLEO creó sin código
//                    (de una factura): si es el mismo, se UNE en vez de duplicarse
//                    (vincular.ts). Lo dudoso no se decide solo: lo contesta el dueño.
//  BARRAS          → la de la unidad se agrega; la de la caja que estaba puesta como unidad
//                    se saca; la que en NÚCLEO ya es de otro producto no se mueve.
//  CÓDIGOS REPETIDOS EN EL LOCAL (12/11/2026) → el Crack tiene códigos con DOS artículos
//                    (10610: un vino y un limpiador). Stock, ventas y barras vienen solo con
//                    el código: no se sabe de cuál son. No se les toca nada. Si los dos
//                    renglones son el MISMO artículo cargado dos veces (Mogul 11347 en
//                    Santa Inés), el stock se suma y, si además tienen el mismo precio,
//                    sigue como un artículo normal.
//  QUIÉN MANDA LA LISTA → el catálogo y los precios son uno solo para los dos locales y
//                    salen de Sant Thomas (así se cargó siempre). Con los archivos de otro
//                    local se actualizan su stock y sus ventas, nada más.
//  CLIENTES, CUENTA CORRIENTE Y PROVEEDORES → no entran por acá.
//
// Acá no se escribe nada: sale el plan. Lo aplica, todo o nada, la función
// aplicar_carga_del_local de la base (db/migracion-carga-del-local.sql).

import { planDePuestaAlDia, type BasePuestaAlDia, type EntradaPuestaAlDia, type PlanPuestaAlDia } from './puesta-al-dia';
import { buscarVinculos } from './vincular';

/** Por debajo de esto no es un precio: el Crack rellena con $ 0 y $ 0,01. */
export const PRECIO_MINIMO = 100;
/** Dos archivos de la misma bajada traen exactamente los mismos códigos (medido en las 4 bajadas del 7 y el 11/12); entre bajadas distintas difieren en 29 o más. */
export const TOLERANCIA_DE_BAJADA = 5;

export type ArticuloDelLocal = {
  codigo: string; nombre: string; rubro: string;
  /** alícuota de IVA; null si viene vacía */
  iva: number | null;
  costo: number | null;
  /** Lista Precio 1; null si viene vacía */
  precio: number | null;
  plu: string;
};
/** unidades: cuántas representa esa barra; 0 o 1 es la unidad, más es la caja */
export type BarraDelLocal = { codigo: string; barra: string; unidades: number };
/** lo que contestó el dueño ante un posible duplicado: es ese producto de NÚCLEO, o es otro (se crea) */
export type Decision = 'mismo' | 'otro';

export type ProductoDeNucleo = {
  id: string; sku: string; nombre: string; codigo_legacy: string | null; activo: boolean;
  costo: number | null; categoria_id: string | null; plu: string | null;
};

export type BaseArticulos = {
  /** todos los productos, también los dados de baja y los que no tienen código del local */
  productos: ProductoDeNucleo[];
  /** el precio que rige hoy en la lista base (Minorista), por producto */
  precios: Map<string, number>;
  /** los productos cuyo precio de hoy lo puso una persona en NÚCLEO (las cargas graban sin usuario) */
  preciosAMano: Set<string>;
  /** barra → id del producto que la tiene */
  barras: Map<string, string>;
};

export type CodigoRepetido = {
  codigo: string; nombres: string[];
  /** los renglones son el mismo artículo cargado dos veces */
  mismoArticulo: boolean;
  /** …y además con el mismo precio: sigue como un artículo normal */
  mismoPrecio: boolean;
};

export type Unido = { codigo: string; nombreLocal: string; producto_id: string; sku: string; nombreNucleo: string; motivo: 'barra' | 'nombre' | 'sku' | 'decidido'; puntaje: number };
export type Duda = { codigo: string; nombreLocal: string; precio: number; producto_id: string; sku: string; nombreNucleo: string; puntaje: number;
  /** ese producto de NÚCLEO ya quedó unido con otro artículo: solo puede ser «otro» */
  ocupado: boolean };
export type Alta = {
  codigo: string; sku: string; nombre: string; rubro: string; categoria_id: string | null; es_alcohol: boolean;
  precio: number; costo: number; alicuota_iva: number; plu: string | null; stock: number; barras: string[];
};
export type CambioDePrecio = {
  producto_id: string; sku: string; nombre: string; antes: number | null; precio: number; costo: number;
  /** se copia igual, pero se le muestra al dueño antes de aplicar */
  ojo: 'debajo_del_costo' | 'mas_de_10_veces_el_costo' | null;
  /** el precio de NÚCLEO lo había puesto una persona después de la última carga: vuelve al del local (Leandro, 4/12/2026: «lo que se remarque a mano se pisa») */
  aMano: boolean;
};

export type FueraDeLaCarga = {
  preciosDeRelleno: { codigo: string; nombre: string; precioLocal: number; precioNucleo: number | null }[];
  nuevosSinPrecio: { codigo: string; nombre: string; precioLocal: number | null }[];
  nuevosSinLugar: { codigo: string; nombre: string; sku: string }[];
  repetidosConDosPrecios: { codigo: string; nombre: string }[];
  deBajaConStock: { codigo: string; nombre: string; stock: number }[];
  barrasDeOtroProducto: { barra: string; codigo: string; nombre: string; nombreDelOtro: string }[];
  barrasEnDosArticulos: { barra: string; codigo: string; nombre: string }[];
  barrasUnidadYCaja: { barra: string; codigo: string; nombre: string; unidades: number }[];
};

export type PlanArticulos = {
  unidos: Unido[];
  /** sin contestar: no se puede aplicar hasta que el dueño diga qué son */
  dudas: Duda[];
  altas: Alta[];
  costos: { producto_id: string; costo: number }[];
  precios: CambioDePrecio[];
  barrasNuevas: { barra: string; producto_id: string }[];
  barrasDeCaja: { barra: string; producto_id: string; unidades: number }[];
  fuera: FueraDeLaCarga;
  /** código del local → producto de NÚCLEO, con los unidos adentro: con esto se arman el stock y las ventas */
  productoDe: Map<string, ProductoDeNucleo>;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const llave = (t: unknown) => String(t ?? '').normalize('NFD').replace(/[^\x00-\x7F]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const soloDigitos = (t: unknown) => String(t ?? '').replace(/\D/g, '');
const esLaUnidad = (unidades: number) => unidades === 0 || unidades === 1;
// el rubro del local dice si es alcohol (la misma lista del script)
const ALCOHOL = /vino|whisk|cerveza|vodka|gin|ron |licor|fernet|aperitiv|espumant|champ|sidra|tequila|grappa|cognac|brandy|vermut|malbec|cabernet|blend|blanco|tinto|rosado|syrah|merlot|chardonnay|sauvignon|torrontes|pinot|bonarda|vinos/;
const ALICUOTAS = [0, 10.5, 21, 27];

/** El catálogo y la lista de precios salen del sistema de este local (así se cargó siempre: los dos locales comparten catálogo y precio). */
export const esElLocalDeLaLista = (nombre: unknown) => /^(suc )?sai?nt thomas$/.test(llave(nombre));

/** Los códigos que el sistema del local tiene en más de un artículo. */
export function repetidosDelLocal(articulos: ArticuloDelLocal[]): CodigoRepetido[] {
  const porCodigo = new Map<string, ArticuloDelLocal[]>();
  for (const a of articulos) {
    const codigo = String(a.codigo ?? '').trim();
    if (codigo) porCodigo.set(codigo, [...(porCodigo.get(codigo) ?? []), a]);
  }
  return [...porCodigo].filter(([, l]) => l.length > 1).map(([codigo, l]) => {
    const mismoArticulo = new Set(l.map((a) => llave(a.nombre))).size === 1;
    return { codigo, nombres: l.map((a) => String(a.nombre ?? '').trim()), mismoArticulo, mismoPrecio: mismoArticulo && new Set(l.map((a) => a.precio)).size === 1 };
  });
}

/** El stock del archivo por código: un código que viene dos veces se suma. */
function stockPorCodigo(filas: { codigo: string; cantidad: number }[]) {
  const s = new Map<string, number>();
  for (const f of filas) {
    const codigo = String(f.codigo ?? '').trim();
    if (codigo) s.set(codigo, (s.get(codigo) ?? 0) + num(f.cantidad));
  }
  return s;
}

export function planDeArticulos(
  entrada: { articulos: ArticuloDelLocal[]; barras: BarraDelLocal[] | null; stock: { codigo: string; cantidad: number }[]; decisiones: Record<string, Decision> },
  base: BaseArticulos,
): PlanArticulos {
  const fuera: FueraDeLaCarga = {
    preciosDeRelleno: [], nuevosSinPrecio: [], nuevosSinLugar: [], repetidosConDosPrecios: [], deBajaConStock: [],
    barrasDeOtroProducto: [], barrasEnDosArticulos: [], barrasUnidadYCaja: [],
  };
  const porCodigo = new Map<string, ProductoDeNucleo>();
  const porSku = new Map<string, ProductoDeNucleo>();
  const porId = new Map<string, ProductoDeNucleo>();
  for (const p of base.productos) {
    porId.set(p.id, p);
    porSku.set(p.sku, p);
    const c = String(p.codigo_legacy ?? '').trim();
    if (c) porCodigo.set(c, p);
  }
  const stockDelLocal = stockPorCodigo(entrada.stock);

  // ---------- los códigos repetidos del local ----------
  const repetidos = new Map(repetidosDelLocal(entrada.articulos).map((r) => [r.codigo, r]));
  // un artículo por código: los repetidos que son el mismo artículo con el mismo precio cuentan una vez
  const articulos: ArticuloDelLocal[] = [];
  const yaVisto = new Set<string>();
  const productoDe = new Map<string, ProductoDeNucleo>();
  for (const a of entrada.articulos) {
    const codigo = String(a.codigo ?? '').trim();
    if (!codigo || yaVisto.has(codigo)) continue;
    yaVisto.add(codigo);
    const rep = repetidos.get(codigo);
    if (!rep) { articulos.push({ ...a, codigo }); continue; }
    if (!rep.mismoArticulo) continue; // dos artículos distintos: no se toca nada
    if (rep.mismoPrecio) { articulos.push({ ...a, codigo }); continue; }
    // el mismo artículo con dos precios: el stock se suma, el precio no se toca
    const p = porCodigo.get(codigo);
    if (p) productoDe.set(codigo, p);
    fuera.repetidosConDosPrecios.push({ codigo, nombre: rep.nombres[0] });
  }

  // ---------- 1. qué ya está en NÚCLEO y qué es nuevo ----------
  // rubro del local → categoría de NÚCLEO: la que más usan los productos de ese rubro que ya existen
  const categoriasDelRubro = new Map<string, Map<string, number>>();
  for (const a of articulos) {
    const p = porCodigo.get(a.codigo);
    if (!p?.categoria_id) continue;
    const cuenta = categoriasDelRubro.get(llave(a.rubro)) ?? new Map<string, number>();
    cuenta.set(p.categoria_id, (cuenta.get(p.categoria_id) ?? 0) + 1);
    categoriasDelRubro.set(llave(a.rubro), cuenta);
  }
  const categoriaDe = (rubro: string) => {
    let mejor: string | null = null, veces = 0;
    for (const [cat, n] of categoriasDelRubro.get(llave(rubro)) ?? []) if (n > veces) { mejor = cat; veces = n; }
    return mejor;
  };

  const unidos: Unido[] = [];
  const articuloDe = new Map<string, ArticuloDelLocal>();
  const candidatas: ArticuloDelLocal[] = [];
  const tomados = new Set<string>(); // productos sin código que ya quedaron unidos con un artículo
  for (const a of articulos) {
    articuloDe.set(a.codigo, a);
    const p = porCodigo.get(a.codigo);
    if (p) { productoDe.set(a.codigo, p); continue; }
    // el SKU que le tocaría («L» + código) ya existe: si no tiene código es ese mismo producto; si tiene otro, no hay lugar
    const conEseSku = porSku.get(`L${a.codigo}`);
    if (conEseSku) {
      if (conEseSku.codigo_legacy) { fuera.nuevosSinLugar.push({ codigo: a.codigo, nombre: a.nombre, sku: conEseSku.sku }); continue; }
      productoDe.set(a.codigo, conEseSku); tomados.add(conEseSku.id);
      unidos.push({ codigo: a.codigo, nombreLocal: a.nombre, producto_id: conEseSku.id, sku: conEseSku.sku, nombreNucleo: conEseSku.nombre, motivo: 'sku', puntaje: 1 });
      continue;
    }
    if (!a.nombre.trim() || a.precio == null || a.precio < PRECIO_MINIMO) { fuera.nuevosSinPrecio.push({ codigo: a.codigo, nombre: a.nombre, precioLocal: a.precio }); continue; }
    candidatas.push(a);
  }

  // ---------- 2. unir en vez de duplicar ----------
  const barrasDeLaUnidad = new Map<string, Set<string>>();
  for (const b of entrada.barras ?? []) {
    if (!esLaUnidad(num(b.unidades))) continue;
    const codigo = String(b.codigo ?? '').trim();
    barrasDeLaUnidad.set(codigo, (barrasDeLaUnidad.get(codigo) ?? new Set<string>()).add(soloDigitos(b.barra)));
  }
  const sinCodigo = base.productos.filter((p) => !p.codigo_legacy && p.activo && !tomados.has(p.id));
  const { vincular, dudosos } = buscarVinculos(candidatas, sinCodigo, barrasDeLaUnidad, base.barras);
  for (const [codigo, v] of vincular) {
    const a = articuloDe.get(codigo)!;
    productoDe.set(codigo, v.producto); tomados.add(v.producto.id);
    unidos.push({ codigo, nombreLocal: a.nombre, producto_id: v.producto.id, sku: v.producto.sku, nombreNucleo: v.producto.nombre, motivo: v.motivo, puntaje: v.puntaje });
  }
  // Lo dudoso lo contesta el dueño. Salvo que el producto al que se parecía ya haya quedado
  // unido, seguro, con su artículo de verdad: entonces este es otro y se crea (el 3/12 la
  // Peroni 0,0% se parecía a la Moretti, que ya tenía su artículo).
  const unidosSeguro = new Set(tomados);
  const dudas: Duda[] = [];
  const enDuda = new Set<string>();
  for (const d of dudosos) {
    const a = articuloDe.get(d.codigo)!;
    const decision = entrada.decisiones?.[d.codigo];
    if (decision === 'otro' || unidosSeguro.has(d.producto.id)) continue; // es otro producto: se crea
    const ocupado = tomados.has(d.producto.id); // otro artículo en duda ya se quedó con ese producto
    if (decision === 'mismo' && !ocupado) {
      productoDe.set(d.codigo, d.producto); tomados.add(d.producto.id);
      unidos.push({ codigo: d.codigo, nombreLocal: a.nombre, producto_id: d.producto.id, sku: d.producto.sku, nombreNucleo: d.producto.nombre, motivo: 'decidido', puntaje: d.puntaje });
      continue;
    }
    enDuda.add(d.codigo);
    dudas.push({ codigo: d.codigo, nombreLocal: a.nombre, precio: a.precio ?? 0, producto_id: d.producto.id, sku: d.producto.sku, nombreNucleo: d.producto.nombre, puntaje: d.puntaje, ocupado });
  }

  // ---------- 3. los productos nuevos ----------
  const altas: Alta[] = [];
  const altaDe = new Map<string, Alta>();
  for (const a of candidatas) {
    if (productoDe.has(a.codigo) || enDuda.has(a.codigo)) continue;
    const alta: Alta = {
      codigo: a.codigo, sku: `L${a.codigo}`, nombre: a.nombre.trim(), rubro: a.rubro, categoria_id: categoriaDe(a.rubro),
      es_alcohol: ALCOHOL.test(`${llave(a.rubro)} `), precio: a.precio as number, costo: a.costo ?? 0,
      alicuota_iva: a.iva != null && ALICUOTAS.includes(a.iva) ? a.iva : 21, plu: a.plu.trim() || null,
      stock: r3(Math.max(0, stockDelLocal.get(a.codigo) ?? 0)), barras: [],
    };
    altas.push(alta); altaDe.set(a.codigo, alta);
  }

  // ---------- 4. el costo que faltaba y los precios ----------
  // Lo que NÚCLEO ya tiene de costo no se pisa (sale de sus facturas): solo se completa lo vacío.
  const costos: PlanArticulos['costos'] = [];
  const precios: CambioDePrecio[] = [];
  for (const a of articulos) {
    const p = productoDe.get(a.codigo);
    if (!p) continue;
    if (!p.activo && (stockDelLocal.get(a.codigo) ?? 0) > 0) fuera.deBajaConStock.push({ codigo: a.codigo, nombre: p.nombre, stock: r3(stockDelLocal.get(a.codigo) ?? 0) });
    const costo = num(p.costo);
    if (!costo && (a.costo ?? 0) > 0) costos.push({ producto_id: p.id, costo: a.costo as number });
    if (a.precio == null) continue;
    const antes = base.precios.get(p.id) ?? null;
    if (antes != null && Math.abs(antes - a.precio) < 0.01) continue;
    if (a.precio < PRECIO_MINIMO) { fuera.preciosDeRelleno.push({ codigo: a.codigo, nombre: p.nombre, precioLocal: a.precio, precioNucleo: antes }); continue; }
    precios.push({
      producto_id: p.id, sku: p.sku, nombre: p.nombre, antes, precio: a.precio, costo,
      ojo: costo > 1 && a.precio < costo ? 'debajo_del_costo' : costo > 1 && a.precio > costo * 10 ? 'mas_de_10_veces_el_costo' : null,
      aMano: antes != null && base.preciosAMano.has(p.id),
    });
  }

  // ---------- 5. códigos de barras ----------
  const barrasNuevas: PlanArticulos['barrasNuevas'] = [];
  const barrasDeCaja: PlanArticulos['barrasDeCaja'] = [];
  if (entrada.barras) {
    // la misma barra como unidad y como caja del mismo artículo (Levite 1367): esa no se saca
    const comoUnidad = new Set<string>();
    // la misma barra de unidad en dos artículos del local: no se sabe de cuál es
    const articulosDeLaBarra = new Map<string, Set<string>>();
    for (const b of entrada.barras) {
      if (!esLaUnidad(num(b.unidades))) continue;
      const codigo = String(b.codigo ?? '').trim(), barra = soloDigitos(b.barra);
      comoUnidad.add(`${codigo}|${barra}`);
      articulosDeLaBarra.set(barra, (articulosDeLaBarra.get(barra) ?? new Set<string>()).add(codigo));
    }
    const puestas = new Set<string>();
    const avisadas = new Set<string>();
    const unaVez = (clave: string) => (avisadas.has(clave) ? false : (avisadas.add(clave), true));
    for (const b of entrada.barras) {
      const codigo = String(b.codigo ?? '').trim(), barra = soloDigitos(b.barra), unidades = num(b.unidades);
      if (barra.length < 6 || barra.length > 14) continue;
      const p = productoDe.get(codigo);
      const alta = altaDe.get(codigo);
      if (!p && !alta) continue;
      const nombre = p?.nombre ?? alta!.nombre;
      const dueno = base.barras.get(barra);
      if (esLaUnidad(unidades)) {
        if (dueno && dueno === p?.id) continue; // ya está
        if (dueno) { if (unaVez(`otro|${barra}|${codigo}`)) fuera.barrasDeOtroProducto.push({ barra, codigo, nombre, nombreDelOtro: porId.get(dueno)?.nombre ?? '' }); continue; }
        if ((articulosDeLaBarra.get(barra)?.size ?? 0) > 1) { if (unaVez(`dos|${barra}|${codigo}`)) fuera.barrasEnDosArticulos.push({ barra, codigo, nombre }); continue; }
        if (puestas.has(barra)) continue;
        puestas.add(barra);
        if (p) barrasNuevas.push({ barra, producto_id: p.id }); else alta!.barras.push(barra);
      } else if (p && dueno === p.id && comoUnidad.has(`${codigo}|${barra}`)) {
        if (unaVez(`uyc|${barra}|${codigo}`)) fuera.barrasUnidadYCaja.push({ barra, codigo, nombre, unidades });
      } else if (p && dueno === p.id) {
        // la barra de la caja estaba puesta en la unidad: escanear la caja no puede sumar 1
        if (unaVez(`caja|${barra}|${codigo}`)) barrasDeCaja.push({ barra, producto_id: p.id, unidades });
      }
    }
  }

  return { unidos, dudas, altas, costos, precios, barrasNuevas, barrasDeCaja, fuera, productoDe };
}

// ============================================================
// La carga entera: los artículos (si este local manda la lista) + el stock y las ventas
// ============================================================

export type EntradaCarga = {
  sucursalId: string;
  /** fecha y hora del corte del archivo de stock, con zona: 2026-12-11T16:35:40-03:00 */
  corte: string;
  stock: { codigo: string; cantidad: number }[];
  /** null: no subieron el archivo de ventas */
  ventas: { fecha: string; codigo: string; unidades: number }[] | null;
  articulos: ArticuloDelLocal[];
  /** null: no subieron el archivo de códigos de barras */
  barras: BarraDelLocal[] | null;
  decisiones: Record<string, Decision>;
};

export type BaseCarga = {
  puesta: BasePuestaAlDia;
  /** null: este local no manda la lista de precios ni el catálogo */
  articulos: BaseArticulos | null;
};

export type PlanDeCarga = {
  puesta: PlanPuestaAlDia;
  /** null: este local no manda la lista */
  articulos: PlanArticulos | null;
  repetidos: CodigoRepetido[];
  /** el stock y las ventas sin los códigos que no se tocan: es lo que se compara con NÚCLEO después de aplicar */
  entradaPuesta: EntradaPuestaAlDia;
  /** los productos por código con los que se armó el stock (con los unidos adentro) */
  productos: BasePuestaAlDia['productos'];
  /** artículos del sistema de este local que NÚCLEO no tiene (solo si este local no manda la lista) */
  soloEnEsteLocal: { codigo: string; nombre: string; stock: number }[];
  frenos: string[];
  avisos: string[];
};

export function planDeCarga(entrada: EntradaCarga, base: BaseCarga, ahora = new Date()): PlanDeCarga {
  const frenos: string[] = [];
  const avisos: string[] = [];
  const repetidos = repetidosDelLocal(entrada.articulos);
  const noSeTocan = new Set(repetidos.filter((r) => !r.mismoArticulo).map((r) => r.codigo));

  // ---------- ¿son archivos de la misma bajada? ----------
  // El de artículos y el de barras no dicen de qué local ni de qué día son. Pero dos
  // archivos de la misma bajada traen exactamente los mismos códigos: si no, se mezclaron
  // (a MetoGroup le pasó el 3/12 y el 11/12 con los de los dos locales en la misma carpeta).
  const codigosDeArticulos = new Set(entrada.articulos.map((a) => String(a.codigo ?? '').trim()).filter(Boolean));
  const codigosDeStock = new Set(entrada.stock.map((s) => String(s.codigo ?? '').trim()).filter(Boolean));
  if (!entrada.articulos.length) frenos.push('El archivo de artículos no trae productos.');
  else if (entrada.stock.length) {
    const soloEnArticulos = [...codigosDeArticulos].filter((c) => !codigosDeStock.has(c)).length;
    const soloEnStock = [...codigosDeStock].filter((c) => !codigosDeArticulos.has(c)).length;
    if (soloEnArticulos + soloEnStock > TOLERANCIA_DE_BAJADA) {
      frenos.push(`El archivo de artículos y el de stock no son de la misma bajada: ${[
        soloEnArticulos ? `el de artículos trae ${soloEnArticulos} que no están en el de stock` : '',
        soloEnStock ? `el de stock trae ${soloEnStock} que no están en el de artículos` : '',
      ].filter(Boolean).join(' y ')}. Bajá de nuevo todos los archivos del mismo local, juntos, y subilos otra vez.`);
    }
  }
  if (entrada.barras) {
    const sinArticulo = new Set(entrada.barras.map((b) => String(b.codigo ?? '').trim()).filter((c) => c && !codigosDeArticulos.has(c))).size;
    if (sinArticulo > TOLERANCIA_DE_BAJADA) {
      frenos.push(`El archivo de códigos de barras no es de la misma bajada que el de artículos: trae barras de ${sinArticulo} artículos que el otro no tiene. Bajá de nuevo todos los archivos del mismo local, juntos, y subilos otra vez.`);
    }
  }

  // ---------- los artículos (solo el local que manda la lista) ----------
  const articulos = base.articulos
    ? planDeArticulos({ articulos: entrada.articulos, barras: entrada.barras, stock: entrada.stock, decisiones: entrada.decisiones ?? {} }, base.articulos)
    : null;

  // ---------- el stock y las ventas ----------
  const productos: BasePuestaAlDia['productos'] = articulos
    ? [...articulos.productoDe].map(([codigo, p]) => ({ id: p.id, sku: p.sku, nombre: p.nombre, codigo_legacy: codigo, activo: p.activo }))
    : base.puesta.productos;
  const entradaPuesta: EntradaPuestaAlDia = {
    sucursalId: entrada.sucursalId, corte: entrada.corte,
    stock: entrada.stock.filter((s) => !noSeTocan.has(String(s.codigo ?? '').trim())),
    ventas: (entrada.ventas ?? []).filter((v) => !noSeTocan.has(String(v.codigo ?? '').trim())),
  };
  const puesta = planDePuestaAlDia(entradaPuesta, { ...base.puesta, productos }, ahora, { sinAvisosDeCodigos: true });
  frenos.push(...puesta.frenos);
  avisos.push(...puesta.avisos);
  if (!entrada.ventas) avisos.push('No subiste el archivo de ventas: esta vez las ventas no se actualizan. Entran completas la próxima vez que lo subas.');
  if (articulos && !entrada.barras) avisos.push('No subiste el archivo de códigos de barras: los productos nuevos quedan sin barra hasta la próxima vez que lo subas.');

  // ---------- lo que tiene el sistema de este local y NÚCLEO no (el local que no manda la lista) ----------
  const soloEnEsteLocal: PlanDeCarga['soloEnEsteLocal'] = [];
  if (!articulos) {
    const conProducto = new Set(productos.map((p) => String(p.codigo_legacy ?? '').trim()).filter(Boolean));
    const stockDelLocal = stockPorCodigo(entrada.stock);
    const vistos = new Set<string>();
    for (const a of entrada.articulos) {
      const codigo = String(a.codigo ?? '').trim();
      if (!codigo || vistos.has(codigo) || noSeTocan.has(codigo) || conProducto.has(codigo)) continue;
      vistos.add(codigo);
      soloEnEsteLocal.push({ codigo, nombre: a.nombre, stock: r3(stockDelLocal.get(codigo) ?? 0) });
    }
    soloEnEsteLocal.sort((x, y) => y.stock - x.stock);
  }

  return { puesta, articulos, repetidos, entradaPuesta, productos, soloEnEsteLocal, frenos, avisos };
}

/** Lo que recibe aplicar_carga_del_local (db/migracion-carga-del-local.sql). */
export function cuerpoParaLaBase(plan: PlanDeCarga) {
  const a = plan.articulos;
  return {
    puesta: {
      sucursal_id: plan.puesta.sucursalId, referencia: plan.puesta.referencia, corte: plan.puesta.corte,
      stock: plan.puesta.stock.map(({ producto_id, objetivo, antes }) => ({ producto_id, objetivo, antes })),
      ventas: plan.puesta.ventas,
    },
    articulos: a && {
      unir: a.unidos.map(({ codigo, producto_id }) => ({ codigo, producto_id })),
      altas: a.altas.map(({ codigo, nombre, categoria_id, es_alcohol, precio, costo, alicuota_iva, plu, stock, barras }) => ({ codigo, nombre, categoria_id, es_alcohol, precio, costo, alicuota_iva, plu, stock, barras })),
      costos: a.costos,
      precios: a.precios.map(({ producto_id, precio }) => ({ producto_id, precio })),
      barras_nuevas: a.barrasNuevas,
      barras_de_caja: a.barrasDeCaja.map(({ barra, producto_id }) => ({ barra, producto_id })),
    },
  };
}

/** ¿Hay algo para aplicar? */
export function hayCambios(plan: PlanDeCarga): boolean {
  const a = plan.articulos;
  return plan.puesta.stock.length > 0 || plan.puesta.ventas.length > 0
    || (!!a && (a.unidos.length > 0 || a.altas.length > 0 || a.costos.length > 0 || a.precios.length > 0 || a.barrasNuevas.length > 0 || a.barrasDeCaja.length > 0));
}
