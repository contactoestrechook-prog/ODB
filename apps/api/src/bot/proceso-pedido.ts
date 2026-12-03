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
