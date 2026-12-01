// Fiambrería también recibe, y cualquier mercadería (Leandro, 1/12/2026: «fiambreria tb puede
// recibir cualquier tipo de mercaderia»): por Salón › Puerta de depósito, en su sucursal, por
// unidad o por kilo. Es la misma pantalla de Recepción: lo que guarda se prueba en
// recepcion/recepcion.spec.ts y quién entra, ahí y en huevos.spec.ts, con el guardia real.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { ComprasService } from '../compras/compras.service';
import { SalonService } from './salon.service';

const PANEL = join(__dirname, '../../../admin/app');
const SUYA = 'suc-sant-thomas';
const PRODUCTOS = [
  { id: 'queso', sku: 'L10021', nombre: 'Queso Sardo por kilo' },
  { id: 'vino', sku: '7791234567890', nombre: 'Vino Rutini 750 ml' },
  { id: 'limpieza', sku: 'L3377', nombre: 'Detergente Magistral' },
];

function servicio() {
  const altas: { tabla: string; fila: any }[] = [];
  const db: any = {
    from(tabla: string) {
      let sku: string | null = null;
      const b: any = {
        select: () => b,
        eq: (col: string, v: string) => { if (col === 'sku') sku = v; return b; },
        insert: (fila: any) => { altas.push({ tabla, fila }); return b; },
        maybeSingle: async () => ({ data: tabla === 'productos' ? PRODUCTOS.find((p) => p.sku === sku) ?? null : tabla === 'usuarios' ? { sucursal_id: SUYA } : null, error: null }),
        single: async () => ({ data: { id: 'ingreso-1', numero: 1 }, error: null }),
        then: (ok: any) => Promise.resolve({ data: null, error: null }).then(ok),
      };
      return b;
    },
  };
  const s: any = Object.create(SalonService.prototype);
  Object.assign(s, { db });
  return { s, altas };
}

// la pantalla anterior, por si quedó abierta en alguna compu o celular: carga igual y no suma
describe('fiambrería carga lo que bajó (pantalla anterior)', () => {
  const quien = { sub: 'milagros', rol: 'fiambreria' };

  it('queso por kilo, vino y limpieza en el mismo remito, con los decimales y en su sucursal', async () => {
    const { s, altas } = servicio();
    const r = await s.crearIngreso({
      proveedorId: 'v1', sucursalId: 'otra-sucursal', numeroRemito: '0001-00012345',
      items: [{ sku: 'L10021', cantidad: 1.05, vencimiento: '2027-03-01' }, { sku: '7791234567890', cantidad: 6 }, { sku: 'L3377', cantidad: 12 }],
    }, quien);
    expect(r).toMatchObject({ ok: true, numero: 1 });
    expect(altas.find((a) => a.tabla === 'ingresos_puerta')!.fila).toMatchObject({ sucursal_id: SUYA, creado_por: 'milagros', numero_remito: '0001-00012345' });
    expect(altas.find((a) => a.tabla === 'ingresos_puerta_items')!.fila.map((i: any) => [i.producto_id, i.cantidad])).toEqual([['queso', 1.05], ['vino', 6], ['limpieza', 12]]);
    // cargar no mueve stock: eso es de administración, con la factura
    expect(altas.map((a) => a.tabla)).toEqual(['ingresos_puerta', 'ingresos_puerta_items']);
  });

  it('sin remito, con cantidad 0 o con un producto que no existe, no se carga nada', async () => {
    for (const [cambio, error] of [
      [{ numeroRemito: ' ' }, /remito/], [{ items: [{ sku: 'L3377', cantidad: 0 }] }, /Cantidad inválida/], [{ items: [{ sku: 'NO-ESTA', cantidad: 1 }] }, /No encuentro/],
    ] as const) {
      const { s, altas } = servicio();
      const bien = { proveedorId: 'v1', numeroRemito: '1', items: [{ sku: 'L3377', cantidad: 1 }] };
      await expect(s.crearIngreso(Object.assign(bien, cambio), quien)).rejects.toThrow(error);
      expect(altas).toEqual([]);
    }
  });
});

describe('Salón › Puerta de depósito', () => {
  it('es la misma pantalla de Recepción, y la anterior ya no está', () => {
    expect(readFileSync(join(PANEL, 'ui/SalonWorkspace.tsx'), 'utf8')).toMatch(/vista === 'puerta' && <RecibirMercaderia /);
    expect(readFileSync(join(PANEL, 'recepcion/page.tsx'), 'utf8')).toContain('<RecibirMercaderia');
    expect(existsSync(join(PANEL, 'ui/salon/Puerta.tsx'))).toBe(false);
  });

  // la lista salía EN BLANCO: la pantalla usa «nombre» y la base sólo tiene razon_social
  it('la lista de proveedores trae el nombre que usa la pantalla', async () => {
    const b: any = new Proxy({}, { get: (_t, m: string) => (m === 'then'
      ? (ok: any) => Promise.resolve({ data: [{ id: 'v1', razon_social: 'Luvik Mayorista', activo: true }], error: null }).then(ok) : () => b) });
    const compras: any = Object.create(ComprasService.prototype);
    Object.assign(compras, { db: { from: () => b, rpc: () => b } });
    expect((await compras.proveedores())[0]).toMatchObject({ id: 'v1', razon_social: 'Luvik Mayorista', nombre: 'Luvik Mayorista' });
    expect(readFileSync(join(PANEL, 'salon/page.tsx'), 'utf8')).toContain('nombre: p.nombre');
  });
});
