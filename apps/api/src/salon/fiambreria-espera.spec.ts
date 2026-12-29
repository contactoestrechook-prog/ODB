import { readFileSync } from 'fs';
import { join } from 'path';
import { ROLES } from '../auth/decorators';
import { abreEseDia, cuandoSuena, esperaSuDia, suenaDesde, vaEnLaVentana } from './fiambreria-espera';
import { SalonController } from './salon.controller';
import { SalonService } from './salon.service';

// Leandro, 21/12/2026: la alarma de fiambrería espera hasta el día de la entrega («Sí, armalo»)
const ST = '229906e6-df69-48eb-b027-2b57fefb89fe';
const SI = 'f117af1b-538d-4889-bbc2-e004a4a29048';
const SUCURSALES = [
  { id: ST, abre: '08:00:00', horario_por_dia: { '0': { cierra: '20:00' } as any } },
  { id: SI, abre: '08:30:00', horario_por_dia: { '0': { abre: '09:00', cierra: '14:00' } as any } },
];
const t = (s: string) => Date.parse(`${s}:00-03:00`);
const iso = (s: string) => new Date(t(s)).toISOString();
/** DOM-0419E11E5CF5: entró el lunes 21 a las 14:57 para el martes 22 */
const OSCAR = { creado_en: iso('2026-12-21T14:57'), entrega_fecha: '2026-12-22', sucursal_id: ST };

describe('la alarma de fiambrería espera al día de la entrega', () => {
  it('el caso real: no suena cuando entra ni de noche; suena desde que abre el local ese día', () => {
    expect(suenaDesde(OSCAR, SUCURSALES)?.getTime()).toBe(t('2026-12-22T08:00'));
    expect(esperaSuDia(OSCAR, SUCURSALES, t('2026-12-21T14:57'))).toBe(true);
    expect(esperaSuDia(OSCAR, SUCURSALES, t('2026-12-22T00:01'))).toBe(true);
    expect(esperaSuDia(OSCAR, SUCURSALES, t('2026-12-22T07:59'))).toBe(true);
    expect(esperaSuDia(OSCAR, SUCURSALES, t('2026-12-22T08:00'))).toBe(false);
    expect(cuandoSuena(OSCAR, SUCURSALES)).toBe('el martes 22/12 a las 08:00');
  });

  it('ante la duda, suena apenas entra: para hoy, sin fecha, fecha pasada o que no se entiende', () => {
    for (const entrega_fecha of ['2026-12-21', null, undefined, '', '2026-12-20', 'mañana', '2026-13-45']) {
      expect(suenaDesde({ ...OSCAR, entrega_fecha }, SUCURSALES)).toBeNull();
      expect(esperaSuDia({ ...OSCAR, entrega_fecha }, SUCURSALES, t('2026-12-21T14:57'))).toBe(false);
    }
    // el que entra a la madrugada para ese mismo día no espera a que abra
    expect(esperaSuDia({ ...OSCAR, creado_en: iso('2026-12-22T00:30') }, SUCURSALES, t('2026-12-22T00:31'))).toBe(false);
  });

  it('el día es el de Buenos Aires: lo que entra a las 22 (ya es mañana en UTC) para mañana, espera', () => {
    expect(esperaSuDia({ ...OSCAR, creado_en: iso('2026-12-21T22:30') }, SUCURSALES, t('2026-12-21T22:31'))).toBe(true);
  });

  it('a qué hora abre: la de su sucursal y ese día; sin sucursal, la primera; sin horarios, las 8', () => {
    expect(abreEseDia('2026-12-22', SI, SUCURSALES)).toBe('08:30');
    expect(abreEseDia('2026-12-27', SI, SUCURSALES)).toBe('09:00'); // domingo
    expect(abreEseDia('2026-12-27', ST, SUCURSALES)).toBe('08:00'); // el domingo solo cambia el cierre
    expect(abreEseDia('2026-12-22', null, SUCURSALES)).toBe('08:00');
    expect(abreEseDia('2026-12-22', ST, [])).toBe('08:00');
  });

  it('no se pierde: el que entró hace días está en la ventana todo el día de la entrega', () => {
    const jueves = { creado_en: iso('2026-12-18T11:55'), entrega_fecha: '2026-12-24' };
    expect(vaEnLaVentana(jueves, false, t('2026-12-24T08:00'))).toBe(true);
    expect(vaEnLaVentana(jueves, false, t('2026-12-24T20:00'))).toBe(true);
    // lo de siempre: sin tomar y de más de 12 h, si no es para hoy, no va
    expect(vaEnLaVentana({ ...jueves, entrega_fecha: null }, false, t('2026-12-19T10:00'))).toBe(false);
    // lo que tomé no queda en verde hasta el día de la entrega: 12 h desde que lo tomé
    const tomado = { ...jueves, fiambreria_en: iso('2026-12-18T12:01') };
    expect(vaEnLaVentana(tomado, true, t('2026-12-18T20:00'))).toBe(true);
    expect(vaEnLaVentana(tomado, true, t('2026-12-20T10:00'))).toBe(false);
    expect(vaEnLaVentana({ ...jueves, fiambreria_en: iso('2026-12-24T08:05') }, true, t('2026-12-24T12:00'))).toBe(true);
  });
});

describe('lo que suena y lo que espera, desde el servidor', () => {
  const picada = [{ producto_id: 'x', cantidad: 2, producto: { sku: 'P', nombre: 'Combo Picada Box', categoria: { nombre: 'Fiambres' } } }];
  const PEDIDOS = [
    { id: 'oscar', qr_retiro: 'DOM-0419E11E5CF5', canal: 'domicilio', estado: 'recibido', items: picada, ...OSCAR },
    { id: 'hoy', qr_retiro: 'PICKUP-HOY', canal: 'pickup', estado: 'recibido', items: picada, creado_en: iso('2026-12-21T14:50'), entrega_fecha: '2026-12-21', sucursal_id: ST },
    { id: 'sin-fecha', qr_retiro: 'PICKUP-SF', canal: 'pickup', estado: 'recibido', items: picada, creado_en: iso('2026-12-21T14:40'), entrega_fecha: null, sucursal_id: ST },
    { id: 'jueves', qr_retiro: 'PICKUP-JUE', canal: 'pickup', estado: 'recibido', items: picada, creado_en: iso('2026-12-18T11:55'), entrega_fecha: '2026-12-24', sucursal_id: ST },
    { id: 'mio', qr_retiro: 'PICKUP-MIO', canal: 'pickup', estado: 'en_preparacion', items: picada, creado_en: iso('2026-12-21T10:00'), entrega_fecha: '2026-12-23', fiambreria_por: 'yo', fiambreria_en: iso('2026-12-21T10:05'), sucursal_id: ST },
    { id: 'bebidas', qr_retiro: 'DOM-BEB', canal: 'domicilio', estado: 'recibido', items: [{ cantidad: 1, producto: { nombre: 'Coca', categoria: { nombre: 'Gaseosas' } } }], creado_en: iso('2026-12-21T14:00'), entrega_fecha: '2026-12-22', sucursal_id: ST },
  ];
  function base() {
    const ors: string[] = [];
    const db: any = { from: (tabla: string) => {
      const q: any = {
        select: () => q, in: () => q, order: () => q, is: () => q,
        or: (f: string) => { ors.push(f); return q; },
        then: (ok: any) => ok({ data: tabla === 'pedidos' ? PEDIDOS : tabla === 'sucursales' ? SUCURSALES : [], error: null }),
      };
      return q;
    } };
    const s = new SalonService(db, {} as any, {} as any, {} as any);
    jest.spyOn(s as any, 'sucursalDe').mockResolvedValue(null);
    return { s, ors };
  }
  const yo = { sub: 'yo', rol: 'fiambreria', roles: ['fiambreria'] };
  afterEach(() => jest.useRealTimers());
  const alas = (h: string) => jest.useFakeTimers({ now: t(h), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });

  it('el lunes suena lo de hoy y lo que no tiene fecha; lo de otro día está en «Para otro día», el más cercano primero', async () => {
    alas('2026-12-21T15:00');
    const { s, ors } = base();
    expect((await s.fiambreriaPendientes(yo)).map((p) => [p.id, p.mio])).toEqual([['hoy', false], ['sin-fecha', false], ['mio', true]]);
    const otro = await s.fiambreriaOtroDia(yo);
    expect(otro.map((p) => [p.id, p.suena])).toEqual([['oscar', 'el martes 22/12 a las 08:00'], ['jueves', 'el jueves 24/12 a las 08:00']]);
    // la base trae lo de 12 h y lo que se entrega de hoy en adelante
    expect(ors[0]).toBe('creado_en.gte."2026-12-21T06:00:00.000Z",entrega_fecha.gte.2026-12-21');
  });

  it('el martes a las 8 el de Oscar pasa a la ventana que suena y sale de la lista', async () => {
    alas('2026-12-22T08:00');
    const { s } = base();
    expect((await s.fiambreriaPendientes(yo)).filter((p) => !p.mio).map((p) => p.id)).toContain('oscar');
    expect((await s.fiambreriaOtroDia(yo)).map((p) => p.id)).toEqual(['jueves']);
  });

  it('ningún pedido sin tomar queda en los dos lados ni en ninguno, a ninguna hora hasta su entrega', async () => {
    for (let h = t('2026-12-21T15:00'); h < t('2026-12-24T23:00'); h += 3600_000) {
      jest.useFakeTimers({ now: h, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const { s } = base();
      const suenan = (await s.fiambreriaPendientes(yo)).map((p) => p.id);
      const esperan = (await s.fiambreriaOtroDia(yo)).map((p) => p.id);
      expect([suenan, esperan].flat().filter((id) => id === 'jueves')).toHaveLength(1);
      if (h < t('2026-12-23T00:00')) expect([suenan, esperan].flat().filter((id) => id === 'oscar')).toHaveLength(1);
    }
  });

  it('la lista es para fiambrería, gerente y dueños, y está en Salón', () => {
    expect(Reflect.getMetadata(ROLES, SalonController.prototype.fiambreriaOtroDia)).toEqual(['fiambreria', 'gerente', 'dueno']);
    const salon = readFileSync(join(__dirname, '../../../admin/app/ui/SalonWorkspace.tsx'), 'utf8');
    expect(salon).toContain("{vista === 'armar' && conEntregar && !cocina && <ParaOtroDia />}");
    // y en el tablero, una sola vez (29/12/2026: cada pedido se veía dos veces)
    const tablero = readFileSync(join(__dirname, '../../../admin/app/ui/salon/CocinaFiambreria.tsx'), 'utf8');
    expect(tablero.match(/<ParaOtroDia/g)).toHaveLength(1);
  });
});
