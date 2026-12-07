// QUIÉN ESTÁ CONECTADO (Leandro, 1/12/2026: «ver qué usuarios están online, los que
// están offline, cuándo fue la última vez»). Las cuentas, sin base ni red.
import 'reflect-metadata';
import { ConexionesController } from './conexiones.module';
import { ConexionesService } from './conexiones.service';
import { aparatoValido, diaDe, estadoDePersona, minutosDeUso, pantallaLimpia, tramosDelDia, usoPorDia } from './conexiones';
import { AuthController } from '../auth/auth.controller';
import { PARA_CUALQUIER_ROL, ROLES } from '../auth/decorators';

const AHORA = Date.parse('2026-12-01T15:00:00-03:00');
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();
const fila = (aparato: string, senal: number, uso: number | null, pantalla: string | null = null) => ({
  aparato, ultima_senal: hace(senal), ultimo_uso: uso == null ? null : hace(uso), pantalla,
});
const tramo = (desde: string, hasta: string, aparato = 'computadora') => ({ aparato, desde: `${desde}:00-03:00`, hasta: `${hasta}:00-03:00` });
const horas = (tramos: { desde: string; hasta: string }[]) =>
  tramos.map((t) => [t.desde, t.hasta].map((x) => new Date(Date.parse(x) - 3 * 3_600_000).toISOString().slice(11, 16)).join('-'));

describe('cómo está cada persona', () => {
  it('en línea: abierto y lo tocó en los últimos 5 minutos', () => {
    expect(estadoDePersona([fila('computadora', 1, 4, '/caja')], AHORA)).toMatchObject({ estado: 'en_linea', aparatos: ['computadora'], pantalla: '/caja' });
  });

  it('una compu prendida sin nadie NO está en línea: «abierto, sin usar»', () => {
    expect(estadoDePersona([fila('computadora', 0, 600, '/caja')], AHORA)).toMatchObject({ estado: 'sin_usar', ultimoUso: hace(600) });
    // abierta desde antes de publicar: hay señal, pero todavía nadie la tocó
    expect(estadoDePersona([fila('computadora', 0, null)], AHORA)).toMatchObject({ estado: 'sin_usar', ultimoUso: null });
  });

  // EL SISTEMA QUEDA SIEMPRE ABIERTO (Leandro, 5/12/2026): salir del programa sin cerrarlo
  // (WhatsApp, el celular bloqueado) no lo cierra; se cierra con «Salir» o al terminar el día
  it('salió del programa sin cerrarlo (sin señal hace 40 min, hoy): sigue abierto, sin usar', () => {
    const r = estadoDePersona([fila('computadora', 300, 310, '/ventas'), fila('celular', 40, 41, '/pedidos')], AHORA);
    expect(r).toMatchObject({ estado: 'sin_usar', aparatos: ['celular', 'computadora'], pantalla: '/pedidos', salioEn: null });
  });

  it('sin señal desde ayer: desconectado, con el último aparato y pantalla que usó', () => {
    const r = estadoDePersona([fila('computadora', 1500, 1510, '/ventas'), fila('celular', 1000, 1001, '/pedidos')], AHORA);
    expect(r).toEqual({ estado: 'desconectado', ultimaSenal: hace(1000), ultimoUso: hace(1001), aparatos: ['celular'], pantalla: '/pedidos', salioEn: null });
  });

  it('tocó «Salir»: desconectado desde ahí, aunque haya entrado hoy; si vuelve a entrar, abierto otra vez', () => {
    const salio = { ...fila('celular', 20, 21, '/salon'), cerrada_en: hace(19) };
    expect(estadoDePersona([salio], AHORA)).toMatchObject({ estado: 'desconectado', salioEn: hace(19) });
    expect(estadoDePersona([{ ...salio, ultima_senal: hace(1), ultimo_uso: hace(1) }], AHORA)).toMatchObject({ estado: 'en_linea', salioEn: null });
  });

  it('los aparatos no se mezclan: celular guardado hace 4 minutos y compu sola no es «en línea»', () => {
    const r = estadoDePersona([fila('celular', 4, 4, '/salon'), fila('computadora', 0, 500, '/caja')], AHORA);
    expect(r).toMatchObject({ estado: 'sin_usar', aparatos: ['celular', 'computadora'], pantalla: '/salon', ultimoUso: hace(4) });
  });

  it('con dos aparatos en uso figuran los dos, primero el último que tocó', () => {
    const r = estadoDePersona([fila('computadora', 0, 3, '/caja'), fila('celular', 0, 1, '/pedidos')], AHORA);
    expect(r).toMatchObject({ estado: 'en_linea', aparatos: ['celular', 'computadora'], pantalla: '/pedidos' });
  });

  it('sin ninguna conexión medida: sin registro', () => {
    expect(estadoDePersona([], AHORA)).toMatchObject({ estado: 'sin_registro', ultimoUso: null, aparatos: [] });
  });

  it('los bordes: 3 minutos de señal y 5 de uso todavía cuentan; el día termina a las 0 h', () => {
    expect(estadoDePersona([fila('computadora', 3, 5)], AHORA).estado).toBe('en_linea');
    expect(estadoDePersona([fila('computadora', 3, 5.1)], AHORA).estado).toBe('sin_usar');
    expect(estadoDePersona([fila('computadora', 3.1, 3.1)], AHORA).estado).toBe('sin_usar');
    // AHORA son las 15:00: 15 h atrás son las 0:00 de hoy; un minuto más, ayer
    expect(estadoDePersona([fila('celular', 900, 900)], AHORA).estado).toBe('sin_usar');
    expect(estadoDePersona([fila('celular', 901, 901)], AHORA).estado).toBe('desconectado');
  });
});

describe('los horarios de cada día', () => {
  it('lo que se pisa entre la compu y el celular se cuenta una sola vez', () => {
    const r = tramosDelDia([tramo('2026-12-01T08:00', '2026-12-01T10:00'), tramo('2026-12-01T09:30', '2026-12-01T11:00', 'celular'), tramo('2026-12-01T15:00', '2026-12-01T15:30')], '2026-12-01');
    expect(horas(r)).toEqual(['08:00-11:00', '15:00-15:30']);
    expect(r[0].aparatos).toEqual(['computadora', 'celular']);
    expect(minutosDeUso(r)).toBe(210);
  });

  it('lo que cruza la medianoche se parte entre los dos días', () => {
    const cruza = [tramo('2026-11-30T23:50', '2026-12-01T00:20')];
    expect(minutosDeUso(tramosDelDia(cruza, '2026-11-30'))).toBe(10);
    expect(horas(tramosDelDia(cruza, '2026-12-01'))).toEqual(['00:00-00:20']);
  });

  it('el día es el de Buenos Aires: las 22:30 no son del día siguiente', () => {
    expect(diaDe(Date.parse('2026-11-30T22:30:00-03:00'))).toBe('2026-11-30');
    expect(tramosDelDia([tramo('2026-11-30T22:30', '2026-11-30T22:40')], '2026-12-01')).toEqual([]);
  });

  it('un toque suelto cuenta como un minuto, no como cero', () => {
    expect(minutosDeUso(tramosDelDia([tramo('2026-12-01T09:00', '2026-12-01T09:00')], '2026-12-01'))).toBe(1);
  });

  it('salen todos los días, de hoy para atrás, también los que no lo usó', () => {
    const r = usoPorDia([tramo('2026-11-29T10:00', '2026-11-29T11:00')], AHORA, 4);
    expect(r.map((d) => [d.dia, d.minutos])).toEqual([['2026-12-01', 0], ['2026-11-30', 0], ['2026-11-29', 60], ['2026-11-28', 0]]);
  });
});

describe('lo que se guarda', () => {
  it('de la pantalla, solo la ruta: nada de lo que va después del «?»', () => {
    expect(pantallaLimpia('/clientes?telefono=1155550000')).toBe('/clientes');
    expect(pantallaLimpia('/proveedores/5f0c-12')).toBe('/proveedores/5f0c-12');
    for (const raro of ['https://otro.com/x', 'caja', '/a<script>', `/${'x'.repeat(200)}`, '', null, undefined, {}]) expect(pantallaLimpia(raro)).toBeNull();
  });

  it('solo computadora, celular o tablet', () => {
    expect(aparatoValido('celular')).toBe('celular');
    for (const raro of ['heladera', '', undefined, ['celular']]) expect(aparatoValido(raro)).toBeNull();
  });
});

/* ------------------------------------------------------------ el servicio */

function base(tablas: Record<string, any> = {}, rpc: (nombre: string, args: any) => any = () => ({ data: null, error: null })) {
  const llamadas: [string, any][] = [];
  const db: any = {
    rpc: async (nombre: string, args: any) => { llamadas.push([nombre, args]); return rpc(nombre, args); },
    from: (tabla: string) => {
      const resultado = { data: tablas[tabla] ?? [], error: null };
      const q: any = { then: (ok: any, mal: any) => Promise.resolve(resultado).then(ok, mal) };
      for (const m of ['select', 'eq', 'gte', 'order', 'limit']) q[m] = () => q;
      q.maybeSingle = async () => ({ data: (Array.isArray(resultado.data) ? resultado.data[0] : resultado.data) ?? null, error: null });
      return q;
    },
  };
  return { db, llamadas };
}

describe('el servicio', () => {
  it('varias pestañas avisando lo mismo van una sola vez a la base; cambiar de pantalla, sí va', async () => {
    const { db, llamadas } = base();
    const s = new ConexionesService(db);
    await s.uso('u1', 'computadora', '/caja');
    await s.uso('u1', 'computadora', '/caja');
    await s.senal('u1', 'computadora');
    await s.uso('u1', 'computadora', '/ventas?x=1');
    await s.uso('u1', 'celular', '/ventas');
    expect(llamadas.map(([, a]) => [a.p_aparato, a.p_uso, a.p_pantalla])).toEqual([
      ['computadora', true, '/caja'], ['computadora', true, '/ventas'], ['celular', true, '/ventas'],
    ]);
  });

  it('sin persona o sin aparato conocido no anota nada', async () => {
    const { db, llamadas } = base();
    const s = new ConexionesService(db);
    await s.senal('', 'computadora');
    await s.senal('u1', undefined);
    expect(llamadas).toEqual([]);
  });

  it('si la base falla no rompe nada, y el próximo aviso se vuelve a intentar', async () => {
    let fallar = true;
    const { db, llamadas } = base({}, () => {
      if (fallar) throw new Error('sin conexión');
      return { data: null, error: null };
    });
    const s = new ConexionesService(db);
    jest.spyOn((s as any).log, 'warn').mockImplementation(() => undefined);
    await expect(s.senal('u1', 'celular')).resolves.toBeUndefined();
    fallar = false;
    await s.senal('u1', 'celular');
    expect(llamadas).toHaveLength(2);
  });

  it('primero los que están en línea; «lo último que hizo», solo para quien no tiene uso medido', async () => {
    jest.useFakeTimers({ now: AHORA });
    try {
      const { db, llamadas } = base({
        usuarios: [
          { id: 'ana', nombre: 'Ana', rol: 'cajero', roles: ['cajero'], sucursal: { nombre: 'Suc Sant Thomas' } },
          { id: 'beto', nombre: 'Beto', rol: 'deposito', roles: ['deposito'], sucursal: null },
          { id: 'caro', nombre: 'Caro', rol: 'op_salon', roles: ['op_salon'], sucursal: null },
        ],
        conexiones_equipo: [{ usuario_id: 'caro', ...fila('celular', 0, 1, '/salon') }, { usuario_id: 'ana', ...fila('computadora', 1500, 1510, '/caja') }],
        conexiones_tramos: [{ usuario_id: 'caro', ...tramo('2026-12-01T14:00', '2026-12-01T14:59', 'celular') }],
      }, (nombre) => (nombre === 'ultima_accion_equipo'
        ? { data: [{ usuario_id: 'beto', cuando: '2026-11-27T12:00:00Z' }, { usuario_id: 'ana', cuando: '2026-11-20T12:00:00Z' }], error: null }
        : { data: null, error: null }));
      const s = new ConexionesService(db);
      const r = await s.listar();
      expect(r.personas.map((p) => [p.id, p.estado, p.ultimaAccion])).toEqual([
        ['caro', 'en_linea', null], ['ana', 'desconectado', null], ['beto', 'sin_registro', '2026-11-27T12:00:00Z'],
      ]);
      expect(r.personas[0].hoy).toMatchObject({ minutos: 59 });
      expect(r.personas[1].hoy).toBeNull();
      // la segunda vez no recorre otra vez los 92 días
      await s.listar();
      expect(llamadas.filter(([n]) => n === 'ultima_accion_equipo')).toHaveLength(1);
    } finally { jest.useRealTimers(); }
  });

  it('los días de antes de empezar a medir no figuran como «no lo usó»', async () => {
    jest.useFakeTimers({ now: AHORA });
    try {
      const { db } = base({ usuarios: [{ id: 'x', nombre: 'Ana' }], conexiones_tramos: [tramo('2026-11-30T10:00', '2026-11-30T10:30')] });
      const r = await new ConexionesService(db).detalle('5f0c1111-2222-3333-4444-555566667777');
      expect(r.dias.map((d) => [d.dia, d.minutos])).toEqual([['2026-12-01', 0], ['2026-11-30', 30]]);
    } finally { jest.useRealTimers(); }
  });
});

describe('quién puede', () => {
  it('avisar el uso, todo el equipo (también salón y fiambrería); mirarlo, solo dueño y gerente', () => {
    expect(Reflect.getMetadata(PARA_CUALQUIER_ROL, ConexionesController.prototype.uso)).toBe(true);
    expect(Reflect.getMetadata(ROLES, ConexionesController.prototype.listar)).toEqual(['dueno', 'gerente']);
    expect(Reflect.getMetadata(ROLES, ConexionesController.prototype.detalle)).toEqual(['dueno', 'gerente']);
  });

  it('un cliente de la tienda no entra en la lista', () => {
    const uso = jest.fn();
    const c = new ConexionesController({ uso } as any);
    c.uso({ aparato: 'celular', pantalla: '/' }, { usuario: { sub: 'cliente-1', rol: 'cliente' } });
    expect(uso).not.toHaveBeenCalled();
    c.uso({ aparato: 'celular', pantalla: '/salon' }, { usuario: { sub: 'u1', rol: 'op_salon' } });
    expect(uso).toHaveBeenCalledWith('u1', 'celular', '/salon');
  });

  it('renovar la sesión anota que está abierto, sin esperar a la base; al dado de baja no', async () => {
    const senal = jest.fn(() => new Promise<void>(() => undefined)); // nunca termina
    const req = { usuario: { sub: 'u1' }, headers: { 'x-odb-aparato': 'celular' } };
    const c = new AuthController({ sesionAlDia: async () => ({ token: 't', roles: [] }) } as any, { senal } as any);
    await expect(c.sesionAlDia(req)).resolves.toEqual({ token: 't', roles: [] });
    expect(senal).toHaveBeenCalledWith('u1', 'celular');

    senal.mockClear();
    const deBaja = new AuthController({ sesionAlDia: async () => { throw new Error('de baja'); } } as any, { senal } as any);
    await expect(deBaja.sesionAlDia(req)).rejects.toThrow('de baja');
    expect(senal).not.toHaveBeenCalled();
  });
});
