'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fechaHora, hora, hoyISO, fechaISO, numero } from '../../lib/formato';
import { cuentaDeHuevos, HUEVOS_POR_MAPLE, MAPLES_POR_CAJON, sePuedeAnotar, type Armado } from '../../lib/huevos';
import { cuantos } from '../../lib/texto-claro';
import { Aviso, Boton, Campo, Cargando, Selector, Tarjeta, TarjetaCabecera, TarjetaCuerpo, Vacio, unir, useConfirmar } from '../kit';
import { api, nombrePropio, sucursalCorta, type Sucursal } from './comun';

// LOS HUEVOS, EN FIAMBRERÍA (Leandro, 1/12/2026: «de cajones los pasan a maple y de maple lo
// pasan a docena y media docena, a ellos»). Dos pasos, de celular, con botones grandes. La
// cuenta se ve mientras se carga: si no dan los huevos, dice cuántos faltan y no deja anotar.

type Anotacion = {
  id: string; paso: 'cajon' | 'maple'; cajones: number; maples: number; docenas: number; medias: number; rotos: number;
  cuando: string; quien: string | null; deshecho: boolean; puedeDeshacer: boolean;
};
type Datos = {
  sucursales: Sucursal[]; sucursalId: string | null; sucursal?: string; mueveStock?: boolean; sueltos?: number;
  hoy?: Armado & { cajones: number }; ultimos?: Anotacion[];
};

const NADA: Armado = { maples: 0, docenas: 0, medias: 0, rotos: 0 };
const A_LA_VISTA = 5;
/** Lo que pasó, al lado del botón que se tocó: arriba de todo, en el celular no se ve. */
type Mensaje = { donde: 'cajon' | 'maple' | 'lista'; ok: boolean; texto: string };

const docenas = (n: number) => cuantos(n, 'docena');
const medias = (n: number) => cuantos(n, 'media docena', 'medias docenas');
const maples = (n: number) => cuantos(n, 'maple');
const huevos = (n: number) => cuantos(n, 'huevo');
const juntar = (partes: string[]) => partes.join(', ').replace(/, ([^,]*)$/, ' y $1');

/** «Abrió 1 cajón: 12 maples», «Abrió 2 maples: 4 docenas y 2 medias docenas». */
function queHizo(a: Anotacion): string {
  if (a.paso === 'cajon') return `Abrió ${a.cajones === 0.5 ? 'medio cajón' : `${numero(a.cajones, 1)} ${a.cajones <= 1 ? 'cajón' : 'cajones'}`}: ${maples(a.maples)}`;
  const armo = juntar([a.docenas && docenas(a.docenas), a.medias && medias(a.medias), a.rotos && `${a.rotos === 1 ? '1 huevo roto' : `${numero(a.rotos)} huevos rotos`}`].filter(Boolean) as string[]);
  if (!a.maples) return `De los sueltos: ${armo}`;
  return armo ? `Abrió ${maples(a.maples)}: ${armo}` : `Abrió ${maples(a.maples)}`;
}

function Contador({ etiqueta, ayuda, valor, paso = 1, onCambiar }: { etiqueta: string; ayuda: string; valor: number; paso?: number; onCambiar: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5" role="group" aria-label={etiqueta}>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-tinta">{etiqueta}</p>
        <p className="text-xs text-tinta/60">{ayuda}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" disabled={valor <= 0} onClick={() => onCambiar(Math.max(0, valor - paso))} aria-label={`Menos ${etiqueta.toLowerCase()}`}>−</Boton>
        <span className="importe w-10 text-center text-xl font-bold text-tinta" aria-live="polite">{numero(valor, 1)}</span>
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" onClick={() => onCambiar(valor + paso)} aria-label={`Más ${etiqueta.toLowerCase()}`}>+</Boton>
      </div>
    </div>
  );
}

export function Huevos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [sinRespuesta, setSinRespuesta] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [cajones, setCajones] = useState(0);
  const [armado, setArmado] = useState<Armado>(NADA);
  const [guardando, setGuardando] = useState<'cajon' | 'maple' | null>(null);
  const [todos, setTodos] = useState(false);
  const elegida = useRef<string | null>(null);
  const { confirmar, dialogo } = useConfirmar();

  const cargar = useCallback(async () => {
    try {
      const d = await api<Datos>('GET', { recurso: 'huevos', ...(elegida.current ? { sucursalId: elegida.current } : {}) });
      elegida.current = d.sucursalId;
      setDatos(d);
      setSinRespuesta(null);
    } catch (e) { setSinRespuesta(e instanceof Error ? e.message : 'No pude hablar con el sistema'); }
  }, []);
  useEffect(() => {
    const primera = setTimeout(cargar, 0);
    const t = setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 60_000);
    return () => { clearTimeout(primera); clearInterval(t); };
  }, [cargar]);

  const elegir = (id: string) => {
    elegida.current = id || null;
    setCajones(0); setArmado(NADA); setMensaje(null); setDatos((d) => (d ? { sucursales: d.sucursales, sucursalId: null } : d));
    cargar();
  };

  async function anotar(paso: 'cajon' | 'maple') {
    if (guardando) return; // un doble toque no anota dos veces
    setGuardando(paso); setMensaje(null);
    try {
      await api('POST', { accion: 'huevos', sucursalId: datos?.sucursalId, paso, ...(paso === 'cajon' ? { cajones } : armado) });
      setMensaje({ donde: paso, ok: true, texto: paso === 'cajon' ? `Anotado: salieron ${maples(cajones * MAPLES_POR_CAJON)}.` : 'Anotado: quedó a tu nombre.' });
      if (paso === 'cajon') setCajones(0); else setArmado(NADA);
      await cargar();
    } catch (e) { setMensaje({ donde: paso, ok: false, texto: e instanceof Error ? e.message : 'No se pudo guardar. Probá de nuevo.' }); } finally { setGuardando(null); }
  }

  async function deshacer(a: Anotacion) {
    const si = await confirmar({ titulo: '¿Deshacer esto?', texto: `${queHizo(a)}. Queda tachado en la lista y deja de contar.`, textoConfirmar: 'Deshacer', variante: 'peligro' });
    if (!si) return;
    setMensaje(null);
    try {
      await api('POST', { accion: 'huevos-deshacer', id: a.id });
      setMensaje({ donde: 'lista', ok: true, texto: 'Se deshizo.' });
      await cargar();
    } catch (e) { setMensaje({ donde: 'lista', ok: false, texto: e instanceof Error ? e.message : 'No se pudo deshacer. Probá de nuevo.' }); }
  }

  if (!datos) {
    return sinRespuesta
      ? <Aviso tono="error" titulo="No pude traer los huevos" accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>{sinRespuesta}</Aviso>
      : <Cargando bloque texto="Buscando los huevos…" />;
  }

  const sueltos = datos.sueltos ?? 0;
  const cuenta = cuentaDeHuevos(sueltos, armado);
  const cargo = armado.maples + armado.docenas + armado.medias + armado.rotos > 0;
  const ultimos = datos.ultimos ?? [];
  const lugar = sucursalCorta(datos.sucursal);
  const avisoDe = (donde: Mensaje['donde']) => mensaje?.donde === donde && <Aviso tono={mensaje.ok ? 'ok' : 'error'} className="mt-3">{mensaje.texto}</Aviso>;

  return (
    <div className="max-w-5xl space-y-4">
      {datos.sucursales.length > 1 && (
        <Campo etiqueta="Sucursal" className="lg:max-w-sm">
          <Selector value={datos.sucursalId ?? ''} onChange={(e) => elegir(e.target.value)} vacio="Elegí la sucursal" opciones={datos.sucursales.map((s) => ({ valor: s.id, etiqueta: sucursalCorta(s.nombre) }))} />
        </Campo>
      )}
      {sinRespuesta && <Aviso tono="error" titulo="No se pudo actualizar" accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>{sinRespuesta}</Aviso>}

      {datos.sucursalId && datos.hoy && (
        <>
          {!datos.mueveStock && (
            <Aviso tono="info" titulo="Queda anotado, sin cambiar el stock">
              {lugar} todavía vende con el sistema anterior: seguí cargándolo ahí como hasta ahora.
            </Aviso>
          )}

          <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
          <div className="space-y-4">
          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="1. Abrir un cajón" sub={`Cada cajón trae ${MAPLES_POR_CAJON} maples`} />
            <TarjetaCuerpo>
              <Contador etiqueta="Cajones" ayuda="De a medio cajón" valor={cajones} paso={0.5} onCambiar={setCajones} />
              <Boton anchoCompleto className="mt-2" disabled={!cajones} cargando={guardando === 'cajon'} onClick={() => anotar('cajon')}>
                {cajones ? `Anotar ${maples(cajones * MAPLES_POR_CAJON)}` : 'Anotar el cajón'}
              </Boton>
              {avisoDe('cajon')}
            </TarjetaCuerpo>
          </Tarjeta>

          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="2. Pasar maples a docenas" sub={sueltos ? `Hay ${cuantos(sueltos, 'huevo suelto', 'huevos sueltos')} de antes` : `Cada maple trae ${HUEVOS_POR_MAPLE} huevos`} />
            <TarjetaCuerpo>
              <div className="divide-y divide-black/[0.06]">
                <Contador etiqueta="Maples que abriste" ayuda="30 huevos cada uno" valor={armado.maples} onCambiar={(n) => setArmado({ ...armado, maples: n })} />
                <Contador etiqueta="Docenas" ayuda="12 huevos" valor={armado.docenas} onCambiar={(n) => setArmado({ ...armado, docenas: n })} />
                <Contador etiqueta="Medias docenas" ayuda="6 huevos" valor={armado.medias} onCambiar={(n) => setArmado({ ...armado, medias: n })} />
                <Contador etiqueta="Huevos rotos" ayuda="Los que no sirven" valor={armado.rotos} onCambiar={(n) => setArmado({ ...armado, rotos: n })} />
              </div>
              {cargo && (
                <p role="status" className={unir('mt-3 rounded-xl px-3 py-2.5 text-sm font-semibold', cuenta.quedan < 0 ? 'bg-marca-suave text-marca-hondo' : 'bg-crema-claro text-tinta')}>
                  {cuenta.quedan < 0
                    ? `Faltan ${huevos(-cuenta.quedan)}: abrí otro maple o armá menos.`
                    : `Usás ${numero(cuenta.van)} de ${huevos(cuenta.hay)}. ${cuenta.quedan ? `${cuenta.quedan === 1 ? 'Queda' : 'Quedan'} ${cuantos(cuenta.quedan, 'suelto')}.` : 'No queda ninguno suelto.'}`}
                </p>
              )}
              <Boton anchoCompleto className="mt-3" disabled={!sePuedeAnotar(sueltos, armado)} cargando={guardando === 'maple'} onClick={() => anotar('maple')}>Anotar lo que armé</Boton>
              {avisoDe('maple')}
            </TarjetaCuerpo>
          </Tarjeta>
          </div>

          <div className="space-y-4">
          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo={`Hoy en ${lugar}`} />
            <dl className="grid grid-cols-3 gap-x-3 gap-y-4 px-4 py-4 sm:px-5">
              {([['Cajones', datos.hoy.cajones], ['Maples abiertos', datos.hoy.maples], ['Docenas', datos.hoy.docenas], ['Medias docenas', datos.hoy.medias], ['Rotos', datos.hoy.rotos], ['Sueltos ahora', sueltos]] as const).map(([rotulo, n]) => (
                <div key={rotulo} className="min-w-0">
                  <dt className="text-xs text-tinta/60">{rotulo}</dt>
                  <dd className="importe text-xl font-semibold text-tinta">{numero(n, 1)}</dd>
                </div>
              ))}
            </dl>
          </Tarjeta>

          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="Lo último" />
            {mensaje?.donde === 'lista' && <div className="px-4 pb-3 sm:px-5">{avisoDe('lista')}</div>}
            {ultimos.length === 0 ? (
              <Vacio className="m-4" titulo="Todavía no se anotó nada" texto="Lo que anotes queda acá, con tu nombre y la hora." />
            ) : (
              <ul className="divide-y divide-black/[0.06]">
                {(todos ? ultimos : ultimos.slice(0, A_LA_VISTA)).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                      <p className={unir('break-words text-sm text-tinta', a.deshecho && 'text-tinta/60 line-through')}>{queHizo(a)}</p>
                      <p className="mt-0.5 text-xs text-tinta/60">
                        {nombrePropio(a.quien) || 'Sin nombre'}, {fechaISO(a.cuando) === hoyISO() ? `hoy a las ${hora(a.cuando)}` : fechaHora(a.cuando)}{a.deshecho ? '. Se deshizo' : ''}
                      </p>
                    </div>
                    {a.puedeDeshacer && <Boton tamano="chico" variante="fantasma" className="shrink-0" onClick={() => deshacer(a)} aria-label={`Deshacer: ${queHizo(a)}`}>Deshacer</Boton>}
                  </li>
                ))}
              </ul>
            )}
            {ultimos.length > A_LA_VISTA && (
              <div className="border-t border-black/[0.06] px-4 py-3 sm:px-5">
                <Boton tamano="chico" variante="secundario" onClick={() => setTodos(!todos)} aria-expanded={todos}>{todos ? `Ver solo ${A_LA_VISTA}` : `Ver los últimos ${ultimos.length}`}</Boton>
              </div>
            )}
          </Tarjeta>
          </div>
          </div>
        </>
      )}
      {dialogo}
    </div>
  );
}
