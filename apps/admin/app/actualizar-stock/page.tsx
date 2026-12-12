import { Pantalla } from '../ui/kit/Pantalla';
import { Aviso } from '../ui/kit';
import { apiFetch } from '../../lib/api';
import { CargaDelLocal, type EstadoDeCarga } from '../ui/CargaDelLocal';

export const dynamic = 'force-dynamic';

// Actualizar stock y precios con los archivos del sistema del local (12/12/2026). Cambia
// el stock de miles de productos y la lista de precios: solo los dueños (la API lo exige).
export default async function ActualizarStockPagina() {
  let estado: EstadoDeCarga | null = null;
  let error: string | null = null;
  let sinPermiso = false;
  try {
    const r = await apiFetch('/abastecimiento/carga/estado');
    if (r.status === 403) sinPermiso = true;
    else if (!r.ok) throw new Error(`API respondió ${r.status}`);
    else estado = (await r.json()) as EstadoDeCarga;
  } catch (e) {
    error = e instanceof Error ? e.message : 'Error desconocido';
  }

  return (
    <Pantalla activo="/actualizar-stock">
      {sinPermiso ? (
        <Aviso tono="info">Actualizar el stock y los precios lo hacen solo los dueños.</Aviso>
      ) : error || !estado ? (
        <Aviso tono="error">No pude consultar la API ({error ?? 'sin datos'}).</Aviso>
      ) : (
        <CargaDelLocal inicial={estado} />
      )}
    </Pantalla>
  );
}
