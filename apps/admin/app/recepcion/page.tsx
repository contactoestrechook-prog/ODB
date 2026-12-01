import { Pantalla } from '../ui/kit/Pantalla';
import { Aviso } from '../ui/kit';
import { apiFetch } from '../../lib/api';
import { RecepcionWorkspace } from '../ui/RecepcionWorkspace';

export const dynamic = 'force-dynamic';

export default async function Recepcion() {
  let proveedores: any[] = [];
  let sucursales: any[] = [];
  let falla = false;
  try {
    const [rp, rs] = await Promise.all([apiFetch('/proveedores'), apiFetch('/sucursales')]);
    if (rp.ok) proveedores = await rp.json();
    if (rs.ok) sucursales = await rs.json();
    falla = !rp.ok;
  } catch {
    falla = true;
  }

  return (
    <Pantalla activo="/recepcion" ancho="angosto">
      {falla
        ? <Aviso tono="error">No pude traer los proveedores. Volvé a abrir la pantalla en un momento.</Aviso>
        : <RecepcionWorkspace proveedores={proveedores} sucursales={sucursales} />}
    </Pantalla>
  );
}
