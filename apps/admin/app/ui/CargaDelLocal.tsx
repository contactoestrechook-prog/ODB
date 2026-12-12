'use client';

import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Aviso, Boton, Cargando, Confirmar, Entrada, Etiqueta, Modal, TablaResponsiva, Tarjeta, clasesBoton, unir, type ColumnaTabla, type TonoEtiqueta } from './kit';
import { fecha, fechaHora, hora, numero, pesos } from '../lib/formato';
import { textoDelArchivo } from '../lib/puesta-al-dia';
import { ARCHIVOS_QUE_SE_USAN, cuerpoDeCarga, leerCarga, type CargaLeida, type Decision, type LocalDeCarga, type TipoDeArchivo } from '../lib/carga-del-local';

// ACTUALIZAR STOCK Y PRECIOS (Leandro, 12/12/2026: «un módulo para que puedan subir ellos
// archivos como los que subo por acá y se actualice stock y lista de precios, solo dueños»).
//
// Quién la usa: un dueño, en la compu donde bajó los archivos del sistema del local.
// Qué viene a hacer: que NÚCLEO quede con el stock y los precios de ese sistema.
// Qué decide: mira qué cambia y aprieta «Aplicar»; si un producto nuevo se parece a uno
// que NÚCLEO ya tenía, dice si es el mismo.
//
// Tres pasos, siempre a la vista: 1 subir los archivos · 2 mirar qué cambia · 3 aplicar.
// Los archivos se leen en el navegador (lib/carga-del-local.ts); la API arma el plan y lo
// muestra ANTES de tocar nada; «Aplicar» lo hace todo o nada y después lo compara con los
// archivos. Las reglas están en apps/api/src/abastecimiento/carga-del-local.ts.

export type EstadoDeCarga = {
  locales: LocalDeCarga[];
  ultimas: { id: number; cuando: string; quien: string | null; local: string; corte: string | null; stock: number; ventas: number; precios: number | null; nuevos: number | null }[];
};

type Ojo = 'debajo_del_costo' | 'mas_de_10_veces_el_costo' | null;
type Simulacion = {
  local: { sucursalId: string; nombre: string };
  mandaLaLista: boolean;
  corte: string;
  frenos: string[];
  avisos: string[];
  hayCambios: boolean;
  stock: {
    conProducto: number; ajustes: number; suben: number; bajan: number; unidadesSuben: number; unidadesBajan: number; quedanEnCero: number;
    igualAlLocal: number; conReservas: number; negativosACero: number;
    cambios: { sku: string; nombre: string; antes: number; queda: number; local: number; reservado: number }[];
  };
  ventas: { desde: string | null; hasta: string | null; dias: number; renglones: number; unidades: number; sinArchivo: boolean };
  precios: { sku: string; nombre: string; antes: number | null; precio: number; costo: number; ojo: Ojo; aMano: boolean }[] | null;
  nuevos: { codigo: string; nombre: string; precio: number; stock: number; barras: number; sinCategoria: boolean }[] | null;
  unidos: { codigo: string; nombreLocal: string; sku: string; nombreNucleo: string; motivo: string }[];
  dudas: { codigo: string; nombreLocal: string; precio: number; sku: string; nombreNucleo: string; ocupado: boolean }[];
  barras: { nuevas: number; deCaja: number } | null;
  costos: number;
  fuera: {
    preciosDeRelleno: { codigo: string; nombre: string; precioLocal: number; precioNucleo: number | null }[];
    nuevosSinPrecio: { codigo: string; nombre: string; precioLocal: number | null }[];
    nuevosSinLugar: { codigo: string; nombre: string; sku: string }[];
    repetidosConDosPrecios: { codigo: string; nombre: string }[];
    deBajaConStock: { codigo: string; nombre: string; stock: number }[];
    barrasDeOtroProducto: { barra: string; codigo: string; nombre: string; nombreDelOtro: string }[];
    barrasEnDosArticulos: { barra: string; codigo: string; nombre: string }[];
    barrasUnidadYCaja: { barra: string; codigo: string; nombre: string; unidades: number }[];
  } | null;
  repetidos: { codigo: string; nombres: string[]; mismoArticulo: boolean; mismoPrecio: boolean }[];
  soloEnEsteLocal: { codigo: string; nombre: string; stock: number }[];
};

type Resultado = {
  local: { nombre: string }; corte: string;
  stock_ajustes: number; ventas_renglones: number; precios: number; altas: number; unidos: number; barras_nuevas: number; barras_de_caja: number; costos: number;
  control: {
    comparados: number; iguales: number; explicados: number; cantidadSinExplicar: number;
    sinExplicar: { nombre: string; local: number; nucleo: number }[];
    quedo: { precios: number; nuevos: number; barras: number } | null;
  };
};

// ---------- cómo se escriben los números ----------
const miles = (n?: number | null) => numero(Math.round(n ?? 0));
const cant = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 });
const plata = (v: number | null | undefined) => (v == null ? 'sin precio' : pesos(v, { decimales: !Number.isInteger(v) }));
const tantos = (n: number, uno: string, varios = `${uno}s`) => `${miles(n)} ${n === 1 ? uno : varios}`;
const diaYHora = (iso?: string | null) => (iso ? `${fecha(iso, 'corta')} a las ${hora(iso)}` : 'sin fecha');
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cambioEnPorciento = (antes: number | null, ahora: number) => (antes ? ((ahora - antes) / antes) * 100 : null);
const porciento = (p: number | null) => (p == null ? 'nuevo' : `${p > 0 ? '+' : ''}${p.toLocaleString('es-AR', { maximumFractionDigits: Math.abs(p) < 10 ? 1 : 0 })} %`);

// ---------- una lista entera, en una ventana ----------
type FilaLista = { clave: string; nombre: string; bajo?: string; a?: string; b?: string; c?: string; etiquetas?: { texto: string; tono: TonoEtiqueta }[] };
type Ventana = { titulo: string; descripcion?: string; encabezados: { nombre: string; a?: string; b?: string; c?: string }; filas: FilaLista[] };

function ListaEnVentana({ ventana, onCerrar }: { ventana: Ventana; onCerrar: () => void }) {
  const [busca, setBusca] = useState('');
  const [tope, setTope] = useState(100);
  const filas = useMemo(() => {
    const k = sinTildes(busca.trim());
    return k ? ventana.filas.filter((f) => sinTildes(`${f.nombre} ${f.bajo ?? ''}`).includes(k)) : ventana.filas;
  }, [ventana, busca]);
  const e = ventana.encabezados;
  const columnas: ColumnaTabla<FilaLista>[] = [
    {
      clave: 'nombre', titulo: e.nombre, principal: true,
      celda: (f) => (
        <div className="min-w-0">
          <p className="text-sm text-tinta">{f.nombre}</p>
          {f.bajo && <p className="text-xs text-tinta/60">{f.bajo}</p>}
          {f.etiquetas && f.etiquetas.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{f.etiquetas.map((t) => <Etiqueta key={t.texto} tono={t.tono}>{t.texto}</Etiqueta>)}</p>}
        </div>
      ),
    },
    ...(['a', 'b', 'c'] as const).filter((k) => e[k]).map((k): ColumnaTabla<FilaLista> => ({ clave: k, titulo: e[k], celda: (f) => f[k] ?? '', importe: true })),
  ];
  return (
    <Modal abierto onCerrar={onCerrar} titulo={ventana.titulo} descripcion={ventana.descripcion} ancho="ancho" pie={<Boton variante="secundario" onClick={onCerrar}>Cerrar</Boton>}>
      <div className="space-y-3">
        {ventana.filas.length > 10 && (
          <Entrada type="search" aria-label="Buscar en la lista" placeholder="Buscar por nombre o código" value={busca} onChange={(ev) => { setBusca(ev.target.value); setTope(100); }} />
        )}
        <TablaResponsiva etiqueta={ventana.titulo} filas={filas.slice(0, tope)} claveFila="clave" columnas={columnas} sinMarco
          vacio={<p className="py-6 text-center text-sm text-tinta/60">Nada con ese nombre.</p>} />
        {filas.length > tope && (
          <div className="flex justify-center">
            <Boton variante="secundario" tamano="chico" onClick={() => setTope((t) => t + 200)}>Ver más ({miles(filas.length - tope)} que faltan)</Boton>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------- un número que se toca y abre su lista ----------
function Cifra({ rotulo, valor, sub, onVer, apagada }: { rotulo: string; valor: string; sub?: ReactNode; onVer?: () => void; apagada?: boolean }) {
  const cuerpo = (
    <>
      <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">{rotulo}</span>
      <span className={unir('importe mt-1 block text-2xl font-semibold', apagada ? 'text-tinta/60' : 'text-tinta')}>{valor}</span>
      {sub && <span className="mt-0.5 block text-xs leading-snug text-tinta/70">{sub}</span>}
      {onVer && <span className="mt-2 block text-xs font-semibold text-marca">Ver la lista</span>}
    </>
  );
  const clases = 'block min-w-0 rounded-xl border border-black/[0.06] bg-white px-3.5 py-3 text-left';
  return onVer
    ? <button type="button" onClick={onVer} className={unir(clases, 'cursor-pointer transition hover:border-black/15 hover:bg-crema-claro focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca active:scale-[0.98]')}>{cuerpo}</button>
    : <div className={clases}>{cuerpo}</div>;
}

const Paso = ({ n, titulo, hecho }: { n: number; titulo: string; hecho?: boolean }) => (
  <div className="flex items-center gap-2.5">
    <span className={unir('grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold', hecho ? 'bg-ok-suave text-ok' : 'bg-tinta text-white')}>{n}</span>
    <h2 className="text-base font-semibold text-tinta">{titulo}</h2>
  </div>
);

// ---------- las listas de cada cosa ----------
function listaDeStock(sim: Simulacion): Ventana {
  return {
    titulo: `Stock de ${sim.local.nombre}: ${tantos(sim.stock.ajustes, 'producto cambia', 'productos cambian')}`,
    descripcion: 'Queda como dice el sistema del local, menos lo reservado para pedidos abiertos. Primero los cambios más grandes.',
    encabezados: { nombre: 'Producto', a: 'Tenía', b: 'Queda', c: 'Diferencia' },
    filas: sim.stock.cambios.map((c, i) => {
      const dif = c.queda - c.antes;
      return {
        clave: `${c.sku}-${i}`, nombre: c.nombre,
        bajo: [c.sku, c.reservado > 0 ? `el local dice ${cant(c.local)}; ${cant(c.reservado)} están reservadas para pedidos` : '', c.local < 0 ? `en el local figura en negativo (${cant(c.local)}): queda en cero` : ''].filter(Boolean).join(' · '),
        a: cant(c.antes), b: cant(c.queda), c: `${dif > 0 ? '+' : ''}${cant(Math.round(dif * 1000) / 1000)}`,
      };
    }),
  };
}

function listaDePrecios(sim: Simulacion, cuales: 'todos' | 'a_mano' | 'para_mirar'): Ventana {
  const precios = (sim.precios ?? []).filter((p) => (cuales === 'a_mano' ? p.aMano : cuales === 'para_mirar' ? !!p.ojo : true));
  const ordenados = [...precios].sort((x, y) => Math.abs(cambioEnPorciento(y.antes, y.precio) ?? 1e9) - Math.abs(cambioEnPorciento(x.antes, x.precio) ?? 1e9));
  return {
    titulo: cuales === 'a_mano' ? `Precios cambiados a mano en NÚCLEO: ${miles(precios.length)}`
      : cuales === 'para_mirar' ? `Precios para mirar: ${miles(precios.length)}`
      : `Lista de precios: ${tantos(precios.length, 'precio cambia', 'precios cambian')}`,
    descripcion: cuales === 'a_mano' ? 'Alguien los cambió en NÚCLEO después de la última actualización. Vuelven al precio del sistema del local: si el cambio vale, hay que hacerlo allá.'
      : cuales === 'para_mirar' ? 'Quedan por debajo del costo o a más de diez veces el costo. Se copian igual, porque manda el sistema del local: si alguno está mal, se corrige allá.'
      : 'El precio de la lista 1 del sistema del local pasa a ser el precio Minorista. Primero los cambios más grandes.',
    encabezados: { nombre: 'Producto', a: 'Antes', b: 'Ahora', c: 'Cambio' },
    filas: ordenados.map((p, i) => ({
      clave: `${p.sku}-${i}`, nombre: p.nombre, bajo: `${p.sku}${p.costo > 1 ? ` · costo ${plata(p.costo)}` : ''}`,
      a: plata(p.antes), b: plata(p.precio), c: porciento(cambioEnPorciento(p.antes, p.precio)),
      etiquetas: [
        ...(p.ojo === 'debajo_del_costo' ? [{ texto: 'Debajo del costo', tono: 'error' as const }] : []),
        ...(p.ojo === 'mas_de_10_veces_el_costo' ? [{ texto: 'Más de 10 veces el costo', tono: 'atencion' as const }] : []),
        ...(p.aMano ? [{ texto: 'Cambiado a mano en NÚCLEO', tono: 'info' as const }] : []),
      ],
    })),
  };
}

function listaDeNuevos(sim: Simulacion): Ventana {
  return {
    titulo: `Productos nuevos: ${miles((sim.nuevos ?? []).length + sim.unidos.length)}`,
    descripcion: 'Están en el sistema del local y NÚCLEO no los tenía. Entran con su precio, su stock y sus códigos de barras.',
    encabezados: { nombre: 'Producto', a: 'Precio', b: 'Stock', c: 'Barras' },
    filas: [
      ...(sim.nuevos ?? []).map((n) => ({
        clave: `n-${n.codigo}`, nombre: n.nombre, bajo: `Código ${n.codigo}`, a: plata(n.precio), b: cant(n.stock), c: miles(n.barras),
        etiquetas: n.sinCategoria ? [{ texto: 'Entra sin categoría', tono: 'neutro' as const }] : [],
      })),
      ...sim.unidos.map((u) => ({
        clave: `u-${u.codigo}`, nombre: u.nombreLocal, bajo: `Código ${u.codigo} · NÚCLEO ya lo tenía, cargado desde una factura, como «${u.nombreNucleo}» (${u.sku})`,
        etiquetas: [{ texto: 'No se duplica: se une con el que ya estaba', tono: 'ok' as const }],
      })),
    ],
  };
}

type GrupoFuera = { clave: string; titulo: string; porQue: string; filas: FilaLista[] };

function loQueNoSeToca(sim: Simulacion): GrupoFuera[] {
  const f = sim.fuera;
  const distintos = sim.repetidos.filter((r) => !r.mismoArticulo);
  const dosVeces = sim.repetidos.filter((r) => r.mismoArticulo && !r.mismoPrecio);
  const grupos: GrupoFuera[] = [
    {
      clave: 'repetidos', titulo: 'Códigos que el sistema del local usa para dos artículos distintos',
      porQue: 'No se les toca el stock, el precio ni las barras: no se sabe de cuál de los dos es cada dato. Se arregla en el sistema del local, poniéndole otro código a uno de los dos.',
      filas: distintos.map((r) => ({ clave: r.codigo, nombre: `Código ${r.codigo}`, bajo: r.nombres.join(' · ') })),
    },
    {
      clave: 'dos-veces', titulo: 'El mismo artículo cargado dos veces en el sistema del local',
      porQue: 'El stock de los dos renglones se suma. El precio no se toca hasta que quede uno solo, porque tienen dos precios distintos.',
      filas: dosVeces.map((r) => ({ clave: r.codigo, nombre: r.nombres[0], bajo: `Código ${r.codigo}` })),
    },
    {
      clave: 'relleno', titulo: 'Precios de relleno',
      porQue: 'En el sistema del local tienen $0 o $0,01: eso no es un precio y no se copia. En NÚCLEO queda el precio que tenían.',
      filas: (f?.preciosDeRelleno ?? []).map((p) => ({ clave: p.codigo, nombre: p.nombre, bajo: `Código ${p.codigo} · en el local: ${plata(p.precioLocal)} · en NÚCLEO: ${plata(p.precioNucleo)}` })),
    },
    {
      clave: 'sin-precio', titulo: 'Artículos nuevos sin precio',
      porQue: 'No se crean en NÚCLEO hasta que tengan un precio en el sistema del local.',
      filas: (f?.nuevosSinPrecio ?? []).map((p) => ({ clave: p.codigo, nombre: p.nombre || 'Sin nombre', bajo: `Código ${p.codigo}` })),
    },
    {
      clave: 'sin-lugar', titulo: 'Artículos nuevos que no se pudieron crear',
      porQue: 'En NÚCLEO ya hay otro producto con ese código interno. Avisale a MetoGroup.',
      filas: (f?.nuevosSinLugar ?? []).map((p) => ({ clave: p.codigo, nombre: p.nombre, bajo: `Código ${p.codigo}` })),
    },
    {
      clave: 'de-baja', titulo: 'Dados de baja en NÚCLEO que el local tiene con stock',
      porQue: 'En NÚCLEO están dados de baja y no se les carga stock. Si se volvieron a vender, hay que activarlos de nuevo en Productos.',
      filas: (f?.deBajaConStock ?? []).map((p) => ({ clave: p.codigo, nombre: p.nombre, bajo: `Código ${p.codigo} · el local tiene ${cant(p.stock)}` })),
    },
    {
      clave: 'solo-aca', titulo: 'Artículos que están solo en el sistema de este local',
      porQue: 'El catálogo sale del sistema de Saint Thomas. Estos no están allá, así que NÚCLEO no los tiene y no se les carga stock.',
      filas: sim.soloEnEsteLocal.map((p) => ({ clave: p.codigo, nombre: p.nombre, bajo: `Código ${p.codigo} · el local tiene ${cant(p.stock)}` })),
    },
    {
      clave: 'barra-de-otro', titulo: 'Códigos de barras que en NÚCLEO son de otro producto',
      porQue: 'Una barra no se cambia sola de producto. Si en NÚCLEO está mal puesta, se corrige en la ficha del producto.',
      filas: (f?.barrasDeOtroProducto ?? []).map((b, i) => ({ clave: `${b.barra}-${i}`, nombre: b.nombre, bajo: `Barra ${b.barra} · en NÚCLEO es de «${b.nombreDelOtro || 'otro producto'}»` })),
    },
    {
      clave: 'barra-en-dos', titulo: 'Códigos de barras que el sistema del local tiene en dos artículos',
      porQue: 'No se sabe de cuál de los dos es. No se cargan hasta que queden en uno solo.',
      filas: (f?.barrasEnDosArticulos ?? []).map((b, i) => ({ clave: `${b.barra}-${i}`, nombre: b.nombre, bajo: `Barra ${b.barra} · código ${b.codigo}` })),
    },
    {
      clave: 'barra-unidad-caja', titulo: 'Barras que el local tiene como unidad y como caja a la vez',
      porQue: 'Se dejan como están en NÚCLEO.',
      filas: (f?.barrasUnidadYCaja ?? []).map((b, i) => ({ clave: `${b.barra}-${i}`, nombre: b.nombre, bajo: `Barra ${b.barra} · figura como unidad y como caja de ${cant(b.unidades)}` })),
    },
  ];
  return grupos.filter((g) => g.filas.length > 0);
}

async function pedir(que: 'simular' | 'aplicar', cuerpo: unknown) {
  const r = await fetch(`/api/carga-local?que=${que}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message ?? 'El servidor no pudo con la carga');
  return j;
}

const DETALLE_DEL_ARCHIVO: Record<string, (l: CargaLeida) => string | null> = {
  stock: (l) => (l.stock ? `${tantos(l.stock.lineas, 'producto')} de ${l.local?.sucursal ?? l.stock.sucursal} · corte del ${diaYHora(l.stock.corte)}` : null),
  articulos: (l) => (l.articulos ? tantos(l.articulos.lineas, 'artículo') : null),
  ventas: (l) => (l.ventas ? `${tantos(l.ventas.lineas, 'renglón de ticket', 'renglones de ticket')} · llega hasta el ${fecha(l.ventas.hasta, 'corta')}` : null),
  barras: (l) => (l.barras ? tantos(l.barras.lineas, 'código de barras', 'códigos de barras') : null),
};
const SI_FALTA: Partial<Record<TipoDeArchivo, string>> = {
  ventas: 'No lo subiste: esta vez las ventas no se actualizan.',
  barras: 'No lo subiste: los productos nuevos quedan sin código de barras hasta la próxima.',
};

/** Los mismos archivos de la última actualización de ese local: no hay nada que simular. */
const yaEstanCargados = (l: CargaLeida) => !!(l.local?.ultimoCorte && l.stock?.corte && Date.parse(l.local.ultimoCorte) === Date.parse(l.stock.corte));

export function CargaDelLocal({ inicial }: { inicial: EstadoDeCarga }) {
  const [estado, setEstado] = useState(inicial);
  const [leyendo, setLeyendo] = useState(false);
  const [sobre, setSobre] = useState(false);
  const [leida, setLeida] = useState<CargaLeida | null>(null);
  const [decisiones, setDecisiones] = useState<Record<string, Decision>>({});
  const [sim, setSim] = useState<Simulacion | null>(null);
  const [simulando, setSimulando] = useState(false);
  const [error, setError] = useState('');
  const [ventana, setVentana] = useState<Ventana | null>(null);
  const [verFuera, setVerFuera] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const turno = useRef(0);

  const local = leida?.local ?? null;
  const yaCargados = !!leida && yaEstanCargados(leida);
  const cuerpo = useMemo(() => (leida && !yaCargados ? cuerpoDeCarga(leida, decisiones) : null), [leida, decisiones, yaCargados]);

  async function elegir(lista: FileList | File[] | null) {
    const archivos = [...(lista ?? [])];
    if (!archivos.length) return;
    turno.current++;
    setError(''); setResultado(null); setSim(null); setDecisiones({}); setVerFuera(false); setLeida(null);
    setLeyendo(true);
    try {
      const elegidos = [];
      for (const a of archivos) elegidos.push({ nombre: a.name, texto: textoDelArchivo(await a.arrayBuffer()) });
      const l = leerCarga(elegidos, estado.locales);
      setLeida(l);
      void simular(l, {});
    } catch {
      setError('No pude leer los archivos. Probá elegirlos de nuevo.');
    } finally {
      setLeyendo(false);
    }
  }

  // con los archivos leídos (y cada vez que contesta una duda) se simula solo: todavía no se toca nada
  async function simular(l: CargaLeida, d: Record<string, Decision>) {
    const paraSimular = yaEstanCargados(l) ? null : cuerpoDeCarga(l, d);
    if (!paraSimular) return;
    const mio = ++turno.current;
    setSimulando(true); setError('');
    try {
      const j = await pedir('simular', paraSimular);
      if (mio === turno.current) setSim(j as Simulacion);
    } catch (e) {
      if (mio === turno.current) { setSim(null); setError(e instanceof Error ? e.message : 'No pude calcular qué cambia'); }
    } finally {
      if (mio === turno.current) setSimulando(false);
    }
  }

  function decidir(codigo: string, d: Decision) {
    const nuevas = { ...decisiones, [codigo]: d };
    setDecisiones(nuevas);
    if (leida) void simular(leida, nuevas);
  }

  async function aplicar() {
    if (!cuerpo) return;
    try {
      const hecho = (await pedir('aplicar', cuerpo)) as Resultado;
      setResultado(hecho);
      turno.current++;
      setLeida(null); setSim(null); setDecisiones({});
      const r = await fetch('/api/carga-local', { cache: 'no-store' }).catch(() => null);
      if (r?.ok) setEstado(await r.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pude aplicar la carga');
    } finally {
      setConfirmar(false);
    }
  }

  function empezarDeNuevo() {
    turno.current++;
    setLeida(null); setSim(null); setDecisiones({}); setError(''); setVerFuera(false);
  }

  const soltar = (ev: DragEvent<HTMLDivElement>) => { ev.preventDefault(); setSobre(false); if (!leyendo) elegir(ev.dataTransfer.files); };

  const s = sim?.stock;
  const v = sim?.ventas;
  const precios = sim?.precios ?? null;
  const aMano = precios?.filter((p) => p.aMano).length ?? 0;
  const paraMirar = precios?.filter((p) => p.ojo).length ?? 0;
  const nuevos = (sim?.nuevos?.length ?? 0) + (sim?.unidos.length ?? 0);
  const fuera = useMemo(() => (sim ? loQueNoSeToca(sim) : []), [sim]);
  const dudas = sim?.dudas ?? [];
  const sePuede = !!sim && !sim.frenos.length && !dudas.length && sim.hayCambios && !simulando;
  const noHacenFalta = leida?.archivos.filter((a) => a.estado === 'no_hace_falta') ?? [];
  const noSeReconocen = leida?.archivos.filter((a) => a.estado === 'no_se_reconoce') ?? [];
  const c = resultado?.control;
  const quedoMal = !!c && (c.cantidadSinExplicar > 0 || !!(c.quedo && (c.quedo.precios || c.quedo.nuevos || c.quedo.barras)));

  return (
    <>
      {/* ---------- lo que se acaba de aplicar ---------- */}
      {resultado && (
        <Aviso tono={quedoMal ? 'atencion' : 'ok'} titulo={`Listo: ${resultado.local.nombre} quedó con los archivos del ${diaYHora(resultado.corte)}`}>
          <ul className="mt-1 space-y-0.5">
            <li>Stock corregido en {tantos(resultado.stock_ajustes, 'producto')}.</li>
            <li>{resultado.ventas_renglones ? `Ventas cargadas: ${tantos(resultado.ventas_renglones, 'renglón', 'renglones')}.` : 'Ventas: no había días nuevos para cargar.'}</li>
            {(resultado.precios > 0 || resultado.altas > 0 || resultado.unidos > 0 || resultado.barras_nuevas > 0) && (
              <li>
                {[
                  resultado.precios ? tantos(resultado.precios, 'precio cambiado', 'precios cambiados') : '',
                  resultado.altas ? tantos(resultado.altas, 'producto nuevo', 'productos nuevos') : '',
                  resultado.unidos ? `${tantos(resultado.unidos, 'producto unido', 'productos unidos')} con uno que ya estaba` : '',
                  resultado.barras_nuevas ? tantos(resultado.barras_nuevas, 'código de barras nuevo', 'códigos de barras nuevos') : '',
                ].filter(Boolean).join(' · ')}.
              </li>
            )}
            {c && !quedoMal && (
              <li>
                Controlado contra los archivos: {tantos(c.iguales, 'producto')} con el mismo stock que el local
                {c.explicados > 0 && <> y {miles(c.explicados)} distintos por pedidos reservados o por negativos que quedaron en cero</>}
                {c.quedo && <>; ningún precio ni producto pendiente</>}.
              </li>
            )}
          </ul>
        </Aviso>
      )}
      {resultado && quedoMal && c && (
        <Aviso tono="error" titulo="Algo no quedó igual a los archivos: avisale a MetoGroup antes de usar estos datos">
          <ul className="mt-1 space-y-0.5">
            {c.cantidadSinExplicar > 0 && <li>{tantos(c.cantidadSinExplicar, 'producto quedó', 'productos quedaron')} con un stock distinto al del local sin motivo ({c.sinExplicar.slice(0, 4).map((d) => `${d.nombre}: el local dice ${cant(d.local)} y NÚCLEO ${cant(d.nucleo)}`).join(' · ')}).</li>}
            {c.quedo && c.quedo.precios > 0 && <li>{tantos(c.quedo.precios, 'precio quedó', 'precios quedaron')} sin cambiar.</li>}
            {c.quedo && c.quedo.nuevos > 0 && <li>{tantos(c.quedo.nuevos, 'producto nuevo quedó', 'productos nuevos quedaron')} sin entrar.</li>}
            {c.quedo && c.quedo.barras > 0 && <li>{tantos(c.quedo.barras, 'código de barras quedó', 'códigos de barras quedaron')} sin cargar.</li>}
          </ul>
        </Aviso>
      )}

      {/* ---------- de cuándo es lo que tiene NÚCLEO ---------- */}
      <Tarjeta className="space-y-2.5">
        <h2 className="text-base font-semibold text-tinta">De cuándo es lo que tiene NÚCLEO</h2>
        <ul className="divide-y divide-black/[0.06]">
          {estado.locales.map((l) => (
            <li key={l.sucursalId} className="grid items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[7rem_1fr_auto]">
              <span className="text-sm font-semibold text-tinta">{l.sucursal}</span>
              <span className="min-w-0 text-sm text-tinta/80">
                {l.ultimoCorte ? <>Stock{l.mandaLaLista ? ' y precios' : ''} del <b className="font-semibold text-tinta">{diaYHora(l.ultimoCorte)}</b></> : 'Todavía no se actualizó'}
                {l.ventasHasta && <> · ventas hasta el {fecha(l.ventasHasta, 'corta')}</>}
              </span>
              {l.mandaLaLista && <Etiqueta tono="info" className="justify-self-start">De acá sale la lista de precios</Etiqueta>}
            </li>
          ))}
        </ul>
      </Tarjeta>

      {/* ---------- 1. los archivos ---------- */}
      <Tarjeta className="space-y-3">
        <Paso n={1} titulo="Subí los archivos del local" hecho={!!leida && !leida.errores.length} />
        {!leida ? (
          <>
            <p className="text-sm leading-snug text-tinta/80">
              Bajá los archivos del sistema del local (el Crack), como siempre, y elegilos <b className="font-semibold text-tinta">todos juntos</b>. Tienen que ser de un solo local y de la misma bajada. Hasta que aprietes «Aplicar» no se toca nada.
            </p>
            <div
              onDragOver={(ev) => { ev.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={soltar}
              className={unir('flex flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-7 text-center transition', sobre ? 'border-marca bg-marca-suave' : 'border-black/15 bg-crema-claro')}
            >
              {leyendo ? <Cargando texto="Leyendo los archivos…" /> : (
                <>
                  <label className={clasesBoton({ variante: 'primario', className: 'cursor-pointer' })}>
                    Elegir los archivos
                    <input type="file" multiple accept=".csv,text/csv" className="sr-only" onChange={(ev) => { elegir(ev.target.files); ev.target.value = ''; }} />
                  </label>
                  <p className="text-xs text-tinta/60">o arrastralos hasta acá</p>
                </>
              )}
            </div>
            <ul className="grid gap-x-6 gap-y-1 text-xs text-tinta/70 sm:grid-cols-2">
              {ARCHIVOS_QUE_SE_USAN.map((a) => (
                <li key={a.tipo}><b className="font-semibold text-tinta">{a.nombre}</b> ({a.archivo}){a.obligatorio ? '' : ', si lo tenés'}: {a.paraQue}</li>
              ))}
            </ul>
            <p className="text-xs text-tinta/60">Los otros archivos de la bajada (clientes, cuenta corriente, proveedores) no hacen falta acá: si los elegís igual, no pasa nada.</p>
          </>
        ) : (
          <>
            <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.06] bg-white">
              {ARCHIVOS_QUE_SE_USAN.map((a) => {
                const subido = leida.archivos.find((x) => x.tipo === a.tipo);
                const detalle = DETALLE_DEL_ARCHIVO[a.tipo]?.(leida) ?? null;
                return (
                  <li key={a.tipo} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 px-3.5 py-2.5 sm:grid-cols-[9rem_1fr_auto]">
                    <span className="text-sm font-semibold text-tinta">{a.nombre}</span>
                    <span className="order-3 col-span-2 min-w-0 text-sm text-tinta/80 sm:order-none sm:col-span-1">
                      {detalle ?? (subido ? subido.nombre : SI_FALTA[a.tipo] ?? 'No lo subiste.')}
                      {detalle && subido && <span className="block truncate text-xs text-tinta/60">{subido.nombre}</span>}
                    </span>
                    {detalle ? <Etiqueta tono="ok">Leído</Etiqueta> : subido ? <Etiqueta tono="error">Con problemas</Etiqueta> : <Etiqueta tono={a.obligatorio ? 'error' : 'atencion'}>Falta</Etiqueta>}
                  </li>
                );
              })}
            </ul>
            {noHacenFalta.length > 0 && <p className="text-xs text-tinta/60">No hacen falta para esto y no se usan: {noHacenFalta.map((a) => a.nombre).join(', ')}.</p>}
            {noSeReconocen.length > 0 && <p className="text-xs text-tinta/60">No son archivos del sistema del local y no se usan: {noSeReconocen.map((a) => a.nombre).join(', ')}.</p>}
            {leida.errores.map((e) => <Aviso key={e} tono="error">{e}</Aviso>)}
            {yaCargados && !leida.errores.length && (
              <Aviso tono="info" titulo="Estos archivos ya están cargados">
                Son los del {diaYHora(leida.stock?.corte)}, los mismos de la última actualización de {local?.sucursal}. Para actualizar de nuevo, bajá otros del sistema del local.
              </Aviso>
            )}
            <div className="flex justify-end">
              <Boton variante="secundario" tamano="chico" onClick={empezarDeNuevo}>Elegir otros archivos</Boton>
            </div>
          </>
        )}
      </Tarjeta>

      {error && <Aviso tono="error">{error}</Aviso>}

      {/* ---------- 2. qué va a cambiar ---------- */}
      {cuerpo && (simulando || sim) && (
        <Tarjeta className="space-y-3">
          <Paso n={2} titulo={`Mirá qué va a cambiar en ${local?.sucursal ?? 'el local'}`} />
          {simulando && !sim && <Cargando texto="Comparando los archivos con NÚCLEO…" />}

          {sim && sim.frenos.length > 0 && sim.frenos.map((f) => <Aviso key={f} tono="error">{f}</Aviso>)}

          {sim && s && v && sim.frenos.length === 0 && (
            <div className={unir('space-y-3', simulando && 'opacity-60')}>
              {/* lo que solo el dueño puede contestar */}
              {dudas.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-atencion/40 bg-atencion-suave px-3.5 py-3">
                  <p className="text-sm font-semibold text-tinta">Antes de seguir: {dudas.length === 1 ? 'hay un producto nuevo que se parece' : `hay ${dudas.length} productos nuevos que se parecen`} a uno que NÚCLEO ya tenía</p>
                  <p className="text-xs leading-snug text-tinta/70">Si es el mismo, se unen y no queda duplicado. Si es otro, se crea como producto nuevo.</p>
                  <ul className="space-y-2">
                    {dudas.map((d) => (
                      <li key={d.codigo} className="rounded-xl bg-white px-3 py-2.5">
                        <dl className="grid gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[9.5rem_1fr]">
                          <dt className="text-tinta/60">En el sistema del local</dt>
                          <dd className="text-tinta">{d.nombreLocal} <span className="text-tinta/60">· código {d.codigo} · {plata(d.precio)}</span></dd>
                          <dt className="text-tinta/60">En NÚCLEO</dt>
                          <dd className="text-tinta">{d.nombreNucleo} <span className="text-tinta/60">· {d.sku}</span></dd>
                        </dl>
                        {d.ocupado && <p className="mt-1.5 text-xs text-tinta/70">Ese producto de NÚCLEO ya lo uniste con otro artículo de esta lista: este tiene que ser otro.</p>}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {!d.ocupado && <Boton tamano="chico" variante="secundario" disabled={simulando} onClick={() => decidir(d.codigo, 'mismo')}>Sí, es el mismo</Boton>}
                          <Boton tamano="chico" variante="secundario" disabled={simulando} onClick={() => decidir(d.codigo, 'otro')}>No, es otro producto</Boton>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className={unir('grid gap-2.5 sm:grid-cols-2', sim.mandaLaLista && 'lg:grid-cols-4')}>
                <Cifra rotulo="Stock" valor={miles(s.ajustes)} apagada={!s.ajustes}
                  sub={s.ajustes ? <>{tantos(s.ajustes, 'producto cambia', 'productos cambian')}: {miles(s.bajan)} bajan, {miles(s.suben)} suben{s.quedanEnCero ? <> y {miles(s.quedanEnCero)} quedan en cero</> : null}</> : 'Ya está igual que el archivo'}
                  onVer={s.ajustes ? () => setVentana(listaDeStock(sim)) : undefined} />
                {precios && (
                  <Cifra rotulo="Lista de precios" valor={miles(precios.length)} apagada={!precios.length}
                    sub={precios.length ? <>{tantos(precios.length, 'precio cambia', 'precios cambian')}: {miles(precios.filter((p) => p.antes != null && p.precio > p.antes).length)} suben y {miles(precios.filter((p) => p.antes != null && p.precio < p.antes).length)} bajan</> : 'Ya está igual que el archivo'}
                    onVer={precios.length ? () => setVentana(listaDePrecios(sim, 'todos')) : undefined} />
                )}
                {sim.mandaLaLista && (
                  <Cifra rotulo="Productos nuevos" valor={miles(nuevos)} apagada={!nuevos}
                    sub={nuevos ? <>Entran con su precio, su stock y sus barras{sim.unidos.length ? <>; {miles(sim.unidos.length)} se {sim.unidos.length === 1 ? 'une' : 'unen'} con uno que ya estaba</> : null}{sim.barras?.nuevas ? <> · {tantos(sim.barras.nuevas, 'barra nueva', 'barras nuevas')} en productos que ya estaban</> : null}</>
                      : sim.barras?.nuevas ? <>{tantos(sim.barras.nuevas, 'código de barras nuevo', 'códigos de barras nuevos')} en productos que ya estaban</> : 'No hay artículos nuevos'}
                    onVer={nuevos ? () => setVentana(listaDeNuevos(sim)) : undefined} />
                )}
                <Cifra rotulo="Ventas" valor={miles(v.renglones)} apagada={!v.renglones}
                  sub={v.sinArchivo ? 'No subiste el archivo de ventas' : v.renglones ? <>{v.dias === 1 ? `Del ${fecha(v.desde, 'corta')}` : `Del ${fecha(v.desde, 'corta')} al ${fecha(v.hasta, 'corta')}`}: {miles(v.unidades)} unidades vendidas</> : 'No hay días completos nuevos: el día del corte entra con la próxima'} />
              </div>

              {!sim.mandaLaLista && (
                <Aviso tono="info">La lista de precios y los productos nuevos salen de los archivos de Saint Thomas. Con los de {sim.local.nombre} se actualizan su stock y sus ventas.</Aviso>
              )}
              {aMano > 0 && (
                <Aviso tono="atencion" titulo={`${tantos(aMano, 'precio que se cambió', 'precios que se cambiaron')} a mano en NÚCLEO ${aMano === 1 ? 'vuelve' : 'vuelven'} al precio del sistema del local`}
                  accion={<Boton tamano="chico" variante="secundario" onClick={() => setVentana(listaDePrecios(sim, 'a_mano'))}>Ver cuáles</Boton>}>
                  Manda el sistema del local: si el cambio vale, hay que hacerlo allá antes de aplicar.
                </Aviso>
              )}
              {paraMirar > 0 && (
                <Aviso tono="atencion" titulo={`${tantos(paraMirar, 'precio queda', 'precios quedan')} por debajo del costo o a más de diez veces el costo`}
                  accion={<Boton tamano="chico" variante="secundario" onClick={() => setVentana(listaDePrecios(sim, 'para_mirar'))}>Ver cuáles</Boton>}>
                  Se copian igual que están en el sistema del local. Si alguno está mal, se corrige allá.
                </Aviso>
              )}
              {sim.avisos.map((a) => <Aviso key={a} tono="atencion">{a}</Aviso>)}

              <p className="text-xs leading-snug text-tinta/70">
                El stock queda como dice el sistema del local: en {miles(s.igualAlLocal)} de {miles(s.conProducto)} productos, igual.
                {s.conReservas > 0 && <> En {miles(s.conReservas)} se descuenta lo reservado para pedidos abiertos.</>}
                {s.negativosACero > 0 && <> {miles(s.negativosACero)} que el local tiene en negativo quedan en cero.</>}
                {sim.costos > 0 && <> A {tantos(sim.costos, 'producto')} que no {sim.costos === 1 ? 'tenía' : 'tenían'} costo se le completa.</>}
                {sim.barras && sim.barras.deCaja > 0 && <> Se {sim.barras.deCaja === 1 ? 'saca' : 'sacan'} {tantos(sim.barras.deCaja, 'barra')} de caja que {sim.barras.deCaja === 1 ? 'estaba puesta' : 'estaban puestas'} como unidad.</>}
              </p>

              {fuera.length > 0 && (
                <div className="rounded-xl border border-black/[0.06] bg-crema-claro">
                  <button type="button" onClick={() => setVerFuera((x) => !x)} aria-expanded={verFuera}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca">
                    <span>Lo que no se toca ({tantos(fuera.reduce((n, g) => n + g.filas.length, 0), 'renglón', 'renglones')})</span>
                    <span className="text-xs font-semibold text-marca">{verFuera ? 'Ocultar' : 'Ver por qué'}</span>
                  </button>
                  {verFuera && (
                    <ul className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
                      {fuera.map((g) => (
                        <li key={g.clave} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-3.5 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-tinta"><b className="importe font-semibold">{miles(g.filas.length)}</b> · {g.titulo}</p>
                            <p className="text-xs leading-snug text-tinta/70">{g.porQue}</p>
                          </div>
                          <Boton tamano="chico" variante="secundario" onClick={() => setVentana({ titulo: `${g.titulo}: ${miles(g.filas.length)}`, descripcion: g.porQue, encabezados: { nombre: 'Cuál' }, filas: g.filas })}>Ver</Boton>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </Tarjeta>
      )}

      {/* ---------- 3. aplicar ---------- */}
      {cuerpo && sim && sim.frenos.length === 0 && (
        <Tarjeta className="space-y-3">
          <Paso n={3} titulo="Aplicá los cambios" />
          {!sim.hayCambios ? (
            <p className="text-sm text-tinta/80">Con estos archivos no hay nada para cambiar: NÚCLEO ya está igual.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
              <p className="mr-auto min-w-0 flex-1 text-sm leading-snug text-tinta/80">
                {dudas.length > 0 ? 'Falta contestar arriba si los productos parecidos son el mismo o son otro.' : 'Se aplica todo junto o no se aplica nada. Queda registrado quién lo hizo y con qué archivos.'}
              </p>
              <Boton onClick={() => setConfirmar(true)} disabled={!sePuede}>Aplicar</Boton>
            </div>
          )}
        </Tarjeta>
      )}

      {/* ---------- las últimas ---------- */}
      {estado.ultimas.length > 0 && (
        <Tarjeta relleno={false}>
          <div className="px-4 pt-4 sm:px-5 sm:pt-5">
            <h2 className="text-base font-semibold text-tinta">Últimas actualizaciones</h2>
          </div>
          <TablaResponsiva etiqueta="Últimas actualizaciones" sinMarco filas={estado.ultimas} claveFila="id"
            columnas={[
              { clave: 'cuando', titulo: 'Cuándo', celda: (u) => fechaHora(u.cuando), principal: true },
              { clave: 'local', titulo: 'Local', celda: (u) => u.local },
              { clave: 'quien', titulo: 'Quién', celda: (u) => u.quien ?? 'MetoGroup' },
              { clave: 'corte', titulo: 'Archivos del', celda: (u) => diaYHora(u.corte) },
              {
                clave: 'que', titulo: 'Qué cambió',
                celda: (u) => [
                  `${miles(u.stock)} de stock`, u.ventas ? `${miles(u.ventas)} de ventas` : '',
                  u.precios ? tantos(u.precios, 'precio') : '', u.nuevos ? tantos(u.nuevos, 'producto nuevo', 'productos nuevos') : '',
                ].filter(Boolean).join(' · '),
              },
            ]} />
        </Tarjeta>
      )}

      {ventana && <ListaEnVentana key={ventana.titulo} ventana={ventana} onCerrar={() => setVentana(null)} />}

      <Confirmar abierto={confirmar} titulo={`¿Actualizar ${local?.sucursal ?? 'el local'} con los archivos del ${diaYHora(sim?.corte)}?`} textoConfirmar="Sí, aplicar" onConfirmar={aplicar} onCancelar={() => setConfirmar(false)}>
        {sim && s && v && (
          <ul className="space-y-0.5">
            <li>Stock: {tantos(s.ajustes, 'producto cambia', 'productos cambian')}.</li>
            {precios && <li>Lista de precios: {tantos(precios.length, 'precio cambia', 'precios cambian')}.</li>}
            {sim.mandaLaLista && nuevos > 0 && <li>Productos nuevos: {miles(nuevos)}.</li>}
            <li>Ventas: {v.renglones ? tantos(v.renglones, 'renglón', 'renglones') : 'nada nuevo'}.</li>
          </ul>
        )}
      </Confirmar>
    </>
  );
}
