import { rutaDeAdjunto } from '../bot/consultas-caja';
import { enOraciones, textoSinRuido } from '../comun/texto-claro';

// UN COBRO, LISTO PARA LEER (Leandro, 30/11/2026: «súper desprolijo todo el texto, escrito
// todo junto, no se entiende»). Los cobros que venían de WhatsApp guardaban todo en la nota:
// «WhatsApp +74943001825485: … · comprobante: https://…token=…». Ese número no es un teléfono
// (es el interno de WhatsApp), el enlace vencía a la hora y la nota entera salía también
// impresa en el recibo del cliente. Los nuevos guardan cada dato por separado (`datos`,
// `comprobante_url`); los de antes se ordenan acá al leerlos, sin tocar lo guardado.
// Lo usan Cobros a ingresar, la bandeja de Aprobaciones y el recibo.

export type CobroGuardado = {
  nota?: string | null;
  comprobante_url?: string | null;
  datos?: { origen?: string | null; de?: string | null; telefono?: string | null } | null;
};

export type CobroParaMostrar = {
  porWhatsapp: boolean;
  /** quién figura en la transferencia */
  de: string | null;
  /** el teléfono de verdad, ya legible */
  telefono: string | null;
  /** la nota, una oración por renglón */
  detalle: string[];
  /** lo que dice el recibo del cliente: nunca lo que anotó el bot */
  concepto: string;
  comprobante: { bucket: string; ruta: string } | null;
};

const ADJUNTOS_DEL_BOT = 'bot-adjuntos';
const RE_NOTA_DEL_BOT = /^WhatsApp \+\d+:\s*([\s\S]*?)(?:\s*·\s*comprobante:\s*(\S+))?\s*$/;

/** Cómo se guarda el archivo que mandó el cliente: la ruta, que no vence (el enlace firmado dura una hora). */
export function guardarAdjuntoDelBot(url: string | null | undefined): string | null {
  const ruta = rutaDeAdjunto(url);
  return ruta ? `${ADJUNTOS_DEL_BOT}/${ruta}` : null;
}

export function cobroParaMostrar(c: CobroGuardado): CobroParaMostrar {
  const nota = String(c.nota ?? '').trim();
  const vieja = RE_NOTA_DEL_BOT.exec(nota);
  const porWhatsapp = c.datos?.origen === 'whatsapp' || !!vieja;
  const guardado = String(c.comprobante_url ?? '');
  const rutaVieja = vieja ? rutaDeAdjunto(vieja[2]) : null;
  const comprobante = guardado.startsWith(`${ADJUNTOS_DEL_BOT}/`)
    ? { bucket: ADJUNTOS_DEL_BOT, ruta: guardado.slice(ADJUNTOS_DEL_BOT.length + 1) }
    : guardado ? { bucket: 'comprobantes', ruta: guardado }
      : rutaVieja ? { bucket: ADJUNTOS_DEL_BOT, ruta: rutaVieja } : null;
  return {
    porWhatsapp,
    de: c.datos?.de?.trim() || null,
    telefono: c.datos?.telefono?.trim() || null,
    detalle: enOraciones(textoSinRuido(vieja ? vieja[1] : nota)),
    concepto: porWhatsapp || !nota ? 'Pago a cuenta' : nota,
    comprobante,
  };
}
