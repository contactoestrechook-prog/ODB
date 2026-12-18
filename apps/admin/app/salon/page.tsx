import { cookies } from 'next/headers';
import { apiFetch } from '../../lib/api';
import { Pantalla } from '../ui/kit/Pantalla';
import { SalonWorkspace } from '../ui/SalonWorkspace';
import { datosDesdeToken, esEncerrado, pestanasDelSalon, rolesDesdeToken, sucursalDesdeToken, veTodoElArmado } from '../lib/permisos';

export const dynamic = 'force-dynamic';

// Op salón (5/11/2026): armar lo asignado, stock con su lugar y puerta de depósito.
// Para el op salón y fiambrería es la ÚNICA pantalla: sin el menú del sistema. En el celular
// va como siempre; en la compu usa el ancho que hay (1/12/2026, la compu de fiambrería:
// quedaba en una franja de celular con las palabras cortadas letra por letra)
// (Leandro: «100 mobile… que no accedan ni a cajas ni a administración ni a nada»).
export default async function Salon() {
  const token = (await cookies()).get('odb_token')?.value;
  const { nombre, sub: miId } = datosDesdeToken(token);
  // op salón y fiambrería (sin otro rol): la pantalla de celular, solo lo suyo
  const roles = rolesDesdeToken(token);
  const esOp = esEncerrado(roles);
  // la sala de control (los pedidos de todos) solo para dueños, gerentes y la
  // caja que no arma; el que arma ve lo suyo (19/11/2026)
  const verTodos = veTodoElArmado(roles);
  // huevos, solo para fiambrería; Stock y Puerta de depósito, para todos (1/12/2026)
  const pestanas = pestanasDelSalon(roles);
  let proveedores: any[] = [];
  let sucursales: any[] = [];
  try {
    // los proveedores son para cargar la Puerta de depósito
    const [rp, rs] = await Promise.all([apiFetch('/proveedores'), apiFetch('/sucursales')]);
    if (rp.ok) proveedores = await rp.json();
    if (rs.ok) sucursales = await rs.json();
  } catch {
    // las pestañas avisan solas si la API no responde
  }
  const propia = sucursalDesdeToken(token);
  const trabajo = (
    <SalonWorkspace
      pestanas={pestanas}
      proveedores={(proveedores ?? []).filter((p: any) => p.activo !== false).map((p: any) => ({ id: p.id, nombre: p.nombre }))}
      // el op salón trabaja en SU sucursal; sin sucursal fija, en todas (27/11/2026)
      sucursales={(sucursales ?? []).filter((s: any) => !esOp || !propia || s.id === propia).map((s: any) => ({ id: s.id, nombre: s.nombre }))}
      sucursalPropia={propia}
      verTodos={verTodos}
      miId={miId}
    />
  );
  // los que mandan: la sala de control a lo ancho (rediseño del 17/11/2026)
  if (!esOp && verTodos) return <Pantalla activo="/salon" ancho="ancho" bajada="Quién arma cada pedido y por dónde va, dónde está cada producto y lo que entra por la puerta de depósito">{trabajo}</Pantalla>;
  // el que arma y tiene más pantallas (depósito, caja que arma): con su menú, pero solo lo suyo
  if (!esOp) return <Pantalla activo="/salon" bajada="Los pedidos que te asignaron para armar">{trabajo}</Pantalla>;

  const sucursal = (sucursales ?? []).find((s: any) => s.id === propia)?.nombre ?? null;
  return (
    <main className="min-h-dvh bg-crema">
      <header className="sticky top-0 z-30 bg-tinta px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex w-full max-w-lg items-center gap-3 lg:max-w-6xl">
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold leading-tight">Salón{sucursal ? ` · ${sucursal}` : ''}</p>
          <p className="truncate text-xs text-white/70">{nombre ?? ''}</p>
        </div>
        {/* consultar un precio e imprimir la etiqueta: lo hace cualquiera (18/12/2026) */}
        <a href="/precios" className="rounded-full px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10">Precios</a>
        <a href="/cambiar-clave" className="rounded-full px-3 py-1.5 text-xs text-white/80 hover:bg-white/10">Mi clave</a>
        <a href="/api/salir" className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10">Salir</a>
        </div>
      </header>
      <div className="mx-auto w-full max-w-lg px-4 lg:max-w-[74rem] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">{trabajo}</div>
    </main>
  );
}
