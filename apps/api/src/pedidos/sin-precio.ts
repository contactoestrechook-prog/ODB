import { BadRequestException } from '@nestjs/common';

// UN PRODUCTO SIN PRECIO NO ENTRA EN UN PEDIDO CARGADO A MANO (1/12/2026). `crear_pedido` toma
// $0 cuando no hay precio. Con reserva lo frena la falta de stock, pero lo que se carga desde una
// charla puede entrar sin reservar. Caja y depósito ahora crean productos que nacen sin precio.
// Los de PedidosYa y Tiendanube no pasan por acá: el cliente ya los hizo y tienen que entrar.
// Un precio cargado en $0 es una decisión y pasa: acá se frena solo el que no tiene ninguno.
export async function exigirPrecio(db: any, productoIds: string[]): Promise<void> {
  const ids = [...new Set(productoIds.filter(Boolean))];
  if (!ids.length) return;
  // la misma función con la que crear_pedido pone el precio: no puede dar otra cosa
  const { data, error } = await db.rpc('catalogo_precios', { p_ids: ids });
  if (error) throw new BadRequestException('No se pudieron revisar los precios. Probá de nuevo.');
  const conPrecio = new Set(
    ((data ?? []) as any[]).filter((r) => (r.precio_final ?? r.precio_lista) != null).map((r) => String(r.producto_id)),
  );
  const faltan = ids.filter((id) => !conPrecio.has(id));
  if (!faltan.length) return;

  const { data: productos } = await db.from('productos').select('nombre').in('id', faltan);
  const nombres = ((productos ?? []) as any[]).map((p) => String(p.nombre ?? '').trim()).filter(Boolean);
  throw new BadRequestException(
    nombres.length
      ? `Todavía sin precio: ${nombres.join(', ')}. Pedile a administración que lo cargue y probá de nuevo.`
      : 'Hay un producto que todavía no tiene precio. Pedile a administración que lo cargue y probá de nuevo.',
  );
}
