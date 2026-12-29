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
import { aceptaElResumen, cambiaLaModalidad, siConAgregado } from './cierre-con-dato';
import { packDelProveedor, presentacionProducto } from './comercio';
import { soloSuma, cambiosDeProductos, confirmadoConAgregado, empiezaConSi, entregaPorDefecto, esNombreDePersona, faltantesNuevos, lineaNoTengo, noContestaAlResumen, noEsUnSi, pideRetirar, PREGUNTA_EL_NOMBRE, renglonNoTengo, repiteLaConfirmacion, respuestaPedidoConfirmado, sinElCuando, ultimaLineaDelResumen } from './proceso-pedido';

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
      // (13/12/2026) a nombre de quién tampoco lo pregunta el modelo: si no se sabe, lo pregunta el resumen
      expect(SYSTEM_PEDIDOS).toMatch(/Nunca mandes una lista sin precios, ni preguntes si está completo, si quiere sumar algo o cómo paga\. Si retira o se lo enviamos, y a nombre de quién, no lo preguntes vos: lo pregunta el resumen\./);
      // 12/12/2026 (Juan Pablo y Leandro): la entrega que no dijo no se supone
      expect(SYSTEM_PEDIDOS).toContain('Si no dijo si lo retira o se lo enviamos: tipo vacío, nunca lo supongas');
      expect(SYSTEM_PEDIDOS).not.toMatch(/si no hay, retiro en la sucursal Saint Thomas/);
      expect(SYSTEM_PEDIDOS).not.toMatch(/TODAVÍA NO pases precios|¿Querés sumar algo|¿A nombre de quién lo retiran|¿Está completo el pedido/i);
    });
    it('el código no frena los precios hasta que «esté completo»', () => {
      expect(fuente).not.toMatch(/TODAVIA_SIN_PRECIOS|puedeCotizar\(/);
    });
    // 12/12/2026, Juan Pablo (grupo «Metagroup + ODB»): «debería consultarle si es para envío o pick up,
    // no asumirlo por la omisión de la dirección»; «que pregunte antes de generar el ticket». Reemplaza
    // «sin entrega: retiro (no se pregunta)» del 3/12: el pedido para retirar no se podía despachar.
    it('sin decir retiro o envío: el resumen sale igual y su última línea se lo pregunta (en vez de suponer retiro)', async () => {
      const { s, inserts } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)]);
      const out = await s.prepararPedido('201953757917412', 'local', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 2 }] });
      expect(out.resumen.split('\n').pop()).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?');
      expect(out.resumen).not.toMatch(/^Retiro en la sucursal|¿Lo confirmo\?/m);
      expect(inserts[0]).toMatchObject({ tipo: null, nombre: 'Vany Providencia' });
      expect(out.faltaLaEntrega).toBe(true);
    });
    it('a quien ya compró: le pregunta con su último envío a la vista, sin suponerlo', async () => {
      const { s, inserts } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)], { existe: true, nombre: 'Vanina Lopez', ultimoEnvio: { direccion: 'La Providencia, lote 287', nombre: 'Vanina Lopez' } });
      const out = await s.prepararPedido('201953757917412', 'local', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 2 }] });
      expect(out.resumen.split('\n').pop()).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos a La Providencia, lote 287?');
      expect(inserts[0]).toMatchObject({ tipo: null, direccion: null });
    });
    it('sin decir y por debajo del mínimo del envío: va para retirar y lo dice de entrada (el pedido de $43.560)', async () => {
      const { s, inserts } = armar([r('Milanesa Pane de Peceto x 1 kg', 1, 43560)]);
      const out = await s.prepararPedido('201953757917412', 'local', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 1 }] });
      expect(out.resumen).toMatch(/^Retiro en la sucursal Saint Thomas\. Retira Vany Providencia\.\nEl envío es para pedidos desde \$70\.000: queda para retirar\.$/m);
      expect(out.resumen.split('\n').pop()).toBe('¿Lo confirmo?');
      expect(inserts[0]).toMatchObject({ tipo: 'pickup' });
    });
    it('lo que el cliente dice manda sobre lo de antes', () => {
      expect(entregaPorDefecto({ tipo: 'pickup', nombre: 'Leandro', ultimoEnvio: { direccion: 'Mitre 1234', nombre: 'Ana' } })).toEqual({ tipo: 'pickup', nombre: 'Leandro', direccion: '', sugerida: '' });
      expect(entregaPorDefecto({ tipo: 'domicilio', direccion: 'Castex 3601', nombre: '' , nombreFicha: 'Ana' })).toEqual({ tipo: 'domicilio', nombre: 'Ana', direccion: 'Castex 3601', sugerida: '' });
      // nada dicho: no se supone (12/12/2026); el último envío queda como sugerida de la pregunta
      expect(entregaPorDefecto({ tipo: '', ultimoEnvio: { direccion: 'Mitre 1234', nombre: 'Ana' } })).toEqual({ tipo: '', nombre: 'Ana', direccion: '', sugerida: 'Mitre 1234' });
      // envío sin dirección y sin uno anterior: SIGUE SIENDO ENVÍO y el resumen le pide la dirección
      // (12/12/2026: antes pasaba a retiro sin decir nada; Nadina pidió «para Delivery» y entró PICKUP)
      expect(entregaPorDefecto({ tipo: 'domicilio', direccion: '', nombreWhatsapp: '5491133344455' })).toEqual({ tipo: 'domicilio', nombre: '', direccion: '', sugerida: '' });
      // con uno anterior, ese
      expect(entregaPorDefecto({ tipo: 'domicilio', direccion: '', ultimoEnvio: { direccion: 'St Thomas Oeste lote 509' } })).toMatchObject({ tipo: 'domicilio', direccion: 'St Thomas Oeste lote 509' });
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
    // SIN TOPE (Leandro, 16/12/2026: «sacá ese tope… borrala de raíz, no pongas parches»). Los Talas
    // lote 15 pidió 15 packs de Villavicencio 500 (180 botellas) y cuatro cosas más: pasaba las 60
    // unidades, el bot le contestó «Por el tamaño del pedido, lo carga una persona del local» sin precio
    // ni total, y el agua de 1 litro (que no hay) se perdió en la nota para el local.
    it('un pedido grande se cotiza como cualquiera, con lo que no hay arriba (Los Talas, 212 unidades)', async () => {
      const { s, inserts } = armar([
        r('Coca Cola 1.75l', 6, 4600), r('Coca Cola lata 354cc', 24, 1500),
        r('Villavicencio Sin Gas 500cm3', 180, 1200), r('Fernet Branca  x750cc', 2, 16000),
      ]);
      const out = await s.prepararPedido('255477590057085', 'pedidos', {
        tipo: 'domicilio', nombre: 'Tute', direccion: 'Los Talas, lote 15',
        items: [{ sku: 'a', cantidad: 6 }, { sku: 'b', cantidad: 24 }, { sku: 'c', cantidad: 180 }, { sku: 'd', cantidad: 2 }],
        no_tengo: ['12 × Villavicencio de 1 lt'],
      });
      expect(out.resumen.split('\n')[0]).toBe('De esto no tengo: 12 × Villavicencio de 1 lt.');
      expect(out.resumen).toMatch(/Villavicencio Sin Gas 500cm3/);
      expect(out.resumen).not.toMatch(/lo carga una persona/);
      expect(inserts).toHaveLength(1);
    });
    it('el bot no tiene tope de renglones ni de unidades: ni en el código ni en las instrucciones', () => {
      expect(fuente).not.toMatch(/maxUnidadesBot|maxRenglonesBot|ODB_BOT_MAX_|m[aá]ximo del canal|PEDIDO GRANDE/);
      expect(SYSTEM_PEDIDOS).not.toMatch(/pedido grande/i);
    });
    // Una sola regla para lo que pidió y no hay (16/12/2026). La del 1/10 («si eso no está, anotá el más
    // vendido parecido») contradecía la del 3/12 («no lo cambies por otro… va en no_tengo»): con las dos,
    // «12 villavicencio de 1 lt» (no hay de 1 litro) se podía leer de dos maneras.
    it('lo que especificó y no hay va en «De esto no tengo»: nunca un parecido en su lugar', () => {
      expect(SYSTEM_PEDIDOS).toContain('Lo que sí especificó va tal cual en items, aunque no haya stock: el sistema lo pone en «De esto no tengo». No lo cambies por otro. Lo que no está en el catálogo va en no_tengo, como lo pidió.');
      expect(SYSTEM_PEDIDOS).not.toMatch(/más vendido parecido/);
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

// ============================================================
// CANDADO · EL SÍ CONFIRMA, AUNQUE TRAIGA ALGO MÁS (Leandro, 5/12/2026: «El bot de ODB, cuando hacen
// un pedido, repite muchas veces antes de confirmarlo… No tiene que dar vueltas, no tiene que volver
// a repetirle si lo confirma»). Las charlas de ese día:
//  - 11 5384-6427 (picada para 8): «Perfecto\nMañaba a las 9 retiro» → le volvió la lista entera con
//    «¿Lo confirmo?» y tuvo que decir «Si!» otra vez;
//  - Fabiana (picada): vio la XXL, Jaqui le preguntó «¿XL o XXL?», contestó «Sí, XL, a la tarde voy a
//    buscarla, gracias.» → otra vez la lista y «¿Lo confirmo?»; después de confirmado mandó dos fotos
//    y a cada una le repitió «Tu pedido … quedó confirmado».
// ============================================================
type Consulta = { op: string; terminal: string; filtros: any[][] };
function dbPorOperacion(config: Record<string, any> = {}) {
  const escrituras: { tabla: string; op: string; fila: any }[] = [];
  const db: any = {
    escrituras,
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from(tabla: string) {
      let op = 'select';
      const filtros: any[][] = [];
      const res = (terminal: string) => {
        const c = config[tabla];
        const q: Consulta = { op, terminal, filtros };
        const out = typeof c === 'function' ? c(q) : typeof c?.[op] === 'function' ? c[op](q) : c?.[op];
        return out ?? { data: null, error: null };
      };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res('then')).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res(String(k));
          if (['insert', 'update', 'upsert', 'delete'].includes(String(k))) return (fila: any) => { op = String(k); escrituras.push({ tabla, op: String(k), fila }); return b; };
          return (...args: any[]) => { filtros.push([String(k), ...args]); return b; };
        },
      });
      return b;
    },
  };
  return db;
}

const XXL = { sku: 'PIC-XXL', nombre: 'Picada ODB XXL', picanPersonas: 8, cantidad: 1, precioUnitario: 115000, subtotal: 115000, renglon: '1 × $115.000 c/u = $115.000', alcanzaElStock: true };
const XL = { sku: 'PIC-XL', nombre: 'Picada ODB XL', picanPersonas: 6, cantidad: 1, precioUnitario: 79500, subtotal: 79500, renglon: '1 × $79.500 c/u = $79.500', alcanzaElStock: true };
const RESUMEN_XXL = '• Picada ODB XXL (pican 8 personas) — 1 × $115.000 c/u = $115.000\nTotal: $115.000\nRetiro en la sucursal Saint Thomas. Retira Fabiana.\nEntrega: 2026-12-05 por la tarde.\n¿Lo confirmo?';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ANTERIOR = { id: 'cot-xxl', items: [XXL], total: 115000, tipo: 'pickup', direccion: null, nombre: 'Fabiana', notas: null, entrega_fecha: '2026-12-05', entrega_franja: 'tarde', resumen: RESUMEN_XXL, creada_en: hace(3), pedido_id: null, confirmada_en: null };
const tu = (id: string, name: string, input: any) => ({ type: 'tool_use', id, name, input });

/** El bot con la base falsa: `anterior` es el pedido a la vista; `vigente`, la última cotización (la que confirma crearPedido). */
function botConBase(o: { anterior?: any; vigente?: any; renglones?: any[]; codigo?: string; tablas?: Record<string, any> } = {}) {
  let creada: any = null;
  const db = dbPorOperacion({
    bot_cotizaciones: {
      select: (q: Consulta) => {
        const gte = q.filtros.find((f) => f[0] === 'gte');
        if (gte?.[1] === 'confirmada_en') return { data: null };
        if (gte?.[1] === 'creada_en') return { data: o.anterior ?? null };
        return { data: creada ?? o.vigente ?? null };
      },
      insert: (q: Consulta) => (q.terminal === 'single' ? { data: { id: 'cot-nueva' }, error: null } : { data: null, error: null }),
    },
    bot_pagos_en_confirmacion: { select: { data: [] } },
    bot_envios: { select: { data: [] } },
    ...(o.tablas ?? {}),
  });
  // lo que se inserta en bot_cotizaciones es lo que después lee crearPedido
  const insertar = db.from.bind(db);
  db.from = (tabla: string) => {
    const b = insertar(tabla);
    if (tabla !== 'bot_cotizaciones') return b;
    return new Proxy(b, { get(t, k) { if (k === 'insert') return (fila: any) => { creada = { ...fila, id: 'cot-nueva', creada_en: new Date().toISOString(), pedido_id: null, confirmada_en: null, vence_en: null }; return t.insert(fila); }; return t[k]; } });
  };
  db.rpc.mockImplementation(async (nombre: string) => (nombre === 'confirmar_cotizacion_bot' ? { data: 'pedido-1', error: null } : { data: null, error: null }));
  const pedidos = { obtener: jest.fn(async () => ({ qr_retiro: o.codigo ?? 'PICKUP-53C0921BE319', total: 79500, estado: 'recibido' })) };
  const s: any = new BotService(db, pedidos as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => ({ existe: true, nombre: 'Fabiana' }));
  s.nombreDeContacto = jest.fn(async () => 'Fabiana');
  const renglones = o.renglones ?? [XL];
  s.cotizarPedido = jest.fn(async () => ({ renglones, total: renglones.reduce((t: number, x: any) => t + x.subtotal, 0), hayFaltantes: false, sucursalId: 'suc-1' }));
  return { s, db };
}
const confirmaciones = (db: any) => db.rpc.mock.calls.filter((c: any[]) => c[0] === 'confirmar_cotizacion_bot');
const enLaCharla = (textoCliente: string, historial: any[], extra: any = {}) => ({
  textoCliente, historial, ultimoBot: String([...historial].reverse().find((m) => m.role === 'assistant')?.content ?? ''),
  ultimosBot: [...historial].reverse().filter((m) => m.role === 'assistant').map((m) => String(m.content)).slice(0, 3),
  ultimosCliente: historial.filter((m) => m.role === 'user').map((m) => String(m.content)).slice(-3),
  fallos: new Map<string, number>(), fija: {} as any, salidas: [] as string[], ...extra,
});
const HILO_FABIANA = [
  { role: 'user', content: 'Si , la grande\nUna sola por qué llevan otra' },
  { role: 'assistant', content: RESUMEN_XXL },
  { role: 'assistant', content: 'Xl o xxl ? \nLa que vos viste era xl', de: 'telefono' },
];
const pedirXL = (yaConfirmo: boolean) => tu('p', 'preparar_pedido', { tipo: 'pickup', nombre: 'Fabiana', direccion: '', items: [{ sku: 'PIC-XL', cantidad: 1 }], notas: '', entrega_fecha: '2026-12-05', entrega_franja: 'tarde', ya_confirmo: yaConfirmo });

describe('CANDADO · el sí confirma aunque traiga algo más (5/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  // las charlas son del 5/12/2026 y piden «para hoy»: el reloj se queda en ese día (sin esto, desde el
  // 6/12 la fecha quedaba «pasada», el sí no confirmaba y el candado frenaba cualquier publicación)
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-05T11:00:00-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });

  it('las respuestas de ese día son un sí; lo que dice que no, no', () => {
    for (const t of ['Perfecto\nMañaba a las 9 retiro', 'Sí, XL, a la tarde voy a buscarla, gracias.', 'Si\nUsted dónde están ubicados', 'Perfecto, con envío a Griller Canning. Av Mariano Castex 1148', 'Dale, lo paso a buscar después de las 18', 'No, nada más']) {
      expect([t, noEsUnSi(t)]).toEqual([t, '']);
    }
    for (const t of ['Sí, mañana te confirmo', 'No, esperá', 'Lo veo con mi señora y te aviso', 'Si querés pasame el total', 'Pará', 'Cancelalo', 'Todavía no', 'No gracias', 'Dejame ver y te digo', 'Bueno, voy a ver', 'Ok, más tarde te escribo']) {
      expect([t, noEsUnSi(t)]).not.toEqual([t, '']);
    }
    expect(empiezaConSi('Sí, XL, a la tarde voy a buscarla, gracias.')).toBe(true);
    expect(empiezaConSi('Perfecto\nMañaba a las 9 retiro')).toBe(true);
    expect(empiezaConSi('Mejor la XL')).toBe(false);
    expect(empiezaConSi('Sí, mañana te confirmo')).toBe(false);
    expect(empiezaConSi('Dale, ¿y si mejor la XL?')).toBe(false);
    expect(empiezaConSi('Bueno, la XL')).toBe(false);
    // el día y la hora no son cantidades ni otra entrega: «a las 9 retiro» no son 9 de nada
    expect(siConAgregado(sinElCuando('Perfecto\nMañaba a las 9 retiro'))).toBe(false);
    expect(siConAgregado(sinElCuando('Dale, paso tipo 18 hs'))).toBe(false);
    expect(siConAgregado(sinElCuando('Sí, y sumame 2 hielos a las 9'))).toBe(true);
    expect(cambiaLaModalidad(sinElCuando('Perfecto, mañana a la tarde lo retiro'), 'pickup')).toBe(false);
    expect(cambiaLaModalidad(sinElCuando('Perfecto, con envío a Griller Canning. Av Mariano Castex 1148'), 'pickup')).toBe(true);
  });

  it('el prompt lo manda: el OK es adentro aunque traiga algo más, y confirmado es confirmado', () => {
    expect(SYSTEM_PEDIDOS).toContain('OK = adentro, aunque traiga algo más');
    expect(SYSTEM_PEDIDOS).toContain('preparar_pedido con el pedido cambiado y ya_confirmo true');
    expect(SYSTEM_PEDIDOS).toContain('Confirmado es confirmado');
    expect(SYSTEM_PEDIDOS).not.toMatch(/Si cambia algo \(suma, saca, otra entrega u otro nombre\): preparar_pedido de nuevo y el resumen nuevo, tal cual/);
  });

  it('11 5384-6427: «Perfecto. Mañana a las 9 retiro» confirma en una línea y la hora va al pedido', async () => {
    const resumen = '• Picada ODB XL (pican 6 personas) — 2 × $79.500 c/u = $159.000\nTotal: $159.000\nRetiro en la sucursal Saint Thomas. Retira 11 5384-6427.\nEntrega: 2026-12-06.\nIndicaciones: Retira mañana domingo\n¿Lo confirmo?';
    const vigente = { ...ANTERIOR, id: 'cot-picada', items: [{ ...XL, cantidad: 2, subtotal: 159000 }], total: 159000, notas: 'Retira mañana domingo', resumen };
    const { s, db } = botConBase({ vigente, codigo: 'PICKUP-91C016AEDF4A' });
    const c = enLaCharla('Perfecto\nMañaba a las 9 retiro', [{ role: 'user', content: 'Perfecto. Dale te encargo 2' }, { role: 'assistant', content: resumen }]);
    await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: 'Retira mañana a las 9', respuesta: '' }), '225331264901150', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-picada', p_modo: 'acepta' });
    expect(c.fija.texto).toBe('Listo, pedido PICKUP-91C016AEDF4A confirmado. Anotado: Retira mañana a las 9.');
    expect(db.escrituras.find((e: any) => e.tabla === 'bot_cotizaciones' && e.op === 'update')?.fila.notas).toBe('Retira mañana domingo · Retira mañana a las 9');
  });

  it('«Sí. ¿Dónde están ubicados?»: confirma y contesta en el mismo mensaje, sin la lista', async () => {
    const vigente = { ...ANTERIOR, resumen: RESUMEN_XXL };
    const { s, db } = botConBase({ vigente });
    const c = enLaCharla('Si\nUsted dónde están ubicados', [{ role: 'assistant', content: RESUMEN_XXL }]);
    await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: 'Estamos en Castex 3601, Canning (sucursal Saint Thomas)' }), '170790196646007', 'pedidos', c);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_modo: 'acepta' });
    expect(c.fija.texto).toBe('Listo, pedido PICKUP-53C0921BE319 confirmado.\nEstamos en Castex 3601, Canning (sucursal Saint Thomas).');
  });

  it('lo que dice que no («Sí, mañana te confirmo») no confirma nada', async () => {
    const { s, db } = botConBase({ vigente: ANTERIOR });
    const c = enLaCharla('Sí, mañana te confirmo', [{ role: 'assistant', content: RESUMEN_XXL }]);
    const out = await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), '111', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(JSON.stringify(out)).toMatch(/no acepta el pedido/);
  });

  it('un sí que cambia la entrega no confirma lo de antes: va con el cambio (preparar_pedido)', async () => {
    const { s, db } = botConBase({ vigente: ANTERIOR });
    const c = enLaCharla('Perfecto, con envío a Griller Canning. Av Mariano Castex 1148', [{ role: 'assistant', content: RESUMEN_XXL }]);
    const out = await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), '216406238957570', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(JSON.stringify(out)).toMatch(/ya_confirmo true/);
  });

  it('Fabiana: «Sí, XL, a la tarde voy a buscarla» confirma con el cambio, sin otra vuelta', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR });
    const c = enLaCharla('Sí, XL, a la tarde voy a buscarla, gracias.', HILO_FABIANA);
    await s.ejecutarHerramienta(pedirXL(true), '48249813606491', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-nueva', p_modo: 'cambio' });
    expect(c.fija.texto).toBe('Listo, pedido PICKUP-53C0921BE319 confirmado. Con el cambio: 1 × Picada ODB XL (pican 6 personas) en lugar de Picada ODB XXL (pican 8 personas). Total: $79.500.');
    expect(c.fija.texto).not.toMatch(/¿Lo confirmo\?|•/);
  });

  it('aunque el modelo no marque ya_confirmo, un mensaje que arranca con «sí» confirma igual', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR });
    const c = enLaCharla('Sí, XL, a la tarde voy a buscarla, gracias.', HILO_FABIANA);
    await s.ejecutarHerramienta(pedirXL(false), '48249813606491', 'pedidos', c);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_modo: 'cambio' });
  });

  it('un cambio sin sí («Mejor la XL»): solo lo que cambió, el total y «¿Lo confirmo?»; la lista no se repite', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR });
    const c = enLaCharla('Mejor la XL', HILO_FABIANA);
    await s.ejecutarHerramienta(pedirXL(false), '48249813606491', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('Con el cambio: 1 × Picada ODB XL (pican 6 personas) en lugar de Picada ODB XXL (pican 8 personas).\nTotal: $79.500\n¿Lo confirmo?');
  });

  it('si con el cambio algo no hay, no se confirma a ciegas: va «De esto no tengo» con «¿Lo confirmo?»', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR, renglones: [XL, { ...XXL, sku: 'HIELO', nombre: 'Hielo 5 kg', picanPersonas: null, alcanzaElStock: false }] });
    const c = enLaCharla('Sí, XL y sumame un hielo', HILO_FABIANA);
    await s.ejecutarHerramienta(pedirXL(true), '48249813606491', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toMatch(/^De esto no tengo: 1 × Hielo 5 kg\.\n[\s\S]*¿Lo confirmo\?$/);
  });

  it('un pedido nuevo (sin productos en común con el de antes) va con la lista entera', async () => {
    const { s } = botConBase({ anterior: ANTERIOR, renglones: [{ ...XL, sku: 'VINO', nombre: 'Vino Luigi Bosca', picanPersonas: null }] });
    const out = await s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Fabiana', items: [{ sku: 'VINO', cantidad: 1 }] });
    expect(out.resumen).toMatch(/^• Vino Luigi Bosca — /m);
  });

  it('confirmado es confirmado: a las fotos de después no se le repite que está confirmado', () => {
    const hilo = [{ role: 'assistant', content: 'Listo, pedido PICKUP-53C0921BE319 confirmado.' }];
    expect(repiteLaConfirmacion('Tu pedido PICKUP-53C0921BE319 quedó confirmado. Lo retirás a la tarde en la sucursal Saint Thomas.', hilo)).toBe(true);
    expect(repiteLaConfirmacion('Tu pedido PICKUP-53C0921BE319 está confirmado. Lo retirás esta tarde en la sucursal Saint Thomas.', hilo)).toBe(true);
    // una pregunta o algo nuevo sí sale; y la confirmación de un pedido que todavía no se confirmó, también
    expect(repiteLaConfirmacion('Tu pedido PICKUP-53C0921BE319 está confirmado. ¿Querés sumar hielo?', hilo)).toBe(false);
    expect(repiteLaConfirmacion('Tu pedido PICKUP-53C0921BE319 está confirmado. La picada XL trae 8 variedades de quesos.', hilo)).toBe(false);
    expect(repiteLaConfirmacion('Tu pedido PICKUP-AAAAAAAAAAAA quedó confirmado.', hilo)).toBe(false);
    expect(fuente).toContain('repiteLaConfirmacion(respuesta, historial)');
  });

  it('la confirmación con lo que sumó va pegada a «Listo, pedido X confirmado.», antes del alias', () => {
    expect(confirmadoConAgregado('Listo, pedido DOM-1 confirmado. El alias te llega cuando esté listo.', { nota: 'Paga con transferencia' }))
      .toBe('Listo, pedido DOM-1 confirmado. Anotado: Paga con transferencia. El alias te llega cuando esté listo.');
    expect(cambiosDeProductos([{ sku: 'a', nombre: 'Coca', cantidad: 4 }], [{ sku: 'a', nombre: 'Coca', cantidad: 6 }, { sku: 'b', nombre: 'Hielo', cantidad: 2 }], (r) => String(r.nombre)).frase)
      .toBe('Sumé 2 × Hielo; Coca: 6 en vez de 4');
  });
});

// ============================================================
// CANDADO · LOS PACKS DE CERVEZA Y LO QUE NO HAY, UNA VEZ (Nacho, Barrio Santa Inés lote 76,
// 5/12/2026). Pidió «3 pack corona · 1 pack coca zero 1.75 · 2 packs lata coca zero · 3 chandon
// delice». El bot anotó 3 porrones sueltos (Jaqui: «Ahí te corrijo, que son 18 U de corona
// porrón»), le dijo tres veces que no había Chandon Delice y a su «Transferencia / Confirmado» le
// volvió a preguntar «¿Lo confirmo?».
// ============================================================
describe('CANDADO · packs de cerveza y lo que no hay, una vez (Nacho, 5/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  const ren = (sku: string, nombre: string, cantidad: number, precio: number, extra: any = {}) => ({
    sku, nombre, cantidad, precioUnitario: precio, subtotal: cantidad * precio,
    renglon: `${cantidad} × $${precio.toLocaleString('es-AR')} c/u = $${(cantidad * precio).toLocaleString('es-AR')}`, alcanzaElStock: true, ...extra,
  });
  const CORONA = (n: number, extra: any = {}) => ren('L112', 'Corona x 355c', n, 3900, extra);
  const COCA = ren('L10952', 'Coca Cola Zero x1.75L', 8, 4700);
  const LATA = ren('L1979', 'Coca Cola Zero Lata 355', 16, 2400);
  const BARON = ren('L124', 'Baron B Extra Brut', 2, 42700);
  const PEDIDO = 'Hola buenas tardes\nTe puedo hacer pedido para delivery \n\nBarrio santa ines\nLote 76\n\n3 pack corona\n1 pack coca zero 1.75\n2 packs lata coca zero\n3 chandon delice';
  const RESUMEN_1 = 'De esto no tengo: 3 × Chandon Delice.\n• Corona x 355c (3 packs de Corona) — 3 × $3.900 c/u = $11.700\n• Coca Cola Zero x1.75L — 8 × $4.700 c/u = $37.600\n• Coca Cola Zero Lata 355 — 16 × $2.400 c/u = $38.400\nTotal: $87.700\nEnvío sin cargo a Barrio Santa Inés, Lote 76. Recibe NACHO.\n¿Lo confirmo?';
  const RESUMEN_2 = 'De esto no tengo: 3 × Chandon Delice.\nCon el cambio: sumé 2 × Baron B Extra Brut.\nTotal: $173.100\n¿Lo confirmo?';
  const cot = (id: string, items: any[], resumen: string) => ({
    id, items, total: items.reduce((t, x) => t + x.subtotal, 0), tipo: 'domicilio', direccion: 'Barrio Santa Inés, Lote 76', nombre: 'NACHO',
    notas: null, entrega_fecha: null, entrega_franja: null, resumen, creada_en: hace(3), pedido_id: null, confirmada_en: null,
  });
  const preparar = (items: any[], yaConfirmo = false) => tu('p', 'preparar_pedido', {
    tipo: 'domicilio', nombre: 'NACHO', direccion: 'Barrio Santa Inés, Lote 76', notas: 'Paga con transferencia',
    items: items.map((x) => ({ sku: x.sku, cantidad: x.cantidad })), no_tengo: ['3 × Chandon Delice'], ya_confirmo: yaConfirmo,
  });

  it('un pack de cerveza son 6: el prompt lo dice con el caso, y vale aunque el SKU no esté verificado', () => {
    expect(SYSTEM_PEDIDOS).toMatch(/Pack de cerveza = 6/);
    expect(SYSTEM_PEDIDOS).toContain('«3 pack corona» se anota «• 18 × Corona x 355c»');
    expect(SYSTEM_PEDIDOS).toMatch(/Nunca anotes la cantidad de packs como unidades/);
    expect(SYSTEM_PEDIDOS).toMatch(/aunque el SKU diga presentacion=requiere_verificacion/);
    // el agua igual (Leandro: «con las aguas pasa lo mismo»): 1,5 y 2 L de a 6, 500 ml de a 12, y la
    // Villavicencio 1,5 L «x6un» se cobra por botella (un pack son 6 de ese SKU, nunca 1)
    expect(SYSTEM_PEDIDOS).toMatch(/Pack de agua[^\n]*1,5 L o de 2 L: 6 botellas por pack[^\n]*500 ml: 12 por pack/);
    expect(SYSTEM_PEDIDOS).toContain('«Un pack de agua Villavicencio» se anota «• 6 × Villavicencio Sin Gas 1.5L x6un»');
    expect(SYSTEM_PEDIDOS).toMatch(/un pack son 6 de ese SKU, nunca 1/);
    // la regla de las gaseosas: Coca grande 8, Pepsi 6, y la botella de 600 o 500 de 6 (Leandro, 11/12/2026,
    // Estela: «2 packs de 8» de Coca 600 → «gaseosa de 600 viene por 6 U el pack»; el proveedor: CC ZERO 600MLX6)
    expect(SYSTEM_PEDIDOS).toMatch(/línea Coca-Cola[^\n]*botella grande \(1,5 L, 1,75 L, 2,25 L\)[^\n]*es de 8 por pack/);
    expect(SYSTEM_PEDIDOS).toMatch(/botella chica de 600 cc o 500 cc es de 6 por pack, de cualquier marca/);
    expect(SYSTEM_PEDIDOS).toMatch(/La línea Pepsi[^\n]*es de 6/);
    expect(SYSTEM_PEDIDOS).toContain('«2 packs de coca de 600» son 12, nunca 16');
  });

  it('«x 355c» es el porrón de 355 cc, no un pack sin verificar; «x 12c» (cápsulas) sigue a verificar', () => {
    expect(presentacionProducto({ nombre: 'Corona x 355c', unidades_pack: 1 })).toMatchObject({ presentacion: 'catalogada', unidadesPorVenta: 1 });
    expect(presentacionProducto({ nombre: 'Licor Fino de Pistacho Pistachito x500c', unidades_pack: 1 }).presentacion).toBe('catalogada');
    expect(presentacionProducto({ nombre: 'Capsulas de cafe Starbucks blonde espresso Descafeinado x 12c', unidades_pack: 1 }).presentacion).toBe('requiere_verificacion');
    expect(presentacionProducto({ nombre: 'Cerveza Stella Artois pack x6', unidades_pack: 1 }).presentacion).toBe('requiere_verificacion');
  });

  it('lo que no hay ya dicho no es nuevo, aunque cambie la cantidad; lo que no se dijo, sí', () => {
    expect(faltantesNuevos(['3 × Chandon Delice'], [RESUMEN_1])).toEqual([]);
    expect(faltantesNuevos(['4 × Chandon Delice', '1 × Hielo 5 kg'], [RESUMEN_2])).toEqual(['1 × Hielo 5 kg']);
    // que el producto figure en la lista no es haberle dicho que no hay
    expect(faltantesNuevos(['1 × Baron B Extra Brut'], [RESUMEN_2])).toEqual(['1 × Baron B Extra Brut']);
    expect(faltantesNuevos(['3 × Chandon Delice'], [])).toEqual(['3 × Chandon Delice']);
  });

  it('«Transferencia / Confirmado» es un sí: un renglón entero que es el sí cuenta', () => {
    expect(empiezaConSi('Transferencia \nConfirmado')).toBe(true);
    expect(empiezaConSi('Confirmado')).toBe(true);
    expect(empiezaConSi('Transferencia')).toBe(false);
    expect(empiezaConSi('Transferencia\n¿Confirmado?')).toBe(false);
    expect(empiezaConSi('Mañana te confirmo\nOk')).toBe(false);
    expect(empiezaConSi('Transferencia, confirmado el alias?')).toBe(false);
  });

  it('el cambio sin sí no repite «De esto no tengo» si ya se lo dijo', async () => {
    const { s, db } = botConBase({ anterior: cot('cot-1', [CORONA(3), COCA, LATA], RESUMEN_1), renglones: [CORONA(3), COCA, LATA, BARON] });
    const c = enLaCharla('2 barón b agregando\nExtra brut', [{ role: 'user', content: PEDIDO }, { role: 'assistant', content: RESUMEN_1 }]);
    await s.ejecutarHerramienta(preparar([CORONA(3), COCA, LATA, BARON]), '266064768286850', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('Con el cambio: sumé 2 × Baron B Extra Brut.\nTotal: $173.100\n¿Lo confirmo?');
  });

  it('Nacho: con la corrección de Jaqui, su «Transferencia / Confirmado» confirma el pedido con las 18 Coronas, sin otra vuelta', async () => {
    const { s, db } = botConBase({ anterior: cot('cot-2', [CORONA(3), COCA, LATA, BARON], RESUMEN_2), renglones: [CORONA(18, { aclaracion: 'porrón' }), COCA, LATA, BARON], codigo: 'DOM-9A765011D2E4' });
    const c = enLaCharla('Transferencia \nConfirmado', [
      { role: 'user', content: PEDIDO }, { role: 'assistant', content: RESUMEN_1 },
      { role: 'user', content: '2 barón b agregando\nExtra brut' }, { role: 'assistant', content: RESUMEN_2 },
      { role: 'assistant', content: 'Ahí te corrijo, que son 18 U de corona porrón', de: 'telefono' },
    ]);
    // aunque el modelo no marque ya_confirmo
    await s.ejecutarHerramienta(preparar([CORONA(18), COCA, LATA, BARON]), '266064768286850', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-nueva', p_modo: 'cambio' });
    expect(c.fija.texto).toMatch(/^Listo, pedido DOM-9A765011D2E4 confirmado\. Con el cambio: Corona x 355c \(porrón\): 18 en vez de 3\. Total: \$231\.600\./);
    expect(c.fija.texto).not.toMatch(/De esto no tengo|¿Lo confirmo\?|•/);
  });

  it('si lo que no hay es nuevo (no se lo dijimos), el sí no lo confirma a ciegas', async () => {
    const { s, db } = botConBase({ anterior: cot('cot-2', [CORONA(3), COCA, LATA, BARON], RESUMEN_2), renglones: [CORONA(18), COCA, LATA, BARON, ren('HIELO', 'Hielo 5 kg', 1, 8000, { alcanzaElStock: false })] });
    const c = enLaCharla('Dale, y sumame un hielo', [{ role: 'assistant', content: RESUMEN_2 }]);
    await s.ejecutarHerramienta(preparar([CORONA(18), COCA, LATA, BARON], true), '266064768286850', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toMatch(/^De esto no tengo: 1 × Hielo 5 kg\.\n[\s\S]*¿Lo confirmo\?$/);
    expect(c.fija.texto).not.toMatch(/Chandon/);
  });
});

// ============================================================
// CANDADO · UN PACK ES COMO VIENE DEL PROVEEDOR (Leandro, 5/12/2026: «Como viene en el proveedor
// todo»). Las descripciones son las de proveedor_articulos (cómo factura cada proveedor).
// ============================================================
describe('CANDADO · un pack es como viene del proveedor (5/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('lee el pack (y la caja) de cómo lo factura el proveedor', () => {
    expect(packDelProveedor('CC PET 1.75X8', 8)).toEqual({ pack: 8 });
    expect(packDelProveedor('CC LIGHT PET 1.75L X 8', 8)).toEqual({ pack: 8 });
    expect(packDelProveedor('Schweppes Tonica 1.5x8', 8)).toEqual({ pack: 8 });
    expect(packDelProveedor('VILLAVICENCIO PET SG 500 X12', 12)).toEqual({ pack: 12 });
    expect(packDelProveedor('VILLAVICENCIO PET CG 1500 X6', 6)).toEqual({ pack: 6 });
    expect(packDelProveedor('PEPSI BLACK PET X6 1.500CC 202', 6)).toEqual({ pack: 6 });
    // cajas de packs: el pack es el segundo número
    expect(packDelProveedor('STELLA ARTOIS 0.0 SY OW 4X6 33', 24)).toEqual({ pack: 6, caja: 24 });
    expect(packDelProveedor('CORONA 0.0 OW 6X4 330CC CLUSTE', 24)).toEqual({ pack: 4, caja: 24 });
    expect(packDelProveedor('STELLA ARTOIS CAN 4X4 710CC', 16)).toEqual({ pack: 4, caja: 16 });
    expect(packDelProveedor('Speed x6', 12)).toEqual({ pack: 6, caja: 12 });
    // una medida no es un pack: «6x75cl» es la caja de 6 botellas de 75 cl
    expect(packDelProveedor('TERRAZAS Malbec Rose 6x75cl', 6)).toEqual({ pack: 6 });
    expect(packDelProveedor('DV GARNACH LUNLUN 25 4X75 TERR', 4)).toEqual({ pack: 4 });
    expect(packDelProveedor('SKYY VODKA 12X700', 12)).toEqual({ pack: 12 });
    expect(packDelProveedor('SAINT FELICIEN MB 24 4X1,5 LTS', 4)).toEqual({ pack: 4 });
    expect(packDelProveedor('SUEROX MANZANA 6X630 ML x1 un', 6)).toEqual({ pack: 6 });
    // el pack pegado a la medida
    expect(packDelProveedor('SP ZERO 1.75LX8', 8)).toEqual({ pack: 8 });
    expect(packDelProveedor('CC ZERO 600MLX6', 6)).toEqual({ pack: 6 });
    // sin decir cómo viene: el bulto si es hasta 12; más es lo que se compró (un vino «18»), no la caja
    expect(packDelProveedor('KAIKEN ULTRA MALBEC 2023', 6)).toEqual({ pack: 6 });
    expect(packDelProveedor('CDC RESERVA CABERNET FRANC', 18)).toBeNull();
    expect(packDelProveedor('LP RVA DON JUAN x 1500 MAGNUM 1500CC', null)).toBeNull();
    // más de 12 sin packs adentro es la caja: el pack de esas cervezas sale de la regla (6)
    expect(packDelProveedor("BIRRA MORETTI L'AUTENTICA 24 * 330 CC", 24)).toEqual({ caja: 24 });
    expect(packDelProveedor('MILLER LN 330 X24', 24)).toEqual({ caja: 24 });
    expect(packDelProveedor('Modelo Especial - Bulto x24', 24)).toEqual({ caja: 24 });
    expect(packDelProveedor('Speed', 24)).toBeNull();
    expect(packDelProveedor('LP EST ICE WINE X 3 - CAJA X 2 EST X 3 BO', 6)).toEqual({ pack: 3, caja: 6 });
    // sin pack: nada (valen las reglas del prompt)
    expect(packDelProveedor('QUESO DANBO X KG', 1)).toBeNull();
    expect(packDelProveedor('', null)).toBeNull();
  });

  it('el prompt lo manda: packProveedor primero, las reglas fijas si no hay dato', () => {
    expect(SYSTEM_PEDIDOS).toContain('Un pack es como viene del proveedor');
    expect(SYSTEM_PEDIDOS).toMatch(/packProveedor = unidades de un pack; cajaProveedor = la caja entera/);
    expect(SYSTEM_PEDIDOS).toMatch(/sin cajaProveedor, una caja es un packProveedor/);
    expect(SYSTEM_PEDIDOS).toMatch(/Si la ficha no trae packProveedor, el pack sale de las reglas de abajo/);
    expect(SYSTEM_PEDIDOS.indexOf('Un pack es como viene del proveedor')).toBeLessThan(SYSTEM_PEDIDOS.indexOf('Pack de gaseosas'));
  });

  it('la ficha del producto que ve el bot trae el pack del proveedor (el renglón más usado)', async () => {
    const tablas: Record<string, any> = {
      categorias: { data: [] },
      sucursales: { data: { nombre: 'Suc Sant Thomas' } },
      productos: { data: [
        { id: 'p-villa', sku: 'L133', nombre: 'Villavicencio Sin Gas 500cm3', unidades_pack: 1, vendido_por_peso: false, unidades_vendidas: 4158, categoria: { nombre: 'Aguas' } },
        { id: 'p-stella', sku: 'L999', nombre: 'Stella Artois 473cc', unidades_pack: 1, vendido_por_peso: false, unidades_vendidas: 900, categoria: { nombre: 'Cervezas' } },
        { id: 'p-corona', sku: 'L112', nombre: 'Corona x 355c', unidades_pack: 1, vendido_por_peso: false, unidades_vendidas: 20830, categoria: { nombre: 'Cervezas' } },
        { id: 'p-oreo', sku: 'L555', nombre: 'Oreo Tripack', unidades_pack: 1, vendido_por_peso: false, unidades_vendidas: 50, categoria: { nombre: 'Galletitas Dulces' } },
      ] },
      proveedor_articulos: { data: [
        { producto_id: 'p-villa', descripcion: 'VILLAVICENCIO PET SG 500 X12', unidades_por_bulto: 12, veces: 3, ultima_fecha: '2026-11-20' },
        { producto_id: 'p-villa', descripcion: 'VILLAVICENCIO 500 X6', unidades_por_bulto: 6, veces: 1, ultima_fecha: '2026-12-01' },
        { producto_id: 'p-stella', descripcion: 'STELLA ARTOIS 0.0 SY OW 4X6 33', unidades_por_bulto: 24, veces: 2, ultima_fecha: '2026-11-28' },
        { producto_id: 'p-oreo', descripcion: 'OREO TRIPACK CLASICA X 354G x1 un', unidades_por_bulto: 12, veces: 4, ultima_fecha: '2026-11-28' },
      ] },
    };
    const db: any = {
      rpc: jest.fn(async () => ({ data: null, error: null })),
      from(tabla: string) {
        const res = () => tablas[tabla] ?? { data: null, error: null };
        const b: any = new Proxy({}, {
          get(_t, k) {
            if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
            if (k === 'maybeSingle' || k === 'single') return async () => res();
            return () => b;
          },
        });
        return b;
      },
    };
    const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
    s.identificarCliente = jest.fn(async () => ({ existe: false }));
    s.preciosDelCliente = jest.fn(async () => [{ producto_id: 'p-villa', precio_final: 1500 }, { producto_id: 'p-stella', precio_final: 2900 }, { producto_id: 'p-corona', precio_final: 3900 }, { producto_id: 'p-oreo', precio_final: 4000 }]);
    const sucursal = [{ sucursal: 'Suc Sant Thomas', cantidad: 50 }];
    s.catalogo = { consultarStock: jest.fn(async () => ({ items: [
      { sku: 'L133', nombre: 'Villavicencio Sin Gas 500cm3', total: 50, sucursales: sucursal },
      { sku: 'L999', nombre: 'Stella Artois 473cc', total: 50, sucursales: sucursal },
      { sku: 'L112', nombre: 'Corona x 355c', total: 50, sucursales: sucursal },
      { sku: 'L555', nombre: 'Oreo Tripack', total: 50, sucursales: sucursal },
    ] })) };
    const r: any = await s.buscarProductos('agua villavicencio', () => undefined, '111');
    const de = (sku: string) => r.items.find((i: any) => i.sku === sku);
    expect(de('L133')).toMatchObject({ packProveedor: 12 });
    expect(de('L133').cajaProveedor).toBeUndefined();
    expect(de('L999')).toMatchObject({ packProveedor: 6, cajaProveedor: 24 });
    // sin dato del proveedor: nada (la Corona va por la regla de la cerveza, 6)
    expect(de('L112').packProveedor).toBeUndefined();
    // en almacén no: el bulto de 12 tripacks no es «un pack de Oreo»
    expect(de('L555').packProveedor).toBeUndefined();
    expect(de('L555').cajaProveedor).toBeUndefined();
  });
});

// ============================================================
// «SI UNA VEZ DIJO CONFIRMADO, YA ESTÁ CONFIRMADO Y NO HACE MÁS PREGUNTAS» (Leandro, 7/12/2026).
// La charla real de Caro, 6/12 20:16: al «¿Lo confirmo?» preguntó si había delivery, el bot le pidió
// la dirección y ella mandó «Si» + la dirección + «Gracias!!!». El bot le volvió a preguntar «¿Lo
// confirmo?» y el pedido lo cargó la caja (DOM-3F592439AB12).
// ============================================================
const EMPANADAS = [
  { sku: 'EMP-CARNE', nombre: 'Empanadas El Zamorano Carne x6un', cantidad: 1, precioUnitario: 21000, subtotal: 21000, renglon: '1 × $21.000 c/u = $21.000', alcanzaElStock: true },
  { sku: 'EMP-CORDERO', nombre: 'Empanadas El Zamorano Cordero x6un', cantidad: 1, precioUnitario: 21000, subtotal: 21000, renglon: '1 × $21.000 c/u = $21.000', alcanzaElStock: true },
  { sku: 'EMP-JYQ', nombre: 'Empanadas El Zamorano Jamon y Queso x6un', cantidad: 2, precioUnitario: 21000, subtotal: 42000, renglon: '2 × $21.000 c/u = $42.000', alcanzaElStock: true },
  { sku: 'EMP-POLLO', nombre: 'Empanadas El Zamorano Pollo x6un', cantidad: 2, precioUnitario: 21000, subtotal: 42000, renglon: '2 × $21.000 c/u = $42.000', alcanzaElStock: true },
];
const RESUMEN_CARO = '• Empanadas El Zamorano Carne x6un — 1 × $21.000 c/u = $21.000\n• Empanadas El Zamorano Cordero x6un — 1 × $21.000 c/u = $21.000\n• Empanadas El Zamorano Jamon y Queso x6un — 2 × $21.000 c/u = $42.000\n• Empanadas El Zamorano Pollo x6un — 2 × $21.000 c/u = $42.000\nTotal: $126.000\nRetiro en la sucursal Saint Thomas. Retira Caro St Ese 189 Justo.\n¿Lo confirmo?';
const DELIVERY_CARO = 'Sí, hay delivery y es sin cargo porque tu pedido supera los $70.000. Sale mañana lunes desde las 11:00. ¿Me pasás la dirección de entrega?';
const HILO_CARO = [
  { role: 'user', content: 'Hola. Quería saber si tienen empanadas del Zamorano y precio' },
  { role: 'assistant', content: 'Buenas noches. Sí, tenemos empanadas El Zamorano x6 unidades, a $21.000 cada una:\n• Carne — $21.000\n• Cordero — $21.000\n• Jamón y Queso — $21.000\n• Pollo — $21.000\n• Verdura — $21.000' },
  { role: 'user', content: 'Te pido \n1 carne\n1 cordero \n2 jyq\n2 pollo' },
  { role: 'assistant', content: RESUMEN_CARO },
  { role: 'user', content: 'Son para mañana. Tienen delivery o hay q buscarlas?' },
  { role: 'assistant', content: DELIVERY_CARO },
];
const ANTERIOR_CARO = { id: 'cot-caro', items: EMPANADAS, total: 126000, tipo: 'pickup', direccion: null, nombre: 'Caro St Ese 189 Justo', notas: null, entrega_fecha: null, entrega_franja: null, resumen: RESUMEN_CARO, creada_en: hace(2), pedido_id: null, confirmada_en: null };
const conEnvioCaro = (yaConfirmo: boolean) => tu('p', 'preparar_pedido', { tipo: 'domicilio', nombre: 'Caro', direccion: 'St Thomas este 189', items: EMPANADAS.map((r) => ({ sku: r.sku, cantidad: r.cantidad })), notas: '', entrega_fecha: '2026-12-07', entrega_franja: '', ya_confirmo: yaConfirmo });

describe('CANDADO · confirmado es confirmado aunque el bot haya hablado en el medio (Caro, 7/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  // la charla es del domingo 6/12/2026 a las 20:18 y pide para el lunes 7/12
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-06T20:18:28-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });

  it('el sí contesta al resumen aunque después el bot haya contestado algo o pedido la dirección', () => {
    const delBot = HILO_CARO.filter((m) => m.role === 'assistant').map((m) => m.content);
    expect(noContestaAlResumen(delBot, 126000)).toBe('');
    // preguntas de la entrega en el medio: el sí sigue siendo al pedido
    for (const medio of ['¿A nombre de quién lo dejo?', 'Perfecto. ¿Para qué día lo querés?', '¿Lo retirás o te lo enviamos?', 'Estamos en Castex 3601, Canning.', '¿A qué hora te queda bien?']) {
      expect([medio, noContestaAlResumen([RESUMEN_CARO, medio], 126000)]).toEqual([medio, '']);
    }
    // si después le ofreció otra cosa, el sí es a eso
    expect(noContestaAlResumen([RESUMEN_CARO, 'De la de carne no tengo, ¿te sirve la de pollo?'], 126000)).not.toBe('');
    expect(noContestaAlResumen([RESUMEN_CARO, '¿Querés sumar una gaseosa?'], 126000)).not.toBe('');
    // otro pedido u otro total: no
    expect(noContestaAlResumen([RESUMEN_CARO], 79500)).not.toBe('');
    expect(noContestaAlResumen([DELIVERY_CARO], 126000)).not.toBe('');
  });

  it('Caro: «Si / St Thomas este 189 / Gracias!!!» confirma con el envío, sin otro «¿Lo confirmo?»', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR_CARO, renglones: EMPANADAS, codigo: 'DOM-3F592439AB12' });
    const c = enLaCharla('Si\nSt Thomas este 189\nGracias!!!', HILO_CARO);
    await s.ejecutarHerramienta(conEnvioCaro(false), '242532525072503', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-nueva', p_modo: 'cambio' });
    expect(c.fija.texto).toBe('Listo, pedido DOM-3F592439AB12 confirmado. Envío sin cargo a St Thomas este 189. Entrega: lunes 7/12.');
    expect(c.fija.texto).not.toMatch(/¿Lo confirmo\?|•|2026-12-07/);
  });

  it('si en el medio el bot le ofreció otra cosa, el sí es a eso: va el cambio con «¿Lo confirmo?»', async () => {
    const { s, db } = botConBase({ anterior: ANTERIOR_CARO, renglones: EMPANADAS, codigo: 'DOM-3F592439AB12' });
    const hilo = [...HILO_CARO.slice(0, 5), { role: 'assistant', content: 'Sí, hay delivery. ¿Querés sumar una gaseosa?' }];
    const c = enLaCharla('Si\nSt Thomas este 189', hilo);
    const out: any = await s.ejecutarHerramienta(conEnvioCaro(true), '242532525072503', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(String(out?.content ?? '')).toMatch(/¿Lo confirmo\?/);
  });

  it('la fecha del resumen se lee como se dice: «lunes 7/12», nunca «2026-12-07»', async () => {
    const { s } = botConBase({ renglones: EMPANADAS });
    const out: any = await s.ejecutarHerramienta(conEnvioCaro(false), '242532525072503', 'pedidos', enLaCharla('Te pido para mañana', []));
    expect(String(out?.content)).toContain('Entrega: lunes 7/12.');
    expect(String(out?.content)).not.toContain('2026-12-07');
  });

  it('el prompt lo manda: el sí vale aunque en el medio le hayas pedido un dato', () => {
    expect(SYSTEM_PEDIDOS).toContain('el sí vale aunque en el medio le hayas contestado algo o pedido un dato');
    expect(SYSTEM_PEDIDOS).not.toContain('va a las notas y una línea: «Perfecto. ¿Lo confirmo?»');
  });
});

describe('CANDADO · con el pedido confirmado, lo que manda va a ese pedido sin preguntar (7/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-06T20:30:00-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });

  const PEDIDO_CARO = { id: 'ped-caro', qr_retiro: 'DOM-3F592439AB12', estado: 'recibido', canal: 'domicilio', destino_direccion: 'St Thomas este 189', entrega_fecha: '2026-12-07', entrega_franja: null, notas: null, total: 126000 };
  const ITEMS_CARO = EMPANADAS.map((r, i) => ({ producto_id: `p-${i}`, cantidad: r.cantidad, productos: { sku: r.sku, nombre: r.nombre } }));
  function confirmado(o: { pedido?: any; edicion?: any; errorEdicion?: string } = {}) {
    const db = dbPorOperacion({
      bot_cotizaciones: { select: { data: { id: 'cot-dom', pedido_id: 'ped-caro', confirmada_en: new Date().toISOString(), creada_en: new Date().toISOString() } }, insert: { data: { id: 'cot-otra' }, error: null } },
      pedidos: { select: { data: o.pedido ?? PEDIDO_CARO } },
      pedidos_items: { select: { data: ITEMS_CARO } },
      productos: { select: { data: [{ id: 'p-hielo', sku: 'HIELO-5' }] } },
      bot_pagos_en_confirmacion: { select: { data: [] } },
    });
    db.rpc.mockImplementation(async (nombre: string) => nombre === 'editar_pedido'
      ? (o.errorEdicion ? { data: null, error: { message: o.errorEdicion } } : { data: o.edicion ?? { cambios: 1, productos: [], totalAntes: 126000, total: 126000, estado: 'recibido', asignadoA: null }, error: null })
      : { data: null, error: null });
    const s: any = new BotService(db, { obtener: jest.fn() } as any, {} as any, {} as any, {} as any);
    s.identificarCliente = jest.fn(async () => ({ existe: true, nombre: 'Caro' }));
    s.nombreDeContacto = jest.fn(async () => 'Caro');
    s.cotizarPedido = jest.fn(async () => ({ renglones: EMPANADAS, total: 126000, hayFaltantes: false, sucursalId: 'suc-1' }));
    return { s, db };
  }
  const ediciones = (db: any) => db.rpc.mock.calls.filter((c: any[]) => c[0] === 'editar_pedido');
  const pedir = (extra: any = {}, items: any[] = EMPANADAS.map((r) => ({ sku: r.sku, cantidad: r.cantidad }))) =>
    tu('p', 'preparar_pedido', { tipo: 'domicilio', nombre: 'Caro', direccion: 'St Thomas este 189', items, notas: '', entrega_fecha: '2026-12-07', entrega_franja: '', ya_confirmo: false, ...extra });

  it('«Que llegue a la tarde, tocá timbre en la casa 2»: va al pedido, sin otro resumen ni «¿Lo confirmo?»', async () => {
    const { s, db } = confirmado();
    const c = enLaCharla('Que llegue a la tarde, tocá timbre en la casa 2', [...HILO_CARO, { role: 'assistant', content: 'Listo, pedido DOM-3F592439AB12 confirmado. Envío sin cargo a St Thomas este 189. Entrega: lunes 7/12.' }]);
    await s.ejecutarHerramienta(pedir({ entrega_franja: 'tarde', notas: 'Tocar timbre en la casa 2' }), '242532525072503', 'pedidos', c);
    expect(ediciones(db)).toHaveLength(1);
    expect(ediciones(db)[0][1]).toMatchObject({ p_pedido: 'ped-caro', p_renglones: [], p_campos: { entrega_franja: 'tarde', notas: 'Tocar timbre en la casa 2' }, p_usuario: null });
    expect(c.fija.texto).toBe('Listo, anotado en el pedido DOM-3F592439AB12. Entrega: por la tarde. Tocar timbre en la casa 2.');
    expect(c.fija.texto).not.toMatch(/¿Lo confirmo\?|•/);
    // no se armó otro resumen
    expect(db.escrituras.filter((e: any) => e.tabla === 'bot_cotizaciones' && e.op === 'insert')).toHaveLength(0);
  });

  it('«Sumame una bolsa de hielo»: se suma al pedido confirmado y dice el total nuevo', async () => {
    const { s, db } = confirmado({ edicion: { cambios: 1, productos: [{ nombre: 'Hielo Bolsa 5 kg', antes: 0, despues: 1 }], totalAntes: 126000, total: 134000, estado: 'recibido', asignadoA: null } });
    const c = enLaCharla('Sumame una bolsa de hielo', HILO_CARO);
    await s.ejecutarHerramienta(pedir({}, [...EMPANADAS.map((r) => ({ sku: r.sku, cantidad: r.cantidad })), { sku: 'HIELO-5', cantidad: 1 }]), '242532525072503', 'pedidos', c);
    expect(ediciones(db)[0][1].p_renglones).toEqual([{ producto_id: 'p-hielo', antes: 0, cantidad: 1 }]);
    expect(c.fija.texto).toBe('Listo, anotado en el pedido DOM-3F592439AB12. Sumé 1 × Hielo Bolsa 5 kg. Total: $134.000.');
  });

  it('retiro → envío cambia el pedido DE VERDAD (12/12/2026; antes: una nota «OJO: cambiá a mano»)', async () => {
    const { s, db } = confirmado({
      pedido: { ...PEDIDO_CARO, canal: 'pickup', destino_direccion: null, qr_retiro: 'PICKUP-3F592439AB12' },
      edicion: { cambios: 2, productos: [], antes: { canal: 'pickup', destino_direccion: null }, despues: { canal: 'domicilio', destino_direccion: 'St Thomas este 189' }, canal: 'domicilio', direccion: 'St Thomas este 189', totalAntes: 126000, total: 126000, estado: 'recibido', asignadoA: null },
    });
    const c = enLaCharla('Mandámelo a St Thomas este 189', HILO_CARO);
    await s.ejecutarHerramienta(pedir(), '242532525072503', 'pedidos', c);
    expect(ediciones(db)[0][1].p_campos).toEqual({ canal: 'domicilio', destino_direccion: 'St Thomas este 189' });
    expect(c.fija.texto).toBe('Listo, anotado en el pedido PICKUP-3F592439AB12. Va con envío a St Thomas este 189.');
    expect(db.escrituras.find((e: any) => e.tabla === 'bot_notas_equipo')?.fila.nota).not.toMatch(/cambiá a mano|OJO/);
  });

  it('si no alcanza el stock, se lo dice en una línea, sin otro resumen', async () => {
    const { s, db } = confirmado({ errorEdicion: 'No alcanza Hielo Bolsa 5 kg en la sucursal: para este pedido hay 0' });
    const c = enLaCharla('Sumame una bolsa de hielo', HILO_CARO);
    await s.ejecutarHerramienta(pedir({}, [...EMPANADAS.map((r) => ({ sku: r.sku, cantidad: r.cantidad })), { sku: 'HIELO-5', cantidad: 1 }]), '242532525072503', 'pedidos', c);
    expect(c.fija.texto).toBe('De Hielo Bolsa 5 kg no me alcanza: para tu pedido hay 0.');
    expect(db.escrituras.filter((e: any) => e.tabla === 'bot_cotizaciones' && e.op === 'insert')).toHaveLength(0);
  });

  it('otro pedido (nada en común con el confirmado): el camino de siempre, con su resumen', async () => {
    const { s, db } = confirmado();
    const c = enLaCharla('Ahora quiero 2 fernet', HILO_CARO);
    s.cotizarPedido = jest.fn(async () => ({ renglones: [{ sku: 'FERNET', nombre: 'Fernet Branca 750', cantidad: 2, precioUnitario: 15000, subtotal: 30000, renglon: '2 × $15.000 c/u = $30.000', alcanzaElStock: true }], total: 30000, hayFaltantes: false, sucursalId: 'suc-1' }));
    const out: any = await s.ejecutarHerramienta(pedir({ tipo: 'pickup', direccion: '' }, [{ sku: 'FERNET', cantidad: 2 }]), '242532525072503', 'pedidos', c);
    expect(ediciones(db)).toHaveLength(0);
    expect(String(out?.content)).toMatch(/¿Lo confirmo\?/);
  });

  it('un pedido nuevo que repite un producto no toca el confirmado (otro_pedido, o menos de la mitad en común)', async () => {
    const nuevo = (extra: any, items: any[]) => async () => {
      const { s, db } = confirmado();
      s.cotizarPedido = jest.fn(async () => ({ renglones: [EMPANADAS[0]], total: 21000, hayFaltantes: false, sucursalId: 'suc-1' }));
      await s.ejecutarHerramienta(pedir(extra, items), '242532525072503', 'pedidos', enLaCharla('Quiero otra de carne para el miércoles', HILO_CARO));
      return ediciones(db).length;
    };
    // 1 de 4 en común: es otro pedido, no se saca lo demás
    expect(await nuevo({}, [{ sku: 'EMP-CARNE', cantidad: 2 }])()).toBe(0);
    // lo dice el modelo
    expect(await nuevo({ otro_pedido: true }, EMPANADAS.map((r) => ({ sku: r.sku, cantidad: r.cantidad })))()).toBe(0);
  });

  it('«sacá el cordero»: 3 de 4 siguen, se saca del confirmado y se lo dice', async () => {
    const { s, db } = confirmado({ edicion: { cambios: 1, productos: [{ nombre: 'Empanadas El Zamorano Cordero x6un', antes: 1, despues: 0 }], totalAntes: 126000, total: 105000, estado: 'recibido', asignadoA: null } });
    const c = enLaCharla('Sacá la de cordero', HILO_CARO);
    await s.ejecutarHerramienta(pedir({}, EMPANADAS.filter((r) => r.sku !== 'EMP-CORDERO').map((r) => ({ sku: r.sku, cantidad: r.cantidad }))), '242532525072503', 'pedidos', c);
    expect(ediciones(db)[0][1].p_renglones).toEqual([{ producto_id: 'p-1', antes: 1, cantidad: 0 }]);
    expect(c.fija.texto).toBe('Listo, anotado en el pedido DOM-3F592439AB12. Saqué Empanadas El Zamorano Cordero x6un. Total: $105.000.');
  });

  it('el prompt lo manda', () => {
    expect(SYSTEM_PEDIDOS).toContain('el sistema lo cambia en el pedido confirmado y le contesta. Nunca otro «¿Lo confirmo?»');
  });
});


// ============================================================
// CANDADO · LO QUE SE LE DICE ES LO QUE QUEDÓ EN EL PEDIDO (Leandro, 12/12/2026, con la captura:
// «odb bot con errores arreglar sin parches, desde la base»).
// Nadina (St Oeste 509), 12/12 a las 16:00: «Te puedo hacer un pedido para Delivery?». El bot le pidió
// la lista y la dirección; mandó la lista sin dirección y el resumen salió «Retiro en la sucursal
// Saint Thomas» (el envío sin dirección pasaba solo a retiro). Contestó «Si efectivo» y entró
// PICKUP-85E43F341D9E. Pasó la dirección: «Listo, anotado… Va con envío a St Thomas Oeste lote 509»,
// pero el pedido siguió de retiro (no había cómo cambiarlo: quedaba «OJO: cambiá a mano»). Preguntó
// «$174.660 en efectivo no?» y le volvió «Va con envío…» sin contestarle; al marcarlo listo le llegó
// «está listo para retirar»; «Es con envío como el msj anterior» → otra vez «Va con envío…».
// Lo mismo el 10/12 (colegio de Canning), y el 12/12 con St Thomas Oeste 567 y Venado 1 lote 170.
// ============================================================
const NADINA = [
  { sku: 'TRUMP-MAL', nombre: 'Trumpeter Malbec x750cc', cantidad: 6, precioUnitario: 10900, subtotal: 65400, renglon: '6 × $10.900 c/u = $65.400', alcanzaElStock: true },
  { sku: 'LUCKY-20', nombre: 'Lucky Strike box x 20 un', cantidad: 2, precioUnitario: 8000, subtotal: 16000, renglon: '2 × $8.000 c/u = $16.000', alcanzaElStock: true },
  { sku: 'KETCH-DP', nombre: 'Ketchup Hellmans DP x 250 gr', cantidad: 2, precioUnitario: 3200, subtotal: 6400, renglon: '2 × $3.200 c/u = $6.400', alcanzaElStock: true },
  { sku: 'LASAGNA-RP', nombre: 'Lasagna Furatti Rock pop', cantidad: 2, precioUnitario: 25600, subtotal: 51200, renglon: '2 × $25.600 c/u = $51.200', alcanzaElStock: true },
  { sku: 'RAVIOL-SAL', nombre: 'Raviolones Furatti de Salmon', cantidad: 2, precioUnitario: 21100, subtotal: 42200, renglon: '2 × $21.100 c/u = $42.200', alcanzaElStock: true },
];
const ITEMS_NADINA = NADINA.map((x) => ({ sku: x.sku, cantidad: x.cantidad }));
const LISTA_NADINA = 'Te pido:\n1 caja de trumpeter malbec \n2 lucky blancos de 20 box \n2 ketchup hellmans \n2 lasañas (de las que vienen congeladas en caja)\n2 raviolones de salmón masa negra (de los que vienen colegas dos en caja)';
const RESUMEN_NADINA = NADINA.map((x) => `• ${x.nombre} — ${x.renglon}`).join('\n') + '\nTotal: $181.200\nEnvío sin cargo. Pasame la dirección de entrega. Recibe Nadina St Oeste 509.\n¿Lo confirmo?';
const HILO_NADINA = [
  { role: 'user', content: 'Hola buenas tardes\nTe puedo hacer un pedido para Delivery?' },
  { role: 'assistant', content: 'Buenas tardes. Sí, decime qué necesitás y la dirección de entrega.' },
  { role: 'user', content: LISTA_NADINA },
  { role: 'assistant', content: RESUMEN_NADINA },
];
const COT_NADINA = { id: 'cot-nadina', items: NADINA, total: 181200, tipo: 'domicilio', direccion: null, nombre: 'Nadina St Oeste 509', notas: null, entrega_fecha: null, entrega_franja: null, resumen: RESUMEN_NADINA, creada_en: hace(1), pedido_id: null, confirmada_en: null, vence_en: new Date(Date.now() + 30 * 60_000).toISOString() };
const pedirNadina = (extra: any = {}) => tu('p', 'preparar_pedido', { tipo: 'domicilio', nombre: 'Nadina', direccion: 'St Thomas Oeste lote 509', items: ITEMS_NADINA, notas: '', entrega_fecha: '', entrega_franja: '', ya_confirmo: false, ...extra });

describe('CANDADO · antes de confirmar: el envío que pidió sigue siendo envío (12/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-12T16:03:00-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });

  it('pidió delivery sin dirección: el resumen dice envío y le pide la dirección (antes: «Retiro en la sucursal»)', async () => {
    const { s, inserts } = armar(NADINA, { existe: true, nombre: 'Nadina St Oeste 509' }, 'Nadina St Oeste 509');
    const out = await s.prepararPedido('280628935303233', 'pedidos', { tipo: 'domicilio', nombre: '', direccion: '', items: ITEMS_NADINA });
    expect(out.resumen).toMatch(/^Envío sin cargo\. Pasame la dirección de entrega\. Recibe Nadina St Oeste 509\.$/m);
    expect(out.resumen).not.toMatch(/Retiro/);
    expect(out.resumen.split('\n').pop()).toBe('¿Lo confirmo?');
    expect(inserts[0]).toMatchObject({ tipo: 'domicilio', direccion: null });
    expect(out.faltaLaEntrega).toBe(true);
  });

  it('«Si efectivo» no confirma un envío sin dirección: se la pide en una línea (sin el pedido no sale)', async () => {
    const { s, db } = botConBase({ vigente: COT_NADINA, renglones: NADINA });
    const c = enLaCharla('Si efectivo', HILO_NADINA);
    await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: 'Paga en efectivo', respuesta: '' }), '280628935303233', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('¿A qué dirección te lo llevamos?');
  });

  it('la dirección que faltaba lo confirma con el envío, sin otro «¿Lo confirmo?» (con la pregunta en el medio o sin ella)', async () => {
    for (const hilo of [[...HILO_NADINA, { role: 'assistant', content: '¿A qué dirección te lo llevamos?' }], HILO_NADINA]) {
      const { s, db } = botConBase({ anterior: COT_NADINA, renglones: NADINA, codigo: 'DOM-85E43F341D9E' });
      const c = enLaCharla('St Thomas oeste lote 509', hilo);
      await s.ejecutarHerramienta(pedirNadina(), '280628935303233', 'pedidos', c);
      expect(confirmaciones(db)).toHaveLength(1);
      expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-nueva', p_modo: 'cambio' });
      expect(c.fija.texto).toBe('Listo, pedido DOM-85E43F341D9E confirmado. Envío sin cargo a St Thomas Oeste lote 509.');
    }
  });

  it('«Sí, a St Thomas Oeste 509» también confirma con el envío', async () => {
    const { s, db } = botConBase({ anterior: COT_NADINA, renglones: NADINA, codigo: 'DOM-85E43F341D9E' });
    const c = enLaCharla('Sí, a St Thomas Oeste lote 509', HILO_NADINA);
    await s.ejecutarHerramienta(pedirNadina({ ya_confirmo: true }), '280628935303233', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(c.fija.texto).toMatch(/^Listo, pedido DOM-85E43F341D9E confirmado\. Envío sin cargo a St Thomas Oeste lote 509\./);
  });

  // sin decir retiro o envío (Juan Pablo, 12/12/2026: «que pregunte antes de generar el ticket»)
  const RESUMEN_SIN_DECIR = NADINA.map((x) => `• ${x.nombre} — ${x.renglon}`).join('\n') + '\nTotal: $181.200\n¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?';
  const SIN_DECIR = { ...COT_NADINA, tipo: null, resumen: RESUMEN_SIN_DECIR };
  const HILO_SIN_DECIR = [{ role: 'user', content: LISTA_NADINA }, { role: 'assistant', content: RESUMEN_SIN_DECIR }];

  it('contesta «Lo retiro yo» o «Mandámelo a…»: queda confirmado con eso, sin otro «¿Lo confirmo?»', async () => {
    const retiro = botConBase({ anterior: SIN_DECIR, renglones: NADINA, codigo: 'PICKUP-85E43F341D9E' });
    const c1 = enLaCharla('Lo retiro yo', HILO_SIN_DECIR);
    await retiro.s.ejecutarHerramienta(pedirNadina({ tipo: 'pickup', direccion: '' }), '280628935303233', 'pedidos', c1);
    expect(confirmaciones(retiro.db)).toHaveLength(1);
    expect(confirmaciones(retiro.db)[0][1]).toMatchObject({ p_modo: 'cambio' });
    expect(c1.fija.texto).toBe('Listo, pedido PICKUP-85E43F341D9E confirmado. Retiro en la sucursal Saint Thomas.');
    const envio = botConBase({ anterior: SIN_DECIR, renglones: NADINA, codigo: 'DOM-85E43F341D9E' });
    const c2 = enLaCharla('Mandámelo a St Thomas oeste lote 509', HILO_SIN_DECIR);
    await envio.s.ejecutarHerramienta(pedirNadina(), '280628935303233', 'pedidos', c2);
    expect(confirmaciones(envio.db)).toHaveLength(1);
    expect(c2.fija.texto).toBe('Listo, pedido DOM-85E43F341D9E confirmado. Envío sin cargo a St Thomas Oeste lote 509.');
  });

  it('un «Sí» pelado a esa pregunta no arma ticket: se le vuelve a preguntar retiro o envío, en una línea', async () => {
    const { s, db } = botConBase({ vigente: SIN_DECIR, renglones: NADINA });
    const c = enLaCharla('Si', HILO_SIN_DECIR);
    await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), '280628935303233', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?');
  });

  it('el sí con la entrega adentro («Sí, lo paso a buscar») no se vuelve a preguntar: va al modelo para preparar_pedido', async () => {
    const { s, db } = botConBase({ vigente: SIN_DECIR, renglones: NADINA });
    const c = enLaCharla('Sí, lo paso a buscar', HILO_SIN_DECIR);
    const out: any = await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), '280628935303233', 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBeUndefined();
    expect(String(out?.content)).toMatch(/preparar_pedido con ese tipo/);
  });

  it('la herramienta deja decir «no lo dijo» (antes obligaba a elegir y salía retiro)', () => {
    const src = readFileSync(join(__dirname, 'agente-bot.ts'), 'utf8');
    expect(src).toContain("tipo: { type: 'string', enum: ['pickup','domicilio','']");
  });

  it('la herramienta se lo dice al modelo: envío sin dirección es domicilio con la dirección vacía', () => {
    expect(JSON.stringify(require('./agente-bot'))).toBeDefined();
    const src = readFileSync(join(__dirname, 'agente-bot.ts'), 'utf8');
    expect(src).toContain('Si pidió envío y no dio la dirección: tipo domicilio y dirección vacía (el resumen se la pide; nunca lo pases a retiro)');
  });
});

describe('CANDADO · después de confirmar: lo que se le dice es lo que quedó en el pedido (12/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-12T16:07:00-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });

  const PEDIDO_NADINA = { id: 'ped-nadina', qr_retiro: 'PICKUP-85E43F341D9E', estado: 'en_preparacion', canal: 'pickup', destino_direccion: null, entrega_fecha: null, entrega_franja: null, notas: 'Retira: Nadina St Oeste 509', total: 181200 };
  const CONFIRMADO = [...HILO_NADINA.slice(0, 3), { role: 'assistant', content: RESUMEN_NADINA.replace('Envío sin cargo. Pasame la dirección de entrega. Recibe', 'Retiro en la sucursal Saint Thomas. Retira') }, { role: 'user', content: 'Si efectivo' }, { role: 'assistant', content: 'Listo, pedido PICKUP-85E43F341D9E confirmado.' }];
  /** La base de verdad, en chico: cambia lo que viene distinto y devuelve cómo QUEDÓ (como editar_pedido). */
  const comoLaBase = (ped: any) => (args: any) => {
    const c = args.p_campos ?? {};
    const antes: any = {}; const despues: any = {};
    let canal = ped.canal; let dir = ped.destino_direccion;
    if (c.canal && c.canal !== ped.canal) { antes.canal = ped.canal; despues.canal = c.canal; canal = c.canal; }
    if ('destino_direccion' in c && c.destino_direccion !== ped.destino_direccion) { antes.destino_direccion = ped.destino_direccion; despues.destino_direccion = c.destino_direccion; dir = c.destino_direccion; }
    if ('notas' in c && c.notas !== ped.notas) { antes.notas = ped.notas; despues.notas = c.notas; }
    const cambios = Object.keys(despues).length;
    return { cambios, productos: [], antes, despues, canal, direccion: dir, totalAntes: ped.total, total: ped.total, estado: ped.estado, asignadoA: null };
  };
  function nadina(o: { pedido?: any; edicion?: (args: any) => any; cliente?: any } = {}) {
    const ped = o.pedido ?? PEDIDO_NADINA;
    const db = dbPorOperacion({
      bot_cotizaciones: { select: { data: { id: 'cot-nadina', pedido_id: 'ped-nadina', confirmada_en: hace(3), creada_en: hace(5) } }, insert: { data: { id: 'cot-otra' }, error: null } },
      pedidos: { select: { data: ped } },
      pedidos_items: { select: { data: NADINA.map((x, i) => ({ producto_id: `n-${i}`, cantidad: x.cantidad, productos: { sku: x.sku, nombre: x.nombre } })) } },
      productos: { select: { data: [{ id: 'p-hielo', sku: 'HIELO-5' }] } },
      bot_pagos_en_confirmacion: { select: { data: [] } },
    });
    db.rpc.mockImplementation(async (nombre: string, args: any) => (nombre === 'editar_pedido' ? { data: (o.edicion ?? comoLaBase(ped))(args), error: null } : { data: null, error: null }));
    const s: any = new BotService(db, { obtener: jest.fn() } as any, {} as any, {} as any, {} as any);
    s.identificarCliente = jest.fn(async () => o.cliente ?? { existe: true, nombre: 'Nadina St Oeste 509' });
    s.nombreDeContacto = jest.fn(async () => 'Nadina St Oeste 509');
    s.cotizarPedido = jest.fn(async () => ({ renglones: NADINA, total: 181200, hayFaltantes: false, sucursalId: 'suc-1' }));
    return { s, db };
  }
  const ediciones = (db: any) => db.rpc.mock.calls.filter((c: any[]) => c[0] === 'editar_pedido');
  const notaEquipo = (db: any) => db.escrituras.find((e: any) => e.tabla === 'bot_notas_equipo')?.fila.nota ?? '';

  it('Nadina: «Es para St Thomas oeste lote 509 / Olvidé pasarte la dirección» → el pedido PASA A ENVÍO y se le dice eso', async () => {
    const { s, db } = nadina();
    const c = enLaCharla('Gracias\nEs para St Thomas oeste lote 509\nOlvidé pasarte la dirección perdón', CONFIRMADO);
    await s.ejecutarHerramienta(pedirNadina({ notas: 'Paga en efectivo' }), '280628935303233', 'pedidos', c);
    expect(ediciones(db)).toHaveLength(1);
    expect(ediciones(db)[0][1]).toMatchObject({ p_pedido: 'ped-nadina', p_renglones: [], p_campos: { canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509', notas: 'Retira: Nadina St Oeste 509 · Paga en efectivo' } });
    expect(c.fija.texto).toBe('Listo, anotado en el pedido PICKUP-85E43F341D9E. Va con envío a St Thomas Oeste lote 509. Paga en efectivo.');
    expect(notaEquipo(db)).not.toMatch(/cambiá a mano|OJO/);
    // la nota del pedido no se llena de «Pidió envío… (era para retirar)»: el cambio queda en el historial
    expect(JSON.stringify(ediciones(db)[0][1].p_campos)).not.toMatch(/era para retirar/);
  });

  it('«$174.660 en efectivo no?» con el pedido ya con envío: NO se repite «Va con envío…»; la pregunta la contesta el modelo', async () => {
    const { s, db } = nadina({ pedido: { ...PEDIDO_NADINA, canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509', notas: 'Retira: Nadina St Oeste 509 · Paga en efectivo' } });
    for (const texto of ['Genial gracias\n$174.660 en efectivo no?', 'Es con envío como el msj anterior']) {
      const c = enLaCharla(texto, CONFIRMADO);
      const out: any = await s.ejecutarHerramienta(pedirNadina({ notas: 'Paga en efectivo' }), '280628935303233', 'pedidos', c);
      expect(c.fija.texto).toBeUndefined();
      expect(String(out?.content)).toMatch(/no cambia nada/);
      expect(String(out?.content)).toMatch(/Si preguntó algo, contestalo en una línea/);
    }
    expect(ediciones(db)).toHaveLength(0);
  });

  it('lo que se dice sale de lo que devolvió la base: si el canal no cambió, nunca «Va con envío…»', async () => {
    const { s } = nadina({ edicion: (args) => ({ cambios: 1, productos: [], antes: { notas: 'x' }, despues: { notas: args.p_campos.notas }, canal: 'pickup', direccion: null, totalAntes: 181200, total: 181200, estado: 'listo', asignadoA: null }) });
    const c = enLaCharla('Es para St Thomas oeste lote 509', CONFIRMADO);
    await s.ejecutarHerramienta(pedirNadina({ notas: 'Paga en efectivo' }), '280628935303233', 'pedidos', c);
    expect(c.fija.texto ?? '').not.toMatch(/envío/i);
  });

  it('pide envío sin dirección y no hay un envío anterior: se la pide, y el pedido sigue para retirar hasta que la pase', async () => {
    const { s, db } = nadina();
    const c = enLaCharla('Me lo podés mandar?', CONFIRMADO);
    await s.ejecutarHerramienta(pedirNadina({ direccion: '' }), '280628935303233', 'pedidos', c);
    expect(ediciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('¿A qué dirección te lo llevamos?');
  });

  it('pide envío sin dirección y tiene un envío anterior: va a esa dirección', async () => {
    const { s, db } = nadina({ cliente: { existe: true, nombre: 'Nadina', ultimoEnvio: { direccion: 'St Thomas Oeste lote 509' } } });
    const c = enLaCharla('Me lo podés mandar?', CONFIRMADO);
    await s.ejecutarHerramienta(pedirNadina({ direccion: '' }), '280628935303233', 'pedidos', c);
    expect(ediciones(db)[0][1].p_campos).toEqual({ canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509' });
    expect(c.fija.texto).toBe('Listo, anotado en el pedido PICKUP-85E43F341D9E. Va con envío a St Thomas Oeste lote 509.');
  });

  it('si no llega al mínimo del envío, sigue para retirar y se lo dice en una línea', async () => {
    const { s, db } = nadina({ pedido: { ...PEDIDO_NADINA, total: 57000 } });
    const c = enLaCharla('Mandámelo a St Thomas oeste lote 509', CONFIRMADO);
    await s.ejecutarHerramienta(pedirNadina(), '280628935303233', 'pedidos', c);
    expect(ediciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('El envío es para pedidos desde $70.000: el pedido PICKUP-85E43F341D9E queda para retirar en la sucursal Saint Thomas.');
  });

  it('envío → retiro solo si ella lo pide: el «pickup» del modelo por costumbre no le saca el envío', async () => {
    const conEnvio = { ...PEDIDO_NADINA, canal: 'domicilio', destino_direccion: 'St Thomas Oeste lote 509' };
    const sinPedirlo = nadina({ pedido: conEnvio });
    await sinPedirlo.s.ejecutarHerramienta(pedirNadina({ tipo: 'pickup', direccion: '', notas: 'Tocar timbre' }), '280628935303233', 'pedidos', enLaCharla('Tocá timbre porfa', CONFIRMADO));
    expect(ediciones(sinPedirlo.db)[0][1].p_campos).not.toHaveProperty('canal');
    const pidiendolo = nadina({ pedido: conEnvio });
    const c = enLaCharla('Mejor lo paso a buscar yo', CONFIRMADO);
    await pidiendolo.s.ejecutarHerramienta(pedirNadina({ tipo: 'pickup', direccion: '' }), '280628935303233', 'pedidos', c);
    expect(ediciones(pidiendolo.db)[0][1].p_campos).toEqual({ canal: 'pickup' });
    expect(c.fija.texto).toBe('Listo, anotado en el pedido PICKUP-85E43F341D9E. Lo retirás en la sucursal Saint Thomas.');
  });

  it('la base cambia el canal (editar_pedido) y el código ya no deja la nota «OJO: cambiá a mano»', () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-pedido-retiro-envio.sql'), 'utf8');
    expect(sql).toContain("canal = case when v_despues_c ? 'canal' then (v_despues_c->>'canal')::canal_venta else canal end");
    expect(sql).toContain('Para pasarlo a envío falta la dirección');
    expect(fuente).not.toMatch(/OJO: cambiá a mano/);
    expect(fuente).not.toMatch(/\(era para retirar\)`/);
  });
});

describe('pideRetirar: envío → retiro solo si ella lo pide', () => {
  it('lo que es pedir retirarlo', () => {
    for (const t of ['Mejor lo paso a buscar yo', 'Lo retiro a las 6', 'retiramos nosotros', 'Voy al local', 'lo busco a la tarde', 'Paso por el local']) expect([t, pideRetirar(t)]).toEqual([t, true]);
  });
  it('lo que no', () => {
    for (const t of ['Tocá timbre porfa', 'Sumame hielo', 'No lo puedo retirar, mandámelo', 'Es con envío como el msj anterior', 'Gracias!']) expect([t, pideRetirar(t)]).toEqual([t, false]);
  });
});

// ============================================================
// CANDADO · EL NOMBRE DEL CLIENTE, SIEMPRE (Leandro, 13/12/2026: «con respecto al tema de las picadas…
// necesito que les aparezca el nombre del cliente y además el número de teléfono, porque si no se
// nos complica mucho al momento de tomar y de entregar los pedidos»). Ya lo había pedido el
// 12/10/2026 («siempre que piden picadas o pedidos a retirar por el local necesitamos el nombre de
// quien retira») y se perdió el 3/12 con los cuatro pasos: «el nombre lo completa el sistema», y
// cuando el sistema no tenía ninguno anotaba el TELÉFONO como nombre. 6 de las últimas 10 picadas le
// llegaron a fiambrería como «Retira: 11 5782-0991» (PICKUP-6552BF342041, 12/12; PICKUP-33224D76C541,
// 11/12…), y el cliente quedaba en el sistema con ese «nombre».
// Ahora: un teléfono no es un nombre; si no se sabe, el resumen termina en «¿A nombre de quién lo
// anoto?» (la misma única pregunta, en vez de «¿Lo confirmo?») y lo que contesta confirma el pedido.
// ============================================================
describe('CANDADO · el nombre del cliente, siempre (Leandro, 13/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  const TEL = '265935902498998';
  const SIN_NOMBRE = { existe: true, clienteId: 'cli-1', nombre: '11 5782-0991' };
  const RESUMEN_SIN_NOMBRE = '• Picada ODB XL (pican 6 personas) — 1 × $79.500 c/u = $79.500\nTotal: $79.500\nRetiro en la sucursal Saint Thomas.\n¿A nombre de quién lo anoto?';
  const COT_SIN_NOMBRE = { id: 'cot-sin-nombre', items: [XL], total: 79500, tipo: 'pickup', direccion: null, nombre: null, notas: null, entrega_fecha: null, entrega_franja: null, resumen: RESUMEN_SIN_NOMBRE, creada_en: hace(1), pedido_id: null, confirmada_en: null, vence_en: new Date(Date.now() + 30 * 60_000).toISOString() };
  const HILO = [{ role: 'user', content: 'Hola, quiero una picada XL para retirar hoy a las 20:30' }, { role: 'assistant', content: RESUMEN_SIN_NOMBRE }];
  const pedirPicada = (extra: any = {}) => tu('p', 'preparar_pedido', { tipo: 'pickup', nombre: '', direccion: '', items: [{ sku: 'PIC-XL', cantidad: 1 }], notas: '', entrega_fecha: '', entrega_franja: '', ya_confirmo: false, ...extra });
  /** El bot de las pruebas, con un cliente del que no se sabe el nombre (su ficha y su WhatsApp son el teléfono). */
  const sinNombre = (o: any = {}) => {
    const b = botConBase({ renglones: [XL], codigo: 'PICKUP-6552BF342041', ...o });
    b.s.identificarCliente = jest.fn(async () => SIN_NOMBRE);
    b.s.nombreDeContacto = jest.fn(async () => '11 5782-0991');
    return b;
  };

  it('un teléfono no es un nombre, se escriba como se escriba; un nombre con número de lote o de evento sí', () => {
    for (const t of ['11 5782-0991', '5491157820991', '+54 9 11 5782-0991', '1158047504', '', '   ', 'Cliente sin identificar', null, undefined]) expect(esNombreDePersona(t as any)).toBe(false);
    for (const n of ['Marcela', 'Juan Pérez', 'Nadina St Oeste 509', 'St Thomas 684/685', 'Micaela Evento 02/2019', 'Fabiana Degustación Lista St Este 72', 'Li']) expect(esNombreDePersona(n)).toBe(true);
  });

  it('de cada fuente, solo lo que es un nombre: la ficha o el WhatsApp con el teléfono no completan nada', () => {
    expect(entregaPorDefecto({ tipo: 'pickup', nombre: '', nombreFicha: '11 5782-0991', nombreWhatsapp: '11 5782-0991' }).nombre).toBe('');
    expect(entregaPorDefecto({ tipo: 'pickup', nombre: '', nombreFicha: '11 5782-0991', nombreWhatsapp: 'Marce' }).nombre).toBe('Marce');
    expect(entregaPorDefecto({ tipo: 'pickup', nombre: 'Marcela', nombreFicha: '11 5782-0991' }).nombre).toBe('Marcela');
    expect(entregaPorDefecto({ tipo: 'pickup', nombre: '', nombreFicha: 'St Thomas 684/685' }).nombre).toBe('St Thomas 684/685');
    // el de WhatsApp con un teléfono adentro sigue sin servir, como antes
    expect(entregaPorDefecto({ tipo: 'pickup', nombreWhatsapp: 'Cliente 1155554444' }).nombre).toBe('');
  });

  it('la última línea del resumen es UNA pregunta: «¿Lo confirmo?» o lo que falta saber', () => {
    expect(ultimaLineaDelResumen({})).toBe('¿Lo confirmo?');
    expect(ultimaLineaDelResumen({ sinNombre: true })).toBe('¿A nombre de quién lo anoto?');
    expect(PREGUNTA_EL_NOMBRE).toBe('¿A nombre de quién lo anoto?');
    expect(ultimaLineaDelResumen({ sinEntrega: true })).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?');
    expect(ultimaLineaDelResumen({ sinEntrega: true, sinNombre: true })).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos, y a nombre de quién lo anoto?');
    expect(ultimaLineaDelResumen({ sinEntrega: true, sinNombre: true, sugerida: 'Lote 509.' })).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos a Lote 509, y a nombre de quién lo anoto?');
    for (const p of [{}, { sinNombre: true }, { sinEntrega: true }, { sinEntrega: true, sinNombre: true }]) expect((ultimaLineaDelResumen(p).match(/\?/g) ?? []).length).toBe(1);
  });

  it('la picada del 12/12: sin nombre, el resumen NO dice «Retira 11 5782-0991»: termina preguntando a nombre de quién', async () => {
    const { s, inserts } = armar([XL], SIN_NOMBRE, '11 5782-0991');
    const out = await s.prepararPedido(TEL, 'pedidos', { tipo: 'pickup', nombre: '', direccion: '', items: [{ sku: 'PIC-XL', cantidad: 1 }] });
    expect(out.resumen).toBe(RESUMEN_SIN_NOMBRE);
    expect(out.resumen).not.toMatch(/Retira |5782|¿Lo confirmo\?/);
    expect(inserts[0]).toMatchObject({ tipo: 'pickup', nombre: null });
    expect(out.faltaElNombre).toBe(true);
  });

  it('si el modelo pasa el teléfono como nombre, tampoco vale', async () => {
    const { s, inserts } = armar([XL], SIN_NOMBRE, '11 5782-0991');
    const out = await s.prepararPedido(TEL, 'pedidos', { tipo: 'pickup', nombre: '11 5782-0991', direccion: '', items: [{ sku: 'PIC-XL', cantidad: 1 }] });
    expect(out.resumen.split('\n').pop()).toBe('¿A nombre de quién lo anoto?');
    expect(inserts[0].nombre).toBeNull();
  });

  it('con el nombre a la vista (el que dijo, su ficha o su WhatsApp) no se pregunta nada: «¿Lo confirmo?», como siempre', async () => {
    for (const [cliente, wa, nombre, queda] of [
      [SIN_NOMBRE, '11 5782-0991', 'Marcela', 'Marcela'],
      [{ existe: true, nombre: 'María Elina' }, '11 2188-3945', '', 'María Elina'],
      [SIN_NOMBRE, 'Marce', '', 'Marce'],
    ] as const) {
      const { s, inserts } = armar([XL], cliente, wa);
      const out = await s.prepararPedido(TEL, 'pedidos', { tipo: 'pickup', nombre, direccion: '', items: [{ sku: 'PIC-XL', cantidad: 1 }] });
      expect(out.resumen).toMatch(new RegExp(`^Retiro en la sucursal Saint Thomas\\. Retira ${queda}\\.$`, 'm'));
      expect(out.resumen.split('\n').pop()).toBe('¿Lo confirmo?');
      expect(out.faltaElNombre).toBeUndefined();
      expect(inserts[0].nombre).toBe(queda);
    }
  });

  it('sin decir retiro o envío y sin nombre: las dos cosas en UNA pregunta', async () => {
    const { s, inserts } = armar([r('Milanesa Pane de Peceto x 1 kg', 2, 42200)], SIN_NOMBRE, '11 5782-0991');
    const out = await s.prepararPedido(TEL, 'pedidos', { tipo: '', nombre: '', direccion: '', items: [{ sku: 'x', cantidad: 2 }] });
    expect(out.resumen.split('\n').pop()).toBe('¿Lo retirás en la sucursal Saint Thomas o te lo enviamos, y a nombre de quién lo anoto?');
    expect(inserts[0]).toMatchObject({ tipo: null, nombre: null });
    expect(out).toMatchObject({ faltaLaEntrega: true, faltaElNombre: true });
  });

  it('contesta «Marcela» (o «A nombre de Marcela»): queda confirmado con el nombre, sin otro «¿Lo confirmo?»', async () => {
    for (const texto of ['Marcela', 'A nombre de Marcela', 'Marcela, gracias']) {
      const { s, db } = sinNombre({ anterior: COT_SIN_NOMBRE });
      const c = enLaCharla(texto, HILO);
      await s.ejecutarHerramienta(pedirPicada({ nombre: 'Marcela' }), TEL, 'pedidos', c);
      expect(confirmaciones(db)).toHaveLength(1);
      expect(confirmaciones(db)[0][1]).toMatchObject({ p_id: 'cot-nueva', p_modo: 'cambio' });
      expect(db.escrituras.find((e: any) => e.tabla === 'bot_cotizaciones' && e.op === 'insert').fila).toMatchObject({ tipo: 'pickup', nombre: 'Marcela' });
      expect(c.fija.texto).toBe('Listo, pedido PICKUP-6552BF342041 confirmado. A nombre de Marcela.');
      expect(RE_PEDIDO_CONFIRMADO.test(c.fija.texto)).toBe(true);
    }
  });

  it('un «Sí» pelado a un pedido sin nombre no arma el ticket: se le pregunta a nombre de quién, en una línea', async () => {
    for (const texto of ['Si', 'Dale', 'Ok, gracias', 'Confirmo']) {
      const { s, db } = sinNombre({ vigente: COT_SIN_NOMBRE });
      const c = enLaCharla(texto, HILO);
      await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), TEL, 'pedidos', c);
      expect(confirmaciones(db)).toHaveLength(0);
      expect(c.fija.texto).toBe('¿A nombre de quién lo anoto?');
    }
  });

  it('y después de esa pregunta suelta, el nombre lo confirma igual (el resumen es el de antes, con su total)', async () => {
    const hilo = [...HILO, { role: 'user', content: 'Si' }, { role: 'assistant', content: '¿A nombre de quién lo anoto?' }];
    expect(noContestaAlResumen(hilo.filter((m) => m.role === 'assistant').map((m) => m.content), 79500)).toBe('');
    const { s, db } = sinNombre({ anterior: COT_SIN_NOMBRE });
    const c = enLaCharla('Marcela Gómez', hilo);
    await s.ejecutarHerramienta(pedirPicada({ nombre: 'Marcela Gómez' }), TEL, 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(1);
    expect(c.fija.texto).toBe('Listo, pedido PICKUP-6552BF342041 confirmado. A nombre de Marcela Gómez.');
    // lo mismo con la pregunta suelta de retiro o envío (12/12): no es «otro pedido»
    expect(noContestaAlResumen([RESUMEN_SIN_NOMBRE.replace('¿A nombre de quién lo anoto?', '¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?'), '¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?'], 79500)).toBe('');
  });

  it('«Sí, a nombre de Marcela» no recibe la pregunta: va al modelo para preparar_pedido con ese nombre', async () => {
    const { s, db } = sinNombre({ vigente: COT_SIN_NOMBRE });
    const c = enLaCharla('Sí, a nombre de Marcela', HILO);
    const out: any = await s.ejecutarHerramienta(tu('c', 'crear_pedido', { nota: '', respuesta: '' }), TEL, 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBeUndefined();
    expect(String(out?.content)).toMatch(/preparar_pedido con ese nombre y ya_confirmo true/);
    // y con preparar_pedido queda confirmado
    const otra = sinNombre({ anterior: COT_SIN_NOMBRE });
    const c2 = enLaCharla('Sí, a nombre de Marcela', HILO);
    await otra.s.ejecutarHerramienta(pedirPicada({ nombre: 'Marcela', ya_confirmo: true }), TEL, 'pedidos', c2);
    expect(confirmaciones(otra.db)).toHaveLength(1);
    expect(c2.fija.texto).toBe('Listo, pedido PICKUP-6552BF342041 confirmado. A nombre de Marcela.');
  });

  it('a la pregunta doble contesta solo «Lo retiro»: no se confirma sin el nombre; va lo que cambió y se lo pregunta', async () => {
    const DOBLE = { ...COT_SIN_NOMBRE, tipo: null, resumen: RESUMEN_SIN_NOMBRE.replace('Retiro en la sucursal Saint Thomas.\n¿A nombre de quién lo anoto?', '¿Lo retirás en la sucursal Saint Thomas o te lo enviamos, y a nombre de quién lo anoto?') };
    const hilo = [HILO[0], { role: 'assistant', content: DOBLE.resumen }];
    const { s, db } = sinNombre({ anterior: DOBLE });
    const c = enLaCharla('Lo retiro', hilo);
    await s.ejecutarHerramienta(pedirPicada(), TEL, 'pedidos', c);
    expect(confirmaciones(db)).toHaveLength(0);
    expect(c.fija.texto).toBe('Retiro en la sucursal Saint Thomas.\nTotal: $79.500\n¿A nombre de quién lo anoto?');
    // con las dos cosas («Lo retiro, soy Marcela») queda confirmado
    const otra = sinNombre({ anterior: DOBLE });
    const c2 = enLaCharla('Lo retiro, soy Marcela', hilo);
    await otra.s.ejecutarHerramienta(pedirPicada({ nombre: 'Marcela' }), TEL, 'pedidos', c2);
    expect(confirmaciones(otra.db)).toHaveLength(1);
    expect(c2.fija.texto).toBe('Listo, pedido PICKUP-6552BF342041 confirmado. Retiro en la sucursal Saint Thomas. A nombre de Marcela.');
  });

  it('el nombre queda en la ficha del cliente que tenía el teléfono por nombre; una ficha con nombre no se toca', async () => {
    const conFicha = (nombreFicha: string | null) => sinNombre({ anterior: COT_SIN_NOMBRE, tablas: {
      pedidos: { select: { data: { cliente_id: 'cli-1', cliente: { nombre: nombreFicha } } } },
      clientes: { update: { data: null, error: null } },
    } });
    for (const [ficha, seAnota] of [['11 5782-0991', true], [null, true], ['Cliente sin identificar', true], ['St Thomas 684/685', false], ['Carolina Erculiani', false]] as const) {
      const { s, db } = conFicha(ficha);
      await s.ejecutarHerramienta(pedirPicada({ nombre: 'Marcela' }), TEL, 'pedidos', enLaCharla('Marcela', HILO));
      expect(confirmaciones(db)).toHaveLength(1);
      const cambios = db.escrituras.filter((e: any) => e.tabla === 'clientes' && e.op === 'update');
      expect(cambios.map((e: any) => e.fila)).toEqual(seAnota ? [{ nombre: 'Marcela' }] : []);
    }
  });

  it('el prompt y la herramienta lo dicen: el nombre no lo pregunta el modelo, lo pregunta el resumen, y un teléfono no es un nombre', () => {
    expect(SYSTEM_PEDIDOS).toContain('Un teléfono nunca es un nombre. Si el sistema tampoco lo sabe, el resumen se lo pregunta («¿A nombre de quién lo anoto?»');
    expect(SYSTEM_PEDIDOS).toContain('lo que conteste confirma el pedido: preparar_pedido con ese nombre y ya_confirmo true');
    const src = readFileSync(join(__dirname, 'agente-bot.ts'), 'utf8');
    expect(src).toContain('Nunca un teléfono, y nunca lo preguntes vos.');
    expect(src).toContain('o si contestó lo que el resumen le preguntaba (retiro o envío, la dirección, a nombre de quién)');
  });

  it('el freno del nombre está en un solo lugar, el camino del «sí»: el comprobante, el dato y el cambio tienen su propio control', () => {
    const crear = fuente.slice(fuente.indexOf('  async crearPedido('), fuente.indexOf('private async cierreDelPedido('));
    const bloque = crear.slice(crear.indexOf('if (!porComprobante && !porDato && !porCambio) {'), crear.indexOf('// EL BUCLE DEL "¿LO CONFIRMO?"'));
    expect(bloque).toContain('throw new BadRequestException(FALTA_EL_NOMBRE)');
    expect(crear.split('FALTA_EL_NOMBRE').length - 1).toBe(1);
  });

  it('el alias pedido en el mismo turno va dentro del resumen, antes de la pregunta del nombre (como antes de «¿Lo confirmo?»)', () => {
    const { conDatosDePago } = require('./pago-confirma');
    expect(conDatosDePago('• Picada — 1 × $79.500 c/u = $79.500\nTotal: $79.500\nRetiro en la sucursal Saint Thomas.\n¿A nombre de quién lo anoto?', 'Alias: odb.premium'))
      .toBe('• Picada — 1 × $79.500 c/u = $79.500\nTotal: $79.500\nRetiro en la sucursal Saint Thomas.\nAlias: odb.premium\n¿A nombre de quién lo anoto?');
  });
});

describe('CANDADO · un pedido que cambia no se duplica (29/12/2026)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-29T00:54:00-03:00'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'] }); });
  afterEach(() => { jest.useRealTimers(); });
  const LLEVA = [['SAVORA', 2], ['BRIE', 1], ['ARROZ', 1], ['CREMA', 1], ['ATUN', 1]] as [string, number][];
  function ayelen(o: { pedido?: any; confirmo?: string; ultimo?: any } = {}) {
    const cot = { id: 'cot-1', pedido_id: 'ped-1', confirmada_en: o.confirmo ?? '2026-12-28T22:45:50-03:00', creada_en: o.confirmo ?? '2026-12-28T22:45:50-03:00', otro_pedido: false };
    const db = dbPorOperacion({
      bot_cotizaciones: { select: (q: Consulta) => ({ data: q.filtros.some((f) => f[0] === 'not') ? cot : (o.ultimo ?? cot) }) },
      pedidos: { select: { data: { id: 'ped-1', qr_retiro: 'DOM-EADFE5563C6C', estado: 'recibido', canal: 'domicilio', destino_direccion: 'Lote 263', entrega_fecha: null, entrega_franja: null, notas: null, total: 179360, ...(o.pedido ?? {}) } } },
      pedidos_items: { select: { data: LLEVA.map(([sku, cantidad]) => ({ producto_id: `p-${sku}`, cantidad, productos: { sku, nombre: sku } })) } },
      productos: { select: { data: [{ id: 'p-HIELO', sku: 'HIELO' }] } },
    });
    db.rpc.mockImplementation(async (n: string, a: any) => (n === 'editar_pedido' ? { data: { cambios: 1, productos: a.p_renglones.map((x: any) => ({ nombre: x.producto_id, antes: x.antes, despues: x.cantidad })), totalAntes: 1, total: 2, estado: 'recibido', asignadoA: 'luka' }, error: null } : { data: null, error: null }));
    const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
    s.identificarCliente = jest.fn(async () => ({ existe: true }));
    return { s, db, ediciones: () => db.rpc.mock.calls.filter((c: any[]) => c[0] === 'editar_pedido').map((c: any[]) => c[1]) };
  }
  const pide = (items: [string, number][], extra: any = {}) => ({ tipo: '', items: items.map(([sku, cantidad]) => ({ sku, cantidad })), ...extra });
  const suma = [{ producto_id: 'p-SAVORA', antes: 2, cantidad: 3 }];

  it('confirmó 22:45 y a las 00:54 pide «Me agregas: Savora»: se suma a ESE pedido, sin sacar nada', async () => {
    const { s, db, ediciones } = ayelen();
    const r = await s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]]), 'Me agregas : \nSavora');
    expect(ediciones()).toHaveLength(1);
    expect(ediciones()[0]).toMatchObject({ p_pedido: 'ped-1', p_renglones: suma });
    expect(r.respuesta).toContain('DOM-EADFE5563C6C');
    // quien lo arma se entera
    expect(db.escrituras.some((e: any) => e.tabla === 'pedidos_mensajes')).toBe(true);
  });
  it('con la lista entera también', async () => {
    const { s, ediciones } = ayelen();
    await s.anotarEnElConfirmado('255', 'pedidos', pide(LLEVA.map(([k, c]) => [k, k === 'SAVORA' ? 3 : c])), 'Sumale una savora');
    expect(ediciones()[0].p_renglones).toEqual(suma);
  });
  it('quedó un resumen sin confirmar en el medio y dice «Agrégalo al pedido anterior»: va al pedido', async () => {
    const { s, ediciones } = ayelen({ ultimo: { id: 'cot-2', pedido_id: null, creada_en: '2026-12-29T00:54:00-03:00', otro_pedido: false } });
    await s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]]), 'Agrégalo al pedido anterior');
    expect(ediciones()[0].p_renglones).toEqual(suma);
  });
  it('un pedido nuevo y aparte NO se une: ni marcado, ni mientras lo está armando, ni si no comparte nada', async () => {
    const a = ayelen();
    expect(await a.s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]], { otro_pedido: true }), 'Sumame otro pedido con savora')).toBeNull();
    const b = ayelen({ ultimo: { id: 'cot-2', pedido_id: null, creada_en: '2026-12-29T00:50:00-03:00', otro_pedido: true } });
    expect(await b.s.anotarEnElConfirmado('255', 'pedidos', pide(LLEVA), 'agregale hielo a este pedido')).toBeNull();
    const c = ayelen();
    expect(await c.s.anotarEnElConfirmado('255', 'pedidos', pide([['HIELO', 2]]), 'Quiero 2 hielos')).toBeNull();
    for (const x of [a, b, c]) expect(x.ediciones()).toHaveLength(0);
  });
  it('pasadas las 6 h: vale si sigue abierto; no si ya salió, ni a los 3 días, ni con el día pasado', async () => {
    const viejo = '2026-12-27T10:00:00-03:00';
    const abierto = ayelen({ confirmo: viejo });
    await abierto.s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]]), 'Agregame una savora');
    expect(abierto.ediciones()).toHaveLength(1);
    const paraEl31 = ayelen({ confirmo: '2026-12-20T10:00:00-03:00', pedido: { entrega_fecha: '2026-12-31' } });
    await paraEl31.s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]]), 'Agregame una savora');
    expect(paraEl31.ediciones()).toHaveLength(1);
    for (const o of [{ confirmo: viejo, pedido: { estado: 'en_camino' } }, { confirmo: '2026-12-20T10:00:00-03:00' }, { confirmo: viejo, pedido: { entrega_fecha: '2026-12-28' } }]) {
      const x = ayelen(o);
      expect(await x.s.anotarEnElConfirmado('255', 'pedidos', pide([['SAVORA', 1]]), 'Agregame una savora')).toBeNull();
      expect(x.ediciones()).toHaveLength(0);
    }
  });
  it('sumar no es cambiar', () => {
    expect(soloSuma('Me agregás hielo?')).toBe(true);
    expect(soloSuma('sumá 2 cocas')).toBe(true);
    expect(soloSuma('agregá hielo y sacá la coca')).toBe(false);
    expect(soloSuma('quiero hielo')).toBe(false);
  });
});
