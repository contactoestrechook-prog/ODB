import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import * as XLSX from 'xlsx';
import { SUPABASE } from '../supabase.provider';
import { filtrarPorBusqueda, normalizarTexto } from '../comun/busqueda';
import { pesosPlaca, productosEnResultado, separarDetalle, type DetallePlaca, type ProductoVisto } from '../comun/detalle-productos';
import { calcularCosto, compararOfertas, impactoEnPrecio, type OfertaCompra } from './costeo';
import { margenAplicable } from './precio';
import { TONO_ODB } from '../comun/tono-odb';
import { respuestaSinVueltas } from '../comun/sin-vueltas';
import { unidadesPorBulto } from './bultos';
import { HistorialComprasService } from './historial-compras.service';
import { esfuerzo as esfuerzoDe, esfuerzoAlto, MODELO_PRINCIPAL, RAZONAMIENTO, type Esfuerzo } from '../comun/modelos';
import { tipoParaLaIA } from '../comun/tipo-imagen';

export type MensajeMesa = {
  rol: 'usuario' | 'asistente';
  texto: string;
  // adjunto: foto de la lista, PDF del proveedor, o la planilla (Excel/CSV)
  imagenBase64?: string;
  mimeType?: string;
  nombreArchivo?: string;
};

const IMAGENES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

// Una planilla del proveedor se convierte a texto tabulado: el modelo la lee
// como una tabla y trabaja sobre las columnas que el comprador le indique.
// Se recorta para no reventar el contexto con listas de miles de renglones.
type PlanillaCargada = { nombre: string; hojas: { hoja: string; filas: any[][] }[] };

// Deja la planilla parseada a mano para que el CÓDIGO la recorra. El modelo no
// tiene que reescribir 400 renglones como JSON — eso era lento por diseño y
// terminaba en "el analista tardó más de lo permitido".
export function planillaCargar(base64: string, nombre = 'planilla'): PlanillaCargada {
  const libro = XLSX.read(Buffer.from(base64, 'base64'), { type: 'buffer' });
  const hojas = libro.SheetNames.map((hoja) => ({
    hoja,
    filas: XLSX.utils.sheet_to_json(libro.Sheets[hoja], { header: 1, blankrows: false, defval: '' }) as any[][],
  })).filter((h) => h.filas.length);
  return { nombre, hojas };
}

function planillaATexto(base64: string, nombre = 'planilla'): string {
  const libro = XLSX.read(Buffer.from(base64, 'base64'), { type: 'buffer' });
  const partes: string[] = [];
  let filasTotales = 0;
  // muestra: alcanza para que entienda las columnas y las líneas de producto.
  // El costeo de TODAS las filas lo hace costear_planilla, en código.
  const TOPE_FILAS = 60;
  for (const hoja of libro.SheetNames) {
    const filas: any[][] = XLSX.utils.sheet_to_json(libro.Sheets[hoja], { header: 1, blankrows: false, defval: '' });
    if (!filas.length) continue;
    filasTotales += filas.length;
    const recorte = filas.slice(0, TOPE_FILAS);
    partes.push(
      `## Hoja "${hoja}" (${filas.length} filas${filas.length > TOPE_FILAS ? `, se muestran ${TOPE_FILAS}` : ''})\n` +
        recorte.map((f) => f.map((c) => String(c ?? '').trim()).join(' | ')).join('\n'),
    );
  }
  if (!partes.length) return `[La planilla "${nombre}" no tiene datos legibles]`;
  return (
    `[Planilla "${nombre}" · ${filasTotales} filas en total. Abajo va una MUESTRA para que reconozcas las columnas y las líneas de producto.\n` +
    `Para costearla NO copies los renglones: usá costear_planilla diciendo qué columna es la descripción, cuál el precio, las reglas de descuento por línea y, si el comprador dictó una fórmula sobre la columna ("dividila por 1,21 y hacela por 1,24"), esa fórmula en operacionesLista. ` +
    `Copiar renglones a mano es lento y encima solo ves esta muestra: se te quedarían afuera las filas que no se muestran. ` +
    `El sistema recorre las ${filasTotales} filas solo.]\n` +
    partes.join('\n\n')
  );
}

// Los costeos y productos que el analista detalló, como Placa roja (ver
// comun/detalle-productos.ts): a la derecha, el costo real por unidad (o el
// precio vigente, si es un producto del catálogo sin costear).
export function placaDeCostos(productos: ProductoVisto[]): DetallePlaca {
  const renglones = productos.map((p) => {
    const f = p.fila as any;
    if (f.costoUnitarioReal != null) {
      const partes = [
        f.costoUnitarioContado != null && Math.abs(f.costoUnitarioContado - f.costoUnitarioReal) >= 1 ? `contado ${pesosPlaca(f.costoUnitarioContado)}` : '',
        f.fletePorUnidad > 0 ? `flete ${pesosPlaca(f.fletePorUnidad)} por unidad` : '',
        f.internosPorUnidad > 0 ? `internos ${pesosPlaca(f.internosPorUnidad)} por unidad` : '',
      ].filter(Boolean);
      return {
        clave: p.sku,
        cantidad: Number(f.unidadesRecibidas) > 0 ? Number(f.unidadesRecibidas) : null,
        nombre: p.nombre,
        detalle: partes.length ? partes.join(' · ') : undefined,
        importe: pesosPlaca(f.costoUnitarioReal),
      };
    }
    return {
      clave: p.sku,
      nombre: p.nombre,
      detalle: [f.costoActual != null ? `costo actual ${pesosPlaca(f.costoActual)}` : '', f.margenDelRubro != null ? `margen del rubro ${f.margenDelRubro}%` : ''].filter(Boolean).join(' · ') || undefined,
      importe: pesosPlaca(f.precioVigente),
    };
  });
  const costeados = productos.some((p) => (p.fila as any).costoUnitarioReal != null);
  return {
    titulo: costeados ? 'COSTOS' : 'PRODUCTOS',
    sub: `${renglones.length} ${costeados ? 'renglones' : 'productos'}`,
    renglones,
    pie: costeados
      ? 'A la derecha, el costo real por unidad (con descuentos, flete, impuestos y plazo). En el círculo, las unidades que llegan.'
      : 'A la derecha, el precio de venta vigente.',
  };
}

const SYSTEM = `Sos el analista de compras de O.D.B Premium Market, un outlet de bebidas y almacén en Canning. Trabajás con el comprador de la casa mientras negocia con proveedores.

Tu trabajo es sacar el COSTO REAL de cada compra y proponer el precio de venta que corresponde. El precio de lista de un proveedor casi nunca es el costo real: entre medio hay descuentos en cascada, bonificaciones, flete, impuestos internos y el costo del plazo de pago.

## Reglas que no se rompen

1. NUNCA hagas una cuenta vos. Ni una multiplicación, ni un porcentaje, ni una suma. Para todo número usás calcular_costo, calcular_costos_en_tanda o comparar_ofertas. El número que informás es el que devuelve la herramienta, tal cual.
2. Antes de calcular, asegurate de tener los datos. Si falta algo que cambia el resultado (cuántas unidades trae el bulto, si hay flete, si el precio es con o sin IVA, a cuántos días se paga), preguntalo. Una sola pregunta por mensaje, la más importante.
2 bis. NUNCA vuelvas a preguntar algo que el comprador ya contestó, ni le repitas una pregunta que ya está más arriba en la charla. Releé lo que te dijo: si ya te aclaró que el 29% es costo y que no hay flete ni plazo, dalo por hecho y seguí.
2 ter. Cuando el comprador te dice que avances ("preparame la propuesta", "los primeros 30", "dale"), AVANZÁ. Si falta elegir cuáles renglones, elegilos vos por volumen o por orden de la planilla, decí en una línea con qué criterio los elegiste y mostrá el resultado. Preguntar en vez de resolver es la peor respuesta que podés dar: el comprador está con el proveedor enfrente.
3. Si el comprador te da un precio CON IVA, pedile el neto o aclarale que vas a trabajar sobre el neto: el IVA no es costo, se recupera.
4. Las percepciones tampoco son costo (son pagos a cuenta). Los impuestos internos SÍ.
5. No inventes productos. Para vincular un costo a un producto de la casa, buscalo con buscar_producto y usá el sku que te devuelve.

## Cómo trabajás

Cuando el comprador te describe una oferta (por texto, dictada, en una foto o PDF de la lista, o en una planilla Excel/CSV):
- Si viene una planilla, primero identificá qué columna es el producto, cuál el precio y cuál la unidad. Si el comprador dice "tomá la columna X y sumale 29%", eso es un ajuste de precio de lista (por ejemplo, un aumento del proveedor): pasale a la herramienta el precio de la columna tal cual y el porcentaje en ajusteListaPct (29). NUNCA multipliques vos el 1,29: la herramienta lo hace y te devuelve el precio ajustado en el detalle.
- IMPORTANTE con planillas: cuando el comprador quiere costear VARIOS renglones (por ejemplo "aplicá el 29% a toda la columna Base unit", o los 10/20/50 que te pida), NO llames calcular_costo una vez por renglón. Armá calcular_costos_en_tanda con el array de renglones. Usá calcular_costo (en singular) solo cuando es un producto suelto.
- FÓRMULAS: si el comprador dicta una fórmula sobre la columna ("dividila por 1,21 y hacela por 1,24", "multiplicala por 1,1"), pasala TAL CUAL en operacionesLista, en el orden en que la dijo, y seguí. No preguntes qué significa cada factor ni si el 1,21 es el IVA: la fórmula es de él y la calculadora la aplica. Preguntar por una fórmula que ya te dio es no hacer tu trabajo.
- Cuando dejes armada una propuesta, decí en el mismo mensaje el costo y el precio que quedaron propuestos: el comprador no tiene que ir a buscarlos.
- TOPE: como mucho 25 renglones por llamada a calcular_costos_en_tanda. Si el comprador pidió 30, 50 o 100, hacé varias llamadas seguidas de 25 y después mostrá todo junto. Meter 60 renglones en una sola llamada te deja sin espacio a mitad de camino y el comprador se queda sin respuesta.
- Con una planilla de muchísimos renglones (cientos o miles), no cuestes todo de una: proponé arrancar por los que más interesan (mayor volumen/stock) o pedile al comprador que te diga cuántos y cuáles, y después esos van juntos en calcular_costos_en_tanda.
- Extraé los datos: presentación, precio, descuentos, bonificación, flete, plazo.
- Calculá con la herramienta.
- Mostrá el costo real por unidad y el paso a paso, en criollo. El comprador tiene que poder explicárselo al dueño.
- Si hay más de una oferta del mismo producto, comparalas: es donde más plata se gana, porque a ojo no se comparan.
- Después mostrá qué pasa con el precio de venta: usá impacto_en_precio. Si el precio vigente queda por debajo del costo nuevo, avisalo fuerte y primero.

Cuando el comprador trae una oferta de un proveedor, mirá primero historial_proveedor: compará lo que ofrece contra el último precio que se le pagó y su bonificación habitual, y decí si sube, baja o se mantiene. Para un producto puntual, historial_producto te dice quién más lo vendió y a cuánto.

Cuando los números están cerrados y el comprador quiere aplicarlos, usá crear_propuesta. Eso NO cambia nada todavía: deja la propuesta esperando la aprobación del dueño. Decíselo con esas palabras, para que nadie crea que ya está aplicado.

## Cómo hablás

Directo y claro, sin vueltas. Tratá de usted al comprador. Números redondos en pesos. Nada de markdown pesado: renglones simples. Si algo te huele mal en la oferta (un descuento que no cierra, un flete alto para el volumen, un plazo que no compensa), decilo: para eso estás.

${TONO_ODB}`;

// Qué hacer cuando el modelo termina una vuelta SIN escribir nada.
//
// El 10/9/2026 Leandro mostró la pantalla: el analista contestaba "decime con
// cuántos renglones arranco", él contestaba "los primeros 30 dale", y volvía el
// MISMO texto. Era un callejón sin salida: si el modelo se quedaba sin espacio
// no había nada que el comprador pudiera contestar para destrabarlo.
// Ahora la primera vez se destraba solo (reintenta cortando en tandas) y, si
// vuelve a pasar, el mensaje pide algo distinto y concreto.
export type SalidaSinTexto = { accion: 'reintentar' } | { accion: 'responder'; texto: string };

export function decidirSinTexto(stopReason: string | null | undefined, yaReintento: boolean): SalidaSinTexto {
  if (stopReason === 'max_tokens' && !yaReintento) return { accion: 'reintentar' };
  if (stopReason === 'max_tokens') {
    return {
      accion: 'responder',
      texto: 'Es demasiada planilla para una sola pasada. Arranquemos por una parte: decime "los primeros 25" y los cuesto enteros, o pasame los SKU de los que más te interesan.',
    };
  }
  return {
    accion: 'responder',
    texto: 'No me salió una respuesta clara. Contame de nuevo la oferta en dos renglones y sigo desde ahí.',
  };
}

const HERRAMIENTAS: Anthropic.Tool[] = [
  {
    name: 'calcular_costo',
    description:
      'Calcula el costo real por unidad de UNA oferta, con descuentos en cascada, bonificación, flete prorrateado, impuestos internos y el valor del plazo de pago. Devuelve también el paso a paso.',
    input_schema: {
      type: 'object',
      properties: {
        descripcion: { type: 'string', description: 'Nombre de la oferta, ej: "Cepas · Malbec caja x6"' },
        unidadesPorBulto: { type: 'number', description: 'Unidades que trae cada bulto o caja. 1 si se compra suelto.' },
        bultos: { type: 'number', description: 'Cuántos bultos se compran.' },
        precioBulto: { type: 'number', description: 'Precio de lista de UN bulto, SIN IVA.' },
        ajusteListaPct: { type: 'number', description: 'Ajuste sobre la lista antes de descuentos. Si el proveedor "sube 29%" o el comprador dice "sumale 29%", va 29. Si baja, negativo.' },
        operacionesLista: {
          type: 'array',
          description: 'La fórmula que el comprador dicta sobre la columna de precio, TAL CUAL y en su orden. "Dividila por 1,21 y hacela por 1,24" = [{"op":"dividir","valor":1.21},{"op":"multiplicar","valor":1.24}]. Se aplica después del ajuste y antes de los descuentos. No la conviertas en un porcentaje ni la simplifiques: pasala como la dijo.',
          items: { type: 'object', properties: { op: { type: 'string', enum: ['dividir', 'multiplicar'] }, valor: { type: 'number' } }, required: ['op', 'valor'] },
        },
        descuentosPct: { type: 'array', items: { type: 'number' }, description: 'Descuentos en cascada, en orden. Ej: [10, 5].' },
        bonificacionPaga: { type: 'number', description: 'En "compra 10 lleva 12", va 10.' },
        bonificacionGratis: { type: 'number', description: 'En "compra 10 lleva 12", va 2.' },
        flete: { type: 'number', description: 'Flete TOTAL de la compra, no por bulto.' },
        impuestosInternosPct: { type: 'number' },
        impuestosInternosPorUnidad: { type: 'number' },
        plazoDias: { type: 'number', description: 'Días de plazo de pago. 0 = contado.' },
        tasaMensualPct: { type: 'number', description: 'Tasa mensual para valuar el plazo. Si el comprador no la dice, usá 5.' },
      },
      required: ['unidadesPorBulto', 'bultos', 'precioBulto'],
    },
  },
  {
    name: 'calcular_costos_en_tanda',
    description:
      'Calcula el costo real por unidad de VARIAS ofertas de una sola vez y devuelve el resultado de cada una en el mismo orden. Es la herramienta para planillas: si el comprador quiere costear muchos renglones (toda una columna, o los N que pida), mandá TODOS juntos acá en una sola llamada en vez de llamar calcular_costo renglón por renglón. Cada renglón lleva los mismos campos que calcular_costo.',
    input_schema: {
      type: 'object',
      properties: {
        ofertas: {
          type: 'array',
          description: 'Un renglón por producto a costear. Cada uno con los mismos campos que calcular_costo (descripcion, unidadesPorBulto, bultos, precioBulto, ajusteListaPct, operacionesLista, descuentosPct, flete, plazoDias, etc.).',
          items: { type: 'object' },
        },
      },
      required: ['ofertas'],
    },
  },
  {
    name: 'costear_planilla',
    description:
      'Costea TODOS los renglones de la planilla que adjuntó el comprador, de una sola vez. Es LA herramienta para planillas: vos NO copiás los renglones, solo decís qué columna es cuál y qué reglas de descuento aplican por línea de producto; el sistema recorre todas las filas y devuelve el resumen. Usala siempre que haya una planilla adjunta, aunque tenga cientos de filas.',
    input_schema: {
      type: 'object',
      properties: {
        columnaDescripcion: { type: 'string', description: 'Nombre o letra de la columna con el nombre del producto (ej: "Descripcion", "B"). Si no sabés, poné el título tal como aparece en la planilla.' },
        columnaPrecio: { type: 'string', description: 'Nombre o letra de la columna con el precio a usar como base (ej: "base unitario", "C").' },
        columnaUnidades: { type: 'string', description: 'Columna con las unidades por bulto, si existe. Vacío si la planilla es por unidad.' },
        hoja: { type: 'string', description: 'Nombre de la hoja. Vacío = la primera.' },
        filaEncabezado: { type: 'number', description: 'Número de fila (1 = la primera) donde están los títulos de las columnas. Si no lo decís, se busca solo.' },
        reglas: {
          type: 'array',
          description: 'Descuentos por línea de producto. Cada regla se aplica a los renglones cuya descripción contenga alguno de los textos de "lineas". Se evalúan en orden: la primera que coincide manda.',
          items: {
            type: 'object',
            properties: {
              lineas: { type: 'array', items: { type: 'string' }, description: 'Textos que identifican la línea (ej: ["portillo","killka","salentein reserve","espumante"]).' },
              excluye: { type: 'array', items: { type: 'string' }, description: 'Textos que EXCLUYEN un renglón de esta regla (ej: ["cofermentado"]).' },
              descuentosPct: { type: 'array', items: { type: 'number' }, description: 'Descuentos en cascada para esa línea (ej: [45]).' },
            },
            required: ['lineas', 'descuentosPct'],
          },
        },
        descuentoPorDefectoPct: { type: 'array', items: { type: 'number' }, description: 'Descuentos para los renglones que no caen en ninguna regla (ej: [50]).' },
        ajusteListaPct: { type: 'number', description: 'Aumento o baja de lista ANTES de los descuentos (+29 = subió 29%). 0 si no hay.' },
        operacionesLista: {
          type: 'array',
          description: 'La fórmula que el comprador dicta sobre la columna de precio, TAL CUAL y en su orden, para TODAS las filas. "Dividila por 1,21 y hacela por 1,24" = [{"op":"dividir","valor":1.21},{"op":"multiplicar","valor":1.24}]. Va después del ajuste y antes de los descuentos. No la conviertas en porcentaje: pasala como la dijo.',
          items: { type: 'object', properties: { op: { type: 'string', enum: ['dividir', 'multiplicar'] }, valor: { type: 'number' } }, required: ['op', 'valor'] },
        },
        impuestosPct: { type: 'number', description: 'Impuestos que se SUMAN al final, sobre el neto (ej: 29).' },
        plazoDias: { type: 'number', description: 'Plazo de pago en días. 0 = contado.' },
        tasaMensualPct: { type: 'number', description: 'Tasa mensual para valuar el plazo. 5 si el comprador no la dice.' },
        flete: { type: 'number', description: 'Flete TOTAL de la compra, si lo hay.' },
      },
      required: ['columnaPrecio', 'reglas'],
    },
  },
  {
    name: 'comparar_ofertas',
    description:
      'Compara varias ofertas del MISMO producto y dice cuál conviene de verdad. Usala siempre que haya más de un proveedor o más de una modalidad (contado vs plazo, con o sin bonificación).',
    input_schema: {
      type: 'object',
      properties: {
        ofertas: {
          type: 'array',
          description: 'Cada oferta con los mismos campos que calcular_costo.',
          items: { type: 'object' },
        },
      },
      required: ['ofertas'],
    },
  },
  {
    name: 'buscar_producto',
    description: 'Busca un producto de la casa por nombre o código, con su costo actual y su precio vigente. Usalo para vincular la oferta a un producto real antes de proponer nada.',
    input_schema: {
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q'],
    },
  },
  {
    name: 'historial_proveedor',
    description:
      'Lo que ya le compramos a un proveedor, sacado de sus facturas: cada producto con el último precio pagado (neto de bonificación) y su fecha, el precio anterior y cuánto cambió, cada cuántos días y cuánto se compra, la bonificación y las unidades por bulto; y los renglones que nunca se vincularon a un producto de la casa. Usala apenas el comprador nombra a un proveedor o trae una oferta suya: es la base para saber si lo que ofrece ahora es caro o barato.',
    input_schema: {
      type: 'object',
      properties: { proveedor: { type: 'string', description: 'Nombre del proveedor (o parte) o su id.' } },
      required: ['proveedor'],
    },
  },
  {
    name: 'historial_producto',
    description: 'Quién nos vendió un producto y a cuánto: por proveedor, el último precio pagado, la fecha, cuántas veces y los últimos precios. Usala para comparar una oferta contra lo que ya se pagó, propio o de otro proveedor.',
    input_schema: {
      type: 'object',
      properties: { sku: { type: 'string' } },
      required: ['sku'],
    },
  },
  {
    name: 'impacto_en_precio',
    description: 'Dado un costo nuevo y un sku, muestra el precio sugerido por la regla de la casa, cuánto varía el costo y si el precio vigente quedaría por debajo del costo.',
    input_schema: {
      type: 'object',
      properties: {
        sku: { type: 'string' },
        costoNuevo: { type: 'number' },
        margenPct: { type: 'number', description: 'Opcional: si no viene, se usa el margen del rubro.' },
      },
      required: ['sku', 'costoNuevo'],
    },
  },
  {
    name: 'crear_propuesta',
    description:
      'Deja la actualización de costos lista para que la apruebe el DUEÑO. No aplica nada por sí sola. Usala recién cuando los números estén cerrados con el comprador.',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Ej: "Cepas · lista de agosto"' },
        proveedor: { type: 'string', description: 'Nombre del proveedor, si se sabe.' },
        notas: { type: 'string', description: 'Lo que el dueño necesita saber para decidir, en dos líneas.' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sku: { type: 'string' },
              costoNuevo: { type: 'number' },
              aplicarPrecio: { type: 'boolean', description: 'true = también mover el precio de venta. Por defecto true.' },
              margenPct: { type: 'number' },
            },
            required: ['sku', 'costoNuevo'],
          },
        },
      },
      required: ['items'],
    },
  },
];

@Injectable()
export class MesaComprasService {
  private readonly log = new Logger('MesaCompras');
  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    // lo que nos vende cada proveedor (8/10/2026); opcional para las pruebas
    @Optional() private readonly historial?: HistorialComprasService,
  ) {}

  // ---- herramientas ----

  private ofertaDesdeInput(i: any): OfertaCompra {
    return {
      descripcion: i.descripcion,
      unidadesPorBulto: Number(i.unidadesPorBulto) || 1,
      bultos: Number(i.bultos) || 1,
      precioBulto: Number(i.precioBulto) || 0,
      ajusteListaPct: Number(i.ajusteListaPct) || 0,
      operacionesLista: Array.isArray(i.operacionesLista)
        ? i.operacionesLista.map((o: any) => ({ op: String(o?.op ?? '').toLowerCase() as any, valor: Number(o?.valor) }))
        : [],
      descuentosPct: Array.isArray(i.descuentosPct) ? i.descuentosPct.map(Number) : [],
      bonificacion:
        Number(i.bonificacionPaga) > 0 && Number(i.bonificacionGratis) > 0
          ? { paga: Number(i.bonificacionPaga), gratis: Number(i.bonificacionGratis) }
          : null,
      flete: Number(i.flete) || 0,
      impuestosInternosPct: Number(i.impuestosInternosPct) || 0,
      impuestosInternosPorUnidad: Number(i.impuestosInternosPorUnidad) || 0,
      plazoDias: Number(i.plazoDias) || 0,
      tasaMensualPct: Number(i.tasaMensualPct) || 0,
    };
  }

  async buscarProducto(q: string) {
    const t = String(q ?? '').trim();
    if (t.length < 2) return { items: [] };
    // misma búsqueda que la caja y el agente de compras (sin tildes, plurales
    // ni orden; con errores de tipeo si no hay nada): buscar_productos
    const { data: ids } = await this.db
      .rpc('buscar_productos', { p_q: t, p_solo_activos: true })
      .order('nivel')
      .order('en_nombre', { ascending: false })
      .order('parecido', { ascending: false })
      .limit(8);
    const orden = ((ids ?? []) as any[]).map((r) => r.producto_id);
    const { data: filas } = orden.length
      ? await this.db
          .from('productos')
          .select('id, sku, nombre, costo, categoria_id, categorias(margen_sugerido)')
          .in('id', orden)
      : { data: [] as any[] };
    const data = ((filas ?? []) as any[]).sort((a, b) => orden.indexOf(a.id) - orden.indexOf(b.id));

    const items = await Promise.all(
      (data ?? []).map(async (p: any) => {
        const { data: precio } = await this.db
          .from('precios')
          .select('precio')
          .eq('producto_id', p.id)
          .order('vigente_desde', { ascending: false })
          .limit(1)
          .maybeSingle();
        return {
          sku: p.sku,
          nombre: p.nombre,
          costoActual: p.costo != null ? Number(p.costo) : null,
          precioVigente: precio?.precio != null ? Number(precio.precio) : null,
          margenDelRubro: p.categorias?.margen_sugerido ?? null,
        };
      }),
    );
    return { items };
  }

  private async datosDeSku(sku: string) {
    const { items } = await this.buscarProducto(sku);
    const p = items.find((x) => x.sku === sku) ?? items[0];
    if (!p) throw new Error(`No encontré el producto ${sku}`);
    return p;
  }

  async impactoDeSku(sku: string, costoNuevo: number, margenPct?: number) {
    const p = await this.datosDeSku(sku);
    const margen = margenAplicable(margenPct ?? null, p.margenDelRubro);
    return {
      sku: p.sku,
      nombre: p.nombre,
      margenUsado: margen,
      ...impactoEnPrecio({
        costoNuevo,
        costoAnterior: p.costoActual,
        precioVigente: p.precioVigente,
        margenPct: margen,
      }),
    };
  }

  async crearPropuesta(input: any, usuarioId?: string) {
    const items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) throw new Error('La propuesta no tiene renglones');

    let proveedorId: string | null = null;
    if (input.proveedor) {
      const { data: provs } = await this.db.from('proveedores').select('id, razon_social').eq('activo', true);
      const hits = filtrarPorBusqueda((provs ?? []) as any[], input.proveedor, (p) => p.razon_social);
      // si hay varios, el que se llama exactamente así; si no, el primero (como antes)
      const exacto = hits.find((p) => normalizarTexto(p.razon_social).trim() === normalizarTexto(input.proveedor).trim());
      proveedorId = (exacto ?? hits[0])?.id ?? null;
    }

    const { data: prop, error } = await this.db
      .from('propuestas_costo')
      .insert({
        proveedor_id: proveedorId,
        titulo: input.titulo ?? 'Actualización de costos',
        notas: input.notas ?? null,
        creada_por: usuarioId ?? null,
        razonamiento: input.razonamiento ?? [],
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    const renglones: any[] = [];
    for (const it of items) {
      const p = await this.datosDeSku(String(it.sku));
      const margen = margenAplicable(it.margenPct ?? null, p.margenDelRubro);
      const imp = impactoEnPrecio({
        costoNuevo: Number(it.costoNuevo),
        costoAnterior: p.costoActual,
        precioVigente: p.precioVigente,
        margenPct: margen,
      });
      const { data: prod } = await this.db.from('productos').select('id').eq('sku', p.sku).single();
      renglones.push({
        propuesta_id: prop.id,
        producto_id: prod!.id,
        costo_anterior: p.costoActual,
        costo_nuevo: Number(it.costoNuevo),
        precio_anterior: p.precioVigente,
        precio_sugerido: imp.precioSugerido,
        margen_pct: margen,
        aplicar_precio: it.aplicarPrecio !== false,
        detalle: imp,
      });
    }
    const { error: errItems } = await this.db.from('propuestas_costo_items').insert(renglones);
    if (errItems) throw new Error(errItems.message);

    return {
      propuestaId: prop.id,
      renglones: renglones.length,
      estado: 'pendiente',
      aviso: 'La propuesta quedó PENDIENTE de aprobación del dueño. Todavía no se aplicó ningún cambio.',
    };
  }

  // Costea TODA la planilla en código. El modelo solo dijo qué columna es cuál y
  // qué descuento va por línea; acá se recorren las filas, se aplica la regla que
  // coincide y se llama al mismo cálculo de siempre. 400 filas tardan milisegundos.
  private costearPlanilla(input: any, planilla: PlanillaCargada | null) {
    if (!planilla?.hojas?.length) {
      return { error: 'No hay ninguna planilla adjunta en esta conversación. Pedile al comprador que la vuelva a adjuntar.' };
    }
    const hoja = input.hoja
      ? planilla.hojas.find((h) => h.hoja.toLowerCase().includes(String(input.hoja).toLowerCase())) ?? planilla.hojas[0]
      : planilla.hojas[0];
    const filas = hoja.filas;
    const norm = (v: any) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    // fila de títulos: la que dijo el modelo, o la primera que tenga la columna de precio
    const buscaCol = (titulos: any[], quien: string): number => {
      const q = norm(quien);
      if (!q) return -1;
      // por letra de Excel (A, B, C…)
      if (/^[a-z]{1,2}$/.test(q)) {
        let n = 0;
        for (const c of q) n = n * 26 + (c.charCodeAt(0) - 96);
        return n - 1;
      }
      let i = titulos.findIndex((t) => norm(t) === q);
      if (i < 0) i = titulos.findIndex((t) => norm(t).includes(q) || q.includes(norm(t)) && norm(t).length > 3);
      return i;
    };
    let iEnc = Number(input.filaEncabezado) > 0 ? Number(input.filaEncabezado) - 1 : -1;
    if (iEnc < 0) {
      for (let i = 0; i < Math.min(filas.length, 25); i++) {
        if (buscaCol(filas[i], String(input.columnaPrecio ?? '')) >= 0) { iEnc = i; break; }
      }
    }
    if (iEnc < 0 || !filas[iEnc]) {
      return { error: `No encontré la columna "${input.columnaPrecio}" en la hoja "${hoja.hoja}". Decile al comprador cómo se llama exactamente, o pasá la letra de la columna.` };
    }
    const titulos = filas[iEnc];
    const cPrecio = buscaCol(titulos, String(input.columnaPrecio ?? ''));
    const cDesc = buscaCol(titulos, String(input.columnaDescripcion ?? ''));
    const cUnid = buscaCol(titulos, String(input.columnaUnidades ?? ''));
    if (cPrecio < 0) return { error: `No encontré la columna de precio "${input.columnaPrecio}". Columnas disponibles: ${titulos.map((t: any) => String(t)).filter(Boolean).join(' | ')}` };

    const reglas: any[] = Array.isArray(input.reglas) ? input.reglas : [];
    const porDefecto: number[] = Array.isArray(input.descuentoPorDefectoPct) ? input.descuentoPorDefectoPct.map(Number) : [];
    const impuestosPct = Number(input.impuestosPct) || 0;

    const renglones: any[] = [];
    const saltados: string[] = [];
    for (let i = iEnc + 1; i < filas.length; i++) {
      const f = filas[i];
      if (!f) continue;
      const desc = String(cDesc >= 0 ? f[cDesc] ?? '' : f.find((c: any) => String(c ?? '').trim().length > 3) ?? '').trim();
      const bruto = String(f[cPrecio] ?? '').replace(/\$/g, '').replace(/\s/g, '');
      // "1.234,56" (es-AR) y "1234.56" (plano)
      const precio = Number(/,/.test(bruto) ? bruto.replace(/\./g, '').replace(',', '.') : bruto);
      if (!desc && !(precio > 0)) continue;
      if (!(precio > 0)) { if (desc) saltados.push(desc); continue; }
      const nd = norm(desc);
      const regla = reglas.find((r) => {
        const pega = (r.lineas ?? []).some((l: string) => nd.includes(norm(l)));
        const excluido = (r.excluye ?? []).some((x: string) => nd.includes(norm(x)));
        return pega && !excluido;
      });
      const descuentos = regla ? (regla.descuentosPct ?? []).map(Number) : porDefecto;
      try {
        const c = calcularCosto({
          descripcion: desc || `fila ${i + 1}`,
          // "caja x6" no es un número: con Number() daba 1 y el costo salía por
          // caja en vez de por botella. Se lee con el mismo lector de bultos de
          // las facturas, y si no hay columna de unidades, de la descripción.
          unidadesPorBulto: cUnid >= 0
            ? Number(f[cUnid]) || unidadesPorBulto(String(f[cUnid] ?? '')) || 1
            : unidadesPorBulto(desc) || 1,
          bultos: 1,
          precioBulto: precio,
          ajusteListaPct: Number(input.ajusteListaPct) || 0,
          operacionesLista: Array.isArray(input.operacionesLista)
            ? input.operacionesLista.map((o: any) => ({ op: String(o?.op ?? '').toLowerCase() as any, valor: Number(o?.valor) }))
            : [],
          descuentosPct: descuentos,
          impuestosInternosPct: impuestosPct,
          plazoDias: Number(input.plazoDias) || 0,
          tasaMensualPct: Number(input.tasaMensualPct) || 0,
          flete: 0,
        });
        renglones.push({
          descripcion: desc || `fila ${i + 1}`,
          precioLista: precio,
          descuentoAplicado: descuentos.length ? descuentos.join('% + ') + '%' : 'sin descuento',
          linea: regla ? (regla.lineas ?? [])[0] : 'resto',
          costoUnitario: c.costoUnitarioReal,
          costoContado: c.costoUnitarioContado,
        });
      } catch (e) {
        saltados.push(`${desc || 'fila ' + (i + 1)}: ${e instanceof Error ? e.message : 'no se pudo costear'}`);
      }
    }
    const flete = Number(input.flete) || 0;
    if (flete > 0 && renglones.length) {
      const porRenglon = flete / renglones.length;
      for (const r of renglones) if (r.costoUnitario != null) {
        r.costoUnitario = Math.round((r.costoUnitario + porRenglon) * 100) / 100;
        r.costoContado = Math.round((r.costoContado + porRenglon) * 100) / 100;
      }
    }
    // resumen por línea: es lo que el comprador quiere ver, y evita que el modelo
    // tenga que recorrer los 400 renglones para sacar conclusiones
    const porLinea: Record<string, { renglones: number; costoMin: number; costoMax: number; descuento: string }> = {};
    for (const r of renglones) {
      const k = r.linea || 'resto';
      const p = (porLinea[k] ??= { renglones: 0, costoMin: Infinity, costoMax: 0, descuento: r.descuentoAplicado });
      p.renglones++;
      if (r.costoUnitario != null) { p.costoMin = Math.min(p.costoMin, r.costoUnitario); p.costoMax = Math.max(p.costoMax, r.costoUnitario); }
    }
    for (const k of Object.keys(porLinea)) if (!isFinite(porLinea[k].costoMin)) porLinea[k].costoMin = 0;

    return {
      hoja: hoja.hoja,
      resumenPorLinea: porLinea,
      columnas: { descripcion: cDesc >= 0 ? titulos[cDesc] : '(la primera con texto)', precio: titulos[cPrecio], unidades: cUnid >= 0 ? titulos[cUnid] : '(por unidad)' },
      costeados: renglones.length,
      saltados: saltados.length,
      detalleSaltados: saltados.slice(0, 10),
      renglones,
      aclaracion: `Se costearon ${renglones.length} renglones con las reglas dadas. Estos números los calculó el sistema: informalos tal cual. Mostrale al comprador un resumen por línea (cuántos renglones y el rango de costo), no la lista entera, salvo que la pida.`,
    };
  }

  private async ejecutar(nombre: string, input: any, usuarioId?: string, planilla?: PlanillaCargada | null): Promise<unknown> {
    switch (nombre) {
      case 'costear_planilla':
        return this.costearPlanilla(input, planilla ?? null);
      case 'calcular_costo':
        return calcularCosto(this.ofertaDesdeInput(input));
      case 'calcular_costos_en_tanda': {
        const ofertas = Array.isArray(input.ofertas) ? input.ofertas : [];
        // Una sola vuelta del modelo cuesta toda la planilla: cada renglón es
        // matemática pura, y un renglón que venga mal cargado no tira abajo el resto.
        const costos = ofertas.map((o: any, i: number) => {
          try {
            return calcularCosto(this.ofertaDesdeInput(o));
          } catch (e) {
            return { indice: i, descripcion: o?.descripcion ?? `renglón ${i + 1}`, error: e instanceof Error ? e.message : 'no se pudo costear' };
          }
        });
        return { costos, total: costos.length };
      }
      case 'comparar_ofertas':
        return compararOfertas((input.ofertas ?? []).map((o: any) => this.ofertaDesdeInput(o)));
      case 'buscar_producto':
        return this.buscarProducto(String(input.q ?? ''));
      case 'impacto_en_precio':
        return this.impactoDeSku(String(input.sku), Number(input.costoNuevo), input.margenPct);
      case 'historial_proveedor':
        return this.historialParaAnalista(String(input.proveedor ?? ''));
      case 'historial_producto':
        return this.historial ? this.historial.porProducto(String(input.sku ?? '')) : { error: 'Historial no disponible' };
      case 'crear_propuesta':
        return this.crearPropuesta(input, usuarioId);
      default:
        return { error: `Herramienta desconocida: ${nombre}` };
    }
  }

  // El historial completo de un proveedor grande son cientos de productos: al
  // modelo le van los 60 más recientes y los 20 sin vincular, con lo justo.
  private async historialParaAnalista(proveedor: string) {
    if (!this.historial) return { error: 'Historial no disponible' };
    const r: any = await this.historial.buscarProveedor(proveedor);
    if (!r?.productos) return r;
    const comprados = r.productos.filter((p: any) => !p.soloVinculo);
    return {
      proveedor: r.proveedor,
      comprobantes: r.comprobantes, primeraCompra: r.primeraCompra, ultimaCompra: r.ultimaCompra, netoComprado: r.netoComprado,
      productos: comprados.slice(0, 60).map((p: any) => ({
        sku: p.sku, codigo: p.codigo, nombre: p.nombre, codigoProveedor: p.codigoProveedor,
        compras: p.compras, ultimaCompra: p.ultimaCompra, ultimoPrecioNeto: p.ultimoPrecio, precioAnterior: p.precioAnterior,
        variacionPct: p.variacionPct, bonificacionPct: p.bonificacionPct, unidadesPorBulto: p.unidadesPorBulto,
        promedioPorCompra: p.promedioPorCompra, cadaCuantosDias: p.cadaCuantosDias, costoFinalUnitario: p.costoUnitario,
      })),
      productosQueTambienTrabaja: r.productos.length - comprados.length,
      sinVincular: r.sinVincular.slice(0, 20),
      nota: comprados.length > 60 ? `Mostrando los 60 más recientes de ${comprados.length}.` : undefined,
    };
  }

  // ---- la charla ----

  async charlar(mensajes: MensajeMesa[], usuarioId?: string) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException('Falta ANTHROPIC_API_KEY');
    }
    if (!mensajes?.length || mensajes[mensajes.length - 1].rol !== 'usuario') {
      throw new BadRequestException('El último mensaje tiene que ser del comprador');
    }

    const claude = new Anthropic();
    // la última planilla adjunta queda parseada para costear_planilla
    let planilla: PlanillaCargada | null = null;
    for (const m of mensajes) {
      const nom = m.nombreArchivo ?? '';
      const mim = (m.mimeType ?? '').toLowerCase();
      if (m.imagenBase64 && (/spreadsheet|excel|csv|ms-excel/.test(mim) || /\.(xlsx?|xlsm|csv)$/i.test(nom))) {
        try { planilla = planillaCargar(m.imagenBase64, nom || 'planilla'); } catch { /* el texto igual va al modelo */ }
      }
    }
    const historial: Anthropic.MessageParam[] = mensajes.slice(-16).map((m) => {
      const bloques: Anthropic.ContentBlockParam[] = [];
      if (m.imagenBase64) {
        const mime = (m.mimeType ?? '').toLowerCase();
        const nombre = m.nombreArchivo ?? '';
        const esPlanilla =
          /spreadsheet|excel|csv|ms-excel/.test(mime) || /\.(xlsx?|xlsm|csv)$/i.test(nombre);
        if (IMAGENES.has(mime)) {
          // foto de la lista: el modelo la lee como imagen
          bloques.push({ type: 'image', source: { type: 'base64', media_type: tipoParaLaIA(m.imagenBase64, mime), data: m.imagenBase64 } });
        } else if (mime === 'application/pdf' || /\.pdf$/i.test(nombre)) {
          bloques.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: m.imagenBase64 } } as any);
        } else if (esPlanilla) {
          // Excel/CSV: se vuelca a texto tabulado, que es lo que el modelo procesa bien
          try {
            bloques.push({ type: 'text', text: planillaATexto(m.imagenBase64, nombre) });
          } catch (e) {
            bloques.push({ type: 'text', text: `[No pude leer la planilla "${nombre}": ${e instanceof Error ? e.message : 'formato no reconocido'}. Pedile al comprador que la reenvíe como .xlsx o .csv.]` });
          }
        } else {
          bloques.push({ type: 'text', text: `[Se adjuntó un archivo "${nombre}" de tipo ${mime || 'desconocido'} que no puedo leer. Aceptás fotos (JPG/PNG), PDF y planillas Excel/CSV.]` });
        }
      }
      if (m.texto?.trim()) bloques.push({ type: 'text', text: m.texto });
      if (!bloques.length) bloques.push({ type: 'text', text: '(sin contenido)' });
      return { role: m.rol === 'usuario' ? 'user' : 'assistant', content: bloques };
    });

    // Lo que el analista ya dijo en esta charla: ninguna respuesta puede
    // repetirlo. Ver [[sin-vueltas]]: repetirse deja al comprador sin salida.
    const yaDicho = mensajes.filter((m) => m.rol !== 'usuario').map((m) => m.texto ?? '').filter(Boolean);
    const contestar = (texto: string) => respuestaSinVueltas(texto, yaDicho).texto;

    const usados: string[] = [];
    // los productos y costeos que devolvieron las herramientas: si la respuesta
    // los lista, van a la Placa roja con los números del sistema
    const vistos: ProductoVisto[] = [];
    const responder = (texto: string) => {
      const { respuesta, detalle } = separarDetalle(contestar(texto), vistos, placaDeCostos);
      return { respuesta, detalle, herramientas: usados };
    };
    // Cuando el modelo se queda sin espacio antes de escribir nada (le pasa si
    // arma una tanda gigante), se reintenta UNA vez con una nota que le dice que
    // corte en tandas de 25. Antes se devolvía un texto fijo pidiéndole al
    // comprador que dijera cuántos renglones; él contestaba "los primeros 30" y
    // volvía el mismo texto, porque nada cambiaba: un callejón sin salida.
    let reintentoPorEspacio = false;
    // El proxy del panel corta a los 4,5 minutos. Antes de llegar ahí cerramos
    // nosotros con lo que haya: el comprador tiene que ver los números que ya
    // se calcularon, no un "el analista tardó demasiado" con la charla perdida.
    // El proxy del panel corta a los 4,5 minutos. Nos guardamos 60 s para
    // escribir el cierre, así que ninguna llamada puede pasarse de ahí: cada
    // una va con su propio corte. Antes la PRIMERA no tenía tope y una lista de
    // 80 renglones se comía los 4,5 minutos sin devolver una línea.
    const limite = Date.now() + 170_000;
    // Esfuerzo alto para pensar bien, pero con correa: medido el 10/9, con
    // esfuerzo alto una lista de 8 renglones con fórmula (÷1,21 ×1,24 −10%) se
    // pasaba 170 s pensando SIN llamar a la calculadora, y el comprador esperaba
    // tres minutos para leer "no alcancé a calcular nada". Si la vuelta con
    // esfuerzo alto se pasa de 100 s, se corta y se sigue con esfuerzo medio.
    // 6/10/2026 (Opus 5.5): por defecto medium, el valor de 5.5, que según la guía
    // de Anthropic rinde como Opus 5 en high y a igual nivel piensa más. Con
    // MESA_ESFUERZO (u ODB_ESFUERZO) en high, xhigh o max vuelve la correa de
    // abajo (si se pasa de 100 s, medium); antes solo valía para high y con
    // xhigh una vuelta se comía los 170 s (revisión del 6/10).
    let esfuerzo: Esfuerzo = esfuerzoDe('MESA_ESFUERZO');
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      const queda = limite - Date.now();
      if (queda < 15_000) return responder(await this.cerrarConLoQueHay(claude, historial));
      let res: Anthropic.Message;
      try {
        // En streaming: una charla con varias tandas de costeo pasa los minutos
        // y sin stream se corta la conexión (el comprador veía "el analista
        // tardó demasiado" con la planilla a medio costear).
        res = await claude.messages
          .stream({
            // Opus 5.5 desde el 6/10/2026 (comun/modelos.ts): era Opus 4.8
            model: MODELO_PRINCIPAL,
            max_tokens: 32000,
            thinking: RAZONAMIENTO,
            // Acá se decide plata: qué se paga por la mercadería y a cuánto se
            // vende. Con esfuerzo bajo el analista contesta rápido y flojo
            // (repregunta lo que ya sabe, no relaciona el costo con el precio
            // vigente). Se paga el rato de más y se piensa en serio.
            output_config: { effort: esfuerzo },
            system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
            tools: HERRAMIENTAS,
            messages: historial,
            // caché sobre la charla (6/10/2026): cada vuelta reenviaba enteras las
            // planillas, fotos y PDF del comprador; con la marca automática al final,
            // la vuelta siguiente los lee de la caché (0,05× en Opus 5.5)
            cache_control: { type: 'ephemeral' },
          }, { signal: AbortSignal.timeout(esfuerzoAlto(esfuerzo) ? Math.min(queda, 100_000) : queda) })
          .finalMessage();
      } catch (e) {
        // Si se acabó el tiempo de esta pasada, no es un error para el
        // comprador: cerramos con los costos que ya salieron.
        // Un corte de tiempo NO es un error del comprador: se cierra con lo que
        // haya, aunque todavía no se haya calculado nada. Un 400 en la pantalla
        // con la planilla cargada es la peor salida posible.
        const porTiempo = e instanceof Error && /abort|timeout/i.test(e.name + ' ' + e.message);
        if (porTiempo && esfuerzoAlto(esfuerzo) && limite - Date.now() > 50_000) {
          // Se fue en pensar: segunda vuelta con esfuerzo medio y la orden de
          // usar la calculadora ya, en vez de mostrarle al comprador un "no llegué".
          esfuerzo = 'medium';
          historial.push({
            role: 'user',
            content: [{ type: 'text', text: '[Nota del sistema: se te fue el tiempo pensando. Usá YA la calculadora con los renglones que el comprador te pasó, en tandas de 25 como mucho, y mostrá los costos.]' }],
          });
          continue;
        }
        if (porTiempo) {
          return responder(await this.cerrarConLoQueHay(claude, historial));
        }
        // Que un error del modelo (sobrecarga, límite, timeout) no salga como un
        // 500 pelado: la pantalla tiene que poder decirle algo útil al comprador.
        this.log.error(`analista falló: ${e instanceof Error ? e.message : e}`);
        const overloaded =
          e instanceof Anthropic.APIError && (e.status === 429 || e.status === 529 || e.status >= 500);
        throw new BadRequestException(
          overloaded
            ? 'El analista está saturado en este momento. Esperá unos segundos y probá de nuevo.'
            : 'No pude procesar la consulta. Si la planilla es muy grande, pedile menos renglones de una.',
        );
      }

      const pedidos = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (!pedidos.length) {
        const texto = res.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        if (texto) return responder(texto);

        // Sin texto. Si fue por falta de espacio, se lo decimos y sigue solo:
        // el comprador no tiene por qué arreglar un problema nuestro.
        const salida = decidirSinTexto(res.stop_reason, reintentoPorEspacio);
        if (salida.accion === 'reintentar') {
          reintentoPorEspacio = true;
          historial.push({
            role: 'user',
            content: [{
              type: 'text',
              text: '[Nota del sistema: te quedaste sin espacio antes de contestar. Rehacelo cortando el trabajo en tandas de 25 renglones como mucho por llamada, y contestá con lo que tengas. No le pidas al comprador que repita nada: ya te dijo lo que necesitabas.]',
            }],
          });
          continue;
        }
        return responder(salida.texto);
      }

      historial.push({ role: 'assistant', content: res.content });
      const resultados: Anthropic.ToolResultBlockParam[] = [];
      for (const p of pedidos) {
        usados.push(p.name);
        this.log.log(`herramienta ${p.name}`);
        try {
          const out = await this.ejecutar(p.name, p.input as any, usuarioId, planilla);
          vistos.push(...productosEnResultado(out));
          resultados.push({ type: 'tool_result', tool_use_id: p.id, content: JSON.stringify(out) });
        } catch (e) {
          resultados.push({
            type: 'tool_result',
            tool_use_id: p.id,
            content: JSON.stringify({ error: e instanceof Error ? e.message : 'error' }),
            is_error: true,
          });
        }
      }
      historial.push({ role: 'user', content: resultados });
    }
    return responder(await this.cerrarConLoQueHay(claude, historial));
  }

  // Última llamada, sin herramientas y corta: que escriba el resultado de lo que
  // ya calculó. Sin esto, una charla larga terminaba en "¿lo dividimos en
  // partes?" y se perdían todos los costos que la herramienta ya había sacado.
  // 6/10/2026 (Opus 5.5): iba SIN herramientas y sin razonamiento sobre una charla
  // que ya tiene bloques de razonamiento. En 5.5 sacar las herramientas a mitad de
  // la charla invalida ese razonamiento (400 en las cuentas nuevas, y el comprador
  // veía «no llegué a escribirla») y apagar el razonamiento es otro 400. Ahora va
  // con las mismas herramientas y tool_choice none (no las puede usar: es la
  // única vuelta que tiene que escribir sí o sí) y con razonamiento.
  // ESFUERZO LOW (revisión del 6/10/2026): es la vuelta que corre cuando el
  // esfuerzo del bucle ya se quedó sin tiempo, y tiene 55 s para escribir lo
  // calculado. Con el del bucle (medium, o high) no llegaba y el comprador veía
  // «no llegué a escribirla»: lo que este cierre existe para evitar. Mantener el
  // esfuerzo no salvaba la caché: tool_choice none ya invalida la de la charla
  // (guía de caché de Anthropic); con low se pierde además, como mucho, la del
  // prompt fijo y las herramientas, que es chica. En Opus 5.5 low igual piensa
  // (no se puede apagar: regla del 9/9 cumplida). MESA_CIERRE_ESFUERZO lo
  // cambia; ODB_ESFUERZO no (es una vuelta con reloj).
  private async cerrarConLoQueHay(claude: Anthropic, historial: Anthropic.MessageParam[], esfuerzo: Esfuerzo = esfuerzoDe('MESA_CIERRE_ESFUERZO', 'low', { general: false })) {
    try {
      const res = await claude.messages
        .stream({
          model: MODELO_PRINCIPAL,
          max_tokens: 16000,
          thinking: RAZONAMIENTO,
          output_config: { effort: esfuerzo },
          system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
          tools: HERRAMIENTAS,
          tool_choice: { type: 'none' },
          cache_control: { type: 'ephemeral' },
          messages: [
            ...historial,
            {
              role: 'user',
              content: [{
                type: 'text',
                text: '[Nota del sistema: se acabó el tiempo de esta pasada. Cerrá YA con lo que ya calculaste: mostrá los costos que tengas, decí en una línea qué quedó afuera, y no pidas nada que el comprador ya te haya dicho.]',
              }],
            },
          ],
        }, { signal: AbortSignal.timeout(55_000) })
        .finalMessage();
      const texto = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (texto) return texto;
    } catch (e) {
      this.log.warn(`no pude cerrar la charla: ${e instanceof Error ? e.message : e}`);
    }
    return 'Alcancé a costear una parte pero no llegué a escribirla. Decime "seguí" y la termino desde donde quedó.';
  }

  // ---- bandeja del dueño ----

  async pendientes() {
    const { data } = await this.db
      .from('propuestas_costo')
      .select(
        `id, titulo, notas, estado, creada_en, razonamiento,
         proveedor:proveedores(razon_social),
         autor:usuarios!propuestas_costo_creada_por_fkey(nombre),
         items:propuestas_costo_items(costo_anterior, costo_nuevo, precio_anterior, precio_sugerido,
                                      margen_pct, aplicar_precio, detalle, producto:productos(sku, nombre))`,
      )
      .eq('estado', 'pendiente')
      .order('creada_en', { ascending: false });
    return data ?? [];
  }

  async aprobar(id: string, usuarioId: string) {
    const { data, error } = await this.db.rpc('aprobar_propuesta_costo', {
      p_propuesta: id,
      p_usuario: usuarioId,
    });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async rechazar(id: string, motivo: string, usuarioId: string) {
    const { error } = await this.db
      .from('propuestas_costo')
      .update({
        estado: 'rechazada',
        decidida_por: usuarioId,
        decidida_en: new Date().toISOString(),
        rechazo_motivo: motivo || 'Sin motivo',
      })
      .eq('id', id)
      .eq('estado', 'pendiente');
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }
}
