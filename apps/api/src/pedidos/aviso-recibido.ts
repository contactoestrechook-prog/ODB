// «RECIBIMOS TU PEDIDO» por WhatsApp al que compra en la web o en la app (Leandro, 11/12/2026:
// «el pedido tiene que entrar directamente cuando el cliente hace un pedido en carrito de
// compras… tiene que entrar directamente en el sistema de ODB de preparar pedidos… hay que
// contactar al cliente por WhatsApp»).
//
// El pedido entra a Pedidos como siempre (crearDesdeApp); acá sale, por la línea general, el
// mensaje al cliente con lo que pidió, el total y cómo sigue. Después le llegan los de siempre
// («listo», «salió», «entregado»: notificarWhatsApp).
//
// Horario: de 8 a 22 y nunca un domingo (regla de Leandro para todo lo que mandamos). Lo que
// entra fuera de horario sale en la primera vuelta del horario siguiente (vueltaDeRecibidos en
// AvisosPedidosService), siempre que el pedido siga sin estar listo: si ya está listo, el
// «listo» lo dice todo y el «recibimos» llegaría tarde.
import { Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { enviarTextoWhatsapp } from '../comun/whatsapp';
import { hayWhatsapp } from '../comun/lineas';
import { horaAR } from '../reemplazos/reemplazos';

/** El renglón del historial del pedido: ya le llegó el «recibimos». */
export const EVENTO_RECIBIDO = 'recibido_cliente';
/** Mientras el pedido está en uno de estos, el «recibimos» todavía tiene sentido. */
export const ESTADOS_PARA_RECIBIDO = ['recibido', 'pagado', 'en_preparacion'];
/** Hasta cuánto después de entrar sale todavía (del sábado a las 22 al lunes a las 8 pasan 34 h). */
export const HORAS_PARA_RECIBIDO = 36;
/** Los pedidos de antes de esto no reciben nada: no se le escribe de golpe a quien compró ayer. */
export const RECIBIDO_DESDE = '2026-12-11T12:00:00-03:00';
/** Lo que acaba de entrar lo manda crearDesdeApp; la vuelta toma lo que quedó, pasados 2 minutos. */
export const MINUTOS_ANTES_DE_LA_VUELTA = 2;

const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** El día de la semana en Buenos Aires (0 = domingo). */
export function diaAR(ahora = new Date()): number {
  return DIAS[ahora.toLocaleString('en-US', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' })] ?? ahora.getDay();
}

/** De 8 a 22, de lunes a sábado (Leandro: «no le hables nunca a nadie fuera de 8 a 22» y «domingo no se le manda mensaje a nadie»). */
export function puedeEscribirAlCliente(ahora = new Date()): boolean {
  const h = horaAR(ahora);
  return diaAR(ahora) !== 0 && h >= 8 && h < 22;
}

export type PedidoParaRecibido = {
  id: string;
  estado: string;
  canal: string | null;
  origen: string | null;
  total: number | string | null;
  qr_retiro: string | null;
  destino_direccion: string | null;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
  creado_en: string;
  cliente?: { nombre?: string | null; telefono?: string | null } | null;
  items?: { cantidad: number | string; precio_unitario: number | string | null; producto?: { nombre?: string | null; vendido_por_peso?: boolean | null } | null }[] | null;
};

const plata = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const cantidadLegible = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 3 }));

/** «Martín» de «martín pérez»; nada si no hay un nombre que se pueda decir. */
export function primerNombre(...candidatos: (string | null | undefined)[]): string | null {
  for (const c of candidatos) {
    const palabra = String(c ?? '').trim().split(/\s+/)[0] ?? '';
    // un nombre: letras (con tildes), sin números ni signos raros, de 2 a 20
    if (/^[\p{L}][\p{L}'’-]{1,19}$/u.test(palabra)) return palabra.charAt(0).toLocaleUpperCase('es-AR') + palabra.slice(1).toLocaleLowerCase('es-AR');
  }
  return null;
}

/** El renglón de un producto: «2 × Fernet Branca 750 ml · $24.000» o «0,5 kg de Jamón crudo · $9.800». */
export function renglonRecibido(i: NonNullable<PedidoParaRecibido['items']>[number]): string {
  const cant = Number(i.cantidad) || 0;
  const nombre = String(i.producto?.nombre ?? 'Producto').trim();
  const importe = Number(i.precio_unitario) * cant;
  const que = i.producto?.vendido_por_peso ? `${cantidadLegible(cant)} kg de ${nombre}` : `${cantidadLegible(cant)} × ${nombre}`;
  return Number.isFinite(importe) && importe > 0 ? `${que} · ${plata(importe)}` : que;
}

/**
 * El mensaje. Corto: el código, lo que pidió, el total y cómo sigue. Sin costo de envío
 * (en ODB ningún pedido lleva costo de entrega: odb-envio-sin-cargo) y sin pedirle nada.
 */
export function textoRecibido(p: PedidoParaRecibido): string {
  const nombre = primerNombre(p.contacto_nombre, p.cliente?.nombre);
  const codigo = p.qr_retiro ? ` ${p.qr_retiro}` : '';
  const donde = p.origen === 'app' ? 'la app' : 'la web';
  const renglones = (p.items ?? []).map(renglonRecibido);
  const total = Number(p.total);
  const domicilio = p.canal === 'domicilio';
  const sigue = domicilio
    ? `Va a ${String(p.destino_direccion ?? '').trim() || 'la dirección que dejaste'}. Te escribimos por acá cuando salga.`
    : 'Lo retirás en Saint Thomas (Av. Mariano Castex 3601, Canning), sin bajarte del auto. Te escribimos por acá cuando esté listo.';
  return [
    `Hola${nombre ? ` ${nombre}` : ''}, recibimos tu pedido${codigo} en ${donde} de O.D.B.`,
    '',
    ...renglones,
    ...(Number.isFinite(total) && total > 0 ? [`Total: ${plata(total)}`] : []),
    '',
    sigue,
    '¿Querés cambiar o sumar algo? Respondé este mensaje.',
  ].join('\n');
}

const COLUMNAS = `id, estado, canal, origen, total, qr_retiro, destino_direccion, contacto_nombre, contacto_telefono, creado_en,
  cliente:clientes(nombre, telefono),
  items:pedidos_items(cantidad, precio_unitario, producto:productos(nombre, vendido_por_peso))`;

export type ResultadoRecibido = 'enviado' | 'fuera_de_horario' | 'ya' | 'no_corresponde' | 'no_salio';

/** ¿Ya le llegó el «recibimos» a este pedido? */
export async function yaSeLeAvisoRecibido(db: SupabaseClient, pedidoId: string): Promise<boolean> {
  const { count, error } = await db.from('pedidos_historial').select('id', { count: 'exact', head: true })
    .eq('pedido_id', pedidoId).eq('evento', EVENTO_RECIBIDO);
  // si no se puede mirar, NO se manda: mejor un mensaje menos que uno repetido
  return !!error || (count ?? 0) > 0;
}

/**
 * Manda el «recibimos» de un pedido de la web o la app, si corresponde. Nunca tira: si no sale,
 * queda en el registro y la vuelta lo vuelve a intentar mientras el pedido siga sin estar listo.
 * Solo en producción (ODB_AVISOS_PEDIDOS=1), como los avisos a administración: una máquina de
 * desarrollo no le escribe a clientes reales.
 */
export async function avisarRecibido(db: SupabaseClient, pedidoId: string, log: Logger, ahora = new Date()): Promise<ResultadoRecibido> {
  try {
    if (process.env.ODB_AVISOS_PEDIDOS !== '1' || !hayWhatsapp()) return 'no_corresponde';
    if (!puedeEscribirAlCliente(ahora)) return 'fuera_de_horario';
    const { data, error } = await db.from('pedidos').select(COLUMNAS).eq('id', pedidoId).maybeSingle();
    if (error || !data) return 'no_corresponde';
    const p = data as unknown as PedidoParaRecibido;
    if (!esParaRecibido(p, ahora)) return 'no_corresponde';
    const telefono = p.contacto_telefono || p.cliente?.telefono;
    if (!telefono) return 'no_corresponde';
    if (await yaSeLeAvisoRecibido(db, pedidoId)) return 'ya';
    const texto = textoRecibido(p);
    const r = await enviarTextoWhatsapp(db, String(telefono), texto, 'aviso-cliente-recibido');
    if (!r.enviado) {
      // incierto (se cortó la espera): puede haber salido. Se anota igual para no repetirlo.
      if (r.incierto) await anotarRecibido(db, pedidoId, { telefono: String(telefono), incierto: true });
      log.warn(`«recibimos tu pedido» de ${p.qr_retiro ?? pedidoId} no salió: ${r.motivo ?? 'sin motivo'}`);
      return 'no_salio';
    }
    await anotarRecibido(db, pedidoId, { telefono: String(telefono), mensaje_id: r.id ?? null });
    log.log(`«recibimos tu pedido» de ${p.qr_retiro ?? pedidoId} enviado al cliente`);
    return 'enviado';
  } catch (e) {
    log.error(`«recibimos tu pedido» de ${pedidoId}: ${e instanceof Error ? e.message : e}`);
    return 'no_salio';
  }
}

/** Web o app, todavía sin estar listo, de después de que esto existe y de las últimas 36 h. */
export function esParaRecibido(p: Pick<PedidoParaRecibido, 'origen' | 'estado' | 'creado_en'>, ahora = new Date()): boolean {
  if (p.origen !== 'web' && p.origen !== 'app') return false;
  if (!ESTADOS_PARA_RECIBIDO.includes(p.estado)) return false;
  const creado = new Date(p.creado_en).getTime();
  if (!Number.isFinite(creado) || creado < new Date(RECIBIDO_DESDE).getTime()) return false;
  return ahora.getTime() - creado <= HORAS_PARA_RECIBIDO * 3_600_000;
}

async function anotarRecibido(db: SupabaseClient, pedidoId: string, detalle: Record<string, unknown>) {
  const { data: p } = await db.from('pedidos').select('estado').eq('id', pedidoId).maybeSingle();
  await db.from('pedidos_historial').insert({
    pedido_id: pedidoId, evento: EVENTO_RECIBIDO, estado_antes: (p as any)?.estado ?? null, estado_despues: (p as any)?.estado ?? null, detalle,
  }).then(() => null, () => null);
}

/** La línea del historial del pedido. */
export function lineaDeRecibido(detalle: { incierto?: boolean } | null | undefined): string {
  return detalle?.incierto
    ? 'Se le mandó al cliente por WhatsApp «Recibimos tu pedido» (no se pudo confirmar que salió)'
    : 'Le llegó al cliente por WhatsApp «Recibimos tu pedido»';
}

/** Los pedidos de la web y la app que todavía esperan el «recibimos» (para la vuelta). */
export async function pendientesDeRecibido(db: SupabaseClient, ahora = new Date()): Promise<string[]> {
  const desde = new Date(Math.max(ahora.getTime() - HORAS_PARA_RECIBIDO * 3_600_000, new Date(RECIBIDO_DESDE).getTime())).toISOString();
  const hasta = new Date(ahora.getTime() - MINUTOS_ANTES_DE_LA_VUELTA * 60_000).toISOString();
  const { data, error } = await db.from('pedidos').select('id')
    .in('origen', ['web', 'app']).in('estado', ESTADOS_PARA_RECIBIDO)
    .gte('creado_en', desde).lte('creado_en', hasta)
    .order('creado_en').limit(20);
  if (error || !data?.length) return [];
  const ids = (data as any[]).map((p) => String(p.id));
  const { data: avisados } = await db.from('pedidos_historial').select('pedido_id').eq('evento', EVENTO_RECIBIDO).in('pedido_id', ids);
  const ya = new Set(((avisados ?? []) as any[]).map((h) => String(h.pedido_id)));
  return ids.filter((id) => !ya.has(id));
}
