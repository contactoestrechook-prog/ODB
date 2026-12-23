// DÍAS CON LOS REPARTOS COMPLETOS (Leandro, 23/12/2026: «si hay pedidos para el 24 de diciembre diga
// que los repartos ya están completos y que todo es para retirar por el local»). Los días están en
// la base (sucursales.delivery_completo, db/migracion-repartos-completos.sql): acá no se escribe
// ninguno. Lo usan el bot y la tienda. Lo que carga una persona de la casa no se frena.
import { diaLegible } from '../pedidos/editar-pedido';

export type Repartos = { dias: string[]; sinDia: string | null };
const NINGUNO: Repartos = { dias: [], sinDia: null };
const dia = (v: unknown) => /^\d{4}-\d{2}-\d{2}/.exec(String(v ?? ''))?.[0] ?? null;

/** Los días completos. Si la base no contesta, ninguno: nunca frena una venta por un error. */
export async function leerRepartos(db: any): Promise<Repartos> {
  try {
    const { data, error } = await db.rpc('repartos_completos');
    if (error || !Array.isArray(data?.dias)) return NINGUNO;
    return { dias: data.dias.map(dia).filter((d: string | null): d is string => !!d), sinDia: dia(data.sin_dia) };
  } catch {
    return NINGUNO;
  }
}

/** El día de ese envío, si ya está completo; si no, null. Sin fecha, el día en que saldría pidiéndolo ahora. */
export function diaCompleto(r: Repartos, fecha?: unknown): string | null {
  const d = dia(fecha) ?? r.sinDia;
  return d && r.dias.includes(d) ? d : null;
}

export const textoRepartosCompletos = (d: string) => `Los repartos del ${diaLegible(d)} ya están completos: ese día es todo para retirar por el local.`;
