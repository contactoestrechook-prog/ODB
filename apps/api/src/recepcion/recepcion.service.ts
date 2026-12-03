import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { normalizarTexto } from '../comun/busqueda';
import { ListasService } from '../listas/listas.service';
import { mismoNumero } from '../compras/numero-comprobante';
import { textoDelPago } from '../compras/remito-pago';
import {
  cruzar, facturasQueVolvieronASumar, parecidaReciente, proponer, pruebaDeCruce, renglonesDelPapel, sinReclamar, textoDelReclamo,
  type Comprobante, type LadoComprobante, type LadoRecibido, type RecepcionParaCruzar,
} from './recepcion';

type Quien = { sub?: string; rol?: string | null; roles?: string[] };

/** Los que reciben solo en SU sucursal (la misma regla que Salón). */
const DE_SU_SUCURSAL = ['op_salon', 'fiambreria'];
/** Más que esto es casi seguro un código de barras que cayó en la cantidad. */
export const CANTIDAD_MAXIMA = 99_999;
const FORMAS = ['foto', 'escaneo', 'mano'] as const;

export type GuardarRecepcion = {
  id?: string;
  clave?: string;
  proveedorId?: string;
  sucursalId?: string;
  numero?: string;
  notas?: string;
  forma?: (typeof FORMAS)[number];
  lecturaId?: string;
  /** una persona dijo que es otra parte de la entrega (o que no es la misma que la parecida) */
  otraEntrega?: boolean;
  items?: { sku: string; cantidad: number; papel?: number | null; vencimiento?: string | null }[];
  /** lo que no está en el sistema: leído del papel, con un código desconocido o escrito a mano */
  sinProducto?: { descripcion: string; codigo?: string | null; cantidad: number; papel?: number | null; unidad?: 'u.' | 'kg'; delPapel?: boolean }[];
};

const SELECT_RECEPCION = `id, numero, numero_remito, notas, estado, forma, lectura_id, otra_entrega, creado_en, creado_por, modificado_en, modificado_por,
  confirmado_en, confirmado_por, numero_factura, motivo_rechazo, proveedor_id, sucursal_id, factura_id, remito_id, cruce, revisado_por, revisado_en, revisado_nota,
  proveedor:proveedores(id, nombre:razon_social), sucursal:sucursales(id, nombre), lectura:lecturas_comprobante(archivo:resultado->>archivoUrl),
  items:ingresos_puerta_items(producto_id, cantidad, cantidad_papel, vencimiento, producto:productos(sku, nombre, vendido_por_peso)),
  sin_producto:ingresos_puerta_sin_producto(id, descripcion, codigo, cantidad, cantidad_papel, unidad, del_papel, resuelto_en)`;

/**
 * RECIBIR MERCADERÍA Y CONCILIARLA (1/12/2026). Recibir anota qué llegó y NO mueve stock: lo
 * suma la carga de la factura en Compras. Acá se cruzan los dos lados. Ver recepcion.ts y
 * db/migracion-recepcion-conciliacion.sql.
 */
@Injectable()
export class RecepcionService {
  private readonly log = new Logger(RecepcionService.name);

  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly listas: ListasService,
  ) {}

  // ---------- recibir ----------

  /** La foto del remito o de la factura: se lee en segundo plano, como en Compras. */
  foto(archivo: { buffer: Buffer; mimetype: string; originalname?: string }, quien: Quien) {
    if (!quien.sub) throw new BadRequestException('No sé quién sos: volvé a entrar al sistema');
    return this.listas.encolarComprobanteFoto(archivo, undefined, quien.sub);
  }

  /** Lo que se leyó, SIN precios ni costos: quien recibe no los necesita. */
  async leida(id: string, quien: Quien) {
    const { data } = await this.db.from('lecturas_comprobante').select('usuario_id').eq('id', id).maybeSingle();
    if (!data) throw new BadRequestException('Esa foto no existe');
    if (DE_SU_SUCURSAL.includes(String(quien.rol)) && (data as any).usuario_id !== quien.sub) {
      throw new ForbiddenException('Esa foto es de otra persona');
    }
    const l: any = await this.listas.estadoLecturaComprobante(id);
    if (l.estado !== 'listo') return { estado: l.estado, message: l.message ?? null };
    return {
      estado: 'listo',
      lecturaId: id,
      proveedor: l.proveedor?.match?.id ? { id: l.proveedor.match.id, nombre: l.proveedor.match.razon_social } : null,
      proveedorLeido: l.proveedor?.detectado?.nombre ?? null,
      numero: l.comprobante?.numero ?? null,
      renglones: renglonesDelPapel(l),
    };
  }

  /** Código de barras o código interno → producto. Uno dado de baja no sirve para recibir. */
  async codigo(codigo: string) {
    const limpio = String(codigo ?? '').trim();
    if (!limpio) throw new BadRequestException('Código vacío');
    // lo que se vende por peso se lleva en kilos: la pantalla pregunta cuántos kilos llegaron
    const como = (p: any) => (p.activo === false ? { encontrado: false, deBaja: p.nombre }
      : { encontrado: true, sku: p.sku, nombre: p.nombre, porKilo: p.vendido_por_peso === true });
    for (const c of [...new Set([limpio, limpio.toUpperCase()])]) {
      const { data } = await this.db.from('codigos_barras').select('producto:productos(sku, nombre, activo, vendido_por_peso)').eq('codigo', c).maybeSingle();
      const p = (data as any)?.producto;
      if (p) return como(p);
    }
    const { data: porSku } = await this.db.from('productos').select('sku, nombre, activo, vendido_por_peso').eq('sku', limpio).maybeSingle();
    return porSku ? como(porSku) : { encontrado: false };
  }

  /** Nueva, o seguir cargando una que todavía espera su comprobante. */
  async guardar(dto: GuardarRecepcion, quien: Quien) {
    if (!quien.sub) throw new BadRequestException('No sé quién sos: volvé a entrar al sistema');
    if (!dto.proveedorId) throw new BadRequestException('Elegí el proveedor');
    const numero = String(dto.numero ?? '').trim().slice(0, 60);
    if (!numero) throw new BadRequestException('Falta el número del remito o de la factura');
    const items = dto.items ?? [];
    const sinProducto = dto.sinProducto ?? [];
    if (!items.length && !sinProducto.length) throw new BadRequestException('No cargaste ningún producto');
    if (items.length + sinProducto.length > 600) throw new BadRequestException('Son demasiados renglones: cargala en dos partes');

    const revisar = (n: unknown, cual: string) => {
      const c = Number(n);
      if (n === null || n === undefined || n === '' || !Number.isFinite(c) || c < 0) throw new BadRequestException(`Falta la cantidad de ${cual}`);
      if (c > CANTIDAD_MAXIMA) throw new BadRequestException(`La cantidad de ${cual} no puede ser ${c}: parece un código de barras`);
      return c;
    };
    const papel = (n: unknown) => (n != null && n !== '' && Number.isFinite(Number(n)) ? Number(n) : null);

    const skus = [...new Set(items.map((i) => String(i.sku ?? '').trim()))];
    const productos = new Map<string, { id: string; nombre: string }>();
    for (let k = 0; k < skus.length; k += 100) {
      const { data, error } = await this.db.from('productos').select('id, sku, nombre').in('sku', skus.slice(k, k + 100));
      if (error) throw new BadRequestException(error.message);
      for (const p of (data ?? []) as any[]) productos.set(p.sku, p);
    }
    const filas = items.map((i) => {
      const p = productos.get(String(i.sku ?? '').trim());
      if (!p) throw new BadRequestException(`No encuentro el producto ${i.sku}`);
      return { producto_id: p.id, cantidad: revisar(i.cantidad, p.nombre), cantidad_papel: papel(i.papel), vencimiento: i.vencimiento || null };
    });
    const sueltos = sinProducto.map((s) => {
      const descripcion = String(s.descripcion ?? '').trim().slice(0, 200) || (s.codigo ? `Código ${s.codigo}` : 'Producto sin nombre');
      return {
        descripcion, codigo: String(s.codigo ?? '').trim().slice(0, 40) || null, cantidad: revisar(s.cantidad, descripcion), cantidad_papel: papel(s.papel),
        unidad: s.unidad === 'kg' ? 'kg' : 'u.', del_papel: s.delPapel === true,
      };
    });
    if (![...filas, ...sueltos].some((f) => f.cantidad > 0)) throw new BadRequestException('Todas las cantidades están en 0: si no llegó nada, no hay qué guardar');

    const propia = await this.sucursalPropia(quien);
    const sucursalId = propia ?? (dto.sucursalId || (await this.sucursalDe(quien.sub)));
    if (!sucursalId) throw new BadRequestException('Elegí la sucursal');
    if (dto.id) await this.puedeTocar(dto.id, quien);

    // con otro número también puede ser la misma entrega: si comparte la mitad de los
    // productos con una de estos días, se pregunta (nunca se decide solo). Lo que no está en el
    // sistema cuenta por su código o su nombre: una cargada toda a mano también se puede repetir
    if (!dto.id && !dto.otraEntrega) {
      const suelto = (s: any) => ({ productoId: `sin producto:${s.codigo || normalizarTexto(s.descripcion).replace(/\s+/g, ' ').trim()}`, cantidad: Number(s.cantidad) });
      const { data } = await this.db.from('ingresos_puerta')
        .select('id, numero, numero_remito, clave, estado, creado_en, creado_por, sucursal_id, items:ingresos_puerta_items(producto_id, cantidad), sin_producto:ingresos_puerta_sin_producto(descripcion, codigo, cantidad, resuelto_en)')
        .eq('proveedor_id', dto.proveedorId).in('estado', ['espera_factura', 'ingresado'])
        .gte('creado_en', new Date(Date.now() - 48 * 3600_000).toISOString())
        .limit(50);
      // el mismo envío que se repite (mala señal) no es «otra parecida»: lo resuelve la base
      const recientes = ((data ?? []) as any[]).filter((r) => !dto.clave || r.clave !== dto.clave).map((r) => ({
        ...r, sucursalId: r.sucursal_id, creadoEn: r.creado_en,
        contenido: [
          ...((r.items ?? []) as any[]).map((i) => ({ productoId: i.producto_id, cantidad: Number(i.cantidad) })),
          ...((r.sin_producto ?? []) as any[]).filter((s) => !s.resuelto_en).map(suelto),
        ],
      }));
      // la del mismo número la frena la base, con su propio aviso
      const otra = parecidaReciente(
        { sucursalId, contenido: [...filas.map((f) => ({ productoId: f.producto_id, cantidad: f.cantidad })), ...sueltos.map(suelto)] },
        recientes.filter((r) => !mismoNumero(r.numero_remito, numero)),
      );
      if (otra) {
        throw new ConflictException({
          statusCode: 409, codigo: 'PARECIDA',
          message: 'Hace poco se cargó una entrega muy parecida de este proveedor. ¿Es la misma?',
          previa: await this.previa(otra),
        });
      }
    }

    const { data, error } = await this.db.rpc('guardar_recepcion', {
      p_datos: {
        id: dto.id ?? null, clave: dto.clave ?? null, proveedor_id: dto.proveedorId, sucursal_id: sucursalId, numero,
        notas: String(dto.notas ?? '').trim().slice(0, 300) || null,
        forma: FORMAS.includes(dto.forma as any) ? dto.forma : null, lectura_id: dto.lecturaId ?? null,
        otra_entrega: !!dto.otraEntrega, usuario_id: quien.sub, items: filas, sin_producto: sueltos,
      },
    });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    const r = data as any;
    if (r?.repetida) {
      throw new ConflictException({
        statusCode: 409, codigo: 'REPETIDA',
        message: `El número ${numero} de este proveedor ya está cargado.`,
        previa: await this.previa(r.repetida),
      });
    }
    // si administración ya había cargado la factura, queda cruzada en el momento
    const cruzada = await this.cruzarAlRecibir(r.id, quien.sub).catch((e) => {
      this.log.error(`no pude cruzar la recepción ${r.id}: ${e?.message ?? e}`);
      return false;
    });
    return { ok: true, id: r.id as string, numero: r.numero as number, cruzada };
  }

  private async previa(p: any) {
    const { data: u } = p.creado_por
      ? await this.db.from('usuarios').select('nombre').eq('id', p.creado_por).maybeSingle()
      : { data: null };
    return {
      id: p.id, numero: p.numero, estado: p.estado, creadoEn: p.creado_en ?? p.creadoEn,
      creadoPor: (u as any)?.nombre ?? null,
      productos: Number(p.productos ?? p.contenido?.length ?? 0),
      // si todavía espera la factura se puede seguir cargando esa misma
      sePuedeSeguir: p.estado === 'espera_factura',
    };
  }

  /** Lo recibido: cada uno lo de su sucursal. */
  async lista(quien: Quien, dias = 30) {
    const propia = await this.sucursalPropia(quien);
    let q = this.db.from('ingresos_puerta').select(SELECT_RECEPCION)
      .gte('creado_en', new Date(Date.now() - Math.min(Math.max(Number(dias) || 30, 1), 120) * 86400_000).toISOString())
      .order('creado_en', { ascending: false }).limit(100);
    if (propia) q = q.eq('sucursal_id', propia);
    const [{ data, error }, nombres] = await Promise.all([q, this.nombres()]);
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return ((data ?? []) as any[]).map((r) => this.paraPantalla(r, nombres));
  }

  async una(id: string, quien: Quien) {
    await this.puedeTocar(id, quien);
    const [{ data, error }, nombres] = await Promise.all([
      this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('id', id).maybeSingle(), this.nombres(),
    ]);
    if (error || !data) throw new BadRequestException(error ? this.enCastellano(error.message) : 'Esa recepción no existe');
    return this.paraPantalla(data, nombres);
  }

  /** Deshacer: deja de contar. No hay stock que devolver, porque recibir no lo sumó. */
  async anular(id: string, motivo: string, quien: Quien) {
    await this.puedeTocar(id, quien);
    const m = String(motivo ?? '').trim().slice(0, 300);
    if (!m) throw new BadRequestException('Contá por qué se deshace');
    const { data, error } = await this.db.from('ingresos_puerta')
      .update({ estado: 'anulado', motivo_rechazo: m, modificado_por: quien.sub ?? null, modificado_en: new Date().toISOString() })
      .eq('id', id).eq('estado', 'espera_factura').select('id, numero');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    if (!data?.length) throw new BadRequestException('Esa recepción ya está cerrada con su comprobante: primero hay que deshacer el cruce en Conciliaciones');
    await this.auditar(quien.sub, 'recepcion_anulada', id, { motivo: m });
    return { ok: true };
  }

  /** Volver a poner una que se deshizo, si nadie cargó otra igual mientras tanto. */
  async recuperar(id: string, quien: Quien) {
    await this.puedeTocar(id, quien);
    const { data: r } = await this.db.from('ingresos_puerta').select('id, estado, proveedor_id, numero_remito, otra_entrega').eq('id', id).maybeSingle();
    if ((r as any)?.estado !== 'anulado') throw new BadRequestException('Esa recepción no está deshecha');
    if (!(r as any).otra_entrega) {
      const { data: otras } = await this.db.from('ingresos_puerta').select('numero, numero_remito')
        .eq('proveedor_id', (r as any).proveedor_id).in('estado', ['espera_factura', 'ingresado']).order('creado_en', { ascending: false }).limit(500);
      const igual = ((otras ?? []) as any[]).find((o) => mismoNumero(o.numero_remito, (r as any).numero_remito));
      if (igual) throw new BadRequestException(`Ese número ya está cargado en la recepción #${igual.numero}`);
    }
    const { data, error } = await this.db.from('ingresos_puerta')
      .update({ estado: 'espera_factura', motivo_rechazo: null, modificado_por: quien.sub ?? null, modificado_en: new Date().toISOString() })
      .eq('id', id).eq('estado', 'anulado').select('id');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    if (!data?.length) throw new BadRequestException('Esa recepción ya cambió: actualizá la pantalla');
    await this.auditar(quien.sub, 'recepcion_recuperada', id, {});
    return { ok: true };
  }

  // ---------- cruzar solo ----------

  /**
   * Al cargar una factura, sus recepciones pasan de prebodega a bodega. Un remito con precios no
   * alcanza (Leandro, 1/12/2026: «pasa a bodega cuando administracion aprueba factura»).
   * Con prueba (mismo número o misma foto) va solo; `elegidas` son las que marcó una persona.
   * Nunca frena la carga: la mercadería ya entró. Lo que no se cruza queda en Conciliaciones.
   */
  async cruzarAlCargar(dto: {
    facturaId?: string | null; proveedorId: string; sucursalId?: string | null;
    numeros: (string | null | undefined)[]; archivoUrl?: string | null; elegidas?: string[]; usuarioId?: string | null;
  }): Promise<{ cerradas: number; aviso?: string }> {
    try {
      if (!dto.facturaId) return { cerradas: 0 };
      const { data, error } = await this.db.from('ingresos_puerta').select(SELECT_RECEPCION)
        .eq('proveedor_id', dto.proveedorId).eq('estado', 'espera_factura').limit(200);
      if (error) throw new Error(error.message);
      const abiertas = ((data ?? []) as any[]).map((r) => this.paraCruzar(r));
      const comprobante: Comprobante = {
        id: dto.facturaId, proveedorId: dto.proveedorId,
        sucursalId: dto.sucursalId ?? null, numeros: dto.numeros.map((n) => String(n ?? '').trim()).filter(Boolean),
        archivoUrl: dto.archivoUrl ?? null, creadoEn: new Date().toISOString(), contenido: [],
      };
      const elegidas = new Set((dto.elegidas ?? []).map(String));
      const porPrueba = new Map<'numero' | 'foto' | 'persona', string[]>();
      for (const r of abiertas) {
        const prueba = pruebaDeCruce(r, comprobante) ?? (elegidas.has(r.id) ? 'persona' as const : null);
        if (prueba) porPrueba.set(prueba, [...(porPrueba.get(prueba) ?? []), r.id]);
      }
      let cerradas = 0;
      for (const [prueba, ids] of porPrueba) cerradas += await this.cerrarEnLaBase(ids, dto.facturaId, prueba, dto.usuarioId ?? null);
      return { cerradas };
    } catch (e: any) {
      this.log.error(`la carga quedó, pero no pude cruzar lo recibido: ${e?.message ?? e}`);
      return { cerradas: 0, aviso: 'La carga quedó registrada. No se pudo cruzar sola con lo que se recibió: confirmalo en Conciliaciones.' };
    }
  }

  /** Al recibir: si el comprobante ya estaba cargado, se cruza en el momento. Sólo con prueba. */
  private async cruzarAlRecibir(id: string, usuarioId?: string): Promise<boolean> {
    const { data } = await this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('id', id).maybeSingle();
    if (!data || (data as any).estado !== 'espera_factura') return false;
    const r = this.paraCruzar(data);
    const desde = new Date(Date.now() - 120 * 86400_000).toISOString();
    const probados = (await this.comprobantes([r.proveedorId], desde))
      .map((c) => ({ c, prueba: pruebaDeCruce(r, c) })).filter((x) => x.prueba);
    // dos facturas con prueba: lo mira una persona
    if (probados.length !== 1) return false;
    const { c, prueba } = probados[0];
    return (await this.cerrarEnLaBase([id], c.id, prueba!, usuarioId ?? null)) === 1;
  }

  private async cerrarEnLaBase(ids: string[], facturaId: string, cruce: string, usuarioId: string | null): Promise<number> {
    const { data, error } = await this.db.rpc('cerrar_recepciones', { p_ids: ids, p_factura: facturaId, p_cruce: cruce, p_usuario: usuarioId });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return Number((data as any)?.cerradas ?? 0);
  }

  // ---------- conciliaciones ----------

  /** Lo que administración tiene que mirar: cada tarjeta es una entrega y su comprobante. */
  async tablero() {
    const ahora = Date.now();
    const hace = (dias: number) => new Date(ahora - dias * 86400_000).toISOString();
    const [abiertas, cerradas, remitos, sueltas, nombres] = await Promise.all([
      this.paginas<any>((d, h) => this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('estado', 'espera_factura').order('creado_en', { ascending: false }).order('id').range(d, h)),
      this.paginas<any>((d, h) => this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('estado', 'ingresado').not('cruce', 'is', null)
        .or(`confirmado_en.gte.${hace(45)},revisado_en.is.null`).order('creado_en', { ascending: false }).order('id').range(d, h), 2),
      // lo que entró al stock sin recepción y espera (o no) su factura
      this.paginas<any>((d, h) => this.db.from('remitos')
        .select('id, numero, estado, creado_en, oc_id, proveedor_id, sucursal_id, confirmado_por, pago_forma, pago_monto, pago_medio, pago_nota, archivo_url, pago_caja:caja_movimientos!remitos_pago_caja_movimiento_id_fkey(sesion:sesiones_caja(caja:cajas(nombre))), proveedor:proveedores(id, nombre:razon_social), sucursal:sucursales(id, nombre), oc:ordenes_compra(numero, total)')
        .in('estado', ['pendiente_conciliar', 'sin_factura']).order('creado_en', { ascending: false }).order('id').range(d, h)),
      this.facturasSinMercaderia(),
      this.nombres(),
    ]);

    const proveedores = [...new Set([...abiertas, ...cerradas, ...remitos, ...sueltas].map((x) => x.proveedor_id).filter(Boolean))] as string[];
    const [conFactura, comprobantes, remitosDeCerradas] = await Promise.all([
      this.proveedoresConFactura(proveedores),
      this.comprobantes([...new Set([...abiertas, ...cerradas, ...remitos].map((r) => r.proveedor_id).filter(Boolean))] as string[], hace(150)),
      this.lineasDeRemitos(remitos.map((r) => r.oc_id).filter(Boolean)),
    ]);
    const porId = new Map(comprobantes.map((c) => [c.id, c]));
    const usados = new Set(cerradas.map((r) => r.factura_id));
    const tarjetas: any[] = [];

    // 1. Lo recibido que todavía no tiene comprobante
    for (const r of abiertas) {
      const p = this.paraPantalla(r, nombres);
      const libres = comprobantes.filter((c) => !usados.has(c.id));
      const propuestas = proponer(this.paraCruzar(r), libres).map((x) => ({
        ...this.resumenComprobante(x.comprobante), parecido: Math.round(x.parecido * 100),
        coincide: x.cruce.coincide && !p.sinResolver.length, conDiferencia: x.cruce.conDiferencia, productos: x.cruce.renglones.length,
      }));
      tarjetas.push({
        id: `recepcion:${r.id}`, clase: 'recepcion', estado: propuestas.length || p.sinResolver.length ? 'revisar' : 'espera',
        proveedor: p.proveedor, sucursal: p.sucursal, fecha: r.creado_en,
        recepciones: [p], comprobante: null, cruce: null, propuestas, alertas: [],
      });
    }

    // 2. Lo ya cruzado: una tarjeta por comprobante, con todas sus entregas
    const grupos = new Map<string, any[]>();
    for (const r of cerradas.filter((x) => x.factura_id)) {
      const clave = r.factura_id as string;
      grupos.set(clave, [...(grupos.get(clave) ?? []), r]);
    }
    const faltan = [...grupos.keys()].filter((k) => !porId.has(k));
    for (const c of await this.comprobantesPorId(faltan)) porId.set(c.id, c);
    for (const [clave, filas] of grupos) {
      const c = porId.get(clave);
      const ps = filas.map((r) => this.paraPantalla(r, nombres));
      const sinResolver = ps.flatMap((p) => p.sinResolver).length;
      const cruce = c ? sinReclamar(cruzar(filas.flatMap((r) => this.paraCruzar(r).contenido), c.contenido), sinResolver) : null;
      const revisada = filas.every((r) => r.revisado_en);
      const ok = !!cruce?.coincide && !sinResolver;
      tarjetas.push({
        id: `cruce:factura:${clave}`, clase: 'cruce', estado: ok || revisada ? 'lista' : 'revisar',
        proveedor: ps[0].proveedor, sucursal: ps[0].sucursal, fecha: filas[0].confirmado_en ?? filas[0].creado_en,
        recepciones: ps, comprobante: c ? { ...this.resumenComprobante(c), numero: filas[0].numero_factura ?? c.numeros[0] ?? null } : { tipo: 'factura', id: clave, numero: filas[0].numero_factura },
        cruce, propuestas: [], alertas: [],
        comoSeCruzo: filas.some((r) => r.cruce === 'persona') ? 'persona' : filas[0].cruce,
        revisada: revisada ? { quien: nombres.get(filas[0].revisado_por) ?? null, en: filas[0].revisado_en, nota: filas[0].revisado_nota ?? null } : null,
        reclamo: c && cruce && !sinResolver ? textoDelReclamo(ps[0].proveedor?.nombre ?? 'el proveedor', filas[0].numero_factura ?? '', cruce) : '',
      });
    }

    // 3. Remitos que ya sumaron al stock sin pasar por una recepción
    // Uno que YA tiene su factura no la espera, aunque haya quedado sin cruzar (la orden 290, vista
    // el 1/12/2026 con los datos reales): pedirla otra vez llevaría a sumar dos veces.
    // (una recepción cerrada con un remito SIN factura —Sumar mercadería por remito— no lo resuelve: sigue en «Sin factura»)
    const resueltos = new Set([...cerradas.filter((r) => r.factura_id).map((r) => r.remito_id), ...comprobantes.map((c) => c.remitoId)].filter(Boolean));
    for (const r of remitos.filter((x) => !resueltos.has(x.id))) {
      const lineas = remitosDeCerradas.get(r.oc_id) ?? [];
      const sinPrecio = lineas.length > 0 && lineas.every((l) => !(Number(l.precio) > 0));
      const gemelos = remitos.filter((o) => o.id !== r.id && o.proveedor_id === r.proveedor_id && mismoNumero(o.numero, r.numero));
      const nuncaFactura = !sinPrecio && !conFactura.has(r.proveedor_id);
      // la mercadería de este ingreso ya sumó; si una factura trae lo mismo, puede haber sumado otra vez
      const otraVez = facturasQueVolvieronASumar({ proveedorId: r.proveedor_id, sucursalId: r.sucursal_id, creadoEn: r.creado_en, contenido: lineas }, comprobantes);
      tarjetas.push({
        id: `remito:${r.id}`, clase: 'remito',
        estado: gemelos.length || otraVez.length ? 'revisar' : r.estado === 'sin_factura' || nuncaFactura ? 'sin_factura' : 'espera',
        proveedor: r.proveedor, sucursal: r.sucursal, fecha: r.creado_en,
        remito: {
          id: r.id, numero: r.numero ?? null, orden: r.oc?.numero ?? null, total: Number(r.oc?.total ?? 0), quien: nombres.get(r.confirmado_por) ?? null,
          sinPrecio, marcadoSinFactura: r.estado === 'sin_factura', nuncaFactura,
          // cargado con «Sumar mercadería por remito» (3/12/2026): ya dice cómo se pagó
          porRemito: !!r.pago_forma, tieneFoto: !!r.archivo_url,
          pago: r.pago_forma ? { forma: r.pago_forma, monto: Number(r.pago_monto) || 0, texto: textoDelPago({ forma: r.pago_forma, medio: r.pago_medio, nota: r.pago_nota, caja: r.pago_caja?.sesion?.caja?.nombre ?? null }) } : null,
          items: lineas.map((l) => ({ sku: l.sku ?? null, nombre: l.nombre ?? 'Producto', cantidad: l.cantidad })),
        },
        recepciones: [], comprobante: null, cruce: null, propuestas: [],
        alertas: [...otraVez.map((c) => ({
          tipo: 'factura',
          texto: `La factura ${c.numeros[0] ?? 'sin número'} también sumó todo esto al stock, con las mismas cantidades. Si es la misma mercadería, este ingreso está de más.`,
          repetidos: lineas.map((l) => ({ nombre: l.nombre ?? 'Producto', cantidad: l.cantidad })), con: [],
        })), ...(gemelos.length ? [{
          tipo: 'repetido',
          texto: `El número ${r.numero} de este proveedor está cargado ${gemelos.length + 1} veces. Si es la misma entrega, lo que se repite sumó de más al stock. Fijate antes de corregirlo: también puede ser otra parte que llegó después.`,
          // los productos que están en los dos: son los que sumaron de más
          repetidos: lineas.filter((l) => gemelos.some((g) => (remitosDeCerradas.get(g.oc_id) ?? []).some((x) => x.productoId === l.productoId)))
            .map((l) => ({ nombre: l.nombre ?? 'Producto', cantidad: l.cantidad })),
          con: gemelos.map((g) => ({ orden: g.oc?.numero ?? null, creadoEn: g.creado_en, productos: (remitosDeCerradas.get(g.oc_id) ?? []).length })),
        }] : [])],
      });
    }

    // 4. Facturas cargadas sin mercadería: se cruzan con un remito que ya entró
    for (const f of sueltas) {
      tarjetas.push({
        id: `factura:${f.id}`, clase: 'factura', estado: 'revisar', proveedor: f.proveedor, sucursal: null, fecha: f.creado_en,
        recepciones: [], comprobante: { tipo: 'factura', id: f.id, numero: f.numero, letra: f.letra, creadoEn: f.creado_en, monto: Number(f.monto), esperaNc: !!f.espera_nc, estadoPago: f.estado },
        cruce: null, propuestas: [], alertas: [],
        // los remitos de ese proveedor que esperan factura
        remitosPosibles: remitos.filter((r) => r.proveedor_id === f.proveedor_id).map((r) => ({ id: r.id, numero: r.numero ?? null, creadoEn: r.creado_en, orden: r.oc?.numero ?? null })),
      });
    }

    const orden: Record<string, number> = { revisar: 0, espera: 1, lista: 2, sin_factura: 3 };
    tarjetas.sort((a, b) => orden[a.estado] - orden[b.estado] || String(b.fecha).localeCompare(String(a.fecha)));
    const contar = (e: string) => tarjetas.filter((t) => t.estado === e).length;
    const listas = tarjetas.filter((t) => t.clase === 'cruce' && t.estado === 'lista');
    return {
      tarjetas,
      resumen: {
        revisar: contar('revisar'), espera: contar('espera'), lista: contar('lista'), sinFactura: contar('sin_factura'),
        solas: listas.filter((t) => t.comoSeCruzo !== 'persona' && !t.revisada).length,
        aReclamar: Math.round(tarjetas.filter((t) => t.clase === 'cruce' && t.estado === 'revisar').reduce((s, t) => s + (t.cruce?.aReclamar ?? 0), 0) * 100) / 100,
      },
    };
  }

  /** Las facturas de un proveedor con mercadería, para elegir una a mano. */
  async comprobantesDe(proveedorId: string) {
    if (!proveedorId) return [];
    const lista = await this.comprobantes([proveedorId], new Date(Date.now() - 180 * 86400_000).toISOString());
    return lista.sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)).slice(0, 80).map((c) => this.resumenComprobante(c));
  }

  /** Cómo quedaría, antes de confirmar. Varias entregas contra un comprobante se suman. */
  async verCruce(recepcionIds: string[], id: string) {
    if (!recepcionIds?.length) throw new BadRequestException('Elegí al menos una recepción');
    const [{ data, error }, [c]] = await Promise.all([
      this.db.from('ingresos_puerta').select(SELECT_RECEPCION).in('id', recepcionIds.slice(0, 30)),
      this.comprobantesPorId([id]),
    ]);
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    if (!c) throw new BadRequestException('Esa factura no existe, o con ella no entró mercadería');
    const filas = (data ?? []) as any[];
    if (filas.some((r) => r.proveedor_id !== c.proveedorId)) throw new BadRequestException('Las recepciones y la factura son de proveedores distintos');
    const sinResolver = this.cuantosSinResolver(filas);
    return {
      comprobante: this.resumenComprobante(c),
      cruce: sinReclamar(cruzar(filas.flatMap((r) => this.paraCruzar(r).contenido), c.contenido), sinResolver),
      sinResolver,
    };
  }

  /** Una persona dice de qué factura son (una o varias entregas juntas). */
  async cerrar(recepcionIds: string[], facturaId: string | undefined, quien: Quien) {
    if (!facturaId) throw new BadRequestException('Elegí la factura');
    const cerradas = await this.cerrarEnLaBase([...new Set((recepcionIds ?? []).map(String))], facturaId, 'persona', quien.sub ?? null);
    return { ok: true, cerradas };
  }

  async deshacer(id: string, quien: Quien) {
    const { error } = await this.db.rpc('deshacer_cruce_recepcion', { p_id: id, p_usuario: quien.sub ?? null });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return { ok: true };
  }

  /** Una entrega con dos facturas: esos productos pasan a otra recepción, que espera la segunda. */
  async separar(id: string, skus: string[], quien: Quien) {
    const lista = [...new Set((skus ?? []).map(String))].slice(0, 200);
    if (!lista.length) throw new BadRequestException('Elegí qué productos son de la otra factura');
    const productos = await this.enLotes<any>(lista, (lote) => this.db.from('productos').select('id, sku').in('sku', lote));
    const { data, error } = await this.db.rpc('separar_recepcion', { p_id: id, p_productos: productos.map((p) => p.id), p_usuario: quien.sub ?? null });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return { ok: true, numero: (data as any)?.numero as number };
  }

  /** «Ya lo vi»: con diferencias, queda quién lo revisó y qué se hizo. */
  async revisar(ids: string[], nota: string, quien: Quien) {
    const lista = [...new Set((ids ?? []).map(String))].slice(0, 200);
    if (!lista.length) throw new BadRequestException('Elegí al menos una');
    const texto = String(nota ?? '').trim().slice(0, 300);
    if (!texto) throw new BadRequestException('Contá qué se hizo con la diferencia');
    const { data, error } = await this.db.from('ingresos_puerta')
      .update({ revisado_por: quien.sub ?? null, revisado_en: new Date().toISOString(), revisado_nota: texto })
      .in('id', lista).eq('estado', 'ingresado').select('id');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    await Promise.all(((data ?? []) as any[]).map((r) => this.auditar(quien.sub, 'recepcion_revisada', r.id, { nota: texto })));
    return { ok: true, revisadas: data?.length ?? 0 };
  }

  async volverARevisar(ids: string[], quien: Quien) {
    const { data, error } = await this.db.from('ingresos_puerta')
      .update({ revisado_por: null, revisado_en: null, revisado_nota: null })
      .in('id', (ids ?? []).map(String).slice(0, 200)).eq('estado', 'ingresado').select('id');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    await Promise.all(((data ?? []) as any[]).map((r) => this.auditar(quien.sub, 'recepcion_vuelve_a_revisar', r.id, {})));
    return { ok: true };
  }

  /** La factura no se paga hasta que llegue la nota de crédito (regla del 4/11/2026). */
  async esperarNotaDeCredito(facturaId: string, quien: Quien) {
    const [c] = await this.comprobantesPorId([facturaId]);
    if (!c) throw new BadRequestException('Esa factura no existe, o con ella no entró mercadería');
    const { data: recs } = await this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('factura_id', facturaId).eq('estado', 'ingresado');
    if (this.cuantosSinResolver((recs ?? []) as any[])) {
      throw new BadRequestException('Primero hay que decir qué productos son los que no se reconocieron: pueden ser los que parecen faltar');
    }
    const cruce = cruzar(((recs ?? []) as any[]).flatMap((r) => this.paraCruzar(r).contenido), c.contenido);
    const faltan = cruce.renglones.filter((r) => r.diferencia < 0);
    if (!faltan.length) throw new BadRequestException('En esta factura no falta nada: no hay qué reclamar');
    const motivo = `Faltó en la entrega: ${faltan.map((r) => `${r.nombre} (${(-r.diferencia).toLocaleString('es-AR')})`).join(', ')}`.slice(0, 500);
    const { data, error } = await this.db.from('facturas_proveedor')
      .update({ espera_nc: true, espera_nc_motivo: motivo })
      .eq('id', facturaId).eq('tipo', 'factura').eq('estado', 'pendiente').eq('espera_nc', false).select('id');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    if (!data?.length) throw new BadRequestException('Esa factura ya espera una nota de crédito, o ya está en una orden de pago o pagada');
    await this.auditar(quien.sub, 'factura_espera_nc', facturaId, { motivo }, 'facturas_proveedor');
    return { ok: true, motivo };
  }

  /** «No va a venir factura» (y volver a esperarla). Si un día llega, igual se cruza. */
  async marcarSinFactura(remitoIds: string[], sinFactura: boolean, quien: Quien) {
    const ids = [...new Set((remitoIds ?? []).map(String))].slice(0, 200);
    if (!ids.length) throw new BadRequestException('Elegí al menos un remito');
    const { data, error } = await this.db.from('remitos')
      .update({ estado: sinFactura ? 'sin_factura' : 'pendiente_conciliar' })
      .in('id', ids).eq('estado', sinFactura ? 'pendiente_conciliar' : 'sin_factura').select('id');
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    await Promise.all(((data ?? []) as any[]).map((r) => this.auditar(quien.sub, sinFactura ? 'remito_sin_factura' : 'remito_espera_factura', r.id, {}, 'remitos')));
    return { ok: true, cambiados: data?.length ?? 0 };
  }

  /** `cantidad` sólo vale si se contó en una unidad y el producto se lleva en la otra (lo mira la base). */
  async resolverSinProducto(id: string, dto: { sku?: string; descartar?: string; cantidad?: number | null }, quien: Quien) {
    let productoId: string | null = null;
    const cantidad = dto.cantidad == null ? null : Number(dto.cantidad);
    if (cantidad != null && (!Number.isFinite(cantidad) || cantidad < 0 || cantidad > CANTIDAD_MAXIMA)) throw new BadRequestException('Eso no es una cantidad');
    if (dto.sku) {
      const { data } = await this.db.from('productos').select('id, activo').eq('sku', String(dto.sku)).maybeSingle();
      if (!data) throw new BadRequestException('Ese producto no existe');
      if ((data as any).activo === false) throw new BadRequestException('Ese producto está dado de baja');
      productoId = (data as any).id;
    }
    const { error } = await this.db.rpc('resolver_sin_producto', { p_id: id, p_producto: productoId, p_descartar: dto.descartar ?? null, p_usuario: quien.sub ?? null, p_cantidad: cantidad });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return { ok: true };
  }

  /** Saca del stock lo que la pantalla vieja sumó al recibir (sin precio y sin factura). */
  async anularIngresoSinPrecio(remitoId: string, motivo: string, quien: Quien) {
    const { data, error } = await this.db.rpc('anular_ingreso_sin_precio', { p_remito: remitoId, p_motivo: String(motivo ?? ''), p_usuario: quien.sub ?? null });
    if (error) throw new BadRequestException(this.enCastellano(error.message));
    return { ok: true, ...(data as any) };
  }

  /**
   * «Puerta de depósito» con el número de factura (la pantalla anterior a Conciliaciones): ya no
   * suma al stock. Busca la factura CARGADA con ese número y cierra la recepción con ella.
   */
  async cerrarPorNumero(id: string, numero: string, quien: Quien) {
    const { data } = await this.db.from('ingresos_puerta').select('proveedor_id').eq('id', id).maybeSingle();
    if (!data) throw new BadRequestException('Esa recepción no existe');
    const todos = await this.comprobantes([(data as any).proveedor_id], new Date(Date.now() - 365 * 86400_000).toISOString());
    const iguales = todos.filter((c) => c.numeros.some((n) => mismoNumero(n, numero)));
    if (!iguales.length) {
      throw new BadRequestException(`La factura ${numero} todavía no está cargada. Cargala en Compras: ahí suma al stock, una sola vez, y esta recepción se cierra sola.`);
    }
    if (iguales.length > 1) throw new BadRequestException(`Hay ${iguales.length} facturas con el número ${numero}: elegí cuál es en Conciliaciones`);
    return this.cerrar([id], iguales[0].id, quien);
  }

  /** Lo recibido de un proveedor que espera su factura: lo muestra la carga de la factura. */
  async esperandoDe(proveedorId: string, factura: { numero?: string | null; archivoUrl?: string | null } = {}) {
    const [{ data, error }, nombres] = await Promise.all([
      this.db.from('ingresos_puerta').select(SELECT_RECEPCION).eq('proveedor_id', proveedorId).eq('estado', 'espera_factura')
        .order('creado_en', { ascending: false }).limit(20),
      this.nombres(),
    ]);
    // sin la migración o sin red, la factura se carga como siempre
    if (error) return [];
    return ((data ?? []) as any[]).map((r) => {
      const p = this.paraPantalla(r, nombres);
      return {
        id: p.id, numero: p.numero, comprobante: p.comprobante, sucursalId: r.sucursal_id, creadoEn: p.creadoEn, quien: p.quien,
        // con el mismo número o la misma foto, se cruza sola al registrar la factura
        prueba: pruebaDeCruce(this.paraCruzar(r), {
          id: '', proveedorId, sucursalId: null, numeros: factura.numero ? [factura.numero] : [],
          archivoUrl: factura.archivoUrl ?? null, creadoEn: r.creado_en, contenido: [],
        }),
        // lo que no se leyó o no está en el sistema: se avisa al cargar ESTA factura
        sinResolver: p.sinResolver.map((s) => ({ descripcion: s.descripcion, codigo: s.codigo, cantidad: s.cantidad, unidad: s.unidad })),
        items: p.items.map((i) => ({ sku: i.sku, nombre: i.nombre, cantidad: i.cantidad })),
      };
    });
  }

  // ---------- datos ----------

  private cuantosSinResolver(filas: any[]): number {
    return filas.reduce((n, r) => n + ((r.sin_producto ?? []) as any[]).filter((s) => !s.resuelto_en).length, 0);
  }

  private paraCruzar(r: any): RecepcionParaCruzar {
    return {
      id: r.id, proveedorId: r.proveedor_id, sucursalId: r.sucursal_id, numero: r.numero_remito ?? '',
      archivoUrl: r.lectura?.archivo ?? null, creadoEn: r.creado_en,
      contenido: ((r.items ?? []) as any[]).map((i): LadoRecibido => ({
        productoId: i.producto_id, cantidad: Number(i.cantidad) || 0, sku: i.producto?.sku ?? null, nombre: i.producto?.nombre ?? null,
      })),
    };
  }

  private paraPantalla(r: any, nombres: Map<string, string>) {
    const items = ((r.items ?? []) as any[]).map((i) => ({
      sku: i.producto?.sku ?? null, nombre: i.producto?.nombre ?? 'Producto', cantidad: Number(i.cantidad) || 0,
      papel: i.cantidad_papel == null ? null : Number(i.cantidad_papel), vencimiento: i.vencimiento ?? null,
      unidad: i.producto?.vendido_por_peso === true ? 'kg' as const : 'u.' as const,
    })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return {
      id: r.id as string, numero: r.numero as number, comprobante: (r.numero_remito ?? '') as string, notas: r.notas ?? null,
      estado: r.estado as string, forma: r.forma ?? null, lecturaId: r.lectura_id ?? null, tieneFoto: !!r.lectura?.archivo,
      creadoEn: r.creado_en as string, quien: nombres.get(r.creado_por) ?? null,
      modificadoEn: r.modificado_en ?? null, modifico: r.modificado_por ? nombres.get(r.modificado_por) ?? null : null,
      cerradaCon: r.numero_factura ?? null, cerradaEn: r.confirmado_en ?? null, motivo: r.motivo_rechazo ?? null,
      // pasó a bodega con «Sumar mercadería por remito», sin factura (3/12/2026)
      cerradaPorRemito: r.estado === 'ingresado' && !r.factura_id && !!r.remito_id,
      proveedor: r.proveedor ?? null, sucursal: r.sucursal ?? null,
      sePuedeCorregir: r.estado === 'espera_factura',
      items,
      sinResolver: ((r.sin_producto ?? []) as any[]).filter((s) => !s.resuelto_en).map((s) => ({
        id: s.id, descripcion: s.descripcion, codigo: s.codigo ?? null, cantidad: Number(s.cantidad) || 0, papel: s.cantidad_papel == null ? null : Number(s.cantidad_papel),
        unidad: s.unidad === 'kg' ? 'kg' as const : 'u.' as const, delPapel: s.del_papel === true,
      })),
    };
  }

  private resumenComprobante(c: Comprobante & { monto?: number; letra?: string | null; esperaNc?: boolean; estadoPago?: string | null }) {
    return {
      tipo: 'factura' as const, id: c.id, numero: c.numeros[0] ?? null, letra: c.letra ?? null, creadoEn: c.creadoEn, monto: c.monto ?? null,
      tieneArchivo: !!c.archivoUrl, esperaNc: !!c.esperaNc, estadoPago: c.estadoPago ?? null, renglones: c.contenido.length,
    };
  }

  /** Las facturas CON mercadería de esos proveedores. Un remito solo no pasa nada a bodega. */
  private async comprobantes(proveedores: string[], desde: string): Promise<Comprobante[]> {
    if (!proveedores.length) return [];
    const salida: Comprobante[] = [];
    for (let k = 0; k < proveedores.length; k += 50) {
      const lote = proveedores.slice(k, k + 50);
      const facturas = await this.paginas<any>((d, h) => this.db.from('facturas_proveedor').select('id').in('proveedor_id', lote).eq('tipo', 'factura').neq('estado', 'anulada')
        .gte('creado_en', desde).order('creado_en', { ascending: false }).order('id').range(d, h));
      salida.push(...await this.comprobantesPorId(facturas.map((f) => f.id)));
    }
    return salida;
  }

  private async comprobantesPorId(ids: string[]): Promise<Comprobante[]> {
    const facturas = await this.enLotes<any>(ids.filter(Boolean), (lote) => this.db.from('facturas_proveedor')
      .select('id, numero, letra, monto, estado, espera_nc, archivo_url, creado_en, proveedor_id, remito_id, remito:remitos!facturas_proveedor_remito_id_fkey(numero, sucursal_id), items:facturas_proveedor_items(producto_id, cantidad, precio, producto:productos(sku, nombre))')
      .in('id', lote).neq('estado', 'anulada'));
    // facturas cuya mercadería entró antes, con un remito que quedó cruzado con ella
    const sinRemito = facturas.filter((f) => !f.remito_id).map((f) => f.id);
    const cruzados = await this.enLotes<any>(sinRemito, (lote) => this.db.from('remitos').select('factura_id, numero, sucursal_id').in('factura_id', lote));
    const salida: any[] = [];
    for (const f of facturas) {
      const remito = f.remito ?? cruzados.find((c) => c.factura_id === f.id) ?? null;
      if (!remito) continue; // con esta factura no entró mercadería
      salida.push({
        id: f.id, proveedorId: f.proveedor_id, sucursalId: remito.sucursal_id ?? null, remitoId: f.remito_id ?? null,
        numeros: [...new Set([f.numero, remito.numero].filter(Boolean))], archivoUrl: f.archivo_url ?? null, creadoEn: f.creado_en,
        contenido: ((f.items ?? []) as any[]).filter((i) => i.producto_id).map((i): LadoComprobante => ({
          productoId: i.producto_id, cantidad: Number(i.cantidad) || 0, precio: i.precio == null ? null : Number(i.precio), sku: i.producto?.sku ?? null, nombre: i.producto?.nombre ?? null,
        })),
        monto: Number(f.monto), letra: f.letra ?? null, esperaNc: !!f.espera_nc, estadoPago: f.estado ?? null,
      });
    }
    return salida;
  }

  /** Lo que entró con cada orden (los renglones de un remito viven ahí). */
  private async lineasDeRemitos(ocIds: string[]): Promise<Map<string, LadoComprobante[]>> {
    const filas = await this.enLotes<any>([...new Set(ocIds)], (lote) => this.db.from('ordenes_compra_items')
      .select('oc_id, producto_id, cantidad_recibida, costo_unitario, producto:productos(sku, nombre)').in('oc_id', lote), 25);
    const salida = new Map<string, LadoComprobante[]>();
    for (const f of filas) {
      const lista = salida.get(f.oc_id) ?? [];
      lista.push({ productoId: f.producto_id, cantidad: Number(f.cantidad_recibida) || 0, precio: Number(f.costo_unitario) > 0 ? Number(f.costo_unitario) : null, sku: f.producto?.sku ?? null, nombre: f.producto?.nombre ?? null });
      salida.set(f.oc_id, lista);
    }
    return salida;
  }

  /** Facturas de mercadería con las que no entró nada: esperan cruzarse con un remito. */
  private async facturasSinMercaderia(): Promise<any[]> {
    const facturas = await this.paginas<any>((d, h) => this.db.from('facturas_proveedor')
      .select('id, numero, letra, monto, estado, espera_nc, creado_en, proveedor_id, categoria_gasto, proveedor:proveedores(id, nombre:razon_social), items:facturas_proveedor_items(id)')
      .eq('tipo', 'factura').neq('estado', 'anulada').is('remito_id', null).order('creado_en', { ascending: false }).order('id').range(d, h), 2);
    // un gasto (luz, alquiler) no trae mercadería
    const deMercaderia = facturas.filter((f) => !f.categoria_gasto || /^mercader/i.test(f.categoria_gasto));
    const cruzados = await this.enLotes<any>(deMercaderia.map((f) => f.id), (lote) => this.db.from('remitos').select('factura_id').in('factura_id', lote));
    const ya = new Set(cruzados.map((c) => c.factura_id));
    return deMercaderia.filter((f) => !ya.has(f.id) && (f.items ?? []).length > 0);
  }

  private async proveedoresConFactura(ids: string[]): Promise<Set<string>> {
    const si = new Set<string>();
    // una pregunta por proveedor: pedir todas las facturas juntas se corta en 1.000
    for (let k = 0; k < ids.length; k += 20) {
      await Promise.all(ids.slice(k, k + 20).map(async (id) => {
        const { data, error } = await this.db.from('facturas_proveedor').select('id').eq('proveedor_id', id).eq('tipo', 'factura').neq('estado', 'anulada').limit(1);
        // ante la duda, se espera la factura: nunca se esconde algo pendiente por un error
        if (error || data?.length) si.add(id);
      }));
    }
    return si;
  }

  /** PostgREST devuelve de a 1.000 y corta callado: se piden todas las páginas (hasta `tope`). */
  private async paginas<T>(pedir: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, tope = 10): Promise<T[]> {
    const salida: T[] = [];
    for (let pagina = 0; pagina < tope; pagina++) {
      const { data, error } = await pedir(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new BadRequestException(this.enCastellano(error.message));
      const filas = (data ?? []) as T[];
      salida.push(...filas);
      if (filas.length < 1000) break;
    }
    return salida;
  }

  private async enLotes<T>(ids: string[], pedir: (lote: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>, tamano = 60): Promise<T[]> {
    const salida: T[] = [];
    for (let k = 0; k < ids.length; k += tamano) {
      const { data, error } = await pedir(ids.slice(k, k + tamano));
      if (error) throw new BadRequestException(this.enCastellano(error.message));
      salida.push(...((data ?? []) as T[]));
    }
    return salida;
  }

  private async nombres(): Promise<Map<string, string>> {
    const { data } = await this.db.from('usuarios').select('id, nombre').limit(1000);
    return new Map(((data ?? []) as any[]).map((u) => [u.id, u.nombre]));
  }

  private async sucursalDe(usuarioId?: string): Promise<string | null> {
    if (!usuarioId) return null;
    const { data } = await this.db.from('usuarios').select('sucursal_id').eq('id', usuarioId).maybeSingle();
    return (data as any)?.sucursal_id ?? null;
  }

  private async sucursalPropia(quien: Quien): Promise<string | null> {
    return DE_SU_SUCURSAL.includes(String(quien.rol)) ? this.sucursalDe(quien.sub) : null;
  }

  private async puedeTocar(id: string, quien: Quien) {
    const propia = await this.sucursalPropia(quien);
    if (!propia) return;
    const { data } = await this.db.from('ingresos_puerta').select('sucursal_id').eq('id', id).maybeSingle();
    if (data && (data as any).sucursal_id !== propia) throw new ForbiddenException('Esa recepción es de otra sucursal');
  }

  private async auditar(usuarioId: string | undefined, accion: string, id: string, despues: Record<string, unknown>, entidad = 'ingresos_puerta') {
    const { error } = await this.db.from('auditoria').insert({ usuario_id: usuarioId ?? null, accion, entidad, entidad_id: id, datos_despues: despues });
    if (error) this.log.error(`no pude anotar «${accion}» de ${id}: ${error.message}`);
  }

  private enCastellano(mensaje: string): string {
    const m = String(mensaje ?? '');
    if (/guardar_recepcion|separar_recepcion|cerrar_recepciones|deshacer_cruce|resolver_sin_producto|anular_ingreso_sin_precio|ingresos_puerta_sin_producto|column .* does not exist|schema cache/i.test(m)) {
      this.log.error(m);
      return 'Falta actualizar la base para usar esta pantalla: avisale a MetoGroup.';
    }
    return m;
  }
}
