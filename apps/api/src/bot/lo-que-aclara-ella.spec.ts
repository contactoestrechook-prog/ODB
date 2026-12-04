// LO QUE ACLARA ELLA CORRIGE EL PEDIDO Y EL BOT SIGUE (Leandro, 4/12/2026: «el tema son las cosas que
// está hablando el bot y ella aclara algo porque el bot se equivoca: que el bot pueda leer,
// interpretar y seguir la charla»).
// Caso real (…7242, semana del 27/11): el bot dijo «Las 12 Coca Zero no las tengo disponibles ahora»
// (la mercadería había entrado y el sistema no la tenía); Jaqueline escribió «son 2 packs de coca zero
// 16 unidades, 6 seven up free, 3 vinagre» y terminó cerrando el pedido a mano con el link.
import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import { unaPersonaCorrigioElResumen } from './silencio';

process.env.ANTHROPIC_API_KEY ??= 'test';

const RESUMEN = '• Seven UP Free 1.5L — 7 × $3.600 c/u = $25.200\nTotal: $25.200\nRetiro en la sucursal Saint Thomas.\n¿Lo confirmo?';

describe('si ella escribió después del resumen, el «sí» no confirma esa lista (tenía el error que ella corrigió)', () => {
  it('ella corrigió después del «¿Lo confirmo?» del bot', () => {
    expect(unaPersonaCorrigioElResumen([
      { role: 'user', content: '12 coca zero y 7 seven free' },
      { role: 'assistant', content: RESUMEN },
      { role: 'assistant', content: 'Son 2 packs de coca zero 16 unidades, 6 seven up free', de: 'telefono' } as any,
      { role: 'user', content: 'ok' },
    ])).toBe(true);
  });
  it('desde el panel también', () => {
    expect(unaPersonaCorrigioElResumen([{ role: 'assistant', content: RESUMEN }, { role: 'assistant', content: 'Sí hay Coca Zero', de: 'persona' } as any])).toBe(true);
  });
  it('si el bot volvió a armar el resumen DESPUÉS de lo que dijo ella, ese sí se confirma', () => {
    expect(unaPersonaCorrigioElResumen([
      { role: 'assistant', content: 'Sí hay Coca Zero', de: 'telefono' } as any,
      { role: 'assistant', content: RESUMEN },
    ])).toBe(false);
  });
  it('sin nadie de la casa en el medio, como siempre', () => {
    expect(unaPersonaCorrigioElResumen([{ role: 'user', content: 'quiero 7 seven' }, { role: 'assistant', content: RESUMEN }, { role: 'user', content: 'dale' }])).toBe(false);
    expect(unaPersonaCorrigioElResumen([])).toBe(false);
    expect(unaPersonaCorrigioElResumen(null)).toBe(false);
  });
});

const r = (nombre: string, cantidad: number, precio: number, extra: any = {}) => ({
  sku: nombre, nombre, cantidad, precioUnitario: precio, subtotal: cantidad * precio,
  renglon: `${cantidad} × $${precio} c/u = $${cantidad * precio}`, alcanzaElStock: true, presentacion: 'catalogada', ...extra,
});
function armar(renglones: any[]) {
  const inserts: any[] = [];
  const b: any = { insert: (fila: any) => { inserts.push(fila); return b; }, select: () => b, single: async () => ({ data: { id: 'cot-1' }, error: null }) };
  const s: any = new BotService({ from: () => b, rpc: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => ({ existe: false }));
  s.nombreDeContacto = jest.fn(async () => 'Cliente');
  // como el de verdad: el total suma solo lo que figura con stock (y sin error)
  s.cotizarPedido = jest.fn(async () => ({ renglones, total: renglones.filter((x) => !x.error && x.alcanzaElStock !== false).reduce((t, x) => t + x.subtotal, 0), hayFaltantes: renglones.some((x) => x.alcanzaElStock === false), sucursalId: 'suc-1' }));
  return { s, inserts };
}

describe('«sí hay» de la casa: ese renglón entra al pedido aunque el sistema lo dé sin stock', () => {
  const renglones = () => [r('Coca Cola Zero 1,75 L', 16, 4700, { alcanzaElStock: false }), r('Seven UP Free 1.5L', 6, 3600)];
  const items = [{ sku: 'Coca Cola Zero 1,75 L', cantidad: 16, hay_por_la_casa: true }, { sku: 'Seven UP Free 1.5L', cantidad: 6 }];

  it('con una persona de la casa en la charla: entra, con su precio, en el total y marcado para la base', async () => {
    const { s, inserts } = armar(renglones());
    const out = await s.prepararPedido('5491157337242', 'pedidos', { tipo: 'pickup', nombre: 'Lucía', items }, '', '', [], [], { casaEscribio: true });
    expect(out.resumen).not.toMatch(/De esto no tengo/);
    expect(out.resumen).toMatch(/• Coca Cola Zero 1,75 L — 16 × \$4700/);
    expect(out.total).toBe(16 * 4700 + 6 * 3600);
    const guardado = inserts[0].items.find((x: any) => x.sku === 'Coca Cola Zero 1,75 L');
    expect(guardado).toMatchObject({ hayPorLaCasa: true });
    expect(inserts[0].items.find((x: any) => x.sku === 'Seven UP Free 1.5L').hayPorLaCasa).toBeUndefined();
  });

  it('sin nadie de la casa en la charla, el modelo no puede marcarlo solo: va a «De esto no tengo», como siempre', async () => {
    const { s, inserts } = armar(renglones());
    const out = await s.prepararPedido('5491157337242', 'pedidos', { tipo: 'pickup', nombre: 'Lucía', items }, '', '', [], []);
    expect(out.resumen.split('\n')[0]).toBe('De esto no tengo: 16 × Coca Cola Zero 1,75 L.');
    expect(inserts[0].items.some((x: any) => x.hayPorLaCasa)).toBe(false);
  });

  it('lo que no tiene precio no entra aunque lo marque (eso no es stock)', async () => {
    const { s } = armar([r('Producto raro', 2, 1000, { error: 'Sin precio cargado' }), r('Seven UP Free 1.5L', 6, 3600)]);
    const out = await s.prepararPedido('5491157337242', 'pedidos', { tipo: 'pickup', nombre: 'Lucía', items: [{ sku: 'Producto raro', cantidad: 2, hay_por_la_casa: true }, { sku: 'Seven UP Free 1.5L', cantidad: 6 }] }, '', '', [], [], { casaEscribio: true });
    expect(out.resumen).toMatch(/De esto no tengo: 2 × Producto raro/);
  });
});

describe('la base: el parche de confirmar_cotizacion_bot reserva lo que figura solo en lo marcado por la casa', () => {
  const sql = readFileSync(join(__dirname, '../../../../db/migracion-bot-hay-por-la-casa.sql'), 'utf8');
  it('toca un solo renglón (la reserva), frena si no lo encuentra una vez y no se aplica dos veces', () => {
    expect(sql).toMatch(/if veces <> 1 then\s+raise exception/);
    expect(sql).toMatch(/if position\('hayPorLaCasa' in d\) > 0 then/);
    expect(sql).toMatch(/execute replace\(d, viejo, nuevo\)/);
  });
  it('lo marcado reserva lo que hay (primero anota cuánto); lo demás, igual que siempre', () => {
    expect(sql).toMatch(/update pedidos_items pit set reservado = least\(pit\.cantidad, greatest\(coalesce\(\(select s\.cantidad from stock s/);
    expect(sql).toMatch(/else\s+perform registrar_movimiento\(\(item->>'producto_id'\)::uuid,q\.sucursal_id,'reserva',-\(item->>'cantidad'\)::numeric/);
  });
});
