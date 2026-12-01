// LAS VENTAS QUE TODAVÍA NO CONFIRMÓ EL SERVIDOR
// (Leandro, 1/12/2026: «no puede perder ventas el sistema si se corta el sistema»)
//
// Reglas, y por qué:
// 1. La venta se guarda en el disco ANTES de mandarla. Si se corta la luz mientras
//    viaja, al volver se manda sola (el servidor reconoce la repetida por su número).
// 2. Se borra SOLO si el servidor confirmó que la registró. Antes, cualquier error
//    (hasta un 500 con el servidor caído) la sacaba de la cola para siempre.
// 3. Cada venta se guarda por separado. Antes era una sola lista y, con dos pestañas
//    abiertas, una pisaba las ventas de la otra.
// 4. Va a dos lugares: IndexedDB con durabilidad estricta (espera a que esté en el
//    disco; localStorage tarda unos segundos y un corte de luz la perdía) y localStorage.
//    Alcanza con uno. Si ninguno pudo, la caja NO borra el ticket de la pantalla.

export type VentaGuardada = {
  ventaId: string;
  body: any;
  ticket: any;
  ts: number;
  /** lo que se cobró por cada renglón: con esto entra aunque después cambie un precio */
  cobrado?: { sku: string; cantidad: number; precioUnitario: number }[];
  /** el cobro por QR, para unirlo a la venta cuando entre */
  mpCobroId?: string;
  /** se está mandando en este momento: no la manda otro a la vez */
  enCurso?: number | null;
  /** el servidor la rechazó: no se borra, queda a la vista y se reintenta */
  problema?: string | null;
  /** el servidor ya tiene una copia guardada, aunque no la pudo registrar */
  recibida?: boolean;
  ultimo?: number;
};

export type Disco = {
  guardar(v: VentaGuardada): Promise<void>;
  borrar(id: string): Promise<void>;
  todas(): Promise<VentaGuardada[]>;
};

const PREFIJO = 'odb_caja_venta:';
const COLA_VIEJA = 'odb_caja_cola';
const CATALOGO = 'odb_caja_catalogo';
/** lo que se espera la respuesta antes de darla por cortada */
export const ESPERA_MS = 25_000;
/** más que la espera: pasado esto, si quedó «en curso» es que se cortó */
export const EN_CURSO_MS = 45_000;
/** cada cuánto se prueba de nuevo una que el servidor rechazó */
export const REPASO_MS = 5 * 60_000;

// ---------------------------------------------------------------- dónde se guarda
export function discoIndexedDB(fabrica: IDBFactory): Disco {
  const abrir = () => new Promise<IDBDatabase>((ok, no) => {
    const r = fabrica.open('odb-caja', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('ventas', { keyPath: 'ventaId' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('La base de la caja está ocupada'));
  });
  const hacer = async <T,>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await abrir();
    try {
      return await new Promise<T>((ok, no) => {
        // strict: «complete» llega recién cuando está en el disco
        const tx = db.transaction('ventas', modo, { durability: 'strict' });
        const r = f(tx.objectStore('ventas'));
        tx.oncomplete = () => ok(r.result as T);
        tx.onerror = () => no(tx.error);
        tx.onabort = () => no(tx.error ?? new Error('No se pudo guardar'));
      });
    } finally {
      db.close();
    }
  };
  return {
    guardar: (v) => hacer<void>('readwrite', (s) => s.put(v)),
    borrar: (id) => hacer<void>('readwrite', (s) => s.delete(id)),
    todas: () => hacer<VentaGuardada[]>('readonly', (s) => s.getAll()),
  };
}

export function discoLocalStorage(ls: Storage): Disco {
  return {
    async guardar(v) {
      const texto = JSON.stringify(v);
      try {
        ls.setItem(PREFIJO + v.ventaId, texto);
      } catch {
        // sin lugar: la copia del catálogo pesa varios MB y se baja de nuevo; la venta no
        ls.removeItem(CATALOGO);
        ls.setItem(PREFIJO + v.ventaId, texto);
      }
    },
    async borrar(id) { ls.removeItem(PREFIJO + id); },
    async todas() {
      const claves = Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => !!k && k.startsWith(PREFIJO));
      const salida: VentaGuardada[] = [];
      for (const k of claves) {
        try { salida.push(JSON.parse(ls.getItem(k) ?? '')); } catch { /* una ilegible no tapa a las demás, y no se borra */ }
      }
      return salida;
    },
  };
}

export function discosDelNavegador(): Disco[] {
  const discos: Disco[] = [];
  try { if (window.indexedDB) discos.push(discoIndexedDB(window.indexedDB)); } catch { /* bloqueado */ }
  try { if (window.localStorage) discos.push(discoLocalStorage(window.localStorage)); } catch { /* bloqueado */ }
  return discos;
}

// Un disco trabado no puede frenar el cobro
const conTope = <T,>(p: Promise<T>, ms = 4000): Promise<T> =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error('El disco no contestó')), ms))]);

/** true = quedó guardada en al menos un lugar. */
export async function guardarVenta(discos: Disco[], v: VentaGuardada): Promise<boolean> {
  const r = await Promise.allSettled(discos.map((d) => conTope(d.guardar(v))));
  return r.some((x) => x.status === 'fulfilled');
}

/** Si de un lugar no se puede borrar, vuelve a mandarse y el servidor la reconoce. */
export async function borrarVenta(discos: Disco[], id: string): Promise<void> {
  await Promise.allSettled(discos.map((d) => conTope(d.borrar(id))));
}

/** Las de todos los lugares, cada una una vez (la copia más nueva), por hora. */
export async function ventasSinMandar(discos: Disco[]): Promise<VentaGuardada[]> {
  const r = await Promise.allSettled(discos.map((d) => conTope(d.todas())));
  if (discos.length && r.every((x) => x.status === 'rejected')) throw new Error('No se pudieron leer las ventas guardadas en esta computadora');
  const porId = new Map<string, VentaGuardada>();
  for (const x of r) {
    if (x.status !== 'fulfilled') continue;
    for (const v of x.value) {
      if (!v?.ventaId) continue;
      const ya = porId.get(v.ventaId);
      if (!ya || (v.ultimo ?? 0) > (ya.ultimo ?? 0)) porId.set(v.ventaId, v);
    }
  }
  return [...porId.values()].sort((a, b) => a.ts - b.ts);
}

/** Las que estaban en la lista de antes. La lista se borra solo si pasaron TODAS. */
export async function traerColaVieja(discos: Disco[], ls: Pick<Storage, 'getItem' | 'removeItem'>): Promise<void> {
  const texto = ls.getItem(COLA_VIEJA);
  if (!texto) return;
  let viejas: VentaGuardada[];
  try { viejas = JSON.parse(texto); } catch { return; }
  if (!Array.isArray(viejas)) return;
  const pasaron = await Promise.all(viejas.map((v) => (v?.ventaId ? guardarVenta(discos, v) : Promise.resolve(false))));
  if (pasaron.every(Boolean)) ls.removeItem(COLA_VIEJA);
}

// ---------------------------------------------------------------- mandarlas
export type Respuesta = { status: number | null; datos: any };
export type Resultado = 'registrada' | 'reintentar' | 'rechazada';

/**
 * Qué pasó de verdad. «registrada» SOLO si el servidor devolvió el número de la venta:
 * un wifi que pide iniciar sesión también contesta 200, con una página. Es un rechazo
 * solo si una regla dijo que no, con su mensaje; todo lo demás se reintenta.
 */
export function quePaso({ status, datos }: Respuesta): Resultado {
  if (status != null && status >= 200 && status < 300) return datos?.venta_id ? 'registrada' : 'reintentar';
  if (status != null && [400, 403, 409, 422].includes(status) && datos?.message) return 'rechazada';
  return 'reintentar';
}

/** Lo que se manda: la venta de siempre más cuándo fue y cuánto se cobró por renglón. */
export function comoDemorada(v: VentaGuardada): any {
  const items = v.body?.items ?? [];
  const impresos = v.ticket?.items ?? [];
  // las de la lista vieja no traen `cobrado`: el ticket tiene los renglones en el mismo orden
  const cobrado = v.cobrado ?? (items.length === impresos.length
    ? items.map((i: any, n: number) => ({ sku: i.sku, cantidad: i.cantidad, precioUnitario: Number(impresos[n]?.precioUnitario) }))
    : []);
  return { ...v.body, ventaId: v.ventaId, demorada: { vendidaEn: new Date(v.ts).toISOString(), items: cobrado } };
}

export function textoDeError(datos: any): string {
  const m = datos?.message;
  if (typeof m === 'string') return m;
  if (Array.isArray(m)) return m.join('. ');
  return 'El servidor no la aceptó.';
}

/**
 * Manda las que están guardadas, de la más vieja a la más nueva. Un corte frena la
 * ronda. Una rechazada NO se borra ni tapa a las demás.
 */
export async function mandarGuardadas(o: {
  discos: Disco[];
  mandar: (cuerpo: any) => Promise<Respuesta>;
  alRegistrar?: (v: VentaGuardada, datos: any) => void;
  ahora?: () => number;
  /** también las rechazadas hace poco («Mandar ahora» y el cierre) */
  todas?: boolean;
}): Promise<{ registradas: number; cortada: boolean }> {
  const ahora = o.ahora ?? Date.now;
  let registradas = 0;
  for (const v of await ventasSinMandar(o.discos)) {
    if (v.enCurso && ahora() - v.enCurso < EN_CURSO_MS) continue;
    if (v.problema && !o.todas && ahora() - (v.ultimo ?? 0) < REPASO_MS) continue;
    const r = await o.mandar(comoDemorada(v));
    const paso = quePaso(r);
    if (paso === 'reintentar') return { registradas, cortada: true };
    if (paso === 'registrada') {
      await borrarVenta(o.discos, v.ventaId);
      registradas += 1;
      o.alRegistrar?.(v, r.datos);
    } else {
      await guardarVenta(o.discos, { ...v, enCurso: null, problema: textoDeError(r.datos), recibida: v.recibida || r.datos?.recibida === true, ultimo: ahora() });
    }
  }
  return { registradas, cortada: false };
}
