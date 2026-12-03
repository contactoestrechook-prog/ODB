import { BadRequestException } from '@nestjs/common';

// FECHA Y FORMA DE PAGO DESDE LA CARGA DE LA FACTURA (3/12/2026). Leandro: «que en la carga de
// la factura tb podamos poner la fecha de pago de la factura y la forma de pago de la misma asi
// cuando pasa al otro modulo ya pasa con la informacion completa».
//
// La factura guarda cuándo se paga (o se pagó) y cómo. Llegan precargados al registrar el pago
// en Facturas de compra y al armar la orden de pago en Compras. La que nace «ya pagada» queda
// pagada como antes, con la fecha y la forma anotadas en ella: no se agrega un pago aparte,
// porque con un pago cargado la factura ya no se podría anular (anular_factura_proveedor).
//
// Las formas son las mismas del pago de la factura (facturas_proveedor_pagos.medio). La copia
// para la pantalla está en apps/admin/app/lib/forma-pago.ts: si cambia una, cambia la otra.

export const FORMAS_PAGO: Record<string, string> = {
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  cheque: 'Cheque',
  mp: 'Mercado Pago',
  otro: 'Otro',
};

/** «mp» → «Mercado Pago». Lo desconocido se dice como vino, sin guiones bajos. */
export function formaDePagoEnPalabras(v: unknown): string {
  const c = String(v ?? '').trim();
  if (!c) return '';
  return FORMAS_PAGO[c] ?? c.replace(/_/g, ' ');
}

/** El día de hoy en Buenos Aires, como lo guarda una columna `date` («2026-12-03»). */
export function hoyEnArgentina(ahora: Date = new Date()): string {
  return ahora.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

function fechaValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * La fecha y la forma de pago que se anotan en la factura, revisadas. Se llama ANTES de
 * guardar nada (en la carga por foto, antes de sumar al stock).
 *  · vacías: quedan vacías (son opcionales);
 *  · la forma tiene que ser una de las del pago;
 *  · si la factura nace pagada, la fecha no puede ser posterior a hoy.
 */
export function pagoAnotadoEnLaCarga(
  dto: { fechaPago?: unknown; formaPago?: unknown } | null | undefined,
  nacePagada: boolean,
  hoy: string = hoyEnArgentina(),
): { fecha_pago: string | null; forma_pago: string | null } {
  const forma = String(dto?.formaPago ?? '').trim();
  const fecha = String(dto?.fechaPago ?? '').trim().slice(0, 10);
  if (forma && !FORMAS_PAGO[forma]) {
    throw new BadRequestException('La forma de pago tiene que ser transferencia, efectivo, cheque, Mercado Pago u otro.');
  }
  if (fecha && !fechaValida(fecha)) throw new BadRequestException('La fecha de pago no es una fecha válida.');
  if (fecha && nacePagada && fecha > hoy) {
    throw new BadRequestException('La factura figura como pagada: la fecha de pago no puede ser posterior a hoy.');
  }
  return { fecha_pago: fecha || null, forma_pago: forma || null };
}
