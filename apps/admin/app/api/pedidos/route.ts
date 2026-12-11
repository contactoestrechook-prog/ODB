import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

async function conToken(): Promise<Record<string, string>> {
  const token = (await cookies()).get('odb_token')?.value;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ?historial=<id>: quién hizo cada cosa con ese pedido. ?vista=terminados: entregados,
// en camino y cancelados de los últimos días (6/10/2026).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const historial = q.get('historial');
  // ?cuentas=<texto>: las cuentas corrientes abiertas, para entregar a cuenta corriente (25/11/2026)
  if (q.has('cuentas')) {
    const res = await fetch(`${API}/cuentas-para-entregar?q=${encodeURIComponent((q.get('cuentas') ?? '').slice(0, 60))}`, { headers: await conToken(), cache: 'no-store' });
    return NextResponse.json(await res.json().catch(() => []), { status: res.status });
  }
  // ?vista=sin-tomar: lo que hace sonar «Llegó un pedido» en TODAS las máquinas (21/11/2026)
  // ?vista=nuevo: de qué sucursal sale el «Nuevo pedido» cargado a mano (11/12/2026)
  const ruta = historial
    ? `/pedidos/${encodeURIComponent(historial)}/historial`
    : q.get('vista') === 'nuevo'
      ? '/pedidos/manual'
    : q.get('vista') === 'sin-tomar'
      ? '/pedidos/sin-tomar'
    : q.get('vista') === 'terminados'
      ? `/pedidos/terminados?dias=${encodeURIComponent(q.get('dias') ?? '7')}`
      : '/pedidos';
  const res = await fetch(`${API}${ruta}`, { headers: await conToken(), cache: 'no-store' });
  const datos = await res.json().catch(() => ({ message: 'La API no respondió bien' }));
  return NextResponse.json(datos, { status: res.status });
}

export async function POST(req: Request) {
  const body = await req.json();
  let url: string;
  let payload: any = {};
  if (body.accion === 'waAnalizar') { url = `${API}/pedidos/whatsapp/analizar`; payload = { texto: body.texto }; }
  else if (body.accion === 'waCrear') { url = `${API}/pedidos/whatsapp`; payload = { items: body.items, nombre: body.nombre, notas: body.notas, dni: body.dni }; }
  // «Nuevo pedido» cargado a mano, sin IA (11/12/2026)
  else if (body.accion === 'manual') { url = `${API}/pedidos/manual`; payload = { nombre: body.nombre, celular: body.celular, items: body.items, tipo: body.tipo, direccion: body.direccion, formaPago: body.formaPago, notas: body.notas }; }
  else if (body.simular) { url = `${API}/pedidosya/simular`; payload = {}; }
  // al entregar faltaba stock: sacar ese producto o reemplazarlo por otro (21/10/2026)
  else if (body.accion === 'faltante') { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/faltante`; payload = { productoId: body.productoId, reemplazoSku: body.reemplazoSku, cantidad: body.cantidad }; }
  else if (body.accion === 'tomar') { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/tomar`; payload = {}; }
  // deshacer (21/11/2026): soltar un pedido tomado por error, o volver atrás un «listo» o un «salió»
  else if (body.accion === 'soltar') { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/soltar`; payload = {}; }
  else if (body.accion === 'deshacer') { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/deshacer`; payload = {}; }
  // un «Entregado» marcado por error, o abierto para corregirlo (corregir), solo dueños (8/12/2026)
  else if (body.accion === 'deshacerEntrega') { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/deshacer-entrega`; payload = { motivo: body.motivo, corregir: body.corregir === true }; }
  // repartidorId: despachar un envío eligiendo en el momento quién lo lleva (21/10/2026)
  else { url = `${API}/pedidos/${encodeURIComponent(body.pedidoId)}/avanzar`; payload = { estado: body.estado, ...(body.medioPago ? { medioPago: body.medioPago } : {}), ...(body.repartidorId ? { repartidorId: body.repartidorId } : {}), ...(body.clienteCtaCte ? { clienteCtaCte: body.clienteCtaCte } : {}) }; }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await conToken()) },
    body: JSON.stringify(payload),
  });
  const datos = await res.json().catch(() => ({ message: 'La API no respondió bien' }));
  return NextResponse.json(datos, { status: res.status });
}
