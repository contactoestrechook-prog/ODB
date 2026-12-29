import { BadRequestException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { rolesDe, soloArma } from '../auth/roles';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { terminosDeBusqueda } from '../comun/busqueda';
import { RecepcionService } from '../recepcion/recepcion.service';
import { PedidosService } from '../pedidos/pedidos.service';
import { ReemplazosService } from '../reemplazos/reemplazos.service';
import { tiemposPorPreparador } from './tiempos';
import { reservadoDelRenglon } from '../pedidos/sin-stock';
import { aclaracionDe, aclaracionesDeNotas } from '../comun/aclaraciones';
import { resumirLugares, tieneLugar, type FilaStockLugar } from './lugares';
import { codigoDe, textoDeConsulta, textoDeDevuelto, textoDeRespuesta, type TipoAviso } from '../avisos/aviso-pedido';
import { ladoDe, limpiarMensaje, MOTIVO_MINIMO, type Lado } from './consultas';
import { argumentosDeEdicion, avisoParaQuienArma, type EdicionPedido, type ResultadoEdicion } from '../pedidos/editar-pedido';
import { pasarAliasPendiente } from '../pedidos/alias-pendiente';
import { ordenQuienLoArma, sistemaDe } from './quien-lo-arma';
import { fichaParaQuienArma } from '../pedidos/ficha-armado';
import { nombreOnada } from '../comun/nombre-persona';
import { armado, cobroAlEntregar, COBRADO_PARA_ENTREGAR_MS, diaBA, entregada, esDeFiambreriaParaRetirar, HORAS_ARMADOS, leTocaAFiambreria, limitesDelDia, loArmoFiambreria, ordenarArmados, paraEntregar, yaPagado } from './fiambreria-entrega';
import { cuandoSuena, esperaSuDia, FIAMBRERIA_HASTA_MS, vaEnLaVentana, type HorarioDeSucursal } from './fiambreria-espera';
import type { FilaConexion } from '../conexiones/conexiones';

// OP SALÓN (Leandro, 5/11/2026). Tres trabajos del que está en el salón:
//  1. el stock y DÓNDE está cada cosa (stock.ubicacion, por sucursal);
//  2. el ingreso por la puerta de depósito con remito, que espera la factura: no toca
//     el stock hasta que administración lo confirma;
//  3. armar los pedidos que le asigna la caja, sumando al carro desde la app
//     (cada carga queda con la hora: así se mide).

/** Quiénes pueden recibir un pedido para armar (en el selector de la caja). */
const ROLES_PREPARAN = ['op_salon', 'fiambreria', 'deposito'];
/** Los que arman solo en SU sucursal (op salón y fiambrería, 19/11/2026). */
const ROLES_DE_SU_SUCURSAL = ['op_salon', 'fiambreria'];
const deSuSucursal = (rol?: string | null) => ROLES_DE_SU_SUCURSAL.includes(String(rol ?? ''));
/** Todos los roles de una fila de usuarios (con la columna vieja, solo el rol). */
const rolesFila = (u: { rol?: string | null; roles?: unknown }) => rolesDe(u);
/** Qué se muestra al lado del nombre en «Quién lo arma». */
export function areaDeArmado(u: { rol?: string | null; roles?: unknown }): 'salon' | 'fiambreria' | 'deposito' {
  const r = rolesFila(u);
  if (r.includes('fiambreria')) return 'fiambreria';
  if (r.includes('op_salon')) return 'salon';
  return 'deposito';
}

// ---------- Fiambrería (19/11/2026) ----------
// Leandro: «que a las cajas les salga el pop up cada vez que hay un pedido,
// también a fiambrería si es que hay algo de fiambrería, así lo preparan».
/** Las categorías que prepara fiambrería (lo que se corta, se pesa o se arma en el mostrador). */
export const CATEGORIAS_FIAMBRERIA = ['fiambres', 'quesos', 'chacinados'];
const normalizar = (t?: string | null) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const esDeFiambreria = (categoria?: string | null) => CATEGORIAS_FIAMBRERIA.includes(normalizar(categoria));

/**
 * ¿Se le puede dar a alguien que es SOLO de fiambrería? (Leandro, 23/12/2026: «se mezcló un pedido
 * de bebidas en fiambrería, nada que ver»: 30 aguas y vinos asignados a mano a «Fiambre ODB», entre
 * las picadas). Tiene que traer algo suyo: fiambres, quesos, chacinados, burratas («Tambitos y más»)
 * o algo que se hace en ODB (los sándwiches de miga son de Panadería). Quien además es de salón o
 * depósito arma cualquiera. Un pedido sin renglones no se frena.
 */
export function puedeArmarlo(u: { rol?: string | null; roles?: unknown }, items: any[] | null | undefined): boolean {
  const roles = rolesFila(u).filter((r) => ROLES_PREPARAN.includes(r));
  if (!roles.length || roles.some((r) => r !== 'fiambreria') || !items?.length) return true;
  return items.some((i) => i?.producto?.produccion_propia === true
    || esDeFiambreria(i?.producto?.categoria?.nombre) || normalizar(i?.producto?.categoria?.nombre) === 'tambitos y mas');
}

/** De un pedido, lo que le toca a fiambrería (null si no trae nada). */
export function parteDeFiambreria(p: any) {
  const items = ((p?.items ?? []) as any[]);
  const suyos = items.filter((it) => esDeFiambreria(it?.producto?.categoria?.nombre));
  if (!suyos.length) return null;
  // quién retira, cuándo, el domicilio y el pago (Leandro, 5/12/2026, pedidos/ficha-armado.ts)
  const ficha = fichaParaQuienArma(p);
  return {
    id: String(p.id),
    codigo: p.qr_retiro || String(p.id).slice(0, 8).toUpperCase(),
    creadoEn: p.creado_en,
    estado: p.estado,
    canal: p.canal,
    origen: p.origen ?? null,
    // un teléfono no es un nombre (13/12/2026)
    cliente: nombreOnada(p.cliente?.nombre) ?? nombreOnada(p.contacto_nombre),
    envio: p.canal === 'domicilio' ? (p.destino_direccion || 'dirección sin cargar') : null,
    // la nota sin lo que ya dice la ficha («Retira: …», la transferencia)
    notas: ficha.notas,
    ficha,
    sucursalId: p.sucursal_id ?? null,
    items: suyos.map((it) => ({
      productoId: it.producto_id ? String(it.producto_id) : null,
      cantidad: Number(it.cantidad) || 0,
      nombre: String(it.producto?.nombre ?? 'Producto'),
      sku: it.producto?.sku ?? null,
      porPeso: it.producto?.vendido_por_peso === true,
    })),
    otros: items.length - suyos.length,
  };
}
/** Los que manejan cualquier pedido (no solo los suyos). */
// Quién ve el armado de TODOS (19/11/2026, Leandro: «todos pueden ver el pedido
// que prepara el resto, está pésimo»): dueños, gerentes y la caja que no arma.
// El que arma (salón, depósito, fiambrería), aunque también sea caja, ve y toca
// solo lo que le asignaron a él.
const ROLES_ARMAN = ['op_salon', 'deposito', 'fiambreria'];
export function veTodoElArmado(u: { rol?: string; roles?: unknown }): boolean {
  const roles = Array.isArray(u.roles) && u.roles.length ? u.roles.map(String) : [String(u.rol ?? '')];
  if (roles.some((r) => r === 'dueno' || r === 'gerente')) return true;
  return roles.includes('cajero') && !roles.some((r) => ROLES_ARMAN.includes(r));
}
const ESTADOS_ABIERTOS = ['recibido', 'pagado', 'en_preparacion'];
/** Fiambrería terminó lo suyo de un pedido que sigue otra persona (29/12/2026), y si se arrepintió. */
const EVENTO_LISTA = 'fiambreria_lista';
const EVENTO_NO_LISTA = 'fiambreria_no_lista';

type Usuario = { sub?: string; rol?: string; roles?: unknown };

/**
 * Con sucursal, cada uno arma solo en la suya; sin sucursal fija, en todas (depósito, y desde el
 * 27/11/2026 también op salón y fiambrería: Leandro, por Brenda, «ella puede estar en cualquiera
 * dependiendo de dónde la necesiten». Antes op salón sin sucursal no servía en ninguna).
 */
export function sirveEnSucursal(u: { rol: string; roles?: unknown; sucursal_id?: string | null }, sucursalId: string) {
  return !u.sucursal_id || u.sucursal_id === sucursalId;
}

/** Un mensaje de la charla del pedido, como lo muestran las pantallas. */
function mensajeLegible(m: any, nombres: Map<string, string>) {
  return { id: Number(m.id), lado: String(m.lado) as Lado, de: m.de ?? null, deNombre: m.de ? nombres.get(String(m.de)) ?? null : null, texto: String(m.texto), creadoEn: m.creado_en, vistoEn: m.visto_en ?? null };
}

@Injectable()
export class SalonService {
  private readonly log = new Logger(SalonService.name);

  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly pedidos: PedidosService,
    // «Tengo parecido» y la consulta al cliente (20/11/2026)
    private readonly reemplazos: ReemplazosService,
    // lo recibido se cierra con su comprobante, sin mover stock (1/12/2026)
    private readonly recepcion: RecepcionService,
  ) {}

  private async sucursalDe(usuarioId?: string): Promise<string | null> {
    if (!usuarioId) return null;
    const { data } = await this.db.from('usuarios').select('sucursal_id').eq('id', usuarioId).maybeSingle();
    return (data as any)?.sucursal_id ?? null;
  }

  private async productoPorSkuOCodigo(texto: string) {
    const limpio = String(texto ?? '').trim();
    if (!limpio) return null;
    const { data: porCodigo } = await this.db.from('codigos_barras').select('producto:productos(id, sku, nombre)').eq('codigo', limpio.toUpperCase()).maybeSingle();
    const p = (porCodigo as any)?.producto;
    if (p) return { ...p, porCodigo: true };
    const { data: porSku } = await this.db.from('productos').select('id, sku, nombre').eq('sku', limpio).maybeSingle();
    return porSku ? { ...(porSku as any), porCodigo: false } : null;
  }

  // ---------- 1. Stock y ubicación ----------

  /** Busca por nombre, SKU o código de barras: stock y lugar en cada sucursal. */
  async buscarStock(q: string, quien: Usuario = {}) {
    // op salón: solo su sucursal (Leandro, 5/11/2026: «separarlos por sucursal»)
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    const texto = String(q ?? '').trim();
    if (texto.length < 2) return [];
    const exacto = await this.productoPorSkuOCodigo(texto);
    let ids: string[] = [];
    if (exacto) ids = [exacto.id];
    else {
      const palabras = terminosDeBusqueda(texto).filter((p) => p.length >= 2).slice(0, 4);
      if (!palabras.length) return [];
      let consulta = this.db.from('productos').select('id').eq('activo', true).limit(30);
      for (const p of palabras) consulta = consulta.like('texto_busqueda', `%${p}%`);
      const { data, error } = await consulta;
      if (error) throw new BadRequestException(error.message);
      ids = ((data ?? []) as any[]).map((x) => x.id);
    }
    if (!ids.length) return [];
    const [{ data: prods, error }, { data: sucs }] = await Promise.all([
      this.db.from('productos').select('id, sku, nombre, stock(sucursal_id, cantidad, ubicacion, ubicacion_en)').in('id', ids),
      this.db.from('sucursales').select('id, nombre'),
    ]);
    if (error) throw new BadRequestException(error.message);
    const nombreSuc = new Map(((sucs ?? []) as any[]).map((s) => [s.id, s.nombre]));
    return ((prods ?? []) as any[])
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        nombre: p.nombre,
        sucursales: ((p.stock ?? []) as any[]).filter((s) => !propia || s.sucursal_id === propia).map((s) => ({
          sucursalId: s.sucursal_id,
          sucursal: nombreSuc.get(s.sucursal_id) ?? '—',
          cantidad: Number(s.cantidad) || 0,
          ubicacion: s.ubicacion ?? null,
        })),
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async guardarUbicacion(dto: { productoId: string; sucursalId: string; ubicacion?: string }, quien: Usuario = {}) {
    const usuarioId = quien.sub;
    if (!dto.productoId || !dto.sucursalId) throw new BadRequestException('Faltan el producto o la sucursal');
    const propiaUbicacion = deSuSucursal(quien.rol) ? await this.sucursalDe(usuarioId) : null;
    if (propiaUbicacion && dto.sucursalId !== propiaUbicacion) {
      throw new ForbiddenException('Solo cargás lugares de tu sucursal');
    }
    const ubicacion = String(dto.ubicacion ?? '').trim().slice(0, 80) || null;
    const { data, error } = await this.db
      .from('stock')
      .update({ ubicacion, ubicacion_por: usuarioId ?? null, ubicacion_en: new Date().toISOString() })
      .eq('producto_id', dto.productoId)
      .eq('sucursal_id', dto.sucursalId)
      .select('producto_id');
    if (error) throw new BadRequestException(error.message);
    // sin fila de stock en esa sucursal: se crea en cero, solo para guardar el lugar
    if (!data?.length) {
      const { error: e2 } = await this.db.from('stock').insert({
        producto_id: dto.productoId, sucursal_id: dto.sucursalId, cantidad: 0,
        ubicacion, ubicacion_por: usuarioId ?? null, ubicacion_en: new Date().toISOString(),
      });
      if (e2) throw new BadRequestException(e2.message);
    }
    return { ok: true, ubicacion };
  }

  /**
   * Cuánto del stock tiene su lugar (17/11/2026): por sucursal, por categoría de
   * la sucursal elegida y los lugares ya usados. El op salón ve solo la suya.
   */
  async lugares(sucursalId: string | undefined, quien: Usuario = {}) {
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    const [{ data: sucs }, { data: cats }] = await Promise.all([
      this.db.from('sucursales').select('id, nombre'),
      this.db.from('categorias').select('id, nombre'),
    ]);
    const sucursales = ((sucs ?? []) as any[]).filter((s) => !propia || s.id === propia);
    // PostgREST devuelve de a 1.000: la primera página trae el total y el resto
    // se pide junto (17/11/2026: 9.000 filas, 10 páginas; de a una tardaba 2,5 s)
    const pagina = (desde: number, contar = false) => {
      let q = this.db
        .from('stock')
        .select('sucursal_id, cantidad, ubicacion, productos!inner(activo, categoria_id)', contar ? { count: 'exact' } : undefined)
        .eq('productos.activo', true)
        .order('producto_id')
        .order('sucursal_id')
        .range(desde, desde + 999);
      if (propia) q = q.eq('sucursal_id', propia);
      return q;
    };
    const primera = await pagina(0, true);
    if (primera.error) throw new BadRequestException(this.faltaMigracion(primera.error.message));
    const total = Math.min(primera.count ?? 0, 60_000);
    const resto = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => pagina((i + 1) * 1000)));
    const filas: FilaStockLugar[] = [];
    for (const r of [primera, ...resto]) {
      if (r.error) throw new BadRequestException(r.error.message);
      for (const f of (r.data ?? []) as any[]) {
        filas.push({ sucursal_id: f.sucursal_id, cantidad: f.cantidad, ubicacion: f.ubicacion, categoria_id: f.productos?.categoria_id ?? null });
      }
    }
    const base = resumirLugares(filas, null);
    const elegida = propia ?? (sucursales.some((s) => s.id === sucursalId) ? sucursalId! : base.sucursales[0]?.sucursalId ?? sucursales[0]?.id ?? null);
    const r = resumirLugares(filas, elegida);
    const nombreSuc = new Map(sucursales.map((s) => [s.id, s.nombre]));
    const nombreCat = new Map(((cats ?? []) as any[]).map((c) => [c.id, c.nombre]));
    return {
      sucursalId: elegida,
      sucursales: sucursales.map((s) => {
        const c = r.sucursales.find((x) => x.sucursalId === s.id);
        return { sucursalId: s.id, sucursal: s.nombre, conStock: c?.conStock ?? 0, conLugar: c?.conLugar ?? 0 };
      }).sort((a, b) => b.conStock - a.conStock),
      categorias: r.categorias.map((c) => ({ ...c, categoria: c.categoriaId ? nombreCat.get(c.categoriaId) ?? 'Sin nombre' : 'Sin categoría' })),
      lugaresUsados: r.lugaresUsados,
      sucursal: elegida ? nombreSuc.get(elegida) ?? null : null,
    };
  }

  /** Lo que tiene stock y no tiene lugar, de una categoría (o de todas, los primeros 200). */
  async sinLugar(sucursalId: string, categoriaId: string | undefined, quien: Usuario = {}) {
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    const suc = propia ?? sucursalId;
    if (!suc) throw new BadRequestException('Falta la sucursal');
    let q = this.db
      .from('stock')
      .select('producto_id, cantidad, ubicacion, productos!inner(id, sku, nombre, activo, categoria_id)')
      .eq('sucursal_id', suc)
      .gt('cantidad', 0)
      .eq('productos.activo', true)
      .or('ubicacion.is.null,ubicacion.eq.')
      .limit(categoriaId ? 1000 : 200);
    if (categoriaId === 'sin') q = q.is('productos.categoria_id', null);
    else if (categoriaId) q = q.eq('productos.categoria_id', categoriaId);
    const { data, error } = await q;
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return ((data ?? []) as any[])
      .filter((f) => !tieneLugar(f.ubicacion))
      .map((f) => ({ productoId: f.producto_id, sku: f.productos?.sku ?? null, nombre: f.productos?.nombre ?? 'Producto', cantidad: Number(f.cantidad) || 0 }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /**
   * Toda una categoría al mismo lugar («los Malbec están en la góndola 3»). Solo
   * a los que no tienen lugar: no pisa lo que ya se afinó a mano.
   */
  async lugarDeCategoria(dto: { sucursalId: string; categoriaId: string; ubicacion?: string }, quien: Usuario = {}) {
    const usuarioId = quien.sub;
    if (!dto.sucursalId || !dto.categoriaId) throw new BadRequestException('Faltan la sucursal o la categoría');
    const propiaCategoria = deSuSucursal(quien.rol) ? await this.sucursalDe(usuarioId) : null;
    if (propiaCategoria && dto.sucursalId !== propiaCategoria) {
      throw new ForbiddenException('Solo cargás lugares de tu sucursal');
    }
    const ubicacion = String(dto.ubicacion ?? '').trim().slice(0, 80);
    if (!ubicacion) throw new BadRequestException('Escribí el lugar');
    const pendientes = await this.sinLugar(dto.sucursalId, dto.categoriaId, quien);
    const ids = pendientes.map((p) => p.productoId);
    const ahora = new Date().toISOString();
    // de a 100: la lista de ids va en la dirección del pedido
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await this.db
        .from('stock')
        .update({ ubicacion, ubicacion_por: usuarioId ?? null, ubicacion_en: ahora })
        .eq('sucursal_id', dto.sucursalId)
        .in('producto_id', ids.slice(i, i + 100));
      if (error) throw new BadRequestException(error.message);
    }
    return { ok: true, ubicacion, actualizados: ids.length };
  }

  async codigo(codigo: string) {
    const p = await this.productoPorSkuOCodigo(codigo);
    return p ? { encontrado: true, sku: p.sku, nombre: p.nombre } : { encontrado: false };
  }

  // ---------- 2. Ingreso por la puerta de depósito ----------

  async crearIngreso(dto: { proveedorId: string; sucursalId?: string; numeroRemito: string; notas?: string; items: { sku: string; cantidad: number; lote?: string; vencimiento?: string }[] }, quien: Usuario = {}) {
    const usuarioId = quien.sub;
    if (!usuarioId) throw new BadRequestException('No sé quién sos: volvé a entrar al sistema');
    if (!dto.proveedorId) throw new BadRequestException('Elegí el proveedor');
    const remito = String(dto.numeroRemito ?? '').trim();
    if (!remito) throw new BadRequestException('Falta el número de remito');
    // op salón: siempre a su sucursal, diga lo que diga el pedido; sin sucursal fija, la que elige
    const propiaIngreso = deSuSucursal(quien.rol) ? await this.sucursalDe(usuarioId) : null;
    const sucursalId = propiaIngreso ?? (dto.sucursalId || (await this.sucursalDe(usuarioId)));
    if (!sucursalId) throw new BadRequestException('Elegí la sucursal');
    if (!dto.items?.length) throw new BadRequestException('Escaneá al menos un producto');

    const porProducto = new Map<string, { producto_id: string; cantidad: number; lote: string | null; vencimiento: string | null }>();
    for (const i of dto.items) {
      const cantidad = Number(i.cantidad);
      if (!Number.isFinite(cantidad) || cantidad <= 0) throw new BadRequestException(`Cantidad inválida en ${i.sku}`);
      const p = await this.productoPorSkuOCodigo(i.sku);
      if (!p) throw new BadRequestException(`No encuentro el producto ${i.sku}`);
      const previo = porProducto.get(p.id);
      porProducto.set(p.id, {
        producto_id: p.id,
        cantidad: (previo?.cantidad ?? 0) + cantidad,
        lote: i.lote?.trim() || previo?.lote || null,
        vencimiento: i.vencimiento || previo?.vencimiento || null,
      });
    }

    const { data: ingreso, error } = await this.db
      .from('ingresos_puerta')
      .insert({ proveedor_id: dto.proveedorId, sucursal_id: sucursalId, numero_remito: remito, notas: dto.notas?.trim() || null, creado_por: usuarioId })
      .select('id, numero')
      .single();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const { error: e2 } = await this.db.from('ingresos_puerta_items').insert([...porProducto.values()].map((i) => ({ ...i, ingreso_id: (ingreso as any).id })));
    if (e2) {
      await this.db.from('ingresos_puerta').delete().eq('id', (ingreso as any).id);
      throw new BadRequestException(e2.message);
    }
    return { ok: true, id: (ingreso as any).id, numero: (ingreso as any).numero };
  }

  async ingresos(estado = 'espera_factura') {
    let q = this.db
      .from('ingresos_puerta')
      .select(`id, numero, numero_remito, notas, estado, creado_en, creado_por, confirmado_en, confirmado_por, numero_factura, motivo_rechazo, sucursal_id,
        proveedor:proveedores(id, nombre:razon_social), sucursal:sucursales(nombre),
        items:ingresos_puerta_items(cantidad, cantidad_confirmada, lote, vencimiento, producto:productos(id, sku, nombre))`)
      .order('creado_en', { ascending: false })
      .limit(100);
    if (estado !== 'todos') q = q.eq('estado', estado);
    const [{ data, error }, nombres] = await Promise.all([q, this.nombres()]);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return ((data ?? []) as any[]).map((i) => ({
      ...i,
      creadoPorNombre: nombres.get(i.creado_por) ?? null,
      confirmadoPorNombre: i.confirmado_por ? nombres.get(i.confirmado_por) ?? null : null,
    }));
  }

  /**
   * Administración la cierra con el número de la factura YA CARGADA en Compras. Antes esto
   * sumaba al stock, y la carga de la factura también: la misma entrega entraba dos veces.
   * El stock lo suma sólo la carga de la factura (Leandro, 1/12/2026).
   */
  async confirmarIngreso(id: string, dto: { numeroFactura: string }, usuarioId?: string) {
    const factura = String(dto.numeroFactura ?? '').trim();
    if (!factura) throw new BadRequestException('Falta el número de factura');
    return this.recepcion.cerrarPorNumero(id, factura, { sub: usuarioId });
  }

  async rechazarIngreso(id: string, motivo: string, usuarioId?: string) {
    const m = String(motivo ?? '').trim();
    if (!m) throw new BadRequestException('Contá por qué se rechaza');
    const { data, error } = await this.db
      .from('ingresos_puerta')
      .update({ estado: 'rechazado', motivo_rechazo: m.slice(0, 300), confirmado_por: usuarioId ?? null, confirmado_en: new Date().toISOString() })
      .eq('id', id)
      .eq('estado', 'espera_factura')
      .select('id');
    if (error) throw new BadRequestException(error.message);
    if (!data?.length) throw new BadRequestException('Ese ingreso ya fue confirmado o rechazado');
    return { ok: true };
  }

  // ---------- Fiambrería: la ventana de lo que tiene que preparar ----------

  /**
   * Pedidos abiertos con algo de fiambrería que nadie de fiambrería tomó todavía (de SU sucursal): lo
   * que SUENA en su ventana. Lo que se entrega otro día no viene acá hasta que abre el local ese día
   * (Leandro, 21/12/2026, fiambreria-espera.ts): mientras, está en `fiambreriaOtroDia`.
   */
  async fiambreriaPendientes(quien: Usuario) {
    const ahora = Date.now();
    const { filas, sucursales } = await this.abiertosDeFiambreria(quien, ahora);
    return filas
      .filter(({ p, mio }) => vaEnLaVentana(p, mio, ahora) && (mio || !esperaSuDia(p, sucursales, ahora)))
      .map(({ parte, mio }) => ({ ...parte, mio }));
  }

  /** «Para otro día» (21/12/2026): lo que nadie tomó y espera a su día, a la vista y sin sonar. El más cercano, primero. */
  async fiambreriaOtroDia(quien: Usuario) {
    const ahora = Date.now();
    const { filas, sucursales } = await this.abiertosDeFiambreria(quien, ahora);
    return filas
      .filter(({ p, mio }) => !mio && esperaSuDia(p, sucursales, ahora))
      .sort((a, b) => String(a.p.entrega_fecha).localeCompare(String(b.p.entrega_fecha)) || Date.parse(a.p.creado_en) - Date.parse(b.p.creado_en))
      .map(({ p, parte }) => ({ ...parte, suena: cuandoSuena(p, sucursales) }));
  }

  /**
   * LO QUE TOMÉ NO SE BORRA (Leandro, 29/12/2026, con la foto del tablero vacío: «los pedidos están en
   * la base pero se me borró todo de acá»). «Lo preparo» sacaba el pedido de «Para otro día» y el
   * tablero sólo mostraba lo asignado por la caja: tres picadas para el 31 no estaban en ningún lado.
   * Todo lo tomado con algo de fiambrería, sin límite de días, hasta que el pedido se cierra. Lo que
   * además me asignaron viene en `misPedidos` y acá no se repite.
   * Es de TODA la fiambrería de la sucursal, no de quien tocó el botón (Leandro, 29/12/2026: «no se ve»):
   * lo tomaba «Fiambre ODB» y la que entraba con su propio usuario veía el tablero vacío.
   */
  async fiambreriaTomados(quien: Usuario) {
    if (!quien.sub) return [];
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    let q = this.db.from('pedidos')
      .select(`id, estado, canal, origen, qr_retiro, notas, creado_en, sucursal_id, contacto_nombre, contacto_telefono, destino_direccion, asignado_a, fiambreria_por, fiambreria_en,
        entrega_fecha, entrega_franja, forma_pago, pagado_en, tiendanube_order_id,
        cliente:clientes(nombre, telefono), sucursal:sucursales(nombre),
        items:pedidos_items(producto_id, cantidad, producto:productos(sku, nombre, vendido_por_peso, categoria:categorias(nombre)))`)
      .in('estado', ESTADOS_ABIERTOS)
      .not('fiambreria_por', 'is', null)
      .order('fiambreria_en', { ascending: true });
    if (propia) q = q.or(`sucursal_id.eq.${propia},sucursal_id.is.null`);
    const { data, error } = await q;
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const suyos = ((data ?? []) as any[]).filter((p) => p.asignado_a !== quien.sub)
      .flatMap((p) => { const parte = parteDeFiambreria(p); return parte ? [{ p, parte }] : []; });
    if (!suyos.length) return [];
    const [{ data: marcas, error: eM }, nombres] = await Promise.all([
      this.db.from('pedidos_historial').select('pedido_id, evento, creado_en').in('pedido_id', suyos.map(({ p }) => p.id))
        .in('evento', [EVENTO_LISTA, EVENTO_NO_LISTA]).order('creado_en', { ascending: true }),
      this.nombres(),
    ]);
    if (eM) throw new BadRequestException(eM.message);
    const ultima = new Map(((marcas ?? []) as any[]).map((m) => [String(m.pedido_id), m]));
    const hoy = diaBA(Date.now());
    return suyos.map(({ p, parte }) => {
      const tomado = diaBA(Date.parse(p.fiambreria_en ?? p.creado_en));
      const dia = p.entrega_fecha ? String(p.entrega_fecha).slice(0, 10) : tomado;
      const marca = ultima.get(String(p.id));
      return {
        ...parte,
        asignadoEn: p.fiambreria_en ?? p.creado_en,
        entregaFecha: dia,
        entregaFranja: p.entrega_franja ?? null,
        // lo tomado hoy para hoy ya se está preparando; lo de otro día espera a su día
        empezadoEn: dia === hoy && tomado === hoy ? p.fiambreria_en : null,
        listaEn: marca?.evento === EVENTO_LISTA ? String(marca.creado_en) : null,
        armaNombre: p.asignado_a ? nombres.get(String(p.asignado_a)) ?? null : null,
        // quién lo tomó, si no fui yo: para que no lo hagan dos
        tomoNombre: p.fiambreria_por === quien.sub ? null : nombres.get(String(p.fiambreria_por)) ?? 'Otra persona',
      };
    });
  }

  /** «Listo» de lo que tomó fiambrería, lo marque quien lo marque de esa sucursal: queda guardado (antes, sólo en esa computadora). El pedido lo sigue la caja. */
  async fiambreriaLista(pedidoId: string, volver: boolean, quien: Usuario) {
    if (!pedidoId) throw new BadRequestException('Falta el pedido');
    const { data, error } = await this.db.from('pedidos').select('id, estado, sucursal_id, fiambreria_por').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const p = data as any;
    if (!p) throw new BadRequestException('No existe el pedido');
    if (!quien.sub || !p.fiambreria_por) throw new BadRequestException('Primero tocá «Lo preparo»');
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    if (propia && p.sucursal_id && p.sucursal_id !== propia) throw new ForbiddenException('Ese pedido es de otra sucursal');
    if (!ESTADOS_ABIERTOS.includes(p.estado)) throw new BadRequestException('Ese pedido ya no se está armando');
    const { error: e } = await this.db.from('pedidos_historial').insert({
      pedido_id: pedidoId, evento: volver ? EVENTO_NO_LISTA : EVENTO_LISTA, estado_despues: p.estado, usuario_id: quien.sub,
    });
    if (e) throw new BadRequestException(e.message);
    return { ok: true, lista: !volver };
  }

  /** Lo abierto con algo de fiambrería que nadie tomó o que tomé yo: de las últimas 12 h, o que se entrega de hoy en adelante. */
  private async abiertosDeFiambreria(quien: Usuario, ahora: number) {
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    let q = this.db
      .from('pedidos')
      .select(`id, estado, canal, origen, qr_retiro, notas, creado_en, sucursal_id, contacto_nombre, contacto_telefono, destino_direccion, fiambreria_por, fiambreria_en,
        entrega_fecha, entrega_franja, forma_pago, pagado_en, tiendanube_order_id,
        cliente:clientes(nombre, telefono), sucursal:sucursales(nombre),
        items:pedidos_items(producto_id, cantidad, producto:productos(sku, nombre, vendido_por_peso, categoria:categorias(nombre)))`)
      .in('estado', ESTADOS_ABIERTOS)
      .or(`creado_en.gte."${new Date(ahora - FIAMBRERIA_HASTA_MS).toISOString()}",entrega_fecha.gte.${diaBA(ahora)}`)
      .order('creado_en', { ascending: false });
    // los que nadie tomó y (19/11/2026) los que tomé yo: si al cortar falta
    // algo, desde la ventana se corrige («No hay»). Los míos no suenan.
    q = quien.sub ? q.or(`fiambreria_en.is.null,fiambreria_por.eq.${quien.sub}`) : q.is('fiambreria_en', null);
    // el pedido sin sucursal le llega a todos (igual que la ventana de la caja)
    if (propia) q = q.or(`sucursal_id.eq.${propia},sucursal_id.is.null`);
    // si no se pueden leer los horarios, abre a las 8 (nunca se deja de avisar por eso)
    const [{ data, error }, { data: horarios }] = await Promise.all([q, this.db.from('sucursales').select('id, abre, horario_por_dia')]);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const filas = ((data ?? []) as any[]).flatMap((p) => {
      const parte = parteDeFiambreria(p);
      return parte ? [{ p, parte, mio: !!quien.sub && p.fiambreria_por === quien.sub }] : [];
    });
    return { filas, sucursales: (horarios ?? []) as HorarioDeSucursal[] };
  }

  /** Los de fiambrería (por cualquiera de sus roles): lo que se les asigna a ellos es de fiambrería. */
  private async losDeFiambreria(): Promise<Set<string>> {
    const { data, error } = await this.db.from('usuarios').select('id').overlaps('roles', ['fiambreria']);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return new Set(((data ?? []) as any[]).map((u) => String(u.id)));
  }

  private static readonly COLUMNAS_PARA_ENTREGAR = `id, estado, canal, origen, qr_retiro, total, forma_pago, pagado_en, notas, creado_en, listo_en, entregado_en, retirado_en,
    asignado_a, fiambreria_por, sucursal_id, entrega_fecha, entrega_franja, destino_direccion, contacto_nombre, contacto_telefono, tiendanube_order_id,
    cliente:clientes(nombre, telefono, mayorista), sucursal:sucursales(nombre),
    items:pedidos_items(producto_id, cantidad, precio_unitario, producto:productos(sku, nombre, categoria:categorias(nombre)))`;

  /**
   * «Para entregar» (Leandro, 5/12/2026: «que sean ellas las que toquen entregado… nunca cobran
   * ellas»): los retiros que armó fiambrería y el cliente todavía no se llevó (fiambreria-entrega.ts).
   */
  async fiambreriaParaEntregar(quien: Usuario) {
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    const ahora = Date.now();
    let q = this.db.from('pedidos').select(SalonService.COLUMNAS_PARA_ENTREGAR)
      .is('retirado_en', null)
      .neq('canal', 'domicilio')
      .or(`estado.eq.listo,and(estado.eq.entregado,entregado_en.gte."${new Date(ahora - COBRADO_PARA_ENTREGAR_MS).toISOString()}")`)
      .order('listo_en', { ascending: true });
    if (propia) q = q.or(`sucursal_id.eq.${propia},sucursal_id.is.null`);
    const [{ data, error }, deFiambreria] = await Promise.all([q, this.losDeFiambreria()]);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return ((data ?? []) as any[])
      .filter((p) => leTocaAFiambreria(p, { esDeFiambreria, deFiambreria, ahora }))
      .map((p) => paraEntregar(p, { esDeFiambreria }));
  }

  /**
   * «Entregadas» de un día (Leandro, 5/12/2026: «que figuren las entregadas también del día… o que
   * puedan filtrar por día y que busquen las que entregaron los días pasados… con los datos del
   * cliente, todo»): lo que armó fiambrería y el cliente se llevó ese día, con quién se lo dio y
   * cómo se cobró. Sin día, hoy.
   */
  async fiambreriaEntregadas(quien: Usuario, dia?: string) {
    const elegido = String(dia ?? '').trim() || diaBA(Date.now());
    const limites = limitesDelDia(elegido);
    if (!limites) throw new BadRequestException('El día tiene que ser una fecha (AAAA-MM-DD)');
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    let q = this.db.from('pedidos').select(`${SalonService.COLUMNAS_PARA_ENTREGAR}, retirado_por, entregado_por, venta_id`)
      .gte('retirado_en', limites.desde).lt('retirado_en', limites.hasta)
      .neq('canal', 'domicilio')
      .order('retirado_en', { ascending: false });
    if (propia) q = q.or(`sucursal_id.eq.${propia},sucursal_id.is.null`);
    const [{ data, error }, deFiambreria] = await Promise.all([q, this.losDeFiambreria()]);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const suyos = ((data ?? []) as any[]).filter((p) => esDeFiambreriaParaRetirar(p, { esDeFiambreria, deFiambreria }));
    const ventas = suyos.map((p) => p.venta_id).filter(Boolean);
    const personas = [...new Set(suyos.flatMap((p) => [p.retirado_por, p.entregado_por]).filter(Boolean).map(String))];
    const [{ data: pagos }, { data: usuarios }] = await Promise.all([
      ventas.length ? this.db.from('pagos').select('venta_id, medio, monto').in('venta_id', ventas) : Promise.resolve({ data: [] as any[] }),
      personas.length ? this.db.from('usuarios').select('id, nombre').in('id', personas) : Promise.resolve({ data: [] as any[] }),
    ]);
    const nombres = new Map(((usuarios ?? []) as any[]).map((u) => [String(u.id), String(u.nombre ?? '')]));
    return {
      dia: elegido,
      entregadas: suyos.map((p) => entregada(p, {
        esDeFiambreria, nombres,
        pagos: ((pagos ?? []) as any[]).filter((x) => x.venta_id === p.venta_id).map((x) => ({ medio: String(x.medio), monto: x.monto })),
      })),
    };
  }

  /**
   * «Armados» (Leandro, 9/12/2026: «¿dónde están los pedidos que ya están armados para verlos, las
   * últimas 24, 48 horas, el historial de pedidos y todo eso?»): todo lo que armó fiambrería en la
   * ventana (24 h, 48 h o 7 días), retiros y envíos, lo haya entregado quien lo haya entregado, y lo
   * que le asignaron y quedó sin armar. Cuenta el pedido que entró, se armó o se entregó en la ventana.
   * Lo que sigue sin armar sale SIEMPRE, sea del día que sea (Leandro, 9/12/2026: «Sí»): el
   * PICKUP-FBC5C891CB4D, «en preparación» desde el 7/12, se caía de 24 h y 48 h y el aviso rojo no lo mostraba.
   */
  async fiambreriaArmados(quien: Usuario, horas?: number) {
    const h = (HORAS_ARMADOS as readonly number[]).includes(Number(horas)) ? Number(horas) : HORAS_ARMADOS[0];
    const desde = new Date(Date.now() - h * 3600_000).toISOString();
    const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
    const deFiambreria = await this.losDeFiambreria();
    const suyos = deFiambreria.size ? `fiambreria_por.not.is.null,asignado_a.in.(${[...deFiambreria].join(',')})` : 'fiambreria_por.not.is.null';
    let q = this.db.from('pedidos').select(`${SalonService.COLUMNAS_PARA_ENTREGAR}, armado_terminado_en, retirado_por, entregado_por, venta_id`)
      .or(`creado_en.gte.${desde},listo_en.gte.${desde},entregado_en.gte.${desde},retirado_en.gte.${desde},estado.in.(${ESTADOS_ABIERTOS.join(',')})`)
      .or(suyos)
      .order('creado_en', { ascending: false })
      .limit(500);
    if (propia) q = q.or(`sucursal_id.eq.${propia},sucursal_id.is.null`);
    const { data, error } = await q;
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const lista = ((data ?? []) as any[]).filter((p) => loArmoFiambreria(p, { esDeFiambreria, deFiambreria }));
    const ventas = lista.map((p) => p.venta_id).filter(Boolean);
    const [{ data: pagos }, nombres] = await Promise.all([
      ventas.length ? this.db.from('pagos').select('venta_id, medio, monto').in('venta_id', ventas) : Promise.resolve({ data: [] as any[] }),
      this.nombres(),
    ]);
    const ahora = new Date();
    return {
      horas: h,
      armados: ordenarArmados(lista.map((p) => armado(p, {
        esDeFiambreria, nombres, ahora,
        pagos: ((pagos ?? []) as any[]).filter((x) => x.venta_id === p.venta_id).map((x) => ({ medio: String(x.medio), monto: x.monto })),
      }))),
    };
  }

  /**
   * Fiambrería se lo dio al cliente. No cobra nunca: si falta cobrar, el pedido queda en Listos
   * con «Ya se lo llevó · falta cobrar» para la caja; si ya estaba pago (Mercado Pago,
   * PedidosYa), se cierra.
   */
  async fiambreriaEntregue(pedidoId: string, quien: Usuario) {
    if (!pedidoId) throw new BadRequestException('Falta el pedido');
    const { data, error } = await this.db.from('pedidos').select(SalonService.COLUMNAS_PARA_ENTREGAR).eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const p = data as any;
    if (!p) throw new BadRequestException('No existe el pedido');
    if (p.retirado_en) return { yaEstaba: true, cerrado: p.estado === 'entregado', faltaCobrar: p.estado !== 'entregado' };
    if (!veTodoElArmado(quien)) {
      const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
      if (propia && p.sucursal_id && p.sucursal_id !== propia) throw new ForbiddenException('Ese pedido es de otra sucursal');
    }
    const deFiambreria = await this.losDeFiambreria();
    if (!leTocaAFiambreria(p, { esDeFiambreria, deFiambreria, ahora: Date.now() })) {
      throw new BadRequestException(p.estado === 'listo' || p.estado === 'entregado'
        ? 'Ese pedido no lo armó fiambrería: lo entrega la caja'
        : 'Ese pedido todavía no está listo');
    }
    // ya pago por otro lado: se cierra sin tocar plata (el medio lo pone la base)
    let cerrado = p.estado === 'entregado';
    if (p.estado === 'listo' && yaPagado(p)) {
      await this.pedidos.avanzar(pedidoId, 'entregado', quien.sub);
      cerrado = true;
    }
    const ahora = new Date().toISOString();
    const { data: filas, error: e } = await this.db.from('pedidos').update({ retirado_en: ahora, retirado_por: quien.sub ?? null })
      .eq('id', pedidoId).is('retirado_en', null).select('id');
    if (e) throw new BadRequestException(this.faltaMigracion(e.message));
    if (filas?.length) {
      const { error: eH } = await this.db.from('pedidos_historial').insert({
        pedido_id: pedidoId, evento: 'retirado', estado_despues: cerrado ? 'entregado' : p.estado, usuario_id: quien.sub ?? null,
        detalle: { por: 'fiambreria', falta_cobrar: !cerrado && !cobroAlEntregar(p).pagado },
      });
      if (eH) this.log.warn(`pedido ${p.qr_retiro ?? pedidoId}: no pude anotar en el historial que lo entregó fiambrería: ${eH.message}`);
    }
    return { yaEstaba: !filas?.length, cerrado, faltaCobrar: !cerrado && !cobroAlEntregar(p).pagado };
  }

  /** «Lo preparo»: el primero de fiambrería que lo toca queda a cargo y la ventana se va para todos. */
  async fiambreriaPreparo(pedidoId: string, quien: Usuario) {
    if (!pedidoId) throw new BadRequestException('Falta el pedido');
    const { data, error } = await this.db
      .from('pedidos')
      .update({ fiambreria_por: quien.sub, fiambreria_en: new Date().toISOString() })
      .eq('id', pedidoId)
      .is('fiambreria_en', null)
      .select('id');
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (data?.length) return { tomado: true };
    const { data: ya } = await this.db.from('pedidos').select('fiambreria_por, usuario:usuarios!pedidos_fiambreria_por_fkey(nombre)').eq('id', pedidoId).maybeSingle();
    return { tomado: false, nombre: (ya as any)?.usuario?.nombre ?? null };
  }

  /**
   * «No hay» desde la ventana de fiambrería (Leandro, 19/11/2026: «sumalo»). Lo
   * mismo que en el armado (resolver_falta_armado), pero solo para lo de
   * fiambrería (fiambres, quesos, chacinados), de su sucursal, y si nadie más
   * de fiambrería tomó ese pedido.
   */
  async fiambreriaFalta(pedidoId: string, dto: { productoId?: string; hay?: number; reemplazoId?: string | null; cantidad?: number | null }, quien: Usuario) {
    if (!pedidoId || !dto.productoId) throw new BadRequestException('Falta decir qué producto');
    const { data, error } = await this.db
      .from('pedidos')
      .select('id, estado, sucursal_id, fiambreria_por, items:pedidos_items(producto_id, producto:productos(categoria:categorias(nombre)))')
      .eq('id', pedidoId)
      .maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!data) throw new BadRequestException('No existe el pedido');
    const p = data as any;
    if (!ESTADOS_ABIERTOS.includes(p.estado)) throw new BadRequestException('Ese pedido ya no se está armando');
    if (!veTodoElArmado(quien)) {
      const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
      if (propia && p.sucursal_id && p.sucursal_id !== propia) throw new ForbiddenException('Ese pedido es de otra sucursal');
      if (p.fiambreria_por && p.fiambreria_por !== quien.sub) throw new ForbiddenException('Ese pedido lo está preparando otra persona de fiambrería');
    }
    const item = ((p.items ?? []) as any[]).find((i) => i.producto_id === dto.productoId);
    if (!item) throw new BadRequestException('Ese producto ya no está en el pedido: actualizá la pantalla');
    if (!esDeFiambreria(item.producto?.categoria?.nombre)) throw new BadRequestException('Ese producto no es de fiambrería: lo arma la caja');
    const hay = Number(dto.hay ?? 0);
    if (!Number.isFinite(hay) || hay < 0 || hay > 1000) throw new BadRequestException('Cantidad inválida');
    const cantidad = dto.cantidad == null || String(dto.cantidad) === '' ? null : Number(dto.cantidad);
    if (cantidad != null && (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1000)) throw new BadRequestException('Cantidad inválida');
    // con un parecido, se le consulta al cliente (20/11/2026): lo consulta quien arma el pedido
    if (dto.reemplazoId) {
      const r = await this.reemplazos.proponer(pedidoId, { productoId: dto.productoId, hay, reemplazoId: dto.reemplazoId, cantidad }, quien.sub ?? null);
      return { ...(r as any), propuesto: true };
    }
    const { data: r, error: e2 } = await this.db.rpc('resolver_falta_armado', {
      p_pedido: pedidoId, p_producto: dto.productoId, p_hay: hay, p_reemplazo: null, p_cantidad: null, p_usuario: quien.sub ?? null,
    });
    if (e2) throw new BadRequestException(this.faltaMigracion(e2.message));
    return r;
  }

  /** Los parecidos para «Tengo parecido» desde la ventana de fiambrería (mismos permisos que su «No hay»). */
  async fiambreriaParecidos(pedidoId: string, productoId: string, faltan: number | undefined, quien: Usuario) {
    const { data } = await this.db.from('pedidos').select('estado, sucursal_id, fiambreria_por').eq('id', pedidoId).maybeSingle();
    if (!data) throw new BadRequestException('No existe el pedido');
    if (!veTodoElArmado(quien)) {
      const propia = deSuSucursal(quien.rol) ? await this.sucursalDe(quien.sub) : null;
      if (propia && (data as any).sucursal_id && (data as any).sucursal_id !== propia) throw new ForbiddenException('Ese pedido es de otra sucursal');
      if ((data as any).fiambreria_por && (data as any).fiambreria_por !== quien.sub) throw new ForbiddenException('Ese pedido lo está preparando otra persona de fiambrería');
    }
    return this.reemplazos.parecidos(pedidoId, productoId, faltan);
  }

  // ---------- 3. Armado de pedidos ----------

  /** Con el pedido: solo la gente de SU sucursal (o de depósito sin sucursal fija). */
  async preparadores(pedidoId?: string) {
    // por CUALQUIERA de sus roles: el cajero que también arma figura (19/11/2026)
    const { data, error } = await this.db.from('usuarios').select('id, nombre, rol, roles, sucursal_id').overlaps('roles', ROLES_PREPARAN).eq('activo', true).order('nombre');
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    let gente = ((data ?? []) as any[]).map((u) => ({ ...u, area: areaDeArmado(u) }));
    if (pedidoId) {
      const { data: ped } = await this.db.from('pedidos')
        .select('sucursal_id, asignado_a, items:pedidos_items(producto:productos(produccion_propia, categoria:categorias(nombre)))').eq('id', pedidoId).maybeSingle();
      const suc = (ped as any)?.sucursal_id;
      if (suc) gente = gente.filter((u) => sirveEnSucursal(u, suc));
      // sin nada de fiambrería, fiambrería no se ofrece (quien ya lo tiene sí, para verlo y sacárselo)
      gente = gente.filter((u) => u.id === (ped as any)?.asignado_a || puedeArmarlo(u, (ped as any)?.items));
    }
    // quién tiene el sistema abierto (5/12/2026: la picada asignada a Romina, que
    // no lo abría desde el 3/12, no le apareció a nadie). Si la medición falla,
    // la lista sale igual, sin el dato: asignar no se frena por esto.
    const filas = new Map<string, FilaConexion[]>();
    let medido = true;
    if (gente.length) {
      const { data: conexiones, error: e } = await this.db.from('conexiones_equipo')
        .select('usuario_id, aparato, ultima_senal, ultimo_uso, pantalla, cerrada_en').in('usuario_id', gente.map((u) => String(u.id)));
      if (e) { medido = false; this.log.warn(`«quién lo arma» sale sin el sistema abierto: ${e.message}`); }
      for (const f of (conexiones ?? []) as (FilaConexion & { usuario_id: string })[]) {
        filas.set(f.usuario_id, [...(filas.get(f.usuario_id) ?? []), f]);
      }
    }
    const ahora = Date.now();
    // salón y fiambrería primero (son los que arman); en cada grupo, quien lo tiene abierto
    return ordenQuienLoArma(gente.map((u) => ({ ...u, sistema: medido ? sistemaDe(filas.get(String(u.id)) ?? [], ahora) : null })));
  }

  /** La caja (o quien tenga el pedido) le asigna el armado a alguien. */
  async asignar(pedidoId: string, usuarioId: string, quien: Usuario) {
    if (!usuarioId) throw new BadRequestException('Elegí a quién se lo asignás');
    const { data: elegido } = await this.db.from('usuarios').select('id, nombre, rol, roles, activo, sucursal_id').eq('id', usuarioId).maybeSingle();
    if (!elegido || (elegido as any).activo === false) throw new BadRequestException('Esa persona no está activa');
    if (!rolesFila(elegido as any).some((r) => ROLES_PREPARAN.includes(r))) throw new BadRequestException('Solo se asigna a alguien de salón, fiambrería o depósito');
    const { data: pedido, error } = await this.db.from('pedidos')
      .select('id, estado, asignado_a, sucursal_id, items:pedidos_items(producto:productos(produccion_propia, categoria:categorias(nombre)))').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!pedido) throw new BadRequestException('No existe el pedido');
    if (!puedeArmarlo(elegido as any, (pedido as any).items)) {
      throw new BadRequestException(`Este pedido no trae nada de fiambrería: elegí a alguien de salón o depósito, no a ${(elegido as any).nombre}`);
    }
    if ((pedido as any).sucursal_id && !sirveEnSucursal(elegido as any, (pedido as any).sucursal_id)) {
      throw new BadRequestException(`${(elegido as any).nombre} es de otra sucursal`);
    }
    if (!ESTADOS_ABIERTOS.includes((pedido as any).estado)) throw new BadRequestException('Ese pedido ya está armado');

    const ahora = new Date().toISOString();
    // queda en preparación a nombre de quien lo arma (la eficiencia lo cuenta)
    if ((pedido as any).estado !== 'en_preparacion') await this.pedidos.avanzar(pedidoId, 'en_preparacion', usuarioId);
    const { error: e2 } = await this.db
      .from('pedidos')
      // con armador nuevo, la devolución anterior deja de mostrarse (21/11/2026)
      .update({ asignado_a: usuarioId, asignado_en: ahora, asignado_por: quien.sub ?? null, preparado_por: usuarioId, armado_terminado_en: null, armado_empezado_en: null, devuelto_por: null, devuelto_en: null, devuelto_motivo: null })
      .eq('id', pedidoId);
    if (e2) throw new BadRequestException(e2.message);
    // CADA PEDIDO, AL CELULAR DE QUIEN LO ARMA (Leandro, 16/11/2026): sale por la
    // cola de avisos de pedidos, que reintenta y mira el chat antes de repetir.
    // Si no se pudo encolar, la asignación vale igual (tiene la comanda en la mano).
    await this.encolarAvisoAsignado(pedidoId, usuarioId, (elegido as any).nombre ?? null)
      .catch((e) => this.log.error(`no pude encolar el WhatsApp del pedido ${pedidoId} a ${(elegido as any).nombre}: ${e instanceof Error ? e.message : e}`));
    return { ok: true, asignadoA: usuarioId, nombre: (elegido as any).nombre, asignadoEn: ahora };
  }

  /** Un aviso por pedido: si se reasigna, se rearma para la persona nueva; a la misma no se le repite. */
  async encolarAvisoAsignado(pedidoId: string, usuarioId: string, nombre: string | null) {
    const detalle = { usuario_id: usuarioId, nombre };
    const { data: previo, error } = await this.db.from('avisos_pedidos').select('id, detalle')
      .eq('pedido_id', pedidoId).eq('tipo', 'pedido_asignado').maybeSingle();
    if (error) throw new Error(error.message);
    if (!previo) {
      const { error: e } = await this.db.from('avisos_pedidos').insert({ pedido_id: pedidoId, tipo: 'pedido_asignado', detalle });
      if (e && (e as any).code !== '23505') throw new Error(e.message);
      return;
    }
    if (String((previo as any).detalle?.usuario_id ?? '') === usuarioId) return;
    const ahora = new Date().toISOString();
    const { error: e } = await this.db.from('avisos_pedidos').update({
      detalle, estado: 'pendiente', pendiente_desde: ahora, proximo_intento: ahora, intentos: 0, tomado_hasta: null,
      destino: null, waha_id: null, waha_ids: [], enviado_en: null, entregado_en: null, ack: null, incierto: false,
      ultimo_error: null, motivo: null,
    }).eq('id', (previo as any).id);
    if (e) throw new Error(e.message);
  }

  /** Los pedidos que tiene para armar, con el lugar de cada producto y lo que ya cargó. */
  async misPedidos(quien: Usuario, todos = false) {
    let q = this.db
      .from('pedidos')
      .select(`id, estado, canal, origen, qr_retiro, notas, creado_en, asignado_a, asignado_en, asignado_por, armado_empezado_en, sucursal_id, contacto_nombre, reserva_stock,
        contacto_telefono, destino_direccion, entrega_fecha, entrega_franja, forma_pago, pagado_en, tiendanube_order_id,
        cliente:clientes(nombre, telefono), sucursal:sucursales(nombre),
        items:pedidos_items(producto_id, cantidad, reservado, producto:productos(sku, nombre))`)
      .in('estado', ESTADOS_ABIERTOS)
      .not('asignado_a', 'is', null)
      .order('asignado_en');
    if (!todos || !veTodoElArmado(quien)) q = q.eq('asignado_a', quien.sub ?? '');
    const { data, error } = await q;
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const pedidos = (data ?? []) as any[];
    if (!pedidos.length) return [];
    const ids = pedidos.map((p) => p.id);
    const productos = [...new Set(pedidos.flatMap((p) => (p.items ?? []).map((i: any) => i.producto_id)))];
    const [{ data: carro }, { data: lugares }, nombres, cambios, conocidas, { data: mensajes }] = await Promise.all([
      this.db.from('pedidos_carro').select('id, pedido_id, producto_id, cantidad, creado_en').in('pedido_id', ids).order('creado_en'),
      this.db.from('stock').select('producto_id, sucursal_id, ubicacion, cantidad').in('producto_id', productos),
      this.nombres(),
      // «Tengo parecido» (20/11/2026): lo propuesto, lo consultado y lo que contestó el cliente
      this.reemplazos.dePedidos(ids),
      // las variedades que se conocen de cada producto (20/11/2026): el armado las sugiere
      this.reemplazos.variedadesDe(productos.map(String)).catch(() => new Map<string, string[]>()),
      // la charla con la caja (21/11/2026)
      this.db.from('pedidos_mensajes').select('id, pedido_id, de, lado, texto, creado_en, visto_en').in('pedido_id', ids).order('creado_en'),
    ]);
    const lugar = new Map(((lugares ?? []) as any[]).map((l) => [`${l.producto_id}|${l.sucursal_id}`, l.ubicacion]));
    // lo que dice el sistema que hay (20/11/2026): si no alcanza, el armado lo marca
    const enSistema = new Map(((lugares ?? []) as any[]).map((l) => [`${l.producto_id}|${l.sucursal_id}`, Number(l.cantidad) || 0]));
    return pedidos.map((p) => {
      const cargas = ((carro ?? []) as any[]).filter((c) => c.pedido_id === p.id);
      // lo que aclaró el cliente de cada renglón («limón» del Saphirus VARIOS, 20/11/2026)
      const aclaraciones = aclaracionesDeNotas(p.notas);
      const ficha = fichaParaQuienArma(p, { sinAclaraciones: true });
      const items = ((p.items ?? []) as any[]).map((i) => {
        const enCarro = cargas.filter((c) => c.producto_id === i.producto_id).reduce((a, c) => a + Number(c.cantidad), 0);
        return {
          productoId: i.producto_id,
          sku: i.producto?.sku ?? null,
          nombre: i.producto?.nombre ?? 'Producto',
          aclaracion: aclaracionDe(String(i.producto?.nombre ?? ''), aclaraciones),
          variedades: conocidas.get(String(i.producto_id)) ?? [],
          cantidad: Number(i.cantidad),
          enCarro,
          ubicacion: lugar.get(`${i.producto_id}|${p.sucursal_id}`) ?? null,
          // lo que el sistema da para este pedido (si reservó, lo suyo ya está descontado)
          hayEnSistema: Math.max(0, (enSistema.get(`${i.producto_id}|${p.sucursal_id}`) ?? 0) + reservadoDelRenglon(p.reserva_stock, Number(i.cantidad), i.reservado)),
        };
      });
      // en el orden de recorrido: por lugar (lo sin lugar al final)
      items.sort((a, b) => (a.ubicacion ?? '￿').localeCompare(b.ubicacion ?? '￿', 'es', { numeric: true }) || a.nombre.localeCompare(b.nombre, 'es'));
      return {
        id: p.id,
        estado: p.estado,
        canal: p.canal,
        origen: p.origen,
        codigo: p.qr_retiro ?? p.id.slice(0, 6).toUpperCase(),
        cliente: nombreOnada(p.cliente?.nombre) ?? nombreOnada(p.contacto_nombre),
        // las aclaraciones ya van en su renglón y quién retira y la transferencia, en la ficha: en la nota no se repiten
        notas: ficha.notas,
        // quién retira, cuándo, el domicilio y el pago (Leandro, 5/12/2026, pedidos/ficha-armado.ts)
        ficha,
        sucursal: p.sucursal?.nombre ?? null,
        sucursalId: p.sucursal_id ?? null,
        asignadoA: p.asignado_a,
        asignadoNombre: nombres.get(p.asignado_a) ?? null,
        asignadoEn: p.asignado_en,
        // el tablero de fiambrería (23/12/2026): para qué día es y si ya lo empezaron
        entregaFecha: p.entrega_fecha ? String(p.entrega_fecha).slice(0, 10) : null,
        entregaFranja: p.entrega_franja ?? null,
        empezadoEn: p.armado_empezado_en ?? null,
        // a quién preguntarle: quien se lo asignó
        asignadoPorNombre: p.asignado_por ? nombres.get(p.asignado_por) ?? null : null,
        mensajes: ((mensajes ?? []) as any[]).filter((m) => m.pedido_id === p.id).map((m) => mensajeLegible(m, nombres)),
        primeraCarga: cargas[0]?.creado_en ?? null,
        ultimaCarga: cargas[cargas.length - 1]?.creado_en ?? null,
        cargas: cargas.map((c) => ({ id: c.id, productoId: c.producto_id, cantidad: Number(c.cantidad), creadoEn: c.creado_en })),
        items,
        cambios: cambios.get(p.id) ?? [],
      };
    });
  }

  private async pedidoDelArmado(pedidoId: string, quien: Usuario, estados: string[] = ESTADOS_ABIERTOS) {
    const { data, error } = await this.db
      .from('pedidos')
      .select('id, estado, asignado_a, items:pedidos_items(producto_id, cantidad)')
      .eq('id', pedidoId)
      .maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!data) throw new BadRequestException('No existe el pedido');
    const p = data as any;
    if (p.asignado_a !== quien.sub && !veTodoElArmado(quien)) {
      throw new ForbiddenException('Ese pedido no te lo asignaron a vos');
    }
    if (!estados.includes(p.estado)) throw new BadRequestException('Ese pedido ya no se está armando');
    return p;
  }

  /** Suma al carro: por código escaneado o tocando el producto. */
  async sumarAlCarro(pedidoId: string, dto: { codigo?: string; productoId?: string; cantidad?: number; aprender?: boolean }, quien: Usuario) {
    const p = await this.pedidoDelArmado(pedidoId, quien);
    let productoId = dto.productoId ?? null;
    let porCodigo = false;
    // UN CÓDIGO QUE EL SISTEMA NO CONOCE (Leandro, 20/11/2026: «estoy escaneando el
    // código del Saphirus sabor bebé y me dice que el código no está en el
    // sistema»). Los VARIOS tienen cargado un solo código y cada fragancia trae
    // el suyo. Quien arma dice cuál del pedido es; el código queda aprendido
    // (también para la caja) y en el historial del pedido.
    if (dto.aprender === true && dto.codigo && productoId) {
      await this.aprenderCodigo(pedidoId, p, String(dto.codigo), productoId, quien);
      porCodigo = true;
    } else if (!productoId && dto.codigo) {
      const prod = await this.productoPorSkuOCodigo(dto.codigo);
      if (!prod) throw new BadRequestException({ statusCode: 400, codigo: 'CODIGO_DESCONOCIDO', message: 'Ese código no está en el sistema', leido: String(dto.codigo).trim().toUpperCase() });
      productoId = prod.id;
      porCodigo = prod.porCodigo;
    }
    const item = ((p.items ?? []) as any[]).find((i) => i.producto_id === productoId);
    if (!item) throw new BadRequestException('Ese producto no está en el pedido');
    const cantidad = Number(dto.cantidad ?? 1);
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1000) throw new BadRequestException('Cantidad inválida');
    const { data, error } = await this.db
      .from('pedidos_carro')
      .insert({ pedido_id: pedidoId, producto_id: productoId, cantidad, usuario_id: quien.sub ?? null, por_codigo: porCodigo })
      .select('id, creado_en')
      .single();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return { ok: true, id: (data as any).id, productoId, cantidad, creadoEn: (data as any).creado_en };
  }

  /** Asocia un código de barras nuevo a un producto DEL PEDIDO (nunca le saca el código a otro). */
  private async aprenderCodigo(pedidoId: string, p: any, codigo: string, productoId: string, quien: Usuario) {
    const limpio = codigo.trim().toUpperCase();
    if (!/^[0-9A-Z-]{6,32}$/.test(limpio)) throw new BadRequestException('Ese código no se leyó bien: escanealo de nuevo');
    const item = ((p.items ?? []) as any[]).find((i) => i.producto_id === productoId);
    if (!item) throw new BadRequestException('Ese producto no está en el pedido');
    const { data: ya } = await this.db.from('codigos_barras').select('producto_id, producto:productos(nombre)').eq('codigo', limpio).maybeSingle();
    if (ya && (ya as any).producto_id !== productoId) throw new BadRequestException(`Ese código ya es de ${(ya as any).producto?.nombre ?? 'otro producto'}: no es este`);
    if (!ya) {
      const { error } = await this.db.from('codigos_barras').insert({ codigo: limpio, producto_id: productoId });
      if (error && (error as any).code !== '23505') throw new BadRequestException(error.message);
    }
    const { data: prod } = await this.db.from('productos').select('nombre, sku').eq('id', productoId).maybeSingle();
    await this.db.from('pedidos_historial').insert({
      pedido_id: pedidoId, evento: 'codigo', usuario_id: quien.sub ?? null,
      detalle: { codigo: limpio, producto: (prod as any)?.nombre ?? null, sku: (prod as any)?.sku ?? null, aprendido: !ya },
    }).then(() => null, () => null);
    this.log.log(`código ${limpio} ${ya ? 'ya era' : 'aprendido para'} ${(prod as any)?.nombre ?? productoId} (pedido ${pedidoId}, ${quien.sub ?? 'sin usuario'})`);
  }

  /**
   * Falta stock al armar (Leandro, 19/11/2026: «el que arma el pedido tiene que
   * poder modificar artículos por falta de stock»). El que arma dice cuánto hay
   * en la góndola (0 = nada) y, si quiere, qué producto va en su lugar. El
   * pedido se corrige con su total (resolver_falta_armado) y en el historial
   * queda cuánto había y cuánto decía el sistema.
   */
  async faltaEnArmado(pedidoId: string, dto: { productoId?: string; hay?: number; reemplazoId?: string | null; cantidad?: number | null; variedades?: unknown; pedida?: string | null; avisar?: boolean }, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    if (!dto.productoId) throw new BadRequestException('Falta decir qué producto');
    const hay = Number(dto.hay ?? 0);
    if (!Number.isFinite(hay) || hay < 0 || hay > 1000) throw new BadRequestException('Cantidad inválida');
    const cantidad = dto.cantidad == null || String(dto.cantidad) === '' ? null : Number(dto.cantidad);
    if (cantidad != null && (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1000)) throw new BadRequestException('Cantidad inválida');
    // «TENGO PARECIDO» (Leandro y Jaqui, 20/11/2026): el parecido no entra
    // solo; queda propuesto y se le consulta al cliente al terminar.
    if (dto.reemplazoId) {
      const r = await this.reemplazos.proponer(pedidoId, { productoId: dto.productoId, hay, reemplazoId: dto.reemplazoId, cantidad }, quien.sub ?? null);
      return { ...(r as any), propuesto: true };
    }
    // «NO HAY ESE SABOR; DE ESE HAY ESTOS» (Leandro, 20/11/2026): el mismo
    // producto en otra variedad, consultado como un parecido
    if (Array.isArray(dto.variedades) && dto.variedades.some((v) => String(v ?? '').trim())) {
      if (hay > 0) throw new BadRequestException('Para ofrecerle otra variedad, poné 0 en cuánto hay');
      const r = await this.reemplazos.proponerVariedad(pedidoId, { productoId: dto.productoId, pedida: dto.pedida ?? null, variedades: dto.variedades }, quien.sub ?? null);
      return { ...(r as any), propuesto: true };
    }
    // no hay y no hay otra: sale del pedido y al cliente se le avisa en el momento
    if (dto.avisar === true && hay === 0) return this.reemplazos.sacarYAvisar(pedidoId, dto.productoId, quien.sub ?? null);
    const { data, error } = await this.db.rpc('resolver_falta_armado', {
      p_pedido: pedidoId,
      p_producto: dto.productoId,
      p_hay: hay,
      p_reemplazo: null,
      p_cantidad: null,
      p_usuario: quien.sub ?? null,
    });
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return data;
  }

  /** Lo que se parece al que falta y hay en la sucursal (con su precio en este pedido). */
  async parecidos(pedidoId: string, productoId: string, faltan: number | undefined, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    if (!productoId) throw new BadRequestException('Falta decir qué producto');
    return this.reemplazos.parecidos(pedidoId, productoId, faltan);
  }

  /** «Consultar al cliente»: sale el WhatsApp del primer cambio (los demás, de a uno, con cada respuesta). */
  async consultarCambios(pedidoId: string, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    return this.reemplazos.consultar(pedidoId, quien.sub ?? null);
  }

  /** «Lo llamé y dijo que sí / que no»: lo anota quien arma, sin esperar el WhatsApp. */
  async decidirCambio(pedidoId: string, cambioId: string, acepta: boolean, quien: Usuario, elegida?: string | null) {
    // también con el pedido listo o en camino (23/11/2026, DOM-F0CF53FF6465): una
    // vez en «Listo» no se podía anotar lo que dijo el cliente y se entregó sin el cambio
    await this.pedidoDelArmado(pedidoId, quien, [...ESTADOS_ABIERTOS, 'listo', 'en_camino']);
    return this.reemplazos.decidir(cambioId, acepta, {
      usuarioId: quien.sub ?? null, pedidoId, elegida: elegida ?? null,
      texto: `Lo anotó quien arma: ${acepta ? (elegida ? `eligió ${elegida}` : 'sí') : 'no'}`,
    });
  }

  /** Se arrepintió del parecido antes de consultar. */
  async anularCambio(pedidoId: string, cambioId: string, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    return this.reemplazos.anular(pedidoId, cambioId);
  }

  /** «Me equivoqué»: saca la última carga de ese producto. */
  async sacarDelCarro(pedidoId: string, cargaId: string, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    const { error } = await this.db.from('pedidos_carro').delete().eq('id', cargaId).eq('pedido_id', pedidoId);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  /**
   * «Empezar» en el tablero de fiambrería (Leandro, 23/12/2026: «como mc donalds»): el pedido pasa a
   * «Preparando» en todas las pantallas. Si nadie de fiambrería lo había tomado, queda tomado: es lo
   * mismo que «Lo preparo» y la ventana deja de sonar. Con `volver`, vuelve a «Para hacer».
   */
  async empezar(pedidoId: string, volver: boolean, quien: Usuario) {
    await this.pedidoDelArmado(pedidoId, quien);
    const ahora = new Date().toISOString();
    const { error } = await this.db.from('pedidos').update({ armado_empezado_en: volver ? null : ahora }).eq('id', pedidoId);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!volver && rolesDe(quien as any).includes('fiambreria')) await this.fiambreriaPreparo(pedidoId, quien);
    return { ok: true, empezadoEn: volver ? null : ahora };
  }

  /** «Terminé»: queda la hora y el pedido pasa a listo. */
  async terminar(pedidoId: string, quien: Usuario) {
    const p = await this.pedidoDelArmado(pedidoId, quien);
    // con cambios sin contestar, el pedido todavía puede cambiar (20/11/2026)
    const abiertos = ((await this.reemplazos.dePedidos([pedidoId])).get(pedidoId) ?? []).filter((c: any) => ['propuesto', 'en_cola', 'preguntado'].includes(c.estado));
    if (abiertos.some((c: any) => c.estado === 'propuesto')) throw new BadRequestException('Antes de terminar, consultale al cliente los cambios (o anotá lo que te dijo)');
    if (abiertos.length) throw new BadRequestException(`Falta que el cliente conteste ${abiertos.length === 1 ? 'un cambio' : `${abiertos.length} cambios`}. Si te contestó por otro lado, anotalo en cada uno.`);
    const ahora = new Date().toISOString();
    const { error } = await this.db.from('pedidos').update({ armado_terminado_en: ahora }).eq('id', pedidoId);
    if (error) throw new BadRequestException(error.message);
    if (p.estado !== 'en_preparacion') await this.pedidos.avanzar(pedidoId, 'en_preparacion', p.asignado_a ?? quien.sub);
    await this.pedidos.avanzar(pedidoId, 'listo', quien.sub);
    return { ok: true, terminadoEn: ahora };
  }

  // ---------- 4. Devolver, deshacer y consultar (21/11/2026) ----------
  // Juan Pablo, 20/11/2026: «si tienen que devolver un pedido, si tienen que
  // deshacer algo, si le tienen que hacer una consulta a la persona que se los
  // asignó. Todo eso tiene que estar previsto desde la app».

  /**
   * «No lo puedo armar»: quien lo arma lo devuelve con el motivo. Queda sin
   * armador (vuelve a «Esperan quién lo arme») con lo que ya cargó en el carro, y
   * a quien se lo asignó le llega por WhatsApp y le aparece en el panel. La caja
   * también puede sacarle el armado a alguien («Sacárselo»): ahí no hace falta
   * motivo y al que lo armaba le llega el «YA NO LO ARMÁS» de siempre.
   */
  async devolver(pedidoId: string, motivo: string | undefined, quien: Usuario) {
    const { data, error } = await this.db.from('pedidos')
      .select('id, qr_retiro, estado, asignado_a, asignado_por').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!data) throw new BadRequestException('No existe el pedido');
    const p = data as any;
    if (!ESTADOS_ABIERTOS.includes(p.estado)) throw new BadRequestException('Ese pedido ya no se está armando');
    if (!p.asignado_a) return { ok: true, yaEstaba: true };
    const propio = p.asignado_a === quien.sub;
    if (!propio && !veTodoElArmado(quien)) throw new ForbiddenException('Ese pedido no te lo asignaron a vos');
    const texto = limpiarMensaje(motivo);
    if (propio && texto.length < MOTIVO_MINIMO) throw new BadRequestException('Contá en dos palabras por qué no lo podés armar: así la caja sabe a quién dárselo');
    const ahora = new Date().toISOString();
    const { data: filas, error: e2 } = await this.db.from('pedidos')
      .update({
        asignado_a: null, asignado_en: null, cambio_por: quien.sub ?? null, cambio_en: ahora,
        // la devolución queda a la vista de la caja hasta que se lo asigna a otro
        ...(propio ? { devuelto_por: quien.sub, devuelto_en: ahora, devuelto_motivo: texto } : { devuelto_por: null, devuelto_en: null, devuelto_motivo: null }),
      })
      .eq('id', pedidoId).eq('asignado_a', p.asignado_a).in('estado', ESTADOS_ABIERTOS).select('id');
    if (e2) throw new BadRequestException(this.faltaMigracion(e2.message));
    if (!filas?.length) throw new BadRequestException('El pedido cambió mientras tanto: actualizá la pantalla');
    const nombres = await this.nombres();
    const de = nombres.get(String(p.asignado_a)) ?? null;
    await this.db.from('pedidos_historial').insert({
      pedido_id: pedidoId, evento: 'devuelto', estado_despues: p.estado, usuario_id: quien.sub ?? null,
      detalle: { motivo: propio ? texto : null, de, por_caja: !propio },
    }).then(() => null, () => null);
    const { count } = await this.db.from('pedidos_carro').select('id', { count: 'exact', head: true }).eq('pedido_id', pedidoId);
    // a quien se lo asignó, por WhatsApp (si lo devolvió el que armaba y no es la misma persona)
    let avisado: string | null = null;
    if (propio && p.asignado_por && p.asignado_por !== quien.sub) {
      avisado = nombres.get(String(p.asignado_por)) ?? null;
      const hora = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
      await this.encolarAvisoA(pedidoId, 'armado_devuelto', {
        usuario_id: p.asignado_por, nombre: avisado,
        texto: textoDeDevuelto({ id: p.id, qr_retiro: p.qr_retiro }, { para: avisado, de, motivo: texto, enCarro: count ?? 0 }).replace(/^([^\n]+)/, `$1 · ${hora}`),
      }).catch((e) => this.log.error(`no pude encolar la devolución del pedido ${pedidoId}: ${e instanceof Error ? e.message : e}`));
    }
    return { ok: true, propio, avisado, enCarro: count ?? 0 };
  }

  /**
   * «Lo finalicé sin querer»: el pedido vuelve de Listos a En preparación y sigue
   * a nombre de quien lo armaba. Lo puede hacer el que lo armó o la caja.
   */
  async reabrir(pedidoId: string, quien: Usuario) {
    const { data, error } = await this.db.from('pedidos').select('id, estado, asignado_a').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!data) throw new BadRequestException('No existe el pedido');
    const p = data as any;
    if (p.asignado_a !== quien.sub && !veTodoElArmado(quien)) throw new ForbiddenException('Ese pedido no lo armaste vos');
    if (p.estado !== 'listo') {
      throw new BadRequestException(ESTADOS_ABIERTOS.includes(p.estado) ? 'Ese pedido ya está abierto para armar' : 'Ese pedido ya salió de la mesa: pedile a la caja que lo vuelva atrás');
    }
    return this.pedidos.deshacer(pedidoId, quien.sub);
  }

  /** El pedido y de qué lado habla esta persona (quien lo arma o la caja). */
  private async pedidoDeLaCharla(pedidoId: string, quien: Usuario): Promise<{ p: any; lado: Lado }> {
    const { data, error } = await this.db.from('pedidos')
      .select('id, qr_retiro, estado, asignado_a, asignado_por, tomado_por').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    if (!data) throw new BadRequestException('No existe el pedido');
    const lado = ladoDe(data as any, quien);
    if (!lado) throw new ForbiddenException('Ese pedido no te lo asignaron a vos');
    return { p: data as any, lado };
  }

  /**
   * SUMAR UN PRODUCTO A UN PEDIDO QUE YA ENTRÓ (25/11/2026). Leandro: «necesito que si un cliente
   * agrega algo exista la posibilidad de sumar el producto» (DOM-151CAD773262: la clienta sumó 4
   * bidones por WhatsApp con el pedido armándose). La base hace el renglón, la reserva, el total y
   * la línea del historial (sumar_producto_pedido). Si alguien lo está armando, le llega por la
   * charla del pedido (y por WhatsApp), así no lo da por terminado sin lo nuevo.
   */
  async sumarProducto(pedidoId: string, dto: { productoId?: string; cantidad?: number }, quien: Usuario) {
    const productoId = String(dto?.productoId ?? '').trim();
    const cantidad = Number(dto?.cantidad);
    if (!/^[0-9a-f-]{36}$/i.test(productoId)) throw new BadRequestException('Elegí el producto');
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 9999) throw new BadRequestException('Poné la cantidad');
    const { data, error } = await this.db.rpc('sumar_producto_pedido', { p_pedido: pedidoId, p_producto: productoId, p_cantidad: cantidad, p_usuario: quien.sub ?? null });
    if (error) throw new BadRequestException(error.message);
    const r = data as { nombre: string; cantidad: number; precio: number; totalAntes: number; total: number; asignadoA: string | null; estado: string };
    let avisado: string | null = null;
    if (r?.asignadoA && r.estado === 'en_preparacion' && r.asignadoA !== quien.sub) {
      const cant = textoDeCantidad(Number(r.cantidad));
      avisado = await this.escribir(pedidoId, `Se sumó al pedido: ${cant} × ${r.nombre}. Armalo con lo nuevo.`, quien)
        .then((x) => x.avisado ?? null)
        .catch((e) => {
          this.log.warn(`pedido ${pedidoId}: se sumó ${r.nombre} pero no pude avisarle a quien arma (${e instanceof Error ? e.message : e})`);
          return null;
        });
    }
    return { ok: true, ...r, avisado };
  }

  /**
   * EDITAR UN PEDIDO QUE YA ENTRÓ (3/12/2026). Leandro: «estos pedidos jaqui me está pidiendo poder
   * editarlo». Cantidades, sacar y sumar productos, entrega, forma de pago y notas, en una sola
   * transacción de la base (editar_pedido), con la línea del historial a nombre de quien lo editó.
   * Si alguien lo está armando, le llega cada cambio por la charla del pedido (y por WhatsApp). Si
   * ya estaba listo y paga por transferencia, el alias le llega al cliente con el total nuevo
   * (la misma regla que al resolver un faltante).
   */
  async editar(pedidoId: string, dto: EdicionPedido, quien: Usuario) {
    if (!/^[0-9a-f-]{36}$/i.test(String(pedidoId ?? ''))) throw new BadRequestException('No existe el pedido');
    const args = argumentosDeEdicion(dto);
    const { data, error } = await this.db.rpc('editar_pedido', { p_pedido: pedidoId, ...args, p_usuario: quien.sub ?? null });
    if (error) throw new BadRequestException(error.message);
    const r = data as ResultadoEdicion;
    if (!r?.cambios) return { ok: true, ...r, cambios: 0, avisado: null, aliasSalio: false };

    let avisado: string | null = null;
    const mensajes = avisoParaQuienArma(r);
    if (mensajes.length && r.asignadoA && r.asignadoA !== quien.sub && ['recibido', 'pagado', 'en_preparacion'].includes(r.estado)) {
      avisado = await this.avisarCambiosAQuienArma(pedidoId, mensajes, quien).catch((e) => {
        this.log.warn(`pedido ${pedidoId}: se editó pero no pude avisarle a quien arma (${e instanceof Error ? e.message : e})`);
        return null;
      });
    }
    // listo o en camino: si paga por transferencia y cambió el total o la forma de pago, le llega el alias con lo que quedó
    const tocaPago = (r.productos?.length ?? 0) > 0 || !!(r.despues && 'forma_pago' in r.despues);
    const aliasSalio = tocaPago && ['listo', 'en_camino'].includes(r.estado) ? await pasarAliasPendiente(this.db, pedidoId) : false;
    return { ok: true, ...r, avisado, aliasSalio };
  }

  /** Cada cambio es un mensaje de la charla del pedido; con el último sale UN WhatsApp con todos. */
  private async avisarCambiosAQuienArma(pedidoId: string, mensajes: string[], quien: Usuario): Promise<string | null> {
    const { lado } = await this.pedidoDeLaCharla(pedidoId, quien);
    if (lado !== 'caja') return null;
    const previos = mensajes.slice(0, -1).map((texto) => ({ pedido_id: pedidoId, de: quien.sub ?? null, lado, texto: limpiarMensaje(texto) }));
    if (previos.length) {
      const { error } = await this.db.from('pedidos_mensajes').insert(previos);
      if (error) throw new Error(error.message);
    }
    const r = await this.escribir(pedidoId, mensajes[mensajes.length - 1], quien);
    return r.avisado ?? null;
  }

  /** La charla del pedido entre quien arma y la caja. */
  async mensajes(pedidoId: string, quien: Usuario) {
    await this.pedidoDeLaCharla(pedidoId, quien);
    const [{ data, error }, nombres] = await Promise.all([
      this.db.from('pedidos_mensajes').select('id, de, lado, texto, creado_en, visto_en').eq('pedido_id', pedidoId).order('creado_en'),
      this.nombres(),
    ]);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return ((data ?? []) as any[]).map((m) => mensajeLegible(m, nombres));
  }

  /**
   * Escribir en la charla. Quien arma le pregunta a quien se lo asignó; la caja
   * le contesta (o le avisa algo). Queda en el pedido, le aparece al otro lado en
   * su pantalla y le llega por WhatsApp. Contestar da por visto lo anterior.
   */
  async escribir(pedidoId: string, textoCrudo: string | undefined, quien: Usuario) {
    const { p, lado } = await this.pedidoDeLaCharla(pedidoId, quien);
    if (['cancelado', 'entregado'].includes(p.estado)) throw new BadRequestException('Ese pedido ya está cerrado');
    const texto = limpiarMensaje(textoCrudo);
    if (!texto) throw new BadRequestException('Escribí el mensaje');
    if (lado === 'caja' && !p.asignado_a) throw new BadRequestException('Ese pedido no tiene quién lo arme: asignáselo a alguien primero');
    const ahora = new Date().toISOString();
    await this.db.from('pedidos_mensajes').update({ visto_en: ahora, visto_por: quien.sub ?? null })
      .eq('pedido_id', pedidoId).neq('lado', lado).is('visto_en', null);
    const { error } = await this.db.from('pedidos_mensajes').insert({ pedido_id: pedidoId, de: quien.sub ?? null, lado, texto });
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));

    // al otro lado, por WhatsApp: todo lo suyo que todavía no vio, en un solo mensaje
    const nombres = await this.nombres();
    const paraId = lado === 'armado' ? (p.asignado_por ?? p.tomado_por) : p.asignado_a;
    let avisado: string | null = null;
    if (paraId && paraId !== quien.sub) {
      avisado = nombres.get(String(paraId)) ?? null;
      const [{ data: pendientes }, { count }] = await Promise.all([
        this.db.from('pedidos_mensajes').select('texto').eq('pedido_id', pedidoId).eq('lado', lado).is('visto_en', null).order('creado_en'),
        this.db.from('pedidos_mensajes').select('id', { count: 'exact', head: true }).eq('pedido_id', pedidoId),
      ]);
      const textos = ((pendientes ?? []) as any[]).map((m) => String(m.texto));
      const armar = lado === 'armado' ? textoDeConsulta : textoDeRespuesta;
      const cuerpo = armar({ id: p.id, qr_retiro: p.qr_retiro }, { para: avisado, de: nombres.get(String(quien.sub ?? '')) ?? null, mensajes: textos.length ? textos : [texto] });
      await this.encolarAvisoA(pedidoId, lado === 'armado' ? 'consulta_armado' : 'respuesta_armado', {
        usuario_id: paraId, nombre: avisado,
        // el número de mensaje hace único el encabezado: un reintento no lo confunde con uno anterior
        texto: cuerpo.replace(/^([^\n]+)/, `$1 · mensaje ${count ?? 1}`),
      }).catch((e) => this.log.error(`no pude encolar el WhatsApp de la charla del pedido ${pedidoId}: ${e instanceof Error ? e.message : e}`));
    }
    return { ok: true, lado, avisado, mensajes: await this.mensajes(pedidoId, quien) };
  }

  /** Vio lo que le escribió el otro lado (se va el aviso de su pantalla). */
  async marcarVistos(pedidoId: string, quien: Usuario) {
    const { lado } = await this.pedidoDeLaCharla(pedidoId, quien);
    const { error } = await this.db.from('pedidos_mensajes').update({ visto_en: new Date().toISOString(), visto_por: quien.sub ?? null })
      .eq('pedido_id', pedidoId).neq('lado', lado).is('visto_en', null);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    return { ok: true };
  }

  /**
   * Lo que espera a la caja: preguntas de quien arma que nadie vio y pedidos
   * devueltos que siguen sin armador. Es lo que muestra la ventana del panel.
   */
  async consultas(quien: Usuario) {
    if (soloArma(quien)) return [];
    const { data, error } = await this.db.from('pedidos')
      .select('id, qr_retiro, estado, canal, sucursal_id, contacto_nombre, asignado_a, asignado_por, devuelto_por, devuelto_en, devuelto_motivo, cliente:clientes(nombre)')
      .in('estado', ESTADOS_ABIERTOS)
      .gte('creado_en', new Date(Date.now() - 3 * 86400_000).toISOString());
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const pedidos = (data ?? []) as any[];
    if (!pedidos.length) return [];
    const [{ data: msjs }, nombres] = await Promise.all([
      this.db.from('pedidos_mensajes').select('id, pedido_id, de, lado, texto, creado_en, visto_en').in('pedido_id', pedidos.map((p) => p.id)).order('creado_en'),
      this.nombres(),
    ]);
    const salida: any[] = [];
    for (const p of pedidos) {
      const suyos = ((msjs ?? []) as any[]).filter((m) => m.pedido_id === p.id);
      const sinVer = suyos.filter((m) => m.lado === 'armado' && !m.visto_en);
      const devuelto = p.devuelto_en && !p.asignado_a;
      if (!sinVer.length && !devuelto) continue;
      salida.push({
        pedidoId: p.id,
        codigo: p.qr_retiro ?? String(p.id).slice(0, 6).toUpperCase(),
        cliente: p.cliente?.nombre?.trim() || p.contacto_nombre?.trim() || null,
        sucursalId: p.sucursal_id ?? null,
        // quien lo arma no ve su propia pregunta en la ventana de la caja
        armaId: p.asignado_a ?? null,
        armaNombre: p.asignado_a ? nombres.get(String(p.asignado_a)) ?? null : null,
        // a quién le toca primero: quien se lo asignó
        asignadoPor: p.asignado_por ?? null,
        devuelto: devuelto ? { porId: p.devuelto_por ?? null, porNombre: p.devuelto_por ? nombres.get(String(p.devuelto_por)) ?? null : null, motivo: p.devuelto_motivo ?? null, en: p.devuelto_en } : null,
        sinVer: sinVer.length,
        mensajes: suyos.map((m) => mensajeLegible(m, nombres)),
      });
    }
    return salida;
  }

  /**
   * Un WhatsApp a UNA persona del equipo por un pedido (avisos_pedidos es uno por
   * pedido y tipo): si ya había uno de ese tipo, se rearma con el texto nuevo.
   */
  private async encolarAvisoA(pedidoId: string, tipo: TipoAviso, detalle: Record<string, unknown>) {
    const { data: previo, error } = await this.db.from('avisos_pedidos').select('id').eq('pedido_id', pedidoId).eq('tipo', tipo).maybeSingle();
    if (error) throw new Error(error.message);
    if (!previo) {
      const { error: e } = await this.db.from('avisos_pedidos').insert({ pedido_id: pedidoId, tipo, detalle });
      if (!e || (e as any).code !== '23505') { if (e) throw new Error(e.message); return; }
    }
    const { data: fila } = previo ? { data: previo } : await this.db.from('avisos_pedidos').select('id').eq('pedido_id', pedidoId).eq('tipo', tipo).maybeSingle();
    if (!fila) return;
    const ahora = new Date().toISOString();
    const { error: e } = await this.db.from('avisos_pedidos').update({
      detalle, estado: 'pendiente', pendiente_desde: ahora, proximo_intento: ahora, intentos: 0, tomado_hasta: null,
      destino: null, waha_id: null, waha_ids: [], enviado_en: null, entregado_en: null, ack: null, incierto: false,
      ultimo_error: null, motivo: null,
    }).eq('id', (fila as any).id);
    if (e) throw new Error(e.message);
  }

  /** La medición: por preparador, los últimos N días. */
  async tiempos(dias = 7) {
    const d = Math.min(Math.max(Math.round(Number(dias) || 7), 1), 90);
    const desde = new Date(Date.now() - d * 86400_000).toISOString();
    const { data, error } = await this.db
      .from('pedidos')
      .select('id, asignado_a, asignado_en, armado_terminado_en, carro:pedidos_carro(creado_en, cantidad)')
      .gte('asignado_en', desde)
      .not('asignado_a', 'is', null)
      .limit(2000);
    if (error) throw new BadRequestException(this.faltaMigracion(error.message));
    const nombres = await this.nombres();
    return tiemposPorPreparador((data ?? []) as any[]).map((t) => ({ ...t, nombre: nombres.get(t.usuarioId) ?? 'Sin nombre' }));
  }

  private async nombres(): Promise<Map<string, string>> {
    const { data } = await this.db.from('usuarios').select('id, nombre');
    return new Map(((data ?? []) as any[]).map((u) => [String(u.id), String(u.nombre ?? '')]));
  }

  private faltaMigracion(mensaje: string) {
    if (/pedidos_mensajes|devuelto_/.test(mensaje)) return 'Falta aplicar la migración de devolver y consultar (db/migracion-armado-devolver-consultar.sql)';
    return /ingresos_puerta|pedidos_carro|asignado_a|ubicacion|op_salon|fiambreria_/.test(mensaje)
      ? 'Falta aplicar la migración de op salón (db/migracion-op-salon.sql)'
      : mensaje;
  }
}

/** «4», «1,5»: la cantidad como se dice, sin ceros de más. */
export function textoDeCantidad(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 3 });
}
