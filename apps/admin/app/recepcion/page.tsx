import { cookies } from 'next/headers';
import { Pantalla } from '../ui/kit/Pantalla';
import { Aviso } from '../ui/kit';
import { apiFetch } from '../../lib/api';
import { RecibirMercaderia } from '../ui/recepcion/RecibirMercaderia';
import { sucursalDesdeToken } from '../lib/permisos';

export const dynamic = 'force-dynamic';

// Recibir con una foto o escaneando (rehecha el 1/12/2026). No suma al stock.
export default async function Recepcion() {
  const propia = sucursalDesdeToken((await cookies()).get('odb_token')?.value);
  let proveedores: any[] = [];
  let sucursales: any[] = [];
  let falla = false;
  try {
    const [rp, rs] = await Promise.all([apiFetch('/proveedores'), apiFetch('/sucursales')]);
    if (rp.ok) proveedores = await rp.json();
    if (rs.ok) sucursales = await rs.json();
    falla = !rp.ok || !rs.ok;
  } catch {
    falla = true;
  }

  return (
    <Pantalla activo="/recepcion" ancho="ancho">
      {falla
        ? <Aviso tono="error">No pude traer los proveedores y las sucursales. Volvé a abrir la pantalla en un momento.</Aviso>
        : (
          <RecibirMercaderia
            proveedores={proveedores.map((p: any) => ({ id: p.id, nombre: p.razon_social ?? p.nombre }))}
            sucursales={sucursales.map((s: any) => ({ id: s.id, nombre: s.nombre }))}
            sucursalPropia={propia}
          />
        )}
    </Pantalla>
  );
}
