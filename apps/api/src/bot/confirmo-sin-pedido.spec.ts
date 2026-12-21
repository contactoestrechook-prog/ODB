import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import {
  entregaParaLaCaja, esperaAlCliente, laBaseLoPuedeCargar, laLlevaUnaPersona, loQueFaltaDelCliente, loUltimoDeUnaPersona, loUltimoEsDelCliente,
  MINUTOS_PARA_AVISAR, motivoProbable, pareceQueConfirma, quienLoAtendia, renglonesDelResumen, resultadoDeCargarParaLaCaja, sumarDicho, ultimoDeLaCasa,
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

// ============================================================
// SI EL BOT ESPERA UN DATO DEL CLIENTE, NO SUENA (21/12/2026). Juan Pablo: «lo tomo pero no tiene
// direccion ni nada», «no me lo deja tomar porq le faltan esos datos», «y no para de sonarrr»;
// Leandro: «no para de sonar en el local porque falta la dirección, hay que silenciarlo». El caso
// real: 11 4189-7559, $307.600, contestó «Entrega / Te paso datos para la factura / Y te transfiero»;
// el bot le pidió la dirección y a nombre de quién; sonó de 14:19 a 14:25 y el pedido entró solo
// (DOM-B3EFC5D28B7C) cuando el cliente mandó los datos.
// ============================================================
describe('si el bot espera un dato del cliente, no suena', () => {
  it('lo que falta es lo mismo que frena el «sí» en el bot: retiro o envío, la dirección, el nombre', () => {
    expect(loQueFaltaDelCliente({ tipo: 'domicilio', nombre: null, direccion: null })).toBe('la dirección y a nombre de quién');
    expect(loQueFaltaDelCliente({ tipo: 'domicilio', nombre: 'Ezequiel Antoliche', direccion: 'Ezeiza' })).toBe('la dirección');
    expect(loQueFaltaDelCliente({ tipo: null, nombre: 'Fabiana', direccion: null })).toBe('si lo retira o se lo enviamos');
    expect(loQueFaltaDelCliente({ tipo: 'pickup', nombre: '11 5782-0991' })).toBe('a nombre de quién');
    expect(loQueFaltaDelCliente({ tipo: 'pickup', nombre: 'Leila' })).toBeNull();
    expect(loQueFaltaDelCliente({ tipo: 'domicilio', nombre: 'Fabiana', direccion: 'Lote 112, Canning Este' })).toBeNull();
    expect(loQueFaltaDelCliente(null)).toBeNull();
  });

  it('«Cargar el pedido» solo si la base lo puede armar (un envío necesita nombre y dirección con número)', () => {
    expect(laBaseLoPuedeCargar({ tipo: 'domicilio', nombre: null, direccion: null })).toBe(false);
    expect(laBaseLoPuedeCargar({ tipo: null, nombre: 'Fabiana' })).toBe(false);
    expect(laBaseLoPuedeCargar({ tipo: 'domicilio', nombre: 'Fabiana', direccion: 'Lote 112' })).toBe(true);
    expect(laBaseLoPuedeCargar({ tipo: 'pickup', nombre: null })).toBe(true);
    expect(laBaseLoPuedeCargar(null)).toBe(false);
  });

  it('la entrega en la ventana: sin definir ya no dice «Retira en el local»', () => {
    expect(entregaParaLaCaja({ tipo: null })).toBe('Retiro o envío sin definir');
    expect(entregaParaLaCaja({ tipo: 'domicilio', direccion: null })).toBe('Envío · falta la dirección');
    expect(entregaParaLaCaja({ tipo: 'domicilio', direccion: 'Ezeiza' })).toBe('Envío a Ezeiza (falta calle y número)');
    expect(entregaParaLaCaja({ tipo: 'domicilio', direccion: 'Agustín de Vedia 1299, Ezeiza' })).toBe('Envío a Agustín de Vedia 1299, Ezeiza');
    expect(entregaParaLaCaja({ tipo: 'pickup' })).toBe('Retira en el local');
  });

  it('quién habló último, según el hilo', () => {
    const hilo = [
      { role: 'user', content: 'Entrega', en: '2026-12-21T17:14:33.851Z' },
      { role: 'assistant', content: 'Envío sin cargo. Pasame la dirección de entrega.', en: '2026-12-21T17:14:33.851Z' },
    ];
    expect(ultimoDeLaCasa(hilo)).toBe('2026-12-21T17:14:33.851Z');
    expect(loUltimoEsDelCliente(hilo)).toBe(false);
    // en la pausa lo del cliente se guarda sin hora
    expect(loUltimoEsDelCliente([...hilo, { role: 'user', content: 'Agustín de Vedia 1299' }])).toBe(true);
    // lo que escribió la caja es de la casa
    expect(ultimoDeLaCasa([{ role: 'user', content: 'Pasame la dirección', de: 'caja', en: '2026-12-21T17:20:00Z' }])).toBe('2026-12-21T17:20:00Z');
  });

  it('el caso real, minuto a minuto', () => {
    const base = { falta: 'la dirección y a nombre de quién', resumenEn: '2026-12-21T17:14:33Z', casaEn: '2026-12-21T17:14:33Z' };
    const a = (hhmm: string) => Date.parse(`2026-12-21T${hhmm}:00Z`);
    // 14:19 a 14:23: el bot le pidió los datos y el cliente no contestó → no suena (antes sonaba)
    expect(esperaAlCliente({ ...base, clienteEn: '2026-12-21T17:13:10Z', ahora: a('17:19') })).toBe('espera');
    expect(esperaAlCliente({ ...base, clienteEn: '2026-12-21T17:13:10Z', ahora: a('17:22') })).toBe('espera');
    // 14:23:51 mandó el nombre y la dirección: el bot tiene 5 minutos (entró a las 14:25)
    expect(esperaAlCliente({ ...base, clienteEn: '2026-12-21T17:23:51Z', ahora: a('17:25') })).toBe('espera');
    // si a las 14:29 no hubiera entrado, suena
    expect(esperaAlCliente({ ...base, clienteEn: '2026-12-21T17:23:51Z', ahora: a('17:29') })).toBe('suena');
    // si nunca lo manda, a las 3 horas del resumen se cierra sola
    expect(esperaAlCliente({ ...base, clienteEn: '2026-12-21T17:13:10Z', ahora: a('20:15') })).toBe('cerrar');
  });

  it('suena como antes si no le falta nada, si nadie le pidió el dato o si no se sabe quién habló último', () => {
    expect(esperaAlCliente({ falta: null, casaEn: '2026-12-21T17:14:33Z', ahora: Date.parse('2026-12-21T17:20:00Z') })).toBe('suena');
    expect(esperaAlCliente({ falta: 'la dirección', ahora: Date.parse('2026-12-21T17:20:00Z') })).toBe('suena');
    // escribió en la pausa (sin hora) y nadie le contestó: suena
    expect(esperaAlCliente({ falta: 'la dirección', casaEn: '2026-12-21T17:14:33Z', ultimoEsDelCliente: true, ahora: Date.parse('2026-12-21T17:20:00Z') })).toBe('suena');
  });

  it('«Cargar el pedido» sin retiro o envío: la caja sabe qué pasa', () => {
    expect(resultadoDeCargarParaLaCaja({ nombre: 'X', error: 'null value in column "canal" of relation "pedidos" violates not-null constraint' }).texto)
      .toMatch(/si lo retira o se lo enviamos/);
  });
});

describe('la ventana de la caja, con el bot esperando un dato del cliente', () => {
  const ESPERA = {
    ...RESUMEN, id: 'cot-dato', total: 307600, tipo: 'domicilio', nombre: null, direccion: null, creada_en: hace(10), pedido_id: null,
    items: [{ sku: 'H5', nombre: 'Heineken BARRIL x5Lts', cantidad: 3, alcanzaElStock: true }],
  };
  const FILA = { id: 'f2', linea: 'pedidos', telefono: TEL, cotizacion_id: 'cot-viejo', dicho: 'Entrega Te paso datos para la factura Y Te transfiero', creado_en: hace(10), avisar_desde: hace(5), resuelto_en: null, tomado_en: null };
  const HILO = [
    { role: 'user', content: 'Entrega\nTe paso datos para la factura\nY Te transfiero', en: hace(9) },
    { role: 'assistant', content: 'Envío sin cargo. Pasame la dirección de entrega.\nTotal: $307.600\n¿A nombre de quién lo anoto?', en: hace(9) },
  ];
  const conBase = (entrantes: any, hilo: any[] = HILO, cot: any = ESPERA) => baseFalsa({
    bot_pedidos_sin_cargar: (op) => (op === 'select' ? { data: [FILA], error: null } : { data: null, error: null }),
    bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: null, error: null } : { data: cot, error: null }),
    bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: hilo, actualizado_en: hace(9) }, error: null }),
    bot_entrantes: () => entrantes,
  });

  it('el bot le pidió la dirección y el cliente no contestó: no suena y la fila queda abierta', async () => {
    const db = conBase({ data: [{ recibido_en: hace(10) }], error: null });
    const r = await servicio(db).pedidosSinCargarParaLaCaja();
    expect(r.pedidos).toEqual([]);
    expect(db.escrituras).toHaveLength(0);
  });

  it('contestó hace 2 minutos: todavía no (el bot tarda sus 75 s)', async () => {
    const db = conBase({ data: [{ recibido_en: hace(2) }], error: null });
    expect((await servicio(db).pedidosSinCargarParaLaCaja()).pedidos).toEqual([]);
  });

  it('contestó hace 6 minutos y no entró: suena, con lo que falta y sin «Cargar el pedido»', async () => {
    const db = conBase({ data: [{ recibido_en: hace(6) }], error: null });
    const r = await servicio(db).pedidosSinCargarParaLaCaja();
    expect(r.pedidos).toHaveLength(1);
    expect(r.pedidos[0]).toMatchObject({ puedeCargar: false, entrega: 'Envío · falta la dirección', total: 307600, renglones: ['3 × Heineken BARRIL x5Lts'] });
    expect(r.pedidos[0].motivo).toMatch(/Falta la dirección y a nombre de quién/);
  });

  it('se lo pidió hace más de 3 horas y nunca lo mandó: se cierra sola', async () => {
    const viejo = HILO.map((m) => ({ ...m, en: hace(3 * 60 + 50) }));
    const db = conBase({ data: [{ recibido_en: hace(4 * 60) }], error: null }, viejo, { ...ESPERA, creada_en: hace(3 * 60 + 50) });
    expect((await servicio(db).pedidosSinCargarParaLaCaja()).pedidos).toEqual([]);
    const cierre = db.escrituras.find((e: Escritura) => e.tabla === 'bot_pedidos_sin_cargar' && e.op === 'update');
    expect(cierre.fila).toMatchObject({ resultado: 'el cliente no mandó la dirección y a nombre de quién' });
  });

  it('si no se puede leer cuándo escribió el cliente, suena como antes', async () => {
    const db = conBase({ data: null, error: { message: 'caída' } });
    expect((await servicio(db).pedidosSinCargarParaLaCaja()).pedidos).toHaveLength(1);
  });

  it('a un resumen completo no le cambia nada: suena a los 5 minutos y se carga de un toque (sin persona: sin «lo atendía»)', async () => {
    const db = conBase({ data: [{ recibido_en: hace(10) }], error: null }, HILO, { ...ESPERA, nombre: 'Ezequiel Antoliche', direccion: 'Agustín de Vedia 1299, Ezeiza' });
    const r = await servicio(db).pedidosSinCargarParaLaCaja();
    expect(r.pedidos).toHaveLength(1);
    expect(r.pedidos[0]).toMatchObject({ puedeCargar: true, entrega: 'Envío a Agustín de Vedia 1299, Ezeiza' });
    expect(r.pedidos[0].atendia).toBeNull();
  });
});

// ============================================================
// SI LO LLEVA UNA PERSONA, NO SUENA MIENTRAS ESCRIBE; CUANDO SUENA, DICE QUE LO ATENDÍA ELLA
// (Leandro, 21/12/2026: «Sí, armalo»). Data Next (Andrea, Carlos Chagas 3472, $757.090): Jaqui lo
// atendía desde el teléfono, la alarma sonó 1 h 48 min, Romina la cerró como «no hacía falta» y el
// pedido nunca se cargó. La charla es la real (horas de Argentina en el comentario).
// ============================================================
describe('si lo lleva una persona, el aviso espera y después dice que lo atendía ella', () => {
  const HILO = (min: (n: number) => string) => [
    { role: 'assistant', content: 'De esto no tengo: 8 × pebetes.\nTotal: $757.090\n¿Lo confirmo?', en: min(32) }, // 11:39
    { role: 'assistant', content: 'Yo ahora reviso todo', de: 'telefono', en: min(31) }, // 11:40
    { role: 'assistant', content: 'Porq te esta contestando el bot', de: 'telefono', en: min(31) },
    { role: 'user', content: 'ok, factura A a nombre de Data Next\nsi si ya se\njaja', en: min(29) }, // 11:42
    { role: 'assistant', content: 'Baggio ?', de: 'telefono', en: min(28) },
    { role: 'user', content: 'Que jugo de naranja tenes es para la ensalada de fruta\ndale perfecto', en: min(27) },
    { role: 'assistant', content: 'El pan como querés reemplazarlo con pan común con figaAa, Chips o nada', de: 'telefono', en: min(26) }, // 11:45
    { role: 'user', content: 'si', en: min(23) },
  ];

  it('lo último de una persona: del teléfono o del panel; lo del bot y del cliente no cuenta', () => {
    const p = loUltimoDeUnaPersona(HILO((n) => new Date(Date.parse('2026-12-21T14:45:16Z') + (26 - n) * 60_000).toISOString()));
    expect(p).toMatchObject({ desde: 'el teléfono de la línea', texto: 'El pan como querés reemplazarlo con pan común con figaAa, Chips o nada' });
    expect(loUltimoDeUnaPersona([{ role: 'assistant', content: '¿Te sumo el Baggio?', de: 'persona', en: '2026-12-21T14:45:00Z' }])?.desde).toBe('el panel');
    expect(loUltimoDeUnaPersona([{ role: 'assistant', content: 'Total: $757.090 ¿Lo confirmo?', en: '2026-12-21T14:45:00Z' }])).toBeNull();
  });

  it('la sigue llevando ella hasta 15 minutos de su último mensaje (lo que el bot se corre) más los 5 del aviso', () => {
    const p = { en: '2026-12-21T14:45:16Z', texto: 'x', desde: 'el teléfono de la línea' };
    expect(laLlevaUnaPersona(p, Date.parse('2026-12-21T14:47:00Z'))).toBe(true);
    expect(laLlevaUnaPersona(p, Date.parse('2026-12-21T15:05:00Z'))).toBe(true);
    expect(laLlevaUnaPersona(p, Date.parse('2026-12-21T15:05:30Z'))).toBe(false);
    expect(laLlevaUnaPersona(null, Date.now())).toBe(false);
  });

  it('qué dice la ventana: quién lo atendía, lo último que le escribió (hora de Argentina) y que no lo cierren sin preguntarle', () => {
    const p = { en: '2026-12-21T14:45:16Z', texto: 'El pan como querés reemplazarlo con pan común con figaAa, Chips o nada', desde: 'el teléfono de la línea' };
    expect(quienLoAtendia(p, '2026-12-21T14:41:29Z')).toBe('Lo atendía una persona desde el teléfono de la línea. Lo último que le escribió, a las 11:45: «El pan como querés reemplazarlo con pan común con figaAa, Chips o nada». El pedido no está cargado: preguntale antes de cerrarlo.');
    // si escribió más de una hora antes del «sí», no es ella la que lo lleva
    expect(quienLoAtendia(p, '2026-12-21T16:00:00Z')).toBeNull();
    expect(quienLoAtendia(null, '2026-12-21T14:41:29Z')).toBeNull();
    // un mensaje largo se corta
    expect(quienLoAtendia({ ...p, texto: 'a'.repeat(200) }, '2026-12-21T14:41:29Z')).toMatch(/a{88}…»/);
  });

  const DATANEXT = {
    ...RESUMEN, id: 'cot-datanext', total: 757090, tipo: 'domicilio', nombre: 'Andrea', direccion: 'Carlos Chagas 3472',
    notas: 'Factura A a nombre de Data Next. Recibe Andrea. Paga por transferencia. Sin pebetes.', creada_en: hace(32), pedido_id: null,
    items: [{ sku: 'Q', nombre: 'Quilmes x473cc', cantidad: 12, alcanzaElStock: true }],
  };
  const conBase = (minutosDesdeElla: number) => {
    const corrido = (n: number) => hace(n - 26 + minutosDesdeElla);
    return baseFalsa({
      bot_pedidos_sin_cargar: (op) => (op === 'select'
        ? { data: [{ id: 'f-dn', linea: 'pedidos', telefono: TEL, cotizacion_id: 'cot-datanext', dicho: 'ok, factura A a nombre de Data Next si si ya se jaja · si', creado_en: corrido(29), avisar_desde: corrido(24), resuelto_en: null, tomado_en: null }], error: null }
        : { data: null, error: null }),
      bot_cotizaciones: (op, ctx) => (filtro(ctx, 'not', 'pedido_id') ? { data: null, error: null } : { data: DATANEXT, error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: false, mensajes: HILO(corrido), actualizado_en: corrido(23) }, error: null }),
      bot_entrantes: () => ({ data: [{ recibido_en: corrido(23) }], error: null }),
    });
  };

  it('Jaqui escribió hace 3 minutos: no suena, el pedido lo lleva ella', async () => {
    const db = conBase(3);
    expect((await servicio(db).pedidosSinCargarParaLaCaja()).pedidos).toEqual([]);
    expect(db.escrituras).toHaveLength(0);
  });

  it('a los 19 minutos todavía no (15 que el bot se corre + 5 del aviso)', async () => {
    expect((await servicio(conBase(19)).pedidosSinCargarParaLaCaja()).pedidos).toEqual([]);
  });

  it('a los 21 minutos sin pedido suena, y dice que lo atendía una persona desde el teléfono', async () => {
    const r = await servicio(conBase(21)).pedidosSinCargarParaLaCaja();
    expect(r.pedidos).toHaveLength(1);
    expect(r.pedidos[0]).toMatchObject({ puedeCargar: true, total: 757090, entrega: 'Envío a Carlos Chagas 3472' });
    expect(r.pedidos[0].atendia).toMatch(/^Lo atendía una persona desde el teléfono de la línea\. Lo último que le escribió, a las \d\d:\d\d: «El pan como querés reemplazarlo/);
    expect(r.pedidos[0].atendia).toMatch(/preguntale antes de cerrarlo\.$/);
  });

  it('la ventana muestra la línea de quién lo atendía', () => {
    const ventana = readFileSync(join(__dirname, '../../../admin/app/ui/AvisoPedidoSinCargar.tsx'), 'utf8');
    expect(ventana).toContain('atendia?: string | null');
    expect(ventana).toMatch(/\{p\.atendia && \(/);
  });

  // 21/12/2026, Leandro: «silencia ya ese ruido». Juan Pablo tocó «Cargar el pedido» (faltaba la
  // dirección), el pedido entró solo a los 4 minutos y la ventana quedó con el error, sonando
  it('una ventana que quedó con error y el servidor ya no trae, se va y deja de sonar (sin cargar y consultas)', () => {
    for (const archivo of ['ui/AvisoPedidoSinCargar.tsx', 'ui/AvisoPreguntaCliente.tsx']) {
      const f = readFileSync(join(__dirname, '../../../admin/app', archivo), 'utf8');
      expect(f).toMatch(/const seResolvio = e\?\.fase === 'error' && !mi[oa]s\.some\(\(m\) => m\.id === e\.id\);/);
      expect(f).toMatch(/antes\.filter\(\(p\) => e\?\.id === p\.id && !seResolvio &&/);
      expect(f).toContain('if (seResolvio) setEstado(null);');
    }
  });

  it('una pantalla sin actualizar (pide sin v=2) recibe 403: vacía la lista, se calla y se recarga sola', () => {
    const ADMIN = join(__dirname, '../../../admin/app');
    const ventana = readFileSync(join(ADMIN, 'ui/AvisoPedidoSinCargar.tsx'), 'utf8');
    expect(ventana).toContain("fetch('/api/pedidos-sin-cargar?v=2'");
    expect(ventana).toContain('if (r.status === 403) { apagado.current = true; setLista([]); return; }');
    const puente = readFileSync(join(ADMIN, 'api/pedidos-sin-cargar/route.ts'), 'utf8');
    expect(puente).toMatch(/searchParams\.get\('v'\) !== '2'[\s\S]{0,160}status: 403/);
  });
});
