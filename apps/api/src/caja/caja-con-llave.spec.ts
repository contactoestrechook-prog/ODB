import { ForbiddenException } from '@nestjs/common';
import { CajaService, PERMISO_CAJA_ADMINISTRACION, puedeUsarCaja } from './caja.service';

// CAJAS CON LLAVE (Leandro, 3/12/2026): la Caja Administración «la tiene que abrir
// Jaqueline, Juan, Ana, Romina». La ven, la abren, la cierran y le cargan movimientos
// solo quienes tienen el permiso en usuarios.permisos. Ni el rol de dueño alcanza
// (Melina y Leandro son dueños y no están en la lista).

const LLAVE = PERMISO_CAJA_ADMINISTRACION;
const CAJAS = [
  { id: 'c1', nombre: 'Caja 1', permiso: null, sucursal: { id: 's1', nombre: 'Suc Sant Thomas' } },
  { id: 'c2', nombre: 'Caja 2', permiso: null, sucursal: { id: 's1', nombre: 'Suc Sant Thomas' } },
  { id: 'ca', nombre: 'Caja Administración', permiso: LLAVE, sucursal: { id: 's1', nombre: 'Suc Sant Thomas' } },
];
const USUARIOS: Record<string, { permisos: string[]; activo: boolean }> = {
  romina: { permisos: [LLAVE], activo: true },
  jaqueline: { permisos: [LLAVE], activo: true },
  melina: { permisos: [], activo: true }, // dueña, sin la llave
  cajera: { permisos: ['encargado_caja'], activo: true },
  baja: { permisos: [LLAVE], activo: false },
};

function dbFalsa(opts: { sesion?: any; usuariosFallan?: boolean } = {}) {
  const rpc = jest.fn(() => Promise.resolve({ data: 'ses-nueva', error: null }));
  const inserts: any[] = [];
  const db: any = {
    rpc,
    from: jest.fn((tabla: string) => {
      const filtros: Record<string, any> = {};
      const q: any = {
        select: () => q,
        eq: (c: string, v: any) => { filtros[c] = v; return q; },
        is: () => q,
        order: () => q,
        insert: (v: any) => { inserts.push([tabla, v]); return q; },
        update: () => q,
        single: () => Promise.resolve({ data: { id: 'mov-1' }, error: null }),
        maybeSingle: () => {
          if (tabla === 'usuarios') {
            if (opts.usuariosFallan) return Promise.resolve({ data: null, error: { message: 'caída' } });
            return Promise.resolve({ data: USUARIOS[filtros.id] ?? null, error: null });
          }
          if (tabla === 'cajas') return Promise.resolve({ data: CAJAS.find((c) => c.id === filtros.id) ?? null, error: null });
          if (tabla === 'sesiones_caja') return Promise.resolve({ data: opts.sesion ?? null, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then: (ok: any, mal: any) => {
          const data = tabla === 'cajas' ? CAJAS : [];
          return Promise.resolve({ data, error: null }).then(ok, mal);
        },
      };
      return q;
    }),
  };
  return { db, rpc, inserts };
}

describe('puedeUsarCaja', () => {
  it('una caja sin llave la usa cualquiera de la caja, como siempre', () => {
    expect(puedeUsarCaja({ permiso: null }, [])).toBe(true);
    expect(puedeUsarCaja({ permiso: '  ' }, [])).toBe(true);
  });
  it('una caja con llave, solo quien la tiene', () => {
    expect(puedeUsarCaja({ permiso: LLAVE }, [LLAVE])).toBe(true);
    expect(puedeUsarCaja({ permiso: LLAVE }, ['caja_dueno', 'encargado_caja'])).toBe(false);
    expect(puedeUsarCaja({ permiso: LLAVE }, [])).toBe(false);
  });
});

describe('CajaService.cajas: la lista que ve cada uno', () => {
  const nombres = async (u?: string, o?: any) => (await new CajaService(dbFalsa(o).db).cajas(u)).map((c: any) => c.nombre);

  it('Romina y Jaqueline ven la Caja Administración', async () => {
    expect(await nombres('romina')).toEqual(['Caja 1', 'Caja 2', 'Caja Administración']);
    expect(await nombres('jaqueline')).toContain('Caja Administración');
  });
  it('una cajera y una dueña sin la llave NO la ven; las demás, sí', async () => {
    expect(await nombres('cajera')).toEqual(['Caja 1', 'Caja 2']);
    expect(await nombres('melina')).toEqual(['Caja 1', 'Caja 2']);
  });
  it('dada de baja, o si no se pudo leer la persona: la caja con llave queda cerrada', async () => {
    expect(await nombres('baja')).toEqual(['Caja 1', 'Caja 2']);
    expect(await nombres('romina', { usuariosFallan: true })).toEqual(['Caja 1', 'Caja 2']);
  });
});

describe('CajaService.abrir / cerrar / movimiento con la Caja Administración', () => {
  it('Romina la abre', async () => {
    const { db, rpc } = dbFalsa();
    await expect(new CajaService(db).abrir('ca', 0, 'romina', 'romina')).resolves.toEqual({ sesionId: 'ses-nueva' });
    expect(rpc).toHaveBeenCalledWith('abrir_sesion_caja', expect.objectContaining({ p_caja: 'ca', p_usuario: 'romina' }));
  });
  it('una dueña sin la llave no la abre, ni a nombre de Romina', async () => {
    const { db, rpc } = dbFalsa();
    await expect(new CajaService(db).abrir('ca', 0, 'melina', 'melina')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(new CajaService(db).abrir('ca', 0, 'romina', 'melina')).rejects.toBeInstanceOf(ForbiddenException);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('las otras cajas se abren como siempre, sin mirar permisos', async () => {
    const { db } = dbFalsa();
    await expect(new CajaService(db).abrir('c1', 1000, 'cajera', 'cajera')).resolves.toEqual({ sesionId: 'ses-nueva' });
  });
  it('cerrarla o cargarle un retiro, solo con la llave', async () => {
    const sesion = { id: 'ses-a', cerrada_en: null, usuario_id: 'romina', caja: { nombre: 'Caja Administración', permiso: LLAVE } };
    const { db, rpc, inserts } = dbFalsa({ sesion });
    const svc = new CajaService(db);
    await expect(svc.cerrar('ses-a', 0, 'melina', 'dueno')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.registrarMovimiento({ sesionId: 'ses-a', tipo: 'egreso', monto: 100, motivo: 'retiro' }, 'cajera')).rejects.toBeInstanceOf(ForbiddenException);
    expect(rpc).not.toHaveBeenCalled();
    expect(inserts.filter(([t]) => t === 'caja_movimientos')).toEqual([]);
    await expect(svc.registrarMovimiento({ sesionId: 'ses-a', tipo: 'egreso', monto: 100, motivo: 'retiro' }, 'jaqueline')).resolves.toEqual({ id: 'mov-1' });
  });
});
