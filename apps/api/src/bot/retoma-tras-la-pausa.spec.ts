// AL VOLVER DE LA PAUSA DEL TELÉFONO, EL BOT RETOMA (Leandro, 3/12/2026: «que si Jaqui
// interrumpe una conversación al bot y sale el bot, pueda continuarla con contexto»).
// El caso: Lucas (Griller Canning) aceptó lo que le ofreció Jaqueline desde el teléfono, pidió
// el total a las 11:17, el bot volvió a las 11:47 y nadie le contestó.
import { BotService } from './bot.service';
import { HORAS_RETOMA, loQueQuedoSinContestar } from './pausa';
import { aceptaNoContestar, loQueDejoElBot } from './silencio';

process.env.ANTHROPIC_API_KEY ??= 'test';

const AHORA = Date.parse('2026-12-03T14:47:00Z'); // 11:47 en Buenos Aires
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();

const LUCAS = [
  { role: 'user', content: 'Si\nGracias' },
  { role: 'assistant', content: 'Pedido DOM-AB74CA37E843 confirmado. Total: $127.400.' },
  { role: 'assistant', content: 'Disculpa sabes que Emilia rose no hay en stock ahora', de: 'telefono', en: hace(45) },
  { role: 'assistant', content: 'Te había puesto otro producto el sistema…. Te puedo ofrecer otra opción en rose ?', de: 'telefono', en: hace(44) },
  { role: 'user', content: 'No, no. Pueden hacerme entrega de solo 2 Luigi Bosca?' },
  { role: 'assistant', content: 'Si si no hay problema', de: 'telefono', en: hace(31) },
  { role: 'user', content: 'Perfecto, pasame el total de 2 botellas de Luigi Rose por favor' },
];

describe('lo que quedó sin contestar en la pausa', () => {
  it('los mensajes del cliente después de lo último que se escribió desde el teléfono', () => {
    expect(loQueQuedoSinContestar(LUCAS, AHORA)).toEqual(['Perfecto, pasame el total de 2 botellas de Luigi Rose por favor']);
    const dos = [...LUCAS, { role: 'user', content: '📷 Foto del cliente [adjunto sin leer: https://x.supabase.co/a.jpg?token=1]' }];
    expect(loQueQuedoSinContestar(dos, AHORA)).toEqual([LUCAS.at(-1)!.content, dos.at(-1)!.content]);
  });

  it('si la persona contestó último, no hay nada que retomar', () => {
    expect(loQueQuedoSinContestar(LUCAS.slice(0, -1), AHORA)).toEqual([]);
  });

  it('si lo último de la casa lo dijo el bot (no una persona), tampoco: ese mensaje ya lo atendió el bot', () => {
    expect(loQueQuedoSinContestar([{ role: 'assistant', content: '¿Qué necesitás?' }, { role: 'user', content: 'Hola' }], AHORA)).toEqual([]);
  });

  it('lo escrito desde el teléfono hace más de unas horas ya no es «recién» (el servidor estuvo caído)', () => {
    const viejo = LUCAS.map((m) => (m.de ? { ...m, en: hace(HORAS_RETOMA * 60 + 5) } : m));
    expect(loQueQuedoSinContestar(viejo, AHORA)).toEqual([]);
    // sin la hora (lo de antes del 21/10) tampoco
    expect(loQueQuedoSinContestar(LUCAS.map((m) => (m.de ? { ...m, en: undefined } : m)), AHORA)).toEqual([]);
  });

  it('una nota de la caja al final no la escribió el cliente', () => {
    expect(loQueQuedoSinContestar([...LUCAS, { role: 'user', content: '[La caja le indicó al bot…]', de: 'caja' }], AHORA)).toEqual([]);
  });

  it('charla vacía o rota: nada', () => {
    expect(loQueQuedoSinContestar([], AHORA)).toEqual([]);
    expect(loQueQuedoSinContestar(null, AHORA)).toEqual([]);
    expect(loQueQuedoSinContestar([{ role: 'user', content: 'Hola' }], AHORA)).toEqual([]);
  });
});

// ---- el servicio, con una base falsa (mismo arnés que caja-y-bot.spec.ts) ----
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

const TEL = '152205118197570';
function servicio(db: any, { tipo = 'pedidos', activo = true }: { tipo?: string; activo?: boolean } = {}) {
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  s.lineas = {
    tipo: jest.fn(async () => tipo), config: jest.fn(async () => ({ bot_activo: activo })), principal: jest.fn(async () => 'pedidos'),
    existe: jest.fn(async () => true), activas: jest.fn(async () => []), todas: jest.fn(async () => []), etiqueta: jest.fn(async () => 'Línea pedidos'),
  };
  s.enviarConTarjeta = jest.fn(async () => ({ enviado: true }));
  s.respondeRegistrar = jest.fn(async () => null);
  return s;
}

describe('el bot retoma la charla al volver', () => {
  beforeEach(() => { jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] }); });
  afterEach(() => jest.useRealTimers());

  it('contesta lo que quedó, con lo que dijo Jaqueline delante, y lo manda por el camino de siempre', async () => {
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: LUCAS }, error: null }) });
    const s = servicio(db);
    s.charla = jest.fn(async () => ({ respuesta: 'Son 2 Luigi Bosca Rosé: $62.000 ($55.800 en efectivo o transferencia).' }));
    const r = await s.retomarDespuesDeLaPausa('pedidos', TEL);
    expect(s.charla).toHaveBeenCalledWith({
      linea: 'pedidos', telefono: TEL,
      mensaje: 'Perfecto, pasame el total de 2 botellas de Luigi Rose por favor',
      retoma: { mensajes: ['Perfecto, pasame el total de 2 botellas de Luigi Rose por favor'] },
    });
    expect(s.enviarConTarjeta).toHaveBeenCalledWith(`${TEL}@lid`, TEL, expect.objectContaining({ respuesta: expect.stringMatching(/\$62\.000/) }), 'pedidos');
    expect(s.respondeRegistrar).toHaveBeenCalledWith(`${TEL}@lid`, null, '', expect.stringMatching(/\$62\.000/));
    expect(r).toMatchObject({ retomado: true, enviado: true });
  });

  it('una foto que llegó en la pausa viaja con su enlace (un comprobante llega a cobranzas con el archivo)', async () => {
    const foto = '📷 Foto del cliente [adjunto sin leer: https://x.supabase.co/storage/v1/object/sign/bot-adjuntos/whatsapp/1/2.jpg?token=t]';
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: [...LUCAS.slice(0, -1), { role: 'user', content: foto }] }, error: null }) });
    const s = servicio(db);
    s.charla = jest.fn(async () => ({ respuesta: null, silencio: true }));
    await s.retomarDespuesDeLaPausa('pedidos', TEL);
    expect(s.charla).toHaveBeenCalledWith(expect.objectContaining({ archivoUrl: 'https://x.supabase.co/storage/v1/object/sign/bot-adjuntos/whatsapp/1/2.jpg?token=t', retoma: { mensajes: [foto] } }));
  });

  it('si el turno decide callar («gracias», algo personal para ella), no sale nada', async () => {
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: [...LUCAS.slice(0, -1), { role: 'user', content: '¡Gracias!' }] }, error: null }) });
    const s = servicio(db);
    s.charla = jest.fn(async () => ({ respuesta: null, silencio: true, motivo: 'cierre de la charla' }));
    const r = await s.retomarDespuesDeLaPausa('pedidos', TEL);
    expect(r).toMatchObject({ retomado: true, respuesta: null });
    expect(s.enviarConTarjeta).not.toHaveBeenCalled();
  });

  it('nada que retomar, línea que no es de pedidos, bot apagado o charla otra vez pausada: ni un turno', async () => {
    const conPendiente = () => ({ data: { bot_activo: true, mensajes: LUCAS }, error: null });
    for (const [s, porque] of [
      [servicio(baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: LUCAS.slice(0, -1) }, error: null }) })), 'no quedó nada sin contestar'],
      [servicio(baseFalsa({ bot_conversaciones: conPendiente }), { tipo: 'proveedores' }), 'no es una línea de pedidos'],
      [servicio(baseFalsa({ bot_conversaciones: conPendiente }), { activo: false }), 'bot apagado en la línea'],
      [servicio(baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: false, mensajes: LUCAS }, error: null }) })), 'la charla sigue pausada'],
    ] as [any, string][]) {
      s.charla = jest.fn();
      expect(await s.retomarDespuesDeLaPausa('pedidos', TEL)).toEqual({ retomado: false, motivo: porque });
      expect(s.charla).not.toHaveBeenCalled();
    }
  });

  it('de noche no (regla de 8 a 22): queda para cuando el cliente vuelva a escribir', async () => {
    jest.setSystemTime(Date.parse('2026-12-04T02:30:00Z')); // 23:30 en Buenos Aires
    const s = servicio(baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: LUCAS }, error: null }) }));
    s.charla = jest.fn();
    expect(await s.retomarDespuesDeLaPausa('pedidos', TEL)).toEqual({ retomado: false, motivo: 'fuera de horario (de 8 a 22)' });
    expect(s.charla).not.toHaveBeenCalled();
  });

  it('si WhatsApp no lo entrega, queda la nota para el equipo', async () => {
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: LUCAS }, error: null }) });
    const s = servicio(db);
    s.charla = jest.fn(async () => ({ respuesta: 'Son $62.000.' }));
    s.enviarConTarjeta = jest.fn(async () => ({ enviado: false, motivo: 'sesión caída' }));
    await s.retomarDespuesDeLaPausa('pedidos', TEL);
    expect(db.escrituras.some((e: Escritura) => e.tabla === 'bot_notas_equipo' && /retomó la charla.*sesión caída/.test(e.fila.nota))).toBe(true);
  });
});

describe('el turno que retoma (charla con retoma)', () => {
  beforeEach(() => { jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] }); });
  afterEach(() => jest.useRealTimers());

  it('si la charla cambió mientras tanto (el cliente volvió a escribir y ya se le contestó), no hace nada ni toca la charla', async () => {
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: [...LUCAS, { role: 'assistant', content: 'Son $62.000.' }] }, error: null }) });
    const s = servicio(db);
    const r = await s.charla({ linea: 'pedidos', telefono: TEL, mensaje: LUCAS.at(-1)!.content, retoma: { mensajes: [LUCAS.at(-1)!.content] } });
    expect(r).toMatchObject({ respuesta: null, silencio: true, motivo: 'retomar: la charla cambió mientras tanto' });
    expect(db.escrituras).toHaveLength(0);
  });

  it('lo que quedó se guarda UNA sola vez (sale de la memoria del turno y vuelve con lo que se decidió)', async () => {
    const hilo = [...LUCAS.slice(0, -1), { role: 'user', content: '¡Gracias!' }];
    const db = baseFalsa({ bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: hilo }, error: null }) });
    const s = servicio(db);
    const r = await s.charla({ linea: 'pedidos', telefono: TEL, mensaje: '¡Gracias!', retoma: { mensajes: ['¡Gracias!'] } });
    expect(r).toMatchObject({ respuesta: null, silencio: true });
    const guardado = db.escrituras.find((e: Escritura) => e.tabla === 'bot_conversaciones' && e.op === 'upsert');
    expect(guardado.fila.mensajes.filter((m: any) => m.content === '¡Gracias!')).toHaveLength(1);
    expect(guardado.fila.mensajes.at(-1)).toEqual({ role: 'user', content: '¡Gracias!' });
    // lo que escribió Jaqueline sigue en la charla, con su marca
    expect(guardado.fila.mensajes.filter((m: any) => m.de === 'telefono')).toHaveLength(3);
  });
});

describe('el reloj que despierta al bot', () => {
  it('después de reactivar la charla, la retoma; si no se reactivó, no', async () => {
    const vencida = { linea: 'pedidos', telefono: TEL, derivacion_vence_en: hace(1) };
    for (const [actualizadas, retoma] of [[1, true], [0, false]] as const) {
      const db = baseFalsa({
        bot_conversaciones: (op) => (op === 'update'
          ? { data: actualizadas ? [{ telefono: TEL }] : [], error: null }
          : { data: [vencida], error: null }),
      });
      const s = servicio(db);
      s.respondeMandaEn = jest.fn(async () => false);
      s.respondePausar = jest.fn(async () => undefined);
      s.retomarDespuesDeLaPausa = jest.fn(async () => ({ retomado: true }));
      await s.reanudarPausasDelTelefono();
      if (retoma) expect(s.retomarDespuesDeLaPausa).toHaveBeenCalledWith('pedidos', TEL);
      else expect(s.retomarDespuesDeLaPausa).not.toHaveBeenCalled();
    }
  });
});

describe('la pregunta que hizo Jaqueline la contesta ella', () => {
  const tel = (content: string) => ({ role: 'assistant', content, de: 'telefono', en: hace(40) });
  it('para el silencio, lo pendiente del bot no incluye lo que escribió una persona', () => {
    // Delaviuda (proveedor): Jaqueline preguntó cuándo entregan y le contestaron «Mañana o el viernes»
    expect(loQueDejoElBot([{ role: 'user', content: 'Te paso el presupuesto' }, { role: 'assistant', content: 'Recibí el presupuesto.' }, tel('Perfecto'), tel('Esto cuando entregan ?')]))
      .toEqual(['Recibí el presupuesto.']);
    expect(loQueDejoElBot([{ role: 'user', content: 'Hola' }, tel('¿Te paso la otra opción?')])).toEqual([]);
    // lo del bot sigue contando como siempre
    expect(loQueDejoElBot([{ role: 'user', content: 'Hola' }, { role: 'assistant', content: '¿Cómo lo pagás?' }])).toEqual(['¿Cómo lo pagás?']);
    // sin nada de la casa desde el último mensaje del cliente: lo último de la casa, si es del bot
    expect(loQueDejoElBot([{ role: 'assistant', content: '¿Lo confirmo?' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }])).toEqual(['¿Lo confirmo?']);
    expect(loQueDejoElBot([tel('¿Lo querés?'), { role: 'user', content: 'a' }])).toEqual([]);
  });
  it('con eso, el modelo puede callar la respuesta que es para ella', () => {
    const delBot = loQueDejoElBot([{ role: 'user', content: 'x' }, tel('Esto cuando entregan ?')]);
    expect(aceptaNoContestar('cierre', 'Ok..lo veo con mi esposo !', { botDejoPregunta: delBot.some((m) => /\?/.test(m)) })).toEqual({ ok: true });
    // y una pregunta del bot sigue sin dejarlo callar ante un «sí»
    expect(aceptaNoContestar('cierre', 'Sí', { botDejoPregunta: true }).ok).toBe(false);
  });
});
