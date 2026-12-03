// Retiro de mercadería de los socios (Leandro, 3/12/2026: «retiro de mercaderia de socios, como
// retiro, hay que hacerlo como baja de stock contemplarlo y publicarlo y ordenarlo bien con
// criterio»). Las reglas sin base de datos: qué se anota, qué período se mira y cómo se suma.
//
// Criterio: no es venta (no se cobra ni se factura) ni merma (no se perdió: lo tiene el socio).
// Es un retiro del socio en mercadería: sale del stock y queda a su nombre AL COSTO del día; el
// precio de góndola va de referencia.

export type RenglonPedido = { productoId: string; cantidad: number };
export type RetiroPedido = { socioId: string; sucursalId: string; items: RenglonPedido[]; nota: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v.trim());

/** La cantidad como la escriben: «2», «1,5», «0.750». Nada raro pasa como número. */
export function cantidadEscrita(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v ?? '').trim().replace(/\s/g, '');
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Lo que llega de la pantalla, revisado. Devuelve el texto del problema si algo no está. */
export function leerRetiro(dto: any): RetiroPedido | string {
  if (!esUuid(dto?.socioId)) return 'Elegí qué socio se lo llevó';
  if (!esUuid(dto?.sucursalId)) return 'Elegí la sucursal de donde salió';
  const crudos = Array.isArray(dto?.items) ? dto.items : [];
  if (!crudos.length) return 'Sumá al menos un producto';
  if (crudos.length > 200) return 'Son demasiados productos para un solo retiro (más de 200)';
  const porProducto = new Map<string, number>();
  for (const r of crudos) {
    if (!esUuid(r?.productoId)) return 'Uno de los productos no se reconoce: sacalo y volvé a buscarlo';
    const c = cantidadEscrita(r?.cantidad);
    if (c == null || c <= 0) return 'Cada producto tiene que llevar una cantidad mayor a 0';
    if (c > 100_000) return 'Revisá la cantidad: es demasiado grande';
    const id = String(r.productoId).trim().toLowerCase();
    porProducto.set(id, Math.round(((porProducto.get(id) ?? 0) + c) * 1000) / 1000);
  }
  const nota = String(dto?.nota ?? '').trim().slice(0, 500) || null;
  return {
    socioId: String(dto.socioId).trim(),
    sucursalId: String(dto.sucursalId).trim(),
    items: [...porProducto].map(([productoId, cantidad]) => ({ productoId, cantidad })),
    nota,
  };
}

export type Periodo = 'mes' | 'mes-pasado' | 'anio' | 'todo';
export const PERIODOS: Periodo[] = ['mes', 'mes-pasado', 'anio', 'todo'];

/** El día de hoy en Buenos Aires, «AAAA-MM-DD». */
export function hoyEnBuenosAires(ahora = new Date()): string {
  return ahora.toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
}

/**
 * Desde y hasta (excluido) del período, en hora de Buenos Aires (−03:00).
 * Sin período conocido, el mes en curso. «todo»: sin límites.
 */
export function rangoDelPeriodo(periodo: unknown, hoy: string): { periodo: Periodo; desde: string | null; hasta: string | null } {
  const p: Periodo = PERIODOS.includes(periodo as Periodo) ? (periodo as Periodo) : 'mes';
  const [a, m] = hoy.split('-').map(Number);
  const primero = (anio: number, mes: number) => {
    const fecha = new Date(Date.UTC(anio, mes - 1, 1));
    return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}-01T00:00:00-03:00`;
  };
  if (p === 'todo') return { periodo: p, desde: null, hasta: null };
  if (p === 'anio') return { periodo: p, desde: `${a}-01-01T00:00:00-03:00`, hasta: `${a + 1}-01-01T00:00:00-03:00` };
  if (p === 'mes-pasado') return { periodo: p, desde: primero(a, m - 1), hasta: primero(a, m) };
  return { periodo: p, desde: primero(a, m), hasta: primero(a, m + 1) };
}

export type RetiroVisto = {
  id: number;
  socioId: string;
  socioNombre: string;
  totalCosto: number;
  totalPrecio: number;
  anulado: boolean;
  items: { cantidad: number }[];
};

export type TotalSocio = { socioId: string; nombre: string; retiros: number; productos: number; totalCosto: number; totalPrecio: number };

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Cuánto se llevó cada socio en el período (los anulados no cuentan). Todos los socios aparecen, aunque sea en $ 0. */
export function totalesPorSocio(socios: { id: string; nombre: string }[], retiros: RetiroVisto[]) {
  const por = new Map<string, TotalSocio>(socios.map((s) => [s.id, { socioId: s.id, nombre: s.nombre, retiros: 0, productos: 0, totalCosto: 0, totalPrecio: 0 }]));
  for (const r of retiros) {
    if (r.anulado) continue;
    // un socio que ya no figura igual suma lo que se llevó
    if (!por.has(r.socioId)) por.set(r.socioId, { socioId: r.socioId, nombre: r.socioNombre, retiros: 0, productos: 0, totalCosto: 0, totalPrecio: 0 });
    const t = por.get(r.socioId)!;
    t.retiros += 1;
    t.productos += r.items.length;
    t.totalCosto = centavos(t.totalCosto + r.totalCosto);
    t.totalPrecio = centavos(t.totalPrecio + r.totalPrecio);
  }
  const lista = [...por.values()];
  return {
    socios: lista,
    totalCosto: centavos(lista.reduce((s, t) => s + t.totalCosto, 0)),
    totalPrecio: centavos(lista.reduce((s, t) => s + t.totalPrecio, 0)),
    retiros: lista.reduce((s, t) => s + t.retiros, 0),
  };
}

/** Los errores de la base, en palabras del local. */
export function errorEnPalabras(mensaje: string): string {
  const m = String(mensaje ?? '');
  if (m.includes('permission denied')) return 'El sistema no tiene permiso para anotarlo: avisale a MetoGroup';
  const propios = ['Elegí', 'Sumá', 'Cada producto', 'Uno de los productos', 'Son demasiados', 'Ese retiro', 'Escribí'];
  if (propios.some((p) => m.startsWith(p))) return m;
  return `No se pudo anotar: ${m}`;
}
