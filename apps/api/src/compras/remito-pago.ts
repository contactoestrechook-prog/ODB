// SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026: «sumar mercaderia por remito que se llame»).
// Las reglas sin base: cómo se pagó, quién puede sacar plata de qué caja y qué dice el motivo.
// La base hace lo mismo y en una sola transacción (db/migracion-sumar-por-remito.sql): esto es
// para contestar en castellano antes de tocar nada y para armar los textos.

export const FORMAS_DE_PAGO = ['a_pagar', 'caja', 'caja_dueno', 'otro'] as const;
export type FormaDePago = (typeof FORMAS_DE_PAGO)[number];
// los mismos códigos del pago de una factura (forma-pago.ts): si llega la factura, el pago pasa tal cual
export const MEDIOS_OTRO = ['transferencia', 'mp', 'cheque', 'otro'] as const;
export type MedioOtro = (typeof MEDIOS_OTRO)[number];

export const NOMBRE_DEL_MEDIO: Record<string, string> = {
  efectivo: 'efectivo', transferencia: 'transferencia', mp: 'Mercado Pago', cheque: 'cheque', otro: 'otro medio',
};

export type PagoPedido = { forma?: unknown; monto?: unknown; medio?: unknown; nota?: unknown; sesionId?: unknown };
export type PagoRevisado = { forma: FormaDePago; monto: number; medio: MedioOtro | null; nota: string | null; sesionId: string | null };

/**
 * El proveedor con el que se carga lo que se hace en ODB («Produccion Propia ODB»). Eso no se le
 * compra a nadie: entra sin costo y sin decir cómo se pagó (Leandro, 23/12/2026). La base mira lo
 * mismo (db/migracion-produccion-propia-sin-pago.sql).
 */
export const esProveedorPropio = (nombre: unknown) =>
  /produccion\s+propia/.test(String(nombre ?? '').toLowerCase().replace(/ó/g, 'o'));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «¿Cómo se pagó?»: lo que falta, en castellano, o el pago listo para la base. */
export function revisarPago(p: PagoPedido | null | undefined, opciones: { aPagar?: boolean } = {}): PagoRevisado | string {
  const forma = String(p?.forma ?? '') as FormaDePago;
  if (!FORMAS_DE_PAGO.includes(forma) || (forma === 'a_pagar' && opciones.aPagar === false)) return 'Elegí cómo se pagó';
  const monto = Math.round(Number(p?.monto) * 100) / 100;
  if (!Number.isFinite(monto) || monto <= 0) return forma === 'a_pagar' ? 'Poné cuánto queda a pagar (mayor a cero)' : 'Poné cuánto se pagó (mayor a cero)';
  if (monto >= 1e10) return 'El monto es demasiado grande: revisalo';
  const nota = String(p?.nota ?? '').trim().replace(/\s+/g, ' ').slice(0, 200) || null;
  let medio: MedioOtro | null = null;
  let sesionId: string | null = null;
  if (forma === 'caja') {
    sesionId = String(p?.sesionId ?? '').trim();
    if (!UUID.test(sesionId)) return 'Elegí de qué caja salió la plata';
  }
  if (forma === 'otro') {
    medio = String(p?.medio ?? '') as MedioOtro;
    if (!MEDIOS_OTRO.includes(medio)) return 'Elegí con qué se pagó';
    if (medio === 'otro' && !nota) return 'Contá con qué se pagó';
  }
  return { forma, monto, medio, nota, sesionId };
}

/**
 * ¿Puede esta persona sacar plata de esta caja abierta? Con llave (Caja Administración), solo quien
 * la tiene: ni el rol de dueño alcanza (caja.service.ts). Sin llave, quien la abrió, un gerente o un dueño.
 */
export function puedeSacarDeLaCaja(
  sesion: { usuarioId: string | null; permiso: string | null },
  persona: { id: string; roles: readonly string[]; permisos: readonly string[] },
): boolean {
  const llave = String(sesion.permiso ?? '').trim();
  if (llave) return persona.permisos.includes(llave);
  return sesion.usuarioId === persona.id || persona.roles.some((r) => r === 'gerente' || r === 'dueno');
}

const cantidad = (n: number) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });
/** Hasta cuántos productos se nombran en el motivo de la caja. */
export const PRODUCTOS_EN_EL_MOTIVO = 8;

/**
 * Lo que queda escrito en la caja: qué remito, de quién y qué entró. En renglones (la caja lo
 * muestra con TextoClaro). La caja del dueño es una planilla: un renglón corto, hasta 200 letras.
 */
export function motivosDelPago(r: { numero?: string | null; proveedor: string | null; renglones: { nombre: string; cantidad: number }[] }) {
  const remito = r.numero?.trim() ? `el remito ${r.numero.trim()}` : 'un remito sin número';
  const quien = r.proveedor?.trim() || 'sin proveedor';
  const nombrados = r.renglones.slice(0, PRODUCTOS_EN_EL_MOTIVO).map((x) => `${cantidad(x.cantidad)} × ${x.nombre}`);
  const resto = r.renglones.length - nombrados.length;
  const caja = [
    `Pago de mercadería por ${remito}`,
    `Proveedor: ${quien}`,
    ...nombrados,
    ...(resto > 0 ? [`y ${resto === 1 ? 'otro producto' : `${resto} productos más`}`] : []),
  ].join('\n');
  const productos = r.renglones.length === 1 ? '1 producto' : `${r.renglones.length} productos`;
  const dueno = `Mercadería por ${remito} · ${quien} · ${productos}`.slice(0, 200);
  return { caja, dueno };
}

/** Cómo se pagó, para una persona: «En efectivo de Caja Administración», «Queda a pagar». */
export function textoDelPago(p: { forma?: string | null; medio?: string | null; caja?: string | null; nota?: string | null }): string {
  switch (p.forma) {
    case 'a_pagar': return 'Queda a pagar';
    case 'produccion_propia': return 'Producción propia: no se paga';
    case 'caja': return p.caja ? `En efectivo de la ${p.caja}` : 'En efectivo de una caja';
    case 'caja_dueno': return 'Lo pagó el dueño (caja del dueño)';
    case 'otro': return p.medio === 'otro' ? `Con otro medio${p.nota ? `: ${p.nota}` : ''}` : `Con ${NOMBRE_DEL_MEDIO[p.medio ?? ''] ?? 'otro medio'}`;
    default: return 'Sin anotar';
  }
}
