import type { Unidad } from '../../lib/recibir';
import type { ProductoCorto } from './Producto';

// Lo que hablan las pantallas de recibir y conciliar con el sistema (1/12/2026).

export type RecepcionGuardada = {
  id: string; numero: number; comprobante: string; notas: string | null;
  estado: 'espera_factura' | 'ingresado' | 'rechazado' | 'anulado' | string;
  forma: 'foto' | 'escaneo' | 'mano' | null; lecturaId: string | null; tieneFoto: boolean;
  creadoEn: string; quien: string | null; modificadoEn: string | null; modifico: string | null;
  cerradaCon: string | null; cerradaEn: string | null; motivo: string | null;
  /** pasó a bodega con «Sumar mercadería por remito», sin factura (3/12/2026) */
  cerradaPorRemito?: boolean;
  proveedor: { id: string; nombre: string } | null; sucursal: { id: string; nombre: string } | null;
  sePuedeCorregir: boolean;
  items: { sku: string | null; nombre: string; cantidad: number; papel: number | null; vencimiento: string | null; unidad?: Unidad }[];
  sinResolver: { id: string; descripcion: string; codigo: string | null; cantidad: number; papel: number | null; unidad?: Unidad; delPapel?: boolean }[];
};

export type RenglonPapel = {
  indice: number; texto: string; codigo: string | null; dice: number | null; duda: string | null; unidad: Unidad;
  producto: ProductoCorto | null; parecido: ProductoCorto | null;
};
export type FotoLeida =
  | { estado: 'procesando' }
  | { estado: 'error'; message: string | null }
  | { estado: 'listo'; lecturaId: string; proveedor: { id: string; nombre: string } | null; proveedorLeido: string | null; numero: string | null; renglones: RenglonPapel[] };

export type Previa = { id: string; numero: number; estado: string; creadoEn: string; creadoPor: string | null; productos: number; sePuedeSeguir: boolean };
/** El sistema frenó y pregunta: ese número ya está, o parece la misma entrega. */
export class YaCargada extends Error {
  constructor(public codigo: 'REPETIDA' | 'PARECIDA', mensaje: string, public previa: Previa) { super(mensaje); }
}

async function hablar<T>(ruta: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(ruta, { cache: 'no-store', ...init }); } catch { throw new Error('No hay conexión con el sistema. Lo que cargaste sigue acá: probá de nuevo.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 409 && d?.previa) throw new YaCargada(d.codigo, d.message, d.previa);
  if (!r.ok) throw new Error(Array.isArray(d?.message) ? d.message.join('. ') : d?.message ?? 'No se pudo. Probá de nuevo.');
  return d as T;
}

const de = (base: string) => ({
  pedir: <T,>(q: Record<string, string>) => hablar<T>(`${base}?${new URLSearchParams(q)}`),
  hacer: <T = { ok: boolean }>(cuerpo: Record<string, unknown>) => hablar<T>(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }),
});
export const recepciones = de('/api/recepciones');
export const conciliaciones = de('/api/conciliaciones');

export function subirFoto(archivo: File): Promise<{ lecturaId: string }> {
  const datos = new FormData();
  datos.append('archivo', archivo);
  return hablar('/api/recepciones', { method: 'POST', body: datos });
}

/** «hoy a las 11:03», «ayer a las 18:20», «el 28/11 a las 9:15» */
export function cuandoFue(iso: string, ahora = Date.now()): string {
  const zona = { timeZone: 'America/Argentina/Buenos_Aires' } as const;
  const dia = (t: number) => new Date(t).toLocaleDateString('en-CA', zona);
  const t = new Date(iso).getTime();
  const hora = new Date(t).toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit', hour12: false, ...zona });
  if (dia(t) === dia(ahora)) return `hoy a las ${hora}`;
  if (dia(t) === dia(ahora - 86_400_000)) return `ayer a las ${hora}`;
  return `el ${new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', ...zona })} a las ${hora}`;
}

/** «Juan Pablo Fernandez» → «Juan Pablo Fernandez» (los nombres se cargaron como vinieron) */
export const nombrePropio = (n: string | null | undefined) =>
  String(n ?? '').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

export function nuevaClave(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}
