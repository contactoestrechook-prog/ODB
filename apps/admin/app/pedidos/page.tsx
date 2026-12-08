import { Pantalla } from '../ui/kit/Pantalla';
import { Aviso } from '../ui/kit';
import { apiFetch } from '../../lib/api';
import { PedidosWorkspace } from '../ui/PedidosWorkspace';
import { cookies } from 'next/headers';
import { puedeCargarRepartidores, rolDesdeToken, rolesDesdeToken } from '../lib/permisos';

export const dynamic = 'force-dynamic';

export default async function Pedidos() {
  // el simulador de PedidosYa es de dirección: a los demás la API se lo rechaza
  const token = (await cookies()).get('odb_token')?.value;
  const rol = rolDesdeToken(token);
  // deshacer un «Entregado» marcado por error: solo dueños (8/12/2026); la API lo vuelve a mirar
  const esDueno = rolesDesdeToken(token).includes('dueno');
  let pedidos: any[] = [];
  let error: string | null = null;
  try {
    const r = await apiFetch('/pedidos');
    if (r.ok) pedidos = await r.json();
    else throw new Error('La API respondió con error');
  } catch (e) {
    error = e instanceof Error ? e.message : 'Error desconocido';
  }

  return (
    <Pantalla activo="/pedidos" ancho="completo">
      {error ? (
        <Aviso tono="error">No pude consultar la API ({error}).</Aviso>
      ) : (
        <PedidosWorkspace inicial={pedidos} puedeSimular={rol === 'dueno' || rol === 'gerente'} puedeCargarRepartidor={puedeCargarRepartidores(rol)} puedeDeshacerEntrega={esDueno} />
      )}
    </Pantalla>
  );
}
