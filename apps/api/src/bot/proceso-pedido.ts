// ============================================================
// EL PEDIDO POR WHATSAPP EN CUATRO PASOS (Leandro, 3/12/2026, con CANDADO: proceso-pedido.spec.ts
// frena la publicación si se rompe).
// «Llega el pedido, lo analiza. Si hay un faltante, lo dice de entrada: de esto no tengo. Después
// pasa el pedido. Una vez que pasa el pedido, cuando el cliente dice OK, lo da por listo,
// terminado, y lo pasa adentro. Basta de tanta comunicación y basta de tanta charla. Más corto,
// más conciso.»
//   1) llega el pedido → se cotiza entero en ese turno (preparar_pedido), sin preguntar nada;
//   2) lo que no hay va arriba del resumen, en una línea («De esto no tengo: …»);
//   3) el resumen va una sola vez: lista con precios, total, entrega y «¿Lo confirmo?»;
//   4) el OK lo confirma y entra al sistema: «Listo, pedido X confirmado.»
// Lo que el cliente no dijo (entrega, nombre) no se le pregunta: lo completa entregaPorDefecto.
// Reemplaza la lista sin precios «hasta que el pedido esté completo» (10/10 y 2/12/2026).
// ============================================================

export type EntregaDada = {
  tipo?: string | null;
  nombre?: string | null;
  direccion?: string | null;
  ultimoEnvio?: { direccion: string; nombre?: string | null } | null;
  nombreFicha?: string | null;
  nombreWhatsapp?: string | null;
};

const direccionValida = (d: string) => /[a-záéíóúñ]/i.test(d) && /\d/.test(d);
/** El nombre de WhatsApp sirve si es un nombre: no un teléfono ni «Cliente sin identificar». */
const nombreUsable = (n: string | null | undefined) => {
  const t = String(n ?? '').trim();
  return t && !/\d{6,}/.test(t) && !/sin identificar/i.test(t) ? t : '';
};

/**
 * Retiro o envío, a nombre de quién y a qué dirección, con lo que dijo el cliente y, lo que no dijo,
 * completado: envío pedido sin dirección → la del último envío (si no hay, retiro); nada dicho → el
 * último envío o retiro en la sucursal Saint Thomas; nombre → el dicho, el de la ficha, el del último
 * envío o el de su WhatsApp.
 */
export function entregaPorDefecto(d: EntregaDada): { tipo: 'pickup' | 'domicilio'; nombre: string; direccion: string } {
  const ultimo = d.ultimoEnvio?.direccion ? d.ultimoEnvio : null;
  let tipo: 'pickup' | 'domicilio' | '' = d.tipo === 'domicilio' || d.tipo === 'pickup' ? d.tipo : '';
  let direccion = String(d.direccion ?? '').trim();
  let delEnvio = '';
  if (tipo === 'domicilio' && !direccionValida(direccion)) {
    if (ultimo) { direccion = ultimo.direccion; delEnvio = String(ultimo.nombre ?? ''); } else tipo = 'pickup';
  }
  if (!tipo) {
    if (ultimo) { tipo = 'domicilio'; direccion = ultimo.direccion; delEnvio = String(ultimo.nombre ?? ''); } else tipo = 'pickup';
  }
  if (tipo === 'pickup') direccion = '';
  const nombre = String(d.nombre ?? '').trim() || String(d.nombreFicha ?? '').trim() || delEnvio.trim() || nombreUsable(d.nombreWhatsapp);
  return { tipo, nombre, direccion };
}

/** «2 × Medallón Berardi x 500 g», o solo el nombre si no trae cantidad. */
export function renglonNoTengo(cantidad: unknown, nombre: string): string {
  const n = Number(cantidad);
  return Number.isFinite(n) && n > 0 ? `${String(n).replace('.', ',')} × ${nombre}` : nombre;
}

/** La línea de lo que no hay, la primera del resumen. */
export function lineaNoTengo(renglones: string[]): string {
  return `De esto no tengo: ${renglones.filter(Boolean).join(', ')}.`;
}

/** Lo que se le contesta al OK: una línea (más la del alias o la cuenta corriente, si corresponde). */
export function respuestaPedidoConfirmado(codigo: string, extra?: string | null): string {
  const e = String(extra ?? '').trim();
  return `Listo, pedido ${codigo} confirmado.${e ? ` ${e}` : ''}`;
}

// ============================================================
// LA FORMA DE PAGO DESPUÉS DEL «¿LO CONFIRMO?» (4/12/2026: había TRES respuestas distintas para lo
// mismo: dos en las instrucciones del bot y una acá, y la transferencia no la tomaba ninguna).
// Una sola: el cliente solo dice cómo paga → se anota en el resumen guardado y se le repregunta en
// una línea, con el total que le corresponde. No es un cambio del pedido: la lista no se repite.
// ============================================================
export type FormaDePago = 'efectivo' | 'tarjeta' | 'transferencia' | 'link';

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** El mensaje es SOLO la forma de pago («efectivo», «pago con transferencia», «con mp», «tarjeta de débito, gracias»). */
export function formaDePagoSola(texto: string | null | undefined): FormaDePago | null {
  const t = sinTildes(String(texto ?? '')).replace(/[\s!.,;:]+/g, ' ').trim()
    .replace(/\s+(?:gracias|por favor|porfa|nomas|nada mas)$/, '').trim();
  const m = /^(?:(?:te |lo |la )?(?:pago|abono|pagamos|abonamos|seria|va|voy)\s+)?(?:(?:en|con|por|a traves de|via)\s+)?(?:un\s+|una\s+|el\s+|la\s+)?(efectivo|cash|tarjeta(?: de (?:debito|credito))?|debito|credito|transferencia|transfiero|transferimos|transfer|mercado ?pago|mp|link(?: de pago)?)$/.exec(t);
  if (!m) return null;
  const f = m[1];
  if (/^(efectivo|cash)$/.test(f)) return 'efectivo';
  if (/^transf/.test(f)) return 'transferencia';
  if (/^(mercado ?pago|mp|link)/.test(f)) return 'link';
  return 'tarjeta';
}

/** Lo que queda en las notas del pedido para el local. */
export function notaFormaDePago(f: FormaDePago): string {
  return f === 'efectivo' ? 'Paga con efectivo' : f === 'tarjeta' ? 'Paga con tarjeta' : f === 'transferencia' ? 'Paga con transferencia' : 'Paga con link de Mercado Pago';
}

/**
 * La línea que se le contesta, corta (el banco del 4/12/2026: repetir la frase del descuento con los
 * rubros, que el resumen ya mostró, era una lista más). Efectivo y transferencia van con el total con
 * descuento si lo hay (totalDescuento < total); la transferencia, con que el alias llega con el
 * pedido listo (regla del 21/11/2026); el link, con que va con el pedido confirmado.
 */
export function respuestaFormaDePago(p: { forma: FormaDePago; tipo?: string | null; total: number; totalDescuento?: number | null; porcentaje?: number; rubros?: string; pesos: (n: number) => string }): string {
  const momento = p.tipo === 'domicilio' ? 'recibir' : 'retirar';
  const conDescuento = (p.forma === 'efectivo' || p.forma === 'transferencia') && !!p.totalDescuento && p.totalDescuento < p.total;
  const monto = `$${p.pesos(conDescuento ? p.totalDescuento! : p.total)}`;
  if (p.forma === 'transferencia') return `Perfecto, por transferencia: ${monto}. El alias te llega cuando el pedido esté listo. ¿Lo confirmo?`;
  if (p.forma === 'link') return `Perfecto, con link de Mercado Pago: ${monto}. Te lo paso con el pedido confirmado. ¿Lo confirmo?`;
  return `Perfecto, ${p.forma} al ${momento}: ${monto}. ¿Lo confirmo?`;
}

/**
 * Con el pedido YA confirmado, el cliente dice cómo paga («efectivo», «por transferencia»): se anota en
 * ese pedido y se contesta una línea, sin «¿Lo confirmo?» y sin otra lista. (Banco del 4/12/2026,
 * pedido-03: el bot volvía a armar el resumen y con el «si» siguiente creaba un SEGUNDO pedido igual.)
 */
export function respuestaFormaDePagoConfirmado(p: { forma: 'efectivo' | 'tarjeta' | 'transferencia'; tipo?: string | null; total: number; totalDescuento?: number | null; pesos: (n: number) => string }): string {
  const momento = p.tipo === 'domicilio' ? 'recibir' : 'retirar';
  const conDescuento = p.forma !== 'tarjeta' && !!p.totalDescuento && p.totalDescuento < p.total;
  const monto = `$${p.pesos(conDescuento ? p.totalDescuento! : p.total)}`;
  if (p.forma === 'transferencia') return `Perfecto, por transferencia: ${monto}. El alias te llega cuando el pedido esté listo.`;
  return `Perfecto, ${p.forma} al ${momento}: ${monto}.`;
}

/** ¿Dos cotizaciones son el mismo pedido? Mismos productos con las mismas cantidades y la misma entrega. */
export function mismoPedido(a: { items?: any; tipo?: string | null } | null | undefined, b: { items?: any; tipo?: string | null } | null | undefined): boolean {
  if (!a || !b || (a.tipo ?? '') !== (b.tipo ?? '')) return false;
  const firma = (x: any) => (Array.isArray(x?.items) ? x.items : []).map((r: any) => `${r?.sku ?? r?.producto_id}×${Number(r?.cantidad)}`).sort().join('|');
  const fa = firma(a);
  return !!fa && fa === firma(b);
}
