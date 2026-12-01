'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { fechaHora, fechaISO, hora, hoyISO, numero } from '../../lib/formato';
import { cuentaDeHuevos, HUEVOS_POR_DOCENA, HUEVOS_POR_MAPLE, HUEVOS_POR_MEDIA, MAPLES_POR_CAJON, SIN_DIVIDIR, type Division } from '../../lib/huevos';
import { cuantos } from '../../lib/texto-claro';
import { Aviso, Boton, Campo, Cargando, Etiqueta, FOCO, Selector, Tarjeta, TarjetaCabecera, Vacio, unir, useConfirmar } from '../kit';
import { api, nombrePropio, sucursalCorta, type Sucursal } from './comun';

// LA RUTA DE LOS HUEVOS (Leandro, 1/12/2026: «entran a administración por cajón, cajón 12
// maples, administración lo pasa a fiambrería y ellos lo dividen»).
//  · <HuevosAdministracion>: pasa cajones y ve qué pasó con cada uno (pantalla /huevos).
//  · <HuevosFiambreria>: recibe, dice cuántos maples llegaron y los divide (Salón › Huevos).
// Se usa en la compu (fiambrería y administración) y en el celular: la cantidad se toca con
// + y − o se escribe, y se anota con Enter. La cuenta se ve mientras se carga: si no alcanzan los
// huevos, dice cuántos faltan y no deja anotar.

type Pase = {
  id: string; cajones: number; maples: number; recibidos: number | null;
  pasadoPor: string | null; pasadoEn: string; recibidoPor: string | null; recibidoEn: string | null;
  anulado: boolean; puedeAnular: boolean; puedeDeshacer: boolean;
};
type Dividido = Division & { id: string; cuando: string; quien: string | null; deshecho: boolean; puedeDeshacer: boolean };
type Datos = { sucursales: Sucursal[]; sucursalId: string | null };
type DatosDeUna = Datos & {
  sucursal: string; mueveStock: boolean; maples: number; sueltos: number;
  hoy: Division & { recibidos: number }; porRecibir: Pase[]; pases: Pase[]; divisiones: Dividido[];
};
/** Lo que pasó, al lado del botón que se tocó: arriba de todo, en el celular no se ve. */
type Mensaje = { donde: string; ok: boolean; texto: string };

const A_LA_VISTA = 5;
const maples = (n: number) => cuantos(n, 'maple');
const huevos = (n: number) => cuantos(n, 'huevo');
const sueltos = (n: number) => cuantos(n, 'huevo suelto', 'huevos sueltos');
const cajones = (n: number) => (n === 0.5 ? 'Medio cajón' : `${numero(n, 1)} ${n === 1 ? 'cajón' : 'cajones'}`);
const juntar = (partes: (string | false | 0)[]) => (partes.filter(Boolean) as string[]).join(', ').replace(/, ([^,]*)$/, ' y $1');
const cuando = (iso: string) => (fechaISO(iso) === hoyISO() ? `hoy a las ${hora(iso)}` : fechaHora(iso));
const deQuien = (nombre: string | null, iso: string) => `${nombrePropio(nombre) || 'Sin nombre'}, ${cuando(iso)}`;
/** «4 maples enteros, 2 docenas y 1 media docena». */
const enQue = (d: Division) => juntar([
  d.enteros && cuantos(d.enteros, 'maple entero', 'maples enteros'),
  d.docenas && cuantos(d.docenas, 'docena'),
  d.medias && cuantos(d.medias, 'media docena', 'medias docenas'),
  d.rotos && cuantos(d.rotos, 'huevo roto', 'huevos rotos'),
]);
/** «11 maples y 18 huevos sueltos», «nada». */
const loQueHay = (m: number, s: number) => juntar([m > 0 && maples(m), s > 0 && sueltos(s)]) || 'nada';

/**
 * Un renglón: qué es, la cantidad y cuántos huevos son. La cantidad se toca con + y − o se
 * escribe (fiambrería y administración lo usan en la compu). El nombre nunca se aplasta: si
 * no entra todo, los botones bajan.
 */
function Contador({ etiqueta, ayuda, valor, paso = 1, maximo = 999, total, onCambiar }: {
  etiqueta: string; ayuda?: string; valor: number; paso?: number; maximo?: number;
  /** a la derecha, si hay lugar: «60 huevos» */
  total?: string;
  onCambiar: (n: number) => void;
}) {
  // lo que se está escribiendo («1,» todavía no es un número). Solo se muestra si es la
  // cantidad de verdad: al anotar con Enter vuelve a cero aunque el campo siga elegido
  const [texto, setTexto] = useState<string | null>(null);
  const aNumero = (v: string) => Number(v.replace(',', '.') || 0);
  const sirve = paso < 1 ? /^\d{0,3}([.,]5?)?$/ : /^\d{0,4}$/;
  const escribir = (v: string) => {
    if (!sirve.test(v)) return;
    const n = aNumero(v);
    setTexto(n > maximo ? String(maximo) : v);
    onCambiar(Math.min(n, maximo));
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2" role="group" aria-label={etiqueta}>
      <div className="min-w-28 flex-1">
        <p className="text-sm font-semibold text-tinta">{etiqueta}</p>
        {ayuda && <p className="text-xs text-tinta/60">{ayuda}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" disabled={valor <= 0} onClick={() => { setTexto(null); onCambiar(Math.max(0, valor - paso)); }} aria-label={`Menos ${etiqueta.toLowerCase()}`}>−</Boton>
        <input
          aria-label={etiqueta}
          inputMode={paso < 1 ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={texto != null && aNumero(texto) === valor ? texto : numero(valor, 1)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => escribir(e.target.value)}
          onBlur={() => setTexto(null)}
          className={unir('importe h-11 w-16 rounded-xl border border-black/15 bg-crema-claro text-center text-lg font-semibold text-tinta sm:h-10', FOCO)}
        />
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" disabled={valor >= maximo} onClick={() => { setTexto(null); onCambiar(Math.min(maximo, valor + paso)); }} aria-label={`Más ${etiqueta.toLowerCase()}`}>+</Boton>
      </div>
      {total != null && <p className="importe hidden w-24 shrink-0 text-right text-sm text-tinta/70 @lg:block">{total}</p>}
    </div>
  );
}

/** Los datos, la sucursal elegida y las acciones: lo mismo para las dos pantallas. */
function useHuevos(alCargar?: (porRecibir: number) => void) {
  const [datos, setDatos] = useState<Datos | DatosDeUna | null>(null);
  const [sinRespuesta, setSinRespuesta] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const elegida = useRef<string | null>(null);
  const ocupado = useRef(false);
  const avisar = useRef(alCargar);
  useEffect(() => { avisar.current = alCargar; });

  const cargar = useCallback(async () => {
    try {
      const d = await api<Datos | DatosDeUna>('GET', { recurso: 'huevos', ...(elegida.current ? { sucursalId: elegida.current } : {}) });
      elegida.current = d.sucursalId;
      setDatos(d);
      setSinRespuesta(null);
      if ('porRecibir' in d) avisar.current?.(d.porRecibir.length);
    } catch (e) { setSinRespuesta(e instanceof Error ? e.message : 'No pude hablar con el sistema'); }
  }, []);
  useEffect(() => {
    const primera = setTimeout(cargar, 0);
    const siSeVe = () => { if (document.visibilityState === 'visible') cargar(); };
    const t = setInterval(siSeVe, 30_000);
    document.addEventListener('visibilitychange', siSeVe);
    return () => { clearTimeout(primera); clearInterval(t); document.removeEventListener('visibilitychange', siSeVe); };
  }, [cargar]);

  const elegir = (id: string) => {
    elegida.current = id || null;
    setMensaje(null);
    setDatos((d) => (d ? { sucursales: d.sucursales, sucursalId: null } : d));
    cargar();
  };

  /** Guarda y dice qué pasó al lado del botón. Un doble toque no guarda dos veces. */
  const hacer = async (donde: string, cuerpo: Record<string, unknown>, listo: string): Promise<boolean> => {
    if (ocupado.current) return false;
    ocupado.current = true;
    setGuardando(donde); setMensaje(null);
    try {
      await api('POST', cuerpo);
      setMensaje({ donde, ok: true, texto: listo });
      await cargar();
      return true;
    } catch (e) {
      setMensaje({ donde, ok: false, texto: e instanceof Error ? e.message : 'No se pudo guardar. Probá de nuevo.' });
      return false;
    } finally { ocupado.current = false; setGuardando(null); }
  };
  const avisoDe = (donde: string) => mensaje?.donde === donde && <Aviso tono={mensaje.ok ? 'ok' : 'error'} className="mt-3">{mensaje.texto}</Aviso>;
  return { datos, sinRespuesta, cargar, elegir, hacer, guardando, avisoDe };
}
type Huevos = ReturnType<typeof useHuevos>;

/** Cargando, sin conexión o sin sucursal elegida; con todo, el contenido. */
function Marco({ h, children }: { h: Huevos; children: (d: DatosDeUna) => ReactNode }) {
  const reintentar = <Boton tamano="chico" variante="secundario" onClick={h.cargar}>Reintentar</Boton>;
  if (!h.datos) {
    return h.sinRespuesta
      ? <Aviso tono="error" titulo="No pude traer los huevos" accion={reintentar}>{h.sinRespuesta}</Aviso>
      : <Cargando bloque texto="Buscando los huevos…" />;
  }
  return (
    <div className="space-y-4">
      {h.datos.sucursales.length > 1 && (
        <Campo etiqueta="Sucursal" className="lg:max-w-sm">
          <Selector value={h.datos.sucursalId ?? ''} onChange={(e) => h.elegir(e.target.value)} vacio="Elegí la sucursal" opciones={h.datos.sucursales.map((s) => ({ valor: s.id, etiqueta: sucursalCorta(s.nombre) }))} />
        </Campo>
      )}
      {h.sinRespuesta && <Aviso tono="error" titulo="No se pudo actualizar" accion={reintentar}>{h.sinRespuesta}</Aviso>}
      {'porRecibir' in h.datos && children(h.datos)}
    </div>
  );
}

/** Dos columnas si hay lugar de verdad: se mira el ancho de este bloque, no el de la ventana. */
function DosColumnas({ izquierda, derecha }: { izquierda: ReactNode; derecha: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @3xl:gap-5">
        <div className="min-w-0 space-y-4">{izquierda}</div>
        <div className="min-w-0 space-y-4">{derecha}</div>
      </div>
    </div>
  );
}

function AvisoStock({ d }: { d: DatosDeUna }) {
  if (d.mueveStock) return null;
  return (
    <p className="text-xs text-tinta/60">
      Queda anotado, pero no cambia el stock: {sucursalCorta(d.sucursal)} todavía vende con el sistema anterior. Lo que se divide hay que seguir cargándolo ahí.
    </p>
  );
}

function Hoy({ d }: { d: DatosDeUna }) {
  const datos = [['Maples recibidos', d.hoy.recibidos], ['Maples enteros', d.hoy.enteros], ['Docenas', d.hoy.docenas], ['Medias docenas', d.hoy.medias], ['Huevos rotos', d.hoy.rotos]] as const;
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo={`Hoy en ${sucursalCorta(d.sucursal)}`} />
      <dl className="divide-y divide-black/[0.06] px-4 sm:px-5">
        {datos.map(([rotulo, n]) => (
          <div key={rotulo} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="min-w-0 text-sm text-tinta/70">{rotulo}</dt>
            <dd className={unir('importe text-base font-semibold', n ? 'text-tinta' : 'text-tinta/60')}>{numero(n)}</dd>
          </div>
        ))}
      </dl>
    </Tarjeta>
  );
}

function Plegada<T>({ filas, children }: { filas: T[]; children: (f: T) => ReactNode }) {
  const [todas, setTodas] = useState(false);
  return (
    <>
      <ul className="divide-y divide-black/[0.06]">{(todas ? filas : filas.slice(0, A_LA_VISTA)).map(children)}</ul>
      {filas.length > A_LA_VISTA && (
        <div className="border-t border-black/[0.06] px-4 py-3 sm:px-5">
          <Boton tamano="chico" variante="secundario" onClick={() => setTodas(!todas)} aria-expanded={todas}>{todas ? `Ver solo ${A_LA_VISTA}` : `Ver los últimos ${filas.length}`}</Boton>
        </div>
      )}
    </>
  );
}

function Renglon({ titulo, bajada, tachado, accion }: { titulo: string; bajada: ReactNode; tachado?: boolean; accion?: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <p className={unir('break-words text-sm', tachado ? 'text-tinta/60 line-through' : 'text-tinta')}>{titulo}</p>
        <div className="mt-0.5 space-y-0.5 text-xs text-tinta/60">{bajada}</div>
      </div>
      {accion && <div className="flex shrink-0 flex-col items-end gap-1.5">{accion}</div>}
    </li>
  );
}

function Divisiones({ d, h, confirmar }: { d: DatosDeUna; h: Huevos; confirmar: ReturnType<typeof useConfirmar>['confirmar'] }) {
  const deshacer = async (x: Dividido) => {
    if (!(await confirmar({ titulo: '¿Deshacer esto?', texto: `${enQue(x)}. Queda tachado y esos huevos vuelven a estar sin dividir.`, textoConfirmar: 'Deshacer', variante: 'peligro' }))) return;
    await h.hacer('divisiones', { accion: 'huevos-deshacer', id: x.id }, 'Se deshizo.');
  };
  const aviso = h.avisoDe('divisiones');
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Lo que se dividió" />
      {aviso && <div className="px-4 pb-3 sm:px-5">{aviso}</div>}
      {d.divisiones.length === 0
        ? <Vacio className="m-4" titulo="Todavía no se dividió nada" texto="Cada vez que fiambrería divida huevos queda acá, con el nombre y la hora." />
        : (
          <Plegada filas={d.divisiones}>
            {(x) => (
              <Renglon
                key={x.id}
                titulo={enQue(x)}
                tachado={x.deshecho}
                bajada={<><p>{deQuien(x.quien, x.cuando)}</p>{x.deshecho && <p>Se deshizo</p>}</>}
                accion={x.puedeDeshacer && <Boton tamano="chico" variante="fantasma" disabled={!!h.guardando} onClick={() => deshacer(x)} aria-label={`Deshacer: ${enQue(x)}`}>Deshacer</Boton>}
              />
            )}
          </Plegada>
        )}
    </Tarjeta>
  );
}

/** Los cajones pasados y qué pasó con cada uno. */
function Pases({ d, h, titulo, confirmar }: { d: DatosDeUna; h: Huevos; titulo: string; confirmar: ReturnType<typeof useConfirmar>['confirmar'] }) {
  const anular = async (p: Pase) => {
    if (!(await confirmar({ titulo: '¿Anular este pase?', texto: `${cajones(p.cajones)}, ${maples(p.maples)}. Fiambrería todavía no lo recibió.`, textoConfirmar: 'Anular', variante: 'peligro' }))) return;
    await h.hacer('pases', { accion: 'huevos-anular-pase', id: p.id }, 'Se anuló el pase.');
  };
  const deshacer = async (p: Pase) => {
    if (!(await confirmar({ titulo: '¿Deshacer la recepción?', texto: `${maples(p.recibidos ?? 0)}. Vuelve a quedar para recibir.`, textoConfirmar: 'Deshacer', variante: 'peligro' }))) return;
    await h.hacer('pases', { accion: 'huevos-deshacer-recepcion', id: p.id }, 'Listo: vuelve a quedar para recibir.');
  };
  const aviso = h.avisoDe('pases');
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo={titulo} />
      {aviso && <div className="px-4 pb-3 sm:px-5">{aviso}</div>}
      {d.pases.length === 0
        ? <Vacio className="m-4" titulo="Todavía no se pasó ningún cajón" texto="Cada cajón que administración le pase a fiambrería queda acá." />
        : (
          <Plegada filas={d.pases}>
            {(p) => {
              const falto = p.recibidos == null ? 0 : p.maples - p.recibidos;
              return (
                <Renglon
                  key={p.id}
                  titulo={`${cajones(p.cajones)}: ${maples(p.maples)}`}
                  tachado={p.anulado}
                  bajada={<><p>Pasó: {deQuien(p.pasadoPor, p.pasadoEn)}</p>{p.recibidoEn && <p>Recibió: {deQuien(p.recibidoPor, p.recibidoEn)}</p>}</>}
                  accion={<>
                    {p.anulado ? <Etiqueta>Anulado</Etiqueta>
                      : p.recibidos == null ? <Etiqueta tono="atencion" punto>Falta recibir</Etiqueta>
                        : falto ? <Etiqueta tono="error" punto>{`${falto === 1 ? 'Faltó' : 'Faltaron'} ${maples(falto)}`}</Etiqueta>
                          : <Etiqueta tono="ok" punto>Recibido</Etiqueta>}
                    {p.puedeAnular && <Boton tamano="chico" variante="fantasma" disabled={!!h.guardando} onClick={() => anular(p)} aria-label={`Anular el pase de ${maples(p.maples)}`}>Anular</Boton>}
                    {p.puedeDeshacer && <Boton tamano="chico" variante="fantasma" disabled={!!h.guardando} onClick={() => deshacer(p)} aria-label={`Deshacer la recepción de ${maples(p.recibidos ?? 0)}`}>Deshacer</Boton>}
                  </>}
                />
              );
            }}
          </Plegada>
        )}
    </Tarjeta>
  );
}

// ------------------------------------------------------------ administración

export function HuevosAdministracion() {
  const h = useHuevos();
  const [cantidad, setCantidad] = useState(0);
  const { confirmar, dialogo } = useConfirmar();
  const pasar = async (d: DatosDeUna) => {
    if (!cantidad) return;
    const texto = `Listo: le pasaste ${maples(cantidad * MAPLES_POR_CAJON)} a fiambrería.`;
    if (await h.hacer('pasar', { accion: 'huevos-pasar', sucursalId: d.sucursalId, cajones: cantidad }, texto)) setCantidad(0);
  };
  return (
    <>
      <Marco h={h}>
        {(d) => (
          <DosColumnas
            izquierda={<>
              <Tarjeta relleno={false}>
                <TarjetaCabecera titulo="Pasar cajones a fiambrería" sub={`Cada cajón trae ${MAPLES_POR_CAJON} maples`} />
                <form className="@container p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); pasar(d); }}>
                  <Contador etiqueta="Cajones" ayuda="De a medio cajón" valor={cantidad} paso={0.5} maximo={50} total={maples(cantidad * MAPLES_POR_CAJON)} onCambiar={setCantidad} />
                  <Boton type="submit" anchoCompleto className="mt-3" disabled={!cantidad} cargando={h.guardando === 'pasar'}>
                    {cantidad ? `Pasar ${maples(cantidad * MAPLES_POR_CAJON)}` : 'Pasar a fiambrería'}
                  </Boton>
                  {h.avisoDe('pasar')}
                </form>
              </Tarjeta>
              <Pases d={d} h={h} titulo="Cajones pasados" confirmar={confirmar} />
            </>}
            derecha={<>
              <Tarjeta>
                <p className="text-sm text-tinta/70">Fiambrería de {sucursalCorta(d.sucursal)} tiene sin dividir</p>
                <p className="mt-1 text-lg font-semibold text-tinta">{loQueHay(d.maples, d.sueltos).replace(/^nada$/, 'Nada')}</p>
              </Tarjeta>
              <Hoy d={d} />
              <Divisiones d={d} h={h} confirmar={confirmar} />
              <AvisoStock d={d} />
            </>}
          />
        )}
      </Marco>
      {dialogo}
    </>
  );
}

// ---------------------------------------------------------------- fiambrería

function Recibir({ p, h }: { p: Pase; h: Huevos }) {
  const [llegaron, setLlegaron] = useState(p.maples);
  const faltan = p.maples - llegaron;
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo={`Te pasaron ${cajones(p.cajones).replace(/^M/, 'm')}: ${maples(p.maples)}`} sub={deQuien(p.pasadoPor, p.pasadoEn)} accion={<Etiqueta tono="atencion" punto>Falta recibir</Etiqueta>} />
      <form
        className="@container p-4 sm:p-5"
        onSubmit={(e) => { e.preventDefault(); h.hacer(`recibir-${p.id}`, { accion: 'huevos-recibir', id: p.id, recibidos: llegaron }, 'Recibido.'); }}
      >
        <Contador etiqueta="Maples" ayuda="Contá los que llegaron" valor={llegaron} maximo={p.maples} total={`de ${numero(p.maples)}`} onCambiar={setLlegaron} />
        {faltan > 0 && (
          <p role="status" className="mt-2 rounded-xl bg-atencion-suave px-3 py-2.5 text-sm font-semibold text-atencion">
            {faltan === 1 ? 'Falta' : 'Faltan'} {maples(faltan)}: se le avisa a quien te los pasó.
          </p>
        )}
        <Boton type="submit" anchoCompleto className="mt-3" cargando={h.guardando === `recibir-${p.id}`} disabled={!!h.guardando}>
          {llegaron ? `Recibí ${maples(llegaron)}` : 'No llegó ninguno'}
        </Boton>
        {h.avisoDe(`recibir-${p.id}`)}
      </form>
    </Tarjeta>
  );
}

const RENGLONES = [
  { campo: 'enteros', etiqueta: 'Maples enteros', ayuda: 'Para vender así, de 30', lleva: HUEVOS_POR_MAPLE },
  { campo: 'docenas', etiqueta: 'Docenas', ayuda: '12 huevos', lleva: HUEVOS_POR_DOCENA },
  { campo: 'medias', etiqueta: 'Medias docenas', ayuda: '6 huevos', lleva: HUEVOS_POR_MEDIA },
  { campo: 'rotos', etiqueta: 'Huevos rotos', ayuda: 'Los que no sirven', lleva: 1 },
] as const;

function Dividir({ d, h }: { d: DatosDeUna; h: Huevos }) {
  const [x, setX] = useState<Division>(SIN_DIVIDIR);
  const cargo = x.enteros + x.docenas + x.medias + x.rotos > 0;
  const cuenta = cuentaDeHuevos(d.maples, d.sueltos, x);
  const hay = d.maples * HUEVOS_POR_MAPLE + d.sueltos;
  if (hay <= 0) {
    return (
      <Tarjeta>
        <p className="text-base font-semibold text-tinta">No tenés huevos para dividir</p>
        <p className="mt-1 text-sm text-tinta/70">
          {d.porRecibir.length ? 'Primero recibí los que te pasaron.' : 'Cuando administración te pase un cajón, aparece acá.'}
        </p>
        {h.avisoDe('dividir')}
      </Tarjeta>
    );
  }
  const anotar = async () => {
    if (!cargo || cuenta.faltan) return;
    if (await h.hacer('dividir', { accion: 'huevos', sucursalId: d.sucursalId, ...x }, 'Anotado: quedó a tu nombre.')) setX(SIN_DIVIDIR);
  };
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Dividir los huevos" sub={`Tenés ${loQueHay(d.maples, d.sueltos)}`} accion={<span className="importe text-sm text-tinta/70">{huevos(hay)}</span>} />
      <form className="@container p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); anotar(); }}>
        <div className="divide-y divide-black/[0.06]">
          {RENGLONES.map((r) => (
            <Contador key={r.campo} etiqueta={r.etiqueta} ayuda={r.ayuda} valor={x[r.campo]} total={x[r.campo] ? huevos(x[r.campo] * r.lleva) : '—'} onCambiar={(n) => setX({ ...x, [r.campo]: n })} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-black/[0.06] pt-4">
          <div role="status" className={unir('min-w-44 flex-1 space-y-0.5 text-sm', cuenta.faltan ? 'font-semibold text-marca-hondo' : 'text-tinta')}>
            {cuenta.faltan
              ? <p>{cuenta.faltan === 1 ? 'Falta' : 'Faltan'} {huevos(cuenta.faltan)}: revisá las cantidades.</p>
              : cargo
                ? <><p className="font-semibold">Usás {huevos(cuenta.van)}.</p><p className="text-tinta/70">Te queda sin dividir: {loQueHay(cuenta.maples, cuenta.sueltos)}.</p></>
                : <p className="text-tinta/60">Poné en qué los dividiste.</p>}
          </div>
          <Boton type="submit" className="w-full @lg:w-auto" disabled={!cargo || cuenta.faltan > 0} cargando={h.guardando === 'dividir'}>Anotar lo que dividí</Boton>
        </div>
        {h.avisoDe('dividir')}
        <div className="mt-3"><AvisoStock d={d} /></div>
      </form>
    </Tarjeta>
  );
}

export function HuevosFiambreria({ onPorRecibir }: { onPorRecibir?: (n: number) => void }) {
  const h = useHuevos(onPorRecibir);
  const { confirmar, dialogo } = useConfirmar();
  return (
    <>
      <Marco h={h}>
        {(d) => (
          <DosColumnas
            izquierda={<>
              {d.porRecibir.map((p) => <Recibir key={p.id} p={p} h={h} />)}
              <Dividir key={d.sucursalId} d={d} h={h} />
            </>}
            derecha={<>
              <Hoy d={d} />
              <Divisiones d={d} h={h} confirmar={confirmar} />
              <Pases d={d} h={h} titulo="Lo que te pasaron" confirmar={confirmar} />
            </>}
          />
        )}
      </Marco>
      {dialogo}
    </>
  );
}

/** Cuántos pases esperan que fiambrería los reciba (para avisar aunque esté en otra pestaña). */
export function useHuevosPorRecibir(prendido: boolean): [number, (n: number) => void] {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!prendido) return;
    const mirar = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const d = await api<Datos | DatosDeUna>('GET', { recurso: 'huevos' });
        if ('porRecibir' in d) setN(d.porRecibir.length);
      } catch { /* sin conexión: la próxima vuelta */ }
    };
    const primera = setTimeout(mirar, 0);
    const t = setInterval(mirar, 30_000);
    document.addEventListener('visibilitychange', mirar);
    return () => { clearTimeout(primera); clearInterval(t); document.removeEventListener('visibilitychange', mirar); };
  }, [prendido]);
  return [n, setN];
}
