import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

// Aplicar una carga cambia miles de productos en una sola operación: puede pasar el minuto.
export const maxDuration = 300;

async function auth(): Promise<Record<string, string>> {
  const token = (await cookies()).get('odb_token')?.value;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function reenviar(res: Response): Promise<NextResponse> {
  const texto = await res.text();
  try {
    return NextResponse.json(texto ? JSON.parse(texto) : {}, { status: res.status });
  } catch {
    return NextResponse.json({ message: `El servidor respondió ${res.status} y no se entendió la respuesta.` }, { status: 502 });
  }
}

// Actualizar stock y precios con los archivos del sistema del local (12/12/2026).
// GET: de cuándo es lo cargado en cada local y las últimas cargas.
export async function GET() {
  try {
    const res = await fetch(`${API}/abastecimiento/carga/estado`, { headers: await auth(), cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    return await reenviar(res);
  } catch {
    return NextResponse.json({ message: 'No pude conectarme con el servidor. Probá de nuevo.' }, { status: 504 });
  }
}

// POST ?que=simular (solo lee: qué cambiaría) | aplicar (todo o nada)
export async function POST(req: Request) {
  const que = new URL(req.url).searchParams.get('que') === 'aplicar' ? 'aplicar' : 'simular';
  const cuerpo = await req.text();
  try {
    const res = await fetch(`${API}/abastecimiento/carga/${que}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await auth()) },
      body: cuerpo,
      signal: AbortSignal.timeout(que === 'aplicar' ? 290_000 : 120_000),
    });
    return await reenviar(res);
  } catch {
    return NextResponse.json(
      { message: que === 'aplicar'
        // la carga pudo haberse aplicado igual: antes de reintentar hay que mirar
        ? 'No tuve respuesta del servidor al aplicar. No vuelvas a subir los archivos todavía: recargá la página y mirá en «Últimas actualizaciones» si la carga quedó hecha.'
        : 'No pude conectarme con el servidor. Probá de nuevo.' },
      { status: 504 },
    );
  }
}
