import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import {
  AVISO_SE_ARMA_A_PEDIDO, contestadasDeLoMismo, decidirRepregunta, esArmadoAPedido, llegoOSeLeIndico,
  notaDeLaCajaParaElBot, problemaDeLaIndicacion, respuestasDeLaCajaParaElBot, resultadoAlBotParaLaCaja,
} from './caja-y-bot';
import { ENVIADO_A_CAJA } from './consultas-caja';
import { mismaConsulta, temaDeConsulta } from './prolijo';
import { autorDe } from '../pedidos/charla-a-pedido';
import { pareceIndicacionParaElBot } from '../../../admin/app/lib/indicacion-bot';

// LA CAJA Y EL BOT SE ENTIENDEN (Leandro, 28/11/2026: «Sí, las cuatro»). El caso: Alexandra
// (línea pedidos) pidió «dos picadas chicas sin roquefort» para retirar a las 14 en Saint
// Thomas. Las picadas tienen stock 0 (se arman a pedido): el bot no las pudo cotizar y le
// preguntó a la caja TRES veces en 7 minutos. Jaqueline contestó las tres y sus palabras le
// llegaron a la clienta tal cual («Sobre las dos picadas chicas: si m, confírmalo»). El bot
// no las veía (contestada, la consulta desaparecía; en la charla quedaba como dicho por él).
// Ningún pedido.

process.env.ANTHROPIC_API_KEY ??= 'test';

const TEL = '151861604687997';
const TEMA = 'las dos picadas chicas';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
// las tres consultas reales del 28/11 (la más nueva primero, como las lee el servicio)
const CONTESTADAS = [
  { id: 'cfd3afcc', tema: TEMA, area: 'local', respondido_en: hace(2), consulta: 'Alexandra confirmó 2 picadas chicas (jamón crudo, jamón natural, quesos varios, salame, sin queso azul/roquefort por alergia), retiro hoy 14 hs en Saint Thomas. Las picadas no figuran con stock en el catálogo: ¿cómo se registra el pedido y cuál es el precio?', respuesta_admin: 'Las picadas salen $44500 cu', mensaje_cliente: 'Las picadas salen $44500 cu', para_el_bot: false },
  { id: '1185e0e5', tema: TEMA, area: 'local', respondido_en: hace(4), consulta: 'Alexandra pide 2 picadas chicas para retirar hoy ~14 hs por Saint Thomas. SIN queso azul/roquefort (alérgicos). No encuentro picada chica en catálogo con stock: ¿se puede preparar, con qué composición y precio?', respuesta_admin: 'Si m, confírmalo', mensaje_cliente: 'Sobre las dos picadas chicas: si m, confírmalo', para_el_bot: false },
  { id: 'e4ae26a4', tema: TEMA, area: 'local', respondido_en: hace(7), consulta: 'Alexandra pide 2 picadas chicas, sin queso roquefort. No hay picada chica en el catálogo con stock: ¿se arman a pedido, qué llevan, precio y cuándo se retiran?', respuesta_admin: 'Ok perfecto. Avísanos que son sin queso azul', mensaje_cliente: 'Sobre las dos picadas chicas: Ok perfecto. Avísanos que son sin queso azul', para_el_bot: false },
];

describe('pieza 1 · lo que se arma a pedido no depende del stock', () => {
  it('solo cuenta la marca de la base', () => {
    expect(esArmadoAPedido({ se_arma_a_pedido: true })).toBe(true);
    expect(esArmadoAPedido({ se_arma_a_pedido: false })).toBe(false);
    expect(esArmadoAPedido(null)).toBe(false);
    expect(AVISO_SE_ARMA_A_PEDIDO).toMatch(/No le preguntes a la caja/);
  });

  it('la migración: registrar_movimiento no toca el stock de lo que se arma a pedido, «chica» = Combo Picada Box, para_el_bot', () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-picadas-a-pedido-caja-al-bot.sql'), 'utf8');
    const funcion = sql.slice(sql.indexOf('create or replace function public.registrar_movimiento'), sql.indexOf('end $function$'));
    const atajo = funcion.indexOf('se_arma_a_pedido');
    expect(atajo).toBeGreaterThan(0);
    // el atajo va ANTES de tocar el stock y del control de «Stock insuficiente»
    expect(atajo).toBeLessThan(funcion.indexOf('update stock'));
    expect(atajo).toBeLessThan(funcion.indexOf('Stock insuficiente'));
    expect(sql).toMatch(/where sku = 'L3652'/);
    expect(sql).toMatch(/add column if not exists para_el_bot boolean not null default false/);
  });
});

describe('pieza 2 · el bot ve lo que contestó la caja', () => {
  it('con las tres respuestas de Jaqueline, el bot las tiene en el estado de la charla', () => {
    const linea = respuestasDeLaCajaParaElBot(CONTESTADAS, temaDeConsulta);
    expect(linea).toMatch(/^La caja YA contestó/);
    expect(linea).toContain('«Las picadas salen $44500 cu»');
    expect(linea).toContain('«Si m, confírmalo»');
    expect(linea).toContain(`sobre «${TEMA}»`);
    expect(linea).toMatch(/no lo vuelvas a consultar/);
    expect(linea).toMatch(/cotizar_pedido/);
  });

  it('lo que la caja le indicó al bot va marcado como para él (el cliente no lo vio)', () => {
    const linea = respuestasDeLaCajaParaElBot([{ tema: TEMA, respuesta_admin: 'Sí, confirmalo', para_el_bot: true }], temaDeConsulta);
    expect(linea).toContain('TE INDICÓ A VOS (el cliente no lo vio): «Sí, confirmalo»');
  });

  it('sin respuestas, nada; y van como mucho las tres más nuevas', () => {
    expect(respuestasDeLaCajaParaElBot([], temaDeConsulta)).toBe('');
    const muchas = [1, 2, 3, 4].map((n) => ({ tema: `el tema ${n}`, respuesta_admin: `respuesta ${n}` }));
    const linea = respuestasDeLaCajaParaElBot(muchas, temaDeConsulta);
    expect(linea).toContain('respuesta 3');
    expect(linea).not.toContain('respuesta 4');
  });

  it('una respuesta retenida (charla en pausa) no cuenta: el cliente nunca la vio', () => {
    expect(llegoOSeLeIndico({ mensaje_cliente: null, para_el_bot: false })).toBe(false);
    expect(llegoOSeLeIndico({ mensaje_cliente: 'Sobre el roquefort: sí.' })).toBe(true);
    expect(llegoOSeLeIndico({ mensaje_cliente: null, para_el_bot: true })).toBe(true);
  });

  it('en la charla, lo que escribió la caja es de una persona (no del bot ni del cliente)', () => {
    expect(autorDe({ role: 'assistant', content: 'Sobre las dos picadas chicas: si m, confírmalo', de: 'caja' })).toBe('persona');
    expect(autorDe({ role: 'user', content: '[La caja le indicó al bot…]', de: 'caja' })).toBe('persona');
    expect(autorDe({ role: 'user', content: 'Confirmo' })).toBe('cliente');
    expect(autorDe({ role: 'assistant', content: 'Anotado' })).toBe('bot');
  });
});

describe('pieza 3 · lo que la caja ya contestó no se vuelve a preguntar', () => {
  const nueva = { consulta: 'Alexandra confirmó 2 picadas chicas: ¿cómo se registra el pedido y cuál es el precio?', tema: TEMA };

  it('la tercera consulta de Alexandra era sobre lo mismo que las dos contestadas', () => {
    const mismas = contestadasDeLoMismo(nueva, CONTESTADAS.slice(1), (n, c) => mismaConsulta(n, c, 'Alexandra'));
    expect(mismas.map((c) => c.id)).toEqual(['1185e0e5', 'e4ae26a4']);
  });

  it('otro tema no se junta', () => {
    expect(contestadasDeLoMismo({ consulta: '¿Llegan a Pilar el sábado?', tema: 'el envío a Pilar' }, CONTESTADAS, (n, c) => mismaConsulta(n, c, 'Alexandra'))).toEqual([]);
  });

  it('sin decir qué falta, no se abre otra: el bot recibe lo que dijo la caja', () => {
    const d = decidirRepregunta([CONTESTADAS[1]], '');
    expect(d.abrir).toBe(false);
    if (!d.abrir) {
      expect(d.aviso).toMatch(/^NO se abrió otra consulta/);
      expect(d.aviso).toContain('«Si m, confírmalo»');
      expect(d.aviso).toMatch(/en `falta` cuál es/);
    }
  });

  it('con `falta`, una sola repregunta, y la caja ve lo que ya había contestado', () => {
    const d = decidirRepregunta([CONTESTADAS[1]], 'el precio');
    expect(d.abrir).toBe(true);
    if (d.abrir) expect(d.consulta('¿Cuánto salen?')).toBe('¿Cuánto salen?\n(Ya contestaron: «Si m, confírmalo». Falta: el precio)');
  });

  it('un tema ya repreguntado no se consulta más, aunque diga qué falta (Alexandra tuvo tres)', () => {
    const d = decidirRepregunta(CONTESTADAS.slice(1), 'el precio');
    expect(d.abrir).toBe(false);
    if (!d.abrir) expect(d.aviso).toMatch(/no se consulta más/);
  });
});

describe('pieza 4 · la caja le habla al bot', () => {
  it('la indicación va entera entre corchetes: para las reglas del turno no hay texto del cliente', () => {
    const nota = notaDeLaCajaParaElBot('Si m, confírmalo', TEMA);
    // así lo limpia el turno (textoDelCliente): no queda nada que parezca un «sí» del cliente
    expect(nota.replace(/\[[^\]]*\]/g, ' ').trim()).toBe('');
    expect(nota).toContain('«Si m, confírmalo»');
    expect(nota).toContain(`sobre ${TEMA}`);
    expect(nota).toMatch(/el pedido lo confirma el cliente, nunca la caja/);
    // sin «?»: el turno cuenta las preguntas del cliente por los signos
    expect(nota).not.toContain('?');
  });

  it('los corchetes que escriba la caja no rompen la nota', () => {
    const nota = notaDeLaCajaParaElBot('salen [44.500] c/u', null);
    expect(nota.replace(/\[[^\]]*\]/g, ' ').trim()).toBe('');
    expect(nota).toContain('«salen (44.500) c/u»');
  });

  it('una indicación vacía o larguísima no se acepta', () => {
    expect(problemaDeLaIndicacion('  ')).toMatch(/Escribí qué tiene que hacer el bot/);
    expect(problemaDeLaIndicacion('x'.repeat(1001))).toMatch(/muy larga/);
    // a diferencia de «Al cliente», acá las órdenes al bot son justamente lo que va
    expect(problemaDeLaIndicacion('decile al bot que sí, confirmalo')).toBeNull();
  });

  it('la caja ve qué le escribió el bot, o que no escribió, o que no salió', () => {
    expect(resultadoAlBotParaLaCaja({ respuesta: 'Son 2 × $44.500 = $89.000. ¿Lo confirmo?', enviado: true }, 'Alexandra'))
      .toEqual({ ok: true, texto: 'El bot le escribió a Alexandra: «Son 2 × $44.500 = $89.000. ¿Lo confirmo?»' });
    expect(resultadoAlBotParaLaCaja({ respuesta: '' }, 'Alexandra').texto).toMatch(/no le escribió nada a Alexandra/);
    const noSalio = resultadoAlBotParaLaCaja({ respuesta: 'Hola', enviado: false, motivo: 'WAHA 422' }, 'Alexandra');
    expect(noSalio.ok).toBe(false);
    expect(noSalio.texto).toMatch(/WhatsApp no lo mandó \(WAHA 422\)/);
  });

  it('la ventana pregunta antes de mandarle al cliente algo que es para el bot', () => {
    expect(pareceIndicacionParaElBot('Si m, confírmalo')).toBe(true);
    expect(pareceIndicacionParaElBot('Decile que sí')).toBe(true);
    expect(pareceIndicacionParaElBot('cargalo a nombre de Alexandra')).toBe(true);
    expect(pareceIndicacionParaElBot('Las picadas salen $44500 cu')).toBe(false);
    expect(pareceIndicacionParaElBot('Ok perfecto. Avísanos que son sin queso azul')).toBe(false);
    expect(pareceIndicacionParaElBot('Sí, se puede preparar para las 14')).toBe(false);
  });

  it('la ventana tiene «Al cliente» y «Al bot», y el puente del panel sabe de «al-bot»', () => {
    const ADMIN = join(__dirname, '../../../admin/app');
    const ventana = readFileSync(join(ADMIN, 'ui/AvisoPreguntaCliente.tsx'), 'utf8');
    expect(ventana).toContain("enviar('al-bot', p)");
    expect(ventana).toContain("'Al bot'");
    expect(ventana).toContain("'Al cliente'");
    expect(ventana).toContain('pareceIndicacionParaElBot(texto)');
    const puente = readFileSync(join(ADMIN, 'api/consultas-cliente/route.ts'), 'utf8');
    expect(puente).toContain('/bot/consultas-caja/${id}/al-bot');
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

const CONSULTA_ABIERTA = {
  id: 'nueva-1', linea: 'pedidos', telefono_cliente: TEL, nombre: 'Alexandra', area: 'local', tema: TEMA,
  consulta: '¿se puede preparar y a qué precio?', enviado_a: ENVIADO_A_CAJA, gestion_version: 2,
  respondido_en: null, respuesta_admin: null, creado_en: hace(1), archivo_url: null, insistio_en: null,
};

function servicio(db: any, cfg: any = { bot_activo: true }) {
  const s: any = new BotService(db, { sucursalPickup: jest.fn(async () => ({ id: 'suc-st' })) } as any, {} as any, {} as any, {} as any);
  s.lineas = { config: jest.fn(async () => cfg), principal: jest.fn(async () => 'pedidos'), activas: jest.fn(async () => []), etiqueta: jest.fn(async () => 'Línea pedidos'), existe: jest.fn(async () => true) };
  s.enviarPorWhatsapp = jest.fn(async () => ({ enviado: true, id: 'W' }));
  s.enviarConTarjeta = jest.fn(async () => ({ enviado: true }));
  s.respondeRegistrar = jest.fn(async () => null);
  s.nombreDeContacto = jest.fn(async () => 'Alexandra');
  s.identificarCliente = jest.fn(async () => null);
  return s;
}

describe('«Al bot» en el servicio', () => {
  it('toma la pregunta y la cierra en el mismo paso, el bot da un turno con la indicación y le escribe él', async () => {
    let toma: { fila?: any; filtros: any[] } = { filtros: [] };
    const db = baseFalsa({
      bot_consultas_internas: (op, ctx) => {
        if (op === 'select') return { data: CONSULTA_ABIERTA, error: null };
        if (op === 'update' && ctx.fila?.para_el_bot) { toma = { fila: ctx.fila, filtros: ctx.filtros }; return { data: [{ id: CONSULTA_ABIERTA.id }], error: null }; }
        return { data: null, error: null };
      },
      bot_conversaciones: () => ({ data: { bot_activo: true }, error: null }),
    });
    const s = servicio(db);
    s.charla = jest.fn(async () => ({ respuesta: 'Perfecto: 2 × Combo Picada Box $44.500 c/u = $89.000, sin queso azul ni roquefort. ¿Lo confirmo?' }));
    s.llevarRespuestaDeConsulta = jest.fn();
    const r = await s.indicarAlBotDesdeLaCaja(CONSULTA_ABIERTA.id, 'Si m, confírmalo', 'jaqui');

    expect(r.ok).toBe(true);
    expect(r.texto).toMatch(/^El bot le escribió a Alexandra: «Perfecto: 2 × Combo Picada Box/);
    // la toma: con para_el_bot y respondido_en juntos (el reintento de entregas nunca la manda al cliente)
    expect(toma.fila).toMatchObject({ respuesta_admin: 'Si m, confírmalo', para_el_bot: true, respondida_por: 'jaqui' });
    expect(toma.fila.respondido_en).toBeTruthy();
    expect(filtro(toma, 'is', 'respuesta_admin')?.[2]).toBeNull();
    expect(filtro(toma, 'is', 'respondido_en')?.[2]).toBeNull();
    // el turno del bot, con la indicación y sin mensaje del cliente
    expect(s.charla).toHaveBeenCalledWith({ linea: 'pedidos', telefono: TEL, deLaCaja: { texto: 'Si m, confírmalo', tema: TEMA } });
    // lo que sale es lo del bot, por su camino de siempre (con tarjeta); lo de la caja, nunca
    expect(s.enviarConTarjeta).toHaveBeenCalledWith(`${TEL}@lid`, TEL, expect.objectContaining({ respuesta: expect.stringMatching(/^Perfecto/) }), 'pedidos');
    expect(s.llevarRespuestaDeConsulta).not.toHaveBeenCalled();
    expect(s.enviarPorWhatsapp).not.toHaveBeenCalled();
  });

  it('con la charla en pausa no hay turno: queda anotada y la caja se entera', async () => {
    const db = baseFalsa({
      bot_consultas_internas: (op) => (op === 'select' ? { data: CONSULTA_ABIERTA, error: null } : { data: [{ id: CONSULTA_ABIERTA.id }], error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: false }, error: null }),
    });
    const s = servicio(db);
    s.charla = jest.fn();
    const r = await s.indicarAlBotDesdeLaCaja(CONSULTA_ABIERTA.id, 'salen $44.500 c/u', 'jaqui');
    expect(r.ok).toBe(false);
    expect(r.texto).toMatch(/^No le llegó: la charla la atiende una persona.*Quedó anotada en su charla/);
    expect(s.charla).not.toHaveBeenCalled();
    expect(db.escrituras.some((e: Escritura) => e.tabla === 'bot_notas_equipo' && /salen \$44\.500/.test(e.fila.nota))).toBe(true);
  });

  it('si otra caja ya la contestó, el bot no da ningún turno', async () => {
    const db = baseFalsa({ bot_consultas_internas: (op) => (op === 'select' ? { data: CONSULTA_ABIERTA, error: null } : { data: [], error: null }) });
    const s = servicio(db);
    s.charla = jest.fn();
    expect(await s.indicarAlBotDesdeLaCaja(CONSULTA_ABIERTA.id, 'confirmalo', 'u')).toEqual({ ok: false, texto: 'Ya la contestó otra persona.' });
    expect(s.charla).not.toHaveBeenCalled();
  });

  it('si el bot no puede seguir, queda la nota y la caja lo sabe', async () => {
    const db = baseFalsa({
      bot_consultas_internas: (op) => (op === 'select' ? { data: CONSULTA_ABIERTA, error: null } : { data: [{ id: CONSULTA_ABIERTA.id }], error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: true }, error: null }),
    });
    const s = servicio(db);
    s.charla = jest.fn(async () => { throw new Error('se cayó'); });
    const r = await s.indicarAlBotDesdeLaCaja(CONSULTA_ABIERTA.id, 'confirmalo', 'u');
    expect(r).toEqual({ ok: false, texto: 'El bot no pudo seguir la charla. Quedó anotado en su charla: escribile vos desde RESPONDE.' });
    expect(db.escrituras.some((e: Escritura) => e.tabla === 'bot_notas_equipo' && /confirmalo/.test(e.fila.nota))).toBe(true);
  });

  it('una indicación para el bot nunca le llega al cliente tal cual (ni por el reintento de entregas)', async () => {
    const db = baseFalsa();
    const s = servicio(db);
    const r = await s.llevarRespuestaDeConsulta({ ...CONSULTA_ABIERTA, para_el_bot: true }, 'Si m, confírmalo', '', true);
    expect(r).toEqual({ contestado: false, motivo: 'era una indicación para el bot: no va al cliente' });
    expect(db.escrituras).toHaveLength(0);
    expect(s.enviarPorWhatsapp).not.toHaveBeenCalled();
  });

  it('lo que «Al cliente» le manda queda en la charla marcado como de la caja', async () => {
    const db = baseFalsa({
      bot_consultas_internas: () => ({ data: null, error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: [{ role: 'user', content: 'Confirmo' }, { role: 'assistant', content: 'Anotado' }] }, error: null }),
    });
    db.rpc = jest.fn(async () => ({ data: [{ id: CONSULTA_ABIERTA.id, envio_iniciado_en: null }], error: null }));
    const s = servicio(db);
    const r = await s.llevarRespuestaDeConsulta(CONSULTA_ABIERTA, 'Las picadas salen $44500 cu', '', true);
    expect(r.contestado).toBe(true);
    const hilo = db.escrituras.find((e: Escritura) => e.tabla === 'bot_conversaciones' && e.op === 'upsert');
    expect(hilo.fila.mensajes.at(-1)).toMatchObject({ role: 'assistant', content: 'Las picadas salen $44500 cu', de: 'caja' });
  });
});

describe('consultar_interno con un tema que la caja ya contestó', () => {
  const conContestadas = (contestadas: any[]) => baseFalsa({
    bot_consultas_internas: (op, ctx) => {
      if (op === 'insert') return { data: { id: 'nueva' }, error: null };
      if (op !== 'select') return { data: null, error: null };
      // consultasContestadas pide respondido_en no nulo; consultasAbiertas, nulo
      return filtro(ctx, 'not', 'respondido_en') ? { data: contestadas, error: null } : { data: [], error: null };
    },
  });

  it('no se abre otra: el bot recibe lo que dijo la caja', async () => {
    const db = conContestadas(CONTESTADAS.slice(1));
    const s = servicio(db);
    const r = await s.consultarInterno('pedidos', TEL, 'local', 'Alexandra confirmó 2 picadas chicas: ¿cómo se registra el pedido y cuál es el precio?', '', undefined, TEMA, { noRepetirContestada: true });
    expect(r).toMatchObject({ consultado: false, yaContestada: true, consulta_id: '1185e0e5' });
    expect(r.aviso).toContain('«Si m, confírmalo»');
    expect(db.escrituras.filter((e: Escritura) => e.tabla === 'bot_consultas_internas' && e.op === 'insert')).toHaveLength(0);
  });

  it('con `falta` y una sola contestada, se repregunta una vez con lo que ya dijo la caja', async () => {
    const db = conContestadas([CONTESTADAS[2]]);
    const s = servicio(db);
    s.insertarAlerta = jest.fn(async () => null);
    const r = await s.consultarInterno('pedidos', TEL, 'local', '¿Cuánto salen?', '', undefined, TEMA, { noRepetirContestada: true, falta: 'el precio' });
    expect(r.consultado).toBe(true);
    const alta = db.escrituras.find((e: Escritura) => e.tabla === 'bot_consultas_internas' && e.op === 'insert');
    expect(alta.fila.consulta).toBe('¿Cuánto salen?\n(Ya contestaron: «Ok perfecto. Avísanos que son sin queso azul». Falta: el precio)');
  });

  it('los reclamos y los pagos (sin noRepetirContestada) siguen como siempre', async () => {
    const db = conContestadas(CONTESTADAS);
    const s = servicio(db);
    s.insertarAlerta = jest.fn(async () => null);
    const r = await s.consultarInterno('pedidos', TEL, 'administracion', 'El cliente reclama por plata: «me cobraron dos veces las picadas»', '', undefined, TEMA);
    expect(r.consultado).toBe(true);
  });
});

describe('cotizar una picada sin stock', () => {
  it('la Combo Picada Box con stock 0 entra en el total y alcanza', async () => {
    const db = baseFalsa({
      sucursales: () => ({ data: { id: 'suc-st', nombre: 'Suc Sant Thomas' }, error: null }),
      productos: () => ({ data: { id: 'p-box', sku: 'L3652', nombre: 'Combo Picada Box', activo: true, unidades_pack: 1, vendido_por_peso: false, se_arma_a_pedido: true, categoria: { nombre: 'Picadas' }, stock: [{ cantidad: 0, sucursal_id: 'suc-st' }] }, error: null }),
    });
    const s = servicio(db);
    s.preciosDelCliente = jest.fn(async () => [{ producto_id: 'p-box', precio_final: 44500 }]);
    const r: any = await s.cotizarPedido([{ sku: 'L3652', cantidad: 2 }], TEL);
    expect(r.total).toBe(89000);
    expect(r.hayFaltantes).toBe(false);
    expect(r.renglones[0]).toMatchObject({ sku: 'L3652', cantidad: 2, alcanzaElStock: true, seArmaAPedido: true, renglon: '2 × $44.500 c/u = $89.000' });
    expect(r.renglones[0].aviso).toBeUndefined();
  });

  it('lo que no se arma a pedido sigue dependiendo del stock', async () => {
    const db = baseFalsa({
      sucursales: () => ({ data: { id: 'suc-st', nombre: 'Suc Sant Thomas' }, error: null }),
      productos: () => ({ data: { id: 'p-vino', sku: 'L1', nombre: 'Vino', activo: true, unidades_pack: 1, vendido_por_peso: false, se_arma_a_pedido: false, categoria: { nombre: 'Vinos' }, stock: [{ cantidad: 0, sucursal_id: 'suc-st' }] }, error: null }),
    });
    const s = servicio(db);
    s.preciosDelCliente = jest.fn(async () => [{ producto_id: 'p-vino', precio_final: 10000 }]);
    const r: any = await s.cotizarPedido([{ sku: 'L1', cantidad: 2 }], TEL);
    expect(r.total).toBe(0);
    expect(r.renglones[0].alcanzaElStock).toBe(false);
  });
});

describe('buscar una picada sin stock', () => {
  it('la picada aparece para ofrecer (no «SIN STOCK — no ofrecer») y trae el aviso', async () => {
    const db = baseFalsa({
      categorias: () => ({ data: [], error: null }),
      sucursales: () => ({ data: { nombre: 'Suc Sant Thomas' }, error: null }),
      productos: () => ({ data: [{ id: 'p-box', sku: 'L3652', es_alcohol: false, unidades_pack: 1, vendido_por_peso: false, unidades_vendidas: 3, se_arma_a_pedido: true, categoria: { nombre: 'Picadas' } }], error: null }),
    });
    const s = servicio(db);
    s.catalogo = { consultarStock: jest.fn(async () => ({ items: [{ sku: 'L3652', nombre: 'Combo Picada Box', total: 0, sucursales: [{ sucursal: 'Suc Sant Thomas', cantidad: 0 }] }] })) };
    s.preciosDelCliente = jest.fn(async () => [{ producto_id: 'p-box', precio_final: 44500 }]);
    const r: any = await s.buscarProductos('picada chica', () => undefined, TEL);
    expect(r.items.map((i: any) => i.sku)).toEqual(['L3652']);
    expect(r.items[0]).toMatchObject({ seArmaAPedido: true, precio: 44500 });
    expect(r.sinStock).toBeUndefined();
    expect(r.seArmanAPedido).toBe(AVISO_SE_ARMA_A_PEDIDO);
  });
});
