import { registradoDelRenglon } from './renglones-juntos';

// El caso real: LEONCIO ARIZU 0175-00004815, La Linda Malbec (24/11/2026).
const DESC = 'LA LINDA MALBEC Caja 6x750ml';
const leido = (cantidad: number, extra: any = {}) => ({ descripcion: DESC, cantidad, unidadesPorBulto: 6, interpretado: { cantidad }, ...extra });
const PAGO = { renglon: 1, producto_id: 'p', descripcion: DESC, entra_como: 'abiertas', unidades_por_bulto: 6, unidades: 22, cantidad_stock: 132 };
const SIN_CARGO = { renglon: 2, producto_id: 'p', descripcion: DESC, entra_como: 'junto en el 1', unidades_por_bulto: 6, unidades: 0, cantidad_stock: null };

describe('lo registrado que le toca a cada renglón juntado', () => {
  it('La Linda Malbec: de las 132 botellas, 84 son de las 14 cajas y el resto de las 8 sin cargo', () => {
    expect(registradoDelRenglon(PAGO, [PAGO, SIN_CARGO], [leido(14), leido(8)])).toBe(84);
  });

  it('sin renglones juntados no cambia nada', () => {
    expect(registradoDelRenglon(PAGO, [PAGO], [leido(22)])).toBe(132);
    expect(registradoDelRenglon(PAGO, [PAGO, { ...SIN_CARGO, entra_como: 'junto en el 3' }], [leido(14), leido(8)])).toBe(132);
    expect(registradoDelRenglon({ ...PAGO, cantidad_stock: null }, [PAGO, SIN_CARGO], [leido(14), leido(8)])).toBeNull();
  });

  it.each([
    ['la persona cambió la cantidad (14 + 8 no da 20)', { ...PAGO, unidades: 20 }, SIN_CARGO, [leido(14), leido(8)]],
    ['es otro producto', PAGO, { ...SIN_CARGO, producto_id: 'otro' }, [leido(14), leido(8)]],
    ['no tiene producto', { ...PAGO, producto_id: null }, { ...SIN_CARGO, producto_id: null }, [leido(14), leido(8)]],
    ['viene en otra presentación', PAGO, SIN_CARGO, [leido(14), leido(8, { unidadesPorBulto: 12 })]],
    ['la lectura dice otra cosa', PAGO, SIN_CARGO, [leido(14), leido(8, { descripcion: 'LA LINDA ROSE' })]],
    ['no se leyó la cantidad', PAGO, SIN_CARGO, [leido(14), leido(0)]],
    ['falta la lectura del renglón', PAGO, SIN_CARGO, [leido(14)]],
  ])('si hay algo que suponer se compara todo, y el repaso frena igual: %s', (_que, pago, sinCargo, items) => {
    expect(registradoDelRenglon(pago, [pago, sinCargo], items)).toBe(132);
  });
});
