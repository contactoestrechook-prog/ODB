'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MEDIDAS,
  MEDIDA_POR_DEFECTO,
  conectarImpresora,
  eligioNada,
  hayBluetooth,
  haySerie,
  imprimirMapa,
  imprimirPrueba,
  impresoraConectada,
  medidaPorId,
  navegadorDelEquipo,
  puedeImprimirEtiquetas,
  recuperarImpresora,
  type EstadoZebra,
} from '../lib/impresora-bt';
import { dibujarEtiqueta, dibujarPrueba, type Mapa, type OpcionesDibujo } from '../lib/etiqueta-dibujo';
import { letraEtiqueta } from './fuente-etiqueta';
import { Aviso, Boton, Entrada, Selector, Tarjeta, FOCO_ADENTRO, unir } from './kit';
import { pesos } from '../lib/formato';

// La letra y el logo tienen que estar cargados antes de dibujar: si no, el
// lienzo usa otra letra y la etiqueta sale distinta a la de siempre.
let preparado: Promise<OpcionesDibujo> | null = null;
function prepararDibujo(): Promise<OpcionesDibujo> {
  if (!preparado) {
    const familia = letraEtiqueta.style.fontFamily;
    const letras = Promise.all(['600', '700', '800'].map((p) => document.fonts.load(`${p} 40px ${familia}`)));
    const logo = new Promise<HTMLImageElement | null>((listo) => {
      const img = new Image();
      img.onload = () => listo(img);
      img.onerror = () => listo(null); // sin logo, la etiqueta sale igual
      img.src = '/odb-logo.png';
    });
    preparado = Promise.all([letras, logo]).then(([, l]) => ({ familia, logo: l }));
  }
  return preparado;
}

// Verificador de precios para el salón. Pensado para un equipo de mano con
// lector: se escanea y el precio aparece en letra grande, legible a un brazo de
// distancia y con la góndola de fondo. Sin campos que enfocar ni menús.
//
// La etiqueta sale por la impresora Bluetooth del equipo (la Zebra QLn320 por
// Bluetooth clásico, o una Bluetooth LE como la Urovo K419). Donde el navegador
// no maneja Bluetooth, usa la impresión del navegador: así imprime igual desde
// una PC con cualquier impresora, y en un equipo con impresora integrada (Sunmi
// y similares, con su complemento de impresión instalado).

//
// En la COMPU (18/12/2026, Precios abierto a todos los roles: el cajero imprime
// desde la caja) la etiqueta sale por la impresora instalada en la compu, la
// Zebra por cable USB por ejemplo, salvo que en esa compu se haya elegido una
// por Bluetooth. Antes el Chrome de la compu, que trae Bluetooth, siempre la
// buscaba por Bluetooth y nunca abría la impresión de la compu.
// En el iPHONE no hay manera: Apple no deja que una página use el Bluetooth.

const CLAVE_MEDIDA = 'odb.etiqueta.medida';

type Equipo = 'celular' | 'compu' | 'iphone';
function tipoDeEquipo(): Equipo {
  const ua = navigator.userAgent;
  // el iPad se presenta como Mac: se lo reconoce por la pantalla táctil
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  // cualquier Android (también los equipos de mano y las tablets) va por Bluetooth, como el celular
  const movil = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile || /Android|Mobi/i.test(ua);
  return movil ? 'celular' : 'compu';
}

type Producto = {
  sku: string;
  nombre: string;
  marca: string | null;
  categoria: string | null;
  imagenUrl: string | null;
  precio: number | null;
  precioLista: number | null;
  descuento: string | null;
  volumenMl: number | null;
  unidadesPack: number | null;
  esAlcohol: boolean;
  stockPorSucursal: { sucursal_id: string; cantidad: number }[];
  codigosBarras: string[];
};

export function VerificadorPrecios({ sucursales }: { sucursales: { id: string; nombre: string }[] }) {
  const [texto, setTexto] = useState('');
  const [producto, setProducto] = useState<Producto | null>(null);
  const [opciones, setOpciones] = useState<Producto[]>([]);
  const [aviso, setAviso] = useState('');
  const [buscando, setBuscando] = useState(false);
  const buffer = useRef('');
  const reloj = useRef<any>(null);
  // impresora de etiquetas por Bluetooth (Zebra QLn320, Urovo K419 y compatibles)
  const [puedeBluetooth, setPuedeBluetooth] = useState(false);
  // Bluetooth clásico (la Zebra QLn320): solo con Web Serial, en Chrome
  const [conSerie, setConSerie] = useState(true);
  const [navegador, setNavegador] = useState('');
  const [equipo, setEquipo] = useState<Equipo>('celular');
  // ya en el navegador: recién ahí hay document.body para colgar la etiqueta de impresión
  const [montado, setMontado] = useState(false);
  const [impresora, setImpresora] = useState<string | null>(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [copias, setCopias] = useState(1);
  const [medida, setMedida] = useState<string>(MEDIDA_POR_DEFECTO);
  const [errorImp, setErrorImp] = useState('');
  const [ayudaImp, setAyudaImp] = useState(false);
  const [conectando, setConectando] = useState(false);
  // qué dijo la impresora después de «imprimir prueba» ('mandada': una LE, que no contesta)
  const [prueba, setPrueba] = useState<EstadoZebra | 'mandada' | null>(null);
  // la etiqueta del producto, dibujada como va a salir impresa
  const [dibujo, setDibujo] = useState<Mapa | null>(null);

  // Lo que depende del equipo se mira recién en el navegador (en el servidor no
  // hay Bluetooth): si este equipo ya tiene impresora elegida, queda lista.
  useEffect(() => {
    setPuedeBluetooth(puedeImprimirEtiquetas());
    setConSerie(haySerie());
    setNavegador(navegadorDelEquipo());
    setEquipo(tipoDeEquipo());
    setMontado(true);
    try {
      const guardada = localStorage.getItem(CLAVE_MEDIDA);
      if (guardada) setMedida(medidaPorId(guardada).id);
    } catch { /* sin almacenamiento: queda la medida de siempre */ }
    recuperarImpresora().then((n) => { if (n) setImpresora(n); });
  }, []);

  const cambiarMedida = (id: string) => {
    setMedida(id);
    try { localStorage.setItem(CLAVE_MEDIDA, id); } catch { /* se elige de nuevo la próxima vez */ }
  };

  const { anchoMm, altoMm } = medidaPorId(medida);

  // Cada vez que cambia el producto o la medida, se vuelve a dibujar la etiqueta.
  useEffect(() => {
    if (!producto) { setDibujo(null); return; }
    let vigente = true;
    prepararDibujo().then((o) => {
      if (!vigente) return;
      const conPromo = !!producto.descuento && producto.precioLista != null;
      setDibujo(dibujarEtiqueta({
        nombre: producto.nombre,
        precio: producto.precio,
        precioAntes: conPromo ? producto.precioLista : null,
        promo: producto.descuento,
        codigo: producto.codigosBarras?.[0] ?? null,
        anchoMm,
        altoMm,
      }, o));
    });
    return () => { vigente = false; };
  }, [producto, anchoMm, altoMm]);

  const buscar = useCallback(async (q: string) => {
    const t = q.trim();
    if (t.length < 2) return;
    setBuscando(true);
    setAviso('');
    try {
      const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(t)}`);
      const d = await r.json();
      const items: Producto[] = d?.items ?? [];
      if (!items.length) {
        setProducto(null);
        setOpciones([]);
        setAviso(`No encontré nada con "${t}". Si es mercadería nueva, hay que darla de alta.`);
        return;
      }
      if (items.length === 1) { setProducto(items[0]); setOpciones([]); return; }
      setProducto(null);
      setOpciones(items);
    } catch {
      setAviso('No pude consultar. Fijate la conexión y probá de nuevo.');
    } finally {
      setBuscando(false);
    }
  }, []);

  // Captura del lector: teclea en ráfaga y termina en Enter. Igual que en
  // Recepción y en la caja — no hace falta tener ningún casillero enfocado.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      const donde = e.target as HTMLElement;
      if (donde && (donde.tagName === 'INPUT' || donde.tagName === 'TEXTAREA' || donde.isContentEditable)) return;
      if (e.key === 'Enter') {
        const codigo = buffer.current.trim();
        buffer.current = '';
        if (codigo) { setTexto(codigo); buscar(codigo); }
        return;
      }
      if (e.key.length === 1) {
        buffer.current += e.key;
        clearTimeout(reloj.current);
        reloj.current = setTimeout(() => { buffer.current = ''; }, 250);
      }
    };
    window.addEventListener('keydown', alTeclear);
    return () => { window.removeEventListener('keydown', alTeclear); clearTimeout(reloj.current); };
  }, [buscar]);

  const limpiar = () => { setProducto(null); setOpciones([]); setTexto(''); setAviso(''); setErrorImp(''); setAyudaImp(false); };

  // Un error de la impresora: si cerraron la lista sin elegir (o la impresora
  // no estaba), se explica cómo emparejarla; si no, se muestra qué pasó.
  const mostrarFalla = (e: any, porDefecto: string) => {
    if (eligioNada(e)) { setAyudaImp(true); return; }
    setErrorImp(e?.message || porDefecto);
  };

  const vincularImpresora = async (comoLE = false) => {
    setErrorImp('');
    setAyudaImp(false);
    setPrueba(null);
    setConectando(true);
    try { setImpresora(await conectarImpresora(comoLE)); }
    catch (e: any) { setImpresora(impresoraConectada()); mostrarFalla(e, 'No pude conectar la impresora.'); }
    finally { setConectando(false); }
  };

  // En la compu sin impresora Bluetooth elegida (o donde no hay Bluetooth), la
  // impresión de la compu con la misma etiqueta dibujada, una hoja por copia.
  // Si no, la impresora Bluetooth.
  const porLaCompu = !puedeBluetooth || (equipo === 'compu' && !impresora);
  // Un Android con un navegador que no le habla a la Zebra (Samsung Internet, un
  // Chrome viejo): la lista que abriría es la de Bluetooth LE, donde la Zebra
  // nunca aparece. Se dice qué falta en lugar de abrir esa lista.
  const faltaChrome = equipo === 'celular' && !conSerie && !impresora;
  const imprimir = async () => {
    if (!producto || !dibujo) return;
    if (faltaChrome) { setErrorImp('Para imprimir en la Zebra hace falta abrir el panel en Google Chrome: mirá el aviso de arriba.'); return; }
    if (porLaCompu) { window.print(); return; }
    setImprimiendo(true);
    setErrorImp('');
    setAyudaImp(false);
    try {
      await imprimirMapa(dibujo, copias);
      setImpresora(impresoraConectada());
    } catch (e: any) {
      mostrarFalla(e, 'No pude imprimir.');
    } finally {
      setImprimiendo(false);
    }
  };

  // Un marco al borde de la etiqueta: muestra si la medida elegida es la del rollo.
  const probar = async () => {
    setErrorImp('');
    setAyudaImp(false);
    setPrueba(null);
    try {
      const estado = await imprimirPrueba(anchoMm, altoMm, dibujarPrueba(anchoMm, altoMm, await prepararDibujo()));
      setPrueba(estado ?? 'mandada');
      setImpresora(impresoraConectada());
    } catch (e: any) {
      mostrarFalla(e, 'No pude imprimir la prueba.');
    }
  };

  // Con un producto abierto va al lado de «Imprimir etiqueta»; sin producto, debajo
  // de «conectar impresora» (hasta el 23/12/2026 ahí no se veía: fallaba y no decía nada).
  const fallaImp = errorImp ? (
    <Aviso tono="error" className="mt-3">
      <span className="block">{errorImp}</span>
      <span className="mt-1 block text-xs opacity-70">Este equipo: {navegador}.</span>
    </Aviso>
  ) : null;

  return (
    <div className="space-y-4">
      {/* al imprimir desde la PC sale solo la etiqueta dibujada, a su medida: una hoja
          por copia y nada más. La etiqueta cuelga directo del body (createPortal) y todo
          lo demás del body sale de la hoja con display:none. Antes lo demás quedaba
          invisible pero OCUPANDO LUGAR, y cada impresión agregaba hojas en blanco (en la
          Zebra, etiquetas tiradas): 1 etiqueta = 4 hojas en la prueba del 18/12/2026. */}
      <style>{`
        @media print {
          body > *:not(#etiqueta) { display: none !important; }
          html, body { margin: 0 !important; padding: 0 !important; min-height: 0 !important; height: auto !important; background: #fff !important; }
          /* display: block con !important: el display:none en línea de la etiqueta le gana a la clase */
          #etiqueta { display: block !important; width: ${anchoMm}mm; }
          @page { size: ${anchoMm}mm ${altoMm}mm; margin: 0; }
        }
      `}</style>

      <form
        onSubmit={(e) => { e.preventDefault(); buscar(texto); }}
        className="flex gap-2 print:hidden"
      >
        <Entrada
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Pasá el lector, o escribí nombre / código"
          aria-label="Buscar producto"
          className="min-w-0 flex-1"
          autoFocus
        />
        <Boton type="submit" className="shrink-0">
          {buscando ? '…' : 'Buscar'}
        </Boton>
      </form>

      {equipo !== 'iphone' && (puedeBluetooth || equipo === 'compu' || faltaChrome) && (
        <div className="space-y-2 text-xs print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span className={unir('min-w-0 break-words', impresora ? 'text-ok' : 'text-tinta/60')}>
              {impresora
                ? `Impresora: ${impresora}`
                : equipo === 'compu' ? 'Imprime por la impresora de esta compu' : 'Impresora de etiquetas sin conectar'}
            </span>
            {puedeBluetooth && !faltaChrome && (
              <Boton variante="fantasma" tamano="chico" disabled={conectando} onClick={() => vincularImpresora()}>
                {conectando ? 'conectando…' : impresora ? 'cambiar' : equipo === 'compu' ? 'usar una por Bluetooth' : 'conectar impresora'}
              </Boton>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <label className="flex min-w-0 items-center gap-2 text-tinta/60">
              <span className="shrink-0">Etiqueta</span>
              <Selector
                value={medida}
                onChange={(e) => cambiarMedida(e.target.value)}
                opciones={MEDIDAS.map((m) => ({ valor: m.id, etiqueta: m.nombre }))}
                className="min-w-0"
              />
            </label>
            {/* la prueba es de la impresora Bluetooth; en la compu, la vista previa de la impresión ya muestra cómo calza */}
            {!porLaCompu && !faltaChrome && (
              <Boton variante="fantasma" tamano="chico" onClick={probar}>
                imprimir prueba
              </Boton>
            )}
          </div>
          {!producto && fallaImp}
          {prueba && <ResultadoPrueba estado={prueba} />}
          {faltaChrome && (
            <Aviso
              tono="atencion"
              titulo="Para la Zebra hace falta Google Chrome"
              accion={
                hayBluetooth() ? (
                  <Boton variante="fantasma" tamano="chico" onClick={() => vincularImpresora(true)}>
                    Es otra impresora (Bluetooth LE)
                  </Boton>
                ) : undefined
              }
            >
              <span className="block">Este celular abrió el panel con {navegador}, que no se conecta con la Zebra.</span>
              <span className="block">Abrí Google Chrome, entrá al panel y andá a Precios. Si ya estás en Chrome, actualizalo desde Play Store.</span>
            </Aviso>
          )}
          {ayudaImp && !faltaChrome && (
            <Aviso
              tono="info"
              titulo="¿No aparece la impresora en la lista?"
              accion={
                hayBluetooth() ? (
                  <Boton variante="fantasma" tamano="chico" onClick={() => vincularImpresora(true)}>
                    Es otra impresora (Bluetooth LE)
                  </Boton>
                ) : undefined
              }
            >
              <span className="block">1. Prendé la Zebra y fijate que figure en Ajustes › Bluetooth, en «Dispositivos vinculados». Con «Vinculado» alcanza: ahí no llega a decir «Conectado», la conexión se hace desde esta pantalla.</span>
              <span className="block">2. En la lista sale con ese mismo nombre (por ejemplo «ImpresoraPrecios») o con su número de serie, que empieza con XXQL. Tocala y después «Conectar».</span>
              {equipo === 'celular' ? (
                <span className="block">3. Si la lista sale vacía, a Chrome le falta un permiso: Ajustes › Aplicaciones › Chrome › Permisos › Dispositivos cercanos › Permitir. Después volvé a tocar «conectar impresora».</span>
              ) : (
                <span className="block">3. Si la lista sale vacía, la Zebra no está emparejada con esta compu: emparejala en Configuración › Bluetooth.</span>
              )}
              <span className="block">4. Si aparece y no conecta, fijate en el menú Bluetooth de la Zebra: «Connected: yes» quiere decir que la tiene tomada otro equipo. Cerrá Precios en los demás, apagá y prendé la Zebra, y probá de nuevo.</span>
              <span className="mt-1 block text-xs opacity-70">Este equipo: {navegador}.</span>
            </Aviso>
          )}
        </div>
      )}

      {aviso && <Aviso tono="error" className="print:hidden">{aviso}</Aviso>}

      {opciones.length > 0 && (
        <Tarjeta relleno={false} className="divide-y divide-black/[0.06] overflow-hidden print:hidden">
          <p className="px-4 py-2 text-xs text-tinta/60">{opciones.length} coincidencias — tocá la que buscás</p>
          {opciones.map((p) => (
            <button
              key={p.sku}
              type="button"
              onClick={() => { setProducto(p); setOpciones([]); }}
              className={unir('flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-crema-claro', FOCO_ADENTRO)}
            >
              <span className="min-w-0">
                <span className="block min-w-0 break-words text-sm text-tinta">{p.nombre}</span>
                <span className="text-xs text-tinta/60">{p.sku}{p.marca ? ` · ${p.marca}` : ''}</span>
              </span>
              <span className="importe shrink-0 font-semibold text-tinta">{pesos(p.precio)}</span>
            </button>
          ))}
        </Tarjeta>
      )}

      {producto && (
        <>
          <Tarjeta className="print:hidden">
            <div className="flex gap-4">
              {producto.imagenUrl && (
                <img src={producto.imagenUrl} alt="" className="size-20 shrink-0 rounded-xl border border-black/[0.06] object-cover" />
              )}
              <div className="min-w-0">
                <p className="break-words text-lg font-semibold leading-tight text-tinta">{producto.nombre}</p>
                <p className="mt-0.5 break-words text-xs text-tinta/60">
                  {producto.sku}
                  {producto.marca ? ` · ${producto.marca}` : ''}
                  {producto.categoria ? ` · ${producto.categoria}` : ''}
                  {producto.esAlcohol ? ' · +18' : ''}
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-crema-claro px-4 py-5 text-center">
              {producto.descuento && producto.precioLista != null && (
                <p className="importe text-sm text-tinta/60 line-through">{pesos(producto.precioLista)}</p>
              )}
              {/* el precio se achica con la pantalla para no salirse en un equipo de mano angosto */}
              <p className="importe text-[clamp(2.25rem,12vw,3rem)] font-bold leading-none tracking-tight text-tinta">{pesos(producto.precio)}</p>
              {producto.descuento && <p className="mt-1 text-sm font-semibold text-marca-hondo">{producto.descuento}</p>}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {sucursales.map((s) => {
                const st = producto.stockPorSucursal?.find((x) => x.sucursal_id === s.id);
                const cant = Number(st?.cantidad ?? 0);
                return (
                  <div key={s.id} className="min-w-0 rounded-xl border border-black/[0.06] px-3 py-2">
                    <p className="truncate text-xs text-tinta/60">{s.nombre}</p>
                    <p className={`importe text-lg font-semibold ${cant > 0 ? 'text-tinta' : 'text-marca-hondo'}`}>{cant}</p>
                  </div>
                );
              })}
            </div>

            {producto.codigosBarras?.length > 0 && (
              <p className="mt-2 break-all font-mono text-xs text-tinta/60">{producto.codigosBarras.join(' · ')}</p>
            )}

            {/* la etiqueta tal cual sale de la impresora, en blanco y negro */}
            <div className={unir('mt-4 rounded-xl bg-crema-claro px-4 py-4', letraEtiqueta.className)}>
              <p className="text-xs text-tinta/60">Así sale la etiqueta · {medidaPorId(medida).nombre}</p>
              <div className="mt-2 flex justify-center">
                {dibujo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={dibujo.imagen}
                    alt={`Etiqueta de ${producto.nombre}`}
                    width={dibujo.ancho}
                    height={dibujo.alto}
                    className="h-auto w-full max-w-[17.5rem] rounded-[3px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.18)] [image-rendering:pixelated]"
                  />
                ) : (
                  <div className="aspect-[5/3] w-full max-w-[17.5rem] rounded-[3px] bg-white" />
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:items-center">
              {equipo === 'iphone' ? (
                <p className="col-span-2 text-xs text-tinta/60 sm:flex-1">
                  Desde un iPhone no se imprimen etiquetas: Apple no deja que el sistema use el Bluetooth. Imprimila desde la compu o desde un celular Android.
                </p>
              ) : (
              <>
              <Boton
                onClick={imprimir}
                disabled={imprimiendo}
                className="col-span-2 sm:flex-1"
              >
                {imprimiendo ? 'Imprimiendo…' : 'Imprimir etiqueta'}
              </Boton>
              {/* cuántas etiquetas: reponer una góndola son varias del mismo */}
              <div className="flex items-center justify-self-start rounded-full border border-black/15 bg-white" role="group" aria-label="Cantidad de etiquetas">
                <button
                  type="button"
                  onClick={() => setCopias((c) => Math.max(1, c - 1))}
                  aria-label="Una etiqueta menos"
                  className={unir('grid size-11 place-items-center rounded-full text-lg text-tinta/70 hover:text-tinta sm:size-10', FOCO_ADENTRO)}
                >
                  −
                </button>
                <span className="importe w-6 text-center text-sm text-tinta" aria-live="polite">{copias}</span>
                <button
                  type="button"
                  onClick={() => setCopias((c) => Math.min(20, c + 1))}
                  aria-label="Una etiqueta más"
                  className={unir('grid size-11 place-items-center rounded-full text-lg text-tinta/70 hover:text-tinta sm:size-10', FOCO_ADENTRO)}
                >
                  +
                </button>
              </div>
              </>
              )}
              <Boton variante="secundario" onClick={limpiar} className={equipo === 'iphone' ? 'col-span-2' : undefined}>
                Otro
              </Boton>
            </div>
            {fallaImp}
          </Tarjeta>

          {/* Etiqueta: lo único que se ve al imprimir desde la PC (la misma que va a la Zebra),
              una hoja por copia, así «− 3 +» también vale en la compu */}
          {montado && createPortal(
            <div id="etiqueta" style={{ display: 'none' }}>
              {dibujo && Array.from({ length: copias }, (_, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={i}
                  src={dibujo.imagen}
                  alt=""
                  style={{ display: 'block', width: `${anchoMm}mm`, height: 'auto', imageRendering: 'pixelated', breakInside: 'avoid', breakAfter: i < copias - 1 ? 'page' : 'auto' }}
                />
              ))}
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

/**
 * Lo que contestó la Zebra después de «imprimir prueba», en palabras, y qué
 * hacer si no salió nada: probarla sola, sin el sistema, con su etiqueta de
 * configuración. Si esa tampoco sale, es la impresora o el rollo.
 */
function ResultadoPrueba({ estado }: { estado: EstadoZebra | 'mandada' }) {
  const siNoSale = (
    <>
      <span className="mt-1 block">
        Si no salió nada, probá la Zebra sola: apagala, mantené apretado el botón de avance de papel, apretá y soltá el de prender, y soltá el de avance cuando empiece a imprimir. Si tampoco sale nada, el problema es la impresora o el rollo, no el sistema.
      </span>
      <span className="mt-1 block">Si sale en blanco, el rollo tiene que ser de papel térmico: raspado con la uña se pone negro.</span>
    </>
  );
  if (estado === 'mandada') return <Aviso tono="ok" titulo="Se mandó la prueba">{siNoSale}</Aviso>;
  const { papel, tapa, idioma } = estado;
  if (tapa === 'open') {
    return <Aviso tono="atencion" titulo="La Zebra dice que la tapa está abierta">Cerrala hasta que haga clic y volvé a tocar «imprimir prueba».</Aviso>;
  }
  if (papel === 'out') {
    return (
      <Aviso tono="atencion" titulo="La Zebra dice que no tiene papel">
        O no encuentra la etiqueta. Revisá que el rollo esté bien puesto y la tapa cerrada, y volvé a tocar «imprimir prueba».
      </Aviso>
    );
  }
  if (!papel && !tapa && !idioma) {
    return <Aviso tono="info" titulo="Se mandó la prueba, pero la Zebra no contestó cómo está">{siNoSale}</Aviso>;
  }
  const partes = [papel === 'ok' && 'papel bien', tapa === 'ok' && 'tapa cerrada', idioma && `idioma ${idioma}`].filter(Boolean);
  return (
    <Aviso tono="ok" titulo="Se mandó la prueba">
      <span className="block">La Zebra dice: {partes.join(' · ')}.</span>
      {siNoSale}
    </Aviso>
  );
}
