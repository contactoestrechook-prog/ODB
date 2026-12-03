import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026). El stock suma con el remito y se dice cómo
// se pagó, todo junto. Quién lo hace sale del token en la API, nunca de acá.
//   GET  ?recurso=opciones         → las cajas abiertas que esta persona puede tocar y la caja del dueño
//   GET  ?recurso=a-pagar          → los remitos que quedaron a pagar
//   GET  ?recurso=foto&id=…        → enlace a la foto del remito
//   POST formulario (datos + archivo) o JSON → sumar la mercadería
//   POST JSON { accion: 'pagar', id, pago } → pagar un remito que quedó a pagar
export async function GET(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  const url = new URL(req.url);
  const recurso = url.searchParams.get('recurso');
  const id = encodeURIComponent(url.searchParams.get('id') ?? 'sin-remito');
  const ruta = recurso === 'opciones' ? '/compras/sumar-por-remito/opciones'
    : recurso === 'a-pagar' ? '/compras/remitos-a-pagar'
    : recurso === 'foto' ? `/compras/remitos/${id}/foto`
    : null;
  if (!ruta) return NextResponse.json({ message: 'Recurso inválido' }, { status: 400 });
  const res = await fetch(`${API}${ruta}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
  return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
}

export async function POST(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const ct = req.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    const b = await req.json().catch(() => ({}) as any);
    if (b?.accion === 'pagar') {
      const res = await fetch(`${API}/compras/remitos/${encodeURIComponent(String(b?.id ?? 'sin-remito'))}/pagar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(b?.pago ?? {}),
      });
      return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
    }
    const res = await fetch(`${API}/compras/sumar-por-remito`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(b?.datos ?? b ?? {}),
    });
    return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
  }
  // con la foto del remito: el formulario pasa tal cual (datos en «datos», como texto)
  const form = await req.formData();
  const res = await fetch(`${API}/compras/sumar-por-remito`, { method: 'POST', headers: auth, body: form });
  return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
}
