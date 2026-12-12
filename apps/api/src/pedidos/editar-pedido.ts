// EDITAR UN PEDIDO QUE YA ENTRÓ (3/12/2026). Leandro, con la foto de la compu de ODB: «estos
// pedidos jaqui me está pidiendo poder editarlo». Ese día Jaqui arregló por WhatsApp con la clienta
// de DOM-C7ADBB191221 sumar hielo, que pague todo ya con un link de Mercado Pago y que llegue a las
// 11. El sistema solo dejaba sumar un producto o sacar uno si faltaba stock.
//
// La base hace todo en una transacción (editar_pedido, db/migracion-editar-pedido.sql): renglones,
// reserva de stock, total, entrega, pago, notas y la línea del historial. Acá, lógica pura: lo que
// manda la pantalla pasado en limpio, lo que se le avisa a quien arma y cómo se cuenta en el
// historial. Sin base ni red.
import { BadRequestException } from '@nestjs/common';
import { sinRestosDeMarcado } from '../comun/texto-limpio';

export type RenglonEditado = { productoId?: unknown; antes?: unknown; cantidad?: unknown };
export type EdicionPedido = {
  /** Solo los renglones que cambian. cantidad 0 = se saca; antes 0 = se suma. */
  productos?: RenglonEditado[];
  /** 'AAAA-MM-DD', o null = lo antes posible. */
  entregaFecha?: string | null;
  entregaFranja?: string | null;
  direccion?: string | null;
  /** Retiro en la sucursal o envío a domicilio (12/12/2026): pasa de uno al otro de verdad, no en una nota. */
  canal?: 'pickup' | 'domicilio' | null;
  formaPago?: string | null;
  notas?: string | null;
};

export const FORMAS_DE_PAGO = ['efectivo', 'tarjeta', 'transferencia', 'mercadopago', 'cuenta_corriente'] as const;
const FORMA_LEGIBLE: Record<string, string> = {
  efectivo: 'efectivo', tarjeta: 'tarjeta', transferencia: 'transferencia', mercadopago: 'Mercado Pago',
  cuenta_corriente: 'cuenta corriente', pedidosya: 'PedidosYa',
};
export const formaLegible = (f: unknown) => (f ? FORMA_LEGIBLE[String(f)] ?? String(f) : 'sin decir');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTAS_MAX = 2000;

/** «4», «1,5»: la cantidad como se dice, sin ceros de más. */
export const cantidadLegible = (n: unknown) => {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? String(v) : v.toLocaleString('es-AR', { maximumFractionDigits: 3 });
};
const pesos = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

/**
 * Lo que manda la pantalla, en los dos argumentos de editar_pedido. Cada campo que no viene no se
 * toca. Frena acá lo que se nota sin ir a la base (con el mensaje para la persona).
 */
export function argumentosDeEdicion(b: EdicionPedido | null | undefined): { p_renglones: { producto_id: string; antes: number; cantidad: number }[]; p_campos: Record<string, string | null> } {
  const d = b ?? {};
  const renglones: { producto_id: string; antes: number; cantidad: number }[] = [];
  const vistos = new Set<string>();
  for (const r of Array.isArray(d.productos) ? d.productos : []) {
    const id = String(r?.productoId ?? '').trim();
    if (!UUID.test(id)) throw new BadRequestException('Falta decir qué producto');
    if (vistos.has(id)) throw new BadRequestException('Un producto vino dos veces: actualizá la pantalla');
    vistos.add(id);
    const cantidad = Number(r?.cantidad);
    const antes = Number(r?.antes ?? 0);
    if (!Number.isFinite(cantidad) || cantidad < 0 || cantidad > 9999) throw new BadRequestException('Poné una cantidad de 0 a 9999');
    if (!Number.isFinite(antes) || antes < 0) throw new BadRequestException('Actualizá la pantalla y volvé a intentar');
    // hasta 3 decimales, como guarda la base (1,05 kg de queso)
    renglones.push({ producto_id: id, antes, cantidad: Math.round(cantidad * 1000) / 1000 });
  }
  if (Array.isArray(d.productos) && d.productos.length > 200) throw new BadRequestException('Son demasiados productos para un pedido');

  const campos: Record<string, string | null> = {};
  if (d.entregaFecha !== undefined) {
    const f = String(d.entregaFecha ?? '').trim() || null;
    if (f && (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`)))) throw new BadRequestException('La fecha no se entiende: elegila en el calendario');
    campos.entrega_fecha = f;
  }
  if (d.entregaFranja !== undefined) {
    const fr = String(d.entregaFranja ?? '').trim() || null;
    if (fr && fr !== 'mañana' && fr !== 'tarde') throw new BadRequestException('La franja es «mañana» o «tarde» (o sin franja)');
    campos.entrega_franja = fr;
  }
  if (d.canal !== undefined) {
    const c = String(d.canal ?? '').trim();
    if (c !== 'pickup' && c !== 'domicilio') throw new BadRequestException('Elegí retiro en la sucursal o envío a domicilio');
    campos.canal = c;
  }
  if (d.direccion !== undefined) {
    // la misma limpieza que al entrar el pedido
    const dir = sinRestosDeMarcado(d.direccion, { unaLinea: true }).slice(0, 300);
    if (!dir) throw new BadRequestException('Falta la dirección');
    campos.destino_direccion = dir;
  }
  if (d.formaPago !== undefined) {
    const f = String(d.formaPago ?? '').trim();
    if (!(FORMAS_DE_PAGO as readonly string[]).includes(f)) throw new BadRequestException('Elegí cómo paga');
    campos.forma_pago = f;
  }
  if (d.notas !== undefined) {
    const n = String(d.notas ?? '').replace(/\r\n?/g, '\n').trim();
    if (n.length > NOTAS_MAX) throw new BadRequestException(`La nota es muy larga: hasta ${NOTAS_MAX} letras`);
    campos.notas = n || null;
  }
  if (!renglones.length && !Object.keys(campos).length) throw new BadRequestException('No cambiaste nada');
  return { p_renglones: renglones, p_campos: campos };
}

/** Lo que devuelve editar_pedido. */
export type ResultadoEdicion = {
  cambios: number;
  productos?: { producto_id: string; nombre: string; sku?: string | null; antes: number; despues: number; precio: number }[];
  antes?: Record<string, unknown>;
  despues?: Record<string, unknown>;
  totalAntes: number;
  total: number;
  anulados?: number;
  estado: string;
  asignadoA: string | null;
  /** El canal y la dirección como QUEDARON (con eso se le contesta al cliente). */
  canal?: string;
  direccion?: string | null;
};

/** Un renglón que cambió, contado para quien lo arma: qué tiene que hacer con el carro. */
export function renglonParaQuienArma(p: { nombre: string; antes: number; despues: number }): string {
  const antes = Number(p.antes) || 0;
  const despues = Number(p.despues) || 0;
  if (antes === 0) return `Se sumó: ${cantidadLegible(despues)} × ${p.nombre}.`;
  if (despues === 0) return `Ya no va ${p.nombre} (eran ${cantidadLegible(antes)}): si lo cargaste, sacalo del carro.`;
  return `${p.nombre}: ahora son ${cantidadLegible(despues)} (eran ${cantidadLegible(antes)}).`;
}

/**
 * Los mensajes para quien lo está armando, uno por cambio (cada uno es un mensaje de la charla del
 * pedido: se leen en renglones). El WhatsApp muestra los últimos 4: si hay más, se juntan.
 */
export function avisoParaQuienArma(r: Pick<ResultadoEdicion, 'productos' | 'despues'>): string[] {
  const lineas = (r.productos ?? []).map(renglonParaQuienArma);
  const entrega = lineaDeRetiroOEnvio(r.despues);
  if (entrega) lineas.push(`${entrega}.`);
  if (r.despues && 'notas' in r.despues) {
    const nota = String(r.despues.notas ?? '').replace(/\s+/g, ' ').trim();
    lineas.push(nota ? `Cambió la nota del pedido: «${nota.length > 220 ? `${nota.slice(0, 217)}…` : nota}».` : 'Se borró la nota del pedido.');
  }
  if (!lineas.length) return [];
  const TOPE = 3;
  const mensajes = lineas.length > TOPE
    ? [...lineas.slice(0, TOPE - 1), `Y ${lineas.length - (TOPE - 1)} cambios más: miralos en el pedido.`]
    : lineas;
  return [...mensajes, 'Armalo con estos cambios.'];
}

/** «Pasa a envío a St Thomas Oeste lote 509 (era para retirar)» / «Pasa a retiro en la sucursal (era con envío)», o null. */
export function lineaDeRetiroOEnvio(despues: Record<string, unknown> | null | undefined): string | null {
  if (!despues || !('canal' in despues)) return null;
  return despues.canal === 'domicilio'
    ? `Pasa a envío a ${String(despues.destino_direccion ?? '').trim() || 'la dirección del pedido'} (era para retirar)`
    : 'Pasa a retiro en la sucursal (era con envío)';
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** «sábado 5/12» */
export function diaLegible(f: unknown): string {
  const s = String(f ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'lo antes posible';
  const d = new Date(`${s}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** La línea del historial: un título y cada cambio en su renglón. */
export function lineasDeEdicion(d: any): { que: string; renglones: string[] } {
  const renglones: string[] = [];
  for (const p of (Array.isArray(d?.productos) ? d.productos : []) as any[]) {
    const antes = Number(p?.antes) || 0;
    const despues = Number(p?.despues) || 0;
    const nombre = String(p?.nombre ?? 'un producto');
    if (antes === 0) renglones.push(`Sumó ${cantidadLegible(despues)} × ${nombre}`);
    else if (despues === 0) renglones.push(`Sacó ${nombre} (eran ${cantidadLegible(antes)})`);
    else renglones.push(`${nombre}: de ${cantidadLegible(antes)} a ${cantidadLegible(despues)}`);
  }
  const antes = (d?.antes ?? {}) as Record<string, unknown>;
  const despues = (d?.despues ?? {}) as Record<string, unknown>;
  if ('entrega_fecha' in despues || 'entrega_franja' in despues) {
    const cuando = (fecha: unknown, franja: unknown) => `${fecha ? diaLegible(fecha) : 'lo antes posible'}${franja ? ` a la ${franja}` : ''}`;
    const fechaAntes = 'entrega_fecha' in antes ? antes.entrega_fecha : undefined;
    const franjaAntes = 'entrega_franja' in antes ? antes.entrega_franja : undefined;
    // si cambió una sola de las dos, la otra no se sabe desde acá: se dice solo lo que cambió
    if ('entrega_fecha' in despues && 'entrega_franja' in despues) renglones.push(`Entrega: ${cuando(despues.entrega_fecha, despues.entrega_franja)} (antes: ${cuando(fechaAntes, franjaAntes)})`);
    else if ('entrega_fecha' in despues) renglones.push(`Día de entrega: ${despues.entrega_fecha ? diaLegible(despues.entrega_fecha) : 'lo antes posible'} (antes: ${fechaAntes ? diaLegible(fechaAntes) : 'lo antes posible'})`);
    else renglones.push(`Franja: ${despues.entrega_franja ?? 'sin franja'} (antes: ${franjaAntes ?? 'sin franja'})`);
  }
  const entrega = lineaDeRetiroOEnvio(despues);
  if (entrega) renglones.push(entrega);
  // con el cambio de retiro a envío la dirección ya va en esa línea
  else if ('destino_direccion' in despues) renglones.push(`Dirección: ${despues.destino_direccion ?? 'sin cargar'} (antes: ${antes.destino_direccion ?? 'sin cargar'})`);
  if ('forma_pago' in despues) renglones.push(`Pago: ${formaLegible(despues.forma_pago)} (antes: ${formaLegible(antes.forma_pago)})`);
  if ('notas' in despues) {
    const nota = String(despues.notas ?? '').replace(/\s+/g, ' ').trim();
    renglones.push(nota ? `Nota nueva: «${nota.length > 300 ? `${nota.slice(0, 297)}…` : nota}»` : 'Borró la nota');
  }
  const anulados = Number(d?.cambios_anulados) || 0;
  if (anulados > 0) renglones.push(anulados === 1 ? 'Se anuló el cambio que se le iba a preguntar al cliente' : `Se anularon ${anulados} cambios que se le iban a preguntar al cliente`);
  const totalCambio = d?.total_antes != null && d?.total != null && Math.round(Number(d.total_antes)) !== Math.round(Number(d.total));
  return { que: `Editó el pedido${totalCambio ? ` (${pesos(d.total_antes)} → ${pesos(d.total)})` : ''}`, renglones };
}
