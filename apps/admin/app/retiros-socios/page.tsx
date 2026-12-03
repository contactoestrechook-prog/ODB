import { Pantalla } from '../ui/kit/Pantalla';
import { Aviso } from '../ui/kit';
import { apiFetch } from '../../lib/api';
import { RetirosSocios } from '../ui/RetirosSocios';
import type { DatosRetiros } from '../lib/retiros-socios';

export const dynamic = 'force-dynamic';

// Retiro de mercadería de los socios (3/12/2026): lo que se lleva cada socio sale del stock y
// queda a su nombre, al costo. ?periodo=mes | mes-pasado | anio | todo (sin nada: este mes).
export default async function RetirosSociosPagina({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { periodo } = await searchParams;
  let datos: DatosRetiros | null = null;
  let sucursales: { id: string; nombre: string }[] = [];
  let error: string | null = null;
  let sinPermiso = false;
  try {
    const [r, rs] = await Promise.all([
      apiFetch(`/retiros-socios${periodo ? `?periodo=${encodeURIComponent(periodo)}` : ''}`),
      apiFetch('/sucursales'),
    ]);
    if (r.status === 403) sinPermiso = true;
    else if (!r.ok) throw new Error(`API respondió ${r.status}`);
    else datos = (await r.json()) as DatosRetiros;
    if (rs.ok) sucursales = await rs.json();
  } catch (e) {
    error = e instanceof Error ? e.message : 'Error desconocido';
  }

  return (
    <Pantalla activo="/retiros-socios">
      {sinPermiso ? (
        <Aviso tono="info">Los retiros de los socios los ven los dueños, gerencia y administración.</Aviso>
      ) : error || !datos ? (
        <Aviso tono="error">No pude consultar la API ({error ?? 'sin datos'}).</Aviso>
      ) : (
        <RetirosSocios inicial={datos} sucursales={sucursales} />
      )}
    </Pantalla>
  );
}
