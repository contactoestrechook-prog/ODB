'use client';

// EL TABLERO DE FIAMBRERÍA (Leandro, 23/12/2026: «tiene que ser como mc donalds, quiero algo superador
// con el proceso de preparación»). Tres columnas y un toque por paso:
//   Para hacer → «Empezar» → Preparando → «Listo» → Listos para entregar → «Entregado».
// Arriba, cuánto hay que hacer de cada cosa sumando los pedidos. Lo de otro día va abajo, sin reloj ni
// rojo, y lo que era para un día que ya pasó, aparte. Qué va en cada parte: lib/cocina.ts.
// Sin cámara ni códigos: una picada se arma mirando la comanda. Lo que se sale de lo común (falta algo,
// preguntarle a la caja, no lo puedo armar) sigue en la pantalla del armado, con «Falta algo o tengo una duda».

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Aviso, Boton, Cargando, Confirmar, FOCO, TextoClaro, unir } from '../kit';
import { ArmadoPantalla, type PedidoArmado } from '../ArmadoPantalla';
import { cantidadLegible, haceCuanto } from '../../lib/pedidos';
import { conVistos, guardarVistos, leerVistos, yaVisto } from '../../lib/armado-visto';
import { sonarRafaga } from '../../lib/usar-alarma';
import { enOrden, minutosEsperando, mostrarEnElTablero, parteDe, totales } from '../../lib/cocina';
import { api, nombrePropio, useAhora, type PedidoArmar } from './comun';
import { ParaOtroDia } from './ParaOtroDia';
import type { ParaEntregar } from './ParaEntregar';

type Pedido = PedidoArmar & Pick<PedidoArmado, 'cambios'>;
/** Lo que tomó fiambrería con «Lo preparo» y no me asignó la caja: sólo lo de fiambrería (29/12/2026). */
type Tomado = Pick<PedidoArmar, 'id' | 'codigo' | 'canal' | 'cliente' | 'notas' | 'asignadoEn' | 'ficha' | 'entregaFecha' | 'entregaFranja' | 'empezadoEn'> & {
  items: { productoId: string; nombre: string; cantidad: number; porPeso: boolean; enCarro: number }[];
  otros: number; listaEn: string | null; armaNombre: string | null; tomoNombre: string | null;
};
const cuanto = (i: Tomado['items'][number]) => (!i.porPeso ? cantidadLegible(i.cantidad) : i.cantidad < 1 ? `${Math.round(i.cantidad * 1000)} g` : `${cantidadLegible(i.cantidad)} kg`);
type Hecho = { id: string; texto: string };
const CADA_MS = 8000;
/** «Patricia o Florencia»: la «o» y la «y» del medio, en minúscula. */
const nombre = (q: string) => nombrePropio(q).replace(/ ([OY]) /g, (x) => x.toLowerCase());
const quienDe = (p: Pick<Pedido, 'ficha' | 'cliente'>) => {
  const q = p.ficha?.quien && p.ficha.quien !== 'sin nombre' ? p.ficha.quien : p.cliente;
  return q ? nombre(q) : 'Sin nombre';
};
const esperaAlCliente = (p: Pedido) => (p.cambios ?? []).some((c) => ['propuesto', 'en_cola', 'preguntado'].includes(c.estado));
/** «Jueves 31/12» → quiénes, en el orden en que se entregan. */
const porDia = (lista: Pick<Pedido, 'ficha' | 'cliente' | 'entregaFecha'>[]): [string, string[]][] => {
  const dias = new Map<string, string[]>();
  for (const p of [...lista].sort((a, b) => String(a.entregaFecha ?? '').localeCompare(String(b.entregaFecha ?? '')))) {
    const d = String(p.entregaFecha ?? '').slice(0, 10);
    dias.set(d, [...(dias.get(d) ?? []), quienDe(p)]);
  }
  return [...dias].map(([d, q]) => {
    const dia = new Date(`${d}T12:00:00-03:00`).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' });
    return [`${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`, q];
  });
};
const minutos = (n: number) => (n < 1 ? 'recién' : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${n % 60 ? `${n % 60} min` : ''}`.trim());

export function CocinaFiambreria({ miId, listos, recargarListos, onCuenta, irAProduccion }: {
  miId: string | null; listos: ParaEntregar[] | null; recargarListos: () => Promise<void>;
  onCuenta: (n: number) => void; irAProduccion: () => void;
}) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [tomados, setTomados] = useState<Tomado[]>([]);
  const [errorTomados, setErrorTomados] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [hecho, setHecho] = useState<Hecho | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [sacados, setSacados] = useState<string[]>([]);
  const [entregando, setEntregando] = useState<ParaEntregar | null>(null);
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const ahora = useAhora();
  const tomadosRef = useRef<Tomado[]>([]);
  const enMano = useRef(false);
  const sonados = useRef(new Set<string>());
  const terminados = useRef(new Set<string>());
  const antes = useRef<Map<string, string> | null>(null);

  const cargar = useCallback(async () => {
    try {
      const [d, t] = await Promise.all([
        api<Pedido[]>('GET', { recurso: 'pedidos' }),
        // si esto falla se dice y queda lo último que se vio: nunca se vacía callado
        api<Tomado[]>('GET', { recurso: 'tomados' }).then((x) => { setErrorTomados(null); return x.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i, enCarro: 0 })) })); })
          .catch(() => { setErrorTomados('No pude traer los pedidos que ya tomaron. Vuelvo a probar solo.'); return tomadosRef.current; }),
      ]);
      tomadosRef.current = t;
      setPedidos(d);
      setTomados(t);
      onCuenta([...d, ...t.filter((p) => !p.listaEn)].filter((p) => ['hacer', 'preparando'].includes(parteDe(p, Date.now()))).length);
      mostrarEnElTablero([...d, ...t].map((p) => p.id));
      // uno que tenía y ya no está sin que lo terminara: se lo pasaron a otro o se canceló
      const ids = new Set(d.map((p) => p.id));
      const idos = [...(antes.current ?? [])].filter(([id]) => !ids.has(id) && !terminados.current.has(id)).map(([, n]) => n);
      antes.current = new Map(d.map((p) => [p.id, `${quienDe(p)} (${p.codigo})`]));
      // le asignaron uno nuevo: ráfaga de la alarma, una vez por pedido (regla con candado, 21/11/2026)
      const vistos = leerVistos(miId);
      const nuevos = d.filter((p) => !yaVisto(vistos, p) && !sonados.current.has(p.id));
      for (const p of nuevos) sonados.current.add(p.id);
      if (nuevos.length) guardarVistos(miId, conVistos(vistos, nuevos, Date.now()));
      if (idos.length) setSacados((s) => [...new Set([...s, ...idos])]);
      if (nuevos.length || idos.length) sonarRafaga();
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'No pude traer los pedidos'); }
  }, [miId, onCuenta]);
  useEffect(() => {
    const primera = setTimeout(cargar, 0);
    const t = setInterval(cargar, CADA_MS);
    // al pasar a otra pestaña no se vacía: la ventana verde tampoco los repite ahí
    return () => { clearTimeout(primera); clearInterval(t); };
  }, [cargar]);
  useEffect(() => {
    // cuántas hay hechas según el stock; si no se puede leer, el tablero anda igual sin el dato
    const traer = () => api<{ productos?: { id: string; hay: number }[] }>('GET', { recurso: 'produccion' })
      .then((d) => setStock(new Map((d.productos ?? []).map((p) => [p.id, p.hay])))).catch(() => undefined);
    void traer();
    const t = setInterval(traer, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!hecho) return;
    const t = setTimeout(() => setHecho(null), 30_000);
    return () => clearTimeout(t);
  }, [hecho]);

  /** Un toque, una acción: mientras guarda, no entra otro. */
  const hacer = async (id: string, accion: () => Promise<void>) => {
    if (enMano.current) return;
    enMano.current = true;
    setOcupado(id); setFallo(null);
    try { await accion(); } catch (e) { setFallo(e instanceof Error ? e.message : 'No se pudo guardar. Probá de nuevo.'); }
    await Promise.all([cargar(), recargarListos()]);
    enMano.current = false;
    setOcupado(null);
  };
  const empezar = (p: Pedido, volver = false) => hacer(p.id, async () => { await api('POST', { accion: 'empezar', pedidoId: p.id, volver }); });
  const marcar = (p: Pedido, i: PedidoArmar['items'][number]) => hacer(p.id, async () => {
    if (i.enCarro < i.cantidad) { await api('POST', { accion: 'carro', pedidoId: p.id, productoId: i.productoId, cantidad: i.cantidad - i.enCarro }); return; }
    for (const c of p.cargas.filter((x) => x.productoId === i.productoId)) await api('POST', { accion: 'sacar', pedidoId: p.id, cargaId: c.id });
  });
  const listo = (p: Pedido) => hacer(p.id, async () => {
    // con un solo renglón no hace falta tildarlo: «Listo» lo completa
    for (const i of p.items) if (i.enCarro < i.cantidad) await api('POST', { accion: 'carro', pedidoId: p.id, productoId: i.productoId, cantidad: i.cantidad - i.enCarro });
    await api('POST', { accion: 'terminar', pedidoId: p.id });
    terminados.current.add(p.id);
    setHecho({ id: p.id, texto: p.canal === 'domicilio' ? `${quienDe(p)}: listo para que salga el envío.` : `${quienDe(p)}: quedó en «Listos para entregar».` });
  });
  const lista = (p: Tomado, volver = false) => hacer(p.id, async () => { await api('POST', { accion: 'fiambreria-lista', pedidoId: p.id, volver }); });
  const deshacer = (h: Hecho) => hacer(h.id, async () => {
    await api('POST', { accion: 'reabrir', pedidoId: h.id });
    terminados.current.delete(h.id);
    setHecho(null);
  });
  const entregar = (p: ParaEntregar) => hacer(p.id, async () => {
    setEntregando(null);
    const d = await api<{ faltaCobrar?: boolean }>('POST', { accion: 'fiambreria-entregue', pedidoId: p.id });
    setAviso(d?.faltaCobrar ? `Entregado a ${nombre(p.ficha.quien)}. Decile que pase por la caja a pagar.` : `Entregado a ${nombre(p.ficha.quien)}. No había nada para cobrar.`);
  });

  if (!pedidos) return error ? <Aviso tono="error">{error}</Aviso> : <Cargando bloque texto="Buscando los pedidos…" />;
  const de = (x: ReturnType<typeof parteDe>) => enOrden(pedidos.filter((p) => parteDe(p, ahora) === x), ahora);
  const [hacerYa, preparando, adelante, viejos] = [de('hacer'), de('preparando'), de('adelante'), de('viejo')];
  const mios = (x: ReturnType<typeof parteDe>) => enOrden(tomados.filter((p) => !p.listaEn && parteDe(p, ahora) === x), ahora);
  const [tomadosHacer, tomadosPreparando, tomadosAdelante, tomadosViejos] = [mios('hacer'), mios('preparando'), mios('adelante'), mios('viejo')];
  // lo de los próximos días, dicho arriba: abajo del tablero no se veía (29/12/2026)
  const proximos = porDia([...tomadosAdelante, ...adelante]);
  const tomadosListos = tomados.filter((p) => p.listaEn);
  // lo pesado no se suma con las unidades
  const enUnidades = (p: Tomado) => ({ ...p, items: p.items.filter((i) => !i.porPeso) });
  const cuenta = totales([...hacerYa, ...preparando, ...[...tomadosHacer, ...tomadosPreparando].map(enUnidades)]);
  const tomado = (p: Tomado) => <ComandaTomada key={p.id} p={p} ocupado={ocupado === p.id} onListo={() => lista(p)} onVolver={() => lista(p, true)} />;
  const actual = pedidos.find((p) => p.id === abierto) ?? null;
  const cerrar = (texto?: string) => { if (actual && texto) terminados.current.add(actual.id); setAbierto(null); if (texto) setAviso(texto); void cargar(); void recargarListos(); };
  const comanda = (p: Pedido, etapa: 'hacer' | 'preparando') => (
    <Comanda key={p.id} p={p} etapa={etapa} ahora={ahora} ocupado={ocupado === p.id} onEmpezar={() => empezar(p)} onVolver={() => empezar(p, true)}
      onListo={() => listo(p)} onMarcar={(i) => marcar(p, i)} onDetalle={() => setAbierto(p.id)} />
  );

  return (
    <div className="space-y-4">
      {actual && (
        <ArmadoPantalla p={actual} ahora={ahora} conCamara={false} onVolver={() => setAbierto(null)} onTerminado={cerrar} onDevuelto={cerrar} onCambio={cargar} enviar={(c) => api('POST', c)} />
      )}
      {(fallo || error || errorTomados) && <Aviso tono="error">{fallo ?? error ?? errorTomados}</Aviso>}
      {sacados.length > 0 && (
        <Aviso tono="atencion" titulo={`Ya no hagas: ${sacados.join(', ')}`} accion={<Boton tamano="chico" variante="secundario" onClick={() => setSacados([])}>Entendido</Boton>}>
          Se lo pasaron a otra persona o se canceló.
        </Aviso>
      )}
      {hecho && <Aviso tono="ok" titulo="¡Listo!" accion={<Boton tamano="chico" variante="secundario" cargando={ocupado === hecho.id} onClick={() => deshacer(hecho)}>Deshacer</Boton>}>{hecho.texto}</Aviso>}
      {aviso && <Aviso tono="ok" accion={<Boton tamano="chico" variante="secundario" onClick={() => setAviso(null)}>Entendido</Boton>}>{aviso}</Aviso>}

      {cuenta.length > 0 && (
        <section aria-label="Cuánto hay que hacer hoy" className="flex flex-wrap items-stretch gap-2 rounded-2xl bg-tinta p-3 text-white">
          <h2 className="flex w-full items-center px-1 text-base font-bold sm:w-28">Hoy hay que hacer</h2>
          {cuenta.map((t) => {
            const hay = stock.get(t.productoId);
            const faltan = hay == null ? 0 : t.cantidad - hay;
            return (
              <div key={t.productoId} className="flex min-w-0 items-center gap-3 rounded-xl bg-white/10 px-4 py-2">
                <span className="importe text-4xl font-bold leading-none">{cantidadLegible(t.cantidad)}</span>
                <span className="min-w-0">
                  <span className="block break-words text-base font-semibold leading-tight">{t.nombre}</span>
                  {hay != null && <span className={unir('block text-sm', faltan > 0 ? 'font-semibold text-dorado' : 'text-white/75')}>{faltan > 0 ? `En stock hay ${cantidadLegible(hay)}: faltan ${cantidadLegible(faltan)}` : `En stock hay ${cantidadLegible(hay)}`}</span>}
                </span>
              </div>
            );
          })}
          <button type="button" onClick={irAProduccion} className={unir('min-h-11 rounded-xl border border-white/30 px-4 text-sm font-semibold hover:bg-white/10 sm:ml-auto', FOCO)}>Hice picadas: sumarlas al stock</button>
        </section>
      )}

      {proximos.length > 0 && (
        <section aria-label="Próximos días" className="rounded-2xl border-2 border-marca bg-white p-4 shadow-tarjeta">
          <h2 className="text-lg font-bold text-tinta">Próximos días <span className="importe font-normal text-tinta/60">{tomadosAdelante.length + adelante.length}</span></h2>
          <ul className="mt-1 space-y-1">
            {proximos.map(([dia, quienes]) => <li key={dia} className="break-words text-base text-tinta"><b>{dia}:</b> {quienes.join(', ')}</li>)}
          </ul>
          <p className="mt-1 text-sm text-tinta/70">Qué lleva cada uno está abajo, en «Más adelante».</p>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Columna titulo="Para hacer" n={hacerYa.length + tomadosHacer.length} color="bg-marca" vacio="No hay nada para hacer ahora">{hacerYa.map((p) => comanda(p, 'hacer'))}{tomadosHacer.map(tomado)}</Columna>
        <Columna titulo="Preparando" n={preparando.length + tomadosPreparando.length} color="bg-dato-3" vacio="Tocá «Empezar» en un pedido y pasa acá">{preparando.map((p) => comanda(p, 'preparando'))}{tomadosPreparando.map(tomado)}</Columna>
        <Columna titulo="Listos para entregar" n={(listos?.length ?? 0) + tomadosListos.length} color="bg-ok" vacio="Lo que termines queda acá hasta que se lo lleven">
          {(listos ?? []).map((p) => (
            <article key={p.id} className="space-y-3 rounded-2xl bg-white p-4 shadow-tarjeta">
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 break-words text-xl font-bold leading-tight text-tinta">{p.ficha.quien === 'sin nombre' ? 'Sin nombre' : nombre(p.ficha.quien)}</h3>
                {p.listoEn && <span className="shrink-0 text-sm text-tinta/60">{haceCuanto(p.listoEn, ahora)}</span>}
              </div>
              <p className="text-base text-tinta">{[...p.suyos, ...p.otros].map((i) => `${cantidadLegible(i.cantidad)} × ${i.nombre}`).join(', ')}</p>
              <p className={unir('text-sm font-semibold', p.cobro.pagado ? 'text-ok' : 'text-marca-hondo')}>{p.cobro.pagado ? 'Ya está pago' : 'Paga en la caja'}</p>
              <BotonGrande color="ok" ocupado={ocupado === p.id} onClick={() => setEntregando(p)}>Entregado</BotonGrande>
            </article>
          ))}
          {tomadosListos.map(tomado)}
        </Columna>
      </div>

      {tomadosViejos.length > 0 && (
        <RenglonesTomados titulo="Tomados de días anteriores" bajada="Ya los tomó fiambrería y siguen abiertos. Si ya se los llevaron o no los quieren, avisale a la caja para que los cierre." lista={tomadosViejos} ocupado={ocupado} onListo={lista} />
      )}
      {tomadosAdelante.length > 0 && (
        <RenglonesTomados titulo="Más adelante, ya tomados" bajada="Los tomó fiambrería. El día que se entregan pasan solos a «Para hacer»." lista={tomadosAdelante} ocupado={ocupado} onListo={lista} />
      )}
      {viejos.length > 0 && (
        <Renglones titulo="De días anteriores" n={viejos.length} bajada="Nadie los terminó. Si ya se los llevaron o no los quieren, avisale a la caja para que los cierre." lista={viejos} ocupado={ocupado} onEmpezar={empezar} onDetalle={(p) => setAbierto(p.id)} />
      )}
      {adelante.length > 0 && (
        <Renglones titulo="Más adelante" n={adelante.length} bajada="Todavía no hay que hacerlos: el día que se retiran pasan solos a «Para hacer»." lista={adelante} ocupado={ocupado} onEmpezar={empezar} onDetalle={(p) => setAbierto(p.id)} />
      )}
      <ParaOtroDia alTomar={cargar} />
      <Confirmar abierto={!!entregando} titulo={entregando ? `¿Le diste el pedido a ${nombre(entregando.ficha.quien) || 'quien lo retira'}?` : ''} textoConfirmar="Sí, se lo di" textoCancelar="Volver" variante="ok"
        onConfirmar={() => (entregando ? entregar(entregando) : undefined)} onCancelar={() => setEntregando(null)}>
        {entregando && (entregando.cobro.pagado ? 'Ya está pagado: no se cobra nada.' : 'Vos no cobrás: decile que pase por la caja a pagar.')}
      </Confirmar>
    </div>
  );
}

function Columna({ titulo, n, color, vacio, children }: { titulo: string; n: number; color: string; vacio: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="min-w-0 space-y-3">
      <h2 className={unir('flex items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-lg font-bold text-white', color)}>{titulo}<span className="importe text-2xl leading-none">{n}</span></h2>
      {n ? children : <p className="rounded-2xl border border-dashed border-black/15 px-4 py-6 text-center text-sm text-tinta/70">{vacio}</p>}
    </section>
  );
}

const COLOR = { marca: 'bg-marca hover:bg-marca-hondo', ok: 'bg-ok hover:brightness-90' };
function BotonGrande({ color, ocupado, disabled, onClick, children }: { color: keyof typeof COLOR; ocupado: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={ocupado || disabled} aria-busy={ocupado || undefined}
      className={unir('min-h-14 w-full rounded-xl px-4 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-50', COLOR[color], FOCO)}>
      {ocupado ? 'Guardando…' : children}
    </button>
  );
}

function Comanda({ p, etapa, ahora, ocupado, onEmpezar, onVolver, onListo, onMarcar, onDetalle }: {
  p: Pedido; etapa: 'hacer' | 'preparando'; ahora: number; ocupado: boolean;
  onEmpezar: () => void; onVolver: () => void; onListo: () => void; onMarcar: (i: PedidoArmar['items'][number]) => void; onDetalle: () => void;
}) {
  const espera = minutosEsperando(p, ahora);
  const conTildes = etapa === 'preparando' && p.items.length > 1;
  const faltan = p.items.filter((i) => i.enCarro < i.cantidad).length;
  const deLaCaja = (p.mensajes ?? []).filter((m) => m.lado === 'caja' && !m.vistoEn).at(-1);
  return (
    <article aria-label={`Pedido de ${quienDe(p)}`} className="space-y-3 rounded-2xl bg-white p-4 shadow-tarjeta">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words text-xl font-bold leading-tight text-tinta">{quienDe(p)}</h3>
        {espera != null && (
          <span className={unir('importe shrink-0 rounded-lg px-2 py-0.5 text-base font-bold', espera >= 20 ? 'bg-marca text-white' : espera >= 10 ? 'bg-atencion-suave text-atencion' : 'bg-crema-claro text-tinta')}>{minutos(espera)}</span>
        )}
      </div>
      <ul className="space-y-1.5">
        {p.items.map((i) => {
          const ya = i.enCarro >= i.cantidad;
          const renglon = (
            <>
              <span className={unir('importe min-w-10 shrink-0 text-3xl font-bold leading-none', ya && conTildes ? 'text-ok' : 'text-marca')}>{ya && conTildes ? '✓' : cantidadLegible(i.cantidad)}</span>
              <span className={unir('min-w-0 break-words text-lg font-semibold leading-tight text-tinta', ya && conTildes && 'line-through opacity-60')}>{i.nombre}{i.aclaracion ? `: ${i.aclaracion}` : ''}</span>
            </>
          );
          return (
            <li key={i.productoId}>
              {conTildes
                ? <button type="button" aria-pressed={ya} disabled={ocupado} onClick={() => onMarcar(i)} className={unir('flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 text-left', ya ? 'border-ok/30 bg-ok-suave' : 'border-black/15 hover:bg-crema-claro', FOCO)}>{renglon}</button>
                : <div className="flex items-center gap-3 py-1">{renglon}</div>}
            </li>
          );
        })}
      </ul>
      <TextoClaro texto={p.notas} className="rounded-xl bg-atencion-suave px-3 py-2 text-base font-semibold text-tinta" />
      {deLaCaja && <button type="button" onClick={onDetalle} className={unir('w-full rounded-xl bg-info-suave px-3 py-2 text-left text-sm text-tinta', FOCO)}><b>La caja te escribió:</b> {deLaCaja.texto}</button>}
      {p.ficha && <p className="text-sm text-tinta/75">{p.ficha.entrega} · {p.ficha.pagado ? 'ya está pago' : p.canal === 'domicilio' ? p.ficha.pago : 'paga en la caja'}</p>}
      {etapa === 'hacer' ? <BotonGrande color="marca" ocupado={ocupado} onClick={onEmpezar}>Empezar</BotonGrande>
        : esperaAlCliente(p) ? <p className="rounded-xl bg-atencion-suave px-3 py-3 text-center text-sm font-semibold text-tinta">Hay un cambio sin cerrar con el cliente: abrilo abajo.</p>
          : <BotonGrande color="ok" ocupado={ocupado} disabled={conTildes && faltan > 0} onClick={onListo}>{conTildes && faltan > 0 ? `Tocá lo que ya pusiste: ${faltan === 1 ? 'falta 1' : `faltan ${faltan}`}` : 'Listo'}</BotonGrande>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={onDetalle} className={unir('min-h-9 text-sm font-semibold text-tinta/75 underline underline-offset-4 hover:text-tinta', FOCO)}>Falta algo o tengo una duda</button>
        {etapa === 'preparando' && p.empezadoEn && !p.items.some((i) => i.enCarro > 0) && <button type="button" disabled={ocupado} onClick={onVolver} className={unir('min-h-9 text-sm text-tinta/70 underline underline-offset-4', FOCO)}>Todavía no lo empecé</button>}
        <span className="importe text-xs text-tinta/60">{p.codigo}</span>
      </div>
    </article>
  );
}

/** Lo que tomé de un pedido que sigue la caja: qué hay que hacer, para quién y «Listo». */
function ComandaTomada({ p, ocupado, onListo, onVolver }: { p: Tomado; ocupado: boolean; onListo: () => void; onVolver: () => void }) {
  return (
    <article aria-label={`Pedido de ${quienDe(p)}`} className="space-y-3 rounded-2xl bg-white p-4 shadow-tarjeta">
      <h3 className="min-w-0 break-words text-xl font-bold leading-tight text-tinta">{quienDe(p)}</h3>
      <ul className="space-y-1.5">
        {p.items.map((i) => (
          <li key={i.productoId} className="flex items-center gap-3 py-1">
            <span className={unir('importe min-w-10 shrink-0 text-3xl font-bold leading-none', p.listaEn ? 'text-ok' : 'text-marca')}>{cuanto(i)}</span>
            <span className="min-w-0 break-words text-lg font-semibold leading-tight text-tinta">{i.nombre}</span>
          </li>
        ))}
      </ul>
      <TextoClaro texto={p.notas} className="rounded-xl bg-atencion-suave px-3 py-2 text-base font-semibold text-tinta" />
      {p.ficha && <p className="text-sm text-tinta/75">{p.ficha.entrega}</p>}
      {p.tomoNombre && <p className="text-sm font-semibold text-tinta">Lo tomó {nombre(p.tomoNombre)}</p>}
      <p className="text-sm text-tinta/75">{p.otros > 0 ? `El pedido trae ${p.otros === 1 ? '1 producto más' : `${p.otros} productos más`}: ` : 'El pedido lo cierra '}{p.armaNombre ? `${p.otros > 0 ? 'lo arma ' : ''}${nombre(p.armaNombre)}` : p.otros > 0 ? 'lo arma la caja' : 'la caja'}.</p>
      {p.listaEn
        ? <p className="rounded-xl bg-ok-suave px-3 py-3 text-center text-base font-semibold text-ok">Lo tuyo está listo</p>
        : <BotonGrande color="ok" ocupado={ocupado} onClick={onListo}>Listo</BotonGrande>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {p.listaEn && <button type="button" disabled={ocupado} onClick={onVolver} className={unir('min-h-9 text-sm font-semibold text-tinta/75 underline underline-offset-4', FOCO)}>Deshacer</button>}
        <span className="importe text-xs text-tinta/60">{p.codigo}</span>
      </div>
    </article>
  );
}

function RenglonesTomados({ titulo, bajada, lista, ocupado, onListo }: { titulo: string; bajada: string; lista: Tomado[]; ocupado: string | null; onListo: (p: Tomado) => void }) {
  return (
    <section aria-label={titulo} className="rounded-2xl bg-white shadow-tarjeta">
      <div className="px-4 pb-3 pt-4">
        <h2 className="text-lg font-bold text-tinta">{titulo} <span className="importe font-normal text-tinta/60">{lista.length}</span></h2>
        <p className="text-sm text-tinta/70">{bajada}</p>
      </div>
      <ul className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="break-words text-base font-bold text-tinta">{p.items.map((i) => `${cuanto(i)}${i.porPeso ? '' : ' ×'} ${i.nombre}`).join(', ')}</p>
              <p className="break-words text-sm text-tinta/75">{quienDe(p)}{p.ficha?.telefono ? ` · ${p.ficha.telefono}` : ''} · {p.ficha?.entrega} · {p.codigo}{p.tomoNombre ? ` · lo tomó ${nombre(p.tomoNombre)}` : ''}</p>
              <TextoClaro texto={p.notas} className="text-sm text-tinta" />
            </div>
            <Boton tamano="chico" variante="secundario" cargando={ocupado === p.id} onClick={() => onListo(p)}>Ya lo hice</Boton>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Lo que no es para ahora: un renglón por pedido, sin reloj ni rojo. */
function Renglones({ titulo, n, bajada, lista, ocupado, onEmpezar, onDetalle }: {
  titulo: string; n: number; bajada: string; lista: Pedido[]; ocupado: string | null; onEmpezar: (p: Pedido) => void; onDetalle: (p: Pedido) => void;
}) {
  return (
    <section aria-label={titulo} className="rounded-2xl bg-white shadow-tarjeta">
      <div className="px-4 pb-3 pt-4">
        <h2 className="text-lg font-bold text-tinta">{titulo} <span className="importe font-normal text-tinta/60">{n}</span></h2>
        <p className="text-sm text-tinta/70">{bajada}</p>
      </div>
      <ul className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="break-words text-base font-bold text-tinta">{p.items.map((i) => `${cantidadLegible(i.cantidad)} × ${i.nombre}`).join(', ')}</p>
              <p className="break-words text-sm text-tinta/75">{quienDe(p)}{p.ficha?.telefono ? ` · ${p.ficha.telefono}` : ''} · {p.ficha?.entrega} · pedido {haceCuanto(p.asignadoEn)}</p>
              <TextoClaro texto={p.notas} className="text-sm text-tinta" />
            </div>
            <Boton tamano="chico" variante="fantasma" onClick={() => onDetalle(p)}>Ver el pedido</Boton>
            <Boton tamano="chico" variante="secundario" cargando={ocupado === p.id} onClick={() => onEmpezar(p)}>Hacerlo ahora</Boton>
          </li>
        ))}
      </ul>
    </section>
  );
}
