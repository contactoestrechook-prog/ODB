// ============================================================
// LO QUE TIENE QUE SABER QUIEN ARMA (Leandro, 5/12/2026: «Cuando la comanda le baja a la parte de
// fiambrería, como para armar una picada, tiene que decir quién retira, la forma de pago y el
// domicilio, si es que hay que enviarlo, o más datos tiene que dar. Si ya está pago o la forma de
// pago»). Hasta ese día la ventana de fiambrería decía el cliente y «Retira en el local», sin el día
// ni la hora ni cómo se paga; la pantalla del armado, solo el cliente y la nota; y el WhatsApp
// «PEDIDO PARA ARMAR», la entrega y el cliente, sin el pago.
// Una sola ficha para los tres lugares, armada siempre igual con los datos del pedido:
//   quién retira o recibe (y su teléfono), cuándo y dónde, y el pago (si ya está pago, o cómo paga).
// EL NOMBRE Y EL TELÉFONO, LOS DOS (Leandro, 13/12/2026: «necesito que les aparezca el nombre del
// cliente y además el número de teléfono, porque si no se nos complica mucho al momento de tomar y de
// entregar los pedidos»). A quien no dijo su nombre el sistema le anotaba el teléfono como nombre y la
// ficha decía «Retira: 11 5782-0991», sin nombre. Un teléfono no es un nombre: si no hay nombre dice
// «sin nombre» y el teléfono va siempre al lado; y si quien retira no es quien figura como cliente
// («Retira: Carola», cliente «Carolina Erculiani»), van los dos.
// ============================================================

import { cuandoLegible } from '../comun/cuando';
import { sinAclaraciones } from '../comun/aclaraciones';
import { sinRestosDeMarcado } from '../comun/texto-limpio';
import { nombreOnada } from '../comun/nombre-persona';

export type DatosParaLaFicha = {
  canal?: string | null;
  origen?: string | null;
  qr_retiro?: string | null;
  notas?: string | null;
  destino_direccion?: string | null;
  entrega_fecha?: string | null;
  entrega_franja?: string | null;
  forma_pago?: string | null;
  pagado_en?: string | null;
  contacto_nombre?: string | null;
  contacto_telefono?: string | null;
  tiendanube_order_id?: unknown;
  cliente?: { nombre?: string | null; telefono?: string | null } | null;
  sucursal?: { nombre?: string | null } | null;
};

export type FichaParaQuienArma = {
  /** el rótulo y el nombre van separados (regla del 1/12/2026: cada dato con su rótulo): «Retira» · «Fabiana» */
  rotuloQuien: 'Retira' | 'Recibe';
  quien: string;
  /** el teléfono para llamarlo, si no está ya en el nombre */
  telefono: string | null;
  /** el cliente como figura en su ficha, cuando no es el mismo nombre de quien retira o recibe (13/12/2026) */
  cliente: string | null;
  /** «Retiro en Sant Thomas, hoy por la tarde» / «Envío a Mitre 1234, mañana (domingo 6/12) por la mañana» */
  entrega: string;

  /** «YA ESTÁ PAGADO…», «Paga con tarjeta al retirar», «No dijo cómo paga: se cobra al retirar» */
  pago: string;
  /** ya está pago (o lo cobra otro): no hay nada que cobrarle */
  pagado: boolean;
  /** lo demás de la nota, sin lo que ya dice la ficha (quién retira, la transferencia) */
  notas: string | null;
};

const ZONA = 'America/Argentina/Buenos_Aires';
const diaBA = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(d);
const soloDigitos = (t: unknown) => String(t ?? '').replace(/\D/g, '');

/** «5491153846427» → «11 5384-6427»; un @lid o algo raro → null. */
export function telefonoParaLlamar(numero: string | null | undefined): string | null {
  const d = soloDigitos(numero);
  if (!d || d.length >= 14) return null;
  const m = d.match(/^(?:549)?(11|\d{3})(\d{3,4})(\d{4})$/);
  return m ? `${m[1]} ${m[2]}-${m[3]}` : `+${d}`;
}

/** «hoy por la tarde», «mañana (domingo 6/12) por la mañana», «el martes 8/12», o null sin día ni franja. */
export function cuandoParaQuienArma(fecha: string | null | undefined, franja: string | null | undefined, ahora = new Date()): string | null {
  const f = String(fecha ?? '').slice(0, 10);
  const porLa = franja ? ` por la ${franja}` : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(f)) {
    const hoy = diaBA(ahora);
    const manana = diaBA(new Date(ahora.getTime() + 86_400_000));
    if (f === hoy) return `hoy${porLa}`;
    if (f === manana) return `mañana (${String(cuandoLegible(f, null)).replace(/^el /, '')})${porLa}`;
  }
  return cuandoLegible(f || null, franja ?? null);
}

// lo que la base pone en la nota: «Retira: Fabiana» y «YA TRANSFIRIÓ $79.500 por WhatsApp, a confirmar…»
const RE_RETIRA = /^Retira:\s*(.+)$/i;
const RE_TRANSFIRIO = /^YA TRANSFIRI[ÓO]\s+(\$\s?[\d.,]+)/i;
// (las aclaraciones de cada producto, «limón» del Saphirus, quedan salvo donde van en su renglón)
const tramos = (notas: unknown, conAclaraciones = true) => sinRestosDeMarcado(conAclaraciones ? String(notas ?? '') : sinAclaraciones(notas)).split(/\s*·\s*/).map((t) => t.trim()).filter(Boolean);

const esPedidosYa = (p: DatosParaLaFicha) => p.origen === 'pedidosya' || String(p.qr_retiro ?? '').startsWith('PY-');

/** Si ya está pago, o cómo paga y cuándo se cobra. */
export function pagoParaQuienArma(p: DatosParaLaFicha): { texto: string; pagado: boolean } {
  const momento = p.canal === 'domicilio' ? 'recibir' : 'retirar';
  if (esPedidosYa(p)) return { texto: 'Lo cobra PedidosYa: acá no se cobra nada.', pagado: true };
  if (p.pagado_en) return { texto: 'YA ESTÁ PAGADO (Mercado Pago): no se cobra nada.', pagado: true };
  const transferencia = tramos(p.notas).map((t) => RE_TRANSFIRIO.exec(t)?.[1]).find(Boolean);
  if (transferencia) return { texto: `YA TRANSFIRIÓ ${transferencia.replace(/\s/g, '')}: lo confirma administración. Si está acreditada, no se cobra nada al ${momento}.`, pagado: true };
  const forma = String(p.forma_pago ?? '').toLowerCase();
  if (forma === 'cuenta_corriente') return { texto: `Va a su cuenta corriente: no se cobra al ${momento}.`, pagado: true };
  if (forma === 'efectivo') return { texto: `Paga en efectivo al ${momento}.`, pagado: false };
  if (forma === 'tarjeta') return { texto: `Paga con tarjeta al ${momento}.`, pagado: false };
  if (forma === 'transferencia') return { texto: 'Paga por transferencia: todavía no transfirió.', pagado: false };
  if (forma === 'mercadopago') return { texto: 'Paga por Mercado Pago: todavía no figura pagado.', pagado: false };
  if (forma === 'pedidosya') return { texto: 'Lo cobra PedidosYa: acá no se cobra nada.', pagado: true };
  if (p.tiendanube_order_id || p.origen === 'tiendanube') return { texto: 'El pago figura en Tiendanube: lo revisa la caja.', pagado: false };
  if (p.origen === 'web' || p.origen === 'app') return { texto: 'Todavía no figura pagado: la caja lo revisa antes de cobrar.', pagado: false };
  return { texto: `No dijo cómo paga: se cobra al ${momento}.`, pagado: false };
}

/**
 * La ficha entera: quién, cuándo y dónde, y el pago. `sinAclaraciones`: donde cada producto ya
 * muestra su aclaración (la pantalla del armado), la nota no la repite.
 */
export function fichaParaQuienArma(p: DatosParaLaFicha, o: { ahora?: Date; sinAclaraciones?: boolean } = {}): FichaParaQuienArma {
  const ahora = o.ahora ?? new Date();
  const partes = tramos(p.notas, !o.sinAclaraciones);
  // (13/12/2026) un teléfono no es un nombre: «Retira: 11 5782-0991» y el cliente «11 5782-0991» no cuentan
  const retiraNota = nombreOnada(partes.map((t) => RE_RETIRA.exec(t)?.[1]?.trim()).find(Boolean));
  const cliente = nombreOnada(p.cliente?.nombre) || nombreOnada(p.contacto_nombre);
  const domicilio = p.canal === 'domicilio';
  const cuando = cuandoParaQuienArma(p.entrega_fecha, p.entrega_franja, ahora);
  const telefono = telefonoParaLlamar(p.cliente?.telefono || p.contacto_telefono);
  let rotuloQuien: FichaParaQuienArma['rotuloQuien'] = 'Retira';
  let quien: string;
  let entrega: string;
  if (esPedidosYa(p)) {
    quien = 'el repartidor de PedidosYa';
    entrega = 'Sale por PedidosYa';
  } else if (domicilio) {
    rotuloQuien = 'Recibe';
    quien = cliente || 'sin nombre';
    entrega = `Envío a ${p.destino_direccion?.trim() || 'DIRECCIÓN SIN CARGAR (preguntale a la caja)'}${cuando ? `, ${cuando}` : ', lo antes posible'}`;
  } else {
    quien = retiraNota || cliente || 'sin nombre';
    // «Suc Sant Thomas» → «Sant Thomas»
    const local = String(p.sucursal?.nombre ?? '').trim().replace(/^suc(?:ursal)?\.?\s+/i, '');
    entrega = `Retiro en ${local || 'el local'}${cuando ? `, ${cuando}` : ', lo antes posible'}`;
  }
  // el teléfono, siempre que no esté ya escrito en el nombre («Facu Barman 11 5804-1459»); PedidosYa no
  const telAparte = telefono && !esPedidosYa(p) && !soloDigitos(quien).includes(soloDigitos(telefono).slice(-8)) ? telefono : null;
  // el cliente como figura en su ficha, si quien retira o recibe es otro nombre («Retira: Carola», cliente «Carolina Erculiani»)
  const llano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const clienteAparte = cliente && !esPedidosYa(p) && llano(cliente) !== llano(quien) ? cliente : null;
  const pago = pagoParaQuienArma(p);
  const notas = partes.filter((t) => !RE_RETIRA.test(t) && !RE_TRANSFIRIO.test(t)).join(' · ') || null;
  return { rotuloQuien, quien, telefono: telAparte, cliente: clienteAparte, entrega, pago: pago.texto, pagado: pago.pagado, notas };
}

/** La ficha en renglones de texto, para el WhatsApp de quien arma. */
export function fichaEnTexto(f: FichaParaQuienArma): string[] {
  return [
    `${f.rotuloQuien}: ${f.quien}${f.telefono ? ` · ${f.telefono}` : ''}`,
    ...(f.cliente ? [`Cliente: ${f.cliente}`] : []),
    `${f.entrega}.`,
    `Pago: ${f.pago}`,
  ];
}
