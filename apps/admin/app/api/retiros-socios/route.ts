import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// Retiro de mercadería de los socios (3/12/2026). La API decide quién lo ve, lo anota y lo anula.
async function auth(): Promise<Record<string, string>> {
  const token = (await cookies()).get('odb_token')?.value;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function reenviar(ruta: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${ruta}`, { ...init, headers: { ...(await auth()), ...(init.body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store' });
  return NextResponse.json(await res.json().catch(() => ({})), { status: res.status });
}

// ?periodo=… (la lista) · ?recurso=productos&q=…&sucursalId=… (el buscador del formulario)
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get('recurso') === 'productos') {
    const p = new URLSearchParams({ q: u.searchParams.get('q') ?? '', sucursalId: u.searchParams.get('sucursalId') ?? '' });
    return reenviar(`/retiros-socios/productos?${p.toString()}`);
  }
  const periodo = u.searchParams.get('periodo');
  return reenviar(`/retiros-socios${periodo ? `?periodo=${encodeURIComponent(periodo)}` : ''}`);
}

// { accion: 'anotar', socioId, sucursalId, items, nota } · { accion: 'anular', id, motivo }
export async function POST(req: Request) {
  const { accion, id, ...datos } = (await req.json().catch(() => ({}))) as { accion?: string; id?: string | number } & Record<string, unknown>;
  switch (accion) {
    case 'anotar':
      return reenviar('/retiros-socios', { method: 'POST', body: JSON.stringify(datos) });
    case 'anular':
      return reenviar(`/retiros-socios/${encodeURIComponent(String(id ?? ''))}/anular`, { method: 'POST', body: JSON.stringify({ motivo: datos.motivo }) });
    default:
      return NextResponse.json({ message: 'Acción desconocida' }, { status: 400 });
  }
}
