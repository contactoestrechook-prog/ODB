// LA PISTOLA Y LA CANTIDAD (1/12/2026). El lector de mano escribe el código como un teclado y
// aprieta Enter. Si el cursor está en la cantidad de un producto, el código del siguiente
// caería ahí («20» → «207790001234567»). Un lector escribe muchísimo más rápido que una
// persona: con eso se lo reconoce, se deja la cantidad como estaba y se usa el código.
// Se prueba en apps/api/src/recepcion/rafaga-lector.spec.ts.

/** Entre tecla y tecla, un lector tarda unos pocos milisegundos; una persona, más de 80. */
export const ENTRE_TECLAS_MS = 50;
/** Un código corto escrito a mano no se confunde con una lectura. */
export const LARGO_MINIMO = 6;

export type Rafaga = {
  texto: string;
  ultima: number;
  /** lo que tenía el campo antes de que empezara la ráfaga */
  antes: string;
};

export const SIN_RAFAGA: Rafaga = { texto: '', ultima: 0, antes: '' };

/** Suma una tecla. Si pasó mucho tiempo, empieza otra ráfaga desde lo que hay en el campo. */
export function conTecla(r: Rafaga, tecla: string, ahora: number, enElCampo: string): Rafaga {
  if (r.texto && ahora - r.ultima <= ENTRE_TECLAS_MS) return { ...r, texto: r.texto + tecla, ultima: ahora };
  return { texto: tecla, ultima: ahora, antes: enElCampo };
}

/** Con el Enter: el código leído, o null si lo escribió una persona. */
export function codigoDeLaRafaga(r: Rafaga, ahora: number): string | null {
  const texto = r.texto.trim();
  return texto.length >= LARGO_MINIMO && ahora - r.ultima <= ENTRE_TECLAS_MS * 2 ? texto : null;
}

/** La cantidad escrita («1,5» o «1.5»), o null si falta o no es una cantidad. */
export function cantidadEscrita(texto: unknown): number | null {
  const t = String(texto ?? '').trim().replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(t)) return null;
  return Number(t);
}
