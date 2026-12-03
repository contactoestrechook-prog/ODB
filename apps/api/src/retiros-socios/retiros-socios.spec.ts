import { cantidadEscrita, errorEnPalabras, leerRetiro, rangoDelPeriodo, totalesPorSocio, type RetiroVisto } from './retiros-socios';
import { RetirosSociosController } from './retiros-socios.controller';
import { RetirosSociosService } from './retiros-socios.service';
import { ROLES } from '../auth/decorators';

const JP = '11111111-1111-4111-8111-111111111111';
const JAQUI = '22222222-2222-4222-8222-222222222222';
const MELI = '33333333-3333-4333-8333-333333333333';
const ST = '44444444-4444-4444-8444-444444444444';
const VINO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const QUESO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('retiro de socios: lo que se anota', () => {
  it('un retiro bien armado pasa tal cual, con la nota limpia', () => {
    const r = leerRetiro({ socioId: JP, sucursalId: ST, items: [{ productoId: VINO, cantidad: 6 }], nota: '  para el asado  ' });
    expect(r).toEqual({ socioId: JP, sucursalId: ST, items: [{ productoId: VINO, cantidad: 6 }], nota: 'para el asado' });
  });

  it('sin socio, sin sucursal o sin productos, dice qué falta', () => {
    expect(leerRetiro({ sucursalId: ST, items: [{ productoId: VINO, cantidad: 1 }] })).toBe('Elegí qué socio se lo llevó');
    expect(leerRetiro({ socioId: JP, items: [{ productoId: VINO, cantidad: 1 }] })).toBe('Elegí la sucursal de donde salió');
    expect(leerRetiro({ socioId: JP, sucursalId: ST, items: [] })).toBe('Sumá al menos un producto');
  });

  it('la cantidad tiene que ser mayor a 0 y un número de verdad', () => {
    for (const cantidad of [0, -2, '', 'dos', '1,5,2', null]) {
      expect(leerRetiro({ socioId: JP, sucursalId: ST, items: [{ productoId: VINO, cantidad }] })).toBe('Cada producto tiene que llevar una cantidad mayor a 0');
    }
  });

  it('lo que va por peso entra con coma o con punto', () => {
    expect(cantidadEscrita('1,250')).toBe(1.25);
    expect(cantidadEscrita('0.750')).toBe(0.75);
    expect(cantidadEscrita(' 3 ')).toBe(3);
    expect(cantidadEscrita('1.250,5')).toBeNull(); // no se adivina: se vuelve a escribir
  });

  it('el mismo producto dos veces se suma en un renglón', () => {
    const r = leerRetiro({ socioId: JP, sucursalId: ST, items: [{ productoId: QUESO, cantidad: '0,5' }, { productoId: VINO, cantidad: 2 }, { productoId: QUESO.toUpperCase(), cantidad: 0.25 }] });
    expect(r).toEqual({ socioId: JP, sucursalId: ST, nota: null, items: [{ productoId: QUESO, cantidad: 0.75 }, { productoId: VINO, cantidad: 2 }] });
  });

  it('un producto que no se reconoce no entra', () => {
    expect(leerRetiro({ socioId: JP, sucursalId: ST, items: [{ productoId: 'L1307', cantidad: 1 }] })).toMatch(/no se reconoce/);
  });
});

describe('retiro de socios: el período', () => {
  it('el mes en curso, en hora de Buenos Aires', () => {
    expect(rangoDelPeriodo('mes', '2026-12-03')).toEqual({ periodo: 'mes', desde: '2026-12-01T00:00:00-03:00', hasta: '2027-01-01T00:00:00-03:00' });
  });
  it('el mes pasado cruza el año', () => {
    expect(rangoDelPeriodo('mes-pasado', '2027-01-10')).toEqual({ periodo: 'mes-pasado', desde: '2026-12-01T00:00:00-03:00', hasta: '2027-01-01T00:00:00-03:00' });
  });
  it('el año y todo', () => {
    expect(rangoDelPeriodo('anio', '2026-12-03')).toEqual({ periodo: 'anio', desde: '2026-01-01T00:00:00-03:00', hasta: '2027-01-01T00:00:00-03:00' });
    expect(rangoDelPeriodo('todo', '2026-12-03')).toEqual({ periodo: 'todo', desde: null, hasta: null });
  });
  it('algo que no es un período es el mes en curso', () => {
    expect(rangoDelPeriodo('cualquiera', '2026-12-03').periodo).toBe('mes');
    expect(rangoDelPeriodo(undefined, '2026-12-03').periodo).toBe('mes');
  });
});

describe('retiro de socios: cuánto se llevó cada uno', () => {
  const socios = [{ id: JP, nombre: 'Juan Pablo Fernandez' }, { id: JAQUI, nombre: 'Jaqueline Cuadrado' }, { id: MELI, nombre: 'Melina Orsi' }];
  const r = (id: number, socioId: string, totalCosto: number, totalPrecio: number, n: number, anulado = false): RetiroVisto => ({
    id, socioId, socioNombre: 'Otro socio', totalCosto, totalPrecio, anulado, items: Array.from({ length: n }, () => ({ cantidad: 1 })),
  });

  it('suma por socio al costo y a precio de góndola; los anulados no cuentan', () => {
    const t = totalesPorSocio(socios, [r(1, JP, 78089.22, 153600, 2), r(2, JP, 0.1, 0.2, 1), r(3, JAQUI, 9863.64, 15800, 1), r(4, JAQUI, 50000, 90000, 3, true)]);
    expect(t.socios).toEqual([
      { socioId: JP, nombre: 'Juan Pablo Fernandez', retiros: 2, productos: 3, totalCosto: 78089.32, totalPrecio: 153600.2 },
      { socioId: JAQUI, nombre: 'Jaqueline Cuadrado', retiros: 1, productos: 1, totalCosto: 9863.64, totalPrecio: 15800 },
      { socioId: MELI, nombre: 'Melina Orsi', retiros: 0, productos: 0, totalCosto: 0, totalPrecio: 0 },
    ]);
    expect(t.totalCosto).toBe(87952.96);
    expect(t.retiros).toBe(3);
  });

  it('un socio que ya no figura igual aparece con lo que se llevó', () => {
    const t = totalesPorSocio(socios, [r(1, '99999999-9999-4999-8999-999999999999', 1000, 2000, 1)]);
    expect(t.socios).toHaveLength(4);
    expect(t.socios[3]).toMatchObject({ nombre: 'Otro socio', totalCosto: 1000 });
  });
});

describe('retiro de socios: errores y permisos', () => {
  it('los mensajes de la base que ya están en palabras pasan; el resto se aclara', () => {
    expect(errorEnPalabras('Elegí uno de los socios')).toBe('Elegí uno de los socios');
    expect(errorEnPalabras('Ese retiro ya estaba anulado')).toBe('Ese retiro ya estaba anulado');
    expect(errorEnPalabras('deadlock detected')).toBe('No se pudo anotar: deadlock detected');
  });

  it('lo ven y lo anotan dueño, gerencia y administración; anular, solo el dueño', () => {
    expect(Reflect.getMetadata(ROLES, RetirosSociosController)).toEqual(['administrativo', 'gerente', 'dueno']);
    expect(Reflect.getMetadata(ROLES, RetirosSociosController.prototype.anular)).toEqual(['dueno']);
    expect(Reflect.getMetadata(ROLES, RetirosSociosController.prototype.registrar)).toBeUndefined();
  });

  it('anotar manda a la base el retiro revisado, a nombre de quien lo anota', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: { id: 7 }, error: null });
    const servicio = new RetirosSociosService({ rpc } as any);
    await expect(servicio.registrar({ socioId: JP, sucursalId: ST, items: [{ productoId: VINO, cantidad: '2' }] }, 'usuario-1')).resolves.toEqual({ id: 7 });
    expect(rpc).toHaveBeenCalledWith('registrar_retiro_socio', {
      p_socio: JP, p_sucursal: ST, p_items: [{ producto_id: VINO, cantidad: 2 }], p_nota: null, p_usuario: 'usuario-1',
    });
  });

  it('con algo mal armado no llega a la base', async () => {
    const rpc = jest.fn();
    const servicio = new RetirosSociosService({ rpc } as any);
    await expect(servicio.registrar({ socioId: JP, sucursalId: ST, items: [] })).rejects.toThrow('Sumá al menos un producto');
    await expect(servicio.anular('7', '  ')).rejects.toThrow('Escribí por qué se anula');
    await expect(servicio.anular('abc', 'error')).rejects.toThrow('Ese retiro no existe');
    expect(rpc).not.toHaveBeenCalled();
  });
});
