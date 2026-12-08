// DESHACER UN «ENTREGADO» MARCADO POR ERROR (Leandro, 8/12/2026, con la foto de
// PICKUP-D85021EB6F7D: lo marcaron entregado el 7/12 y el cliente no lo había retirado.
// «Cómo hago para volver este pedido al estado anterior… lo puse por error» → «Sí, agregalo»).
// Solo dueños. Todo lo de la base lo hace deshacer_entrega_pedido (db/migracion-deshacer-entregado.sql);
// acá, LÓGICA PURA: qué se le dice después a quien lo deshizo y cómo queda en el historial.

export type PagoDeshecho = { medio?: string | null; monto?: number | string | null; terminal?: string | null };

/** Lo que devuelve deshacer_entrega_pedido. */
export type EntregaDeshecha = {
  estado: 'listo' | 'en_camino' | string;
  codigo?: string | null;
  total?: number | string | null;
  pagos?: PagoDeshecho[] | null;
  caja_cerrada?: boolean | null;
  revisar_stock?: string[] | null;
};

export const plata = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

const MEDIO: Record<string, string> = { efectivo: 'en efectivo', transferencia: 'por transferencia', tarjeta: 'con tarjeta' };
const medioLegible = (m: unknown) => MEDIO[String(m ?? '')] ?? String(m ?? 'sin medio');
const aDonde = (estado: unknown) => (estado === 'en_camino' ? 'En camino' : 'Listos');

/** Qué tiene que saber quien la deshizo, en orden: lo que pasó, la plata, el cliente y el stock. */
export function queHacerAlDeshacerEntrega(r: EntregaDeshecha, clienteAvisado: boolean): string[] {
  const pagos = (r.pagos ?? []).filter((p) => Number(p?.monto) > 0);
  const medios = [...new Set(pagos.map((p) => medioLegible(p.medio)))].join(' y ');
  const lineas = [
    `${r.codigo ?? 'El pedido'} volvió a ${aDonde(r.estado)}: se anuló el ticket de la entrega (${plata(r.total)}${medios ? ` ${medios}` : ''}) y lo del pedido quedó reservado otra vez. Cuando corresponda, se entrega de nuevo como siempre.`,
  ];
  for (const p of pagos) {
    const monto = plata(p.monto);
    if (p.medio === 'efectivo') {
      lineas.push(`La caja ya no cuenta esos ${monto} en efectivo${r.caja_cerrada ? ' (esa caja ya estaba cerrada: cambia lo que tenía que dar su cierre)' : ''}. Si la plata entró de verdad, guardala para cuando se entregue.`);
    } else if (p.medio === 'transferencia') {
      lineas.push(`Los ${monto} por transferencia ya no figuran en la caja. Si el cliente ya transfirió, al entregarlo elegí «Transferencia».`);
    } else if (p.medio === 'tarjeta') {
      lineas.push(`Si se pasó la tarjeta por ${monto}, anulalo en el posnet${p.terminal === 'getnet' ? ' Getnet' : p.terminal === 'clover' ? ' Clover' : ''}.`);
    }
  }
  if (clienteAvisado) {
    lineas.push(r.estado === 'en_camino'
      ? 'Al cliente le llegó el WhatsApp de que su pedido fue entregado: avisale vos que todavía está en camino.'
      : 'Al cliente le llegó el WhatsApp de que su pedido fue entregado: avisale vos que lo sigue esperando para retirar.');
  }
  const revisar = (r.revisar_stock ?? []).filter(Boolean);
  if (revisar.length) {
    lineas.push(`Después de la entrega se cargó el stock del Crack: revisá ${revisar.join(', ')}, que puede haber quedado de más.`);
  }
  return lineas;
}

/** La línea del historial del pedido: «Deshizo «Entregado»: volvió a Listos · ticket de $X anulado · «motivo»». */
export function lineaEntregaDeshecha(detalle: { motivo?: unknown; total?: unknown } | null | undefined, estadoDespues: unknown): string {
  const partes = [`Deshizo «Entregado»: el pedido volvió a ${aDonde(estadoDespues)}`];
  if (Number(detalle?.total) > 0) partes.push(`se anuló el ticket de ${plata(detalle?.total)}`);
  const motivo = String(detalle?.motivo ?? '').trim();
  if (motivo) partes.push(`«${motivo}»`);
  return partes.join(' · ');
}

/** ¿Ese paso del historial fue un «Entregado» deshecho? */
export function esEntregaDeshecha(antes: unknown, despues: unknown): boolean {
  return antes === 'entregado' && (despues === 'listo' || despues === 'en_camino');
}

/** El error de la base, para quien tocó el botón. */
export function mensajeAlNoDeshacer(error: string): string {
  if (/Stock insuficiente/i.test(error)) {
    return 'No alcanza el stock para volver a reservar lo del pedido. Revisá el stock de esos productos y probá de nuevo.';
  }
  return error;
}
