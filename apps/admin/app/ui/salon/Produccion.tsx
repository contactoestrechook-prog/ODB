'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { fechaHora, fechaISO, hora, hoyISO, numero } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import { Aviso, Boton, Campo, Cargando, Etiqueta, Selector, Tarjeta, TarjetaCabecera, Vacio, unir, useConfirmar } from '../kit';
import { Contador } from './Contador';
import { api, nombrePropio, sucursalCorta, type Sucursal } from './comun';

// SALÓN › «PRODUCCIÓN» (Juan Pablo, 18/12/2026: «me faltaría agregarlo de picadas, sándwich
// de miga, picadas chicas, grandes, para que las chicas ingresen… que sea más fácil, porque si
// no yo tengo que entrar ahora por remito y todo»).
// Lo que se hace en ODB va directo al stock: se pone cuánto se hizo de cada cosa con + y − y
// se toca «Sumar al stock». Al lado, lo que se cargó, con quién y a qué hora; quien lo cargó
// lo deshace el mismo día (otro día, el dueño o el gerente).

type Producto = { id: string; nombre: string; grupo: string; hay: number; enPedidos: number };
type Carga = { id: string; producto: string; cantidad: number; quien: string | null; cuando: string; deshecho: boolean; deshizo: string | null; puedeDeshacer: boolean };
type Datos = { sucursales: Sucursal[]; sucursalId: string | null };
type DatosDeUna = Datos & { sucursal: string; productos: Producto[]; hoy: number; cargas: Carga[] };
/** Lo que pasó, al lado del botón que se tocó: arriba de todo, en el celular no se ve. */
type Mensaje = { donde: string; ok: boolean; texto: string };

const A_LA_VISTA = 6;
const MAXIMO = 500;
const unidades = (n: number) => cuantos(n, 'unidad', 'unidades');
const cuando = (iso: string) => (fechaISO(iso) === hoyISO() ? `hoy a las ${hora(iso)}` : fechaHora(iso));
const juntar = (partes: string[]) => partes.join(', ').replace(/, ([^,]*)$/, ' y $1');

function useProduccion() {
  const [datos, setDatos] = useState<Datos | DatosDeUna | null>(null);
  const [sinRespuesta, setSinRespuesta] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const elegida = useRef<string | null>(null);
  const ocupado = useRef(false);

  const cargar = useCallback(async (): Promise<Datos | DatosDeUna | null> => {
    try {
      const d = await api<Datos | DatosDeUna>('GET', { recurso: 'produccion', ...(elegida.current ? { sucursalId: elegida.current } : {}) });
      elegida.current = d.sucursalId;
      setDatos(d);
      setSinRespuesta(null);
      return d;
    } catch (e) { setSinRespuesta(e instanceof Error ? e.message : 'No pude hablar con el sistema'); return null; }
  }, []);
  useEffect(() => {
    const primera = setTimeout(cargar, 0);
    const siSeVe = () => { if (document.visibilityState === 'visible') cargar(); };
    const t = setInterval(siSeVe, 60_000);
    document.addEventListener('visibilitychange', siSeVe);
    return () => { clearTimeout(primera); clearInterval(t); document.removeEventListener('visibilitychange', siSeVe); };
  }, [cargar]);

  const elegir = (id: string) => {
    elegida.current = id || null;
    setMensaje(null);
    setDatos((d) => (d ? { sucursales: d.sucursales, sucursalId: null } : d));
    cargar();
  };

  /** Guarda y dice qué pasó al lado del botón. Un doble toque no guarda dos veces. */
  const hacer = async (donde: string, cuerpo: Record<string, unknown>, listo: string | ((d: Datos | DatosDeUna | null) => string)): Promise<boolean> => {
    if (ocupado.current) return false;
    ocupado.current = true;
    setGuardando(donde); setMensaje(null);
    try {
      await api('POST', cuerpo);
      // primero se vuelve a leer el stock: lo que se dice es lo que quedó de verdad
      const d = await cargar();
      setMensaje({ donde, ok: true, texto: typeof listo === 'string' ? listo : listo(d) });
      return true;
    } catch (e) {
      setMensaje({ donde, ok: false, texto: e instanceof Error ? e.message : 'No se pudo guardar. Probá de nuevo.' });
      return false;
    } finally { ocupado.current = false; setGuardando(null); }
  };
  const avisoDe = (donde: string) => mensaje?.donde === donde && <Aviso tono={mensaje.ok ? 'ok' : 'error'} className="mt-3">{mensaje.texto}</Aviso>;
  return { datos, sinRespuesta, cargar, elegir, hacer, guardando, avisoDe };
}
type Estado = ReturnType<typeof useProduccion>;

/** «Hay 35 en stock · 4 en pedidos sin entregar». */
function enStock(p: Producto) {
  return `Hay ${numero(p.hay)} en stock${p.enPedidos ? ` · ${numero(p.enPedidos)} en pedidos sin entregar` : ''}`;
}

function Sumar({ d, h }: { d: DatosDeUna; h: Estado }) {
  const [x, setX] = useState<Record<string, number>>({});
  const elegidos = d.productos.filter((p) => (x[p.id] ?? 0) > 0);
  const total = elegidos.reduce((t, p) => t + x[p.id], 0);
  if (!d.productos.length) {
    return <Vacio titulo="No hay nada marcado como producción propia" texto="Avisale al dueño: él elige qué se carga acá." />;
  }
  const grupos = [...new Set(d.productos.map((p) => p.grupo))];
  const sumar = async () => {
    if (!total) return;
    const listo = (nuevo: Datos | DatosDeUna | null) => {
      const quedo = nuevo && 'productos' in nuevo ? elegidos.map((p) => nuevo.productos.find((n) => n.id === p.id)).filter((n) => !!n).map((n) => `${n.nombre}: ahora hay ${numero(n.hay)}`) : [];
      return `Listo, ya está en el stock de ${sucursalCorta(d.sucursal)}. ${quedo.length ? `${quedo.join(' · ')}.` : `Se sumaron ${unidades(total)}.`}`;
    };
    const items = elegidos.map((p) => ({ productoId: p.id, cantidad: x[p.id] }));
    if (await h.hacer('sumar', { accion: 'produccion', sucursalId: d.sucursalId, items }, listo)) setX({});
  };
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Sumar lo que se hizo" sub={`Va directo al stock de ${sucursalCorta(d.sucursal)}, sin remito`} />
      <form className="@container px-4 pb-4 sm:px-5 sm:pb-5" onSubmit={(e) => { e.preventDefault(); sumar(); }}>
        {grupos.map((g) => (
          <section key={g} aria-label={g} className="pt-2">
            <h3 className="border-b border-black/[0.06] pb-1.5 pt-2 text-xs font-semibold uppercase tracking-wide text-tinta/60">{g}</h3>
            <div className="divide-y divide-black/[0.06]">
              {d.productos.filter((p) => p.grupo === g).map((p) => (
                <Contador
                  key={p.id}
                  etiqueta={p.nombre}
                  ayuda={enStock(p)}
                  valor={x[p.id] ?? 0}
                  maximo={MAXIMO}
                  total={x[p.id] ? `Quedan ${numero(p.hay + x[p.id])}` : '—'}
                  onCambiar={(n) => setX({ ...x, [p.id]: n })}
                />
              ))}
            </div>
          </section>
        ))}
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-black/[0.06] pt-4">
          <div role="status" className={unir('min-w-44 flex-1 text-sm', total > 0 && 'rounded-xl bg-atencion-suave px-3 py-2')}>
            {total
              ? <p className="text-tinta"><span className="font-semibold">Todavía no está en el stock.</span> Tocá el botón para sumar {juntar(elegidos.map((p) => `${numero(x[p.id])} ${p.nombre}`))}.</p>
              : <p className="text-tinta/60">Poné cuánto se hizo de cada uno.</p>}
          </div>
          <Boton type="submit" className="w-full @lg:w-auto" disabled={!total || !!h.guardando} cargando={h.guardando === 'sumar'}>
            {total ? `Sumar ${unidades(total)} al stock` : 'Sumar al stock'}
          </Boton>
        </div>
        {h.avisoDe('sumar')}
      </form>
    </Tarjeta>
  );
}

function Cargas({ d, h }: { d: DatosDeUna; h: Estado }) {
  const { confirmar, dialogo } = useConfirmar();
  const [todas, setTodas] = useState(false);
  const deshacer = async (c: Carga) => {
    if (!(await confirmar({ titulo: '¿Deshacer esta carga?', texto: `${numero(c.cantidad)} ${c.producto}. Sale del stock y queda tachada.`, textoConfirmar: 'Deshacer', variante: 'peligro' }))) return;
    await h.hacer('cargas', { accion: 'produccion-deshacer', id: c.id }, 'Se deshizo: salió del stock.');
  };
  const filas = todas ? d.cargas : d.cargas.slice(0, A_LA_VISTA);
  return (
    <>
      <Tarjeta relleno={false}>
        <TarjetaCabecera titulo="Lo que se cargó" sub={d.hoy ? `Hoy: ${unidades(d.hoy)}` : 'Hoy todavía nada'} />
        {h.avisoDe('cargas') && <div className="px-4 pb-3 sm:px-5">{h.avisoDe('cargas')}</div>}
        {d.cargas.length === 0
          ? <Vacio className="m-4" titulo="Todavía no se cargó nada" texto="Cada vez que se sume lo que se hizo queda acá, con el nombre y la hora." />
          : (
            <>
              <ul className="divide-y divide-black/[0.06]">
                {filas.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                      <p className={unir('break-words text-sm', c.deshecho ? 'text-tinta/60 line-through' : 'text-tinta')}>
                        <span className="importe font-semibold">{numero(c.cantidad)}</span> {c.producto}
                      </p>
                      <p className="mt-0.5 text-xs text-tinta/60">{nombrePropio(c.quien) || 'Sin nombre'}, {cuando(c.cuando)}</p>
                      {c.deshecho && <p className="text-xs text-tinta/60">Se deshizo{c.deshizo ? `: ${nombrePropio(c.deshizo)}` : ''}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {c.deshecho && <Etiqueta>Deshecha</Etiqueta>}
                      {c.puedeDeshacer && (
                        <Boton tamano="chico" variante="fantasma" disabled={!!h.guardando} onClick={() => deshacer(c)} aria-label={`Deshacer: ${numero(c.cantidad)} ${c.producto}`}>Deshacer</Boton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {d.cargas.length > A_LA_VISTA && (
                <div className="border-t border-black/[0.06] px-4 py-3 sm:px-5">
                  <Boton tamano="chico" variante="secundario" onClick={() => setTodas(!todas)} aria-expanded={todas}>{todas ? `Ver solo ${A_LA_VISTA}` : `Ver las últimas ${d.cargas.length}`}</Boton>
                </div>
              )}
            </>
          )}
      </Tarjeta>
      {dialogo}
    </>
  );
}

/** Dos columnas si hay lugar de verdad: se mira el ancho de este bloque, no el de la ventana. */
function DosColumnas({ izquierda, derecha }: { izquierda: ReactNode; derecha: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @3xl:gap-5">
        <div className="min-w-0 space-y-4">{izquierda}</div>
        <div className="min-w-0 space-y-4">{derecha}</div>
      </div>
    </div>
  );
}

export function ProduccionSalon() {
  const h = useProduccion();
  const reintentar = <Boton tamano="chico" variante="secundario" onClick={h.cargar}>Reintentar</Boton>;
  if (!h.datos) {
    return h.sinRespuesta
      ? <Aviso tono="error" titulo="No pude traer la producción" accion={reintentar}>{h.sinRespuesta}</Aviso>
      : <Cargando bloque texto="Buscando las picadas y los sándwiches…" />;
  }
  return (
    <div className="space-y-4">
      {h.datos.sucursales.length > 1 && (
        <Campo etiqueta="Sucursal" className="lg:max-w-sm">
          <Selector value={h.datos.sucursalId ?? ''} onChange={(e) => h.elegir(e.target.value)} vacio="Elegí la sucursal" opciones={h.datos.sucursales.map((s) => ({ valor: s.id, etiqueta: sucursalCorta(s.nombre) }))} />
        </Campo>
      )}
      {h.sinRespuesta && <Aviso tono="error" titulo="No se pudo actualizar" accion={reintentar}>{h.sinRespuesta}</Aviso>}
      {'productos' in h.datos && (
        <DosColumnas
          izquierda={<Sumar key={h.datos.sucursalId} d={h.datos} h={h} />}
          derecha={<Cargas d={h.datos} h={h} />}
        />
      )}
    </div>
  );
}
