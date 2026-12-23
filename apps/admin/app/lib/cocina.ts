// EL TABLERO DE FIAMBRERÍA (Leandro, 23/12/2026, con la foto de la compu del local: «es muy poco
// intuitiva esa pantalla de fiambrería, tiene que ser como mc donalds»). La lista mostraba juntos el
// pedido de hoy, el del 28 y uno de hace cinco días, todos en rojo con «118:25:17». Acá se decide en
// qué parte del tablero va cada uno. Se prueba en apps/api/src/salon/cocina.spec.ts.

type Pedido = {
  asignadoEn: string; empezadoEn?: string | null; entregaFecha?: string | null; entregaFranja?: string | null;
  items: { productoId: string; nombre: string; cantidad: number; enCarro: number }[];
};
/** hacer: es para hoy · preparando: ya lo empezaron · adelante: es para otro día · viejo: era para un día que ya pasó */
export type Parte = 'hacer' | 'preparando' | 'adelante' | 'viejo';

export const diaDe = (t: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(t));
const horaDe = (t: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hourCycle: 'h23' }).format(new Date(t)));

export function parteDe(p: Pedido, ahora: number): Parte {
  if (p.empezadoEn || p.items.some((i) => i.enCarro > 0)) return 'preparando';
  const hoy = diaDe(ahora);
  const dia = p.entregaFecha || diaDe(p.asignadoEn);
  return dia > hoy ? 'adelante' : dia < hoy ? 'viejo' : 'hacer';
}

/** Hace cuántos minutos espera; null si lo pidieron otro día para hoy (ahí manda la franja, no el reloj). */
export function minutosEsperando(p: Pedido, ahora: number): number | null {
  if (diaDe(p.asignadoEn) !== diaDe(ahora)) return null;
  return Math.max(0, Math.floor((ahora - Date.parse(p.asignadoEn)) / 60_000));
}

/** Primero lo que ya se espera; lo que retiran a la tarde, después mientras sea de mañana. Más adelante, por día. */
export function enOrden<T extends Pedido>(lista: T[], ahora: number): T[] {
  const deTarde = (p: Pedido) => (/tarde|noche/i.test(p.entregaFranja ?? '') && horaDe(ahora) < 13 ? 1 : 0);
  return [...lista].sort((a, b) => String(a.entregaFecha ?? '').localeCompare(String(b.entregaFecha ?? '')) * (parteDe(a, ahora) === 'adelante' ? 1 : 0)
    || deTarde(a) - deTarde(b) || Date.parse(a.asignadoEn) - Date.parse(b.asignadoEn));
}

/** Cuánto hay que hacer de cada cosa, sumando todos los pedidos: lo que más, primero. */
export function totales(lista: Pedido[]): { productoId: string; nombre: string; cantidad: number }[] {
  const t = new Map<string, { productoId: string; nombre: string; cantidad: number }>();
  for (const i of lista.flatMap((p) => p.items)) {
    const falta = i.cantidad - i.enCarro;
    if (falta <= 0) continue;
    const ya = t.get(i.productoId) ?? { productoId: i.productoId, nombre: i.nombre, cantidad: 0 };
    t.set(i.productoId, { ...ya, cantidad: ya.cantidad + falta });
  }
  return [...t.values()].sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'));
}

// La ventana verde «Lo estás preparando» no repite lo que ya está en el tablero. La alarma no se toca:
// lo que nadie tomó sigue saliendo en la ventana y sonando.
export const EVENTO_TABLERO = 'odb:tablero-fiambreria';
let mostrados: string[] = [];
export const enElTablero = () => mostrados;
export function mostrarEnElTablero(ids: string[]) {
  if (ids.join() === mostrados.join()) return;
  mostrados = ids;
  window.dispatchEvent(new Event(EVENTO_TABLERO));
}
