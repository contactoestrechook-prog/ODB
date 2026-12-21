import { BotGuard } from './bot.guard';
import { BotService } from './bot.service';
import { UnauthorizedException } from '@nestjs/common';

// contexto HTTP falso para el guard
const ctx = (apiKey?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers: apiKey ? { 'x-api-key': apiKey } : {} }) }),
  }) as any;

describe('BotGuard (API key de los bots)', () => {
  const guard = new BotGuard();

  it('sin BOT_API_KEY configurada es fail-closed (nadie entra)', () => {
    delete process.env.BOT_API_KEY;
    expect(() => guard.canActivate(ctx('lo-que-sea'))).toThrow(UnauthorizedException);
  });

  it('rechaza la clave incorrecta', () => {
    process.env.BOT_API_KEY = 'clave-correcta';
    expect(() => guard.canActivate(ctx('clave-incorrecta'))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx())).toThrow(UnauthorizedException);
  });

  it('acepta la clave correcta', () => {
    process.env.BOT_API_KEY = 'clave-correcta';
    expect(guard.canActivate(ctx('clave-correcta'))).toBe(true);
  });
});

// --- mocks mínimos para el servicio ---

// builder de Supabase encadenable: cada tabla resuelve lo que le configures
function dbFalsa(porTabla: Record<string, any> = {}) {
  const llamadas: Record<string, any[]> = { upsert: [], insert: [], update: [] };
  const db = {
    llamadas,
    rpc: jest.fn(async (nombre: string) => ({ data: (porTabla[nombre === 'tomar_entrega_consulta_bot' ? 'bot_consultas_internas' : 'bot_pagos_en_confirmacion']?.data ?? []), error: null })),
    from(tabla: string) {
      const res = porTabla[tabla] ?? { data: null, error: null };
      const b: any = {
        range: () => b, select: () => b, eq: () => b, ilike: () => b, limit: () => b, in: () => b,
        maybeSingle: async () => res,
        single: async () => res,
        upsert: async (fila: any) => (llamadas.upsert.push({ tabla, fila }), { data: null, error: null }),
        insert: (fila: any) => (llamadas.insert.push({ tabla, fila }), b),
        update: (fila: any) => (llamadas.update.push({ tabla, fila }), b),
        is: () => b, gte: () => b, lte: () => b, order: () => b, or: () => b, not: () => b,
        // el builder real de Supabase es "thenable": await db.from(...).insert(...) resuelve
        then: (fnOk: any, fnErr: any) => Promise.resolve(res).then(fnOk, fnErr),
      };
      return b;
    },
  };
  return db as any;
}

function servicio(db = dbFalsa()) {
  const s = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  return { s, db };
}

// respuesta falsa de Claude (texto directo, sin herramientas)
const respuestaClaude = (texto: string) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: texto }],
  usage: { input_tokens: 100, output_tokens: 50 },
});

describe('BotService.charla (robustez del agente)', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
  });

  // el tope por hora es una variable de entorno: si una prueba falla antes de
  // limpiarla, la siguiente arranca con el límite puesto y falla sin motivo
  afterEach(() => { delete process.env.ODB_BOT_MENSAJES_HORA; });

  it('corta por límite de mensajes por hora SIN llamar a Opus', async () => {
    process.env.ODB_BOT_MENSAJES_HORA = '2';
    const { s } = servicio();
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear.mockResolvedValue(respuestaClaude('hola')) } };
    await s.charla({ linea: 'pedidos', telefono: '111', mensaje: 'a' });
    await s.charla({ linea: 'pedidos', telefono: '111', mensaje: 'b' });
    const r3 = await s.charla({ linea: 'pedidos', telefono: '111', mensaje: 'c' });
    // 6/10/2026: sin «tomo tu consulta y doy aviso al sector» (no se avisaba a nadie)
    expect(r3.respuesta).toBe('Recibimos muchos mensajes tuyos en la última hora. Gracias por la paciencia.');
    expect(crear).toHaveBeenCalledTimes(2); // el 3ro no gastó tokens
  });

  it('mismo mensajeId reintentado devuelve la respuesta guardada sin reprocesar', async () => {
    const db = dbFalsa({ bot_mensajes: { data: { respuesta: 'ya te respondí esto' }, error: null } });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r = await s.charla({ linea: 'pedidos', telefono: '222', mensaje: 'hola', mensajeId: 'wamid.ABC' });
    expect(r.respuesta).toBe('ya te respondí esto');
    expect(crear).not.toHaveBeenCalled();
  });

  it('serializa mensajes simultáneos del mismo teléfono (no se pisan)', async () => {
    const { s } = servicio();
    const orden: string[] = [];
    let enVuelo = 0;
    (s as any).claude = {
      messages: {
        create: jest.fn(async () => {
          enVuelo++;
          expect(enVuelo).toBe(1); // nunca dos llamadas del mismo tel en paralelo
          await new Promise((r) => setTimeout(r, 20));
          enVuelo--;
          orden.push('llamada');
          return respuestaClaude('ok');
        }),
      },
    };
    await Promise.all([
      s.charla({ linea: 'pedidos', telefono: '333', mensaje: 'uno' }),
      s.charla({ linea: 'pedidos', telefono: '333', mensaje: 'dos' }),
      s.charla({ linea: 'pedidos', telefono: '333', mensaje: 'tres' }),
    ]);
    expect(orden).toHaveLength(3);
  });

  // El "hola" suelto se calla solo mientras la charla sigue viva. Antes bastaba
  // con que el número hubiera escrito alguna vez —y el historial no vence—, así
  // que cualquiera que ya hubiera hablado con el bot se quedaba sin respuesta al
  // saludar, para siempre.
  it('no contesta un "hola" suelto si la charla sigue viva', async () => {
    const db = dbFalsa({
      bot_conversaciones: {
        data: {
          mensajes: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'Buenas tardes.' }],
          actualizado_en: new Date(Date.now() - 5 * 60_000).toISOString(),
        },
        error: null,
      },
    });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '777', mensaje: 'Hola' });
    expect(crear).not.toHaveBeenCalled();
    expect(r.respuesta ?? '').toBe('');
  });

  it('SÍ contesta un "hola" cuando la última charla quedó vieja: el saludo y nada más, sin el modelo (9/10/2026)', async () => {
    const db = dbFalsa({
      bot_conversaciones: {
        data: {
          mensajes: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'Buenas tardes.' }],
          actualizado_en: new Date(Date.now() - 6 * 60 * 60_000).toISOString(),
        },
        error: null,
      },
    });
    const { s } = servicio(db);
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Buenas tardes. ¿En qué te puedo ayudar?'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '888', mensaje: 'Hola' });
    expect(crear).not.toHaveBeenCalled();
    expect(r.respuesta).toMatch(/^(Buen día|Buenas tardes|Buenas noches)\. ¿Qué necesitás\?$/);
  });

  it('contesta el segundo "hola" seguido: ya nos callamos una vez', async () => {
    const db = dbFalsa({
      bot_conversaciones: {
        data: {
          // el turno anterior fue un saludo del cliente que quedó sin respuesta
          mensajes: [{ role: 'assistant', content: 'Buenas tardes.' }, { role: 'user', content: 'Hola' }],
          actualizado_en: new Date(Date.now() - 60_000).toISOString(),
        },
        error: null,
      },
    });
    const { s } = servicio(db);
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Buenas tardes. ¿En qué te puedo ayudar?'));
    (s as any).claude = { messages: { create: crear } };
    await s.charla({ linea: 'pedidos', telefono: '999', mensaje: 'Hola' });
    expect(crear).toHaveBeenCalled();
  });

  // Cuando el bot dice que el pedido quedó cargado sin haberlo creado, la
  // corrección de emergencia tiraba la frase EN MEDIO de la oración y salía
  // "Le el pedido todavía no quedó cargado para retiro...". Se tira la oración
  // entera y se dice la verdad aparte.
  it('corrige "pedido cargado" sin partir la oración al medio', async () => {
    // (10/10/2026: el «dale confirmalo» cuenta como sí solo si contesta un «¿Lo confirmo?»)
    const resumen = '• Fernet Branca 750 cc — 1 × $20.500 c/u = $20.500\nTotal: $20.500\nRetiro en la sucursal Saint Thomas.\n¿Lo confirmo?';
    // (3/12/2026) una charla de hoy: el bot solo trabaja con lo del día (dia.ts)
    const db = dbFalsa({ bot_conversaciones: { data: { mensajes: [{ role: 'user', content: '1 fernet para retirar, es todo' }, { role: 'assistant', content: resumen }], actualizado_en: new Date(Date.now() - 60_000).toISOString() }, error: null } });
    const { s } = servicio(db);
    (s as any).crearPedido = jest.fn().mockRejectedValue(new Error('la cotización venció'));
    // el modelo miente y además falla al regenerar: se usa la corrección local
    (s as any).claude = {
      messages: { create: jest.fn().mockResolvedValue(respuestaClaude('Le confirmo el pedido para retiro en Sant Thomas: 1 Fernet. Lo esperamos.')) },
    };
    (s as any).regenerar = jest.fn().mockResolvedValue(null);
    const r: any = await s.charla({ linea: 'pedidos', telefono: '1010', mensaje: 'dale confirmalo' });
    expect(r.respuesta).not.toMatch(/Le el pedido/);
    // 6/10/2026: honesto y sin anunciar ningún aviso (el aviso a administración sale igual)
    expect(r.respuesta).toMatch(/Tuve un problema para cargar el pedido; ya quedó con todos los datos para el local\./);
    expect(r.respuesta).not.toMatch(/aviso al sector|confirmado/);
  });

  // WhatsApp dejó de mandar el teléfono (llega un @lid), así que comparar contra
  // los teléfonos del equipo ya no reconoce a nadie. La marca manual sí.
  it('no le contesta a un contacto marcado como gente de la casa', async () => {
    const db = dbFalsa({
      bot_contactos: { data: { es_equipo: true, telefono_real: null }, error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '49375296409753', mensaje: 'quiero un fernet' });
    expect(crear).not.toHaveBeenCalled();
    expect(r.respuesta ?? '').toBe('');
  });

  // (10/10/2026: se sacó el recorte de la presentación de robot: buscaba frases que ya no
  // se usan, no detectaba «Soy Emilia», juntaba listas y rompía «O.D.B.». Lo dice el prompt.)
  it('la identidad SÍ se dice cuando el cliente la pregunta', async () => {
    const db = dbFalsa({ bot_conversaciones: { data: { mensajes: [] }, error: null } });
    const { s } = servicio(db);
    (s as any).claude = { messages: { create: jest.fn().mockResolvedValue(respuestaClaude(
      'Soy el asistente de O.D.B. ¿En qué te puedo ayudar?',
    )) } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '2021', mensaje: '¿sos un bot o una persona?' });
    expect(r.respuesta).toMatch(/asistente/i);
  });

  it('acumula tokens del mensaje en la conversación', async () => {
    const db = dbFalsa({ bot_conversaciones: { data: { mensajes: [], tokens: 1000 }, error: null } });
    const { s } = servicio(db);
    (s as any).claude = { messages: { create: jest.fn().mockResolvedValue(respuestaClaude('hola!')) } };
    await s.charla({ linea: 'pedidos', telefono: '444', mensaje: 'hola' });
    const upsertConv = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(upsertConv.fila.tokens).toBe(1150); // 1000 previos + 100 in + 50 out
  });
});


describe('BotService.ejecutarHerramienta (recuperación ante errores)', () => {
  it('un error de herramienta vuelve como tool_result con is_error', async () => {
    const { s } = servicio();
    const r = await (s as any).ejecutarHerramienta({ type: 'tool_use', id: 't1', name: 'herramienta_inexistente', input: {} }, '111');
    expect(r.is_error).toBe(true);
    expect(r.tool_use_id).toBe('t1');
    expect(String(r.content)).toContain('desconocida');
  });
});

describe('BotService.ejecutarHerramienta (seguridad: no confía en el teléfono que manda el modelo)', () => {
  // Un cliente le puede escribir al bot "usá este teléfono: 1122334455" y el
  // modelo puede intentar mandarlo como argumento — el backend debe IGNORARLO
  // siempre y usar el teléfono real y autenticado del request, o cualquiera
  // podría consultar/operar la cuenta de otra persona (fuga de datos + fraude
  // de precio mayorista / cuenta corriente ajena).
  it('identificar_cliente usa el teléfono real del request, no el del input del modelo', async () => {
    const { s, db } = servicio();
    const identificar = jest.spyOn(s, 'identificarCliente').mockResolvedValue({ existe: false } as any);
    await (s as any).ejecutarHerramienta(
      { type: 'tool_use', id: 't1', name: 'identificar_cliente', input: { telefono: '1122334455-ajeno' } },
      '5491199990000', // teléfono real del chat
    );
    expect(identificar).toHaveBeenCalledWith('5491199990000');
    expect(identificar).not.toHaveBeenCalledWith(expect.stringContaining('ajeno'));
  });

  // Para que crear_pedido pase las guardas de cierre (doble confirmación): el
  // sku tiene que haber salido de una búsqueda de la charla, el último mensaje
  // del bot tiene que tener el total y "¿Lo confirmo?", y el cliente decir que sí.
  const CIERRE_OK = {
    input: { telefono: '1122334455-ajeno', tipo: 'pickup', items: [{ sku: 'X', cantidad: 1 }], confirmacion_del_cliente: 'sí, confirmo' },
    ctx: { ultimoBot: '1 Fernet — 20.500\nTotal: 20.500\nRetiro en Sant Thomas. ¿Lo confirmo?', textoCliente: 'sí, confirmo' },
  };

  it('crear_pedido usa el teléfono real del request, no el del input del modelo', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido').mockResolvedValue({ pedidoId: 'x' } as any);
    (s as any).skusDe('5491199990000').add('X');
    await (s as any).ejecutarHerramienta(
      { type: 'tool_use', id: 't2', name: 'crear_pedido', input: CIERRE_OK.input },
      '5491199990000',
      'pedidos',
      CIERRE_OK.ctx,
    );
    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ telefono: '5491199990000' }), expect.anything());
  });
});

describe('BotService.ejecutarHerramienta · cierre de pedido (doble confirmación, ronda 5 de la auditoría)', () => {
  const tel = '5491199990001';
  const base = { type: 'tool_use', id: 't3', name: 'crear_pedido' };
  const input = { tipo: 'domicilio', direccion: 'Juana de Arco 7450', items: [{ sku: 'X', cantidad: 1 }], confirmacion_del_cliente: 'mandamelo tipo 12' };

  it('la dirección + "mandámelo" NO crea el pedido: pide resumen con "¿Lo confirmo?"', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido').mockResolvedValue({ pedidoId: 'x' } as any);
    (s as any).skusDe(tel).add('X');
    const r = await (s as any).ejecutarHerramienta({ ...base, input }, tel, 'pedidos', { ultimoBot: 'Total: 48.700. ¿Me pasa la dirección con calle y número?', textoCliente: 'juana de arco 7450, mandamelo tipo 12 asi estoy' });
    expect(crear).not.toHaveBeenCalled();
    expect(String(r.content)).toMatch(/NO se creó el pedido/);
    expect(String(r.content)).toMatch(/confirm/i);
  });

  it('"sí" con acento cuenta como afirmación (antes el \\b no lo tomaba)', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido').mockResolvedValue({ pedidoId: 'x' } as any);
    (s as any).skusDe(tel).add('X');
    await (s as any).ejecutarHerramienta({ ...base, input: { ...input, confirmacion_del_cliente: 'sí' } }, tel, 'pedidos', { ultimoBot: 'Total: 20.500. ¿Lo confirmo?', textoCliente: 'sí' });
    expect(crear).toHaveBeenCalledTimes(1);
  });

  it('con resumen + "¿Lo confirmo?" y un "sí" del cliente, SÍ crea', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido').mockResolvedValue({ pedidoId: 'x' } as any);
    (s as any).skusDe(tel).add('X');
    await (s as any).ejecutarHerramienta({ ...base, input: { ...input, confirmacion_del_cliente: 'si dale confirmalo' } }, tel, 'pedidos', { ultimoBot: 'Resumen: 1 Fernet 20.500. Total: 20.500. Envío a Juana de Arco 7450. ¿Lo confirmo?', textoCliente: 'si dale confirmalo' });
    expect(crear).toHaveBeenCalledTimes(1);
  });

  it('si el cliente dice "pará / todavía no", no crea aunque el bot haya preguntado', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido').mockResolvedValue({ pedidoId: 'x' } as any);
    (s as any).skusDe(tel).add('X');
    const r = await (s as any).ejecutarHerramienta({ ...base, input: { ...input, confirmacion_del_cliente: 'dale' } }, tel, 'pedidos', { ultimoBot: 'Total: 20.500. ¿Lo confirmo?', textoCliente: 'pará, todavía no, lo consulto con mi señora' });
    expect(crear).not.toHaveBeenCalled();
    expect(String(r.content)).toMatch(/NO se creó el pedido/);
  });

  it('sin cotización persistida no crea aunque el modelo invente items', async () => {
    const { s } = servicio();
    const crear = jest.spyOn(s, 'crearPedido');
    const r = await (s as any).ejecutarHerramienta({ ...base, input: { ...input, items: [{ sku: 'INVENTADO', cantidad: 1 }], confirmacion_del_cliente: 'sí' } }, tel, 'pedidos', { ultimoBot: 'Total: 20.500. ¿Lo confirmo?', textoCliente: 'sí' });
    expect(crear).toHaveBeenCalledWith({ telefono: tel, linea: 'pedidos', confirmacion: 'sí', resumenPresentado: 'Total: 20.500. ¿Lo confirmo?' }, expect.anything());
    expect(String(r.content)).toMatch(/cotización|resumen/i);
  });
});

describe('BotService.cartelDePedido (tarjeta Placa roja del pedido confirmado)', () => {
  // La tarjeta se prueba sin red: la base devuelve el pedido de memoria y el
  // "storage" guarda en memoria. Desde el 2/10/2026 los renglones salen de la
  // base (la confirmación no los trae en el texto) y la gráfica es la Placa roja.
  const conBaseFalsa = (pedido: any, subida: { error: any } = { error: null }) => {
    const subidas: string[] = [];
    const consulta: any = { select: () => consulta, eq: () => consulta, maybeSingle: async () => ({ data: pedido }) };
    const falso = {
      db: {
        from: () => consulta,
        storage: {
          from: () => ({
            upload: async (ruta: string) => { subidas.push(ruta); return subida; },
            getPublicUrl: () => ({ data: { publicUrl: 'https://publico/cartel.png' } }),
          }),
        },
      },
      log: { warn: () => undefined },
    };
    return { falso, subidas };
  };
  const PEDIDO = {
    id: 'p1', destino_direccion: 'Los Robles 123, Canning',
    pedidos_items: [
      { cantidad: 2, precio_unitario: 20500, productos: { nombre: 'Fernet Branca x750cc' } },
      { cantidad: 4, precio_unitario: 4700, productos: { nombre: 'Coca Cola 1.75l' } },
    ],
  };

  it('con el código, arma la tarjeta PEDIDO con los renglones de la base y el pie sin viñetas', async () => {
    const espia = jest.spyOn(require('../comun/cartel-pedido'), 'cartelPedido').mockResolvedValue(Buffer.from('png'));
    const { falso, subidas } = conBaseFalsa(PEDIDO);
    const r = await (BotService.prototype as any).cartelDePedido.call(falso, 'Pedido DOM-XY99ZZ confirmado. Total: $59.800.\nEnvío sin cargo. Se abona al recibir.');
    expect(r.imagenUrl).toContain('https://');
    expect(r.pie).toContain('DOM-XY99ZZ');
    expect(subidas[0]).toContain('pedido-DOM-XY99ZZ');
    const tarjeta = espia.mock.calls[0][0] as any;
    expect(tarjeta.titulo).toBe('PEDIDO');
    expect(tarjeta.subtitulo).toBe('DOM-XY99ZZ');
    expect(tarjeta.total).toBe(59800);
    expect(tarjeta.renglones).toEqual([
      { nombre: 'Fernet Branca 750 cc', cantidad: 2, unitario: 20500, subtotal: 41000 },
      { nombre: 'Coca Cola 1.75l', cantidad: 4, unitario: 4700, subtotal: 18800 },
    ]);
    expect(tarjeta.entrega).toEqual({ titulo: 'Envío sin cargo', detalle: 'Los Robles 123, Canning' });
    espia.mockRestore();
  });

  it('un retiro lleva la sucursal y la nota del mostrador', async () => {
    const espia = jest.spyOn(require('../comun/cartel-pedido'), 'cartelPedido').mockResolvedValue(Buffer.from('png'));
    const { falso } = conBaseFalsa({ ...PEDIDO, destino_direccion: null });
    await (BotService.prototype as any).cartelDePedido.call(falso, 'Pedido RET-AB12CD confirmado.');
    const tarjeta = espia.mock.calls[0][0] as any;
    expect(tarjeta.entrega.titulo).toBe('Retiro en la sucursal Saint Thomas');
    expect(tarjeta.nota).toBe('Presentá este código al retirar.');
    espia.mockRestore();
  });

  it('si el total del texto no coincide con la base, va el texto', async () => {
    const { falso } = conBaseFalsa(PEDIDO);
    expect(await (BotService.prototype as any).cartelDePedido.call(falso, 'Pedido DOM-XY99ZZ confirmado. Total: $70.000.')).toBeNull();
  });

  it('no dispara sin código de pedido, aunque haya renglones con precio', async () => {
    const { falso } = conBaseFalsa(PEDIDO);
    expect(await (BotService.prototype as any).cartelDePedido.call(falso, 'Le paso precios:\n• Fernet Branca 750 — $20.500\n• Coca 1,75 — $4.700')).toBeNull();
  });

  it('no dispara si el pedido no está en la base o no tiene renglones', async () => {
    expect(await (BotService.prototype as any).cartelDePedido.call(conBaseFalsa(null).falso, 'Pedido RET-AB12CD confirmado.')).toBeNull();
    expect(await (BotService.prototype as any).cartelDePedido.call(conBaseFalsa({ ...PEDIDO, pedidos_items: [] }).falso, 'Pedido RET-AB12CD confirmado.')).toBeNull();
  });

  it('solo al confirmar: el estado o la cancelación de un pedido van como texto', async () => {
    const { falso } = conBaseFalsa(PEDIDO);
    expect(await (BotService.prototype as any).cartelDePedido.call(falso, 'Tu pedido DOM-XY99ZZ está en camino.')).toBeNull();
    expect(await (BotService.prototype as any).cartelDePedido.call(falso, 'El pedido DOM-XY99ZZ confirmado ayer quedó cancelado.')).toBeNull();
  });

  it('si la subida falla, devuelve null y el mensaje sale como texto normal', async () => {
    const espia = jest.spyOn(require('../comun/cartel-pedido'), 'cartelPedido').mockResolvedValue(Buffer.from('png'));
    const { falso } = conBaseFalsa(PEDIDO, { error: { message: 'sin permiso' } });
    expect(await (BotService.prototype as any).cartelDePedido.call(falso, 'Pedido DOM-XY99ZZ confirmado.')).toBeNull();
    espia.mockRestore();
  });
});

describe('BotService.cartelDeListado (precios escritos a mano, Placa roja)', () => {
  const falso = {
    db: { storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: 'https://publico/x.png' } }) }) } },
    log: { warn: () => undefined },
  };
  it('desde 2 productos, con el precio en efectivo entre paréntesis', async () => {
    const espia = jest.spyOn(require('../comun/cartel-pedido'), 'cartelListaPrecios').mockResolvedValue(Buffer.from('png'));
    const r = await (BotService.prototype as any).cartelDeListado.call(falso, 'Tenemos:\n• Fernet Branca 750 — $20.500 ($18.450 en efectivo)\n• Coca 1,75 — $4.700\n¿Cuál te llevás?');
    expect(r.pie).toBe('Tenemos: ¿Cuál te llevás?');
    expect(espia.mock.calls[0][0]).toEqual([
      { nombre: 'Fernet Branca 750', precio: 20500, precioEfectivo: 18450 },
      { nombre: 'Coca 1,75', precio: 4700, precioEfectivo: null },
    ]);
    espia.mockRestore();
  });
  it('un solo producto o un resumen de pedido no son un listado', async () => {
    expect(await (BotService.prototype as any).cartelDeListado.call(falso, '• Fernet Branca 750 — $20.500')).toBeNull();
    expect(await (BotService.prototype as any).cartelDeListado.call(falso, '• Fernet — 2 × $20.500 c/u = $41.000\nTotal: $41.000')).toBeNull();
  });
});

describe('BotService.tarjetaDeLaRespuesta (el simulador del panel ve la tarjeta del cliente, 2/10/2026)', () => {
  const subidas: string[] = [];
  const servicio = () => Object.assign(Object.create(BotService.prototype), {
    db: { storage: { from: () => ({ upload: async (ruta: string) => { subidas.push(ruta); return { error: null }; }, getPublicUrl: (ruta: string) => ({ data: { publicUrl: `https://publico/${ruta}` } }) }) } },
    log: { warn: () => undefined },
  });
  it('una lista de precios: la misma imagen y el mismo epígrafe que van por WhatsApp', async () => {
    const espia = jest.spyOn(require('../comun/cartel-pedido'), 'cartelListaPrecios').mockResolvedValue(Buffer.from('png'));
    const r = await servicio().tarjetaDeLaRespuesta({ respuesta: 'Tenemos:\n• Fernet Branca 750 — $20.500\n• Coca 1,75 — $4.700\n¿Cuál te llevás?', catalogo: [] });
    expect(r).toEqual({ imagenUrl: `https://publico/${subidas[subidas.length - 1]}`, pie: 'Tenemos: ¿Cuál te llevás?' });
    expect(subidas[subidas.length - 1]).toMatch(/^carteles\/\d{4}-\d{2}\/precios-/);
    espia.mockRestore();
  });
  it('sin productos o sin respuesta (bot pausado), no hay tarjeta: va el texto', async () => {
    expect(await servicio().tarjetaDeLaRespuesta({ respuesta: 'Hola, ¿en qué te ayudo?' })).toBeNull();
    expect(await servicio().tarjetaDeLaRespuesta({ respuesta: null })).toBeNull();
    expect(await servicio().tarjetaDeLaRespuesta(null)).toBeNull();
  });
});

describe('emprolijarListado (el total nunca queda pegado al renglón)', () => {
  const { emprolijarListado } = require('./prolijo');

  it('caso ronda 2: total YA en negrita, pegado al renglón y con texto detrás', () => {
    const r = emprolijarListado(
      'Tomo el pedido:\n• 6 × Cerveza Quilmes IPA 473 cc — $2.500 c/u = $15.000 *Total: $15.000* Es el total de la mercadería; el envío va aparte.',
    );
    const lineas = r.split('\n');
    expect(lineas).toContain('• 6 × Cerveza Quilmes IPA 473 cc — $2.500 c/u = $15.000');
    expect(lineas).toContain('*Total: $15.000*');
    expect(r).toMatch(/\*Total: \$15\.000\*\n\nEs el total/);
  });

  it('no duplica la negrita cuando el total ya viene bien escrito en su línea', () => {
    const r = emprolijarListado('• Coca 1,75 L — $4.700\n\n*Total: $4.700*\n\n¿Lo confirmo?');
    expect(r).toContain('*Total: $4.700*');
    expect(r).not.toContain('**');
  });

  it('caso ronda 3: la pregunta pegada a un renglón que termina en paréntesis baja a su línea', () => {
    const r = emprolijarListado(
      'Sí, tenemos hielo:\n• Hielo Bolsa 15 kg — $9.900 (Sant Thomas)\n• Hielo Bolsa 5 kg — $5.800 (solo en Santa Inés, se compra en el mostrador) ¿Cuántas bolsas necesita?',
    );
    expect(r.split('\n')).toContain('• Hielo Bolsa 5 kg — $5.800 (solo en Santa Inés, se compra en el mostrador)');
    expect(r).toMatch(/\n\n¿Cuántas bolsas necesita\?$/);
  });

  it('caso hielo: la oración que sigue al paréntesis de un renglón completo baja a su línea', () => {
    const r = emprolijarListado(
      'De hielo tenemos:\n• Hielo Bolsa 15 kg — $9.900 (Sant Thomas) La bolsa de 5 kg ($5.800) hoy solo queda en Santa Inés.',
    );
    expect(r.split('\n')).toContain('• Hielo Bolsa 15 kg — $9.900 (Sant Thomas)');
    expect(r).toMatch(/\n\nLa bolsa de 5 kg/);
  });

  it('listado de corrido con guiones queda con viñetas, total y pregunta en sus líneas', () => {
    const r = emprolijarListado(
      'Ya cotizado: - 4 × Agua Glaciar 2 L — $2.300 c/u = $9200 - 2 × Coca Zero — $2.300 c/u = $4.600 Total: $13.800 ¿Lo confirmo?',
    );
    expect(r).toContain('• 4 × Agua Glaciar 2 L — $2.300 c/u = $9.200');
    expect(r).toContain('\n*Total: $13.800*');
    expect(r).toMatch(/\n¿Lo confirmo\?$/);
  });

  it('las líneas del pedido normalizadas las entiende la tarjeta gráfica', () => {
    const respuesta = emprolijarListado(
      'Confirmado, RET-AB12CD.\n• Fernet Branca 750 cc — 2 × $20.500 c/u = $41.000 *Total: $41.000* Se abona al retirar.',
    );
    const { leerResumenDePedido } = require('../comun/cartel-pedido');
    const r = leerResumenDePedido(respuesta);
    expect(r.renglones).toEqual([{ nombre: 'Fernet Branca 750 cc', cantidad: 2, unitario: 20500, subtotal: 41000 }]);
    expect(r.total).toBe(41000);
  });
});

describe('nombreLimpio (un nombre es un nombre o no es nada)', () => {
  const { nombreLimpio } = require('./prolijo');
  it('acepta nombres reales con tildes, apóstrofos y compuestos', () => {
    expect(nombreLimpio('Martín')).toBe('Martín');
    expect(nombreLimpio("  María  del Carmen O'Brien ")).toBe("María del Carmen O'Brien");
  });
  it('descarta la basura de markup que llegó a producción', () => {
    expect(nombreLimpio('</parameter>\n<parameter name="tipo">pickup')).toBeNull();
    expect(nombreLimpio('nombre=Juan; DROP TABLE')).toBeNull();
    expect(nombreLimpio('4 fernet')).toBeNull();
    expect(nombreLimpio('')).toBeNull();
    expect(nombreLimpio(undefined)).toBeNull();
  });
});

describe('saludo universal corto (según la hora de Buenos Aires)', () => {
  const { saludoSegunHora, saludarConBienvenida } = require('./prolijo');

  it('el saludo acompaña el reloj: día hasta las 13, tarde hasta las 20, noche después', () => {
    expect(saludoSegunHora(8)).toBe('Buen día');
    expect(saludoSegunHora(12)).toBe('Buen día');
    expect(saludoSegunHora(13)).toBe('Buenas tardes');
    expect(saludoSegunHora(19)).toBe('Buenas tardes');
    expect(saludoSegunHora(20)).toBe('Buenas noches');
    expect(saludoSegunHora(23)).toBe('Buenas noches');
  });

  // 9/10/2026 (Leandro: «más seca la charla»): el saludo es corto, sin bienvenida ni presentación
  // (desde el 10/10/2026 no pisa lo que escribe el modelo: la usan el «hola» tardío y la respuesta del área)
  it('corrige el saludo cuando el texto trae otra hora', () => {
    const r = saludarConBienvenida('Buen día. El Fernet Branca de 750 cc está $20.500. ¿Cuántas botellas necesita?', 'Buenas noches');
    expect(r).toBe('Buenas noches. El Fernet Branca de 750 cc está $20.500. ¿Cuántas botellas necesita?');
  });

  it('si el modelo no saludó, el saludo corto se antepone', () => {
    expect(saludarConBienvenida('El local abre a las 9.', 'Buenas tardes')).toBe('Buenas tardes. El local abre a las 9.');
  });

  it('la bienvenida y la presentación que escriba el modelo se sacan', () => {
    expect(saludarConBienvenida('Buenas tardes, bienvenido a O.D.B. ¿Qué necesita?', 'Buenas tardes')).toBe('Buenas tardes. ¿Qué necesita?');
    expect(saludarConBienvenida('Buen día, te damos la bienvenida a O.D.B. Soy Emilia, la asistente de la casa. Te anoto 2 Coca.', 'Buen día')).toBe('Buen día. Te anoto 2 Coca.');
  });

  it('"Hola, buen día" no queda duplicado ni suelto', () => {
    expect(saludarConBienvenida('Hola, buen día, ¿cómo le va? Todo bien por acá.', 'Buen día')).toBe('Buen día. ¿cómo le va? Todo bien por acá.');
  });

  it('un saludo solo va con una pregunta corta', () => {
    expect(saludarConBienvenida('Buenas tardes.', 'Buenas noches')).toBe('Buenas noches. ¿Qué necesitás?');
  });
});

describe('Emilia: presentación breve y adjuntos que el bot abre solo', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('la presentación "soy Emilia, la asistente de O.D.B" NO la borra el guard anti-robot', async () => {
    const { s } = servicio();
    (s as any).claude = { messages: { create: jest.fn().mockResolvedValue(respuestaClaude(
      'Buen día. Jaqueline no está disponible en este momento; soy Emilia, la asistente de O.D.B. Dígame en qué lo puedo ayudar y con gusto lo hago.',
    )) } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '3011', mensaje: 'hola, está Jacqueline?' });
    expect(r.respuesta).toContain('soy Emilia, la asistente de O.D.B');
    expect(r.respuesta).toContain('no está disponible');
  });

  it('un PDF del cliente viaja al modelo como documento (el bot lo LEE, no lo deriva)', async () => {
    const { s } = servicio();
    const crear = jest.fn().mockResolvedValue(respuestaClaude('¿Querés consultar disponibilidad del Malbec?'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({
      linea: 'pedidos', telefono: '3012', mensaje: '¿tienen algo de esta lista?',
      archivoBase64: 'JVBERi0xLjQKJcTl', mimeType: 'application/pdf',
    });
    expect(r.respuesta).toContain('Malbec');
    const contenido = crear.mock.calls[0][0].messages.at(-1).content;
    expect(Array.isArray(contenido)).toBe(true);
    expect(contenido[0]).toMatchObject({ type: 'document', source: { type: 'base64', media_type: 'application/pdf' } });
  });

  it('la vista previa de un video entra como imagen y el modelo sabe que es un video', async () => {
    const { s } = servicio();
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Recibido. Lo veo y le confirmo por acá.'));
    (s as any).claude = { messages: { create: crear } };
    await s.charla({
      linea: 'pedidos', telefono: '3013', mensaje: '',
      archivoBase64: '/9j/4AAQSkZJRg', mimeType: 'image/jpeg', vistaPreviaDeVideo: true,
    });
    const contenido = crear.mock.calls[0][0].messages.at(-1).content;
    expect(contenido[0]).toMatchObject({ type: 'image' });
    expect(contenido[1].text).toContain('VIDEO');
    expect(contenido[1].text).toContain('vista previa');
  });
});

describe('derivarPago reenvía el comprobante REAL a administración', () => {
  const cfg = { data: { derivar_pagos_a: '5491125213601', avisar_proveedores_a: null, alias_pago: 'outlet.de.bebidas' }, error: null };
  const armar = () => {
    const { s } = servicio(dbFalsa({ lineas_whatsapp: cfg }));
    const envios: any[] = [];
    (s as any).enviarPorWhatsapp = jest.fn(async (p: any) => (envios.push(p), { enviado: true }));
    (s as any).identificarCliente = jest.fn(async () => ({ existe: false }));
    return { s, envios };
  };

  it('una foto de comprobante llega como IMAGEN al WhatsApp de administración, con el texto del cliente', async () => {
    const { s, envios } = armar();
    await s.derivarPago('pedidos', '5491133344455', 'Transferencia por la factura de la semana pasada', {
      monto: 85000, tipo: 'comprobante_enviado',
      comprobanteUrl: 'https://x.supabase.co/publico/whatsapp/549/171.jpg',
      dichoPorElCliente: 'les mando el comprobante de los 85 mil',
      deQuien: 'Distribuidora Norte SRL',
    });
    expect(envios).toHaveLength(1);
    expect(envios[0].to).toBe('5491125213601');
    expect(envios[0].imagenUrl).toContain('171.jpg');
    expect(envios[0].text).toContain('85.000');
    expect(envios[0].text).toContain('les mando el comprobante de los 85 mil');
    expect(envios[0].text).not.toContain('https://'); // la foto va adjunta, no como link
  });

  it('un PDF de comprobante llega como DOCUMENTO adjunto', async () => {
    const { s, envios } = armar();
    await s.derivarPago('pedidos', '5491133344455', 'Factura del proveedor', {
      monto: 120000, tipo: 'comprobante_enviado',
      comprobanteUrl: 'https://x.supabase.co/publico/whatsapp/549/172.pdf',
      deQuien: 'Teide S.R.L.',
    });
    expect(envios[0].documentoUrl).toContain('172.pdf');
    expect(envios[0].imagenUrl).toBeUndefined();
  });

  it('una consulta sin comprobante va como texto, sin adjuntos', async () => {
    const { s, envios } = armar();
    await s.derivarPago('pedidos', '5491133344455', 'Pregunta si le llegó la transferencia', {
      tipo: 'consulta', dichoPorElCliente: '¿les llegó la plata?', deQuien: 'Laura Blanco',
    });
    expect(envios[0].imagenUrl).toBeUndefined();
    expect(envios[0].documentoUrl).toBeUndefined();
    expect(envios[0].text).toContain('¿les llegó la plata?');
  });
});

describe('candados: el bot JAMÁS dice que no puede ver/escuchar/recibir lo que mandan', () => {
  const { niegaPercepcion } = require('./prolijo');
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('el detector atrapa todas las frases que se escaparon y sus variantes', () => {
    for (const frase of [
      'Las imágenes que envió no las puedo visualizar de este lado.',
      'No cuento con la función de interpretar mensajes de audio.',
      'No dispongo de la posibilidad de reenviar archivos.',
      'No tengo acceso para abrir los archivos adjuntos.',
      'No puedo abrir lo que me mandó.',
      'Me resulta imposible reproducir la nota de voz.',
      'Este canal no permite recibir videos.',
      'Solo puedo procesar texto por este medio.',
      'Los PDF no los logro leer desde acá.',
      'Estoy imposibilitado de descargar la captura de pantalla.',
    ]) {
      expect({ frase, atrapa: niegaPercepcion(frase) }).toEqual({ frase, atrapa: true });
    }
  });

  it('no atrapa respuestas legítimas (reenvío por nitidez, un pago que no llegó)', () => {
    for (const frase of [
      '¿Me la reenvía un poco más nítida así la veo bien?',
      'El comprobante todavía no nos figura acreditado.',
      'Recibido, ya lo tengo. Lo revisa alguien de la casa.',
      'No me quedó claro el segundo renglón de la lista, ¿me lo confirma?',
    ]) {
      expect({ frase, atrapa: niegaPercepcion(frase) }).toEqual({ frase, atrapa: false });
    }
  });

  // UN SOLO CANDADO, AL FINAL (10/10/2026): se va solo la oración; si no queda nada, el texto fijo
  it('el candado: si el modelo dice «no puedo ver» y nada más, sale el texto fijo', async () => {
    const { s } = servicio();
    const crear = jest.fn().mockResolvedValue(respuestaClaude('No puedo ver la foto que mandó, discúlpeme.'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '4001', mensaje: 'hola necesito bebidas', mensajeId: undefined });
    expect(niegaPercepcion(r.respuesta)).toBe(false);
    expect(r.respuesta).toBe('Recibido. Contame qué necesitás y lo vemos.');
    // sin reescrituras
    expect(crear).toHaveBeenCalledTimes(1);
  });

  it('el candado con una lista: sale solo la oración prohibida y los renglones quedan en renglones', async () => {
    const { s } = servicio();
    const lista = '• 2 × Fernet Branca 750 cc\n• 1 × Coca Cola 2,25 L\n• 3 × Hielo 2 kg';
    (s as any).claude = { messages: { create: jest.fn().mockResolvedValue(respuestaClaude(`No puedo ver bien la foto que mandaste. Te anoto lo que me escribiste:\n${lista}\n\n¿Está completo el pedido o querés sumar algo?`)) } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '4002', mensaje: '2 fernet, 1 coca de 2,25 y 3 hielos' });
    expect(niegaPercepcion(r.respuesta)).toBe(false);
    expect(r.respuesta).toBe(`Te anoto lo que me escribiste:\n${lista}\n\n¿Está completo el pedido o querés sumar algo?`);
  });

  it('el candado con un archivo: el texto fijo y la foto se consulta en silencio con administración', async () => {
    const { s } = servicio();
    (s as any).claude = { messages: { create: jest.fn().mockResolvedValue(respuestaClaude('No puedo abrir la foto que mandaste.')) } };
    const consultar = jest.spyOn(s, 'consultarInterno').mockResolvedValue({ consultado: true, area: 'administracion', avisoPorWhatsapp: true, aviso: '' } as any);
    const r: any = await s.charla({ linea: 'pedidos', telefono: '4003', mensaje: '', archivoBase64: 'aW1hZ2Vu', mimeType: 'image/jpeg' });
    expect(r.respuesta).toBe('Recibido.');
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(consultar.mock.calls[0][2]).toBe('administracion');
  });
});

describe('memoria de adjuntos: lo que llega con el bot apagado no se pierde', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('con el bot apagado, el PDF deja su rastro con link en el historial (caso del catálogo del 1/9)', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: false }, error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
    });
    const { s } = servicio(db);
    (s as any).claude = { messages: { create: jest.fn() } };
    const r: any = await s.charla({
      linea: 'pedidos', telefono: '5491155556666', mensaje: 'Les sumamos unos doypacks',
      archivoBase64: 'JVBERi0xLjQ=', mimeType: 'application/pdf',
      archivoUrl: 'https://x.supabase.co/publico/whatsapp/549/cat.pdf',
    });
    expect(r.respuesta ?? null).toBeNull();
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    const ultimo = up.fila.mensajes.at(-1);
    expect(ultimo.role).toBe('user');
    expect(ultimo.content).toContain('Les sumamos unos doypacks');
    expect(ultimo.content).toContain('[adjunto sin leer: https://x.supabase.co/publico/whatsapp/549/cat.pdf]');
  });

  it('al retomar la charla, el adjunto pendiente se baja, viaja al modelo y queda como leído', async () => {
    const db = dbFalsa({
      bot_conversaciones: {
        data: { mensajes: [
          { role: 'user', content: 'Les sumamos unos doypacks [adjunto sin leer: https://x.supabase.co/publico/whatsapp/549/cat.pdf]' },
        ], tokens: 0, actualizado_en: new Date(Date.now() - 60_000).toISOString() }, // (3/12/2026) de hoy: dia.ts
        error: null,
      },
    });
    const { s } = servicio(db);
    const fetchViejo = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => Buffer.from('%PDF-1.4 catalogo').buffer })) as any;
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Perfecto, veo el catálogo de Almendras del Sur. Quedamos a la espera del jueves.'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491155556666', mensaje: 'pudieron ver lo que les mandé?' });
    global.fetch = fetchViejo;

    expect(r.respuesta).toContain('catálogo');
    // el turno que vio el modelo lleva el documento y la advertencia
    const msgs = crear.mock.calls[0][0].messages;
    const turno = msgs.at(-1).content;
    expect(Array.isArray(turno)).toBe(true);
    expect(turno[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
    expect(turno.at(-1).text).toContain('NO preguntes nada que esos archivos ya respondan');
    // y en la memoria guardada el adjunto quedó como leído
    const up = db.llamadas.upsert.filter((u: any) => u.tabla === 'bot_conversaciones').at(-1);
    const historialGuardado = JSON.stringify(up.fila.mensajes);
    expect(historialGuardado).toContain('[adjunto ya leído]');
    expect(historialGuardado).not.toContain('adjunto sin leer');
  });
});

describe('audios cortados: la bajada verifica el cierre del OGG y reintenta', () => {
  const { oggCompleto } = require('./ogg');
  // páginas OGG mínimas: 'OggS' + versión + header_type + granule(8) + serial(4) + seq(4) + crc(4) + nsegs(0)
  const pagina = (headerType: number) => Buffer.concat([Buffer.from('OggS'), Buffer.from([0, headerType]), Buffer.alloc(21)]);

  it('detecta el fin de stream (bit 0x04 de la última página)', () => {
    expect(oggCompleto(Buffer.concat([pagina(0x02), pagina(0x00), pagina(0x04)]))).toBe(true);
    expect(oggCompleto(Buffer.concat([pagina(0x02), pagina(0x00), pagina(0x00)]))).toBe(false);
    expect(oggCompleto(Buffer.from('no soy un ogg'))).toBe(false);
  });

  it('un archivo cortado en el medio de una página no está entero (los archivos reales del 1/9 ya no existen)', () => {
    const { estadoOgg } = require('./ogg');
    const entero = Buffer.concat([pagina(0x02), pagina(0x00), pagina(0x00)]);
    expect(estadoOgg(entero).paginasEnteras).toBe(true);
    // cortado a mitad de la tabla de la última página
    expect(estadoOgg(entero.subarray(0, entero.length - 3)).paginasEnteras).toBe(false);
  });

  it('bajarMediaWaha reintenta hasta que el OGG cierra y devuelve la versión completa', async () => {
    const cortado = Buffer.concat([pagina(0x02), pagina(0x00)]);
    const completo = Buffer.concat([pagina(0x02), pagina(0x00), pagina(0x00), pagina(0x04)]);
    const fetchViejo = global.fetch;
    let llamadas = 0;
    const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => ab(++llamadas === 1 ? cortado : completo) })) as any;
    process.env.WAHA_URL = 'https://waha';
    const falso = { log: { log: () => undefined, warn: () => undefined } };
    const r = await (BotService.prototype as any).bajarMediaWaha.call(falso, {
      media: { url: 'https://waha/api/files/x.oga', mimetype: 'audio/ogg; codecs=opus' },
    });
    global.fetch = fetchViejo;
    expect(llamadas).toBe(2);
    expect(Buffer.from(r.base64, 'base64').length).toBe(completo.length);
    expect(r.mime).toBe('audio/ogg');
  }, 20000);
});

describe('regla del dueño: las derivaciones viven adentro; las consultas se le preguntan a administración', () => {
  it('derivarAHumano avisa por la campanita del sistema y NO manda WhatsApp', async () => {
    const db = dbFalsa({ lineas_whatsapp: { data: { avisar_proveedores_a: 'jp-id' }, error: null } });
    const { s } = servicio(db);
    const wsp = jest.fn();
    (s as any).enviarPorWhatsapp = wsp;
    const r = await s.derivarAHumano('pedidos', '5491133344455', 'Pedido confirmado de 23 productos por $445.266: cargarlo desde el local', true);
    expect(r.derivada).toBe(true);
    expect(wsp).not.toHaveBeenCalled();
    const alerta = db.llamadas.insert.find((i: any) => i.tabla === 'alertas_internas');
    expect(alerta.fila.tipo).toBe('derivacion');
    expect(alerta.fila.detalle).toContain('$445.266');
  });

  it('consultarInterno registra adentro y la deja para la caja, sin WhatsApp a administración (21/11/2026; antes, decisión del 16/9)', async () => {
    const db = dbFalsa({ lineas_whatsapp: { data: { derivar_pagos_a: '5491125213601', avisar_proveedores_a: 'jp-id' }, error: null }, bot_consultas_internas: { data: { id: 'consulta-1' }, error: null } });
    const { s } = servicio(db);
    const envios: any[] = [];
    (s as any).enviarPorWhatsapp = jest.fn(async (p: any) => (envios.push(p), { enviado: true, id: 'CONS1' }));
    (s as any).identificarCliente = jest.fn(async () => ({ existe: true, nombre: 'Laura Blanco' }));
    const r: any = await (s as any).consultarInterno('pedidos', '5491133344455', 'reparto', '¿Llegamos hoy a La Providencia con el pedido?', 'Ruta 52 10001');
    expect(r.consultado).toBe(true);
    expect(r.avisoPorWhatsapp).toBe(false);
    expect(envios).toHaveLength(0);
    // campanita y notas siguen
    expect(db.llamadas.insert.some((i: any) => i.tabla === 'alertas_internas')).toBe(true);
    expect(db.llamadas.insert.some((i: any) => i.tabla === 'bot_notas_equipo')).toBe(true);
    // la consulta queda esperando la respuesta de la caja
    const pendiente = db.llamadas.insert.find((i: any) => i.tabla === 'bot_consultas_internas');
    expect(pendiente.fila).toMatchObject({ telefono_cliente: '5491133344455', enviado_a: 'caja', direccion: 'Ruta 52 10001' });
    // 6/10/2026 (consulta silenciosa): el modelo contesta lo demás y al cliente no
    // le dice nada de la consulta; si no hay nada más, no escribe
    expect(r.aviso).toMatch(/Al cliente NO le menciones nada de eso/);
    expect(r.aviso).toMatch(/Si no hay nada más que contestar, no escribas nada/);
    expect(r.yaEstaba).toBe(false);
  });
});

describe('identidad primero: sin saber de quién es la plata, no se molesta a administración', () => {
  const cfg = { data: { derivar_pagos_a: '5491125213601', avisar_proveedores_a: null }, error: null };
  const armar = () => {
    const { s } = servicio(dbFalsa({ lineas_whatsapp: cfg }));
    const envios: any[] = [];
    (s as any).enviarPorWhatsapp = jest.fn(async (p: any) => (envios.push(p), { enviado: true }));
    (s as any).identificarCliente = jest.fn(async () => ({ existe: false }));
    return { s, envios };
  };

  it('teléfono desconocido sin nombre: NO manda WhatsApp y pide preguntar de quién es', async () => {
    const { s, envios } = armar();
    const r: any = await s.derivarPago('pedidos', '5491100000027', 'Avisa que transfirió $85.000 por la factura de la semana pasada', {
      monto: 85000, tipo: 'comprobante_enviado',
    });
    expect(envios).toHaveLength(0);
    expect(r.faltaIdentidad).toBe(true);
    expect(r.aviso).toContain('de_quien');
    expect(r.aviso).toContain('NO le digas al cliente que ya está avisado');
  });

  it('comprobante CON archivo y sin nombre: pasa igual a administración (el archivo muestra quién transfirió)', async () => {
    const { s, envios } = armar();
    const r: any = await s.derivarPago('pedidos', '5491100000027', 'Mandó el comprobante de $12.000', {
      monto: 12000, tipo: 'comprobante_enviado', comprobanteUrl: 'https://x.supabase.co/publico/whatsapp/549/174.pdf',
    });
    expect(r.faltaIdentidad).toBeUndefined();
    expect(envios.length).toBeGreaterThan(0);
    expect(envios[0].text).toContain('ver comprobante adjunto');
    expect(r.aviso).toContain('"Recibido."');
  });

  it('con la identidad construida, el nombre encabeza el mensaje a administración', async () => {
    const { s, envios } = armar();
    await s.derivarPago('pedidos', '5491100000027', 'Transfirió $85.000 por la factura de la semana pasada; la factura era de $125.000: faltan $40.000', {
      monto: 85000, tipo: 'comprobante_enviado', deQuien: 'Distribuidora Norte SRL',
      comprobanteUrl: 'https://x.supabase.co/publico/whatsapp/549/173.jpg',
    });
    expect(envios).toHaveLength(1);
    expect(envios[0].text).toContain('De: Distribuidora Norte SRL');
    expect(envios[0].text).toContain('faltan $40.000');
  });

  it('el cliente YA conocido del sistema pasa sin preguntar nada', async () => {
    const { s, envios } = armar();
    (s as any).identificarCliente = jest.fn(async () => ({ existe: true, clienteId: 'c1', nombre: 'Laura Blanco' }));
    await s.derivarPago('pedidos', '5491133344455', 'Pregunta si llegó su transferencia', { tipo: 'consulta' });
    expect(envios).toHaveLength(1);
    expect(envios[0].text).toContain('De: Laura Blanco');
  });

  it('pedir el alias (quiere_pagar) no exige identidad: los datos se dan directo', async () => {
    const { s } = servicio(dbFalsa({ lineas_whatsapp: { data: { ...cfg.data, alias_pago: 'outlet.de.bebidas' }, error: null } }));
    (s as any).identificarCliente = jest.fn(async () => ({ existe: false }));
    const r: any = await s.derivarPago('pedidos', '5491100000027', 'Quiere transferir', { tipo: 'quiere_pagar' });
    expect(r.respuestaFija).toContain('outlet.de.bebidas');
  });
});

describe('el circuito del pago lo cierra el bot: administración contesta y el cliente recibe la confirmación', () => {
  const fila = { id: 'pc1', linea: 'pedidos', telefono_cliente: '5491133344455', nombre: 'Distribuidora Norte SRL', monto: 85000, waha_msg_id: 'MSG1' };
  const armar = (extra: Record<string, any> = {}) => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true, derivar_pagos_a: '5491125213601' }, error: null },
      bot_pagos_en_confirmacion: { data: [fila], error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
      ...extra,
    });
    const { s } = servicio(db);
    const envios: any[] = [];
    (s as any).enviarPorWhatsapp = jest.fn(async (p: any) => (envios.push(p), { enviado: true, id: 'X' }));
    (s as any).respondeRegistrar = jest.fn(async () => null);
    return { s, db, envios };
  };

  it('al mandar el aviso, el pago queda esperando confirmación (con el id del mensaje)', async () => {
    const { s, db } = armar();
    (s as any).identificarCliente = jest.fn(async () => ({ existe: false }));
    await s.derivarPago('pedidos', '5491133344455', 'Transfirió $85.000; faltan $40.000', {
      monto: 85000, tipo: 'comprobante_enviado', deQuien: 'Distribuidora Norte SRL',
    });
    const pendiente = db.llamadas.insert.find((i: any) => i.tabla === 'bot_pagos_en_confirmacion');
    expect(pendiente.fila.nombre).toBe('Distribuidora Norte SRL');
    expect(pendiente.fila.monto).toBe(85000);
  });

  it('administración dice "recibido ok" → el cliente recibe "recibimos tu pago… muchas gracias"', async () => {
    const { s, db, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'recibido ok' });
    expect(r.contestado).toBe(true);
    const alCliente = envios.find((e) => e.to === '5491133344455');
    expect(alCliente.text).toBe('Recibimos tu pago de $85.000. Muchas gracias.');
    const ackAdmin = envios.find((e) => e.to === '5491125213601');
    expect(ackAdmin.text).toContain('le confirmé a Distribuidora Norte SRL');
    expect(db.llamadas.update.some((u: any) => u.tabla === 'bot_pagos_en_confirmacion' && u.fila.confirmado_en)).toBe(true);
  });

  it('administración dice "no figura" → al cliente se le pide el comprobante de nuevo, sin acusarlo', async () => {
    const { s, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'no figura esa transferencia' });
    expect(r.contestado).toBe(true);
    const alCliente = envios.find((e) => e.to === '5491133344455');
    expect(alCliente.text).toContain('todavía no la encontramos acreditada');
    expect(alCliente.text).toContain('reenviás el comprobante');
  });

  // LAS TILDES Y LAS NEGACIONES (10/10/2026): con \b, «no está» y «llegó» no se reconocían y un
  // «Ok, no está acreditado» le mandaba al cliente «Recibimos tu pago»
  it('«Ok, no está acreditado» NO confirma el pago', async () => {
    const { s, envios } = armar();
    await (s as any).respuestaDeAdministracion('5491125213601', { body: 'Ok, no está acreditado' });
    const alCliente = envios.find((e) => e.to === '5491133344455');
    expect(alCliente?.text ?? '').not.toMatch(/Recibimos tu pago/);
    expect(envios.some((e) => /le confirmé/.test(String(e.text)))).toBe(false);
  });

  it('«No llegó» → al cliente se le avisa que todavía no figura', async () => {
    const { s, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'No llegó' });
    expect(r.contestado).toBe(true);
    const alCliente = envios.find((e) => e.to === '5491133344455');
    expect(alCliente.text).toContain('todavía no la encontramos acreditada');
  });

  it('«sí, llegó» confirma el pago', async () => {
    const { s, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'sí, llegó' });
    expect(r.contestado).toBe(true);
    expect(envios.find((e) => e.to === '5491133344455').text).toBe('Recibimos tu pago de $85.000. Muchas gracias.');
  });

  // (10/10/2026, revisión de la tanda 1) un pago parcial, otra cuenta, otro monto o un «ya lo veo»
  // no confirman (con las tildes reconocidas, «llegó la mitad» decía «Recibimos tu pago de $85.000»);
  // y una respuesta que no concluye le avisa a administración que al cliente no le llegó nada
  it.each([
    'ok, lo reviso', 'dale, me fijo y te digo', 'todavía no', 'listo? no sé',
    'Llegó la mitad', 'llegó $40.000', 'Llegó 40 mil nomás', 'recibí 40 mil', 'llegó incompleto', 'llegó a otra cuenta', 'Recibí la mitad',
    'Ok, ya lo veo', 'dale, ahora lo miro', 'si llega te aviso', 'ok, un momento', 'sí, en un rato te confirmo', 'Ok, pasame el nombre del titular', 'ok pero faltan 40 mil',
    'llego la mitad', 'recibido la mitad',
    'Recibido, no te preocupes', 'Llegó ok, después le mando la factura', 'Sí, acreditado. No hace falta que mande nada más', 'Ok llegó, aún no lo despachamos', 'Listo, acreditado. Después te mando la factura',
  ])('«%s» no confirma, al cliente no le llega nada y administración se entera', async (body) => {
    const { s, db, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body });
    expect(r.contestado).toBe(false);
    expect(envios.find((e) => e.to === '5491133344455')).toBeUndefined();
    expect(envios.filter((e) => e.to === '5491125213601')).toHaveLength(1);
    expect(envios.find((e) => e.to === '5491125213601').text).toMatch(/^No le dije nada a Distribuidora Norte SRL.* sobre su pago de \$85\.000\..*«llegó» o «no llegó»/);
    expect(db.llamadas.update.some((u: any) => u.tabla === 'bot_pagos_en_confirmacion' && u.fila.confirmado_en)).toBe(false);
  });

  it.each(['recibido ok', 'sí, llegó', 'Recibido 👍', 'ok', 'listo', 'llegó perfecto', 'sí, está acreditado', 'Confirmado, llegó $85.000', 'Recibido $85.000,00', 'ok, ahora sí llegó', 'sí, ya llegó', 'Llegó, todo bien'])('«%s» sigue confirmando el pago', async (body) => {
    const { s, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body });
    expect(r.contestado).toBe(true);
    expect(envios.find((e) => e.to === '5491133344455').text).toBe('Recibimos tu pago de $85.000. Muchas gracias.');
  });

  it('«Llegó, no está mal el monto» no le dice al cliente que no figura; «No está.» sí', async () => {
    const a = armar();
    await (a.s as any).respuestaDeAdministracion('5491125213601', { body: 'Llegó, no está mal el monto' });
    expect(a.envios.find((e) => e.to === '5491133344455')).toBeUndefined();
    const b = armar();
    const r: any = await (b.s as any).respuestaDeAdministracion('5491125213601', { body: 'No está.' });
    expect(r.contestado).toBe(true);
    expect(b.envios.find((e) => e.to === '5491133344455').text).toContain('todavía no la encontramos acreditada');
  });

  it('un número que NO es administración sigue su camino normal (devuelve null)', async () => {
    const { s, envios } = armar();
    const r = await (s as any).respuestaDeAdministracion('5491199887766', { body: 'recibido' });
    expect(r).toBeNull();
    expect(envios).toHaveLength(0);
  });
});

describe('campañas: respuestas clave e información vigente de la línea', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('la palabra clave contesta fija e instantánea, sin llamar al modelo', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true, notas: null }, error: null },
      bot_respuestas_clave: { data: [{ clave: 'ENTRADA', respuesta: 'Acá tenés el link para las entradas: https://passcore.net/x 🥂' }], error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491144556677', mensaje: 'Entrada' });
    expect(r.respuesta).toContain('passcore.net');
    expect(crear).not.toHaveBeenCalled();
    // con tilde y plural también
    const r2: any = await s.charla({ linea: 'pedidos', telefono: '5491144556678', mensaje: 'ENTRADAS!' });
    expect(r2.respuesta).toContain('passcore.net');
  });

  it('una frase que solo CONTIENE la palabra no dispara la respuesta fija (va al modelo)', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true }, error: null },
      bot_respuestas_clave: { data: [{ clave: 'ENTRADA', respuesta: 'link' }], error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn().mockResolvedValue(respuestaClaude('El evento es el 30/10 a las 20.'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491144556679', mensaje: '¿La entrada incluye estacionamiento?' });
    expect(crear).toHaveBeenCalled();
    expect(r.respuesta).toContain('30/10');
  });

  it('las notas de la línea entran al prompt como información vigente', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true, notas: 'ODB WINE FEST 30/10 20hs, entrada $65.000 con copón y voucher $20.000.' }, error: null },
      bot_conversaciones: { data: { mensajes: [] }, error: null },
      bot_respuestas_clave: { data: [], error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Sí, la entrada sale $65.000 e incluye el copón.'));
    (s as any).claude = { messages: { create: crear } };
    await s.charla({ linea: 'pedidos', telefono: '5491144556680', mensaje: 'cuánto sale la entrada del wine fest?' });
    const system = crear.mock.calls[0][0].system;
    expect(JSON.stringify(system)).toContain('WINE FEST 30/10');
    expect(JSON.stringify(system)).toContain('INFORMACIÓN VIGENTE');
  });
});


describe('pausa del bot por conversación (auditoría 2026-09-08)', () => {
  beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test'; });

  it('si una PERSONA pausó la charla, el bot calla del todo: no llama al modelo y guarda el mensaje en el hilo', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true }, error: null },
      bot_conversaciones: { data: { mensajes: [{ role: 'user', content: 'hola' }], bot_activo: false, atendida_por: 'u-jackie', derivada_motivo: 'Pausado desde la bandeja', derivacion_vence_en: null }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491144556677', mensaje: '¿me confirmás el precio del malbec?' });
    expect(r.respuesta ?? null).toBeNull();
    expect(crear).not.toHaveBeenCalled();
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.mensajes.at(-1)).toEqual({ role: 'user', content: '¿me confirmás el precio del malbec?' });
  });

  it('si la contestaron desde el TELÉFONO, también calla', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true }, error: null },
      bot_conversaciones: { data: { mensajes: [], bot_activo: false, atendida_por: null, derivada_motivo: 'Atendida desde el teléfono', derivacion_vence_en: new Date(Date.now() + 3600_000).toISOString() }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491144556678', mensaje: 'dale, gracias' });
    expect(r.respuesta ?? null).toBeNull();
    expect(crear).not.toHaveBeenCalled();
  });

  it('una charla pausada NO contesta nada hasta que la reactiven a mano (regla del 16/9)', async () => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: true }, error: null },
      // aunque la derivación "vencida" antes hacía volver al bot solo
      bot_conversaciones: { data: { mensajes: [], bot_activo: false, atendida_por: null, derivada_motivo: 'Cliente reclama que faltaron dos botellas', derivacion_vence_en: new Date(Date.now() - 3600_000).toISOString() }, error: null },
    });
    const { s } = servicio(db);
    const crear = jest.fn().mockResolvedValue(respuestaClaude('Tu reclamo ya está avisado al sector; te responden por acá.'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491144556679', mensaje: '¿alguna novedad?' });
    expect(crear).not.toHaveBeenCalled();
    expect(r.respuesta).toBeNull();
    expect(r.motivo).toContain('la vuelve a prender una persona');
    // el mensaje queda en el hilo para quien atiende
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.mensajes.at(-1).content).toContain('alguna novedad');
    // y nadie la "retoma" sola
    expect(db.llamadas.update.some((u: any) => u.tabla === 'bot_conversaciones' && u.fila.bot_activo === true)).toBe(false);
  });

  it('un mensaje fromMe que NO mandó el sistema pausa la charla un minuto (3/12/2026), la pausa en RESPONDE y deja lo escrito en el hilo', async () => {
    const db = dbFalsa({
      bot_envios: { data: null, error: null },
      bot_conversaciones: { data: { mensajes: [{ role: 'assistant', content: 'Buenas tardes, te damos la bienvenida a O.D.B.' }] }, error: null },
    });
    const { s } = servicio(db);
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'ID-TECLEADO', from: '5491122812200@c.us', to: '5491155556666@c.us', body: 'Hola! Soy Jackie, te lo preparo yo', timestamp: Math.floor(Date.now() / 1000) } });
    expect(r.pausada).toBe(true);
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.bot_activo).toBe(false);
    expect(up.fila.derivada_motivo).toBe('Atendida desde el teléfono');
    expect(up.fila.telefono).toBe('5491155556666');
    expect(up.fila.mensajes.at(-1).content).toContain('Soy Jackie');
    // 21/10/2026: queda marcado como escrito por una persona (el estado de la charla se lo dice al modelo)
    expect(up.fila.mensajes.at(-1).de).toBe('telefono');
    // vuelve sola al minuto (Leandro, 3/12/2026: «que vuelva al minuto que escribe Jaqui»; eran 30 desde el 16/10)
    const faltan = Date.parse(up.fila.derivacion_vence_en) - Date.now();
    expect(faltan).toBeGreaterThan(55_000);
    expect(faltan).toBeLessThanOrEqual(60_000);
  });

  // Data Next (Andrea, $757.090), 21/12/2026: Jaqui escribía desde el teléfono y el bot volvía al
  // minuto con el resumen; ningún «sí» valía y el pedido nunca entró (Leandro: «Sí, armalo»)
  it('con un pedido sin confirmar, un fromMe corre al bot 15 minutos: el pedido lo lleva ella', async () => {
    const db = dbFalsa({
      bot_envios: { data: null, error: null },
      bot_conversaciones: { data: { mensajes: [{ role: 'assistant', content: 'Total: $757.090\n¿Lo confirmo?' }] }, error: null },
      bot_cotizaciones: { data: { pedido_id: null, confirmada_en: null, creada_en: new Date(Date.now() - 60_000).toISOString() }, error: null },
    });
    const { s } = servicio(db);
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'ID-YO-REVISO', from: '5491122812200@c.us', to: '5491155556666@c.us', body: 'Yo ahora reviso todo', timestamp: Math.floor(Date.now() / 1000) } });
    expect(r.pausada).toBe(true);
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila).toMatchObject({ bot_activo: false, derivada_motivo: 'Atendida desde el teléfono' });
    const faltan = Date.parse(up.fila.derivacion_vence_en) - Date.now();
    expect(faltan).toBeGreaterThan(15 * 60_000 - 5_000);
    expect(faltan).toBeLessThanOrEqual(15 * 60_000);
  });

  it.each([
    ['ya confirmado', { pedido_id: 'ped-1', confirmada_en: new Date().toISOString(), creada_en: new Date(Date.now() - 60_000).toISOString() }],
    ['con un resumen de hace más de 3 h', { pedido_id: null, confirmada_en: null, creada_en: new Date(Date.now() - 4 * 3600_000).toISOString() }],
  ])('con el pedido %s, sigue el minuto', async (_c, cot) => {
    {
      const db = dbFalsa({
        bot_envios: { data: null, error: null },
        bot_conversaciones: { data: { mensajes: [] }, error: null },
        bot_cotizaciones: { data: cot, error: null },
      });
      const { s } = servicio(db);
      await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: `ID-${cot.creada_en}`, from: '5491122812200@c.us', to: '5491155556666@c.us', body: 'listo ya lo preparan y salen', timestamp: Math.floor(Date.now() / 1000) } });
      const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
      expect(Date.parse(up.fila.derivacion_vence_en) - Date.now()).toBeLessThanOrEqual(60_000);
    }
  });

  it('un fromMe en una charla APAGADA («Vos», derivada) la deja apagada: escribir no la prende (Leandro, 4/12/2026)', async () => {
    const db = dbFalsa({
      bot_envios: { data: null, error: null },
      bot_conversaciones: { data: { mensajes: [{ role: 'user', content: 'quiero hablar con alguien' }], bot_activo: false, derivacion_vence_en: null }, error: null },
    });
    const { s } = servicio(db);
    await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'ID-APAGADA', from: '5491122812200@c.us', to: '5491155556667@c.us', body: 'Hola, soy Jaqui, ¿en qué te ayudo?', timestamp: Math.floor(Date.now() / 1000) } });
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.mensajes.at(-1)).toMatchObject({ content: 'Hola, soy Jaqui, ¿en qué te ayudo?', de: 'telefono' });
    expect(up.fila.derivacion_vence_en).toBeUndefined();
    expect(up.fila.bot_activo).toBeUndefined();
  });

  it('un AUDIO de ella desde el teléfono se transcribe: el bot y RESPONDE saben qué dijo (Leandro, 4/12/2026)', async () => {
    const db = dbFalsa({
      bot_envios: { data: null, error: null },
      bot_conversaciones: { data: { mensajes: [{ role: 'assistant', content: 'Las 12 Coca Zero no las tengo disponibles ahora.' }], bot_activo: true, derivacion_vence_en: null }, error: null },
    });
    const { s } = servicio(db);
    (s as any).bajarMediaWaha = jest.fn(async () => ({ base64: 'AAAA', mime: 'audio/ogg', nombre: 'a.ogg' }));
    (s as any).guardarAdjuntoPrivado = jest.fn(async () => 'https://archivo/a.ogg');
    (s as any).transcribirAudio = jest.fn(async () => 'Sí hay Coca Zero, son dos packs de ocho');
    await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'ID-AUDIO-JAQUI', from: '5491122812200@c.us', to: '5491157337242@c.us', type: 'ptt', hasMedia: true, body: '', timestamp: Math.floor(Date.now() / 1000) } });
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.mensajes.at(-1)).toMatchObject({ content: '🎙️ Audio: Sí hay Coca Zero, son dos packs de ocho', de: 'telefono' });
  });

  it('un fromMe VIEJO (sincronización de historial al re-vincular) se ignora', async () => {
    const { s } = servicio(dbFalsa({ bot_envios: { data: null, error: null } }));
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'VIEJO', to: '5491155556666@c.us', body: 'respuesta de ayer', timestamp: Math.floor(Date.now() / 1000) - 3600 } });
    expect(r.ignorado).toMatch(/histórico/);
  });

  it('un fromMe al chat con uno mismo se ignora', async () => {
    const { s } = servicio(dbFalsa({ bot_envios: { data: null, error: null } }));
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'X', to: '5491122812200@c.us', body: 'nota para mí', timestamp: Math.floor(Date.now() / 1000) } }, '5491122812200');
    expect(r.ignorado).toMatch(/uno mismo/);
  });

  it('un fromMe que SÍ mandó el sistema (está en bot_envios) se ignora', async () => {
    const db = dbFalsa({ bot_envios: { data: { waha_id: 'ID-DEL-BOT' }, error: null } });
    const { s } = servicio(db);
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: true, id: 'ID-DEL-BOT', to: '5491155556666@c.us', body: 'respuesta del bot' } });
    expect(r.ignorado).toBe('lo mandamos nosotros');
    expect(db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones')).toBeUndefined();
  });

  it('un entrante duplicado por message.any no se procesa dos veces', async () => {
    const { s } = servicio(dbFalsa());
    const r: any = await s.webhookWaha({ event: 'message.any', payload: { fromMe: false, from: '5491155556666@c.us', body: 'hola' } });
    expect(r.ignorado).toMatch(/message\.any/);
  });
});


describe('consultas a administración: la respuesta vuelve al cliente (16/9/2026)', () => {
  const consulta = { id: 'c1', linea: 'pedidos', telefono_cliente: '5491133344455', nombre: 'Laura Blanco', area: 'reparto', consulta: '¿Llegan a Terra 812 hoy?', waha_msg_id: 'CONS1', enviado_a: '5491125213601' };
  const armar = (o: { consultas?: any[]; pagos?: any[]; botActivo?: boolean } = {}) => {
    const db = dbFalsa({
      lineas_whatsapp: { data: { bot_activo: o.botActivo ?? true, derivar_pagos_a: '5491125213601' }, error: null },
      bot_consultas_internas: { data: o.consultas ?? [consulta], error: null },
      bot_pagos_en_confirmacion: { data: o.pagos ?? [], error: null },
      // la charla ya tiene un mensaje del bot (si no, la respuesta va con el saludo del primer mensaje)
      bot_conversaciones: { data: { mensajes: [{ role: 'user', content: '¿Llegan a Terra 812 hoy?' }, { role: 'assistant', content: 'Te anoto la dirección.' }] }, error: null },
    });
    const { s } = servicio(db);
    const envios: any[] = [];
    (s as any).enviarPorWhatsapp = jest.fn(async (p: any) => (envios.push(p), { enviado: true, id: 'X' }));
    (s as any).respondeRegistrar = jest.fn(async () => null);
    const charla = jest.fn(async () => ({ respuesta: 'Sí, llegamos hoy a Terra 812. El envío sale $2.500.' }));
    (s as any).charla = charla;
    return { s, db, envios, charla };
  };

  it('administración responde citando: envía el texto sin ejecutar herramientas', async () => {
    const { s, db, envios, charla } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'Sí, llegamos hoy a Terra 812.', replyTo: { id: 'true_549@c.us_CONS1' } });
    expect(r.contestado).toBe(true);
    expect(charla).not.toHaveBeenCalled();
    const alCliente = envios.find((e) => e.to === '5491133344455');
    expect(alCliente.text).toBe('Sí, llegamos hoy a Terra 812.');
    expect(db.llamadas.update.some((u: any) => u.tabla === 'bot_consultas_internas' && u.fila.respondido_en)).toBe(true);
  });

  it('sin citar y con UNA sola consulta esperando, va a esa', async () => {
    const { s, envios } = armar();
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'sí, llegamos' });
    expect(r.contestado).toBe(true);
    expect(envios.some((e) => e.to === '5491133344455')).toBe(true);
  });

  it('sin citar y con VARIAS consultas esperando, no adivina: le pide a administración que cite', async () => {
    const otra = { ...consulta, id: 'c2', telefono_cliente: '5491144455566', nombre: 'Martín', consulta: '¿Tienen Rutini Malbec?', waha_msg_id: 'CONS2' };
    const { s, envios, charla } = armar({ consultas: [consulta, otra] });
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'sí' });
    expect(r.contestado).toBe(false);
    expect(charla).not.toHaveBeenCalled();
    expect(envios.some((e) => e.to === '5491133344455' || e.to === '5491144455566')).toBe(false);
    const pedido = envios.find((e) => e.to === '5491125213601');
    expect(pedido.text).toContain('CITANDO');
  });

  it('un "recibido" con un pago esperando requiere citar si también hay una consulta', async () => {
    const pago = { id: 'pc1', linea: 'pedidos', telefono_cliente: '5491177788899', nombre: 'Distribuidora Norte SRL', monto: 85000, waha_msg_id: 'PAGO1' };
    const { s, envios, charla } = armar({ pagos: [pago] });
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'recibido ok' });
    expect(r.contestado).toBe(false);
    expect(charla).not.toHaveBeenCalled();
    expect(envios.some((e) => e.to === '5491177788899')).toBe(false);
    expect(envios[0].text).toContain('CITANDO');
  });

  it('con el bot apagado guarda la respuesta y no le escribe al cliente', async () => {
    const { s, envios, charla } = armar({ botActivo: false });
    const r: any = await (s as any).respuestaDeAdministracion('5491125213601', { body: 'sí', replyTo: { id: 'CONS1' } });
    expect(r.contestado).toBe(false);
    expect(charla).not.toHaveBeenCalled();
    expect(r.motivo).toContain('bot está apagado');
    expect(envios.some((e) => e.to === '5491133344455')).toBe(false);
    // y el área se entera de que no le llegó (6/10/2026, revisión: antes, nadie)
    expect(envios.find((e) => e.to === '5491125213601')?.text).toMatch(/^No le llegó al cliente/);
  });
});

describe('banco de pruebas: auditar el bot no le escribe a administración', () => {
  it('una consulta desde un número de prueba queda registrada pero NO sale por WhatsApp', async () => {
    const db = dbFalsa({ bot_consultas_internas: { data: { id: 'c-prueba' }, error: null }, lineas_whatsapp: { data: { derivar_pagos_a: '5491125213601' }, error: null } });
    const { s } = servicio(db);
    const wsp = jest.fn();
    (s as any).enviarPorWhatsapp = wsp;
    (s as any).identificarCliente = jest.fn(async () => ({ existe: false }));
    const r: any = await (s as any).consultarInterno('pedidos', '5491100000027', 'reparto', '¿Llegan a Terra 812?', 'Terra 812');
    expect(r.consultado).toBe(true);
    expect(wsp).not.toHaveBeenCalled();
    const fila = db.llamadas.insert.find((i: any) => i.tabla === 'bot_consultas_internas');
    expect(fila.fila.enviado_a).toBe('banco-de-pruebas');
  });
});

describe('respuestas escritas desde el teléfono: también llegan a RESPONDE (16/9/2026)', () => {
  it('una respuesta tecleada en el teléfono se registra en RESPONDE como de una persona, con su id', async () => {
    const db = dbFalsa({ bot_envios: { data: null, error: null }, bot_conversaciones: { data: { mensajes: [] }, error: null } });
    const { s } = servicio(db);
    const registrar = jest.fn(async () => null);
    (s as any).respondeRegistrar = registrar;
    (s as any).resolverContactoWaha = jest.fn(async () => null);
    const r: any = await (s as any).mensajePropio({ fromMe: true, id: 'true_227208148869238@lid_ABC', to: '227208148869238@lid', body: 'Ya pagué recién', timestamp: Math.floor(Date.now() / 1000) }, '5491122812200');
    expect(r.pausada).toBe(true);
    expect(registrar).toHaveBeenCalledWith('227208148869238@lid', null, '', 'Ya pagué recién', undefined, null, { waMessageId: 'true_227208148869238@lid_ABC', humano: true });
  });

  it('lo que mandó el propio sistema (está en bot_envios) no se registra de nuevo', async () => {
    const db = dbFalsa({ bot_envios: { data: { waha_id: 'X1' }, error: null } });
    const { s } = servicio(db);
    const registrar = jest.fn(async () => null);
    (s as any).respondeRegistrar = registrar;
    const r: any = await (s as any).mensajePropio({ fromMe: true, id: 'X1', to: '5491133344455@c.us', body: 'hola', timestamp: Math.floor(Date.now() / 1000) }, '5491122812200');
    expect(r.ignorado).toBe('lo mandamos nosotros');
    expect(registrar).not.toHaveBeenCalled();
  });
});


// UN SOLO INTERRUPTOR, EL DE ODB (Leandro, 3/12/2026, «Sí, armalo»). Antes el IA/Vos de RESPONDE se
// preguntaba en cada mensaje y se copiaba acá (16/9/2026): un «Vos» viejo apagaba el bot para siempre,
// y en la línea local la app decía «IA» con el bot apagado desde el 28/10 (Vany, La Providencia 287).
describe('un solo interruptor, el de ODB (3/12/2026)', () => {
  const cerca = (iso: string, ms: number) => Math.abs(Date.parse(iso) - (Date.now() + ms)) < 5_000;
  const armar = (conv: any) => {
    const db = dbFalsa({ bot_conversaciones: { data: conv, error: null }, lineas_whatsapp: { data: { avisar_proveedores_a: null }, error: null } });
    const { s } = servicio(db);
    const rpcs: any[] = [];
    (s as any).respondeCfg = () => ({ url: 'u', key: 'k', clave: 'c' });
    (s as any).respondeRpc = jest.fn(async (fn: string, args: any) => { rpcs.push({ fn, args }); return fn === 'odb_estado_contacto' ? { modo_humano: true, bloqueado: false, existe: true } : { ok: true }; });
    (s as any).lineas = {
      principal: async () => 'pedidos', esPrincipal: async (l: string) => !l || l === 'pedidos', fila: async (l: string) => ({ linea: l }),
      config: async () => ({ avisar_proveedores_a: null }), tipo: async () => 'pedidos', deEntrada: async () => ({ linea: 'pedidos' }),
    };
    return { s, db, rpcs };
  };

  it('un «Vos» viejo en la app ya no calla al bot: en cada mensaje solo se pregunta si la persona está bloqueada', async () => {
    const { s } = armar({ bot_activo: true });
    expect((s as any).respondeModoHumano).toBeUndefined();
    expect(await (s as any).respondeBloqueado('5491133344455')).toBe(false);
  });

  it('«Vos» en la app → la charla de ODB queda APAGADA, sin plazo: no vuelve sola (Leandro, 4/12/2026)', async () => {
    const { s, db } = armar([{ telefono: '5491133344455', bot_activo: true }]);
    const r: any = await s.interruptorDesdeResponde({ whatsappId: '5491133344455', linea: 'pedidos', modoHumano: true });
    expect(r.pausada).toBe(true);
    const up = db.llamadas.update.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila).toMatchObject({ bot_activo: false, derivada_motivo: 'Pausado desde RESPONDE', derivacion_vence_en: null });
  });

  it('«Vos» con la charla ya en pausa (una persona escribiendo) no toca su plazo de un minuto', async () => {
    const { s, db } = armar([{ telefono: '5491133344455', bot_activo: false }]);
    await s.interruptorDesdeResponde({ whatsappId: '5491133344455', linea: 'pedidos', modoHumano: true });
    expect(db.llamadas.update).toHaveLength(0);
  });

  it('«IA» en la app → vuelve el bot (y retoma), sin rebotarle el aviso a la app', async () => {
    const { s } = armar([{ telefono: '227208148869238', bot_activo: false }]);
    (s as any).volverAlBot = jest.fn(async () => ({ reactivada: true }));
    await s.interruptorDesdeResponde({ whatsappId: '227208148869238@lid', linea: 'local', modoHumano: false });
    expect((s as any).volverAlBot).toHaveBeenCalledWith('local', '227208148869238', 'reactivada desde RESPONDE', { avisarAResponde: false });
  });

  it('derivar a una persona: apagada sin plazo y la app en «Vos» (se le prometió una persona; 4/12/2026)', async () => {
    const { s, db, rpcs } = armar(null);
    await s.derivarAHumano('pedidos', '227208148869238', 'Reclamo por un faltante');
    const marca = db.llamadas.update.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(marca.fila.derivacion_vence_en).toBeNull();
    expect(rpcs).toContainEqual({ fn: 'odb_interruptor', args: { p_whatsapp_id: '227208148869238@lid', p_linea: 'pedidos', p_principal: true, p_modo_humano: true, p_nombre: null } });
  });

  it('en la línea local, la app también se entera (antes quedaba en «IA» con el bot apagado)', async () => {
    const { s, rpcs } = armar(null);
    await s.derivarAHumano('local', '201953757917412', 'La clienta pide hablar con un asesor');
    expect(rpcs).toContainEqual({ fn: 'odb_interruptor', args: expect.objectContaining({ p_whatsapp_id: '201953757917412@lid', p_linea: 'local', p_principal: false, p_modo_humano: true }) });
  });

  it('"devolver al bot" desde la bandeja de ODB pone la app en «IA»', async () => {
    const { s, rpcs } = armar({ bot_activo: true });
    await s.devolverAlBot('pedidos', '5491133344455');
    expect(rpcs).toContainEqual({ fn: 'odb_interruptor', args: expect.objectContaining({ p_whatsapp_id: '5491133344455', p_modo_humano: false }) });
  });

  it('«Pausar» en la bandeja: apagada sin plazo, no vuelve sola (4/12/2026)', async () => {
    const { s, db } = armar({ bot_activo: true });
    await s.pausarBot('pedidos', '5491133344455');
    const up = db.llamadas.update.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.derivada_motivo).toBe('Pausado desde la bandeja');
    expect(up.fila.derivacion_vence_en).toBeNull();
  });

  it('contestar desde el panel: vuelve al minuto del último mensaje, como desde el teléfono (antes, para siempre y sin motivo)', async () => {
    const { s, db } = armar({ mensajes: [] });
    (s as any).enviarPorWhatsapp = jest.fn(async () => ({ enviado: true }));
    (s as any).respondeRegistrar = jest.fn(async () => null);
    await s.responderComoHumano('pedidos', '5491133344455', 'Sí, te lo mando a las 18');
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila).toMatchObject({ bot_activo: false, derivada_motivo: 'Atendida desde el panel' });
    expect(cerca(up.fila.derivacion_vence_en, 60_000)).toBe(true);
  });

  it('contestar desde el panel con un pedido sin confirmar: el bot se corre 15 minutos (21/12/2026)', async () => {
    const db = dbFalsa({
      bot_conversaciones: { data: { mensajes: [] }, error: null },
      bot_cotizaciones: { data: { pedido_id: null, confirmada_en: null, creada_en: new Date(Date.now() - 60_000).toISOString() }, error: null },
      lineas_whatsapp: { data: { avisar_proveedores_a: null }, error: null },
    });
    const { s } = servicio(db);
    (s as any).respondeCfg = () => ({ url: 'u', key: 'k', clave: 'c' });
    (s as any).respondeRpc = jest.fn(async () => ({ ok: true }));
    (s as any).lineas = { principal: async () => 'pedidos', esPrincipal: async () => true, fila: async (l: string) => ({ linea: l }), config: async () => ({}), tipo: async () => 'pedidos', deEntrada: async () => ({ linea: 'pedidos' }) };
    (s as any).enviarPorWhatsapp = jest.fn(async () => ({ enviado: true }));
    (s as any).respondeRegistrar = jest.fn(async () => null);
    await s.responderComoHumano('pedidos', '5491133344455', '¿Te sumo el Baggio?');
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila).toMatchObject({ bot_activo: false, derivada_motivo: 'Atendida desde el panel' });
    expect(cerca(up.fila.derivacion_vence_en, 15 * 60_000)).toBe(true);
  });

  it('contestar desde el panel en una charla APAGADA: sigue apagada, no se le pone el minuto (4/12/2026)', async () => {
    const { s, db } = armar({ mensajes: [], bot_activo: false, derivacion_vence_en: null });
    (s as any).enviarPorWhatsapp = jest.fn(async () => ({ enviado: true }));
    (s as any).respondeRegistrar = jest.fn(async () => null);
    await s.responderComoHumano('pedidos', '5491133344455', 'Te lo llevo yo a las 18');
    const up = db.llamadas.upsert.find((u: any) => u.tabla === 'bot_conversaciones');
    expect(up.fila.derivacion_vence_en).toBeUndefined();
    expect(up.fila.bot_activo).toBeUndefined();
    expect(up.fila.mensajes.at(-1)).toMatchObject({ content: 'Te lo llevo yo a las 18', de: 'persona' });
  });
});


describe('eco de los avisos internos: el id corto o largo de WAHA es el mismo mensaje (16/9/2026)', () => {
  it('un aviso guardado con el id CORTO no se confunde con una persona cuando el eco llega con el LARGO', async () => {
    const ids: any[] = [];
    const db = dbFalsa({ bot_envios: { data: [{ waha_id: '3EB062E4CD2EFE14B932A6' }], error: null } });
    const original = db.from.bind(db);
    db.from = (t: string) => { const b = original(t); const inOrig = b.in; b.in = (col: string, vals: any[]) => (ids.push(vals), b); return b; };
    const { s } = servicio(db);
    (s as any).respondeRegistrar = jest.fn();
    const r: any = await (s as any).mensajePropio({ fromMe: true, id: 'true_5491126600320@c.us_3EB062E4CD2EFE14B932A6', to: '5491126600320@c.us', body: 'O.D.B · Recuperar contraseña', timestamp: Math.floor(Date.now() / 1000) }, '5491122812200');
    expect(r.ignorado).toBe('lo mandamos nosotros');
    expect(ids[0]).toEqual(expect.arrayContaining(['true_5491126600320@c.us_3EB062E4CD2EFE14B932A6', '3EB062E4CD2EFE14B932A6']));
  });
});

describe('archivos mandados desde el teléfono: también se ven en RESPONDE (16/9/2026)', () => {
  it('una foto enviada desde el teléfono (eco NOWEB con `to` vacío) se guarda y se registra como imagen', async () => {
    const db: any = dbFalsa({ bot_envios: { data: null, error: null }, bot_conversaciones: { data: { mensajes: [] }, error: null } });
    db.storage = { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: 'https://x/privado/archivo?token=prueba' } }) }) };
    const { s } = servicio(db);
    (s as any).bajarMediaWaha = jest.fn(async () => ({ base64: 'AAAA', mime: 'image/jpeg', nombre: 'foto.jpg' }));
    (s as any).resolverContactoWaha = jest.fn(async () => null);
    (s as any).respondePausar = jest.fn(async () => null);
    const registrar = jest.fn(async () => null);
    (s as any).respondeRegistrar = registrar;
    const r: any = await (s as any).mensajePropio({
      fromMe: true, id: 'true_170806604746941@lid_ABC', from: '170806604746941@lid', hasMedia: true, body: '',
      _data: { key: { remoteJid: '170806604746941@lid' } }, timestamp: Math.floor(Date.now() / 1000),
    }, '5491122812200');
    expect(r.pausada).toBe(true);
    expect(registrar).toHaveBeenCalledWith('170806604746941@lid', null, '', '📷 Foto enviada', undefined,
      { tipo: 'image', url: 'https://x/privado/archivo?token=prueba' },
      { waMessageId: 'true_170806604746941@lid_ABC', humano: true });
  });
  it('canales, estados y grupos se ignoran sin contestar', async () => {
    const s: any = Object.create(BotService.prototype);
    for (const from of ['120363192235385360@newsletter', 'status@broadcast', '5491132514278-1539091510@g.us']) {
      const r: any = await s.webhookWaha({ event: 'message', payload: { id: 'x', from, body: 'TODOS LOS CAPÍTULOS YA EN YOUTUBE' } });
      expect(r.ignorado).toBe('canal, estado o grupo');
    }
  });
});

describe('Cotización comercial: presentación y stock', () => {
  function cotizador(pack = 1, pickup = true) {
    const db = dbFalsa({
      sucursales: { data: pickup ? { id: 'st', nombre: 'Saint Thomas' } : null },
      productos: { data: { id: 'p', sku: 'AGUA', nombre: 'Agua 500 ml', activo: true, unidades_pack: pack, stock: [{ sucursal_id: 'st', cantidad: 20 }, { sucursal_id: 'ines', cantidad: 50 }] } },
    });
    db.rpc = jest.fn().mockResolvedValue({ data: [{ precio_final: 1000 }] });
    return servicio(db).s;
  }
  it('18 botellas sueltas no se convierten en 3 unidades de venta', async () => {
    const s = cotizador();
    const mal = await s.cotizarPedido([{ sku: 'AGUA', cantidad: 3 }], undefined, { textoCliente: '18 botellas' });
    expect(mal.hayFaltantes).toBe(true);
    expect(mal.renglones[0].error).toBeDefined();
    const bien = await s.cotizarPedido([{ sku: 'AGUA', cantidad: 18 }], undefined, { textoCliente: '18 botellas' });
    expect(bien.total).toBe(18000);
    expect(bien.renglones[0].unidadesIndividuales).toBe(18);
  });
  it('18 botellas en packs reales de 6 son 3 unidades de venta', async () => {
    const r = await cotizador(6).cotizarPedido([{ sku: 'AGUA', cantidad: 3 }], undefined, { textoCliente: '18 botellas' });
    expect(r.total).toBe(3000);
    expect(r.hayFaltantes).toBe(false);
    expect(r.renglones[0]).toMatchObject({ unidadesPorVenta: 6, unidadesIndividuales: 18, stockDisponible: 20 });
    expect(r.renglones[0].unidad).toContain('pack de 6');
  });
  it('no redondea 7 botellas a dos packs de 6', async () => {
    const r = await cotizador(6).cotizarPedido([{ sku: 'AGUA', cantidad: 2 }], undefined, { textoCliente: '7 botellas' });
    expect(r.hayFaltantes).toBe(true);
    expect(r.renglones[0].error).toBeDefined();
  });
  it('no compara cantidades de distintos artículos entre sí', async () => {
    const r = await cotizador().cotizarPedido([{ sku: 'AGUA', cantidad: 6 }, { sku: 'OTRO', cantidad: 2 }], undefined, { textoCliente: '6 botellas de agua y 2 botellas de vino' });
    expect(r.renglones.every((r) => !r.error)).toBe(true);
    expect(r.total).toBe(8000);
  });
  it('sin sucursal de preparación no ofrece el stock de otras sucursales', async () => {
    const r = await cotizador(1, false).cotizarPedido([{ sku: 'AGUA', cantidad: 1 }]);
    expect(r.hayFaltantes).toBe(true);
    expect(r.renglones[0].stockDisponible).toBe(0);
  });
  it.each([Infinity, NaN, 0, -1])('rechaza cantidad inválida %s', async (cantidad) => {
    await expect(cotizador().cotizarPedido([{ sku: 'AGUA', cantidad }])).rejects.toThrow();
  });
});


describe('Envases ambiguos del catálogo real', () => {
  it.each(['Guolis Caja Media Docena Alfajores (6UN)', 'Negroni KIT Campari Pack x3un', 'Figacita Envasada x9UN'])('no asegura venta suelta para %s', (nombre) => {
    const { s } = servicio();
    expect((s as any).presentacionAmbigua(nombre, 1)).toBe(true);
    expect((s as any).notaUnidad(nombre, 1)).toContain('NO verificado');
  });
  it('no confunde volumen con cantidad', () => {
    const { s } = servicio();
    expect((s as any).presentacionAmbigua('Coca Cola x1.75L', 1)).toBe(false);
    expect((s as any).presentacionAmbigua('Agua x500ml', 1)).toBe(false);
  });
});


describe('Consulta pendiente: responder recién con el dato', () => {
  // 23/9/2026: antes, tras consultar, silencio total (48 clientes quedaron sin una
  // sola línea aunque hubieran preguntado otras cosas) y se pasó a un aviso. El
  // 6/10/2026 Leandro: CONSULTA SILENCIOSA. Lo demás del mensaje se contesta
  // siempre; si el cliente preguntó solo lo que se consulta, no se le manda nada
  // y la respuesta le llega cuando conteste el área.
  it('registra la consulta y, si el cliente preguntó solo eso, no le sale nada', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    const { s, db } = servicio();
    const consultar = jest.spyOn(s, 'consultarInterno').mockResolvedValue({ consultado: true, area: 'local', avisoPorWhatsapp: true, aviso: 'Esperar' });
    const crear = jest.fn().mockResolvedValue({ stop_reason: 'tool_use', content: [
      { type: 'text', text: 'Lo consulto y vuelvo a vos.' },
      { type: 'tool_use', id: 'consulta1', name: 'consultar_interno', input: { area: 'local', consulta: '¿Cuántas unidades trae el kit?' } },
    ], usage: { input_tokens: 10, output_tokens: 10 } });
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491155512345', mensaje: '¿Cuántas unidades trae el kit?', mensajeId: 'consulta-nueva' });
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(r.respuesta).toBeNull();
    expect(r.silencio).toBe(true);
  });
  it('un reintento de un mensaje silencioso no vuelve a generar alertas', async () => {
    const { s } = servicio(dbFalsa({ bot_mensajes: { data: { respuesta: '' } } }));
    const crear = jest.fn();
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491155512345', mensaje: '¿Cuántas unidades trae?', mensajeId: 'repetido' });
    expect(r.silencio).toBe(true);
    expect(crear).not.toHaveBeenCalled();
  });
  it('si WhatsApp falla conserva la consulta para el equipo', async () => {
    const db = dbFalsa({ lineas_whatsapp: { data: { derivar_pagos_a: '5491125213601' } }, bot_consultas_internas: { data: { id: 'pendiente' } } });
    const { s } = servicio(db);
    jest.spyOn(s, 'identificarCliente').mockResolvedValue({} as any);
    (s as any).enviarPorWhatsapp = jest.fn().mockRejectedValue(new Error('sin conexión'));
    const r = await s.consultarInterno('pedidos', '5491155512345', 'local', 'Contenido del kit');
    expect(r.consultado).toBe(true);
    expect(r.avisoPorWhatsapp).toBe(false);
    expect(db.llamadas.insert.some((x: any) => x.tabla === 'bot_consultas_internas')).toBe(true);
  });
});

describe('Fotos: respuesta comercial directa', () => {
  // (10/10/2026: se sacó la reescritura de «foto: no describas»: saltaba con «no se ve bien» y
  // lo reescrito salía sin saludo y sin viñetas. Lo dicen el prompt y la nota de la foto.)
  it('la nota de la foto va en el mensaje y lo que contesta el modelo sale tal cual, con una sola llamada', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    const { s } = servicio();
    const crear = jest.fn().mockResolvedValue(respuestaClaude('No se ve bien, ¿me la mandás más nítida?'));
    (s as any).claude = { messages: { create: crear } };
    const r: any = await s.charla({ linea: 'pedidos', telefono: '5491155512348', mensaje: '', archivoBase64: 'aW1hZ2Vu', mimeType: 'image/jpeg' });
    expect(r.respuesta).toBe('No se ve bien, ¿me la mandás más nítida?');
    expect(crear).toHaveBeenCalledTimes(1);
    expect(crear.mock.calls.some(([arg]) => JSON.stringify(arg.messages).includes('La cantidad visible NO es cantidad pedida'))).toBe(true);
  });
});

describe('audios mandados desde el teléfono: el rótulo no es eco del bot (2/10/2026)', () => {
  // El rótulo "🎙️ Audio enviado" es igual para todos los audios: el segundo
  // audio de una persona al mismo cliente coincidía con el primero (que quedó
  // en el historial) y se descartaba como si fuera del bot. Faltaban en
  // RESPONDE 33 de 69 audios del equipo en una semana y no pausaban el bot.
  const armar = (historial: any[]) => {
    const db = dbFalsa({ bot_envios: { data: null, error: null }, bot_conversaciones: { data: { mensajes: historial }, error: null } });
    const { s } = servicio(db);
    const registrar = jest.fn(async () => null);
    (s as any).respondeRegistrar = registrar;
    (s as any).resolverContactoWaha = jest.fn(async () => null);
    (s as any).respondePausar = jest.fn(async () => null);
    (s as any).limpiarEspera = jest.fn(async () => null);
    (s as any).bajarMediaWaha = jest.fn(async () => ({ base64: 'AAAA', mime: 'audio/ogg', nombre: 'x.oga' }));
    (s as any).guardarAdjuntoPrivado = jest.fn(async () => 'https://firmada/x.oga');
    return { s, registrar };
  };

  it('un segundo audio sin texto se registra y pausa el bot aunque el anterior tenga el mismo rótulo', async () => {
    const { s, registrar } = armar([{ role: 'assistant', content: '🎙️ Audio enviado' }]);
    const r: any = await (s as any).mensajePropio({ fromMe: true, id: 'AUD2', to: '5491133344455@c.us', hasMedia: true, type: 'ptt', media: { mimetype: 'audio/ogg; codecs=opus' }, body: '', timestamp: Math.floor(Date.now() / 1000) }, '5491122812200');
    expect(r.pausada).toBe(true);
    expect(registrar).toHaveBeenCalledWith('5491133344455', null, '', '🎙️ Audio enviado', undefined, { tipo: 'audio', url: 'https://firmada/x.oga' }, { waMessageId: 'AUD2', humano: true });
  }, 10000);

  it('una foto cuyo epígrafe es lo que el bot acaba de decir sigue contando como eco del bot', async () => {
    const { s, registrar } = armar([{ role: 'assistant', content: 'Así quedó tu pedido' }]);
    const r: any = await (s as any).mensajePropio({ fromMe: true, id: 'IMG1', to: '5491133344455@c.us', hasMedia: true, type: 'image', media: { mimetype: 'image/jpeg' }, caption: 'Así quedó tu pedido', timestamp: Math.floor(Date.now() / 1000) }, '5491122812200');
    expect(r.ignorado).toBe('coincide con lo último del bot');
    expect(registrar).not.toHaveBeenCalled();
  }, 10000);
});
