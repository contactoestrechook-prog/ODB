'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { numero } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import { borrarBorrador, guardarBorrador, haceCuantoGuardado, leerBorrador } from '../../lib/borrador-local';
import { cantidadEscrita } from '../../lib/rafaga-lector';
import { conLaFoto, conNombre, conProducto, cuentaDe, elegirProducto, faltaEn, formaDe, paraGuardar, seguirGuardada, type Corto, type Renglon, type Unidad } from '../../lib/recibir';
import { CamaraCodigo, vibrar } from '../CamaraCodigo';
import { prepararComprobante } from '../comprimirImagen';
import { Aviso, Boton, Campo, Chips, clasesBoton, Entrada, Etiqueta, FOCO, Girador, Modal, Selector, Tarjeta, unir, useConfirmar } from '../kit';
import { BuscarProducto } from './Producto';
import { cuandoFue, nombrePropio, nuevaClave, recepciones, subirFoto, YaCargada, type FotoLeida, type RecepcionGuardada } from './datos';
import { IconoCaja, IconoCamara, IconoDeshacer, IconoEditar, IconoLector, IconoPapel, IconoQuitar, IconoSumar, IconoTilde, IconoVolver, Talon } from './piezas';
import { Recibidas } from './Recibidas';
import { usePistola } from './usePistola';

// RECIBIR MERCADERÍA (rehecha el 1/12/2026). Leandro: «que ingresen por foto o tienen que
// escanear uno por uno y poner las cantidades»; «no se puede volver para atras»; «el boton rojo
// parece que es para seguir sumando productos y cierra la cuenta, poco intuitivo, rehacer»;
// «tienen que poder cargar productos de forma manual» (también al recibir).
//
//  · El botón rojo de arriba es «Agregar y seguir»: suma ESE producto y nada más.
//  · Terminar está aparte, abajo, y siempre pasa por un repaso del que se puede volver.
//  · Todo se puede deshacer o seguir cargando hasta que administración carga la factura.
//  · De las tres formas, lo que no está en el sistema se carga con el nombre escrito. Lo
//    resuelve administración: no se une por parecido ni se crea el producto.
//  · Queda en PREBODEGA y no suma al stock. Pasa a BODEGA con la factura, en Compras.
// La usan Recepción y Salón › Puerta de depósito.

const BORRADOR = 'recibir-mercaderia';
/** por dónde se empezó. Lo que se guarda es cómo se cargó de verdad (formaDe) */
type Forma = 'foto' | 'escaneo' | 'mano';
const TITULO: Record<Forma, string> = { foto: 'Recibir con una foto', escaneo: 'Recibir escaneando', mano: 'Recibir a mano' };
type Carga = {
  /** la guardada que se está corrigiendo o siguiendo */
  id: string | null; nro: number | null;
  clave: string; forma: Forma;
  proveedorId: string; sucursalId: string; comprobante: string; notas: string;
  lecturaId: string | null;
  /** lo que dice la foto ya está en los renglones: leerla otra vez repetiría lo que dice el papel */
  fotoLeida: boolean;
  renglones: Renglon[];
};
type Vista = 'inicio' | 'cargar' | 'repaso' | 'listo';

export function RecibirMercaderia({ proveedores, sucursales, sucursalPropia = null }: {
  proveedores: { id: string; nombre: string }[];
  sucursales: { id: string; nombre: string }[];
  sucursalPropia?: string | null;
}) {
  const suya = sucursalPropia ?? (sucursales.length === 1 ? sucursales[0].id : '');
  const nueva = useCallback((forma: Forma): Carga => ({
    id: null, nro: null, clave: nuevaClave(), forma, proveedorId: '', sucursalId: suya, comprobante: '', notas: '', lecturaId: null, fotoLeida: false, renglones: [],
  }), [suya]);

  const [vista, setVista] = useState<Vista>('inicio');
  const [carga, setCarga] = useState<Carga>(() => nueva('escaneo'));
  const [pendiente, setPendiente] = useState<{ en: number; datos: Carga } | null>(null);
  const [guardada, setGuardada] = useState<{ id: string; nro: number; cruzada: boolean } | null>(null);
  const [vuelta, setVuelta] = useState(0); // para volver a pedir la lista
  const [error, setError] = useState<string | null>(null);
  const { confirmar, pedirTexto, dialogo } = useConfirmar();

  // lo que quedó a medias en este aparato (una recarga, un corte de luz)
  useEffect(() => { setPendiente(leerBorrador<Carga>(BORRADOR)); }, []);
  useEffect(() => {
    if ((vista === 'cargar' || vista === 'repaso') && (carga.renglones.length || carga.lecturaId)) guardarBorrador(BORRADOR, carga);
  }, [vista, carga]);

  const cambiar = useCallback((x: Partial<Carga>) => setCarga((c) => ({ ...c, ...x })), []);
  const cambiarRenglones = useCallback((f: (r: Renglon[]) => Renglon[]) => setCarga((c) => ({ ...c, renglones: f(c.renglones) })), []);

  const empezar = (c: Carga) => { setCarga(c); setPendiente(null); setError(null); setVista('cargar'); };

  async function volverAlInicio() {
    // no se pierde nada: queda guardada en este aparato para seguirla
    setPendiente(carga.renglones.length || carga.lecturaId ? leerBorrador<Carga>(BORRADOR) ?? { en: Date.now(), datos: carga } : null);
    setError(null);
    setVista('inicio');
  }

  async function descartar() {
    if (!(await confirmar({ titulo: '¿Descartar lo que estabas cargando?', texto: 'Todavía no estaba guardado: se pierde lo que escaneaste o contaste.', variante: 'peligro', textoConfirmar: 'Descartar', textoCancelar: 'No, la sigo' }))) return;
    borrarBorrador(BORRADOR);
    setPendiente(null);
  }

  /** Abre una ya guardada; si hay algo en pantalla, se junta sin sumar cantidades. */
  async function seguir(id: string, conLoDePantalla = false) {
    setError(null);
    try {
      const r = await recepciones.pedir<RecepcionGuardada>({ recurso: 'una', id });
      if (!r.sePuedeCorregir) throw new Error('Esa recepción ya está cerrada con su factura. Si hay que cambiarla, la tiene que ver administración.');
      const enPantalla = conLoDePantalla ? carga.renglones : [];
      setCarga({
        id: r.id, nro: r.numero, clave: nuevaClave(), forma: conLoDePantalla ? carga.forma : r.forma ?? 'escaneo',
        proveedorId: r.proveedor?.id ?? '', sucursalId: r.sucursal?.id ?? suya, comprobante: r.comprobante,
        notas: r.notas ?? '', lecturaId: conLoDePantalla ? carga.lecturaId ?? r.lecturaId : r.lecturaId,
        // una guardada ya tiene lo que decía su foto, y no se guarda con una foto a medio leer
        fotoLeida: true,
        renglones: seguirGuardada(enPantalla, r),
      });
      setPendiente(null);
      setVista('cargar');
    } catch (e: any) { setError(e.message); }
  }

  async function deshacer(id: string, nro: number) {
    const motivo = await pedirTexto({
      titulo: `Deshacer la recepción #${nro}`, texto: 'Deja de contar. No cambia el stock, porque recibir no lo suma. Después se puede volver a poner.',
      variante: 'peligro', textoConfirmar: 'Deshacer', textoCancelar: 'Volver', campo: { etiqueta: '¿Por qué?', obligatorio: true },
    });
    if (!motivo) return false;
    try {
      await recepciones.hacer({ accion: 'anular', id, motivo });
      setVuelta((n) => n + 1);
      return true;
    } catch (e: any) { setError(e.message); return false; }
  }

  return (
    <div className="@container space-y-4">
      {dialogo}
      {error && vista !== 'repaso' && <Aviso tono="error">{error}</Aviso>}

      {vista === 'inicio' && (
        <>
          {pendiente && (
            <Aviso tono="atencion" titulo={`Tenés una recepción sin terminar, de ${haceCuantoGuardado(pendiente.en)}`}
              accion={<div className="flex flex-wrap gap-2">
                <Boton tamano="chico" onClick={() => empezar(pendiente.datos)}>Seguir cargando</Boton>
                <Boton tamano="chico" variante="fantasma" onClick={descartar}>Descartar</Boton>
              </div>}>
              <p>{proveedores.find((p) => p.id === pendiente.datos.proveedorId)?.nombre ?? 'Sin proveedor todavía'}</p>
              <p>{cuantos(pendiente.datos.renglones.length, 'producto')}</p>
            </Aviso>
          )}
          <section aria-labelledby="como-recibir" className="space-y-3">
            <div>
              <h2 id="como-recibir" className="text-lg font-semibold text-tinta">¿Cómo vas a cargar lo que llegó?</h2>
              <p className="text-sm text-tinta/70">De cualquier forma ponés cuánto llegó de cada producto. Queda en prebodega y no suma al stock. Pasa a bodega cuando administración registra la factura.</p>
            </div>
            <div className="grid gap-3 @3xl:grid-cols-3">
              <Camino icono={<IconoCamara className="size-8" />} titulo="Con una foto" texto="Sacale una foto al remito o a la factura. La lista aparece sola y marcás cuánto llegó de cada producto." onClick={() => empezar(nueva('foto'))} />
              <Camino icono={<IconoLector className="size-8" />} titulo="Escaneando uno por uno" texto="Pasá cada producto por el lector o la cámara y poné cuántos llegaron." onClick={() => empezar(nueva('escaneo'))} />
              <Camino icono={<IconoEditar className="size-8" />} titulo="A mano" texto="Buscá cada producto por el nombre y poné cuántos llegaron. Si no está, escribí cómo se llama." onClick={() => empezar(nueva('mano'))} />
            </div>
          </section>
          <Recibidas vuelta={vuelta} alSeguir={(id) => seguir(id)} alDeshacer={deshacer} />
        </>
      )}

      {vista === 'cargar' && (
        <Cargando
          carga={carga} cambiar={cambiar} cambiarRenglones={cambiarRenglones}
          proveedores={proveedores} sucursales={sucursales}
          alVolver={volverAlInicio} alTerminar={() => { setError(null); setVista('repaso'); }}
        />
      )}

      {vista === 'repaso' && (
        <Repaso
          carga={carga} proveedores={proveedores} sucursales={sucursales} error={error}
          alVolver={() => { setError(null); setVista('cargar'); }}
          alError={setError}
          alSeguirEsa={(id) => seguir(id, true)}
          alGuardar={(r) => {
            borrarBorrador(BORRADOR);
            setGuardada({ id: r.id, nro: r.numero, cruzada: r.cruzada });
            setVuelta((n) => n + 1);
            setError(null);
            setVista('listo');
          }}
        />
      )}

      {vista === 'listo' && guardada && (
        <>
          <Talon cabeza={
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ok text-white"><IconoTilde className="size-6" /></span>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-tinta">{guardada.cruzada ? `La recepción #${guardada.nro} ya está en bodega` : `La recepción #${guardada.nro} quedó en prebodega`}</h2>
                <p className="text-sm text-tinta/70">
                  {guardada.cruzada
                    ? 'Administración ya había registrado su factura y quedó conciliada con ella. El stock no cambió ahora, porque lo sumó esa factura.'
                    : 'El stock todavía no cambió. Pasa a bodega y suma cuando administración registra la factura.'}
                </p>
              </div>
            </div>
          }>
            <div className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:flex-wrap sm:px-5">
              {!guardada.cruzada && <Boton onClick={() => seguir(guardada.id)} icono={<IconoEditar className="size-4" />}>Seguir cargando esta entrega</Boton>}
              <Boton variante="secundario" onClick={() => { setCarga(nueva('escaneo')); setVista('inicio'); }} icono={<IconoSumar className="size-4" />}>Recibir otra entrega</Boton>
              {!guardada.cruzada && (
                <Boton variante="peligro" onClick={async () => { if (await deshacer(guardada.id, guardada.nro)) setVista('inicio'); }} icono={<IconoDeshacer className="size-4" />}>Deshacer</Boton>
              )}
            </div>
          </Talon>
          <Boton variante="secundario" onClick={() => setVista('inicio')} icono={<IconoVolver className="size-4" />}>Volver</Boton>
        </>
      )}
    </div>
  );
}

function Camino({ icono, titulo, texto, onClick }: { icono: ReactNode; titulo: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={unir('group flex items-start gap-4 rounded-2xl border border-transparent bg-white p-4 text-left shadow-tarjeta transition-colors hover:border-marca/40 sm:p-5', FOCO)}>
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-crema text-tinta transition-colors group-hover:bg-marca-suave group-hover:text-marca-hondo">{icono}</span>
      <span className="min-w-0">
        <span className="block text-base font-semibold text-tinta">{titulo}</span>
        <span className="mt-0.5 block text-sm text-tinta/70">{texto}</span>
      </span>
    </button>
  );
}

/* ---------------------------------------------------------------- 1. cargar */

function Cargando({ carga, cambiar, cambiarRenglones, proveedores, sucursales, alVolver, alTerminar }: {
  carga: Carga; cambiar: (x: Partial<Carga>) => void; cambiarRenglones: (f: (r: Renglon[]) => Renglon[]) => void;
  proveedores: { id: string; nombre: string }[]; sucursales: { id: string; nombre: string }[];
  alVolver: () => void; alTerminar: () => void;
}) {
  const [actual, setActual] = useState<string | null>(null);
  const [desconocido, setDesconocido] = useState<{ codigo: string; deBaja: string | null } | null>(null);
  const [mensaje, setMensaje] = useState<{ tono: 'neutro' | 'error' | 'atencion'; texto: string } | null>(null);
  const [camara, setCamara] = useState(false);
  // el renglón del papel que se está identificando con el lector
  const [escaneaPara, setEscaneaPara] = useState<string | null>(null);
  const [foto, setFoto] = useState<{ estado: 'nada' | 'subiendo' | 'leyendo' } | { estado: 'error'; texto: string }>({ estado: carga.lecturaId && !carga.fotoLeida ? 'leyendo' : 'nada' });
  const renglones = useRef(carga.renglones);
  renglones.current = carga.renglones;
  const campoCantidad = useRef<HTMLInputElement>(null);
  const turno = useRef<Promise<unknown>>(Promise.resolve());

  const poner = useCallback((p: Corto, codigo: string | null = null) => {
    setDesconocido(null);
    if (escaneaPara) {
      cambiarRenglones((r) => elegirProducto(r, escaneaPara, p));
      setEscaneaPara(null);
      setMensaje({ tono: 'neutro', texto: `Listo: ese renglón es ${p.nombre}. Falta poner cuántos llegaron.` });
      return;
    }
    const r = conProducto(renglones.current, p, nuevaClave(), codigo);
    renglones.current = r.renglones;
    cambiarRenglones(() => r.renglones);
    setActual(r.clave);
    const cuanto = r.yaEstaba ? r.renglones.find((x) => x.clave === r.clave)?.cantidad : '';
    setMensaje(r.yaEstaba && cuanto ? { tono: 'atencion', texto: `${p.nombre} ya está en la lista con ${cuanto}. Si llegaron más, escribí el total.` } : null);
  }, [cambiarRenglones, escaneaPara]);

  // no está en el sistema: queda con el nombre escrito (o el código solo) y lo ve administración
  const anotar = useCallback((nombre: string | null, codigo: string | null = null) => {
    setDesconocido(null);
    const r = conNombre(renglones.current, nombre, nuevaClave(), codigo);
    const suyo = r.renglones.find((x) => x.clave === r.clave)!;
    if (faltaEn(suyo) === 'producto') {
      setMensaje({ tono: 'atencion', texto: `${suyo.texto ?? suyo.nombre} ya está en el papel. Contalo abajo, en «Del papel, falta contar».` });
      return;
    }
    renglones.current = r.renglones;
    cambiarRenglones(() => r.renglones);
    setActual(r.clave);
    setMensaje(r.yaEstaba && suyo.cantidad ? { tono: 'atencion', texto: `${suyo.nombre} ya está en la lista con ${suyo.cantidad}. Si llegaron más, escribí el total.` } : null);
  }, [cambiarRenglones]);

  // de a uno y en orden: dos lecturas seguidas no se pisan
  const leer = useCallback((codigo: string) => {
    turno.current = turno.current.then(async () => {
      try {
        const r = await recepciones.pedir<{ encontrado: boolean; sku?: string; nombre?: string; porKilo?: boolean; deBaja?: string }>({ recurso: 'codigo', codigo });
        if (r.encontrado && r.sku && r.nombre) { vibrar(60); poner({ sku: r.sku, nombre: r.nombre, porKilo: r.porKilo === true }, codigo); }
        else { vibrar([80, 60, 80]); setMensaje(null); setDesconocido({ codigo, deBaja: r.deBaja ?? null }); }
      } catch (e: any) { setMensaje({ tono: 'error', texto: e.message }); }
    });
  }, [poner]);
  usePistola(leer, !camara);

  // el producto recién elegido pide su cantidad
  useEffect(() => { if (actual) { campoCantidad.current?.focus(); campoCantidad.current?.select(); } }, [actual]);

  // la foto se lee en segundo plano
  const lecturaId = carga.lecturaId;
  useEffect(() => {
    if (foto.estado !== 'leyendo' || !lecturaId) return;
    let vivo = true;
    let t: ReturnType<typeof setTimeout>;
    let fallas = 0;
    const mirar = async () => {
      try {
        const r = await recepciones.pedir<FotoLeida>({ recurso: 'foto', id: lecturaId });
        if (!vivo) return;
        fallas = 0;
        if (r.estado === 'listo') {
          cambiarRenglones((x) => conLaFoto(x, r.renglones, lecturaId));
          cambiar({ fotoLeida: true, ...(r.proveedor && !carga.proveedorId ? { proveedorId: r.proveedor.id } : {}), ...(r.numero && !carga.comprobante ? { comprobante: r.numero } : {}) });
          setFoto({ estado: 'nada' });
          const reconocidos = r.renglones.filter((x) => x.producto).length;
          setMensaje(r.renglones.length === 0
            ? { tono: 'atencion', texto: 'No se leyó ningún producto en la foto. Sacá otra más de cerca, o escaneá los productos.' }
            : { tono: 'neutro', texto: `Se leyeron ${cuantos(r.renglones.length, 'producto')} y se reconocieron ${reconocidos}. Poné cuánto llegó de cada uno.` });
          return;
        }
        if (r.estado === 'error') { setFoto({ estado: 'error', texto: r.message ?? 'No se pudo leer la foto.' }); return; }
      } catch (e: any) {
        if (!vivo) return;
        // un corte corto no pierde la lectura, que sigue en el sistema
        if (++fallas >= 8) { setFoto({ estado: 'error', texto: e.message }); return; }
      }
      t = setTimeout(mirar, 2500);
    };
    mirar();
    return () => { vivo = false; clearTimeout(t); };
  }, [foto.estado, lecturaId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function alElegirFoto(archivo?: File) {
    if (!archivo) return;
    setMensaje(null);
    setFoto({ estado: 'subiendo' });
    try {
      const { lecturaId: id } = await subirFoto(await prepararComprobante(archivo));
      cambiar({ lecturaId: id, fotoLeida: false });
      setFoto({ estado: 'leyendo' });
    } catch (e: any) { setFoto({ estado: 'error', texto: e.message }); }
  }

  const este = carga.renglones.find((r) => r.clave === actual) ?? null;
  const cuenta = useMemo(() => cuentaDe(carga.renglones), [carga.renglones]);
  const delPapel = carga.renglones.filter((r) => r.texto != null && faltaEn(r) && r.clave !== actual);
  const cargados = carga.renglones.filter((r) => !delPapel.includes(r) && r.clave !== actual);
  const ocupada = foto.estado === 'subiendo' || foto.estado === 'leyendo';
  const falta = [
    !carga.proveedorId && 'elegir el proveedor',
    !carga.comprobante.trim() && 'poner el número del remito o la factura',
    !carga.sucursalId && 'elegir la sucursal',
    ocupada && 'que termine de leerse la foto',
    !carga.renglones.length && !ocupada && 'cargar al menos un producto',
    cuenta.sinProducto > 0 && `decir qué ${cuenta.sinProducto === 1 ? 'es un producto' : `son ${cuenta.sinProducto} productos`}`,
    cuenta.sinCantidad > 0 && `la cantidad de ${cuantos(cuenta.sinCantidad, 'producto')}`,
  ].filter(Boolean) as string[];

  const ponerCantidad = (clave: string, cantidad: string) => cambiarRenglones((r) => r.map((x) => (x.clave === clave ? { ...x, cantidad, aviso: null } : x)));
  const ponerUnidad = (clave: string, unidad: Unidad) => cambiarRenglones((r) => r.map((x) => (x.clave === clave ? { ...x, unidad } : x)));
  const quitar = (clave: string) => { cambiarRenglones((r) => r.filter((x) => x.clave !== clave)); if (clave === actual) setActual(null); };
  const agregarYSeguir = () => {
    if (!este || cantidadEscrita(este.cantidad) == null) return;
    setMensaje(null);
    setActual(null);
    // para que el siguiente código no caiga en ningún campo
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Boton variante="secundario" onClick={alVolver} icono={<IconoVolver className="size-4" />}>Volver</Boton>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-tinta">
            {carga.id ? `Seguís cargando la recepción #${carga.nro}` : TITULO[carga.forma]}
          </h2>
          <p className="text-xs text-tinta/60">Se va guardando en este aparato. Si volvés, no se pierde.</p>
        </div>
      </div>

      <Tarjeta>
        <div className="grid gap-3 @xl:grid-cols-3">
          <Campo etiqueta="Proveedor" obligatorio>
            {/* al elegir se suelta el campo: si no, el lector cambiaría el proveedor */}
            <Selector value={carga.proveedorId} vacio="¿De quién llegó?" opciones={proveedores.map((p) => ({ valor: p.id, etiqueta: p.nombre }))}
              onChange={(e) => { cambiar({ proveedorId: e.target.value }); e.target.blur(); }} />
          </Campo>
          <Campo etiqueta="N.º del remito o la factura" obligatorio>
            <Entrada value={carga.comprobante} maxLength={60} autoComplete="off" onChange={(e) => cambiar({ comprobante: e.target.value })} />
          </Campo>
          <Campo etiqueta="Sucursal" obligatorio>
            <Selector value={carga.sucursalId} vacio="Elegí la sucursal" opciones={sucursales.map((s) => ({ valor: s.id, etiqueta: s.nombre }))}
              onChange={(e) => { cambiar({ sucursalId: e.target.value }); e.target.blur(); }} />
          </Campo>
        </div>
      </Tarjeta>

      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {/* lo que se está contando ahora */}
          {este ? (
            <form onSubmit={(e) => { e.preventDefault(); agregarYSeguir(); }} className="rounded-2xl border-2 border-marca bg-white p-4 shadow-tarjeta sm:p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-marca-hondo">Ahora estás cargando</p>
              <p className="mt-1 break-words text-xl font-bold text-tinta">{este.nombre}</p>
              {este.sku ? <p className="text-xs text-tinta/60">{este.sku}{este.papel != null ? ` · el papel dice ${numero(este.papel, 3)}` : ''}</p> : (
                <>
                  {este.codigo && !este.nombre.includes(este.codigo) && <p className="break-all text-xs text-tinta/60">Código {este.codigo}</p>}
                  <p className="text-sm text-tinta/70">No está en el sistema. Contalo igual: administración dice qué producto es.</p>
                  {este.texto == null && (
                    <Chips<Unidad> className="mt-3" etiquetaAccesible="¿Se cuenta en unidades o en kilos?" valor={este.unidad}
                      // el cursor vuelve a la cantidad: si queda en el botón, lo que se escribe se pierde
                      onCambiar={(u) => { ponerUnidad(este.clave, u); campoCantidad.current?.focus(); }}
                      opciones={[{ valor: 'u.', etiqueta: 'En unidades' }, { valor: 'kg', etiqueta: 'En kilos' }]} />
                  )}
                </>
              )}
              <div className="mt-4 flex flex-col gap-3 @sm:flex-row @sm:items-end">
                <label className="block min-w-0 @sm:w-44">
                  <span className="mb-1 block text-sm font-semibold text-tinta">{este.unidad === 'kg' ? '¿Cuántos kilos llegaron?' : '¿Cuántos llegaron?'}</span>
                  <input ref={campoCantidad} value={este.cantidad} onChange={(e) => ponerCantidad(este.clave, e.target.value)} inputMode="decimal" autoComplete="off"
                    aria-label={`Cantidad de ${este.nombre}`}
                    className="importe h-14 w-full rounded-xl border border-black/15 bg-crema-claro px-3 text-center text-2xl font-bold text-tinta focus:border-marca focus:bg-white focus:outline-none focus:ring-4 focus:ring-marca/15" />
                </label>
                <Boton type="submit" disabled={cantidadEscrita(este.cantidad) == null} icono={<IconoSumar className="size-5" />} className="@sm:mb-1.5 @sm:flex-1">Agregar y seguir</Boton>
              </div>
              {este.cantidad !== '' && cantidadEscrita(este.cantidad) == null && <p role="alert" className="mt-2 text-sm text-marca-hondo">Eso no es una cantidad. Escribí sólo el número.</p>}
              {!este.sku && este.texto == null && este.unidad === 'u.' && /[.,]\d/.test(este.cantidad) && <p className="mt-2 text-sm text-atencion">¿Son kilos? Tocá «En kilos».</p>}
              <button type="button" onClick={() => quitar(este.clave)} className={unir('mt-3 min-h-9 text-sm text-tinta/70 underline underline-offset-2 hover:text-marca-hondo', FOCO)}>{este.sku ? 'No es este producto: sacarlo' : 'Me equivoqué: sacarlo'}</button>
            </form>
          ) : (
            <section className="rounded-2xl bg-white p-4 shadow-tarjeta sm:p-5">
              {carga.forma === 'foto' && !carga.lecturaId && !ocupada ? (
                <div className="text-center">
                  <IconoPapel className="mx-auto size-10 text-tinta/60" />
                  <p className="mt-2 text-base font-semibold text-tinta">Sacale una foto al remito o a la factura</p>
                  <p className="mt-0.5 text-sm text-tinta/70">Que entre toda la hoja, derecha y con buena luz.</p>
                  <div className="mt-4 flex flex-col justify-center gap-2 @sm:flex-row">
                    <label className={unir(clasesBoton(), 'cursor-pointer')}>
                      <IconoCamara className="size-5" />Sacar la foto
                      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { alElegirFoto(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <label className={unir(clasesBoton({ variante: 'secundario' }), 'cursor-pointer')}>
                      Elegir un archivo
                      <input type="file" accept="image/*,.pdf" className="sr-only" onChange={(e) => { alElegirFoto(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                  </div>
                </div>
              ) : ocupada ? (
                <div role="status" className="flex flex-col items-center py-4 text-center text-tinta">
                  <Girador className="size-8 text-marca" />
                  <p className="mt-3 text-base font-semibold">{foto.estado === 'subiendo' ? 'Subiendo la foto…' : 'Leyendo la foto…'}</p>
                  <p className="mt-0.5 text-sm text-tinta/70">Suele tardar menos de un minuto. Mientras tanto podés completar el proveedor y el número.</p>
                </div>
              ) : carga.forma === 'mano' ? (
                <div className="flex flex-col items-center text-center">
                  <IconoEditar className="size-10 text-tinta/60" />
                  <p className="mt-2 text-base font-semibold text-tinta">{cargados.length ? '¿Qué otro producto llegó?' : '¿Qué producto llegó?'}</p>
                  <p className="mt-0.5 text-sm text-tinta/70">Escribí el nombre o el código y elegilo de la lista. Si no está, cargalo con el nombre que escribiste.</p>
                </div>
              ) : (
                <div className="flex flex-col items-center text-center">
                  <IconoLector className="size-10 text-tinta/60" />
                  <p className="mt-2 text-base font-semibold text-tinta">
                    {escaneaPara ? 'Escaneá el producto de ese renglón' : delPapel.length ? '¿Llegó algo que no está en el papel?' : cargados.length ? 'Escaneá el siguiente producto' : 'Escaneá el primer producto'}
                  </p>
                  <p className="mt-0.5 text-sm text-tinta/70">{delPapel.length && !escaneaPara ? 'Escanealo. Lo que sí está en el papel, contalo en la lista de abajo.' : 'Con el lector no hace falta tocar nada. Después ponés cuántos llegaron.'}</p>
                  {escaneaPara && <Boton variante="fantasma" tamano="chico" className="mt-2" onClick={() => setEscaneaPara(null)}>Cancelar</Boton>}
                </div>
              )}
              {!ocupada && (
                <div className="mt-4 grid items-start gap-2 border-t border-black/[0.06] pt-4 @sm:grid-cols-[minmax(0,1fr)_auto]">
                  {/* mientras se identifica un renglón del papel no se ofrece escribir: sería otro renglón */}
                  <BuscarProducto etiqueta="Buscar un producto por el nombre o el código" ayuda={carga.forma === 'mano' ? 'Nombre o código del producto' : 'Sin código: buscalo por el nombre'} autoFocus={carga.forma === 'mano'}
                    alElegir={(p) => poner(p)} {...(escaneaPara ? {} : { alEscribir: (n: string) => anotar(n), alCodigo: leer })} />
                  <Boton variante="secundario" onClick={() => setCamara(true)} icono={<IconoCamara className="size-5" />}>Escanear con la cámara</Boton>
                </div>
              )}
            </section>
          )}

          {foto.estado === 'error' && (
            <Aviso tono="error" titulo="No se pudo leer la foto" accion={<Boton tamano="chico" variante="secundario" onClick={() => { cambiar({ lecturaId: null, fotoLeida: false }); setFoto({ estado: 'nada' }); }}>Sacar otra</Boton>}>
              <p>{foto.texto}</p><p>También podés cargar los productos escaneando o a mano.</p>
            </Aviso>
          )}
          {mensaje && <Aviso tono={mensaje.tono}>{mensaje.texto}</Aviso>}

          {/* un código que el sistema no conoce: lo dice una persona, nunca se adivina */}
          {desconocido && (
            <section className="space-y-3 rounded-2xl border border-atencion/40 bg-white p-4 shadow-tarjeta sm:p-5" aria-labelledby="codigo-nuevo">
              <div>
                <p id="codigo-nuevo" className="text-base font-semibold text-tinta">{desconocido.deBaja ? 'Ese producto está dado de baja' : 'El sistema no conoce este código'}</p>
                <p className="break-all font-mono text-lg tracking-wider text-atencion">{desconocido.codigo}</p>
                {desconocido.deBaja && <p className="text-sm text-tinta/70">Era {desconocido.deBaja}.</p>}
              </div>
              <div>
                <p className="mb-1 text-sm font-semibold text-tinta">¿Qué producto tenés en la mano?</p>
                <BuscarProducto etiqueta="¿Qué producto tenés en la mano?" alElegir={(p) => poner(p, desconocido.codigo)}
                  {...(escaneaPara ? {} : { alEscribir: (n: string) => anotar(n, desconocido.codigo) })} />
              </div>
              <div className="flex flex-wrap gap-2">
                {!escaneaPara && <Boton variante="secundario" tamano="chico" onClick={() => anotar(null, desconocido.codigo)}>No lo encuentro: que lo vea administración</Boton>}
                <Boton variante="fantasma" tamano="chico" onClick={() => setDesconocido(null)}>Cerrar</Boton>
              </div>
            </section>
          )}

          {delPapel.length > 0 && (
            <section className="space-y-2" aria-labelledby="del-papel">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <h3 id="del-papel" className="text-base font-semibold text-tinta">Del papel, falta contar</h3>
                <span className="text-sm text-tinta/70">{cuantos(delPapel.length, 'producto')}</span>
              </div>
              {delPapel.map((r) => (
                <RenglonDelPapel key={r.clave} r={r} escaneando={escaneaPara === r.clave}
                  alContar={(c) => ponerCantidad(r.clave, c)}
                  alElegir={(p) => cambiarRenglones((x) => elegirProducto(x, r.clave, p))}
                  alEscanear={() => { setActual(null); setEscaneaPara(r.clave); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  alDejar={() => cambiarRenglones((x) => x.map((y) => (y.clave === r.clave ? { ...y, paraAdministracion: true } : y)))}
                  alQuitar={() => quitar(r.clave)} />
              ))}
            </section>
          )}
        </div>

        {/* lo que ya está cargado */}
        <div className="min-w-0 @4xl:sticky @4xl:top-4">
          <Talon cabeza={
            <div className="flex items-center gap-3">
              <IconoCaja className="size-6 shrink-0 text-tinta/60" />
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-tinta">Ya cargado</h3>
                <p className="text-xs text-tinta/60">Cambiá una cantidad tocándola. Nada está cerrado todavía.</p>
              </div>
              <span className="importe text-2xl font-semibold text-tinta">{cargados.length}</span>
            </div>
          }>
            {cargados.length === 0 ? <p className="px-4 py-8 text-center text-sm text-tinta/60">Todavía no hay ninguno.</p> : (
              <ul className="divide-y divide-black/[0.06]">
                {cargados.map((r) => {
                  const c = cantidadEscrita(r.cantidad);
                  const distinto = c != null && r.papel != null && Math.abs(c - r.papel) > 0.0005;
                  return (
                    <li key={r.clave} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2 px-4 py-2.5 sm:px-5">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-tinta">{r.nombre}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
                          {c == null && <Etiqueta tono="error">Falta la cantidad</Etiqueta>}
                          {distinto && <Etiqueta tono="atencion">El papel dice {numero(r.papel!, 3)}</Etiqueta>}
                          {r.antes != null && c !== r.antes && <Etiqueta tono="neutro">Antes decía {numero(r.antes, 3)}</Etiqueta>}
                          {!r.sku && <Etiqueta tono="neutro">Lo ve administración</Etiqueta>}
                          {!r.sku && r.texto == null && (
                            <button type="button" onClick={() => ponerUnidad(r.clave, r.unidad === 'kg' ? 'u.' : 'kg')} aria-label={`${r.unidad === 'kg' ? 'Pasar a unidades' : 'Pasar a kilos'}: ${r.nombre}`}
                              className={unir('min-h-9 text-xs text-tinta/70 underline underline-offset-2 hover:text-marca-hondo', FOCO)}>{r.unidad === 'kg' ? 'Pasar a unidades' : 'Pasar a kilos'}</button>
                          )}
                        </div>
                        {r.aviso && <p className="mt-1 text-xs text-atencion">{r.aviso}</p>}
                      </div>
                      <Entrada value={r.cantidad} onChange={(e) => ponerCantidad(r.clave, e.target.value)} inputMode="decimal" autoComplete="off" invalido={c == null}
                        sufijo={r.unidad === 'kg' ? 'kg' : undefined} aria-label={`Cantidad de ${r.nombre}`} className="text-right font-semibold" />
                      <button type="button" onClick={() => quitar(r.clave)} aria-label={`Quitar ${r.nombre}`} title="Quitar" className={unir('grid size-11 place-items-center rounded-full text-tinta/60 hover:bg-marca-suave hover:text-marca-hondo sm:size-9', FOCO)}><IconoQuitar className="size-4" /></button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Talon>

          {/* terminar: aparte del botón rojo, y con un repaso antes de guardar */}
          <div className="mt-4 rounded-2xl border border-black/10 bg-crema-claro p-4">
            <p className="text-sm font-semibold text-tinta">¿Ya cargaste todo lo que llegó?</p>
            <p aria-live="polite" className="mt-0.5 text-sm text-tinta/70">
              {falta.length ? `Falta ${falta.length > 1 ? `${falta.slice(0, -1).join(', ')} y ${falta[falta.length - 1]}` : falta[0]}.` : 'Primero ves un repaso. Desde ahí podés volver y seguir cargando.'}
            </p>
            <Boton variante="secundario" anchoCompleto className="mt-3" disabled={falta.length > 0} onClick={alTerminar}>Terminé: ver el repaso</Boton>
          </div>
        </div>
      </div>

      {camara && <CamaraCodigo onCerrar={() => setCamara(false)} onCodigo={(c) => { setCamara(false); leer(c); }} />}
    </div>
  );
}

function RenglonDelPapel({ r, escaneando, alContar, alElegir, alEscanear, alDejar, alQuitar }: {
  r: Renglon; escaneando: boolean;
  alContar: (cantidad: string) => void; alElegir: (p: Corto) => void; alEscanear: () => void; alDejar: () => void; alQuitar: () => void;
}) {
  const [busca, setBusca] = useState(false);
  // la cantidad queda acá hasta confirmarla: si no, el renglón se iría de la lista al escribir
  const [escrita, setEscrita] = useState(r.cantidad);
  const sabido = !!r.sku || r.paraAdministracion;
  const parecido = r.parecido;
  return (
    <div className={unir('rounded-2xl bg-white p-4 shadow-tarjeta', escaneando && 'ring-2 ring-marca')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-tinta">{r.sku ? r.nombre : r.texto}</p>
          {r.sku && r.texto && r.texto !== r.nombre && <p className="break-words text-xs text-tinta/60">En el papel: {r.texto}</p>}
          {r.paraAdministracion && !r.sku && <p className="text-xs text-tinta/60">Qué producto es lo resuelve administración. Contalo igual.</p>}
        </div>
        {r.papel != null && (
          <p className="shrink-0 text-right text-xs text-tinta/60">El papel dice<span className="importe block text-lg font-semibold leading-6 text-tinta">{numero(r.papel, 3)}{r.unidad === 'kg' ? ' kg' : ''}</span></p>
        )}
      </div>
      {(r.aviso || r.duda) && <p className="mt-2 rounded-xl bg-atencion-suave px-3 py-2 text-sm text-atencion">{r.aviso ?? `${r.duda} Contá y poné cuántos son.`}</p>}

      {!sabido ? (
        <div className="mt-3 space-y-2">
          {parecido && !busca ? (
            <div className="rounded-xl bg-crema-claro px-3 py-2.5">
              <p className="text-sm text-tinta">¿Es <b className="font-semibold">{parecido.nombre}</b>?</p>
              <p className="text-xs text-tinta/60">Se parece, pero nadie lo confirmó. Fijate en el producto.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Boton tamano="chico" onClick={() => alElegir(parecido)}>Sí, es ése</Boton>
                <Boton tamano="chico" variante="secundario" onClick={() => setBusca(true)}>No, es otro</Boton>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm font-semibold text-atencion">¿Qué producto es?</p>
              <BuscarProducto etiqueta={`Qué producto es ${r.texto}`} alElegir={alElegir} />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Boton tamano="chico" variante="fantasma" onClick={alEscanear} icono={<IconoLector className="size-4" />}>{escaneando ? 'Escanealo ahora' : 'Escanearlo'}</Boton>
            <Boton tamano="chico" variante="fantasma" onClick={alDejar}>No sé: que lo vea administración</Boton>
            <Boton tamano="chico" variante="fantasma" onClick={alQuitar}>No es mercadería</Boton>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (cantidadEscrita(escrita) != null) alContar(escrita); }} className="mt-3 flex flex-wrap items-center gap-2">
          {r.papel != null && <Boton type="button" tamano="chico" onClick={() => alContar(String(r.papel).replace('.', ','))} icono={<IconoTilde className="size-4" />}>Conté {numero(r.papel, 3)}</Boton>}
          <Entrada value={escrita} onChange={(e) => setEscrita(e.target.value)} inputMode="decimal" autoComplete="off" placeholder={r.papel != null ? 'Otra' : 'Cantidad'} sufijo={r.unidad === 'kg' ? 'kg' : undefined}
            aria-label={`Cuánto llegó de ${r.sku ? r.nombre : r.texto}`} className="!w-28 text-right" />
          {escrita !== '' && <Boton type="submit" tamano="chico" variante={r.papel != null ? 'secundario' : 'primario'} disabled={cantidadEscrita(escrita) == null}>Listo</Boton>}
          <Boton type="button" tamano="chico" variante="fantasma" onClick={() => alContar('0')}>No llegó</Boton>
        </form>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- 2. repaso */

function Repaso({ carga, proveedores, sucursales, error, alVolver, alError, alSeguirEsa, alGuardar }: {
  carga: Carga; proveedores: { id: string; nombre: string }[]; sucursales: { id: string; nombre: string }[]; error: string | null;
  alVolver: () => void; alError: (e: string | null) => void; alSeguirEsa: (id: string) => void;
  alGuardar: (r: { id: string; numero: number; cruzada: boolean }) => void;
}) {
  const [guardando, setGuardando] = useState(false);
  const [ya, setYa] = useState<YaCargada | null>(null);
  const cuenta = cuentaDe(carga.renglones);

  async function guardar(otraEntrega = false) {
    if (guardando) return;
    setGuardando(true); alError(null); setYa(null);
    try {
      alGuardar(await recepciones.hacer<{ id: string; numero: number; cruzada: boolean }>({
        accion: 'guardar',
        datos: {
          id: carga.id ?? undefined, clave: carga.clave, forma: formaDe(carga.renglones, carga.lecturaId), lecturaId: carga.lecturaId ?? undefined,
          proveedorId: carga.proveedorId, sucursalId: carga.sucursalId, numero: carga.comprobante, notas: carga.notas || undefined,
          otraEntrega, ...paraGuardar(carga.renglones),
        },
      }));
    } catch (e: any) {
      if (e instanceof YaCargada) setYa(e); else alError(e.message);
      setGuardando(false);
    }
  }

  const cuanto = [cuenta.unidades > 0 && cuantos(cuenta.unidades, 'unidad', 'unidades'), cuenta.kilos > 0 && `${numero(cuenta.kilos, 3)} kg`].filter(Boolean).join(' y ');
  const orden = [...carga.renglones].sort((a, b) => Number(!!b.sku) - Number(!!a.sku) || a.nombre.localeCompare(b.nombre, 'es'));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Talon cabeza={
        <>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">Repaso antes de guardar</p>
          <h2 className="mt-1 break-words text-xl font-bold text-tinta">{proveedores.find((p) => p.id === carga.proveedorId)?.nombre ?? 'Proveedor'}</h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <div className="min-w-0"><dt className="text-xs text-tinta/60">Remito o factura</dt><dd className="break-words font-medium text-tinta">{carga.comprobante}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-tinta/60">Sucursal</dt><dd className="font-medium text-tinta">{sucursales.find((s) => s.id === carga.sucursalId)?.nombre ?? ''}</dd></div>
          </dl>
        </>
      }>
        <div className="px-4 pt-3 sm:px-5">
          <p className="text-base font-semibold text-tinta">Llegaron {cuantos(carga.renglones.filter((r) => (cantidadEscrita(r.cantidad) ?? 0) > 0).length, 'producto')}{cuanto ? `: ${cuanto}` : ''}</p>
          <p className="text-sm text-tinta/70">¿Falta alguno? Tocá «Seguir cargando».</p>
        </div>
        <ul className="mt-2 divide-y divide-black/[0.06]">
          {orden.map((r) => {
            const c = cantidadEscrita(r.cantidad) ?? 0;
            const distinto = r.papel != null && Math.abs(c - r.papel) > 0.0005;
            return (
              <li key={r.clave} className="flex items-start justify-between gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-tinta">{r.sku ? r.nombre : r.texto ?? r.nombre}</p>
                  <div className="mt-0.5 flex flex-wrap gap-1 empty:hidden">
                    {distinto && <Etiqueta tono="atencion">El papel dice {numero(r.papel!, 3)}</Etiqueta>}
                    {!r.sku && <Etiqueta tono="neutro">Lo ve administración</Etiqueta>}
                  </div>
                </div>
                <span className={unir('importe shrink-0 text-lg font-semibold', c === 0 ? 'text-marca-hondo' : 'text-tinta')}>{c === 0 ? 'No llegó' : `${numero(c, 3)}${r.unidad === 'kg' ? ' kg' : ''}`}</span>
              </li>
            );
          })}
        </ul>
      </Talon>
      {cuenta.distintos > 0 && <Aviso tono="atencion">{cuantos(cuenta.distintos, 'producto')} con una cantidad distinta de la del papel. Se guarda lo que contaste y administración ve la diferencia.</Aviso>}
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Boton variante="secundario" onClick={alVolver} disabled={guardando} icono={<IconoVolver className="size-4" />}>Seguir cargando</Boton>
        <Boton onClick={() => guardar()} cargando={guardando}>Guardar la recepción completa</Boton>
      </div>
      <p className="text-center text-sm text-tinta/70">Queda en prebodega y no suma al stock. Hasta que administración registre la factura, la podés abrir y corregir.</p>

      {ya && (
        <Modal abierto onCerrar={() => setYa(null)}
          titulo={ya.codigo === 'REPETIDA' ? `El ${carga.comprobante} ya está cargado` : '¿Es la misma entrega?'}
          pie={<Boton variante="secundario" onClick={() => setYa(null)}>Volver al repaso</Boton>}>
          <div className="space-y-4">
            <div className="rounded-xl bg-crema-claro px-4 py-3">
              <p className="text-base font-semibold text-tinta">Recepción #{ya.previa.numero}</p>
              <p className="text-sm text-tinta/70">La cargó {ya.previa.creadoPor ? nombrePropio(ya.previa.creadoPor) : 'otra persona'}, {cuandoFue(ya.previa.creadoEn)}.</p>
              <p className="text-sm text-tinta/70">Tiene {cuantos(ya.previa.productos, 'producto')}.</p>
            </div>
            {ya.previa.sePuedeSeguir ? (
              <div className="space-y-1.5">
                <Boton anchoCompleto onClick={() => { const id = ya.previa.id; setYa(null); alSeguirEsa(id); }}>Es la misma: seguir con esa</Boton>
                <p className="text-sm text-tinta/70">Se junta con lo que cargaste ahora. Si un producto está en las dos, queda la cantidad de ahora: no se suma.</p>
              </div>
            ) : <Aviso tono="neutro">Esa ya está cerrada con su factura. Si es la misma entrega, no hace falta cargarla de nuevo.</Aviso>}
            <div className="space-y-1.5 border-t border-black/[0.06] pt-4">
              <Boton anchoCompleto variante="secundario" onClick={() => guardar(true)}>{ya.codigo === 'REPETIDA' ? 'Es otra parte, que llegó después' : 'Es otra entrega'}</Boton>
              <p className="text-sm text-tinta/70">Usalo sólo si es mercadería que llegó aparte.</p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
