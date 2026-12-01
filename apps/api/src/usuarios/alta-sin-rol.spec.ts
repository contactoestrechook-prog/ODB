// EL ALTA ARRANCA SIN ROL MARCADO (Leandro, 1/12/2026, por «Fiambre ODB»: «en el módulo de
// fiambrería se le abrió caja, nada que ver»). El formulario venía con «Caja» marcada y tocar
// otro rol lo sumaba. El 27/11 le había pasado lo mismo a María Belén Avalos (salón).
import { readFileSync } from 'fs';
import { join } from 'path';
import { landingDe, puedeVer } from '../../../admin/app/lib/permisos';

const formulario = readFileSync(join(__dirname, '../../../admin/app/ui/GestionUsuarios.tsx'), 'utf8');

describe('El alta de un usuario', () => {
  it('no trae ningún rol marcado, y sin rol no se puede guardar', () => {
    const vacio = /const FORM_VACIO = \{([\s\S]*?)\n\};/.exec(formulario)![1];
    expect(vacio).toContain('roles: [] as string[]');
    expect(vacio).not.toMatch(/roles: \['/);
    expect(formulario).toContain('disabled={(!soloCompletar && !form.roles.length) || faltaParaCompletar}');
  });

  it('antes de guardar siempre dice por dónde entra, también con un solo rol', () => {
    expect(formulario).toContain('ayuda={ayudaDeRoles(form.roles)}');
    expect(formulario).toContain('`Entra por ${principal}. Podés marcar más de uno`');
  });
});

describe('Fiambrería no tiene nada que ver con la caja', () => {
  it('con «Fiambrería» sola entra a Salón y no ve la Caja ni nada de ventas', () => {
    expect(landingDe(['fiambreria'])).toBe('/salon');
    for (const si of ['/salon', '/presupuestos', '/cambiar-clave']) expect([si, puedeVer(['fiambreria'], si)]).toEqual([si, true]);
    for (const no of ['/caja', '/cierres', '/ventas', '/pedidos', '/salida', '/cheques', '/facturacion', '/usuarios', '/eficiencia', '/inicio']) {
      expect([no, puedeVer(['fiambreria'], no)]).toEqual([no, false]);
    }
  });

  it('así quedaba con «Caja» marcada de más: entraba por la Caja', () => {
    expect(landingDe(['cajero', 'fiambreria'])).toBe('/caja');
    expect(puedeVer(['cajero', 'fiambreria'], '/caja')).toBe(true);
  });
});
