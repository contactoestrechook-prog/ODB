'use client';

// Retiro de mercadería de los socios (Leandro, 3/12/2026: «retiro de mercaderia de socios, como
// retiro, hay que hacerlo como baja de stock contemplarlo y publicarlo y ordenarlo bien con
// criterio»). Lo que se lleva un socio sale del stock con su propio movimiento (no es venta ni
// merma) y queda a su nombre al costo del día; el precio de góndola va de referencia.
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Aviso,
  Boton,
  Campo,
  Chip,
  Chips,
  Entrada,
  Etiqueta,
  FOCO,
  IconoCerrar,
  Modal,
  ROTULO,
  Tarjeta,
  TarjetaCabecera,
  TextoClaro,
  unir,
  useConfirmar,
} from './kit';
import { BuscadorProducto, type Encontrado } from './BuscadorProducto';
import { fecha, fechaHora, pesos } from '../lib/formato';
import { cuantos } from '../lib/texto-claro';
import {
  PERIODOS,
  cantidadEscrita,
  cantidadLegible,
  csvRetiros,
  nombreLindo,
  queSeLlevo,
  subtotal,
  type DatosRetiros,
  type Periodo,
  type Retiro,
} from '../lib/retiros-socios';

type Sucursal = { id: string; nombre: string };
/** Lo que contesta la base al anotar (registrar_retiro_socio). */
type RetiroAnotado = { id: number; socio: string; sucursal: string; totalCosto: number; totalPrecio: number; negativos?: { nombre: string; queda: number }[] };
type Renglon = { productoId: string; sku: string | null; nombre: string; costo: number; precio: number | null; stock: number | null; porPeso: boolean; cantidad: string };

const BOTON_QUITAR = unir(
  'grid size-11 shrink-0 place-items-center rounded-full text-tinta/60 transition-colors hover:bg-tinta/5 hover:text-marca-hondo',
  FOCO,
);

const plata = (n: number) => pesos(n, { decimales: !Number.isInteger(n) });

export function RetirosSocios({ inicial, sucursales }: { inicial: DatosRetiros; sucursales: Sucursal[] }) {
  const router = useRouter();
  const { pedirTexto, avisar, dialogo } = useConfirmar();
  const datos = inicial;
  const [deQuien, setDeQuien] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<Retiro | null>(null);
  const [anotando, setAnotando] = useState(false);
  const [anulando, setAnulando] = useState(false);

  const visibles = useMemo(() => (deQuien ? datos.retiros.filter((r) => r.socioId === deQuien) : datos.retiros), [datos.retiros, deQuien]);
  const nombrePeriodo = PERIODOS.find((p) => p.valor === datos.periodo)?.etiqueta.toLowerCase() ?? '';

  const cambiarPeriodo = (p: Periodo) => {
    setDeQuien(null);
    router.push(p === 'mes' ? '/retiros-socios' : `/retiros-socios?periodo=${p}`);
  };

  function bajar() {
    const blob = new Blob([csvRetiros(visibles)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retiros-de-socios-${datos.periodo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function anular(r: Retiro) {
    const motivo = await pedirTexto({
      titulo: `¿Anular el retiro N.º ${r.id}?`,
      texto: `Los productos vuelven al stock de ${r.sucursal ?? 'la sucursal'} y el retiro queda tachado, a la vista.`,
      variante: 'peligro',
      textoConfirmar: 'Anular retiro',
      campo: { etiqueta: '¿Por qué se anula?', obligatorio: true },
    });
    if (!motivo) return;
    setAnulando(true);
    try {
      const res = await fetch('/api/retiros-socios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'anular', id: r.id, motivo }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        await avisar({ titulo: 'No se anuló', texto: String(d?.message ?? 'Probá de nuevo') });
        return;
      }
      setAbierto(null);
      router.refresh();
    } finally {
      setAnulando(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Chips
          etiquetaAccesible="Período"
          opciones={PERIODOS.map((p) => ({ valor: p.valor, etiqueta: p.etiqueta }))}
          valor={datos.periodo}
          onCambiar={cambiarPeriodo}
          desplazable
        />
        <Boton onClick={() => setAnotando(true)} disabled={!datos.socios.length}>Anotar un retiro</Boton>
      </div>

      {!datos.socios.length && (
        <Aviso tono="atencion">Todavía no hay socios marcados en el sistema. Avisale a MetoGroup quiénes son.</Aviso>
      )}

      {/* Cuánto se llevó cada socio: tocar uno muestra solo sus retiros */}
      <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
        {datos.resumen.socios.map((s) => {
          const activo = deQuien === s.socioId;
          return (
            <button
              key={s.socioId}
              type="button"
              aria-pressed={activo}
              onClick={() => setDeQuien(activo ? null : s.socioId)}
              className={unir(
                'rounded-2xl bg-white px-4 py-3 text-left shadow-tarjeta transition-shadow hover:shadow-flotante sm:p-5',
                activo && 'ring-2 ring-marca',
                FOCO,
              )}
            >
              {/* en el celular, una fila: nombre a la izquierda y cuánto a la derecha */}
              <div className="flex items-start justify-between gap-3 sm:block">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-tinta">{nombreLindo(s.nombre)}</p>
                  <p className="mt-0.5 text-sm text-tinta/70 sm:hidden">{s.retiros ? cuantos(s.retiros, 'retiro') : 'Sin retiros'}</p>
                </div>
                <div className="shrink-0 text-right sm:mt-2 sm:text-left">
                  <p className="importe text-xl font-bold tracking-tight text-tinta sm:text-2xl">{plata(s.totalCosto)}</p>
                  <p className="text-xs text-tinta/60">al costo<span className="hidden sm:inline">, {nombrePeriodo}</span></p>
                </div>
              </div>
              <p className="mt-2 hidden text-sm text-tinta/70 sm:block">
                {s.retiros ? `${cuantos(s.retiros, 'retiro')} · a precio de góndola ${plata(s.totalPrecio)}` : 'Sin retiros'}
              </p>
            </button>
          );
        })}
      </div>

      <Tarjeta relleno={false}>
        <TarjetaCabecera
          titulo={deQuien ? `Retiros de ${nombreLindo(datos.resumen.socios.find((s) => s.socioId === deQuien)?.nombre ?? '')}` : 'Retiros'}
          sub={`${cuantos(datos.resumen.retiros, 'retiro')} ${nombrePeriodo} · ${plata(datos.resumen.totalCosto)} al costo entre todos`}
          accion={visibles.length ? <Boton variante="secundario" tamano="chico" onClick={bajar}>Bajar en Excel</Boton> : undefined}
          className="px-4 pt-4 sm:px-5 sm:pt-5"
        />
        {visibles.length ? (
          <ul className="mt-3 divide-y divide-black/[0.06]">
            {visibles.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setAbierto(r)}
                  className={unir('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-crema-claro sm:px-5', FOCO)}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-tinta">
                      <span className="font-semibold">{nombreLindo(r.socioNombre)}</span>
                      <span className="text-tinta/60"> · {fechaHora(r.creadoEn)}{r.sucursal ? ` · ${r.sucursal}` : ''}</span>
                    </p>
                    <p className={unir('mt-0.5 break-words text-sm text-tinta/70', r.anulado && 'line-through')}>{queSeLlevo(r.items)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={unir('importe text-sm font-semibold text-tinta', r.anulado && 'text-tinta/60 line-through')}>{plata(r.totalCosto)}</p>
                    {r.anulado ? <Etiqueta tono="neutro">Anulado</Etiqueta> : <p className="text-xs text-tinta/60">N.º {r.id}</p>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-5 text-sm text-tinta/60 sm:px-5">No hay retiros {nombrePeriodo}.</p>
        )}
      </Tarjeta>

      {abierto && (
        <Modal
          abierto
          onCerrar={() => setAbierto(null)}
          titulo={`Retiro N.º ${abierto.id} · ${nombreLindo(abierto.socioNombre)}`}
          descripcion={`${fecha(abierto.creadoEn, 'larga')}, ${fechaHora(abierto.creadoEn).split(' ').pop()} · ${abierto.sucursal ?? ''}`}
          ancho="ancho"
          pie={
            <>
              <Boton variante="secundario" onClick={() => setAbierto(null)}>Cerrar</Boton>
              {datos.puedeAnular && !abierto.anulado && (
                <Boton variante="peligro" cargando={anulando} onClick={() => anular(abierto)}>Anular retiro</Boton>
              )}
            </>
          }
        >
          <DetalleRetiro r={abierto} />
        </Modal>
      )}

      {anotando && (
        <AnotarRetiro
          datos={datos}
          sucursales={sucursales}
          onCerrar={() => setAnotando(false)}
          onListo={async (d) => {
            setAnotando(false);
            router.refresh();
            const negativos = Array.isArray(d?.negativos) ? d.negativos : [];
            await avisar({
              titulo: `Listo: retiro N.º ${d.id}`,
              texto:
                `${nombreLindo(d.socio)} · ${plata(Number(d.totalCosto))} al costo. Salió del stock de ${d.sucursal}.` +
                (negativos.length
                  ? ` En el sistema no alcanzaba: ${negativos.map((n) => `${n.nombre} quedó en ${cantidadLegible(Number(n.queda))}`).join(', ')}. Hay que contarlo.`
                  : ''),
            });
          }}
        />
      )}
      {dialogo}
    </div>
  );
}

function DetalleRetiro({ r }: { r: Retiro }) {
  return (
    <div className="space-y-4">
      {r.anulado && (
        <Aviso tono="atencion" titulo="Anulado">
          {r.anuladoPor ? `Lo anuló ${nombreLindo(r.anuladoPor)}` : 'Se anuló'}
          {r.anuladoEn ? ` el ${fechaHora(r.anuladoEn)}` : ''}. Los productos volvieron al stock.
          {r.motivoAnulacion ? <TextoClaro texto={r.motivoAnulacion} className="mt-1" /> : null}
        </Aviso>
      )}
      <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
        {r.items.map((i) => (
          <li key={i.id} className="flex items-start gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm text-tinta">{i.nombre}</p>
              <p className="text-xs text-tinta/60">
                {i.sku ? `${i.sku} · ` : ''}
                {cantidadLegible(i.cantidad)}{i.porPeso ? ' kg' : ''} × {plata(i.costo)}
                {i.precio != null ? ` · góndola ${plata(i.precio)}` : ''}
              </p>
            </div>
            <p className="importe shrink-0 text-sm font-semibold text-tinta">{plata(subtotal(i.cantidad, i.costo))}</p>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between gap-3">
        <p className={ROTULO}>Al costo</p>
        <p className="importe text-xl font-bold text-tinta">{plata(r.totalCosto)}</p>
      </div>
      <p className="text-right text-sm text-tinta/70">A precio de góndola: {plata(r.totalPrecio)}</p>
      {r.nota && <TextoClaro texto={r.nota} rotulo="Nota" />}
      {r.anotadoPor && <p className="text-xs text-tinta/60">Lo anotó {nombreLindo(r.anotadoPor)}.</p>}
    </div>
  );
}

function AnotarRetiro({ datos, sucursales, onCerrar, onListo }: {
  datos: DatosRetiros;
  sucursales: Sucursal[];
  onCerrar: () => void;
  onListo: (d: RetiroAnotado) => void;
}) {
  const [socioId, setSocioId] = useState<string | null>(datos.socios.length === 1 ? datos.socios[0].id : null);
  const [sucursalId, setSucursalId] = useState<string | null>(sucursales.length === 1 ? sucursales[0].id : null);
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const sumar = (e: Encontrado) => {
    setError(null);
    setRenglones((rs) =>
      rs.some((r) => r.productoId === e.productoId)
        ? rs
        : [...rs, { productoId: e.productoId, sku: e.sku, nombre: e.nombre, costo: Number(e.costo ?? 0), precio: e.precio, stock: e.stock, porPeso: !!e.porPeso, cantidad: '1' }],
    );
  };
  const cambiar = (id: string, cantidad: string) => setRenglones((rs) => rs.map((r) => (r.productoId === id ? { ...r, cantidad } : r)));
  const quitar = (id: string) => setRenglones((rs) => rs.filter((r) => r.productoId !== id));

  const totalCosto = renglones.reduce((s, r) => s + subtotal(cantidadEscrita(r.cantidad) ?? 0, r.costo), 0);
  const totalPrecio = renglones.reduce((s, r) => s + subtotal(cantidadEscrita(r.cantidad) ?? 0, r.precio ?? 0), 0);
  const cambiarSucursal = (id: string) => {
    // el stock que se ve es el de la sucursal: al cambiarla se vuelve a buscar
    if (id !== sucursalId) setRenglones([]);
    setSucursalId(id);
  };

  async function guardar() {
    setError(null);
    if (!socioId) return setError('Elegí qué socio se lo llevó');
    if (!sucursalId) return setError('Elegí la sucursal de donde salió');
    if (!renglones.length) return setError('Sumá al menos un producto');
    const malo = renglones.find((r) => cantidadEscrita(r.cantidad) == null);
    if (malo) return setError(`Revisá la cantidad de ${malo.nombre}`);
    setGuardando(true);
    try {
      const res = await fetch('/api/retiros-socios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'anotar',
          socioId,
          sucursalId,
          nota,
          items: renglones.map((r) => ({ productoId: r.productoId, cantidad: cantidadEscrita(r.cantidad) })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setError(String(d?.message ?? 'No se pudo anotar. Probá de nuevo.'));
      onListo(d as RetiroAnotado);
    } catch {
      setError('No hay conexión con el sistema. Probá de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      bloquearCierre={guardando}
      cerrarAlTocarAfuera={false}
      titulo="Anotar un retiro de socio"
      descripcion="Sale del stock y queda a nombre del socio, al costo de hoy."
      ancho="ancho"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
          <Boton onClick={guardar} cargando={guardando} disabled={!renglones.length}>Anotar retiro</Boton>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <p className={ROTULO}>¿Quién se lo lleva?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {datos.socios.map((s) => (
              <Chip key={s.id} activo={socioId === s.id} onClick={() => setSocioId(s.id)}>{nombreLindo(s.nombre)}</Chip>
            ))}
          </div>
        </div>

        <div>
          <p className={ROTULO}>¿De qué sucursal sale?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {sucursales.map((s) => (
              <Chip key={s.id} activo={sucursalId === s.id} onClick={() => cambiarSucursal(s.id)}>{s.nombre.replace(/^Suc\.?\s+/i, '')}</Chip>
            ))}
          </div>
        </div>

        {sucursalId ? (
          <BuscadorProducto
            sucursalId={sucursalId}
            onElegir={sumar}
            etiqueta="¿Qué se lleva?"
            fuente="/api/retiros-socios?recurso=productos"
            conCosto
          />
        ) : (
          <p className="text-sm text-tinta/60">Elegí la sucursal para buscar los productos.</p>
        )}

        {renglones.length > 0 && (
          <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
            {renglones.map((r) => {
              const c = cantidadEscrita(r.cantidad);
              const falta = c != null && r.stock != null && c > r.stock;
              return (
                <li key={r.productoId} className="px-3 py-2.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-tinta">{r.nombre}</p>
                      <p className="text-xs text-tinta/60">
                        {r.sku ? `${r.sku} · ` : ''}costo {r.costo ? plata(r.costo) : 'sin cargar'}{r.porPeso ? ' el kg' : ''}
                      </p>
                    </div>
                    <button type="button" onClick={() => quitar(r.productoId)} className={BOTON_QUITAR} aria-label={`Sacar ${r.nombre}`}>
                      <IconoCerrar className="size-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex items-end gap-3">
                    <div className="w-32">
                    <Campo etiqueta={r.porPeso ? 'Kilos' : 'Cantidad'}>
                      <Entrada
                        value={r.cantidad}
                        onChange={(e) => cambiar(r.productoId, e.target.value)}
                        inputMode="decimal"
                        autoComplete="off"
                        invalido={c == null}
                      />
                    </Campo>
                    </div>
                    <p className="importe ml-auto pb-2.5 text-sm font-semibold text-tinta">{plata(subtotal(c ?? 0, r.costo))}</p>
                  </div>
                  {falta && (
                    <p className="mt-1 text-xs font-medium text-marca-hondo">
                      El sistema tiene {cantidadLegible(r.stock ?? 0)}: se anota igual y queda en {cantidadLegible((r.stock ?? 0) - (c ?? 0))}. Hay que contarlo.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <Campo etiqueta="Nota (si hace falta)">
          <Entrada value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} autoComplete="off" />
        </Campo>

        {renglones.length > 0 && (
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <p className={ROTULO}>Al costo</p>
              <p className="importe text-2xl font-bold text-tinta">{plata(Math.round(totalCosto * 100) / 100)}</p>
            </div>
            <p className="text-right text-sm text-tinta/70">A precio de góndola: {plata(Math.round(totalPrecio * 100) / 100)}</p>
          </div>
        )}

        <Aviso tono="info">
          Mientras el local venda con el Crack, sacalo también ahí. Si no, la próxima carga del Crack vuelve a poner ese stock. El retiro queda anotado igual.
        </Aviso>

        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Modal>
  );
}
