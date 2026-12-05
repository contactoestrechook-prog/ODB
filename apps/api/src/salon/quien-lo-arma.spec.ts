import { ordenQuienLoArma, sistemaDe } from './quien-lo-arma';

// «¿Quién lo arma?» con el sistema abierto (5/12/2026): la picada de Jaqui a
// Romina, que no abría el sistema desde el 3/12, mientras la compu de
// fiambrería estaba entrada como «Fiambre ODB».

const AHORA = Date.parse('2026-12-05T12:19:00Z'); // 9:19 en Buenos Aires
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();
const fila = (aparato: string, senalHaceMin: number, usoHaceMin: number | null) => ({
  aparato, ultima_senal: hace(senalHaceMin), ultimo_uso: usoHaceMin == null ? null : hace(usoHaceMin), pantalla: '/salon',
});

describe('sistemaDe', () => {
  it('la compu de fiambrería abierta en Salón: abierto, en la compu', () => {
    const s = sistemaDe([fila('computadora', 1, 2)], AHORA);
    expect(s.abierto).toBe(true);
    expect(s.aparatos).toEqual(['computadora']);
    expect(s.ahora).toBe(new Date(AHORA).toISOString());
  });

  it('abierta sin que nadie la toque hace rato: sigue abierta (la pantalla de armado abre sola lo asignado)', () => {
    expect(sistemaDe([fila('computadora', 1, 90)], AHORA).abierto).toBe(true);
  });

  it('Romina: el celular no manda señal desde el 3/12 → cerrado, con la última vez', () => {
    const tresDeDic = Date.parse('2026-12-03T20:00:00Z');
    const s = sistemaDe([{ aparato: 'celular', ultima_senal: new Date(tresDeDic).toISOString(), ultimo_uso: new Date(tresDeDic).toISOString(), pantalla: '/salon' }], AHORA);
    expect(s.abierto).toBe(false);
    expect(s.ultimaVez).toBe(new Date(tresDeDic).toISOString());
    expect(s.aparatos).toEqual(['celular']);
  });

  it('señal de hace 4 minutos: ya no cuenta como abierto (la señal sale cada minuto, tope 3)', () => {
    expect(sistemaDe([fila('celular', 4, 4)], AHORA).abierto).toBe(false);
  });

  it('nunca entró desde que se mide: cerrado y sin última vez', () => {
    const s = sistemaDe([], AHORA);
    expect(s).toMatchObject({ abierto: false, aparatos: [], ultimaVez: null });
  });

  it('celular cerrado y compu abierta: abierto, en la compu', () => {
    const s = sistemaDe([fila('celular', 600, 600), fila('computadora', 0, 30)], AHORA);
    expect(s.abierto).toBe(true);
    expect(s.aparatos).toEqual(['computadora']);
  });
});

describe('ordenQuienLoArma', () => {
  const abierto = sistemaDe([fila('computadora', 1, 1)], AHORA);
  const cerrado = sistemaDe([], AHORA);
  it('dentro de fiambrería, primero la que tiene el sistema abierto; depósito siempre al final', () => {
    const lista = ordenQuienLoArma([
      { nombre: 'Pablo', area: 'deposito', sistema: abierto },
      { nombre: 'Camila', area: 'fiambreria', sistema: cerrado },
      { nombre: 'Fiambre ODB', area: 'fiambreria', sistema: abierto },
      { nombre: 'Romina', area: 'fiambreria', sistema: cerrado },
    ]);
    expect(lista.map((g) => g.nombre)).toEqual(['Fiambre ODB', 'Camila', 'Romina', 'Pablo']);
  });

  it('sin el dato (la medición no respondió) queda el orden de siempre', () => {
    const lista = ordenQuienLoArma([
      { nombre: 'Pablo', area: 'deposito', sistema: null },
      { nombre: 'Camila', area: 'fiambreria', sistema: null },
      { nombre: 'Romina', area: 'salon', sistema: null },
    ]);
    expect(lista.map((g) => g.nombre)).toEqual(['Camila', 'Romina', 'Pablo']);
  });
});
