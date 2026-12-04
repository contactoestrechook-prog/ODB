// SOLO LO DEL DÍA (Leandro, 3/12/2026: «tiene que hablar solo cosas del día»)
import { inicioDelDia, separarDelDia } from './dia';
import { estaApagada, motivoAlVolver, pausaAlEscribirUnaPersona } from './pausa';

const AHORA = Date.parse('2026-12-03T19:23:00Z'); // 16:23 en Buenos Aires
const hoy = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00-03:00`).toISOString();

describe('el día en Buenos Aires', () => {
  it('empieza a las 0 h de Buenos Aires, no de Londres', () => {
    expect(new Date(inicioDelDia(AHORA)).toISOString()).toBe('2026-12-03T03:00:00.000Z');
    // a las 22:30 de Buenos Aires ya es el 4 en UTC, pero sigue siendo el 3 acá
    expect(new Date(inicioDelDia(Date.parse('2026-12-04T01:30:00Z'))).toISOString()).toBe('2026-12-03T03:00:00.000Z');
    // a las 0:30 de Buenos Aires ya es el 4
    expect(new Date(inicioDelDia(Date.parse('2026-12-04T03:30:00Z'))).toISOString()).toBe('2026-12-04T03:00:00.000Z');
  });
});

describe('lo de hoy y lo anterior', () => {
  it('Vany: la lista del 28/10 no es de hoy; lo de hoy sí', () => {
    const charla = [
      { role: 'user', content: '3 bolsitas de medallones Berardi y una milanesa de pollo', en: '2026-10-28T14:00:00Z' },
      { role: 'assistant', content: 'Te paso con una persona del local.', en: '2026-10-28T14:20:00Z' },
      { role: 'user', content: '¿Te puedo hacer un pedido? Después de las 17', en: hoy('15:34') },
      { role: 'assistant', content: 'siii pasame que necesitas', de: 'telefono', en: hoy('16:20') },
      { role: 'user', content: '2 milanesas de pollo, 2 de peceto, 2 hamburguesas de merluza', en: hoy('16:22') },
    ];
    const { delDia, anteriores } = separarDelDia(charla, AHORA);
    expect(delDia.map((m) => m.content)).toEqual([charla[2].content, charla[3].content, charla[4].content]);
    expect(anteriores).toEqual(charla.slice(0, 2));
  });

  it('lo de anoche no es de hoy (aunque sea de hace unas horas)', () => {
    const charla = [{ role: 'user', content: 'Total?', en: '2026-12-03T01:50:00Z' }, { role: 'user', content: 'Hola', en: hoy('08:05') }];
    expect(separarDelDia(charla, AHORA).delDia).toEqual([charla[1]]);
  });

  it('sin hora: si después hay mensajes con hora, es de antes (de otro día); si son los últimos, cuenta el último guardado', () => {
    const viejos = [{ role: 'user', content: 'pedido de octubre' }, { role: 'assistant', content: 'lista de octubre' }];
    // la charla se guardó por última vez otro día: todo es de antes
    expect(separarDelDia(viejos, AHORA, '2026-10-28T14:20:00Z').delDia).toEqual([]);
    // se guardó hoy (antes de que la base pusiera las horas): son de hoy
    expect(separarDelDia(viejos, AHORA, hoy('15:00')).delDia).toEqual(viejos);
    // sin saber cuándo se guardó: de antes
    expect(separarDelDia(viejos, AHORA).delDia).toEqual([]);
    // con un mensaje de hoy con hora después: los sin hora quedan atrás
    const nuevo = { role: 'user', content: 'Hola', en: hoy('16:00') };
    expect(separarDelDia([...viejos, nuevo], AHORA, hoy('16:00')).delDia).toEqual([nuevo]);
  });

  it('charla vacía o rota: nada', () => {
    expect(separarDelDia(null, AHORA)).toEqual({ delDia: [], anteriores: [] });
    expect(separarDelDia([], AHORA)).toEqual({ delDia: [], anteriores: [] });
  });
});

describe('apagada es apagada (Leandro, 4/12/2026: «las charlas que están apagadas el bot no se tiene que meter, como siempre»)', () => {
  const T = Date.parse('2026-12-04T13:00:00Z');
  it('sin plazo y sin bot: está apagada; con el minuto de una persona escribiendo, no', () => {
    expect(estaApagada({ bot_activo: false, derivacion_vence_en: null })).toBe(true);
    expect(estaApagada({ bot_activo: false, derivacion_vence_en: '2026-12-04T13:01:00Z' })).toBe(false);
    expect(estaApagada({ bot_activo: true, derivacion_vence_en: null })).toBe(false);
    expect(estaApagada(null)).toBe(false);
  });
  it('si ella escribe en una charla APAGADA, sigue apagada: no se le pone el minuto', () => {
    expect(pausaAlEscribirUnaPersona({ bot_activo: false, derivacion_vence_en: null }, 'Atendida desde el teléfono', T, {})).toEqual({});
  });
  it('si ella escribe en una charla PRENDIDA, el bot se corre un minuto y vuelve', () => {
    const r = pausaAlEscribirUnaPersona({ bot_activo: true, derivacion_vence_en: null }, 'Atendida desde el teléfono', T, {});
    expect(r).toMatchObject({ bot_activo: false, derivada_motivo: 'Atendida desde el teléfono', derivacion_vence_en: '2026-12-04T13:01:00.000Z' });
  });
  it('si ya estaba con el minuto corriendo, cada mensaje suyo lo vuelve a contar', () => {
    const r = pausaAlEscribirUnaPersona({ bot_activo: false, derivacion_vence_en: '2026-12-04T12:59:30Z' }, 'Atendida desde el panel', T, {});
    expect(r).toMatchObject({ derivacion_vence_en: '2026-12-04T13:01:00.000Z', derivada_motivo: 'Atendida desde el panel' });
  });
  it('charla nueva (todavía sin fila): el minuto', () => {
    expect(pausaAlEscribirUnaPersona(null, 'Atendida desde el teléfono', T, {})).toMatchObject({ derivacion_vence_en: '2026-12-04T13:01:00.000Z' });
  });
});

describe('al volver', () => {
  it('al volver, el motivo dice por qué estaba en pausa y la marca va una sola vez', () => {
    expect(motivoAlVolver('Atendida desde el teléfono')).toBe('Atendida desde el teléfono · el bot volvió solo');
    expect(motivoAlVolver('Atendida desde el teléfono · el bot volvió solo')).toBe('Atendida desde el teléfono · el bot volvió solo');
    expect(motivoAlVolver(null)).toBe('El bot volvió solo');
  });
});
