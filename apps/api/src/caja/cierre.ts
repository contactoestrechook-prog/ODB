// Cómo terminó la caja: los pagos de la sesión agrupados por medio (y por
// posnet cuando hay más de uno). Es lo que se muestra en el cierre y se imprime.
export const ETIQUETA_MEDIO: Record<string, string> = {
  efectivo: 'Efectivo',
  mercadopago: 'Mercado Pago (QR)',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  dolares: 'Dólares',
  cuenta_corriente: 'Cuenta corriente',
  ctacte: 'Cuenta corriente',
  cta_cte: 'Cuenta corriente',
  pedidosya: 'PedidosYa',
};
const ETIQUETA_TERMINAL: Record<string, string> = { getnet: 'Getnet', clover: 'Clover', posnet: 'Posnet' };

export type PagoSesion = { medio: string; monto: number | string; terminal?: string | null; usd?: number | string | null };

export function etiquetaMedio(medio: string, terminal?: string | null): string {
  const base = ETIQUETA_MEDIO[medio] ?? (medio ? medio.charAt(0).toUpperCase() + medio.slice(1).replace(/_/g, ' ') : 'Otro');
  if (terminal) return `${base} · ${ETIQUETA_TERMINAL[terminal] ?? terminal}`;
  return base;
}

type Agrupado = { clave: string; medio: string; terminal: string | null; etiqueta: string; monto: number; pagos: number; usd?: number };

/** «Dólares · US$ 100 a $1.655» para un pago en dólares; el resto, como etiquetaMedio. */
export function etiquetaPago(p: { medio: string; terminal?: string | null; usd?: number | string | null; cotizacion?: number | string | null }): string {
  const base = etiquetaMedio(p.medio, p.terminal);
  const usd = Number(p.usd);
  if (p.medio !== 'dolares' || !(usd > 0)) return base;
  const cot = Number(p.cotizacion);
  const enUsd = `US$ ${usd.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
  return cot > 0 ? `${base} · ${enUsd} a $${Math.round(cot).toLocaleString('es-AR')}` : `${base} · ${enUsd}`;
}

export function agruparPorMedio(pagos: PagoSesion[]): Agrupado[] {
  const m = new Map<string, Agrupado>();
  for (const p of pagos) {
    const medio = String(p.medio ?? 'otro');
    const terminal = p.terminal ? String(p.terminal) : null;
    const clave = terminal ? `${medio}:${terminal}` : medio;
    const acc = m.get(clave) ?? { clave, medio, terminal, etiqueta: etiquetaMedio(medio, terminal), monto: 0, pagos: 0 };
    acc.monto += Number(p.monto) || 0;
    acc.pagos += 1;
    // en dólares: cuántos dólares entraron (el monto es lo que cubrieron, en pesos)
    if (medio === 'dolares') acc.usd = Math.round(((acc.usd ?? 0) + (Number(p.usd) || 0)) * 100) / 100;
    m.set(clave, acc);
  }
  // efectivo primero, después el resto de mayor a menor
  return [...m.values()]
    .map((x) => ({ ...x, monto: Math.round(x.monto * 100) / 100 }))
    .sort((a, b) => (a.medio === 'efectivo' ? -1 : b.medio === 'efectivo' ? 1 : b.monto - a.monto));
}
