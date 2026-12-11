// EL FORMATO VERDADERO DE UNA IMAGEN, POR SUS PRIMEROS BYTES (11/12/2026).
// Juampi: «El bot de WhatsApp no puede responder · Falló el servicio de IA». No se había caído la IA:
// un cliente (Aura Distribuidora) mandó una imagen que WhatsApp marcó image/jpeg y era de otro
// formato, y la API la rechazó (400: «The image was specified using the image/jpeg media type, but
// the image appears to be a …»). El bot tomaba ese rechazo por una caída y le decía al equipo que
// atienda todo a mano. Ahora el formato sale del archivo, no de lo que dice WhatsApp ni del nombre.
// Lo usan todos los lugares que le pasan una imagen a la IA (bot, comprobantes, facturas, compras).

export type TipoDeImagen = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
const QUE_LEE_LA_IA: readonly string[] = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Los primeros bytes de un Buffer o de un base64 (sin decodificar todo). */
function cabecera(datos: Buffer | string): Buffer {
  if (Buffer.isBuffer(datos)) return datos.subarray(0, 16);
  // 24 caracteres de base64 = 18 bytes; se saca un «data:…;base64,» si viniera
  const b64 = String(datos ?? '').replace(/^data:[^,]*,/, '').slice(0, 24);
  try { return Buffer.from(b64, 'base64'); } catch { return Buffer.alloc(0); }
}

/** El formato que dicen los bytes; null si no es ninguno de los que lee la IA. */
export function tipoDeImagen(datos: Buffer | string): TipoDeImagen | null {
  const b = cabecera(datos);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.toString('ascii', 0, 6))) return 'image/gif';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * El media_type para la IA: el de los bytes; si los bytes no dicen nada, el declarado si la IA lo
 * lee; si no, jpeg (como hasta ahora).
 */
export function tipoParaLaIA(datos: Buffer | string, declarado?: string | null): TipoDeImagen {
  const real = tipoDeImagen(datos);
  if (real) return real;
  const d = String(declarado ?? '').split(';')[0].trim().toLowerCase().replace('image/jpg', 'image/jpeg');
  return (QUE_LEE_LA_IA.includes(d) ? d : 'image/jpeg') as TipoDeImagen;
}

/** ¿La API rechazó el pedido por una imagen (dañada, de un formato que no lee, demasiado grande)? */
export function esRechazoDeImagen(e: unknown): boolean {
  const err = e as { status?: unknown; message?: unknown } | null;
  return Number(err?.status) === 400 && /\bimage\b|media.?type|base64/i.test(String(err?.message ?? ''));
}

/** El aviso que reemplaza a la imagen que no se pudo abrir: el modelo sabe que existió y pide otra. */
export const IMAGEN_QUE_NO_ABRE = '[el cliente mandó una imagen que no se pudo abrir: si hace falta verla, pedile que la mande de nuevo; si no, seguí con lo demás]';

/** Saca las imágenes de los mensajes (en el lugar) y pone el aviso. Devuelve cuántas sacó. */
export function sacarImagenes(mensajes: { content: unknown }[]): number {
  let n = 0;
  for (const m of mensajes) {
    if (!Array.isArray(m.content)) continue;
    m.content = m.content.map((b: any) => {
      if (b?.type !== 'image') return b;
      n++;
      return { type: 'text', text: IMAGEN_QUE_NO_ABRE };
    });
  }
  return n;
}
