// NINGUNA VENTA SE PIERDE (Leandro, 1/12/2026: «no puede perder ventas el sistema si
// se corta el sistema»).
//
// La caja tiene que poder distinguir dos cosas que antes llegaban iguales (un 400):
// - la base dijo que NO (un precio, un stock, una cuenta): la cajera lo resuelve;
// - el sistema no pudo contestar (la base o la red caídas): se guarda y se reintenta.

import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';

type ErrorDeBase = { message?: string | null; code?: string | null; status?: number | null } | null | undefined;

// Clases de Postgres que hablan del servidor y no de los datos: conexión (08), recursos
// (53), intervención o demora (57), sistema (58), interno (XX) y choques que se
// resuelven reintentando (40). PGRST0xx: la API de la base no llega a la base.
const CODIGO_DE_CORTE = /^(08|40|53|57|58|XX)|^PGRST0/;
const MENSAJE_DE_CORTE = /fetch failed|failed to fetch|network|timeout|timed out|ECONN|ENOTFOUND|EAI_AGAIN|socket|terminated|aborted|bad gateway|service unavailable|upstream|<html/i;

/** ¿El error es del sistema (hay que reintentar) y no un rechazo de la base? */
export function esCorte(error: ErrorDeBase): boolean {
  if (!error) return false;
  const codigo = String(error.code ?? '');
  // lo que la base rechaza a propósito (raise exception) o por los datos nunca es un corte
  if (/^(P0001|22|23)/.test(codigo)) return false;
  if (CODIGO_DE_CORTE.test(codigo)) return true;
  if (Number(error.status ?? 0) >= 500) return true;
  return MENSAJE_DE_CORTE.test(String(error.message ?? ''));
}

export const AVISO_CORTE = 'El sistema no está respondiendo. La venta no se pierde: se vuelve a mandar sola.';

/** Corta con 503 si la base no pudo contestar. Con un rechazo, sigue de largo. */
export function frenarSiEsCorte(error: ErrorDeBase): void {
  if (esCorte(error)) throw new ServiceUnavailableException(AVISO_CORTE);
}

/** ¿La excepción es un «no» de las reglas (400 o 403)? Lo demás se reintenta. */
export function esRechazo(e: unknown): boolean {
  return e instanceof HttpException && (e instanceof BadRequestException || e.getStatus() === 403);
}

/** Dos envíos a la vez de la misma venta: el segundo choca con la que ya entró. */
export function yaEstaba(error: ErrorDeBase): boolean {
  return String(error?.code ?? '') === '23505' && /ventas_pkey/.test(String(error?.message ?? ''));
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La hora en que se vendió, nunca en el futuro. Sin una fecha que se entienda, ahora. */
export function horaDeLaVenta(texto: unknown, ahora = new Date()): string {
  const d = typeof texto === 'string' ? new Date(texto) : null;
  if (!d || Number.isNaN(d.getTime()) || d.getTime() > ahora.getTime()) return ahora.toISOString();
  return d.toISOString();
}

/** Por qué la venta demorada no pasó como siempre, dicho para administración. */
export function motivoClaro(mensaje: string): string {
  const m = String(mensaje ?? '');
  if (/no coinciden con el total/i.test(m)) return 'Cambió un precio entre que se cobró y que se mandó.';
  if (/autorizaci[oó]n/i.test(m) || /supervisor|encargado/i.test(m)) {
    return /costo/i.test(m) ? 'Un producto quedó por debajo del costo.' : 'Venció la autorización con PIN antes de que se mandara.';
  }
  if (/debajo del costo/i.test(m)) return 'Un producto quedó por debajo del costo.';
  if (/precio de lista|precio cargado/i.test(m)) return 'A un producto le sacaron el precio.';
  if (/cuenta corriente|cr[eé]dito|l[ií]mite|no est[aá] registrado/i.test(m)) return 'La cuenta corriente del cliente no la permitía.';
  if (/otra sucursal/i.test(m)) return 'La caja abierta era de otra sucursal.';
  return 'La venta no pasó los controles de siempre.';
}
