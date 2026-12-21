// UNA sola regla para "¿el bot tiene que callar en esta charla?", usada por
// el camino de texto (charla) y por el de archivos (webhook). Hoy (2026-09-08)
// el camino de archivos mandaba "Recibí tu archivo…" con la línea apagada y
// pisaba la pausa de la persona con una derivación que vencía a las 4 h.
export type EstadoLinea = { bot_activo?: boolean | null } | null | undefined;
export type EstadoCharla = { bot_activo?: boolean | null; atendida_por?: string | null; derivada_motivo?: string | null } | null | undefined;

export function atiendeUnaPersona(conv: EstadoCharla): boolean {
  if (!conv || conv.bot_activo !== false) return false;
  // «Pausado desde RESPONDE» (3/12/2026): el «Vos» de la app ya no se pregunta en cada mensaje,
  // llega como un aviso y queda acá (un solo interruptor, el de ODB)
  return !!conv.atendida_por || /^(Pausado desde (la bandeja|RESPONDE)|Atendida desde el (tel[eé]fono|panel))/i.test(String(conv.derivada_motivo ?? ''));
}

export function motivoDeSilencio(linea: EstadoLinea, conv: EstadoCharla, esBancoDePruebas = false): string | null {
  if (linea?.bot_activo === false && !esBancoDePruebas) return 'bot apagado en toda la línea';
  if (atiendeUnaPersona(conv)) return 'conversación en manos de una persona';
  return null;
}

// ============================================================
// ¿ESTE MENSAJE PIDE UNA RESPUESTA? (19/9/2026)
//
// Una charla pausada sigue pausada: el bot no habla. Pero si el cliente escribió
// algo que espera respuesta y nadie contestó, administración tiene que
// enterarse. El problema es el ruido: de 149 charlas esperando, la mayoría
// terminan en "gracias", "ok", "dale" o un pulgar, y avisar por eso sería
// entrenar a todos para ignorar los avisos. Esto separa una cosa de la otra con
// los textos reales de las charlas de ODB.
// ============================================================

const sinAcentos = (t: string) =>
  String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Cierres de cortesía: no hace falta que nadie corra. */
const RE_CORTESIA = /^(ok+|oka+y?|okey|okk+|dale+|listo+|perfecto|barbaro|buenisimo|genial|gracias+|muchas gracias|graciasss*|mil gracias|de nada|joya|copado|excelente|va|vale|bueno|si|sii+|no|nop|👍|👌|🙏|❤️|😊|😉|✅|recibido|entendido|ah ok|a la orden|saludos|abrazo|chau|buenas noches|hasta luego)[\s.!,👍👌🙏❤️😊😉✅🎉]*$/;

/** Señales de que el cliente espera algo: pregunta, pedido, plata, reclamo. */
const RE_PIDE = /\?|¿|\b(precio|precios|cuanto|cuesta|sale|saldria|presupuesto|cotiza|stock|tenes|tienen|hay|queda|quedan|necesito|quiero|llevo|mandame|manda|enviame|envio|pedido|pedir|encargar|reservar|reserva|factura|pagar|pago|transferencia|alias|entrega|retiro|demora|cuando|horario|abren|cierran|problema|reclamo|falta|faltan|urgente|me olvide|me mandaron mal)\b/;

/** Un audio, una foto o un archivo del cliente casi siempre esperan algo. */
// adjuntos, derivaciones (🔔), ubicación (📍) y tarjetas (📇): siempre esperan algo
const RE_ADJUNTO = /^(🎙️|📷|📄|🎬|🔔|📍|📇|✉️)/u;

export function pideRespuesta(texto: string | null | undefined): boolean {
  const t = sinAcentos(texto ?? '');
  if (!t) return false;
  if (RE_ADJUNTO.test(String(texto).trim())) return true;
  if (RE_CORTESIA.test(t)) return false;
  if (RE_PIDE.test(t)) return true;
  // mensajes largos: alguien que escribe tres renglones espera respuesta
  return t.length >= 40;
}

// ============================================================
// QUÉ CHARLAS AVISAR AHORA (23/9/2026)
//
// El vigilante traía las 12 esperas MÁS VIEJAS y recién después filtraba las ya
// avisadas: esas 12 ocupaban la lista para siempre y las charlas nuevas nunca
// se avisaban (el comprobante de un cliente del 21/9 quedó sin aviso). Además
// re-avisaba cada 6 h sin fin. Ahora: primero las nunca avisadas (de la más
// vieja a la más nueva), después los re-avisos; tope de 3 avisos por espera
// (a los 20 min, a las 6 h y a las 24 h).
// ============================================================
export type Espera = { telefono: string; esperando_desde: string; esperando_aviso_en: string | null; esperando_avisos?: number | null };

export function esperasParaAvisar<T extends Espera>(filas: T[], ahora: number, tope = 12): T[] {
  const ms = (s: string | null) => (s ? new Date(s).getTime() : 0);
  const listas = filas.filter((f) => {
    const desde = ms(f.esperando_desde);
    if (!desde || ahora - desde < 20 * 60_000) return false;
    const avisos = Number(f.esperando_avisos ?? (f.esperando_aviso_en ? 1 : 0));
    if (avisos >= 3) return false;
    if (!f.esperando_aviso_en) return true;
    const espera = avisos >= 2 ? 24 * 3600_000 : 6 * 3600_000;
    return ahora - ms(f.esperando_aviso_en) >= espera;
  });
  return listas
    .sort((a, b) => (a.esperando_aviso_en ? 1 : 0) - (b.esperando_aviso_en ? 1 : 0) || ms(a.esperando_desde) - ms(b.esperando_desde))
    .slice(0, tope);
}

// ============================================================
// ¿LA SESIÓN DE WHATSAPP ESTÁ CAÍDA? (23/9/2026)
//
// El domingo 21/9 a las 18:49 la sesión de WAHA pasó a FAILED y nadie se
// enteró: casi dos días sin recibir un solo mensaje. Una lectura mala puede ser
// un parpadeo; dos seguidas es una caída de verdad.
// ============================================================
export function decisionSesion(status: string | null, fallosSeguidos: number): { fallos: number; reiniciar: boolean; alertar: boolean } {
  if (status === 'WORKING') return { fallos: 0, reiniciar: false, alertar: false };
  const fallos = fallosSeguidos + 1;
  // STARTING: está arrancando, se le da una vuelta más antes de tocarla
  if (status === 'STARTING' && fallos < 3) return { fallos, reiniciar: false, alertar: false };
  // SCAN_QR_CODE: se desvinculó el teléfono; reiniciar no sirve, hay que escanear
  if (status === 'SCAN_QR_CODE') return { fallos, reiniciar: false, alertar: fallos >= 2 };
  return { fallos, reiniciar: fallos === 2, alertar: fallos >= 2 };
}

/** El contacto está silenciado: el bot no le contesta ni avisa sus esperas (26/9/2026). */
export function esSilenciado(etiquetas: unknown): boolean {
  return Array.isArray(etiquetas) && etiquetas.some((e) => String(e).toLowerCase() === 'silenciado');
}

/**
 * PROBADOR (Leandro, 20/11/2026: «quiero que me conteste el bot, soy yo desde mi
 * otro celular»). El bot no atiende a los teléfonos de los usuarios activos
 * (número del equipo), así que un simulacro desde un celular de la casa nunca
 * tenía respuesta. Con la etiqueta `probador` en bot_contactos, ese contacto se
 * atiende como un cliente aunque sea de un usuario o esté marcado es_equipo.
 * Las líneas de la casa y las áreas siguen calladas siempre (se hablarían
 * entre bots).
 */
export function esProbador(etiquetas: unknown): boolean {
  return Array.isArray(etiquetas) && etiquetas.some((e) => String(e).toLowerCase() === 'probador');
}

// ¿Las charlas pausadas que esperan respuesta avisan por WhatsApp a
// administración? APAGADO desde el 1/10/2026, pedido del dueño: "desactivar
// alertar por WhatsApp sobre las charlas que están pausadas". La espera igual
// queda anotada en el panel. Se vuelve a prender sin tocar código con la
// variable ODB_AVISO_ESPERA_WHATSAPP=1 en Railway.
export function avisoEsperaPorWhatsapp(env: Record<string, string | undefined> = process.env): boolean {
  return /^(1|si|sí|true)$/i.test(String(env.ODB_AVISO_ESPERA_WHATSAPP ?? '').trim());
}

// ============================================================
// DOS COSAS DISTINTAS: APAGAR LA CHARLA Y ESCRIBIR EN ELLA (Leandro, 4/12/2026: «las
// charlas que están apagadas el bot no se tiene que meter, como siempre»).
//   · Apagada («Vos» en la app, Pausar en la bandeja, «Te paso con una persona», un
//     archivo o un mensaje que el bot no puede abrir, un contacto bloqueado): queda
//     apagada hasta que alguien la vuelva a prender. No tiene plazo. Si el cliente
//     escribe, queda esperando en el panel (avisarEsperandoRespuesta), como siempre.
//   · Prendida, y una persona de la casa escribe desde el teléfono o el panel: el bot
//     se corre un minuto y sigue la charla con lo que dijo ella (retomarDespuesDeLaPausa).
// (Del 3/12 17:24 al 4/12, en main, toda pausa vencía sola a la media hora: una charla
// apagada con «Vos» volvía al bot. Eso se sacó: era justo lo que no tenía que pasar.)
// La pausa del teléfono (Leandro, 16/10/2026: «cuando le escribimos desde el
// teléfono, el bot se pause durante 25 o 30 minutos y después se vuelva a iniciar
// automáticamente»). Cada mensaje desde el teléfono corre el plazo.
// 3/12/2026, Leandro: «tiene que volver al minuto que escribe Jaqui, y seguir con
// la charla, que sea fluida». Era de 30 minutos: el cliente que le contestaba a
// Jaqueline y ella no volvía a escribir esperaba media hora como mínimo.
// ============================================================
export const MOTIVO_TELEFONO = 'Atendida desde el teléfono';
export const MOTIVO_PANEL = 'Atendida desde el panel';

/** Minutos de pausa: ODB_BOT_PAUSA_TELEFONO_MIN (1 por defecto; entre 1 y 1440). */
export function minutosPausaTelefono(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ODB_BOT_PAUSA_TELEFONO_MIN ?? 1);
  return Number.isFinite(n) && n >= 1 && n <= 24 * 60 ? n : 1;
}

// ============================================================
// CON UN PEDIDO SIN CONFIRMAR, EL BOT SE CORRE 15 MINUTOS (Leandro, 21/12/2026: «Sí, armalo»).
// Data Next (Andrea, Carlos Chagas 3472, $757.090), 21/12: Jaqui escribió desde el teléfono «Yo
// ahora reviso todo» y siguió con «Baggio ?» y «¿con qué reemplazo el pan?». Andrea le contestaba
// a ella («si si ya se», «dale perfecto», «si»); el bot volvía al minuto y, como una persona había
// escrito después del resumen (regla del 4/12, unaPersonaCorrigioElResumen), ningún «sí» valía: mandó
// «¿Lo confirmo?» cinco veces, el pedido nunca entró y la alarma se cerró como «no hacía falta».
// Del 28/11 al 21/12, en 16 de los 27 avisos «pedido sin cargar» que no entraron solos había una
// persona escribiendo en el medio («no le des bola al bot», «Si porq es el bot 🤖»).
// Ahora: si la charla tiene un resumen sin confirmar, cuando una persona de la casa escribe el bot
// no vuelve al minuto sino a los 15 minutos de su último mensaje (cada mensaje suyo vuelve a
// contar): el pedido lo lleva ella. Sin pedido en curso sigue el minuto del 3/12.
// ============================================================
export const MINUTOS_PAUSA_CON_PEDIDO = 15;

/**
 * Cuándo vuelve el bot si lo último que escribió una persona (teléfono o panel) salió en `desde`.
 * `conPedido`: la charla tiene un resumen sin confirmar (el pedido lo lleva ella: 15 minutos).
 */
export function vencePausaTelefono(desde: number = Date.now(), env: Record<string, string | undefined> = process.env, conPedido = false): string {
  const minutos = conPedido ? Math.max(MINUTOS_PAUSA_CON_PEDIDO, minutosPausaTelefono(env)) : minutosPausaTelefono(env);
  return new Date(desde + minutos * 60_000).toISOString();
}

/**
 * Qué le pasa a la charla cuando una persona de la casa escribe en ella (teléfono o panel).
 *   · Si estaba APAGADA (sin plazo: «Vos», Pausar, una derivación, un silenciado, un
 *     bloqueado), sigue apagada tal cual: escribir no la prende (Leandro, 4/12/2026).
 *   · Si no, el bot se corre un minuto desde este mensaje y después sigue la charla; con un
 *     pedido sin confirmar (`conPedido`), 15 minutos: el pedido lo lleva ella (21/12/2026).
 * Devuelve los campos de la pausa a guardar (vacío = no se toca la pausa que había).
 */
export function pausaAlEscribirUnaPersona(
  conv: { bot_activo?: boolean | null; derivacion_vence_en?: string | null } | null | undefined,
  motivo: string,
  ahora: number = Date.now(),
  env: Record<string, string | undefined> = process.env,
  conPedido = false,
): Record<string, unknown> {
  if (estaApagada(conv)) return {};
  return {
    bot_activo: false, derivada_en: new Date(ahora).toISOString(), derivada_motivo: motivo,
    derivacion_vence_en: vencePausaTelefono(ahora, env, conPedido), acuse_derivacion_en: null, resuelta_en: null,
  };
}

/** Apagada = el bot no atiende y no hay plazo para que vuelva: la prende una persona. */
export function estaApagada(conv: { bot_activo?: boolean | null; derivacion_vence_en?: string | null } | null | undefined): boolean {
  return conv?.bot_activo === false && !conv?.derivacion_vence_en;
}

/** Lo que dice la charla cuando el bot vuelve solo: el motivo de la pausa y la marca, una sola vez. */
export function motivoAlVolver(motivo: string | null | undefined): string {
  const base = String(motivo ?? '').replace(/(\s·\s)?el bot volvi[oó] solo/gi, '').replace(/^\s·\s|\s·\s$/g, '').trim();
  return base ? `${base} · el bot volvió solo` : 'El bot volvió solo';
}

// ============================================================
// AL VOLVER, EL BOT RETOMA LO QUE QUEDÓ SIN CONTESTAR (Leandro, 3/12/2026: «que si Jaqui
// interrumpe una conversación al bot y sale el bot, pueda continuarla con contexto»). Antes la
// pausa vencía y el bot solo se prendía: lo que el cliente escribió mientras tanto quedaba sin
// respuesta hasta que volviera a escribir. En la semana del 26/11 al 3/12 fueron 38 charlas;
// Lucas (Griller Canning) pidió el total a las 11:17 y a las 14:00 nadie le había contestado.
// ============================================================
/** Si lo último del teléfono es más viejo (el servidor estuvo caído), no se retoma: ya no es «recién». */
export const HORAS_RETOMA = 2;

type MensajeGuardado = { role: string; content: any; de?: string; en?: string };

/**
 * Lo que el cliente escribió en la pausa y nadie contestó: los mensajes del cliente al final de la
 * charla, tal cual están guardados.
 *   · Si lo último de la casa lo escribió una persona (teléfono o panel), cuenta desde ese mensaje.
 *   · Si no escribió nadie (la pausa fue «Vos», una derivación o un archivo: lo último de la casa es
 *     del bot), cuenta desde que el cliente empezó a esperar en la pausa (`esperandoDesde`); sin
 *     espera anotada no hay nada que retomar (lo que dijo antes de la pausa ya pasó por el bot).
 * Más viejo que HORAS_RETOMA, o con una nota interna (la caja) en el medio, no se retoma.
 */
export function loQueQuedoSinContestar(historial: MensajeGuardado[] | null | undefined, ahora: number = Date.now(), esperandoDesde?: string | null): string[] {
  const h = Array.isArray(historial) ? historial : [];
  const pendientes: string[] = [];
  let i = h.length - 1;
  for (; i >= 0 && h[i]?.role === 'user'; i--) {
    if (h[i].de) return []; // una nota de la caja no la escribió el cliente
    pendientes.unshift(String(h[i].content ?? ''));
  }
  if (!pendientes.length || i < 0) return [];
  const casa = h[i];
  if (casa?.role !== 'assistant') return [];
  const deUnaPersona = casa.de === 'telefono' || casa.de === 'persona';
  const desde = Date.parse(String((deUnaPersona ? casa.en : esperandoDesde) ?? ''));
  if (!Number.isFinite(desde) || ahora - desde > HORAS_RETOMA * 3600_000) return [];
  return pendientes.some((t) => t.trim()) ? pendientes : [];
}
