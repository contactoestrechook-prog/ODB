// LA TIENDA WEB CERRADA UNOS DÍAS (Leandro, 23/12/2026: «por hoy y mañana no se toman más pedidos, la gente
// se tiene que acercar y comprar en el local»; «cerrá la tienda web provisoriamente»). Reabre sola al vencer.
// Frena solo lo que entra por la web o la app: lo que carga una persona de la casa sigue igual.
const CERRADA_HASTA = Date.parse('2026-12-25T00:00:00-03:00');

export const TEXTO_TIENDA_CERRADA =
  'Hasta el jueves 24 inclusive no estamos tomando pedidos. Te esperamos en el local para que elijas y compres directamente: el jueves 24 y el viernes 25 abrimos de 10 a 20.';

export const tiendaCerrada = (ahora: number = Date.now()): boolean => ahora < CERRADA_HASTA;
