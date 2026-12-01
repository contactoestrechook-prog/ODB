import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';
const id = (v: unknown) => encodeURIComponent(String(v ?? ''));

async function reenviar(ruta: string, cuerpo?: unknown) {
  const token = (await cookies()).get('odb_token')?.value;
  const res = await fetch(`${API}${ruta}`, {
    ...(cuerpo === undefined ? {} : { method: 'POST', body: JSON.stringify(cuerpo) }),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
  return NextResponse.json(await res.json().catch(() => ({ message: 'El sistema no respondió bien. Probá de nuevo.' })), { status: res.status });
}

// Lo que llegó contra lo que se cargó (1/12/2026). GET: la lista, las facturas de un
// proveedor (?proveedorId) o cómo quedaría un cruce (?recepciones&id).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get('proveedorId')) return reenviar(`/conciliaciones/comprobantes?proveedorId=${id(q.get('proveedorId'))}`);
  if (q.get('recepciones')) return reenviar(`/conciliaciones/cruce?recepciones=${id(q.get('recepciones'))}&id=${id(q.get('id'))}`);
  return reenviar('/conciliaciones');
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  switch (b?.accion) {
    case 'cerrar': return reenviar('/conciliaciones/cerrar', { recepcionIds: b.recepcionIds, facturaId: b.facturaId });
    case 'separar': return reenviar(`/conciliaciones/${id(b.id)}/separar`, { skus: b.skus });
    case 'deshacer': return reenviar(`/conciliaciones/${id(b.id)}/deshacer`, {});
    case 'revisar': return reenviar('/conciliaciones/revisar', { ids: b.ids, nota: b.nota });
    case 'volverARevisar': return reenviar('/conciliaciones/volver-a-revisar', { ids: b.ids });
    case 'sinFactura': return reenviar('/conciliaciones/sin-factura', { remitoIds: b.remitoIds, sinFactura: b.sinFactura });
    case 'esperarNc': return reenviar(`/conciliaciones/facturas/${id(b.facturaId)}/esperar-nc`, {});
    case 'resolver': return reenviar(`/conciliaciones/sin-producto/${id(b.id)}`, { sku: b.sku, descartar: b.descartar, cantidad: b.cantidad });
    case 'deshacerIngreso': return reenviar(`/conciliaciones/remitos/${id(b.remitoId)}/deshacer`, { motivo: b.motivo });
    default: return NextResponse.json({ message: 'Acción inválida' }, { status: 400 });
  }
}
