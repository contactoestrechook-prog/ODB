'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  aparatosEnPalabras, cuandoFue, desdeCuando, duracion, horario, nombreDelDia, sinUso,
  type Conexiones, type DetalleConexiones, type EstadoConexion, type PersonaConectada,
} from '../lib/conexiones';
import { fecha, fechaISO, hora } from '../lib/formato';
import { Aviso, Boton, Cargando, Chips, Etiqueta, Modal, TablaResponsiva, Tarjeta, TarjetaCabecera, Vacio, unir, type TonoEtiqueta } from './kit';
import { nombrePropio, sucursalCorta } from './salon/comun';

// QUIÉN ESTÁ CONECTADO (Leandro, 1/12/2026: «necesitamos un módulo para ver qué
// usuarios están online, los que están offline, cuándo fue la última vez»).
// Va arriba de Eficiencia y se actualiza solo. Las cuentas las hace la API
// (apps/api/src/conexiones).

const CADA_MS = 30_000;
// la lista larga se pliega: abajo siguen los tiempos de trabajo
const A_LA_VISTA = 10;

const ESTADOS: Record<EstadoConexion, { texto: string; tono: TonoEtiqueta }> = {
  en_linea: { texto: 'En línea', tono: 'ok' },
  sin_usar: { texto: 'Abierto, sin usar', tono: 'atencion' },
  desconectado: { texto: 'Desconectado', tono: 'neutro' },
  sin_registro: { texto: 'Desconectado', tono: 'neutro' },
};
type Filtro = 'todos' | 'en_linea' | 'sin_usar' | 'desconectado';
const filtroDe = (p: PersonaConectada): Filtro => (p.estado === 'sin_registro' ? 'desconectado' : p.estado);

const ROLES: Record<string, string> = {
  dueno: 'Dueño', gerente: 'Gerente', administrativo: 'Administración', comprador: 'Compras', cajero: 'Caja',
  deposito: 'Depósito', repartidor: 'Reparto', op_salon: 'Salón', fiambreria: 'Fiambrería',
};

function Persona({ p }: { p: PersonaConectada }) {
  const datos = [p.roles.map((r) => ROLES[r]).filter(Boolean).join(', '), sucursalCorta(p.sucursal)].filter(Boolean);
  return (
    <>
      <p className="break-words font-medium">{nombrePropio(p.nombre)}</p>
      {datos.map((d) => <p key={d} className="text-xs font-normal text-tinta/60">{d}</p>)}
    </>
  );
}

function UltimaVez({ p, ahora }: { p: PersonaConectada; ahora: string }) {
  if (p.ultimoUso) return <p>{cuandoFue(p.ultimoUso, ahora)}</p>;
  if (!p.ultimaAccion) return <p className="text-tinta/60">Sin datos</p>;
  return (
    <>
      <p>{fecha(p.ultimaAccion, 'completa')}</p>
      <p className="text-xs text-tinta/60">Según lo último que hizo</p>
    </>
  );
}

function Donde({ p }: { p: PersonaConectada }) {
  const aparato = aparatosEnPalabras(p.aparatos);
  if (!p.pantalla && !aparato) return <span className="text-tinta/60">—</span>;
  return (
    <>
      {p.pantalla && <p>{p.pantalla}</p>}
      {aparato && <p className={unir(p.pantalla && 'text-xs text-tinta/60')}>{aparato}</p>}
    </>
  );
}

function Estado({ p }: { p: PersonaConectada }) {
  return <Etiqueta tono={ESTADOS[p.estado].tono} punto className="shrink-0">{ESTADOS[p.estado].texto}</Etiqueta>;
}

function Hoy({ p, datos }: { p: PersonaConectada; datos: Conexiones }) {
  if (!p.hoy) return <span className="text-tinta/60">{sinUso(fechaISO(datos.ahora), datos.midiendoDesde)}</span>;
  return (
    <>
      <p>{horario(p.hoy.desde, p.hoy.hasta)}</p>
      <p className="text-xs text-tinta/60">{duracion(p.hoy.minutos)} de uso</p>
    </>
  );
}

// En el celular: el nombre con su estado al lado, y solo los datos que hay.
function TarjetaCelular({ p, datos }: { p: PersonaConectada; datos: Conexiones }) {
  const dato = 'min-w-0 text-sm text-tinta';
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><Persona p={p} /></div>
        <Estado p={p} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
        <div className={dato}>
          <dt className="text-xs text-tinta/60">Última vez que lo usó</dt>
          <dd><UltimaVez p={p} ahora={datos.ahora} /></dd>
        </div>
        {(p.pantalla || p.aparatos.length > 0) && (
          <div className={dato}>
            <dt className="text-xs text-tinta/60">Dónde</dt>
            <dd><Donde p={p} /></dd>
          </div>
        )}
        {p.hoy && (
          <div className={dato}>
            <dt className="text-xs text-tinta/60">Hoy</dt>
            <dd><Hoy p={p} datos={datos} /></dd>
          </div>
        )}
      </dl>
    </>
  );
}

function DiasDe({ persona, ahora, onCerrar }: { persona: PersonaConectada; ahora: string; onCerrar: () => void }) {
  const [datos, setDatos] = useState<DetalleConexiones | null>(null);
  const [error, setError] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/conexiones/${persona.id}`, { cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(d?.dias)) throw new Error();
      setDatos(d);
      setError(false);
    } catch { setError(true); }
  }, [persona.id]);
  useEffect(() => { cargar(); }, [cargar]);

  return (
    <Modal abierto onCerrar={onCerrar} titulo={nombrePropio(persona.nombre)} descripcion="Cuándo usó el sistema en los últimos 14 días" pie={<Boton variante="secundario" onClick={onCerrar}>Volver</Boton>}>
      {error ? (
        <Aviso tono="error" titulo="No pude traer sus días" accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>Puede ser la conexión. Probá de nuevo.</Aviso>
      ) : !datos ? (
        <Cargando bloque texto="Buscando sus días…" />
      ) : datos.dias.length === 0 ? (
        <Vacio titulo="Todavía no hay días medidos" texto="Aparecen a medida que el equipo usa el sistema." />
      ) : (
        <>
          <ol className="divide-y divide-black/[0.06]">
            {datos.dias.map((d) => (
              <li key={d.dia} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-sm font-semibold text-tinta">{nombreDelDia(d.dia, ahora)}</p>
                  <p className={unir('importe shrink-0 text-sm', d.tramos.length ? 'text-tinta' : 'text-tinta/60')}>{d.tramos.length ? duracion(d.minutos) : sinUso(d.dia, datos.midiendoDesde)}</p>
                </div>
                {d.tramos.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {d.tramos.map((t) => (
                      <li key={t.desde} className="flex items-baseline justify-between gap-3 text-sm text-tinta/70">
                        <span className="tabular-nums">{horario(t.desde, t.hasta)}</span>
                        <span className="shrink-0 text-xs text-tinta/60">{aparatosEnPalabras(t.aparatos)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-tinta/60">{desdeCuando(datos.midiendoDesde, ahora)}. Más de 10 minutos sin tocar nada corta el horario.</p>
        </>
      )}
    </Modal>
  );
}

export function QuienEstaConectado({ inicial }: { inicial: Conexiones | null }) {
  const [datos, setDatos] = useState<Conexiones | null>(inicial);
  const [falla, setFalla] = useState(!inicial);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [todas, setTodas] = useState(false);
  const [abierta, setAbierta] = useState<PersonaConectada | null>(null);
  const pidiendo = useRef(false);

  const cargar = useCallback(async () => {
    if (pidiendo.current) return;
    pidiendo.current = true;
    try {
      const r = await fetch('/api/conexiones', { cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(d?.personas)) throw new Error();
      setDatos(d);
      setFalla(false);
    } catch { setFalla(true); } finally { pidiendo.current = false; }
  }, []);

  // se actualiza solo mientras la están mirando
  useEffect(() => {
    const siSeVe = () => { if (document.visibilityState === 'visible') cargar(); };
    const t = setInterval(siSeVe, CADA_MS);
    document.addEventListener('visibilitychange', siSeVe);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', siSeVe); };
  }, [cargar]);

  const cuenta = useMemo(() => {
    const c: Record<Filtro, number> = { todos: 0, en_linea: 0, sin_usar: 0, desconectado: 0 };
    for (const p of datos?.personas ?? []) { c.todos += 1; c[filtroDe(p)] += 1; }
    return c;
  }, [datos]);
  const delFiltro = (datos?.personas ?? []).filter((p) => filtro === 'todos' || filtroDe(p) === filtro);
  const visibles = todas ? delFiltro : delFiltro.slice(0, A_LA_VISTA);

  return (
    <>
      <Tarjeta relleno={false} className="overflow-hidden">
        <TarjetaCabecera
          titulo="Quién está conectado"
          sub="En línea: lo usó en los últimos 5 minutos. Abierto, sin usar: entró hoy y no tocó «Salir» (aunque tenga el celular guardado), pero hace más de 5 minutos que no lo toca."
        />
        {falla && (
          <Aviso tono="error" className="m-4" titulo={datos ? `No se pudo actualizar: esto es de las ${hora(datos.ahora)}` : 'No pude traer quién está conectado'} accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>
            Puede ser la conexión. Se vuelve a probar solo.
          </Aviso>
        )}
        {datos && (
          <>
            <div className="border-b border-black/[0.06] px-4 py-3 sm:px-5">
              <Chips
                etiquetaAccesible="Estado"
                valor={filtro}
                onCambiar={(f) => { setFiltro(f); setTodas(false); }}
                opciones={[
                  { valor: 'todos', etiqueta: 'Todos', cuenta: cuenta.todos },
                  { valor: 'en_linea', etiqueta: 'En línea', cuenta: cuenta.en_linea },
                  { valor: 'sin_usar', etiqueta: 'Abierto, sin usar', cuenta: cuenta.sin_usar },
                  { valor: 'desconectado', etiqueta: 'Desconectados', cuenta: cuenta.desconectado },
                ]}
              />
            </div>
            <TablaResponsiva
              sinMarco
              etiqueta="Quién está conectado"
              filas={visibles}
              claveFila="id"
              tarjetaMovil={(p) => <TarjetaCelular p={p} datos={datos} />}
              vacio={<Vacio className="m-4" titulo="No hay nadie así en este momento" texto="Tocá «Todos» para ver al equipo completo." />}
              columnas={[
                { clave: 'persona', titulo: 'Persona', principal: true, ancho: 'min-w-44', celda: (p) => <Persona p={p} /> },
                { clave: 'estado', titulo: 'Estado', claseCelda: 'whitespace-nowrap', celda: (p) => <Estado p={p} /> },
                { clave: 'ultima', titulo: 'Última vez que lo usó', ancho: 'min-w-40', celda: (p) => <UltimaVez p={p} ahora={datos.ahora} /> },
                { clave: 'donde', titulo: 'Dónde', ancho: 'min-w-32', celda: (p) => <Donde p={p} /> },
                { clave: 'hoy', titulo: 'Hoy', ancho: 'min-w-36', celda: (p) => <Hoy p={p} datos={datos} /> },
                { clave: 'acciones', titulo: '', acciones: true, celda: (p) => <Boton tamano="chico" variante="secundario" onClick={() => setAbierta(p)}>Ver sus días</Boton> },
              ]}
              pie={
                <div className="space-y-3">
                  {delFiltro.length > A_LA_VISTA && (
                    <Boton tamano="chico" variante="secundario" onClick={() => setTodas(!todas)} aria-expanded={todas}>
                      {todas ? `Ver solo ${A_LA_VISTA}` : `Ver a los ${delFiltro.length}`}
                    </Boton>
                  )}
                  <div className="space-y-0.5 text-xs text-tinta/60">
                    <p>{desdeCuando(datos.midiendoDesde, datos.ahora)}. Lo de antes sale de lo último que hizo cada persona en el sistema.</p>
                    <p>Cuenta el uso del sistema: el trabajo lejos de la pantalla no aparece acá.</p>
                  </div>
                </div>
              }
            />
          </>
        )}
      </Tarjeta>
      {abierta && datos && <DiasDe persona={abierta} ahora={datos.ahora} onCerrar={() => setAbierta(null)} />}
    </>
  );
}
