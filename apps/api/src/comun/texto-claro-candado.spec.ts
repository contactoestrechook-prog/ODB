import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

// EL CANDADO DE LAS PANTALLAS PROLIJAS (Leandro, 1/12/2026: «no quiero más cosas así en todo el
// sistema de ODB a nivel gráfico»). Si falla, NO se agrega una excepción para que pase: se
// muestra el texto con <TextoClaro> (kit), el código con enPalabras() y la cantidad con
// cuantos() (lib/texto-claro.ts). Una excepción nueva la decide Leandro.

const PANEL = join(__dirname, '../../../admin/app');
const API = join(__dirname, '..');

function archivos(raiz: string, vale: (nombre: string) => boolean): string[] {
  return readdirSync(raiz, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(raiz, e.name);
    if (e.isDirectory()) return ['node_modules', '.next', 'examen'].includes(e.name) ? [] : archivos(ruta, vale);
    return vale(e.name) ? [ruta] : [];
  });
}

const pantallas = archivos(PANEL, (n) => n.endsWith('.tsx')).map((ruta) => ({ nombre: relative(PANEL, ruta), texto: readFileSync(ruta, 'utf8') }));
const servicios = archivos(API, (n) => n.endsWith('.ts') && !n.endsWith('.spec.ts')).map((ruta) => ({ nombre: relative(API, ruta), texto: readFileSync(ruta, 'utf8') }));

/** Los renglones de código (no los comentarios) que cumplen la regla: «archivo:línea: código». */
function faltas(lista: { nombre: string; texto: string }[], regla: RegExp, salvo: (renglon: string, nombre: string) => boolean = () => false): string[] {
  return lista.flatMap(({ nombre, texto }) => texto.split('\n').flatMap((renglon, i) => {
    const codigo = renglon.trim();
    if (/^(\/\/|\*|\/\*|\{\/\*)/.test(codigo) || !regla.test(renglon) || salvo(renglon, nombre)) return [];
    return [`${nombre}:${i + 1}: ${codigo.slice(0, 140)}`];
  }));
}

it('se están mirando las pantallas y los servicios de verdad', () => {
  expect(pantallas.length).toBeGreaterThan(150);
  expect(servicios.length).toBeGreaterThan(150);
});

describe('en las pantallas', () => {
  it('el texto libre va con <TextoClaro>, nunca crudo', () => {
    // {x.nota}, {x.motivo}… como contenido: puede ser un párrafo, traer un enlace o un número interno
    const crudo = /(?:>|^\s*|[»:] ?)\{[\w.?!]+\.(?:detalle|notas?|motivo|observaciones|consulta|que_se_hizo|regla|explicacion|derivada_motivo|esperando_texto|respuesta_ia|resumen)\}/;
    const PERMITIDAS: [string, RegExp, string][] = [
      ['ui/kit/PlacaRoja.tsx', /r\.detalle/, 'es lo que arma la pantalla, no un texto guardado'],
      ['ui/FichaProveedor.tsx', /m\.detalle/, 'el nombre del comprobante, en una tabla'],
      ['ui/PanelImpuestos.tsx', /a\.motivo/, 'motivo corto y fijo, escrito por el sistema'],
      ['ui/ComprasWorkspace.tsx', /motivo/, 'la carga de la factura: motivos cortos y fijos del sistema, dentro de una oración'],
      ['ui/TraspasosWorkspace.tsx', /v\.motivo|\bnota\b/, 'nota corta entre comillas, dentro de una oración'],
      ['ui/AbastecimientoPanel.tsx', /f(?:resco)?\.motivo/, 'motivo corto y fijo, escrito por el sistema'],
      ['facturacion/[id]/page.tsx', /c\.observaciones/, 'el comprobante del cliente: sale tal como se emitió'],
      ['caja/Caja.tsx', /notaUltima/, 'se pasa a otra pieza, no se muestra'],
    ];
    expect(faltas(pantallas, crudo, (r, n) => n.startsWith('manual/') || PERMITIDAS.some(([a, re]) => a === n && re.test(r)))).toEqual([]);
  });

  it('lo que escribe la IA en un chat va con <TextoClaro> (lo de la persona, tal cual)', () => {
    for (const nombre of ['ui/AsistenteFactura.tsx', 'ui/MesaComprasWorkspace.tsx', 'ui/AbastecimientoPanel.tsx', 'analista/ChatAnalista.tsx']) {
      expect(pantallas.find((p) => p.nombre === nombre)!.texto).toMatch(/<TextoClaro texto=\{m\.texto\} \/>/);
    }
    expect(faltas(pantallas, /<TextoClaro texto=\{t\.r\.respuesta\}/).length).toBeGreaterThan(0);
  });

  it('no se ve código: ni JSON, ni errores técnicos', () => {
    expect(faltas(pantallas, />\s*\{JSON\.stringify\(|\}\s*→\s*\{JSON\.stringify\(/)).toEqual([]);
  });

  it('los estados van en palabras («En curso»), no como los guarda el sistema («en_curso»)', () => {
    expect(faltas(pantallas, />\{[\w.?]+\.(?:estado|medio|canal|origen|accion|status|forma_pago|medio_pago)\}</, (r, n) => n === 'ui/FacturacionWorkspace.tsx' && /c\.medio/.test(r))).toEqual([]);
  });

  it('nada de «venta(s)»: cuantos(n, «venta»)', () => {
    expect(faltas(pantallas, /\}\s*(?:<\/b>\s*)?[a-záéíóúñ]+\((?:s|es)\)/)).toEqual([]);
  });

  it('sin las ventanas grises del navegador: useConfirmar()', () => {
    expect(faltas(pantallas, /window\.(?:alert|confirm|prompt)\(/)).toEqual([]);
  });

  it('ninguna letra más chica que 12 px, y ninguna pantalla con el diseño viejo', () => {
    expect(faltas(pantallas, /text-\[(?:[0-9]|1[01])px\]/)).toEqual([]);
    const viejas = pantallas.filter(({ texto }) => (texto.match(/text-black\/|bg-\[#|text-\[#|border-\[#|(?:emerald|amber|sky|red|neutral|gray)-\d{2,3}/g) ?? []).length > 5);
    expect(viejas.map((p) => p.nombre)).toEqual([]);
  });

  it('los avisos se muestran ordenados y enteros', () => {
    const campanita = pantallas.find((p) => p.nombre === 'ui/CampanaAlertas.tsx')!.texto;
    expect(campanita).toContain('<TextoClaro renglones={a.renglones}');
    expect(campanita).not.toMatch(/line-clamp|a\.detalle/);
    expect(pantallas.find((p) => p.nombre === 'deposito/NotaDePedido.tsx')!.texto).not.toMatch(/line-clamp-4/);
  });
});

describe('en lo que escribe el sistema', () => {
  it('ningún aviso lleva el número interno del chat', () => {
    expect(faltas(servicios, /(?:titulo|detalle)\b.*\+\$\{\s*(?:telefono|identidad|clave|tel|c\.telefono)\b/)).toEqual([]);
  });

  it('ningún aviso lleva enlaces, errores técnicos ni estados en inglés', () => {
    const aviso = /\b(?:titulo|detalle)\s*[:=]/;
    expect(faltas(servicios, /\$\{(?:enlace|comprobanteUrl|extra\.comprobanteUrl)\}|Error: \$\{|\(ack \$|waha_sesion|lineas_whatsapp|está \$\{status/, (r) => !aviso.test(r))).toEqual([]);
  });

  it('nada de «cobro(s)» en lo que se avisa: cuantos()', () => {
    expect(faltas(servicios, /\b(?:titulo|detalle)\b.*\}\s*[a-záéíóúñ]+\((?:s|es)\)/)).toEqual([]);
  });

  it('la campanita y el aviso del celular salen de la misma regla', () => {
    const de = (nombre: string) => servicios.find((s) => s.nombre === nombre)!.texto;
    expect(de('novedades/novedades.controller.ts').match(/alertasParaMostrar\(this\.db/g)).toHaveLength(2);
    expect(de('avisos-celular/avisos-celular.service.ts')).toMatch(/alertasParaMostrar\(this\.db/);
  });
});
