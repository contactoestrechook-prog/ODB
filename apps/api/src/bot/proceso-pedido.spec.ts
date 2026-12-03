// CANDADO: EL PEDIDO POR WHATSAPP EN CUATRO PASOS (Leandro, 3/12/2026: «Llega el pedido, lo analiza.
// Si hay un faltante, lo dice de entrada: de esto no tengo. Después pasa el pedido. Cuando el cliente
// dice OK, lo da por listo, terminado, y lo pasa adentro. Basta de tanta comunicación y basta de tanta
// charla. Más corto, más conciso. ¿Se entendió? Candado.»). infra/servidor/publicar.sh corre esta
// prueba antes de publicar: si falla, no se publica.
// El caso: Vany (La Providencia 287, 3/12) recibió la lista sin precios, la misma lista con papas, el
// alias, la lista con total, la lista con el nombre y el resumen; cinco listas para un pedido.
import { readFileSync } from 'fs';
import { join } from 'path';
import { SYSTEM_PEDIDOS } from './agente-bot';
import { RE_PEDIDO_CONFIRMADO } from './bot.service';
import { BotService } from './bot.service';
import { aceptaElResumen } from './cierre-con-dato';
import { entregaPorDefecto, lineaNoTengo, renglonNoTengo, respuestaPedidoConfirmado } from './proceso-pedido';

process.env.ANTHROPIC_API_KEY ??= 'test';

const r = (nombre: string, cantidad: number, precio: number, extra: any = {}) => ({
  sku: nombre, nombre, cantidad, precioUnitario: precio, subtotal: cantidad * precio,
  renglon: `${cantidad} × $${precio} c/u = $${cantidad * precio}`, alcanzaElStock: true, presentacion: 'catalogada', ...extra,
});

function armar(renglones: any[], cliente: any = { existe: false }, nombreWhatsapp = 'Vany Providencia') {
  const inserts: any[] = [];
  const b: any = { insert: (fila: any) => { inserts.push(fila); return b; }, select: () => b, single: async () => ({ data: { id: 'cot-1' }, error: null }) };
  const s: any = new BotService({ from: () => b, rpc: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => cliente);
  s.nombreDeContacto = jest.fn(async () => nombreWhatsapp);
  s.cotizarPedido = jest.fn(async () => ({ renglones, total: renglones.reduce((t, x) => t + x.subtotal, 0), hayFaltantes: false, sucursalId: 'suc-1' }));
  return { s, inserts };
}
const fuente = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');

describe('CANDADO · el pedido por WhatsApp en cuatro pasos (3/12/2026)', () => {
  describe('1) llega el pedido: se cotiza entero, sin preguntarle nada', () => {
    it('el prompt manda los cuatro pasos y prohíbe la lista sin precios y las preguntas de más', () => {
      expect(SYSTEM_PEDIDOS).toContain('## El pedido: cuatro pasos y nada más');
      expect(SYSTEM_PEDIDOS).toMatch(/Nunca mandes una lista sin precios, ni preguntes si está completo, si quiere sumar algo, cómo paga, a nombre de quién o si retira o se lo mandamos/);
      expect(SYSTEM_PEDIDOS).not.toMatch(/TODAVÍA NO pases precios|¿Querés sumar algo|¿A nombre de quién lo retiran|¿Está completo el pedido/i);
    });
    it('el código no frena los precios hasta que «esté completo»', () => {
      expect(fuente).not.toMatch(/TODAVIA_SIN_PRECIOS|puedeCotizar\(/);
    });
    it('sin entrega ni nombre, el resumen sale igual: retiro y el nombre de su WhatsApp (no se pregunta)', async () => {
      const { s, inserts } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)]);
      const out = await s.prepararPedido('201953757917412', 'local', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 2 }] });
      expect(out.resumen).toMatch(/^Retiro en la sucursal Saint Thomas\. Retira Vany Providencia\.$/m);
      expect(out.resumen).not.toMatch(/¿(?!Lo confirmo)/);
      expect(inserts[0]).toMatchObject({ tipo: 'pickup', nombre: 'Vany Providencia' });
    });
    it('a quien ya compró: su último envío, sin preguntar', async () => {
      const { s } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)], { existe: true, nombre: 'Vanina Lopez', ultimoEnvio: { direccion: 'La Providencia, lote 287', nombre: 'Vanina Lopez' } });
      const out = await s.prepararPedido('201953757917412', 'local', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 2 }] });
      expect(out.resumen).toMatch(/^Envío sin cargo a La Providencia, lote 287\. Recibe Vanina Lopez\.$/m);
    });
    it('lo que el cliente dice manda sobre lo de antes', () => {
      expect(entregaPorDefecto({ tipo: 'pickup', nombre: 'Leandro', ultimoEnvio: { direccion: 'Mitre 1234', nombre: 'Ana' } })).toEqual({ tipo: 'pickup', nombre: 'Leandro', direccion: '' });
      expect(entregaPorDefecto({ tipo: 'domicilio', direccion: 'Castex 3601', nombre: '' , nombreFicha: 'Ana' })).toEqual({ tipo: 'domicilio', nombre: 'Ana', direccion: 'Castex 3601' });
      // envío sin dirección y sin uno anterior: retiro (no se pregunta)
      expect(entregaPorDefecto({ tipo: 'domicilio', direccion: '', nombreWhatsapp: '5491133344455' })).toEqual({ tipo: 'pickup', nombre: '', direccion: '' });
    });
  });

  describe('2) lo que falta, de entrada', () => {
    it('«De esto no tengo» es la primera línea del pedido, una sola vez, con la cantidad que pidió', async () => {
      const { s } = armar([r('Coca Cola 1,75 L', 8, 4600), r('Coca Cola Zero 1,75 L', 8, 4700, { alcanzaElStock: false }), r('Hamburguesa de merluza', 2, 3000, { error: 'sin stock' })]);
      const out = await s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Leandro', items: [{ sku: 'x', cantidad: 1 }] });
      const lineas = out.resumen.split('\n');
      expect(lineas[0]).toBe('De esto no tengo: 8 × Coca Cola Zero 1,75 L, 2 × Hamburguesa de merluza.');
      expect(out.resumen.match(/Coca Cola Zero/g)).toHaveLength(1);
      expect(lineas[1]).toMatch(/^• Coca Cola 1,75 L — /);
    });
    it('lo que ni está en el catálogo también va ahí, como lo pidió (Vany: «hamburguesa de merluza»)', async () => {
      const { s } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)]);
      const out = await s.prepararPedido('111', 'local', { tipo: 'pickup', nombre: 'Vany', items: [{ sku: 'x', cantidad: 2 }], no_tengo: ['2 × hamburguesa de merluza'] });
      expect(out.resumen.split('\n')[0]).toBe('De esto no tengo: 2 × hamburguesa de merluza.');
    });
    it('nunca un código interno: un renglón sin nombre no va en «De esto no tengo»', async () => {
      const { s } = armar([r('Corona 710cc', 3, 6200), { sku: 'L3868', cantidad: 1, error: 'No existe ese código en el catálogo' }]);
      const out = await s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Jimena', items: [{ sku: 'x', cantidad: 1 }] });
      expect(out.resumen).not.toMatch(/L3868/);
    });
    it('si no hay nada de lo pedido, solo eso, sin resumen', async () => {
      const { s, inserts } = armar([r('Té verde Twinings x 10', 10, 1500, { alcanzaElStock: false })]);
      await expect(s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Leandro', items: [{ sku: 'x', cantidad: 1 }] })).rejects.toThrow(/De esto no tengo: 10 × Té verde Twinings x 10\./);
      expect(inserts).toHaveLength(0);
      expect(lineaNoTengo([renglonNoTengo(0.5, 'Queso Danbo'), renglonNoTengo(null, 'Hielo')])).toBe('De esto no tengo: 0,5 × Queso Danbo, Hielo.');
    });
  });

  describe('3) pasa el pedido una sola vez: lista con precios, total, entrega y «¿Lo confirmo?»', () => {
    it('el resumen es eso y nada más, y termina en «¿Lo confirmo?»', async () => {
      const { s } = armar([r('Pane Suprema de Pollo x1K', 2, 29900), r('Papas Noisette Mc Cain x 600 gr', 1, 7400)]);
      const out = await s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Vanina Lopez', items: [{ sku: 'x', cantidad: 1 }] });
      expect(out.resumen.split('\n')).toEqual([
        '• Pane Suprema de Pollo x1K — 2 × $29900 c/u = $59800',
        '• Papas Noisette Mc Cain x 600 gr — 1 × $7400 c/u = $7400',
        'Total: $67.200',
        'Retiro en la sucursal Saint Thomas. Retira Vanina Lopez.',
        '¿Lo confirmo?',
      ]);
    });
    it('si no llega al mínimo del envío, va para retirar y lo dice en una línea (no se pregunta)', async () => {
      const { s, inserts } = armar([r('Pane Suprema de Pollo x1K', 1, 29900)], { existe: true, ultimoEnvio: { direccion: 'La Providencia, lote 287', nombre: 'Vanina Lopez' } });
      const out = await s.prepararPedido('111', 'pedidos', { tipo: 'domicilio', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 1 }] });
      expect(out.resumen).toMatch(/^Retiro en la sucursal Saint Thomas\. Retira Vanina Lopez\.\nEl envío es para pedidos desde \$70\.000: queda para retirar\.\n¿Lo confirmo\?$/m);
      expect(inserts[0].tipo).toBe('pickup');
    });
  });

  describe('4) el OK lo confirma y entra al sistema, en una línea', () => {
    it('sí, ok, dale, listo, perfecto, va, 👍 y confirmo confirman sin el modelo', () => {
      for (const t of ['Sí', 'Ok', 'ok', 'Dale', 'Listo', 'Perfecto', 'Va', '👍', 'Confirmo', 'Ok gracias']) expect([t, aceptaElResumen(t, null, {}).modo]).toEqual([t, 'si']);
    });
    it('la respuesta es «Listo, pedido X confirmado.» y el sistema la reconoce como confirmación', () => {
      expect(respuestaPedidoConfirmado('DOM-AF242DE10213')).toBe('Listo, pedido DOM-AF242DE10213 confirmado.');
      expect(RE_PEDIDO_CONFIRMADO.test('Listo, pedido DOM-AF242DE10213 confirmado.')).toBe(true);
      expect(fuente).toContain('respuestaPedidoConfirmado(ped.qr_retiro,');
      expect(fuente).not.toMatch(/`Pedido \$\{ped\.qr_retiro\} confirmado/);
    });
  });
});
