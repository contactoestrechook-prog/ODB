// ============================================================
// FIAMBRERÍA ENTREGA LO QUE ARMÓ, Y NUNCA COBRA (Leandro, 5/12/2026, con la foto de Listos:
// «Esta pantalla que la vea fiambrería y que sean ellas las que toquen entregado, no el dueño
// del negocio». Y: «Nunca cobran ellas, pero sí la picada la tienen ellas y entregan»).
//
// Hasta ese día la picada que armaba fiambrería quedaba en Listos del panel y la entregaba el
// dueño con «Entregado», que en el mismo toque cobra (¿cómo pagó?) y registra la venta.
// Desde ahora:
//   · fiambrería ve en Salón › «Para entregar» los retiros que armó ella (o que le asignaron);
//   · su «Entregado» anota que el cliente se lo llevó (retirado_en / retirado_por) y NO cobra;
//   · si falta cobrar, a la caja le queda «Ya se lo llevó · falta cobrar» y el botón «Cobrar»;
//   · si ya estaba pago (Mercado Pago, PedidosYa) el pedido se cierra con ese toque, sin plata;
//   · si la caja cobró antes (pagó primero), a fiambrería le sigue apareciendo «Ya pagó en la
//     caja: entregáselo» hasta que lo da.
// Los envíos a domicilio no: los lleva el repartidor. Lógica pura: fiambreria-entrega.spec.ts.
// ============================================================

import { fichaParaQuienArma, type FichaParaQuienArma } from '../pedidos/ficha-armado';
import { nombreOnada } from '../comun/nombre-persona';
import { renglonesParaCobrar, textoDelCobro, totalContado } from '../pedidos/cobro-contado';

/** Lo que la caja ya cobró se le sigue mostrando a fiambrería este rato (pagó antes de retirar). */
export const COBRADO_PARA_ENTREGAR_MS = 12 * 3600_000;

export type PedidoParaEntregar = {
  id: string;
  estado: string;
  canal?: string | null;
  origen?: string | null;
  qr_retiro?: string | null;
  total?: number | string | null;
  forma_pago?: string | null;
  pagado_en?: string | null;
  entregado_en?: string | null;
  retirado_en?: string | null;
  asignado_a?: string | null;
  fiambreria_por?: string | null;
  items?: { producto_id?: string | null; cantidad?: number | string; precio_unitario?: number | string | null; producto?: { nombre?: string | null; sku?: string | null; categoria?: { nombre?: string | null } | null } | null }[] | null;
  cliente?: { nombre?: string | null; telefono?: string | null; mayorista?: boolean | null } | null;
  [otro: string]: unknown;
};

const esPedidosYa = (p: PedidoParaEntregar) => p.origen === 'pedidosya' || String(p.qr_retiro ?? '').startsWith('PY-');

/** Ya está pago por otro lado: entregarlo lo cierra sin tocar plata. */
export const yaPagado = (p: PedidoParaEntregar) => !!p.pagado_en || esPedidosYa(p);

/**
 * ¿Le toca entregarlo a fiambrería? Un retiro (no un envío), con algo de fiambrería, que armó
 * fiambrería (tocó «Lo preparo» o se lo asignaron a alguien de fiambrería), que el cliente todavía
 * no se llevó: listo, o ya cobrado por la caja hace menos de 12 horas.
 */
/** Un retiro con algo de fiambrería que armó fiambrería («Lo preparo» o asignado a alguien de fiambrería). */
export function esDeFiambreriaParaRetirar(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; deFiambreria: Set<string> },
): boolean {
  return p.canal !== 'domicilio' && loArmoFiambreria(p, o);
}

export function leTocaAFiambreria(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; deFiambreria: Set<string>; ahora: number },
): boolean {
  if (p.retirado_en || !esDeFiambreriaParaRetirar(p, o)) return false;
  if (p.estado === 'listo') return true;
  return p.estado === 'entregado' && !!p.entregado_en && o.ahora - Date.parse(p.entregado_en) <= COBRADO_PARA_ENTREGAR_MS;
}

export type CobroAlEntregar = {
  /** ya está todo cobrado: dárselo y listo */
  pagado: boolean;
  /** con el «Entregado» de fiambrería el pedido se cierra (ya pago) o espera a la caja (falta cobrar) */
  cierra: boolean;
  texto: string;
};

/** Qué tiene que saber fiambrería del pago al dárselo. Ellas nunca cobran. */
export function cobroAlEntregar(p: PedidoParaEntregar): CobroAlEntregar {
  if (p.estado === 'entregado') return { pagado: true, cierra: false, texto: 'Ya pagó en la caja: entregáselo.' };
  if (esPedidosYa(p)) return { pagado: true, cierra: true, texto: 'Lo cobra PedidosYa: se lo das al repartidor.' };
  if (p.pagado_en) return { pagado: true, cierra: true, texto: 'Ya está pagado (Mercado Pago): entregáselo.' };
  const contado = totalContado(p.total, renglonesParaCobrar(p.items), p.cliente?.mayorista === true);
  const medio = String(p.forma_pago ?? '').trim().toLowerCase();
  const monto = Math.round(Number(p.total) || 0)
    ? ` ${medio === 'efectivo' || medio === 'transferencia' ? textoDelCobro(p.total, contado, medio) : textoDelCobro(p.total, null, null)}`
    : '';
  return { pagado: false, cierra: false, texto: `Lo cobra la caja: que pase a pagar${monto}. Vos no cobrás.` };
}

export type ParaEntregar = {
  id: string;
  codigo: string;
  estado: string;
  ficha: FichaParaQuienArma;
  cobro: CobroAlEntregar;
  /** lo de fiambrería (la picada) */
  suyos: { cantidad: number; nombre: string }[];
  /** lo demás del pedido, si trae (está en la mesa de retiro) */
  otros: { cantidad: number; nombre: string }[];
  listoEn: string | null;
};

/** La tarjeta de «Para entregar». */
export function paraEntregar(p: PedidoParaEntregar, o: { esDeFiambreria: (categoria?: string | null) => boolean; ahora?: Date }): ParaEntregar {
  const renglon = (i: any) => ({ cantidad: Number(i?.cantidad) || 0, nombre: String(i?.producto?.nombre ?? 'Producto') });
  const items = (p.items ?? []) as any[];
  return {
    id: String(p.id),
    codigo: String(p.qr_retiro || String(p.id).slice(0, 8).toUpperCase()),
    estado: p.estado,
    ficha: fichaParaQuienArma(p as any, { ahora: o.ahora }),
    cobro: cobroAlEntregar(p),
    suyos: items.filter((i) => o.esDeFiambreria(i?.producto?.categoria?.nombre)).map(renglon),
    otros: items.filter((i) => !o.esDeFiambreria(i?.producto?.categoria?.nombre)).map(renglon),
    listoEn: (p.listo_en as string | null | undefined) ?? null,
  };
}

/* ------------------------------------------------------------ las entregadas */

// «Y que figuren las entregadas también del día. Solo las del día… O que puedan filtrar por día y
// que busquen las que entregaron los días pasados también… Con los datos del cliente, todo»
// (Leandro, 5/12/2026). Lo que fiambrería armó y el cliente se llevó ese día (retirado_en). Las de
// antes del 5/12 se dieron por retiradas cuando la caja las entregó (sin quién las dio).

const ZONA = 'America/Argentina/Buenos_Aires';
/** «2026-12-05», el día de Buenos Aires. */
export const diaBA = (cuando: number | Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(cuando));

/** Desde y hasta (sin incluir) de un día de Buenos Aires; null si el día no es una fecha. */
export function limitesDelDia(dia: string): { desde: string; hasta: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const desde = Date.parse(`${dia}T00:00:00-03:00`);
  if (Number.isNaN(desde) || diaBA(desde) !== dia) return null;
  return { desde: new Date(desde).toISOString(), hasta: new Date(desde + 86_400_000).toISOString() };
}

const NOMBRE_MEDIO: Record<string, string> = {
  efectivo: 'efectivo', tarjeta: 'tarjeta', transferencia: 'transferencia', mercadopago: 'Mercado Pago',
  pedidosya: 'PedidosYa', cta_cte: 'cuenta corriente', dolares: 'dólares',
};
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

/** Cómo quedó el cobro de un pedido ya retirado: cobrado (con qué), falta cobrar o cancelado. */
export function cobroDeLaEntregada(p: PedidoParaEntregar, pagos: { medio: string; monto: number | string }[]): { cobrado: boolean; texto: string } {
  if (p.estado === 'cancelado') return { cobrado: false, texto: 'Cancelado' };
  if (p.estado !== 'entregado') return { cobrado: false, texto: 'Falta cobrar en la caja' };
  if (esPedidosYa(p)) return { cobrado: true, texto: 'Lo cobró PedidosYa' };
  if (p.pagado_en && !pagos.length) return { cobrado: true, texto: 'Pagado con Mercado Pago' };
  if (!pagos.length) return { cobrado: true, texto: 'Cobrado en la caja' };
  return { cobrado: true, texto: `Cobrado: ${pagos.map((x) => `${NOMBRE_MEDIO[x.medio] ?? x.medio} ${pesos(Number(x.monto) || 0)}`).join(' + ')}` };
}

export type Entregada = {
  id: string;
  codigo: string;
  /** cuándo se lo llevó el cliente */
  retiradoEn: string;
  /** quién se lo dio (null en las de antes del 5/12: las entregaba la caja) */
  entregoNombre: string | null;
  /** el cliente: nombre y teléfono, aparte de quién retiró */
  cliente: { nombre: string | null; telefono: string | null };
  ficha: FichaParaQuienArma;
  cobro: { cobrado: boolean; texto: string };
  total: number;
  suyos: { cantidad: number; nombre: string }[];
  otros: { cantidad: number; nombre: string }[];
};

/** La fila de «Entregadas». */
export function entregada(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; pagos: { medio: string; monto: number | string }[]; nombres: Map<string, string> },
): Entregada {
  const base = paraEntregar(p, { esDeFiambreria: o.esDeFiambreria, ahora: new Date(String(p.retirado_en)) });
  const quien = (id: unknown) => (id ? o.nombres.get(String(id)) ?? null : null);
  const tel = String(p.cliente?.telefono ?? p.contacto_telefono ?? '').replace(/\D/g, '');
  return {
    id: base.id,
    codigo: base.codigo,
    retiradoEn: String(p.retirado_en),
    entregoNombre: quien(p.retirado_por) ?? quien(p.entregado_por),
    cliente: {
      // un teléfono no es un nombre (13/12/2026): la pantalla dice «Sin nombre» y el teléfono al lado
      nombre: nombreOnada(p.cliente?.nombre) ?? nombreOnada(p.contacto_nombre),
      telefono: tel && tel.length < 14 ? (base.ficha.telefono ?? telefonoCorto(tel)) : null,
    },
    ficha: base.ficha,
    cobro: cobroDeLaEntregada(p, o.pagos),
    total: Math.round(Number(p.total) || 0),
    suyos: base.suyos,
    otros: base.otros,
  };
}

/** «5491132819239» → «11 3281-9239». */
function telefonoCorto(d: string): string {
  const m = d.match(/^(?:549)?(11|\d{3})(\d{3,4})(\d{4})$/);
  return m ? `${m[1]} ${m[2]}-${m[3]}` : `+${d}`;
}

/* ------------------------------------------------------------ los armados */

// «¿Dónde están los pedidos que ya están armados para verlos, las últimas 24, 48 horas, el
// historial de pedidos y todo eso?» (Leandro, 9/12/2026, con la foto de Salón en fiambrería).
// «Entregadas» muestra solo lo que ellas tocaron «Entregado», de a un día: lo que entregó la caja,
// los envíos a domicilio y lo que quedó sin armar no aparecían en ningún lado. «Armados» junta todo
// lo que pasó por fiambrería en las últimas 24 h, 48 h o 7 días, y en qué quedó cada uno.

/** Las ventanas de «Armados», en horas. */
export const HORAS_ARMADOS = [24, 48, 168] as const;

/** Un pedido con algo de fiambrería que armó fiambrería, retiro o envío («Lo preparo» o asignado a alguien de fiambrería). */
export function loArmoFiambreria(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; deFiambreria: Set<string> },
): boolean {
  const suyo = !!p.fiambreria_por || (!!p.asignado_a && o.deFiambreria.has(String(p.asignado_a)));
  return suyo && (p.items ?? []).some((i) => o.esDeFiambreria(i?.producto?.categoria?.nombre));
}

const ABIERTO = ['recibido', 'pagado', 'en_preparacion'];

export type SituacionArmado = {
  texto: string;
  /** listo: ya está; espera: armado y esperando; pendiente: sin armar todavía; cancelado */
  tono: 'listo' | 'espera' | 'pendiente' | 'cancelado';
};

/** En qué quedó el pedido, en palabras. */
export function situacionDelArmado(p: PedidoParaEntregar): SituacionArmado {
  const envio = p.canal === 'domicilio';
  if (p.estado === 'cancelado') return { texto: 'Cancelado', tono: 'cancelado' };
  if (p.estado === 'entregado') return { texto: envio ? 'Entregado por el repartidor' : 'Se lo llevó el cliente', tono: 'listo' };
  if (p.estado === 'en_camino') return { texto: 'En camino con el repartidor', tono: 'espera' };
  if (p.estado === 'listo') {
    if (p.retirado_en) return { texto: 'Se lo llevó el cliente. Falta cobrar en la caja', tono: 'espera' };
    return { texto: envio ? 'Armado. Espera al repartidor' : 'Armado. Espera que lo retiren', tono: 'espera' };
  }
  if (p.estado === 'en_preparacion') return { texto: 'Se está armando', tono: 'pendiente' };
  return { texto: 'Todavía no se armó', tono: 'pendiente' };
}

/** Cómo está el cobro, sin importar quién lo entregó. */
export function cobroDelArmado(p: PedidoParaEntregar, pagos: { medio: string; monto: number | string }[]): { cobrado: boolean; texto: string } {
  if (p.estado === 'cancelado' || p.estado === 'entregado') return cobroDeLaEntregada(p, pagos);
  if (esPedidosYa(p)) return { cobrado: true, texto: 'Lo cobra PedidosYa' };
  if (p.pagado_en) return { cobrado: true, texto: 'Pagado con Mercado Pago' };
  return { cobrado: false, texto: 'Falta cobrar' };
}

export type Armado = {
  id: string;
  codigo: string;
  envio: boolean;
  situacion: SituacionArmado;
  /** cuándo entró el pedido */
  creadoEn: string | null;
  /** cuándo quedó armado (null si todavía no) */
  armadoEn: string | null;
  /** cuándo se lo llevó el cliente o lo entregó el repartidor */
  entregadoEn: string | null;
  /** quién de fiambrería lo armó */
  armoNombre: string | null;
  /** quién se lo dio al cliente (fiambrería o la caja) */
  entregoNombre: string | null;
  cliente: { nombre: string | null; telefono: string | null };
  ficha: FichaParaQuienArma;
  cobro: { cobrado: boolean; texto: string };
  total: number;
  suyos: { cantidad: number; nombre: string }[];
  otros: { cantidad: number; nombre: string }[];
};

/** La tarjeta de «Armados». */
export function armado(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; pagos: { medio: string; monto: number | string }[]; nombres: Map<string, string>; ahora?: Date },
): Armado {
  const base = paraEntregar(p, { esDeFiambreria: o.esDeFiambreria, ahora: o.ahora });
  const quien = (id: unknown) => (id ? o.nombres.get(String(id)) ?? null : null);
  const tel = String(p.cliente?.telefono ?? p.contacto_telefono ?? '').replace(/\D/g, '');
  const cerrado = p.estado === 'entregado';
  return {
    id: base.id,
    codigo: base.codigo,
    envio: p.canal === 'domicilio',
    situacion: situacionDelArmado(p),
    creadoEn: (p.creado_en as string | null | undefined) ?? null,
    armadoEn: ABIERTO.includes(p.estado) || p.estado === 'cancelado'
      ? null
      : ((p.armado_terminado_en as string | null | undefined) ?? (p.listo_en as string | null | undefined) ?? null),
    entregadoEn: p.retirado_en ?? (cerrado ? p.entregado_en ?? null : null),
    armoNombre: quien(p.fiambreria_por) ?? quien(p.asignado_a),
    entregoNombre: p.retirado_en || cerrado ? quien(p.retirado_por) ?? quien(p.entregado_por) : null,
    cliente: {
      // un teléfono no es un nombre (13/12/2026): la pantalla dice «Sin nombre» y el teléfono al lado
      nombre: nombreOnada(p.cliente?.nombre) ?? nombreOnada(p.contacto_nombre),
      telefono: tel && tel.length < 14 ? (base.ficha.telefono ?? telefonoCorto(tel)) : null,
    },
    ficha: base.ficha,
    cobro: cobroDelArmado(p, o.pagos),
    total: Math.round(Number(p.total) || 0),
    suyos: base.suyos,
    otros: base.otros,
  };
}

/** Primero lo que quedó sin armar (lo más viejo arriba: es lo que hay que resolver); después lo demás, lo último primero. */
export function ordenarArmados(lista: Armado[]): Armado[] {
  const t = (a: Armado) => Date.parse(String(a.entregadoEn ?? a.armadoEn ?? a.creadoEn ?? '')) || 0;
  const sinArmar = lista.filter((a) => a.situacion.tono === 'pendiente').sort((a, b) => (Date.parse(String(a.creadoEn)) || 0) - (Date.parse(String(b.creadoEn)) || 0));
  const resto = lista.filter((a) => a.situacion.tono !== 'pendiente').sort((a, b) => t(b) - t(a));
  return [...sinArmar, ...resto];
}
