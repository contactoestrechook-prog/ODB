// Ráfagas de WhatsApp (8/10/2026): el bot espera 60 s desde el último mensaje
// (tope 3 minutos desde el primero) y contesta UNA vez con todo junto.
// 11/12/2026: la respuesta no sale antes de los 75 s del último mensaje.
import { esperaDeRafaga, msHastaContestar, msHastaPoderMandar, cierraLaRafaga, juntarRafaga } from './espera-rafaga';
import { BotService } from './bot.service';

describe('espera-rafaga: cuentas', () => {
  it('60 s de silencio, tope de 3 minutos y la respuesta sale a los 75 s; lo manda el código (Leandro, 11/12/2026)', () => {
    expect(esperaDeRafaga({})).toEqual({ esperaMs: 60_000, topeMs: 180_000, demoraMs: 75_000 });
    // la variable vieja del servidor (estaba en 30) ya no cambia nada
    expect(esperaDeRafaga({ ODB_BOT_ESPERA_SEG: '30', ODB_BOT_ESPERA_MAX_SEG: '90' })).toEqual({ esperaMs: 60_000, topeMs: 180_000, demoraMs: 75_000 });
    // solo las pruebas contestan al instante
    expect(esperaDeRafaga({ ODB_BOT_SIN_ESPERA: '1' })).toEqual({ esperaMs: 0, topeMs: 0, demoraMs: 0 });
  });
  it('no se manda antes de los 75 s del último mensaje del cliente', () => {
    expect(msHastaPoderMandar(1_000_000, 1_000_000 + 68_000, 75_000)).toBe(7_000);
    expect(msHastaPoderMandar(1_000_000, 1_000_000 + 75_000, 75_000)).toBe(0);
    expect(msHastaPoderMandar(1_000_000, 1_000_000 + 90_000, 75_000)).toBe(0);
    expect(msHastaPoderMandar(undefined, 5, 75_000)).toBe(0);
    expect(msHastaPoderMandar(1_000_000, 1_000_000, 0)).toBe(0);
  });
  it('espera desde el último mensaje, sin pasar el tope desde el primero', () => {
    expect(msHastaContestar(0, 0, 60_000, 90_000)).toBe(60_000);
    expect(msHastaContestar(0, 20_000, 60_000, 90_000)).toBe(60_000);
    expect(msHastaContestar(0, 50_000, 60_000, 90_000)).toBe(40_000);
    expect(msHastaContestar(0, 95_000, 60_000, 90_000)).toBe(0);
  });
  it('un segundo archivo cierra la ráfaga', () => {
    expect(cierraLaRafaga([{ telefono: '1', archivoBase64: 'x' }], { telefono: '1', archivoBase64: 'y' })).toBe(true);
    expect(cierraLaRafaga([{ telefono: '1', mensaje: 'hola' }], { telefono: '1', archivoBase64: 'y' })).toBe(false);
  });
  it('Los Talas: los cinco mensajes en un solo turno, en orden y con el id del último', () => {
    const msjs = ['6 BIDONES DE AGUA', '15 PACK DE VILLAVICENCIO DE 500', '1 PACK DE 6 DE LECHE PROTEIN', 'Buen dia les dejo un pedido para el lote 15 de los talas', 'Saludooos'];
    const j = juntarRafaga(msjs.map((m, i) => ({ linea: 'pedidos', telefono: '255477590057085', mensaje: m, mensajeId: `id${i}` })));
    expect(j.mensaje).toBe(msjs.join('\n'));
    expect(j.mensajeId).toBe('id4');
    expect(j.linea).toBe('pedidos');
    expect(j.archivoBase64).toBeUndefined();
  });
  it('una foto con texto antes y después viaja con todos los textos', () => {
    const j = juntarRafaga([
      { telefono: '1', mensaje: 'te paso el comprobante' },
      { telefono: '1', mensaje: '', archivoBase64: 'AAA', mimeType: 'image/jpeg', archivoUrl: 'u' },
      { telefono: '1', mensaje: 'es de ayer', mensajeId: 'z' },
    ]);
    expect(j).toMatchObject({ mensaje: 'te paso el comprobante\nes de ayer', archivoBase64: 'AAA', mimeType: 'image/jpeg', archivoUrl: 'u', mensajeId: 'z' });
  });
  it('un audio en la ráfaga marca el turno como de audio', () => {
    expect(juntarRafaga([{ telefono: '1', mensaje: 'hola' }, { telefono: '1', mensaje: 'quiero 2 cocas', deAudio: true }]).deAudio).toBe(true);
  });
});

describe('charlaWhatsapp: una sola respuesta por ráfaga', () => {
  const armar = () => {
    const bot: any = Object.create(BotService.prototype);
    bot.rafagas = new Map();
    bot.log = { log: () => undefined, warn: () => undefined, error: () => undefined };
    bot.charla = jest.fn(async (dto: any) => ({ respuesta: `Te anoto: ${dto.mensaje.replace(/\n/g, ' | ')}` }));
    return bot;
  };
  const antes = { ...process.env };
  beforeEach(() => { jest.useFakeTimers(); delete process.env.ODB_BOT_SIN_ESPERA; });
  afterEach(() => { jest.useRealTimers(); process.env = { ...antes }; });

  it('Los Talas: 5 mensajes en 14 s → charla una vez, a los 60 s del último, y solo el último lleva la respuesta', async () => {
    const bot = armar();
    const tiempos = [0, 0, 0, 11_000, 14_000];
    const textos = ['6 BIDONES DE AGUA', '15 PACK DE VILLAVICENCIO DE 500', '1 PACK DE 6 DE LECHE PROTEIN', 'les dejo un pedido para el lote 15 de los talas', 'Saludooos'];
    const promesas: Promise<any>[] = [];
    let t = 0;
    for (let i = 0; i < textos.length; i++) {
      jest.advanceTimersByTime(tiempos[i] - t); t = tiempos[i];
      promesas.push(bot.charlaWhatsapp({ linea: 'pedidos', telefono: '255477590057085@lid', mensaje: textos[i], mensajeId: `m${i}` }, true));
    }
    jest.advanceTimersByTime(59_000);
    expect(bot.charla).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1_000);
    expect(bot.charla).toHaveBeenCalledTimes(1);
    expect(bot.charla.mock.calls[0][0].mensaje).toBe(textos.join('\n'));
    const r = await Promise.all(promesas);
    expect(r.slice(0, 4).every((x) => x.respuesta === null && x.agrupado)).toBe(true);
    expect(r[4].respuesta).toContain('6 BIDONES DE AGUA');
  });

  it('si el cliente sigue escribiendo, contesta recién a los 3 minutos del primero', async () => {
    const bot = armar();
    const p: Promise<any>[] = [];
    for (let s = 0; s <= 80; s += 20) {
      p.push(bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: `msj ${s}` }, true));
      jest.advanceTimersByTime(20_000);
    }
    // van 100 s escribiendo: antes (tope de 90 s) ya le había contestado
    expect(bot.charla).toHaveBeenCalledTimes(0);
    for (let s = 100; s <= 160; s += 20) {
      p.push(bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: `msj ${s}` }, true));
      jest.advanceTimersByTime(20_000);
    }
    // van 180 s: el tope de 3 minutos disparó
    expect(bot.charla).toHaveBeenCalledTimes(1);
    await Promise.all(p);
  });

  it('dos chats distintos no se mezclan', async () => {
    const bot = armar();
    const a = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'a' }, true);
    const b = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '222', mensaje: 'b' }, true);
    jest.advanceTimersByTime(60_000);
    expect(bot.charla).toHaveBeenCalledTimes(2);
    expect((await a).respuesta).toContain('a');
    expect((await b).respuesta).toContain('b');
  });

  it('sin agrupar (barrido) o en las pruebas contesta al instante', async () => {
    const bot = armar();
    await bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'x' }, false);
    expect(bot.charla).toHaveBeenCalledTimes(1);
    process.env.ODB_BOT_SIN_ESPERA = '1';
    await bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'y' }, true);
    expect(bot.charla).toHaveBeenCalledTimes(2);
  });

  it('un segundo archivo contesta la ráfaga anterior y empieza otra', async () => {
    const bot = armar();
    const f1 = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'foto 1', archivoBase64: 'A' }, true);
    const f2 = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'foto 2', archivoBase64: 'B' }, true);
    expect(bot.charla).toHaveBeenCalledTimes(1);
    expect((await f1).respuesta).toContain('foto 1');
    jest.advanceTimersByTime(60_000);
    expect(bot.charla).toHaveBeenCalledTimes(2);
    expect((await f2).respuesta).toContain('foto 2');
  });

  it('si la charla falla, el último recibe el error y los anteriores quedan sin respuesta', async () => {
    const bot = armar();
    bot.charla = jest.fn(async () => { throw new Error('sin crédito'); });
    const a = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'a' }, true);
    const b = bot.charlaWhatsapp({ linea: 'pedidos', telefono: '111', mensaje: 'b' }, true);
    jest.advanceTimersByTime(60_000);
    await expect(b).rejects.toThrow('sin crédito');
    expect((await a).respuesta).toBeNull();
  });
});

describe('esperarLaDemora: la respuesta sale a los 75 s del último mensaje del cliente (11/12/2026)', () => {
  const armar = () => {
    const bot: any = Object.create(BotService.prototype);
    bot.ultimoDelCliente = new Map();
    return bot;
  };
  const antes = { ...process.env };
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(Date.parse('2026-12-11T15:00:00Z')); delete process.env.ODB_BOT_SIN_ESPERA; });
  afterEach(() => { jest.useRealTimers(); process.env = { ...antes }; });
  const listo = (p: Promise<any>) => { let ok = false; p.then(() => { ok = true; }); return () => ok; };

  it('si la armó a los 68 s, la guarda hasta los 75', async () => {
    const bot = armar();
    bot.anotarMensajeDelCliente('5491100000001', { timestamp: Math.floor(Date.now() / 1000) });
    jest.advanceTimersByTime(68_000);
    const salio = listo(bot.esperarLaDemora('5491100000001@c.us'));
    await jest.advanceTimersByTimeAsync(6_000);
    expect(salio()).toBe(false);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(salio()).toBe(true);
  });

  it('si el cliente escribe mientras la guarda, vuelve a contar 75 s desde ese mensaje', async () => {
    const bot = armar();
    bot.anotarMensajeDelCliente('111', { timestamp: Math.floor(Date.now() / 1000) });
    jest.advanceTimersByTime(65_000);
    const salio = listo(bot.esperarLaDemora('111'));
    await jest.advanceTimersByTimeAsync(5_000); // a los 70 s escribe otra vez
    bot.anotarMensajeDelCliente('111', { timestamp: Math.floor(Date.now() / 1000) });
    await jest.advanceTimersByTimeAsync(10_000); // pasaron los 75 del primero
    expect(salio()).toBe(false);
    await jest.advanceTimersByTimeAsync(65_000); // 75 s del segundo
    expect(salio()).toBe(true);
  });

  it('cuenta desde la hora de WhatsApp del mensaje, y lo viejo (barrido) no frena', async () => {
    const bot = armar();
    bot.anotarMensajeDelCliente('111', { timestamp: Math.floor(Date.now() / 1000) - 600 });
    const salio = listo(bot.esperarLaDemora('111'));
    await jest.advanceTimersByTimeAsync(0);
    expect(salio()).toBe(true);
  });

  it('un mensaje anterior que llega tarde no corre la hora hacia atrás', () => {
    const bot = armar();
    const ahora = Math.floor(Date.now() / 1000);
    bot.anotarMensajeDelCliente('111', { timestamp: ahora });
    bot.anotarMensajeDelCliente('111', { timestamp: ahora - 30 });
    expect(bot.ultimoDelCliente.get('111')).toBe(ahora * 1000);
  });

  it('nunca guarda más de 90 s (el barrido retoma a los 6 minutos)', async () => {
    const bot = armar();
    bot.anotarMensajeDelCliente('111', { timestamp: Math.floor(Date.now() / 1000) });
    const salio = listo(bot.esperarLaDemora('111'));
    // el cliente escribe cada 10 s sin parar
    for (let i = 0; i < 8; i++) {
      await jest.advanceTimersByTimeAsync(10_000);
      bot.anotarMensajeDelCliente('111', { timestamp: Math.floor(Date.now() / 1000) });
    }
    await jest.advanceTimersByTimeAsync(5_000);
    expect(salio()).toBe(false); // 85 s
    await jest.advanceTimersByTimeAsync(5_000);
    expect(salio()).toBe(true); // 90 s
  });

  it('sin mensaje anotado (charla de prueba, caja con cliente quieto) sale en el acto', async () => {
    const bot = armar();
    const salio = listo(bot.esperarLaDemora('999'));
    await jest.advanceTimersByTimeAsync(0);
    expect(salio()).toBe(true);
  });
});
