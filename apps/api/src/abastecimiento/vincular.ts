// VINCULAR EN VEZ DE DUPLICAR (17/11/2026; pasado de scripts/sistema-viejo/vincular.py
// el 12/12/2026, cuando la carga pasó a hacerla el dueño desde el panel).
//
// La carga del sistema del local daba de alta todo código que NÚCLEO no tenía. Pero
// cuando administración carga una factura con un producto nuevo, NÚCLEO lo crea SIN
// código del local (SKU 409xx), y días después el local le pone código al mismo
// artículo. La carga lo creaba otra vez: el 10/11 duplicó 2 y el 17/11, 17 (Moodie,
// focaccias Saccha, dátiles Jomara…), con la compra contada dos veces en el stock.
//
// Antes de dar de alta, se busca el artículo entre los productos ACTIVOS de NÚCLEO que
// no tienen código del local (son pocos: 11 el 12/12):
//   1. por código de barras: una barra de la unidad que en NÚCLEO es de uno de esos
//      productos → es el mismo;
//   2. por nombre: sin tildes, mayúsculas ni signos, con las unidades juntas («312g»,
//      «1l»), tolerando errores de tipeo («Homeadas»), y con un freno: si los dos
//      nombres dicen un tamaño y no coinciden (250g / 500g), NO es el mismo.
// Lo seguro se VINCULA (el producto de NÚCLEO recibe el código y sigue la carga como
// uno existente: stock, precio, barras). Lo dudoso NO se decide solo: se le pregunta a
// quien hace la carga, que es quien conoce la mercadería.
//
// Las cuentas son las mismas del script, renglón por renglón: vincular.spec.ts las
// prueba con los 23 casos reales del 17/11 (los de probar-vincular.py).

const VACIAS = new Set(['x', 'de', 'del', 'con', 'la', 'el', 'los', 'las', 'y', 'en', 'por', 'sabor', 'sab', 'un', 'u', 'unid', 'unidad', 'fraccion', 'a', 'al']);
const UNIDADES: [string, string][] = [['(?:gr|grs|g|gramos?)', 'g'], ['(?:kg|kgs|kilos?)', 'kg'], ['(?:ml|cc|cm3|cm)', 'ml'], ['(?:l|lt|lts|litros?)', 'l']];

/** El nombre en palabras comparables: «Focaccia Porteña MuzzarelaSACCHA  312g» → focaccia, portena, muzzarela, saccha, 312g. */
export function palabras(texto: unknown): string[] {
  let t = String(texto ?? '').replace(/(?<=[a-z])(?=[A-Z])/g, ' '); // «MuzzarelaSACCHA» → «Muzzarela SACCHA»
  // sin tildes ni nada que no sea ASCII, como el script (encode('ascii', 'ignore'))
  t = t.normalize('NFD').replace(/[^\x00-\x7F]/g, '').toLowerCase();
  t = t.replace(/(?<=\d),(?=\d)/g, '.');
  t = t.replace(/[^a-z0-9.]+/g, ' ');
  t = t.replace(/(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/g, ' '); // «sq1l» → «sq 1 l»
  for (const [patron, unidad] of UNIDADES) {
    t = t.replace(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s+${patron}\\b`, 'g'), `$1${unidad}`);
  }
  return t.split(/\s+/).map((p) => p.replace(/^\.+|\.+$/g, '')).filter((p) => p && !VACIAS.has(p));
}

const tamanos = (ps: string[]) => new Set(ps.filter((p) => /^\d+(?:\.\d+)?(?:g|kg|ml|l)$/.test(p)));
const mismosTamanos = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * Cuántas letras comparten dos palabras, como difflib.SequenceMatcher de Python (el
 * script usaba ese): el tramo común más largo —el que empieza antes en la primera y,
 * a igualdad, antes en la segunda— y después lo mismo a su izquierda y a su derecha.
 */
function letrasEnComun(a: string, b: string): number {
  const pendientes: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  let total = 0;
  while (pendientes.length) {
    const [a0, a1, b0, b1] = pendientes.pop()!;
    let mi = a0, mj = b0, largo = 0;
    let fila = new Map<number, number>();
    for (let i = a0; i < a1; i++) {
      const nueva = new Map<number, number>();
      for (let j = b0; j < b1; j++) {
        if (a[i] !== b[j]) continue;
        const k = (fila.get(j - 1) ?? 0) + 1;
        nueva.set(j, k);
        if (k > largo) { mi = i - k + 1; mj = j - k + 1; largo = k; }
      }
      fila = nueva;
    }
    if (!largo) continue;
    total += largo;
    if (a0 < mi && b0 < mj) pendientes.push([a0, mi, b0, mj]);
    if (mi + largo < a1 && mj + largo < b1) pendientes.push([mi + largo, a1, mj + largo, b1]);
  }
  return total;
}

/** Dos palabras son la misma si son iguales o, con 5 letras o más, se parecen en un 85 % («homeadas» / «horneadas»). */
export function parecida(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && (2 * letrasEnComun(a, b)) / (a.length + b.length) >= 0.85;
}

/** De 0 a 1: qué parte de las palabras del nombre más corto está en el otro. 0 si dicen tamaños distintos o comparten menos de dos palabras. */
export function puntaje(n1: unknown, n2: unknown): number {
  const a = palabras(n1), b = palabras(n2);
  if (!a.length || !b.length) return 0;
  const ta = tamanos(a), tb = tamanos(b);
  if (ta.size && tb.size && !mismosTamanos(ta, tb)) return 0; // dicen tamaños distintos: no es el mismo
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  const comunes = corto.filter((p) => largo.some((q) => parecida(p, q))).length;
  if (comunes < 2) return 0;
  return comunes / corto.length;
}

export type ArticuloNuevo = { codigo: string; nombre: string };
export type ProductoSinCodigo = { id: string; sku: string; nombre: string };
export type Vinculo<P extends ProductoSinCodigo = ProductoSinCodigo> = { producto: P; motivo: 'barra' | 'nombre'; puntaje: number };
export type Dudoso<P extends ProductoSinCodigo = ProductoSinCodigo> = { codigo: string; nombre: string; producto: P; puntaje: number };

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * nuevos: los artículos del local que NÚCLEO no tiene por código; sinCodigo: los
 * productos activos de NÚCLEO sin código del local; barrasDelLocal: código → barras de
 * la unidad; barrasDeNucleo: barra → id del producto.
 * Devuelve los seguros (código → producto) y los dudosos, que no se deciden solos.
 */
export function buscarVinculos<P extends ProductoSinCodigo>(
  nuevos: ArticuloNuevo[], sinCodigo: P[], barrasDelLocal: Map<string, Set<string>>, barrasDeNucleo: Map<string, string>,
  seguro = 0.8, duda = 0.5,
): { vincular: Map<string, Vinculo<P>>; dudosos: Dudoso<P>[] } {
  const porId = new Map(sinCodigo.map((p) => [p.id, p]));
  const propuestas: { nota: number; articulo: ArticuloNuevo; producto: P; motivo: 'barra' | 'nombre' }[] = [];
  for (const articulo of nuevos) {
    const porBarra = new Set<string>();
    for (const barra of barrasDelLocal.get(articulo.codigo) ?? []) {
      const dueno = barrasDeNucleo.get(barra);
      if (dueno && porId.has(dueno)) porBarra.add(dueno);
    }
    if (porBarra.size === 1) {
      propuestas.push({ nota: 2, articulo, producto: porId.get([...porBarra][0])!, motivo: 'barra' });
      continue;
    }
    const notas = sinCodigo.map((p) => ({ nota: puntaje(articulo.nombre, p.nombre), p })).sort((x, y) => y.nota - x.nota);
    if (!notas.length || notas[0].nota < duda) continue;
    const mejor = notas[0].nota;
    const segundo = notas[1]?.nota ?? 0;
    // seguro: se parece mucho y a uno solo (el segundo queda lejos)
    propuestas.push({ nota: mejor >= seguro && mejor - segundo >= 0.1 ? mejor : -mejor, articulo, producto: notas[0].p, motivo: 'nombre' });
  }
  const vincular = new Map<string, Vinculo<P>>();
  const dudosos: Dudoso<P>[] = [];
  const usados = new Set<string>();
  for (const { nota, articulo, producto, motivo } of [...propuestas].sort((x, y) => y.nota - x.nota)) {
    if (nota > 0 && !usados.has(producto.id)) {
      vincular.set(articulo.codigo, { producto, motivo, puntaje: r2(Math.min(nota, 1)) });
      usados.add(producto.id);
    } else {
      dudosos.push({ codigo: articulo.codigo, nombre: articulo.nombre, producto, puntaje: r2(Math.abs(nota)) });
    }
  }
  return { vincular, dudosos };
}
