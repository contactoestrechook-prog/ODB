'use client';

// LOS ARMADOS (Leandro, 9/12/2026: «¿Dónde están ahí los pedidos que ya están armados para verlos,
// las últimas 24, 48 horas, el historial de pedidos y todo eso?»).
// Pestaña de Salón para fiambrería: todo lo que armó en las últimas 24 h, 48 h o 7 días, retiros y
// envíos, lo haya entregado ella, la caja o el repartidor, y lo que le asignaron y sigue sin armar.
// Cada tarjeta dice en qué quedó, quién lo armó, quién lo entregó y cómo se cobró. La lista la arma
// la API (salon/fiambreria-entrega.ts, armado()).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Aviso, Cargando, Chips, Entrada, FOCO, ROTULO, Tarjeta, TextoClaro, unir } from '../kit';
import { cantidadLegible } from '../../lib/pedidos';
import { fechaHora, pesos } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import type { Ficha } from '../FichaDelPedido';

export type Armado = {
  id: string;
  codigo: string;
  envio: boolean;
  situacion: { texto: string; tono: 'listo' | 'espera' | 'pendiente' | 'cancelado' };
  creadoEn: string | null;
  armadoEn: string | null;
  entregadoEn: string | null;
  armoNombre: string | null;
  entregoNombre: string | null;
  cliente: { nombre: string | null; telefono: string | null };
  ficha: Ficha;
  cobro: { cobrado: boolean; texto: string };
  total: number;
  suyos: { cantidad: number; nombre: string }[];
  otros: { cantidad: number; nombre: string }[];
};

type Horas = '24' | '48' | '168';
const VENTANAS: { valor: Horas; etiqueta: string; texto: string }[] = [
  { valor: '24', etiqueta: '24 horas', texto: 'en las últimas 24 horas' },
  { valor: '48', etiqueta: '48 horas', texto: 'en las últimas 48 horas' },
  { valor: '168', etiqueta: '7 días', texto: 'en los últimos 7 días' },
];
const BORDE: Record<Armado['situacion']['tono'], string> = {
  listo: 'border-l-ok',
  espera: 'border-l-atencion',
  pendiente: 'border-l-marca',
  cancelado: 'border-l-black/20',
};
const COLOR: Record<Armado['situacion']['tono'], string> = {
  listo: 'text-ok',
  espera: 'text-atencion',
  pendiente: 'text-marca-hondo',
  cancelado: 'text-tinta/60',
};

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const soloDigitos = (t: string) => t.replace(/\D/g, '');

/** ¿El armado coincide con lo que buscan? Código, cliente, quién retira, quién lo armó, producto o teléfono. */
export function coincideArmado(a: Armado, buscado: string): boolean {
  const q = sinTildes(buscado.trim());
  if (!q) return true;
  const textos = [a.codigo, a.cliente.nombre, a.ficha.quien, a.armoNombre, ...a.suyos.map((s) => s.nombre)].filter(Boolean).map((t) => sinTildes(String(t)));
  if (textos.some((t) => t.includes(q))) return true;
  const d = soloDigitos(q);
  return d.length >= 3 && [a.cliente.telefono, a.ficha.telefono].some((t) => soloDigitos(String(t ?? '')).includes(d));
}

export function Armados() {
  const [horas, setHoras] = useState<Horas>('24');
  const [buscado, setBuscado] = useState('');
  const [lista, setLista] = useState<Armado[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const traer = useCallback(async (h: Horas) => {
    try {
      const r = await fetch(`/api/salon?recurso=armados&horas=${h}`, { cache: 'no-store' });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(datos?.message ?? 'No pude traer los pedidos armados');
      setLista(Array.isArray(datos?.armados) ? datos.armados : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pude traer los pedidos armados');
    }
  }, []);

  const elegir = (h: Horas) => { if (h === horas) return; setLista(null); setHoras(h); };

  useEffect(() => {
    void traer(horas);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void traer(horas); }, 60_000);
    return () => clearInterval(t);
  }, [horas, traer]);

  const vistas = useMemo(() => (lista ?? []).filter((a) => coincideArmado(a, buscado)), [lista, buscado]);
  const sinArmar = (lista ?? []).filter((a) => a.situacion.tono === 'pendiente').length;
  const ventana = VENTANAS.find((v) => v.valor === horas)!;

  return (
    <section aria-label="Pedidos armados" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-tinta">
            Lo que armó fiambrería {ventana.texto}
            {lista ? <span className="font-normal text-tinta/60"> · {cuantos(lista.length, 'pedido')}</span> : null}
          </h2>
          <p className="text-sm text-tinta/60">Retiros y envíos, lo haya entregado quien lo haya entregado.</p>
        </div>
        <Chips<Horas> etiquetaAccesible="De cuándo" valor={horas} onCambiar={elegir} opciones={VENTANAS.map(({ valor, etiqueta }) => ({ valor, etiqueta }))} />
      </div>
      <Entrada
        type="search"
        value={buscado}
        onChange={(e) => setBuscado(e.target.value)}
        placeholder="Buscar por nombre, teléfono, código o producto"
        aria-label="Buscar entre los armados"
      />
      {error && <Aviso tono="error">{error}</Aviso>}
      {sinArmar > 0 && (
        <Aviso tono="atencion" titulo={`${cuantos(sinArmar, 'pedido asignado', 'pedidos asignados')} sin terminar de armar`}>
          Están arriba de todo y salen siempre, sean del día que sean. Si ya se entregaron o el cliente no los quiere, avisale al encargado para cerrarlos.
        </Aviso>
      )}
      {lista === null && !error ? (
        <Cargando texto="Buscando los pedidos armados…" />
      ) : vistas.length === 0 ? (
        <p className="rounded-xl border border-dashed border-black/15 px-4 py-6 text-center text-sm text-tinta/60">
          {buscado.trim() ? `Ningún pedido coincide con «${buscado.trim()}».` : `Fiambrería no armó pedidos ${ventana.texto}.`}
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {vistas.map((a) => <FilaArmado key={a.id} a={a} />)}
        </ul>
      )}
    </section>
  );
}

function FilaArmado({ a }: { a: Armado }) {
  const tel = soloDigitos(String(a.cliente.telefono ?? ''));
  const telAparte = !!tel && !soloDigitos(String(a.cliente.nombre ?? '')).includes(tel.slice(-8));
  const otroRetira = !a.envio && a.ficha.quien && a.ficha.quien !== a.cliente.nombre;
  return (
    <li>
      <Tarjeta className={unir('space-y-2 border-l-4', BORDE[a.situacion.tono])}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="importe font-bold text-tinta">{a.codigo}</p>
          <p className="text-xs font-semibold text-tinta/70">{a.envio ? 'Envío a domicilio' : 'Para retirar'}</p>
        </div>
        <p className={unir('text-sm font-semibold', COLOR[a.situacion.tono])}>{a.situacion.texto}</p>
        <ul className="text-sm font-semibold text-tinta">
          {a.suyos.map((it, i) => <li key={i}><span className="importe">{cantidadLegible(it.cantidad)}</span> × {it.nombre}</li>)}
        </ul>
        {a.otros.length > 0 && <p className="text-xs text-tinta/60">Además: {a.otros.map((it) => `${cantidadLegible(it.cantidad)} × ${it.nombre}`).join(', ')}</p>}
        <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className={unir(ROTULO, 'pt-0.5')}>Cliente</dt>
          <dd className="min-w-0 break-words text-tinta">
            {a.cliente.nombre ?? 'Sin nombre'}
            {a.cliente.telefono && telAparte && (
              <>
                <span className="text-tinta/60"> · </span>
                <a href={`tel:${tel.length === 10 ? `+549${tel}` : `+${tel}`}`} className={unir('importe underline underline-offset-2', FOCO)}>{a.cliente.telefono}</a>
              </>
            )}
          </dd>
          {otroRetira && (
            <>
              <dt className={unir(ROTULO, 'pt-0.5')}>Retira</dt>
              <dd className="min-w-0 break-words text-tinta">{a.ficha.quien}</dd>
            </>
          )}
          <dt className={unir(ROTULO, 'pt-0.5')}>Entró</dt>
          <dd className="importe text-tinta">{fechaHora(a.creadoEn)}</dd>
          <dt className={unir(ROTULO, 'pt-0.5')}>Lo armó</dt>
          <dd className="min-w-0 break-words text-tinta">
            {a.armoNombre ?? 'Fiambrería'}
            {a.armadoEn ? <span className="text-tinta/60"> · <span className="importe">{fechaHora(a.armadoEn)}</span></span> : null}
          </dd>
          {a.entregadoEn && (
            <>
              <dt className={unir(ROTULO, 'pt-0.5')}>Entregado</dt>
              <dd className="min-w-0 break-words text-tinta">
                <span className="importe">{fechaHora(a.entregadoEn)}</span>
                {a.entregoNombre ? <span className="text-tinta/60"> · lo dio {a.entregoNombre}</span> : null}
              </dd>
            </>
          )}
          <dt className={unir(ROTULO, 'pt-0.5')}>Pago</dt>
          <dd className={unir('min-w-0 break-words font-semibold', a.cobro.cobrado ? 'text-ok' : 'text-marca-hondo')}>
            {a.cobro.texto}{a.total ? <span className="font-normal text-tinta/60"> · total {pesos(a.total)}</span> : null}
          </dd>
          {a.ficha.notas && (
            <>
              <dt className={unir(ROTULO, 'pt-0.5')}>Nota</dt>
              <dd className="min-w-0"><TextoClaro texto={a.ficha.notas} className="break-words text-tinta/80" /></dd>
            </>
          )}
        </dl>
      </Tarjeta>
    </li>
  );
}
