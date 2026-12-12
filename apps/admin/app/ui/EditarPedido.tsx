'use client';

// EDITAR UN PEDIDO QUE YA ENTRÓ (3/12/2026). Leandro, con la foto de la compu de ODB: «estos pedidos
// jaqui me está pidiendo poder editarlo». Ese día Jaqui arregló por WhatsApp con una clienta sumar
// hielo, que pague todo ya con un link de Mercado Pago y que llegue a las 11; en el tablero solo se
// podía sumar un producto. Acá se cambia todo junto y se ve antes de guardar: cantidades, sacar y
// sumar productos, cuándo y adónde se entrega, cómo paga y la nota. La base lo guarda en una sola
// transacción (editar_pedido) y queda en el historial a nombre de quien lo editó.
// 12/12/2026: también retiro ↔ envío (antes no había cómo: el bot dejaba «OJO: cambiá a mano» y el
// pedido salía como retiro aunque el cliente lo hubiera pedido con envío).
import { useEffect, useMemo, useRef, useState } from 'react';
import { AreaTexto, Aviso, Boton, Campo, Chips, Entrada, Modal, unir } from './kit';
import { pesos } from '../lib/formato';
import { numeroEscrito } from '../lib/montos';
import { codigoDe, esDomicilio, type PedidoCola } from '../lib/pedidos';
import { FRANJAS } from '../lib/envios';
import { conCodigo } from '../lib/codigo-producto';
import { BuscadorProducto, type Encontrado } from './BuscadorProducto';
import { nombrePropio } from './salon/comun';

type ItemDelPedido = NonNullable<PedidoCola['items']>[number] & { producto_id?: string };
type Renglon = {
  productoId: string; nombre: string; precio: number;
  /** Lo que llevaba al abrir (0 = lo sumás ahora). */
  antes: number;
  texto: string; sacado: boolean;
  /** Lo que el sistema dice que hay (de lo sumado acá o del aviso de sin stock). */
  hay: number | null;
};
export type ResultadoEdicion = {
  cambios: number; total: number; totalAntes: number; estado: string;
  productos?: { nombre: string; antes: number; despues: number }[];
  despues?: Record<string, unknown>;
  avisado?: string | null; aliasSalio?: boolean;
};

const CANALES = [
  { valor: 'pickup', etiqueta: 'Retira en la sucursal' },
  { valor: 'domicilio', etiqueta: 'Envío a domicilio' },
];

const FORMAS = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'tarjeta', etiqueta: 'Tarjeta' },
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  { valor: 'mercadopago', etiqueta: 'Mercado Pago' },
  { valor: 'cuenta_corriente', etiqueta: 'Cuenta corriente' },
];
const FORMA_EN_LA_NOTA: Record<string, string> = {
  efectivo: 'Paga en efectivo.', tarjeta: 'Paga con tarjeta.', transferencia: 'Paga con transferencia.',
  mercadopago: 'Paga con Mercado Pago.', cuenta_corriente: 'Paga a cuenta corriente.',
};
export const formaLegible = (f?: string | null) => FORMAS.find((x) => x.valor === f)?.etiqueta ?? (f === 'pedidosya' ? 'PedidosYa' : null);

/** «6», «1,5» */
const cant = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 3 }));
const hoyEnCanning = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const esPedidosYa = (p: PedidoCola) => String(p.qr_retiro ?? '').startsWith('PY-') || p.origen === 'pedidosya';

/** Lo que se puede cambiar según cómo está el pedido (lo mismo que controla la base). */
export function queSeEdita(p: PedidoCola) {
  const activo = !['entregado', 'cancelado'].includes(p.estado);
  const py = esPedidosYa(p);
  return {
    algo: activo,
    productos: activo && ['recibido', 'pagado', 'en_preparacion', 'listo'].includes(p.estado) && !p.pagado_en && !py && !!p.sucursal_id,
    pago: activo && !p.pagado_en && !py,
    entrega: activo && !py,
    direccion: activo && !py && esDomicilio(p),
    // retiro ↔ envío: mientras no salió (lo mismo que controla la base)
    canal: activo && !py && ['recibido', 'pagado', 'en_preparacion', 'listo'].includes(p.estado),
  };
}

/** Si la nota dice «Paga con …» (la escribe el bot), se corrige junto con la forma de pago. */
export function notaConPago(nota: string, forma: string): string {
  const frase = FORMA_EN_LA_NOTA[forma];
  if (!frase) return nota;
  return nota.replace(/\bPaga (?:con|en|a)\b[^.\n]*\.?/i, frase);
}

export function EditarPedido({ p, onCerrar, onGuardado }: { p: PedidoCola; onCerrar: () => void; onGuardado: (r: ResultadoEdicion) => void }) {
  const se = queSeEdita(p);
  const hoy = hoyEnCanning();
  const inicial = useMemo<Renglon[]>(() => ((p.items ?? []) as ItemDelPedido[]).filter((it) => it.producto_id).map((it) => {
    const antes = Number(it.cantidad) || 0;
    const falta = p.sinStock?.find((f) => f.productoId === it.producto_id);
    return {
      productoId: String(it.producto_id), nombre: conCodigo(it.producto?.nombre ?? 'Producto', it.producto ?? {}),
      precio: Number(it.precio_unitario) || 0, antes, texto: cant(antes), sacado: false, hay: falta ? Number(falta.hay) : null,
    };
  }), [p]);
  const [renglones, setRenglones] = useState<Renglon[]>(inicial);
  const [sumando, setSumando] = useState(false);
  const fechaInicial = p.entrega_fecha ? String(p.entrega_fecha).slice(0, 10) : '';
  const [fecha, setFecha] = useState(fechaInicial);
  const [franja, setFranja] = useState(p.entrega_franja ?? '');
  const canalInicial = esDomicilio(p) ? 'domicilio' : 'pickup';
  const [canal, setCanal] = useState(canalInicial);
  const envio = canal === 'domicilio';
  const [direccion, setDireccion] = useState(p.destino_direccion ?? '');
  const [forma, setForma] = useState(p.forma_pago ?? '');
  const notaInicial = p.notas ?? '';
  const [nota, setNota] = useState(notaInicial);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // el error queda abajo de todo: se lo trae a la vista (si no, parece que «Guardar» no hizo nada)
  const refError = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) refError.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [error]);

  const cantidadDe = (r: Renglon) => (r.sacado ? 0 : numeroEscrito(r.texto));
  const cambiar = (id: string, c: Partial<Renglon>) => setRenglones((rs) => rs.map((r) => (r.productoId === id ? { ...r, ...c } : r)));
  const paso = (r: Renglon, d: number) => {
    const n = Math.max(0, Math.round(((cantidadDe(r) ?? 0) + d) * 1000) / 1000);
    cambiar(r.productoId, n === 0 ? { sacado: true } : { texto: cant(n), sacado: false });
  };
  const sumar = (e: Encontrado) => {
    setSumando(false);
    setError(null);
    const ya = renglones.find((r) => r.productoId === e.productoId);
    if (ya) { cambiar(ya.productoId, ya.sacado ? { sacado: false } : { texto: cant((cantidadDe(ya) ?? 0) + 1) }); return; }
    setRenglones((rs) => [...rs, { productoId: e.productoId, nombre: e.nombre, precio: e.precio ?? 0, antes: 0, texto: '1', sacado: false, hay: e.stock }]);
  };

  // ---- lo que cambia ----
  const malas = renglones.filter((r) => { const n = cantidadDe(r); return n == null || n < 0 || n > 9999 || (!r.sacado && n === 0); });
  const productos = renglones
    .map((r) => ({ r, n: cantidadDe(r) ?? r.antes }))
    .filter(({ r, n }) => n !== r.antes)
    .map(({ r, n }) => ({ productoId: r.productoId, antes: r.antes, cantidad: n, nombre: r.nombre, precio: r.precio }));
  const quedan = renglones.filter((r) => (cantidadDe(r) ?? 0) > 0).length;
  const totalAntes = Number(p.total) || 0;
  const total = Math.round((totalAntes + productos.reduce((a, x) => a + (x.cantidad - x.antes) * x.precio, 0)) * 100) / 100;

  const campos: { entregaFecha?: string | null; entregaFranja?: string | null; canal?: string; direccion?: string; formaPago?: string; notas?: string | null } = {};
  if (se.entrega && fecha !== fechaInicial) campos.entregaFecha = fecha || null;
  if (se.entrega && (franja || null) !== (p.entrega_franja ?? null)) campos.entregaFranja = franja || null;
  const cambiaCanal = se.canal && canal !== canalInicial;
  if (cambiaCanal) campos.canal = canal;
  // la dirección va si es envío (el que ya era o el que pasa a serlo) y cambió
  if ((se.direccion || (cambiaCanal && envio)) && envio && direccion.trim() !== (p.destino_direccion ?? '').trim()) campos.direccion = direccion.trim();
  if (se.pago && forma && forma !== (p.forma_pago ?? '')) campos.formaPago = forma;
  if (nota.trim() !== notaInicial.trim()) campos.notas = nota.trim() || null;

  const fechaMal = !!campos.entregaFecha && campos.entregaFecha < hoy;
  const sinDireccion = envio && ((se.direccion && 'direccion' in campos) || cambiaCanal) && !direccion.trim();
  const hayCambios = productos.length > 0 || Object.keys(campos).length > 0;
  const puedeGuardar = hayCambios && !malas.length && quedan > 0 && !fechaMal && !sinDireccion && !enviando;

  const resumen: string[] = [
    ...productos.map((x) => (x.antes === 0 ? `Sumás ${cant(x.cantidad)} × ${x.nombre}` : x.cantidad === 0 ? `Sacás ${x.nombre} (eran ${cant(x.antes)})` : `${x.nombre}: de ${cant(x.antes)} a ${cant(x.cantidad)}`)),
    ...('entregaFecha' in campos || 'entregaFranja' in campos ? [`Entrega: ${fecha ? new Date(`${fecha}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric' }) : 'lo antes posible'}${franja ? ` a la ${franja}` : ''}`] : []),
    ...(cambiaCanal ? [envio ? `Pasa a envío a ${direccion.trim() || '(falta la dirección)'} (era para retirar)` : 'Pasa a retiro en la sucursal (era con envío)'] : []),
    ...('direccion' in campos && !cambiaCanal ? [`Dirección: ${direccion.trim() || 'sin cargar'}`] : []),
    ...('formaPago' in campos ? [`Pago: ${formaLegible(forma)} (antes: ${formaLegible(p.forma_pago) ?? 'sin decir'})`] : []),
    ...('notas' in campos ? ['Cambia la nota'] : []),
  ];

  const guardar = async () => {
    if (!puedeGuardar) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch('/api/salon', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'editar', pedidoId: p.id, productos: productos.map(({ productoId, antes, cantidad }) => ({ productoId, antes, cantidad })), ...campos }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d?.message ?? 'No se pudo guardar. Probá de nuevo.'); return; }
      onGuardado(d as ResultadoEdicion);
    } catch {
      setError('No me pude conectar. Probá de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  const armador = p.asignado_a && ['recibido', 'pagado', 'en_preparacion'].includes(p.estado) ? nombrePropio(p.asignadoNombre).split(' ')[0] || 'quien lo arma' : null;
  return (
    <Modal
      abierto
      ancho="ancho"
      onCerrar={onCerrar}
      bloquearCierre={enviando}
      titulo={`Editar el pedido ${codigoDe(p)}`}
      descripcion={p.clienteNombre ? `Cliente: ${p.clienteNombre}` : undefined}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>Volver sin cambiar</Boton>
          <Boton onClick={guardar} cargando={enviando} disabled={!puedeGuardar}>Guardar cambios</Boton>
        </>
      }
    >
      <div className="space-y-6">
        {/* qué pasa según cómo está el pedido */}
        {p.pagado_en && <Aviso tono="atencion" titulo="Ya está pagado por Mercado Pago">Los productos y la forma de pago no se cambian: lo nuevo va en otro pedido. La entrega y la nota, sí.</Aviso>}
        {esPedidosYa(p) && <Aviso tono="atencion" titulo="Es de PedidosYa">Lo cobra y lo retira PedidosYa: acá solo se cambia la nota.</Aviso>}
        {p.estado === 'en_camino' && <Aviso tono="atencion" titulo="Ya salió">Los productos no se cambian. Si en la puerta falta algo, lo saca el repartidor. Si en realidad no salió, volvelo a Listos desde el detalle.</Aviso>}
        {p.estado === 'listo' && se.productos && <Aviso tono="atencion" titulo="Ya está listo">Si cambiás productos, corregí también la bolsa en la mesa de retiro.</Aviso>}
        {armador && <Aviso tono="info" titulo={`Lo está armando ${armador}`}>Cada cambio de productos o de la nota le llega en su pantalla y por WhatsApp.</Aviso>}

        {/* productos */}
        <section aria-label="Productos" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-base font-semibold text-tinta">Productos</h3>
            {!se.productos && <span className="text-sm text-tinta/60">No se pueden cambiar</span>}
          </div>
          <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08] bg-white">
            {renglones.map((r) => {
              const n = cantidadDe(r);
              const mal = n == null || n > 9999 || (!r.sacado && n === 0);
              const cambia = !mal && n !== r.antes;
              const poco = r.hay != null && n != null && n > r.antes && n > r.hay;
              return (
                <li key={r.productoId} className={unir('flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3', r.sacado && 'bg-crema-claro')}>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className={unir('break-words text-sm font-semibold text-tinta', r.sacado && 'text-tinta/50 line-through')}>{r.nombre}</p>
                    <p className="text-xs text-tinta/60">
                      {pesos(r.precio)} c/u
                      {r.antes === 0 ? <b className="font-semibold text-ok"> · Lo sumás ahora</b> : cambia && !r.sacado ? <span> · llevaba {cant(r.antes)}</span> : null}
                      {r.sacado && <b className="font-semibold text-marca-hondo"> · Lo sacás (llevaba {cant(r.antes)})</b>}
                    </p>
                    {poco && <p className="mt-0.5 text-xs font-semibold text-marca-hondo">En el sistema hay {cant(r.hay ?? 0)}</p>}
                    {mal && !r.sacado && <p className="mt-0.5 text-xs font-semibold text-marca-hondo">Poné una cantidad (para sacarlo, tocá «Sacar»)</p>}
                  </div>
                  {se.productos && !r.sacado && (
                    <div className="flex items-center gap-1.5">
                      <Boton tamano="chico" variante="secundario" aria-label={`Uno menos de ${r.nombre}`} onClick={() => paso(r, -1)} disabled={enviando}>−</Boton>
                      <Entrada aria-label={`Cantidad de ${r.nombre}`} value={r.texto} inputMode="decimal" autoComplete="off" invalido={mal}
                        onChange={(e) => cambiar(r.productoId, { texto: e.target.value.replace(/[^\d.,]/g, '') })}
                        className="importe w-20 text-center" disabled={enviando} />
                      <Boton tamano="chico" variante="secundario" aria-label={`Uno más de ${r.nombre}`} onClick={() => paso(r, 1)} disabled={enviando}>+</Boton>
                    </div>
                  )}
                  {!se.productos && <span className="importe text-sm font-semibold text-tinta">{cant(r.antes)}</span>}
                  <span className="importe w-24 shrink-0 text-right text-sm font-semibold text-tinta">{pesos((n ?? 0) * r.precio)}</span>
                  {se.productos && (
                    r.sacado
                      ? <Boton tamano="chico" variante="fantasma" onClick={() => cambiar(r.productoId, { sacado: false, texto: r.antes ? cant(r.antes) : '1' })} disabled={enviando}>Volver a poner</Boton>
                      : <Boton tamano="chico" variante="fantasma" className="text-marca-hondo" onClick={() => cambiar(r.productoId, { sacado: true })} disabled={enviando}>Sacar</Boton>
                  )}
                </li>
              );
            })}
          </ul>
          {se.productos && (
            sumando ? (
              <div className="space-y-2 rounded-xl border border-black/[0.08] bg-crema-claro p-3">
                <BuscadorProducto sucursalId={p.sucursal_id!} onElegir={sumar} etiqueta="¿Qué producto sumás?" sinStockNo autoFocus />
                <Boton tamano="chico" variante="fantasma" onClick={() => setSumando(false)}>Cancelar</Boton>
              </div>
            ) : (
              <Boton tamano="chico" variante="secundario" onClick={() => setSumando(true)} disabled={enviando}>+ Sumar un producto</Boton>
            )
          )}
          {quedan === 0 && <Aviso tono="error">No puede quedar sin productos. Si el cliente no quiere nada, cancelá el pedido.</Aviso>}
          <dl className="flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1 text-sm">
            <dt className="text-tinta/60">Total</dt>
            <dd className="importe text-lg font-bold text-tinta">
              {total !== totalAntes ? <><span className="text-base font-semibold text-tinta/50 line-through">{pesos(totalAntes)}</span> {pesos(total)}</> : pesos(total)}
            </dd>
          </dl>
        </section>

        {/* entrega */}
        {se.entrega && (
          <section aria-label="Entrega" className="space-y-3">
            <h3 className="text-base font-semibold text-tinta">{envio ? 'Envío' : 'Retiro'}</h3>
            {se.canal && (
              <Chips etiquetaAccesible="Retiro o envío" valor={canal} onCambiar={setCanal} opciones={CANALES} />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Qué día" ayuda="Vacío = lo antes posible." error={fechaMal ? 'No puede ser antes de hoy.' : undefined}>
                <Entrada type="date" min={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={enviando} />
              </Campo>
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-tinta">Franja</p>
                <Chips etiquetaAccesible="Franja" valor={franja} onCambiar={setFranja} opciones={FRANJAS} />
              </div>
            </div>
            {envio && (se.direccion || cambiaCanal) && (
              <Campo etiqueta="Dirección" error={sinDireccion ? 'Falta la dirección.' : undefined} ayuda={cambiaCanal ? 'Pasa a Envíos con esta dirección.' : 'Si cambia, el mapa del reparto usa la nueva.'}>
                <Entrada value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={300} autoComplete="off" disabled={enviando} />
              </Campo>
            )}
          </section>
        )}

        {/* pago */}
        {se.pago && (
          <section aria-label="Cómo paga" className="space-y-2">
            <h3 className="text-base font-semibold text-tinta">Cómo paga</h3>
            <Chips etiquetaAccesible="Cómo paga" valor={forma} opciones={FORMAS}
              onCambiar={(f) => { setForma(f); setNota((n) => notaConPago(n, f)); }} />
            {forma === 'transferencia' && <p className="text-sm text-tinta/70">El alias le llega al cliente cuando el pedido esté listo, con el total final.</p>}
            {forma === 'mercadopago' && <p className="text-sm text-tinta/70">El link de pago se lo mandás vos por WhatsApp.</p>}
          </section>
        )}

        {/* nota */}
        <section aria-label="Nota" className="space-y-2">
          <Campo etiqueta="Nota del pedido" ayuda="La ven quien lo arma, la caja y el repartidor.">
            <AreaTexto rows={3} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} disabled={enviando} />
          </Campo>
        </section>

        {/* lo que va a cambiar, antes de guardar */}
        {hayCambios && (
          <section aria-label="Lo que cambia" className="space-y-1.5 rounded-xl border border-dato-3/30 bg-[#F2EBF4] p-3">
            <h3 className="text-sm font-semibold text-tinta">Lo que cambia</h3>
            <ul className="space-y-1 text-sm text-tinta">
              {resumen.map((l) => <li key={l} className="break-words">{l}</li>)}
              {total !== totalAntes && <li className="font-semibold">Total: {pesos(totalAntes)} → {pesos(total)}</li>}
            </ul>
            <p className="text-xs text-tinta/60">Queda en el historial a tu nombre. Al cliente no le llega nada{['listo', 'en_camino'].includes(p.estado) && (forma || p.forma_pago) === 'transferencia' ? ', salvo el alias para transferir con el total nuevo' : ''}: avisale vos si hace falta.</p>
          </section>
        )}
        {error && <div ref={refError}><Aviso tono="error" titulo="No se guardó">{error}</Aviso></div>}
      </div>
    </Modal>
  );
}
