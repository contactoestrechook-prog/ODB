import { renglonesClaros, telefonoDeVerdad, textoSinRuido } from '../comun/texto-claro';
import { rutaDeAdjunto } from '../bot/consultas-caja';
import { sinEmoji } from '../avisos-celular/aviso-celular';

// UN AVISO DE LA CAMPANITA, LISTO PARA LEER (Leandro, 1/12/2026: «no quiero más cosas así en
// todo el sistema de ODB»). En 60 días había cientos con el número interno de WhatsApp
// («Consulta de +104054189498448»), párrafos pegados, enlaces de 300 letras y errores de
// programa. Se ordena al leerlo, así también se ordenan los de antes. Lo usan la campanita y el
// aviso que llega al celular.

export type AlertaGuardada = { titulo?: string | null; detalle?: string | null; referencia?: any };
export type ContactoDelAviso = { nombre?: string | null; nombre_wa?: string | null; telefono_real?: string | null } | null | undefined;

/** El chat del que salió el aviso, en números: así está en bot_contactos. */
export const chatDelAviso = (a: AlertaGuardada): string | null => String(a.referencia?.telefono ?? '').replace(/\D/g, '') || null;

/** Cómo se nombra a quien escribió: el nombre, su teléfono de verdad, o nada. */
export function quienEscribio(a: AlertaGuardada, contacto?: ContactoDelAviso): string | null {
  const nombre = String(contacto?.nombre ?? contacto?.nombre_wa ?? a.referencia?.nombre ?? '').trim();
  // hay contactos guardados con el número interno como nombre: eso no es un nombre
  if (nombre && !/^\+?\d{14,}$/.test(nombre.replace(/[\s-]/g, ''))) return nombre;
  return telefonoDeVerdad(contacto?.telefono_real) ?? telefonoDeVerdad(a.referencia?.telefono);
}

/** Todo archivo se titulaba «Mensaje de voz», aunque fuera un PDF o un video (solo 11 de 240 eran audios). */
function archivoBienRotulado(titulo: string, detalle: string): { titulo: string; detalle: string } {
  const que = /^Mensaje de voz de /.test(titulo) ? /mand[oó] un (archivo|video)/i.exec(detalle)?.[1]?.toLowerCase() : null;
  if (!que) return { titulo, detalle };
  return {
    titulo: titulo.replace(/^Mensaje de voz/, que === 'video' ? 'Video' : 'Archivo'),
    detalle: detalle.replace('Escuchalo', 'Abrilo'),
  };
}

export function alertaParaMostrar<T extends AlertaGuardada>(a: T, contacto?: ContactoDelAviso) {
  const quien = quienEscribio(a, contacto);
  const r = archivoBienRotulado(String(a.titulo ?? ''), String(a.detalle ?? ''));
  return {
    ...a,
    // sin el emoji: la campanita ya tiene su ícono, y el 🔴 de lo urgente lo pinta de rojo
    titulo: sinEmoji(textoSinRuido(r.titulo, quien)) || 'Aviso',
    urgente: a.referencia?.urgente === true || String(a.titulo ?? '').startsWith('🔴'),
    renglones: renglonesClaros(r.detalle, quien),
    /** El archivo que mandó el cliente (ruta en bot-adjuntos): se firma al mostrarlo, así no vence. */
    adjunto: rutaDeAdjunto(a.referencia?.enlace ?? a.referencia?.comprobanteUrl)
      ?? rutaDeAdjunto(/https?:\/\/\S*\/bot-adjuntos\/\S+/.exec(String(a.detalle ?? ''))?.[0]),
  };
}

/** Lo mismo para una tanda, con los contactos de una sola consulta. Si falla, salen igual, sin el nombre. */
export async function alertasParaMostrar<T extends AlertaGuardada>(db: any, alertas: T[]) {
  const chats = [...new Set(alertas.map(chatDelAviso).filter((c): c is string => !!c))];
  const contactos = new Map<string, ContactoDelAviso>();
  if (chats.length) {
    const { data } = await db.from('bot_contactos').select('telefono, nombre, nombre_wa, telefono_real').in('telefono', chats)
      .then((r: any) => r, () => ({ data: null }));
    for (const c of (data ?? []) as any[]) contactos.set(String(c.telefono), c);
  }
  return alertas.map((a) => alertaParaMostrar(a, contactos.get(chatDelAviso(a) ?? '')));
}
