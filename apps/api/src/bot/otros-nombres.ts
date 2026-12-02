// ============================================================
// CÓMO LE DICE LA GENTE Y CÓMO ESTÁ EN EL CATÁLOGO (1/12/2026)
//
// QUESO DE MÁQUINA = QUESO DANBO. Un cliente pidió «queso de máquina 200 gr» y el
// bot anotó Queso Cremoso Punta del Agua. Contestó «el queso cremoso no, el queso
// de máquina quiero» y el bot lo volvió a anotar («es el cremoso de barra»). En
// otra charla, «200 queso maquina» también fue cremoso; en una tercera, con la
// marca («queso de maquina sancor»), salió bien: Danbo.
//
// Por qué: ningún Danbo dice «máquina». La búsqueda toma «maquina» como
// «esquinas» mal escrito (Queso 4 esquinas) y, con un solo resultado, suma toda
// la categoría quesos: el por defecto es el más vendido, el Cremoso Punta del
// Agua. Con el nombre solo en la ficha no alcanza: «queso de máquina punta del
// agua» empata entre el Cremoso y el Danbo, y vuelve a ganar el más vendido.
//
// Son tres redes: la regla en el prompt, la búsqueda (comoEstaEnElCatalogo, más
// un aviso si el cliente lo pidió y el modelo buscó «queso» a secas) y la
// cotización (avisoDeQuesoDeMaquina). Ninguna frena un pedido: el 22/9/2026 un
// control así de estricto dejó al bot dos semanas sin vender (desvio.ts).
// ============================================================

const norm = (t: unknown) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// si nombra otro tipo, vale lo que nombró. El cremoso no está: «queso cremoso de
// máquina» lo dijo el mismo cliente que venía de rechazar el cremoso
const TIPOS = '(?:t[iy]bo|gouda|pategras|fontina|mar del plata|port[ -]?salu[dt]|holanda|edam|cheddar|mu[zs]+arel+a|mozzarel+a|provolone|provoleta|gruyere|emmental|sardo|reggian\\w*|parmesano|azul|roquefort|brie|camembert|gorgonzola)';
const OTRO_TIPO = new RegExp(`\\b${TIPOS}\\b`);
const SIGUE_OTRO_TIPO = new RegExp(`^\\s+(?:tipo\\s+)?${TIPOS}\\b`);

// «queso de máquina», «queso maquina», «queso sancor de máquina». No: «queso y una
// máquina de afeitar»
const QUESO_DE_MAQUINA = /\bquesos?\s+(?:(?!(?:y|e|o|mas|con|un|unas?|otra)\s)[a-z]+\s+){0,5}?maquinas?\b(?!\s+(?:de|para)\s+(?:afeitar|cafe|soda|cortar|coser|depilar|lavar|hacer))/g;

const ES_DANBO = /\bda[nm]bo\b/;
const esCremoso = (nombre: unknown) => /\bquesos?\b/.test(norm(nombre)) && /\bcremosos?\b/.test(norm(nombre));

/** ¿Pide queso de máquina (sin nombrar otro tipo)? */
export function pideQuesoDeMaquina(texto: unknown): boolean {
  const t = norm(texto);
  return [...t.matchAll(QUESO_DE_MAQUINA)].some((m) => !OTRO_TIPO.test(m[0]) && !SIGUE_OTRO_TIPO.test(t.slice(m.index + m[0].length)));
}

/**
 * La búsqueda con el nombre del catálogo: «queso de máquina punta del agua» →
 * «queso danbo punta del agua». «Dambo», con m, también es Danbo, salvo las fetas
 * Adler, que están cargadas así. Lo demás queda igual.
 */
export function comoEstaEnElCatalogo(busqueda: string): string {
  const t = norm(busqueda);
  if (pideQuesoDeMaquina(t) && !OTRO_TIPO.test(t)) {
    const resto = t
      .replace(/\b(?:(?:de|en|a|para)\s+(?:la\s+)?)?maquinas?\b/g, ' ')
      .replace(/\b(?:(?:de|en)\s+)?barras?\b|\bquesos?\b|\bcremosos?\b|\bda[nm]bo\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `queso danbo ${resto}`.trim();
  }
  if (/\bdambo\b/.test(t) && !/\b(?:adler|fetas?)\b/.test(t)) return t.replace(/\bdambo\b/g, 'danbo');
  return busqueda;
}

/** Va en el resultado de buscar_productos cuando el cliente pidió queso de máquina. */
export const AVISO_QUESO_DE_MAQUINA =
  'El cliente pidió «queso de máquina»: es el queso DANBO, nunca el cremoso. Para ese renglón buscá «queso danbo» con la marca que haya dicho («queso danbo punta del agua») y anotá un Danbo. ' +
  'Si después eligió otro queso, respetá lo último que dijo. Vale solo para ese renglón: los demás quesos van como los pidió.';

/** El aviso para esta búsqueda: buscó queso de máquina, o buscó un queso y el cliente lo había pedido así. */
export function avisoDeLaBusqueda(busqueda: string, dichos: string[]): string | null {
  const t = norm(busqueda);
  if (OTRO_TIPO.test(t)) return null;
  if (pideQuesoDeMaquina(t)) return AVISO_QUESO_DE_MAQUINA;
  return /\b(?:quesos?|cremosos?|maquinas?|punta del? agua)\b/.test(t) && (dichos ?? []).some(pideQuesoDeMaquina) ? AVISO_QUESO_DE_MAQUINA : null;
}

/**
 * Con el aviso, un cremoso no va por defecto: buscando «queso» a secas era el
 * más vendido, y la regla 1a del prompt manda anotar el por defecto. Si buscó
 * «cremoso», es lo que pidió.
 */
export function noVaPorDefecto(nombre: unknown, busqueda: string, aviso: string | null): boolean {
  return !!aviso && esCremoso(nombre) && !/\bcremosos?\b/.test(norm(busqueda));
}

/** Al cotizar: pidió queso de máquina, va un cremoso y no hay ningún Danbo. */
export function avisoDeQuesoDeMaquina(renglones: { nombre?: string; error?: string }[], dichos: string[]): string | null {
  if (!(dichos ?? []).some(pideQuesoDeMaquina)) return null;
  const van = (renglones ?? []).filter((r) => r && !r.error);
  if (van.some((r) => ES_DANBO.test(norm(r.nombre)))) return null;
  const cremoso = van.find((r) => esCremoso(r.nombre));
  if (!cremoso) return null;
  return `OJO: el cliente pidió «queso de máquina», que es queso DANBO, y en este pedido va ${cremoso.nombre} y ningún Danbo. ` +
    'Si lo pusiste por el queso de máquina, buscá «queso danbo» con la marca que haya dicho, cambialo y volvé a cotizar antes de contestar. ' +
    'Si además pidió cremoso, dejalo y sumá el Danbo. Si después eligió el cremoso en lugar del de máquina, dejalo así.';
}
