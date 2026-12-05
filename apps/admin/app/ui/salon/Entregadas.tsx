'use client';

// LAS ENTREGADAS (Leandro, 5/12/2026: «Y que figuren las entregadas también del día. Solo las del
// día… O que puedan filtrar por día y que busquen las que entregaron los días pasados también…
// Con los datos del cliente, todo»).
// Debajo de «Para entregar»: lo que fiambrería armó y el cliente se llevó ese día (arranca en hoy),
// con quién se lo dio, el cliente, quién retiró y cómo se cobró. Hoy · Ayer · otro día, y un
// buscador por nombre, teléfono o código. La lista la arma la API (salon/fiambreria-entrega.ts).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Aviso, Cargando, Chips, Entrada, FOCO, ROTULO, Tarjeta, TextoClaro, unir } from '../kit';
import { cantidadLegible } from '../../lib/pedidos';
import { fecha, hora, pesos } from '../../lib/formato';
import type { Ficha } from '../FichaDelPedido';

export type Entregada = {
  id: string;
  codigo: string;
  retiradoEn: string;
  entregoNombre: string | null;
  cliente: { nombre: string | null; telefono: string | null };
  ficha: Ficha;
  cobro: { cobrado: boolean; texto: string };
  total: number;
  suyos: { cantidad: number; nombre: string }[];
  otros: { cantidad: number; nombre: string }[];
};

const ZONA = 'America/Argentina/Buenos_Aires';
const diaBA = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(t));
const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const soloDigitos = (t: string) => t.replace(/\D/g, '');

/** ¿La entregada coincide con lo que buscan? Nombre del cliente, quién retiró, teléfono o código. */
export function coincide(e: Entregada, buscado: string): boolean {
  const q = sinTildes(buscado.trim());
  if (!q) return true;
  const textos = [e.codigo, e.cliente.nombre, e.ficha.quien, ...e.suyos.map((s) => s.nombre)].filter(Boolean).map((t) => sinTildes(String(t)));
  if (textos.some((t) => t.includes(q))) return true;
  const d = soloDigitos(q);
  return d.length >= 3 && [e.cliente.telefono, e.ficha.telefono, e.ficha.quien].some((t) => soloDigitos(String(t ?? '')).includes(d));
}

export function Entregadas({ recargarCuando }: { recargarCuando?: unknown }) {
  const hoy = diaBA(Date.now());
  const ayer = diaBA(Date.now() - 86_400_000);
  const [dia, setDia] = useState(hoy);
  const [buscado, setBuscado] = useState('');
  const [lista, setLista] = useState<Entregada[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const traer = useCallback(async (d: string) => {
    try {
      const r = await fetch(`/api/salon?recurso=entregadas&dia=${encodeURIComponent(d)}`, { cache: 'no-store' });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(datos?.message ?? 'No pude traer las entregadas');
      setLista(Array.isArray(datos?.entregadas) ? datos.entregadas : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pude traer las entregadas');
    }
  }, []);

  // al cambiar de día, y cada vez que entregan una (recargarCuando cambia); hoy, también cada 30 s
  useEffect(() => {
    setLista(null);
    void traer(dia);
  }, [dia, traer]);
  useEffect(() => {
    if (recargarCuando != null && dia === hoy) void traer(dia);
  }, [recargarCuando]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (dia !== hoy) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void traer(dia); }, 30_000);
    return () => clearInterval(t);
  }, [dia, hoy, traer]);

  const vistas = useMemo(() => (lista ?? []).filter((e) => coincide(e, buscado)), [lista, buscado]);
  const elegido: 'hoy' | 'ayer' | 'otro' = dia === hoy ? 'hoy' : dia === ayer ? 'ayer' : 'otro';
  const nombreDelDia = dia === hoy ? 'hoy' : dia === ayer ? 'ayer' : `el ${fecha(`${dia}T12:00:00-03:00`, 'dia')}`;

  return (
    <section aria-label="Entregadas" className="space-y-3 border-t border-black/[0.08] pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-base font-semibold text-tinta">
          Entregadas {nombreDelDia}{lista ? <span className="font-normal text-tinta/60"> · {lista.length}</span> : null}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Chips<'hoy' | 'ayer' | 'otro'>
            etiquetaAccesible="Qué día"
            valor={elegido}
            onCambiar={(v) => { if (v === 'hoy') setDia(hoy); else if (v === 'ayer') setDia(ayer); }}
            opciones={[{ valor: 'hoy', etiqueta: 'Hoy' }, { valor: 'ayer', etiqueta: 'Ayer' }, ...(elegido === 'otro' ? [{ valor: 'otro' as const, etiqueta: fecha(`${dia}T12:00:00-03:00`, 'corta') }] : [])]}
          />
          <label className="flex items-center gap-2 text-sm text-tinta/70">
            <span className="sr-only sm:not-sr-only">Otro día</span>
            <input
              type="date"
              value={dia}
              max={hoy}
              onChange={(e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setDia(e.target.value); }}
              aria-label="Elegí el día"
              className={unir('min-h-11 rounded-lg border border-black/15 bg-white px-2 text-sm text-tinta', FOCO)}
            />
          </label>
        </div>
      </div>
      <Entrada
        type="search"
        value={buscado}
        onChange={(e) => setBuscado(e.target.value)}
        placeholder="Buscar por nombre, teléfono o código"
        aria-label="Buscar entre las entregadas"
      />
      {error && <Aviso tono="error">{error}</Aviso>}
      {lista === null && !error ? (
        <Cargando texto="Buscando las entregadas…" />
      ) : vistas.length === 0 ? (
        <p className="rounded-xl border border-dashed border-black/15 px-4 py-6 text-center text-sm text-tinta/60">
          {buscado.trim() ? `Ninguna entregada ${nombreDelDia} coincide con «${buscado.trim()}».` : dia === hoy ? 'Todavía no entregaron nada hoy.' : `Ese día no se entregó nada armado por fiambrería.`}
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {vistas.map((e) => <FilaEntregada key={e.id} e={e} />)}
        </ul>
      )}
    </section>
  );
}

function FilaEntregada({ e }: { e: Entregada }) {
  const tel = soloDigitos(String(e.cliente.telefono ?? ''));
  // el que escribió sin nombre figura con su teléfono: no se repite
  const telAparte = !!tel && !soloDigitos(String(e.cliente.nombre ?? '')).includes(tel.slice(-8));
  const otroRetira = e.ficha.quien && e.ficha.quien !== e.cliente.nombre;
  return (
    <li>
      <Tarjeta className={unir('space-y-2 border-l-4', e.cobro.cobrado ? 'border-l-ok' : 'border-l-marca')}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="importe font-bold text-tinta">{e.codigo}</p>
          <p className="text-xs text-tinta/60">
            Se lo llevó a las <span className="importe">{hora(e.retiradoEn)}</span>{e.entregoNombre ? ` · se lo dio ${e.entregoNombre}` : ''}
          </p>
        </div>
        <ul className="text-sm font-semibold text-tinta">
          {e.suyos.map((it, i) => <li key={i}><span className="importe">{cantidadLegible(it.cantidad)}</span> × {it.nombre}</li>)}
        </ul>
        {e.otros.length > 0 && <p className="text-xs text-tinta/60">Además: {e.otros.map((it) => `${cantidadLegible(it.cantidad)} × ${it.nombre}`).join(', ')}</p>}
        <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className={unir(ROTULO, 'pt-0.5')}>Cliente</dt>
          <dd className="min-w-0 break-words text-tinta">
            {e.cliente.nombre ?? 'Sin nombre'}
            {e.cliente.telefono && telAparte && (
              <>
                <span className="text-tinta/60"> · </span>
                <a href={`tel:${tel.length === 10 ? `+549${tel}` : `+${tel}`}`} className={unir('importe underline underline-offset-2', FOCO)}>{e.cliente.telefono}</a>
              </>
            )}
          </dd>
          {otroRetira && (
            <>
              <dt className={unir(ROTULO, 'pt-0.5')}>Retiró</dt>
              <dd className="min-w-0 break-words text-tinta">{e.ficha.quien}{e.ficha.telefono && e.ficha.telefono !== e.cliente.telefono ? ` · ${e.ficha.telefono}` : ''}</dd>
            </>
          )}
          <dt className={unir(ROTULO, 'pt-0.5')}>Pago</dt>
          <dd className={unir('min-w-0 break-words font-semibold', e.cobro.cobrado ? 'text-ok' : 'text-marca-hondo')}>
            {e.cobro.texto}{e.total ? <span className="font-normal text-tinta/60"> · total {pesos(e.total)}</span> : null}
          </dd>
          {e.ficha.notas && (
            <>
              <dt className={unir(ROTULO, 'pt-0.5')}>Nota</dt>
              <dd className="min-w-0"><TextoClaro texto={e.ficha.notas} className="break-words text-tinta/80" /></dd>
            </>
          )}
        </dl>
      </Tarjeta>
    </li>
  );
}
