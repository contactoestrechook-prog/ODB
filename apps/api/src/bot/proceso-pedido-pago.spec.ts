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

describe('una sola respuesta, siempre con «¿Lo confirmo?» y sin repetir la lista', () => {
  it('efectivo con descuento: el total con el descuento y el de lista', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'efectivo', tipo: 'domicilio', total: 100000, totalDescuento: 92000 }))
      .toBe('Perfecto, efectivo al recibir: con el 10% off en vinos te queda en $92.000 (total de lista $100.000). ¿Lo confirmo?');
  });
  it('efectivo sin nada con descuento, y tarjeta: el total de lista', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'efectivo', tipo: 'pickup', total: 50000, totalDescuento: 50000 })).toBe('Perfecto, efectivo al retirar. Total $50.000. ¿Lo confirmo?');
    expect(respuestaFormaDePago({ ...base, forma: 'tarjeta', tipo: 'pickup', total: 50000, totalDescuento: 45000 })).toBe('Perfecto, tarjeta al retirar. Total $50.000. ¿Lo confirmo?');
  });
  it('transferencia: el alias llega con el pedido listo (regla del 21/11) y lleva el descuento', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'transferencia', tipo: 'domicilio', total: 100000, totalDescuento: 92000 }))
      .toBe('Perfecto, por transferencia: el alias te llega cuando el pedido esté listo. Con el 10% off en vinos te queda en $92.000 (total de lista $100.000). ¿Lo confirmo?');
    expect(respuestaFormaDePago({ ...base, forma: 'transferencia', tipo: 'domicilio', total: 30000, totalDescuento: 30000 }))
      .toBe('Perfecto, por transferencia: el alias te llega cuando el pedido esté listo. Total $30.000. ¿Lo confirmo?');
  });
  it('link de Mercado Pago: va con el pedido confirmado, sin descuento', () => {
    expect(respuestaFormaDePago({ ...base, forma: 'link', tipo: 'domicilio', total: 100000, totalDescuento: 92000 }))
      .toBe('Perfecto, con link de Mercado Pago: te lo paso con el pedido confirmado. Total $100.000. ¿Lo confirmo?');
  });
  it('lo que queda en las notas para el local', () => {
    expect(notaFormaDePago('efectivo')).toBe('Paga con efectivo');
    expect(notaFormaDePago('transferencia')).toBe('Paga con transferencia');
    expect(notaFormaDePago('link')).toBe('Paga con link de Mercado Pago');
  });
});
