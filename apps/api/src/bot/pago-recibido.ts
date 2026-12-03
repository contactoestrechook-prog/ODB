// QUÉ ES CADA PAGO QUE ENTRA POR WHATSAPP, Y CÓMO SE CUENTA (Leandro, 30/11/2026, con la
// captura de «Cobros a ingresar»: «Juan Pablo no entiende nada, dice que le entró el pago y
// no el pedido; más allá de eso súper desprolijo todo el texto, escrito todo junto»).
//
// Lo que pasó ese día con Ailin («Campos 169», línea local):
//   15:02  el bot le pasó la lista: $52.700, o $47.430 por transferencia. Faltaba que dijera
//          si retiraba o quería envío, y a nombre de quién;
//   15:04  preguntó si podía sumar lo de Fruit para llegar al mínimo (le contestaron 15:49);
//   15:46  pidió el alias y el bot se lo dio: sin el resumen de preparar_pedido no veía
//          ninguna compra en curso, y la regla del 21/11 (el alias, con el pedido listo) no saltó;
//   15:47  transfirió $52.700: $5.270 de más. Como era un cliente conocido, el pago entró a
//          «Cobros a ingresar» como si bajara una deuda, aunque no tiene cuenta corriente;
//   16:45  se aprobó y le quedaron $52.700 a favor. El pedido se entregó y nunca se cargó.
//
// Desde entonces:
//   1) la lista con total que el bot mostró ES una compra en curso, aunque no haya resumen;
//   2) a «Cobros a ingresar» van SOLO los pagos de quien tiene cuenta corriente (lo mismo que
//      ya exigía la caja al cargar uno a mano);
//   3) si pagó una compra y no hay pedido cargado, suena en la caja (confirmo-sin-pedido.ts);
//   4) el aviso se arma con los datos, en renglones, y no con el párrafo del modelo.

import { leerResumenDePedido } from '../comun/cartel-pedido';
import { pesos } from './comercio';
import { esperaRetiroOEnvio } from './entrega';
import { enOraciones } from '../comun/texto-claro';

export { enOraciones };

export type CompraEnArmado = {
  /** «1 × D.V. Catena Pinot-Pinot» */
  renglones: string[];
  total: number;
  /** El total pagando por transferencia, si es menos que el de lista. */
  totalTransferencia: number | null;
  faltaEntrega: boolean;
  faltaNombre: boolean;
  /** (3/12/2026) la lista todavía va sin precios: el total no se sabe (`total` = 0). */
  sinPrecios?: boolean;
};

/** Hasta qué antigüedad la última lista con total es una compra en curso. */
export const HORAS_DE_LA_COMPRA = 24;

/** Algo que dijo la casa en la charla. Lo que escribe una persona trae su hora (`en`); lo del bot, no. */
export type DeLaCasa = { texto: string; en?: string | null };

/**
 * ¿Ese mensaje es de las últimas 24 horas? La charla guardada no vence: sin mirarlo, la lista de la
 * semana pasada hacía pasar por «compra sin cargar» el comprobante de hoy de una compra en el local.
 * `recientes`: lo que respondió el bot en esas horas (bot_mensajes). Lo que no se sabe, no cuenta.
 */
export function esDeHacePoco(m: DeLaCasa, recientes: Set<string>, ahora = Date.now()): boolean {
  const en = m.en ? Date.parse(m.en) : NaN;
  if (!Number.isNaN(en)) return ahora - en < HORAS_DE_LA_COMPRA * 3600_000;
  return recientes.has(m.texto);
}

const RE_CODIGO_DE_PEDIDO = /\b(?:DOM|PICKUP|RET)-[A-Z0-9]{4,16}\b/;
const RE_PIDE_NOMBRE = /a nombre de qui[eé]n/i;
const RE_PIDE_ENTREGA = /c[oó]mo prefer[ií]s recibirlo/i;

function totalPorTransferencia(mensaje: string, total: number): number | null {
  // los renglones pueden traer su propio precio en efectivo: cuenta solo el del total
  const sinRenglones = mensaje.split('\n').filter((l) => !/^\s*[•·*-]\s/.test(l)).join('\n');
  const m = /\$\s?(\d{1,3}(?:\.\d{3})+|\d+)\s+(?:por|en)\s+(?:efectivo\s+o\s+)?transferencia/i.exec(sinRenglones)
    ?? /transferencia:?\s*\$\s?(\d{1,3}(?:\.\d{3})+|\d+)/i.exec(sinRenglones);
  const n = m ? Number(m[1].replace(/\./g, '')) : 0;
  return n > 0 && n < total ? n : null;
}

/** Los renglones de una lista de productos SIN precios («• 2 × Milanesa Pane de Peceto x 1 kg»). */
function renglonesSinPrecio(mensaje: string): string[] {
  const vinetas = String(mensaje ?? '').split('\n').map((l) => l.trim()).filter((l) => /^[•·]\s*\S/.test(l));
  if (!vinetas.length || vinetas.some((l) => /\$\s?\d/.test(l))) return [];
  return vinetas.map((l) => l.replace(/^[•·]\s*/, '').trim());
}

/**
 * Lo que el cliente está comprando según la última lista que le mostró el bot (`delBot`: lo que
 * dijo la casa, lo más nuevo primero). null si no hay, o si después de esa lista ya hubo un pedido
 * con su código.
 * (3/12/2026) También una lista SIN precios: mientras la lista no está completa el bot la muestra
 * sin valores (TODAVIA_SIN_PRECIOS, pedido de Jaqui del 2/12), y sin esto un «Transferencia,
 * recordame el alias» en el medio no era una compra: Vany (La Providencia 287) recibió el alias y
 * el CBU antes del total, transfirió y el pedido entró recién con el comprobante, sin que el local
 * pudiera ver si tenía todo (regla del 21/11: el alias va con el pedido listo).
 */
export function compraEnArmado(delBot: string[]): CompraEnArmado | null {
  const mensajes = (delBot ?? []).map((m) => String(m ?? ''));
  for (let i = 0; i < mensajes.length; i += 1) {
    if (RE_CODIGO_DE_PEDIDO.test(mensajes[i])) return null;
    const desdeLaLista = mensajes.slice(0, i + 1);
    const r = leerResumenDePedido(mensajes[i], { aceptarDiferencia: true });
    if (r?.renglones.length && r.total > 0) {
      return {
        renglones: r.renglones.map((x) => `${String(x.cantidad).replace('.', ',')} × ${x.nombre}`),
        total: r.total,
        totalTransferencia: totalPorTransferencia(mensajes[i], r.total),
        faltaEntrega: !r.entrega && desdeLaLista.some((m) => esperaRetiroOEnvio(m) || RE_PIDE_ENTREGA.test(m)),
        faltaNombre: !r.entrega && desdeLaLista.some((m) => RE_PIDE_NOMBRE.test(m)),
      };
    }
    const sinPrecio = renglonesSinPrecio(mensajes[i]);
    if (sinPrecio.length) {
      return {
        renglones: sinPrecio,
        total: 0,
        totalTransferencia: null,
        faltaEntrega: desdeLaLista.some((m) => esperaRetiroOEnvio(m) || RE_PIDE_ENTREGA.test(m)),
        faltaNombre: desdeLaLista.some((m) => RE_PIDE_NOMBRE.test(m)),
        sinPrecios: true,
      };
    }
  }
  return null;
}

/** Lo que falta para poder armar el pedido, para volver a preguntárselo al cliente. */
export function preguntaQueFalta(c: CompraEnArmado, minimoEnvio: number): string {
  const nada = !c.faltaEntrega && !c.faltaNombre;
  const noLlega = c.total < minimoEnvio;
  return [
    c.faltaEntrega || nada ? '¿Lo retirás en la sucursal Saint Thomas o querés envío?' : '',
    (c.faltaEntrega || nada) && noLlega && !c.sinPrecios ? `El envío es para pedidos desde $${pesos(minimoEnvio)} y este suma $${pesos(c.total)}.` : '',
    c.faltaNombre || nada ? '¿A nombre de quién lo dejo?' : '',
  ].filter(Boolean).join(' ');
}

/** Lo que falta, dicho para la casa. */
export function loQueFalta(c: CompraEnArmado | null | undefined): string[] {
  if (!c) return [];
  return [c.faltaEntrega ? 'si retira o se lo enviamos' : '', c.faltaNombre ? 'a nombre de quién' : ''].filter(Boolean);
}

export type Diferencia = { tono: 'bien' | 'ojo'; texto: string };

/** Lo que transfirió contra lo que tenía que transferir. Sin monto o sin total, no se sabe. */
export function diferenciaDelPago(monto: number | null | undefined, esperado: { total: number; totalTransferencia?: number | null } | null | undefined): Diferencia | null {
  const pago = Math.round(Number(monto) || 0);
  const total = Math.round(Number(esperado?.total) || 0);
  if (!(pago > 0) || !(total > 0)) return null;
  const conDescuento = Math.round(Number(esperado?.totalTransferencia) || 0);
  const hayDescuento = conDescuento > 0 && conDescuento < total;
  const debia = hayDescuento ? conDescuento : total;
  const cuanto = hayDescuento ? `por transferencia eran $${pesos(debia)}` : `el total era $${pesos(debia)}`;
  if (pago === debia) return { tono: 'bien', texto: `Transfirió justo: ${cuanto}.` };
  if (pago > debia) return { tono: 'ojo', texto: `Transfirió $${pesos(pago - debia)} de más: ${cuanto}.` };
  return { tono: 'ojo', texto: `Faltan $${pesos(debia - pago)}: ${cuanto}.` };
}

/** Qué es el pago: de la cuenta corriente, de un pedido cargado, de una compra SIN pedido, o suelto. */
export type DestinoDelPago = 'cuenta' | 'pedido' | 'sin_pedido' | 'suelto';

export function destinoDelPago(p: { cuenta: boolean; pedido: boolean; compra: boolean }): DestinoDelPago {
  if (p.cuenta) return 'cuenta';
  if (p.pedido) return 'pedido';
  return p.compra ? 'sin_pedido' : 'suelto';
}

/**
 * ¿Este pago es de la compra que todavía no está cargada? El de una cuenta corriente puede ser de
 * su deuda: ahí cuenta solo si es justo el total de la compra (el de lista o el de transferencia).
 */
export function pagaLaCompra(monto: number | null | undefined, compra: CompraEnArmado | null | undefined, conCuenta: boolean): boolean {
  if (!compra) return false;
  if (!conCuenta) return true;
  const pago = Math.round(Number(monto) || 0);
  return pago > 0 && (pago === Math.round(compra.total) || pago === Math.round(compra.totalTransferencia ?? 0));
}

export type DatosDelPago = {
  destino: DestinoDelPago;
  monto: number | null;
  compra?: CompraEnArmado | null;
  pedido?: { codigo: string | null; total: number; totalTransferencia?: number | null } | null;
  cuenta?: { titular: string; saldo: number; enCobros: boolean } | null;
  /** lo que resumió el modelo */
  motivo: string;
};

/** El aviso del pago en renglones: primero qué es y qué hay que hacer; al final, lo que anotó el bot. */
export function renglonesDelPago(p: DatosDelPago): string[] {
  const r: string[] = [];
  if (p.destino === 'sin_pedido') {
    const compra = p.compra ?? null;
    r.push('⚠ El pedido NO está cargado.');
    for (const x of compra?.renglones ?? []) r.push(`• ${x}`);
    const dif = diferenciaDelPago(p.monto, compra);
    if (dif) r.push(dif.tono === 'ojo' ? `⚠ ${dif.texto}` : dif.texto);
    const falta = loQueFalta(compra);
    if (falta.length) r.push(`Falta saber ${falta.join(' y ')}.`);
  } else if (p.destino === 'pedido' && p.pedido) {
    r.push(`Es del pedido ${p.pedido.codigo ?? 'que ya está cargado'} ($${pesos(p.pedido.total)}).`);
    const dif = diferenciaDelPago(p.monto, p.pedido);
    if (dif) r.push(dif.tono === 'ojo' ? `⚠ ${dif.texto}` : dif.texto);
  } else if (p.destino === 'cuenta' && p.cuenta) {
    const saldo = Math.round(p.cuenta.saldo);
    r.push(`Cuenta corriente de ${p.cuenta.titular}: ${saldo > 0 ? `debe $${pesos(saldo)}` : saldo < 0 ? `tiene $${pesos(-saldo)} a favor` : 'no debe nada'}.`);
    if (p.cuenta.enCobros) r.push('Quedó en Clientes → Cobros a ingresar para aprobar.');
    if (p.compra) r.push('⚠ Es justo el total de lo que está comprando, y el pedido NO está cargado:', ...p.compra.renglones.map((x) => `• ${x}`));
  }
  const anotado = enOraciones(p.motivo);
  if (anotado.length) r.push('', 'Lo que anotó el bot:', ...anotado);
  return r[0] === '' ? r.slice(1) : r;
}
