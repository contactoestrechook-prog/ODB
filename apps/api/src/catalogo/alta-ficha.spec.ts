import { readFileSync } from 'fs';
import { join } from 'path';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '../auth/auth.guard';
import { ORDEN_ROLES } from '../auth/roles';
import { exigirPrecio } from '../pedidos/sin-precio';
import { altaDeProducto, puedeVer, ROLES_ALTA_PRODUCTO } from '../../../admin/app/lib/permisos';
import { haceAltaCompleta, soloLaFicha } from './alta-ficha';
import { ProductosAdminController } from './productos-admin.controller';
import { ProductosAdminService } from './productos-admin.service';

// Leandro, 1/12/2026: «tienen que poder cargar productos de forma manual», también caja y
// depósito en el catálogo; y «no veo crear productos en productos».

/** Pasa por el guard real con los permisos reales del controlador. */
async function entra(metodo: 'crear' | 'revisar' | 'editar' | 'porPeso', roles: string[]) {
  const req: any = { headers: { authorization: 'Bearer x' } };
  const guard = new AuthGuard({ verifyAsync: async () => ({ sub: 'u', rol: roles[0], roles }) } as any, new Reflector());
  await guard.canActivate({
    getHandler: () => ProductosAdminController.prototype[metodo], getClass: () => ProductosAdminController,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any);
  return req;
}

describe('quién puede crear productos', () => {
  it('caja y depósito crean y revisan, pero no editan ni cambian si va por peso', async () => {
    for (const roles of [['cajero'], ['deposito'], ['cajero', 'op_salon'], ['cajero', 'repartidor', 'op_salon']]) {
      await expect(entra('crear', roles)).resolves.toBeTruthy();
      await expect(entra('revisar', roles)).resolves.toBeTruthy();
      await expect(entra('editar', roles)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(entra('porPeso', roles)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('salón, fiambrería y reparto siguen sin poder', async () => {
    for (const roles of [['op_salon'], ['fiambreria'], ['op_salon', 'fiambreria'], ['repartidor'], ['repartidor', 'op_salon']]) {
      await expect(entra('crear', roles)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('cada uno llega a su alta: administración + caja, a la completa; caja sola, a la ficha', async () => {
    const servicio = { crear: jest.fn(), crearFicha: jest.fn() };
    const c = new ProductosAdminController(servicio as any);
    const dto = { nombre: 'Yerba', precio: 1 } as any;
    c.crear(dto, await entra('crear', ['administrativo', 'cajero']));
    expect(servicio.crear).toHaveBeenCalledTimes(1);
    c.crear(dto, await entra('crear', ['cajero', 'op_salon']));
    c.crear(dto, await entra('crear', ['deposito']));
    expect(servicio.crear).toHaveBeenCalledTimes(1);
    expect(servicio.crearFicha).toHaveBeenCalledTimes(2);
  });

  it('el panel y la API deciden lo mismo para cada rol y cada par de roles', async () => {
    for (const a of ORDEN_ROLES) for (const b of ORDEN_ROLES) {
      const roles = [...new Set([a, b])];
      const enApi = await entra('crear', roles).then(() => (haceAltaCompleta(roles) ? 'completa' : 'ficha'), () => null);
      expect([roles, altaDeProducto(roles)]).toEqual([roles, enApi]);
      // el menú lo muestra a los mismos, y la página les abre
      expect(roles.some((r) => ROLES_ALTA_PRODUCTO.includes(r))).toBe(enApi !== null);
      if (enApi) expect([roles, puedeVer(roles, '/productos/nuevo')]).toEqual([roles, true]);
    }
  });
});

describe('la ficha: solo lo permitido', () => {
  it('descarta precio, costo, stock, proveedor y lo demás, aunque lo manden', () => {
    const f = soloLaFicha({
      nombre: '  Yerba   Playadito ', codigoBarras: ' 779 ', codigosBarras: ['1', '', 5 as any], unidadesPack: 10, volumenMl: -3,
      precio: 1, costo: 1, precioCaja: 1, precioMayorista: 1, stockInicial: [{ sucursalId: 's', cantidad: 99 }],
      proveedores: [{ proveedorId: 'p', costo: 1 }], sku: 'L1', plu: '3931', alicuotaIva: 0, aliasBusqueda: 'x', descripcion: 'x', activo: false,
    } as any);
    expect(f).toEqual({
      nombre: 'Yerba Playadito', rubro: undefined, marca: undefined, codigoBarras: '779', codigosBarras: ['1'],
      volumenMl: undefined, unidadesPack: 10, graduacion: undefined, esAlcohol: false, vendidoPorPeso: false, controlaVencimiento: false,
    });
  });

  it('con graduación es +18 aunque no lo marquen', () => {
    expect(soloLaFicha({ nombre: 'Vino', graduacion: 13.5 }).esAlcohol).toBe(true);
  });
});

/** Una base mínima: anota lo que se inserta y contesta lo que le digan. */
function base({ parecidos = [], rubros = [{ id: 'r' }], usuarios = [], fallan = [] }: {
  parecidos?: any[]; rubros?: any[]; usuarios?: any[]; fallan?: string[];
} = {}) {
  const insertado: Record<string, any[]> = {};
  const db = {
    from(tabla: string) {
      let inserta = false;
      const b: any = {};
      for (const m of ['select', 'limit', 'like', 'ilike', 'eq', 'in']) b[m] = () => b;
      b.insert = (filas: any) => { inserta = true; (insertado[tabla] ??= []).push(...[filas].flat()); return b; };
      b.then = (ok: any, mal: any) => {
        const data = inserta ? null : tabla === 'productos' ? parecidos : tabla === 'categorias' ? rubros : tabla === 'usuarios' ? usuarios : [];
        return Promise.resolve(fallan.includes(tabla) ? { data: null, error: { message: 'se cortó' } } : { data, error: null }).then(ok, mal);
      };
      return b;
    },
  };
  const servicio = new ProductosAdminService(db as any, {} as any);
  (servicio as any).log = { warn: jest.fn() };
  const crear = jest.spyOn(servicio, 'crear').mockResolvedValue({ id: 'p1', sku: '41000' });
  return { servicio, crear, insertado };
}

const USUARIOS = [
  { id: 'caja', nombre: 'Alexis', rol: 'cajero', roles: ['cajero'] },
  { id: 'adm1', nombre: 'Ana', rol: 'administrativo', roles: ['administrativo', 'cajero'] },
  { id: 'adm2', nombre: 'Romina', rol: 'administrativo', roles: ['administrativo'] },
];

describe('crear con solo la ficha', () => {
  it('si hay parecidos no lo crea; si dice que es otro, sí', async () => {
    const { servicio, crear } = base({ parecidos: [{ sku: 'L1', nombre: 'Yerba Playadito 500 g', activo: true }], usuarios: USUARIOS });
    await expect(servicio.crearFicha({ nombre: 'Yerba Playadito' }, 'caja')).rejects.toThrow(/Yerba Playadito 500 g.*Ninguno es este/);
    await expect(servicio.crearFicha({ nombre: 'Yerba Playadito', esOtroProducto: 'true' as any }, 'caja')).rejects.toThrow(/parecidos/);
    expect(crear).not.toHaveBeenCalled();
    await expect(servicio.crearFicha({ nombre: 'Yerba Playadito', esOtroProducto: true }, 'caja')).resolves.toEqual({ id: 'p1', sku: '41000', soloFicha: true });
    expect(crear).toHaveBeenCalledTimes(1);
  });

  it('no crea rubros, y sin nombre no sigue', async () => {
    const { servicio, crear } = base({ rubros: [] });
    await expect(servicio.crearFicha({ nombre: 'Yerba nueva', rubro: 'Llerbas' })).rejects.toThrow('Ese rubro no existe');
    await expect(servicio.crearFicha({ nombre: '   ' })).rejects.toThrow('El nombre es obligatorio');
    expect(crear).not.toHaveBeenCalled();
  });

  it('al alta le llega la ficha limpia; avisa a toda administración y queda quién lo cargó', async () => {
    const { servicio, crear, insertado } = base({ usuarios: USUARIOS });
    await servicio.crearFicha({ nombre: 'Yerba nueva', precio: 1, stockInicial: [{ sucursalId: 's', cantidad: 9 }] } as any, 'caja');
    expect(crear.mock.calls[0][0]).not.toHaveProperty('precio');
    expect(crear.mock.calls[0][0]).not.toHaveProperty('stockInicial');
    expect(insertado.alertas_internas.map((a) => a.para_usuario)).toEqual(['adm1', 'adm2']);
    expect(insertado.alertas_internas[0]).toMatchObject({
      tipo: 'producto_nuevo', titulo: 'Producto nuevo para completar: Yerba nueva',
      detalle: 'Lo cargó Alexis.\nFaltan el precio y el costo.\nSin precio, la caja no lo puede vender.',
      referencia: { sku: '41000', link: '/productos/41000' },
    });
    expect(insertado.auditoria[0]).toMatchObject({ usuario_id: 'caja', accion: 'producto_creado_sin_precio', entidad_id: 'p1' });
  });

  it('sin nadie de administración, el aviso va a la dirección', async () => {
    const { servicio, insertado } = base({ usuarios: [USUARIOS[0]] });
    await servicio.crearFicha({ nombre: 'Yerba nueva' }, 'caja');
    expect(insertado.alertas_internas.map((a) => a.para_usuario)).toEqual([null]);
  });

  it('si fallan el aviso y la auditoría, el producto queda creado igual', async () => {
    const { servicio } = base({ usuarios: USUARIOS, fallan: ['alertas_internas', 'auditoria'] });
    await expect(servicio.crearFicha({ nombre: 'Yerba nueva' }, 'caja')).resolves.toMatchObject({ sku: '41000' });
    expect((servicio as any).log.warn).toHaveBeenCalledTimes(2);
  });
});

describe('un pedido cargado a mano no lleva productos sin precio', () => {
  const conPrecios = (filas: any[], error: any = null) => ({
    rpc: jest.fn(async () => ({ data: filas, error })),
    from: () => ({ select: () => ({ in: async () => ({ data: [{ nombre: 'Yerba nueva' }] }) }) }),
  });

  it('frena el que no tiene ninguno y dice cuál', async () => {
    await expect(exigirPrecio(conPrecios([{ producto_id: 'a', precio_final: 100 }]), ['a', 'b'])).rejects.toThrow(/sin precio: Yerba nueva/);
    await expect(exigirPrecio(conPrecios([{ producto_id: 'b', precio_final: null, precio_lista: null }]), ['b'])).rejects.toThrow(/sin precio/);
  });

  it('pasan los que tienen precio, también uno cargado en $0, y los repetidos', async () => {
    await expect(exigirPrecio(conPrecios([{ producto_id: 'a', precio_lista: 100 }, { producto_id: 'b', precio_final: 0 }]), ['a', 'b', 'a'])).resolves.toBeUndefined();
  });

  it('si no se pueden leer los precios, no lo deja pasar a ciegas', async () => {
    await expect(exigirPrecio(conPrecios([], { message: 'x' }), ['a'])).rejects.toThrow('Probá de nuevo');
  });

  it('está puesto antes de crear en los dos caminos manuales', () => {
    const lee = (f: string) => readFileSync(join(__dirname, '../pedidos', f), 'utf8');
    const pegado = lee('pedidos.service.ts').split('async recibirWhatsApp(')[1];
    const charla = lee('charla-a-pedido.service.ts').split('async crear(')[1];
    for (const [cuerpo, crea] of [[pegado, 'this.crear('], [charla, 'this.pedidos.crear(']]) {
      expect(cuerpo.indexOf('await exigirPrecio(')).toBeGreaterThan(-1);
      expect(cuerpo.indexOf('await exigirPrecio(')).toBeLessThan(cuerpo.indexOf(crea));
    }
  });
});

describe('el alta se ve en Productos', () => {
  const lee = (f: string) => readFileSync(join(__dirname, '../../../admin/app', f), 'utf8');

  it('el botón va antes del buscador y las fotos después del listado, con su lista cerrada', () => {
    const p = lee('productos/page.tsx');
    expect(p.match(/href="\/productos\/nuevo"/g)).toHaveLength(1);
    expect(p.indexOf('href="/productos/nuevo"')).toBeLessThan(p.indexOf('<form'));
    expect(p.indexOf('<FotosExternas />')).toBeGreaterThan(p.indexOf('<TablaResponsiva'));
    expect(lee('ui/FotosExternas.tsx')).toContain('{verDudosas && dudosas.map(');
  });

  it('está en el menú', () => {
    expect(lee('ui/Header.tsx')).toContain("{ href: '/productos/nuevo', label: 'Nuevo producto'");
  });
});
