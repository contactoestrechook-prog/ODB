// El pedido pagado en efectivo o transferencia se cobra con el descuento (Leandro, 5/12/2026:
// «lo cotiza y le ponen en efectivo 176.100, en transferencia 158.490. De hecho, la clienta ya
// transfirió… no me está tomando el descuento, me está poniendo como que es a 176.100»).
// Con DOM-89B2B4B0C7C1 tal como está en la base.
import { contadoParaEntregar, renglonesParaCobrar, textoDelCobro, totalContado, totalSegunMedio } from './cobro-contado';
import { cobroDe, armarEnvio, type FilaEnvio } from './envios';
import { lineaDelCobroContado, textoDelAviso, type PedidoParaAviso } from '../avisos/aviso-pedido';

const ANGELICA = '5802ddf4-5350-44dd-9ae6-a42fe02f2a2c';
const LUCA = '4a48f1fc-4ee5-483d-8ff2-95ad2e43fa95';
// pedidos_items como los trae la base (producto:productos(categoria:categorias(nombre)))
const ITEMS = [
  { producto_id: ANGELICA, cantidad: 4, precio_unitario: 33500, producto: { sku: 'L136', nombre: 'Angelica Zapata Cabernet Franc', categoria: { nombre: 'Vinos Tintos Cabernet Franc' } } },
  { producto_id: LUCA, cantidad: 1, precio_unitario: 42100, producto: { sku: 'L1931', nombre: 'Luca Malbec', categoria: { nombre: 'Vinos Tintos Malbec' } } },
];
const QUESO = { producto_id: 'q1', cantidad: 2, precio_unitario: 10000, producto: { sku: 'Q1', nombre: 'Queso Danbo', categoria: { nombre: 'quesos' } } };

describe('en efectivo o por transferencia, el pedido se cobra con el descuento', () => {
  it('DOM-89B2B4B0C7C1: $176.100 de lista, $158.490 por transferencia (lo mismo que cotizó el bot)', () => {
    const contado = totalContado(176100, renglonesParaCobrar(ITEMS));
    expect(contado).toBe(158490);
    expect(totalSegunMedio(176100, contado, 'transferencia')).toBe(158490);
    expect(totalSegunMedio(176100, contado, 'efectivo')).toBe(158490);
    // con tarjeta, cuenta corriente o Mercado Pago, el de lista
    expect(totalSegunMedio(176100, contado, 'tarjeta')).toBe(176100);
    expect(totalSegunMedio(176100, contado, 'cta_cte')).toBe(176100);
    expect(totalSegunMedio(176100, contado, null)).toBe(176100);
    expect(textoDelCobro(176100, contado, 'transferencia')).toBe('$158.490 (con el 10% de descuento; con tarjeta, $176.100)');
  });

  it('solo los vinos y las bebidas con alcohol tienen el descuento; el queso no', () => {
    expect(totalContado(196100, renglonesParaCobrar([...ITEMS, QUESO]))).toBe(178490);
    expect(totalContado(20000, renglonesParaCobrar([QUESO]))).toBeNull();
  });

  it('al mayorista no se le descuenta', () => {
    expect(totalContado(176100, renglonesParaCobrar(ITEMS), true)).toBeNull();
    expect(contadoParaEntregar('transferencia', renglonesParaCobrar(ITEMS), true)).toBeNull();
  });

  it('«Entregar» le pasa a la base el porcentaje y los productos, solo en efectivo o transferencia', () => {
    expect(contadoParaEntregar('transferencia', renglonesParaCobrar([...ITEMS, QUESO]))).toEqual({ porcentaje: 10, productos: [ANGELICA, LUCA] });
    expect(contadoParaEntregar('efectivo', renglonesParaCobrar(ITEMS))).toEqual({ porcentaje: 10, productos: [ANGELICA, LUCA] });
    expect(contadoParaEntregar('tarjeta', renglonesParaCobrar(ITEMS))).toBeNull();
    expect(contadoParaEntregar('mercadopago', renglonesParaCobrar(ITEMS))).toBeNull();
    expect(contadoParaEntregar('transferencia', renglonesParaCobrar([QUESO]))).toBeNull();
  });

  it('Envíos: «Se cobra al entregar: transferencia · $158.490…» y el importe para la puerta', () => {
    const fila: FilaEnvio = {
      id: '99bb1095-0de1-4124-b26b-2f19da8d2edb', canal: 'domicilio', estado: 'listo', total: '176100.00', qr_retiro: 'DOM-89B2B4B0C7C1', origen: 'bot',
      creado_en: '2026-12-05T16:09:19Z', pagado_en: null, forma_pago: 'transferencia', destino_direccion: 'St Thomas Norte, Pilar 43',
      cliente: { nombre: 'Andy Lote 43 St Thomas Casa Naranja', telefono: null, mayorista: false }, items: ITEMS,
    };
    const e = armarEnvio(fila, { ahora: new Date('2026-12-05T16:30:00Z') });
    expect(e.totalContado).toBe(158490);
    expect(e.cobro.importe).toBe(158490);
    expect(e.cobro.texto).toBe('Se cobra al entregar: transferencia · $158.490 (con el 10% de descuento; con tarjeta, $176.100)');
    // con tarjeta no cambia nada
    expect(cobroDe({ ...fila, forma_pago: 'tarjeta' }, 158490)).toMatchObject({ texto: 'Se cobra al entregar: tarjeta', importe: 176100 });
  });

  it('el aviso PEDIDO NUEVO dice lo que se cobra por transferencia', () => {
    const p: PedidoParaAviso = {
      id: '99bb1095-0de1-4124-b26b-2f19da8d2edb', qr_retiro: 'DOM-89B2B4B0C7C1', canal: 'domicilio', estado: 'recibido', total: 176100, totalContado: 158490,
      creado_en: '2026-12-05T16:09:19Z', notas: null, destino_direccion: 'St Thomas Norte, Pilar 43', entrega_fecha: null, entrega_franja: null, pagado_en: null,
      forma_pago: 'transferencia', cliente: { nombre: 'Andy', telefono: null }, telefonoReal: null, items: [], esDelBot: true, origen: 'bot',
    };
    expect(lineaDelCobroContado(p)).toBe('Por transferencia se cobran $158.490 (con el 10% de descuento; con tarjeta, $176.100).');
    expect(textoDelAviso(p, { conRenglones: false, ahora: new Date('2026-12-05T16:10:00Z') }))
      .toContain('Total: $176.100. Se cobra al recibir.\nPor transferencia se cobran $158.490 (con el 10% de descuento; con tarjeta, $176.100).');
    // con tarjeta, o ya pagado, no hay renglón
    expect(lineaDelCobroContado({ ...p, forma_pago: 'tarjeta' })).toBeNull();
    expect(lineaDelCobroContado({ ...p, pagado_en: '2026-12-05T16:20:00Z' })).toBeNull();
  });
});
