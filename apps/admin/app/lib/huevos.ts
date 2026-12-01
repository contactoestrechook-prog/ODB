// LOS HUEVOS, EN FIAMBRERÍA (Leandro, 1/12/2026). Las medidas y la cuenta que se ve mientras
// se carga; la que vale es la de la base (db/migracion-huevos-fiambreria.sql), con las
// mismas medidas. Se prueba en apps/api/src/salon/huevos.spec.ts.

/** Las compras del 13/11 (medio cajón = 6 maples) y del 24/11/2026 (1 cajón = 12 maples). */
export const MAPLES_POR_CAJON = 12;
export const HUEVOS_POR_MAPLE = 30;
export const HUEVOS_POR_DOCENA = 12;
export const HUEVOS_POR_MEDIA = 6;

export type Armado = { maples: number; docenas: number; medias: number; rotos: number };

/** Cuántos huevos hay para repartir, cuántos van y cuántos quedan sueltos (negativo: faltan). */
export function cuentaDeHuevos(sueltos: number, a: Armado): { hay: number; van: number; quedan: number } {
  const hay = sueltos + a.maples * HUEVOS_POR_MAPLE;
  const van = a.docenas * HUEVOS_POR_DOCENA + a.medias * HUEVOS_POR_MEDIA + a.rotos;
  return { hay, van, quedan: hay - van };
}

/** ¿Hay algo anotado y alcanza? */
export function sePuedeAnotar(sueltos: number, a: Armado): boolean {
  return a.maples + a.docenas + a.medias + a.rotos > 0 && cuentaDeHuevos(sueltos, a).quedan >= 0;
}
