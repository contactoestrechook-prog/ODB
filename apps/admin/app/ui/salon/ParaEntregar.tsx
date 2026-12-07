'use client';

// FIAMBRERÍA ENTREGA, NUNCA COBRA (Leandro, 5/12/2026: «Esta pantalla que la vea fiambrería y que
// sean ellas las que toquen entregado, no el dueño del negocio… Nunca cobran ellas, pero sí la
// picada la tienen ellas y entregan»).
// Los retiros que armó fiambrería y el cliente todavía no se llevó. «Entregado» anota que se lo
// dieron; si falta cobrar, a la caja le aparece «Ya se lo llevó · falta cobrar». La cuenta la arma
// la API (apps/api/src/salon/fiambreria-entrega.ts).

import { useCallback, useEffect, useState } from 'react';
import { Aviso, Boton, Cargando, Confirmar, Tarjeta, Vacio, unir } from '../kit';
import { FichaDelPedido, type Ficha } from '../FichaDelPedido';
import { cantidadLegible, haceCuanto } from '../../lib/pedidos';
import { nombrePropio } from './comun';
import { Entregadas } from './Entregadas';

export type ParaEntregar = {
  id: string;
  codigo: string;
  estado: string;
  ficha: Ficha;
  cobro: { pagado: boolean; cierra: boolean; texto: string };
  suyos: { cantidad: number; nombre: string }[];
  otros: { cantidad: number; nombre: string }[];
  listoEn: string | null;
};

const CADA_MS = 15_000;

/** Lo que hay para entregar, para la cuenta de la pestaña aunque esté en otra. */
export function useParaEntregar(activo: boolean): [ParaEntregar[] | null, string | null, () => Promise<void>] {
  const [lista, setLista] = useState<ParaEntregar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const traer = useCallback(async () => {
    try {
      const r = await fetch('/api/salon?recurso=para-entregar', { cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.message ?? 'No pude traer lo que hay para entregar');
      setLista(Array.isArray(d) ? d : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pude traer lo que hay para entregar');
    }
  }, []);
  useEffect(() => {
    if (!activo) return;
    void traer();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void traer(); }, CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') void traer(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [activo, traer]);
  return [lista, error, traer];
}

export function ParaEntregarFiambreria({ lista, error, recargar }: { lista: ParaEntregar[] | null; error: string | null; recargar: () => Promise<void> }) {
  const [elegido, setElegido] = useState<ParaEntregar | null>(null);
  const [hecho, setHecho] = useState<{ codigo: string; quien: string; faltaCobrar: boolean } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  async function entregar(p: ParaEntregar) {
    setFallo(null);
    try {
      const r = await fetch('/api/salon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'fiambreria-entregue', pedidoId: p.id }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.message ?? 'No se pudo anotar la entrega');
      setHecho({ codigo: p.codigo, quien: p.ficha.quien, faltaCobrar: !!d?.faltaCobrar });
      setElegido(null);
      await recargar();
    } catch (e) {
      setElegido(null);
      setFallo(e instanceof Error ? e.message : 'No se pudo anotar la entrega');
    }
  }

  if (lista === null && !error) return <Cargando texto="Buscando lo que hay para entregar…" />;
  return (
    <div className="space-y-3">
      {hecho && (
        <Aviso tono="ok" titulo={`${hecho.codigo}: entregado a ${hecho.quien}`}>
          {hecho.faltaCobrar ? 'Decile que pase por la caja a pagar: la caja ya ve que se lo llevó y le falta cobrar.' : 'Quedó cerrado: no había nada para cobrar.'}
        </Aviso>
      )}
      {(fallo || error) && <Aviso tono="error">{fallo ?? error}</Aviso>}
      {lista && lista.length === 0 ? (
        <Vacio titulo="No hay nada para entregar" texto="Cuando termines de armar una picada para retirar, aparece acá hasta que se la des al cliente. Las que ya diste están abajo, en Entregadas." />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {(lista ?? []).map((p) => (
            <li key={p.id}>
              <Tarjeta className={unir('space-y-3 border-l-4', p.cobro.pagado ? 'border-l-ok' : 'border-l-marca')}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="importe text-lg font-bold text-tinta">{p.codigo}</p>
                  {p.listoEn && <span className="shrink-0 text-xs text-tinta/60">lista {haceCuanto(p.listoEn)}</span>}
                </div>
                <ul className="space-y-1 text-base text-tinta">
                  {p.suyos.map((it, i) => (
                    <li key={i} className="font-semibold"><span className="importe">{cantidadLegible(it.cantidad)}</span> × {it.nombre}</li>
                  ))}
                </ul>
                {p.otros.length > 0 && (
                  <p className="text-sm text-tinta/70">Además lleva {p.otros.map((it) => `${cantidadLegible(it.cantidad)} × ${it.nombre}`).join(', ')}: eso lo da la caja.</p>
                )}
                {/* quién retira y cuándo; el pago dice que ellas no cobran */}
                <FichaDelPedido ficha={{ ...p.ficha, pago: p.cobro.texto, pagado: p.cobro.pagado }} />
                <Boton variante="ok" className="w-full" onClick={() => setElegido(p)}>Entregado</Boton>
              </Tarjeta>
            </li>
          ))}
        </ul>
      )}
      {/* las que ya se llevaron: hoy, ayer u otro día (5/12/2026) */}
      <Entregadas recargarCuando={hecho} />
      <Confirmar
        abierto={!!elegido}
        titulo={elegido ? `¿Le diste ${elegido.codigo} a ${nombrePropio(elegido.ficha.quien) || elegido.ficha.quien}?` : ''}
        textoConfirmar="Sí, se lo di"
        textoCancelar="Volver"
        variante="ok"
        onConfirmar={() => (elegido ? entregar(elegido) : undefined)}
        onCancelar={() => setElegido(null)}
      >
        {elegido && (elegido.cobro.pagado ? 'Ya está pagado: no se cobra nada.' : 'Vos no cobrás: decile que pase por la caja a pagar.')}
      </Confirmar>
    </div>
  );
}
