import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { conPantallas } from '../../lib/conexiones-servidor';
import { aparatoDe } from '../../lib/conexiones';

const API = process.env.API_URL ?? 'http://localhost:3001';

// Quién está conectado (1/12/2026): lo lee Eficiencia (dueño y gerente; lo controla la API).
export async function GET() {
  const token = (await cookies()).get('odb_token')?.value;
  if (!token) return NextResponse.json({ message: 'Volvé a entrar al sistema' }, { status: 401 });
  const res = await fetch(`${API}/conexiones`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  const datos = await res.json().catch(() => null);
  if (!res.ok || !datos) return NextResponse.json(datos ?? { message: 'El servidor no respondió bien' }, { status: res.ok ? 502 : res.status });
  return NextResponse.json(conPantallas(datos));
}

// Lo manda RegistroDeUso cuando alguien toca el sistema. El aparato lo dice el navegador.
export async function POST(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  if (!token) return new NextResponse(null, { status: 401 });
  const cuerpo = await req.json().catch(() => ({}));
  try {
    const res = await fetch(`${API}/conexiones/uso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ pantalla: cuerpo?.pantalla, aparato: aparatoDe(req.headers.get('user-agent')) }),
      cache: 'no-store',
    });
    return new NextResponse(null, { status: res.ok ? 204 : res.status });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
