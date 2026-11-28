// LA CAJA Y EL BOT SE ENTIENDEN (Leandro, 28/11/2026: «Sí, las cuatro»).
//
// Lo que pasó con Alexandra («dos picadas chicas sin roquefort», línea pedidos, 28/11):
// el bot no podía cotizar las picadas (stock 0, se arman a pedido) y le preguntó a la
// caja tres veces en 7 minutos. Jaqueline contestó las tres y sus palabras le llegaron a
// la clienta tal cual («Sobre las dos picadas chicas: si m, confírmalo»), sin que el bot
// las viera: en la charla quedaban como si las hubiera dicho él y, contestada la consulta,
// desaparecía de su vista. Ningún pedido. Las cuatro piezas:
//   1) lo que se arma a pedido se cotiza y se carga sin mirar el stock;
//   2) el bot ve lo que contestó la caja (dato autorizado de la casa);
//   3) un tema que la caja ya contestó no se vuelve a consultar;
//   4) la caja puede escribirle al bot («Al bot») en vez de a la clienta.

/** ¿Se arma cuando lo piden (las picadas)? Entonces no depende del stock. */
export function esArmadoAPedido(p: { se_arma_a_pedido?: boolean | null } | null | undefined): boolean {
  return p?.se_arma_a_pedido === true;
}

/** Va en el resultado de buscar_productos cuando aparece algo que se arma a pedido. */
export const AVISO_SE_ARMA_A_PEDIDO =
  'Los que traen seArmaAPedido se arman en el local cuando los piden (las picadas): se ofrecen, se cotizan con cotizar_pedido y se cargan como cualquier otro producto, aunque no haya stock. ' +
  'No le preguntes a la caja si se pueden preparar ni el precio: el precio es el de la ficha. Lo que pida distinto (sin roquefort, sin un fiambre) va en las notas del pedido.';

/** Una consulta que la caja ya contestó (fila de bot_consultas_internas). */
export type ConsultaContestada = {
  id?: string;
  tema?: string | null;
  consulta?: string | null;
  respuesta_admin?: string | null;
  para_el_bot?: boolean | null;
  respondido_en?: string | null;
  area?: string | null;
};

const comillas = (t: string) => String(t ?? '').replace(/\s+/g, ' ').trim();

/**
 * ¿La vio el cliente, o era para el bot? Las que quedaron retenidas porque la charla estaba
 * en pausa (retenerRespuestaDeConsulta) tienen respuesta pero nunca le llegaron: no cuentan
 * como «la caja ya contestó».
 */
export function llegoOSeLeIndico(c: { para_el_bot?: boolean | null; mensaje_cliente?: string | null } | null | undefined): boolean {
  return c?.para_el_bot === true || !!comillas(String(c?.mensaje_cliente ?? ''));
}

/** Lo que se le pide a una indicación para el bot: que diga algo y que sea corta. */
export function problemaDeLaIndicacion(texto: unknown): string | null {
  const t = comillas(String(texto ?? ''));
  if (!t) return 'Escribí qué tiene que hacer el bot.';
  if (t.length > 1000) return 'Es muy larga: dejala en pocas líneas (hasta 1.000 letras).';
  return null;
}

/**
 * PIEZA 2 · EL BOT VE LO QUE CONTESTÓ LA CAJA. El renglón del estado de la charla con las
 * respuestas de la caja de las últimas horas (la más nueva primero, hasta tres). Sin esto,
 * contestada la consulta desaparecía de la vista del bot y lo que había escrito Jaqueline
 * quedaba en la charla como si lo hubiera dicho él.
 */
export function respuestasDeLaCajaParaElBot(contestadas: ConsultaContestada[], temaDe: (t?: string | null) => string): string {
  const filas = (contestadas ?? []).filter((c) => comillas(String(c?.respuesta_admin ?? ''))).slice(0, 3);
  if (!filas.length) return '';
  const renglones = filas.map((c) => {
    const tema = temaDe(c.tema);
    const sobre = tema ? `sobre «${tema}»` : 'sobre lo que consultaste';
    return c.para_el_bot
      ? `${sobre} TE INDICÓ A VOS (el cliente no lo vio): «${comillas(String(c.respuesta_admin)).slice(0, 300)}»`
      : `${sobre} le contestó al cliente (ya le llegó tal cual, no lo repitas): «${comillas(String(c.respuesta_admin)).slice(0, 300)}»`;
  });
  return `La caja YA contestó lo que le consultaste (es el dato autorizado de la casa: usalo como si lo supieras vos y no lo vuelvas a consultar): ${renglones.join(' · ')}. ` +
    'Si con eso ya hay producto y precio, seguí el camino de siempre: cotizar_pedido, preparar_pedido y «¿Lo confirmo?». Si dice que no se puede, decíselo con amabilidad y ofrecé lo parecido.';
}

/**
 * PIEZA 3 · LO QUE LA CAJA YA CONTESTÓ NO SE VUELVE A PREGUNTAR. Las contestadas de las
 * últimas horas que tratan de lo mismo que la consulta nueva (la más nueva primero).
 * `misma` es mismaConsulta (prolijo.ts): mismo tema, o casi las mismas palabras.
 */
export function contestadasDeLoMismo<T extends ConsultaContestada>(
  nueva: { consulta: string; tema?: string | null },
  contestadas: T[],
  misma: (nueva: { consulta: string; tema?: string | null }, otra: T) => boolean,
): T[] {
  return (contestadas ?? []).filter((c) => comillas(String(c?.respuesta_admin ?? '')) && misma(nueva, c));
}

/**
 * Qué hacer con una consulta sobre algo que la caja ya contestó: no se abre otra, salvo
 * que el bot diga qué dato concreto falta (`falta`) y sea la primera vez que se repregunta
 * ese tema. Así nunca hay más de dos consultas por tema en la ventana (Alexandra tuvo tres).
 */
export function decidirRepregunta(contestadas: ConsultaContestada[], falta?: string | null):
  { abrir: false; aviso: string } | { abrir: true; consulta: (original: string) => string } {
  const ultima = contestadas[0];
  const respuesta = comillas(String(ultima?.respuesta_admin ?? '')).slice(0, 300);
  const queFalta = comillas(String(falta ?? '')).slice(0, 200);
  if (!queFalta || contestadas.length >= 2) {
    return {
      abrir: false,
      aviso: `NO se abrió otra consulta: la caja ya contestó esto${ultima?.para_el_bot ? ' y te lo indicó a vos' : ''}: «${respuesta}». ` +
        'Es el dato autorizado de la casa: usalo y seguí con el cliente (si ya hay producto y precio, cotizá y pedí la confirmación). ' +
        (contestadas.length >= 2
          ? 'Este tema ya se repreguntó una vez: no se consulta más. Con lo que dijo la caja, contestá lo que puedas; lo que no esté, no lo prometas.'
          : 'Si de verdad falta UN dato que esa respuesta no trae (por ejemplo el precio), volvé a llamar consultar_interno con el mismo tema y en `falta` cuál es.'),
    };
  }
  return { abrir: true, consulta: (original: string) => `${original}\n(Ya contestaron: «${respuesta}». Falta: ${queFalta})`.slice(0, 1000) };
}

/**
 * PIEZA 4 · LA CAJA LE HABLA AL BOT. El texto del turno que se le da al bot cuando la caja
 * toca «Al bot». Va entero entre corchetes: para las reglas del turno no hay «texto del
 * cliente» (nada de lo que escribió la caja puede tomarse como un «sí» del cliente).
 */
export function notaDeLaCajaParaElBot(texto: string, tema?: string | null): string {
  const limpio = comillas(texto).replace(/[[\]]/g, (c) => (c === '[' ? '(' : ')')).slice(0, 1000);
  const sobre = comillas(String(tema ?? '')) ? ` sobre ${comillas(String(tema))}` : '';
  return `[La caja le indicó al bot${sobre}: «${limpio}». No es un mensaje del cliente: es el dato autorizado de la casa. ` +
    'Seguí la charla con eso y escribile vos al cliente, con tus palabras (no copies lo de la caja). ' +
    // sin signos de pregunta: el turno cuenta las preguntas del cliente por los «?»
    'Si ya hay producto y precio, cotizá con cotizar_pedido y preparar_pedido y pedile que lo confirme, como siempre: el pedido lo confirma el cliente, nunca la caja. ' +
    'Si la caja dice que no se puede, decíselo con amabilidad y ofrecé lo parecido. No le consultes de nuevo a la caja lo mismo.]';
}

/** Lo que vuelve a la ventana de la caja después de «Al bot». */
export function resultadoAlBotParaLaCaja(r: { respuesta?: string | null; enviado?: boolean; motivo?: string } | null | undefined, nombre: string): { ok: boolean; texto: string } {
  const dicho = comillas(String(r?.respuesta ?? ''));
  if (!dicho) return { ok: true, texto: `El bot lo tomó, pero no le escribió nada a ${nombre}. Si hacía falta decirle algo, escribile desde RESPONDE.` };
  if (r?.enviado === false) return { ok: false, texto: `El bot le contestó, pero WhatsApp no lo mandó (${r?.motivo ?? 'sin motivo'}). Mirá su charla en RESPONDE.` };
  return { ok: true, texto: `El bot le escribió a ${nombre}: «${dicho.length > 160 ? `${dicho.slice(0, 157)}…` : dicho}»` };
}
