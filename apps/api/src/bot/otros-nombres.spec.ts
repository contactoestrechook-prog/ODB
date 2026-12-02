// Queso de máquina = queso Danbo (1/12/2026). El porqué, en otros-nombres.ts.
import { SYSTEM_PEDIDOS } from './agente-bot';
import { BotService } from './bot.service';
import {
  AVISO_QUESO_DE_MAQUINA, avisoDeLaBusqueda, avisoDeQuesoDeMaquina, comoEstaEnElCatalogo, noVaPorDefecto, pideQuesoDeMaquina,
} from './otros-nombres';

process.env.ANTHROPIC_API_KEY ??= 'test';

// Los mensajes de la charla, tal cual llegaron (los audios, ya transcriptos)
const PEDIDO = 'Jamón cocido 200 gr \n Queso de máquina 200 gr \nRoquefort 200 gr \nSalchichas x 6\nSi queres decime que marcas tenes y la elijo';
const RECHAZO = 'No, el queso cremoso no, el queso de máquina quiero, porque el cremoso punta agua no, yo quiero el queso cremoso de máquina, porque si tenés de punta agua, bárbaro, que es el del queso de barra, ¿no?, hablo.';
const CIERRE = 'Perfecto. Sí, buenísimo, entonces. Sí, el Paladín, lo mismo. Buenísimo.';

describe('¿pide queso de máquina?', () => {
  it.each([
    PEDIDO, RECHAZO,
    '250 de queso de maquina', '200 queso maquina ', '- 300 de queso de máquina la Paulina', 'Queso de maquina sancor 250 grs',
    'Queso de maquina 300gr', 'Ojo que es queso de máquina!!!', 'les puedo pedir 150gr de queso de maquina?',
    'queso sancor de máquina', 'queso de máquina y roquefort', 'queso de máquina de La Paulina', 'queso tybo de máquina no, queso de máquina',
  ])('sí: %s', (t) => expect(pideQuesoDeMaquina(t)).toBe(true));

  it.each([
    'queso y una máquina descartable', 'queso rallado y la máquina Gillette', 'queso con una maquina', 'queso y una máquina de afeitar', 'queso, máquina de afeitar', 'queso\nmaquina de afeitar', 'queso rallado y maquina de café', 'una maquina de afeitar y queso',
    'queso maquina de afeitar', '200 g de queso cremoso', 'queso de barra', 'jamón de máquina', 'queso tybo de máquina', 'queso de máquina tybo', 'queso de máquina tipo gouda', CIERRE, '',
  ])('no: %s', (t) => expect(pideQuesoDeMaquina(t)).toBe(false));
});

describe('la búsqueda va con el nombre del catálogo', () => {
  it.each([
    ['queso de maquina', 'queso danbo'],
    ['Queso de Máquina', 'queso danbo'],
    ['queso maquina', 'queso danbo'],
    ['queso de maquina de barra', 'queso danbo'],
    ['queso cremoso de maquina', 'queso danbo'],
    ['queso danbo de maquina', 'queso danbo'],
    ['queso de máquina punta del agua', 'queso danbo punta del agua'],
    ['queso punta del agua de máquina', 'queso danbo punta del agua'],
    ['queso de maquina la paulina', 'queso danbo la paulina'],
    ['queso dambo', 'queso danbo'],
    ['dambo sancor', 'danbo sancor'],
  ])('%s → %s', (q, va) => expect(comoEstaEnElCatalogo(q)).toBe(va));

  it.each([
    'queso', 'Queso Danbo', 'queso cremoso', 'queso cremoso punta del agua', 'queso de barra', 'queso tybo de maquina', 'queso de maquina tybo',
    'maquina de afeitar', 'L3263', '7790001234567', 'Queso Adler Dambo fetas', 'dambo en fetas', 'jamón cocido', '',
  ])('%s queda igual', (q) => expect(comoEstaEnElCatalogo(q)).toBe(q));
});

// ---- La búsqueda del bot de punta a punta ----
// Los quesos con sus ventas, y lo que devuelve la base para cada búsqueda
// (buscar_productos y stock_consulta, en solo lectura, el 1/12/2026).
type P = { sku: string; nombre: string; vendidas: number };
const CREMOSO: P = { sku: 'L3263', nombre: 'Queso Cremoso Punta del Agua x fraccion', vendidas: 660 };
const SANCOR: P = { sku: 'L6733', nombre: 'Queso Danbo Sancor x fraccion', vendidas: 577 };
const SERENISIMA: P = { sku: 'L4468', nombre: 'Queso Danbo La Serenisima x fraccion', vendidas: 453 };
const DANBO_PUNTA: P = { sku: 'L4655', nombre: 'Queso Danbo Punta del Agua x fraccion', vendidas: 431 };
const TARANTELA: P = { sku: 'L12007', nombre: 'Barra Danbo Tarantela  x fraccion', vendidas: 339 };
const FERMIER: P = { sku: 'L9466', nombre: 'Queso Danbo Frances Fermier', vendidas: 91 };
const TYBO_PUNTA: P = { sku: 'L13072', nombre: 'Barra tybo punta de agua x fraccion', vendidas: 0 };
const ESQUINAS: P = { sku: 'Q4E', nombre: 'Queso 4 esquinas Ventimiglia x fraccion', vendidas: 8 };
const QUESOS = [CREMOSO, SANCOR, SERENISIMA, DANBO_PUNTA, TARANTELA, FERMIER, TYBO_PUNTA, ESQUINAS];
const EN_LA_BASE: Record<string, P[]> = {
  'queso': QUESOS,
  'queso cremoso': [CREMOSO],
  'queso de maquina': [ESQUINAS],
  'queso%de%maquina': [ESQUINAS],
  'queso danbo': [SANCOR, SERENISIMA, DANBO_PUNTA, TARANTELA, FERMIER],
  'queso danbo punta del agua': [DANBO_PUNTA],
  'queso de maquina punta del agua': [CREMOSO, DANBO_PUNTA, TYBO_PUNTA],
};

function bot() {
  const db: any = {
    rpc: async (fn: string, a: any) => ({ data: fn === 'catalogo_precios_bot' ? a.p_ids.map((id: string) => ({ producto_id: id, precio_final: 1000, precio_lista: 1000 })) : null, error: null }),
    from(tabla: string) {
      const filtros: any[] = [];
      const res = () => {
        if (tabla === 'categorias') return { data: [{ id: 'c-quesos', nombre: 'quesos' }], error: null };
        if (tabla === 'sucursales') return { data: { id: 'st', nombre: 'Suc Sant Thomas' }, error: null };
        if (tabla !== 'productos') return { data: null, error: null };
        const ficha = (p: P) => ({ id: `id-${p.sku}`, sku: p.sku, nombre: p.nombre, activo: true, es_alcohol: false, unidades_pack: 1, vendido_por_peso: true, unidades_vendidas: p.vendidas, categoria_id: 'c-quesos', categoria: { nombre: 'quesos' }, stock: [{ cantidad: 5, sucursal_id: 'st', sucursal: { nombre: 'Suc Sant Thomas' } }] });
        const enSku = filtros.find((f) => f[0] === 'in' && f[1] === 'sku');
        const uno = filtros.find((f) => f[0] === 'eq' && f[1] === 'sku');
        if (uno) return { data: QUESOS.filter((p) => p.sku === uno[2]).map(ficha)[0] ?? null, error: null };
        return { data: QUESOS.filter((p) => !enSku || enSku[2].includes(p.sku)).map(ficha), error: null };
      };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res();
          return (...args: any[]) => { filtros.push([String(k), ...args]); return b; };
        },
      });
      return b;
    },
  };
  const buscadas: string[] = [];
  const catalogo: any = {
    consultarStock: async (q: string) => {
      buscadas.push(q);
      return { items: (EN_LA_BASE[q.toLowerCase()] ?? []).map((p) => ({ sku: p.sku, nombre: p.nombre, codigo: null, total: 5, sucursales: [{ sucursal: 'Suc Sant Thomas', cantidad: 5 }] })) };
    },
  };
  const s: any = new BotService(db, {} as any, catalogo, {} as any, {} as any);
  s.identificarCliente = async () => ({ existe: false });
  return { s, buscadas };
}
const porDefecto = (r: any) => r.items.find((i: any) => i.porDefecto)?.nombre ?? null;

describe('buscarProductos', () => {
  it('«queso de máquina»: va un Danbo por defecto (el más vendido), nunca el cremoso', async () => {
    const { s, buscadas } = bot();
    const r = await s.buscarProductos('queso de máquina');
    expect(buscadas[0]).toBe('queso danbo');
    expect(porDefecto(r)).toBe(SANCOR.nombre);
    expect(r.items.map((i: any) => i.nombre)).not.toContain(CREMOSO.nombre);
    expect(r.otroNombre).toBe(AVISO_QUESO_DE_MAQUINA);
  });

  it('con la marca que quería el cliente: el Danbo Punta del Agua, no el Cremoso Punta del Agua', async () => {
    for (const q of ['queso de máquina punta del agua', 'queso cremoso de máquina punta del agua', 'queso punta del agua de máquina']) {
      expect([q, porDefecto(await bot().s.buscarProductos(q))]).toEqual([q, DANBO_PUNTA.nombre]);
    }
  });

  it('si busca «queso» a secas y el cliente pidió el de máquina: avisa y el cremoso no va por defecto', async () => {
    const r = await bot().s.buscarProductos('queso', undefined, undefined, [PEDIDO]);
    expect([r.otroNombre, porDefecto(r)]).toEqual([AVISO_QUESO_DE_MAQUINA, null]);
    // se acuerda aunque lo último que dijo sea otra cosa
    expect((await bot().s.buscarProductos('queso', undefined, undefined, [PEDIDO, RECHAZO, CIERRE])).otroNombre).toBe(AVISO_QUESO_DE_MAQUINA);
  });

  it('lo demás no cambia: «queso» sin el pedido de máquina, y «queso cremoso» si también lo pidió', async () => {
    const queso = await bot().s.buscarProductos('queso', undefined, undefined, ['200 g de queso']);
    expect([queso.otroNombre, porDefecto(queso)]).toEqual([undefined, CREMOSO.nombre]);
    const cremoso = await bot().s.buscarProductos('queso cremoso', undefined, undefined, ['queso de máquina y queso cremoso']);
    expect(porDefecto(cremoso)).toBe(CREMOSO.nombre);
  });

  it('la herramienta le pasa a la búsqueda lo que dijo el cliente', async () => {
    const { s } = bot();
    const out = await s.ejecutarHerramienta({ type: 'tool_use', id: 'b1', name: 'buscar_productos', input: { q: 'queso' } }, '5491100000000', 'odb', { ultimosCliente: [PEDIDO, RECHAZO] });
    expect(JSON.parse(String(out.content)).otroNombre).toBe(AVISO_QUESO_DE_MAQUINA);
  });
});

describe('el aviso de la búsqueda', () => {
  it('solo para quesos: el jamón, el roquefort y el tybo del mismo pedido van como los pidió', () => {
    for (const q of ['jamon cocido', 'roquefort', 'queso roquefort', 'queso tybo', 'salchichas', 'barra de cereal']) expect([q, avisoDeLaBusqueda(q, [PEDIDO])]).toEqual([q, null]);
    for (const q of ['queso', 'cremoso', 'punta del agua', 'queso punta de agua']) expect([q, avisoDeLaBusqueda(q, [PEDIDO])]).toEqual([q, AVISO_QUESO_DE_MAQUINA]);
    expect(avisoDeLaBusqueda('queso', [])).toBeNull();
  });

  it('el cremoso deja de ir por defecto solo con el aviso y si no lo buscó', () => {
    expect(noVaPorDefecto(CREMOSO.nombre, 'queso', AVISO_QUESO_DE_MAQUINA)).toBe(true);
    expect(noVaPorDefecto(CREMOSO.nombre, 'queso', null)).toBe(false);
    expect(noVaPorDefecto(CREMOSO.nombre, 'queso cremoso', AVISO_QUESO_DE_MAQUINA)).toBe(false);
    expect(noVaPorDefecto(SANCOR.nombre, 'queso', AVISO_QUESO_DE_MAQUINA)).toBe(false);
  });
});

describe('al cotizar', () => {
  const charla = [PEDIDO, RECHAZO, CIERRE];

  it('avisa si va el cremoso y ningún Danbo, aunque lo último que dijo sea «perfecto»', async () => {
    expect(avisoDeQuesoDeMaquina([{ nombre: 'Jamón Cocido Paladini' }, CREMOSO], charla)).toMatch(/va Queso Cremoso Punta del Agua x fraccion y ningún Danbo/);
    const r = await bot().s.cotizarPedido([{ sku: CREMOSO.sku, cantidad: 0.2 }], undefined, { textoCliente: CIERRE, dichos: charla });
    expect(r.avisoQuesoDeMaquina).toMatch(/cambialo y volvé a cotizar/);
    // no frena nada: el renglón y el total salen igual
    expect([r.renglones[0].error, r.hayFaltantes, r.total]).toEqual([undefined, false, 200]);
  });

  it('no avisa con un Danbo, sin cremoso o si no pidió el de máquina', async () => {
    expect(avisoDeQuesoDeMaquina([DANBO_PUNTA], charla)).toBeNull();
    expect(avisoDeQuesoDeMaquina([CREMOSO, DANBO_PUNTA], charla)).toBeNull(); // pidió los dos
    expect(avisoDeQuesoDeMaquina([{ nombre: 'Queso Adler Dambo fetas x 144gr' }, CREMOSO], charla)).toBeNull();
    expect(avisoDeQuesoDeMaquina([{ nombre: 'Roquefort serrano Fermier' }, { nombre: 'Helado cremoso' }], charla)).toBeNull();
    expect(avisoDeQuesoDeMaquina([{ ...CREMOSO, error: 'Sin precio cargado' }], charla)).toBeNull();
    expect(avisoDeQuesoDeMaquina([CREMOSO], ['200 g de queso cremoso'])).toBeNull();
    expect((await bot().s.cotizarPedido([{ sku: DANBO_PUNTA.sku, cantidad: 0.2 }], undefined, { textoCliente: CIERRE, dichos: charla })).avisoQuesoDeMaquina).toBeUndefined();
  });

  it('deja que el cliente cambie de idea', () => {
    expect(avisoDeQuesoDeMaquina([CREMOSO], [...charla, 'mejor dame el cremoso'])).toMatch(/Si después eligió el cremoso en lugar del de máquina, dejalo así/);
    expect(AVISO_QUESO_DE_MAQUINA).toMatch(/respetá lo último que dijo/);
  });
});

describe('las instrucciones', () => {
  it('dicen qué es el queso de máquina y que lo rechazado no se vuelve a anotar', () => {
    expect(SYSTEM_PEDIDOS).toContain('**Queso de máquina = queso Danbo (1/12/2026).** Nunca es el cremoso.');
    expect(SYSTEM_PEDIDOS).toMatch(/\*\*Lo que el cliente rechaza no se vuelve a anotar \(1\/12\/2026\)\.\*\* .*aunque sea el porDefecto o el más vendido\. .*Si después lo vuelve a pedir, anotalo\./);
  });
});
