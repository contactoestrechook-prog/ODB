// ALTA DE CUENTA DESDE LA TIENDA WEB (Leandro, 11/12/2026: «falta que el cliente se pueda crear una cuenta:
// número de DNI, domicilio, si es barrio lote y fracción»).
//
// El domicilio queda como ya lo escribe el sistema en las fichas y los envíos: «Barrio Santa Inés, Lote 76»
// (+ «, Fracción 9» si tiene), y el nombre del barrio aparte en clientes.barrio (zona de reparto). Si vive
// en la calle: «Perito Moreno 551, Canning».
//
// CUIDADO con las fichas que ya existen (el cliente compró en la caja y nunca abrió la cuenta): cualquiera que
// sepa un DNI puede abrir la cuenta de ese DNI. Por eso el alta solo COMPLETA lo que la ficha no tiene: nunca
// pisa el nombre, el WhatsApp ni el domicilio que ya están. Si pisara el WhatsApp, el bot reconocería al
// desconocido como el dueño de la ficha (y su cuenta corriente).
import { BadRequestException } from '@nestjs/common';
import { celularWhatsapp } from '../comun/whatsapp';
import { textoONulo } from '../comun/texto-limpio';

export type DatosDeAlta = {
  telefono?: string;
  /** barrio cerrado: el nombre, el lote y (si tiene) la fracción */
  barrio?: string;
  lote?: string;
  fraccion?: string;
  /** en la calle: calle y número, y la localidad */
  calle?: string;
  localidad?: string;
};

const linea = (v: unknown, tope: number) => textoONulo(v, { unaLinea: true })?.slice(0, tope).trim() || null;

/** El WhatsApp como lo guarda el sistema (549 + 10 cifras); null si no vino; error si vino mal. */
export function telefonoDeAlta(crudo: unknown): string | null {
  if (crudo == null || String(crudo).trim() === '') return null;
  const d = celularWhatsapp(String(crudo));
  if (!/^549\d{10}$/.test(d)) throw new BadRequestException('Revisá el WhatsApp: la característica y el número, 10 cifras en total, sin el 0 ni el 15');
  return d;
}

/** «Barrio Santa Inés, Lote 76, Fracción 9» y el barrio aparte; o la calle. Nada si no vino ninguno. */
export function domicilioDeAlta(d: DatosDeAlta): { domicilio: string | null; barrio: string | null } {
  const barrio = linea(d.barrio, 60)?.replace(/^barrio\s+(privado\s+)?/i, '').trim() || null;
  const lote = linea(d.lote, 12)?.replace(/^lote\s*/i, '') || null;
  const fraccion = linea(d.fraccion, 12)?.replace(/^(fracci[oó]n|fr\.?)\s*/i, '') || null;
  if (barrio) {
    if (!lote) throw new BadRequestException('Falta el lote');
    return { domicilio: [`Barrio ${barrio}`, `Lote ${lote}`, ...(fraccion ? [`Fracción ${fraccion}`] : [])].join(', '), barrio };
  }
  const calle = linea(d.calle, 120);
  if (calle) {
    const localidad = linea(d.localidad, 60);
    return { domicilio: localidad ? `${calle}, ${localidad}` : calle, barrio: null };
  }
  return { domicilio: null, barrio: null };
}

/** De lo nuevo, solo lo que la ficha existente tiene vacío (nunca se pisa un dato que ya está). */
export function soloLoQueFalta(existente: Record<string, unknown>, nuevos: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(nuevos)) {
    if (v == null || v === '') continue;
    const actual = existente[k];
    if (actual == null || String(actual).trim() === '') patch[k] = v;
  }
  return patch;
}
