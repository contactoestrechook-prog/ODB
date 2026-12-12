// EDITAR UN PEDIDO QUE YA ENTRÓ (3/12/2026). Leandro: «estos pedidos jaqui me está pidiendo poder
// editarlo». La base hace la transacción (editar_pedido; ensayada en la base real con
// DOM-C7ADBB191221 y deshecha). Acá: lo que manda la pantalla pasado en limpio, lo que se le avisa a
// quien arma, el alias con el total nuevo y cómo se cuenta en el historial.
jest.mock('./alias-pendiente', () => ({ ...jest.requireActual('./alias-pendiente'), pasarAliasPendiente: jest.fn(async () => true) }));
import { BadRequestException } from '@nestjs/common';
import { argumentosDeEdicion, avisoParaQuienArma, diaLegible, lineasDeEdicion, renglonParaQuienArma } from './editar-pedido';
import { pasarAliasPendiente } from './alias-pendiente';
import { SalonService } from '../salon/salon.service';

const PEDIDO = '4d0c6adc-18cb-4042-91de-f9041c265439';
const COCA = 'f89c8a1c-d7ad-4cbe-9bf7-7476ba6166d0';
const SEVEN = 'f95c4054-7169-4858-aa70-ed9fbb334bfb';
const HIELO = 'ed949ab6-b02d-4f56-ad28-d7f594936a52';
const JAQUI = { sub: 'caee01ea-af7f-4358-b41b-f6e91710dd4f', rol: 'dueno' };
const ALEXIS = '65b928b5-0000-4000-8000-000000000001';

describe('Editar un pedido: lo que manda la pantalla', () => {
  it('el caso de Jaqui: baja, saca, suma, pago y nota, cada cosa en su campo', () => {
    const a = argumentosDeEdicion({
      productos: [{ productoId: COCA, antes: 8, cantidad: 6 }, { productoId: SEVEN, antes: 6, cantidad: 0 }, { productoId: HIELO, antes: 0, cantidad: 1 }],
      formaPago: 'mercadopago',
      notas: '  Paga con link de Mercado Pago.\r\nLlega a las 11, todo frío.  ',
    });
    expect(a.p_renglones).toEqual([
      { producto_id: COCA, antes: 8, cantidad: 6 },
      { producto_id: SEVEN, antes: 6, cantidad: 0 },
      { producto_id: HIELO, antes: 0, cantidad: 1 },
    ]);
    expect(a.p_campos).toEqual({ forma_pago: 'mercadopago', notas: 'Paga con link de Mercado Pago.\nLlega a las 11, todo frío.' });
  });

  it('lo que no viene no se toca; fecha y franja vacías = lo antes posible y sin franja', () => {
    expect(argumentosDeEdicion({ entregaFecha: '', entregaFranja: null }).p_campos).toEqual({ entrega_fecha: null, entrega_franja: null });
    expect(argumentosDeEdicion({ entregaFecha: '2026-12-05', entregaFranja: 'mañana' }).p_campos).toEqual({ entrega_fecha: '2026-12-05', entrega_franja: 'mañana' });
    expect(argumentosDeEdicion({ notas: '   ' }).p_campos).toEqual({ notas: null });
  });

  it('la dirección se limpia como al entrar el pedido', () => {
    expect(argumentosDeEdicion({ direccion: '  Sargento Cabral 5600,\n   lote 111 ' }).p_campos.destino_direccion).toBe('Sargento Cabral 5600, lote 111');
  });

  it('las cantidades por kilo quedan con 3 decimales', () => {
    expect(argumentosDeEdicion({ productos: [{ productoId: COCA, antes: 1, cantidad: 1.0504 }] }).p_renglones[0].cantidad).toBe(1.05);
  });

  it('frena lo que se nota sin ir a la base, con palabras', () => {
    const frena = (b: any, msj: string) => {
      expect(() => argumentosDeEdicion(b)).toThrow(BadRequestException);
      expect(() => argumentosDeEdicion(b)).toThrow(msj);
    };
    frena({}, 'No cambiaste nada');
    frena({ productos: [] }, 'No cambiaste nada');
    frena({ productos: [{ productoId: 'x', antes: 1, cantidad: 2 }] }, 'Falta decir qué producto');
    frena({ productos: [{ productoId: COCA, antes: 1, cantidad: -1 }] }, 'Poné una cantidad de 0 a 9999');
    frena({ productos: [{ productoId: COCA, antes: 1, cantidad: 'dos' }] }, 'Poné una cantidad de 0 a 9999');
    frena({ productos: [{ productoId: COCA, antes: 1, cantidad: 2 }, { productoId: COCA, antes: 1, cantidad: 3 }] }, 'Un producto vino dos veces');
    frena({ entregaFecha: '5/12' }, 'La fecha no se entiende');
    frena({ entregaFranja: 'noche' }, 'La franja es «mañana» o «tarde»');
    frena({ direccion: '   ' }, 'Falta la dirección');
    frena({ formaPago: 'cheque' }, 'Elegí cómo paga');
    frena({ notas: 'x'.repeat(2001) }, 'La nota es muy larga');
  });
});

describe('Editar un pedido: a quien lo arma', () => {
  it('cada cambio dice qué hacer con el carro', () => {
    expect(renglonParaQuienArma({ nombre: 'Coca Cola 1.75l', antes: 8, despues: 6 })).toBe('Coca Cola 1.75l: ahora son 6 (eran 8).');
    expect(renglonParaQuienArma({ nombre: 'Seven Up 1.5L', antes: 6, despues: 0 })).toBe('Ya no va Seven Up 1.5L (eran 6): si lo cargaste, sacalo del carro.');
    expect(renglonParaQuienArma({ nombre: 'Hielo Bolsa 5KG', antes: 0, despues: 1 })).toBe('Se sumó: 1 × Hielo Bolsa 5KG.');
    expect(renglonParaQuienArma({ nombre: 'Queso Danbo', antes: 1.5, despues: 1.05 })).toBe('Queso Danbo: ahora son 1,05 (eran 1,5).');
  });

  it('un mensaje por cambio y el cierre; con muchos, se juntan (el WhatsApp muestra 4)', () => {
    const p = (n: number) => ({ producto_id: String(n), nombre: `P${n}`, antes: 1, despues: 2, precio: 1 });
    expect(avisoParaQuienArma({ productos: [p(1)] })).toEqual(['P1: ahora son 2 (eran 1).', 'Armalo con estos cambios.']);
    expect(avisoParaQuienArma({ productos: [p(1), p(2), p(3), p(4), p(5)] })).toEqual([
      'P1: ahora son 2 (eran 1).', 'P2: ahora son 2 (eran 1).', 'Y 3 cambios más: miralos en el pedido.', 'Armalo con estos cambios.',
    ]);
  });

  it('la nota nueva también le llega; la entrega y el pago no (no cambian el armado)', () => {
    expect(avisoParaQuienArma({ despues: { notas: 'Sin Tita ni Rhodesia' } })).toEqual(['Cambió la nota del pedido: «Sin Tita ni Rhodesia».', 'Armalo con estos cambios.']);
    expect(avisoParaQuienArma({ productos: [], despues: { forma_pago: 'mercadopago', entrega_franja: 'tarde' } })).toEqual([]);
  });
});

describe('Editar un pedido: el historial', () => {
  it('título con el total de antes y de ahora, y cada cambio en su renglón', () => {
    const l = lineasDeEdicion({
      productos: [
        { nombre: 'Coca Cola 1.75l', antes: 8, despues: 6 },
        { nombre: 'Seven Up 1.5L', antes: 6, despues: 0 },
        { nombre: 'Hielo Bolsa 5KG', antes: 0, despues: 1 },
      ],
      antes: { forma_pago: 'tarjeta', notas: 'Paga con tarjeta.' },
      despues: { forma_pago: 'mercadopago', notas: 'Paga con link de Mercado Pago.' },
      total_antes: 75800, total: 49500, cambios_anulados: 0,
    });
    expect(l.que).toBe('Editó el pedido ($75.800 → $49.500)');
    expect(l.renglones).toEqual([
      'Coca Cola 1.75l: de 8 a 6',
      'Sacó Seven Up 1.5L (eran 6)',
      'Sumó 1 × Hielo Bolsa 5KG',
      'Pago: Mercado Pago (antes: tarjeta)',
      'Nota nueva: «Paga con link de Mercado Pago.»',
    ]);
  });

  it('la entrega se cuenta en palabras', () => {
    expect(lineasDeEdicion({ antes: { entrega_fecha: '2026-12-05', entrega_franja: 'mañana' }, despues: { entrega_fecha: '2026-12-06', entrega_franja: null } }).renglones)
      .toEqual(['Entrega: domingo 6/12 (antes: sábado 5/12 a la mañana)']);
    expect(lineasDeEdicion({ antes: { entrega_franja: 'mañana' }, despues: { entrega_franja: 'tarde' } }).renglones).toEqual(['Franja: tarde (antes: mañana)']);
    expect(lineasDeEdicion({ antes: { entrega_fecha: null }, despues: { entrega_fecha: '2026-12-05' } }).renglones).toEqual(['Día de entrega: sábado 5/12 (antes: lo antes posible)']);
    expect(lineasDeEdicion({ antes: { destino_direccion: 'Lote 11' }, despues: { destino_direccion: 'Lote 111' } }).renglones).toEqual(['Dirección: Lote 111 (antes: Lote 11)']);
  });

  it('sin cambio de total, el título no lo dice; lo anulado se cuenta', () => {
    const l = lineasDeEdicion({ productos: [{ nombre: 'X', antes: 1, despues: 0 }], total_antes: 100, total: 100, cambios_anulados: 1 });
    expect(l.que).toBe('Editó el pedido');
    expect(l.renglones).toContain('Se anuló el cambio que se le iba a preguntar al cliente');
  });

  it('el día se dice como en Argentina', () => {
    expect(diaLegible('2026-12-05')).toBe('sábado 5/12');
    expect(diaLegible(null)).toBe('lo antes posible');
  });
});

describe('Editar un pedido: el servicio', () => {
  function armar(respuesta: any, error: any = null) {
    const rpc = jest.fn(async () => ({ data: respuesta, error }));
    const s = new SalonService({ rpc } as any, {} as any, {} as any, {} as any);
    const avisar = jest.spyOn(s as any, 'avisarCambiosAQuienArma').mockResolvedValue('Alexis luna');
    (pasarAliasPendiente as jest.Mock).mockClear();
    return { s, rpc, avisar };
  }
  const editado = (extra: Record<string, unknown> = {}) => ({
    cambios: 1, productos: [{ producto_id: COCA, nombre: 'Coca Cola 1.75l', antes: 8, despues: 6, precio: 4600 }], antes: {}, despues: {},
    totalAntes: 75800, total: 66600, estado: 'en_preparacion', asignadoA: ALEXIS, canal: 'domicilio', ...extra,
  });

  it('le pasa a la base el pedido, los renglones, los campos y quién lo editó', async () => {
    const { s, rpc } = armar(editado());
    const r = await s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 6 }], formaPago: 'tarjeta' }, JAQUI);
    expect(rpc).toHaveBeenCalledWith('editar_pedido', {
      p_pedido: PEDIDO, p_renglones: [{ producto_id: COCA, antes: 8, cantidad: 6 }], p_campos: { forma_pago: 'tarjeta' }, p_usuario: JAQUI.sub,
    });
    expect(r).toMatchObject({ ok: true, total: 66600, avisado: 'Alexis luna' });
  });

  it('a quien lo está armando le llega cada cambio; si no hay nadie, o lo editó él, o ya está listo, no', async () => {
    const { s, avisar } = armar(editado());
    await s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 6 }] }, JAQUI);
    expect(avisar).toHaveBeenCalledWith(PEDIDO, ['Coca Cola 1.75l: ahora son 6 (eran 8).', 'Armalo con estos cambios.'], JAQUI);
    for (const extra of [{ asignadoA: null }, { asignadoA: JAQUI.sub }, { estado: 'listo' }, { estado: 'en_camino', productos: [] }]) {
      const x = armar(editado(extra));
      const r = await x.s.editar(PEDIDO, { notas: 'algo' }, JAQUI);
      expect(x.avisar).not.toHaveBeenCalled();
      expect(r.avisado).toBeNull();
    }
  });

  it('si el aviso falla, lo editado queda igual', async () => {
    const { s, avisar } = armar(editado());
    avisar.mockRejectedValueOnce(new Error('sin WhatsApp'));
    const r = await s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 6 }] }, JAQUI);
    expect(r).toMatchObject({ ok: true, total: 66600, avisado: null });
  });

  it('listo y con otro total (o pasa a transferencia): el alias sale con lo que quedó', async () => {
    const a = armar(editado({ estado: 'listo' }));
    expect((await a.s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 6 }] }, JAQUI)).aliasSalio).toBe(true);
    expect(pasarAliasPendiente).toHaveBeenCalledWith(expect.anything(), PEDIDO);
    const b = armar(editado({ estado: 'listo', productos: [], despues: { forma_pago: 'transferencia' } }));
    expect((await b.s.editar(PEDIDO, { formaPago: 'transferencia' }, JAQUI)).aliasSalio).toBe(true);
    // en preparación, o si solo cambió la nota, no
    const c = armar(editado());
    await c.s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 6 }] }, JAQUI);
    const d = armar(editado({ estado: 'listo', productos: [], despues: { notas: 'x' } }));
    await d.s.editar(PEDIDO, { notas: 'x' }, JAQUI);
    expect(pasarAliasPendiente).not.toHaveBeenCalled();
  });

  it('lo que la base no deja se ve tal cual; sin cambios, no avisa nada', async () => {
    const { s } = armar(null, { message: 'Coca Cola 1.75l cambió mientras lo editabas (ahora lleva 6): cerrá y volvé a abrir el pedido' });
    await expect(s.editar(PEDIDO, { productos: [{ productoId: COCA, antes: 8, cantidad: 5 }] }, JAQUI)).rejects.toThrow('cambió mientras lo editabas');
    const x = armar({ cambios: 0, total: 75800, totalAntes: 75800, estado: 'recibido', asignadoA: ALEXIS });
    const r = await x.s.editar(PEDIDO, { entregaFranja: 'mañana' }, JAQUI);
    expect(r).toMatchObject({ ok: true, cambios: 0, avisado: null, aliasSalio: false });
    expect(x.avisar).not.toHaveBeenCalled();
  });

  it('un pedido que no es un pedido no llega a la base', async () => {
    const { s, rpc } = armar(editado());
    await expect(s.editar('x', { notas: 'a' }, JAQUI)).rejects.toThrow('No existe el pedido');
    expect(rpc).not.toHaveBeenCalled();
  });
});

// RETIRO ↔ ENVÍO (12/12/2026): antes no había cómo; el bot dejaba una nota y el pedido salía como retiro
describe('retiro ↔ envío en «Editar pedido»', () => {
  it('manda el canal a la base, y frena lo que no es retiro ni envío', () => {
    expect(argumentosDeEdicion({ canal: 'domicilio', direccion: 'St Thomas Oeste lote 509' }).p_campos).toEqual({ canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509' });
    expect(argumentosDeEdicion({ canal: 'pickup' }).p_campos).toEqual({ canal: 'pickup' });
    expect(() => argumentosDeEdicion({ canal: 'camion' as any })).toThrow(/retiro en la sucursal o envío a domicilio/);
  });
  it('el historial y quien arma lo leen en una línea', () => {
    const d = { productos: [], antes: { canal: 'pickup', destino_direccion: null }, despues: { canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509' }, total_antes: 181200, total: 181200 };
    expect(lineasDeEdicion(d).renglones).toEqual(['Pasa a envío a St Thomas Oeste lote 509 (era para retirar)']);
    expect(lineasDeEdicion({ ...d, despues: { canal: 'pickup', destino_direccion: null } }).renglones).toEqual(['Pasa a retiro en la sucursal (era con envío)']);
    expect(avisoParaQuienArma({ productos: [], despues: d.despues })).toEqual(['Pasa a envío a St Thomas Oeste lote 509 (era para retirar).', 'Armalo con estos cambios.']);
  });
});
