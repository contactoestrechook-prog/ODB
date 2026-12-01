import { diaDe, limitesDelDia, textoDelAviso, ControlesCajaService } from './controles.service';

const cero = { sin_stock: 0, precio_gondola: 0, anulacion: 0, sin_red: 0 };

describe('informe diario de caja (Juan Pablo, 1/12/2026)', () => {
  it('el día es el de acá: una venta de las 23:30 es de ese día', () => {
    expect(diaDe(new Date('2026-12-02T02:30:00Z'))).toBe('2026-12-01');
    expect(limitesDelDia('2026-12-01')).toEqual({ desde: '2026-12-01T03:00:00.000Z', hasta: '2026-12-02T03:00:00.000Z' });
    for (const x of ['', '1/12/2026', '2026-13-45']) expect(() => limitesDelDia(x)).toThrow(/Elegí un día/);
  });

  it('el aviso va en renglones, en castellano y con singular y plural', () => {
    expect(textoDelAviso({ ...cero, sin_stock: 3, anulacion: 1 }, { ventas: 0, reembolsos: 1 })?.detalle)
      .toBe('3 productos vendidos sin stock.\n1 ticket anulado.\n1 devolución por Mercado Pago sin confirmar.');
  });

  it('si no hay nada, no avisa', () => {
    expect(textoDelAviso(cero, { ventas: 0, reembolsos: 0 })).toBeNull();
  });

  const base = (usuarios: any[], controles: any[]) => {
    const insertados: any[] = [];
    const db: any = { from: (tabla: string) => {
      const q: any = {};
      for (const m of ['select', 'eq', 'neq', 'gte', 'lt', 'order', 'limit']) q[m] = () => q;
      q.insert = (v: any) => { insertados.push(...v); return Promise.resolve({ error: null }); };
      q.then = (ok: any) => Promise.resolve({ data: tabla === 'usuarios' ? usuarios : tabla === 'caja_controles' ? controles : [], error: null }).then(ok);
      return q;
    } };
    return { s: new ControlesCajaService(db), insertados };
  };
  const control = { id: 'c', tipo: 'sin_stock', venta_id: '11111111-1111-4111-8111-111111111111', venta: { estado: 'completada' } };

  it('a las 8 le llega lo de AYER a cada persona de administración, aunque también sea cajera', async () => {
    const { s, insertados } = base([{ id: 'ro', rol: 'administrativo', roles: ['administrativo', 'cajero'] }, { id: 'ca', rol: 'cajero', roles: ['cajero'] }, { id: 'd', rol: 'dueno' }], [control]);
    expect(await s.avisar(new Date('2026-12-02T11:00:00Z'))).toBe(1);
    expect(insertados).toMatchObject([{ para_usuario: 'ro', referencia: { dia: '2026-12-01', link: '/controles-caja?dia=2026-12-01' } }]);
  });

  it('sin nadie en administración lo ve la dirección; sin nada para mirar, nadie', async () => {
    const a = base([{ id: 'd', rol: 'dueno' }], [control]);
    await a.s.avisar(); expect(a.insertados).toMatchObject([{ para_usuario: null }]);
    const b = base([{ id: 'ro', rol: 'administrativo' }], []);
    expect(await b.s.avisar()).toBe(0); expect(b.insertados).toEqual([]);
  });
});
