import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import {
  MINUTOS_PARA_AVISAR, motivoProbable, pareceQueConfirma, renglonesDelResumen, resultadoDeCargarParaLaCaja, sumarDicho,
} from './confirmo-sin-pedido';

// «CONFIRMÓ Y NO ENTRÓ» SUENA EN LA CAJA (Leandro, 28/11/2026: «pasa muchas veces que se
// genera un bug que no manda el pedido al sistema, queda inconcluso» → «Sí, seguí»).
// Del 14 al 28/11, 15 clientes que querían comprar no tuvieron pedido y el aviso de «pedido
// sin cargar» no saltó nunca. Los casos de las pruebas son los reales.

process.env.ANTHROPIC_API_KEY ??= 'test';

describe('¿el cliente dice que sí o habla de pagar?', () => {
  it.each([
    'Ya aquí he confirmado el pedido.', // Fabiana, lote 112, 26/11 (charla en pausa)
    'Si confirmado pásame alias', // Lorena, Country Mi Refugio, 21/11
    'En 5 te transfiero',
    'Genial ya te paso comprobante',
    'Si mandalo',
    'Confirmo', // Alexandra, 28/11
    'Dale, perfecto, pasame alias y transfiero, y lo paso a retirar',
    'Sí',
    'Siii dale',
    'Hola, sí',
    'Perfecto',
    '👍',
    'Ya te transferí',
    'Lo quiero',
  ])('«%s» → sí', (t) => expect(pareceQueConfirma(t)).toBe(true));

  it.each([
    'No, gracias',
    '¿Tienen Coca Cola de 2 litros?',
    'Dame un ratito que lo charlo con mis compañeros y te confirmo',
    'Ya te confirmo en cuanto me respondan si lo pagan acá',
    'Hola buenísimo en un rato te confirmo el día',
    'No lo quiero más',
    'Cancelalo por favor',
    'Todavía no, lo pienso',
    '',
  ])('«%s» → no', (t) => expect(pareceQueConfirma(t)).toBe(false));
});

describe('lo que ve la caja', () => {
  it('lo que dijo el cliente se suma si escribe más de una vez', () => {
    expect(sumarDicho(null, 'Si confirmado pásame alias')).toBe('Si confirmado pásame alias');
    expect(sumarDicho('Si confirmado pásame alias', 'En 5 te transfiero')).toBe('Si confirmado pásame alias · En 5 te transfiero');
    expect(sumarDicho('Confirmo', 'Confirmo')).toBe('Confirmo');
  });

  it('el resumen, renglón por renglón (sin lo que no alcanzaba)', () => {
    expect(renglonesDelResumen([
      { sku: 'L3652', nombre: 'Combo Picada Box', cantidad: 2, alcanzaElStock: true },
      { sku: 'L9', nombre: 'Gin Bombay 750cc', cantidad: 3, alcanzaElStock: false },
    ])).toEqual(['2 × Combo Picada Box']);
    expect(renglonesDelResumen(null)).toEqual([]);
  });

  it('el posible motivo: pausa, resumen vencido, o el «sí» que no se tomó', () => {
    expect(motivoProbable({ botActivo: false })).toMatch(/en pausa/);
    expect(motivoProbable({ botActivo: true, venceEn: '2026-11-26T13:08:00Z', dichoEn: '2026-11-26T15:00:00Z' })).toMatch(/había vencido/);
    expect(motivoProbable({ botActivo: true, venceEn: '2026-11-26T13:08:00Z', dichoEn: '2026-11-26T12:50:00Z' })).toMatch(/no tomó lo que escribió/);
  });

  it('cómo terminó «Cargar el pedido», dicho para la caja', () => {
    expect(resultadoDeCargarParaLaCaja({ codigo: 'PICKUP-ABC', nombre: 'Fabiana', enviado: true }))
      .toEqual({ ok: true, texto: 'Pedido PICKUP-ABC cargado. A Fabiana le llegó la confirmación.' });
    expect(resultadoDeCargarParaLaCaja({ codigo: 'PICKUP-ABC', nombre: 'Fabiana', enviado: false }).texto).toMatch(/no le salió la confirmación/);
    expect(resultadoDeCargarParaLaCaja({ nombre: 'Lorena', error: 'El precio cambio: volver a cotizar' })).toMatchObject({ ok: false, texto: expect.stringMatching(/Cambió el precio/) });
    expect(resultadoDeCargarParaLaCaja({ nombre: 'Lorena', error: 'Faltan datos de entrega' }).texto).toMatch(/falta la dirección/);
  });

  it('la ventana suena con la alarma de los pedidos y está montada para la caja', () => {
    const ADMIN = join(__dirname, '../../../admin/app');
    const ventana = readFileSync(join(ADMIN, 'ui/AvisoPedidoSinCargar.tsx'), 'utf8');
    expect(ventana).toContain('useAlarmaHastaQueSeAtienda(');
    expect(ventana).toContain("enviar('cargar', p)");
    expect(ventana).toContain('Cargar el pedido');
    const layout = readFileSync(join(ADMIN, 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/CONTESTAN_PREGUNTAS\.includes\(r\)\) && <AvisoPedidoSinCargar/);
    const puente = readFileSync(join(ADMIN, 'api/pedidos-sin-cargar/route.ts'), 'utf8');
    expect(puente).toContain('/bot/pedidos-sin-cargar/${id}/cargar');
  });
});

// ---- el servicio, con una base falsa (mismo arnés que consultas-caja.spec.ts) ----

type Escritura = { tabla: string; op: string; fila: any; filtros: any[] };
type Ctx = { filtros: any[]; fila?: any };
function baseFalsa(config: Record<string, (op: string, ctx: Ctx) => any> = {}) {
  const escrituras: Escritura[] = [];
  const db: any = {
    escrituras,
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from(tabla: string) {
      let op = 'select';
      const ctx: Ctx = { filtros: [] };
      const res = () => config[tabla]?.(op, ctx) ?? { data: null, error: null };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res();
          if (k === 'select') return () => b;
          if (['insert', 'update', 'upsert', 'delete'].includes(String(k))) {
            return (fila: any) => { op = String(k); ctx.fila = fila; escrituras.push({ tabla, op, fila, filtros: ctx.filtros }); return b; };
          }
          return (...args: any[]) => { ctx.filtros.push([String(k), ...args]); return b; };
        },
      });
      return b;
    },
  };
  return db;
}
const filtro = (ctx: { filtros: any[] }, k: string, col: string) => ctx.filtros.find(([kk, c]) => kk === k && c === col);
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const TEL = '262598712475750';
const RESUMEN = {
  id: 'cot-fabiana', telefono: TEL, linea: 'pedidos', creada_en: hace(40), vence_en: hace(10), pedido_id: null, confirmada_en: null,
  total: 472180, tipo: 'domicilio', nombre: 'Fabiana', direccion: 'Lote 112, Canning Este', notas: 'Paga con tarjeta',
  items: [{ sku: 'L1', nombre: 'Agua Mineral Sin Gas Glaciar x2Lt', cantidad: 30, alcanzaElStock: true }, { sku: 'L2', nombre: 'Coca Cola Zero x1.75L', cantidad: 8, alcanzaElStock: true }],
};

function servicio(db: any) {
  const s: any = new BotService(db, { sucursalPickup: jest.fn(async () => ({ id: 'suc-st' })), obtener: jest.fn() } as any, {} as any, {} as any, {} as any);
  s.lineas = { config: jest.fn(async () => ({ bot_activo: true })), principal: jest.fn(async () => 'pedidos'), etiqueta: jest.fn(async () => 'Línea pedidos') };
  s.enviarConTarjeta = jest.fn(async () => ({ enviado: true }));
  s.respondeRegistrar = jest.fn(async () => null);
  s.nombreDeContacto = jest.fn(async () => 'Fabiana');
  s.identificarCliente = jest.fn(async () => ({ clienteId: null }));
  s.bloqueadosEnResponde = jest.fn(async () => null);
  s.renglonDeLinea = jest.fn(async () => 'Línea de pedidos');
  return s;
}

describe('el «sí» queda anotado', () => {
  it('con un resumen sin pedido de las últimas 3 h: una fila que suena a los 5 minutos', async () => {
    const db = baseFalsa({ bot_cotizaciones: () => ({ data: RESUMEN, error: null }), bot_pedidos_sin_cargar: () => ({ data: null, error: null }) });
    const s = servicio(db);
    const antes = Date.now();
    await s.anotarSiConfirmaSinPedido('pedidos', TEL, 'Ya aquí he confirmado el pedido.');
    const alta = db.escrituras.find((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.op === 'insert');
    expect(alta.fila).toMatchObject({ linea: 'pedidos', telefono: TEL, cotizacion_id: 'cot-fabiana', dicho: 'Ya aquí he confirmado el pedido.' });
    const espera = Date.parse(alta.fila.avisar_desde) - antes;
    expect(espera).toBeGreaterThanOrEqual(MINUTOS_PARA_AVISAR * 60_000 - 1000);
    expect(espera).toBeLessThanOrEqual(MINUTOS_PARA_AVISAR * 60_000 + 5000);
  });

  it('si ya había una abierta, se le suma lo que dijo (una por charla)', async () => {
    const db = baseFalsa({
      bot_cotizaciones: () => ({ data: RESUMEN, error: null }),
      bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: { id: 'f1', dicho: 'Si confirmado pásame alias' }, error: null } : { data: null, error: null }),
    });
    const s = servicio(db);
    await s.anotarSiConfirmaSinPedido('pedidos', TEL, 'En 5 te transfiero');
    const cambio = db.escrituras.find((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.op === 'update');
    expect(cambio.fila).toEqual({ cotizacion_id: 'cot-fabiana', dicho: 'Si confirmado pásame alias · En 5 te transfiero' });
    expect(db.escrituras.some((e: Escritura) => e.op === 'insert')).toBe(false);
  });

  it('sin resumen, con el resumen ya cargado o de hace más de 3 h, o si no dice que sí: nada', async () => {
    for (const [cot, texto] of [
      [null, 'Confirmo'],
      [{ ...RESUMEN, pedido_id: 'p1', confirmada_en: hace(1) }, 'Confirmo'],
      [{ ...RESUMEN, creada_en: hace(4 * 60) }, 'Confirmo'],
      [RESUMEN, '¿Tienen hielo?'],
    ] as const) {
      const db = baseFalsa({ bot_cotizaciones: () => ({ data: cot, error: null }) });
      const s = servicio(db);
      await s.anotarSiConfirmaSinPedido('pedidos', TEL, texto);
      expect(db.escrituras).toHaveLength(0);
    }
  });

  it('el banco de pruebas no le hace sonar nada a la caja', async () => {
    const db = baseFalsa({ bot_cotizaciones: () => ({ data: RESUMEN, error: null }) });
    const s = servicio(db);
    await s.anotarSiConfirmaSinPedido('pedidos', '5491100000001', 'Confirmo');
    expect(db.escrituras).toHaveLength(0);
  });

  it('se anota antes de las pausas y los silencios del turno (Fabiana confirmó con la charla en pausa)', () => {
    const fuente = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');
    const anota = fuente.indexOf('this.anotarSiConfirmaSinPedido(linea, telefono, texto)');
    expect(anota).toBeGreaterThan(0);
    expect(anota).toBeLessThan(fuente.indexOf('if (botApagadoGlobal || (conv && conv.bot_activo === false)) {'));
    expect(anota).toBeLessThan(fuente.indexOf("return callar('cierre de la charla')"));
  });
});

describe('la ventana de la caja', () => {
  const FILA = { id: 'f1', linea: 'pedidos', telefono: TEL, cotizacion_id: 'cot-fabiana', dicho: 'Ya aquí he confirmado el pedido.', creado_en: hace(7), avisar_desde: hace(2), resuelto_en: null, tomado_en: null };

  it('muestra lo que dijo, el resumen y por qué pudo no entrar', async () => {
    const db = baseFalsa({
      bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: [FILA], error: null } : { data: null, error: null }),
      bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: null, error: null } : { data: RESUMEN, error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: false, mensajes: [{ role: 'user', content: 'Ya aquí he confirmado el pedido.' }] }, error: null }),
    });
    const s = servicio(db);
    const r = await s.pedidosSinCargarParaLaCaja();
    expect(r.sucursalId).toBe('suc-st');
    expect(r.pedidos).toHaveLength(1);
    expect(r.pedidos[0]).toMatchObject({
      id: 'f1', nombre: 'Fabiana', dicho: 'Ya aquí he confirmado el pedido.', total: 472180,
      entrega: 'Envío a Lote 112, Canning Este', renglones: ['30 × Agua Mineral Sin Gas Glaciar x2Lt', '8 × Coca Cola Zero x1.75L'],
    });
    expect(r.pedidos[0].motivo).toMatch(/en pausa/);
  });

  it('si el pedido entró entretanto, se cierra sola y no suena', async () => {
    const db = baseFalsa({
      bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: [FILA], error: null } : { data: null, error: null }),
      bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: { pedido_id: 'ped-1' }, error: null } : { data: RESUMEN, error: null }),
    });
    const s = servicio(db);
    const r = await s.pedidosSinCargarParaLaCaja();
    expect(r.pedidos).toEqual([]);
    const cierre = db.escrituras.find((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.op === 'update');
    expect(cierre.fila).toMatchObject({ resultado: 'entró solo', pedido_id: 'ped-1' });
  });

  it('«Cargar el pedido»: lo toma, lo carga con el resumen aunque haya vencido y al cliente le llega la confirmación', async () => {
    let toma: any = null;
    const db = baseFalsa({
      bot_pedidos_sin_cargar: (op, ctx) => {
        if (op === 'select') return { data: FILA, error: null };
        if (op === 'update' && ctx.fila?.tomado_en) { toma = ctx; return { data: [{ id: 'f1' }], error: null }; }
        return { data: null, error: null };
      },
      bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: null, error: null } : { data: RESUMEN, error: null }),
      bot_conversaciones: () => ({ data: { mensajes: [] }, error: null }),
    });
    db.rpc = jest.fn(async () => ({ data: 'ped-nuevo', error: null }));
    const s = servicio(db);
    s.cierreDelPedido = jest.fn(async () => ({ ped: { qr_retiro: 'DOM-ABC123' }, respuesta: 'Pedido DOM-ABC123 confirmado. Total: $472.180.' }));
    const r = await s.cargarPedidoSinCargar('f1', 'jaqui');

    expect(r).toEqual({ ok: true, texto: 'Pedido DOM-ABC123 cargado. A Fabiana le llegó la confirmación.' });
    expect(filtro(toma, 'is', 'tomado_en')?.[2]).toBeNull();
    expect(filtro(toma, 'is', 'resuelto_en')?.[2]).toBeNull();
    // el resumen vencido se estira para la caja; la base controla todo lo demás
    expect(db.escrituras.some((e: Escritura) => e.tabla === 'bot_cotizaciones' && e.fila?.vence_en && Date.parse(e.fila.vence_en) > Date.now())).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith('confirmar_cotizacion_bot', { p_id: 'cot-fabiana', p_telefono: TEL, p_linea: 'pedidos', p_confirmacion: 'confirmo' });
    expect(s.cierreDelPedido).toHaveBeenCalledWith(RESUMEN, 'ped-nuevo', TEL, { porComprobante: false, ultimo: '' });
    expect(s.enviarConTarjeta).toHaveBeenCalledWith(`${TEL}@lid`, TEL, { respuesta: 'Pedido DOM-ABC123 confirmado. Total: $472.180.' }, 'pedidos');
    const resuelta = db.escrituras.find((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.fila?.resultado);
    expect(resuelta.fila).toMatchObject({ resultado: 'cargado desde la caja', resuelto_por: 'jaqui', pedido_id: 'ped-nuevo' });
    const hilo = db.escrituras.find((e: Escritura) => e.tabla === 'bot_conversaciones' && e.op === 'upsert');
    expect(hilo.fila.mensajes.at(-1)).toMatchObject({ role: 'assistant', de: 'caja' });
  });

  it('si cambió un precio, no se carga, queda abierto y la caja sabe qué hacer', async () => {
    const db = baseFalsa({
      bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: FILA, error: null } : { data: [{ id: 'f1' }], error: null }),
      bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: null, error: null } : { data: RESUMEN, error: null }),
    });
    db.rpc = jest.fn(async () => ({ data: null, error: { message: 'El precio cambio: volver a cotizar' } }));
    const s = servicio(db);
    s.cierreDelPedido = jest.fn();
    const r = await s.cargarPedidoSinCargar('f1', 'jaqui');
    expect(r.ok).toBe(false);
    expect(r.texto).toMatch(/Cambió el precio/);
    expect(s.cierreDelPedido).not.toHaveBeenCalled();
    expect(s.enviarConTarjeta).not.toHaveBeenCalled();
    // se suelta para poder cargarlo de otra forma o cerrarlo
    expect(db.escrituras.some((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.fila?.tomado_en === null)).toBe(true);
  });

  it('si otra caja ya lo tomó, no se carga otro', async () => {
    const db = baseFalsa({ bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: FILA, error: null } : { data: [], error: null }) });
    const s = servicio(db);
    expect(await s.cargarPedidoSinCargar('f1', 'u')).toEqual({ ok: false, texto: 'Ya lo resolvió otra persona.' });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('«No hace falta» lo cierra sin cargar nada', async () => {
    const db = baseFalsa({ bot_pedidos_sin_cargar: () => ({ data: [{ id: 'f1' }], error: null }) });
    const s = servicio(db);
    expect(await s.cerrarPedidoSinCargar('f1', 'jaqui')).toEqual({ ok: true, texto: 'Listo: se cerró sin cargar nada.' });
    expect(db.escrituras[0].fila).toMatchObject({ resultado: 'no hacía falta', resuelto_por: 'jaqui' });
  });
});
