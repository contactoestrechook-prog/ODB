// El armado se abre solo una sola vez (Leandro, 22/12/2026). Ver apps/admin/app/lib/armado-visto.ts.
import { conVistos, elQueSeAbreSolo, guardarVistos, leerVistos, sinVisto } from '../../../admin/app/lib/armado-visto';

const AHORA = Date.parse('2026-12-22T12:00:00Z');
const a = { id: 'a', asignadoEn: '2026-12-22T10:00:00Z' };
const b = { id: 'b', asignadoEn: '2026-12-22T10:05:00Z' };
const c = { id: 'c', asignadoEn: '2026-12-22T12:10:00Z' };

describe('El armado se abre solo una sola vez', () => {
  it('lo recién asignado se abre solo', () => {
    expect(elQueSeAbreSolo([a, b], {})).toBe(a);
  });
  it('al volver a la lista no se abre ninguno de los que ya tenía', () => {
    expect(elQueSeAbreSolo([a, b], conVistos({}, [a, b], AHORA))).toBeNull();
  });
  it('lo que le asignan después sí se abre', () => {
    expect(elQueSeAbreSolo([a, b, c], conVistos({}, [a, b], AHORA))).toBe(c);
  });
  it('si se lo vuelven a asignar, se abre de nuevo', () => {
    const otraVez = { ...a, asignadoEn: '2026-12-22T15:00:00Z' };
    expect(elQueSeAbreSolo([otraVez], conVistos({}, [a], AHORA))).toBe(otraVez);
  });
  it('«Lo finalicé sin querer» lo vuelve a abrir, y a los demás no', () => {
    expect(elQueSeAbreSolo([a, b], sinVisto(conVistos({}, [a, b], AHORA), 'a'))).toBe(a);
  });
  it('lo viejo se borra solo', () => {
    expect(Object.keys(conVistos({ 'x|y': AHORA - 31 * 86_400_000 }, [a], AHORA))).toHaveLength(1);
  });
  it('sobrevive a recargar, y es de cada persona', () => {
    const datos = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => datos.set(k, v) };
    try {
      guardarVistos('u1', conVistos({}, [a], AHORA));
      expect(elQueSeAbreSolo([a], leerVistos('u1'))).toBeNull();
      expect(elQueSeAbreSolo([a], leerVistos('u2'))).toBe(a);
      datos.set('odb_armado_visto_u1', 'roto');
      expect(leerVistos('u1')).toEqual({});
    } finally { delete (globalThis as any).localStorage; }
  });
});
