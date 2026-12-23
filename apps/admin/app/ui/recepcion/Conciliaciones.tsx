'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { numero, pesos } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import { agrupar, AGRUPAR, enCualFalta, sePuedeConVarias, type Agrupar, type Tarjeta, type Tablero } from '../../lib/conciliaciones';
import { cantidadEscrita } from '../../lib/rafaga-lector';
import { conUnidad } from '../../lib/recibir';
import { Aviso, Boton, BotonLink, Cargando, Chips, Entrada, Etiqueta, FOCO, Modal, TextoClaro, unir, useConfirmar, Vacio } from '../kit';
import { conciliaciones, cuandoFue, nombrePropio, recepciones } from './datos';
import { EditarRecepcion } from './EditarRecepcion';
import { IconoCaja, IconoCopiar, IconoDeshacer, IconoEditar, IconoPapel, IconoReloj, IconoTilde, IconoUnir, TalonDoble, TiraDeProductos, type EstadoTalon } from './piezas';
import { BuscarProducto, type ProductoCorto } from './Producto';

type SinResolver = Tarjeta['recepciones'][number]['sinResolver'][number];

// CONCILIACIONES (rehecha el 1/12/2026, Leandro: «mejorar 100% la pagina de conciliaciones,
// botones editar seleccionar agrupar, de todo, paquete grafico, cards»). Se concilia en la carga
// de la factura; acá se ve qué falta, qué quedó con diferencias y se puede volver atrás.
// Lo que tiene prueba (el mismo número o la misma foto) se cruza solo. Nada de acá suma stock.

type Estado = Tarjeta['estado'];
const CARRILES: { estado: Estado; titulo: string; texto: string; icono: (p: { className?: string }) => ReactNode; color: string }[] = [
  { estado: 'revisar', titulo: 'Para revisar', texto: 'Algo no coincide o falta decidir', icono: IconoUnir, color: 'text-marca-hondo' },
  { estado: 'espera', titulo: 'En espera', texto: 'Falta la factura', icono: IconoReloj, color: 'text-atencion' },
  { estado: 'lista', titulo: 'Conciliadas', texto: 'De los últimos 45 días', icono: IconoTilde, color: 'text-ok' },
  { estado: 'sin_factura', titulo: 'Sin factura', texto: 'Compras con remito solo', icono: IconoPapel, color: 'text-tinta/70' },
];
const POR_TANDA = 24;

export function Conciliaciones({ alCambiar }: { alCambiar?: () => void }) {
  const [tablero, setTablero] = useState<Tablero | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>('revisar');
  const [orden, setOrden] = useState<Agrupar>('nada');
  const [busca, setBusca] = useState('');
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [cuantas, setCuantas] = useState(POR_TANDA);
  const [editando, setEditando] = useState<string | null>(null);
  const [uniendo, setUniendo] = useState<Tarjeta[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { confirmar, pedirTexto, dialogo } = useConfirmar();

  const cargar = useCallback(async () => {
    try {
      const t = await conciliaciones.pedir<Tablero>({});
      setTablero(t);
      setError(null);
      // lo que ya no está no puede quedar elegido
      setElegidas((x) => x.filter((id) => t.tarjetas.some((y) => y.id === id)));
      return t;
    } catch (e: any) { setError(e.message); return null; }
  }, []);
  // la primera vez se abre donde hay algo para hacer
  useEffect(() => { cargar().then((t) => { if (t && !t.resumen.revisar) setEstado(t.resumen.espera ? 'espera' : t.resumen.lista ? 'lista' : 'sin_factura'); }); }, [cargar]);

  /** Hace algo, avisa y vuelve a pedir la lista. */
  const hacer = useCallback(async (fn: () => Promise<unknown>, listo: string) => {
    setOcupado(true); setError(null); setAviso(null);
    try { await fn(); setAviso(listo); await cargar(); alCambiar?.(); return true; }
    catch (e: any) { setError(e.message); return false; }
    finally { setOcupado(false); }
  }, [cargar, alCambiar]);

  const vistas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (tablero?.tarjetas ?? []).filter((t) => t.estado === estado && (!q || textoDe(t).includes(q)));
  }, [tablero, estado, busca]);
  const grupos = useMemo(() => agrupar(vistas.slice(0, cuantas), orden), [vistas, cuantas, orden]);
  const seleccion = useMemo(() => (tablero?.tarjetas ?? []).filter((t) => elegidas.includes(t.id)), [tablero, elegidas]);
  const puede = sePuedeConVarias(seleccion);

  if (!tablero) return error ? <Aviso tono="error" accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>{error}</Aviso> : <Cargando bloque texto="Buscando lo que falta conciliar…" />;
  const r = tablero.resumen;
  const cuenta: Record<Estado, number> = { revisar: r.revisar, espera: r.espera, lista: r.lista, sin_factura: r.sinFactura };

  const acciones = {
    editar: (id: string) => setEditando(id),
    unir: (t: Tarjeta) => setUniendo([t]),
    esEsta: async (t: Tarjeta, p: Tarjeta['propuestas'][number]) => {
      if (!(await confirmar({
        titulo: `¿Es de ${nombreComprobante(p)}?`,
        texto: p.coincide ? 'Los productos y las cantidades son iguales. Pasa a bodega. El stock no cambia: ya lo sumó esa factura.' : `Hay ${cuantos(p.conDiferencia, 'producto')} con diferencia. Pasa a bodega y queda para revisar. El stock no cambia: ya lo sumó esa factura.`,
        textoConfirmar: 'Sí, es esa', textoCancelar: 'Volver',
      }))) return;
      hacer(() => conciliaciones.hacer({ accion: 'cerrar', recepcionIds: t.recepciones.map((x) => x.id), facturaId: p.id }), 'Quedó conciliada.');
    },
    deshacerRecepcion: async (t: Tarjeta) => {
      const motivo = await pedirTexto({ titulo: `Deshacer la recepción #${t.recepciones[0].numero}`, texto: 'Deja de contar. No cambia el stock, porque recibir no lo suma. Se puede volver a poner desde Recepción.', variante: 'peligro', textoConfirmar: 'Deshacer', textoCancelar: 'Volver', campo: { etiqueta: '¿Por qué?', obligatorio: true } });
      if (motivo) hacer(() => recepciones.hacer({ accion: 'anular', id: t.recepciones[0].id, motivo }), 'Se deshizo la recepción.');
    },
    deshacerCruce: async (t: Tarjeta) => {
      if (!(await confirmar({ titulo: '¿Deshacer este cruce?', texto: `${cuantos(t.recepciones.length, 'recepción', 'recepciones')} vuelve a prebodega y se puede corregir. El stock no cambia: lo sumó la factura, que sigue registrada.`, textoConfirmar: 'Deshacer el cruce', textoCancelar: 'Volver' }))) return;
      hacer(async () => { for (const x of t.recepciones) await conciliaciones.hacer({ accion: 'deshacer', id: x.id }); }, 'Se deshizo el cruce.');
    },
    revisar: async (ts: Tarjeta[]) => {
      const nota = await pedirTexto({ titulo: ts.length === 1 ? 'Dar por revisada' : `Dar por revisadas ${ts.length}`, texto: 'Pasa a Conciliadas con tu nombre. No cambia el stock ni la factura.', textoConfirmar: 'Ya lo revisé', textoCancelar: 'Volver', campo: { etiqueta: '¿Qué se hizo con la diferencia?', obligatorio: true } });
      if (nota && await hacer(() => conciliaciones.hacer({ accion: 'revisar', ids: ts.flatMap((t) => t.recepciones.map((x) => x.id)), nota }), 'Quedó revisado.')) setElegidas([]);
    },
    volverARevisar: (t: Tarjeta) => hacer(() => conciliaciones.hacer({ accion: 'volverARevisar', ids: t.recepciones.map((x) => x.id) }), 'Volvió a Para revisar.'),
    esperarNc: async (t: Tarjeta) => {
      if (!(await confirmar({ titulo: '¿Esperar la nota de crédito?', texto: `La factura no se va a poder pagar hasta que llegue. Faltaron ${pesos(t.cruce?.aReclamar ?? 0)}.`, textoConfirmar: 'Sí, esperarla', textoCancelar: 'Volver' }))) return;
      hacer(() => conciliaciones.hacer({ accion: 'esperarNc', facturaId: t.comprobante!.id }), 'La factura espera su nota de crédito.');
    },
    copiar: async (t: Tarjeta) => {
      try { await navigator.clipboard.writeText(t.reclamo ?? ''); setError(null); setAviso('Se copió el reclamo. No se le mandó a nadie.'); }
      catch { setError('El navegador no dejó copiar el reclamo.'); }
    },
    sinFactura: async (ts: Tarjeta[], si: boolean) => {
      if (si && !(await confirmar({ titulo: ts.length === 1 ? '¿No va a venir factura?' : `¿No va a venir factura de estos ${ts.length}?`, texto: 'Pasa a Sin factura. No cambia el stock. Si un día llega la factura, igual se cruza y no vuelve a sumar.', textoConfirmar: 'No va a venir', textoCancelar: 'Volver' }))) return;
      if (await hacer(() => conciliaciones.hacer({ accion: 'sinFactura', remitoIds: ts.map((t) => t.remito!.id), sinFactura: si }), si ? 'Pasó a Sin factura.' : 'Vuelve a esperar la factura.')) setElegidas([]);
    },
    deshacerIngreso: async (t: Tarjeta) => {
      const x = t.remito!;
      const motivo = await pedirTexto({
        titulo: `Deshacer el ingreso de la orden #${x.orden ?? ''}`,
        texto: `SACA del stock: ${x.items.map((i) => `${numero(i.cantidad, 3)} ${i.nombre}`).join(', ')}. Hacelo sólo si ese ingreso está de más. No se puede volver atrás con un botón.`,
        variante: 'peligro', textoConfirmar: 'Sacarlo del stock', textoCancelar: 'Volver', campo: { etiqueta: '¿Por qué está de más?', obligatorio: true },
      });
      if (!motivo) return;
      let falto: { producto: string; falta: number }[] = [];
      if (await hacer(async () => { falto = (await conciliaciones.hacer<{ falto?: typeof falto }>({ accion: 'deshacerIngreso', remitoId: x.id, motivo })).falto ?? []; }, 'Se sacó del stock.') && falto.length) {
        setError(`No se pudo sacar todo, porque ya se había vendido: ${falto.map((y) => `${y.producto} (${numero(y.falta, 3)})`).join(', ')}.`);
      }
    },
    cruzarRemito: async (t: Tarjeta, remitoId: string) => {
      if (!(await confirmar({ titulo: '¿La mercadería entró con ese remito?', texto: 'La factura y el remito quedan cruzados. No cambia el stock.', textoConfirmar: 'Sí, cruzarlos', textoCancelar: 'Volver' }))) return;
      hacer(async () => {
        const x = await fetch('/api/compras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'conciliar', facturaId: t.comprobante!.id, remitoIds: [remitoId] }) });
        if (!x.ok) throw new Error((await x.json().catch(() => ({})))?.message ?? 'No se pudieron cruzar.');
      }, 'Quedaron cruzados.');
    },
    resolver: (id: string, datos: { sku?: string; descartar?: string; cantidad?: number }) => hacer(() => conciliaciones.hacer({ accion: 'resolver', id, ...datos }), 'Quedó resuelto.'),
    esProducto: async (x: SinResolver, p: ProductoCorto) => {
      // dos hormas no son dos kilos: si la unidad no es la misma, la cantidad la pone una persona
      if (x.cantidad === 0 || (x.unidad === 'kg') === !!p.porKilo) { acciones.resolver(x.id, { sku: p.sku }); return; }
      const escrita = await pedirTexto({
        titulo: p.nombre, texto: `Se contaron ${numero(x.cantidad, 3)} ${x.unidad === 'kg' ? 'kilos' : 'unidades'} y este producto se lleva por ${p.porKilo ? 'kilo' : 'unidad'}.`,
        textoConfirmar: 'Es esta cantidad', textoCancelar: 'Volver', campo: { etiqueta: p.porKilo ? '¿Cuántos kilos llegaron?' : '¿Cuántas unidades llegaron?', obligatorio: true },
      });
      if (escrita == null) return;
      const cantidad = cantidadEscrita(escrita);
      if (cantidad == null) { setError(`«${escrita}» no es una cantidad. Volvé a elegir el producto y escribí sólo el número.`); return; }
      acciones.resolver(x.id, { sku: p.sku, cantidad });
    },
    descartar: async (id: string, que: string) => {
      const motivo = await pedirTexto({ titulo: `Descartar «${que}»`, texto: 'Deja de contar en la comparación.', textoConfirmar: 'Descartar', textoCancelar: 'Volver', campo: { etiqueta: '¿Por qué?', obligatorio: true } });
      if (motivo) acciones.resolver(id, { descartar: motivo });
    },
  };

  return (
    <section id="conciliaciones" aria-labelledby="titulo-conciliaciones" className="@container space-y-4">
      {dialogo}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="titulo-conciliaciones" className="text-lg font-semibold text-tinta">Conciliaciones</h2>
          <p className="text-sm text-tinta/70">Se concilia al cargar la factura: ahí pasa de prebodega a bodega. Acá ves qué falta y qué no coincidió.</p>
        </div>
        <BotonLink href="/compras?foto=1">Cargar una factura</BotonLink>
      </div>

      {/* los cuatro carriles: cada número es un filtro */}
      <div role="group" aria-label="Estado" className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {CARRILES.map(({ estado: e, titulo, texto, icono: Icono, color }) => (
          <button key={e} type="button" aria-pressed={estado === e} onClick={() => { setEstado(e); setCuantas(POR_TANDA); }}
            className={unir('min-w-0 rounded-2xl border-2 bg-white p-3 text-left shadow-tarjeta transition-colors sm:p-4', estado === e ? 'border-tinta' : 'border-transparent hover:border-black/15', FOCO)}>
            <span className={unir('flex items-center justify-between gap-2', color)}><span className="importe text-2xl font-semibold">{cuenta[e]}</span><Icono className="size-5 shrink-0" /></span>
            <span className="mt-1 block text-sm font-semibold text-tinta">{titulo}</span>
            <span className="block text-xs text-tinta/60">{texto}</span>
          </button>
        ))}
      </div>
      {estado === 'revisar' && r.aReclamar > 0 && <Aviso tono="atencion">Entre todas cobraron {pesos(r.aReclamar)} por mercadería que no llegó.</Aviso>}
      {estado === 'lista' && r.solas > 0 && <p className="text-sm text-tinta/70">{cuantos(r.solas, 'se concilió sola', 'se conciliaron solas')}, sin ninguna diferencia.</p>}
      {estado === 'sin_factura' && cuenta.sin_factura > 0 && <Aviso tono="neutro">Ya sumaron al stock con su remito: se cargaron con «Sumar mercadería por remito», son de proveedores que nunca tuvieron una factura cargada, o alguien marcó que no va a venir. Si llega una factura, se cruza igual.</Aviso>}

      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @3xl:items-center">
        <Entrada type="search" value={busca} onChange={(e) => { setBusca(e.target.value); setCuantas(POR_TANDA); }} aria-label="Buscar proveedor, número o producto" placeholder="Proveedor, número o producto" />
        <div className="flex min-w-0 flex-wrap items-center gap-2 @3xl:justify-end">
          <span className="text-sm text-tinta/70">Agrupar</span>
          <Chips<Agrupar> etiquetaAccesible="Agrupar por" valor={orden} onCambiar={setOrden} opciones={AGRUPAR} desplazable />
        </div>
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}
      {aviso && <div role="status"><Aviso tono="ok">{aviso}</Aviso></div>}

      {vistas.length > 0 && (
        <div className={unir('flex flex-wrap items-center gap-2', elegidas.length > 0 && 'sticky top-(--alto-barra-movil) z-barra rounded-2xl border border-black/10 bg-white p-3 shadow-flotante lg:top-2')}>
          {elegidas.length > 0 ? (
            <>
              <span className="mr-1 text-sm font-semibold text-tinta">{cuantos(elegidas.length, 'elegida')}</span>
              {puede.unir && <Boton tamano="chico" onClick={() => setUniendo(seleccion)} icono={<IconoUnir className="size-4" />}>{seleccion.length > 1 ? 'Juntar en una factura' : 'Elegir su factura'}</Boton>}
              {puede.revisar && <Boton tamano="chico" onClick={() => acciones.revisar(seleccion)} cargando={ocupado}>Dar por revisadas</Boton>}
              {puede.sinFactura && <Boton tamano="chico" onClick={() => acciones.sinFactura(seleccion, true)} cargando={ocupado}>No va a venir factura</Boton>}
              {puede.esperar && <Boton tamano="chico" onClick={() => acciones.sinFactura(seleccion, false)} cargando={ocupado}>Volver a esperar la factura</Boton>}
              {puede.porque && <span className="text-sm text-tinta/70">{puede.porque}</span>}
              <Boton tamano="chico" variante="fantasma" className="ml-auto" onClick={() => setElegidas([])}>Soltar</Boton>
            </>
          ) : (
            <Boton tamano="chico" variante="fantasma" onClick={() => setElegidas(vistas.slice(0, cuantas).map((t) => t.id))}>Elegir {vistas.length > cuantas ? `las ${cuantas} que se ven` : 'todas'}</Boton>
          )}
        </div>
      )}

      {vistas.length === 0 && (
        <Vacio titulo={busca ? 'No hay nada con esa búsqueda' : estado === 'revisar' ? 'No hay nada para revisar' : estado === 'espera' ? 'No hay nada en espera' : estado === 'lista' ? 'Todavía no hay conciliaciones' : 'No hay compras sin factura'}
          texto={busca ? enCualFalta(tablero.tarjetas.filter((t) => textoDe(t).includes(busca.trim().toLowerCase())), estado) : estado === 'lista' ? 'Aparecen cuando se carga la factura de algo que se recibió.' : undefined} />
      )}

      {grupos.map((g) => (
        <div key={g.clave} className="space-y-3">
          {g.titulo && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2">
              <h3 className="min-w-0 break-words text-base font-semibold text-tinta">{g.titulo} <span className="font-normal text-tinta/60">({g.tarjetas.length})</span></h3>
              <Boton tamano="chico" variante="fantasma" onClick={() => {
                const ids = g.tarjetas.map((t) => t.id);
                setElegidas((x) => (ids.every((id) => x.includes(id)) ? x.filter((id) => !ids.includes(id)) : [...new Set([...x, ...ids])]));
              }}>{g.tarjetas.every((t) => elegidas.includes(t.id)) ? 'Soltar el grupo' : 'Elegir el grupo'}</Boton>
            </div>
          )}
          <div className="grid items-start gap-4 @4xl:grid-cols-2">
            {g.tarjetas.map((t) => (
              <TarjetaConciliacion key={t.id} t={t} elegida={elegidas.includes(t.id)} ocupado={ocupado} acciones={acciones}
                alElegir={(si) => setElegidas((x) => (si ? [...x, t.id] : x.filter((id) => id !== t.id)))} />
            ))}
          </div>
        </div>
      ))}
      {vistas.length > cuantas && <div className="text-center"><Boton variante="secundario" onClick={() => setCuantas((n) => n + POR_TANDA)}>Ver más (quedan {vistas.length - cuantas})</Boton></div>}

      {editando && <EditarRecepcion id={editando} alCerrar={() => setEditando(null)} alGuardar={() => { setEditando(null); hacer(async () => {}, 'Se guardaron los cambios.'); }} />}
      {uniendo && <ElegirComprobante tarjetas={uniendo} alCerrar={() => setUniendo(null)}
        alUnir={async (c) => {
          if (await hacer(() => conciliaciones.hacer({ accion: 'cerrar', recepcionIds: uniendo.flatMap((t) => t.recepciones.map((x) => x.id)), facturaId: c.id }), uniendo.length > 1 ? 'Quedaron juntas y conciliadas.' : 'Quedó conciliada.')) {
            setUniendo(null); setElegidas([]);
          }
        }} ocupado={ocupado} error={error} />}
    </section>
  );
}

/* ---------------------------------------------------------------- la tarjeta */

type Acciones = {
  editar: (id: string) => void; unir: (t: Tarjeta) => void; esEsta: (t: Tarjeta, p: Tarjeta['propuestas'][number]) => void;
  deshacerRecepcion: (t: Tarjeta) => void; deshacerCruce: (t: Tarjeta) => void; revisar: (ts: Tarjeta[]) => void; volverARevisar: (t: Tarjeta) => void;
  esperarNc: (t: Tarjeta) => void; copiar: (t: Tarjeta) => void; sinFactura: (ts: Tarjeta[], si: boolean) => void; deshacerIngreso: (t: Tarjeta) => void;
  cruzarRemito: (t: Tarjeta, remitoId: string) => void; esProducto: (x: SinResolver, p: ProductoCorto) => void; descartar: (id: string, que: string) => void;
};

function TarjetaConciliacion({ t, elegida, ocupado, acciones: a, alElegir }: { t: Tarjeta; elegida: boolean; ocupado: boolean; acciones: Acciones; alElegir: (si: boolean) => void }) {
  const [abierta, setAbierta] = useState(false);
  const sinResolver = t.recepciones.flatMap((x) => x.sinResolver);
  const distintos = (t.cruce?.renglones ?? []).filter((x) => x.tipo !== 'igual');
  const productos = t.recepciones.flatMap((x) => x.items);
  const foto = t.recepciones.find((x) => x.lecturaId && x.tieneFoto);
  const talon: EstadoTalon = t.clase === 'cruce' ? (distintos.length || sinResolver.length ? 'diferencia' : 'unido') : t.propuestas.length ? 'propuesta' : 'espera';
  // la factura ya se cargó: ofrecer cargarla otra vez llevaría a sumar una vez más
  const yaFacturada = t.alertas.some((x) => x.tipo === 'factura');
  const hayDetalle = t.clase === 'cruce' ? (t.cruce?.renglones.length ?? 0) > 0 : t.clase === 'remito' ? (t.remito?.items.length ?? 0) > 0 : productos.length > 0;

  return (
    <article className={unir('min-w-0 space-y-3 rounded-2xl border-2 bg-white p-4 shadow-tarjeta transition-colors', elegida ? 'border-tinta' : 'border-transparent')}>
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={elegida} onChange={(e) => alElegir(e.target.checked)} aria-label={`Elegir ${t.proveedor?.nombre ?? 'proveedor'}, ${numeroDe(t)}`} className="mt-0.5 size-5 shrink-0 accent-tinta" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-base font-semibold text-tinta">{t.proveedor?.nombre ?? 'Proveedor'}</p>
          <p className="text-xs text-tinta/60">{[t.sucursal?.nombre, cuandoFue(t.fecha)].filter(Boolean).join(', ')}</p>
        </div>
        <QueTiene t={t} distintos={distintos.length} sinResolver={sinResolver.length} />
      </div>

      <TalonDoble
        estado={talon} sello={talon === 'diferencia' ? String(distintos.length + sinResolver.length) : undefined}
        llego={t.recepciones.length ? (
          <Mitad icono={<IconoCaja className="size-5" />} rotulo={t.clase === 'recepcion' ? 'En prebodega' : t.recepciones.length > 1 ? `Llegó en ${t.recepciones.length} entregas` : 'Llegó'}>
            {t.recepciones.map((x) => (
              <div key={x.id} className="mt-1 first:mt-0">
                <p className="break-words text-sm font-semibold text-tinta">Recepción #{x.numero}</p>
                <p className="break-words text-xs text-tinta/70">Remito o factura {x.comprobante}</p>
                <p className="text-xs text-tinta/60">{x.quien ? nombrePropio(x.quien) : 'Sin nombre'}, {cuantos(x.items.length + x.sinResolver.length, 'producto')}</p>
              </div>
            ))}
          </Mitad>
        ) : t.remito ? (
          <Mitad icono={<IconoCaja className="size-5" />} rotulo="Ya sumó al stock">
            <p className="break-words text-sm font-semibold text-tinta">Remito {t.remito.numero ?? 'sin número'}</p>
            <p className="text-xs text-tinta/70">{t.remito.orden ? `Orden #${t.remito.orden}, ` : ''}{cuantos(t.remito.items.length, 'producto')}</p>
            <p className="text-xs text-tinta/60">{t.remito.quien ? nombrePropio(t.remito.quien) : 'Sin nombre'}{t.remito.sinPrecio ? ', entró sin precio' : `, ${pesos(t.remito.total)}`}</p>
            {t.remito.pago && <p className="text-xs text-tinta/70">{t.remito.pago.texto}{t.remito.pago.forma !== 'produccion_propia' && <>: <span className="importe">{pesos(t.remito.pago.monto, { decimales: true })}</span></>}</p>}
          </Mitad>
        ) : <p className="rounded-lg border border-dashed border-black/20 px-3 py-3 text-center text-sm text-tinta/60">Falta el remito con el que entró la mercadería</p>}
        comprobante={t.comprobante ? (
          <Mitad icono={<IconoPapel className="size-5" />} rotulo="Factura">
            <p className="break-words text-sm font-semibold text-tinta">{t.comprobante.letra ? `${t.comprobante.letra} ` : ''}{t.comprobante.numero ?? 'sin número'}</p>
            {t.comprobante.monto != null && <p className="importe text-xs text-tinta/70">{pesos(t.comprobante.monto)}</p>}
            {t.comprobante.esperaNc && <Etiqueta tono="atencion" className="mt-1">Espera nota de crédito</Etiqueta>}
            {t.comoSeCruzo && <p className="text-xs text-tinta/60">{t.comoSeCruzo === 'numero' ? 'Se cruzó sola: el mismo número' : t.comoSeCruzo === 'foto' ? 'Se cruzó sola: la misma foto' : 'La eligió una persona'}</p>}
          </Mitad>
        ) : null}
        vacio={yaFacturada ? 'La factura ya está cargada: mirá el aviso' : t.estado === 'sin_factura' ? 'No espera factura' : t.propuestas.length ? 'Falta confirmar cuál es' : 'Falta cargar la factura'}
      />

      {t.cruce && <TiraDeProductos tramos={[
        ...t.cruce.renglones.map((x) => ({ clave: x.productoId, tipo: x.tipo === 'igual' ? 'igual' as const : x.diferencia < 0 ? (sinResolver.length ? 'duda' as const : 'falta' as const) : 'sobra' as const, titulo: `${x.nombre}: llegaron ${numero(x.recibido, 3)} y cobraron ${numero(x.comprobante, 3)}` })),
        ...sinResolver.map((x) => ({ clave: x.id, tipo: 'duda' as const, titulo: `${x.descripcion}: sin reconocer` })),
      ]} />}

      {t.alertas.map((x) => (
        <Aviso key={x.texto} tono="error" titulo={x.tipo === 'factura' ? 'La factura puede haberlo sumado otra vez' : 'Este número está repetido'}>
          <p>{x.texto}</p>
          {x.repetidos.length > 0 && <ul className="mt-1">{x.repetidos.map((y) => <li key={y.nombre}>{numero(y.cantidad, 3)} {y.nombre}</li>)}</ul>}
          {x.con.map((y) => <p key={`${y.orden}-${y.creadoEn}`} className="mt-1">La otra: orden #{y.orden ?? 'sin número'}, {cuandoFue(y.creadoEn)}, con {cuantos(y.productos, 'producto')}.</p>)}
        </Aviso>
      ))}

      {t.cruce && t.cruce.aReclamar > 0 && !t.revisada && (
        <p className="flex items-baseline justify-between gap-3 rounded-xl bg-marca-suave px-3 py-2 text-sm text-marca-hondo"><span>Cobraron y no llegó</span><b className="importe text-base font-semibold">{pesos(t.cruce.aReclamar)}</b></p>
      )}

      {t.propuestas.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-tinta">{t.propuestas.length === 1 ? 'Puede ser ésta:' : 'Puede ser una de éstas:'}</p>
          {t.propuestas.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-crema-claro px-3 py-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-tinta">{nombreComprobante(p)}</p>
                <p className="text-xs text-tinta/70">Se cargó {cuandoFue(p.creadoEn)}</p>
                <p className="text-xs text-tinta/70">{p.coincide ? 'Los mismos productos y cantidades' : `${cuantos(p.conDiferencia, 'producto')} con diferencia, de ${p.productos}`}</p>
              </div>
              <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => a.esEsta(t, p)}>Es ésta</Boton>
            </div>
          ))}
        </div>
      )}

      {sinResolver.map((x) => (
        <div key={x.id} className="space-y-2 rounded-xl bg-atencion-suave px-3 py-2.5">
          <p className="break-words text-sm text-tinta">Llegaron {conUnidad(x.cantidad, x.unidad)} de <b className="font-semibold">{x.descripcion}</b>. ¿Qué producto es?</p>
          <BuscarProducto etiqueta={`Qué producto es ${x.descripcion}`} alElegir={(p) => a.esProducto(x, p)} />
          <Boton tamano="chico" variante="fantasma" disabled={ocupado} onClick={() => a.descartar(x.id, x.descripcion)}>No es mercadería</Boton>
        </div>
      ))}

      {t.remitosPosibles && (t.remitosPosibles.length ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-tinta">¿Con cuál de estos remitos entró?</p>
          {t.remitosPosibles.slice(0, 6).map((x) => (
            <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta">
              <span className="min-w-0 break-words">Remito {x.numero ?? 'sin número'}, {cuandoFue(x.creadoEn)}</span>
              <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => a.cruzarRemito(t, x.id)}>Es ése</Boton>
            </div>
          ))}
        </div>
      ) : <p className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta/70">No hay ningún remito de este proveedor esperando factura. Fijate en la factura si la mercadería entró.</p>)}

      {t.revisada && (
        <div className="rounded-xl bg-crema-claro px-3 py-2 text-sm text-tinta">
          <p className="text-xs text-tinta/60">Revisó {t.revisada.quien ? nombrePropio(t.revisada.quien) : 'alguien'}, {cuandoFue(t.revisada.en)}</p>
          <TextoClaro texto={t.revisada.nota} />
        </div>
      )}

      {abierta && (
        <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
          {t.clase === 'cruce' ? t.cruce!.renglones.map((x) => (
            <li key={x.productoId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="break-words text-sm text-tinta">{x.nombre}</p>
                {x.importe != null && !(sinResolver.length && x.diferencia < 0) && <p className={unir('importe text-xs font-medium', x.importe < 0 ? 'text-marca-hondo' : 'text-atencion')}>{x.importe < 0 ? `Cobraron ${pesos(-x.importe)} de más` : `Vale ${pesos(x.importe)}`}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-4 text-right text-sm">
                <div><dt className="text-xs text-tinta/60">Llegó</dt><dd className="importe font-semibold text-tinta">{numero(x.recibido, 3)}</dd></div>
                <div><dt className="text-xs text-tinta/60">Cobran</dt><dd className={unir('importe font-semibold', x.tipo === 'igual' ? 'text-ok' : x.diferencia < 0 ? 'text-marca-hondo' : 'text-atencion')}>{numero(x.comprobante, 3)}</dd></div>
              </dl>
            </li>
          )) : (t.remito?.items ?? productos).map((x, k) => (
            <li key={`${x.sku ?? 'p'}-${k}`} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm text-tinta">
              <span className="min-w-0 break-words">{x.nombre}</span><span className="importe shrink-0 font-semibold">{numero(x.cantidad, 3)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2 border-t border-black/[0.06] pt-3 empty:hidden">
        {t.clase === 'recepcion' && <>
          {/* con la foto de quien recibió: no hay que sacarla ni leerla de nuevo */}
          <BotonLink tamano="chico" variante={t.propuestas.length ? 'secundario' : 'primario'} href={foto ? `/compras?lectura=${foto.lecturaId}` : '/compras?foto=1'}>{foto ? 'Cargar la factura con su foto' : 'Cargar la factura'}</BotonLink>
          <Boton tamano="chico" variante="secundario" onClick={() => a.unir(t)} icono={<IconoUnir className="size-4" />}>Ya está cargada</Boton>
          <Boton tamano="chico" variante="secundario" onClick={() => a.editar(t.recepciones[0].id)} icono={<IconoEditar className="size-4" />}>Editar</Boton>
        </>}
        {t.clase === 'cruce' && t.estado === 'revisar' && <Boton tamano="chico" disabled={ocupado} onClick={() => a.revisar([t])}>Ya lo revisé</Boton>}
        {t.clase === 'cruce' && t.reclamo && <Boton tamano="chico" variante="secundario" onClick={() => a.copiar(t)} icono={<IconoCopiar className="size-4" />}>Copiar el reclamo</Boton>}
        {t.clase === 'cruce' && !sinResolver.length && (t.cruce?.aReclamar ?? 0) > 0 && t.comprobante?.esperaNc === false && t.comprobante.estadoPago === 'pendiente' && (
          <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => a.esperarNc(t)}>Esperar nota de crédito</Boton>
        )}
        {t.clase === 'cruce' && t.revisada && <Boton tamano="chico" variante="fantasma" disabled={ocupado} onClick={() => a.volverARevisar(t)}>Volver a revisar</Boton>}
        {t.clase === 'remito' && t.estado !== 'sin_factura' && !yaFacturada && <BotonLink tamano="chico" variante="secundario" href="/compras?foto=1">Cargar la factura</BotonLink>}
        {t.clase === 'remito' && t.estado === 'espera' && !t.remito!.sinPrecio && <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => a.sinFactura([t], true)}>No va a venir factura</Boton>}
        {t.clase === 'remito' && t.remito!.marcadoSinFactura && !t.remito!.porRemito && <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => a.sinFactura([t], false)}>Volver a esperar la factura</Boton>}
        {t.clase === 'remito' && t.remito!.tieneFoto && <Boton tamano="chico" variante="fantasma" onClick={() => verFotoRemito(t.remito!.id)}>Ver la foto del remito</Boton>}
        {hayDetalle && <Boton tamano="chico" variante="fantasma" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>{abierta ? 'Cerrar los productos' : 'Ver los productos'}</Boton>}
        {t.clase === 'recepcion' && <Boton tamano="chico" variante="fantasma" disabled={ocupado} onClick={() => a.deshacerRecepcion(t)} icono={<IconoDeshacer className="size-4" />}>Deshacer</Boton>}
        {t.clase === 'cruce' && <Boton tamano="chico" variante="fantasma" disabled={ocupado} onClick={() => a.deshacerCruce(t)} icono={<IconoDeshacer className="size-4" />}>Deshacer el cruce</Boton>}
        {t.clase === 'remito' && t.remito!.sinPrecio && <Boton tamano="chico" variante="peligro" disabled={ocupado} onClick={() => a.deshacerIngreso(t)} icono={<IconoDeshacer className="size-4" />}>Deshacer este ingreso</Boton>}
      </div>
    </article>
  );
}

// la foto del remito (Sumar mercadería por remito): un enlace que vence en una hora
async function verFotoRemito(id: string) {
  const r = await fetch(`/api/sumar-por-remito?recurso=foto&id=${encodeURIComponent(id)}`, { cache: 'no-store' }).catch(() => null);
  const d = await r?.json().catch(() => null);
  if (d?.url) window.open(d.url, '_blank', 'noopener');
}

function QueTiene({ t, distintos, sinResolver }: { t: Tarjeta; distintos: number; sinResolver: number }) {
  const [tono, texto] = t.alertas.length ? ['error', 'Puede sobrar stock'] as const
    : t.estado === 'lista' ? ['ok', t.revisada ? 'Revisada' : 'Coincide todo'] as const
      : t.estado === 'sin_factura' ? ['neutro', t.remito?.porRemito ? (t.remito.pago?.forma === 'a_pagar' ? 'Por remito, a pagar' : t.remito.pago?.forma === 'produccion_propia' ? 'Producción propia' : 'Por remito, pagado') : t.remito?.marcadoSinFactura ? 'No va a venir' : 'Nunca facturó'] as const
        : t.clase === 'factura' ? ['atencion', 'Falta cruzarla'] as const
          : sinResolver ? ['atencion', 'Sin reconocer'] as const
            : distintos ? ['atencion', cuantos(distintos, 'diferencia')] as const
              : t.propuestas.length ? ['neutro', 'Para confirmar'] as const : ['atencion', t.clase === 'recepcion' ? 'En prebodega' : 'Espera la factura'] as const;
  return <Etiqueta tono={tono} punto className="shrink-0">{texto}</Etiqueta>;
}

function Mitad({ icono, rotulo, children }: { icono: ReactNode; rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0 text-tinta/60">{icono}</span>
      <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">{rotulo}</p>{children}</div>
    </div>
  );
}

const nombreComprobante = (c: { tipo: string; letra?: string | null; numero: string | null }) =>
  `${c.tipo === 'remito' ? 'Remito' : 'Factura'}${c.letra ? ` ${c.letra}` : ''} ${c.numero ?? 'sin número'}`;
const numeroDe = (t: Tarjeta) => t.comprobante?.numero ?? t.remito?.numero ?? t.recepciones[0]?.comprobante ?? 'sin número';
const textoDe = (t: Tarjeta) => [
  t.proveedor?.nombre, t.comprobante?.numero, t.remito?.numero, t.remito?.orden, t.sucursal?.nombre,
  ...t.recepciones.flatMap((x) => [x.numero, x.comprobante, x.quien, ...x.items.map((i) => i.nombre), ...x.sinResolver.map((s) => s.descripcion)]),
  ...(t.remito?.items ?? []).map((i) => i.nombre),
].filter((x) => x != null && x !== '').join(' ').toLowerCase();

/* ---------------------------------------------------------------- elegir el comprobante */

type Comprobante = { tipo: 'factura' | 'remito'; id: string; numero: string | null; letra: string | null; creadoEn: string; monto: number | null; renglones: number };

/** Una o varias entregas contra un comprobante ya cargado: primero se ve cómo quedaría. */
function ElegirComprobante({ tarjetas, alCerrar, alUnir, ocupado, error: errorAfuera }: {
  tarjetas: Tarjeta[]; alCerrar: () => void; alUnir: (c: Comprobante) => void; ocupado: boolean; error: string | null;
}) {
  const [lista, setLista] = useState<Comprobante[] | null>(null);
  const [elegido, setElegido] = useState<Comprobante | null>(null);
  const [vista, setVista] = useState<{ cruce: NonNullable<Tarjeta['cruce']>; sinResolver: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const proveedorId = tarjetas[0].proveedor?.id ?? '';
  const ids = tarjetas.flatMap((t) => t.recepciones.map((x) => x.id)).join(',');
  useEffect(() => {
    let vivo = true;
    conciliaciones.pedir<Comprobante[]>({ proveedorId }).then((x) => vivo && setLista(x)).catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [proveedorId]);
  useEffect(() => {
    if (!elegido) return;
    let vivo = true;
    setVista(null); setError(null);
    conciliaciones.pedir<{ cruce: NonNullable<Tarjeta['cruce']>; sinResolver: number }>({ recepciones: ids, id: elegido.id })
      .then((x) => vivo && setVista(x)).catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [elegido, ids]);

  return (
    <Modal abierto onCerrar={alCerrar} ancho="ancho" bloquearCierre={ocupado}
      titulo={tarjetas.length > 1 ? `Juntar ${tarjetas.length} entregas en una factura` : 'Elegir la factura'} descripcion={tarjetas[0].proveedor?.nombre}
      pie={<>
        <Boton variante="secundario" onClick={elegido ? () => { setElegido(null); setError(null); } : alCerrar} disabled={ocupado}>{elegido ? 'Elegir otra' : 'Volver'}</Boton>
        {elegido && <Boton onClick={() => alUnir(elegido)} disabled={!vista} cargando={ocupado}>{vista && !vista.cruce.coincide ? 'Conciliar con diferencias' : 'Conciliar'}</Boton>}
      </>}>
      {(error || errorAfuera) && <Aviso tono="error" className="mb-3">{error ?? errorAfuera}</Aviso>}
      {!elegido ? (
        !lista ? (!error && <Cargando bloque />) : lista.length === 0
          ? <Vacio titulo="No hay facturas cargadas de este proveedor" texto="Cargá la factura: esta entrega se concilia ahí mismo." accion={<BotonLink href="/compras?foto=1">Cargar la factura</BotonLink>} />
          : (
            <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
              {lista.map((c) => (
                <li key={`${c.tipo}-${c.id}`}>
                  <button type="button" onClick={() => setElegido(c)} className={unir('flex min-h-14 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-crema-claro', FOCO)}>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-semibold text-tinta">{nombreComprobante(c)}</span>
                      <span className="block text-xs text-tinta/60">Se cargó {cuandoFue(c.creadoEn)}, {cuantos(c.renglones, 'renglón', 'renglones')}</span>
                    </span>
                    {c.monto != null && <span className="importe shrink-0 text-sm text-tinta">{pesos(c.monto)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )
      ) : !vista ? (!error && <Cargando bloque texto="Comparando…" />) : (
        <div className="space-y-3">
          <p className="text-base font-semibold text-tinta">{nombreComprobante(elegido)}</p>
          <Aviso tono={vista.cruce.coincide && !vista.sinResolver ? 'ok' : 'atencion'} titulo={vista.cruce.coincide && !vista.sinResolver ? 'Coincide todo' : `Así quedaría, con ${cuantos(vista.cruce.conDiferencia, 'diferencia')}`}>
            <p>{cuantos(vista.cruce.iguales, 'producto')} con la misma cantidad.</p>
            {vista.sinResolver > 0 && <p>{cuantos(vista.sinResolver, 'producto')} sin reconocer.</p>}
            {vista.cruce.aReclamar > 0 && <p>Cobraron {pesos(vista.cruce.aReclamar)} que no llegó.</p>}
            <p>Pasa a bodega. El stock no cambia: ya lo sumó esa factura.</p>
          </Aviso>
          <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
            {vista.cruce.renglones.map((x) => (
              <li key={x.productoId} className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 break-words text-tinta">{x.nombre}</span>
                <span className="text-right"><span className="block text-xs text-tinta/60">Llegó</span><b className="importe font-semibold text-tinta">{numero(x.recibido, 3)}</b></span>
                <span className="text-right"><span className="block text-xs text-tinta/60">Cobran</span><b className={unir('importe font-semibold', x.tipo === 'igual' ? 'text-ok' : x.diferencia < 0 ? 'text-marca-hondo' : 'text-atencion')}>{numero(x.comprobante, 3)}</b></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
