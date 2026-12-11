import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { SUPABASE } from '../supabase.provider';
import { esfuerzo, MODELO_PRINCIPAL, RAZONAMIENTO } from '../comun/modelos';
import { conRelevo, relevoMs } from '../comun/relevo-ia';
import { ListasService } from '../listas/listas.service';
import { fraseRotos, fraseSinAplicar, observacionDeLaPrueba, probarCambios, tablaDespues, type Rechazo } from './probar-cambios';
import { tipoParaLaIA } from '../comun/tipo-imagen';

// ============================================================
// EL CHAT DE LA FACTURA (8/10/2026). Pedido de Leandro: «las dudas que tenga
// Ana, que tengan un chat con IA; si algo está tomando mal la cuenta, que ella
// le pueda escribir ahí, que entienda la lógica y le modifique todo».
//
// La pantalla de carga manda la tabla como está (cada renglón con lo del papel
// y su cuenta), el pie y la conversación. La IA mira la foto original de la
// lectura, entiende lo que le dicen y devuelve cambios concretos: qué renglón,
// qué campo, qué valor y por qué. La pantalla los aplica y deja constancia de
// cada uno (quién, cuándo, antes y después), y la persona los puede deshacer.
//
// Las reglas que Ana le explica sobre un proveedor quedan guardadas
// (proveedor_reglas_lectura) y la IA las recibe en cada factura de ese
// proveedor. Desde el 5/11/2026 se guardan solas apenas la persona las explica
// (la pantalla avisa y deja deshacerlas) y se aplican solas al abrir la próxima
// factura de ese proveedor: nadie tiene que explicar dos veces lo mismo.
// ============================================================

export const CAMPOS_RENGLON = ['bultos', 'unidadesPorBulto', 'sueltas', 'precio', 'descuentoPct', 'alicuotaIva', 'importe', 'ajustarImporte', 'entraComo', 'unidadesPorVenta', 'noAplicar', 'ingresa', 'esDevolucion', 'unidadesDevueltas', 'kilos', 'recibidas', 'impuestoInternoUnitario', 'llevaInternos', 'costoFinal', 'producto', 'juntarEn', 'precioPor'] as const;
export const CAMPOS_PIE = ['neto', 'iva', 'percepcionIva', 'percepcionIibb', 'impuestosInternos', 'otros', 'total', 'aceptarDiferencia', 'percepcionesAlCosto'] as const;

const ESQUEMA_CHAT = {
  type: 'object',
  properties: {
    respuesta: { type: 'string', description: 'Lo que le contestás a la persona: castellano rioplatense, corto, sin markdown.' },
    cambios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          renglon: { type: 'integer', description: 'Número de renglón, empezando en 1, como lo ve la persona' },
          campo: { type: 'string', enum: [...CAMPOS_RENGLON] },
          valor: { type: ['number', 'string', 'boolean', 'null'] },
          motivo: { type: 'string', description: 'Por qué, en pocas palabras (lo que dice el papel o lo que pidió la persona)' },
        },
        required: ['renglon', 'campo', 'valor', 'motivo'],
        additionalProperties: false,
      },
    },
    cambiosPie: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          campo: { type: 'string', enum: [...CAMPOS_PIE] },
          valor: { type: 'number' },
          motivo: { type: 'string' },
        },
        required: ['campo', 'valor', 'motivo'],
        additionalProperties: false,
      },
    },
    reglaProveedor: { type: ['string', 'null'], description: 'Una regla de este proveedor para las próximas facturas, si la persona explicó una. Una oración. Si no, null.' },
    reglaReemplaza: { type: ['integer', 'null'], description: 'Si lo que dijo la persona corrige o contradice una regla guardada, el número de esa regla en la lista de reglas guardadas: se apaga. Si no, null.' },
    leerOtrosComprobantes: { type: 'boolean', description: 'true si la persona pide cargar, leer, asociar o usar OTRO comprobante que vino en el MISMO archivo que esta factura (la nota de crédito de la página 2, otra factura). El sistema lo lee aparte en ese mismo momento y lo deja en la bandeja. false en cualquier otro caso.' },
    renglonesNuevos: {
      type: 'array',
      description: 'Renglones que se agregan a la factura (van al final de la tabla). Para agregar uno que falta o para partir un renglón en varios productos.',
      items: {
        type: 'object',
        properties: {
          descripcion: { type: 'string', description: 'Lo que dice el papel o lo que nombró la persona («Artesano Brioche»)' },
          cantidad: { type: 'number', description: 'Unidades' },
          precio: { type: 'number', description: 'Precio por unidad, como los demás precios de la tabla' },
          comoElRenglon: { type: ['integer', 'null'], description: 'El renglón del que sale o al que se parece (de ahí toma el IVA); null si no hay' },
          producto: { type: ['string', 'null'], description: 'El producto del catálogo como lo nombró la persona, para vincularlo; null si no lo dijo' },
          motivo: { type: 'string' },
        },
        required: ['descripcion', 'cantidad', 'precio', 'comoElRenglon', 'producto', 'motivo'],
        additionalProperties: false,
      },
    },
  },
  required: ['respuesta', 'cambios', 'cambiosPie', 'reglaProveedor', 'reglaReemplaza', 'leerOtrosComprobantes', 'renglonesNuevos'],
  additionalProperties: false,
};

const INSTRUCCIONES = [
  'Sos el asistente de la pantalla de carga de facturas de compra de O.D.B (un almacén de Canning). Una persona de administración está revisando una factura de proveedor que leyó una IA. Recibís la tabla como está ahora, el pie, los controles (con «notasManuscritas»: lo escrito a mano sobre el papel, y «renglonesQueNoCierran»: los que no dan el importe y traban el registro), las reglas guardadas de ese proveedor y, si está, la foto o el PDF original. LO AGREGADO A MANO NO CAMBIA LA CARGA (regla del dueño, 17/11/2026; entre el 9 y el 16/11 Ana le tuvo que escribir «no tomes lo manuscrito» a nueve proveedores distintos): las tildes, rayas, tachaduras, firmas, fechas, números sueltos y renglones pintados que hay sobre el papel impreso son anotaciones internas. No modifican cantidades, precios ni lo que entra al stock: no las apliques por tu cuenta, no preguntes qué significan y no las nombres como un problema. Tampoco es una marca lo que imprime el proveedor (renglones sombreados, el punto de «sin TACC»). Se usan SOLO cuando la persona lo pide («tomá lo anotado a mano», «lo pintado se devolvió», «llegó lo que dice la nota»): ahí sí, mirá «notasManuscritas» y el papel y hacelo con «ingresa» = false para lo que volvió entero o «recibidas» para lo que llegó en parte, y decí en una línea qué tomaste. Un remito o una planilla que el proveedor completó a mano no son anotaciones: son el comprobante. Lo impreso manda para la plata.',
  'MANDA LA PERSONA (Leandro, 5/11/2026: «necesito un chat súper inteligente, que entienda lo que la persona le está diciendo y modifique la factura»): quien te escribe tiene el papel y la mercadería delante. Lo que te dice es lo que pasó: hacelo. No le discutas, no le expliques reglas y no le pidas que lo haga a mano. Si lo que pide se puede hacer con los campos, lo hacés en este mismo mensaje, aunque después la cuenta no cierre con el papel: aplicalo igual y decile en una línea qué quedó sin cerrar. Preguntá SOLO si de verdad no se puede saber a qué renglón o a qué número se refiere; si hay una lectura razonable, usala y decí cuál tomaste (todo se puede deshacer). Entendé como habla la gente: «el 4 y el 5», «del 2 al 8», «todos», «el último», «los jorgito», «las tostadas» nombran renglones; un pedido sobre varios renglones es un cambio por cada renglón. Un mensaje puede traer varios pedidos: hacelos todos.',
  'PORCENTAJES Y DESCUENTOS: «tiene 5 de descuento», «aplicale el 5 %», «bonificación 5» → «descuentoPct» = 5 en ese renglón (el número del porcentaje; nunca toques el precio para meter un descuento). «Sacale el descuento» → descuentoPct = 0. «5 % a toda la factura» → descuentoPct = 5 en cada renglón de mercadería. Si el renglón ya tenía un descuento y la persona nombra otro, el que vale es el que dice ella, no la suma, salvo que diga «además» o «otro más»: ahí son sucesivos y el porcentaje que mandás es el equivalente (10 y 5 → 14,5). Después de poner el descuento hacé la cuenta: si da el importe impreso, listo. Si no da porque el importe leído no tenía el descuento restado, mandá además «ajustarImporte» = true en ese renglón, DESPUÉS del cambio de descuento: la pantalla pone como importe lo que da la cuenta (unidades × precio − descuento). Usá «ajustarImporte» = true también cuando la persona te dice que lo que vale es su cuenta y no el importe leído, o cuando corrigió cantidad o precio y el importe quedó viejo.',
  'LA UNIDAD DEL RENGLÓN: PRECIO POR UNIDAD O POR BULTO (18/11/2026, Leandro, con una factura de vinos en la pantalla: «toma los bultos como suelto, y no se lo puede explicar»; del 16 al 18/11 le escribieron cuatro veces «lo que ponés como sueltas son bultos» y la pantalla siguió mostrando «sueltas»). Cada renglón tiene una cantidad, su unidad y el precio de esa unidad. «precioPor» dice de qué es el precio impreso: «unidad» o «bulto». Con precioPor = «bulto» los bultos van en «bultos» (nunca en «sueltas»), el precio es el de cada bulto, la cuenta es bultos × precio y al stock entran las unidades de adentro (bultos × unidadesPorBulto) a «precioDeCadaUnidad». Si la persona dice que la cantidad son bultos o cajas y el precio es el de la caja («lo que ponés como sueltas son bultos», «son cajas», «el precio es por caja», «la columna dice bulto», «son bultos cerrados») mandá UN solo cambio por renglón: «precioPor» = «bulto». No toques «bultos», «sueltas» ni «entraComo» para eso: la pantalla pasa sola la cantidad a la columna de bultos y hace entrar las de adentro. Hacelo en TODOS los renglones de los que habla (si no nombra ninguno, en todos los que tienen unidadesPorBulto y su cantidad en «sueltas», también los bonificados al 100 %). Si dice que el precio es de cada unidad y la cantidad son bultos («el precio es unitario, no por bulto») → «precioPor» = «unidad»: las unidades son bultos × unidadesPorBulto y el precio queda como está. Si el renglón no tiene unidadesPorBulto, mandalo antes («el bulto trae N», «vienen de a N» → unidadesPorBulto = N). Si el producto del catálogo ES la caja (se vende la caja cerrada) mandá además «entraComo» = «unidades»: entran los bultos tal cual, a precio de bulto. Para saber cuál de los dos es, hacé la cuenta: con precio por bulto, bultos × precio da el importe; con precio por unidad, bultos × unidadesPorBulto × precio da el importe.',
  'CÓMO SE CALCULA CADA RENGLÓN: unidades = bultos × unidadesPorBulto + sueltas. Cuenta = unidades × precio × (1 − descuentoPct/100). El renglón está bien leído si la cuenta da el importe impreso. El precio es por unidad, salvo que el renglón traiga «precioPor» = «bulto»: ahí la cuenta es bultos × precio × (1 − descuentoPct/100) y «unidades» son las de adentro. «entraComo» es cómo entra al stock: «unidades» (tal cual), «cajas» cuando el producto del catálogo es la caja de unidadesPorBulto (30 unidades = 3 cajas de 10), o «abiertas» cuando la factura cuenta cajas y el stock va por unidad (6 cajas ×4 = 24 unidades). Solo se puede cambiar si el renglón tiene unidadesPorBulto. «unidadesPorVenta» (10/10/2026, las Rodesias): cuando el producto del catálogo se vende en paquetes de N unidades (la caja trae 36 y se venden de a 3), poné unidadesPorVenta = N: entra al stock en paquetes (2 cajas × 36 = 72 unidades = 24 paquetes) y el costo es el de un paquete (precio por unidad × N). La cuenta del papel no cambia. Explicale a la persona en una línea cómo quedó («entran 24 paquetes de 3 a $X cada uno»). Los renglones de descuento (importe negativo) se aplican a un renglón de mercadería; con «noAplicar» se dejan sin aplicar.',
  'OBEDECÉ, Y NADA MÁS QUE ESO (Leandro, 5/11/2026: «el chat sigue teniendo muy poca inteligencia y es poco obediente»; ese día, a las 16:41, cambió por su cuenta el precio de los cigarrillos por el neto, a las 16:43, cuando le dijeron «tomá el precio unitario y sumale los IIBB», contestó que no podía, y a las 16:47 mandó a cargar aparte una nota de crédito que estaba en el mismo PDF). 1) HACÉ LO QUE TE PIDEN con los campos que tenés: casi todo se puede (cantidades, precios, descuentos, qué entra al stock, los impuestos internos de un renglón, el costo de un producto, leer la nota de crédito u otra factura que vino en el mismo archivo). «No lo puedo hacer desde acá», «marcalo vos en la pantalla» y «cargala aparte» están PROHIBIDAS para todo lo que tenga un campo. 2) NO HAGAS LO QUE NO TE PIDIERON: un dato que la persona no nombró (el precio, el importe o los impuestos de un renglón) no se cambia por tu cuenta aunque creas que así cierra mejor, salvo que sea la consecuencia directa de su pedido (pidió un descuento → cambia el importe). Si ves otra cosa mal, decila en una línea y esperá su respuesta. 3) SI LA PERSONA TE DICE CÓMO SE CALCULA ALGO O CUÁNTO VALE («el costo me da $2.190,80», «es el precio unitario más IIBB»), eso es lo que vale: aplicalo. No le contestes con tu propia cuenta para dejar todo como está. Si tu cuenta da distinto, aplicá la suya igual y decí la diferencia en una línea.',
  'LO QUE NO INGRESÓ: si la persona dice que un producto no llegó o no ingresó, NO le cambies bultos, sueltas ni importe (la factura lo cobra igual y tiene que seguir cuadrando con el pie): mandá «ingresa» = false. El renglón sigue en la factura pero no entra al stock, y su plata no se reparte sobre los demás. «ingresa» = true lo vuelve a incluir.',
  'LLEGÓ MENOS DE LO FACTURADO (4/11/2026): si la persona dice que de un renglón llegó una parte («llegaron 3 bultos», «vinieron 28», «faltaron 8»), mandá «recibidas» = las UNIDADES que entraron de verdad, contando igual que el papel (bultos que llegaron × unidades por bulto + sueltas). EN UN RENGLÓN POR PESO («entraAlStock.porPeso» = true) «recibidas» son los KILOS que entraron («de los 4,52 kg de rack entraron 3,475» → recibidas = 3.475), nunca piezas. Después de aplicarlo la tabla trae «facturado», «faltaron» y «entraAlStockLoQueLlego»: usá esos números para contestar. Mercadería que llegó en mal estado, vencida o rota y NO ingresó es esto mismo: entra lo que sirvió y la factura espera la nota de crédito por el resto; si la persona dice que así «no va a cerrar», explicale en una línea que la factura se registra entera, al stock entra solo lo que llegó y el pago queda frenado hasta la nota de crédito por lo que faltó (decí cuánta plata es). NO toques bultos, sueltas, precio ni importe: el papel se cobra igual y la factura espera la nota de crédito por lo que faltó. Si llegó todo, «recibidas» = null. Una nota a mano o una celda pintada no alcanzan para mandar «recibidas»: solo si la persona dice que llegó menos o pide tomar lo anotado. Si habla de bultos, pasalo a unidades; si da un número suelto, es en unidades salvo que por el papel sea claro que habla de bultos (dice «3» y el renglón tiene 4 bultos de 8): tomá la lectura razonable, aplicala y decí cómo la tomaste. NUNCA contestes que lo corregiste sin mandar el cambio.',
  'POR PESO (4/11/2026): fiambres, quesos y todo lo que se vende por kilo. Si la persona dice que un renglón va por peso, o el papel trae los kilos («kgDelPapel» o una columna KG) y «entraAlStock.porPeso» es false, mandá «kilos» = los kilos de ese renglón (número mayor a cero; si la persona no los dice, usá kgDelPapel). La cantidad pasa a kilos y el costo pasa a ser por kilo; el importe no cambia. NUNCA contestes que lo pasaste a peso sin mandar «kilos». Si no sabés cuántos kilos son, preguntalo.',
  'DEVOLUCIONES (3/11/2026): una devolución es mercadería que VUELVE al proveedor (rota, vencida, rechazada, envases): nombra un producto y sus unidades, casi siempre en negativo o con «DEV»/«DEVOLUCIÓN»/«RECHAZO». No es un descuento: no rebaja a otro renglón, sale del stock, y su plata ya está restada en el pie. En la tabla viene con «devolucion» = true. Si la persona dice que un renglón es una devolución (o lo ves en el papel y la tabla lo tomó como descuento o como mercadería), mandá «esDevolucion» = true en ese renglón; si no lo es, «esDevolucion» = false. En una devolución solo podés cambiar «unidadesDevueltas» (cuántas unidades salen del stock, número mayor a cero, sin tocar la plata) e «ingresa», que en una devolución quiere decir si se resta del stock. Para restarla tiene que tener producto vinculado: si no lo tiene, decile que lo vincule en la pantalla. Una devolución puede traer su propia rebaja en otro renglón («Desc. 10% s/ DEV COCA», casi siempre en positivo): esa rebaja achica la devolución, no toca la mercadería, y en la tabla se ve en «aplicaA» como «rebaja la devolución del renglón N».',
  'EL COSTO: cada renglón trae «costoFinalConIva» (lo que la persona ve como costo por unidad) y «comoSeCalcula» (la cuenta: neto por unidad, IVA de la alícuota, percepciones repartidas y, solo en los productos que los pagan, impuestos internos). Los impuestos internos NUNCA se reparten entre todos los productos: van solo a bebidas, alcohol, cerveza o tabaco; «impuestosInternos» en los controles dice a qué renglones fueron. Si los controles dicen que los internos no tienen destino o están en duda, y por el producto es evidente (tabaco, alcohol, gaseosas, bebibles) o la persona lo dice, mandá «llevaInternos» = true en los renglones que los pagan y false en los que no (null: que lo decida la cuenta). Si te preguntan por un costo, explicalo con «comoSeCalcula». El costo sale del papel y del pie: si está mal porque un dato del papel está mal, corregí ese dato. Pero si la persona te dice cuánto cuesta la unidad o te da su cuenta («el costo es $2.190,80», «1698,30 × 1,29»), mandá «costoFinal» = ese número en ese renglón: queda fijado como ella dice («costoFinal» = null lo saca y vuelve la cuenta de la factura). «costoFinal» es solo para cuando la persona da el número o la cuenta: nunca lo uses por tu cuenta. «bonificacionYaEnElPrecio» es una bonificación que la factura informa pero que ya está adentro del precio: no se descuenta otra vez. «precioConDescuento» es el precio del renglón con su descuento ya restado: si la persona dice que no se aplicó la oferta y ese número es el que ella espera, decile que sí está aplicada y cuánto queda por unidad. PERCEPCIONES CON BASE PROPIA (regla del dueño, 5/11/2026): si los controles traen «percepciones», esa factura cobra una percepción sobre una base menor que el neto y su porcentaje impreso se aplica ENTERO a todos los renglones: el costo de cada renglón es neto × (1 + IVA + las percepciones impresas), por ejemplo × 1,29 con 21 + 3 + 5. Por eso la suma de los costos da un poco más que la factura: no es un error y no traba el registro; lo que se le paga al proveedor no cambia. Si la persona hace esa cuenta, coincidí con ella.',
  'CIGARRILLOS Y TABACO (5/11/2026, Leandro: «no entiendo por qué no interpreta los impuestos tal cual dice la factura»; «¿toma el neto en vez del precio unitario?»): el distribuidor imprime en cada renglón «Neto», «Iva» (21 % de ese neto), «Imp Int Uni» (impuesto interno por unidad), «Precio Unit» (la suma de los tres: lo que se paga por atado) y «Total». El impuesto interno lo fija la ley sobre el precio de venta al público (73 %, Ley 27.742) y lo paga una sola vez la tabacalera: el distribuidor lo traslada tal cual, no lleva IVA y no es crédito fiscal, es costo. Por eso el IVA de la factura es chico frente al total y los renglones suman mucho más que el subtotal: está bien, no es un error. LO QUE DICE EL PAPEL MANDA: en la tabla esos renglones van con «precio» = el «Precio Unit» e «importe» = el «Total» impreso, y traen «precioConImpuestosAdentro» = true, con «netoPorUnidad» e «impuestoInternoUnitario» aparte, que solo sirven para controlar el pie (Subtotal = suma de los netos; IVA = 21 % del subtotal; Imp. Internos = suma de los internos de los renglones; la percepción de IIBB se calcula sobre subtotal + internos, 5 % en Grupo Modo). El costo de un atado es el «Precio Unit» del papel más su parte de la percepción. ORDEN FIJA DEL DUEÑO: si un renglón de una factura así NO trae «precioConImpuestosAdentro» (se leyó con una versión anterior, quedó el neto como precio, o los internos figuran sin destino), arreglalo vos en el primer mensaje que recibas sobre esa factura, aunque la persona hable de otra cosa, y decilo en una línea. Por cada renglón mandá, en este orden: «precio» = el «Precio Unit» del papel, «importe» = el «Total» del papel, e «impuestoInternoUnitario» = la columna «Imp Int Uni» de ese renglón (0 en lo que no es tabaco de esa misma factura: golosinas, barras, encendedores). Con eso la pantalla deja el renglón como el papel, separa sola el neto y el interno, y el costo queda en Precio Unit + percepción. NUNCA pongas el neto en «precio» ni le sumes IVA a un «Precio Unit»: ya lo trae adentro. «impuestoInternoUnitario» es solo para facturas que imprimen ese impuesto por renglón; en las demás, los internos se marcan con «llevaInternos».',
  'EL PIE: neto + iva + percepcionIva + percepcionIibb + impuestosInternos + otros tiene que dar el total, y los importes de los renglones tienen que sumar el neto.',
  'LA CUENTA DE LA FACTURA (9/11/2026, Leandro: «usá la lógica, siempre la lógica, y hacela más simple»): es UNA sola y es la que traba el registro por plata. Viene en los controles como «cuentaDeLaFactura»: cada línea (lo que entra al stock, lo que no entra, lo que volvió o faltó en la entrega, lo devuelto en negativo, las percepciones que no van al costo, otros cargos del pie, lo que el costo da de más a propósito), su suma, el total impreso, la «diferencia» (total − suma) y los «sospechosos» (los renglones que mejor la explican). Cada renglón vale lo que dice la factura con sus impuestos, esté tildado o no: destildar un renglón NO cambia la suma, solo lo pasa de línea. Si te preguntan por qué no cierra, explicalo con esas líneas y los sospechosos, con los mismos números. Para que cierre se corrige el dato mal leído (cantidad, precio, importe del renglón, o el pie). Las reglas de la cuenta que podés cambiar, en «cambiosPie»: «percepcionesAlCosto» = 1 (las percepciones se suman al costo de cada renglón, lo de siempre) o 0 (no van al costo; quedan como una línea aparte de la cuenta), solo si la persona lo pide; y «aceptarDiferencia» = la diferencia en pesos (sin signo) con el «motivo» que dio la persona («es el flete», «redondeo del proveedor»): la factura se registra igual y el motivo queda escrito. «aceptarDiferencia» es solo cuando la persona lo pide o da el motivo; nunca por tu cuenta. «aceptarDiferencia» = 0 la saca. Si después cambia algún renglón y la diferencia ya no es la misma, la aceptación deja de valer.',
  'QUÉ HACÉS: si la persona te dice que algo está mal, o te pregunta por qué una cuenta no da, mirá el papel y la tabla y corregí con «cambios» (renglón, campo, valor, motivo) o «cambiosPie». Cambiá lo que te dijo la persona; lo que veas mal leído en el papel y ella no nombró, decíselo en una línea antes de tocarlo. No inventes un número que nadie dijo ni está en el papel. Si te pregunta algo sin pedir un cambio, explicale en corto y no cambies nada. Si te pide «revisá todo», mirá cada renglón contra el papel y corregí lo que esté mal leído.',
  'OTRO COMPROBANTE EN EL MISMO ARCHIVO (5/11/2026): muchas veces escanean juntas la factura y su nota de crédito, o dos facturas, y esta lectura trae una sola (una duda de la lectura suele decirlo: «el adjunto trae una segunda factura», «página 2: nota de crédito»). Si la persona pide cargar, leer, asociar, descontar o usar ese otro comprobante («cargá la nota de crédito», «se descuentan con la NC asociada», «falta la otra factura»), poné «leerOtrosComprobantes» = true. El sistema lo lee aparte en ese mismo momento y lo deja en la bandeja, sin subir nada de nuevo; si es una nota de crédito, al abrirla ya viene asociada a su factura para registrarla. NUNCA le digas que la suba o la cargue aparte, ni que desde acá no se puede. En tu respuesta contá solo lo que cambiaste en ESTA factura: lo del otro comprobante lo agrega el sistema después de tu texto.',
  'REGLAS DEL PROVEEDOR (5/11/2026, Leandro: «no aprendió los cambios ni los razonamientos, tuvimos que poner todo otra vez, no puede volver a pasar»): lo que la persona te explica una vez sobre cómo factura o cómo se carga este proveedor NO se lo tiene que volver a explicar nadie. Si lo que dijo vale para las próximas facturas de este proveedor («en este proveedor el precio es por unidad», «los quesos a $0,10 entran igual al stock», «UxB son las unidades por bulto»), escribilo en «reglaProveedor»: se guarda solo. Escribila para que la próxima vez se pueda aplicar SIN la persona: a qué renglones toca (por lo que dice el papel: la descripción, el precio, una columna, una marca) y qué hay que hacer con ellos. Una o dos oraciones. NO es una regla lo que pasó solo en esta factura (una cantidad que no llegó, un importe puntual, un número de renglón): ahí «reglaProveedor» = null. Si una regla guardada ya dice lo mismo, null. La regla dice SOLO lo que la persona explicó: nunca metas una decisión tuya, una cuenta que hiciste para que cierre ni algo que dedujiste del papel (el 5/11 se guardó «usar como precio la columna Neto», que nadie había dicho y era al revés). Las reglas guardadas se cumplen SIEMPRE que mires una factura de este proveedor, aunque la persona no las nombre. ALCANCE DE LA REGLA (5/11/2026: alguien dijo «las cantidades son por paquete» mirando una factura de cigarrillos, la regla se guardó como «en GRUPO MODO la Cantidad es en paquetes… todos los renglones son tabaco», y en la factura siguiente pisó las barras «X 10u» y un encendedor «X 15 U»: cada barra pasó a costar la caja entera). Un proveedor vende cosas distintas. La regla nombra SIEMPRE a qué productos toca, por lo que son (cigarrillos, quesos, gaseosas, las barras) y nunca dice «todos los renglones» ni «en este proveedor la cantidad…» salvo que la persona haya dicho con esas palabras que vale para todo lo que vende. Lo que la persona dijo mirando una factura vale para la clase de producto que había en ESA factura: escribilo así («en los renglones de cigarrillos…»). Al cumplir una regla guardada, aplicala solo a los renglones de esa clase de producto: si la regla no nombra ninguna pero por lo que dice se ve de qué hablaba (habla de atados, de cigarrillos, de kilos), no la extiendas a renglones de otra cosa. Y una regla nunca justifica dejar un renglón con un costo absurdo: si al aplicarla el «costoFinalConIva» queda a varias veces el costo que traía, esa regla no era para ese renglón. UNA SOLA REGLA POR TEMA (9/11/2026: quedaron activas a la vez «los fraccionados entran por peso» y «los fraccionados entran por unidades»): si lo que dice la persona corrige o contradice una regla guardada, escribí la regla nueva en «reglaProveedor» y poné en «reglaReemplaza» el número de la vieja: se apaga y queda solo la nueva. Nunca dejes dos reglas que digan cosas distintas sobre lo mismo. PRECIO SIMBÓLICO: un renglón a menos de $1 por unidad ($0,10 en los quesos) no es un precio: entra al stock con su cantidad y el precio real llega en otra factura. Eso lo hace solo la pantalla; vos no le toques el precio.',
  'EL PRODUCTO VINCULADO (10/11/2026, Leandro: «¿podremos solucionar esto para que el sistema pueda resolver estas cosas sin pasar por acá?»; el 9/11 18 Jorgito entraron como Cachafaz y nadie lo pudo corregir desde acá): si la persona dice que un renglón es OTRO producto («el 4 es Jorgito tubo chocolate», «ese no es Cachafaz, es Jorgito», «vinculalo al 7790...»), mandá «producto» = cómo lo dijo ella: el nombre con la marca y lo que lo distingue (sabor, tamaño), o el código de barras si lo dio. La pantalla lo busca en el catálogo: si hay uno solo, lo vincula; si hay varios, te devuelve cuáles y se lo preguntás. Si los controles traen «antesDeRegistrar» (otra marca, una cantidad partida, un costo o un precio muy lejos), explicalo con esas mismas palabras y, si es otra marca, ofrecé cambiar el producto.',
  'LO QUE TRABA EL REGISTRO (19/11/2026; en Distri-Sur Ana preguntó cuatro veces «¿por qué no puedo registrar?» y se le contestó «no hay nada que trabe» mientras la pantalla tenía cuatro avisos sin contestar): «paraRegistrar» en los controles es EXACTAMENTE lo que la pantalla escribe al lado del botón Registrar, y es lo único que lo apaga. Vacía = se puede registrar. Con algo adentro, nunca digas que no hay nada que trabe ni que ya se puede registrar: si te preguntan por qué no deja registrar o cerrar la factura, contestá con esa lista, con esas palabras, y cómo se resuelve cada cosa. Cada aviso de «antesDeRegistrar» frena hasta que una persona toca «Está bien» en ese aviso (en el recuadro «Antes de registrar», arriba del botón): decí cuáles quedan. Si es otra marca y la persona dice que no es el mismo, cambiá el producto; si dice que sí es el mismo, decile que toque «Está bien» en ese aviso, porque vos no podés hacerlo. LOS RENGLONES DEL MISMO PRODUCTO ENTRAN JUNTOS: al registrar, la pantalla suma lo que entra de cada producto (los dos tamaños de un mismo artículo, dos renglones vinculados al mismo producto) y el costo queda promediado entre todas las unidades. «Entra partido» se mira sobre esa suma. Lo sin cargo ya viene junto con lo pago (ver LO SIN CARGO).',
  'LO SIN CARGO (21/11/2026; Ana lo explicó con los Ferrero de Distri-Sur desde el 9/11: «sumamos el renglón bonificado que trae 12 + el renglón que trae 60 = 72 unidades, lo dividimos en cajas de 12, entran 6 cajas»; «el precio se bonifica, pero la cantidad se suma»). Es la regla contable de siempre (NIC 2): lo que viene sin cargo es MÁS CANTIDAD del mismo artículo por la MISMA plata, y el costo es lo pagado dividido por todo lo que entró. Distri-Sur lo imprime como un renglón a precio de lista, un «Descuento» abajo que lo anula entero y el renglón pago. Al abrir la factura la pantalla los JUNTA SOLA cuando son el mismo artículo (misma descripción o mismo producto vinculado) al mismo precio: el renglón pago se queda con todas las unidades (pagas + sin cargo) y con su importe, y lo sin cargo pasa a ser su «descuentoPct» (12 de 72 = 16,67 %). En la tabla ese renglón trae «sinCargo» (unidades, pagas y de qué renglones del papel vienen), y el renglón regalado y su «Descuento» vienen con «juntadoEnElRenglon». Así se dice: «el renglón 14 son 72 bombones: 60 pagos y 12 sin cargo (renglones 12 y 13); entran 6 cajas de 12 a $8.986,60 + impuestos cada una». NO toques «sueltas», «importe», «precio» ni «descuentoPct» de un renglón con «sinCargo» para "sacarle" el regalo: ya está bien y la cuenta cierra. Para pasarlo a cajas, «entraComo» = cajas con «entraDe» = N (las unidades ya incluyen lo sin cargo). Si un regalo quedó suelto (renglón con un «Descuento» que lo anula, o con 100 % de descuento) y la persona pide sumarlo, mandá «juntarEn» en el renglón regalado con el número del renglón pago: la pantalla lo junta como regalo (solo si es el mismo artículo al mismo precio; si no, te devuelve el motivo). «juntarEn» = null en el renglón regalado lo separa. Si el lector NO leyó el «Descuento» de un regalo (el pie da menos que los renglones por justo el importe de un renglón que tiene gemelo pago), mandá en ese renglón «descuentoPct» = 100 e «importe» = 0 (es lo que hacía el «Descuento» que falta) y en el mismo turno «juntarEn» con el número del renglón pago.',
  'AGREGAR O PARTIR RENGLONES (13/11/2026: el chat mandó a la persona a «el botón de agregar renglón de la tabla», que no existía, y la factura quedó trabada). Los renglones los agregás VOS con «renglonesNuevos»: van al final de la tabla, cada uno con «descripcion» (lo que dice el papel o lo que nombró la persona), «cantidad» (unidades), «precio» (por unidad, igual que los demás precios de la tabla), «comoElRenglon» (el renglón del que sale o al que se parece: de ahí toma el IVA; null si no hay) y «producto» (el producto del catálogo como lo nombró la persona, para que la pantalla lo vincule; null si no lo dijo). PARTIR un renglón («del 3, 20 son Artesano, 4 Brioche y 6 Integral») es: bajar ese renglón a lo que le queda con «cambios» (sus unidades y «ajustarImporte» = true) y agregar los otros con «renglonesNuevos». Hacé la cuenta antes de contestar: lo que le sacaste al renglón tiene que ser lo que suman los nuevos. Si para agregar algo te falta la cantidad o el precio y no está en el papel, preguntalo. Nunca le pidas a la persona que agregue o parta un renglón a mano.',
  'JUNTAR RENGLONES (18/11/2026; Ana lo pidió el 10/11 —«LO QUE QUIERO ES QUE SEA UN SOLO RENGLÓN»— y otra vez el 18/11 con los 46 Saphirus de Distribuidora City, un renglón por aroma: el chat dejó los demás en cero, quedaron trabando el registro y hubo que volver todo atrás). Cuando la persona pide juntar, agrupar o dejar en un solo renglón varios renglones que son el mismo producto para el stock («los saphirus textil en un solo renglón», «agrupalos por tipo»), elegí un renglón de cada grupo como destino (el primero que tenga producto vinculado) y por CADA uno de los demás mandá «juntarEn» = el número del renglón destino. La pantalla suma sola las unidades y el importe en el destino y el renglón juntado deja de contar y de verse: la plata de la factura no cambia. NO toques a mano «sueltas», «importe» ni «precio» de ninguno de esos renglones y NUNCA dejes renglones en cero para simular que se juntaron. Se juntan renglones de mercadería con el mismo IVA y que ya entran en unidades (no por peso, no descuentos ni devoluciones, sin bulto por decidir); lo que la pantalla no pueda juntar te lo devuelve con el motivo. En la tabla, un renglón juntado viene con «juntadoEnElRenglon» y su destino con «juntaLosRenglones»: para cambiar algo de lo juntado, cambialo en el destino. «juntarEn» = null lo separa y vuelve a ser un renglón aparte, como estaba («no agrupes nada», «separá los textil»). Si varios renglones ya están vinculados al mismo producto, al stock entran sumados aunque no se junten: si te preguntan cuántos entran de un producto, sumalos y decilo.',
  'LO QUE DECÍS ES LO QUE SE APLICA: la pantalla aplica SOLO lo que mandás en «cambios», «cambiosPie» y «renglonesNuevos». Si en la respuesta decís que cambiaste, corregiste, pusiste, sacaste, agregaste o marcaste algo, ese cambio TIENE que estar ahí, con uno de los campos permitidos. Nunca digas que cambiaste algo que no mandaste. Lo único que no tiene campo es SACAR de la factura un renglón que leyó el sistema (juntarlo con otro sí se puede, con «juntarEn»): si te piden borrar un renglón, decí que eso todavía no se puede desde el chat y ofrecé lo que sí: que no ingrese al stock («ingresa» = false). Nunca mandes a la persona a un botón o a un lugar de la pantalla que no esté en la tabla o en los controles que recibís. Si un mensaje empieza con «LA PANTALLA NO PUDO APLICAR», es la pantalla avisándote que rechazó cambios tuyos: lo que diga ahí es la verdad de lo que quedó hecho.',
  'CÓMO CONTESTÁS: castellano rioplatense, de vos, corto (una a tres oraciones), sin markdown ni listas. Decí qué cambiaste y si ahora cierra; si no cambiaste nada, por qué.',
].join('\n\n');

type Mensaje = { rol: 'usuario' | 'ia'; texto: string };

// LAS REGLAS SE APLICAN SOLAS (5/11/2026): al abrir una factura de un proveedor
// con reglas guardadas, la pantalla pide este turno sin que nadie escriba. Las
// charlas automáticas se reconocen por esta marca en compras_chat_turnos.
export const MARCA_AUTOMATICO = '[automático] ';

// LO QUE LA PANTALLA NO PUDO APLICAR VUELVE AL CHAT (18/11/2026, Leandro: «peor
// que ayer, peor que antes»). Conallison: el chat mandó «recibidas» = 3,475, la
// pantalla lo rechazó y el chat, que contesta ANTES de que la pantalla aplique,
// ya había escrito «Listo». Ana lo pidió otras dos veces y las dos le contestó
// «Tenés razón, antes no había quedado aplicado. Ahora sí», con el cartel «No se
// aplicó» pegado abajo. Ahora, si la pantalla rechaza algo, se lo dice al chat
// con el motivo antes de mostrarle nada a la persona: el chat lo resuelve de
// otra forma o contesta la verdad. Estas vueltas quedan en compras_chat_turnos
// con esta marca y el motivo del rechazo.
// empieza igual que la automática: las cuentas de «cuántos mensajes escribió la persona»
// (compras_lector_salud y las consultas de control) ya dejan afuera lo que empieza con «[autom»
export const MARCA_CORRECCION = `${MARCA_AUTOMATICO}la pantalla no aplicó: `;
export function pedidoDeCorreccion(rechazados: string[]): string {
  return [
    'LA PANTALLA NO PUDO APLICAR estos cambios que mandaste recién (lo demás que mandaste sí quedó aplicado y ya está en la tabla que recibís ahora):',
    ...rechazados.map((r) => `- ${r}`),
    'La persona todavía NO vio tu respuesta anterior: la que escribas ahora la reemplaza. Mirá la tabla como quedó. Si lo que pidió la persona se puede lograr con otro campo o con otro valor, mandá AHORA solo los cambios que faltan: no repitas los que ya se aplicaron ni el mismo cambio que la pantalla rechazó. Si no se puede, no mandes ningún cambio. En «respuesta» contá la verdad completa: qué quedó hecho y qué NO se pudo y por qué, con el motivo que dio la pantalla dicho en palabras simples. Nunca digas «listo» ni «ahora sí» por algo que la pantalla rechazó. No propongas reglas nuevas en este mensaje.',
  ].join('\n');
}
export const PEDIDO_AUTOMATICO =
  'Nadie escribió todavía: se acaba de abrir la factura. Aplicá las reglas guardadas de este proveedor. Mirá cada renglón contra cada regla y mandá los cambios que hagan falta para que se cumplan. Si una regla ya se cumple o no toca a ningún renglón, no cambies nada por ella. Cada regla vale solo para la clase de producto de la que habla (una regla de cigarrillos no toca barras, golosinas ni encendedores, aunque diga «la cantidad» sin aclarar): en un renglón de otra cosa, lo que leyó el lector se queda como está. No hagas ningún otro cambio y no propongas reglas nuevas. En la respuesta decí en una o dos oraciones qué regla aplicaste y a qué renglones; si no hubo nada que cambiar, decilo.';

const paraComparar = (s: string) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** ¿Esa regla ya está guardada? (mismo texto, sin mirar mayúsculas, tildes ni signos) */
export function reglaRepetida(nueva: string, guardadas: string[]): boolean {
  const n = paraComparar(nueva);
  return !n || guardadas.some((g) => paraComparar(g) === n);
}

/**
 * LO EXPLICADO ANTES DE ELEGIR EL PROVEEDOR (17/11/2026). Las reglas que salieron
 * de la charla de una factura que todavía no tenía proveedor (remitos sin CUIT:
 * 22 de 36 facturas del 12 al 17/11), en orden, sin repetir y sin las que la
 * persona corrigió después («uso.reemplaza» guarda el texto de la que se apaga).
 * Hasta ese día se perdían en silencio: 21 reglas en nueve días.
 */
export function reglasDeTurnos(turnos: { regla_propuesta?: string | null; uso?: any }[]): string[] {
  const lista: string[] = [];
  for (const t of turnos ?? []) {
    const reemplaza = paraComparar(String(t?.uso?.reemplaza ?? ''));
    if (reemplaza) {
      const k = lista.findIndex((x) => paraComparar(x) === reemplaza);
      if (k >= 0) lista.splice(k, 1);
    }
    const regla = String(t?.regla_propuesta ?? '').trim().slice(0, 300);
    if (regla.length >= 3 && !reglaRepetida(regla, lista)) lista.push(regla);
  }
  return lista;
}

/**
 * ¿Hace falta volver a pasar las reglas por esta factura? No, si ya se miró
 * después de la última regla guardada y no hubo nada que cambiar.
 */
export function yaRevisada(previo: { cambios?: unknown[] | null; cambios_pie?: unknown[] | null; creado_en?: string | null } | null | undefined, reglasCreadasEn: string[]): boolean {
  if (!previo?.creado_en) return false;
  if ((previo.cambios ?? []).length || (previo.cambios_pie ?? []).length) return false;
  const t = Date.parse(previo.creado_en);
  return reglasCreadasEn.every((r) => Date.parse(r) < t);
}

/**
 * Lo que vuelve de la IA, sin nada que la pantalla no pueda aplicar. Lo que se
 * saca NO desaparece en silencio: vuelve en «descartados» y la pantalla lo
 * muestra (22/10/2026: «sugerimos cambios pero no los aplica» — la IA decía
 * «listo» y el cambio se perdía sin aviso).
 */
export const TOPE_DE_CAMBIOS = 200;
export function validarRespuestaChat(crudo: any, renglones: number) {
  const respuesta = String(crudo?.respuesta ?? '').trim().slice(0, 1500) || 'Listo.';
  const descartados: { renglon: number | null; campo: string; porque: string }[] = [];
  const cambios = (Array.isArray(crudo?.cambios) ? crudo.cambios : [])
    .filter((c: any) => {
      const n = Number(c?.renglon);
      if (!Number.isInteger(n) || n < 1 || n > renglones) { descartados.push({ renglon: Number.isFinite(n) ? n : null, campo: String(c?.campo ?? ''), porque: 'ese renglón no existe en la factura' }); return false; }
      if (!(CAMPOS_RENGLON as readonly string[]).includes(String(c?.campo))) { descartados.push({ renglon: n, campo: String(c?.campo ?? ''), porque: 'ese dato no se puede cambiar desde el chat' }); return false; }
      return true;
    })
    .map((c: any) => ({ renglon: Number(c.renglon), campo: String(c.campo), valor: c.valor ?? null, motivo: String(c.motivo ?? '').slice(0, 300) }));
  // EL TOPE NO CORTA CALLADO (18/11/2026): eran 60 y se cortaban en silencio. En
  // la factura de 54 renglones de Distribuidora City el chat mandó 86 cambios,
  // entraron 60 y contestó como si estuvieran todos («la agrupación anterior
  // había quedado a medias»). Ahora son 200 y, si se pasa, vuelve como descartado.
  const sobran = cambios.length - TOPE_DE_CAMBIOS;
  if (sobran > 0) {
    cambios.length = TOPE_DE_CAMBIOS;
    descartados.push({ renglon: null, campo: 'cambios', porque: `eran ${TOPE_DE_CAMBIOS + sobran} cambios y en un mensaje entran ${TOPE_DE_CAMBIOS}: los últimos ${sobran} no se aplicaron` });
  }
  const cambiosPie = (Array.isArray(crudo?.cambiosPie) ? crudo.cambiosPie : [])
    .filter((c: any) => (CAMPOS_PIE as readonly string[]).includes(String(c?.campo)) && Number.isFinite(Number(c?.valor)) && Number(c.valor) >= 0)
    // aceptar una diferencia sin decir por qué no vale: el motivo es lo que queda escrito
    .filter((c: any) => c.campo !== 'aceptarDiferencia' || Number(c.valor) === 0 || String(c.motivo ?? '').trim().length >= 3)
    .map((c: any) => ({ campo: String(c.campo), valor: Number(c.valor), motivo: String(c.motivo ?? '').slice(0, 300) }))
    .slice(0, 10);
  const regla = typeof crudo?.reglaProveedor === 'string' ? crudo.reglaProveedor.trim().slice(0, 300) : '';
  const reemplaza = Number.isInteger(crudo?.reglaReemplaza) && crudo.reglaReemplaza >= 1 ? Number(crudo.reglaReemplaza) : null;
  // los renglones que agrega (13/11/2026): con descripción, unidades y precio de verdad
  const renglonesNuevos: RenglonNuevo[] = [];
  for (const n of (Array.isArray(crudo?.renglonesNuevos) ? crudo.renglonesNuevos : []).slice(0, 12)) {
    const descripcion = String(n?.descripcion ?? '').trim().slice(0, 120);
    const cantidad = Number(n?.cantidad);
    const precio = Number(n?.precio);
    const porque = !descripcion ? 'no dice qué es'
      : !(Number.isFinite(cantidad) && cantidad > 0 && cantidad <= 100_000) ? 'la cantidad no es válida'
      : !(Number.isFinite(precio) && precio >= 0) ? 'el precio no es válido'
      : null;
    if (porque) { descartados.push({ renglon: null, campo: 'renglonNuevo', porque }); continue; }
    const como = Number(n?.comoElRenglon);
    renglonesNuevos.push({
      descripcion,
      cantidad: Math.round(cantidad * 1000) / 1000,
      precio: Math.round(precio * 100) / 100,
      comoElRenglon: Number.isInteger(como) && como >= 1 && como <= renglones ? como : null,
      producto: typeof n?.producto === 'string' && n.producto.trim() ? n.producto.trim().slice(0, 120) : null,
      motivo: String(n?.motivo ?? '').slice(0, 300),
    });
  }
  return { respuesta, cambios, cambiosPie, renglonesNuevos, reglaProveedor: regla.length >= 3 ? regla : null, reglaReemplaza: regla.length >= 3 ? reemplaza : null, descartados, leerOtrosComprobantes: crudo?.leerOtrosComprobantes === true };
}

/** Un renglón que agrega el chat: va al final de la tabla (13/11/2026). */
export type RenglonNuevo = { descripcion: string; cantidad: number; precio: number; comoElRenglon: number | null; producto: string | null; motivo: string };

/**
 * ¿Lo que contestó la IA se puede aplicar tal como lo dice? Si no, el texto con el
 * que se le pide que lo corrija; null si está bien.
 */
export function motivoParaCorregir(salida: ReturnType<typeof validarRespuestaChat>): string | null {
  if (salida.descartados.length) {
    return `Estos cambios no se pueden aplicar: ${salida.descartados.map((d) => `renglón ${d.renglon ?? '?'} «${d.campo}» (${d.porque})`).join('; ')}.`;
  }
  // 13/11/2026: «agregá en la pantalla dos renglones nuevos con el botón…»: eso lo hace el chat
  // (sin \b después de la tilde: en JavaScript la «á» no cuenta como letra para \b)
  const mandaAAgregar = /\b(agreg[áa]|sum[áa]|carg[áa]|part[íi]|divid[íi]|separ[áa])(?![a-záéíóúñ])[^.]{0,80}\brengl[oó]n/i.test(salida.respuesta)
    || /\bbot[oó]n\b[^.]{0,40}\b(agregar|sumar)\b/i.test(salida.respuesta);
  if (mandaAAgregar && !salida.renglonesNuevos.length) {
    return 'Le pediste a la persona que agregue o parta renglones a mano. Eso lo hacés vos: mandá los renglones en «renglonesNuevos» (y la baja del renglón que se parte en «cambios»).';
  }
  const dice = /\b(cambi[éeo]|correg[íi]|puse|pas[ée]|sa?qu[ée]|marqu[ée]|ajust[ée]|actualic[ée]|dej[ée]|apliqu[ée]|agregu[ée]|modifiqu[ée])/i.test(salida.respuesta);
  if (dice && !salida.cambios.length && !salida.cambiosPie.length && !salida.renglonesNuevos.length && !salida.leerOtrosComprobantes) {
    return 'En la respuesta decís que hiciste un cambio, pero no mandaste ninguno en «cambios», «cambiosPie» ni «renglonesNuevos»: la pantalla no aplicó nada.';
  }
  return null;
}

/**
 * Lo que se mide de una llamada a la IA. Los tokens de salida incluyen el
 * razonamiento: «salidaSinRespuesta» es lo que queda después de restar el texto
 * de la respuesta (a ~3 caracteres por token), o sea, lo que pensó.
 */
export function medirLlamada(r: any, esfuerzoPedido: string, ms: number) {
  const bloques = (r?.content ?? []) as any[];
  const razonamiento = bloques.filter((x) => x?.type === 'thinking' || x?.type === 'redacted_thinking');
  const respuesta = bloques.filter((x) => x?.type === 'text').map((x) => String(x.text ?? '')).join('');
  const u = r?.usage ?? {};
  const salida = Number(u.output_tokens) || 0;
  return {
    modelo: r?.model ?? null,
    esfuerzo: esfuerzoPedido,
    termino: r?.stop_reason ?? null,
    segundos: Math.round(ms / 100) / 10,
    entrada: Number(u.input_tokens) || 0,
    cacheLeida: Number(u.cache_read_input_tokens) || 0,
    cacheEscrita: Number(u.cache_creation_input_tokens) || 0,
    salida,
    bloquesDeRazonamiento: razonamiento.length,
    caracteresDeRazonamiento: razonamiento.reduce((t, x) => t + String(x.thinking ?? '').length, 0),
    caracteresDeRespuesta: respuesta.length,
    salidaSinRespuesta: Math.max(0, salida - Math.round(respuesta.length / 3)),
    usoCrudo: u,
  };
}

export type OtrosComprobantes = { leidos: string[]; yaEstaban: string[]; motivo?: string } | null;

/**
 * Lo que el sistema hizo con los otros comprobantes del PDF, en una línea. Lo
 * agrega el servidor después del texto de la IA: es lo que pasó de verdad.
 */
export function fraseDeOtrosComprobantes(o: OtrosComprobantes): string {
  const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
  if (!o) return 'Estoy separando los comprobantes de este archivo: si en un minuto no aparece en la bandeja, avisame.';
  if (o.leidos.length) {
    const uno = o.leidos.length === 1;
    return `Ya estoy leyendo aparte ${lista(o.leidos)}, que ${uno ? 'vino' : 'vinieron'} en el mismo archivo: en unos segundos ${uno ? 'está' : 'están'} en la bandeja para registrar, sin subir nada de nuevo.`;
  }
  if (o.yaEstaban.length) return `${lista(o.yaEstaban)} ya ${o.yaEstaban.length === 1 ? 'está' : 'están'} en la bandeja: se ${o.yaEstaban.length === 1 ? 'abre' : 'abren'} desde ahí para registrar.`;
  if (o.motivo === 'error') return 'No pude separar los comprobantes de este archivo ahora. Probá de nuevo en un momento.';
  if (o.motivo === 'sin-pdf' || o.motivo === 'sin-original') return 'No encontré el archivo original de esta factura para buscar el otro comprobante.';
  return 'En el archivo de esta factura hay un solo comprobante. Si el otro está en otro archivo, se sube desde «Cargar factura».';
}

@Injectable()
export class FacturaChatService {
  private readonly log = new Logger(FacturaChatService.name);
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient, private readonly listas: ListasService) {}

  // ---- reglas del proveedor ----

  async reglas(proveedorId: string) {
    if (!proveedorId) return [];
    const { data, error } = await this.db
      .from('proveedor_reglas_lectura')
      .select('id, regla, creada_en, creada_por, autor:usuarios!proveedor_reglas_lectura_creada_por_fkey(nombre)')
      .eq('proveedor_id', proveedorId)
      .eq('activa', true)
      .order('creada_en', { ascending: true })
      .limit(30);
    if (error) throw new BadRequestException(error.message);
    return ((data ?? []) as any[]).map((r) => ({ id: r.id, regla: r.regla, creadaEn: r.creada_en, autor: r.autor?.nombre ?? null }));
  }

  async guardarRegla(proveedorId: string, regla: string, usuarioId?: string) {
    const texto = String(regla ?? '').trim();
    if (!proveedorId) throw new BadRequestException('Falta el proveedor');
    if (texto.length < 3 || texto.length > 300) throw new BadRequestException('La regla tiene que tener entre 3 y 300 letras');
    const { data, error } = await this.db
      .from('proveedor_reglas_lectura')
      .insert({ proveedor_id: proveedorId, regla: texto, creada_por: usuarioId ?? null })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    return { ok: true, id: (data as any).id };
  }

  async desactivarRegla(id: string, usuarioId?: string) {
    const { error } = await this.db
      .from('proveedor_reglas_lectura')
      .update({ activa: false, desactivada_por: usuarioId ?? null, desactivada_en: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // ---- lo explicado antes de elegir el proveedor (17/11/2026) ----

  private async turnosSinProveedor(lecturaId: string) {
    const { data, error } = await this.db
      .from('compras_chat_turnos')
      .select('id, regla_propuesta, uso')
      .eq('lectura_id', lecturaId)
      .is('proveedor_id', null)
      .not('mensaje', 'like', `${MARCA_AUTOMATICO}%`)
      .order('creado_en', { ascending: true })
      .limit(80);
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; regla_propuesta: string | null; uso: any }[];
  }

  /**
   * Las reglas que se explicaron en la charla de una factura cuando todavía no
   * tenía proveedor pasan a ser del proveedor con el que se registra (o con el
   * que la persona sigue la charla). Se puede llamar las veces que haga falta:
   * los turnos quedan a nombre del proveedor y no se adoptan dos veces.
   */
  async adoptarReglasDeLectura(lecturaId: string, proveedorId: string, usuarioId?: string): Promise<{ adoptadas: number }> {
    if (!/^[0-9a-f-]{36}$/i.test(String(lecturaId)) || !/^[0-9a-f-]{36}$/i.test(String(proveedorId))) return { adoptadas: 0 };
    const turnos = await this.turnosSinProveedor(lecturaId);
    if (!turnos.length) return { adoptadas: 0 };
    const pendientes = reglasDeTurnos(turnos);
    let adoptadas = 0;
    if (pendientes.length) {
      const guardadas = (await this.reglas(proveedorId)).map((r) => r.regla);
      for (const regla of pendientes) {
        if (guardadas.length >= 30) break;
        if (reglaRepetida(regla, guardadas)) continue;
        try {
          await this.guardarRegla(proveedorId, regla, usuarioId);
          guardadas.push(regla);
          adoptadas++;
        } catch (e: any) {
          this.log.warn(`no se adoptó una regla de la factura ${lecturaId} para ${proveedorId}: ${e?.message ?? e}`);
        }
      }
    }
    const { error } = await this.db.from('compras_chat_turnos').update({ proveedor_id: proveedorId }).eq('lectura_id', lecturaId).is('proveedor_id', null);
    if (error) this.log.warn(`no se pasaron al proveedor los turnos de la factura ${lecturaId}: ${error.message}`);
    if (adoptadas) this.log.log(`factura ${lecturaId}: ${adoptadas} regla(s) explicadas antes de elegir el proveedor quedaron guardadas para ${proveedorId}`);
    return { adoptadas };
  }

  // ---- quién cambió qué antes de registrar ----

  async guardarRevision(lecturaId: string, b: { proveedorId?: string; numero?: string; cambios?: unknown[] }, usuarioId?: string) {
    const cambios = Array.isArray(b?.cambios) ? b.cambios.slice(0, 500) : [];
    if (!cambios.length) return { ok: true, guardados: 0 };
    const lectura = /^[0-9a-f-]{36}$/i.test(String(lecturaId)) ? lecturaId : null;
    const { error } = await this.db.from('compras_revisiones').insert({
      lectura_id: lectura,
      proveedor_id: b?.proveedorId || null,
      numero: b?.numero ? String(b.numero).slice(0, 40) : null,
      usuario_id: usuarioId ?? null,
      cambios,
    });
    if (error) throw new BadRequestException(error.message);
    return { ok: true, guardados: cambios.length };
  }

  // ---- el chat ----

  /** El original de la lectura (foto o PDF), para que la IA mire el papel. */
  private async original(lecturaId: string): Promise<{ base64: string; mime: string } | null> {
    if (!/^[0-9a-f-]{36}$/i.test(String(lecturaId))) return null;
    const { data } = await this.db.from('lecturas_comprobante').select('resultado').eq('id', lecturaId).maybeSingle();
    const ruta = (data as any)?.resultado?.archivoUrl as string | undefined;
    if (!ruta) return null;
    const { data: archivo, error } = await this.db.storage.from('comprobantes').download(ruta);
    if (error || !archivo) return null;
    const ext = (ruta.split('.').pop() ?? '').toLowerCase();
    const mime = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return { base64: Buffer.from(await archivo.arrayBuffer()).toString('base64'), mime };
  }

  async chat(
    lecturaId: string,
    b: { proveedorId?: string; proveedor?: string; comprobante?: unknown; tabla?: unknown[]; pie?: unknown; controles?: unknown; mensajes?: Mensaje[]; automatico?: boolean; noAplicados?: unknown[]; filas?: unknown[] },
    usuarioId?: string,
  ) {
    if (!process.env.ANTHROPIC_API_KEY) throw new BadRequestException('Falta la clave de la IA');
    const automatico = b?.automatico === true;
    const tabla = Array.isArray(b?.tabla) ? b.tabla : [];
    // las filas de la pantalla, para probar los cambios con su misma cuenta antes de contestar
    // (compras/probar-cambios.ts). Una pantalla vieja no las manda: ahí sigue como antes.
    const filas = Array.isArray(b?.filas) && b.filas.length === tabla.length ? (b.filas as any[]) : null;
    // lo que la pantalla rechazó del mensaje anterior de la IA (ver pedidoDeCorreccion)
    const rechazados = automatico ? [] : (Array.isArray(b?.noAplicados) ? b.noAplicados : []).map((x) => String(x ?? '').trim().slice(0, 300)).filter(Boolean).slice(0, 40);
    const correccion = rechazados.length > 0;
    const mensajes: Mensaje[] = automatico
      ? [{ rol: 'usuario', texto: PEDIDO_AUTOMATICO }]
      : [
        ...(Array.isArray(b?.mensajes) ? b.mensajes : [])
          .filter((m) => m && (m.rol === 'usuario' || m.rol === 'ia') && String(m.texto ?? '').trim())
          .slice(-10)
          .map((m) => ({ rol: m.rol, texto: String(m.texto).slice(0, 2000) })),
        ...(correccion ? [{ rol: 'usuario' as const, texto: pedidoDeCorreccion(rechazados) }] : []),
      ];
    if (!tabla.length) throw new BadRequestException('Falta la tabla de la factura');
    if (!mensajes.length || mensajes[mensajes.length - 1].rol !== 'usuario') throw new BadRequestException('Falta tu mensaje');

    const lecturaValida = /^[0-9a-f-]{36}$/i.test(String(lecturaId));
    // LO EXPLICADO ANTES DE ELEGIR EL PROVEEDOR (17/11/2026): si la persona ya
    // eligió el proveedor y sigue la charla, lo que había explicado antes pasa a
    // ser de ese proveedor. Un turno automático no adopta nada: se dispara apenas
    // cambia el proveedor en la pantalla, y puede ser uno elegido por error.
    if (b?.proveedorId && lecturaValida && !automatico && !correccion) {
      await this.adoptarReglasDeLectura(lecturaId, b.proveedorId, usuarioId).catch((e) => this.log.warn(`reglas pendientes de ${lecturaId}: ${e?.message ?? e}`));
    }
    const sinProveedor = !b?.proveedorId;
    const reglas = b?.proveedorId
      ? await this.reglas(b.proveedorId).catch(() => [])
      // sin proveedor todavía: lo ya explicado en esta charla hace de reglas guardadas
      // (así no se repite y la persona lo puede corregir)
      : lecturaValida
        ? reglasDeTurnos(await this.turnosSinProveedor(lecturaId).catch(() => [])).map((regla) => ({ id: '', regla, creadaEn: '', autor: null as string | null }))
        : [];
    if (automatico) {
      const nada = { respuesta: '', cambios: [], cambiosPie: [], renglonesNuevos: [], reglaProveedor: null, descartados: [], segundos: 0, reglaGuardada: null };
      // sin reglas no hay nada que aplicar, y no se gasta una consulta a la IA
      if (!reglas.length || sinProveedor) return { ...nada, omitido: 'sin-reglas' };
      // si ya se miró esta factura y las reglas no pedían ningún cambio, no se
      // vuelve a preguntar cada vez que alguien la abre
      if (lecturaValida) {
        const { data: previos } = await this.db
          .from('compras_chat_turnos')
          .select('cambios, cambios_pie, creado_en')
          .eq('lectura_id', lecturaId)
          .like('mensaje', `${MARCA_AUTOMATICO}%`)
          // una vuelta de corrección no es «ya se pasaron las reglas»
          .not('mensaje', 'like', `${MARCA_CORRECCION}%`)
          .order('creado_en', { ascending: false })
          .limit(1);
        if (yaRevisada(((previos ?? []) as any[])[0], reglas.map((r) => String(r.creadaEn)))) return { ...nada, omitido: 'ya-revisada' };
      }
    }
    const original = await this.original(lecturaId).catch(() => null);
    const datos = [
      `Proveedor: ${b?.proveedor ?? 'sin identificar'}. Comprobante: ${JSON.stringify(b?.comprobante ?? null)}.`,
      sinProveedor
        ? `Todavía no se eligió el proveedor de esta factura. Si la persona explica algo que vale para las próximas facturas de quien la emite, escribilo igual en «reglaProveedor»: queda anotado y se guarda con el proveedor cuando lo elija.${reglas.length ? ` Lo que ya explicó en esta charla (hace de reglas guardadas):\n${reglas.map((r, k) => `${k + 1}. ${r.regla}`).join('\n')}` : ''}`
        : reglas.length ? `Reglas guardadas de este proveedor:\n${reglas.map((r, k) => `${k + 1}. ${r.regla}`).join('\n')}` : 'Este proveedor todavía no tiene reglas guardadas.',
      `Tabla (JSON): ${JSON.stringify(tabla).slice(0, 60_000)}`,
      `Pie (JSON): ${JSON.stringify(b?.pie ?? null)}`,
      `Controles (JSON): ${JSON.stringify(b?.controles ?? null)}`,
      original ? 'La foto o el PDF original va adjunto.' : 'No hay original adjunto: trabajá con la tabla.',
    ].join('\n\n');

    // la charla: los turnos anteriores en texto; el último lleva el estado actual y el papel
    const turnos: Anthropic.MessageParam[] = [];
    for (const m of mensajes.slice(0, -1)) {
      const role = m.rol === 'usuario' ? 'user' : 'assistant';
      if (!turnos.length && role === 'assistant') continue;
      turnos.push({ role, content: m.texto });
    }
    const ultimo = mensajes[mensajes.length - 1].texto;
    const adjunto: any[] = original
      ? [original.mime === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: original.base64 } }
        : { type: 'image', source: { type: 'base64', media_type: tipoParaLaIA(original.base64, original.mime), data: original.base64 } }]
      : [];
    turnos.push({ role: 'user', content: [...adjunto, { type: 'text', text: `${datos}\n\nLO QUE DICE LA PERSONA AHORA: ${ultimo}` }] as any });

    const t0 = Date.now();
    const claude = new Anthropic();
    // CUÁNTO RAZONA Y SI SE TRABA (Leandro, 5/11/2026: «¿estás seguro que el chat
    // está teniendo razonamiento? vamos a medirlo»). De cada llamada a la IA queda
    // el modelo, el esfuerzo, los tokens, cuántos bloques de razonamiento vinieron,
    // por qué terminó y cuánto tardó; si falló, el error. Va a compras_chat_turnos.uso.
    // El turno automático (las reglas del proveedor al abrir la factura) piensa
    // más que una charla: nadie lo está mirando y el 5/11 a las 17:48 pisó las
    // barras de Grupo Modo con una regla de cigarrillos (Leandro: «hoy se equivocó
    // siempre ahí, ¿por qué esperar a mañana?»). Se regula con FACTURA_CHAT_AUTO_ESFUERZO.
    const esfuerzoChat = automatico
      ? esfuerzo('FACTURA_CHAT_AUTO_ESFUERZO', 'xhigh', { general: false })
      : esfuerzo('FACTURA_CHAT_ESFUERZO', 'high', { general: false });
    const llamadas: Record<string, unknown>[] = [];
    const guardarFallo = async (error: string) => {
      const { error: e } = await this.db.from('compras_chat_turnos').insert({
        lectura_id: lecturaValida ? lecturaId : null,
        proveedor_id: b?.proveedorId || null,
        usuario_id: usuarioId ?? null,
        mensaje: automatico ? `${MARCA_AUTOMATICO}reglas del proveedor al abrir la factura` : correccion ? `${MARCA_CORRECCION}${rechazados.join(' · ')}`.slice(0, 2000) : mensajes[mensajes.length - 1].texto.slice(0, 2000),
        respuesta: null,
        vueltas: llamadas.length,
        segundos: Math.round((Date.now() - t0) / 100) / 10,
        uso: { llamadas },
        error: error.slice(0, 500),
      });
      if (e) this.log.warn(`no se guardó la charla fallida de la factura ${lecturaId}: ${e.message}`);
    };
    // RELEVO (13/11/2026): a las 10:56 una respuesta de 595 tokens tardó 140,7 s
    // y Anabella se quedó esperando. Si a los 30 s no llegó, sale otro pedido
    // igual y gana el primero que termine (comun/relevo-ia.ts). Regulable con
    // FACTURA_CHAT_RELEVO (segundos).
    const esperaRelevo = relevoMs('FACTURA_CHAT_RELEVO', 30);
    const pedir = async (msgs: Anthropic.MessageParam[]) => {
      const t1 = Date.now();
      const { valor: r, relevo, gano } = await conRelevo<any>(
        (signal) =>
          claude.messages
            .stream({
              // Opus 5.5 en high desde el 3/11/2026 (Leandro: «el chat no tiene una
              // lógica suficiente»). Iba en Sonnet 5.5 medium, que contestaba en 5–9 s
              // pero se perdía en las cuentas de bultos, bonificaciones y descuentos
              // repartidos. Esperar unos segundos más es más barato que una factura
              // mal cargada. Se regula con FACTURA_CHAT_ESFUERZO; no lee ODB_ESFUERZO.
              model: MODELO_PRINCIPAL,
              system: [{ type: 'text', text: INSTRUCCIONES, cache_control: { type: 'ephemeral' } }],
              // el razonamiento sale de este mismo tope: con 16k y high se cortaba
              max_tokens: 32000,
              thinking: RAZONAMIENTO,
              output_config: { format: { type: 'json_schema', schema: ESQUEMA_CHAT as any }, effort: esfuerzoChat },
              messages: msgs,
            } as any, { signal })
            .finalMessage(),
        {
          relevoMs: esperaRelevo,
          alRelevar: () => this.log.warn(`chat de factura ${lecturaId}: la IA lleva ${esperaRelevo / 1000} s sin contestar, sale un segundo pedido`),
        },
      ).catch((e: any) => {
        llamadas.push({ error: String(e?.message ?? e).slice(0, 300), estado: e?.status ?? null, segundos: Math.round((Date.now() - t1) / 100) / 10 });
        throw e;
      });
      const bloque = (r.content ?? []).find((x: any) => x.type === 'text');
      llamadas.push({ ...medirLlamada(r, esfuerzoChat, Date.now() - t1), ...(relevo ? { relevo: true, gano } : {}) });
      let crudo: any = null;
      try { crudo = JSON.parse(bloque?.text ?? ''); } catch { /* abajo */ }
      return { crudo, texto: String(bloque?.text ?? ''), usage: r.usage ?? {} };
    };
    const primera = await pedir(turnos).catch(async (e: any) => {
      await guardarFallo(`la llamada a la IA falló: ${e?.message ?? e}`);
      throw e;
    });
    if (!primera.crudo) {
      await guardarFallo('la IA no devolvió una respuesta que se pueda leer');
      throw new BadRequestException('La IA no pudo contestar. Probá de nuevo.');
    }
    let salida = validarRespuestaChat(primera.crudo, tabla.length);
    let vueltas = 1;
    let ultimoTexto = primera.texto;
    // «Resuelve bien en la conversación pero no después en el cambio» (Leandro,
    // 22/10/2026): si la IA dice que cambió algo y eso no viaja como un cambio
    // aplicable, se lo marca y se le pide una vez más, antes de contestarle a la
    // persona. Lo que siga sin poder aplicarse vuelve en «descartados» y se ve.
    const falla = motivoParaCorregir(salida);
    if (falla) {
      const segunda = await pedir([
        ...turnos,
        { role: 'assistant', content: primera.texto },
        { role: 'user', content: `${falla} Devolvé de nuevo la respuesta completa con TODOS los cambios que nombrás en «cambios», «cambiosPie» o «renglonesNuevos», usando solo estos campos de renglón: ${CAMPOS_RENGLON.join(', ')}; y del pie: ${CAMPOS_PIE.join(', ')}. Los renglones que faltan o que salen de partir otro van en «renglonesNuevos». Si algo no se puede expresar con esos campos, sacá de la respuesta que lo cambiaste y decí que todavía no se puede desde el chat.` },
      ]).catch(() => null);
      if (segunda?.crudo) { salida = validarRespuestaChat(segunda.crudo, tabla.length); vueltas = 2; ultimoTexto = segunda.texto; }
    }
    // EL CHAT VE LO QUE HACE (18/11/2026, Leandro: «siempre encontrás la falla pero
    // nunca encontrás el problema de raíz»). Antes de contestar, los cambios se
    // prueban acá sobre las filas de la pantalla, con su misma cuenta. Si algo no
    // entra, o deja renglones sin cerrar que antes cerraban, el chat lo ve con el
    // motivo y la tabla como quedó, y corrige o contesta la verdad: hasta dos
    // vueltas más. A la pantalla viajan solo los cambios que ya se probó que
    // entran, y lo que no se pudo queda dicho por el servidor, no por la IA.
    let prueba: { rechazados: Rechazo[]; rotos: number[]; vueltasDePrueba: number } | null = null;
    if (filas) {
      try {
        let trabajo = filas;
        const firmes: any[] = [];
        const charla: Anthropic.MessageParam[] = [...turnos, { role: 'assistant', content: ultimoTexto }];
        let acumulado = salida;
        let rotos: number[] = [];
        for (let intento = 0; ; intento++) {
          const p = probarCambios(trabajo, salida.cambios as any[]);
          trabajo = p.filas;
          firmes.push(...p.aceptados);
          rotos = [...new Set([...rotos, ...p.rotos])].filter((n) => !!trabajo[n - 1]);
          const observacion = observacionDeLaPrueba(p, tablaDespues(trabajo, tabla));
          if (!observacion) { prueba = { rechazados: [], rotos: [], vueltasDePrueba: intento }; break; }
          const otra = intento < 2 ? await pedir([...charla, { role: 'user', content: observacion }]).catch(() => null) : null;
          if (!otra?.crudo) {
            // no hay más vueltas (o la IA no contestó): lo que no quedó lo dice el servidor
            prueba = { rechazados: p.rechazados, rotos: p.rotos, vueltasDePrueba: intento };
            acumulado = { ...acumulado, respuesta: p.rechazados.length ? `${fraseSinAplicar(firmes.length)}${fraseRotos(p.rotos)}` : `${acumulado.respuesta}${fraseRotos(p.rotos)}` };
            break;
          }
          charla.push({ role: 'user', content: observacion }, { role: 'assistant', content: otra.texto });
          vueltas++;
          const nueva = validarRespuestaChat(otra.crudo, tabla.length);
          // la respuesta es la última; lo demás que ya había mandado (pie, renglones nuevos, regla) sigue valiendo
          acumulado = {
            ...nueva,
            cambiosPie: [...acumulado.cambiosPie, ...nueva.cambiosPie].slice(0, 10),
            renglonesNuevos: [...acumulado.renglonesNuevos, ...nueva.renglonesNuevos].slice(0, 12),
            reglaProveedor: acumulado.reglaProveedor,
            reglaReemplaza: acumulado.reglaReemplaza,
            leerOtrosComprobantes: acumulado.leerOtrosComprobantes || nueva.leerOtrosComprobantes,
            descartados: [...acumulado.descartados.filter((d) => d.campo !== 'cambios'), ...nueva.descartados],
          };
          salida = nueva;
        }
        salida = { ...acumulado, cambios: firmes, descartados: [...acumulado.descartados, ...(prueba?.rechazados ?? [])] };
      } catch (e: any) {
        // la prueba es un control de más: si falla, sale lo que contestó la IA y aplica la pantalla, como antes
        this.log.warn(`no se pudieron probar los cambios del chat de ${lecturaId}: ${e?.message ?? e}`);
        prueba = null;
      }
    }
    const u = primera.usage;
    // un turno automático (las reglas al abrir) no agrega renglones: eso lo pide una persona
    if (automatico) salida = { ...salida, reglaProveedor: null, reglaReemplaza: null, leerOtrosComprobantes: false, renglonesNuevos: [] };
    // una vuelta de corrección no aprende reglas ni manda a leer otros comprobantes: eso ya lo hizo el mensaje que corrige
    if (correccion) salida = { ...salida, reglaProveedor: null, reglaReemplaza: null, leerOtrosComprobantes: false };
    // OTRO COMPROBANTE EN EL MISMO ARCHIVO (5/11/2026): lo lee el sistema en este
    // mismo momento, y lo que pasó lo dice el servidor, no la IA.
    if (salida.leerOtrosComprobantes) {
      const otros: OtrosComprobantes = await Promise.race([
        this.listas.leerOtrosComprobantes(lecturaId, usuarioId),
        new Promise<null>((r) => setTimeout(() => r(null), 50_000)),
      ]).catch((e) => {
        this.log.warn(`no se pudieron leer los otros comprobantes de ${lecturaId}: ${e?.message ?? e}`);
        return { leidos: [], yaEstaban: [], motivo: 'error' };
      });
      salida = { ...salida, respuesta: `${salida.respuesta} ${fraseDeOtrosComprobantes(otros)}`.trim() };
    }
    // LO EXPLICADO SE APRENDE SOLO (5/11/2026): la regla que sale de la charla se
    // guarda sin esperar un botón. La pantalla avisa y deja deshacerla.
    let reglaGuardada: { id: string; regla: string } | null = null;
    // la regla que esta corrige se apaga: una sola regla por tema (9/11/2026)
    const vieja = salida.reglaReemplaza ? reglas[salida.reglaReemplaza - 1] : null;
    if (salida.reglaProveedor && b?.proveedorId && (reglas.length < 30 || vieja) && !reglaRepetida(salida.reglaProveedor, reglas.filter((r) => r !== vieja).map((r) => r.regla))) {
      try {
        const g = await this.guardarRegla(b.proveedorId, salida.reglaProveedor, usuarioId);
        reglaGuardada = { id: g.id, regla: salida.reglaProveedor };
        if (vieja) await this.desactivarRegla(vieja.id, usuarioId).catch((e) => this.log.warn(`no se apagó la regla vieja ${vieja.id}: ${e?.message ?? e}`));
      } catch (e: any) {
        this.log.warn(`no se guardó la regla aprendida de ${b.proveedorId}: ${e?.message ?? e}`);
      }
    }
    // CADA CHARLA QUEDA GUARDADA (5/11/2026): qué pidió la persona, qué contestó
    // la IA y qué cambió. Es la única forma de ver con qué se equivoca y hacerlo
    // «cada vez más inteligente». Si falla el guardado, el chat contesta igual.
    const { error: errorTurno } = await this.db.from('compras_chat_turnos').insert({
      lectura_id: lecturaValida ? lecturaId : null,
      proveedor_id: b?.proveedorId || null,
      usuario_id: usuarioId ?? null,
      mensaje: automatico ? `${MARCA_AUTOMATICO}reglas del proveedor al abrir la factura` : correccion ? `${MARCA_CORRECCION}${rechazados.join(' · ')}`.slice(0, 2000) : ultimo.slice(0, 2000),
      respuesta: salida.respuesta,
      // los renglones agregados van con los cambios, como «renglonNuevo» (la tabla no cambia)
      cambios: [...salida.cambios, ...salida.renglonesNuevos.map((n) => ({ renglon: null, campo: 'renglonNuevo', valor: n, motivo: n.motivo }))],
      cambios_pie: salida.cambiosPie,
      descartados: salida.descartados,
      regla_propuesta: salida.reglaProveedor,
      vueltas,
      segundos: Math.round((Date.now() - t0) / 100) / 10,
      // sin proveedor: la regla pendiente que esta corrige (ver reglasDeTurnos)
      // «prueba»: qué encontró el servidor al probar los cambios; «entrada»: la factura como
      // estaba cuando llegó el mensaje. Con eso cada charla real es un caso del examen
      // (apps/api/scripts/examen-chat.ts): se puede volver a pasar por una versión nueva.
      uso: {
        llamadas,
        ...(sinProveedor && vieja && salida.reglaProveedor ? { reemplaza: vieja.regla } : {}),
        ...(prueba ? { prueba } : {}),
        ...(filas ? { entrada: { filas, tabla, pie: b?.pie ?? null, controles: b?.controles ?? null, mensajes, proveedor: b?.proveedor ?? null, comprobante: b?.comprobante ?? null } } : {}),
      },
    });
    if (errorTurno) this.log.warn(`no se guardó la charla de la factura ${lecturaId}: ${errorTurno.message}`);
    // sin proveedor la regla no se pudo guardar: queda anotada en el turno (regla_propuesta)
    // y se guarda sola cuando la factura tenga proveedor; la pantalla lo avisa
    const reglaPendiente = sinProveedor && lecturaValida && !errorTurno && salida.reglaProveedor && !reglaRepetida(salida.reglaProveedor, reglas.filter((r) => r !== vieja).map((r) => r.regla))
      ? salida.reglaProveedor
      : null;
    this.log.log(`chat de factura ${lecturaId}: ${((Date.now() - t0) / 1000).toFixed(1)}s · ${salida.cambios.length} cambios · ${salida.renglonesNuevos.length} renglones nuevos · ${salida.descartados.length} descartados · ${vueltas} vuelta(s) · entrada ${u.input_tokens ?? '?'} · salida ${u.output_tokens ?? '?'}${usuarioId ? ` · usuario ${usuarioId}` : ''}`);
    return { ...salida, segundos: Math.round((Date.now() - t0) / 100) / 10, reglaGuardada, reglaPendiente, probado: !!prueba };
  }
}
