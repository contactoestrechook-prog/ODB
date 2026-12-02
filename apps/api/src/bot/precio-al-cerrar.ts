// EL PRECIO SALE SÍ O SÍ (Leandro, 2/12/2026: «Pero por qué no le pasó precio?», y al proponerle
// que el código lo asegure: «Sí»). El cliente de Jaqui contestó «Transferencia» a la lista sin
// precios con «¿Querés sumar algo y cómo lo pagás?» y no le llegó ningún total.
//
// Decir cómo paga (o que está completo) a esa pregunta CIERRA la lista: lo que sigue es el total.
// Si la respuesta del bot no lo trae, el código no la deja salir así:
//   1) si en el turno ya hay una cotización completa, la lista con precios y el total salen de ahí;
//   2) si no, el bot tiene una vuelta más para cotizar (solo buscar, cotizar y armar el resumen);
//   3) si tampoco, la caja recibe la consulta para pasarle el total (suena hasta que la atienden).
// Lógica pura: sin base ni red. La engancha bot.service.ts, después de que el modelo escribe.

import { type Cotizacion, listaYTotalDe } from './candados';
import { diceQueEstaCompleto, RE_PREGUNTA_COMPLETO } from './completo';
import { preguntaQueFalta } from './pago-recibido';
import { aliasAlListo } from '../pedidos/alias-al-listo';

/** El cliente dice cómo paga. */
export const RE_DICE_COMO_PAGA = /\b(?:efectivo|transf\w*|tarjeta|d[eé]bito|cr[eé]dito|mercado ?pago|qr)\b/i;

/** La pregunta de cómo paga. */
const RE_PREGUNTA_COMO_PAGA = /¿[^?]*(?:c[oó]mo (?:lo |la |los |las )?(?:pag|abon)\w*|forma de pago|medio de pago)[^?]*\?/i;

/** Un renglón de la lista sin precio: «• 6 × Coca Cola 1,75 L», «• 15 packs de Villavicencio», «• 250 g de jamón». */
const RE_RENGLON_CON_CANTIDAD = /^\s*[•·*-]\s*(?:.*\d\s*[×x]\s*\S|\d+(?:[.,]\d+)?\s*(?:[a-záéíóúñ]+\s+)?de\s+\S)/i;

/** ¿La casa mostró la lista SIN precios? (renglones con cantidades y ningún $) */
export function esListaSinPrecios(texto: string): boolean {
  const t = String(texto ?? '');
  return !/\$\s?\d/.test(t) && t.split('\n').some((l) => RE_RENGLON_CON_CANTIDAD.test(l));
}

/** ¿El texto trae un total con plata? («Total: $55.200», «*Total: $55.200*», «el total es $55.200») */
export function tieneTotal(texto: string | null | undefined): boolean {
  return /\btotal\b[^\n$]{0,30}\$\s?\d/i.test(String(texto ?? ''));
}

/**
 * ¿El cliente cerró la lista? Lo último que dijo la casa (`deLaCasa`, desde su mensaje anterior)
 * es la lista sin precios con la pregunta del cierre, y él contestó cómo paga o que está completa.
 * Lo que suma junto con eso también cierra (Mari, 2/12: «1 manteca la serenísima\nTransferencia»);
 * sumar o cambiar sin decir cómo paga, no: ahí va la lista actualizada.
 */
export function cerroLaLista(textoCliente: string, deLaCasa: string[]): boolean {
  const casa = (deLaCasa ?? []).map((m) => String(m ?? ''));
  if (!casa.some(esListaSinPrecios)) return false;
  const preguntoComoPaga = casa.some((m) => RE_PREGUNTA_COMO_PAGA.test(m));
  const preguntoSiEstaCompleto = casa.some((m) => RE_PREGUNTA_COMPLETO.test(m));
  const t = String(textoCliente ?? '');
  return (preguntoComoPaga && RE_DICE_COMO_PAGA.test(t)) || ((preguntoComoPaga || preguntoSiEstaCompleto) && diceQueEstaCompleto(t));
}

/** La nota para la vuelta extra: el cliente cerró la lista y la respuesta salió sin total. */
export const NOTA_COTIZAR_YA =
  'el cliente ya cerró la lista: contestó cómo paga (o que está completa) a la pregunta del cierre, y tu respuesta no trae el total. '
  + 'Ahora sí: cotizar_pedido con TODOS los productos de la lista (buscalos de nuevo si hace falta) y contestale con la lista con precios '
  + 'y «Total:» (con el descuento por efectivo o transferencia si corresponde), y preguntale si lo retira o quiere envío y a nombre de quién. '
  + 'No le pases alias ni CBU ni le vuelvas a preguntar si está completo o cómo paga.';

const oraciones = (l: string) => l.split(/(?<=[.!?])\s+/).map((o) => o.trim()).filter(Boolean);
/** Lo que ya contestó: si está completo, cómo paga. No se le vuelve a preguntar. */
const esPreguntaVieja = (o: string) => RE_PREGUNTA_COMPLETO.test(o) || RE_PREGUNTA_COMO_PAGA.test(o);
const RE_PRESENTA_LISTA = /^(?:te anoto|anot[eé]|as[ií] (?:queda|quedar[ií]a)(?: (?:el|tu) pedido)?|(?:el |tu )?pedido (?:queda|quedar[ií]a)(?: as[ií])?|la lista(?: queda)?)\s*:\s*/i;

/**
 * La respuesta con la lista con precios y el total de la cotización. De lo que escribió el modelo
 * queda lo que no es la lista ni plata ni una pregunta ya contestada; si no queda ninguna pregunta,
 * va la de retiro o envío y nombre. Si paga por transferencia, el aviso del alias (llega con el
 * pedido listo). null si la cotización no está completa: con ella el total sería parcial.
 */
export function conElPrecio(respuesta: string, cot: Cotizacion, o: { minimoEnvio: number; pagaConTransferencia?: boolean }): string | null {
  const lt = listaYTotalDe(cot);
  if (!lt) return null;
  const quedan = String(respuesta ?? '').split('\n')
    .filter((l) => !RE_RENGLON_CON_CANTIDAD.test(l) && !/^\s*[•·*-]\s.*\$\s?\d/.test(l))
    .flatMap(oraciones)
    .map((x) => x.replace(RE_PRESENTA_LISTA, '').trim())
    .filter((x) => x && !/\$\s?\d/.test(x) && !/^\*?\s*total\b/i.test(x) && !esPreguntaVieja(x));
  const preguntas = quedan.filter((x) => /\?\s*$/.test(x));
  const dichos = quedan.filter((x) => !/\?\s*$/.test(x) && !/el alias te llega/i.test(x));
  const alias = o.pagaConTransferencia || /el alias te llega/i.test(String(respuesta ?? '')) ? aliasAlListo(null) : '';
  const pregunta = preguntas.length
    ? preguntas.join(' ')
    : preguntaQueFalta({ renglones: [], total: Number(cot!.total), totalTransferencia: null, faltaEntrega: true, faltaNombre: true }, o.minimoEnvio);
  return [lt.lista.join('\n'), lt.total, dichos.join(' '), alias, pregunta].filter(Boolean).join('\n\n');
}
