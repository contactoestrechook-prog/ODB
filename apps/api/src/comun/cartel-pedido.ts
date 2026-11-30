import { datoPican, picanEnTexto, sinPican, textoPican } from './pican';
import { Resvg } from '@resvg/resvg-js';
import { decompress } from 'wawoff2';
import { LOGO_ODB_BLANCO } from './logo-odb';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// RESUMEN DE PEDIDO COMO IMAGEN, diseño "Placa roja" (elegido por Leandro el
// 25/9/2026 entre cuatro maquetas). El cartel anterior metía "$20.500 c/u =
// $41.000" en una sola columna y al nombre le quedaba pegado el "2 ×"; este
// muestra cantidad, producto, cantidad × unitario y subtotal por separado, el
// total en una píldora negra y la entrega en su recuadro.

// Exportados (2/10/2026) para que los PDF que detallan productos (documentos.ts,
// presupuesto de eventos) usen la misma paleta: si la Placa roja cambia de
// color, cambian todos juntos.
export const ROJO = '#B82D25';
export const CREMA = '#F0EBE2';
export const NEGRO = '#141414';
export const GRIS = '#6B6660';
export const LINEA = '#DDD5C8';

/** `pican`: para cuántas personas es (las picadas, 30/11/2026) */
export type RenglonPedido = { nombre: string; cantidad: number; unitario: number; subtotal: number; pican?: number | null };
export type ResumenPedido = {
  renglones: RenglonPedido[];
  total: number;
  entrega: { titulo: string; detalle: string | null } | null;
  confirmar: boolean;
  /** lo que no va en la imagen: viaja como epígrafe de la foto */
  pie: string;
  /** En la franja roja (por defecto RESUMEN): PEDIDO, DEVOLUCIÓN, PRESUPUESTO… */
  titulo?: string;
  /** Debajo del título (por defecto, la cuenta de productos y unidades): el código del pedido, la fecha. */
  subtitulo?: string;
  /** Una línea al pie, dentro de la imagen ("Presentá este código al retirar"). */
  nota?: string;
};

const numero = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const pesos = (n: number) => '$' + Math.round(n).toLocaleString('es-AR');

/** El nombre como se lee: sin dobles espacios y con la medida escrita bien ("x750cc" → "750 cc"). */
export function nombreParaCartel(n: string): string {
  // «(pican 6 personas)» va en su propia línea, debajo del nombre (30/11/2026)
  return sinPican(String(n ?? ''))
    .replace(/\s+/g, ' ')
    .replace(/\bx\s*(\d+(?:[.,]\d+)?)\s*(cc|ml)\b/gi, (_m, v: string, u: string) => `${v.replace('.', ',')} ${u.toLowerCase()}`)
    .replace(/\bx\s*(\d+(?:[.,]\d+)?)\s*(l|lt|lts|litros?)\b/gi, (_m, v: string) => `${v.replace('.', ',')} L`)
    .replace(/(\S)\s*x?\s*(\d+(?:[.,]\d+)?)\s*kg\b/gi, (_m, a: string, v: string) => `${/x/i.test(a) ? '' : a} ${v.replace('.', ',')} kg`)
    .replace(/\bx\s*(\d+)\s*(gr|grs|g)\b/gi, (_m, v: string) => `${v} g`)
    .replace(/(\d)\s*(gr|grs)\b/gi, '$1 g')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// "• Fernet Branca x750cc — 2 × $20.500 c/u = $41.000"
// 9/10/2026 (Leandro: «otra vez pasa el precio sin la gráfica… que no lo envíe
// nunca más»): el renglón «• Chandon Extra Brut 750 cc — 2 × $22.700 c/u =
// $45.400 ($40.860 en efectivo o transferencia)» no se leía porque se exigía
// que la línea terminara en el subtotal, y un solo renglón ilegible tiraba la
// placa entera. Ahora se acepta lo que venga después del subtotal (el precio en
// efectivo va al pie solo si no es eso) y las viñetas · - * además de •.
const RE_RENGLON = /^[•·*-]\s*(.+?)\s+[—–-]\s+(\d+(?:[.,]\d+)?)\s*[×x]\s*\$\s?([\d.]+?)(?:\s*c\/u)?\s*=\s*\$\s?(\d[\d.]*\d|\d)(?:[.,;]?\s*(.*))?$/i;
// la red final (laxo): cualquier renglón con «N × $X … = $Y», con o sin viñeta
const RE_RENGLON_LAXO = /^\s*(?:[•·*-]\s*)?(.+?)\s*(?:[—–:-]\s*)?(\d+(?:[.,]\d+)?)\s*[×x]\s*\$\s?([\d.]+?)(?:\s*c\/u)?\s*=\s*\$\s?(\d[\d.]*\d|\d)(?:[.,;]?\s*(.*))?$/i;
// lo que sigue al subtotal y no hace falta repetir en el pie
const RE_COLA_EFECTIVO = /^\(?\s*\$\s?[\d.]+\s+en\s+efectivo[^)]*\)?\.?$/i;
const VINETA = /^[•·*-]\s/;
// El total puede venir con texto pegado en el mismo renglón: el bot escribe
// "*Total: $18.200* (envío sin cargo) El reparto de hoy ya cerró...". Antes se
// exigía que la línea terminara en el monto y la tarjeta no salía nunca
// (26/9/2026: ni un cartel entre el 19 y el 26). Ahora se toma el monto y lo
// que sigue viaja como epígrafe de la foto.
const RE_TOTAL = /^\*?\s*total[^:\n]{0,25}:\s*\$\s?([\d.]+)\s*\*?\s*(.*)$/i;
const RE_ENVIO = /^Env[ií]o sin cargo(?: a (.+?))?\.\s*(?:Recibe (.+?)\.)?\s*$/i;
const RE_RETIRO = /^Retiro en la sucursal Saint Thomas\.?\s*(?:Retira (.+?)\.)?\s*$/i;
// la misma información, pero dicha dentro de una oración ("El envío es sin cargo.")
const RE_ENVIO_SUELTO = /env[ií]o\s+(?:es\s+)?sin\s+cargo(?:\s+a\s+([^.;,\n(]{3,60}))?/i;
// "Recibe Catalina": el nombre con mayúscula; "nombre de quien recibe y la dirección" no es un nombre
const RE_RECIBE = /\b[Rr]ecibe:?\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/;

/** El envío dicho en cualquier parte del texto (no como renglón propio). */
function entregaEnElTexto(texto: string): ResumenPedido['entrega'] {
  // el retiro solo cuenta como renglón propio: dicho al pasar suele ser la
  // alternativa que se le ofrece ("o retiralo sin mínimo en la sucursal")
  if (/retir/i.test(texto)) return null;
  const e = RE_ENVIO_SUELTO.exec(texto);
  if (!e) return null;
  let donde = (e[1] ?? '').split(/\s+(?:es|para|desde|que|y|con|porque)\s+/i)[0].trim();
  if (/^(?:domicilio|tu casa)\b/i.test(donde)) donde = '';
  const quien = RE_RECIBE.exec(texto)?.[1]?.trim();
  const detalle = [donde || null, quien ? `recibe ${quien}` : null].filter(Boolean).join(' · ');
  return { titulo: 'Envío sin cargo', detalle: detalle || null };
}

/**
 * Lee el resumen que manda el bot. Devuelve null si no es un pedido con
 * renglones y total, o si algún renglón con viñeta no se puede leer: en ese
 * caso va el texto tal cual (la imagen nunca esconde un renglón).
 */
/**
 * `aceptarDiferencia` (9/10/2026, el bot): si los renglones no suman el total
 * escrito (el bot sumó algo que no está en la lista, como el fiambre que se
 * pesa en el local), la placa sale igual con el total DE LO LISTADO, en vez de
 * mandar la lista larga como texto. Sin la opción, como siempre: null.
 */
export function leerResumenDePedido(texto: string, opciones: { aceptarDiferencia?: boolean; laxo?: boolean } = {}): ResumenPedido | null {
  const lineas = String(texto ?? '').split('\n');
  const renglones: RenglonPedido[] = [];
  const resto: string[] = [];
  let total: number | null = null;
  let entrega: ResumenPedido['entrega'] = null;
  for (const cruda of lineas) {
    const l = cruda.trim();
    const r = (opciones.laxo ? RE_RENGLON_LAXO : RE_RENGLON).exec(l);
    if (r) {
      renglones.push({ nombre: nombreParaCartel(r[1].replace(/^[•·*-]\s*/, '').replace(/[\s—–:-]+$/, '')), cantidad: numero(r[2]), unitario: numero(r[3]), subtotal: numero(r[4]), ...conPican(r[1]) });
      const cola = String(r[5] ?? '').trim();
      if (cola && !RE_COLA_EFECTIVO.test(cola)) resto.push(cola);
      continue;
    }
    // una viñeta que no se lee: si tiene precio, mejor el texto (la imagen nunca
    // esconde un importe); si no («• Coca Zero: no hay pack cerrado»), va al pie
    if (VINETA.test(l) || l.startsWith('•')) {
      if (/\$\s?\d/.test(l) && !opciones.laxo) return null;
      resto.push(cruda);
      continue;
    }
    const t = RE_TOTAL.exec(l);
    if (t) {
      total = numero(t[1]);
      const cola = (t[2] ?? '').replace(/^[\s*)\]]+/, '')
        .replace(/^\(\s*env[ií]o\s+sin\s+cargo\s*\)\s*/i, '')          // ya está en el recuadro de la tarjeta
        // «*Total: $102.900*, o $98.360 en efectivo o transferencia ¿Lo retirás…?» →
        // «En efectivo o transferencia: $98.360. ¿Lo retirás…?» (9/10/2026: el
        // epígrafe arrancaba con «, o $98.360…», sin decir de qué)
        .replace(/^[,;]?\s*(?:o|y)\s+(\$\s?[\d.]+)\s+en\s+efectivo(\s+o\s+transferencia)?\.?\s*/i, (_m, monto: string, transf?: string) => `En efectivo${transf ? ' o transferencia' : ''}: ${monto.replace(/\s/g, '')}. `)
        .replace(/^[,;]\s*/, '')
        .trim();                                                       // lo que sigue al monto
      if (cola) resto.push(cola);
      continue;
    }
    const e = RE_ENVIO.exec(l);
    if (e) {
      entrega = { titulo: 'Envío sin cargo', detalle: [e[1], e[2] ? `recibe ${e[2]}` : null].filter(Boolean).join(' · ') || null };
      continue;
    }
    const rt = RE_RETIRO.exec(l);
    if (rt) { entrega = { titulo: 'Retiro en la sucursal Saint Thomas', detalle: ['Castex 3601, Canning', rt[1] ? `retira ${rt[1]}` : null].filter(Boolean).join(' · ') }; continue; }
    resto.push(cruda);
  }
  // la red final sin «Total:» escrito: el total es lo listado
  if (opciones.laxo && renglones.length && total === null) total = renglones.reduce((s, r) => s + r.subtotal, 0);
  // desde un solo producto: "una caja de Fernet" también es un pedido (2/10/2026)
  if (renglones.length < 1 || total === null) return null;
  // la entrega también se reconoce dicha dentro de una oración; ahí la frase se
  // queda en el epígrafe, porque suele traer más datos ("el reparto ya cerró")
  if (!entrega) entrega = entregaEnElTexto(texto);
  // si los renglones no suman el total, algo se leyó mal: mejor el texto
  const suma = renglones.reduce((s, r) => s + r.subtotal, 0);
  const difiere = Math.abs(suma - total) > 1;
  if (difiere && !opciones.aceptarDiferencia) return null;
  const pie = resto.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return {
    renglones, total: difiere ? suma : total, entrega, confirmar: /¿lo confirmo\?/i.test(texto), pie,
    ...(difiere ? { nota: 'Total de los productos de la lista' } : {}),
  };
}

// ============================================================================
// LISTA SIN PRECIOS COMO IMAGEN (9/10/2026). Leandro: «que no pase esas listas
// larguísimas sin gráfica». «Te anoto: • 12 × Villavicencio … • 250 g de jamón …»
// iba como texto: solo había placa para listas con precio. Desde 3 renglones,
// sale con la placa sin precios (la de la nota de pedido al proveedor).
// ============================================================================

export type RenglonLista = { nombre: string; cantidad: number | null; etiqueta?: string; pican?: number | null };

/** El número de personas escrito en el renglón, si lo trae (30/11/2026). */
const conPican = (t: string) => datoPican(picanEnTexto(t));

const RE_LISTA_CANT = /^(\d+(?:[.,]\d+)?)\s*(?:(pack|packs|cajas?|bultos?|docenas?|unidades?|u\.?|botellas?|latas?|bolsas?|paquetes?)\s*)?[×x]\s*(.+)$/i;
const RE_LISTA_PESO = /^(\d+(?:[.,]\d+)?\s*(?:g|gr|grs|kg|kilos?|gramos?))\s+(?:de\s+)?(.+)$/i;

/** Una lista de productos sin precios («• 12 × Villavicencio 500 cc»), desde 3 renglones. Con precios, null: van las otras placas. */
export function leerListaDePedido(texto: string): { renglones: RenglonLista[]; pie: string } | null {
  const lineas = String(texto ?? '').split('\n').map((l) => l.trim());
  const vinetas = lineas.filter((l) => l.startsWith('•'));
  if (vinetas.length < 3 || vinetas.some((l) => /\$\s?\d/.test(l))) return null;
  // una oración pegada al último renglón («…botella 1 L Las gaseosas van…») va al epígrafe
  const sueltas: string[] = [];
  const renglones = vinetas.map((l): RenglonLista => {
    let t = l.replace(/^•\s*/, '').trim();
    const corte = /\s(?=(?:Las|Los|La|El|Te|Si|Decime|Aparte|Para|Hoy|Mañana|Ese|Esa|Esos|Esas|No|Queda|Quedan)\s)/.exec(t.slice(20));
    if (corte) { sueltas.push(t.slice(20 + corte.index).trim()); t = t.slice(0, 20 + corte.index).trim(); }
    const c = RE_LISTA_CANT.exec(t);
    if (c) {
      const n = numero(c[1]);
      const unidad = c[2] && !/^(unidades?|u\.?)$/i.test(c[2]) ? c[2] : '';
      return unidad ? { nombre: nombreParaCartel(c[3]), cantidad: null, etiqueta: `${c[1]} ${unidad}`, ...conPican(t) } : { nombre: nombreParaCartel(c[3]), cantidad: n, ...conPican(t) };
    }
    const w = RE_LISTA_PESO.exec(t);
    if (w) return { nombre: nombreParaCartel(w[2]), cantidad: null, etiqueta: w[1].replace(/\s+/g, ' ') };
    return { nombre: nombreParaCartel(t), cantidad: null, ...conPican(t) };
  });
  for (const r of renglones) r.nombre = r.nombre.replace(/\(\s+/g, '(');
  const pie = [...sueltas, ...lineas.filter((l) => l && !l.startsWith('•'))].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { renglones, pie };
}

/** La lista del cliente con la misma placa que la nota de pedido, sin entrega ni folio. */
export async function cartelLista(renglones: RenglonLista[], titulo = 'TU PEDIDO'): Promise<Buffer> {
  return cartelNotaDePedido({
    titulo,
    renglones: renglones.map((r) => ({ nombre: r.nombre, cantidad: r.cantidad ?? 0, etiqueta: r.cantidad == null ? (r.etiqueta ?? '') : undefined, detalle: textoPican(r.pican, r.cantidad ?? 1) })),
  });
}

const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// corte en renglones por ancho estimado (Inter ≈ 0,54 em por carácter)
function partir(txt: string, px: number, ancho: number, max = 2): string[] {
  const cap = Math.floor(ancho / (px * 0.54));
  const out: string[] = [];
  let l = '';
  // la medida no se parte ("750" en un renglón y "cc" en el otro): espacio duro
  for (const p of txt.replace(/(\d) (cc|ml|L|kg|g)\b/g, '$1\u00a0$2').split(' ')) {
    if ((l + ' ' + p).trim().length > cap) { if (l.trim()) out.push(l.trim()); l = p; } else l += ' ' + p;
  }
  if (l.trim()) out.push(l.trim());
  if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].slice(0, cap - 1).trimEnd() + '…'; }
  return out.map((x) => (x.length > cap ? x.slice(0, cap - 1) + '…' : x));
}

let fuentes: string[] | null = null;
async function tipografias(): Promise<string[]> {
  if (fuentes) return fuentes;
  const dir = join(tmpdir(), 'odb-fuentes');
  await mkdir(dir, { recursive: true });
  const origenes: [string, string][] = [
    ...['400', '600', '800'].map((p) => [join('@fontsource', 'inter', 'files', `inter-latin-${p}-normal.woff2`), `inter-${p}.ttf`] as [string, string]),
    [join('@fontsource', 'montserrat', 'files', 'montserrat-latin-800-normal.woff2'), 'montserrat-800.ttf'],
  ];
  const salida: string[] = [];
  for (const [origen, archivo] of origenes) {
    const destino = join(dir, archivo);
    if (!existsSync(destino)) {
      const ttf = await decompress(await readFile(join(process.cwd(), 'node_modules', origen)));
      await writeFile(destino, Buffer.from(ttf));
    }
    salida.push(destino);
  }
  fuentes = salida;
  return salida;
}

export async function cartelPedido(r: ResumenPedido): Promise<Buffer> {
  const W = 1080, M = 48, TOP = 250, SEP = 14;
  const filas = r.renglones.map((x) => ({ ...x, lineas: partir(x.nombre, 33, 560, 2) }));
  const altoFila = (n: number) => (n > 1 ? 160 : 132);
  const altoFilas = filas.reduce((s, f) => s + altoFila(f.lineas.length) + SEP, 0);
  const alto = TOP + altoFilas + 136 + (r.entrega ? 148 : 0) + (r.confirmar || r.nota ? 100 : 40);
  const enteras = r.renglones.every((x) => Number.isInteger(x.cantidad));
  const unidades = r.renglones.reduce((s, x) => s + x.cantidad, 0);
  const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;
  const sub = r.subtitulo ?? `${plural(r.renglones.length, 'producto', 'productos')}${enteras ? ` · ${plural(unidades, 'unidad', 'unidades')}` : ''}`;
  const cant = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));

  let y = TOP;
  const cuerpo = filas.map((f) => {
    const h = altoFila(f.lineas.length);
    const cy = y + h / 2;
    const n = f.lineas;
    const s = `
    <rect x="${M}" y="${y}" width="${W - 2 * M}" height="${h}" rx="18" fill="#FFFFFF" stroke="${LINEA}" stroke-width="2"/>
    <circle cx="${M + 66}" cy="${cy}" r="40" fill="${ROJO}"/>
    <text x="${M + 66}" y="${cy + 14}" font-family="Montserrat" font-weight="800" font-size="${cant(f.cantidad).length > 2 ? 28 : 38}" fill="#FFFFFF" text-anchor="middle">${esc(cant(f.cantidad))}</text>
    ${n.map((t, k) => `<text x="${M + 134}" y="${y + 52 + k * 38}" font-family="Inter" font-weight="600" font-size="33" fill="${NEGRO}">${esc(t)}</text>`).join('')}
    <text x="${M + 134}" y="${y + 52 + n.length * 38 + 4}" font-family="Inter" font-size="26" fill="${GRIS}">${esc([`${cant(f.cantidad)} × ${pesos(f.unitario)}`, textoPican(f.pican, f.cantidad)].filter(Boolean).join(' · '))}</text>
    <text x="${W - M - 32}" y="${cy + 14}" font-family="Inter" font-weight="800" font-size="38" fill="${NEGRO}" text-anchor="end">${esc(pesos(f.subtotal))}</text>`;
    y += h + SEP;
    return s;
  }).join('');

  const yT = y + 2;
  const total = `
  <rect x="${M}" y="${yT}" width="${W - 2 * M}" height="120" rx="60" fill="${NEGRO}"/>
  <text x="${M + 56}" y="${yT + 76}" font-family="Montserrat" font-weight="800" font-size="38" fill="#FFFFFF">TOTAL</text>
  <text x="${W - M - 56}" y="${yT + 80}" font-family="Inter" font-weight="800" font-size="52" fill="#FFFFFF" text-anchor="end">${esc(pesos(r.total))}</text>`;
  let yE = yT + 148;
  const entrega = r.entrega
    ? `
  <rect x="${M}" y="${yE}" width="${W - 2 * M}" height="120" rx="18" fill="#FFFFFF" stroke="${LINEA}" stroke-width="2"/>
  <text x="${M + 36}" y="${yE + (r.entrega.detalle ? 50 : 70)}" font-family="Inter" font-weight="800" font-size="30" fill="${ROJO}">${esc(partir(r.entrega.titulo, 30, W - 2 * M - 72, 1)[0])}</text>
  ${r.entrega.detalle ? `<text x="${M + 36}" y="${yE + 92}" font-family="Inter" font-size="28" fill="${GRIS}">${esc(partir(r.entrega.detalle, 28, W - 2 * M - 72, 1)[0])}</text>` : ''}`
    : '';
  if (r.entrega) yE += 148;
  const textoAlPie = r.confirmar ? 'Respondé SÍ y lo confirmamos' : r.nota ? partir(r.nota, 28, W - 2 * M, 1)[0] : '';
  const confirmar = textoAlPie
    ? `<text x="${W / 2}" y="${yE + 42}" font-family="Inter" font-weight="600" font-size="28" fill="${NEGRO}" text-anchor="middle">${esc(textoAlPie)}</text>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${alto}" viewBox="0 0 ${W} ${alto}">
  <rect width="${W}" height="${alto}" fill="${CREMA}"/>
  <rect width="${W}" height="200" fill="${ROJO}"/>
  <image x="${M}" y="40" width="190" height="${Math.round((190 * 74) / 121)}" href="data:image/png;base64,${LOGO_ODB_BLANCO}"/>
  <text x="${W - M}" y="96" font-family="Montserrat" font-weight="800" font-size="42" fill="#FFFFFF" text-anchor="end">${esc((r.titulo ?? 'RESUMEN').toUpperCase())}</text>
  <text x="${W - M}" y="142" font-family="Inter" font-size="27" fill="#FFFFFF" fill-opacity="0.8" text-anchor="end">${esc(sub)}</text>
  ${cuerpo}
  ${total}
  ${entrega}
  ${confirmar}
</svg>`;
  const png = new Resvg(svg, {
    font: { loadSystemFonts: false, fontFiles: await tipografias(), defaultFontFamily: 'Inter' },
    fitTo: { mode: 'width', value: W },
  });
  return Buffer.from(png.render().asPng());
}

// ============================================================================
// NOTA DE PEDIDO AL PROVEEDOR COMO IMAGEN (2/10/2026). Pedido de Leandro: "que
// usen la gráfica que venimos usando para los pedidos". Es la misma Placa roja
// del resumen: cantidad en el círculo rojo, producto y su código del proveedor;
// sin precios (el precio lo pone su factura) y, en lugar del total, el número
// de pedido y a dónde se entrega.
// ============================================================================

export type NotaDePedidoCartel = {
  /** sin folio no va la píldora de PEDIDO ni el «Respondan…» (la lista del cliente, 9/10/2026) */
  folio?: string;
  /** en la franja roja; por defecto NOTA DE PEDIDO */
  titulo?: string;
  /** `etiqueta` va en el círculo en lugar del número («250 g», «1 pack»; vacía: sin número) */
  /** `detalle` va en gris debajo del nombre («Pican 6 personas») */
  renglones: { nombre: string; cantidad: number; codigoProveedor?: string | null; etiqueta?: string; detalle?: string | null }[];
  /** sin sucursal no va el recuadro de entrega */
  sucursal?: string;
  direccion?: string | null;
  fechaEntrega?: string | null; // ya legible ("viernes 9/10")
};

export const MAX_RENGLONES_CARTEL = 30;

export async function cartelNotaDePedido(n: NotaDePedidoCartel): Promise<Buffer> {
  const W = 1080, M = 48, TOP = 250, SEP = 14;
  const visibles = n.renglones.slice(0, MAX_RENGLONES_CARTEL);
  const resto = n.renglones.length - visibles.length;
  const filas = visibles.map((x) => ({ ...x, lineas: partir(x.nombre, 33, 760, 2) }));
  const debajo = (f: { codigoProveedor?: string | null; detalle?: string | null }) => (f.codigoProveedor ? `Su código: ${f.codigoProveedor}` : f.detalle ?? '');
  const tieneCodigo = (f: { codigoProveedor?: string | null; detalle?: string | null }) => !!debajo(f);
  const altoFila = (f: (typeof filas)[number]) => 56 + f.lineas.length * 38 + (tieneCodigo(f) ? 34 : 0) + 6;
  const altoFilas = filas.reduce((s, f) => s + Math.max(112, altoFila(f)) + SEP, 0) + (resto > 0 ? 60 : 0);
  const alto = TOP + altoFilas + (n.sucursal ? 148 : 0) + (n.folio ? 136 + 100 : 40);
  const enteras = n.renglones.every((x) => x.etiqueta == null && Number.isInteger(x.cantidad));
  const unidades = n.renglones.reduce((s, x) => s + x.cantidad, 0);
  const sub = `${n.renglones.length} producto${n.renglones.length === 1 ? '' : 's'}${enteras ? ` · ${unidades.toLocaleString('es-AR')} unidades` : ''}`;
  const cant = (v: number) => (Number.isInteger(v) ? v.toLocaleString('es-AR') : String(v).replace('.', ','));

  let y = TOP;
  const cuerpo = filas.map((f) => {
    const h = Math.max(112, altoFila(f));
    const cy = y + h / 2;
    const c = f.etiqueta != null ? f.etiqueta : cant(f.cantidad);
    // el bloque de texto (nombre y código) va centrado en la fila
    const bloque = f.lineas.length * 38 + (tieneCodigo(f) ? 38 : 0);
    const base = y + (h - bloque) / 2 + 28;
    const s = `
    <rect x="${M}" y="${y}" width="${W - 2 * M}" height="${h}" rx="18" fill="#FFFFFF" stroke="${LINEA}" stroke-width="2"/>
    <circle cx="${M + 66}" cy="${cy}" r="${c ? 40 : 12}" fill="${ROJO}"/>
    ${c ? `<text x="${M + 66}" y="${cy + (c.length > 3 ? 9 : 14)}" font-family="Montserrat" font-weight="800" font-size="${c.length > 5 ? 17 : c.length > 3 ? 22 : c.length > 2 ? 28 : 38}" fill="#FFFFFF" text-anchor="middle">${esc(c)}</text>` : ''}
    ${f.lineas.map((t, k) => `<text x="${M + 134}" y="${base + k * 38}" font-family="Inter" font-weight="600" font-size="33" fill="${NEGRO}">${esc(t)}</text>`).join('')}
    ${tieneCodigo(f) ? `<text x="${M + 134}" y="${base + f.lineas.length * 38 + 2}" font-family="Inter" font-size="26" fill="${GRIS}">${esc(debajo(f))}</text>` : ''}`;
    y += h + SEP;
    return s;
  }).join('');
  const masProductos = resto > 0
    ? `<text x="${W / 2}" y="${y + 36}" font-family="Inter" font-weight="600" font-size="28" fill="${GRIS}" text-anchor="middle">${esc(`…y ${resto} producto${resto === 1 ? '' : 's'} más: están todos en el PDF`)}</text>`
    : '';
  if (resto > 0) y += 60;

  const yE = y + 2;
  const detalle = [n.direccion, n.fechaEntrega].filter(Boolean).join(' · ');
  const entrega = !n.sucursal ? '' : `
  <rect x="${M}" y="${yE}" width="${W - 2 * M}" height="120" rx="18" fill="#FFFFFF" stroke="${LINEA}" stroke-width="2"/>
  <text x="${M + 36}" y="${yE + (detalle ? 50 : 70)}" font-family="Inter" font-weight="800" font-size="30" fill="${ROJO}">${esc(partir(`Entregar en ${n.sucursal}`, 30, W - 2 * M - 72, 1)[0])}</text>
  ${detalle ? `<text x="${M + 36}" y="${yE + 92}" font-family="Inter" font-size="28" fill="${GRIS}">${esc(partir(detalle, 28, W - 2 * M - 72, 1)[0])}</text>` : ''}`;
  const yP = yE + (n.sucursal ? 148 : 0);
  const pedido = !n.folio ? '' : `
  <rect x="${M}" y="${yP}" width="${W - 2 * M}" height="120" rx="60" fill="${NEGRO}"/>
  <text x="${M + 56}" y="${yP + 76}" font-family="Montserrat" font-weight="800" font-size="38" fill="#FFFFFF">PEDIDO</text>
  <text x="${W - M - 56}" y="${yP + 78}" font-family="Inter" font-weight="800" font-size="46" fill="#FFFFFF" text-anchor="end">${esc(n.folio)}</text>`;
  const confirmar = !n.folio ? '' : `<text x="${W / 2}" y="${yP + 120 + 58}" font-family="Inter" font-weight="600" font-size="28" fill="${NEGRO}" text-anchor="middle">Respondan este mensaje para confirmar</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${alto}" viewBox="0 0 ${W} ${alto}">
  <rect width="${W}" height="${alto}" fill="${CREMA}"/>
  <rect width="${W}" height="200" fill="${ROJO}"/>
  <image x="${M}" y="40" width="190" height="${Math.round((190 * 74) / 121)}" href="data:image/png;base64,${LOGO_ODB_BLANCO}"/>
  <text x="${W - M}" y="96" font-family="Montserrat" font-weight="800" font-size="42" fill="#FFFFFF" text-anchor="end">${esc(n.titulo ?? 'NOTA DE PEDIDO')}</text>
  <text x="${W - M}" y="142" font-family="Inter" font-size="27" fill="#FFFFFF" fill-opacity="0.8" text-anchor="end">${esc(sub)}</text>
  ${cuerpo}
  ${masProductos}
  ${entrega}
  ${pedido}
  ${confirmar}
</svg>`;
  const png = new Resvg(svg, {
    font: { loadSystemFonts: false, fontFiles: await tipografias(), defaultFontFamily: 'Inter' },
    fitTo: { mode: 'width', value: W },
  });
  return Buffer.from(png.render().asPng());
}

// ============================================================================
// LISTA DE PRECIOS COMO IMAGEN (1/10/2026). El bot pasaba los precios en un
// párrafo corrido ("Havana Blanco $17.800, Havana Añejo $20.300, …") y la tarjeta
// de listas solo salía con renglones con viñeta: no salía nunca. Ahora la
// imagen se arma con los productos que el bot CONSULTÓ en el turno (nombre y
// precio del sistema), los que nombró en la respuesta, escriba como escriba.
// ============================================================================

/** `pican`: para cuántas personas es (las picadas, 30/11/2026) */
export type ProductoConPrecio = { sku?: string; nombre: string; precio: number; precioEfectivo?: number | null; pican?: number | null };

const normal = (s: string) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const RE_PALABRA_VACIA = /^(cc|ml|lts?|litros?|kg|gr|x\d.*|\d.*|con|sin|de|del|la|el|los|las|y|o|en|por|para|blanco|tinto|clasico|clasica|botella|unidad)$/;

/**
 * Cada producto una sola vez (Leandro, 22/11/2026, con la tarjeta de Lali:
 * «dos veces lo mismo»). El bot buscó «corona porrón 330» y «cerveza corona»
 * en la misma respuesta, las dos búsquedas trajeron la Corona 0,0% y la
 * tarjeta la dibujó dos veces. Se saca lo repetido: el mismo SKU, o el mismo
 * nombre de tarjeta con el mismo precio (el código viejo y el «L…» del mismo
 * producto), que en la tarjeta serían dos renglones idénticos.
 */
export function sinRepetidos(productos: ProductoConPrecio[]): ProductoConPrecio[] {
  const vistos = new Set<string>();
  return productos.filter((p) => {
    const claves = [p.sku ? `sku:${p.sku}` : '', `${normal(nombreParaCartel(p.nombre)).replace(/\s+/g, ' ').trim()}|${Math.round(Number(p.precio))}`].filter(Boolean);
    if (claves.some((c) => vistos.has(c))) return false;
    for (const c of claves) vistos.add(c);
    return true;
  });
}

/**
 * Los productos consultados que el bot nombró en la respuesta, en el orden en
 * que los nombró. Por cada precio del texto se elige el producto de ese precio
 * cuyo nombre coincide MEJOR con lo escrito justo antes (desde el precio
 * anterior): «Coca Cola 1.75l $4.700» es la Coca común, no la Zero ni la Light
 * que cuestan lo mismo. Si empatan con el nombre completo («Martini Rosso y
 * Bianco $9.400») van los dos.
 */
export function preciosDeLaRespuesta(respuesta: string, consultados: ProductoConPrecio[]): ProductoConPrecio[] {
  const texto = normal(respuesta);
  // lo que trajeron dos búsquedas del mismo turno va una sola vez
  const catalogo = sinRepetidos((consultados ?? []).filter((p) => p?.nombre));
  // un resumen de pedido ("2 × $20.500 c/u = $41.000") tiene su propia tarjeta
  if (/\d\s*[×x]\s*\$\s?\d/.test(texto)) return [];
  // palabras propias del nombre y, también, su medida ("600" de "x600cc"): el bot
  // abrevia ("la de 600 cc $2.500") y sin la medida no se reconocía el producto
  const palabrasDe = (n: string) => [...new Set([
    ...normal(n).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !RE_PALABRA_VACIA.test(w)),
    ...(normal(n).match(/\d{2,4}(?=\s*(?:cc|ml|g|gr|kg|l|lt)\b)/g) ?? []),
  ])];
  const elegidos: ProductoConPrecio[] = [];
  const usados = new Set<string>();
  const re = /\$\s?(\d{1,3}(?:\.\d{3})+|\d+)/g;
  let previo = 0;
  for (let m = re.exec(texto); m; m = re.exec(texto)) {
    const monto = Number(m[1].replace(/\./g, ''));
    // lo escrito entre el precio anterior (o el comienzo del renglón) y este
    const desde = Math.max(previo, texto.lastIndexOf('\n', m.index) + 1, m.index - 160);
    const ventana = texto.slice(desde, m.index);
    previo = m.index + m[0].length;
    // "$53.460 en efectivo" o "($16.020)" después de otro precio: no es otro producto
    if (/^\s*(?:\(|,?\s*o)\s*$/.test(ventana) || /\b(?:total|subtotal|efectivo|transferencia)\b[^$]*$/.test(ventana) && !/[a-z]{4,}\s*[—–:-]?\s*$/.test(ventana.replace(/.*(efectivo|transferencia)/, ''))) continue;
    const candidatos = catalogo
      .filter((p) => p?.nombre && Math.round(p.precio) === monto && !usados.has(p.sku ?? p.nombre))
      .map((p) => { const ws = palabrasDe(p.nombre); const hits = ws.filter((w) => ventana.includes(w)).length; return { p, hits, puntaje: ws.length ? hits / ws.length : 0 }; })
      .filter((c) => c.hits > 0);
    if (!candidatos.length) continue;
    // gana el que coincide en más proporción y, a igualdad, en más palabras
    const mejor = Math.max(...candidatos.map((c) => c.puntaje));
    const masHits = Math.max(...candidatos.filter((c) => c.puntaje === mejor).map((c) => c.hits));
    const ganadores = candidatos.filter((c) => c.puntaje === mejor && c.hits === masHits);
    for (const c of mejor === 1 ? ganadores : ganadores.slice(0, 1)) { usados.add(c.p.sku ?? c.p.nombre); elegidos.push(c.p); }
  }
  return elegidos;
}

/**
 * Qué imagen le corresponde a una respuesta, mirando SOLO el texto: un resumen
 * con un renglón o más («• X — 2 × $… c/u = $…») y su total, o una lista de
 * precios con 2 productos o más. Sirve para controlar que la imagen salga (banco de pruebas).
 */
export function imagenEsperada(respuesta: string): 'resumen' | 'precios' | null {
  const t = String(respuesta ?? '');
  if ((t.match(/^\s*•[^\n]*\d\s*[×x]\s*\$\s?[\d.]+[^\n]*=\s*\$/gm) ?? []).length >= 1 && /^\s*\*?\s*total[^:\n]{0,25}:\s*\$/im.test(t)) return 'resumen';
  if (/\d\s*[×x]\s*\$/.test(t)) return null;
  // precios de lista: sacando totales y los precios en efectivo que acompañan a otro
  const limpio = t
    .replace(/\b(?:sub)?total[^$\n]{0,40}\$\s?[\d.]+/gi, '')
    .replace(/(?:\(|,?\s+o\s+)\$\s?[\d.]+[^)\n]{0,40}(?:\)|efectivo[^\n,;]*)/gi, '')
    .replace(/\$\s?[\d.]+\s+en efectivo[^\n,;]*/gi, '');
  return (limpio.match(/\$\s?\d/g) ?? []).length >= 3 ? 'precios' : null;
}

/** El texto que acompaña la imagen: lo que no son precios (la pregunta, una aclaración). */
export function pieSinPrecios(respuesta: string): string {
  return String(respuesta ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^•/.test(l))
    .flatMap((l) => l.split(/(?<=[.!?])\s+/))
    .filter((o) => !/\$\s?\d/.test(o))
    .join(' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function cartelListaPrecios(todos: ProductoConPrecio[], fecha: string): Promise<Buffer> {
  // la tarjeta nunca dibuja dos renglones iguales, venga de donde venga la lista
  const productos = sinRepetidos(todos);
  const W = 1080, M = 48, TOP = 250, SEP = 12;
  const pesosN = (n: number) => '$' + Math.round(n).toLocaleString('es-AR');
  const conEfectivo = productos.some((p) => p.precioEfectivo && p.precioEfectivo < p.precio);
  const filas = productos.map((p) => ({ ...p, lineas: partir(nombreParaCartel(p.nombre), 32, 600, 2) }));
  // debajo del nombre, en este orden: para cuántas personas es (las picadas) y el precio en efectivo
  const altoFila = (f: { lineas: string[]; precioEfectivo?: number | null; precio: number; pican?: number | null }) => {
    const debajo = (textoPican(f.pican) ? 1 : 0) + (f.precioEfectivo && f.precioEfectivo < f.precio ? 1 : 0);
    return (f.lineas.length > 1 ? 40 : 0) + (debajo ? 92 + debajo * 36 : 96);
  };
  const alto = TOP + filas.reduce((s, f) => s + altoFila(f) + SEP, 0) + (conEfectivo ? 150 : 90);
  let y = TOP;
  const cuerpo = filas.map((f) => {
    const h = altoFila(f);
    const efectivo = f.precioEfectivo && f.precioEfectivo < f.precio;
    const personas = textoPican(f.pican);
    const yDebajo = y + 56 + f.lineas.length * 38 + 6;
    const s = `
    <rect x="${M}" y="${y}" width="${W - 2 * M}" height="${h}" rx="18" fill="#FFFFFF" stroke="${LINEA}" stroke-width="2"/>
    ${f.lineas.map((t, k) => `<text x="${M + 32}" y="${y + 56 + k * 38}" font-family="Inter" font-weight="600" font-size="32" fill="${NEGRO}">${esc(t)}</text>`).join('')}
    ${personas ? `<text x="${M + 32}" y="${yDebajo}" font-family="Inter" font-weight="600" font-size="27" fill="${GRIS}">${esc(personas)}</text>` : ''}
    ${efectivo ? `<text x="${M + 32}" y="${yDebajo + (personas ? 36 : 0)}" font-family="Inter" font-size="26" fill="${ROJO}">${esc(`${pesosN(f.precioEfectivo!)} en efectivo o transferencia`)}</text>` : ''}
    <text x="${W - M - 32}" y="${y + 60}" font-family="Inter" font-weight="800" font-size="38" fill="${NEGRO}" text-anchor="end">${esc(pesosN(f.precio))}</text>`;
    y += h + SEP;
    return s;
  }).join('');
  const pie = conEfectivo
    ? `<text x="${W / 2}" y="${y + 52}" font-family="Inter" font-weight="600" font-size="26" fill="${NEGRO}" text-anchor="middle">En rojo: pagando en efectivo o transferencia</text>
       <text x="${W / 2}" y="${y + 96}" font-family="Inter" font-size="24" fill="${GRIS}" text-anchor="middle">Precios al ${esc(fecha)}</text>`
    : `<text x="${W / 2}" y="${y + 52}" font-family="Inter" font-size="24" fill="${GRIS}" text-anchor="middle">Precios al ${esc(fecha)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${alto}" viewBox="0 0 ${W} ${alto}">
  <rect width="${W}" height="${alto}" fill="${CREMA}"/>
  <rect width="${W}" height="200" fill="${ROJO}"/>
  <image x="${M}" y="40" width="190" height="${Math.round((190 * 74) / 121)}" href="data:image/png;base64,${LOGO_ODB_BLANCO}"/>
  <text x="${W - M}" y="96" font-family="Montserrat" font-weight="800" font-size="42" fill="#FFFFFF" text-anchor="end">PRECIOS</text>
  <text x="${W - M}" y="142" font-family="Inter" font-size="27" fill="#FFFFFF" fill-opacity="0.8" text-anchor="end">${productos.length} productos</text>
  ${cuerpo}
  ${pie}
</svg>`;
  const png = new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: await tipografias(), defaultFontFamily: 'Inter' }, fitTo: { mode: 'width', value: W } });
  return Buffer.from(png.render().asPng());
}
