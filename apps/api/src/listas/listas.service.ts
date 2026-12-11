import { numeroLeido, interpretarLecturaSegura } from '../compras/lectura-segura';
import { mismaMarca } from './marca';
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import * as XLSX from 'xlsx';
import { SUPABASE } from '../supabase.provider';
import { cuitValido, elegirProveedor } from '../compras/proveedor-match';
import { proveedorPorArticulos, type ArticuloConocido } from '../compras/proveedor-por-articulos';
import { claveArticulo } from '../compras/ficha-articulo';
import { marcasAMano, pideLoManuscrito } from '../compras/manuscrito';
import { sinDudasDeMas } from '../compras/dudas-de-mas';
import { enLotes, traerTodo } from '../comun/lotes';
import { controlarConQr, totalEnPesos, numeroDelQr, type QrArca } from '../compras/qr-arca';
import { buscarQrArca } from '../compras/qr-arca.lector';
import { nombreSinParte, otrosComprobantes, rotuloDelComprobante, separarComprobantes, type ParteDelPdf } from '../compras/separar-comprobantes';
import { renglonesDelPapel } from '../compras/internos-por-renglon';
import { nombreAMano, resultadoAMano } from '../compras/lectura-manual';
import { percepcionesDelPie } from '../compras/percepciones-impresas';
import { codigoCercano } from '../compras/codigo-proveedor';
import { bultoDelRenglon, esRenglonDeDescuento, esRenglonDeDevolucion, porcentajeDeDescuento, puedeVendersePorPeso, puedeVendersePorPesoConCatalogo, unidadesDeLaPresentacion, variacionPorUnidad, variacionDelRenglon } from '../compras/bultos';
import { esfuerzo, jsonDe, MODELO_PRINCIPAL, RAZONAMIENTO, RAZONAMIENTO_HAIKU } from '../comun/modelos';
import { conRelevo, relevoMs } from '../comun/relevo-ia';
import { tipoParaLaIA } from '../comun/tipo-imagen';

// el tope de las lecturas de PDF y Excel con Opus (6/10/2026, revisión): la
// salida máxima de Opus 5.5, porque el razonamiento sale del mismo tope
export const MAX_TOKENS_LECTURA = 128000;

export type ItemExtraido = { codigo: string | null; descripcion: string; precio: number };
// pedido exportado del portal del proveedor: igual que la lista pero con cantidad
export type ItemPedidoExtraido = ItemExtraido & { cantidad: number };

type Match = {
  sku: string;
  nombre: string;
  costoActual: number | null;
  variacionPct: number | null;
  metodo: 'codigo_proveedor' | 'codigo_barras' | 'similitud' | 'alias' | 'ia';
  margenPct: number | null; // remarcación guardada de la última compra (si hay)
  sugerido?: boolean; // propuesto por la IA: el operador tiene que confirmar ("¿es este?")
  alicuotaCatalogo?: number | null; // IVA del producto en el catálogo (para verificar contra el pie)
  vendidoPorPeso?: boolean; // el producto está marcado «se vende por peso» en el catálogo (18/11/2026)
  motivo?: string; // por qué la IA cree que es ese producto
  precioActual?: number | null; // precio minorista de hoy: el control antes de registrar avisa si cambia mucho (10/11/2026)
} | null;

// Normaliza un texto de renglón para usarlo como alias estable (sin tildes,
// sin puntuación, espacios colapsados). Mismo criterio al guardar y al matchear.
export function normalizarAlias(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Las palabras que sirven para comparar un renglón con un producto: sin números,
// sin medidas y sin las que aparecen en cualquier renglón («caja», «con»).
const PALABRAS_VACIAS = new Set(['con', 'sin', 'del', 'los', 'las', 'para', 'caja', 'cajas', 'unidad', 'unidades', 'paquete', 'pack', 'botella', 'grs', 'kgs', 'lts', 'xun', 'und']);
export function palabrasDe(s: string): Set<string> {
  return new Set(normalizarAlias(s).split(' ').filter((w) => w.length >= 3 && !/\d/.test(w) && !PALABRAS_VACIAS.has(w)));
}

export type ItemPropuesta = ItemExtraido & { match: Match };
export type ItemPedidoPropuesta = ItemPedidoExtraido & { match: Match };

const INSTRUCCION_EXTRACCION =
  'Esta es una lista de precios de un proveedor/mayorista. Extraé TODOS los renglones de productos con su código (el número junto a "COD." si existe), descripción y precio unitario en pesos. La descripción debe EMPEZAR por la marca cuando esté visible (ej: "Gallo Arroz Parboil 1kg"). Ignorá combos, encabezados, totales, condiciones comerciales, texto legal y decorativo.';

// Comprobante fotografiado (factura A/B/C, remito, ticket): datos completos
// del encabezado, renglones e impuestos — el "cerebro" de la entrada por foto.
const ESQUEMA_COMPROBANTE = {
  type: 'object',
  properties: {
    proveedor: {
      type: 'object',
      properties: {
        nombre: { type: ['string', 'null'], description: 'Razón social del EMISOR del comprobante' },
        cuit: { type: ['string', 'null'], description: 'CUIT del emisor, solo dígitos (ej 30716969718)' },
      },
      required: ['nombre', 'cuit'],
      additionalProperties: false,
    },
    comprobante: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['factura_a', 'factura_b', 'factura_c', 'nota_credito_a', 'nota_credito_b', 'nota_credito_c', 'remito', 'ticket', 'otro'], description: 'Tipo: factura A discrimina IVA; "NOTA DE CRÉDITO" (o "N. CRÉDITO", código 03/08/13) = nota_credito_<letra>; "No válido como factura" o presupuesto = remito' },
        numero: { type: ['string', 'null'], description: 'Número completo, ej 0005-00039783' },
        fecha: { type: ['string', 'null'], description: 'Fecha de emisión AAAA-MM-DD' },
        condicionVenta: { type: ['string', 'null'], description: 'Contado / Cta Cte / CRE etc.' },
        // 4/11/2026: la NC dice a qué factura corrige; con eso se libera sola
        facturaAsociada: { type: 'string', description: 'Solo en una NOTA DE CRÉDITO: el número de la factura que corrige, como figura en "Comprobante asociado", "Ref. Fact.", "s/ Factura" o similar (ej 0010-00095138). "" si no lo dice o no es nota de crédito.' },
      },
      required: ['tipo', 'numero', 'fecha', 'condicionVenta', 'facturaAsociada'],
      additionalProperties: false,
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          codigo: { type: ['string', 'null'], description: 'Código del artículo del proveedor' },
          descripcion: { type: 'string' },
          cantidad: { type: 'number', description: 'Si no es legible, omití este campo; nunca inventes 1. La cantidad tal cual figura en la columna CANT, sin multiplicar ni dividir: si el papel factura por bulto son bultos, si factura por unidad son unidades. Si el papel solo trae columnas BULTOS y UNIDADES y ninguna de cantidad total, poné la cantidad en la misma unidad que el precio unitario (la que hace que cantidad × precio dé el importe).' },
          precio: { type: 'number', description: 'Si no es legible, omití este campo; cero solo si está impreso. Importe unitario de la columna PRE.UNIT tal cual impreso. NO uses PRE.VTA.PUBLICO (PVP) ni la columna IMPORTE. La relación con neto/IVA/total se resuelve en el pie; NO asumas que es neto+21% (en cigarrillos el precio ya trae impuestos internos y percepción IIBB embebidos). Si el papel cobra por bulto es el precio DEL BULTO; si cobra por unidad, el de la unidad: no lo dividas ni lo multipliques.' },
          alicuotaIva: {
            type: 'number',
            description: 'El % de IVA impreso EN ESE RENGLÓN (columna IVA/Alic.: 21, 10.5 o 27). Muchas facturas mezclan productos al 21% con alimentos al 10,5%, y este dato es lo único que permite costear cada renglón con SU IVA. Poné 0 si el comprobante no imprime el IVA por renglón.',
          },
          importe: {
            type: 'number',
            description: 'El IMPORTE del renglón tal cual impreso en la última columna (Importe / Subtotal / Total del renglón), con su signo. Es la VERDAD de lo que cuesta ese renglón: ya trae aplicado cualquier descuento o bonificación de la fila. Un renglón SIN CARGO tiene importe 0 aunque su precio unitario figure lleno. Si no está impreso o no es legible, omití este campo. Nunca lo calcules ni lo inventes.',
          },
          esDescuento: {
            type: 'boolean',
            description: 'true si el renglón NO es mercadería sino una REBAJA sobre otro renglón: descripción tipo "Desc. 42.86% - MANOS NEGRAS Malbec CJ x6", "Descuento", "Bonificación s/ item 4", y casi siempre con importe NEGATIVO. Estos renglones no entran al stock: son plata que se resta del renglón que nombran. Un renglón de mercadería con precio 0 NO es descuento, es mercadería sin cargo.',
          },
          bonificacionPct: {
            type: 'number',
            description: 'Porcentaje de la columna BONIF / BONIFICACIÓN / % BON / DTO de ESE renglón, si existe. 100 = renglón sin cargo (mercadería bonificada). Poné 0 si el comprobante no tiene esa columna o el renglón no tiene bonificación. NO confundas con el descuento general del pie.',
          },
          unidadesPorBulto: {
            type: 'number',
            description: 'Cuántas unidades sueltas trae cada bulto de ESTE renglón, si la descripción o la columna de unidad lo dicen: "CORONA 355 X 24B" → 24; "PACK X 6" → 6; "CAJA X 12" → 12; "CJ x 6" → 6; "x24u" → 24. Es la PRESENTACIÓN de la caja: NO quiere decir que la cantidad del renglón esté en cajas (el sistema decide si hay que convertir). Si no hay forma de saberlo, poné 0. NO lo deduzcas del tamaño del envase (355cc no es 355 unidades) ni de la cantidad, ni lo inventes.',
          },
          // Mapaca (6/10/2026): "2 bultos, 0 unidades, cantidad 28" probaba
          // que los 28 ya eran unidades, y el esquema no tenía dónde guardarlo.
          // Números opcionales SIN unión de tipos: el esquema ya está en el
          // tope de 16 propiedades con unión (ver el comentario de abajo).
          bultos: {
            type: 'number',
            description: 'Solo si el comprobante tiene una columna propia de BULTOS / CAJAS / BULT. (aparte de la cantidad): el número de esa columna en ESTE renglón, tal cual (0 si dice 0). Si no existe esa columna, omití este campo.',
          },
          unidadesSueltas: {
            type: 'number',
            description: 'Solo si el comprobante tiene una columna propia de UNIDADES sueltas al lado de la de BULTOS: el número de esa columna en ESTE renglón, tal cual (0 si dice 0). Si no existe esa columna, omití este campo.',
          },
          kg: {
            type: ['number', 'null'],
            description: 'PESO del renglón cuando el producto se vende por kilo (fiambres, quesos en horma o fraccionados, carnicería, verdulería a granel). Copiá el valor de la columna KG / KILOS / PESO tal cual (el peso total del renglón, ej 5,44). En esas facturas la columna CANT suele decir 1 (una horma) pero el precio es POR KILO: acá va el peso. Si el renglón no se vende por peso o no hay columna de peso, poné null. NO lo inventes ni lo deduzcas del importe.',
          },
          // Lo devuelto en la entrega (4/11/2026, Las Dinas): el renglón está
          // facturado, pero la pieza volvió con el repartidor. No es una
          // devolución impresa: su plata vuelve con la nota de crédito; lo que
          // importa es que NO entra al stock.
          // 17/11/2026: el lector ya NO lo marca por una anotación o por un
          // renglón pintado (compras/manuscrito.ts); solo si la persona lo pide.
          // El campo sigue en el esquema, obligatorio y con valor neutro: sacarlo
          // cambia la gramática (ver OJO CON LAS OPCIONALES, más abajo).
          devueltoAMano: {
            type: 'boolean',
            description: 'REGLA DE ODB (17/11/2026): false. Lo escrito, tachado o pintado a mano sobre el comprobante impreso NO cambia la carga, y un renglón sombreado o pintado no es una devolución. Única excepción: que el operador, en sus aclaraciones, diga con sus palabras que ESTE renglón volvió o no llegó («lo pintado se devolvió», «el salame no vino»); ahí true.',
          },
          // Cigarrillos (5/11/2026, Grupo Modo): el papel imprime por renglón Neto,
          // Iva, Imp Int Uni, Precio Unit y Total. Obligatoria con valor neutro
          // (0): una opcional más rompe el lector (ver el comentario de abajo).
          impuestoInternoUnitario: {
            type: 'number',
            description: 'Solo si el comprobante tiene una columna propia de IMPUESTO INTERNO POR UNIDAD en cada renglón («Imp Int Uni», «Imp. Int.», «I.Int. Unit.»), típica de cigarrillos y tabaco: el valor de esa columna en ESTE renglón, tal cual. 0 si el comprobante no tiene esa columna o el renglón la trae vacía (lo que no es tabaco).',
          },
          // Llegó una parte (4/11/2026, Oxxon): "4 bultos × 8 + 4" facturados, la
          // celda BULT. pintada y «ingresaron 3 bultos» a mano → entraron 28 de 36.
          recibidoAMano: {
            type: 'number',
            description: 'REGLA DE ODB (17/11/2026): 0. Lo anotado a mano sobre el comprobante impreso NO cambia la carga. Única excepción: que el operador, en sus aclaraciones, pida tomar lo anotado o diga cuánto llegó de ESTE renglón («ingresaron 3 bultos», «tomá lo anotado a mano»); ahí van las UNIDADES que entraron de verdad, contando igual que la factura (bultos recibidos × unidades por bulto + sueltas; 4 bultos × 8 + 4 con «llegaron 3 bultos» → 28). La cantidad, el precio y el importe se copian del papel tal cual.',
          },
        },
        // Cantidad/precio/importe ausentes se normalizan a null. Evita superar
        // el límite de 16 propiedades con unión del servicio de extracción.
        //
        // OJO CON LAS OPCIONALES (5/11/2026): devueltoAMano y recibidoAMano se
        // agregaron el 4/11 como opcionales y el lector dejó de leer TODAS las
        // facturas (la IA rechazaba el pedido en 3 segundos: «no pudo leer el
        // comprobante»). Cada propiedad opcional agranda la gramática del
        // esquema; con 11 se pasó. Van como OBLIGATORIAS con un valor neutro
        // (false / 0), y así las opcionales vuelven a ser las 9 de siempre. Una
        // propiedad nueva de renglón entra SIEMPRE como obligatoria.
        required: ['codigo', 'descripcion', 'unidadesPorBulto', 'devueltoAMano', 'recibidoAMano', 'impuestoInternoUnitario'],
        additionalProperties: false,
      },
    },
    // Transcripción CRUDA del pie, antes de mapear (defensa contra permutación).
    pieLiteral: {
      type: 'array',
      description: 'Transcripción CRUDA del pie, etiqueta por etiqueta, en el orden del papel, SIN interpretar. Marcá eco=true si una etiqueta repite el MISMO valor que otra ya listada (ej IMPUESTOS = SUB TOTAL).',
      items: {
        type: 'object',
        properties: {
          etiqueta: { type: 'string' },
          valor: { type: 'number' },
          eco: { type: 'boolean' },
        },
        required: ['etiqueta', 'valor', 'eco'],
        additionalProperties: false,
      },
    },
    impuestos: {
      type: 'object',
      properties: {
        neto: { type: ['number', 'null'], description: 'Renglón rotulado SUB TOTAL / NETO / NETO GRAVADO / GRAVADO / IMPORTE NETO. Base del IVA. NO incluye IVA ni percepciones. En cigarrillos/bebidas puede NO coincidir con la suma de renglones (los internos van embebidos en el precio).' },
        iva: { type: ['number', 'null'], description: 'Renglón IVA discriminado en pesos (I.V.A / IVA INSC. / IVA 21% / IVA 10,5%). Es el crédito fiscal. Tomá el número IMPRESO, NO lo recalcules como 21% del neto. NUNCA una línea PER./PERCEPCIÓN.' },
        alicuotaIva: { type: 'number', description: 'Solo el % que acompaña a la línea de IVA (21 / 10.5 / 27), o 0 si no figura. Informativo; el costo NO depende de este número.' },
        percepcionIva: { type: ['number', 'null'], description: 'Renglón PER. DE IVA / PERCEP IVA / RG 5329 / RG 3337. Pago a cuenta de IVA (crédito, no costo).' },
        percepcionIibb: { type: ['number', 'null'], description: 'Renglón PER. DE IIBB / PERCEP ING BRUTOS / IIBB / ARBA / AGIP / DGR / SIRCREB. Pago a cuenta de IIBB (crédito, no costo). En cigarrillos suele ser el renglón MÁS GRANDE del pie después del total.' },
        impuestosInternos: { type: ['number', 'null'], description: 'Renglón propio IMP. INTERNOS / IMPUESTO INTERNO / IMPUESTO ADICIONAL DE EMERGENCIA (tabaco). Es COSTO no recuperable. Solo cuando aparece como línea rotulada; si está embebido en el precio (sin línea) va DENTRO de neto y este campo = 0/null.' },
        otros: { type: ['number', 'null'], description: 'Otros tributos con etiqueta e importe propios que no sean ninguno de los anteriores (sellos, tasas municipales) + el redondeo/DESCUENTO si hace falta para cerrar. NUNCA meter acá el SUB TOTAL, el IVA ni las percepciones.' },
        descuentoGlobal: { type: 'number', description: '0 si no hay. Descuento del PIE que se aplica a toda la factura (renglón "Desc. 50%", "DESCUENTO GENERAL", "BONIFICACIÓN s/ subtotal"). En POSITIVO: cuánta plata se descuenta. Es lo que explica que la suma de los renglones sea mayor que el neto. NO confundir con el descuento de un renglón puntual.' },
        total: { type: ['number', 'null'], description: 'Renglón TOTAL / TOTAL CBTE / TOTAL A PAGAR / IMPORTE TOTAL. Ancla de la autoverificación (suele venir también en letras).' },
      },
      required: ['neto', 'iva', 'alicuotaIva', 'percepcionIva', 'percepcionIibb', 'impuestosInternos', 'otros', 'descuentoGlobal', 'total'],
      additionalProperties: false,
    },
    // La etiqueta LITERAL que se usó para cada campo del pie (verificación por texto).
    // Strings no-nullables (usá '' si no hay etiqueta) para no pasar el límite de
    // campos con unión del structured output.
    etiquetas: {
      type: 'object',
      properties: {
        neto: { type: 'string', description: 'Etiqueta literal del neto, o "" si no hay' },
        iva: { type: 'string', description: 'Etiqueta literal del IVA, o ""' },
        percepcionIva: { type: 'string', description: 'Etiqueta literal de la percepción de IVA, o ""' },
        percepcionIibb: { type: 'string', description: 'Etiqueta literal de la percepción de IIBB, o ""' },
        impuestosInternos: { type: 'string', description: 'Etiqueta literal de impuestos internos, o ""' },
        otros: { type: 'string', description: 'Etiqueta literal de otros, o ""' },
        total: { type: 'string', description: 'Etiqueta literal del total, o ""' },
      },
      required: ['neto', 'iva', 'percepcionIva', 'percepcionIibb', 'impuestosInternos', 'otros', 'total'],
      additionalProperties: false,
    },
    notasManuscritas: { type: ['string', 'null'], description: 'Lo agregado a mano sobre el comprobante impreso, transcripto corto: qué dice y junto a qué renglón. No cambia la carga. null si no hay.' },
    dudas: {
      type: 'array',
      description:
        'Preguntas para el operador sobre TODO lo que no puedas leer con total seguridad: un número borroso, una cantidad ambigua, letra manuscrita, un código cortado, un total que no cierra con los renglones. NO adivines esos datos: preguntá. Si está todo claro, devolvé un arreglo vacío.',
      items: {
        type: 'object',
        properties: {
          pregunta: { type: 'string', description: 'La pregunta concreta en español para que la persona la responda mirando el papel (ej "¿La cantidad del renglón 3 dice 12 o 72?")' },
          referencia: { type: ['string', 'null'], description: 'A qué se refiere: renglón y producto, o el dato del pie (ej "renglón 3: Fernet 750" / "percepción IIBB")' },
        },
        required: ['pregunta', 'referencia'],
        additionalProperties: false,
      },
    },
  },
  required: ['proveedor', 'comprobante', 'items', 'pieLiteral', 'impuestos', 'etiquetas', 'notasManuscritas', 'dudas'],
  additionalProperties: false,
} as const;

// La IA elige, para cada renglón sin match, cuál de los candidatos del catálogo
// es el mismo producto (o null si ninguno lo es claramente).
const ESQUEMA_SUGERENCIAS = {
  type: 'object',
  properties: {
    elecciones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          indice: { type: 'number', description: 'Índice del renglón tal como se lo pasé' },
          sku: { type: ['string', 'null'], description: 'SKU del candidato que es el MISMO producto, o null si ninguno lo es con seguridad' },
          motivo: { type: 'string', description: 'En pocas palabras por qué, para que la persona confirme' },
        },
        required: ['indice', 'sku', 'motivo'],
        additionalProperties: false,
      },
    },
  },
  required: ['elecciones'],
  additionalProperties: false,
} as const;

const ESQUEMA_PEDIDO = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          codigo: { type: ['string', 'null'], description: 'Código del artículo según el proveedor, si existe' },
          descripcion: { type: 'string', description: 'Descripción del producto tal como figura' },
          cantidad: { type: 'number', description: 'Cantidad pedida' },
          precio: { type: 'number', description: 'Precio unitario en pesos; 0 si no figura' },
        },
        required: ['codigo', 'descripcion', 'cantidad', 'precio'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

const ESQUEMA_EXTRACCION = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          codigo: { type: ['string', 'null'], description: 'Código del artículo según el proveedor, si existe' },
          descripcion: { type: 'string', description: 'Descripción del producto tal como figura' },
          precio: { type: 'number', description: 'Precio unitario sin IVA si está discriminado; el de lista si no' },
        },
        required: ['codigo', 'descripcion', 'precio'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

@Injectable()
export class ListasService {
  private readonly log = new Logger(ListasService.name);

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  async analizar(archivo: Express.Multer.File, proveedorId: string) {
    if (!archivo) throw new BadRequestException('Falta el archivo (campo "archivo")');
    const nombre = archivo.originalname.toLowerCase();

    let items: ItemExtraido[];
    let metodo: string;
    if (nombre.endsWith('.pdf')) {
      items = await this.extraerConIA(archivo, 'pdf');
      metodo = 'ia_pdf';
    } else if (nombre.endsWith('.txt')) {
      // texto extraído de catálogos grandes: se procesa en tandas
      items = await this.extraerTextoConIA(archivo.buffer.toString('utf8'));
      metodo = 'ia_texto';
    } else if (/\.(xlsx|xls|csv)$/.test(nombre)) {
      try {
        items = this.extraerExcelHeuristico(archivo.buffer);
        metodo = 'excel_heuristico';
      } catch (e) {
        // Formato raro: lo resuelve la IA si hay clave configurada
        items = await this.extraerConIA(archivo, 'excel');
        metodo = 'ia_excel';
      }
    } else {
      throw new BadRequestException('Formato no soportado: usar PDF, Excel o CSV');
    }

    const propuesta = await this.matchear(items, proveedorId);
    return {
      metodo,
      total: propuesta.length,
      conMatch: propuesta.filter((i) => i.match).length,
      items: propuesta,
    };
  }

  // Pedido armado en el portal del proveedor (carrito exportado a Excel/CSV):
  // extrae renglones CON CANTIDAD y los matchea contra el catálogo para
  // precargar una orden de compra sin retipear nada.
  async analizarPedido(archivo: Express.Multer.File, proveedorId: string) {
    if (!archivo) throw new BadRequestException('Falta el archivo (campo "archivo")');
    const nombre = archivo.originalname.toLowerCase();

    let items: ItemPedidoExtraido[];
    let metodo: string;
    if (/\.(xlsx|xls|csv)$/.test(nombre)) {
      try {
        items = this.extraerExcelPedidoHeuristico(archivo.buffer);
        metodo = 'excel_heuristico';
      } catch {
        items = await this.extraerPedidoConIA(archivo);
        metodo = 'ia_excel';
      }
    } else if (nombre.endsWith('.pdf')) {
      items = await this.extraerPedidoConIA(archivo, 'pdf');
      metodo = 'ia_pdf';
    } else {
      throw new BadRequestException('Formato no soportado: usar Excel, CSV o PDF');
    }

    const propuesta = await this.matchear(items, proveedorId);
    return {
      metodo,
      total: propuesta.length,
      conMatch: propuesta.filter((i) => i.match).length,
      items: propuesta,
    };
  }

  // FOTO de la factura/remito del proveedor → Claude Vision extrae encabezado,
  // renglones e impuestos; acá se matchea el proveedor (por CUIT) y los productos.
  // Devuelve la propuesta completa para la pantalla de revisión (no escribe nada).
  // acepta un archivo subido (multipart) o un buffer directo (bot de WhatsApp)
  // ---- LECTURA EN SEGUNDO PLANO ----
  // Leer una factura grande lleva minutos y el gateway corta la conexión a los
  // cinco: la pantalla mostraba "upstream error" con la lectura ya terminada
  // del lado del servidor (2026-09-07). Ahora la foto entra, se contesta al
  // instante con un id, y la pantalla pregunta por el resultado hasta que
  // está. Tarde lo que tarde, no se corta nada.
  async encolarComprobanteFoto(
    archivo: { buffer: Buffer; mimetype: string; originalname?: string },
    aclaraciones?: string,
    usuarioId?: string,
    extra?: { origenId?: string },
  ) {
    // Hasta 5 por persona a la vez (pedido del dueño: "cinco por carriles
    // distintos"). Más que eso es sospechoso de doble carga y satura la IA.
    if (usuarioId) {
      const { count } = await this.db
        .from('lecturas_comprobante')
        .select('id', { count: 'exact', head: true })
        .eq('usuario_id', usuarioId)
        .eq('estado', 'procesando')
        .gte('creado_en', new Date(Date.now() - 15 * 60_000).toISOString());
      if ((count ?? 0) >= 5) throw new BadRequestException('Ya hay 5 facturas leyéndose. Esperá a que termine alguna.');
    }
    const { data, error } = await this.db
      .from('lecturas_comprobante')
      .insert({
        estado: 'procesando',
        usuario_id: usuarioId ?? null,
        nombre_archivo: archivo.originalname ?? null,
        origen_id: extra?.origenId ?? null,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    const id = (data as any).id as string;

    // se procesa sin await: el HTTP vuelve ya
    const leer = (a: { buffer: Buffer; mimetype: string; originalname?: string }, lecturaId: string) => this.leerEn(lecturaId, a, aclaraciones);
    // UN PDF CON VARIOS COMPROBANTES (5/11/2026: la factura y su nota de crédito,
    // o dos facturas, escaneadas juntas): cada uno se lee por separado. El primero
    // queda en esta lectura; los demás aparecen solos en la bandeja. Si no se
    // puede saber en 45 s, o es uno solo, se lee el PDF entero como siempre. Una
    // relectura con aclaraciones no se vuelve a partir.
    void (async () => {
      let partes: ParteDelPdf[] | null = null;
      if (!aclaraciones?.trim() && !extra?.origenId) {
        partes = await Promise.race([
          separarComprobantes(archivo),
          new Promise<null>((r) => setTimeout(() => r(null), 45_000)),
        ]).catch((e) => { this.log.warn(`no se pudo ver si el PDF trae varios comprobantes: ${e?.message ?? e}`); return null; });
      }
      if (!partes) return leer(archivo, id);
      this.log.log(`lectura ${id}: el PDF trae ${partes.length} comprobantes (${partes.map((x) => `${x.tipo} ${x.numero || 's/n'} hojas ${x.hojas.join(',')}`).join(' · ')})`);
      await this.db.from('lecturas_comprobante').update({ nombre_archivo: partes[0].etiqueta }).eq('id', id);
      const tareas = [leer({ buffer: partes[0].buffer, mimetype: 'application/pdf', originalname: partes[0].etiqueta }, id)];
      for (const parte of partes.slice(1)) {
        const { data: otra, error: errorOtra } = await this.db
          .from('lecturas_comprobante')
          .insert({ estado: 'procesando', usuario_id: usuarioId ?? null, nombre_archivo: parte.etiqueta })
          .select('id')
          .single();
        if (errorOtra || !otra) { this.log.warn(`no se pudo abrir la lectura de «${parte.etiqueta}»: ${errorOtra?.message}`); continue; }
        tareas.push(leer({ buffer: parte.buffer, mimetype: 'application/pdf', originalname: parte.etiqueta }, (otra as any).id));
      }
      return Promise.all(tareas);
    })();

    return { lecturaId: id, estado: 'procesando' as const };
  }

  // Lee un comprobante y deja el resultado (o el error) en su lectura.
  private leerEn(lecturaId: string, archivo: { buffer: Buffer; mimetype: string; originalname?: string }, aclaraciones?: string) {
    return this.analizarComprobanteFoto(archivo, aclaraciones)
      .then((resultado) =>
        this.db.from('lecturas_comprobante')
          .update({ estado: 'listo', resultado, terminado_en: new Date().toISOString() })
          .eq('id', lecturaId),
      )
      .catch((e) => {
        const msg = e?.response?.message ?? e?.message ?? 'No se pudo leer el comprobante';
        this.log.warn(`lectura ${lecturaId} falló: ${msg}`);
        return this.db.from('lecturas_comprobante')
          .update({ estado: 'error', error: String(msg).slice(0, 500), terminado_en: new Date().toISOString() })
          .eq('id', lecturaId);
      });
  }

  /**
   * LOS OTROS COMPROBANTES DEL MISMO PDF (5/11/2026). Ana tenía abierta la
   * factura de Glorilact, le pidió dos veces al chat la nota de crédito que
   * venía en la página 2 y el chat le contestó las dos veces «cargala aparte».
   * Leandro: «otra vez lo mismo, otra vez que la cargue aparte».
   *
   * Lee aparte cada comprobante del PDF que NO es el de esta lectura y lo deja
   * en la bandeja, sin subir nada de nuevo. Lo pide el chat de la factura.
   */
  async leerOtrosComprobantes(lecturaId: string, usuarioId?: string, o: { esperar?: boolean } = {}) {
    const nada = { leidos: [] as string[], yaEstaban: [] as string[] };
    const { data } = await this.db.from('lecturas_comprobante').select('resultado, nombre_archivo, usuario_id').eq('id', lecturaId).maybeSingle();
    const lectura = data as any;
    const ruta = lectura?.resultado?.archivoUrl as string | undefined;
    if (!ruta || !/\.pdf$/i.test(ruta)) return { ...nada, motivo: 'sin-pdf' as const };
    const { data: file, error } = await this.db.storage.from('comprobantes').download(ruta);
    if (error || !file) return { ...nada, motivo: 'sin-original' as const };
    const partes = await separarComprobantes({
      buffer: Buffer.from(await file.arrayBuffer()),
      mimetype: 'application/pdf',
      originalname: nombreSinParte(lectura?.nombre_archivo ?? ruta.split('/').pop()),
    });
    if (!partes) return { ...nada, motivo: 'uno-solo' as const };

    const quien = usuarioId ?? lectura?.usuario_id ?? null;
    const hace7d = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    const leidos: string[] = [];
    const yaEstaban: string[] = [];
    const tareas: Promise<unknown>[] = [];
    for (const parte of otrosComprobantes(partes, lectura?.resultado?.comprobante?.numero)) {
      const rotulo = rotuloDelComprobante(parte);
      // si ya se leyó aparte (alguien lo pidió antes), no se lee dos veces
      const { data: existentes } = await this.db
        .from('lecturas_comprobante')
        .select('id')
        .eq('nombre_archivo', parte.etiqueta)
        .is('descartada_en', null)
        .neq('estado', 'error')
        .gte('creado_en', hace7d)
        .limit(1);
      if ((existentes ?? []).length) { yaEstaban.push(rotulo); continue; }
      const { data: nueva, error: errorNueva } = await this.db
        .from('lecturas_comprobante')
        .insert({ estado: 'procesando', usuario_id: quien, nombre_archivo: parte.etiqueta })
        .select('id')
        .single();
      if (errorNueva || !nueva) { this.log.warn(`no se pudo abrir la lectura de «${parte.etiqueta}»: ${errorNueva?.message}`); continue; }
      leidos.push(rotulo);
      tareas.push(this.leerEn((nueva as any).id, { buffer: parte.buffer, mimetype: 'application/pdf', originalname: parte.etiqueta }));
    }
    this.log.log(`lectura ${lecturaId}: del mismo PDF se leen aparte ${leidos.join(', ') || 'ninguno'}${yaEstaban.length ? ` · ya estaban ${yaEstaban.join(', ')}` : ''}`);
    if (o.esperar) await Promise.all(tareas);
    return { leidos, yaEstaban };
  }

  // BANDEJA DE LECTURA: lo que se cargó en las últimas 24 h y no se descartó.
  // Dueños y gerentes ven todo; el resto, lo suyo.
  async bandejaLecturas(usuarioId?: string, rol?: string) {
    const hace24h = new Date(Date.now() - 24 * 3600_000).toISOString();
    const hace7d = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    const q = this.db
      .from('lecturas_comprobante')
      .select('id, estado, error, creado_en, terminado_en, nombre_archivo, abierta_en, origen_id, usuario_id, resultado')
      .is('descartada_en', null)
      // Las que llegaron por la casilla de compras (sin usuario) esperan hasta
      // 7 días a que alguien las abra: nadie las subió, así que nadie las está
      // esperando en la pantalla (3/11/2026).
      .or(`creado_en.gte.${hace24h},and(usuario_id.is.null,abierta_en.is.null,creado_en.gte.${hace7d})`)
      .order('creado_en', { ascending: false })
      .limit(60);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    // Dueños y gerentes ven todo; el resto, lo suyo y lo que llegó por la
    // casilla de compras, que es de todos los que cargan facturas.
    const todas = !(rol === 'dueno' || rol === 'gerente') && usuarioId
      ? ((data ?? []) as any[]).filter((l) => l.usuario_id === usuarioId || !l.usuario_id)
      : ((data ?? []) as any[]);
    // A MANO (19/11/2026): el número, el pie y los renglones se escriben en la
    // pantalla y viven en el borrador; la bandeja los muestra de ahí
    const visibles = todas.slice(0, 30);
    const idsAMano = visibles.filter((l) => l.resultado?.aMano).map((l) => l.id);
    const escrito = new Map<string, any>();
    if (idsAMano.length) {
      const { data: bs } = await this.db.from('lecturas_comprobante')
        .select('id, form:borrador->form, pie:borrador->pie, agregados:borrador->agregados').in('id', idsAMano);
      for (const b of (bs ?? []) as any[]) escrito.set(b.id, b);
    }
    return visibles.map((l) => {
      const r = l.resultado ?? {};
      const b = escrito.get(l.id);
      const colgada = l.estado === 'procesando' && Date.now() - new Date(l.creado_en).getTime() > 12 * 60_000;
      return {
        id: l.id,
        estado: colgada ? 'error' : l.estado,
        error: colgada ? 'La lectura se interrumpió. Volvé a cargarla.' : l.error ?? null,
        creadoEn: l.creado_en,
        terminadoEn: l.terminado_en,
        nombreArchivo: l.nombre_archivo,
        abiertaEn: l.abierta_en,
        releida: !!l.origen_id,
        porMail: !l.usuario_id && /^Mail · /.test(l.nombre_archivo ?? ''),
        aMano: !!r.aMano,
        resumen: l.estado === 'listo' ? {
          proveedor: r.proveedor?.match?.nombre ?? r.proveedor?.detectado?.nombre ?? null,
          numero: (r.aMano ? b?.form?.comprobante?.numero : null) ?? r.comprobante?.numero ?? null,
          renglones: r.aMano ? (Array.isArray(b?.agregados) ? b.agregados.length : 0) : (r.items ?? []).length,
          dudas: (r.dudas ?? []).length,
          total: (r.aMano && b?.pie && 'total' in b.pie ? b.pie.total : null) ?? r.impuestos?.total ?? null,
          demora: r.demora?.total ?? null,
        } : null,
      };
    });
  }

  // El documento original de una lectura, para verlo al lado de lo leído
  // cuando se abre desde la bandeja (la foto ya no está en el navegador).
  async originalDeLectura(id: string) {
    const { data } = await this.db.from('lecturas_comprobante').select('resultado').eq('id', id).maybeSingle();
    const ruta = (data as any)?.resultado?.archivoUrl as string | undefined;
    if (!ruta) throw new BadRequestException('Esta lectura no tiene el original guardado');
    const { data: firmada, error } = await this.db.storage.from('comprobantes').createSignedUrl(ruta, 3600);
    if (error || !firmada?.signedUrl) throw new BadRequestException('No se pudo abrir el original');
    return { url: firmada.signedUrl, esPdf: /\.pdf$/i.test(ruta) };
  }

  // LA FACTURA A MEDIO CARGAR SE GUARDA SOLA (Leandro, 3/11/2026: «no tomó los
  // cambios viejos; cuando modificamos algo hay que hacer todo otra vez»). Se
  // guarda solo lo que la persona cambió, renglón por renglón, contra lo que
  // leyó el sistema (lo arma app/lib/borrador-factura.ts en el panel). Al abrir,
  // la lectura se interpreta con las reglas de hoy y encima van esos cambios.
  async guardarBorrador(id: string, borrador: any, usuarioId?: string) {
    const b = borrador && typeof borrador === 'object' ? borrador : null;
    const limpio = b ? {
      renglones: Array.isArray(b.renglones) ? b.renglones.slice(0, 500) : [],
      pie: b.pie && typeof b.pie === 'object' && !Array.isArray(b.pie) ? b.pie : {},
      cambios: Array.isArray(b.cambios) ? b.cambios.slice(0, 1000) : [],
      // proveedor, sucursal, número y remarcación elegidos en la pantalla
      form: b.form && typeof b.form === 'object' && !Array.isArray(b.form) ? b.form : {},
      // los renglones agregados en la pantalla, enteros (13/11/2026)
      // (19/11/2026: en una factura cargada a mano TODOS los renglones son agregados; 100 cortaba callado)
      agregados: Array.isArray(b.agregados) ? b.agregados.filter((a: any) => a && typeof a === 'object' && a.agregado).slice(0, 400) : [],
    } : null;
    const vacio = !limpio || (!limpio.renglones.length && !Object.keys(limpio.pie).length && !limpio.cambios.length && !Object.keys(limpio.form).length && !limpio.agregados.length);
    const { error } = await this.db
      .from('lecturas_comprobante')
      .update({ borrador: vacio ? null : limpio, borrador_en: vacio ? null : new Date().toISOString(), borrador_por: vacio ? null : usuarioId ?? null })
      .eq('id', id);
    if (error) throw new BadRequestException(`No se pudo guardar el avance de la factura: ${error.message}`);
    return { ok: true, guardado: !vacio };
  }

  // Lo guardado de una lectura, con quién y cuándo. Si algo falla (la columna
  // todavía no existe, por ejemplo), la lectura se abre igual, sin borrador.
  private async borradorDe(id: string) {
    try {
      const { data, error } = await this.db
        .from('lecturas_comprobante')
        .select('borrador, borrador_en, autor:usuarios!lecturas_comprobante_borrador_por_fkey(nombre)')
        .eq('id', id)
        .maybeSingle();
      if (error || !(data as any)?.borrador) return null;
      const d = data as any;
      return { ...d.borrador, en: d.borrador_en ?? null, por: d.autor?.nombre ?? null };
    } catch {
      return null;
    }
  }

  async marcarLectura(id: string, campo: 'abierta_en' | 'descartada_en') {
    const { error } = await this.db.from('lecturas_comprobante').update({ [campo]: new Date().toISOString() }).eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Volver a leer con aclaraciones una lectura abierta desde la bandeja: el
  // original está en el bucket, no hace falta volver a subir la foto.
  async releerConAclaraciones(id: string, aclaraciones: string, usuarioId?: string) {
    const { data } = await this.db.from('lecturas_comprobante').select('resultado, nombre_archivo').eq('id', id).maybeSingle();
    const ruta = (data as any)?.resultado?.archivoUrl as string | undefined;
    if (!ruta) throw new BadRequestException('Esa lectura no tiene el original guardado: volvé a subir la foto');
    const { data: file, error } = await this.db.storage.from('comprobantes').download(ruta);
    if (error || !file) throw new BadRequestException('No se pudo recuperar el original: volvé a subir la foto');
    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = (ruta.split('.').pop() ?? 'jpg').toLowerCase();
    const mimetype = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return this.encolarComprobanteFoto(
      { buffer, mimetype, originalname: (data as any)?.nombre_archivo ?? ruta.split('/').pop() },
      aclaraciones, usuarioId, { origenId: id },
    );
  }

  // La pantalla pregunta por acá cada pocos segundos.
  async estadoLecturaComprobante(id: string) {
    const { data, error } = await this.db
      .from('lecturas_comprobante')
      .select('estado, resultado, error, creado_en, descartada_en')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException('Esa lectura no existe');
    // ya registrada o sacada de la bandeja (26/11/2026): la pantalla no la reabre sola como «a medias»
    const descartada = !!(data as any).descartada_en;
    const d = data as any;
    // una lectura que quedó colgada (el contenedor se reinició a mitad) no
    // puede dejar la pantalla girando para siempre
    if (d.estado === 'procesando' && Date.now() - new Date(d.creado_en).getTime() > 12 * 60_000) {
      return { estado: 'error', message: 'La lectura se interrumpió. Probá de nuevo con la misma foto.' };
    }
    if (d.estado === 'listo') return { estado: 'listo', ...(await this.actualizarLectura(d.resultado ?? {})), borrador: await this.borradorDe(id), descartada };
    if (d.estado === 'error') return { estado: 'error', message: d.error ?? 'No se pudo leer el comprobante' };
    return { estado: 'procesando' };
  }

  // Una factura leída ayer se abre hoy con las reglas de HOY. La interpretación
  // de cada renglón (descuento, peso, bulto) se guardó con las reglas del
  // momento de la lectura; si después se corrigió una regla —el 15/9/2026 la
  // mayonesa de Distri Sur quedaba "9,5 kg" en vez de 10 unidades con 5% off—
  // la lectura vieja seguiría mostrando el error. Se rehace sobre la lectura
  // cruda del renglón, que quedó guardada, y se trae la alícuota del catálogo.
  // LA NOTA DE CRÉDITO SE VINCULA SOLA (4/11/2026): de las facturas del
  // proveedor que esperan su NC, la que la NC nombra como asociada; si no
  // nombra ninguna, la más vieja que espera.
  private async facturaQueEsperaNc(proveedorId: string, asociada?: string | null) {
    const { data } = await this.db.from('facturas_proveedor')
      .select('id, numero, monto, espera_nc_motivo, creado_en')
      .eq('proveedor_id', proveedorId).eq('espera_nc', true).eq('tipo', 'factura').neq('estado', 'anulada')
      .order('creado_en', { ascending: true });
    const lista = (data ?? []) as any[];
    if (!lista.length) return null;
    const soloDigitos = (s: unknown) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');
    const pedida = soloDigitos(asociada);
    const f = (pedida && lista.find((x) => soloDigitos(x.numero) === pedida)) || lista[0];
    return { id: f.id, numero: f.numero, monto: Number(f.monto), motivo: f.espera_nc_motivo ?? null, porNumero: !!pedida && soloDigitos(f.numero) === pedida };
  }

  // Las percepciones que el proveedor cobra siempre, en % del neto (promedio de
  // sus últimas 6 facturas registradas). Con eso la pantalla de compras avisa
  // "este proveedor siempre cobra IIBB 5%" cuando una factura no lo trae.
  private async impuestosHabituales(proveedorId?: string | null) {
    if (!proveedorId) return null;
    const { data } = await this.db.from('facturas_proveedor')
      .select('neto, percepcion_iva, percepcion_iibb, impuestos_internos')
      .eq('proveedor_id', proveedorId).gt('neto', 0)
      .order('creado_en', { ascending: false }).limit(6);
    const filas = (data ?? []) as any[];
    if (!filas.length) return null;
    const prom = (k: string) => Math.round((filas.reduce((a, f) => a + Number(f[k] ?? 0) / Number(f.neto), 0) / filas.length) * 10000) / 100;
    return { facturas: filas.length, percepcionIva: prom('percepcion_iva'), percepcionIibb: prom('percepcion_iibb'), impuestosInternos: prom('impuestos_internos') };
  }

  private async actualizarLectura(resultado: any) {
    resultado.impuestosHabituales = await this.impuestosHabituales(resultado?.proveedor?.match?.id).catch(() => null);
    const items = Array.isArray(resultado?.items) ? resultado.items : [];
    for (const i of items) {
      if (i?.descripcion == null) continue;
      i.cantidad = numeroLeido(i.cantidad);
      i.precio = numeroLeido(i.precio);
      i.importe = numeroLeido(i.importe);
      // el detector de bultos también se corrige (el "12 x" de Arcor): gana el
      // texto. Lo que el texto no dice es del modelo (o de un detector viejo).
      // con el costo del producto vinculado: «CAJA X 2 EST X 3» son 6 si la casa vende la botella (21/11/2026)
      const bulto = bultoDelRenglon(String(i.descripcion ?? ''), i.unidadesPorBulto, { precio: numeroLeido(i.precio), costoCatalogo: i.match?.costoActual ?? null });
      // la tabla lee las unidades por bulto del renglón: tiene que ser el mismo número que se interpreta
      if (bulto.anidado) i.unidadesPorBulto = bulto.unidadesPorBulto;
      // el panel dice "la descripción dice ×14" solo si el texto lo dice
      // (6/10/2026); las lecturas guardadas antes no traen el origen
      i.bultoOrigen = bulto.origen;
      i.interpretado = interpretarLecturaSegura({
        descripcion: String(i.descripcion ?? ''),
        cantidad: numeroLeido(i.cantidad),
        precio: numeroLeido(i.precio),
        importe: numeroLeido(i.importe),
        unidadesPorBulto: bulto.unidadesPorBulto,
        bultoOrigen: bulto.origen,
        // las lecturas de antes del 6/10/2026 no tienen estas columnas
        bultos: numeroLeido(i.bultos),
        unidadesSueltas: numeroLeido(i.unidadesSueltas),
        bonificacionPct: Math.abs(Number(i.bonificacionPct)) > 0 ? Math.min(100, Math.abs(Number(i.bonificacionPct))) : null,
        esDescuento: !!i.esDescuento,
        kg: Number(i.kg) > 0 ? Number(i.kg) : null,
        // queso o fiambre lo dice el papel o el producto vinculado (10/11/2026)
        puedePorPeso: puedeVendersePorPesoConCatalogo(String(i.descripcion ?? ''), i.match),
        // la presentación del producto vinculado se recalcula (el detector mejora)
        unidadesDelCatalogo: (i.match?.nombre ? unidadesDeLaPresentacion(String(i.match.nombre)) : null) ?? (Number(i.unidadesDelCatalogo) > 1 ? Number(i.unidadesDelCatalogo) : null),
        costoCatalogo: i.match?.costoActual ?? null,
        vinculoSugerido: !!i.match?.sugerido,
      });
      // la variación se rehace con la unidad decidida HOY (los Doritos salían −93,9%)
      if (i.match) i.match.variacionPct = variacionDelRenglon(i.precio, i.interpretado, i.match.costoActual) ?? i.match.variacionPct ?? null;
    }
    const skus = [...new Set(items.map((i: any) => i?.match?.sku).filter(Boolean))] as string[];
    if (skus.length) {
      const { data: alics } = await this.db.from('productos').select('sku, alicuota_iva').in('sku', skus);
      const porSku = new Map(((alics ?? []) as any[]).map((r) => [r.sku, r.alicuota_iva != null ? Number(r.alicuota_iva) : null]));
      for (const i of items) if (i?.match?.sku) i.match.alicuotaCatalogo = porSku.get(i.match.sku) ?? null;
    }
    // se rehace al abrir: lo que se registró después de leer también cuenta
    await this.marcarVinculosRegistrados(items, resultado?.proveedor?.match?.id);
    return resultado;
  }

  // Las reglas activas que administración guardó desde el chat de la factura
  // (proveedor_reglas_lectura). Best-effort: sin reglas se lee igual.
  private async reglasDeLectura(proveedorId: string): Promise<string[]> {
    const { data } = await this.db
      .from('proveedor_reglas_lectura')
      .select('regla')
      .eq('proveedor_id', proveedorId)
      .eq('activa', true)
      .order('creada_en', { ascending: true })
      .limit(30);
    return ((data ?? []) as any[]).map((r) => String(r.regla ?? '').trim()).filter(Boolean);
  }

  /**
   * YA SE REGISTRÓ ASÍ (17/11/2026). El control de marca de «antes de registrar»
   * (10/11: 18 Jorgito entraron como Cachafaz) pregunta «el papel dice «ultra» y
   * el producto vinculado es «Leche La Serenísima…». ¿Es el mismo producto?» en
   * cada renglón donde la primera palabra del papel no es la marca del producto.
   * En La Serenísima eso es casi toda la factura («LECHE LS ULTRA…», «QUESO LS
   * FINL…»): el 17/11 Ana contestó «está bien» 16 veces en dos facturas, por
   * artículos que ya había registrado igual hasta cinco veces.
   *
   * Cada renglón vinculado queda con «registradoAsi»: en cuántos comprobantes
   * de ESTE proveedor ya se registró ESTE texto del papel con ESTE producto. La
   * pantalla deja de preguntar por la marca cuando son dos o más. Solo lee; si
   * falla, todo queda en 0 y se pregunta como siempre.
   */
  private async marcarVinculosRegistrados(items: any[], proveedorId?: string | null) {
    const vinculados = (items ?? []).filter((i) => i?.match?.sku);
    for (const i of vinculados) i.match.registradoAsi = 0;
    if (!proveedorId || !vinculados.length) return;
    try {
      const skus = [...new Set(vinculados.map((i) => String(i.match.sku)))];
      const prods = await enLotes<{ id: string; sku: string }>(skus, (lote) => this.db.from('productos').select('id, sku').in('sku', lote));
      const idDe = new Map(prods.map((p) => [p.sku, p.id]));
      const ids = [...new Set(prods.map((p) => p.id))];
      if (!ids.length) return;
      const historial = await enLotes<{ descripcion: string | null; producto_id: string; numero: string | null; fecha: string | null }>(ids, (lote) =>
        this.db.from('compras_historial').select('descripcion, producto_id, numero, fecha').eq('proveedor_id', proveedorId).eq('es_descuento', false).in('producto_id', lote));
      const comprobantes = new Map<string, Set<string>>();
      for (const h of historial) {
        const k = `${claveArticulo(h.descripcion)}|${h.producto_id}`;
        comprobantes.set(k, (comprobantes.get(k) ?? new Set<string>()).add(String(h.numero ?? h.fecha ?? '')));
      }
      for (const i of vinculados) {
        i.match.registradoAsi = comprobantes.get(`${claveArticulo(i.descripcion)}|${idDe.get(String(i.match.sku))}`)?.size ?? 0;
      }
    } catch (e: any) {
      this.log.warn(`vínculos ya registrados de ${proveedorId}: ${e?.message ?? e}`);
    }
  }

  // El proveedor de un comprobante que no dice de quién es, por los artículos
  // que trae (17/11/2026). Solo lee las fichas ya aprendidas.
  private async proveedorPorSusArticulos(items: any[], candidatos: { id: string; razon_social: string; cuit?: string | null }[]) {
    const claves = (items ?? []).filter((i) => !i?.esDescuento).map((i) => claveArticulo(i?.descripcion)).filter(Boolean);
    if (claves.length < 2) return null;
    const conocidos = await traerTodo<ArticuloConocido>((d, h) => this.db.from('proveedor_articulos').select('proveedor_id, clave').order('id').range(d, h));
    const r = proveedorPorArticulos(claves, conocidos);
    const p = r ? candidatos.find((c) => c.id === r.proveedorId) : null;
    if (!r || !p) return null;
    this.log.log(`proveedor por sus artículos: ${p.razon_social} · ${r.coinciden} de ${r.de} renglones`);
    return { ...p, metodo: 'articulos' as const, coinciden: r.coinciden, de: r.de };
  }

  // Los CUIT de ODB (uno por razón social que factura): ARCA_CUIT, ARCA_CUIT_SANTA_INES…
  private cuitsPropios(): string[] {
    return Object.entries(process.env)
      .filter(([k, v]) => /^ARCA_CUIT(_|$)/.test(k) && v)
      .map(([, v]) => String(v).replace(/\D/g, ''));
  }

  /** El original al bucket privado; null si no se pudo (no frena nada). También la foto de un remito (carpeta 'remitos'). */
  async guardarOriginal(archivo: { buffer: Buffer; mimetype: string }, esPdf: boolean, carpeta: 'facturas' | 'remitos' = 'facturas'): Promise<string | null> {
    try {
      const ext = esPdf ? 'pdf' : (archivo.mimetype.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const ruta = `${carpeta}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
      const { error: errSubida } = await this.db.storage
        .from('comprobantes')
        .upload(ruta, archivo.buffer, { contentType: esPdf ? 'application/pdf' : archivo.mimetype });
      return errSubida ? null : ruta;
    } catch {
      return null;
    }
  }

  /**
   * LA FACTURA CARGADA A MANO (19/11/2026, compras/lectura-manual.ts): una
   * lectura que nace lista y sin renglones, para escribirlos en la pantalla de
   * la factura. De cero (con o sin el original) o de una factura ya leída cuyos
   * renglones no sirven: esa sale de la bandeja y la nueva se queda con todo lo
   * demás (proveedor, número, fecha, impuestos, original). No llama a la IA.
   */
  async crearLecturaAMano(
    b: { desdeLecturaId?: string; proveedorId?: string; comprobante?: any; impuestos?: unknown },
    archivo?: { buffer: Buffer; mimetype: string; originalname?: string } | null,
    usuarioId?: string,
  ) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let desde: { id: string; resultado: any; nombre: string | null } | null = null;
    if (b?.desdeLecturaId) {
      if (!uuid.test(String(b.desdeLecturaId))) throw new BadRequestException('Lectura inválida');
      const { data, error } = await this.db.from('lecturas_comprobante')
        .select('id, estado, resultado, nombre_archivo').eq('id', b.desdeLecturaId).maybeSingle();
      if (error) throw new BadRequestException(error.message);
      if (!data) throw new BadRequestException('Esa lectura no existe');
      desde = { id: (data as any).id, resultado: (data as any).estado === 'listo' ? (data as any).resultado ?? {} : {}, nombre: (data as any).nombre_archivo ?? null };
    }
    let proveedor: { id: string; razon_social: string; cuit: string | null } | null = null;
    if (b?.proveedorId) {
      if (!uuid.test(String(b.proveedorId))) throw new BadRequestException('Proveedor inválido');
      const { data } = await this.db.from('proveedores').select('id, razon_social, cuit').eq('id', b.proveedorId).maybeSingle();
      if (!data) throw new BadRequestException('Ese proveedor no existe');
      proveedor = data as any;
    }
    let archivoUrl: string | null = null;
    if (archivo?.buffer?.length) {
      const esPdf = /\.pdf$/i.test(archivo.originalname ?? '') || archivo.mimetype === 'application/pdf';
      if (!esPdf && !/^image\//.test(archivo.mimetype)) throw new BadRequestException('El original tiene que ser una foto o un PDF');
      archivoUrl = await this.guardarOriginal(archivo, esPdf);
      if (!archivoUrl) throw new BadRequestException('No se pudo guardar el original. Probá de nuevo, o cargala sin el archivo.');
    }
    const resultado = resultadoAMano({
      desde: desde ? { id: desde.id, resultado: desde.resultado } : null,
      proveedor,
      comprobante: b?.comprobante && typeof b.comprobante === 'object' ? b.comprobante : null,
      impuestos: b?.impuestos,
      archivoUrl,
    });
    const ahora = new Date().toISOString();
    const { data, error } = await this.db.from('lecturas_comprobante')
      .insert({
        estado: 'listo',
        resultado,
        terminado_en: ahora,
        usuario_id: usuarioId ?? null,
        nombre_archivo: nombreAMano(desde?.nombre ?? archivo?.originalname ?? null),
        origen_id: desde?.id ?? null,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    // la leída sale de la bandeja: no puede quedar para registrarse dos veces
    if (desde) await this.db.from('lecturas_comprobante').update({ descartada_en: ahora }).eq('id', desde.id);
    this.log.log(`lectura ${(data as any).id}: cargada a mano${desde ? ` desde ${desde.id} (${resultado.aMano.renglonesDeLaIa} renglones de la IA fuera)` : ''}${archivoUrl ? ' · con original' : ''}`);
    return { lecturaId: (data as any).id as string };
  }

  async analizarComprobanteFoto(archivo: { buffer: Buffer; mimetype: string; originalname?: string }, aclaraciones?: string) {
    if (!archivo?.buffer) throw new BadRequestException('Falta el archivo');
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException('La lectura por foto necesita ANTHROPIC_API_KEY en apps/api/.env');
    }
    const nombre = (archivo.originalname ?? '').toLowerCase();
    const esPdf = nombre.endsWith('.pdf') || archivo.mimetype === 'application/pdf';
    const mediaType = esPdf ? null : (archivo.mimetype as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif');
    if (!esPdf && !/^image\/(jpeg|png|webp|gif)$/.test(archivo.mimetype)) {
      throw new BadRequestException('Formato no soportado: foto (JPG/PNG) o PDF');
    }
    // Límite de la IA: 32 MB por PDF. Si se pasa, avisamos claro en vez de un 500.
    if (esPdf && archivo.buffer.length > 32 * 1024 * 1024) {
      throw new BadRequestException('El PDF es muy pesado (máx. 32MB). Mandalo comprimido o sacale una foto.');
    }

    // Guardamos el comprobante original en el bucket privado: cuando se registre
    // la factura queda vinculado y se puede volver a ver siempre. Best-effort.
    const archivoUrl = await this.guardarOriginal(archivo, esPdf);

    const claude = new Anthropic();
    // Las instrucciones son idénticas en cada factura (~9k tokens): van al
    // system con caché. Antes viajaban en el mensaje, DESPUÉS de la imagen —y
    // como la imagen cambia siempre, nunca podían cachearse.
    const instrucciones =
          'Este es un comprobante de COMPRA argentino de un almacén (factura A/B/C, remito o ticket; puede ser una foto de celular). El pie de impuestos puede estar denso o desalineado (típico en cigarrillos, bebidas y otros regímenes especiales). Seguí estos pasos EN ORDEN.\n\n' +
          'PASO 1 — Encabezado y renglones. Extraé emisor + CUIT, tipo/número/fecha/condición de venta y TODOS los renglones: código, descripción (que EMPIECE por la marca cuando se vea), cantidad, precio unitario de la columna PRE.UNIT tal cual figura, y el % de IVA del renglón si el comprobante lo imprime (columna IVA/Alic.: 21, 10.5, 27 — es común que una misma factura mezcle 21% y 10,5%). NO uses PRE.VTA.PUBLICO ni la columna IMPORTE.\n\n' +
          'PASO 1 QUINQUIES — El importe del renglón manda. Copiá SIEMPRE la columna Importe/Subtotal de cada renglón en "importe". Es común que el proveedor mande mercadería sin cargo: el precio unitario aparece lleno (porque es el de lista) pero el importe del renglón es 0,00, a veces con un "-100" en la columna de descuento. Ese renglón ES mercadería y entra al stock; lo que no se paga es su importe. No lo confundas con un renglón de descuento.\n\n' +
          'PASO 1 QUATER — Renglones de descuento. Muchas facturas traen, JUSTO DEBAJO del renglón de mercadería, otro renglón que es una rebaja sobre ese: "Desc. 42.86% - MANOS NEGRAS Malbec CJ x6", con importe NEGATIVO. Marcá esos con esDescuento=true y copiá el importe como viene, en negativo. NO son mercadería y NO entran al stock. Repetí la descripción completa tal cual, incluyendo el nombre del producto que descuentan, porque es lo único que permite saber a qué renglón se aplica. Un renglón de mercadería con precio 0,00 NO es un descuento: es mercadería sin cargo (bonificada).\n\n' +
          'PASO 1 QUATER-BIS — Descuentos de GRUPO. Algunos proveedores (Coca-Cola y otras distribuidoras) ponen un renglón de descuento que NO nombra un producto sino que aplica a TODO un grupo de renglones de arriba a la vez, y trae su porcentaje en el texto: "Px mágico $12.000 MP = 17.2%" (aplica a todos los packs de 600ml y 354ml de arriba), "ZA 1 AQ 1.5L= 24.3% Trasl" (aplica a todas las Aquarius 1.5L de arriba). Igual: esDescuento=true, importe NEGATIVO tal cual, y transcribí la descripción COMPLETA con su porcentaje. Ese renglón va SIEMPRE justo después del grupo al que corresponde; no lo muevas ni lo fusiones con la mercadería.\n\n' +
          'PASO 1 QUATER-TER — Devoluciones. A veces la factura trae mercadería que VUELVE al proveedor (rota, vencida, rechazada en la entrega, envases): un renglón con el PRODUCTO y su cantidad, pero en negativo, a veces con "DEV.", "DEVOLUCIÓN" o "RECHAZO" en el texto. NO es un descuento: no rebaja a otro renglón, es producto que sale. Marcá esDescuento=false, copiá la cantidad CON SU SIGNO NEGATIVO (ej -2), el precio unitario y el importe tal cual (negativo), y transcribí la descripción completa con la palabra DEV/DEVOLUCIÓN si el papel la tiene. Un descuento dice "Desc.", "Bonif." o trae un %; una devolución nombra el producto y sus unidades.\n\n' +
          'PASO 1 TER-0 — La columna de BONIFICACIÓN NUNCA se saltea (Leandro, 3/11/2026: «nunca más te pases una bonificación»). Si el comprobante tiene una columna BONIF / % BON / DTO / DESC / % DESC por renglón, copiá su valor en bonificacionPct en CADA renglón que tenga algo en esa columna, aunque sean muchos renglones seguidos con el mismo %. Controlalo con la cuenta: cantidad × precio × (1 − bonificación) tiene que dar el importe del renglón; si el importe es menor que cantidad × precio, buscá la bonificación en la fila antes de seguir. La bonificación baja el PRECIO: la cantidad es la que dice el papel y no se cambia por eso.\n\n' +
          'PASO 1 TER — Bonificaciones. Es MUY común que el mismo producto aparezca DOS veces: un renglón con cargo y otro sin cargo (bonificado). Si hay columna BONIF / % BON / DTO, copiá su valor en bonificacionPct del renglón; 100 significa que ese renglón no se paga. El precio de lista suele estar impreso igual en los dos renglones, así que sin la bonificación es imposible distinguirlos: no la omitas.\n\n' +
          'PASO 1 BIS — Bultos. Muchos renglones se facturan POR BULTO (caja, pack, display) y no por unidad suelta. Es la diferencia entre cargar 84 cajones y cargar 2.016 botellas. Si la descripción o alguna columna dice cuántas unidades trae el bulto —"CORONA 355 X 24B" son 24, "PACK X 6" son 6, "CAJA X 12" son 12, "CJ x 6" son 6, "CJx12" son 12, "BOX X 6" son 6— ponelo en unidadesPorBulto de ESE renglón. Si no se puede saber, poné 0 y NO lo adivines: el tamaño del envase (355cc, 750cc, 1,5L) NUNCA es la cantidad de unidades del bulto, y la cantidad del renglón tampoco. unidadesPorBulto es lo que trae la caja, NO la unidad de la cantidad: la cantidad y el precio se copian siempre tal cual están en el papel, y el sistema decide si hay que convertir. Si el papel trae columnas separadas de BULTOS y UNIDADES (ej. "2 bultos, 0 unidades" de una caja de 14), copialas en bultos y unidadesSueltas de ese renglón: es lo que prueba si la cantidad son cajas o unidades.\n\n' +
          'PASO 1 SEPTIES — CIGARRILLOS Y TABACO (los impuestos vienen impresos en cada renglón). Los distribuidores de cigarrillos imprimen por renglón varias columnas de plata: «Neto», «Iva», «Imp Int Uni» (el impuesto interno por unidad), «Precio Unit» (la suma de las tres) y «Total» (cantidad × Precio Unit). Copiá lo que dice el papel: en "precio" va «Precio Unit», en "importe" va «Total», en "alicuotaIva" va 21, y en "impuestoInternoUnitario" va la columna «Imp Int Uni» de ESE renglón tal cual. NO pongas la columna «Neto» en "precio". Los renglones que no son tabaco en esa misma factura (golosinas, barras de cereal, encendedores) traen «Imp Int Uni» vacío: impuestoInternoUnitario = 0. En el pie, «Subtotal» es el neto, «Imp. Internos» va a impuestosInternos y «Perc IIBB» a percepcionIibb; es normal que el IVA sea chico frente al total y que los renglones sumen mucho más que el subtotal: NO es un error y NO dejes una duda por eso. Un renglón suelto debajo de otro, sin precio ni total (el detalle de lo que trae un combo), no es mercadería aparte: no lo cargues como renglón.\n\n' +
          'PASO 1 SEXTIES — Productos por PESO. En fiambrería, quesería, carnicería y verdulería a granel el renglón se factura por kilo: la columna CANT dice 1 (una horma, una pieza) pero hay una columna KG / KILOS / PESO con el peso real (ej 5,44) y el precio unitario es el precio POR KILO. Cuando veas esa columna de peso, copiá el peso en "kg" del renglón, dejá el "precio" como el $/kilo y el "importe" como el total del renglón (peso × precio). Si el producto NO se vende por peso, kg va en null.\n\n' +
          'PASO 2 — Transcribí el PIE literal en pieLiteral, ANTES de mapear nada. Leé el pie y listá CADA etiqueta con el número que tiene al lado, exactamente como aparece, sin reordenar y sin interpretar. Ej: "SUB TOTAL = 758055.34", "I.V.A INSC. = 48158.83", "PER. DE IVA = 43075.45", "PER. DE IIBB = 205121.18", "DESCUENTO = -0.58", "TOTAL = 1054410.80". Si una etiqueta repite el MISMO valor que otra ya listada (ej "IMPUESTOS" con el mismo número que "SUB TOTAL"), transcribila igual y marcala eco=true.\n\n' +
          'PASO 3 — Mapeá cada etiqueta a su campo por el SIGNIFICADO del texto en español, NUNCA por su posición ni por el orden. Guardá en "etiquetas" la etiqueta literal que usaste para cada campo.\n' +
          '  neto ← SUB TOTAL / NETO / NETO GRAVADO / GRAVADO\n' +
          '  iva ← I.V.A / IVA INSC. / IVA 21% (el IVA discriminado, crédito fiscal)\n' +
          '  alicuotaIva ← el % que acompaña al IVA (21 / 10.5 / 27)\n' +
          '  percepcionIva ← PER. DE IVA / PERCEP IVA / RG 5329 / RG 3337\n' +
          '  percepcionIibb ← PER. DE IIBB / PERCEP ING BRUTOS / IIBB / ARBA / AGIP / SIRCREB\n' +
          '  PERCEPCIONES CON SU % Y SU BASE IMPRESOS: muchas facturas traen una tabla «Otros tributos» o «Percepciones» con columnas Descripción / Alícuota / Base imponible / Importe. Cuando una percepción imprime su % y su base, agregalos al final de su etiqueta en "etiquetas", con este formato exacto y con punto decimal: «Percepción IVA CF | alicuota=3 | base=449833.62» en etiquetas.percepcionIva y «Per. IIBB BS AS | alicuota=5 | base=800707.62» en etiquetas.percepcionIibb. La base se copia TAL CUAL está impresa: puede ser MENOR que el neto (no todos los productos pagan esa percepción); no la corrijas ni la iguales al neto. Si el papel no imprime el % o la base, dejá la etiqueta sola, sin agregado.\n' +
          '  impuestosInternos ← IMP. INTERNOS / IMPUESTO INTERNO / IMPUESTO ADICIONAL DE EMERGENCIA, SOLO si es una línea propia rotulada\n' +
          '  otros ← cualquier OTRO tributo con etiqueta e importe propios (sellos, tasas) + redondeo si hace falta para cerrar\n' +
          '  descuentoGlobal ← un descuento del PIE sobre toda la factura ("Desc. 50%", "DESCUENTO GENERAL"), en POSITIVO. Es MUY común y es lo que explica que la suma de los renglones sea mayor que el neto: si lo metés en "otros" o lo ignorás, el costo de todos los productos queda mal.\n' +
          '  total ← TOTAL / TOTAL CBTE / TOTAL A PAGAR\n' +
          'REGLAS DURAS: "PER."/"PERCEPCIÓN" es SIEMPRE percepción, JAMÁS el IVA discriminado. Una etiqueta = un solo campo. Una etiqueta con eco=true (mismo valor que otra ya mapeada) NO se vuelve a sumar en ningún campo.\n\n' +
          'PASO 4 — Control rápido, UNA sola vez. Sumá S = neto + iva + percepcionIva + percepcionIibb + impuestosInternos + otros y compará con total (el descuentoGlobal no entra: ya está restado en el neto). Si difiere en más del 0,5%, lo más probable es que hayas cruzado PER. DE IVA con el IVA discriminado o metido el SUB TOTAL en otros: corregí ese mapeo una vez y seguí. NO iteres ni recalcules varias veces: el sistema vuelve a verificar la identidad en código y le pregunta al operador si no cierra. Dejá tu mejor lectura y, si quedó una etiqueta dudosa, agregá una duda diciendo cuál.\n\n' +
          'PASO 5 — Renglones vs neto (régimen especial). En cigarrillos, bebidas con impuestos internos y similares, la suma de (cantidad × PRE.UNIT) NO tiene por qué coincidir con el neto, y el IVA NO es el 21% del neto (puede ser mucho menor): el precio unitario ya trae impuestos internos y percepción IIBB embebidos. Para estos comprobantes NO fuerces suma(renglones) = neto y NO uses ese descuadre para "corregir" el pie ni para dudar. Preguntá por el descuadre de renglones SOLO si el comprobante claramente NO es de régimen especial (verdulería, limpieza) y la diferencia es grande.\n\n' +
          'PASO 6 — Dudas. Preguntá por cualquier número IMPRESO borroso, tapado o ambiguo. Si la identidad del PASO 4 no cerró, es OBLIGATORIO dejar una duda. LO AGREGADO A MANO NO CAMBIA LA CARGA (regla del dueño de ODB, 17/11/2026). Sobre el comprobante impreso suele haber anotaciones internas del almacén o del repartidor: tildes, rayas, tachaduras, círculos, firmas, sellos, fechas de vencimiento, números sueltos al lado de un renglón, renglones pintados con resaltador o marcador. NADA de eso modifica lo que se carga: copiá la cantidad, el precio y el importe IMPRESOS de cada renglón, poné devueltoAMano = false y recibidoAMano = 0 en TODOS los renglones, y NO dejes dudas sobre esas anotaciones ni preguntes qué significan. Transcribilas cortas en notasManuscritas (qué dice y junto a qué renglón): la persona decide después si las usa. Lo que IMPRIME el proveedor tampoco es una marca: renglones con fondo de color, sombreados o en negrita, un punto o un logo junto a un producto (por ejemplo «sin TACC») son parte del diseño del comprobante y no significan faltante ni devolución. ESTO NO ES UNA ANOTACIÓN: cuando el comprobante mismo está completado a mano —un remito o una planilla de pedido donde el proveedor escribió con birome las cantidades, los precios o los totales en sus casilleros— eso ES el comprobante y se lee como cualquier otro; ahí sí preguntá por un número que no se entienda. ÚNICA EXCEPCIÓN: si más abajo el operador, en sus aclaraciones, pide expresamente tomar lo anotado a mano o dice qué renglón volvió o cuánto llegó, hacelo como él lo dice: devueltoAMano = true en el renglón que volvió entero, o recibidoAMano = las unidades que entraron si llegó una parte (lo facturado menos lo que faltó; un número suelto son UNIDADES salvo que diga «bulto» o «caja»). Es mejor preguntar por un número impreso dudoso que cargar uno equivocado.';
    // El QR de ARCA ANTES de leer (3/11/2026): da el CUIT exacto, y con el
    // CUIT, el proveedor y lo que administración dejó explicado sobre sus
    // facturas. Esas reglas antes llegaban solo al chat, después de leer: la
    // lectura repetía cada vez el mismo error que Ana ya había explicado.
    const tQr = Date.now();
    const qr: QrArca | null = await buscarQrArca(archivo);
    const { data: candidatosProv } = await this.db.from('proveedores').select('id, razon_social, cuit').eq('activo', true);
    const proveedorDelQr = qr ? ((candidatosProv ?? []) as any[]).find((p) => String(p.cuit ?? '').replace(/\D/g, '') === qr.cuit) ?? null : null;
    let reglasProveedor = proveedorDelQr ? await this.reglasDeLectura(proveedorDelQr.id) : [];
    this.log.log(`QR de ARCA: ${qr ? `${qr.cuit} ${numeroDelQr(qr)} $${qr.importe}` : 'no se encontró'} · ${reglasProveedor.length} reglas · ${Date.now() - tQr} ms`);

    const t0 = Date.now();
    let msLectura = 0;
    // UNA LECTURA DEL COMPROBANTE, con las reglas del proveedor que se le pasen.
    // 17/11/2026: es una función porque el comprobante se puede leer dos veces.
    // Las reglas solo llegaban al lector si el QR de ARCA decía quién era el
    // proveedor (17 de las 31 lecturas, desde el 9/11, de un proveedor que ya
    // tenía reglas). En las otras 14 la primera lectura volvía a preguntar lo
    // que ya estaba explicado. Ver «LAS REGLAS LLEGAN AL LECTOR», más abajo.
    const leerCon = async (reglas: string[], emisor: { razon_social?: string | null; cuit?: string | null } | null) => {
      const contenido: Anthropic.ContentBlockParam[] = [
        esPdf
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: archivo.buffer.toString('base64') } }
          : { type: 'image', source: { type: 'base64', media_type: tipoParaLaIA(archivo.buffer, mediaType), data: archivo.buffer.toString('base64') } },
        {
          type: 'text',
          text:
            'Leé el comprobante adjunto siguiendo las instrucciones del sistema.' +
            (qr
              ? `\n\nEl QR de ARCA de este comprobante ya se leyó y es exacto: emisor CUIT ${qr.cuit}${proveedorDelQr ? ` (${proveedorDelQr.razon_social})` : ''}, número ${numeroDelQr(qr)}, fecha ${qr.fecha ?? '—'}, TOTAL $${totalEnPesos(qr).toFixed(2)}. El total del pie tiene que ser ese: si al leer te da otro, revisá el pie y los renglones antes de contestar.`
              : '') +
            (!qr && emisor?.razon_social
              ? `\n\nEl emisor de este comprobante ya se identificó: ${emisor.razon_social}${emisor.cuit ? ` (CUIT ${emisor.cuit})` : ''}.`
              : '') +
            (reglas.length
              ? `\n\nLo que administración ya explicó sobre los comprobantes de este proveedor (${reglas.length === 1 ? 'una regla' : `${reglas.length} reglas`}). Usalas para LEER este papel: qué columna es la cantidad o el precio, qué es la marca, qué no es un renglón, qué quiere decir cada cosa. NO dejes dudas sobre lo que ya contestan. Varias hablan de lo que pasa DESPUÉS de leer (cómo entra al stock, el costo, a qué producto se vincula): esas las aplica el sistema; por ellas no cambies la cantidad, el precio ni el importe impresos, que se copian del papel como siempre.\n` + reglas.map((r) => `- ${r}`).join('\n')
              : '') +
            (aclaraciones && aclaraciones.trim()
              ? '\n\nEl operador ya revisó una primera lectura y te aclara lo siguiente (tenelo en cuenta y NO vuelvas a preguntar por esto): ' + aclaraciones.trim()
              : ''),
        },
      ];

      // Un tropiezo del lector (saturación, un corte) NO puede costarle a nadie
      // volver a sacar la foto: se reintenta una vez sola antes de darse por
      // vencido. Y el error REAL queda en el log: hasta ahora se lo tragaba el
      // catch, así que cuando alguien avisaba "no me lee el remito" no había con
      // qué diagnosticarlo.
      // Cuánto tarda cada parte, siempre. "Va lento" sin un número no se puede
      // arreglar: hay DOS llamadas a la IA en fila (leer el comprobante y
      // matchear los renglones) y hasta ahora no había forma de saber cuál pesa.
      const tEsta = Date.now();
      let datos: any;
      let ultimoError: any = null;
      // RELEVO (13/11/2026, comun/relevo-ia.ts): 91 lecturas de dos semanas
      // tardaron 11 s la mitad y 35 s la más lenta (42 renglones). Si a los 60 s
      // no terminó, sale otra lectura igual y gana la primera que llegue.
      // Regulable con ODB_LECTURA_RELEVO (segundos).
      const esperaRelevo = relevoMs('ODB_LECTURA_RELEVO', 60);
      for (let intento = 1; intento <= 2; intento++) {
        try {
          const { valor: respuesta } = await conRelevo((signal) => claude.messages
            .stream({
              // Sonnet 5.5 desde el 7/10/2026 (decisión de Leandro). Medido con tres
              // facturas reales de Distri Sur: lee 21–33 s contra 54–127 s de
              // Sonnet 5, cuesta ≈ USD 0,05 por factura (≈ 0,12 antes), deja
              // números, pie e IVA perfectos y lee la columna %Des. que Sonnet 5
              // se salteó el 15/9. Flojo en algún dígito de los códigos de
              // artículo (9094UU → 3094UU): Opus 5.5 los leyó todos.
              model: 'claude-sonnet-5-5',
              // caché de UNA HORA: las facturas se cargan salteadas a lo largo de la
              // mañana y con los 5 minutos por defecto casi nunca se aprovechaba
              system: [{ type: 'text', text: instrucciones, cache_control: { type: 'ephemeral', ttl: '1h' } }],
              // 64k: una factura de dos hojas con 60 renglones, más el
              // razonamiento —que cuenta contra este mismo tope—, no entra en
              // 16k. Con 16k, La Serenísima moría justo en el límite y salía
              // una pantalla vacía "sin dudas". Ya streameamos, así que un tope
              // alto no arriesga timeouts.
              max_tokens: 64000,
              // Esfuerzo MEDIO (2026-09-07). Estaba en alto y una factura de 31
              // renglones tardaba 4 a 5 MINUTOS: de los 32.460 tokens que generaba,
              // el JSON de la factura eran ~4.000 y el resto era razonamiento. Con
              // el gateway cortando a los 5 minutos, la pantalla mostraba "upstream
              // error" con la lectura ya terminada del lado del servidor.
              //
              // 'medium' corta ese razonamiento a la mitad y mantiene la lectura de
              // columnas (lo que se rompía en 'low' era cruzar la fila de al lado en
              // FOTOS de papel). Si alguna vez una foto difícil sale mal, se sube a
              // 'high' con ODB_ESFUERZO_LECTURA sin deploy, y el operador siempre
              // tiene el botón de volver a leer con aclaraciones.
              //
              // Se probó bajarlo. Sobre un PDF nativo, con las columnas limpias,
              // daba los mismos números en menos de la mitad de tiempo. Pero
              // sobre la FOTO de un papel —columnas apretadas, anotaciones a mano
              // encima de los renglones— empezó a tomar números de la fila de al
              // lado: el precio de la cerveza de abajo en el renglón de arriba.
              // Ese error es plausible y silencioso, porque el número que carga
              // es un precio real de la misma factura, y termina en el precio de
              // venta. Esperar un minuto más es más barato que remarcar mal.
              //
              // Regulable con ODB_ESFUERZO_LECTURA por si alguna vez conviene
              // acelerar una carga puntual.
              output_config: {
                format: { type: 'json_schema', schema: ESQUEMA_COMPROBANTE as any },
                effort: (process.env.ODB_ESFUERZO_LECTURA ?? 'medium') as any,
              },
              messages: [{ role: 'user', content: contenido }],
            }, { signal })
            .finalMessage(), {
            relevoMs: esperaRelevo,
            alRelevar: () => this.log.warn(`lectura del comprobante: lleva ${esperaRelevo / 1000} s sin terminar, sale una segunda lectura`),
          });
          // Quedarse sin espacio es un ERROR, no un resultado. Antes, si el tope
          // se agotaba durante el razonamiento, no había bloque de texto, el
          // JSON quedaba en '{}' y la pantalla mostraba un comprobante vacío con
          // "la IA no tuvo dudas" — el peor modo de fallar, porque parece que la
          // factura no tiene nada.
          if (respuesta.stop_reason === 'max_tokens') {
            throw new Error('max_tokens: el comprobante no entró en el espacio de salida');
          }
          const bloque = respuesta.content.find((b) => b.type === 'text');
          if (!bloque || !('text' in bloque) || !bloque.text.trim()) {
            throw new Error('sin_texto: la respuesta no trajo el JSON del comprobante');
          }
          datos = JSON.parse(bloque.text);
          if (!(datos.items ?? []).length && !datos.impuestos?.total && !datos.proveedor?.nombre) {
            throw new Error('vacio: la lectura no trajo renglones ni pie ni proveedor');
          }
          const msEsta = Date.now() - tEsta;
          msLectura += msEsta;
          const u: any = (respuesta as any).usage ?? {};
          this.log.log(
            `lectura del comprobante: ${(msEsta / 1000).toFixed(1)}s · ${(datos.items ?? []).length} renglones · entrada ${u.input_tokens ?? '?'} · salida ${u.output_tokens ?? '?'} · ${Math.round((u.output_tokens ?? 0) / Math.max(1, msEsta / 1000))} tok/s`,
          );
          ultimoError = null;
          break;
        } catch (e: any) {
          ultimoError = e;
          const estado = e?.status ?? e?.statusCode;
          this.log.error(
            `lectura de comprobante falló (intento ${intento}/2) · estado=${estado ?? '?'} · tipo=${e?.error?.error?.type ?? e?.name ?? '?'} · ${String(e?.message ?? e).slice(0, 300)}`,
          );
          // 429/5xx y cortes de red son pasajeros: vale la pena insistir. Un
          // archivo que la API rechaza (imagen inválida, formato) no mejora
          // reintentando.
          const pasajero = estado === 429 || (typeof estado === 'number' && estado >= 500) || /timeout|socket|network|ECONNRESET|overloaded/i.test(String(e?.message ?? ''));
          if (!pasajero || intento === 2) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (ultimoError) {
        const msg = String(ultimoError?.message ?? ultimoError);
        const estado = ultimoError?.status ?? ultimoError?.statusCode;
        if (/max_tokens|sin_texto|vacio/.test(msg)) {
          throw new BadRequestException('No pude terminar de leer el comprobante completo. Volvé a intentar; si vuelve a pasar, subí las hojas de a una.');
        }
        if (/image|too large|dimensions|media_type|invalid.*base64/i.test(msg)) {
          throw new BadRequestException('No pude leer la imagen: probá con una foto más nítida o el PDF de la factura.');
        }
        if (estado === 429 || /overloaded/i.test(msg)) {
          throw new BadRequestException('El lector está saturado en este momento. Esperá un minuto y volvé a subir la misma foto.');
        }
        throw new BadRequestException('La IA no pudo leer el comprobante, probá de nuevo en un momento.');
      }

      // Validación del pie: anti-permutación (por etiqueta), identidad y régimen
      // especial. Agrega dudas si algo no cierra; nunca rechaza el comprobante.
      // Antes de validar el pie: si el QR cambia el total, la validación lo ve.
      const controlQr = qr ? controlarConQr(datos, qr, this.cuitsPropios()) : null;
      if (controlQr) datos.dudas = [...controlQr.dudas, ...(Array.isArray(datos.dudas) ? datos.dudas : [])];
      // la alícuota y la base de cada percepción vienen en el texto de su etiqueta
      // (no como campos: el esquema no admite más; ver compras/percepciones-impresas.ts)
      percepcionesDelPie(datos);
      const regimenEspecial = this.validarPie(datos);
      return { datos, controlQr, regimenEspecial };
    };
    let { datos, controlQr, regimenEspecial } = await leerCon(reglasProveedor, proveedorDelQr);

    // proveedor: por CUIT exacto y, si no, por nombre con dos candados (ver
    // compras/proveedor-match.ts: el caso Diamandes → Vistalba del 2026-09-08)
    let proveedor: any = elegirProveedor(
      { nombre: datos.proveedor?.nombre ?? null, cuit: datos.proveedor?.cuit ?? null },
      (candidatosProv ?? []) as any[],
    );
    // SIN CUIT NI RAZÓN SOCIAL (17/11/2026): los remitos de pan, huevos o hielo
    // no dicen de quién son, y sin proveedor no corre nada de lo aprendido
    // (22 de 36 facturas del 12 al 17/11). Si los renglones son los artículos
    // que ya se le registraron a UN proveedor, es ese (compras/proveedor-por-articulos.ts).
    // Con un CUIT bien leído que no está en la base no se adivina: es un proveedor a dar de alta.
    if (!proveedor && !cuitValido(datos.proveedor?.cuit)) {
      proveedor = await this.proveedorPorSusArticulos(datos.items ?? [], (candidatosProv ?? []) as any[]).catch((e) => {
        this.log.warn(`proveedor por sus artículos: ${e?.message ?? e}`);
        return null;
      });
    }

    // LAS REGLAS LLEGAN AL LECTOR AUNQUE NO SE LEA EL QR (17/11/2026, Leandro:
    // «Ana le tiene que explicar y no aprende»). Sin QR, quién es el proveedor se
    // sabe recién acá, después de leer (por el CUIT o el nombre leídos, o por sus
    // artículos). Si ese proveedor tiene reglas y el lector no las recibió, el
    // comprobante se lee OTRA VEZ con ellas: unos segundos más, en segundo plano,
    // a cambio de que la lectura no repita la pregunta que ya se contestó. El
    // proveedor queda el que se identificó en la primera. Si la segunda falla o
    // vuelve vacía, queda la primera. Se apaga con ODB_RELEER_CON_REGLAS=0.
    //
    // SOLO SI HAY ALGO QUE GANAR (18/11/2026). Lo que arregla la segunda lectura
    // son las dudas: en las pruebas del 17/11 y en las seis relecturas del 18/11
    // los renglones salieron iguales las dos veces, y las dudas bajaron (2→0,
    // 3→1) solo donde la primera había dejado alguna. Sin dudas no hay nada que
    // mejorar y se pagaba igual: los 54 renglones de Distribuidora City tardaron
    // 75,8 s en vez de 38. Las reglas igual se aplican al abrir la factura.
    let releidaConReglas = false;
    const dudasDeLaPrimera = Array.isArray(datos.dudas) ? datos.dudas.length : 0;
    if (proveedor?.id && !reglasProveedor.length && dudasDeLaPrimera > 0 && process.env.ODB_RELEER_CON_REGLAS !== '0') {
      const reglas = await this.reglasDeLectura(proveedor.id).catch(() => [] as string[]);
      if (reglas.length) {
        try {
          const segunda = await leerCon(reglas, proveedor);
          if ((segunda.datos?.items ?? []).length) {
            this.log.log(`relectura con ${reglas.length} regla(s) de ${proveedor.razon_social}: renglones ${(datos.items ?? []).length} → ${(segunda.datos.items ?? []).length} · dudas ${(datos.dudas ?? []).length} → ${(segunda.datos.dudas ?? []).length}`);
            ({ datos, controlQr, regimenEspecial } = segunda);
            reglasProveedor = reglas;
            releidaConReglas = true;
          } else {
            this.log.warn(`la relectura con las reglas de ${proveedor.razon_social} volvió sin renglones: queda la primera lectura`);
          }
        } catch (e: any) {
          this.log.warn(`la relectura con las reglas de ${proveedor.razon_social} falló (${e?.message ?? e}): queda la primera lectura`);
        }
      }
    }

    // productos: mismo matching que listas/pedidos (código prov → EAN → similitud)
    // El bulto y el descuento se resuelven en CÓDIGO, sobre la descripción, no
    // por lo que haya visto el modelo. Cada proveedor escribe la caja a su
    // manera y una lista de casos en el prompt se rompe con el próximo que
    // aparezca; acá se reconoce la FORMA y queda cubierto con tests. Lo que
    // haya leído el modelo se conserva solo cuando el parser no encuentra nada.
    // CIGARRILLOS (5/11/2026): si el papel imprime el impuesto interno por
    // renglón, el renglón queda con el «Precio Unit» y el «Total» del papel, y
    // aparte guarda su neto y su interno. Ver compras/internos-por-renglon.ts.
    const enNeto = renglonesDelPapel((datos.items ?? []).map((i: any) => ({
      cantidad: numeroLeido(i.cantidad), precio: numeroLeido(i.precio), importe: numeroLeido(i.importe),
      alicuotaIva: Number(i.alicuotaIva) || 0, impuestoInternoUnitario: Number(i.impuestoInternoUnitario) || 0,
    })));
    if (enNeto) {
      (datos.items ?? []).forEach((i: any, k: number) => {
        const r = enNeto[k];
        if (!r) return;
        i.precio = r.precio;
        i.importe = r.importe;
        i.alicuotaIva = r.alicuotaIva;
        i._internosDelPapel = r.internosDelPapel;
        i._netoDelPapel = r.netoDelPapel;
        i._fraccionNeta = r.fraccionNeta;
      });
      this.log.log(`cigarrillos: ${enNeto.filter(Boolean).length} renglones con neto e interno del papel · internos impresos ${enNeto.reduce((s, r) => s + (r?.internosDelPapel ?? 0), 0).toFixed(2)} · pie ${datos.impuestos?.impuestosInternos ?? '—'}`);
    }
    const tomarLoManuscrito = pideLoManuscrito(aclaraciones);
    const items = (datos.items ?? []).map((i: any) => {
      // el bulto y DE DÓNDE salió: un 14 que puso solo el modelo no pesa lo
      // mismo que un "CAJA X 14" escrito en el papel (6/10/2026)
      const bulto = bultoDelRenglon(String(i.descripcion ?? ''), i.unidadesPorBulto);
      const delModelo = Number(i.unidadesPorBulto) > 1 ? Math.round(Number(i.unidadesPorBulto)) : null;
      if (bulto.origen !== 'modelo' && bulto.unidadesPorBulto && delModelo && bulto.unidadesPorBulto !== delModelo) {
        this.log.warn(`bulto discordante en "${String(i.descripcion ?? '').slice(0, 60)}": texto=${bulto.unidadesPorBulto} modelo=${delModelo} · gana el texto`);
      }
      // Toda la interpretación del renglón (bulto, bonificación, peso,
      // corrección de cantidad, descuento) sale de UNA función con la
      // precedencia explícita, probada con los casos reales: interpretarRenglon.
      // El panel ya no decide nada de esto: dibuja lo que se decidió acá.
      //
      // La DEVOLUCIÓN (3/11/2026) se lee como la mercadería que es, en positivo:
      // así el bulto y la cantidad se entienden igual que en cualquier renglón.
      // Lo que la hace devolución es la marca: el panel la resta del stock y su
      // plata —que el pie ya descontó— no se reparte sobre los demás costos.
      const esDevolucion = esRenglonDeDevolucion({ descripcion: i.descripcion, cantidad: numeroLeido(i.cantidad), precio: numeroLeido(i.precio), importe: numeroLeido(i.importe) });
      const positivo = (n: number | null) => (esDevolucion && n != null ? Math.abs(n) : n);
      const lectura = {
        descripcion: String(i.descripcion ?? ''),
        cantidad: positivo(numeroLeido(i.cantidad)),
        precio: positivo(numeroLeido(i.precio)),
        importe: positivo(numeroLeido(i.importe)),
        unidadesPorBulto: bulto.unidadesPorBulto,
        bultoOrigen: bulto.origen,
        // las columnas BULTOS / UNIDADES del papel, si las tiene
        bultos: numeroLeido(i.bultos),
        unidadesSueltas: numeroLeido(i.unidadesSueltas),
        bonificacionPct: Math.abs(Number(i.bonificacionPct)) > 0 ? Math.min(100, Math.abs(Number(i.bonificacionPct))) : null,
        esDescuento: !esDevolucion && (esRenglonDeDescuento({ descripcion: i.descripcion, precio: Number(i.precio) || 0 }) || !!i.esDescuento),
        // OJO: la columna KG estaba en el esquema pero este mapeo no la
        // reenviaba — el renglón por peso con columna nunca llegaba al panel
        kg: Number(i.kg) > 0 ? Number(i.kg) : null,
        puedePorPeso: puedeVendersePorPeso(String(i.descripcion ?? '')),
      };
      return {
        codigo: i.codigo ?? null,
        ...lectura,
        esDevolucion,
        // LO AGREGADO A MANO NO CAMBIA LA CARGA (17/11/2026, Leandro: «sí, ignorarlo
        // siempre»). Volvió en la entrega o llegó una parte SOLO si la persona lo
        // pidió en sus aclaraciones al volver a leer; en la primera lectura, nunca,
        // diga lo que diga el lector (compras/manuscrito.ts). Después se marca desde
        // el chat de la factura.
        ...(esDevolucion ? { devueltoAMano: false, recibidoAMano: null } : marcasAMano(i, tomarLoManuscrito)),
        // cigarrillos: el precio y el importe son los del papel (con IVA e interno
        // adentro); aparte van el neto por unidad, qué parte del precio es neto y
        // el interno del renglón
        internosDelPapel: Number(i._internosDelPapel) > 0 ? Number(i._internosDelPapel) : null,
        netoDelPapel: Number(i._netoDelPapel) > 0 ? Number(i._netoDelPapel) : null,
        fraccionNeta: Number(i._fraccionNeta) > 0 ? Number(i._fraccionNeta) : null,
        alicuotaIva: Number(i.alicuotaIva) > 0 ? Number(i.alicuotaIva) : null,
        descuentoPct: porcentajeDeDescuento(String(i.descripcion ?? '')),
        interpretado: interpretarLecturaSegura(lectura),
        // se guarda la lectura cruda: la interpretación se rehace después del
        // matching, cuando ya se sabe a qué producto del catálogo se vinculó
        _lectura: lectura,
      };
    });
    const propuesta = proveedor ? await this.matchear(items, proveedor.id) : items.map((i) => ({ ...i, match: null as Match }));

    // Los que no matchearon en firme: la IA razona sobre candidatos del catálogo y
    // sugiere el más probable para que el operador confirme ("¿es este?").
    const tMatch = Date.now();
    const sinMatch = propuesta.filter((i) => !i.match);
    if (sinMatch.length) {
      const sugeridos = await this.sugerirMatchConIA(
        sinMatch.map((i) => ({ descripcion: i.descripcion, precio: i.precio, codigo: i.codigo, unidadesPorBulto: (i as any).unidadesPorBulto ?? null })),
        proveedor ? { id: proveedor.id, nombre: proveedor.razon_social ?? '' } : null,
      );
      for (const i of propuesta) {
        if (i.match) continue;
        const s = sugeridos.get(i.descripcion);
        if (s) {
          i.match = {
            sku: s.sku,
            nombre: s.nombre,
            costoActual: s.costo,
            variacionPct: i.precio == null ? null : variacionPorUnidad(i.precio, (i as any).unidadesPorBulto, s.costo),
            metodo: 'ia',
            margenPct: null,
            sugerido: true,
            motivo: s.motivo,
          };
        }
      }
    }

    // EL PRECIO DE VENTA DE HOY de cada producto vinculado (10/11/2026): el panel
    // avisa antes de registrar si va a quedar muy lejos (Terrabusi: de $10.800 a
    // $4.500 el 9/11, por el costo de otro producto). Una consulta para todos.
    const skus = [...new Set(propuesta.map((i) => i.match?.sku).filter(Boolean) as string[])];
    if (skus.length) {
      const { data: precios } = await this.db
        .from('precios')
        .select('precio, vigente_desde, producto:productos!inner(sku), lista:listas_precios!inner(es_base)')
        .in('producto.sku', skus)
        .eq('lista.es_base', true)
        .order('vigente_desde', { ascending: false });
      const actual = new Map<string, number>();
      for (const p of (precios ?? []) as any[]) if (!actual.has(p.producto?.sku)) actual.set(p.producto?.sku, Number(p.precio));
      for (const i of propuesta) if (i.match) i.match.precioActual = actual.get(i.match.sku) ?? null;
    }

    // Con el producto del catálogo ya elegido se rehace la interpretación: si la
    // casa vende el ENVASE CERRADO (el blíster de azafrán x2, no las unidades
    // sueltas), el precio impreso es el de cada unidad de adentro y la cantidad
    // de la factura ya está en unidades de stock. Sin este paso, "1 blíster"
    // entraba al stock como "2 unidades" que no existen sueltas.
    //
    // Y SIEMPRE con el costo del producto vinculado (6/10/2026): es lo que
    // prueba si un renglón con «×N» ya viene en unidades. Antes se rehacía
    // solo con envase en el catálogo, así que los Doritos de Mapaca nunca se
    // compararon contra su costo y quedaban como 28 cajas.
    for (const i of propuesta as any[]) {
      const lectura = i._lectura;
      if (!lectura) continue;
      // ENVASE ADENTRO DE ENVASE (21/11/2026, Umami «CAJA X 2 EST X 3 BO»): recién
      // ahora se sabe el costo del producto vinculado, que es lo que dice si la
      // caja se cuenta en estuches (2) o en botellas (6). Ver bultoDelRenglon.
      const conLoDeAdentro = bultoDelRenglon(String(lectura.descripcion ?? ''), lectura.unidadesPorBulto, { precio: lectura.precio, costoCatalogo: i.match?.costoActual ?? null });
      if (conLoDeAdentro.anidado) {
        lectura.unidadesPorBulto = conLoDeAdentro.unidadesPorBulto;
        i.unidadesPorBulto = conLoDeAdentro.unidadesPorBulto;
      }
      const nombreCatalogo = i.match?.nombre ?? null;
      const internas = nombreCatalogo ? unidadesDeLaPresentacion(String(nombreCatalogo)) : null;
      i.interpretado = interpretarLecturaSegura({
        ...lectura,
        unidadesDelCatalogo: internas && internas > 1 ? internas : null,
        costoCatalogo: i.match?.costoActual ?? null,
        vinculoSugerido: !!i.match?.sugerido,
        puedePorPeso: puedeVendersePorPesoConCatalogo(lectura.descripcion, i.match),
      });
      if (internas && internas > 1) i.unidadesDelCatalogo = internas;
      // la variación, con la unidad que quedó decidida
      if (i.match) i.match.variacionPct = variacionDelRenglon(lectura.precio, i.interpretado, i.match.costoActual) ?? i.match.variacionPct ?? null;
      delete i._lectura;
    }

    // La alícuota de IVA de cada producto vinculado, de una sola consulta: el
    // panel la usa cuando la fila no imprime la suya, y la verifica contra el IVA
    // del pie (apps/admin/app/lib/iva-compras.ts).
    const skusVinculados = [...new Set((propuesta as any[]).map((i) => i.match?.sku).filter(Boolean))];
    if (skusVinculados.length) {
      const { data: alics } = await this.db.from('productos').select('sku, alicuota_iva').in('sku', skusVinculados);
      const porSku = new Map(((alics ?? []) as any[]).map((r) => [r.sku, r.alicuota_iva != null ? Number(r.alicuota_iva) : null]));
      for (const i of propuesta as any[]) if (i.match?.sku) i.match.alicuotaCatalogo = porSku.get(i.match.sku) ?? null;
    }
    await this.marcarVinculosRegistrados(propuesta as any[], proveedor?.id);

    const msMatch = Date.now() - tMatch;
    const msTotal = Date.now() - t0;
    this.log.log(
      `comprobante listo en ${(msTotal / 1000).toFixed(1)}s · lectura ${(msLectura / 1000).toFixed(1)}s · matching ${(msMatch / 1000).toFixed(1)}s · ${propuesta.length} renglones`,
    );

    return {
      // cuánto tardó cada parte: se muestra en la pantalla y queda en el log
      demora: { total: Math.round(msTotal / 100) / 10, lectura: Math.round(msLectura / 100) / 10, matching: Math.round(msMatch / 100) / 10 },
      proveedor: {
        detectado: datos.proveedor ?? null,
        match: proveedor, // null = hay que darlo de alta o elegirlo a mano
      },
      comprobante: datos.comprobante ?? null,
      // una nota de crédito: la factura de este proveedor que la estaba esperando
      // para pagarse (4/11/2026). La pantalla la muestra y la vincula al registrar.
      ncPara: String(datos.comprobante?.tipo ?? '').startsWith('nota_credito') && proveedor?.id
        ? await this.facturaQueEsperaNc(proveedor.id, datos.comprobante?.facturaAsociada).catch(() => null)
        : null,
      impuestos: datos.impuestos ?? null,
      impuestosHabituales: await this.impuestosHabituales(proveedor?.id).catch(() => null),
      archivoUrl, // ruta del original en el bucket: viaja con la factura al registrarla
      regimenEspecial, // true = IVA efectivo fuera de banda (cigarrillos/bebidas): el front no auto-suma IVA
      // lo que dice el QR de ARCA y lo que corrigió (null = el papel no lo tiene o no se pudo leer)
      qrArca: controlQr?.qrArca ?? null,
      reglasAplicadas: reglasProveedor.length,
      // true = el proveedor se supo después de leer y se volvió a leer con sus reglas (17/11/2026)
      releidaConReglas,
      notasManuscritas: datos.notasManuscritas ?? null,
      dudas: [
        // el CUIT que no se lee no se pregunta si el proveedor ya se reconoció y lo tiene en su ficha
        ...sinDudasDeMas(Array.isArray(datos.dudas) ? datos.dudas : [], { proveedorConCuit: !!proveedor?.id && cuitValido(proveedor?.cuit) }),
        // la lectura no trajo la columna de bonificación y el importe la prueba
        // (3/11/2026): se avisa, nunca pasa callada
        ...(() => {
          const deducidas = propuesta.filter((i: any) => i.interpretado?.decision === 'bonificado' && !(Number(i.bonificacionPct) > 0) && Number(i.interpretado?.bonificacionPct) > 0);
          if (!deducidas.length) return [];
          const nros = deducidas.map((i: any) => `${propuesta.indexOf(i) + 1} (${i.interpretado.bonificacionPct}%)`);
          return [{
            pregunta: `La lectura no trajo la bonificación de ${deducidas.length === 1 ? 'un renglón' : `${deducidas.length} renglones`}; se dedujo del importe, sin tocar las unidades: renglón ${nros.join(', ')}. Confirmá contra la columna de bonificación del papel.`,
            referencia: 'bonificaciones',
          }];
        })(),
      ],
      total: propuesta.length,
      conMatch: propuesta.filter((i) => i.match && !i.match.sugerido).length,
      sugeridos: propuesta.filter((i) => i.match?.sugerido).length,
      items: propuesta,
    };
  }

  async aplicar(proveedorId: string, items: { sku: string; costo: number }[], usuarioId?: string) {
    const { data, error } = await this.db.rpc('aplicar_lista_proveedor', {
      p_proveedor: proveedorId,
      p_items: items,
      p_usuario: usuarioId ?? null,
    });
    if (error) {
      const msg = error.message.includes('permission denied')
        ? 'El backend no tiene permisos de escritura: falta la SUPABASE_SERVICE_KEY en apps/api/.env'
        : error.message;
      throw new BadRequestException(msg);
    }
    return { aplicados: data };
  }

  // --- Extracción determinística para Excels bien formados ---
  private extraerExcelHeuristico(buffer: Buffer): ItemExtraido[] {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const hoja = wb.Sheets[wb.SheetNames[0]];
    const filas: any[][] = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: null });

    // Buscar la fila de encabezados: contiene algo tipo precio/costo y descripción
    const esPrecio = (s: string) => /precio|costo|importe|p\.?\s*unit/i.test(s);
    const esDesc = (s: string) => /desc|art[ií]culo|producto|nombre|detalle/i.test(s);
    const esCodigo = (s: string) => /c[oó]d|sku|ref/i.test(s);

    let filaHeader = -1;
    let colPrecio = -1, colDesc = -1, colCodigo = -1;
    for (let i = 0; i < Math.min(filas.length, 20); i++) {
      const celdas = (filas[i] ?? []).map((c) => (c == null ? '' : String(c)));
      const iPrecio = celdas.findIndex(esPrecio);
      const iDesc = celdas.findIndex(esDesc);
      if (iPrecio >= 0 && iDesc >= 0) {
        filaHeader = i;
        colPrecio = iPrecio;
        colDesc = iDesc;
        colCodigo = celdas.findIndex(esCodigo);
        break;
      }
    }
    if (filaHeader < 0) throw new Error('No se detectaron encabezados de lista de precios');

    const limpiarPrecio = (v: any): number | null => {
      if (typeof v === 'number') return v;
      if (v == null) return null;
      const n = parseFloat(String(v).replace(/[$\s.]/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };

    const items: ItemExtraido[] = [];
    for (const fila of filas.slice(filaHeader + 1)) {
      const descripcion = fila?.[colDesc] ? String(fila[colDesc]).trim() : null;
      const precio = limpiarPrecio(fila?.[colPrecio]);
      if (!descripcion || precio == null || precio <= 0) continue;
      items.push({
        codigo: colCodigo >= 0 && fila?.[colCodigo] != null ? String(fila[colCodigo]).trim() : null,
        descripcion,
        precio,
      });
    }
    if (items.length === 0) throw new Error('La hoja no tiene renglones interpretables');
    return items;
  }

  // --- Pedido en Excel: como el heurístico de listas pero exige columna de cantidad ---
  private extraerExcelPedidoHeuristico(buffer: Buffer): ItemPedidoExtraido[] {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const hoja = wb.Sheets[wb.SheetNames[0]];
    const filas: any[][] = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: null });

    const esPrecio = (s: string) => /precio|costo|importe|p\.?\s*unit/i.test(s);
    const esDesc = (s: string) => /desc|art[ií]culo|producto|nombre|detalle/i.test(s);
    const esCodigo = (s: string) => /c[oó]d|sku|ref|ean/i.test(s);
    const esCantidad = (s: string) => /cant|unid|qty|pedid|bulto/i.test(s);

    let filaHeader = -1;
    let colPrecio = -1, colDesc = -1, colCodigo = -1, colCant = -1;
    for (let i = 0; i < Math.min(filas.length, 20); i++) {
      const celdas = (filas[i] ?? []).map((c) => (c == null ? '' : String(c)));
      const iDesc = celdas.findIndex(esDesc);
      const iCant = celdas.findIndex(esCantidad);
      if (iDesc >= 0 && iCant >= 0) {
        filaHeader = i;
        colDesc = iDesc;
        colCant = iCant;
        colPrecio = celdas.findIndex(esPrecio);
        colCodigo = celdas.findIndex(esCodigo);
        break;
      }
    }
    if (filaHeader < 0) throw new Error('No se detectaron encabezados de pedido (descripción + cantidad)');

    const numero = (v: any): number | null => {
      if (typeof v === 'number') return v;
      if (v == null) return null;
      const n = parseFloat(String(v).replace(/[$\s.]/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };

    const items: ItemPedidoExtraido[] = [];
    for (const fila of filas.slice(filaHeader + 1)) {
      const descripcion = fila?.[colDesc] ? String(fila[colDesc]).trim() : null;
      const cantidad = numero(fila?.[colCant]);
      if (!descripcion || cantidad == null || cantidad <= 0) continue;
      items.push({
        codigo: colCodigo >= 0 && fila?.[colCodigo] != null ? String(fila[colCodigo]).trim() : null,
        descripcion,
        cantidad,
        precio: (colPrecio >= 0 ? numero(fila?.[colPrecio]) : null) ?? 0,
      });
    }
    if (items.length === 0) throw new Error('La hoja no tiene renglones de pedido interpretables');
    return items;
  }

  // --- Pedido con formato libre: extracción con Claude (incluye cantidad) ---
  private async extraerPedidoConIA(archivo: Express.Multer.File, tipo: 'pdf' | 'excel' = 'excel'): Promise<ItemPedidoExtraido[]> {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException(
        'Este archivo necesita el lector con IA: configurar ANTHROPIC_API_KEY en apps/api/.env',
      );
    }
    const claude = new Anthropic();
    const contenido: Anthropic.ContentBlockParam[] = [];
    if (tipo === 'pdf') {
      contenido.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: archivo.buffer.toString('base64') },
      });
    } else {
      const wb = XLSX.read(archivo.buffer, { type: 'buffer' });
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
      contenido.push({ type: 'text', text: `Contenido de la planilla:\n\n${csv.slice(0, 150_000)}` });
    }
    contenido.push({
      type: 'text',
      text: 'Este es un PEDIDO (carrito/orden exportada del portal de un proveedor). Extraé TODOS los renglones con su código (si existe), descripción, CANTIDAD pedida y precio unitario en pesos (0 si no figura). Ignorá encabezados, totales, condiciones y texto decorativo.',
    });

    // 6/10/2026: Opus 5.5 (comun/modelos.ts). Iba sin razonamiento (en 4.8,
    // omitirlo lo apaga: contra la regla del 9/9). Esfuerzo medium: con low se
    // cruzaban las filas, como pasó con las facturas (ver el lector de arriba).
    // Un corte por el tope o un rechazo dan un error claro, no una lista vacía
    // que parece «el pedido no tenía nada».
    // Tope 128000 (revisión del 6/10/2026): el razonamiento sale del mismo tope y
    // antes no había (iban sin él); con 64000 un pedido largo que antes entraba
    // podía cortarse. Opus 5.5 admite 128K de salida, va en streaming y se paga
    // lo que se usa, no el tope.
    const respuesta = await claude.messages
      .stream({
        model: MODELO_PRINCIPAL,
        max_tokens: MAX_TOKENS_LECTURA,
        thinking: RAZONAMIENTO,
        output_config: { effort: esfuerzo('LISTAS_ESFUERZO'), format: { type: 'json_schema', schema: ESQUEMA_PEDIDO as any } },
        messages: [{ role: 'user', content: contenido }],
      })
      .finalMessage();

    const datos = jsonDe<any>(respuesta, 'La lectura del pedido');
    return (datos.items ?? []) as ItemPedidoExtraido[];
  }

  // --- Extracción con Claude para PDFs y Excels con formato libre ---
  private async extraerConIA(archivo: Express.Multer.File, tipo: 'pdf' | 'excel'): Promise<ItemExtraido[]> {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException(
        'Este archivo necesita el lector con IA: configurar ANTHROPIC_API_KEY en apps/api/.env',
      );
    }
    const claude = new Anthropic();

    const contenido: Anthropic.ContentBlockParam[] = [];
    if (tipo === 'pdf') {
      contenido.push({
        type: 'document',
        source: {
          type: 'base64',
          media_type: 'application/pdf',
          data: archivo.buffer.toString('base64'),
        },
      });
    } else {
      const wb = XLSX.read(archivo.buffer, { type: 'buffer' });
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
      contenido.push({ type: 'text', text: `Contenido de la planilla:\n\n${csv.slice(0, 150_000)}` });
    }
    contenido.push({ type: 'text', text: INSTRUCCION_EXTRACCION });

    // streaming: los catálogos largos generan salidas grandes
    // 6/10/2026: Opus 5.5 con razonamiento y esfuerzo medium, y el control de
    // corte y de respuesta vacía (ver extraerPedidoConIA). Tope 128000 (revisión
    // del 6/10): una lista de ~2.000 renglones (55 a 60 mil tokens de JSON) entraba
    // en 64000 sin razonamiento; con él sumado se cortaba.
    const respuesta = await claude.messages
      .stream({
        model: MODELO_PRINCIPAL,
        max_tokens: MAX_TOKENS_LECTURA,
        thinking: RAZONAMIENTO,
        output_config: { effort: esfuerzo('LISTAS_ESFUERZO'), format: { type: 'json_schema', schema: ESQUEMA_EXTRACCION as any } },
        messages: [{ role: 'user', content: contenido }],
      })
      .finalMessage();

    const datos = jsonDe<any>(respuesta, 'La lectura de la lista');
    return (datos.items ?? []) as ItemExtraido[];
  }

  // --- Catálogos grandes en texto: tandas de ~55k caracteres por página ---
  private async extraerTextoConIA(texto: string): Promise<ItemExtraido[]> {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException('Falta la ANTHROPIC_API_KEY en apps/api/.env');
    }
    const claude = new Anthropic();
    const paginas = texto.split(/(?==== PÁGINA )/);
    const tandas: string[] = [];
    let actual = '';
    for (const p of paginas) {
      if (actual.length + p.length > 55_000 && actual) {
        tandas.push(actual);
        actual = '';
      }
      actual += p;
    }
    if (actual.trim()) tandas.push(actual);

    const items: ItemExtraido[] = [];
    for (const [i, tanda] of tandas.entries()) {
      const respuesta = await claude.messages
        .stream({
          // catálogos masivos: extracción mecánica → Haiku (~10× más barato)
          model: 'claude-haiku-4-5',
          max_tokens: 64000,
          // con razonamiento (regla del 9/9; iba sin él, revisión del 6/10/2026):
          // el presupuesto mínimo, y el tope de Haiku (64K) queda muy por encima
          thinking: RAZONAMIENTO_HAIKU,
          output_config: { format: { type: 'json_schema', schema: ESQUEMA_EXTRACCION as any } },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: `Texto extraído del catálogo (parte ${i + 1} de ${tandas.length}):\n\n${tanda}` },
                { type: 'text', text: INSTRUCCION_EXTRACCION },
              ],
            },
          ],
        })
        .finalMessage();
      const bloque = respuesta.content.find((b) => b.type === 'text');
      const datos = JSON.parse(bloque && 'text' in bloque ? bloque.text : '{"items":[]}');
      items.push(...(datos.items as ItemExtraido[]));
    }
    return items;
  }

  // --- Matching contra el catálogo (genérico: conserva campos extra como cantidad) ---
  private async matchear<T extends { codigo: string | null; descripcion: string; precio: number | null }>(items: T[], proveedorId: string): Promise<(T & { match: Match })[]> {
    const { data: catalogoProv } = await this.db
      .from('proveedor_productos')
      .select('codigo_proveedor, alias_descripcion, ultimo_costo, margen_pct, producto:productos(sku, nombre, costo, vendido_por_peso)')
      .eq('proveedor_id', proveedorId);
    const filas = (catalogoProv ?? []) as any[];
    const porCodigoProv = new Map(filas.filter((r) => r.codigo_proveedor).map((r) => [r.codigo_proveedor.toLowerCase(), r]));
    // alias: el texto que leyó la IA en compras anteriores → producto ya vinculado
    const porAlias = new Map(filas.filter((r) => r.alias_descripcion).map((r) => [normalizarAlias(r.alias_descripcion), r]));

    const resultado: (T & { match: Match })[] = [];
    for (const item of items) {
      let match: Match = null;

      let porCodigo = item.codigo ? porCodigoProv.get(item.codigo.toLowerCase()) : null;
      // Un dígito mal leído (3/11/2026): el código conocido a una letra, SOLO si
      // el nombre del renglón también es el de ese producto.
      let codigoCorregido: { leido: string; correcto: string } | null = null;
      if (!porCodigo && item.codigo) {
        const cerca = codigoCercano(item.codigo, [...porCodigoProv.keys()]);
        const fila = cerca ? porCodigoProv.get(cerca) : null;
        if (fila && this.mismoRenglon(item.descripcion, fila)) {
          porCodigo = fila;
          codigoCorregido = { leido: item.codigo, correcto: fila.codigo_proveedor };
        }
      }
      if (porCodigo) {
        match = this.armarMatch(porCodigo.producto, porCodigo.ultimo_costo, item.precio, 'codigo_proveedor', porCodigo.margen_pct);
        // Y al revés: un dígito mal leído puede caer justo en OTRO producto real
        // del proveedor (1067 y 1068 son Oreo y Pepitos en Rueda Que Rueda). Si
        // el nombre no tiene nada que ver, el vínculo se confirma a mano.
        if (match && !codigoCorregido && this.renglonDistinto(item.descripcion, porCodigo)) {
          match = { ...match, sugerido: true, motivo: `El código ${item.codigo} es de «${porCodigo.producto?.nombre ?? '—'}», pero el renglón dice otra cosa: puede ser un dígito mal leído` };
        }
      } else if (item.codigo && /^\d{8,14}$/.test(item.codigo)) {
        const { data: cb } = await this.db
          .from('codigos_barras')
          .select('producto:productos(sku, nombre, costo, vendido_por_peso)')
          .eq('codigo', item.codigo)
          .maybeSingle();
        if (cb?.producto) match = this.armarMatch(cb.producto, (cb.producto as any).costo, item.precio, 'codigo_barras', null);
      }

      // vínculo aprendido en una compra anterior (mismo texto de renglón)
      let avisoMedida: string | undefined;
      if (!match) {
        const alias = porAlias.get(normalizarAlias(item.descripcion));
        if (alias) {
          const medida = this.mismaMedida(item.descripcion, alias.producto?.nombre ?? '');
          if (medida.igual) match = this.armarMatch(alias.producto, alias.ultimo_costo, item.precio, 'alias', alias.margen_pct);
          else avisoMedida = medida.aviso;
        }
      }

      if (!match) {
        const { data: similar } = await this.db
          .rpc('buscar_producto_similar', { p_texto: item.descripcion })
          .maybeSingle();
        if (similar) {
          const { data: prod } = await this.db
            .from('productos')
            .select('sku, nombre, costo, vendido_por_peso')
            .eq('sku', (similar as any).sku)
            .single();
          // guardián de marca: la primera palabra significativa del renglón
          // del proveedor (la marca) tiene que aparecer en el producto matcheado.
          // Evita cruzar "Knorr Risotto" con "Arroz Gallo Risotto".
          if (prod && this.mismaMarca(item.descripcion, prod.nombre)) {
            const medida = this.mismaMedida(item.descripcion, prod.nombre);
            if (medida.igual) match = this.armarMatch(prod, prod.costo, item.precio, 'similitud', null);
            else avisoMedida = medida.aviso;
          }
        }
      }

      // Un vínculo por nombre (alias/similitud) con el costo en otra galaxia no
      // es el mismo producto: +1.165.998% fue un Rye de 700cc contra una
      // miniatura de 50ml. Se degrada a sugerencia: que lo confirme una
      // persona. Los vínculos por código (proveedor o barras) quedan firmes,
      // porque ahí la evidencia es dura y la variación puede ser inflación real.
      // El precio leído puede ser por CAJA (x12): compararlo contra el costo por
      // unidad daba +42543% y mandaba vínculos buenos a "¿es este?". Se compara
      // por unidad (variacionPorUnidad, con pruebas).
      const bultoLeido = Number((item as any).unidadesPorBulto);
      if (match && match.costoActual != null && item.precio != null && bultoLeido > 1) {
        match = { ...match, variacionPct: variacionPorUnidad(Number((item as any).precio), bultoLeido, match.costoActual) };
      }
      if (
        match &&
        (match.metodo === 'similitud' || match.metodo === 'alias') &&
        match.variacionPct != null &&
        Math.abs(match.variacionPct) > 300
      ) {
        match = {
          ...match,
          sugerido: true,
          motivo: `El nombre coincide pero el costo difiere ${match.variacionPct > 0 ? '+' : ''}${match.variacionPct}%: puede ser otro producto (otro tamaño u otra presentación)`,
        };
      }
      // El código queda como se leyó: el guardado también pudo salir de una foto
      // (historial-compras guarda el primero que ve). Solo se vincula por él.
      resultado.push({ ...item, ...(codigoCorregido ? { codigoConocido: codigoCorregido.correcto } : {}), match, avisoMedida });
    }
    return resultado;
  }

  // ¿El texto del renglón es el de este producto del proveedor? Por el texto de
  // compras anteriores (alias) o, si no hay, por marca y medida contra el
  // nombre del catálogo. Sin nada con qué comparar, no se confirma.
  private mismoRenglon(descripcion: string, fila: { alias_descripcion?: string | null; producto?: { nombre?: string } | null }): boolean {
    const palabras = (t: string) => new Set(normalizarAlias(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    if (fila.alias_descripcion) {
      const a = palabras(descripcion);
      const b = palabras(fila.alias_descripcion);
      const comunes = [...a].filter((w) => b.has(w)).length;
      if (comunes / Math.max(1, Math.min(a.size, b.size)) >= 0.6) return true;
    }
    const nombre = fila.producto?.nombre ?? '';
    return !!nombre && this.mismaMarca(descripcion, nombre) && this.mismaMedida(descripcion, nombre).igual;
  }

  // Lo contrario, con evidencia: el texto de compras anteriores existe y no
  // comparte casi nada, y tampoco la marca. Sin alias no se duda de un código.
  private renglonDistinto(descripcion: string, fila: { alias_descripcion?: string | null; producto?: { nombre?: string } | null }): boolean {
    if (!fila.alias_descripcion) return false;
    const palabras = (t: string) => new Set(normalizarAlias(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const a = palabras(descripcion);
    const b = palabras(fila.alias_descripcion);
    const comunes = [...a].filter((w) => b.has(w)).length;
    return comunes / Math.max(1, Math.min(a.size, b.size)) < 0.2 && !this.mismaMarca(descripcion, fila.producto?.nombre ?? '');
  }

  // Valida el pie de impuestos: mapeo por ETIQUETA (defensa real contra permutación),
  // identidad neto+iva+percepciones+internos+otros = total, regla de eco, y detección
  // de régimen especial por alícuota efectiva. Muta datos.impuestos/datos.dudas.
  // Devuelve true si el comprobante es de régimen especial (IVA fuera de banda).
  private validarPie(datos: any): boolean {
    const imp = datos?.impuestos;
    if (!imp) return false;
    const etq = datos?.etiquetas ?? {};
    const dudas: any[] = Array.isArray(datos.dudas) ? datos.dudas : (datos.dudas = []);
    const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
    const dudar = (pregunta: string) => { if (!dudas.some((d) => d.pregunta === pregunta)) dudas.push({ pregunta, referencia: 'pie de impuestos' }); };

    // regla eco: una etiqueta que repite el valor de otra ya listada no se suma dos
    // veces; si su valor quedó en "otros", se descuenta.
    for (const it of (Array.isArray(datos.pieLiteral) ? datos.pieLiteral : [])) {
      if (it?.eco && imp.otros != null && Math.abs(num(imp.otros) - num(it.valor)) < 0.5) imp.otros = 0;
    }

    // anti-permutación por etiqueta (chequeo primario)
    const etIva = norm(etq.iva);
    const etNeto = norm(etq.neto);
    const etPIva = norm(etq.percepcionIva);
    const etPIibb = norm(etq.percepcionIibb);
    if (imp.iva != null && /per|percep/.test(etIva)) dudar('El IVA quedó tomado de una línea de percepción; verificá el IVA discriminado del pie.');
    if (imp.neto != null && etNeto && /(per|percep|total)/.test(etNeto) && !/(sub|neto|gravado)/.test(etNeto)) dudar('El neto gravado quedó tomado de una línea que no dice SUB TOTAL / NETO; verificalo.');
    if (num(imp.percepcionIva) !== 0 && etPIva && !/(per|percep|rg)/.test(etPIva)) dudar('Revisá la percepción de IVA: la etiqueta leída no parece de percepción.');
    if (num(imp.percepcionIibb) !== 0 && etPIibb && !/(per|percep|iibb|ing|brut|arba|agip|sircreb|dgr)/.test(etPIibb)) dudar('Revisá la percepción de IIBB: la etiqueta leída no parece de percepción.');

    // identidad (chequeo secundario): componentes = total
    const total = imp.total != null ? num(imp.total) : null;
    if (total && total > 0) {
      const S = num(imp.neto) + num(imp.iva) + num(imp.percepcionIva) + num(imp.percepcionIibb) + num(imp.impuestosInternos) + num(imp.otros);
      if (Math.abs(S - total) > Math.max(1, total * 0.005)) {
        dudar('La suma del pie (neto + IVA + percepciones + internos + otros) no cierra con el total; revisá los importes.');
      }
    }

    // régimen especial: alícuota efectiva de IVA fuera de las bandas usuales
    const neto = num(imp.neto);
    const alicEf = neto > 0 && imp.iva != null ? num(imp.iva) / neto : null;
    const enBanda = alicEf != null && ((alicEf >= 0.095 && alicEf <= 0.115) || (alicEf >= 0.18 && alicEf <= 0.23) || (alicEf >= 0.26 && alicEf <= 0.28));
    return alicEf != null && !enBanda;
  }

  // Para los renglones que NO matchearon por código/alias/similitud: la IA razona
  // sobre una lista de candidatos del catálogo (traídos por similitud de texto) y
  // sugiere el más probable, para que el operador confirme ("¿es este?"). Devuelve
  // un mapa descripción→sugerencia. Best-effort: si algo falla, no sugiere nada.
  //
  // RAZONAMIENTO ALTO (Leandro, 3/11/2026: «vincular los productos con las
  // facturas estamos mal, necesito elevar el razonamiento»). Iba en Sonnet 5.5,
  // esfuerzo low y a ciegas: solo veía el texto del renglón y 12 nombres
  // parecidos, sin precio, sin proveedor y sin saber qué le compramos siempre a
  // ese proveedor. Si el producto correcto no salía entre los 12 por similitud
  // de texto («MALB CJ X6» contra «Vino Malbec 750 ml»), no había razonamiento
  // que lo encontrara. Ahora: Opus 5.5 en high, con el precio del papel, el
  // costo de cada candidato y los productos que ya le compramos a ese proveedor.
  private async sugerirMatchConIA(
    descripciones: { descripcion: string; precio: number | null; codigo?: string | null; unidadesPorBulto?: number | null }[],
    proveedor: { id: string; nombre: string } | null = null,
  ): Promise<Map<string, { sku: string; nombre: string; costo: number | null; motivo: string }>> {
    const salida = new Map<string, { sku: string; nombre: string; costo: number | null; motivo: string }>();
    if (!descripciones.length || !process.env.ANTHROPIC_API_KEY) return salida;
    try {
      // renglones con el mismo texto piden lo mismo: deduplicamos para no gastar
      // llamadas al RPC/IA de más (el mapa de salida se llavea por descripción).
      const porDescripcion = new Map<string, (typeof descripciones)[number]>();
      for (const d of descripciones) if (!porDescripcion.has(d.descripcion)) porDescripcion.set(d.descripcion, d);
      const unicas = [...porDescripcion.keys()];

      // lo que ya le compramos a este proveedor: el candidato más probable casi
      // siempre está acá aunque el texto del renglón no se parezca al del catálogo
      const delProveedor: { sku: string; nombre: string; costo: number | null; ultimoCosto: number | null; comoLoEscribe: string | null; palabras: Set<string> }[] = [];
      if (proveedor?.id) {
        const { data } = await this.db
          .from('proveedor_productos')
          .select('alias_descripcion, ultimo_costo, producto:productos(sku, nombre, costo, vendido_por_peso)')
          .eq('proveedor_id', proveedor.id);
        for (const r of (data ?? []) as any[]) {
          if (!r?.producto?.sku) continue;
          delProveedor.push({
            sku: r.producto.sku,
            nombre: r.producto.nombre,
            costo: r.producto.costo != null ? Number(r.producto.costo) : null,
            ultimoCosto: r.ultimo_costo != null ? Number(r.ultimo_costo) : null,
            comoLoEscribe: r.alias_descripcion ?? null,
            palabras: palabrasDe(`${r.producto.nombre} ${r.alias_descripcion ?? ''}`),
          });
        }
      }

      // candidatos por renglón: 20 por similitud de texto + hasta 8 de los que ya
      // le compramos a este proveedor que comparten la marca o dos palabras
      const conCandidatos = await Promise.all(
        unicas.map(async (descripcion) => {
          const { data } = await this.db.rpc('buscar_productos_similares', { p_texto: descripcion, p_limite: 20 });
          const candidatos = new Map<string, any>();
          const palabras = [...palabrasDe(descripcion)];
          const deEste = delProveedor
            .map((p) => {
              const comunes = palabras.filter((w) => p.palabras.has(w)).length;
              const marca = palabras.length > 0 && p.palabras.has(palabras[0]);
              return { p, puntaje: comunes + (marca ? 1 : 0), marca, comunes };
            })
            .filter((x) => x.comunes >= 2 || x.marca)
            .sort((a, b) => b.puntaje - a.puntaje)
            .slice(0, 8);
          for (const { p } of deEste) {
            candidatos.set(p.sku, { sku: p.sku, nombre: p.nombre, costo: p.costo, yaSeLoCompramos: true, ultimoCostoConEste: p.ultimoCosto, comoLoEscribe: p.comoLoEscribe });
          }
          for (const p of (data ?? []) as any[]) {
            if (!candidatos.has(p.sku)) candidatos.set(p.sku, { sku: p.sku, nombre: p.nombre, costo: p.costo != null ? Number(p.costo) : null, yaSeLoCompramos: false });
          }
          return { descripcion, candidatos: [...candidatos.values()] };
        }),
      );
      const utiles = conCandidatos.filter((c) => c.candidatos.length > 0);
      if (!utiles.length) return salida;

      const payload = utiles.map((c, i) => {
        const d = porDescripcion.get(c.descripcion);
        return {
          indice: i,
          renglon: c.descripcion,
          codigoDelProveedor: d?.codigo ?? null,
          precioEnElPapel: d?.precio ?? null,
          unidadesPorBulto: d?.unidadesPorBulto ?? null,
          candidatos: c.candidatos,
        };
      });

      const claude = new Anthropic();
      // RELEVO (13/11/2026, comun/relevo-ia.ts): en dos semanas esta parte tardó
      // 6,5 s la mitad y 24 s la más lenta. Si a los 45 s no terminó, sale otro
      // pedido igual y gana el primero. Regulable con ODB_MATCHING_RELEVO (segundos).
      const esperaRelevo = relevoMs('ODB_MATCHING_RELEVO', 45);
      const { valor: respuesta } = await conRelevo((signal) => claude.messages
        .stream({
          model: MODELO_PRINCIPAL,
          // el razonamiento sale de este mismo tope: con 32k y high, una factura
          // de 40 renglones sin vincular podía cortarse antes del JSON
          max_tokens: 64000,
          thinking: RAZONAMIENTO,
          // high por defecto (3/11/2026). La sugerencia sigue pasando por el
          // «¿es este?» del operador, pero un vínculo mal sugerido que se
          // confirma de apuro carga stock y costo en otro producto. No lee
          // ODB_ESFUERZO: un «bajale a todo» no puede volver a dejarlo a ciegas.
          output_config: {
            format: { type: 'json_schema', schema: ESQUEMA_SUGERENCIAS as any },
            effort: esfuerzo('ODB_ESFUERZO_MATCHING', 'high', { general: false }),
          },
          messages: [{ role: 'user', content: [{ type: 'text', text:
            'Sos el encargado de compras de un almacén argentino (O.D.B). ' +
            (proveedor?.nombre ? `La factura es del proveedor «${proveedor.nombre}». ` : '') +
            'Para cada renglón de la factura te doy una lista de productos CANDIDATOS del catálogo. ' +
            'Elegí el sku del candidato que sea EXACTAMENTE el mismo producto del renglón: misma marca, misma variedad y mismo tamaño/gramaje/volumen.\n\n' +
            'CÓMO RAZONARLO:\n' +
            '1. Los proveedores abrevian y escriben a su manera: «MALB» es Malbec, «CJ X6» es caja de 6, «GRS»/«GR» gramos, «CC» mililitros, «LT» litros, «S/TACC» sin TACC, «PAQ» paquete, «DDL» dulce de leche. Desarmá el renglón en marca, producto, variedad y medida antes de comparar.\n' +
            '2. La medida tiene que coincidir: 500 g no es 1 kg, 750 ml no es 1,5 l. Una caja de 6 del mismo vino SÍ es el mismo producto: la caja es cómo viene, no otro producto.\n' +
            '3. «yaSeLoCompramos» = true quiere decir que ese producto ya se le compró a este mismo proveedor, y «comoLoEscribe» es cómo lo escribió en otra factura. Con dos candidatos parecidos, ese es el más probable, pero solo si marca, variedad y medida coinciden.\n' +
            '4. El precio es una pista, no una prueba: «precioEnElPapel» puede ser por unidad o por bulto (mirá «unidadesPorBulto») y «costo» es el costo por unidad del catálogo. Si el precio del papel, llevado a la unidad, da 5 veces más o 5 veces menos que el costo del candidato, casi seguro es otra presentación u otro producto.\n' +
            '5. Si ninguno es claramente el mismo, devolvé sku null: es peor vincular mal que dejarlo sin vincular, no fuerces. Entre dos variedades (Malbec y Cabernet, light y común) que el renglón no aclara, también null.\n\n' +
            'En «motivo» explicá en pocas palabras por qué es ese (o por qué ninguno), para que la persona lo confirme.\n\nRenglones y candidatos:\n' +
            JSON.stringify(payload) }] }],
        } as any, { signal })
        .finalMessage(), {
        relevoMs: esperaRelevo,
        alRelevar: () => this.log.warn(`sugerencia de vínculos: lleva ${esperaRelevo / 1000} s sin terminar, sale un segundo pedido`),
      });
      const elecciones = jsonDe<{ elecciones?: any[] }>(respuesta as any, 'La sugerencia de vínculos').elecciones ?? [];

      for (const e of elecciones) {
        const grupo = utiles[e?.indice];
        if (e?.sku && grupo) {
          const cand = grupo.candidatos.find((p) => p.sku === e.sku);
          if (cand) salida.set(grupo.descripcion, { sku: cand.sku, nombre: cand.nombre, costo: cand.costo != null ? Number(cand.costo) : null, motivo: e.motivo ?? '' });
        }
      }
    } catch (err: any) {
      // best-effort: sin sugerencias de IA, el operador vincula a mano. Pero el
      // motivo queda en el log: antes se tragaba y «no sugiere nada» no tenía
      // con qué diagnosticarse
      this.log.warn(`sugerencia de vínculos sin resultado: ${err?.message ?? err}`);
    }
    return salida;
  }

  // Medida del renglón: "200 GRS", "x185gr", "1,5 lt", "750cc". Se normaliza a
  // gramos o a mililitros para poder comparar.
  private medidaDe(texto: string): { valor: number; tipo: 'peso' | 'volumen' } | null {
    const t = String(texto ?? '').toLowerCase().replace(/,(\d)/g, '.$1');
    const re = /(\d+(?:\.\d+)?)\s*(kgs?|kilos?|grs?|gr|g|mls?|ml|cm3|cc|lts?|lt|litros?|l)(?![a-z0-9])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const valor = Number(m[1]);
      const unidad = m[2];
      if (!Number.isFinite(valor) || valor <= 0) continue;
      if (/^(kgs?|kilos?)$/.test(unidad)) return { valor: valor * 1000, tipo: 'peso' };
      if (/^(grs?|gr|g)$/.test(unidad)) return { valor, tipo: 'peso' };
      if (/^(lts?|lt|litros?|l)$/.test(unidad)) return { valor: valor * 1000, tipo: 'volumen' };
      // Ninguna bebida tiene 6cc: "Merlot SV x 6 cc" es una caja de seis con la
      // abreviatura de la bodega al lado, no un envase. Por debajo de 40ml no
      // es un volumen real (la miniatura más chica es de 50) y se sigue buscando.
      if (valor < 40) continue;
      return { valor, tipo: 'volumen' }; // ml, cc, cm3
    }
    // Sin unidad escrita, la bebida suele declarar el envase en la forma
    // "6x700" (seis botellas de 700): el segundo número es el tamaño en cc.
    // Sin esto, "Jack Daniel's Rye 6x700" no tenía medida y el guardián dejaba
    // pasar un vínculo contra la miniatura de 50ml. Se excluyen los años
    // (1900–2099, las cosechas de vino) y lo que no es un envase plausible.
    const pack = t.match(/\b\d{1,2}\s*x\s*(\d{3,4})\b/);
    if (pack) {
      const valor = Number(pack[1]);
      const esAnio = valor >= 1900 && valor <= 2099;
      if (!esAnio && valor >= 100 && valor <= 5000) return { valor, tipo: 'volumen' };
    }
    return null;
  }

  // Guardián de MEDIDA. "MORRON LA BANDA 200 GRS" NO es "Morrones La Banda lata
  // x185gr": es otro artículo, con otro costo y otro precio. Vincularlos le carga
  // la mercadería y le recalcula el precio al producto equivocado, y el stock
  // real del que entró queda en cero. La medida es un dato duro, así que se
  // compara en código y no queda librado al parecido de los textos.
  //
  // Si alguno de los dos no declara medida, no se rechaza: no hay con qué
  // comparar y frenar todo sería peor.
  private mismaMedida(descripcionProveedor: string, nombreProducto: string): { igual: boolean; aviso?: string } {
    const a = this.medidaDe(descripcionProveedor);
    const b = this.medidaDe(nombreProducto);
    if (!a || !b || a.tipo !== b.tipo) return { igual: true };
    const dif = Math.abs(a.valor - b.valor) / Math.max(a.valor, b.valor);
    if (dif <= 0.02) return { igual: true }; // 2%: redondeos de etiqueta
    const unidad = a.tipo === 'peso' ? 'g' : 'ml';
    return {
      igual: false,
      aviso: `el papel dice ${a.valor}${unidad} y el producto del sistema es de ${b.valor}${unidad}`,
    };
  }

  // la marca la decide lib marca.ts: la primera palabra que no es un tipo de producto (9/11/2026)
  private mismaMarca(descripcionProveedor: string, nombreProducto: string): boolean {
    return mismaMarca(descripcionProveedor, nombreProducto);
  }

  private armarMatch(
    producto: any,
    costoActual: number | null,
    precioNuevo: number | null,
    metodo: 'codigo_proveedor' | 'codigo_barras' | 'similitud' | 'alias',
    margenPct: number | null,
  ): Match {
    const costo = costoActual != null ? Number(costoActual) : null;
    return {
      sku: producto.sku,
      nombre: producto.nombre,
      costoActual: costo,
      variacionPct: costo && precioNuevo != null ? Math.round(((precioNuevo - costo) / costo) * 1000) / 10 : null,
      metodo,
      margenPct: margenPct != null ? Number(margenPct) : null,
      // lo que el catálogo ya sabe: con esto el lector acepta la columna de kilos
      // aunque el papel no diga «kg» (18/11/2026; se pedía y nunca se cargaba)
      ...(producto.vendido_por_peso ? { vendidoPorPeso: true } : {}),
    };
  }
}
