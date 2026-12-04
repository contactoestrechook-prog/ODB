// NUNCA EL MISMO PEDIDO DOS VECES (4/12/2026, banco pedido-03): el pedido ya estaba confirmado, el
// cliente dijo «efectivo», el bot volvió a armar el resumen y con el «si» siguiente creó otro igual.
import { mismoPedido, respuestaFormaDePagoConfirmado } from './proceso-pedido';

const pesos = (n: number) => Math.round(n).toLocaleString('es-AR');

describe('con el pedido ya confirmado, la forma de pago es una línea (sin «¿Lo confirmo?» ni lista)', () => {
  it('efectivo y transferencia con el total con descuento; tarjeta con el de lista', () => {
    expect(respuestaFormaDePagoConfirmado({ forma: 'efectivo', tipo: 'domicilio', total: 75200, totalDescuento: 75200, pesos })).toBe('Perfecto, efectivo al recibir: $75.200.');
    expect(respuestaFormaDePagoConfirmado({ forma: 'efectivo', tipo: 'pickup', total: 45800, totalDescuento: 41220, pesos })).toBe('Perfecto, efectivo al retirar: $41.220.');
    expect(respuestaFormaDePagoConfirmado({ forma: 'transferencia', tipo: 'pickup', total: 45800, totalDescuento: 41220, pesos })).toBe('Perfecto, por transferencia: $41.220. El alias te llega cuando el pedido esté listo.');
    expect(respuestaFormaDePagoConfirmado({ forma: 'tarjeta', tipo: 'pickup', total: 45800, totalDescuento: 41220, pesos })).toBe('Perfecto, tarjeta al retirar: $45.800.');
  });
  it('nunca pide confirmar de nuevo', () => {
    for (const forma of ['efectivo', 'tarjeta', 'transferencia'] as const) expect(respuestaFormaDePagoConfirmado({ forma, total: 1000, pesos })).not.toMatch(/confirmo|•/i);
  });
});

describe('¿es el mismo pedido?', () => {
  const a = { tipo: 'domicilio', items: [{ sku: 'L1', cantidad: 16 }, { sku: 'L2', cantidad: 2 }] };
  it('mismos productos, cantidades y entrega (en cualquier orden): sí', () => {
    expect(mismoPedido(a, { tipo: 'domicilio', items: [{ sku: 'L2', cantidad: 2 }, { sku: 'L1', cantidad: 16 }] })).toBe(true);
  });
  it('otra cantidad, otro producto u otra entrega: no (es un pedido nuevo)', () => {
    expect(mismoPedido(a, { tipo: 'domicilio', items: [{ sku: 'L1', cantidad: 12 }, { sku: 'L2', cantidad: 2 }] })).toBe(false);
    expect(mismoPedido(a, { tipo: 'domicilio', items: [{ sku: 'L1', cantidad: 16 }] })).toBe(false);
    expect(mismoPedido(a, { tipo: 'pickup', items: a.items })).toBe(false);
  });
  it('sin renglones no hay nada que comparar', () => {
    expect(mismoPedido({ tipo: 'pickup', items: [] }, { tipo: 'pickup', items: [] })).toBe(false);
    expect(mismoPedido(null, a)).toBe(false);
  });
});
