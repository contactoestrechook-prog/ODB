// LA FORMA DE PAGO DESPUÉS DEL «¿LO CONFIRMO?»: una sola respuesta (4/12/2026; antes había tres)
import { formaDePagoSola, notaFormaDePago, respuestaFormaDePago } from './proceso-pedido';

const pesos = (n: number) => Math.round(n).toLocaleString('es-AR');
const base = { porcentaje: 10, rubros: 'vinos', pesos };

describe('qué es «solo la forma de pago»', () => {
  it.each([
    ['efectivo', 'efectivo'], ['Efectivo!', 'efectivo'], ['en efectivo', 'efectivo'], ['pago en efectivo', 'efectivo'], ['Efectivo, gracias', 'efectivo'],
    ['tarjeta', 'tarjeta'], ['con tarjeta de débito', 'tarjeta'], ['débito', 'tarjeta'], ['Crédito', 'tarjeta'],
    ['transferencia', 'transferencia'], ['Por transferencia', 'transferencia'], ['pago con transferencia', 'transferencia'], ['te transfiero', null], ['Transfiero', 'transferencia'],
    ['mercado pago', 'link'], ['con MP', 'link'], ['link de pago', 'link'], ['mercadopago', 'link'],
  ])('«%s» → %s', (t, esperado) => expect(formaDePagoSola(t)).toBe(esperado));

  it.each(['efectivo y sumame una coca', 'tarjeta, pero mandalo mañana', 'sí, en efectivo', '¿aceptan tarjeta?', 'transferencia? cuál es el alias', '', null])(
    '«%s» no es solo la forma de pago (lo ve el modelo)', (t) => expect(formaDePagoSola(t as any)).toBeNull());
});

describe('una sola respuesta, corta, siempre con «¿Lo confirmo?» y sin repetir la lista', () => {
  it('efectivo y transferencia: el total con descuento (el resumen ya dijo de qué es el descuento)', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'efectivo', tipo: 'domicilio', total: 100000, totalDescuento: 92000 })).toBe('Perfecto, efectivo al recibir: $92.000. ¿Lo confirmo?');
    expect(respuestaFormaDePago({ ...base, forma: 'transferencia', tipo: 'pickup', total: 45800, totalDescuento: 41220 }))
      .toBe('Perfecto, por transferencia: $41.220. El alias te llega cuando el pedido esté listo. ¿Lo confirmo?');
  });
  it('sin nada con descuento, y tarjeta: el total de lista', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'efectivo', tipo: 'pickup', total: 50000, totalDescuento: 50000 })).toBe('Perfecto, efectivo al retirar: $50.000. ¿Lo confirmo?');
    expect(respuestaFormaDePago({ ...base, forma: 'tarjeta', tipo: 'pickup', total: 50000, totalDescuento: 45000 })).toBe('Perfecto, tarjeta al retirar: $50.000. ¿Lo confirmo?');
  });
  it('link de Mercado Pago: va con el pedido confirmado, sin descuento', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'link', tipo: 'domicilio', total: 100000, totalDescuento: 92000 }))
      .toBe('Perfecto, con link de Mercado Pago: $100.000. Te lo paso con el pedido confirmado. ¿Lo confirmo?');
  });
  it('nunca la frase de los rubros ni una lista', () => {
    for (const forma of ['efectivo', 'tarjeta', 'transferencia', 'link'] as const) {
      const t = respuestaFormaDePago({ ...base, forma, tipo: 'pickup', total: 100000, totalDescuento: 92000 });
      expect(t).not.toMatch(/off en|•|\n/);
    }
  });
  it('lo que queda en las notas para el local', () => {
    expect(notaFormaDePago('efectivo')).toBe('Paga con efectivo');
    expect(notaFormaDePago('transferencia')).toBe('Paga con transferencia');
    expect(notaFormaDePago('link')).toBe('Paga con link de Mercado Pago');
  });
});
