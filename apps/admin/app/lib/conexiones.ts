import { fecha, fechaISO, hora } from './formato';

// QUIÉN ESTÁ CONECTADO (Leandro, 1/12/2026). Lo que comparten el middleware, el
// aviso de uso y la pantalla de Eficiencia. Las cuentas están en la API
// (apps/api/src/conexiones); acá, el aparato y cómo se dice cada cosa.
// Se prueba en apps/api/src/conexiones/conexiones-panel.spec.ts.

export type Aparato = 'computadora' | 'celular' | 'tablet';
export type EstadoConexion = 'en_linea' | 'sin_usar' | 'desconectado' | 'sin_registro';

export type PersonaConectada = {
  id: string;
  nombre: string;
  roles: string[];
  sucursal: string | null;
  estado: EstadoConexion;
  ultimaSenal: string | null;
  ultimoUso: string | null;
  aparatos: string[];
  /** el nombre de la pantalla («Caja»), no la ruta */
  pantalla: string | null;
  hoy: { desde: string; hasta: string; minutos: number } | null;
  ultimaAccion: string | null;
};
export type Conexiones = { ahora: string; midiendoDesde: string | null; personas: PersonaConectada[] };
export type DetalleConexiones = {
  id: string;
  nombre: string;
  midiendoDesde: string | null;
  dias: { dia: string; minutos: number; tramos: { desde: string; hasta: string; aparatos: string[] }[] }[];
};

/** Encabezado con que el middleware le dice a la API desde qué aparato es. */
export const ENCABEZADO_APARATO = 'x-odb-aparato';

/** Qué aparato es, por lo que dice el navegador. */
export function aparatoDe(navegador: string | null | undefined): Aparato {
  const t = navegador ?? '';
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(t)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(t)) return 'celular';
  return 'computadora';
}

const NOMBRE_APARATO: Record<string, string> = { computadora: 'Computadora', celular: 'Celular', tablet: 'Tablet' };
/** «Computadora», «Computadora y celular». */
export function aparatosEnPalabras(aparatos: string[]): string {
  const nombres = aparatos.map((a) => NOMBRE_APARATO[a]).filter(Boolean);
  return nombres.map((n, i) => (i ? n.toLowerCase() : n)).join(' y ');
}

/**
 * Cuándo fue: «hace 12 min», «Hoy a las 14:32», «Ayer a las 20:10», «Viernes
 * 27/11 a las 12:34». Contra la hora del servidor (`ahora`), no la de la compu
 * que mira: así no cambia entre el servidor y el navegador, ni con un reloj mal puesto.
 */
export function cuandoFue(iso: string | null | undefined, ahora: string): string {
  const t = Date.parse(iso ?? '');
  const a = Date.parse(ahora);
  if (Number.isNaN(t) || Number.isNaN(a)) return '—';
  const min = Math.floor((a - t) / 60_000);
  if (min < 1) return 'Recién';
  if (min < 60) return `Hace ${min} min`;
  if (fechaISO(t) === fechaISO(a)) return `Hoy a las ${hora(t)}`;
  if (fechaISO(t) === fechaISO(a - 86_400_000)) return `Ayer a las ${hora(t)}`;
  if (a - t < 7 * 86_400_000) {
    const dia = fecha(t, 'dia').split(' ')[0];
    return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${fecha(t, 'corta')} a las ${hora(t)}`;
  }
  return `${fecha(t, 'completa')} a las ${hora(t)}`;
}

/** «8 min», «3 h», «5 h 10 min». */
export function duracion(minutos: number): string {
  const total = Math.max(0, Math.round(minutos));
  const h = Math.floor(total / 60);
  const min = total % 60;
  if (!h) return `${min} min`;
  return min ? `${h} h ${min} min` : `${h} h`;
}

/** «De 8:02 a 10:20», o «A las 8:02» si fue un toque suelto. */
export function horario(desde: string, hasta: string): string {
  const d = hora(desde);
  const h = hora(hasta);
  return d === h ? `A las ${d}` : `De ${d} a ${h}`;
}

/** «Hoy», «Ayer» o «Viernes 27 de noviembre». */
export function nombreDelDia(dia: string, ahora: string): string {
  if (dia === fechaISO(ahora)) return 'Hoy';
  if (dia === fechaISO(Date.parse(ahora) - 86_400_000)) return 'Ayer';
  const t = fecha(dia, 'dia');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Un día sin uso. «No lo usó» se dice solo de los días medidos enteros: el día en
 * que se empezó a medir pudo usarlo antes, y eso no se sabe.
 */
export function sinUso(dia: string, midiendoDesde: string | null): string {
  return midiendoDesde && dia > fechaISO(midiendoDesde) ? 'No lo usó' : 'Sin datos';
}

/** «Se mide desde hoy a las 09:30», «Se mide desde el 01/12/2026». */
export function desdeCuando(midiendoDesde: string | null, ahora: string): string {
  if (!midiendoDesde) return 'Se empieza a medir con el primer uso';
  return fechaISO(midiendoDesde) === fechaISO(ahora) ? `Se mide desde hoy a las ${hora(midiendoDesde)}` : `Se mide desde el ${fecha(midiendoDesde, 'completa')}`;
}

/* ----------------------------- «¿Quién lo arma?» con el sistema abierto */

// Leandro, 5/12/2026: Jaqui le asignó una picada a Romina (fiambrería) y en
// fiambrería no les apareció. La compu estaba entrada como «Fiambre ODB» y
// Romina no abría el sistema desde el 3/12. Cada uno ve solo lo asignado a SU
// usuario: la lista dice quién lo tiene abierto y el panel avisa antes.

/** Cómo tiene el sistema cada uno de la lista (lo arma la API: salon/quien-lo-arma.ts). */
// Abierto = entró hoy y no tocó «Salir», aunque tenga el celular guardado (Leandro, 5/12/2026:
// «Tiene que quedar siempre abierto»). salioEn: cuándo tocó «Salir», si por eso está cerrado.
export type SistemaDe = { abierto: boolean; aparatos: string[]; ultimaVez: string | null; salioEn?: string | null; ahora: string };

const EN_EL: Record<string, string> = { computadora: 'la compu', celular: 'el celular', tablet: 'la tablet' };

/** «en la compu», «en el celular y en la compu». */
export function dondeLoTiene(s: SistemaDe): string {
  const donde = s.aparatos.map((a) => EN_EL[a]).filter(Boolean);
  return donde.length ? `en ${donde.join(' y en ')}` : '';
}

/** Salió con «Salir» hoy. */
export const salioHoy = (s: SistemaDe | null | undefined): boolean => !!s?.salioEn && fechaISO(s.salioEn) === fechaISO(s.ahora);

/** Para la lista: «abierto en el celular», «salió del sistema a las 14:05», «no lo abrió hoy», «no lo abre desde el 03/12». */
export function sistemaEnPalabras(s: SistemaDe | null | undefined): string | null {
  if (!s) return null;
  if (s.abierto) return `abierto ${dondeLoTiene(s)}`.trim();
  if (salioHoy(s)) return `salió del sistema a las ${hora(s.salioEn!)}`;
  if (!s.ultimaVez) return 'sin el sistema abierto';
  const dia = fechaISO(s.ultimaVez);
  if (dia === fechaISO(s.ahora) || dia === fechaISO(Date.parse(s.ahora) - 86_400_000)) return 'no lo abrió hoy';
  return `no lo abre desde el ${fecha(s.ultimaVez, 'corta')}`;
}

/** Para el aviso: «Salió del sistema hoy a las 14:05», «No lo abrió hoy (ayer sí, hasta las 19:40)», «No lo abre desde el 03/12». */
export function ultimaVezEnPalabras(s: SistemaDe): string {
  if (salioHoy(s)) return `Salió del sistema hoy a las ${hora(s.salioEn!)}`;
  if (!s.ultimaVez) return 'No lo abrió en estos días';
  const dia = fechaISO(s.ultimaVez);
  if (dia === fechaISO(Date.parse(s.ahora) - 86_400_000)) return `No lo abrió hoy (ayer sí, hasta las ${hora(s.ultimaVez)})`;
  if (dia === fechaISO(s.ahora)) return 'No lo tiene abierto';
  return `No lo abre desde el ${fecha(s.ultimaVez, 'corta')}`;
}

/** El nombre de la pantalla («/proveedores/123» → «Proveedores»); null si no se conoce: nunca la ruta. */
export function nombreDePantalla(ruta: string | null | undefined, titulos: Record<string, { titulo: string }>): string | null {
  let r = String(ruta ?? '').replace(/\/+$/, '');
  while (r.length > 1) {
    if (titulos[r]) return titulos[r].titulo;
    r = r.slice(0, r.lastIndexOf('/'));
  }
  return null;
}
