import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { aparatoDe, ENCABEZADO_APARATO } from '../../lib/conexiones';

const API = process.env.API_URL ?? 'http://localhost:3001';

// Cierra la sesión y va al login. La dirección va RELATIVA («/login»): dentro
// del servidor req.url es http://localhost:3000, y con ella «Salir» mandaba al
// navegador a https://localhost:3000/login, una página que no abre (24/11/2026).
//
// De paso le avisa a la API que salió (5/12/2026): el sistema figura abierto todo el día aunque
// el celular esté guardado, hasta que toca «Salir». Si la API no contesta, sale igual.
export async function GET(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  if (token) {
    await fetch(`${API}/auth/salir`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, [ENCABEZADO_APARATO]: aparatoDe(req.headers.get('user-agent')) },
      cache: 'no-store', signal: AbortSignal.timeout(2_500),
    }).catch(() => null);
  }
  const respuesta = new NextResponse(null, { status: 307, headers: { Location: '/login' } });
  respuesta.cookies.delete('odb_token');
  respuesta.cookies.delete('odb_cambiar');
  return respuesta;
}
