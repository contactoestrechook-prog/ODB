import { enOrden, minutosEsperando, parteDe, totales } from '../../../admin/app/lib/cocina';
import { SalonService } from './salon.service';

// El tablero de fiambrería (Leandro, 23/12/2026: «tiene que ser como mc donalds»), con los pedidos de su foto.
const AHORA = Date.parse('2026-12-23T10:26:00-03:00');
const p = (asignadoEn: string, mas: Record<string, unknown> = {}) => ({ asignadoEn, items: [{ productoId: 'xl', nombre: 'Picada ODB XL', cantidad: 1, enCarro: 0 }], ...mas }) as any;

describe('en qué parte del tablero va', () => {
  it.each([
    ['sin fecha, de hoy', p('2026-12-23T09:20:00-03:00'), 'hacer'],
    ['pedido ayer para hoy', p('2026-12-22T12:24:00-03:00', { entregaFecha: '2026-12-23' }), 'hacer'],
    ['Fabián: ayer para el lunes 28', p('2026-12-22T11:44:00-03:00', { entregaFecha: '2026-12-28' }), 'adelante'],
    ['Valentina: hace 5 días para mañana', p('2026-12-18T12:01:00-03:00', { entregaFecha: '2026-12-24' }), 'adelante'],
    ['sin fecha, de hace cuatro días', p('2026-12-19T09:33:00-03:00'), 'viejo'],
    ['era para ayer', p('2026-12-21T09:33:00-03:00', { entregaFecha: '2026-12-22' }), 'viejo'],
    ['de otro día pero ya lo empezaron', p('2026-12-22T11:44:00-03:00', { entregaFecha: '2026-12-28', empezadoEn: '2026-12-23T10:00:00-03:00' }), 'preparando'],
  ])('%s', (_n, pedido, parte) => expect(parteDe(pedido, AHORA)).toBe(parte));

  it('cerca de la medianoche manda la hora argentina', () => {
    expect(parteDe(p('2026-12-23T23:30:00-03:00'), Date.parse('2026-12-23T23:50:00-03:00'))).toBe('hacer');
  });
});

it('el reloj es del día: lo pedido otro día no muestra 118 horas', () => {
  expect(minutosEsperando(p('2026-12-23T10:14:00-03:00'), AHORA)).toBe(12);
  expect(minutosEsperando(p('2026-12-18T12:01:00-03:00', { entregaFecha: '2026-12-23' }), AHORA)).toBeNull();
});

it('a la mañana, lo de la tarde va después; más adelante, por día', () => {
  const tarde = p('2026-12-22T12:24:00-03:00', { id: 'tarde', entregaFecha: '2026-12-23', entregaFranja: 'tarde' });
  const ya = p('2026-12-23T09:20:00-03:00', { id: 'ya' });
  expect(enOrden([tarde, ya], AHORA).map((x: any) => x.id)).toEqual(['ya', 'tarde']);
  expect(enOrden([ya, tarde], AHORA + 5 * 3600_000).map((x: any) => x.id)).toEqual(['tarde', 'ya']);
  const d28 = p('2026-12-18T10:00:00-03:00', { id: '28', entregaFecha: '2026-12-28' });
  const d24 = p('2026-12-22T10:00:00-03:00', { id: '24', entregaFecha: '2026-12-24' });
  expect(enOrden([d28, d24], AHORA).map((x: any) => x.id)).toEqual(['24', '28']);
});

it('suma lo que falta de cada cosa entre todos los pedidos', () => {
  const con = (id: string, cantidad: number, enCarro = 0) => ({ productoId: id, nombre: id, cantidad, enCarro });
  expect(totales([p('x', { items: [con('XL', 2), con('BOX', 1)] }), p('x', { items: [con('XL', 1), con('BOX', 2, 2)] })]))
    .toEqual([{ productoId: 'XL', nombre: 'XL', cantidad: 3 }, { productoId: 'BOX', nombre: 'BOX', cantidad: 1 }]);
});

describe('«Empezar»', () => {
  const armar = (asignado: string) => {
    const cambios: any[] = [];
    const db = { from: () => {
      const q: any = { update: (c: any) => { cambios.push(c); return q; }, select: () => q, eq: () => q, is: () => q,
        maybeSingle: async () => ({ data: { id: 'p1', estado: 'en_preparacion', asignado_a: asignado, items: [] }, error: null }),
        then: (ok: any) => ok({ data: [{ id: 'p1' }], error: null }) };
      return q;
    } };
    return { cambios, s: new SalonService(db as any, {} as any, {} as any, {} as any) };
  };
  const chica = { sub: 'u1', rol: 'op_salon', roles: ['fiambreria'] };

  it('queda la hora y lo de fiambrería, tomado (la ventana deja de sonar)', async () => {
    const { s, cambios } = armar('u1');
    await s.empezar('p1', false, chica);
    expect(cambios[0].armado_empezado_en).toEqual(expect.any(String));
    expect(cambios[1]).toMatchObject({ fiambreria_por: 'u1' });
  });
  it('«Todavía no lo empecé» lo vuelve atrás y no toca quién lo tomó', async () => {
    const { s, cambios } = armar('u1');
    await s.empezar('p1', true, chica);
    expect(cambios).toEqual([{ armado_empezado_en: null }]);
  });
  it('el de otra persona, no', async () => {
    const { s, cambios } = armar('u2');
    await expect(s.empezar('p1', false, chica)).rejects.toThrow('no te lo asignaron');
    expect(cambios).toEqual([]);
  });
});
