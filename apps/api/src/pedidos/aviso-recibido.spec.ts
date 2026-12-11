// «Recibimos tu pedido» al que compra en la web (Leandro, 11/12/2026).
import { Logger } from '@nestjs/common';
import {
  avisarRecibido, diaAR, esParaRecibido, EVENTO_RECIBIDO, lineaDeRecibido, primerNombre, puedeEscribirAlCliente,
  renglonRecibido, textoRecibido, type PedidoParaRecibido,
} from './aviso-recibido';

jest.mock('../comun/whatsapp', () => ({ enviarTextoWhatsapp: jest.fn() }));
jest.mock('../comun/lineas', () => ({ hayWhatsapp: () => true }));
import { enviarTextoWhatsapp } from '../comun/whatsapp';

// en hora de Buenos Aires (-03:00)
const viernes15 = new Date('2026-12-11T15:00:00-03:00');
const viernes23 = new Date('2026-12-11T23:10:00-03:00');
const sabado7 = new Date('2026-12-12T07:59:00-03:00');
const domingo12 = new Date('2026-12-13T12:00:00-03:00');
const lunes8 = new Date('2026-12-14T08:00:00-03:00');

const pedido = (o: Partial<PedidoParaRecibido> = {}): PedidoParaRecibido => ({
  id: 'p1', estado: 'recibido', canal: 'pickup', origen: 'web', total: 61300, qr_retiro: 'PICKUP-3F9K2Q',
  destino_direccion: null, contacto_nombre: 'martín pérez', contacto_telefono: '5491151775014',
  creado_en: '2026-12-11T14:58:00-03:00', cliente: null,
  items: [
    { cantidad: 2, precio_unitario: 12000, producto: { nombre: 'Fernet Branca 750 ml', vendido_por_peso: false } },
    { cantidad: 0.5, precio_unitario: 19600, producto: { nombre: 'Jamón crudo', vendido_por_peso: true } },
    { cantidad: 1, precio_unitario: 27500, producto: { nombre: 'Rutini Malbec 750 ml', vendido_por_peso: false } },
  ],
  ...o,
});

describe('cuándo se le puede escribir', () => {
  it('de 8 a 22, de lunes a sábado', () => {
    expect(diaAR(domingo12)).toBe(0);
    expect(puedeEscribirAlCliente(viernes15)).toBe(true);
    expect(puedeEscribirAlCliente(lunes8)).toBe(true);
    expect(puedeEscribirAlCliente(viernes23)).toBe(false);
    expect(puedeEscribirAlCliente(sabado7)).toBe(false);
  });
  it('el domingo nunca, aunque sea mediodía', () => {
    expect(puedeEscribirAlCliente(domingo12)).toBe(false);
  });
});

describe('el mensaje', () => {
  it('retiro: código, lo que pidió con su importe, total y cómo sigue', () => {
    expect(textoRecibido(pedido())).toBe([
      'Hola Martín, recibimos tu pedido PICKUP-3F9K2Q en la web de O.D.B.',
      '',
      '2 × Fernet Branca 750 ml · $24.000',
      '0,5 kg de Jamón crudo · $9.800',
      '1 × Rutini Malbec 750 ml · $27.500',
      'Total: $61.300',
      '',
      'Lo retirás en Saint Thomas (Av. Mariano Castex 3601, Canning), sin bajarte del auto. Te escribimos por acá cuando esté listo.',
      '¿Querés cambiar o sumar algo? Respondé este mensaje.',
    ].join('\n'));
  });

  it('envío: la dirección que dejó y sin decir nada de costo de envío', () => {
    const t = textoRecibido(pedido({ canal: 'domicilio', destino_direccion: 'St Thomas Norte lote 118', qr_retiro: 'DOM-77AB12' }));
    expect(t).toContain('recibimos tu pedido DOM-77AB12');
    expect(t).toContain('Va a St Thomas Norte lote 118. Te escribimos por acá cuando salga.');
    expect(t).not.toMatch(/env[ií]o|flete|cargo|costo/i);
  });

  it('sin un nombre que se pueda decir, «Hola,» a secas; de la app dice «la app»', () => {
    expect(textoRecibido(pedido({ contacto_nombre: '123', origen: 'app' }))).toMatch(/^Hola, recibimos tu pedido PICKUP-3F9K2Q en la app de O\.D\.B\./);
    expect(primerNombre(null, 'ANA LÍA')).toBe('Ana');
    expect(primerNombre('<b>', 'x')).toBeNull();
  });

  it('un renglón sin precio no inventa un importe', () => {
    expect(renglonRecibido({ cantidad: 3, precio_unitario: null, producto: { nombre: 'Hielo 2 kg' } })).toBe('3 × Hielo 2 kg');
  });

  it('el historial lo dice claro', () => {
    expect(EVENTO_RECIBIDO).not.toBe('aviso_cliente'); // ese es el del faltante
    expect(lineaDeRecibido({})).toBe('Le llegó al cliente por WhatsApp «Recibimos tu pedido»');
  });
});

describe('qué pedidos lo reciben', () => {
  it('web y app, sin estar listos, de las últimas 36 horas', () => {
    expect(esParaRecibido(pedido(), viernes15)).toBe(true);
    expect(esParaRecibido(pedido({ origen: 'bot' }), viernes15)).toBe(false);
    expect(esParaRecibido(pedido({ origen: 'panel' }), viernes15)).toBe(false);
    expect(esParaRecibido(pedido({ estado: 'listo' }), viernes15)).toBe(false);
    expect(esParaRecibido(pedido({ estado: 'cancelado' }), viernes15)).toBe(false);
  });
  it('lo del sábado a la noche todavía sale el lunes a las 8', () => {
    expect(esParaRecibido(pedido({ creado_en: '2026-12-12T22:30:00-03:00' }), lunes8)).toBe(true);
  });
  it('lo de antes de que esto existiera, nunca', () => {
    expect(esParaRecibido(pedido({ creado_en: '2026-12-10T18:00:00-03:00' }), viernes15)).toBe(false);
  });
});

describe('avisarRecibido', () => {
  const log = { log: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as Logger;
  const historial: any[] = [];
  const base = (p: PedidoParaRecibido, yaAvisado = false) => ({
    from: (tabla: string) => {
      const q: any = {
        select: () => q, eq: () => q, in: () => q,
        maybeSingle: async () => ({ data: tabla === 'pedidos' ? p : null, error: null }),
        insert: (fila: any) => { historial.push(fila); return Promise.resolve({ error: null }); },
        then: (ok: any) => ok({ count: yaAvisado ? 1 : 0, error: null }),
      };
      return q;
    },
  }) as any;

  beforeEach(() => { historial.length = 0; (enviarTextoWhatsapp as jest.Mock).mockReset(); process.env.ODB_AVISOS_PEDIDOS = '1'; });
  afterAll(() => { delete process.env.ODB_AVISOS_PEDIDOS; });

  it('en horario sale y queda en el historial', async () => {
    (enviarTextoWhatsapp as jest.Mock).mockResolvedValue({ enviado: true, id: 'wamid.1' });
    expect(await avisarRecibido(base(pedido()), 'p1', log, viernes15)).toBe('enviado');
    expect((enviarTextoWhatsapp as jest.Mock).mock.calls[0][1]).toBe('5491151775014');
    expect(historial).toEqual([expect.objectContaining({ pedido_id: 'p1', evento: EVENTO_RECIBIDO })]);
  });

  it('fuera de horario no sale (lo toma la vuelta a las 8)', async () => {
    expect(await avisarRecibido(base(pedido()), 'p1', log, viernes23)).toBe('fuera_de_horario');
    expect(enviarTextoWhatsapp).not.toHaveBeenCalled();
  });

  it('no se repite', async () => {
    expect(await avisarRecibido(base(pedido(), true), 'p1', log, viernes15)).toBe('ya');
    expect(enviarTextoWhatsapp).not.toHaveBeenCalled();
  });

  it('en una máquina de desarrollo no le escribe a nadie', async () => {
    delete process.env.ODB_AVISOS_PEDIDOS;
    expect(await avisarRecibido(base(pedido()), 'p1', log, viernes15)).toBe('no_corresponde');
    expect(enviarTextoWhatsapp).not.toHaveBeenCalled();
  });

  it('si no salió, no queda anotado (lo vuelve a intentar la vuelta)', async () => {
    (enviarTextoWhatsapp as jest.Mock).mockResolvedValue({ enviado: false, motivo: 'sesión caída' });
    expect(await avisarRecibido(base(pedido()), 'p1', log, viernes15)).toBe('no_salio');
    expect(historial).toEqual([]);
  });
});
