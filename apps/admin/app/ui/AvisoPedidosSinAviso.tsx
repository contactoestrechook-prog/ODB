'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAlarmaHastaQueSeAtienda } from '../lib/usar-alarma';
import { cuantos } from '../lib/texto-claro';
import { TextoClaro } from './kit';

// REGLA (Leandro, 3/10/2026): toda confirmación de pedido sale al teléfono de
// administración. Si el aviso de un pedido no salió en 3 minutos, o salió y
// WhatsApp no confirma que llegó en 15, esta franja roja aparece arriba de
// TODAS las pantallas. Se saca con "Ya avisé al local" (queda quién y cuándo).
// También avisa si el WhatsApp de la casa está desconectado o si no se pudo
// verificar: nunca queda vacía en silencio.
//
// 21/11/2026 — REGLA CON CANDADO (ver lib/alarma-pedido.ts): mientras haya un pedido cuyo
// aviso no salió o no llegó, la alarma suena al máximo y sin parar hasta «Ya avisé al local».
//
// 3/12/2026 (Leandro: «los carteles emergentes no se pueden minimizar. corregir»): la franja
// se achica a un renglón («Ver» la abre). Achicada sigue sonando: no se atiende nada achicándola.
// Si aparece algo que no estaba cuando se achicó, se abre sola.
type Problema = { avisoId: string; pedidoId: string | null; tipo: string; codigo: string; problema: 'no_salio' | 'no_llego'; minutos: number; motivo: string | null };
type Respuesta = { problemas?: Problema[]; whatsapp?: string | null; error?: string };

const NOMBRE: Record<string, string> = { pedido_nuevo: 'del pedido', pedido_cancelado: 'de la baja del pedido', pedido_pagado: 'del pago del pedido', pedido_sin_cargar: 'del pedido sin cargar del' };

export function AvisoPedidosSinAviso() {
  const [estado, setEstado] = useState<Respuesta>({});
  const [fallas, setFallas] = useState(0);
  // lo que había a la vista cuando se achicó (null: abierta)
  const [achicadaCon, setAchicadaCon] = useState<string[] | null>(null);
  // cuánto ocupa la franja: la pila de avisos del celular se ubica debajo y no tapa el menú (3/12/2026)
  const franja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const raiz = document.documentElement;
    const el = franja.current;
    if (!el) { raiz.style.setProperty('--alto-franja-avisos', '0px'); return; }
    const poner = () => raiz.style.setProperty('--alto-franja-avisos', `${el.offsetHeight}px`);
    poner();
    const ro = new ResizeObserver(poner);
    ro.observe(el);
    return () => { ro.disconnect(); raiz.style.setProperty('--alto-franja-avisos', '0px'); };
  });

  const mirar = useCallback(async () => {
    try {
      const r = await fetch('/api/avisos-pedidos', { cache: 'no-store' });
      const j: Respuesta = r.ok ? await r.json() : { error: 'el panel no contesta' };
      setEstado(j);
      setFallas((n) => (j.error ? n + 1 : 0));
    } catch {
      setFallas((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    mirar();
    const t = setInterval(mirar, 30_000);
    return () => clearInterval(t);
  }, [mirar]);

  async function yaAvise(id: string) {
    setEstado((e) => ({ ...e, problemas: (e.problemas ?? []).filter((p) => p.avisoId !== id) }));
    await fetch('/api/avisos-pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
    mirar();
  }

  const problemas = estado.problemas ?? [];
  const whatsappCaido = !!estado.whatsapp && estado.whatsapp !== 'WORKING';
  const sinVerificar = fallas >= 2;
  useAlarmaHastaQueSeAtienda(problemas.length > 0);
  if (!problemas.length && !whatsappCaido && !sinVerificar) return null;
  const claves = [...problemas.map((p) => p.avisoId), ...(whatsappCaido ? ['whatsapp'] : []), ...(sinVerificar ? ['sin-verificar'] : [])];
  const achicada = achicadaCon !== null && claves.every((c) => achicadaCon.includes(c));
  if (achicada) {
    const resumen = problemas.length
      ? `${cuantos(problemas.length, 'aviso')} de pedidos sin llegar a administración`
      : whatsappCaido ? 'El WhatsApp de la casa está desconectado' : 'No se pudo verificar si los avisos de pedidos salieron';
    return (
      <div ref={franja} role="alert" className="sticky top-0 z-[60] w-full bg-marca text-white shadow-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <button type="button" onClick={() => setAchicadaCon(null)}
          className="mx-auto flex min-h-11 w-full max-w-5xl items-center gap-2 px-4 py-1.5 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white">
          <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-white/70 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2.5 rounded-full bg-white" />
          </span>
          <span className="min-w-0 flex-1 truncate">{resumen}</span>
          <span className="shrink-0 underline underline-offset-2">Ver</span>
        </button>
      </div>
    );
  }
  return (
    <div ref={franja} role="alert" className="sticky top-0 z-[60] w-full bg-marca px-4 py-3 text-white shadow-md" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
      <div className="mx-auto flex max-w-5xl min-w-0 flex-col gap-2">
        {whatsappCaido && (
          <p className="min-w-0 break-words text-sm leading-snug">
            <span className="font-bold">El WhatsApp de la casa está desconectado ({estado.whatsapp}).</span> Los avisos de pedidos a administración no pueden salir hasta reconectarlo.
          </p>
        )}
        {sinVerificar && (
          <p className="min-w-0 break-words text-sm leading-snug">
            <span className="font-bold">No se pudo verificar si los avisos de pedidos salieron</span> ({estado.error ?? 'sin conexión'}). Revisá Pedidos.
          </p>
        )}
        {problemas.slice(0, 3).map((p) => (
          <div key={p.avisoId} className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
            <p className="min-w-0 flex-1 basis-56 break-words text-sm leading-snug">
              <span className="font-bold">
                El aviso {NOMBRE[p.tipo] ?? 'del pedido'} {p.codigo} {p.problema === 'no_salio' ? 'NO SALIÓ a administración' : 'no le llegó a administración'}
              </span>{' '}
              (hace {p.minutos} min). Avisen al local por otro medio.
              <TextoClaro texto={p.motivo} className="text-white/80" />
            </p>
            <button onClick={() => yaAvise(p.avisoId)} className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-marca hover:bg-white/90">
              Ya avisé al local
            </button>
          </div>
        ))}
        {problemas.length > 3 && <p className="text-sm text-white/90">Y {cuantos(problemas.length - 3, 'aviso')} más.</p>}
        <div className="flex flex-wrap gap-2">
          <Link href="/pedidos" className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold hover:bg-white/25">Ver pedidos</Link>
          <button type="button" onClick={() => setAchicadaCon(claves)} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold hover:bg-white/25">Achicar</button>
        </div>
      </div>
    </div>
  );
}
