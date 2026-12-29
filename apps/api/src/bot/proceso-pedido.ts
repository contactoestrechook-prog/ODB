import { aceptaElResumen, contieneMonto, nombreDeQuienRetira } from './cierre-con-dato';
import { esNombreDePersona } from '../comun/nombre-persona';

export { esNombreDePersona };
// ============================================================
// EL PEDIDO POR WHATSAPP EN CUATRO PASOS (Leandro, 3/12/2026, con CANDADO: proceso-pedido.spec.ts
// frena la publicación si se rompe).
// «Llega el pedido, lo analiza. Si hay un faltante, lo dice de entrada: de esto no tengo. Después
// pasa el pedido. Una vez que pasa el pedido, cuando el cliente dice OK, lo da por listo,
// terminado, y lo pasa adentro. Basta de tanta comunicación y basta de tanta charla. Más corto,
// más conciso.»
//   1) llega el pedido → se cotiza entero en ese turno (preparar_pedido), sin preguntar nada;
//   2) lo que no hay va arriba del resumen, en una línea («De esto no tengo: …»);
//   3) el resumen va una sola vez: lista con precios, total, entrega y «¿Lo confirmo?»;
//   4) el OK lo confirma y entra al sistema: «Listo, pedido X confirmado.»
// El nombre que el cliente no dijo lo completa entregaPorDefecto (su ficha, su último envío o su
// WhatsApp). Si retira o se lo enviamos NO se supone (Juan Pablo y Leandro, 12/12/2026: «debería
// consultarle si es para envío o pick up, no asumirlo»; «que pregunte antes de generar el ticket»):
// el resumen lo pregunta en su última línea en vez de «¿Lo confirmo?», y lo que contesta confirma el
// pedido.
// EL NOMBRE, SI NO SE SABE, TAMBIÉN (Leandro, 13/12/2026: «necesito que les aparezca el nombre del
// cliente y además el número de teléfono, porque si no se nos complica mucho al momento de tomar y de
// entregar los pedidos»). Cuando no había ninguno, el sistema anotaba el teléfono como si fuera el
// nombre: 6 de las últimas 10 picadas le llegaron a fiambrería como «Retira: 11 5782-0991». Un
// teléfono no es un nombre (esNombreDePersona); sin nombre, el resumen termina en «¿A nombre de quién
// lo anoto?» en vez de «¿Lo confirmo?», y lo que contesta confirma el pedido. Se pregunta una sola
// vez por cliente: el nombre queda en su ficha. Sigue sin sumar vueltas: es la misma única pregunta.
// Reemplaza la lista sin precios «hasta que el pedido esté completo» (10/10 y 2/12/2026).
// ============================================================

export type EntregaDada = {
  tipo?: string | null;
  nombre?: string | null;
  direccion?: string | null;
  ultimoEnvio?: { direccion: string; nombre?: string | null } | null;
  nombreFicha?: string | null;
  nombreWhatsapp?: string | null;
};

const direccionValida = (d: string) => /[a-záéíóúñ]/i.test(d) && /\d/.test(d);
const nombreUsable = (n: string | null | undefined) => (esNombreDePersona(n) ? String(n).trim() : '');
// el de WhatsApp, además, sin un teléfono adentro («Cliente 1155554444»): como hasta ahora
const nombreDeWhatsappUsable = (n: string | null | undefined) => (/\d{6,}/.test(String(n ?? '')) ? '' : nombreUsable(n));

/** La pregunta cuando no se sabe a nombre de quién va el pedido (13/12/2026). */
export const PREGUNTA_EL_NOMBRE = '¿A nombre de quién lo anoto?';

/**
 * Retiro o envío, a nombre de quién y a qué dirección, con lo que dijo el cliente: envío pedido sin
 * dirección → la del último envío (si no hay, SIGUE SIENDO ENVÍO y el resumen le pide la dirección);
 * nada dicho → tipo '' (el resumen le pregunta si retira o se lo enviamos, con su último envío como
 * sugerida); nombre → el dicho, el de la ficha, el del último envío o el de su WhatsApp.
 *
 * LO QUE PIDIÓ NO SE DA VUELTA (12/12/2026, Leandro: «arreglar sin parches, desde la base»). Antes
 * un envío sin dirección pasaba a retiro sin decir nada: Nadina pidió «para Delivery», el resumen
 * dijo «Retiro en la sucursal», contestó «Si efectivo» y el pedido entró como PICKUP. Lo mismo el
 * 10/12 (el colegio de Canning: «Pero ahí dice retiro en saín thomas») y dos veces el 12/12.
 */
export function entregaPorDefecto(d: EntregaDada): { tipo: 'pickup' | 'domicilio' | ''; nombre: string; direccion: string; sugerida: string } {
  const ultimo = d.ultimoEnvio?.direccion ? d.ultimoEnvio : null;
  let tipo: 'pickup' | 'domicilio' | '' = d.tipo === 'domicilio' || d.tipo === 'pickup' ? d.tipo : '';
  let direccion = String(d.direccion ?? '').trim();
  let delEnvio = '';
  if (tipo === 'domicilio' && !direccionValida(direccion)) {
    if (ultimo) { direccion = ultimo.direccion; delEnvio = String(ultimo.nombre ?? ''); } else direccion = '';
  }
  // NO DIJO SI RETIRA O SE LO ENVIAMOS (12/12/2026): no se supone nada; el resumen se lo pregunta
  if (!tipo) { direccion = ''; delEnvio = String(ultimo?.nombre ?? ''); }
  if (tipo === 'pickup') direccion = '';
  // (13/12/2026) de cada fuente, solo lo que es un nombre: la ficha de quien compró sin decirlo quedó
  // con su teléfono por nombre, y eso no se vuelve a usar. Sin ninguno queda vacío: el resumen lo pregunta.
  const nombre = nombreUsable(d.nombre) || nombreUsable(d.nombreFicha) || nombreUsable(delEnvio) || nombreDeWhatsappUsable(d.nombreWhatsapp);
  return { tipo, nombre, direccion, sugerida: !tipo && ultimo ? String(ultimo.direccion).trim() : '' };
}

/** La última línea del resumen cuando no dijo si retira o se lo enviamos (12/12/2026). */
export function preguntaRetiraOEnvio(sugerida?: string | null): string {
  const s = String(sugerida ?? '').trim().replace(/\.+$/, '');
  return `¿Lo retirás en la sucursal Saint Thomas o te lo enviamos${s ? ` a ${s}` : ''}?`;
}

/**
 * El nombre que el cliente contesta a «¿A nombre de quién lo anoto?» cuando esa es la última línea
 * del último mensaje del bot: «Marcela», «A nombre de Marcela Gómez», «Soy Juan, gracias». null si el
 * bot no preguntó eso o si lo que escribió no es un nombre y nada más (un «sí», una pregunta, un
 * cambio del pedido, «mi marido»): eso lo lee el modelo. Con el nombre, el pedido se confirma sin
 * pasar por el modelo (bot.service.ts), como el «sí» al «¿Lo confirmo?».
 */
export function nombreQueFaltaba(textoCliente: string, ultimoBot: string): string | null {
  const ultimaLinea = String(ultimoBot ?? '').trim().split('\n').pop()?.trim() ?? '';
  if (ultimaLinea !== PREGUNTA_EL_NOMBRE) return null;
  const t = String(textoCliente ?? '').trim().replace(/[\s,.!]+(?:muchas gracias|gracias|por favor|porfa)[\s.!]*$/i, '').trim();
  if (!t || t.length > 60 || t.includes('\n')) return null;
  if (aceptaElResumen(t).modo === 'si') return null;
  return nombreDeQuienRetira(t);
}

/**
 * La última línea del resumen: «¿Lo confirmo?», o lo que falta saber para armar el ticket. Siempre
 * UNA pregunta: si faltan las dos cosas, van juntas («¿Lo retirás… o te lo enviamos, y a nombre de
 * quién lo anoto?»).
 */
export function ultimaLineaDelResumen(p: { sinEntrega?: boolean; sinNombre?: boolean; sugerida?: string | null }): string {
  if (p.sinEntrega && p.sinNombre) return `${preguntaRetiraOEnvio(p.sugerida).replace(/\?$/, '')}, y a nombre de quién lo anoto?`;
  if (p.sinEntrega) return preguntaRetiraOEnvio(p.sugerida);
  return p.sinNombre ? PREGUNTA_EL_NOMBRE : '¿Lo confirmo?';
}

/** «2 × Medallón Berardi x 500 g», o solo el nombre si no trae cantidad. */
export function renglonNoTengo(cantidad: unknown, nombre: string): string {
  const n = Number(cantidad);
  return Number.isFinite(n) && n > 0 ? `${String(n).replace('.', ',')} × ${nombre}` : nombre;
}

/** La línea de lo que no hay, la primera del resumen. */
export function lineaNoTengo(renglones: string[]): string {
  return `De esto no tengo: ${renglones.filter(Boolean).join(', ')}.`;
}

/**
 * LO QUE NO HAY SE DICE UNA VEZ (Nacho, Barrio Santa Inés lote 76, 5/12/2026). Pidió 3 Chandon
 * Delice y no había: el bot se lo dijo en el resumen, otra vez cuando sumó 2 Baron B y una tercera
 * cuando Jaqui corrigió las Coronas. Y como ese último resumen traía «De esto no tengo», su
 * «Transferencia. Confirmado» no confirmó: le volvió «¿Lo confirmo?».
 * De lo que no hay, ¿qué no se le dijo todavía? Lo ya dicho es lo que estaba en un «De esto no
 * tengo: …» que el bot le mandó (el pedido que vio o sus últimos mensajes). Se compara por las
 * palabras del producto, no por la cantidad: no tener Chandon Delice es lo mismo con 3 que con 4.
 */
export function faltantesNuevos(renglones: string[], dichos: (string | null | undefined)[]): string[] {
  const palabras = (t: string) => sinTildes(t).replace(/[^a-z0-9ñ]+/g, ' ').split(' ').filter((w) => w.length >= 3 && /[a-zñ]/.test(w));
  const yaDicho = new Set(
    dichos.flatMap((d) => String(d ?? '').split('\n'))
      .filter((l) => /^de esto no tengo\s*:/.test(sinTildes(l.trim())))
      .flatMap((l) => palabras(l.slice(l.indexOf(':') + 1))),
  );
  return renglones.filter((r) => {
    const p = palabras(r);
    return !p.length || p.some((w) => !yaDicho.has(w));
  });
}

/** Lo que se le contesta al OK: una línea (más la del alias o la cuenta corriente, si corresponde). */
export function respuestaPedidoConfirmado(codigo: string, extra?: string | null): string {
  const e = String(extra ?? '').trim();
  return `Listo, pedido ${codigo} confirmado.${e ? ` ${e}` : ''}`;
}

// ============================================================
// LA FORMA DE PAGO DESPUÉS DEL «¿LO CONFIRMO?» (4/12/2026: había TRES respuestas distintas para lo
// mismo: dos en las instrucciones del bot y una acá, y la transferencia no la tomaba ninguna).
// Una sola: el cliente solo dice cómo paga → se anota en el resumen guardado y se le repregunta en
// una línea, con el total que le corresponde. No es un cambio del pedido: la lista no se repite.
// ============================================================
export type FormaDePago = 'efectivo' | 'tarjeta' | 'transferencia' | 'link';


/** El mensaje es SOLO la forma de pago («efectivo», «pago con transferencia», «con mp», «tarjeta de débito, gracias»). */
export function formaDePagoSola(texto: string | null | undefined): FormaDePago | null {
  const t = sinTildes(String(texto ?? '')).replace(/[\s!.,;:]+/g, ' ').trim()
    .replace(/\s+(?:gracias|por favor|porfa|nomas|nada mas)$/, '').trim();
  const m = /^(?:(?:te |lo |la )?(?:pago|abono|pagamos|abonamos|seria|va|voy)\s+)?(?:(?:en|con|por|a traves de|via)\s+)?(?:un\s+|una\s+|el\s+|la\s+)?(efectivo|cash|tarjeta(?: de (?:debito|credito))?|debito|credito|transferencia|transfiero|transferimos|transfer|mercado ?pago|mp|link(?: de pago)?)$/.exec(t);
  if (!m) return null;
  const f = m[1];
  if (/^(efectivo|cash)$/.test(f)) return 'efectivo';
  if (/^transf/.test(f)) return 'transferencia';
  if (/^(mercado ?pago|mp|link)/.test(f)) return 'link';
  return 'tarjeta';
}

/** Lo que queda en las notas del pedido para el local. */
export function notaFormaDePago(f: FormaDePago): string {
  return f === 'efectivo' ? 'Paga con efectivo' : f === 'tarjeta' ? 'Paga con tarjeta' : f === 'transferencia' ? 'Paga con transferencia' : 'Paga con link de Mercado Pago';
}

/**
 * La línea que se le contesta, corta (el banco del 4/12/2026: repetir la frase del descuento con los
 * rubros, que el resumen ya mostró, era una lista más). Efectivo y transferencia van con el total con
 * descuento si lo hay (totalDescuento < total); la transferencia, con que el alias llega con el
 * pedido listo (regla del 21/11/2026); el link, con que va con el pedido confirmado.
 */
export function respuestaFormaDePago(p: { forma: FormaDePago; tipo?: string | null; total: number; totalDescuento?: number | null; porcentaje?: number; rubros?: string; pesos: (n: number) => string }): string {
  const momento = p.tipo === 'domicilio' ? 'recibir' : 'retirar';
  const conDescuento = (p.forma === 'efectivo' || p.forma === 'transferencia') && !!p.totalDescuento && p.totalDescuento < p.total;
  const monto = `$${p.pesos(conDescuento ? p.totalDescuento! : p.total)}`;
  if (p.forma === 'transferencia') return `Perfecto, por transferencia: ${monto}. El alias te llega cuando el pedido esté listo. ¿Lo confirmo?`;
  if (p.forma === 'link') return `Perfecto, con link de Mercado Pago: ${monto}. Te lo paso con el pedido confirmado. ¿Lo confirmo?`;
  return `Perfecto, ${p.forma} al ${momento}: ${monto}. ¿Lo confirmo?`;
}

/**
 * Con el pedido YA confirmado, el cliente dice cómo paga («efectivo», «por transferencia»): se anota en
 * ese pedido y se contesta una línea, sin «¿Lo confirmo?» y sin otra lista. (Banco del 4/12/2026,
 * pedido-03: el bot volvía a armar el resumen y con el «si» siguiente creaba un SEGUNDO pedido igual.)
 */
export function respuestaFormaDePagoConfirmado(p: { forma: 'efectivo' | 'tarjeta' | 'transferencia'; tipo?: string | null; total: number; totalDescuento?: number | null; pesos: (n: number) => string }): string {
  const momento = p.tipo === 'domicilio' ? 'recibir' : 'retirar';
  const conDescuento = p.forma !== 'tarjeta' && !!p.totalDescuento && p.totalDescuento < p.total;
  const monto = `$${p.pesos(conDescuento ? p.totalDescuento! : p.total)}`;
  if (p.forma === 'transferencia') return `Perfecto, por transferencia: ${monto}. El alias te llega cuando el pedido esté listo.`;
  return `Perfecto, ${p.forma} al ${momento}: ${monto}.`;
}

/** ¿Dos cotizaciones son el mismo pedido? Mismos productos con las mismas cantidades y la misma entrega. */
export function mismoPedido(a: { items?: any; tipo?: string | null } | null | undefined, b: { items?: any; tipo?: string | null } | null | undefined): boolean {
  if (!a || !b || (a.tipo ?? '') !== (b.tipo ?? '')) return false;
  const firma = (x: any) => (Array.isArray(x?.items) ? x.items : []).map((r: any) => `${r?.sku ?? r?.producto_id}×${Number(r?.cantidad)}`).sort().join('|');
  const fa = firma(a);
  return !!fa && fa === firma(b);
}

// ============================================================
// EL SÍ CONFIRMA, AUNQUE TRAIGA ALGO MÁS (Leandro, 5/12/2026, con CANDADO: proceso-pedido.spec.ts).
// «El bot de ODB, cuando hacen un pedido, repite muchas veces antes de confirmarlo… No tiene que dar
// vueltas, no tiene que volver a repetirle si lo confirma.» Ese día «Perfecto. Mañana a las 9
// retiro» y «Sí, XL, a la tarde voy a buscarla» recibieron la lista entera otra vez con «¿Lo
// confirmo?». Qué es un sí lo decide el modelo, que lee el mensaje entero. El código solo frena lo
// que claramente NO es un sí (noEsUnSi; la base lo vuelve a controlar en confirmar_cotizacion_bot,
// modos 'acepta' y 'cambio') y arma siempre igual el mensaje:
//   - sí con un dato (hora, indicaciones, quién retira, cómo paga) → «Listo, pedido X confirmado.
//     Anotado: …», y el dato va al pedido;
//   - sí con una pregunta → la confirmación y la respuesta, en el mismo mensaje;
//   - sí con un cambio (otro producto, cantidad, entrega) → se cambia y se confirma: «Listo, pedido
//     X confirmado. Con el cambio: … Total: $…»;
//   - un cambio sin sí → solo lo que cambió, el total y «¿Lo confirmo?» (resumenDelCambio). La
//     lista entera va una sola vez.
// ============================================================

const sinTildes = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const sinSaludo = (t: string) => t.replace(/^[¡!\s]+/, '').replace(/^(?:hola+|buenas|buen dia)[\s,.!]+/, '');

// el «si» condicional: «si querés…», «si podés…», «si tenés…», «si me pasás…» (espejo de comercio.ts)
const RE_SI_CONDICIONAL = /^si\s+(?:qui?er\w*|quisier\w*|p(?:o|ue)d\w*|t(?:e|ie)n(?:es|e|en|emos)\b|hay|sale\w*|necesit\w*|prefer\w*|fuera|era|vos|usted|me\s+(?:pas\w*|mand\w*|dec\w*|das|dej\w*)|te\s+(?:parece|sirve|queda|va|viene|conviene))\b/;
// lo que dice que todavía no, o que no: esperas, dudas, negativas y cancelaciones
const RE_TODAVIA_NO = /\b(?:cancel\w*|anul\w*|esper\w*|aguard\w*|olvid\w*|arrepent\w*|te (?:aviso|confirmo|digo|escribo|hablo|llamo)|lo (?:pienso|veo|consulto|charlo|hablo)|voy a (?:ver|pensar|consultar|chequear|hablar)|(?:ahora|todavia|aun) no|ya no|no (?:lo |la |los |las )?(?:quiero|necesito)|dejame (?:ver|pensar|consultar|chequear)|no se|no estoy segur\w*)\b/;
// «no» al principio es no, salvo el cierre: «No, nada más», «No, así está bien», «No, es todo»
const RE_EMPIEZA_CON_NO = /^(?:no|nop|nah)\b(?![\s,.!]*(?:nada mas|asi esta bien|esta bien|es todo|eso es todo|eso nomas)\b)/;

/**
 * ¿El mensaje NO acepta el pedido? Devuelve por qué (va al log), o '' si puede ser un sí. Lo que
 * es un sí lo decide el modelo; esto solo frena lo que claramente no lo es.
 */
export function noEsUnSi(texto: string): string {
  const crudo = String(texto ?? '').trim();
  if (!crudo) return 'el mensaje está vacío';
  // cada renglón es una frase: «Si\nUsted dónde están ubicados» no es un «si usted…» condicional
  const t = sinSaludo(sinTildes(crudo).replace(/\s*\n+\s*/g, '. '));
  if (RE_EMPIEZA_CON_NO.test(t)) return 'empieza con «no»';
  if (RE_SI_CONDICIONAL.test(t)) return 'es un «si» condicional';
  if (/(?:^|[^\p{L}])pará(?:$|[^\p{L}])/iu.test(crudo)) return 'dice «pará»';
  const m = RE_TODAVIA_NO.exec(t);
  if (m) return `dice «${m[0]}»`;
  return '';
}

/**
 * ¿Arranca con un sí? («Sí, XL…», «Perfecto. Mañana a las 9…», «Dale, …»), sin preguntar nada
 * («Dale, ¿y si mejor la XL?» todavía pregunta) y sin decir que no.
 */
export function empiezaConSi(texto: string): boolean {
  const crudo = String(texto ?? '').trim();
  if (/[?¿]/.test(crudo) || noEsUnSi(crudo)) return false;
  const renglones = sinTildes(crudo).split(/\n+/).map((r) => sinSaludo(r.trim())).filter(Boolean);
  if (!renglones.length) return false;
  // arranca con un sí, o un renglón entero es el sí: «Transferencia\nConfirmado» (Nacho, 5/12/2026)
  return new RegExp(`^${PALABRAS_DEL_SI}(?=$|[\\s,.!:;])`, 'u').test(renglones[0])
    || renglones.some((r) => new RegExp(`^${PALABRAS_DEL_SI}[\\s,.!👍👌]*$`, 'u').test(r));
}
const PALABRAS_DEL_SI = '(?:s+i+p?|dale+|ok(?:ey|is)?|perfecto|listo+|joya|genial|barbaro|de una|confirm(?:o|alo|ado|ada|amos)|va|claro|de acuerdo|buenisimo|excelente|👍|👌)';

// ============================================================
// EL SÍ AL RESUMEN VALE AUNQUE EL BOT HAYA HABLADO EN EL MEDIO (Leandro, 7/12/2026, con CANDADO:
// «si una vez dijo confirmado, ya está confirmado y no hace más preguntas»). Caro, 6/12 20:16: al
// «¿Lo confirmo?» preguntó si había delivery; el bot le contestó y le pidió la dirección; ella mandó
// «Si» (citando la tarjeta del pedido), la dirección y «Gracias!!!». El sí con el cambio pedía que el
// ÚLTIMO mensaje del bot fuera ese «¿Lo confirmo?»: le volvió a preguntar y el pedido lo tuvo que
// cargar la caja. Ahora vale el último «¿Lo confirmo?» con ese total, si después el bot solo contestó
// algo o preguntó por la entrega (dirección, nombre, día, hora, retiro o envío). Si después le ofreció
// otra cosa («de esa no tengo, ¿te sirve la de 1 L?»), el sí es a eso y el pedido se muestra.
// ============================================================

// lo que el bot puede preguntar entre el resumen y el sí sin que el sí deje de ser al pedido: la entrega
const RE_PREGUNTA_DE_LA_ENTREGA = /direcci[oó]n|\bcalle\b|domicilio|ubicaci[oó]n|\bzona\b|\bbarrio\b|\blote\b|\bpiso\b|\bdepto\b|entre calles|a nombre de qui[eé]n|qui[eé]n (?:lo |la |los |las )?(?:retira|recibe|pasa a buscar)|tu nombre|c[oó]mo te llam|qu[eé] d[ií]a|para cu[aá]ndo|a qu[eé] hora|qu[eé] horario|en qu[eé] franja|ma[nñ]ana o (?:a la )?tarde|\bretir\w*\b[^?]*\bo\b|\benv[ií]\w*\b[^?]*\bo\b/i;
// lo que delata que el bot le ofreció otra cosa: el sí es a eso, no al pedido
const RE_OFRECE_OTRA_COSA = /\bno (?:tengo|hay|nos queda)\b|sin stock|en lugar de|en vez de|te sirve|prefer[ií]s|\btengo (?:la|el|las|los)\b|quer[eé]s (?:que te (?:pase|anote|sume|cambie)|sumar|agregar|la\b|el\b|las\b|los\b|otr)/i;
// el resumen abierto termina en «¿Lo confirmo?» o, si no dijo si retira o se lo enviamos, en esa pregunta
// (12/12/2026), o en «¿A nombre de quién lo anoto?» si no se sabe el nombre (13/12/2026)
const RE_LO_CONFIRMO_DEL_BOT = /¿\s*lo confirmo\s*\?|¿\s*lo retir[aá]s en la sucursal saint thomas o te lo enviamos[^?]*\?|¿\s*a nombre de qui[eé]n lo anoto\s*\?/i;
// esas mismas preguntas SOLAS (las que se le repiten a un «sí» pelado) no son el resumen: el resumen es
// el de antes, con su total
const esLaPreguntaSola = (m: string) => { const t = m.trim(); return t === PREGUNTA_EL_NOMBRE || t === preguntaRetiraOEnvio(); };

/**
 * ¿El sí de ahora NO contesta al resumen que está a la vista? `delBot`: lo que dijo el bot (no una
 * persona de la casa), del más viejo al más nuevo; `total`: el del pedido a la vista. Devuelve por qué
 * no (va al log), o '' si el sí es a ese pedido.
 */
export function noContestaAlResumen(delBot: string[], total: number): string {
  const msgs = (delBot ?? []).map((m) => String(m ?? ''));
  let i = -1;
  for (let k = msgs.length - 1; k >= 0; k--) if (RE_LO_CONFIRMO_DEL_BOT.test(msgs[k]) && !esLaPreguntaSola(msgs[k])) { i = k; break; }
  if (i < 0) return 'el bot no le pasó ese pedido';
  if (!contieneMonto(msgs[i], total)) return 'el último «¿Lo confirmo?» no es ese pedido';
  for (const m of msgs.slice(i + 1)) {
    if (RE_OFRECE_OTRA_COSA.test(m)) return 'después del resumen el bot le ofreció otra cosa';
    const otra = (m.match(/[^.!?\n]*\?/g) ?? []).find((p) => !RE_PREGUNTA_DE_LA_ENTREGA.test(p));
    if (otra) return `después del resumen el bot le preguntó otra cosa («${otra.trim().slice(0, 60)}»)`;
  }
  return '';
}

/**
 * El mensaje sin el cuándo: el día y la hora («mañana», «el sábado», «a las 9», «18 hs») no son
 * cantidades ni otra entrega; los compara el modelo con la entrega del resumen. Para mirar si el
 * sí trae otro producto o pide envío en vez de retiro («a las 9 retiro» no son 9 de nada).
 */
export function sinElCuando(texto: string): string {
  return String(texto ?? '')
    // el día
    .replace(/(?:\bpasado\s+)?\bma[nñ]ana\b|\b(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|hoy)\b/gi, ' ')
    // «a las 9», «desde las 18», «tipo 10», «a la 1»
    .replace(/\b(?:a|desde|antes\s+de|despu[eé]s\s+de|tipo|entre|para)\s+(?:las?\s+)?\d{1,2}(?:[:.]\d{2})?(?:\s*(?:hs?|horas?))?\b/gi, ' ')
    .replace(/\blas?\s+\d{1,2}(?:[:.]\d{2})?\b/gi, ' ')
    // «18 hs», «9:30», «10.30»
    .replace(/\b\d{1,2}(?:[:.]\d{2})?\s*(?:hs?|horas?)\b|\b\d{1,2}[:.]\d{2}\b/gi, ' ');
}

export type RenglonDelPedido ={ sku?: unknown; nombre?: unknown; cantidad?: unknown; picanPersonas?: unknown; aclaracion?: unknown };

const cantidadLegible = (n: unknown) => String(Number(n)).replace('.', ',');

/**
 * Lo que cambió en los productos entre el pedido que vio y el nuevo, en una frase:
 * «1 × Picada ODB XL en lugar de Picada ODB XXL», «Sumé 2 × Hielo 5 kg», «Saqué Coca Cola Zero»,
 * «Coca Cola 1,75 L: 6 en vez de 4». Vacía si los productos son los mismos.
 * `mismoPedido`: comparten algún producto (si no comparten ninguno, es otro pedido: va la lista).
 */
export function cambiosDeProductos(antes: RenglonDelPedido[], despues: RenglonDelPedido[], nombrar: (r: RenglonDelPedido) => string): { frase: string; mismoPedido: boolean } {
  const clave = (r: RenglonDelPedido) => String(r.sku ?? r.nombre ?? '');
  const A = new Map<string, RenglonDelPedido>();
  for (const r of antes ?? []) A.set(clave(r), r);
  const D = new Map<string, RenglonDelPedido>();
  for (const r of despues ?? []) D.set(clave(r), r);
  const sacados = [...A.keys()].filter((k) => !D.has(k)).map((k) => A.get(k)!);
  const sumados = [...D.keys()].filter((k) => !A.has(k)).map((k) => D.get(k)!);
  const otraCantidad = [...D.keys()].filter((k) => A.has(k) && Number(A.get(k)!.cantidad) !== Number(D.get(k)!.cantidad));
  const comparten = [...D.keys()].some((k) => A.has(k));
  const conCantidad = (r: RenglonDelPedido) => `${cantidadLegible(r.cantidad)} × ${nombrar(r)}`;
  let frase = '';
  if (sacados.length === 1 && sumados.length === 1 && !otraCantidad.length) {
    frase = `${conCantidad(sumados[0])} en lugar de ${nombrar(sacados[0])}`;
  } else {
    const partes = [
      sumados.length ? `sumé ${sumados.map(conCantidad).join(', ')}` : '',
      sacados.length ? `saqué ${sacados.map(nombrar).join(', ')}` : '',
      ...otraCantidad.map((k) => `${nombrar(D.get(k)!)}: ${cantidadLegible(D.get(k)!.cantidad)} en vez de ${cantidadLegible(A.get(k)!.cantidad)}`),
    ].filter(Boolean);
    frase = partes.join('; ');
    frase = frase ? frase.charAt(0).toUpperCase() + frase.slice(1) : '';
  }
  // un pedido de antes sin productos en común es otro pedido; con los mismos productos, el mismo
  return { frase, mismoPedido: comparten || (!sacados.length && !sumados.length) };
}

/** El mensaje de un cambio sin el sí: lo que cambió, el total y «¿Lo confirmo?». La lista no se repite. */
export function resumenDelCambio(lineas: (string | null | undefined | false)[], cierre = '¿Lo confirmo?'): string {
  return [...lineas.filter(Boolean), cierre].join('\n');
}

/**
 * CONFIRMADO ES CONFIRMADO (5/12/2026): Fabiana mandó dos fotos después de «Listo, pedido
 * PICKUP-53C0921BE319 confirmado.» y a cada una el bot le contestó otra vez «Tu pedido … quedó
 * confirmado. Lo retirás a la tarde…». ¿La respuesta solo repite la confirmación de un pedido que
 * el bot ya confirmó en esta charla? (sin pregunta y sin nada nuevo: cada oración es la
 * confirmación, la entrega o un saludo). Entonces no sale.
 */
export function repiteLaConfirmacion(respuesta: string, historial: { role?: string; content?: unknown }[]): boolean {
  const r = String(respuesta ?? '').trim();
  if (!r || /[?¿•$]/.test(r)) return false;
  const codigo = /\b((?:DOM|PICKUP|RET)-[0-9A-Z]{6,})\b/.exec(r)?.[1];
  if (!codigo || !/confirmad/i.test(r)) return false;
  const yaConfirmado = (historial ?? []).some((m) => m?.role === 'assistant' && String(m.content ?? '').includes(codigo) && /confirmad/i.test(String(m.content ?? '')));
  if (!yaConfirmado) return false;
  const oraciones = r.split(/(?<=[.!…])\s+|\n+/).map((o) => o.trim()).filter(Boolean);
  const deLaConfirmacion = /confirmad|\b(?:lo|la|los|las) (?:retir|pas[aá]s a buscar|busc|recib)|\bretir[aá]s\b|\bte (?:lo|la|los|las) (?:llevamos|enviamos|mandamos)|\bte llega\b|\bgracias\b|\bquedo atent|\bcualquier cosa\b|\bnos vemos\b|\bque lo disfrut/i;
  return oraciones.every((o) => deLaConfirmacion.test(o));
}

/** La confirmación con lo que el cliente sumó a su sí: el cambio, el dato anotado y la respuesta a su pregunta. */
export function confirmadoConAgregado(base: string, o: { cambio?: string | null; nota?: string | null; respuesta?: string | null }): string {
  const punto = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);
  const cambio = String(o.cambio ?? '').trim();
  const nota = String(o.nota ?? '').trim().replace(/^anotado:?\s*/i, '');
  const respuesta = String(o.respuesta ?? '').trim();
  // lo suyo va pegado a «Listo, pedido X confirmado.», antes del alias o la cuenta corriente
  const m = /^([^\n]*?confirmado\.)\s*([\s\S]*)$/.exec(base.trim());
  const cabeza = m ? m[1] : base.trim();
  const resto = m ? m[2].trim() : '';
  const primera = [cabeza, cambio ? punto(cambio) : '', nota ? `Anotado: ${punto(nota)}` : '', resto].filter(Boolean).join(' ');
  return respuesta ? `${primera}\n${punto(respuesta)}` : primera;
}

// ============================================================
// CONFIRMADO ES CONFIRMADO (Leandro, 7/12/2026: «si una vez dijo confirmado, ya está confirmado y no
// hace más preguntas»). Con el pedido ya confirmado, lo que el cliente manda del MISMO pedido (otro
// día u hora, la dirección, retiro o envío, una indicación, sumar o sacar algo) va directo a ese
// pedido (anotarEnElConfirmado en bot.service.ts, con editar_pedido, la misma de la pantalla) y se
// le dice qué QUEDÓ, sin otro resumen ni «¿Lo confirmo?».
// LO QUE SE LE DICE ES LO QUE QUEDÓ (12/12/2026): la respuesta sale de lo que devolvió la base, nunca
// de lo que pidió. Antes «Va con envío a St Thomas Oeste lote 509» salía aunque el pedido siguiera
// siendo de retiro (no había cómo cambiarlo): le llegó «está listo para retirar», y a cada mensaje
// siguiente («$174.660 en efectivo no?») el bot le repetía «Va con envío…» sin contestarle.
// ============================================================

/** La pregunta cuando pidió envío y falta la dirección. */
export const PIDE_LA_DIRECCION = '¿A qué dirección te lo llevamos?';

/**
 * ¿Pide retirarlo ella? «Lo paso a buscar», «retiro yo», «voy al local». Un pedido con envío pasa a
 * retiro solo así: el «pickup» que el modelo pone por costumbre no le saca el envío a nadie.
 */
export function pideRetirar(texto: string): boolean {
  const t = sinTildes(String(texto ?? ''));
  if (/\bno\b[^.,;!?\n]{0,25}\b(?:retir|busc|pas\w*\s+a\s+buscar)/.test(t)) return false;
  return /\bretir\w*|\b(?:lo|la|los|las)\s+(?:paso|pasamos|pasa|voy|vamos|va)\s+a\s+buscar|\bpaso\s+a\s+buscar|\b(?:lo|la|los|las)\s+busc\w*|\bvoy\s+(?:al|a\s+la)\s+(?:local|sucursal)|\bpaso\s+por\s+(?:el\s+local|la\s+sucursal|ahi)/.test(t);
}
const conPunto = (t: string) => { const x = t.trim(); return /[.!?…]$/.test(x) ? x : `${x}.`; };

/** Lo que se le contesta: «Listo, anotado en el pedido X: Sumé 2 × Hielo. Entrega: lunes 7/12. Total: $…». */
export function respuestaCambioEnElConfirmado(p: {
  codigo: string;
  productos?: { nombre: string; antes: number; despues: number }[];
  /** Lo que devolvió editar_pedido: retiro ↔ envío y la dirección, solo si cambiaron. */
  canal?: 'domicilio' | 'pickup' | null;
  direccion?: string | null;
  dia?: string | null; // ya legible: «lunes 7/12»
  franja?: string | null;
  nota?: string | null;
  total?: number | null;
  totalAntes?: number | null;
  pesos: (n: number) => string;
}): string {
  const cant = (n: number) => String(Number(n)).replace('.', ',');
  const partes: string[] = [];
  for (const r of p.productos ?? []) {
    const antes = Number(r.antes) || 0;
    const despues = Number(r.despues) || 0;
    if (antes === 0) partes.push(`Sumé ${cant(despues)} × ${r.nombre}.`);
    else if (despues === 0) partes.push(`Saqué ${r.nombre}.`);
    else partes.push(`${r.nombre}: ${cant(despues)} en vez de ${cant(antes)}.`);
  }
  if (p.canal === 'domicilio') partes.push(`Va con envío a ${String(p.direccion ?? '').trim().replace(/\.+$/, '')}.`);
  else if (p.canal === 'pickup') partes.push('Lo retirás en la sucursal Saint Thomas.');
  else if (p.direccion) partes.push(`Envío a ${p.direccion}.`);
  if (p.dia || p.franja) partes.push(`Entrega: ${[p.dia, p.franja ? `por la ${p.franja}` : ''].filter(Boolean).join(' ')}.`);
  if (p.nota) partes.push(conPunto(p.nota));
  if (p.total != null && p.totalAntes != null && Math.round(Number(p.total)) !== Math.round(Number(p.totalAntes))) partes.push(`Total: $${p.pesos(Number(p.total))}.`);
  return `Listo, anotado en el pedido ${p.codigo}.${partes.length ? ` ${partes.join(' ')}` : ''}`;
}

/**
 * UN PEDIDO QUE CAMBIA NO SE DUPLICA (29/12/2026, Ayelen): «Me agregas: Savora» suma al pedido que ya
 * confirmó, sin sacarle nada. Si además saca, cambia o reemplaza algo, no es solo sumar.
 */
const sinTildesNiMayusculas = (t: string) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function soloSuma(texto: string): boolean {
  const t = sinTildesNiMayusculas(texto);
  return /\b(agreg|sum[aeo]|anad)\w*/.test(t) && !/\b(sac[ao]|saque|quit|cambi|reemplaz|cancel)\w*|\ben (vez|lugar) de\b|\bmenos\b/.test(t);
}
/** Nombra el pedido que ya hizo: «agregalo al pedido anterior», «sumalo a mi pedido». */
export function nombraSuPedido(texto: string): boolean {
  return /\b(al|mi|del|ese|este|mismo) pedido\b|\bpedido (anterior|de (hoy|ayer|recien))\b|\b(dom|pickup)-/.test(sinTildesNiMayusculas(texto));
}
