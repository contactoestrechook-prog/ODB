import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// Los últimos días de una persona, con sus horarios (1/12/2026).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = (await cookies()).get('odb_token')?.value;
  if (!token) return NextResponse.json({ message: 'Volvé a entrar al sistema' }, { status: 401 });
  const { id } = await params;
  const res = await fetch(`${API}/conexiones/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  const datos = await res.json().catch(() => ({ message: 'El servidor no respondió bien' }));
  return NextResponse.json(datos, { status: res.status });
}
