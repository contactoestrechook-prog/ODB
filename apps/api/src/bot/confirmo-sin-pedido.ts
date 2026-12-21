// «CONFIRMÓ Y NO ENTRÓ» SUENA EN LA CAJA (Leandro, 28/11/2026: «pasa muchas veces que se
// genera un bug que no manda el pedido al sistema, queda inconcluso» → «Sí, seguí»).
//
// Medido del 14 al 28/11: 15 clientes que querían comprar y ningún pedido, y el aviso de
// «pedido sin cargar» (encolarPedidoSinCargar) no saltó ni una vez, porque mira lo que dice
// el bot y no lo que dice el cliente. Los casos:
//   · Fabiana (lote 112, $472.180, 26/11): «Ya aquí he confirmado el pedido.» La charla
//     estaba en pausa (Jaqui le había escrito desde el teléfono) y el resumen, vencido.
//   · Lorena (Country Mi Refugio, $586.600, 21/11): «Si confirmado pásame alias», «En 5 te
//     transfiero», «Genial ya te paso comprobante». El bot volvió a mandar el resumen tres
//     veces y después quedó en pausa.
// La red no adivina por qué no entró: si el cliente dijo que sí (o habló de pagar) a un
// resumen con precio y a los 5 minutos no hay pedido, la caja lo ve y lo carga con un toque.

import { esNombreDePersona } from '../comun/nombre-persona';
import { autorDe, type MensajeCharla, textoDelMensaje } from '../pedidos/charla-a-pedido';
import { MINUTOS_PAUSA_CON_PEDIDO } from './pausa';

/** A los cuántos minutos del «sí» suena en la caja si el pedido no entró. */
export const MINUTOS_PARA_AVISAR = 5;
/** Hasta qué antigüedad de resumen cuenta un «sí» (la misma ventana que usa el bot para recotizar). */
export const HORAS_DEL_RESUMEN = 3;

const plano = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}‍️]/gu, ' ').replace(/\s+/g, ' ').trim();

// arranca diciendo que sí
const ARRANCA_CON_SI = /^(?:hola[\s,!.]+)?(?:s[i]+|sip|sisi|si si|dale|ok+|okey|oka|listo|perfecto|genial|barbaro|joya|de una|buenisimo|hacelo|armalo|cargalo|mandalo|mandamelo|confirm\w*)\b/;
// habla de confirmar o de pagar, en cualquier parte del mensaje
const HABLA_DE_CONFIRMAR_O_PAGAR = new RegExp('\\b(?:' + [
  'confirm(?:o|ado|ada|amos|alo|ame|aselo|ar)',
  'te (?:lo )?(?:transfiero|deposito|pago)',
  '(?:ya )?(?:te )?transferi', 'transfiero', 'ya (?:te )?pague', 'ya (?:te )?lo pague',
  '(?:te )?(?:paso|mando|envio) (?:el )?comprobante', 'comprobante',
  'pas(?:a|ame|ame el|a el) alias', 'el alias', 'tu alias', 'me pasas (?:el |tu )?alias',
  'lo quiero', 'los quiero', 'las quiero', 'lo encargo', 'te lo encargo',
].join('|') + ')\\b');
// lo que dice que NO (o todavía no)
// (y «ya te confirmo», «dame un ratito… y te confirmo»: prometen confirmar después)
const DICE_QUE_NO = /^(?:no|nop|nah)\b|\bno (?:lo |la |los |las )?(?:quiero|confirmo|compro|llevo)\b|\bcancel\w*|\btodavia no\b|\b(?:ya|y|despues|luego|manana) te (?:confirmo|aviso)\b|\bte (?:confirmo|aviso) (?:despues|mas tarde|manana|en un rato|el dia)\b|\bte (?:confirmo|aviso)\s*[.!]*$|\bdame un (?:rato|ratito|minuto|segundo)\b|\ben un rato\b|\blo (?:pienso|charlo|consulto)\b/;

/**
 * ¿El cliente dice que sí o habla de pagar? Solo cuenta si hay un resumen con precio sin
 * pedido (eso lo mira el servicio): un «Genial» suelto, sin resumen, no anota nada.
 */
export function pareceQueConfirma(texto: string): boolean {
  // un «👍» o «👌» solo es un sí (el bot también lo toma así al «¿Lo confirmo?»)
  if (/^[\s👍👌🙌✅\u{1F3FB}-\u{1F3FF}️]+$/u.test(String(texto ?? '')) && /[👍👌🙌✅]/u.test(String(texto ?? ''))) return true;
  const t = plano(texto);
  if (!t || t.length > 400) return false;
  if (DICE_QUE_NO.test(t)) return false;
  return ARRANCA_CON_SI.test(t) || HABLA_DE_CONFIRMAR_O_PAGAR.test(t);
}

/** Lo que dijo el cliente, sumado si escribió más de una vez (lo último al final). */
export function sumarDicho(previo: string | null | undefined, nuevo: string): string {
  const n = String(nuevo ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const p = String(previo ?? '').trim();
  if (!p) return n;
  if (!n || p.endsWith(n)) return p;
  return `${p} · ${n}`.slice(-600);
}

/** Un renglón del resumen, como lo lee la caja: «2 × Combo Picada Box». */
export function renglonesDelResumen(items: unknown): string[] {
  return (Array.isArray(items) ? items : [])
    .filter((r: any) => r && r.alcanzaElStock !== false && !r.error)
    .map((r: any) => `${Number(r.cantidad)} × ${String(r.nombre ?? r.sku ?? '').trim()}`)
    .filter((s) => !/^NaN|× $/.test(s));
}

/**
 * Por qué puede no haber entrado, dicho para la caja. Es una pista, no un diagnóstico:
 * el botón carga el pedido igual.
 */
export function motivoProbable(p: { botActivo?: boolean | null; venceEn?: string | null; dichoEn?: string | null }): string {
  if (p.botActivo === false) return 'La charla estaba en pausa (la atendía una persona) y el bot no la tomó.';
  const vence = Date.parse(String(p.venceEn ?? ''));
  const dicho = Date.parse(String(p.dichoEn ?? ''));
  if (Number.isFinite(vence) && Number.isFinite(dicho) && vence <= dicho) return 'El resumen que vio ya había vencido (pasaron más de 30 minutos).';
  return 'El bot no tomó lo que escribió como un «sí».';
}

// ============================================================
// SI EL BOT ESPERA UN DATO DEL CLIENTE, NO SUENA (21/12/2026). Juan Pablo, en «Metagroup + ODB»:
// «lo tomo pero no tiene direccion ni nada», «no me lo deja tomar porq le faltan esos datos», «y no
// para de sonarrr»; Leandro: «no para de sonar en el local porque falta la dirección, hay que
// silenciarlo». El cliente (11 4189-7559, $307.600) contestó al resumen «Entrega / Te paso datos para
// la factura / Y te transfiero» y el bot, bien, le pidió la dirección y a nombre de quién: sin eso un
// envío no sale. El «te transfiero» anotó el «sí»; a los 5 minutos sonó «Pedido sin cargar» (con
// «Retira en el local», el resumen de antes de que dijera «Entrega») y «Cargar el pedido» no podía:
// la base no arma un envío sin dirección. Sonó hasta que el cliente mandó los datos y el pedido entró
// solo (DOM-B3EFC5D28B7C).
// Ahora: si al último resumen le falta algo que solo puede dar el cliente (retiro o envío, la
// dirección, el nombre: lo mismo que frena su «sí» en el bot) y la casa ya se lo pidió (lo último de
// la charla lo dijo el bot o una persona), no suena: el pedido no se perdió, espera al cliente.
// Cuando el cliente contesta, el bot tiene los mismos 5 minutos desde lo último que escribió; si en
// ese tiempo no entró, suena. Si en 3 horas no lo mandó, se cierra sola.
// ============================================================

type EntregaDelResumen = { tipo?: string | null; direccion?: string | null; nombre?: string | null };

/**
 * Lo que el resumen espera del cliente, dicho para la caja, o null si no le falta nada. Son las
 * mismas tres cosas por las que el bot no toma un «sí» (bot.service: FALTA_LA_ENTREGA,
 * FALTA_LA_DIRECCION, FALTA_EL_NOMBRE).
 */
export function loQueFaltaDelCliente(q: EntregaDelResumen | null | undefined): string | null {
  if (!q) return null;
  const yNombre = esNombreDePersona(q.nombre) ? '' : ' y a nombre de quién';
  if (q.tipo !== 'pickup' && q.tipo !== 'domicilio') return `si lo retira o se lo enviamos${yNombre}`;
  if (q.tipo === 'domicilio' && !/\d/.test(String(q.direccion ?? ''))) return `la dirección${yNombre}`;
  return yNombre ? 'a nombre de quién' : null;
}

/**
 * ¿La base arma el pedido con este resumen? (confirmar_cotizacion_bot: sin retiro o envío no hay
 * pedido; un envío necesita nombre y una dirección con número). Si no, «Cargar el pedido» no sirve.
 */
export function laBaseLoPuedeCargar(q: EntregaDelResumen | null | undefined): boolean {
  if (!q) return false;
  if (q.tipo === 'pickup') return true;
  return q.tipo === 'domicilio' && !!String(q.nombre ?? '').trim() && /\d/.test(String(q.direccion ?? ''));
}

/** Cómo se dice la entrega del resumen en la ventana (antes, sin definir decía «Retira en el local»). */
export function entregaParaLaCaja(q: (EntregaDelResumen & { tipo?: string | null }) | null | undefined): string {
  if (!q) return 'Retiro o envío sin definir';
  if (q.tipo === 'pickup') return 'Retira en el local';
  if (q.tipo !== 'domicilio') return 'Retiro o envío sin definir';
  const dir = String(q.direccion ?? '').trim();
  return /\d/.test(dir) ? `Envío a ${dir}` : dir ? `Envío a ${dir} (falta calle y número)` : 'Envío · falta la dirección';
}

/** Cuándo le habló la casa por última vez (el bot, la caja o una persona), según el hilo guardado. */
export function ultimoDeLaCasa(hilo: MensajeCharla[] | null | undefined): string | null {
  const m = [...(hilo ?? [])].reverse().find((x) => x && autorDe(x) !== 'cliente' && textoDelMensaje(x));
  return m?.en && Number.isFinite(Date.parse(m.en)) ? m.en : null;
}

/** ¿Lo último del hilo lo escribió el cliente? (en la pausa se guarda sin hora: cuenta igual) */
export function loUltimoEsDelCliente(hilo: MensajeCharla[] | null | undefined): boolean {
  const m = [...(hilo ?? [])].reverse().find((x) => x && textoDelMensaje(x));
  return !!m && autorDe(m) === 'cliente';
}

/**
 * ¿Suena ya el aviso de un resumen al que le falta algo del cliente?
 *  - 'espera': la casa ya se lo pidió y el cliente no contestó, o contestó hace menos de 5 minutos;
 *  - 'cerrar': se lo pidió y en 3 horas no contestó (el resumen ya no sirve);
 *  - 'suena': no le falta nada, o contestó y en 5 minutos el pedido no entró.
 * `clienteEn`: lo último que escribió el cliente (lo que llegó por WhatsApp); `casaEn`: lo último
 * que le dijo la casa; `resumenEn`: cuándo se armó el último resumen. Sin horas que alcancen para
 * decidir, suena (como antes): es mejor una alarma de más que un pedido perdido.
 */
export function esperaAlCliente(p: {
  falta: string | null; clienteEn?: string | null; casaEn?: string | null; resumenEn?: string | null;
  ultimoEsDelCliente?: boolean; ahora: number;
}): 'espera' | 'cerrar' | 'suena' {
  if (!p.falta) return 'suena';
  const cliente = Date.parse(String(p.clienteEn ?? ''));
  const casa = Date.parse(String(p.casaEn ?? ''));
  const contesto = !!p.ultimoEsDelCliente || (Number.isFinite(cliente) && (!Number.isFinite(casa) || cliente > casa));
  if (!contesto) {
    if (!Number.isFinite(casa)) return 'suena';
    const resumen = Date.parse(String(p.resumenEn ?? ''));
    return Number.isFinite(resumen) && p.ahora - resumen > HORAS_DEL_RESUMEN * 3600_000 ? 'cerrar' : 'espera';
  }
  return Number.isFinite(cliente) && p.ahora - cliente < MINUTOS_PARA_AVISAR * 60_000 ? 'espera' : 'suena';
}

// ============================================================
// SI LO LLEVA UNA PERSONA, NO SUENA MIENTRAS ESCRIBE; CUANDO SUENA, DICE QUE LO ATENDÍA ELLA
// (Leandro, 21/12/2026: «Sí, armalo»). Data Next ($757.090): Jaqui lo atendía desde el teléfono, la
// alarma sonó 1 h 48 min y Romina la cerró como «no hacía falta»; nadie cargó el pedido. Ahora,
// mientras una persona de la casa escribe en la charla (teléfono o panel), el bot está corrido 15
// minutos (pausa.ts) y el aviso no suena: el pedido lo carga ella. Si a los 15 minutos de su último
// mensaje, más los 5 del aviso, sigue sin pedido, suena y dice que lo atendía una persona y qué fue
// lo último que escribió, para que nadie lo cierre sin preguntarle.
// ============================================================

export type LoDeUnaPersona = { en: string; texto: string; desde: string };

/** Lo último que escribió una persona de la casa en la charla (teléfono o panel), con su hora. */
export function loUltimoDeUnaPersona(hilo: MensajeCharla[] | null | undefined): LoDeUnaPersona | null {
  const m = [...(hilo ?? [])].reverse().find((x) => x?.role === 'assistant' && (x.de === 'telefono' || x.de === 'persona') && textoDelMensaje(x));
  if (!m?.en || !Number.isFinite(Date.parse(m.en))) return null;
  return { en: m.en, texto: textoDelMensaje(m), desde: m.de === 'persona' ? 'el panel' : 'el teléfono de la línea' };
}

/** ¿La sigue llevando ella? Escribió hace menos de 15 minutos (la pausa del bot) más los 5 del aviso. */
export function laLlevaUnaPersona(persona: LoDeUnaPersona | null, ahora: number): boolean {
  const en = Date.parse(String(persona?.en ?? ''));
  return Number.isFinite(en) && ahora - en < (MINUTOS_PAUSA_CON_PEDIDO + MINUTOS_PARA_AVISAR) * 60_000;
}

const horaAR = (iso: string) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/**
 * Para la ventana de la caja: quién lo atendía, si una persona escribió en la charla desde una hora
 * antes del «sí». null si no escribió nadie.
 */
export function quienLoAtendia(persona: LoDeUnaPersona | null, dichoEn: string): string | null {
  if (!persona) return null;
  const en = Date.parse(persona.en);
  const dicho = Date.parse(String(dichoEn ?? ''));
  if (Number.isFinite(dicho) && en < dicho - 60 * 60_000) return null;
  const texto = persona.texto.replace(/\s+/g, ' ').trim();
  const corto = texto.length > 90 ? `${texto.slice(0, 88).trim()}…` : texto;
  return `Lo atendía una persona desde ${persona.desde}. Lo último que le escribió, a las ${horaAR(persona.en)}: «${corto}». El pedido no está cargado: preguntale antes de cerrarlo.`;
}

/**
 * Lo que vuelve a la ventana después de «Cargar el pedido». El error de la base se traduce
 * a lo que la caja tiene que hacer.
 */
export function resultadoDeCargarParaLaCaja(r: { codigo?: string; nombre: string; enviado?: boolean; error?: string }): { ok: boolean; texto: string } {
  if (r.codigo) {
    return r.enviado === false
      ? { ok: true, texto: `Pedido ${r.codigo} cargado. A ${r.nombre} no le salió la confirmación por WhatsApp: escribile desde RESPONDE.` }
      : { ok: true, texto: `Pedido ${r.codigo} cargado. A ${r.nombre} le llegó la confirmación.` };
  }
  const e = String(r.error ?? '');
  if (/precio cambio/i.test(e)) return { ok: false, texto: 'Cambió el precio de algún producto desde el resumen. Cargalo a mano desde Pedidos con los precios de hoy.' };
  // sin retiro o envío la base no tiene con qué armarlo (pedidos.canal no puede quedar vacío)
  if (/\bcanal\b|retira o se lo enviamos/i.test(e)) return { ok: false, texto: 'Falta saber si lo retira o se lo enviamos. El bot ya se lo preguntó: cuando conteste, el pedido entra solo.' };
  if (/datos de entrega|direccion/i.test(e)) return { ok: false, texto: 'Es con envío y falta la dirección (calle y número) o el nombre de quien recibe. Pedíselos desde RESPONDE y cargalo a mano.' };
  if (/producto no disponible|presentacion cambio/i.test(e)) return { ok: false, texto: 'Algún producto del resumen ya no está igual en el sistema. Cargalo a mano desde Pedidos.' };
  if (/fecha de entrega/i.test(e)) return { ok: false, texto: 'La fecha de entrega del resumen ya pasó. Combiná otra con el cliente desde RESPONDE.' };
  if (/ya (?:lo )?(?:carg|resolv)|otra persona/i.test(e)) return { ok: false, texto: 'Ya lo resolvió otra persona.' };
  return { ok: false, texto: `No se pudo cargar (${e || 'sin motivo'}). Cargalo a mano desde Pedidos.` };
}
