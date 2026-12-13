// Los textos de los avisos al teléfono de administración (regla de Leandro,
// 3/10/2026: "las confirmaciones salen al teléfono de administración"). Todo se
// arma en el momento de mandarlo, con el pedido ya grabado entero (renglones,
// total, dirección), no en el trigger.
//
// Cada aviso empieza con un encabezado fijo ("PEDIDO NUEVO · PICKUP-…"): así se
// distingue de los otros avisos del chat (pagos, consultas) y es lo que se busca
// antes de reintentar, para no mandarlo dos veces.

import { cuandoLegible } from '../comun/cuando';
import { sinRestosDeMarcado } from '../comun/texto-limpio';
import { fichaParaQuienArma } from '../pedidos/ficha-armado';
import { medioConDescuento, textoDelCobro, totalSegunMedio } from '../pedidos/cobro-contado';

// pedido_asignado es el único que NO va a administración: va al celular de quien
// lo arma (16/11/2026, ver textoDeAsignado)
export type TipoAviso = 'pedido_nuevo' | 'pedido_cancelado' | 'pedido_pagado' | 'pedido_sin_cargar' | 'pedido_sin_tomar' | 'pedido_asignado' | 'cambios_respondidos' | 'armado_sacado'
  // entre quien arma y la caja (21/11/2026): devolvió el pedido, pregunta, respuesta
  | 'armado_devuelto' | 'consulta_armado' | 'respuesta_armado';
/**
 * Los que van al celular de UNA persona del equipo (detalle.usuario_id), no a
 * administración (ver telefonoDeQuienArma): a quien arma, o a quien se lo asignó.
 */
export const A_QUIEN_ARMA: readonly TipoAviso[] = ['pedido_asignado', 'cambios_respondidos', 'armado_sacado', 'armado_devuelto', 'consulta_armado', 'respuesta_armado'];
/** De esos, los que traen el texto ya armado en detalle.texto. */
export const CON_TEXTO_ARMADO: readonly TipoAviso[] = ['cambios_respondidos', 'armado_devuelto', 'consulta_armado', 'respuesta_armado'];

export type PedidoParaAviso = {
  id: string;
  qr_retiro: string | null;
  canal: string;
  estado: string;
  total: number;
  creado_en: string;
  notas: string | null;
  destino_direccion: string | null;
  entrega_fecha: string | null;
  entrega_franja: string | null;
  pagado_en: string | null;
  /** cómo dijo que paga (efectivo, tarjeta, transferencia, cuenta_corriente…), si lo dijo */
  forma_pago?: string | null;
  /** el total pagando en efectivo o transferencia, con el descuento (null si no hay): 5/12/2026 */
  totalContado?: number | null;
  cliente: { nombre: string | null; telefono: string | null } | null;
  /** lo que dejó quien compró sin cuenta en la web o la app (6/10/2026) */
  contacto?: { nombre: string | null; telefono: string | null } | null;
  /** por dónde entró, si el pedido lo tiene grabado (web/app se distinguen recién desde el 6/10/2026) */
  origen?: string | null;
  /** quién lo tomó en el panel ("Lo tomo") */
  tomadoPor?: string | null;
  /** el teléfono real del cliente (si el chat es un @lid de WhatsApp) */
  telefonoReal: string | null;
  items: { nombre: string; cantidad: number; precio_unitario: number }[];
  /** lo confirmó el bot de WhatsApp (tiene cotización del bot) */
  esDelBot: boolean;
  /**
   * el bot lo confirmó por el comprobante de una transferencia: lo que quedó en
   * bot_cotizaciones.confirmacion («comprobante: $285.390»). null si no.
   */
  confirmadoPorComprobante?: string | null;
  /**
   * Con más de una línea de WhatsApp de clientes, a cuál escribió el cliente
   * («Línea local (11 5555-1234)», 6/10/2026). Vacío con una sola línea: el
   * aviso sale igual que siempre.
   */
  lineaWhatsapp?: string | null;
};

/** El renglón «WhatsApp: Línea local (11 5555-1234)» de los avisos; null si hay una sola línea. */
const renglonDeLinea = (etiqueta?: string | null) => (etiqueta?.trim() ? `WhatsApp: ${etiqueta.trim()}` : null);

const ZONA = 'America/Argentina/Buenos_Aires';
const pesos = (n: number) => Math.round(Number(n) || 0).toLocaleString('es-AR');
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA });
const diaBA = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(d);

/** "a las 10:10" si fue hoy; "ayer a las 23:50" o "el vie 2/10 a las 18:51" si no. */
export function cuandoFue(iso: string, ahora = new Date()): string {
  const d = new Date(iso);
  if (diaBA(d) === diaBA(ahora)) return `a las ${hora(iso)}`;
  if (diaBA(d) === diaBA(new Date(ahora.getTime() - 86400_000))) return `ayer a las ${hora(iso)}`;
  const semana = d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: ZONA }).replace(/[.,]/g, '');
  const [, mes, dia] = diaBA(d).split('-').map(Number);
  return `el ${semana} ${dia}/${mes} a las ${hora(iso)}`;
}

/** Por dónde entró: el canal solo no alcanza ('web' es PedidosYa o Tiendanube). */
export function origenDelPedido(p: Pick<PedidoParaAviso, 'qr_retiro' | 'canal' | 'esDelBot'> & { origen?: string | null }): 'bot' | 'pedidosya' | 'tiendanube' | 'panel' | 'web' | 'app' | 'tienda' | 'otro' {
  const qr = String(p.qr_retiro ?? '');
  // pasado a pedido desde la charla en el panel (14/11/2026): tiene fila en
  // bot_cotizaciones, pero lo cargó una persona. Lo mismo el «Nuevo pedido» con celular
  // (origen 'panel', 11/12/2026): queda enlazado a su WhatsApp y no lo cerró el bot.
  if (p.origen === 'charla' || p.origen === 'presupuesto' || p.origen === 'panel') return 'panel';
  if (p.esDelBot) return 'bot';
  if (p.origen === 'web' || p.origen === 'app') return p.origen;
  if (qr.startsWith('PY-')) return 'pedidosya';
  if (qr.startsWith('TN-')) return 'tiendanube';
  if (qr.startsWith('WA-') || p.canal === 'whatsapp') return 'panel';
  // sin origen grabado (pedidos de antes del 6/10/2026) no se sabe si fue la web o la app
  if (/^(PICKUP|DOM)-/.test(qr)) return 'tienda';
  return 'otro';
}

const NOMBRE_ORIGEN: Record<ReturnType<typeof origenDelPedido>, string> = {
  bot: 'el WhatsApp de la casa (bot)',
  pedidosya: 'PedidosYa',
  tiendanube: 'Tiendanube',
  panel: 'el panel (pedido por WhatsApp cargado a mano)',
  web: 'la tienda web',
  app: 'la app',
  tienda: 'la tienda web o la app',
  otro: 'otro canal',
};

/** "5491135901236" → "+54 9 11 3590-1236". Un @lid (14 dígitos o más) no es un teléfono: null. */
export function telefonoLegible(numero: string | null | undefined): string | null {
  const d = String(numero ?? '').replace(/\D/g, '');
  if (!d || d.length >= 14) return null;
  const m = d.match(/^549(11|\d{3})(\d{3,4})(\d{4})$/);
  return m ? `+54 9 ${m[1]} ${m[2]}-${m[3]}` : `+${d}`;
}

export function codigoDe(p: Pick<PedidoParaAviso, 'qr_retiro' | 'id'>): string {
  return p.qr_retiro || p.id.slice(0, 8).toUpperCase();
}

const TITULOS: Record<TipoAviso, string> = {
  pedido_nuevo: 'PEDIDO NUEVO',
  pedido_cancelado: 'PEDIDO CANCELADO',
  pedido_pagado: 'PEDIDO PAGADO',
  pedido_sin_cargar: 'PEDIDO CONFIRMADO SIN CARGAR',
  pedido_sin_tomar: 'PEDIDO SIN TOMAR',
  pedido_asignado: 'PEDIDO PARA ARMAR',
  // el cliente contestó los «Tengo parecido» (20/11/2026): el texto lo arma reemplazos.ts
  cambios_respondidos: 'CAMBIOS CONFIRMADOS',
  // al que le sacan un pedido que ya le había llegado (20/11/2026, ver textoDeSacado)
  armado_sacado: 'YA NO LO ARMÁS',
  // quien arma devolvió el pedido, pregunta algo, o la caja le contesta (21/11/2026)
  armado_devuelto: 'DEVOLVIERON EL PEDIDO',
  consulta_armado: 'CONSULTA DEL ARMADO',
  respuesta_armado: 'TE CONTESTARON',
};

/** El link al pedido en el panel: tocándolo desde el WhatsApp se abre con el botón "Lo tomo". */
export function linkDelPedido(id: string): string {
  return `${(process.env.ADMIN_URL ?? 'https://odb-admin-production.up.railway.app').replace(/\/$/, '')}/pedidos?pedido=${id}`;
}

/** El encabezado fijo con que empieza cada aviso ("PEDIDO NUEVO · PICKUP-…"). */
export function encabezado(tipo: TipoAviso, referencia: string): string {
  return `${TITULOS[tipo]} · ${referencia}`;
}

function clienteDe(p: PedidoParaAviso): string {
  const tel = telefonoLegible(p.telefonoReal) ?? telefonoLegible(p.cliente?.telefono) ?? telefonoLegible(p.contacto?.telefono);
  return [p.cliente?.nombre?.trim() || p.contacto?.nombre?.trim(), tel].filter(Boolean).join(' · ');
}

function renglonesDe(p: PedidoParaAviso): string[] {
  return p.items.length
    ? p.items.map((i) => `• ${Number(i.cantidad).toLocaleString('es-AR', { maximumFractionDigits: 3 })} × ${i.nombre} — $${pesos(Number(i.cantidad) * Number(i.precio_unitario))}`)
    : ['• (sin productos cargados: revisar el pedido)'];
}

/** Cómo se entrega, según por dónde entró. */
function entregaDe(p: PedidoParaAviso): string {
  const origen = origenDelPedido(p);
  const cuando = cuandoLegible(p.entrega_fecha, p.entrega_franja);
  if (origen === 'pedidosya') return 'Lo retira el repartidor de PedidosYa.';
  if (origen === 'tiendanube') return 'Pedido de Tiendanube: la entrega figura en Tiendanube.';
  if (p.canal === 'domicilio') return `Envío a ${p.destino_direccion?.trim() || 'DIRECCIÓN SIN CARGAR (revisar)'}${cuando ? `, ${cuando}` : ''}.`;
  return `Retiro en la sucursal Saint Thomas${cuando ? `, ${cuando}` : ', sin día pedido (lo antes posible)'}.`;
}

/** Cómo se cobra: solo el bot pacta "se abona al retirar"; la web y la app pueden estar pagando por Mercado Pago. */
function cobroDe(p: PedidoParaAviso): string {
  const origen = origenDelPedido(p);
  if (p.pagado_en) return 'Ya está pagado.';
  // EL QUE YA TRANSFIRIÓ NO PAGA DOS VECES (5/10/2026, revisión): el pedido que
  // confirmó el comprobante decía «Se cobra al retirar» y la nota «se cobra
  // $285.390»; el cajero le volvía a cobrar a Pablo, que ya había transferido.
  const comprobante = /^comprobante:\s*(\$\s?[\d.,]+)/i.exec(String(p.confirmadoPorComprobante ?? ''));
  if (origen === 'bot' && comprobante) {
    const momento = p.canal === 'domicilio' ? 'recibir' : 'retirar';
    return `YA TRANSFIRIÓ ${comprobante[1]} por WhatsApp (a confirmar por administración): si está acreditada NO se cobra nada al ${momento}; si no, se cobran ${comprobante[1]}.`;
  }
  if (origen === 'pedidosya') return 'Lo cobra PedidosYa.';
  if (origen === 'tiendanube') return 'El pago figura en Tiendanube: revisalo antes de cobrar.';
  if (origen === 'bot' || origen === 'panel') return `Se cobra al ${p.canal === 'domicilio' ? 'recibir' : 'retirar'}.`;
  return 'Todavía no figura pagado: puede estar pagándolo por Mercado Pago. Antes de cobrar, mirá el pedido en el panel.';
}

/**
 * EL PEDIDO EN EFECTIVO O POR TRANSFERENCIA, CON EL DESCUENTO (Leandro, 5/12/2026: el aviso de
 * DOM-89B2B4B0C7C1 decía «Total: $176.100» y la clienta había transferido $158.490, lo que le
 * cotizó el bot). «Por transferencia se cobran $158.490 (con el 10% de descuento; con tarjeta,
 * $176.100).» null si no dijo efectivo ni transferencia, ya pagó o no hay descuento.
 */
export function lineaDelCobroContado(p: Pick<PedidoParaAviso, 'total' | 'totalContado' | 'forma_pago' | 'pagado_en' | 'qr_retiro'>): string | null {
  if (p.pagado_en || String(p.qr_retiro ?? '').startsWith('PY-') || !medioConDescuento(p.forma_pago)) return null;
  const cobra = totalSegunMedio(p.total, p.totalContado, p.forma_pago);
  if (cobra >= Math.round(Number(p.total) || 0)) return null;
  const medio = String(p.forma_pago).trim().toLowerCase() === 'efectivo' ? 'En efectivo' : 'Por transferencia';
  return `${medio} se cobran ${textoDelCobro(p.total, p.totalContado, p.forma_pago)}.`;
}

/** El aviso de un pedido nuevo. Con `conRenglones`, también los productos (cuando no va la tarjeta). */
export function textoDelAviso(p: PedidoParaAviso, opciones: { conRenglones: boolean; ahora?: Date; antesSinCargar?: boolean }): string {
  const cliente = clienteDe(p);
  return [
    encabezado('pedido_nuevo', codigoDe(p)),
    // el mismo pedido ya había llegado como PEDIDO CONFIRMADO SIN CARGAR: que no lo carguen dos veces
    opciones.antesSinCargar ? 'Es el pedido que antes llegó como CONFIRMADO SIN CARGAR: ya quedó cargado, NO lo carguen a mano.' : null,
    `Entró por ${NOMBRE_ORIGEN[origenDelPedido(p)]} ${cuandoFue(p.creado_en, opciones.ahora)}.`,
    renglonDeLinea(p.lineaWhatsapp),
    entregaDe(p),
    `Cliente: ${cliente || 'sin datos (compra sin cuenta)'}`,
    ...(opciones.conRenglones ? renglonesDe(p) : []),
    `Total: $${pesos(p.total)}. ${cobroDe(p)}`,
    // en efectivo o por transferencia, lo que se cobra con el descuento (5/12/2026)
    lineaDelCobroContado(p),
    // sin restos de marcado (21/10/2026): la sintaxis del bot no llega a administración
    sinRestosDeMarcado(p.notas) ? `Notas: ${sinRestosDeMarcado(p.notas).slice(0, 300)}` : null,
    // quién lo recibe queda anotado (6/10/2026): el link abre el pedido en el panel con "Lo tomo"
    `Tomalo acá: ${linkDelPedido(p.id)}`,
  ].filter(Boolean).join('\n');
}

/** La pantalla donde quien arma ve sus pedidos, con el lugar de cada producto. */
export function linkDelSalon(): string {
  return `${(process.env.ADMIN_URL ?? 'https://odb-admin-production.up.railway.app').replace(/\/$/, '')}/salon`;
}

/**
 * AL QUE LE SACAN UN PEDIDO (Leandro, 20/11/2026: «le designé el pedido a Alexis
 * y me equivoqué… lo cambié pero a él no le llegó una alerta de que ese pedido
 * fue reasignado a otro compañero; le quedaron los dos pedidos para armar»).
 * Sale solo si a esa persona ya le había llegado el PEDIDO PARA ARMAR (la base
 * lo encola: db/migracion-armado-sacado.sql). Motivo: se lo pasaron a otra
 * persona o el pedido se canceló.
 */
export function textoDeSacado(p: PedidoParaAviso, opciones: { nombre?: string | null; motivo?: string | null; nuevoNombre?: string | null }): string {
  const nombre = String(opciones.nombre ?? '').trim().split(/\s+/)[0];
  const nuevo = String(opciones.nuevoNombre ?? '').trim().split(/\s+/).slice(0, 2).join(' ');
  const cancelado = opciones.motivo === 'cancelado' || p.estado === 'cancelado';
  const a = nombre ? `${nombre}, ` : '';
  const queda = cancelado || !nuevo;
  return [
    encabezado('armado_sacado', codigoDe(p)),
    cancelado
      ? `${a}este pedido se canceló: no lo armes.`
      : nuevo ? `${a}este pedido ahora lo arma ${nuevo}: no lo armes.` : `${a}este pedido ya no está a tu nombre: no lo armes.`,
    queda
      ? 'Si ya juntaste algo, devolvelo a la góndola.'
      : `Si ya juntaste algo, dáselo a ${nuevo} o devolvelo a la góndola.`,
    clienteDe(p) ? `Era de: ${clienteDe(p)}` : null,
  ].filter(Boolean).join('\n');
}

/**
 * CADA PEDIDO, AL CELULAR DE QUIEN LO ARMA (Leandro, 16/11/2026). Sale cuando
 * en la caja se le asigna: qué lleva y cómo se entrega, sin precios (no cobra).
 * Con `conRenglones`, también los productos (cuando no va la tarjeta).
 */
export function textoDeAsignado(p: PedidoParaAviso, opciones: { nombre?: string | null; conRenglones: boolean }): string {
  const nombre = String(opciones.nombre ?? '').trim().split(/\s+/)[0];
  const renglones = p.items.length
    ? p.items.map((i) => `• ${Number(i.cantidad).toLocaleString('es-AR', { maximumFractionDigits: 3 })} × ${i.nombre}`)
    : ['• (sin productos cargados: revisá el pedido en el sistema)'];
  // quién retira, el pago y la nota sin repetir (Leandro, 5/12/2026: «tiene que decir quién retira, la
  // forma de pago y el domicilio… si ya está pago o la forma de pago»; pedidos/ficha-armado.ts)
  const ficha = fichaParaQuienArma({
    ...p, cliente: p.cliente ? { nombre: p.cliente.nombre, telefono: p.telefonoReal || p.cliente.telefono } : null,
    contacto_nombre: p.contacto?.nombre ?? null, contacto_telefono: p.contacto?.telefono ?? null,
  });
  return [
    encabezado('pedido_asignado', codigoDe(p)),
    `${nombre ? `${nombre}, te` : 'Te'} asignaron este pedido para armar.`,
    entregaDe(p),
    `${ficha.rotuloQuien}: ${ficha.quien}${ficha.telefono ? ` · ${ficha.telefono}` : ''}`,
    // el cliente como figura en su ficha, si quien retira es otro nombre (13/12/2026)
    ficha.cliente ? `Cliente: ${ficha.cliente}` : null,
    `Pago: ${ficha.pago}`,
    ...(opciones.conRenglones ? renglones : []),
    ficha.notas ? `Notas: ${ficha.notas.slice(0, 300)}` : null,
    `Lo ves en el sistema, con dónde está cada producto: ${linkDelSalon()}`,
  ].filter(Boolean).join('\n');
}

// ENTRE QUIEN ARMA Y LA CAJA (Juan Pablo, 20/11/2026: «si tienen que devolver un
// pedido… si le tienen que hacer una consulta a la persona que se los asignó,
// todo eso tiene que estar previsto desde la app»). Los tres textos se arman al
// encolar el aviso (van en detalle.texto) y salen al celular de UNA persona.
const primerNombre = (n?: string | null) => String(n ?? '').trim().split(/\s+/)[0];
const cita = (t: string) => `«${t.replace(/\s+/g, ' ').trim().slice(0, 400)}»`;

/** A quien se lo asignó: quien arma dijo «No lo puedo armar». */
export function textoDeDevuelto(p: Pick<PedidoParaAviso, 'id' | 'qr_retiro'>, o: { para?: string | null; de?: string | null; motivo: string; enCarro: number }): string {
  const de = primerNombre(o.de) || 'Quien lo armaba';
  return [
    encabezado('armado_devuelto', codigoDe(p)),
    `${primerNombre(o.para) ? `${primerNombre(o.para)}, ` : ''}${de} no lo puede armar: ${cita(o.motivo)}.`,
    o.enCarro > 0 ? 'Lo que ya cargó quedó en el carro: el que siga lo ve hecho.' : null,
    `Asignáselo a otra persona: ${linkDelPedido(p.id)}`,
  ].filter(Boolean).join('\n');
}

/** A quien se lo asignó: lo que pregunta quien arma (todo lo que todavía no vio). */
export function textoDeConsulta(p: Pick<PedidoParaAviso, 'id' | 'qr_retiro'>, o: { para?: string | null; de?: string | null; mensajes: string[] }): string {
  const de = primerNombre(o.de) || 'Quien lo arma';
  return [
    encabezado('consulta_armado', codigoDe(p)),
    `${primerNombre(o.para) ? `${primerNombre(o.para)}, ` : ''}${de} pregunta mientras arma:`,
    ...o.mensajes.slice(-4).map(cita),
    `Contestale acá: ${linkDelPedido(p.id)}`,
  ].join('\n');
}

/** A quien arma: lo que le contestó la caja. */
export function textoDeRespuesta(p: Pick<PedidoParaAviso, 'id' | 'qr_retiro'>, o: { para?: string | null; de?: string | null; mensajes: string[] }): string {
  const de = primerNombre(o.de) || 'La caja';
  return [
    encabezado('respuesta_armado', codigoDe(p)),
    `${primerNombre(o.para) ? `${primerNombre(o.para)}, ` : ''}${de} te escribió:`,
    ...o.mensajes.slice(-4).map(cita),
    `Seguí armando acá: ${linkDelSalon()}`,
  ].join('\n');
}

/** A los 15 minutos (de horario de atención) nadie lo tomó: UN reclamo, nunca más. */
export function textoDeSinTomar(p: PedidoParaAviso, ahora = new Date()): string {
  const minutos = Math.max(1, Math.round((ahora.getTime() - Date.parse(p.creado_en)) / 60000));
  const hace = minutos < 90 ? `hace ${minutos} min` : `hace ${Math.round(minutos / 60)} h`;
  return [
    encabezado('pedido_sin_tomar', codigoDe(p)),
    `Entró ${cuandoFue(p.creado_en, ahora)} (${hace}) y nadie lo tomó todavía.`,
    renglonDeLinea(p.lineaWhatsapp),
    entregaDe(p),
    clienteDe(p) ? `Cliente: ${clienteDe(p)}` : null,
    `Total: $${pesos(p.total)}.`,
    `Tomalo acá: ${linkDelPedido(p.id)}`,
  ].filter(Boolean).join('\n');
}

export function textoDeCancelado(p: PedidoParaAviso): string {
  return [
    encabezado('pedido_cancelado', codigoDe(p)),
    'El pedido se canceló: no lo preparen. Si ya está armado, desármenlo (el sistema ya devolvió el stock).',
    `Era: ${p.items.map((i) => `${Number(i.cantidad).toLocaleString('es-AR', { maximumFractionDigits: 3 })} × ${i.nombre}`).join(', ') || 'sin productos'} — $${pesos(p.total)}.`,
    clienteDe(p) ? `Cliente: ${clienteDe(p)}` : null,
  ].filter(Boolean).join('\n');
}

export function textoDePagado(p: PedidoParaAviso): string {
  return [
    encabezado('pedido_pagado', codigoDe(p)),
    `Se pagó ${p.pagado_en ? cuandoFue(p.pagado_en) : ''} por Mercado Pago: no hay que cobrarlo al ${p.canal === 'domicilio' ? 'recibir' : 'retirar'}.`.replace(/\s{2,}/g, ' '),
    `Total: $${pesos(p.total)}.`,
  ].join('\n');
}

export type SinCargar = { telefono: string; telefonoReal: string | null; nombre?: string | null; nota: string; resumen: string | null; aviso?: string | null; lineaWhatsapp?: string | null };

/** El cliente confirmó por WhatsApp y el pedido no se pudo cargar: hay que cargarlo a mano. */
export function textoDeSinCargar(s: SinCargar): string {
  // sin teléfono conocido, el nombre (1/12/2026: iba el número interno del chat). Si tampoco hay
  // nombre, ese número tal como lo muestra RESPONDE: es lo único que sirve para encontrar la charla
  const tel = telefonoLegible(s.telefonoReal) ?? telefonoLegible(s.telefono)
    ?? (s.nombre?.trim() || `chat +${String(s.telefono).replace(/\D/g, '')}`);
  // el encabezado lleva un número propio de cada aviso: con el teléfono solo,
  // el reintento de un segundo pedido sin cargar del mismo chat encontraba el primero
  const numero = s.aviso ? ` · #${s.aviso.replace(/-/g, '').slice(0, 6).toUpperCase()}` : '';
  return [
    encabezado('pedido_sin_cargar', `${tel}${numero}`),
    'El cliente confirmó un pedido por WhatsApp y el sistema NO lo pudo cargar. Hay que cargarlo a mano y confirmarle por el chat.',
    renglonDeLinea(s.lineaWhatsapp),
    s.nombre?.trim() ? `Cliente: ${s.nombre.trim()}` : null,
    s.resumen ? `Lo último que se le cotizó:\n${s.resumen.replace(/\n?¿Lo confirmo\?\s*$/i, '').trim()}` : null,
    `Detalle: ${s.nota.slice(0, 600)}`,
  ].filter(Boolean).join('\n');
}

/** Espera antes del próximo intento: 15 s, 30 s, 1, 2, 4, 8 min y después cada 10 min. */
export function esperaParaReintentar(intentos: number): number {
  return Math.min(15_000 * 2 ** Math.max(0, intentos - 1), 10 * 60_000);
}

/** Espera antes de volver a intentar avisarles a los dueños: 1, 2, 4… hasta 30 min. */
export function esperaParaEscalar(intentos: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, intentos), 30 * 60_000);
}

/** El id largo de un mensaje propio ("true_549…@c.us_3EB0…"), para preguntarle a WhatsApp si llegó. */
export function idLargoDeMensaje(chatId: string, id: string): string {
  const s = String(id ?? '');
  return s.includes('_') ? s : `true_${chatId}_${s}`;
}

/** El ack de WhatsApp: 2 (DEVICE) o más es que llegó al teléfono. -1 es error. */
export const LLEGO = (ack: number | null | undefined) => Number(ack) >= 2;

/** Minutos sin salir antes de avisar a los dueños, y sin llegar al teléfono. */
export const MINUTOS_SIN_SALIR = 3;
export const MINUTOS_SIN_LLEGAR = 15;

/** Teléfonos de prueba: el simulador del panel ("Probar el bot") usa 11 + 8 dígitos. */
export const esTelefonoDePrueba = (telefono: string | null | undefined) => /^11\d{8}$/.test(String(telefono ?? ''));
