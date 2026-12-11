import { pedidoManual } from './pedido-manual';
import { origenDelPedido } from '../avisos/aviso-pedido';

const VINO = '11111111-1111-4111-8111-111111111111';
const PAPAS = '22222222-2222-4222-8222-222222222222';
const base = { nombre: 'Marta', celular: '11 2345-6789', items: [{ productoId: VINO, cantidad: 6 }] };

describe('nuevo pedido cargado a mano', () => {
  it('arma el pedido limpio: celular de WhatsApp, retiro por defecto y sin pago dicho', () => {
    expect(pedidoManual(base)).toEqual({
      nombre: 'Marta', celular: '5491123456789', tipo: 'retiro', direccion: null, formaPago: null, notas: null,
      items: [{ producto_id: VINO, cantidad: 6 }],
    });
  });

  it('el celular es opcional, pero si lo escriben tiene que entenderse', () => {
    expect((pedidoManual({ ...base, celular: '' }) as any).celular).toBeNull();
    expect(pedidoManual({ ...base, celular: '2345' })).toBe('El celular no se entiende: escribilo con la característica, por ejemplo 11 2345-6789.');
  });

  it('pide el nombre y al menos un producto', () => {
    expect(pedidoManual({ ...base, nombre: '   ' })).toBe('Falta el nombre del cliente.');
    expect(pedidoManual({ ...base, items: [] })).toBe('Agregá al menos un producto.');
  });

  it('el mismo producto dos veces va en un solo renglón, con las cantidades sumadas', () => {
    const p: any = pedidoManual({ ...base, items: [{ productoId: VINO, cantidad: 2 }, { productoId: PAPAS, cantidad: 1.5 }, { productoId: VINO, cantidad: 4 }] });
    expect(p.items).toEqual([{ producto_id: VINO, cantidad: 6 }, { producto_id: PAPAS, cantidad: 1.5 }]);
  });

  it('frena cantidades en cero, negativas o enormes y productos que no se reconocen', () => {
    expect(pedidoManual({ ...base, items: [{ productoId: VINO, cantidad: 0 }] })).toBe('Hay una cantidad en cero: poné cuántos o sacá el producto.');
    expect(pedidoManual({ ...base, items: [{ productoId: VINO, cantidad: -2 }] })).toBe('Hay una cantidad en cero: poné cuántos o sacá el producto.');
    expect(pedidoManual({ ...base, items: [{ productoId: VINO, cantidad: 10000 }] })).toBe('Hay una cantidad demasiado grande: revisala.');
    expect(pedidoManual({ ...base, items: [{ productoId: 'vino', cantidad: 1 }] })).toBe('Hay un producto que no se reconoce: sacalo y buscalo de nuevo.');
  });

  it('un envío necesita la dirección; un retiro no la guarda', () => {
    expect(pedidoManual({ ...base, tipo: 'envio', direccion: '  ' })).toBe('Falta la dirección de entrega.');
    expect((pedidoManual({ ...base, tipo: 'envio', direccion: 'Barrio  El Centauro,\n lote 123' }) as any).direccion).toBe('Barrio El Centauro, lote 123');
    expect((pedidoManual({ ...base, tipo: 'retiro', direccion: 'Calle 1' }) as any).direccion).toBeNull();
  });

  it('la forma de pago solo puede ser una de las que usa la caja', () => {
    expect((pedidoManual({ ...base, formaPago: 'transferencia' }) as any).formaPago).toBe('transferencia');
    expect((pedidoManual({ ...base, formaPago: 'bitcoin' }) as any).formaPago).toBeNull();
  });

  it('la nota va en una sola línea y con tope', () => {
    const p: any = pedidoManual({ ...base, notas: 'Factura A\n\ncon CUIT   30-1' });
    expect(p.notas).toBe('Factura A con CUIT 30-1');
    expect((pedidoManual({ ...base, notas: 'x'.repeat(400) }) as any).notas).toHaveLength(300);
  });

  it('frena más de 60 productos distintos', () => {
    const items = Array.from({ length: 61 }, (_, i) => ({ productoId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, cantidad: 1 }));
    expect(pedidoManual({ ...base, items })).toBe('Son más de 60 productos: partilo en dos pedidos.');
  });
});

describe('el aviso a administración de un pedido cargado a mano', () => {
  it('dice que lo cargó una persona en el panel, aunque quede enlazado a su WhatsApp', () => {
    expect(origenDelPedido({ qr_retiro: 'DOM-ABC', canal: 'domicilio', esDelBot: true, origen: 'panel' })).toBe('panel');
  });
});
