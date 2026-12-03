// FECHA Y FORMA DE PAGO DE LAS FACTURAS DE COMPRA (3/12/2026). Leandro: «que en la carga de la
// factura tb podamos poner la fecha de pago de la factura y la forma de pago de la misma asi
// cuando pasa al otro modulo ya pasa con la informacion completa».
//
// Una sola lista para la carga (Compras por foto, carga a mano), el pago en Facturas de compra y
// la orden de pago. Es la copia de apps/api/src/compras/forma-pago.ts: la prueba
// forma-pago.spec.ts de la API las compara, así no se separan.
import { fecha } from './formato';

export const FORMAS_PAGO = [
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'cheque', etiqueta: 'Cheque' },
  { valor: 'mp', etiqueta: 'Mercado Pago' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const;

/** «mp» → «Mercado Pago». Lo que no está en la lista se dice como vino, sin guiones bajos. */
export function formaDePago(v: unknown): string {
  const c = String(v ?? '').trim();
  if (!c) return '';
  return FORMAS_PAGO.find((f) => f.valor === c)?.etiqueta ?? c.replace(/_/g, ' ');
}

/** El día de hoy en Buenos Aires, como lo guarda la base («2026-12-03»). */
export function hoyBuenosAires(ahora: Date = new Date()): string {
  return ahora.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

/** El día que se propone al registrar un pago: el anotado en la factura, salvo que todavía no llegó (entonces, hoy). */
export function diaDelPagoPropuesto(fechaPago: unknown, hoy: string = hoyBuenosAires()): string {
  const f = String(fechaPago ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(f) && f <= hoy ? f : hoy;
}

/**
 * Lo anotado del pago de una factura, para una persona:
 *  · pagada: «Pagada el 03/12/26 · Efectivo»;
 *  · por pagar: «Se paga el 10/12/26 · Transferencia».
 * Sin fecha ni forma, null (no se muestra nada).
 */
export function pagoAnotado(f: { estado?: string | null; fecha_pago?: string | null; forma_pago?: string | null } | null | undefined): string | null {
  if (!f || f.estado === 'anulada') return null;
  const forma = formaDePago(f.forma_pago);
  if (!f.fecha_pago && !forma) return null;
  const pagada = f.estado === 'pagada';
  if (!f.fecha_pago) return pagada ? `Pagada · ${forma}` : `Forma de pago: ${forma}`;
  const cuando = `${pagada ? 'Pagada' : 'Se paga'} el ${fecha(f.fecha_pago)}`;
  return forma ? `${cuando} · ${forma}` : cuando;
}
