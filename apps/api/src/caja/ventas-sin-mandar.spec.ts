// NINGUNA VENTA SE PIERDE, del lado de la caja (Leandro, 1/12/2026). Cada prueba es una
// manera en que antes se perdía una venta. No se aflojan.
import {
  EN_CURSO_MS, REPASO_MS, borrarVenta, comoDemorada, discoLocalStorage, guardarVenta, mandarGuardadas, quePaso, traerColaVieja, ventasSinMandar,
  type Disco, type VentaGuardada,
} from '../../../admin/app/caja/ventas-sin-mandar';

const venta = (n: number, x: Partial<VentaGuardada> = {}): VentaGuardada => ({
  ventaId: `v-${n}`, ts: n, body: { items: [{ sku: 'A', cantidad: 2 }], pagos: [] }, ticket: { items: [{ precioUnitario: 500 }] }, ...x,
});
const memoria = (): Disco & { datos: Map<string, string> } => {
  const datos = new Map<string, string>();
  return {
    datos,
    guardar: async (v) => { datos.set(v.ventaId, JSON.stringify(v)); },
    borrar: async (id) => { datos.delete(id); },
    todas: async () => [...datos.values()].map((t) => JSON.parse(t)),
  };
};
const roto: Disco = {
  guardar: async () => { throw new Error('lleno'); }, borrar: async () => { throw new Error('x'); }, todas: async () => { throw new Error('x'); },
};
function storage(tope = Infinity): Storage {
  const m = new Map<string, string>();
  const s: any = {
    get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => {
      const otras = [...m].filter(([c]) => c !== k).reduce((a, [, t]) => a + t.length, 0);
      if (otras + v.length > tope) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
  };
  return s;
}
const ids = async (d: Disco[]) => (await ventasSinMandar(d)).map((v) => v.ventaId);

describe('qué cuenta como registrada', () => {
  it('solo si el servidor devuelve el número de la venta', () => {
    expect(quePaso({ status: 201, datos: { venta_id: 'x' } })).toBe('registrada');
    // un wifi con página de ingreso contesta 200 con HTML
    expect(quePaso({ status: 200, datos: {} })).toBe('reintentar');
    expect(quePaso({ status: 200, datos: null })).toBe('reintentar');
  });
  it.each([null, 401, 404, 408, 429, 500, 502, 503, 504])('con %s se reintenta', (status) => {
    expect(quePaso({ status, datos: { message: 'x' } })).toBe('reintentar');
  });
  it('un 400 es un rechazo solo si trae su mensaje', () => {
    expect(quePaso({ status: 400, datos: { message: 'No hay precio' } })).toBe('rechazada');
    expect(quePaso({ status: 400, datos: {} })).toBe('reintentar');
  });
});

describe('mandar las guardadas', () => {
  it('registrada: se borra, y avisa para unir el cobro por QR', async () => {
    const d = [memoria()]; await guardarVenta(d, venta(1, { mpCobroId: 'qr' }));
    const alRegistrar = jest.fn();
    expect(await mandarGuardadas({ discos: d, mandar: async () => ({ status: 201, datos: { venta_id: 'v-1' } }), alRegistrar })).toEqual({ registradas: 1, cortada: false });
    expect(await ids(d)).toEqual([]);
    expect(alRegistrar.mock.calls[0][0].mpCobroId).toBe('qr');
  });

  it.each([null, 401, 500, 502, 503])('ANTES SE PERDÍA: con %s no se borra ninguna y se corta la ronda', async (status) => {
    const d = [memoria()]; await guardarVenta(d, venta(1)); await guardarVenta(d, venta(2));
    const mandar = jest.fn().mockResolvedValue({ status, datos: { message: 'Internal server error' } });
    expect((await mandarGuardadas({ discos: d, mandar })).cortada).toBe(true);
    expect(await ids(d)).toEqual(['v-1', 'v-2']);
    expect(mandar).toHaveBeenCalledTimes(1);
  });

  it('ANTES SE PERDÍA: una rechazada queda a la vista, con su motivo, y no tapa a las demás', async () => {
    const d = [memoria()]; await guardarVenta(d, venta(1)); await guardarVenta(d, venta(2));
    const mandar = async (c: any) => (c.ventaId === 'v-1' ? { status: 400, datos: { message: 'No se pudo registrar', recibida: true } } : { status: 201, datos: { venta_id: 'v-2' } });
    expect(await mandarGuardadas({ discos: d, mandar, ahora: () => 1000 })).toEqual({ registradas: 1, cortada: false });
    expect(await ventasSinMandar(d)).toMatchObject([{ ventaId: 'v-1', problema: 'No se pudo registrar', recibida: true, ultimo: 1000 }]);
  });

  it('una rechazada se prueba de nuevo cada 5 minutos, o en el momento si lo piden', async () => {
    const d = [memoria()]; await guardarVenta(d, venta(1, { problema: 'x', ultimo: 1000 }));
    const mandar = jest.fn().mockResolvedValue({ status: 400, datos: { message: 'x' } });
    await mandarGuardadas({ discos: d, mandar, ahora: () => 1000 + REPASO_MS - 1 });
    expect(mandar).not.toHaveBeenCalled();
    await mandarGuardadas({ discos: d, mandar, ahora: () => 1001, todas: true });
    expect(mandar).toHaveBeenCalledTimes(1);
  });

  it('la que se está cobrando ahora no se manda a la vez; si se cortó la luz, después sí', async () => {
    const d = [memoria()]; await guardarVenta(d, venta(1, { enCurso: 10_000 }));
    const mandar = jest.fn().mockResolvedValue({ status: 201, datos: { venta_id: 'v-1' } });
    await mandarGuardadas({ discos: d, mandar, ahora: () => 10_000 + EN_CURSO_MS - 1 });
    expect(mandar).not.toHaveBeenCalled();
    await mandarGuardadas({ discos: d, mandar, ahora: () => 10_000 + EN_CURSO_MS });
    expect(mandar).toHaveBeenCalledTimes(1);
  });

  it('van en orden, con la hora y lo cobrado por renglón (también las de la lista vieja)', async () => {
    const d = [memoria()];
    await guardarVenta(d, venta(2, { cobrado: [{ sku: 'A', cantidad: 2, precioUnitario: 450 }] })); await guardarVenta(d, venta(1));
    const cuerpos: any[] = [];
    await mandarGuardadas({ discos: d, mandar: async (c) => { cuerpos.push(c); return { status: 201, datos: { venta_id: c.ventaId } }; } });
    expect(cuerpos.map((c) => [c.ventaId, c.demorada.items[0].precioUnitario])).toEqual([['v-1', 500], ['v-2', 450]]);
    expect(cuerpos[0].demorada.vendidaEn).toBe(new Date(1).toISOString());
    expect(comoDemorada(venta(3, { ticket: { items: [] } })).demorada.items).toEqual([]);
  });
});

describe('dónde se guardan', () => {
  it('ANTES SE PERDÍA: dos pestañas no se pisan', async () => {
    const ls = storage(); const a = [discoLocalStorage(ls)]; const b = [discoLocalStorage(ls)];
    await guardarVenta(a, venta(1)); await guardarVenta(b, venta(2)); await borrarVenta(a, 'v-1');
    expect(await ids(b)).toEqual(['v-2']);
  });

  it('ANTES SE PERDÍA: sin lugar, libera la copia del catálogo y guarda la venta', async () => {
    const ls = storage(1200); ls.setItem('odb_caja_catalogo', 'x'.repeat(1150));
    expect(await guardarVenta([discoLocalStorage(ls)], venta(1))).toBe(true);
    expect(ls.getItem('odb_caja_catalogo')).toBeNull();
  });

  it('alcanza con que un lugar ande; si no anda ninguno, lo dice', async () => {
    const d = memoria();
    expect(await guardarVenta([roto, d], venta(1))).toBe(true);
    expect(await ids([roto, d])).toEqual(['v-1']);
    expect(await guardarVenta([roto], venta(1))).toBe(false);
    expect(await guardarVenta([], venta(1))).toBe(false);
    // no poder leer no es lo mismo que no tener ventas (el cierre lo necesita)
    await expect(ventasSinMandar([roto])).rejects.toThrow(/No se pudieron leer/);
  });

  it('en dos lugares es una sola venta, con el dato más nuevo', async () => {
    const a = memoria(); const b = memoria();
    await a.guardar(venta(1)); await b.guardar(venta(1, { problema: 'x', ultimo: 5 }));
    expect(await ventasSinMandar([a, b])).toMatchObject([{ ventaId: 'v-1', problema: 'x' }]);
  });

  it('un registro ilegible no tapa a los demás ni se borra', async () => {
    const ls = storage(); ls.setItem('odb_caja_venta:rota', '{'); const d = [discoLocalStorage(ls)];
    await guardarVenta(d, venta(1));
    expect(await ids(d)).toEqual(['v-1']);
    expect(ls.getItem('odb_caja_venta:rota')).toBe('{');
  });

  it('la lista de antes pasa entera; si una no se puede guardar, la lista no se borra', async () => {
    const ls = storage(); ls.setItem('odb_caja_cola', JSON.stringify([venta(1), venta(2)]));
    await traerColaVieja([roto], ls);
    expect(ls.getItem('odb_caja_cola')).not.toBeNull();
    const d = [memoria()]; await traerColaVieja(d, ls);
    expect(await ids(d)).toEqual(['v-1', 'v-2']);
    expect(ls.getItem('odb_caja_cola')).toBeNull();
  });
});
