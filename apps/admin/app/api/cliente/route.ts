import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// El cliente en la caja: por DNI o CUIT (lo que se escribió) o por su id (el que se
// eligió de la lista: los de CUIT pueden no tener DNI)
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get('id');
  const dni = params.get('dni');
  const token = (await cookies()).get('odb_token')?.value;
  const ruta = id ? `cliente-id/${encodeURIComponent(id)}` : `cliente/${encodeURIComponent(dni ?? '')}`;
  const res = await fetch(`${API}/ventas/${ruta}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return NextResponse.json(await res.json(), { status: res.status });
}

// Alta del WhatsApp del cliente + su permiso para recibir novedades, desde la caja
export async function POST(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  const { dni, clienteId, telefono, acepta } = await req.json().catch(() => ({}) as any);
  if (!dni && !clienteId) return NextResponse.json({ message: 'Falta el DNI' }, { status: 400 });
  const res = await fetch(`${API}/ventas/cliente/${encodeURIComponent(dni || '-')}/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ telefono, acepta, clienteId }),
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
