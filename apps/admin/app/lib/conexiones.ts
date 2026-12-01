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

/** El nombre de la pantalla («/proveedores/123» → «Proveedores»); null si no se conoce: nunca la ruta. */
export function nombreDePantalla(ruta: string | null | undefined, titulos: Record<string, { titulo: string }>): string | null {
  let r = String(ruta ?? '').replace(/\/+$/, '');
  while (r.length > 1) {
    if (titulos[r]) return titulos[r].titulo;
    r = r.slice(0, r.lastIndexOf('/'));
  }
  return null;
}
