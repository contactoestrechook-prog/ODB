// La pausa del teléfono vence sola (Leandro, 16/10/2026): «cuando le escribimos desde el
// teléfono, el bot se pause durante 25 o 30 minutos y después se vuelva a iniciar».
import { BotService } from './bot.service';
import { MOTIVO_TELEFONO, minutosPausaTelefono, vencePausaTelefono } from './pausa';

process.env.ANTHROPIC_API_KEY ??= 'test';

describe('cuánto dura la pausa del teléfono', () => {
  it('1 minuto por defecto (Leandro, 3/12/2026: «que vuelva al minuto que escribe Jaqui»); se puede cambiar con ODB_BOT_PAUSA_TELEFONO_MIN', () => {
    expect(minutosPausaTelefono({})).toBe(1);
    expect(minutosPausaTelefono({ ODB_BOT_PAUSA_TELEFONO_MIN: '25' })).toBe(25);
    // un valor roto no deja al bot pausado para siempre ni lo despierta en el acto
    expect(minutosPausaTelefono({ ODB_BOT_PAUSA_TELEFONO_MIN: 'x' })).toBe(1);
    expect(minutosPausaTelefono({ ODB_BOT_PAUSA_TELEFONO_MIN: '0' })).toBe(1);
    expect(minutosPausaTelefono({ ODB_BOT_PAUSA_TELEFONO_MIN: '99999' })).toBe(1);
  });
  it('vence un minuto después del último mensaje desde el teléfono', () => {
    const t = Date.parse('2026-10-16T15:00:00Z');
    expect(vencePausaTelefono(t, {})).toBe('2026-10-16T15:01:00.000Z');
  });
});

// base falsa: guarda lo que se le pide a cada tabla y contesta lo que se le cargue
function base(conversaciones: any[], actualizadas = 1, pausada: any = { bot_activo: false, derivada_motivo: MOTIVO_TELEFONO, esperando_desde: '2026-10-16T15:29:00+00:00' }) {
  const llamadas: { tabla: string; op: string; filtros: [string, string, any][]; datos?: any }[] = [];
  const db: any = {
    from: (tabla: string) => {
      const ll: any = { tabla, op: 'select', filtros: [] as any[] };
      llamadas.push(ll);
      const q: any = {
        select: () => q,
        update: (datos: any) => { ll.op = 'update'; ll.datos = datos; return q; },
        upsert: (datos: any) => { ll.op = 'upsert'; ll.datos = datos; return Promise.resolve({ error: null }); },
        eq: (c: string, v: any) => { ll.filtros.push(['eq', c, v]); return q; },
        not: (c: string, o: string, v: any) => { ll.filtros.push(['not', c, `${o} ${v}`]); return q; },
        lte: (c: string, v: any) => { ll.filtros.push(['lte', c, v]); return q; },
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: tabla === 'bot_conversaciones' ? pausada : null, error: null }),
        then: (ok: any, mal: any) => Promise.resolve(
          ll.op === 'update' ? { data: Array.from({ length: actualizadas }, () => ({ telefono: 'x' })), error: null } : { data: conversaciones, error: null },
        ).then(ok, mal),
      };
      return q;
    },
    rpc: jest.fn(),
  };
  return { db, llamadas };
}

function servicio(db: any, { responde = true }: { responde?: boolean | null } = {}) {
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  s.lineas = { principal: jest.fn(async () => 'pedidos'), esPrincipal: jest.fn(async (l: string) => !l || l === 'pedidos') };
  s.respondeCfg = jest.fn(() => (responde === null ? null : { url: 'u', key: 'k', clave: 'c' }));
  s.respondeRpc = jest.fn(async () => (responde ? { ok: true } : null));
  // lo que pasa después de reactivar (retomar lo que quedó) se prueba en retoma-tras-la-pausa.spec.ts
  s.retomarDespuesDeLaPausa = jest.fn(async () => ({ retomado: false }));
  return s;
}

// TODA PAUSA VENCE SOLA (Leandro, 3/12/2026, «Sí, armalo»): antes el reloj miraba solo las del
// teléfono y las demás (panel, «Vos», derivación, archivo) quedaban apagadas para siempre.
describe('el reloj que despierta al bot', () => {
  const vencida = { linea: 'pedidos', telefono: '104570256634038', derivacion_vence_en: '2026-10-16T15:30:00+00:00' };

  it('busca TODAS las pausas ya vencidas, no solo las del teléfono', async () => {
    const { db, llamadas } = base([]);
    await servicio(db).reanudarPausasVencidas();
    const busca = llamadas.find((l) => l.op === 'select')!;
    expect(busca.filtros).toEqual(expect.arrayContaining([['eq', 'bot_activo', false], ['not', 'derivacion_vence_en', 'is null']]));
    expect(busca.filtros.find((f) => f[0] === 'lte')?.[1]).toBe('derivacion_vence_en');
    expect(busca.filtros.some((f) => f[1] === 'derivada_motivo')).toBe(false);
  });

  it('vencida: vuelve en ODB (si el plazo no se corrió) y después se copia a la app, sin tocar el silencio del contacto', async () => {
    const { db, llamadas } = base([vencida]);
    const s = servicio(db);
    await s.reanudarPausasVencidas();
    const upd = llamadas.find((l) => l.op === 'update' && l.tabla === 'bot_conversaciones')!;
    expect(upd.datos).toMatchObject({ bot_activo: true, derivacion_vence_en: null, derivada_motivo: `${MOTIVO_TELEFONO} · el bot volvió solo` });
    expect(upd.filtros).toEqual(expect.arrayContaining([['eq', 'derivacion_vence_en', vencida.derivacion_vence_en], ['eq', 'bot_activo', false]]));
    expect(s.respondeRpc).toHaveBeenCalledWith('odb_interruptor', { p_whatsapp_id: '104570256634038@lid', p_linea: 'pedidos', p_principal: true, p_modo_humano: false, p_nombre: null });
    expect(llamadas.some((l) => l.tabla === 'bot_contactos' && l.op !== 'select')).toBe(false);
  });

  it('una derivación o un «Vos» vencido vuelve igual, con su motivo y la marca', async () => {
    const { db, llamadas } = base([vencida], 1, { bot_activo: false, derivada_motivo: 'La clienta pide hablar con un asesor humano', esperando_desde: null });
    await servicio(db).reanudarPausasVencidas();
    const upd = llamadas.find((l) => l.op === 'update' && l.tabla === 'bot_conversaciones')!;
    expect(upd.datos.derivada_motivo).toBe('La clienta pide hablar con un asesor humano · el bot volvió solo');
  });

  it('si RESPONDE no contesta, igual vuelve acá: el interruptor es el de ODB', async () => {
    const { db, llamadas } = base([vencida]);
    await servicio(db, { responde: false }).reanudarPausasVencidas();
    expect(llamadas.some((l) => l.op === 'update' && l.tabla === 'bot_conversaciones')).toBe(true);
  });

  it('si alguien volvió a escribir en el medio (el plazo se corrió), no vuelve, no toca la app ni retoma', async () => {
    const { db } = base([vencida], 0);
    const s = servicio(db);
    await s.reanudarPausasVencidas();
    expect(s.respondeRpc).not.toHaveBeenCalled();
    expect(s.retomarDespuesDeLaPausa).not.toHaveBeenCalled();
  });

  it('en la línea local también se copia a la app, con su línea (antes la app decía «IA» con el bot apagado)', async () => {
    const { db } = base([{ ...vencida, linea: 'local' }]);
    const s = servicio(db);
    await s.reanudarPausasVencidas();
    expect(s.respondeRpc).toHaveBeenCalledWith('odb_interruptor', expect.objectContaining({ p_linea: 'local', p_principal: false, p_modo_humano: false }));
  });

  it('después de volver, retoma con la espera del cliente y el motivo de la pausa', async () => {
    const { db } = base([vencida]);
    const s = servicio(db);
    await s.reanudarPausasVencidas();
    expect(s.retomarDespuesDeLaPausa).toHaveBeenCalledWith('pedidos', vencida.telefono, { esperandoDesde: '2026-10-16T15:29:00+00:00', motivoPausa: MOTIVO_TELEFONO });
  });
});
