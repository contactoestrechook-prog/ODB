import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// «CONFIRMÓ Y NO ENTRÓ» (28/11/2026): el cliente dijo que sí (o habló de pagar) a un
// resumen con precio y a los 5 minutos no hay pedido. Suena en la caja y se carga ahí
// mismo (ver ui/AvisoPedidoSinCargar.tsx).
async function reenviar(ruta: string, init: RequestInit = {}) {
  const token = (await cookies()).get('odb_token')?.value;
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
  return NextResponse.json(await res.json().catch(() => ({ message: 'La API no respondió bien' })), { status: res.status });
}

// UNA PANTALLA SIN ACTUALIZAR SE CALLA (21/12/2026, Leandro: «silencia ya ese ruido», «sigue sonando»).
// Hasta hoy, si «Cargar el pedido» daba error y después el pedido entraba solo, la ventana quedaba
// trabada y la alarma no paraba; y con un aviso a la vista el panel no se recarga solo, así que el
// arreglo no le llegaba nunca. Esas pantallas piden sin «v»: con un 403 vacían la lista, dejan de
// sonar y, ya sin avisos, se recargan solas con la versión nueva, que pide con v=2.
export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('v') !== '2') {
    return NextResponse.json({ message: 'Hay una versión nueva del panel: recargá la página' }, { status: 403 });
  }
  return reenviar('/bot/pedidos-sin-cargar');
}

// POST { accion: 'cargar', id } | { accion: 'cerrar', id }
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const id = encodeURIComponent(String(b?.id ?? ''));
  if (b?.accion === 'cargar') return reenviar(`/bot/pedidos-sin-cargar/${id}/cargar`, { method: 'POST', body: '{}' });
  if (b?.accion === 'cerrar') return reenviar(`/bot/pedidos-sin-cargar/${id}/cerrar`, { method: 'POST', body: '{}' });
  return NextResponse.json({ message: 'Acción desconocida' }, { status: 400 });
}
