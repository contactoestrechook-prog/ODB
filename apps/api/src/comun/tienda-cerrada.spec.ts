import { PedidosController } from '../pedidos/pedidos.controller';
import { TEXTO_TIENDA_CERRADA, tiendaCerrada } from './tienda-cerrada';

const en = (iso: string) => Date.parse(iso);
const pedir = () => {
  const crearDesdeApp = jest.fn(async () => ({ id: 'p1' }));
  const c: any = Object.create(PedidosController.prototype);
  c.pedidos = { crearDesdeApp };
  c.clienteDeToken = async () => undefined;
  return { crearDesdeApp, hacer: () => c.crearDesdeApp({ items: [{ sku: 'A', cantidad: 1 }] }, undefined, { ip: '10.9.8.7', headers: {} }) };
};

describe('la tienda web, cerrada el 23 y el 24/12/2026', () => {
  afterEach(() => jest.restoreAllMocks());
  it('cerrada hasta el 24 a la noche; abierta desde el viernes 25 a las 0', () => {
    expect(tiendaCerrada(en('2026-12-24T23:59:59-03:00'))).toBe(true);
    expect(tiendaCerrada(en('2026-12-25T00:00:00-03:00'))).toBe(false);
  });
  it('cerrada: no crea el pedido y lo dice bien', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(en('2026-12-24T12:00:00-03:00'));
    const { crearDesdeApp, hacer } = pedir();
    await expect(hacer()).rejects.toThrow(TEXTO_TIENDA_CERRADA);
    expect(crearDesdeApp).not.toHaveBeenCalled();
  });
  it('el 25 lo toma como siempre', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(en('2026-12-25T10:00:00-03:00'));
    const { crearDesdeApp, hacer } = pedir();
    await expect(hacer()).resolves.toEqual({ id: 'p1' });
    expect(crearDesdeApp).toHaveBeenCalledTimes(1);
  });
});
