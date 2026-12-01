import { apiFetch } from '../../lib/api';
import { Aviso, Etiqueta, TablaResponsiva, Tarjeta, TarjetaCabecera, Vacio, unir } from '../ui/kit';
import { Pantalla } from '../ui/kit/Pantalla';
import { QuienEstaConectado } from '../ui/QuienEstaConectado';
import { conPantallas } from '../lib/conexiones-servidor';
import { pesos } from '../lib/formato';
import { cuantos, enPalabras } from '../lib/texto-claro';

export const dynamic = 'force-dynamic';

function Barra({ valor, max, invertido }: { valor: number; max: number; invertido?: boolean }) {
  // invertido=true: menos es mejor (verde para los más bajos)
  const pct = max > 0 ? Math.max((valor / max) * 100, 3) : 0;
  return (
    <div className="mt-1 h-1.5 rounded-full bg-crema">
      <div className={unir('h-1.5 rounded-full', invertido ? 'bg-ok' : 'bg-marca')} style={{ width: `${pct}%` }} />
    </div>
  );
}

// El primero de cada ranking (antes un trofeo)
function Empleado({ nombre, primero, detalle }: { nombre: string; primero: boolean; detalle: string }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
        <span className="min-w-0 break-words">{nombre}</span>
        {primero && <Etiqueta tono="ok">1°</Etiqueta>}
      </p>
      <p className="text-xs font-normal text-tinta/60">{detalle}</p>
    </>
  );
}

export default async function Eficiencia() {
  const [rx, rc, rp, rs] = await Promise.all([
    // quién está conectado y cuándo fue la última vez (1/12/2026)
    apiFetch('/conexiones').catch(() => null),
    apiFetch('/eficiencia/cajeros'),
    apiFetch('/eficiencia/preparadores'),
    // el armado en el salón, carga por carga (op salón, 5/11/2026)
    apiFetch('/salon/tiempos?dias=7'),
  ]);
  const conexiones = rx?.ok ? await rx.json().then(conPantallas).catch(() => null) : null;
  const cajeros: any[] = rc.ok ? await rc.json() : [];
  const preparadores: any[] = rp.ok ? await rp.json() : [];
  const salon: any[] = rs.ok ? await rs.json() : [];
  const maxSalon = Math.max(...salon.map((s) => Number(s.minTotal) || 0), 1);

  const maxTph = Math.max(...cajeros.map((c) => Number(c.tickets_hora) || 0), 1);
  const maxPrep = Math.max(...preparadores.map((p) => Number(p.prep_min) || 0), 1);

  return (
    <Pantalla activo="/eficiencia">
      <QuienEstaConectado inicial={conexiones} />

      <Aviso tono="neutro" titulo="Ley ODB: todo medido, cada empleado cuantificado">
        El sistema cronometra cada operación y la atribuye a quien la hizo: el cajero por cada cliente, el repositor por cada pedido. Las métricas se llenan a medida que se opera.
      </Aviso>

      {/* CAJEROS */}
      <Tarjeta relleno={false} className="overflow-hidden">
        <TarjetaCabecera titulo="Cajeros · velocidad de atención" />
        <TablaResponsiva
          sinMarco
          etiqueta="Cajeros: velocidad de atención"
          filas={cajeros}
          claveFila="usuario"
          vacio={<Vacio className="m-4" titulo="Sin sesiones de caja medidas todavía." />}
          columnas={[
            {
              clave: 'empleado',
              titulo: 'Empleado',
              principal: true,
              celda: (c, i) => <Empleado nombre={c.usuario} primero={i === 0} detalle={`${enPalabras(c.rol)}, ${cuantos(c.sesiones, 'sesión', 'sesiones')}`} />,
            },
            { clave: 'tickets', titulo: 'Tickets', importe: true, celda: (c) => c.tickets },
            { clave: 'minCliente', titulo: 'Min/cliente', importe: true, claseCelda: 'font-medium', celda: (c) => `${c.min_por_ticket ?? '—'}′` },
            {
              clave: 'porHora',
              titulo: 'Clientes/hora',
              ancho: 'w-40',
              celda: (c) => (
                <div className="min-w-24">
                  <span className="text-xs">{c.tickets_hora ?? '—'}/h</span>
                  <Barra valor={Number(c.tickets_hora) || 0} max={maxTph} />
                </div>
              ),
            },
            { clave: 'facturado', titulo: 'Facturado', importe: true, claseCelda: 'text-tinta/70', celda: (c) => pesos(Number(c.monto) || 0) },
          ]}
        />
      </Tarjeta>

      {/* SALÓN: asignado por la caja → primer producto al carro → «Terminé» */}
      <Tarjeta relleno={false} className="overflow-hidden">
        <TarjetaCabecera titulo="Armado en el salón · últimos 7 días" />
        <TablaResponsiva
          sinMarco
          etiqueta="Armado en el salón: tiempos por persona"
          filas={salon}
          claveFila="usuarioId"
          vacio={<Vacio className="m-4" titulo="Todavía no hay pedidos armados desde Salón." texto="Se mide desde que la caja asigna el pedido hasta que la persona toca «Finalizar»." />}
          columnas={[
            { clave: 'empleado', titulo: 'Empleado', principal: true, celda: (s, i) => <Empleado nombre={s.nombre} primero={i === 0} detalle={`${s.productos} cargas al carro`} /> },
            { clave: 'pedidos', titulo: 'Pedidos', importe: true, celda: (s) => s.pedidos },
            { clave: 'arranque', titulo: 'En arrancar', importe: true, claseCelda: 'text-tinta/70', celda: (s) => (s.minArranque == null ? '—' : `${s.minArranque} min`) },
            {
              clave: 'total',
              titulo: 'Asignado → terminado',
              ancho: 'w-48',
              celda: (s) => (
                <div className="min-w-24">
                  <span className="text-xs font-medium">{s.minTotal ?? '—'} min/pedido</span>
                  <Barra valor={Number(s.minTotal) || 0} max={maxSalon} invertido />
                </div>
              ),
            },
            { clave: 'ritmo', titulo: 'Ritmo', importe: true, claseCelda: 'text-tinta/70', celda: (s) => (s.segPorProducto == null ? '—' : `${s.segPorProducto} s/producto`) },
          ]}
        />
      </Tarjeta>

      {/* PREPARADORES */}
      <Tarjeta relleno={false} className="overflow-hidden">
        <TarjetaCabecera titulo="Preparación de pedidos · tiempo de armado" />
        <TablaResponsiva
          sinMarco
          etiqueta="Preparación de pedidos: tiempo de armado"
          filas={[...preparadores].sort((a, b) => Number(a.prep_min) - Number(b.prep_min))}
          claveFila="usuario"
          vacio={<Vacio className="m-4" titulo="Sin pedidos preparados medidos todavía." />}
          columnas={[
            {
              clave: 'empleado',
              titulo: 'Empleado',
              principal: true,
              celda: (p, i) => <Empleado nombre={p.usuario} primero={i === 0} detalle={p.rol} />,
            },
            { clave: 'pedidos', titulo: 'Pedidos', importe: true, celda: (p) => p.pedidos },
            {
              clave: 'armado',
              titulo: 'Tiempo de armado',
              ancho: 'w-48',
              celda: (p) => (
                <div className="min-w-24">
                  <span className="text-xs font-medium">{p.prep_min ?? '—'} min/pedido</span>
                  <Barra valor={Number(p.prep_min) || 0} max={maxPrep} invertido />
                </div>
              ),
            },
            { clave: 'entrega', titulo: 'Entrega', importe: true, claseCelda: 'text-tinta/70', celda: (p) => `${p.entrega_min ?? '—'} min` },
          ]}
        />
      </Tarjeta>
    </Pantalla>
  );
}
