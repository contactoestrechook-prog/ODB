// La etiqueta de góndola, dibujada punto por punto como la imprime la térmica
// (203 dpi = 8 puntos por mm) y con la letra de la marca de ODB.
//
// Por qué dibujarla acá y no con las letras de la impresora: las de fábrica de
// la Zebra son una sola, angosta, y estirada para el precio queda desprolija
// (Leandro, 15/12/2026: «no me gusta la gráfica de las etiquetas, está súper
// desprolija»). Dibujada en el navegador se usa la letra de ODB, se alinea todo
// a una grilla y lo que se ve en pantalla es exactamente lo que sale impreso.
//
// El código de barras también se dibuja acá, con barras de un ancho entero de
// puntos (2 puntos = 0,25 mm por barra fina): así queda tan nítido como el que
// dibuja la impresora y escanea igual.

export const PUNTOS_POR_MM = 8;
export const CABEZAL_MAX = 576; // QLn320: 72 mm de cabezal

export type DatosEtiqueta = {
  nombre: string;
  precio: number | null;
  /** Precio sin la promo: se muestra tachado al lado de la promo. */
  precioAntes?: number | null;
  promo?: string | null;
  codigo?: string | null;
  sku?: string | null;
  anchoMm: number;
  altoMm: number;
  fecha?: Date;
};

export type OpcionesDibujo = {
  /** La familia tipográfica ya cargada en la página (Montserrat de next/font). */
  familia: string;
  /** El logo O.D.B (negro sobre transparente), o null para dibujarla sin logo. */
  logo: HTMLImageElement | null;
};

/** La etiqueta en blanco y negro puro, lista para mandar a la impresora. */
export type Mapa = {
  ancho: number;
  alto: number;
  bytesPorFila: number;
  /** Fila por fila, 1 bit por punto, 1 = negro (como lo esperan ZPL y CPCL). */
  bits: Uint8Array;
  /** Para mostrarla en pantalla o imprimirla desde la PC: ya en blanco y negro. */
  imagen: string;
};

// ------------------------------------------------------------ código de barras

/** Dígito verificador de EAN/UPC (el último número del código). */
export function verificadorEAN(d: string): boolean {
  const n = d.length;
  let suma = 0;
  for (let i = 0; i < n - 1; i++) suma += Number(d[i]) * ((n - 1 - i) % 2 === 1 ? 3 : 1);
  return (10 - (suma % 10)) % 10 === Number(d[n - 1]);
}

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_PARIDAD = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function modulosEAN13(d: string): string {
  const paridad = EAN_PARIDAD[Number(d[0])];
  let m = '101';
  for (let i = 1; i <= 6; i++) m += (paridad[i - 1] === 'L' ? EAN_L : EAN_G)[Number(d[i])];
  m += '01010';
  for (let i = 7; i <= 12; i++) m += EAN_R[Number(d[i])];
  return m + '101';
}

function modulosEAN8(d: string): string {
  let m = '101';
  for (let i = 0; i < 4; i++) m += EAN_L[Number(d[i])];
  m += '01010';
  for (let i = 4; i < 8; i++) m += EAN_R[Number(d[i])];
  return m + '101';
}

// CODE128: ancho de barra y espacio alternados de cada uno de los 107 símbolos.
const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

function modulosCode128(s: string): string | null {
  const valores: number[] = [];
  if (/^\d{2,}$/.test(s)) {
    // solo números: de a pares (subconjunto C); si es impar, el último va en B
    valores.push(105);
    const pares = s.length - (s.length % 2);
    for (let i = 0; i < pares; i += 2) valores.push(Number(s.slice(i, i + 2)));
    if (s.length % 2) valores.push(100, s.charCodeAt(s.length - 1) - 32);
  } else {
    valores.push(104);
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (c < 32 || c > 126) return null; // una letra que CODE128 B no tiene: sin código
      valores.push(c - 32);
    }
  }
  let suma = valores[0];
  for (let i = 1; i < valores.length; i++) suma += valores[i] * i;
  valores.push(suma % 103, 106);
  let m = '';
  for (const v of valores) {
    let negro = true;
    for (const n of C128[v]) { m += (negro ? '1' : '0').repeat(Number(n)); negro = !negro; }
  }
  return m;
}

/** Las barras (1 = negra) del código del producto, en su simbología de góndola si se puede. */
export function modulosDeBarras(codigo: string): string | null {
  const c = codigo.trim();
  if (/^\d{13}$/.test(c) && verificadorEAN(c)) return modulosEAN13(c);
  if (/^\d{12}$/.test(c) && verificadorEAN(c)) return modulosEAN13('0' + c); // UPC-A = EAN-13 con un 0 adelante
  if (/^\d{8}$/.test(c) && verificadorEAN(c)) return modulosEAN8(c);
  if (c.length < 4) return null;
  return modulosCode128(c);
}

// ------------------------------------------------------------ el dibujo

const pesos = (n: number) => Math.round(n).toLocaleString('es-AR');
const entre = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const limpio = (s: string | null | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Parte el texto en renglones que entran en `ancho`; el último se corta con «…». */
function renglones(g: CanvasRenderingContext2D, texto: string, ancho: number, maximo: number): string[] {
  const palabras = texto.split(' ');
  const out: string[] = [];
  let actual = '';
  for (let i = 0; i < palabras.length; i++) {
    const prueba = actual ? `${actual} ${palabras[i]}` : palabras[i];
    if (g.measureText(prueba).width <= ancho || !actual) { actual = prueba; continue; }
    out.push(actual);
    actual = palabras[i];
    if (out.length === maximo - 1) { actual = palabras.slice(i).join(' '); break; }
  }
  if (actual) out.push(actual);
  const ultimo = out.length - 1;
  if (g.measureText(out[ultimo]).width > ancho) {
    let t = out[ultimo];
    while (t.length > 1 && g.measureText(t + '…').width > ancho) t = t.slice(0, -1);
    out[ultimo] = t.trimEnd() + '…';
  }
  return out;
}

/**
 * Dibuja la etiqueta y la devuelve en blanco y negro puro.
 *
 *   Nombre del producto, hasta dos renglones
 *   [ PROMO ]  antes $4.000
 *   $12.900                      ← lo que se lee de lejos
 *   ─────────────────────────────
 *   ║║│║║│║║│║║║│               O.D.B
 *   7790290000196          15/12/26
 */
export function dibujarEtiqueta(d: DatosEtiqueta, o: OpcionesDibujo): Mapa {
  const W = Math.min(Math.round(d.anchoMm * PUNTOS_POR_MM), CABEZAL_MAX);
  const H = Math.round(d.altoMm * PUNTOS_POR_MM);
  const lienzo = document.createElement('canvas');
  lienzo.width = W;
  lienzo.height = H;
  const g = lienzo.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';

  const letra = (peso: number, px: number) => `${peso} ${Math.round(px)}px ${o.familia}`;
  const mm = (n: number) => Math.round(n * PUNTOS_POR_MM);
  const X = mm(2.5); // margen a los costados: todo arranca en la misma línea
  const util = W - 2 * X;
  const escala = entre(H / mm(30), 0.8, 1.7); // las medidas grandes agrandan todo junto

  // ---- abajo: código de barras a la izquierda, logo y fecha a la derecha,
  // apoyados en la misma línea de base
  const pie = Math.round(mm(1.6) * escala);
  const hNumero = Math.round(mm(1.75) * escala); // alto de letra del número del código y la fecha
  const barras = d.codigo ? modulosDeBarras(d.codigo) : null;
  const hBarras = barras ? Math.round(mm(4.2) * escala) : 0;
  const baseNumero = H - pie;
  const arribaDeBarras = baseNumero - hNumero - mm(0.7) - hBarras;
  const hayLogo = !!(o.logo && o.logo.naturalWidth);
  const altoLogo = Math.round(mm(3.4) * escala);
  const arribaDelLogo = baseNumero - hNumero - mm(1) - altoLogo;
  const arribaDelPie = Math.min(barras ? arribaDeBarras : baseNumero - hNumero, hayLogo ? arribaDelLogo : baseNumero - hNumero);

  if (barras) {
    // la barra fina mide 2 puntos si entra en la mitad izquierda; si no, 1
    const modulo = barras.length * 2 <= util * 0.62 ? 2 : 1;
    const x = X;
    for (let i = 0; i < barras.length; ) {
      if (barras[i] === '1') {
        let j = i;
        while (barras[j] === '1') j++;
        g.fillRect(x + i * modulo, arribaDeBarras, (j - i) * modulo, hBarras);
        i = j;
      } else i++;
    }
    g.font = letra(600, hNumero * 1.3);
    g.fillText(d.codigo!.trim(), X, baseNumero);
  }

  // fecha del precio, abajo a la derecha
  const fecha = (d.fecha ?? new Date()).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  g.font = letra(600, hNumero * 1.3);
  g.textAlign = 'right';
  g.fillText(fecha, W - X, baseNumero);
  g.textAlign = 'left';

  // logo O.D.B encima de la fecha (solo la parte de las letras: «Market» a 203 dpi no se lee)
  if (hayLogo) {
    const logo = o.logo!;
    const recorteAlto = logo.naturalHeight * 0.52;
    const anchoLogo = Math.round((logo.naturalWidth / recorteAlto) * altoLogo);
    g.drawImage(logo, 0, 0, logo.naturalWidth, recorteAlto, W - X - anchoLogo, arribaDelLogo, anchoLogo, altoLogo);
  }

  // línea fina sobre el pie
  const yLinea = arribaDelPie - Math.round(mm(1.4) * escala);
  g.fillRect(X, yLinea, util, 2);

  // ---- arriba: el nombre, hasta dos renglones. Si con dos renglones el precio
  // queda chico (etiqueta baja con promo), el nombre va en uno solo: manda el precio.
  const tNombre = Math.round(mm(2.9) * escala);
  const tPromo = Math.round(mm(2.3) * escala);
  const promo = limpio(d.promo).toUpperCase();
  const altoPromo = promo ? Math.round(mm(1.3) * escala) + Math.round(tPromo * 1.25) : 0;
  const aire = Math.round(mm(1.4) * escala);
  g.font = letra(700, tNombre);
  let lineas = renglones(g, limpio(d.nombre), util, 2);
  const precioQueQueda = (n: number) =>
    yLinea - aire - (mm(1.8) + Math.round(tNombre * 0.78) + (n - 1) * Math.round(tNombre * 1.12) + altoPromo + aire);
  if (lineas.length > 1 && precioQueQueda(2) < mm(6) * escala) lineas = renglones(g, limpio(d.nombre), util, 1);
  let y = mm(1.8) + Math.round(tNombre * 0.78);
  for (const l of lineas) { g.fillText(l, X, y); y += Math.round(tNombre * 1.12); }
  y -= Math.round(tNombre * 1.12);

  // ---- la promo: recuadro negro con la letra calada, y el precio de antes tachado
  if (promo) {
    g.font = letra(800, tPromo);
    const anchoRecuadro = g.measureText(promo).width + mm(1.6);
    const altoRecuadro = Math.round(tPromo * 1.25);
    const yPromo = y + Math.round(mm(1.3) * escala);
    const basePromo = yPromo + Math.round(altoRecuadro * 0.5 + tPromo * 0.36);
    g.fillRect(X, yPromo, anchoRecuadro, altoRecuadro);
    g.fillStyle = '#fff';
    g.fillText(promo, X + mm(0.8), basePromo);
    g.fillStyle = '#000';
    if (d.precioAntes && d.precio != null && d.precioAntes > d.precio) {
      const numeroAntes = `$${pesos(d.precioAntes)}`;
      const antes = `antes ${numeroAntes}`;
      g.font = letra(600, tPromo);
      const xAntes = X + anchoRecuadro + mm(1.2);
      const anchoTexto = g.measureText(antes).width;
      // si no entra al lado de la promo, no va: mejor sin el «antes» que cortado
      if (xAntes + anchoTexto <= W - X) {
        g.fillText(antes, xAntes, basePromo);
        const anchoNumero = g.measureText(numeroAntes).width; // tachado solo el número
        g.fillRect(xAntes + anchoTexto - anchoNumero, basePromo - Math.round(tPromo * 0.36), anchoNumero, 2);
      }
    }
    y = yPromo + altoRecuadro;
  }

  // ---- el precio: lo más grande que entra entre el nombre y la línea
  if (d.precio != null) {
    const numero = pesos(d.precio);
    const arriba = y + aire;
    const abajo = yLinea - aire;
    const hueco = abajo - arriba;
    // en Montserrat la mayúscula mide 0,70 del cuerpo de la letra
    let cuerpo = hueco / 0.7;
    const medir = (c: number) => {
      g.font = letra(800, c);
      const n = g.measureText(numero).width;
      g.font = letra(800, c * 0.5);
      return n + g.measureText('$').width + c * 0.06;
    };
    while (cuerpo > 10 && medir(cuerpo) > util) cuerpo -= 1;
    const base = arriba + Math.round((hueco + cuerpo * 0.7) / 2);
    // el signo chico, arriba, alineado con el borde de los números
    g.font = letra(800, cuerpo * 0.5);
    g.fillText('$', X, base - cuerpo * 0.7 + cuerpo * 0.5 * 0.7);
    const xNumero = X + g.measureText('$').width + cuerpo * 0.06;
    g.font = letra(800, cuerpo);
    g.fillText(numero, xNumero, base);
  }

  return aBlancoYNegro(lienzo);
}

/** La etiqueta de prueba: un marco justo al borde, para ver si la medida es la del rollo. */
export function dibujarPrueba(anchoMm: number, altoMm: number, o: OpcionesDibujo): Mapa {
  const W = Math.min(Math.round(anchoMm * PUNTOS_POR_MM), CABEZAL_MAX);
  const H = Math.round(altoMm * PUNTOS_POR_MM);
  const lienzo = document.createElement('canvas');
  lienzo.width = W;
  lienzo.height = H;
  const g = lienzo.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#000';
  // marco de 3 puntos a 0,5 mm del borde
  g.fillRect(4, 4, W - 8, 3);
  g.fillRect(4, H - 7, W - 8, 3);
  g.fillRect(4, 4, 3, H - 8);
  g.fillRect(W - 7, 4, 3, H - 8);
  const t = Math.round(entre(H * 0.11, 18, 40));
  g.textAlign = 'center';
  g.font = `700 ${t}px ${o.familia}`;
  g.fillText('Prueba de etiqueta', W / 2, H / 2 - t * 0.2);
  g.font = `600 ${Math.round(t * 0.8)}px ${o.familia}`;
  g.fillText(`${anchoMm} × ${altoMm} mm`, W / 2, H / 2 + t * 1.05);
  return aBlancoYNegro(lienzo);
}

/** Pasa el dibujo a puntos negros y blancos (la térmica no tiene grises). */
function aBlancoYNegro(lienzo: HTMLCanvasElement): Mapa {
  const W = lienzo.width;
  const H = lienzo.height;
  const g = lienzo.getContext('2d', { willReadFrequently: true })!;
  const px = g.getImageData(0, 0, W, H);
  const bytesPorFila = Math.ceil(W / 8);
  const bits = new Uint8Array(bytesPorFila * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const luz = px.data[i] * 0.299 + px.data[i + 1] * 0.587 + px.data[i + 2] * 0.114;
      const negro = luz < 150; // un poco más generoso que la mitad: la letra chica no se corta
      if (negro) bits[y * bytesPorFila + (x >> 3)] |= 0x80 >> (x & 7);
      const v = negro ? 0 : 255;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = v;
      px.data[i + 3] = 255;
    }
  }
  g.putImageData(px, 0, 0);
  return { ancho: W, alto: H, bytesPorFila, bits, imagen: lienzo.toDataURL('image/png') };
}

// ------------------------------------------------------------ a la impresora

const hex = (bits: Uint8Array) => Array.from(bits, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');

// Cuántas veces se repite un carácter, en la compresión de ZPL: G…Y = 1…19 y
// g…z = 20, 40… 400 (se suman: «hK» = 45).
const CHICAS = 'GHIJKLMNOPQRSTUVWXY';
const GRANDES = 'ghijklmnopqrstuvwxyz';
function repeticiones(n: number): string {
  let s = '';
  while (n > 400) { s += 'z'; n -= 400; }
  if (n >= 20) { s += GRANDES[Math.floor(n / 20) - 1]; n %= 20; }
  if (n > 0) s += CHICAS[n - 1];
  return s;
}

/**
 * La imagen en hexadecimal con la compresión propia de ZPL, la que entiende
 * cualquier Zebra: los caracteres repetidos van con su cantidad, «,» llena de
 * blanco el resto del renglón y «:» repite el renglón de arriba. Antes iba en
 * «Z64» (zlib + base64): más chico, pero depende de la versión del programa de
 * la Zebra y de que coincida su verificación. El 18/12/2026 la Zebra del A57 de
 * ODB conectaba y no imprimía; esta era una de las sospechas.
 */
export function hexZPL(bits: Uint8Array, bytesPorFila: number): string {
  const renglones: string[] = [];
  let anterior: string | null = null;
  for (let y = 0; y * bytesPorFila < bits.length; y++) {
    const fila = hex(bits.subarray(y * bytesPorFila, (y + 1) * bytesPorFila));
    if (fila === anterior) { renglones.push(':'); continue; }
    anterior = fila;
    const util = fila.replace(/0+$/, '');
    let r = '';
    for (let i = 0; i < util.length;) {
      let k = i;
      while (k < util.length && util[k] === util[i]) k++;
      r += (k - i > 1 ? repeticiones(k - i) : '') + util[i];
      i = k;
    }
    renglones.push(util.length < fila.length ? r + ',' : r);
  }
  return renglones.join('');
}

/** La etiqueta en ZPL (Zebra): una sola imagen, comprimida para que viaje rápido por Bluetooth. */
export function mapaZPL(m: Mapa, copias = 1): string {
  const total = m.bits.length;
  const n = Math.max(1, Math.min(copias, 20));
  return [
    '^XA', `^PW${m.ancho}`, `^LL${m.alto}`, '^LH0,0', '^MNY', `^PQ${n},0,1,Y`,
    `^FO0,0^GFA,${total},${total},${m.bytesPorFila},${hexZPL(m.bits, m.bytesPorFila)}^FS`,
    '^XZ',
  ].join('\n') + '\n';
}

/**
 * La etiqueta de prueba en ZPL, con las letras de la Zebra y sin imagen: un
 * marco a 0,5 mm del borde (si la medida es la del rollo, queda justo adentro)
 * y «Prueba ODB» con la medida. Sale aunque la imagen de la etiqueta fallara.
 */
export function zplPrueba(anchoMm: number, altoMm: number): string {
  const W = Math.min(Math.round(anchoMm * PUNTOS_POR_MM), CABEZAL_MAX);
  const H = Math.round(altoMm * PUNTOS_POR_MM);
  const t = Math.round(entre(H * 0.2, 24, 56));
  const t2 = Math.round(t * 0.7);
  return [
    '^XA', '^CI28', `^PW${W}`, `^LL${H}`, '^LH0,0', '^MNY',
    `^FO4,4^GB${W - 8},${H - 8},3^FS`,
    `^FO0,${Math.round(H / 2 - t)}^FB${W},1,0,C^A0N,${t},${t}^FDPrueba ODB^FS`,
    `^FO0,${Math.round(H / 2 + t2 * 0.3)}^FB${W},1,0,C^A0N,${t2},${t2}^FD${anchoMm} x ${altoMm} mm^FS`,
    '^PQ1', '^XZ',
  ].join('\n') + '\n';
}

/** La etiqueta en CPCL (Urovo K419 y compatibles): la misma imagen. */
export function mapaCPCL(m: Mapa, copias = 1): Uint8Array {
  const n = Math.max(1, Math.min(copias, 20));
  const texto = [
    `! 0 200 200 ${m.alto} ${n}`,
    `PW ${m.ancho}`,
    `EG ${m.bytesPorFila} ${m.alto} 0 0 ${hex(m.bits)}`,
    'FORM',
    'PRINT',
  ].join('\r\n') + '\r\n';
  return new TextEncoder().encode(texto);
}
