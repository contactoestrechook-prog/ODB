import { sinRestosDeMarcado } from './texto-limpio';

// TEXTO CLARO (Leandro, 1/12/2026: «no quiero más cosas así en todo el sistema de ODB a nivel
// gráfico», por «súper desprolijo todo el texto, escrito todo junto, no se entiende»).
//
// UNA sola regla para todo texto libre que lee una persona de la casa (lo que escribe el bot, la
// IA, el sistema o alguien apurado):
//   1) un párrafo largo va en renglones: una oración por renglón;
//   2) no se ven enlaces (el archivo va en un botón), números internos de WhatsApp (+14 cifras
//      o @lid), errores de programa, estados en inglés ni fechas al revés (2026-11-30);
//   3) lo que dice la persona no cambia: solo se ordena.
// Se aplica AL MOSTRAR, así también se ordena todo lo guardado antes.
//
// El panel tiene la misma copia en apps/admin/app/lib/texto-claro.ts (no puede importar de la
// API); solo cambia la primera línea. comun/texto-claro.spec.ts controla que sean iguales.

/** Hasta este largo, un párrafo se lee de corrido; más largo, va en renglones. */
export const LARGO_DE_CORRIDO = 140;

export const SIN_IDENTIFICAR = 'alguien sin identificar';

const ENLACE = /https?:\/\/[^\s<>"'«»]+/g;
// el de un archivo guardado («Archivo: <enlace>», «· comprobante: <enlace>»): vence, y va en su botón
const ENLACE_DE_ARCHIVO = /\s*(?:[·|,;-]\s*)?(?:(?:archivo|comprobante|enlace|link|foto|adjunto)s?\s*:\s*)?https?:\/\/[^\s<>"'«»]+\/storage\/v1\/object\/[^\s<>"'«»]+/gi;
// el id de un chat: con su arroba, o un «+» con 14 cifras o más (ningún teléfono llega a 14)
const CHAT_INTERNO = /\+?\d{8,}@(?:lid|c\.us|s\.whatsapp\.net|g\.us)\b|\+\d{14,}(?!\d)/g;

/** El sitio, para que el enlace se lea: «sello.legal». */
export function dominioDe(enlace: string): string {
  return /^https?:\/\/(?:www\.)?([^/?#:\s]+)/i.exec(enlace)?.[1]?.replace(/[.,;:)]+$/, '') ?? 'enlace';
}

/** «11 5471-3838» del teléfono de verdad; null si es el id interno de un chat o no hay. */
export function telefonoDeVerdad(numero: unknown): string | null {
  const d = String(numero ?? '').replace(/@.*$/, '').replace(/\D/g, '');
  if (!d || d.length >= 14) return null;
  const m = /^549(11)(\d{4})(\d{4})$/.exec(d);
  return m ? `${m[1]} ${m[2]}-${m[3]}` : `+${d}`;
}

/** Por qué falló la IA, para una persona. Lo técnico queda en los registros. */
export function fallaEnCastellano(error: unknown): string {
  const t = String(error ?? '');
  if (/credit balance|billing/i.test(t)) return 'Se acabó el crédito de la IA: hay que recargarlo.';
  if (/authentication|invalid x-api-key|permission_error|\b401\b|\b403\b/i.test(t)) return 'La clave de la IA dejó de funcionar.';
  if (/overloaded|\b529\b/i.test(t)) return 'El servicio de IA está saturado.';
  if (/rate.?limit|\b429\b/i.test(t)) return 'Se llegó al límite de consultas de la IA.';
  if (/ECONN|ETIMEDOUT|fetch failed|timed? ?out|aborted|network/i.test(t)) return 'Se cortó la conexión con la IA.';
  return 'Falló el servicio de IA.';
}

const ESTADOS_DE_SESION: Record<string, string> = {
  FAILED: 'caída', STOPPED: 'apagada', STARTING: 'arrancando', SCAN_QR_CODE: 'desvinculada (falta escanear el QR)', WORKING: 'andando',
};
/** «FAILED» → «caída». */
export const estadoDeSesion = (estado: unknown): string => ESTADOS_DE_SESION[String(estado ?? '')] ?? 'sin respuesta';

/** Saca los pedazos «{"clave":…}» (también los cortados por la mitad) y el «Error: 401» de adelante. */
function sinErroresDePrograma(texto: string): string {
  let t = texto;
  for (let vueltas = 0; vueltas < 5; vueltas += 1) {
    const inicio = t.search(/\{\\*"[\w-]+\\*"\s*:/);
    if (inicio < 0) return t;
    let nivel = 0;
    let fin = -1;
    for (let i = inicio; i < t.length; i += 1) {
      if (t[i] === '{') nivel += 1;
      else if (t[i] === '}' && (nivel -= 1) === 0) { fin = i + 1; break; }
    }
    if (fin < 0) {
      // quedó cortado: termina donde empieza la oración que sigue, o en el final
      const sigue = t.slice(inicio).search(/\.\s+(?=\p{Lu})/u);
      fin = sigue < 0 ? t.length : inicio + sigue;
    }
    const antes = t.slice(0, inicio).replace(/(?:\bError:\s*)?(?:\b\d{3}\s*)?$/i, '');
    const despues = t.slice(fin).replace(/^\s*\.?\s*/, '');
    t = [antes.trim(), fallaEnCastellano(t.slice(0, fin).slice(antes.length)), despues].filter(Boolean).join(' ');
  }
  return t;
}

function fechasAlDerecho(texto: string): string {
  return texto
    .replace(/\b(20\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g, (entero, _a, _m, _d, _h, _mi, zona) => {
      const fecha = new Date(zona ? entero : `${entero}-03:00`);
      if (Number.isNaN(fecha.getTime())) return entero;
      const p = Object.fromEntries(new Intl.DateTimeFormat('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires',
      }).formatToParts(fecha).map((x) => [x.type, x.value]));
      return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
    })
    .replace(/(?<![\w/-])(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w-])/g, '$3/$2/$1');
}

/**
 * El texto limpio, sin partirlo: para un título o un dato dentro de un renglón.
 * `quien`: a quién se nombra donde decía el número interno.
 */
export function textoSinRuido(v: unknown, quien?: string | null): string {
  const t = sinRestosDeMarcado(v);
  if (!t) return '';
  const limpio = sinErroresDePrograma(t)
    .replace(ENLACE_DE_ARCHIVO, '')
    .replace(ENLACE, (e) => dominioDe(e) + (/[.,;:)]+$/.exec(e)?.[0] ?? ''))
    .replace(CHAT_INTERNO, (n) => quien || telefonoDeVerdad(n) || SIN_IDENTIFICAR)
    .replace(/(La sesi[oó]n de WhatsApp est[aá] )([A-Z_]+)/g, (_x, antes, estado) => `${antes}${estadoDeSesion(estado)}`);
  return fechasAlDerecho(limpio)
    .replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:])(?=\s|$)/g, '$1').replace(/[ \t]+$/gm, '')
    .replace(/\s*[·|]\s*$/gm, '').trim();
}

/**
 * Un párrafo, una oración por renglón. Corta después de «SRL.», pero no en las iniciales ni en
 * las abreviaturas («D.V. Catena», «Av. Castex», «Sra. Ana») ni en los números («$52.700»).
 */
export function enOraciones(texto: string | null | undefined): string[] {
  return String(texto ?? '')
    .split(/\n+|(?<=[\p{L}\p{N})"»]{3}[.!?])(?<!(?:^|[^\p{L}])(?:Sra|Dra|Ing|Lic|Gral|Avda|Dto|Dpto|Depto|Nro|Cant|Aprox)\.)\s+(?=[\p{Lu}¿¡"«])/u)
    .map((o) => o.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** El texto en los renglones en que se lee: lo corto, de corrido; lo largo, una oración por renglón. */
export function renglonesClaros(v: unknown, quien?: string | null): string[] {
  return textoSinRuido(v, quien).split('\n').map((p) => p.trim()).filter(Boolean).flatMap((parrafo) => {
    if (parrafo.length <= LARGO_DE_CORRIDO) return [parrafo];
    // «dato · dato · dato»: cada uno en su renglón, si son datos y no un «2 · 3» suelto
    const partes = parrafo.split(/\s+·\s+/);
    const separados = partes.length > 1 && partes.every((x) => x.length >= 8) ? partes : [parrafo];
    return separados.flatMap((x) => enOraciones(x));
  });
}

/** Los enlaces que traía el texto y que se pueden abrir (los de archivos privados vencen y van en su botón). */
export function enlacesDelTexto(v: unknown): string[] {
  const todos = String(v ?? '').match(ENLACE) ?? [];
  return [...new Set(todos.map((e) => e.replace(/[.,;:)]+$/, '')))].filter((e) => !/\/storage\/v1\/object\//.test(e));
}

/** «1 venta», «3 ventas», «2 renglones»: nunca «venta(s)». */
export function cuantos(n: number, uno: string, varios = `${uno}s`): string {
  return `${Number(n).toLocaleString('es-AR')} ${Number(n) === 1 ? uno : varios}`;
}

const PALABRAS: Record<string, string> = {
  cta_cte: 'Cuenta corriente', mercadopago: 'Mercado Pago', mercado_pago: 'Mercado Pago', debito: 'Débito', credito: 'Crédito', dolares: 'Dólares',
  tarjeta_debito: 'Tarjeta de débito', tarjeta_credito: 'Tarjeta de crédito', echeq: 'eCheq', qr: 'QR', pedidosya: 'PedidosYa',
  nota_credito: 'Nota de crédito', en_preparacion: 'En preparación', pickup: 'Retira en el local', domicilio: 'Envío', dueno: 'Dueño',
};
/** Un código del sistema, dicho para una persona: «en_curso» → «En curso», «cta_cte» → «Cuenta corriente». */
export function enPalabras(codigo: unknown): string {
  const c = String(codigo ?? '').trim();
  if (!c) return '—';
  if (PALABRAS[c.toLowerCase()]) return PALABRAS[c.toLowerCase()];
  return /^[a-z0-9áéíóúñ]+(?:_[a-z0-9áéíóúñ]+)*$/.test(c) ? c.charAt(0).toUpperCase() + c.slice(1).replace(/_/g, ' ') : c;
}
