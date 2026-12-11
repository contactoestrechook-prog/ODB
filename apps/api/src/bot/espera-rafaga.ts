// RÁFAGAS DE WHATSAPP (8/10/2026). Pedido de Leandro: «tiene que esperar entre
// un minuto, un minuto y medio antes de contestar de último».
//
// El caso: Los Talas, Lote 15, mandó 5 mensajes en 14 segundos («6 BIDONES DE
// AGUA», «15 PACK DE VILLAVICENCIO», «1 PACK DE 6 DE LECHE PROTEIN», «les dejo un
// pedido para el lote 15», «Saludooos»). La cola por conversación contestaba cada
// uno por separado, sin saber que venían más: fueron 5 respuestas en 3 minutos,
// que repetían el pedido y volvían a pedir el nombre. Desde el lado del cliente,
// el bot «le volvía a escribir» sin que él contestara.
//
// Ahora, por WhatsApp, cada mensaje espera SILENCIO desde el último del mismo chat,
// sin pasar TOPE desde el primero, y la charla corre UNA vez con todo junto.
// Acá solo están las cuentas, sin estado: el estado vive en BotService
// (charlaWhatsapp).

export type MensajeDeRafaga = {
  linea?: string;
  numeroLinea?: string;
  telefono: string;
  mensaje?: string;
  mensajeId?: string;
  archivoBase64?: string;
  mimeType?: string;
  archivoUrl?: string;
  vistaPreviaDeVideo?: boolean;
  deAudio?: boolean;
};

/**
 * CUÁNTO TARDA EN CONTESTAR (Leandro, 11/12/2026: «el bot tiene que esperar 45
 * segundos siempre para responder», y enseguida «entonces que demore 75
 * segundos»). Medido ese día con la espera en 30 s: mediana 38 s y 140 de 155
 * respuestas antes de los 45 s; la más rápida, a los 7 s (un segundo archivo
 * soltaba la ráfaga anterior en el acto).
 *
 * Lo manda el código, no una variable del servidor (la vieja ODB_BOT_ESPERA_SEG
 * ya no se lee):
 * - SILENCIO: 60 s sin que el cliente escriba, y el bot arma la respuesta con
 *   todo junto (sin pasar el TOPE de 3 minutos desde el primero de la ráfaga);
 * - DEMORA: ninguna respuesta suya sale antes de los 75 s del último mensaje del
 *   cliente. Si la armó antes, la guarda; si el cliente escribe mientras tanto,
 *   se corre (ver BotService.esperarLaDemora).
 *
 * ODB_BOT_SIN_ESPERA=1 contesta al instante: SOLO para las pruebas.
 */
export const SILENCIO_MS = 60_000;
export const DEMORA_MS = 75_000;
export const TOPE_MS = 180_000;

export function esperaDeRafaga(env: Record<string, string | undefined> = process.env): { esperaMs: number; topeMs: number; demoraMs: number } {
  if (env.ODB_BOT_SIN_ESPERA === '1') return { esperaMs: 0, topeMs: 0, demoraMs: 0 };
  return { esperaMs: SILENCIO_MS, topeMs: TOPE_MS, demoraMs: DEMORA_MS };
}

/** Cuánto falta para contestar: `esperaMs` desde ahora (el último mensaje), sin pasar `topeMs` desde el primero. */
export function msHastaContestar(primero: number, ahora: number, esperaMs: number, topeMs: number): number {
  return Math.max(0, Math.min(esperaMs, primero + topeMs - ahora));
}

/** Cuánto falta para poder MANDAR: `demoraMs` desde el último mensaje del cliente (sin dato, nada). */
export function msHastaPoderMandar(ultimoDelCliente: number | undefined, ahora: number, demoraMs: number): number {
  if (!ultimoDelCliente || demoraMs <= 0) return 0;
  return Math.max(0, ultimoDelCliente + demoraMs - ahora);
}

/** Un segundo archivo cierra la ráfaga: charla() mira un archivo por turno. */
export function cierraLaRafaga(pendientes: MensajeDeRafaga[], nuevo: MensajeDeRafaga): boolean {
  return !!nuevo.archivoBase64 && pendientes.some((d) => !!d.archivoBase64);
}

/**
 * Los mensajes de una ráfaga en un solo turno: los textos en orden, separados
 * por salto de línea, el archivo si vino alguno y el id del ÚLTIMO mensaje (el
 * que lleva la respuesta).
 */
export function juntarRafaga(pendientes: MensajeDeRafaga[]): MensajeDeRafaga {
  if (!pendientes.length) throw new Error('ráfaga vacía');
  const ultimo = pendientes[pendientes.length - 1];
  if (pendientes.length === 1) return ultimo;
  const conArchivo = pendientes.find((d) => !!d.archivoBase64);
  const textos = pendientes.map((d) => String(d.mensaje ?? '').trim()).filter(Boolean);
  const juntado: MensajeDeRafaga = {
    linea: ultimo.linea,
    numeroLinea: ultimo.numeroLinea,
    telefono: ultimo.telefono,
    mensaje: textos.join('\n'),
    mensajeId: ultimo.mensajeId,
  };
  if (conArchivo) {
    juntado.archivoBase64 = conArchivo.archivoBase64;
    juntado.mimeType = conArchivo.mimeType;
    juntado.archivoUrl = conArchivo.archivoUrl;
    if (conArchivo.vistaPreviaDeVideo) juntado.vistaPreviaDeVideo = true;
  }
  if (pendientes.some((d) => d.deAudio)) juntado.deAudio = true;
  return juntado;
}
