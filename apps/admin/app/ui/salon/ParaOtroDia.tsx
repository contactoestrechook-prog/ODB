'use client';

// PARA OTRO DÍA (Leandro, 21/12/2026: que la alarma de fiambrería espere hasta el día de la
// entrega, «Sí, armalo»). El pedido con algo de fiambrería que se entrega más adelante no suena
// cuando entra: está acá, a la vista, y suena en la ventana de siempre desde que abre el local ese
// día. Si conviene adelantarlo, «Lo preparo ahora» lo toma igual que la ventana.
// La cuenta la hace la API (apps/api/src/salon/fiambreria-espera.ts).

import { useCallback, useEffect, useState } from 'react';
import { Aviso, Boton, Tarjeta, TextoClaro } from '../kit';
import { FichaDelPedido, type Ficha } from '../FichaDelPedido';
import { cantidadLegible } from '../../lib/pedidos';
import { api } from './comun';

type DeOtroDia = {
  id: string; codigo: string; ficha: Ficha; notas: string | null;
  items: { productoId: string | null; cantidad: number; nombre: string; porPeso: boolean }[]; otros: number;
  /** «el martes 22/12 a las 08:00» */
  suena: string | null;
};

const CADA_MS = 30_000;
const cuanto = (it: DeOtroDia['items'][number]) => (!it.porPeso ? `${cantidadLegible(it.cantidad)} ×` : it.cantidad < 1 ? `${Math.round(it.cantidad * 1000)} g` : `${cantidadLegible(it.cantidad)} kg`);

export function ParaOtroDia({ alTomar }: { alTomar?: () => void } = {}) {
  const [lista, setLista] = useState<DeOtroDia[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; ok: boolean } | null>(null);
  const [tomando, setTomando] = useState<string | null>(null);

  const traer = useCallback(async () => {
    try {
      const d = await api<DeOtroDia[]>('GET', { recurso: 'otro-dia' });
      setLista(Array.isArray(d) ? d : []);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'No pude traer los pedidos para otro día'); }
  }, []);
  useEffect(() => {
    void traer();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void traer(); }, CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') void traer(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [traer]);

  async function preparo(p: DeOtroDia) {
    setTomando(p.id);
    try {
      const d = await api<{ tomado: boolean; nombre?: string | null }>('POST', { accion: 'fiambreria-preparo', pedidoId: p.id });
      setMensaje(d.tomado
        ? { texto: alTomar ? `El pedido ${p.codigo} quedó a tu nombre: está en «Más adelante».` : `Lo de fiambrería del pedido ${p.codigo} queda a tu nombre.`, ok: true }
        : { texto: `Lo de fiambrería del pedido ${p.codigo} ya lo tomó ${d.nombre ?? 'otra persona'}.`, ok: false });
      alTomar?.();
      await traer();
    } catch (e) {
      setMensaje({ texto: e instanceof Error ? e.message : 'No se pudo. Probá de nuevo.', ok: false });
    } finally { setTomando(null); }
  }

  if (!lista.length && !error && !mensaje) return null;
  return (
    <section aria-labelledby="para-otro-dia" className="space-y-3">
      <div>
        <h2 id="para-otro-dia" className="text-base font-bold text-tinta">Para otro día{lista.length > 0 && <span className="importe font-normal text-tinta/60"> · {lista.length}</span>}</h2>
        <p className="mt-0.5 text-sm text-tinta/70">No suenan ahora: la alarma empieza cuando abre el local el día de la entrega.</p>
      </div>
      {mensaje && <Aviso tono={mensaje.ok ? 'ok' : 'atencion'}>{mensaje.texto}</Aviso>}
      {error && <Aviso tono="error">{error}</Aviso>}
      <ul className="grid items-start gap-3 lg:grid-cols-2">
        {lista.map((p) => (
          <li key={p.id}>
            <Tarjeta className="space-y-3">
              <p className="importe text-lg font-bold text-tinta">{p.codigo}</p>
              <ul className="space-y-1 text-base text-tinta">
                {p.items.map((it, i) => (
                  <li key={it.productoId ?? i} className="font-semibold"><span className="importe">{cuanto(it)}</span> {it.nombre}</li>
                ))}
              </ul>
              {p.otros > 0 && <p className="text-sm text-tinta/70">{p.otros === 1 ? 'El pedido trae 1 producto más' : `El pedido trae ${p.otros} productos más`}: lo arma la caja.</p>}
              <FichaDelPedido ficha={p.ficha} />
              <TextoClaro texto={p.notas} className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta" />
              {p.suena && <p className="text-sm text-tinta/70">Suena {p.suena}.</p>}
              <Boton variante="secundario" className="w-full" cargando={tomando === p.id} onClick={() => preparo(p)}>Lo preparo ahora</Boton>
            </Tarjeta>
          </li>
        ))}
      </ul>
    </section>
  );
}
