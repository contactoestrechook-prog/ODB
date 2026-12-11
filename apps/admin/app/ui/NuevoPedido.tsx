'use client';

// NUEVO PEDIDO CARGADO A MANO (11/12/2026). Leandro: «quiero armar un pedido manual»; eligió
// el botón «Nuevo pedido» en Pedidos. Sin IA: el cliente, lo que pide (el buscador de
// Presupuestos, con precio y stock), cómo lo recibe y cómo paga. Entra como cualquier pedido
// nuevo: sin tomar, con el stock reservado, y suena en las cajas. Los precios los pone el
// servidor al crearlo; acá se muestran los de lista.
import { useCallback, useEffect, useState } from 'react';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Chips, Entrada, Modal, Selector, unir, FOCO } from './kit';
import { BuscadorProducto, type Encontrado } from './BuscadorProducto';
import { pesos } from '../lib/formato';

type Renglon = { productoId: string; sku: string | null; nombre: string; cantidad: number; precio: number; stock: number | null };
export type PedidoCargado = { codigo: string; total: number | null; sinReserva: boolean; sinStock: string[] };

const PAGOS = [['', 'No lo dijo'], ['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'], ['mercadopago', 'Mercado Pago']] as const;
const cant = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 3 }));
const totalDe = (rs: Renglon[]) => Math.round(rs.reduce((t, r) => t + (r.cantidad > 0 ? r.cantidad * r.precio : 0), 0) * 100) / 100;

export function NuevoPedido({ onCerrar, onCargado }: { onCerrar: () => void; onCargado: (r: PedidoCargado) => void }) {
  const [sucursal, setSucursal] = useState<{ sucursalId: string; sucursal: string } | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [celular, setCelular] = useState('');
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [tipo, setTipo] = useState<'retiro' | 'envio'>('retiro');
  const [direccion, setDireccion] = useState('');
  const [formaPago, setFormaPago] = useState('');
  const [notas, setNotas] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verError = useCallback((el: HTMLDivElement | null) => { el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);

  // de qué sucursal sale: el stock que muestra el buscador es el de ahí
  useEffect(() => {
    fetch('/api/pedidos?vista=nuevo', { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (r.ok && d?.sucursalId) setSucursal(d);
        else setErrorCarga(d?.message ?? 'No pude abrir el pedido nuevo. Cerrá la ventana y probá de nuevo.');
      })
      .catch(() => setErrorCarga('Sin conexión. Cerrá la ventana y probá de nuevo.'));
  }, []);

  const agregar = (e: Encontrado) => {
    setError(null);
    setRenglones((rs) => {
      const ya = rs.find((r) => r.productoId === e.productoId);
      if (ya) return rs.map((r) => (r.productoId === e.productoId ? { ...r, cantidad: r.cantidad + 1 } : r));
      return [...rs, { productoId: e.productoId, sku: e.sku, nombre: e.nombre, cantidad: 1, precio: Number(e.precio), stock: e.stock }];
    });
  };
  const cambiarCantidad = (id: string, v: number) => setRenglones((rs) => rs.map((r) => (r.productoId === id ? { ...r, cantidad: Number.isFinite(v) ? v : 0 } : r)));
  const sacar = (id: string) => setRenglones((rs) => rs.filter((r) => r.productoId !== id));

  const total = totalDe(renglones);
  const hayCero = renglones.some((r) => !(r.cantidad > 0));
  const falta = !nombre.trim()
    ? 'Falta el nombre del cliente.'
    : !renglones.length
      ? 'Falta agregar lo que pide.'
      : hayCero
        ? 'Hay una cantidad en cero.'
        : tipo === 'envio' && !direccion.trim()
          ? 'Falta la dirección de entrega.'
          : null;

  const cargar = async () => {
    if (falta || ocupado) return;
    setOcupado(true); setError(null);
    try {
      const r = await fetch('/api/pedidos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'manual', nombre, celular, tipo, direccion: tipo === 'envio' ? direccion : null, formaPago: formaPago || null, notas,
          items: renglones.map((x) => ({ productoId: x.productoId, cantidad: x.cantidad })),
        }),
      }).catch(() => null);
      if (!r) { setError('Sin conexión. Probá de nuevo.'); return; }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d?.message ?? 'No se pudo cargar el pedido.'); return; }
      onCargado({
        codigo: String(d.codigo ?? ''), total: d.total != null ? Number(d.total) : null, sinReserva: !!d.sinReserva,
        sinStock: Array.isArray(d.sinStock) ? d.sinStock.map((f: { nombre?: unknown }) => String(f?.nombre ?? 'un producto')) : [],
      });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Nuevo pedido"
      descripcion={`Lo que pide el cliente, a mano. Entra sin tomar y suena en las cajas.${sucursal ? ` Sale de ${sucursal.sucursal}.` : ''}`}
      ancho="ancho"
      bloquearCierre={ocupado}
      cerrarAlTocarAfuera={false}
      pie={<>
        <Boton variante="secundario" onClick={onCerrar} disabled={ocupado}>Cancelar</Boton>
        <Boton onClick={cargar} cargando={ocupado} disabled={ocupado || !!falta || !sucursal}>{ocupado ? 'Cargando…' : 'Cargar pedido'}</Boton>
      </>}
    >
      {errorCarga ? <Aviso tono="error">{errorCarga}</Aviso> : !sucursal ? <Cargando /> : (
        <div className="space-y-5">
          <section aria-labelledby="np-cliente" className="space-y-3">
            <h3 id="np-cliente" className="text-sm font-semibold text-tinta">1. El cliente</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Nombre" obligatorio>
                <Entrada value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" maxLength={120} />
              </Campo>
              <Campo etiqueta="Celular (WhatsApp)" ayuda="Con la característica. Si no lo tenés, dejalo vacío.">
                <Entrada inputMode="tel" autoComplete="off" value={celular} onChange={(e) => setCelular(e.target.value)} placeholder="11 2345-6789" maxLength={40} />
              </Campo>
            </div>
          </section>

          <section aria-labelledby="np-productos" className="space-y-3">
            <h3 id="np-productos" className="text-sm font-semibold text-tinta">2. Lo que pide</h3>
            <BuscadorProducto sucursalId={sucursal.sucursalId} onElegir={agregar} etiqueta="Buscá cada producto" sinStockNo />
            {renglones.length ? (
              <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                <ul className="divide-y divide-black/[0.06]">
                  {renglones.map((r) => {
                    const noAlcanza = r.stock != null && r.stock < r.cantidad;
                    return (
                      <li key={r.productoId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                        <div className="min-w-0 flex-1 basis-48">
                          <p className="break-words text-sm font-semibold text-tinta">{r.nombre}</p>
                          <p className="text-xs text-tinta/60">
                            {pesos(r.precio)} c/u{r.sku ? ` · ${r.sku}` : ''}
                            {noAlcanza && <span className="font-semibold text-marca"> · hay {cant(Math.max(0, r.stock!))} en el local</span>}
                          </p>
                        </div>
                        {/* la caja fija el ancho: el campo del kit trae w-full */}
                        <div className="w-20 shrink-0">
                          <Entrada
                            aria-label={`Cantidad de ${r.nombre}`} type="number" inputMode="decimal" min={0} step="any" className="importe text-right"
                            value={String(r.cantidad)} onChange={(e) => cambiarCantidad(r.productoId, Number(e.target.value))}
                          />
                        </div>
                        <span className="importe w-28 text-right text-sm font-semibold text-tinta">{pesos(Math.round(r.cantidad * r.precio * 100) / 100)}</span>
                        <button type="button" aria-label={`Sacar ${r.nombre}`} onClick={() => sacar(r.productoId)}
                          className={unir('grid size-11 place-items-center rounded-full text-tinta/50 hover:bg-marca-suave hover:text-marca', FOCO)}>×</button>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between bg-tinta px-4 py-3 text-white">
                  <span className="text-xs font-bold uppercase tracking-wide">Total</span>
                  <span className="importe text-xl font-bold">{pesos(total)}</span>
                </div>
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed border-black/15 px-4 py-6 text-center text-sm text-tinta/60">Buscá arriba lo que pide el cliente: cada producto que tocás se suma acá.</p>
            )}
            {hayCero && <Aviso tono="atencion">Hay una cantidad en cero: poné cuántos o sacá el producto.</Aviso>}
            {renglones.some((r) => r.stock != null && r.stock < r.cantidad) && (
              <Aviso tono="atencion">Algún producto no alcanza en el sistema. Se reserva lo que hay y el pedido sale marcado para la caja y para quien lo arma.</Aviso>
            )}
          </section>

          <section aria-labelledby="np-entrega" className="space-y-3">
            <h3 id="np-entrega" className="text-sm font-semibold text-tinta">3. Cómo lo recibe y cómo paga</h3>
            <Chips etiquetaAccesible="Cómo lo recibe" valor={tipo} onCambiar={(v) => setTipo(v as 'retiro' | 'envio')}
              opciones={[{ valor: 'retiro', etiqueta: 'Lo retira en el local' }, { valor: 'envio', etiqueta: 'Envío a domicilio' }]} />
            {tipo === 'envio' && (
              <Campo etiqueta="Dirección de entrega" obligatorio ayuda="Barrio, lote, calle y número.">
                <Entrada value={direccion} onChange={(e) => setDireccion(e.target.value)} autoComplete="off" maxLength={300} />
              </Campo>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Cómo paga">
                <Selector value={formaPago} onChange={(e) => setFormaPago(e.target.value)} opciones={PAGOS.map(([valor, etiqueta]) => ({ valor, etiqueta }))} />
              </Campo>
              <Campo etiqueta="Algo más para quien lo arma">
                <AreaTexto rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={300} />
              </Campo>
            </div>
          </section>

          {falta && renglones.length > 0 && !hayCero && <p className="text-sm text-tinta/60">Para cargarlo: {falta.charAt(0).toLowerCase() + falta.slice(1)}</p>}
          {/* abajo, al lado del botón, y a la vista: en el celular el principio queda lejos */}
          {error && <div key={error} ref={verError}><Aviso tono="error">{error}</Aviso></div>}
        </div>
      )}
    </Modal>
  );
}
