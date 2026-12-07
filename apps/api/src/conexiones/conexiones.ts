// QUIÉN ESTÁ CONECTADO (Leandro, 1/12/2026: «necesitamos un módulo para ver qué
// usuarios están online, los que están offline, cuándo fue la última vez»).
//
// El panel consulta solo cada pocos segundos: si eso fuera «en línea», una compu
// prendida sin nadie figuraría conectada toda la noche. Por eso hay dos datos:
//   · la SEÑAL: el sistema está abierto en ese aparato;
//   · el USO: una persona tocó la pantalla o escribió.
// Acá van las cuentas, sin base ni red (conexiones.spec.ts las prueba).

export const APARATOS = ['computadora', 'celular', 'tablet'] as const;
export type Aparato = (typeof APARATOS)[number];

/** La señal sale una vez por minuto; con la pestaña escondida, el navegador la puede demorar hasta dos. */
export const ABIERTO_MS = 3 * 60_000;
/** Si lo tocó en los últimos 5 minutos, lo está usando. */
export const EN_USO_MS = 5 * 60_000;

export type EstadoConexion = 'en_linea' | 'sin_usar' | 'desconectado' | 'sin_registro';
export type FilaConexion = {
  aparato: string;
  ultima_senal: string;
  ultimo_uso: string | null;
  pantalla: string | null;
  /** cuándo tocó «Salir» en ese aparato (5/12/2026); null si nunca */
  cerrada_en?: string | null;
};
export type Tramo = { aparato: string; desde: string; hasta: string };
export type TramoDelDia = { desde: string; hasta: string; aparatos: string[] };

export function aparatoValido(v: unknown): Aparato | null {
  return APARATOS.includes(v as Aparato) ? (v as Aparato) : null;
}

/** Solo la ruta de la pantalla («/caja»): sin lo que va después del «?» ni nada raro. */
export function pantallaLimpia(v: unknown): string | null {
  const ruta = String(v ?? '').split(/[?#]/)[0].trim();
  return ruta.length <= 120 && /^\/[\w/-]*$/.test(ruta) ? ruta : null;
}

const ms = (v: string | null | undefined) => (v ? Date.parse(v) : Number.NaN);

/** Tocó «Salir» en ese aparato después de la última señal: la sesión está cerrada. */
const salio = (f: FilaConexion) => ms(f.cerrada_en) >= ms(f.ultima_senal);

/**
 * EL SISTEMA QUEDA SIEMPRE ABIERTO (Leandro, 5/12/2026: «Tiene que quedar siempre abierto, ya lo
 * hablamos»). Juan Pablo: «quiero asignarles algo y no están en línea… salen del programa sin
 * cerrarlo y a mí me aparecen off line». Hasta ese día «abierto» era una señal de los últimos 3
 * minutos: el celular que pasaba a WhatsApp o se bloqueaba dejaba de mandarla y a los 3 minutos
 * figuraba cerrado (Camila, Milagros, Belén y Sabrina, a las 13:52, con el sistema abierto hoy).
 * La sesión no vence ([[odb-sesion-no-vence]]): si entró hoy y no tocó «Salir», lo tiene abierto,
 * aunque el celular esté guardado. Se cierra con «Salir», o al terminar el día si no volvió a entrar.
 */
export function sesionAbierta(f: FilaConexion, ahora: number): boolean {
  const senal = ms(f.ultima_senal);
  return !Number.isNaN(senal) && diaDe(senal) === diaDe(ahora) && !salio(f);
}

/** Cómo está UN aparato: en línea (lo está tocando), abierto (entró hoy y no salió) o desconectado. */
function estadoDeAparato(f: FilaConexion, ahora: number): EstadoConexion {
  if (salio(f)) return 'desconectado';
  if (ahora - ms(f.ultima_senal) <= ABIERTO_MS && ahora - ms(f.ultimo_uso) <= EN_USO_MS) return 'en_linea';
  return sesionAbierta(f, ahora) ? 'sin_usar' : 'desconectado';
}

/**
 * Cómo está la persona, mirando aparato por aparato. No se mezclan: si guardó el
 * celular hace 4 minutos y en el local quedó una compu abierta sin nadie, no está
 * en línea.
 */
export function estadoDePersona(filas: FilaConexion[], ahora: number): {
  estado: EstadoConexion;
  ultimaSenal: string | null;
  ultimoUso: string | null;
  /** dónde está (o dónde estuvo la última vez que lo usó) */
  aparatos: string[];
  pantalla: string | null;
  /** desconectado porque tocó «Salir»: cuándo (null si no salió, o si después volvió a entrar) */
  salioEn: string | null;
} {
  if (!filas.length) return { estado: 'sin_registro', ultimaSenal: null, ultimoUso: null, aparatos: [], pantalla: null, salioEn: null };
  const conEstado = filas.map((f) => ({ f, estado: estadoDeAparato(f, ahora) }));
  const estado = (['en_linea', 'sin_usar', 'desconectado'] as const).find((e) => conEstado.some((x) => x.estado === e))!;
  const porUso = [...filas].sort((a, b) => (ms(b.ultimo_uso) || 0) - (ms(a.ultimo_uso) || 0) || ms(b.ultima_senal) - ms(a.ultima_senal));
  // conectado: todos los aparatos en los que está así; desconectado: el último que usó
  const deAhora = conEstado.filter((x) => x.estado === estado).map((x) => x.f);
  const actual = porUso.find((f) => deAhora.includes(f))!;
  return {
    estado,
    ultimaSenal: [...filas].sort((a, b) => ms(b.ultima_senal) - ms(a.ultima_senal))[0].ultima_senal,
    ultimoUso: porUso[0].ultimo_uso,
    aparatos: estado === 'desconectado' ? [porUso[0].aparato] : porUso.filter((f) => deAhora.includes(f)).map((f) => f.aparato),
    pantalla: estado === 'desconectado' ? porUso[0].pantalla : actual.pantalla,
    salioEn: estado === 'desconectado'
      ? filas.filter(salio).map((f) => String(f.cerrada_en)).sort((a, b) => ms(b) - ms(a))[0] ?? null
      : null,
  };
}

/* --------------------------------------------------------------- los días */

const ZONA = 'America/Argentina/Buenos_Aires';
const DIA_MS = 86_400_000;

/** «2026-12-01», el día de Buenos Aires. */
export const diaDe = (cuando: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(cuando));
/** Las 0 h de ese día en Buenos Aires (sin horario de verano: siempre -03:00). */
export const inicioDelDia = (dia: string): number => Date.parse(`${dia}T00:00:00-03:00`);

/**
 * Lo que usó el sistema ese día. Lo que cruza la medianoche se parte; lo que se
 * pisa (la compu y el celular a la vez) se junta, para no contar dos veces el
 * mismo rato.
 */
export function tramosDelDia(tramos: Tramo[], dia: string): TramoDelDia[] {
  const desdeDia = inicioDelDia(dia);
  const hastaDia = desdeDia + DIA_MS;
  const delDia = tramos
    .map((t) => ({ aparato: t.aparato, desde: Math.max(ms(t.desde), desdeDia), hasta: Math.min(ms(t.hasta), hastaDia), entra: ms(t.desde) < hastaDia && ms(t.hasta) >= desdeDia }))
    .filter((t) => t.entra)
    .sort((a, b) => a.desde - b.desde);
  const juntos: { desde: number; hasta: number; aparatos: string[] }[] = [];
  for (const t of delDia) {
    const ultimo = juntos[juntos.length - 1];
    if (ultimo && t.desde <= ultimo.hasta) {
      ultimo.hasta = Math.max(ultimo.hasta, t.hasta);
      if (!ultimo.aparatos.includes(t.aparato)) ultimo.aparatos.push(t.aparato);
    } else {
      juntos.push({ desde: t.desde, hasta: t.hasta, aparatos: [t.aparato] });
    }
  }
  return juntos.map((t) => ({ desde: new Date(t.desde).toISOString(), hasta: new Date(t.hasta).toISOString(), aparatos: t.aparatos }));
}

/** Los minutos de uso de esos tramos. Un toque suelto cuenta como un minuto. */
export function minutosDeUso(tramos: TramoDelDia[]): number {
  return tramos.reduce((suma, t) => suma + Math.max(1, Math.round((ms(t.hasta) - ms(t.desde)) / 60_000)), 0);
}

/** Cada día del período, de hoy para atrás; los días sin uso también van (con la lista vacía). */
export function usoPorDia(tramos: Tramo[], ahora: number, dias: number): { dia: string; minutos: number; tramos: TramoDelDia[] }[] {
  const hoy = inicioDelDia(diaDe(ahora));
  return Array.from({ length: dias }, (_, i) => {
    const dia = diaDe(hoy - i * DIA_MS);
    const delDia = tramosDelDia(tramos, dia);
    return { dia, minutos: minutosDeUso(delDia), tramos: delDia };
  });
}
