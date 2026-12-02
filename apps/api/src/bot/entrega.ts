// Retiro o envío lo elige el cliente (23/9/2026): si el bot lo preguntó y el
// cliente contestó otra cosa, no se arma el resumen dando uno por elegido.

/** El último mensaje del bot pregunta si retira o se lo enviamos. */
export function esperaRetiroOEnvio(ultimoBot: string): boolean {
  const t = String(ultimoBot ?? '');
  return /¿[^?]*\bretir\w*[^?]*\b(env[ií]\w*|domicilio)[^?]*\?/i.test(t) || /¿[^?]*\b(env[ií]\w*|domicilio)[^?]*\bretir\w*[^?]*\?/i.test(t);
}

/** El mensaje del cliente elige retiro o envío (o da una dirección). */
export function eligeRetiroOEnvio(texto: string): boolean {
  const t = String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/\b(retir\w*|busc\w*|paso|pasamos|voy|vamos|sucursal|local|saint|castex|st)\b/.test(t)) return true;
  if (/\b(envi\w*|mand\w*|traer\w*|traelo|domicilio|delivery|a casa|a mi casa|entrega\w*)\b/.test(t)) return true;
  // una dirección: calle + número
  return /[a-z]{3,}\s+\d{2,5}\b/.test(t) && !/^\s*\d+\s/.test(t) && !/\b(ml|cc|l|lt|kg|gr|litros?)\b/.test(t);
}

/**
 * ¿El cliente eligió ESTA modalidad en algún mensaje? Retiro: lo dijo con
 * palabras (retiro, paso a buscar, por la sucursal…). Envío: lo pidió, o la
 * dirección del pedido aparece en lo que escribió. Una cantidad con medida
 * ("Branca 750") no es una dirección (banco 25/9/2026).
 */
export function eligioModalidad(tipo: string, direccion: string, mensajes: string[]): boolean {
  const norm = (x: string) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const textos = mensajes.map(norm);
  if (tipo === 'pickup') return textos.some((t) => /\b(retir\w*|busc\w*|paso|pasamos|voy|vamos|sucursal|local|saint|castex)\b/.test(t));
  if (textos.some((t) => /\b(envi\w*|mand\w*|traer\w*|traelo|domicilio|delivery|a casa|a mi casa|entrega\w*)\b/.test(t))) return true;
  const calleNumero = norm(direccion).match(/([a-z]{3,})\s+(\d{1,5})\b/);
  return !!calleNumero && textos.some((t) => t.includes(calleNumero[1]) && t.includes(calleNumero[2]));
}

// ============================================================
// EL ÚLTIMO ENVÍO DE UN CLIENTE QUE YA COMPRÓ (Jaqui, 2/12/2026: «¿es necesario que le vuelva a
// preguntar cada vez adónde hay que mandarlo y el nombre? eso no debería ya tenerlo en la memoria»).
// identificar_cliente trae la dirección y el nombre del último envío; el bot los propone en una
// línea («¿Te lo mandamos a …, a nombre de …?») y un «sí» alcanza para armar el resumen.
// ============================================================
const sinTildes = (x: string) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** La dirección y el nombre guardados, limpios: sin la marca «(A CONFIRMAR: …)» y sin un nombre de WhatsApp con números. */
export function envioGuardado(direccion: unknown, nombre: unknown): { direccion: string; nombre?: string } | null {
  const dir = String(direccion ?? '').replace(/\s*\(\s*a confirmar[^)]*\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!/[a-záéíóúñ]/i.test(dir) || !/\d/.test(dir)) return null;
  const n = String(nombre ?? '').replace(/\s+/g, ' ').trim();
  return { direccion: dir, ...(n.length >= 2 && n.length <= 60 && !/\d/.test(n) ? { nombre: n } : {}) };
}

const RE_SI_A_LA_PROPUESTA = /^\s*(?:s[ií]+|sisi|dale|ok\w*|okey|perfecto|perfe|bueno|joya|genial|b[aá]rbaro|correcto|exacto|ah[ií]|a esa|esa|la misma|como siempre|confirmo|de una)\b/;

/** El bot le propuso la dirección guardada y el cliente dijo que sí (sin otra dirección ni «retiro»). */
export function aceptoLaDireccionPropuesta(direccion: string, ultimoBot: string, textoCliente: string): boolean {
  const pares = [...sinTildes(direccion).matchAll(/([a-z]{3,})\s+(\d{1,5})\b/g)].map((m) => `${m[1]} ${m[2]}`);
  const bot = sinTildes(ultimoBot);
  const t = sinTildes(textoCliente);
  if (!pares.length || !/\?/.test(bot) || !pares.every((p) => bot.includes(p))) return false;
  if (/\b(no|nop|retir\w*|busc\w*|paso a)\b/.test(t)) return false;
  return RE_SI_A_LA_PROPUESTA.test(t);
}
