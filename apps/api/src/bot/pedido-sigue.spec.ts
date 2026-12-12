// EL PEDIDO NO SE QUEDA PARADO (2/12/2026). Jaqui: «el cliente ya detalló lo que quería y no pasa a
// Pedidos… hace rato que no le contesta más nada» y «¿es necesario que le vuelva a preguntar cada vez
// adónde hay que mandarlo y el nombre?». Las charlas reales: Debo St 258 y Mari Santa Rita 1903.
import { cierraConPreguntaPendiente, dejaPregunta, loQueDejoLaCasa } from './silencio';
import { aceptoLaDireccionPropuesta, envioGuardado } from './entrega';
import { SYSTEM_PEDIDOS } from './agente-bot';

const LISTA_DEBO = 'Sumo los fiambres:\n\n• 1 × Rejilla Doble Mágica\n• 0,1 kg × Jamón Cocido Bocatti Natural\n\n¿Querés sumar algo y cómo lo pagás: efectivo, transferencia o tarjeta?';
const RELAY = 'Sobre el peso del Port Salut fraccionado: si, por 500g';

describe('lo que la casa dejó pendiente (Debo St 258)', () => {
  test('la respuesta de una consulta después de la lista no tapa la pregunta', () => {
    const historial = [
      { role: 'user', content: 'Y porfa 100 jamon\n100 queso maquina' },
      { role: 'assistant', content: LISTA_DEBO },
      { role: 'assistant', content: RELAY },
    ];
    const pendiente = loQueDejoLaCasa(historial);
    expect(pendiente).toEqual([LISTA_DEBO, RELAY]);
    expect(pendiente.some(dejaPregunta)).toBe(true);
    expect(pendiente.some((m) => /^\s*•/m.test(m))).toBe(true);
    // antes se miraba solo lo último: sin pregunta, el «Ok, gracias» era una despedida
    expect(dejaPregunta(RELAY)).toBe(false);
    // con la pregunta pendiente, «Ok gracias» la contesta: no cierra la charla
    expect(cierraConPreguntaPendiente('Ok\nGracias')).toBe(false);
  });
  test('si el cliente escribió dos veces seguidas, es lo último de la casa', () => {
    const historial = [{ role: 'assistant', content: LISTA_DEBO }, { role: 'user', content: 'Y porfa 100 jamon' }];
    expect(loQueDejoLaCasa(historial)).toEqual([LISTA_DEBO]);
    expect(loQueDejoLaCasa([])).toEqual([]);
  });
  test('una charla cerrada sigue cerrada: «gracias» después del pedido confirmado', () => {
    const historial = [
      { role: 'user', content: 'Sí' },
      { role: 'assistant', content: 'Pedido DOM-4BDF55A97F8E confirmado. Total: $108.860.' },
      { role: 'assistant', content: RELAY },
    ];
    expect(loQueDejoLaCasa(historial).some(dejaPregunta)).toBe(false);
  });
});

describe('el último envío de quien ya compró (Mari Santa Rita 1903)', () => {
  test('dirección y nombre limpios', () => {
    expect(envioGuardado('Ruta 58 km 15,5, Lote 1903, Santa Rita', 'Marianela Tinari')).toEqual({ direccion: 'Ruta 58 km 15,5, Lote 1903, Santa Rita', nombre: 'Marianela Tinari' });
    expect(envioGuardado('Saint Thomas, lote 258 (A CONFIRMAR: sale de su nombre de WhatsApp «Debo St 258»)', 'Debo St 258')).toEqual({ direccion: 'Saint Thomas, lote 258' });
    expect(envioGuardado('', 'Ana')).toBeNull();
    expect(envioGuardado('Retira en el local', 'Ana')).toBeNull();
  });
  test('su «sí» a la dirección propuesta la elige', () => {
    const dir = 'Ruta 58 km 15,5, Lote 1903, Santa Rita';
    const propuesta = '¿Te lo mandamos a Ruta 58 km 15,5, Lote 1903, Santa Rita, a nombre de Marianela Tinari?';
    expect(aceptoLaDireccionPropuesta(dir, propuesta, 'Si')).toBe(true);
    expect(aceptoLaDireccionPropuesta(dir, propuesta, 'Dale, como siempre')).toBe(true);
    expect(aceptoLaDireccionPropuesta(dir, propuesta, 'Sí, gracias!')).toBe(true);
    expect(aceptoLaDireccionPropuesta(dir, propuesta, 'No, lo retiro yo')).toBe(false);
    expect(aceptoLaDireccionPropuesta(dir, propuesta, 'Mandalo a Los Castaños 120')).toBe(false);
    // la dirección no estaba en lo que preguntó el bot: no hay propuesta que aceptar
    expect(aceptoLaDireccionPropuesta(dir, '¿Lo retirás por la sucursal o te lo enviamos?', 'Si')).toBe(false);
    expect(aceptoLaDireccionPropuesta(dir, 'Te lo mandamos a Ruta 58 km 15,5, Lote 1903.', 'Si')).toBe(false);
  });
});

describe('las reglas en el prompt', () => {
  // (3/12/2026) el pedido en cuatro pasos (proceso-pedido.ts): la lista va siempre con precios, y
  // a quien ya compró no se le pregunta la entrega: va su último envío
  test('la lista nunca va sin precios', () => {
    expect(SYSTEM_PEDIDOS).toMatch(/Nunca mandes una lista sin precios/);
  });
  // 12/12/2026 (Juan Pablo y Leandro): retiro o envío no se supone, ni por el último envío; lo pregunta el resumen
  test('retiro o envío que no dijo: tipo vacío, nunca supuesto', () => {
    expect(SYSTEM_PEDIDOS).toMatch(/Si no dijo si lo retira o se lo enviamos: tipo vacío, nunca lo supongas \(ni por su último envío ni por retiro\)/);
    expect(SYSTEM_PEDIDOS).not.toMatch(/Si no dijo nada, el ultimoEnvio de identificar_cliente/);
  });
});
