'use client';

// LO QUE QUEDÓ A PAGAR CON UN REMITO (Sumar mercadería por remito, 3/12/2026): la mercadería ya
// sumó y la plata se debe. Va en Compras › Órdenes de pago, al lado de las facturas. Sale de acá
// cuando se paga o cuando llega la factura de ese remito (la deuda pasa a ser la factura).
import { useCallback, useEffect, useState } from 'react';
import { Aviso, Boton, Modal, Tarjeta, TarjetaCabecera, TextoClaro } from './kit';
import { ComoSePago, PAGO_VACIO, faltaDelPago, pagoParaEnviar, type OpcionesDePago, type PagoElegido } from './ComoSePago';
import { fecha, pesos } from '../lib/formato';
import { cuantos } from '../lib/texto-claro';

type RemitoAPagar = { id: string; numero: string | null; fecha: string; monto: number; tieneFoto: boolean; proveedor: string | null; sucursal: string | null; quien: string | null; productos: number };

export function RemitosAPagar({ alCambiar }: { alCambiar?: () => void }) {
  const [lista, setLista] = useState<RemitoAPagar[] | null>(null);
  const [pagando, setPagando] = useState<RemitoAPagar | null>(null);
  const [hecho, setHecho] = useState('');

  const cargar = useCallback(() => {
    fetch('/api/sumar-por-remito?recurso=a-pagar', { cache: 'no-store' })
      .then(async (r) => (r.ok ? r.json() : []))
      .then((d) => setLista(Array.isArray(d) ? d : []))
      .catch(() => setLista([]));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const verFoto = async (id: string) => {
    const r = await fetch(`/api/sumar-por-remito?recurso=foto&id=${encodeURIComponent(id)}`, { cache: 'no-store' }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (d?.url) window.open(d.url, '_blank', 'noopener');
  };

  if (!lista?.length && !hecho) return null;
  const totalDeuda = (lista ?? []).reduce((s, r) => s + r.monto, 0);
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Remitos sin factura que quedaron a pagar" sub={lista?.length ? `${cuantos(lista.length, 'remito')} · ${pesos(totalDeuda, { decimales: true })}` : undefined} />
      {hecho && <Aviso tono="ok" className="mx-4 mt-3 sm:mx-5">{hecho}</Aviso>}
      {(lista ?? []).map((r) => (
        <div key={r.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-black/[0.06] px-4 py-3 text-sm last:border-0 sm:px-5">
          <div className="min-w-0">
            <p className="break-words font-medium text-tinta">{r.proveedor ?? 'Sin proveedor'}</p>
            <p className="text-xs text-tinta/60">{r.numero ? `Remito ${r.numero}` : 'Remito sin número'} · {fecha(r.fecha)} · {cuantos(r.productos, 'producto')}{r.sucursal ? ` · ${r.sucursal}` : ''}{r.quien ? ` · lo cargó ${r.quien}` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <p className="importe font-semibold text-marca-hondo">{pesos(r.monto, { decimales: true })}</p>
            <div className="flex flex-wrap justify-end gap-2">
              {r.tieneFoto && <Boton tamano="chico" variante="fantasma" onClick={() => verFoto(r.id)}>Ver la foto</Boton>}
              <Boton tamano="chico" variante="secundario" onClick={() => { setHecho(''); setPagando(r); }}>Pagar</Boton>
            </div>
          </div>
        </div>
      ))}
      {pagando && (
        <PagarRemito remito={pagando} onCerrar={() => setPagando(null)} onPagado={(texto) => { setPagando(null); setHecho(texto); cargar(); alCambiar?.(); }} />
      )}
    </Tarjeta>
  );
}

function PagarRemito({ remito, onCerrar, onPagado }: { remito: RemitoAPagar; onCerrar: () => void; onPagado: (texto: string) => void }) {
  const [opciones, setOpciones] = useState<OpcionesDePago | null>(null);
  const [pago, setPago] = useState<PagoElegido>(PAGO_VACIO);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch('/api/sumar-por-remito?recurso=opciones', { cache: 'no-store' })
      .then(async (r) => (r.ok ? r.json() : { cajas: [], cajaDueno: false }))
      .then((d) => setOpciones({ cajas: Array.isArray(d?.cajas) ? d.cajas : [], cajaDueno: !!d?.cajaDueno }))
      .catch(() => setOpciones({ cajas: [], cajaDueno: false }));
  }, []);
  const faltan = faltaDelPago(pago, remito.monto, opciones);
  const pagar = async () => {
    if (faltan.length || enviando) return;
    setEnviando(true);
    setError('');
    try {
      const r = await fetch('/api/sumar-por-remito', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'pagar', id: remito.id, pago: pagoParaEnviar(pago, remito.monto) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(typeof d?.message === 'string' ? d.message : 'No se pudo anotar el pago. Probá de nuevo.'); return; }
      onPagado(`Pagado: ${remito.proveedor ?? 'sin proveedor'}, ${pesos(d?.pago?.monto ?? remito.monto, { decimales: true })}. ${d?.pago?.texto ?? ''}.`);
    } catch {
      setError('Se cortó la conexión. Fijate si quedó pagado antes de volver a intentar.');
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Pagar el remito" descripcion={`${remito.proveedor ?? 'Sin proveedor'} · ${remito.numero ? `remito ${remito.numero}` : 'remito sin número'} · ${fecha(remito.fecha)}`}
      bloquearCierre={enviando}
      pie={<><Boton variante="secundario" onClick={onCerrar} disabled={enviando}>Cancelar</Boton><Boton onClick={pagar} disabled={faltan.length > 0} cargando={enviando}>Anotar el pago</Boton></>}>
      <div className="space-y-3">
        <ComoSePago valor={pago} onCambiar={setPago} total={remito.monto} opciones={opciones} sinAPagar totalEtiqueta="Quedó a pagar" comparadoCon="lo que quedó a pagar" />
        {error && <Aviso tono="error"><TextoClaro texto={error} /></Aviso>}
      </div>
    </Modal>
  );
}
