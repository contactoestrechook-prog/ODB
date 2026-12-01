// RECIBIR Y CONCILIAR (Leandro, 1/12/2026: «que ingresen por foto o tienen que escanear uno por
// uno y poner las cantidades», «la mercaderia se suma al stock recien cuando administracion carga
// la factura» y «prepara bien la conciliacion»). Las cuentas, sin base: se prueban en
// recepcion.spec.ts. Nada de acá mueve stock.
import { mismoNumero } from '../compras/numero-comprobante';
import { numeroLeido } from '../compras/lectura-segura';

/** `porKilo`: el catálogo dice que se vende por peso, y entonces su stock se lleva en kilos. */
export type ProductoCorto = { sku: string; nombre: string; porKilo?: boolean };

/** Un renglón del papel, para que quien recibe diga cuánto llegó. Sin precios ni costos. */
export type RenglonPapel = {
  indice: number;
  /** lo que dice el papel, tal cual */
  texto: string;
  codigo: string | null;
  /** cuánto dice el papel, en lo que se cuenta; null si no se puede saber sin mirar */
  dice: number | null;
  /** por qué no se sabe, en palabras */
  duda: string | null;
  unidad: 'kg' | 'u.';
  /** reconocido con prueba: el código, o una compra anterior que confirmó una persona */
  producto: ProductoCorto | null;
  /** se parece, pero nadie lo confirmó: lo dice una persona («que se parezcan no es prueba») */
  parecido: ProductoCorto | null;
};

const CON_PRUEBA = ['codigo_proveedor', 'codigo_barras', 'alias', 'a_mano'];

const cantidad = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 });

/** Los renglones de una foto leída, listos para contar contra la mercadería. */
export function renglonesDelPapel(lectura: any): RenglonPapel[] {
  const items: any[] = Array.isArray(lectura?.items) ? lectura.items : [];
  const salida: RenglonPapel[] = [];
  items.forEach((i, indice) => {
    const leido = i?.interpretado ?? {};
    const texto = String(i?.descripcion ?? '').replace(/\s+/g, ' ').trim();
    // una rebaja no es mercadería, y lo que se devuelve no llega
    if (!texto || i?.esDescuento || i?.esDevolucion || leido.decision === 'descuento') return;

    const match = i?.match ?? null;
    const corto: ProductoCorto | null = match?.sku
      ? { sku: String(match.sku), nombre: String(match.nombre ?? match.sku), ...(match.vendidoPorPeso === true ? { porKilo: true } : {}) } : null;
    // «codigoConocido»: el código se leyó con una letra distinta y se corrigió; lo confirma una persona
    const probado = !!corto && !match.sugerido && !i?.codigoConocido
      && (CON_PRUEBA.includes(String(match.metodo)) || Number(match.registradoAsi) > 0);

    const porPeso = !!leido.porPeso;
    const bulto = numeroLeido(leido.unidadesPorBulto) ?? numeroLeido(i?.unidadesPorBulto) ?? 0;
    const delPapel = numeroLeido(i?.cantidad);
    let dice = numeroLeido(leido.cantidad) ?? delPapel;
    let duda: string | null = null;
    if (dice == null || !(dice > 0)) {
      dice = null;
      duda = 'No se lee la cantidad.';
    } else if (leido.decision === 'bulto_pendiente' || (leido.decision === 'incompleto' && bulto > 1 && !porPeso)) {
      // cajas o unidades: con la foto sola no se sabe, y el número equivocado se confirmaría con un toque
      const n = delPapel ?? dice;
      duda = `El papel dice ${cantidad(n)}: pueden ser ${cantidad(n)} unidades o ${cantidad(n)} bultos de ${cantidad(bulto)} (${cantidad(n * bulto)}).`;
      dice = null;
    }
    salida.push({
      indice, texto,
      codigo: String(i?.codigo ?? '').trim() || null,
      dice, duda, unidad: porPeso ? 'kg' : 'u.',
      producto: probado ? corto : null,
      parecido: probado ? null : corto,
    });
  });
  return salida;
}

// ---------- ¿es la misma entrega? ----------

export type Contenido = { productoId: string; cantidad: number }[];

/** Cuánto se parecen dos entregas: la menor de las dos partes que coincide (0 a 1). */
export function coincidencia(a: Contenido, b: Contenido): number {
  const de = (x: Contenido) => new Set(x.filter((i) => i.cantidad > 0).map((i) => i.productoId));
  const sa = de(a);
  const sb = de(b);
  if (!sa.size || !sb.size) return 0;
  const comunes = [...sa].filter((p) => sb.has(p)).length;
  return Math.min(comunes / sa.size, comunes / sb.size);
}

/** Menos de la mitad en común no alcanza ni para preguntar. */
export const MINIMO_PARECIDO = 0.5;

/** Una recepción del mismo proveedor y sucursal, de las últimas horas, que parece la misma. */
export function parecidaReciente<T extends { contenido: Contenido; sucursalId: string; creadoEn: string }>(
  nueva: { contenido: Contenido; sucursalId: string }, recientes: T[], ahora = Date.now(), horas = 48,
): T | null {
  return recientes
    .filter((r) => r.sucursalId === nueva.sucursalId && ahora - new Date(r.creadoEn).getTime() <= horas * 3600_000)
    .map((r) => ({ r, parecido: coincidencia(nueva.contenido, r.contenido) }))
    .filter((x) => x.parecido >= MINIMO_PARECIDO)
    .sort((x, y) => y.parecido - x.parecido)[0]?.r ?? null;
}

// ---------- el cruce ----------

export type LadoComprobante = { productoId: string; cantidad: number; precio: number | null; sku?: string | null; nombre?: string | null };
export type LadoRecibido = { productoId: string; cantidad: number; sku?: string | null; nombre?: string | null };
export type TipoDiferencia = 'igual' | 'falta' | 'no_llego' | 'sobra' | 'no_figura';
export type RenglonCruce = {
  productoId: string; sku: string | null; nombre: string;
  recibido: number; comprobante: number;
  /** recibido − comprobante: negativo = cobran más de lo que llegó */
  diferencia: number;
  precio: number | null;
  /** la plata de la diferencia, si hay precio */
  importe: number | null;
  tipo: TipoDiferencia;
};
export type Cruce = {
  renglones: RenglonCruce[];
  iguales: number;
  conDiferencia: number;
  /** lo que el comprobante cobra y no llegó */
  aReclamar: number;
  coincide: boolean;
};

const MARGEN = 0.0005;
// el «+ 0» saca el -0 que deja el redondeo
const redondo = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d + 0;

/** Lo que llegó (una o varias entregas) contra el comprobante, producto por producto. */
export function cruzar(recibido: LadoRecibido[], comprobante: LadoComprobante[]): Cruce {
  const filas = new Map<string, { sku: string | null; nombre: string; recibido: number; comprobante: number; plata: number; conPrecio: number }>();
  const fila = (id: string, x: { sku?: string | null; nombre?: string | null }) => {
    const f = filas.get(id) ?? { sku: null, nombre: '', recibido: 0, comprobante: 0, plata: 0, conPrecio: 0 };
    f.sku ??= x.sku ?? null;
    f.nombre ||= x.nombre ?? '';
    filas.set(id, f);
    return f;
  };
  for (const r of recibido) fila(r.productoId, r).recibido += Number(r.cantidad) || 0;
  for (const c of comprobante) {
    const f = fila(c.productoId, c);
    const n = Number(c.cantidad) || 0;
    f.comprobante += n;
    // dos renglones del mismo producto a distinto precio: vale el promedio de lo que se paga
    if (c.precio != null && Number(c.precio) > 0) { f.plata += n * Number(c.precio); f.conPrecio += n; }
  }
  const orden: Record<TipoDiferencia, number> = { no_llego: 0, falta: 1, no_figura: 2, sobra: 3, igual: 4 };
  const renglones = [...filas.entries()].map(([productoId, f]): RenglonCruce => {
    const diferencia = redondo(f.recibido - f.comprobante);
    const precio = f.conPrecio > 0 ? f.plata / f.conPrecio : null;
    const tipo: TipoDiferencia = Math.abs(diferencia) <= MARGEN ? 'igual'
      : f.recibido <= MARGEN ? 'no_llego'
        : f.comprobante <= MARGEN ? 'no_figura'
          : diferencia < 0 ? 'falta' : 'sobra';
    return {
      productoId, sku: f.sku, nombre: f.nombre || 'Producto', recibido: redondo(f.recibido), comprobante: redondo(f.comprobante), diferencia,
      precio: precio == null ? null : redondo(precio, 2),
      importe: precio == null || tipo === 'igual' ? null : redondo(diferencia * precio, 2),
      tipo,
    };
  }).sort((a, b) => orden[a.tipo] - orden[b.tipo] || Math.abs(b.importe ?? 0) - Math.abs(a.importe ?? 0) || a.nombre.localeCompare(b.nombre, 'es'));
  const conDiferencia = renglones.filter((r) => r.tipo !== 'igual').length;
  return {
    renglones,
    iguales: renglones.length - conDiferencia,
    conDiferencia,
    aReclamar: redondo(-renglones.filter((r) => r.diferencia < 0).reduce((s, r) => s + (r.importe ?? 0), 0), 2),
    coincide: renglones.length > 0 && conDiferencia === 0,
  };
}

// ---------- qué comprobante es el de cada recepción ----------

/** Una factura con mercadería. */
export type Comprobante = {
  id: string;
  proveedorId: string;
  sucursalId: string | null;
  numeros: string[];
  archivoUrl: string | null;
  creadoEn: string;
  /** el remito con el que entró al stock */
  remitoId?: string | null;
  contenido: LadoComprobante[];
};
export type RecepcionParaCruzar = {
  id: string; proveedorId: string; sucursalId: string; numero: string; archivoUrl: string | null; creadoEn: string;
  contenido: LadoRecibido[];
};

/**
 * LA PRUEBA de que son el mismo comprobante: el mismo número o la misma foto. Con eso se cruzan
 * solos. Que los productos se parezcan NO es prueba: se propone y lo confirma una persona.
 */
export function pruebaDeCruce(r: RecepcionParaCruzar, c: Comprobante): 'numero' | 'foto' | null {
  if (r.proveedorId !== c.proveedorId || (c.sucursalId && r.sucursalId !== c.sucursalId)) return null;
  if (r.archivoUrl && c.archivoUrl && r.archivoUrl === c.archivoUrl) return 'foto';
  return c.numeros.some((n) => mismoNumero(n, r.numero)) ? 'numero' : null;
}

/**
 * Un ingreso viejo, que sumó al recibir, y una factura que volvió a sumar lo mismo. El caso del
 * 1/12/2026: el «16370» entró dos veces por Recepción y otra con la factura «0005-00016370».
 * Todo lo del ingreso está en la factura con la misma cantidad. Es un AVISO para una persona:
 * nunca se deshace solo (dos compras iguales también existen).
 */
export function facturasQueVolvieronASumar(
  ingreso: { proveedorId: string; sucursalId: string | null; creadoEn: string; contenido: LadoRecibido[] }, comprobantes: Comprobante[],
): Comprobante[] {
  const propio = ingreso.contenido.filter((i) => Number(i.cantidad) > 0);
  if (!propio.length) return [];
  const cuando = new Date(ingreso.creadoEn).getTime();
  return comprobantes.filter((c) => {
    if (c.proveedorId !== ingreso.proveedorId || (c.sucursalId && ingreso.sucursalId && c.sucursalId !== ingreso.sucursalId)) return false;
    const dias = (new Date(c.creadoEn).getTime() - cuando) / 86400_000;
    if (dias < -3 || dias > 20) return false;
    const cruce = new Map(cruzar(propio, c.contenido).renglones.map((r) => [r.productoId, r]));
    return propio.every((i) => cruce.get(i.productoId)?.tipo === 'igual');
  });
}

export type Propuesta = { comprobante: Comprobante; parecido: number; cruce: Cruce };

/** Los comprobantes que pueden ser el de esta recepción, del más parecido al menos. Hasta 3. */
export function proponer(r: RecepcionParaCruzar, comprobantes: Comprobante[], dias = 45): Propuesta[] {
  const cuando = new Date(r.creadoEn).getTime();
  return comprobantes
    .filter((c) => c.proveedorId === r.proveedorId && (!c.sucursalId || c.sucursalId === r.sucursalId))
    // la factura suele venir con la mercadería o después; un poco antes también pasa
    .filter((c) => { const d = (new Date(c.creadoEn).getTime() - cuando) / 86400_000; return d >= -7 && d <= dias; })
    .map((comprobante) => ({ comprobante, parecido: coincidencia(r.contenido, comprobante.contenido), cruce: cruzar(r.contenido, comprobante.contenido) }))
    .filter((p) => p.parecido >= MINIMO_PARECIDO)
    .sort((a, b) => b.parecido - a.parecido || a.cruce.conDiferencia - b.cruce.conDiferencia
      || Math.abs(new Date(a.comprobante.creadoEn).getTime() - cuando) - Math.abs(new Date(b.comprobante.creadoEn).getTime() - cuando))
    .slice(0, 3);
}

/**
 * Si algo llegó y todavía no se sabe qué producto es, lo que «falta» puede ser eso: no se
 * puede decir cuánta plata reclamar.
 */
export const sinReclamar = (c: Cruce, sinResolver: number): Cruce => (sinResolver > 0 ? { ...c, aReclamar: 0 } : c);

/** El reclamo listo para copiar: qué cobraron y no llegó, un producto por renglón. */
export function textoDelReclamo(proveedor: string, comprobante: string, cruce: Cruce): string {
  const faltan = cruce.renglones.filter((r) => r.diferencia < 0);
  if (!faltan.length) return '';
  return [
    `Hola, ¿cómo están? Les escribimos de ODB por el comprobante ${comprobante} de ${proveedor}.`,
    'Al recibir la mercadería faltó:',
    ...faltan.map((r) => `- ${r.nombre}: cobraron ${cantidad(r.comprobante)} y llegaron ${cantidad(r.recibido)} (faltan ${cantidad(-r.diferencia)})`),
    '¿Nos mandan la nota de crédito? Gracias.',
  ].join('\n');
}
