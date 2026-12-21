// ============================================================
// FIAMBRERÍA ESPERA AL DÍA DE LA ENTREGA (Leandro, 21/12/2026: «silencia ya odb la alarma»,
// «ponelo en pausa»; se le propuso que la alarma de fiambrería espere hasta el día de la entrega
// y contestó «Sí, armalo»).
// El caso: DOM-0419E11E5CF5, 2 Combo Picada Box para el martes 22, entró el lunes 21 a las 14:57 y
// sonó 37 minutos sin parar para algo que se prepara al otro día.
// La regla: el pedido que se entrega OTRO DÍA no suena cuando entra. Espera en «Para otro día»
// (Salón › Armar pedidos), a la vista y sin sonar, y suena como siempre —al máximo y sin parar—
// desde que abre el local el día de la entrega, si nadie lo tomó antes.
// Ante la duda, suena: sin fecha, con una fecha que no se entiende, o si es para el mismo día.
// ============================================================

import { cuandoLegible } from '../comun/cuando';
import { diaBA, limitesDelDia } from './fiambreria-entrega';

/** La ventana de fiambrería: lo de las últimas 12 h (lo de ayer ya no es un pedido que entra). */
export const FIAMBRERIA_HASTA_MS = 12 * 3600_000;
/** Si no se puede leer a qué hora abre el local. */
const ABRE_SI_NO_SE_SABE = '08:00';

export type HorarioDeSucursal = { id: string; abre?: string | null; horario_por_dia?: Record<string, { abre?: string | null } | null> | null };
type PedidoConDia = { creado_en: string; entrega_fecha?: string | null; sucursal_id?: string | null; fiambreria_en?: string | null };

const hora = (t: unknown): string | null => /^([01]\d|2[0-3]):[0-5]\d/.exec(String(t ?? ''))?.[0] ?? null;

/** A qué hora abre el local ese día («08:30»). Sin sucursal en el pedido, la que abre primero. */
export function abreEseDia(dia: string, sucursalId: string | null | undefined, sucursales: HorarioDeSucursal[]): string {
  const semana = String(new Date(`${dia}T12:00:00-03:00`).getUTCDay());
  const suya = sucursales.filter((s) => s.id === sucursalId);
  const horas = (suya.length ? suya : sucursales).map((s) => hora(s.horario_por_dia?.[semana]?.abre) ?? hora(s.abre)).filter((h): h is string => !!h);
  return horas.sort()[0] ?? ABRE_SI_NO_SE_SABE;
}

/** Desde cuándo suena un pedido que entró para otro día; null si suena apenas entra. */
export function suenaDesde(p: PedidoConDia, sucursales: HorarioDeSucursal[]): Date | null {
  const dia = String(p.entrega_fecha ?? '').slice(0, 10);
  if (!limitesDelDia(dia)) return null;
  const entro = Date.parse(p.creado_en);
  if (Number.isNaN(entro) || diaBA(entro) >= dia) return null;
  return new Date(`${dia}T${abreEseDia(dia, p.sucursal_id, sucursales)}:00-03:00`);
}

/** ¿Todavía espera a su día? (no va a la ventana que suena; va a «Para otro día») */
export function esperaSuDia(p: PedidoConDia, sucursales: HorarioDeSucursal[], ahora: number): boolean {
  const desde = suenaDesde(p, sucursales);
  return !!desde && ahora < desde.getTime();
}

/**
 * ¿Va en la ventana? Lo que nadie tomó: lo de las últimas 12 h y lo que se entrega hoy, aunque haya
 * entrado hace días. Lo que tomé yo: 12 h desde que entró o desde que lo tomé.
 */
export function vaEnLaVentana(p: PedidoConDia, mio: boolean, ahora: number): boolean {
  const reciente = (t?: string | null) => !!t && ahora - Date.parse(t) <= FIAMBRERIA_HASTA_MS;
  if (reciente(p.creado_en)) return true;
  return mio ? reciente(p.fiambreria_en) : String(p.entrega_fecha ?? '').slice(0, 10) === diaBA(ahora);
}

/** «el martes 22/12 a las 08:00» */
export function cuandoSuena(p: PedidoConDia, sucursales: HorarioDeSucursal[]): string | null {
  const dia = String(p.entrega_fecha ?? '').slice(0, 10);
  return suenaDesde(p, sucursales) ? `${cuandoLegible(dia, null)} a las ${abreEseDia(dia, p.sucursal_id, sucursales)}` : null;
}
