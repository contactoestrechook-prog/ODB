// «¿QUIÉN LO ARMA?» CON EL SISTEMA ABIERTO (Leandro, 5/12/2026).
//
// Jaqui le asignó una picada a Romina (fiambrería) y en fiambrería no les
// apareció: la compu de fiambrería está entrada como «Fiambre ODB» y Romina no
// abría el sistema desde el 3/12. Desde el 20/11 cada uno ve solo lo asignado a
// SU usuario, así que el pedido quedó a nombre de alguien sin ninguna pantalla.
//
// Por eso la lista de a quién asignar dice, de cada uno, si tiene el sistema
// abierto ahora (la SEÑAL de conexiones_equipo: la pantalla de armado abre sola
// lo asignado aunque nadie toque nada) y en qué aparato, o cuándo lo tuvo
// abierto por última vez. Con eso el panel avisa antes de asignar a quien no lo
// va a ver. Sin base ni red: quien-lo-arma.spec.ts lo prueba.

import { estadoDePersona, type FilaConexion } from '../conexiones/conexiones';

export type SistemaDe = {
  /** tiene el sistema abierto en algún aparato (aunque nadie lo esté tocando) */
  abierto: boolean;
  /** dónde lo tiene abierto; cerrado, dónde lo usó la última vez */
  aparatos: string[];
  /** la última vez que el sistema estuvo abierto (null: nunca, desde que se mide) */
  ultimaVez: string | null;
  /** cerrado porque tocó «Salir»: cuándo (5/12/2026) */
  salioEn: string | null;
  /** la hora del servidor, para decir «hoy», «ayer» o «el 3/12» sin depender del reloj de la compu */
  ahora: string;
};

/** Cómo está el sistema de cada persona, según sus filas de conexiones_equipo. */
export function sistemaDe(filas: FilaConexion[], ahora: number): SistemaDe {
  const p = estadoDePersona(filas, ahora);
  const abierto = p.estado === 'en_linea' || p.estado === 'sin_usar';
  return { abierto, aparatos: p.aparatos, ultimaVez: p.ultimaSenal, salioEn: p.salioEn, ahora: new Date(ahora).toISOString() };
}

/**
 * Orden de la lista: salón y fiambrería primero (son los que arman), depósito al
 * final; dentro de cada grupo, primero quien tiene el sistema abierto. Sin el
 * dato (sistema null: la medición no respondió), el orden de siempre.
 */
export function ordenQuienLoArma<T extends { area: string; sistema: SistemaDe | null }>(gente: T[]): T[] {
  const abierto = (g: T) => Number(g.sistema?.abierto === true);
  return [...gente].sort((a, b) => Number(a.area === 'deposito') - Number(b.area === 'deposito') || abierto(b) - abierto(a));
}
