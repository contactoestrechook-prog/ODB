// La lista de conciliaciones: cómo se agrupa y qué se puede hacer con varias elegidas a la vez
// (1/12/2026). Se prueba en apps/api/src/recepcion/conciliaciones-pantalla.spec.ts.

type Corto = { id: string; nombre: string };
export type Tarjeta = {
  id: string;
  clase: 'recepcion' | 'cruce' | 'remito' | 'factura';
  estado: 'revisar' | 'espera' | 'lista' | 'sin_factura';
  proveedor: Corto | null; sucursal: Corto | null; fecha: string;
  recepciones: {
    id: string; numero: number; comprobante: string; quien: string | null; lecturaId: string | null; tieneFoto: boolean;
    items: { sku: string | null; nombre: string; cantidad: number }[];
    sinResolver: { id: string; descripcion: string; codigo: string | null; cantidad: number; unidad?: 'u.' | 'kg' }[];
  }[];
  comprobante: { tipo: 'factura'; id: string; numero: string | null; letra?: string | null; monto?: number | null; esperaNc?: boolean; estadoPago?: string | null } | null;
  cruce: {
    renglones: { productoId: string; nombre: string; recibido: number; comprobante: number; diferencia: number; importe: number | null; tipo: 'igual' | 'falta' | 'no_llego' | 'sobra' | 'no_figura' }[];
    iguales: number; conDiferencia: number; aReclamar: number; coincide: boolean;
  } | null;
  propuestas: { tipo: 'factura'; id: string; numero: string | null; letra: string | null; creadoEn: string; coincide: boolean; conDiferencia: number; productos: number }[];
  alertas: { tipo: 'repetido' | 'factura'; texto: string; repetidos: { nombre: string; cantidad: number }[]; con: { orden: number | null; creadoEn: string; productos: number }[] }[];
  comoSeCruzo?: 'numero' | 'foto' | 'persona' | null;
  revisada?: { quien: string | null; en: string; nota: string | null } | null;
  reclamo?: string;
  remito?: {
    id: string; numero: string | null; orden: number | null; total: number; quien: string | null; sinPrecio: boolean; marcadoSinFactura: boolean; nuncaFactura: boolean; items: { sku: string | null; nombre: string; cantidad: number }[];
    // cargado con «Sumar mercadería por remito» (3/12/2026): ya dice cómo se pagó
    porRemito?: boolean; tieneFoto?: boolean; pago?: { forma: string; monto: number; texto: string } | null;
  };
  remitosPosibles?: { id: string; numero: string | null; creadoEn: string; orden: number | null }[];
};
export type Tablero = { tarjetas: Tarjeta[]; resumen: { revisar: number; espera: number; lista: number; sinFactura: number; solas: number; aReclamar: number } };

export type Agrupar = 'nada' | 'proveedor' | 'dia' | 'sucursal';
export const AGRUPAR: { valor: Agrupar; etiqueta: string }[] = [
  { valor: 'nada', etiqueta: 'Sin agrupar' }, { valor: 'proveedor', etiqueta: 'Proveedor' }, { valor: 'dia', etiqueta: 'Día' }, { valor: 'sucursal', etiqueta: 'Sucursal' },
];

const ZONA = { timeZone: 'America/Argentina/Buenos_Aires' } as const;

/** En grupos, sin cambiar el orden de las tarjetas. Los proveedores, por nombre; los días, del último al primero. */
export function agrupar(tarjetas: Tarjeta[], por: Agrupar): { clave: string; titulo: string | null; tarjetas: Tarjeta[] }[] {
  if (!tarjetas.length) return [];
  if (por === 'nada') return [{ clave: 'todas', titulo: null, tarjetas }];
  const grupos = new Map<string, { clave: string; titulo: string; tarjetas: Tarjeta[] }>();
  for (const t of tarjetas) {
    const [clave, titulo] = por === 'dia'
      ? [new Date(t.fecha).toLocaleDateString('en-CA', ZONA), new Date(t.fecha).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric', ...ZONA })]
      : por === 'proveedor' ? [t.proveedor?.id ?? 'sin', t.proveedor?.nombre ?? 'Sin proveedor']
        : [t.sucursal?.id ?? 'sin', t.sucursal?.nombre ?? 'Sin sucursal'];
    const g = grupos.get(clave) ?? { clave, titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), tarjetas: [] };
    g.tarjetas.push(t);
    grupos.set(clave, g);
  }
  return [...grupos.values()].sort((a, b) => (por === 'dia' ? b.clave.localeCompare(a.clave) : a.titulo.localeCompare(b.titulo, 'es')));
}

/** Qué se puede hacer con todas las elegidas juntas; si nada, por qué. */
export function sePuedeConVarias(ts: Tarjeta[]): { unir: boolean; revisar: boolean; sinFactura: boolean; esperar: boolean; porque: string | null } {
  const no = { unir: false, revisar: false, sinFactura: false, esperar: false, porque: null as string | null };
  if (!ts.length) return no;
  const todas = (f: (t: Tarjeta) => boolean) => ts.every(f);
  if (todas((t) => t.clase === 'recepcion')) {
    if (new Set(ts.map((t) => t.proveedor?.id)).size > 1) return { ...no, porque: 'Para juntarlas en una factura tienen que ser del mismo proveedor.' };
    if (new Set(ts.map((t) => t.sucursal?.id)).size > 1) return { ...no, porque: 'Para juntarlas en una factura tienen que ser de la misma sucursal.' };
    return { ...no, unir: true };
  }
  if (todas((t) => t.clase === 'cruce' && t.estado === 'revisar')) return { ...no, revisar: true };
  if (todas((t) => t.clase === 'remito' && t.estado === 'espera' && !t.remito?.sinPrecio)) return { ...no, sinFactura: true };
  if (todas((t) => t.clase === 'remito' && !!t.remito?.marcadoSinFactura && !t.remito?.porRemito && t.estado === 'sin_factura')) return { ...no, esperar: true };
  return { ...no, porque: ts.length > 1 ? 'Estas tarjetas no tienen una acción en común. Usá los botones de cada una.' : 'Usá los botones de la tarjeta.' };
}

const DONDE = { revisar: 'Para revisar', espera: 'En espera', lista: 'Conciliadas', sin_factura: 'Sin factura' };
/** Si lo buscado no está acá pero sí en otro estado, en cuál. */
export function enCualFalta(encontradas: Tarjeta[], estado: Tarjeta['estado']): string | undefined {
  const otros = [...new Set(encontradas.filter((t) => t.estado !== estado).map((t) => DONDE[t.estado]))];
  return otros.length ? `Sí hay en «${otros.join('» y en «')}».` : undefined;
}
