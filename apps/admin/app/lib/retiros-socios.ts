// Retiro de mercadería de los socios (3/12/2026): lo que comparten la pantalla y su planilla.

export type Periodo = 'mes' | 'mes-pasado' | 'anio' | 'todo';
export const PERIODOS: { valor: Periodo; etiqueta: string }[] = [
  { valor: 'mes', etiqueta: 'Este mes' },
  { valor: 'mes-pasado', etiqueta: 'Mes pasado' },
  { valor: 'anio', etiqueta: 'Este año' },
  { valor: 'todo', etiqueta: 'Todo' },
];

export type Socio = { id: string; nombre: string };
export type TotalSocio = { socioId: string; nombre: string; retiros: number; productos: number; totalCosto: number; totalPrecio: number };
export type RenglonRetiro = { id: number; sku: string | null; nombre: string; porPeso: boolean; cantidad: number; costo: number; precio: number | null };
export type Retiro = {
  id: number;
  creadoEn: string;
  socioId: string;
  socioNombre: string;
  sucursal: string | null;
  nota: string | null;
  totalCosto: number;
  totalPrecio: number;
  anotadoPor: string | null;
  anulado: boolean;
  anuladoEn: string | null;
  anuladoPor: string | null;
  motivoAnulacion: string | null;
  items: RenglonRetiro[];
};
export type DatosRetiros = {
  periodo: Periodo;
  socios: Socio[];
  resumen: { socios: TotalSocio[]; totalCosto: number; totalPrecio: number; retiros: number };
  retiros: Retiro[];
  puedeAnular: boolean;
};

/** «Jaqueline cuadrado» → «Jaqueline Cuadrado». */
export function nombreLindo(n: string): string {
  return String(n ?? '')
    .trim()
    .split(/\s+/)
    .map((p) => (p ? p.charAt(0).toLocaleUpperCase('es-AR') + p.slice(1) : p))
    .join(' ');
}

/** «2», «1,25» (lo que va por peso con hasta 3 decimales). */
export function cantidadLegible(n: number): string {
  return Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });
}

/** La cantidad como la escriben: «2», «1,5», «0.750». */
export function cantidadEscrita(v: string): number | null {
  const t = String(v ?? '').trim().replace(/\s/g, '');
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** «Malbec ×6, Queso ×0,5 y 2 más». */
export function queSeLlevo(items: RenglonRetiro[], max = 2): string {
  const primeros = items.slice(0, max).map((i) => `${i.nombre} ×${cantidadLegible(i.cantidad)}`);
  const resto = items.length - primeros.length;
  return resto > 0 ? `${primeros.join(', ')} y ${resto} más` : primeros.join(', ');
}

const centavos = (n: number) => Math.round(n * 100) / 100;
export const subtotal = (cantidad: number, unitario: number) => centavos(cantidad * unitario);

/** Para bajar en Excel: un renglón por producto, separado por «;» y con coma decimal. */
export function csvRetiros(retiros: Retiro[]): string {
  const celda = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const plata = (n: number | null) => (n == null ? '' : n.toFixed(2).replace('.', ','));
  const cant = (n: number) => String(Number(n.toFixed(3))).replace('.', ',');
  const filas: string[] = [];
  for (const r of [...retiros].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))) {
    const d = new Date(r.creadoEn);
    const dia = d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
    for (const i of r.items) {
      filas.push([
        dia,
        String(r.id),
        nombreLindo(r.socioNombre),
        r.sucursal ?? '',
        i.nombre,
        i.sku ?? '',
        cant(i.cantidad),
        plata(i.costo),
        plata(subtotal(i.cantidad, i.costo)),
        plata(i.precio),
        plata(i.precio == null ? null : subtotal(i.cantidad, i.precio)),
        r.anulado ? 'Anulado' : 'Vigente',
        r.nota ?? '',
      ].map(celda).join(';'));
    }
  }
  const cabecera = 'Fecha;Retiro N.º;Socio;Sucursal;Producto;Código;Cantidad;Costo unitario;Al costo;Precio de góndola;A precio de góndola;Estado;Nota';
  return `﻿${[cabecera, ...filas].join('\r\n')}\r\n`;
}
