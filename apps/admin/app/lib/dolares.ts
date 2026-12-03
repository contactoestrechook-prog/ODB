// COBRAR EN DÓLARES EN LA CAJA (Leandro, 3/12/2026: «que el sistema haga sola la conversion para
// las cajas cuando el cliente paga en dolares»). Las cuentas que hace la caja con el dólar blue de
// Ámbito (la VENTA: Leandro, 3/12/2026, «Con la venta»). La base vuelve a hacer la misma
// cuenta con la misma lectura (pagos_en_dolares) y es la que guarda la cotización y el vuelto.

export type DolarCaja = {
  id: string;
  /** el que usa la caja: la venta del blue */
  valor: number;
  compra: number;
  venta: number;
  fuente?: string;
  fechaFuente: string;
  verificadaEn: string;
  /** hace más de una hora que no se puede volver a leer Ámbito */
  vieja: boolean;
};

export type PagoCaja = { medio: string; monto: number; terminal?: string; usd?: number; cotizacion_id?: string };

const centavos = (n: number) => Math.round(n * 100) / 100;

/** US$ → pesos, con centavos (igual que la base: round(usd × cotización, 2)). */
export const aPesos = (usd: number, cotizacion: number) => centavos((Number(usd) || 0) * (Number(cotizacion) || 0));

/** Cuántos dólares son esos pesos (para mostrar: «US$ 72,51»). */
export const comoDolares = (pesos: number, cotizacion: number) => (cotizacion > 0 ? centavos(pesos / cotizacion) : 0);

/** Los billetes que alcanzan: el total redondeado para arriba a dólares enteros. */
export const dolaresQueAlcanzan = (pesos: number, cotizacion: number) =>
  cotizacion > 0 && pesos > 0 ? Math.ceil(centavos(pesos / cotizacion) - 1e-9) : 0;

/** «US$ 100», «US$ 72,51» */
export function textoUsd(n: number): string {
  const v = centavos(Math.abs(Number(n) || 0));
  const txt = v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return `${Number(n) < 0 ? '−' : ''}US$ ${txt}`;
}

/**
 * El cliente paga con `usd` dólares una cuenta de `totalPesos`: cuánto cubre, el vuelto en
 * pesos y lo que falta (si no alcanza, el resto va por otro medio).
 */
export function cobroEnDolares(totalPesos: number, usd: number, cotizacion: number) {
  const recibido = aPesos(usd, cotizacion);
  const total = centavos(totalPesos);
  return {
    recibido,
    cubre: Math.min(recibido, total),
    vuelto: centavos(Math.max(0, recibido - total)),
    falta: centavos(Math.max(0, total - recibido)),
  };
}

/**
 * Pago dividido: el pago en dólares cubre lo que dejan los otros medios, hasta lo que valen sus
 * dólares; lo que sobra es vuelto en pesos. Así «US$ 50 y el resto con tarjeta» no se pasa.
 */
export function ajustarDolares(pagos: PagoCaja[], totalPesos: number, dolar: Pick<DolarCaja, 'id' | 'valor'> | null): PagoCaja[] {
  const otros = centavos(pagos.filter((p) => p.medio !== 'dolares').reduce((s, p) => s + (Number(p.monto) || 0), 0));
  let queda = centavos(Math.max(0, totalPesos - otros));
  return pagos.map((p) => {
    if (p.medio !== 'dolares') return p;
    const recibido = dolar ? aPesos(p.usd ?? 0, dolar.valor) : 0;
    const monto = centavos(Math.min(recibido, queda));
    queda = centavos(queda - monto);
    return { ...p, monto, ...(dolar ? { cotizacion_id: dolar.id } : {}) };
  });
}

/** El vuelto en pesos de los pagos en dólares (lo que entregó en dólares menos lo que cubrió). */
export function vueltoDeDolares(pagos: PagoCaja[], dolar: Pick<DolarCaja, 'valor'> | null): number {
  if (!dolar) return 0;
  return centavos(pagos.filter((p) => p.medio === 'dolares').reduce((s, p) => s + Math.max(0, aPesos(p.usd ?? 0, dolar.valor) - (Number(p.monto) || 0)), 0));
}

/** Atajos de billetes: lo justo y los redondos de arriba (US$ 73 → 73, 80, 100). */
export function billetesSugeridos(totalPesos: number, cotizacion: number): number[] {
  const justo = dolaresQueAlcanzan(totalPesos, cotizacion);
  if (!justo) return [];
  const out = new Set<number>([justo]);
  for (const paso of [10, 50, 100]) {
    const r = Math.ceil(justo / paso) * paso;
    if (r > justo) out.add(r);
  }
  return [...out].sort((a, b) => a - b).slice(0, 4);
}

/** «hoy 13:30», «ayer 16:55», «el 28/11 16:55»: de cuándo es la cotización. */
export function deCuando(iso: string, ahora = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tz = 'America/Argentina/Buenos_Aires';
  const dia = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(x);
  const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz });
  if (dia(d) === dia(ahora)) return `hoy ${hora}`;
  if (dia(d) === dia(new Date(ahora.getTime() - 86_400_000))) return `ayer ${hora}`;
  return `el ${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: tz })} ${hora}`;
}
