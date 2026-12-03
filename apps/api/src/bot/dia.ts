// ============================================================
// SOLO LO DEL DÍA (Leandro, 3/12/2026: «le está preguntando cosas de otra charla pasada el bot» y
// «tiene que hablar solo cosas del día»). La charla guardada no vence: el bot leía los 40 mensajes
// sin mirar de qué día eran. A Vany (La Providencia 287) le ofreció «¿Lo sumo al pedido anterior
// (medallones Berardi, milanesa, guantes, caldo y queso)?»: una lista del 28/10 que nunca fue
// pedido, 36 días después. Ahora el turno trabaja solo con lo de hoy (hora de Buenos Aires); lo
// anterior queda guardado para el panel y la app, pero el bot no lo ve ni lo usa. Lo que sí sigue
// sabiendo de un cliente sale de la base (su ficha, su último envío, sus pedidos), no de la charla.
//
// Cada mensaje tiene su hora desde el 3/12/2026: la pone la base al guardarlo (disparador
// bot_conversaciones_marcar_hora, db/migracion-bot-mensajes-con-hora.sql). Un mensaje sin hora es
// de antes de eso, o sea de otro día.
// ============================================================

/** Las 0 h de hoy en Buenos Aires (UTC−3, sin horario de verano), en milisegundos. */
export function inicioDelDia(ahora: number = Date.now()): number {
  const TRES_HORAS = 3 * 3600_000;
  const local = new Date(ahora - TRES_HORAS);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + TRES_HORAS;
}

/**
 * Separa la charla guardada en lo de hoy y lo anterior, sin cambiar el orden: lo de hoy son los
 * mensajes que siguen al último que no es de hoy.
 * La hora de un mensaje es su `en`. Uno sin hora es de antes de que la base las pusiera: si después
 * hay alguno con hora, es más viejo que todo lo que se guardó desde entonces y cuenta como de otro
 * día; si son los últimos de la charla, su hora es la del último guardado (`actualizadoEn`).
 */
export function separarDelDia<T extends object>(mensajes: T[] | null | undefined, ahora: number = Date.now(), actualizadoEn?: string | null): { delDia: T[]; anteriores: T[] } {
  const h = Array.isArray(mensajes) ? mensajes : [];
  const desde = inicioDelDia(ahora);
  const ultimoGuardado = Date.parse(String(actualizadoEn ?? ''));
  let corte = 0;
  let hayConHoraDespues = false;
  for (let i = h.length - 1; i >= 0; i--) {
    const propia = Date.parse(String((h[i] as { en?: string | null })?.en ?? ''));
    const en = Number.isFinite(propia) ? propia : hayConHoraDespues ? NaN : ultimoGuardado;
    if (!Number.isFinite(en) || en < desde) { corte = i + 1; break; }
    if (Number.isFinite(propia)) hayConHoraDespues = true;
  }
  return { delDia: h.slice(corte), anteriores: h.slice(0, corte) };
}
