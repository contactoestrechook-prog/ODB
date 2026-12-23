'use client';

// SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026: «sumar mercaderia por remito que se llame»).
// Reemplaza a «Entrada directa (sin OC)». Llegó mercadería con su remito y sin factura: suma al
// stock en el momento (la excepción aprobada a la regla del 1/12), queda «por remito, sin factura»
// y se dice cómo se pagó. Stock y pago van juntos: o entra todo o no entra nada
// (db/migracion-sumar-por-remito.sql). Si después llega la factura, se cruza con este remito.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Aviso, Boton, Campo, Entrada, IconoCerrar, IconoOk, Modal, Selector, unir, FOCO, TextoClaro } from './kit';
import { ComoSePago, PAGO_VACIO, faltaDelPago, montoDelPago, pagoParaEnviar, type OpcionesDePago, type PagoElegido } from './ComoSePago';
import { prepararComprobante } from './comprimirImagen';
import { conCodigo } from '../lib/codigo-producto';
import { fecha, pesos } from '../lib/formato';
import { conPuntos, montoParaCampo, numeroEscrito } from '../lib/montos';
import { guardarSucursal } from '../lib/sucursal-habitual';
import { cuantos } from '../lib/texto-claro';
import { VenceMercaderia } from './VenceMercaderia';

type Renglon = { sku: string; nombre: string; plu?: string | null; codigo_legacy?: string | null; cantidad: string; costo: string; margen: string; vencimiento: string };
type Remarca = { margenPct: number | null; margenRubro: number | null; ultimoCosto: number | null };
type Recepcion = { id: string; numero: number; comprobante: string; sucursalId: string; creadoEn: string; quien: string | null; prueba: string | null; sinResolver: unknown[]; items: { sku: string | null; nombre: string; cantidad: number }[] };
type Resultado = { total: number; proveedor: string | null; recepcionesCerradas: number; pago: { forma: string; monto: number; texto: string } };

const SIN_PROVEEDOR = 'sin';
// el campo chico de cada renglón: 44 px en el celular, 36 en la compu
const CAMPO_FILA = 'block w-full min-h-11 rounded-xl border border-black/15 bg-crema-claro px-2.5 text-right text-tinta placeholder:text-tinta/40 focus:border-marca focus:bg-white focus:outline-none focus:ring-4 focus:ring-marca/15 sm:min-h-9 sm:text-sm';
const ROTULO_FILA = 'mb-1 block text-xs text-tinta/60 md:hidden';

const cantidadDe = (t: string) => numeroEscrito(t);
const costoDe = (t: string) => (t.trim() === '' ? null : numeroEscrito(t));
// el mismo redondeo de góndola del servidor (compras/precio.ts): a la centena
const redondear = (p: number) => (p <= 0 ? 0 : p < 100 ? Math.round(p) : Math.round(p / 100) * 100);

export function SumarPorRemito({ proveedores, sucursales, sucursalInicial, onCerrar, onListo }: {
  proveedores: any[];
  sucursales: any[];
  sucursalInicial?: string;
  onCerrar: () => void;
  /** Ya sumó: la pantalla de atrás se actualiza. */
  onListo: () => void;
}) {
  const [proveedor, setProveedor] = useState('');
  const [sucursalId, setSucursalId] = useState(sucursalInicial ?? '');
  const [numero, setNumero] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [busca, setBusca] = useState('');
  const [sug, setSug] = useState<any[]>([]);
  const [remarca, setRemarca] = useState<Record<string, Remarca>>({});
  const [recepciones, setRecepciones] = useState<Recepcion[]>([]);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [opciones, setOpciones] = useState<OpcionesDePago | null>(null);
  const [pago, setPago] = useState<PagoElegido>(PAGO_VACIO);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [repetido, setRepetido] = useState(false);
  const [listo, setListo] = useState<Resultado | null>(null);
  const turnoBusca = useRef(0);
  const refError = useRef<HTMLDivElement>(null);
  // el error queda abajo de todo: se lleva a la vista para que no pase de largo
  useEffect(() => { if (error) refError.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [error]);

  const sinProveedor = proveedor === SIN_PROVEEDOR;
  const proveedorId = proveedor && !sinProveedor ? proveedor : '';
  // «Proveedores varios» no se elige de la lista: es «Sin proveedor»
  const lista = useMemo(() => proveedores.filter((p: any) => p.rubro !== 'varios' && !/^proveedores varios/i.test(String(p.razon_social ?? ''))), [proveedores]);

  // las cajas que esta persona puede tocar y si lleva la caja del dueño
  useEffect(() => {
    fetch('/api/sumar-por-remito?recurso=opciones', { cache: 'no-store' })
      .then(async (r) => (r.ok ? r.json() : { cajas: [], cajaDueno: false }))
      .then((d) => setOpciones({ cajas: Array.isArray(d?.cajas) ? d.cajas : [], cajaDueno: !!d?.cajaDueno, produccionPropia: d?.produccionPropia }))
      .catch(() => setOpciones({ cajas: [], cajaDueno: false }));
  }, []);

  // buscar productos
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 2) return;
    const mio = ++turnoBusca.current;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(q)}`).catch(() => null);
      if (r?.ok && mio === turnoBusca.current) setSug((await r.json()).items ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [busca]);
  const sugerencias = busca.trim().length >= 2 ? sug : [];

  // la remarcación aprendida con este proveedor (y la del rubro), y el último costo
  const skus = renglones.map((r) => r.sku).join(',');
  useEffect(() => {
    if (!skus) return;
    const faltan = skus.split(',').filter((s) => !(s in remarca));
    if (!faltan.length) return;
    fetch(`/api/compras?recurso=remarcacion&proveedorId=${encodeURIComponent(proveedorId)}&skus=${encodeURIComponent(faltan.join(','))}`)
      .then(async (r) => (r.ok ? r.json() : {}))
      .then((d: Record<string, Remarca>) => {
        setRemarca((x) => ({ ...x, ...d }));
        // la aprendida se propone en el renglón (si no, manda la del rubro)
        setRenglones((rs) => rs.map((r) => (r.margen === '' && d[r.sku]?.margenPct != null ? { ...r, margen: String(d[r.sku]!.margenPct) } : r)));
      })
      .catch(() => {});
  }, [skus, proveedorId]); // eslint-disable-line react-hooks/exhaustive-deps

  // lo aprendido es por proveedor: al cambiarlo se vuelve a pedir
  const cambiarProveedor = (v: string) => {
    setProveedor(v);
    setRemarca({});
    setRenglones((rs) => rs.map((r) => ({ ...r, margen: '' })));
    setElegidas([]);
    setRepetido(false);
  };

  // lo que se recibió en la puerta de este proveedor y espera su comprobante
  useEffect(() => {
    if (!proveedorId) { setRecepciones([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/compras?recurso=remitos-esperando&proveedorId=${encodeURIComponent(proveedorId)}&numero=${encodeURIComponent(numero.trim())}`, { cache: 'no-store' })
        .then(async (r) => (r.ok ? r.json() : null))
        .then((d) => {
          const rs: Recepcion[] = Array.isArray(d?.recepciones) ? d.recepciones : [];
          setRecepciones(rs);
          // con el mismo número ya viene elegida
          setElegidas((e) => [...new Set([...e.filter((x) => rs.some((r) => r.id === x)), ...rs.filter((r) => r.prueba === 'numero').map((r) => r.id)])]);
        })
        .catch(() => setRecepciones([]));
    }, 400);
    return () => clearTimeout(t);
  }, [proveedorId, numero]);
  const deEstaSucursal = recepciones.filter((r) => r.sucursalId === sucursalId);
  const deOtra = recepciones.length - deEstaSucursal.length;

  const total = useMemo(
    () => Math.round(renglones.reduce((s, r) => s + (Number(cantidadDe(r.cantidad)) || 0) * (Number(costoDe(r.costo)) || 0), 0) * 100) / 100,
    [renglones],
  );

  const agregar = (p: any) => {
    setRenglones((rs) => (rs.some((r) => r.sku === p.sku) ? rs : [...rs, { sku: p.sku, nombre: p.nombre, plu: p.plu, codigo_legacy: p.codigo_legacy, cantidad: '1', costo: '', margen: '', vencimiento: '' }]));
    setBusca('');
    setSug([]);
  };
  const cambiarRenglon = (i: number, x: Partial<Renglon>) => setRenglones((rs) => rs.map((r, j) => (j === i ? { ...r, ...x } : r)));
  const pasarDeLaPuerta = (r: Recepcion) => {
    setRenglones((rs) => {
      const nuevos = r.items.filter((it) => it.sku && !rs.some((x) => x.sku === it.sku))
        .map((it) => ({ sku: it.sku!, nombre: it.nombre, cantidad: String(it.cantidad).replace('.', ','), costo: '', margen: '', vencimiento: '' }));
      return [...rs, ...nuevos];
    });
    setElegidas((e) => (e.includes(r.id) ? e : [...e, r.id]));
  };

  const elegirFoto = async (f: File | undefined) => {
    if (!f) return;
    setPreparandoFoto(true);
    try { setFoto(await prepararComprobante(f)); } catch { setFoto(f); }
    setPreparandoFoto(false);
  };

  // lo que se hace en ODB no se le compra a nadie: entra sin costo y sin decir cómo se pagó
  // (Leandro, 23/12/2026). La API y la base miran lo mismo.
  const proveedorPropio = !!proveedorId && !!opciones?.produccionPropia?.proveedores.includes(proveedorId);
  const esPropio = (sku: string) => proveedorPropio || !!opciones?.produccionPropia?.skus.includes(sku);
  const sinPago = proveedorPropio || (renglones.length > 0 && renglones.every((r) => esPropio(r.sku)));

  // lo que falta, cada cosa en su renglón
  const faltan: string[] = [
    ...(!proveedor ? ['Elegí el proveedor, o «Sin proveedor»'] : []),
    ...(!sucursalId ? ['Elegí la sucursal'] : []),
    ...(!renglones.length ? ['Agregá al menos un producto'] : []),
    ...renglones.flatMap((r) => [
      ...(!(Number(cantidadDe(r.cantidad)) > 0) ? [`${r.nombre}: falta la cantidad`] : []),
      ...(costoDe(r.costo) == null && !(esPropio(r.sku) && r.costo.trim() === '') ? [`${r.nombre}: falta el costo`] : []),
    ]),
    ...(sinPago ? [] : faltaDelPago(pago, total, opciones)),
  ];

  const enviar = async (permitirDuplicado = false) => {
    if (faltan.length || enviando) return;
    setEnviando(true);
    setError('');
    const datos = {
      proveedorId: proveedorId || null,
      sucursalId,
      numeroRemito: numero.trim() || null,
      items: renglones.map((r) => ({
        sku: r.sku, cantidad: cantidadDe(r.cantidad), costo: costoDe(r.costo),
        margenPct: !sinProveedor && r.margen.trim() !== '' && Number.isFinite(Number(r.margen.replace(',', '.'))) ? Number(r.margen.replace(',', '.')) : undefined,
        vencimiento: r.vencimiento || undefined,
      })),
      recepcionIds: sinProveedor ? [] : elegidas.filter((id) => deEstaSucursal.some((r) => r.id === id)),
      pago: sinPago ? undefined : pagoParaEnviar(pago, total),
      permitirDuplicado,
    };
    try {
      let res: Response;
      if (foto) {
        const form = new FormData();
        form.append('datos', JSON.stringify(datos));
        form.append('archivo', foto, foto.name);
        res = await fetch('/api/sumar-por-remito', { method: 'POST', body: form });
      } else {
        res = await fetch('/api/sumar-por-remito', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ datos }) });
      }
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRepetido(res.status === 409 && !!d?.repetido);
        setError(typeof d?.message === 'string' ? d.message : 'No se pudo sumar. No se cargó nada: probá de nuevo.');
        return;
      }
      setRepetido(false);
      setListo(d as Resultado);
      if (sucursalId) guardarSucursal(sucursalId);
      onListo();
    } catch {
      setError('Se cortó la conexión. Fijate en Compras si quedó cargado antes de volver a intentar.');
    } finally {
      setEnviando(false);
    }
  };

  const otroRemito = () => {
    setListo(null); setProveedor(''); setNumero(''); setFoto(null); setRenglones([]); setRemarca({});
    setRecepciones([]); setElegidas([]); setPago(PAGO_VACIO); setError(''); setRepetido(false);
  };

  const nombreSucursal = sucursales.find((s: any) => s.id === sucursalId)?.nombre ?? null;

  if (listo) {
    return (
      <Modal abierto onCerrar={onCerrar} titulo="Sumar mercadería por remito" ancho="normal"
        pie={<><Boton variante="secundario" onClick={otroRemito}>Cargar otro remito</Boton><Boton onClick={onCerrar}>Listo</Boton></>}>
        <div className="space-y-3">
          <Aviso tono="ok" titulo="Listo: la mercadería ya está en el stock">
            {nombreSucursal ? `Sumó en ${nombreSucursal}` : 'Sumó al stock'}{listo.proveedor ? `, de ${listo.proveedor}` : ', sin proveedor'}.
          </Aviso>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-tinta/70">Total de los renglones</dt><dd className="importe text-right font-semibold text-tinta">{pesos(listo.total, { decimales: true })}</dd>
            <dt className="text-tinta/70">Cómo se pagó</dt><dd className="text-right text-tinta">{listo.pago.texto}</dd>
            {listo.pago.forma !== 'produccion_propia' && <><dt className="text-tinta/70">{listo.pago.forma === 'a_pagar' ? 'Queda a pagar' : 'Se pagó'}</dt><dd className="importe text-right font-semibold text-tinta">{pesos(listo.pago.monto, { decimales: true })}</dd></>}
          </dl>
          {listo.recepcionesCerradas > 0 && <p className="text-sm text-tinta/70">{listo.recepcionesCerradas === 1 ? 'La recepción de la puerta quedó cerrada con este remito.' : `${cuantos(listo.recepcionesCerradas, 'recepción', 'recepciones')} de la puerta quedaron cerradas con este remito.`}</p>}
          {listo.pago.forma !== 'produccion_propia' && <p className="text-sm text-tinta/70">Queda como «por remito, sin factura». Si un día llega la factura, al cargarla se cruza con este remito y no vuelve a sumar.</p>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Sumar mercadería por remito"
      descripcion="Llegó con su remito y sin factura: suma al stock ahora y se anota cómo se pagó."
      ancho="ancho"
      bloquearCierre={enviando}
      cerrarAlTocarAfuera={false}
      pie={
        <div className="flex w-full flex-col gap-2">
          {faltan.length > 0 && renglones.length > 0 && (
            <p className="text-xs text-tinta/70">Falta: {faltan.slice(0, 3).join(' · ')}{faltan.length > 3 ? ` · y ${faltan.length - 3} más` : ''}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>Cancelar</Boton>
            <Boton onClick={() => enviar(false)} disabled={faltan.length > 0} cargando={enviando}>Sumar al stock</Boton>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 1. de quién y dónde */}
        <section className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Proveedor" obligatorio className="sm:col-span-2">
            <Selector value={proveedor} onChange={(e) => cambiarProveedor(e.target.value)} vacio="Elegí el proveedor…">
              <option value={SIN_PROVEEDOR}>Sin proveedor</option>
              {lista.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
            </Selector>
          </Campo>
          {sinProveedor && (
            <p className="text-sm text-tinta/70 sm:col-span-2">Queda en «Proveedores varios». Es una compra suelta: no cambia el costo ni el precio de venta del catálogo.</p>
          )}
          <Campo etiqueta="Sucursal" obligatorio>
            <Selector value={sucursalId} onChange={(e) => setSucursalId(e.target.value)} vacio="Elegí la sucursal…"
              opciones={sucursales.map((s: any) => ({ valor: s.id, etiqueta: s.nombre }))} />
          </Campo>
          <Campo etiqueta="N.º de remito" ayuda="Opcional">
            <Entrada value={numero} onChange={(e) => { setNumero(e.target.value); setRepetido(false); }} autoComplete="off" />
          </Campo>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-sm font-medium text-tinta">Foto del remito <span className="font-normal text-tinta/60">(opcional)</span></p>
            {foto ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-ok-suave px-3 py-1.5 text-ok"><IconoOk className="size-4 shrink-0" /><span className="truncate">Foto lista para guardar</span></span>
                <button type="button" onClick={() => setFoto(null)} className={unir('inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-tinta/70 hover:text-marca-hondo', FOCO)}>
                  <IconoCerrar className="size-4" />Sacarla
                </button>
              </div>
            ) : (
              <label className={unir('inline-flex min-h-11 cursor-pointer items-center rounded-full border border-black/15 bg-white px-4 text-sm font-medium text-tinta hover:border-black/25 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marca', preparandoFoto && 'pointer-events-none opacity-60')}>
                {preparandoFoto ? 'Preparando la foto…' : 'Sacar o elegir la foto'}
                <input type="file" accept="image/*,.pdf" className="sr-only" onChange={(e) => { elegirFoto(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            )}
            <p className="mt-1 text-xs text-tinta/60">Se guarda con el remito. No la lee la IA.</p>
          </div>
        </section>

        {/* 2. lo que se recibió en la puerta */}
        {proveedorId && deEstaSucursal.length > 0 && (
          <section className="space-y-2 rounded-2xl border border-black/[0.06] bg-crema-claro p-3 sm:p-4">
            <h3 className="text-base font-semibold text-tinta">Lo que se recibió en la puerta de este proveedor</h3>
            <p className="text-sm text-tinta/70">Si es esta entrega, tildala: se cierra con este remito y no vuelve a sumar cuando llegue la factura.</p>
            <ul className="space-y-2">
              {deEstaSucursal.map((r) => {
                const tildada = elegidas.includes(r.id);
                return (
                  <li key={r.id} className="rounded-xl border border-black/[0.06] bg-white p-3 text-sm">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input type="checkbox" checked={tildada} onChange={(e) => setElegidas((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))} className="mt-0.5 size-5 shrink-0 accent-marca" />
                      <span className="min-w-0">
                        <span className="block font-medium text-tinta">Recepción #{r.numero}{r.comprobante ? ` · remito ${r.comprobante}` : ''}</span>
                        <span className="block text-xs text-tinta/60">{fecha(r.creadoEn)}{r.quien ? ` · la cargó ${r.quien}` : ''} · {cuantos(r.items.length, 'producto')}{r.prueba === 'numero' ? ' · el mismo número' : ''}</span>
                      </span>
                    </label>
                    <ul className="mt-2 space-y-0.5 pl-8 text-xs text-tinta/70">
                      {r.items.slice(0, 6).map((it, k) => <li key={k}>{it.cantidad.toLocaleString('es-AR')} × {it.nombre}</li>)}
                      {r.items.length > 6 && <li>y {cuantos(r.items.length - 6, 'producto')} más</li>}
                      {r.sinResolver.length > 0 && <li className="text-atencion">{cuantos(r.sinResolver.length, 'producto')} sin reconocer: resolvelos en Conciliaciones</li>}
                    </ul>
                    <div className="mt-2 pl-8"><Boton tamano="chico" variante="secundario" onClick={() => pasarDeLaPuerta(r)}>Pasar estos productos a los renglones</Boton></div>
                  </li>
                );
              })}
            </ul>
            {deOtra > 0 && <p className="text-xs text-tinta/60">Hay {cuantos(deOtra, 'recepción', 'recepciones')} de otra sucursal: se cierran desde esa sucursal.</p>}
          </section>
        )}

        {/* 3. los productos */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-tinta">Productos</h3>
          <div className="relative">
            <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscá por nombre o código" aria-label="Agregar producto" autoComplete="off" />
            {sugerencias.length > 0 && (
              <div className="absolute z-contenido mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white shadow-flotante">
                {sugerencias.map((p: any) => (
                  <button key={p.sku} type="button" onClick={() => agregar(p)} className="min-h-11 w-full border-b border-black/[0.06] px-3 py-2 text-left text-sm text-tinta last:border-0 hover:bg-crema-claro focus-visible:bg-crema-claro focus-visible:outline-none">
                    {conCodigo(p.nombre, p)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {renglones.length > 0 && (
            <div className={unir('hidden items-center gap-2 pr-11 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60 md:flex')}>
              <span className="flex-1">Producto</span><span className="w-20 text-right">Cant.</span><span className="w-28 text-right">Costo $</span>
              {!sinProveedor && <span className="w-24 text-right">Remarc. %</span>}<span className="w-44">Vence</span>
            </div>
          )}
          {renglones.map((r, i) => {
            const info = remarca[r.sku];
            const costo = Number(costoDe(r.costo)) || 0;
            const margen = r.margen.trim() !== '' ? Number(r.margen.replace(',', '.')) : info?.margenRubro ?? null;
            const venta = !sinProveedor && costo > 0 && margen != null && Number.isFinite(margen) ? redondear(costo * (1 + margen / 100)) : null;
            const cant = Number(cantidadDe(r.cantidad)) || 0;
            return (
              <div key={r.sku} className="grid grid-cols-2 items-start gap-x-3 gap-y-1.5 border-b border-black/[0.06] pb-3 text-sm last:border-0 md:flex md:gap-2 md:border-0 md:pb-0">
                <div className="col-span-2 flex min-w-0 items-start justify-between gap-2 md:flex-1 md:pt-2">
                  <span className="min-w-0 break-words text-tinta">
                    {conCodigo(r.nombre, r)}
                    <span className="block text-xs text-tinta/60">
                      {cant > 0 && costo > 0 ? <>{cant.toLocaleString('es-AR')} × {pesos(costo, { decimales: true })} = <span className="importe">{pesos(cant * costo, { decimales: true })}</span></> : info?.ultimoCosto ? `último costo ${pesos(info.ultimoCosto, { decimales: true })}` : esPropio(r.sku) ? 'el costo es opcional' : 'escribí el costo del remito'}
                      {venta != null && ` · vende ${pesos(venta)}`}
                    </span>
                  </span>
                  <button type="button" onClick={() => setRenglones((rs) => rs.filter((_, j) => j !== i))} aria-label={`Quitar ${r.nombre}`} title="Quitar"
                    className={unir('grid size-11 shrink-0 place-items-center rounded-full text-tinta/60 transition-colors hover:bg-marca-suave hover:text-marca-hondo md:hidden', FOCO)}>
                    <IconoCerrar className="size-4" />
                  </button>
                </div>
                <label className="md:w-20"><span className={ROTULO_FILA}>Cantidad</span>
                  <input inputMode="decimal" value={r.cantidad} onChange={(e) => cambiarRenglon(i, { cantidad: e.target.value.replace(/[^\d.,]/g, '') })} onFocus={(e) => e.target.select()} aria-label={`Cantidad de ${r.nombre}`} className={CAMPO_FILA} />
                </label>
                <label className="md:w-28"><span className={ROTULO_FILA}>Costo $</span>
                  <input inputMode="decimal" value={r.costo} placeholder={info?.ultimoCosto ? montoParaCampo(info.ultimoCosto) : esPropio(r.sku) ? 'opcional' : 'costo'} onChange={(e) => cambiarRenglon(i, { costo: conPuntos(e.target.value) })} aria-label={`Costo de ${r.nombre}`} className={CAMPO_FILA} />
                </label>
                {!sinProveedor && (
                  <label className="md:w-24"><span className={ROTULO_FILA}>Remarc. %</span>
                    <input inputMode="decimal" value={r.margen} placeholder={info?.margenRubro != null ? String(info.margenRubro) : 'rubro'} onChange={(e) => cambiarRenglon(i, { margen: e.target.value.replace(/[^\d.,]/g, '') })}
                      title={info?.margenPct != null ? `La última vez se remarcó ${info.margenPct}%` : 'Sin remarcación previa con este proveedor: se usa la del rubro'} aria-label={`Remarcación de ${r.nombre}`} className={CAMPO_FILA} />
                  </label>
                )}
                {/* el calendario o un toque: 15, 30, 45, 60 o 90 días (Leandro, 12/12/2026) */}
                <div className="col-span-2 md:col-span-1 md:w-44">
                  <VenceMercaderia valor={r.vencimiento} onCambiar={(v) => cambiarRenglon(i, { vencimiento: v })} nombre={r.nombre} campoClassName={CAMPO_FILA}
                    rotulo={<span className={ROTULO_FILA}>Vence (opcional)</span>} />
                </div>
                <button type="button" onClick={() => setRenglones((rs) => rs.filter((_, j) => j !== i))} aria-label={`Quitar ${r.nombre}`} title="Quitar"
                  className={unir('hidden size-9 shrink-0 place-items-center rounded-full text-tinta/60 transition-colors hover:bg-marca-suave hover:text-marca-hondo md:grid', FOCO)}>
                  <IconoCerrar className="size-4" />
                </button>
              </div>
            );
          })}
          {renglones.length > 0 && (
            <p className="importe text-right text-sm font-semibold text-tinta">Total de los renglones: {pesos(total, { decimales: true })}</p>
          )}
        </section>

        {/* 4. cómo se pagó */}
        <section className="rounded-2xl border border-black/[0.06] p-3 sm:p-4">
          {sinPago ? (
            <>
              <h3 className="text-base font-semibold text-tinta">Producción propia</h3>
              <p className="mt-1 text-sm text-tinta/70">Se hizo en ODB: no hay nada que pagar y el costo es opcional.</p>
            </>
          ) : (
            <ComoSePago valor={pago} onCambiar={setPago} total={total} opciones={opciones} sucursalId={sucursalId} />
          )}
        </section>

        {error && (
          <div ref={refError}>
            <Aviso tono="error" titulo="No se sumó nada" accion={repetido ? <Boton tamano="chico" variante="secundario" onClick={() => enviar(true)} cargando={enviando}>Es otro remito: cargarlo igual</Boton> : undefined}>
              <TextoClaro texto={error} />
            </Aviso>
          </div>
        )}
        {montoDelPago(pago, total) != null && pago.forma && faltan.length === 0 && (
          <p className="text-xs text-tinta/60">Al tocar «Sumar al stock», la mercadería entra en {nombreSucursal ?? 'la sucursal'} y el pago queda anotado. Si algo falla, no se carga nada.</p>
        )}
      </div>
    </Modal>
  );
}
