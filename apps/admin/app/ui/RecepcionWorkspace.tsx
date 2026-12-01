'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Aviso, Boton, Campo, Entrada, Etiqueta, FOCO, FOCO_ADENTRO, IconoCerrar, IconoOk, Selector, Tarjeta, TarjetaCabecera, TarjetaCuerpo, unir } from './kit';
import { fecha, numero } from '../lib/formato';
import { cuantos } from '../lib/texto-claro';

// Orden del proveedor que espera mercadería (GET /compras/recepcion/ordenes)
type OrdenAbierta = {
  id: string;
  numero: number;
  estado: string;
  creadoEn: string;
  enviadaEn: string | null;
  sucursalId: string;
  sucursal: string | null;
  items: { sku: string | null; nombre: string; pedido: number; recibido: number; falta: number }[];
};
const ESTADO_ORDEN: Record<string, string> = { enviada: 'enviada', aprobada: 'aprobada', recibida_parcial: 'llegó en parte' };

// Recepción con pistola: llega el camión, el depósito escanea lo que baja y el
// remito digital nace con lo REALMENTE ingresado. Mueve stock al confirmar y
// queda en la bandeja de Administración esperando la factura para el cruce.
//
// 1/12/2026 (Leandro: «no quiero más cosas así en todo el sistema»): era la única pantalla que
// seguía con el diseño viejo. Solo cambió cómo se ve: el escáner, las órdenes y el ingreso son
// los mismos. Las listas de productos, que iban pegadas con « · », van una por renglón.
export function RecepcionWorkspace({ proveedores, sucursales }: { proveedores: any[]; sucursales: any[] }) {
  const [proveedorId, setProveedorId] = useState('');
  const [sucursalId, setSucursalId] = useState(sucursales.length === 1 ? sucursales[0].id : '');
  const [numeroRemito, setNumeroRemito] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [aviso, setAviso] = useState('');
  const [ultimo, setUltimo] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [sug, setSug] = useState<any[]>([]);
  // código escaneado que el sistema todavía no conoce: se vincula acá mismo
  const [huerfano, setHuerfano] = useState<string | null>(null);
  const [buscaH, setBuscaH] = useState('');
  const [sugH, setSugH] = useState<any[]>([]);
  const [vinculando, setVinculando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [listo, setListo] = useState<any>(null);
  // Recibir contra una orden: antes la pistola SIEMPRE creaba otra orden
  // "directa" y la que se le había mandado al proveedor quedaba 'enviada' para
  // siempre (el Analista la seguía contando en camino). '' = sin orden.
  const [ordenes, setOrdenes] = useState<OrdenAbierta[]>([]);
  const [ocId, setOcId] = useState('');
  const [recarga, setRecarga] = useState(0);
  const bufferRef = useRef('');
  const timerRef = useRef<any>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const agregarSku = useCallback((sku: string, nombre: string) => {
    setItems((xs) => {
      const i = xs.findIndex((x) => x.sku === sku);
      if (i >= 0) return xs.map((x, j) => (j === i ? { ...x, cantidad: Number(x.cantidad) + 1 } : x));
      return [{ sku, nombre, cantidad: 1 }, ...xs];
    });
    setUltimo(nombre);
    setAviso('');
  }, []);

  const procesarCodigo = useCallback(async (codigo: string) => {
    if (!codigo || codigo.length < 4) return;
    try {
      const r = await fetch(`/api/compras?recurso=codigo&codigo=${encodeURIComponent(codigo)}`);
      const d = await r.json();
      if (d?.encontrado) { setHuerfano(null); agregarSku(d.sku, d.nombre); }
      else {
        // no lo conocemos todavía: se pregunta de quién es y queda aprendido
        setUltimo(null);
        setAviso('');
        setHuerfano(codigo);
        setBuscaH('');
        setSugH([]);
      }
    } catch {
      setAviso('No pude consultar el código, probá de nuevo.');
    }
  }, [agregarSku]);

  // Captura global del lector (wedge): teclas rápidas terminadas en Enter,
  // sin necesidad de tener ningún campo enfocado. Igual que en la caja.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      const objetivo = e.target as HTMLElement;
      const enCampo = objetivo && (objetivo.tagName === 'INPUT' || objetivo.tagName === 'TEXTAREA' || objetivo.tagName === 'SELECT' || objetivo.isContentEditable);
      if (enCampo) return;
      if (e.key === 'Enter') {
        const codigo = bufferRef.current.trim();
        bufferRef.current = '';
        if (codigo) procesarCodigo(codigo);
        return;
      }
      if (e.key.length === 1) {
        bufferRef.current += e.key;
        clearTimeout(timerRef.current);
        // los lectores tipean en ráfaga: si pasa mucho tiempo, era tipeo humano
        timerRef.current = setTimeout(() => { bufferRef.current = ''; }, 250);
      }
    };
    window.addEventListener('keydown', alTeclear);
    return () => { window.removeEventListener('keydown', alTeclear); clearTimeout(timerRef.current); };
  }, [procesarCodigo]);

  // buscador del código huérfano
  useEffect(() => {
    if (buscaH.trim().length < 2) return setSugH([]);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(buscaH)}`);
      if (r.ok) setSugH((await r.json()).items ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [buscaH]);

  // Vincula el código al producto elegido y lo suma al remito de una.
  const vincular = useCallback(async (sku: string, nombre: string) => {
    if (!huerfano || vinculando) return;
    setVinculando(true);
    try {
      const r = await fetch('/api/compras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'vincularCodigo', codigo: huerfano, sku }),
      });
      const d = await r.json();
      if (!r.ok) { setAviso(d?.message ?? 'No pude vincular el código.'); return; }
      setHuerfano(null);
      setBuscaH('');
      setSugH([]);
      agregarSku(sku, nombre);
      setAviso(`Código aprendido: de ahora en más ${nombre} escanea solo.`);
    } catch {
      setAviso('No pude vincular el código, probá de nuevo.');
    } finally {
      setVinculando(false);
    }
  }, [huerfano, vinculando, agregarSku]);

  // búsqueda manual (producto sin código o código roto)
  useEffect(() => {
    if (busca.trim().length < 2) return setSug([]);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(busca)}`);
      if (r.ok) setSug((await r.json()).items ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [busca]);

  // órdenes de este proveedor que esperan mercadería
  useEffect(() => {
    setOcId('');
    setOrdenes([]);
    if (!proveedorId) return;
    let vigente = true;
    (async () => {
      try {
        const r = await fetch(`/api/compras?recurso=recepcion-ordenes&proveedorId=${encodeURIComponent(proveedorId)}`);
        if (!r.ok) return;
        const d = await r.json();
        if (vigente && Array.isArray(d)) setOrdenes(d);
      } catch {
        // sin la lista se recibe sin orden, como siempre
      }
    })();
    return () => { vigente = false; };
  }, [proveedorId, recarga]);

  const orden = ordenes.find((o) => o.id === ocId) ?? null;
  // la mercadería entra en la sucursal de la orden
  const elegirOrden = (id: string) => {
    setOcId(id);
    const o = ordenes.find((x) => x.id === id);
    if (o?.sucursalId) setSucursalId(o.sucursalId);
  };
  // contra la orden: cada renglón tiene que estar en ella y entrar en lo que falta
  const faltaPorSku = new Map((orden?.items ?? []).filter((i) => i.sku).map((i) => [i.sku as string, i.falta]));
  const problemaDe = (i: any): string | null => {
    if (!orden || !(Number(i.cantidad) > 0)) return null;
    const falta = faltaPorSku.get(i.sku);
    if (falta == null) return 'No está en la orden';
    if (Number(i.cantidad) > falta) return `De más: faltaban ${numero(falta)}`;
    return null;
  };
  const fueraDeOrden = orden ? items.filter((i) => problemaDe(i)) : [];
  const sinLlegar = orden
    ? orden.items.filter((oi) => oi.falta > 0 && !items.some((i) => i.sku === oi.sku && Number(i.cantidad) > 0))
    : [];

  const totalUnidades = items.reduce((s, i) => s + Number(i.cantidad || 0), 0);

  const confirmar = async () => {
    if (!proveedorId || !sucursalId || !items.length) return;
    if (orden && fueraDeOrden.length) return;
    setConfirmando(true);
    setAviso('');
    try {
      const r = await fetch('/api/compras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'recepcion',
          proveedorId,
          sucursalId,
          numeroRemito: numeroRemito || undefined,
          ocId: orden?.id,
          items: items.filter((i) => Number(i.cantidad) > 0).map((i) => ({ sku: i.sku, cantidad: Number(i.cantidad) })),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message ?? 'No se pudo registrar la recepción');
      setListo({ remitoId: d.remitoId, unidades: totalUnidades, renglones: items.length, numeroOc: d.numeroOc ?? null, estadoOc: d.estadoOc ?? null });
    } catch (e: any) {
      setAviso(e.message);
    } finally {
      setConfirmando(false);
    }
  };

  // los productos que encontró el buscador (el mismo para las dos búsquedas)
  const sugerencias = (lista: any[], elegir: (p: any) => void, frenado = false) => lista.length > 0 && (
    <ul className="absolute inset-x-0 z-barra mt-1 max-h-64 overflow-y-auto rounded-xl bg-white shadow-flotante ring-1 ring-black/10">
      {lista.map((p: any) => (
        <li key={p.sku} className="border-b border-black/[0.06] last:border-0">
          <button type="button" disabled={frenado} onClick={() => elegir(p)} className={unir('flex min-h-11 w-full flex-col justify-center px-3.5 py-2 text-left hover:bg-crema-claro disabled:opacity-50', FOCO_ADENTRO)}>
            <span className="break-words text-sm font-medium text-tinta">{p.nombre}</span>
            <span className="text-xs text-tinta/60">{p.sku}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  const cambiarCantidad = (idx: number, cantidad: number | '') => setItems((xs) => xs.map((x, j) => (j === idx ? { ...x, cantidad } : x)));

  if (listo) {
    return (
      <Tarjeta className="text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-full bg-ok-suave text-ok"><IconoOk className="size-7" /></div>
        <h2 className="mt-3 text-xl font-bold text-tinta">Mercadería ingresada</h2>
        <div className="mt-2 space-y-1 text-sm text-tinta/70">
          <p>{cuantos(listo.renglones, 'producto')}, {cuantos(listo.unidades, 'unidad', 'unidades')}.</p>
          <p>El stock ya está actualizado{numeroRemito ? ` (remito ${numeroRemito})` : ''}.</p>
        </div>
        {listo.numeroOc != null && (
          <p className="mt-3 text-sm font-semibold text-tinta">
            {listo.estadoOc === 'recibida'
              ? `La orden #${listo.numeroOc} quedó recibida completa.`
              : `La orden #${listo.numeroOc} quedó recibida en parte: lo que falta sigue esperando.`}
          </p>
        )}
        <p className="mt-4 rounded-xl bg-crema-claro px-4 py-3 text-sm text-tinta/70">
          El remito espera la factura del proveedor en <b className="font-semibold text-tinta">Facturas de compra → Conciliación</b>.
        </p>
        <Boton className="mt-4" onClick={() => { setListo(null); setItems([]); setNumeroRemito(''); setUltimo(null); setRecarga((n) => n + 1); }}>
          Recibir otro camión
        </Boton>
      </Tarjeta>
    );
  }

  return (
    <div className="space-y-4">
      <Tarjeta>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Campo etiqueta="Proveedor">
            <Selector value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
              <option value="">¿De quién llegó?</option>
              {proveedores.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Sucursal" ayuda={orden ? 'Entra en la sucursal de la orden.' : undefined}>
            <Selector value={sucursalId} onChange={(e) => setSucursalId(e.target.value)} disabled={!!orden}>
              <option value="">Elegí la sucursal</option>
              {sucursales.map((s: any) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="N.º del remito de papel" ayuda="Opcional.">
            <Entrada value={numeroRemito} onChange={(e) => setNumeroRemito(e.target.value)} />
          </Campo>
        </div>
      </Tarjeta>

      {/* el proveedor tiene órdenes esperando: se ofrece recibir contra una */}
      {ordenes.length > 0 && (
        <Aviso
          tono={orden ? 'ok' : 'info'}
          titulo={
            ordenes.length === 1
              ? `Este proveedor tiene la orden #${ordenes[0].numero} esperando mercadería`
              : `Este proveedor tiene ${ordenes.length} órdenes esperando mercadería`
          }
        >
          <p>¿Lo que llegó es de una orden? Recibilo contra ella: la orden se cierra y deja de figurar «en camino».</p>
          <Selector
            className="mt-2"
            aria-label="Contra qué orden se recibe"
            value={ocId}
            onChange={(e) => elegirOrden(e.target.value)}
            opciones={[
              { valor: '', etiqueta: 'Sin orden (entrada directa)' },
              ...ordenes.map((o) => ({
                valor: o.id,
                etiqueta: `Orden #${o.numero}, ${ESTADO_ORDEN[o.estado] ?? 'en curso'} el ${fecha(o.enviadaEn ?? o.creadoEn, 'corta')} (${cuantos(o.items.filter((i) => i.falta > 0).length, 'producto')}${o.sucursal ? `, ${o.sucursal}` : ''})`,
              })),
            ]}
          />
          {orden && (
            <div className="mt-3">
              <p>Entra en {orden.sucursal ?? 'la sucursal de la orden'}. Falta que llegue:</p>
              <ul className="mt-1 space-y-0.5">
                {orden.items.filter((i) => i.falta > 0).map((i, k) => (
                  <li key={i.sku ?? k} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">{i.nombre}</span>
                    <b className="importe shrink-0 font-semibold">{numero(i.falta)}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Aviso>
      )}

      {/* estado del escáner */}
      <div role="status" className={unir('rounded-2xl p-6 text-center shadow-tarjeta', ultimo ? 'bg-ok text-white' : 'border border-black/[0.06] bg-white text-tinta')}>
        {ultimo ? (
          <>
            <p className="text-sm">Último escaneado</p>
            <p className="mt-1 break-words text-xl font-semibold">{ultimo}</p>
          </>
        ) : (
          <>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="mx-auto size-9 text-tinta/60" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M3 8V5h3M18 5h3v3M21 16v3h-3M6 19H3v-3M7 9v6M10 9v6M13 9v6M17 9v6" />
            </svg>
            <p className="mt-2 text-base font-semibold">Escaneá los productos a medida que bajan</p>
            <p className="mt-0.5 text-sm text-tinta/70">No hace falta tocar nada: la pistola los carga sola.</p>
          </>
        )}
      </div>

      {/* código que el sistema no conoce: en vez de mandar al depósito a otra
          pantalla, se pregunta de quién es y queda aprendido para siempre */}
      {huerfano && (
        <Tarjeta className="border-marca">
          <p className="text-base font-semibold text-tinta">Este código no lo conocemos todavía</p>
          <p className="mt-0.5 break-all font-mono text-lg tracking-wider text-marca">{huerfano}</p>
          <div className="relative mt-3">
            <Campo etiqueta="¿Qué producto tenés en la mano?" ayuda="Queda vinculado para siempre.">
              <Entrada autoFocus value={buscaH} onChange={(e) => setBuscaH(e.target.value)} placeholder="Nombre del producto" />
            </Campo>
            {sugerencias(sugH, (p) => vincular(p.sku, p.nombre), vinculando)}
          </div>
          {/* el producto puede no existir todavía: antes no había salida y había
              que abandonar el remito a la mitad */}
          <p className="mt-3 border-t border-black/[0.06] pt-3 text-sm text-tinta/70">
            ¿No está en el sistema?{' '}
            <a
              href={`/productos/nuevo?codigo=${encodeURIComponent(huerfano)}&volver=/recepcion`}
              className={unir('font-semibold text-marca underline underline-offset-2', FOCO)}
            >
              Dalo de alta con este código
            </a>{' '}
            y volvés acá a seguir escaneando.
          </p>
          <Boton variante="secundario" tamano="chico" className="mt-3" onClick={() => setHuerfano(null)}>Ahora no, sigo escaneando</Boton>
        </Tarjeta>
      )}

      {aviso && <Aviso tono="atencion">{aviso}</Aviso>}

      {/* búsqueda manual */}
      <div className="relative">
        <Campo etiqueta="¿Sin código o roto?">
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscalo por el nombre" />
        </Campo>
        {sugerencias(sug, (p) => { agregarSku(p.sku, p.nombre); setBusca(''); setSug([]); })}
      </div>

      {/* lo ingresado */}
      <Tarjeta relleno={false}>
        <TarjetaCabecera titulo="Lo que entró" sub={items.length ? `${cuantos(items.length, 'producto')}, ${cuantos(totalUnidades, 'unidad', 'unidades')}` : undefined} />
        {items.length === 0 ? (
          <TarjetaCuerpo><p className="py-6 text-center text-sm text-tinta/60">Todavía no escaneaste nada.</p></TarjetaCuerpo>
        ) : items.map((i, idx) => (
          <div key={i.sku} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-black/[0.06] px-4 py-3 last:border-0 sm:flex-nowrap sm:px-5">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              <p className="min-w-0 break-words text-sm font-medium text-tinta">{i.nombre}</p>
              <p className="text-xs text-tinta/60">{i.sku}</p>
              {/* contra una orden: si el renglón está en ella y cuánto faltaba */}
              {orden && (() => {
                const problema = problemaDe(i);
                const falta = faltaPorSku.get(i.sku);
                return problema
                  ? <Etiqueta tono="error" className="mt-1">{problema}</Etiqueta>
                  : falta != null
                    ? <Etiqueta tono="ok" className="mt-1">De la orden: faltaban {numero(falta)}</Etiqueta>
                    : null;
              })()}
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label={`Sacar uno de ${i.nombre}`} onClick={() => cambiarCantidad(idx, Math.max(Number(i.cantidad) - 1, 0))} className={unir('grid size-11 place-items-center rounded-full border border-black/15 bg-white text-lg leading-none text-tinta hover:bg-crema-claro', FOCO)}>−</button>
              <Entrada
                type="number"
                inputMode="numeric"
                aria-label={`Cantidad de ${i.nombre}`}
                value={i.cantidad}
                onChange={(e) => cambiarCantidad(idx, e.target.value === '' ? '' : Math.max(Number(e.target.value), 0))}
                className="!w-20 text-center font-semibold"
              />
              <button type="button" aria-label={`Sumar uno de ${i.nombre}`} onClick={() => cambiarCantidad(idx, Number(i.cantidad) + 1)} className={unir('grid size-11 place-items-center rounded-full border border-black/15 bg-white text-lg leading-none text-tinta hover:bg-crema-claro', FOCO)}>+</button>
            </div>
            <button type="button" aria-label={`Quitar ${i.nombre}`} onClick={() => setItems((xs) => xs.filter((_, j) => j !== idx))} className={unir('ml-auto grid size-11 place-items-center rounded-full text-tinta/60 hover:bg-marca-suave hover:text-marca-hondo sm:ml-0', FOCO)}><IconoCerrar className="size-5" /></button>
          </div>
        ))}
      </Tarjeta>

      {/* contra una orden no entra nada que no coincida: se nombra y se resuelve antes */}
      {orden && fueraDeOrden.length > 0 && (
        <Aviso
          tono="error"
          titulo={`${fueraDeOrden.length === 1 ? 'Un producto no coincide' : `${fueraDeOrden.length} productos no coinciden`} con la orden #${orden.numero}`}
        >
          <ul className="space-y-0.5">
            {fueraDeOrden.map((i) => <li key={i.sku} className="break-words">{i.nombre}: {(problemaDe(i) ?? '').toLowerCase()}</li>)}
          </ul>
          <p className="mt-2">Sacalos de la lista y recibilos después sin orden, o elegí «Sin orden» para recibir todo junto.</p>
        </Aviso>
      )}
      {orden && fueraDeOrden.length === 0 && items.length > 0 && sinLlegar.length > 0 && (
        <Aviso tono="atencion" titulo={`De la orden #${orden.numero} todavía no llegaron`}>
          <ul className="space-y-0.5">
            {sinLlegar.map((i, k) => <li key={i.sku ?? k} className="break-words">{i.nombre}</li>)}
          </ul>
          <p className="mt-2">La orden queda «llegó en parte» hasta que entren.</p>
        </Aviso>
      )}

      <Boton
        className="w-full"
        onClick={confirmar}
        disabled={confirmando || !proveedorId || !sucursalId || !items.length || items.some((i) => i.cantidad === '' || Number(i.cantidad) < 0) || (!!orden && fueraDeOrden.length > 0)}
      >
        {confirmando
          ? 'Ingresando…'
          : orden
            ? `Recibir contra la orden #${orden.numero} (${cuantos(totalUnidades, 'unidad', 'unidades')})`
            : `Confirmar ingreso (${cuantos(totalUnidades, 'unidad', 'unidades')})`}
      </Boton>
      <p className="text-center text-sm text-tinta/60">Al confirmar se suma el stock. El remito pasa a Administración para cruzarlo con la factura.</p>
    </div>
  );
}
