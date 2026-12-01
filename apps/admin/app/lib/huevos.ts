// LA RUTA DE LOS HUEVOS (Leandro, 1/12/2026): administración pasa cajones, fiambrería los
// recibe y los divide. Acá, las medidas y la cuenta que se ve mientras se carga; la que vale
// es la de la base (db/migracion-huevos-ruta.sql), con las mismas medidas.
// Se prueba en apps/api/src/salon/huevos.spec.ts.

/** Las compras del 13/11 (medio cajón = 6 maples) y del 24/11/2026 (1 cajón = 12 maples). */
export const MAPLES_POR_CAJON = 12;
export const HUEVOS_POR_MAPLE = 30;
export const HUEVOS_POR_DOCENA = 12;
export const HUEVOS_POR_MEDIA = 6;

export type Division = { enteros: number; docenas: number; medias: number; rotos: number };
export const SIN_DIVIDIR: Division = { enteros: 0, docenas: 0, medias: 0, rotos: 0 };

/**
 * Con lo que tiene fiambrería (maples y sueltos), qué queda después de dividir. Primero se
 * usan los sueltos y después se abren los maples justos. `faltan` > 0: no alcanza.
 */
export function cuentaDeHuevos(maples: number, sueltos: number, d: Division): { van: number; faltan: number; maples: number; sueltos: number } {
  const sinEnteros = d.docenas * HUEVOS_POR_DOCENA + d.medias * HUEVOS_POR_MEDIA + d.rotos;
  const van = d.enteros * HUEVOS_POR_MAPLE + sinEnteros;
  const faltan = Math.max(0, van - maples * HUEVOS_POR_MAPLE - sueltos);
  if (faltan) return { van, faltan, maples, sueltos };
  const abrir = Math.ceil(Math.max(0, sinEnteros - sueltos) / HUEVOS_POR_MAPLE);
  return { van, faltan: 0, maples: maples - d.enteros - abrir, sueltos: sueltos + abrir * HUEVOS_POR_MAPLE - sinEnteros };
}
