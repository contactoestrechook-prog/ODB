// DÍAS CON LOS REPARTOS COMPLETOS (Leandro, 23/12/2026: «si hay pedidos para el 24 de diciembre diga
// que los repartos ya están completos y que todo es para retirar por el local»).
import { BotService } from './bot.service';
import { diaCompleto, leerRepartos, textoRepartosCompletos } from '../comun/repartos-completos';
import { PedidosService } from '../pedidos/pedidos.service';

process.env.ANTHROPIC_API_KEY ??= 'test';
// una fecha lejana: la prueba no depende del día en que se corre
const DIA = '2099-12-24';
const OTRO = '2099-12-26';
const TEXTO = textoRepartosCompletos(DIA);
const repartos = (sin_dia: string) => jest.fn(async (f: string) => ({ data: f === 'repartos_completos' ? { dias: [DIA], sin_dia } : null, error: null }));

function armar(sinDia: string, cot?: any) {
  const inserts: any[] = [];
  const b: any = {
    insert: (fila: any) => { inserts.push(fila); return b; }, select: () => b, eq: () => b, not: () => b, in: () => b, gte: () => b, order: () => b, is: () => b,
    limit: () => Object.assign(Promise.resolve({ data: [], error: null }), { maybeSingle: async () => ({ data: cot ?? null, error: null }) }),
    maybeSingle: async () => ({ data: cot ?? null, error: null }), single: async () => ({ data: { id: 'cot-2' }, error: null }),
  };
  const rpc = repartos(sinDia);
  const s: any = new BotService({ from: () => b, rpc } as any, {} as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => ({ existe: true, nombre: 'Ana Paz' }));
  s.nombreDeContacto = jest.fn(async () => '');
  s.pedidoEnCurso = jest.fn(async () => null);
  const x = { sku: 'P1', nombre: 'Picada', cantidad: 2, precioUnitario: 50000, subtotal: 100000, renglon: '2 × $50.000 c/u = $100.000', alcanzaElStock: true };
  s.cotizarPedido = jest.fn(async () => ({ renglones: [x], total: 100000, hayFaltantes: false, sucursalId: 'suc-1' }));
  return { s, inserts, rpc };
}
const pide = (extra: any) => ({ tipo: 'domicilio', nombre: 'Ana Paz', direccion: 'Mitre 1234', items: [{ sku: 'P1', cantidad: 2 }], ...extra });

describe('el bot, con los repartos del día completos', () => {
  it('dice el texto que pidió Leandro', () => {
    expect(textoRepartosCompletos('2026-12-24')).toBe('Los repartos del jueves 24/12 ya están completos: ese día es todo para retirar por el local.');
  });
  it('envío para ese día: el resumen va para retirar, lo dice y se puede confirmar', async () => {
    const { s, inserts } = armar(OTRO);
    const out = await s.prepararPedido('111', 'pedidos', pide({ entrega_fecha: DIA }));
    expect(out.resumen).toContain(TEXTO);
    expect(out.resumen).toContain('Retiro en la sucursal Saint Thomas. Retira Ana Paz.');
    expect(out.resumen).not.toMatch(/Envío sin cargo/);
    expect(out.resumen.split('\n').pop()).toBe('¿Lo confirmo?');
    expect(out.pasoARetiro).toBe(true);
    expect(inserts[0]).toMatchObject({ tipo: 'pickup', direccion: null, entrega_fecha: DIA });
  });
  it('no dijo si retira o se lo enviamos, para ese día: no le pregunta, va para retirar', async () => {
    const { s, inserts } = armar(OTRO);
    const out = await s.prepararPedido('111', 'pedidos', pide({ tipo: '', direccion: '', entrega_fecha: DIA }));
    expect(out.resumen).toContain(TEXTO);
    expect(inserts[0].tipo).toBe('pickup');
  });
  it('sin fecha, cuando lo que se pide ahora saldría ese día (después de las 19:45 del 23, o el mismo 24)', async () => {
    const { s, inserts } = armar(DIA);
    expect((await s.prepararPedido('111', 'pedidos', pide({}))).resumen).toContain(TEXTO);
    expect(inserts[0].tipo).toBe('pickup');
  });
  it('envío para otro día, o para hoy antes del corte: como siempre', async () => {
    for (const extra of [{ entrega_fecha: OTRO }, {}]) {
      const { s, inserts } = armar(OTRO);
      const out = await s.prepararPedido('111', 'pedidos', pide(extra));
      expect(out.resumen).toContain('Envío sin cargo a Mitre 1234.');
      expect(out.resumen).not.toContain('completos');
      expect(inserts[0].tipo).toBe('domicilio');
    }
  });
  it('retiro para ese día: sin cartel', async () => {
    const { s } = armar(OTRO);
    expect((await s.prepararPedido('111', 'pedidos', pide({ tipo: 'pickup', entrega_fecha: DIA }))).resumen).not.toContain('completos');
  });
  it('el «sí» a un envío para ese día mostrado antes: no confirma el envío, va el resumen para retirar', async () => {
    const resumen = '• Picada\nTotal: $100.000\nEnvío sin cargo a Mitre 1234.\n¿Lo confirmo?';
    const { s, inserts, rpc } = armar(OTRO, { id: 'cot-1', items: [{ sku: 'P1', cantidad: 2 }], total: 100000, tipo: 'domicilio', direccion: 'Mitre 1234', nombre: 'Ana Paz', entrega_fecha: DIA, creada_en: new Date().toISOString(), resumen });
    const r = await s.crearPedido({ telefono: '111', linea: 'pedidos', confirmacion: 'Sí', resumenPresentado: resumen });
    expect(r.recotizado).toBe(true);
    expect(r.respuesta).toContain(TEXTO);
    expect(inserts[0].tipo).toBe('pickup');
    expect(rpc.mock.calls.map((c: any[]) => c[0])).not.toContain('confirmar_cotizacion_bot');
  });
});

describe('un pedido ya confirmado', () => {
  const conPedido = (ped: any) => {
    const { s } = armar(OTRO);
    const rpc = repartos(OTRO);
    const de = (data: any) => { const q: any = { select: () => q, eq: () => q, gte: () => q, not: () => q, is: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data, error: null }), then: (a: any, b: any) => Promise.resolve({ data, error: null }).then(a, b) }; return q; };
    s.db = { rpc, from: (t: string) => de(t === 'bot_cotizaciones' ? { pedido_id: 'p1' } : t === 'pedidos' ? { id: 'p1', qr_retiro: 'X-1', estado: 'recibido', total: 100000, ...ped } : [{ producto_id: 'id1', cantidad: 2, productos: { sku: 'P1', nombre: 'Picada' } }]) };
    return { s, rpc };
  };
  it('de retiro a envío para ese día: queda para retirar', async () => {
    const { s, rpc } = conPedido({ canal: 'pickup', entrega_fecha: DIA });
    const r = await s.anotarEnElConfirmado('111', 'pedidos', pide({}), 'mejor mandámelo');
    expect(r.respuesta).toBe(`${TEXTO} El pedido X-1 queda para retirar en la sucursal Saint Thomas.`);
    expect(rpc).not.toHaveBeenCalledWith('editar_pedido', expect.anything());
  });
  it('un envío que quiere pasar a ese día: no se mueve y ofrece retirarlo', async () => {
    const { s, rpc } = conPedido({ canal: 'domicilio', destino_direccion: 'Mitre 1234', entrega_fecha: null });
    const r = await s.anotarEnElConfirmado('111', 'pedidos', pide({ entrega_fecha: DIA }), 'pasalo para el 24');
    expect(r.respuesta).toContain(TEXTO);
    expect(r.respuesta).toContain('sigue como estaba');
    expect(rpc).not.toHaveBeenCalledWith('editar_pedido', expect.anything());
  });
});

describe('la tienda y la base', () => {
  const tienda = (sinDia: string) => new (PedidosService as any)({ rpc: repartos(sinDia), from: () => { throw new Error('siguió'); } }) as PedidosService;
  const compra = (tipo: 'pickup' | 'domicilio') => ({ tipo, items: [{ sku: 'P1', cantidad: 1 }], destino: { direccion: 'Mitre 1234' } });
  it('la tienda frena el envío de ese día y deja el retiro y los otros días', async () => {
    await expect(tienda(DIA).crearDesdeApp(compra('domicilio'))).rejects.toThrow(`${TEXTO} Elegí «Retiro en local»`);
    await expect(tienda(DIA).crearDesdeApp(compra('pickup'))).rejects.toThrow('siguió');
    await expect(tienda(OTRO).crearDesdeApp(compra('domicilio'))).rejects.toThrow('siguió');
  });
  it('si la base no contesta, no frena ninguna venta', async () => {
    for (const rpc of [async () => ({ data: null, error: { message: 'x' } }), async () => { throw new Error('x'); }, () => undefined]) {
      expect(diaCompleto(await leerRepartos({ rpc }), DIA)).toBeNull();
    }
  });
});
