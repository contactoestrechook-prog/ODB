// COBRO EN DÓLARES (Leandro, 3/12/2026: «pagos en dolares en odb, necesitamos la cotizacion dolar
// blu ambito financiero de todos los dias en caja y que el sistema haga sola la conversion para las
// cajas cuando el cliente paga en dolares»).
//
// La base (migracion-caja-dolares.sql) se ensayó en la base real y se deshizo: US$ 100 a la venta
// ($1.675) por $120.000 guardó vuelto $47.500; dividido US$ 20 + efectivo; los dólares que no alcanzan, el cobro
// sin cotización y el efectivo con dólares, frenados; el cierre pide los dólares contados y da pesos
// y dólares por separado. Acá: leer Ámbito, el respaldo, el freno de números rotos, las cuentas de
// la caja, lo que dice el cierre y el aviso de diferencia.
import {
  dolarParaCaja, fechaAmbito, leerAmbito, leerDolarApi, motivoParaDescartar, numeroAmbito, unaPorDia, URL_AMBITO, URL_DOLARAPI,
} from './dolar';
import { DolarService } from './dolar.service';
import { agruparPorMedio, etiquetaPago } from './cierre';
import { CajaService, dolares, textoDiferenciaCaja } from './caja.service';
import {
  ajustarDolares, billetesSugeridos, cobroEnDolares, comoDolares, dolaresQueAlcanzan, textoUsd, vueltoDeDolares,
} from '../../../admin/app/lib/dolares';

// lo que contestó Ámbito el 3/12/2026 a las 13:3x
const AMBITO = { compra: '1655,00', venta: '1675,00', fecha: '03/12/2026 - 13:30', variacion: '0,30%', 'class-variacion': 'up', valor_cierre_ant: '1670,00' };
const DOLARAPI = { moneda: 'USD', casa: 'blue', nombre: 'Blue', compra: 1655, venta: 1675, fechaActualizacion: '2026-12-03T13:00:00.000Z', variacion: 0.3 };

describe('leer a Ámbito', () => {
  it('los números como los escribe Ámbito', () => {
    expect(numeroAmbito('1655,00')).toBe(1655);
    expect(numeroAmbito('1.655,50')).toBe(1655.5);
    expect(numeroAmbito(1655)).toBe(1655);
    expect(numeroAmbito('1655.5')).toBe(1655.5);
    expect(numeroAmbito('')).toBeNaN();
    expect(numeroAmbito('s/d')).toBeNaN();
  });
  it('la fecha es hora de Buenos Aires', () => {
    expect(fechaAmbito('03/12/2026 - 13:30')).toBe('2026-12-03T16:30:00.000Z');
    expect(fechaAmbito('3/12/2026')).toBe('2026-12-03T03:00:00.000Z');
    expect(fechaAmbito('ayer')).toBeNull();
  });
  it('la respuesta de Ámbito y la de su copia en dolarapi', () => {
    expect(leerAmbito(AMBITO)).toEqual({ compra: 1655, venta: 1675, fechaFuente: '2026-12-03T16:30:00.000Z', via: 'ambito' });
    expect(leerDolarApi(DOLARAPI)).toEqual({ compra: 1655, venta: 1675, fechaFuente: '2026-12-03T13:00:00.000Z', via: 'dolarapi' });
    expect(leerAmbito({ compra: '', venta: '1675,00', fecha: '03/12/2026 - 13:30' })).toBeNull();
    expect(leerAmbito('<html>')).toBeNull();
  });
});

describe('un número roto no se guarda (cobraría mal todos los dólares)', () => {
  const l = (compra: number, venta: number) => ({ compra, venta, fechaFuente: '2026-12-03T16:30:00.000Z', via: 'ambito' as const });
  it('la de hoy pasa', () => {
    expect(motivoParaDescartar(l(1655, 1675), { compra: 1650, venta: 1670 })).toBeNull();
    expect(motivoParaDescartar(l(1655, 1675), null)).toBeNull();
  });
  it('una coma mal leída ($1,65), la venta abajo de la compra o un salto de más del 25 %', () => {
    expect(motivoParaDescartar(l(1.65, 1.67), null)).toMatch(/no tiene sentido/);
    expect(motivoParaDescartar(l(1675, 1655), null)).toMatch(/no tiene sentido/);
    expect(motivoParaDescartar(l(1655, 2500), null)).toMatch(/30 %/);
    expect(motivoParaDescartar(l(2200, 2220), { compra: 1655, venta: 1675 })).toMatch(/25 %/);
    expect(motivoParaDescartar(l(1655, 2150), { compra: 1655, venta: 1675 })).toMatch(/venta pasó/);
  });
});

// ---- el servicio, con una base y un internet falsos ----
type Fila = { id: string; compra: number; venta: number; fecha_fuente: string; via: string; leida_en: string; verificada_en: string };
function baseFalsa(filas: Fila[] = []) {
  const ops: any[] = [];
  const db: any = {
    from: (tabla: string) => {
      const op: any = { tabla, accion: 'select', filtros: [] };
      ops.push(op);
      const q: any = {
        select: () => q, eq: (c: string, v: any) => { op.filtros.push([c, v]); return q; }, gte: () => q, order: () => q, limit: () => q,
        update: (v: any) => { op.accion = 'update'; op.valores = v; return q; },
        upsert: (v: any, o: any) => { op.accion = 'upsert'; op.valores = v; op.opciones = o; return q; },
        maybeSingle: () => {
          if (op.accion === 'upsert') {
            const f = { id: 'nueva', ...op.valores, leida_en: op.valores.verificada_en } as Fila;
            filas.unshift(f);
            return Promise.resolve({ data: f, error: null });
          }
          if (op.accion === 'update') {
            const f = filas.find((x) => x.id === op.filtros.find((y: any) => y[0] === 'id')?.[1]);
            if (f) Object.assign(f, op.valores);
            return Promise.resolve({ data: f ?? null, error: null });
          }
          return Promise.resolve({ data: filas[0] ?? null, error: null });
        },
        then: (ok: any) => Promise.resolve({ data: filas, error: null }).then(ok),
      };
      return q;
    },
  };
  return { db, ops, filas };
}
const fila = (compra: number, venta: number, fecha: string, verificada = new Date().toISOString()): Fila =>
  ({ id: `c-${compra}`, compra, venta, fecha_fuente: fecha, via: 'ambito', leida_en: verificada, verificada_en: verificada });

describe('DolarService: leer cada 10 minutos', () => {
  it('Ámbito contesta algo nuevo: se guarda y la caja usa la VENTA («Con la venta»)', async () => {
    const { db, ops } = baseFalsa([fila(1650, 1670, '2026-12-03T15:00:00.000Z')]);
    const s = new DolarService(db);
    const pedidas: string[] = [];
    s.traer = async (url) => { pedidas.push(url); return AMBITO; };
    const r = await s.actualizar();
    expect(pedidas).toEqual([URL_AMBITO]);
    expect(r.estado).toBe('nueva');
    expect(r.dolar).toMatchObject({ valor: 1675, lado: 'venta', compra: 1655, venta: 1675, vieja: false });
    expect(ops.find((o) => o.accion === 'upsert').opciones).toEqual({ onConflict: 'tipo,fecha_fuente,compra,venta' });
  });

  it('Ámbito no contesta: va a su copia en dolarapi', async () => {
    const { db } = baseFalsa();
    const s = new DolarService(db);
    s.traer = async (url) => { if (url === URL_AMBITO) throw new Error('HTTP 403'); return DOLARAPI; };
    const r = await s.actualizar();
    expect(r.estado).toBe('nueva');
    expect(r.dolar?.valor).toBe(1675);
  });

  it('ninguno contesta: la caja sigue con la última y se sabe por qué', async () => {
    const { db, ops } = baseFalsa([fila(1650, 1670, '2026-12-03T15:00:00.000Z')]);
    const s = new DolarService(db);
    s.traer = async () => { throw new Error('fetch failed'); };
    const r = await s.actualizar();
    expect(r.estado).toBe('sin_respuesta');
    expect('motivo' in r && r.motivo).toMatch(/Ámbito no contestó.*dolarapi no contestó/);
    expect(r.dolar?.valor).toBe(1670);
    expect(ops.some((o) => o.accion !== 'select')).toBe(false);
  });

  it('la misma lectura: no se repite, se marca que sigue siendo ésa', async () => {
    const vieja = new Date(Date.now() - 3 * 3600_000).toISOString();
    const { db, ops } = baseFalsa([fila(1655, 1675, '2026-12-03T16:30:00.000Z', vieja)]);
    const s = new DolarService(db);
    s.traer = async () => AMBITO;
    const r = await s.actualizar();
    expect(r.estado).toBe('igual');
    expect(ops.some((o) => o.accion === 'upsert')).toBe(false);
    expect(ops.find((o) => o.accion === 'update').valores).toHaveProperty('verificada_en');
    expect(r.dolar?.vieja).toBe(false);
  });

  it('un salto raro no se guarda: sigue la anterior', async () => {
    const { db, ops } = baseFalsa([fila(1655, 1675, '2026-12-03T15:00:00.000Z')]);
    const s = new DolarService(db);
    s.traer = async () => ({ ...AMBITO, compra: '165,50', venta: '167,50' });
    const r = await s.actualizar();
    expect(r.estado).toBe('descartada');
    expect(r.dolar?.valor).toBe(1675);
    expect(ops.some((o) => o.accion === 'upsert')).toBe(false);
  });

  it('dos pedidos a la vez comparten la lectura (Ámbito una sola vez)', async () => {
    const { db } = baseFalsa();
    const s = new DolarService(db);
    let veces = 0;
    s.traer = async () => { veces += 1; await new Promise((r) => setTimeout(r, 5)); return AMBITO; };
    await Promise.all([s.actualizar(), s.actualizar()]);
    expect(veces).toBe(1);
  });
});

describe('lo que ve la caja', () => {
  it('vieja: más de una hora sin poder volver a leer', () => {
    const ahora = new Date('2026-12-03T18:00:00.000Z');
    expect(dolarParaCaja(fila(1655, 1675, '2026-12-03T16:30:00.000Z', '2026-12-03T17:30:00.000Z'), ahora)?.vieja).toBe(false);
    expect(dolarParaCaja(fila(1655, 1675, '2026-12-03T16:30:00.000Z', '2026-12-03T16:30:00.000Z'), ahora)?.vieja).toBe(true);
    expect(dolarParaCaja(null)).toBeNull();
  });
  it('el blue de cada día: el último de cada día', () => {
    const dias = unaPorDia([
      fila(1655, 1675, '2026-12-03T16:30:00.000Z'),
      fila(1650, 1670, '2026-12-03T14:00:00.000Z'),
      fila(1640, 1660, '2026-12-02T20:00:00.000Z'),
      // 00:30 del 3/12 en Buenos Aires es 3:30 UTC: es del 3, no del 2
      fila(1600, 1620, '2026-12-02T02:30:00.000Z'),
    ]);
    expect(dias.map((d) => [d.dia, d.compra])).toEqual([['2026-12-03', 1655], ['2026-12-02', 1640], ['2026-12-01', 1600]]);
  });
});

describe('las cuentas de la caja (las mismas que hace la base)', () => {
  it('US$ 100 a $1.675 por $120.000: vuelto $47.500 en pesos', () => {
    expect(cobroEnDolares(120000, 100, 1675)).toEqual({ recibido: 167500, cubre: 120000, vuelto: 47500, falta: 0 });
    expect(cobroEnDolares(120000, 100, 1655)).toEqual({ recibido: 165500, cubre: 120000, vuelto: 45500, falta: 0 });
    expect(comoDolares(120000, 1655)).toBe(72.51);
    expect(dolaresQueAlcanzan(120000, 1655)).toBe(73);
    expect(dolaresQueAlcanzan(165500, 1655)).toBe(100);
  });
  it('si no alcanzan, dice cuánto falta', () => {
    expect(cobroEnDolares(120000, 50, 1655)).toEqual({ recibido: 82750, cubre: 82750, vuelto: 0, falta: 37250 });
  });
  it('atajos: lo justo y los billetes redondos', () => {
    expect(billetesSugeridos(120000, 1655)).toEqual([73, 80, 100]);
    expect(billetesSugeridos(165500, 1655)).toEqual([100]);
    expect(billetesSugeridos(0, 1655)).toEqual([]);
  });
  it('dividido: los dólares cubren lo que dejan los otros medios; lo que sobra es vuelto', () => {
    const dolar = { id: 'cot-1', valor: 1655 };
    const pagos = ajustarDolares([{ medio: 'dolares', usd: 50, monto: 82750 }, { medio: 'tarjeta', monto: 50000, terminal: 'getnet' }], 120000, dolar);
    expect(pagos).toEqual([
      { medio: 'dolares', usd: 50, monto: 70000, cotizacion_id: 'cot-1' },
      { medio: 'tarjeta', monto: 50000, terminal: 'getnet' },
    ]);
    expect(vueltoDeDolares(pagos, dolar)).toBe(12750);
    // US$ 20 y el resto en efectivo: los dólares cubren todo lo que valen
    const p2 = ajustarDolares([{ medio: 'dolares', usd: 20, monto: 33100 }, { medio: 'efectivo', monto: 16900 }], 50000, dolar);
    expect(p2[0].monto).toBe(33100);
    expect(p2.reduce((s, p) => s + p.monto, 0)).toBe(50000);
    expect(vueltoDeDolares(p2, dolar)).toBe(0);
  });
  it('sin cotización no cubren nada (y la caja no deja cobrar)', () => {
    expect(ajustarDolares([{ medio: 'dolares', usd: 50, monto: 0 }], 1000, null)[0].monto).toBe(0);
  });
  it('se escriben en castellano', () => {
    expect(textoUsd(100)).toBe('US$ 100');
    expect(textoUsd(72.51)).toBe('US$ 72,51');
    expect(textoUsd(1500)).toBe('US$ 1.500');
    expect(dolares(-20)).toBe('−US$ 20');
  });
});

describe('cierre y tickets con dólares', () => {
  it('el pago dice cuántos dólares y a cuánto', () => {
    expect(etiquetaPago({ medio: 'dolares', usd: 100, cotizacion: 1655 })).toBe('Dólares · US$ 100 a $1.655');
    expect(etiquetaPago({ medio: 'efectivo' })).toBe('Efectivo');
    expect(etiquetaPago({ medio: 'tarjeta', terminal: 'getnet' })).toBe('Tarjeta · Getnet');
  });
  it('por medio: los dólares suman aparte', () => {
    const m = agruparPorMedio([{ medio: 'dolares', monto: 273100, usd: 200 }, { medio: 'efectivo', monto: 16900 }]);
    expect(m.find((x) => x.medio === 'dolares')).toMatchObject({ etiqueta: 'Dólares', monto: 273100, usd: 200 });
    expect(m.find((x) => x.medio === 'efectivo')?.usd).toBeUndefined();
  });

  function dbCierre(arqueo: any, sesion: any = {}) {
    const rpc = jest.fn(async () => ({ data: arqueo, error: null }));
    const inserts: any[] = [];
    const db: any = {
      rpc,
      from: (tabla: string) => {
        const q: any = {
          select: () => q, eq: () => q, is: () => q, order: () => q,
          update: () => q, insert: (v: any) => { inserts.push({ tabla, v }); return Promise.resolve({ error: null }); },
          maybeSingle: async () => ({ data: tabla === 'sesiones_caja' ? { caja: { nombre: 'Caja 1', permiso: null, sucursal: { nombre: 'Sant Thomas' } }, usuario: { nombre: 'Brenda' }, usuario_id: 'u-1', ...sesion } : null, error: null }),
          then: (ok: any) => Promise.resolve({ data: null, error: null }).then(ok),
        };
        return q;
      },
    };
    return { db, rpc, inserts };
  }

  it('cerrar manda los dólares contados solo si los hay (la base vieja no los conoce)', async () => {
    const a = dbCierre({ diferencia: 0 });
    await new CajaService(a.db).cerrar('ses-1', 1000, 'u-1', 'gerente');
    expect(a.rpc).toHaveBeenCalledWith('cerrar_sesion_caja', { p_sesion: 'ses-1', p_monto_cierre: 1000 });
    const b = dbCierre({ diferencia: 0, dolares: { esperado: 180, contado: 180, diferencia: 0 } });
    await new CajaService(b.db).cerrar('ses-1', 1000, 'u-1', 'gerente', 180);
    expect(b.rpc).toHaveBeenCalledWith('cerrar_sesion_caja', { p_sesion: 'ses-1', p_monto_cierre: 1000, p_contado_usd: 180 });
    await expect(new CajaService(b.db).cerrar('ses-1', 1000, 'u-1', 'gerente', -5)).rejects.toThrow(/dólares contados/);
  });

  it('una diferencia solo en dólares también avisa', async () => {
    const c = dbCierre({ diferencia: 0, esperado: 2100, contado: 2100, dolares: { esperado: 180, contado: 160, diferencia: -20 } });
    await new CajaService(c.db).cerrar('ses-1', 2100, 'u-1', 'gerente', 160);
    const aviso = c.inserts.find((i) => i.tabla === 'alertas_internas');
    expect(aviso.v.titulo).toBe('Caja 1 (Sant Thomas) cerró con un faltante de US$ 20');
    expect(aviso.v.detalle).toContain('En dólares tenía que haber US$ 180 y se contaron US$ 160.');
  });

  it('el aviso nombra las dos diferencias', () => {
    const t = textoDiferenciaCaja({ caja: 'Caja 1', cerro: 'Brenda', diferencia: -500, esperado: 2100, contado: 1600, dolares: { esperado: 180, contado: 200, diferencia: 20 } });
    expect(t.titulo).toBe('Caja 1 cerró con un faltante de $500 y un sobrante de US$ 20');
    // sin dólares, como siempre
    expect(textoDiferenciaCaja({ caja: 'Caja 1', cerro: 'Brenda', diferencia: 300 }).titulo).toBe('Caja 1 cerró con un sobrante de $300');
  });

  it('la planilla: los vueltos en pesos salen del cajón y los dólares van aparte', async () => {
    const db: any = {
      from: (tabla: string) => {
        const q: any = {
          select: () => q, eq: () => q, order: () => q,
          maybeSingle: async () => ({ data: { id: 'ses-1', usuario_id: 'u-1', monto_inicial: 10000, monto_cierre: 2100, diferencia: 0, monto_cierre_usd: 180, diferencia_usd: 0, abierta_en: 'x', cerrada_en: 'y', caja: { nombre: 'Caja 1' }, usuario: { nombre: 'Brenda' } }, error: null }),
          then: (ok: any) => Promise.resolve({ data: [], error: null }).then(ok),
        };
        return q;
      },
      rpc: async () => ({ data: { tickets: 3, total: 290000, anuladas: 0, dolares: 180, vueltosDolares: 57900, medios: [{ medio: 'dolares', terminal: null, monto: 240000, pagos: 2, usd: 180 }, { medio: 'efectivo', terminal: null, monto: 50000, pagos: 1 }] }, error: null }),
    };
    const r: any = await new CajaService(db).resumenSesion('ses-1', 'u-1', 'gerente');
    expect(r.efectivo.esperado).toBe(10000 + 50000 - 57900);
    expect(r.efectivo.vueltosDolares).toBe(57900);
    expect(r.dolares).toEqual({ esperado: 180, contado: 180, diferencia: 0 });
    expect(r.medios.find((m: any) => m.medio === 'dolares').usd).toBe(180);
  });
});
