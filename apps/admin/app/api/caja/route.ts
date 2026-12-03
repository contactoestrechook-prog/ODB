import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

const GET_RECURSOS: Record<string, string> = {
  resumen: '/caja/resumen', cajas: '/caja/cajas', sesiones: '/caja/sesiones', arca: '/arca/pendientes',
  'por-cajero': '/caja/por-cajero', empleados: '/usuarios', movimientos: '/caja/movimientos',
  efectivo: '/caja/efectivo', // lo que hay en efectivo: el retiro no puede pasarse (3/12/2026)
  'sesion-resumen': '/caja/sesion-resumen', // planilla de cierre (abierta = cómo va; cerrada = cómo terminó)
  // "Mi turno": lo que la cajera mira sin salir de la caja
  'turno-resumen': '/caja/turno/resumen',
  'turno-ventas': '/caja/turno/ventas',
  'modo-prueba': '/caja/modo-prueba', // provisorio (22/10/2026): prueba en paralelo con el sistema viejo
  // el dólar blue de Ámbito para cobrar en dólares (3/12/2026)
  dolar: '/caja/dolar',
  'dolar-dias': '/caja/dolar/dias',
};
export async function GET(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  const recurso = new URL(req.url).searchParams.get('recurso') ?? 'cajas';
  const ruta = GET_RECURSOS[recurso];
  if (!ruta) return NextResponse.json({ message: 'Recurso inválido' }, { status: 400 });
  // params extra (p.ej. sesionId de movimientos) se reenvían al backend
  const url = new URL(req.url);
  url.searchParams.delete('recurso');
  const qs = url.searchParams.size ? `?${url.searchParams.toString()}` : '';
  const res = await fetch(`${API}${ruta}${qs}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
  return NextResponse.json(await res.json(), { status: res.status });
}

// POST { accion: 'abrir'|'cerrar'|'arca', ...datos }
export async function POST(req: Request) {
  const token = (await cookies()).get('odb_token')?.value;
  const { accion, ...d } = await req.json().catch(() => ({}));
  const ruta = accion === 'abrir' ? '/caja/abrir' : accion === 'cerrar' ? '/caja/cerrar' : accion === 'arca' ? '/arca/emitir' : accion === 'movimiento' ? '/caja/movimiento' : accion === 'autorizar' ? '/caja/autorizar' : accion === 'autorizar-encargado' ? '/caja/autorizar-encargado' : accion === 'modo-prueba' ? '/caja/modo-prueba' : accion === 'dolar-actualizar' ? '/caja/dolar/actualizar' : null;
  if (!ruta) return NextResponse.json({ message: 'Acción inválida' }, { status: 400 });
  const res = await fetch(`${API}${ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(d),
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
