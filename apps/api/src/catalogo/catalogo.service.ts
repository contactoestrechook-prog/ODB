import { descripcionConPersonas } from '../comun/pican';
import { parsearCodigoBalanza, cantidadDeBalanza } from './balanza';
import { ordenarPorRelevancia } from './relevancia';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { RAZONAMIENTO_HAIKU } from '../comun/modelos';
import { SUPABASE } from '../supabase.provider';
import { normalizarFoto, anotarNormalizada } from './normalizar-foto';
import { traerTodo } from '../comun/lotes';
import { filtrarColumna, normalizarTexto } from '../comun/busqueda';

const SELECT_PRODUCTO = `
  id, sku, nombre, descripcion, volumen_ml, unidades_pack, graduacion, es_alcohol, plu, vendido_por_peso, codigo_legacy, costo, activo, creado_en, alicuota_iva, pican_personas,
  marca:marcas ( id, nombre ),
  categoria:categorias ( id, nombre ),
  stock ( sucursal_id, cantidad, stock_minimo ),
  codigos_barras ( codigo )
`;

export type FiltrosCatalogo = {
  buscar?: string;
  categoriaId?: string;
  marcaId?: string;
  filtro?: 'bajo_minimo' | 'promo' | 'sin_stock' | '';
  orden?: 'nombre_asc' | 'nombre_desc' | 'recientes' | 'foto' | '';
  pagina?: string | number;
  porPagina?: string | number;
};

@Injectable()
export class CatalogoService {
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  // Fotos: viven en Storage como productos/{sku}.jpg; el set se cachea 5 minutos
  private fotosCache: { set: Set<string>; ts: number } | null = null;

  private async fotos(): Promise<Set<string>> {
    if (this.fotosCache && Date.now() - this.fotosCache.ts < 300_000) {
      return this.fotosCache.set;
    }
    // Storage devuelve como mucho 1.500 archivos por pedido, aunque el límite
    // que se le pase sea mayor y sin avisar que cortó. Con 5.630 fotos el
    // sistema conocía solo las 1.500 primeras y la web mostraba el logo
    // genérico en el resto. Hay que pedir de a páginas hasta que venga corta.
    const PAGINA = 1000;
    const set = new Set<string>();
    for (let offset = 0; offset < 100_000; offset += PAGINA) {
      const { data, error } = await this.db.storage.from('productos').list('', { limit: PAGINA, offset });
      if (error) throw new Error(error.message); // que falle a la vista: nunca una lista vacía
      for (const f of data ?? []) set.add(f.name);
      if ((data ?? []).length < PAGINA) break;
    }
    this.fotosCache = { set, ts: Date.now() };
    return set;
  }

  // Qué SKUs tienen foto en Storage (para el catálogo externo y los informes)
  async skusConFoto(): Promise<Set<string>> {
    return this.fotos();
  }

  // La foto vive en Storage y Storage no se puede ordenar desde SQL, así que en
  // productos.tiene_foto queda anotado si existe. Con eso la tienda muestra
  // primero lo que tiene foto, que es lo que se ve bien.
  async marcarFoto(sku: string, tiene: boolean) {
    await this.db.from('productos').update({ tiene_foto: tiene }).eq('sku', sku);
  }

  // Repasa Storage contra la bandera y corrige lo que no coincida.
  async sincronizarTieneFoto() {
    this.invalidarFotos();
    const fotos = await this.fotos();
    const conFoto = new Set([...fotos].filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)));
    // PostgREST corta en 1.000 filas: hay 10.240 productos activos. Ver [[odb-supabase-limites-silenciosos]].
    const data = await traerTodo<any>((desde, hasta) => this.db.from('productos').select('sku, tiene_foto').range(desde, hasta));
    const aPrender = data.filter((p: any) => conFoto.has(p.sku) && !p.tiene_foto).map((p: any) => p.sku);
    const aApagar = data.filter((p: any) => !conFoto.has(p.sku) && p.tiene_foto).map((p: any) => p.sku);
    for (let i = 0; i < aPrender.length; i += 200) await this.db.from('productos').update({ tiene_foto: true }).in('sku', aPrender.slice(i, i + 200));
    for (let i = 0; i < aApagar.length; i += 200) await this.db.from('productos').update({ tiene_foto: false }).in('sku', aApagar.slice(i, i + 200));
    return { fotosEnStorage: conFoto.size, marcados: aPrender.length, desmarcados: aApagar.length };
  }

  invalidarFotos() {
    this.fotosCache = null;
    this.catalogoCache.clear();
  }

  async subirImagen(sku: string, archivo: Express.Multer.File) {
    // Toda foto entra con la misma medida y margen que el resto de la tienda.
    const n = await normalizarFoto(archivo.buffer);
    const { error } = await this.db.storage
      .from('productos')
      .upload(`${sku}.jpg`, n.buffer, { contentType: 'image/jpeg', upsert: true });
    if (!error) await anotarNormalizada(this.db, sku, n);
    if (error) throw new Error(error.message);
    this.invalidarFotos();
    await this.marcarFoto(sku, true);
    return { imagenUrl: this.urlImagen(sku) };
  }

  // ?v= cambia cuando se re-procesan las fotos (FOTOS_VERSION en Railway): la
  // dirección es la misma y sin esto el navegador y la CDN muestran la vieja.
  private urlImagen(sku: string) {
    return `${process.env.SUPABASE_URL}/storage/v1/object/public/productos/${encodeURIComponent(sku)}.jpg?v=${process.env.FOTOS_VERSION ?? '1'}`;
  }

  // Categorías para la portada: las que más productos con foto tienen, cada una
  // con la foto de uno de sus productos. Ver la función categorias_destacadas.
  async categoriasDestacadas(limite = 8) {
    const { data, error } = await this.db.rpc('categorias_destacadas', { p_limite: Math.min(Math.max(Number(limite) || 8, 1), 24) });
    if (error) throw new BadRequestException(error.message);
    return {
      categorias: (data ?? []).map((c: any) => ({
        id: c.id,
        nombre: c.nombre,
        productos: Number(c.con_foto ?? 0),
        imagenUrl: c.sku_foto ? this.urlImagen(c.sku_foto) : null,
      })),
    };
  }

  async filtros() {
    // el margen sugerido viaja con la categoría: el alta de producto propone el
    // precio de venta con el margen del rubro en lugar de dejarlo al ojo
    const [categorias, marcas] = await Promise.all([
      this.db.from('categorias').select('id, nombre, margen_sugerido').order('nombre'),
      this.db.from('marcas').select('id, nombre').order('nombre'),
    ]);
    return { categorias: categorias.data ?? [], marcas: marcas.data ?? [] };
  }

  // Búsqueda LIVIANA para el POS del cajero: una sola query indexada (trigram +
  // código de barras exacto), sin pricing por segmento ni count → ultrarrápida.
  async posBuscar(q: string, sucursalId?: string) {
    const t = (q ?? '').trim();
    if (t.length < 2) return { items: [] };
    // Etiqueta de la balanza: se busca el producto por su PLU y viaja la
    // cantidad de la etiqueta (kilos o unidades según el producto).
    const balanza = parsearCodigoBalanza(t);
    const { data, error } = await this.db.rpc('pos_buscar', {
      p_q: balanza ? balanza.plu : t,
      p_limit: 8,
      p_sucursal: sucursalId || null,
    });
    if (error) throw new BadRequestException(error.message);
    if (balanza) {
      const fila = (data ?? []).find((r: any) => String(r.plu ?? '').replace(/^0+/, '') === balanza.plu);
      if (!fila) return { items: [], balanza };
      const porPeso = !!fila.por_peso;
      return {
        items: [{ ...this.itemPos(fila), deBalanza: true, cantidadBalanza: cantidadDeBalanza(balanza.valor, porPeso) }],
        balanza,
      };
    }
    return {
      items: await this.conPrecioContado((data ?? []).map((r: any) => this.itemPos(r))),
    };
  }

  // 10% pagando en efectivo o transferencia en bebidas con alcohol menos cerveza
  // (22/10/2026). La caja tiene que cobrar exactamente lo que después calcula la
  // base (precio_vigente con el medio de la venta): si no, los pagos no coinciden
  // con el total y la venta se rechaza. Sin la migración, la caja sigue como antes.
  private async conPrecioContado<T extends { sku: string }>(items: T[]): Promise<(T & { precioContado: number | null; precioContadoMayorista: number | null })[]> {
    const skus = items.map((i) => i.sku).filter(Boolean);
    const mapa = new Map<string, { m: number | null; may: number | null }>();
    if (skus.length) {
      const { data, error } = await this.db.rpc('precios_contado', { p_skus: skus });
      if (!error) for (const r of (data ?? []) as any[]) {
        mapa.set(r.sku, { m: r.precio_contado != null ? Number(r.precio_contado) : null, may: r.precio_contado_mayorista != null ? Number(r.precio_contado_mayorista) : null });
      }
    }
    return items.map((i) => ({ ...i, precioContado: mapa.get(i.sku)?.m ?? null, precioContadoMayorista: mapa.get(i.sku)?.may ?? null }));
  }

  private itemPos(r: any) {
    return {
      sku: r.sku, nombre: r.nombre,
      precio: r.precio != null ? Number(r.precio) : null,
      precioMayorista: r.precio_mayorista != null ? Number(r.precio_mayorista) : null,
      precioLista: null, descuento: null,
      esAlcohol: !!r.es_alcohol, imagenUrl: null,
      codigosBarras: r.codigos ?? [],
      codigo: r.codigo ?? null,
      stock: r.stock != null ? Number(r.stock) : null,
      activo: r.activo !== false,
      sinStockDesde: r.stock != null && Number(r.stock) <= 0 && r.ultimo_egreso ? r.ultimo_egreso : null,
      porPeso: !!r.por_peso,
      plu: r.plu ?? null,
    };
  }

  // Vincular un código de barras desde la caja: el producto existe pero el
  // código no estaba cargado (2.341 activos sin código al 2026-09-08), así que
  // al escanearlo "no salía nada". La cajera lo busca por nombre y lo vincula.
  async vincularCodigo(sku: string, codigo: string, usuarioId?: string, tipo: 'barras' | 'plu' = 'barras', porPeso?: boolean) {
    if (tipo === 'plu') {
      const plu = String(codigo ?? '').replace(/\D/g, '').replace(/^0+/, '');
      if (!plu) throw new BadRequestException('PLU inválido');
      const { data: prod } = await this.db.from('productos').select('id, nombre').eq('sku', String(sku ?? '').trim()).maybeSingle();
      if (!prod) throw new BadRequestException('No existe ese producto');
      const cambios: any = { plu };
      if (porPeso !== undefined) cambios.vendido_por_peso = !!porPeso;
      const { error } = await this.db.from('productos').update(cambios).eq('id', (prod as any).id);
      if (error) throw new BadRequestException(error.message);
      await this.db.from('auditoria').insert({ usuario_id: usuarioId ?? null, accion: 'plu_balanza_vinculado', entidad: 'producto', entidad_id: (prod as any).id, datos_despues: { plu, porPeso: porPeso ?? null, desde: 'caja' } }).then(() => null, () => null);
      return { ok: true, nombre: (prod as any).nombre };
    }
    const cod = String(codigo ?? '').replace(/\D/g, '');
    if (cod.length < 6 || cod.length > 14) throw new BadRequestException('El código tiene que tener entre 6 y 14 dígitos');
    const { data: prod } = await this.db.from('productos').select('id, nombre, sku').eq('sku', String(sku ?? '').trim()).maybeSingle();
    if (!prod) throw new BadRequestException('No existe ese producto');
    const { data: existente } = await this.db.from('codigos_barras').select('producto_id, producto:productos(nombre)').eq('codigo', cod).maybeSingle();
    if (existente) {
      if ((existente as any).producto_id === (prod as any).id) return { ok: true, nombre: (prod as any).nombre, yaEstaba: true };
      throw new BadRequestException(`Ese código ya es de «${(existente as any).producto?.nombre ?? 'otro producto'}»`);
    }
    const { error } = await this.db.from('codigos_barras').insert({ codigo: cod, producto_id: (prod as any).id });
    if (error) throw new BadRequestException(error.message);
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null, accion: 'codigo_barras_vinculado', entidad: 'producto', entidad_id: (prod as any).id,
      datos_despues: { codigo: cod, desde: 'caja' },
    }).then(() => null, () => null);
    return { ok: true, nombre: (prod as any).nombre };
  }

  // Consulta de stock por sucursal (la usa el cajero para decirle al cliente
  // "acá no queda pero en la otra sucursal hay X").
  async consultarStock(q: string, limite = 10) {
    const t = (q ?? '').trim();
    if (t.length < 2) return { items: [] };
    const { data, error } = await this.db.rpc('stock_consulta', { p_q: t, p_limit: limite });
    if (error) throw new BadRequestException(error.message);
    return {
      items: (data ?? []).map((r: any) => ({
        sku: r.sku,
        nombre: r.nombre,
        codigo: r.codigo ?? null,
        total: Number(r.total),
        sucursales: (r.sucursales ?? []).map((s: any) => ({ sucursal: s.sucursal, cantidad: Number(s.cantidad) })),
      })),
    };
  }

  // Catálogo "rápido" del POS: solo productos CON STOCK (≈ los que se venden en
  // mostrador). El cajero lo precarga al abrir la caja → búsqueda local instantánea.
  async posCatalogo() {
    const { data, error } = await this.db.rpc('pos_catalogo');
    if (error) throw new BadRequestException(error.message);
    return {
      items: await this.conPrecioContado((data ?? []).map((r: any) => ({
        sku: r.sku, nombre: r.nombre,
        precio: r.precio != null ? Number(r.precio) : null,
        precioMayorista: r.precio_mayorista != null ? Number(r.precio_mayorista) : null,
        precioLista: null, descuento: null,
        esAlcohol: !!r.es_alcohol, imagenUrl: null,
        codigosBarras: r.codigos ?? [],
        codigo: r.codigo ?? null,
        porPeso: !!r.por_peso,
        plu: r.plu ?? null,
      }))),
    };
  }

  // El catálogo es idéntico para todos los visitantes: caché corto en memoria
  // (30 s) que absorbe la navegación masiva sin golpear la base
  private catalogoCache = new Map<string, { data: any; ts: number }>();

  async buscarProductos(q: FiltrosCatalogo, verificado = false, segmento?: string, incluirCosto = false) {
    const clave = JSON.stringify([verificado, segmento ?? '', incluirCosto, q.buscar, q.categoriaId, q.marcaId, q.filtro, q.orden, q.pagina, q.porPagina]);
    const cacheado = this.catalogoCache.get(clave);
    if (cacheado && Date.now() - cacheado.ts < 30_000) return cacheado.data;

    const resultado = await this.buscarProductosSinCache(q, verificado, segmento, incluirCosto);
    if (this.catalogoCache.size > 500) this.catalogoCache.clear();
    this.catalogoCache.set(clave, { data: resultado, ts: Date.now() });
    return resultado;
  }

  private async buscarProductosSinCache(q: FiltrosCatalogo, verificado = false, segmento?: string, incluirCosto = false) {
    const porPagina = Math.min(Math.max(Number(q.porPagina ?? 50), 1), 200);
    const pagina = Math.max(Number(q.pagina ?? 1), 1);
    let saltarRango = false; // true cuando el RPC ya devolvió la página exacta

    let query = this.db
      .from('productos')
      .select(SELECT_PRODUCTO, { count: 'exact' })
      .eq('activo', true);

    const termino = q.buscar?.trim();
    // Búsqueda por texto: se ordena por relevancia en vez de alfabético. "leche
    // la sere" traía primero los "Dulce de Leche La Serenisima" y la leche de
    // verdad quedaba afuera de la página (Leandro, 15/9/2026).
    let rankearPor: string | null = null;
    if (termino) {
      if (/^\d{8,14}$/.test(termino)) {
        const { data: cb } = await this.db
          .from('codigos_barras')
          .select('producto_id')
          .eq('codigo', termino)
          .maybeSingle();
        query = query.eq('id', cb?.producto_id ?? '00000000-0000-0000-0000-000000000000');
      } else {
        // Cada palabra tiene que estar, en cualquier orden y sin importar
        // tildes, mayúsculas ni plurales, en el nombre, el alias o el SKU (la
        // regla de comun/busqueda.ts, la misma que la caja y el bot).
        // se sacan los caracteres que PostgREST usa para parsear filtros (anti-inyección)
        const limpio = termino.replace(/[,()*:\\]/g, '');
        const normalizado = normalizarTexto(limpio);
        query = filtrarColumna(query, 'texto_busqueda', limpio);
        rankearPor = normalizado;
      }
    }
    if (q.categoriaId) query = query.eq('categoria_id', q.categoriaId);
    if (q.marcaId) query = query.eq('marca_id', q.marcaId);

    if (q.filtro === 'bajo_minimo') {
      const { data } = await this.db.from('stock_critico').select('sku');
      const skus = [...new Set((data ?? []).map((r: any) => r.sku))];
      query = query.in('sku', skus.length ? skus : ['__ninguno__']);
    } else if (q.filtro === 'promo') {
      // Feed de ofertas de la tienda: solo productos con precio cargado (para no
      // mostrar accesorios sin precio). La paginación la resuelve la base con un
      // RPC (evita enumerar cientos de IDs en la URL).
      const promo = await this.productosEnPromo();
      if (promo === 'todos') {
        const { data: of } = await this.db.rpc('ofertas_tienda', {
          p_limit: porPagina,
          p_offset: (pagina - 1) * porPagina,
        });
        const ids = (of ?? []).map((r: any) => r.id);
        query = query.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
        saltarRango = true; // el RPC ya aplicó limit/offset
      } else {
        const precificados = new Set(await this.productosConPrecio());
        const ids = promo.filter((id) => precificados.has(id)).slice(0, 200);
        query = query.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
      }
    }

    if (q.orden === 'nombre_desc') query = query.order('nombre', { ascending: false });
    else if (q.orden === 'recientes') query = query.order('creado_en', { ascending: false });
    // La tienda pide 'foto': primero lo que tiene foto. Una góndola que arranca
    // con vasos y huevos sueltos sin imagen espanta; el panel sigue alfabético.
    // Orden de la tienda (11/9/2026): con foto primero, después el rubro (bodega
    // y gourmet antes que bazar y limpieza: si no, abría con "5668 Vaso"),
    // dentro del rubro lo más vendido (ventas_historicas + ventas propias) y
    // recién al final el nombre.
    else if (q.orden === 'foto')
      query = query
        .order('tiene_foto', { ascending: false })
        .order('prioridad_tienda', { ascending: true })
        .order('unidades_vendidas', { ascending: false })
        .order('nombre');
    else query = query.order('nombre');

    // Para rankear hace falta ver más que una página: se traen hasta 200 y se
    // corta después de ordenar por relevancia.
    const TOPE_RANK = 200;
    if (!saltarRango) {
      if (rankearPor) query = query.range(0, TOPE_RANK - 1);
      else query = query.range((pagina - 1) * porPagina, pagina * porPagina - 1);
    }

    const { data, count: contados, error } = await query;
    if (error) throw new Error(error.message);

    let count = contados;
    let items = (data ?? []) as any[];
    // Red de seguridad: si con TODAS las palabras no hay nada, la base prueba
    // con errores de tipeo ("cabrlaes") y después con una palabra de menos
    // ("LECHE LS SACHET": la factura abrevia y el catálogo dice "La
    // Serenisima"). Se traen los 100 más parecidos.
    if (rankearPor && !items.length) {
      const { data: parecidos } = await this.db.rpc('buscar_productos', { p_q: termino, p_solo_activos: true });
      const ids = ((parecidos ?? []) as any[])
        .sort((a, b) => Number(b.parecido) - Number(a.parecido))
        .slice(0, 100)
        .map((r) => r.producto_id);
      if (ids.length) {
        let alterna = this.db.from('productos').select(SELECT_PRODUCTO, { count: 'exact' }).eq('activo', true).in('id', ids);
        if (q.categoriaId) alterna = alterna.eq('categoria_id', q.categoriaId);
        if (q.marcaId) alterna = alterna.eq('marca_id', q.marcaId);
        const { data: dataAlt } = await alterna;
        // en el orden de parecido que dio la base (la relevancia por palabra
        // no sirve acá: justamente las palabras no coinciden)
        const orden = new Map(ids.map((id, i) => [id, i]));
        items = ((dataAlt ?? []) as any[]).sort((a, b) => (orden.get(a.id) ?? 0) - (orden.get(b.id) ?? 0));
        count = items.length;
        rankearPor = null;
        items = items.slice((pagina - 1) * porPagina, pagina * porPagina);
      }
    }
    if (rankearPor) {
      items = ordenarPorRelevancia(items, rankearPor).slice((pagina - 1) * porPagina, pagina * porPagina);
    }
    if (q.filtro === 'sin_stock') {
      // filtro liviano sobre la página (caso de uso: control rápido)
      items = items.filter(
        (p) => (p.stock ?? []).reduce((s: number, r: any) => s + Number(r.cantidad), 0) <= 0,
      );
    }

    const [precios, fotos] = await Promise.all([
      this.preciosVigentes(items.map((p: any) => p.id), verificado, segmento),
      this.fotos(),
    ]);
    return {
      total: count ?? items.length,
      pagina,
      porPagina,
      paginas: Math.max(Math.ceil((count ?? 0) / porPagina), 1),
      items: items.map((p) => this.formatear(p, precios.get(p.id), fotos, incluirCosto)),
    };
  }

  // Tarjetas de producto (mismo formato que el catálogo) para una lista de ids,
  // respetando el orden recibido. Lo usan favoritos, frecuentes y recompra.
  async cardsPorIds(ids: string[], verificado = false, segmento?: string) {
    if (!ids.length) return [];
    const { data, error } = await this.db.from('productos').select(SELECT_PRODUCTO).in('id', ids);
    if (error) throw new Error(error.message);
    const items = (data ?? []) as any[];
    const [precios, fotos] = await Promise.all([
      this.preciosVigentes(items.map((p) => p.id), verificado, segmento),
      this.fotos(),
    ]);
    const porId = new Map(items.map((p) => [p.id, this.formatear(p, precios.get(p.id), fotos)]));
    return ids.map((id) => porId.get(id)).filter(Boolean);
  }

  async obtenerPorSku(sku: string, incluirCosto = false) {
    const { data, error } = await this.db
      .from('productos')
      .select(SELECT_PRODUCTO)
      .eq('sku', sku)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new NotFoundException(`No existe el producto ${sku}`);
    const [precios, fotos] = await Promise.all([this.preciosVigentes([data.id]), this.fotos()]);
    return this.formatear(data, precios.get(data.id), fotos, incluirCosto);
  }

  async detalle(sku: string) {
    const base = await this.obtenerPorSku(sku, true);
    const { data: prod } = await this.db
      .from('productos')
      .select('id')
      .eq('sku', sku)
      .single();
    const id = prod!.id;
    const hace30 = new Date(Date.now() - 30 * 86400_000).toISOString();

    const [movimientos, costos, precios, proveedores, ventas30, sucursales] = await Promise.all([
      this.db
        .from('movimientos_stock')
        .select('tipo, cantidad, motivo, creado_en, sucursal:sucursales(nombre)')
        .eq('producto_id', id)
        .order('id', { ascending: false })
        .limit(15),
      this.db
        .from('costos_historial')
        .select('costo, origen, creado_en, proveedor:proveedores(razon_social)')
        .eq('producto_id', id)
        .order('creado_en', { ascending: false })
        .limit(10),
      this.db
        .from('precios')
        .select('precio, vigente_desde')
        .eq('producto_id', id)
        .order('vigente_desde', { ascending: false })
        .limit(10),
      this.db
        .from('proveedor_productos')
        .select('codigo_proveedor, ultimo_costo, actualizado_en, proveedor:proveedores(razon_social, lead_time_dias)')
        .eq('producto_id', id),
      this.db
        .from('ventas_items')
        .select('cantidad, precio_unitario, costo_unitario, venta:ventas!inner(vendida_en, estado, sucursal_id)')
        .eq('producto_id', id)
        .gte('venta.vendida_en', hace30)
        .eq('venta.estado', 'completada')
        .limit(5000),
      this.db.from('sucursales').select('id, nombre'),
    ]);

    const sucPor = new Map((sucursales.data ?? []).map((s: any) => [s.id, s.nombre]));
    const items30 = (ventas30.data ?? []) as any[];
    const unidades30 = items30.reduce((s, r) => s + Number(r.cantidad), 0);
    const facturado30 = items30.reduce((s, r) => s + Number(r.cantidad) * Number(r.precio_unitario), 0);
    const margen30 = items30.reduce(
      (s, r) => s + Number(r.cantidad) * (Number(r.precio_unitario) - Number(r.costo_unitario ?? 0)),
      0,
    );

    return {
      ...base,
      stockPorSucursal: (base as any).stockPorSucursal.map((s: any) => ({
        ...s,
        sucursal: sucPor.get(s.sucursal_id) ?? '—',
      })),
      movimientos: movimientos.data ?? [],
      historialCostos: costos.data ?? [],
      historialPrecios: precios.data ?? [],
      proveedores: proveedores.data ?? [],
      ventas30dias: {
        unidades: Math.round(unidades30),
        facturado: Math.round(facturado30),
        margen: Math.round(margen30),
        porDia: Math.round((unidades30 / 30) * 100) / 100,
      },
    };
  }

  // Nota de cata + maridaje del Somelier ODB para un producto (solo bebidas con
  // alcohol). Se genera una vez con IA (Haiku, barato) y se cachea por producto.
  async notaCata(sku: string) {
    const { data: prod } = await this.db
      .from('productos')
      .select('id, nombre, es_alcohol, graduacion, marca:marcas(nombre), categoria:categorias(nombre)')
      .eq('sku', sku)
      .maybeSingle();
    if (!prod || !prod.es_alcohol) return { nota: null, maridaje: null };

    const { data: cache } = await this.db
      .from('notas_cata')
      .select('nota, maridaje')
      .eq('producto_id', prod.id)
      .maybeSingle();
    if (cache) return { nota: cache.nota, maridaje: cache.maridaje };

    if (!process.env.ANTHROPIC_API_KEY) return { nota: null, maridaje: null };
    try {
      const marca = (prod.marca as any)?.nombre ?? '';
      const cat = (prod.categoria as any)?.nombre ?? '';
      const claude = new Anthropic();
      const r = await claude.messages.create({
        model: 'claude-haiku-4-5-20251001',
        // razonamiento encendido (regla del 9/9; iba sin él, revisión del
        // 6/10/2026): presupuesto mínimo y el tope por encima (era 400)
        max_tokens: 2048,
        thinking: RAZONAMIENTO_HAIKU,
        system:
          'Sos el Somelier ODB de O.D.B Premium Market. Escribís en español rioplatense, claro, respetuoso y sin esnobismo; sin emojis ni exclamaciones. Para el producto dado generás una nota de cata breve (2-3 oraciones, sin puntajes ni premios inventados) y una sugerencia de maridaje (1 oración con 2-3 ideas concretas). Texto plano. Si no tenés datos suficientes, hacé una nota honesta y general del estilo. Respondé SOLO un JSON válido: {"nota":"...","maridaje":"..."}.',
        messages: [
          { role: 'user', content: `Producto: ${prod.nombre}${marca ? ` · marca ${marca}` : ''}${cat ? ` · ${cat}` : ''}${prod.graduacion ? ` · ${prod.graduacion}°` : ''}.` },
        ],
      });
      const blk = r.content.find((b) => b.type === 'text');
      const raw = blk && 'text' in blk ? blk.text : '';
      const m = raw.match(/\{[\s\S]*\}/);
      const parsed = m ? JSON.parse(m[0]) : {};
      const nota = typeof parsed.nota === 'string' ? parsed.nota : null;
      const maridaje = typeof parsed.maridaje === 'string' ? parsed.maridaje : null;
      if (nota) await this.db.from('notas_cata').insert({ producto_id: prod.id, nota, maridaje });
      return { nota, maridaje };
    } catch {
      return { nota: null, maridaje: null };
    }
  }

  async sucursales() {
    const { data, error } = await this.db
      .from('sucursales')
      .select('id, nombre, direccion, lat, lng, terminales_tarjeta')
      .eq('activa', true)
      .order('nombre');
    if (error) throw new Error(error.message);
    return data;
  }

  private async productosEnPromo(): Promise<string[] | 'todos'> {
    const ahora = new Date().toISOString();
    const { data } = await this.db
      .from('descuentos')
      .select('alcance, categoria_id, marca_id, producto_id')
      .eq('activo', true)
      .lte('desde', ahora)
      .gte('hasta', ahora);
    const activos = (data ?? []) as any[];
    if (activos.some((d) => d.alcance === 'global')) return 'todos';

    const ids = new Set<string>(activos.filter((d) => d.producto_id).map((d) => d.producto_id));
    const categorias = activos.filter((d) => d.categoria_id).map((d) => d.categoria_id);
    const marcas = activos.filter((d) => d.marca_id).map((d) => d.marca_id);
    if (categorias.length) {
      const { data: porCat } = await this.db.from('productos').select('id').in('categoria_id', categorias);
      for (const p of porCat ?? []) ids.add(p.id);
    }
    if (marcas.length) {
      const { data: porMarca } = await this.db.from('productos').select('id').in('marca_id', marcas);
      for (const p of porMarca ?? []) ids.add(p.id);
    }
    return [...ids];
  }

  // IDs de productos con precio minorista cargado (caché 5 min: cambia poco)
  private precificadosCache: { ids: string[]; ts: number } | null = null;
  private async productosConPrecio(): Promise<string[]> {
    if (this.precificadosCache && Date.now() - this.precificadosCache.ts < 300_000) {
      return this.precificadosCache.ids;
    }
    const { data: listas } = await this.db
      .from('listas_precios')
      .select('id')
      .ilike('nombre', 'minorista');
    const listaIds = (listas ?? []).map((l: any) => l.id);
    let ids: string[] = [];
    if (listaIds.length) {
      const { data } = await this.db
        .from('precios')
        .select('producto_id')
        .in('lista_id', listaIds)
        .limit(50000);
      ids = [...new Set((data ?? []).map((r: any) => r.producto_id))];
    }
    this.precificadosCache = { ids, ts: Date.now() };
    return ids;
  }

  // ¿Está aplicada la migración de Comunidad ODB? (se detecta una sola vez)
  private soportaComunidad: boolean | null = null;

  private async comunidadActiva(): Promise<boolean> {
    if (this.soportaComunidad !== null) return this.soportaComunidad;
    const { error } = await this.db.from('descuentos').select('solo_comunidad').limit(1);
    this.soportaComunidad = !error;
    return this.soportaComunidad;
  }

  // Precios con descuentos aplicados, calculados por la función canónica de la base
  // tipo (segmento de comportamiento) de un cliente por id
  async tipoCliente(clienteId: string): Promise<{ data: string | null }> {
    const { data } = await this.db.from('clientes').select('tipo').eq('id', clienteId).maybeSingle();
    return { data: data?.tipo ?? null };
  }

  private async preciosVigentes(ids: string[], verificado = false, segmento?: string) {
    const mapa = new Map<string, any>();
    if (ids.length === 0) return mapa;
    const params: any = { p_ids: ids };
    if (verificado && (await this.comunidadActiva())) params.p_verificado = true;
    if (segmento) params.p_segmento = segmento;
    const { data, error } = await this.db.rpc('catalogo_precios', params);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) mapa.set(r.producto_id, r);
    return mapa;
  }

  // incluirCosto: solo true para peticiones de staff autenticado. El costo (y el
  // margen que se deduce de él) jamás debe viajar a la tienda ni a la app cliente.
  private formatear(p: any, precioVigente?: any, fotos?: Set<string>, incluirCosto = false) {
    const stockTotal = (p.stock ?? []).reduce((s: number, r: any) => s + Number(r.cantidad), 0);
    return {
      id: p.id,
      activo: p.activo,
      imagenUrl: fotos?.has(`${p.sku}.jpg`) ? this.urlImagen(p.sku) : null,
      descuentoComunidad: precioVigente?.descuento_comunidad === true,
      sku: p.sku,
      nombre: p.nombre,
      marca: p.marca?.nombre ?? null,
      categoria: p.categoria?.nombre ?? null,
      volumenMl: p.volumen_ml,
      unidadesPack: p.unidades_pack,
      graduacion: p.graduacion != null ? Number(p.graduacion) : null,
      // las picadas dicen para cuántas personas son (30/11/2026). El panel no edita la
      // descripción, así que este agregado nunca se guarda en la base
      descripcion: descripcionConPersonas(p.descripcion, p.pican_personas),
      categoriaId: p.categoria?.id ?? null,
      esAlcohol: p.es_alcohol,
      // balanza interna: PLU (= codigo_legacy si no se cargó otro) y si se vende por peso
      plu: p.plu ?? p.codigo_legacy ?? null,
      vendidoPorPeso: !!p.vendido_por_peso,
      precioLista: precioVigente?.precio_lista ?? null,
      precio: precioVigente?.precio_final ?? precioVigente?.precio_lista ?? null,
      descuento: precioVigente?.descuento_nombre ?? null,
      ...(incluirCosto ? { costo: p.costo != null ? Number(p.costo) : null } : {}),
      alicuotaIva: p.alicuota_iva != null ? Number(p.alicuota_iva) : 21,
      stockTotal,
      stockPorSucursal: p.stock ?? [],
      codigosBarras: (p.codigos_barras ?? []).map((c: any) => c.codigo),
    };
  }
}
