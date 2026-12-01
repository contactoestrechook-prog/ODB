import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';
const id = (v: unknown) => encodeURIComponent(String(v ?? ''));

async function reenviar(ruta: string, init: RequestInit = {}) {
  const token = (await cookies()).get('odb_token')?.value;
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: { ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
  return NextResponse.json(await res.json().catch(() => ({ message: 'El sistema no respondió bien. Probá de nuevo.' })), { status: res.status });
}

// Recibir mercadería (1/12/2026). GET ?recurso=lista | una&id | foto&id | codigo&codigo.
// POST con archivo: la foto para leer. POST con JSON: guardar | anular | recuperar.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  switch (q.get('recurso')) {
    case 'lista': return reenviar(`/recepciones?dias=${id(q.get('dias') ?? '30')}`);
    case 'una': return reenviar(`/recepciones/${id(q.get('id'))}`);
    case 'foto': return reenviar(`/recepciones/foto/${id(q.get('id'))}`);
    case 'codigo': return reenviar(`/recepciones/codigo/${id(q.get('codigo'))}`);
    default: return NextResponse.json({ message: 'Consulta inválida' }, { status: 400 });
  }
}

export async function POST(req: Request) {
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) {
    return reenviar('/recepciones/foto', { method: 'POST', body: await req.formData() });
  }
  const b = await req.json().catch(() => ({}));
  const cuerpo = (x: unknown) => ({ method: 'POST', body: JSON.stringify(x) });
  switch (b?.accion) {
    case 'guardar': return reenviar('/recepciones', cuerpo(b.datos));
    case 'anular': return reenviar(`/recepciones/${id(b.id)}/anular`, cuerpo({ motivo: b.motivo }));
    case 'recuperar': return reenviar(`/recepciones/${id(b.id)}/recuperar`, cuerpo({}));
    default: return NextResponse.json({ message: 'Acción inválida' }, { status: 400 });
  }
}
