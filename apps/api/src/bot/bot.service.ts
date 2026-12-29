import { bajarMediaMeta } from '../comun/meta';
import { transcribirAudio } from '../comun/transcribir';
import { aceptoLaDireccionPropuesta, envioGuardado, esperaRetiroOEnvio, eligeRetiroOEnvio, eligioModalidad } from './entrega';
import { esContestadorAutomatico } from './contestador';
import { elegirPorDefecto } from './completo';
import { conDescuentoEfectivo, porcentajeEfectivo, RUBROS_DESCUENTO_EFECTIVO, tieneDescuentoEfectivo } from './descuento-efectivo';
import { esProbador, esSilenciado, estaApagada, loQueQuedoSinContestar, MINUTOS_PAUSA_CON_PEDIDO, MOTIVO_PANEL, MOTIVO_TELEFONO, minutosPausaTelefono, motivoAlVolver, pausaAlEscribirUnaPersona, vencePausaTelefono } from './pausa';
import { enHorarioDeMensajes } from '../reemplazos/reemplazos';
import { agruparItems, cantidadesIndividuales, confirmacionInequivoca, idWhatsappCorto, importesDeHerramienta, importesDelTexto, ES_BEBIDA, packDelProveedor, pesos, presentacionProducto } from './comercio';
import { aclaracionesPorSku, notasConAclaraciones, sinAclaraciones } from '../comun/aclaraciones';
import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { volumenMl, etiquetaVolumen, pideTamano, resumenDeTamanos, cantidadesPedidas, PALABRA_GENERICA } from './formatos';
import { emprolijarListado, nombreLimpio, saludoSegunHora, saludarConBienvenida, niegaPercepcion, envioSinCargo, casiIgual, mismasPalabras, campoLimpio, nombreSucursalCliente, esAutomaticoWhatsappBusiness, sinCocinaInterna, explicaQueNoContesta, esTextoInterno } from './prolijo';
import { aceptaNoContestar, botOfrecioAlgo, confirmaLaLista, dejaPregunta, esCierreDeCharla, esDespedida, esperaRespuesta, HORAS_CONSULTA_INSISTENCIA, HORAS_SIGUE_PERSONA, insiste, loQueDejoElBot, loQueDejoLaCasa, loUltimoDeLaCasaEsDeUnaPersona, type MensajeDelHilo, type MotivoDeSilencio, paraElModelo, silencioPorReglas, telefonosDeLaCasa, traeOtroTelefono, unaPersonaCorrigioElResumen } from './silencio';
import { consultaAbiertaQueNombra, diceQueNoSabe, esSoloSaludo, saludoDelArranque, juntarConsulta, mencionaConsulta, mencionaConsultaSinElPase, mismaConsulta, mismoTema, respuestaDelAreaParaCliente, sinMencionDeConsulta, sinPromesas, temaDeConsulta, temaDeLaPromesa } from './prolijo';
import * as TEXTO from './textos-fijos';
import { totalConSuLista } from './candados';
import { cierraConElDato, contieneMonto, aceptaElResumen, pareceAceptacion, loConfirmoVigente, siConAgregado, cambiaLaModalidad } from './cierre-con-dato';
import {
  cierreCuentaCorriente, cuentaCorrienteDe, cuentaPorDireccion, direccionDe, fichaDelQueEscribe, mismaDireccion,
  TEXTO_PAGA_CTA_CTE, TEXTO_PAGA_CTA_CTE_POR_DIRECCION, type CuentaConDireccion,
} from './identificar-cliente';
import { controlDeFechas } from './fechas';
import { desvioDeLoPedido } from './desvio';
import { avisoDeLaBusqueda, avisoDeQuesoDeMaquina, comoEstaEnElCatalogo, noVaPorDefecto } from './otros-nombres';
import { recortarBusqueda, topeDeBusqueda } from './tope-busqueda';
import { audioDeclarado, estadoOgg } from './ogg';
import { separarDelDia } from './dia';
import { avisoParaQuienArma } from '../pedidos/editar-pedido';
import { nombraSuPedido, soloSuma, cambiosDeProductos, confirmadoConAgregado, empiezaConSi, entregaPorDefecto, faltantesNuevos, formaDePagoSola, lineaNoTengo, mismoPedido, noContestaAlResumen, noEsUnSi, notaFormaDePago, renglonNoTengo, repiteLaConfirmacion, respuestaFormaDePago, respuestaFormaDePagoConfirmado, respuestaCambioEnElConfirmado, respuestaPedidoConfirmado, resumenDelCambio, sinElCuando, PIDE_LA_DIRECCION, pideRetirar, preguntaRetiraOEnvio, esNombreDePersona, nombreQueFaltaba, PREGUNTA_EL_NOMBRE, ultimaLineaDelResumen } from './proceso-pedido';
import { atiendeUnaPersona, avisoEsperaPorWhatsapp, decisionSesion, esperasParaAvisar, motivoDeSilencio, pideRespuesta } from './pausa';
import { type ArchivoDelTurno, comprobanteYaRegistrado, conDatosDePago, datosDePagoParaResumen, leerImporteDelComprobante, type MensajeDeCharla, notasSinPagado, pedidoPorComprobante, respuestaAlComprobanteRepetido, respuestaPedidoPorComprobante, RE_LO_CONFIRMO, totalEfectivoDe } from './pago-confirma';
import { aliasAlListo, bloqueDeAlias, datosParaTransferir, ESTADOS_ANTES_DE_LISTO, ESTADOS_LISTO, formaDePagoDeNotas, totalPorTransferencia } from '../pedidos/alias-al-listo';
import { pedidoCompleto } from '../pedidos/alias-pendiente';
import { diaLegible } from '../pedidos/editar-pedido';
import { diaCompleto, leerRepartos, textoRepartosCompletos } from '../comun/repartos-completos';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { Cron } from '@nestjs/schedule';
import { SUPABASE } from '../supabase.provider';
import { PedidosService } from '../pedidos/pedidos.service';
import { autorDe, type MensajeCharla, textoDelMensaje } from '../pedidos/charla-a-pedido';
import { ENVIADO_A_CAJA, HORAS_CONSULTA_EN_CAJA, ordenDeLaCaja, problemaDeLaRespuesta, resultadoParaLaCaja, rutaDeAdjunto } from './consultas-caja';
import { compraEnArmado, type CompraEnArmado, type DeLaCasa, destinoDelPago, diferenciaDelPago, esDeHacePoco, HORAS_DE_LA_COMPRA, loQueFalta, pagaLaCompra, preguntaQueFalta, renglonesDelPago } from './pago-recibido';
import { guardarAdjuntoDelBot } from '../clientes/cobro-para-mostrar';
import { entregaParaLaCaja, esperaAlCliente, HORAS_DEL_RESUMEN, laBaseLoPuedeCargar, laLlevaUnaPersona, loQueFaltaDelCliente, loUltimoDeUnaPersona, loUltimoEsDelCliente, MINUTOS_PARA_AVISAR, motivoProbable, pareceQueConfirma, quienLoAtendia, renglonesDelResumen, resultadoDeCargarParaLaCaja, sumarDicho, ultimoDeLaCasa } from './confirmo-sin-pedido';
import { AVISO_PERSONAS, avisoDePersonas, conPersonas, datoPican, nombreConPersonas, personasValidas, picanEnTexto, type PicadaConPersonas } from '../comun/pican';
import { AVISO_SE_ARMA_A_PEDIDO, contestadasDeLoMismo, decidirRepregunta, esArmadoAPedido, llegoOSeLeIndico, notaDeLaCajaParaElBot, problemaDeLaIndicacion, respuestasDeLaCajaParaElBot, resultadoAlBotParaLaCaja } from './caja-y-bot';
import { CatalogoService } from '../catalogo/catalogo.service';
import { ListasService } from '../listas/listas.service';
import { MercadoPagoService } from '../mercadopago/mercadopago.service';
import { PedidosProveedorService } from '../pedidos-proveedor/pedidos-proveedor.service';
import { ReemplazosService } from '../reemplazos/reemplazos.service';
import {
  HERRAMIENTAS_PEDIDOS,
  HERRAMIENTAS_PROVEEDORES,
  MAX_HISTORIAL,
  MAX_VUELTAS,
  MODELO_BOT,
  SYSTEM_PEDIDOS,
  SYSTEM_PROVEEDORES,
} from './agente-bot';
import { esRechazoDeImagen, sacarImagenes, tipoParaLaIA } from '../comun/tipo-imagen';

// solo dígitos; compara por los últimos 10 (ignora prefijos país/0/15)
const soloDigitos = (t: string) => (t ?? '').replace(/\D/g, '');
const cola10 = (t: string) => soloDigitos(t).slice(-10);

// límites operativos (se leen en runtime para poder ajustarlos por env sin recompilar)
// - mensajes por teléfono por hora: control de abuso y de costo de Opus
// - topes del pedido por WhatsApp: evita "reservas" de stock maliciosas
const mensajesHora = () => Number(process.env.ODB_BOT_MENSAJES_HORA ?? 30);
// Cuánto dura "la charla en curso". Pasado esto, un saludo abre una charla
// nueva y se contesta como corresponde.
const VENTANA_CHARLA_VIVA = 40 * 60_000;
// Las notas del resumen sin la forma de pago («Paga en efectivo»): queda anotada para el local,
// pero al cliente no se le repite lo que él mismo dijo (Leandro, 10/10/2026).
const notasParaElCliente = (notas: unknown) => String(notas ?? '').split(/\s*[.·;]\s*/).map((x) => x.trim())
  .filter((x) => x && !/^paga\s+(?:en|con)\s+(?:efectivo|tarjeta|transferencia|d[eé]bito|cr[eé]dito|mercado\s?pago)/i.test(x)).join('. ').slice(0, 300);

// 5491122812200 → "11 2281-2200"
function bonitoTelefono(t: string): string {
  const d = String(t ?? '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('549')) return `${d.slice(3, 5)} ${d.slice(5, 9)}-${d.slice(9)}`;
  // 14 cifras o más es el número interno de un chat, no un teléfono: no se muestra (1/12/2026)
  return d && d.length < 14 ? `+${d}` : '';
}
const SIN_NOMBRE = 'Cliente sin identificar';
import { estadoDeSesion, fallaEnCastellano } from '../comun/texto-claro';
import { costoUSD, usoDeRespuesta } from './tarifas';
import { esfuerzo, ESFUERZO_BOT, RAZONAMIENTO } from '../comun/modelos';
import { unirConLoDicho } from '../comun/sin-repetir';
import { cartelLista, cartelListaPrecios, cartelPedido, imagenEsperada, leerListaDePedido, leerResumenDePedido, MAX_RENGLONES_CARTEL, nombreParaCartel, pieSinPrecios, preciosDeLaRespuesta, ProductoConPrecio, sinRepetidos } from '../comun/cartel-pedido';
import { etiquetaDeFila, Lineas, sesionPrincipal, wahaUrlDe } from '../comun/lineas';
import { celularWhatsapp, enviarWhatsapp, ResultadoWaha } from '../comun/whatsapp';
import { anotarAvisoDelTelefono } from '../pedidos/aviso-faltante';
import { cierraLaRafaga, esperaDeRafaga, juntarRafaga, msHastaContestar, msHastaPoderMandar, type MensajeDeRafaga } from './espera-rafaga';

// pedido mínimo para envío a domicilio (Leandro, 25/9/2026); ENVIO_MINIMO lo cambia sin tocar código
const envioMinimo = () => Number(process.env.ENVIO_MINIMO ?? 70000) || 70000;
// el sí a un envío que todavía no tiene dirección (12/12/2026): se le pide la dirección y con ella queda confirmado
const FALTA_LA_DIRECCION = 'NO se creó el pedido: es con envío y falta la dirección';
// el sí a un pedido sin saber si lo retira o se lo enviamos (12/12/2026): se le pregunta y lo que contesta lo confirma
const FALTA_LA_ENTREGA = 'NO se creó el pedido: falta saber si lo retira o se lo enviamos';
// (13/12/2026, Leandro: «necesito que les aparezca el nombre del cliente y además el número de teléfono»)
const FALTA_EL_NOMBRE = 'NO se creó el pedido: falta saber a nombre de quién va';
// el «$70.000» del mínimo es un dato de la casa SOLO en la oración que habla del envío o del
// mínimo (C9). En otra («El Fernet sale $70.000.») es un importe inventado: antes valía en
// toda la respuesta y un precio falso de justo ese número salía tal cual (10/10/2026)
const sinElMinimo = (t: string) => String(t ?? '').split('\n').map((l) => l.split(/(?<=[.!?])(\s+)/)
  .map((o) => /env[ií]o|domicilio|reparto|delivery|m[ií]nimo|sin cargo|gratis/i.test(o) ? o.replace(new RegExp(String.raw`\$\s?${pesos(envioMinimo()).replace(/\./g, '\\.')}(?:,\d{1,2})?(?!\d|[.,]\d)`, 'g'), '') : o)
  .join('')).join('\n');
// herramientas que solo leen: se pueden ejecutar en paralelo dentro de un turno
const HERRAMIENTAS_DE_LECTURA = new Set(['buscar_productos', 'consultar_cava', 'identificar_cliente', 'estado_local', 'estado_pedido']);
// el tope de cada llamada del bot a Opus (6/10/2026; ver pedidoBot)
const MAX_TOKENS_BOT = 16000;
// lo que se le suma a la consigna de una regeneración (6/10/2026; ver regenerar).
// NEUTRO (revisión del 6/10/2026): decía «escribí directamente el mensaje para el
// cliente» y era la última línea de consignas que piden justo lo contrario («si
// no hay nada más que contestar, no escribas nada»: la segunda disputa de
// precio, la reescritura tras consultar por el reparto o tras una consulta). El
// modelo obedecía a la última y al cliente le llegaba un «Entendido.» de relleno
// donde la consulta silenciosa pide silencio. Ahora solo dice que no use
// herramientas y que mande la nota de arriba, también cuando pide callar.
const AVISO_SIN_HERRAMIENTAS = '[nota interna: en esta vuelta no uses herramientas: respondé solo con texto y seguí la nota anterior; si te dice que no escribas nada, no escribas nada.]';
// lo que recibe una herramienta pedida en una vuelta que no las puede usar (con
// el mismo criterio que el aviso: no fuerza a escribir lo que se pidió callar)
const NO_DISPONIBLE = 'No disponible en esta vuelta: no uses herramientas; seguí la nota interna anterior con lo que ya tenés (si te dice que no escribas nada, no escribas nada).';
// la caché del prompt fijo (6/10/2026; ver prefijoEnUso): se renueva si pasaron
// 4 minutos sin llamadas (vive 5), mientras haya habido movimiento en la última hora
const PREFIJO_REFRESCO_MS = 4 * 60_000;
const PREFIJO_VIVO_MS = 60 * 60_000;
/** La marca de caché del prompt fijo: 5 minutos, o 1 hora con ODB_BOT_CACHE_PREFIJO=1h (6/10/2026). */
function marcaDelPrefijo(): Anthropic.CacheControlEphemeral {
  return process.env.ODB_BOT_CACHE_PREFIJO === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' };
}


/**
 * ¿Es un acuse corto ("ok", "listo", "Okk", 👍🏻, 🙏)? Lo que administración
 * contesta así a un aviso de pedido no es para nadie (3/10/2026).
 */
function esAcuse(texto: string): boolean {
  const t = String(texto ?? '').replace(/[\u{1F3FB}-\u{1F3FF}\uFE0F]/gu, '').trim();
  return !!t && /^(?:ok+[iy]*s?|okey|oka+|dale|listo|recibido|visto|gracias+|muchas|mil|muy|amable\p{L}*|excelente|b[aá]rbaro|buen[ií]simo|genio|crack|perfecto|joya|genial|s[ií]+|\p{Extended_Pictographic}|[\s.,!])+$/iu.test(t);
}

// UNA SOLA VENTANA PARA "CONSULTA ABIERTA" (5/10/2026, revisión): el estado de
// la charla le mostraba al modelo las de 24 h («no las vuelvas a consultar») y
// el freno de repetidas buscaba en 6 h. Entre las 6 y las 24 h el modelo creía
// que estaba abierta, la herramienta no la encontraba y salía otra fila, otro
// WhatsApp y el mismo aviso. Ahora las dos miran lo mismo; pasadas las 6 h, una
// consulta sin respuesta se puede volver a hacer (le sirve de recordatorio al área).
const HORAS_CONSULTA_ABIERTA = 6;

// pide hablar con una persona / reclama plata (ronda 11): la derivación automática de charla
const RE_PIDE_HUMANO = /\b(con qui[eé]n (hablo|puedo hablar)|hablar con (alguien|una persona|un humano|el encargado|el due[ñn]o)|p[aá]same con|quiero hablar con|atiendame una persona|una persona de verdad)\b/i;
const RE_RECLAMO_PLATA = /\b(devol|reintegro|me cobraron|cobro doble|doble d[eé]bito|quiero la plata|factura|transferencia|no me lleg[oó] el dinero)\b/i;
// «el pedido quedó confirmado/cargado» (ronda 8): sin código DOM-/RET- de crear_pedido en el turno es mentira
// (10/10/2026: «agregado al pedido», «queda en el pedido» y «armado» ya no cuentan: son una lista en armado;
// y sí cuentan «tu pedido» y el «quedó» de antes del pedido: «quedó registrado tu pedido» salía tal cual)
const RE_DICE_CARGADO = /(pedido (queda|quedó|ya está|está|ya quedó) (confirmado|cargado|registrado|tomado)|confirmo (el|su|tu) pedido|qued(?:a|an|ó) (cargado|registrado|confirmado)s? (el|su|tu) pedido|ya está registrado|pedido confirmado)/i;
// «quedó cancelado», «cancelé tu pedido», «lo cancelé» (10/10/2026): sin cancelar_pedido es mentira
const RE_DICE_CANCELADO = /\b(?:qued[oó]|queda|(?:ya\s+)?est[aá])\s+cancelad[oa](?![a-záéíóúñ])|\bcancel[eé]\s+(?:el|tu|su)\s+pedido\b|\b(?:lo|la)\s+cancel[eé](?![a-záéíóúñ?])/i;
const RE_CODIGO_DE_PEDIDO = /\b(DOM|RET|PICKUP)-[A-Z0-9]{4,12}\b/;

/** El texto sin las oraciones que dicen eso, renglón por renglón: la lista no se aplasta en un párrafo (10/10/2026). */
function sinOraciones(texto: string, dice: (oracion: string) => boolean): string {
  return String(texto ?? '').split('\n').flatMap((l) => {
    const queda = l.split(/(?<=[.!?])\s+/).filter((o) => !dice(o)).join(' ').trimEnd();
    // el renglón que era solo eso se va entero
    return l.trim() && !queda ? [] : [queda];
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// el mensaje con que el bot confirma un pedido: por el «sí» o por el comprobante
// (3/12/2026) también «Listo, pedido X confirmado.», la confirmación de una línea (proceso-pedido.ts)
export const RE_PEDIDO_CONFIRMADO = /^(?:(?:Listo, p|P)edido \S+ confirmado(?: a nombre de [^.\n]+)?\.|Recibido\.\s+Tu pedido \S+ quedó confirmado)/;

// LOS TEMAS DE LAS CONSULTAS DEL TURNO (5/10/2026). Desde el 6/10/2026 al cliente
// no se le avisa nada (consulta silenciosa): sirven para decirle al modelo qué
// NO mencionar al reescribir, para no consultar dos veces lo mismo en el turno y
// para saber que hubo consulta (nuevas o ya abiertas). Viajan colgados de la
// respuesta fija del turno, que ya pasa por todas las herramientas.
type TemasDelTurno = { temasNuevos?: string[]; temasYaAbiertos?: string[] };
function anotarTemaDeConsulta(fija: object, r: { yaEstaba?: boolean; tema?: string | null }) {
  const f = fija as TemasDelTurno;
  (r.yaEstaba ? (f.temasYaAbiertos ??= []) : (f.temasNuevos ??= [])).push(String(r.tema ?? ''));
}
function temasDelTurno(fija: object): { nuevos: string[]; yaAbiertos: string[] } {
  const f = fija as TemasDelTurno;
  return { nuevos: f.temasNuevos ?? [], yaAbiertos: f.temasYaAbiertos ?? [] };
}
/** Lo que el modelo escribió en el turno, sin repetir (un texto largo de la última vuelta ya trae lo anterior). */
function textoRescatado(textos: string[]): string {
  const unicos = [...new Set(textos.map((t) => t.trim()).filter(Boolean))];
  const ultimo = unicos[unicos.length - 1] ?? '';
  return ultimo.length >= 60 ? ultimo : unicos.join('\n\n');
}

@Injectable()
export class BotService {
  private readonly claude = new Anthropic();
  private readonly log = new Logger(BotService.name);
  // serializa los mensajes de un mismo teléfono (WhatsApp manda ráfagas y si
  // corren en paralelo se pisan la memoria de conversación entre sí)
  private readonly colas = new Map<string, Promise<unknown>>();
  // mensajes de WhatsApp que esperan para contestarse juntos (ver charlaWhatsapp)
  private readonly rafagas = new Map<string, {
    pendientes: MensajeDeRafaga[];
    esperan: { ok: (r: any) => void; mal: (e: any) => void }[];
    primero: number;
    timer: ReturnType<typeof setTimeout> | null;
  }>();
  // la hora del último mensaje EN VIVO de cada cliente (por dígitos): ninguna
  // respuesta del bot sale antes de los 75 s de acá (ver esperarLaDemora)
  private readonly ultimoDelCliente = new Map<string, number>();
  // ventana deslizante de llegadas por teléfono para el límite horario
  private readonly llegadas = new Map<string, number[]>();
  // Las líneas de WhatsApp (6/10/2026): tipo, sesión de WAHA, configuración
  // compartida y rótulo de cada número. Se arma acá adentro (no por inyección)
  // para que los `new BotService(db, …)` de las pruebas sigan andando.
  readonly lineas: Lineas;
  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly pedidos: PedidosService,
    private readonly catalogo: CatalogoService,
    private readonly listas: ListasService,
    private readonly mercadopago: MercadoPagoService,
    // la respuesta de un proveedor a la fecha de entrega (23/10/2026); opcional en las pruebas
    @Optional() private readonly pedidosProveedor?: PedidosProveedorService,
    // el sí o el no de un cliente a un «Tengo parecido» (20/11/2026); opcional en las pruebas
    @Optional() private readonly reemplazos?: ReemplazosService,
  ) {
    this.lineas = new Lineas(db);
    // lo que sale de la consulta (y lo que contesta el cliente) queda en RESPONDE como cualquier turno
    if (reemplazos) reemplazos.registrarEnResponde = (waId, textoCliente, textoBot) => this.respondeRegistrar(waId, null, textoCliente, textoBot);
  }

  // --- El agente conversacional (cerebro de las dos líneas) ---
  //
  // n8n solo transporta: WhatsApp → POST /bot/charla → respuesta → WhatsApp.
  // Acá corre Opus con razonamiento adaptativo y el loop de herramientas,
  // con memoria por (línea, teléfono) persistida en bot_conversaciones.
  async charla(dto: {
    /** el ID de la línea (lineas_whatsapp.linea): 'pedidos', 'proveedores' o una línea nueva */
    linea?: string;
    /** número del negocio al que llegó el mensaje (E.164). Resuelve la línea solo. */
    numeroLinea?: string;
    telefono: string;
    mensaje?: string;
    mensajeId?: string;
    archivoBase64?: string;
    mimeType?: string;
    archivoUrl?: string; // copia pública del archivo (comprobantes): va al aviso interno
    vistaPreviaDeVideo?: boolean; // el adjunto es el primer cuadro de un video, no una foto
    deAudio?: boolean; // el mensaje es una nota de voz transcripta (5/10/2026: un audio trae más que una pregunta)
    /** la caja tocó «Al bot» (28/11/2026, caja-y-bot.ts): el turno es su indicación, sin mensaje del cliente */
    deLaCaja?: { texto: string; tema?: string | null };
    /**
     * el bot vuelve de la pausa del teléfono (3/12/2026, retomarDespuesDeLaPausa): `mensajes` son los
     * del cliente que quedaron sin contestar al final de la charla, tal cual están guardados. El turno
     * los contesta como si llegaran ahora juntos (como una ráfaga) y no los vuelve a guardar.
     */
    retoma?: { mensajes: string[]; sinPersona?: boolean; motivoPausa?: string | null };
  }) {
    // Patrón MetoGroup: el puente manda el número al que LLEGÓ el mensaje y el
    // sistema resuelve la línea. Así un mismo flujo de n8n sirve para cualquier
    // número sin tener la lógica del negocio adentro.
    // MULTILÍNEA (6/10/2026): cualquier línea cargada vale, no solo 'pedidos' y
    // 'proveedores'. Antes una línea con otro nombre caía en 'pedidos' y el
    // cliente de la línea 2 quedaba en la charla de la línea 1. Una línea que no
    // existe va a la principal, como antes iba a 'pedidos'.
    let linea: string = dto.linea === 'proveedores' ? 'proveedores' : await this.lineas.principal();
    if (dto.linea && dto.linea !== 'proveedores') {
      if (await this.lineas.existe(dto.linea)) linea = dto.linea;
      else this.log.warn(`Línea desconocida: ${dto.linea} (se usa ${linea})`);
    }
    if (dto.numeroLinea) {
      const { data: resuelta } = await this.db.rpc('linea_de_numero', { p_numero: String(dto.numeroLinea) });
      if (typeof resuelta === 'string' && (await this.lineas.existe(resuelta))) linea = resuelta;
      else this.log.warn(`Número de línea desconocido: ${dto.numeroLinea} (se usa ${linea})`);
    }
    const telefono = (dto.telefono ?? '').replace(/\D/g, '');
    if (!telefono) throw new BadRequestException('Falta el teléfono');
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new BadRequestException('El bot necesita ANTHROPIC_API_KEY en apps/api/.env');
    }

    // límite por teléfono/hora: si se pasa, respuesta fija SIN gastar Opus
    // el aviso sale UNA vez por hora: repetido en cada mensaje alimentaba la
    // ronda con un contestador automático del otro lado (24/9/2026)
    if (this.superaLimite(telefono)) {
      const avisado = this.avisoLimite.get(telefono) ?? 0;
      if (Date.now() - avisado < 3_600_000) return { respuesta: null, silencio: true, motivo: 'límite por hora (ya avisado)' } as any;
      this.avisoLimite.set(telefono, Date.now());
      if (this.avisoLimite.size > 2000) this.avisoLimite.clear();
      // sin «tomo tu consulta y doy aviso…»: acá no se avisaba a nadie, y al
      // cliente no se le anuncia ninguna consulta (6/10/2026)
      return { respuesta: TEXTO.LIMITE_POR_HORA };
    }

    // cola por conversación: el siguiente mensaje espera a que termine el anterior
    const clave = `${linea}:${telefono}`;
    const anterior = this.colas.get(clave) ?? Promise.resolve();
    const actual = anterior
      .catch(() => undefined)
      .then(() => this.charlaInterna(linea, telefono, dto));
    this.colas.set(clave, actual);
    try {
      return await actual;
    } catch (e: any) {
      // El modelo no respondió (sin crédito en Anthropic, sobrecarga, caída de red).
      // Antes esto era un 500 y el cliente quedaba en silencio sin que nadie se
      // enterara. Ahora: alerta al equipo (una por línea cada 10 min), el mensaje
      // queda guardado en el hilo para que lo vea quien atiende, y el cliente
      // recibe UN acuse honesto (no uno por mensaje), sin anunciarle que se avisó
      // a nadie (6/10/2026: consulta silenciosa).
      const msg = String(e?.message ?? e ?? '');
      const esFallaDelModelo = e?.status != null || /credit balance|overloaded|rate limit|ECONNRESET|ETIMEDOUT|fetch failed|529|anthropic/i.test(msg);
      if (!esFallaDelModelo) throw e;
      this.log.error(`bot sin poder responder a ${linea}/${telefono}: ${msg.slice(0, 200)}`);
      const texto = String(dto.mensaje ?? (dto.archivoBase64 ? '[archivo]' : '')).trim();
      let respuesta: string | null = null;
      try {
        const hace10 = new Date(Date.now() - 10 * 60_000).toISOString();
        const { data: prev } = await this.db.from('alertas_internas').select('id').eq('tipo', 'bot_caido').gte('creada_en', hace10).limit(1).maybeSingle();
        if (!prev) {
          const cfg = await this.lineas.config(linea);
          await this.insertarAlerta({
            para_usuario: cfg?.avisar_proveedores_a ?? null,
            tipo: 'bot_caido',
            titulo: 'El bot de WhatsApp no puede responder',
            // lo técnico queda en la referencia y en los registros (1/12/2026: se veía el error crudo)
            detalle: [
              fallaEnCastellano(msg),
              'Mientras tanto, atiendan los chats a mano desde RESPONDE.',
              `El último que escribió: ${await this.nombreDeContacto(telefono).catch(() => SIN_NOMBRE)}.${texto ? ` Dijo: «${texto.slice(0, 120)}»` : ''}`,
            ].join('\n'),
            referencia: { linea, telefono, error: msg.slice(0, 200) },
          });
        }
        const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes, acuse_caida_en').eq('linea', linea).eq('telefono', telefono).maybeSingle();
        const hist: any[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
        const acusoHace = conv?.acuse_caida_en ? Date.now() - new Date(conv.acuse_caida_en).getTime() : Infinity;
        // al retomar después de la pausa, lo del cliente ya está en la charla y nadie espera un acuse ahora
        if (acusoHace > 30 * 60_000 && !dto.retoma) respuesta = TEXTO.SIN_MODELO;
        await this.db.from('bot_conversaciones').upsert({
          linea, telefono,
          mensajes: [...hist, ...(texto && !dto.retoma ? [{ role: 'user', content: texto }] : []), ...(respuesta ? [{ role: 'assistant', content: respuesta }] : [])].slice(-40),
          actualizado_en: new Date().toISOString(),
          ...(respuesta ? { acuse_caida_en: new Date().toISOString() } : {}),
        }, { onConflict: 'linea,telefono' });
      } catch (e2: any) {
        this.log.warn(`no pude registrar la caída del bot: ${e2?.message ?? e2}`);
      }
      return { respuesta, caido: true, motivo: 'el modelo no respondió' } as any;
    } finally {
      if (this.colas.get(clave) === actual) this.colas.delete(clave);
    }
  }

  // LA LÍNEA EN LOS AVISOS DE LA CAMPANITA (6/10/2026). Toda alerta que sale de
  // una charla lleva la línea (referencia.linea) y, cuando hay más de una línea
  // de clientes, su rótulo (referencia.lineaNombre): «Consulta de pago de Juan»
  // no decía a qué número escribió Juan, y quien atiende podía contestarle por
  // el otro. Con una sola línea la fila sale igual que antes.
  private async insertarAlerta(fila: { referencia?: any; [k: string]: any }): Promise<{ error: any }> {
    const ref = fila.referencia;
    const etq = ref?.linea ? await this.lineas.etiqueta(String(ref.linea)).catch(() => '') : '';
    const lista = etq ? { ...fila, referencia: { ...ref, lineaNombre: etq } } : fila;
    return (await this.db.from('alertas_internas').insert(lista)) as any;
  }

  /** « de la Línea local (11 5555-1234)» para pegar después del nombre del cliente; '' con una sola línea. */
  private async deLaLinea(linea: string | null | undefined): Promise<string> {
    const etq = await this.lineas.etiqueta(linea).catch(() => '');
    return etq ? ` de la ${etq}` : '';
  }

  /** «WhatsApp: Línea local (11 5555-1234)», un renglón para un aviso interno; null con una sola línea. */
  private async renglonDeLinea(linea: string | null | undefined): Promise<string | null> {
    const etq = await this.lineas.etiqueta(linea).catch(() => '');
    return etq ? `WhatsApp: ${etq}` : null;
  }

  // Los teléfonos del equipo (dueños, backoffice) no se atienden: si alguien de
  // la casa escribe por la línea, es para Jaqueline, no para el bot.
  private equipoCache: { hasta: number; tels: Set<string> } | null = null;
  // ¿Es alguien de la casa? El bot no les contesta: en su momento le explicó a
  // un empleado que "no cuenta con la función de desactivarse".
  //
  // ¿Es un proveedor con un pedido esperando la fecha? Con @lid hace falta el
  // teléfono real: si todavía no se aprendió, se le pregunta a WAHA antes.
  private async respuestaDeProveedor(clave: string, real: string | null, esLid: boolean, linea: string, texto: string) {
    const leerReal = async () => ((await this.db.from('bot_contactos').select('telefono_real').eq('telefono', clave).maybeSingle()).data as any)?.telefono_real ?? null;
    let aprendido = await leerReal();
    let candidatos = this.candidatosDeTelefono(clave, real, aprendido);
    if (!candidatos.length && esLid) {
      await this.resolverContactoWaha(clave, true, linea).catch(() => null);
      aprendido = await leerReal();
      candidatos = this.candidatosDeTelefono(clave, real, aprendido);
    }
    if (!candidatos.length) return null;
    const sesion = (await this.lineas.fila(linea))?.waha_sesion || sesionPrincipal();
    const r = await this.pedidosProveedor!.respuestaDeProveedor({ candidatos, texto, sesion });
    return r ? { proveedor: true, ...r } : null;
  }

  // ¿Es un cliente contestando un «Tengo parecido» de su pedido (20/11/2026)?
  // Mismo reconocimiento que el proveedor: la clave de la charla o su teléfono
  // (con @lid, el real que ya se aprendió).
  private async respuestaDeReemplazo(clave: string, real: string | null, esLid: boolean, linea: string, texto: string, ts?: unknown) {
    if (!this.reemplazos) return null;
    // los teléfonos se buscan solo si hay una pregunta esperando (casi nunca): con un
    // @lid nuevo, el real todavía no se aprendió y se le pregunta a WhatsApp
    const leerReal = async () => ((await this.db.from('bot_contactos').select('telefono_real').eq('telefono', clave).maybeSingle()).data as any)?.telefono_real ?? null;
    const candidatos = async (buscar: boolean) => {
      if (buscar && esLid) await this.resolverContactoWaha(clave, true, linea).catch(() => null);
      return this.candidatosDeTelefono(clave, real, await leerReal());
    };
    const escritoEn = Number(ts) > 0 ? Number(ts) * 1000 : undefined;
    return this.reemplazos.respuestaDelCliente({ linea, clave, candidatos, texto, escritoEn });
  }

  // Esto se resolvía comparando el número contra los teléfonos de usuarios,
  // pero WhatsApp dejó de mandar el número: ahora llega un @lid, que no es un
  // teléfono. De 222 charlas de los últimos diez días, 217 llegaron así. O sea
  // que el filtro dejó de reconocer a nadie. Tres formas de saberlo, en orden:
  //   1. la marca manual `es_equipo` (la que nunca falla),
  //   2. el teléfono real que ya se aprendió para ese @lid,
  //   3. el identificador, por si todavía llega como número.
  private async esNumeroDelEquipo(identidad: string, telefonoReal?: string): Promise<boolean> {
    const { data: contacto } = await this.db
      .from('bot_contactos').select('es_equipo, telefono_real, etiquetas').eq('telefono', identidad).maybeSingle();
    // un probador (20/11/2026) se atiende como cliente aunque sea de la casa;
    // las líneas y las áreas, nunca (abajo)
    const probador = esProbador((contacto as any)?.etiquetas);
    if (!probador && (contacto as any)?.es_equipo) return true;

    if (!this.equipoCache || this.equipoCache.hasta < Date.now()) {
      const { data } = await this.db.from('usuarios').select('telefono').eq('activo', true);
      const tels = new Set<string>();
      for (const u of (data ?? []) as any[]) {
        const d = String(u.telefono ?? '').replace(/\D/g, '');
        if (d.length >= 8) tels.add(d.slice(-10));
      }
      this.equipoCache = { hasta: Date.now() + 10 * 60_000, tels };
    }
    const candidatos = this.candidatosDeTelefono(identidad, telefonoReal, (contacto as any)?.telefono_real);
    if (!probador && candidatos.some((d) => this.equipoCache!.tels.has(d))) return true;
    // las líneas de la casa y las áreas también son de la casa (revisión 6/10/2026)
    const casa = await this.numerosDeLaCasa();
    return candidatos.some((d) => casa.lineas.has(d) || casa.areas.has(d));
  }

  // Un móvil argentino en E.164 tiene 13 dígitos (54 9 11 XXXX XXXX); un @lid
  // tiene más. Sin ese tope, los últimos 10 dígitos de un @lid podrían
  // coincidir con el teléfono de alguien de la casa y callar a un cliente.
  /** Con qué teléfonos se reconoce a quien escribe: el real de la carga, el aprendido para su @lid y el identificador (últimos 10). */
  private candidatosDeTelefono(identidad: string, ...reales: unknown[]): string[] {
    return [...reales, identidad]
      .map((t) => String(t ?? '').replace(/\D/g, ''))
      .filter((d) => d.length >= 10 && d.length <= 13)
      .map((d) => d.slice(-10));
  }

  // LOS NÚMEROS DE LA CASA QUE NO SON UNA PERSONA DEL EQUIPO (revisión
  // 6/10/2026). Con una sola línea no existía el caso; con dos sectores de la
  // misma sucursal, que un teléfono le escriba al otro es normal (y también
  // probar la línea nueva escribiéndole desde el de la general). Sin esto el
  // bot de cada línea atendía a la otra como a un cliente: cotizaba, consultaba
  // a administración «De: +54 9 11 …» y, si el otro bot contestaba, se hablaban
  // entre ellos hasta el tope de 30 por hora. Son el número de cada línea
  // (prendida o no) y los de las áreas a las que el bot les avisa
  // (administración, reparto, compras: la configuración que comparten todas).
  // En la base, el 11 2281-2200 figura en bot_contactos sin es_equipo y ningún
  // usuario lo tiene: nada lo reconocía. Últimos 10 dígitos.
  private async numerosDeLaCasa(conAreas = true): Promise<{ lineas: Set<string>; areas: Set<string> }> {
    const diez = (v: unknown) => { const d = soloDigitos(String(v ?? '')); return d.length >= 10 ? d.slice(-10) : ''; };
    const lineas = new Set((await this.lineas.todas()).map((f) => diez(f.numero_e164)).filter(Boolean));
    // la configuración se lee sin memoria: solo si hace falta
    const cfg = conAreas ? await this.lineas.config(await this.lineas.principal()).catch(() => null) : null;
    const areas = new Set([cfg?.derivar_pagos_a, cfg?.whatsapp_reparto, cfg?.whatsapp_compras].map(diez).filter(Boolean));
    return { lineas, areas };
  }

  /**
   * ¿Quien escribe es otra línea de la casa o (con `conAreas`) un área? Devuelve
   * el motivo para callar, o null. Mira el identificador, el teléfono real de la
   * carga y el aprendido para su @lid.
   */
  private async remitenteDeLaCasa(identidad: string, telefonoReal: string | null | undefined, conAreas: boolean): Promise<string | null> {
    const clave = String(identidad ?? '').replace(/\D/g, '');
    if (!clave) return null;
    const { data: contacto } = await this.db.from('bot_contactos').select('telefono_real').eq('telefono', clave).maybeSingle();
    const candidatos = this.candidatosDeTelefono(clave, telefonoReal, (contacto as any)?.telefono_real);
    if (!candidatos.length) return null;
    const casa = await this.numerosDeLaCasa(conAreas);
    if (candidatos.some((d) => casa.lineas.has(d))) return 'otra línea de la casa';
    if (conAreas && candidatos.some((d) => casa.areas.has(d))) return 'número del equipo';
    return null;
  }

  // El teléfono marcable, cuando la carga del mensaje lo trae. Según la versión
  // del motor viaja en un campo u otro, así que se prueban todos y se registra
  // cuál sirvió: es el dato que permite volver a reconocer a la gente de la casa.
  // WhatsApp manda un @lid (id de privacidad) en vez del número. WAHA, con su
  // store activo, traduce el @lid al número y conoce el nombre con el que el
  // teléfono del local tiene agendado al contacto. Sin esto la bandeja mostraba
  // "+191169078280330@lid" y nadie reconocía a nadie (2026-09-08).
  private contactosResueltos = new Map<string, number>();
  async resolverContactoWaha(claveContacto: string, esLid: boolean, linea?: string) {
    const key = process.env.WAHA_API_KEY ?? '';
    if (!key || !claveContacto) return null;
    const ahora = Date.now();
    const previo = this.contactosResueltos.get(claveContacto);
    if (previo && ahora - previo < 6 * 3600_000) return null;
    this.contactosResueltos.set(claveContacto, ahora);
    // el @lid y la agenda se preguntan al teléfono por el que escribió (6/10/2026)
    const sesion = await this.lineas.sesion(linea);
    const base = wahaUrlDe(sesion);
    if (!base) return null;
    const opts = { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(6000) } as any;
    let telefonoReal: string | null = null;
    const lid = esLid ? `${claveContacto}@lid` : null;
    try {
      if (lid) {
        const r = await fetch(`${base}/api/${sesion}/lids/${encodeURIComponent(lid)}`, opts);
        if (r.ok) { const j: any = await r.json(); telefonoReal = String(j?.pn ?? '').split('@')[0].replace(/\D/g, '') || null; }
      }
      const contactId = telefonoReal ? `${telefonoReal}@c.us` : lid ?? `${claveContacto}@c.us`;
      let nombre: string | null = null;
      const c = await fetch(`${base}/api/contacts?contactId=${encodeURIComponent(contactId)}&session=${sesion}`, opts);
      if (c.ok) {
        const j: any = await c.json();
        nombre = (j?.name ?? j?.pushname ?? j?.pushName ?? '') || null;
        if (!telefonoReal && j?.phoneNumber) telefonoReal = String(j.phoneNumber).split('@')[0].replace(/\D/g, '') || null;
      }
      if (!telefonoReal && !nombre) return null;
      await this.db.from('bot_contactos').upsert(
        {
          telefono: claveContacto,
          ...(telefonoReal ? { telefono_real: telefonoReal } : {}),
          ...(nombre ? { nombre_wa: nombre } : {}),
          ...(lid ? { lid } : {}),
          resuelto_en: new Date().toISOString(),
          actualizado_en: new Date().toISOString(),
        },
        { onConflict: 'telefono' },
      ).then(() => null, () => null);
      this.log.log(`contacto resuelto: ${claveContacto} → ${telefonoReal ?? '?'} · ${nombre ?? 'sin nombre de agenda'}`);
      // el nombre viaja a RESPONDE apenas se conoce: sin esto el panel muestra
      // "+110634079383788@lid" y la charla no se puede encontrar (18/9/2026).
      // Con los textos vacíos, la RPC solo crea/nombra el contacto: no agrega mensajes.
      const nombrePanel = nombre || (telefonoReal ? `+${telefonoReal}` : '');
      if (nombrePanel) {
        this.respondeRpc('odb_registrar_turno', {
          p_whatsapp_id: esLid ? `${claveContacto}@lid` : (telefonoReal ?? claveContacto),
          p_nombre: nombrePanel, p_texto_cliente: '', p_texto_bot: '', p_wa_message_id: null,
        }).catch(() => null);
      }
      return { telefonoReal, nombre };
    } catch (e: any) {
      this.log.warn(`no se pudo resolver el contacto ${claveContacto}: ${e?.message ?? e}`);
      return null;
    }
  }

  private telefonoDeLaCarga(p: any): { numero: string; campo: string } | null {
    const candidatos: [string, any][] = [
      ['_data.key.remoteJidAlt', p?._data?.key?.remoteJidAlt],
      ['_data.key.participantAlt', p?._data?.key?.participantAlt],
      ['_data.senderPn', p?._data?.senderPn],
      ['_data.participantPn', p?._data?.participantPn],
      ['_data.remoteJidAlt', p?._data?.remoteJidAlt],
      // motor GOWS (1/11/2026): el número real del @lid viaja en Info.SenderAlt / RecipientAlt
      ['_data.Info.SenderAlt', p?._data?.Info?.SenderAlt],
      ['_data.Info.RecipientAlt', p?._data?.Info?.RecipientAlt],
      ['participant', p?.participant],
      ['author', p?.author],
    ];
    for (const [campo, valor] of candidatos) {
      const d = String(valor ?? '').split('@')[0].replace(/\D/g, '');
      // un teléfono argentino con característica entra en 10-13 dígitos; un @lid
      // es mucho más largo y no debe confundirse con un número
      if (d.length >= 10 && d.length <= 13) return { numero: d, campo };
    }
    return null;
  }

  // Marcar (o desmarcar) una charla como "es alguien de la casa". Con el @lid
  // no siempre se puede deducir del número, así que tiene que poder decirse a
  // mano desde el panel, una vez, y quedar para siempre.
  async marcarEquipo(telefono: string, esEquipo: boolean, usuarioId?: string) {
    const clave = String(telefono ?? '').replace(/\D/g, '');
    if (!clave) throw new BadRequestException('Falta el teléfono');
    const { error } = await this.db.from('bot_contactos').upsert(
      { telefono: clave, es_equipo: esEquipo, actualizado_en: new Date().toISOString() },
      { onConflict: 'telefono' },
    );
    if (error) throw new BadRequestException(error.message);
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null,
      accion: esEquipo ? 'contacto_marcado_equipo' : 'contacto_desmarcado_equipo',
      entidad: 'bot_contactos',
      entidad_id: clave,
    }).then(() => null, () => null);
    this.log.log(`${clave} ${esEquipo ? 'marcado' : 'desmarcado'} como gente de la casa`);
    return { ok: true, telefono: clave, esEquipo };
  }

  private avisoLimite = new Map<string, number>();
  private superaLimite(telefono: string): boolean {
    const ahora = Date.now();
    const ventana = (this.llegadas.get(telefono) ?? []).filter((t) => ahora - t < 3_600_000);
    ventana.push(ahora);
    this.llegadas.set(telefono, ventana);
    // higiene: que el mapa no crezca sin límite
    if (this.llegadas.size > 5000) {
      for (const [k, v] of this.llegadas) {
        if (!v.some((t) => ahora - t < 3_600_000)) this.llegadas.delete(k);
      }
    }
    return ventana.length > mensajesHora();
  }

  private async charlaInterna(
    linea: string,
    telefono: string,
    dto: { mensaje?: string; mensajeId?: string; archivoBase64?: string; mimeType?: string; archivoUrl?: string; vistaPreviaDeVideo?: boolean; deAudio?: boolean; deLaCaja?: { texto: string; tema?: string | null }; retoma?: { mensajes: string[]; sinPersona?: boolean; motivoPausa?: string | null } },
  ) {
    // idempotencia: si Meta/n8n reintentan el mismo mensaje, devolver la misma
    // respuesta sin volver a procesar (clave = id del mensaje de WhatsApp)
    const mensajeId = dto.mensajeId?.trim() || null;
    if (mensajeId) {
      const { data: previo } = await this.db
        .from('bot_mensajes')
        .select('respuesta')
        .eq('linea', linea)
        .eq('mensaje_id', mensajeId)
        .maybeSingle();
      if (previo && typeof previo.respuesta === 'string') return previo.respuesta
        ? { respuesta: previo.respuesta }
        : { respuesta: null, silencio: true, motivo: 'mensaje ya procesado sin respuesta' } as any;
    }

    // QUÉ HACE LA LÍNEA (6/10/2026): el comportamiento depende del tipo, no del
    // nombre. La línea nueva se llama distinto y es de pedidos: tiene que tener
    // las mismas herramientas, el mismo prompt y todas las reglas fijas.
    const tipoLinea = await this.lineas.tipo(linea);

    // 1) armar el texto del turno del usuario. Si vino un adjunto (factura),
    //    se procesa ACÁ (nunca pasa base64 por el modelo) y se inyecta el resultado.
    let texto = (dto.mensaje ?? '').trim();
    // LA CAJA LE HABLA AL BOT (28/11/2026, caja-y-bot.ts): el turno es la indicación de la caja,
    // entera entre corchetes; para las reglas de abajo no hay texto del cliente (nada de lo que
    // escribió la caja cuenta como un «sí» del cliente: el pedido lo sigue confirmando él)
    const deLaCaja = dto.deLaCaja?.texto?.trim() ? dto.deLaCaja : null;
    if (deLaCaja) texto = notaDeLaCajaParaElBot(deLaCaja.texto, deLaCaja.tema);
    let imagenDelTurno: { base64: string; mime: string } | null = null;
    let documentoDelTurno: { base64: string } | null = null;
    if (dto.archivoBase64) {
      if (tipoLinea === 'proveedores') {
        try {
          const r = await this.recibirFactura({ telefono, archivoBase64: dto.archivoBase64, mimeType: dto.mimeType ?? 'image/jpeg' });
          texto += `\n[El proveedor envió un comprobante. El sistema lo procesó y quedó en la cola de revisión: proveedor "${r.proveedor}"${r.proveedorEnSistema ? '' : ' (NO reconocido en el sistema)'}, comprobante ${r.comprobante ?? 'sin número'}, total $${r.total ?? '?'}, ${r.renglones} renglones (${r.conMatch} matcheados).]`;
        } catch (e) {
          texto += `\n[El proveedor envió un archivo pero el sistema no pudo procesarlo: ${e instanceof Error ? e.message : 'error'}. Pedile que reenvíe la foto más nítida o el PDF.]`;
        }
      } else if (/^image\//.test(dto.mimeType ?? '')) {
        // el cliente manda una foto (un producto, una lista, una etiqueta): el
        // modelo la MIRA. Antes le contestábamos "no puedo ver fotos", que para
        // un negocio es vergonzoso.
        // el formato de los bytes, no el que dice WhatsApp (11/12/2026: una imagen «jpeg» que no lo era dejó al bot mudo)
        imagenDelTurno = { base64: dto.archivoBase64, mime: tipoParaLaIA(dto.archivoBase64, dto.mimeType) };
        if (!texto) texto = dto.vistaPreviaDeVideo ? '[el cliente mandó un video]' : '[el cliente mandó esta foto]';
      } else if (/^application\/pdf/.test(dto.mimeType ?? '') && dto.archivoBase64.length < 20_000_000) {
        // un PDF (lista, catálogo, comprobante) el modelo lo LEE como documento;
        // el tope evita mandar al modelo un archivo gigante que no va a entrar
        documentoDelTurno = { base64: dto.archivoBase64 };
        if (!texto) texto = '[el cliente mandó este PDF]';
      } else {
        // 6/10/2026: sin «das aviso al sector»: lo que no se puede abrir se consulta en silencio
        texto += '\n[El cliente envió un archivo que no es una imagen ni un PDF. No digas que no lo podés abrir ni que avisás a nadie. Contestá lo demás de su mensaje; si no trae nada más, llamá consultar_interno (area administracion) para que lo revisen, y al cliente no le digas nada de eso.]';
      }
    }
    if (!texto) throw new BadRequestException('Mensaje vacío');

    // Si este turno trae un archivo, su rastro queda en la memoria PASE LO QUE
    // PASE: con el bot apagado o la charla derivada, el link viaja en el
    // historial y un turno futuro lo baja y lo lee. Sin esto pasó lo del
    // 2026-09-01: un proveedor mandó su catálogo en PDF con el bot apagado y,
    // al retomar, el bot le preguntó "¿de qué empresa me escribís?" con la
    // respuesta guardada en un documento que ya nadie miró.
    const marcaAdjunto = dto.archivoUrl && (imagenDelTurno || documentoDelTurno)
      ? ` [adjunto sin leer: ${dto.archivoUrl}]`
      : '';

    // 2) memoria de conversación (solo texto plano user/assistant, sin bloques internos)
    const { data: conv } = await this.db
      .from('bot_conversaciones')
      .select('mensajes, bot_activo, derivada_motivo, derivacion_vence_en, atendida_por, acuse_derivacion_en, actualizado_en, importes_verificados, resuelta_en, esperando_desde')
      .eq('linea', linea)
      .eq('telefono', telefono)
      .maybeSingle();

    // SOLO LO DEL DÍA (Leandro, 3/12/2026: «tiene que hablar solo cosas del día», dia.ts): el turno
    // trabaja con lo de hoy; lo anterior se vuelve a guardar adelante, tal cual, en cada guardado
    const { delDia, anteriores } = separarDelDia((conv as any)?.mensajes, Date.now(), (conv as any)?.actualizado_en ?? null);
    if (conv) (conv as any).mensajes = delDia;

    // AL VOLVER DE LA PAUSA DEL TELÉFONO (3/12/2026, retomarDespuesDeLaPausa): lo que el cliente
    // escribió mientras lo atendía una persona ya está al final de la charla. Este turno lo contesta
    // como si llegara ahora (juntos, como una ráfaga): sale de la memoria del turno y vuelve a
    // guardarse una sola vez, con lo que conteste el bot. Si la charla cambió mientras tanto (el
    // cliente volvió a escribir y ya se le contestó, o alguien la pausó), no hay nada que retomar.
    if (dto.retoma) {
      const guardados: any[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
      const esperados = dto.retoma.mensajes ?? [];
      const cola = esperados.length ? guardados.slice(-esperados.length) : [];
      const igual = !!conv && conv.bot_activo !== false && cola.length === esperados.length && esperados.length > 0
        && cola.every((m, i) => m?.role === 'user' && !m?.de && String(m?.content ?? '') === esperados[i]);
      if (!igual) return { respuesta: null, silencio: true, motivo: 'retomar: la charla cambió mientras tanto' } as any;
      conv!.mensajes = guardados.slice(0, -esperados.length);
    }

    // «CONFIRMÓ Y NO ENTRÓ» (Leandro, 28/11/2026, confirmo-sin-pedido.ts): el «sí» del cliente
    // queda anotado ANTES de las pausas y los silencios (Fabiana confirmó con la charla en pausa).
    // Si a los 5 minutos no hay pedido, suena en la caja. No frena ni cambia este turno.
    // (al retomar ya se anotó cuando llegó, en la pausa)
    if (tipoLinea === 'pedidos' && !deLaCaja && !dto.retoma) {
      this.anotarSiConfirmaSinPedido(linea, telefono, texto).catch((e: any) => this.log.warn(`no pude anotar el «sí» de ${telefono}: ${e?.message ?? e}`));
    }

    // Interruptor GENERAL de la línea (emergencia): si el bot está apagado para
    // toda la línea, se guarda el mensaje y no se contesta nada.
    // bot_activo es el de ESTA línea (cada número tiene su interruptor); las
    // notas vigentes, las de la configuración compartida (comparte todo).
    const lineaCfg = await this.lineas.config(linea);
    // Banco de pruebas: los números 549110000000x están reservados para
    // auditar el cerebro con la línea APAGADA. Nunca son clientes reales, esta
    // ruta no envía WhatsApp, y sin esto la única forma de auditar era prender
    // el bot para todo el mundo.
    const esBancoDePruebas = /^54911000000\d{1,3}$/.test(telefono);
    const botApagadoGlobal = lineaCfg?.bot_activo === false && !esBancoDePruebas;

    // CONTACTOS SILENCIADOS (26/9/2026, pedido de Leandro): proveedores y
    // conocidos a los que el bot no tiene que contestar nunca. El mensaje queda
    // en el hilo (y en RESPONDE) para quien atiende, pero no se contesta ni se
    // anota como espera: esos contactos llenaban el WhatsApp de administración
    // de avisos "⏳ nadie contestó" y tapaban las consultas de clientes.
    // Se saca al reactivar la charla desde el panel.
    {
      const { data: k } = await this.db.from('bot_contactos').select('etiquetas').eq('telefono', telefono).maybeSingle();
      if (esSilenciado((k as any)?.etiquetas)) {
        const hist: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
        await this.db.from('bot_conversaciones').upsert({
          linea, telefono, bot_activo: false,
          mensajes: [...anteriores, ...hist, { role: 'user', content: texto + marcaAdjunto }].slice(-40),
          actualizado_en: new Date().toISOString(),
          esperando_desde: null, esperando_texto: null, esperando_aviso_en: null, esperando_avisos: 0,
        }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
        this.log.log(`contacto silenciado ${telefono}: no se contesta`);
        return { respuesta: null, silencio: true, motivo: 'contacto silenciado' } as any;
      }
    }

    // La conversación está derivada a una persona: el mensaje se guarda en el
    // hilo (para que el que atiende lo vea) pero el bot NO contesta, así no le
    // pisa la respuesta al humano.
    if (botApagadoGlobal || (conv && conv.bot_activo === false)) {
      const hist: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
      const ahora = new Date();

      // PAUSADA = SILENCIO. Apagada («Vos», Pausar, una derivación): el bot no se mete hasta que
      // alguien la vuelva a prender (Leandro, 16/9 y 4/12/2026). Si la pausa es porque una persona
      // escribe en una charla prendida, vuelve sola al minuto (pausa.ts) y retoma lo pendiente.
      // El mensaje queda en el hilo para quien atiende y nadie lo pisa.
      {
        if (!botApagadoGlobal) {
          await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `[en pausa] ${texto.slice(0, 300)}` }).then(() => null, () => null);
        }
        await this.db.from('bot_conversaciones').upsert(
          {
            linea,
            telefono,
            mensajes: [...anteriores, ...hist, { role: 'user', content: texto + marcaAdjunto }].slice(-40),
            actualizado_en: ahora.toISOString(),
            // el cliente escribió y nadie le va a contestar: queda esperando,
            // y el cron avisa a administración si pasa el tiempo (19/9/2026)
            esperando_desde: (conv as any)?.esperando_desde ?? ahora.toISOString(),
            esperando_texto: (texto + marcaAdjunto).slice(0, 300),
          },
          { onConflict: 'linea,telefono' },
        );
        return { respuesta: null, derivada: true, motivo: botApagadoGlobal ? 'bot apagado en toda la línea' : 'conversación pausada: la vuelve a prender una persona' };
      }
    }
    const historial: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];

    // ---- LO QUE NO SE CONTESTA ----
    // Hoy (2026-08-21) el bot respondió "Perfecto." a "Perfecto", "Bien." a
    // "Bárbaro", "¿En qué puedo ayudarlo?" a un "Hola!!!" en medio de una charla,
    // y le explicó a alguien del equipo que "no cuenta con la función de
    // desactivarse". Un cierre no pide respuesta; un número del equipo no se
    // atiende. El mensaje queda igual en el hilo y en RESPONDE, solo que nadie
    // contesta.
    const callar = async (motivo: string) => {
      this.log.log(`silencio (${motivo}) para ${telefono}: "${texto.slice(0, 60)}"`);
      await this.db.from('bot_conversaciones').upsert({
        linea, telefono,
        mensajes: [...anteriores, ...historial, { role: 'user', content: texto + marcaAdjunto }].slice(-MAX_HISTORIAL),
        actualizado_en: new Date().toISOString(),
      }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
      return { respuesta: null, silencio: true, motivo } as any;
    };

    if (await this.esNumeroDelEquipo(telefono)) return callar('número del equipo');
    // del otro lado contesta una máquina (bot de menú de otra empresa): no se le
    // habla, o las dos máquinas charlan en ronda (24/9/2026)
    if (!deLaCaja && esContestadorAutomatico(texto, historial.filter((m) => m.role === 'user').slice(-12).map((m) => String(m.content)))) {
      return callar('contestador automático del otro lado');
    }

    const ultimoMsgBot = [...historial].reverse().find((m) => m.role === 'assistant')?.content ?? '';
    // (2/12/2026) lo pendiente es TODO lo que dijo la casa desde el mensaje anterior del cliente: una
    // respuesta de consulta que llega después de la lista no tapa la pregunta («¿cómo lo pagás?»)
    const pendienteDeLaCasa = loQueDejoLaCasa(historial as MensajeDelHilo[]);
    const botDejoPregunta = pendienteDeLaCasa.some(dejaPregunta);
    // (3/12/2026) para dejar callar al modelo cuenta solo lo que preguntó o ofreció el BOT: lo que
    // preguntó una persona del equipo desde el teléfono lo contesta ella (silencio.ts, loQueDejoElBot)
    const pendienteDelBot = loQueDejoElBot(historial as MensajeDelHilo[]);
    const RE_CIERRE = /^(?:(?:dale|ok+|okey|oka|okis|listo|perfecto|b[aá]rbaro|genial|joya|buen[ií]simo|bueno|gracias+|muchas gracias|mil gracias|muy amable\w*|amable\w*|excelente|genio|crack|sos un genio|sos un sol|de nada|a vos|saludos|hablamos|nos vemos|un abrazo|abrazo|chau|ciao|hablamos despu[eé]s|despu[eé]s|(?:ja|je|ji){2,})\b[\s!.,]*)+$|^[\s👍🙏🫶👌🏻🏼❤️🙂😊😂🤣✨🔥]+$/i;
    const RE_SI_NO = /^(s[ií]+|sisi|si si|no|nop|dale|ok|listo|bueno)\b[\s!.]*$/i;
    // un ARCHIVO con "gracias" abajo no es un cierre: es un comprobante o una
    // lista, y hay que abrirlo (Belén, 23/9/2026: PDF + "Graciassss" quedó sin leer)
    const traeArchivo = !!(dto.archivoBase64 || dto.archivoUrl);
    // 21/10/2026: también los cierres que se escapaban («Ok, graciasN», «Muy buena!!! Jajaja»,
    // «Excelente buenísimo!! Nos vemos☺️», «Hola!!! Ok»): iban al modelo, volvía vacío y se
    // abría una consulta falsa a administración. Solo sin una pregunta del bot pendiente, y
    // nunca un «sí»/«ok» solo (esos los mira el modelo, como siempre).
    // (revisión del 21/10/2026) Lo que da por completa la lista («Listo, nada más, gracias», «Ya está,
    // gracias») es la señal para cotizar (paso 1b), y después de la lista del bot o de un ofrecimiento
    // («Te lo puedo reservar.») un «Divino, dale» contesta: esos van al modelo, no se callan.
    const botOfrecio = pendienteDeLaCasa.some((m) => botOfrecioAlgo(m));
    const contestaLaLista = confirmaLaLista(texto) || pendienteDeLaCasa.some((m) => /^\s*•/m.test(m));
    const esCierre = !contestaLaLista && (RE_CIERRE.test(texto.trim()) || (!botDejoPregunta && !botOfrecio && !RE_SI_NO.test(texto.trim()) && esCierreDeCharla(texto)));
    if (!deLaCaja && !traeArchivo && esCierre) {
      // "sí" / "dale" / "ok" CONTESTAN una pregunta del bot: esos pasan. Los demás
      // cierres, y cualquier cierre sin pregunta pendiente, no se responden.
      // 9/10/2026: al «¿Lo confirmo?», «Perfecto», «👍», «Dale gracias» o «Joya» son un sí
      // (antes el bot se callaba y el cliente creía que el pedido estaba confirmado)
      const siAlResumen = RE_LO_CONFIRMO.test(String(ultimoMsgBot)) && aceptaElResumen(texto).modo === 'si';
      // (21/10/2026) un «dale» a un ofrecimiento sin «?» («Te lo puedo reservar.») también contesta
      if (!siAlResumen && !((botDejoPregunta || botOfrecio) && RE_SI_NO.test(texto.trim()))) return callar('cierre de la charla');
    }
    // "hola" suelto MIENTRAS la charla sigue viva: están por escribir lo que
    // quieren, y contestarles "¿en qué puedo ayudarlo?" es pisarlos.
    //
    // Pero la charla tiene que estar VIVA de verdad. Antes alcanzaba con que el
    // número hubiera escrito alguna vez, y como el historial no vence, cualquiera
    // que ya hubiera hablado con el bot —aunque fuera hace una semana— se quedaba
    // sin respuesta al saludar. Un "Hola" después de un rato largo no es alguien
    // que sigue una charla: es alguien que la empieza.
    const desdeElUltimoMensaje = conv?.actualizado_en
      ? Date.now() - new Date(conv.actualizado_en as string).getTime()
      : Infinity;
    const charlaViva = desdeElUltimoMensaje < VENTANA_CHARLA_VIVA;
    const RE_SALUDO_SUELTO = /^(hola+|buenas+|buen d[ií]a|buenas tardes|buenas noches)[\s!.,]*$/i;
    // Si el último que habló fue el cliente y también fue un saludo suelto, es
    // que ya nos callamos una vez y él sigue esperando. Saludar dos veces sin
    // recibir nada no es "estar por escribir lo que quiere": es que del otro
    // lado no contesta nadie.
    const ultimoDelHistorial = historial[historial.length - 1];
    const saludoSinRespuesta =
      ultimoDelHistorial?.role === 'user' && RE_SALUDO_SUELTO.test(String(ultimoDelHistorial.content).trim());
    if (RE_SALUDO_SUELTO.test(texto.trim()) && historial.length > 0 && charlaViva && !saludoSinRespuesta) {
      return callar('saludo en charla ya abierta');
    }
    // UN «HOLA» DESPUÉS DE UN RATO LARGO EMPIEZA OTRA CHARLA (Leandro, 9/10/2026,
    // noche): el bot retomaba el pedido de la tarde, sin confirmar, con el precio de
    // entonces y otra vez «¿Lo confirmo?». Al saludo suelto, el saludo y nada más.
    // (cualquier forma del saludo: «Hola, buenas noches», «Buenos días», «Holaa 👋»; solo a
    // clientes, con lo último de la charla dicho por el bot, sin adjuntos sin leer ni
    // consultas abiertas: el que espera una respuesta no recibe «¿Qué necesitás?»)
    const SALUDO = '(?:hola+s?|holis|holu|buenas+|buen dia|buenos dias|buenas (?:tardes|noches)|buen dia)';
    const CORTESIA_SALUDO = '(?:que tal|como (?:estas|estan|esta|andas|andan|anda|va|te va|les va|le va)|todo bien|como va todo)';
    const esSaludoSuelto = (t: string) => new RegExp(`^${SALUDO}(?: (?:${SALUDO}|${CORTESIA_SALUDO}))*$`).test(
      String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f]/gu, ' ').replace(/[\s!.,;:¡¿?]+/g, ' ').trim());
    const esperaAlgo = async () => historial[historial.length - 1]?.role !== 'assistant'
      || historial.some((m) => m.role === 'user' && String(m.content).includes('[adjunto sin leer'))
      || (await this.consultasAbiertas(linea, telefono, HORAS_CONSULTA_ABIERTA)).length > 0
      // un comprobante o una consulta de pago en manos de administración; si la base no contesta, cuenta como que espera
      || await this.db.from('bot_pagos_en_confirmacion').select('id').eq('linea', linea).eq('telefono_cliente', telefono).is('confirmado_en', null)
        .gte('creado_en', new Date(Date.now() - HORAS_CONSULTA_ABIERTA * 3600_000).toISOString()).limit(1)
        .then((r: any) => !!r?.error || (Array.isArray(r?.data) ? r.data.length > 0 : !!r?.data), () => true)
      || (await this.db.from('bot_contactos').select('tipo').eq('telefono', telefono).maybeSingle())?.data?.tipo === 'proveedor';
    if (esSaludoSuelto(texto) && historial.length > 0 && !charlaViva && !traeArchivo && tipoLinea === 'pedidos' && !(await esperaAlgo())) {
      const hora = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hour12: false })) % 24;
      const resp = saludarConBienvenida('', saludoSegunHora(hora));
      this.log.log(`saludo suelto de ${telefono} después de un rato largo: se contesta el saludo, sin retomar lo anterior`);
      await this.db.from('bot_conversaciones').upsert({
        linea, telefono,
        mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: resp }].slice(-MAX_HISTORIAL),
        actualizado_en: new Date().toISOString(),
      }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
      if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: resp }).then(() => null, () => null);
      return { respuesta: resp };
    }

    // RESPUESTAS CLAVE (campañas): si el mensaje ES la palabra clave de una
    // campaña activa ("ENTRADA" tras una difusión), la respuesta sale fija e
    // instantánea, sin gastar modelo y sin margen de improvisación.
    {
      const palabra = texto.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').trim();
      if (palabra && palabra.length <= 30) {
        const { data: claves } = await this.db.from('bot_respuestas_clave').select('clave, respuesta').eq('activa', true);
        const hit = ((claves ?? []) as any[]).find((c) => {
          const k = String(c.clave).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          return palabra === k || palabra === k + 's' || palabra + 's' === k;
        });
        if (hit) {
          this.log.log(`respuesta clave "${hit.clave}" para ${telefono}`);
          await this.db.from('bot_conversaciones').upsert({
            linea, telefono,
            mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: hit.respuesta }].slice(-MAX_HISTORIAL),
            actualizado_en: new Date().toISOString(),
          }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
          if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: hit.respuesta }).then(() => null, () => null);
          return { respuesta: hit.respuesta };
        }
      }
    }

    // UN "SÍ" DE MÁS DESPUÉS DE CONFIRMAR (23/9/2026). Si el último mensaje del
    // bot ya fue "Pedido X confirmado", otro "si"/"dale"/"ok" es un acuse:
    // el modelo lo tomaba como pedido nuevo y armaba el mismo pedido otra vez.
    // También después de la confirmación por comprobante («Recibido. Tu pedido X
    // quedó confirmado…», 5/10/2026, revisión): un «Sí, gracias» iba al modelo.
    if (!deLaCaja && !traeArchivo && RE_PEDIDO_CONFIRMADO.test(String(ultimoMsgBot).trim()) && (confirmacionInequivoca(texto) || RE_SI_NO.test(texto.trim()) || aceptaElResumen(texto).modo === 'si')) {
      return callar('acuse de un pedido ya confirmado');
    }

    // LA FORMA DE PAGO CON EL PEDIDO YA CONFIRMADO (4/12/2026, banco pedido-03): «Listo, pedido X
    // confirmado.» y el cliente dice «efectivo». El modelo volvía a armar el resumen y con el «si»
    // siguiente se creaba un SEGUNDO pedido igual. Ahora se anota en ese pedido y va una línea.
    {
      const forma = !deLaCaja && !traeArchivo && RE_PEDIDO_CONFIRMADO.test(String(ultimoMsgBot).trim()) ? formaDePagoSola(texto) : null;
      if (forma && forma !== 'link') {
        const { data: qc } = await this.db.from('bot_cotizaciones').select('pedido_id, tipo, confirmada_en')
          .eq('telefono', telefono).eq('linea', linea).not('pedido_id', 'is', null).order('confirmada_en', { ascending: false }).limit(1).maybeSingle();
        const { data: ped } = qc?.pedido_id && Date.now() - new Date(String(qc.confirmada_en)).getTime() < 6 * 3600_000
          ? await this.db.from('pedidos').select('id, estado, total, forma_pago, notas, qr_retiro, cliente_id, pagado_en').eq('id', qc.pedido_id).maybeSingle()
          : { data: null } as any;
        // pagado, con Mercado Pago, PedidosYa o cuenta corriente, cancelado o entregado: lo ve el modelo, como siempre
        if (ped && !ped.pagado_en && !['mercadopago', 'pedidosya', 'cuenta_corriente'].includes(String(ped.forma_pago ?? '')) && !['cancelado', 'entregado'].includes(String(ped.estado))) {
          const notas = [String(ped.notas ?? '').replace(/(?:^|\s·\s|\.\s)Paga con [^·.]+\.?/g, '').trim(), notaFormaDePago(forma)].filter(Boolean).join(' · ').slice(0, 500);
          const { error: eF } = await this.db.from('pedidos').update({ forma_pago: forma, notas }).eq('id', ped.id);
          if (!eF) {
            const totalDescuento = forma === 'tarjeta' ? null : await this.totalTransferenciaDelPedido({ id: ped.id, total: Number(ped.total), cliente_id: ped.cliente_id ?? null }).catch(() => null);
            const resp = respuestaFormaDePagoConfirmado({ forma, tipo: qc!.tipo, total: Number(ped.total), totalDescuento, pesos });
            this.log.log(`pedido ${ped.qr_retiro ?? ped.id} de ${telefono}: paga con ${forma} (dicho después de confirmar)`);
            await this.db.from('bot_conversaciones').upsert({
              linea, telefono,
              mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: resp }].slice(-MAX_HISTORIAL),
              actualizado_en: new Date().toISOString(),
            }, { onConflict: 'linea,telefono' });
            if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: resp }).then(() => null, () => null);
            return { respuesta: resp };
          }
          this.log.warn(`no pude anotar la forma de pago en el pedido ${ped.qr_retiro ?? ped.id}: ${eF.message}`);
        }
      }
    }

    // SOLO LA FORMA DE PAGO DESPUÉS DEL RESUMEN (25/9/2026; una sola respuesta desde el 4/12/2026,
    // proceso-pedido.ts). El cliente dice «efectivo», «por transferencia» o «con mp» al «¿Lo
    // confirmo?»: no cambia el pedido, se anota en el resumen guardado y se le repregunta en una línea,
    // con el total que le corresponde. Antes el modelo rehacía el resumen entero (Catalina, 25/9), y
    // había tres textos distintos para lo mismo (dos en las instrucciones y este).
    {
      const forma = !deLaCaja && !traeArchivo && /¿lo confirmo\?/i.test(String(ultimoMsgBot)) ? formaDePagoSola(texto) : null;
      if (forma) {
        const { data: q } = await this.db.from('bot_cotizaciones').select('id, total, tipo, notas, items, confirmada_en, creada_en')
          .eq('telefono', telefono).eq('linea', linea).order('creada_en', { ascending: false }).limit(1).maybeSingle();
        if (q && !q.confirmada_en && Date.now() - new Date(q.creada_en).getTime() < 3 * 3600_000 && String(ultimoMsgBot).includes(`$${pesos(Number(q.total))}`)) {
          const nota = notaFormaDePago(forma);
          const notas = [String(q.notas ?? '').replace(/(?:^|\s·\s)Paga con [^·]+/g, '').trim(), nota].filter(Boolean).join(' · ').slice(0, 300);
          await this.db.from('bot_cotizaciones').update({ notas }).eq('id', q.id);
          // efectivo y transferencia: el descuento de los rubros que lo tienen (30/9/2026)
          const totalDescuento = Math.round(((q as any).items ?? []).reduce((s: number, r: any) => s + Number(r?.subtotalEfectivo ?? r?.subtotal ?? 0), 0));
          const resp = respuestaFormaDePago({ forma, tipo: q.tipo, total: Number(q.total), totalDescuento, porcentaje: porcentajeEfectivo(), rubros: RUBROS_DESCUENTO_EFECTIVO, pesos });
          await this.db.from('bot_conversaciones').upsert({
            linea, telefono,
            mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: resp }].slice(-MAX_HISTORIAL),
            actualizado_en: new Date().toISOString(),
          }, { onConflict: 'linea,telefono' });
          if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: resp }).then(() => null, () => null);
          return { respuesta: resp };
        }
      }
    }

    // EL NOMBRE QUE FALTABA CONFIRMA EL PEDIDO, SIN EL MODELO (13/12/2026; Leandro: «necesito que les
    // aparezca el nombre del cliente y además el número de teléfono»). El resumen de quien no tiene
    // nombre termina en «¿A nombre de quién lo anoto?». Si contesta solo el nombre («Marcela», «A
    // nombre de Marcela Gómez»), el servidor hace lo que haría el modelo, siempre igual: el mismo
    // pedido con ese nombre (preparar_pedido con ya_confirmo, con todas sus guardas) y queda
    // confirmado. Cualquier otra respuesta (un «sí», una pregunta, un cambio) la lee el modelo.
    {
      const nombreDicho = !deLaCaja && !traeArchivo && !unaPersonaCorrigioElResumen(historial as MensajeDelHilo[]) ? nombreQueFaltaba(texto, String(ultimoMsgBot)) : null;
      if (nombreDicho) {
        try {
          const q = await this.pedidoEnCurso(telefono, linea);
          const items = Array.isArray(q?.items) ? (q.items as any[]) : [];
          if (q && !esNombreDePersona(q.nombre) && items.length) {
            const delBot = [...historial].reverse().filter((m) => m.role === 'assistant').slice(0, 3).map((m) => String(m.content));
            const delCliente = [...[...historial].reverse().filter((m) => m.role === 'user').slice(0, 6).map((m) => String(m.content)).reverse(), texto];
            const ctxNombre: any = {
              textoCliente: texto, historial, ultimoBot: String(ultimoMsgBot), ultimosBot: delBot, ultimosCliente: delCliente,
              fallos: new Map<string, number>(), fija: {}, salidas: [] as string[], charlaViva,
              convActualizadoEn: conv?.actualizado_en ? String(conv.actualizado_en) : undefined,
            };
            const salida = await this.ejecutarHerramienta({
              type: 'tool_use', id: 'nombre-que-faltaba', name: 'preparar_pedido',
              input: {
                tipo: q.tipo ?? '', nombre: nombreDicho, direccion: q.direccion ?? '', notas: q.notas ?? '',
                entrega_fecha: q.entrega_fecha ?? '', entrega_franja: q.entrega_franja ?? '', ...(q.otro_pedido === true ? { otro_pedido: true } : {}),
                items: items.map((r) => ({ sku: String(r.sku), cantidad: Number(r.cantidad), ...(r.aclaracion ? { aclaracion: String(r.aclaracion) } : {}) })),
                ya_confirmo: true,
              },
            } as any, telefono, linea, ctxNombre);
            const resp = String(ctxNombre.fija?.texto ?? '').trim();
            if (resp && ctxNombre.fija?.operacion) {
              const confirmado = ctxNombre.fallos.get('__pedido_creado__') === 1;
              this.log.log(confirmado
                ? `pedido de ${telefono} confirmado con el nombre que faltaba («${nombreDicho}», sin modelo)`
                : `${telefono} dio el nombre que faltaba («${nombreDicho}») y el pedido no se confirma solo: va lo que cambió (sin modelo)`);
              let importes: number[] = [];
              try { importes = importesDeHerramienta(JSON.parse(String((salida as any)?.content ?? '{}'))); } catch { /* sin importes */ }
              await this.db.from('bot_conversaciones').upsert({
                linea, telefono,
                mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: resp }].slice(-MAX_HISTORIAL),
                actualizado_en: new Date().toISOString(),
                ...(confirmado ? { esperando_desde: null, esperando_texto: null, esperando_aviso_en: null, esperando_avisos: 0 } : {}),
                // los precios salieron del sistema: quedan como verificados
                ...(importes.length ? { importes_verificados: [...new Set([...(Array.isArray(conv?.importes_verificados) ? conv!.importes_verificados : []), ...importes])].slice(-400) } : {}),
              }, { onConflict: 'linea,telefono' });
              if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: resp }).then(() => null, () => null);
              return { respuesta: resp };
            }
          }
        } catch (e: any) {
          this.log.warn(`el nombre que dio ${telefono} no alcanzó para confirmar directo (${e?.message ?? e}); decide el modelo`);
        }
      }
    }

    // EL "SÍ" CREA EL PEDIDO (23/9/2026). El banco de pruebas mostró que, ante un
    // "si" al "¿Lo confirmo?", el modelo a veces volvía a llamar preparar_pedido
    // y repetía el resumen entero (Catalina, Pedro, Juan). Es intermitente: la
    // misma charla sale bien o mal según la corrida. Un sí sin vueltas a un
    // resumen con "¿Lo confirmo?" no necesita al modelo: lo confirma el servidor
    // con las mismas guardas de crear_pedido (cotización fresca, mismo total).
    // Si la guarda lo rechaza, sigue el camino de siempre.
    // 9/10/2026: también el mismo nombre o dirección del resumen («A nombre de Leandro»),
    // y con la cotización vencida se recotiza (crearPedido): si cambió el precio, va el resumen nuevo.
    // (el «¿Lo confirmo?» puede estar un par de mensajes atrás si en el medio no cambió nada,
    // solo para un sí; el nombre o la dirección solos, solo contestando el último mensaje)
    const esUltimoLoConfirmo = RE_LO_CONFIRMO.test(String(ultimoMsgBot));
    // (4/12/2026) si después del resumen escribió una persona de la casa, ese resumen ya no es lo
    // acordado: el «sí» va al modelo, que lo vuelve a armar con lo que dijo ella (silencio.ts)
    const presentado = unaPersonaCorrigioElResumen(historial as MensajeDelHilo[]) ? ''
      : esUltimoLoConfirmo ? String(ultimoMsgBot) : loConfirmoVigente(historial, texto);
    const aceptaSi = aceptaElResumen(texto).modo === 'si';
    if (!deLaCaja && !traeArchivo && presentado && (aceptaSi || (esUltimoLoConfirmo && pareceAceptacion(texto)))) {
      try {
        const loUltimoEsElBot = historial[historial.length - 1]?.role === 'assistant';
        const creado = await this.crearPedido({ telefono, linea, confirmacion: texto, resumenPresentado: presentado },
          { recienPreguntado: esUltimoLoConfirmo && charlaViva && loUltimoEsElBot, aceptaDato: esUltimoLoConfirmo,
            presentadoEn: esUltimoLoConfirmo && loUltimoEsElBot && conv?.actualizado_en ? String(conv.actualizado_en) : undefined });
        if (creado?.recotizado) this.log.log(`el "sí" de ${telefono} llegó con la cotización vencida y otro precio: va el resumen nuevo (sin modelo)`);
        else this.log.log(`pedido ${creado.codigoRetiro} confirmado por el "sí" de ${telefono} (sin modelo)`);
        await this.db.from('bot_conversaciones').upsert({
          linea, telefono,
          mensajes: [...anteriores, ...historial, { role: 'user', content: texto }, { role: 'assistant', content: creado.respuesta }].slice(-MAX_HISTORIAL),
          actualizado_en: new Date().toISOString(),
          esperando_desde: null, esperando_texto: null, esperando_aviso_en: null, esperando_avisos: 0,
          // los precios del resumen nuevo salieron del sistema: quedan como verificados
          ...(creado?.recotizado ? { importes_verificados: [...new Set([...(Array.isArray(conv?.importes_verificados) ? conv!.importes_verificados : []), ...importesDeHerramienta(creado)])].slice(-400) } : {}),
        }, { onConflict: 'linea,telefono' });
        if (mensajeId) await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta: creado.respuesta }).then(() => null, () => null);
        return { respuesta: creado.respuesta };
      } catch (e: any) {
        this.log.warn(`la aceptación de ${telefono} no alcanzó para confirmar directo (${e?.message ?? e}); decide el modelo`);
      }
    }

    // si este número ya se identificó antes (proveedor conocido), el bot lo sabe
    // desde el primer mensaje y no arranca tratándolo como cliente
    const { data: contacto } = await this.db.from('bot_contactos').select('tipo, nombre').eq('telefono', telefono).maybeSingle();
    const quien = contacto?.tipo === 'proveedor'
      ? `; este número ya está registrado como PROVEEDOR${contacto.nombre ? ` (${contacto.nombre})` : ''}: tratalo como tal`
      : '';
    const esProveedor = contacto?.tipo === 'proveedor';

    // Proveedor que manda flyers en ráfaga (hoy: 11 fotos seguidas, 11 "quedó
    // anotado" seguidos). Se acusa recibo UNA vez; el resto de la ráfaga queda
    // en el hilo y en RESPONDE sin respuesta. Compras lo mira en un solo lugar.
    if (imagenDelTurno && esProveedor) {
      const ultimoAck = /^(recib|quedó? (anotad|registrad)|tomamos nota|muchas gracias por la informaci)/i.test(String(ultimoMsgBot).trim());
      if (ultimoAck) {
        const { data: c2 } = await this.db.from('bot_conversaciones').select('actualizado_en').eq('linea', linea).eq('telefono', telefono).maybeSingle();
        const hace = c2?.actualizado_en ? Date.now() - new Date(c2.actualizado_en).getTime() : Infinity;
        if (hace < 30 * 60_000) return callar('ráfaga de flyers de proveedor (ya se acusó recibo)');
      }
    }

    // Archivos que llegaron con el bot apagado o derivado y nadie leyó: se
    // bajan del bucket y se adjuntan a ESTE turno; en la memoria quedan como
    // leídos para no bajarlos de nuevo. Los 2 más recientes alcanzan.
    const bloquesPendientes: any[] = [];
    {
      const RE_SIN_LEER = /\[adjunto sin leer: (https?:\/\/[^\]\s]+)\]/g;
      const pendientes: { url: string; idx: number }[] = [];
      historial.forEach((m, i) => {
        if (m.role !== 'user') return;
        for (const x of String(m.content).matchAll(RE_SIN_LEER)) pendientes.push({ url: x[1], idx: i });
      });
      // (3/12/2026) y los del mensaje de este turno: al retomar después de la pausa, la foto o el
      // comprobante que mandó el cliente mientras atendía una persona (idx -1 = el texto del turno)
      for (const x of texto.matchAll(RE_SIN_LEER)) pendientes.push({ url: x[1], idx: -1 });
      for (const pen of pendientes.slice(-2)) {
        try {
          const r = await fetch(pen.url, { signal: AbortSignal.timeout(12000) });
          if (!r.ok) continue;
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > 15_000_000) continue;
          if (/\.pdf(\?|$)/i.test(pen.url)) {
            bloquesPendientes.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } });
          } else if (/\.(jpe?g|png|webp)(\?|$)/i.test(pen.url)) {
            const mimeImg = tipoParaLaIA(buf, /\.png(\?|$)/i.test(pen.url) ? 'image/png' : /\.webp(\?|$)/i.test(pen.url) ? 'image/webp' : 'image/jpeg');
            bloquesPendientes.push({ type: 'image', source: { type: 'base64', media_type: mimeImg, data: buf.toString('base64') } });
          } else continue;
          if (pen.idx < 0) texto = texto.replace(`[adjunto sin leer: ${pen.url}]`, '[adjunto ya leído]');
          else historial[pen.idx] = { ...historial[pen.idx], content: String(historial[pen.idx].content).replace(`[adjunto sin leer: ${pen.url}]`, '[adjunto ya leído]') };
          this.log.log(`adjunto pendiente leído para ${telefono}: ${pen.url.slice(-60)}`);
        } catch { /* si no se pudo bajar, queda marcado para el próximo turno */ }
      }
    }

    // la hora y el saludo correcto van en cada turno: el modelo no tiene reloj
    const ahoraBA = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', hour: '2-digit', minute: '2-digit' });
    const horaBA = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hour12: false }));
    const saludo = saludoSegunHora(horaBA);
    // lo que ya dijo el bot en esta charla (el saludo va solo en el primer mensaje)
    const dichoPorElBot = historial.filter((m) => m.role === 'assistant').map((m) => String(m.content));
    const yaSaludo = dichoPorElBot.length > 0;
    // cuántas PREGUNTAS trae el mensaje, no cuántos signos: «¿Tienen Fernet??» es una (10/10/2026)
    const preguntasDelCliente = texto.split(/\?+/).slice(0, -1).filter((p) => /[\p{L}\p{N}]/u.test(p)).length
      + (/\b(cu[aá]nto|cu[aá]ndo|d[oó]nde|qu[eé] tal|hasta qu[eé] hora|tienen|ten[eé]s|hay|se puede|me pod[eé]s|a qu[eé] hora)\b/i.test(texto) && !/\?/.test(texto) ? 1 : 0);
    const estado: string[] = [];
    // (10/10/2026: se sacaron los avisos «ya saludaste», «ya ofreciste armar el pedido», «ya pediste la
    // dirección» y «el cliente ya no quiere más preguntas». Chocaban con el prompt: frenaban el «¿Lo
    // confirmo?» y empujaban a inventar nombre o modalidad para cerrar. El saludo va en los metadatos,
    // solo en el primer mensaje.)
    // con dos o más preguntas, que conteste cada una (el verificador con Haiku se sacó el 10/10/2026 y
    // cada uno daba por hecho que el otro quedaba); lo que no sabe se consulta en silencio
    if (preguntasDelCliente >= 2) estado.push(`este mensaje trae ${preguntasDelCliente} preguntas: contestá CADA una que sepas, en el orden en que las hizo; la que no sepas, consultala con consultar_interno y al cliente no le digas nada de ella`);
    // LAS CONSULTAS QUE YA ESTÁN ABIERTAS (5/10/2026). El historial guarda solo
    // texto: el modelo no veía qué se había preguntado adentro, y a los 15 minutos
    // volvió a consultar lo mismo de la caja. Una sola lectura por turno. Desde el
    // 6/10/2026 al cliente no se le avisó nada de ellas (consulta silenciosa): el
    // modelo no las menciona, y si el cliente pregunta solo por eso, no se le
    // contesta nada (la respuesta le llega cuando conteste el área).
    const consultasAbiertas = tipoLinea === 'pedidos' ? await this.consultasAbiertas(linea, telefono, HORAS_CONSULTA_ABIERTA) : [];
    if (consultasAbiertas.length) {
      // por su tema; las de antes del tema, por sus preguntas (o el arranque del texto)
      const deQueTrata = (c: any) => {
        const t = String(c.consulta ?? '').replace(/\s+/g, ' ').trim();
        return temaDeConsulta(c.tema) || (t.match(/¿[^?]+\?/g)?.join(' ') ?? t).slice(0, 120);
      };
      estado.push(`Consultas internas abiertas, ya en manos de administración (al cliente NO le menciones nada de eso: ni que está pendiente, ni que consultás, ni que le vas a confirmar; no las vuelvas a consultar; si suma un dato sobre una, consultar_interno con ese MISMO tema y se le agrega; si su mensaje es solo sobre eso, no escribas nada: la respuesta le llega cuando conteste el área): ${consultasAbiertas.slice(0, 5).map((c) => `«${deQueTrata(c)}»`).join(', ')}`);
    }
    // LO QUE LA CAJA YA CONTESTÓ (Leandro, 28/11/2026, caja-y-bot.ts). Contestada, la consulta
    // salía de «abiertas» y el bot no la veía más; lo que escribió Jaqueline quedaba en la charla
    // como si lo hubiera dicho él. Con Alexandra volvió a consultar lo mismo dos veces.
    if (tipoLinea === 'pedidos') {
      const yaContestoLaCaja = respuestasDeLaCajaParaElBot(await this.consultasContestadas(linea, telefono, HORAS_CONSULTA_ABIERTA), temaDeConsulta);
      if (yaContestoLaCaja) estado.push(yaContestoLaCaja);
    }
    // LO QUE ESCRIBIÓ UNA PERSONA DESDE EL TELÉFONO (21/10/2026). Queda en el hilo como mensaje
    // de la casa y el modelo no sabía que no era suyo: con la regla del 16/10 («si contesta lo
    // que le mandó una persona desde el teléfono, no escribas nada») callaba a ciegas, y desde
    // que el bot vuelve solo a los 30 min (3ee09f9) eso pasaba en las charlas que lleva Jaqueline.
    // Ahora el estado se lo dice; desde el 21/10 lo tecleado lleva la marca de: 'telefono', y
    // para lo de antes valen los rótulos de archivo y el «el bot volvió solo» recién vencido.
    // (revisión del 21/10/2026) Lo de la persona cuenta HORAS_SIGUE_PERSONA (6 h) y no después de que
    // alguien le devolviera la charla al bot a mano (devolverAlBot o RESPONDE, que no dicen «volvió
    // solo»): antes el «Dale, te lo guardo» del lunes callaba el mensaje del jueves.
    const resueltaEn = Date.parse(String((conv as any)?.resuelta_en ?? ''));
    const volvioSolo = /volvi[oó] solo/i.test(String(conv?.derivada_motivo ?? ''));
    const dichoPorUnaPersona = loUltimoDeLaCasaEsDeUnaPersona(historial, { devueltaAlBotEn: Number.isFinite(resueltaEn) && !volvioSolo ? resueltaEn : null });
    // (3/12/2026) «volvió solo» de una pausa que atendió una persona: desde hoy también vuelven solas
    // las derivaciones, los «Vos» y los archivos, y ahí nadie del equipo escribió nada
    const volvioDeUnaPersona = /^Atendida desde el (tel[eé]fono|panel)/i.test(String(conv?.derivada_motivo ?? ''));
    const volvioSoloRecien = volvioSolo && volvioDeUnaPersona && !dto.retoma?.sinPersona && Number.isFinite(resueltaEn)
      && Date.now() - resueltaEn < HORAS_SIGUE_PERSONA * 3600_000 && !(Date.parse(String(conv?.actualizado_en ?? '')) > resueltaEn);
    const siguePersona = dichoPorUnaPersona.length > 0 || volvioSoloRecien;
    if (tipoLinea === 'pedidos' && siguePersona) {
      const desde = dichoPorUnaPersona.some((m) => m.de === 'telefono' || !m.de) && dichoPorUnaPersona.some((m) => m.de === 'persona') ? 'desde el teléfono o el panel'
        : dichoPorUnaPersona.every((m) => m.de === 'persona') ? 'desde el panel' : 'desde el teléfono';
      // LA SEGUÍS VOS, CON LO QUE DIJO ELLA (Leandro, 3/12/2026: «que si Jaqui interrumpe una
      // conversación al bot y sale el bot, pueda continuarla con contexto»). Antes la regla era
      // callarse si el cliente «seguía lo que hablaban»: Lucas (Griller Canning) aceptó lo que le
      // ofreció Jaqueline, pidió el total y nadie se lo dio. Lo que dijo la persona es lo acordado.
      const loAcordado = 'lo que dijo ella vale como dicho por la casa y corrige lo que dijiste vos: si ofreció otro producto, aceptó un cambio, dijo que de algo SÍ hay, dio un precio o un total, pasó un link de pago o dijo cuándo llega, eso es lo acordado (no vuelvas a una lista o a un total de antes ni lo contradigas). Si cambia el pedido que todavía no se confirmó, armalo de nuevo con preparar_pedido con lo que dijo ella (lo que ella dijo que hay, con hay_por_la_casa: true aunque el sistema lo dé sin stock) y devolvé ese resumen tal cual; si ella ya pasó el total o el link, no repitas la lista. Si el pedido ya está confirmado, miralo con estado_pedido antes de dar un total: pudo haber cambiado';
      estado.push(dichoPorUnaPersona.length
        ? `lo último de la casa en esta charla lo escribió una persona del equipo ${desde}, no vos: ${dichoPorUnaPersona.slice(-3).map((m) => `«${String(m.content).slice(0, 120)}»`).join(', ')}. Esa persona ya no está en la charla y la seguís vos, con todo lo de arriba: ${loAcordado}. Si el mensaje pide algo o contesta algo de su compra (un producto, una cantidad, un total, el pago, la entrega, un comprobante), contestá vos y seguí desde ahí. Si es solo un saludo o un agradecimiento, algo personal para esa persona o un tema que no es de la tienda, llamá no_contestar con motivo para_la_casa. Lo mismo si en esta charla la persona del equipo le estaba comprando o pidiendo algo a este contacto (un proveedor, otro comercio, alguien conocido): lo que él conteste es para ella, no lo atendés vos`
        : `hasta hace un rato esta charla la llevaba una persona del equipo desde el teléfono (el bot volvió solo) y ahora la seguís vos: ${loAcordado}. Si el mensaje solo le contesta a ella algo personal o no es de la tienda, llamá no_contestar con motivo para_la_casa; si pide algo (un pedido, un precio, un producto, un pago) o manda una foto o un PDF, lo atendés vos`);
    }
    if (dto.retoma && !dto.retoma.sinPersona) {
      estado.push('este mensaje el cliente lo mandó mientras la charla la atendía esa persona y quedó sin contestar: si hay que contestarlo, contestalo ahora como a cualquier mensaje, sin mencionar la demora, ni que volviste, ni que lo atendía otra persona');
    } else if (dto.retoma) {
      // la charla estaba apagada y alguien la volvió a prender sin contestar lo que quedó (4/12/2026:
      // las apagadas ya no vuelven solas)
      const porque = String(dto.retoma.motivoPausa ?? '').replace(/\s·\s.*$/, '').slice(0, 160);
      estado.push(`este mensaje el cliente lo mandó con la charla en pausa${porque ? ` («${porque}»)` : ''} y nadie del equipo lo contestó; ahora te la devolvieron a vos. Contestalo ahora como a cualquier mensaje y atendé vos lo que pida (un pedido, un precio, un producto, el pago, la entrega). Si había pedido hablar con una persona, el equipo ya está avisado: no lo repitas ni prometas un llamado o una respuesta, y no menciones la demora ni que volviste. Si es solo un saludo, un agradecimiento o algo que no es de la tienda, llamá no_contestar`);
    }
    const contenidoDelTurno = (t: string): any => (bloquesPendientes.length
      ? [
          ...bloquesPendientes,
          ...(imagenDelTurno ? [{ type: 'image', source: { type: 'base64', media_type: imagenDelTurno.mime, data: imagenDelTurno.base64 } }] : []),
          ...(documentoDelTurno ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: documentoDelTurno.base64 } }] : []),
          { type: 'text', text: t },
        ]
      : imagenDelTurno
      ? [{ type: 'image', source: { type: 'base64', media_type: imagenDelTurno.mime, data: imagenDelTurno.base64 } }, { type: 'text', text: t }]
      : documentoDelTurno
      ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: documentoDelTurno.base64 } }, { type: 'text', text: t }]
      : t);
    // 3) loop del agente: Opus razona, pide herramientas, las ejecutamos y sigue
    const tools = tipoLinea === 'pedidos' ? HERRAMIENTAS_PEDIDOS : HERRAMIENTAS_PROVEEDORES;
    // EL HILO SE REUSA ENTRE TURNOS (6/10/2026, ODB_BOT_CACHE_HILO=1; apagado por
    // defecto hasta probarlo con el banco). Medido del 2 al 6/10: el historial de
    // la charla nunca se leía de la caché, se volvía a escribir entero en cada
    // turno (1,25× la entrada) aunque el 90 % de las respuestas del mismo cliente
    // llegan antes de 5 minutos. Lo impedían el reloj con minutos dentro del
    // system (cambia todo el tiempo y todo lo que va después se invalida), los
    // avisos de cada mensaje también en el system, y que no había marca de caché
    // al final del historial. Con la variable: el system lleva solo la fecha (la
    // hora ya va en los metadatos del mensaje), los avisos del mensaje van al final
    // del mensaje del cliente, y el último mensaje del historial lleva su marca.
    // 9/10/2026 (Leandro: «gasté más de 500 dólares en este bot»): encendido por
    // defecto. El 70 % de cada respuesta era volver a escribir la charla en la
    // caché (23.000 tokens por respuesta, 0,15 de los 0,21 dólares). Se apaga con
    // ODB_BOT_CACHE_HILO=0.
    const hiloEstable = process.env.ODB_BOT_CACHE_HILO !== '0';
    const system: Anthropic.TextBlockParam[] = [
      {
        type: 'text',
        text: tipoLinea === 'pedidos' ? SYSTEM_PEDIDOS : SYSTEM_PROVEEDORES,
        cache_control: marcaDelPrefijo(),
      },
    ];
    // El modelo NO tiene reloj: sin esto inventaba fechas de entrega pasadas y
    // "mañana" era cualquier día. Va como bloque aparte (cambia cada minuto y
    // no debe romper el caché del prompt fijo).
    const reloj = new Date();
    const fechaLarga = reloj.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
    const fechaIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(reloj);
    const horaReloj = reloj.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
    const manianaIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(reloj.getTime() + 86400_000));
    system.push({ type: 'text', text: hiloEstable
      ? `HOY ES ${fechaLarga} (Buenos Aires; la hora exacta va en los metadatos de cada mensaje). En formato AAAA-MM-DD: hoy ${fechaIso}, mañana ${manianaIso}. Una fecha de entrega solo se pasa si el cliente pidió un día; si no, entrega_fecha va vacío.`
      : `HOY ES ${fechaLarga}, ${horaReloj} hs (Buenos Aires). En formato AAAA-MM-DD: hoy ${fechaIso}, mañana ${manianaIso}. Una fecha de entrega solo se pasa si el cliente pidió un día; si no, entrega_fecha va vacío.` });

    // LOS REPARTOS YA COMPLETOS (23/12/2026): lo sabe sin tener que preguntar los horarios
    const completos = tipoLinea === 'pedidos' ? (await leerRepartos(this.db)).dias : [];
    if (completos.length) system.push({ type: 'text', text: `REPARTOS COMPLETOS. ${completos.map(textoRepartosCompletos).join(' ')} Si preguntan por un envío para ese día o lo piden, decí eso en una línea y ofrecé retirarlo en la sucursal Saint Thomas. No prometas consultarlo ni hacer una excepción. El pedido va igual con preparar_pedido, con esa fecha: el sistema lo arma para retirar.` });

    // Información vigente de la línea (campañas, eventos, avisos del momento):
    // la carga la dirección en las notas de la línea y Emilia la conoce sin
    // deploy. Va como bloque aparte para no romper el caché del prompt fijo.
    const infoVigente = String((lineaCfg as any)?.notas ?? '').trim();
    if (infoVigente) {
      system.push({
        type: 'text',
        // el día de la semana lo calcula el sistema: en la nota decía "jueves
        // 30/10/2026" y el 30 cae viernes; el bot se lo dijo así a un cliente (18/9/2026)
        text: `INFORMACIÓN VIGENTE DE LA CASA (cargada por la dirección). Es OFICIAL: afirmá estos datos tal cual están, incluidos precios de entradas, fechas y promociones del evento — la regla de no inventar precios aplica a los productos del catálogo, no a esto. No digas "lo vas a ver en el link": el dato lo tenés acá.\n${infoVigente.slice(0, 4000)}\n${controlDeFechas(infoVigente)}`.trim(),
      });
    }

    // (10/10/2026: se sacaron los avisos por mensaje «MEDIDA QUE ESCRIBIÓ EL CLIENTE», «signo de pregunta
    // suelto» y «CANTIDADES QUE PIDIÓ». Repetían reglas del prompt y en una lista de varios renglones
    // inventaban medidas o tomaban «25 de mayo» como cantidad. Con ellos se fue el bloque de avisos.)

    const ultimoDelHilo = historial[historial.length - 1];
    const messages: Anthropic.MessageParam[] = [
      // con ODB_BOT_CACHE_HILO, el último mensaje del historial lleva la marca de
      // caché: el turno siguiente lee de ahí para atrás (una copia: el historial
      // que se guarda no cambia)
      ...(hiloEstable && ultimoDelHilo && typeof ultimoDelHilo.content === 'string' && ultimoDelHilo.content.trim()
        ? [...paraElModelo(historial.slice(0, -1)), { role: ultimoDelHilo.role, content: [{ type: 'text' as const, text: ultimoDelHilo.content, cache_control: { type: 'ephemeral' as const } }] }]
        : paraElModelo(historial)),
      { role: 'user', content: contenidoDelTurno(`${texto}\n\n[metadatos: telefono del chat = ${telefono}${quien}; ahora es ${ahoraBA} (hora de Buenos Aires)${yaSaludo ? '' : `; primer mensaje de la charla: saludá solo con "${saludo}." y andá directo a lo que pidió (sin bienvenida ni presentación)`}${estado.length ? `. Estado de la charla: ${estado.join(' · ')}` : ''}${bloquesPendientes.length ? `. OJO: el cliente mandó ${bloquesPendientes.length} archivo(s) ANTES (cuando no se podían abrir) y ahora los tenés adjuntos en este turno: leelos y usalos para responder; NO preguntes nada que esos archivos ya respondan` : ''}${imagenDelTurno ? (dto.vistaPreviaDeVideo ? '. El cliente mandó un VIDEO y lo que ves es su vista previa (el primer cuadro). Usá la vista previa para entender el requerimiento, sin describir la imagen. Si falta un dato, ejecutá consultar_interno (area administracion) y al cliente no le digas nada de eso: si no hay otra cosa que contestar, no escribas nada. Jamás digas que no podés ver videos' : '. El cliente mandó una FOTO: usala como información para resolver su requerimiento. NO describas la imagen, no enumeres lo visible, no digas "veo dos botellas" ni "recibí la foto". La cantidad visible NO es cantidad pedida. Respondé directamente al pedido del texto o del historial. Si falta intención, una sola pregunta concreta. Si es un producto, buscalo en el catálogo por lo que leas en la etiqueta; si es un comprobante de pago, leé el MONTO y el NOMBRE o razón social del titular que transfirió, y llamá derivar_pago con tipo "comprobante_enviado", ese monto y de_quien; si no se entiende, pedí que la saque de nuevo más nítida') : documentoDelTurno ? '. El cliente mandó un PDF: usalo para resolver su requerimiento, sin resumir el archivo salvo que lo pida. Si pregunta por productos de una lista, contestá con los del catálogo nuestro; si es un comprobante de pago, leé el MONTO y el NOMBRE o razón social del titular que transfirió, y llamá derivar_pago con tipo "comprobante_enviado", ese monto y de_quien; si no se puede leer, pedí que lo reenvíe' : ''}]`) },
    ];

    // lo último que dijo el bot antes de este mensaje: las guardas de crear_pedido
    // lo usan para saber si ya mostró el total y pidió confirmación
    const ultimoDelBot = [...historial].reverse().find((m) => m.role === 'assistant')?.content ?? '';
    const ultimosDelBot = [...historial].reverse().filter((m) => m.role === 'assistant').slice(0, 3).map((m) => String(m.content));
    const ultimosDelCliente = [...[...historial].reverse().filter((m) => m.role === 'user').slice(0, 6).map((m) => String(m.content)).reverse(), texto];
    const fallosDelTurno = new Map<string, number>();
    // una herramienta puede fijar la respuesta del turno ("Recibido." ante un comprobante).
    // pagoEnAdministracion: derivar_pago dejó en administración una consulta o un
    // reclamo de pago; si no queda nada más que decir, va «Recibido.» (6/10/2026)
    // silencio: el turno no se contesta, y lo decidió no_contestar (aceptada por el código) o
    // las reglas de silencio.ts (21/10/2026); nunca una respuesta vacía del modelo por sí sola
    const respuestaFija: { texto?: string; consultaPendiente?: boolean; operacion?: boolean; derivada?: boolean; pagoEnAdministracion?: boolean; silencio?: { motivo: MotivoDeSilencio; paraQuien?: string; resumen?: string; porReglas?: boolean } } = {};
    // el modelo dio otro teléfono o el candado tapó un archivo: lo que no sabía se
    // consulta en silencio en la red de respaldo (6/10/2026)
    let consultarEnSilencio = false;
    // el modelo no escribió nada (ni con la vuelta de cierre) o escribió lo mismo que
    // el mensaje anterior: no sale nada y se consulta en silencio, sin reescribir (10/10/2026)
    let sinRespuesta = false;
    // la casa le prometió al cliente avisar al sector por un pedido, o el bot dijo
    // "confirmado" sin código en este turno (ver al final: sale a administración)
    let prometioAvisoDePedido = false;
    let vueltasTrasConsulta = 0;
    // lo que se consultó en el turno (para no consultar dos veces lo mismo, ni frenar una cosa distinta)
    const consultasDelTurno: { consulta: string; tema: string }[] = [];
    // todo lo que devolvieron las herramientas en este turno: los únicos
    // números que el bot tiene permitido decir
    const salidasDelTurno: string[] = [];
    let respuesta = '';
    let tokens = 0; // costo del mensaje (entrada+salida, todas las vueltas)
    // desglose para saber en qué se va la plata: entrada fresca ($), caché leída
    // (1/20 de la entrada en Opus 5.5; era 1/10 en Opus 5), caché escrita (1,25x;
    // 2x la de 1 hora) y salida (5x la entrada). Va al log por turno.
    const uso = { entrada: 0, cacheLeida: 0, cacheEscrita: 0, cacheEscrita1h: 0, salida: 0, llamadas: 0 };
    const sumarUso = (u: any) => {
      if (!u) return;
      const x = usoDeRespuesta(u);
      uso.entrada += x.entrada;
      uso.cacheLeida += x.cacheLeida;
      uso.cacheEscrita += x.cacheEscrita;
      uso.cacheEscrita1h += x.cacheEscrita1h ?? 0;
      uso.salida += x.salida;
      uso.llamadas += 1;
      tokens += x.entrada + x.salida + x.cacheEscrita + (x.cacheEscrita1h ?? 0) + x.cacheLeida;
    };
    // El modelo a veces escribe algo, DESPUÉS pide una herramienta, y recién en la
    // siguiente vuelta termina. Si solo se toma el texto de la última vuelta, lo
    // que dijo antes se pierde y el cliente recibe una respuesta que arranca por
    // la mitad ("Mientras tanto, puedo…"). Se junta el texto de todas las vueltas.
    const textosDelTurno: string[] = [];
    // el modelo explicó, en lo que escribió junto a una herramienta, que no contesta (21/10/2026)
    let noContestaEnElTurno = false;
    const herramientasDelTurno = new Set<string>();
    // el archivo de ESTE turno: un comprobante se vuelve a leer aparte, sin la
    // charla, antes de que confirme un pedido (5/10/2026, pago-confirma.ts)
    const archivoDelTurno: ArchivoDelTurno | undefined = imagenDelTurno ?? (documentoDelTurno ? { base64: documentoDelTurno.base64, mime: 'application/pdf' } : undefined);
    let vueltasReintento = 0;
    // lo que necesita cada herramienta del turno (el bucle, las correcciones y la
    // reescritura tras una consulta usan el mismo)
    const ctxHerr: { cotizacion?: any } & Record<string, any> = { charlaViva, convActualizadoEn: conv?.actualizado_en ? String(conv.actualizado_en) : undefined, pendienteDeLaCasa, pendienteDelBot, ultimoBot: ultimoDelBot, ultimosBot: ultimosDelBot, ultimosCliente: ultimosDelCliente, textoCliente: deLaCaja ? '' : texto, deLaCaja: !!deLaCaja, fallos: fallosDelTurno, archivoUrl: dto.archivoUrl, fija: respuestaFija, salidas: salidasDelTurno, archivo: archivoDelTurno, historial, cotizacion: undefined,
      // no_contestar lo acepta siempre ante un proveedor (también el que se registró en este turno)
      esProveedor: () => esProveedor || herramientasDelTurno.has('registrar_proveedor'),
      // escribió una persona de la casa en esta charla (las últimas horas): solo así vale «hay_por_la_casa» (4/12/2026)
      casaEscribio: dichoPorUnaPersona.length > 0 };
    const ejecutarEnElTurno = (b: Anthropic.ToolUseBlock) => { herramientasDelTurno.add(b.name); return this.ejecutarHerramienta(b, telefono, linea, ctxHerr); };
    // tras una consulta el modelo siguió pidiendo herramientas: la vuelta que sigue
    // no puede usarlas y tiene que escribir (6/10/2026, ver más abajo)
    let cerrarConTexto = false;
    // la API rechazó el turno por seguridad (ver más abajo)
    let rechazado = false;
    for (let vuelta = 0; vuelta < MAX_VUELTAS + (cerrarConTexto ? 1 : 0); vuelta++) {
      // si una herramienta ya falló 3 veces en este turno, la siguiente vuelta no
      // puede usar herramientas: tiene que contestarle al cliente con palabras.
      // 6/10/2026 (Opus 5.5): antes iba SIN la lista de herramientas; en 5.5 eso
      // invalida el razonamiento que ya está en la charla (400 en las cuentas
      // nuevas). Va la misma lista con tool_choice none (pedidoBot).
      // Desde el 6/10/2026 el modelo, el esfuerzo (medium, el de Opus 5.5; antes
      // xhigh) y el tope (16000) salen de pedidoBot, iguales en todo el turno.
      const atascado = [...fallosDelTurno.values()].some((n) => n >= 3);
      // UNA IMAGEN QUE LA IA NO ABRE NO DEJA AL CLIENTE SIN RESPUESTA (11/12/2026, Juampi: «el bot no puede
      // responder»): dañada o de un formato que no lee, se saca del turno con un aviso y se sigue
      const crear = () => this.claude.messages.create(this.pedidoBot(system, tools, messages, { sinHerramientas: atascado || cerrarConTexto }));
      const r = await crear().catch((e) => {
        if (!esRechazoDeImagen(e) || !sacarImagenes(messages as any)) throw e;
        this.log.warn(`imagen que la IA no pudo abrir en la charla ${linea}/${telefono}: sigo sin ella (${String((e as any)?.message ?? e).slice(0, 160)})`);
        return crear();
      });
      sumarUso(r.usage);

      // UN RECHAZO DE SEGURIDAD NO ES UNA RESPUESTA VACÍA (6/10/2026). Opus 5.5
      // suma clasificadores (biología y «extraer el razonamiento») a los de
      // ciberseguridad de Opus 5: el rechazo llega como stop_reason 'refusal', sin
      // texto útil. Antes caía en las regeneraciones (que se rechazan igual y se
      // pagan) y en «Disculpe, no pude procesar su mensaje». Ahora es algo que el
      // bot no pudo contestar: se consulta en silencio con administración, como
      // todo lo que no sabe, y al cliente no se le dice nada.
      if (r.stop_reason === 'refusal') {
        // (la consulta la hace la red de respaldo, abajo, si el turno no terminó
        // derivado a una persona: revisión del 6/10/2026)
        rechazado = true;
        this.log.warn(`la IA rechazó el turno de ${telefono} (${(r as any).stop_details?.category ?? 'sin categoría'}): se consulta en silencio`);
        respuesta = '';
        break;
      }

      if (r.stop_reason === 'tool_use') {
        // ejecutar TODAS las herramientas pedidas y devolver los resultados juntos.
        // Si el modelo pide la MISMA herramienta con los MISMOS argumentos varias
        // veces en un turno (tool use paralelo degenerado), se ejecuta UNA sola
        // vez y se reusa el resultado: sin esto, un crear_pedido quintuplicado
        // creó 5 pedidos reales idénticos (visto en producción el 2026-07-21).
        messages.push({ role: 'assistant', content: r.content });
        // el texto que acompaña al pedido de herramienta también es parte de la respuesta.
        // (revisión del 21/10/2026) Cada uno pasa la barrera por separado, antes de juntarlos: «Es un
        // proveedor ofreciéndole mercadería a Jaqueline; lo registro.» junto a registrar_proveedor
        // salía delante de la respuesta (o, si la barrera lo veía, se caía la respuesta entera)
        for (const b of r.content) {
          if (b.type !== 'text' || !b.text.trim()) continue;
          const rt = this.recortarLoInterno(b.text.trim());
          if (rt.noContesta) noContestaEnElTurno = true;
          if (rt.texto) textosDelTurno.push(rt.texto);
          else this.log.warn(`texto interno junto a una herramienta para ${telefono}: no entra en la respuesta`);
        }
        const resultados: Anthropic.ToolResultBlockParam[] = [];
        const vistos = new Map<string, Anthropic.ToolResultBlockParam>();
        // LAS BÚSQUEDAS VAN EN PARALELO (1/10/2026: "tiene que responder en un
        // minuto"). Una foto con 33 productos tardaba 166 s: el modelo pedía las
        // 33 búsquedas de una, pero se ejecutaban una detrás de otra. Las que
        // solo LEEN arrancan juntas (de a 8); las que tienen efecto (pedido,
        // consulta, derivación) siguen de a una, en orden, como siempre.
        const adelantadas = new Map<string, Promise<Anthropic.ToolResultBlockParam>>();
        {
          const lecturas = (r.content as any[]).filter((b) => b.type === 'tool_use' && HERRAMIENTAS_DE_LECTURA.has(b.name));
          const unicas = new Map<string, any>();
          for (const b of lecturas) { const k = `${b.name}:${JSON.stringify(b.input)}`; if (!unicas.has(k)) unicas.set(k, b); }
          const cola = [...unicas.values()];
          const enCurso: Promise<void>[] = [];
          const lanzar = (b: any) => { const pr = this.ejecutarHerramienta(b, telefono, linea, ctxHerr); adelantadas.set(b.id, pr); return pr.then(() => undefined, () => undefined); };
          for (const b of cola) {
            if (enCurso.length >= 8) await Promise.race(enCurso);
            const p = lanzar(b);
            enCurso.push(p);
            p.then(() => enCurso.splice(enCurso.indexOf(p), 1));
          }
        }
        for (const block of r.content) {
          if (block.type !== 'tool_use') continue;
          herramientasDelTurno.add(block.name);
          const clave = `${block.name}:${JSON.stringify(block.input)}`;
          const previo = vistos.get(clave);
          // LO MISMO NO SE CONSULTA DOS VECES EN EL TURNO (23/9/2026): si el modelo
          // la vuelve a pedir en la vuelta siguiente, no se manda de nuevo a la
          // casa. Desde el 6/10/2026 una cosa DISTINTA sí (otro tema, hasta tres
          // por turno): al cliente ya no se le avisa nada, así que lo segundo que no
          // sabía quedaba sin consultar y sin respuesta.
          // 6/10/2026 (revisión): un tema vacío (temaDeConsulta vacía «el
          // estacionamiento del local» por «local») frenaba la segunda consulta y al
          // modelo se le decía «ya está consultado»: lo del estacionamiento no se
          // consultaba nunca. Ahora se compara también la consulta misma (mismaConsulta).
          if (block.name === 'consultar_interno' && respuestaFija.consultaPendiente) {
            const temaNuevo = temaDeConsulta((block.input as any)?.tema);
            const { nuevos, yaAbiertos } = temasDelTurno(respuestaFija);
            const delTurno = [...nuevos, ...yaAbiertos];
            const nueva = { consulta: String((block.input as any)?.consulta ?? ''), tema: temaNuevo };
            const yaEsta = delTurno.length >= 3
              || (!!temaNuevo && delTurno.some((t) => !!temaDeConsulta(t) && (temaDeConsulta(t).toLowerCase() === temaNuevo.toLowerCase() || mismoTema(t, temaNuevo))))
              || consultasDelTurno.some((c) => c.consulta.trim().toLowerCase() === nueva.consulta.trim().toLowerCase() || casiIgual(c.consulta, nueva.consulta) || mismaConsulta(nueva, c));
            if (yaEsta) {
              resultados.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify({ consultado: true, aviso: 'Eso ya está consultado en este turno. No consultes de nuevo: escribí ahora la respuesta al cliente SOLO con lo demás de su mensaje, sin mencionar nada de la consulta (ni que consultás, ni que no lo sabés, ni que le vas a confirmar). Si no hay nada más que contestar, no escribas nada.' }) });
              continue;
            }
          }
          if (previo) {
            this.log.warn(`Herramienta ${block.name} duplicada en el mismo turno: reuso el resultado`);
            resultados.push({ ...previo, tool_use_id: block.id });
            continue;
          }
          const res = await (adelantadas.get(block.id) ?? this.ejecutarHerramienta(block, telefono, linea, ctxHerr));
          vistos.set(clave, res);
          resultados.push(res);
          if (block.name === 'consultar_interno') consultasDelTurno.push({ consulta: String((block.input as any)?.consulta ?? ''), tema: temaDeConsulta((block.input as any)?.tema) });
        }
        messages.push({ role: 'user', content: resultados });
        // no_contestar aceptada (21/10/2026): el turno termina acá, sin pedirle más texto
        if (respuestaFija.silencio) break;
        // tras consultar_interno el modelo SIGUE una vuelta más para contestar lo
        // que sí sabe (23/9/2026); si insiste con herramientas, se corta ahí
        if (respuestaFija.operacion) break;
        if (respuestaFija.consultaPendiente) {
          vueltasTrasConsulta++;
          // el corte no tira lo que el modelo ya escribió en el turno (5/10/2026):
          // antes la respuesta quedaba vacía y al audio de Pablo, con nombre y
          // retiro, le llegó solo el acuse.
          // 6/10/2026 (Opus 5.5): lo que escribe ENTRE herramientas ahora vuelve
          // vacío, dentro del razonamiento, así que rescatarlo ya no alcanza. Si
          // insiste con herramientas, va una vuelta más con las mismas herramientas
          // y tool_choice none: no puede usarlas y tiene que escribir el mensaje.
          if (vueltasTrasConsulta > 1) {
            if (cerrarConTexto) { respuesta = textoRescatado(textosDelTurno); break; }
            cerrarConTexto = true;
          }
        }
        continue;
      }

      // CORTADA POR EL TOPE (6/10/2026): el razonamiento sale del mismo
      // presupuesto que la respuesta, y una respuesta cortada termina a mitad de
      // frase. No sale así: se toma como vacía y el cierre de abajo la vuelve a pedir.
      const cortada = r.stop_reason === 'max_tokens';
      if (cortada) this.log.warn(`respuesta cortada por el tope de tokens para ${telefono}: no sale a medias`);
      const final = cortada ? '' : r.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      // La respuesta es lo que el modelo dice en la ÚLTIMA vuelta: después de la
      // herramienta suele redactar el mensaje completo de nuevo (con lo de antes
      // incluido), y concatenar duplica todo. El texto pre-herramienta se rescata
      // SOLO si la última vuelta vino vacía o es un cierre muy corto que no se
      // sostiene solo ("Mientras tanto, puedo…" sin antecedente).
      // Revisión del 6/10/2026: el prompt ahora pide repetir al final lo que ya le
      // contestó, así que del texto de antes va solo lo que el final NO dice
      // (unirConLoDicho); si no, al cliente le llegaba lo mismo dos veces.
      // Y una respuesta CORTADA no sale con el anuncio de antes («Dale, ya te busco
      // las opciones.»): queda vacía y el cierre de abajo la vuelve a pedir.
      const previos = textosDelTurno.join('\n\n').trim();
      // con no_contestar en el turno (aceptada o rechazada), lo de antes no se rescata: era para
      // callar o para explicar por qué (revisión del 21/10/2026)
      const pidioCallar = herramientasDelTurno.has('no_contestar');
      if (cortada) {
        respuesta = '';
      } else if (final) {
        respuesta = pidioCallar ? final : unirConLoDicho(textosDelTurno, final);
      } else {
        // la vuelta obligada a escribir volvió vacía: lo que haya escrito antes, sin repetir
        respuesta = pidioCallar ? '' : cerrarConTexto ? textoRescatado(textosDelTurno) : previos;
      }
      break;
    }
    // ¿El cliente dijo algo más que lo que se consulta? (su nombre, el retiro,
    // cantidades, otra pregunta). Decide si un turno con consulta puede quedar en
    // silencio (6/10/2026). El texto del cliente va sin los marcadores entre corchetes.
    const textoDelCliente = texto.replace(/\[[^\]]*\]/g, ' ').trim();
    const traeMasQueLoConsultado = textoDelCliente.split(/\s+/).filter(Boolean).length > 10
      || !!dto.deAudio
      || preguntasDelCliente >= 2
      || cantidadesPedidas(textoDelCliente).length > 0
      || /\b(?:a nombre de|me llamo|mi nombre es)\b/i.test(textoDelCliente) || /\b[Ss]oy [A-ZÁÉÍÓÚÑ][a-záéíóúñ]+/.test(textoDelCliente)
      || /\b(?:retir\w*|(?:paso|pasar|pasamos|pasan|voy|vamos) a buscar|buscarl[oa]s?|env[ií](?:o|os|a|ar|alo|amelo|en)\b|domicilio|direcci[oó]n|delivery)/i.test(textoDelCliente);
    const conArchivo = !!(imagenDelTurno || documentoDelTurno);
    // LO INTERNO SE RECORTA APENAS ESCRIBE (21/10/2026). Antes la barrera estaba al final, solo en
    // los turnos sin consulta, y si no reconocía la explicación salía «Disculpe, ¿me repite su
    // consulta?» (4 veces del 18 al 21/10: a un «Bueno, gracias!!», a dos proveedores y a la
    // clienta del lote 112). Ahora: si el modelo explica que no contesta, o todo lo que escribió
    // era cocina interna, es que para el cliente no escribió nada; lo que sigue lo deciden las
    // reglas de silencio.ts (para la casa, un cierre, o pedirle la respuesta otra vez).
    let decidioNoContestar = noContestaEnElTurno;
    if (respuestaFija.silencio) respuesta = '';
    else if (respuesta && !respuestaFija.texto) {
      const r = this.recortarLoInterno(respuesta);
      if (r.texto !== respuesta.trim()) this.log.warn(`texto interno en la respuesta para ${telefono}: se recorta${r.noContesta ? ' (explicó que no contesta)' : r.texto ? '' : ' (era una narración: no queda nada para el cliente)'}`);
      respuesta = r.texto;
      decidioNoContestar = r.noContesta || noContestaEnElTurno;
    }
    // lo último del bot espera un sí: una pregunta, la lista del pedido o un ofrecimiento (21/10/2026)
    const botEsperaRespuesta = botDejoPregunta || botOfrecio;
    // las señales de que el mensaje es para alguien de la casa (silencio.ts). Una nota_interna ya
    // no alcanza: el modelo la deja también con clientes (revisión del 21/10/2026, lote 112)
    const senalesDeLaCasa = () => ({
      esProveedor: esProveedor || herramientasDelTurno.has('registrar_proveedor'),
      siguePersona,
      conArchivo,
      // lo que espera un sí es lo del bot; la pregunta de una persona del equipo la contesta ella (3/12/2026)
      botDejoPregunta: pendienteDelBot.some((m) => dejaPregunta(m) || botOfrecioAlgo(m)),
    });
    // LO QUE SE LE PIDIÓ CALLAR NO SE FUERZA (6/10/2026, revisión). El estado de
    // la charla le dice al modelo que, si el cliente pregunta solo por una consulta
    // ya abierta, no escriba nada; y derivar_pago, que ante un pago en manos de
    // administración no diga nada (el sistema contesta «Recibido.»). Cuando
    // obedecía, el cierre de abajo lo obligaba a escribir («Si algo no lo pudiste
    // resolver, decilo con claridad y qué sigue») y, si volvía vacío, salía
    // «Disculpá, no pude procesar su mensaje»: justo el anuncio o el absurdo que la
    // consulta silenciosa prohíbe. Ahora: sin texto ni herramientas y con una
    // consulta abierta que el cliente nombra (o sin nada propio), es esa consulta
    // (va al armado silencioso); con un pago en manos de administración, la
    // respuesta queda vacía y el armado final pone «Recibido.».
    // la consulta abierta sobre la que vuelve el cliente (para la insistencia, abajo)
    let consultaNombrada: any = null;
    if (!respuesta && !decidioNoContestar && !respuestaFija.silencio && !respuestaFija.consultaPendiente && !respuestaFija.operacion && !respuestaFija.pagoEnAdministracion && consultasAbiertas.length) {
      // sin herramientas ni nada más en el mensaje («¿Saben algo?») también es la
      // abierta; si pide una persona o reclama plata, no: eso lo derivan las guardas
      const nombrada = consultaAbiertaQueNombra({ textoCliente: textoDelCliente, conArchivo, prometio: true }, consultasAbiertas)
        ?? (herramientasDelTurno.size === 0 && !traeMasQueLoConsultado && !conArchivo && !RE_PIDE_HUMANO.test(texto) && !RE_RECLAMO_PLATA.test(texto) ? consultasAbiertas[0] : null);
      if (nombrada) {
        consultaNombrada = nombrada;
        this.log.log(`el modelo no escribió nada sobre la consulta abierta ${nombrada.id} de ${telefono}: es esa consulta, sin forzar texto`);
        respuestaFija.consultaPendiente = true;
        anotarTemaDeConsulta(respuestaFija, { yaEstaba: true, tema: temaDeConsulta(nombrada.tema) });
      }
    }
    const calloPorPago = !respuesta && !!respuestaFija.pagoEnAdministracion;
    // las guardas no corren en un turno con consulta ni con una operación (abajo se mira qué quedó sin control)
    const guardasCorrieron = !respuestaFija.consultaPendiente && !respuestaFija.operacion;
    if (guardasCorrieron) {
    // (un rechazo de seguridad no se vuelve a pedir: se rechaza igual y se paga; va
    // a la consulta silenciosa de la red de respaldo, 6/10/2026)
    // (si ya hay un texto fijo de herramienta, ese gana: no se paga otra vuelta, 10/10/2026)
    // UNA RESPUESTA VACÍA NO ES «NO SÉ» (21/10/2026). Del 15 al 21/10, 58 turnos vacíos se
    // tomaron como algo que el bot no sabía: consulta a administración con el texto crudo
    // (65 consultas sin tema en la semana, 2 contestadas) y nada al cliente. Eran, sobre todo,
    // mensajes para Jaqueline (62 de 108) y cierres («Ok, graciasN», «Nos vemos☺️»: 15).
    // Ahora, primero las reglas: si es para la casa o un cierre, silencio sin consulta y sin
    // otra vuelta; si no, UNA vuelta más pidiéndole la respuesta al cliente; y solo si sigue
    // vacía y el cliente espera algo (esperaRespuesta), la consulta silenciosa de siempre.
    if (!respuesta && !calloPorPago && !rechazado && !respuestaFija.texto && !respuestaFija.silencio && tipoLinea === 'pedidos') {
      const motivo = silencioPorReglas(textoDelCliente, { ...senalesDeLaCasa(), decidioNoContestar });
      if (motivo) {
        respuestaFija.silencio = { motivo, porReglas: true };
        this.log.log(`silencio por reglas (${motivo}) para ${telefono}: el modelo no escribió nada para el cliente y no se le pide otra vuelta`);
      }
    }
    if (!respuesta && !calloPorPago && !rechazado && !respuestaFija.texto && !respuestaFija.silencio) {
      // Ronda 9: "Disculpe, no pude procesar su mensaje" a "¿qué pedidos tengo?" —
      // el loop terminó sin texto (tope de vueltas o el modelo se quedó en
      // herramientas). Una vuelta más sin herramientas para que conteste con lo
      // que ya juntó.
      try {
        // 6/10/2026 (revisión): sin «decilo con claridad y qué sigue», que pedía
        // justamente el anuncio; lo que no sabe va con la frase fija que consulta en silencio
        // 21/10/2026: si había decidido no contestar y las reglas dicen que es un cliente, se lo dice
        messages.push({ role: 'user', content: `[nota interna: ${decidioNoContestar ? 'este mensaje es de un cliente que espera respuesta: aunque le hable por su nombre a alguien de la casa, lo atendés vos (si saluda a una persona, aclarás una sola vez que atiende Emilia). ' : ''}ya no hay más herramientas disponibles en este turno. Con la información que tenés (resultados anteriores e historial), contestale al cliente ahora, en texto, de forma completa y concreta. Si un dato no lo tenés, escribí en su línea solo «No tengo ese dato.» (el sistema lo consulta con administración y esa frase no le llega al cliente). Nunca digas que lo consultás, que lo confirma alguien ni que le vas a avisar.]` });
        const tFin = await this.regenerar(system, messages, tools, sumarUso);
        if (tFin) respuesta = tFin;
      } catch (e: any) { this.log.warn(`cierre sin herramientas falló: ${e?.message ?? e}`); }
    }
    // SIGUE VACÍA: SE CONSULTA EN SILENCIO (10/10/2026), si el cliente espera algo (21/10/2026,
    // esperaRespuesta en la red de respaldo). Antes salía «Disculpe, no pude procesar su
    // mensaje. ¿Me lo repite?», que no contestaba nada y no le avisaba a nadie.
    if (!respuesta && !calloPorPago && !rechazado && !respuestaFija.texto && !respuestaFija.silencio) {
      this.log.warn(`el modelo no escribió nada para ${telefono} tras la vuelta sin herramientas: se consulta en silencio si el cliente espera algo`);
      sinRespuesta = true;
    }

    // (10/10/2026, «basta de capas viejas»: se sacaron las guardas que le pedían reescribir
    // al modelo y aplastaban las listas o frenaban el «sí»: G1 «repitió textual», G2 «total
    // prometido», G5-bis «oraciones repetidas», G6 «promesa de plazo», G5 «promesa sin
    // respaldo» (sus frases las toma la consulta silenciosa: mencionaConsulta), A «pedido
    // confirmado sin código» (queda una sola revisión al final, sin reescribir), el
    // «Registrado:» del arranque, el aviso de edad y las frases-marca una vez por charla, y
    // el verificador de preguntas con Haiku.)

    // (10/10/2026: se sacaron la primera pasada de envioSinCargo, que ponía el $70.000
    // antes del control de importes y abría consultas falsas (queda una sola, al final),
    // y el borrado del cierre comercial después de «no lo tengo», que se llevaba la
    // alternativa y el «¿Con eso cerramos?».)

    // Última barrera: nada de cocina interna le llega al cliente. Se quitan
    // líneas entre corchetes y, si aun así hay marcas internas, se recorta desde
    // la última aparición de "Reformulo…:" / ":" o se cae al mensaje anterior.
    // (21/10/2026: el recorte es el mismo de arriba, recortarLoInterno, y nunca termina en
    // «Disculpe, ¿me repite su consulta?»: si no queda nada para el cliente, deciden las reglas)
    if (respuesta) {
      const r = this.recortarLoInterno(respuesta);
      if (r.texto !== respuesta.trim()) this.log.warn(`texto interno en la respuesta final para ${telefono}: se recorta`);
      respuesta = r.texto;
      if (!respuesta) {
        const motivo = tipoLinea === 'pedidos' ? silencioPorReglas(textoDelCliente, { ...senalesDeLaCasa(), decidioNoContestar: r.noContesta }) : null;
        if (motivo) respuestaFija.silencio = { motivo, porReglas: true };
        else sinRespuesta = true;
      }
    }

    // C (ronda 11): la derivación no puede depender del criterio del modelo — en
    // 5 de 8 charlas no derivó cuando correspondía. Si el cliente pide hablar con
    // alguien o reclama plata/faltante/factura y el turno no derivó, se deriva acá.
    // (10/10/2026) «¿con quién hablo?» pregunta quién atiende, no pide una persona: lo
    // contesta el modelo («Soy Emilia…») y el bot no se apaga. Siguen derivando «con quién
    // puedo hablar», «quiero hablar con…», «pasame con…».
    const pideHumano = RE_PIDE_HUMANO.test(texto.replace(/con qui[eé]n hablo\b/gi, ' '));
    // PREGUNTAR NO ES RECLAMAR (6/10/2026, revisión). «¿Me pueden hacer factura A
    // a nombre de mi empresa?» o «¿Puedo pagar por transferencia?» nombran la
    // palabra pero no son un reclamo de plata: iban al circuito de pagos, el «No
    // tengo ese dato.» del modelo se borraba sin consultar nada, y un «Sí, hacemos
    // factura A» de administración le llegaba al cliente como «Recibimos tu pago».
    // Esas preguntas las contesta el modelo (o las consulta en silencio).
    const PREGUNTA_DE_MEDIO = /\b(?:hacen|hac[eé]s|emiten|emit[ií]s|dan|entregan|aceptan|acept[aá]s|toman|reciben|tienen|trabajan\s+con|puedo\s+(?:pagar|abonar)|se\s+puede\s+(?:pagar|abonar)|(?:pagar|pago|abonar|abono)\s+(?:con|por|en)|(?:me\s+)?(?:pueden|pod[eé]s|podr[ií]an|podr[ií]as)\s+(?:hacer|emitir|dar|mandar|enviar))\b[^.?!\n]{0,40}\b(?:factura\w*|transferencia)\b/gi;
    // «transferencia» sola tampoco es un reclamo (10/10/2026): «hago la transferencia» abría
    // un pago en administración y su «ok» le llegaba al cliente como «Recibimos tu pago» sin
    // haber pagado. Las transferencias las deriva el modelo con derivar_pago (prompt, paso 6).
    const sinPreguntasDeMedio = texto.replace(PREGUNTA_DE_MEDIO, ' ').replace(/\btransferencias?\b/gi, ' ');
    const reclamaPlata = RE_RECLAMO_PLATA.test(sinPreguntasDeMedio);
    // la factura sola, en la línea de clientes, no es plata: es un pedido a
    // administración y su respuesta tiene que llegarle al cliente (por las
    // consultas; en el circuito de pagos un «listo» salía como «Recibimos tu pago»)
    const soloFactura = tipoLinea === 'pedidos' && reclamaPlata && !RE_RECLAMO_PLATA.test(sinPreguntasDeMedio.replace(/\bfactura\w*/gi, ' '));
    const yaDerivo = herramientasDelTurno.has('derivar_a_humano') || herramientasDelTurno.has('derivar_pago');
    // basta con que el mensaje sea de plata: un proveedor reclamando una factura
    // no dice "vergüenza" ni "faltante", y en la ronda 12 se fue sin escalar
    // (10/10/2026, revisión de la tanda 1) Un reclamo de plata va por la consulta silenciosa,
    // como la factura, y no por el circuito de pagos: ese circuito termina en «Recibimos tu
    // pago», y un «Listo, ya se la devolvimos» de administración le llegaba así al cliente que
    // reclamaba una devolución. La respuesta del área le llega como «Sobre tu reclamo: …».
    if (!yaDerivo && reclamaPlata && !pideHumano && !respuestaFija.consultaPendiente) {
      try {
        const c = await this.consultarInterno(linea, telefono, 'administracion', soloFactura ? `El cliente pide por una factura: «${texto.slice(0, 400)}»` : `El cliente reclama por plata: «${texto.slice(0, 400)}»`, '', dto.archivoUrl, soloFactura ? 'la factura' : 'tu reclamo');
        if (c?.consultado) { respuestaFija.consultaPendiente = true; anotarTemaDeConsulta(respuestaFija, c); }
        this.log.log(`${soloFactura ? 'pedido de factura' : 'reclamo de plata'} de ${telefono}: consultado en silencio a administración`);
      } catch (e: any) { this.log.warn(`consulta por ${soloFactura ? 'la factura' : 'el reclamo'} de ${telefono} falló: ${e?.message ?? e}`); }
    } else if (!yaDerivo && pideHumano) {
      try {
        const motivo = `El cliente pide hablar con una persona: "${texto.slice(0, 200)}"`;
        await this.derivarAHumano(linea, telefono, motivo, false);
        // LA FRASE FIJA, SIN REESCRIBIR (10/10/2026). Antes, con borrador, se le pedía al
        // modelo reescribir «sabiendo que la derivación ya está hecha» (y que dijera que era
        // el asistente automático); sin borrador, tras un rechazo, iba la frase fija. Ahora
        // va siempre la frase fija: la persona que toma la charla ve el resto en RESPONDE.
        respuesta = TEXTO.DERIVACION_PEDIDA;
        respuestaFija.derivada = true;
        this.log.log(`derivación automática para ${telefono}: pidió humano`);
      } catch (e: any) { this.log.warn(`derivación automática falló: ${e?.message ?? e}`); }
    }

    // (10/10/2026, «basta de capas viejas»: se sacaron más guardas que reescribían o
    // recortaban lo que escribió el modelo: el superlativo sin búsqueda, «¿sos cliente o
    // proveedor?», la reescritura y el borrado de «no puedo ver/escuchar» (queda un solo
    // candado, al final), «no soy Jaqueline» una vez por charla, la presentación de robot,
    // el código de pedido al proveedor (lo dice el prompt), «tres o más preguntas», «no sé
    // si llega el envío» (sus frases las toma la consulta silenciosa: NO_SABE en
    // prolijo.ts), las respuestas acotadas y «nada de más / ofrece otros». Juntaban la
    // lista en un párrafo, cortaban precios en el punto de los miles o borraban la
    // alternativa que el prompt pide ofrecer.)

    // Disputa de precio o cantidad ("son 18 botellas de $1.950 c/u", "está mal
    // la cuenta"): el bot no discute. La primera vez vuelve a verificar lo que el
    // cliente tiene razón (precio por unidad, cantidad en unidades); si ya
    // discutió una vez, lo consulta adentro (y desde el 6/10/2026 no se lo dice).
    const RE_DISPUTA = /\b(mal la cuenta|la cuenta est[aá] mal|est[aá] mal|te cargaron mal|sacando mal|mal las cuentas|c\/u|cada una|cada uno|por unidad|no es (?:el|por) pack|son \d+ (?:botellas|unidades|latas|paquetes))\b/i;
    const RE_REAFIRMA = /\b(verificado|est[aá] correcto|es correcto|corresponde al pack|no est[aá] mal|no est[aá] mal cargado|ya verificado|el total .{0,30} est[aá] (?:bien|correcto))\b/i;
    if (RE_DISPUTA.test(texto) && RE_REAFIRMA.test(respuesta) && vueltasReintento < 3) {
      const yaDiscutio = dichoPorElBot.some((t) => RE_REAFIRMA.test(t));
      this.log.warn(`disputa de precio/cantidad para ${telefono} (${yaDiscutio ? 'segunda' : 'primera'} vez): no se discute`);
      // LA SEGUNDA VEZ, LA CONSULTA LA HACE EL CÓDIGO (5/10/2026, revisión): la
      // nota le pedía al modelo llamar consultar_interno y decir «Lo verifico con
      // el local y le confirmo por acá.», pero esta vuelta va SIN herramientas y
      // «lo verifico con…» está prohibido (1/10/2026). Salía una consulta de
      // respaldo sin tema. Ahora se registra acá, con tema, a administración, y
      // al cliente no se le dice nada de eso (consulta silenciosa, 6/10/2026): la
      // respuesta del área le llega como «Sobre el precio: …».
      let disputaConsultada = false;
      if (yaDiscutio) {
        try {
          const c = await this.consultarInterno(linea, telefono, 'administracion', `El cliente discute el precio o la cantidad otra vez: «${texto.slice(0, 400)}». Lo último que le dijimos: «${String(ultimoDelBot).slice(0, 300)}».`, '', dto.archivoUrl, 'el precio');
          if (c?.consultado) { respuestaFija.consultaPendiente = true; anotarTemaDeConsulta(respuestaFija, c); disputaConsultada = true; }
        } catch (e: any) { this.log.warn(`consulta por la disputa de ${telefono} falló: ${e?.message ?? e}`); }
      }
      messages.push({ role: 'assistant', content: respuesta });
      messages.push({ role: 'user', content: yaDiscutio
        ? `[nota interna: el cliente ya discutió el precio o la cantidad más de una vez. No vuelvas a decirle que está correcto ni discutas. ${disputaConsultada ? 'La revisión ya quedó en manos de administración: al cliente no le digas nada de eso (ni que lo revisan, ni que le van a confirmar). Contestá solo lo demás que haya preguntado; si no preguntó otra cosa, no escribas nada.' : 'Contestá solo lo demás que haya preguntado, sin decirle que lo revisan ni prometer nada.'}]`
        // (10/10/2026, revisión de la tanda 1: pedía «el total nuevo en dos líneas» y «en una línea»;
        // chocaba con el paso 1b del prompt, nunca un total sin su lista, y se perdía la pregunta de cierre)
        : '[nota interna: el cliente discute el precio o la cantidad. Verificá la presentación real con unidadesPorVenta; no asumas que todos los artículos se venden sueltos ni que un x6 en el nombre define el precio. Si es su pedido, llamá preparar_pedido con la cantidad de UNIDADES que dijo el cliente (si dijo 18 botellas, son 18) y devolvé su resumen tal cual; si es una pregunta de precio, cotizar_pedido. Sin justificar lo anterior.]' });
      // la primera vez la nota pide volver a cotizar: la vuelta puede usar
      // herramientas (iba sin ellas y cotizar_pedido no se podía llamar, 6/10/2026)
      const t18 = yaDiscutio
        ? await this.regenerar(system, messages, tools, sumarUso)
        : (await this.regenerarConHerramientas(system, tools, messages, sumarUso, ejecutarEnElTurno)).texto;
      // con la revisión registrada, lo que reafirmaba el precio no sale aunque la vuelta venga vacía
      if (t18 || disputaConsultada) respuesta = t18 ?? '';
      vueltasReintento++;
    }

    // NINGÚN IMPORTE INVENTADO. Cada "$N" de la respuesta tiene que existir en lo
    // que devolvieron las herramientas en este turno, en lo que ya dijo el bot
    // (que salió de herramientas anteriores) o en lo que escribió el cliente.
    // Si el modelo hace una cuenta por su cuenta, el número no está en ningún
    // lado y la respuesta se regenera. Así "no puede calcular mal": no calcula.
    const normImporte = (t: string) => [...t.matchAll(/\$\s?(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,2})?/g)].map((m) => m[1].replace(/[.\s]/g, ''));
    const permitidos = new Set<string>();
    // las herramientas devuelven importes formateados ("$35.100") y crudos
    // (35100): se aceptan las dos formas, sin puntos de miles
    for (const salida of salidasDelTurno) for (const m of salida.matchAll(/\d{1,3}(?:\.\d{3})+|\d{2,}/g)) permitidos.add(m[0].replace(/\./g, ''));
    for (const t of dichoPorElBot) for (const n of normImporte(String(t))) permitidos.add(n);
    for (const n of normImporte(texto)) permitidos.add(n);
    // los importes de la información vigente de la casa (evento/campaña) son
    // oficiales: el precio de la entrada no sale de cotizar_pedido
    for (const m of infoVigente.matchAll(/\d{1,3}(?:\.\d{3})+|\d{2,}/g)) permitidos.add(m[0].replace(/\./g, ''));
    // (el mínimo del envío sin cargo es un dato de la casa en la oración del envío: sinElMinimo, C9)
    const importes = normImporte(sinElMinimo(respuesta));
    const inventados = importes.filter((n) => !permitidos.has(n));
    if (inventados.length && salidasDelTurno.length && vueltasReintento < 3) {
      this.log.warn(`importes sin origen para ${telefono}: ${inventados.join(', ')} → regenero`);
      messages.push({ role: 'assistant', content: respuesta });
      messages.push({ role: 'user', content: `[nota interna: escribiste importes que el sistema no produjo (${inventados.map((n) => '$' + n).join(', ')}). No hagas cuentas: usá exactamente los precios, subtotales y totales que devolvieron las herramientas. Si es el total de su pedido, preparar_pedido (y su resumen tal cual); si es una pregunta de precio, cotizar_pedido.]` });
      // la nota le pide volver a llamar a cotizar_pedido si necesita un total: la
      // vuelta puede usar herramientas (iba sin ellas, 6/10/2026)
      const t19 = (await this.regenerarConHerramientas(system, tools, messages, sumarUso, ejecutarEnElTurno)).texto;
      if (t19) respuesta = t19;
      vueltasReintento++;
    }

    // Ningún otro número de teléfono se le da al cliente: los temas internos se
    // resuelven adentro. Si el modelo igual lo escribe, la oración se saca. Antes
    // se reemplazaba por «Administración te responde por este mismo chat.», una
    // promesa; desde el 6/10/2026 lo que mandaba a preguntar afuera se consulta en
    // silencio (red de respaldo, abajo) y al cliente no se le anuncia.
    // (10/10/2026, revisión de la tanda 1) renglón por renglón: los renglones «• » no terminan en
    // punto, y cortar por oraciones se llevaba la lista entera de arriba junto con el teléfono
    // (21/10/2026) salvo los que da la casa misma: el contacto de Fruit (regla del 12/10, en el
    // prompt) o un teléfono de la información vigente. El 17/10 «¿Tendrás el contacto de odb
    // fruit?» quedó sin respuesta: el candado borró la oración y se consultó en silencio.
    const telefonosPermitidos = telefonosDeLaCasa(SYSTEM_PEDIDOS, infoVigente);
    if (traeOtroTelefono(respuesta, telefonosPermitidos)) {
      respuesta = sinOraciones(respuesta, (o) => traeOtroTelefono(o, telefonosPermitidos));
      consultarEnSilencio = true;
      this.log.warn(`el bot dio un teléfono al cliente (${telefono}): oración sacada, se consulta en silencio`);
    }

    // (10/10/2026: se sacó el «Lamento el inconveniente.» antepuesto ante un reclamo: duplicaba
    // el saludo y saltaba con «me faltan 2 hielos».)

    if (respuestaFija.texto) respuesta = respuestaFija.texto;

    // (10/10/2026: el saludo del primer mensaje ya no se pisa en código (dejaba «D.B.» en vez
    // de «O.D.B.» y lo pegaba al primer renglón de la placa): lo pone el modelo con la hora de
    // los metadatos. saludarConBienvenida queda para los textos fijos del «hola» tardío y la
    // respuesta del área.)

    // solo cuando hay listado o importes: no toca una respuesta corta
    if (/•|^\s*[-–—]\s/m.test(respuesta) || (respuesta.match(/\$/g) ?? []).length >= 2) {
      const antes = respuesta;
      respuesta = emprolijarListado(respuesta);
      if (antes !== respuesta) this.log.log(`listado formateado para ${telefono}`);
    }

    // (10/10/2026: se sacaron el voseo y «Saint Thomas» corregidos en código, que cambiaban
    // nombres de productos («Vino Capo») y pegaban renglones (lo dice el prompt), y la
    // reescritura de «foto: no describas», que salía sin saludo y sin viñetas.)

    }

    // EL MISMO MENSAJE DOS VECES NO SALE (10/10/2026, decisión de Leandro: de las ocho capas de
    // repetición queda una y angosta). Si lo que escribió el modelo dice, palabra por palabra
    // (sin tildes, mayúsculas ni puntuación), lo mismo que el último mensaje del bot, no se
    // manda y se consulta en silencio con administración, como lo que el bot no sabe. No se
    // reescribe ni se toca una lista: una lista actualizada con un renglón distinto sale.
    // (Antes «nunca el mismo mensaje dos veces» reescribía con el 85 % de las palabras en
    // común: achicaba la lista actualizada o le pasaba la charla a una persona en plena venta.)
    // (10/10/2026, revisión de la tanda 1) Un acuse repetido («Dale, mandalo por acá.», sin
    // pregunta, lista ni números) a un cliente que no preguntó nada solo no sale: no es algo que
    // el bot no sepa, y la consulta falsa ensuciaba el canal del cobro.
    if (respuesta && !respuestaFija.texto && !respuestaFija.operacion && !respuestaFija.derivada && ultimosDelBot[0] && mismasPalabras(respuesta, ultimosDelBot[0])) {
      this.log.warn(`el modelo escribió para ${telefono} lo mismo que el mensaje anterior: no sale, se consulta en silencio`);
      respuesta = '';
      sinRespuesta = preguntasDelCliente > 0 || /[?•\d]/.test(ultimosDelBot[0]);
    }
    // CONFIRMADO ES CONFIRMADO (Leandro, 5/12/2026: «no tiene que volver a repetirle»): repetir que
    // el pedido ya confirmado está confirmado no sale; es un cierre, no algo que el bot no sepa
    if (respuesta && !respuestaFija.texto && !respuestaFija.operacion && !respuestaFija.derivada && repiteLaConfirmacion(respuesta, historial)) {
      this.log.warn(`el modelo le iba a repetir a ${telefono} que su pedido está confirmado: no sale`);
      respuesta = '';
      respuestaFija.silencio = { motivo: 'cierre', porReglas: true };
    }

    // Última validación, DESPUÉS de todas las reformulaciones: sólo importes
    // devueltos por herramientas, nunca números escritos por el cliente.
    const hechos = new Set<number>(Array.isArray(conv?.importes_verificados) ? conv.importes_verificados.filter((n: any) => Number.isInteger(n)) : []);
    // (se vuelve a llamar si la reescritura del turno con consulta usa herramientas)
    const sumarHechos = () => {
      for (const raw of salidasDelTurno) {
        try { for (const n of importesDeHerramienta(JSON.parse(raw))) hechos.add(n); } catch { /* error de herramienta sin datos */ }
      }
    };
    sumarHechos();
    for (const n of importesDelTexto(infoVigente)) hechos.add(n);
    // el mínimo del envío sin cargo es un dato de la casa en la oración del envío (C9): «desde
    // $70.000» no abre una consulta falsa, y un precio inventado de $70.000 no pasa (sinElMinimo)
    const conImporteSinFuente = (t: string) => importesDelTexto(sinElMinimo(t)).some((n) => !hechos.has(n));
    // SOLO SE SACA LO QUE TRAE EL IMPORTE SIN FUENTE (6/10/2026, revisión): antes se
    // tiraba la reescritura entera, con lo útil adentro, y el turno quedaba en
    // silencio aunque el cliente hubiera pedido otras cosas («Me llevo 3 Fernet…
    // ¿vienen en caja?»). Un renglón de la lista con un importe sin fuente se va
    // entero; en la prosa, la oración.
    const sinImportesSinFuente = (t: string | null | undefined): string => {
      const x = String(t ?? '');
      if (!conImporteSinFuente(x)) return x;
      this.log.warn(`importes sin fuente en la respuesta a ${telefono}: se sacan esas oraciones`);
      return x.split('\n').flatMap((linea) => {
        if (!conImporteSinFuente(linea)) return [linea];
        if (/^\s*•/.test(linea)) return [];
        const queda = linea.split(/(?<=[.!?])\s+/).filter((o) => !conImporteSinFuente(o)).join(' ').trim();
        return queda ? [queda] : [];
      }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    };
    // «Lamento el inconveniente.» solo (con el saludo, si es el primer mensaje): no contesta nada
    const soloDisculpa = (t: string) => /lamento el inconveniente/i.test(t) && esSoloSaludo(t.replace(/lamento el inconveniente\.?/i, ''));

    // LA CONSULTA SILENCIOSA (Leandro, 6/10/2026: «Si no sabe algo, lo consulta
    // directamente con la administración, pero no se lo avisa al cliente que lo
    // está consultando»). En un turno con consulta, al cliente le va SOLO lo que
    // el bot sabe: lo que escribió el modelo sin promesas ni menciones de la
    // consulta. Si no queda nada y el cliente dijo algo más que lo consultado
    // (el audio de Pablo: nombre, retiro y la caja), UNA reescritura sin
    // herramientas y con razonamiento para contestar eso. Si el cliente preguntó
    // solo lo que no se sabe, no se le manda nada: la respuesta le llega cuando
    // conteste el área (llevarRespuestaDeConsulta) y esa es la respuesta final.
    // Esto reemplaza el aviso «Lo de <tema> te lo confirmo por acá.» del 5/10.
    // lo que sirve para el cliente: sin promesas ni menciones, que no sea solo el
    // saludo ni el mensaje anterior otra vez (nunca el mismo mensaje dos veces)
    const loQueSirve = (t: string | null | undefined): string => {
      const u = sinPromesas(t);
      // el saludo solo no contesta nada (esSoloSaludo: revisión del 6/10/2026)
      if (!u || esSoloSaludo(u)) return '';
      // (10/10/2026, revisión de la tanda 1) idéntico, como F9, y no el 85 % de las palabras: la lista
      // actualizada donde solo cambió una cantidad no salía, ni con su total nuevo
      if (ultimosDelBot[0] && mismasPalabras(u, ultimosDelBot[0])) { this.log.warn(`turno con consulta: lo que quedaba repetía el mensaje anterior a ${telefono}`); return ''; }
      return u;
    };
    const armarConConsulta = async (borrador: string): Promise<string> => {
      const { nuevos, yaAbiertos } = temasDelTurno(respuestaFija);
      // el borrador también: en un turno con consulta no corren las guardas, y un
      // importe inventado pasaba tal cual (6/10/2026, revisión)
      let util = loQueSirve(sinImportesSinFuente(borrador));
      // la disculpa sola no contesta nada si no hay un pago que acusar («Recibido.»)
      if (util && !respuestaFija.pagoEnAdministracion && soloDisculpa(util)) util = '';
      // (tras un rechazo de seguridad no se reescribe: se rechazaría igual, 6/10/2026; tampoco
      // si el modelo no escribió nada o repitió el mensaje anterior: ya lo intentó, 10/10/2026)
      if (!util && traeMasQueLoConsultado && !rechazado && !sinRespuesta) {
        // diagnóstico: qué escribió el modelo en el turno (lo del 14 de Pablo no se pudo ver)
        this.log.warn(`turno con consulta sin texto útil del modelo para ${telefono}; textos del turno: «${textosDelTurno.join(' | ').slice(0, 300)}»`);
        const temas = [...new Set([...nuevos, ...yaAbiertos].map(temaDeConsulta).filter(Boolean))];
        try {
          // LA REESCRITURA PUEDE BUSCAR Y COTIZAR (6/10/2026, revisión). Sin
          // herramientas no podía cotizar: cualquier total que armaba quedaba sin
          // fuente, se descartaba y al cliente no le llegaba nada de su pedido. Solo
          // las de lectura, cotizar_pedido y preparar_pedido: nada que consulte,
          // derive o cree un pedido. Razonamiento encendido, como siempre.
          // 6/10/2026 (Opus 5.5): el modelo ve la lista COMPLETA de herramientas, la
          // misma del bucle. Achicarla a mitad del turno invalida el razonamiento ya
          // guardado (400 en las cuentas nuevas, que el catch se tragaba) y obliga a
          // escribir el prompt entero en la caché. La restricción la pone el código:
          // lo que no está permitido no se ejecuta y contesta «no disponible», y no
          // cuenta como usado (un derivar_a_humano frenado no es una derivación).
          messages.push({ role: 'user', content: `[nota interna: lo que no sabías${temas.length ? ` (${temas.join(', ')})` : ''} ya quedó consultado con administración y la respuesta le llega al cliente cuando la den. Al cliente NO le menciones nada de eso: ni que consultás, ni que no lo sabés, ni que le vas a confirmar o avisar, ni que está pendiente. Escribí ahora la respuesta SOLO a lo demás de su mensaje (nombre, retiro, cantidades, precios). Si necesitás un precio o un total, buscalo o cotizalo con las herramientas (en esta vuelta solo podés buscar, cotizar o preparar el pedido); nunca hagas cuentas. Si no hay nada más que contestar, no escribas nada.]` });
          const permitida = (nombre: string) => HERRAMIENTAS_DE_LECTURA.has(nombre) || nombre === 'cotizar_pedido' || nombre === 'preparar_pedido';
          const rA = await this.claude.messages.create(this.pedidoBot(system, tools, messages));
          sumarUso(rA.usage);
          let otra: string | null;
          if (rA.stop_reason === 'tool_use') {
            messages.push({ role: 'assistant', content: rA.content });
            const resA: Anthropic.ToolResultBlockParam[] = [];
            for (const b of rA.content) {
              if (b.type !== 'tool_use') continue;
              resA.push(permitida(b.name)
                ? await ejecutarEnElTurno(b)
                : { type: 'tool_result', tool_use_id: b.id, content: NO_DISPONIBLE, is_error: true });
            }
            messages.push({ role: 'user', content: resA });
            sumarHechos();
            // preparar_pedido armó el resumen: ese es el mensaje (como en cualquier turno)
            if (respuestaFija.operacion && respuestaFija.texto) return respuestaFija.texto;
            otra = await this.regenerar(system, messages, tools, sumarUso);
          } else if (rA.stop_reason === 'refusal' || rA.stop_reason === 'max_tokens') {
            otra = null;
          } else {
            const t = this.textoFinal(rA);
            otra = t && !this.tieneMeta(t) ? t : null;
          }
          util = loQueSirve(sinImportesSinFuente(otra));
          if (util && !respuestaFija.pagoEnAdministracion && soloDisculpa(util)) util = '';
        } catch (e: any) { this.log.warn(`reescritura tras la consulta falló: ${e?.message ?? e}`); }
      }
      if (!util) {
        this.log.log(`consulta silenciosa para ${telefono}: al cliente no le sale nada en este turno; la respuesta le llega cuando conteste el área`);
        return '';
      }
      // (el saludo del primer mensaje ya no se agrega en código: lo pone el modelo, 10/10/2026)
      return util;
    };

    // EL PEDIDO QUE NO SE PUDO CARGAR SALE A ADMINISTRACIÓN (3/10/2026). Se decide
    // por los hechos (prometioAvisoDePedido, crear_pedido en el turno) y por lo que
    // escribió el bot ANTES de las limpiezas: la frase vieja («doy aviso al sector
    // correspondiente para que lo dejen confirmado») ahora se saca del mensaje
    // (6/10/2026), y el aviso a administración no puede depender de que sobreviva.
    const textoDelModelo = respuesta;
    // un intento de pedido en ESTE turno (no alcanza con la pregunta del mensaje anterior)
    const huboIntentoEnElTurno = herramientasDelTurno.has('crear_pedido') || (fallosDelTurno.get('crear_pedido') ?? 0) >= 1;
    const huboIntentoDePedido = huboIntentoEnElTurno || /¿[^?]{0,30}\bconfirm\w*[^?]{0,60}\?|lo dejo cargad/i.test(String(ultimoDelBot));
    const porElPedido = () => prometioAvisoDePedido || (TEXTO.RE_PEDIDO_A_ADMINISTRACION.test(textoDelModelo) && huboIntentoDePedido);
    // en el turno se derivó a una persona: lo que el modelo diga de eso no es una consulta
    const derivoEnElTurno = () => !!respuestaFija.derivada || herramientasDelTurno.has('derivar_a_humano');

    // «PEDIDO CONFIRMADO» SIN CÓDIGO: UNA SOLA REVISIÓN, EN TODO TURNO (10/10/2026). Sin
    // un código DOM-/RET- de crear_pedido en el turno, «tu pedido quedó confirmado» es
    // mentira: el cliente se presenta a retirar algo que no existe (ronda 8; 6/10/2026,
    // «Sí, confirmalo. ¿Viene en caja?» con un crear_pedido fallido). Antes eran dos
    // capas (la guarda A, que pedía reescribir, y esta, solo en turnos con consulta).
    // Ahora una, sin regenerar: se saca solo esa oración, renglón por renglón (la lista
    // queda), y si hubo un intento de pedido o un «dale, confirmalo» al «¿Lo confirmo?», va la
    // frase de ahora y el aviso PEDIDO CONFIRMADO SIN CARGAR (prometioAvisoDePedido). No corre si
    // en el turno se consultó un pedido (estado_pedido): ahí habla de uno que existe.
    // (10/10/2026, revisión de la tanda 1) La frase no cuenta dentro de una pregunta abierta
    // («¿Te confirmo el pedido así?») ni en un condicional («con el pedido confirmado te mando
    // el link», «cuando me digas, confirmo el pedido»): se borraba la pregunta de cierre y salía
    // el aviso. Intento es solo un crear_pedido (hecho o fallido) en el turno o el sí inequívoco
    // a un «¿Lo confirmo?»: con la pregunta del mensaje anterior, o con un «Sí, está completo»,
    // le llegaba a administración un pedido que el cliente no confirmó. Y si al sacar la oración
    // no queda nada, va a la red de respaldo (antes el cliente quedaba sin nada y nadie se enteraba).
    const diceCargado = (o: string) => {
      const m = RE_DICE_CARGADO.exec(o);
      if (!m) return false;
      const antes = o.slice(0, m.index);
      return !/¿[^?]*$/.test(antes)
        && !/\b(?:cuando|apenas|una vez|ni bien|en cuanto)\b[^.?!;\n]{0,30}$/i.test(antes)
        && !/\b(?:con|una vez|apenas)\s+(?:el|tu|su)\s+pedido\s+confirmado/i.test(o);
    };
    if (!respuestaFija.operacion && respuesta && sinOraciones(respuesta, diceCargado) !== sinOraciones(respuesta, () => false) && fallosDelTurno.get('__pedido_creado__') !== 1
        && !RE_CODIGO_DE_PEDIDO.test(respuesta) && !herramientasDelTurno.has('estado_pedido')) {
      const sinMentira = sinOraciones(respuesta, diceCargado);
      const intento = huboIntentoEnElTurno || (confirmacionInequivoca(texto) && RE_LO_CONFIRMO.test(String(ultimoDelBot)));
      this.log.warn(`dijo pedido confirmado sin código a ${telefono}: se saca esa oración${intento ? ' y sale a administración' : ''}`);
      if (intento) {
        prometioAvisoDePedido = true;
        respuesta = [sinMentira, TEXTO.PEDIDO_SIN_CARGAR].filter(Boolean).join(sinMentira.includes('\n') ? '\n\n' : ' ');
      } else {
        respuesta = sinMentira;
        if (!respuesta) sinRespuesta = true;
      }
    }
    // «QUEDÓ CANCELADO» SIN cancelar_pedido (10/10/2026, revisión de la tanda 1). Lo frenaba la
    // guarda de promesas sin respaldo (G5), que se sacó, y la consulta silenciosa no lo toma: el
    // pedido seguía vivo y se preparaba. Va en esta misma revisión, sin reescribir: se saca esa
    // oración y se consulta en silencio con el mensaje del cliente (una persona lo cancela). Solo
    // si el cliente pidió cancelar y la charla no trae ya esa cancelación con su código.
    if (!respuestaFija.operacion && respuesta && /\b(?:cancel|anul)\w*|\bdar(?:lo|la)? de baja\b|\bya no lo (?:quiero|necesito)\b/i.test(texto)
        && !herramientasDelTurno.has('cancelar_pedido') && !herramientasDelTurno.has('estado_pedido')
        && sinOraciones(respuesta, (o) => RE_DICE_CANCELADO.test(o)) !== sinOraciones(respuesta, () => false)
        && !historial.some((m) => m.role === 'assistant' && /cancelad/i.test(String(m.content)) && RE_CODIGO_DE_PEDIDO.test(String(m.content)))) {
      this.log.warn(`dijo pedido cancelado sin cancelar_pedido a ${telefono}: se saca esa oración y se consulta en silencio`);
      respuesta = sinOraciones(respuesta, (o) => RE_DICE_CANCELADO.test(o));
      consultarEnSilencio = true;
    }

    // LO QUE NO SABÍA, CONSULTADO EN SILENCIO (la red de respaldo, abajo; también
    // en un turno de pago, 6/10/2026, revisión). Si lo dicho nombra una consulta
    // abierta o el cliente no trae nada que no esté en una, no se consulta de nuevo
    // (5/10/2026, revisión); si es nueva, el tema sale de la oración prometida.
    const consultarLoQueNoSabia = async (menciona: boolean, importeSinFuente: boolean): Promise<void> => {
      const temaPrometido = menciona ? temaDeLaPromesa(respuesta) : '';
      const yaAbierta = consultaAbiertaQueNombra({ temaPrometido, textoCliente: textoDelCliente, conArchivo, prometio: menciona }, consultasAbiertas);
      let consulta: any = null;
      if (yaAbierta) {
        this.log.log(`promesa o importe sin herramienta para ${telefono}: es la consulta abierta ${yaAbierta.id}, no se repite`);
        consulta = { consultado: true, yaEstaba: true, tema: temaDeConsulta(yaAbierta.tema) || temaPrometido };
      } else {
        try {
          // la foto o el PDF sin texto: no se guarda el marcador entre corchetes como si fuera la pregunta
          const queConsultar = textoDelCliente || (imagenDelTurno ? 'Revisar la foto que mandó el cliente' : documentoDelTurno ? 'Revisar el PDF que mandó el cliente' : 'Revisar el adjunto enviado por el cliente');
          consulta = await this.consultarInterno(linea, telefono, 'administracion', queConsultar, '', dto.archivoUrl, temaPrometido);
        } catch {
          // no se pudo registrar: lo atiende una persona, y al cliente tampoco se le anuncia
          await this.derivarAHumano(linea, telefono, `Revisar consulta no resuelta: ${texto.slice(0,500)}`, true);
          respuestaFija.derivada = true;
          respuesta = sinPromesas(sinImportesSinFuente(respuesta));
        }
      }
      if (consulta?.consultado) {
        respuestaFija.consultaPendiente = true;
        anotarTemaDeConsulta(respuestaFija, consulta);
      }
      if (importeSinFuente) this.log.log(`importe sin fuente para ${telefono}: consultado, esas oraciones no salen`);
    };

    // «NO PUEDO VER/ESCUCHAR», UN SOLO CANDADO AL FINAL (10/10/2026). Regla del dueño:
    // «poné un candado, dos candados, tres candados, lo que haga falta, pero jamás pueda
    // esa respuesta». Eran tres (reescribir, sacar la oración aplastando la lista y
    // reemplazar el mensaje entero); queda uno, después de todo lo que puede reescribir:
    // se va solo esa oración (la lista y el total quedan); si no queda nada, el texto
    // fijo; si vino un archivo, se consulta en silencio (red de respaldo, abajo).
    if (!respuestaFija.texto && niegaPercepcion(respuesta)) {
      this.log.error(`CANDADO: "no puedo ver/escuchar" en la respuesta a ${telefono}: se saca esa oración`);
      respuesta = sinOraciones(respuesta, niegaPercepcion) || (dto.archivoBase64 ? TEXTO.CANDADO_CON_ARCHIVO : TEXTO.CANDADO_SIN_ARCHIVO);
      if (dto.archivoBase64) consultarEnSilencio = true;
    }

    // EL TEXTO FIJO Y LA CONSULTA EN EL MISMO TURNO (5/10/2026). El texto que fija
    // una herramienta (el resumen con «¿Lo confirmo?», la confirmación del pedido,
    // el alias, «Recibido.») gana sobre lo que escribió el modelo, también con una
    // consulta en el turno. Desde el 6/10/2026 va tal cual, sin aviso: la consulta
    // queda registrada y el dato le llega cuando el área responde.
    const consultadoEnElTurno = temasDelTurno(respuestaFija);
    const huboConsulta = !!respuestaFija.consultaPendiente || consultadoEnElTurno.nuevos.length > 0 || consultadoEnElTurno.yaAbiertos.length > 0;
    if (respuestaFija.texto && (respuestaFija.operacion || respuestaFija.consultaPendiente)) {
      respuesta = respuestaFija.texto;
    } else if (respuestaFija.texto) {
      // ya quedó puesto arriba
    } else if (huboConsulta || respuestaFija.pagoEnAdministracion) {
      // UN PAGO EN MANOS DE ADMINISTRACIÓN NO TAPA LO QUE NO SABÍA (6/10/2026,
      // revisión). La promesa de ese turno habla del pago, ya avisado; pero «No tengo
      // ese dato.» es OTRA cosa que el modelo no sabía (la factura A de la empresa),
      // que antes se borraba y no le llegaba a nadie: se consulta en silencio.
      if (respuestaFija.pagoEnAdministracion && !huboConsulta && diceQueNoSabe(respuesta) && !porElPedido() && !derivoEnElTurno()) {
        await consultarLoQueNoSabia(true, false);
      }
      respuesta = await armarConConsulta(respuesta);
      // un pago, un comprobante o un reclamo de pago en manos de administración:
      // «Recibido.» (23/9/2026), detrás de la disculpa si es un reclamo (también
      // con el saludo del primer mensaje, 6/10/2026, revisión)
      if (respuestaFija.pagoEnAdministracion && (!respuesta || soloDisculpa(respuesta))) respuesta = [respuesta, TEXTO.RECIBIDO].filter(Boolean).join(' ');
    } else {
      // LA RED DE RESPALDO. El modelo prometió, mencionó la consulta o dijo que no
      // sabía algo («No tengo ese dato.»), puso un importe sin fuente, dio otro
      // teléfono o el candado tapó un archivo, todo sin llamar la herramienta: era
      // algo que no sabía, y se consulta en silencio a administración (6/10/2026).
      // Lo del pedido que no se pudo cargar y una derivación tienen su propio camino.
      const importeSinFuente = conImporteSinFuente(respuesta);
      // con registrar_proveedor o nota_interna en el turno, «Lo paso a compras» ya está hecho (10/10/2026)
      const pasoHecho = herramientasDelTurno.has('registrar_proveedor') || herramientasDelTurno.has('nota_interna');
      const menciona = (pasoHecho ? mencionaConsultaSinElPase(respuesta) : mencionaConsulta(respuesta)) && !porElPedido() && !derivoEnElTurno();
      // un rechazo de seguridad es algo que el bot no pudo contestar: se consulta
      // en silencio, salvo que el turno ya haya quedado en manos de una persona
      // (la derivación automática; revisión del 6/10/2026). Lo mismo si el modelo no
      // escribió nada o repitió el mensaje anterior (10/10/2026), salvo que el cliente
      // solo haya dicho «ok» o «gracias» sin que el bot le haya preguntado nada: un «ok» a
      // «¿Está completo el pedido…?» contesta la pregunta y no puede quedar colgado.
      // 21/10/2026: «espera algo» lo dice esperaRespuesta (silencio.ts): un «gracias» o un «nos
      // vemos» no, un «ok» o un «sí» solo si contestan una pregunta del bot
      const porRechazo = (rechazado || (sinRespuesta && !respuestaFija.silencio && !(esAcuse(textoDelCliente) && !botEsperaRespuesta)
        && esperaRespuesta(textoDelCliente, { botDejoPregunta: botEsperaRespuesta, conArchivo }))) && !derivoEnElTurno();
      if (importeSinFuente || menciona || consultarEnSilencio || porRechazo) {
        await consultarLoQueNoSabia(menciona, importeSinFuente);
        // lo que trae el importe sin fuente no sale (armarConConsulta saca esas oraciones)
        if (respuestaFija.consultaPendiente) respuesta = await armarConConsulta(respuesta);
      }
    }

    // EL SILENCIO DECIDIDO (21/10/2026): no sale nada, salvo un texto fijo de una operación o una
    // derivación del turno (eso sí le tiene que llegar). Si es para la casa, queda la nota para
    // esa persona (si el modelo no la dejó ya) y la charla queda esperando (abajo), como en la pausa.
    // (revisión del 21/10/2026) tampoco con un pago en manos de administración: el «Recibido.» de la
    // regla del 23/9 sale igual («Jacky, ¿te llegó la transferencia?» con derivar_pago y no_contestar)
    if (respuestaFija.silencio && (respuestaFija.texto || respuestaFija.operacion || respuestaFija.pagoEnAdministracion || derivoEnElTurno())) respuestaFija.silencio = undefined;
    const silencio = respuestaFija.silencio;
    if (silencio) {
      respuesta = '';
      if (silencio.motivo === 'para_la_casa' && !herramientasDelTurno.has('nota_interna') && !herramientasDelTurno.has('registrar_proveedor')) {
        const para = silencio.paraQuien ? `para ${silencio.paraQuien}` : 'para la casa';
        await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `[${para}] ${(silencio.resumen || textoDelCliente || texto).slice(0, 280)}` }).then(() => null, () => null);
      }
    }

    // LA INSISTENCIA SUENA MÁS FUERTE EN LA CAJA (21/11/2026; antes, 21/10: pasaba a una persona y
    // el bot se apagaba). «¿Puede por favor responderme?» o «¿y lo de la cera?» con una consulta
    // sin contestar: el bot sigue prendido y la consulta queda marcada con insistio_en, así la
    // ventana de la caja salta al sonido máximo y dice que el cliente insiste. Para encontrarla se
    // miran también las de las últimas 48 h (la clienta de la cera insistió al otro día).
    const insistePorLaFrase = insiste(textoDelCliente);
    const vuelveSobreLaConsulta = !!consultaNombrada && !esCierreDeCharla(textoDelCliente, { conAfirmacion: true }) && !esDespedida(textoDelCliente);
    if (!respuesta && !silencio && tipoLinea === 'pedidos' && (insistePorLaFrase || vuelveSobreLaConsulta)) {
      const candidatas = insistePorLaFrase ? [...consultasAbiertas, ...await this.consultasAbiertas(linea, telefono, HORAS_CONSULTA_INSISTENCIA)] : [consultaNombrada];
      const ids = [...new Set(candidatas.filter((c: any) => c?.id && !c.respuesta_admin).map((c: any) => String(c.id)))];
      if (ids.length) {
        await this.db.from('bot_consultas_internas').update({ insistio_en: new Date().toISOString() }).in('id', ids).is('respondido_en', null)
          .then(() => null, () => null);
        this.log.warn(`${telefono} insiste por ${ids.length === 1 ? 'la consulta' : 'las consultas'} ${ids.join(', ')}: la caja suena al máximo (el bot sigue prendido)`);
      }
    }

    // (10/10/2026: se sacó la que borraba «decime "confirmo"»: si no quedaba nada, inventaba un
    // «¿Lo confirmo?» suelto que después no confirmaba. Lo dice el prompt.)
    const prometePedido = TEXTO.RE_PEDIDO_A_ADMINISTRACION.test(textoDelModelo) || TEXTO.RE_PEDIDO_A_ADMINISTRACION.test(respuesta ?? '');
    // si el bot todavía pide confirmación o pregunta si está completo (es una lista
    // en armado), no hay un pedido confirmado que avisar
    const sigueEnCurso = /¿\s*lo confirmo\?|¿[^?]*(?:est[aá] completo|sumar algo)[^?]*\?/i.test(respuesta ?? '');
    // LA ÚLTIMA LIMPIEZA, PARA CUALQUIER RESPUESTA: lo interno (stock, sucursales,
    // "el sistema", 1/10/2026) y cualquier mención de una consulta (6/10/2026: que
    // consulta, que confirma o avisa después, que no lo tiene, que está pendiente)
    // (10/10/2026, revisión de la tanda 1) también con la respuesta vacía si el modelo derivó con
    // derivar_a_humano: va la frase fija de la derivación (antes el cliente quedaba sin nada y con
    // el bot pausado). La derivación interna de la red de respaldo sigue sin anunciarse.
    if (respuesta || herramientasDelTurno.has('derivar_a_humano')) {
      // (10/10/2026: sin retiroOEnvio, que le agregaba «o te lo enviamos» a pedidos que no llegan al mínimo)
      const limpia = sinMencionDeConsulta(sinCocinaInterna(respuesta));
      // se llevó la frase vieja del pedido sin cargar: va la de ahora, entera. Si la de
      // ahora ya está, no se toca; y la lista queda en renglones (10/10/2026)
      if (limpia !== respuesta && porElPedido() && tipoLinea === 'pedidos' && !TEXTO.RE_PEDIDO_SIN_CARGAR.test(limpia)) {
        const resto = sinOraciones(limpia, (o) => TEXTO.RE_PEDIDO_A_ADMINISTRACION.test(o));
        respuesta = [resto, TEXTO.PEDIDO_SIN_CARGAR].filter(Boolean).join(resto.includes('\n') ? '\n\n' : ' ');
      } else if (!limpia && derivoEnElTurno()) {
        respuesta = TEXTO.PASA_A_UNA_PERSONA;
      } else {
        if (!limpia) this.log.warn(`la respuesta a ${telefono} era solo la mención de una consulta: no sale nada`);
        respuesta = limpia;
      }
    }
    // EL ENVÍO ES SIN CARGO, UNA SOLA VEZ Y AL FINAL (18/9/2026; el mínimo de $70.000 desde
    // el 9/10): la oración que cobra el envío pasa a «El envío es sin cargo.» y lo que dice
    // «sin cargo» lleva el mínimo. (10/10/2026: se sacaron «El envío es sin cargo» puesto
    // adelante de todo, que se pegaba al primer renglón y la placa mostraba un total falso,
    // y el «mínimo de $70.000» insertado en la oración; lo dice el prompt.)
    respuesta = envioSinCargo(respuesta ?? '', envioMinimo());
    // UN SOLO SALUDO POR CHARLA (Leandro, 10/10/2026: «tres veces me dijo buenas, buen día;
    // saluda una vez sola»). Si el bot ya habló en esta charla, el saludo del arranque se va.
    if (respuesta && yaSaludo) {
      const s = saludoDelArranque(respuesta);
      if (s?.resto) respuesta = s.resto.charAt(0).toUpperCase() + s.resto.slice(1);
    }

    // CANDADOS (9/10/2026, candados.ts): no dependen de que el modelo obedezca.
    // 1) un total nunca sale sin su lista: se arma con la cotización del turno
    //    (salvo el resumen exacto de preparar_pedido o un pedido ya confirmado)
    if (respuesta && tipoLinea === 'pedidos' && !respuestaFija.operacion && ctxHerr.cotizacion) {
      const conLista = totalConSuLista(respuesta, ctxHerr.cotizacion);
      if (conLista !== respuesta) { this.log.warn(`candado: un total sin su lista para ${telefono}: la lista sale de la cotización`); respuesta = conLista; }
    }
    // (10/10/2026: se sacó el candado 2, «nunca la misma oración dos veces»: borraba la
    // entrega del resumen, el alias y el «sin cargo» recién puesto. El mismo mensaje entero
    // dos veces lo frena la revisión de arriba, que lo consulta en silencio.)

    // El pedido que el cliente confirmó y no se pudo cargar sale a administración
    // como PEDIDO CONFIRMADO SIN CARGAR (3/10/2026). Solo con hechos: la marca la
    // puso el sistema (prometioAvisoDePedido), o el bot lo dijo en un turno con un
    // intento de pedido; y no si el chat ya tiene un pedido confirmado en las
    // últimas horas (entonces hablaba de ese). Si la respuesta todavía pide
    // confirmación, no hay pedido confirmado que avisar.
    if (tipoLinea === 'pedidos' && fallosDelTurno.get('__pedido_creado__') !== 1 && !sigueEnCurso
        && (prometioAvisoDePedido || (prometePedido && huboIntentoDePedido))) {
      await this.encolarPedidoSinCargar(linea, telefono, `El bot le dijo al cliente: «${respuesta.slice(0, 300)}». Último mensaje del cliente: «${texto.slice(0, 300)}».`, { salvoPedidoReciente: true });
    }

    // PARA CUÁNTAS PERSONAS ES CADA PICADA (Leandro, 30/11/2026): no depende de que el modelo
    // se acuerde. El resumen de preparar_pedido ya lo trae y no se toca: tiene que quedar igual
    // al guardado para que el «sí» lo confirme.
    if (respuesta && !respuestaFija.operacion) respuesta = await this.conPersonasDeLasPicadas(respuesta);

    // 4) persistir memoria (solo los turnos de texto, recortada) + tokens acumulados
    const nuevoHistorial = [
      ...(anteriores as any[]),
      ...historial,
      // la indicación de la caja queda en la charla marcada (no la escribió el cliente)
      { role: 'user' as const, content: texto, ...(deLaCaja ? { de: 'caja' as const, en: new Date().toISOString() } : {}) },
      ...(respuesta ? [{ role: 'assistant' as const, content: respuesta }] : []),
    ].slice(-MAX_HISTORIAL);
    const { data: convPrev } = await this.db
      .from('bot_conversaciones')
      .select('tokens')
      .eq('linea', linea)
      .eq('telefono', telefono)
      .maybeSingle();
    await this.db.from('bot_conversaciones').upsert({
      linea,
      telefono,
      mensajes: nuevoHistorial,
      tokens: Number(convPrev?.tokens ?? 0) + tokens,
      importes_verificados: [...hechos].slice(-400),
      actualizado_en: new Date().toISOString(),
      // La cola de consultas tiene seguimiento propio; no borrar la espera al callar.
      // si en el turno se consultó o se derivó, el cliente sigue esperando a una persona
      // 21/10/2026: un mensaje para alguien de la casa espera a esa persona (como en la pausa). Solo
      // si lo decidió el modelo con no_contestar y no es un proveedor: con un proveedor o un silencio
      // por reglas queda la nota y la espera limpia, como antes (revisión del 21/10/2026: cada mensaje
      // de proveedor sumaba un «[esperando]» y, con el aviso prendido, un «nadie contestó» falso)
      ...(respuestaFija.consultaPendiente || respuestaFija.derivada ? {}
        : silencio?.motivo === 'para_la_casa' && !silencio.porReglas && !(esProveedor || herramientasDelTurno.has('registrar_proveedor'))
          ? { esperando_desde: (conv as any)?.esperando_desde ?? new Date().toISOString(), esperando_texto: (texto + marcaAdjunto).slice(0, 300) }
        : { esperando_desde: null, esperando_texto: null, esperando_aviso_en: null, esperando_avisos: 0 }),
    });
    // la tarifa vive en tarifas.ts (la misma que usa el banco de pruebas). Al final
    // de la línea van la caché de 1 hora (si hubo) y el modelo, para medir el cambio
    // a Opus 5.5 con los mismos registros (6/10/2026); el resto del formato no cambia.
    const costo = costoUSD(MODELO_BOT, uso);
    this.log.log(`charla ${linea}/${telefono}: ${tokens} tokens · ${uso.llamadas} llamadas · entrada ${uso.entrada} · caché leída ${uso.cacheLeida} · caché escrita ${uso.cacheEscrita} · salida ${uso.salida} · ≈ USD ${costo.toFixed(3)}${uso.cacheEscrita1h ? ` · caché escrita 1 h ${uso.cacheEscrita1h}` : ''} · ${MODELO_BOT}`);

    // 5) marcar el mensaje como procesado (idempotencia ante reintentos)
    if (mensajeId) {
      await this.db.from('bot_mensajes').upsert({ linea, mensaje_id: mensajeId, telefono, respuesta });
    }

    // los productos con precio que el bot consultó en el turno: con ellos se
    // arma la imagen de precios, escriba como escriba la respuesta (1/10/2026)
    const catalogo: ProductoConPrecio[] = [];
    const sinStockVistos: string[] = [];
    for (const raw of salidasDelTurno) {
      try {
        const o = JSON.parse(raw);
        for (const it of (Array.isArray(o?.items) ? o.items : [])) {
          if (it?.nombre && Number(it?.precio) > 0) catalogo.push({ sku: it.sku, nombre: String(it.nombre), precio: Number(it.precio), precioEfectivo: it.precioEfectivo ?? null, ...datoPican(it.picanPersonas) });
        }
        if (typeof o?.sinStock === 'string') sinStockVistos.push(o.sinStock);
        if (o?.tamanos) sinStockVistos.push(typeof o.tamanos === 'string' ? o.tamanos : JSON.stringify(o.tamanos));
      } catch { /* salida sin JSON */ }
    }
    // sin nada para el cliente (consulta silenciosa, 6/10/2026): no sale ningún mensaje
    return !respuesta
      ? { respuesta: null, silencio: true, motivo: silencio ? `no se contesta (${silencio.motivo})` : respuestaFija.consultaPendiente ? 'consulta interna pendiente: al cliente no se le dice nada' : 'nada para decirle al cliente' } as any
      : { respuesta, catalogo, sinStock: sinStockVistos };
  }

  // Despacha cada tool_use del modelo a la implementación real. El `telefono`
  // SIEMPRE es el del request autenticado (nunca el que el modelo pase como
  // argumento): así un cliente no puede pedirle al bot "usá este otro
  // teléfono" para operar sobre la cuenta de otra persona (identificar_cliente
  // y crear_pedido ya ni siquiera aceptan ese campo en su schema, ver
  // agente-bot.ts). Los errores vuelven como tool_result con is_error para
  // que el agente se recupere solo.
  // skus que el bot vio en búsquedas/cotizaciones: crear_pedido solo acepta esos
  private skusVistos = new Map<string, Set<string>>();
  private skusDe(telefono: string): Set<string> {
    if (!this.skusVistos.has(telefono)) this.skusVistos.set(telefono, new Set());
    if (this.skusVistos.size > 2000) this.skusVistos.clear();
    return this.skusVistos.get(telefono)!;
  }

  // Caché de prompt sobre el HILO, no solo sobre el system: el loop del modelo
  // reenvía todo el contexto en cada vuelta (system + tools + historial +
  // resultados de herramientas). Con una marca de caché en el último bloque del
  // último mensaje, la vuelta siguiente (y el turno siguiente, dentro de los
  // 5 min) lee ese prefijo a 1/10 del precio. En la ronda 5 el 70% de los turnos
  // tuvo 2–5 vueltas: era el grueso del gasto de entrada.
  private conCache(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
    if (!messages.length) return messages;
    const out = messages.map((m) => ({ ...m }));
    const ult: any = out[out.length - 1];
    const bloques: any[] = typeof ult.content === 'string' ? [{ type: 'text', text: ult.content }] : [...(ult.content as any[])];
    if (!bloques.length) return messages;
    const fin = { ...bloques[bloques.length - 1], cache_control: { type: 'ephemeral' } };
    bloques[bloques.length - 1] = fin;
    ult.content = bloques;
    return out;
  }

  // Dos textos "dicen lo mismo" si comparten más de la mitad de sus palabras
  // significativas (ronda 6: 4 notas + 4 alertas idénticas en 2 min, con otras
  // palabras cada vez, así que el prefijo de 30 caracteres no las atrapaba).
  private parecidas(a: string, b: string): boolean {
    const bolsa = (t: string) => new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3));
    const A = bolsa(a), B = bolsa(b);
    if (!A.size || !B.size) return false;
    let inter = 0;
    for (const w of A) if (B.has(w)) inter++;
    return inter / Math.min(A.size, B.size) >= 0.5;
  }

  // Ronda 7 (CRÍTICA): una regeneración devolvió el razonamiento del modelo
  // pegado al mensaje ("No corresponde nota interna acá… Reformulo sin esa
  // promesa: Perfecto, …"). Regla: al cliente le llega SOLO el mensaje final.
  // Si un texto trae marcas de cocina interna, se descarta y se usa el anterior.
  // 21/10/2026: las frases viven en prolijo.ts (esTextoInterno), acotadas a la narración: «al
  // cliente» o «este mensaje es…» solos cortaban respuestas de verdad
  private tieneMeta(t: string): boolean {
    return esTextoInterno(t) || explicaQueNoContesta(t);
  }
  /**
   * La última barrera (21/10/2026), una sola para todo el turno. Se van los renglones entre
   * corchetes y la cocina que se puede sacar sin tocar el resto; si queda una narración, el texto
   * entero es interno y devuelve '' (para el cliente no escribió nada: deciden las reglas de
   * silencio.ts), con noContesta solo si explicó que no contesta. Nunca devuelve «Disculpe, ¿me
   * repite su consulta?». También pasa por acá cada texto que el modelo escribe junto a una herramienta.
   */
  private recortarLoInterno(t: string): { texto: string; noContesta: boolean } {
    const r = String(t ?? '').split('\n').filter((l) => !/^\s*\[.*\]\s*$/.test(l)).join('\n').trim();
    if (!r) return { texto: '', noContesta: false };
    if (explicaQueNoContesta(r)) return { texto: '', noContesta: true };
    if (!this.tieneMeta(r)) return { texto: r, noContesta: false };
    // se salva solo la cocina que se saca sin tocar lo demás: «(textual: …)», «[nota interna: …]», «Reformulo…:»
    const limpio = this.sinCocinaInterna(r);
    if (limpio.length >= 30 && !this.tieneMeta(limpio)) return { texto: limpio, noContesta: false };
    const m = r.match(/(?:reformul\w*|reescrib\w*)[^:]{0,60}:\s*([\s\S]+)$/i);
    if (m && m[1] && !this.tieneMeta(m[1])) return { texto: m[1].trim(), noContesta: false };
    // UNA NARRACIÓN NO SALE A MEDIAS (revisión del 21/10/2026). Se sacaba la oración marcada y salía el
    // resto, que casi siempre era la misma narración («Su única duda era si la segunda persona puede
    // entrar… Se lo pregunté a administración.»). Si alguna oración es narración, todo el texto es
    // interno: para el cliente no escribió nada y deciden las reglas de silencio.ts (otra vuelta, la
    // consulta silenciosa, o callar si es para la casa o un cierre). noContesta solo si lo explicó.
    return { texto: '', noContesta: false };
  }
  // Antes de descartar todo el mensaje: los paréntesis/corchetes con cocina
  // interna se recortan ((textual: "…"), [nota interna: …]) y el resto se salva.
  private sinCocinaInterna(t: string): string {
    return t
      .replace(/\((?:[^()]*?)(?:textual\s*:|nota interna|reformul|reescrib)(?:[^()]*)\)/gi, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/^\s*(?:reformul\w*|reescrib\w*)[^:]{0,60}:\s*/i, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  private textoFinal(r: Anthropic.Message): string {
    return r.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
  }
  // UNA SOLA FORMA PARA TODAS LAS LLAMADAS DEL TURNO (6/10/2026, Opus 5.5 y
  // «bajemos el gasto de ODB»). El bucle, las correcciones y las reescrituras
  // mandan el MISMO modelo, system, lista de herramientas, razonamiento y
  // esfuerzo; la charla solo se agrega al final. Dos motivos:
  //  · Opus 5.5 ata los bloques de razonamiento a la conversación que los
  //    produjo: si una llamada saca o achica las herramientas (las regeneraciones
  //    iban sin ellas), en las cuentas creadas desde el 31/8/2026 la API devuelve
  //    un 400 que los catch se tragaban (respuesta vacía o «no pude procesar»).
  //  · La caché: cambiar herramientas o esfuerzo entre llamadas obliga a escribir
  //    todo el prompt de nuevo (1,25× la entrada). Medido del 2 al 6/10: las
  //    correcciones sin herramientas y sin esfuerzo eran ~20 % de lo escrito.
  // Para que no use herramientas, se lo dice la consigna (regenerar).
  // tool_choice none solo donde hay que asegurarlo: cambiar tool_choice no toca
  // el razonamiento, pero sí pierde la caché de los mensajes.
  // El tope (16000) no se cobra: se paga lo que el modelo usa. En Opus 5.5 el
  // razonamiento sale del mismo presupuesto y con 2048 una corrección podía
  // volver vacía.
  private pedidoBot(system: Anthropic.TextBlockParam[], tools: Anthropic.Tool[], messages: Anthropic.MessageParam[], o: { sinHerramientas?: boolean } = {}): Anthropic.MessageCreateParamsNonStreaming {
    const pedido: Anthropic.MessageCreateParamsNonStreaming = {
      model: MODELO_BOT,
      max_tokens: MAX_TOKENS_BOT,
      thinking: RAZONAMIENTO,
      // ESFUERZO_BOT: high con Sonnet 5.5 (el modelo del bot desde el 18/11/2026;
      // en medium no creó un pedido confirmado en el banco), medium si se vuelve a
      // Opus 5.5 (antes xhigh). Se cambia con ODB_BOT_ESFUERZO sin tocar código.
      // NO BAJARLO A LOW POR PLATA (medido el 18/11/2026, Leandro: «baja el
      // razonamiento del bot»): en las respuestas reales el razonamiento y la
      // salida son ~11 % del costo; el 86 % es volver a escribir la caché (prompt
      // fijo + charla, ~18.000 tokens) porque los mensajes llegan con más de 5
      // minutos entre sí. En el banco (12 casos, clave de desarrollo) low costó lo
      // mismo que medium (USD 0,75 contra 0,74), bajó el puntaje de 4,5 a 4,1 y en
      // pedido-02 no creó el pedido confirmado.
      output_config: { effort: esfuerzo('ODB_BOT_ESFUERZO', ESFUERZO_BOT) },
      system,
      ...(tools.length ? { tools, ...(o.sinHerramientas ? { tool_choice: { type: 'none' as const } } : {}) } : {}),
      messages: this.conCache(messages),
    };
    this.prefijoEnUso(pedido);
    return pedido;
  }

  // REGENERACIÓN «LIMPIA»: con razonamiento (va al bloque de pensamiento, no al
  // texto) y sin marcas internas; si las trae, devuelve null.
  // 6/10/2026: va con la forma del bucle (pedidoBot), con la lista completa de
  // herramientas, y a la consigna se le suma que en esta vuelta no las use. Si
  // igual pide una, no se ejecuta: se le contesta «no disponible». Un rechazo de
  // seguridad o una respuesta cortada por el tope no se toman como texto.
  // LA SEGUNDA VUELTA LEE LA CACHÉ (revisión del 6/10/2026): iba directo con
  // tool_choice none, que según la guía de caché de Anthropic invalida la de los
  // mensajes y reescribía a 1,25× todo el turno, búsquedas incluidas (con
  // «queso», 15 a 30 mil tokens: USD 0,08 a 0,15 cada vez). Ahora la segunda va
  // igual que la primera (tool_choice auto, leída a 0,05×) con el «no disponible»,
  // y tool_choice none queda para una tercera, si todavía insiste.
  private async regenerar(system: Anthropic.TextBlockParam[], messages: Anthropic.MessageParam[], tools: Anthropic.Tool[], sumarUso: (u: any) => void): Promise<string | null> {
    // un borrador vacío en la charla es un 400 de la API: no hay qué reescribir
    // (revisión del 6/10/2026; cada guarda tiene su texto de respaldo)
    const borrador = messages[messages.length - 2];
    if (borrador?.role === 'assistant' && typeof borrador.content === 'string' && !borrador.content.trim()) {
      this.log.warn('regeneración sin borrador (mensaje vacío del asistente): no se manda');
      return null;
    }
    if (tools.length) this.sinHerramientasEnLaConsigna(messages);
    let r = await this.claude.messages.create(this.pedidoBot(system, tools, messages));
    sumarUso(r.usage);
    for (let intento = 1; r.stop_reason === 'tool_use' && intento <= 2; intento++) {
      this.log.warn(`regeneración: pidió herramientas en una vuelta sin ellas (intento ${intento}); se le contesta «no disponible»${intento === 2 ? ' y va con tool_choice none' : ''}`);
      messages.push({ role: 'assistant', content: r.content });
      messages.push({ role: 'user', content: r.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use').map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, content: NO_DISPONIBLE, is_error: true })) });
      r = await this.claude.messages.create(this.pedidoBot(system, tools, messages, { sinHerramientas: intento === 2 }));
      sumarUso(r.usage);
    }
    if (r.stop_reason === 'tool_use') return null;
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') {
      this.log.warn(`regeneración sin texto utilizable (${r.stop_reason})`);
      return null;
    }
    let t = this.textoFinal(r);
    if (!t) return null;
    if (this.tieneMeta(t)) {
      const limpio = this.sinCocinaInterna(t);
      if (limpio.length >= 30 && !this.tieneMeta(limpio)) { this.log.warn('regeneración con texto interno: recortada'); return limpio; }
      this.log.warn('regeneración con texto interno: descartada');
      return null;
    }
    return t;
  }

  // La consigna de una regeneración es el último mensaje, todavía sin mandar: se
  // le suma que en esta vuelta no use herramientas (6/10/2026). Va al final del
  // mismo mensaje (después de los resultados de herramientas, si los hay), que es
  // lo que la guía de Anthropic indica para no tocar nada de lo ya mandado.
  private sinHerramientasEnLaConsigna(messages: Anthropic.MessageParam[]): void {
    const i = messages.length - 1;
    const ult = messages[i];
    if (!ult || ult.role !== 'user') return;
    const aviso = AVISO_SIN_HERRAMIENTAS;
    if (typeof ult.content === 'string') {
      if (!ult.content.includes(aviso)) messages[i] = { ...ult, content: `${ult.content}\n${aviso}` };
      return;
    }
    if (ult.content.some((b: any) => b?.type === 'text' && String(b.text).includes(aviso))) return;
    messages[i] = { ...ult, content: [...ult.content, { type: 'text', text: aviso }] };
  }

  // REGENERACIÓN QUE PUEDE USAR HERRAMIENTAS (6/10/2026): para las consignas que
  // piden cotizar de nuevo, consultar en silencio o dejar una nota. Misma forma
  // que el bucle (pedidoBot); si pide herramientas se ejecutan y el texto sale de
  // una regeneración común. Antes había tres copias de esto (r3, r5, r16) y dos
  // consignas que pedían cotizar_pedido iban por una regeneración sin herramientas.
  private async regenerarConHerramientas(
    system: Anthropic.TextBlockParam[],
    tools: Anthropic.Tool[],
    messages: Anthropic.MessageParam[],
    sumarUso: (u: any) => void,
    ejecutar: (b: Anthropic.ToolUseBlock) => Promise<Anthropic.ToolResultBlockParam>,
  ): Promise<{ texto: string | null; usoHerramientas: boolean }> {
    const r = await this.claude.messages.create(this.pedidoBot(system, tools, messages));
    sumarUso(r.usage);
    if (r.stop_reason === 'tool_use') {
      messages.push({ role: 'assistant', content: r.content });
      const res: Anthropic.ToolResultBlockParam[] = [];
      for (const b of r.content) if (b.type === 'tool_use') res.push(await ejecutar(b));
      messages.push({ role: 'user', content: res });
      return { texto: await this.regenerar(system, messages, tools, sumarUso), usoHerramientas: true };
    }
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') return { texto: null, usoHerramientas: false };
    const t = this.textoFinal(r);
    return { texto: t && !this.tieneMeta(t) ? t : null, usoHerramientas: false };
  }

  // MANTENER CALIENTE EL PROMPT FIJO (6/10/2026, ODB_BOT_CACHE_PREFIJO=mantener;
  // apagado por defecto). El prompt fijo con las herramientas (~11.500 tokens) se
  // guarda en la caché 5 minutos. Mientras la línea tuvo movimiento en la última
  // hora, cada ~4 minutos sin llamadas sale un pedido con max_tokens 0: no genera
  // nada, solo lee el prefijo (0,05× en Opus 5.5) y le renueva los 5 minutos.
  // CUENTAS CORREGIDAS (revisión del 6/10/2026, con las horas de bot_mensajes del
  // 2 al 6/10, línea pedidos: 140 turnos; 23 huecos de 5 a 60 minutos y 20 de más
  // de una hora). Cada hueco suma pedidos cada ~4 minutos hasta una hora, también
  // los que terminan fríos igual: salen ~400 a 440 pedidos, no ~150. Leer 11.500
  // tokens a USD 0,20 por millón cuesta ~USD 0,9 a 1,0 y evita ~1,3 de escrituras
  // (23 × 11.500 a USD 5 por millón, la escritura de 5.5; el «~1,5» de antes
  // estaba hecho con la de Opus 5): neto ~USD −0,3 en el período, y suma ~90
  // pedidos por día POR CADA instancia de Railway. ODB_BOT_CACHE_PREFIJO=1h ahorra
  // más (~USD −0,55: los 23 huecos pasan a lectura y se pagan ~0,7 de más en las
  // escrituras a 2× de los 20 huecos largos) sin pedidos de más: si se prende
  // alguna, que sea 1h. Medirlo con «caché escrita 1 h» en el registro del turno.
  // El pedido repite modelo, razonamiento, esfuerzo, herramientas y el bloque
  // fijo del system (el que lleva la marca): si alguno cambia, la caché no coincide.
  private readonly prefijosVivos = new Map<string, { pedido: Anthropic.MessageCreateParamsNonStreaming; ultimaActividad: number; ultimoRefresco: number; enCurso: boolean; timer?: ReturnType<typeof setInterval> }>();
  private prefijoEnUso(pedido: Anthropic.MessageCreateParamsNonStreaming): void {
    if (process.env.ODB_BOT_CACHE_PREFIJO !== 'mantener') return;
    const fijo = Array.isArray(pedido.system) ? pedido.system[0] : null;
    if (!fijo?.cache_control) return;
    const clave = fijo.text;
    const ahora = Date.now();
    const ping: Anthropic.MessageCreateParamsNonStreaming = {
      model: pedido.model,
      max_tokens: 0,
      thinking: pedido.thinking,
      output_config: { effort: pedido.output_config?.effort },
      system: [fijo],
      ...(pedido.tools ? { tools: pedido.tools } : {}),
      messages: [{ role: 'user', content: 'mantener' }],
    };
    const previo = this.prefijosVivos.get(clave);
    if (previo) {
      Object.assign(previo, { pedido: ping, ultimaActividad: ahora, ultimoRefresco: ahora });
      return;
    }
    const estado: { pedido: Anthropic.MessageCreateParamsNonStreaming; ultimaActividad: number; ultimoRefresco: number; enCurso: boolean; timer?: ReturnType<typeof setInterval> } = { pedido: ping, ultimaActividad: ahora, ultimoRefresco: ahora, enCurso: false };
    estado.timer = setInterval(() => {
      const t = Date.now();
      if (t - estado.ultimaActividad > PREFIJO_VIVO_MS) {
        clearInterval(estado.timer);
        this.prefijosVivos.delete(clave);
        return;
      }
      if (estado.enCurso || t - estado.ultimoRefresco < PREFIJO_REFRESCO_MS) return;
      estado.enCurso = true;
      estado.ultimoRefresco = t;
      this.claude.messages.create(estado.pedido)
        .then((r) => {
          const u = usoDeRespuesta(r?.usage);
          this.log.log(`caché del prompt fijo renovada: leída ${u.cacheLeida} · escrita ${u.cacheEscrita + (u.cacheEscrita1h ?? 0)} · ≈ USD ${costoUSD(String(estado.pedido.model), u).toFixed(4)}`);
        })
        .catch((e: any) => this.log.warn(`no se pudo renovar la caché del prompt fijo: ${e?.message ?? e}`))
        .finally(() => { estado.enCurso = false; });
    }, 30_000);
    (estado.timer as any)?.unref?.();
    this.prefijosVivos.set(clave, estado);
  }

  private async ejecutarHerramienta(
    block: Anthropic.ToolUseBlock,
    telefono: string,
    linea: string = 'pedidos', // todos los llamados del servicio pasan la línea del turno
    ctx: { pendienteDeLaCasa?: string[]; pendienteDelBot?: string[]; ultimoBot?: string; ultimosBot?: string[]; ultimosCliente?: string[]; textoCliente?: string; fallos?: Map<string, number>; archivoUrl?: string; fija?: { texto?: string; consultaPendiente?: boolean; operacion?: boolean; derivada?: boolean; datosPago?: string; pagoEnAdministracion?: boolean; silencio?: { motivo: MotivoDeSilencio; paraQuien?: string; resumen?: string; porReglas?: boolean } }; salidas?: string[]; archivo?: ArchivoDelTurno; historial?: MensajeDeCharla[]; cotizacion?: any; charlaViva?: boolean; convActualizadoEn?: string; esProveedor?: () => boolean; deLaCaja?: boolean; casaEscribio?: boolean } = {},
  ): Promise<Anthropic.ToolResultBlockParam> {
    const input: any = block.input;
    const skusVistosEnTurno = this.skusDe(telefono);
    const skusVistosEnHistorial = skusVistosEnTurno; // misma bolsa: persiste mientras vive el proceso
    // queda registrado qué herramienta usó: sirve para auditar que el bot
    // consulta el sistema en vez de improvisar (sobre todo precios y horarios)
    this.log.log(`herramienta ${block.name} · ${linea}/${telefono}`);
    // los frenos de pedido (comprobante que crea el pedido, no crear pedidos no
    // pedidos, pedido grande) son de las líneas de PEDIDOS, se llamen como se llamen (6/10/2026)
    const tipoLinea = await this.lineas.tipo(linea);
    try {
      let out: unknown;
      switch (block.name) {
        case 'identificar_cliente': {
          // siempre el teléfono del chat; la dirección que dijo el cliente es aparte (26/11/2026)
          const direccion = String(input?.direccion ?? '').trim().slice(0, 120);
          out = await (direccion ? this.identificarCliente(telefono, { direccion }) : this.identificarCliente(telefono));
          break;
        }
        case 'buscar_productos':
          out = await this.buscarProductos(String(input.q ?? ''), (sku) => skusVistosEnTurno.add(sku), telefono, ctx.ultimosCliente ?? []);
          for (const it of ((out as any)?.items ?? [])) if (it?.sku) skusVistosEnTurno.add(String(it.sku));
          break;
        case 'preparar_pedido': {
          // el comprobante ya creó el pedido en este turno: otro resumen armaría un segundo pedido
          if (ctx.fallos?.get('__pedido_creado__') === 1) { out = { error: 'El pedido ya quedó confirmado en este turno: no prepares otro. La respuesta al cliente la arma el sistema.' }; break; }
          // las notas salen en el resumen que lee el cliente: nunca «pagado» (5/10/2026)
          if (input && typeof input.notas === 'string') input.notas = notasSinPagado(input.notas);
          // CONFIRMADO ES CONFIRMADO (Leandro, 7/12/2026: «si una vez dijo confirmado, ya está confirmado y
          // no hace más preguntas»): lo que manda del mismo pedido ya confirmado va a ese pedido, sin otro
          // resumen ni «¿Lo confirmo?» (con otro resumen, su «sí» armaba un segundo pedido)
          if (!ctx.deLaCaja && !ctx.archivo && !ctx.archivoUrl && !ctx.fija?.datosPago) {
            const enElConfirmado = await this.anotarEnElConfirmado(telefono, linea, input, ctx.textoCliente ?? '');
            if (enElConfirmado) {
              ctx.fallos?.set('__pedido_creado__', 1);
              out = enElConfirmado.out;
              if (ctx.fija && enElConfirmado.respuesta) { ctx.fija.texto = enElConfirmado.respuesta; ctx.fija.operacion = true; }
              break;
            }
          }
          out = await this.prepararPedido(telefono, linea, input, ctx.textoCliente, ctx.ultimoBot, ctx.ultimosCliente, ctx.ultimosBot, { casaEscribio: ctx.casaEscribio === true });
          ctx.fallos?.set('__preparado__', 1);
          // «RECIBIDO.» NO SE PISA (5/10/2026, mensaje 22 de Pablo): con un
          // comprobante registrado en este turno, el resumen se guarda pero al
          // cliente le va «Recibido.»; antes le volvía el resumen con «¿Lo confirmo?»
          if (ctx.fallos?.get('__comprobante__')) {
            out = { ...(out as any), aviso: 'Ya llegó un comprobante en este turno: el resumen quedó guardado, pero al cliente NO se lo muestres. La respuesta es exactamente "Recibido."' };
            break;
          }
          const prep: any = out;
          // EL SÍ CON UN CAMBIO CONFIRMA (Leandro, 5/12/2026: «no tiene que dar vueltas, no tiene que
          // volver a repetirle si lo confirma»; proceso-pedido.ts). Fabiana vio la Picada XXL, le
          // preguntaron «¿XL o XXL?» y contestó «Sí, XL, a la tarde voy a buscarla»: le volvió la
          // lista con «¿Lo confirmo?». Si contesta que sí al pedido que el bot le pasó y cambia algo,
          // el pedido queda confirmado con el cambio, sin otra vuelta. Lo que no hay, una fecha que no
          // se pudo tomar o un envío que pasa a retiro no se confirman sin que lo vea.
          // contestar lo que el resumen le preguntaba (retiro o envío, la dirección, o a nombre de quién) completa el pedido como un sí (12/12 y 13/12/2026)
          const yaConfirmo = input?.ya_confirmo === true || empiezaConSi(ctx.textoCliente ?? '') || prep?.completaLaEntrega === true || prep?.completaElNombre === true;
          if (prep?.cotizacionId && prep.anterior && yaConfirmo && !ctx.deLaCaja && !ctx.archivo && !ctx.archivoUrl && !ctx.fija?.datosPago) {
            // contesta al pedido que le pasó el bot (no una persona de la casa): su último «¿Lo confirmo?»
            // con ese total, aunque después le haya contestado algo o pedido la dirección (Caro, 7/12/2026:
            // «si una vez dijo confirmado, ya está confirmado y no hace más preguntas»; noContestaAlResumen)
            const delBot = (ctx.historial ?? []).filter((m: any) => m?.role === 'assistant' && !m?.de)
              .map((m: any) => typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((b: any) => b?.type === 'text' ? String(b.text ?? '') : '').join('\n') : '');
            const motivo = noEsUnSi(ctx.textoCliente ?? '')
              || noContestaAlResumen(delBot.length ? delBot : [String(ctx.ultimoBot ?? '')], Number(prep.anterior.total))
              // lo que no hay frena solo si todavía no se lo dijo (Nacho, 5/12/2026: el Chandon ya lo sabía)
              || (prep.faltaAlgoNuevo ? 'hay algo que no tenemos y no se lo dijimos' : '')
              || (prep.avisoFecha ? 'la fecha no se pudo tomar' : '')
              || (prep.pasoARetiro ? 'el envío pasó a retiro (mínimo o repartos completos)' : '')
              || (prep.faltaLaEntrega ? 'falta saber si retira o se lo enviamos, o la dirección' : '')
              || (prep.faltaElNombre ? 'falta saber a nombre de quién va' : '')
              || (await this.frenoParaConfirmarSolo(linea, telefono));
            if (motivo) {
              this.log.log(`el sí con un cambio de ${telefono} no confirma solo (${motivo}): va lo que cambió con «¿Lo confirmo?»`);
            } else {
              try {
                const creado = await this.crearPedido({ telefono, linea, confirmacion: ctx.textoCliente ?? '', modo: 'cambio', cotizacionId: prep.cotizacionId },
                  { agregado: { cambio: prep.cambio } });
                this.log.log(`pedido ${creado.codigoRetiro} confirmado con el cambio que pidió ${telefono} junto con el sí`);
                ctx.fallos?.set('__pedido_creado__', 1);
                out = { ...creado, aviso: `El cliente dijo que sí con un cambio: el pedido QUEDÓ CONFIRMADO con el cambio, código ${creado.codigoRetiro}. No llames a crear_pedido ni le pidas confirmación. La respuesta la arma el sistema.` };
                if (ctx.fija) { ctx.fija.texto = creado.respuesta; ctx.fija.operacion = true; }
                break;
              } catch (e: any) {
                this.log.warn(`el sí con un cambio de ${telefono} no alcanzó para confirmar (${e?.message ?? e}): va lo que cambió con «¿Lo confirmo?»`);
              }
            }
          }
          // EL DATO QUE FALTABA CONFIRMA (9/10/2026, cierre-con-dato.ts): si el cliente ya
          // vio esta misma lista con el total y solo faltaba el nombre o la dirección,
          // con ese dato el pedido queda confirmado acá, sin otro «¿Lo confirmo?».
          // Estricto; si algo no cumple o la base lo rechaza, sigue el resumen de siempre.
          if (prep?.cotizacionId && !ctx.archivo && !ctx.archivoUrl && !ctx.fija?.datosPago) {
            const cierre = cierraConElDato({
              textoCliente: ctx.textoCliente ?? '', ultimoBot: ctx.ultimoBot ?? '', ultimosBot: ctx.ultimosBot ?? [],
              cotizacion: { total: Number(prep.total), renglones: prep.renglones ?? [], tipo: input?.tipo, nombre: input?.nombre, direccion: input?.direccion, avisoFecha: prep.avisoFecha, hayFaltantes: prep.hayFaltantes },
            });
            if (cierre.ok) {
              const freno = await this.frenoParaConfirmarSolo(linea, telefono);
              if (freno) {
                this.log.warn(`el dato de ${telefono} cerraría el pedido, pero ${freno}: queda el «¿Lo confirmo?»`);
              } else {
                try {
                  const creado = await this.crearPedido({ telefono, linea, confirmacion: ctx.textoCliente ?? '', modo: 'dato', cotizacionId: prep.cotizacionId });
                  this.log.log(`pedido ${creado.codigoRetiro} confirmado con el dato que faltaba (${cierre.motivo}) de ${telefono}`);
                  ctx.fallos?.set('__pedido_creado__', 1);
                  out = { ...creado, aviso: `El cliente ya había visto la lista con el total y dio el dato que faltaba: el pedido QUEDÓ CONFIRMADO con el código ${creado.codigoRetiro}. No llames a crear_pedido ni le pidas confirmación.` };
                  if (ctx.fija) { ctx.fija.texto = creado.respuesta; ctx.fija.operacion = true; }
                  break;
                } catch (e: any) {
                  this.log.warn(`el dato de ${telefono} no alcanzó para confirmar directo (${e?.message ?? e}): queda el «¿Lo confirmo?»`);
                }
              }
            } else if (/nombre|direcci/i.test(String(ctx.ultimoBot ?? ''))) {
              this.log.log(`preparar_pedido de ${telefono} sin cierre por el dato: ${cierre.motivo}`);
            }
          }
          // el alias pedido en el mismo turno va dentro del resumen, antes de «¿Lo confirmo?»
          if (ctx.fija) { ctx.fija.texto = conDatosDePago((out as any).resumen, ctx.fija.datosPago); ctx.fija.operacion = true; }
          break;
        }
        case 'crear_pedido': {
          if (ctx.fallos?.get('__pedido_creado__') === 1) { out = { error: 'El pedido ya quedó confirmado en este turno: no crees otro. La respuesta al cliente la arma el sistema.' }; break; }
          // UN TURNO CON ARCHIVO NO CREA POR EL «SÍ» (5/10/2026, revisión): un PDF
          // con «Sí, ahí va la transferencia» creaba el pedido por el modo 'si',
          // sin la nota de la transferencia y diciéndole «Se abona al retirar» al
          // que acababa de pagar; y uno que no coincide no tiene que crear nada
          // (decisión de Leandro). Lo crea derivar_pago, si el monto coincide.
          if (ctx.archivo && tipoLinea === 'pedidos') { out = { error: 'NO se creó el pedido: este mensaje trae un archivo. Si es el comprobante del pago, llamá derivar_pago (comprobante_enviado): si el monto coincide con el resumen, el sistema confirma el pedido solo. No llames crear_pedido en este turno.' }; break; }
          // el sí al resumen, o el mismo nombre o dirección que ya tiene (9/10/2026; la regla única
          // de cierre-con-dato.ts). El dato solo vale contestando el último «¿Lo confirmo?» y si en
          // este turno no se armó otro resumen: ese el cliente todavía no lo vio.
          // el resumen que se armó en ESTE turno el cliente todavía no lo vio: ni un sí ni el dato lo confirman
          if (ctx.fallos?.get('__preparado__') === 1) { out = { error: 'NO se creó el pedido: en este turno armaste otro resumen y el cliente todavía no lo vio. Le va ese resumen con «¿Lo confirmo?»; esperá su respuesta.' }; break; }
          // (4/12/2026) una persona de la casa escribió después del resumen: lo que dijo ella pudo cambiar
          // el pedido (otro producto, otra cantidad, «sí hay», otra entrega). Confirmar ese resumen era
          // confirmar la lista con el error que ella corrigió.
          if (unaPersonaCorrigioElResumen(ctx.historial)) { out = { error: 'NO se creó el pedido: después del resumen escribió una persona de la casa y lo que dijo ella es lo acordado. Armá el pedido de nuevo con preparar_pedido con lo que dijo ella (productos, cantidades, «sí hay», entrega) y devolvé ese resumen tal cual: ese es el que se confirma.' }; break; }
          const ultimoEsLoConfirmo = RE_LO_CONFIRMO.test(ctx.ultimoBot ?? '');
          const puedeDato = ultimoEsLoConfirmo && pareceAceptacion(ctx.textoCliente ?? '');
          // EL SÍ LO DECIDE EL MODELO, QUE LEYÓ EL MENSAJE ENTERO (Leandro, 5/12/2026: «no tiene que
          // volver a repetirle si lo confirma»). «Perfecto. Mañana a las 9 retiro» o «Sí. ¿Dónde están
          // ubicados?» confirman: acá solo se frena lo que dice que no (noEsUnSi), y la base lo vuelve
          // a mirar. Antes valía solo el sí limpio y todo lo demás volvía a pasar la lista.
          const motivoNo = noEsUnSi(ctx.textoCliente ?? '');
          if (motivoNo && !puedeDato) {
            out = { error: `NO se creó el pedido: el mensaje no acepta el pedido (${motivoNo}). Contestale lo que dijo en una línea, sin volver a pasar el pedido.` };
            break;
          }
          // el «¿Lo confirmo?» al que contesta: el último del bot, aunque en el medio haya escrito una
          // persona de la casa o el bot haya contestado una pregunta (sin otro precio después)
          const loConfirmoPropio = (() => {
            const ms = (ctx.historial ?? []).slice(-8);
            for (let i = ms.length - 1; i >= 0; i--) {
              const m: any = ms[i];
              if (m?.role !== 'assistant' || m?.de) continue;
              const t = String(m.content ?? '');
              if (RE_LO_CONFIRMO.test(t)) return t;
              if (/\$\s?\d/.test(t)) return '';
            }
            return '';
          })();
          const presentadoAlCliente = ultimoEsLoConfirmo ? (ctx.ultimoBot ?? '') : (loConfirmoVigente(ctx.historial ?? [], ctx.textoCliente ?? '') || loConfirmoPropio || (ctx.ultimoBot ?? ''));
          // un sí con algo más vale solo contestando un pedido que el bot le pasó con «¿Lo confirmo?»
          // (la dirección que pidió el bot, «Juana de Arco 7450, mandámelo tipo 12», no es un sí al pedido)
          if (aceptaElResumen(ctx.textoCliente ?? '', null, { estricto: false }).modo !== 'si' && !puedeDato && !RE_LO_CONFIRMO.test(presentadoAlCliente)) {
            out = { error: 'NO se creó el pedido: falta confirmación inequívoca al resumen. Usá preparar_pedido y esperá la aceptación del cliente.' };
            break;
          }
          // lo que sumó a su sí: el dato va al pedido; la respuesta a su pregunta, sin precios que no
          // salieron de una herramienta ni teléfonos (lo demás de la respuesta lo arma el sistema)
          const nota = String(input?.nota ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
          let respuestaPregunta = String(input?.respuesta ?? '').replace(/\s+/g, ' ').trim();
          if (respuestaPregunta) {
            const importesDelTurno = new Set<number>();
            for (const raw of ctx.salidas ?? []) { try { for (const n of importesDeHerramienta(JSON.parse(raw))) importesDelTurno.add(n); } catch { /* sin datos */ } }
            if (respuestaPregunta.length > 240 || RE_LO_CONFIRMO.test(respuestaPregunta) || /\d{6,}|•/.test(respuestaPregunta) || importesDelTexto(respuestaPregunta).some((n) => !importesDelTurno.has(n))) {
              this.log.warn(`la respuesta que acompaña la confirmación de ${telefono} no sale (larga, con la lista, un teléfono o un precio sin fuente): «${respuestaPregunta.slice(0, 120)}»`);
              respuestaPregunta = '';
            }
          }
          try {
            out = await this.crearPedido({ telefono, linea, confirmacion: ctx.textoCliente ?? '', resumenPresentado: presentadoAlCliente },
              { estricto: false, recienPreguntado: ultimoEsLoConfirmo && ctx.charlaViva === true && (ctx.historial ?? []).slice(-1)[0]?.role === 'assistant', aceptaDato: puedeDato,
                presentadoEn: ultimoEsLoConfirmo && (ctx.historial ?? []).slice(-1)[0]?.role === 'assistant' ? ctx.convActualizadoEn : undefined,
                ...(nota || respuestaPregunta ? { agregado: { nota, respuesta: respuestaPregunta } } : {}) });
          } catch (e: any) {
            const falta = String(e?.message ?? '');
            if (falta === FALTA_EL_NOMBRE) {
              // (13/12/2026) un sí pelado («Sí», «Dale») a un pedido sin nombre recibe la pregunta, fija; si
              // con el sí dijo algo más («Sí, a nombre de Marcela»), lo lee el modelo y lo pasa a preparar_pedido
              if (aceptaElResumen(ctx.textoCliente ?? '').modo !== 'si') { out = { error: `${falta}. Si en este mensaje dijo a nombre de quién: preparar_pedido con ese nombre y ya_confirmo true (queda confirmado). Si no lo dijo, contestale solo «${PREGUNTA_EL_NOMBRE}».` }; break; }
              out = { ok: false, aviso: `${falta}: el sistema se lo pregunta. Cuando conteste, preparar_pedido con ese nombre y ya_confirmo true (queda confirmado). La respuesta la arma el sistema.` };
              if (ctx.fija) { ctx.fija.texto = PREGUNTA_EL_NOMBRE; ctx.fija.operacion = true; }
              break;
            }
            if (falta === FALTA_LA_DIRECCION || falta === FALTA_LA_ENTREGA) {
              // (12/12/2026) un sí pelado («Si efectivo») recibe la pregunta, fija; si con el sí dijo la
              // entrega («Sí, lo retiro», «Sí, a Lote 509»), la lee el modelo y la pasa a preparar_pedido
              const pregunta = falta === FALTA_LA_DIRECCION ? PIDE_LA_DIRECCION : preguntaRetiraOEnvio();
              const loDijo = falta === FALTA_LA_DIRECCION ? /\d/.test(ctx.textoCliente ?? '') : pideRetirar(ctx.textoCliente ?? '') || /\b(?:env[ií]\w*|mand\w*|tra[eé]\w*|llev\w*|domicilio|delivery)\b/i.test(ctx.textoCliente ?? '');
              if (loDijo) { out = { error: `${falta}. En este mensaje lo dijo: preparar_pedido con ese tipo${falta === FALTA_LA_DIRECCION ? ', domicilio y esa dirección' : ' (y la dirección si es envío)'} y ya_confirmo true: queda confirmado.` }; break; }
              out = { ok: false, aviso: `${falta}: el sistema se lo pregunta. Cuando conteste, preparar_pedido con eso y ya_confirmo true (queda confirmado). La respuesta la arma el sistema.` };
              if (ctx.fija) { ctx.fija.texto = pregunta; ctx.fija.operacion = true; }
              break;
            }
            if (/cambió algo con su sí/.test(String(e?.message ?? ''))) { out = { error: String(e.message) }; break; }
            if (/falta confirmación inequívoca/.test(String(e?.message ?? ''))) { out = { error: 'NO se creó el pedido: falta confirmación inequívoca al resumen. Usá preparar_pedido y esperá la aceptación del cliente.' }; break; }
            throw e;
          }
          // la cotización había vencido y al recotizar cambió el precio: va el resumen nuevo, una vez
          if ((out as any)?.recotizado) {
            out = { ...(out as any), aviso: 'La cotización había vencido y al recotizarla cambió el precio o el pedido, o los repartos de ese día ya están completos y pasó a retiro: al cliente le va el resumen nuevo con «¿Lo confirmo?». No crees el pedido en este turno.' };
            if (ctx.fija) { ctx.fija.texto = conDatosDePago((out as any).respuesta, ctx.fija.datosPago); ctx.fija.operacion = true; }
            break;
          }
          ctx.fallos?.set('__pedido_creado__', 1);
          // el alias que pidió en el mismo turno (derivar_pago) no se pisa
          // el «el alias te llega cuando esté listo» no se repite si la confirmación ya lo dice (21/11/2026)
          if (ctx.fija) { ctx.fija.texto = ctx.fija.datosPago && !String((out as any).respuesta).includes(ctx.fija.datosPago) ? `${(out as any).respuesta}\n\n${ctx.fija.datosPago}` : (out as any).respuesta; ctx.fija.operacion = true; }
          break;
        }
        case 'estado_pedido':
          out = await this.estadoPedido(String(input.codigo ?? input.id ?? ''), telefono);
          break;
        case 'cancelar_pedido':
          out = await this.cancelarPedidoDelCliente(telefono, String(input.codigo ?? input.id ?? ''), linea);
          break;
        case 'estado_local': {
          const est: any = await this.estadoAtencion();
          // hasta las 19:45 se toman pedidos con envío para el mismo día (Leandro, 1/12/2026);
          // la hora y el día en que sale los calcula la base, acá no se escribe ninguna
          out = { ...est, aclaracion: 'Los pedidos con envío para el MISMO DÍA se toman hasta la hora de reparto.pedidos_para_hoy_hasta: si preguntan hasta qué hora pueden pedir para hoy, decí esa hora. Lo que se pide después sale el día que dice reparto.si_pide_ahora_sale: decilo con ese día. Se puede pedir a cualquier hora; la hora de corte es solo para que salga el mismo día. No es la hora en que termina el reparto ni la hora de entrega: no prometas una hora exacta.' };
          break;
        }
        case 'cotizar_pedido': {
          // (3/12/2026) sin «todavía no pases precios»: el pedido se cotiza entero al llegar (proceso-pedido.ts)
          out = await this.cotizarPedido(
            (input.items ?? []).map((i: any) => ({ sku: String(i.sku), cantidad: Number(i.cantidad) })),
            telefono,
            // SOLO el último mensaje del cliente: mirando los últimos tres, una
            // variedad nombrada dos turnos atrás ("rubia", "ipa") bloqueaba una
            // cotización legítima y la charla terminaba sin total (ronda 11)
            { textoCliente: (ctx.ultimosCliente ?? []).slice(-1)[0] ?? ctx.textoCliente ?? '', ultimosBot: ctx.ultimosBot, dichos: ctx.ultimosCliente },
          );
          for (const it of ((out as any)?.renglones ?? [])) if (it?.sku && !it.error) skusVistosEnTurno.add(String(it.sku));
          // la última cotización del turno: con ella el candado arma la lista si la respuesta da un total sin ella.
          // Solo si está COMPLETA: con faltantes o un reemplazo sin aceptar, el total es parcial y no se arma nada
          {
            const cot: any = out;
            const completa = !!cot && !cot.error && !cot.hayFaltantes && !cot.reemplazoSinConfirmar && Array.isArray(cot.renglones) && cot.renglones.length > 0
              && cot.renglones.every((r: any) => !r?.error && !r?.reemplazo_no_confirmado && r?.alcanzaElStock !== false && r?.renglon);
            ctx.cotizacion = completa ? cot : undefined;
          }
          break;
        }
        case 'registrar_proveedor':
          out = await this.registrarProveedor(linea, telefono, {
            nombre: input.nombre ? String(input.nombre) : undefined,
            oferta: String(input.oferta ?? ''),
            urgente: input.urgente === true,
          });
          break;
        case 'derivar_pago': {
          const motivo = String(input.motivo ?? '').trim();
          if (!motivo) { out = { error: 'derivar_pago necesita el motivo: de qué pago se trata. Si el cliente NO habló de plata, no la llames.' }; break; }
          // un tema de pago ya derivado en esta conversación no se vuelve a derivar: se repite el número
          const monto = Number(input.monto) || 0;
          const tipoPago = String(input.tipo ?? 'consulta');
          // EL MISMO COMPROBANTE, AVISADO DE NUEVO (5/10/2026, Pablo: «Ahí te pase
          // el comprobante de tranfernacia» sin archivo). Si ya hay un pago abierto
          // de este chat (mismo monto si lo hay, últimas 2 h), no se registra otra
          // fila ni sale otro WhatsApp a administración. Un archivo nuevo siempre se registra.
          // «llegó un archivo» se decide por el archivo del turno, no por su copia
          // pública: si guardarla falló, el comprobante nuevo igual se registra
          // (5/10/2026, revisión)
          if (tipoPago === 'comprobante_enviado' && !ctx.archivo && !ctx.archivoUrl && await comprobanteYaRegistrado(this.db, linea, telefono, monto)) {
            out = { derivado: true, yaRegistrado: true, aviso: 'Ese comprobante ya está en administración. Respondé exactamente "Recibido."' };
            if (ctx.fija && ctx.fallos?.get('__pedido_creado__') !== 1) ctx.fija.texto = await respuestaAlComprobanteRepetido(this.db, linea, telefono, ctx.ultimoBot ?? ctx.ultimosBot?.[0] ?? '');
            // también es un turno de comprobante: un preparar_pedido después no
            // pisa el «Recibido.» con el resumen de nuevo (5/10/2026)
            ctx.fallos?.set('__comprobante__', 1);
            break;
          }
          const { data: yaDeriv } = await this.db.from('alertas_internas').select('id').eq('tipo', 'pago').filter('referencia->>telefono', 'eq', telefono).gte('creada_en', new Date(Date.now() - 10 * 60_000).toISOString()).limit(1).maybeSingle();
          // un comprobante nuevo siempre se registra aunque el tema ya esté avisado;
          // una consulta repetida no se vuelve a anunciar
          // quiere_pagar no se corta acá (6/10/2026, revisión): el alias es un dato de
          // la casa, y si no está cargado se pide en silencio (derivarPago); antes, a
          // los 5 min de «¿les llegó la transferencia?», «pasame el alias» quedaba sin alias
          // (un comprobante con archivo es nuevo aunque no se lea el monto, 10/10/2026)
          if (yaDeriv && tipoPago !== 'quiere_pagar' && !(tipoPago === 'comprobante_enviado' && (monto > 0 || !!ctx.archivo || !!ctx.archivoUrl))) {
            // 6/10/2026: sin «decile que administración le confirma por acá»; si no queda nada más, «Recibido.»
            out = { derivado: true, aviso: 'Administración ya tiene este mismo tema desde hace un momento. Al cliente no le digas nada de eso (ni que avisaste, ni que le van a confirmar) ni le des ningún número: contestá solo lo nuevo de su mensaje; si no hay nada nuevo, el sistema le contesta «Recibido.».' };
            if (ctx.fija) ctx.fija.pagoEnAdministracion = true;
            break;
          }
          // un comprobante se registra UNA vez por turno: el modelo a veces llama
          // la herramienta varias veces seguidas y a administración le llegaban
          // avisos repetidos del mismo pago (banco de pruebas, 23/9/2026)
          if (tipoPago === 'comprobante_enviado' && ctx.fallos?.get('__comprobante__')) {
            out = { derivado: true, aviso: 'Este comprobante ya quedó registrado y avisado en este turno. No llames más derivar_pago. Respondé exactamente "Recibido."' };
            // si el comprobante ya creó el pedido, su confirmación no se pisa
            if (ctx.fija && ctx.fallos?.get('__pedido_creado__') !== 1) ctx.fija.texto = 'Recibido.';
            break;
          }
          // (la marca de «comprobante ya registrado en el turno» se pone DESPUÉS de registrarlo,
          // abajo: puesta antes, si faltaba el nombre, el reintento con de_quien se tomaba como
          // repetido y el pago no llegaba nunca a administración; 10/10/2026)
          // EL COMPROBANTE CONFIRMA EL PEDIDO (decisión de Leandro, 5/10/2026): el
          // archivo vino en ESTE turno y es de un resumen que el cliente vio con
          // «¿Lo confirmo?», por el total de lista o el de efectivo. Las guardas
          // están en pago-confirma.ts; si alguna falla, todo sigue como siempre.
          const candidatoAPedido = tipoPago === 'comprobante_enviado' && tipoLinea === 'pedidos' && !!ctx.archivo && ctx.fallos?.get('__pedido_creado__') !== 1;
          // ¿ya era cliente ANTES de que la RPC lo cree con el pedido? (ver sinCobranza, abajo)
          const eraCliente = candidatoAPedido ? await this.identificarCliente(telefono).then((i: any) => !!i?.existe, () => true) : true;
          const porComprobante = candidatoAPedido
            ? await pedidoPorComprobante({
                db: this.db, telefono, linea, montoDelModelo: monto,
                ultimosBot: ctx.ultimosBot ?? (ctx.ultimoBot ? [ctx.ultimoBot] : []), historial: ctx.historial, textoCliente: ctx.textoCliente ?? '',
                preparoEnElTurno: ctx.fallos?.get('__preparado__') === 1,
                leerImporte: () => (ctx.archivo ? leerImporteDelComprobante(this.claude, MODELO_BOT, ctx.archivo) : Promise.resolve(null)),
                crear: (d) => this.crearPedido({ telefono, linea, confirmacion: ctx.textoCliente ?? '', modo: 'comprobante', monto: d.monto, cotizacionId: d.cotizacionId }),
                log: this.log,
              }).catch((e: any) => { this.log.warn(`pedido por comprobante de ${telefono} falló: ${e?.message ?? e}`); return null; })
            : null;
          if (porComprobante?.creado) {
            ctx.fallos?.set('__pedido_creado__', 1);
            if (ctx.fija) { ctx.fija.texto = porComprobante.creado.respuesta; ctx.fija.operacion = true; }
          }
          // el cliente que no existía lo acaba de crear la RPC con el pedido: el
          // pago va con el pedido, no a «Cobros a ingresar» (si se aprobaba, le
          // quedaba saldo a favor y el pedido seguía por cobrar; 5/10/2026, revisión)
          const sinCobranza = !!porComprobante?.creado && !eraCliente;
          // el aviso a administración sale igual, UNA vez, y dice si el monto coincide con el pedido
          const motivoParaAdministracion = porComprobante?.nota ? `${porComprobante.nota} ${motivo}` : motivo;
          try {
            out = await this.derivarPago(linea, telefono, motivoParaAdministracion, {
              monto, tipo: tipoPago, comprobanteUrl: ctx.archivoUrl, dichoPorElCliente: ctx.textoCliente, deQuien: input.de_quien ? String(input.de_quien).slice(0, 120) : undefined, sinCobranza,
              // ¿hay un resumen esperando el «sí»? (en este turno o el último mensaje): el alias espera al «listo»
              hayResumen: ctx.fallos?.get('__preparado__') === 1 || !!(ctx.fija?.operacion && ctx.fija?.texto && RE_LO_CONFIRMO.test(ctx.fija.texto)),
              ultimoBot: ctx.ultimoBot,
              // lo que dijo la casa, lo más nuevo primero: ahí está la lista con el total (pago-recibido.ts)
              delBot: ctx.historial?.length
                ? ctx.historial.filter((m: any) => m?.role === 'assistant').map((m: any) => ({ texto: String(m.content ?? ''), en: m.en ?? null })).reverse().slice(0, 8)
                : (ctx.ultimosBot ?? []).map((texto) => ({ texto })),
              charlaViva: ctx.charlaViva === true,
            });
          } catch (e: any) {
            // con el pedido ya creado, su confirmación llega al cliente igual
            if (!porComprobante?.creado) throw e;
            this.log.error(`el pedido ${porComprobante.creado.codigo} se creó por el comprobante de ${telefono}, pero el aviso a administración falló: ${e?.message ?? e}`);
            out = { derivado: false };
          }
          if (porComprobante?.creado) {
            out = { ...(out as any), pedidoCreado: porComprobante.creado.codigo, aviso: `El comprobante coincide con el resumen: el pedido ${porComprobante.creado.codigo} quedó confirmado y la respuesta al cliente la arma el sistema. No llames preparar_pedido ni crear_pedido.` };
          }
          if (tipoPago === 'comprobante_enviado' && ((out as any)?.derivado || porComprobante?.creado)) ctx.fallos?.set('__comprobante__', 1);
          // un comprobante se contesta con una palabra, y la pone el código (si
          // el pedido quedó creado en este turno, va su confirmación). Si no se pudo
          // registrar porque falta de quién es el pago, no hay «Recibido.»: va la
          // pregunta del modelo («¿A nombre de quién figura la transferencia?», 10/10/2026)
          if (tipoPago === 'comprobante_enviado' && ctx.fija && !(out as any)?.faltaIdentidad && ctx.fallos?.get('__pedido_creado__') !== 1) ctx.fija.texto = 'Recibido.';
          // CONSULTA O RECLAMO DE UN PAGO (5/10/2026, revisión): derivarPago le
          // pedía al modelo «Recibido, le confirmo por acá.», que la red de
          // respaldo tomaba como promesa y abría OTRA consulta. Administración ya
          // quedó avisada y al cliente no se le anuncia (6/10/2026): se contesta lo
          // demás y, si no hay nada más, «Recibido.» (regla del 23/9/2026). No
          // cuenta como «la» consulta interna del turno: si el cliente pregunta
          // otra cosa que hay que consultar, se consulta igual.
          // (reclamo_pago y proveedor_factura van por la consulta silenciosa desde el 10/10/2026: abajo)
          if ((out as any)?.derivado && ctx.fija && tipoPago === 'consulta') {
            ctx.fija.pagoEnAdministracion = true;
          }
          // quiere transferir y la casa no tiene el alias cargado, un reclamo de pago o la
          // factura de un proveedor: se le consulta a administración en silencio (6/10/2026;
          // antes «Le paso los datos por acá en un rato.»). Cuenta como una consulta del turno.
          if ((out as any)?.consultaSilenciosa && ctx.fija) {
            ctx.fija.consultaPendiente = true;
            anotarTemaDeConsulta(ctx.fija, (out as any).consultaSilenciosa);
          }
          if ((out as any)?.respuestaFija && ctx.fija) {
            // EL ALIAS Y EL TOTAL JUNTOS (5/10/2026, mensaje 16 de Pablo): con un
            // resumen en el turno, los datos de pago van adentro, antes de «¿Lo
            // confirmo?»; sin resumen, como siempre. Si después llega el
            // resumen, preparar_pedido los mete (ctx.fija.datosPago).
            const datos = datosDePagoParaResumen(out as any);
            ctx.fija.datosPago = datos;
            if (ctx.fija.operacion && ctx.fija.texto && RE_LO_CONFIRMO.test(ctx.fija.texto)) ctx.fija.texto = conDatosDePago(ctx.fija.texto, datos);
            else if (ctx.fallos?.get('__pedido_creado__') === 1 && ctx.fija.texto) {
              if (!ctx.fija.texto.includes(datos)) ctx.fija.texto = `${ctx.fija.texto}\n\n${String((out as any).respuestaFija)}`;
            }
            else ctx.fija.texto = String((out as any).respuestaFija);
          }
          break;
        }
        case 'consultar_interno': {
          const area = String(input.area ?? 'local');
          const consulta = String(input.consulta ?? '').trim();
          const direccion = String(input.direccion ?? '').trim();
          // de qué se trata (uso interno desde el 6/10/2026: junta la misma consulta y
          // encabeza la respuesta del área al cliente, «Sobre <tema>: …»)
          const tema = String(input.tema ?? '').trim();
          if (!consulta) { out = { error: 'consultar_interno necesita la consulta concreta.' }; break; }
          // lo que la caja ya contestó no se vuelve a preguntar; con `falta`, una sola repregunta (28/11/2026)
          out = await this.consultarInterno(linea, telefono, area, consulta, direccion, ctx.archivoUrl, tema, { falta: String(input.falta ?? '').trim() || undefined, noRepetirContestada: true });
          if ((out as any)?.consultado && ctx.fija) {
            ctx.fija.consultaPendiente = true;
            // al cliente no se le avisa ni una ni otra (6/10/2026); el tema sirve para no repetirla
            anotarTemaDeConsulta(ctx.fija, out as any);
          }
          break;
        }
        case 'nota_interna': {
          const nota = String(input.nota ?? '').trim();
          // misma consulta en 10 minutos → no se duplica
          const { data: notaPrev } = nota ? await this.db.from('bot_notas_equipo').select('id, nota').eq('telefono', telefono).gte('creada_en', new Date(Date.now() - 30 * 60_000).toISOString()).order('creada_en', { ascending: false }).limit(3) : { data: [] };
          const repetida = (notaPrev ?? []).some((n: any) => String(n.nota).toLowerCase().includes(nota.toLowerCase().slice(0, 30)) || this.parecidas(String(n.nota), nota));
          // 6/10/2026 (revisión, consulta silenciosa): al cliente no se le dice que algo
          // quedó anotado ni que lo ve el equipo; si espera un dato, eso es consultar_interno
          if (repetida) { out = { ok: false, duplicada: true, aviso: 'Esa nota YA estaba anotada de antes: NO se guardó nada nuevo. Al cliente no le digas que quedó anotada ni que el equipo lo va a ver: seguí con lo suyo. Si espera un dato que no tenés, eso va por consultar_interno, sin decírselo.' }; break; }
          if (nota) {
            await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota });
            const cfg = await this.lineas.config(linea);
            await this.insertarAlerta({ para_usuario: cfg?.avisar_proveedores_a ?? null, tipo: 'nota_bot', titulo: `Consulta de ${await this.nombreDeContacto(telefono)}`, detalle: nota, referencia: { linea, telefono } });
          }
          out = { ok: !!nota, guardada: !!nota, aviso: nota ? 'Nota registrada para el equipo. Al cliente no le digas que quedó anotada, que avisaste ni que el equipo lo va a ver: vos seguís atendiendo lo suyo. Si el cliente espera un dato que no tenés, la nota no alcanza: llamá consultar_interno (area administracion) y al cliente no le digas nada de eso.' : 'NO se guardó nada: la nota venía vacía. No digas que quedó anotado.' };
          break;
        }
        case 'no_contestar': {
          // EL SILENCIO LO DECIDE EL CÓDIGO (21/10/2026). El modelo pide no contestar y acá se
          // acepta o se rechaza: un mensaje que pide algo que la casa vende se contesta siempre,
          // aunque le hable a Jackie (la clienta del lote 112 quedó sin su pedido el 21/10)
          const motivo = String(input.motivo ?? '');
          const delCliente = String(ctx.textoCliente ?? '').replace(/\[[^\]]*\]/g, ' ');
          const ultimo = String(ctx.ultimoBot ?? '').trim();
          // (2/12/2026) también lo que la casa dijo antes, desde el mensaje anterior del cliente
          const pendiente = ctx.pendienteDeLaCasa?.length ? ctx.pendienteDeLaCasa : [ultimo];
          // (3/12/2026) la pregunta que hizo una persona del equipo no obliga al bot a contestar: la contesta ella
          const delBot = ctx.pendienteDelBot ?? pendiente;
          // (revisión del 21/10/2026) con una foto o un PDF no se acepta (salvo a un proveedor): lo que
          // pide está en el archivo; y la lista o un ofrecimiento del bot esperan un sí, como una pregunta
          const ok = aceptaNoContestar(motivo, delCliente, {
            esProveedor: !!ctx.esProveedor?.(),
            conArchivo: !!ctx.archivo,
            botDejoPregunta: delBot.some((m) => dejaPregunta(m) || botOfrecioAlgo(m)),
          });
          // rechazada, cuenta como una falla de la herramienta: si insiste, a la segunda se le
          // ordena parar y a la tercera la vuelta va sin herramientas (como cualquier otra)
          if (!ok.ok) throw new Error(motivo === 'cierre'
            ? `no_contestar no se acepta: ${ok.porque}. Contestale lo que corresponde (si te dio por completa la lista, cotizala; si te dijo que sí, seguí con eso).`
            : `no_contestar no se acepta: ${ok.porque}. Es un cliente y espera respuesta: contestale vos lo que pide, aunque le hable por su nombre a alguien de la casa (si saluda a una persona, aclarás una sola vez que atiende Emilia).`);
          if (ctx.fija) ctx.fija.silencio = { motivo: motivo as MotivoDeSilencio, paraQuien: String(input.para_quien ?? '').trim(), resumen: String(input.resumen ?? '').trim() };
          this.log.log(`no_contestar (${motivo}) para ${telefono}: este mensaje no se contesta`);
          out = { ok: true, aviso: 'Aceptado: este mensaje no lleva respuesta. No escribas nada más.' };
          break;
        }
        case 'derivar_a_humano':
          out = await this.derivarAHumano(linea, telefono, String(input.motivo ?? ''), input.urgente === true);
          if (ctx.fija) ctx.fija.derivada = true;
          break;
        case 'generar_link_pago': {
          out = await this.linkDelPedido(telefono, String(input.codigo ?? ''));
          if (ctx.fija) { ctx.fija.texto = `Total: $${pesos((out as any).monto)}. ${(out as any).url}`; ctx.fija.operacion = true; }
          break;
        }
        case 'consultar_cava':
          out = await this.consultarCava({
            tipo: input.tipo ? String(input.tipo) : undefined,
            cepa: input.cepa ? String(input.cepa) : undefined,
            precioMin: input.precioMin != null ? Number(input.precioMin) : undefined,
            precioMax: input.precioMax != null ? Number(input.precioMax) : undefined,
            buscar: input.buscar ? String(input.buscar) : undefined,
          }, telefono);
          for (const it of ((out as any)?.items ?? [])) if (it?.sku) skusVistosEnTurno.add(String(it.sku));
          break;
        default:
          throw new Error(`Herramienta desconocida: ${block.name}`);
      }
      const contenido = JSON.stringify(out);
      ctx.salidas?.push(contenido);
      return { type: 'tool_result', tool_use_id: block.id, content: contenido };
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'error';
      this.log.warn(`Herramienta ${block.name} falló: ${msg}`);
      // la misma herramienta fallando una y otra vez en el mismo turno (ronda 8:
      // crear_pedido ×8 por el nombre de quien recibe) no se resuelve insistiendo:
      // a la segunda se le ordena parar y contestarle al cliente
      const n = (ctx.fallos?.get(block.name) ?? 0) + 1;
      ctx.fallos?.set(block.name, n);
      let freno = n >= 2 ? ` YA FALLÓ ${n} VECES EN ESTE TURNO: no vuelvas a llamar a ${block.name} ahora. Contestale al cliente pidiendo exactamente el dato que falta (o explicando qué no se puede), y recién en el próximo mensaje volvé a intentar.` : '';
      // crear_pedido atascado con el cliente ya confirmado (ronda 8: 25 rechazos,
      // 4 confirmaciones, 0 pedidos): el carrito NO se pierde. Queda una nota
      // estructurada para el local y el cliente recibe una salida honesta.
      if (block.name === 'crear_pedido' && n === 2 && tipoLinea === 'pedidos') {
        try {
          const nota = await this.notaDePedidoSinCargar(`PEDIDO NO CARGADO: el cliente lo confirmó y no entró (${msg.slice(0, 120)})`, input);
          const hace10 = new Date(Date.now() - 10 * 60_000).toISOString();
          const { data: prev } = await this.db.from('bot_notas_equipo').select('id').eq('telefono', telefono).like('nota', 'PEDIDO NO CARGADO%').gte('creada_en', hace10).limit(1).maybeSingle();
          if (!prev) {
            await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota });
            const cfg = await this.lineas.config(linea);
            await this.insertarAlerta({ para_usuario: cfg?.avisar_proveedores_a ?? null, tipo: 'derivacion', titulo: `Pedido confirmado SIN cargar de ${await this.nombreDeContacto(telefono)}`, detalle: nota, referencia: { linea, telefono } });
          }
          // y sale por WhatsApp a administración (regla del 3/10/2026), sin
          // depender de cómo redacte el bot la respuesta: es el caso en que más
          // falta hace avisar (encolar ya descarta repetidos por chat)
          await this.encolarPedidoSinCargar(linea, telefono, nota);
          // 6/10/2026: sin «doy aviso al sector correspondiente»; el aviso ya salió (encolarPedidoSinCargar, arriba)
          freno += ` Ya quedó una nota para el local con todos los datos del pedido (ítems, modalidad, dirección, quien recibe) y el aviso a administración salió. Decile al cliente exactamente: "${TEXTO.PEDIDO_SIN_CARGAR}" NO digas que el pedido está confirmado ni cargado, ni que avisás a nadie o que le van a confirmar, y no le vuelvas a pedir confirmación.`;
        } catch (e2: any) { this.log.warn(`no pude dejar la nota del pedido no cargado: ${e2?.message ?? e2}`); }
      }
      return { type: 'tool_result', tool_use_id: block.id, content: `Error: ${msg}${freno}`, is_error: true };
    }
  }

  // --- Línea PEDIDOS ---

  // Identifica al cliente por su teléfono de WhatsApp (para personalizar y atribuir).
  //
  // QUIÉN ESCRIBE Y SU CUENTA CORRIENTE (26/11/2026). Leandro: «necesito que el sistema reconozca
  // las personas que tengan cuenta corriente así el bot puede gestionar el pedido». Cristina
  // (St Thomas 470) pidió pagar con cuenta corriente y el bot dijo que no figuraba. Dos causas:
  //  1. la charla llega con un @lid (un número de WhatsApp que no es el teléfono): se buscaba
  //     con ese número y no aparecía nadie. Ahora también con el teléfono real que se aprendió
  //     para ese @lid (bot_contactos.telefono_real), como hace esNumeroDelEquipo;
  //  2. la cuenta es de la casa («St Thomas 470 (Salvador)») y quien escribe es otra ficha. Ahora
  //     una persona puede estar unida a la cuenta de otra (clientes.cuenta_corriente_de) y compra
  //     a esa cuenta (cuentaCorrienteDe, en identificar-cliente.ts).
  //
  // POR LA DIRECCIÓN (26/11/2026, Leandro: «que todos los clientes que tengan cuenta corriente sean
  // reconocidos también por su dirección»): si por el teléfono no aparece una cuenta, se busca la
  // de la casa que nombran la dirección dicha (`extra.direccion`), el nombre de su ficha, el de su
  // WhatsApp o la dirección de su último pedido. Reconocida así, vale solo con envío a esa casa
  // (porDireccion; lo controla crearPedido).
  async identificarCliente(telefono: string, extra: { direccion?: string } = {}): Promise<{
    existe: boolean; clienteId?: string; nombre?: string; tipo?: string; verificado?: boolean; mayorista?: boolean; ctaCte?: boolean; saldoCtaCte?: number;
    cuentaCorriente?: { titularId: string; titular: string; propia: boolean; comoPaga: string; porDireccion?: string };
    ultimoEnvio?: { direccion: string; nombre?: string };
  }> {
    const { data: contacto } = await this.db.from('bot_contactos').select('telefono_real, nombre_wa').eq('telefono', telefono).maybeSingle();
    const colas = [...new Set([...this.candidatosDeTelefono(telefono, (contacto as any)?.telefono_real), cola10(telefono)])]
      .filter((c) => c.length >= 8);
    let ficha: any = null;
    for (const cola of colas) {
      const { data } = await this.db
        .from('clientes')
        .select('id, nombre, tipo, verificado, mayorista, cta_cte_habilitada, saldo_cta_cte, telefono, cuenta_corriente_de')
        .ilike('telefono', `%${cola}%`)
        .limit(5);
      ficha = fichaDelQueEscribe((data ?? []) as any[]);
      if (ficha) break;
    }
    const titular = ficha?.cuenta_corriente_de && !ficha.cta_cte_habilitada
      ? ((await this.db.from('clientes').select('id, nombre, razon_social, cta_cte_habilitada, saldo_cta_cte').eq('id', ficha.cuenta_corriente_de).maybeSingle()).data as any)
      : null;
    const porTelefono = ficha ? cuentaCorrienteDe(ficha, titular) : null;
    let cuentaCorriente: { titularId: string; titular: string; propia: boolean; comoPaga: string; porDireccion?: string } | undefined;
    let saldo = 0;
    if (porTelefono) {
      cuentaCorriente = { titularId: porTelefono.titularId, titular: porTelefono.titular, propia: porTelefono.propia, comoPaga: TEXTO_PAGA_CTA_CTE(porTelefono) };
      saldo = porTelefono.saldo;
    } else {
      const dicha = String(extra.direccion ?? '').trim();
      const textos = dicha ? [dicha] : [ficha?.nombre, (contacto as any)?.nombre_wa, await this.ultimaDireccionDelChat(telefono)];
      const m = cuentaPorDireccion(textos, await this.cuentasCorrientesAbiertas());
      if (m) {
        cuentaCorriente = { titularId: m.titularId, titular: m.titular, propia: false, porDireccion: m.direccion, comoPaga: TEXTO_PAGA_CTA_CTE_POR_DIRECCION(m) };
        saldo = m.saldo;
      }
    }
    // (2/12/2026) la dirección y el nombre del último envío: no se le piden de cero (paso 2 del prompt)
    const envio = await this.ultimoEnvio(telefono, ficha?.id).catch(() => null);
    if (!ficha && !cuentaCorriente) return { existe: false, ...(envio ? { ultimoEnvio: envio } : {}) };
    return {
      existe: !!ficha,
      ...(envio ? { ultimoEnvio: envio } : {}),
      ...(ficha ? { clienteId: ficha.id, nombre: ficha.nombre, tipo: ficha.tipo, verificado: ficha.verificado === true, mayorista: ficha.mayorista === true } : {}),
      ctaCte: !!cuentaCorriente,
      saldoCtaCte: saldo,
      ...(cuentaCorriente ? { cuentaCorriente } : {}),
    };
  }

  // las cuentas corrientes abiertas, para reconocerlas por la dirección (10 minutos de memoria)
  private cuentasCache: { hasta: number; lista: CuentaConDireccion[] } | null = null;
  private async cuentasCorrientesAbiertas(): Promise<CuentaConDireccion[]> {
    if (this.cuentasCache && this.cuentasCache.hasta > Date.now()) return this.cuentasCache.lista;
    const { data, error } = await this.db.from('clientes').select('id, nombre, razon_social, domicilio, saldo_cta_cte').eq('cta_cte_habilitada', true).limit(2000);
    if (error) return this.cuentasCache?.lista ?? [];
    this.cuentasCache = { hasta: Date.now() + 10 * 60_000, lista: (data ?? []) as CuentaConDireccion[] };
    return this.cuentasCache.lista;
  }

  // EL ÚLTIMO ENVÍO (Jaqui, 2/12/2026): el resumen confirmado más nuevo de este chat con envío y, si
  // no hay, el último pedido del cliente con dirección (los que cargó la caja también cuentan)
  private async ultimoEnvio(telefono: string, clienteId?: string): Promise<{ direccion: string; nombre?: string } | null> {
    const { data: q } = await this.db.from('bot_cotizaciones').select('direccion, nombre').eq('telefono', telefono).eq('tipo', 'domicilio')
      .not('pedido_id', 'is', null).not('direccion', 'is', null).order('creada_en', { ascending: false }).limit(1).maybeSingle();
    const delChat = envioGuardado((q as any)?.direccion, (q as any)?.nombre);
    if (delChat || !clienteId) return delChat;
    const { data: p } = await this.db.from('pedidos').select('destino_direccion, contacto_nombre').eq('cliente_id', clienteId)
      .not('destino_direccion', 'is', null).order('creado_en', { ascending: false }).limit(1).maybeSingle();
    return envioGuardado((p as any)?.destino_direccion, (p as any)?.contacto_nombre);
  }

  // la dirección del último pedido que armó este chat (la que dijo para el envío)
  private async ultimaDireccionDelChat(telefono: string): Promise<string | null> {
    const { data } = await this.db.from('bot_cotizaciones').select('direccion').eq('telefono', telefono)
      .not('direccion', 'is', null).order('creada_en', { ascending: false }).limit(1).maybeSingle();
    return ((data as any)?.direccion as string | undefined) ?? null;
  }

  // El "experto en productos": busca en el catálogo real y devuelve precio y
  // stock por sucursal. Es lo que hace que el bot no invente ni venda sin stock.
  // Los resultados de herramienta se reenvían en CADA vuelta del loop del modelo:
  // cuanto más compactos, menos tokens. Sucursales como texto corto y sin nulos.
  // unidades_pack=1 también se usa en artículos envasados y kits. No prueba
  // que se pueda abrir un envase o vender su contenido por separado.
  private presentacionAmbigua(nombre: string, unidadesPack?: number | null): boolean {
    return presentacionProducto({ nombre, unidades_pack: unidadesPack }).presentacion === 'requiere_verificacion';
  }
  private notaUnidad(nombre: string, unidadesPack?: number | null): string {
    return presentacionProducto({ nombre, unidades_pack: unidadesPack }).unidad;
  }
  private async preciosDelCliente(ids: string[], telefono?: string) {
    const cliente = telefono ? await this.identificarCliente(telefono) : null;
    const { data, error } = await this.db.rpc('catalogo_precios_bot', { p_ids: ids, p_cliente_id: cliente?.clienteId ?? null });
    if (error) throw new BadRequestException('No se pudo consultar el precio vigente del cliente');
    return data ?? [];
  }

  private sucCompacta(xs: any[] | string | undefined): string {
    // consultar_cava ya trae las sucursales como texto; buscar_productos como array.
    // (Ronda 6: pasarle el texto a .map() rompió la cava entera: 38 llamadas fallidas.)
    if (typeof xs === 'string') return xs;
    return (xs ?? [])
      .map((s: any) => `${String(s.sucursal ?? s.nombre ?? '').replace(/^Suc /, '').replace(/^Sant Thomas/, 'Saint Thomas')}: ${Number(s.cantidad ?? 0)}`)
      .join(' · ');
  }
  /**
   * UN PACK ES COMO VIENE DEL PROVEEDOR (Leandro, 5/12/2026: «Como viene en el proveedor todo»).
   * De cada producto, cuántas unidades trae el pack del proveedor (y la caja, si viene en cajas de
   * packs), de cómo lo factura (proveedor_articulos, el renglón más usado; comercio.ts,
   * packDelProveedor). Va en la ficha que ve el bot: «2 packs» = 2 × packProveedor unidades.
   * Solo bebidas: en almacén el bulto no es lo que el cliente llama pack (el tripack de Oreo viene en
   * bultos de 12). Si el producto no tiene el dato, valen las reglas del prompt (Coca grande 8, toda la de 600/500 6, Pepsi 6,
   * cerveza 6, agua).
   */
  private async packsDelProveedor(productos: { id: string; categoria?: string | null }[]): Promise<Map<string, { packProveedor?: number; cajaProveedor?: number }>> {
    const out = new Map<string, { packProveedor?: number; cajaProveedor?: number }>();
    const unicos = [...new Set(productos.filter((p) => p.id && ES_BEBIDA.test(String(p.categoria ?? ''))).map((p) => p.id))];
    if (!unicos.length) return out;
    try {
      const { data } = await this.db.from('proveedor_articulos')
        .select('producto_id, descripcion, unidades_por_bulto, veces, ultima_fecha').in('producto_id', unicos);
      const filas = (Array.isArray(data) ? data : []).slice()
        .sort((a: any, b: any) => (Number(b.veces ?? 0) - Number(a.veces ?? 0)) || String(b.ultima_fecha ?? '').localeCompare(String(a.ultima_fecha ?? '')));
      for (const f of filas as any[]) {
        const id = String(f?.producto_id ?? '');
        if (!id || out.has(id) || !unicos.includes(id)) continue;
        const p = packDelProveedor(f.descripcion, f.unidades_por_bulto);
        if (p) out.set(id, { ...(p.pack ? { packProveedor: p.pack } : {}), ...(p.caja ? { cajaProveedor: p.caja } : {}) });
      }
    } catch (e: any) {
      this.log.warn(`no pude leer los packs del proveedor: ${e?.message ?? e}`);
    }
    return out;
  }
  private sinNulos<T extends Record<string, any>>(o: T): Partial<T> {
    const r: any = {};
    for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== false && v !== '') r[k] = v;
    return r;
  }

  async buscarProductos(pedida: string, skusVistos: (sku: string) => void = () => undefined, telefono?: string, dichos: string[] = []) {
    // «queso de máquina» es el queso Danbo (1/12/2026, otros-nombres.ts)
    const q = comoEstaEnElCatalogo(pedida ?? '');
    const avisoNombre = avisoDeLaBusqueda(pedida ?? '', dichos);
    const t = q.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (t.length < 2) return { items: [] };
    // el bot necesita ver la categoría entera ("gaseosas", "cerveza en lata"), no
    // los primeros 10: con 10 decía "tenemos tres" cuando había quince
    let { items: stock } = await this.catalogo.consultarStock(t, 40);
    // Ronda 9 (CRÍTICA): "coca zero" no matcheaba "Coca Cola Zero x1.75L" (la
    // búsqueda es por frase). Segunda pasada con comodines entre palabras
    // ("coca%zero") y se unen los resultados sin repetir.
    const palabras = t.split(/\s+/).filter((w) => w.length >= 2);
    if (palabras.length >= 2 && stock.length < 5) {
      try {
        const { items: extra } = await this.catalogo.consultarStock(palabras.join('%'), 40);
        const vistos = new Set(stock.map((p: any) => p.sku));
        for (const p of extra) if (!vistos.has(p.sku)) { stock.push(p); vistos.add(p.sku); }
      } catch { /* la primera pasada alcanza */ }
    }
    // Ronda 12 (CRÍTICA): "gaseosa" matcheaba 9 sodas importadas sin stock y se
    // perdían 34 con stock, porque la búsqueda es por NOMBRE. Si lo que pidió
    // se parece al nombre de una categoría, se traen los productos de esa
    // categoría con stock en la sucursal de retiro.
    const hayConStock = stock.some((p: any) => Number(p.total) > 0);
    {
      try {
        const { data: cats } = await this.db.from('categorias').select('id, nombre');
        const nq = t.toLowerCase();
        const sing = (w: string) => w.replace(/(es|s)$/, '');
        const esDeCategoria = (w: string, nc: string) => w.length >= 4 && (nc.includes(sing(w)) || sing(w).includes(nc.split(/\s+/)[0]));
        const nombresCat = ((cats ?? []) as any[]).map((c) => String(c.nombre).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
        const match = ((cats ?? []) as any[]).filter((_, i) => nq.split(/\s+/).some((w) => esDeCategoria(w, nombresCat[i])));
        // 16/9/2026: "whisky" traía 13 productos (los que dicen "whisky" en el
        // nombre) y se perdía el resto de la categoría, incluido el Chivas de
        // 4,5 L. Si no nombró marca (solo categoría y tamaño), va la categoría entera.
        const sinMarca = match.length > 0 && nq.split(/\s+/).every((w) => PALABRA_GENERICA.test(w) || nombresCat.some((nc) => esDeCategoria(w, nc)));
        if (match.length && (!hayConStock || stock.length < 5 || sinMarca)) {
          const { data: porCat } = await this.db
            .from('productos')
            .select('sku, nombre, se_arma_a_pedido, stock(cantidad, sucursal:sucursales(nombre))')
            .in('categoria_id', match.map((c) => c.id))
            .eq('activo', true)
            .limit(200);
          const vistos = new Set(stock.map((p: any) => p.sku));
          for (const p of ((porCat ?? []) as any[])) {
            const total = (p.stock ?? []).reduce((a: number, r: any) => a + Number(r.cantidad), 0);
            if ((total > 0 || p.se_arma_a_pedido === true) && !vistos.has(p.sku)) {
              stock.push({ sku: p.sku, nombre: p.nombre, total, sucursales: (p.stock ?? []).map((r: any) => ({ sucursal: r.sucursal?.nombre, cantidad: Number(r.cantidad) })) });
              vistos.add(p.sku);
            }
          }
          this.log.log(`búsqueda "${t}": ${match.length} categoría(s), ${stock.length} productos`);
        }
      } catch (e: any) { this.log.warn(`búsqueda por categoría falló: ${e?.message ?? e}`); }
    }
    if (!stock.length) return { items: [], ...(avisoNombre ? { otroNombre: avisoNombre } : {}) };
    // El precio se trae POR PRODUCTO de los encontrados, no por una segunda
    // búsqueda de texto con otro límite: antes se cruzaban 40 filas de stock con
    // 8 de precio y quedaban productos "sin precio" que sí lo tenían (auditoría:
    // "el precio no me está tomando en el sistema" con un hielo cotizado 6 turnos antes).
    const { data: prods } = await this.db.from('productos').select('id, sku, es_alcohol, unidades_pack, vendido_por_peso, unidades_vendidas, se_arma_a_pedido, pican_personas, categoria:categorias(nombre)').in('sku', stock.map((p: any) => p.sku));
    const esMayorista = telefono ? (await this.identificarCliente(telefono).catch(() => null as any))?.mayorista === true : false;
    const idPorSku = new Map((prods ?? []).map((p: any) => [p.sku, p]));
    const precios = await this.preciosDelCliente((prods ?? []).map((p: any) => p.id), telefono);
    const precioPorId = new Map<string, any>((precios ?? []).map((r: any) => [r.producto_id, r]));
    // los sin stock se marcan bien claro: el modelo los ofrecía igual. Se listan
    // por nombre hasta 6 (para que pueda decir "el de litro no hay"); el resto
    // solo se cuenta: cada fila vuelve a viajar en cada vuelta del modelo.
    // LO QUE SE ARMA A PEDIDO SE VENDE SIN STOCK (Leandro, 28/11/2026: «sí, las cuatro»). Las
    // picadas tienen stock 0 siempre (se arman cuando las piden) y salían «[SIN STOCK — no
    // ofrecer]»: el bot no las podía cotizar y le preguntaba a la caja precio y si se podía
    // (Fabián 27/11, Alexandra 28/11: tres consultas en 7 minutos y ningún pedido).
    const aPedido = (p: any) => esArmadoAPedido(idPorSku.get(p.sku));
    const conStock = stock.filter((p: any) => Number(p.total) > 0 || aPedido(p));
    const sinStock = stock.filter((p: any) => !(Number(p.total) > 0) && !aPedido(p));
    // las variedades que se conocen de cada producto VARIOS (20/11/2026: las dice quien arma)
    const conocidas: Map<string, string[]> = (await this.reemplazos?.variedadesDe((prods ?? []).map((p: any) => String(p.id))).catch(() => null)) ?? new Map<string, string[]>();
    // cómo viene del proveedor: el pack y la caja (5/12/2026)
    const packs = await this.packsDelProveedor((prods ?? []).map((p: any) => ({ id: String(p.id), categoria: p.categoria?.nombre ?? null })));
    const items = conStock.map((p: any) => {
      const prod = idPorSku.get(p.sku);
      const pr = prod ? precioPorId.get(prod.id) : null;
      const variedades = prod ? conocidas.get(String(prod.id)) : undefined;
      return this.sinNulos({
        ...(variedades?.length ? { variedades } : {}),
        sku: p.sku,
        nombre: p.nombre,
        precio: pr?.precio_final != null ? Number(pr.precio_final) : null,
        precioEfectivo: pr?.precio_final != null && !esMayorista && tieneDescuentoEfectivo(prod?.categoria?.nombre) ? conDescuentoEfectivo(Number(pr.precio_final)) : null,
        promo: pr?.descuento_nombre ? `${pr.descuento_nombre} (antes $${Math.round(pr.precio_lista)})` : null,
        alcohol: !!prod?.es_alcohol,
        ...presentacionProducto({ ...prod, nombre: p.nombre }),
        ...(prod ? packs.get(String(prod.id)) ?? {} : {}),
        medida: etiquetaVolumen(volumenMl(p.nombre)),
        ...(aPedido(p) ? { seArmaAPedido: true } : {}),
        // para cuántas personas es (las picadas, 30/11/2026)
        ...(personasValidas(prod?.pican_personas) ? { picanPersonas: Number(prod.pican_personas) } : {}),
        disponible: true, // cantidades y sucursales no viajan: son internas (1/10/2026)
      });
    });
    // Tamaños: la medida viaja aparte y las botellas de MÁS de 1 litro se
    // nombran explícitas. Si pidió un tamaño, las más grandes van primero.
    const tamano = pideTamano(t);
    if (tamano) items.sort((a: any, b: any) => (volumenMl(b.nombre) ?? 0) - (volumenMl(a.nombre) ?? 0));
    // POR DEFECTO, EL MÁS VENDIDO (Leandro, 1/10/2026: "el sistema pregunta
    // mucho; Baron B es extra brut, Savora es de 250, la manteca es La Serenísima
    // por 200… y si algo está mal que lo cambie la persona"). Si el cliente no
    // aclaró marca, tamaño o variante, va el más vendido de lo que hay en stock.
    const porDefecto: any = !tamano ? elegirPorDefecto(items as any[], (sku: string) => Number(idPorSku.get(sku)?.unidades_vendidas ?? 0), t) : null;
    if (porDefecto && !noVaPorDefecto(porDefecto.nombre, t, avisoNombre)) { porDefecto.porDefecto = true; items.splice(items.indexOf(porDefecto), 1); items.unshift(porDefecto); }
    // Ronda 7 (CRÍTICA, reincidente): "no tenemos Quilmes clásica ni una lager
    // parecida" cuando había Brahma, Imperial, Andes… El bot buscaba por marca y
    // con cero stock se rendía. Si lo buscado no tiene stock, el sistema mismo
    // trae las alternativas de la MISMA categoría con stock, de menor a mayor
    // precio, para que el "no tenemos" salga siempre con el "sí tenemos".
    let alternativas: any[] = [];
    let categoriaAlt: string | null = null;
    // lo que cuenta para un pedido por WhatsApp es el stock de la sucursal con
    // retiro (Sant Thomas): algo que solo está en Santa Inés tampoco se puede pedir
    const { data: sucPickB } = await this.db.from('sucursales').select('nombre').eq('activa', true).eq('pickup', true).limit(1).maybeSingle();
    const nombrePick = String(sucPickB?.nombre ?? 'Suc Sant Thomas');
    const pedible = (p: any) => aPedido(p) || (p.sucursales ?? []).some((x: any) => String(x.sucursal) === nombrePick && Number(x.cantidad) > 0);
    // se disparan cuando lo mejor rankeado no se puede pedir, o cuando hay menos de
    // 3 opciones pedibles (el cliente que pide "Quilmes clásica" merece ver Brahma,
    // Imperial, Andes… y no solo "Quilmes IPA")
    const referencia = stock.find((p: any) => !pedible(p)) ?? stock[0];
    if (referencia && (!pedible(stock[0]) || conStock.filter(pedible).length < 3)) {
      try {
        const { data: ref } = await this.db.from('productos').select('categoria_id, categoria:categorias(nombre)').eq('sku', referencia.sku).maybeSingle();
        if ((ref as any)?.categoria_id) {
          categoriaAlt = (ref as any).categoria?.nombre ?? null;
          const { data: mismos } = await this.db
            .from('productos')
            .select('id, sku, nombre, es_alcohol, unidades_pack, vendido_por_peso, se_arma_a_pedido, pican_personas, stock(cantidad, sucursal:sucursales(nombre))')
            .eq('categoria_id', (ref as any).categoria_id)
            .eq('activo', true)
            .limit(80);
          const conAlgo = ((mismos ?? []) as any[]).filter((p) => esArmadoAPedido(p) || (p.stock ?? []).some((r: any) => Number(r.cantidad) > 0 && String(r.sucursal?.nombre ?? '') === nombrePick));
          if (conAlgo.length) {
            const pr = await this.preciosDelCliente(conAlgo.map((p) => p.id), telefono);
            const precioDe = new Map<string, any>((pr ?? []).map((r: any) => [r.producto_id, r]));
            const packsAlt = await this.packsDelProveedor(conAlgo.map((p) => ({ id: String(p.id), categoria: categoriaAlt })));
            // ranking: (1) misma marca/otro tamaño (primera palabra del nombre
            // buscado), (2) misma categoría por precio (ronda 8: a "Coca de 1.5"
            // le ofreció Pepsi habiendo Coca 1.75)
            const marcaRef = String(referencia.nombre ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).find((w) => w.length >= 3 && !/^(cerveza|vino|agua|gaseosa|fernet|whisky|vodka|gin|licor|aperitivo|espumante|jugo|energizante)$/.test(w)) ?? '';
            const esMismaMarca = (nombre: string) => !!marcaRef && nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(marcaRef);
            alternativas = conAlgo
              .map((p) => ({
                sku: p.sku,
                nombre: p.nombre,
                precio: precioDe.get(p.id)?.precio_final != null ? Number(precioDe.get(p.id).precio_final) : null,
                ...presentacionProducto(p),
                ...(packsAlt.get(String(p.id)) ?? {}),
                alcohol: !!p.es_alcohol,
                medida: etiquetaVolumen(volumenMl(p.nombre)),
                ...(personasValidas(p.pican_personas) ? { picanPersonas: Number(p.pican_personas) } : {}),
                // sin `stock` (6/10/2026, revisión del tope): las cantidades y las
                // sucursales no viajan al modelo (regla del dueño del 1/10/2026, que
                // en las fichas ya se cumplía) y ya se filtró lo que se puede pedir
                // en la sucursal de retiro; eran ~12 renglones de texto por búsqueda
                disponible: true,
              }))
              .filter((p) => p.precio)
              .sort((a, b) => (Number(esMismaMarca(b.nombre)) - Number(esMismaMarca(a.nombre))) || (Number(a.precio) - Number(b.precio)))
              .slice(0, 12)
              .map((p) => (esMismaMarca(p.nombre) ? { ...p, mismaMarca: true } : p));
            for (const a of alternativas) skusVistos(a.sku);
          }
        }
      } catch { /* sin alternativas: el bot lo dice honestamente */ }
    }
    // Tamaños del catálogo, con y sin stock. Sin esto el bot dice "no lo
    // tenemos" o "el formato más grande es X" cuando el tamaño existe y solo
    // falta stock (18/9/2026: Coca 2,25 L, que la casa sí vende).
    const tamanos = resumenDeTamanos(items.map((i: any) => String(i.nombre ?? '')), sinStock.map((p: any) => String(p.nombre ?? '')));
    // TOPE DE FICHAS (Leandro, 6/10/2026: «sí, arreglalo»; ver tope-busqueda.ts):
    // «queso» devolvía 135 fichas y cada vuelta del modelo las volvía a escribir
    // en la caché (la charla de Jimena: USD 4,70). Van con ficha las 20 más
    // relevantes (ODB_BOT_TOPE_BUSQUEDA; 0 = sin tope) y del resto, los nombres
    // con la nota de que hay más. Los tamaños, los formatos grandes y las
    // alternativas se siguen calculando con TODO lo que hay.
    // Lo que nunca se recorta: el SKU o el código buscado (stock_consulta pone
    // primero la coincidencia con un código de barras)
    const tNorm = t.toLowerCase();
    const exactos = new Set<string>(conStock.filter((p: any) => String(p.sku ?? '').toLowerCase() === tNorm || (p.codigo != null && String(p.codigo).trim().toLowerCase() === tNorm)).map((p: any) => String(p.sku)));
    if (/^\d{6,}$/.test(t) && stock[0] && Number(stock[0].total) > 0) exactos.add(String(stock[0].sku));
    const tope = topeDeBusqueda();
    const { visibles, otros } = recortarBusqueda(items as any[], t, (sku: string) => Number(idPorSku.get(sku)?.unidades_vendidas ?? 0), tope, { exactos, categoria: (sku: string) => (idPorSku.get(sku) as any)?.categoria?.nombre });
    if (otros) this.log.log(`búsqueda "${t}": ${items.length} con stock, ${visibles.length} con ficha (tope ${tope})`);
    // FORMATOS GRANDES, DESPUÉS DEL TOPE (6/10/2026, revisión): se armaban con
    // TODO lo que hay y con precio en el texto, pero el control final de importes
    // solo toma los precios de las fichas (importesDeHerramienta). Un grande que
    // quedó sin ficha («agua»: el Villavicencio x6 y el bidón de 6,25 L) salía
    // ofrecido con un precio «sin fuente»: se abría una consulta a administración
    // y se borraba el renglón. Ahora llevan precio solo los que tienen ficha; los
    // demás van por nombre, para buscarlos. Sin recorte, el texto es el de siempre.
    const conFicha = new Set<any>(visibles);
    const grandes = items.filter((i: any) => (volumenMl(i.nombre) ?? 0) > 1000);
    const grandesConFicha = grandes.filter((i: any) => conFicha.has(i));
    const grandesSinFicha = grandes.filter((i: any) => !conFicha.has(i));
    const listaGrandes = [
      ...grandesConFicha.map((i: any) => `${i.nombre} (${i.medida}) $${i.precio}`),
      ...(grandesSinFicha.length ? [`sin ficha (buscalos por nombre para ver el precio): ${grandesSinFicha.map((i: any) => `${i.nombre} (${i.medida})`).join(' | ')}`] : []),
    ].join(' | ');
    const avisoGrandes = grandes.length
      ? `Formatos de MÁS de 1 litro con stock: ${listaGrandes}. Si el cliente pide "más de 1 litro", "2 o 3 litros", "grande" o para regalo, OFRECÉ ESTOS primero; nunca digas que 1 L es lo más grande.`
      : tamano?.grande ? 'En esta búsqueda no hay botellas de más de 1 litro con stock. Antes de decírselo al cliente, buscá también "balancin" y la categoría sola.' : null;
    return {
      ...(avisoNombre ? { otroNombre: avisoNombre } : {}),
      items: visibles,
      ...(otros ? { otros } : {}),
      ...(tamanos ? { tamanos } : {}),
      ...(avisoGrandes ? { formatosGrandes: avisoGrandes } : {}),
      ...(items.some((i: any) => i.seArmaAPedido) ? { seArmanAPedido: AVISO_SE_ARMA_A_PEDIDO } : {}),
      ...([...items, ...alternativas].some((i: any) => i.picanPersonas) ? { personas: AVISO_PERSONAS } : {}),
      ...(sinStock.length
        ? {
            sinStock: `${sinStock.slice(0, 6).map((p: any) => p.nombre).join(' | ')}${sinStock.length > 6 ? ` | +${sinStock.length - 6} más` : ''} [SIN STOCK — no ofrecer]`,
          }
        : {}),
      ...(alternativas.length
        ? {
            alternativasDeLaCategoria: alternativas,
            aviso: `Alternativas con stock en ${nombreSucursalCliente(nombrePick)} (de ahí salen los pedidos) de la categoría ${categoriaAlt ?? ''}: PRIMERO la misma marca en otro tamaño (mismaMarca: true), después el resto de menor a mayor precio. Si lo que pidió no se puede pedir, el "no tenemos X" va SIEMPRE con "sí tenemos Y a $Z" en el mismo mensaje. NUNCA cotices un producto distinto al que nombró el cliente sin decirlo en la primera línea.`,
          }
        : {}),
    };
  }

  // Crea el pedido en el sistema (mismo pipeline que web/app: entra como 'recibido'
  // y el depósito lo prepara). Identifica/crea al cliente por su teléfono.
  // ---- Horarios y reparto ----
  // El bot NO calcula horarios: los pregunta. Un modelo se equivoca con "¿están
  // abiertos?" y eso termina en un cliente parado en la puerta de un local cerrado.
  // La hora se resuelve en la base, en horario de Buenos Aires.
  async estadoAtencion() {
    const { data, error } = await this.db.rpc('estado_atencion');
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // ---- Cotización ----
  // El bot tampoco multiplica ni suma: manda los renglones y el sistema devuelve
  // el total. Un peso mal calculado en un presupuesto es un problema en la caja.
  // ¿El producto que se va a cotizar es el que el cliente nombró? (ronda 10, 3ª
  // reincidencia: pidió Coca 1,5 y Quilmes clásica, le cotizó 1,75 e IPA sin
  // decirlo). Compara medida y variedad de lo que dijo el cliente contra el
  // nombre del producto elegido. Devuelve el motivo del desvío o null.
  // el control de desvío vive en desvio.ts (con tests): ver por qué ahí

  async cotizarPedido(items: { sku: string; cantidad: number }[], telefono?: string, ctxCliente?: { textoCliente?: string; ultimosBot?: string[]; dichos?: string[] }) {
    items = agruparItems(items);

    // el precio depende del cliente (mayorista/segmento), igual que en la venta
    let mayorista = false;
    if (telefono) {
      const ident = await this.identificarCliente(telefono);
      mayorista = (ident as any)?.mayorista === true;
    }

    const renglones: any[] = [];
    let total = 0;
    let totalEfectivo = 0;
    let hayFaltantes = false;

    // Los pedidos por WhatsApp salen SIEMPRE de la sucursal con retiro (Sant
    // Thomas): el stock que cuenta es el de ahí. Sumar las dos sucursales hacía
    // cotizar 48 latas cuando en Sant Thomas había 30 (ronda 5).
    const { data: sucPick } = await this.db.from('sucursales').select('id, nombre').eq('activa', true).eq('pickup', true).limit(1).maybeSingle();
    const sucPickId = sucPick?.id ?? null;
    const sucPickNombre = nombreSucursalCliente(sucPick?.nombre);

    for (const it of items) {
      const sku = String(it.sku ?? '').trim();
      const cantidad = Number(it.cantidad ?? 0);
      if (!sku || !Number.isFinite(cantidad) || !(cantidad > 0)) throw new BadRequestException('Cada renglón necesita SKU y cantidad positiva finita');

      // por SKU exacto: la búsqueda por texto fallaba con códigos cortos (L1063)
      const { data: prod } = await this.db.from('productos').select('id, sku, nombre, activo, unidades_pack, vendido_por_peso, se_arma_a_pedido, pican_personas, categoria:categorias(nombre), stock(cantidad, sucursal_id)').eq('sku', sku).maybeSingle();
      if (!prod || prod.activo === false) {
        renglones.push({ sku, cantidad, error: 'No existe ese código en el catálogo' });
        hayFaltantes = true;
        continue;
      }
      // Solo contrastar una cantidad inequívoca de un único producto. Comparar
      // todos los números con todos los SKU rechazaba listas válidas (6 aguas + 2 vinos).
      const unidadesPorVenta = Number(prod.unidades_pack ?? 1);
      const cantidades = cantidadesIndividuales(String(ctxCliente?.textoCliente ?? ''));
      if (!prod.vendido_por_peso && !Number.isInteger(cantidad)) {
        renglones.push({ sku, nombre: prod.nombre, cantidad, error: 'Este producto se vende por unidades enteras; no se puede fraccionar.' }); hayFaltantes = true; continue;
      }
      // (3/12/2026, el pedido en cuatro pasos) el contenido del envase sin verificar ya no frena el
      // renglón: va con la cantidad que pidió, en la unidad del SKU, y lo verifica quien arma. Antes
      // el «3 botellas sueltas» de un renglón dejaba afuera la manzanilla del renglón de al lado.
      if (items.length === 1 && cantidades.length === 1 && !/\b(packs?|cajas?|bultos?)\b/i.test(ctxCliente?.textoCliente ?? '')) {
        const solicitadas = cantidades[0];
        if (cantidad * unidadesPorVenta !== solicitadas) {
          renglones.push({ sku, nombre: prod.nombre, cantidad, unidadesPorVenta, error: `El cliente pidió ${solicitadas} unidades individuales; cada unidad de venta contiene ${unidadesPorVenta}. No cambies la cantidad solicitada. Si no se puede vender esa cantidad exacta, anotá la que la cubre y decilo en ese renglón; no preguntes.` });
          hayFaltantes = true;
          continue;
        }
      }
      const pr = await this.preciosDelCliente([prod.id], telefono);
      const fila: any = (pr ?? [])[0] ?? {};
      const p: any = {
        sku: prod.sku, nombre: prod.nombre,
        precio: fila.precio_final != null ? Number(fila.precio_final) : null,
        stockTotal: ((prod as any).stock ?? []).reduce((a: number, r: any) => a + Number(r.cantidad), 0),
        stockSantThomas: ((prod as any).stock ?? []).filter((r: any) => sucPickId && r.sucursal_id === sucPickId).reduce((a: number, r: any) => a + Number(r.cantidad), 0),
      };
      // lo que se arma a pedido (las picadas) no depende del stock: se arma cuando lo piden (28/11/2026)
      const aPedido = esArmadoAPedido(prod);
      const disponible = aPedido ? cantidad : Number(p.stockSantThomas ?? 0);
      const unitario = Number(p.precio ?? 0);
      if (!(unitario > 0)) {
        renglones.push({ sku, nombre: p.nombre, cantidad, error: 'Sin precio cargado' });
        hayFaltantes = true;
        continue;
      }
      // ¿es lo que el cliente pidió? Si es otra medida o variedad, se cotiza igual y el
      // bot lo aclara en el renglón, SIN preguntar (Leandro, 10/10/2026: «que no pregunte
      // tanto, que resuelva; si no encuentra de un litro le ponemos dos de 500»). Antes
      // esto bloqueaba el precio hasta que el cliente aceptara el reemplazo.
      const desvio = ctxCliente?.textoCliente ? desvioDeLoPedido(p.nombre, ctxCliente.textoCliente) : null;
      const subtotal = Math.round(unitario * cantidad * 100) / 100;
      const conDescuento = !mayorista && tieneDescuentoEfectivo((prod as any)?.categoria?.nombre);
      const subtotalEfectivo = conDescuento ? conDescuentoEfectivo(subtotal) : subtotal;
      // EL TOTAL ES DE LO QUE HAY (Leandro, 10/10/2026: «si dale» y el bot lo pasó a una
      // persona porque el total sumaba tres productos sin stock y decía «parcial, no permite
      // confirmar»). Lo que no alcanza queda en su renglón, marcado, pero fuera del total.
      if (disponible >= cantidad) { total += subtotal; totalEfectivo += subtotalEfectivo; }
      renglones.push({
        sku,
        producto_id: prod.id,
        unidades_pack: prod.unidades_pack,
        nombre: p.nombre,
        cantidad,
        precioUnitario: unitario,
        unidadesIndividuales: this.presentacionAmbigua(prod.nombre, prod.unidades_pack) ? null : cantidad * unidadesPorVenta,
        renglon: `${cantidad} × $${pesos(unitario)} c/u = $${pesos(subtotal)}`,
        ...presentacionProducto({ ...prod, nombre: p.nombre }),
        subtotal,
        ...(conDescuento ? { subtotalEfectivo } : {}),
        ...(aPedido ? { seArmaAPedido: true } : { stockDisponible: disponible }),
        ...(personasValidas((prod as any).pican_personas) ? { picanPersonas: Number((prod as any).pican_personas) } : {}),
        alcanzaElStock: disponible >= cantidad,
        ...(disponible < cantidad ? { aviso: `No alcanza el stock para ${cantidad}. NO le digas al cliente cuántas hay ni dónde: decile UNA sola vez en la charla que esa cantidad no la tenés disponible ahora (si ya se lo dijiste, no lo repitas) y llamá consultar_interno, sin decirle nada de eso al cliente (ni que lo consultás, ni que le vas a confirmar). No prometas lo que no hay.` } : {}),
        ...(desvio ? { reemplazo: `Es un reemplazo (${desvio}): aclaralo en su renglón, sin preguntar («no hay de 1 L»). Si es otra medida, la cantidad tiene que llegar a lo que pidió (1 L = 2 × 500 ml).` } : {}),
      });
      if (disponible < cantidad) hayFaltantes = true;
    }

    // dijo cuántos son y las picadas que eligió no alcanzan (Sandra, 30/11/2026: para 6 se llevó la Box, que es para 3)
    const avisoPersonas = avisoDePersonas(renglones, ctxCliente?.dichos ?? []);
    // pidió queso de máquina (Danbo) y va un cremoso (1/12/2026, otros-nombres.ts)
    const avisoQueso = avisoDeQuesoDeMaquina(renglones, ctxCliente?.dichos ?? []);
    return {
      renglones,
      ...(avisoPersonas ? { avisoPersonas } : {}),
      ...(avisoQueso ? { avisoQuesoDeMaquina: avisoQueso } : {}),
      total: Math.round(total * 100) / 100,
      ...(Math.round(totalEfectivo) < Math.round(total) ? {
        totalEfectivo: Math.round(totalEfectivo * 100) / 100,
        descuentoEfectivo: `Pagando en efectivo o transferencia hay ${porcentajeEfectivo()}% de descuento en ${RUBROS_DESCUENTO_EFECTIVO}: el total queda en totalEfectivo. Informá los dos totales; el pedido se confirma con el total de lista.`,
      } : {}),
      listaDePrecio: mayorista ? 'mayorista' : 'minorista',
      hayFaltantes,
      sucursalId: sucPickId,
      sucursalDeSalida: sucPickNombre,
      aclaracion: `Este total lo calculó el sistema. Informalo tal cual, sin rehacer la cuenta. Cada precio es por UNIDAD DE VENTA del SKU. Respetá unidad, presentacion y unidadesPorVenta de cada renglón; no deduzcas el contenido de un envase por su nombre. El total es SOLO de lo que hay: los renglones con error o sin stock suficiente (alcanzaElStock false) quedan afuera del total y del pedido. Es para contestar una pregunta de precio: pasale ese total; si es su pedido, va con preparar_pedido (el resumen lo arma el sistema). Nunca lo pases a una persona por falta de stock. Cada renglón viene formateado en "renglon": usalo tal cual (2 × $20.500 c/u = $41.000). El stock es interno: nunca le digas al cliente cantidades ni sucursales.${hayFaltantes ? ' HAY RENGLONES SIN STOCK SUFICIENTE: si todavía no se lo dijiste, decile una vez que esa cantidad no la tenés disponible ahora, sin decir cuántas hay. Si ya se lo dijiste en la charla, NO lo repitas (ni «este total no incluye…»): el total va con lo que hay, sin enumerar lo que falta (Leandro, 10/10/2026).' : ''} El envío es SIN CARGO: el total que informás es todo lo que paga, no agregues costo de entrega ni digas que "va aparte".`,
    };
  }

  // Cancelación desde el chat: SOLO pedidos de este mismo teléfono y que todavía
  // estén "recibido" (nadie los empezó a preparar). Usa la misma RPC que el
  // panel (lock de fila, idempotente, devuelve la reserva de stock). Si el
  // pedido ya avanzó, no se cancela acá: se deriva y se dice la verdad.
  async cancelarPedidoDelCliente(telefono: string, codigoOId: string, linea = 'pedidos') {
    const ref = String(codigoOId ?? '').trim();
    if (!ref) return { error: 'Falta el código del pedido (ej. DOM-XXXXXX) o su id.' };
    const ident = await this.identificarCliente(telefono);
    if (!ident.existe || !ident.clienteId) return { error: 'No encuentro un cliente con este teléfono, así que no hay pedido propio para cancelar.' };
    const esUuid = /^[0-9a-f-]{36}$/i.test(ref);
    const q = this.db.from('pedidos').select('id, estado, total, qr_retiro, creado_en').eq('cliente_id', ident.clienteId);
    const { data: ped } = await (esUuid ? q.eq('id', ref) : q.eq('qr_retiro', ref.toUpperCase())).maybeSingle();
    if (!ped) return { error: `No hay ningún pedido ${ref} de este cliente. Si el código no coincide, pedile al cliente que lo revise o derivá.` };
    if (ped.estado === 'cancelado') return { ok: true, yaEstaba: true, codigo: ped.qr_retiro, mensaje: 'Ese pedido ya estaba cancelado.' };
    if (ped.estado !== 'recibido') {
      // 6/10/2026: sin «das aviso al sector correspondiente» (al cliente no se le anuncia a quién se avisa)
      return { error: `El pedido ${ped.qr_retiro} ya está "${ped.estado}": no lo puedo cancelar desde acá. Usá derivar_a_humano con el código y decile al cliente en una línea que tomás la baja, sin decir que avisás a nadie ni que le van a confirmar.` };
    }
    const { error } = await this.db.rpc('cancelar_pedido', { p_pedido: ped.id, p_usuario: null });
    if (error) return { error: `No pude cancelar el pedido: ${error.message}. Derivá a un humano con el código ${ped.qr_retiro}.` };
    // la nota va a la charla de la línea por la que lo pidió (6/10/2026)
    await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `Pedido ${ped.qr_retiro} cancelado a pedido del cliente desde el chat (total ${ped.total}). El stock volvió a quedar disponible.` }).then(() => null, () => null);
    this.log.log(`pedido ${ped.qr_retiro} cancelado por el cliente vía bot · ${telefono}`);
    return { ok: true, codigo: ped.qr_retiro, estado: 'cancelado', total: Number(ped.total), mensaje: 'Pedido cancelado; el stock volvió a quedar disponible.' };
  }

  async prepararPedido(telefono: string, linea: string, input: any, textoCliente?: string, ultimoBot?: string, dichoPorElCliente?: string[], ultimosDichos?: string[], opciones: { casaEscribio?: boolean; completo?: boolean } = {}) {
    // EL PEDIDO EN CUATRO PASOS (Leandro, 3/12/2026, con candado: «llega el pedido, lo analiza, si
    // hay un faltante lo dice de entrada, después pasa el pedido, y con el OK lo pasa adentro; basta
    // de tanta charla»). Al cliente no se le pregunta nada antes del resumen: lo que no dijo lo
    // completa el sistema. Entrega: la que pidió; si no dijo, el resumen se lo pregunta (12/12/2026).
    // Nombre: el que dijo, el de su ficha, el del último envío o el de su WhatsApp; si no hay ninguno
    // (un teléfono no es un nombre), el resumen se lo pregunta (13/12/2026). Siempre UNA pregunta al
    // final, y lo que contesta confirma el pedido. (Antes se preguntaba retiro o envío, el nombre y la
    // dirección, uno por uno: proceso-pedido.spec.ts.)
    for (const k of ['nombre', 'direccion', 'notas', 'entrega_fecha', 'entrega_franja']) input[k] = campoLimpio(input[k]);
    const ident = await this.identificarCliente(telefono);
    const completo = entregaPorDefecto({
      tipo: input.tipo, nombre: nombreLimpio(input.nombre), direccion: String(input.direccion ?? '').trim(),
      ultimoEnvio: ident.ultimoEnvio ?? null, nombreFicha: ident.nombre ?? null,
      nombreWhatsapp: await this.nombreDeContacto(telefono).catch(() => ''),
    });
    let tipo: 'pickup' | 'domicilio' | '' = completo.tipo;
    const nombre = completo.nombre;
    const direccion = completo.direccion;
    const items = agruparItems(input.items ?? []);
    // LO QUE LA CASA DIJO QUE HAY (Leandro, 4/12/2026: «ella aclara algo porque el bot se equivoca:
    // que el bot pueda leer, interpretar y seguir»). La mercadería entró y el sistema todavía no la
    // tiene: el bot decía «de esto no tengo» y ella escribía «sí hay». Ese renglón entra al pedido
    // (con "hayPorLaCasa": la base reserva lo que figura y lo que falta lo ve quien arma). Solo si
    // una persona de la casa escribió en esta charla: el modelo no puede decidirlo por su cuenta.
    const hayPorLaCasa = new Set<string>(opciones.casaEscribio
      ? (Array.isArray(input.items) ? input.items : []).filter((i: any) => i?.hay_por_la_casa === true).map((i: any) => String(i.sku ?? '').trim())
      : []);
    // la aclaración de cada renglón («limón» del Saphirus VARIOS) llega a quien arma (20/11/2026)
    const aclaraciones = aclaracionesPorSku(input.items);
    const todoSinAclarar = await this.cotizarPedido(items, telefono, { textoCliente });
    const todo = { ...todoSinAclarar, renglones: todoSinAclarar.renglones.map((r: any) => (aclaraciones.has(String(r.sku)) ? { ...r, aclaracion: aclaraciones.get(String(r.sku)) } : r)) };
    // SE ARMA CON LO QUE HAY (Leandro, 10/10/2026: el cliente dio el nombre y el bot lo pasó a
    // una persona porque en la lista había dos productos sin stock suficiente, que ya le había
    // dicho que no tenía). Lo que no alcanza, no tiene precio o no tiene la presentación
    // verificada queda afuera del resumen, sin volver a nombrarlo; si no queda nada, como antes.
    // (10/10/2026, a la tarde: también sacaba lo «a verificar» —Criollitas pack x 3, té x 10— que el
    // cliente ya había visto con precio, y el resumen perdía 7 productos sin decirlo. Afuera queda
    // solo lo que no tiene stock o no tiene precio.)
    const sirve = (r: any) => !r.error && (r.alcanzaElStock !== false || hayPorLaCasa.has(String(r.sku)));
    const quedan = todo.renglones.filter(sirve).map((r: any) => (r.alcanzaElStock === false && hayPorLaCasa.has(String(r.sku)) ? { ...r, hayPorLaCasa: true, alcanzaElStock: true } : r));
    const afuera = todo.renglones.filter((r: any) => !sirve(r)).map((r: any) => String(r.nombre ?? r.sku));
    // lo que no hay, con lo que pidió: «De esto no tengo: 8 × Coca Cola Zero 1,75 L» (3/12/2026)
    const noTengo = todo.renglones.filter((r: any) => !sirve(r) && r.nombre).map((r: any) => renglonNoTengo(r.cantidad, String(r.nombre)));
    // lo que pidió y no está en el catálogo, como lo pidió (lo pasa el modelo en no_tengo)
    for (const x of Array.isArray(input.no_tengo) ? input.no_tengo : []) { const n = String(x ?? '').trim().slice(0, 80); if (n && !noTengo.includes(n)) noTengo.push(n); }
    if (!quedan.length || !todo.sucursalId) throw new BadRequestException(`No hay nada de lo pedido: contestá SOLO «${lineaNoTengo(noTengo.length ? noTengo : afuera)}», sin ofrecer otra cosa.`);
    const redondo = (n: number) => Math.round(n * 100) / 100;
    const totalQuedan = redondo(quedan.reduce((t: number, r: any) => t + Number(r.subtotal ?? 0), 0));
    const efectivoQuedan = redondo(quedan.reduce((t: number, r: any) => t + Number(r.subtotalEfectivo ?? r.subtotal ?? 0), 0));
    // (4/12/2026) con lo que la casa dijo que hay, el total también se rehace: cotizarPedido suma solo lo que figura con stock
    const cot: any = afuera.length || quedan.some((r: any) => r.hayPorLaCasa)
      ? { ...todo, renglones: quedan, hayFaltantes: false, total: totalQuedan, ...(Math.round(efectivoQuedan) < Math.round(totalQuedan) ? { totalEfectivo: efectivoQuedan } : { totalEfectivo: undefined }) }
      : todo;
    // PEDIDO MÍNIMO PARA ENVÍO (Leandro, 25/9/2026): $70.000. El retiro no tiene mínimo. (3/12/2026)
    // Sin vueltas: si no llega, el resumen va para retirar y lo dice en una línea.
    // (12/12/2026) si no dijo si retira o se lo enviamos y no llega al mínimo, el envío no corre: va
    // para retirar y se lo dice en la misma línea (el pedido de $43.560 que después pidió con envío)
    const noLlegaAlEnvio = (tipo === 'domicilio' || !tipo) && cot.total < envioMinimo();
    if (noLlegaAlEnvio) tipo = 'pickup';
    // La fecha NO tumba el pedido (22/9/2026): el modelo no sabe qué día es y
    // llenaba entrega_fecha con una fecha pasada; preparar_pedido fallaba dos
    // veces y el pedido nunca se guardaba. Una fecha inválida o pasada se
    // ignora y queda avisado en el resultado; el pedido sigue.
    let fecha = String(input.entrega_fecha ?? '').trim();
    const hoyBA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
    let avisoFecha: string | null = null;
    if (fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha)) || new Date(fecha).toISOString().slice(0,10) !== fecha || fecha < hoyBA)) {
      this.log.warn(`preparar_pedido: fecha "${fecha}" inválida o pasada (hoy ${hoyBA}); se ignora y el pedido sigue`);
      avisoFecha = `La fecha "${fecha}" es inválida o pasada (hoy es ${hoyBA}): se guardó el pedido SIN fecha. Si el cliente pidió un día puntual, decíselo y pedí la fecha correcta.`;
      fecha = '';
    }
    const franja = ['mañana','tarde'].includes(input.entrega_franja) ? input.entrega_franja : null;
    // LOS REPARTOS DE ESE DÍA YA ESTÁN COMPLETOS (Leandro, 23/12/2026): como el que no llega al mínimo,
    // el resumen va para retirar y lo dice en una línea
    const completoEseDia = tipo === 'pickup' ? null : diaCompleto(await leerRepartos(this.db), fecha);
    if (completoEseDia) tipo = 'pickup';
    const nombrar = (r: any) => `${nombreConPersonas(String(r.nombre), r.picanPersonas)}${r.aclaracion ? ` (${r.aclaracion})` : ''}`;
    const lineaTotal = `Total: $${pesos(cot.total)}`;
    // (3/12/2026) corto: el detalle de los rubros del descuento no va en el pedido
    const lineaEfectivo = (cot as any).totalEfectivo ? `En efectivo o transferencia: $${pesos((cot as any).totalEfectivo)}.` : null;
    // pidió envío y no hay dirección: sigue siendo envío y se la pide en la misma línea (12/12/2026)
    const faltaLaDireccion = tipo === 'domicilio' && !direccion;
    // no dijo si retira o se lo enviamos: no hay línea de entrega; el resumen termina preguntándoselo (12/12/2026)
    const sinDecirLaEntrega = !tipo;
    // no se sabe a nombre de quién va: el resumen termina preguntándoselo (13/12/2026: a fiambrería le
    // llegaba «Retira: 11 5782-0991», el teléfono anotado como nombre)
    const sinNombre = !nombre;
    const cierreDelResumen = ultimaLineaDelResumen({ sinEntrega: sinDecirLaEntrega, sinNombre, sugerida: completo.sugerida });
    const lineaEntrega = sinDecirLaEntrega ? null : tipo === 'domicilio'
      ? (faltaLaDireccion ? `Envío sin cargo. Pasame la dirección de entrega.${nombre ? ` Recibe ${nombre}.` : ''}` : `Envío sin cargo a ${direccion}.${nombre ? ` Recibe ${nombre}.` : ''}`)
      : `Retiro en la sucursal Saint Thomas.${nombre ? ` Retira ${nombre}.` : ''}`;
    const lineaMinimo = noLlegaAlEnvio ? `El envío es para pedidos desde $${pesos(envioMinimo())}: queda para retirar.` : completoEseDia ? textoRepartosCompletos(completoEseDia) : null;
    // el día como se dice («lunes 7/12»), nunca «2026-12-07» (Caro, 6/12/2026)
    const lineaFecha = fecha ? `Entrega: ${diaLegible(fecha)}${franja ? ' por la ' + franja : ''}.` : null;
    // la forma de pago queda en las notas para el local, pero no se le repite al cliente (10/10/2026)
    const indicaciones = notasParaElCliente(sinAclaraciones(input.notas));
    // EL CAMBIO, SIN LA LISTA DE NUEVO (Leandro, 5/12/2026: «no tiene que dar vueltas, no tiene que
    // volver a repetirle»). Si el cliente ya vio este pedido (sin confirmar, de hoy) y cambia algo,
    // le va solo lo que cambió, el total y «¿Lo confirmo?»; la lista entera va una sola vez.
    // Sin productos en común es otro pedido: va la lista. (completo: la recotización de un pedido
    // vencido, que muestra los precios nuevos.)
    const anterior = opciones.completo ? null : await this.pedidoEnCurso(telefono, linea);
    const cambio = anterior ? cambiosDeProductos(anterior.items ?? [], cot.renglones, nombrar) : null;
    // es el mismo pedido si comparten productos o si el cliente le contesta a ese «¿Lo confirmo?»
    // (la XXL que pasa a XL no comparte ningún producto, y es el mismo pedido)
    const contestaAlAnterior = !!anterior && [ultimoBot, ...(ultimosDichos ?? [])].some((t) => RE_LO_CONFIRMO.test(String(t ?? '')) && contieneMonto(String(t ?? ''), Number(anterior.total)));
    let lineasDelCambio: string[] | null = null;
    // lo que se le dice al confirmar el sí con un cambio: los productos, otra entrega u otro día, y el total
    let cambioConfirmado = '';
    if (anterior && (cambio?.mismoPedido || contestaAlAnterior)) {
      const igual = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
      const otroLugar = anterior.tipo !== tipo || (tipo === 'domicilio' && !igual(anterior.direccion, direccion));
      const otroNombre = !igual(anterior.nombre, nombre);
      const otraFecha = !igual(anterior.entrega_fecha, fecha) || !igual(anterior.entrega_franja, franja);
      const otrasIndicaciones = !!indicaciones && !igual(notasParaElCliente(sinAclaraciones(anterior.notas)), indicaciones);
      const frase = cambio?.frase ?? '';
      // «sumé…», «saqué…» van en minúscula; un producto, con su nombre tal cual («Corona x 355c», no «corona x 355c»)
      const lineaProductos = frase ? `Con el cambio: ${/^(?:Sumé|Saqué)(?=\s)/.test(frase) ? frase.charAt(0).toLowerCase() + frase.slice(1) : frase}.` : null;
      const otroTotal = Math.round(Number(anterior.total)) !== Math.round(Number(cot.total));
      lineasDelCambio = [
        lineaProductos,
        otroLugar || otroNombre || lineaMinimo || faltaLaDireccion ? lineaEntrega : null,
        lineaMinimo,
        otraFecha && lineaFecha ? lineaFecha : null,
        otrasIndicaciones ? `Indicaciones: ${indicaciones}` : null,
      ].filter(Boolean) as string[];
      cambioConfirmado = [
        lineaProductos,
        otroLugar ? (tipo === 'domicilio' ? `Envío sin cargo a ${direccion}.` : 'Retiro en la sucursal Saint Thomas.') : null,
        // el nombre que faltaba: se le dice cómo quedó anotado (13/12/2026)
        nombre && !esNombreDePersona(anterior.nombre) ? `A nombre de ${nombre}.` : null,
        otraFecha && lineaFecha ? lineaFecha : null,
        lineaProductos || otroTotal ? `${lineaTotal}.` : null,
      ].filter(Boolean).join(' ');
    }
    // LO QUE NO HAY SE DICE UNA VEZ (Nacho, 5/12/2026): en el cambio va solo lo que no hay y todavía
    // no se le dijo; lo ya dicho no se repite ni frena su sí (proceso-pedido.ts, faltantesNuevos)
    const noTengoNuevo = lineasDelCambio ? faltantesNuevos(noTengo, [anterior?.resumen, ultimoBot, ...(ultimosDichos ?? [])]) : noTengo;
    const faltaAlgoNuevo = noTengoNuevo.length > 0 || afuera.some((n: string) => !noTengo.some((x) => x.includes(n)));
    // el resumen le preguntaba si retira o se lo enviamos (o le pedía la dirección) y contestó, sin cambiar
    // los productos: con eso queda confirmado (como el dato que faltaba, 9/10/2026; la base lo vuelve a
    // controlar en el modo 'cambio'). Juan Pablo, 12/12/2026: «que pregunte antes de generar el ticket».
    const entregaIncompleta = (t: unknown, d: unknown) => !t || (t === 'domicilio' && !String(d ?? '').trim());
    const completaLaEntrega = !!anterior && !!lineasDelCambio && !cambio?.frase
      && entregaIncompleta(anterior.tipo, anterior.direccion) && !entregaIncompleta(tipo, direccion);
    // lo mismo con el nombre: el resumen le preguntaba a nombre de quién y lo dijo (13/12/2026)
    const completaElNombre = !!anterior && !!lineasDelCambio && !cambio?.frase
      && !esNombreDePersona(anterior.nombre) && !sinNombre && !entregaIncompleta(tipo, direccion);
    const resumen = lineasDelCambio
      ? resumenDelCambio([noTengoNuevo.length ? lineaNoTengo(noTengoNuevo) : null, ...lineasDelCambio, lineaTotal, cambio?.frase ? lineaEfectivo : null], cierreDelResumen)
      : [
        // lo que falta, de entrada (3/12/2026)
        noTengo.length ? lineaNoTengo(noTengo) : null,
        // las personas van acá y no al final: crear_pedido compara este texto, letra por letra, con el que vio el cliente
        ...cot.renglones.map((r: any) => `• ${nombrar(r)} — ${r.renglon}`),
        lineaTotal,
        lineaEfectivo,
        lineaEntrega,
        lineaMinimo,
        lineaFecha,
        indicaciones ? `Indicaciones: ${indicaciones}` : null,
        cierreDelResumen,
      ].filter(Boolean).join('\n');
    const { data, error } = await this.db.from('bot_cotizaciones').insert({
      linea, telefono, cliente_id: ident.clienteId ?? null, sucursal_id: cot.sucursalId,
      // sin decir: tipo vacío (la base no deja confirmarlo así: primero tiene que decir retiro o envío)
      items: cot.renglones, total: cot.total, tipo: tipo || null, direccion: tipo === 'domicilio' && direccion ? direccion : null,
      // las aclaraciones van primero: las notas se cortan a 300
      nombre: nombre || null, notas: notasConAclaraciones(input.notas, cot.renglones.filter((r: any) => r.aclaracion).map((r: any) => ({ nombre: String(r.nombre), texto: String(r.aclaracion) }))).slice(0,300) || null,
      entrega_fecha: fecha || null, entrega_franja: franja, resumen,
      // un pedido nuevo y aparte: la base no lo une al que ya tiene abierto (29/12/2026)
      ...(input.otro_pedido === true || anterior?.otro_pedido === true ? { otro_pedido: true } : {}),
    }).select('id').single();
    if (error || !data?.id) {
      this.log.error(`preparar_pedido: no se pudo guardar la cotización de ${telefono}: ${error?.message ?? 'sin id'} · input=${JSON.stringify(input).slice(0, 300)}`);
      throw new BadRequestException('No se pudo guardar el resumen: no pidas confirmación todavía');
    }
    return {
      cotizacionId: data.id, resumen, total: cot.total, renglones: cot.renglones, ...((cot as any).totalEfectivo ? { totalEfectivo: (cot as any).totalEfectivo } : {}), ...(avisoFecha ? { avisoFecha } : {}), ...(afuera.length ? { sinIncluir: afuera, aviso: 'El resumen ya dice arriba lo que no hay («De esto no tengo»): devolvelo tal cual, sin nombrarlo de nuevo.' } : {}),
      ...(noTengo.length ? { hayNoTengo: true } : {}),
      ...(faltaAlgoNuevo ? { faltaAlgoNuevo: true } : {}),
      // el pedido que el cliente ya había visto y lo que cambió (para confirmar el sí con un cambio, 5/12/2026)
      ...(anterior && lineasDelCambio ? { anterior: { id: anterior.id, total: Number(anterior.total) }, cambio: cambioConfirmado } : {}),
      ...(noLlegaAlEnvio || completoEseDia ? { pasoARetiro: true } : {}),
      ...(faltaLaDireccion || sinDecirLaEntrega ? { faltaLaEntrega: true } : {}),
      ...(completaLaEntrega ? { completaLaEntrega: true } : {}),
      ...(sinNombre ? { faltaElNombre: true } : {}),
      ...(completaElNombre ? { completaElNombre: true } : {}),
    };
  }

  /**
   * Lo que frena confirmar un pedido sin el «sí» limpio (con el dato que faltaba o con un cambio):
   * un pago o una consulta de pago abierta de este chat (6 h), o un pedido confirmado hace menos de
   * 15 min; si la base no contesta, también (nunca se confirma a ciegas). '' si nada lo frena.
   */
  private async frenoParaConfirmarSolo(linea: string, telefono: string): Promise<string> {
    const desde6h = new Date(Date.now() - 6 * 3600_000).toISOString();
    const pagos = await this.db.from('bot_pagos_en_confirmacion').select('id').eq('linea', linea).eq('telefono_cliente', telefono)
      .is('confirmado_en', null).gte('creado_en', desde6h).limit(1).then((r: any) => r, () => ({ error: true }));
    const recientes = await this.db.from('bot_cotizaciones').select('id').eq('telefono', telefono).eq('linea', linea)
      .gte('confirmada_en', new Date(Date.now() - 15 * 60_000).toISOString()).limit(1).maybeSingle().then((r: any) => r, () => ({ error: true }));
    return pagos?.error || recientes?.error ? 'la base no contestó'
      : (Array.isArray(pagos?.data) ? pagos.data.length : pagos?.data ? 1 : 0) > 0 ? 'hay un pago abierto'
        : recientes?.data ? 'hay un pedido confirmado hace menos de 15 min' : '';
  }

  /**
   * CONFIRMADO ES CONFIRMADO (Leandro, 7/12/2026: «si una vez dijo confirmado, ya está confirmado y no
   * hace más preguntas»). Si el último pedido de esta charla (de hoy, últimas 6 h) ya está confirmado y
   * lo que manda el cliente es del MISMO pedido (comparte productos), el cambio va directo a ese pedido
   * con editar_pedido (la misma función de la pantalla: stock, precio, total e historial, todo junto) y
   * se le contesta qué quedó. Antes le iba otro resumen con «¿Lo confirmo?» y su «sí» armaba un segundo
   * pedido. Retiro ↔ envío TAMBIÉN (12/12/2026): el pedido cambia de verdad (editar_pedido) y lo que
   * se le contesta sale de lo que quedó guardado, nunca de lo que pidió.
   * null = no hay pedido confirmado a la vista o es otro pedido: sigue el camino de siempre.
   */
  private async anotarEnElConfirmado(telefono: string, linea: string, input: any, textoCliente = ''): Promise<{ out: any; respuesta?: string } | null> {
    try {
      const hoyBA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
      // EL PEDIDO QUE CAMBIA NO SE DUPLICA (29/12/2026). Se miraba solo el último resumen, de hoy y de
      // las últimas 6 h: Ayelen confirmó 22:45, sumó una Savora 00:54 y le entró otro pedido entero.
      // Ahora vale el último pedido confirmado de la charla mientras siga abierto (72 h, o hasta el
      // día en que se entrega), aunque en el medio haya quedado un resumen sin confirmar.
      const desde = new Date(Date.now() - 14 * 86_400_000).toISOString();
      const { data: ultimo } = await this.db.from('bot_cotizaciones').select('id, pedido_id, confirmada_en, creada_en, otro_pedido')
        .eq('telefono', telefono).eq('linea', linea).gte('creada_en', desde)
        .order('creada_en', { ascending: false }).limit(1).maybeSingle();
      // está armando uno nuevo y aparte: lo que diga es de ese
      if (!ultimo || (!ultimo.pedido_id && ultimo.otro_pedido === true)) return null;
      let cot: any = ultimo;
      if (!ultimo.pedido_id) {
        ({ data: cot } = await this.db.from('bot_cotizaciones').select('id, pedido_id, confirmada_en, creada_en')
          .eq('telefono', telefono).eq('linea', linea).not('pedido_id', 'is', null).gte('creada_en', desde)
          .order('creada_en', { ascending: false }).limit(1).maybeSingle());
      }
      if (!cot?.pedido_id) return null;
      const { data: ped } = await this.db.from('pedidos').select('id, qr_retiro, estado, canal, destino_direccion, entrega_fecha, entrega_franja, notas, total')
        .eq('id', cot.pedido_id).maybeSingle();
      if (!ped?.id || ['cancelado', 'entregado'].includes(String(ped.estado))) return null;
      // pasadas las 6 h, solo si todavía está en el local y su día no pasó
      const horas = (Date.now() - Date.parse(String(cot.creada_en ?? ''))) / 3600_000;
      if (horas > 6) {
        const dia = String(ped.entrega_fecha ?? '').slice(0, 10);
        if (!['recibido', 'en_preparacion', 'listo'].includes(String(ped.estado)) || (dia ? dia < hoyBA : horas > 72)) return null;
      }
      const { data: filas } = await this.db.from('pedidos_items').select('producto_id, cantidad, productos(sku, nombre)').eq('pedido_id', ped.id);
      const actuales = (Array.isArray(filas) ? filas : []).map((f: any) => ({ productoId: String(f.producto_id), sku: String(f.productos?.sku ?? ''), cantidad: Number(f.cantidad) }));
      const nuevos = agruparItems((Array.isArray(input?.items) ? input.items : [])
        .map((i: any) => ({ sku: String(i?.sku ?? '').trim(), cantidad: Number(i?.cantidad) }))
        .filter((i: any) => i.sku && Number.isFinite(i.cantidad) && i.cantidad > 0));
      // otro pedido, el camino de siempre: lo dice el modelo («otra picada para el sábado») o no comparte
      // ni la mitad de lo confirmado (no se saca medio pedido por un pedido nuevo que repite un producto)
      if (input?.otro_pedido === true || !actuales.length) return null;
      const enComun = actuales.filter((a) => nuevos.some((n) => n.sku === a.sku)).length;
      if (!enComun || enComun * 2 < actuales.length) {
        // «Me agregás una Savora» (29/12/2026): mandó solo lo que suma. Va a ese pedido, sin sacar nada.
        // Con un resumen nuevo en el medio, solo si nombra el pedido («agregalo al pedido anterior»)
        if (!nuevos.length || !soloSuma(textoCliente) || (!ultimo.pedido_id && !nombraSuPedido(textoCliente))) return null;
        for (const a of actuales) {
          const n = nuevos.find((x) => x.sku === a.sku);
          if (n) n.cantidad = Math.round((n.cantidad + a.cantidad) * 1000) / 1000;
          else nuevos.push({ sku: a.sku, cantidad: a.cantidad });
        }
      }
      const codigo = String(ped.qr_retiro ?? '');

      // los productos: lo que cambia de cantidad, lo que ya no va y lo que se suma
      const renglones: { producto_id: string; antes: number; cantidad: number }[] = [];
      for (const a of actuales) {
        const n = nuevos.find((x) => x.sku === a.sku);
        if ((n?.cantidad ?? 0) !== a.cantidad) renglones.push({ producto_id: a.productoId, antes: a.cantidad, cantidad: n?.cantidad ?? 0 });
      }
      const sumados = nuevos.filter((n) => !actuales.some((a) => a.sku === n.sku));
      if (sumados.length) {
        const { data: prods } = await this.db.from('productos').select('id, sku').in('sku', sumados.map((x) => x.sku));
        for (const x of sumados) {
          const prod = (Array.isArray(prods) ? prods : []).find((p: any) => p?.sku === x.sku);
          if (!prod?.id) return null; // no se encuentra: el resumen de siempre lo dice
          renglones.push({ producto_id: String(prod.id), antes: 0, cantidad: x.cantidad });
        }
      }

      // la entrega y las indicaciones
      const campos: Record<string, string> = {};
      const tipo = String(input?.tipo ?? '').trim();
      let direccion = campoLimpio(input?.direccion);
      const fecha = campoLimpio(input?.entrega_fecha);
      const franja = ['mañana', 'tarde'].includes(input?.entrega_franja) ? String(input.entrega_franja) : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoyBA && fecha !== String(ped.entrega_fecha ?? '').slice(0, 10)) campos.entrega_fecha = fecha;
      if (franja && franja !== String(ped.entrega_franja ?? '')) campos.entrega_franja = franja;
      const esEnvio = String(ped.canal) === 'domicilio';
      const igual = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
      const sinCambios = { out: { ok: true, codigo, aviso: `El pedido ${codigo} ya está confirmado y no cambia nada: no armes otro resumen ni repitas la confirmación. Si preguntó algo, contestalo en una línea; si no, no_contestar.` } };
      // RETIRO ↔ ENVÍO DE VERDAD (12/12/2026, Nadina, PICKUP-85E43F341D9E): el pedido cambia en la base
      // (editar_pedido) y Envíos lo ve. Antes quedaba una nota al equipo para cambiarlo a mano, que nadie
      // podía hacer, y al cliente le llegaba «está listo para retirar».
      if (tipo === 'domicilio' && !esEnvio) {
        // los repartos de ese día ya están completos (23/12/2026)
        const completo = diaCompleto(await leerRepartos(this.db), campos.entrega_fecha ?? ped.entrega_fecha);
        if (completo) return { out: { ok: true, codigo, aviso: 'Los repartos de ese día ya están completos: sigue para retirar. La respuesta la arma el sistema.' }, respuesta: `${textoRepartosCompletos(completo)} El pedido ${codigo} queda para retirar en la sucursal Saint Thomas.` };
        // sin dirección: la de su último envío; si no hay, se le pide (sigue para retirar hasta que la pase)
        if (!/[a-záéíóúñ]/i.test(direccion) || !/\d/.test(direccion)) direccion = String((await this.identificarCliente(telefono).catch(() => null as any))?.ultimoEnvio?.direccion ?? '').trim();
        if (!direccion) return { out: { ok: true, codigo, aviso: `Pidió envío y falta la dirección: el pedido ${codigo} sigue para retirar hasta que la pase. La respuesta la arma el sistema.` }, respuesta: PIDE_LA_DIRECCION };
        // el mínimo del envío, como en el resumen (25/9/2026)
        if (Number(ped.total) < envioMinimo()) return { out: { ok: true, codigo, aviso: 'No llega al mínimo del envío: sigue para retirar. La respuesta la arma el sistema.' }, respuesta: `El envío es para pedidos desde $${pesos(envioMinimo())}: el pedido ${codigo} queda para retirar en la sucursal Saint Thomas.` };
        campos.canal = 'domicilio';
        campos.destino_direccion = direccion;
      } else if (tipo === 'pickup' && esEnvio) {
        // a retiro solo si ELLA lo pide: un «pickup» del modelo por costumbre no le saca el envío
        if (pideRetirar(textoCliente)) campos.canal = 'pickup';
      } else if (tipo === 'domicilio' && direccion && esEnvio && !igual(direccion, ped.destino_direccion)) campos.destino_direccion = direccion;
      // un envío que quiere pasar a un día con los repartos completos (23/12/2026): no se mueve solo
      if (esEnvio && campos.entrega_fecha && campos.canal !== 'pickup') {
        const completo = diaCompleto(await leerRepartos(this.db), campos.entrega_fecha);
        if (completo) return { out: { ok: true, codigo, aviso: 'Los repartos de ese día ya están completos: el pedido no cambió. Si dice que lo retira, preparar_pedido con tipo pickup y esa fecha. La respuesta la arma el sistema.' }, respuesta: `${textoRepartosCompletos(completo)} El pedido ${codigo} sigue como estaba. Si preferís pasar a buscarlo, decime «lo retiro» y lo cambio.` };
      }
      const nota = notasSinPagado(campoLimpio(input?.notas));
      const notaNueva = nota && !String(ped.notas ?? '').toLowerCase().includes(nota.toLowerCase()) ? nota : '';
      if (notaNueva) campos.notas = [String(ped.notas ?? '').trim(), notaNueva].filter(Boolean).join(' · ').slice(0, 2000);

      if (!renglones.length && !Object.keys(campos).length) return sinCambios;
      const { data, error } = await this.db.rpc('editar_pedido', { p_pedido: ped.id, p_renglones: renglones, p_campos: campos, p_usuario: null });
      if (error || !data) {
        const msg = String(error?.message ?? 'sin respuesta');
        this.log.warn(`el cambio de ${telefono} en el pedido ${codigo} (ya confirmado) no entró: ${msg}`);
        const falta = /No alcanza (.+?) en la sucursal: para este pedido hay ([\d,.]+)/.exec(msg);
        if (falta) return { out: { error: `No alcanza ${falta[1]}: para este pedido hay ${falta[2]}. Decíselo en una línea, sin otro resumen.` }, respuesta: `De ${falta[1]} no me alcanza: para tu pedido hay ${falta[2]}.` };
        // ya pagado o ya salió: lo nuevo va en otro pedido (el camino de siempre)
        if (/pagado|sali[oó]|entreg/i.test(msg)) return null;
        await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `Pedido ${codigo}: el cliente pidió cambiarlo por WhatsApp después de confirmarlo y no se pudo solo (${msg.slice(0, 120)}). Miralo en la charla.` }).then(() => null, () => null);
        return { out: { ok: true, codigo, aviso: 'El cambio quedó avisado al local. La respuesta la arma el sistema.' }, respuesta: `Listo, lo anoté para el pedido ${codigo}: lo ve el local.` };
      }
      const r: any = data;
      // la base dice que no cambió nada: no se le repite nada (si preguntó algo, lo contesta el modelo)
      if (!Number(r.cambios)) return sinCambios;
      // LO QUE SE LE DICE ES LO QUE QUEDÓ (12/12/2026): canal, dirección y total, de lo que devolvió la base
      const despues: Record<string, unknown> = r.despues && typeof r.despues === 'object' ? r.despues : {};
      const canal = 'canal' in despues ? (despues.canal === 'domicilio' ? 'domicilio' : 'pickup') : null;
      const direccionQuedo = 'destino_direccion' in despues || canal === 'domicilio' ? String(r.direccion ?? despues.destino_direccion ?? '').trim() : '';
      const respuesta = respuestaCambioEnElConfirmado({
        codigo, productos: (Array.isArray(r.productos) ? r.productos : []).map((x: any) => ({ nombre: String(x?.nombre ?? ''), antes: Number(x?.antes), despues: Number(x?.despues) })),
        canal, direccion: canal === 'pickup' ? null : direccionQuedo || null,
        dia: campos.entrega_fecha ? diaLegible(campos.entrega_fecha) : null, franja: campos.entrega_franja ?? null,
        nota: notaNueva || null, total: Number(r.total), totalAntes: Number(r.totalAntes), pesos,
      });
      this.log.log(`pedido ${codigo} (ya confirmado) cambiado por lo que mandó ${telefono}: ${respuesta}`);
      // quien lo está armando lo ve en su pantalla (29/12/2026)
      if (r.asignadoA && renglones.length && ['recibido', 'pagado', 'en_preparacion'].includes(String(r.estado))) {
        const cambios = avisoParaQuienArma(r);
        if (cambios.length) await this.db.from('pedidos_mensajes').insert(cambios.map((texto) => ({ pedido_id: ped.id, de: null, lado: 'caja', texto }))).then(() => null, () => null);
      }
      await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `Pedido ${codigo}: el cliente lo cambió por WhatsApp después de confirmarlo. ${respuesta.replace(/^Listo, anotado en el pedido \S+\.\s*/, '')}`.slice(0, 500) }).then(() => null, () => null);
      return { out: { ok: true, codigo, total: Number(r.total), aviso: `El pedido ${codigo} ya estaba confirmado: el cambio quedó en ese pedido. No prepares otro ni pidas confirmación. La respuesta la arma el sistema.` }, respuesta };
    } catch (e: any) {
      this.log.warn(`anotarEnElConfirmado ${telefono}: ${e?.message ?? e}`);
      return null;
    }
  }

  /**
   * El pedido que el cliente tiene a la vista: el último resumen de esta charla, de hoy y de las
   * últimas 6 horas, todavía sin confirmar. Sin base (o con error), ninguno: va la lista entera.
   */
  private async pedidoEnCurso(telefono: string, linea: string): Promise<any | null> {
    try {
      const hoyBA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
      const desde = new Date(Math.max(Date.now() - 6 * 3600_000, Date.parse(`${hoyBA}T00:00:00-03:00`))).toISOString();
      const { data, error } = await this.db.from('bot_cotizaciones')
        .select('id, items, total, tipo, direccion, nombre, notas, entrega_fecha, entrega_franja, resumen, creada_en, pedido_id, confirmada_en, otro_pedido')
        .eq('telefono', telefono).eq('linea', linea).gte('creada_en', desde)
        .order('creada_en', { ascending: false }).limit(1).maybeSingle();
      if (error || !data || (data as any).pedido_id || (data as any).confirmada_en || !(data as any).resumen) return null;
      return data;
    } catch {
      return null;
    }
  }

  async crearPedido(
    dto: { telefono: string; linea?: string; confirmacion?: string; resumenPresentado?: string; items?: {sku:string;cantidad:number}[]; tipo?: string; modo?: 'si' | 'comprobante' | 'dato' | 'cambio'; cotizacionId?: string; monto?: number },
    // recienPreguntado: el «¿Lo confirmo?» es el último mensaje del bot y la charla sigue viva
    // (deja recotizar aunque la cotización tenga más de 3 h). aceptaDato: vale el mismo
    // nombre o dirección como un sí. El endpoint POST bot/pedidos/crear no pasa nada.
    // presentadoEn: cuándo se le mostró ese «¿Lo confirmo?» (el freno de las difusiones mira desde ahí)
    // estricto: false solo cuando el modelo ya leyó el mensaje y pidió crear el pedido (herramienta crear_pedido)
    // agregado (5/12/2026): lo que el cliente sumó a su sí y va en la confirmación: el cambio que se
    // hizo, el dato que se anota en el pedido y la respuesta a la pregunta que hizo
    opciones: { recienPreguntado?: boolean; aceptaDato?: boolean; presentadoEn?: string; estricto?: boolean; agregado?: { cambio?: string; nota?: string; respuesta?: string } } = {},
  ) {
    // modo 'comprobante' (decisión de Leandro, 5/10/2026): el cliente mandó el
    // comprobante del resumen que vio, por el total de lista o el de efectivo.
    // No hace falta el «sí»: lo reemplaza el pago, y el monto lo vuelve a
    // controlar la base (confirmar_cotizacion_bot con p_modo 'comprobante').
    // Las guardas de la charla están en pago-confirma.ts › pedidoPorComprobante.
    const porComprobante = dto.modo === 'comprobante';
    // modo 'dato' (9/10/2026, cierre-con-dato.ts): el cliente vio la lista con el
    // total y dio el nombre o la dirección que faltaba. Lo decide el handler de
    // preparar_pedido con la cotización recién creada; la base lo vuelve a controlar.
    const porDato = dto.modo === 'dato';
    // modo 'cambio' (5/12/2026, proceso-pedido.ts): el cliente dijo que sí al pedido que vio y
    // cambió algo; lo decide el handler de preparar_pedido con la cotización recién armada con
    // el cambio. La base controla que haya un pedido anterior a la vista y que no diga que no.
    const porCambio = dto.modo === 'cambio';
    // la cotización se busca en la charla de SU línea: sin línea, la principal (6/10/2026)
    const lineaDelPedido = dto.linea || (await this.lineas.principal());
    if (porComprobante ? !dto.cotizacionId || !(Number(dto.monto) > 0) : !String(dto.confirmacion ?? '').trim() || ((porDato || porCambio) && !dto.cotizacionId)) throw new BadRequestException('NO se creó el pedido: falta confirmación inequívoca');
    if (porCambio && noEsUnSi(dto.confirmacion ?? '')) throw new BadRequestException('NO se creó el pedido: falta confirmación inequívoca');
    let { data: q, error } = await this.db.from('bot_cotizaciones').select('*')
      .eq('telefono', dto.telefono).eq('linea', lineaDelPedido).order('creada_en', { ascending: false }).limit(1).maybeSingle();
    // NUNCA EL MISMO PEDIDO DOS VECES (4/12/2026, banco pedido-03): si en esta charla ya se confirmó,
    // en las últimas 6 h, un pedido con los mismos productos, cantidades y entrega, no se crea otro.
    if (q && !q.pedido_id && !q.confirmada_en) {
      const { data: previos } = await this.db.from('bot_cotizaciones').select('items, tipo, pedido_id, confirmada_en')
        .eq('telefono', dto.telefono).eq('linea', lineaDelPedido).not('pedido_id', 'is', null)
        .gte('confirmada_en', new Date(Date.now() - 6 * 3600_000).toISOString()).limit(5);
      // si la base no contesta una lista, no se frena nada: sigue el control de siempre
      const igual = (Array.isArray(previos) ? previos : []).find((x: any) => mismoPedido(x, q));
      if (igual) {
        const { data: ped } = await this.db.from('pedidos').select('qr_retiro, estado').eq('id', igual.pedido_id).maybeSingle();
        if (ped && ped.estado !== 'cancelado') throw new BadRequestException(`NO se creó el pedido: ese mismo pedido ya está confirmado (${ped.qr_retiro ?? 'código en el sistema'}). No crees otro: si dice cómo paga o pregunta algo, contestá eso sobre el que ya está.`);
      }
    }
    // EL «SÍ» AL «¿LO CONFIRMO?» CONFIRMA SI NADA CAMBIÓ (Leandro, 9/10/2026, noche:
    // «te ha dicho que sí, a nombre de Leandro… ¿para qué me vuelve a preguntar?»).
    //  - Qué es aceptar lo decide UNA regla, aceptaElResumen (cierre-con-dato.ts): un sí
    //    («Sii», «👍», «Hola, sí», «Sí, para retirar»), sin agregados («Sí, sumale una
    //    coca» no), o el MISMO nombre o dirección del resumen («A nombre de Leandro»).
    //  - La base le da 30 minutos a una cotización y el servidor 3 horas: pasado eso
    //    el «sí» se rechazaba, el bot rearmaba el resumen y preguntaba otra vez. Ahora,
    //    si el cliente acepta lo que vio hace poco (cotización de menos de 3 h, o el bot
    //    acaba de preguntar), se recotiza lo mismo en silencio: si sale igual (mismos
    //    productos, precios y total en efectivo) se confirma; si cambió algo, el
    //    resumen nuevo una vez. Un «sí» días después no recotiza (revisión del 9/10).
    //  - Si después del resumen le llegó una difusión o un mensaje programado, el «sí»
    //    puede ser a eso: no se confirma sin el modelo.
    const ultimo = String(dto.resumenPresentado ?? '');
    let aceptaConElDato = false;
    let aceptaConAgregado = false;
    let confirmacionParaLaBase = String(dto.confirmacion ?? '');
    if (!porComprobante && !porDato && !porCambio) {
      const pideConfirmo = !!q && RE_LO_CONFIRMO.test(ultimo) && contieneMonto(ultimo, Number(q.total));
      // un pedido ya confirmado no se vuelve a confirmar (un «Sip» después de «Recibido. Tu pedido… quedó confirmado»)
      if (q && (q.pedido_id || q.confirmada_en)) throw new BadRequestException('NO se creó el pedido: ese pedido ya está confirmado');
      const acepta = aceptaElResumen(dto.confirmacion ?? '', q, { estricto: opciones.estricto !== false });
      aceptaConElDato = acepta.modo === 'dato' && pideConfirmo && opciones.aceptaDato !== false;
      // EL SÍ CON ALGO MÁS (Leandro, 5/12/2026: «no tiene que volver a repetirle si lo confirma»):
      // «Perfecto. Mañana a las 9 retiro», «Sí. ¿Dónde están ubicados?». El modelo leyó el mensaje
      // y dice que es un sí; vale si no dice que no (noEsUnSi). La base lo vuelve a mirar (modo 'acepta').
      aceptaConAgregado = opciones.estricto === false && acepta.modo !== 'si' && !aceptaConElDato && !noEsUnSi(dto.confirmacion ?? '');
      if (acepta.modo !== 'si' && !aceptaConElDato && !aceptaConAgregado) throw new BadRequestException('NO se creó el pedido: falta confirmación inequívoca');
      // un sí que suma, saca o cambia retiro por envío (o al revés) no confirma lo de antes: va con
      // el cambio. El día y la hora no cuentan acá («Perfecto. Mañana a las 9 retiro» es el mismo
      // retiro): el modelo los compara con la entrega del resumen y, si es otro día, va con el cambio
      const sinCuando = sinElCuando(dto.confirmacion ?? '');
      if (aceptaConAgregado && (siConAgregado(sinCuando) || cambiaLaModalidad(sinCuando, q?.tipo))) {
        throw new BadRequestException('NO se creó el pedido: el cliente cambió algo con su sí (productos, cantidades o la entrega). Llamá preparar_pedido con el pedido cambiado y ya_confirmo true: queda confirmado con el cambio, sin volver a preguntar.');
      }
      // ENVÍO SIN DIRECCIÓN (12/12/2026): el sí no alcanza, sin dirección no sale. Se le pide (una
      // línea) y con la dirección queda confirmado. Antes el envío pasaba solo a retiro.
      if (q && q.tipo === 'domicilio' && !/\d/.test(String(q.direccion ?? ''))) throw new BadRequestException(FALTA_LA_DIRECCION);
      // NO DIJO SI RETIRA O SE LO ENVIAMOS (12/12/2026): sin eso no hay ticket de retiro ni de envío
      if (q && q.tipo !== 'pickup' && q.tipo !== 'domicilio') throw new BadRequestException(FALTA_LA_ENTREGA);
      // NO SE SABE A NOMBRE DE QUIÉN (13/12/2026): el ticket no sale con un teléfono por nombre; se le
      // pregunta (una línea) y con el nombre queda confirmado
      if (q && !esNombreDePersona(q.nombre)) throw new BadRequestException(FALTA_EL_NOMBRE);
      // a la base le llega lo que escribió el cliente («dale · Joya, sí» si no empieza con un sí que ella conozca)
      if (acepta.modo === 'si') confirmacionParaLaBase = acepta.paraLaBase;
      if (q && !error) {
        // desde que se le presentó el «¿Lo confirmo?» (o desde la cotización); si la base no contesta, no se confirma
        const corte = [String(q.creada_en), opciones.presentadoEn].filter(Boolean).sort().pop() as string;
        const { data: difusion, error: eDifusion } = await this.db.from('bot_envios').select('waha_id').eq('telefono', dto.telefono)
          .in('origen', ['difusion', 'programado']).gte('creado_en', corte).limit(1);
        if (eDifusion || (Array.isArray(difusion) ? difusion.length : difusion)) throw new BadRequestException('NO se creó el pedido: después del resumen le llegó una difusión o un mensaje programado (o no se pudo verificar); el «sí» puede ser a eso. Preguntale si confirma el pedido.');
      }
      // EL SÍ A UN ENVÍO PARA UN DÍA QUE YA ESTÁ COMPLETO (23/12/2026: el resumen es de antes): va el
      // resumen nuevo, para retirar, y se confirma con ese
      if (q && !error && q.tipo === 'domicilio' && diaCompleto(await leerRepartos(this.db), q.entrega_fecha)) {
        const nueva: any = await this.prepararPedido(dto.telefono, lineaDelPedido, {
          tipo: q.tipo, nombre: q.nombre ?? '', direccion: q.direccion ?? '', notas: q.notas ?? '',
          entrega_fecha: q.entrega_fecha ?? '', entrega_franja: q.entrega_franja ?? '', ...(q.otro_pedido === true ? { otro_pedido: true } : {}),
          items: ((q.items ?? []) as any[]).map((r) => ({ sku: String(r.sku), cantidad: Number(r.cantidad), ...(r.aclaracion ? { aclaracion: String(r.aclaracion) } : {}) })),
        }, undefined, undefined, undefined, undefined, { completo: true });
        this.log.log(`el sí de ${dto.telefono} era a un envío para un día con los repartos completos: va el resumen para retirar`);
        return { recotizado: true, cotizacionId: nueva.cotizacionId, total: Number(nueva.total), ...(nueva.totalEfectivo ? { totalEfectivo: nueva.totalEfectivo } : {}), renglones: nueva.renglones, respuesta: nueva.resumen } as any;
      }
      const edad = q ? Date.now() - new Date(q.creada_en).getTime() : Infinity;
      const hoyBA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
      const fechaPasada = !!q?.entrega_fecha && String(q.entrega_fecha).slice(0, 10) < hoyBA;
      const vencida = !!q && !q.confirmada_en && !q.pedido_id && !q.recotizada_en
        && ((!!q.vence_en && new Date(q.vence_en).getTime() <= Date.now()) || edad >= 3 * 3600_000 || (aceptaConElDato && edad >= 10 * 60_000));
      // con la fecha de entrega ya pasada no se recotiza: la base la rechaza y el modelo pide otra fecha
      if (!error && vencida && pideConfirmo && !fechaPasada && (edad < 3 * 3600_000 || opciones.recienPreguntado === true)) {
        // la toma una sola vez: dos mensajes a la vez no recotizan dos veces (dos pedidos)
        const { data: tomada, error: eTomar } = await this.db.from('bot_cotizaciones').update({ recotizada_en: new Date().toISOString() })
          .eq('id', q.id).is('recotizada_en', null).is('pedido_id', null).select('id');
        if (eTomar || !(Array.isArray(tomada) ? tomada.length : tomada)) throw new BadRequestException('NO se creó el pedido: esa cotización ya se está recotizando en otro mensaje');
        const nueva: any = await this.prepararPedido(dto.telefono, lineaDelPedido, {
          tipo: q.tipo, nombre: q.nombre ?? '', direccion: q.direccion ?? '', notas: q.notas ?? '',
          entrega_fecha: q.entrega_fecha ?? '', entrega_franja: q.entrega_franja ?? '', ...(q.otro_pedido === true ? { otro_pedido: true } : {}),
          items: ((q.items ?? []) as any[]).map((r) => ({ sku: String(r.sku), cantidad: Number(r.cantidad), ...(r.aclaracion ? { aclaracion: String(r.aclaracion) } : {}) })),
        // la recotización muestra los precios nuevos: va la lista entera
        }, undefined, undefined, undefined, undefined, { completo: true });
        if (nueva.avisoFecha) throw new BadRequestException('NO se creó el pedido: la fecha de entrega ya pasó. Pedile otra fecha al cliente y volvé a preparar el pedido.');
        // lo que vio el cliente, renglón por renglón: producto, cantidad, precio, presentación y efectivo
        const firma = (rs: any[]) => (rs ?? []).map((r) => [r.sku, Number(r.cantidad), Math.round(Number(r.precioUnitario ?? 0) * 100), Number(r.unidades_pack ?? r.unidadesPorVenta ?? 1), Math.round(Number(r.subtotalEfectivo ?? r.subtotal ?? 0))].join('|')).sort().join('#');
        const efectivo = (rs: any[]) => Math.round((rs ?? []).reduce((t, r) => t + Number(r?.subtotalEfectivo ?? r?.subtotal ?? 0), 0));
        const cambio = Math.round(Number(nueva.total)) !== Math.round(Number(q.total)) || firma(q.items) !== firma(nueva.renglones) || efectivo(q.items) !== efectivo(nueva.renglones);
        if (cambio) {
          this.log.warn(`la cotización de ${dto.telefono} venció y al recotizar cambió ($${pesos(Number(q.total))} → $${pesos(Number(nueva.total))}): se muestra el resumen nuevo`);
          return { recotizado: true, cotizacionId: nueva.cotizacionId, total: Number(nueva.total), ...(nueva.totalEfectivo ? { totalEfectivo: nueva.totalEfectivo } : {}), renglones: nueva.renglones, respuesta: nueva.resumen } as any;
        }
        this.log.log(`la cotización de ${dto.telefono} había vencido: recotizada igual ($${pesos(Number(q.total))}), se confirma`);
        ({ data: q, error } = await this.db.from('bot_cotizaciones').select('*').eq('id', nueva.cotizacionId).maybeSingle());
      }
    }
    // EL BUCLE DEL "¿LO CONFIRMO?" (Catalina, 21/9/2026). Antes se exigía que el
    // último mensaje del bot fuera IDÉNTICO al resumen de preparar_pedido. Pero
    // entre el resumen y el "sí" el cliente contesta cosas ("efectivo", "recibe
    // Catalina") y el bot escribe un mensaje nuevo con el mismo total y otra vez
    // "¿Lo confirmo?". Ese mensaje ya no era el resumen: el "sí" se rechazaba,
    // el bot volvía a preguntar, y así tres veces. Ahora también vale que el
    // último mensaje del bot pregunte "¿Lo confirmo?" con el MISMO total de la
    // cotización vigente (misma plata, misma charla, cotización fresca).
    const totalTxt = q ? `$${pesos(Number(q.total))}` : '';
    const fresca = !!q && !q.confirmada_en && Date.now() - new Date(q.creada_en).getTime() < 3 * 3600_000;
    const coincideResumen = !!q && !!ultimo && q.resumen === ultimo;
    const preguntaConMismoTotal = fresca && /¿lo confirmo\?/i.test(ultimo) && !!totalTxt && ultimo.includes(totalTxt);
    // por comprobante: la cotización que se evaluó tiene que seguir siendo la última, sin pedido y fresca
    const laDelComprobante = porComprobante && !!q && q.id === dto.cotizacionId && !q.pedido_id && fresca;
    // por el dato: la cotización tiene que ser la recién creada en este turno (menos de 10 min), sin pedido
    const laDelDato = (porDato || porCambio) && !!q && q.id === dto.cotizacionId && !q.pedido_id && !q.confirmada_en && Date.now() - new Date(q.creada_en).getTime() < 10 * 60_000;
    if (error || !q || !(porComprobante ? laDelComprobante : porDato || porCambio ? laDelDato : coincideResumen || preguntaConMismoTotal)) throw new BadRequestException('NO se creó el pedido: usá preparar_pedido para mostrar un resumen verificable y esperá confirmación');
    // el dato que sumó a su sí («Retira mañana a las 9») va a las notas del pedido, para quien lo
    // arma (la base las copia de la cotización); la forma de pago dicha ahí también cuenta (5/12/2026)
    const nota = String(opciones.agregado?.nota ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (nota && !String(q.notas ?? '').toLowerCase().includes(nota.toLowerCase())) {
      const notas = [String(q.notas ?? '').trim(), notasSinPagado(nota)].filter(Boolean).join(' · ').slice(0, 300);
      const { error: eNota } = await this.db.from('bot_cotizaciones').update({ notas }).eq('id', q.id).is('pedido_id', null);
      if (eNota) this.log.warn(`no pude anotar «${nota}» en la cotización de ${dto.telefono}: ${eNota.message}`);
      else q = { ...q, notas };
    }
    // p_monto viaja solo en el modo 'comprobante'; los otros modos llaman igual que siempre
    const { data: id, error: e } = await this.db.rpc('confirmar_cotizacion_bot', porComprobante
      ? { p_id: q.id, p_telefono: dto.telefono, p_linea: lineaDelPedido, p_confirmacion: String(dto.confirmacion ?? '').slice(0, 300), p_modo: 'comprobante', p_monto: Number(dto.monto) }
      : porDato || aceptaConElDato
        ? { p_id: q.id, p_telefono: dto.telefono, p_linea: lineaDelPedido, p_confirmacion: String(dto.confirmacion ?? '').slice(0, 300), p_modo: 'dato' }
        : porCambio || aceptaConAgregado
          ? { p_id: q.id, p_telefono: dto.telefono, p_linea: lineaDelPedido, p_confirmacion: String(dto.confirmacion ?? '').slice(0, 300), p_modo: porCambio ? 'cambio' : 'acepta' }
          : { p_id: q.id, p_telefono: dto.telefono, p_linea: lineaDelPedido, p_confirmacion: confirmacionParaLaBase });
    if (e || !id) throw new BadRequestException(e?.message ?? 'No se pudo confirmar el pedido');
    // la forma de pago, la cuenta corriente y el mensaje de confirmación: los mismos que usa
    // «Cargar el pedido» desde la caja (28/11/2026, confirmo-sin-pedido.ts)
    const { ped, respuesta } = await this.cierreDelPedido(q, id, dto.telefono, { porComprobante, ultimo });
    // lo que sumó a su sí va en la misma confirmación, sin la lista: el cambio, el dato y la respuesta
    const conAgregado = opciones.agregado ? confirmadoConAgregado(respuesta, { cambio: opciones.agregado.cambio, nota, respuesta: opciones.agregado.respuesta }) : respuesta;
    return { pedidoId: id, codigoRetiro: ped.qr_retiro, total: Number(ped.total), estado: ped.estado, respuesta: conAgregado };
  }

  /**
   * El pedido recién confirmado: la forma de pago (transferencia, cuenta corriente) y el mensaje
   * de confirmación para el cliente. Lo usan crearPedido y «Cargar el pedido» desde la caja
   * (28/11/2026): al cliente le llega lo mismo por los dos caminos.
   */
  private async cierreDelPedido(q: any, id: string, telefono: string, o: { porComprobante: boolean; ultimo: string }): Promise<{ ped: any; respuesta: string }> {
    const porComprobante = o.porComprobante;
    const ultimo = o.ultimo;
    const dto = { telefono };
    const ped: any = await this.pedidos.obtener(id);
    // EL NOMBRE QUEDA EN SU FICHA (13/12/2026): a quien compró sin decirlo se le anotaba el teléfono
    // como nombre («11 5782-0991»). Si la ficha no tiene un nombre de verdad, toma el de este pedido:
    // la próxima vez no se le pregunta. Una ficha con nombre no se toca (quien retira puede ser otro).
    if (esNombreDePersona(q.nombre)) {
      try {
        const { data: fila } = await this.db.from('pedidos').select('cliente_id, cliente:clientes(nombre)').eq('id', id).maybeSingle();
        const clienteId = (fila as any)?.cliente_id;
        if (clienteId && !esNombreDePersona((fila as any)?.cliente?.nombre)) {
          const { error: eNombre } = await this.db.from('clientes').update({ nombre: String(q.nombre).trim() }).eq('id', clienteId);
          if (eNombre) this.log.warn(`pedido ${ped.qr_retiro}: no pude anotar el nombre en la ficha del cliente: ${eNombre.message}`);
        }
      } catch (e: any) {
        this.log.warn(`pedido ${ped.qr_retiro}: no pude mirar la ficha del cliente para anotarle el nombre: ${e?.message ?? e}`);
      }
    }
    // si ya dijo cómo paga, se repite eso y no "efectivo o tarjeta" (25/9/2026)
    // con el descuento en efectivo o transferencia (30/9/2026), los dos totales
    const totalLista = Number(ped.total);
    const totalEfectivo = Math.round(((q.items ?? []) as any[]).reduce((s2: number, r: any) => s2 + Number(r?.subtotalEfectivo ?? r?.subtotal ?? 0), 0));
    const hayDescuento = totalEfectivo > 0 && totalEfectivo < Math.round(totalLista);
    const notas = String(q.notas ?? '');
    // la forma de pago la deciden las notas con el mismo criterio que la base
    // (forma_pago_de_texto: la que aparece primero). Antes la transferencia no se
    // miraba y el pedido de St (DOM-1284BEF14D1D, «Paga con transferencia») decía
    // «Se abona al recibir, en efectivo o tarjeta» (21/11/2026)
    let paga = formaDePagoDeNotas(notas);
    // «Perfecto, por transferencia: el alias te llega…» y el «sí»: paga por
    // transferencia aunque las notas del resumen no lo digan
    if (paga !== 'transferencia' && !porComprobante && /el alias te llega cuando/i.test(ultimo)) {
      paga = 'transferencia';
      const { error: eForma } = await this.db.from('pedidos').update({ forma_pago: 'transferencia' }).eq('id', id);
      if (eForma) this.log.warn(`pedido ${ped.qr_retiro}: no pude marcar la transferencia: ${eForma.message}`);
    }
    const cobro = hayDescuento
      ? (paga === 'efectivo' ? `en efectivo: $${pesos(totalEfectivo)}` : paga === 'tarjeta' ? `con tarjeta: $${pesos(totalLista)}` : `$${pesos(totalLista)} con tarjeta o $${pesos(totalEfectivo)} en efectivo o transferencia`)
      : (paga === 'efectivo' ? 'en efectivo' : paga === 'tarjeta' ? 'con tarjeta' : 'en efectivo o tarjeta');
    const envio = q.tipo === 'domicilio' ? `Envío sin cargo${q.direccion ? ` a ${String(q.direccion).trim().replace(/\.$/, '')}` : ''}. ` : '';
    // A CUENTA CORRIENTE (26/11/2026): solo si quien escribe tiene una (la suya o la de la casa a la
    // que está unida). El pedido queda a nombre del titular, así al entregar se carga a su cuenta.
    const envioA = q.tipo === 'domicilio' && String(q.direccion ?? '').trim() ? String(q.direccion) : '';
    const dicha = paga === 'cuenta_corriente'
      ? ((await (envioA ? this.identificarCliente(dto.telefono, { direccion: envioA }) : this.identificarCliente(dto.telefono)).catch(() => null)) as any)?.cuentaCorriente ?? null
      : null;
    // reconocida solo por la dirección: vale con envío a esa misma casa (nadie retira a cuenta ajena diciendo una dirección)
    const cuenta = dicha && (!dicha.porDireccion || (envioA && mismaDireccion(direccionDe(dicha.porDireccion), direccionDe(envioA)))) ? dicha : null;
    if (cuenta) {
      const { error: eCuenta } = await this.db.from('pedidos').update({ cliente_id: cuenta.titularId, forma_pago: 'cuenta_corriente' }).eq('id', id);
      if (eCuenta) this.log.warn(`pedido ${ped.qr_retiro}: no pude dejarlo a la cuenta de ${cuenta.titular}: ${eCuenta.message}`);
    }
    // EL ALIAS, CON EL PEDIDO LISTO (21/11/2026): el que transfiere no recibe el alias ahora
    const cierre = cuenta
      ? cierreCuentaCorriente(cuenta, envio)
      // dijo cuenta corriente y no se le reconoce una (o es retiro con la cuenta de una dirección):
      // no se le promete nada (consulta silenciosa); el pedido queda «cuenta corriente» y lo ve la caja
      : paga === 'cuenta_corriente'
        ? envio.trim()
      : paga === 'transferencia'
        ? `${envio}Se abona por transferencia${hayDescuento ? `: $${pesos(totalEfectivo)}` : ''}. ${aliasAlListo(ped.qr_retiro)}`
        : `${envio}${q.tipo === 'domicilio' ? 'Se abona al recibir' : 'Se abona al retirar'}, ${cobro}.`;
    // por comprobante: «Recibido. Tu pedido X quedó confirmado…», sin «se abona» (ya transfirió)
    // EL OK = ADENTRO, EN UNA LÍNEA (Leandro, 3/12/2026: «basta de tanta charla»; proceso-pedido.ts).
    // El total, la entrega y el cobro ya estaban en el resumen que aceptó: solo va lo que cambia
    // algo (el alias llega con el pedido listo, o va a su cuenta corriente).
    void cierre; void cobro;
    const respuesta = porComprobante
      ? respuestaPedidoPorComprobante({ codigo: ped.qr_retiro, tipo: q.tipo, direccion: q.direccion })
      : respuestaPedidoConfirmado(ped.qr_retiro, cuenta ? cierreCuentaCorriente(cuenta, '') : paga === 'transferencia' ? aliasAlListo(null) : null);
    return { ped, respuesta };
  }

  /**
   * Un pedido que el cliente confirmó y no se pudo cargar sale a administración
   * (avisos_pedidos, tipo pedido_sin_cargar: lo manda y lo vigila el mismo
   * circuito que los pedidos nuevos). Uno por chat cada 10 minutos.
   */
  private async encolarPedidoSinCargar(linea: string, telefono: string, nota: string, opciones: { salvoPedidoReciente?: boolean } = {}) {
    // el banco de pruebas y "Probar el bot" del panel no le escriben a administración
    // (el simulador usa 11 + 8 dígitos y nunca pasa por bot_entrantes: así no se
    // confunde con un chat real que tenga esa forma)
    if (/^54911000000\d{1,3}$/.test(telefono)) return;
    if (/^11\d{8}$/.test(telefono)) {
      const { data: real } = await this.db.from('bot_entrantes').select('waha_id').like('chat', `${telefono}@%`).limit(1);
      if (!(real ?? []).length) return;
    }
    try {
      if (opciones.salvoPedidoReciente) {
        // si la ÚLTIMA cotización del chat ya tiene pedido, hablaba de ese; si hay
        // una más nueva sin confirmar, es otro pedido y el aviso sale
        const { data: ultima } = await this.db.from('bot_cotizaciones').select('pedido_id, confirmada_en')
          .eq('telefono', telefono).eq('linea', linea).order('creada_en', { ascending: false }).limit(1).maybeSingle();
        const confirmada = (ultima as any)?.pedido_id && (ultima as any)?.confirmada_en ? new Date((ultima as any).confirmada_en).getTime() : 0;
        if (confirmada && Date.now() - confirmada < 6 * 3600_000) return;
      }
      const { data: prev } = await this.db.from('avisos_pedidos').select('id').eq('tipo', 'pedido_sin_cargar')
        .eq('detalle->>telefono', telefono).gte('creado_en', new Date(Date.now() - 10 * 60_000).toISOString()).limit(1).maybeSingle();
      if (prev) return;
      const { error } = await this.db.from('avisos_pedidos').insert({ tipo: 'pedido_sin_cargar', detalle: { linea, telefono, nota: nota.slice(0, 1000) } });
      if (error) {
        this.log.error(`no pude encolar el aviso de pedido sin cargar de ${telefono}: ${error.message}`);
        // que al menos quede la nota y la campanita
        await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `PEDIDO SIN CARGAR (no salió el aviso a administración): ${nota.slice(0, 900)}` }).then(() => null, () => null);
        await this.db.from('alertas_internas').insert({ para_usuario: null, tipo: 'pedido_sin_aviso', titulo: `Pedido sin cargar de ${await this.nombreDeContacto(telefono).catch(() => SIN_NOMBRE)}: no salió el aviso a administración`, detalle: nota.slice(0, 900), referencia: { linea, telefono } }).then(() => null, () => null);
      }
      else this.log.error(`pedido confirmado SIN cargar de ${telefono}: sale a administración`);
    } catch (e: any) {
      this.log.error(`no pude encolar el aviso de pedido sin cargar de ${telefono}: ${e?.message ?? e}`);
    }
  }

  // ---- «CONFIRMÓ Y NO ENTRÓ» (Leandro, 28/11/2026, confirmo-sin-pedido.ts) ----

  /** El chat es del banco de pruebas o de «Probar el bot» del panel: a la caja no le suena nada. */
  private async esChatDePrueba(telefono: string): Promise<boolean> {
    if (/^54911000000\d{1,3}$/.test(telefono)) return true;
    if (/^11\d{8}$/.test(telefono)) {
      const { data: real } = await this.db.from('bot_entrantes').select('waha_id').like('chat', `${telefono}@%`).limit(1);
      return !(real ?? []).length;
    }
    return false;
  }

  /**
   * El cliente dijo que sí o habló de pagar: si tiene un resumen con precio de las últimas 3 h
   * sin pedido, queda anotado (uno abierto por charla; si vuelve a escribir, se suma lo que dijo).
   */
  private async anotarSiConfirmaSinPedido(linea: string, telefono: string, texto: string) {
    if (!pareceQueConfirma(texto)) return;
    if (await this.esChatDePrueba(telefono)) return;
    const { data: q } = await this.db.from('bot_cotizaciones').select('id, pedido_id, confirmada_en, creada_en')
      .eq('telefono', telefono).eq('linea', linea).order('creada_en', { ascending: false }).limit(1).maybeSingle();
    if (!q || (q as any).pedido_id || (q as any).confirmada_en) return;
    if (Date.now() - Date.parse(String((q as any).creada_en)) > HORAS_DEL_RESUMEN * 3600_000) return;
    const { data: abierta } = await this.db.from('bot_pedidos_sin_cargar').select('id, dicho')
      .eq('linea', linea).eq('telefono', telefono).is('resuelto_en', null).limit(1).maybeSingle();
    if (abierta) {
      await this.db.from('bot_pedidos_sin_cargar').update({ cotizacion_id: (q as any).id, dicho: sumarDicho((abierta as any).dicho, texto) }).eq('id', (abierta as any).id);
      return;
    }
    const { error } = await this.db.from('bot_pedidos_sin_cargar').insert({
      linea, telefono, cotizacion_id: (q as any).id, dicho: sumarDicho(null, texto),
      avisar_desde: new Date(Date.now() + MINUTOS_PARA_AVISAR * 60_000).toISOString(),
    });
    // otra vuelta la anotó al mismo tiempo (una abierta por charla): alcanza con esa
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message);
  }

  /**
   * ¿La charla tiene un pedido en curso? Un resumen con precio sin confirmar de las últimas 3 h (la
   * misma ventana que la red «confirmó y no entró»). Si no se puede leer, no (queda el minuto).
   */
  private async hayPedidoSinConfirmar(linea: string, telefono: string): Promise<boolean> {
    try {
      const { data: q } = await this.db.from('bot_cotizaciones').select('pedido_id, confirmada_en, creada_en')
        .eq('linea', linea).eq('telefono', telefono).order('creada_en', { ascending: false }).limit(1).maybeSingle();
      return !!q && !(q as any).pedido_id && !(q as any).confirmada_en
        && Date.now() - Date.parse(String((q as any).creada_en)) <= HORAS_DEL_RESUMEN * 3600_000;
    } catch {
      return false;
    }
  }

  /**
   * Cuándo llegó lo último que escribió el cliente por WhatsApp (bot_entrantes: lo que llega, antes
   * de los 75 s del bot y aunque la charla esté en pausa). null si no hay nada; undefined si no se
   * pudo leer.
   */
  private async ultimoMensajeDelCliente(telefono: string): Promise<string | null | undefined> {
    const { data, error } = await this.db.from('bot_entrantes').select('recibido_en')
      .like('chat', `${telefono}@%`).like('waha_id', 'false\\_%').order('recibido_en', { ascending: false }).limit(1)
      .then((r: any) => r, () => ({ data: null, error: true }));
    if (error) return undefined;
    const en = (Array.isArray(data) ? data[0] : data)?.recibido_en;
    return en ? String(en) : null;
  }

  /** ¿Entró un pedido de esta charla desde `desde`? Del bot, o cargado a mano a nombre del cliente. */
  private async pedidoDeLaCharlaDesde(linea: string, telefono: string, desde: string): Promise<{ pedidoId: string; resultado: string } | null> {
    const corte = new Date(Date.parse(desde) - 10 * 60_000).toISOString();
    const { data: delBot } = await this.db.from('bot_cotizaciones').select('pedido_id').eq('linea', linea).eq('telefono', telefono)
      .not('pedido_id', 'is', null).gte('confirmada_en', corte).order('confirmada_en', { ascending: false }).limit(1).maybeSingle();
    if ((delBot as any)?.pedido_id) return { pedidoId: String((delBot as any).pedido_id), resultado: 'entró solo' };
    const ident: any = await this.identificarCliente(telefono).catch(() => null);
    if (ident?.clienteId) {
      const { data: aMano } = await this.db.from('pedidos').select('id').eq('cliente_id', ident.clienteId)
        .gte('creado_en', corte).neq('estado', 'cancelado').order('creado_en', { ascending: false }).limit(1).maybeSingle();
      if ((aMano as any)?.id) return { pedidoId: String((aMano as any).id), resultado: 'cargado a mano' };
    }
    return null;
  }

  /** Los «sí» sin pedido que ya pasaron los 5 minutos: los ve la caja de la sucursal de los pedidos. */
  async pedidosSinCargarParaLaCaja() {
    const suc: any = await this.pedidos.sucursalPickup().catch(() => null);
    const { data, error } = await this.db.from('bot_pedidos_sin_cargar').select('*')
      .is('resuelto_en', null).lte('avisar_desde', new Date().toISOString()).order('creado_en', { ascending: true }).limit(20);
    if (error) throw new BadRequestException(error.message);
    const bloqueados = await this.bloqueadosEnResponde();
    const pedidos: any[] = [];
    for (const f of (data ?? []) as any[]) {
      const tel = String(f.telefono);
      // si entretanto entró (solo o a mano), se cierra sola y no suena
      const entro = await this.pedidoDeLaCharlaDesde(f.linea, tel, f.creado_en).catch(() => null);
      if (entro) {
        await this.db.from('bot_pedidos_sin_cargar').update({ resuelto_en: new Date().toISOString(), resultado: entro.resultado, pedido_id: entro.pedidoId })
          .eq('id', f.id).is('resuelto_en', null).then(() => null, () => null);
        continue;
      }
      if (await this.telefonoBloqueado(tel, bloqueados)) continue;
      // el ÚLTIMO resumen de la charla, como en «Cargar el pedido» (21/12/2026: mostraba el de antes
      // del «sí», «Retira en el local», a un cliente que había contestado «Entrega»)
      const COLS = 'items, total, tipo, nombre, direccion, notas, vence_en, creada_en, pedido_id';
      let q: any = null;
      if (f.cotizacion_id) {
        const { data: ultimo } = await this.db.from('bot_cotizaciones').select(COLS).eq('linea', f.linea).eq('telefono', tel)
          .order('creada_en', { ascending: false }).limit(1).maybeSingle();
        q = ultimo && !(ultimo as any).pedido_id ? ultimo
          : (await this.db.from('bot_cotizaciones').select(COLS).eq('id', f.cotizacion_id).maybeSingle()).data;
      }
      const { data: conv } = await this.db.from('bot_conversaciones').select('bot_activo, mensajes, actualizado_en').eq('linea', f.linea).eq('telefono', tel).maybeSingle();
      const hilo: MensajeCharla[] = Array.isArray((conv as any)?.mensajes) ? (conv as any).mensajes : [];
      // pagó y no hay pedido (30/11/2026): se ve aunque el bot no haya llegado a armar el resumen
      const pago = f.pago && typeof f.pago === 'object' ? f.pago : null;
      // SI LO LLEVA UNA PERSONA, NO SUENA MIENTRAS ESCRIBE (21/12/2026, confirmo-sin-pedido.ts): el bot
      // está corrido 15 minutos desde su último mensaje y el pedido lo carga ella
      const persona = loUltimoDeUnaPersona(hilo);
      if (!pago && laLlevaUnaPersona(persona, Date.now())) continue;
      // SI EL BOT ESPERA UN DATO DEL CLIENTE, NO SUENA (21/12/2026, confirmo-sin-pedido.ts): al
      // resumen le falta la dirección, el nombre o si retira, y ya se lo pidieron. El pedido no se
      // perdió: entra solo cuando el cliente lo manda. Si contestó y en 5 minutos no entró, suena.
      const falta = q && !pago ? loQueFaltaDelCliente(q) : null;
      if (falta) {
        const ultimoEsDelCliente = loUltimoEsDelCliente(hilo);
        const delCliente = await this.ultimoMensajeDelCliente(tel);
        // si no se pudo saber cuándo escribió el cliente, suena (como antes)
        const espera = delCliente === undefined ? 'suena' : esperaAlCliente({
          falta, ahora: Date.now(), resumenEn: q.creada_en, casaEn: ultimoDeLaCasa(hilo), ultimoEsDelCliente,
          // lo que escribió en la pausa se guarda sin hora: vale la del último guardado de la charla
          clienteEn: [delCliente, ultimoEsDelCliente ? (conv as any)?.actualizado_en : null].filter(Boolean).sort().pop() ?? null,
        });
        if (espera === 'cerrar') {
          await this.db.from('bot_pedidos_sin_cargar').update({ resuelto_en: new Date().toISOString(), resultado: `el cliente no mandó ${falta}` })
            .eq('id', f.id).is('resuelto_en', null).is('tomado_en', null).then(() => null, () => null);
          continue;
        }
        if (espera === 'espera') continue;
      }
      const compra: CompraEnArmado | null = pago?.compra ?? null;
      let comprobanteUrl: string | null = null;
      if (pago?.comprobante) {
        const { data: firma } = await this.db.storage.from('bot-adjuntos').createSignedUrl(String(pago.comprobante), 3600).catch(() => ({ data: null as any }));
        comprobanteUrl = firma?.signedUrl ?? null;
      }
      pedidos.push({
        pago: pago ? {
          monto: Number(pago.monto) || null, de: pago.de ?? null, comprobanteUrl,
          diferencia: diferenciaDelPago(pago.monto, compra), falta: q ? [] : loQueFalta(compra),
        } : null,
        // sin resumen, o con uno que la base no puede armar (sin retiro o envío, envío sin dirección),
        // no se puede cargar de un toque: se pasa la charla a pedido
        puedeCargar: laBaseLoPuedeCargar(q),
        id: f.id, linea: f.linea, telefono: tel,
        nombre: (q as any)?.nombre || await this.nombreDeContacto(tel).catch(() => bonitoTelefono(tel) || SIN_NOMBRE),
        lineaTexto: await this.renglonDeLinea(f.linea),
        dicho: String(f.dicho ?? ''), creadoEn: f.creado_en,
        total: (q as any)?.total != null ? Number((q as any).total) : compra?.total || null, // (3/12/2026) una lista sin precios no tiene total
        entrega: entregaParaLaCaja(q),
        renglones: q ? renglonesDelResumen((q as any)?.items) : compra?.renglones ?? [],
        notas: (q as any)?.notas ?? null,
        // quién lo atendía: para que nadie lo cierre sin preguntarle (Data Next, 21/12/2026)
        atendia: quienLoAtendia(persona, f.creado_en),
        motivo: !q ? 'Pagó antes de que se armara el resumen: por eso el pedido no entró.'
          : falta ? `Falta ${falta}. Fijate en la charla si ya lo mandó; si no, pedíselo desde RESPONDE.`
          : motivoProbable({ botActivo: (conv as any)?.bot_activo, venceEn: (q as any)?.vence_en, dichoEn: f.creado_en }),
        charla: hilo.slice(-8).map((m) => ({ de: autorDe(m), texto: textoDelMensaje(m).slice(0, 500) })).filter((m) => m.texto),
      });
    }
    return { sucursalId: suc?.id ?? null, pedidos };
  }

  /**
   * «Cargar el pedido»: lo carga del último resumen de la charla, como si el cliente hubiera
   * dicho que sí, y al cliente le llega la confirmación de siempre. La base sigue controlando
   * precios, productos y datos de entrega: si algo cambió, la caja lo carga a mano.
   */
  async cargarPedidoSinCargar(id: string, usuarioId?: string | null) {
    const { data: f } = await this.db.from('bot_pedidos_sin_cargar').select('*').eq('id', String(id ?? '')).maybeSingle();
    if (!f) throw new BadRequestException('Ese aviso ya no está.');
    // la toma el primero: dos cajas a la vez no cargan dos pedidos
    const { data: tomada } = await this.db.from('bot_pedidos_sin_cargar').update({ tomado_en: new Date().toISOString() })
      .eq('id', (f as any).id).is('resuelto_en', null).is('tomado_en', null).select('id');
    if (!tomada?.length) return { ok: false, texto: 'Ya lo resolvió otra persona.' };
    const soltar = () => this.db.from('bot_pedidos_sin_cargar').update({ tomado_en: null }).eq('id', (f as any).id).then(() => null, () => null);
    const linea = String((f as any).linea);
    const tel = String((f as any).telefono);
    // si entretanto entró, no se carga otro
    const entro = await this.pedidoDeLaCharlaDesde(linea, tel, (f as any).creado_en).catch(() => null);
    if (entro) {
      await this.db.from('bot_pedidos_sin_cargar').update({ resuelto_en: new Date().toISOString(), resuelto_por: usuarioId ?? null, resultado: entro.resultado, pedido_id: entro.pedidoId }).eq('id', (f as any).id);
      return { ok: true, texto: 'Ese pedido ya había entrado: no se cargó otro.' };
    }
    // el último resumen de la charla (si después del «sí» hubo uno más nuevo, ese)
    const { data: q } = await this.db.from('bot_cotizaciones').select('*').eq('telefono', tel).eq('linea', linea).order('creada_en', { ascending: false }).limit(1).maybeSingle();
    const nombre = String((q as any)?.nombre || await this.nombreDeContacto(tel).catch(() => 'el cliente'));
    if (!q || (q as any).pedido_id) {
      await soltar();
      return resultadoDeCargarParaLaCaja({ nombre, error: !q ? 'no hay resumen con precio en la charla' : 'ya lo resolvió otra persona' });
    }
    // la caja lo carga aunque el resumen haya vencido (los 30 minutos son para el «sí» del cliente)
    await this.db.from('bot_cotizaciones').update({ vence_en: new Date(Date.now() + 10 * 60_000).toISOString() }).eq('id', (q as any).id).is('pedido_id', null);
    const { data: pedidoId, error: e } = await this.db.rpc('confirmar_cotizacion_bot', { p_id: (q as any).id, p_telefono: tel, p_linea: linea, p_confirmacion: 'confirmo' });
    if (e || !pedidoId) {
      await soltar();
      this.log.warn(`pedido sin cargar ${(f as any).id} de ${tel}: no se pudo cargar (${e?.message ?? 'sin id'})`);
      return resultadoDeCargarParaLaCaja({ nombre, error: e?.message ?? 'la base no devolvió el pedido' });
    }
    // a la base le quedó «confirmo»: que se sepa que lo cargó la caja y qué dijo el cliente
    await this.db.from('bot_cotizaciones').update({ confirmacion: `caja: lo cargó una persona · el cliente: «${String((f as any).dicho ?? '').slice(0, 200)}»` }).eq('id', (q as any).id).then(() => null, () => null);
    await this.db.from('bot_pedidos_sin_cargar').update({ resuelto_en: new Date().toISOString(), resuelto_por: usuarioId ?? null, resultado: 'cargado desde la caja', pedido_id: pedidoId }).eq('id', (f as any).id);
    const { ped, respuesta } = await this.cierreDelPedido(q, String(pedidoId), tel, { porComprobante: false, ultimo: '' });
    // al cliente le llega la confirmación de siempre (con la tarjeta del pedido), por su línea
    const destino = tel.length >= 14 ? `${tel}@lid` : tel;
    const envio: any = await this.enviarConTarjeta(destino, tel, { respuesta }, linea).catch((x: any) => ({ enviado: false, motivo: x?.message ?? String(x) }));
    const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes').eq('linea', linea).eq('telefono', tel).maybeSingle();
    const hist = Array.isArray((conv as any)?.mensajes) ? (conv as any).mensajes : [];
    await this.db.from('bot_conversaciones').upsert({
      linea, telefono: tel, actualizado_en: new Date().toISOString(),
      mensajes: [...hist, { role: 'assistant', content: respuesta, de: 'caja', en: new Date().toISOString() }].slice(-MAX_HISTORIAL),
    }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
    await this.respondeRegistrar(destino, nombre, '', respuesta).catch(() => null);
    this.log.log(`pedido sin cargar ${(f as any).id} de ${tel}: lo cargó la caja${usuarioId ? ` (${usuarioId})` : ''} → ${ped.qr_retiro}${envio?.enviado === false ? ' (la confirmación no salió)' : ''}`);
    return resultadoDeCargarParaLaCaja({ codigo: ped.qr_retiro, nombre, enviado: envio?.enviado !== false });
  }

  /** «No hace falta»: se cierra sin cargar nada (el cliente no quería, o ya se resolvió por otro lado). */
  async cerrarPedidoSinCargar(id: string, usuarioId?: string | null) {
    const { data: cerrada, error } = await this.db.from('bot_pedidos_sin_cargar')
      .update({ resuelto_en: new Date().toISOString(), resuelto_por: usuarioId ?? null, resultado: 'no hacía falta' })
      .eq('id', String(id ?? '')).is('resuelto_en', null).is('tomado_en', null).select('id');
    if (error) throw new BadRequestException(error.message);
    if (!cerrada?.length) return { ok: false, texto: 'Ya lo resolvió otra persona.' };
    return { ok: true, texto: 'Listo: se cerró sin cargar nada.' };
  }

  private async linkDelPedido(telefono: string, codigo: string) {
    if (!codigo.trim()) throw new BadRequestException('Hace falta el código del pedido confirmado');
    const ident = await this.identificarCliente(telefono);
    if (!ident.clienteId) throw new BadRequestException('No hay un pedido propio para cobrar');
    const { data: pedido, error } = await this.db.from('pedidos').select('id,total,estado,cliente_id,qr_retiro')
      .eq('cliente_id', ident.clienteId).eq('qr_retiro', codigo.trim()).maybeSingle();
    if (error || !pedido || !['recibido','en_preparacion','listo'].includes(pedido.estado)) throw new BadRequestException('No hay un pedido propio pendiente de pago con ese código');
    const enlace = await this.pedidos.crearPreferenciaMP(pedido.id);
    return { ...enlace, monto: Number(pedido.total), codigo: pedido.qr_retiro };
  }

  // "Nueva conversación" del simulador del panel: borra la memoria del teléfono
  // ---- Línea mixta: proveedores y pagos ----

  // Un proveedor escribió ofreciendo algo o preguntando por reposición: queda
  // registrado como proveedor (la próxima vez el bot ya sabe quién es) y la
  // encargada de compras recibe la alerta en su usuario del panel.
  async registrarProveedor(linea: string, telefono: string, dto: { nombre?: string; oferta: string; urgente?: boolean }) {
    // Una alerta por proveedor por día: si vuelve a llamarla en la misma charla,
    // se actualiza la existente en vez de llenar la campanita de duplicados.
    const { data: reciente } = await this.db.from('alertas_internas').select('id, detalle')
      .eq('tipo', 'proveedor_ofrece').filter('referencia->>telefono', 'eq', telefono)
      .gte('creada_en', new Date(Date.now() - 24 * 3600_000).toISOString()).is('leida_en', null).limit(1).maybeSingle();
    if (reciente) {
      const detalle = String(reciente.detalle ?? '');
      // se anexa lo que sea NUEVO (antes comparaba los primeros 40 caracteres y
      // "paso el jueves a las 10 con la lista nueva" se perdía por empezar igual)
      const yaDicho = detalle.toLowerCase().includes(dto.oferta.toLowerCase()) || detalle.split('\n').some((l) => this.parecidas(l, dto.oferta) && l.length >= dto.oferta.length);
      if (!yaDicho) {
        await this.db.from('alertas_internas').update({ detalle: `${detalle}\n+ ${dto.oferta}` }).eq('id', reciente.id);
      }
      await this.db.from('bot_contactos').upsert({ telefono, tipo: 'proveedor', nombre: dto.nombre ?? null, notas: dto.oferta, actualizado_en: new Date().toISOString() }, { onConflict: 'telefono' });
      return { ok: true, registrado: 'proveedor', avisada: true, nota: 'Ya estaba avisado; se agregó el detalle. No lo repitas.' };
    }
    // el contacto queda marcado como proveedor
    await this.db.from('bot_contactos').upsert(
      { telefono, tipo: 'proveedor', nombre: dto.nombre ?? null, notas: dto.oferta, actualizado_en: new Date().toISOString() },
      { onConflict: 'telefono' },
    );

    // ¿a quién se le avisa? lo dice la configuración de la línea (la compartida, 6/10/2026)
    const cfg = await this.lineas.config(linea);

    const titulo = `${dto.urgente ? '🔴 ' : ''}Proveedor por WhatsApp: ${dto.nombre || await this.nombreDeContacto(telefono)}`;
    await this.insertarAlerta({
      para_usuario: cfg?.avisar_proveedores_a ?? null,
      tipo: 'proveedor_ofrece',
      titulo,
      detalle: dto.oferta,
      referencia: { linea, telefono, nombre: dto.nombre ?? null },
    });
    return { ok: true, registrado: 'proveedor', avisada: !!cfg?.avisar_proveedores_a };
  }

  // Temas de plata no los toca el bot: se derivan al número que maneja pagos.
  // Un pago por WhatsApp se resuelve ADENTRO: el comprobante queda en "Cobros a
  // ingresar" para que el dueño lo apruebe (el mismo circuito que la caja), y
  // administración recibe el aviso por su propio WhatsApp con el comprobante
  // adjunto. Al cliente no se le da ningún otro número: hoy (2026-08-21) uno
  // que transfirió $631.717 pidió el alias dos veces y dos veces lo mandamos a
  // otro teléfono.
  /**
   * Lo que este chat está comprando: el último pedido del bot (3 días) y el
   * resumen que espera el «sí» (3 horas, sin pedido, más nuevo que ese pedido).
   */
  private async compraDeLaCharla(linea: string, telefono: string): Promise<{
    pedido: { id: string; estado: string; pagado_en: string | null; total: number; forma_pago: string | null; qr_retiro: string | null; origen: string | null; cliente_id: string | null } | null;
    cotizacion: { id: string; total: number; items: any; notas: string | null; creada_en: string } | null;
  }> {
    const { data } = await this.db.from('bot_cotizaciones').select('id, total, items, notas, creada_en, confirmada_en, pedido_id')
      .eq('linea', linea).eq('telefono', telefono).gte('creada_en', new Date(Date.now() - 3 * 86400_000).toISOString())
      .order('creada_en', { ascending: false }).limit(10);
    const filas = ((data ?? []) as any[]).sort((a, b) => Date.parse(b.creada_en) - Date.parse(a.creada_en));
    const delPedido = filas.find((f) => f.pedido_id);
    const abierta = filas.find((f) => !f.pedido_id && !f.confirmada_en && Date.now() - Date.parse(f.creada_en) < 3 * 3600_000
      && (!delPedido || Date.parse(f.creada_en) > Date.parse(delPedido.creada_en)));
    let pedido: any = null;
    if (delPedido) {
      const { data: p } = await this.db.from('pedidos').select('id, estado, pagado_en, total, forma_pago, qr_retiro, origen, cliente_id').eq('id', delPedido.pedido_id).maybeSingle();
      if (p && !(p as any).pagado_en && !['entregado', 'cancelado'].includes(String((p as any).estado))) pedido = p;
    }
    return { pedido, cotizacion: abierta ? { id: abierta.id, total: Number(abierta.total), items: abierta.items, notas: abierta.notas ?? null, creada_en: abierta.creada_en } : null };
  }

  /**
   * El pedido que está pagando este chat (30/11/2026): del bot o cargado a mano, de los últimos
   * 3 días, sin cobrar y sin entregar; o el que se cargó recién (3 horas), esté como esté. Uno
   * viejo ya entregado no cuenta: taparía una compra nueva sin cargar. null = no hay ninguno.
   */
  private async pedidoDelPago(linea: string, telefono: string, clienteId?: string | null): Promise<{ id: string; codigo: string | null; total: number; totalTransferencia: number } | null> {
    const desde = new Date(Date.now() - 3 * 86400_000).toISOString();
    const cliente = clienteId === undefined ? (await this.identificarCliente(telefono).catch(() => null as any))?.clienteId ?? null : clienteId;
    const campos = 'id, estado, pagado_en, total, qr_retiro, cliente_id, creado_en';
    const { data: delBot, error: e1 } = await this.db.from('bot_cotizaciones').select('pedido_id').eq('linea', linea).eq('telefono', telefono)
      .not('pedido_id', 'is', null).gte('creada_en', desde).order('creada_en', { ascending: false }).limit(5);
    if (e1) throw new Error(e1.message);
    const ids = [...new Set(((delBot ?? []) as any[]).map((f) => f?.pedido_id).filter(Boolean).map(String))];
    const [a, b] = await Promise.all([
      ids.length ? this.db.from('pedidos').select(campos).in('id', ids) : Promise.resolve({ data: [] as any[], error: null as any }),
      cliente ? this.db.from('pedidos').select(campos).eq('cliente_id', cliente).gte('creado_en', desde).limit(20) : Promise.resolve({ data: [] as any[], error: null as any }),
    ]);
    if (a.error || b.error) throw new Error((a.error ?? b.error).message);
    const recien = Date.now() - 3 * 3600_000;
    const ped = ([...((a.data ?? []) as any[]), ...((b.data ?? []) as any[])])
      .filter((p) => p?.id && p.estado !== 'cancelado' && ((!p.pagado_en && p.estado !== 'entregado') || Date.parse(p.creado_en) > recien))
      .sort((x, y) => Date.parse(y.creado_en) - Date.parse(x.creado_en))[0];
    if (!ped) return null;
    const total = Number(ped.total) || 0;
    const totalTransferencia = await this.totalTransferenciaDelPedido(ped).catch(() => total);
    return { id: String(ped.id), codigo: ped.qr_retiro ?? null, total, totalTransferencia };
  }

  /**
   * La compra en curso de esta charla: la última lista con total que mostró la casa, si es de las
   * últimas 24 horas. Lo del bot no trae hora en la charla; su hora está en bot_mensajes.
   */
  private async compraDeLaCharla24h(linea: string, telefono: string, delBot: DeLaCasa[]): Promise<CompraEnArmado | null> {
    const textos = delBot.map((m) => m.texto);
    const compra = compraEnArmado(textos);
    if (!compra) return null;
    const { data, error } = await this.db.from('bot_mensajes').select('respuesta').eq('linea', linea).eq('telefono', telefono)
      .gte('creado_en', new Date(Date.now() - HORAS_DE_LA_COMPRA * 3600_000).toISOString()).order('creado_en', { ascending: false }).limit(60);
    if (error) throw new Error(error.message);
    const recientes = new Set(((data ?? []) as any[]).map((f) => String(f?.respuesta ?? '')).filter(Boolean));
    // la lista es la primera (de lo más nuevo a lo más viejo) que da esa compra
    const lista = delBot.find((m) => compraEnArmado([m.texto]));
    return lista && esDeHacePoco(lista, recientes) ? compra : null;
  }

  /** El teléfono para mostrarle a una persona. El de un chat @lid es un número interno: sin el de verdad, va vacío. */
  private async telefonoParaMostrar(telefono: string): Promise<string> {
    const { data } = await this.db.from('bot_contactos').select('telefono_real').eq('telefono', telefono).maybeSingle().then((x: any) => x, () => ({ data: null }));
    const real = String((data as any)?.telefono_real ?? '').replace(/\D/g, '');
    return bonitoTelefono(real) || bonitoTelefono(telefono);
  }

  /** Pagó una compra y no hay pedido: queda para la caja, a los 5 minutos (una abierta por charla). */
  private async anotarPagoSinPedido(linea: string, telefono: string, p: { monto: number | null; de: string | null; comprobanteUrl?: string; compra: CompraEnArmado | null; dicho?: string }) {
    if (await this.esChatDePrueba(telefono)) return;
    const pago = { monto: p.monto, de: p.de, comprobante: rutaDeAdjunto(p.comprobanteUrl), compra: p.compra };
    const { data: abierta } = await this.db.from('bot_pedidos_sin_cargar').select('id')
      .eq('linea', linea).eq('telefono', telefono).is('resuelto_en', null).limit(1).maybeSingle();
    if ((abierta as any)?.id) {
      const { error } = await this.db.from('bot_pedidos_sin_cargar').update({ pago }).eq('id', (abierta as any).id);
      if (error) throw new Error(error.message);
      return;
    }
    const { error } = await this.db.from('bot_pedidos_sin_cargar').insert({
      linea, telefono, dicho: sumarDicho(null, p.dicho ?? ''), pago,
      avisar_desde: new Date(Date.now() + MINUTOS_PARA_AVISAR * 60_000).toISOString(),
    });
    // la misma charla se anotó al mismo tiempo por el «sí»: se le suma el pago
    if (error && /duplicate|unique/i.test(error.message)) {
      await this.db.from('bot_pedidos_sin_cargar').update({ pago }).eq('linea', linea).eq('telefono', telefono).is('resuelto_en', null);
      return;
    }
    if (error) throw new Error(error.message);
  }

  /** El resumen que espera el «sí» queda con «Paga con transferencia»: el pedido nace así y su «listo» lleva el alias. */
  private async anotarPagaConTransferencia(q: { id: string; notas: string | null }) {
    const notas = String(q.notas ?? '');
    if (/transf/i.test(notas)) return;
    // otra forma de pago dicha antes deja de valer: la última palabra es la del cliente
    const sinOtra = notas.split(/(?<=[.;])\s+/)
      .filter((o) => !(/\b(?:paga|pagan|abona|abonan)\b/i.test(o) && /\b(?:efectivo|tarjeta|d[eé]bito|cr[eé]dito)\b/i.test(o)))
      .join(' ').trim();
    const nuevas = `${sinOtra}${sinOtra && !/[.;]$/.test(sinOtra) ? '.' : ''} Paga con transferencia.`.trim();
    const { error } = await this.db.from('bot_cotizaciones').update({ notas: nuevas }).eq('id', q.id);
    if (error) this.log.warn(`no pude anotar «Paga con transferencia» en la cotización ${q.id}: ${error.message}`);
  }

  /** El pedido ya creado pasa a «paga por transferencia» (salvo Mercado Pago o PedidosYa). */
  private async marcarTransferencia(p: { id: string; forma_pago: string | null; qr_retiro?: string | null }) {
    if (p.forma_pago === 'transferencia' || p.forma_pago === 'mercadopago' || p.forma_pago === 'pedidosya') return;
    const { error } = await this.db.from('pedidos').update({ forma_pago: 'transferencia' }).eq('id', p.id);
    if (error) this.log.warn(`no pude marcar la transferencia en el pedido ${p.qr_retiro ?? p.id}: ${error.message}`);
  }

  /** El total con el descuento por transferencia, renglón por renglón (como al cotizar). */
  private async totalTransferenciaDelPedido(p: { id: string; total: number; cliente_id: string | null }): Promise<number> {
    const [{ data: items }, { data: cliente }] = await Promise.all([
      this.db.from('pedidos_items').select('cantidad, precio_unitario, producto:productos(categoria:categorias(nombre))').eq('pedido_id', p.id),
      p.cliente_id ? this.db.from('clientes').select('mayorista').eq('id', p.cliente_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const renglones = ((items ?? []) as any[]).map((i) => ({ cantidad: i.cantidad, precio_unitario: i.precio_unitario, categoria: i.producto?.categoria?.nombre ?? null }));
    return totalPorTransferencia(Number(p.total), renglones, (cliente as any)?.mayorista === true);
  }

  async derivarPago(
    linea: string,
    telefono: string,
    motivo: string,
    extra: { monto?: number; tipo?: string; comprobanteUrl?: string; dichoPorElCliente?: string; deQuien?: string; sinCobranza?: boolean; hayResumen?: boolean; ultimoBot?: string; delBot?: DeLaCasa[]; charlaViva?: boolean } = {},
  ) {
    // alias, CBU y a quién se deriva: los de la configuración compartida. La
    // línea nueva no tiene los suyos (comparte todo, 6/10/2026): sin esto no
    // daba el alias y pasaba todo a consulta.
    const cfg = await this.lineas.config(linea);
    const adminWsp = String(cfg?.derivar_pagos_a ?? '').replace(/\D/g, '');
    const monto = Number(extra.monto) || 0;
    const tipo = extra.tipo ?? 'consulta';

    // EL ALIAS, CON EL PEDIDO LISTO (Leandro, 21/11/2026; reemplaza «el alias se
    // da directo»). Con un pedido en curso o un resumen por confirmar, el alias no
    // se da: le llega solo en el aviso de «listo», con el total final (ver
    // pedidos/alias-al-listo.ts). Con el pedido ya listo o en camino, se da con su
    // total. Sin pedido ni resumen (una deuda, un pago suelto), como siempre.
    if (tipo === 'quiere_pagar') {
      const compra = await this.compraDeLaCharla(linea, telefono).catch((e: any) => {
        this.log.warn(`no pude ver el pedido de ${telefono} para el alias: ${e?.message ?? e}`);
        return { pedido: null, cotizacion: null } as Awaited<ReturnType<BotService['compraDeLaCharla']>>;
      });
      const resumenPendiente = !!compra.cotizacion || extra.hayResumen === true;
      const ped = compra.pedido;
      // listo no alcanza: tiene que estar todo (sin cambios por contestar ni faltantes; alias-pendiente.ts)
      const listoYCompleto = !!ped && ESTADOS_LISTO.includes(ped.estado) && (await pedidoCompleto(this.db, ped.id)).completo;
      if (resumenPendiente || (ped && (ESTADOS_ANTES_DE_LISTO.includes(ped.estado) || !listoYCompleto))) {
        // queda anotado que paga por transferencia: el aviso de «listo» lleva el alias
        if (compra.cotizacion) await this.anotarPagaConTransferencia(compra.cotizacion);
        else if (ped) await this.marcarTransferencia(ped);
        const linea1 = aliasAlListo(compra.cotizacion ? null : ped?.qr_retiro);
        // si esperaba el «sí» del resumen, se le vuelve a preguntar con el mismo total
        // (si no, un «dale» al alias no confirma nada y el pedido no se crea)
        const q = compra.cotizacion;
        const esperaElSi = !!q && /¿lo confirmo\?/i.test(String(extra.ultimoBot ?? ''));
        const totalEf = q ? totalEfectivoDe(q.items) : 0;
        const pregunta = esperaElSi
          ? `\nTotal: $${pesos(Number(q!.total))}${totalEf > 0 && totalEf < Math.round(Number(q!.total)) ? `, o $${pesos(totalEf)} por transferencia` : ''}. ¿Lo confirmo?`
          : '';
        return {
          derivado: false,
          aliasAlListo: true,
          datosParaResumen: linea1,
          respuestaFija: `${linea1}${pregunta}`,
          aviso: 'El alias NO se da ahora (regla del dueño, 21/11/2026): le llega solo cuando el pedido esté listo, con el total final. El código ya le contesta. No le pases alias ni CBU ni agregues nada.',
        };
      }
      // LA LISTA CON TOTAL TAMBIÉN ES UNA COMPRA (30/11/2026, Ailin): vio el total, faltaba si
      // retiraba o quería envío, pidió el alias y el bot se lo dio. Pagó de más y sin pedido.
      // Solo en la charla viva, con lo último que se le mostró, y si no hay ya un pedido cargado.
      const enArmado = !ped && extra.charlaViva ? await this.compraDeLaCharla24h(linea, telefono, (extra.delBot ?? []).slice(0, 3)).catch(() => null) : null;
      if (enArmado && !(await this.pedidoDelPago(linea, telefono).catch(() => null))) {
        const linea1 = aliasAlListo(null);
        return {
          derivado: false,
          aliasAlListo: true,
          datosParaResumen: linea1,
          respuestaFija: `${linea1}\n${preguntaQueFalta(enArmado, envioMinimo())}`,
          // (3/12/2026) la lista todavía iba sin precios (Vany): el que va a pagar necesita el total
          aviso: enArmado.sinPrecios
            ? 'El alias NO se da ahora (regla del dueño, 21/11/2026): le llega solo cuando el pedido esté listo, con el total final. La lista todavía no tiene precios y ya dijo cómo paga: si tenés la entrega y el nombre, armá AHORA el resumen con preparar_pedido (el código le suma la línea del alias); si falta algo, el código ya se lo pregunta. No le pases alias ni CBU.'
            : 'El alias NO se da ahora (regla del dueño, 21/11/2026): le llega solo cuando el pedido esté listo, con el total final, y el pedido todavía no está armado. El código ya le contesta y le pregunta lo que falta. No le pases alias ni CBU ni agregues nada; cuando conteste, armá el resumen con preparar_pedido.',
        };
      }
      const datos = datosParaTransferir(cfg as any);
      if (datos && ped && listoYCompleto) {
        await this.marcarTransferencia(ped);
        const total = Math.round(Number(ped.total) || 0);
        const totalTransferencia = await this.totalTransferenciaDelPedido(ped).catch(() => total);
        return {
          derivado: false,
          datosDePago: datos,
          respuestaFija: bloqueDeAlias({ total, totalTransferencia, datos }),
          aviso: 'Ya está: el código le manda el total y los datos al cliente. No agregues nada.',
        };
      }
      // El alias es un dato de la casa: se da directo, sin pasar por nadie. El
      // comprobante que venga después entra por el circuito de aprobación.
      if (datos) {
        return {
          derivado: false,
          datosDePago: datos,
          respuestaFija: `${datos}. Cuando transfieras, mandame el comprobante por acá.`,
          aviso: 'Ya está: el código le manda los datos al cliente. No agregues nada.',
        };
      }
    }
    // QUIERE TRANSFERIR Y NO HAY ALIAS CARGADO (6/10/2026, consulta silenciosa):
    // antes salía «Le paso los datos por acá en un rato.» y un aviso de pago que,
    // cuando administración contestaba con el alias, no le llegaba a nadie (no es
    // un «recibido»). Ahora es una consulta a administración: lo que conteste le
    // llega al cliente como «Sobre los datos para transferir: …», y al cliente no
    // se le anuncia nada.
    // (10/10/2026, revisión de la tanda 1) Un reclamo de pago o la factura de un proveedor van
    // por el mismo camino: en el circuito de pagos, un «listo, ya se devolvió» o «ya se transfirió»
    // de administración le llegaba como «Recibimos tu pago». Ese circuito queda para «¿llegó mi pago?».
    if (tipo === 'quiere_pagar' || tipo === 'reclamo_pago' || tipo === 'proveedor_factura') {
      const que = tipo === 'quiere_pagar' ? `Quiere transferir y pide los datos (alias o CBU), y la línea no tiene alias cargado. ${motivo}`
        : tipo === 'reclamo_pago' ? `Reclamo de plata: ${motivo}` : `Proveedor por una factura: ${motivo}`;
      const tema = tipo === 'quiere_pagar' ? 'los datos para transferir' : tipo === 'reclamo_pago' ? 'tu reclamo' : 'tu factura';
      const consulta = await this.consultarInterno(linea, telefono, 'administracion', que.trim(), '', tipo === 'quiere_pagar' ? undefined : extra.comprobanteUrl, tema);
      return {
        derivado: true,
        consultaSilenciosa: consulta,
        aviso: tipo === 'quiere_pagar'
          ? 'Los datos para transferir quedaron pedidos a administración y le llegan al cliente cuando los pasen. Al cliente no le digas nada de eso (ni que se los pasás, ni que consultás, ni que le vas a avisar) y no inventes alias ni CBU: contestá solo lo demás de su mensaje; si no hay nada más, no escribas nada.'
          : 'Administración ya lo tiene por adentro y su respuesta le llega al cliente cuando la dé. Al cliente no le digas nada de eso (ni que avisaste, ni que lo revisan, ni que le van a confirmar) ni le des ningún número, y no inventes montos ni plazos: contestá solo lo demás de su mensaje; si no hay nada más, no escribas nada.',
      };
    }
    const esComprobante = tipo === 'comprobante_enviado' && monto > 0;

    const ident = await this.identificarCliente(telefono).catch(() => null as any);
    let nombre = ident?.nombre ?? (extra.deQuien ? String(extra.deQuien).trim() : null);

    // REGLA DEL DUEÑO (2026-09-01): a administración no le llega un teléfono
    // pelado con un monto — no sabe quién es ni de quién es la plata. Antes de
    // avisar, el bot CONSTRUYE la identidad: la lee del comprobante, la saca
    // del sistema si el cliente ya existe, o la pregunta. Sin identidad, no se
    // manda nada: se le pide el nombre al cliente y se deriva en el próximo turno.
    // Con un COMPROBANTE no se frena (23/9/2026, pedido del dueño: al cliente
    // "Recibido." y nada más): el archivo mismo dice quién transfirió y le llega
    // adjunto a administración, así que no es un teléfono pelado. Va con el
    // nombre de WhatsApp si no hay otro.
    // (10/10/2026) un comprobante con el monto ilegible igual va, con el archivo adjunto:
    // antes pedía monto > 0 y ese pago no le llegaba a nadie
    const conArchivo = tipo === 'comprobante_enviado' && !!extra.comprobanteUrl;
    // 30/11/2026: quién figura en la transferencia es solo lo que se leyó; y sin nombre ni
    // teléfono de verdad, un chat @lid mostraba su número interno
    const deQuien = String(extra.deQuien ?? '').trim();
    if (!nombre && conArchivo) {
      nombre = extra.deQuien = `${await this.nombreDeContacto(telefono)} (ver comprobante adjunto)`;
    }
    if (!nombre && !conArchivo) {
      return {
        derivado: false,
        faltaIdentidad: true,
        aviso: 'NO avisaste a administración todavía y NO le digas al cliente que ya está avisado: falta saber DE PARTE DE QUIÉN es el pago. Si hay comprobante, leé el nombre o razón social del titular que transfirió y volvé a llamar derivar_pago con ese dato en de_quien. Si no hay comprobante ni nombre en la charla, preguntale en UNA línea ("¿A nombre de quién figura la transferencia?" o "¿De qué empresa me escribís?") y cuando lo diga, llamá derivar_pago de nuevo con de_quien.',
      };
    }

    // QUÉ ES ESTE PAGO (30/11/2026, pago-recibido.ts). Antes todo comprobante de un cliente
    // conocido entraba a «Cobros a ingresar», como si bajara una deuda: al que pagaba un pedido
    // sin tener cuenta corriente, aprobarlo le dejaba plata a favor (Ailin, $52.700). Ahora va
    // ahí solo el de quien tiene cuenta corriente, a nombre de la cuenta: es lo mismo que pide
    // la caja al cargar un cobro a mano. La cuenta reconocida solo por la dirección no alcanza.
    const esPago = esComprobante || conArchivo;
    const cuenta = esPago && ident?.cuentaCorriente && !ident.cuentaCorriente.porDireccion ? ident.cuentaCorriente : null;
    const pedidoDelPago = esPago ? await this.pedidoDelPago(linea, telefono, ident?.clienteId ?? null).catch((e: any) => {
      this.log.warn(`no pude buscar el pedido del pago de ${telefono}: ${e?.message ?? e}`);
      return undefined; // no se sabe: no se dice «sin pedido»
    }) : null;
    // si no se puede comprobar que la lista es de hoy, tampoco se afirma que falta el pedido
    const enLaCharla = esPago && pedidoDelPago === null ? await this.compraDeLaCharla24h(linea, telefono, extra.delBot ?? []).catch((e: any) => {
      this.log.warn(`no pude ver de cuándo es la lista de ${telefono}: ${e?.message ?? e}`);
      return null;
    }) : null;
    // el de una cuenta corriente puede ser de su deuda: cuenta como compra solo si el monto es justo el total
    const compra = pagaLaCompra(monto, enLaCharla, !!cuenta) ? enLaCharla : null;
    const destino = destinoDelPago({ cuenta: !!cuenta, pedido: !!pedidoDelPago, compra: !!compra });
    const telefonoReal = await this.telefonoParaMostrar(telefono);
    const quienEs = nombre ?? (telefonoReal || 'cliente sin identificar');

    // 1) el pago de una cuenta corriente entra al circuito de aprobación del dueño
    let cobranzaId: string | null = null;
    if (esComprobante && cuenta && !extra.sinCobranza) {
      const { data: cob } = await this.db.from('cobranzas_pendientes').insert({
        cliente_id: cuenta.titularId, monto, medio: 'transferencia',
        nota: motivo,
        // la ruta del archivo, no el enlace: el enlace vence a la hora
        comprobante_url: guardarAdjuntoDelBot(extra.comprobanteUrl),
        datos: { origen: 'whatsapp', linea, chat: telefono, telefono: telefonoReal || null, de: deQuien || null },
        cargada_por: null,
      }).select('id').single();
      cobranzaId = cob?.id ?? null;
    }
    // el que pagó una compra que no está cargada suena en la caja (confirmo-sin-pedido.ts), tenga o no cuenta corriente
    if (compra) {
      await this.anotarPagoSinPedido(linea, telefono, { monto: monto || null, de: deQuien || null, comprobanteUrl: extra.comprobanteUrl, compra, dicho: extra.dichoPorElCliente })
        .catch((e: any) => this.log.error(`no pude anotar el pago sin pedido de ${telefono}: ${e?.message ?? e}`));
    }
    const renglones = esPago ? renglonesDelPago({
      destino, monto: monto || null, compra, motivo,
      pedido: pedidoDelPago ? { codigo: pedidoDelPago.codigo, total: pedidoDelPago.total, totalTransferencia: pedidoDelPago.totalTransferencia } : null,
      cuenta: cuenta ? { titular: cuenta.titular, saldo: Number(ident?.saldoCtaCte ?? 0), enCobros: !!cobranzaId } : null,
    }) : [motivo];

    // 2) alerta en el panel
    await this.insertarAlerta({
      para_usuario: cfg?.avisar_proveedores_a ?? null,
      tipo: 'pago',
      titulo: destino === 'sin_pedido' ? `Pagó${monto > 0 ? ` $${Math.round(monto).toLocaleString('es-AR')}` : ''} y el pedido NO está cargado: ${quienEs}`
        : esComprobante ? `Comprobante de $${Math.round(monto).toLocaleString('es-AR')} de ${quienEs}` : conArchivo ? `Comprobante (monto sin leer) de ${quienEs}` : `Consulta de pago de ${quienEs}`,
      // en renglones y sin el enlace del comprobante: iba todo junto (30/11/2026)
      detalle: renglones.join('\n'),
      referencia: {
        linea, telefono, monto: monto || null, cobranzaId, comprobanteUrl: extra.comprobanteUrl ?? null,
        ...(destino === 'sin_pedido' ? { link: `/pedidos?charla=${encodeURIComponent(`${linea}~${telefono}`)}` } : destino === 'pedido' && pedidoDelPago ? { link: `/pedidos?pedido=${pedidoDelPago.id}` } : {}),
      },
    });

    // 3) WhatsApp interno a administración, desde la línea principal (como
    // siempre): con más de una línea, dice de cuál viene la charla (6/10/2026)
    let avisado = false;
    if (adminWsp.length >= 10) {
      const deLinea = await this.lineas.etiqueta(linea).catch(() => '');
      const lineas = [
        esComprobante || conArchivo ? `💳 Comprobante recibido por WhatsApp` : tipo === 'proveedor_factura' ? `🧾 Proveedor por una factura` : `💳 Consulta de pago`,
        // el teléfono de verdad: el de un chat @lid es un número interno de WhatsApp
        `De: ${nombre ?? 'sin identificar'}${deQuien && nombre && !nombre.includes(deQuien) ? ` (transfirió ${deQuien})` : ''}${telefonoReal ? ` · ${telefonoReal}` : ''}`,
        monto > 0 ? `Monto: $${Math.round(monto).toLocaleString('es-AR')}` : null,
        ...(esPago ? ['', ...renglones, ''].filter((l, i, a) => l !== '' || a[i - 1] !== '') : [motivo]),
        extra.dichoPorElCliente && extra.dichoPorElCliente.trim() && extra.dichoPorElCliente.trim() !== motivo ? `El cliente escribió: "${extra.dichoPorElCliente.trim().slice(0, 300)}"` : null,
        `Respondele al cliente por RESPONDE (la charla está en la ${deLinea || 'línea de pedidos'}).`,
      ].filter((l) => l != null).join('\n').trim();
      // el comprobante viaja como lo mandó el cliente (la foto o el PDF), no
      // como un link: administración lo abre directo en el chat
      const url = String(extra.comprobanteUrl ?? '');
      const adjunto = /\.(jpe?g|png|webp)(\?|$)/i.test(url)
        ? { imagenUrl: url }
        : /\.pdf(\?|$)/i.test(url)
          ? { documentoUrl: url }
          : url ? null : undefined; // null = hay url pero sin formato conocido → va como link en el texto
      try {
        const env = await this.enviarPorWhatsapp({
          to: adminWsp,
          text: adjunto === null ? `${lineas}\nComprobante: ${url}` : lineas,
          ...(adjunto || {}),
          kind: 'aviso-interno',
        } as any);
        avisado = !!(env as any)?.enviado;
        // el circuito queda abierto: cuando administración conteste "recibido"
        // en su chat, el bot le confirma al cliente y lo cierra
        if (avisado) {
          await this.db.from('bot_pagos_en_confirmacion').insert({
            linea, telefono_cliente: telefono, nombre, monto: monto || null,
            resumen: motivo.slice(0, 400),
            waha_msg_id: (env as any)?.id ? String((env as any).id) : null,
          }).then(() => null, () => null);
        }
      } catch (e: any) {
        this.log.warn(`no pude avisar a administración por WhatsApp: ${e?.message ?? e}`);
      }
    }
    if (!avisado && adminWsp.length < 10) {
      await this.derivarAHumano(linea, telefono, `Tema de pago: ${motivo}`, true);
    }

    const queDecir = esComprobante || conArchivo
      ? 'Respondé exactamente "Recibido." y nada más.'
      // 6/10/2026 (consulta silenciosa): al cliente no se le anuncia que administración lo tiene
      : 'Al cliente no le digas nada de esto (ni que avisaste, ni que lo verifican, ni que le van a confirmar): contestá solo lo demás de su mensaje, si hay algo más; si no, el sistema le contesta «Recibido.».';
    return {
      derivado: true,
      cobranzaRegistrada: !!cobranzaId,
      aviso: `${queDecir} PROHIBIDO darle otro número de teléfono o decirle que escriba a otro lado: administración ya fue avisada por adentro${avisado ? ' (WhatsApp interno enviado)' : ''}.`,
    };
  }

  // Las consultas internas de un teléfono que siguen sin respuesta (5/10/2026).
  // Se leen con eq/is/gte/order/limit; si la columna tema todavía no está en la
  // base (db/migracion-consultas-tema.sql sin aplicar), se leen sin ella. Ante
  // cualquier falla, ninguna: la consulta sigue como antes.
  /**
   * Las que la caja ya contestó en las últimas `horas` (28/11/2026, caja-y-bot.ts), la más nueva
   * primero: las que le llegaron al cliente y las indicaciones para el bot («Al bot»). Las que
   * quedaron retenidas (charla en pausa) no: el cliente nunca las vio. Ante cualquier falla, ninguna.
   */
  private async consultasContestadas(linea: string, telefono: string, horas: number): Promise<any[]> {
    const desde = new Date(Date.now() - horas * 3600_000).toISOString();
    const leer = async (columnas: string): Promise<{ data: any; error: any }> => await this.db.from('bot_consultas_internas').select(columnas)
      .eq('linea', linea).eq('telefono_cliente', telefono).not('respondido_en', 'is', null).not('respuesta_admin', 'is', null)
      .gte('respondido_en', desde).order('respondido_en', { ascending: false }).limit(10);
    try {
      let r = await leer('id, area, consulta, tema, respuesta_admin, mensaje_cliente, para_el_bot, respondido_en');
      if (r?.error) r = await leer('id, area, consulta, tema, respuesta_admin, mensaje_cliente, respondido_en');
      return Array.isArray(r?.data) ? r.data.filter(llegoOSeLeIndico) : [];
    } catch {
      return [];
    }
  }

  private async consultasAbiertas(linea: string, telefono: string, horas: number): Promise<any[]> {
    const desde = new Date(Date.now() - horas * 3600_000).toISOString();
    const leer = async (columnas: string): Promise<{ data: any; error: any }> => await this.db.from('bot_consultas_internas').select(columnas)
      .eq('linea', linea).eq('telefono_cliente', telefono).is('respondido_en', null)
      .gte('creado_en', desde).order('creado_en', { ascending: false }).limit(10);
    try {
      let r = await leer('id, area, consulta, tema, waha_msg_id, respuesta_admin, creado_en');
      if (r?.error) r = await leer('id, area, consulta, waha_msg_id, respuesta_admin, creado_en');
      return Array.isArray(r?.data) ? r.data : [];
    } catch {
      return [];
    }
  }

  // Registra la pregunta, avisa al área y espera el dato. Al cliente no se le
  // dice nada (consulta silenciosa, 6/10/2026): lo que conteste el área le llega
  // como respuesta final (llevarRespuestaDeConsulta).
  async consultarInterno(linea: string, telefono: string, area: string, consulta: string, direccion = '', archivoUrl?: string, tema?: string, opciones: { falta?: string; noRepetirContestada?: boolean } = {})
    : Promise<{ consultado: boolean; yaEstaba?: boolean; yaContestada?: boolean; consulta_id?: string; tema?: string; area: string; avisoPorWhatsapp: boolean; aviso: string }> {
    consulta = String(consulta).replace(/<[^>]*>/g, '').trim().slice(0,1000);
    direccion = /[<>]/.test(direccion) ? '' : direccion.slice(0,300);
    if (!consulta) throw new BadRequestException('Falta la consulta concreta');
    // de qué se trata ("la caja para viajar"); sin nada interno: encabeza la respuesta del área
    const temaCliente = temaDeConsulta(tema);
    const cfg = await this.lineas.config(linea);
    const ident = await this.identificarCliente(telefono).catch(() => null as any);
    const nombre = ident?.nombre ?? null;
    const etiqueta = area === 'reparto' ? '🚚 Reparto' : area === 'compras' ? '🛒 Compras' : area === 'administracion' ? '💳 Administración' : '🏪 Local';
    const esPrueba = /^54911000000\d{1,3}$/.test(telefono);
    // LA CONSULTA SUENA EN LA CAJA (Leandro, 21/11/2026: «que no suene más en administración,
    // que no avise más administración, que no se apague el bot y que siempre suene a caja, con
    // mucho sonido»). Ya no sale ningún WhatsApp a administración ni a otra área: la consulta
    // queda con enviado_a 'caja' y la ventana «Pregunta de un cliente» la hace sonar en la caja
    // de la sucursal de los pedidos hasta que alguien la contesta ahí mismo. Lo que mandó el
    // cliente (foto, PDF) queda en archivo_url para verlo desde la ventana.
    const guardarAdjunto = async (consultaId: string) => {
      if (!archivoUrl || !consultaId) return;
      await this.db.from('bot_consultas_internas').update({ archivo_url: String(archivoUrl).slice(0, 2000) }).eq('id', consultaId).then(() => null, () => null);
    };

    // LA MISMA CONSULTA NO SE HACE DOS VECES (5/10/2026). Pablo preguntó por la
    // caja a las 16:02 y otra vez, con otras palabras, en un audio de las 16:17:
    // dos filas, dos WhatsApp a administración, dos avisos y el acuse suelto.
    // Si hay una abierta del mismo teléfono y la MISMA ÁREA (sin respuesta del
    // área, dentro de la ventana) sobre lo mismo, el dato nuevo se le SUMA. El
    // waha_msg_id original no se toca: la respuesta del área se encuentra por la
    // cita. Si la original nunca salió, sale ahora completa.
    //
    // LO SUMADO TAMBIÉN LE LLEGA AL ÁREA (5/10/2026, revisión): antes quedaba
    // solo en la fila y en una alerta que podía estar leída; si el área
    // contestaba la original, lo agregado se perdía. Si trae algo que la abierta
    // no tenía (otra palabra que importa, o un archivo), sale un WhatsApp corto
    // de «dato nuevo» (sin guardar su id) y la alerta vuelve a quedar sin leer.
    if (!esPrueba) {
      const abiertas = await this.consultasAbiertas(linea, telefono, HORAS_CONSULTA_ABIERTA);
      const misma = abiertas.find((c) => c?.id && !c.respuesta_admin && String(c.area ?? area) === area && mismaConsulta({ consulta, tema: temaCliente }, c, nombre));
      if (misma) {
        const previa = String(misma.consulta ?? '');
        const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
        const agrega = !norm(previa).includes(norm(consulta)) && !casiIgual(previa, consulta);
        // si no entra, se conserva la pregunta original y las sumas más nuevas
        const completa = agrega ? juntarConsulta(previa, consulta) : previa;
        if (agrega) {
          await this.db.from('bot_consultas_internas').update({ consulta: completa }).eq('id', misma.id).then(() => null, () => null);
          // el aviso de la campanita (el que lleva el id de la consulta) muestra la consulta entera y vuelve a quedar sin leer
          await this.db.from('alertas_internas').update({ detalle: completa, leida_en: null })
            .eq('tipo', 'consulta').eq('referencia->>consulta_id', misma.id).then(() => null, () => null);
        }
        // la abierta no tenía tema (es de antes): queda el de ahora
        if (temaCliente && 'tema' in misma && !misma.tema) {
          await this.db.from('bot_consultas_internas').update({ tema: temaCliente }).eq('id', misma.id).then(() => null, () => null);
        }
        // el dato nuevo (o el archivo) se ve en la ventana de la caja: la consulta se lee de la
        // fila, así que lo sumado aparece solo, sin otro aviso
        await guardarAdjunto(misma.id);
        this.log.log(`consulta de ${telefono} igual a la abierta ${misma.id}: ${agrega ? 'se le suma el dato' : 'no agrega nada'} (la ve la caja)`);
        return {
          consultado: true,
          yaEstaba: true,
          consulta_id: misma.id,
          tema: temaDeConsulta(misma.tema) || temaCliente,
          area: String(misma.area ?? area),
          avisoPorWhatsapp: false,
          aviso: 'Esa consulta ya estaba abierta en la caja y se le sumó el dato. Al cliente no le menciones nada de eso (ni que está pendiente, ni que consultás, ni que le vas a confirmar): contestá solo lo demás de su mensaje; si no hay nada más, no escribas nada.',
        };
      }
    }

    // LO QUE LA CAJA YA CONTESTÓ NO SE VUELVE A PREGUNTAR (Leandro, 28/11/2026, caja-y-bot.ts).
    // Con Alexandra fueron tres consultas sobre «las dos picadas chicas» en 7 minutos: cada vez
    // que la caja contestaba, el bot abría otra. Ahora no se abre; el bot recibe lo que dijo la
    // caja. Solo si dice qué dato concreto falta (`falta`) se repregunta, y una sola vez por tema.
    // Vale para lo que pide el bot (consultar_interno); los reclamos y los pagos siguen su camino.
    if (!esPrueba && opciones.noRepetirContestada) {
      const contestadas = contestadasDeLoMismo({ consulta, tema: temaCliente }, await this.consultasContestadas(linea, telefono, HORAS_CONSULTA_ABIERTA), (n, c) => mismaConsulta(n, c, nombre));
      if (contestadas.length) {
        const d = decidirRepregunta(contestadas, opciones.falta);
        if (!d.abrir) {
          this.log.log(`consulta de ${telefono} sobre «${temaCliente || consulta.slice(0, 60)}»: la caja ya la contestó (${contestadas[0].id}), no se abre otra`);
          return { consultado: false, yaContestada: true, consulta_id: contestadas[0].id, tema: temaDeConsulta(contestadas[0].tema) || temaCliente, area, avisoPorWhatsapp: false, aviso: d.aviso };
        }
        consulta = d.consulta(consulta);
        this.log.log(`consulta de ${telefono}: repregunta de «${temaCliente || consulta.slice(0, 60)}» (falta: ${opciones.falta})`);
      }
    }

    await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `[${area}] ${consulta}${direccion ? ` · ${direccion}` : ''}` }).then(() => null, () => null);

    // Se registra y desde ahí suena en la caja (ver arriba).
    const fila: Record<string, unknown> = {
      linea, telefono_cliente: telefono, nombre, area, consulta: consulta.slice(0, 1000), gestion_version: 2,
      direccion: direccion || null,
      enviado_a: esPrueba ? 'banco-de-pruebas' : 'caja',
      ...(esPrueba ? { respondido_en: new Date().toISOString() } : {}),
    };
    let { data: pendiente, error } = await this.db.from('bot_consultas_internas').insert(temaCliente ? { ...fila, tema: temaCliente } : fila).select('id').maybeSingle();
    // sin la columna tema en la base todavía (migración sin aplicar), se registra igual sin ella
    if (error && temaCliente) ({ data: pendiente, error } = await this.db.from('bot_consultas_internas').insert(fila).select('id').maybeSingle());
    // El aviso lleva el id de la consulta: así el recordatorio sabe que ya hay
    // uno y, cuando el área responde, se cierra solo (1/10/2026: la campanita
    // tenía 1.260 avisos de consulta sin leer, uno nuevo cada 6 h por consulta).
    if (!esPrueba) await this.insertarAlerta({
      para_usuario: cfg?.avisar_proveedores_a ?? null,
      tipo: 'consulta',
      titulo: `${etiqueta}: ${nombre ?? await this.nombreDeContacto(telefono).catch(() => SIN_NOMBRE)}`,
      detalle: `${consulta}${direccion ? `\nDirección: ${direccion}` : ''}`,
      referencia: { linea, telefono, area, direccion: direccion || null, consulta_id: pendiente?.id ?? null },
    }).then(() => null, () => null);
    if (error || !pendiente?.id) throw new Error('No se pudo registrar la consulta interna');
    await guardarAdjunto(pendiente.id);
    return {
      consultado: true,
      yaEstaba: false,
      consulta_id: pendiente.id,
      tema: temaCliente,
      area,
      avisoPorWhatsapp: false,
      // CONSULTA SILENCIOSA (6/10/2026): al cliente no se le dice nada de la
      // consulta; el modelo contesta lo demás y, si no hay nada más, no escribe
      // (antes el sistema pegaba «Lo de <tema> te lo confirmo por acá.»).
      aviso: `Consulta registrada en la caja${temaCliente ? ` (tema: ${temaCliente})` : ''}; la respuesta le llega al cliente cuando la den. Al cliente NO le menciones nada de eso: ni que consultás, ni que no lo sabés, ni que le vas a confirmar o avisar. Contestale ahora solo lo demás de su mensaje (nombre, retiro, cantidades, precios). Si no hay nada más que contestar, no escribas nada.`,
    };
  }

  // ---- Derivación a una persona (mismo circuito que el CRM de Car Cash) ----
  // El bot deja de contestar esa conversación, queda marcada en la bandeja y el
  // equipo recibe el aviso por WhatsApp. Sin esto, "te derivo al equipo" era una
  // promesa que no llegaba a ningún lado.
  /** Nombre para mostrar: agenda › WhatsApp › teléfono real › lo que haya (nunca el @lid crudo). */
  private async nombreDeContacto(telefono: string): Promise<string> {
    const { data: k } = await this.db.from('bot_contactos').select('nombre, nombre_wa, telefono_real').eq('telefono', String(telefono).replace(/\D/g, '')).maybeSingle();
    return String((k as any)?.nombre ?? (k as any)?.nombre_wa ?? '').trim()
      || bonitoTelefono((k as any)?.telefono_real ?? '') || bonitoTelefono(telefono) || SIN_NOMBRE;
  }

  /** El pedido que no entró, para cargarlo a mano: cada dato en su renglón y los productos por su nombre (1/12/2026: iban los códigos). */
  private async notaDePedidoSinCargar(motivo: string, input: any): Promise<string> {
    const items: any[] = Array.isArray(input?.items) ? input.items : [];
    const skus = [...new Set(items.map((i) => String(i?.sku ?? '')).filter(Boolean))];
    const { data } = skus.length
      ? await this.db.from('productos').select('sku, nombre').in('sku', skus).then((x: any) => x, () => ({ data: null }))
      : { data: null };
    const nombres = new Map((Array.isArray(data) ? data : []).map((p: any) => [String(p.sku), String(p.nombre ?? '').trim()]));
    const dato = (rotulo: string, valor: unknown) => (String(valor ?? '').trim() ? `${rotulo}: ${String(valor).trim()}` : null);
    return [
      `${motivo}.`,
      ...(items.length ? items.map((i) => `• ${i?.cantidad ?? '?'} × ${nombres.get(String(i?.sku)) || i?.nombre || `código ${i?.sku}`}`) : ['No dice qué productos: mirá la charla.']),
      input?.tipo === 'domicilio' ? 'Con envío' : input?.tipo === 'pickup' ? 'Retira en el local' : dato('Entrega', input?.tipo),
      dato('Dirección', input?.direccion),
      dato('Recibe', input?.nombre),
      dato('Nota', input?.notas),
      'Hay que cargarlo a mano y avisarle por la charla.',
    ].filter(Boolean).join('\n');
  }

  // esperandoTexto: lo que muestra la espera de esa charla (21/10/2026: la consulta vencida no
  // «pidió que lo atienda una persona»: nadie le contestó a tiempo)
  async derivarAHumano(linea: string, telefono: string, motivo: string, urgente = false, opciones: { esperandoTexto?: string } = {}) {
    // la derivación entra al vigilante de esperas (23/9/2026): antes quedaba en
    // una alerta que nadie leía (147 sin leer) y el cliente esperaba días. El
    // texto del aviso es genérico: el motivo puede traer el detalle de un pedido
    // y eso no sale por WhatsApp (regla del 1/9).
    const { data: previa } = await this.db.from('bot_conversaciones').select('esperando_desde').eq('linea', linea).eq('telefono', telefono).maybeSingle();
    const marca = {
      esperando_desde: (previa as any)?.esperando_desde ?? new Date().toISOString(),
      esperando_texto: opciones.esperandoTexto ?? (urgente ? '🔔 Urgente: pidió que lo atienda una persona' : '🔔 Pidió que lo atienda una persona'),
      bot_activo: false,
      derivada_en: new Date().toISOString(),
      derivada_motivo: motivo || 'El cliente pidió hablar con una persona',
      resuelta_en: null,
      acuse_derivacion_en: null,
      // APAGADA HASTA QUE LA PRENDAN (Leandro, 4/12/2026: «las charlas que están apagadas el bot
      // no se tiene que meter, como siempre»). Se le prometió una persona: el bot no vuelve solo.
      // Queda esperando en el panel (esperando_desde) hasta que alguien la tome.
      derivacion_vence_en: null,
    };
    // OJO con el orden: la herramienta corre DENTRO del turno, y la conversación
    // recién se guarda al final. En el primer mensaje de un cliente nuevo la fila
    // todavía no existe, así que un update solo no marca nada y la derivación
    // quedaría en la nada (el bot avisa que derivó y no derivó).
    const { data: tocadas, error } = await this.db
      .from('bot_conversaciones')
      .update(marca)
      .eq('linea', linea)
      .eq('telefono', telefono)
      .select('telefono');
    if (error) this.log.warn(`No pude marcar la derivación de ${telefono}: ${error.message}`);
    if (!tocadas?.length) {
      const { error: errAlta } = await this.db
        .from('bot_conversaciones')
        .insert({ linea, telefono, mensajes: [], actualizado_en: new Date().toISOString(), ...marca });
      if (errAlta) this.log.warn(`No pude crear la conversación derivada de ${telefono}: ${errAlta.message}`);
    }

    // REGLA DEL DUEÑO (2026-09-01): las derivaciones (que muchas veces llevan el
    // detalle de un pedido) NO salen por WhatsApp: quedan en la campanita del
    // panel. El WhatsApp interno es solo para pagos.
    const cfgAviso = await this.lineas.config(linea);
    await this.insertarAlerta({
      para_usuario: cfgAviso?.avisar_proveedores_a ?? null,
      tipo: 'derivacion',
      titulo: `${urgente ? '🔴' : '🟡'} Conversación derivada: ${await this.nombreDeContacto(telefono)}`,
      detalle: `${motivo || 'El cliente pidió hablar con una persona'}\nContestale desde RESPONDE.`,
      referencia: { linea, telefono, urgente },
    }).then(() => null, () => null);

    await this.respondePausar(telefono, null, linea);
    return { derivada: true, aviso: 'El equipo ya fue notificado por el sistema' };
  }

  // ---- Puente con RESPONDE (la app de MetoGroup en Netlify) ----
  // El cerebro de ODB atiende, pero cada charla queda escrita en RESPONDE para
  // que la app la muestre como a cualquier otro cliente.
  //
  // MULTILÍNEA (6/10/2026): RESPONDE tiene UN tenant de ODB y guarda los contactos
  // por whatsapp_id; la línea de cada contacto la pone allá su cron
  // (sync_lineas_odb, contacts.linea) y lo que se contesta desde la app sale por
  // esa línea (ver RespondeAppController).
  //
  // UN SOLO INTERRUPTOR, EL DE ODB (Leandro, 3/12/2026, «Sí, armalo»). Había dos
  // que no coincidían: el bot_activo de cada charla acá y el IA/Vos de cada
  // contacto allá. Desde el 6/10 solo se copiaban en la línea principal, y en la
  // local la app decía «IA» con el bot apagado desde el 28/10 (Vany, La
  // Providencia 287: nadie le contestó porque la app decía que la atendía el bot).
  // Además ODB preguntaba el IA/Vos de allá en cada mensaje y lo copiaba: un «Vos»
  // viejo apagaba el bot para siempre (322 contactos en «Vos» el 3/12). Ahora:
  //   · manda ODB; cada cambio de acá se copia allá en TODAS las líneas, al
  //     contacto que la app muestra en esa línea (odb_interruptor);
  //   · cuando en la app tocan IA/Vos (o escriben desde ahí, que la pone en «Vos»),
  //     RESPONDE le avisa a ODB en el momento (POST /bot/responde/interruptor,
  //     interruptorDesdeResponde) y la pausa sigue las reglas de siempre: vence sola;
  //   · lo único que se sigue preguntando en cada mensaje es si la persona está
  //     BLOQUEADA allá (es de la persona, no de una charla).
  private respondeCfg() {
    const url = process.env.RESPONDE_URL, key = process.env.RESPONDE_ANON_KEY, clave = process.env.RESPONDE_PUENTE_CLAVE;
    return url && key && clave ? { url: url.replace(/\/$/, ''), key, clave } : null;
  }

  private async respondeRpc(fn: string, args: Record<string, unknown>): Promise<any> {
    const cfg = this.respondeCfg();
    if (!cfg) return null;
    const ctrl = new AbortController();
    const reloj = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_clave: cfg.clave, ...args }),
        signal: ctrl.signal,
      });
      if (!r.ok) { this.log.warn(`RESPONDE ${fn}: ${r.status}`); return null; }
      return await r.json();
    } catch (e) {
      this.log.warn(`RESPONDE ${fn} inalcanzable: ${e instanceof Error ? e.message : e}`);
      return null;
    } finally {
      clearTimeout(reloj);
    }
  }

  // ¿La persona está bloqueada en RESPONDE? Se pregunta en cada mensaje: 30 s de
  // memoria para no sumarle una vuelta a cada uno. Si RESPONDE no contesta, no
  // está bloqueada (el bot sigue atendiendo como siempre).
  private bloqueados = new Map<string, { bloqueado: boolean; hasta: number }>();
  async respondeBloqueado(whatsappId: string): Promise<boolean> {
    const k = String(whatsappId ?? '');
    if (!k) return false;
    const ya = this.bloqueados.get(k);
    if (ya && ya.hasta > Date.now()) return ya.bloqueado;
    const r = await this.respondeRpc('odb_estado_contacto', { p_whatsapp_id: k }).catch(() => null);
    if (!r) return false;
    const bloqueado = r.bloqueado === true;
    this.bloqueados.set(k, { bloqueado, hasta: Date.now() + 30_000 });
    return bloqueado;
  }

  // TODOS LOS BLOQUEADOS de RESPONDE en una sola consulta (16/11/2026), para lo
  // que sale solo: recordatorios de espera, consultas, programados y difusiones.
  // Leandro: «y que no reenvíe esa notificación». 60 s de memoria; null si
  // RESPONDE no contesta (en ese caso no se frena nada).
  private bloqueadosTodos: { tels: Set<string>; hasta: number } | null = null;
  async bloqueadosEnResponde(): Promise<Set<string> | null> {
    if (this.bloqueadosTodos && this.bloqueadosTodos.hasta > Date.now()) return this.bloqueadosTodos.tels;
    const r = await this.respondeRpc('odb_bloqueados', {}).catch(() => null);
    if (!Array.isArray(r)) return null;
    const tels = new Set<string>(r.map((w: unknown) => String(w ?? '').replace(/\D/g, '')).filter(Boolean));
    this.bloqueadosTodos = { tels, hasta: Date.now() + 60_000 };
    return tels;
  }

  /** ¿Es bloqueada la persona de esta charla? Por su teléfono o por su @lid de RESPONDE. */
  async telefonoBloqueado(telefono: string, bloqueados: Set<string> | null): Promise<boolean> {
    if (!bloqueados?.size) return false;
    const d = String(telefono ?? '').replace(/\D/g, '');
    if (!d) return false;
    if (bloqueados.has(d)) return true;
    const { waId } = await this.identidadResponde(telefono);
    return bloqueados.has(String(waId).replace(/\D/g, ''));
  }

  /**
   * Copia el estado de una charla de ODB al IA/Vos de la app (3/12/2026): en cualquier línea, al
   * contacto que la app muestra en esa línea (el de la principal si allá todavía no tiene línea).
   * Si la app lo muestra en otra línea, no se toca: ese interruptor es el de la otra charla. La
   * función de allá marca el cambio como de ODB, así su aviso no vuelve para acá.
   */
  private async respondeInterruptor(linea: string | null | undefined, telefonoOWaId: string, humano: boolean, nombre?: string | null) {
    if (!this.respondeCfg()) return;
    const l = linea || (await this.lineas.principal());
    const ident = await this.identidadResponde(telefonoOWaId, nombre);
    const waId = ident.waId;
    if (/^54911000000\d{1,3}$/.test(String(waId).replace(/\D/g, ''))) return; // banco de pruebas
    const r = await this.respondeRpc('odb_interruptor', {
      p_whatsapp_id: waId, p_linea: l, p_principal: await this.lineas.esPrincipal(l), p_modo_humano: humano, p_nombre: ident.nombre || null,
    });
    if (!r) this.log.warn(`no pude poner ${humano ? '«Vos»' : '«IA»'} a ${waId} (${l}) en RESPONDE: la app va a mostrar otra cosa hasta el próximo cambio`);
  }

  /** La charla quedó en manos de una persona (o en pausa): la app la muestra en «Vos». */
  async respondePausar(telefonoOWaId: string, nombre?: string | null, linea?: string | null) {
    await this.respondeInterruptor(linea, telefonoOWaId, true, nombre);
  }

  /** El bot volvió a la charla: la app la muestra en «IA». */
  private async respondeReactivar(telefonoOWaId: string, linea?: string | null) {
    await this.respondeInterruptor(linea, telefonoOWaId, false);
  }

  /**
   * EL AVISO DE LA APP (3/12/2026): alguien tocó IA/Vos en RESPONDE, o escribió desde la app (que
   * la pone en «Vos»). Llega de la base de RESPONDE apenas cambia (POST /bot/responde/interruptor)
   * y se aplica a la charla de la línea que la app muestra para ese contacto.
   *   · «Vos» con el bot atendiendo: pausa sin que nadie escriba (vuelve sola a la media hora, o al
   *     minuto del último mensaje si la persona escribe). Si ya estaba en pausa, no se toca: el
   *     plazo del teléfono no se estira (escribir desde la app también llega como eco del teléfono).
   *   · «IA» con la charla en pausa: vuelve el bot y retoma lo que quedó sin contestar.
   */
  async interruptorDesdeResponde(aviso: { whatsappId: string; linea?: string | null; modoHumano: boolean; hasta?: string | null }) {
    const waId = String(aviso?.whatsappId ?? '').trim();
    const digitos = waId.split('@')[0].replace(/\D/g, '');
    if (!digitos) return { ok: false, motivo: 'sin contacto' };
    const linea = (aviso.linea && (await this.lineas.fila(aviso.linea)) ? aviso.linea : null) ?? (await this.lineas.principal());
    // la charla de acá: por el mismo número, o por el teléfono real / el @lid de su ficha
    const { data: k } = await this.db.from('bot_contactos').select('telefono, telefono_real, lid')
      .or(`telefono.eq.${digitos},telefono_real.eq.${digitos},lid.eq.${digitos}@lid`).limit(5);
    const candidatos = [...new Set([digitos, ...((k ?? []) as any[]).flatMap((x) => [x.telefono, x.telefono_real, String(x.lid ?? '').split('@')[0]])].map((t) => String(t ?? '').replace(/\D/g, '')).filter(Boolean))];
    const { data: convs } = await this.db.from('bot_conversaciones').select('telefono, bot_activo, derivacion_vence_en')
      .eq('linea', linea).in('telefono', candidatos).order('actualizado_en', { ascending: false }).limit(1);
    const conv: any = (convs ?? [])[0];
    if (!conv) return { ok: true, motivo: `sin charla en la línea ${linea}` };
    const telefono = String(conv.telefono);
    if (aviso.modoHumano) {
      if (conv.bot_activo === false) return { ok: true, motivo: 'ya estaba en pausa' };
      const hasta = Date.parse(String(aviso.hasta ?? ''));
      // «Vos» = apagada hasta que vuelvan a poner «IA» (4/12/2026); solo un «hasta» que mande la app le pone plazo
      const vence = Number.isFinite(hasta) && hasta > Date.now() ? new Date(hasta).toISOString() : null;
      await this.db.from('bot_conversaciones').update({
        bot_activo: false, derivada_en: new Date().toISOString(), derivada_motivo: 'Pausado desde RESPONDE',
        derivacion_vence_en: vence, resuelta_en: null, acuse_derivacion_en: null,
      }).eq('linea', linea).eq('telefono', telefono).eq('bot_activo', true);
      this.log.log(`charla ${telefono} (${linea}): «Vos» en RESPONDE, el bot queda apagado${vence ? ` hasta ${vence}` : ' hasta que la vuelvan a prender'}`);
      return { ok: true, pausada: true, vence };
    }
    if (conv.bot_activo !== false) return { ok: true, motivo: 'el bot ya atendía' };
    const r = await this.volverAlBot(linea, telefono, 'reactivada desde RESPONDE', { avisarAResponde: false });
    return { ok: true, reactivada: r.reactivada };
  }

  // Deja el turno escrito en RESPONDE (best-effort: si falla, el bot igual atendió)
  // CHARLA PAUSADA: el cliente escribió y el bot se calla (la atiende una
  // persona). La pausa se respeta SIEMPRE —regla del dueño— pero el mensaje no
  // se pierde: queda en el historial del bot (para que tenga contexto cuando lo
  // reactiven) y la charla queda marcada como esperando respuesta. Si nadie
  // contesta, el cron avisaEsperandoRespuesta() le escribe a administración.
  // 19/9/2026: un pedido de un cliente estuvo 4 horas sin que nadie lo viera.
  // 3/12/2026: una foto o un PDF queda con su enlace ([adjunto sin leer: …]), así el bot lo
  // mira cuando retoma la charla (antes quedaba «📷 Foto del cliente» y nadie veía el comprobante)
  // (3/12/2026) La pausa que deja acá VENCE como toda pausa sin persona (antes quedaba sin plazo:
  // «✉️ El cliente mandó un mensaje que no puedo leer» apagaba el bot para siempre). Si la charla
  // ya estaba en pausa con su plazo (una persona escribiendo), no se toca.
  private async anotarEsperaEnPausa(linea: string, telefono: string, texto: string, adjunto?: string, motivo = 'El cliente escribió algo que el bot no contesta') {
    const limpio = String(texto ?? '').trim();
    if (!limpio || /^54911000000\d{1,3}$/.test(telefono)) return;
    try {
      const { data: conv } = await this.db.from('bot_conversaciones')
        .select('mensajes, esperando_desde, bot_activo, derivacion_vence_en').eq('linea', linea).eq('telefono', telefono).maybeSingle();
      const hist: any[] = Array.isArray((conv as any)?.mensajes) ? (conv as any).mensajes : [];
      const ahora = new Date().toISOString();
      // si ya estaba en pausa (apagada, o una persona escribiendo con su minuto), no se toca
      const yaEnPausa = (conv as any)?.bot_activo === false;
      await this.db.from('bot_conversaciones').upsert({
        linea, telefono,
        mensajes: [...hist, { role: 'user', content: adjunto ? `${limpio} [adjunto sin leer: ${adjunto}]` : limpio }].slice(-40),
        actualizado_en: ahora,
        bot_activo: false,
        ...(yaEnPausa ? {} : { derivada_en: ahora, derivada_motivo: motivo, derivacion_vence_en: null, resuelta_en: null }),
        esperando_desde: (conv as any)?.esperando_desde ?? ahora,
        esperando_texto: limpio.slice(0, 300),
      }, { onConflict: 'linea,telefono' });
    } catch (e: any) {
      this.log.warn(`no pude anotar la espera de ${telefono}: ${e?.message ?? e}`);
    }
  }

  /** Alguien de la casa atendió (o el bot volvió): la charla deja de esperar. */
  private async limpiarEspera(linea: string, telefono: string) {
    await this.db.from('bot_conversaciones')
      .update({ esperando_desde: null, esperando_texto: null, esperando_aviso_en: null, esperando_avisos: 0 })
      .eq('linea', linea).eq('telefono', telefono).then(() => null, () => null);
  }

  // Identidad ÚNICA de una charla en RESPONDE (18/9/2026). El panel mostraba
  // "+110634079383788@lid" sin nombre —imposible de encontrar— y una respuesta
  // mandada al número real abría un contacto NUEVO para la misma persona. Acá se
  // resuelve siempre al mismo id (el @lid si el contacto lo tiene) y se completa
  // el nombre de la agenda, que el sistema ya conoce.
  private async identidadResponde(destino: string, nombre?: string | null) {
    const t = String(destino ?? '');
    const digitos = t.replace(/\D/g, '');
    // sin contacto en la base vale la forma del id: 14 dígitos o más no es un
    // teléfono argentino, es un @lid
    let waId = t.includes('@') ? t : (digitos.length >= 14 ? `${digitos}@lid` : digitos);
    let nombreFinal = (nombre ?? '').trim();
    if (!digitos) return { waId, nombre: nombreFinal };
    try {
      const { data } = await this.db
        .from('bot_contactos').select('telefono, telefono_real, lid, nombre, nombre_wa')
        .or(`telefono.eq.${digitos},telefono_real.eq.${digitos}`).limit(1).maybeSingle();
      const c: any = data;
      if (c) {
        const lid = String(c.lid ?? '');
        if (lid) waId = lid;
        else if (!t.includes('@')) waId = String(c.telefono ?? digitos);
        // el contacto existe y NO tiene @lid: es un teléfono común
        if (!nombreFinal) nombreFinal = String(c.nombre ?? c.nombre_wa ?? '').trim() || (c.telefono_real ? `+${c.telefono_real}` : '');
      }
    } catch { /* si la consulta falla, se registra igual con lo que vino */ }
    return { waId, nombre: nombreFinal };
  }

  async respondeRegistrar(
    whatsappId: string, nombre: string | null, textoCliente: string, textoBot: string | null, waMessageId?: string,
    media?: { tipo: 'image' | 'audio' | 'video' | 'document'; url: string } | null,
    salida?: { waMessageId?: string; humano?: boolean },
  ) {
    // las charlas del banco de pruebas (54911000000xx) no van al panel: son
    // ensayos del sistema y confundían a quien atiende (22/9/2026)
    if (/^54911000000\d{1,3}(@|$)/.test(String(whatsappId))) return;
    // con tipo + url, la app de RESPONDE dibuja la miniatura / el reproductor,
    // igual que hace con los archivos de Car Cash
    const ident = await this.identidadResponde(whatsappId, nombre);
    await this.respondeRpc('odb_registrar_turno', {
      p_whatsapp_id: ident.waId, p_nombre: ident.nombre, p_texto_cliente: textoCliente,
      p_texto_bot: textoBot ?? '', p_wa_message_id: waMessageId ?? null,
      p_media_tipo: media?.tipo ?? null, p_media_url: media?.url ?? null,
      // lo que sale: su id (para no duplicarlo) y si lo escribió una persona
      ...(salida ? { p_bot_wa_message_id: salida.waMessageId ?? null, p_bot_humano: !!salida.humano } : {}),
    });
  }

  // Transcribe una nota de voz (comun/transcribir.ts: OpenAI o Groq según
  // TRANSCRIPCION_*). Sin clave devuelve null y el audio se deriva a una persona.
  async transcribirAudio(base64: string, mime: string): Promise<string | null> {
    return transcribirAudio(Buffer.from(base64, 'base64'), mime,
      'Pedido de bebidas en Argentina: fernet, Branca, Quilmes, Coca Cola, Sprite, Aquarius, Malbec, espumante, cajón, botella, litro, docena, Canning, Sant Thomas, Santa Inés.');
  }

  // Baja el archivo que mandó el cliente desde WAHA (foto, audio, documento).
  // WAHA lo publica en payload.media.url; hay que pedirlo con la API key.
  // Administración contesta en SU chat el aviso de pago; el bot escucha esa
  // respuesta y se la lleva al cliente: "recibimos tu pago, muchas gracias".
  // Si contesta citando el aviso, se matchea ese pago puntual; si no, el
  // único pendiente inequívoco. Devuelve null si el mensaje no es de
  // administración: sigue el camino normal.
  private async respuestaDeAdministracion(identidad: string, p: any) {
    // los teléfonos del equipo salen de la configuración de la línea principal
    // (la que comparten todas). El interruptor del bot que cuenta es el de la
    // línea de cada consulta o pago, no el de la principal (6/10/2026).
    const cfg = await this.lineas.config(await this.lineas.principal());
    const botActivoEn = async (linea: string | null | undefined) =>
      !linea || linea === cfg?.linea ? cfg?.bot_activo !== false : (await this.lineas.config(linea))?.bot_activo !== false;
    const destinos = [cfg?.derivar_pagos_a, cfg?.whatsapp_reparto, cfg?.whatsapp_compras].map(v => soloDigitos(String(v ?? ''))).filter(Boolean);
    let quien = soloDigitos(identidad);
    if (String(identidad).includes('@lid')) {
      const { data } = await this.db.from('bot_contactos').select('telefono_real').eq('telefono', quien).maybeSingle();
      quien = soloDigitos(String(data?.telefono_real ?? ''));
    }
    const admin = destinos.find(t => t === quien);
    if (!admin) return null;
    const esAdministracion = admin === soloDigitos(String(cfg?.derivar_pagos_a ?? ''));
    const texto = String(p.body ?? '').trim();
    if (!texto) return { contestado: false, motivo: 'equipo: sin texto' };
    const citado = idWhatsappCorto(typeof p.replyTo === 'object' ? p.replyTo?.id : p.replyTo);
    // Los avisos de PEDIDOS (3/10/2026) también llegan a este chat. Una respuesta
    // que cita uno (cualquier página de la tarjeta, de cualquier día) es un acuse:
    // no se lleva a ningún cliente. Sin cita, con avisos de pedidos del día, un
    // "ok" puede ser para el pedido: cuenta como un pendiente más (con más de
    // uno, se pide citar), así nunca le llega a un cliente lo que era para el pedido.
    let avisosDelDia = 0;
    if (esAdministracion) {
      if (citado) {
        const { data: envio } = await this.db.from('bot_envios').select('waha_id')
          .in('origen', ['aviso-pedido', 'aviso-pedido-escalado']).ilike('waha_id', `%${citado}`).limit(1);
        if ((envio ?? []).length) {
          // un acuse ("ok", 👍) no se contesta; algo más largo puede ser para el
          // cliente ("ya lo cargué, avisale"): se le aclara que así no le llega
          if (!esAcuse(String(p.body ?? ''))) {
            await this.enviarPorWhatsapp({ to: admin, text: 'Eso no le llega al cliente: responder un aviso de PEDIDO no se lo manda a nadie. Para escribirle, hacelo desde RESPONDE.', kind: 'aviso-interno' }).catch(() => null);
          }
          return { contestado: false, motivo: 'acuse de un aviso de pedido' };
        }
      }
      // solo un acuse corto ("ok", 👍) puede ser para un pedido: una respuesta con
      // contenido sigue yendo a su consulta o pago como siempre
      if (esAcuse(texto)) {
        const { count, error: eAvisos } = await this.db.from('avisos_pedidos').select('id', { count: 'exact', head: true })
          .in('estado', ['enviado', 'entregado']).gte('enviado_en', new Date(Date.now() - 24 * 3600_000).toISOString());
        // si no se puede saber, se supone que hubo: mejor pedir que cite que llevarle a un cliente algo que no era para él
        avisosDelDia = eAvisos ? 1 : Number(count ?? 0);
      }
    }
    // Sin ventana de 24h ni límite global: una cita vieja sigue identificando su consulta.
    const consultasTodas = await this.pendientesPaginados('bot_consultas_internas', 'respondido_en');
    const consultas = consultasTodas.filter(c => soloDigitos(String(c.enviado_a ?? '')) === admin || (!c.enviado_a && esAdministracion));
    const lista = esAdministracion ? await this.pendientesPaginados('bot_pagos_en_confirmacion', 'confirmado_en') : [];
    const consultaCitada = citado ? consultas.find(c => idWhatsappCorto(c.waha_msg_id) === citado) : null;
    const pagoCitado = citado ? lista.find(c => idWhatsappCorto(c.waha_msg_id) === citado) : null;
    const pedirReferencia = async () => {
      // con avisos de pedidos del día, el "ok" puede haber sido para un pedido: que no haga falta contestar
      const pedido = avisosDelDia ? 'Si es por un PEDIDO, no hace falta responder. Si es por un pago o una consulta, respondé CITANDO ese aviso.' : 'Respondé CITANDO el aviso exacto de la consulta o del pago. No pude identificar una única referencia.';
      await this.enviarPorWhatsapp({ to: admin, text: pedido, kind: 'aviso-interno' }).catch(() => null);
      return { contestado: false, motivo: 'falta referencia inequívoca' };
    };
    if (citado) {
      if (consultaCitada && !pagoCitado) return this.llevarRespuestaDeConsulta(consultaCitada, texto, admin, await botActivoEn(consultaCitada.linea));
      if (!pagoCitado || consultaCitada) return pedirReferencia();
    } else {
      if (consultas.length + lista.length + (avisosDelDia ? 1 : 0) > 1) return pedirReferencia();
      if (consultas.length === 1) return this.llevarRespuestaDeConsulta(consultas[0], texto, admin, await botActivoEn(consultas[0].linea));
      if (!lista.length) return { contestado: false, motivo: 'sin consultas o pagos pendientes' };
    }
    const fila = pagoCitado ?? lista[0];
    const montoTexto = fila.monto ? ` de $${Number(fila.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })}` : '';
    const destinoCliente = String(fila.telefono_cliente).length >= 14 ? `${fila.telefono_cliente}@lid` : String(fila.telefono_cliente);

    // LOS BORDES DE PALABRA CONOCEN LAS TILDES (10/10/2026). Con \b, «no está» y «llegó» no
    // se reconocían: «Ok, no está acreditado» le mandaba al cliente «Recibimos tu pago».
    // Y un «no» suelto o algo que sigue pendiente («lo reviso», «me fijo», «todavía») nunca
    // confirma: queda como respuesta no concluyente y al cliente no le llega nada.
    // (10/10/2026, revisión de la tanda 1) Con las tildes reconocidas, «llegó la mitad», «llegó
    // $40.000» o «llegó a otra cuenta» le confirmaban al cliente el pago entero: un pago parcial,
    // otra cuenta, otro monto o un «ya lo veo / en un rato / pasame…» tampoco confirman. Y «no está»
    // es NO solo al final o con «acreditado / en la cuenta…» («Llegó, no está mal el monto» no).
    const L = String.raw`[\p{L}\p{N}]`;
    const NO = new RegExp(String.raw`(?<!${L})no\s+(?:se\s+)?(?:lleg[oó]|figura|est[aá](?=\s*(?:[.,;!]|$)|\s+(?:acreditad\p{L}*|ingresad\p{L}*|en\s+(?:la\s+)?cuenta|el\s+pago|la\s+transferencia))|aparece|entr[oó]|acredit\p{L}*|lo\s+veo|la\s+veo|lo\s+encuentro|la\s+encuentro)(?!${L})`, 'iu');
    const SI = new RegExp(String.raw`(?<!${L})(?:recibido|recib[ií]|ok|okey|oka|confirmado|confirmo|lleg[oó]|acreditad[oa]|est[aá]\s+bien|correcto|perfecto|listo|dale|s[ií])(?!${L})`, 'iu');
    const PENDIENTE = new RegExp(String.raw`(?<!${L})(?:no(?!\s+hay\s+problema)|reviso|revisamos|me\s+fijo|nos\s+fijamos|fijate|chequeo|chequeamos|busco|buscamos|despu[eé]s|todav[ií]a|a[uú]n|falta\p{L}*|mitad|parte|parcial\p{L}*|incomplet\p{L}*|menos|otra\s+cuenta|momento|rato|ahora\s+(?:lo|la|te)|si\s+(?:llega|entra)|(?:lo|la)\s+(?:veo|miro)|pas[aá]me|mand[aá]me)(?!${L})`, 'iu');
    // un número que no es el del pago («llegó $40.000», «recibí 40 mil»): no concluye. Se lee en
    // formato argentino, así «Recibido $85.000,00» confirma
    const otroMonto = (texto.match(/\d[\d.,]*/g) ?? []).some((n) => Math.round(Number(n.replace(/\./g, '').replace(',', '.').replace(/\.$/, ''))) !== Math.round(Number(fila.monto ?? 0)));

    const avisarCliente = async (msj: string) => {
      if (!(await botActivoEn(fila.linea))) return false;
      const { data: estado } = await this.db.from('bot_conversaciones').select('bot_activo').eq('linea', fila.linea).eq('telefono', String(fila.telefono_cliente)).maybeSingle();
      if (estado?.bot_activo === false) return false;
      const { data: claim, error } = await this.db.rpc('tomar_aviso_pago_bot', { p_id: fila.id });
      if (error || !(Array.isArray(claim) ? claim.length : claim)) return false;
      // al cliente, por la línea por la que mandó el pago (6/10/2026)
      const env: any = await this.enviarPorWhatsapp({ to: destinoCliente, text: msj, referencia: `pago-confirmado/${fila.id}`, linea: fila.linea }).catch(() => ({ enviado: false }));
      if (!env?.enviado) {
        await this.db.from('bot_pagos_en_confirmacion').update({ ultimo_error: 'Entrega no confirmada; revisar antes de repetir', ...(env?.reintentable === true ? { envio_iniciado_en: null } : {}) }).eq('id',fila.id);
        return false;
      }
      const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes').eq('linea', fila.linea).eq('telefono', String(fila.telefono_cliente)).maybeSingle();
      const hist: any[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
      await this.db.from('bot_conversaciones').upsert({
        linea: fila.linea, telefono: String(fila.telefono_cliente),
        mensajes: [...hist, { role: 'assistant', content: msj }].slice(-MAX_HISTORIAL),
        actualizado_en: new Date().toISOString(),
      }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
      this.respondeRegistrar(destinoCliente.includes('@') ? destinoCliente : String(fila.telefono_cliente), fila.nombre ?? null, '', msj).catch(() => null);
      return !!(env as any)?.enviado;
    };

    if (NO.test(texto)) {
      await this.db.from('bot_pagos_en_confirmacion').update({ respuesta_admin: texto.slice(0, 300) }).eq('id', fila.id).then(() => null, () => null);
      const ok = await avisarCliente(TEXTO.pagoNoFigura(montoTexto));
      await this.enviarPorWhatsapp({ to: admin, text: ok ? `Listo, le avisé a ${fila.nombre ?? '+' + fila.telefono_cliente}${await this.deLaLinea(fila.linea)} que todavía no figura y le pedí el comprobante de nuevo.` : `Respuesta guardada; la entrega al cliente sigue pendiente. Revisá el estado del bot y del envío.`, kind: 'aviso-interno' } as any).catch(() => null);
      this.log.log(`administración respondió "no figura" para ${fila.telefono_cliente}: relayado=${ok}`);
      if (ok) await this.db.from('bot_pagos_en_confirmacion').update({ confirmado_en: new Date().toISOString(), ultimo_error: null }).eq('id', fila.id);
      return { contestado: ok, motivo: ok ? 'administración: no figura, cliente avisado' : 'respuesta guardada, envío pendiente' };
    }
    if (!SI.test(texto) || PENDIENTE.test(texto) || otroMonto) {
      await this.db.from('bot_pagos_en_confirmacion').update({ respuesta_admin: texto.slice(0, 300) }).eq('id', fila.id).then(() => null, () => null);
      // como las otras ramas, administración sabe que al cliente no le llegó nada y qué contestar
      // (10/10/2026: antes nadie se enteraba y el cliente que pagó no recibía nada)
      await this.enviarPorWhatsapp({ to: admin, text: `No le dije nada a ${fila.nombre ?? '+' + fila.telefono_cliente}${await this.deLaLinea(fila.linea)} sobre su pago${montoTexto}. Cuando lo sepas, respondé citando el aviso del pago solo «llegó» o «no llegó».`, kind: 'aviso-interno' }).catch(() => null);
      return { contestado: false, motivo: 'administración: respuesta no concluyente, quedó registrada' };
    }

    await this.db.from('bot_pagos_en_confirmacion').update({ respuesta_admin: texto.slice(0, 300) }).eq('id', fila.id).then(() => null, () => null);
    const ok = await avisarCliente(TEXTO.pagoRecibido(montoTexto));
    await this.enviarPorWhatsapp({ to: admin, text: ok ? `Listo: le confirmé a ${fila.nombre ?? '+' + fila.telefono_cliente}${await this.deLaLinea(fila.linea)} que su pago${montoTexto} quedó recibido.` : `Confirmación guardada; la entrega al cliente sigue pendiente. Revisá el estado del bot y del envío.`, kind: 'aviso-interno' } as any).catch(() => null);
    if (ok) await this.db.from('bot_pagos_en_confirmacion').update({ confirmado_en: new Date().toISOString() }).eq('id', fila.id);
    this.log.log(`pago${montoTexto} de ${fila.telefono_cliente} confirmado por administración: cliente avisado=${ok}`);
    return { contestado: ok, motivo: ok ? 'pago confirmado por administración, cliente avisado' : 'pago confirmado por administración, envío pendiente' };
  }

  // Consultas y pagos se resuelven por referencia, nunca por proximidad temporal.
  private async pendientesPaginados(tabla: 'bot_consultas_internas' | 'bot_pagos_en_confirmacion', cierre: string): Promise<any[]> {
    const todos: any[] = [];
    for (let desde = 0; ; desde += 500) {
      const { data, error } = await this.db.from(tabla).select('*').is(cierre, null).order('creado_en', { ascending: false }).range(desde, desde + 499);
      if (error) throw new Error('No se pudieron consultar las referencias pendientes');
      todos.push(...(data ?? []));
      if (!data || data.length < 500) return todos;
    }
  }

  // ---- LA CONSULTA EN LA CAJA (21/11/2026, ver consultas-caja.ts) ----

  /** Las preguntas del bot que esperan a la caja: sin contestar, de las últimas horas, con su charla. */
  async consultasParaLaCaja() {
    const desde = new Date(Date.now() - HORAS_CONSULTA_EN_CAJA * 3600_000).toISOString();
    const { data, error } = await this.db.from('bot_consultas_internas').select('*')
      .eq('enviado_a', ENVIADO_A_CAJA).is('respondido_en', null).is('respuesta_admin', null)
      .gte('creado_en', desde).order('creado_en', { ascending: true }).limit(30);
    if (error) throw new BadRequestException(error.message);
    // suena en la caja de la sucursal de los pedidos del bot (la de retiro), como «Llegó un pedido»
    const suc: any = await this.pedidos.sucursalPickup().catch(() => null);
    const filas = (data ?? []) as any[];
    if (!filas.length) return { sucursalId: suc?.id ?? null, consultas: [] };
    const bloqueados = await this.bloqueadosEnResponde();
    const consultas: any[] = [];
    for (const c of ordenDeLaCaja(filas)) {
      const tel = String(c.telefono_cliente ?? '');
      if (await this.telefonoBloqueado(tel, bloqueados)) continue;
      const { data: conv } = await this.db.from('bot_conversaciones').select('bot_activo, mensajes').eq('linea', c.linea).eq('telefono', tel).maybeSingle();
      const hilo: MensajeCharla[] = Array.isArray((conv as any)?.mensajes) ? (conv as any).mensajes : [];
      let adjunto: string | null = null;
      const ruta = rutaDeAdjunto(c.archivo_url);
      if (ruta) {
        const { data: firmado } = await this.db.storage.from('bot-adjuntos').createSignedUrl(ruta, 3600);
        adjunto = firmado?.signedUrl ?? null;
      }
      consultas.push({
        id: c.id, linea: c.linea, telefono: tel,
        nombre: c.nombre ?? await this.nombreDeContacto(tel).catch(() => bonitoTelefono(tel) || SIN_NOMBRE),
        lineaTexto: await this.renglonDeLinea(c.linea),
        area: c.area ?? null, tema: temaDeConsulta(c.tema) || null, consulta: String(c.consulta ?? ''), direccion: c.direccion ?? null,
        creadoEn: c.creado_en, insistioEn: c.insistio_en ?? null,
        botActivo: (conv as any)?.bot_activo !== false,
        adjunto,
        charla: hilo.slice(-8).map((m) => ({ de: autorDe(m), texto: textoDelMensaje(m).slice(0, 500) })).filter((m) => m.texto),
      });
    }
    return { sucursalId: suc?.id ?? null, consultas };
  }

  /** La caja contesta: lo que escribe le llega al cliente por su línea, como respuesta final. */
  async responderConsultaDesdeLaCaja(id: string, texto: string, usuarioId?: string | null) {
    const problema = problemaDeLaRespuesta(texto);
    if (problema) throw new BadRequestException(problema);
    const t = String(texto).trim();
    const { data: c } = await this.db.from('bot_consultas_internas').select('*').eq('id', String(id ?? '')).maybeSingle();
    if (!c) throw new BadRequestException('Esa pregunta ya no está.');
    const nombre = (c as any).nombre ?? await this.nombreDeContacto(String((c as any).telefono_cliente)).catch(() => 'el cliente');
    // la toma el primero: dos cajas a la vez no le mandan dos respuestas
    const { data: tomada } = await this.db.from('bot_consultas_internas').update({ respuesta_admin: t.slice(0, 1000) })
      .eq('id', (c as any).id).is('respuesta_admin', null).is('respondido_en', null).select('id');
    if (!tomada?.length) return { ok: false, texto: 'Ya la contestó otra persona.' };
    if (usuarioId) await this.db.from('bot_consultas_internas').update({ respondida_por: usuarioId }).eq('id', (c as any).id).then(() => null, () => null);
    const cfg = await this.lineas.config((c as any).linea);
    const r: any = await this.llevarRespuestaDeConsulta(c, t, '', !!cfg?.bot_activo).catch((e: any) => ({ contestado: false, motivo: e?.message ?? String(e) }));
    this.log.log(`consulta ${(c as any).id} contestada desde la caja${usuarioId ? ` por ${usuarioId}` : ''}: ${r?.contestado ? 'le llegó al cliente' : r?.motivo}`);
    return resultadoParaLaCaja(r, String(nombre));
  }

  /**
   * «AL BOT» (Leandro, 28/11/2026, caja-y-bot.ts): lo que escribe la caja es una indicación para el
   * bot («sí, confirmalo», «salen $44.500 c/u»), no un texto para el cliente. Con Alexandra, «Si m,
   * confírmalo» le llegó a la clienta tal cual. Ahora: la consulta queda contestada y marcada
   * para_el_bot, el bot da un turno con esa indicación (sin mensaje del cliente) y le escribe él,
   * con sus palabras y por el camino de siempre (cotizar, «¿Lo confirmo?»). Con la charla en pausa
   * no hay turno: queda anotada y la caja se entera, como con «Mandar».
   */
  async indicarAlBotDesdeLaCaja(id: string, texto: string, usuarioId?: string | null) {
    const problema = problemaDeLaIndicacion(texto);
    if (problema) throw new BadRequestException(problema);
    const t = String(texto).trim();
    const { data: c } = await this.db.from('bot_consultas_internas').select('*').eq('id', String(id ?? '')).maybeSingle();
    if (!c) throw new BadRequestException('Esa pregunta ya no está.');
    const nombre = (c as any).nombre ?? await this.nombreDeContacto(String((c as any).telefono_cliente)).catch(() => 'el cliente');
    // la toma el primero, y queda cerrada en el mismo paso: el reintento de entregas
    // (seguirConsultasPendientes) nunca le manda al cliente una indicación para el bot
    const ahora = new Date().toISOString();
    const { data: tomada, error: eToma } = await this.db.from('bot_consultas_internas')
      .update({ respuesta_admin: t.slice(0, 1000), para_el_bot: true, respondido_en: ahora, ...(usuarioId ? { respondida_por: usuarioId } : {}) })
      .eq('id', (c as any).id).is('respuesta_admin', null).is('respondido_en', null).select('id');
    if (eToma) throw new BadRequestException(`No se pudo guardar: ${eToma.message}`);
    if (!tomada?.length) return { ok: false, texto: 'Ya la contestó otra persona.' };
    await this.db.from('alertas_internas').update({ leida_en: ahora, ...(usuarioId ? { leida_por: usuarioId } : {}) })
      .eq('tipo', 'consulta').filter('referencia->>consulta_id', 'eq', String((c as any).id)).is('leida_en', null).then(() => null, () => null);
    const linea = String((c as any).linea ?? await this.lineas.principal());
    const tel = String((c as any).telefono_cliente);
    const cfg = await this.lineas.config(linea);
    const { data: conv } = await this.db.from('bot_conversaciones').select('bot_activo').eq('linea', linea).eq('telefono', tel).maybeSingle();
    if (!cfg?.bot_activo || (conv as any)?.bot_activo === false) {
      const r = await this.retenerRespuestaDeConsulta({ ...(c as any), para_el_bot: true }, t, '', !cfg?.bot_activo ? 'el bot está apagado en la línea' : 'la charla la atiende una persona (el bot está pausado)');
      return resultadoParaLaCaja(r, String(nombre));
    }
    let r: any;
    try {
      r = await this.charla({ linea, telefono: tel, deLaCaja: { texto: t, tema: temaDeConsulta((c as any).tema) || null } });
    } catch (e: any) {
      this.log.error(`indicación de la caja ${(c as any).id} para ${tel}: el bot no pudo seguir (${e?.message ?? e})`);
      await this.db.from('bot_notas_equipo').insert({ linea, telefono: tel, nota: `[indicación de la caja que el bot no pudo seguir] ${t}`.slice(0, 1500) }).then(() => null, () => null);
      return { ok: false, texto: 'El bot no pudo seguir la charla. Quedó anotado en su charla: escribile vos desde RESPONDE.' };
    }
    const respuesta = typeof r?.respuesta === 'string' ? r.respuesta.trim() : '';
    let envio: any = null;
    if (respuesta) {
      const destino = tel.length >= 14 ? `${tel}@lid` : tel;
      envio = await this.enviarConTarjeta(destino, tel, { ...r, respuesta }, linea).catch((e: any) => ({ enviado: false, motivo: e?.message ?? String(e) }));
      await this.respondeRegistrar(destino, (c as any).nombre ?? null, '', respuesta).catch(() => null);
      await this.db.from('bot_consultas_internas').update({ mensaje_cliente: respuesta.slice(0, 2000) }).eq('id', (c as any).id).then(() => null, () => null);
      if (envio?.enviado === false) {
        await this.db.from('bot_notas_equipo').insert({ linea, telefono: tel, nota: `[no entregado] El bot siguió la indicación de la caja pero WhatsApp no lo mandó (${envio?.motivo ?? 'sin motivo'}): ${respuesta.slice(0, 300)}` }).then(() => null, () => null);
      }
    }
    this.log.log(`indicación de la caja ${(c as any).id} para ${tel}${usuarioId ? ` (de ${usuarioId})` : ''}: ${respuesta ? `el bot le escribió${envio?.enviado === false ? ' (no salió)' : ''}` : 'el bot no le escribió nada'}`);
    return resultadoAlBotParaLaCaja({ respuesta, enviado: envio?.enviado, motivo: envio?.motivo }, String(nombre));
  }

  /** «Ya no hace falta»: la pregunta se cierra sin mandarle nada al cliente (el bot ya lo resolvió, o se fue). */
  async cerrarConsultaDesdeLaCaja(id: string, usuarioId?: string | null) {
    const { data: cerrada, error } = await this.db.from('bot_consultas_internas')
      .update({ respondido_en: new Date().toISOString(), ultimo_error: 'Cerrada desde la caja sin mandarle nada al cliente (no hacía falta).' })
      .eq('id', String(id ?? '')).is('respondido_en', null).is('respuesta_admin', null).select('id');
    if (error) throw new BadRequestException(error.message);
    if (!cerrada?.length) return { ok: false, texto: 'Ya la contestó o la cerró otra persona.' };
    if (usuarioId) await this.db.from('bot_consultas_internas').update({ respondida_por: usuarioId }).eq('id', String(id)).then(() => null, () => null);
    await this.db.from('alertas_internas').update({ leida_en: new Date().toISOString(), ...(usuarioId ? { leida_por: usuarioId } : {}) })
      .eq('tipo', 'consulta').filter('referencia->>consulta_id', 'eq', String(id)).is('leida_en', null).then(() => null, () => null);
    return { ok: true, texto: 'Listo: la pregunta se cerró y al cliente no le llegó nada.' };
  }

  private async llevarRespuestaDeConsulta(c: any, respuesta: string, admin: string, botActivo: boolean) {
    // una indicación para el bot («Al bot», 28/11/2026) nunca le llega al cliente tal cual
    if (c?.para_el_bot) return { contestado: false, motivo: 'era una indicación para el bot: no va al cliente' };
    const texto = String(respuesta ?? '').trim();
    const { error: eRespuesta } = await this.db.from('bot_consultas_internas').update({ respuesta_admin: texto.slice(0,1000) }).eq('id', c.id);
    if (eRespuesta) throw new Error('No se pudo guardar la respuesta del equipo');
    const { data: conv } = await this.db.from('bot_conversaciones').select('bot_activo,mensajes').eq('linea', c.linea).eq('telefono', c.telefono_cliente).maybeSingle();
    if (!botActivo || conv?.bot_activo === false) {
      return this.retenerRespuestaDeConsulta(c, texto, admin, !botActivo ? 'el bot está apagado en la línea' : 'la charla la atiende una persona (el bot está pausado)');
    }
    // La respuesta del área es el dato autorizado, no una nueva orden al agente.
    // No llamar a charla: eso podía abrir otra consulta o ejecutar otras herramientas.
    if (!texto || texto.length > 1000 || /nota interna|no le digas|decile al bot|instrucciones para/i.test(texto)) {
      if (soloDigitos(admin).length >= 10) await this.enviarPorWhatsapp({ to: admin, text: 'Escribí la respuesta dirigida al cliente, sin instrucciones internas y en pocas líneas.', kind: 'aviso-interno' }).catch(() => null);
      return { contestado: false, motivo: 'requiere texto para el cliente' };
    }
    const { data: tomadas, error: eClaim } = await this.db.rpc('tomar_entrega_consulta_bot', { p_id: c.id });
    if (eClaim) throw new Error('No se pudo reservar la entrega de la consulta');
    const tomada = Array.isArray(tomadas) ? tomadas[0] : tomadas;
    if (!tomada) return { contestado: false, motivo: 'consulta ya entregada o en proceso' };
    if (tomada.envio_iniciado_en) return { contestado: false, motivo: 'envío anterior incierto: revisar antes de repetir' };
    const destino = String(c.telefono_cliente).length >= 14 ? `${c.telefono_cliente}@lid` : String(c.telefono_cliente);
    // LA RESPUESTA DEL ÁREA ES LA RESPUESTA FINAL (6/10/2026, consulta
    // silenciosa). Al cliente no se le avisó que se consultaba: si lo que contesta
    // el área no dice de qué se trata, va encabezado por el tema («Sobre la caja
    // para viajar: sí, vienen en estuche individual.»). Si es lo primero que le
    // escribe la casa en la charla, con el saludo de la hora. Sin «te confirmo» ni
    // «como te dije»: lo que agrega el sistema es solo eso.
    const hist = Array.isArray(conv?.mensajes) ? conv.mensajes : [];
    let paraElCliente = respuestaDelAreaParaCliente(c.tema, texto);
    // si la persona del área ya saludó («Hola Pablo! …»), no va otro saludo encima (6/10/2026, revisión)
    if (!hist.some((m: any) => m?.role === 'assistant') && !saludoDelArranque(texto)) {
      const hora = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hour12: false }));
      paraElCliente = saludarConBienvenida(paraElCliente, saludoSegunHora(hora));
    }
    const mensaje = envioSinCargo(paraElCliente, envioMinimo()); // aplica la política comercial también al texto que se registra
    const { error: eInicio } = await this.db.from('bot_consultas_internas').update({ mensaje_cliente: mensaje, envio_iniciado_en: new Date().toISOString() }).eq('id', c.id);
    if (eInicio) throw new Error('No se pudo registrar el intento de envío');
    let env: any;
    // la respuesta del área le llega por la línea por la que preguntó, aunque
    // administración la haya contestado en el chat de la principal (6/10/2026)
    try { env = await this.enviarPorWhatsapp({ to: destino, text: mensaje, referencia: `consulta/${c.id}`, linea: c.linea }); }
    catch { env = { enviado: false, motivo: 'resultado de transporte incierto' }; }
    const ok = env?.enviado === true;
    if (!ok) {
      const conocido = env?.reintentable === true;
      await this.db.from('bot_consultas_internas').update({
        ultimo_error: conocido ? 'No enviado; reintento programado' : 'Envío incierto; revisar antes de repetir',
        ...(conocido ? { envio_iniciado_en: null } : {}),
        bloqueada_hasta: null,
        proximo_intento_en: conocido ? new Date(Date.now()+5*60_000).toISOString() : null,
      }).eq('id', c.id);
      return { contestado: false, motivo: conocido ? 'envío pendiente' : 'envío incierto; requiere revisión' };
    }
    const { error: eCierre } = await this.db.from('bot_consultas_internas').update({
      respondido_en: new Date().toISOString(), ultimo_error: null, bloqueada_hasta: null, proximo_intento_en: null,
    }).eq('id', c.id);
    if (eCierre) throw new Error('Mensaje enviado; falta registrar el cierre. No repetir automáticamente');
    // Respondida: sus avisos salen de la campanita sin que nadie toque "Listo".
    // El mensaje ya salió: nada de acá puede cortar el cierre.
    try {
      await this.db.from('alertas_internas').update({ leida_en: new Date().toISOString() })
        .eq('tipo', 'consulta').filter('referencia->>consulta_id', 'eq', c.id).is('leida_en', null);
    } catch { /* la campanita no frena la entrega */ }
    await this.db.from('bot_conversaciones').upsert({ linea: c.linea, telefono: c.telefono_cliente,
      // de: 'caja' (28/11/2026): lo escribió la caja, no el bot; el estado de la charla se lo dice al bot
      mensajes: [...hist, { role: 'assistant', content: mensaje, de: 'caja', en: new Date().toISOString() }].slice(-MAX_HISTORIAL), actualizado_en: new Date().toISOString(),
    }, { onConflict: 'linea,telefono' });
    await this.respondeRegistrar(destino, c.nombre ?? null, '', mensaje).catch(() => null);
    return { contestado: true, motivo: 'respuesta del equipo enviada al cliente' };
  }

  // LA RESPUESTA DEL ÁREA CON LA CHARLA PAUSADA (6/10/2026, revisión). Antes se
  // guardaba sin avisarle a nadie y el cron la mandaba sola cuando alguien
  // reactivaba el bot, aunque fuera días después y aunque la persona ya se lo
  // hubiera dicho. Con la consulta silenciosa el cliente ni sabía que había algo
  // pendiente. Ahora: queda como nota en el hilo, al área le llega «no le llegó al
  // cliente: pasásela vos desde RESPONDE», y la consulta se cierra (el cron no la
  // entrega sola nunca).
  private async retenerRespuestaDeConsulta(c: any, texto: string, admin: string, porque: string) {
    const tema = temaDeConsulta(c.tema);
    await this.db.from('bot_notas_equipo').insert({ linea: c.linea, telefono: c.telefono_cliente,
      nota: `[respuesta de ${c.area ?? 'administracion'} sin entregar: ${porque}] ${tema ? `Sobre ${tema}: ` : ''}${texto}`.slice(0, 1500),
    }).then(() => null, () => null);
    await this.db.from('bot_consultas_internas').update({
      respondido_en: new Date().toISOString(), proximo_intento_en: null, bloqueada_hasta: null,
      ultimo_error: `No se le mandó al cliente: ${porque}. Quedó como nota${soloDigitos(admin).length >= 10 ? ' y se le avisó al área' : ''}.`,
    }).eq('id', c.id).then(() => null, () => null);
    try {
      await this.db.from('alertas_internas').update({ leida_en: new Date().toISOString() })
        .eq('tipo', 'consulta').filter('referencia->>consulta_id', 'eq', c.id).is('leida_en', null);
    } catch { /* la campanita no frena nada */ }
    if (soloDigitos(admin).length >= 10) {
      await this.enviarPorWhatsapp({ to: admin, text: `No le llegó al cliente (${c.nombre ?? '+' + c.telefono_cliente})${await this.deLaLinea(c.linea)}: ${porque}. Pasale vos la respuesta desde RESPONDE; quedó anotada en su charla.`, kind: 'aviso-interno' } as any).catch(() => null);
    }
    const alArea = soloDigitos(admin).length >= 10;
    this.log.log(`respuesta de la consulta ${c.id} retenida (${porque}): nota en el hilo${alArea ? ' y WhatsApp al área' : ''}`);
    return { contestado: false, porque, motivo: `respuesta guardada como nota; ${porque}${alArea ? ': se le avisó al área' : ''}` };
  }

  // Sólo pendientes creados con el circuito nuevo. No vuelve a enviar el backlog
  // histórico: pudo haberse atendido manualmente y requiere conciliación.
  @Cron('10 */5 * * * *')
  async seguirConsultasPendientes() {
    // MULTILÍNEA (6/10/2026): antes, con el bot de 'pedidos' apagado no se
    // entregaba ninguna consulta. Ahora cuenta el interruptor de la línea de
    // cada consulta (una línea apagada no frena a la otra).
    const principal = await this.lineas.principal();
    const cfgPorLinea = new Map<string, any>();
    const cfgDe = async (l?: string | null) => {
      const k = l || principal;
      if (!cfgPorLinea.has(k)) cfgPorLinea.set(k, await this.lineas.config(k));
      return cfgPorLinea.get(k);
    };
    const cfg = await cfgDe(principal);
    const otrasPrendidas = (await this.lineas.activas('pedidos')).some((f) => f.linea !== principal && f.bot_activo !== false);
    if (!cfg?.bot_activo && !otrasPrendidas) return;
    const pendientesTodas = await this.pendientesPaginados('bot_consultas_internas','respondido_en');
    // de una persona bloqueada en RESPONDE no sale nada (16/11/2026): ni la
    // respuesta del área, ni el recordatorio, ni el pase a una persona
    const bloqueados = await this.bloqueadosEnResponde();
    const deBloqueados = new Set<string>();
    if (bloqueados?.size) {
      for (const t of new Set(pendientesTodas.map((x: any) => String(x.telefono_cliente ?? '')))) {
        if (await this.telefonoBloqueado(t, bloqueados)) deBloqueados.add(t);
      }
    }
    const todos = deBloqueados.size ? pendientesTodas.filter((x: any) => !deBloqueados.has(String(x.telefono_cliente ?? ''))) : pendientesTodas;
    const porEntregar = (x: any) => x.respuesta_admin && !x.envio_iniciado_en && Number(x.intentos ?? 0) < 3;
    // Solo las que tienen algo por hacer: con 50 consultas viejas sin cerrar, el
    // slice dejaba afuera a las nuevas (sin recordatorio ni reintento de entrega).
    for (const c of todos.filter(x => x.gestion_version === 2 && x.enviado_a !== 'banco-de-pruebas' && (porEntregar(x) || !x.aviso_recordatorio_en)).reverse().slice(0,50)) {
      const cfgC = await cfgDe(c.linea);
      if (!cfgC?.bot_activo) continue;
      if (porEntregar(c) && (!c.proximo_intento_en || Date.parse(c.proximo_intento_en) <= Date.now())) {
        // una respuesta que nunca se intentó mandar (quedó retenida por una pausa,
        // antes del 6/10/2026) y tiene más de un día no sale sola: va como nota y aviso al área
        const vieja = !c.proximo_intento_en && !c.ultimo_error && Date.now() - Date.parse(c.creado_en) > 24 * 3600_000;
        const entrega = vieja
          ? await this.retenerRespuestaDeConsulta(c, String(c.respuesta_admin), c.enviado_a ?? cfgC.derivar_pagos_a, 'pasó más de un día y la respuesta no se había mandado').catch(e=>{ this.log.warn(e.message); return null; })
          : await this.llevarRespuestaDeConsulta(c,c.respuesta_admin,c.enviado_a ?? cfgC.derivar_pagos_a,true).catch(e=>{ this.log.warn(e.message); return null; });
        if (entrega?.contestado || vieja) continue;
      }
      // Un solo recordatorio por consulta, a los 20 min: después queda en la
      // campanita hasta que la respondan o alguien toque "Listo". Antes salía uno
      // nuevo cada 6 h para siempre (hasta 39 por consulta) y tapaba todo lo demás.
      // Se toma con un update condicional: si corren dos procesos, avisa uno.
      if (c.aviso_recordatorio_en || Date.now()-Date.parse(c.creado_en)<20*60_000) continue;
      const { data: tomada } = await this.db.from('bot_consultas_internas').update({aviso_recordatorio_en:new Date().toISOString()}).eq('id',c.id).is('aviso_recordatorio_en',null).select('id');
      if (!tomada?.length) continue;
      // si alguien ya cerró el aviso de esta consulta, el recordatorio no sale
      // (28/10/2026: tocaban "Listo" y a los 20 min "volvía")
      const { data: cerrado } = await this.db.from('alertas_internas').select('id').eq('tipo','consulta').filter('referencia->>consulta_id','eq',String(c.id)).not('leida_en','is',null).limit(1).maybeSingle();
      if (cerrado) continue;
      // con la línea, como el aviso original (6/10/2026: el recordatorio no la llevaba)
      const { error } = await this.insertarAlerta({ tipo:'consulta', titulo:'Consulta pendiente de atención', detalle:String(c.consulta).slice(0,500), referencia:{consulta_id:c.id,telefono:c.telefono_cliente,area:c.area,recordatorio:true,linea:c.linea ?? principal} });
      if (error) await this.db.from('bot_consultas_internas').update({aviso_recordatorio_en:null}).eq('id',c.id);
    }
    // (21/11/2026) La consulta sin respuesta ya NO pasa sola a una persona ni apaga el bot: suena
    // en la caja hasta que alguien la contesta (ver consultasParaLaCaja). Antes, a los 30 min de
    // horario, al cliente le llegaba «Te paso con una persona del local», el bot quedaba en pausa y
    // salía un WhatsApp a administración: el pedido de El Casco Viejo se perdió así.
  }

  private async guardarAdjuntoPrivado(ruta: string, media: { base64: string; mime: string }): Promise<string> {
    const bucket = this.db.storage.from('bot-adjuntos');
    const { error } = await bucket.upload(ruta, Buffer.from(media.base64, 'base64'), { contentType: media.mime, upsert: false });
    if (error) { this.log.warn('No se pudo archivar el adjunto privado'); return ''; }
    const { data, error: firma } = await bucket.createSignedUrl(ruta, 3600);
    if (firma) return '';
    return data?.signedUrl ?? '';
  }

  // Acceso del staff autenticado: renueva únicamente rutas del archivo privado.
  async renovarAdjunto(ruta: string) {
    // los contactos nuevos de WhatsApp se guardan como "123…@lid": sin esto el panel
    // no podía renovar sus fotos y audios (Blanquita, 1/10/2026)
    if (!/^whatsapp\/[0-9]+(?:@lid)?\/(?:enviado-)?[0-9]+(?:\.[a-z0-9]{2,4})?$/.test(String(ruta ?? ''))) {
      throw new BadRequestException('Ruta de adjunto inválida');
    }
    const { data, error } = await this.db.storage.from('bot-adjuntos').createSignedUrl(ruta, 3600);
    if (error || !data?.signedUrl) throw new BadRequestException('Adjunto no disponible');
    return { url: data.signedUrl, venceEnSegundos: 3600 };
  }

  private async bajarMediaWaha(p: any, sesion?: string): Promise<{ base64: string; mime: string; nombre: string } | null> {
    // lo que llegó por la API oficial se baja de Meta con su id (4/11/2026)
    if (p?.media?.metaId) {
      const m = await bajarMediaMeta(String(p.media.metaId)).catch((e) => { this.log.warn(`bajada de Meta falló: ${e?.message ?? e}`); return null; });
      if (!m) return null;
      this.log.log(`archivo bajado de Meta: ${m.buf.length} bytes · ${m.mime}`);
      if (m.buf.length > 4.5 * 1024 * 1024) { this.log.warn(`archivo demasiado grande (${m.buf.length} bytes): no va al modelo`); return null; }
      const mime = (String(p.media.mimetype || m.mime)).split(';')[0];
      const ext = mime.split('/')[1]?.replace('mpeg', 'mp3') || 'bin';
      return { base64: m.buf.toString('base64'), mime, nombre: String(p.media.filename ?? `archivo.${ext}`) };
    }
    let url = p?.media?.url ?? p?.mediaUrl ?? p?._data?.media?.url;
    this.log.log(`media url de WAHA: ${String(url ?? '').slice(0, 160)} · mime=${p?.media?.mimetype ?? '?'}`);
    // WAHA arma el enlace con SU hostname (localhost:3000 si no tiene configurada
    // la URL pública). Ese enlace no existe fuera de su contenedor: se reemplaza
    // por la dirección real del servicio, que es la misma que usamos para enviar.
    const wahaUrl = wahaUrlDe(sesion);
    if (url && wahaUrl) {
      try {
        const u = new URL(String(url));
        if (/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(u.hostname)) {
          url = `${wahaUrl}${u.pathname}${u.search}`;
          this.log.log(`media url reescrita a ${String(url).slice(0, 120)}`);
        }
      } catch { /* se usa tal cual */ }
    }
    if (!url) {
      // sin esto no hay forma de saber por qué no llegó el archivo
      this.log.warn(`WAHA no mandó el archivo. media=${JSON.stringify(p?.media ?? null)} · claves del payload: ${Object.keys(p ?? {}).join(',')}`);
      return null;
    }
    try {
      const mimeCrudo = String(p?.media?.mimetype ?? '');
      const esAudioOgg = /audio\/(ogg|oga)|opus/.test(mimeCrudo) || /\.oga?$|\.ogg$/i.test(String(url));
      let buf: Buffer | null = null;
      // ¿Está entero? (ver ogg.ts). Hasta el 2/10/2026 se exigía la marca de
      // fin del OGG, que las notas de WhatsApp NO traen: cada audio esperaba 7 s
      // de reintentos y el log decía "puede estar cortado" aunque estaba entero
      // (231 de 231 medidos). Ahora: mismo tamaño que declaró WhatsApp, o marca
      // de fin, o páginas enteras hasta el último byte y tamaño estable entre
      // dos bajadas. Solo si nada de eso se cumple se reintenta.
      const declarado = audioDeclarado(p);
      const entero = (b: Buffer, anterior: number | null) => {
        if (declarado.bytes && b.length === declarado.bytes) return true;
        const e = estadoOgg(b);
        return e.eos || (e.paginasEnteras && anterior === b.length);
      };
      let anterior: number | null = null;
      let completo = false;
      for (let intento = 1; intento <= 5; intento++) {
        let intentoBuf: Buffer;
        try {
          const r = await fetch(String(url), { headers: { 'X-Api-Key': process.env.WAHA_API_KEY ?? '' }, signal: AbortSignal.timeout(12000) });
          if (!r.ok) {
            if (buf) break; // ya tenemos una versión: se usa esa
            this.log.warn(`no pude bajar el archivo de WAHA (${r.status}): ${String(url).slice(0, 120)}`);
            return null;
          }
          intentoBuf = Buffer.from(await r.arrayBuffer());
        } catch (e) {
          if (buf) break; // un reintento que falla no tira la versión que ya se bajó
          throw e;
        }
        if (!buf || intentoBuf.length >= buf.length) buf = intentoBuf;
        if (!esAudioOgg || entero(intentoBuf, anterior)) { completo = true; break; }
        anterior = intentoBuf.length;
        if (intento === 5) break; // no se espera después del último intento
        // con páginas enteras alcanza una segunda bajada para ver que no creció
        if (!estadoOgg(intentoBuf).paginasEnteras) this.log.warn(`audio todavía a medio escribir en WAHA (${intentoBuf.length} bytes, intento ${intento}): espero y reintento`);
        await new Promise((res) => setTimeout(res, 1500));
      }
      if (!buf) return null;
      if (esAudioOgg) {
        const e = estadoOgg(buf);
        const dur = e.segundos != null ? `${e.segundos.toFixed(1)} s` : '?';
        const dijo = declarado.segundos != null ? ` (WhatsApp dice ${declarado.segundos} s)` : '';
        if (completo) this.log.log(`audio entero: ${buf.length} bytes · ${dur}${dijo}`);
        else this.log.warn(`audio posiblemente cortado tras los reintentos: ${buf.length} bytes${declarado.bytes ? ` de ${declarado.bytes} declarados` : ''} · ${dur}${dijo}`);
      }
      this.log.log(`archivo bajado de WAHA: ${buf.length} bytes · ${p?.media?.mimetype ?? '?'}`);
      if (buf.length > 4.5 * 1024 * 1024) { this.log.warn(`archivo demasiado grande (${buf.length} bytes): no va al modelo`); return null; }
      const mime = String(p?.media?.mimetype ?? 'application/octet-stream').split(';')[0];
      const nombre = String(p?.media?.filename ?? url.split('/').pop() ?? 'archivo');
      return { base64: buf.toString('base64'), mime, nombre };
    } catch (e: any) {
      this.log.warn(`bajada del archivo falló: ${e?.name ?? ''} ${e?.message ?? e}`);
      return null;
    }
  }

  // ---- Entrada desde WAHA ----
  // WAHA le pega directo acá con su formato nativo. El sistema traduce, piensa
  // y despacha la respuesta por el mismo camino. Sin escalas: un salto menos es
  // un lugar menos donde se pierden mensajes.
  // WhatsApp devuelve también lo que sale de este número ("fromMe", con el
  // evento message.any). Si lo mandó el sistema (está en bot_envios) se ignora.
  // Si no, lo tecleó una PERSONA desde el teléfono: el bot se pausa en esa charla
  // para no pisarla y lo escrito queda en el hilo. Vuelve solo al minuto (3/12/2026; antes 30) del
  // último mensaje desde el teléfono (16/10/2026, reanudarPausasVencidas).
  private async mensajePropio(p: any, numeroLinea?: string, lineaDada?: string) {
    // la persona escribió desde el teléfono de ESTA línea: se pausa la charla de
    // esta línea, no la de la otra (6/10/2026)
    const linea = lineaDada ?? (await this.lineas.deEntrada({ numero: numeroLinea })).linea ?? (await this.lineas.principal());
    // Al re-vincular, WhatsApp sincroniza el historial y reenvía mensajes VIEJOS
    // como si salieran ahora: respuestas del bot anteriores al registro de
    // envíos parecerían "una persona tecleando" y pausarían charlas en masa
    // (pasó el 2026-09-08 al volver a vincular). Solo cuenta lo de los últimos
    // 2 minutos, y nunca el chat con uno mismo.
    const ts = Number(p?.timestamp ?? p?._data?.messageTimestamp ?? 0);
    if (ts > 0 && Date.now() / 1000 - ts > 120) return { ignorado: 'fromMe histórico (sincronización)' };
    const id = String(p?.id ?? p?.key?.id ?? p?._data?.key?.id ?? '').trim();
    if (id) {
      // WAHA a veces devuelve el id corto al mandar ("3EB0…") y el eco llega con
      // el largo ("true_549…@c.us_3EB0…"): se buscan las dos formas. Sin esto,
      // cada aviso interno (recuperar clave, devoluciones, reportes) parecía una
      // persona escribiendo y pausaba la charla (16/9/2026).
      const corto = id.includes('_') ? id.split('_').pop()! : id;
      const buscar = () => this.db.from('bot_envios').select('waha_id').in('waha_id', [...new Set([id, corto])]).limit(1);
      let { data: nuestros, error } = await buscar();
      let nuestro = Array.isArray(nuestros) ? nuestros[0] : nuestros;
      // CARRERA (23/9/2026): el eco de WhatsApp puede llegar antes de que se
      // termine de anotar el envío, y un mensaje del bot se tomaba como de una
      // persona y pausaba la charla. Se espera un momento y se vuelve a mirar.
      if (!nuestro && !error) {
        await new Promise((r) => setTimeout(r, 2500));
        ({ data: nuestros, error } = await buscar());
        nuestro = Array.isArray(nuestros) ? nuestros[0] : nuestros;
      }
      if (nuestro) return { ignorado: 'lo mandamos nosotros' };
      // y si el texto es el mismo que el bot acaba de mandar a ese chat, también es nuestro
      const eco = String(p?.body ?? '').trim();
      const reciente = [...this.ultimoEnviado.entries()].find(([, v]) => Date.now() - v.en < 180_000 && eco && v.texto.trim() === eco);
      if (reciente) return { ignorado: 'eco de un mensaje del bot' };
      // ante la duda, NO pausar: pausar de más le calla el bot a un cliente
      if (error) return { ignorado: 'registro de envíos no disponible' };
    }
    // la bienvenida y el fuera de horario de WhatsApp Business no son una persona
    if (esAutomaticoWhatsappBusiness(p?.body ?? p?._data?.message?.conversation)) return { ignorado: 'automático de WhatsApp Business' };
    // NOWEB: lo que se manda desde el teléfono llega con `to` vacío y el chat en
    // `_data.key.remoteJid` (o en `from`, que en un fromMe es la otra persona)
    const chat = String(p?.to ?? p?.chatId ?? p?._data?.key?.remoteJid ?? p?.from ?? '');
    if (!chat || chat.endsWith('@g.us') || chat.includes('status@broadcast')) return { ignorado: 'fromMe sin chat de persona' };
    // MISMA clave que charla(): solo dígitos (un @lid se guarda sin el sufijo).
    // Con '@lid' la pausa iba a una charla distinta de la real y cada persona
    // aparecía dos veces en la bandeja (2026-09-08).
    const identidad = chat.split('@')[0].replace(/\D/g, '');
    if (!identidad) return { ignorado: 'fromMe sin destinatario' };
    this.resolverContactoWaha(identidad, chat.endsWith('@lid'), linea).catch(() => null);
    const propios = [numeroLinea, (await this.lineas.fila(linea))?.numero_e164].map((n) => String(n ?? '').replace(/\D/g, '')).filter(Boolean);
    if (propios.includes(identidad)) return { ignorado: 'chat con uno mismo' };
    // UN TELÉFONO DE LA CASA ESCRIBIÉNDOLE A OTRO (revisión 6/10/2026): lo que
    // alguien teclea desde el teléfono de una línea a la otra no es atender a un
    // cliente. Antes pausaba una «charla» con el número de la otra línea, la
    // pausaba en RESPONDE y la dejaba esperando respuesta para el cron.
    if (await this.remitenteDeLaCasa(identidad, null, false).catch(() => null)) return { ignorado: 'chat con otra línea de la casa' };
    let texto = String(p?.body ?? p?.caption ?? '').trim();
    // FOTO/AUDIO/ARCHIVO mandado desde el teléfono (16/9/2026): antes solo se
    // registraba el texto y en RESPONDE no aparecía nada. Se baja YA (WAHA borra
    // sus archivos enseguida), se guarda en el bucket y viaja como media.
    const tipoMsg = String(p?.type ?? p?._data?.type ?? '').toLowerCase();
    const esMedia = !!p?.hasMedia || !!p?.media || ['ptt', 'audio', 'image', 'video', 'document', 'sticker'].includes(tipoMsg);
    let mediaSaliente: { tipo: 'image' | 'audio' | 'video' | 'document'; url: string } | null = null;
    let epigrafeMedia = ''; // lo que la persona escribió junto a la foto/audio (si escribió algo)
    if (esMedia) {
      const media = await this.bajarMediaWaha(p, await this.lineas.sesion(linea)).catch(() => null);
      const mime = media?.mime ?? String(p?.media?.mimetype ?? '');
      const tipoMedia: 'image' | 'audio' | 'video' | 'document' = /^image\//.test(mime) || tipoMsg === 'image' ? 'image'
        : /^audio\//.test(mime) || ['ptt', 'audio'].includes(tipoMsg) ? 'audio'
        : /^video\//.test(mime) || tipoMsg === 'video' ? 'video' : 'document';
      if (media) {
        try {
          const ext = (media.nombre.match(/\.[a-z0-9]{2,4}$/i)?.[0]) || (tipoMedia === 'image' ? '.jpg' : tipoMedia === 'audio' ? '.ogg' : '');
          const ruta = `whatsapp/${identidad}/enviado-${Date.now()}${ext}`;
          const url = await this.guardarAdjuntoPrivado(ruta, media);
          if (url) mediaSaliente = { tipo: tipoMedia, url };
        } catch { /* sin archivo: igual queda el rótulo */ }
      }
      const rotulo = tipoMedia === 'image' ? '📷 Foto enviada' : tipoMedia === 'audio' ? '🎙️ Audio enviado' : tipoMedia === 'video' ? '🎬 Video enviado' : '📄 Archivo enviado';
      const epigrafe = String(p?.caption ?? p?._data?.caption ?? (/\.[a-z0-9]{2,5}$/i.test(texto) ? '' : texto)).trim();
      epigrafeMedia = epigrafe;
      texto = epigrafe ? `${rotulo}: ${epigrafe}` : rotulo;
      // SU AUDIO SE LEE (Leandro, 4/12/2026: «ella aclara algo porque el bot se equivoca: que el bot
      // pueda leer, interpretar y seguir»). Antes quedaba solo «🎙️ Audio enviado» y ni el bot ni
      // RESPONDE sabían qué había dicho. Se transcribe como los audios de los clientes; si no se
      // puede, queda el rótulo de siempre.
      if (tipoMedia === 'audio' && media) {
        const dicho = await this.transcribirAudio(media.base64, media.mime).catch(() => null);
        if (dicho?.trim()) texto = `🎙️ Audio: ${dicho.trim()}`;
      }
    }
    const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes, bot_activo, derivacion_vence_en').eq('linea', linea).eq('telefono', identidad).maybeSingle();
    const hist: any[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
    // red de seguridad si el id no coincidió: lo que dijo el bot en sus últimos
    // turnos no es de una persona
    const dichoPorElBot = hist.filter((m) => m.role === 'assistant').slice(-5).map((m) => String(m.content ?? '').replace(/^\[acuse-archivo\] /, '').trim());
    // Con una foto/audio se compara SOLO lo que se escribió con ella: el rótulo
    // ("🎙️ Audio enviado") es igual para todos los audios, así que el segundo
    // audio de una persona al mismo cliente coincidía con el primero y se
    // descartaba como si fuera del bot. 2/10/2026: faltaban en RESPONDE 33 de
    // 69 audios del equipo en una semana, y esos tampoco pausaban el bot.
    const paraComparar = esMedia ? epigrafeMedia : texto;
    if (paraComparar && dichoPorElBot.includes(paraComparar)) return { ignorado: 'coincide con lo último del bot' };
    const apagada = estaApagada(conv as any);
    // con un pedido sin confirmar el bot se corre 15 minutos: el pedido lo lleva ella (21/12/2026, pausa.ts)
    const conPedido = !apagada && await this.hayPedidoSinConfirmar(linea, identidad);
    this.log.log(`una persona contestó desde el teléfono a ${identidad}: ${apagada ? 'la charla estaba apagada y sigue apagada' : `el bot queda pausado ${conPedido ? `${MINUTOS_PAUSA_CON_PEDIDO} min (hay un pedido sin confirmar)` : `${minutosPausaTelefono()} min`} (vuelve solo)`}`);
    // Lo que se escribió desde el teléfono va también a RESPONDE: sin esto la
    // charla quedaba con los mensajes del cliente solos y no se entendía nada
    // (16/9/2026: faltaban 8 respuestas en una charla de 23 mensajes). Con el
    // id de WhatsApp, un aviso repetido de WAHA no lo duplica.
    if (texto) {
      const waId = chat.endsWith('@lid') ? `${identidad}@lid` : identidad;
      this.respondeRegistrar(waId, null, '', texto, undefined, mediaSaliente, { waMessageId: id || undefined, humano: true }).catch(() => null);
    }
    await this.db.from('bot_conversaciones').upsert({
      linea, telefono: identidad,
      // de: 'telefono' (21/10/2026): lo escribió una persona, no el bot. El estado de la charla se
      // lo dice al modelo cuando el bot vuelve, y no se manda a la API (paraElModelo)
      // en: cuándo (revisión del 21/10/2026): cuenta como «la lleva una persona» solo unas horas
      mensajes: [...hist, ...(texto ? [{ role: 'assistant', content: texto, de: 'telefono', en: new Date().toISOString() }] : [])].slice(-40),
      actualizado_en: new Date().toISOString(),
      // vuelve solo al minuto del último mensaje desde el teléfono (16/10/2026; 1 min desde el 3/12/2026),
      // salvo que la charla estuviera apagada: escribir no la prende (4/12/2026)
      atendida_por: null, ...pausaAlEscribirUnaPersona(conv as any, MOTIVO_TELEFONO, Date.now(), process.env, conPedido),
    }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
    // si le dice que falta algo de su pedido, queda en el historial del pedido (22/11/2026)
    if (texto) anotarAvisoDelTelefono(this.db, { linea, chat: identidad, texto }).catch(() => null);
    await this.respondePausar(chat.endsWith('@lid') ? `${identidad}@lid` : identidad, null, linea);
    await this.limpiarEspera(linea, identidad); // ya la atendieron: deja de esperar
    return { pausada: true, motivo: 'una persona contestó desde el teléfono' };
  }

  async webhookWaha(evento: any, numeroLinea?: string, origen: 'webhook' | 'barrido' = 'webhook', lineaDada?: string) {
    // mensajes entrantes de personas ('message') y lo que sale de este número ('message.any' con fromMe)
    if (evento?.event !== 'message' && evento?.event !== 'message.any') return { ignorado: 'no es un mensaje' };
    const p = evento.payload ?? {};
    // motor GOWS (1/11/2026): el nombre con el que se presenta la persona viene en Info.PushName
    if (p.notifyName == null && p._data?.Info?.PushName) p.notifyName = p._data.Info.PushName;
    // lo que no hay que atender se descarta antes de buscar la línea (no toca la base)
    if (p.fromMe !== true) {
      if (evento.event === 'message.any') return { ignorado: 'entrante por message.any: lo procesa el evento message' };
      // canales, estados y grupos no son una persona: nada que contestar ni que anotar
      // (16/9/2026 el bot le contestó dos veces a un canal de YouTube)
      if (/@newsletter$|@broadcast$|@g\.us$/.test(String(p.from ?? ''))) return { ignorado: 'canal, estado o grupo' };
    }
    // POR QUÉ LÍNEA ENTRÓ (6/10/2026). WAHA manda en cada evento la sesión
    // (`session`) y el número propio (`me.id`); antes no se leían y todo caía en
    // 'pedidos'. Con dos números, el mensaje de la línea 2 entraba a la charla de
    // la línea 1 y se contestaba por la sesión de la línea 1. Una sesión que no
    // es de ninguna línea no se atiende: nunca se contesta por otro número.
    let linea = lineaDada ?? null;
    if (!linea) {
      const r = await this.lineas.deEntrada({ sesion: evento?.session, me: evento?.me?.id, numero: numeroLinea });
      if (!r.linea) {
        // si lo que falló fue leer lineas_whatsapp, no es una sesión de nadie:
        // sin alerta, y el barrido de cada minuto lo levanta (revisión 6/10/2026)
        if (r.sinDatos) {
          this.log.warn(`WAHA: ${r.por}`);
          return { ignorado: r.por };
        }
        this.log.error(`WAHA: evento de una sesión que no es de ninguna línea (${r.por}): no se atiende`);
        await this.avisarSesionDesconocida(String(evento?.session ?? '')).catch(() => null);
        return { ignorado: r.por };
      }
      linea = r.linea;
    }
    if (p.fromMe === true) return this.mensajePropio(p, numeroLinea, linea);

    // Cada entrante queda anotado ANTES de procesarse y se marca terminado al
    // final. Así un aviso repetido no se contesta dos veces y el barrido de
    // cada minuto (recuperarEntrantesPerdidos) encuentra lo que nunca llegó o
    // quedó a medias por un reinicio. 16/9/2026: un deploy devolvió 502 a n8n
    // y el pedido de una clienta se perdió sin rastro.
    const idEntrante = String(p.id ?? '').trim();
    if (idEntrante) {
      // la línea queda anotada solo si NO es la principal: NULL = la principal
      // (así este alta no depende de que la columna ya exista en la base)
      const deOtraLinea = !(await this.lineas.esPrincipal(linea));
      const alta = await this.db.from('bot_entrantes').insert({
        waha_id: idEntrante, chat: String(p.from ?? ''), origen,
        mensaje_ts: Number(p.timestamp) > 0 ? new Date(Number(p.timestamp) * 1000).toISOString() : null,
        ...(deOtraLinea ? { linea } : {}),
      }).then((r: any) => r, () => null);
      if (alta?.error?.code === '23505' && origen === 'webhook') return { ignorado: 'mensaje ya recibido' };
    }
    try {
      // lo que llega en vivo espera a juntarse con los mensajes que siguen; lo que
      // recupera el barrido se contesta en el momento (ver charlaWhatsapp)
      const r = await this.procesarEntrante(p, numeroLinea, linea, origen === 'webhook');
      if (idEntrante) await this.db.from('bot_entrantes').update({ terminado_en: new Date().toISOString() }).eq('waha_id', idEntrante).then(() => null, () => null);
      return r;
    } catch (e) {
      this.log.error(`entrante ${idEntrante || '?'} falló: ${(e as any)?.message ?? e} (el barrido lo reintenta)`);
      throw e;
    }
  }

  // UNA SESIÓN QUE NO ES DE NINGUNA LÍNEA (6/10/2026): sus mensajes no se
  // contestan (sería desde otro número). Para que no quede en silencio, una
  // alerta en la campanita cada 2 h por sesión: típico de vincular el teléfono
  // nuevo antes de cargar su fila en lineas_whatsapp.
  private sesionesDesconocidas = new Map<string, number>();
  private async avisarSesionDesconocida(sesion: string) {
    const antes = this.sesionesDesconocidas.get(sesion) ?? 0;
    if (Date.now() - antes < 2 * 3600_000) return;
    this.sesionesDesconocidas.set(sesion, Date.now());
    const cfg = await this.lineas.config(await this.lineas.principal());
    await this.insertarAlerta({
      para_usuario: (cfg as any)?.avisar_proveedores_a ?? null,
      tipo: 'whatsapp_caido',
      // qué hay que tocar (lineas_whatsapp.waha_sesion o desvincularla en WAHA) está en la referencia
      titulo: 'Hay un número de WhatsApp conectado que el sistema no reconoce',
      detalle: 'Lo que escriben a ese número NO se contesta.\nAvisale a MetoGroup para que lo conecte.\nMientras tanto, atendé desde ese teléfono.',
      referencia: { sesion, desconocida: true, tecnico: 'cargar la línea en lineas_whatsapp con esta sesión (waha_sesion) o desvincularla en WAHA' },
    });
  }

  // Barrido de seguridad: cada minuto mira las charlas con movimiento reciente
  // en WhatsApp y procesa los entrantes que el sistema no registró, o que
  // quedaron sin terminar (máximo 3 intentos). Nada viejo: solo los últimos 20
  // minutos, y nunca antes del primer registro (para no re-contestar historia).
  private barriendo = false;
  private registroDesde: number | null = null;
  @Cron('30 * * * * *')
  async recuperarEntrantesPerdidos() {
    const key = process.env.WAHA_API_KEY;
    if (!key || this.barriendo) return;
    this.barriendo = true;
    try {
      if (this.registroDesde == null) {
        const { data } = await this.db.from('bot_entrantes').select('recibido_en').order('recibido_en', { ascending: true }).limit(1).maybeSingle();
        if (!data) return;
        this.registroDesde = new Date((data as any).recibido_en).getTime();
      }
      // MULTILÍNEA (6/10/2026): se barre CADA línea con su sesión, y lo que se
      // recupera se procesa (y se contesta) por esa línea. Antes había una sola
      // sesión ('odb' por defecto acá, 'default' para mandar).
      const ahora = Date.now();
      const desde = Math.max(this.registroDesde, ahora - 20 * 60_000);
      for (const l of await this.lineasParaBarrer()) {
        try {
          await this.barrerLinea(key, l, desde, ahora);
        } catch (e: any) {
          this.log.warn(`barrido de entrantes (${l.linea}): ${e?.message ?? e}`);
        }
      }
    } catch (e: any) {
      this.log.warn(`barrido de entrantes: ${e?.message ?? e}`);
    } finally {
      this.barriendo = false;
    }
  }

  /** Las líneas que barre el barrido de entrantes perdidos: cada sesión una vez, con su número. */
  private async lineasParaBarrer(): Promise<{ linea: string; sesion: string; numero: string }[]> {
    const principal = await this.lineas.principal();
    const filaP = await this.lineas.fila(principal);
    const lista = [{ linea: principal, sesion: sesionPrincipal(), numero: process.env.WAHA_NUMERO_LINEA || String(filaP?.numero_e164 ?? '') || '5491122812200' }];
    for (const f of await this.lineas.activas()) {
      const ses = String(f.waha_sesion ?? '').trim();
      if (!ses || lista.some((x) => x.sesion === ses || x.linea === f.linea)) continue;
      lista.push({ linea: f.linea, sesion: ses, numero: String(f.numero_e164 ?? '') });
    }
    return lista;
  }

  private async barrerLinea(key: string, l: { linea: string; sesion: string; numero: string }, desde: number, ahora: number) {
    const waha = wahaUrlDe(l.sesion);
    if (!waha) return;
    const base = `${waha}/api/${encodeURIComponent(l.sesion)}`;
    const pedir = async (ruta: string) => {
      const r = await fetch(`${base}${ruta}`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(15000) });
      return r.ok ? r.json() : [];
    };
    const chats = ((await pedir('/chats?limit=30&sortBy=conversationTimestamp&sortOrder=desc')) as any[])
      .filter((c) => Number(c.conversationTimestamp) * 1000 >= desde)
      .map((c) => String(c.id ?? ''))
      .filter((id) => id && !/@g\.us$|@newsletter$|^status@broadcast$/.test(id));
    for (const chat of chats) {
      const lista = async (media: boolean) => ((await pedir(`/chats/${encodeURIComponent(chat)}/messages?limit=12&downloadMedia=${media}`)) as any[]) ?? [];
      let msgs = (await lista(false)).filter((m) => !m.fromMe && m.id && Number(m.timestamp) * 1000 >= desde && Number(m.timestamp) * 1000 <= ahora - 90_000);
      if (!msgs.length) continue;
      const { data: vistos } = await this.db.from('bot_entrantes').select('waha_id, terminado_en, intentos, recibido_en').in('waha_id', msgs.map((m) => String(m.id)));
      const porId = new Map(((vistos ?? []) as any[]).map((v) => [v.waha_id, v]));
      const pendientes = msgs.filter((m) => {
        const v = porId.get(String(m.id));
        return !v || (!v.terminado_en && v.intentos < 3 && ahora - new Date(v.recibido_en).getTime() > 6 * 60_000);
      });
      if (!pendientes.length) continue;
      if (pendientes.some((m) => m.hasMedia)) {
        const conMedia = new Map((await lista(true)).map((m) => [String(m.id), m]));
        msgs = pendientes.map((m) => conMedia.get(String(m.id)) ?? m);
      } else msgs = pendientes;
      msgs.sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
      for (const m of msgs) {
        const v = porId.get(String(m.id));
        this.log.warn(`barrido: entrante ${v ? 'sin terminar' : 'PERDIDO'} de ${chat} (${String(m.body ?? '').slice(0, 40)}): lo proceso ahora`);
        try {
          if (v) {
            await this.db.from('bot_entrantes').update({ intentos: v.intentos + 1, origen: 'barrido' }).eq('waha_id', String(m.id));
            await this.procesarEntrante(m, l.numero, l.linea);
            await this.db.from('bot_entrantes').update({ terminado_en: new Date().toISOString() }).eq('waha_id', String(m.id));
          } else {
            await this.webhookWaha({ event: 'message', payload: m }, l.numero, 'barrido', l.linea);
          }
        } catch (e: any) { this.log.warn(`barrido: no pude procesar ${m.id}: ${e?.message ?? e}`); }
      }
    }
  }

  /**
   * Un mensaje de la casa que entró por una línea (revisión 6/10/2026). El de un
   * área queda en la charla de esa línea, como cualquier mensaje del equipo
   * (callar('número del equipo') en charla()), para que se vea en el panel; el
   * de otra línea de la casa no abre charla: es un chat entre dos teléfonos de
   * la sucursal, no una charla del bot. Ninguno va a RESPONDE.
   */
  private async anotarDeLaCasa(linea: string, telefono: string, p: any, motivo: string) {
    const archivo = !!p?.hasMedia || !!p?.media;
    const texto = String(p?.body ?? p?.caption ?? '').trim();
    this.log.log(`silencio (${motivo}) para ${linea}/${telefono}: "${texto.slice(0, 60)}"`);
    if (motivo === 'otra línea de la casa') return { contestado: false, silencio: true, motivo };
    const contenido = archivo ? `[mandó un archivo]${texto ? ` ${texto}` : ''}` : texto || '[mensaje sin texto]';
    const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes').eq('linea', linea).eq('telefono', telefono).maybeSingle();
    const hist: any[] = Array.isArray((conv as any)?.mensajes) ? (conv as any).mensajes : [];
    await this.db.from('bot_conversaciones').upsert({
      linea, telefono,
      mensajes: [...hist, { role: 'user', content: contenido }].slice(-MAX_HISTORIAL),
      actualizado_en: new Date().toISOString(),
    }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
    return { contestado: false, silencio: true, motivo };
  }

  // RÁFAGAS (8/10/2026, Leandro: «tiene que esperar entre un minuto, un minuto
  // y medio antes de contestar de último»). Los Talas Lote 15 mandó 5 mensajes
  // en 14 s y la cola por conversación contestó cada uno: 5 respuestas que
  // repetían el pedido y volvían a pedir el nombre, y al cliente le parecía que
  // el bot le escribía sin que él contestara. Ahora cada mensaje que entra por
  // WhatsApp espera 60 s de silencio desde el último de ese chat, sin pasar 3
  // minutos desde el primero, y charla() corre UNA vez con los textos juntos
  // (espera-rafaga.ts). La respuesta sale recién a los 75 s de su último
  // mensaje (esperarLaDemora, 11/12/2026). Los anteriores de la ráfaga
  // devuelven respuesta null (quedan en el panel como mensajes del cliente) y el
  // último lleva la respuesta. charla() no cambia: el simulador, /bot/charla y el
  // banco siguen contestando al instante, y el barrido (agrupar = false) también.
  // Si el servidor se reinicia en la espera, ningún mensaje quedó terminado y el
  // barrido los retoma a los 6 minutos.
  private charlaWhatsapp(dto: MensajeDeRafaga, agrupar: boolean): Promise<any> {
    const { esperaMs, topeMs } = esperaDeRafaga();
    if (!agrupar || esperaMs <= 0) return this.charla(dto);
    const clave = `${dto.linea ?? ''}:${String(dto.telefono ?? '').replace(/\D/g, '')}`;
    let r = this.rafagas.get(clave);
    if (r && cierraLaRafaga(r.pendientes, dto)) {
      this.soltarRafaga(clave);
      r = undefined;
    }
    if (!r) {
      r = { pendientes: [], esperan: [], primero: Date.now(), timer: null };
      this.rafagas.set(clave, r);
    }
    const rafaga = r;
    rafaga.pendientes.push(dto);
    const promesa = new Promise<any>((ok, mal) => rafaga.esperan.push({ ok, mal }));
    if (rafaga.timer) clearTimeout(rafaga.timer);
    rafaga.timer = setTimeout(() => this.soltarRafaga(clave), msHastaContestar(rafaga.primero, Date.now(), esperaMs, topeMs));
    return promesa;
  }

  private soltarRafaga(clave: string) {
    const r = this.rafagas.get(clave);
    if (!r) return;
    this.rafagas.delete(clave);
    if (r.timer) clearTimeout(r.timer);
    const ultimo = r.esperan.length - 1;
    const juntado = { respuesta: null, silencio: true, agrupado: true, motivo: 'contestado junto con el mensaje siguiente' };
    if (r.pendientes.length > 1) this.log.log(`ráfaga de ${r.pendientes.length} mensajes de ${clave}: una sola respuesta`);
    let dto: MensajeDeRafaga;
    try {
      dto = juntarRafaga(r.pendientes);
    } catch (e) {
      r.esperan.forEach((x) => x.mal(e));
      return;
    }
    this.charla(dto).then(
      (res) => r.esperan.forEach((x, i) => x.ok(i === ultimo ? res : juntado)),
      (err) => r.esperan.forEach((x, i) => (i === ultimo ? x.mal(err) : x.ok(juntado))),
    );
  }

  // LA DEMORA (Leandro, 11/12/2026: «que demore 75 segundos»). La hora del último
  // mensaje del cliente sale de WhatsApp (su timestamp), no de cuándo llegó acá.
  private anotarMensajeDelCliente(clave: string, p: any) {
    const ts = Number(p?.timestamp ?? p?._data?.messageTimestamp) * 1000;
    const en = Number.isFinite(ts) && ts > 0 ? Math.min(ts, Date.now()) : Date.now();
    if (en > (this.ultimoDelCliente.get(clave) ?? 0)) this.ultimoDelCliente.set(clave, en);
    if (this.ultimoDelCliente.size > 5000) {
      for (const [k, v] of this.ultimoDelCliente) if (Date.now() - v > 10 * 60_000) this.ultimoDelCliente.delete(k);
    }
  }

  // Ninguna respuesta del bot a un cliente sale antes de `demoraMs` (75 s) desde su
  // último mensaje: si la armó antes, la guarda; si el cliente escribe mientras
  // tanto, vuelve a contar. Como mucho 90 s de guardia, para que el barrido (que
  // retoma a los 6 minutos lo que no terminó) no conteste dos veces.
  private async esperarLaDemora(telefono: string, demoraMs = esperaDeRafaga().demoraMs) {
    const clave = String(telefono ?? '').replace(/\D/g, '');
    const desde = Date.now();
    for (;;) {
      const falta = msHastaPoderMandar(this.ultimoDelCliente?.get(clave), Date.now(), demoraMs);
      const queda = 90_000 - (Date.now() - desde);
      if (falta <= 0 || queda <= 0) return;
      await new Promise((ok) => setTimeout(ok, Math.min(falta, queda)));
    }
  }

  private async procesarEntrante(p: any, numeroLinea?: string, lineaDada?: string, agrupar = false) {
    // LA LÍNEA DEL MENSAJE (6/10/2026): todo lo de acá (la charla, la pausa, la
    // espera, las notas, la respuesta) es de la línea por la que entró, y la
    // respuesta sale por esa misma sesión de WhatsApp.
    const linea = lineaDada ?? (await this.lineas.deEntrada({ numero: numeroLinea })).linea ?? (await this.lineas.principal());

    const desde = String(p.from ?? '');
    if (!desde) return { ignorado: 'sin remitente' };
    // (los grupos ya no se filtran acá por tercera vez, 10/10/2026: los descartan el
    // webhook, antes de anotar el entrante, y el barrido, antes de leer el chat)

    // OJO con @lid: es el id de privacidad de WhatsApp cuando el contacto oculta
    // su número. NO es un teléfono marcable y hay que devolverlo TAL CUAL al
    // responder — armar "digitos@c.us" con un lid hace que el mensaje no llegue.
    const esLid = desde.endsWith('@lid');
    const identidad = esLid ? desde : desde.split('@')[0].replace(/\D/g, '');
    if (!identidad) return { ignorado: 'remitente ilegible' };
    // La charla SIEMPRE se guarda con la clave en dígitos: charla() normaliza
    // así, y usar el "@lid" crudo abría una conversación fantasma donde el
    // chequeo de silencio no veía nada y el bot le hablaba encima a la persona
    // que estaba atendiendo (19/9/2026).
    const clave = identidad.replace(/\D/g, '');
    // lo que llega en vivo marca desde cuándo cuentan los 75 s (lo del barrido ya es viejo)
    if (agrupar) this.anotarMensajeDelCliente(clave, p);

    // Si la carga trae el teléfono marcable, se guarda pegado al @lid. Es lo
    // único que después permite reconocer a la gente de la casa, porque el @lid
    // por sí solo no dice nada. Se hace una vez por contacto y no frena nada.
    const real = this.telefonoDeLaCarga(p);
    // La clave es la misma que usa el resto del sistema: charla() le saca todo
    // lo que no sea dígito, así que el contacto se guarda igual o no se
    // encuentra nunca.
    const claveContacto = identidad.replace(/\D/g, '');
    // número real y nombre de agenda vía WAHA (con memoria: no pega por cada mensaje)
    this.resolverContactoWaha(claveContacto, esLid, linea).catch(() => null);
    if (real && esLid && claveContacto) {
      const { data: yaEsta } = await this.db
        .from('bot_contactos').select('telefono_real').eq('telefono', claveContacto).maybeSingle();
      if ((yaEsta as any)?.telefono_real !== real.numero) {
        this.log.log(`teléfono real aprendido para ${claveContacto} desde ${real.campo}`);
        await this.db.from('bot_contactos').upsert(
          { telefono: claveContacto, telefono_real: real.numero, actualizado_en: new Date().toISOString() },
          { onConflict: 'telefono' },
        ).then(() => null, () => null);
      }
    } else if (esLid) {
      // Sin el número no se puede reconocer a nadie: queda constancia de qué
      // trae el mensaje, para no diagnosticar a ciegas la próxima vez.
      this.log.log(`@lid sin teléfono en la carga · _data=${Object.keys(p?._data ?? {}).join(',')} · key=${Object.keys(p?._data?.key ?? {}).join(',')}`);
    }

    // ¿Es ADMINISTRACIÓN contestando un aviso de pago? El circuito lo cierra
    // el bot (regla del dueño, 2026-09-01): administración dice "recibido" en
    // su chat y el bot le confirma al cliente. Todo pasa por el bot.
    // SOLO POR LA LÍNEA PRINCIPAL (revisión 6/10/2026): los avisos a
    // administración, reparto y compras salen por la principal y se citan en ESE
    // chat. Con una sola línea era el único chat del equipo con el bot; ahora la
    // otra línea es «otro lado de la sucursal» y el equipo le puede escribir por
    // cualquier cosa. Si un «sí, ya lo tengo listo» de administración a la otra
    // línea se tomaba como respuesta, al cliente del único pago pendiente le
    // llegaba «recibimos tu pago»; con una sola consulta abierta, el texto le
    // llegaba al cliente como respuesta del área; y con varias, a administración
    // le contestaba la general «Respondé CITANDO el aviso…» y su mensaje se perdía.
    const esLaPrincipal = await this.lineas.esPrincipal(linea);
    if (esLaPrincipal) {
      const rAdmin = await this.respuestaDeAdministracion(identidad, p).catch((e) => {
        this.log.warn(`respuesta de administración: ${e?.message ?? e}`);
        return null;
      });
      if (rAdmin) return rAdmin;
    }

    // DE LA CASA (revisión 6/10/2026): otra línea de la casa (en cualquier
    // línea) o un área escribiéndole a una línea que no es la principal. No se
    // contesta, no se reenvía a nadie y no abre consulta, ni con un archivo
    // (antes de abrirlo: un audio se acusaba y se derivaba). Va antes de todo
    // lo demás, como la respuesta de administración en la principal.
    const deLaCasa = await this.remitenteDeLaCasa(clave, real?.numero, !esLaPrincipal).catch(() => null);
    if (deLaCasa) return this.anotarDeLaCasa(linea, clave, p, deLaCasa);

    // BLOQUEADO PARA SIEMPRE (Leandro, 16/11/2026): se bloquea desde la app de
    // RESPONDE (menú de la conversación). No se contesta, no queda esperando
    // respuesta, no abre consulta, no avisa a nadie y no se copia a RESPONDE: el
    // mensaje solo queda en bot_entrantes. Antes el bloqueado se trataba como
    // «atiende una persona» y cada mensaje terminaba en un aviso a administración.
    if (await this.respondeBloqueado(esLid ? desde : identidad)) {
      this.log.log(`bloqueado en RESPONDE: ${clave} escribió y no se atiende`);
      return { contestado: false, motivo: 'bloqueado en RESPONDE' };
    }

    // UN PROVEEDOR CONTESTANDO LA FECHA DE ENTREGA DE UN PEDIDO (23/10/2026).
    // Va antes que la charla: si quien escribe es un proveedor con una nota de
    // pedido esperando la fecha, el mensaje lo lee el circuito de compras (anota
    // la fecha, le contesta y avisa a administración). Si no es el caso o el
    // mensaje no habla del pedido, sigue su camino de siempre.
    const cuerpoProv = String(p.body ?? '').trim();
    const tipoProv = String(p.type ?? p._data?.type ?? '').toLowerCase();
    const conMediaProv = !!p.hasMedia || !!p.media || ['ptt', 'audio', 'image', 'video', 'document', 'sticker'].includes(tipoProv);
    if (cuerpoProv && !conMediaProv && this.pedidosProveedor) {
      const rProv = await this.respuestaDeProveedor(clave, real?.numero ?? null, esLid, linea, cuerpoProv)
        .catch((e) => { this.log.warn(`respuesta de proveedor: ${e?.message ?? e}`); return null; });
      if (rProv) return rProv;
    }

    // UN CLIENTE CONTESTANDO UN CAMBIO DE SU PEDIDO (Leandro y Jaqui, 20/11/2026).
    // Quien armó le ofreció un parecido («Manteca 200 g no hay. En su lugar va
    // Manteca 100 g ×2. ¿Te sirve? Respondé SÍ o NO»): el sí o el no lo toma el
    // circuito del armado (cambia el pedido y manda la pregunta siguiente), no
    // la charla. Si contesta otra cosa (pregunta algo), sigue su camino y quien
    // arma lo ve en su pantalla. Va antes de la pausa de RESPONDE: aunque una
    // persona atienda la charla, la respuesta al cambio cuenta.
    if (cuerpoProv && !conMediaProv && this.reemplazos) {
      const rCambio = await this.respuestaDeReemplazo(clave, real?.numero ?? null, esLid, linea, cuerpoProv, p.timestamp ?? p._data?.messageTimestamp)
        .catch((e) => { this.log.warn(`respuesta a un cambio del pedido: ${e?.message ?? e}`); return null; });
      if (rCambio && 'respondido' in rCambio) return { contestado: true, motivo: 'respuesta a un cambio del pedido', ...rCambio };
    }

    let texto = String(p.body ?? '').trim();
    const tipo = String(p.type ?? p._data?.type ?? '').toLowerCase();
    // Una línea por mensaje entrante: es lo único que permite arreglar el tema de
    // los adjuntos con datos y no a ciegas.
    this.log.log(
      `waha entrante · type=${tipo || '?'} · hasMedia=${p.hasMedia ?? '?'} · media=${p.media ? Object.keys(p.media).join('/') : 'no'} · body=${JSON.stringify(texto.slice(0, 60))} · claves=${Object.keys(p).join(',')}`,
    );
    // Un adjunto es un adjunto AUNQUE traiga texto: WhatsApp manda el nombre del
    // archivo (o el epígrafe de la foto) en el cuerpo, y con la condición vieja
    // (!texto) el mensaje se trataba como si el cliente hubiera escrito "lista.pdf".
    const esMedia = !!p.hasMedia || !!p.media || ['ptt', 'audio', 'image', 'video', 'document', 'sticker'].includes(tipo);
    // lo que el cliente escribió junto al archivo (si el body es el nombre del archivo, no cuenta)
    const epigrafe = String(p.caption ?? p._data?.caption ?? (esMedia && !/\.[a-z0-9]{2,5}$/i.test(texto) ? texto : '')).trim();
    if (esMedia) {
      const waIdM = esLid ? desde : identidad;
      const media = await this.bajarMediaWaha(p, await this.lineas.sesion(linea));
      const esImagen = /^image\//.test(media?.mime ?? '') || tipo === 'image';
      const esAudio = ['ptt', 'audio'].includes(tipo) || /^audio\//.test(media?.mime ?? '');

      // Todo lo que manda el cliente se guarda y viaja al monitor con su enlace:
      // "[el cliente mandó un archivo]" a secas no le sirve a nadie.
      let enlacePublico = '';
      if (media) {
        try {
          const ext = (media.nombre.match(/\.[a-z0-9]{2,4}$/i)?.[0]) || (esImagen ? '.jpg' : esAudio ? '.ogg' : '');
          const ruta = `whatsapp/${identidad}/${Date.now()}${ext}`;
          enlacePublico = await this.guardarAdjuntoPrivado(ruta, media);
        } catch { /* sin enlace: el mensaje igual llega */ }
      }
      // el texto va limpio; el archivo viaja aparte como media (tipo + url)
      const etiqueta = (queEsTexto: string) => queEsTexto;
      const tipoMedia: 'image' | 'audio' | 'video' | 'document' = esImagen ? 'image' : esAudio ? 'audio' : tipo === 'video' || /^video\//.test(media?.mime ?? '') ? 'video' : 'document';
      const mediaReg = enlacePublico ? { tipo: tipoMedia, url: enlacePublico } : null;

      // FOTO o PDF: el bot lo mira/lee y contesta sobre lo que dice.
      const esPdf = (media?.mime === 'application/pdf' || /\.pdf$/i.test(media?.nombre ?? '')) && (media?.base64.length ?? Infinity) < 20_000_000;
      if ((esImagen || esPdf) && media) {
        const rotulo = esImagen ? '📷 Foto del cliente' : '📄 PDF del cliente';
        if (await this.respondeBloqueado(waIdM).catch(() => false)) {
          await this.respondeRegistrar(waIdM, p._data?.notifyName ?? p.notifyName ?? null, etiqueta(rotulo), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
          await this.anotarEsperaEnPausa(linea, clave, etiqueta(`${rotulo}${epigrafe ? `: ${epigrafe}` : ''}`), enlacePublico || undefined, 'Bloqueada en RESPONDE');
          return { contestado: false, motivo: 'bloqueada en RESPONDE' };
        }
        const r: any = await this.charlaWhatsapp({
          linea, telefono: clave,
          mensaje: epigrafe,
          archivoBase64: media.base64, mimeType: esPdf && !esImagen ? 'application/pdf' : media.mime,
          archivoUrl: enlacePublico || undefined,
          mensajeId: p.id ? String(p.id) : undefined,
        }, agrupar);
        if (!r?.respuesta) {
          await this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(rotulo), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
          return { contestado: false, motivo: 'sin respuesta' };
        }
        await this.simularEscritura(desde, r.respuesta, linea);
        const env = await this.enviarConTarjeta(desde, identidad, r, linea);
        this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(`${rotulo}${epigrafe ? `: ${epigrafe}` : ''}`), r.respuesta, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
        return { contestado: env.enviado, motivo: esImagen ? 'foto mirada por el bot' : 'pdf leído por el bot' };
      }

      // VIDEO: WhatsApp casi siempre manda la vista previa (el primer cuadro).
      // Con eso el bot puede responder de qué se trata; si no la trae, sigue el
      // camino de siempre (lo abre una persona). Jamás "no puedo ver videos".
      const esVideo = tipo === 'video' || /^video\//.test(media?.mime ?? '');
      if (esVideo) {
        const miniatura = [p._data?.jpegThumbnail, p._data?.message?.videoMessage?.jpegThumbnail, p.media?.preview]
          .find((x: any) => typeof x === 'string' && x.length > 100);
        if (miniatura && !(await this.respondeBloqueado(waIdM).catch(() => false))) {
          const r: any = await this.charlaWhatsapp({
            linea, telefono: clave,
            mensaje: epigrafe,
            archivoBase64: miniatura, mimeType: 'image/jpeg', vistaPreviaDeVideo: true,
            archivoUrl: enlacePublico || undefined,
            mensajeId: p.id ? String(p.id) : undefined,
          }, agrupar).catch(() => null);
          if (r?.respuesta) {
            await this.simularEscritura(desde, r.respuesta, linea);
            const env = await this.enviarConTarjeta(desde, identidad, r, linea);
            this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(`🎬 Video del cliente${epigrafe ? `: ${epigrafe}` : ''}`), r.respuesta, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
            return { contestado: env.enviado, motivo: 'video interpretado por su vista previa' };
          }
          // EL BOT LO ENTENDIÓ Y NO TENÍA NADA QUE DECIR (6/10/2026, revisión): la
          // consulta silenciosa (o cualquier silencio decidido en charla) termina
          // acá, como con las fotos y los PDF. Antes seguía al camino del archivo
          // que el bot no abre: acuse, nota «Mensaje de voz…» y la charla pausada,
          // y la respuesta de administración quedaba guardada sin llegarle.
          if (r?.silencio) {
            await this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(`🎬 Video del cliente${epigrafe ? `: ${epigrafe}` : ''}`), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
            return { contestado: false, motivo: `video: ${r.motivo ?? 'sin respuesta'}` };
          }
        }
      }

      // AUDIO: si hay transcripción configurada, se escucha y se atiende como
      // cualquier mensaje. El cliente ni se entera de que era un audio.
      if (esAudio && media) {
        const dicho = await this.transcribirAudio(media.base64, media.mime);
        if (dicho) {
          this.log.log(`audio transcripto de ${identidad}: "${dicho.slice(0, 80)}"`);
          // también por audio se contesta un cambio del pedido («sí, dale»)
          const rCambio = await this.respuestaDeReemplazo(clave, real?.numero ?? null, esLid, linea, dicho, p.timestamp ?? p._data?.messageTimestamp).catch(() => null);
          if (rCambio && 'respondido' in rCambio) return { contestado: true, motivo: 'respuesta a un cambio del pedido (audio)', ...rCambio };
          if (await this.respondeBloqueado(waIdM).catch(() => false)) {
            await this.respondeRegistrar(waIdM, p._data?.notifyName ?? p.notifyName ?? null, etiqueta(`🎙️ ${dicho}`), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
            await this.anotarEsperaEnPausa(linea, clave, `🎙️ ${dicho}`, undefined, 'Bloqueada en RESPONDE');
            return { contestado: false, motivo: 'bloqueada en RESPONDE' };
          }
          const r: any = await this.charlaWhatsapp({ linea, telefono: clave, mensaje: dicho, mensajeId: p.id ? String(p.id) : undefined, deAudio: true }, agrupar);
          if (!r?.respuesta) {
            await this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(`🎙️ ${dicho}`), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
            return { contestado: false, motivo: r?.derivada ? 'derivada a una persona' : 'sin respuesta' };
          }
          await this.simularEscritura(desde, r.respuesta, linea);
          const env = await this.enviarConTarjeta(desde, identidad, r, linea);
          this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(`🎙️ ${dicho}`), r.respuesta, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
          return { contestado: env.enviado, motivo: 'audio escuchado y contestado' };
        }
      }

      // AUDIO sin transcripción, o cualquier otro archivo: el bot no lo abre,
      // pero UNA PERSONA SÍ. Se guarda
      // el archivo, se deja el enlace en la nota del equipo y se deriva, para
      // que alguien lo abra y responda. Al cliente no se le dice "no puedo".
      const queEs = esAudio ? 'un audio' : tipo === 'video' ? 'un video' : 'un archivo';
      const enlace = enlacePublico;
      // ¿Hay que callar? (línea apagada, o una persona atiende esta charla). Se
      // guarda el archivo en el hilo con su enlace —para leerlo al retomar— y
      // no se manda acuse ni se toca la pausa de la persona.
      {
        const lineaCfg = await this.lineas.config(linea);
        const { data: convPrev } = await this.db.from('bot_conversaciones').select('mensajes, bot_activo, atendida_por, derivada_motivo').eq('linea', linea).eq('telefono', clave).maybeSingle();
        const silencio = motivoDeSilencio(lineaCfg as any, convPrev as any, /^54911000000\d{1,3}$/.test(identidad));
        if (silencio) {
          const hist: any[] = Array.isArray((convPrev as any)?.mensajes) ? (convPrev as any).mensajes : [];
          await this.db.from('bot_conversaciones').upsert({
            linea, telefono: clave,
            mensajes: [...hist, { role: 'user', content: `[el cliente mandó ${queEs}]${enlace ? ` [adjunto sin leer: ${enlace}]` : ''}` }].slice(-40),
            actualizado_en: new Date().toISOString(),
            esperando_desde: (convPrev as any)?.esperando_desde ?? new Date().toISOString(),
            esperando_texto: `${esAudio ? '🎙️' : tipo === 'video' ? '🎬' : '📄'} El cliente mandó ${queEs} y nadie lo abrió`,
          }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
          await this.respondeRegistrar(waIdM, p._data?.notifyName ?? p.notifyName ?? null, etiqueta(esAudio ? '🎙️ Audio del cliente' : tipo === 'video' ? '🎬 Video del cliente' : `📄 ${media?.nombre || 'Archivo'} del cliente`), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
          this.log.log(`archivo de ${identidad} guardado sin acuse (${silencio})`);
          return { contestado: false, motivo: silencio };
        }
      }
      const icono = esAudio ? '🎙️ Audio del cliente' : tipo === 'video' ? '🎬 Video del cliente' : `📄 ${media?.nombre || 'Archivo'} del cliente`;
      await this.respondeRegistrar(waIdM, p._data?.notifyName ?? p.notifyName ?? null, etiqueta(icono), null, p.id ? String(p.id) : undefined, mediaReg).catch(() => null);
      if (await this.respondeBloqueado(waIdM).catch(() => false)) return { contestado: false, motivo: 'bloqueada en RESPONDE' };

      await this.db.from('bot_notas_equipo').insert({ linea, telefono: clave, nota: `El cliente mandó ${queEs} por WhatsApp. Hay que escucharlo/abrirlo y responderle.${enlace ? ` Archivo: ${enlace}` : ''}` }).then(() => null, () => null);
      const cfg = await this.lineas.config(linea);
      await this.insertarAlerta({ para_usuario: cfg?.avisar_proveedores_a ?? null, tipo: 'derivacion', titulo: `${esAudio ? 'Audio' : tipo === 'video' ? 'Video' : 'Archivo'} de ${await this.nombreDeContacto(clave).catch(() => SIN_NOMBRE)}`, detalle: `Mandó ${queEs}: ${esAudio ? 'escuchalo' : 'abrilo'} y contestale por WhatsApp.`, referencia: { linea, telefono: clave, enlace } }).then(() => null, () => null);

      const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes').eq('linea', linea).eq('telefono', clave).maybeSingle();
      const hist: any[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
      // marca fija en el historial: chequear por palabras fallaba y el cliente
      // recibía el mismo acuse por cada archivo que mandaba
      const MARCA = '[acuse-archivo] ';
      const yaAviso = hist.slice(-8).some((m: any) => m.role === 'assistant' && String(m.content).startsWith(MARCA));
      // CONSULTA SILENCIOSA (6/10/2026): el archivo lo abre una persona (nota,
      // campanita y la charla derivada), pero al cliente no se le anuncia. Antes:
      // «Tomo tu mensaje y doy aviso al sector correspondiente para que lo
      // escuchen». En el historial queda lo que se le dijo de verdad.
      const aviso = esAudio ? TEXTO.AUDIO_SIN_TRANSCRIBIR : TEXTO.ARCHIVO_SIN_ABRIR;
      await this.db.from('bot_conversaciones').upsert({
        linea, telefono: clave,
        mensajes: [...hist, { role: 'user', content: `[el cliente mandó ${queEs}]` }, ...(yaAviso ? [] : [{ role: 'assistant', content: MARCA + aviso }]),
        ].slice(-40),
        actualizado_en: new Date().toISOString(), bot_activo: false,
        derivada_en: new Date().toISOString(), derivada_motivo: `El cliente mandó ${queEs}: hay que escucharlo/abrirlo`, resuelta_en: null,
        // apagada hasta que la tome una persona (4/12/2026): queda esperando en el panel
        atendida_por: null, derivacion_vence_en: null,
      }, { onConflict: 'linea,telefono' }).then(() => null, () => null);
      if (yaAviso) return { contestado: false, motivo: `${queEs}: ya avisado, derivado` };
      await this.esperarLaDemora(clave);
      await this.simularEscritura(desde, aviso, linea);
      const env = await this.enviarPorWhatsapp({ to: desde, text: aviso, referencia: `waha/${identidad}`, linea });
      this.respondeRegistrar(waIdM, p.notifyName ?? null, etiqueta(icono), aviso, undefined, mediaReg).catch(() => null);
      return { contestado: env.enviado, motivo: `${queEs}: derivado a una persona` };
    }
    // UN MENSAJE QUE NO ES TEXTO NI ARCHIVO NO SE TIRA (19/9/2026). WhatsApp
    // manda la ubicación, la tarjeta de contacto, la encuesta o la respuesta de
    // un botón sin `body` y sin media: caían en "mensaje sin texto" y
    // desaparecían — ni respuesta, ni RESPONDE, ni nota. Y justo la ubicación es
    // lo que manda el cliente cuando el bot le pide la dirección del envío.
    if (!texto) {
      const ubic = p.location ?? p._data?.location ?? p._data?.message?.locationMessage;
      const contacto = p.vCards ?? p._data?.message?.contactMessage;
      texto = ubic
        ? `📍 Ubicación del cliente${ubic.description || ubic.name ? `: ${ubic.description ?? ubic.name}` : ''}${ubic.latitude && ubic.longitude ? ` (mapa: https://maps.google.com/?q=${ubic.latitude},${ubic.longitude})` : ''}`
        : contacto ? '📇 El cliente mandó una tarjeta de contacto'
        : `✉️ El cliente mandó un mensaje que no puedo leer (tipo ${tipo || 'desconocido'})`;
      this.log.warn(`entrante sin texto (type=${tipo || '?'}): se deriva a una persona · ${clave}`);
      const waIdSinTexto = esLid ? desde : identidad;
      await this.respondeRegistrar(waIdSinTexto, p._data?.notifyName ?? p.notifyName ?? null, texto, null, p.id ? String(p.id) : undefined).catch(() => null);
      await this.db.from('bot_notas_equipo')
        .insert({ linea, telefono: clave, nota: `${texto} Hay que mirarlo y contestarle.` })
        .then(() => null, () => null);
      await this.anotarEsperaEnPausa(linea, clave, texto, undefined, 'El cliente mandó algo que el bot no puede leer');
      return { contestado: false, motivo: 'mensaje sin texto: derivado a una persona' };
    }

    // whatsapp_id como lo guarda RESPONDE: solo dígitos para números normales,
    // el @lid completo para contactos con número oculto
    const waId = esLid ? desde : identidad;

    // Bloqueada en RESPONDE: el bot se calla. El mensaje igual queda registrado allá.
    // (3/12/2026) El «Vos» de la app ya no se pregunta acá: llega como aviso y vive en la charla
    // de ODB (interruptorDesdeResponde), así un «Vos» viejo no apaga el bot para siempre.
    if (await this.respondeBloqueado(waId)) {
      await this.respondeRegistrar(waId, p._data?.notifyName ?? p.notifyName ?? null, texto, null, p.id ? String(p.id) : undefined);
      await this.anotarEsperaEnPausa(linea, clave, texto, undefined, 'Bloqueada en RESPONDE');
      return { contestado: false, motivo: 'bloqueada en RESPONDE' };
    }

    const r: any = await this.charlaWhatsapp({
      linea,
      telefono: identidad,
      mensaje: texto,
      mensajeId: p.id ? String(p.id) : undefined,
    }, agrupar);

    // La conversación puede estar en manos de una persona: ahí el bot se calla.
    if (!r?.respuesta) {
      await this.respondeRegistrar(waId, p.notifyName ?? null, texto, null, p.id ? String(p.id) : undefined);
      return { contestado: false, motivo: r?.derivada ? 'derivada a una persona' : 'sin respuesta' };
    }

    // Ritmo humano: nadie contesta un párrafo en 0,3 segundos. Se muestra
    // "escribiendo…" y se espera un tiempo proporcional al largo de la respuesta
    // (entre 2 y 8 segundos) antes de despachar. Un bot instantáneo se siente
    // como bot; uno que "escribe" se siente atendido.
    await this.simularEscritura(desde, r.respuesta, linea);
    // listado largo → cartel con pie de foto; si algo falla, va el texto igual
    // el resumen del pedido (cantidades, total, entrega) va con el diseño Placa
    // roja (25/9/2026); una lista de precios sin cantidades, con el cartel de siempre
    const envio = await this.enviarConTarjeta(desde, identidad, r, linea);
    // el turno completo queda en RESPONDE (best-effort, no bloquea la respuesta)
    this.respondeRegistrar(waId, p.notifyName ?? null, texto, r.respuesta, p.id ? String(p.id) : undefined).catch(() => null);
    // SI NO SALIÓ, NO ESTÁ CONTESTADO (19/9/2026). Antes se registraba el turno
    // como si el cliente lo hubiera recibido: el panel mostraba la respuesta, el
    // bot creía que ya lo había dicho y el cliente no tenía nada. Ahora queda
    // marcado como esperando, con nota, y el barrido lo reintenta (la excepción
    // evita que el entrante se marque como terminado).
    if (!envio.enviado) {
      await this.anotarEsperaEnPausa(linea, clave, `${texto} [el bot contestó pero WhatsApp no lo entregó]`, undefined, 'WhatsApp no entregó la respuesta del bot');
      await this.db.from('bot_notas_equipo')
        .insert({ linea, telefono: clave, nota: `[no entregado] La respuesta del bot no salió (${envio.motivo ?? 'sin motivo'}). El cliente sigue esperando: ${texto.slice(0, 200)}` })
        .then(() => null, () => null);
      throw new Error(`WhatsApp no entregó la respuesta a ${clave}: ${envio.motivo ?? 'sin motivo'}`);
    }
    return { contestado: envio.enviado, ...envio };
  }

  // Las picadas que tienen cargado para cuántas personas son. Cambian muy poco: se leen
  // cada 5 minutos. Si la lectura falla, la respuesta sale igual, sin ese dato.
  private picadasLeidas: { en: number; lista: PicadaConPersonas[] } | null = null;
  private async conPersonasDeLasPicadas(respuesta: string): Promise<string> {
    if (!/\b(?:picada|tabla)/i.test(respuesta)) return respuesta;
    try {
      if (!this.picadasLeidas || Date.now() - this.picadasLeidas.en > 5 * 60_000) {
        const { data, error } = await this.db.from('productos').select('sku, nombre, pican_personas').eq('activo', true).not('pican_personas', 'is', null).limit(50);
        if (error) throw new Error(error.message);
        const lista = ((data ?? []) as any[]).map((p) => ({ sku: p.sku, nombre: String(p.nombre ?? ''), pican: Number(p.pican_personas) }));
        this.picadasLeidas = { en: Date.now(), lista };
      }
      return conPersonas(respuesta, this.picadasLeidas.lista);
    } catch (e: any) {
      this.log.warn(`no pude leer para cuántas personas es cada picada: ${e?.message ?? e}`);
      return respuesta;
    }
  }

  // La respuesta del bot sale con su tarjeta Placa roja cuando detalla
  // productos (resumen, pedido confirmado, precios); si la tarjeta no se arma o
  // no sale, va el texto. Es el mismo camino para texto, foto, audio y video
  // (2/10/2026: lo que contestaba a una foto o a un audio salía siempre como
  // texto, y el pedido por foto es justo el que trae la lista larga).
  private async enviarConTarjeta(desde: string, identidad: string, r: { respuesta: string; catalogo?: ProductoConPrecio[] }, linea?: string) {
    await this.esperarLaDemora(identidad);
    const cartel = await this.armarTarjeta(r);
    // si le correspondía imagen y no salió, que quede en el log (1/10/2026)
    if (!cartel && imagenEsperada(r.respuesta)) this.log.warn(`le correspondía imagen de ${imagenEsperada(r.respuesta)} y no se armó (${identidad})`);
    let envio = cartel
      ? await this.enviarPorWhatsapp({ to: desde, imagenUrl: cartel.imagenUrl, text: cartel.pie, referencia: `waha/${identidad}`, linea })
      : { enviado: false, motivo: 'sin cartel' } as any;
    if (!envio.enviado) {
      if (cartel) this.log.warn(`el cartel no se pudo enviar (${envio.motivo}): va como texto`);
      envio = await this.enviarPorWhatsapp({ to: desde, text: r.respuesta, referencia: `waha/${identidad}`, linea });
    }
    return envio;
  }

  // Qué tarjeta le toca a la respuesta, en este orden: el resumen del pedido,
  // el pedido confirmado, los precios de lo que consultó y la lista escrita a
  // mano. null: va el texto solo.
  private async armarTarjeta(r: { respuesta: string; catalogo?: ProductoConPrecio[] }): Promise<{ imagenUrl: string; pie: string } | null> {
    // una sola regla (9/10/2026): toda lista de productos sale con placa —con
    // precios, de precios, o sin precios desde 3 renglones—; el texto queda de
    // epígrafe. Si ninguna placa se arma, va el texto.
    // red final (9/10/2026, «que no lo envíe nunca más»): si la respuesta trae
    // renglones con precio («N × $X = $Y») y ninguna placa se armó, se arma igual
    // leyéndolos sin exigir formato: los precios NUNCA salen como texto suelto
    return (await this.cartelDeResumen(r.respuesta)) ?? (await this.cartelDePedido(r.respuesta)) ?? (await this.cartelDePrecios(r.respuesta, r.catalogo ?? [])) ?? (await this.cartelDeListado(r.respuesta)) ?? (await this.cartelDeLista(r.respuesta)) ?? (await this.cartelDeResumen(r.respuesta, true));
  }

  // Para "Probar el bot" del panel (2/10/2026): la misma tarjeta que le llega al
  // cliente, armada con la misma regla que enviarConTarjeta, para que el
  // simulador muestre la imagen y su epígrafe en vez del texto. No manda nada
  // por WhatsApp; la imagen queda en el storage público, como la de un envío.
  async tarjetaDeLaRespuesta(r: { respuesta?: string | null; catalogo?: ProductoConPrecio[] } | null | undefined): Promise<{ imagenUrl: string; pie: string } | null> {
    if (!r?.respuesta) return null;
    return this.armarTarjeta({ respuesta: r.respuesta, catalogo: r.catalogo });
  }

  // "escribiendo…" en WhatsApp + pausa proporcional al texto (2 a 8 s). Si WAHA
  // no está configurado (local), solo espera. Nunca falla: es cosmético.
  // Un listado de precios se manda como CARTEL, no como párrafo: los
  // proveedores les mandan flyers y así es como la gente mira precios en
  // WhatsApp. El texto del listado se saca del pie de foto (ya está en la
  // imagen) y quedan la introducción, el total y la pregunta.
  //
  // Se arma a partir del texto YA formateado por prolijo(), que garantiza una
  // línea por producto: por eso volver a leerlo es confiable y no adivina nada.
  // El pedido confirmado sale como TARJETA, no como texto suelto: renglón por
  // renglón, el total y el código de retiro bien grandes. Es lo que el cliente
  // guarda y muestra en el mostrador. Se dispara cuando la respuesta trae un
  // código de pedido y al menos un renglón con precio — a diferencia del
  // listado, acá UNA sola línea ya amerita la tarjeta.
  // Lista de precios como imagen (1/10/2026): con los productos que el bot
  // consultó y nombró en la respuesta, desde 3. El epígrafe se queda con lo que
  // no son precios (la pregunta).
  private async cartelDePrecios(respuesta: string, catalogo: ProductoConPrecio[]): Promise<{ imagenUrl: string; pie: string } | null> {
    if (leerResumenDePedido(respuesta)) return null;
    const productos = preciosDeLaRespuesta(respuesta, catalogo);
    if (productos.length < 2) return null;
    try {
      const fecha = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
      const png = await cartelListaPrecios(productos.slice(0, 18), fecha);
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/precios-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) { this.log.warn(`no pude subir la lista de precios: ${error.message}`); return null; }
      const imagenUrl = this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
      return { imagenUrl, pie: pieSinPrecios(respuesta) || 'Te paso los precios.' };
    } catch (e) {
      this.log.warn(`lista de precios falló: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  // Resumen de pedido como imagen (diseño Placa roja, elegido el 25/9/2026).
  // Solo si TODOS los renglones se leen y suman el total; si no, va el texto.
  private async cartelDeResumen(respuesta: string, laxo = false): Promise<{ imagenUrl: string; pie: string } | null> {
    // si los renglones no suman el total escrito, la placa sale igual con el
    // total de lo listado (9/10/2026: el pedido de 12 productos de las 9:22 iba
    // como texto porque el bot había sumado el fiambre que se pesa en el local)
    const resumen = leerResumenDePedido(respuesta, { aceptarDiferencia: true, laxo });
    if (!resumen) return null;
    if (laxo) this.log.warn(`placa por la red final (el resumen no se leyó con el formato de siempre): ${resumen.renglones.length} renglones`);
    try {
      const png = await cartelPedido(resumen);
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/resumen-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) { this.log.warn(`no pude subir el resumen: ${error.message}`); return null; }
      const imagenUrl = this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
      return { imagenUrl, pie: resumen.pie || (resumen.confirmar ? '¿Lo confirmo?' : 'Te paso el resumen.') };
    } catch (e) {
      this.log.warn(`cartel de resumen falló: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  // El pedido confirmado sale como tarjeta Placa roja "PEDIDO" con su código
  // (2/10/2026; antes usaba la gráfica vieja y solo si el texto traía
  // renglones, que la confirmación no trae: no salía nunca). Los renglones y el
  // total salen de la base, no del texto; si no suman lo que dice el texto, va
  // el texto. Es lo que el cliente guarda y muestra en el mostrador.
  private async cartelDePedido(respuesta: string): Promise<{ imagenUrl: string; pie: string } | null> {
    // los códigos reales tienen 12 caracteres (PICKUP- + 12): con {4,10} la tarjeta no salía nunca (9/10/2026)
    const codigo = respuesta.match(/\b(?:DOM|RET|PICKUP)-[A-Z0-9]{4,16}\b/)?.[0];
    if (!codigo) return null;
    // solo al confirmarlo: "tu pedido DOM-… está en camino" o "…quedó cancelado"
    // no llevan la tarjeta (diría "mostrá este código" de un pedido cancelado)
    if (!/\bconfirmad[oa]\b/i.test(respuesta) || /\bcancelad[oa]\b/i.test(respuesta)) return null;
    try {
      const { data: ped } = await this.db.from('pedidos')
        .select('id, destino_direccion, pedidos_items(cantidad, precio_unitario, productos(nombre, pican_personas))')
        .eq('qr_retiro', codigo).maybeSingle();
      const items = (((ped as any)?.pedidos_items ?? []) as any[]).filter((i) => Number(i.cantidad) > 0);
      if (!items.length) return null;
      const renglones = items.map((i) => ({
        nombre: nombreParaCartel(i.productos?.nombre ?? 'Producto'),
        cantidad: Number(i.cantidad),
        unitario: Number(i.precio_unitario),
        subtotal: Math.round(Number(i.cantidad) * Number(i.precio_unitario)),
        ...datoPican(i.productos?.pican_personas),
      }));
      const suma = renglones.reduce((t, r) => t + r.subtotal, 0);
      const dicho = respuesta.match(/total[^:\n]{0,20}:\s*\$\s?([\d.]+)/i)?.[1];
      if (dicho && Math.abs(Number(dicho.replace(/\./g, '')) - suma) > 1) return null;
      const domicilio = codigo.startsWith('DOM');
      const direccion = (ped as any)?.destino_direccion as string | null;
      const png = await cartelPedido({
        renglones,
        total: suma,
        entrega: domicilio
          ? { titulo: 'Envío sin cargo', detalle: direccion || null }
          : { titulo: 'Retiro en la sucursal Saint Thomas', detalle: 'Castex 3601, Canning' },
        confirmar: false,
        pie: '',
        titulo: 'PEDIDO',
        subtitulo: codigo,
        nota: domicilio ? 'Mostrá este código al recibir tu pedido.' : 'Presentá este código al retirar.',
      });
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/pedido-${codigo}-${Date.now()}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) { this.log.warn(`no pude subir la tarjeta del pedido ${codigo}: ${error.message}`); return null; }
      const imagenUrl = this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
      // el texto viaja como epígrafe: lo que no son renglones
      const pie = respuesta.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('•')).join(' ').replace(/\s{2,}/g, ' ').slice(0, 400);
      return { imagenUrl, pie: pie || `Pedido confirmado: ${codigo}.` };
    } catch (e) {
      this.log.warn(`tarjeta del pedido falló (${codigo}): ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  // Lista de precios escrita a mano por el bot ("• Producto — $precio"), cuando
  // los productos no salen de lo que consultó en el turno: también Placa roja
  // (2/10/2026; antes, la gráfica vieja). Desde 2 productos.
  private async cartelDeListado(respuesta: string): Promise<{ imagenUrl: string; pie: string } | null> {
    if (leerResumenDePedido(respuesta)) return null;
    // el mismo renglón escrito dos veces va una sola (22/11/2026, «dos veces lo mismo»)
    const productos = sinRepetidos(respuesta.split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('•') && /\$\s?[\d.]+/.test(l) && !/c\/u\s*=/.test(l))
      .map((l): ProductoConPrecio | null => {
        const m = l.replace(/^•\s*/, '').match(/^(.*?)[\s—–:-]*\$\s?([\d.]+)(?:[^$(\n]*\(\s*\$\s?([\d.]+)[^)]*\))?/);
        if (!m) return null;
        const precio = Number(m[2].replace(/\./g, ''));
        const efectivo = m[3] ? Number(m[3].replace(/\./g, '')) : null;
        return { nombre: m[1].replace(/[—–:-]\s*$/, '').trim(), precio, precioEfectivo: efectivo && efectivo < precio ? efectivo : null, ...datoPican(picanEnTexto(m[1])) };
      })
      .filter((p): p is ProductoConPrecio => !!p && !!p.nombre && p.precio > 0));
    if (productos.length < 2) return null;
    try {
      const fecha = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
      const png = await cartelListaPrecios(productos.slice(0, 18), fecha);
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/precios-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) { this.log.warn(`no pude subir el listado: ${error.message}`); return null; }
      const imagenUrl = this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
      return { imagenUrl, pie: pieSinPrecios(respuesta) || 'Te paso los precios.' };
    } catch (e) {
      this.log.warn(`no pude armar el listado: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  // Lista sin precios (9/10/2026): «Te anoto: • 12 × Villavicencio …». Antes iba
  // siempre como texto, larguísima. Desde 3 renglones, Placa roja sin precios.
  private async cartelDeLista(respuesta: string): Promise<{ imagenUrl: string; pie: string } | null> {
    const lista = leerListaDePedido(respuesta);
    if (!lista) return null;
    try {
      const png = await cartelLista(lista.renglones.slice(0, MAX_RENGLONES_CARTEL));
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/lista-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) { this.log.warn(`no pude subir la lista: ${error.message}`); return null; }
      const imagenUrl = this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
      return { imagenUrl, pie: lista.pie || 'Te paso la lista.' };
    } catch (e) {
      this.log.warn(`no pude armar la lista: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  private async simularEscritura(to: string, texto: string, linea?: string) {
    const wahaKey = process.env.WAHA_API_KEY;
    const crudo = String(to ?? ''); const digitos = crudo.replace(/\D/g, '');
    const chatId = crudo.includes('@') ? crudo.split(':')[0] : digitos ? `${digitos}@c.us` : null;
    // ~40 caracteres por segundo, con piso y techo
    const ms = Math.min(2000, Math.max(0, Number(process.env.ODB_BOT_PAUSA_ESCRITURA_MS ?? 0)));
    if (!ms) return;
    // el «escribiendo…» se ve en el chat de la línea que va a contestar (6/10/2026)
    const sesion = await this.lineas.sesion(linea);
    const base = wahaUrlDe(sesion);
    const post = async (ruta: string) => {
      if (!base || !wahaKey || !chatId) return;
      try {
        await fetch(`${base}${ruta}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': wahaKey },
          body: JSON.stringify({ session: sesion, chatId }), signal: AbortSignal.timeout(4000),
        });
      } catch { /* cosmético */ }
    };
    await post('/api/startTyping');
    await new Promise((r) => setTimeout(r, ms));
    await post('/api/stopTyping');
  }

  // ---- Salida de WhatsApp ----
  // Sale por el despachador único del sistema (comun/whatsapp.ts, 2/11/2026):
  // acá solo se elige la sesión y se anota lo último enviado para el detector
  // de eco. Hasta el 2/11 el bot tenía su propia copia de la puerta, con un
  // camino viejo a n8n que ya no existía.
  async enviarPorWhatsapp(payload: {
    to: string;
    text?: string | null;
    audioUrl?: string | null;
    imagenUrl?: string | null;
    documentoUrl?: string | null; // un PDF u otro archivo: viaja como documento adjunto
    kind?: string;
    referencia?: string | null;
    /**
     * La línea de la charla (lineas_whatsapp.linea): lo que va a un cliente sale
     * por la sesión de SU línea, la misma por la que escribió (6/10/2026). Sin
     * línea, o con kind 'aviso-interno', sale por la principal, como siempre.
     */
    linea?: string | null;
  }): Promise<ResultadoWaha> {
    const sesion = payload.linea && payload.kind !== 'aviso-interno' ? await this.lineas.sesion(payload.linea) : sesionPrincipal();

    // (10/10/2026: se sacaron dos capas de esta puerta. envioSinCargo le cambiaba el texto a
    // los avisos internos y a lo que escribe una persona; lo del bot ya sale corregido de
    // charla(). Y «lo mismo al mismo chat en 3 minutos no sale» se tragaba el segundo
    // «Recibimos tu pago», las correcciones de total y las respuestas del panel, y los daba
    // por enviados.) Queda el registro de lo último enviado: lo usa el detector de eco
    // (mensajePropio) para no tomar un mensaje del bot como una persona escribiendo.
    if (payload.text && !payload.imagenUrl && !payload.audioUrl && !payload.documentoUrl && payload.kind !== 'aviso-interno') {
      // por sesión: el mismo texto al mismo cliente por la OTRA línea es otro chat (6/10/2026)
      const k = `${sesion}:${String(payload.to ?? '').replace(/\D/g, '')}`;
      this.ultimoEnviado.set(k, { texto: String(payload.text), en: Date.now() });
      if (this.ultimoEnviado.size > 3000) this.ultimoEnviado.clear();
    }

    const r = await enviarWhatsapp(this.db, {
      to: payload.to,
      sesion,
      text: payload.text,
      audioUrl: payload.audioUrl,
      imagenUrl: payload.imagenUrl,
      documentoUrl: payload.documentoUrl,
      origen: payload.kind,
      referencia: payload.referencia,
    });
    if (!r.enviado) this.log.warn(`WhatsApp a ${payload.to} (${sesion}) no salió: ${r.motivo}`);
    return r;
  }

  // Aviso interno a los teléfonos del equipo (coma-separados en la variable)
  private async avisarAlEquipo(texto: string) {
    const destinos = (process.env.ODB_WSP_EQUIPO ?? '')
      .split(',')
      .map((t) => t.replace(/\D/g, ''))
      .filter((t) => t.length >= 10);
    for (const to of destinos) {
      await this.enviarPorWhatsapp({ to, text: texto, kind: 'aviso-interno' });
    }
  }

  // Respuesta escrita por una persona desde la bandeja: se guarda en el hilo y
  // sale por el puente. Mientras haya alguien atendiendo, el bot sigue callado.
  async responderComoHumano(linea: string, telefono: string, texto: string, usuarioId?: string) {
    const mensaje = String(texto ?? '').trim();
    if (!mensaje) throw new BadRequestException('El mensaje está vacío');

    const { data: conv } = await this.db
      .from('bot_conversaciones')
      .select('mensajes, bot_activo, derivacion_vence_en')
      .eq('linea', linea)
      .eq('telefono', telefono)
      .maybeSingle();
    const historial: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(conv?.mensajes) ? conv!.mensajes : [];
    // con un pedido sin confirmar el bot se corre 15 minutos: el pedido lo lleva ella (21/12/2026, pausa.ts)
    const conPedido = !estaApagada(conv as any) && await this.hayPedidoSinConfirmar(linea, telefono);

    // se guarda ANTES de despachar: si el puente falla, el hilo igual muestra
    // lo que se quiso mandar y quien atiende sabe que tiene que reintentar
    await this.db.from('bot_conversaciones').upsert(
      {
        linea,
        telefono,
        // lo escribió una persona desde el panel (21/10/2026, ver mensajePropio)
        mensajes: [...historial, { role: 'assistant', content: mensaje, de: 'persona', en: new Date().toISOString() }].slice(-40),
        actualizado_en: new Date().toISOString(),
        atendida_por: usuarioId ?? null,
        // como desde el teléfono (3/12/2026): vuelve al minuto del último mensaje de la persona,
        // salvo que la charla estuviera apagada: escribir no la prende (4/12/2026)
        ...pausaAlEscribirUnaPersona(conv as any, MOTIVO_PANEL, Date.now(), process.env, conPedido),
      },
      { onConflict: 'linea,telefono' },
    );

    await this.respondePausar(telefono, null, linea);
    await this.limpiarEspera(linea, telefono); // la atendió una persona desde el panel
    // sale por la línea de la charla, no por la principal (6/10/2026)
    const envio = await this.enviarPorWhatsapp({ to: telefono, text: mensaje, referencia: `${linea}/${telefono}`, linea });
    // el mensaje de la persona queda también en el hilo de RESPONDE, así la
    // burbuja aparece en la app apenas refresca
    this.respondeRegistrar(telefono, null, '', mensaje).catch(() => null);
    return { ok: true, ...envio };
  }

  // Pausar el bot en UNA charla sin tener que escribir nada (la persona va a
  // atender por el teléfono, o quiere leer tranquila antes de responder).
  async pausarBot(linea: string, telefono: string, usuarioId?: string) {
    // apagada hasta que la vuelvan a prender (Leandro, 4/12/2026)
    const marca = { bot_activo: false, derivada_en: new Date().toISOString(), derivada_motivo: 'Pausado desde la bandeja', resuelta_en: null, atendida_por: usuarioId ?? null, derivacion_vence_en: null, acuse_derivacion_en: null };
    const { data: tocadas, error } = await this.db
      .from('bot_conversaciones').update(marca).eq('linea', linea).eq('telefono', telefono).select('telefono');
    if (error) throw new BadRequestException(error.message);
    if (!tocadas?.length) {
      await this.db.from('bot_conversaciones').insert({ linea, telefono, mensajes: [], actualizado_en: new Date().toISOString(), ...marca });
    }
    await this.respondePausar(telefono, null, linea);
    return { ok: true, botActivo: false };
  }

  // Marca que alguien del equipo leyó la charla (saca el "sin leer")
  async marcarLeida(linea: string, telefono: string, usuarioId?: string) {
    await this.db.from('bot_conversaciones')
      .update({ leida_en: new Date().toISOString(), leida_por: usuarioId ?? null })
      .eq('linea', linea).eq('telefono', telefono);
    return { ok: true };
  }

  // Interruptor general de la línea (emergencia). Es POR LÍNEA: cada número
  // tiene el suyo (6/10/2026); el panel muestra una tarjeta por línea.
  async estadoLinea(linea: string) {
    const { data } = await this.db.from('lineas_whatsapp')
      .select('linea, numero_legible, bot_activo, bot_pausado_en')
      .eq('linea', linea).eq('activa', true).limit(1).maybeSingle();
    return data ?? { linea, bot_activo: true };
  }

  async setBotLinea(linea: string, activo: boolean, usuarioId?: string) {
    // AL PRENDER UNA LÍNEA QUE NO ES LA PRINCIPAL (revisión 6/10/2026): si el
    // teléfono del otro sector ya se usaba con clientes, las charlas que venían
    // atendiendo a mano no tienen fila en bot_conversaciones (lo que se tecleó
    // antes de vincularlo, o hace más de 2 minutos, no pausó nada) y el bot le
    // contestaría la bienvenida a un cliente en medio de la atención. Antes de
    // prender se pausan, como si recién las hubieran contestado desde el
    // teléfono. Si no se puede revisar, NO se prende: la pausa se respeta siempre.
    let pausadas = 0;
    if (activo && !(await this.lineas.esPrincipal(linea))) {
      try {
        pausadas = await this.pausarLoQueAtiendeElTelefono(linea);
      } catch (e: any) {
        throw new BadRequestException(`No pude revisar qué charlas se vienen atendiendo desde el teléfono de esta línea (${e?.message ?? e}). El bot sigue apagado: si el teléfono todavía no está vinculado, vinculalo primero y probá de nuevo.`);
      }
    }
    const { error } = await this.db.from('lineas_whatsapp')
      .update({ bot_activo: activo, bot_pausado_por: activo ? null : (usuarioId ?? null), bot_pausado_en: activo ? null : new Date().toISOString() })
      .eq('linea', linea).eq('activa', true);
    if (error) throw new BadRequestException(error.message);
    this.lineas.olvidar();
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null, accion: activo ? 'bot_linea_encendido' : 'bot_linea_apagado',
      entidad: 'lineas_whatsapp', entidad_id: linea, datos_despues: { activo, ...(pausadas ? { pausadas } : {}) },
    });
    return { ok: true, botActivo: activo, ...(pausadas ? { pausadas } : {}) };
  }

  /**
   * Las charlas del teléfono de una línea que una PERSONA atendió en las últimas
   * 24 h (algo que salió del teléfono y no lo mandó el sistema) quedan pausadas
   * como «Atendida desde el teléfono», salvo que ya lo estén o que alguien las
   * haya reactivado a mano después de ese mensaje (resuelta_en). Devuelve
   * cuántas pausó. Tira error si WAHA no contesta (revisión 6/10/2026).
   */
  async pausarLoQueAtiendeElTelefono(linea: string, horas = 24): Promise<number> {
    const key = process.env.WAHA_API_KEY;
    const sesionL = await this.lineas.sesion(linea);
    const waha = wahaUrlDe(sesionL);
    if (!waha || !key) throw new Error('sin WAHA configurado');
    const base = `${waha}/api/${encodeURIComponent(sesionL)}`;
    const pedir = async (ruta: string): Promise<any[]> => {
      const r = await fetch(`${base}${ruta}`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`WAHA respondió ${r.status}`);
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    };
    const desde = Date.now() - horas * 3600_000;
    const chats = (await pedir('/chats?limit=100&sortBy=conversationTimestamp&sortOrder=desc'))
      .filter((c) => Number(c.conversationTimestamp) * 1000 >= desde)
      .map((c) => String(c?.id?._serialized ?? c?.id ?? ''))
      .filter((id) => id && !/@g\.us$|@newsletter$|@broadcast$/.test(id));
    let pausadas = 0;
    for (const chat of chats) {
      const telefono = chat.split('@')[0].replace(/\D/g, '');
      if (!telefono || /^54911000000\d{1,3}$/.test(telefono)) continue;
      // un chat con otra línea de la casa no es una charla con un cliente
      if (await this.remitenteDeLaCasa(telefono, null, false).catch(() => null)) continue;
      const propios = (await pedir(`/chats/${encodeURIComponent(chat)}/messages?limit=20&downloadMedia=false`))
        .filter((m) => m?.fromMe && Number(m.timestamp) * 1000 >= desde && !esAutomaticoWhatsappBusiness(m.body));
      if (!propios.length) continue;
      // lo que mandó el sistema (bot, avisos, respuestas desde el panel) no es una persona en el teléfono
      const ids = propios.flatMap((m) => { const id = String(m.id?._serialized ?? m.id ?? ''); return id ? [id, id.includes('_') ? id.split('_').pop()! : id] : []; });
      const { data: nuestros, error } = ids.length ? await this.db.from('bot_envios').select('waha_id').in('waha_id', [...new Set(ids)]) : { data: [], error: null } as any;
      if (error) throw new Error(`no pude leer el registro de envíos: ${error.message}`);
      const delSistema = new Set(((nuestros ?? []) as any[]).map((x) => String(x.waha_id)));
      const deUnaPersona = propios.filter((m) => {
        const id = String(m.id?._serialized ?? m.id ?? '');
        const corto = id.includes('_') ? id.split('_').pop()! : id;
        return !delSistema.has(id) && !delSistema.has(corto);
      });
      if (!deUnaPersona.length) continue;
      const ultima = Math.max(...deUnaPersona.map((m) => Number(m.timestamp) * 1000));
      const { data: conv } = await this.db.from('bot_conversaciones').select('bot_activo, resuelta_en').eq('linea', linea).eq('telefono', telefono).maybeSingle();
      if ((conv as any)?.bot_activo === false) continue;
      if ((conv as any)?.resuelta_en && new Date((conv as any).resuelta_en).getTime() >= ultima) continue;
      // la pausa del teléfono dura desde lo último que se escribió (16/10/2026; 1 min desde el 3/12/2026)
      const vence = vencePausaTelefono(ultima);
      if (Date.parse(vence) <= Date.now()) continue;
      const ahora = new Date().toISOString();
      const { error: e2 } = await this.db.from('bot_conversaciones').upsert({
        linea, telefono, actualizado_en: ahora,
        bot_activo: false, derivada_en: ahora, derivada_motivo: MOTIVO_TELEFONO,
        atendida_por: null, derivacion_vence_en: vence, acuse_derivacion_en: null, resuelta_en: null,
      }, { onConflict: 'linea,telefono' });
      if (e2) throw new Error(`no pude pausar la charla de ${telefono}: ${e2.message}`);
      pausadas++;
    }
    if (pausadas) this.log.log(`línea ${linea}: ${pausadas} charla(s) que se venían atendiendo desde el teléfono quedaron pausadas antes de prender el bot`);
    return pausadas;
  }

  // ---- RESPONDE · gestión: notas, programados, difusiones ----

  // Ficha del contacto: qué sabemos de esta persona (cliente del sistema si lo
  // es, tipo detectado por el bot, notas del equipo)
  async fichaContacto(telefono: string) {
    const [{ data: contacto }, { data: cliente }] = await Promise.all([
      this.db.from('bot_contactos').select('*').eq('telefono', telefono).maybeSingle(),
      this.db.from('clientes').select('id, nombre, dni, tipo, puntos, acepta_marketing').eq('telefono', telefono).maybeSingle(),
    ]);
    let compras: any = null;
    if (cliente?.id) {
      const { data: v } = await this.db.from('ventas').select('total, vendida_en').eq('cliente_id', cliente.id).eq('estado', 'completada').order('vendida_en', { ascending: false }).limit(50);
      const xs = v ?? [];
      compras = { cantidad: xs.length, gastado: xs.reduce((a, b) => a + Number(b.total), 0), ultima: xs[0]?.vendida_en ?? null };
    }
    return { telefono, contacto: contacto ?? null, cliente: cliente ?? null, compras };
  }

  async guardarNota(telefono: string, nota: string, etiquetas?: string[]) {
    const { error } = await this.db.from('bot_contactos').upsert(
      { telefono, notas_equipo: nota, ...(etiquetas ? { etiquetas } : {}), actualizado_en: new Date().toISOString() },
      { onConflict: 'telefono' },
    );
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // ---- Las líneas, para el panel (6/10/2026) ----

  /**
   * La línea que pide el panel, validada. Sin línea, la principal (los
   * clientes viejos del panel no la mandan). Una que no existe es un error: antes
   * se pasaba a 'pedidos' en silencio y la acción caía en la charla de otra línea.
   */
  async lineaDelPanel(linea?: string | null): Promise<string> {
    const l = String(linea ?? '').trim();
    if (!l) return this.lineas.principal();
    if (!(await this.lineas.existe(l))) throw new BadRequestException(`La línea «${l}» no existe`);
    return l;
  }

  /**
   * Por qué línea se le contesta a un contacto desde RESPONDE: la que diga la
   * app (si la manda) o la de su charla más reciente entre las líneas de
   * clientes. RESPONDE tiene un solo tenant para ODB y no sabe de líneas: sin
   * esto la respuesta salía siempre por la principal.
   */
  async lineaParaResponder(telefono: string, pedida?: string | null): Promise<string> {
    if (String(pedida ?? '').trim()) return this.lineaDelPanel(pedida);
    const principal = await this.lineas.principal();
    const deClientes = (await this.lineas.activas('pedidos')).map((f) => f.linea);
    if (deClientes.length <= 1) return principal;
    const tel = String(telefono ?? '').split('@')[0].replace(/\D/g, '');
    if (!tel) return principal;
    const { data } = await this.db.from('bot_conversaciones').select('linea, actualizado_en')
      .eq('telefono', tel).in('linea', deClientes).order('actualizado_en', { ascending: false }).limit(1);
    const ultima = Array.isArray(data) ? data[0] : data;
    return (ultima as any)?.linea && deClientes.includes((ultima as any).linea) ? String((ultima as any).linea) : principal;
  }

  /**
   * Las líneas para el panel: número, nombre, tipo, interruptor y el estado de
   * la sesión de WhatsApp que vio el vigilante (sin pegarle a WAHA de nuevo).
   */
  async listarLineas() {
    // el panel ve lo último (acaban de tocar un interruptor), no la memoria de 60 s
    this.lineas.olvidar();
    const filas = await this.lineas.todas();
    const principal = await this.lineas.principal();
    const lista = filas.length ? filas : [{ linea: principal, activa: true, bot_activo: true } as any];
    const varias = lista.filter((f) => f.activa !== false && (f.tipo ?? (f.linea === 'proveedores' ? 'proveedores' : 'pedidos')) === 'pedidos').length > 1;
    return lista.map((f) => {
      const sesion = String(f.waha_sesion ?? '').trim() || (f.linea === principal ? sesionPrincipal() : '');
      const est = sesion ? this.estadoSesiones.get(sesion) : undefined;
      return {
        linea: f.linea,
        tipo: f.tipo ?? (f.linea === 'proveedores' ? 'proveedores' : 'pedidos'),
        nombre: etiquetaDeFila(f.linea, { ...f, numero_legible: null }),
        etiqueta: etiquetaDeFila(f.linea, f),
        numero_legible: f.numero_legible ?? null,
        activa: f.activa !== false,
        bot_activo: f.bot_activo !== false,
        bot_pausado_en: f.bot_pausado_en ?? null,
        principal: f.linea === principal,
        comparte_config_de: f.comparte_config_de ?? null,
        // el estado que leyó el vigilante de cada 5 minutos ('WORKING', 'SCAN_QR_CODE'…)
        whatsapp: est ? { estado: est.status, visto_en: new Date(est.en).toISOString() } : null,
        varias,
      };
    });
  }

  // Programar un mensaje para más tarde (lo despacha el cron de programados)
  async programarMensaje(dto: { linea?: string; telefono: string; texto: string; enviarEn: string; usuarioId?: string }) {
    const cuando = new Date(dto.enviarEn);
    if (isNaN(cuando.getTime()) || cuando.getTime() < Date.now() - 60_000) throw new BadRequestException('La fecha tiene que ser futura');
    if (!dto.texto?.trim()) throw new BadRequestException('El mensaje está vacío');
    // sale por la línea que se pidió (6/10/2026; antes todo lo que no era 'proveedores' era 'pedidos')
    const linea = await this.lineaDelPanel(dto.linea);
    const { data, error } = await this.db.from('mensajes_programados').insert({
      linea,
      telefono: dto.telefono, texto: dto.texto.trim(), enviar_en: cuando.toISOString(), creado_por: dto.usuarioId ?? null,
    }).select('id, enviar_en').single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async programados(telefono?: string) {
    let q = this.db.from('mensajes_programados').select('*').is('enviado_en', null).is('cancelado_en', null).order('enviar_en');
    if (telefono) q = q.eq('telefono', telefono);
    const { data } = await q;
    return data ?? [];
  }

  async cancelarProgramado(id: string) {
    const { error } = await this.db.from('mensajes_programados').update({ cancelado_en: new Date().toISOString() }).eq('id', id).is('enviado_en', null);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // VIGILANTE DE LA SESIÓN DE WHATSAPP (23/9/2026). La sesión de WAHA quedó en
  // FAILED el domingo 21/9 a las 18:49 y no entró ni un mensaje por casi dos
  // días sin que nadie se enterara. Cada 5 minutos se mira el estado: si falla
  // dos veces seguidas se reinicia UNA vez y queda la alerta en la campanita del
  // panel (no por WhatsApp: justamente es lo que está caído).
  // MULTILÍNEA (6/10/2026): se vigila la sesión de CADA línea, con su propia
  // cuenta de fallos y su propia alerta (que dice de qué línea es). Si no, la
  // sesión de la línea nueva se podía caer sin que nadie se enterara (lo del 21/9).
  private fallosPorSesion = new Map<string, number>();
  /** Lo último que vio el vigilante de cada sesión: el panel lo muestra en la tarjeta de la línea. */
  private estadoSesiones = new Map<string, { status: string | null; en: number }>();
  private ultimoEnviado = new Map<string, { texto: string; en: number }>();
  @Cron('40 */5 * * * *')
  async vigilarSesionWhatsapp() {
    const key = process.env.WAHA_API_KEY;
    if (!key) return;
    for (const l of await this.lineasParaBarrer()) {
      const waha = wahaUrlDe(l.sesion);
      if (!waha) continue;
      await this.vigilarSesion(waha, key, l.linea, l.sesion).catch((e) => this.log.warn(`vigilante de la sesión ${l.sesion}: ${e?.message ?? e}`));
    }
    await this.avisarSesionEnConflicto().catch((e) => this.log.warn(`vigilante (sesión en conflicto): ${e?.message ?? e}`));
  }

  // UNA FILA CON LA SESIÓN DE LA LÍNEA GENERAL (revisión 6/10/2026). Si al
  // cargar la línea nueva se pone en waha_sesion el valor de WAHA_SESSION, el
  // índice único no lo frena ('pedidos' tiene NULL). El código ya le da la
  // sesión a la general (Lineas.enConflictoCon) y la otra fila no recibe nada;
  // esta alerta, una cada 2 h por fila, es para que alguien lo corrija.
  private async avisarSesionEnConflicto() {
    for (const f of await this.lineas.sesionEnConflicto()) {
      const hace2h = new Date(Date.now() - 2 * 3600_000).toISOString();
      const { data: prev } = await this.db.from('alertas_internas').select('id').eq('tipo', 'whatsapp_caido').filter('referencia->>conflicto', 'eq', f.linea).gte('creada_en', hace2h).limit(1).maybeSingle();
      if (prev) continue;
      const cfg = await this.lineas.config(await this.lineas.principal());
      await this.insertarAlerta({
        para_usuario: (cfg as any)?.avisar_proveedores_a ?? null,
        tipo: 'whatsapp_caido',
        titulo: `La ${etiquetaDeFila(f.linea, f)} está mal conectada: no recibe mensajes`,
        detalle: 'Quedó conectada con el WhatsApp de la línea general, que sigue andando bien.\nAvisale a MetoGroup para que la corrija.',
        // sin `sesion` en la referencia: la alerta de caída de la general se
        // deduplica por referencia->>sesion y esta no la puede tapar
        referencia: { conflicto: f.linea, linea: f.linea, tecnico: 'corregir waha_sesion de esta fila en lineas_whatsapp con SU sesión en WAHA (nunca la de WAHA_SESSION)' },
      }).then(() => null, () => null);
    }
  }

  private async vigilarSesion(base: string, key: string, linea: string, sesion: string) {
    let status: string | null = null;
    try {
      const r = await fetch(`${base}/api/sessions/${encodeURIComponent(sesion)}`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(15000) });
      status = r.ok ? String(((await r.json()) as any)?.status ?? '') || null : null;
    } catch { status = null; }
    this.estadoSesiones.set(sesion, { status, en: Date.now() });
    const d = decisionSesion(status, this.fallosPorSesion.get(sesion) ?? 0);
    this.fallosPorSesion.set(sesion, d.fallos);
    // la línea volvió: su aviso de caída se cierra solo (28/10/2026; antes quedaba
    // en la campanita aunque la línea ya anduviera)
    if (status === 'WORKING') {
      await this.db.from('alertas_internas').update({ leida_en: new Date().toISOString() })
        .eq('tipo', 'whatsapp_caido').filter('referencia->>sesion', 'eq', sesion).is('leida_en', null)
        .then(() => null, () => null);
    }
    if (!d.alertar && !d.reiniciar) return;
    this.log.error(`WhatsApp: la sesión "${sesion}" (${linea}) está ${status ?? 'sin respuesta'} (${d.fallos} lecturas seguidas)${d.reiniciar ? ': la reinicio' : ''}`);
    if (d.reiniciar) {
      await fetch(`${base}/api/sessions/${encodeURIComponent(sesion)}/restart`, { method: 'POST', headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(60000) }).catch(() => null);
    }
    // UN aviso por caída y POR SESIÓN (la caída de una línea no tapa la de la otra).
    // 28/10/2026: antes salía uno nuevo cada 2 h aunque alguien ya lo hubiera
    // cerrado con "Listo" (110 en 10 días): lo borraban y volvía. Ahora no se
    // repite mientras haya uno sin atender, ni en las 24 h después de que alguien
    // lo cerró. Cuando la línea vuelve, se cierra solo (arriba).
    const hace24h = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: prev } = await this.db.from('alertas_internas').select('id').eq('tipo', 'whatsapp_caido').filter('referencia->>sesion', 'eq', sesion)
      .or(`leida_en.is.null,leida_en.gte.${hace24h}`).limit(1).maybeSingle();
    if (prev) return;
    const cfg = await this.lineas.config(linea);
    const deLinea = await this.lineas.etiqueta(linea).catch(() => '');
    await this.insertarAlerta({
      para_usuario: (cfg as any)?.avisar_proveedores_a ?? null,
      tipo: 'whatsapp_caido',
      titulo: `${status === 'SCAN_QR_CODE' ? 'WhatsApp desvinculado: hay que escanear el QR' : 'La línea de WhatsApp no recibe mensajes'}${deLinea ? ` · ${deLinea}` : ''}`,
      detalle: status === 'SCAN_QR_CODE'
        ? 'El teléfono de la línea se desvinculó del sistema. Hasta escanear el QR de nuevo, el bot no recibe ni manda nada: atendé desde el teléfono.'
        : `La conexión con WhatsApp está ${estadoDeSesion(status)}.\n${d.reiniciar ? 'Ya se intentó reiniciar sola.' : 'Sigue así después de reiniciarla.'}\nLos clientes escriben y el bot no los ve: atendé desde el teléfono.`,
      referencia: { sesion, status, linea },
    }).then(() => null, () => null);
  }

  // NADIE SE QUEDA SIN RESPUESTA (19/9/2026). La charla pausada sigue pausada:
  // el bot no habla. Pero si el cliente escribió algo que pide respuesta y
  // pasaron más de 20 minutos sin que nadie conteste, queda una nota en el panel.
  // El WhatsApp a administración con el nombre y lo que dijo está APAGADO desde
  // el 1/10/2026 (pedido del dueño); se prende con ODB_AVISO_ESPERA_WHATSAPP=1.
  // Solo en horario de local (8 a 21) para no despertar a nadie.
  @Cron('20 */5 * * * *')
  async avisarEsperandoRespuesta() {
    const hora = Number(new Date().toLocaleString('es-AR', { hour: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }));
    if (!(hora >= 8 && hora < 21)) return;
    // se traen TODAS las esperas (son decenas) y la selección la hace una
    // función con tests: nunca avisadas primero, re-avisos a las 6 y 24 h, tope 3
    const { data: esperando } = await this.db.from('bot_conversaciones')
      .select('linea, telefono, esperando_desde, esperando_texto, esperando_aviso_en, esperando_avisos')
      .not('esperando_desde', 'is', null)
      .limit(500);
    // los contactos silenciados no generan avisos (26/9/2026)
    const { data: silenciados } = await this.db.from('bot_contactos').select('telefono').contains('etiquetas', ['silenciado']);
    const callados = new Set(((silenciados ?? []) as any[]).map((x) => String(x.telefono)));
    const pendientes = esperasParaAvisar(((esperando ?? []) as any[]).filter((e) => !callados.has(String(e.telefono))), Date.now());
    if (!pendientes.length) return;
    const bloqueados = await this.bloqueadosEnResponde();

    // administración, la de la configuración que comparten todas las líneas (6/10/2026)
    const cfg = await this.lineas.config(await this.lineas.principal());
    const admin = String((cfg as any)?.derivar_pagos_a ?? '').replace(/\D/g, '');

    for (const c of pendientes) {
      // bloqueada en RESPONDE (16/11/2026): ni aviso ni nota, y la espera se borra
      // para que no vuelva a salir (los re-avisos de las 6 y 24 h)
      if (await this.telefonoBloqueado(c.telefono, bloqueados)) {
        await this.limpiarEspera(c.linea, c.telefono);
        continue;
      }
      const texto = String(c.esperando_texto ?? '').trim();
      const marcarAvisado = () => this.db.from('bot_conversaciones')
        .update({ esperando_aviso_en: new Date().toISOString(), esperando_avisos: Number(c.esperando_avisos ?? 0) + 1 })
        .eq('linea', c.linea).eq('telefono', c.telefono).then(() => null, () => null);
      // "gracias", "ok", un pulgar: no hace falta que nadie corra
      if (!pideRespuesta(texto)) { await marcarAvisado(); continue; }
      const minutos = Math.round((Date.now() - new Date(c.esperando_desde).getTime()) / 60_000);
      const { data: k } = await this.db.from('bot_contactos')
        .select('nombre, nombre_wa, telefono_real').eq('telefono', c.telefono).maybeSingle();
      const { data: conv } = await this.db.from('bot_conversaciones')
        .select('derivada_motivo, atendida_por, bot_activo, resuelta_en').eq('linea', c.linea).eq('telefono', c.telefono).maybeSingle();
      // con el bot activo y la espera posterior a la última reactivación, es un mensaje para una persona
      // de la casa que el bot no contestó (no_contestar, 21/10/2026): la nota «[para …]» ya está y la
      // charla no está en pausa (lo que llegó durante una pausa sigue con el aviso de siempre)
      const resueltaEn = Date.parse(String((conv as any)?.resuelta_en ?? ''));
      const botActivo = !!conv && (conv as any).bot_activo !== false
        && !(Number.isFinite(resueltaEn) && Date.parse(String(c.esperando_desde)) <= resueltaEn);
      // el aviso dice la verdad: casi siempre la pausó un mensaje desde el teléfono, no hay nadie atendiendo
      const porque = botActivo ? 'El bot no lo contestó porque es para una persona de la casa'
        : /tel[eé]fono/i.test(String((conv as any)?.derivada_motivo ?? ''))
        ? 'La charla quedó en pausa porque alguien escribió desde el teléfono de la línea'
        : (conv as any)?.atendida_por ? 'La charla la tomó una persona desde el panel' : 'La charla está en pausa';
      const quien = String((k as any)?.nombre ?? (k as any)?.nombre_wa ?? '').trim()
        || bonitoTelefono((k as any)?.telefono_real ?? '') || bonitoTelefono(c.telefono) || SIN_NOMBRE;
      // con más de una línea, el aviso dice a qué número escribió (6/10/2026)
      const deLinea = await this.deLaLinea(c.linea);
      const aviso = botActivo
        ? `⏳ ${quien}${deLinea} escribió hace ${minutos >= 60 ? `${Math.round(minutos / 60)} h` : `${minutos} min`} y nadie contestó. ${porque}.\n\nDice: "${texto.slice(0, 200)}"\n\nContestale vos.${Number(c.esperando_avisos ?? 0) >= 2 ? '\n(Último aviso por esta charla.)' : ''}`
        : `⏳ ${quien}${deLinea} escribió hace ${minutos >= 60 ? `${Math.round(minutos / 60)} h` : `${minutos} min`} y nadie contestó. ${porque}, así que el bot no habla.\n\nDice: "${texto.slice(0, 200)}"\n\nContestale vos, o reactivá el bot desde el panel de ODB → WhatsApp → REACTIVAR BOT.${Number(c.esperando_avisos ?? 0) >= 2 ? '\n(Último aviso por esta charla.)' : ''}`;
      // con el bot activo la nota «[para …]» ya la dejó el silencio: no se duplica
      if (!botActivo) {
        await this.db.from('bot_notas_equipo')
          .insert({ linea: c.linea, telefono: c.telefono, nota: `[esperando] ${texto.slice(0, 280)}` })
          .then(() => null, () => null);
      }
      // sin WhatsApp: queda la nota y se marca como avisada, así no se repite cada 5 min
      if (!avisoEsperaPorWhatsapp()) { await marcarAvisado(); continue; }
      const env: any = admin ? await this.enviarPorWhatsapp({ to: admin, text: aviso, kind: 'aviso-interno' } as any).catch(() => ({ enviado: false })) : { enviado: false };
      this.log.warn(`charla en pausa sin atender: ${quien} hace ${minutos} min · aviso ${env?.enviado ? 'enviado' : 'NO salió'}`);
      // si el aviso no salió (WhatsApp caído), no se gasta: se reintenta en la próxima vuelta
      if (env?.enviado) await marcarAvisado();
    }
  }

  // Cada minuto: despacha los mensajes programados que ya vencieron.
  // (10/10/2026, revisión de la tanda 1) Mientras una pasada sigue corriendo (WAHA lento), la
  // siguiente se saltea: los pendientes no se reservan y el mismo recordatorio salía dos veces
  // (antes lo tapaba la puerta de «mensaje repetido», que se sacó)
  @Cron('0 * * * * *', { waitForCompletion: true })
  async despacharProgramados() {
    // difusiones programadas que llegaron a su hora: se reclaman de a una
    // (update condicional) para no despachar dos veces
    const { data: dueDif } = await this.db.from('responde_difusiones')
      .select('id').is('despachada_en', null).not('programada_para', 'is', null)
      .lte('programada_para', new Date().toISOString()).limit(5);
    for (const d of (dueDif ?? []) as any[]) {
      const { data: mia } = await this.db.from('responde_difusiones')
        .update({ despachada_en: new Date().toISOString() })
        .eq('id', d.id).is('despachada_en', null).select('id');
      if (mia?.length) {
        this.log.log(`difusión programada ${d.id}: hora cumplida, despachando`);
        this.despacharDifusion(d.id).catch((e) => this.log.warn(`difusión ${d.id}: ${e?.message ?? e}`));
      }
    }
    const { data: pend } = await this.db.from('mensajes_programados').select('*')
      .is('enviado_en', null).is('cancelado_en', null).lte('enviar_en', new Date().toISOString()).limit(50);
    let ok = 0, mal = 0;
    const bloqueados = (pend ?? []).length ? await this.bloqueadosEnResponde() : null;
    for (const m of (pend ?? []) as any[]) {
      // a una persona bloqueada en RESPONDE no le sale nada (16/11/2026)
      if (await this.telefonoBloqueado(m.telefono, bloqueados)) {
        await this.db.from('mensajes_programados').update({ cancelado_en: new Date().toISOString(), error: 'la persona está bloqueada en RESPONDE' }).eq('id', m.id);
        continue;
      }
      // por la línea en que se programó (6/10/2026: salía siempre por la principal)
      const r = await this.enviarPorWhatsapp({ to: m.telefono, text: m.texto, referencia: `programado/${m.id}`, linea: m.linea });
      if (r.enviado) { ok++; await this.db.from('mensajes_programados').update({ enviado_en: new Date().toISOString() }).eq('id', m.id); }
      else { mal++; await this.db.from('mensajes_programados').update({ error: r.motivo ?? 'no se pudo enviar' }).eq('id', m.id); }
    }
    return { despachados: ok, fallidos: mal };
  }

  // Difusión: mismo mensaje a muchos. Se despacha con pausa entre envíos
  // (WhatsApp corta números que disparan en ráfaga) y queda registro por
  // destinatario. Solo a quien dio permiso, salvo que se pida explícitamente.
  async crearDifusion(dto: { linea?: string; titulo?: string; texto: string; imagenUrl?: string; telefonos: string[]; usuarioId?: string; programadaPara?: string }) {
    // los números de las líneas de la casa no reciben difusiones: una línea le
    // escribiría a la otra (revisión 6/10/2026; igual la que recibe ya no contesta)
    const deLaCasa = (await this.numerosDeLaCasa(false).catch(() => ({ lineas: new Set<string>() }))).lineas;
    const tels = Array.from(new Set((dto.telefonos ?? []).map((t) => String(t).replace(/\D/g, '')).filter((t) => t.length >= 10 && !deLaCasa.has(t.slice(-10)))));
    if (!tels.length) throw new BadRequestException('No hay destinatarios');
    // Tope de tanda: WhatsApp corta números que disparan masivo. Las campañas
    // grandes salen en tandas de hasta 300 por día — la pantalla filtra "sin
    // difusiones previas", así la tanda de mañana trae a los siguientes.
    if (tels.length > 300) {
      throw new BadRequestException(
        `Son ${tels.length} destinatarios y el tope por tanda es 300 (cuida que WhatsApp no bloquee la línea). Mandá esta tanda con los primeros 300 y repetí mañana: el filtro "sin difusiones previas" te trae a los que faltan.`,
      );
    }
    if (!dto.texto?.trim() && !dto.imagenUrl) throw new BadRequestException('La difusión está vacía');
    // programada: queda visible en la pantalla y el cron la despacha a su hora
    const programada = dto.programadaPara ? new Date(dto.programadaPara) : null;
    if (programada && isNaN(programada.getTime())) throw new BadRequestException('La fecha programada no se entiende');
    const esFutura = !!programada && programada.getTime() > Date.now() + 60_000;

    // la difusión sale por la línea elegida en el panel; sin elegir, la principal (6/10/2026)
    const linea = await this.lineaDelPanel(dto.linea);
    const { data: d, error } = await this.db.from('responde_difusiones').insert({
      linea, titulo: dto.titulo ?? null,
      texto: dto.texto ?? '', imagen_url: dto.imagenUrl ?? null, creado_por: dto.usuarioId ?? null, total: tels.length,
      programada_para: esFutura ? programada!.toISOString() : null,
      despachada_en: esFutura ? null : new Date().toISOString(),
    }).select('id').single();
    if (error) throw new BadRequestException(error.message);
    await this.db.from('responde_difusiones_destinatarios').insert(tels.map((t) => ({ difusion_id: d.id, telefono: t })));
    if (esFutura) return { difusionId: d.id, total: tels.length, programadaPara: programada!.toISOString() };
    // se despacha en segundo plano; la pantalla consulta el avance
    this.despacharDifusion(d.id).catch((e) => this.log.warn(`difusión ${d.id}: ${e?.message ?? e}`));
    return { difusionId: d.id, total: tels.length };
  }

  private async despacharDifusion(id: string) {
    const { data: d } = await this.db.from('responde_difusiones').select('*').eq('id', id).single();
    const { data: dest } = await this.db.from('responde_difusiones_destinatarios').select('telefono').eq('difusion_id', id).eq('estado', 'pendiente');
    let ok = 0, mal = 0;
    // a una persona bloqueada en RESPONDE no le llega la difusión (16/11/2026)
    const bloqueados = await this.bloqueadosEnResponde();
    for (const x of (dest ?? []) as any[]) {
      if (bloqueados?.has(String(x.telefono ?? '').replace(/\D/g, ''))) {
        mal++;
        await this.db.from('responde_difusiones_destinatarios').update({ estado: 'fallido', error: 'la persona está bloqueada en RESPONDE' }).eq('difusion_id', id).eq('telefono', x.telefono);
        continue;
      }
      const r = await this.enviarPorWhatsapp({ to: x.telefono, text: d.texto || null, imagenUrl: d.imagen_url ?? null, referencia: `difusion/${id}`, linea: d.linea });
      if (r.enviado) { ok++; await this.db.from('responde_difusiones_destinatarios').update({ estado: 'enviado', enviado_en: new Date().toISOString() }).eq('difusion_id', id).eq('telefono', x.telefono); }
      else { mal++; await this.db.from('responde_difusiones_destinatarios').update({ estado: 'fallido', error: r.motivo ?? null }).eq('difusion_id', id).eq('telefono', x.telefono); }
      await this.db.from('responde_difusiones').update({ enviados: ok, fallidos: mal }).eq('id', id);
      // pausa entre envíos, como una persona: 2-4 s en tandas chicas; en
      // tandas grandes (contactos fríos) 8-15 s — la línea vale más que la prisa
      const grande = ((dest ?? []) as any[]).length > 50;
      await new Promise((r) => setTimeout(r, grande ? 8000 + Math.random() * 7000 : 2000 + Math.random() * 2000));
    }
    await this.db.from('responde_difusiones').update({ terminada_en: new Date().toISOString() }).eq('id', id);
  }

  // Listas de difusión guardadas (General ODB, zonas, Degustación): la
  // pantalla las ofrece como punto de partida para armar cada tanda.
  async listasDifusion() {
    const { data: listas, error } = await this.db.from('responde_listas').select('id, nombre, descripcion').order('nombre');
    if (error) throw new BadRequestException(error.message);
    const salida = [] as any[];
    for (const l of (listas ?? []) as any[]) {
      const { count } = await this.db.from('responde_listas_miembros').select('telefono', { count: 'exact', head: true }).eq('lista_id', l.id);
      salida.push({ ...l, miembros: count ?? 0 });
    }
    return salida;
  }

  // Los teléfonos de una lista, en formato WhatsApp (549...). Paginado: el
  // tope silencioso de 1.000 filas dejaría media lista afuera.
  async listaTelefonos(id: string) {
    const tels: string[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await this.db.from('responde_listas_miembros').select('telefono').eq('lista_id', id).range(desde, desde + 999);
      if (error) throw new BadRequestException(error.message);
      for (const m of (data ?? []) as any[]) {
        const d = String(m.telefono).replace(/\D/g, '');
        tels.push(d.startsWith('549') ? d : '549' + d);
      }
      if (!data || data.length < 1000) break;
    }
    return { telefonos: tels };
  }

  // Una programada se puede cancelar mientras no haya salido
  async cancelarDifusion(id: string) {
    const { data, error } = await this.db.from('responde_difusiones')
      .delete().eq('id', id).is('despachada_en', null).select('id');
    if (error) throw new BadRequestException(error.message);
    if (!data?.length) throw new BadRequestException('Esa difusión ya salió o no existe: no se puede cancelar');
    return { cancelada: true };
  }

  async difusiones() {
    const { data } = await this.db.from('responde_difusiones').select('*').order('creado_en', { ascending: false }).limit(30);
    return data ?? [];
  }

  // Base a la que se puede difundir: quien dio permiso y tiene teléfono
  async baseDifundible() {
    const { data } = await this.db.from('base_difundible').select('*').order('gastado', { ascending: false }).limit(2000);
    return data ?? [];
  }

  // TODA PAUSA VENCE SOLA (16/10/2026 la del teléfono; 3/12/2026 todas, ver pausa.ts). Cada 15
  // segundos: las charlas en pausa cuyo plazo pasó vuelven al bot, acá y en la app, y el bot retoma
  // lo que quedó sin contestar (retomarDespuesDeLaPausa). Antes solo volvían las del teléfono: las
  // derivaciones y los archivos tenían plazo anotado y nadie lo miraba. No le saca el silencio al
  // contacto (eso es devolverAlBot, a mano): un silenciado sigue callado aunque la charla vuelva.
  private reanudando = false;
  // cada 15 segundos (3/12/2026): con la pausa de un minuto, mirar una vez por minuto la estiraba a dos
  @Cron('*/15 * * * * *')
  async reanudarPausasVencidas() {
    if (this.reanudando) return;
    this.reanudando = true;
    try {
      const { data } = await this.db.from('bot_conversaciones')
        .select('linea, telefono, derivacion_vence_en')
        .eq('bot_activo', false)
        .not('derivacion_vence_en', 'is', null).lte('derivacion_vence_en', new Date().toISOString())
        .order('derivacion_vence_en', { ascending: true })
        .limit(50);
      for (const c of (data ?? []) as any[]) {
        // solo si nadie volvió a escribir (eso corre el plazo) ni la pausó otra vez mientras tanto
        const r = await this.volverAlBot(c.linea, c.telefono, null, { soloSiVence: c.derivacion_vence_en });
        if (r.reactivada) this.log.log(`charla ${c.telefono} (${c.linea}): venció la pausa (${r.motivoPausa ?? 'sin motivo'}), el bot vuelve a atender`);
      }
    } catch (e) {
      this.log.warn(`no pude reanudar las pausas vencidas: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.reanudando = false;
    }
  }

  /**
   * UNA sola forma de devolverle la charla al bot (3/12/2026): por vencimiento, a mano desde el
   * panel o desde la app. Se toma con un update condicional (dos procesos no la devuelven dos
   * veces), se copia a la app y el bot retoma lo que quedó sin contestar, sin esperarlo.
   * `motivo` null = venció sola (se anota «· el bot volvió solo» sobre el motivo de la pausa).
   */
  async volverAlBot(linea: string, telefono: string, motivo: string | null, opciones: { soloSiVence?: string; usuarioId?: string | null; avisarAResponde?: boolean } = {}) {
    const { data: conv } = await this.db.from('bot_conversaciones')
      .select('bot_activo, derivada_motivo, esperando_desde').eq('linea', linea).eq('telefono', telefono).maybeSingle();
    if (!conv || (conv as any).bot_activo !== false) return { reactivada: false, motivoPausa: null as string | null };
    const motivoPausa: string | null = (conv as any).derivada_motivo ?? null;
    const cambio: Record<string, unknown> = {
      bot_activo: true, resuelta_en: new Date().toISOString(), derivacion_vence_en: null,
      atendida_por: opciones.usuarioId ?? null,
      derivada_motivo: motivo == null ? motivoAlVolver(motivoPausa) : `${motivoPausa ?? ''} · ${motivo}`.replace(/^ · /, ''),
    };
    let q = this.db.from('bot_conversaciones').update(cambio).eq('linea', linea).eq('telefono', telefono).eq('bot_activo', false);
    if (opciones.soloSiVence) q = q.eq('derivacion_vence_en', opciones.soloSiVence);
    const { data: tocadas, error } = await q.select('telefono');
    if (error) throw new BadRequestException(error.message);
    if (!tocadas?.length) return { reactivada: false, motivoPausa };
    if (opciones.avisarAResponde !== false) await this.respondeReactivar(telefono, linea).catch(() => null);
    // sin esperarlo: un turno del modelo tarda, y el reloj sigue con las demás charlas
    this.retomarDespuesDeLaPausa(linea, telefono, { esperandoDesde: (conv as any).esperando_desde ?? null, motivoPausa })
      .catch((e: any) => this.log.warn(`charla ${telefono} (${linea}): no pude retomar lo que quedó sin contestar (${e?.message ?? e})`));
    return { reactivada: true, motivoPausa };
  }

  // AL VOLVER, RETOMA (Leandro, 3/12/2026: «que si Jaqui interrumpe una conversación al bot y
  // sale el bot, pueda continuarla con contexto»). Lo que el cliente escribió mientras lo atendía
  // una persona desde el teléfono, y nadie le contestó, el bot lo contesta ahora, con toda la
  // charla delante (lo que dijo la persona incluido). Si era un «gracias», algo personal para
  // ella o un proveedor, el turno se calla como con cualquier mensaje. Solo en las líneas de
  // pedidos y de 8 a 22: de noche queda para cuando el cliente vuelva a escribir.
  // También cuando una persona vuelve a prender una charla apagada sin haber contestado lo que
  // quedó: cuenta desde que el cliente empezó a esperar (las apagadas no vuelven solas, 4/12/2026).
  async retomarDespuesDeLaPausa(linea: string, telefono: string, opciones: { esperandoDesde?: string | null; motivoPausa?: string | null } = {}) {
    if (!enHorarioDeMensajes()) return { retomado: false, motivo: 'fuera de horario (de 8 a 22)' };
    if ((await this.lineas.tipo(linea)) !== 'pedidos') return { retomado: false, motivo: 'no es una línea de pedidos' };
    if ((await this.lineas.config(linea))?.bot_activo === false) return { retomado: false, motivo: 'bot apagado en la línea' };
    const { data: conv } = await this.db.from('bot_conversaciones').select('mensajes, bot_activo, esperando_desde').eq('linea', linea).eq('telefono', telefono).maybeSingle();
    if (!conv || (conv as any).bot_activo === false) return { retomado: false, motivo: 'la charla sigue pausada' };
    const historial: any[] = Array.isArray((conv as any).mensajes) ? (conv as any).mensajes : [];
    const pendientes = loQueQuedoSinContestar(historial, Date.now(), opciones.esperandoDesde ?? (conv as any).esperando_desde ?? null);
    if (!pendientes.length) return { retomado: false, motivo: 'no quedó nada sin contestar' };
    // bloqueada en RESPONDE: no se le contesta nada (como a cualquier mensaje suyo)
    const destino = telefono.length >= 14 ? `${telefono}@lid` : telefono;
    if (await this.respondeBloqueado((await this.identidadResponde(destino)).waId).catch(() => false)) return { retomado: false, motivo: 'bloqueada en RESPONDE' };
    // ¿la pausa la atendió una persona (escribió desde el teléfono o el panel) o nadie?
    const ultimoDeLaCasa = [...historial].reverse().find((m) => m?.role === 'assistant');
    const sinPersona = !(ultimoDeLaCasa?.de === 'telefono' || ultimoDeLaCasa?.de === 'persona');
    // la foto o el PDF que mandó en la pausa (el último): con su enlace, un comprobante llega a cobranzas con el archivo
    const archivoUrl = [...pendientes.join('\n').matchAll(/\[adjunto sin leer: (https?:\/\/[^\]\s]+)\]/g)].map((x) => x[1]).pop();
    this.log.log(`charla ${telefono} (${linea}): el bot retoma ${pendientes.length} mensaje(s) que quedaron sin contestar en la pausa${sinPersona ? ' (nadie la atendió)' : ''}`);
    // como cualquier respuesta: piensa tras 60 s de silencio del cliente y manda a los 75 (11/12/2026).
    // Si escribe mientras tanto, lo atiende la ráfaga y charla() de la retoma se calla sola.
    await this.esperarLaDemora(telefono, esperaDeRafaga().esperaMs);
    const r: any = await this.charla({ linea, telefono, mensaje: pendientes.join('\n'), ...(archivoUrl ? { archivoUrl } : {}), retoma: { mensajes: pendientes, sinPersona, motivoPausa: opciones.motivoPausa ?? null } });
    const respuesta = typeof r?.respuesta === 'string' ? r.respuesta.trim() : '';
    if (!respuesta) {
      this.log.log(`charla ${telefono} (${linea}): retomada sin nada que decir (${r?.motivo ?? 'silencio'})`);
      return { retomado: true, respuesta: null, motivo: r?.motivo ?? 'silencio' };
    }
    // por el mismo camino que «Al bot» de la caja: con tarjeta si es una lista, y a RESPONDE
    const envio: any = await this.enviarConTarjeta(destino, telefono, { ...r, respuesta }, linea).catch((e: any) => ({ enviado: false, motivo: e?.message ?? String(e) }));
    await this.respondeRegistrar(destino, null, '', respuesta).catch(() => null);
    if (envio?.enviado === false) {
      await this.db.from('bot_notas_equipo').insert({ linea, telefono, nota: `[no entregado] El bot retomó la charla después de la pausa pero WhatsApp no lo mandó (${envio?.motivo ?? 'sin motivo'}): ${respuesta.slice(0, 300)}` }).then(() => null, () => null);
    }
    return { retomado: true, respuesta, enviado: envio?.enviado !== false };
  }

  // Volver a manos del bot a mano, desde el panel o la app embebida (el tema se resolvió). Además
  // de volver, le saca el silencio al contacto (reactivar desde el panel es «que lo atienda el bot»).
  async devolverAlBot(linea: string, telefono: string, usuarioId?: string) {
    const r = await this.volverAlBot(linea, telefono, 'reactivada desde el panel', { usuarioId: usuarioId ?? null });
    // si ya atendía el bot, igual se alinea la app (podía haber quedado en «Vos»)
    if (!r.reactivada) await this.respondeReactivar(telefono, linea).catch(() => null);
    await this.limpiarEspera(linea, String(telefono).replace(/\D/g, ''));
    // reactivar desde el panel también saca el silencio del contacto
    const { data: k } = await this.db.from('bot_contactos').select('etiquetas').eq('telefono', String(telefono).replace(/\D/g, '')).maybeSingle();
    if (esSilenciado((k as any)?.etiquetas)) {
      await this.db.from('bot_contactos').update({ etiquetas: ((k as any).etiquetas as string[]).filter((e) => e !== 'silenciado') }).eq('telefono', String(telefono).replace(/\D/g, ''));
    }
    return { ok: true, botActivo: true };
  }

  async borrarConversacion(linea: string, telefono: string) {
    const tel = (telefono ?? '').replace(/\D/g, '');
    if (!tel) throw new BadRequestException('Falta el teléfono');
    await this.db.from('bot_conversaciones').delete().eq('linea', linea).eq('telefono', tel);
    return { ok: true };
  }

  // ---------- RESPONDE: bandeja del empleado virtual ----------

  // Lista de conversaciones reales (WhatsApp y simulador) para la bandeja
  async conversaciones() {
    const { data } = await this.db
      .from('bot_conversaciones')
      .select('linea, telefono, mensajes, actualizado_en, tokens, bot_activo, derivada_en, derivada_motivo, resuelta_en, leida_en')
      .order('actualizado_en', { ascending: false })
      .limit(100);
    // nombres de los clientes conocidos, en una sola consulta
    const telefonos = ((data ?? []) as any[]).map((c) => c.telefono);
    const nombres = new Map<string, string>();
    const reales = new Map<string, string>();
    const agenda = new Map<string, string>();
    const equipo = new Set<string>();
    if (telefonos.length) {
      const { data: cts } = await this.db.from('bot_contactos').select('telefono, telefono_real, nombre_wa, es_equipo').in('telefono', telefonos);
      for (const c of (cts ?? []) as any[]) {
        if (c.telefono_real) reales.set(String(c.telefono), String(c.telefono_real));
        if (c.nombre_wa) agenda.set(String(c.telefono), c.nombre_wa);
        if (c.es_equipo) equipo.add(String(c.telefono));
      }
      const claves = [...new Set([...telefonos, ...reales.values()])];
      const { data: cls } = await this.db.from('clientes').select('telefono, nombre').in('telefono', claves);
      const porTel = new Map<string, string>();
      for (const c of (cls ?? []) as any[]) if (c.nombre) porTel.set(String(c.telefono), c.nombre);
      for (const t of telefonos) {
        const n = porTel.get(String(t)) ?? (reales.get(String(t)) ? porTel.get(reales.get(String(t))!) : undefined) ?? agenda.get(String(t));
        if (n) nombres.set(String(t), n);
      }
    }
    return ((data ?? []) as any[]).map((c) => {
      const msjs = Array.isArray(c.mensajes) ? c.mensajes : [];
      const ultimo = msjs[msjs.length - 1];
      const texto = typeof ultimo?.content === 'string'
        ? ultimo.content
        : Array.isArray(ultimo?.content)
          ? (ultimo.content.find((b: any) => b.type === 'text')?.text ?? '')
          : '';
      return {
        linea: c.linea,
        telefono: c.telefono,
        nombre: nombres.get(String(c.telefono)) ?? null,
        telefonoReal: reales.get(String(c.telefono)) ?? (/^549\d{10}$/.test(String(c.telefono)) ? String(c.telefono) : null),
        esEquipo: equipo.has(String(c.telefono)),
        actualizado_en: c.actualizado_en,
        tokens: Number(c.tokens || 0),
        turnos: msjs.length,
        ultimo: String(texto).slice(0, 140),
        ultimoRol: ultimo?.role ?? null,
        // el bot está pausado en esta charla (la atiende una persona)
        pausada: c.bot_activo === false,
        derivada: !!c.derivada_en && !c.resuelta_en,
        derivadaMotivo: c.derivada_motivo ?? null,
        // último mensaje del cliente posterior a la última lectura del equipo
        sinLeer: ultimo?.role === 'user' && (!c.leida_en || new Date(c.actualizado_en) > new Date(c.leida_en)),
      };
    });
  }

  // Conversación completa, aplanada a burbujas legibles (sin tool_use crudos)
  async conversacionDetalle(linea: string, telefono: string) {
    const { data } = await this.db
      .from('bot_conversaciones')
      .select('mensajes, actualizado_en, tokens')
      .eq('linea', linea)
      .eq('telefono', String(telefono ?? '').replace(/\D/g, ''))
      .maybeSingle();
    const msjs = Array.isArray((data as any)?.mensajes) ? (data as any).mensajes : [];
    const burbujas = msjs
      .map((m: any) => {
        const texto = typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n')
            : '';
        return { rol: m.role, texto: String(texto).trim() };
      })
      .filter((b: any) => b.texto);
    return { burbujas, actualizado_en: (data as any)?.actualizado_en ?? null, tokens: Number((data as any)?.tokens || 0) };
  }

  // Métricas simples del empleado virtual para el tablero RESPONDE
  async resumenResponde() {
    const { data } = await this.db.from('bot_conversaciones').select('mensajes, actualizado_en, tokens');
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    let convs = 0, turnos = 0, tokens = 0, activasHoy = 0;
    for (const c of (data ?? []) as any[]) {
      convs++;
      turnos += Array.isArray(c.mensajes) ? c.mensajes.length : 0;
      tokens += Number(c.tokens || 0);
      if (c.actualizado_en && new Date(c.actualizado_en) >= hoy) activasHoy++;
    }
    return { conversaciones: convs, activasHoy, turnos, tokens };
  }

  // La cava consultable del sommelier: vinos/espumantes reales con stock,
  // filtrados por tipo (según la categoría), cepa y rango de precio.
  async consultarCava(f: {
    tipo?: string;
    cepa?: string;
    precioMin?: number;
    precioMax?: number;
    buscar?: string;
  }, telefono?: string) {
    // La cava tiene ~2.300 etiquetas y Supabase corta en 1.000 filas por consulta:
    // sin paginar, el bot veía la mitad de la cava y decía "no tenemos" de vinos
    // que estaban en góndola (visto en la auditoría con un Gualtallary a $18.330).
    const data: any[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data: pagina, error } = await this.db
        .from('productos')
        .select('id, sku, nombre, descripcion, alias_busqueda, unidades_pack, vendido_por_peso, categoria:categorias!inner(nombre), stock(cantidad, sucursal:sucursales(nombre))')
        .eq('activo', true)
        .or('nombre.ilike.vino%,nombre.ilike.espumante%,nombre.ilike.champagne%', { referencedTable: 'categoria' })
        .order('id')
        .range(desde, desde + 999);
      if (error) throw new BadRequestException(error.message);
      data.push(...(pagina ?? []));
      if (!pagina || pagina.length < 1000) break;
    }

    const norm = (t: string) =>
      (t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const tipo = norm(f.tipo ?? 'cualquiera');
    const filtroTipo: Record<string, (cat: string) => boolean> = {
      tinto: (c) => c.includes('tinto'),
      blanco: (c) => c.includes('blanco'),
      rosado: (c) => c.includes('rosado') || c.includes('rose'),
      espumante: (c) => c.includes('espumante') || c.includes('champagne'),
    };

    let vinos = (data ?? [])
      .map((p: any) => ({
        id: p.id,
        sku: p.sku,
        nombre: p.nombre,
        unidades_pack: p.unidades_pack,
        vendido_por_peso: p.vendido_por_peso,
        descripcion: p.descripcion ?? null,
        alias: p.alias_busqueda ?? null,
        categoria: p.categoria?.nombre ?? '',
        stockTotal: (p.stock ?? []).reduce((s: number, r: any) => s + Number(r.cantidad), 0),
        // en qué sucursal hay: el bot tiene que poder decirlo sin inventar
        sucursales: (p.stock ?? []).filter((r: any) => Number(r.cantidad) > 0).map((r: any) => `${(r.sucursal?.nombre ?? '').replace(/^Suc /, '')} (${Number(r.cantidad)})`).join(', '),
      }))
      .filter((p) => p.stockTotal > 0);

    if (filtroTipo[tipo]) vinos = vinos.filter((p) => filtroTipo[tipo](norm(p.categoria)));
    if (f.cepa) {
      const cepa = norm(f.cepa);
      vinos = vinos.filter((p) => norm(p.categoria).includes(cepa) || norm(p.nombre).includes(cepa));
    }
    if (f.buscar) {
      // por palabras (no frase exacta) y sobre nombre + descripción + alias: así
      // "gualtallary", "catena", "las perdices" encuentran lo que hay aunque el
      // cliente lo escriba en otro orden
      const palabras = norm(f.buscar).split(/\s+/).filter((w) => w.length >= 3);
      if (palabras.length) {
        vinos = vinos.filter((p) => {
          const pajar = norm(`${p.nombre} ${p.descripcion ?? ''} ${p.alias ?? ''}`);
          return palabras.every((w) => pajar.includes(w));
        });
      }
    }
    if (!vinos.length) return { items: [], nota: 'No hay etiquetas con stock para ese filtro; probá aflojando cepa o tipo.' };

    // precios reales (con promos vigentes) en un solo viaje
    const precios = await this.preciosDelCliente(vinos.map((p) => p.id), telefono);
    const precioPor = new Map<string, any>((precios ?? []).map((r: any) => [r.producto_id, r]));

    const min = Number(f.precioMin ?? 0);
    const max = Number(f.precioMax ?? Infinity);
    const filtrados = vinos
      .map((p) => {
        const pr = precioPor.get(p.id);
        const precio = Number(pr?.precio_final ?? 0);
        const desc = String(p.descripcion ?? '').replace(/\s+/g, ' ').trim();
        return this.sinNulos({
          sku: p.sku,
          nombre: p.nombre,
          categoria: p.categoria,
          ...presentacionProducto(p),
          // la ficha, recortada: es lo único que el bot puede afirmar del vino
          ficha: desc ? (desc.length > 220 ? desc.slice(0, 217) + '…' : desc) : null,
          precio,
          precioEfectivo: precio > 0 && tieneDescuentoEfectivo(p.categoria) ? conDescuentoEfectivo(precio) : null,
          promo: pr?.descuento_nombre ? `${pr.descuento_nombre} (antes $${Math.round(pr.precio_lista)})` : null,
          disponible: true,
        }) as any;
      })
      .filter((p) => p.precio > 0 && p.precio >= min && p.precio <= max)
      // de mayor a menor: lo mejor del presupuesto arriba
      .sort((a, b) => b.precio - a.precio);
    const items = filtrados.slice(0, 20);

    return { items, total_en_cava_para_el_filtro: filtrados.length, ...(filtrados.length > items.length ? { nota: `Se muestran 20 de ${filtrados.length}: afiná cepa/precio si hace falta.` } : {}) };
  }

  // El cliente conoce el código (DOM-XXXXXX / RET-XXXXXX), no el id. Y solo ve
  // pedidos PROPIOS (del teléfono del chat): nadie averigua el pedido de otro
  // adivinando un código. Sin referencia, devuelve los últimos pedidos del cliente.
  async estadoPedido(ref: string, telefono?: string) {
    const r = String(ref ?? '').trim();
    if (telefono) {
      const ident = await this.identificarCliente(telefono);
      // los pedidos de la web o la app hechos sin cuenta quedan con el WhatsApp que dejó el
      // cliente (contacto_telefono): también son suyos (11/12/2026, la tienda web nueva)
      // con @lid, el número real está en bot_contactos (26/11/2026)
      const { data: contacto } = await this.db.from('bot_contactos').select('telefono_real').eq('telefono', telefono).maybeSingle();
      const tel = celularWhatsapp(String((contacto as any)?.telefono_real || telefono));
      const porTelefono = /^549\d{10}$/.test(tel) ? tel : null;
      const clienteId = ident.existe && ident.clienteId ? String(ident.clienteId) : null;
      if (!clienteId && !porTelefono) return { pedidos: [], aviso: 'Este teléfono no tiene pedidos registrados.' };
      const esUuid = /^[0-9a-f-]{36}$/i.test(r);
      let q = this.db
        .from('pedidos')
        .select('id, estado, total, qr_retiro, canal, destino_direccion, creado_en, listo_en, en_camino_en, entregado_en, items:pedidos_items(cantidad, producto:productos(nombre))');
      q = clienteId && porTelefono
        ? q.or(`cliente_id.eq.${clienteId},contacto_telefono.eq.${porTelefono}`)
        : clienteId ? q.eq('cliente_id', clienteId) : q.eq('contacto_telefono', porTelefono as string);
      q = q.order('creado_en', { ascending: false }).limit(5);
      if (r) q = esUuid ? q.eq('id', r) : q.eq('qr_retiro', r.toUpperCase());
      const { data } = await q;
      const xs = (data ?? []) as any[];
      if (!xs.length) return { pedidos: [], aviso: r ? `No hay ningún pedido ${r} de este cliente (revisá el código con el cliente).` : 'Este cliente no tiene pedidos.' };
      return {
        pedidos: xs.map((p) => ({
          codigo: p.qr_retiro ?? null,
          estado: p.estado,
          total: Number(p.total),
          modalidad: p.canal === 'domicilio' ? 'envío' : 'retiro',
          direccion: p.destino_direccion ?? null,
          creado: p.creado_en,
          listo: p.listo_en ?? null,
          enCamino: p.en_camino_en ?? null,
          entregado: p.entregado_en ?? null,
          items: (p.items ?? []).map((i: any) => `${i.cantidad}x ${i.producto?.nombre ?? ''}`.trim()),
        })),
      };
    }
    const p: any = await this.pedidos.obtener(r).catch(() => null);
    if (!p) throw new BadRequestException('No existe el pedido');
    return {
      pedidoId: p.id,
      estado: p.estado,
      total: Number(p.total),
      codigoRetiro: p.qr_retiro ?? null,
      items: (p.items ?? []).map((i: any) => ({ cantidad: i.cantidad, nombre: i.producto?.nombre ?? null })),
    };
  }

  // --- Línea PROVEEDORES ---

  // El proveedor manda la factura por WhatsApp (foto/PDF en base64). La IA la
  // extrae y queda en la cola de revisión: un humano la confirma en el panel y
  // recién ahí se mueve stock (nunca automático desde una foto).
  async recibirFactura(dto: { telefono?: string; archivoBase64: string; mimeType: string }) {
    if (!dto.archivoBase64) throw new BadRequestException('Falta el archivo (base64)');
    const buffer = Buffer.from(dto.archivoBase64, 'base64');
    const extraccion = await this.listas.analizarComprobanteFoto({ buffer, mimetype: dto.mimeType, originalname: dto.mimeType.includes('pdf') ? 'f.pdf' : 'f.jpg' });

    const { data, error } = await this.db
      .from('recepciones_bot')
      .insert({
        telefono: dto.telefono ? dto.telefono.replace(/\D/g, '') : null,
        proveedor_id: (extraccion as any).proveedor?.match?.id ?? null,
        proveedor_detectado: (extraccion as any).proveedor?.detectado?.nombre ?? null,
        extraccion,
        con_match: (extraccion as any).conMatch ?? 0,
        total: (extraccion as any).impuestos?.total ? Math.round(Number((extraccion as any).impuestos.total)) : null,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);

    const e: any = extraccion;
    return {
      recepcionId: data.id,
      proveedor: e.proveedor?.match ? e.proveedor.match.razon_social : e.proveedor?.detectado?.nombre ?? 'no identificado',
      proveedorEnSistema: !!e.proveedor?.match,
      comprobante: e.comprobante?.numero ?? null,
      total: e.impuestos?.total ?? null,
      renglones: e.total,
      conMatch: e.conMatch,
      // mensaje sugerido para que el bot le confirme la recepción al proveedor
      mensaje: `Recibimos su factura ${e.comprobante?.numero ?? ''} por $${Math.round(Number(e.impuestos?.total ?? 0)).toLocaleString('es-AR')}. Queda registrada para revisión. Gracias.`,
    };
  }
}
