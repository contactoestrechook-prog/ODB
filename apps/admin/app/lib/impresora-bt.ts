// Impresoras de etiquetas por Bluetooth, desde el navegador y sin app intermedia.
//
// Dos caminos, porque las impresoras hablan dos Bluetooth distintos:
//
// 1. Bluetooth CLÁSICO (puerto serie, «SPP»): la Zebra QLn320 que compró ODB en
//    diciembre de 2026, y cualquier Zebra de antes de la serie ZQ500. Chrome lo
//    maneja con Web Serial (en Android desde 2025; en la PC desde Chrome 117).
//    La impresora se empareja UNA vez en los Ajustes de Bluetooth del equipo y
//    después se elige en el panel. A la Zebra se le manda ZPL, su idioma: con
//    acentos de verdad, letra que se agranda sin pixelarse y código de barras
//    dibujado por la impresora.
//
// 2. Bluetooth LE: la Urovo K419 (CPCL) y las Zebra que traen LE (ZQ500 en
//    adelante: ZPL por su «Parser Service»). Chrome lo maneja con Web Bluetooth.
//
// El código de barras lo dibuja LA IMPRESORA a partir del número: un código mal
// dibujado no escanea, o peor, escanea otro producto.

// ------------------------------------------------------------------ la etiqueta

export type Etiqueta = {
  nombre: string;
  marca?: string | null;
  precio: number | null;
  promo?: string | null;
  codigo?: string | null; // código de barras a imprimir
  sku?: string | null;
  anchoMm?: number; // ancho de la etiqueta (por defecto 50)
  altoMm?: number; // alto de la etiqueta (por defecto 30)
  copias?: number;
};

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

const pesos = (n: number | null) => (n == null ? '' : '$' + Math.round(n).toLocaleString('es-AR'));

const PPM = 8; // puntos por mm a 203 dpi (la QLn320 y la K419)
const CABEZAL_QLN320 = 576; // 72 mm de cabezal: una etiqueta más ancha se imprime en estos 72 mm

const entre = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Las térmicas en CPCL no imprimen acentos salvo que se les configure la tabla
// de caracteres. "LIMON" se lee; "LIM?N" es un cartel roto. Se sacan y listo.
const sinAcentos = (s: string) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, ' ').trim();

// En ZPL los acentos van (^CI28 = UTF-8). Lo único que rompe el formato son ^ y ~,
// que abren comandos, y los caracteres de control.
const textoZPL = (s: string | null | undefined) =>
  String(s ?? '').replace(/[\^~]/g, ' ').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();

// Dígito verificador de EAN/UPC: si el número trae el suyo bien, se imprime en
// su simbología de góndola; si no, va en CODE128 tal cual, para que el lector
// lea exactamente el número que tiene el producto en el sistema.
function verificadorEAN(d: string): boolean {
  const n = d.length;
  let suma = 0;
  for (let i = 0; i < n - 1; i++) suma += Number(d[i]) * ((n - 1 - i) % 2 === 1 ? 3 : 1);
  return (10 - (suma % 10)) % 10 === Number(d[n - 1]);
}

type Barras = { zpl: (alto: number) => string; modulos: number };

function codigoDeBarras(codigo: string): Barras {
  const d = codigo.replace(/\D/g, '');
  if (d.length === 13 && verificadorEAN(d)) {
    // ^BE pone solo el verificador: se le pasan los 12 primeros
    return { modulos: 95 + 9, zpl: (h) => `^BEN,${h},Y,N^FD${d.slice(0, 12)}^FS` };
  }
  if (d.length === 8 && verificadorEAN(d)) {
    return { modulos: 67, zpl: (h) => `^B8N,${h},Y,N^FD${d.slice(0, 7)}^FS` };
  }
  if (d.length === 12 && verificadorEAN(d)) {
    return { modulos: 95 + 18, zpl: (h) => `^BUN,${h},Y,N,Y^FD${d.slice(0, 11)}^FS` };
  }
  // CODE128 en modo automático: los dígitos van de a pares (subconjunto C)
  const soloDigitos = /^\d+$/.test(codigo);
  const simbolos = soloDigitos ? Math.ceil(codigo.length / 2) + (codigo.length % 2) : codigo.length;
  return { modulos: 35 + 11 * simbolos, zpl: (h) => `^BCN,${h},Y,N,N,A^FD${codigo}^FS` };
}

/**
 * Arma la etiqueta en ZPL (Zebra). 203 dpi = 8 puntos por mm.
 * Arriba el nombre (hasta dos renglones), en el medio el precio lo más grande
 * que entre, abajo la promo y el código de barras.
 */
export function etiquetaZPL(e: Etiqueta): string {
  const W = Math.min(Math.round((e.anchoMm ?? 50) * PPM), CABEZAL_QLN320);
  const H = Math.round((e.altoMm ?? 30) * PPM);
  const copias = Math.max(1, Math.min(e.copias ?? 1, 20));
  const M = 12; // 1,5 mm de margen
  const util = W - 2 * M;

  const nombre = textoZPL(e.nombre);
  const marcaSuelta = textoZPL(e.marca);
  // la marca va solo si el nombre no la trae ya («Fernet Branca 750» no repite «Branca»)
  const marca = marcaSuelta && !nombre.toLowerCase().includes(marcaSuelta.toLowerCase()) ? marcaSuelta : '';
  const precio = pesos(e.precio);
  const promo = textoZPL(e.promo);
  const codigo = String(e.codigo ?? '').trim();

  const z: string[] = ['^XA', '^CI28', `^PW${W}`, `^LL${H}`, '^LH0,0', '^MNY', `^PQ${copias},0,1,Y`];

  // ---- arriba: nombre (y la marca si hace falta)
  const hNombre = entre(Math.round(H * 0.11), 20, 36);
  // la letra 0 de Zebra es angosta: un carácter mide ~0,5 de su alto
  const renglonesNombre = nombre.length * hNombre * 0.5 > util ? 2 : 1;
  let y = M;
  z.push(`^FO${M},${y}^A0N,${hNombre},${hNombre}^FB${util},${renglonesNombre},2,C,0^FD${nombre}^FS`);
  y += renglonesNombre * (hNombre + 2);
  if (marca && H >= 30 * PPM) {
    const hMarca = Math.round(hNombre * 0.8);
    z.push(`^FO${M},${y}^A0N,${hMarca},${hMarca}^FB${util},1,0,C,0^FD${marca}^FS`);
    y += hMarca + 2;
  }

  // ---- abajo: código de barras con su número, y la promo encima
  let abajo = H - M;
  if (codigo.length >= 6) {
    const barras = codigoDeBarras(codigo);
    const modulo = barras.modulos * 2 <= util ? 2 : 1;
    const hBarras = entre(Math.round(H * 0.15), 26, 70);
    const hNumero = modulo === 2 ? 22 : 14; // el renglón con el número que la impresora pone debajo
    abajo -= hBarras + hNumero;
    const x = Math.max(0, Math.round((W - barras.modulos * modulo) / 2));
    z.push(`^BY${modulo},3,${hBarras}^FO${x},${abajo}${barras.zpl(hBarras)}`);
  } else if (e.sku) {
    const hSku = entre(Math.round(H * 0.08), 16, 24);
    abajo -= hSku;
    z.push(`^FO${M},${abajo}^A0N,${hSku},${hSku}^FB${util},1,0,C,0^FDSKU ${textoZPL(e.sku)}^FS`);
  }
  if (promo) {
    const hPromo = entre(Math.round(H * 0.09), 18, 30);
    abajo -= hPromo + 4;
    z.push(`^FO${M},${abajo}^A0N,${hPromo},${hPromo}^FB${util},1,0,C,0^FD${promo}^FS`);
  }

  // ---- en el medio: el precio, que es lo que se lee de lejos
  if (precio) {
    const hueco = abajo - y - 4;
    let alto = Math.max(24, Math.round(hueco * 0.92));
    // que entre a lo ancho: si sobra lugar, la letra se ensancha un poco (se lee
    // mejor de lejos); si no entra, se angosta (y si hace falta, se achica)
    const largo = precio.length * 0.52;
    let ancho = Math.min(Math.round(alto * 1.2), Math.floor(util / largo));
    if (ancho < alto * 0.55) alto = Math.round(ancho / 0.55);
    const yPrecio = y + Math.max(0, Math.round((hueco - alto) / 2));
    z.push(`^FO${M},${yPrecio}^A0N,${alto},${ancho}^FB${util},1,0,C,0^FD${precio}^FS`);
  }

  z.push('^XZ');
  return z.join('\n') + '\n';
}

/** Una etiqueta para ver si la medida y el lugar están bien: un marco al borde. */
export function pruebaZPL(anchoMm: number, altoMm: number): string {
  const W = Math.min(Math.round(anchoMm * PPM), CABEZAL_QLN320);
  const H = Math.round(altoMm * PPM);
  const t = entre(Math.round(H * 0.12), 18, 40);
  return [
    '^XA', '^CI28', `^PW${W}`, `^LL${H}`, '^LH0,0', '^MNY',
    `^FO4,4^GB${W - 8},${H - 8},3^FS`,
    `^FO0,${Math.round(H / 2 - t)}^A0N,${t},${t}^FB${W},1,0,C,0^FDODB · prueba^FS`,
    `^FO0,${Math.round(H / 2 + 4)}^A0N,${Math.round(t * 0.8)},${Math.round(t * 0.8)}^FB${W},1,0,C,0^FD${anchoMm} × ${altoMm} mm^FS`,
    '^XZ',
  ].join('\n') + '\n';
}

/**
 * Arma la etiqueta en CPCL (la Urovo K419). 203 dpi = 8 puntos por mm.
 * El código de barras lo genera la impresora a partir del número.
 */
export function etiquetaCPCL(e: Etiqueta): Uint8Array {
  const ancho = Math.round((e.anchoMm ?? 50) * PPM);
  const alto = Math.round((e.altoMm ?? 30) * PPM);
  const copias = Math.max(1, Math.min(e.copias ?? 1, 20));

  const nombre = sinAcentos(e.nombre).slice(0, 32);
  const marca = sinAcentos(e.marca ?? '').slice(0, 24);
  const precio = pesos(e.precio);
  const promo = sinAcentos(e.promo ?? '').slice(0, 24);
  const codigo = String(e.codigo ?? '').replace(/\D/g, '');

  const l: string[] = [];
  l.push(`! 0 200 200 ${alto} ${copias}`);
  l.push(`PW ${ancho}`);
  l.push('SETSP 0');
  // nombre (fuente 7 = chica y legible; 5 = más ancha)
  l.push(`TEXT 7 0 8 6 ${nombre}`);
  if (marca) l.push(`TEXT 7 0 8 30 ${marca}`);
  // el precio es lo que se lee de lejos: fuente grande
  l.push(`SETBOLD 2`);
  l.push(`TEXT 5 3 8 ${marca ? 54 : 40} ${precio}`);
  l.push(`SETBOLD 0`);
  if (promo) l.push(`TEXT 7 0 8 ${marca ? 110 : 96} ${promo}`);
  // código de barras dibujado por la impresora (CODE128), con su número debajo
  if (codigo.length >= 6) {
    l.push('BARCODE-TEXT 7 0 5');
    l.push(`BARCODE 128 1 1 40 8 ${alto - 62} ${codigo}`);
    l.push('BARCODE-TEXT OFF');
  } else if (e.sku) {
    l.push(`TEXT 7 0 8 ${alto - 30} SKU ${sinAcentos(String(e.sku))}`);
  }
  l.push('FORM');
  l.push('PRINT');

  const texto = l.join('\r\n') + '\r\n';
  const bytes = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i) & 0xff;
  return bytes;
}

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

type ConexionSerie = { tipo: 'serie'; puerto: any; nombre: string };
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
    throw new Error('No pude conectar con la impresora. Fijate que esté prendida y a menos de 10 metros.');
  }
}

async function escribirSerie(puerto: any, bytes: Uint8Array) {
  const w = puerto.writable.getWriter();
  try { await w.write(bytes); } finally { w.releaseLock(); }
}

/** Le pregunta un dato a la Zebra («device.product_name») y espera la respuesta un rato. */
async function preguntar(puerto: any, variable: string, ms = 1500): Promise<string | null> {
  if (!puerto.readable || !puerto.writable) return null;
  const lector = puerto.readable.getReader();
  try {
    await escribirSerie(puerto, utf8(`! U1 getvar "${variable}"\r\n`));
    const dec = new TextDecoder();
    const limite = Date.now() + ms;
    let texto = '';
    while (Date.now() < limite) {
      const r: any = await Promise.race([lector.read(), espera(limite - Date.now()).then(() => null)]);
      if (!r || r.done) break;
      texto += dec.decode(r.value, { stream: true });
      const m = texto.match(/"([^"]*)"/);
      if (m) return m[1].trim() || null;
    }
    return null;
  } catch {
    return null;
  } finally {
    try { await lector.cancel(); } catch { /* ya cerrado */ }
    try { lector.releaseLock(); } catch { /* ya suelto */ }
  }
}

/**
 * Abre la lista de impresoras emparejadas por Bluetooth clásico y deja lista la
 * elegida. La impresora tiene que estar emparejada antes en los Ajustes del equipo.
 */
async function conectarSerie(): Promise<string> {
  const serial = (navigator as any).serial;
  let puerto: any;
  try {
    // solo los puertos serie por Bluetooth: así no aparecen los cables USB de la PC
    puerto = await serial.requestPort({ filters: [{ bluetoothServiceClassId: SPP }], allowedBluetoothServiceClassIds: [SPP] });
  } catch (e: any) {
    if (e?.name !== 'TypeError') throw e;
    puerto = await serial.requestPort(); // Chrome viejo: sin filtro
  }
  await abrir(puerto);
  const modelo = await preguntar(puerto, 'device.product_name');
  if (modelo) {
    // la Zebra tiene que entender ZPL: si quedó en otro modo, se lo prende una vez
    const lenguajes = await preguntar(puerto, 'device.languages');
    if (lenguajes && !/zpl/i.test(lenguajes)) await escribirSerie(puerto, utf8('! U1 setvar "device.languages" "zpl"\r\n'));
  }
  const nombre = modelo ? `Zebra ${modelo}` : 'Zebra';
  conexion = { tipo: 'serie', puerto, nombre };
  guardar(CLAVE_NOMBRE, nombre);
  return nombre;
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
    conexion = { tipo: 'serie', puerto, nombre };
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
  if (!comoLE && haySerie()) return conectarSerie();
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
    await abrir(c.puerto);
    await escribirSerie(c.puerto, bytes);
  } catch {
    // la impresora se apagó o se alejó y volvió: se reconecta una vez
    try { await c.puerto.close(); } catch { /* ya cerrado */ }
    await abrir(c.puerto);
    await escribirSerie(c.puerto, bytes);
  }
}

async function enviar(zpl: string, cpcl: () => Uint8Array) {
  if (!conexion) await conectarImpresora();
  const c = conexion!;
  if (c.tipo === 'serie') return enviarSerie(c, utf8(zpl));
  return enviarLE(c, c.lenguaje === 'zpl' ? utf8(zpl) : cpcl());
}

/** Imprime una etiqueta. Si no hay impresora elegida, la pide primero. */
export async function imprimirEtiqueta(e: Etiqueta): Promise<void> {
  await enviar(etiquetaZPL(e), () => etiquetaCPCL(e));
}

/** Imprime el marco de prueba de la medida elegida. */
export async function imprimirPrueba(anchoMm: number, altoMm: number): Promise<void> {
  await enviar(pruebaZPL(anchoMm, altoMm), () =>
    etiquetaCPCL({ nombre: `ODB prueba ${anchoMm} x ${altoMm} mm`, precio: null, anchoMm, altoMm }),
  );
}
