// EL DÓLAR BLUE DE ÁMBITO EN LA CAJA (Leandro, 3/12/2026: «necesitamos la cotizacion dolar blu
// ambito financiero de todos los dias en caja y que el sistema haga sola la conversion para las
// cajas cuando el cliente paga en dolares»).
//
// Se lee de Ámbito (mercados.ambito.com, lo mismo que muestra su página) y, si Ámbito no contesta,
// de dolarapi.com/v1/ambito, que copia el mismo número. Acá solo lo que no habla con nadie: leer
// cada respuesta, descartar un número que no tiene sentido y decir qué valor usa la caja.

export const URL_AMBITO = 'https://mercados.ambito.com/dolar/informal/variacion';
export const URL_DOLARAPI = 'https://dolarapi.com/v1/ambito/dolares/blue';

export type LecturaDolar = { compra: number; venta: number; fechaFuente: string; via: 'ambito' | 'dolarapi' };

/** «1655,00», «1.655,00», «1655.5» o 1655 → 1655. Lo que no es un número → NaN. */
export function numeroAmbito(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? '').trim().replace(/\s|\$/g, '');
  if (!s) return NaN;
  // con coma, la coma es el decimal y los puntos son de miles
  const limpio = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return /^-?\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : NaN;
}

/** «03/12/2026 - 13:30» (hora de Buenos Aires) → ISO. Sin una fecha que se entienda, null. */
export function fechaAmbito(v: unknown): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*-\s*(\d{1,2}):(\d{2}))?/.exec(String(v ?? '').trim());
  if (!m) return null;
  const [, d, mes, a, h = '00', min = '00'] = m;
  const iso = `${a}-${mes.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${min}:00-03:00`;
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

export function leerAmbito(j: any): LecturaDolar | null {
  const compra = numeroAmbito(j?.compra);
  const venta = numeroAmbito(j?.venta);
  const fechaFuente = fechaAmbito(j?.fecha);
  if (!Number.isFinite(compra) || !Number.isFinite(venta) || !fechaFuente) return null;
  return { compra: redondear(compra), venta: redondear(venta), fechaFuente, via: 'ambito' };
}

export function leerDolarApi(j: any): LecturaDolar | null {
  const compra = numeroAmbito(j?.compra);
  const venta = numeroAmbito(j?.venta);
  const t = new Date(String(j?.fechaActualizacion ?? ''));
  if (!Number.isFinite(compra) || !Number.isFinite(venta) || Number.isNaN(t.getTime())) return null;
  return { compra: redondear(compra), venta: redondear(venta), fechaFuente: t.toISOString(), via: 'dolarapi' };
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/**
 * Por qué NO se guarda una lectura (null = se guarda). Un número roto (una coma mal leída da
 * $1,65 en vez de $1.655) cobraría mal todos los dólares: antes de guardarlo se mira que tenga
 * sentido y que no salte más de un 25 % contra la anterior.
 */
export function motivoParaDescartar(l: LecturaDolar, anterior?: { compra: number; venta: number } | null): string | null {
  if (!(l.compra >= 100 && l.compra <= 100_000)) return `la compra de $${l.compra} no tiene sentido`;
  if (!(l.venta >= l.compra && l.venta <= 100_000)) return `la venta de $${l.venta} no tiene sentido con la compra de $${l.compra}`;
  if (l.venta - l.compra > l.compra * 0.3) return `entre la compra ($${l.compra}) y la venta ($${l.venta}) hay más de un 30 %`;
  if (anterior && anterior.compra > 0 && anterior.venta > 0) {
    if (Math.abs(l.compra - anterior.compra) / anterior.compra > 0.25) return `la compra pasó de $${anterior.compra} a $${l.compra} (más de un 25 %)`;
    if (Math.abs(l.venta - anterior.venta) / anterior.venta > 0.25) return `la venta pasó de $${anterior.venta} a $${l.venta} (más de un 25 %)`;
  }
  return null;
}

// Si la última lectura buena tiene más de una hora, la lectura está fallando: la caja lo avisa.
export const VIEJA_MS = 60 * 60 * 1000;

export type FilaCotizacion = {
  id: string; compra: number | string; venta: number | string; fecha_fuente: string; via: string;
  leida_en: string; verificada_en: string;
};

export type DolarCaja = {
  id: string;
  /** el que usa la caja: la VENTA del blue (Leandro, 3/12/2026: «Con la venta») */
  valor: number;
  lado: 'venta';
  compra: number;
  venta: number;
  fuente: 'Ámbito';
  fechaFuente: string;
  verificadaEn: string;
  /** hace más de una hora que no se puede volver a leer */
  vieja: boolean;
};

export function dolarParaCaja(f: FilaCotizacion | null | undefined, ahora = new Date()): DolarCaja | null {
  if (!f) return null;
  const compra = Number(f.compra);
  const venta = Number(f.venta);
  if (!(venta > 0)) return null;
  return {
    id: f.id,
    valor: venta,
    lado: 'venta',
    compra,
    venta,
    fuente: 'Ámbito',
    fechaFuente: f.fecha_fuente,
    verificadaEn: f.verificada_en,
    vieja: ahora.getTime() - new Date(f.verificada_en).getTime() > VIEJA_MS,
  };
}

/** Una por día (la última de cada día, hora de Buenos Aires), del más nuevo al más viejo. */
export function unaPorDia(filas: FilaCotizacion[]): { dia: string; compra: number; venta: number; fechaFuente: string }[] {
  const dia = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso));
  const porDia = new Map<string, FilaCotizacion>();
  for (const f of filas) {
    const d = dia(f.fecha_fuente);
    const ya = porDia.get(d);
    if (!ya || new Date(f.fecha_fuente) > new Date(ya.fecha_fuente)) porDia.set(d, f);
  }
  return [...porDia.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([d, f]) => ({ dia: d, compra: Number(f.compra), venta: Number(f.venta), fechaFuente: f.fecha_fuente }));
}
