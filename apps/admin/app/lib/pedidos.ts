// Lo que dicen del pedido la ventana emergente, la pantalla de Pedidos y su
// detalle (6/10/2026): una sola fuente para que las tres digan lo mismo.

import type { TonoEtiqueta } from '../ui/kit';

export type PedidoCola = {
  id: string;
  canal: string;
  estado: string;
  total: number | string;
  qr_retiro: string | null;
  creado_en: string;
  pagado_en?: string | null;
  notas?: string | null;
  /** Cómo dijo que paga (la base lo saca de las notas): efectivo, transferencia, tarjeta, mercadopago… */
  forma_pago?: string | null;
  /**
   * El total pagando en efectivo o transferencia, con el descuento de contado (la API lo calcula
   * con la misma cuenta que el bot, apps/api/src/pedidos/cobro-contado.ts). null si no hay
   * descuento (5/12/2026).
   */
  totalContado?: number | null;
  entrega_fecha?: string | null;
  entrega_franja?: string | null;
  entregaEtiqueta?: string | null;
  programado?: boolean;
  destino_direccion?: string | null;
  origen?: string | null;
  clienteNombre?: string | null;
  clienteTelefono?: string | null;
  cliente?: { dni?: string | null; tipo?: string | null } | null;
  tomado_por?: string | null;
  tomado_en?: string | null;
  tomadoPorNombre?: string | null;
  /**
   * Fiambrería se lo dio al cliente (5/12/2026: «nunca cobran ellas, pero sí la picada la tienen
   * ellas y entregan»). En Listos: ya se lo llevó y falta cobrarlo en la caja.
   */
  retirado_en?: string | null;
  retiradoPorNombre?: string | null;
  /** Quién lleva el envío (viene en la cola; lo usa «Despachar» para proponerlo). */
  repartidor_id?: string | null;
  repartidorNombre?: string | null;
  /** Quién lo arma en el salón (lo asigna la caja; 5/11/2026). */
  asignado_a?: string | null;
  asignado_en?: string | null;
  asignadoNombre?: string | null;
  /** Minutos de asignado a «Finalizar» (el armado del op salón). */
  minutosArmado?: number | null;
  minutos?: number;
  /** De qué sucursal sale (la central para el bot, la web y la app). */
  sucursal_id?: string | null;
  /** Lo que el sistema da sin stock en su sucursal (20/11/2026): se ve antes de mandarlo a armar. */
  sinStock?: { productoId: string; nombre: string; pide: number; hay: number }[];
  items?: { cantidad: number | string; precio_unitario?: number | string | null; producto?: { sku?: string; nombre?: string } | null }[];
};

export const ORIGENES: Record<string, { label: string; tono: TonoEtiqueta }> = {
  bot: { label: 'WhatsApp (bot)', tono: 'ok' },
  panel: { label: 'Cargado a mano', tono: 'neutro' },
  // pasado a pedido desde la charla de WhatsApp en Pedidos (14/11/2026)
  charla: { label: 'WhatsApp (equipo)', tono: 'ok' },
  // un presupuesto que el cliente aceptó (25/11/2026)
  presupuesto: { label: 'Presupuesto', tono: 'ok' },
  whatsapp: { label: 'Cargado a mano', tono: 'neutro' },
  web: { label: 'Tienda web', tono: 'info' },
  app: { label: 'App', tono: 'info' },
  pedidosya: { label: 'PedidosYa', tono: 'error' },
  tiendanube: { label: 'Tiendanube', tono: 'info' },
  // del botón «Pedido de prueba»: no se entrega, se cancela (16/11/2026)
  simulador: { label: 'PRUEBA · no es un pedido real', tono: 'atencion' },
  // pedidos de antes del 6/10/2026 sin origen grabado
  pickup: { label: 'Web o app', tono: 'info' },
  domicilio: { label: 'Web o app', tono: 'info' },
  mostrador: { label: 'Mostrador', tono: 'neutro' },
};
export const origenDe = (p: Pick<PedidoCola, 'origen' | 'canal'>) => ORIGENES[String(p.origen ?? p.canal)] ?? { label: String(p.origen ?? p.canal), tono: 'neutro' as TonoEtiqueta };

export const ESTADOS: Record<string, { label: string; tono: TonoEtiqueta }> = {
  recibido: { label: 'Nuevo', tono: 'atencion' },
  pagado: { label: 'Nuevo · pagado', tono: 'atencion' },
  en_preparacion: { label: 'En preparación', tono: 'info' },
  listo: { label: 'Listo', tono: 'ok' },
  en_camino: { label: 'En camino', tono: 'info' },
  entregado: { label: 'Entregado', tono: 'ok' },
  cancelado: { label: 'Cancelado', tono: 'error' },
};

export const esDomicilio = (p: Pick<PedidoCola, 'canal'>) => p.canal === 'domicilio';

/** "Retira en Saint Thomas · HOY · mañana" o "Envío a Av. Mate 123 · …" */
export function entregaDe(p: PedidoCola): string {
  const cuando = p.entregaEtiqueta ? ` · ${p.entregaEtiqueta}` : '';
  if (String(p.qr_retiro ?? '').startsWith('PY-') || p.origen === 'pedidosya') return 'Lo retira PedidosYa';
  if (esDomicilio(p)) return `Envío a ${p.destino_direccion?.trim() || 'dirección sin cargar'}${cuando}`;
  return `Retira en Saint Thomas${cuando || ' · lo antes posible'}`;
}

/** "5491123456789" → "11 2345-6789"; un @lid o algo raro → null. */
export function telefonoLegible(numero: string | null | undefined): string | null {
  const d = String(numero ?? '').replace(/\D/g, '');
  if (!d || d.length >= 14) return null;
  const m = d.match(/^(?:549)?(11|\d{3})(\d{3,4})(\d{4})$/);
  return m ? `${m[1]} ${m[2]}-${m[3]}` : `+${d}`;
}

/** Link para escribirle por WhatsApp (abre la app o WhatsApp Web). */
export function linkWhatsapp(numero: string | null | undefined): string | null {
  const d = String(numero ?? '').replace(/\D/g, '');
  if (!d || d.length >= 14 || d.length < 10) return null;
  return `https://wa.me/${d.startsWith('54') ? d : `549${d}`}`;
}

export const codigoDe = (p: Pick<PedidoCola, 'qr_retiro' | 'id'>) => p.qr_retiro || p.id.slice(0, 8).toUpperCase();

/** "hace 4 min", "hace 2 h", "ayer 18:40", "3/10 13:10" */
export function haceCuanto(iso: string | null | undefined, ahora = Date.now()): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60000));
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  if (m < 12 * 60) return `hace ${Math.round(m / 60)} h`;
  return new Date(iso).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
}

export function cantidadLegible(c: number | string): string {
  const n = Number(c) || 0;
  return n.toLocaleString('es-AR', { maximumFractionDigits: 3 });
}

export type Paso = { estado: string; label: string };
export function siguientePaso(p: PedidoCola): Paso | null {
  if (['recibido', 'pagado'].includes(p.estado)) return { estado: 'en_preparacion', label: 'Preparar' };
  if (p.estado === 'en_preparacion') return { estado: 'listo', label: 'Marcar listo' };
  // ya se lo llevó (lo entregó fiambrería): a la caja le queda cobrarlo (5/12/2026)
  if (p.estado === 'listo' && !esDomicilio(p) && p.retirado_en) return { estado: 'entregado', label: 'Cobrar' };
  if (p.estado === 'listo') return esDomicilio(p) ? { estado: 'en_camino', label: 'Despachar' } : { estado: 'entregado', label: 'Entregado' };
  if (p.estado === 'en_camino') return { estado: 'entregado', label: 'Entregado' };
  return null;
}

/** ¿Hay que preguntar cómo pagó al entregarlo? No, si ya está pagado por Mercado Pago o es de PedidosYa. */
export const pideMedioAlEntregar = (p: PedidoCola) => !p.pagado_en && !String(p.qr_retiro ?? '').startsWith('PY-') && p.origen !== 'pedidosya';

export const sinTomar = (p: PedidoCola) => !p.tomado_por && ['recibido', 'pagado'].includes(p.estado);

// EN EFECTIVO O POR TRANSFERENCIA, CON EL DESCUENTO (Leandro, 5/12/2026: «lo cotiza y le ponen en
// efectivo 176.100, en transferencia 158.490… me avisa arriba que es transferencia, pero no me
// está tomando el descuento»). El pedido guarda el precio de lista (si paga con tarjeta es ése);
// lo que se cobra depende del medio. Espejo de apps/api/src/pedidos/cobro-contado.ts.
export const MEDIOS_CON_DESCUENTO = ['efectivo', 'transferencia'];
export const medioConDescuento = (medio: unknown) => MEDIOS_CON_DESCUENTO.includes(String(medio ?? '').trim().toLowerCase());

/** Lo que se cobra con ese medio: efectivo o transferencia, el total con el descuento; los demás, el de lista. */
export function totalSegunMedio(p: { total: number | string | null | undefined; totalContado?: number | null }, medio: unknown): number {
  const total = Math.round(Number(p.total) || 0);
  const contado = Number(p.totalContado);
  return medioConDescuento(medio) && Number.isFinite(contado) && contado > 0 && contado < total ? Math.round(contado) : total;
}

/**
 * Lo que se le cobra al cliente con lo que dijo: el importe y, si tiene el descuento, cómo
 * decirlo («por transferencia»). Pagado o de PedidosYa: el total, sin descuento que mostrar.
 */
export function cobroDelPedido(p: Pick<PedidoCola, 'total' | 'totalContado' | 'forma_pago' | 'pagado_en' | 'qr_retiro' | 'origen'>): { importe: number; lista: number; conDescuento: boolean; como: string | null } {
  const lista = Math.round(Number(p.total) || 0);
  const yaPago = !!p.pagado_en || String(p.qr_retiro ?? '').startsWith('PY-') || p.origen === 'pedidosya';
  const importe = yaPago ? lista : totalSegunMedio(p, p.forma_pago);
  const conDescuento = importe < lista;
  const como = conDescuento ? (String(p.forma_pago).trim().toLowerCase() === 'efectivo' ? 'en efectivo' : 'por transferencia') : null;
  return { importe, lista, conDescuento, como };
}

/**
 * PEDIDOS QUE PARECEN REPETIDOS (29/12/2026: «el cliente agrega algo y me aparece dos veces»). El mismo
 * teléfono con dos pedidos abiertos que comparten al menos la mitad de los productos del más chico y
 * no son para días distintos. Solo avisa: cuál se elimina lo decide la persona.
 */
export function pedidosRepetidos(pedidos: PedidoCola[]): Map<string, { codigo: string; masNuevo: boolean }> {
  const salida = new Map<string, { codigo: string; masNuevo: boolean }>();
  const tel = (p: PedidoCola) => String(p.clienteTelefono ?? '').replace(/\D/g, '').slice(-8);
  const skus = (p: PedidoCola) => new Set((p.items ?? []).map((i) => String(i.producto?.sku ?? i.producto?.nombre ?? '')).filter(Boolean));
  const orden = pedidos.filter((p) => tel(p).length === 8).sort((a, b) => a.creado_en.localeCompare(b.creado_en));
  orden.forEach((a, n) => orden.slice(n + 1).forEach((b) => {
    if (tel(a) !== tel(b) || (a.entrega_fecha && b.entrega_fecha && a.entrega_fecha !== b.entrega_fecha)) return;
    const A = skus(a); const B = skus(b);
    const comunes = [...A].filter((x) => B.has(x)).length;
    if (!comunes || comunes * 2 < Math.min(A.size, B.size)) return;
    salida.set(a.id, { codigo: codigoDe(b), masNuevo: true });
    if (!salida.has(b.id)) salida.set(b.id, { codigo: codigoDe(a), masNuevo: false });
  }));
  return salida;
}
