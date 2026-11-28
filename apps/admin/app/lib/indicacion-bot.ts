// ¿LO QUE ESCRIBIÓ LA CAJA ES PARA EL BOT? (Leandro, 28/11/2026: «Sí, las cuatro»)
//
// Con Alexandra, Jaqueline contestó «Si m, confírmalo» en la ventana «Pregunta de un
// cliente»: se lo decía al bot, pero el único botón era «Mandar» y le llegó a la clienta
// tal cual. Ahora la ventana tiene «Al cliente» y «Al bot»; si lo que se escribe parece
// una orden para el bot y se toca «Al cliente», antes pregunta. Es solo una pregunta: si
// se equivoca, «Mandarlo al cliente así» lo manda igual.

const PARA_EL_BOT = new RegExp(
  '\\b(?:' + [
    'confirmal[oa]s?', 'confirmale', 'confirmaselo', 'confirmaselos',
    'cargal[oa]s?', 'cargale', 'anotal[oa]s?', 'anotale',
    'decile', 'decise?lo', 'avisale', 'pasale', 'preguntale', 'ofrecele', 'cotizale', 'cotizal[oa]s?',
    'mandale', 'armale', 'explicale', 'pedile', 'cobrale', 'ponele',
    'al bot', 'el bot',
  ].join('|') + ')\\b',
);

/** Sin tildes ni mayúsculas: «confírmalo» y «Confirmalo» son lo mismo. */
const plano = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function pareceIndicacionParaElBot(texto: string): boolean {
  return PARA_EL_BOT.test(plano(texto));
}
