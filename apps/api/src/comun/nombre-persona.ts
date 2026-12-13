// ============================================================
// UN TELÉFONO NO ES UN NOMBRE (Leandro, 13/12/2026: «necesito que les aparezca el nombre del cliente
// y además el número de teléfono, porque si no se nos complica mucho al momento de tomar y de
// entregar los pedidos»). A quien compraba por WhatsApp sin decir su nombre el sistema le anotaba el
// teléfono como nombre: el cliente quedaba «11 5782-0991» y el pedido, «Retira: 11 5782-0991». Lo usan
// el bot (para saber si tiene que preguntarlo) y la ficha de quien arma (para no mostrar un número
// donde va un nombre).
// ============================================================

/**
 * ¿Es un nombre? El de una persona o el de una casa, como los anota el local («Nadina St Oeste 509»,
 * «St Thomas 684/685», «Micaela Evento 02/2019»: tienen números y son nombres). Un teléfono no lo
 * es, se escriba como se escriba («5491157820991», «11 5782-0991», «+54 9 11 5782-0991»), ni
 * «Cliente sin identificar». Hasta el 13/12/2026 «11 5782-0991» pasaba por nombre (no tiene seis
 * números seguidos) y quedaba como el nombre del cliente y de quien retira.
 */
export function esNombreDePersona(n: string | null | undefined): boolean {
  const t = String(n ?? '').trim();
  if (!t || /sin identificar/i.test(t)) return false;
  return (t.match(/\p{L}/gu) ?? []).length >= 2;
}

/** El nombre si lo es; si no (vacío, un teléfono), null. */
export function nombreOnada(n: unknown): string | null {
  const t = String(n ?? '').trim();
  return esNombreDePersona(t) ? t : null;
}
