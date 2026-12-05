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
import { cambiosDeProductos, confirmadoConAgregado, empiezaConSi, entregaPorDefecto, lineaNoTengo, noEsUnSi, renglonNoTengo, repiteLaConfirmacion, respuestaPedidoConfirmado, sinElCuando } from './proceso-pedido';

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
function botConBase(o: { anterior?: any; vigente?: any; renglones?: any[]; codigo?: string } = {}) {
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
