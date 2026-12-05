// ============================================================
// EL PEDIDO PAGADO EN EFECTIVO O TRANSFERENCIA SE COBRA CON EL DESCUENTO (Leandro, 5/12/2026:
// «La primera vez que entra un pedido por el sistema, lo cotiza y le ponen en efectivo 176.100, en
// transferencia 158.490. De hecho, la clienta ya transfirió. Pero cuando me lo pasa el sistema, el
// pedido, me avisa arriba que es transferencia, pero no me está tomando el descuento, me está
// poniendo como que es a 176.100»).
//
// El bot cotiza los dos totales (lista y efectivo/transferencia, descuento-efectivo.ts) y le pasa
// el alias con el de transferencia, pero el pedido guarda el precio de lista de cada renglón: la
// pantalla de Pedidos, Envíos, el aviso y la ficha decían $176.100, y «Entregar» registraba la
// venta a $176.100 aunque entraran $158.490 por transferencia.
//
// Desde ahora el pedido sigue guardando el precio de lista (si al final paga con tarjeta, es ése) y
// lo que se cobra sale de acá, con la MISMA cuenta con que el bot cotizó y el alias pidió:
//   · totalContado: el total pagando en efectivo o transferencia (null si no hay descuento);
//   · totalSegunMedio: lo que se cobra con el medio que dijo o eligió (efectivo/transferencia →
//     el de contado; tarjeta, cuenta corriente, Mercado Pago → el de lista);
//   · contadoParaEntregar: lo que la base necesita para registrar la venta con el descuento.
// Lógica pura: sin base ni red.
// ============================================================

import { porcentajeEfectivo, tieneDescuentoEfectivo } from '../bot/descuento-efectivo';
import { totalPorTransferencia } from './alias-al-listo';

/** Los medios que tienen el descuento de contado. */
export const MEDIOS_CON_DESCUENTO = ['efectivo', 'transferencia'] as const;

export const medioConDescuento = (medio: unknown): boolean =>
  (MEDIOS_CON_DESCUENTO as readonly string[]).includes(String(medio ?? '').trim().toLowerCase());

export type RenglonParaCobrar = {
  producto_id?: string | null;
  cantidad: number | string;
  precio_unitario?: number | string | null;
  /** el nombre de la categoría del producto («Vinos Tintos Cabernet Franc») */
  categoria?: string | null;
};

/** Los renglones como vienen de la base (pedidos_items con producto:productos(categoria:categorias(nombre))). */
export function renglonesParaCobrar(items: unknown): RenglonParaCobrar[] {
  return ((Array.isArray(items) ? items : []) as any[]).map((i) => ({
    producto_id: i?.producto_id ?? null,
    cantidad: i?.cantidad,
    precio_unitario: i?.precio_unitario ?? null,
    categoria: i?.producto?.categoria?.nombre ?? i?.categoria ?? null,
  }));
}

/**
 * El total pagando en efectivo o transferencia, con la misma cuenta que el bot (renglón por
 * renglón, redondeado a pesos). null si ningún renglón tiene descuento o el cliente es mayorista.
 */
export function totalContado(total: number | string | null | undefined, renglones: RenglonParaCobrar[], mayorista = false): number | null {
  const t = Math.round(Number(total) || 0);
  if (!t || mayorista || !porcentajeEfectivo()) return null;
  const conPrecio = renglones.filter((r) => r.precio_unitario != null && Number.isFinite(Number(r.precio_unitario)));
  const contado = totalPorTransferencia(t, conPrecio.map((r) => ({ cantidad: r.cantidad, precio_unitario: r.precio_unitario as number | string, categoria: r.categoria ?? null })));
  return contado < t ? contado : null;
}

/** Lo que se cobra con ese medio: efectivo o transferencia, el de contado; los demás, el de lista. */
export function totalSegunMedio(total: number | string | null | undefined, contado: number | null | undefined, medio: unknown): number {
  const t = Math.round(Number(total) || 0);
  return medioConDescuento(medio) && contado != null && contado > 0 && contado < t ? Math.round(contado) : t;
}

/**
 * Lo que «Entregar» le pasa a la base (entregar_pedido, p_contado) cuando cobra en efectivo o por
 * transferencia: el porcentaje y los productos que lo tienen. null si no corresponde descuento.
 */
export function contadoParaEntregar(medio: unknown, renglones: RenglonParaCobrar[], mayorista = false): { porcentaje: number; productos: string[] } | null {
  const porcentaje = porcentajeEfectivo();
  if (!medioConDescuento(medio) || mayorista || !porcentaje) return null;
  const productos = [...new Set(renglones
    .filter((r) => r.producto_id && r.precio_unitario != null && tieneDescuentoEfectivo(r.categoria))
    .map((r) => String(r.producto_id)))];
  return productos.length ? { porcentaje, productos } : null;
}

/** «$158.490 por transferencia (con tarjeta, $176.100)»: para decirlo al lado del medio. */
export function textoDelCobro(total: number | string | null | undefined, contado: number | null | undefined, medio: unknown): string {
  const t = Math.round(Number(total) || 0);
  const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
  const cobra = totalSegunMedio(t, contado, medio);
  return cobra < t ? `${pesos(cobra)} (con el ${porcentajeEfectivo()}% de descuento; con tarjeta, ${pesos(t)})` : pesos(t);
}
