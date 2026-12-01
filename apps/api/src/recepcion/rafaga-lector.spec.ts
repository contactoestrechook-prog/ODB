import { cantidadEscrita, codigoDeLaRafaga, conTecla, SIN_RAFAGA, type Rafaga } from '../../../admin/app/lib/rafaga-lector';

/** Escribe en un campo con ese ritmo y aprieta Enter. */
function escribir(texto: string, cada: number, campo = '', r: Rafaga = SIN_RAFAGA, desde = 1000) {
  let ahora = desde;
  for (const t of texto) { ahora += cada; r = conTecla(r, t, ahora, campo); campo += t; }
  return { campo, r, codigo: codigoDeLaRafaga(r, ahora + cada) };
}

describe('la pistola con el cursor en la cantidad', () => {
  it('«20» a mano y después un código con la pistola: el código sirve y la cantidad vuelve a ser 20', () => {
    const mano = escribir('20', 150);
    expect(mano.codigo).toBeNull();
    const pistola = escribir('7790001234567', 8, mano.campo, mano.r, 5000);
    expect([pistola.codigo, pistola.r.antes, pistola.campo]).toEqual(['7790001234567', '20', '207790001234567']);
  });

  it('una cantidad escrita rápido a mano no es un código', () => {
    for (const t of ['12', '1250', '1.05']) expect(escribir(t, 60).codigo).toBeNull();
    expect(escribir('144', 10).codigo).toBeNull(); // corto, aunque sea rapidísimo
  });

  it('un código escrito despacio a mano no se toma como de la pistola', () => {
    expect(escribir('7790001234567', 120).codigo).toBeNull();
  });

  it('lo que vino mucho antes del Enter no cuenta', () => {
    const { r } = escribir('7790001234567', 8);
    expect(codigoDeLaRafaga(r, r.ultima + 5000)).toBeNull();
  });
});

describe('la cantidad escrita', () => {
  it.each([['20', 20], ['0', 0], ['1,05', 1.05], ['1.05', 1.05], [' 3,405 ', 3.405], ['99999', 99999]])('«%s» es %s', (t, n) => expect(cantidadEscrita(t)).toBe(n));
  it.each(['', '  ', '-1', 'abc', '1.2.3', '1.000,5', '7790001234567', '207790001234567', '1,2345', null, undefined])('«%s» no es una cantidad', (t) => expect(cantidadEscrita(t)).toBeNull());
});
