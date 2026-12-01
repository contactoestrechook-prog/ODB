// LO QUE SE RECIBIÓ, MIENTRAS SE CARGA LA FACTURA (1/12/2026). Leandro: «la mercaderia se suma
// al stock recien cuando administracion carga la factura». Al cargarla, administración ve qué
// contó quien recibió y, con un toque, entra al stock lo que llegó de verdad. La cuenta de la
// factura no cambia: lo que faltó ya se maneja como «llegó una parte» (queda la nota de crédito).
// Se prueba en apps/api/src/recepcion/recibido-en-factura.spec.ts.
import { conUnidad, type Unidad } from './recibir';
import { cantidadQueEntra, facturadoDe } from './tabla-factura';

export type RecepcionEsperando = {
  id: string; numero: number; comprobante: string; sucursalId: string; creadoEn: string; quien: string | null;
  /** llegó y no se reconoció: se avisa al cargar esta factura */
  sinResolver: { descripcion: string; codigo: string | null; cantidad: number; unidad?: Unidad }[];
  /** el mismo número o la misma foto que esta factura: se cruza sola al registrar */
  prueba: 'numero' | 'foto' | null;
  items: { sku: string | null; nombre: string; cantidad: number }[];
};

type Fila = any;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const MARGEN = 0.0005;

/** Un renglón que suma al stock. */
const entra = (f: Fila) => !!f?.sku && !f.esDescuento && !f.esDevolucion && !f.juntadoEn && !f.sugerido;

/** Cuánto se parecen los productos (0 a 1), para ofrecerla. No es prueba: lo dice una persona. */
export function parecido(filas: Fila[], r: RecepcionEsperando): number {
  const a = new Set(filas.filter(entra).map((f) => String(f.sku)));
  const b = new Set(r.items.filter((i) => i.sku && i.cantidad > 0).map((i) => String(i.sku)));
  if (!a.size || !b.size) return 0;
  const comunes = [...a].filter((s) => b.has(s)).length;
  return Math.min(comunes / a.size, comunes / b.size);
}

/** Las de esta factura (con prueba), y las que pueden ser (las confirma una persona). */
export function recepcionesPosibles(filas: Fila[], recepciones: RecepcionEsperando[], sucursalId: string) {
  const deAca = (recepciones ?? []).filter((r) => !sucursalId || r.sucursalId === sucursalId);
  return {
    probadas: deAca.filter((r) => r.prueba),
    posibles: deAca.filter((r) => !r.prueba).map((r) => ({ r, parecido: parecido(filas, r) })).filter((x) => x.parecido >= 0.5)
      .sort((x, y) => y.parecido - x.parecido).map((x) => x.r),
  };
}

export type DiferenciaFactura = {
  sku: string; nombre: string;
  /** lo que dice la factura, en la unidad del stock */
  factura: number;
  llego: number;
  /** lo que va a entrar al stock así como está la carga */
  entra: number;
  tipo: 'falta' | 'no_llego' | 'sobra' | 'no_figura';
  /** puede ser uno de los que llegaron y no se reconocieron: no se puede decir que falta */
  enDuda: boolean;
  /** el renglón de la factura (desde 1), si el producto está en uno solo */
  renglon: number | null;
  /** el cambio para que entre lo que llegó; null si ya entra eso o hay que verlo a mano */
  cambio: { renglon: number; campo: 'recibidas' | 'ingresa'; valor: number | false; motivo: string } | null;
};

/** Producto por producto: qué dice la factura y qué llegó (todas las entregas juntas). */
export function diferenciasConLoRecibido(filas: Fila[], recepciones: RecepcionEsperando[]): DiferenciaFactura[] {
  if (!recepciones.length) return [];
  // MIENTRAS HAYA ALGO SIN RECONOCER NO SE SABE QUÉ FALTA (1/12/2026, se vio al mirar la pantalla:
  // el Magistral había llegado sin reconocer, decía «No llegó» y un toque lo dejaba afuera)
  const sinReconocer = recepciones.reduce((n, r) => n + (r.sinResolver?.length ?? 0), 0);
  const llego = new Map<string, { nombre: string; cantidad: number }>();
  for (const r of recepciones) for (const i of r.items) {
    if (!i.sku) continue;
    llego.set(i.sku, { nombre: i.nombre, cantidad: (llego.get(i.sku)?.cantidad ?? 0) + num(i.cantidad) });
  }
  const enFactura = new Map<string, number[]>();
  filas.forEach((f, k) => { if (entra(f)) enFactura.set(String(f.sku), [...(enFactura.get(String(f.sku)) ?? []), k]); });

  const salida: DiferenciaFactura[] = [];
  for (const [sku, renglones] of enFactura) {
    const factura = Math.round(renglones.reduce((s, k) => s + num(filas[k].cantidad), 0) * 1000) / 1000;
    const cuanto = Math.round((llego.get(sku)?.cantidad ?? 0) * 1000) / 1000;
    if (Math.abs(factura - cuanto) <= MARGEN) continue;
    const nombre = String(filas[renglones[0]].nombre ?? llego.get(sku)?.nombre ?? filas[renglones[0]].descripcion ?? sku);
    const entraAsi = Math.round(renglones.reduce((s, k) => s + (filas[k].incluir === false ? 0 : num(cantidadQueEntra(filas[k]))), 0) * 1000) / 1000;
    const base = { sku, nombre, factura, llego: cuanto, entra: entraAsi, enDuda: sinReconocer > 0 && cuanto < factura, renglon: renglones.length === 1 ? renglones[0] + 1 : null };
    const motivo = `lo que se contó al recibir (${recepciones.map((r) => `recepción ${r.numero}`).join(', ')})`;
    if (cuanto > factura) { salida.push({ ...base, tipo: 'sobra', cambio: null }); continue; }
    // el mismo producto en varios renglones (uno pago y otro de regalo): no se sabe cuál faltó.
    // Y si ya entra lo que llegó, no hay nada que cambiar.
    const unico = renglones.length === 1 && !base.enDuda && Math.abs(entraAsi - cuanto) > MARGEN ? renglones[0] : null;
    if (cuanto <= MARGEN) {
      salida.push({ ...base, tipo: 'no_llego', cambio: unico == null ? null : { renglon: unico + 1, campo: 'ingresa', valor: false, motivo } });
      continue;
    }
    // «recibidas» va en las unidades del papel, que pueden no ser las del stock (un envase de 12)
    const delPapel = unico == null ? 0 : facturadoDe(filas[unico]);
    const valor = unico == null || !(factura > 0) || !(delPapel > 0) ? null : Math.round((cuanto * delPapel / factura) * 1000) / 1000;
    salida.push({ ...base, tipo: 'falta', cambio: unico == null || valor == null ? null : { renglon: unico + 1, campo: 'recibidas', valor, motivo } });
  }
  for (const [sku, x] of llego) {
    if (!enFactura.has(sku) && x.cantidad > MARGEN) salida.push({ sku, nombre: x.nombre, factura: 0, llego: x.cantidad, entra: 0, renglon: null, tipo: 'no_figura', enDuda: false, cambio: null });
  }
  const orden = { no_llego: 0, falta: 1, no_figura: 2, sobra: 3 };
  return salida.sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.nombre.localeCompare(b.nombre, 'es'));
}

/** El cambio que deja el renglón como lo cobra la factura (para volver atrás). */
export function volverALaFactura(d: DiferenciaFactura): { renglon: number; campo: 'recibidas' | 'ingresa'; valor: null | true; motivo: string } | null {
  if (d.renglon == null || Math.abs(d.entra - d.factura) <= MARGEN) return null;
  const motivo = 'se volvió a lo que dice la factura';
  return d.entra <= MARGEN ? { renglon: d.renglon, campo: 'ingresa', valor: true, motivo } : { renglon: d.renglon, campo: 'recibidas', valor: null, motivo };
}

const cant = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 });

/**
 * ANTES DE REGISTRAR: si va a entrar al stock algo distinto de lo que llegó, no se registra
 * hasta que una persona lo cambie o diga que está bien (el control que ya tenía la carga).
 */
export function avisosDeLoRecibido(diferencias: DiferenciaFactura[], recepciones: RecepcionEsperando[], primerRenglon: (sku: string) => number): { clave: string; renglon: number; tipo: 'cantidad'; texto: string }[] {
  // EL PRODUCTO NUEVO QUE LA PISTOLA NO LEE (Leandro, 1/12/2026: «avisa a admin cuando carga esa
  // factura»). Avisa siempre, aunque en la factura tampoco esté reconocido.
  const enDuda = diferencias.filter((d) => d.enDuda);
  const sueltos = recepciones.flatMap((r) => r.sinResolver ?? []);
  const duda = sueltos.length ? [{
    clave: 'recibido-sin-reconocer', renglon: enDuda[0] ? enDuda[0].renglon ?? primerRenglon(enDuda[0].sku) : 1, tipo: 'cantidad' as const,
    texto: `${sueltos.length === 1 ? 'Llegó un producto nuevo' : `Llegaron ${sueltos.length} productos nuevos`} que el sistema no reconoce: ${sueltos.map((s) => `${conUnidad(s.cantidad, s.unidad)} de «${s.descripcion}»`).join(', ')}. Decí qué ${sueltos.length === 1 ? 'es' : 'son'} en la conciliación.${
      enDuda.length ? ` ${enDuda.length === 1 ? 'Puede ser' : 'Pueden ser'} ${enDuda.map((d) => `«${d.nombre}»`).join(', ')}.` : ''}`,
  }] : [];
  return [...duda, ...diferencias
    .filter((d) => d.tipo !== 'no_figura' && !d.enDuda && Math.abs(d.entra - d.llego) > MARGEN)
    .map((d) => ({
      clave: `recibido-${d.sku}`, renglon: d.renglon ?? primerRenglon(d.sku), tipo: 'cantidad' as const,
      texto: d.tipo === 'no_llego'
        ? `«${d.nombre}» no llegó y van a entrar ${cant(d.entra)} al stock.`
        : `De «${d.nombre}» llegaron ${cant(d.llego)} y van a entrar ${cant(d.entra)} al stock.`,
    }))];
}
