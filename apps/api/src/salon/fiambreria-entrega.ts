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
export function leTocaAFiambreria(
  p: PedidoParaEntregar,
  o: { esDeFiambreria: (categoria?: string | null) => boolean; deFiambreria: Set<string>; ahora: number },
): boolean {
  if (p.canal === 'domicilio' || p.retirado_en) return false;
  const suyo = !!p.fiambreria_por || (!!p.asignado_a && o.deFiambreria.has(String(p.asignado_a)));
  if (!suyo) return false;
  if (!(p.items ?? []).some((i) => o.esDeFiambreria(i?.producto?.categoria?.nombre))) return false;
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
