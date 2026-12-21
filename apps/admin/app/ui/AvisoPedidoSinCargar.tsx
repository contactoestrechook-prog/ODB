'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { esDeMiSucursal } from '../lib/aviso-caja';
import { esRutaDeAcceso, llevaFlotantes } from '../lib/rutas';
import { haceCuanto } from '../lib/pedidos';
import { pesos } from '../lib/formato';
import { useAlarmaHastaQueSeAtienda } from '../lib/usar-alarma';
import { Boton, clasesBoton, FOCO, TextoClaro, unir } from './kit';

// «CONFIRMÓ Y NO ENTRÓ» SUENA EN LA CAJA (Leandro, 28/11/2026: «pasa muchas veces que se
// genera un bug que no manda el pedido al sistema, queda inconcluso» → «Sí, seguí»).
// Fabiana (lote 112) escribió «Ya aquí he confirmado el pedido» y Lorena «Si confirmado
// pásame alias»: ninguno entró y nadie se enteró. Ahora, si el cliente dijo que sí (o habló
// de pagar) a un resumen con precio y a los 5 minutos no hay pedido, esta ventana suena en
// la caja de la sucursal de los pedidos, en cualquier pantalla, con la alarma de los pedidos
// (regla con candado, ver lib/alarma-pedido.ts), hasta que alguien lo carga o dice que no
// hace falta. Si el pedido entra solo o lo cargan a mano, se va sola.
// 30/11/2026 (Ailin: pagó $52.700 por dos vinos y el pedido nunca se cargó): también suena
// cuando alguien PAGÓ una compra y no hay pedido, aunque el bot no haya armado el resumen.
// Ahí no se puede cargar de un toque: «Pasar a pedido» abre su charla para revisarlo y crearlo.

type Mensaje = { de: 'cliente' | 'persona' | 'bot'; texto: string };
type PedidoSinCargar = {
  id: string; nombre: string; lineaTexto: string | null; dicho: string; creadoEn: string;
  total: number | null; entrega: string; renglones: string[]; notas: string | null; motivo: string; charla: Mensaje[];
  // 21/12/2026: si lo atendía una persona (teléfono o panel), quién y qué fue lo último que escribió
  atendia?: string | null;
  linea: string; telefono: string; puedeCargar: boolean;
  pago: { monto: number | null; de: string | null; comprobanteUrl: string | null; diferencia: { tono: 'bien' | 'ojo'; texto: string } | null; falta: string[] } | null;
};
type Estado = { id: string; fase: 'cargando' | 'cerrando' | 'listo' | 'error'; texto?: string; ojo?: boolean };

const CADA_MS = 8_000;
const CLAVE_AVISADOS = 'odb_sin_cargar_avisados';
const QUIEN: Record<Mensaje['de'], string> = { cliente: 'Cliente', bot: 'Bot', persona: 'Casa' };

const leer = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(CLAVE_AVISADOS) ?? '{}') ?? {}; } catch { return {}; }
};
const guardar = (v: Record<string, number>) => {
  try { sessionStorage.setItem(CLAVE_AVISADOS, JSON.stringify(v)); } catch { /* modo privado */ }
};

export function AvisoPedidoSinCargar({ sucursalId }: { sucursalId?: string | null }) {
  const ruta = usePathname();
  const [lista, setLista] = useState<PedidoSinCargar[]>([]);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [verCharla, setVerCharla] = useState(false);
  const apagado = useRef(false);
  const estadoRef = useRef<Estado | null>(null);
  useEffect(() => { estadoRef.current = estado; }, [estado]);

  const mirar = useCallback(async () => {
    if (apagado.current) return;
    try {
      // v=2: esta pantalla ya suelta la ventana trabada (ver el puente, app/api/pedidos-sin-cargar)
      const r = await fetch('/api/pedidos-sin-cargar?v=2', { cache: 'no-store' });
      if (r.status === 403) { apagado.current = true; setLista([]); return; }
      if (!r.ok) return;
      const d = await r.json();
      if (!Array.isArray(d?.pedidos)) return;
      const mios: PedidoSinCargar[] = esDeMiSucursal({ sucursal_id: d.sucursalId ?? null }, sucursalId) ? d.pedidos : [];
      const avisados = leer();
      const nuevos = mios.filter((p) => !avisados[p.id]);
      if (nuevos.length) {
        for (const p of nuevos) avisados[p.id] = Date.now();
        guardar(avisados);
        try { navigator.vibrate?.([300, 120, 300, 120, 300]); } catch { /* sin vibración */ }
        if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
          const p = nuevos[0];
          try {
            new Notification(`${p.pago ? 'Pagó y no está cargado' : 'Pedido sin cargar'}: ${p.nombre}`, { body: p.pago ? `Pagó${p.pago.monto ? ` ${pesos(p.pago.monto)}` : ''} y no hay ningún pedido cargado.` : `Dijo «${p.dicho.slice(0, 120)}» y el pedido no entró.`, tag: `sin-cargar-${p.id}`, icon: '/icon-192.png' });
          } catch { /* algunos navegadores no la dejan crear desde la página */ }
        }
      }
      // el que se está cargando no se va de la pantalla hasta mostrar cómo terminó. Uno que quedó
      // con ERROR y el servidor ya no trae se resolvió por otro lado: se va y deja de sonar
      // (21/12/2026: Juan Pablo tocó «Cargar el pedido», faltaba la dirección; a los 4 minutos el
      // pedido entró solo, pero la ventana quedó con el error y la alarma no paró: «silencia ya ese ruido»)
      const e = estadoRef.current;
      const seResolvio = e?.fase === 'error' && !mios.some((m) => m.id === e.id);
      setLista((antes) => {
        const enCurso = antes.filter((p) => e?.id === p.id && !seResolvio && !mios.some((m) => m.id === p.id));
        return [...enCurso, ...mios];
      });
      if (seResolvio) setEstado(null);
    } catch { /* sin red: la próxima vuelta */ }
  }, [sucursalId]);

  useEffect(() => {
    // la primera lectura, apenas se monta (en la vuelta siguiente: no dentro del efecto)
    const primera = setTimeout(mirar, 0);
    const t = setInterval(mirar, CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') mirar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearTimeout(primera); clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [mirar]);

  const visible = llevaFlotantes(ruta);
  const p = lista[0];
  const pendientes = lista.filter((x) => !(estado?.id === x.id && estado.fase === 'listo'));

  // la alarma: al máximo y sin parar mientras haya uno sin resolver
  useAlarmaHastaQueSeAtienda(pendientes.length > 0 && !esRutaDeAcceso(ruta));

  if (!visible || !p) return null;

  async function enviar(accion: 'cargar' | 'cerrar', x: PedidoSinCargar) {
    if (estado && (estado.fase === 'cargando' || estado.fase === 'cerrando')) return;
    setEstado({ id: x.id, fase: accion === 'cargar' ? 'cargando' : 'cerrando' });
    try {
      const r = await fetch('/api/pedidos-sin-cargar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, id: x.id }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setEstado({ id: x.id, fase: 'error', texto: d?.message ?? 'No se pudo. Probá de nuevo.' }); return; }
      const otra = /otra persona/i.test(String(d?.texto ?? ''));
      // no se pudo cargar (cambió un precio, falta la dirección): queda abierto, con lo que hay que hacer
      if (!d?.ok && !otra) { setEstado({ id: x.id, fase: 'error', texto: d?.texto ?? 'No se pudo. Probá de nuevo.' }); return; }
      const ojo = /no le salió la confirmación/i.test(String(d?.texto ?? ''));
      setEstado({ id: x.id, fase: 'listo', texto: d?.texto, ojo });
      setVerCharla(false);
      setTimeout(() => {
        setLista((l) => l.filter((y) => y.id !== x.id));
        setEstado((e) => (e?.id === x.id ? null : e));
      }, ojo ? 9_000 : 5_000);
    } catch {
      setEstado({ id: x.id, fase: 'error', texto: 'Sin conexión. Probá de nuevo.' });
    }
  }

  const delEstado = estado?.id === p.id ? estado : null;
  const ocupado = delEstado?.fase === 'cargando' || delEstado?.fase === 'cerrando';
  const resto = lista.length - 1;

  return (
    <div aria-live="polite" className="flex flex-col gap-2">
      <section aria-label={`Pedido sin cargar de ${p.nombre}`}
        className="animate-entra-aviso overflow-hidden rounded-2xl bg-white shadow-flotante ring-1 ring-black/[0.06] motion-reduce:animate-none">
        {/* la franja roja: se lee de lejos, como «Llegó un pedido» */}
        <div className="flex items-center justify-between gap-2 bg-marca px-4 py-2 text-white">
          <p className="flex min-w-0 items-center gap-2 text-xs font-bold uppercase tracking-[0.12em]">
            <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-white/70 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2.5 rounded-full bg-white" />
            </span>
            <span className="truncate">{p.pago ? 'Pagó y no está cargado' : 'Pedido sin cargar'}</span>
          </p>
          <span className="importe shrink-0 text-xs font-bold">{haceCuanto(p.creadoEn)}</span>
        </div>

        <div className="space-y-2 px-4 py-3">
          <p className="min-w-0 break-words text-sm text-tinta">
            <b className="font-semibold">{p.nombre}</b>
            {p.lineaTexto && <span className="text-tinta/60"> · {p.lineaTexto.replace(/^WhatsApp: /, '')}</span>}
          </p>
          {p.pago ? (
            <>
              <p className="break-words text-sm text-tinta">
                Pagó{p.pago.monto != null && <> <b className="importe font-semibold">{pesos(p.pago.monto)}</b></>} por transferencia y <b className="font-semibold">no hay ningún pedido cargado</b>.
              </p>
              {p.pago.de && p.pago.de !== p.nombre && <p className="break-words text-sm text-tinta/70">Transfirió {p.pago.de}</p>}
              {p.pago.diferencia && (
                <p className={unir('break-words text-sm font-semibold', p.pago.diferencia.tono === 'ojo' ? 'text-marca-hondo' : 'text-ok')}>{p.pago.diferencia.texto}</p>
              )}
            </>
          ) : (
            <p className="break-words text-sm text-tinta">Dijo <b className="font-semibold">«{p.dicho}»</b> y el pedido no entró.</p>
          )}
          {/* Data Next, 21/12/2026: lo atendía Jaqui desde el teléfono y la alarma se cerró como «no hacía falta» */}
          {p.atendia && (
            <p className="break-words rounded-xl bg-marca-suave px-3 py-2 text-sm font-semibold text-marca-hondo">{p.atendia}</p>
          )}
          {p.renglones.length > 0 && (
            <div className="rounded-xl bg-crema-hondo px-3 py-2 text-sm text-tinta">
              <ul className="space-y-0.5">
                {p.renglones.map((r, i) => <li key={i} className="break-words">{r}</li>)}
              </ul>
              <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 border-t border-black/10 pt-1.5 font-semibold">
                <span className="min-w-0 break-words">{p.entrega}</span>
                {p.total != null && <span className="importe">{pesos(p.total)}</span>}
              </p>
              <TextoClaro texto={p.notas} className="mt-1 text-xs text-tinta/70" />
            </div>
          )}
          {!!p.pago?.falta.length && <p className="break-words text-sm text-tinta">Falta saber <b className="font-semibold">{p.pago.falta.join(' y ')}</b>.</p>}
          <TextoClaro texto={p.motivo} className="text-xs text-tinta/70" />
          {p.charla.length > 0 && (
            <button type="button" onClick={() => setVerCharla((v) => !v)} aria-expanded={verCharla}
              className={unir('rounded-sm py-1 text-xs font-semibold text-tinta/70 underline-offset-2 hover:text-tinta hover:underline', FOCO)}>
              {verCharla ? 'Esconder la charla' : 'Ver la charla'}
            </button>
          )}
          {verCharla && (
            <ol className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-black/[0.06] px-3 py-2 text-xs">
              {p.charla.map((m, i) => (
                <li key={i} className="break-words text-tinta/80"><b className="font-semibold text-tinta">{QUIEN[m.de]}:</b> {m.texto}</li>
              ))}
            </ol>
          )}
        </div>

        {delEstado?.fase === 'listo' ? (
          <p role="status" className={unir('flex items-start gap-2 border-t border-black/[0.06] px-4 py-3 text-sm font-semibold',
            delEstado.ojo ? 'bg-marca-suave text-marca-hondo' : 'bg-ok text-white')}>
            <span aria-hidden="true">●</span><span className="min-w-0 break-words">{delEstado.texto ?? 'Listo.'}</span>
          </p>
        ) : (
          <>
            <div className="space-y-2 border-t border-black/[0.06] px-4 py-3">
              <p className="text-xs font-semibold text-tinta/70">
                {p.puedeCargar
                  ? '«Cargar el pedido» lo carga con este resumen y al cliente le llega la confirmación, como si lo hubiera cargado el bot.'
                  : '«Pasar a pedido» abre su charla: revisás lo que pidió, completás lo que falta y lo creás.'}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                {p.pago?.comprobanteUrl && (
                  <a href={p.pago.comprobanteUrl} target="_blank" rel="noreferrer" className={clasesBoton({ variante: 'secundario', tamano: 'chico' })}>Ver comprobante</a>
                )}
                {p.puedeCargar ? (
                  <Boton tamano="chico" disabled={ocupado} onClick={() => enviar('cargar', p)}>
                    {delEstado?.fase === 'cargando' ? '◔ Cargando…' : 'Cargar el pedido'}
                  </Boton>
                ) : (
                  <a href={`/pedidos?charla=${encodeURIComponent(`${p.linea}~${p.telefono}`)}`} className={clasesBoton({ tamano: 'chico' })}>Pasar a pedido</a>
                )}
              </div>
              {delEstado?.fase === 'error' && (
                <p role="alert" className="flex gap-1.5 text-sm text-marca-hondo"><span aria-hidden="true">■</span>{delEstado.texto}</p>
              )}
            </div>
            <div className="flex items-center justify-end bg-crema-claro px-4 py-1.5 text-xs font-semibold">
              <button type="button" onClick={() => enviar('cerrar', p)} disabled={ocupado}
                className={unir('rounded-sm py-1.5 text-tinta/70 underline-offset-2 hover:text-tinta hover:underline disabled:opacity-50', FOCO)}>
                {delEstado?.fase === 'cerrando' ? '◔ Cerrando…' : 'No hace falta: cerrarlo sin cargar'}
              </button>
            </div>
          </>
        )}
        {resto > 0 && (
          <p className="bg-tinta px-4 py-2 text-center text-xs font-semibold text-white">
            {resto === 1 ? 'Y hay otro pedido sin cargar' : `Y hay ${resto} pedidos más sin cargar`}
          </p>
        )}
      </section>
    </div>
  );
}
