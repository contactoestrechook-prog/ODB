// NUEVO PEDIDO CARGADO A MANO (11/12/2026). Leandro: «quiero armar un pedido manual»; de
// las opciones eligió el botón «Nuevo pedido» en Pedidos: sin IA, con el nombre y el celular
// del cliente, el buscador de productos con precio y stock, retiro o envío y cómo paga.
//
// Entra por el mismo camino que «Pasar a pedido» de las charlas y de Presupuestos
// (CharlaAPedidoService.crear): reserva el stock (o lo que haya), queda SIN TOMAR y suena en
// las cajas. Con celular queda enlazado a su charla de WhatsApp, como los del bot: el
// comprobante que mande después no arma otro pedido y el bot sabe que ya tiene uno.
//
// Acá, sin base: lo que llega de la pantalla, revisado. Se prueba en pedido-manual.spec.ts.

import { celularWhatsapp } from '../comun/whatsapp';

export const FORMAS_DE_PAGO = ['efectivo', 'transferencia', 'tarjeta', 'mercadopago'] as const;
export const MAX_RENGLONES_MANUAL = 60;

export type PedidoManual = {
  nombre: string;
  /** 549 + 10 cifras, o null si no lo dejó */
  celular: string | null;
  items: { producto_id: string; cantidad: number }[];
  tipo: 'retiro' | 'envio';
  direccion: string | null;
  formaPago: string | null;
  notas: string | null;
};

const unaLinea = (t: unknown, max: number) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Revisa lo que llega de la pantalla: el pedido limpio o, si algo falta, la frase para la persona. */
export function pedidoManual(b: any): PedidoManual | string {
  const nombre = unaLinea(b?.nombre, 120);
  if (!nombre) return 'Falta el nombre del cliente.';

  const escrito = unaLinea(b?.celular, 40);
  const c = escrito ? celularWhatsapp(escrito) : '';
  const celular = /^549\d{10}$/.test(c) ? c : null;
  if (escrito && !celular) return 'El celular no se entiende: escribilo con la característica, por ejemplo 11 2345-6789.';

  if (!Array.isArray(b?.items) || !b.items.length) return 'Agregá al menos un producto.';
  // el mismo producto dos veces se suma en un renglón
  const porProducto = new Map<string, number>();
  for (const it of b.items) {
    const id = String(it?.productoId ?? '').trim();
    const cantidad = Number(it?.cantidad);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return 'Hay un producto que no se reconoce: sacalo y buscalo de nuevo.';
    if (!Number.isFinite(cantidad) || cantidad <= 0) return 'Hay una cantidad en cero: poné cuántos o sacá el producto.';
    const suma = Math.round(((porProducto.get(id) ?? 0) + cantidad) * 1000) / 1000;
    if (suma > 9999) return 'Hay una cantidad demasiado grande: revisala.';
    porProducto.set(id, suma);
  }
  if (porProducto.size > MAX_RENGLONES_MANUAL) return `Son más de ${MAX_RENGLONES_MANUAL} productos: partilo en dos pedidos.`;

  const tipo = b?.tipo === 'envio' ? 'envio' : 'retiro';
  const direccion = tipo === 'envio' ? unaLinea(b?.direccion, 300) || null : null;
  if (tipo === 'envio' && !direccion) return 'Falta la dirección de entrega.';

  const formaPago = (FORMAS_DE_PAGO as readonly string[]).includes(String(b?.formaPago)) ? String(b.formaPago) : null;
  const notas = unaLinea(b?.notas, 300) || null;

  return {
    nombre, celular, tipo, direccion, formaPago, notas,
    items: [...porProducto].map(([producto_id, cantidad]) => ({ producto_id, cantidad })),
  };
}
