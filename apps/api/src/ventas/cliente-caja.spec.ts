import { BadRequestException } from '@nestjs/common';
import { VentasService } from './ventas.service';

// 3/12/2026 (Leandro: «en caja cuando pongo el cuit de los clientes de odb no me los
// trae»). Los clientes del sistema anterior (cuentas corrientes, empresas) están por
// CUIT y muchos no tienen DNI; un mismo CUIT puede ser varias cuentas. Se fija:
// - por CUIT se encuentra al cliente aunque no tenga DNI
// - si el CUIT es de varias cuentas, vuelven todas para elegir (antes, una cualquiera)
// - el elegido de la lista se trae por su id
// - la venta y la cuenta corriente van con el id del elegido

type Filtro = [string, string, unknown];
type Clientes = (filtros: Filtro[]) => any[];

const ID = '6f1d2c3b-1111-4222-8333-944455556666';
const OTRO = '6f1d2c3b-1111-4222-8333-944455557777';

function dbFalsa(clientes: Clientes, rpc: Record<string, any> = {}) {
  const llamadas: { rpc: [string, any][]; filtros: Filtro[][] } = { rpc: [], filtros: [] };
  const db: any = {
    rpc: jest.fn((fn: string, args: any) => {
      llamadas.rpc.push([fn, args]);
      const data = rpc[fn] === undefined ? null : JSON.parse(JSON.stringify(rpc[fn]));
      return Promise.resolve({ data, error: rpc[fn] === undefined ? { message: `rpc ${fn} sin mock` } : null });
    }),
    from: jest.fn((tabla: string) => {
      const filtros: Filtro[] = [];
      llamadas.filtros.push(filtros);
      const filas = () => (tabla === 'clientes' ? clientes(filtros) : tabla === 'productos' ? [{ id: 'p-1' }] : []);
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtros.push(['eq', c, v]); return q; },
        or: (v: string) => { filtros.push(['or', v, null]); return q; },
        in: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: () => Promise.resolve({ data: filas()[0] ?? null, error: null }),
        single: () => Promise.resolve({ data: filas()[0] ?? null, error: null }),
        then: (res: any) => Promise.resolve({ data: filas(), error: null }).then(res),
      };
      return q;
    }),
  };
  return { db, llamadas };
}

function servicio(clientes: Clientes, rpc: Record<string, any> = {}) {
  const { db, llamadas } = dbFalsa(clientes, { perfil_compra: { listo: false, compras: 0 }, ...rpc });
  const fact = { emitir: jest.fn().mockResolvedValue({ id: 'comp-1' }) };
  const caja = { consumirAutorizacion: jest.fn() };
  const mp = { pagoMPDeVenta: jest.fn(), reembolsar: jest.fn() };
  const svc = new VentasService(db, fact as any, caja as any, mp as any);
  return { svc, llamadas };
}

const empresa = { id: ID, dni: null, cuit: '30709435457', razon_social: 'Alvens s.a.', nombre: null, cta_cte_habilitada: true, saldo_cta_cte: 0, limite_credito: 0 };
const edificio1 = { id: ID, dni: null, cuit: '30696164203', nombre: 'St Thomas 635', cta_cte_habilitada: false };
const edificio2 = { id: OTRO, dni: null, cuit: '30696164203', nombre: 'Argos Mutual', cta_cte_habilitada: false };

// la base: busca por DNI (eq dni) o por CUIT (or cuit.eq...) o por id (eq id)
const base = (todos: any[]): Clientes => (filtros) => {
  for (const [tipo, col, v] of filtros) {
    if (tipo === 'eq' && col === 'dni') return todos.filter((c) => c.dni === v);
    if (tipo === 'eq' && col === 'id') return todos.filter((c) => c.id === v);
    if (tipo === 'or') return todos.filter((c) => c.cuit && col.includes(`cuit.eq.${c.cuit}`));
  }
  return todos;
};

describe('Caja: el cliente por CUIT', () => {
  it('encuentra por CUIT al cliente que no tiene DNI (con o sin guiones)', async () => {
    const { svc } = servicio(base([empresa]));
    for (const doc of ['30709435457', '30-70943545-7']) {
      const r: any = await svc.clientePorDni(doc);
      expect(r.existe).toBe(true);
      expect(r.id).toBe(ID);
      expect(r.razonSocial).toBe('Alvens s.a.');
      expect(r.ctaCte.habilitada).toBe(true);
    }
  });

  it('si el CUIT es de varias cuentas, las devuelve todas para elegir', async () => {
    const { svc } = servicio(base([edificio1, edificio2]));
    const r: any = await svc.clientePorDni('30696164203');
    expect(r.existe).toBe(false);
    expect(r.opciones.map((o: any) => [o.id, o.nombre])).toEqual([[ID, 'St Thomas 635'], [OTRO, 'Argos Mutual']]);
  });

  it('el elegido de la lista se trae por su id', async () => {
    const { svc } = servicio(base([edificio1, edificio2]));
    const r: any = await svc.clientePorId(OTRO);
    expect(r.existe).toBe(true);
    expect(r.nombre).toBe('Argos Mutual');
  });

  it('un id que no es un id no llega a la base', async () => {
    const { svc, llamadas } = servicio(base([empresa]));
    await expect(svc.clientePorId('30709435457')).rejects.toBeInstanceOf(BadRequestException);
    expect(llamadas.filtros).toHaveLength(0);
  });

  it('un nombre que no existe no es un cliente nuevo con ese «DNI»', async () => {
    const { svc } = servicio(base([empresa]));
    const r: any = await svc.clientePorDni('eurocar');
    expect(r.existe).toBe(false);
    expect(r.opciones).toBeUndefined();
  });
});

describe('Caja: la venta va con el cliente elegido', () => {
  const dto = { sucursalId: 'suc-1', items: [{ sku: 'CER-1', cantidad: 1 }], pagos: [{ medio: 'efectivo', monto: 100 }] };
  const rpc = { registrar_venta: { venta_id: 'v-1', total: 100 } };

  it('manda el id del cliente a la base', async () => {
    const { svc, llamadas } = servicio(base([empresa]), rpc);
    await svc.registrar({ ...dto, clienteId: ID } as any);
    const args = llamadas.rpc.find(([fn]) => fn === 'registrar_venta')?.[1];
    expect(args.p_cliente_id).toBe(ID);
  });

  it('sin cliente elegido no manda id (las llamadas de siempre no cambian)', async () => {
    const { svc, llamadas } = servicio(base([empresa]), rpc);
    await svc.registrar({ ...dto, clienteDni: '30123456' } as any);
    const args = llamadas.rpc.find(([fn]) => fn === 'registrar_venta')?.[1];
    expect(args).not.toHaveProperty('p_cliente_id');
    expect(args.p_cliente_dni).toBe('30123456');
  });

  it('cuenta corriente: alcanza con el cliente elegido, aunque no tenga DNI', async () => {
    const { svc, llamadas } = servicio(base([empresa]), rpc);
    await svc.registrar({ ...dto, pagos: [{ medio: 'cta_cte', monto: 100 }], clienteId: ID } as any);
    const porId = llamadas.filtros.some((f) => f.some(([t, c, v]) => t === 'eq' && c === 'id' && v === ID));
    expect(porId).toBe(true);
    expect(llamadas.rpc.map(([fn]) => fn)).toContain('registrar_venta');
  });

  it('cuenta corriente sin cliente sigue frenando', async () => {
    const { svc } = servicio(base([empresa]), rpc);
    await expect(svc.registrar({ ...dto, pagos: [{ medio: 'cta_cte', monto: 100 }] } as any)).rejects.toThrow('identificá al cliente');
  });
});
