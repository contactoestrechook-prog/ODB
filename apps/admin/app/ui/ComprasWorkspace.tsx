'use client';

import { camposDeLecturaIncompletos, separarRenglonesSinNada } from '../lib/lectura-compras';
import { Dictado } from './Dictado';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { prepararComprobante } from './comprimirImagen';
import { ALICUOTAS_IVA, repartirIva } from '../lib/iva-compras';
import { atribuirDescuentos, esRenglonDescuento, netoDeRebajaNoAplicada } from '../lib/descuentos-compras';
import { cambiosDeFichas } from '../lib/ficha-articulo';
import { fichasConForma } from '../lib/forma-proveedor';
import { proveedorPorNombre } from '../lib/proveedor-por-nombre';
import { conversionSugerida } from '../lib/presentacion';
import {
  alCambiarVinculo, conversionBajaDeMas, dejarEnCajas, estadoDelBulto, opcionesDelBulto, pasarAUnidades, precioYaEsDeLaUnidad,
  variacionDeCosto, volverABulto as volverABultoRenglon, volverAPendiente, yaEnUnidades,
} from '../lib/bultos-compras';
import { PanelImpuestos } from './PanelImpuestos';
import { CamaraCodigo } from './CamaraCodigo';
import { CabeceraFactura, PapelDelRenglon, ResumenEntrada } from './TablaFactura';
import { conCodigo } from '../lib/codigo-producto';
import { diferenciaPrecioCero, elegirPendientes, textoPrecioCero, type PendientePrecioCero } from '../lib/precio-cero';
import { AsistenteFactura, describirCambio, type CambioHecho } from './AsistenteFactura';
import { asignarInternos, internosImpresos, textoInternos } from '../lib/internos-compras';
import { cargaDePercepciones, textoPercepcionesEnteras } from '../lib/percepciones-compras';
import { cuentaDeLaFactura, cuentaParaIA, type ParteRenglon } from '../lib/cuenta-factura';
import { revisarAntesDeRegistrar, YA_REGISTRADO_ASI } from '../lib/revision-factura';
import { faltaParaConciliar, faltaParaEntrada, type Falta } from '../lib/motivo-registro';
import { guardarSucursal, sucursalGuardada, sucursalHabitual } from '../lib/sucursal-habitual';
import { remitoDeLaFactura, type RemitoEsperando } from '../lib/remito-factura';
import { avisosDeLoRecibido, diferenciasConLoRecibido, type RecepcionEsperando } from '../lib/recibido-en-factura';
import { ConciliarEnLaCarga } from './recepcion/ConciliarEnLaCarga';
import { mismaMarca } from '../lib/marca';
import { aplicarBorrador, borradorDe, borradorVacio } from '../lib/borrador-factura';
import { BORRADOR_FACTURA_PROVEEDOR, borrarBorrador, guardarBorrador, leerBorrador } from '../lib/borrador-local';
import { aplicarCambiosIA, frenarReglasAbsurdas, aplicarPapel, cuentaDelPapel, entraDeRenglon, marcarComoDevolucion, papelDeLectura, tablaParaIA, type EntraComo, type Papel, conInternoDelPapel, renglonAgregado, esRenglonAgregado, facturadoDe, faltanteDe, cantidadQueEntra, separarRenglon, cambiarDatoDelPapel, vistaDelPapel, type CampoPapel, juntarRegalos, paresDeRegalo, separarRegalos, sinCargoDe, regalosAlAbrir } from '../lib/tabla-factura';
import { AgregarRenglon } from './AgregarRenglon';
import {
  Aviso, Boton, CLASES_ENTRADA, Cargando, Etiqueta, FOCO, FOCO_ADENTRO, Girador, IconoAtencion, IconoCerrar, IconoError, IconoInfo, IconoOk, Kpi, Modal as Ventana,
  Pestanas, PlacaRoja, TablaResponsiva, Tarjeta, TarjetaCabecera, Vacio, clasesBoton, unir, useConfirmar, type TonoEtiqueta,
  TextoClaro,
} from './kit';
// `numero` se renombra: OrdenDetalle ya tiene una prop `numero` (el de la OC)
import { fecha, numero as cifra, pesos } from '../lib/formato';
import { conPuntos, montoEscrito, montoParaCampo } from '../lib/montos';
import { VencimientoPlazo } from './VencimientoPlazo';
import { cuantos } from '../lib/texto-claro';
import { FORMAS_PAGO, formaDePago, hoyBuenosAires, pagoAnotado } from '../lib/forma-pago';

// Mismo redondeo de góndola que aplica el servidor al guardar el precio
// (apps/api/src/compras/precio.ts): a la centena, de 50 para arriba sube. Se
// repite acá para que lo que se ve al cargar sea exactamente lo que queda.
function redondearPrecio(p: number): number {
  const n = Number(p) || 0;
  if (n <= 0) return 0;
  if (n < 100) return Math.round(n);
  return Math.round(n / 100) * 100;
}

// PRECIO DIRECTO (Juan Pablo, 26/11/2026: «poder poner el precio nuevo y que
// calcule … automático el porcentual»). En la columna P. venta se escribe el
// precio y la remarcación sale sola: (precio ÷ costo final − 1) × 100. Abajo,
// el precio que tenía antes. Se guarda la remarcación (como siempre), así que
// el precio queda con el mismo redondeo de góndola del servidor.
function PrecioDirecto({ costo, precio, precioAntes, poner }: {
  costo: number; precio: number | null; precioAntes: number | null; poner: (margenPct: number | '') => void;
}) {
  // con puntos de miles mientras se escribe, como todo monto (regla de Leandro, 6/11/2026)
  const [texto, setTexto] = useState<string | null>(null);
  const escrito = texto != null ? montoEscrito(texto) : null;
  const bajoCosto = escrito != null && costo > 0 && escrito <= costo;
  const cambiar = (v: string) => {
    const t = conPuntos(v);
    setTexto(t);
    const n = montoEscrito(t);
    if (t === '') { poner(''); return; }
    if (n == null || !(costo > 0) || n <= costo) return;
    poner(Math.round((n / costo - 1) * 10000) / 100);
  };
  return (
    <div className="min-w-0 text-right">
      <input
        inputMode="decimal"
        value={texto ?? (precio != null ? montoParaCampo(precio) : '')}
        placeholder="s/ rubro"
        onChange={(e) => cambiar(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => setTexto(null)}
        aria-label="Precio de venta"
        aria-invalid={bajoCosto || undefined}
        title={costo > 0 ? `Escribí el precio y el % de remarcación se calcula solo (costo final ${pesos(costo)}). Se redondea a la centena, como en góndola.` : 'Primero tiene que haber costo'}
        className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'importe text-right font-semibold', bajoCosto && 'border-marca')}
      />
      {bajoCosto
        ? <span className="mt-0.5 block text-xs leading-tight text-marca-hondo">no cubre el costo</span>
        : precioAntes != null && <span className="mt-0.5 block whitespace-nowrap text-xs leading-tight text-tinta/60" title="Precio de venta que tiene hoy en el catálogo">antes {pesos(precioAntes)}</span>}
    </div>
  );
}

// el mismo estado lleva el mismo color en todo el panel (chips <Etiqueta>)
const ESTADO_TONO: Record<string, TonoEtiqueta> = {
  borrador: 'neutro', pendiente_aprobacion: 'atencion',
  aprobada: 'info', enviada: 'info',
  recibida_parcial: 'atencion', recibida: 'ok',
  cancelada: 'neutro',
};
const ESTADO_LABEL: Record<string, string> = { pendiente_aprobacion: 'a aprobar', recibida_parcial: 'parcial' };
const OP_TONO: Record<string, TonoEtiqueta> = {
  pendiente_aprobacion: 'atencion', aprobada: 'info',
  pagada: 'ok', rechazada: 'neutro',
};
const OP_LABEL: Record<string, string> = { pendiente_aprobacion: 'a aprobar', aprobada: 'aprobada · a pagar', pagada: 'pagada', rechazada: 'rechazada' };

const TABS = [['ordenes', 'Órdenes'], ['aprobar', 'Por aprobar'], ['recepcion', 'Recepción'], ['proveedores', 'Proveedores'], ['pagos', 'Órdenes de pago'], ['sugerencias', 'Sugerencias']] as const;

// los campos sueltos de los formularios de compras: los del kit (44 px y 16 px en el celular)
const input = CLASES_ENTRADA;
// rótulo chico arriba de un campo
const ROTULO_CAMPO = 'mb-1 block text-xs font-medium text-tinta/70';
// campo chico de las filas (cantidad, costo, %): 44 px en el celular, 36 en escritorio.
// La forma va separada del color para poder marcar la remarcación aprendida.
const CAMPO_FILA_BASE = 'block min-h-11 rounded-xl border px-2.5 text-right text-tinta placeholder:text-tinta/40 focus:border-marca focus:bg-white focus:outline-none focus:ring-4 focus:ring-marca/15 sm:min-h-9 sm:text-sm';
const CAMPO_FILA = 'w-full ' + CAMPO_FILA_BASE;
const CAMPO_FILA_COLOR = 'border-black/15 bg-crema-claro';
// el rótulo de cada dato de una fila: en el celular va arriba del campo; en escritorio lo dice el encabezado
const ROTULO_FILA = 'mb-1 block text-xs text-tinta/60 md:hidden';
// campo blanco (va sobre una caja crema, donde el campo crema del kit no se distingue)
const CAMPO_BLANCO = 'block w-full min-h-11 rounded-xl border border-black/15 bg-white px-3.5 py-2 text-base text-tinta placeholder:text-tinta/40 focus:border-marca focus:outline-none focus:ring-4 focus:ring-marca/15 sm:min-h-10 sm:text-sm';
// botones del visor del documento original (zoom, rotar, ocultar)
const BOTON_VISOR = unir('grid size-11 place-items-center rounded-full text-tinta/70 transition-colors hover:bg-tinta/5 sm:size-8', FOCO);
// acción de texto dentro de una nota (cambiar, deshacer, cancelar): la zona táctil
// se estira con el ::before sin agrandar el renglón
const ENLACE = unir('relative rounded-sm underline underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3', FOCO);
// acción secundaria chica con borde (Buscar otro, No aplicar): 32 px, 44 de zona táctil
const CHIP_ACCION = unir('relative inline-flex min-h-8 items-center rounded-full border border-black/15 bg-white px-3 text-xs text-tinta/70 transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 hover:border-marca hover:text-marca-hondo', FOCO);
// botón ✕ de quitar un renglón (44 px de zona táctil)
const BOTON_QUITAR = unir('grid size-11 shrink-0 place-items-center rounded-full text-tinta/60 transition-colors hover:bg-marca-suave hover:text-marca-hondo md:size-9', FOCO);

// La IA a veces devuelve la fecha como DD/MM/AAAA: la base solo acepta ISO.
// Si no se puede normalizar con certeza, mejor no mandar nada.
function normFechaIso(f?: string | null): string | undefined {
  if (!f) return undefined;
  const s = String(f).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

export function ComprasWorkspace({ resumen, ordenes, proveedores, sugerencias, sucursales, categorias = [], abrirProveedor }: {
  resumen: any; ordenes: any[]; proveedores: any[]; sugerencias: any[]; sucursales: any[]; categorias?: { id: string; nombre: string }[];
  // /compras?proveedor=<id>: el aviso a administración abre directo la ficha a completar
  abrirProveedor?: string;
}) {
  const router = useRouter();
  const provAbrir = abrirProveedor ? proveedores.find((p) => p.id === abrirProveedor) : null;
  const [tab, setTab] = useState(provAbrir ? 'proveedores' : 'ordenes');
  const [modal, setModal] = useState<any>(provAbrir ? { tipo: 'proveedor', prov: provAbrir } : null); // {tipo, ...}
  // «Cargar por foto» desde Facturas de compra (3/11/2026): llega con ?foto=1 y
  // abre la entrada por foto; el parámetro se saca para que un recargar no la reabra
  // «Corregir en la carga» desde una factura ya registrada (20/11/2026): llega con
  // ?lectura=<id> y abre esa lectura, aunque ya no esté en la bandeja
  useEffect(() => {
    const url = new URL(window.location.href);
    const lectura = url.searchParams.get('lectura');
    if (url.searchParams.get('foto') !== '1' && !lectura) {
      // LA FACTURA QUE QUEDÓ A MEDIAS SE REABRE SOLA (26/11/2026, Juan Pablo: «si sale, se corta
      // la luz… cuando vuelva a entrar quede exactamente como la dejó»). Lo cargado ya estaba
      // guardado en el servidor (borrador del 3/11); faltaba volver a abrirla. Solo si sigue
      // por cargar: una ya registrada o sacada de la bandeja no se reabre.
      const id = provAbrir ? null : leerBorrador<{ lecturaId: string }>(BORRADOR_FACTURA_PROVEEDOR)?.datos?.lecturaId;
      if (!id) return;
      fetch(`/api/entrada-foto?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
        .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
        .then(({ ok, d }) => {
          if (ok && d?.estado === 'listo' && !d?.descartada) setModal((m: any) => m ?? { tipo: 'entradaFoto', lecturaId: id });
          else borrarBorrador(BORRADOR_FACTURA_PROVEEDOR);
        })
        .catch(() => { /* sin red: queda para la próxima vez */ });
      return;
    }
    setModal(lectura ? { tipo: 'entradaFoto', lecturaId: lectura } : { tipo: 'entradaFoto' });
    url.searchParams.delete('foto');
    url.searchParams.delete('lectura');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // cerrar la carga a propósito (o registrarla) la saca de «a medias»; salir sin cerrarla
  // (otra pantalla, recargar, un corte de luz) no: al volver se reabre
  const tipoModalAntes = useRef<string | null>(null);
  useEffect(() => {
    if (tipoModalAntes.current === 'entradaFoto' && modal?.tipo !== 'entradaFoto') borrarBorrador(BORRADOR_FACTURA_PROVEEDOR);
    tipoModalAntes.current = modal?.tipo ?? null;
  }, [modal?.tipo]);
  const [deuda, setDeuda] = useState<any[] | null>(null);
  const [pagos, setPagos] = useState<any[] | null>(null);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    if (tab === 'pagos' && deuda === null) {
      fetch('/api/compras?recurso=deuda').then((r) => r.json()).then((d) => setDeuda(Array.isArray(d) ? d : []));
      fetch('/api/compras?recurso=ordenes-pago').then((r) => r.json()).then((d) => setPagos(Array.isArray(d) ? d : []));
    }
  }, [tab]);

  const post = async (body: any) => {
    setAviso('');
    const res = await fetch('/api/compras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json();
    if (!res.ok) { setAviso(d.message ?? 'Error'); return null; }
    setModal(null);
    router.refresh();
    if (tab === 'pagos') {
      const [dd, pp] = await Promise.all([
        fetch('/api/compras?recurso=deuda').then((r) => r.json()),
        fetch('/api/compras?recurso=ordenes-pago').then((r) => r.json()),
      ]);
      setDeuda(Array.isArray(dd) ? dd : []);
      setPagos(Array.isArray(pp) ? pp : []);
    }
    return d;
  };

  const porAprobar = ordenes.filter((o) => o.estado === 'pendiente_aprobacion');
  const porRecibir = ordenes.filter((o) => ['aprobada', 'enviada', 'recibida_parcial'].includes(o.estado));

  // --- Bandeja de lectura: hasta 5 facturas a la vez, cada una en su carril ---
  const [bandeja, setBandeja] = useState<any[]>([]);
  const [avisoBandeja, setAvisoBandeja] = useState<string | null>(null);
  const cargarBandeja = async () => {
    try { const r = await fetch('/api/entrada-foto?bandeja=1', { cache: 'no-store' }); if (r.ok) setBandeja(await r.json()); } catch { /* sin red: se reintenta */ }
  };
  useEffect(() => { cargarBandeja(); }, []);
  // se refresca sola mientras haya alguna leyéndose, y cada vez que se cierra un modal
  useEffect(() => {
    if (!bandeja.some((l) => l.estado === 'procesando')) return;
    const t = setInterval(cargarBandeja, 4000);
    return () => clearInterval(t);
  }, [bandeja]);
  useEffect(() => { if (!modal) cargarBandeja(); }, [modal]);
  const abrirLectura = (id: string) => setModal({ tipo: 'entradaFoto', lecturaId: id });
  const descartarLectura = async (id: string) => {
    await fetch('/api/entrada-foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'descartar', id }) }).catch(() => {});
    cargarBandeja();
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* KPIs + nueva OC */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi etiqueta="Comprado (mes)" valor={pesos(resumen?.compradoMes ?? 0)} />
        <Kpi etiqueta="A aprobar" valor={resumen?.pendientesAprobacion ?? 0} tono={(resumen?.pendientesAprobacion ?? 0) > 0 ? 'atencion' : 'neutro'} />
        <Kpi etiqueta="Por recibir" valor={resumen?.porRecibir ?? 0} />
        <Kpi etiqueta="Deuda proveedores" valor={pesos(resumen?.deudaProveedores ?? 0)} tono={resumen?.deudaProveedores > 0 ? 'error' : 'neutro'} />
        <Kpi etiqueta="Sugerencias" valor={resumen?.sugerencias ?? 0} className="col-span-2 sm:col-span-1" />
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <Boton variante="secundario" onClick={() => setModal({ tipo: 'entradaFoto' })}>Entrada por foto</Boton>
        <Boton variante="secundario" onClick={() => setModal({ tipo: 'entradaDirecta' })}>Entrada directa (sin OC)</Boton>
        <Boton onClick={() => setModal({ tipo: 'nuevaOC', items: [] })}>+ Nueva orden de compra</Boton>
      </div>

      {(bandeja.length > 0 || avisoBandeja) && (
        <Tarjeta relleno={false}>
          <TarjetaCabecera titulo="Bandeja de lectura" sub="Las facturas se leen en segundo plano. Abrí cada una cuando esté lista." />
          {avisoBandeja && <Aviso tono="neutro" className="mx-4 mt-3 sm:mx-5">{avisoBandeja}</Aviso>}
          <ul className="divide-y divide-black/[0.06]">
            {bandeja.map((l: any) => {
              const seg = Math.max(0, Math.round((Date.now() - new Date(l.creadoEn).getTime()) / 1000));
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm sm:px-5">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block min-w-0 break-words text-tinta">{l.nombreArchivo || 'Factura'}{l.releida ? ' · releída con aclaraciones' : ''}</span>
                    {l.estado === 'procesando' && <span className="mt-0.5 flex items-center gap-1.5 text-xs text-tinta/60"><Girador className="size-3.5 shrink-0 text-marca" />leyendo… {seg}s — podés seguir con otra cosa</span>}
                    {l.estado === 'listo' && <span className="mt-0.5 flex items-start gap-1.5 text-xs text-ok"><IconoOk className="mt-px size-3.5 shrink-0" /><span className="min-w-0">lista{l.resumen?.proveedor ? ` · ${l.resumen.proveedor}` : ''}{l.resumen?.numero ? ` · ${l.resumen.numero}` : ''} · {l.resumen?.renglones ?? 0} renglones{l.resumen?.dudas ? ` · ${cuantos(l.resumen.dudas, 'duda')}` : ''}{l.resumen?.total != null ? ` · ${pesos(l.resumen.total)}` : ''}{l.abiertaEn ? ' · ya abierta' : ''}</span></span>}
                    {l.estado === 'error' && <span className="mt-0.5 flex items-start gap-1.5 text-xs text-marca-hondo"><IconoError className="mt-px size-3.5 shrink-0" /><span className="min-w-0">{l.error || 'No se pudo leer'}</span></span>}
                  </span>
                  <span className="flex items-center gap-1">
                    {l.estado === 'listo' && <Boton tamano="chico" onClick={() => abrirLectura(l.id)}>Abrir</Boton>}
                    {l.estado !== 'procesando' && (
                      <button onClick={() => descartarLectura(l.id)} title="Sacar de la bandeja" aria-label="Sacar de la bandeja"
                        className={unir('grid size-11 place-items-center rounded-full text-tinta/60 transition-colors hover:bg-marca-suave hover:text-marca-hondo sm:size-9', FOCO)}>
                        <IconoCerrar className="size-4" />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Tarjeta>
      )}

      <Pestanas
        aLoAncho
        etiquetaAccesible="Secciones de compras"
        valor={tab}
        onCambiar={setTab}
        opciones={TABS.map(([k, label]) => {
          const badge = k === 'aprobar' ? porAprobar.length : k === 'recepcion' ? porRecibir.length : k === 'sugerencias' ? sugerencias.length : 0;
          return { valor: k, etiqueta: label, cuenta: badge ? badge : undefined };
        })}
      />

      {aviso && <Aviso tono="error">{aviso}</Aviso>}

      {/* ÓRDENES (todas) */}
      {(tab === 'ordenes' || tab === 'aprobar' || tab === 'recepcion') && (
        <div className="space-y-3">
          {(tab === 'ordenes' ? ordenes : tab === 'aprobar' ? porAprobar : porRecibir).map((o) => (
            <Tarjeta
              key={o.numero}
              onClick={() => setModal({ tipo: 'ocDetalle', ocId: o.id, numero: o.numero })}
              className="cursor-pointer transition-colors hover:bg-crema-claro"
              title="Ver el detalle, los remitos y las facturas de esta compra"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-tinta">OC #{o.numero} · {o.proveedor?.razon_social ?? '—'}
                    <Etiqueta tono={ESTADO_TONO[o.estado] ?? 'neutro'} className="ml-2 align-middle">{ESTADO_LABEL[o.estado] ?? o.estado}</Etiqueta>
                  </p>
                  <p className="mt-0.5 text-xs text-tinta/60">
                    {o.sucursal?.nombre} · {fecha(o.creado_en)} · {(o.items ?? []).length} ítems
                    {o.condicion_pago && ` · ${o.condicion_pago}`}
                    {o.vencimiento_pago && ` · vence ${fecha(o.vencimiento_pago)}`}
                    {o.fecha_entrega && ` · entrega ${fecha(o.fecha_entrega)}`}
                    {o.firmadaPor && ` · aprobó ${o.firmadaPor}`}
                  </p>
                  <TextoClaro texto={o.observaciones} className="mt-0.5 text-xs text-tinta/60" />
                  {o.estado === 'cancelada' && o.rechazo_motivo && (
                    <p className="mt-0.5 text-xs text-marca-hondo">
                      Rechazada{o.rechazador?.nombre ? ` por ${o.rechazador.nombre}` : ''}{o.rechazada_en ? ` el ${fecha(o.rechazada_en)}` : ''}: {o.rechazo_motivo}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                  <p className="importe font-semibold text-tinta">{pesos(o.total ?? 0)}</p>
                  <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                    {o.estado === 'pendiente_aprobacion' && <>
                      <Boton tamano="chico" variante="ok" onClick={() => post({ accion: 'aprobar', id: o.id })}>Aprobar</Boton>
                      <Boton tamano="chico" variante="peligro" onClick={() => setModal({ tipo: 'rechazar', oc: o })}>Rechazar</Boton>
                    </>}
                    {['aprobada', 'enviada', 'recibida_parcial'].includes(o.estado) && <Boton tamano="chico" variante="secundario" onClick={() => setModal({ tipo: 'recibir', oc: o, recibido: {} })}>Recibir</Boton>}
                  </div>
                </div>
              </div>
            </Tarjeta>
          ))}
          {(tab === 'ordenes' ? ordenes : tab === 'aprobar' ? porAprobar : porRecibir).length === 0 && (
            tab === 'aprobar' ? <Vacio titulo="No hay órdenes esperando aprobación." />
              : tab === 'recepcion' ? <Vacio titulo="No hay órdenes pendientes de recepción." />
              : <Vacio titulo="Sin órdenes de compra." texto="Creá una o miralas en Sugerencias." />
          )}
        </div>
      )}

      {/* PROVEEDORES */}
      {tab === 'proveedores' && (
        <div className="space-y-3">
          <div className="flex justify-end"><Boton onClick={() => setModal({ tipo: 'proveedor', prov: {} })}>+ Nuevo proveedor</Boton></div>
          <TablaResponsiva
            etiqueta="Proveedores"
            filas={proveedores}
            claveFila="id"
            vacio={<Vacio titulo="Sin proveedores." texto="Agregá el primero." />}
            columnas={[
              {
                clave: 'proveedor',
                titulo: 'Proveedor',
                principal: true,
                celda: (p: any) => (
                  <div className="min-w-0">
                    <p className="break-words font-medium text-tinta">{p.razon_social}</p>
                    <p className="break-words text-xs font-normal text-tinta/60">{[p.telefono, p.email].filter(Boolean).join(' · ')}</p>
                    {p.faltan?.length > 0 && <p className="text-xs font-normal text-marca-hondo">Para comprarle falta: {p.faltan.join(', ')}</p>}
                  </div>
                ),
              },
              { clave: 'cuit', titulo: 'CUIT', celda: (p: any) => <span className="text-tinta/70">{p.cuit ?? '—'}</span> },
              { clave: 'condicion', titulo: 'Condición', celda: (p: any) => <span className="text-tinta/70">{p.condicion_pago ?? '—'}</span> },
              { clave: 'entrega', titulo: 'Entrega', alinear: 'derecha', celda: (p: any) => <span className="text-tinta/70">{p.lead_time_dias} días{p.lead_time_confirmado ? '' : ' ?'}</span> },
              { clave: 'acciones', titulo: '', acciones: true, celda: (p: any) => <Boton tamano="chico" variante="fantasma" onClick={() => setModal({ tipo: 'proveedor', prov: p })}>Editar</Boton> },
            ]}
          />
        </div>
      )}

      {/* ÓRDENES DE PAGO */}
      {tab === 'pagos' && (
        <div className="space-y-3">
          <div className="flex justify-end"><Boton variante="secundario" onClick={() => setModal({ tipo: 'factura' })}>+ Registrar factura de proveedor</Boton></div>
          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="Cuentas a pagar (por proveedor)" />
            {deuda === null ? <Cargando bloque />
              : deuda.length === 0 ? <p className="px-4 py-6 text-center text-sm text-tinta/60">Sin facturas pendientes de pago.</p>
              : deuda.map((d) => (
                <div key={d.proveedor?.id} className="border-b border-black/[0.06] px-4 py-3 last:border-0 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0"><p className="break-words font-medium text-tinta">{d.proveedor?.razon_social}</p><p className="text-xs text-tinta/60">{cuantos(d.facturas.length, 'factura')}, la próxima vence el {fecha(d.facturas[0]?.vencimiento)}</p></div>
                    <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end"><p className="importe font-semibold text-marca-hondo">{pesos(d.total ?? 0)}</p>
                      <Boton tamano="chico" variante="secundario" onClick={() => setModal({ tipo: 'pagar', prov: d })}>Crear orden de pago</Boton></div>
                  </div>
                  {/* cada factura es clickeable para ver su detalle */}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {d.facturas.map((fc: any) => (
                      <button key={fc.id} onClick={() => setModal({ tipo: 'facturaDetalle', facturaId: fc.id })}
                        className={unir('relative inline-flex min-h-9 max-w-full items-center rounded-full border border-black/15 bg-white px-3 text-xs text-tinta/70 transition-colors before:absolute before:inset-x-0 before:-inset-y-1 hover:border-marca hover:text-marca-hondo sm:min-h-8 sm:before:hidden', FOCO)}>
                        <span className="truncate">#{fc.numero} · <span className="importe">{pesos(fc.monto ?? 0)}</span>{fc.esperaNc ? ' · espera nota de crédito' : ''}{pagoAnotado({ estado: fc.estado, fecha_pago: fc.fechaPago, forma_pago: fc.formaPago }) ? ` · ${pagoAnotado({ estado: fc.estado, fecha_pago: fc.fechaPago, forma_pago: fc.formaPago })}` : ''}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </Tarjeta>
          {pagos && pagos.length > 0 && (
            <Tarjeta relleno={false}>
              <TarjetaCabecera titulo="Órdenes de pago" />
              {pagos.map((p) => (
                <div key={p.numero} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-black/[0.06] px-4 py-3 text-sm last:border-0 sm:px-5">
                  <div className="min-w-0">
                    <span className="break-words text-tinta">OP #{p.numero} · {p.proveedor?.razon_social}</span>
                    <Etiqueta tono={OP_TONO[p.estado] ?? 'neutro'} className="ml-2 align-middle">{OP_LABEL[p.estado] ?? p.estado}</Etiqueta>
                    <p className="text-xs text-tinta/60">{formaDePago(p.medio_pago) || 'Sin forma de pago'}{p.fecha_programada ? ` · se paga el ${fecha(p.fecha_programada)}` : ''}{p.vencimiento ? ` · vence ${fecha(p.vencimiento)}` : ''}{p.pagada_en ? ` · pagada ${fecha(p.pagada_en)}` : ''}</p>
                    {p.estado === 'rechazada' && (
                      <p className="text-xs text-marca-hondo">
                        Rechazada{p.rechazador?.nombre ? ` por ${p.rechazador.nombre}` : ''}{p.rechazada_en ? ` el ${fecha(p.rechazada_en)}` : ''}{p.rechazo_motivo ? `: ${p.rechazo_motivo}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <p className="importe font-medium text-tinta">{pesos(p.total ?? 0)}</p>
                    <div className="flex flex-wrap justify-end gap-2">
                      {p.estado === 'pendiente_aprobacion' && <>
                        <Boton tamano="chico" variante="ok" onClick={() => post({ accion: 'aprobarOP', id: p.id })}>Aprobar</Boton>
                        <Boton tamano="chico" variante="peligro" onClick={() => setModal({ tipo: 'rechazarOP', op: p })}>Rechazar</Boton>
                      </>}
                      {p.estado === 'aprobada' && <Boton tamano="chico" variante="secundario" onClick={() => post({ accion: 'pagarOP', id: p.id })}>Marcar pagada</Boton>}
                    </div>
                  </div>
                </div>
              ))}
            </Tarjeta>
          )}
        </div>
      )}

      {/* SUGERENCIAS */}
      {tab === 'sugerencias' && (
        <Tarjeta relleno={false}>
          <TarjetaCabecera
            titulo="Sugerencias de reposición"
            accion={<a href="/analista" className={unir('rounded-sm text-sm font-medium text-marca-hondo hover:underline', FOCO)}>Pedir plan al Analista ODB →</a>}
          />
          {sugerencias.length === 0 ? <p className="px-4 py-6 text-sm text-tinta/60 sm:px-5">Nada para reponer por ahora.</p> : (
            <TablaResponsiva
              sinMarco
              etiqueta="Sugerencias de reposición"
              filas={sugerencias.slice(0, 100)}
              claveFila={(s: any) => `${s.sku}-${s.sucursal}`}
              columnas={[
                { clave: 'producto', titulo: 'Producto', principal: true, celda: (s: any) => <div className="min-w-0"><p className="break-words font-medium text-tinta">{s.producto}</p><p className="text-xs font-normal text-tinta/60">{s.sku}</p></div> },
                { clave: 'sucursal', titulo: 'Sucursal', celda: (s: any) => <span className="text-tinta/70">{s.sucursal}</span> },
                { clave: 'stock', titulo: 'Stock', importe: true, celda: (s: any) => Math.round(Number(s.cantidad)) },
                { clave: 'sugerido', titulo: 'Sugerido', importe: true, celda: (s: any) => <span className="font-medium">{Math.round(Number(s.cantidad_sugerida))} u.</span> },
                { clave: 'proveedor', titulo: 'Proveedor', celda: (s: any) => <span className="text-xs text-tinta/70">{s.proveedor ?? 'sin asignar'}</span> },
              ]}
            />
          )}
        </Tarjeta>
      )}

      {modal && <Modal modal={modal} setModal={setModal} post={post} proveedores={proveedores} sucursales={sucursales} ordenes={ordenes} aviso={aviso} categorias={categorias} onLecturasEncoladas={(t: string) => { setAvisoBandeja(t); cargarBandeja(); }} onAvisoTrasRegistrar={setAvisoBandeja} />}
    </div>
  );
}

// Sello: la marca corta que resume el estado de un renglón (CAJA ×12, BONIF. 12%,
// SIN CARGO, REVISAR). Lee de un vistazo lo que antes era un párrafo.
// la etiqueta de precio de los renglones de rebaja (antes, el emoji 🏷️)
function IconoRebaja({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z" /><circle cx="7.5" cy="7.5" r="1.3" />
    </svg>
  );
}

function Sello({ tono = 'neutro', children }: { tono?: 'neutro' | 'ok' | 'ojo' | 'info' | 'oro'; children: any }) {
  const t: TonoEtiqueta = tono === 'ok' ? 'ok' : tono === 'ojo' ? 'error' : tono === 'info' ? 'info' : tono === 'oro' ? 'atencion' : 'neutro';
  return <Etiqueta tono={t} className="whitespace-nowrap">{children}</Etiqueta>;
}

function Modal({ modal, setModal, post, proveedores, sucursales, ordenes = [], aviso, categorias = [], onLecturasEncoladas, onAvisoTrasRegistrar }: any) {
  // la sucursal no arranca vacía (12/11/2026, lib/sucursal-habitual.ts): la
  // última elegida en esta compu o la que más mercadería recibe
  const [f, setF] = useState<any>(() => {
    const base = modal.prov ?? modal;
    if (!['entradaFoto', 'entradaDirecta', 'nuevaOC'].includes(modal.tipo) || base.sucursalId) return base;
    return { ...base, sucursalId: sucursalHabitual(sucursales ?? [], ordenes, sucursalGuardada()) };
  });
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const elegirSucursal = (id: string) => { set('sucursalId', id); guardarSucursal(id); };
  const [items, setItems] = useState<any[]>([]);
  const [busca, setBusca] = useState(''); const [sug, setSug] = useState<any[]>([]);
  const [recibido, setRecibido] = useState<Record<string, string>>({});
  const [vencs, setVencs] = useState<Record<string, string>>({}); // vencimiento por sku al recibir → crea el lote
  // Remarcación por producto: la que quedó aprendida de la última entrada de ese
  // proveedor (y la del rubro como respaldo). Se propone en cada renglón para no
  // volver a pedirla cada vez que entra la misma mercadería; se puede editar, y
  // lo que se edite queda aprendido para la próxima.
  const [remarca, setRemarca] = useState<Record<string, { margenPct: number | null; margenRubro: number | null; ultimoCosto: number | null }>>({});
  const [margenPorSku, setMargenPorSku] = useState<Record<string, string>>({});
  // renglones donde el % editado pasa a ser el HABITUAL. Por defecto no: un %
  // distinto al de siempre es una promoción y vale solo para esta entrada.
  const [fijarSku, setFijarSku] = useState<Record<string, boolean>>({});
  // para preguntar antes de una conversión que deja el costo por el piso (6/10/2026)
  const { confirmar, pedirTexto, dialogo } = useConfirmar();

  const traerRemarcacion = useCallback(async (proveedorId: string, skus: string[]) => {
    const faltan = skus.filter((sku) => sku && !(sku in remarca));
    if (!faltan.length) return;
    try {
      const r = await fetch(`/api/compras?recurso=remarcacion&proveedorId=${encodeURIComponent(proveedorId ?? '')}&skus=${encodeURIComponent(faltan.join(','))}`);
      if (!r.ok) return;
      const d = await r.json();
      setRemarca((x) => ({ ...x, ...d }));
      // se propone la aprendida; si no hay, el casillero queda vacío y manda el rubro
      setMargenPorSku((m) => {
        const nuevo = { ...m };
        for (const [sku, v] of Object.entries(d as Record<string, any>)) {
          if (nuevo[sku] === undefined && v?.margenPct != null) nuevo[sku] = String(v.margenPct);
        }
        return nuevo;
      });
    } catch { /* si no se puede consultar, se usa el del rubro como siempre */ }
  }, [remarca]);

  // Al abrir "recibir" o "entrada directa", se consulta qué remarcación quedó
  // aprendida para esos productos con ese proveedor y se propone en cada
  // renglón. Es lo que evita tener que acordarse del porcentaje de memoria cada
  // vez que entra la misma mercadería.
  useEffect(() => {
    if (modal?.tipo === 'recibir') {
      const skus = (modal.oc?.items ?? []).map((it: any) => it.producto?.sku).filter(Boolean);
      traerRemarcacion(modal.oc?.proveedor_id ?? '', skus);
    }
  }, [modal, traerRemarcacion]);

  useEffect(() => {
    if (modal?.tipo !== 'entradaDirecta' || !items.length) return;
    traerRemarcacion(f.proveedorId ?? '', items.map((i: any) => i.sku).filter(Boolean));
  }, [modal, items, f.proveedorId, traerRemarcacion]);

  // lo aprendido es POR proveedor: si cambian de proveedor, se olvida lo propuesto
  useEffect(() => {
    if (modal?.tipo !== 'entradaDirecta') return;
    setRemarca({});
    setMargenPorSku({});
  }, [modal?.tipo, f.proveedorId]);

  // Debajo del casillero de %: dice cuál es el habitual, deja volver a él de un
  // toque, y ofrece fijar el nuevo si el cambio vino para quedarse.
  const AvisoMargen = ({ sku, habitualExterno, valor, poner }: { sku: string; habitualExterno?: number | null; valor?: any; poner?: (v: string) => void }) => {
    const info = remarca[sku];
    const habitual = habitualExterno !== undefined ? habitualExterno : info?.margenPct;
    if (habitual == null) return null;
    const puesto = valor !== undefined ? (valor === '' || valor == null ? '' : String(valor)) : (margenPorSku[sku] ?? '');
    const setear = poner ?? ((v: string) => setMargenPorSku((m) => ({ ...m, [sku]: v })));
    if (puesto === '' || Number(puesto) === Number(habitual)) {
      return <p className="mt-0.5 text-right text-xs text-tinta/60">habitual {habitual}%</p>;
    }
    return (
      <p className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-right text-xs">
        <button onClick={() => setear(String(habitual))} className={unir(ENLACE, 'text-tinta/70')}>
          volver al {habitual}%
        </button>
        <label className="inline-flex min-h-8 items-center gap-1 text-marca-hondo" title="Si no lo tildás, este % vale solo para esta entrada">
          <input type="checkbox" checked={!!fijarSku[sku]} onChange={(e) => setFijarSku((x) => ({ ...x, [sku]: e.target.checked }))} className="size-4 shrink-0 accent-marca" />
          dejarlo fijo
        </label>
      </p>
    );
  };

  // las que esperan la nota de crédito no se pueden pagar todavía
  const [facturasSel, setFacturasSel] = useState<string[]>(modal.prov?.facturas?.filter((x: any) => !x.esperaNc).map((x: any) => x.id) ?? []);
  // LA ORDEN DE PAGO LLEGA COMPLETA (3/12/2026): con lo anotado al cargar las facturas elegidas.
  // La forma, si todas dicen la misma; el día, el primero que se anotó. Todo se puede cambiar.
  const pagoSugerido = (() => {
    const elegidas = ((modal.prov?.facturas ?? []) as any[]).filter((x) => facturasSel.includes(x.id));
    const formas = [...new Set(elegidas.map((x) => x.formaPago).filter(Boolean))] as string[];
    const fechas = (elegidas.map((x) => x.fechaPago).filter(Boolean) as string[]).sort();
    return { forma: formas.length === 1 ? formas[0] : null, fecha: fechas[0] ?? null };
  })();
  const [importando, setImportando] = useState(false);
  const [importInfo, setImportInfo] = useState<{ conMatch: number; sinMatch: string[] } | null>(null);

  // --- entrada por foto: la IA lee la factura/remito y acá se revisa y confirma ---
  const [foto, setFoto] = useState<any>(null); // resultado de /api/entrada-foto
  const [fotoArchivo, setFotoArchivo] = useState<File | null>(null); // imagen ya comprimida (para re-leer)
  const [verOriginal, setVerOriginal] = useState(true); // mostrar el documento original al lado de lo leído
  const [fotoUrl, setFotoUrl] = useState<string | null>(null); // URL local del archivo, para el visor
  const [fotoEsPdf, setFotoEsPdf] = useState(false); // el visor usa iframe para PDF e <img> para fotos
  const [fotoRot, setFotoRot] = useState(0); // rotación del visor: 0/90/180/270
  const [fotoZoom, setFotoZoom] = useState(1); // zoom del visor
  const [fotoItems, setFotoItems] = useState<any[]>([]); // renglones editables
  // renglones del papel que no entregan ni cobran nada y no se cargan (18/11/2026, lib/lectura-compras.ts)
  const [renglonesSinNada, setRenglonesSinNada] = useState<string[]>([]);
  const [fotoImp, setFotoImp] = useState<any>({});
  // la factura editable (8/10/2026): cada cambio en la tabla, de la persona o
  // de la IA, con su hora; se puede deshacer y al registrar queda la constancia
  const [cambiosFactura, setCambiosFactura] = useState<CambioHecho[]>([]);
  // los cambios de ahora, para lo que corre solo un rato después (la memoria, las reglas al abrir)
  const cambiosVivos = useRef<CambioHecho[]>([]);
  cambiosVivos.current = cambiosFactura;
  // el proveedor con el que se abrió la factura en pantalla (el que reconoció el lector o el del borrador)
  const proveedorAlCargar = useRef('');
  const [marcados, setMarcados] = useState<number[]>([]); // renglones que acaba de tocar la IA
  const [leyendoFoto, setLeyendoFoto] = useState(false);
  const [segundosLeyendo, setSegundosLeyendo] = useState(0);
  const [avisoFoto, setAvisoFoto] = useState<string | null>(null); // foto chica (comprimida por WhatsApp)
  const [sumarIva, setSumarIva] = useState(true); // factura A: costo = neto + IVA
  // Percepciones adentro del costo: es la política de la casa. Se puede sacar
  // para una factura puntual (por ejemplo si esa percepción se va a usar).
  const [percepcionesAlCosto, setPercepcionesAlCosto] = useState(true);
  // Prorrateo de regalos entre el grupo de la promo: decisión del DUEÑO, con
  // su PIN, por factura. Sin autorizar, el regalo solo abarata a su producto.
  const [prorrateoAut, setProrrateoAut] = useState<{ nombre: string } | null>(null);
  const [pinProrrateo, setPinProrrateo] = useState('');
  const [errorProrrateo, setErrorProrrateo] = useState('');
  const [pagada, setPagada] = useState(false);
  // true = la mercadería ya ingresó por Recepción (pistola): solo se registra la
  // factura con sus renglones y va a la bandeja de conciliación, SIN mover stock
  const [soloFactura, setSoloFactura] = useState(false);
  // la persona miró contra el papel los renglones que no cierran y los deja así
  const [sinCierreRevisado, setSinCierreRevisado] = useState(false);
  // la diferencia de la cuenta de la factura que aceptó una persona (o el chat en su nombre), con su motivo
  const [diferenciaAceptada, setDiferenciaAceptada] = useState<{ monto: number; motivo: string } | null>(null);
  // lo que el control antes de registrar avisó y una persona dijo «está bien» (por el texto: si cambian los números, se vuelve a preguntar)
  const [revisionOk, setRevisionOk] = useState<string[]>([]);
  // Lo que entró a $0 de este proveedor y espera precio (10/10/2026): el
  // renglón que coincide le pone el costo a esa entrada y no suma stock.
  // soloPrecio[sku] === false = el usuario lo destildó y entra como compra normal.
  const [precioCero, setPrecioCero] = useState<PendientePrecioCero[]>([]);
  const [soloPrecio, setSoloPrecio] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setPrecioCero([]);
    setSoloPrecio({});
    if (modal?.tipo !== 'entradaFoto' || !f.proveedorId) return;
    let vigente = true;
    fetch(`/api/compras?recurso=precio-cero&proveedorId=${encodeURIComponent(f.proveedorId)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (vigente) setPrecioCero(Array.isArray(d) ? d : []); })
      .catch(() => { /* sin el dato, la factura entra como siempre */ });
    return () => { vigente = false; };
  }, [modal?.tipo, f.proveedorId]);
  // COMPRA EVENTUAL (18/11/2026, Leandro: «no tenemos Coca-Cola, no la conseguimos por ningún
  // lado, salimos a buscarla, la compramos desesperados a un precio más caro […] un recuadrito
  // que diga compra eventual, cuando es por primera vez ese proveedor»). Si se tilda, la
  // mercadería entra y la factura se paga, pero no cambia el costo ni el precio de venta.
  const [primeraVezProveedor, setPrimeraVezProveedor] = useState(false);
  const [compraEventual, setCompraEventual] = useState(false);
  useEffect(() => {
    setPrimeraVezProveedor(false); setCompraEventual(false);
    if (modal?.tipo !== 'entradaFoto' || !f.proveedorId) return;
    let vigente = true;
    fetch(`/api/compras?recurso=primera-compra&proveedorId=${encodeURIComponent(f.proveedorId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vigente) setPrimeraVezProveedor(!!d?.primeraVez); })
      .catch(() => { /* sin el dato, no se ofrece: la factura entra como siempre */ });
    return () => { vigente = false; };
  }, [modal?.tipo, f.proveedorId]);
  // ¿ESTA FACTURA YA ESTÁ REGISTRADA? (20/11/2026, Leandro: «tenemos que poder modificar
  // una factura ya hecha y que nos damos cuenta que tiene un error»). Juan Pablo registró
  // Umami 0006-00070233 y a los 2 minutos volvió acá a cambiar las cajas de 6 por 4: no se
  // podía registrar dos veces. Ahora se avisa y el botón la CORRIGE con lo que dice esta carga.
  const [registrada, setRegistrada] = useState<null | { id: string; numero: string; creadoEn: string; cargadaPor: string | null; monto: number; corregible: boolean; motivo: string | null }>(null);
  const numeroLeido = foto?.comprobante?.numero ?? null;
  const esFacturaLeida = !!foto?.comprobante?.tipo?.startsWith('factura');
  useEffect(() => {
    setRegistrada(null);
    if (modal?.tipo !== 'entradaFoto' || !f.proveedorId || !numeroLeido || !esFacturaLeida) return;
    let vigente = true;
    const t = setTimeout(() => {
      fetch(`/api/compras?recurso=factura-registrada&proveedorId=${encodeURIComponent(f.proveedorId)}&numero=${encodeURIComponent(numeroLeido)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (vigente) setRegistrada(d?.registrada ?? null); })
        .catch(() => { /* sin el dato, se registra como siempre (y la API frena la repetida) */ });
    }, 400);
    return () => { vigente = false; clearTimeout(t); };
  }, [modal?.tipo, f.proveedorId, numeroLeido, esFacturaLeida]);
  // LOS REMITOS DE ESTE PROVEEDOR QUE ESPERAN SU FACTURA (10/11/2026): si esta
  // factura es la de uno de ellos, la mercadería ya entró con el remito y se
  // carga solo la factura, conciliada (lib/remito-factura.ts).
  // Y LO QUE SE RECIBIÓ con foto o escaneando (1/12/2026, Leandro: «la conciliacion que sea en
  // la misma carga de la factura»): no sumó al stock; se compara y se cierra con esta factura.
  const [remitosEsperando, setRemitosEsperando] = useState<{ remitos: RemitoEsperando[]; recepciones: RecepcionEsperando[] }>({ remitos: [], recepciones: [] });
  const [remitoNoEs, setRemitoNoEs] = useState<string | null>(null);
  const [recepcionesElegidas, setRecepcionesElegidas] = useState<string[]>([]);
  const [esperandoVez, setEsperandoVez] = useState(0);
  useEffect(() => { setRemitosEsperando({ remitos: [], recepciones: [] }); setRemitoNoEs(null); setRecepcionesElegidas([]); }, [modal?.tipo, f.proveedorId, foto?.lecturaId]);
  useEffect(() => {
    if (modal?.tipo !== 'entradaFoto' || !f.proveedorId) return;
    let vigente = true;
    const q = new URLSearchParams({ recurso: 'remitos-esperando', proveedorId: f.proveedorId, numero: numeroLeido ?? '', archivo: foto?.archivoUrl ?? '' });
    // con el número escrito a mano, se espera a que termine de escribirlo
    const t = setTimeout(() => {
      fetch(`/api/compras?${q}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (vigente && d && Array.isArray(d.remitos)) setRemitosEsperando({ remitos: d.remitos, recepciones: Array.isArray(d.recepciones) ? d.recepciones : [] }); })
        .catch(() => { /* sin el dato, la factura entra como siempre */ });
    }, 300);
    return () => { vigente = false; clearTimeout(t); };
  }, [modal?.tipo, f.proveedorId, foto?.lecturaId, foto?.archivoUrl, numeroLeido, esperandoVez]);
  // buscador por renglón para vincular un producto (índice de fila + texto + resultados)
  const [vinculaIdx, setVinculaIdx] = useState<number | null>(null);
  // Renglón al que administración le está cargando los kilos a mano (ver pasarAPesoManual)
  const [pesoEdit, setPesoEdit] = useState<{ idx: number; kg: string; marcarCatalogo: boolean; enCatalogo: boolean | null } | null>(null);
  // Renglón al que administración le indica cuántas unidades trae cada bulto
  const [bultoEdit, setBultoEdit] = useState<{ idx: number; unidades: string } | null>(null);
  const [avisoCatalogo, setAvisoCatalogo] = useState<{ idx: number; texto: string; error?: boolean } | null>(null);
  const [vinculaBusca, setVinculaBusca] = useState('');
  const [vinculaSug, setVinculaSug] = useState<any[]>([]);
  // POR CÓDIGO DE BARRAS (9/11/2026, Leandro: «que se pueda cargar y vincular
  // por el código de barras también ahí»): la pistola escribe el código y da
  // Enter, o la cámara del celular lo lee. Si el código es de un producto, se
  // vincula solo; si no está en el catálogo, se recuerda y queda guardado en el
  // producto que se elija a mano (o en el alta), así la próxima vez lo encuentra.
  const [camaraPara, setCamaraPara] = useState<null | { idx: number; para: 'vincular' | 'alta' }>(null);
  const [codigoSinProducto, setCodigoSinProducto] = useState<string | null>(null);
  const [avisoCodigo, setAvisoCodigo] = useState('');
  // PASAR LOS PRODUCTOS POR LA PISTOLA (10/11/2026, Leandro: «que en la carga de
  // factura se pueda pasar el código de barra»): sin abrir cada renglón. El
  // código trae el producto exacto; si ya hay un renglón con ese producto, queda
  // marcado como escaneado; si no, se elige a qué renglón va y se vincula. Así
  // un vínculo adivinado por el nombre (Jorgito → Cachafaz, 9/11) no pasa.
  const [codigoPasado, setCodigoPasado] = useState('');
  const [escaneados, setEscaneados] = useState<number[]>([]);
  const [aUbicar, setAUbicar] = useState<null | { codigo: string; producto: any | null }>(null);
  const [avisoPasado, setAvisoPasado] = useState<{ tono: 'ok' | 'atencion'; texto: string } | null>(null);
  const [camaraPasar, setCamaraPasar] = useState(false);

  // Primera lectura: comprime la foto en el navegador (las de celular pesan
  // 10-20 MB) y la guarda por si hay que volver a leerla con aclaraciones. El PDF
  // va tal cual.
  async function leerFoto(archivo: File) {
    setAvisoFoto(await avisoSiEsChica(archivo));
    const listo = await prepararComprobante(archivo);
    setFotoArchivo(listo);
    await enviarComprobante(listo, '');
  }

  // Segunda pasada: la misma imagen + lo que el operador aclaró sobre las dudas.
  async function reLeerConAclaraciones(dicho?: string) {
    const aclaraciones = String(dicho ?? '').trim();
    if (fotoArchivo) { await enviarComprobante(fotoArchivo, aclaraciones); return; }
    // abierta desde la bandeja: el original está en el servidor, no se vuelve a subir
    if (!foto?.lecturaId) return;
    setLeyendoFoto(true); setSegundosLeyendo(0);
    try {
      const r = await fetch('/api/entrada-foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'releer', id: foto.lecturaId, aclaraciones }) });
      const enc = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(enc.message ?? 'No se pudo volver a leer');
      const d = await esperarLectura(enc.lecturaId);
      cargarLecturaEnPantalla({ ...d, lecturaId: enc.lecturaId });
    } catch (e) { setFoto({ error: e instanceof Error ? e.message : 'Error al leer' }); }
    setLeyendoFoto(false);
  }

  // Espera una lectura en segundo plano preguntando cada 3 s (con el contador).
  async function esperarLectura(lecturaId: string): Promise<any> {
    const desde = Date.now();
    for (;;) {
      await new Promise((res) => setTimeout(res, 3000));
      const p = await fetch(`/api/entrada-foto?id=${encodeURIComponent(lecturaId)}`, { cache: 'no-store' });
      const e = await p.json().catch(() => ({ estado: 'procesando' }));
      if (e.estado === 'listo') return e;
      if (e.estado === 'error') throw new Error(e.message ?? 'No se pudo leer el comprobante');
      setSegundosLeyendo(Math.round((Date.now() - desde) / 1000));
      if (Date.now() - desde > 12 * 60_000) throw new Error('La lectura tardó demasiado. Probá de nuevo con la misma foto.');
    }
  }

  // Lo leído (de una foto recién subida o de la bandeja) pasa a la pantalla.
  function cargarLecturaEnPantalla(d: any) {
      // a mano (19/11/2026): el tipo, el número y la fecha escritos en la pantalla vuelven con lo guardado
      const comprobanteLeido = d.comprobante ?? null;
      if (d.aMano && d.borrador?.form?.comprobante && typeof d.borrador.form.comprobante === 'object') {
        d = { ...d, comprobante: { ...(d.comprobante ?? {}), ...d.borrador.form.comprobante } };
      }
      setConfirmarAMano(false);
      setFoto(d);
      setF((x: any) => ({
        ...x,
        proveedorId: d.proveedor?.match?.id ?? '',
        numeroRemito: d.comprobante?.numero ?? '',
      }));
      setFotoImp({ ...(d.impuestos ?? {}) });
      setCambiosFactura([]);
      setMarcados([]);
      // "Sumar IVA" (solo relevante como fallback cuando no hay pie): arranca en ON
      // únicamente si los renglones parecen NETOS (su suma ≈ el neto gravado), el IVA
      // no es sospechoso y no es régimen especial. En cigarrillos → OFF.
      const sumaLineas = (d.items ?? []).reduce((s: number, i: any) => s + (Number(i.cantidad) || 1) * (Number(i.precio) || 0), 0);
      const netoLeido = d.impuestos?.neto != null ? Number(d.impuestos.neto) : null;
      const ivaLeido = d.impuestos?.iva != null ? Number(d.impuestos.iva) : null;
      const alicEf = netoLeido && netoLeido > 0 && ivaLeido != null ? ivaLeido / netoLeido : null;
      const escala = netoLeido && netoLeido > 0 ? netoLeido : (sumaLineas || 1);
      const dNeto = netoLeido != null ? Math.abs(sumaLineas - netoLeido) / escala : Infinity;
      const ivaSospechoso = alicEf != null && (alicEf < 0.18 || alicEf > 0.23) && !(alicEf >= 0.095 && alicEf <= 0.115);
      setSumarIva(d.comprobante?.tipo === 'factura_a' && dNeto <= 0.01 && !ivaSospechoso && !d.regimenEspecial);
      const deContado = /contado/i.test(d.comprobante?.condicionVenta ?? '');
      setPagada(deContado);
      // fecha y forma de pago (3/12/2026): una factura recién leída arranca sin ellas; la de
      // contado, con la fecha de hoy (se ve y se corrige). El borrador, si hay, las pisa después.
      setF((x: any) => ({ ...x, fechaPago: deContado ? hoyBuenosAires() : '', formaPago: '' }));
      // lo que el papel no entrega ni cobra no es un renglón (18/11/2026, Nini: «Promocion 0145993» en cero)
      const { renglones: leidos, sinNada } = separarRenglonesSinNada(d.items ?? []);
      setRenglonesSinNada(sinNada.map((i: any) => String(i.descripcion ?? '')));
      const filasDelPapel = leidos.map((i: any) => {
        const sugerido = i.match?.sugerido === true;
        // La interpretación del renglón —bulto, bonificación, peso, corrección
        // de cantidad, descuento— la decide el servidor en UNA función con la
        // precedencia explícita y probada (interpretarRenglon). Acá solo se
        // dibuja. Recalcular en el panel fue la fuente de los últimos bugs:
        // cinco reglas sueltas que se pisaban entre sí.
        const r = i.interpretado ?? {};
        const cantidad = r.cantidad ?? i.cantidad ?? '';
        const porPeso = !!r.porPeso;
        // Factura por unidad suelta y la casa stockea el envase (Ferrero T12): el
        // servidor ya dividió la cantidad; el precio pasa a ser el del envase
        const envase = r.decision === 'unidades_a_envase' && Number(r.cantidadOriginal) > 0 && cantidad > 0
          ? Math.round(Number(r.cantidadOriginal) / cantidad) : null;
        const cantidadCorregida = envase ? null : (r.cantidadOriginal ?? null);
        const bultoConsumido = r.bultoConsumido ?? null;
        return {
          descripcion: i.descripcion,
          cantidad,
          cantidadCorregida,
          bultoConsumido,
          porPeso,
          kg: i.kg ?? null,
          precio: envase && Number(r.precioPropuesto) > 0 ? Number(r.precioPropuesto) : i.precio ?? '',
          envaseAplicado: envase,
          sku: i.match?.sku ?? '',
          // el producto con el que el lector midió el costo (razonBulto): si después se cambia, esa prueba ya no vale (19/11/2026)
          skuLeido: i.match?.sku ?? '',
          nombre: i.match?.nombre ?? null,
          variacionPct: i.match?.variacionPct ?? null,
          sugerido, // la IA lo propuso: hay que confirmar antes de incluir
          // en cuántos comprobantes de este proveedor ya se registró este texto con este producto (17/11/2026)
          vinculoRegistrado: Number(i.match?.registradoAsi) > 0 && i.match?.sku ? { sku: String(i.match.sku), veces: Number(i.match.registradoAsi) } : null,
          motivoIa: i.match?.motivo ?? null,
          // por qué NO se vinculó: medida distinta a la del producto parecido
          avisoMedida: i.avisoMedida ?? null,
          // remarcación: la guardada de la última compra; vacío ('') = hereda del rubro
          margenPct: i.match?.margenPct != null ? i.match.margenPct : '',
          codigo: i.codigo ?? null,
          // Lo que resuelve el lector en código: unidades por bulto, bonificación
          // y si el renglón es una rebaja en vez de mercadería. Este mapeo arma un
          // objeto nuevo, así que un campo que no se copie acá no existe para la
          // pantalla por más que la API lo mande.
          unidadesPorBulto: r.unidadesPorBulto ?? null,
          // El «×N» que el lector NO aplicó porque la evidencia probó que la
          // cantidad ya está en la unidad de stock (o que el producto es la
          // caja), con su porqué; y, si quedó pendiente, qué sugiere la
          // evidencia (6/10/2026: los Doritos de Mapaca).
          bultoDescartado: Number(r.bultoDescartado) > 1 ? Number(r.bultoDescartado) : null,
          bultoDescartadoComo: Number(r.bultoDescartado) > 1 ? (r.razonBulto?.sugerencia === 'caja' ? 'caja' : 'unidades') : null,
          bultoAuto: Number(r.bultoDescartado) > 1,
          razonBulto: r.razonBulto ?? null,
          // de dónde salió el «×N»: la tarjeta dice "la descripción dice ×14"
          // solo si la descripción lo dice (6/10/2026)
          bultoOrigen: i.bultoOrigen ?? null,
          // la del papel, o la que el servidor dedujo del importe (columna "Dto" no leída)
          bonificacionPct: r.bonificacionPct ?? i.bonificacionPct ?? null,
          // la otra lectura que también cierra: «20 con 10 %» o «18 sin descuento».
          // Gana el descuento (es sobre el precio); esta queda a la vista (3/11/2026)
          cantidadAlternativa: Number(r.cantidadAlternativa) > 0 ? Number(r.cantidadAlternativa) : null,
          // si la lectura tomó el importe CON IVA, se usa el neto que dedujo el servidor
          importe: r.importeNeto ?? i.importe ?? null,
          importeConIvaLeido: r.importeNeto != null ? i.importe : null,
          // cigarrillos (5/11/2026): el precio y el importe son los del papel, con
          // el IVA y el interno adentro. Aparte: el interno del renglón, el neto
          // por unidad y qué parte del precio es neto (para controlar el pie)
          internosDelPapel: Number(i.internosDelPapel) > 0 ? Number(i.internosDelPapel) : null,
          netoDelPapel: Number(i.netoDelPapel) > 0 ? Number(i.netoDelPapel) : null,
          fraccionNeta: Number(i.fraccionNeta) > 0 && Number(i.fraccionNeta) <= 1 ? Number(i.fraccionNeta) : null,
          esDescuento: !!i.esDescuento,
          // mercadería que vuelve al proveedor: sale del stock (3/11/2026)
          esDevolucion: !!i.esDevolucion,
          // volvió en la entrega y lo dice una anotación a mano: está facturado,
          // pero no entra al stock (4/11/2026, la mortadela de Las Dinas)
          devueltoAMano: !!i.devueltoAMano,
          // llegó una parte: las unidades que entraron según la nota a mano
          recibidoAMano: Number(i.recibidoAMano) > 0 ? Number(i.recibidoAMano) : null,
          descuentoPct: i.descuentoPct ?? null,
          puedePorPeso: !!i.puedePorPeso,
          // la alícuota impresa, o la que prueba un importe leído con IVA adentro
          alicuotaIva: i.alicuotaIva ?? r.alicuotaDeducida ?? null,
          alicuotaCatalogo: i.match?.alicuotaCatalogo ?? null,
          costoCatalogo: i.match?.costoActual ?? null,
          precioActual: i.match?.precioActual ?? null,
          alicuotaElegida: null,
          bultoAplicado: null,
          // las sugerencias de IA NO se incluyen hasta que el operador confirme "¿es este?"
          // y una rebaja no se incluye NUNCA: no es mercadería. En una
          // devolución, «incluir» quiere decir «restar del stock».
          incluir: !i.esDescuento && !i.devueltoAMano && !!i.match && !sugerido,
          // la factura editable: lo que dice el papel, tal cual (la devolución
          // no se cuadra como mercadería que entra)
          papel: i.esDescuento || i.esDevolucion || porPeso ? null : papelDeLectura({ ...i, unidadesDelCatalogo: i.unidadesDelCatalogo ?? null }),
        };
      }).map((x: any) => (
        // la bonificación que el papel informa pero que ya está en el precio no se
        // descuenta otra vez: queda como dato a la vista (22/10/2026)
        x.papel?.descIncluido ? { ...x, bonificacionPct: null, bonifIncluidaPct: x.papel.descIncluido } : x
      ));
      const filas = filasDelPapel;
      // LA FACTURA A MEDIO CARGAR (3/11/2026): lo que leyó el sistema queda como
      // punto de partida; si alguien ya la había trabajado, encima van sus
      // cambios (los guarda el efecto de abajo, solos, mientras se edita)
      const pieLeido = { ...(d.impuestos ?? {}) };
      // la sucursal con la que arrancó la pantalla no cuenta como cambio de la persona
      fotoOriginal.current = { items: filas, pie: pieLeido, form: { proveedorId: d.proveedor?.match?.id ?? '', numeroRemito: comprobanteLeido?.numero ?? '', sucursalId: f.sucursalId ?? '' }, comprobante: comprobanteLeido };
      const b = d.borrador && !borradorVacio(d.borrador) ? d.borrador : null;
      proveedorAlCargar.current = String((b?.form && typeof b.form === 'object' && 'proveedorId' in b.form ? b.form.proveedorId : d.proveedor?.match?.id) ?? '');
      if (b) {
        const r = aplicarBorrador(filas, pieLeido, b);
        setFotoItems(conRegalosJuntos(r.filas, b));
        setFotoImp(r.pie);
        setCambiosFactura(Array.isArray(b.cambios) ? b.cambios : []);
        if (b.form && typeof b.form === 'object') {
          const { comprobante: _comprobante, ...form } = b.form as Record<string, unknown>;
          setF((x: any) => ({ ...x, ...form }));
        }
        setBorradorRecuperado({ aplicados: r.aplicados, descartados: r.descartados, en: b.en ?? null, por: b.por ?? null });
        ultimoBorrador.current = JSON.stringify(b.renglones ?? []) + JSON.stringify(b.pie ?? {}) + JSON.stringify(b.form ?? {}) + JSON.stringify(b.cambios ?? []) + JSON.stringify(b.agregados ?? []);
      } else {
        setFotoItems(conRegalosJuntos(filas, null));
        setBorradorRecuperado(null);
        ultimoBorrador.current = '';
      }
  }

  // LO SIN CARGO ENTRA JUNTO CON LO QUE SE PAGA (21/11/2026, Ferrero de Distri-Sur:
  // «sumamos el renglón bonificado que trae 12 + el que trae 60 = 72, lo dividimos en
  // cajas de 12»). Lo que leyó el sistema queda como vino (es la base del borrador);
  // al abrir, encima de lo que ya hizo la persona, cada renglón sin cargo y su
  // «Descuento» se suman al pago del mismo artículo (ver juntarRegalos). El juntado
  // queda en el borrador como cualquier cambio: al volver a abrir ya está hecho. No se
  // junta lo que la persona separó («Separar») ni los renglones cuya cuenta ya tocó.
  const conRegalosJuntos = (filas: any[], b: any) => regalosAlAbrir(filas, b, atribuirDescuentos(filas).destinos, esRenglonDescuento);

  // Lo que cambió la persona se guarda solo, 1,5 s después del último cambio
  // (3/11/2026): al recargar o abrir la factura desde la bandeja, se recupera.
  const fotoOriginal = useRef<{ items: any[]; pie: any; form: any; comprobante?: any } | null>(null);
  const ultimoBorrador = useRef('');
  const [borradorRecuperado, setBorradorRecuperado] = useState<{ aplicados: number; descartados: number; en: string | null; por: string | null } | null>(null);
  useEffect(() => {
    const id = foto?.lecturaId;
    const o = fotoOriginal.current;
    if (!id || !o || foto?.error) return;
    const t = setTimeout(() => {
      const b = borradorDe(o.items, fotoItems, o.pie, fotoImp ?? {}, cambiosFactura);
      const form: Record<string, unknown> = {};
      for (const k of ['proveedorId', 'numeroRemito', 'sucursalId', 'margenPct', 'fechaPago', 'formaPago'] as const) {
        if ((f?.[k] ?? '') !== (o.form?.[k] ?? '')) form[k] = f?.[k] ?? '';
      }
      // a mano: el tipo, el número y la fecha los escribe la persona (19/11/2026)
      if (foto?.aMano && JSON.stringify(foto.comprobante ?? null) !== JSON.stringify(o.comprobante ?? null)) form.comprobante = foto.comprobante ?? null;
      const clave = JSON.stringify(b.renglones) + JSON.stringify(b.pie) + JSON.stringify(form) + JSON.stringify(b.cambios) + JSON.stringify(b.agregados ?? []);
      if (clave === ultimoBorrador.current) return;
      // nada cambiado y nada guardado antes: no hay qué mandar
      if (!ultimoBorrador.current && borradorVacio(b) && !Object.keys(form).length) return;
      ultimoBorrador.current = clave;
      fetch('/api/entrada-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'borrador', id, borrador: borradorVacio(b) && !Object.keys(form).length ? null : { ...b, form } }),
      }).catch(() => { ultimoBorrador.current = ''; });
    }, 1500);
    return () => clearTimeout(t);
  }, [fotoItems, fotoImp, cambiosFactura, f?.proveedorId, f?.numeroRemito, f?.sucursalId, f?.margenPct, f?.fechaPago, f?.formaPago, foto?.lecturaId, foto?.error, foto?.comprobante]); // eslint-disable-line react-hooks/exhaustive-deps
  // la factura que se está cargando queda anotada en esta compu: si se sale sin cerrarla
  // (otra pantalla, recargar, se corta la luz), al volver a Compras se reabre sola (26/11/2026)
  useEffect(() => {
    if (modal?.tipo === 'entradaFoto' && foto?.lecturaId && !foto?.error) guardarBorrador(BORRADOR_FACTURA_PROVEEDOR, { lecturaId: foto.lecturaId });
  }, [modal?.tipo, foto?.lecturaId, foto?.error]);
  // «Empezar de cero»: vuelve a lo que leyó el sistema (el guardado se borra solo)
  const descartarBorrador = () => {
    const o = fotoOriginal.current;
    if (!o) return;
    // de cero es como recién leída: lo sin cargo, junto con lo pago
    setFotoItems(conRegalosJuntos(o.items, null));
    setFotoImp(o.pie);
    setCambiosFactura([]);
    setF((x: any) => ({ ...x, ...o.form }));
    if (foto?.aMano) setFoto((x: any) => (x ? { ...x, comprobante: o.comprobante ?? null } : x));
    setBorradorRecuperado(null);
  };

  // Foto chica (≤1300 px): casi siempre vino comprimida por WhatsApp. Al modelo
  // le cuesta el doble leerla —y es donde cruza filas—: mejor avisar.
  async function avisoSiEsChica(archivo: File): Promise<string | null> {
    if (!/^image\//.test(archivo.type)) return null;
    try {
      const bmp = await createImageBitmap(archivo);
      const lado = Math.max(bmp.width, bmp.height);
      bmp.close?.();
      if (lado <= 1300) return `Esta foto es chica (${lado} px): seguramente vino comprimida por WhatsApp. Sacala con la cámara desde el panel, o mandala por WhatsApp como documento: se lee más rápido y con menos errores.`;
    } catch { /* HEIC u otros que el navegador no decodifica: sin aviso */ }
    return null;
  }

  // Varias fotos a la vez: cada una entra a su carril y la pantalla queda libre.
  async function leerVarias(archivos: File[]) {
    setLeyendoFoto(true);
    let ok = 0; const errores: string[] = [];
    for (const a of archivos.slice(0, 5)) {
      try {
        const listo = await prepararComprobante(a);
        const fd = new FormData(); fd.append('archivo', listo, a.name);
        const r = await fetch('/api/entrada-foto', { method: 'POST', body: fd });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message ?? 'No se pudo cargar');
        ok++;
      } catch (e) { errores.push(`${a.name}: ${e instanceof Error ? e.message : 'error'}`); }
    }
    setLeyendoFoto(false);
    onLecturasEncoladas?.(`${cuantos(ok, 'factura')} en lectura. Podés seguir trabajando: cuando estén listas aparecen en la bandeja de lectura.${errores.length ? ` No se pudo cargar: ${errores.join(', ')}.` : ''}`);
    setModal(null);
  }

  // Abrir desde la bandeja: el workspace manda el id; acá se carga la lectura.
  async function abrirDesdeBandeja(id: string) {
    const r = await fetch(`/api/entrada-foto?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.estado !== 'listo') { setFoto({ error: d.message ?? 'Esa lectura todavía no está lista' }); return; }
    setFotoArchivo(null); setFotoUrl(null); setAvisoFoto(null);
    cargarLecturaEnPantalla({ ...d, lecturaId: id });
    fetch('/api/entrada-foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'abrir', id }) }).catch(() => {});
    // el original está en el servidor: se muestra al lado, como cuando la foto se acaba de subir
    fetch(`/api/entrada-foto?original=${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((o) => { if (o?.url) { setFotoUrl(o.url); setFotoEsPdf(!!o.esPdf); setVerOriginal(true); setFotoRot(0); setFotoZoom(1); } })
      .catch(() => {});
  }
  useEffect(() => { if (modal?.tipo === 'entradaFoto' && modal?.lecturaId) abrirDesdeBandeja(modal.lecturaId); }, [modal?.lecturaId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function enviarComprobante(listo: File, aclara: string) {
    setLeyendoFoto(true);
    setSegundosLeyendo(0);
    // la autorización del dueño es POR FACTURA: no puede arrastrarse a la próxima
    setProrrateoAut(null);
    setPinProrrateo('');
    setErrorProrrateo('');
    try {
      const fd = new FormData();
      fd.append('archivo', listo);
      if (aclara.trim()) fd.append('aclaraciones', aclara.trim());
      // La lectura corre en segundo plano: el POST devuelve un id al instante y
      // acá se pregunta por el resultado hasta que está. Antes se esperaba la
      // respuesta del tirón y una factura grande (4-5 min) moría con "upstream
      // error" del gateway, con la lectura ya terminada del lado del servidor.
      const r = await fetch('/api/entrada-foto', { method: 'POST', body: fd });
      const encolado = await r.json();
      if (!r.ok) throw new Error(encolado.message ?? 'No se pudo leer el comprobante');
      const lecturaId = encolado.lecturaId;
      const d: any = lecturaId ? await esperarLectura(lecturaId) : encolado;
      cargarLecturaEnPantalla({ ...d, lecturaId });
    } catch (e) {
      setFoto({ error: e instanceof Error ? e.message : 'Error al leer' });
    }
    setLeyendoFoto(false);
  }

  // LA FACTURA A MANO (19/11/2026, Leandro: «carga manual opcional de facturas
  // para cuando no reconoce items»). Una lectura que no lee nadie: se abre en
  // esta misma pantalla, sin renglones, y los renglones los escribe la persona.
  // De cero (con o sin la foto/PDF como original) o desde la factura abierta,
  // que conserva proveedor, número, fecha, impuestos y original.
  const [aManoAbriendo, setAManoAbriendo] = useState(false);
  const [aManoError, setAManoError] = useState('');
  const [confirmarAMano, setConfirmarAMano] = useState(false);
  async function empezarAMano(o: { archivo?: File | null; desdeLaAbierta?: boolean } = {}) {
    setAManoAbriendo(true); setAManoError('');
    try {
      const desde = o.desdeLaAbierta ? foto?.lecturaId ?? null : null;
      let r: Response;
      // de cero y sin archivo: que no quede a la vista el original de otra factura
      if (!o.archivo && !desde) { setFotoArchivo(null); setFotoUrl(null); }
      if (o.archivo) {
        // el de una lectura que falló ya está achicado: no se vuelve a comprimir
        const listo = o.archivo === fotoArchivo ? o.archivo : await prepararComprobante(o.archivo);
        const fd = new FormData();
        fd.append('aMano', '1');
        fd.append('archivo', listo, o.archivo.name);
        if (desde) fd.append('desdeLecturaId', desde);
        if (f.proveedorId) fd.append('proveedorId', f.proveedorId);
        r = await fetch('/api/entrada-foto', { method: 'POST', body: fd });
        if (r.ok) setFotoArchivo(listo);
      } else {
        r = await fetch('/api/entrada-foto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accion: 'aMano',
            desdeLecturaId: desde || undefined,
            proveedorId: f.proveedorId || undefined,
            // desde la abierta: el pie con lo que la persona ya corrigió
            ...(desde ? { impuestos: fotoImp ?? {} } : {}),
          }),
        });
      }
      const enc = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(enc.message ?? 'No se pudo empezar la carga a mano');
      const p = await fetch(`/api/entrada-foto?id=${encodeURIComponent(enc.lecturaId)}`, { cache: 'no-store' });
      const d = await p.json().catch(() => ({}));
      if (!p.ok || d.estado !== 'listo') throw new Error(d.message ?? 'No se pudo abrir la carga a mano');
      setConfirmarAMano(false);
      cargarLecturaEnPantalla({ ...d, lecturaId: enc.lecturaId });
      fetch('/api/entrada-foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'abrir', id: enc.lecturaId }) }).catch(() => {});
    } catch (e) {
      setAManoError(e instanceof Error ? e.message : 'No se pudo empezar la carga a mano');
    }
    setAManoAbriendo(false);
  }
  // el número, el tipo y la fecha de una factura a mano se escriben acá (en una leída, los dice el papel)
  const cambiarComprobante = (campo: 'tipo' | 'numero' | 'fecha', valor: string) => {
    setFoto((x: any) => (x ? { ...x, comprobante: { ...(x.comprobante ?? {}), [campo]: valor || null } } : x));
    if (campo === 'numero') set('numeroRemito', valor);
  };

  // --- Costeo por PRORRATEO re-anclado a la mercadería (spec contable) ---
  // El costo unitario reparte el valor de la mercadería (neto + IVA + internos, SIN
  // percepciones) entre los renglones en proporción a su PRE.UNIT. Así se limpia la
  // percepción IIBB embebida (cigarrillos) y desaparece el ×1,21 a ciegas. En una
  // factura A normal con precios netos el factor da 1,21 (suma IVA), y sin pie
  // (remito) cae al fallback del checkbox "Sumar IVA".
  const numImp = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

  // Muchos renglones vienen POR BULTO: "CORONA 355 X 24B", cantidad 84, precio
  // $55.000. Si eso entra tal cual contra el producto suelto, quedan 84
  // unidades a $55.000 en vez de 2.016 a $2.292 — y ese costo pasa derecho al
  // precio de venta. La conversión NO se hace sola: el renglón podría estar
  // vinculado al bulto y ahí multiplicar sería el error al revés.
  //
  // Y el «×N» tampoco quiere decir que la cantidad sean cajas (6/10/2026): los
  // 28 Doritos de Mapaca ya eran unidades. Por eso hay tres salidas —ya vienen
  // en unidades, multiplicar ×N, dejar en cajas— y la cuenta de cada una está
  // en app/lib/bultos-compras.ts, con tests.
  type RenglonFoto = Record<string, unknown>;
  const cambiarRenglon = (idx: number, f: (x: RenglonFoto) => RenglonFoto) =>
    setFotoItems((xs) => xs.map((x, j) => (j === idx ? f(x) : x)));
  const pasarAUnidad = async (idx: number) => {
    // Nada frenaba convertir un renglón que ya estaba en unidades: el total, el
    // IVA y el techo de mercadería dan igual, y el producto quedaba con el
    // costo dividido por N. Si la cuenta deja el costo por el piso contra el
    // catálogo, se pregunta (no se bloquea).
    const x = itemsCalc[idx];
    const n = Math.round(numImp(x?.unidadesPorBulto));
    if (x && conversionBajaDeMas(costoFinal(x, idx), n, x.costoCatalogo)) {
      const cantidadPapel = numImp(x.cantidad);
      const seguro = await confirmar({
        titulo: cantidadPapel === 1 ? `¿El 1 del papel es una caja de ${n}?` : `¿Los ${cantidadPapel.toLocaleString('es-AR')} del papel son cajas de ${n}?`,
        texto: `Al multiplicar por ${n}, el costo baja de ${pesos(costoFinal(x, idx))} a ${pesos(costoFinal(x, idx) / n)} por unidad, y el producto en el catálogo cuesta ${pesos(numImp(x.costoCatalogo))}. Si ya vienen en unidades, cancelá y tocá «Ya vienen en unidades».`,
        textoConfirmar: `Sí, multiplicar ×${n}`,
        textoCancelar: 'Cancelar',
      });
      if (!seguro) return;
    }
    cambiarRenglon(idx, pasarAUnidades);
  };
  const volverABulto = (idx: number) => cambiarRenglon(idx, volverABultoRenglon);
  const marcarYaEnUnidades = (idx: number) => cambiarRenglon(idx, yaEnUnidades);
  const marcarEnCajas = (idx: number) => cambiarRenglon(idx, dejarEnCajas);
  const deshacerBultoDescartado = (idx: number) => cambiarRenglon(idx, volverAPendiente);
  const discriminaIva = foto?.comprobante?.tipo === 'factura_a';
  // Lo que de verdad se paga por el renglón. Una bonificación del 100% deja el
  // renglón en cero: la mercadería llega igual, pero no se paga. Sin esto, los
  // renglones bonificados inflaban la suma de renglones y, como el costo sale
  // de prorratear el pie sobre esa suma, ABARATABAN también a los productos que
  // sí se pagaron.
  // Lo que REALMENTE cuesta una unidad de este renglón.
  //
  // El orden importa. Manda el importe impreso del renglón, porque ya trae
  // aplicado todo lo de esa fila: es común que el proveedor mande mercadería
  // sin cargo con el precio unitario lleno (el de lista) y el importe en cero.
  // Si no hay columna de importe, se cae al precio unitario menos la
  // bonificación. Y en cualquier caso se le suma el descuento que venga en un
  // renglón aparte.
  // Lo que factura el renglón, por unidad, ANTES de los descuentos de otros
  // renglones. Manda el importe impreso; si no hay columna, el unitario menos
  // la bonificación de la fila.
  const baseUnitaria = (i: any) => {
    const cant = numImp(i.cantidad) || 1;
    return i.importe != null && i.importe !== ''
      ? numImp(i.importe) / cant
      : numImp(i.precio) * (1 - Math.min(100, Math.abs(numImp(i.bonificacionPct))) / 100);
  };

  // Un descuento NO puede ser más grande que el renglón al que se aplica. Si lo
  // es, la rebaja no era de ese renglón solo —suele ser una promoción que cubre
  // varios, o toda la factura— y adjudicársela entera deja el costo por el
  // piso o en negativo. En ese caso no se aplica y se avisa: es preferible que
  // alguien decida a que el sistema invente un costo.
  const descuentoDesmedido = (i: any) => {
    const d = Math.abs(numImp(i._descuento));
    const linea = Math.abs(baseUnitaria(i) * (numImp(i.cantidad) || 1));
    // Igual a la línea (±redondeo) NO es desmedido: es el renglón sin cargo,
    // y sigue el circuito de regalos (prorrateo con PIN del dueño).
    return d > 0 && linea > 0 && d > linea + Math.max(0.05, linea * 0.001);
  };

  const precioEfectivo = (i: any) => {
    const cant = numImp(i.cantidad) || 1;
    const base = baseUnitaria(i);
    if (descuentoDesmedido(i)) return base; // sin aplicar: hay que revisarlo a mano
    return Math.max(0, base + numImp(i._descuento) / cant);
  };
  // Producto por PESO (fiambres, quesos fraccionados): la factura trae CANT=1
  // (una horma), pero el precio es POR KILO y el importe del renglón = peso ×
  // precio. Si se deja cantidad=1, ese precio/kilo se reconcilia contra el pie
  // hasta el TOTAL de la horma y el costo entra inflado. El peso real sale de
  // dividir el importe del renglón por el precio unitario.
  const pesoDelImporte = (i: any) => {
    const imp = Math.abs(numImp(i.importe));
    const p = Math.abs(numImp(i.precio));
    return imp > 0 && p > 0 ? imp / p : 0;
  };
  const medidaVariable = (i: any) => {
    // Que la cuenta no cierre tiene varias explicaciones; el peso es solo una,
    // y para una bebida es imposible. Sin esto, una lata de 1000ml se ofrecía
    // cargar como 24 kg.
    if (!i.puedePorPeso) return false;
    if (i._esDescuento || numImp(i._descuento) !== 0) return false;
    // Una bonificación en el propio renglón ya explica por qué el importe no da
    // cantidad × precio, y lo explica MEJOR que el peso. Un vino bonificado al
    // 50% deja importe ÷ precio = 0,5, que leído como peso es "medio kilo".
    if (numImp(i.bonificacionPct) > 0) return false;
    if (numImp(i.unidadesPorBulto) > 1 || numImp(i.bultoAplicado) > 1 || numImp(i.bultoDescartado) > 1) return false; // eso es bulto, no peso
    const imp = Math.abs(numImp(i.importe));
    const cant = numImp(i.cantidad);
    const p = Math.abs(numImp(i.precio));
    if (!(imp > 0 && p > 0 && cant > 0)) return false;
    const esperado = cant * p;
    if (esperado <= 0) return false;
    // el importe representa bastante más (o menos) que cantidad × precio, y el
    // peso que implica no coincide con la cantidad leída → el precio es por kilo
    return Math.abs(imp - esperado) / esperado > 0.02 && Math.abs(pesoDelImporte(i) - cant) > 0.01;
  };
  const pasarAPeso = (idx: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx) return x;
    const p = Math.abs(numImp(x.precio));
    const imp = Math.abs(numImp(x.importe));
    const kilos = p > 0 ? Math.round((imp / p) * 1000) / 1000 : numImp(x.cantidad);
    return { ...x, cantidad: kilos, porPeso: true };
  }));

  // ⚖️ POR PESO A MANO (2026-09-15)
  // Hay facturas que traen la horma como "1 × $39.600": la cuenta cierra y no
  // hay columna de kilos, así que nada permite deducir que es por peso. Solo
  // quien recibe sabe cuántos kilos vinieron. Con esos kilos, la cantidad pasa
  // a kg y el costo pasa a ser por kilo (el importe del renglón no cambia).
  // Se guarda lo que había para poder deshacerlo tal cual.
  const pasarAPesoManual = (idx: number, kg: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx || !(kg > 0)) return x;
    const importe = Math.abs(numImp(x.importe)) || numImp(x.cantidad) * Math.abs(numImp(x.precio));
    return {
      ...x,
      antesDePeso: x.antesDePeso ?? { cantidad: x.cantidad, precio: x.precio, importe: x.importe },
      cantidad: Math.round(kg * 1000) / 1000,
      precio: Math.round((importe / kg) * 100) / 100,
      importe,
      porPeso: true,
      cantidadCorregida: null,
      bultoConsumido: null,
    };
  }));
  // Abre el editor de kilos y averigua cómo está el producto en el catálogo:
  // si ya se vende por peso no hay nada que marcar.
  const abrirPesoEdit = async (idx: number, sku: string) => {
    if (pesoEdit?.idx === idx) { setPesoEdit(null); return; }
    setBultoEdit(null);
    setPesoEdit({ idx, kg: '', marcarCatalogo: true, enCatalogo: null });
    if (!sku) return;
    try {
      const r = await fetch('/api/producto/por-peso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku }) });
      const d = await r.json();
      if (r.ok) setPesoEdit((e) => (e && e.idx === idx ? { ...e, enCatalogo: !!d.vendidoPorPeso, marcarCatalogo: !d.vendidoPorPeso } : e));
    } catch {}
  };
  // Aplica los kilos y, si se pidió, deja el producto "vendido por peso" en el
  // catálogo para que caja y stock queden en la misma unidad que la compra.
  const confirmarPeso = async (idx: number, sku: string, nombre: string) => {
    if (!pesoEdit || !(Number(pesoEdit.kg) > 0)) return;
    const marcar = pesoEdit.marcarCatalogo && pesoEdit.enCatalogo !== true && !!sku;
    pasarAPesoManual(idx, Number(pesoEdit.kg));
    setPesoEdit(null);
    if (!marcar) return;
    try {
      const r = await fetch('/api/producto/por-peso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku, porPeso: true }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.message ?? 'no se pudo marcar');
      setAvisoCatalogo({ idx, texto: `«${nombre}» quedó vendido por peso en el catálogo: la caja lo cobra por kilo.` });
    } catch (e) {
      setAvisoCatalogo({ idx, texto: `Los kilos se aplicaron, pero no se pudo marcar el producto en el catálogo (${e instanceof Error ? e.message : 'error'}).`, error: true });
    }
  };

  // 📦 BULTO A MANO (2026-09-15): "HWN DISPLAY MOGUL COLMILLO 12 x" = 3 displays
  // de 12. Cuando el detector no lo lee, administración dice cuántas unidades
  // trae cada bulto y el renglón pasa a unidades sueltas con su costo unitario.
  // Reusa bultoAplicado, así "deshacer" funciona igual que en la conversión automática.
  // 📦 ARMAR ENVASES (2026-09-15): lo inverso de "pasar a unidades". Ferrero
  // factura el bocadito ($827) y la casa vende la caja x3/x8/x12/x24: 60
  // bocaditos = 5 cajas de 12 a $9.930. El importe del renglón no cambia.
  const armarEnvases = (idx: number, n: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx || !(n > 1)) return x;
    const cant = numImp(x.cantidad);
    if (!(cant > 0) || !Number.isInteger(cant / n)) return x;
    return { ...x, cantidad: cant / n, precio: Math.round(numImp(x.precio) * n * 100) / 100, envaseAplicado: n, cantidadCorregida: null };
  }));
  const deshacerEnvases = (idx: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx) return x;
    const n = Math.round(numImp(x.envaseAplicado));
    if (!(n > 1)) return x;
    return { ...x, cantidad: numImp(x.cantidad) * n, precio: Math.round((numImp(x.precio) / n) * 100) / 100, envaseAplicado: null };
  }));
  // ¿La factura viene en otra unidad que la del stock? (cajas de Ferrero,
  // congelados por kilo empaquetados de 250 g). La cuenta está en
  // app/lib/presentacion.ts, con tests; acá solo se ofrece.
  // Un renglón "ya en unidades" (el «×N» era lo que trae la caja) también
  // entra: es justo cuando la cantidad son unidades sueltas, y si el producto
  // vinculado es la caja de N hay que armar cajas. Antes se apagaba y los 28
  // Doritos vinculados a la caja de 14 entraban como 28 cajas sin ningún botón
  // para arreglarlo (6/10/2026). "Dejar en cajas" sí queda afuera.
  const sugerirConversion = (i: any) => {
    if (!i.sku || i._esDescuento || i.porPeso || numImp(i.envaseAplicado) > 1 || numImp(i.paqueteAplicado) > 0
      || numImp(i.bultoAplicado) > 1 || numImp(i.unidadesPorBulto) > 1 || estadoDelBulto(i) === 'caja') return null;
    return conversionSugerida({
      descripcion: i.descripcion,
      nombreCatalogo: i.nombre,
      cantidad: numImp(i.cantidad),
      precio: numImp(i.precio),
      costoCatalogo: i.costoCatalogo,
      cantidadEnUnidades: estadoDelBulto(i) === 'ya_en_unidades',
    });
  };
  // kilos facturados → paquetes de N gramos (y su vuelta atrás)
  const pasarAPaquetes = (idx: number, gramos: number, cantidadNueva: number, precioNuevo: number) =>
    setFotoItems((xs) => xs.map((x, j) => (j === idx
      ? { ...x, cantidad: cantidadNueva, precio: precioNuevo, paqueteAplicado: gramos, porPeso: false, cantidadCorregida: null }
      : x)));
  const deshacerPaquetes = (idx: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx) return x;
    const g = numImp(x.paqueteAplicado);
    if (!(g > 0)) return x;
    return { ...x, cantidad: numImp(x.cantidad) / (1000 / g), precio: Math.round(numImp(x.precio) * (1000 / g) * 100) / 100, paqueteAplicado: null };
  }));

  const pasarABultoManual = (idx: number, n: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx || !(n > 1)) return x;
    return {
      ...x,
      cantidad: numImp(x.cantidad) * n,
      precio: Math.round((numImp(x.precio) / n) * 100) / 100,
      bultoAplicado: n,
      bultoManual: true,
      unidadesPorBulto: null,
    };
  }));

  const deshacerPeso = (idx: number) => setFotoItems((xs) => xs.map((x, j) => {
    if (j !== idx) return x;
    if (x.antesDePeso) return { ...x, ...x.antesDePeso, porPeso: false, antesDePeso: null };
    return { ...x, cantidad: 1, porPeso: false };
  }));

  // ¿Este renglón vino sin cargo? Es lo que después se prorratea.
  // La factura trae su propia prueba: cantidad × precio unitario tiene que dar
  // el importe del renglón. Cuando el lector toma un número de la fila de al
  // lado —pasa con las columnas apretadas y con las anotaciones a mano que
  // corren el renglón— esa cuenta deja de cerrar. Es lo único que agarra ese
  // error a tiempo, porque el número leído es plausible: es el precio de otro
  // producto de la misma factura.
  // Un renglón de factura SIEMPRE cierra: cantidad × precio da el importe. Si
  // en nuestra lectura no cierra, el que leyó mal es el sistema, no el papel.
  // El importe es el número más confiable —es el que suma al neto del pie—, así
  // que con él se deduce cuál de los otros dos está mal.
  const correccionRenglon = (i: any): { campo: 'cantidad' | 'precio'; valor: number; seguro: boolean } | null => {
    const cantidad = numImp(i.cantidad);
    const precio = numImp(i.precio);
    const importe = i.importe == null || i.importe === '' ? null : Math.abs(numImp(i.importe));
    if (!cantidad || !precio || !importe) return null;
    // estos renglones no cierran por motivos legítimos, no por mala lectura
    if (i._esDescuento || numImp(i._descuento) !== 0) return null;
    if (numImp(i.bonificacionPct) > 0) return null;
    if (i.porPeso || numImp(i.kg) > 0) return null;

    const esperado = cantidad * precio;
    if (Math.abs(importe - esperado) / esperado <= 0.02) return null;

    // Si importe ÷ precio da un entero exacto, ese entero ES la cantidad: nadie
    // compra 24,000 unidades por casualidad. Pasa cuando el lector tomó la
    // cantidad de la fila de al lado. Evidencia dura → se corrige solo.
    const cantidadQueDaria = importe / precio;
    const entero = Math.round(cantidadQueDaria);
    if (entero >= 1 && Math.abs(cantidadQueDaria - entero) <= 0.005 && entero !== cantidad) {
      return { campo: 'cantidad', valor: entero, seguro: true };
    }
    return { campo: 'precio', valor: Math.round((importe / cantidad) * 100) / 100, seguro: false };
  };

  const esSinCargo = (i: any) => !i._esDescuento && numImp(i.cantidad) > 0 && Math.abs(precioEfectivo(i)) < 0.01;

  // Un renglón "Desc. 42,86% - MANOS NEGRAS Malbec" NO es mercadería: es una
  // rebaja sobre el renglón de arriba. Antes se ofrecía vincularlo a un
  // producto, y aceptar esa sugerencia habría cargado 7 unidades a -$22.630.
  // Peor: como la rebaja no se aplicaba, el Malbec entraba a precio de lista,
  // un 43% más caro de lo que se pagó, y ese costo va al precio de venta.
  // Qué es rebaja y a qué renglón va cada una —el que nombra, el regalo de
  // arriba, el grupo o ninguno— se decide en app/lib/descuentos-compras.ts,
  // con tests.
  const { porIdx: descuentoPorIdx, destinos: destinoDeDescuento, grupos: grupoDeDescuento, sinAtribuir } = atribuirDescuentos(fotoItems);
  // La lista con la que se calcula y se dibuja: cada renglón ya sabe qué
  // descuento le corresponde.
  const itemsCalc = fotoItems.map((i: any, idx: number) => ({
    ...i,
    _descuento: descuentoPorIdx.get(idx) ?? 0,
    _esDescuento: esRenglonDescuento(i),
    _esDevolucion: !!i.esDevolucion,
  }));
  // los renglones sin cargo que siguen sueltos → su «Descuento» (21/11/2026): con eso
  // la pantalla y el chat los pueden juntar con lo pago del mismo artículo
  const regalosSinJuntar = () => {
    const m = new Map<number, number>();
    for (const [j, x] of destinoDeDescuento) if (x.motivo === 'regalo' && !fotoItemsVivos.current[x.renglon]?.juntadoEn) m.set(x.renglon, j);
    return m;
  };
  // OJO: el descuento ya está adentro de precioEfectivo del renglón que rebaja.
  // Sumar además el renglón de descuento lo restaría DOS veces.
  // Lo que el renglón factura según el papel. Un renglón que no ingresó (las
  // unidades en 0) sigue estando en la factura: su importe cuenta para cuadrar
  // con el pie. Antes desaparecía de la suma y la diferencia se repartía sobre
  // los demás productos como si fuera un ajuste (Rueda Que Rueda, 22/10/2026:
  // Melba y Milka no ingresaron y el resto quedó un 8,16% más caro).
  //
  // La DEVOLUCIÓN (3/11/2026) resta: el pie ya la descontó, así que entra en la
  // suma en negativo y el resto de los costos no se infla. Va con su importe
  // (no con las unidades: cambiar cuántas salen del stock no cambia la plata).
  // Si la devolución trae su propia rebaja en otro renglón («Desc. 10% s/ DEV»),
  // se devuelve por menos: la rebaja la achica, y nunca da vuelta el signo.
  //
  // La REBAJA QUE NO SE APLICA (18/11/2026, Nini) también resta, como la
  // devolución: es un renglón del papel en negativo que no baja el costo de
  // ningún producto. Así los renglones dan el subtotal impreso, el factor del
  // pie queda en 1 (la mercadería, a precio de lista) y la cuenta la resta una
  // sola vez. Antes no estaba en la suma: el pie la repartía entre todos los
  // costos y la cuenta la restaba otra vez (ver netoDeRebajaNoAplicada). Las
  // demás rebajas valen 0 acá: ya están adentro del precio del renglón que rebajan.
  const netoDelRenglon = (i: any) => i._esDescuento
    ? netoDeRebajaNoAplicada(i)
    : i._esDevolucion
    ? Math.min(0, -(Math.abs(numImp(i.importe)) || Math.abs(numImp(i.cantidad) * numImp(i.precio))) + Math.abs(numImp(i._descuento)))
    : numImp(i.cantidad) > 0
    // cigarrillos: el precio del papel ya trae IVA e interno; el neto es su parte
    ? numImp(i.cantidad) * precioEfectivo(i) * (i.fraccionNeta ?? 1)
    : Math.max(0, numImp(i.papel?.importe ?? i.importe));
  const sumaRenglones = itemsCalc.reduce((s: number, i: any) => s + netoDelRenglon(i), 0);
  const netoDoc = fotoImp?.neto != null && fotoImp.neto !== '' ? numImp(fotoImp.neto) : null;
  const ivaDoc = fotoImp?.iva != null && fotoImp.iva !== '' ? numImp(fotoImp.iva) : null;
  const percIvaDoc = numImp(fotoImp?.percepcionIva);
  const percIibbDoc = numImp(fotoImp?.percepcionIibb);
  const impIntDoc = numImp(fotoImp?.impuestosInternos);
  const otrosDoc = numImp(fotoImp?.otros);
  // Descuento del pie sobre TODA la factura ("Desc. 50%"). Es lo que explica
  // que los renglones sumen más que el neto. Sin tenerlo en cuenta, el control
  // de "los renglones no cierran con el pie" gritaba en falso en cualquier
  // factura con descuento general — y un aviso que grita en falso se ignora.
  const descuentoGlobalDoc = Math.abs(numImp(fotoImp?.descuentoGlobal));
  const totalDoc = fotoImp?.total != null && fotoImp.total !== '' ? numImp(fotoImp.total) : null;
  const alicEfectiva = netoDoc && netoDoc > 0 && ivaDoc != null ? ivaDoc / netoDoc : null;
  // mercadería con IVA, sin percepciones
  const valorConIva = (netoDoc != null && ivaDoc != null) ? netoDoc + ivaDoc + impIntDoc
    : (totalDoc != null) ? totalDoc - percIvaDoc - percIibbDoc - otrosDoc : null;
  // Las percepciones (IIBB, IVA) son pago a cuenta de impuestos propios: en los
  // libros no son costo. Pero solo dejan de serlo si después se USAN contra el
  // impuesto que corresponde; si se acumulan sin consumir, es plata que salió y
  // no vuelve. La casa decidió costear con las percepciones adentro, que es la
  // política prudente: mejor un costo apenas alto que un precio de venta que no
  // cubre lo que de verdad se pagó.
  const percepciones = percIvaDoc + percIibbDoc;
  const baseCosto = valorConIva != null ? valorConIva + (percepcionesAlCosto ? percepciones : 0) : null;
  // ============================================================
  // IMPUESTOS INTERNOS, SOLO A LOS PRODUCTOS QUE LOS PAGAN (3/11/2026)
  // Leandro: «está mal, pésimo, nunca más puede pasar eso». Se repartían entre
  // todos los renglones: en La Serenísima 06376-00001046 eran el 8,7 % de los
  // dos bebibles de almendra y la leche terminaba $4,25 más cara. Ahora van a
  // los renglones que los pagan (los que se marcan, o los que la cuenta prueba
  // al centavo); si no se sabe cuáles, la factura no se registra. La regla está
  // en app/lib/internos-compras.ts, con tests.
  // ============================================================
  const renglonesInternos = itemsCalc
    .map((i: any, idx: number) => ({ i, idx }))
    .filter(({ i }) => !i._esDescuento && !i._esDevolucion && netoDelRenglon(i) > 0);
  // Cigarrillos (5/11/2026): si el papel imprime el interno de cada renglón y
  // la suma da el del pie, cada uno lleva el suyo, sin adivinar: lo que dice el
  // papel manda. Si no da el pie, sigue la regla de siempre (lo marcado, o lo
  // que prueba la cuenta).
  const internosDelPapel = internosImpresos(renglonesInternos.map(({ i }) => i.internosDelPapel), impIntDoc);
  const internos = internosDelPapel ?? asignarInternos(
    renglonesInternos.map(({ i }) => ({ descripcion: `${i.descripcion ?? ''} ${i.nombre ?? ''}`, neto: netoDelRenglon(i), marcado: i.llevaInternos ?? null })),
    impIntDoc,
  );
  const internosDeIdx = new Map<number, number>();
  if (internos.estado === 'cierra' || internos.estado === 'marcados') {
    for (const [k, v] of internos.porIdx) internosDeIdx.set(renglonesInternos[k].idx, v);
  }
  const candidatosInternos = internos.estado === 'dudoso' ? internos.candidatos.map((k) => renglonesInternos[k].idx) : [];
  const internosResueltos = internos.estado === 'sin_internos' || internos.estado === 'cierra' || internos.estado === 'marcados';
  // lo que le toca de internos a cada unidad que entra al stock
  const internosPorUnidad = (i: any, idx: number) => {
    const v = internosDeIdx.get(idx) ?? 0;
    const c = numImp(i.cantidad);
    return v && c > 0 ? v / c : 0;
  };
  // el factor de siempre (B, C, remitos) ya no lleva los internos: van aparte, renglón por renglón
  const baseSinInternos = baseCosto != null ? baseCosto - impIntDoc : null;
  const factorRecon = (baseSinInternos != null && sumaRenglones > 0) ? baseSinInternos / sumaRenglones
    : (discriminaIva && sumarIva && alicEfectiva != null ? 1 + alicEfectiva : discriminaIva && sumarIva ? 1.21 : 1);
  // ============================================================
  // IVA POR RENGLÓN, VERIFICADO CONTRA EL PIE (2026-09-15)
  // Regla: en una factura A cada renglón paga SU alícuota (la que eligió una
  // persona › la impresa en la fila › la del catálogo › 21%) y la suma tiene que
  // dar el IVA del pie. Si no da, la factura NO se registra: se marca cuánto
  // falta y se pide la alícuota. Nunca más un promedio en silencio (Tufaro:
  // brócoli al 10,5; Distri Sur: lentejón al 10,5). La cuenta está en
  // app/lib/iva-compras.ts, con tests.
  // ============================================================
  const alicLinea = (i: any): number | null => {
    const a = numImp(i.alicuotaIva);
    return a > 0 && a <= 27 ? a : null;
  };
  // la rebaja que no se aplica lleva su IVA en negativo, como la devolución (18/11/2026)
  const renglonesIva = itemsCalc
    .map((i: any, idx: number) => ({ i, idx }))
    .filter(({ i }) => (i._esDescuento ? netoDelRenglon(i) < 0 : i._esDevolucion || netoDelRenglon(i) > 0));
  const ivaFactura = discriminaIva
    ? repartirIva(
        renglonesIva.map(({ i }) => ({
          neto: netoDelRenglon(i),
          alicuotaImpresa: alicLinea(i),
          alicuotaElegida: i.alicuotaElegida != null && i.alicuotaElegida !== '' ? Number(i.alicuotaElegida) : null,
          alicuotaCatalogo: i.alicuotaCatalogo != null ? Number(i.alicuotaCatalogo) : null,
        })),
        // las percepciones se reparten proporcional al neto, como las calcula la
        // propia factura; los internos NO: van a los renglones que los pagan
        { neto: netoDoc, iva: ivaDoc, percepcionesAlCosto: percepcionesAlCosto ? percepciones : 0, impuestosInternos: 0 },
      )
    : null;
  // posición de cada renglón de fotoItems dentro del cálculo del IVA
  const posIva = new Map<number, number>(renglonesIva.map(({ idx }, k) => [idx, k]));
  const ivaConAlicuotas = ivaFactura && (ivaFactura.estado === 'cierra' || ivaFactura.estado === 'no_cierra') ? ivaFactura : null;
  const alicDe = (idx: number): number | null => {
    const k = posIva.get(idx);
    return ivaConAlicuotas && k != null ? ivaConAlicuotas.alicuotas[k] : null;
  };
  const origenAlic = (idx: number) => {
    const k = posIva.get(idx);
    return ivaConAlicuotas && k != null ? ivaConAlicuotas.origenes[k] : null;
  };
  // Factura A: el IVA es el de cada renglón (aunque todavía no cierre: así el
  // costo que se ve ya responde a la alícuota que se va eligiendo). B, C y
  // remitos: el precio ya trae el IVA adentro y sigue el factor de siempre.
  // Las percepciones van sobre neto + internos (5/11/2026, Grupo Modo): con
  // internos ya asignados a sus renglones, cada peso de neto y de interno lleva
  // la misma parte. Sin internos es lo de siempre (percepciones ÷ neto).
  // PERCEPCIONES CON BASE PROPIA (5/11/2026, La Serenísima): la que imprime su
  // alícuota y se cobra sobre una base menor que el neto va ENTERA a cada renglón
  // (el «1,29» de Anabella); las demás, repartidas como siempre. La diferencia
  // contra la factura se avisa en un cartel y no traba. Ver lib/percepciones-compras.ts.
  const cargaPerc = cargaDePercepciones(
    percepcionesAlCosto
      ? [
          { nombre: 'la percepción de IVA', monto: percIvaDoc, alicuota: numImp(fotoImp?.percepcionIvaAlicuota), base: numImp(fotoImp?.percepcionIvaBase) },
          { nombre: 'la percepción de IIBB', monto: percIibbDoc, alicuota: numImp(fotoImp?.percepcionIibbAlicuota), base: numImp(fotoImp?.percepcionIibbBase) },
        ]
      : [],
    netoDoc ?? 0,
    internosDeIdx.size ? impIntDoc : 0,
  );
  const percepcionesPct = ivaConAlicuotas ? cargaPerc.pct : 0;
  const factorDe = (i: any, idx: number) => {
    const a = alicDe(idx);
    return ivaConAlicuotas && a != null
      ? ivaConAlicuotas.factorNeto * (1 + a / 100 + percepcionesPct)
      : factorRecon;
  };
  // el interno de la unidad con su parte de las percepciones
  const internosConPercepcion = (i: any, idx: number) => internosPorUnidad(i, idx) * (1 + (ivaConAlicuotas && internosDeIdx.size ? percepcionesPct : 0));
  const ivaBloquea = !!ivaFactura && ivaFactura.estado !== 'cierra' && renglonesIva.some(({ i }) => i.incluir);
  // cambia la alícuota de uno o varios renglones (a mano o aceptando la sugerencia)
  const elegirAlicuota = (indices: number[], a: number | null) =>
    setFotoItems((xs) => xs.map((x, j) => (indices.includes(j) ? { ...x, alicuotaElegida: a } : x)));
  // La cuenta del costo de un renglón, escrita: lo que se muestra al pasar el
  // mouse por el "c/IVA" para no tener que sacarla a mano.
  const desgloseCosto = (i: any, idx: number) => {
    // lo dijo una persona: ese es el costo (5/11/2026)
    if (numImp(i.costoManual) > 0) return `${pesos(numImp(i.costoManual))} por unidad: lo fijó una persona desde el chat (en este renglón no se usa la cuenta de la factura)`;
    // cigarrillos: el precio unitario del papel ya es neto + IVA + interno
    if (i.fraccionNeta) {
      const neto = precioEfectivo(i) * i.fraccionNeta;
      const interno = numImp(i.cantidad) > 0 ? numImp(i.internosDelPapel) / numImp(i.cantidad) : 0;
      const partesPapel = [`${pesos(precioEfectivo(i))} por unidad, como dice la factura (neto ${pesos(neto)} + IVA ${pesos(precioEfectivo(i) - neto - interno)}${interno > 0 ? ` + impuesto interno ${pesos(interno)}` : ''})`];
      const perc = costoFinal(i, idx) - precioEfectivo(i);
      if (perc > 0.005) partesPapel.push(`+ percepciones ${(percepcionesPct * 100).toFixed(2).replace('.', ',')}% sobre neto${interno > 0 ? ' e interno' : ''} ${pesos(perc)}`);
      return `${partesPapel.join('  ')}  = ${pesos(costoFinal(i, idx))} c/IVA`;
    }
    // con lo sin cargo adentro (21/11/2026): lo pagado repartido entre todo lo que entra
    const conRegalo = sinCargoDe(i) > 0
      ? ` (lo pagado por ${enKilos(facturadoDe(i) - sinCargoDe(i))} repartido entre ${enKilos(facturadoDe(i))}: ${enKilos(sinCargoDe(i))} vinieron sin cargo)`
      : null;
    const partes = [`${pesos(precioEfectivo(i))} por unidad${conRegalo ?? (numImp(i.bonificacionPct) > 0 ? ` (ya con el ${numImp(i.bonificacionPct)}% de descuento)` : '')}`];
    const a = alicDe(idx);
    if (ivaConAlicuotas && a != null) {
      const neto = precioEfectivo(i) * ivaConAlicuotas.factorNeto;
      if (Math.abs(ivaConAlicuotas.factorNeto - 1) > 0.0001) partes.push(`× ${ivaConAlicuotas.factorNeto.toFixed(4).replace('.', ',')} (descuento del pie)`);
      const origen = { elegida: 'elegida a mano', impresa: 'impresa en la factura', catalogo: 'del catálogo', general: 'general' }[origenAlic(idx) ?? 'general'];
      partes.push(`+ IVA ${String(a).replace('.', ',')}% (${origen}) ${pesos(neto * a / 100)}`);
      if (percepcionesPct > 0) partes.push(`+ percepciones ${(percepcionesPct * 100).toFixed(2).replace('.', ',')}% ${pesos(neto * percepcionesPct)}`);
    } else if (hayDatosFiscales) {
      partes.push(`× ${factorRecon.toFixed(4).replace('.', ',')} (impuestos de la factura repartidos en proporción)`);
    }
    if (internosPorUnidad(i, idx) > 0) {
      partes.push(`+ internos ${pesos(internosPorUnidad(i, idx))} (${i.internosDelPapel ? 'los que trae impresos este renglón' : 'este producto los paga'})`);
      const sobreInternos = internosConPercepcion(i, idx) - internosPorUnidad(i, idx);
      if (sobreInternos > 0.005) partes.push(`+ percepciones sobre esos internos ${pesos(sobreInternos)}`);
    }
    return `${partes.join('  ')}  = ${pesos(costoFinal(i, idx))} c/IVA`;
  };
  const costoFinal = (i: any, idx?: number) => {
    const k = idx ?? itemsCalc.indexOf(i);
    // lo dijo una persona: ese es el costo (5/11/2026, «el chat es poco obediente»)
    if (numImp(i.costoManual) > 0) return Math.round(numImp(i.costoManual) * 100) / 100;
    // cigarrillos: el precio unitario del papel ya trae el IVA y el interno; solo
    // se le suma su parte de las percepciones (sobre su neto y su interno)
    if (i.fraccionNeta) {
      const interno = numImp(i.cantidad) > 0 ? numImp(i.internosDelPapel) / numImp(i.cantidad) : 0;
      return Math.round((precioEfectivo(i) + (precioEfectivo(i) * i.fraccionNeta + interno) * percepcionesPct) * 100) / 100;
    }
    return Math.round((precioEfectivo(i) * factorDe(i, k) + internosConPercepcion(i, k)) * 100) / 100;
  };
  const hayDatosFiscales = baseCosto != null;
  // La variación contra el costo del catálogo, con lo que el renglón dice AHORA
  // (la salida elegida para el «×N», la alícuota, el pie): costo final contra
  // costo final. Antes era un número fijo de la API —precio neto ÷ el «×N» del
  // lector contra un costo con IVA— y los Doritos salían "−93,9%" cuando en
  // realidad subían un 10,6% (6/10/2026).
  const variacionCosto = (i: Parameters<typeof costoFinal>[0], idx: number): number | null => {
    if (i.porPeso || !(numImp(i.cantidad) > 0) || !(numImp(i.costoCatalogo) > 0)) return i.variacionPct ?? null;
    return variacionDeCosto(costoFinal(i, idx), i.costoCatalogo);
  };
  // ============================================================
  // LA FACTURA EDITABLE (8/10/2026). La tabla de arriba corrige lo que dice el
  // papel (bultos, unidades por bulto, precio, descuento, IVA, importe) y cómo
  // entra al stock; el chat le pide a la IA que lo corrija. Las dos cambian los
  // MISMOS renglones que usan las tarjetas y Registrar (lib/tabla-factura.ts,
  // con tests). Cada cambio queda anotado con quién y cuándo, se puede
  // deshacer, y al registrar se guarda la constancia (compras_revisiones).
  // ============================================================
  const fotoItemsVivos = useRef(fotoItems);
  fotoItemsVivos.current = fotoItems;
  const fotoImpVivo = useRef(fotoImp);
  fotoImpVivo.current = fotoImp;
  const anotar = (quien: string, registros: { renglon: number | null; campo: string; antes: unknown; despues: unknown; motivo?: string }[]) => {
    if (!registros.length) return;
    const cuando = new Date().toISOString();
    const base = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setCambiosFactura((xs) => [...registros.map((r, k) => ({ id: `${base}-${k}`, quien, cuando, renglon: r.renglon, campo: r.campo, antes: r.antes, despues: r.despues, motivo: r.motivo ?? '' })), ...xs]);
  };
  // lo cambió una persona en la tabla. El IVA de la tabla manda sobre el que se
  // eligió antes en la tarjeta: es el mismo dato y no puede haber dos.
  const cambiarPapel = (idx: number, papel: Papel, entra: EntraComo, campo: string, antes: unknown, despues: unknown) => {
    setFotoItems((xs) => xs.map((x, j) => {
      if (j !== idx) return x;
      // bultos a precio de bulto que pasan a entrar tal cual (el producto es la caja): siguen siendo bultos en la pantalla
      const contabaBultos = campo === 'entraComo' && entra?.como === 'unidades' && vistaDelPapel(x, x.papel).precioPor === 'bulto';
      return { ...aplicarPapel(x, papel, entra), ...(campo === 'iva' ? { alicuotaElegida: null } : {}), ...(contabaBultos ? { cuentaBultos: true } : {}) };
    }));
    anotar('Vos', [{ renglon: idx + 1, campo, antes, despues }]);
  };
  // UN DATO DEL PAPEL, COMO LO VE LA PERSONA (18/11/2026, Leandro: «toma los bultos
  // como suelto, y no se lo puede explicar»). La cuenta lo traduce: con el precio
  // por bulto, «bultos» son los bultos del papel (lib/tabla-factura → cambiarDatoDelPapel).
  const cambiarDato = (idx: number, campo: CampoPapel | 'precioPor', antes: unknown, despues: unknown) => {
    setFotoItems((xs) => xs.map((x, j) => {
      if (j !== idx) return x;
      const r = cambiarDatoDelPapel(x, campo, despues);
      return typeof r === 'string' ? x : { ...r, ...(campo === 'iva' ? { alicuotaElegida: null } : {}) };
    }));
    anotar('Vos', [{ renglon: idx + 1, campo, antes, despues }]);
  };
  // «llegaron 18 sin descuento» en vez de «20 con 10 %»: lo elige una persona (3/11/2026)
  const usarCantidadAlternativa = (idx: number) => {
    const x = fotoItems[idx];
    const n = numImp(x?.cantidadAlternativa);
    if (!x || !(n > 0)) return;
    setFotoItems((xs) => xs.map((y, j) => (j === idx
      ? { ...y, cantidad: n, bonificacionPct: null, cantidadAlternativa: null, papel: y.papel ? { ...y.papel, bultos: 0, uxb: null, sueltas: n, desc: null } : y.papel }
      : y)));
    anotar('Vos', [{ renglon: idx + 1, campo: 'cantidad', antes: numImp(x.cantidad), despues: n, motivo: 'sin descuento: llegaron menos unidades' }]);
  };
  // «lleva internos», marcado a mano en uno o varios renglones (3/11/2026)
  const marcarInternos = (indices: number[], valor: boolean | null) => {
    setFotoItems((xs) => xs.map((x, j) => (indices.includes(j) ? { ...x, llevaInternos: valor } : x)));
    anotar('Vos', indices.map((j) => ({ renglon: j + 1, campo: 'llevaInternos', antes: fotoItems[j]?.llevaInternos ?? null, despues: valor })));
  };
  // devolución al proveedor, marcada o desmarcada a mano (3/11/2026)
  const marcarDevolucion = (idx: number, valor: boolean) => {
    setFotoItems((xs) => xs.map((x, j) => (j === idx ? marcarComoDevolucion(x, valor) : x)));
    anotar('Vos', [{ renglon: idx + 1, campo: 'esDevolucion', antes: !valor, despues: valor }]);
  };
  const unidadesDevueltas = (idx: number, valor: number) => {
    if (!(valor > 0)) return;
    const antes = numImp(fotoItems[idx]?.cantidad);
    if (antes === valor) return;
    setFotoItems((xs) => xs.map((x, j) => (j === idx ? { ...x, cantidad: valor } : x)));
    anotar('Vos', [{ renglon: idx + 1, campo: 'unidadesDevueltas', antes, despues: valor }]);
  };
  const noAplicarDescuento = (idx: number, valor: boolean) => {
    setFotoItems((xs) => xs.map((x, j) => (j === idx ? { ...x, noAplicar: valor } : x)));
    anotar('Vos', [{ renglon: idx + 1, campo: 'noAplicar', antes: !valor, despues: valor }]);
  };
  const CAMPOS_PIE = ['neto', 'iva', 'percepcionIva', 'percepcionIibb', 'impuestosInternos', 'otros', 'total'];
  // cómo se le nombra a la persona cada dato que el chat quiso cambiar y no se pudo
  const NOMBRE_DATO: Record<string, string> = { recibidas: 'lo que entró', juntarEn: 'juntar', sinCargo: 'lo sin cargo',kilos: 'kilos', ingresa: 'ingresa al stock', entraComo: 'cómo entra', unidadesPorBulto: 'unidades por bulto', descuentoPct: '% de descuento', alicuotaIva: 'IVA', unidadesPorVenta: 'unidades por paquete', costoFinal: 'costo por unidad', esDevolucion: 'devolución', unidadesDevueltas: 'unidades devueltas', impuestoInternoUnitario: 'impuesto interno por unidad', llevaInternos: 'impuestos internos', ajustarImporte: 'importe', noAplicar: 'descuento sin aplicar' };
  // lo que devolvió el chat, sobre los renglones de AHORA (la persona pudo
  // seguir editando mientras la IA pensaba)
  // EL CHAT CAMBIA EL PRODUCTO (10/11/2026): «el 4 es Jorgito tubo chocolate».
  // Se busca con el buscador de siempre; vale si queda UNO que tenga todas las
  // palabras que dijo la persona (y su marca). Si hay varios, se le devuelven.
  const productoDelChat = async (texto: string): Promise<{ elegido: any | null; opciones: any[] }> => {
    const q = String(texto ?? '').trim();
    if (!q) return { elegido: null, opciones: [] };
    const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(esCodigoBarras(q) ? q.replace(/\D/g, '') : q)}`);
    const items: any[] = r.ok ? (await r.json()).items ?? [] : [];
    if (esCodigoBarras(q)) return { elegido: items.length === 1 ? items[0] : null, opciones: items };
    const norm = (t: string) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const palabras = norm(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    const conTodo = items.filter((p) => palabras.every((w) => norm(p.nombre).includes(w)) && mismaMarca(q, p.nombre));
    const opciones = conTodo.length ? conTodo : items.filter((p) => mismaMarca(q, p.nombre));
    return { elegido: opciones.length === 1 ? opciones[0] : null, opciones };
  };
  // RENGLONES AGREGADOS (13/11/2026: el chat mandó a «el botón de agregar
  // renglón», que no existía). Van al final, sin producto; la constancia lleva
  // el id del renglón para poder deshacerlo.
  const agregarRenglones = (
    datos: { descripcion: string; cantidad: number; precio: number; comoElRenglon?: number | null; motivo?: string }[],
    quien: string,
    base?: any[],
  ) => {
    const actuales = base ?? fotoItemsVivos.current;
    const primero = actuales.length;
    const plantillaDe = (n: any) => actuales[Math.round(Number(n?.comoElRenglon)) - 1] ?? actuales.find((x: any) => !esRenglonDescuento(x) && !x.esDevolucion) ?? null;
    const sello = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const filas = datos.map((n, k) => renglonAgregado(plantillaDe(n), n, quien, `${sello}-${k}`));
    setFotoItems((xs) => [...xs, ...filas]);
    const registros = filas.map((fila, k) => ({
      renglon: primero + k + 1,
      campo: 'renglonNuevo',
      antes: fila.agregado.id,
      despues: `${fila.descripcion} · ${Number(fila.cantidad).toLocaleString('es-AR')} × ${pesos(fila.precio)}`,
      motivo: String(datos[k]?.motivo ?? '').slice(0, 300),
    }));
    anotar(quien, registros);
    const indices = filas.map((_, k) => primero + k);
    setMarcados(indices);
    setTimeout(() => setMarcados([]), 5000);
    return { primero, registros, indices };
  };
  const quitarRenglonAgregado = (idx: number) => {
    const fila = fotoItemsVivos.current[idx];
    if (!fila?.agregado) return;
    setFotoItems((xs) => xs.filter((_, j) => j !== idx));
    setCambiosFactura((xs) => xs.map((y) => (y.campo === 'renglonNuevo' && y.antes === fila.agregado.id ? { ...y, deshecho: true } : y)));
  };
  // separar a mano lo que se juntó en un renglón: cada uno vuelve como estaba
  const separarJuntados = (idx: number) => {
    const fila = fotoItemsVivos.current[idx];
    // lo sin cargo que se juntó solo al abrir (21/11/2026): vuelve a sus renglones y queda anotado
    if (Array.isArray(fila?.regalos) && fila.regalos.length) {
      const de = fila.regalos.flatMap((r: any) => [r.renglon, r.descuento].filter((x: any) => x != null));
      setFotoItems((xs) => separarRegalos(xs, idx));
      setCambiosFactura((xs) => xs.map((y) => (y.campo === 'juntarEn' && !y.deshecho && y.despues === idx + 1 && de.includes(y.renglon as number) ? { ...y, deshecho: true } : y)));
      anotar('Vos', [{ renglon: idx + 1, campo: 'sinCargo', antes: 'junto', despues: 'separado', motivo: `separó lo sin cargo (renglones ${de.join(', ')} del papel)` }]);
      return;
    }
    const juntados: number[] = Array.isArray(fila?.junta) ? fila.junta.map((x: any) => Number(x.renglon)) : [];
    if (!juntados.length) return;
    setFotoItems((xs) => juntados.reduce((ys, n) => separarRenglon(ys, n - 1), xs));
    setCambiosFactura((xs) => xs.map((y) => (y.campo === 'juntarEn' && !y.deshecho && y.despues === idx + 1 && juntados.includes(y.renglon as number) ? { ...y, deshecho: true } : y)));
  };
  /** Los renglones (desde 1) que ya cambió una persona o el chat: lo automático no los toca. La memoria no cuenta. */
  const renglonesTocados = () => new Set(
    cambiosVivos.current.filter((c) => !c.deshecho && c.renglon != null && c.quien !== 'Memoria').map((c) => c.renglon as number),
  );
  const aplicarIA = async (cambios: any[], cambiosPie: any[], automatico = false, quien = 'IA', nuevos: any[] = []) => {
    const deProducto = (cambios ?? []).filter((c: any) => c?.campo === 'producto');
    cambios = (cambios ?? []).filter((c: any) => c?.campo !== 'producto');
    // LO QUE CORRE SOLO NO PISA A NADIE (17/11/2026): la memoria y las reglas del
    // proveedor ahora también corren cuando el proveedor se elige con la factura
    // ya empezada. Un renglón que ya tocó una persona (o el chat a su pedido) queda
    // como ella lo dejó.
    if (automatico) {
      const tocados = renglonesTocados();
      cambios = cambios.filter((c: any) => !tocados.has(Math.round(Number(c?.renglon))));
    }
    // un renglón que tiene un descuento aplicado no se junta en otro: el descuento quedaría sobre nada.
    // Salvo lo sin cargo (21/11/2026): se junta como regalo con lo pago del mismo artículo.
    const regaloDe = regalosSinJuntar();
    const conDescuentoEncima = new Set([...destinoDeDescuento.values()].map((d: any) => d.renglon));
    const sinJuntar = cambios.filter((c: any) => {
      const k = Math.round(Number(c?.renglon)) - 1;
      return c?.campo === 'juntarEn' && c.valor != null && c.valor !== '' && conDescuentoEncima.has(k) && !regaloDe.has(k);
    });
    cambios = cambios.filter((c: any) => !sinJuntar.includes(c));
    const conMarcas = fotoItemsVivos.current.map((x: any, k: number) => (regaloDe.has(k) ? { ...x, _regaloDe: regaloDe.get(k) } : x));
    const r00 = aplicarCambiosIA(conMarcas, cambios, esRenglonDescuento);
    // la marca sirve solo para esta vuelta
    const r0 = { ...r00, items: r00.items.map((x: any) => (x && '_regaloDe' in x ? (({ _regaloDe, ...resto }: any) => resto)(x) : x)) };
    r0.descartados.push(...sinJuntar.map((c: any) => ({ ...c, porque: 'tiene un descuento aplicado en otro renglón de la factura' })));
    // una regla aplicada sola no puede dejar un renglón a diez veces su costo
    const freno = automatico ? frenarReglasAbsurdas(fotoItemsVivos.current, r0.items, r0.registros) : { items: r0.items, registros: r0.registros, frenados: [] as number[] };
    const r = { ...r0, items: freno.items, registros: freno.registros };
    // las reglas de la cuenta (9/11/2026): el chat puede aceptar la diferencia
    // con un motivo y decidir si las percepciones van al costo
    const reglas: { renglon: null; campo: string; antes: unknown; despues: unknown; motivo: string }[] = [];
    for (const c of cambiosPie ?? []) {
      const motivo = String(c?.motivo ?? '').slice(0, 300);
      if (c?.campo === 'aceptarDiferencia') {
        const monto = c.valor == null || Number(c.valor) === 0 ? null : Math.abs(Number(c.valor));
        if (monto != null && (!Number.isFinite(monto) || !motivo.trim())) continue;
        reglas.push({ renglon: null, campo: 'aceptarDiferencia', antes: diferenciaAceptada?.monto ?? null, despues: monto, motivo });
        setDiferenciaAceptada(monto == null ? null : { monto, motivo });
      } else if (c?.campo === 'percepcionesAlCosto') {
        const si = Number(c.valor) !== 0 && c.valor !== false;
        reglas.push({ renglon: null, campo: 'percepcionesAlCosto', antes: percepcionesAlCosto, despues: si, motivo });
        setPercepcionesAlCosto(si);
      }
    }
    const pie = (cambiosPie ?? [])
      .filter((c: any) => CAMPOS_PIE.includes(c?.campo) && (c.valor == null || (Number.isFinite(Number(c.valor)) && Number(c.valor) >= 0)))
      .map((c: any) => ({ renglon: null, campo: String(c.campo), antes: fotoImpVivo.current?.[c.campo] ?? null, despues: c.valor == null ? null : Number(c.valor), motivo: String(c.motivo ?? '').slice(0, 300) }));
    if (r.registros.length) {
      const conIva = new Set(r.registros.filter((g) => g.campo === 'iva').map((g) => g.renglon - 1));
      setFotoItems(r.items.map((x, j) => (conIva.has(j) ? { ...x, alicuotaElegida: null } : x)));
    }
    if (pie.length) setFotoImp((x: any) => { const y = { ...x }; for (const c of pie) y[c.campo] = c.despues; return y; });
    const todos = [...r.registros, ...pie, ...reglas];
    anotar(quien, todos);
    // los renglones que agrega el chat (un turno automático no agrega nada)
    const nuevosValidos = automatico ? [] : (nuevos ?? []).filter((n: any) => String(n?.descripcion ?? '').trim() && Number(n?.cantidad) > 0 && Number(n?.precio) >= 0);
    const agregados = nuevosValidos.length ? agregarRenglones(nuevosValidos, quien, r.registros.length ? r.items : fotoItemsVivos.current) : null;
    const tocados = [...new Set([...r.registros.map((g) => g.renglon - 1), ...(agregados?.indices ?? [])])];
    setMarcados(tocados);
    if (tocados.length) setTimeout(() => setMarcados([]), 5000);
    // lo que no se pudo aplicar se dice, con el porqué (antes se perdía en silencio)
    const noAplicados = r.descartados.map((c: any) => {
      const fila = fotoItemsVivos.current[Math.round(Number(c?.renglon)) - 1];
      const porque = !fila ? 'ese renglón no existe'
        : esRenglonDescuento(fila) ? 'en un renglón de descuento solo se puede elegir si se aplica o no'
        : c.porque ? String(c.porque)
        : c.campo === 'ingresa' ? 'el renglón no tiene producto del catálogo elegido'
        : c.campo === 'entraComo' ? 'el renglón no tiene unidades por bulto'
        : 'el valor no es válido para ese dato';
      return `Renglón ${c?.renglon ?? '?'} · ${NOMBRE_DATO[String(c?.campo)] ?? c?.campo ?? ''}: ${porque}`;
    });
    for (const n of freno.frenados) noAplicados.push(`Renglón ${n}: la regla lo dejaba a un costo muy lejos del que tiene el producto en el catálogo, así que quedó como se leyó`);
    const aplicados = [...todos, ...(agregados?.registros ?? [])].map((c) => describirCambio(c));
    // el producto de cada renglón agregado, si el chat lo nombró
    for (const [k, n] of nuevosValidos.entries()) {
      if (!agregados || !String(n?.producto ?? '').trim()) continue;
      const idx = agregados.primero + k;
      const { elegido, opciones } = await productoDelChat(String(n.producto));
      if (!elegido) {
        noAplicados.push(opciones.length
          ? `Renglón ${idx + 1} · producto: hay ${opciones.length} que pueden ser «${n.producto}»: ${opciones.slice(0, 5).map((p) => p.nombre).join(' · ')}. Decí cuál.`
          : `Renglón ${idx + 1} · producto: no encontré «${n.producto}» en el catálogo. Buscalo en el renglón o dalo de alta.`);
        continue;
      }
      vincularProducto(idx, elegido);
      const reg = { renglon: idx + 1, campo: 'producto', antes: null, despues: elegido.nombre, motivo: String(n.motivo ?? '').slice(0, 300) };
      anotar('IA', [reg]);
      aplicados.push(describirCambio(reg));
    }
    // un turno automático (las reglas del proveedor) no cambia productos: eso lo pide una persona
    for (const c of automatico ? [] : deProducto) {
      const k = Math.round(Number(c?.renglon)) - 1;
      const fila = fotoItemsVivos.current[k];
      if (!fila || esRenglonDescuento(fila)) { noAplicados.push(`Renglón ${c?.renglon ?? '?'} · producto: ese renglón no existe o es un descuento`); continue; }
      const { elegido, opciones } = await productoDelChat(String(c.valor ?? ''));
      if (!elegido) {
        noAplicados.push(opciones.length
          ? `Renglón ${k + 1} · producto: hay ${opciones.length} que pueden ser «${c.valor}»: ${opciones.slice(0, 5).map((p) => p.nombre).join(' · ')}. Decí cuál.`
          : `Renglón ${k + 1} · producto: no encontré «${c.valor}» en el catálogo. Buscalo en el renglón o dalo de alta.`);
        continue;
      }
      const antes = fila.nombre ?? null;
      vincularProducto(k, elegido);
      const reg = { renglon: k + 1, campo: 'producto', antes, despues: elegido.nombre, motivo: String(c.motivo ?? '').slice(0, 300) };
      anotar('IA', [reg]);
      aplicados.push(describirCambio(reg));
    }
    return { aplicados, noAplicados };
  };
  // LA MEMORIA DEL ARTÍCULO (11/11/2026). Leandro: «memoria para cada proveedor …
  // para que no falle más». Factura recién leída: cada artículo que ya vino de
  // este proveedor entra como la última vez (bultos, lo que trae cada uno, cómo
  // entra, los kilos por pieza). Lo decide la cuenta, no la IA: se aplica solo
  // si lo que entra es cantidad × el factor guardado y el renglón sigue dando el
  // importe impreso. Queda en «Cambios» a nombre de «Memoria» y se deshace igual.
  //
  // LA FORMA DEL PROVEEDOR (17/11/2026). Leandro: «no aprende: cuando vuelve a
  // cargar otra del mismo proveedor se vuelve a confundir en lo mismo». De 555
  // renglones registrados, 488 eran artículos que venían por primera vez: la
  // ficha del artículo no los conoce. Lo que se repite es cómo escribe el papel
  // ese proveedor. Para el artículo nuevo que dice «×N» y quedó sin decidir, se
  // usa lo que pasó siempre con los demás artículos suyos (lib/forma-proveedor.ts),
  // con los mismos candados: la cuenta del renglón tiene que cerrar y el costo no
  // puede quedar lejos del catálogo.
  //
  // LO QUE LA CUENTA YA PRUEBA (19/11/2026). Leandro: «todo lo que es cajas entra
  // en sueltas; se lo explicamos y lo corrige, no lo aprende». El renglón «×N» que
  // el lector midió como caja (el precio ÷ N cuadra con el costo del producto)
  // entra como caja que se abre en cualquier proveedor, aunque sea su primera
  // factura y aunque todavía no se sepa cuál es (lib/forma-proveedor.ts,
  // fichaPorCuenta). Sin proveedor no se le pide nada a la API.
  const aplicarFichas = async (): Promise<{ aplicados: string[]; yaEstaban: number; noCierran: number[]; porForma: number[]; porCuenta: number[]; renglones: number[] } | null> => {
    const pid = f?.proveedorId;
    const pedidas = fotoItemsVivos.current;
    if (!pedidas.length) return null;
    try {
      let d: any = {};
      if (pid) {
        const r = await fetch('/api/entrada-foto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accion: 'fichas', proveedorId: pid, renglones: pedidas.map((i: any) => ({ descripcion: i.descripcion, sku: i.sku || null })) }),
        });
        // sin la memoria del proveedor igual decide la cuenta de cada renglón
        if (r.ok) d = await r.json().catch(() => ({}));
      }
      const filas = fotoItemsVivos.current;
      // si la tabla cambió mientras se pedían (otro proveedor, otra lectura), no se toca nada
      if (filas.length !== pedidas.length || filas.some((x: any, k: number) => x.descripcion !== pedidas[k].descripcion)) return null;
      const nombreProveedor = pid ? provList.find((p: any) => p.id === pid)?.razon_social ?? null : null;
      const fichasApi = Array.isArray(d?.fichas) && d.fichas.length === filas.length ? d.fichas : filas.map(() => null);
      const conForma = fichasConForma(filas, fichasApi, Array.isArray(d?.antecedentes) ? d.antecedentes : [], nombreProveedor);
      // lo que ya tocó una persona (o el chat) no se vuelve a decidir
      const tocados = renglonesTocados();
      const libres = conForma.fichas.map((x, k) => (tocados.has(k + 1) ? null : x));
      const { cambios, aplicadas, yaEstaban, noCierran } = cambiosDeFichas(filas, libres, esRenglonDescuento);
      if (!cambios.length) return { aplicados: [], yaEstaban: yaEstaban.length, noCierran, porForma: [], porCuenta: [], renglones: [] };
      // los que el freno del costo va a dejar como se leyeron no se cuentan como cargados
      const prueba = aplicarCambiosIA(filas, cambios, esRenglonDescuento);
      const frenados = new Set(frenarReglasAbsurdas(filas, prueba.items, prueba.registros).frenados);
      const res = await aplicarIA(cambios, [], true, 'Memoria');
      const quedaron = (lista: number[]) => lista.filter((n) => aplicadas.includes(n) && !frenados.has(n));
      return { aplicados: res.aplicados, yaEstaban: yaEstaban.length, noCierran, porForma: quedaron(conForma.porForma), porCuenta: quedaron(conForma.porCuenta), renglones: aplicadas.filter((n) => !frenados.has(n)) };
    } catch { return null; }
  };
  // deshace UN cambio: vuelve ese dato a como estaba (los demás quedan)
  const deshacerCambio = (c: CambioHecho) => {
    // un renglón agregado: deshacerlo es sacarlo (se busca por su id, no por el número)
    if (c.campo === 'renglonNuevo') {
      setFotoItems((xs) => xs.filter((x) => x?.agregado?.id !== c.antes));
      setCambiosFactura((xs) => xs.map((y) => (y.id === c.id ? { ...y, deshecho: true } : y)));
      return;
    }
    if (c.campo === 'revisado') setRevisionOk((xs) => xs.filter((t) => t !== c.motivo));
    // lo sin cargo que se separó (21/11/2026): vuelve a juntarse con ese renglón
    if (c.campo === 'sinCargo' && c.renglon != null) {
      const k = c.renglon - 1;
      setFotoItems((xs) => juntarRegalos(xs, paresDeRegalo(xs, atribuirDescuentos(xs).destinos).map((p) => ({ ...p, en: k })), esRenglonDescuento).items);
      setCambiosFactura((xs) => xs.map((y) => (y.id === c.id ? { ...y, deshecho: true } : y)));
      return;
    }
    // juntado en otro renglón (18/11/2026): vuelve a ser un renglón aparte, o vuelve a juntarse
    if (c.campo === 'juntarEn' && c.renglon != null) {
      const k = c.renglon - 1;
      setFotoItems((xs) => (c.despues != null
        ? separarRenglon(xs, k)
        : aplicarCambiosIA(xs, [{ renglon: c.renglon as number, campo: 'juntarEn', valor: c.antes }], esRenglonDescuento).items));
      setCambiosFactura((xs) => xs.map((y) => (y.id === c.id ? { ...y, deshecho: true } : y)));
      return;
    }
    if (c.renglon == null && c.campo === 'aceptarDiferencia') {
      setDiferenciaAceptada(c.antes == null ? null : { monto: Number(c.antes), motivo: 'vuelta atrás' });
    } else if (c.renglon == null && c.campo === 'percepcionesAlCosto') {
      setPercepcionesAlCosto(!!c.antes);
    } else if (c.renglon == null) {
      setFotoImp((x: any) => ({ ...x, [c.campo]: c.antes }));
    } else {
      const k = c.renglon - 1;
      setFotoItems((xs) => xs.map((x, j) => {
        if (j !== k) return x;
        if (c.campo === 'noAplicar') return { ...x, noAplicar: !!c.antes };
        if (c.campo === 'ingresa') return { ...x, incluir: !!c.antes };
        if (c.campo === 'kilos') return x.antesDePeso ? { ...x, ...x.antesDePeso, porPeso: false, antesDePeso: null } : x;
        if (c.campo === 'recibidas') return { ...x, recibidoAMano: c.antes == null || c.antes === '' ? null : Number(c.antes) };
        if (c.campo === 'llevaInternos') return { ...x, llevaInternos: c.antes == null || c.antes === '' ? null : !!c.antes };
        if (c.campo === 'costoFinal') return { ...x, costoManual: c.antes == null || c.antes === '' ? null : Number(c.antes) };
        // el producto que cambió el chat: el renglón vuelve a quedar sin vincular (se elige de nuevo)
        if (c.campo === 'producto') return { ...x, sku: '', nombre: null, incluir: false, sugerido: false, costoCatalogo: null, precioActual: null };
        if (c.campo === 'revisado') return x;
        if (c.campo === 'impuestoInternoUnitario') {
          if (c.antes == null || c.antes === '') return { ...x, fraccionNeta: null, netoDelPapel: null, internosDelPapel: null };
          return conInternoDelPapel(x, Number(c.antes)) ?? x;
        }
        const papel: Papel = { ...(x.papel ?? papelDeLectura(x)) };
        if (c.campo === 'entraComo') {
          const de = Number(papel.uxb);
          const entra: EntraComo = c.antes === 'cajas' && de > 1 ? { como: 'cajas', de } : c.antes === 'abiertas' && de > 1 ? { como: 'abiertas', de } : c.antes === 'unidades' ? { como: 'unidades' } : null;
          return aplicarPapel(x, papel, entra);
        }
        // un dato del papel vuelve como se cambió: por la misma cuenta que lo tradujo
        const vuelta = cambiarDatoDelPapel(x, c.campo as CampoPapel | 'precioPor', c.campo === 'precioPor' ? c.antes : c.antes == null || c.antes === '' ? null : Number(c.antes));
        return typeof vuelta === 'string' ? x : vuelta;
      }));
    }
    setCambiosFactura((xs) => xs.map((y) => (y.id === c.id ? { ...y, deshecho: true } : y)));
  };
  // a dónde va cada renglón de descuento, en palabras (para la tabla y la IA)
  const textoDestino = (idx: number) => {
    const g = grupoDeDescuento.get(idx);
    if (g) return `repartido en ${g.n} renglones${g.pct ? ` (${g.pct}%)` : ''}`;
    const d = destinoDeDescuento.get(idx);
    if (d) return d.motivo === 'regalo' ? `regalo: renglón ${d.renglon + 1} sin cargo` : d.motivo === 'devolucion' ? `rebaja la devolución del renglón ${d.renglon + 1}` : `al renglón ${d.renglon + 1}`;
    return 'sin destino';
  };
  const noCierranTabla = itemsCalc
    .map((i: any, idx: number) => ({ i, idx }))
    .filter(({ i }) => !i._esDescuento && !i.porPeso && !i.juntadoEn && i.papel && !cuentaDelPapel(i.papel).cierra);
  const sugerenciasChat = [
    ...(noCierranTabla.length ? [`¿Por qué no cierra el renglón ${noCierranTabla[0].idx + 1}?`] : []),
    ...(itemsCalc.some((i: any) => !i._esDescuento && i.papel && entraDeRenglon(i, i.papel) === null) ? ['Los bultos de esta factura entran en unidades'] : []),
    ...(ivaFactura && ivaFactura.estado === 'no_cierra' ? ['El IVA no me da con el pie, revisalo'] : []),
    // LO AGREGADO A MANO NO CAMBIA LA CARGA (17/11/2026, Leandro: «sí, ignorarlo
    // siempre»). Cuando sí hay que tomarlo, es un toque: la IA lo aplica y dice qué tomó.
    ...(String(foto?.notasManuscritas ?? '').trim() ? ['Tomá lo que está anotado a mano en el papel'] : []),
    'Revisá la factura entera contra el papel',
  ];
  const controlesParaIA = () => ({
    // lo escrito a mano sobre el papel (4/11/2026): el chat no lo veía y no
    // entendía «ingresaron 3 bultos» ni las devoluciones anotadas. Desde el
    // 17/11/2026 lo ve pero no lo aplica por su cuenta: solo si la persona lo pide.
    notasManuscritas: foto?.notasManuscritas ?? null,
    sumaRenglones: Math.round(sumaRenglones * 100) / 100,
    netoDelPie: netoDoc,
    ivaDelPie: ivaDoc,
    totalDelPie: totalDoc,
    iva: ivaFactura ? (ivaFactura.estado === 'cierra' || ivaFactura.estado === 'no_cierra' ? { estado: ivaFactura.estado, diferencia: ivaFactura.diferencia } : { estado: ivaFactura.estado }) : 'no discrimina IVA',
    renglonesQueNoCierran: noCierranTabla.map(({ idx }) => idx + 1),
    descuentosSinDestino: sinAtribuir.map((x) => x.descripcion),
    // a qué renglones van los impuestos internos (3/11/2026)
    impuestosInternos: impIntDoc > 0 ? textoInternos(internos, impIntDoc, pesos, (k) => renglonesInternos[k].idx + 1) : null,
    // una percepción con base menor que el neto, aplicada entera a todos los renglones (5/11/2026)
    percepciones: ivaConAlicuotas && cargaPerc.enteras.length ? textoPercepcionesEnteras(cargaPerc, pesos) : null,
    // LA cuenta de la factura (9/11/2026): la misma que ve la persona y la única que traba por plata
    cuentaDeLaFactura: cuentaParaIA(cuenta),
    // lo que el control antes de registrar todavía frena (10/11/2026): el chat lo explica y lo corrige si la persona lo pide
    antesDeRegistrar: revisionPendiente.map((a) => a.texto),
    // LO QUE APAGA EL BOTÓN (19/11/2026). Ana preguntó cuatro veces «¿por qué no
    // puedo registrar?» y el chat le contestó cuatro veces «no hay nada que
    // trabe»: veía los avisos pero no sabía que apagaban el botón. Es la misma
    // lista que la pantalla escribe al lado del botón («Para registrar: …»).
    paraRegistrar: (soloLaFactura || esNotaCredito ? faltanConciliar : faltanEntrada).map((x) => x.texto),
    percepcionesAlCosto,
    diferenciaAceptada,
  });
  // al registrar: la constancia de quién cambió qué (si no hubo cambios, nada)
  // y TODOS los renglones de la factura para el historial del proveedor (8/10/2026)
  const renglonesParaHistorial = () => itemsCalc.map((i: any, idx: number) => {
    const p = i.papel as Papel | null;
    const entra = p ? entraDeRenglon(i, p) : null;
    return {
      renglon: idx + 1,
      sku: i.sku || null,
      codigoProveedor: i.codigo ?? null,
      descripcion: i.descripcion,
      bultos: p?.bultos ?? null, unidadesPorBulto: p?.uxb ?? null, sueltas: p?.sueltas ?? null,
      unidades: p ? cuentaDelPapel(p).unidades : numImp(i.cantidad) || null,
      precio: p?.precio ?? (numImp(i.precio) || null),
      bonificacionPct: p?.desc ?? (i.bonificacionPct != null ? numImp(i.bonificacionPct) : null),
      alicuotaIva: p?.iva ?? (i.alicuotaIva != null ? numImp(i.alicuotaIva) : null),
      importe: p?.importe ?? (i.importe != null && i.importe !== '' ? numImp(i.importe) : null),
      entraComo: i.juntadoEn ? `junto en el ${i.juntadoEn}` : i._esDevolucion ? 'devolución' : soloPrecioDe(i) ? 'solo precio' : i.porPeso ? 'peso' : entra?.como ?? null,
      cantidadStock: i._esDevolucion ? (i.incluir && i.sku ? -Math.abs(numImp(i.cantidad)) : 0) : soloPrecioDe(i) ? 0 : cantidadQueEntra(i) || null,
      // lo facturado en unidades de stock, sin restar lo que faltó: de acá aprende la ficha del artículo (11/11/2026)
      cantidadEntera: i._esDevolucion || i._esDescuento || soloPrecioDe(i) ? null : numImp(i.cantidad) || null,
      costoUnitario: !i._esDescuento && !i._esDevolucion && i.sku ? costoFinal(i, idx) : null,
      incluido: !!(i.incluir && i.sku),
      esDescuento: !!i._esDescuento,
      // lo escribió una persona (o el chat) en la pantalla: la ficha del artículo no aprende de él (19/11/2026)
      aMano: !!i.agregado,
    };
  });
  const registrarConConstancia = async (body: any) => {
    const renglones = renglonesParaHistorial();
    const d = await post(body);
    // la mercadería entró pero la factura o sus renglones no se guardaron: se dice (11/11/2026, antes pasaba callado)
    if (d?.facturaError) onAvisoTrasRegistrar?.(`La mercadería entró al stock, pero la factura no se pudo guardar (${d.facturaError}). Cargala desde Facturas de compra.`);
    else if (d?.renglonesFacturaError) onAvisoTrasRegistrar?.(`La factura quedó registrada, pero no se pudo guardar el detalle de sus renglones (${d.renglonesFacturaError}). Avisale a MetoGroup.`);
    const sinRestar = (d?.devoluciones?.sinRestar ?? []) as { sku: string; cantidad: number; motivo: string }[];
    if (sinRestar.length) {
      onAvisoTrasRegistrar?.(`La entrada quedó registrada, pero estas devoluciones no se pudieron restar del stock: ${sinRestar.map((x) => `${x.sku} × ${x.cantidad} (${x.motivo})`).join(' · ')}. Ajustalas a mano desde Stock.`);
    }
    if (d && f.proveedorId) {
      fetch('/api/entrada-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'historial', id: foto?.lecturaId ?? 'sin-lectura', proveedorId: f.proveedorId,
          numero: foto?.comprobante?.numero ?? null, fecha: normFechaIso(foto?.comprobante?.fecha) ?? null, renglones,
        }),
      }).catch(() => {});
    }
    const vigentes = cambiosFactura.filter((c) => !c.deshecho);
    if (d && foto?.lecturaId && vigentes.length) {
      fetch('/api/entrada-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'revision', id: foto.lecturaId, proveedorId: f.proveedorId || undefined, numero: foto.comprobante?.numero ?? undefined,
          cambios: vigentes.map(({ quien, cuando, renglon, campo, antes, despues, motivo }) => ({ quien, cuando, renglon, campo, antes, despues, motivo })),
        }),
      }).catch(() => {});
    }
    return d;
  };

  // CORREGIR LA FACTURA REGISTRADA con lo que dice esta carga (20/11/2026): primero se
  // muestra qué cambia (sin tocar nada) y, si se confirma, se corrige (o se pide, si quien
  // carga no es gerente ni dueño). El stock, el costo y el precio de venta se acomodan solos.
  const corregirRegistrada = async (body: any) => {
    if (!registrada?.corregible) return null;
    const { accion: _registrar, ...datos } = body;
    const r = await fetch('/api/compras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'corregirConCarga', id: registrada.id, ...datos, soloVer: true }) });
    const vista = await r.json().catch(() => ({}));
    if (!r.ok) { await confirmar({ titulo: 'No se puede corregir así', texto: vista?.message ?? 'No pude ver qué cambia.', textoConfirmar: 'Entendido' }); return null; }
    if (vista.nada) { await confirmar({ titulo: 'No hay nada para corregir', texto: 'Lo que dice esta carga es igual a lo que se registró.', textoConfirmar: 'Entendido' }); return null; }
    const lineas: string[] = [...(vista.renglones ?? []), ...(vista.encabezado ?? [])];
    const ok = await confirmar({
      titulo: `Corregir la factura ${registrada.numero}`,
      texto: (
        <div className="space-y-2">
          <p>Esto cambia respecto de lo que se registró:</p>
          <ul className="list-disc space-y-0.5 pl-5">{lineas.map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="text-tinta/70">El stock, el costo y el precio de venta se acomodan solos. Lo que ya se vendió no se puede restar: te aviso si pasa.</p>
        </div>
      ),
      textoConfirmar: 'Sí, corregir',
    });
    if (!ok) return null;
    const d = await post({ accion: 'corregirConCarga', id: registrada.id, ...datos });
    if (!d) return null;
    const sin = ((d.sinRestar ?? []) as any[]);
    onAvisoTrasRegistrar?.(d.pedido
      ? `Pedido de corrección de la factura ${registrada.numero} enviado: lo aprueba un dueño y le llega a la campanita. Hasta entonces queda como se registró.`
      : `Factura ${registrada.numero} corregida: ${lineas.join(' · ')}.${sin.length ? ` No se pudo restar todo porque ya se había vendido: ${sin.map((x: any) => `${x.producto ?? x.nombre ?? 'un producto'} (faltaron ${x.falta ?? '?'})`).join(', ')}.` : ''}`);
    const vigentes = cambiosFactura.filter((c) => !c.deshecho);
    if (foto?.lecturaId && vigentes.length) {
      fetch('/api/entrada-foto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'revision', id: foto.lecturaId, proveedorId: f.proveedorId || undefined, numero: foto.comprobante?.numero ?? undefined,
          cambios: vigentes.map(({ quien, cuando, renglon, campo, antes, despues, motivo }) => ({ quien, cuando, renglon, campo, antes, despues, motivo })) }),
      }).catch(() => {});
    }
    return d;
  };

  // Reconciliación: el costo a stock nunca puede superar el valor de la mercadería
  // con IVA (ni el total). Si lo hace, hay un error y se bloquea Registrar.
  const inclItems = itemsCalc.filter((i: any) => i.incluir && !i._esDescuento && !i._esDevolucion);
  // lo que sale del stock: las devoluciones tildadas y con producto (3/11/2026)
  const devolucionesARestar = itemsCalc.filter((i: any) => i._esDevolucion && i.incluir && i.sku);
  // lo que volvió en la entrega (pintado o anotado a mano): la factura no se
  // paga hasta que llegue la nota de crédito (4/11/2026)
  // una nota de crédito del proveedor: se registra como NC, sin mover stock, y
  // libera la factura que la esperaba
  const esNotaCredito = String(foto?.comprobante?.tipo ?? '').startsWith('nota_credito');
  // LLEGÓ UNA PARTE (4/11/2026, Oxxon): la factura cobra 4 bultos × 8 + 4 = 36
  // Pronto Manzana y la nota a mano dice «ingresaron 3 bultos» → entran 28. El
  // papel, el importe y el costo por unidad no cambian (la factura se paga
  // entera cuando llegue la nota de crédito por las 8 que faltaron).
  // POR PESO SE CUENTA EN KILOS (18/11/2026, Conallison: «entraron 3,475 kg» de 4,52
  // de rack). Lo facturado, lo que faltó y lo que entra salen de una sola cuenta
  // (lib/tabla-factura): antes un renglón pasado a peso se medía contra las piezas
  // del papel y la pantalla rechazaba los kilos.
  const unidadesFacturadas = facturadoDe;
  const faltanDe = faltanteDe;
  const enKilos = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 });
  const devueltosAMano = [
    ...fotoItems.filter((i: any) => i.devueltoAMano && !i.incluir)
      .map((i: any) => ({ descripcion: String(i.descripcion ?? ''), importe: i.importe != null && i.importe !== '' ? Math.abs(numImp(i.importe)) : null })),
    // lo que faltó también se cobra hasta la nota de crédito
    ...fotoItems.filter((i: any) => i.incluir && faltanDe(i) > 0)
      .map((i: any) => ({
        descripcion: `${String(i.descripcion ?? '')}: faltaron ${enKilos(faltanDe(i))} de ${enKilos(unidadesFacturadas(i))}${i.porPeso ? ' kg' : ''}`,
        importe: Math.abs(numImp(i.importe)) > 0 ? Math.round((Math.abs(numImp(i.importe)) * faltanDe(i) / unidadesFacturadas(i)) * 100) / 100 : null,
      })),
  ];
  const sumaCostos = inclItems.reduce((s, i) => s + numImp(i.cantidad) * costoFinal(i), 0);
  // lo que los costos dan de más por aplicar una percepción entera a todos los
  // renglones (5/11/2026): está explicado en un cartel y no traba el registro
  const excesoPerc = ivaConAlicuotas ? cargaPerc.exceso : 0;
  // Si los renglones leídos no suman el neto del pie, la IA leyó otra columna
  // (la de con IVA, o el total del renglón en vez del unitario). El factor sale
  // de dividir el pie por esa suma, así que un renglón mal leído ensucia el
  // costo de TODOS sin que se note: el total cierra igual. Es la causa más
  // común de "el costo no me da".
  // Lo que los renglones TENDRÍAN que sumar: el neto más lo que se descontó en
  // el pie (el descuento se aplica después de sumar los renglones).
  // Las rebajas que el operador eligió no aplicar ya están en la suma de los
  // renglones, en negativo (18/11/2026): no se suman acá.
  const netoEsperado = netoDoc != null ? netoDoc + descuentoGlobalDoc : null;
  const desvioRenglones = netoEsperado != null && netoEsperado > 0 && sumaRenglones > 0
    ? sumaRenglones / netoEsperado - 1
    : null;
  const columnaSospechosa = desvioRenglones != null && Math.abs(desvioRenglones) > 0.02;
  // Renglones que la IA leyó como bulto y siguen sin convertir. No bloquea
  // —puede que el producto vinculado sea el bulto— pero tiene que estar a la
  // vista antes de apretar Registrar. Los resueltos (ya en unidades, pasados a
  // unidades o dejados en cajas) no cuentan (6/10/2026).
  const bultosSinResolver = inclItems.filter((i) => estadoDelBulto(i) === 'pendiente').length;
  // el aviso nombra las presentaciones (×14, ×24) en vez de decir "×N"
  const presentacionesSinResolver = [...new Set(inclItems.filter((i) => estadoDelBulto(i) === 'pendiente').map((i) => Math.round(numImp(i.unidadesPorBulto))))];
  const descuentosDesmedidos = inclItems.filter((i: any) => descuentoDesmedido(i)).length;

  // El mismo producto puede venir en DOS renglones: el que se paga y el
  // bonificado. Si se mandan sueltos, la entrada fija el costo dos veces para
  // el mismo SKU y gana el último — que suele ser el de cero. Se fusionan: la
  // cantidad se suma y el costo es el promedio ponderado, que es exactamente
  // "prorratear las cajas sin cargo para bajar el costo".
  // El 10+1 abarata a TODO el grupo que lo ganó, no solo a su varietal.
  //
  // El arreglo real del proveedor es "comprá 10 cajas de la línea, llevate 1
  // gratis". Esa caja la ganaron todos los varietales, y el costo se reparte
  // entre las 11. ¿Cuál es el grupo? Está impreso: los renglones con el MISMO
  // precio de lista. En Wiwo, la Monteagrelo gratis comparte precio con
  // Malbec, Cabernet y Franc — ese es su grupo; la Cupra Rose gratis solo con
  // la Rose paga, y el Pinot (otro precio) queda afuera. Espejo probado de
  // costearConGruposPromo en el servidor (bultos.spec.ts).
  const fusionarPorSku = (xs: any[]) => {
    const claveP = (i: any) => String(Math.round(numImp(i.precio) * 100));
    const grupos = new Map<string, { pagado: number; unidades: number; tieneGratis: boolean }>();
    for (const i of xs) {
      const k = claveP(i);
      const g = grupos.get(k) ?? { pagado: 0, unidades: 0, tieneGratis: false };
      const cant = numImp(i.cantidad);
      g.pagado += cant * costoFinal(i);
      g.unidades += cant;
      // lo sin cargo ya juntado con su pago (21/11/2026) también lo ganó el grupo
      if (esSinCargo(i) || sinCargoDe(i) > 0) g.tieneGratis = true;
      grupos.set(k, g);
    }
    const costoDeLinea = (i: any) => {
      const g = grupos.get(claveP(i))!;
      return g.tieneGratis && g.unidades > 0 && prorrateoAut ? g.pagado / g.unidades : costoFinal(i);
    };
    const porSku = new Map<string, any>();
    for (const i of xs) {
      // al stock entra lo que llegó (anotado a mano), al costo por unidad del papel
      const cant = cantidadQueEntra(i);
      const costo = costoDeLinea(i);
      const enPromo = grupos.get(claveP(i))!.tieneGratis && !!prorrateoAut;
      const prev = porSku.get(i.sku);
      // en unidades de stock: lo sin cargo juntado es una parte del renglón (12 de 72 bombones = 1 de 6 cajas)
      const gratis = esSinCargo(i) ? cant : sinCargoDe(i) > 0 && facturadoDe(i) > 0 ? Math.round((cant * sinCargoDe(i) / facturadoDe(i)) * 1000) / 1000 : 0;
      if (!prev) {
        porSku.set(i.sku, { ...i, cantidad: cant, _costoTotal: cant * costo, _renglones: 1, _gratis: gratis, _enPromo: enPromo });
      } else {
        prev.cantidad += cant;
        prev._costoTotal += cant * costo;
        prev._renglones += 1;
        prev._gratis += gratis;
        prev._enPromo = prev._enPromo || enPromo;
      }
    }
    return [...porSku.values()].map((i) => ({
      ...i,
      costoUnitario: i.cantidad > 0 ? Math.round((i._costoTotal / i.cantidad) * 100) / 100 : 0,
    }));
  };
  const hayRegalos = inclItems.some((i: any) => esSinCargo(i) || sinCargoDe(i) > 0);
  const itemsFusionados = fusionarPorSku(inclItems.filter((i) => i.sku));
  const skusFusionados = itemsFusionados.filter((i) => i._renglones > 1 || i._enPromo);
  // EL RESUMEN DE LA ENTRADA (18/11/2026, Juan Pablo: «¿cuál va a utilizar?»): lo que
  // se manda al registrar, dicho con el nombre del producto en el sistema, y lo que queda afuera
  const resumenEntran = itemsFusionados.map((i: any) => ({
    sku: String(i.sku), nombre: conCodigo(String(i.nombre ?? i.descripcion ?? ''), i), cantidad: Number(i.cantidad) || 0,
    costo: Number(i.costoUnitario) > 0 ? Number(i.costoUnitario) : null, porPeso: !!i.porPeso, sinCargo: Number(i._gratis) || 0,
    renglones: itemsCalc.map((x: any, k: number) => (x.sku === i.sku && x.incluir && !x._esDescuento && !x._esDevolucion ? k + 1 : 0)).filter(Boolean),
  }));
  const resumenNoEntran = itemsCalc
    .map((i: any, k: number) => ({ i, k }))
    .filter(({ i }) => !i._esDescuento && !i._esDevolucion && !i.juntadoEn && !(i.incluir && i.sku))
    .map(({ i, k }) => ({
      renglon: k + 1, descripcion: String(i.descripcion ?? ''),
      porque: !i.sku ? 'falta elegir el producto' : i.sugerido ? 'falta confirmar el producto que sugirió la IA' : i.devueltoAMano ? 'volvió en la entrega' : 'está destildado',
    }));
  // entradas a $0 que esta factura valoriza, una por producto (10/10/2026)
  const esFacturaFoto = !!foto?.comprobante?.tipo?.startsWith('factura');
  const cruceRemito = esFacturaFoto && remitosEsperando.remitos.length
    ? remitoDeLaFactura(itemsCalc.filter((i: any) => i.sku && !i._esDescuento && !i._esDevolucion).map((i: any) => ({ sku: i.sku, cantidad: cantidadQueEntra(i) })), remitosEsperando.remitos)
    : null;
  const remitoAplicado = cruceRemito && cruceRemito.remito.id !== remitoNoEs ? cruceRemito : null;
  // solo se carga la factura si alguien lo tildó O si es la de un remito que ya entró. El tilde
  // vale si hay un remito que ya sumó al stock: lo que se recibió con foto o escaneando NO sumó
  // (1/12/2026), y cargar solo la factura dejaría esa mercadería sin entrar nunca.
  const soloLaFactura = (soloFactura && remitosEsperando.remitos.length > 0) || !!remitoAplicado;
  const asignadosPrecioCero: Record<string, PendientePrecioCero> = soloLaFactura ? {} : elegirPendientes(itemsFusionados, precioCero);
  const soloPrecioDe = (i: any): PendientePrecioCero | null =>
    i?.sku && i.incluir && !i._esDescuento && !i._esDevolucion && asignadosPrecioCero[i.sku] && soloPrecio[i.sku] !== false ? asignadosPrecioCero[i.sku] : null;
  // el IVA que no cierra con el pie también bloquea: nunca más un promedio
  // lo juntado en otro renglón queda en cero a propósito: no es una lectura incompleta (21/11/2026)
  const lecturaIncompleta = fotoItems.some((i) => !i.juntadoEn && (soloLaFactura || i.incluir) && camposDeLecturaIncompletos(i));
  // internos sin destino: no se registra hasta marcar qué productos los pagan (3/11/2026)
  const internosBloquea = !internosResueltos && inclItems.length > 0;
  // EL CONTROL FINAL (Leandro, 4/11/2026: «no tiene lógica, necesito más y más
  // de esto»). Cada renglón que entra al stock tiene que dar el importe impreso:
  // unidades × precio − su bonificación. Si no da, algo se leyó o se interpretó
  // mal (el Pronto Manzana de Oxxon entraba como 3 unidades siendo 36) y la
  // factura no se registra hasta que alguien lo mire contra el papel.
  const renglonesSinCierre = noCierranTabla.filter(({ i }) => i.incluir && i.sku);
  const sinCierreBloquea = renglonesSinCierre.length > 0 && !sinCierreRevisado;
  // ============================================================
  // LA CUENTA DE LA FACTURA (9/11/2026): una sola, la del papel. Lo que cobra
  // la factura = lo que entra + lo que no entra + lo que volvió o faltó − lo
  // devuelto + lo del pie que no es de ningún renglón. Reemplaza los tres
  // controles sueltos de antes («supera la mercadería», «supera el total», «no
  // alcanza»), que comparaban contra bases distintas. Ver lib/cuenta-factura.ts.
  // Cada renglón vale lo que dice la factura: si una persona fijó el costo a
  // mano, al stock entra el suyo, pero la plata de la factura no cambia.
  // ============================================================
  const costoSegunFactura = (i: any, idx: number) => costoFinal({ ...i, costoManual: null }, idx);
  const partesCuenta: ParteRenglon[] = [];
  itemsCalc.forEach((i: any, idx: number) => {
    if (i._esDescuento) return;
    const renglon = idx + 1;
    const descripcion = String(i.descripcion ?? '');
    if (i._esDevolucion) {
      partesCuenta.push({ renglon, descripcion, tipo: 'devuelto', valor: netoDelRenglon(i) * factorDe(i, idx) });
      return;
    }
    const cant = numImp(i.cantidad);
    if (!(netoDelRenglon(i) > 0) || !(cant > 0)) return;
    const unidad = costoSegunFactura(i, idx);
    if (!(i.incluir && i.sku)) { partesCuenta.push({ renglon, descripcion, tipo: i.devueltoAMano ? 'volvio' : 'no_entra', valor: cant * unidad, unidades: cant }); return; }
    if (soloPrecioDe(i)) { partesCuenta.push({ renglon, descripcion, tipo: 'solo_precio', valor: cant * unidad, unidades: cant }); return; }
    const entra = cantidadQueEntra(i);
    partesCuenta.push({ renglon, descripcion, tipo: 'entra', valor: entra * unidad, unidades: entra });
    if (cant - entra > 0) partesCuenta.push({ renglon, descripcion, tipo: 'falto', valor: (cant - entra) * unidad, unidades: Math.round((cant - entra) * 1000) / 1000 });
  });
  // un descuento que no se aplicó: el renglón cuesta lo de lista y el pie cobra
  // con la rebaja. Vale lo que valdría como renglón, con el MISMO factor de
  // costo que la mercadería (su IVA y sus percepciones): así lo que los costos
  // dan de más es justo lo que se resta, una sola vez (18/11/2026, Nini).
  const descuentosSinAplicar = itemsCalc.reduce((s: number, i: any, idx: number) => {
    if (i._esDescuento) return s + Math.abs(netoDelRenglon(i)) * factorDe(i, idx);
    if (i._esDevolucion || !descuentoDesmedido(i)) return s;
    return s + Math.abs(numImp(i._descuento)) * factorDe(i, idx);
  }, 0);
  // las mismas partes viajan al servidor al registrar: rehace la cuenta con el
  // mismo código y no registra si no cierra (11/11/2026, cuenta-servidor.ts)
  const entradaCuenta = {
    total: totalDoc,
    partes: partesCuenta,
    percepcionesFueraDelCosto: hayDatosFiscales && !percepcionesAlCosto ? percepciones : 0,
    otrosDelPie: otrosDoc,
    excesoPercepciones: excesoPerc,
    descuentosNoAplicados: descuentosSinAplicar,
    aceptada: diferenciaAceptada,
  };
  const cuenta = cuentaDeLaFactura(entradaCuenta);
  // los costos fijados a mano: no cambian la plata, pero se dicen
  const costosAMano = itemsCalc
    .map((i: any, idx: number) => ({ i, idx }))
    .filter(({ i }) => !i._esDescuento && !i._esDevolucion && numImp(i.costoManual) > 0 && i.incluir && i.sku);
  const aceptarDiferencia = (quien: string, monto: number | null, motivo: string) => {
    const antes = diferenciaAceptada?.monto ?? null;
    setDiferenciaAceptada(monto == null ? null : { monto: Math.abs(monto), motivo });
    anotar(quien, [{ renglon: null, campo: 'aceptarDiferencia', antes, despues: monto == null ? null : Math.abs(monto), motivo }]);
  };
  const cuentaBloquea = cuenta.estado === 'no_cierra';
  // ANTES DE REGISTRAR (10/11/2026, lib/revision-factura.ts): otra marca, una
  // cantidad partida, un costo o un precio de venta muy lejos del de hoy. Frena
  // hasta que una persona lo mira y dice «está bien».
  // lo que llegó contra lo que va a entrar (1/12/2026): se decide antes de registrar
  const filasParaConciliar = itemsCalc.map((i: any) => ({ ...i, esDescuento: !!i._esDescuento, esDevolucion: !!i._esDevolucion }));
  const recibidasDeEsta = esNotaCredito ? [] : remitosEsperando.recepciones.filter((r) => (!f.sucursalId || r.sucursalId === f.sucursalId) && (r.prueba || recepcionesElegidas.includes(r.id)));
  const diferenciasRecibido = diferenciasConLoRecibido(filasParaConciliar, recibidasDeEsta);
  const revisionDeLoRecibido = soloLaFactura ? [] : avisosDeLoRecibido(diferenciasRecibido, recibidasDeEsta, (sku) => itemsCalc.findIndex((i: any) => i.sku === sku) + 1);
  const revision = [...revisionDeLoRecibido, ...revisarAntesDeRegistrar(itemsCalc.map((i: any, idx: number) => ({
    renglon: idx + 1,
    descripcion: String(i.descripcion ?? ''),
    producto: i.sku ? String(i.nombre ?? i.sku) : null,
    entra: !!(i.incluir && i.sku) && !i._esDescuento && !i._esDevolucion && !soloPrecioDe(i),
    cantidad: cantidadQueEntra(i),
    porPeso: !!i.porPeso,
    costoNuevo: i._esDescuento || i._esDevolucion ? null : costoFinal(i, idx),
    costoCatalogo: numImp(i.costoCatalogo) || null,
    precioNuevo: i._esDescuento || i._esDevolucion || i.margenPct === '' || i.margenPct == null ? null : redondearPrecio(costoFinal(i, idx) * (1 + Number(i.margenPct) / 100)),
    precioActual: numImp(i.precioActual) || null,
    // vale solo mientras el renglón siga vinculado al mismo producto con el que se registró antes
    vecesRegistradoAsi: i.vinculoRegistrado && i.vinculoRegistrado.sku === i.sku ? i.vinculoRegistrado.veces
      // el producto que eligió la persona al escribir el renglón a mano (19/11/2026)
      : i.elegidoAMano && i.elegidoAMano === i.sku ? YA_REGISTRADO_ASI : 0,
    // la cantidad partida se mira por producto: así entra al stock (fusionarPorSku)
    sku: i.sku ? String(i.sku) : null,
  })))];
  const revisionPendiente = revision.filter((a) => !revisionOk.includes(a.texto));
  const revisionBloquea = revisionPendiente.length > 0;
  const confirmarRevision = (a: { renglon: number; texto: string }) => {
    setRevisionOk((xs) => [...xs, a.texto]);
    anotar('Vos', [{ renglon: a.renglon, campo: 'revisado', antes: null, despues: 'está bien', motivo: a.texto }]);
  };
  const costoBloquea = cuentaBloquea || ivaBloquea || lecturaIncompleta || internosBloquea || sinCierreBloquea || revisionBloquea;

  // Excel/CSV del portal del proveedor → precarga los renglones de la OC
  async function importarPedido(archivo: File) {
    if (!f.proveedorId) { setImportInfo({ conMatch: 0, sinMatch: ['Elegí primero el proveedor'] }); return; }
    setImportando(true);
    setImportInfo(null);
    try {
      const fd = new FormData();
      fd.append('archivo', archivo);
      fd.append('proveedorId', f.proveedorId);
      const r = await fetch('/api/importar-oc', { method: 'POST', body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo leer el archivo');
      const matcheados = (d.items ?? []).filter((i: any) => i.match);
      setItems((xs) => {
        const mapa = new Map(xs.map((x: any) => [x.sku, { ...x }]));
        for (const i of matcheados) {
          const ex = mapa.get(i.match.sku);
          if (ex) ex.cantidad += Number(i.cantidad) || 1;
          else mapa.set(i.match.sku, {
            sku: i.match.sku,
            nombre: i.match.nombre,
            cantidad: Number(i.cantidad) || 1,
            costoUnitario: Number(i.precio) || i.match.costoActual || 0,
          });
        }
        return [...mapa.values()];
      });
      setImportInfo({
        conMatch: matcheados.length,
        sinMatch: (d.items ?? []).filter((i: any) => !i.match).map((i: any) => `${i.descripcion} × ${i.cantidad}`),
      });
    } catch (e) {
      setImportInfo({ conMatch: 0, sinMatch: [e instanceof Error ? e.message : 'Error al importar'] });
    }
    setImportando(false);
  }

  useEffect(() => {
    if (busca.trim().length < 2) return setSug([]);
    const t = setTimeout(async () => { const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(busca)}`); if (r.ok) setSug((await r.json()).items ?? []); }, 250);
    return () => clearTimeout(t);
  }, [busca]);

  // URL local del documento subido, para el visor lado a lado. Se revoca al
  // cambiar de archivo o desmontar, para no dejar memoria colgada.
  useEffect(() => {
    // sin archivo local no se pisa una URL firmada del servidor (lectura abierta desde la bandeja)
    if (!fotoArchivo) { setFotoUrl((u) => (u && u.startsWith('blob:') ? null : u)); return; }
    const url = URL.createObjectURL(fotoArchivo);
    setFotoUrl(url);
    setFotoEsPdf(fotoArchivo.type === 'application/pdf');
    setFotoRot(0);
    setFotoZoom(1);
    return () => URL.revokeObjectURL(url);
  }, [fotoArchivo]);

  // buscador por renglón de la entrada por foto (vincular producto a mano):
  // por nombre, código o PLU. El backend resuelve código de barras exacto y
  // nombre/SKU por texto.
  useEffect(() => {
    if (vinculaIdx == null) return;
    if (vinculaBusca.trim().length < 2) return setVinculaSug([]);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(vinculaBusca)}`);
      if (r.ok) setVinculaSug((await r.json()).items ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [vinculaBusca, vinculaIdx]);

  const esCodigoBarras = (t: string) => /^\d{6,14}$/.test(String(t ?? '').replace(/\s/g, ''));
  // busca el código ya mismo (sin esperar el autocompletar) y, si es de UN producto, vincula
  const vincularPorCodigo = async (idx: number, crudo: string) => {
    const codigo = String(crudo ?? '').replace(/\D/g, '');
    setVinculaIdx(idx); setVinculaBusca(codigo); setAvisoCodigo('');
    const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(codigo)}`);
    const items: any[] = r.ok ? (await r.json()).items ?? [] : [];
    const exactos = items.filter((p) => String(p.codigo ?? '').replace(/\D/g, '') === codigo);
    const elegido = exactos.length === 1 ? exactos[0] : items.length === 1 ? items[0] : null;
    if (elegido) { setCodigoSinProducto(null); vincularProducto(idx, elegido); setEscaneados((xs) => [...new Set([...xs, idx])]); setAvisoCodigo(`Código ${codigo}: ${elegido.nombre}.`); return; }
    setVinculaSug(items);
    if (!items.length) {
      setCodigoSinProducto(codigo);
      setAvisoCodigo(`El código ${codigo} no está en el catálogo: buscá el producto por nombre y queda guardado en él, o dalo de alta.`);
    }
  };

  const verRenglon = (idx: number) => {
    setMarcados([idx]); setTimeout(() => setMarcados([]), 2500);
    document.getElementById(`renglon-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const pasarCodigo = async (crudo: string) => {
    const codigo = String(crudo ?? '').replace(/\D/g, '');
    setCodigoPasado(''); setAUbicar(null);
    if (!esCodigoBarras(codigo)) { setAvisoPasado({ tono: 'atencion', texto: 'Eso no parece un código de barras (tiene que tener entre 6 y 14 números).' }); return; }
    const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(codigo)}`);
    const items: any[] = r.ok ? (await r.json()).items ?? [] : [];
    const producto = items.find((p) => String(p.codigo ?? '').replace(/\D/g, '') === codigo) ?? (items.length === 1 ? items[0] : null);
    if (producto) {
      const ya = fotoItems.map((x: any, k: number) => (x.sku === producto.sku && !esRenglonDescuento(x) ? k : -1)).filter((k) => k >= 0);
      if (ya.length) {
        setEscaneados((xs) => [...new Set([...xs, ...ya])]);
        setAvisoPasado({ tono: 'ok', texto: `${producto.nombre}: renglón ${ya.map((k) => k + 1).join(' y ')}, bien vinculado.` });
        verRenglon(ya[0]);
        return;
      }
    }
    // no hay renglón con ese producto (o el código no está en el catálogo): ¿a cuál va?
    setAUbicar({ codigo, producto });
    setAvisoPasado(null);
  };
  // se eligió el renglón del producto pasado por la pistola
  const ubicarEn = (idx: number) => {
    if (!aUbicar) return;
    const { codigo, producto } = aUbicar;
    setAUbicar(null);
    if (producto) {
      vincularProducto(idx, producto);
      setEscaneados((xs) => [...new Set([...xs, idx])]);
      setAvisoPasado({ tono: 'ok', texto: `Renglón ${idx + 1} vinculado a ${producto.nombre} por el código de barras.` });
    } else {
      // el código no está en el catálogo: se busca el producto en ese renglón y el código queda guardado en él
      setCodigoSinProducto(codigo);
      setVinculaIdx(idx); setVinculaBusca(''); setVinculaSug([]);
      setAvisoCodigo(`El código ${codigo} no está en el catálogo: buscá el producto por nombre y queda guardado en él, o dalo de alta.`);
      setAvisoPasado({ tono: 'atencion', texto: `Código ${codigo}: elegí el producto en el renglón ${idx + 1}.` });
    }
    verRenglon(idx);
  };
  // los renglones que puede ser, los más parecidos primero (por las palabras del nombre)
  const candidatosDe = (producto: any | null) => {
    const palabras = (t: string) => new Set(String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const b = palabras(producto?.nombre ?? '');
    return fotoItems
      .map((x: any, k: number) => ({ x, k, parecido: [...palabras(x.descripcion)].filter((w) => b.has(w)).length }))
      .filter(({ x }) => !esRenglonDescuento(x) && !x.esDevolucion)
      .sort((a, c) => (escaneados.includes(a.k) ? 1 : 0) - (escaneados.includes(c.k) ? 1 : 0) || c.parecido - a.parecido || a.k - c.k);
  };

  // vincula un producto a un renglón leído (y lo tilda para incluirlo)
  const vincularProducto = (idx: number, p: any) => {
    // otro producto a mano: lo escaneado de ese renglón ya no vale (si fue por código, se vuelve a marcar)
    setEscaneados((xs) => xs.filter((k) => k !== idx));
    // el código que se escaneó y no estaba: queda en el producto elegido
    if (codigoSinProducto && p?.sku) {
      const codigo = codigoSinProducto;
      setCodigoSinProducto(null);
      fetch('/api/pos-vincular', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku: p.sku, codigo }) })
        .then(async (r) => { const d = await r.json().catch(() => ({})); setAvisoCodigo(r.ok ? `El código ${codigo} quedó guardado en ${p.nombre}.` : `No guardé el código ${codigo}: ${d?.message ?? 'error'}`); })
        .catch(() => setAvisoCodigo(`No guardé el código ${codigo}.`));
    }
    setFotoItems((xs) => xs.map((x, j) => {
      if (j !== idx) return x;
      const nuevo = { ...x, sku: p.sku, nombre: p.nombre, variacionPct: null, sugerido: false, motivoIa: null, incluir: !x.devueltoAMano, alicuotaCatalogo: p.alicuotaIva != null ? Number(p.alicuotaIva) : null, costoCatalogo: p.costo ?? null, precioActual: p.precio ?? null };
      // otro producto: lo que el lector decidió del «×N» con el costo del anterior ya no vale
      return x.sku === p.sku ? nuevo : alCambiarVinculo(nuevo);
    }));
    setVinculaIdx(null); setVinculaBusca(''); setVinculaSug([]);
  };

  // Alta desde la factura. El renglón que el sistema no reconoce no tiene por
  // qué frenar la carga: se da de alta ahí mismo, con la descripción y el costo
  // que ya se leyeron del papel, y el renglón queda vinculado al producto nuevo.
  // Mandarlos a otra pantalla significaba perder la factura a medio cargar.
  const [altaIdx, setAltaIdx] = useState<number | null>(null);
  const [altaForm, setAltaForm] = useState<any>({ nombre: '', rubro: '', marca: '', codigoBarras: '' });
  const [altaError, setAltaError] = useState('');
  const [creandoProd, setCreandoProd] = useState(false);

  const abrirAlta = (idx: number, i: any) => {
    setAltaIdx(altaIdx === idx ? null : idx);
    setAltaError('');
    setAltaForm({
      nombre: (i.descripcion ?? '').trim(),
      rubro: '',
      marca: '',
      // el código escaneado que no estaba en el catálogo va directo al alta
      codigoBarras: codigoSinProducto ?? (i.codigo ?? '').toString().trim(),
    });
    setCodigoSinProducto(null);
    setVinculaIdx(null);
  };

  const crearDesdeFactura = async (idx: number, i: any) => {
    if (creandoProd || !altaForm.nombre.trim()) return;
    setCreandoProd(true);
    setAltaError('');
    try {
      const costo = costoFinal(i);
      const r = await fetch('/api/producto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: altaForm.nombre.trim(),
          rubro: altaForm.rubro.trim() || undefined,
          marca: altaForm.marca.trim() || undefined,
          codigoBarras: altaForm.codigoBarras.trim() || undefined,
          costo: costo > 0 ? costo : undefined,
          // queda atado al proveedor de ESTA factura, con el texto que trae el
          // papel: la próxima factura suya lo reconoce sola
          proveedores: f.proveedorId ? [{ proveedorId: f.proveedorId, codigoProveedor: (i.codigo ?? '') || undefined, costo: costo > 0 ? costo : undefined }] : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) { setAltaError(d?.message ?? 'No se pudo crear el producto'); return; }
      // el producto nuevo no tiene costo anterior con qué comparar: sin
      // costoCatalogo, si no quedaba el del producto vinculado antes
      setFotoItems((xs) => xs.map((x, j) => j === idx ? alCambiarVinculo({ ...x, sku: d.sku, nombre: altaForm.nombre.trim(), variacionPct: null, sugerido: false, motivoIa: null, incluir: !x.devueltoAMano, costoCatalogo: null }) : x));
      setAltaIdx(null);
    } catch {
      setAltaError('No se pudo crear el producto. Probá de nuevo.');
    } finally {
      setCreandoProd(false);
    }
  };

  // el operador confirma la sugerencia de la IA ("sí, es este") → queda vinculado
  // e incluido; al registrar la entrada se aprende y la próxima vez matchea solo.
  const confirmarSugerencia = (idx: number) =>
    setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, sugerido: false, incluir: !x.devueltoAMano } : x));

  // "no, no es ese" → descarta la sugerencia y abre la búsqueda manual
  const rechazarSugerencia = (idx: number) => {
    setFotoItems((xs) => xs.map((x, j) => j === idx ? alCambiarVinculo({ ...x, sku: '', nombre: null, variacionPct: null, sugerido: false, motivoIa: null, incluir: false, costoCatalogo: null }) : x));
    setVinculaIdx(idx); setVinculaBusca('');
  };

  // alta de proveedor en el momento: si la IA detectó un proveedor que no está en
  // el sistema, lo damos de alta acá mismo (sin salir de la entrada por foto) con
  // la razón social y el CUIT leídos, y lo dejamos seleccionado.
  const [extraProv, setExtraProv] = useState<any[]>([]);
  const [creandoProv, setCreandoProv] = useState(false);
  const [provAviso, setProvAviso] = useState('');
  const provList = [...proveedores, ...extraProv];
  // El proveedor se eligió (o se cambió) con la factura ya en pantalla. 17/11/2026:
  // lo aprendido (memoria y reglas) corre también en ese momento. Los remitos
  // llegan sin proveedor (22 de 36 facturas del 12 al 17/11) y hasta ese día ahí
  // no corría nada: solo se aplicaba sobre una factura que nadie había tocado.
  const proveedorElegidoAca = !!f?.proveedorId && f.proveedorId !== proveedorAlCargar.current;
  // «el proveedor es Bimbo», escrito en el chat de la factura: lo elige la pantalla
  const elegirProveedorDicho = (dicho: string): { elegido: string | null; opciones: string[] } => {
    const r = proveedorPorNombre(dicho, provList.map((p: any) => ({ id: p.id, nombre: String(p.razon_social ?? ''), otro: p.nombre_fantasia ?? null })));
    if (r.elegido) set('proveedorId', r.elegido.id);
    return { elegido: r.elegido?.nombre ?? null, opciones: r.opciones.map((o) => o.nombre) };
  };
  async function crearProveedorDetectado() {
    const det = foto?.proveedor?.detectado;
    if (!det?.nombre) return;
    await crearProveedorYAsignar(det.nombre, det.cuit);
  }
  // «+ Proveedor nuevo» (3/11/2026): siempre a mano, no solo cuando la IA leyó
  // un nombre que no está. Si el sistema lo confundió con otro proveedor, o no
  // leyó el nombre, igual se da de alta y queda asignado a esta factura.
  const [altaProv, setAltaProv] = useState<{ razonSocial: string; cuit: string } | null>(null);
  const abrirAltaProveedor = () => {
    setProvAviso('');
    setAltaProv({ razonSocial: String(foto?.proveedor?.detectado?.nombre ?? ''), cuit: String(foto?.proveedor?.detectado?.cuit ?? '').replace(/\D/g, '') });
  };
  async function crearProveedorYAsignar(razonSocial: string, cuit?: string | null) {
    if (!razonSocial.trim() || creandoProv) return;
    setCreandoProv(true);
    setProvAviso('');
    try {
      const r = await fetch('/api/compras', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'crearProveedor', razonSocial: razonSocial.trim(), cuit: (cuit ?? '').toString().replace(/\D/g, '') || undefined }),
      });
      const d = await r.json();
      if (r.ok && d?.id) {
        setExtraProv((xs) => [...xs, { id: d.id, razon_social: d.razon_social ?? razonSocial.trim(), cuit: d.cuit ?? cuit }]);
        setF((x: any) => ({ ...x, proveedorId: d.id }));
        setAltaProv(null);
      } else {
        setProvAviso(d?.message ?? 'No se pudo dar de alta el proveedor');
      }
    } catch {
      setProvAviso('No se pudo dar de alta el proveedor');
    } finally {
      setCreandoProv(false);
    }
  }

  // precio de venta calculado = costo final × (1 + remarcación%)
  const precioVenta = (i: any) => redondearPrecio(costoFinal(i) * (1 + (Number(i.margenPct) || 0) / 100));

  // % de remarcación GENERAL de la factura: al ponerlo, cascada a TODOS los
  // renglones (pisa el 50% por defecto). Vacío = cada renglón queda como esté.
  const aplicarRemarcacionGeneral = (v: string) => {
    set('margenPct', v);
    if (v !== '') setFotoItems((xs) => xs.map((x) => ({ ...x, margenPct: Number(v) })));
  };

  const cerrar = () => setModal(null);
  const t = modal.tipo;

  // con el documento a la vista, la ventana se ensancha para el layout de dos columnas
  // la revisión de una factura necesita ancho SIEMPRE (haya o no documento al lado).
  // Ojo: el Modal del kit llega como mucho a max-w-3xl ('ancho'); antes esta
  // revisión usaba max-w-6xl. Si el kit suma un ancho mayor, va acá.
  // Recibir y entrada directa también van anchas: su fila (cantidad, costo, %,
  // vencimiento) no entra en 512 px sin dejar el nombre del producto en cero.
  const modalAncho = t === 'entradaFoto' && foto && !foto.error ? 'completo' : t === 'recibir' || t === 'entradaDirecta' ? 'ancho' : 'normal';

  // el título de cada ventana (antes, el <h2> de cada rama)
  const titulo =
    t === 'nuevaOC' ? 'Nueva orden de compra'
    : t === 'rechazar' ? <>Rechazar OC #{modal.oc.numero}</>
    : t === 'rechazarOP' ? <>Rechazar OP #{modal.op.numero}</>
    : t === 'recibir' ? <>Recibir OC #{modal.oc.numero}</>
    : t === 'entradaDirecta' ? 'Entrada directa de mercadería'
    : t === 'entradaFoto' ? (foto?.aMano ? 'Factura cargada a mano' : 'Entrada por foto')
    : t === 'proveedor' ? (modal.prov?.id ? 'Editar proveedor' : 'Nuevo proveedor')
    : t === 'factura' ? 'Registrar factura de proveedor'
    : t === 'pagar' ? <>Nueva orden de pago — {modal.prov.proveedor?.razon_social}</>
    : '';

  // POR QUÉ NO SE PUEDE REGISTRAR (12/11/2026, lib/motivo-registro.ts): al lado
  // del botón va lo que falta y cada cosa lleva a donde se arregla. El botón se
  // apaga si y solo si falta algo.
  const irA = (x: Falta) => {
    if (x.donde === 'renglon' && x.renglon != null) { verRenglon(x.renglon); return; }
    const el = x.donde ? document.getElementById(`registro-${x.donde}`) : null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (el instanceof HTMLSelectElement) el.focus({ preventScroll: true });
  };
  const nombreSucursal = sucursales?.find((s: any) => s.id === f.sucursalId)?.nombre ?? null;
  const renglonIncompleto = (() => {
    const k = fotoItems.findIndex((i) => !i.juntadoEn && (soloLaFactura || i.incluir) && camposDeLecturaIncompletos(i));
    return k >= 0 ? k : null;
  })();
  const faltanEntrada = faltaParaEntrada({
    proveedor: !!f.proveedorId,
    // al corregir una ya registrada (20/11/2026) el stock se acomoda donde entró: no hace falta elegirla
    sucursal: !!f.sucursalId || !!registrada,
    tildadosConProducto: fotoItems.filter((i) => i.incluir && i.sku).length,
    tildadosSinProducto: fotoItems.flatMap((i, k) => (i.incluir && !i.sku ? [k] : [])),
    renglonIncompleto,
    cuentaNoCierra: cuentaBloquea,
    iva: ivaBloquea ? (ivaFactura as any) : null,
    internosSinMarcar: internosBloquea,
    renglonesSinCierre: sinCierreBloquea ? renglonesSinCierre.length : 0,
    avisosAntesDeRegistrar: revisionPendiente.length,
  });
  const faltanConciliar = faltaParaConciliar({
    proveedor: !!f.proveedorId,
    total: fotoImp?.total > 0,
    renglonIncompleto: esNotaCredito ? null : renglonIncompleto,
  });
  const faltanSimple = (conProductos: boolean) => [
    ...(!f.proveedorId ? [{ texto: 'Elegí el proveedor', donde: 'proveedor' as const }] : []),
    ...(!f.sucursalId ? [{ texto: 'Elegí la sucursal', donde: 'sucursal' as const }] : []),
    ...(!conProductos ? [{ texto: 'Agregá al menos un producto', donde: null }] : []),
  ];
  const cambiarSucursal = <button type="button" onClick={() => irA({ texto: '', donde: 'sucursal' })} className={unir(ENLACE, 'text-tinta/60')}>cambiar</button>;
  const entraEn = nombreSucursal ? <>Entra en <b className="text-tinta">{nombreSucursal}</b> · {cambiarSucursal}</> : null;

  // los botones de cada ventana (Cancelar + la acción), fijos abajo aunque el contenido scrollee
  const pie =
    t === 'nuevaOC' ? (
      <Acciones cerrar={cerrar} onOk={() => post({ accion: 'crearOC', proveedorId: f.proveedorId, sucursalId: f.sucursalId, items, fechaEntrega: f.fechaEntrega, condicionPago: f.condicionPago, vencimientoPago: f.vencimientoPago, observaciones: f.observaciones })} okLabel="Crear OC" faltan={faltanSimple(items.length > 0)} ir={irA} info={nombreSucursal ? <>Se entrega en <b className="text-tinta">{nombreSucursal}</b> · {cambiarSucursal}</> : null} />
    ) : t === 'rechazar' ? (
      <Acciones variante="peligro" cerrar={cerrar} onOk={() => post({ accion: 'rechazar', id: modal.oc.id, motivo: f.motivo })} okLabel="Rechazar orden" />
    ) : t === 'rechazarOP' ? (
      <Acciones variante="peligro" cerrar={cerrar} onOk={() => post({ accion: 'rechazarOP', id: modal.op.id, motivo: f.motivo })} okLabel="Rechazar OP" />
    ) : t === 'recibir' ? (
      <Acciones cerrar={cerrar} okLabel="Registrar recepción" onOk={() => post({ accion: 'recibir', id: modal.oc.id, margenPct: f.margenPct ? Number(f.margenPct) : undefined, items: (modal.oc.items ?? []).map((it: any) => ({ sku: it.producto?.sku, cantidad: Number(recibido[it.producto?.sku] ?? (Number(it.cantidad) - Number(it.cantidad_recibida ?? 0))), vencimiento: vencs[it.producto?.sku] || undefined, margenPct: margenPorSku[it.producto?.sku] ? Number(margenPorSku[it.producto?.sku]) : undefined, fijarMargen: !!fijarSku[it.producto?.sku] })).filter((x: any) => x.cantidad > 0) })} />
    ) : t === 'entradaDirecta' ? (
      <Acciones cerrar={cerrar} okLabel="Registrar entrada" faltan={faltanSimple(items.length > 0)} ir={irA} info={entraEn} onOk={() => post({ accion: 'entradaDirecta', proveedorId: f.proveedorId, sucursalId: f.sucursalId, numeroRemito: f.numeroRemito, margenPct: f.margenPct ? Number(f.margenPct) : undefined, items: items.map((i: any) => ({ sku: i.sku, cantidad: Number(i.cantidad), costo: Number(i.costo) || 0, vencimiento: i.vencimiento || undefined, margenPct: margenPorSku[i.sku] ? Number(margenPorSku[i.sku]) : undefined, fijarMargen: !!fijarSku[i.sku] })) })} />
    ) : t === 'entradaFoto' ? (
      !foto ? (
        <Acciones cerrar={cerrar} okLabel="—" disabled onOk={() => {}} />
      ) : foto.error ? (
        <Acciones cerrar={cerrar} okLabel="Reintentar" onOk={() => setFoto(null)} />
      ) : (
        soloLaFactura || esNotaCredito ? (
          <Acciones
            cerrar={cerrar}
            okLabel={esNotaCredito ? (foto.ncPara ? `Registrar nota de crédito y liberar la factura ${foto.ncPara.numero}` : 'Registrar nota de crédito') : 'Registrar factura para conciliar'}
            faltan={faltanConciliar}
            // ya registrada (20/11/2026): no se registra dos veces; se corrige desde Facturas de compra
            disabled={!esNotaCredito && !!registrada}
            ir={irA}
            info={esNotaCredito ? null : remitoAplicado
              ? 'La mercadería ya entró con su remito: la factura queda cruzada con él.'
              : 'No entra mercadería al stock: ya sumó con un remito anterior. Después se cruza en Facturas de compra.'}
            onOk={() => registrarConConstancia({
              accion: 'factura',
              proveedorId: f.proveedorId,
              // la mercadería ya entró con este remito: la factura queda conciliada con él (10/11/2026)
              ...(remitoAplicado ? { remitoIds: [remitoAplicado.remito.id] } : {}),
              ...(recepcionesElegidas.length ? { recepcionIds: recepcionesElegidas } : {}),
              sucursalId: f.sucursalId || undefined,
              // la NC no mueve stock: lo devuelto ya no entró (4/11/2026)
              tipo: esNotaCredito ? 'nota_credito' : 'factura',
              ...(esNotaCredito && foto.ncPara?.id ? { ncPara: foto.ncPara.id } : {}),
              letra: foto.comprobante?.tipo?.split('_').pop()?.toUpperCase() || undefined,
              numero: foto.comprobante?.numero ?? 's/n',
              monto: Number(fotoImp.total),
              neto: fotoImp.neto, iva: fotoImp.iva,
              percepcionIva: Number(fotoImp.percepcionIva ?? 0),
              percepcionIibb: Number(fotoImp.percepcionIibb ?? 0),
              impuestosInternos: Number(fotoImp.impuestosInternos ?? 0),
              otros: Number(fotoImp.otros ?? 0),
              fechaEmision: normFechaIso(foto.comprobante?.fecha),
              condicionVenta: foto.comprobante?.condicionVenta || undefined,
              archivoUrl: foto.archivoUrl || undefined,
              pagada,
              // cuándo y cómo se paga o se pagó: pasan ya puestos al pago (3/12/2026)
              ...(!esNotaCredito ? { fechaPago: f.fechaPago || undefined, formaPago: f.formaPago || undefined } : {}),
              ...(devueltosAMano.length ? { devueltos: devueltosAMano } : {}),
              // TODOS los renglones leídos (con o sin producto): son la base del cruce
              items: fotoItems.map((i) => ({ sku: i.sku || undefined, descripcion: i.descripcion, cantidad: Number(i.cantidad), precio: numImp(i.precio) })),
            })}
          />
        ) : (
        <Acciones
          cerrar={cerrar}
          okLabel={registrada ? 'Corregir la factura registrada' : `Registrar entrada${foto.comprobante?.tipo?.startsWith('factura') ? ' + factura' : ''}`}
          faltan={registrada ? faltanEntrada.map((x) => ({ ...x, texto: x.texto.replace('Antes de registrar', 'Antes de corregir') })) : faltanEntrada}
          prefijo={registrada ? 'Para corregir' : undefined}
          disabled={!!registrada && !registrada.corregible}
          ir={irA}
          info={registrada ? (registrada.corregible ? `Ya está registrada: se corrige con lo que dice esta carga.` : registrada.motivo) : entraEn}
          onOk={() => (registrada ? corregirRegistrada : registrarConConstancia)({
            accion: 'entradaDirecta',
            proveedorId: f.proveedorId,
            sucursalId: f.sucursalId,
            numeroRemito: foto.comprobante?.numero || f.numeroRemito,
            // las entregas que una persona dijo que son de esta factura (1/12/2026)
            ...(recepcionesElegidas.length ? { recepcionIds: recepcionesElegidas } : {}),
            margenPct: f.margenPct ? Number(f.margenPct) : undefined,
            items: itemsFusionados.map((i) => ({ sku: i.sku, cantidad: Number(i.cantidad), costo: i.costoUnitario, precioLeido: numImp(i.precio), margenPct: i.margenPct === '' ? undefined : Number(i.margenPct), fijarMargen: !!fijarSku[i.sku], descripcionLeida: i.descripcion, valorizaOc: soloPrecioDe(i)?.ocId })),
            ...(devolucionesARestar.length ? { devoluciones: devolucionesARestar.map((i: any) => ({ sku: i.sku, cantidad: Math.abs(numImp(i.cantidad)), descripcionLeida: i.descripcion })) } : {}),
            // el catálogo aprende el IVA que esta factura PROBÓ (cerró al centavo con el pie)
            ...(ivaFactura?.estado === 'cierra' ? {
              alicuotasVerificadas: renglonesIva
                .map(({ i }, k) => ({ sku: i.sku, alicuota: ivaFactura.alicuotas[k], origen: ivaFactura.origenes[k], incluir: i.incluir }))
                .filter((x) => x.incluir && x.sku && (x.origen === 'impresa' || x.origen === 'elegida'))
                .map(({ sku, alicuota, origen }) => ({ sku, alicuota, origen })),
            } : {}),
            ...(foto.comprobante?.tipo?.startsWith('factura') && fotoImp?.total > 0 ? {
              cuenta: entradaCuenta,
              factura: {
                numero: foto.comprobante?.numero ?? 's/n',
                total: Number(fotoImp.total),
                neto: fotoImp.neto != null ? Number(fotoImp.neto) : undefined,
                iva: fotoImp.iva != null ? Number(fotoImp.iva) : undefined,
                percepcionIva: Number(fotoImp.percepcionIva ?? 0),
                percepcionIibb: Number(fotoImp.percepcionIibb ?? 0),
                impuestosInternos: Number(fotoImp.impuestosInternos ?? 0),
                otros: Number(fotoImp.otros ?? 0),
                letra: foto.comprobante?.tipo?.split('_')[1]?.toUpperCase() || undefined,
                fechaEmision: normFechaIso(foto.comprobante?.fecha),
                condicionVenta: foto.comprobante?.condicionVenta || undefined,
                archivoUrl: foto.archivoUrl || undefined,
                pagada,
                fechaPago: f.fechaPago || undefined,
                formaPago: f.formaPago || undefined,
                ...(primeraVezProveedor && compraEventual ? { compraEventual: true } : {}),
                ...(devueltosAMano.length ? { devueltos: devueltosAMano } : {}),
              },
            } : {}),
          })}
        />
        )
      )
    ) : t === 'proveedor' ? (
      <Acciones cerrar={cerrar} okLabel="Guardar" onOk={() => post(modal.prov?.id ? { accion: 'editarProveedor', id: modal.prov.id, razonSocial: f.razonSocial ?? f.razon_social, cuit: f.cuit, condicionPago: f.condicionPago ?? f.condicion_pago, email: f.email, telefono: f.telefono, leadTimeDias: f.leadTimeDias ?? f.lead_time_dias, leadTimeConfirmado: !!(f.leadTimeConfirmado ?? f.lead_time_confirmado) } : { accion: 'crearProveedor', razonSocial: f.razonSocial, cuit: f.cuit, condicionPago: f.condicionPago, email: f.email, telefono: f.telefono, leadTimeDias: f.leadTimeDias, leadTimeConfirmado: !!f.leadTimeConfirmado })} />
    ) : t === 'factura' ? (
      <Acciones cerrar={cerrar} okLabel="Registrar" onOk={() => post({ accion: 'factura', proveedorId: f.proveedorId, numero: f.numero, monto: Number(f.monto), vencimiento: f.vencimiento, fechaPago: f.fechaPago || undefined, formaPago: f.formaPago || undefined })} />
    ) : t === 'pagar' ? (
      <Acciones cerrar={cerrar} okLabel="Crear orden de pago" disabled={!facturasSel.length} onOk={() => post({ accion: 'crearOP', facturaIds: facturasSel, medioPago: f.medioPago ?? pagoSugerido.forma ?? 'transferencia', fechaProgramada: f.fechaProgramada ?? pagoSugerido.fecha ?? undefined, observaciones: f.observaciones })} />
    ) : null;

  // Escape dentro de un campo no cierra la ventana: varios campos lo usan para
  // cancelar su propia edición (los kilos, las unidades por caja, el monto de un
  // impuesto) y una factura a medio revisar no se puede perder por un Escape.
  const escapeEnCampo = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (e.target as HTMLElement).closest('input, textarea, select')) e.nativeEvent.stopImmediatePropagation();
  };

  if (t === 'ocDetalle') {
    return (
      <OrdenDetalle
        id={modal.ocId}
        numero={modal.numero}
        cerrar={cerrar}
        verFactura={(facturaId: string) => setModal({ tipo: 'facturaDetalle', facturaId, volverA: { tipo: 'ocDetalle', ocId: modal.ocId, numero: modal.numero } })}
      />
    );
  }
  if (t === 'facturaDetalle') {
    return <FacturaDetalle id={modal.facturaId} cerrar={modal.volverA ? () => setModal(modal.volverA) : cerrar} volviendo={!!modal.volverA} />;
  }

  return (
    <Ventana abierto onCerrar={cerrar} titulo={titulo} ancho={modalAncho} pie={pie} cerrarAlTocarAfuera={false}>
      <div className="space-y-3" onKeyDown={escapeEnCampo}>
        {t === 'nuevaOC' && (<>
          <select id="registro-proveedor" aria-label="Proveedor" className={input} value={f.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value)}>
            <option value="">Proveedor…</option>{proveedores.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
          </select>
          <select id="registro-sucursal" aria-label="Sucursal destino" className={input} value={f.sucursalId ?? ''} onChange={(e) => elegirSucursal(e.target.value)}>
            <option value="">Sucursal destino…</option>{sucursales.map((s: any) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Entrega esperada</span><input type="date" value={f.fechaEntrega ?? ''} onChange={(e) => set('fechaEntrega', e.target.value)} className={input} /></label>
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Vence el pago</span><input type="date" value={f.vencimientoPago ?? ''} onChange={(e) => set('vencimientoPago', e.target.value)} className={input} /></label>
          </div>
          <input value={f.condicionPago ?? ''} onChange={(e) => set('condicionPago', e.target.value)} placeholder="Condición de pago (contado / 30 días / cta cte…)" className={input} />

          {/* pedido armado en el portal del proveedor → Excel/CSV precarga los renglones */}
          <label className={'flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-center text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marca ' + (f.proveedorId ? 'border-black/25 text-tinta/70 hover:border-marca hover:text-marca-hondo' : 'cursor-not-allowed border-black/15 text-tinta/60')}>
            {importando ? 'Leyendo el archivo…' : 'Importar Excel del pedido (portal del proveedor)'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.pdf"
              className="sr-only"
              disabled={!f.proveedorId || importando}
              onChange={(e) => { const a = e.target.files?.[0]; if (a) importarPedido(a); e.target.value = ''; }}
            />
          </label>
          {importInfo && (
            <div className="space-y-1 rounded-xl bg-crema-claro px-3 py-2 text-xs text-tinta/70">
              {importInfo.conMatch > 0 && <p className="flex items-start gap-1.5 font-medium text-ok"><IconoOk className="size-4 shrink-0" />{cuantos(importInfo.conMatch, 'renglón importado', 'renglones importados')} al pedido</p>}
              {importInfo.sinMatch.length > 0 && (
                <>
                  <p className="flex items-start gap-1.5 font-medium text-marca-hondo"><IconoAtencion className="size-4 shrink-0" /><span className="min-w-0">Sin match en el catálogo ({importInfo.sinMatch.length}) — agregalos a mano:</span></p>
                  {importInfo.sinMatch.slice(0, 6).map((s, i) => <p key={i} className="min-w-0 break-words">· {s}</p>)}
                  {importInfo.sinMatch.length > 6 && <p>… y {importInfo.sinMatch.length - 6} más</p>}
                </>
              )}
            </div>
          )}

          <div className="relative">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Agregar producto…" aria-label="Agregar producto" className={input} />
            {sug.length > 0 && <div className="absolute z-contenido mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white shadow-flotante">
              {sug.map((p: any) => <button key={p.sku} onClick={() => { setItems((xs) => [...xs, { sku: p.sku, nombre: p.nombre, cantidad: 1, costoUnitario: p.costo ?? 0 }]); setBusca(''); setSug([]); }} className="min-h-11 w-full border-b border-black/[0.06] px-3 py-2 text-left text-sm text-tinta last:border-0 hover:bg-crema-claro focus-visible:bg-crema-claro focus-visible:outline-none">{conCodigo(p.nombre, p)} <span className="text-xs text-tinta/60">{p.sku}</span></button>)}
            </div>}
          </div>
          {items.length > 0 && (
            <div className="hidden items-center gap-2 pr-11 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60 md:flex">
              <span className="flex-1">Producto</span><span className="w-16 text-right">Cant.</span><span className="w-24 text-right">Costo $</span>
            </div>
          )}
          {items.map((i, idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-x-3 gap-y-1 border-b border-black/[0.06] pb-3 text-sm last:border-0 md:flex md:items-center md:gap-2 md:border-0 md:pb-0">
              <span className="col-span-2 min-w-0 self-center break-words text-tinta md:flex-1">{conCodigo(i.nombre, i)}</span>
              <div className="col-start-1 md:w-16"><span className={ROTULO_FILA}>Cant.</span><input type="number" aria-label={`Cantidad de ${i.nombre}`} value={i.cantidad} onChange={(e) => setItems((xs) => xs.map((x, j) => j === idx ? { ...x, cantidad: Number(e.target.value) } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} /></div>
              <div className="col-start-2 md:w-24"><span className={ROTULO_FILA}>Costo $</span><input type="number" aria-label={`Costo de ${i.nombre}`} value={i.costoUnitario} onChange={(e) => setItems((xs) => xs.map((x, j) => j === idx ? { ...x, costoUnitario: Number(e.target.value) } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} placeholder="costo" /></div>
              <button onClick={() => setItems((xs) => xs.filter((_, j) => j !== idx))} aria-label={`Quitar ${i.nombre}`} title="Quitar" className={unir(BOTON_QUITAR, 'col-start-3 row-start-1 justify-self-end')}><IconoCerrar className="size-4" /></button>
            </div>
          ))}
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
          <textarea value={f.observaciones ?? ''} onChange={(e) => set('observaciones', e.target.value)} placeholder="Observaciones (opcional)" aria-label="Observaciones" rows={2} className={input} />
          {items.length > 0 && <p className="importe text-right text-sm font-semibold text-tinta">Total OC: {pesos(items.reduce((s: number, i: any) => s + Number(i.cantidad) * Number(i.costoUnitario || 0), 0))}</p>}
          <p className="text-xs text-tinta/60">La OC queda <b>pendiente de aprobación del dueño</b>.</p>
        </>)}

        {t === 'rechazar' && (<>
          <p className="text-sm text-tinta/70">{modal.oc.proveedor?.razon_social} · {pesos(modal.oc.total ?? 0)}. Se cancela la orden y queda registrado el motivo.</p>
          <input value={f.motivo ?? ''} onChange={(e) => set('motivo', e.target.value)} placeholder="Motivo del rechazo (opcional)" aria-label="Motivo del rechazo" className={input} autoFocus />
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'rechazarOP' && (<>
          <p className="text-sm text-tinta/70">{modal.op.proveedor?.razon_social} · {pesos(modal.op.total ?? 0)}. Las facturas vuelven a quedar pendientes.</p>
          <input value={f.motivo ?? ''} onChange={(e) => set('motivo', e.target.value)} placeholder="Motivo del rechazo (opcional)" aria-label="Motivo del rechazo" className={input} autoFocus />
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'recibir' && (<>
          <p className="text-xs text-tinta/60">Ingresá lo que llegó de cada ítem. Al recibir se fija el costo de la compra y se calcula el precio de venta con el % de remarcación. Si cargás vencimiento, nace el lote para la vigilancia de vencimientos.</p>
          <div className="hidden items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60 md:flex">
            <span className="flex-1">Producto</span><span className="w-20 text-right">Llegó</span><span className="w-24 text-right">Remarc. %</span><span className="w-36">Vencimiento</span>
          </div>
          {(modal.oc.items ?? []).map((it: any, idx: number) => {
            const pend = Number(it.cantidad) - Number(it.cantidad_recibida ?? 0);
            const sku = it.producto?.sku;
            const info = remarca[sku];
            return (
              <div key={idx} className="grid grid-cols-2 items-start gap-x-3 gap-y-1 border-b border-black/[0.06] pb-3 text-sm last:border-0 md:flex md:items-start md:gap-2 md:border-0 md:pb-0">
                <span className="col-span-2 min-w-0 break-words text-tinta md:flex-1 md:pt-2">{it.producto?.nombre} <span className="text-xs text-tinta/60">(pend. {pend})</span></span>
                <div className="md:w-20"><span className={ROTULO_FILA}>Llegó</span><input type="number" aria-label={`Llegó de ${it.producto?.nombre ?? sku}`} value={recibido[sku] ?? ''} onChange={(e) => setRecibido((r) => ({ ...r, [sku]: e.target.value }))} placeholder={String(pend)} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} /></div>
                <div className="min-w-0 md:w-24">
                  <span className={ROTULO_FILA}>Remarc. %</span>
                  <input
                    aria-label={`Remarcación de ${it.producto?.nombre ?? sku}`}
                    type="number"
                    value={margenPorSku[sku] ?? ''}
                    onChange={(e) => setMargenPorSku((m) => ({ ...m, [sku]: e.target.value }))}
                    placeholder={info?.margenRubro != null ? String(info.margenRubro) : 'rubro'}
                    title={info?.margenPct != null ? `La última vez se remarcó ${info.margenPct}%` : 'Sin remarcación previa: se usa la del rubro'}
                    className={unir(CAMPO_FILA, info?.margenPct != null ? 'border-marca/40 bg-marca-suave' : CAMPO_FILA_COLOR)}
                  />
                  <AvisoMargen sku={sku} />
                </div>
                <div className="md:w-36"><span className={ROTULO_FILA}>Vencimiento</span><input type="date" title="Vencimiento (opcional)" aria-label={`Vencimiento de ${it.producto?.nombre ?? sku} (opcional)`} value={vencs[sku] ?? ''} onChange={(e) => setVencs((v) => ({ ...v, [sku]: e.target.value }))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'text-left')} /></div>
              </div>
            );
          })}
          <label className="mt-1 flex items-center gap-2 border-t border-black/[0.06] pt-3 text-sm">
            <span className="min-w-0 flex-1 text-tinta/70">% de remarcación <span className="text-xs text-tinta/60">(vacío = usa el del rubro)</span></span>
            <input type="number" value={f.margenPct ?? ''} onChange={(e) => set('margenPct', e.target.value)} placeholder="rubro" className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'w-20 shrink-0')} />
            <span className="text-xs text-tinta/60">%</span>
          </label>
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'entradaDirecta' && (<>
          <p className="text-xs text-tinta/60">Llegó mercadería <b>sin orden de compra previa</b> (reparto, compra de oportunidad). Genera la OC retroactiva con su remito, suma stock, fija costo y recalcula el precio de venta — todo trazable.</p>
          <select id="registro-proveedor" aria-label="Proveedor" className={input} value={f.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value)}>
            <option value="">Proveedor…</option>{proveedores.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
          </select>
          <div className="grid gap-3 sm:grid-cols-2">
            <select id="registro-sucursal" aria-label="Sucursal" className={input} value={f.sucursalId ?? ''} onChange={(e) => elegirSucursal(e.target.value)}>
              <option value="">Sucursal…</option>{sucursales.map((s: any) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
            <input value={f.numeroRemito ?? ''} onChange={(e) => set('numeroRemito', e.target.value)} placeholder="N° de remito del proveedor" aria-label="N° de remito del proveedor" className={input} />
          </div>
          <div className="relative">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Agregar producto…" aria-label="Agregar producto" className={input} />
            {sug.length > 0 && <div className="absolute z-contenido mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white shadow-flotante">
              {sug.map((p: any) => <button key={p.sku} onClick={() => { setItems((xs) => [...xs, { sku: p.sku, nombre: p.nombre, cantidad: 1, costo: p.costo ?? 0, vencimiento: '' }]); setBusca(''); setSug([]); }} className="min-h-11 w-full border-b border-black/[0.06] px-3 py-2 text-left text-sm text-tinta last:border-0 hover:bg-crema-claro focus-visible:bg-crema-claro focus-visible:outline-none">{conCodigo(p.nombre, p)} <span className="text-xs text-tinta/60">{p.sku}</span></button>)}
            </div>}
          </div>
          {items.length > 0 && (
            <div className="hidden items-center gap-2 pr-11 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60 md:flex">
              <span className="flex-1">Producto</span><span className="w-16 text-right">Cant.</span><span className="w-24 text-right">Costo $</span><span className="w-24 text-right">Remarc. %</span><span className="w-36">Vencimiento</span>
            </div>
          )}
          {items.map((i, idx) => {
            const info = remarca[i.sku];
            const margen = margenPorSku[i.sku] !== undefined ? margenPorSku[i.sku] : '';
            const venta = Number(i.costo) > 0 && margen !== '' ? redondearPrecio(Number(i.costo) * (1 + Number(margen) / 100)) : null;
            return (
              <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-b border-black/[0.06] pb-3 text-sm last:border-0 md:flex md:items-start md:gap-2 md:border-0 md:pb-0">
                <span className="col-span-2 min-w-0 self-center break-words text-tinta md:flex-1 md:self-start md:pt-2">
                  {conCodigo(i.nombre, i)}
                  {venta != null && <span className="ml-2 text-xs text-tinta/60">vende {pesos(venta)}</span>}
                </span>
                <div className="col-start-1 md:w-16"><span className={ROTULO_FILA}>Cant.</span><input type="number" aria-label={`Cantidad de ${i.nombre}`} value={i.cantidad} onChange={(e) => setItems((xs) => xs.map((x, j) => j === idx ? { ...x, cantidad: Number(e.target.value) } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} /></div>
                <div className="col-start-2 md:w-24"><span className={ROTULO_FILA}>Costo $</span><input type="number" aria-label={`Costo de ${i.nombre}`} value={i.costo} onChange={(e) => setItems((xs) => xs.map((x, j) => j === idx ? { ...x, costo: Number(e.target.value) } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} placeholder="costo" /></div>
                <div className="col-start-1 min-w-0 md:w-24">
                  <span className={ROTULO_FILA}>Remarc. %</span>
                  <input
                    aria-label={`Remarcación de ${i.nombre}`}
                    type="number"
                    value={margen}
                    onChange={(e) => setMargenPorSku((m) => ({ ...m, [i.sku]: e.target.value }))}
                    placeholder={info?.margenRubro != null ? String(info.margenRubro) : 'rubro'}
                    title={info?.margenPct != null ? `La última vez se remarcó ${info.margenPct}%` : 'Sin remarcación previa: se usa la del rubro'}
                    className={unir(CAMPO_FILA, info?.margenPct != null ? 'border-marca/40 bg-marca-suave' : CAMPO_FILA_COLOR)}
                  />
                  <AvisoMargen sku={i.sku} />
                </div>
                <div className="col-start-2 md:w-36"><span className={ROTULO_FILA}>Vencimiento</span><input type="date" aria-label={`Vencimiento de ${i.nombre}`} value={i.vencimiento ?? ''} onChange={(e) => setItems((xs) => xs.map((x, j) => j === idx ? { ...x, vencimiento: e.target.value } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'text-left')} /></div>
                <button onClick={() => setItems((xs) => xs.filter((_, j) => j !== idx))} aria-label={`Quitar ${i.nombre}`} title="Quitar" className={unir(BOTON_QUITAR, 'col-start-3 row-start-1 justify-self-end')}><IconoCerrar className="size-4" /></button>
              </div>
            );
          })}
          <label className="mt-1 flex items-center gap-2 border-t border-black/[0.06] pt-3 text-sm">
            <span className="min-w-0 flex-1 text-tinta/70">% de remarcación <span className="text-xs text-tinta/60">(vacío = usa el del rubro)</span></span>
            <input type="number" value={f.margenPct ?? ''} onChange={(e) => set('margenPct', e.target.value)} placeholder="rubro" className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'w-20 shrink-0')} />
            <span className="text-xs text-tinta/60">%</span>
          </label>
          {items.length > 0 && <p className="importe text-right text-sm font-semibold text-tinta">Total entrada: {pesos(items.reduce((s: number, i: any) => s + Number(i.cantidad) * Number(i.costo || 0), 0))}</p>}
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'entradaFoto' && (<>
          {!foto ? (
            <>
              <p className="text-xs text-tinta/60">Sacale una foto a la factura o remito que llegó con la mercadería (o subí el PDF, hasta 32MB). La IA (Sonnet 5) lee proveedor, renglones e impuestos y, si algo no se entiende, te lo pregunta para que se lo aclares. Vos revisás y confirmás: la entrada suma stock, fija costo/precio y registra la factura con su desglose fiscal.</p>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-black/15 bg-crema-claro px-4 py-10 text-center text-sm text-tinta/70 transition-colors hover:border-marca hover:text-marca-hondo has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marca">
                {leyendoFoto ? <Girador className="size-8 text-marca" /> : (
                  <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13" r="3.5" />
                  </svg>
                )}
                {leyendoFoto
                  ? `Leyendo el comprobante… ${segundosLeyendo > 4 ? `(${segundosLeyendo}s — podés esperar, no se corta)` : ''}`
                  : 'Tocar para sacar foto o elegir archivo'}
                <input type="file" accept="image/*,.pdf" multiple className="sr-only" disabled={leyendoFoto}
                  onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length === 1) leerFoto(fs[0]); else if (fs.length > 1) leerVarias(fs); e.target.value = ''; }} />
              </label>
              <p className="text-xs text-tinta/60">Podés elegir hasta <b>5</b> fotos a la vez: se leen todas juntas y aparecen en la <b>bandeja de lectura</b> cuando están listas. Consejo: sacá la foto desde acá (cámara) o mandala por WhatsApp como <i>documento</i> — comprimida por WhatsApp se lee más lento y peor.</p>
              {avisoFoto && <Aviso tono="atencion">{avisoFoto}</Aviso>}
              {/* LA FACTURA A MANO (19/11/2026): cuando la IA no reconoce los renglones */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-black/[0.06] pt-3">
                <p className="min-w-0 flex-1 basis-64 text-xs text-tinta/60">
                  <b className="font-semibold text-tinta">Cargar a mano.</b> Sin que la IA lea: escribís los renglones y el pie, y entra al stock con su factura igual que una leída.
                </p>
                <Boton variante="secundario" tamano="chico" onClick={() => empezarAMano()} disabled={aManoAbriendo || leyendoFoto}>
                  {aManoAbriendo ? 'Abriendo…' : 'Cargar a mano'}
                </Boton>
                <label className={unir('inline-flex min-h-9 cursor-pointer items-center rounded-full px-1 text-xs text-tinta/70 underline hover:text-marca-hondo has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-marca', aManoAbriendo || leyendoFoto ? 'pointer-events-none opacity-50' : '')}>
                  con la foto o el PDF guardado
                  <input type="file" accept="image/*,.pdf" className="sr-only" disabled={aManoAbriendo || leyendoFoto}
                    onChange={(e) => { const a = e.target.files?.[0]; if (a) empezarAMano({ archivo: a }); e.target.value = ''; }} />
                </label>
              </div>
              {aManoError && <Aviso tono="error">{aManoError}</Aviso>}
            </>
          ) : foto.error ? (
            <>
              <Aviso tono="error">{foto.error}</Aviso>
              {/* si la IA no pudo, se carga a mano con el mismo archivo (19/11/2026) */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 basis-64 text-sm text-tinta/70">O cargala a mano: escribís los renglones y el pie{fotoArchivo ? ', con este archivo guardado como original' : ''}.</p>
                <Boton variante="secundario" tamano="chico" onClick={() => empezarAMano({ archivo: fotoArchivo })} disabled={aManoAbriendo}>
                  {aManoAbriendo ? 'Abriendo…' : 'Cargar a mano'}
                </Boton>
              </div>
              {aManoError && <Aviso tono="error">{aManoError}</Aviso>}
            </>
          ) : (
            <div className={verOriginal && fotoUrl ? 'grid items-start gap-4 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]' : ''}>
              {/* documento original, para comparar contra lo que leyó la IA */}
              {verOriginal && fotoUrl && (
                <div className="min-w-0 overflow-hidden rounded-xl border border-black/[0.06] bg-crema-claro md:sticky md:top-0">
                  <div className="flex items-center justify-between gap-1 border-b border-black/[0.06] bg-white/70 px-2 py-1">
                    <span className="min-w-0 truncate pl-1 text-xs font-medium text-tinta/70">Documento original</span>
                    <div className="flex shrink-0 items-center">
                      {!fotoEsPdf && (<>
                        <button type="button" onClick={() => setFotoZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))} title="Alejar" aria-label="Alejar" className={unir(BOTON_VISOR, 'text-base')}>−</button>
                        <button type="button" onClick={() => setFotoZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))} title="Acercar" aria-label="Acercar" className={unir(BOTON_VISOR, 'text-base')}>+</button>
                        <button type="button" onClick={() => setFotoRot((r) => (r + 90) % 360)} title="Rotar" aria-label="Rotar" className={unir(BOTON_VISOR, 'text-base')}>⟳</button>
                        {(fotoZoom !== 1 || fotoRot !== 0) && (
                          <button type="button" onClick={() => { setFotoZoom(1); setFotoRot(0); }} title="Restablecer" className={unir(BOTON_VISOR, 'w-auto px-2 text-xs')}>reset</button>
                        )}
                      </>)}
                      <button type="button" onClick={() => setVerOriginal(false)} title="Ocultar" aria-label="Ocultar el documento" className={BOTON_VISOR}><IconoCerrar className="size-4" /></button>
                    </div>
                  </div>
                  {fotoEsPdf ? (
                    <iframe src={fotoUrl} title="Documento original" className="h-[45dvh] w-full bg-white md:h-[70dvh]" />
                  ) : (
                    <div className="flex h-[45dvh] items-center justify-center overflow-auto bg-tinta md:h-[70dvh]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={fotoUrl}
                        alt="Documento original"
                        className="max-w-none transition-transform"
                        style={{ transform: `rotate(${fotoRot}deg) scale(${fotoZoom})` }}
                      />
                    </div>
                  )}
                </div>
              )}
              {!verOriginal && fotoUrl && (
                <button type="button" onClick={() => setVerOriginal(true)} className={unir('inline-flex min-h-9 items-center rounded-full text-xs text-tinta/70 underline hover:text-marca-hondo', FOCO)}>
                  Mostrar el documento original para comparar
                </button>
              )}
              <div className="min-w-0 space-y-3">
              {/* encabezado: el que leyó la IA o, a mano, el que se escribe (19/11/2026) */}
              {foto.aMano ? (
                <div className="space-y-2 rounded-xl bg-crema-claro px-3 py-2.5">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-tinta/70">
                    <Sello tono="info">Carga a mano</Sello>
                    <span className="min-w-0">
                      {foto.aMano.desde
                        ? `Los renglones se escriben a mano${Number(foto.aMano.renglonesDeLaIa) > 0 ? ` (${Number(foto.aMano.renglonesDeLaIa) === 1 ? 'el que había leído la IA quedó afuera' : `los ${foto.aMano.renglonesDeLaIa} que había leído la IA quedaron afuera`})` : ''}. Se quedaron el proveedor, el número, los impuestos y el original.`
                        : 'Nadie leyó esta factura: escribí el número, el pie y los renglones como dice el papel.'}
                    </span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,11rem)]">
                    <label className="min-w-0"><span className={ROTULO_CAMPO}>Comprobante</span>
                      <select aria-label="Tipo de comprobante" value={foto.comprobante?.tipo ?? 'factura_a'} onChange={(e) => cambiarComprobante('tipo', e.target.value)} className={input}>
                        <option value="factura_a">Factura A</option>
                        <option value="factura_b">Factura B</option>
                        <option value="factura_c">Factura C</option>
                        <option value="remito">Remito</option>
                        {!['factura_a', 'factura_b', 'factura_c', 'remito'].includes(foto.comprobante?.tipo ?? 'factura_a') && (
                          <option value={foto.comprobante.tipo}>{String(foto.comprobante.tipo).replace(/_/g, ' ')}</option>
                        )}
                      </select>
                    </label>
                    <label className="min-w-0"><span className={ROTULO_CAMPO}>Número</span>
                      <input value={foto.comprobante?.numero ?? ''} onChange={(e) => cambiarComprobante('numero', e.target.value)} aria-label="Número del comprobante" className={unir(input, 'tabular-nums')} />
                    </label>
                    <label className="min-w-0"><span className={ROTULO_CAMPO}>Fecha</span>
                      <input type="date" value={normFechaIso(foto.comprobante?.fecha) ?? ''} onChange={(e) => cambiarComprobante('fecha', e.target.value)} aria-label="Fecha del comprobante" className={input} />
                    </label>
                  </div>
                </div>
              ) : (
              <div className="break-words rounded-xl bg-crema-claro px-3 py-2 text-xs text-tinta/70">
                <p><b>{foto.comprobante?.tipo?.replace('_', ' ').toUpperCase() ?? 'COMPROBANTE'}</b> {foto.comprobante?.numero ?? ''} · {foto.comprobante?.fecha ?? 's/f'} {foto.comprobante?.condicionVenta ? `· ${foto.comprobante.condicionVenta}` : ''}</p>
                <p>{foto.proveedor?.detectado?.nombre ?? 'Proveedor no detectado'} {foto.proveedor?.detectado?.cuit ? `· CUIT ${foto.proveedor.detectado.cuit}` : ''} {foto.proveedor?.match ? '· en el sistema' : '· no está en el sistema'}</p>
                {/* LOS RENGLONES A MANO (19/11/2026): si la IA no los reconoce, se escriben;
                    lo demás de la factura (proveedor, número, impuestos, original) se queda */}
                {!esNotaCredito && foto.lecturaId && (confirmarAMano ? (
                  <div className="mt-2 space-y-2 border-t border-black/[0.06] pt-2">
                    <p className="text-tinta">
                      Se dejan de lado {fotoItems.length === 1 ? 'el renglón que leyó' : `los ${fotoItems.length} renglones que leyó`} la IA
                      {cambiosFactura.some((c) => !c.deshecho) ? ' y lo que se cambió en ellos' : ''}. Se quedan el proveedor, el número, los impuestos y el original, y escribís los renglones vos.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Boton tamano="chico" onClick={() => empezarAMano({ desdeLaAbierta: true })} disabled={aManoAbriendo}>{aManoAbriendo ? 'Abriendo…' : 'Sí, cargarlos a mano'}</Boton>
                      <Boton tamano="chico" variante="fantasma" onClick={() => setConfirmarAMano(false)} disabled={aManoAbriendo}>Cancelar</Boton>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => { setConfirmarAMano(true); setAManoError(''); }} className={unir(ENLACE, 'mt-1 text-tinta/70 hover:text-marca-hondo')}>
                    ¿No reconoce los renglones? Cargarlos a mano
                  </button>
                ))}
                {aManoError && <p role="alert" className="mt-1 text-marca-hondo">{aManoError}</p>}
              </div>
              )}

              {/* IMPUESTOS DE LA FACTURA (17/9/2026). Leandro: "necesito que lea
                  bien los impuestos y que si los lee mal todo se pueda sacar o
                  agregar con un click". Arriba y a la vista: cada impuesto leído
                  es una pastilla con ✕; los que faltan se agregan con un click en
                  su % (o con "lo que falta"); si el pie no cierra con el total, el
                  sistema dice cuál es el impuesto y ofrece el arreglo exacto
                  (app/lib/pie-factura.ts, con tests). Todo se deshace con ↺. */}
              <div id="registro-pie">
                <PanelImpuestos
                  key={foto.aMano ? foto.lecturaId : foto.archivoUrl ?? foto.comprobante?.numero ?? 'factura'}
                  fotoImp={fotoImp} setFotoImp={setFotoImp}
                  aMano={!!foto.aMano}
                  habituales={foto.impuestosHabituales ?? null}
                  sumaRenglones={sumaRenglones}
                />
              </div>

              {/* LA CONCILIACIÓN, ACÁ MISMO (1/12/2026) */}
              {!esNotaCredito && f.proveedorId && !remitoAplicado && (
                <ConciliarEnLaCarga
                  filas={filasParaConciliar} recepciones={remitosEsperando.recepciones} sucursalId={f.sucursalId ?? ''}
                  elegidas={recepcionesElegidas} alElegir={setRecepcionesElegidas} diferencias={diferenciasRecibido}
                  alAplicar={async (cambios) => (await aplicarIA(cambios as any[], [], false, 'Vos')).noAplicados}
                  alRecargar={() => setEsperandoVez((n) => n + 1)}
                />
              )}

              {foto.items?.some((i: any) => i.interpretado?.faltantes?.includes('importe')) && <p className="rounded-xl bg-atencion-suave p-3 text-sm text-atencion">No se pudieron leer todos los importes de los renglones. Verificá cantidades, precios y totales contra el original; esos importes no se dieron por comprobados.</p>}
              {/* La IA pregunta lo que no entendió; aclarás y vuelve a leer teniéndolo en cuenta */}
              {lecturaIncompleta && <p role="alert" className="rounded-xl bg-atencion-suave p-3 text-sm text-atencion">Hay renglones con cantidad o precio incompletos o inválidos. Revisá el comprobante y completalos antes de registrar.</p>}
              {renglonesSinNada.length > 0 && (
                <p className="rounded-xl bg-info-suave p-3 text-sm text-tinta">
                  No se cargan {renglonesSinNada.length === 1 ? 'un renglón' : `${renglonesSinNada.length} renglones`} del papel con cantidad 0 y sin importe: no entregan ni cobran nada
                  ({[...new Set(renglonesSinNada.map((t) => t.length > 48 ? `${t.slice(0, 48)}…` : t))].slice(0, 3).map((t) => `«${t}»`).join(', ')}{renglonesSinNada.length > 3 ? '…' : ''}).
                  Si alguno era mercadería, la cuenta de la factura no va a cerrar.
                </p>
              )}
              {renglonesSinCierre.length > 0 && (
                <div id="registro-sin-cierre" role="alert" className="space-y-2 rounded-xl bg-atencion-suave p-3 text-sm text-atencion">
                  <p>
                    {renglonesSinCierre.length === 1 ? 'Un renglón no da' : `${renglonesSinCierre.length} renglones no dan`} el importe del papel (unidades × precio − bonificación):{' '}
                    {renglonesSinCierre.map(({ i, idx }) => {
                      const c = cuentaDelPapel(i.papel);
                      return `${idx + 1} · ${i.descripcion} (da ${pesos(c.cuenta)}, el papel dice ${pesos(numImp(i.papel.importe))})`;
                    }).join(' · ')}.
                    {' '}Decíselo a la IA acá abajo o corregilo en la tabla.
                  </p>
                  <label className="flex items-start gap-2 text-tinta/80">
                    <input type="checkbox" checked={sinCierreRevisado} onChange={(e) => setSinCierreRevisado(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-marca" />
                    <span>Lo miré contra el papel y está bien así.</span>
                  </label>
                </div>
              )}
              {/* lo que ya se había trabajado en esta factura (3/11/2026) */}
              {borradorRecuperado && borradorRecuperado.aplicados + borradorRecuperado.descartados > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-ok-suave px-3 py-2 text-xs text-ok">
                  <IconoOk className="size-4 shrink-0" />
                  <span>
                    Se recuperaron <b>{borradorRecuperado.aplicados} {borradorRecuperado.aplicados === 1 ? 'cambio' : 'cambios'}</b>
                    {borradorRecuperado.por ? ` de ${borradorRecuperado.por}` : ''}
                    {borradorRecuperado.en ? ` del ${new Date(borradorRecuperado.en).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                    {borradorRecuperado.descartados > 0 ? `; ${borradorRecuperado.descartados} no se pudieron poner porque el renglón ya no es el mismo` : ''}.
                    {' '}Se guarda solo mientras trabajás.
                  </span>
                  <button onClick={descartarBorrador} className={unir(ENLACE, 'ml-auto text-tinta/70 hover:text-marca-hondo')}>Empezar de cero</button>
                </div>
              )}
              {/* UNA SOLA CAJA (5/11/2026): había dos, «aclaraciones» (que volvía a leer la
                  foto desde cero y perdía lo hecho) y el chat. La gente le explicaba a la
                  primera y nada cambiaba. Ahora todo se le dice al chat, acá mismo. */}
              {foto.dudas?.length ? (
                <div className="space-y-2 rounded-xl border border-atencion/30 bg-atencion-suave px-3 py-2.5">
                  <p className="text-xs font-semibold text-atencion">La IA tiene {foto.dudas.length === 1 ? 'una duda' : `${foto.dudas.length} dudas`} — mirá el papel y contestale acá abajo:</p>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-atencion">
                    {foto.dudas.map((d: any, i: number) => (
                      <li key={i}>{d.referencia ? <b>{d.referencia}: </b> : null}{d.pregunta}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {/* LA FACTURA EDITABLE (8/10/2026): el chat con la IA y, en cada tarjeta de
                  abajo, los números del papel editables con la cuenta en vivo. Una sola
                  lista (Leandro: «sale dos veces la factura, arriba y abajo»). */}
              <AsistenteFactura
                lecturaId={foto.lecturaId ?? null}
                proveedorId={f.proveedorId || null}
                proveedorNombre={provList.find((p: any) => p.id === f.proveedorId)?.razon_social ?? foto.proveedor?.detectado?.nombre ?? null}
                comprobante={foto.comprobante ?? null}
                tabla={() => tablaParaIA(fotoItemsVivos.current, esRenglonDescuento, textoDestino, (k) => {
                  const it = itemsCalc[k];
                  if (!it || it._esDescuento || !it.sku) return null;
                  return { costoFinalConIva: costoFinal(it, k), comoSeCalcula: desgloseCosto(it, k) };
                })}
                // las filas como están, con lo que la cuenta de descuentos de la pantalla ya sabe de cada una:
                // el servidor prueba con ellas los cambios del chat antes de contestar (18/11/2026)
                filas={() => {
                  const conDescuentoEncima = new Set([...destinoDeDescuento.values()].map((d: any) => d.renglon));
                  const regaloDe = regalosSinJuntar();
                  return fotoItemsVivos.current.map((x: any, k: number) => ({
                    ...x, _esDescuento: esRenglonDescuento(x), _conDescuentoEncima: conDescuentoEncima.has(k),
                    ...(regaloDe.has(k) ? { _regaloDe: regaloDe.get(k) } : {}),
                  }));
                }}
                pie={fotoImp}
                controles={controlesParaIA()}
                onAplicar={(cambios, pie, automatico, nuevos) => aplicarIA(cambios, pie, automatico, 'IA', nuevos)}
                cambios={cambiosFactura}
                onDeshacer={deshacerCambio}
                sugerencias={sugerenciasChat}
                // a mano (19/11/2026): no hay lectura que rehacer, ni renglones del papel para la memoria y las reglas de lectura
                onReleer={foto.aMano ? undefined : reLeerConAclaraciones}
                releyendo={leyendoFoto}
                aplicarReglasSolo={!foto.aMano && !leyendoFoto && fotoItems.length > 0 && ((!borradorRecuperado && !cambiosFactura.some((c) => c.quien !== 'Memoria')) || proveedorElegidoAca)}
                recienLeida={!foto.aMano && !leyendoFoto && fotoItems.length > 0 && ((!borradorRecuperado && !cambiosFactura.length) || proveedorElegidoAca)}
                onMemoria={aplicarFichas}
                onProveedor={elegirProveedorDicho}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <select id="registro-proveedor" aria-label="Proveedor" className={input} value={f.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value)}>
                  <option value="">Proveedor…</option>{provList.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
                </select>
                <select id="registro-sucursal" aria-label="Sucursal" className={input} value={f.sucursalId ?? ''} onChange={(e) => elegirSucursal(e.target.value)}>
                  <option value="">Sucursal…</option>{sucursales.map((s: any) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
              </div>

              {/* proveedor detectado pero no está en el sistema: alta en el momento */}
              {!f.proveedorId && foto.proveedor?.detectado?.nombre && !foto.proveedor?.match && (
                <Boton
                  tamano="chico"
                  variante="secundario"
                  onClick={crearProveedorDetectado}
                  disabled={creandoProv}
                  className="self-start"
                >
                  {creandoProv ? 'Dando de alta…' : `+ Dar de alta "${foto.proveedor.detectado.nombre}"${foto.proveedor.detectado.cuit ? ` · CUIT ${foto.proveedor.detectado.cuit}` : ''}`}
                </Boton>
              )}
              {/* proveedor nuevo a mano, siempre a mano (3/11/2026) */}
              {altaProv ? (
                <div className="grid gap-2 rounded-xl border border-black/[0.06] bg-crema-claro p-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto_auto] sm:items-end">
                  <label className="text-xs text-tinta/60">Razón social
                    <input autoFocus value={altaProv.razonSocial} onChange={(e) => setAltaProv((a) => (a ? { ...a, razonSocial: e.target.value } : a))} className={unir(input, 'mt-1')} />
                  </label>
                  <label className="text-xs text-tinta/60">CUIT
                    <input inputMode="numeric" value={altaProv.cuit} onChange={(e) => setAltaProv((a) => (a ? { ...a, cuit: e.target.value.replace(/\D/g, '').slice(0, 11) } : a))} className={unir(input, 'mt-1 tabular-nums')} />
                  </label>
                  <Boton tamano="chico" onClick={() => crearProveedorYAsignar(altaProv.razonSocial, altaProv.cuit)} disabled={creandoProv || !altaProv.razonSocial.trim()}>
                    {creandoProv ? 'Dando de alta…' : 'Dar de alta y asignar'}
                  </Boton>
                  <Boton tamano="chico" variante="fantasma" onClick={() => setAltaProv(null)}>Cancelar</Boton>
                </div>
              ) : !(!f.proveedorId && foto.proveedor?.detectado?.nombre && !foto.proveedor?.match) && (
                <Boton tamano="chico" variante="secundario" onClick={abrirAltaProveedor} className="self-start">+ Proveedor nuevo</Boton>
              )}
              {provAviso && <p className="text-xs text-marca-hondo">{provAviso}</p>}
              {/* el papel no dice de quién es y se reconoció por lo que trae (17/11/2026): que se vea, por si es otro */}
              {foto.proveedor?.match?.metodo === 'articulos' && f.proveedorId === foto.proveedor.match.id && (
                <p className="text-xs text-info">
                  Este comprobante no dice de quién es: lo reconocí por sus artículos ({foto.proveedor.match.coinciden} de {foto.proveedor.match.de} ya vinieron de {foto.proveedor.match.razon_social}). Si es otro proveedor, cambialo arriba.
                </p>
              )}

              <CabeceraFactura items={itemsCalc} />

              {/* PASAR LOS PRODUCTOS POR LA PISTOLA (10/11/2026) */}
              <div className="rounded-xl border border-black/[0.06] bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="pasar-codigo" className="text-sm font-semibold text-tinta">Pasá el código de barras</label>
                  <span className="text-xs text-tinta/60">
                    {(() => { const total = fotoItems.filter((x: any) => !esRenglonDescuento(x) && !x.esDevolucion).length; return `${escaneados.length} de ${total} renglones escaneados`; })()}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="pasar-codigo" value={codigoPasado} onChange={(e) => setCodigoPasado(e.target.value)} inputMode="numeric" autoComplete="off"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pasarCodigo(codigoPasado); } }}
                    placeholder="Con la pistola: escaneá el producto y listo" aria-label="Código de barras del producto"
                    className={unir(input, 'min-w-0 flex-1 font-mono')}
                  />
                  <Boton variante="secundario" onClick={() => setCamaraPasar(true)}>Escanear</Boton>
                </div>
                {avisoPasado && <p className={unir('mt-2 text-sm', avisoPasado.tono === 'ok' ? 'text-ok' : 'text-atencion')}>{avisoPasado.texto}</p>}
                {aUbicar && (
                  <div className="mt-2 space-y-1.5">
                    <p className="text-sm text-tinta">
                      {aUbicar.producto ? <>«<b>{aUbicar.producto.nombre}</b>» no está en ningún renglón. ¿A cuál va?</> : <>El código {aUbicar.codigo} no está en el catálogo. ¿De qué renglón es?</>}
                    </p>
                    <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                      {candidatosDe(aUbicar.producto).map(({ x, k }) => (
                        <button key={k} type="button" onClick={() => ubicarEn(k)} className="min-h-10 rounded-xl border border-black/[0.06] px-3 py-1.5 text-left text-sm hover:bg-crema-claro">
                          <span className="text-tinta/60">Renglón {k + 1} · </span><span className="font-mono text-tinta">{x.descripcion}</span>
                          {x.nombre && <span className="text-xs text-tinta/60"> → hoy: {x.nombre}</span>}
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => setAUbicar(null)} className={unir(ENLACE, 'text-xs text-tinta/70')}>No es de esta factura</button>
                  </div>
                )}
              </div>

              {/* renglones: cada uno editable — vincular producto, cantidad, remarcación y precio */}
              <div className="@container">
              <div className="hidden @min-[49rem]:grid grid-cols-[26px_minmax(11rem,1fr)_72px_290px_64px_92px] items-end gap-2 px-3 pt-1 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">
                <span /><span>Renglón del papel → producto en el sistema</span>
                <span className="text-right">Entra</span><span className="text-right">Costo c/IVA → total</span>
                <span className="text-right">Remar. %</span><span className="text-right">P. venta</span>
              </div>
              </div>
              {itemsCalc.map((i: any, idx: number) => i.juntadoEn ? null : (
                <div key={idx} id={`renglon-${idx}`} className={'rounded-xl border px-3 py-2.5 ' + (i.sugerido ? 'border-dorado bg-crema-claro' : i.incluir ? 'border-black/[0.06] bg-white' : 'border-transparent bg-crema-claro') + (marcados.includes(idx) ? ' ring-2 ring-info' : '')}>
                  {escaneados.includes(idx) && <p className="mb-1 text-xs font-semibold text-ok">Escaneado: el código de barras confirma el producto</p>}
                  {i._esDevolucion ? (
                    // DEVOLUCIÓN al proveedor (3/11/2026): sale del stock y su plata, que
                    // el pie ya descontó, no se reparte sobre los demás costos
                    <div className="flex items-start gap-2.5">
                      <input type="checkbox" checked={!!i.incluir && !!i.sku} disabled={!i.sku || i.sugerido} onChange={(e) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, incluir: e.target.checked } : x))} aria-label={`Restar del stock ${i.nombre ?? i.descripcion}`} className="mt-1 size-4 shrink-0 accent-marca" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="min-w-0 font-mono text-sm leading-snug text-tinta [overflow-wrap:anywhere]">{i.descripcion}</span>
                          <span className="font-mono text-xs tabular-nums text-tinta/60">devolución de <b className="text-tinta/70">{pesos(Math.abs(netoDelRenglon(i)))}</b>{numImp(i._descuento) !== 0 ? ' (ya con su rebaja)' : ''}</span>
                          {!i.sku ? <Sello tono="ojo">falta el producto</Sello>
                            : i.sugerido ? <Sello tono="oro">¿es este producto?</Sello>
                            : i.incluir ? <Sello tono="ok">sale del stock</Sello>
                            : <Sello>no se resta</Sello>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-tinta/70">
                          {i.sku ? (
                            <>
                              <span>Vuelve al proveedor: <b className="text-tinta">{i.nombre ?? i.sku}</b></span>
                              {i.sugerido ? (
                                <>
                                  {i.motivoIa && <span className="text-tinta/60">({String(i.motivoIa).slice(0, 110)})</span>}
                                  <button onClick={() => confirmarSugerencia(idx)} className={CHIP_ACCION}>Es este</button>
                                  <button onClick={() => rechazarSugerencia(idx)} className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}>No es</button>
                                </>
                              ) : (
                                <button onClick={() => setVinculaIdx(vinculaIdx === idx ? null : idx)} className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}>cambiar</button>
                              )}
                              <label className="flex items-center gap-1.5">
                                <span>salen</span>
                                <input key={`dev-${idx}-${numImp(i.cantidad)}`} type="number" min="0" step="1" inputMode="decimal" defaultValue={numImp(i.cantidad)}
                                  onBlur={(e) => unidadesDevueltas(idx, Number(e.target.value))}
                                  aria-label={`Unidades devueltas de ${i.nombre ?? i.descripcion}`} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'w-16 text-right')} />
                                <span>unidades</span>
                              </label>
                            </>
                          ) : (
                            <>
                              <span>Elegí qué producto vuelve para restarlo del stock.</span>
                              <button onClick={() => setVinculaIdx(vinculaIdx === idx ? null : idx)} className={CHIP_ACCION}>Vincular producto</button>
                            </>
                          )}
                          <button onClick={() => marcarDevolucion(idx, false)} className={unir(ENLACE, 'ml-auto text-tinta/70 hover:text-marca-hondo')}>No es una devolución</button>
                        </div>
                      </div>
                    </div>
                  ) : i._esDescuento ? (
                    <div className={'flex items-start gap-2.5' + (i.noAplicar ? ' opacity-60' : '')}>
                      <IconoRebaja className="mt-0.5 size-4 shrink-0 text-tinta/60" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="min-w-0 font-mono text-sm leading-snug text-tinta [overflow-wrap:anywhere]">{i.descripcion}</span>
                          <span className="font-mono text-xs tabular-nums text-tinta/60">rebaja de <b className="text-tinta/70">{pesos(Math.abs(numImp(i.cantidad) * numImp(i.precio)) || Math.abs(numImp(i.importe)))}</b></span>
                          {i.noAplicar ? <Sello>sin aplicar</Sello>
                            : sinAtribuir.some((x) => x.descripcion === i.descripcion) ? <Sello tono="ojo">sin destino</Sello>
                            : grupoDeDescuento.has(idx) ? <Sello tono="ok">repartida en {grupoDeDescuento.get(idx)!.n}</Sello>
                            : <Sello tono="ok">aplicada</Sello>}
                          {/* mercadería que vuelve, leída como rebaja (3/11/2026) */}
                          <button onClick={() => marcarDevolucion(idx, true)} className={unir(ENLACE, 'ml-auto text-xs text-tinta/70 hover:text-marca-hondo')}>Es una devolución</button>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-tinta/70">
                          {i.noAplicar ? (
                            <>No baja ningún costo: la mercadería queda a precio de lista y la rebaja queda como bonificación de la factura (la cuenta la resta una vez).
                              <button onClick={() => noAplicarDescuento(idx, false)} className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}>Aplicar de nuevo</button></>
                          ) : sinAtribuir.some((x) => x.descripcion === i.descripcion) ? (
                            <><span className="text-marca-hondo">No se sabe a qué renglón corresponde{numImp(i.descuentoPct) > 0 ? ` (dice ${numImp(i.descuentoPct)}% y no cierra con ninguno)` : ''}: por ahora baja el costo de todos los renglones, en proporción.</span>
                              <button onClick={() => noAplicarDescuento(idx, true)} className={CHIP_ACCION}>No aplicar — dejar a precio de lista</button></>
                          ) : grupoDeDescuento.has(idx) ? (
                            <>Se reparte entre los {grupoDeDescuento.get(idx)!.n} renglones de arriba{grupoDeDescuento.get(idx)!.pct ? ` (${grupoDeDescuento.get(idx)!.pct}%)` : ''}, proporcional a cada uno.
                              <button onClick={() => noAplicarDescuento(idx, true)} className={CHIP_ACCION}>No aplicar</button></>
                          ) : (
                            <>{destinoDeDescuento.get(idx)?.motivo === 'regalo' ? 'Va sin cargo: se descuenta entero del renglón de arriba.' : destinoDeDescuento.get(idx)?.motivo === 'devolucion' ? `Rebaja la devolución del renglón ${destinoDeDescuento.get(idx)!.renglon + 1}: se devuelve por menos plata y no toca la mercadería.` : 'Se descuenta del renglón que nombra.'}
                              <button onClick={() => noAplicarDescuento(idx, true)} className={CHIP_ACCION}>No aplicar</button></>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                  <div className="flex items-start gap-2.5">
                    <input type="checkbox" checked={i.incluir} disabled={i.sugerido} onChange={(e) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, incluir: e.target.checked } : x))} aria-label={`Incluir ${i.nombre ?? i.descripcion}`} className="mt-0.5 size-5 shrink-0 accent-marca" />
                    <div className="@container min-w-0 flex-1 space-y-1.5">
                      {/* 1 · lo que dice el papel, tal cual, con sus sellos */}
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        {/* qué es cada línea, sin tener que preguntarlo (18/11/2026, Juan Pablo: «¿cuál va a utilizar?») */}
                        <span className="text-xs text-tinta/60">Dice el papel:</span>
                        <span className="min-w-0 font-mono text-sm leading-snug text-tinta [overflow-wrap:anywhere]">{i.descripcion}</span>
                        {esRenglonAgregado(i) && (
                          <>
                            <Sello tono="info">{i.agregado?.por === 'IA' ? 'lo agregó el chat' : 'agregado a mano'}</Sello>
                            <button type="button" onClick={() => quitarRenglonAgregado(idx)} className={CHIP_ACCION} aria-label={`Quitar el renglón ${idx + 1}: ${i.descripcion}`}>Quitar</button>
                          </>
                        )}
                        {(!i.papel || i.porPeso) && (
                          <span className="font-mono text-xs tabular-nums text-tinta/60">
                            {numImp(i.cantidad).toLocaleString('es-AR')} × {pesos(numImp(i.precio))}
                            {i.importe != null && i.importe !== '' ? <> = <b className="text-tinta/70">{pesos(Math.abs(numImp(i.importe)))}</b></> : null}
                          </span>
                        )}
                        {numImp(i.unidadesPorBulto) > 1 && <Sello tono="oro">×{Math.round(numImp(i.unidadesPorBulto))}: ¿cajas o unidades?</Sello>}
                        {numImp(i.bultoAplicado) > 1 && <Sello tono="info">×{Math.round(numImp(i.bultoAplicado))} → unidades</Sello>}
                        {estadoDelBulto(i) === 'ya_en_unidades' && <Sello tono="ok">×{Math.round(numImp(i.bultoDescartado))} · ya en unidades</Sello>}
                        {estadoDelBulto(i) === 'caja' && <Sello tono="info">caja ×{Math.round(numImp(i.bultoDescartado))}</Sello>}
                        {numImp(i.envaseAplicado) > 1 && <Sello tono="info">u. → cajas ×{Math.round(numImp(i.envaseAplicado))}</Sello>}
                        {numImp(i.paqueteAplicado) > 0 && <Sello tono="info">kg → paq. {Math.round(numImp(i.paqueteAplicado))} g</Sello>}
                        {sinCargoDe(i) > 0 ? (
                          <>
                            <Sello tono="ok">{enKilos(unidadesFacturadas(i) - sinCargoDe(i))} pagas + {enKilos(sinCargoDe(i))} sin cargo (renglones {i.regalos.flatMap((r: any) => [r.renglon, r.descuento].filter((x: any) => x != null)).join(', ')} del papel)</Sello>
                            <button type="button" onClick={() => separarJuntados(idx)} className={CHIP_ACCION} aria-label={`Separar lo sin cargo del renglón ${idx + 1}`}>Separar</button>
                          </>
                        ) : esSinCargo(i) ? <Sello tono="ok">sin cargo</Sello> : numImp(i.bonificacionPct) > 0 ? <Sello tono="ok">bonif. {numImp(i.bonificacionPct)}%</Sello> : numImp(i.bonifIncluidaPct) > 0 ? <Sello tono="ok">bonif. {numImp(i.bonifIncluidaPct)}% ya en el precio</Sello> : null}
                        {numImp(i._descuento) < 0 && (descuentoDesmedido(i) ? <Sello tono="ojo">desc. sin aplicar</Sello> : <Sello tono="ok">desc. aplicado</Sello>)}
                        {i.devueltoAMano && <Sello tono="ojo">devuelto (anotado a mano) · no entra al stock</Sello>}
                        {faltanDe(i) > 0 && <Sello tono="ojo">{i.porPeso ? 'entran' : 'llegaron'} {enKilos(unidadesFacturadas(i) - faltanDe(i))} de {enKilos(unidadesFacturadas(i))}{i.porPeso ? ' kg' : ''} · faltan {enKilos(faltanDe(i))} · espera nota de crédito</Sello>}
                        {Array.isArray(i.junta) && i.junta.length > 0 && (
                          <>
                            <Sello tono="info">junta {i.junta.length + 1} renglones del papel: {[idx + 1, ...i.junta.map((x: any) => x.renglon)].join(', ')}</Sello>
                            <button type="button" onClick={() => separarJuntados(idx)} className={CHIP_ACCION} aria-label={`Separar los renglones juntados en el ${idx + 1}`}>Separar</button>
                          </>
                        )}
                        {numImp(i.cantidadCorregida) > 0 && <Sello tono="ok">cant. corregida</Sello>}
                        {correccionRenglon(i)?.seguro === false && <Sello tono="ojo">revisar lectura</Sello>}
                        {(medidaVariable(i) || i.porPeso) && <Sello tono="info">por peso</Sello>}
                        {i.sugerido && <Sello tono="oro">¿es este?</Sello>}
                        {/* IVA del renglón: siempre a la vista y siempre corregible. Lo que se
                            elige acá manda sobre lo impreso (la lectura pudo tomar mal el %). */}
                        {discriminaIva && numImp(i.cantidad) > 0 && alicDe(idx) != null && (
                          <label
                            className={'ml-auto inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marca ' +
                              (origenAlic(idx) === 'elegida' ? 'border-tinta bg-tinta text-crema'
                                : ivaFactura?.estado === 'no_cierra' ? 'border-marca/60 bg-marca-suave text-marca-hondo'
                                : 'border-black/15 bg-white text-tinta/70')}
                            title={{ elegida: 'Alícuota elegida a mano', impresa: 'Alícuota impresa en la factura', catalogo: 'Alícuota del producto en el catálogo', general: 'La fila no imprime alícuota: se toma 21%' }[origenAlic(idx) ?? 'general'] + '. Cambiala si no es la correcta: se recalcula todo.'}
                          >
                            IVA
                            <select
                              value={String(alicDe(idx))}
                              onChange={(e) => elegirAlicuota([idx], Number(e.target.value))}
                              className="bg-transparent font-semibold tabular-nums outline-none"
                            >
                              {ALICUOTAS_IVA.map((a) => <option key={a} value={String(a)} className="text-tinta">{String(a).replace('.', ',')}%</option>)}
                            </select>
                            <span className="opacity-60">{{ elegida: 'a mano', impresa: 'factura', catalogo: 'catálogo', general: 'general' }[origenAlic(idx) ?? 'general']}</span>
                            {origenAlic(idx) === 'elegida' && (
                              <button type="button" onClick={(e) => { e.preventDefault(); elegirAlicuota([idx], null); }} className="relative opacity-70 before:absolute before:-inset-2 hover:opacity-100" title="Volver a la alícuota de la factura / catálogo" aria-label="Volver a la alícuota de la factura / catálogo">↺</button>
                            )}
                          </label>
                        )}
                        {/* «lleva internos» (3/11/2026): solo en facturas con impuestos internos */}
                        {impIntDoc > 0 && numImp(i.cantidad) > 0 && (
                          <button
                            type="button"
                            onClick={() => (internosDeIdx.has(idx)
                              ? marcarInternos([idx], false)
                              // si la cuenta ya había elegido otros, se marcan junto con este
                              : marcarInternos(internos.estado === 'cierra' ? [...internosDeIdx.keys(), idx] : [idx], true))}
                            className={'inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs ' +
                              (internosDeIdx.has(idx) ? 'border-tinta bg-tinta text-crema'
                                : candidatosInternos.includes(idx) ? 'border-marca/60 bg-marca-suave text-marca-hondo'
                                : 'border-black/15 bg-white text-tinta/60')}
                            title={internosDeIdx.has(idx) ? 'Este producto paga impuestos internos. Tocá si no los paga.' : 'Este producto no paga impuestos internos. Tocá si los paga.'}
                          >
                            {internosDeIdx.has(idx) ? `internos ${pesos(internosDeIdx.get(idx)!)}` : 'sin internos'}
                          </button>
                        )}
                      </div>

                      {/* 1 bis · los números del papel, editables, con la cuenta en vivo (8/10/2026) */}
                      {i.papel && !i.porPeso && <PapelDelRenglon i={i} idx={idx} onCambiarPapel={cambiarPapel} onCambiarDato={cambiarDato} />}

                      {/* 2 · lo que entra al sistema: producto y números, en columnas fijas */}
                      {/* Se adapta al ancho de la TARJETA (container query), no al de la ventana:
                          con el documento original abierto al lado, la columna del nombre quedaba
                          en cero y el nombre se partía letra por letra. Si no entra, el nombre va
                          en su propia línea de ancho completo y los números abajo. */}
                      <div className="grid grid-cols-[72px_minmax(0,1fr)] @min-[46rem]:grid-cols-[minmax(11rem,1fr)_72px_290px_64px_92px] items-center gap-2">
                        <div className="col-span-full @min-[46rem]:col-span-1 min-w-0 text-xs leading-snug">
                          {i.sugerido && i.nombre ? (
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-dorado-hondo">¿Es <b className="text-tinta">{conCodigo(i.nombre, i)}</b>?</span>
                              <Boton tamano="chico" variante="secundario" onClick={() => confirmarSugerencia(idx)}>Sí, es este</Boton>
                              <button onClick={() => rechazarSugerencia(idx)} className={CHIP_ACCION}>Buscar otro</button>
                              {i.motivoIa && <span className="basis-full text-xs text-tinta/60">{String(i.motivoIa).replace(/\s*:\s*puede ser otro producto.*$/i, '').slice(0, 110)}</span>}
                            </span>
                          ) : i.nombre ? (
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {/* el nombre entero (baja de renglón si hace falta): es lo que se mira
                                  para confirmar que el vínculo es el correcto sin entrar a "cambiar" */}
                              <span className="min-w-0 break-words text-ok" title={i.nombre}>Entra al stock como <b>{conCodigo(i.nombre, i)}</b></span>
                              {(() => {
                                // con lo que el renglón dice AHORA: cambia con cada botón (6/10/2026)
                                const v = variacionCosto(i, idx);
                                if (v == null) return null;
                                return numImp(i.unidadesPorBulto) > 1 && Math.abs(v) > 300
                                  ? <span className="text-tinta/60">precio de caja vs. unidad</span>
                                  : <span className={Math.abs(v) > 25 ? 'text-marca-hondo' : 'text-tinta/60'} title="Costo final de este renglón contra el costo del producto en el catálogo">{numImp(i.costoCatalogo) > 0 ? <>costo antes {pesos(numImp(i.costoCatalogo))} · </> : 'costo '}{v > 0 ? '+' : ''}{String(v).replace('.', ',')}%</span>;
                              })()}
                              <button onClick={() => setVinculaIdx(idx)} className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}>cambiar</button>
                              {!i.porPeso && !medidaVariable(i) && !(numImp(i.bultoAplicado) > 1) && !(numImp(i.unidadesPorBulto) > 1) && !(numImp(i.bultoDescartado) > 1) && !(numImp(i.envaseAplicado) > 1) && !(numImp(i.paqueteAplicado) > 0) && (
                                <>
                                  <button
                                    onClick={() => void abrirPesoEdit(idx, i.sku)}
                                    className={unir(ENLACE, 'text-info hover:text-tinta')}
                                    title="La factura lo trae por unidad pero en stock va por kilo: cargá cuántos kilos vinieron"
                                  >
                                    es por peso
                                  </button>
                                  <button
                                    onClick={() => { setPesoEdit(null); setBultoEdit(bultoEdit?.idx === idx ? null : { idx, unidades: '' }); }}
                                    className={unir(ENLACE, 'text-info hover:text-tinta')}
                                    title="Cada unidad de la factura es una caja o display: cargá cuántas unidades trae"
                                  >
                                    es por bulto
                                  </button>
                                </>
                              )}
                              {pesoEdit?.idx === idx && (
                                <span className="flex basis-full flex-wrap items-center gap-2 rounded-xl bg-info-suave px-3 py-2 text-info">
                                  ¿Cuántos kilos vinieron?
                                  <input
                                    autoFocus type="number" step="0.001" min="0" inputMode="decimal"
                                    value={pesoEdit.kg}
                                    onChange={(e) => setPesoEdit({ ...pesoEdit, kg: e.target.value })}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') void confirmarPeso(idx, i.sku, i.nombre);
                                      if (e.key === 'Escape') setPesoEdit(null);
                                    }}
                                    placeholder="kg"
                                    aria-label="Kilos que vinieron"
                                    className={unir(CAMPO_FILA_BASE, 'w-24 border-info/30 bg-white')}
                                  />
                                  {Number(pesoEdit.kg) > 0 && (
                                    <span className="text-info/80">
                                      → {pesos((Math.abs(numImp(i.importe)) || numImp(i.cantidad) * Math.abs(numImp(i.precio))) / Number(pesoEdit.kg))} el kilo
                                    </span>
                                  )}
                                  <Boton
                                    tamano="chico"
                                    disabled={!(Number(pesoEdit.kg) > 0)}
                                    onClick={() => void confirmarPeso(idx, i.sku, i.nombre)}
                                  >
                                    Pasar a kilos
                                  </Boton>
                                  <button onClick={() => setPesoEdit(null)} className={unir(ENLACE, 'text-info')}>cancelar</button>
                                  <span className="basis-full">
                                    {pesoEdit.enCatalogo === true ? (
                                      <span className="inline-flex items-center gap-1"><IconoOk className="size-4 shrink-0" />En el catálogo ya se vende por peso.</span>
                                    ) : (
                                      <label className="inline-flex min-h-9 items-center gap-2">
                                        <input
                                          className="size-5 shrink-0 accent-marca"
                                          type="checkbox"
                                          checked={pesoEdit.marcarCatalogo}
                                          disabled={pesoEdit.enCatalogo === null}
                                          onChange={(e) => setPesoEdit({ ...pesoEdit, marcarCatalogo: e.target.checked })}
                                        />
                                        {pesoEdit.enCatalogo === null
                                          ? 'Revisando el catálogo…'
                                          : <>Marcar el producto como <b>vendido por peso</b> en el catálogo (la caja lo va a cobrar por kilo)</>}
                                      </label>
                                    )}
                                  </span>
                                </span>
                              )}
                              {bultoEdit?.idx === idx && (
                                <span className="flex basis-full flex-wrap items-center gap-2 rounded-xl bg-info-suave px-3 py-2 text-info">
                                  ¿Cuántas unidades trae cada caja?
                                  <input
                                    autoFocus type="number" step="1" min="2" inputMode="numeric"
                                    value={bultoEdit.unidades}
                                    onChange={(e) => setBultoEdit({ idx, unidades: e.target.value.replace(/[^\d]/g, '') })}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && Number(bultoEdit.unidades) > 1) { pasarABultoManual(idx, Number(bultoEdit.unidades)); setBultoEdit(null); }
                                      if (e.key === 'Escape') setBultoEdit(null);
                                    }}
                                    placeholder="u."
                                    aria-label="Unidades por caja"
                                    className={unir(CAMPO_FILA_BASE, 'w-20 border-info/30 bg-white')}
                                  />
                                  {Number(bultoEdit.unidades) > 1 && (
                                    <span className="text-info/80">
                                      → {numImp(i.cantidad) * Number(bultoEdit.unidades)} unidades a {pesos(numImp(i.precio) / Number(bultoEdit.unidades))} c/u
                                    </span>
                                  )}
                                  <Boton
                                    tamano="chico"
                                    disabled={!(Number(bultoEdit.unidades) > 1)}
                                    onClick={() => { pasarABultoManual(idx, Number(bultoEdit.unidades)); setBultoEdit(null); }}
                                  >
                                    Multiplicar{Number(bultoEdit.unidades) > 1 ? ` ×${bultoEdit.unidades}` : ''}
                                  </Boton>
                                  {Number(bultoEdit.unidades) > 1 && Number.isInteger(numImp(i.cantidad) / Number(bultoEdit.unidades)) && (
                                    <span className="flex basis-full flex-wrap items-center gap-2">
                                      <span className="text-info">…o al revés, la factura trae unidades sueltas y en stock va la caja:
                                        {' '}{numImp(i.cantidad)} u. = <b>{numImp(i.cantidad) / Number(bultoEdit.unidades)} cajas</b> a {pesos(numImp(i.precio) * Number(bultoEdit.unidades))}</span>
                                      <Boton
                                        tamano="chico"
                                        variante="secundario"
                                        onClick={() => { armarEnvases(idx, Number(bultoEdit.unidades)); setBultoEdit(null); }}
                                      >
                                        Armar cajas
                                      </Boton>
                                    </span>
                                  )}
                                  <button onClick={() => setBultoEdit(null)} className={unir(ENLACE, 'text-info')}>cancelar</button>
                                </span>
                              )}
                              {avisoCatalogo?.idx === idx && (
                                <span className={'basis-full ' + (avisoCatalogo.error ? 'text-marca-hondo' : 'text-ok')}>
                                  {avisoCatalogo.texto}
                                  <button onClick={() => setAvisoCatalogo(null)} className={unir(ENLACE, 'ml-2 text-tinta/70')}>ok</button>
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {i.avisoMedida && <span className="basis-full text-marca-hondo">Medida distinta ({i.avisoMedida}): es otro producto.</span>}
                              <Boton tamano="chico" variante="secundario" onClick={() => setVinculaIdx(vinculaIdx === idx ? null : idx)}>Vincular producto</Boton>
                              <button onClick={() => abrirAlta(idx, i)} className={CHIP_ACCION}>Dar de alta</button>
                            </span>
                          )}
                        </div>
                        {i.papel && !i.porPeso ? (
                          <span className="importe text-right text-sm font-semibold text-tinta" title="Lo que entra al stock: se corrige con los números del papel">{cantidadQueEntra(i).toLocaleString('es-AR', { maximumFractionDigits: 3 })}</span>
                        ) : (
                          <input type="number" step="any" min="0" value={i.cantidad} onChange={(e) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, cantidad: Number(e.target.value) } : x))} aria-label="Cantidad" className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'importe')} />
                        )}
                        {/* costo: el precio del papel (corregible) → el costo final que queda en stock, en la misma línea */}
                        <div className="col-span-1 flex flex-wrap items-center justify-end gap-1.5 tabular-nums">
                          {(!i.papel || i.porPeso) && <input
                            type="number" step="any" min="0" value={i.precio}
                            onChange={(e) => setFotoItems((xs) => xs.map((x, j) => {
                              if (j !== idx) return x;
                              const p = Number(e.target.value) || 0;
                              return { ...x, precio: p, importe: numImp(x.cantidad) * p, cantidadCorregida: null, bultoConsumido: null };
                            }))}
                            title="Precio unitario tal como está en el papel (sin IVA): corregilo si la lectura falló"
                            aria-label="Precio del papel"
                            className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'importe w-[78px] px-1.5')}
                          />}
                          {/* la casilla es la LISTA del papel; lo pagado va a la vista, para que la
                              flecha no parezca «lista + impuestos» (4/11/2026, el jamón de Oxxon) */}
                          {(!i.papel || i.porPeso) && Math.abs(precioEfectivo(i) - numImp(i.precio)) > 0.5 && (
                            <span className="whitespace-nowrap text-xs text-ok" title={`Lo que se paga por ${i.porPeso ? 'kilo' : 'unidad'}, con el descuento`}>
                              −{numImp(i.bonificacionPct) > 0 ? `${numImp(i.bonificacionPct)} %` : 'desc.'} = <b>{pesos(precioEfectivo(i))}</b>
                            </span>
                          )}
                          {(i.papel && !i.porPeso) || Math.abs(costoFinal(i, idx) - precioEfectivo(i)) > 0.5 ? (
                            <span
                              className="whitespace-nowrap text-right leading-none"
                              title={desgloseCosto(i, idx)}
                            >
                              <span className="text-tinta/60">→</span> <b className="text-sm font-semibold text-tinta">{pesos(costoFinal(i, idx))}</b>
                              <span className="ml-1 text-xs uppercase tracking-wide text-tinta/60">c/IVA</span>
                            </span>
                          ) : null}
                          {numImp(i.cantidad) > 0 && (
                            <span
                              className="whitespace-nowrap text-right leading-none"
                              title={`Total del renglón: ${numImp(i.cantidad).toLocaleString('es-AR')} × ${pesos(costoFinal(i))} (costo final por unidad)`}
                            >
                              <span className="text-tinta/60">{faltanDe(i) > 0 ? 'se pagan ' : '×'}{numImp(i.cantidad).toLocaleString('es-AR')} =</span>{' '}
                              <b className="text-sm font-semibold text-tinta">{pesos(numImp(i.cantidad) * costoFinal(i))}</b>
                            </span>
                          )}
                        </div>
                        <div>
                          <input type="number" value={i.margenPct} placeholder="rubro" aria-label="Remarcación %" onChange={(e) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, margenPct: e.target.value === '' ? '' : Number(e.target.value) } : x))} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR, 'importe')} />
                          <AvisoMargen
                            sku={i.sku}
                            habitualExterno={i.match?.margenPct ?? null}
                            valor={i.margenPct}
                            poner={(v) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, margenPct: v === '' ? '' : Number(v) } : x))}
                          />
                        </div>
                        <PrecioDirecto
                          costo={costoFinal(i, idx)}
                          precio={i.margenPct === '' || i.margenPct == null ? null : precioVenta(i)}
                          precioAntes={numImp(i.precioActual) || null}
                          poner={(m) => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, margenPct: m } : x))}
                        />
                      </div>

                      {/* 2 bis · entró a $0 hace poco: esta factura le pone el precio (10/10/2026) */}
                      {!soloLaFactura && i.incluir && i.sku && !i._esDescuento && asignadosPrecioCero[i.sku] && (() => {
                        const p = asignadosPrecioCero[i.sku];
                        const tildado = soloPrecio[i.sku] !== false;
                        const dif = diferenciaPrecioCero(p, Number(itemsFusionados.find((x) => x.sku === i.sku)?.cantidad ?? 0));
                        return (
                          <label className={'flex items-start gap-2 rounded-xl px-2.5 py-1.5 text-xs leading-snug ' + (tildado ? 'bg-info-suave text-info' : 'bg-crema-claro text-tinta/70')}>
                            <input type="checkbox" checked={tildado} onChange={(e) => setSoloPrecio((x) => ({ ...x, [i.sku]: e.target.checked }))} className="mt-px size-4 shrink-0 accent-marca" />
                            <span>
                              {textoPrecioCero(p)}
                              {tildado && dif && <span className="block text-info/80">{dif}</span>}
                              {!tildado && <span className="block">Destildado: entra como compra normal y suma stock.</span>}
                            </span>
                          </label>
                        );
                      })()}

                      {/* 3 · una nota por situación, una línea y un solo botón */}
                      {(numImp(i._descuento) < 0 || numImp(i.cantidadCorregida) > 0 || correccionRenglon(i)?.seguro === false || esSinCargo(i) || numImp(i.bonificacionPct) > 0 || numImp(i.unidadesPorBulto) > 1 || numImp(i.bultoAplicado) > 1 || numImp(i.bultoDescartado) > 1 || numImp(i.envaseAplicado) > 1 || numImp(i.paqueteAplicado) > 0 || !!sugerirConversion(i) || i.importeConIvaLeido != null || medidaVariable(i) || (i.porPeso && numImp(i.cantidad) > 0 && !medidaVariable(i))) && (
                      <div className="flex flex-col gap-1 text-xs leading-snug">
                        {numImp(i._descuento) < 0 && (descuentoDesmedido(i) ? (
                          <span className="rounded-xl bg-marca-suave px-2.5 py-1.5 text-marca-hondo"><IconoAtencion className="mr-1 inline size-4 align-[-3px]" />El descuento ({pesos(Math.abs(numImp(i._descuento)))}) supera al renglón ({pesos(Math.abs(baseUnitaria(i) * (numImp(i.cantidad) || 1)))}): no se aplicó. Suele ser de varios renglones o de toda la factura; revisalo antes de registrar.</span>
                        ) : (
                          <span className="rounded-xl bg-ok-suave px-2.5 py-1.5 text-ok">Con el descuento: {pesos(baseUnitaria(i))} − {pesos(Math.abs(numImp(i._descuento)) / (numImp(i.cantidad) || 1))} = <b>{pesos(precioEfectivo(i))}</b> por unidad.</span>
                        ))}
                        {numImp(i.cantidadCorregida) > 0 && (
                          <span className="rounded-xl bg-ok-suave px-2.5 py-1.5 text-ok">Cantidad corregida: {numImp(i.bultoConsumido) > 1
                            ? <>el papel decía <b>{cuantos(numImp(i.cantidadCorregida), 'bulto')} de {numImp(i.bultoConsumido)}</b> al precio por unidad; el importe ({pesos(Math.abs(numImp(i.importe)))}) da <b>{numImp(i.cantidad)}</b> unidades.</>
                            : <>se leyó {numImp(i.cantidadCorregida)}, pero el importe ({pesos(Math.abs(numImp(i.importe)))}) ÷ el precio da exactamente <b>{numImp(i.cantidad)}</b>.</>}
                            <button onClick={() => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, cantidad: numImp(x.cantidadCorregida), cantidadCorregida: null, unidadesPorBulto: numImp(x.bultoConsumido) > 1 ? numImp(x.bultoConsumido) : x.unidadesPorBulto, bultoConsumido: null } : x))} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                          </span>
                        )}
                        {correccionRenglon(i)?.seguro === false && (
                          <span className="rounded-xl bg-atencion-suave px-2.5 py-1.5 text-atencion">{numImp(i.cantidad)} × {pesos(numImp(i.precio))} no da el importe del papel ({pesos(Math.abs(numImp(i.importe)))}). ¿El precio es <b>{pesos(correccionRenglon(i)!.valor)}</b>?
                            <Boton tamano="chico" variante="secundario" onClick={() => setFotoItems((xs) => xs.map((x, j) => j === idx ? { ...x, precio: correccionRenglon(i)!.valor } : x))} className="ml-2 align-middle">Usar {pesos(correccionRenglon(i)!.valor)}</Boton>
                          </span>
                        )}
                        {esSinCargo(i) ? (
                          <span className="rounded-xl bg-ok-suave px-2.5 py-1.5 text-ok">Sin cargo: entran {numImp(i.cantidad)} que no se pagan. Con el PIN del dueño (abajo) se reparten en el grupo del mismo precio; sin él, solo abaratan este producto.</span>
                        ) : numImp(i.bonificacionPct) > 0 && precioEfectivo(i) > numImp(i.precio) * 1.001 && !(numImp(i.unidadesPorBulto) > 1) ? (
                          // con bonificación no se puede pagar MÁS que la lista: la cantidad está mal (4/11/2026)
                          <span className="rounded-xl bg-atencion-suave px-2.5 py-1.5 text-atencion">Bonificado {numImp(i.bonificacionPct)}%, pero así se pagaría {pesos(precioEfectivo(i))} por unidad, más que los {pesos(numImp(i.precio))} de lista: la cantidad no es la del papel. Corregila en la tabla o en el chat.</span>
                        ) : numImp(i.bonificacionPct) > 0 ? (
                          <span className="rounded-xl bg-ok-suave px-2.5 py-1.5 text-ok">Bonificado {numImp(i.bonificacionPct)}%: {
                            // Con el bulto sin decidir y el precio del papel por unidad (Oxxon, 7/10/2026:
                            // 3 cajas × 10 × $3.950,89), lo pagado se compara por UNIDAD; antes decía
                            // "se paga $35.558 (la caja) de los $3.951 (la unidad) de lista".
                            numImp(i.unidadesPorBulto) > 1 && precioYaEsDeLaUnidad(i, Math.round(numImp(i.unidadesPorBulto)))
                              ? <>se paga {pesos(precioEfectivo(i) / Math.round(numImp(i.unidadesPorBulto)))} por unidad de los {pesos(numImp(i.precio))} de lista.</>
                              : <>se paga {pesos(precioEfectivo(i))} de los {pesos(numImp(i.precio))} de lista.</>
                          }
                          {/* la bonificación se dedujo del importe: entran las unidades del papel,
                              pero si de verdad llegaron menos, se elige acá (3/11/2026) */}
                          {numImp(i.cantidadAlternativa) > 0 && (
                            <> Entran las {numImp(i.cantidad)} del papel. ¿O llegaron {numImp(i.cantidadAlternativa)} sin descuento?
                              <button onClick={() => usarCantidadAlternativa(idx)} className={unir(ENLACE, 'ml-1 text-tinta/70 hover:text-marca-hondo')}>Usar {numImp(i.cantidadAlternativa)}</button></>
                          )}</span>
                        ) : null}
                        {(() => {
                          // «×N» sin resolver: la pregunta, la evidencia y las TRES salidas
                          // (6/10/2026). Antes afirmaba "28 caja(s) = 392 unidades" y el
                          // único botón multiplicaba, aunque los 28 ya fueran unidades.
                          const o = opcionesDelBulto(i);
                          if (!o) return null;
                          const cant = (n: number) => n.toLocaleString('es-AR');
                          const marca = (s: 'unidades' | 'convertir' | 'caja') => (o.sugerida === s ? <span className="ml-1 font-semibold">· sugerido</span> : null);
                          const salidas = [
                            { clave: 'unidades' as const, boton: <Boton key="u" tamano="chico" variante="secundario" onClick={() => marcarYaEnUnidades(idx)}>Ya vienen en unidades{marca('unidades')}</Boton>, cuenta: <>{cant(o.talCual.cantidad)} a {pesos(o.talCual.precio)}</> },
                            // "Multiplicar", no "Pasar a unidades": al lado de "Ya vienen en
                            // unidades" eran dos botones con "unidades" que hacían lo opuesto
                            // (Ana: "si yo pongo pasar a unidades me toma 28 cajas")
                            { clave: 'convertir' as const, boton: <Boton key="c" tamano="chico" variante="secundario" onClick={() => void pasarAUnidad(idx)}>Multiplicar ×{o.n}{marca('convertir')}</Boton>, cuenta: <>{cant(o.convertido.cantidad)} a {pesos(o.convertido.precio)}</> },
                            { clave: 'caja' as const, boton: <Boton key="k" tamano="chico" variante="secundario" onClick={() => marcarEnCajas(idx)}>Dejar en cajas{marca('caja')}</Boton>, cuenta: <>el producto es la caja</> },
                          ];
                          // la sugerida primero; sin sugerencia, en el orden de siempre
                          if (o.sugerida) salidas.sort((a, b) => Number(b.clave === o.sugerida) - Number(a.clave === o.sugerida));
                          return (
                            <span className="flex flex-col gap-1.5 rounded-xl bg-info-suave px-2.5 py-2 text-info">
                              <span>
                                {o.dice} <b>×{o.n}</b> (lo que trae cada caja). {o.pregunta}
                                {o.motivo && <span className="block text-info/80">{o.rechazada ? 'El lector lo había resuelto así' : o.sugerida === 'convertir' ? 'Parecen cajas' : o.sugerida === 'unidades' ? 'Parecen unidades' : o.sugerida === 'caja' ? 'Parece que el producto es la caja' : 'Ojo'}: {o.motivo}.</span>}
                              </span>
                              <span className="flex flex-wrap gap-x-3 gap-y-1.5">
                                {salidas.map((s) => (
                                  <span key={s.clave} className="inline-flex flex-wrap items-center gap-1.5">
                                    {s.boton}
                                    <span className="text-info/80">{s.cuenta}</span>
                                  </span>
                                ))}
                              </span>
                            </span>
                          );
                        })()}
                        {estadoDelBulto(i) === 'ya_en_unidades' && (
                          // a lo que factura el renglón (el importe), igual que las cuentas de los botones
                          <span className="text-ok">Entran <b>{numImp(i.cantidad).toLocaleString('es-AR')}</b> a {pesos(baseUnitaria(i))}, como dice el papel: el ×{Math.round(numImp(i.bultoDescartado))} es lo que trae cada caja, no la cantidad.
                            {i.bultoAuto && i.razonBulto?.motivo && <span className="text-tinta/70"> Lo decidió el lector: {i.razonBulto.motivo}.</span>}
                            {/* "cambiar", no "no, son cajas": vuelve a la pregunta, no deja nada en cajas */}
                            <button onClick={() => deshacerBultoDescartado(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>{i.bultoAuto ? 'cambiar' : 'deshacer'}</button>
                          </span>
                        )}
                        {estadoDelBulto(i) === 'caja' && (
                          <span className="text-info">Entran <b>{cuantos(numImp(i.cantidad), 'caja')} de {Math.round(numImp(i.bultoDescartado))}</b> a {pesos(baseUnitaria(i))}: el producto es la caja.
                            {i.bultoAuto && i.razonBulto?.motivo && <span className="text-tinta/70"> Lo decidió el lector: {i.razonBulto.motivo}.</span>}
                            <button onClick={() => deshacerBultoDescartado(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>{i.bultoAuto ? 'cambiar' : 'deshacer'}</button>
                          </span>
                        )}
                        {i.importeConIvaLeido != null && (
                          <span className="text-info">El importe leído ({pesos(Math.abs(numImp(i.importeConIvaLeido)))}) traía el IVA adentro: se toma el neto <b>{pesos(Math.abs(numImp(i.importe)))}</b>.</span>
                        )}
                        {numImp(i.envaseAplicado) > 1 && (
                          <span className="text-info">La factura trae unidades sueltas: {numImp(i.cantidad) * Math.round(numImp(i.envaseAplicado))} u. = <b>{cuantos(numImp(i.cantidad), 'caja')} de {Math.round(numImp(i.envaseAplicado))}</b> a {pesos(numImp(i.precio))} cada una.
                            <button onClick={() => deshacerEnvases(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                          </span>
                        )}
                        {numImp(i.paqueteAplicado) > 0 && (
                          <span className="text-info">Facturado por kilo: entran <b>{cuantos(numImp(i.cantidad), 'paquete')} de {Math.round(numImp(i.paqueteAplicado))} g</b> a {pesos(numImp(i.precio))} cada uno.
                            <button onClick={() => deshacerPaquetes(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                          </span>
                        )}
                        {(() => {
                          const c = sugerirConversion(i);
                          if (!c) return null;
                          return (
                            <span className="rounded-xl bg-info-suave px-2.5 py-1.5 text-info">
                              {c.tipo === 'kilo_a_paquete'
                                ? <>La factura cobra por kilo y el producto viene en paquetes de <b>{c.factor} g</b>: ¿son <b>{c.cantidadNueva} paquetes</b> a {pesos(c.precioNuevo)} cada uno?</>
                                : <>El producto es la caja de <b>{c.factor}</b> y vienen {numImp(i.cantidad)} u.: ¿son <b>{c.cantidadNueva} cajas</b> a {pesos(c.precioNuevo)}?</>}
                              <Boton
                                tamano="chico"
                                variante="secundario"
                                onClick={() => (c.tipo === 'kilo_a_paquete'
                                  ? pasarAPaquetes(idx, c.factor, c.cantidadNueva, c.precioNuevo)
                                  : armarEnvases(idx, c.factor))}
                                className="ml-2 align-middle"
                              >
                                {c.tipo === 'kilo_a_paquete' ? 'Pasar a paquetes' : 'Armar cajas'}
                              </Boton>
                              <span className="ml-1 text-info/80">(dejalo así si ya viene en la unidad de stock)</span>
                            </span>
                          );
                        })()}
                        {numImp(i.bultoAplicado) > 1 && (
                          <span className="text-info">Convertido a unidades (caja de {Math.round(numImp(i.bultoAplicado))}).
                            <button onClick={() => volverABulto(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                          </span>
                        )}
                        {medidaVariable(i) && (
                          <span className="rounded-xl bg-info-suave px-2.5 py-1.5 text-info">Se factura por peso: el importe ({pesos(Math.abs(numImp(i.importe)))}) a {pesos(numImp(i.precio))} el kilo da <b>{pesoDelImporte(i).toFixed(3).replace('.', ',')} kg</b>, pero entra como {cuantos(numImp(i.cantidad), 'unidad', 'unidades')}.
                            <Boton tamano="chico" variante="secundario" onClick={() => pasarAPeso(idx)} className="ml-2 align-middle">Pasar a kilos</Boton>
                            <span className="ml-1 text-info/80">(dejalo así solo si en stock va la horma entera)</span>
                          </span>
                        )}
                        {i.porPeso && numImp(i.cantidad) > 0 && !medidaVariable(i) && (
                          <span className="text-info">Por peso: {numImp(i.cantidad).toLocaleString('es-AR')} kg a {pesos(precioEfectivo(i))} el kilo{numImp(i.bonificacionPct) > 0 ? ` (lista ${pesos(numImp(i.precio))} − ${numImp(i.bonificacionPct)} %)` : ''}.
                            <button onClick={() => deshacerPeso(idx)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                          </span>
                        )}
                      </div>
                      )}
                    </div>
                  </div>
                  )}

                  {/* buscador para vincular el producto a este renglón */}
                  {!i._esDescuento && vinculaIdx === idx && (
                    <div className="relative mt-2 sm:ml-6">
                      <div className="flex gap-2">
                        <input
                          autoFocus value={vinculaBusca} onChange={(e) => setVinculaBusca(e.target.value)}
                          // la pistola escribe el código y da Enter: se vincula solo
                          onKeyDown={(e) => {
                            if (e.key !== 'Enter') return;
                            e.preventDefault();
                            if (esCodigoBarras(vinculaBusca)) vincularPorCodigo(idx, vinculaBusca);
                            else if (vinculaSug.length === 1) vincularProducto(idx, vinculaSug[0]);
                          }}
                          placeholder="Nombre, código de barras (pistola) o PLU…" aria-label="Buscar el producto por nombre, código de barras o PLU" className={unir(input, 'min-w-0 flex-1')}
                        />
                        <Boton variante="secundario" onClick={() => setCamaraPara({ idx, para: 'vincular' })}>Escanear</Boton>
                      </div>
                      {avisoCodigo && <p className="mt-1.5 text-xs text-tinta/70">{avisoCodigo}</p>}
                      {/* El vínculo puede estar mal y el producto correcto no existir todavía
                          (té Marolio vinculado al paté Marolio, 15/9/2026): el alta tiene que
                          estar acá también, no solo en los renglones sin vincular. */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-tinta/60">¿No está en el catálogo?</span>
                        <button onClick={() => abrirAlta(idx, i)} className={CHIP_ACCION}>Dar de alta un producto nuevo</button>
                        {i.sku && (
                          <button
                            onClick={() => { setFotoItems((xs) => xs.map((x, j) => j === idx ? alCambiarVinculo({ ...x, sku: '', nombre: null, variacionPct: null, sugerido: false, motivoIa: null, incluir: false, alicuotaCatalogo: null, costoCatalogo: null }) : x)); setVinculaIdx(null); }}
                            className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}
                          >
                            Quitar el vínculo
                          </button>
                        )}
                        <button onClick={() => setVinculaIdx(null)} className={unir(ENLACE, 'ml-auto text-tinta/70')}>cerrar</button>
                      </div>
                      {vinculaSug.length > 0 && (
                        <div className="absolute z-contenido mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white shadow-flotante">
                          {vinculaSug.map((p: any) => (
                            <button key={p.sku} onClick={() => vincularProducto(idx, p)} className="min-h-11 w-full border-b border-black/[0.06] px-3 py-2 text-left last:border-0 hover:bg-crema-claro focus-visible:bg-crema-claro focus-visible:outline-none">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm text-tinta min-w-0 break-words">{conCodigo(p.nombre, p)}{p.marca ? <span className="text-tinta/60"> · {p.marca}</span> : null}</span>
                                {p.precio != null && <span className="importe shrink-0 text-xs font-medium text-ok">{pesos(p.precio)}</span>}
                              </div>
                              <div className="text-xs text-tinta/60">{p.sku}{p.categoria ? ` · ${p.categoria}` : ''}</div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* alta ahí mismo: el producto no existe todavía en el catálogo */}
                  {altaIdx === idx && (
                    <div className="mt-2 space-y-2 rounded-xl border border-marca/30 bg-marca-suave p-3 sm:ml-6">
                      <p className="text-xs font-semibold text-tinta">Dar de alta este producto</p>
                      <p className="text-xs text-tinta/60 -mt-1">
                        Queda creado y vinculado a este renglón. El costo sale de la factura ({pesos(costoFinal(i))}) y se guarda contra este proveedor, así la próxima factura lo reconoce sola.
                      </p>
                      <input autoFocus value={altaForm.nombre} onChange={(e) => setAltaForm((x: any) => ({ ...x, nombre: e.target.value }))} placeholder="Nombre del producto" aria-label="Nombre del producto" className={CAMPO_BLANCO} />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input value={altaForm.rubro} onChange={(e) => setAltaForm((x: any) => ({ ...x, rubro: e.target.value }))} placeholder="Rubro" aria-label="Rubro" list="rubros-alta" className={CAMPO_BLANCO} />
                        <datalist id="rubros-alta">{categorias.map((c: any) => <option key={c.id} value={c.nombre} />)}</datalist>
                        <input value={altaForm.marca} onChange={(e) => setAltaForm((x: any) => ({ ...x, marca: e.target.value }))} placeholder="Marca" aria-label="Marca" className={CAMPO_BLANCO} />
                        <div className="flex gap-2">
                          <input value={altaForm.codigoBarras} onChange={(e) => setAltaForm((x: any) => ({ ...x, codigoBarras: e.target.value }))} placeholder="Código de barras" aria-label="Código de barras" className={unir(CAMPO_BLANCO, 'min-w-0 flex-1 font-mono')} />
                          <Boton variante="secundario" tamano="chico" onClick={() => setCamaraPara({ idx, para: 'alta' })}>Escanear</Boton>
                        </div>
                      </div>
                      {altaError && <p className="text-xs text-marca-hondo">{altaError}</p>}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <a href="/productos/nuevo" target="_blank" rel="noreferrer" className={unir(ENLACE, 'text-xs text-tinta/70')}>
                          Cargar la ficha completa (se abre aparte)
                        </a>
                        <span className="flex flex-wrap gap-2">
                          <Boton tamano="chico" variante="secundario" onClick={() => setAltaIdx(null)}>Cancelar</Boton>
                          <Boton
                            tamano="chico"
                            onClick={() => crearDesdeFactura(idx, i)}
                            disabled={creandoProd || !altaForm.nombre.trim()}
                          >
                            {creandoProd ? 'Creando…' : 'Crear y vincular'}
                          </Boton>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {foto.aMano && !fotoItems.length && (
                <p className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta/70">Todavía no hay renglones. Agregalos acá abajo, uno por cada renglón del papel.</p>
              )}
              <AgregarRenglon
                aMano={!!foto.aMano}
                onAgregar={(d, producto) => {
                  const r = agregarRenglones([d], 'persona');
                  // elegido en el formulario: entra vinculado, como si se lo hubiera buscado en el renglón
                  if (producto?.sku) {
                    vincularProducto(r.indices[0], producto);
                    // lo eligió la persona al escribir el renglón: no se le pregunta si es la misma marca
                    cambiarRenglon(r.indices[0], (x) => ({ ...x, elegidoAMano: producto.sku }));
                  }
                }}
              />
              {!esNotaCredito && <ResumenEntrada entran={resumenEntran} noEntran={resumenNoEntran} />}
              {fotoItems.some((i) => i.incluir && !i.sku) && (
                <p className="text-xs text-marca-hondo">Hay renglones tildados sin producto asignado: vinculalos o destildalos.</p>
              )}
              {fotoItems.some((i) => i.sugerido) && (
                <p className="text-xs text-atencion"><IconoInfo className="mr-1 inline size-4 align-[-3px]" />La IA sugirió {cuantos(fotoItems.filter((i) => i.sugerido).length, 'vínculo')}: confirmá “¿es este?” en los renglones amarillos para incluirlos.</p>
              )}
              <p className="text-xs text-tinta/60">Al confirmar, cada vínculo y su remarcación quedan guardados: la próxima compra de este proveedor los toma solos.</p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tinta">
                {/* Con datos fiscales el costo se reconcilia solo (prorrateo); el checkbox
                    "Sumar IVA" queda solo para remitos sin pie. */}
                {!hayDatosFiscales && foto.comprobante?.tipo === 'factura_a' && (
                  <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={sumarIva} onChange={(e) => setSumarIva(e.target.checked)} className="size-4 shrink-0 accent-marca" /> Sumar IVA al costo (precios netos)</label>
                )}
                {hayDatosFiscales && (
                  <label className="flex min-h-9 items-center gap-2" title="Percepciones de IVA e IIBB adentro del costo">
                    <input type="checkbox" checked={percepcionesAlCosto} onChange={(e) => setPercepcionesAlCosto(e.target.checked)} className="size-4 shrink-0 accent-marca" />
                    Percepciones al costo{percepciones > 0 ? ` (${pesos(percepciones)})` : ''}
                  </label>
                )}
                <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={pagada} onChange={(e) => { const si = e.target.checked; setPagada(si); if (si && !f.fechaPago) set('fechaPago', hoyBuenosAires()); }} className="size-4 shrink-0 accent-marca" /> Pagada (contado)</label>
                {/* FECHA Y FORMA DE PAGO (3/12/2026, Leandro: «así cuando pasa al otro módulo ya pasa
                    con la información completa»): llegan ya puestas al registrar el pago */}
                {foto.comprobante?.tipo?.startsWith('factura') && (<>
                  <label className="flex min-h-9 items-center gap-2">
                    {pagada ? 'Se pagó el' : 'Fecha de pago'}
                    <input type="date" aria-label="Fecha de pago" value={f.fechaPago ?? ''} max={pagada ? hoyBuenosAires() : undefined} onChange={(e) => set('fechaPago', e.target.value)} className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'w-40 text-left')} />
                  </label>
                  <label className="flex min-h-9 items-center gap-2">
                    Forma de pago
                    <select aria-label="Forma de pago" value={f.formaPago ?? ''} onChange={(e) => set('formaPago', e.target.value)} className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'w-40 text-left')}>
                      <option value="">Sin anotar</option>
                      {FORMAS_PAGO.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
                    </select>
                  </label>
                </>)}
                {!compraEventual && (
                  <label className="flex items-center gap-2" title="Se aplica a todos los renglones de la factura">% remarcación general <input type="number" value={f.margenPct ?? ''} onChange={(e) => aplicarRemarcacionGeneral(e.target.value)} placeholder="a todos" className={unir(CAMPO_FILA_BASE, CAMPO_FILA_COLOR, 'w-20')} /></label>
                )}
              </div>

              {/* YA REGISTRADA (20/11/2026): se corrige con esta carga en vez de registrarla dos veces */}
              {registrada && (
                <Aviso tono={registrada.corregible ? 'atencion' : 'error'} titulo={`Esta factura ya está registrada${registrada.cargadaPor ? ` (la cargó ${registrada.cargadaPor}` : ' ('}${registrada.creadoEn ? `${registrada.cargadaPor ? ', ' : ''}el ${new Date(registrada.creadoEn).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' })}` : ''})`}>
                  {soloLaFactura
                    ? <>No se carga dos veces. Si tiene un error, corregila desde Facturas de compra.</>
                    : registrada.corregible
                      ? <>Si encontraste un error, corregí acá lo que haga falta (cajas, unidades, precios, el producto) y tocá <b>Corregir la factura registrada</b>. Antes de aplicar te muestro qué cambia; el stock, el costo y el precio de venta se acomodan solos.</>
                      : <>{registrada.motivo}</>}
                </Aviso>
              )}

              {/* COMPRA EVENTUAL: solo con un proveedor que nunca tuvo una factura de las de siempre */}
              {primeraVezProveedor && foto.comprobante?.tipo?.startsWith('factura') && (
                <label className={unir('flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 text-sm', compraEventual ? 'border-marca/40 bg-marca/5' : 'border-black/10 bg-white')}>
                  <input type="checkbox" checked={compraEventual} onChange={(e) => setCompraEventual(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-marca" />
                  <span className="min-w-0">
                    <span className="block font-semibold text-tinta">Compra eventual</span>
                    <span className="block text-xs text-tinta/70">
                      Es la primera factura de este proveedor. Tildalo si es una compra de una sola vez (por ejemplo, se salió a buscar algo que faltaba y se pagó más caro):
                      la mercadería entra al stock y la factura se paga, pero <b>no cambia el costo ni el precio de venta</b> de los productos, y este proveedor no queda como el de ellos.
                    </span>
                  </span>
                </label>
              )}

              {revisionPendiente.length > 0 && (
                <div id="registro-antes-de-registrar" className="rounded-xl border border-atencion/30 bg-atencion-suave px-3 py-3 text-sm text-tinta">
                  <p className="font-semibold text-atencion">Antes de {registrada ? 'corregir' : 'registrar'}, mirá {revisionPendiente.length === 1 ? 'esto' : `estas ${revisionPendiente.length} cosas`}</p>
                  <ul className="mt-2 space-y-2">
                    {revisionPendiente.map((a) => (
                      <li key={a.texto} className="flex flex-wrap items-start gap-2">
                        <span className="min-w-0 flex-1">{a.texto}</span>
                        <button type="button" onClick={() => verRenglon(a.renglon - 1)} className={unir(ENLACE, 'text-xs text-tinta/70')}>ver el renglón</button>
                        <Boton variante="secundario" tamano="chico" onClick={() => confirmarRevision(a)}>Está bien</Boton>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-tinta/60">Si no está bien, corregilo en el renglón o pedíselo al chat. Mientras tanto no se puede {registrada ? 'corregir' : 'registrar'}.</p>
                </div>
              )}

              <div id="registro-cuenta">
                <CuentaDeLaFactura
                  cuenta={cuenta}
                  costosAMano={costosAMano.map(({ i, idx }) => ({ renglon: idx + 1, aMano: numImp(i.costoManual), segunFactura: costoSegunFactura(i, idx) }))}
                  aceptar={(motivo) => aceptarDiferencia('Vos', cuenta.diferencia, motivo)}
                  desaceptar={() => aceptarDiferencia('Vos', null, 'se volvió a pedir que cierre')}
                  pedirTexto={pedirTexto}
                />
              </div>

              {/* Reconciliación del costo vs la mercadería de la factura */}
              <div className="rounded-xl bg-crema-claro px-3 py-2.5 text-xs text-tinta/70">
                <p className="importe whitespace-normal">Costo a stock (renglones tildados): <b>{pesos(sumaCostos)}</b>{valorConIva != null && <> · Mercadería c/IVA: <b>{pesos(valorConIva)}</b></>}{totalDoc != null && <> · Total factura: <b>{pesos(totalDoc)}</b></>}</p>
                {/* De dónde sale el costo de cada renglón, escrito. Sin esto, la
                    única forma de saber si falta un impuesto es sacar la cuenta
                    a mano y desconfiar del sistema. */}
                {hayDatosFiscales && netoDoc != null && netoDoc > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                    <span className="importe rounded-full bg-white px-2.5 py-0.5 text-tinta/70">Neto <b className="text-tinta">{pesos(netoDoc)}</b></span>
                    {ivaDoc != null && <span className="importe rounded-full bg-white px-2.5 py-0.5 text-tinta/70">+ IVA <b className="text-tinta">{pesos(ivaDoc)}</b> ({(ivaDoc / netoDoc * 100).toFixed(2).replace('.', ',')}%)</span>}
                    {percIvaDoc > 0 && <span className={'importe rounded-full px-2.5 py-0.5 ' + (percepcionesAlCosto ? 'bg-white text-tinta/70' : 'bg-white/40 text-tinta/60 line-through')}>+ Percepción IVA <b>{pesos(percIvaDoc)}</b> ({(percIvaDoc / netoDoc * 100).toFixed(2).replace('.', ',')}%)</span>}
                    {percIibbDoc > 0 && <span className={'importe rounded-full px-2.5 py-0.5 ' + (percepcionesAlCosto ? 'bg-white text-tinta/70' : 'bg-white/40 text-tinta/60 line-through')}>+ Percepción IIBB <b>{pesos(percIibbDoc)}</b> ({(percIibbDoc / netoDoc * 100).toFixed(2).replace('.', ',')}%)</span>}
                    {impIntDoc > 0 && <span className="importe rounded-full bg-white px-2.5 py-0.5 text-tinta/70">+ Internos <b className="text-tinta">{pesos(impIntDoc)}</b></span>}
                    {descuentoGlobalDoc > 0 && <span className="importe rounded-full bg-white px-2.5 py-0.5 text-tinta/70">Descuento del pie <b className="text-tinta">{pesos(descuentoGlobalDoc)}</b></span>}
                    {totalDoc != null && <span className="importe rounded-full bg-tinta px-2.5 py-0.5 text-crema">= Total <b>{pesos(totalDoc)}</b></span>}
                  </div>
                )}
                {impIntDoc > 0 && (
                  <div id="registro-internos" className={'mt-1.5 rounded-xl px-2.5 py-2 ' + (internosResueltos ? 'bg-ok-suave text-ok' : 'border border-marca bg-marca-suave font-semibold text-marca-hondo')}>
                    <p>
                      {internosResueltos ? <IconoOk className="mr-1 inline size-4 align-[-3px]" /> : <IconoAtencion className="mr-1 inline size-4 align-[-3px]" />}
                      {textoInternos(internos, impIntDoc, pesos, (k) => renglonesInternos[k].idx + 1)}
                      {!internosResueltos && ' Hasta entonces no se puede registrar.'}
                    </p>
                    {(internos.estado === 'dudoso' || internos.estado === 'marcados') && (
                      <span className="mt-1.5 flex flex-wrap items-center gap-2">
                        {internos.estado === 'dudoso' && (
                          <Boton tamano="chico" variante="secundario" onClick={() => marcarInternos(candidatosInternos, true)}>
                            {candidatosInternos.length === 1 ? `Van al renglón ${candidatosInternos[0] + 1}` : `Van a esos ${candidatosInternos.length} renglones`}
                          </Boton>
                        )}
                        {internos.estado === 'marcados' && (
                          <button onClick={() => marcarInternos(fotoItems.map((_, j) => j).filter((j) => fotoItems[j]?.llevaInternos != null), null)} className={unir(ENLACE, 'text-tinta/70 hover:text-marca-hondo')}>Que lo decida la cuenta</button>
                        )}
                      </span>
                    )}
                  </div>
                )}
                {ivaFactura?.estado === 'cierra' && (
                  <p className="mt-1 text-ok">
                    <IconoOk className="mr-1 inline size-4 align-[-3px]" /><b>IVA verificado:</b> cada renglón con su alícuota suma {pesos(ivaFactura.ivaCalculado)}, igual al IVA del pie.
                    {percepcionesPct > 0 && <> Percepciones: +{(percepcionesPct * 100).toFixed(2).replace('.', ',')}% sobre el neto{internosDeIdx.size ? ' y los impuestos internos' : ''} de cada renglón.</>}
                    {' '}<span className="text-tinta/60">Pasá el mouse por el precio c/IVA de un renglón para ver su cuenta.</span>
                  </p>
                )}
                {ivaFactura?.estado === 'no_cierra' && (
                  <div id="registro-iva" className="mt-1.5 rounded-xl border border-marca bg-marca-suave px-2.5 py-2 text-marca-hondo">
                    <p className="font-semibold"><IconoAtencion className="mr-1 inline size-4 align-[-3px]" />El IVA no cierra: los renglones suman {pesos(ivaFactura.ivaCalculado)} de IVA y el pie dice {pesos(ivaFactura.ivaPie)}
                      {' '}({ivaFactura.diferencia < 0 ? 'sobran' : 'faltan'} {pesos(Math.abs(ivaFactura.diferencia))}). No se puede registrar hasta que cierre.</p>
                    <p className="mt-0.5">
                      {ivaFactura.diferencia < 0
                        ? 'Hay renglones cargados con más IVA del que tienen: suele ser un producto al 10,5% (legumbres, carnes, frutas, verduras, harinas) tomado como 21%.'
                        : 'Hay renglones cargados con menos IVA del que tienen, o el IVA del pie se leyó mal.'}
                      {' '}Corregí la alícuota en el renglón (el recuadro <b>IVA</b>) o el IVA del pie si se leyó mal.
                    </p>
                    {ivaFactura.sugerencias.map((sug, n) => {
                      const nombres = sug.indices.map((k) => renglonesIva[k]?.i).map((it: any) => it?.nombre ?? it?.descripcion ?? '—');
                      return (
                        <p key={n} className="mt-1.5 flex flex-wrap items-center gap-2 text-tinta">
                          <span>Cierra al centavo si <b>{nombres.join(' y ')}</b> {sug.indices.length > 1 ? 'van' : 'va'} al <b>{String(sug.alicuota).replace('.', ',')}%</b>.</span>
                          <Boton
                            tamano="chico"
                            variante="secundario"
                            onClick={() => elegirAlicuota(sug.indices.map((k) => renglonesIva[k].idx), sug.alicuota)}
                          >
                            Sí, aplicar {String(sug.alicuota).replace('.', ',')}%
                          </Boton>
                        </p>
                      );
                    })}
                  </div>
                )}
                {ivaFactura?.estado === 'falta_pie' && (
                  <p className="mt-1.5 rounded-xl border border-marca bg-marca-suave px-2.5 py-2 font-semibold text-marca-hondo">
                    <IconoAtencion className="mr-1 inline size-4 align-[-3px]" />{ivaFactura.motivo}: sin eso no hay contra qué verificar el IVA. Cargalo en el pie (arriba) para poder registrar.
                  </p>
                )}
                {ivaFactura?.estado === 'alicuota_invalida' && (
                  <p className="mt-1.5 rounded-xl border border-marca bg-marca-suave px-2.5 py-2 font-semibold text-marca-hondo">
                    <IconoAtencion className="mr-1 inline size-4 align-[-3px]" />La lectura trajo una alícuota que no existe en {ivaFactura.indices.length === 1 ? 'un renglón' : `${ivaFactura.indices.length} renglones`}
                    {' '}({ivaFactura.indices.map((k) => renglonesIva[k]?.i?.descripcion).join(', ')}). Elegí la correcta en el recuadro IVA del renglón.
                  </p>
                )}
                {!ivaFactura && hayDatosFiscales && sumaRenglones > 0 && (
                  <p className="mt-1 text-tinta/70">
                    Comprobante sin IVA discriminado: el precio ya lo trae adentro. Cada renglón leído <b>× {factorRecon.toFixed(4).replace('.', ',')}</b>
                    {percepcionesAlCosto && percepciones > 0 ? ` (incluye percepciones ${pesos(percepciones)})` : ''}.
                  </p>
                )}
                {/* una percepción cobrada sobre una base menor que el neto se aplica entera a
                    todos los renglones: el costo da más que la factura y se dice por qué (5/11/2026) */}
                {ivaConAlicuotas && cargaPerc.enteras.length > 0 && (
                  <p className="mt-1 rounded-xl bg-info-suave px-2.5 py-2 text-tinta">{textoPercepcionesEnteras(cargaPerc, pesos)}</p>
                )}
                {hayRegalos && !prorrateoAut && (
                  <div className="mt-1.5 rounded-xl bg-atencion-suave px-2.5 py-2 text-atencion">
                    <p><b>Esta factura trae mercadería regalada.</b> Por ahora el regalo solo abarata a su propio producto.
                    Para repartirlo entre <b>todo el grupo del mismo precio de lista</b> (el 10+1 baja el costo de todos los varietales),
                    lo autoriza el dueño con su PIN:</p>
                    <span className="mt-1.5 flex flex-wrap items-center gap-2">
                      <input
                        type="password" inputMode="numeric" value={pinProrrateo} placeholder="PIN del dueño"
                        aria-label="PIN del dueño"
                        onChange={(e) => setPinProrrateo(e.target.value)}
                        className={unir(CAMPO_FILA_BASE, 'w-36 border-black/15 bg-white text-left')}
                      />
                      <Boton
                        tamano="chico"
                        onClick={async () => {
                          // fetch directo: el helper post() cierra el modal al
                          // terminar, y esto ocurre A MITAD de la carga
                          setErrorProrrateo('');
                          try {
                            const res = await fetch('/api/compras', {
                              method: 'POST', headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ accion: 'autorizarProrrateo', pin: pinProrrateo }),
                            });
                            const r = await res.json();
                            if (res.ok && r?.ok) { setProrrateoAut({ nombre: r.nombre }); setPinProrrateo(''); }
                            else setErrorProrrateo(r?.message ?? 'PIN incorrecto');
                          } catch { setErrorProrrateo('No se pudo verificar el PIN'); }
                        }}
                        disabled={!pinProrrateo.trim()}
                      >
                        Autorizar prorrateo
                      </Boton>
                      {errorProrrateo && <span className="text-xs font-medium text-marca-hondo">{errorProrrateo}</span>}
                    </span>
                  </div>
                )}
                {hayRegalos && prorrateoAut && (
                  <p className="mt-1.5 rounded-xl bg-ok-suave px-2.5 py-2 text-ok">
                    Prorrateo autorizado por <b>{prorrateoAut.nombre}</b>: el regalo se reparte entre todo el grupo del mismo precio.
                    <button onClick={() => setProrrateoAut(null)} className={unir(ENLACE, 'ml-2 text-tinta/70 hover:text-marca-hondo')}>deshacer</button>
                  </p>
                )}
                {skusFusionados.length > 0 && (
                  <div className="mt-1.5 rounded-xl bg-ok-suave px-2.5 py-2 text-ok">
                    <p><b>{cuantos(skusFusionados.length, 'producto')}</b> con mercadería sin cargo o repetidos. {prorrateoAut ? 'El regalo se reparte entre todo el grupo del mismo precio:' : 'El regalo abarata solo a su propio producto (sin autorización de prorrateo):'}</p>
                    {skusFusionados.map((i) => (
                      <p key={i.sku} className="mt-0.5">
                        · {i.nombre ?? i.descripcion}:{' '}
                        {i._gratis > 0
                          ? <><b>{i.cantidad - i._gratis}</b> pagadas + <b>{i._gratis}</b> sin cargo = <b>{i.cantidad}</b> a <b>{pesos(i.costoUnitario)}</b> c/u</>
                          : <><b>{i.cantidad}</b> en total a <b>{pesos(i.costoUnitario)}</b> c/u</>}
                        <span className="text-ok/80"> ({i._renglones} renglones)</span>
                      </p>
                    ))}
                  </div>
                )}
                {sinAtribuir.length > 0 && (
                  <p className="mt-1.5 rounded-xl bg-marca-suave px-2.5 py-2 font-medium text-marca-hondo">
                    <IconoAtencion className="mr-1 inline size-4 align-[-3px]" />Hay <b>{cuantos(sinAtribuir.length, 'rebaja')}</b> por <b>{pesos(sinAtribuir.reduce((a, x) => a + x.importe, 0))}</b> que no se pudo saber
                    a qué renglón corresponden: por ahora bajan el costo de todos los renglones, en proporción. Si no tienen que bajar
                    ningún costo, tocá «No aplicar» en cada una y la mercadería queda a precio de lista.
                  </p>
                )}
                {descuentosDesmedidos > 0 && (
                  <p className="mt-1.5 rounded-xl bg-marca-suave px-2.5 py-2 font-medium text-marca-hondo">
                    <IconoAtencion className="mr-1 inline size-4 align-[-3px]" /><b>{descuentosDesmedidos}</b> renglón/es tienen un descuento más grande que el renglón mismo, así que no se aplicó.
                    Suele pasar cuando la rebaja cubre varios renglones o toda la factura y no uno solo. Revisá a qué corresponde antes de registrar:
                    si se aplicara entero a un renglón, ese producto entraría con el costo por el piso.
                  </p>
                )}
                {bultosSinResolver > 0 && (
                  <p className="mt-1.5 rounded-xl bg-info-suave px-2.5 py-2 text-info">
                    {/* No afirma que "queda mal": dejar la cantidad del papel es lo correcto
                        cuando ya viene en unidades (6/10/2026). */}
                    {bultosSinResolver === 1 ? <><b>1</b> renglón trae</> : <><b>{bultosSinResolver}</b> renglones traen</>} cuántas unidades tiene la caja ({presentacionesSinResolver.map((n) => `×${n}`).join(', ')})
                    y falta elegir si la cantidad del papel son cajas o unidades. En cada uno tocá «Ya vienen en unidades», «Multiplicar» o «Dejar en cajas».
                    Si registrás así, entran con la cantidad y el precio del papel.
                  </p>
                )}
                {columnaSospechosa && (
                  <p className="mt-1.5 rounded-xl bg-atencion-suave px-2.5 py-2 text-atencion">
                    <IconoAtencion className="mr-1 inline size-4 align-[-3px]" />Los renglones leídos suman <b>{pesos(sumaRenglones)}</b> y el pie espera <b>{pesos(netoEsperado ?? 0)}</b>
                    {descuentoGlobalDoc > 0 ? ` (neto ${pesos(netoDoc ?? 0)} + descuento del pie ${pesos(descuentoGlobalDoc)})` : ''}
                    {' '}({desvioRenglones! > 0 ? '+' : ''}{(desvioRenglones! * 100).toFixed(1).replace('.', ',')}%).
                    Si tendrían que coincidir, la IA leyó la columna equivocada (la de con IVA, o el total del renglón en vez del precio unitario).
                    Corregilo antes de registrar: el costo de todos los renglones sale de esa proporción.
                  </p>
                )}
                {!hayDatosFiscales && (
                  <p className="mt-1 text-tinta/60">Sin datos fiscales para verificar el costo: se toma el precio leído {sumarIva ? '+ IVA' : 'tal cual'}.</p>
                )}
              </div>

              {/* una nota de crédito: qué factura libera para pagar (4/11/2026) */}
              {esNotaCredito && (
                <p className="break-words text-sm font-medium text-tinta">
                  Es una nota de crédito: no mueve stock.{' '}
                  {foto.ncPara
                    ? <>Libera para pagar la factura <b>{foto.ncPara.numero}</b> ({pesos(foto.ncPara.monto)}), que la esperaba{foto.ncPara.motivo ? ` · ${foto.ncPara.motivo}` : ''}.</>
                    : <>Este proveedor no tiene ninguna factura esperando nota de crédito.</>}
                </p>
              )}

              {/* lo que la factura le informó a ARCA, leído del QR (3/11/2026) */}
              {foto.qrArca ? (
                <p className={`break-words text-xs ${foto.qrArca.totalCoincide ? 'text-tinta/70' : 'font-medium text-atencion'}`}>
                  QR de ARCA: {foto.qrArca.tipo ?? 'comprobante'} {foto.qrArca.numero} · CUIT {foto.qrArca.cuit} · total {pesos(foto.qrArca.total)}
                  {foto.qrArca.totalCoincide ? ' · el total coincide' : ' · el total leído era otro: revisá el pie'}
                  {foto.qrArca.correcciones?.length ? ` · se corrigió: ${foto.qrArca.correcciones.join(', ')}` : ''}
                  {foto.reglasAplicadas ? ` · se leyó con ${foto.reglasAplicadas === 1 ? 'la regla' : `las ${foto.reglasAplicadas} reglas`} del proveedor` : ''}
                </p>
              ) : foto.comprobante?.tipo?.startsWith('factura') && !foto.aMano ? (
                <p className="text-xs text-tinta/60">No se pudo leer el QR de ARCA: el CUIT, el número y el total salen solo de la foto.</p>
              ) : null}

              {/* 17/11/2026: lo agregado a mano se muestra pero no cambia la carga; se usa si la persona lo pide */}
              {foto.notasManuscritas && <p className="break-words text-xs italic text-tinta/60">Anotado a mano en el papel (no cambia la carga; si hay que tomarlo, decíselo a la IA): {foto.notasManuscritas}</p>}

              {/* ES LA FACTURA DE UN REMITO QUE YA ENTRÓ (10/11/2026): solo la factura, conciliada */}
              {remitoAplicado && (
                <Aviso tono="info">
                  <p className="font-semibold">Esta factura es la del remito {remitoAplicado.remito.numero || 's/n'} del {fecha(remitoAplicado.remito.fecha)}: la mercadería ya entró con ese remito.</p>
                  <p className="mt-1">
                    {remitoAplicado.coinciden} de {remitoAplicado.enRemito} productos coinciden{remitoAplicado.mismasCantidades ? ', con las mismas cantidades' : ', con alguna cantidad distinta'}. Se carga solo la factura (no suma stock otra vez) y queda conciliada con el remito; las diferencias quedan anotadas para el reclamo.
                  </p>
                  {remitoAplicado.soloFactura.length > 0 && <p className="mt-1">En la factura y no en el remito: {itemsCalc.filter((i: any) => remitoAplicado.soloFactura.includes(i.sku)).map((i: any) => i.nombre ?? i.descripcion).join(', ')}. Si entraron, sumalos con Recepción.</p>}
                  {remitoAplicado.soloRemito.length > 0 && <p className="mt-1">En el remito y no en la factura: {remitoAplicado.soloRemito.join(', ')}.</p>}
                  <button type="button" onClick={() => setRemitoNoEs(remitoAplicado.remito.id)} className="mt-2 text-xs font-semibold underline underline-offset-2">No es ese remito: cargar la mercadería con esta factura</button>
                </Aviso>
              )}
              {/* la mercadería ya sumó con un remito viejo → solo la factura */}
              {foto.comprobante?.tipo?.startsWith('factura') && !remitoAplicado && remitosEsperando.remitos.length > 0 && (
                <label className="flex min-h-9 items-start gap-2 text-xs text-tinta">
                  <input type="checkbox" checked={soloFactura} onChange={(e) => setSoloFactura(e.target.checked)} className="mt-px size-4 shrink-0 accent-marca" />
                  Esta mercadería ya sumó al stock con un remito anterior: cargar sólo la factura. No la uses por lo que está en prebodega (recibido con foto, escaneando o a mano), porque eso todavía no sumó.
                </label>
              )}

              {aviso && <Aviso tono="error">{aviso}</Aviso>}
              </div>
            </div>
          )}
        </>)}

        {t === 'proveedor' && (<>
          {/* lo que le falta para poder comprarle (regla de la base: proveedor_faltantes, 1/10/2026) */}
          {modal.prov?.faltan?.length > 0 && (
            <p className="rounded-xl border border-marca/20 bg-marca-suave px-3 py-2 text-sm text-marca-hondo">Para poder comprarle falta: {modal.prov.faltan.join(', ')}.</p>
          )}
          <input value={f.razon_social ?? f.razonSocial ?? ''} onChange={(e) => set('razonSocial', e.target.value)} placeholder="Razón social" aria-label="Razón social" className={input} />
          <div className="grid gap-3 sm:grid-cols-2">
            <input value={f.cuit ?? ''} onChange={(e) => set('cuit', e.target.value)} placeholder="CUIT (11 números)" aria-label="CUIT" className={input} />
            <input value={f.condicion_pago ?? f.condicionPago ?? ''} onChange={(e) => set('condicionPago', e.target.value)} placeholder="Condición (30 días…)" aria-label="Condición de pago" className={input} />
            <input value={f.telefono ?? ''} onChange={(e) => set('telefono', e.target.value)} placeholder="Teléfono / WhatsApp" aria-label="Teléfono / WhatsApp" className={input} />
            <input value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} placeholder="Email" aria-label="Email" className={input} />
            <input type="number" value={f.lead_time_dias ?? f.leadTimeDias ?? ''} onChange={(e) => set('leadTimeDias', e.target.value)} placeholder="Días de entrega" aria-label="Días de entrega" className={input} />
            <label className="flex min-h-11 items-center gap-2 text-sm text-tinta/70">
              <input type="checkbox" className="size-5 shrink-0 accent-marca" checked={!!(f.leadTimeConfirmado ?? f.lead_time_confirmado)} onChange={(e) => set('leadTimeConfirmado', e.target.checked)} />
              Plazo confirmado con el proveedor
            </label>
          </div>
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'factura' && (<>
          <select aria-label="Proveedor" className={input} value={f.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value)}>
            <option value="">Proveedor…</option>{proveedores.map((p: any) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input value={f.numero ?? ''} onChange={(e) => set('numero', e.target.value)} placeholder="N° de factura" aria-label="N° de factura" className={input} />
            <input type="number" value={f.monto ?? ''} onChange={(e) => set('monto', e.target.value)} placeholder="Monto $" aria-label="Monto" className={input} />
          </div>
          <VencimientoPlazo valor={f.vencimiento ?? ''} onCambiar={(v) => set('vencimiento', v)} />
          {/* cuándo y cómo se paga (3/12/2026): llegan ya puestos a la orden de pago y al pago */}
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Fecha de pago</span><input type="date" value={f.fechaPago ?? ''} onChange={(e) => set('fechaPago', e.target.value)} className={input} /></label>
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Forma de pago</span>
              <select value={f.formaPago ?? ''} onChange={(e) => set('formaPago', e.target.value)} className={input}>
                <option value="">Sin anotar</option>
                {FORMAS_PAGO.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
              </select>
            </label>
          </div>
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}

        {t === 'pagar' && (<>
          <p className="text-xs text-tinta/60">Elegí las facturas. La OP queda <b>pendiente de aprobación del dueño</b> antes de pagarse.</p>
          {modal.prov.facturas.map((fa: any) => (
            <label key={fa.id} className="flex min-h-11 items-center gap-3 border-b border-black/[0.06] py-1.5 text-sm text-tinta">
              <input type="checkbox" checked={facturasSel.includes(fa.id)} disabled={!!fa.esperaNc} onChange={(e) => setFacturasSel((s) => e.target.checked ? [...s, fa.id] : s.filter((x) => x !== fa.id))} className="size-5 shrink-0 accent-marca" />
              <span className="min-w-0 flex-1 break-words">
                Factura {fa.numero} {fa.vencimiento ? `· vence ${fecha(fa.vencimiento)}` : ''}
                {pagoAnotado({ estado: fa.estado, fecha_pago: fa.fechaPago, forma_pago: fa.formaPago }) && <span className="block text-xs text-tinta/60">{pagoAnotado({ estado: fa.estado, fecha_pago: fa.fechaPago, forma_pago: fa.formaPago })}</span>}
                {fa.esperaNc && <span className="block text-xs text-atencion">Espera la nota de crédito: no se paga hasta cargarla. {fa.esperaNcMotivo ?? ''}</span>}
              </span>
              <span className="importe shrink-0 font-medium">{pesos(fa.monto ?? 0)}</span>
            </label>
          ))}
          <div className="grid grid-cols-2 items-end gap-3">
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Forma de pago</span>
              <select className={input} value={f.medioPago ?? pagoSugerido.forma ?? 'transferencia'} onChange={(e) => set('medioPago', e.target.value)}>
                {FORMAS_PAGO.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
              </select>
            </label>
            <label className="min-w-0"><span className={ROTULO_CAMPO}>Pago programado</span><input type="date" value={f.fechaProgramada ?? pagoSugerido.fecha ?? ''} onChange={(e) => set('fechaProgramada', e.target.value)} className={input} /></label>
          </div>
          <input value={f.observaciones ?? ''} onChange={(e) => set('observaciones', e.target.value)} placeholder="Observaciones (opcional)" aria-label="Observaciones" className={input} />
          {facturasSel.length > 0 && <p className="importe text-right text-sm font-semibold text-tinta">Total OP: {pesos(modal.prov.facturas.filter((x: any) => facturasSel.includes(x.id)).reduce((s: number, x: any) => s + Number(x.monto), 0))}</p>}
          {aviso && <Aviso tono="error">{aviso}</Aviso>}
        </>)}
      </div>
      {dialogo}
      {camaraPasar && <CamaraCodigo onCerrar={() => setCamaraPasar(false)} onCodigo={(c) => { setCamaraPasar(false); pasarCodigo(c); }} />}
      {camaraPara && (
        <CamaraCodigo
          onCerrar={() => setCamaraPara(null)}
          onCodigo={(c) => {
            const { idx, para } = camaraPara;
            setCamaraPara(null);
            if (para === 'alta') setAltaForm((x: any) => ({ ...x, codigoBarras: c }));
            else vincularPorCodigo(idx, c);
          }}
        />
      )}
    </Ventana>
  );
}

// Detalle de una factura de proveedor ya registrada: desglose fiscal + renglones.
// Detalle de una orden de compra: qué se pidió, qué llegó y con qué papeles.
// La factura se abre desde acá — que es donde uno tiene la duda — en lugar de
// mandar a nadie a buscarla a otra pantalla.
function OrdenDetalle({ id, numero, cerrar, verFactura }: { id: string; numero: number; cerrar: () => void; verFactura: (facturaId: string) => void }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  // CORREGIR INGRESO (7/10/2026, OC #58: el Merlot entró como 2 cajas a
  // $114.000 en vez de 12 botellas a $19.000). Cantidad y costo por renglón,
  // con motivo; la base ajusta stock, costo, precio y deja el registro.
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [cambios, setCambios] = useState<Record<string, { cantidad: string; costo: string }>>({});
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [msgCorr, setMsgCorr] = useState('');
  const cargar = useCallback(() => {
    fetch(`/api/compras?recurso=orden&id=${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setD)
      .catch(() => setErr('No se pudo cargar el detalle de la compra'));
  }, [id]);
  useEffect(() => { cargar(); }, [cargar]);

  const corregible = !!d && ['recibida', 'recibida_parcial'].includes(String(d.estado));
  const empezarCorreccion = () => {
    const ini: Record<string, { cantidad: string; costo: string }> = {};
    for (const it of d?.items ?? []) ini[it.producto_id] = { cantidad: String(Number(it.cantidad_recibida ?? 0)), costo: String(Number(it.costo_unitario ?? 0)) };
    setCambios(ini); setMotivo(''); setMsgCorr(''); setCorrigiendo(true);
  };
  const renglonesCambiados = (d?.items ?? []).filter((it: any) => {
    const c = cambios[it.producto_id];
    return c && (Number(c.cantidad) !== Number(it.cantidad_recibida ?? 0) || Number(c.costo) !== Number(it.costo_unitario ?? 0));
  });
  const totalNuevo = (d?.items ?? []).reduce((s: number, it: any) => {
    const c = cambios[it.producto_id];
    const cant = c ? Number(c.cantidad) : Number(it.cantidad_recibida ?? 0);
    const costo = c ? Number(c.costo) : Number(it.costo_unitario ?? 0);
    return s + (Number.isFinite(cant) ? cant : 0) * (Number.isFinite(costo) ? costo : 0);
  }, 0);
  const cambiaTotal = corrigiendo && Math.abs(totalNuevo - Number(d?.total ?? 0)) >= 1;
  const conFactura = (d?.facturas ?? []).some((f: any) => f.estado !== 'anulada');
  const guardarCorreccion = async () => {
    setGuardando(true); setMsgCorr('');
    try {
      const r = await fetch('/api/compras', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'corregirIngreso', id, motivo, renglones: renglonesCambiados.map((it: any) => ({ productoId: it.producto_id, cantidad: Number(cambios[it.producto_id].cantidad), costo: Number(cambios[it.producto_id].costo) })) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsgCorr(String(j?.message ?? 'No se pudo guardar la corrección')); return; }
      setCorrigiendo(false); cargar();
    } finally { setGuardando(false); }
  };
  // ¿el costo de un renglón es N veces el de otro de la misma compra? → caja contada como unidad
  const sugerenciaCaja = (it: any) => {
    const c = cambios[it.producto_id]; if (!c) return null;
    const costo = Number(c.costo), cant = Number(c.cantidad);
    if (!(costo > 0 && cant > 0)) return null;
    for (const otro of d?.items ?? []) {
      if (otro.producto_id === it.producto_id) continue;
      const ref = Number(cambios[otro.producto_id]?.costo ?? otro.costo_unitario ?? 0);
      if (!(ref > 0)) continue;
      const n = Math.round(costo / ref);
      if (n >= 2 && n <= 48 && Math.abs(costo / ref - n) < 0.02) return { n, cantidad: cant * n, costo: Math.round((costo / n) * 100) / 100 };
    }
    return null;
  };

  const ESTADO_FACT: Record<string, string> = { pendiente: 'pendiente de pago', pagada: 'pagada', en_pago: 'en pago', anulada: 'anulada' };

  return (
    <Ventana
      abierto
      onCerrar={cerrar}
      titulo={<>OC #{numero}{d?.proveedor?.razon_social ? ` · ${d.proveedor.razon_social}` : ''}</>}
      pie={<>
        {/* El papel con folio que se le manda al proveedor: SIN precios, solo los
            productos (Jackie, 25/11/2026: «cuando hace una orden de compra tiene que
            salir sin los precios para el proveedor»). Es la misma nota que sale sola
            por WhatsApp. La orden con precios queda para la casa: respalda el reclamo
            si lo que llega no coincide. */}
        <a
          href={`/api/documento?tipo=nota&id=${id}`}
          target="_blank"
          rel="noreferrer"
          className={clasesBoton({ variante: 'secundario' })}
        >
          PDF para el proveedor (sin precios)
        </a>
        <a
          href={`/api/documento?tipo=oc&id=${id}`}
          target="_blank"
          rel="noreferrer"
          className={clasesBoton({ variante: 'fantasma' })}
        >
          Con precios (interno)
        </a>
        {corregible && !corrigiendo && <Boton variante="secundario" onClick={empezarCorreccion}>Corregir ingreso</Boton>}
        {corrigiendo && <Boton variante="secundario" onClick={() => setCorrigiendo(false)} disabled={guardando}>Cancelar corrección</Boton>}
        {corrigiendo && (
          <Boton onClick={guardarCorreccion} cargando={guardando} disabled={guardando || !motivo.trim() || renglonesCambiados.length === 0 || (cambiaTotal && conFactura)}>
            Guardar corrección
          </Boton>
        )}
        {!corrigiendo && <Boton variante="secundario" onClick={cerrar}>Cerrar</Boton>}
      </>}
    >
      {!d && !err && <Cargando />}
      {err && <Aviso tono="error">{err}</Aviso>}
      {d && (
        <div className="space-y-4">
          <div className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta/80">
            <p className="text-xs text-tinta/70">
              {d.sucursal?.nombre} · {fecha(d.creado_en)}
              {d.creador?.nombre ? ` · cargó ${d.creador.nombre}` : ''}
              {d.condicion_pago ? ` · ${d.condicion_pago}` : ''}
              {d.origen === 'directa' ? ' · entrada directa (sin OC previa)' : ''}
            </p>
            <TextoClaro texto={d.observaciones} className="mt-0.5 text-xs text-tinta/60" />
          </div>

          {/* Los productos de la orden, como Placa roja (el paquete gráfico de
              pedidos y listas de precios). Pedido de Leandro (2/10/2026):
              "siempre que se detallen productos vamos a usar el paquete gráfico
              de pedidos". Lo pedido va en el círculo; lo que falta recibir, en
              rojo (antes era el número de "Recibido" en rojo: misma regla).
              Ya no tiene alto máximo propio: con una lista larga se desplaza la
              ventana entera, no una caja adentro de otra. */}
          <PlacaRoja
            titulo="ORDEN DE COMPRA"
            sub={<>OC #{numero}{d.proveedor?.razon_social ? ` · ${d.proveedor.razon_social}` : ''}</>}
            renglones={(d.items ?? []).map((it: any, i: number) => {
              const pedida = Number(it.cantidad ?? 0);
              const recibida = Number(it.cantidad_recibida ?? 0);
              const costo = Number(it.costo_unitario ?? 0);
              const faltan = pedida - recibida;
              return {
                clave: String(i),
                cantidad: pedida,
                nombre: it.producto?.nombre ?? '—',
                detalle: [it.producto?.sku, `${cifra(pedida, 2)} × ${pesos(costo)}`, `recibido ${cifra(recibida, 2)} de ${cifra(pedida, 2)}`].filter(Boolean).join(' · '),
                destacado: recibida < pedida ? `Falta${faltan === 1 ? '' : 'n'} ${cifra(faltan, 2)} por recibir` : undefined,
                importe: pesos(pedida * costo),
              };
            })}
            total={{ etiqueta: 'TOTAL', valor: pesos(d.total ?? 0) }}
          />

          {corrigiendo && (
            <div className="space-y-3 rounded-xl border border-marca/30 bg-white p-3">
              <p className="text-sm font-semibold text-tinta">Corregir lo que entró</p>
              <p className="text-xs text-tinta/70">Cambiá lo que llegó de verdad y a qué costo por unidad. El stock se ajusta por la diferencia; si este ingreso era el último costo del producto, también se corrigen el costo y el precio de venta. La factura no se toca.</p>
              {(d.items ?? []).map((it: any) => {
                const c = cambios[it.producto_id] ?? { cantidad: '', costo: '' };
                const antesCant = Number(it.cantidad_recibida ?? 0), antesCosto = Number(it.costo_unitario ?? 0);
                const dif = Number(c.cantidad) - antesCant;
                const sug = sugerenciaCaja(it);
                const poner = (campo: 'cantidad' | 'costo', v: string) => setCambios((x) => ({ ...x, [it.producto_id]: { ...c, [campo]: v } }));
                return (
                  <div key={it.producto_id} className="rounded-xl bg-crema-claro p-2.5">
                    <p className="break-words text-sm font-medium text-tinta">{it.producto?.nombre ?? '—'}</p>
                    <p className="text-xs text-tinta/60">entró {cifra(antesCant, 2)} × {pesos(antesCosto)} = {pesos(antesCant * antesCosto)}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="block"><span className={ROTULO_CAMPO}>Llegaron</span>
                        <input inputMode="decimal" value={c.cantidad} onChange={(e) => poner('cantidad', e.target.value)} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} />
                      </label>
                      <label className="block"><span className={ROTULO_CAMPO}>Costo por unidad $</span>
                        <input inputMode="decimal" value={c.costo} onChange={(e) => poner('costo', e.target.value)} className={unir(CAMPO_FILA, CAMPO_FILA_COLOR)} />
                      </label>
                    </div>
                    {Number.isFinite(dif) && dif !== 0 && (
                      <p className="mt-1.5 text-xs text-tinta/70">Stock {dif > 0 ? '+' : ''}{cifra(dif, 2)} · ahora {cifra(Number(c.cantidad), 2)} × {pesos(Number(c.costo))} = {pesos(Number(c.cantidad) * Number(c.costo))}</p>
                    )}
                    {sug && (
                      <p className="mt-1.5 rounded-xl bg-info-suave px-2.5 py-1.5 text-xs text-info">
                        ¿Eran cajas de {sug.n}? → {cifra(sug.cantidad, 2)} unidades a {pesos(sug.costo)} (mismo subtotal).
                        <Boton tamano="chico" variante="secundario" className="ml-2 align-middle" onClick={() => setCambios((x) => ({ ...x, [it.producto_id]: { cantidad: String(sug.cantidad), costo: String(sug.costo) } }))}>Pasar a {cifra(sug.cantidad, 2)} unidades</Boton>
                      </p>
                    )}
                  </div>
                );
              })}
              <label className="block"><span className={ROTULO_CAMPO}>Motivo (obligatorio)</span>
                <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Ej.: eran 2 cajas de 6, se cargó la caja como botella" className={CAMPO_BLANCO} />
              </label>
              <p className="text-xs text-tinta/70">Total de la orden: {pesos(Number(d.total ?? 0))}{cambiaTotal ? ` → ${pesos(totalNuevo)}` : ' (no cambia)'}</p>
              {cambiaTotal && conFactura && <Aviso tono="error">El total cambia y esta compra ya tiene factura cargada: corregí primero la factura (Facturas de compra → Pedir cambio).</Aviso>}
              {msgCorr && <Aviso tono="error">{msgCorr}</Aviso>}
            </div>
          )}

          {d.correcciones?.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">Correcciones del ingreso</p>
              <div className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.06]">
                {d.correcciones.map((c: any, i: number) => (
                  <div key={i} className="px-3 py-2 text-sm text-tinta/80">
                    <p className="text-xs text-tinta/60">{c.por ? `Corrigió ${c.por}` : 'Corregido'} · {fecha(c.en)}{c.motivo ? ` · “${c.motivo}”` : ''}</p>
                    {(c.despues ?? []).map((r: any, j: number) => {
                      const a = (c.antes ?? []).find((x: any) => x.producto_id === r.producto_id) ?? {};
                      const nombre = (d.items ?? []).find((x: any) => x.producto_id === r.producto_id)?.producto?.nombre ?? 'Producto';
                      return <p key={j} className="break-words text-xs">{nombre}: {cifra(Number(a.cantidad ?? 0), 2)} × {pesos(Number(a.costo ?? 0))} → {cifra(Number(r.cantidad), 2)} × {pesos(Number(r.costo))}{Number(r.stock) ? ` · stock ${Number(r.stock) > 0 ? '+' : ''}${cifra(Number(r.stock), 2)}` : ''}</p>;
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* FACTURAS de esta compra: el motivo por el que esto es clickeable */}
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">Facturas de esta compra</p>
            {d.facturas?.length > 0 ? (
              <div className="divide-y divide-black/[0.06] overflow-hidden rounded-xl border border-black/[0.06]">
                {d.facturas.map((f: any) => (
                  <button
                    key={f.id}
                    onClick={() => verFactura(f.id)}
                    className={unir('flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-crema-claro', FOCO_ADENTRO)}
                  >
                    <span className="min-w-0">
                      <span className="block min-w-0 break-words text-sm text-tinta">
                        {f.letra ? `${String(f.tipo ?? 'factura').replace('_', ' ')} ${f.letra}` : 'Factura'} {f.numero}
                        {f.tieneComprobante && <Etiqueta className="ml-2 align-middle">con comprobante</Etiqueta>}
                      </span>
                      <span className="text-xs text-tinta/60">
                        {f.fecha_emision ? fecha(f.fecha_emision) : fecha(f.creado_en)} · {ESTADO_FACT[f.estado] ?? f.estado}
                        {f.cargador?.nombre ? ` · cargó ${f.cargador.nombre}` : ''}
                      </span>
                    </span>
                    <span className="importe shrink-0 text-sm font-medium text-tinta">{pesos(f.monto ?? 0)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-tinta/60">Todavía no hay factura cargada para esta compra.</p>
            )}
          </div>

          {d.remitos?.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">Remitos</p>
              <div className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.06]">
                {d.remitos.map((r: any) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2 text-sm text-tinta/80">
                    <span className="min-w-0 break-words">
                      {r.numero || 'sin número'} <span className="text-xs text-tinta/60">· {fecha(r.creado_en)} · {String(r.estado ?? '').replace(/_/g, ' ')}</span>
                    </span>
                    <a href={`/api/documento?tipo=remito&id=${r.id}`} target="_blank" rel="noreferrer" className={unir('shrink-0 rounded-sm text-xs font-medium text-marca-hondo underline', FOCO)}>acta de recepción</a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Ventana>
  );
}

function FacturaDetalle({ id, cerrar, volviendo }: { id: string; cerrar: () => void; volviendo?: boolean }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`/api/compras?recurso=factura&id=${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setD)
      .catch(() => setErr('No se pudo cargar el detalle de la factura'));
  }, [id]);
  const ESTADO: Record<string, string> = { pendiente: 'Pendiente de pago', pagada: 'Pagada', en_pago: 'En pago' };
  return (
    <Ventana
      abierto
      onCerrar={cerrar}
      titulo={<>Factura {d?.numero ?? ''}</>}
      pie={<Boton variante="secundario" onClick={cerrar}>{volviendo ? 'Volver a la compra' : 'Cerrar'}</Boton>}
    >
      {!d && !err && <Cargando />}
      {err && <Aviso tono="error">{err}</Aviso>}
      {d && (
        <div className="space-y-4">
          <div className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta/80">
            <p className="break-words"><b>{d.proveedor?.razon_social}</b>{d.proveedor?.cuit ? ` · CUIT ${d.proveedor.cuit}` : ''}</p>
            <p className="text-xs text-tinta/70">{fecha(d.creado_en)} · {ESTADO[d.estado] ?? d.estado}{d.vencimiento ? ` · vence ${fecha(d.vencimiento)}` : ''}</p>
            {pagoAnotado(d) && <p className="text-xs text-tinta/70">{pagoAnotado(d)}</p>}
          </div>
          {/* Los renglones de la factura, como Placa roja (pedido de Leandro,
              2/10/2026: todo detalle de productos con el paquete gráfico de
              pedidos). El total va en la píldora y el desglose fiscal (neto,
              IVA, percepciones) en el recuadro de abajo. El costo de cada
              renglón es el costo del producto en el sistema, no el renglón
              facturado: por eso va en gris y no se multiplica como subtotal
              (no sumaría el neto de la factura y confundiría). */}
          <PlacaRoja
            titulo={d.tipo === 'nota_credito' ? 'NOTA DE CRÉDITO' : d.tipo === 'nota_debito' ? 'NOTA DE DÉBITO' : 'FACTURA'}
            sub={[[d.letra, d.numero].filter(Boolean).join(' '), d.proveedor?.razon_social].filter(Boolean).join(' · ') || undefined}
            renglones={(d.items ?? []).map((it: any, i: number) => ({
              clave: String(i),
              cantidad: it.cantidad,
              nombre: it.nombre,
              detalle: [it.sku, it.costo != null ? `costo ${pesos(it.costo)}` : ''].filter(Boolean).join(' · ') || undefined,
            }))}
            total={{ etiqueta: 'TOTAL', valor: pesos(d.monto ?? 0) }}
            recuadro={(() => {
              const desglose = ([['Neto gravado', d.neto], ['IVA', d.iva], ['Percepción IVA', d.percepcion_iva], ['Percepción IIBB', d.percepcion_iibb], ['Impuestos internos', d.impuestos_internos], ['Otros impuestos', d.otros_impuestos]] as [string, any][])
                .filter(([, v]) => v != null && Number(v) !== 0);
              if (!desglose.length) return undefined;
              return (
                <dl className="space-y-1">
                  {desglose.map(([l, v]) => (
                    <div key={l} className="flex flex-wrap justify-between gap-x-2">
                      <dt className="min-w-0 text-tinta/70">{l}</dt>
                      <dd className="importe text-tinta">{pesos(v)}</dd>
                    </div>
                  ))}
                </dl>
              );
            })()}
            pie={d.items?.length > 0 ? undefined : 'Sin renglones asociados (factura cargada a mano).'}
          />

          {/* El papel original. Es lo que se mira cuando hay una duda: el enlace
              es temporal (lo firma el API, el archivo no es público). */}
          {d.comprobanteUrl ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">Comprobante</p>
                <a href={d.comprobanteUrl} target="_blank" rel="noreferrer" className={unir('rounded-sm text-xs font-medium text-marca-hondo hover:underline', FOCO)}>Abrir en grande</a>
              </div>
              {/pdf(\?|$)/i.test(d.archivo_url ?? d.comprobanteUrl) ? (
                <a href={d.comprobanteUrl} target="_blank" rel="noreferrer" className={unir('block rounded-xl border border-black/[0.06] bg-crema-claro px-3 py-4 text-center text-sm text-tinta/70 hover:border-black/15', FOCO)}>
                  Abrir el comprobante (PDF)
                </a>
              ) : (
                <a href={d.comprobanteUrl} target="_blank" rel="noreferrer" className={unir('block rounded-xl', FOCO)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={d.comprobanteUrl} alt="Comprobante" className="max-h-96 w-full rounded-xl border border-black/[0.06] bg-white object-contain" />
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs text-tinta/60">Esta factura se cargó a mano: no hay foto ni PDF del comprobante.</p>
          )}
        </div>
      )}
    </Ventana>
  );
}

// Cancelar + la acción de la ventana. Van sueltos: el pie de la ventana los
// acomoda (en el celular se reparten el ancho). `variante` = 'peligro' en los rechazos.
// `faltan`: lo que falta para registrar (lib/motivo-registro.ts). Con algo, el
// botón se apaga y al lado dice qué es; tocarlo lleva a donde se arregla.
// `info`: con todo en orden, qué va a pasar (dónde entra la mercadería).
function Acciones({ cerrar, onOk, okLabel, disabled, variante = 'primario', faltan, ir, info, prefijo = 'Para registrar' }: any) {
  const [cargando, setCargando] = useState(false);
  const lista: Falta[] = faltan ?? [];
  const apagado = !!disabled || lista.length > 0;
  return (
    <>
      {lista.length ? (
        <p role="status" className="min-w-0 basis-full text-sm text-atencion sm:flex-1 sm:basis-0">
          <span className="font-semibold">{prefijo}: </span>
          {lista.map((x, k) => (
            <span key={x.texto}>
              {k > 0 && ' · '}
              {x.donde && ir ? <button type="button" onClick={() => ir(x)} className={unir(ENLACE, 'text-left')}>{x.texto}</button> : x.texto}
            </span>
          ))}
        </p>
      ) : info ? (
        <p className="min-w-0 basis-full text-sm text-tinta/60 sm:flex-1 sm:basis-0">{info}</p>
      ) : null}
      <Boton variante="secundario" onClick={cerrar}>Cancelar</Boton>
      <Boton variante={variante} onClick={async () => { setCargando(true); try { await onOk(); } finally { setCargando(false); } }} disabled={apagado} cargando={cargando}>{okLabel}</Boton>
    </>
  );
}

// ============================================================
// LA CUENTA DE LA FACTURA, A LA VISTA (9/11/2026): cada línea con su plata, la
// suma contra el total impreso y una sola conclusión. Es lo único que traba el
// registro por plata; la diferencia se puede aceptar con un motivo.
// ============================================================
function CuentaDeLaFactura({ cuenta, costosAMano, aceptar, desaceptar, pedirTexto }: {
  cuenta: ReturnType<typeof cuentaDeLaFactura>;
  costosAMano: { renglon: number; aMano: number; segunFactura: number }[];
  aceptar: (motivo: string) => void;
  desaceptar: () => void;
  pedirTexto: (op: any) => Promise<string | null>;
}) {
  const tono = cuenta.estado === 'no_cierra' ? 'border-marca bg-marca-suave text-marca-hondo'
    : cuenta.estado === 'aceptada' ? 'border-atencion/30 bg-atencion-suave text-atencion'
    : cuenta.estado === 'sin_total' ? 'border-black/10 bg-crema-claro text-tinta/70'
    : 'border-ok/20 bg-ok-suave text-ok';
  const titulo = cuenta.estado === 'cierra' ? 'La cuenta de la factura cierra'
    : cuenta.estado === 'aceptada' ? 'No cierra, con la diferencia aceptada'
    : cuenta.estado === 'sin_total' ? 'Falta el total de la factura'
    : `No cierra por ${pesos(Math.abs(cuenta.diferencia ?? 0))}`;
  return (
    <div className={'rounded-xl border px-3 py-3 text-sm ' + tono}>
      <p className="font-semibold">{titulo}</p>
      <table className="mt-2 w-full text-xs text-tinta">
        <tbody>
          {cuenta.lineas.map((l) => (
            <tr key={l.clave} className="border-b border-black/[0.06] last:border-0">
              <td className="py-1 pr-2">
                {l.texto}
                {l.renglones.length > 0 && <span className="text-tinta/60"> · {l.renglones.length === 1 ? `renglón ${l.renglones[0]}` : `${l.renglones.length} renglones`}{l.unidades != null && l.clave !== 'entra' ? ` · ${l.unidades.toLocaleString('es-AR', { maximumFractionDigits: 3 })} u.` : ''}</span>}
              </td>
              <td className="importe py-1 text-right font-medium">{l.monto < 0 ? '− ' : ''}{pesos(Math.abs(l.monto))}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-black/15">
            <td className="py-1 pr-2 font-semibold">Suma</td>
            <td className="importe py-1 text-right font-semibold">{pesos(cuenta.calculado)}</td>
          </tr>
          {cuenta.total != null && (
            <tr>
              <td className="py-1 pr-2 font-semibold">Total de la factura</td>
              <td className="importe py-1 text-right font-semibold">{pesos(cuenta.total)}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-2 text-xs">{cuenta.mensaje}{cuenta.estado === 'no_cierra' ? ' No se puede registrar hasta que cierre o se acepte la diferencia.' : ''}</p>
      {costosAMano.map((c) => (
        <p key={c.renglon} className="mt-1 text-xs text-tinta/70">
          Renglón {c.renglon}: al stock entra a {pesos(c.aMano)} por unidad (lo fijó una persona); según la factura sería {pesos(c.segunFactura)}. La plata de la factura no cambia.
        </p>
      ))}
      {cuenta.estado === 'no_cierra' && (
        <button
          type="button"
          onClick={async () => {
            const motivo = await pedirTexto({
              titulo: `Aceptar la diferencia de ${pesos(Math.abs(cuenta.diferencia ?? 0))}`,
              texto: 'Se registra igual y queda escrito por qué. Si después cambia algún renglón, hay que volver a aceptarla.',
              campo: { etiqueta: '¿Por qué no cierra?', obligatorio: true, multilinea: true },
              textoConfirmar: 'Aceptar y seguir',
            });
            if (motivo && motivo.trim()) aceptar(motivo.trim());
          }}
          className="mt-2 text-xs font-semibold underline underline-offset-2"
        >
          Aceptar la diferencia con un motivo
        </button>
      )}
      {cuenta.estado === 'aceptada' && (
        <button type="button" onClick={desaceptar} className="mt-2 text-xs font-semibold underline underline-offset-2">Ya no la acepto</button>
      )}
    </div>
  );
}
