// EL ARMADO SE ABRE SOLO UNA SOLA VEZ (Leandro, 22/12/2026, con la foto de fiambrería: «las chicas
// quieren ver los pedidos y todo el tiempo se les vuelve a esa pantalla»). El pedido asignado se abre
// solo a pantalla completa. Lo que se cerraba con la flecha se recordaba nada más que en la memoria
// de la pestaña «Armar pedidos»: al pasar por «Para entregar» o recargar se volvía a abrir, y con
// varios asignados, al cerrar uno se abría el siguiente a los 8 segundos.
//
// Ahora, al tocar la flecha, todo lo que tiene asignado en ese momento queda como visto en ese
// aparato: sigue en la lista y se abre tocándolo. Solo se abre solo lo que le asignen después.
// La marca es de la asignación (pedido + hora): si se lo vuelven a asignar, se abre de nuevo.
// Se prueba en apps/api/src/salon/armado-visto.spec.ts.

type Asignado = { id: string; asignadoEn: string };
/** pedido + hora de la asignación → cuándo se cerró */
export type Vistos = Record<string, number>;

const GUARDAR_MS = 30 * 86_400_000;
const claveDe = (p: Asignado) => `${p.id}|${p.asignadoEn}`;
const lugar = (miId: string | null) => `odb_armado_visto_${miId ?? 'yo'}`;

export const yaVisto = (v: Vistos, p: Asignado) => claveDe(p) in v;

export function conVistos(v: Vistos, pedidos: Asignado[], ahora: number): Vistos {
  // lo de más de un mes se borra solo
  const quedan = Object.fromEntries(Object.entries(v).filter(([, t]) => t > ahora - GUARDAR_MS));
  for (const p of pedidos) quedan[claveDe(p)] = ahora;
  return quedan;
}

export function sinVisto(v: Vistos, pedidoId: string): Vistos {
  return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith(`${pedidoId}|`)));
}

/** El que se abre solo: el primero asignado que todavía no vio. */
export const elQueSeAbreSolo = <T extends Asignado>(propios: T[], v: Vistos): T | null => propios.find((p) => !yaVisto(v, p)) ?? null;

export function leerVistos(miId: string | null): Vistos {
  try {
    const d = JSON.parse(localStorage.getItem(lugar(miId)) ?? '{}');
    return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  } catch { return {}; }
}
export function guardarVistos(miId: string | null, v: Vistos) {
  try { localStorage.setItem(lugar(miId), JSON.stringify(v)); } catch { /* modo privado: vale mientras no se recargue */ }
}
