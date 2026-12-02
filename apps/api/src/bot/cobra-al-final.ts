// EL BOT COBRA AL FINAL (Leandro, 2/12/2026: «el bot siempre cobra al final, ya lo habíamos
// hablado, no sé qué pasa, solucioná de raíz»). Lo trajo Jaqui: «acá nuevamente está tomando
// un pedido y a su vez le está pidiendo transferencia, pero no tiene el monto el cliente para
// transferir, y habíamos dicho que hasta que no terminó el pedido no le podía pasar el monto».
//
// Lo que pasó (2/12/2026, 18:51): el bot le pasó al cliente la lista SIN precios (la placa
// «TU PEDIDO», 6 productos) con «¿Querés sumar algo y cómo lo pagás: efectivo, transferencia o
// tarjeta?». Contestó «Transferencia» y el bot le mandó el alias y el CBU, sin total.
// «No tengo el monto».
//
// La regla del 21/11 (el alias, con el pedido listo) ya estaba, pero solo veía una compra en
// el resumen con «¿Lo confirmo?», en un pedido del bot o en una lista CON total (30/11, Ailin).
// La lista sin precios, la pregunta del cierre, el pedido escrito en el mismo mensaje o un
// pedido cargado a mano no contaban: en todos esos casos el alias salía suelto.
//
// Desde ahora es al revés: el alias sin total es la excepción. Sale solo si en la charla no
// hay NINGUNA compra (una deuda, un pago suelto). Y un candado sobre lo que escribe el modelo:
// si trae el alias o el CBU sin que el código los haya dado en ese turno, esas oraciones se van.
// Lógica pura: sin base ni red. La engancha bot.service.ts (derivarPago y el final de la charla).

import { esperaRetiroOEnvio } from './entrega';
import { RE_CODIGO_DE_PEDIDO } from './pago-recibido';
import { aliasAlListo } from '../pedidos/alias-al-listo';

/** Un renglón de compra, con o sin precio: «• 6 × Coca Cola 1,75 L», «• 15 packs de Villavicencio», «• 250 g de jamón», «• Malbec — 1 × $9.000». */
const RE_RENGLON_DE_COMPRA = /^\s*[•·*-]\s*(?:.*\d\s*[×x]\s*\S|\d+(?:[.,]\d+)?\s*(?:[a-záéíóúñ]+\s+)?de\s+\S)/im;

/** Lo que pregunta la casa para cerrar una compra: si está completa, cómo paga, «¿Lo confirmo?», a nombre de quién. */
const RE_PREGUNTA_DE_CIERRE = new RegExp(
  '¿[^?]*(?:'
  + 'c[oó]mo (?:lo |la |los |las |me |te )?(?:pag[aá]s|abon[aá]s|vas a pagar|vas a abonar|quer[eé]s pagar|prefer[ií]s pagar|pagar[ií]as)'
  + '|forma de pago|medio de pago'
  + '|est[aá] completo|queda completo|sumar algo|agregar algo|falta algo'
  + '|lo confirmo|a nombre de qui[eé]n|c[oó]mo prefer[ií]s recibirlo'
  + ')[^?]*\\?',
  'i',
);

/** ¿Este mensaje de la casa es parte de una compra? Una lista con cantidades (con o sin precios) o una pregunta del cierre. */
export function muestraUnaCompra(texto: string): boolean {
  const t = String(texto ?? '');
  return RE_RENGLON_DE_COMPRA.test(t) || RE_PREGUNTA_DE_CIERRE.test(t) || esperaRetiroOEnvio(t);
}

/**
 * La compra que la charla todavía no cerró: el mensaje más nuevo de la casa que la muestra
 * (`delBot`: lo más nuevo primero). null si no hay, o si antes aparece el código de un pedido
 * (de ahí en adelante manda ese pedido).
 */
export function compraSinCerrar(delBot: string[]): string | null {
  for (const m of (delBot ?? []).map((x) => String(x ?? ''))) {
    if (RE_CODIGO_DE_PEDIDO.test(m)) return null;
    if (muestraUnaCompra(m)) return m;
  }
  return null;
}

/** Lo que el bot le contesta al modelo cuando el cliente quiere transferir y la compra no está cerrada. */
export const AVISO_COBRA_AL_FINAL =
  'El alias NO se da ahora (regla del dueño: el bot cobra al final). El pedido todavía no está cerrado: le falta el total, '
  + 'si retira o quiere envío, o a nombre de quién. No le pases alias ni CBU ni le digas que transfiera. Si dijo que paga con '
  + 'transferencia, eso contesta la pregunta del cierre: va en las notas («Paga con transferencia») y seguís con el pedido: '
  + 'cotizar_pedido y la lista con precios y «Total:» (con el descuento por transferencia si corresponde), y preguntás si lo '
  + 'retira o quiere envío y a nombre de quién. Si ya está todo, preparar_pedido. Cerrá con «El alias te llega cuando tu pedido '
  + 'esté listo, con el total final.»';

type ConfigPago = { alias_pago?: string | null; cbu_pago?: string | null } | null | undefined;

const RE_DATO_DE_PAGO = /\b(?:alias|cbu|cvu)\s*[:=]|\btitular\s*:|cuando transfieras/i;
const soloDigitos = (t: string) => String(t ?? '').replace(/\D/g, '');

/** ¿La oración trae el alias o el CBU de la casa, o un «Alias:», «CBU:», «CVU:»? */
export function traeDatosParaTransferir(oracion: string, cfg: ConfigPago): boolean {
  const o = String(oracion ?? '');
  if (RE_DATO_DE_PAGO.test(o)) return true;
  const alias = String(cfg?.alias_pago ?? '').trim().toLowerCase();
  if (alias.length >= 4 && o.toLowerCase().includes(alias)) return true;
  const cbu = soloDigitos(String(cfg?.cbu_pago ?? ''));
  const digitos = soloDigitos(o);
  if (cbu.length >= 10 && digitos.includes(cbu)) return true;
  // un CBU o CVU cualquiera: 22 cifras seguidas (con o sin espacios)
  return /\d(?:[\s.-]?\d){21}/.test(o);
}

/**
 * CANDADO (2/12/2026): el alias y el CBU los da el código, nunca el modelo. Si la respuesta los
 * trae sin que el código los haya dado en el turno, esas oraciones se van y queda «El alias te
 * llega cuando tu pedido esté listo, con el total final.».
 */
export function sinAliasSinPermiso(texto: string, cfg: ConfigPago): { texto: string; saco: boolean } {
  const t = String(texto ?? '');
  if (!t.trim()) return { texto: t, saco: false };
  let saco = false;
  const lineas = t.split('\n').map((l) => {
    if (!traeDatosParaTransferir(l, cfg)) return l;
    const quedan = l.split(/(?<=[.!?])\s+/).filter((o) => {
      const va = traeDatosParaTransferir(o, cfg);
      if (va) saco = true;
      return !va;
    });
    return quedan.length ? quedan.join(' ') : null;
  });
  if (!saco) return { texto: t, saco: false };
  let limpio = lineas.filter((l): l is string => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!/el alias te llega/i.test(limpio)) limpio = [limpio, aliasAlListo(null)].filter(Boolean).join('\n\n');
  return { texto: limpio, saco: true };
}
