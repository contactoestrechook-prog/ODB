import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';
const pedir = async (ruta: string, init: RequestInit = {}) => {
  const token = (await cookies()).get('odb_token')?.value;
  const res = await fetch(`${API}${ruta}`, {
    ...init, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return NextResponse.json(await res.json(), { status: res.status });
};

// GET ?dia=AAAA-MM-DD → el informe de ese día
export async function GET(req: Request) {
  return pedir(`/caja/controles?dia=${encodeURIComponent(new URL(req.url).searchParams.get('dia') ?? '')}`);
}

// POST { accion: 'revisar' | 'reintentar', id, nota? }
export async function POST(req: Request) {
  const { accion, id, nota } = await req.json().catch(() => ({}));
  const clave = encodeURIComponent(String(id ?? ''));
  if (accion === 'revisar') return pedir(`/caja/controles/${clave}/revisar`, { method: 'POST', body: JSON.stringify({ nota }) });
  if (accion === 'reintentar') return pedir(`/ventas/reembolsos/${clave}/reintentar`, { method: 'POST', body: '{}' });
  return NextResponse.json({ message: 'Acción inválida' }, { status: 400 });
}
