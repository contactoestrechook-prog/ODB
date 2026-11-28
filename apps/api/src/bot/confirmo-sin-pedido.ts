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
  if (/datos de entrega|direccion/i.test(e)) return { ok: false, texto: 'Es con envío y falta la dirección (calle y número) o el nombre de quien recibe. Pedíselos desde RESPONDE y cargalo a mano.' };
  if (/producto no disponible|presentacion cambio/i.test(e)) return { ok: false, texto: 'Algún producto del resumen ya no está igual en el sistema. Cargalo a mano desde Pedidos.' };
  if (/fecha de entrega/i.test(e)) return { ok: false, texto: 'La fecha de entrega del resumen ya pasó. Combiná otra con el cliente desde RESPONDE.' };
  if (/ya (?:lo )?(?:carg|resolv)|otra persona/i.test(e)) return { ok: false, texto: 'Ya lo resolvió otra persona.' };
  return { ok: false, texto: `No se pudo cargar (${e || 'sin motivo'}). Cargalo a mano desde Pedidos.` };
}
