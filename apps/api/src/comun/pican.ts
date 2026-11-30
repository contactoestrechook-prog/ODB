// PARA CUÁNTAS PERSONAS ES CADA PICADA (Leandro, 30/11/2026: «En cada picada hay que poner
// para cuántas personas son»).
//
// Lo que pasó ese día con Sandra (línea pedidos): pidió «alguna picada ya armada, como para 6
// personas». La tarjeta de PRECIOS le mostró las cuatro picadas sin decir para cuántos es cada
// una, eligió la Combo Picada Box (para 3) y se la llevó. El bot tampoco tenía el dato.
//
// El número sale SOLO de productos.pican_personas (db/migracion-picadas-personas.sql). Sin
// número no se dice nada: no se inventa. Nada de esto depende de que el modelo se acuerde:
//   - las tarjetas lo dibujan debajo del nombre;
//   - preparar_pedido lo escribe en el resumen ANTES de guardarlo, porque crear_pedido
//     compara el resumen guardado con el que vio el cliente, letra por letra;
//   - conPersonas lo agrega al resto de las respuestas (y corrige un número equivocado).

export type PicadaConPersonas = { sku?: string | null; nombre: string; pican: number };

/** Un número de personas que se puede mostrar, o null. */
export function personasValidas(n: unknown): number | null {
  if (n == null || n === '') return null;
  const v = Number(n);
  return Number.isInteger(v) && v >= 1 && v <= 100 ? v : null;
}

/** `{ pican: 6 }` para sumar a un renglón, o nada: lo que no es una picada queda igual que siempre. */
export function datoPican(n: unknown): { pican?: number } {
  const v = personasValidas(n);
  return v ? { pican: v } : {};
}

/** «Pican 6 personas» (con más de una picada, «Pican 6 personas cada una»), o null si no hay dato. */
export function textoPican(n: unknown, cantidad = 1): string | null {
  const v = personasValidas(n);
  if (!v) return null;
  return `${v === 1 ? 'Pica 1 persona' : `Pican ${v} personas`}${cantidad > 1 ? ' cada una' : ''}`;
}

const entreParentesis = (n: number) => `(${n === 1 ? 'pica 1 persona' : `pican ${n} personas`})`;

// «(pican 6 personas)», con o sin paréntesis, como lo escribe el sistema o el modelo
const RE_PICAN = /\s*[,·—–-]?\s*\(?\s*\bpican?\s+(\d{1,3})\s+personas?(?:\s+cada\s+una)?\s*\)?/i;

/** El número escrito en un texto («Picada ODB XL (pican 6 personas)» → 6), o null. */
export function picanEnTexto(t: string): number | null {
  return personasValidas(RE_PICAN.exec(String(t ?? ''))?.[1]);
}

/** El texto sin «(pican N personas)»: en las tarjetas va en su propia línea. */
export function sinPican(t: string): string {
  return String(t ?? '').replace(new RegExp(RE_PICAN.source, 'gi'), '');
}

/** «Picada ODB XL» → «Picada ODB XL (pican 6 personas)». Sin dato, o si ya lo dice, queda igual. */
export function nombreConPersonas(nombre: string, n: unknown): string {
  const v = personasValidas(n);
  const t = String(nombre ?? '');
  return v && picanEnTexto(t) == null ? `${t} ${entreParentesis(v)}` : t;
}

/** La descripción de la tienda con su «Pican 6 personas.» al final. */
export function descripcionConPersonas(descripcion: string | null | undefined, n: unknown): string | null {
  const base = String(descripcion ?? '').trim();
  const personas = textoPican(n);
  if (!personas || picanEnTexto(base) != null) return base || null;
  return `${base ? `${base.replace(/[.\s]+$/, '')}. ` : ''}${personas}.`;
}

// palabras del nombre que el bot a veces no escribe («Picada XL» es la Picada ODB XL)
const OPCIONALES = new Set(['combo', 'odb']);
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** El nombre de una picada como puede venir escrito. La XL no es la XXL: son palabras enteras. */
function reNombre(nombre: string): RegExp | null {
  const palabras = String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (palabras.filter((p) => !OPCIONALES.has(p.toLowerCase())).length < 2) return null; // con una sola palabra agarraría cualquier cosa
  let re = '';
  let empezo = false; // ¿ya hay una palabra fija adelante?
  for (const p of palabras) {
    const w = escapar(p) + (p.length >= 4 && !/s$/i.test(p) ? 's?' : '');
    if (OPCIONALES.has(p.toLowerCase())) re += empezo ? `(?:\\s+${w})?` : `(?:${w}\\s+)?`;
    else { re += empezo ? `\\s+${w}` : w; empezo = true; }
  }
  return new RegExp(`(?<![\\p{L}\\p{N}])${re}(?![\\p{L}\\p{N}])`, 'iu');
}

const RE_VINETA = /^\s*[•·*-]\s/;

function enLaLinea(linea: string, re: RegExp, n: number): string {
  const m = re.exec(linea);
  if (!m) return linea;
  const fin = m.index + m[0].length;
  const antes = linea.slice(0, fin);
  const despues = linea.slice(fin);
  // ya lo dice pegado al nombre: si el número no es el de la ficha, manda la ficha
  const dicho = /^\s*\(\s*(?:pican?|para)\s+(\d{1,3})\s+personas?\s*\)/i.exec(despues);
  if (dicho) return Number(dicho[1]) === n ? linea : `${antes} ${entreParentesis(n)}${despues.slice(dicho[0].length)}`;
  // «… pican 6», «… es para 6 personas»: ya está dicho. Un «para 6 personas» que es lo que
  // pidió el cliente no alcanza si la picada es para otra cantidad (el caso de Sandra).
  if (new RegExp(`\\bpican?\\s+${n}\\b`, 'i').test(despues)) return linea;
  if (new RegExp(`^[\\s,]*(?:que\\s+)?(?:es|son|alcanza|rinde)?\\s*para\\s+${n}\\s+personas?\\b`, 'i').test(despues)) return linea;
  return `${antes} ${entreParentesis(n)}${despues}`;
}

/**
 * La respuesta con las personas al lado de cada picada que nombra. Si la nombra en una lista,
 * va en cada renglón; si solo la nombra en una oración, va la primera vez. Aplicarla dos veces
 * da lo mismo que una.
 */
export function conPersonas(texto: string, picadas: PicadaConPersonas[]): string {
  const lineas = String(texto ?? '').split('\n');
  for (const p of picadas ?? []) {
    const n = personasValidas(p?.pican);
    const re = n ? reNombre(p.nombre) : null;
    if (!n || !re) continue;
    const con = lineas.flatMap((l, i) => (re.test(l) ? [i] : []));
    const enLista = con.filter((i) => RE_VINETA.test(lineas[i]));
    for (const i of enLista.length ? enLista : con.slice(0, 1)) lineas[i] = enLaLinea(lineas[i], re, n);
  }
  return lineas.join('\n');
}

const NUMEROS: Record<string, number> = {
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
};
const N = `(\\d{1,3}|${Object.keys(NUMEROS).join('|')})`;
const RANGO = `${N}(?:\\s*(?:a|o|-|/)\\s*${N})?`;
const RE_CUANTOS = new RegExp(
  `\\b${RANGO}\\s+(?:personas|comensales|invitados)\\b|\\b(?:somos|seremos|vamos a ser|van a ser)\\s+(?:como\\s+|unos\\s+|unas\\s+)?${RANGO}\\b`,
  'gi',
);

/** Cuántos dijo el cliente que son, lo último que dijo («6 a 8 personas» → 8), o null. */
export function personasDichas(dichos: string[]): number | null {
  for (const t of [...(dichos ?? [])].reverse()) {
    const ultimo = [...String(t ?? '').matchAll(RE_CUANTOS)].pop();
    if (!ultimo) continue;
    const ns = ultimo.slice(1).filter(Boolean).map((x) => NUMEROS[x.toLowerCase()] ?? Number(x)).filter((x) => personasValidas(x));
    if (ns.length) return Math.max(...ns);
  }
  return null;
}

/**
 * Para la cotización: el cliente dijo cuántos son y las picadas del pedido no alcanzan. Con
 * alguna picada sin dato no se sabe, y no se dice nada.
 */
export function avisoDePersonas(
  renglones: { cantidad?: number; error?: string; seArmaAPedido?: boolean; picanPersonas?: number | null }[],
  dichos: string[],
): string | null {
  const son = personasDichas(dichos);
  const picadas = (renglones ?? []).filter((r) => r && !r.error && r.seArmaAPedido);
  if (!son || !picadas.length || picadas.some((r) => !personasValidas(r.picanPersonas))) return null;
  const alcanza = picadas.reduce((t, r) => t + (personasValidas(r.picanPersonas) ?? 0) * Number(r.cantidad ?? 0), 0);
  if (!(alcanza > 0) || alcanza >= son) return null;
  return `OJO: el cliente dijo que son ${son} y las picadas de este pedido son para que piquen ${alcanza}. ` +
    'Avisale UNA sola vez, en una línea y antes de pedirle que confirme, cuál le alcanza o cuántas necesita. Si ya se lo dijiste, o la elige igual, respetá lo que pidió y seguí.';
}

/** Va en el resultado de buscar_productos cuando aparece una picada con su número. */
export const AVISO_PERSONAS =
  'picanPersonas es para cuántas personas es esa picada, para picar (no es una comida). Ponelo SIEMPRE al lado de cada picada que nombres, así: «Picada ODB XL (pican 6 personas)». ' +
  'Si el cliente dice cuántos son, recomendale la que alcanza, o cuántas necesita; si elige una que no alcanza, avisale una sola vez antes de cerrar y respetá lo que decida. ' +
  'La que no trae picanPersonas no tiene ese dato: no lo inventes ni lo calcules por el precio o el tamaño.';
