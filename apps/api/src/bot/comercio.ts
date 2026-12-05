import { BadRequestException } from '@nestjs/common';

export type ItemComercial = { sku: string; cantidad: number };
export const pesos = (n: number) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
export const centavos = (n: number) => Math.round(n * 100);

export function agruparItems(items: ItemComercial[]): ItemComercial[] {
  if (!Array.isArray(items) || !items.length) throw new BadRequestException('No hay renglones para cotizar');
  const porSku = new Map<string, number>();
  for (const item of items) {
    const sku = String(item.sku ?? '').trim();
    const cantidad = Number(item.cantidad);
    if (!sku || !Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 10000) throw new BadRequestException('Cada renglón necesita SKU y cantidad positiva finita');
    porSku.set(sku, Math.round(((porSku.get(sku) ?? 0) + cantidad) * 1000) / 1000);
  }
  return [...porSku].map(([sku, cantidad]) => ({ sku, cantidad }));
}

export function confirmacionInequivoca(texto: string): boolean {
  const t = String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  // Una modificación o negación requiere otro resumen; no excepciones por la palabra confirmo.
  if (/\b(no|para|espera|todavia|despues|pero|cambia\w*|agrega\w*|saca\w*|quita\w*|mejor|otra?\w*|en vez|cancel\w*)\b/.test(t)) return false;
  // EL «SI» CONDICIONAL NO ES UN SÍ (5/10/2026): «Si queres pásame el total y a
  // donde puedo hacerte l transferencia» (Pablo) daba true; con un «¿Lo
  // confirmo?» a la vista, creaba el pedido sin modelo. Espejo en la RPC
  // confirmar_cotizacion_bot (db/migracion-bot-pedido-comprobante.sql).
  // Solo lo que de verdad es condicional (5/10/2026, revisión): «si querés…»,
  // «si podés…», «si tenés…», «si hay…», «si me pasás…», «si te parece…».
  // «Si es correcto», «Si te confirmo» o «Si son esos» son síes sin tilde.
  if (/^si\s+(?:qui?er\w*|quisier\w*|p(?:o|ue)d\w*|t(?:e|ie)n(?:es|e|en|emos)\b|hay|sale\w*|necesit\w*|prefer\w*|fuera|era|vos|usted|me\s+(?:pas\w*|mand\w*|dec\w*|das|dej\w*)|te\s+(?:parece|sirve|queda|va|viene|conviene))\b/.test(t)) return false;
  return /^(?:si|dale|ok(?:ey)?|listo|confirmo|confirmalo|confirmame|de acuerdo|hacelo|armalo|cerralo|perfecto)(?:\b|[,.!\s])/.test(t);
}

export function cantidadesIndividuales(texto: string): number[] {
  return [...texto.matchAll(/(?<![\d.,])\b(\d+(?:[.,]\d+)?)\s*(?:botellas?|unidades?|latas?)\b/gi)].map(m => Number(m[1].replace(',', '.')));
}

export function presentacionProducto(p: { nombre?: string; unidades_pack?: number | null; vendido_por_peso?: boolean }) {
  const pack = Number(p.unidades_pack ?? 1);
  // «x 355c» es 355 cc, no un pack de 355 (5/12/2026: la Corona x 355c salía «contenido NO verificado» y
  // el bot no convertía «3 pack corona» en porrones). Con 3 o 4 cifras: «x 12c» siguen siendo 12 cápsulas.
  const nombre = String(p.nombre ?? '').replace(/(\d{3,4})\s*c\b/gi, '$1cc');
  const ambiguo = !(Number.isInteger(pack) && pack > 0) || (pack === 1 && /\b(?:pack|caja|bulto|kit)\b|\bx\s*(?:[2-9]|[1-9]\d+)(?![\d.,]|\s*(?:ml|cc|l|lt|lts|litros?|kg|gr|g)\b)/i.test(nombre));
  return {
    presentacion: ambiguo ? 'requiere_verificacion' : 'catalogada',
    unidadesPorVenta: ambiguo || p.vendido_por_peso ? null : pack,
    vendidoPorPeso: p.vendido_por_peso === true,
    unidad: p.vendido_por_peso ? 'Precio y stock por kilogramo; admite cantidades decimales.' : ambiguo
      ? 'Precio y stock por unidad de venta del SKU. Contenido NO verificado: consultar al local antes de convertir cantidades individuales o afirmar que se vende suelto.'
      : pack > 1 ? `pack de ${pack}: precio y stock por pack` : 'Precio y stock por unidad de venta del SKU; no autoriza abrir envases.',
  };
}

/**
 * UN PACK ES COMO VIENE DEL PROVEEDOR (Leandro, 5/12/2026: «Como viene en el proveedor todo»).
 * De cómo lo factura el proveedor (proveedor_articulos: la descripción y las unidades por bulto),
 * cuántas unidades trae un pack y cuántas la caja:
 *   1) cajas de packs: «STELLA ARTOIS 4X6 473» → pack 6, caja 24 · «CORONA 0.0 6X4 330CC» → pack 4;
 *   2) cantidad × medida: «BARON B 6x75cl», «APEROL 6X750», «SAINT FELICIEN 4X1,5 LTS» → pack 6, 6, 4
 *      («BIRRA MORETTI 24 * 330 CC» → caja 24);
 *   3) el pack solo: «CC PET 1.75X8», «SP ZERO 1.75LX8», «VILLAVICENCIO PET SG 500 X12» → 8, 8, 12
 *      («MILLER LN 330 X24» → caja 24: más de 12 sin packs adentro es la caja, y el pack sale de la
 *      regla de la cerveza, 6);
 *   4) sin nada de eso, las unidades por bulto si son hasta 12 («KAIKEN ULTRA MALBEC», 6). Más de 12
 *      sin decir cómo vienen (un vino «18», «36») es lo que se compró, no la caja: nada.
 */
const PACK_MAXIMO = 12;
const CAJA_MAXIMA = 48;
const UNIDAD = '(?:cc|ml|cl|l|lt|lts|litros?|kg|kgs|gr?|grs|cm3)';
const esMedida = (resto: string) => new RegExp(`^\\s*${UNIDAD}\\b`).test(resto);
const deUnaCantidad = (n: number) => (n <= PACK_MAXIMO ? { pack: n } : n <= CAJA_MAXIMA ? { caja: n } : null);
export function packDelProveedor(descripcion: string | null | undefined, unidadesPorBulto: unknown): { pack?: number; caja?: number } | null {
  const bulto = Number(unidadesPorBulto);
  const d = String(descripcion ?? '').toLowerCase();
  const despues = (m: RegExpMatchArray) => d.slice((m.index ?? 0) + m[0].length);
  // 1) «4X6», «6X4», «4x4 710cc», «3X2X750»: cajas de packs; el pack es el segundo número
  for (const m of d.matchAll(/(?<![\d.,])(\d{1,2})\s*[x*]\s*(\d{1,2})(?![\d.,])/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 1 && b > 1 && b <= PACK_MAXIMO && !esMedida(despues(m))) return { pack: b, caja: a * b };
  }
  // 2) «6x75cl», «6X750», «4X1,5 LTS», «24 * 330 CC»: tantas botellas de esa medida
  for (const m of d.matchAll(/(?<![\d.,])(\d{1,2})\s*[x*]\s*(\d+(?:[.,]\d+)?)/g)) {
    const n = Number(m[1]);
    const medida = m[2];
    const esUnaMedida = medida.length >= 3 || /[.,]/.test(medida) || Number(medida) >= 70 || esMedida(despues(m));
    if (n > 1 && esUnaMedida) { const r = deUnaCantidad(n); if (r) return r; }
  }
  // 3) «X8», «x 12», «1.75X8», «1.75LX8», «600MLX6»: el pack; «X24», la caja
  const conUnidad = new RegExp(`(?:(?<![a-zñ])|(?<=\\d${UNIDAD}))x\\s*(\\d{1,2})(?![\\d.,])`, 'g');
  for (const m of d.matchAll(conUnidad)) {
    const n = Number(m[1]);
    if (n > 1 && !esMedida(despues(m))) {
      if (n > PACK_MAXIMO) { const r = deUnaCantidad(n); if (r) return r; continue; }
      return { pack: n, ...(Number.isInteger(bulto) && bulto > n && bulto % n === 0 && bulto <= CAJA_MAXIMA ? { caja: bulto } : {}) };
    }
  }
  // 4) las unidades por bulto, si son hasta 12
  return Number.isInteger(bulto) && bulto > 1 && bulto <= PACK_MAXIMO ? { pack: bulto } : null;
}

/** Las bebidas: ahí «pack», «fardo» y «caja» son como vienen del proveedor (en almacén, el bulto no es lo que el cliente llama pack). */
export const ES_BEBIDA = /gaseosa|agua|cerveza|jugo|energizante|vino|espumante|champa|aperitivo|sidra|soda|sif[oó]n|isot[oó]nic|tequila|vodka|whisk|\bgin\b|fernet|licor|\bron\b|bebida/i;

const CAMPOS_PRECIO = /^(precio|precioUnitario|precioLista|precio_final|precio_lista|subtotal|total|monto|precioEfectivo|subtotalEfectivo|totalEfectivo)$/;
export function importesDeHerramienta(value: unknown): number[] {
  const out: number[] = [];
  function visitar(x: any) {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (CAMPOS_PRECIO.test(k) && typeof v === 'number' && Number.isFinite(v)) out.push(centavos(v));
      else if (typeof v === 'object') visitar(v);
    }
  }
  visitar(value); return out;
}
export function importesDelTexto(texto: string): number[] {
  return [...texto.matchAll(/\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/g)]
    .map(m => centavos(Number(m[1].replace(/\./g, '').replace(',', '.'))));
}
export function idWhatsappCorto(id: unknown): string {
  const t = String(id ?? '').trim();
  return t.split('_').pop() ?? t;
}
