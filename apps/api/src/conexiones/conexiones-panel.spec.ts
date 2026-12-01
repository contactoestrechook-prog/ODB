// Lo que el panel muestra de «Quién está conectado» (1/12/2026): apps/admin/app/lib/conexiones.ts.
import { readFileSync } from 'fs';
import { join } from 'path';
import { aparatoDe, aparatosEnPalabras, cuandoFue, desdeCuando, duracion, horario, nombreDelDia, nombreDePantalla, sinUso } from '../../../admin/app/lib/conexiones';

const AHORA = '2026-12-01T15:00:00-03:00';
const leer = (ruta: string) => readFileSync(join(__dirname, '../../../admin', ruta), 'utf8');

describe('desde qué aparato', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/158.0 Safari/537.36', 'computadora'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'computadora'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 'celular'],
    ['Mozilla/5.0 (Linux; Android 15; SM-A155M) AppleWebKit/537.36 Chrome/158.0 Mobile Safari/537.36', 'celular'],
    ['Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 Chrome/158.0 Safari/537.36', 'tablet'],
    ['', 'computadora'],
  ])('%s', (navegador, aparato) => { expect(aparatoDe(navegador)).toBe(aparato); });

  it('en palabras', () => {
    expect(aparatosEnPalabras(['computadora'])).toBe('Computadora');
    expect(aparatosEnPalabras(['celular', 'computadora'])).toBe('Celular y computadora');
    expect(aparatosEnPalabras([])).toBe('');
  });
});

describe('cuándo fue', () => {
  it.each([
    ['2026-12-01T14:59:40-03:00', 'Recién'],
    ['2026-12-01T14:48:00-03:00', 'Hace 12 min'],
    ['2026-12-01T08:05:00-03:00', 'Hoy a las 08:05'],
    ['2026-11-30T22:30:00-03:00', 'Ayer a las 22:30'],
    ['2026-11-27T12:34:00-03:00', 'Viernes 27/11 a las 12:34'],
    ['2026-11-10T13:09:00-03:00', '10/11/2026 a las 13:09'],
    [null, '—'],
  ])('%s', (cuando, dice) => { expect(cuandoFue(cuando, AHORA)).toBe(dice); });

  it('la duración, el horario y el día', () => {
    expect([0, 8, 60, 310].map(duracion)).toEqual(['0 min', '8 min', '1 h', '5 h 10 min']);
    expect(horario('2026-12-01T08:02:00-03:00', '2026-12-01T10:20:00-03:00')).toBe('De 08:02 a 10:20');
    expect(horario('2026-12-01T08:02:05-03:00', '2026-12-01T08:02:40-03:00')).toBe('A las 08:02');
    expect(['2026-12-01', '2026-11-30', '2026-11-27'].map((d) => nombreDelDia(d, AHORA))).toEqual(['Hoy', 'Ayer', 'Viernes 27 de noviembre']);
  });
});

it('«No lo usó» se dice solo de un día medido entero, nunca del día en que se empezó a medir', () => {
  const desde = '2026-12-01T09:30:00-03:00';
  expect(sinUso('2026-12-01', desde)).toBe('Sin datos');
  expect(sinUso('2026-12-02', desde)).toBe('No lo usó');
  expect(sinUso('2026-12-01', null)).toBe('Sin datos');
  // a las 22:30 de Buenos Aires en Londres ya es otro día
  expect(sinUso('2026-12-01', '2026-12-01T22:30:00-03:00')).toBe('Sin datos');
  expect(desdeCuando(desde, AHORA)).toBe('Se mide desde hoy a las 09:30');
  expect(desdeCuando(desde, '2026-12-05T10:00:00-03:00')).toBe('Se mide desde el 01/12/2026');
  expect(desdeCuando(null, AHORA)).toBe('Se empieza a medir con el primer uso');
});

it('la pantalla va con su nombre, nunca con la ruta', () => {
  const titulos = { '/caja': { titulo: 'Caja' }, '/proveedores': { titulo: 'Proveedores' } };
  expect(nombreDePantalla('/caja', titulos)).toBe('Caja');
  expect(nombreDePantalla('/proveedores/5f0c-12', titulos)).toBe('Proveedores');
  for (const desconocida of ['/otra-cosa', '/', '', null]) expect(nombreDePantalla(desconocida, titulos)).toBeNull();
});

describe('el aviso de uso', () => {
  const registro = leer('app/ui/RegistroDeUso.tsx');

  it('está en todas las pantallas con sesión, sin filtro de rol', () => {
    expect(leer('app/layout.tsx')).toContain('{token && <RegistroDeUso />}');
  });

  it('cuenta solo lo que hace una persona, y nunca manda lo que escribe', () => {
    expect(registro).toContain('if (!e.isTrusted) return;');
    expect(registro).not.toMatch(/pointermove|mousemove|'scroll'/);
    expect(registro).toContain('JSON.stringify({ pantalla: window.location.pathname })');
    expect(registro).not.toMatch(/\.key\b|\.value\b|location\.(href|search)/);
  });

  it('el middleware dice el aparato cuando renueva la sesión', () => {
    expect(leer('middleware.ts')).toContain("[ENCABEZADO_APARATO]: aparatoDe(req.headers.get('user-agent'))");
  });
});
