// Impresoras de etiquetas por Bluetooth, desde el navegador y sin app intermedia.
//
// Dos caminos, porque las impresoras hablan dos Bluetooth distintos:
//
// 1. Bluetooth CLÁSICO (puerto serie, «SPP»): la Zebra QLn320 que compró ODB en
//    diciembre de 2026, y cualquier Zebra de antes de la serie ZQ500. Chrome lo
//    maneja con Web Serial (en Android desde 2025; en la PC desde Chrome 117).
//    La impresora se empareja UNA vez en los Ajustes de Bluetooth del equipo y
//    después se elige en el panel. A la Zebra se le habla en ZPL, su idioma.
//
// 2. Bluetooth LE: la Urovo K419 (CPCL) y las Zebra que traen LE (ZQ500 en
//    adelante: ZPL por su «Parser Service»). Chrome lo maneja con Web Bluetooth.
//
// La etiqueta en sí (letra, lugar de cada cosa, código de barras) la dibuja
// `etiqueta-dibujo.ts`: a la impresora le llega una imagen, la misma que se ve
// en pantalla. Acá solo se conecta y se manda.

import { mapaCPCL, mapaZPL, zplPrueba, type Mapa } from './etiqueta-dibujo';

/** Las medidas de etiqueta troquelada que se pueden elegir en el equipo. */
export const MEDIDAS = [
  { id: '50x25', anchoMm: 50, altoMm: 25, nombre: '50 × 25 mm' },
  { id: '50x30', anchoMm: 50, altoMm: 30, nombre: '50 × 30 mm' },
  { id: '58x40', anchoMm: 58, altoMm: 40, nombre: '58 × 40 mm' },
  { id: '76x51', anchoMm: 76, altoMm: 51, nombre: '76 × 51 mm (3 × 2 pulgadas)' },
] as const;
export type IdMedida = (typeof MEDIDAS)[number]['id'];
export const MEDIDA_POR_DEFECTO: IdMedida = '50x30';
export const medidaPorId = (id: string | null | undefined) => MEDIDAS.find((m) => m.id === id) ?? MEDIDAS[1];

const utf8 = (s: string) => new TextEncoder().encode(s);

// ------------------------------------------------------------------ conexión

/** Chrome con Web Bluetooth (impresoras Bluetooth LE). */
export function hayBluetooth(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as any).bluetooth;
}

/** Chrome con Web Serial (impresoras Bluetooth clásico, como la Zebra QLn320). */
export function haySerie(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as any).serial;
}

/** Este equipo puede mandarle etiquetas a una impresora Bluetooth. */
export function puedeImprimirEtiquetas(): boolean {
  return haySerie() || hayBluetooth();
}

/**
 * Con qué navegador se abrió el panel en este equipo: «Chrome 143», «Samsung
 * Internet 28». Se muestra en la ayuda de la impresora, así una foto de la
 * pantalla ya dice si el navegador puede hablarle a la Zebra.
 */
export function navegadorDelEquipo(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  const version = (re: RegExp) => ua.match(re)?.[1];
  // una app que abre el panel adentro (no Chrome): no tiene Bluetooth
  if (/; wv\)/.test(ua)) return 'una app que no es Chrome';
  const samsung = version(/SamsungBrowser\/(\d+)/);
  if (samsung) return `Samsung Internet ${samsung}`;
  const edge = version(/Edg(?:A|iOS)?\/(\d+)/);
  if (edge) return `Edge ${edge}`;
  const opera = version(/OPR\/(\d+)/);
  if (opera) return `Opera ${opera}`;
  const firefox = version(/(?:Firefox|FxiOS)\/(\d+)/);
  if (firefox) return `Firefox ${firefox}`;
  const chrome = version(/(?:Chrome|CriOS)\/(\d+)/);
  if (chrome) return `Chrome ${chrome}`;
  if (/Safari\//.test(ua)) return 'Safari';
  return 'un navegador sin nombre';
}

const SPP = '00001101-0000-1000-8000-00805f9b34fb'; // puerto serie de Bluetooth clásico
const ZEBRA_LE = '38eb4a80-c570-11e3-9507-0002a5d5c51b'; // «Parser Service» de las Zebra con LE
const ZEBRA_LE_ESCRIBIR = '38eb4a82-c570-11e3-9507-0002a5d5c51b'; // «To Printer Data»

// UUIDs de los perfiles serie sobre BLE que usan las térmicas chinas. No hay un
// estándar: cada fabricante toma uno. Se prueban todos y, si ninguno aparece,
// se busca cualquier característica que acepte escritura.
const SERVICIOS_LE = [
  ZEBRA_LE,
  '000018f0-0000-1000-8000-00805f9b34fb', // el más común en térmicas chinas
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip/ISSC transparent UART
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

type ConexionSerie = {
  tipo: 'serie';
  puerto: any;
  nombre: string;
  /** ya se le dijo a la Zebra que hable ZPL en esta visita a la pantalla */
  zplPuesto: boolean;
  /** quien escucha lo que contesta la impresora, mientras el puerto está abierto */
  lector: any | null;
  /** lo último que contestó la impresora */
  recibido: string;
};
type ConexionLE = { tipo: 'le'; device: any; caracteristica: any; lenguaje: 'zpl' | 'cpcl'; nombre: string };
let conexion: ConexionSerie | ConexionLE | null = null;

const CLAVE_NOMBRE = 'odb.impresora.nombre';
const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento: se vuelve a elegir */ } };

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** El usuario cerró la lista sin elegir: no es un error. */
export const eligioNada = (e: any) => e?.name === 'NotFoundError' || e?.name === 'AbortError';

// ---- Bluetooth clásico (Web Serial)

async function abrir(puerto: any) {
  if (puerto.writable) return;
  try {
    // por Bluetooth la velocidad no se usa, pero Web Serial la pide igual
    await puerto.open({ baudRate: 9600 });
  } catch (e: any) {
    if (e?.name === 'InvalidStateError') return; // ya estaba abierto
    throw new Error('No pude conectar con la impresora. Fijate que esté prendida y cerca. Si en la Zebra, en el menú Bluetooth, dice «Connected: yes», la tiene tomada otro equipo: cerrá Precios en los demás celulares y compus, apagá y prendé la Zebra, y probá de nuevo.');
  }
}

async function escribirSerie(puerto: any, bytes: Uint8Array) {
  const w = puerto.writable.getWriter();
  try { await w.write(bytes); } finally { w.releaseLock(); }
}

const nuevaConexionSerie = (puerto: any, nombre: string): ConexionSerie =>
  ({ tipo: 'serie', puerto, nombre, zplPuesto: false, lector: null, recibido: '' });

/**
 * Mientras el puerto está abierto, un solo lector queda escuchando lo que
 * contesta la impresora. Antes se abría un lector por pregunta y se cancelaba
 * al terminar: cancelar vacía el canal, y en Android (Bluetooth por Web Serial
 * desde Chrome 138) es el paso menos probado. El 18/12/2026 el A57 de ODB
 * conectaba la Zebra y no imprimía; esta fue una de las sospechas. Escuchar todo
 * el tiempo es como lo hacen las apps de Android con el Bluetooth.
 */
function escuchar(c: ConexionSerie) {
  if (c.lector || !c.puerto.readable) return;
  let lector: any;
  try { lector = c.puerto.readable.getReader(); } catch { return; }
  c.lector = lector;
  const dec = new TextDecoder();
  (async () => {
    try {
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        c.recibido = (c.recibido + dec.decode(value, { stream: true })).slice(-2000);
      }
    } catch { /* se cortó: al volver a abrir se escucha de nuevo */ }
    finally {
      try { lector.releaseLock(); } catch { /* ya suelto */ }
      if (c.lector === lector) c.lector = null;
    }
  })();
}

/**
 * La Zebra clásica atiende a un equipo por vez. Precios dejaba el puerto abierto
 * mientras la pantalla siguiera abierta, y así un celular se la tapaba a los demás
 * (23/12/2026: la Zebra decía «Connected: yes» y el Android no conectaba). Ahora se
 * suelta sola a los segundos de no usarla, o al salir de la pantalla; sigue elegida
 * y se vuelve a abrir con la próxima etiqueta.
 */
const SOLTAR_MS = 15000;
let enUso = 0;
let reloj: ReturnType<typeof setTimeout> | null = null;
let soltando: Promise<void> | null = null;

function soltar() {
  if (reloj) clearTimeout(reloj);
  reloj = null;
  const c = conexion;
  if (enUso > 0 || soltando || c?.tipo !== 'serie' || !c.puerto.writable) return;
  c.zplPuesto = false; // en el medio la puede usar otro equipo
  soltando = cerrarSerie(c).then(() => espera(600)).finally(() => { soltando = null; });
}

/** Hace algo con la impresora sin que se suelte en el medio; al terminar, arranca la cuenta. */
async function usando<T>(tarea: () => Promise<T>): Promise<T> {
  enUso++;
  if (reloj) clearTimeout(reloj);
  reloj = null;
  try {
    if (soltando) await soltando;
    return await tarea();
  } finally {
    enUso--;
    if (enUso === 0) {
      if (reloj) clearTimeout(reloj);
      reloj = setTimeout(soltar, SOLTAR_MS);
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) soltar(); });
  window.addEventListener('pagehide', soltar);
}

async function abrirSerie(c: ConexionSerie) {
  await abrir(c.puerto);
  escuchar(c);
}

async function cerrarSerie(c: ConexionSerie) {
  const lector = c.lector;
  c.lector = null;
  try { await lector?.cancel(); } catch { /* ya cerrado */ }
  try { await c.puerto.close(); } catch { /* ya cerrado */ }
}

/** Le pregunta un dato a la Zebra («device.product_name») y espera la respuesta un rato. */
async function preguntar(c: ConexionSerie, variable: string, ms = 1500): Promise<string | null> {
  if (!c.puerto.writable) return null;
  c.recibido = '';
  try {
    await escribirSerie(c.puerto, utf8(`! U1 getvar "${variable}"\r\n`));
  } catch {
    return null;
  }
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    const m = c.recibido.match(/"([^"]*)"/);
    if (m) {
      const valor = m[1].trim();
      return valor && valor !== '?' ? valor : null; // «?» = la impresora no conoce ese dato
    }
    await espera(50);
  }
  return null;
}

/**
 * La Zebra imprime ZPL solo si está en ese idioma; si quedó en otro (de fábrica,
 * o configurada por quien la vendió), la etiqueta le llega y no sale nada. Se lo
 * dice una vez por visita a la pantalla, sin preguntar antes: si la respuesta no
 * llega, igual queda en ZPL. La orden «! U1 setvar» la entiende en cualquier idioma.
 */
async function ponerZPL(c: ConexionSerie) {
  if (c.zplPuesto) return;
  await escribirSerie(c.puerto, utf8('! U1 setvar "device.languages" "zpl"\r\n'));
  await espera(500);
  c.zplPuesto = true;
}

/**
 * Abre la lista de impresoras emparejadas por Bluetooth clásico y deja lista la
 * elegida. La impresora tiene que estar emparejada antes en los Ajustes del equipo.
 */
async function conectarSerie(): Promise<string> {
  const serial = (navigator as any).serial;
  // En la PC, solo los puertos serie por Bluetooth: así no aparecen los cables USB.
  // En Android la lista ya es de lo emparejado por Bluetooth y va sin filtro: el
  // filtro por servicio ahí no suma nada y es una razón menos para que la Zebra
  // emparejada no figure (18/12/2026: en el A57 de ODB la Zebra estaba vinculada y Precios no la conectaba).
  const enAndroid = /Android/i.test(navigator.userAgent);
  const opciones = enAndroid
    ? { allowedBluetoothServiceClassIds: [SPP] }
    : { filters: [{ bluetoothServiceClassId: SPP }], allowedBluetoothServiceClassIds: [SPP] };
  let puerto: any;
  try {
    puerto = await serial.requestPort(opciones);
  } catch (e: any) {
    if (e?.name !== 'TypeError') throw e;
    puerto = await serial.requestPort(); // Chrome viejo: sin filtro
  }
  // la impresora de antes se suelta: si es la misma, se vuelve a abrir limpia
  if (conexion?.tipo === 'serie') {
    const misma = conexion.puerto === puerto;
    await cerrarSerie(conexion);
    if (misma) await espera(600); // el Bluetooth de Android tarda en soltar el canal
  }
  conexion = null;
  const c = nuevaConexionSerie(puerto, 'Zebra');
  try {
    await abrirSerie(c);
  } catch {
    // el primer intento por Bluetooth clásico a veces falla: se prueba una vez más
    await cerrarSerie(c);
    await espera(1000);
    await abrirSerie(c);
  }
  const modelo = await preguntar(c, 'device.product_name');
  c.nombre = modelo ? `Zebra ${modelo}` : 'Zebra';
  conexion = c;
  guardar(CLAVE_NOMBRE, c.nombre);
  return c.nombre;
}

/**
 * Al abrir la pantalla: si en este equipo ya se eligió una impresora por
 * Bluetooth clásico, queda lista sin volver a elegirla.
 */
export async function recuperarImpresora(): Promise<string | null> {
  if (conexion) return conexion.nombre;
  if (!haySerie()) return null;
  try {
    const puertos: any[] = await (navigator as any).serial.getPorts();
    const puerto = puertos.find((p) => p.getInfo?.()?.bluetoothServiceClassId) ?? null;
    if (!puerto) return null;
    const nombre = leer(CLAVE_NOMBRE) || 'Zebra';
    conexion = nuevaConexionSerie(puerto, nombre);
    return nombre;
  } catch {
    return null;
  }
}

// ---- Bluetooth LE (Web Bluetooth)

/** Busca por dónde mandarle los datos: primero el servicio de Zebra, después cualquiera que acepte escritura. */
async function buscarCaracteristica(server: any): Promise<{ caracteristica: any; lenguaje: 'zpl' | 'cpcl' }> {
  try {
    const zebra = await server.getPrimaryService(ZEBRA_LE);
    return { caracteristica: await zebra.getCharacteristic(ZEBRA_LE_ESCRIBIR), lenguaje: 'zpl' };
  } catch { /* no es una Zebra */ }
  const servicios = await server.getPrimaryServices();
  for (const s of servicios) {
    let cs: any[] = [];
    try { cs = await s.getCharacteristics(); } catch { continue; }
    const escribible = cs.find((c: any) => c.properties?.write || c.properties?.writeWithoutResponse);
    if (escribible) return { caracteristica: escribible, lenguaje: 'cpcl' };
  }
  throw new Error('La impresora se conectó pero no expone por dónde enviarle los datos.');
}

async function conectarLE(): Promise<string> {
  const device = await (navigator as any).bluetooth.requestDevice({
    // se listan TODAS: el nombre del equipo varía por lote y filtrar de más
    // hace que la impresora no aparezca en la lista
    acceptAllDevices: true,
    optionalServices: SERVICIOS_LE,
  });
  const server = await device.gatt.connect();
  const { caracteristica, lenguaje } = await buscarCaracteristica(server);
  const nombre = device.name || 'impresora';
  conexion = { tipo: 'le', device, caracteristica, lenguaje, nombre };
  device.addEventListener?.('gattserverdisconnected', () => {
    if (conexion?.tipo === 'le' && conexion.device === device) conexion = null;
  });
  return nombre;
}

/**
 * Elige la impresora. Por defecto, Bluetooth clásico (la Zebra QLn320) si el
 * navegador lo maneja; `comoLE` abre la lista de Bluetooth LE (la Urovo K419).
 */
export async function conectarImpresora(comoLE = false): Promise<string> {
  if (!comoLE && haySerie()) return usando(conectarSerie);
  if (hayBluetooth()) return conectarLE();
  throw new Error('Este navegador no maneja Bluetooth. Usá Chrome en el equipo de mano.');
}

export function impresoraConectada(): string | null {
  if (!conexion) return null;
  if (conexion.tipo === 'le' && !conexion.device?.gatt?.connected) return null;
  return conexion.nombre;
}

/** Envía los bytes en pedazos: BLE no acepta un envío grande de una. */
async function enviarLE(c: ConexionLE, bytes: Uint8Array) {
  if (!c.device.gatt.connected) {
    const server = await c.device.gatt.connect();
    const r = await buscarCaracteristica(server);
    c.caracteristica = r.caracteristica;
    c.lenguaje = r.lenguaje;
  }
  const car = c.caracteristica;
  const TROZO = 180;
  for (let i = 0; i < bytes.length; i += TROZO) {
    const parte = bytes.slice(i, i + TROZO);
    if (car.properties?.writeWithoutResponse && car.writeValueWithoutResponse) {
      await car.writeValueWithoutResponse(parte);
      await espera(20); // sin acuse, hay que darle aire
    } else {
      await car.writeValue(parte);
    }
  }
}

async function enviarSerie(c: ConexionSerie, bytes: Uint8Array) {
  try {
    await abrirSerie(c);
    await ponerZPL(c);
    await escribirSerie(c.puerto, bytes);
  } catch {
    // la impresora se apagó o se alejó y volvió: se reconecta una vez
    await cerrarSerie(c);
    await espera(600);
    await abrirSerie(c);
    await ponerZPL(c);
    await escribirSerie(c.puerto, bytes);
  }
}

async function enviar(zpl: string, cpcl: () => Uint8Array) {
  if (!conexion) await conectarImpresora();
  const c = conexion!;
  if (c.tipo === 'serie') return enviarSerie(c, utf8(zpl));
  return enviarLE(c, c.lenguaje === 'zpl' ? utf8(zpl) : cpcl());
}

/** Lo que la Zebra dice de sí misma después de la prueba; null = no contestó. */
export type EstadoZebra = { papel: string | null; tapa: string | null; idioma: string | null };

/**
 * La etiqueta de prueba: un marco al borde y «Prueba ODB», con las letras de la
 * propia Zebra (sin imagen), así sale aunque falle la imagen de la etiqueta.
 * Después se le pregunta a la Zebra si tiene papel, si la tapa está cerrada y en
 * qué idioma quedó. Con una impresora Bluetooth LE no se pregunta nada.
 */
export async function imprimirPrueba(anchoMm: number, altoMm: number, dibujo: Mapa): Promise<EstadoZebra | null> {
  return usando(() => mandarPrueba(anchoMm, altoMm, dibujo));
}

async function mandarPrueba(anchoMm: number, altoMm: number, dibujo: Mapa): Promise<EstadoZebra | null> {
  await enviar(zplPrueba(anchoMm, altoMm), () => mapaCPCL(dibujo));
  if (conexion?.tipo !== 'serie') return null;
  const c = conexion;
  await espera(800); // que empiece a imprimir antes de preguntarle
  return {
    papel: await preguntar(c, 'media.status'),
    tapa: await preguntar(c, 'head.latch'),
    idioma: await preguntar(c, 'device.languages'),
  };
}

/** Imprime la etiqueta ya dibujada. Si no hay impresora elegida, la pide primero. */
export async function imprimirMapa(m: Mapa, copias = 1): Promise<void> {
  const zpl = mapaZPL(m, copias);
  await usando(() => enviar(zpl, () => mapaCPCL(m, copias)));
}
