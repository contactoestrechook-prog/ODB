import { mismoNumero } from './numero-comprobante';
import { diferenciasConLoRegistrado, diferenciasDeEncabezado } from './corregir-con-carga';
import { rolesDe } from '../auth/roles';
import { NO_PAGA_NI_ANULA, pagaYAnulaFacturas } from './pagar-anular-facturas';
import { controlarCuenta } from './cuenta-servidor';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { RecepcionService } from '../recepcion/recepcion.service';
import { cuantos } from '../comun/texto-claro';
import { FORMAS_PAGO, pagoAnotadoEnLaCarga } from './forma-pago';
import { PERMISO_CAJA_DUENO } from '../caja-dueno/caja-dueno';
import { esProveedorPropio, motivosDelPago, puedeSacarDeLaCaja, revisarPago, textoDelPago, type PagoPedido } from './remito-pago';

// cómo se llama cada dato de la factura para una persona (igual que ETIQ en FacturasCompraWorkspace)
const NOMBRE_DEL_CAMPO: Record<string, string> = {
  numero: 'número', letra: 'letra', fechaEmision: 'fecha de emisión', vencimiento: 'vencimiento', empresa: 'empresa', categoriaGasto: 'categoría',
  neto: 'neto', iva: 'IVA', percepcionIva: 'percepción de IVA', percepcionIibb: 'percepción de IIBB', impuestosInternos: 'impuestos internos',
  otros: 'otros impuestos', monto: 'total', notas: 'notas', condicionVenta: 'condición de venta',
  fechaPago: 'fecha de pago', formaPago: 'forma de pago',
};
const campoDeFactura = (campo: string) => NOMBRE_DEL_CAMPO[campo] ?? 'otro dato';
import { FrenoDePin, frenoDePin, registrarPinErrado } from '../comun/freno-pin';
import { ordenDeCompraPDF, remitoRecepcionPDF, ordenDePagoPDF } from '../comun/documentos';
import { enLotes } from '../comun/lotes';
import { vencimientoPorPlazo } from '../proveedores/ficha';
import { fusionarRenglonesPorSku } from './bultos';
import { normalizarBorradorPedido } from './borrador-pedido';
import { marcarAsignados, normalizarRenglonesNota, notaCompleta, renglonesParaAsignar, type RenglonNota } from './nota-pedido';
import { compararNombres, normalizarNombre, ordenarParecidos, prefijoDeFamilia, tamanoDe } from './parecidos';
import { explicarSugerido } from './sugerido';

// Cómo se propone cuánto pedir: se mira la venta de los últimos 30 días y se
// propone cubrir 14. Menos de 5 días de stock es urgente (con el lead time de
// un proveedor de bebidas, ahí ya se corre riesgo de quedarse sin).
const DIAS_VENTA = 30;
const DIAS_COBERTURA = 14;
const DIAS_URGENTE = 5;
// cuántos renglones se mandan al teléfono de una: más que esto no se mira
const TOPE_CATALOGO = 300;
import { precioDesdeCosto, margenAplicable } from './precio';
import { normalizarAlias } from '../listas/listas.service';
import { invalidarAbastecimiento } from '../abastecimiento/motor';
import { DIAS_PRECIO_CERO, esPrecioSimbolico, pendientesPrecioCero, PRECIO_SIMBOLICO, separarValorizaciones, type OcCandidata } from './precio-cero';

export type CrearOcDto = {
  proveedorId: string;
  sucursalId: string;
  // costoUnitario opcional: si falta, se toma el último costo del proveedor
  items: { sku: string; cantidad: number; costoUnitario?: number }[];
  usuarioId?: string;
  fechaEntrega?: string;
  condicionPago?: string;
  vencimientoPago?: string;
  observaciones?: string;
};

// La OP nace 'pendiente_aprobacion' (crear_orden_pago) y aprobar_op_panel solo
// firma ese estado. La bandeja de Aprobaciones la buscaba como 'pendiente' y
// no aparecía nunca.
export const ESTADO_OP_A_FIRMAR = 'pendiente_aprobacion';
// Órdenes contra las que todavía se puede recibir mercadería (recibir_orden_compra).
export const ESTADOS_OC_RECIBIBLES = ['enviada', 'aprobada', 'recibida_parcial'];

export type AprobarDto = { usuarioId?: string; pin?: string };
export type RecibirDto = {
  // costo opcional por renglón = costo REAL de esta entrada (si falta, usa el de la OC)
  // lote/vencimiento opcionales: si vienen, la recepción crea el lote (panel de vencimientos)
  // margenPct por renglón = remarcación de ESE producto. Se guarda al recibir y
  // vuelve sola la próxima vez que entra el mismo producto del mismo proveedor.
  // fijarMargen = "este % pasa a ser el habitual". Sin eso, un % distinto al
  // aprendido vale SOLO para esta entrada (promoción, oferta puntual).
  items: { sku: string; cantidad: number; costo?: number; lote?: string; vencimiento?: string; margenPct?: number; fijarMargen?: boolean }[];
  usuarioId?: string;
  margenPct?: number; // % general de esta recepción (si falta, el del renglón; si no, el del rubro)
};

export type EntradaDirectaDto = {
  proveedorId: string;
  sucursalId: string;
  numeroRemito?: string;
  // margenPct por renglón = remarcación de ESE producto (editable en la pantalla,
  // default 50%). descripcionLeida = texto que leyó la IA, para aprender el
  // vínculo y traerlo solo la próxima compra (ver aprenderVinculos).
  // valorizaOc (10/10/2026): el renglón le pone precio a lo que entró a $0 en
  // esa orden (mismo proveedor y producto) y NO suma stock. Ver precio-cero.ts.
  items: { sku: string; cantidad: number; costo: number; lote?: string; vencimiento?: string; margenPct?: number; fijarMargen?: boolean; descripcionLeida?: string; valorizaOc?: string }[];
  margenPct?: number;
  usuarioId?: string;
  // las recepciones que una persona marcó como de este comprobante (1/12/2026). Las que
  // tienen el mismo número o la misma foto se cruzan solas.
  recepcionIds?: string[];
  // Alícuotas de IVA que la factura PROBÓ: el panel las manda solo cuando el IVA
  // de los renglones cerró al centavo con el del pie, y solo las que salieron de
  // la fila impresa o de una persona. Con eso el catálogo aprende (ver aprenderAlicuotas).
  alicuotasVerificadas?: { sku: string; alicuota: number; origen: 'impresa' | 'elegida' }[];
  // Lo que la factura DEVUELVE al proveedor (3/11/2026): sale del stock de la
  // sucursal después de la entrada. Su plata ya está restada en el pie, así que
  // no toca ningún costo. Ver restarDevoluciones.
  devoluciones?: { sku: string; cantidad: number; descripcionLeida?: string }[];
  // si la mercadería vino con factura, se registra junto con la entrada,
  // con su desglose fiscal y vinculada a la OC/remito (nada de facturas flotantes)
  factura?: {
    numero: string;
    total: number;
    neto?: number;
    iva?: number;
    percepcionIva?: number;
    percepcionIibb?: number;
    impuestosInternos?: number;
    otros?: number;
    letra?: string; // A | B | C
    fechaEmision?: string;
    vencimiento?: string;
    condicionVenta?: string;
    archivoUrl?: string; // comprobante original en el bucket
    pagada?: boolean; // contado en el momento → nace pagada
    // cuándo se paga (o se pagó) y cómo (3/12/2026): llegan precargados al pago (forma-pago.ts)
    fechaPago?: string;
    formaPago?: string;
    // COMPRA EVENTUAL (18/11/2026): proveedor nuevo, por única vez (la Coca-Cola que se salió
    // a buscar a cualquier precio). Entra al stock y se paga, pero NO cambia el costo ni el
    // precio de venta, y el proveedor no queda como el de esos productos.
    compraEventual?: boolean;
    // renglones que volvieron con el repartidor (pintados o anotados a mano)
    devueltos?: { descripcion: string; importe?: number | null }[];
  };
  // las partes con las que la pantalla hizo la cuenta de la factura: el servidor
  // la rehace antes de registrar (11/11/2026, cuenta-servidor.ts)
  cuenta?: unknown;
};

// SUMAR MERCADERÍA POR REMITO (3/12/2026): sin proveedor va a «Proveedores varios»; el pago es obligatorio.
export type SumarPorRemitoDto = {
  proveedorId?: string | null;
  sucursalId: string;
  numeroRemito?: string | null;
  items: { sku: string; cantidad: number; costo: number; vencimiento?: string; margenPct?: number; fijarMargen?: boolean }[];
  margenPct?: number;
  // lo que se recibió en la puerta y se cierra con este remito
  recepcionIds?: string[];
  pago: PagoPedido;
  // la persona dijo que es otro remito con el mismo número
  permitirDuplicado?: boolean;
};

// LO DEVUELTO SE PAGA RECIÉN CON LA NOTA DE CRÉDITO (Leandro, 4/11/2026): «la
// factura sigue su curso en administración y esperamos la nota de crédito para
// firmar y procesar el pago». La factura nace con espera_nc; la base no deja
// pagarla ni meterla en una orden de pago, y la libera sola cuando se carga
// una nota de crédito del mismo proveedor.
export function esperaDeNotaCredito(devueltos?: { descripcion: string; importe?: number | null }[] | null) {
  const lista = (devueltos ?? []).filter((d) => String(d?.descripcion ?? '').trim());
  if (!lista.length) return {};
  const detalle = lista.map((d) => String(d.descripcion).trim() + (Number(d.importe) > 0 ? ` ($${Math.round(Number(d.importe)).toLocaleString('es-AR')})` : '')).join(' · ');
  return { espera_nc: true, espera_nc_motivo: `Devuelto en la entrega: ${detalle}`.slice(0, 500) };
}

/** Lo que está mal en un renglón de una entrada, nombrándolo; null si está bien. */
export function renglonMalo(i: { sku?: string | null; cantidad: unknown; costo?: unknown; descripcionLeida?: string; valorizaOc?: string }, n: number): string | null {
  const cual = i.descripcionLeida?.trim() || i.sku || `renglón ${n + 1}`;
  const cantidad = Number(i.cantidad);
  const costo = Number(i.costo);
  if (!Number.isFinite(cantidad) || cantidad <= 0) return `${cual}: la cantidad tiene que ser un número mayor a cero`;
  if (i.costo != null && (!Number.isFinite(costo) || costo < 0)) return `${cual}: el costo no es un número válido`;
  if (!i.sku) return `${cual}: falta elegir a qué producto corresponde`;
  if (i.valorizaOc && !(costo >= PRECIO_SIMBOLICO)) return `${cual}: para ponerle precio a lo que entró sin precio hace falta el costo real`;
  return null;
}

@Injectable()
export class ComprasService {
  private readonly log = new Logger(ComprasService.name);
  // el freno de PIN errados (el mismo de la caja; las pruebas ponen uno propio)
  frenoPin: FrenoDePin = frenoDePin;

  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    // lo que se recibió se cruza con lo que se carga (1/12/2026)
    @Optional() private readonly recepcion?: RecepcionService,
  ) {}

  async proveedores() {
    const [{ data, error }, { data: faltantes }] = await Promise.all([
      this.db
        .from('proveedores')
        .select('id, razon_social, cuit, condicion_pago, lead_time_dias, lead_time_confirmado, email, telefono')
        .eq('activo', true)
        .order('razon_social'),
      // lo que le falta para poder comprarle (la regla vive en la base: proveedor_faltantes)
      this.db.rpc('proveedores_faltantes'),
    ]);
    if (error) throw new BadRequestException(error.message);
    const falta = new Map(((faltantes ?? []) as any[]).map((f) => [f.id, f.faltan as string[]]));
    // `nombre`: lo usa Salón. Sin él, en Puerta de depósito la lista de proveedores salía en blanco (1/12/2026)
    return (data ?? []).map((p: any) => ({ ...p, nombre: p.razon_social, faltan: falta.get(p.id) ?? [] }));
  }

  async sugerencias() {
    const { data, error } = await this.db
      .from('sugerencias_compra')
      .select('*');
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async ordenes() {
    const { data, error } = await this.db
      .from('ordenes_compra')
      .select(
        `numero, id, estado, total, origen, creado_en, fecha_entrega, condicion_pago, vencimiento_pago, observaciones, descuento, aprobada_en, rechazo_motivo, rechazada_en, proveedor_id,
         proveedor:proveedores(razon_social),
         sucursal:sucursales(nombre),
         items:ordenes_compra_items(cantidad, cantidad_recibida, costo_unitario, producto:productos(sku, nombre)),
         creador:usuarios!ordenes_compra_creada_por_fkey(nombre),
         rechazador:usuarios!ordenes_compra_rechazada_por_fkey(nombre)`,
      )
      .order('numero', { ascending: false });
    if (error) throw new BadRequestException(error.message);

    const ids = (data ?? []).map((o: any) => o.id);
    const firmas = new Map<string, string>();
    if (ids.length) {
      const { data: aps } = await this.db
        .from('aprobaciones')
        .select('entidad_id, usuario:usuarios(nombre)')
        .eq('entidad', 'orden_compra')
        .in('entidad_id', ids);
      for (const a of (aps ?? []) as any[]) {
        firmas.set(a.entidad_id, a.usuario?.nombre ?? null);
      }
    }
    return (data ?? []).map((o: any) => ({ ...o, firmadaPor: firmas.get(o.id) ?? null }));
  }

  // Documento formal de la orden de compra, con folio de la casa. El folio lo
  // asigna la base y NO se renumera al reimprimir: si se emitió una vez, la
  // segunda descarga trae el mismo papel. Eso es lo que lo hace trazable.
  async documentoOrdenCompra(id: string, usuarioId?: string) {
    const oc = await this.ordenDetalle(id);
    const { data: doc, error } = await this.db.rpc('emitir_documento', {
      p_tipo: 'orden_compra',
      p_entidad: 'ordenes_compra',
      p_entidad_id: id,
      p_usuario: usuarioId ?? null,
      p_datos: { numero: (oc as any).numero, total: (oc as any).total, proveedor: (oc as any).proveedor?.razon_social ?? null },
    });
    if (error) throw new BadRequestException(error.message);

    const { data: emisor } = usuarioId
      ? await this.db.from('usuarios').select('nombre').eq('id', usuarioId).maybeSingle()
      : { data: null as any };

    return ordenDeCompraPDF({
      folio: (doc as any).folio,
      emitidoEn: (doc as any).emitido_en,
      numeroInterno: (oc as any).numero,
      fecha: (oc as any).creado_en,
      proveedor: (oc as any).proveedor ?? null,
      sucursal: (oc as any).sucursal?.nombre ?? null,
      condicionPago: (oc as any).condicion_pago ?? null,
      fechaEntrega: (oc as any).fecha_entrega ?? null,
      observaciones: (oc as any).observaciones ?? null,
      items: ((oc as any).items ?? []).map((i: any) => ({
        nombre: i.producto?.nombre ?? '—',
        sku: i.producto?.sku ?? null,
        cantidad: Number(i.cantidad),
        costo_unitario: Number(i.costo_unitario),
      })),
      total: Number((oc as any).total ?? 0),
      emitidaPor: emisor?.nombre ?? (oc as any).creador?.nombre ?? null,
      aprobadaPor: (oc as any).firmadaPor ?? null,
    });
  }

  // Detalle de una orden: qué se pidió, qué llegó y con qué papeles. Antes la
  // pantalla de Compras mostraba la orden como un renglón muerto — para ver la
  // factura de esa compra había que buscarla a mano en otra pantalla, así que
  // ante una duda nadie la miraba.
  async ordenDetalle(id: string) {
    const { data: oc, error } = await this.db
      .from('ordenes_compra')
      .select(
        `numero, id, estado, total, origen, creado_en, fecha_entrega, condicion_pago, vencimiento_pago, observaciones, descuento, rechazo_motivo,
         proveedor:proveedores(razon_social, cuit),
         sucursal:sucursales(nombre),
         items:ordenes_compra_items(producto_id, cantidad, cantidad_recibida, costo_unitario, producto:productos(sku, nombre)),
         creador:usuarios!ordenes_compra_creada_por_fkey(nombre)`,
      )
      .eq('id', id)
      .single();
    if (error) throw new BadRequestException(error.message);

    const [{ data: remitos }, { data: facturas }, { data: correcciones }] = await Promise.all([
      this.db.from('remitos').select('id, numero, estado, creado_en').eq('oc_id', id).order('creado_en'),
      this.db
        .from('facturas_proveedor')
        .select('id, numero, letra, tipo, monto, monto_pagado, estado, fecha_emision, creado_en, archivo_url, cargador:usuarios!facturas_proveedor_cargada_por_fkey(nombre)')
        .eq('oc_id', id)
        .order('creado_en'),
      // las correcciones del ingreso (7/10/2026): quién, cuándo, por qué y qué cambió
      this.db
        .from('auditoria')
        .select('creado_en, datos_antes, datos_despues, usuario:usuarios(nombre)')
        .eq('entidad', 'orden_compra').eq('entidad_id', id).eq('accion', 'correccion_ingreso')
        .order('creado_en'),
    ]);

    return {
      ...oc,
      remitos: remitos ?? [],
      correcciones: ((correcciones ?? []) as any[]).map((c) => ({
        en: c.creado_en,
        por: c.usuario?.nombre ?? null,
        motivo: c.datos_despues?.motivo ?? '',
        antes: c.datos_antes?.renglones ?? [],
        despues: c.datos_despues?.renglones ?? [],
      })),
      // tieneComprobante: si hay imagen o PDF escaneado para mirar
      facturas: ((facturas ?? []) as any[]).map(({ archivo_url, ...f }) => ({ ...f, tieneComprobante: !!archivo_url })),
    };
  }

  // CORREGIR UN INGRESO YA RECIBIDO (7/10/2026, OC #58: el Merlot entró como
  // 2 cajas a $114.000 en vez de 12 botellas a $19.000). La base hace todo en
  // una transacción (corregir_ingreso_oc): ajuste de stock con el motivo,
  // renglón y total de la orden, costo y precio si este ingreso era el último
  // costo, y auditoría. Acá solo se calcula el precio de venta nuevo con la
  // misma regla que al recibir: el % de este proveedor para ese producto, si no
  // el del rubro, si no el de siempre.
  async corregirIngreso(id: string, dto: { renglones: { productoId: string; cantidad: number; costo: number }[]; motivo: string; usuarioId?: string }) {
    const motivo = String(dto.motivo ?? '').trim();
    if (!motivo) throw new BadRequestException('Contá por qué se corrige (por ejemplo: «eran 2 cajas de 6»)');
    const renglones = (dto.renglones ?? []).filter((r) => r?.productoId);
    if (!renglones.length) throw new BadRequestException('No hay renglones para corregir');

    const { data: oc, error } = await this.db.from('ordenes_compra').select('proveedor_id').eq('id', id).single();
    if (error || !oc) throw new BadRequestException('Orden no encontrada');
    const ids = renglones.map((r) => r.productoId);
    const [{ data: prods }, { data: margenes }] = await Promise.all([
      this.db.from('productos').select('id, categoria:categorias(margen_sugerido)').in('id', ids),
      this.db.from('proveedor_productos').select('producto_id, margen_pct').eq('proveedor_id', (oc as any).proveedor_id).in('producto_id', ids),
    ]);
    const rubro = new Map(((prods ?? []) as any[]).map((p) => [p.id, p.categoria?.margen_sugerido ?? null]));
    const delProveedor = new Map(((margenes ?? []) as any[]).map((m) => [m.producto_id, m.margen_pct ?? null]));

    const { data, error: e2 } = await this.db.rpc('corregir_ingreso_oc', {
      p_oc: id,
      p_renglones: renglones.map((r) => {
        const costo = Number(r.costo);
        return {
          producto_id: r.productoId,
          cantidad: Number(r.cantidad),
          costo,
          precio: precioDesdeCosto(costo, margenAplicable(delProveedor.get(r.productoId), rubro.get(r.productoId))),
        };
      }),
      p_motivo: motivo,
      p_usuario: dto.usuarioId ?? null,
    });
    if (e2) throw new BadRequestException(e2.message);
    invalidarAbastecimiento(); // cambió el stock y quizás el costo: el Analista vuelve a leer
    return data;
  }

  async crear(dto: CrearOcDto, opts: { conservarBorrador?: boolean } = {}) {
    const items = await Promise.all(
      (dto.items ?? []).map(async (i) => {
        const productoId = await this.productoIdPorSku(i.sku);
        let costo = i.costoUnitario != null ? Number(i.costoUnitario) : null;
        if (costo == null) {
          const { data: pp } = await this.db
            .from('proveedor_productos')
            .select('ultimo_costo')
            .eq('proveedor_id', dto.proveedorId)
            .eq('producto_id', productoId)
            .maybeSingle();
          costo = pp?.ultimo_costo != null ? Number(pp.ultimo_costo) : null;
          if (costo == null) {
            const { data: prod } = await this.db
              .from('productos')
              .select('costo')
              .eq('id', productoId)
              .single();
            costo = Number(prod?.costo ?? 0);
          }
        }
        return { producto_id: productoId, cantidad: Number(i.cantidad), costo_unitario: costo };
      }),
    );
    const { data, error } = await this.db.rpc('crear_orden_compra', {
      p_proveedor: dto.proveedorId,
      p_sucursal: dto.sucursalId,
      p_items: items,
      p_usuario: dto.usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const ordenCompraId = data;
    // el pedido a medio cargar de esa pantalla ya es esta orden: se borra para que no reaparezca (4/11/2026).
    // Desde una nota de pedido sin proveedor no: ese borrador es otro pedido.
    const { error: errBorrador } = opts.conservarBorrador ? { error: null } : await this.db.from('pedidos_proveedor_borradores').delete().eq('proveedor_id', dto.proveedorId).eq('sucursal_id', dto.sucursalId);
    if (errBorrador) console.warn('[compras] no se pudo borrar el borrador del pedido:', errBorrador.message);
    const detalle: Record<string, any> = {};
    if (dto.fechaEntrega) detalle.fecha_entrega = dto.fechaEntrega;
    if (dto.condicionPago) detalle.condicion_pago = dto.condicionPago;
    if (dto.vencimientoPago) detalle.vencimiento_pago = dto.vencimientoPago;
    if (dto.observaciones) detalle.observaciones = dto.observaciones;
    if (Object.keys(detalle).length) await this.db.from('ordenes_compra').update(detalle).eq('id', ordenCompraId);
    invalidarAbastecimiento(); // lo pedido ya cuenta como "en camino" para el Analista
    return { ordenCompraId };
  }

  // Aprobación EXCLUSIVA del dueño (el controller la restringe a rol 'dueno').
  // RPC atómica: la OC nunca queda aprobada sin su registro de auditoría.
  async aprobar(id: string, dto: AprobarDto) {
    const { error } = await this.db.rpc('aprobar_oc_panel', { p_oc: id, p_usuario: dto.usuarioId ?? null });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { aprobada: true };
  }

  // Rechazo: queda con SU autor (rechazada_por / rechazada_en). Antes se
  // escribía en aprobada_por / aprobada_en y la trazabilidad mostraba la orden
  // rechazada como aprobada por quien la había frenado. RPC atómica: estado,
  // autor y auditoría juntos (rechazar_oc_panel valida que esté a aprobar).
  async rechazar(id: string, dto: { usuarioId?: string; motivo?: string }) {
    if (!dto.usuarioId) throw new BadRequestException('No pude identificar quién rechaza');
    const { error } = await this.db.rpc('rechazar_oc_panel', {
      p_oc: id,
      p_usuario: dto.usuarioId,
      p_motivo: dto.motivo?.trim() || null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    invalidarAbastecimiento(); // deja de contar como "en camino"
    return { rechazada: true };
  }

  // Recepción + "regla de oro" (costo real → precio de venta) en UNA transacción
  // (RPC recibir_oc_con_precio): no puede quedar stock ingresado con precios viejos.
  async recibir(id: string, dto: RecibirDto) {
    const items = await Promise.all(
      (dto.items ?? []).map(async (i) => ({
        producto_id: await this.productoIdPorSku(i.sku),
        cantidad: Number(i.cantidad),
        lote: i.lote ?? null,
        vencimiento: i.vencimiento ?? null,
      })),
    );
    const itemsPrecio = await this.itemsPrecioRecepcion(id, dto);
    const { data, error } = await this.db.rpc('recibir_oc_con_precio', {
      p_oc: id,
      p_items: items,
      p_items_precio: itemsPrecio,
      p_usuario: dto.usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    invalidarAbastecimiento(); // entró mercadería: cambia stock y "en camino" para el Analista

    // recibir por OC también deja aprendida la remarcación de cada producto:
    // antes solo la aprendía la entrada directa, así que la misma mercadería
    // pedía el porcentaje de nuevo según por dónde hubiera entrado
    const { data: oc } = await this.db.from('ordenes_compra').select('proveedor_id').eq('id', id).maybeSingle();
    if (oc?.proveedor_id) {
      await this.aprenderVinculos(
        oc.proveedor_id,
        (dto.items ?? [])
          .filter((i) => i.margenPct != null)
          .map((i) => ({ sku: i.sku, cantidad: Number(i.cantidad), costo: Number(i.costo) || 0, margenPct: i.margenPct, fijarMargen: i.fijarMargen })),
      );
    }
    return { estado: (data as any).estado, repreciados: Number((data as any).repreciados) || 0 };
  }

  // Entrada directa: la mercadería llegó SIN orden de compra previa (caso diario:
  // compra de oportunidad, reparto que pasa, emergencia). La RPC crea la OC
  // retroactiva con origen 'directa' + remito + stock + lotes + regla de oro,
  // todo en una transacción — con trazabilidad real, sin OC "truchas" a mano.
  async entradaDirecta(dto: EntradaDirectaDto) {
    if (!dto.items?.length) throw new BadRequestException('La entrada no tiene renglones');

    // LA MISMA FACTURA NO ENTRA DOS VECES (9/11/2026): La Serenísima
    // 06376-00001075 se registró el 5/11 y otra vez hoy, y sus 466 unidades
    // sumaron dos veces al stock. La carga manual ya lo frenaba; la entrada con
    // factura (la de la foto) no preguntaba. Se frena ANTES de tocar el stock.
    if (dto.factura?.numero && dto.proveedorId && !(dto.factura as any).permitirDuplicado) {
      // todas las del proveedor, y se compara punto de venta y número: «06376-00001075»
      // y «6376-1075» son la misma factura (11/11/2026, ver numero-comprobante.ts)
      const { data: dup } = await this.db
        .from('facturas_proveedor')
        .select('id, creado_en, numero')
        .eq('proveedor_id', dto.proveedorId)
        .eq('tipo', 'factura')
        .neq('estado', 'anulada')
        .order('creado_en', { ascending: false })
        .limit(2000);
      const previa = ((dup ?? []) as any[]).find((x) => mismoNumero(x.numero, dto.factura!.numero));
      if (previa) {
        const cuando = new Date(previa.creado_en).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
        throw new BadRequestException(`La factura ${dto.factura.numero} de este proveedor ya se registró el ${cuando}: su mercadería ya sumó al stock. No se carga dos veces; si es otra factura, revisá el número.`);
      }
    }

    // LA CUENTA, TAMBIÉN ACÁ (11/11/2026, cuenta-servidor.ts): la pantalla manda
    // las partes con las que hizo la cuenta de la factura y el servidor la rehace
    // con el mismo código contra el total que va a guardar. Si no cierra y nadie
    // aceptó la diferencia, no se registra nada. Se frena ANTES de tocar el stock.
    const controlCuenta = dto.factura?.numero && Number(dto.factura.total) > 0
      ? controlarCuenta(dto.cuenta, Number(dto.factura.total), dto.items)
      : null;
    if (controlCuenta?.frena) throw new BadRequestException(controlCuenta.frena);
    // la fecha y la forma de pago de la factura, revisadas ANTES de tocar el stock (3/12/2026)
    const pagoDeLaCarga = dto.factura
      ? pagoAnotadoEnLaCarga(dto.factura, !!dto.factura.pagada && !dto.factura.devueltos?.length)
      : { fecha_pago: null, forma_pago: null };

    // Los renglones se revisan ACÁ, uno por uno y nombrándolos. Antes bajaban
    // crudos a la RPC: una cantidad que no era número (el lector de facturas
    // devuelve "2 x 6", o alguien borra el casillero) reventaba contra la base y
    // el panel mostraba un error de Postgres que no le dice nada a nadie. La
    // guardia de la RPC tampoco lo agarra: comparar NULL contra cero no da ni
    // verdadero ni falso, así que pasaba de largo.
    const malos: string[] = dto.items.map(renglonMalo).filter((m): m is string => !!m);
    // PRECIO SIMBÓLICO (3/11/2026): lo que viene a $0,10 entra al stock como
    // lo que entra a $0 —sin costo, esperando precio— y no remarca nada. Antes
    // dejaba el producto con costo $0,13 y el precio de venta salía de ahí.
    dto = { ...dto, items: dto.items.map((i) => (!i.valorizaOc && esPrecioSimbolico(i.costo) ? { ...i, costo: 0 } : i)) };
    (dto.devoluciones ?? []).forEach((d, n) => {
      const cual = d.descripcionLeida?.trim() || d.sku || `devolución ${n + 1}`;
      const cantidad = Number(d.cantidad);
      if (!Number.isFinite(cantidad) || cantidad <= 0) malos.push(`${cual}: las unidades devueltas tienen que ser un número mayor a cero`);
      else if (!d.sku) malos.push(`${cual}: falta elegir qué producto se devuelve`);
    });
    if (malos.length) {
      throw new BadRequestException(
        malos.length === 1
          ? `No pude registrar la entrada — ${malos[0]}.`
          : `No pude registrar la entrada. Revisá estos renglones: ${malos.join(' · ')}.`,
      );
    }

    // Dos renglones del mismo producto —el pagado y el que vino sin cargo— se
    // juntan ANTES de tocar la base: la entrada fija el costo por SKU, así que
    // si entran sueltos el costo se escribe dos veces y gana el último. Cuando
    // el último es el regalado, el producto queda en CERO. Además es lo que el
    // negocio pide: lo regalado abarata lo pagado.
    // Los que ponen precio a una entrada a $0 (10/10/2026) van aparte: no
    // suman stock, le ponen el costo a esa entrada. El resto, como siempre.
    const { normales, valorizar } = separarValorizaciones(
      dto.items.map((i) => ({ ...i, sku: String(i.sku), cantidad: Number(i.cantidad), costo: Number(i.costo) || 0 })),
    );
    const renglones = fusionarRenglonesPorSku(normales);

    const items = await Promise.all(
      renglones.map(async (i) => ({
        producto_id: await this.productoIdPorSku(i.sku),
        cantidad: Number(i.cantidad),
        costo_unitario: Number(i.costo) || 0,
        lote: i.lote ?? null,
        vencimiento: i.vencimiento ?? null,
      })),
    );

    // COMPRA EVENTUAL: solo para un proveedor que nunca tuvo una factura de las de siempre
    const eventual = !!dto.factura?.compraEventual && !!dto.factura?.numero && Number(dto.factura?.total) > 0;
    if (eventual && !(await this.primeraCompraProveedor(dto.proveedorId)).primeraVez) {
      throw new BadRequestException('Este proveedor ya tiene facturas cargadas: la compra eventual es solo para un proveedor nuevo. Destildá «Compra eventual» para registrarla como siempre.');
    }

    // regla de oro con el margen del rubro de cada producto (o el % indicado)
    // una compra eventual no toca costo ni precio de venta: sin esta lista la base no remarca
    const itemsPrecio = await this.itemsPrecioDeEntrada(dto.items, dto.margenPct);
    if (eventual) itemsPrecio.length = 0;

    const args = {
      p_proveedor: dto.proveedorId,
      p_sucursal: dto.sucursalId,
      p_items: items,
      p_numero_remito: dto.numeroRemito ?? null,
      p_usuario: dto.usuarioId ?? null,
      p_items_precio: itemsPrecio,
    };
    // Sin nada para valorizar es la entrada de siempre. Con algo, una sola
    // transacción: los normales entran, los tildados le ponen el costo a su
    // entrada a $0 (sin mover stock) y todos remarcan como una compra.
    const { data, error } = valorizar.length
      ? await this.db.rpc('recibir_compra_valorizando', {
          ...args,
          p_valorizar: await Promise.all(
            fusionarRenglonesPorSku(valorizar).map(async (i) => ({
              oc_id: String(i.valorizaOc),
              producto_id: await this.productoIdPorSku(i.sku),
              cantidad: Number(i.cantidad),
              costo_unitario: Number(i.costo),
            })),
          ),
        })
      : await this.db.rpc('recibir_compra_directa', args);
    if (error) throw new BadRequestException(this.traducirError(error.message));
    invalidarAbastecimiento(); // entró mercadería sin orden previa
    const resultado = data as any;

    // Aprende el vínculo renglón→producto y la remarcación, para que la próxima
    // compra del mismo proveedor matchee sola y traiga el margen anterior.
    // En una compra eventual no: ese proveedor no pasa a ser el de estos productos.
    if (!eventual) await this.aprenderVinculos(dto.proveedorId, dto.items);

    // El catálogo aprende el IVA de cada producto de las facturas que lo prueban.
    // El 15/9/2026 los 19.846 productos estaban al 21% (también los que van al
    // 10,5), y de ese dato sale la alícuota de las facturas de VENTA a ARCA.
    if ((dto.factura?.letra ?? '').toUpperCase() === 'A' && dto.alicuotasVerificadas?.length) {
      resultado.alicuotasAprendidas = await this.aprenderAlicuotas(dto.alicuotasVerificadas, dto.usuarioId, dto.factura?.numero);
    }

    // factura del proveedor: nace vinculada a la OC y al remito de esta entrada,
    // con el desglose de impuestos (IVA, percepciones) para el libro IVA compras
    // UN REMITO SIN FACTURA ESPERA SU FACTURA (10/11/2026): antes quedaba
    // «confirmado» y nunca aparecía para cruzarlo; la factura que llegaba
    // después volvía a sumar el stock. Ahora espera, como el de la pistola.
    if (!(dto.factura?.numero && Number(dto.factura.total) > 0) && resultado?.remito_id) {
      await this.db.from('remitos').update({ estado: 'pendiente_conciliar' }).eq('id', resultado.remito_id).eq('estado', 'confirmado');
    }
    let facturaId: string | null = null;
    if (dto.factura?.numero && Number(dto.factura.total) > 0) {
      const f = dto.factura;
      // empresa fiscal: la de la sucursal que recibió (para el libro IVA correcto)
      let empresa: string | null = null;
      const { data: suc } = await this.db.from('sucursales').select('arca_emisor').eq('id', dto.sucursalId).maybeSingle();
      empresa = (suc as any)?.arca_emisor ?? null;
      const { data: dataF, error: errF } = await this.db.from('facturas_proveedor').insert({
        proveedor_id: dto.proveedorId,
        numero: f.numero,
        tipo: 'factura',
        letra: f.letra ?? null,
        monto: Number(f.total),
        neto: f.neto != null ? Number(f.neto) : null,
        iva: f.iva != null ? Number(f.iva) : null,
        percepcion_iva: Number(f.percepcionIva ?? 0),
        percepcion_iibb: Number(f.percepcionIibb ?? 0),
        impuestos_internos: Number(f.impuestosInternos ?? 0),
        otros_impuestos: Number(f.otros ?? 0),
        fecha_emision: f.fechaEmision ?? null,
        vencimiento: f.vencimiento ?? null,
        condicion_venta: f.condicionVenta ?? null,
        empresa,
        archivo_url: f.archivoUrl ?? null,
        // con mercadería devuelta en la entrega no se paga hasta que llegue la
        // nota de crédito (regla de Leandro, 4/11/2026): la traba la pone la base
        ...esperaDeNotaCredito(f.devueltos),
        estado: f.pagada && !f.devueltos?.length ? 'pagada' : 'pendiente',
        monto_pagado: f.pagada && !f.devueltos?.length ? Number(f.total) : 0,
        // cuándo se paga (o se pagó) y cómo: la pagada al cargarla no lleva un pago aparte
        ...pagoDeLaCarga,
        oc_id: resultado.oc_id,
        remito_id: resultado.remito_id,
        cargada_por: dto.usuarioId ?? null,
        compra_eventual: eventual,
      })
        .select('id')
        .single();
      if (!errF && dataF?.id) {
        facturaId = dataF.id;
        // renglones de la factura con el precio LEÍDO del papel (no el costo
        // prorrateado): son la base del cruce contra remitos
        // Si los renglones no se guardan, se dice (11/11/2026): antes el error se
        // tragaba y la factura figuraba «guardada» sin detalle.
        const errRenglones = await this.guardarItemsFactura(dataF.id, dto.items.map((i) => ({
          sku: i.sku,
          descripcion: i.descripcionLeida ?? i.sku,
          cantidad: i.cantidad,
          precio: (i as any).precioLeido ?? i.costo,
        }))).catch((e) => String(e?.message ?? e));
        if (errRenglones) resultado.renglonesFacturaError = errRenglones;
        // la cuenta con la que se registró queda escrita: qué entró, qué no y por qué cerró
        if (controlCuenta) {
          const c = controlCuenta.cuenta;
          await this.db.from('auditoria').insert({
            usuario_id: dto.usuarioId ?? null, accion: 'cuenta_factura', entidad: 'factura_proveedor', entidad_id: dataF.id,
            datos_despues: { estado: c.estado, total: c.total, calculado: c.calculado, diferencia: c.diferencia, lineas: c.lineas, mensaje: c.mensaje, cruce: controlCuenta.cruce },
          }).then(() => null, () => null);
          if (!controlCuenta.cruce.coincide) {
            this.log.warn(`cuenta de la factura ${f.numero}: la cuenta dice que entran ${controlCuenta.cruce.unidadesCuenta} unidades y al stock van ${controlCuenta.cruce.unidadesAlStock}`);
          }
        }
        // la factura que puso el precio queda en cada valorización
        if (resultado.valorizacion_ids?.length) {
          await this.db.from('valorizaciones_precio_cero').update({ factura_id: dataF.id }).in('id', resultado.valorizacion_ids).then(() => null, () => null);
        }
      }
      if (errF) {
        // la entrada ya está registrada (stock movido): no se revierte por la
        // factura — se avisa y se puede cargar desde Compras → Registrar factura
        resultado.facturaError = errF.message;
      } else {
        resultado.factura = { numero: f.numero, total: Number(f.total), estado: f.pagada ? 'pagada' : 'pendiente', compraEventual: eventual };
      }
    }

    if (dto.devoluciones?.length) resultado.devoluciones = await this.restarDevoluciones(dto, resultado.oc_id ?? null);

    // LO QUE SE RECIBIÓ SE CRUZA SOLO (1/12/2026, Leandro: «la mercaderia se suma al stock recien
    // cuando administracion carga la factura»). El stock ya lo sumó esta carga; acá las
    // recepciones de este comprobante quedan cerradas con él y NO suman nada.
    // Sin factura no pasa nada a bodega.
    if (this.recepcion && facturaId) {
      resultado.recepciones = await this.recepcion.cruzarAlCargar({
        facturaId, proveedorId: dto.proveedorId, sucursalId: dto.sucursalId,
        numeros: [dto.factura?.numero, dto.numeroRemito], archivoUrl: dto.factura?.archivoUrl ?? null,
        elegidas: Array.isArray(dto.recepcionIds) ? dto.recepcionIds : [], usuarioId: dto.usuarioId ?? null,
      });
    }
    return resultado;
  }

  // Regla de oro: el costo de cada renglón y el precio de venta que sale de él. Remarcación por
  // renglón (lo que el usuario editó en la pantalla), con fallback al override general → margen
  // del rubro → default.
  private async itemsPrecioDeEntrada(items: { sku: string; costo?: unknown; margenPct?: number }[], margenPct?: number) {
    const skus = items.map((i) => i.sku);
    const { data: prods } = await this.db
      .from('productos')
      .select('sku, categoria:categorias(margen_sugerido)')
      .in('sku', skus);
    const margenPor = new Map<string, number | null>(
      ((prods ?? []) as any[]).map((p) => [p.sku, p.categoria?.margen_sugerido ?? null]),
    );
    return items
      .filter((i) => Number(i.costo) > 0)
      .map((i) => {
        const margen = margenAplicable(i.margenPct ?? margenPct, margenPor.get(i.sku) ?? null);
        return { sku: i.sku, costo: Number(i.costo), precio: precioDesdeCosto(Number(i.costo), margen) };
      });
  }

  // ---------- SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026) ----------
  // «sumar mercaderia por remito que se llame»: el stock suma con el remito, en el momento (la
  // excepción aprobada a la regla del 1/12), queda «por remito, sin factura» y se dice cómo se
  // pagó. Stock, pago y lo recibido en la puerta van en UNA transacción (sumar_por_remito): o
  // entra todo o no entra nada. Si un día llega la factura, se cruza con el remito y no suma de nuevo.

  /** «Sin proveedor» = «Proveedores varios (sin clasificar)» (rubro 'varios'). */
  private async proveedorVarios(): Promise<{ id: string; nombre: string } | null> {
    const { data } = await this.db.from('proveedores').select('id, razon_social').eq('rubro', 'varios').eq('activo', true).order('razon_social').limit(1);
    const p = ((data ?? []) as any[])[0];
    return p ? { id: String(p.id), nombre: String(p.razon_social) } : null;
  }

  private async personaDe(usuarioId: string) {
    const { data } = await this.db.from('usuarios').select('id, rol, roles, permisos, activo').eq('id', usuarioId).maybeSingle();
    const u = data as any;
    if (!u || u.activo === false) return null;
    const roles = [...new Set([u.rol, ...(Array.isArray(u.roles) ? u.roles : [])].filter(Boolean).map(String))];
    return { id: String(u.id), roles, permisos: Array.isArray(u.permisos) ? u.permisos.map(String) : [] as string[] };
  }

  /** Lo que se hace en ODB: entra sin costo y sin decir cómo se pagó (Leandro, 23/12/2026). */
  private async produccionPropia(): Promise<{ proveedores: string[]; skus: string[] }> {
    const [provs, prods] = await Promise.all([
      this.db.from('proveedores').select('id, razon_social').ilike('razon_social', '%propia%').eq('activo', true),
      this.db.from('productos').select('sku').eq('produccion_propia', true),
    ]);
    return {
      proveedores: ((provs.data ?? []) as any[]).filter((p) => esProveedorPropio(p.razon_social)).map((p) => String(p.id)),
      skus: ((prods.data ?? []) as any[]).map((p) => String(p.sku)),
    };
  }

  /** Lo que ofrece «¿Cómo se pagó?» a esta persona: sus cajas abiertas y si lleva la caja del dueño. */
  async opcionesPagoRemito(usuarioId?: string) {
    const persona = usuarioId ? await this.personaDe(usuarioId) : null;
    if (!persona) throw new ForbiddenException('No sé quién sos: volvé a entrar al sistema');
    const [propia, { data: sesiones, error }, varios] = await Promise.all([
      this.produccionPropia(),
      this.db.from('sesiones_caja')
        .select('id, usuario_id, abierta_en, caja:cajas(nombre, permiso, sucursal:sucursales(id, nombre)), usuario:usuarios!sesiones_caja_usuario_id_fkey(nombre)')
        .is('cerrada_en', null).order('abierta_en', { ascending: false }),
      this.proveedorVarios(),
    ]);
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const suyas = ((sesiones ?? []) as any[])
      .filter((s) => puedeSacarDeLaCaja({ usuarioId: s.usuario_id ?? null, permiso: s.caja?.permiso ?? null }, persona));
    // cuánto efectivo hay en cada una (lo mismo que espera el arqueo): la caja nunca queda en
    // negativo (3/12/2026), y si no alcanza la base lo frena igual
    const cajas = await Promise.all(suyas.map(async (s) => {
      const { data: hay, error: errHay } = await this.db.rpc('efectivo_en_caja', { p_sesion: s.id });
      return {
        sesionId: String(s.id), caja: s.caja?.nombre ?? 'Caja', sucursal: s.caja?.sucursal?.nombre ?? null, sucursalId: s.caja?.sucursal?.id ?? null,
        abrio: s.usuario?.nombre ?? null, abiertaEn: s.abierta_en, propia: s.usuario_id === persona.id,
        hay: errHay || hay == null ? null : Math.round(Number(hay) * 100) / 100,
      };
    }));
    return { cajas, cajaDueno: persona.permisos.includes(PERMISO_CAJA_DUENO), sinProveedor: varios, produccionPropia: propia };
  }

  async sumarPorRemito(dto: SumarPorRemitoDto, usuarioId?: string, subirFoto?: () => Promise<string | null>) {
    if (!usuarioId) throw new ForbiddenException('No sé quién sos: volvé a entrar al sistema');
    if (!dto?.sucursalId) throw new BadRequestException('Elegí la sucursal');
    if (!Array.isArray(dto.items) || !dto.items.length) throw new BadRequestException('Agregá al menos un producto');
    // LO QUE SE HACE EN ODB entra sin costo y sin decir cómo se pagó (Leandro, 23/12/2026)
    const propia = await this.produccionPropia();
    const proveedorPropio = !!dto.proveedorId && propia.proveedores.includes(String(dto.proveedorId));
    const esPropio = (sku: unknown) => proveedorPropio || propia.skus.includes(String(sku));
    const sinCosto = (i: { costo?: unknown }) => i?.costo == null || String(i.costo).trim() === '';
    const malos = dto.items.map((i, n) => (sinCosto(i) && !esPropio(i?.sku) ? `${i?.sku || `renglón ${n + 1}`}: falta el costo` : renglonMalo(i, n))).filter((m): m is string => !!m);
    if (malos.length) {
      throw new BadRequestException(malos.length === 1 ? `No pude sumar la mercadería — ${malos[0]}.` : `No pude sumar la mercadería. Revisá estos renglones: ${malos.join(' · ')}.`);
    }
    // si igual dicen cómo se pagó, vale lo que dijeron
    const sinPago = !dto.pago?.forma && dto.items.every((i) => esPropio(i.sku));
    const pago = sinPago
      ? { forma: 'produccion_propia' as const, monto: 0, medio: null, nota: null, sesionId: null }
      : revisarPago(dto.pago);
    if (typeof pago === 'string') throw new BadRequestException(pago);

    // el proveedor: el elegido, o «Sin proveedor» (Proveedores varios)
    let proveedor: { id: string; nombre: string; varios: boolean };
    if (dto.proveedorId) {
      const { data } = await this.db.from('proveedores').select('id, razon_social, rubro, activo').eq('id', dto.proveedorId).maybeSingle();
      if (!data || (data as any).activo === false) throw new BadRequestException('Ese proveedor no existe o está dado de baja');
      proveedor = { id: String((data as any).id), nombre: String((data as any).razon_social), varios: (data as any).rubro === 'varios' };
    } else {
      const v = await this.proveedorVarios();
      if (!v) throw new BadRequestException('Falta el proveedor «Proveedores varios (sin clasificar)»: elegí un proveedor');
      proveedor = { ...v, varios: true };
    }

    // EL MISMO REMITO NO ENTRA DOS VECES: sumaría el stock y pagaría otra vez. Se frena antes.
    const numero = String(dto.numeroRemito ?? '').trim() || null;
    if (numero && !dto.permitirDuplicado) {
      const { data: previos } = await this.db.from('remitos')
        .select('id, numero, creado_en, estado, quien:usuarios!remitos_confirmado_por_fkey(nombre)')
        .eq('proveedor_id', proveedor.id).neq('estado', 'anulado').order('creado_en', { ascending: false }).limit(2000);
      const previo = ((previos ?? []) as any[]).find((r) => mismoNumero(r.numero, numero));
      if (previo) {
        const cuando = new Date(previo.creado_en).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
        throw new ConflictException({
          message: `El remito ${numero} de ${proveedor.varios ? 'este proveedor' : proveedor.nombre} ya se cargó el ${cuando}${previo.quien?.nombre ? ` (${previo.quien.nombre})` : ''}: su mercadería ya sumó al stock. Si es otro remito con el mismo número, cargalo igual.`,
          repetido: true,
        });
      }
    }

    // Sin costo escrito queda anotado el del catálogo, para que la compra no figure a $0. No es un
    // costo nuevo: no cambia el costo ni el precio de venta.
    const vacios = [...new Set(dto.items.filter(sinCosto).map((i) => String(i.sku)))];
    const costoCatalogo = new Map<string, number>();
    if (vacios.length) {
      const { data } = await this.db.from('productos').select('sku, costo').in('sku', vacios);
      for (const p of (data ?? []) as any[]) costoCatalogo.set(String(p.sku), Number(p.costo) || 0);
    }
    const conCostoEscrito = new Set(dto.items.filter((i) => !sinCosto(i)).map((i) => String(i.sku)));
    const renglones = fusionarRenglonesPorSku(
      dto.items.map((i) => (sinCosto(i) ? { ...i, costo: costoCatalogo.get(String(i.sku)) ?? 0 } : i)).map((i) => ({ ...i, sku: String(i.sku), cantidad: Number(i.cantidad), costo: esPrecioSimbolico(Number(i.costo)) ? 0 : Number(i.costo) || 0 })),
    );
    const [items, { data: prods }] = await Promise.all([
      Promise.all(renglones.map(async (i) => ({
        producto_id: await this.productoIdPorSku(i.sku),
        cantidad: Number(i.cantidad),
        costo_unitario: Number(i.costo) || 0,
        lote: null,
        vencimiento: (i as any).vencimiento || null,
      }))),
      this.db.from('productos').select('sku, nombre').in('sku', renglones.map((r) => r.sku)),
    ]);
    // Sin proveedor no cambia el costo ni el precio de venta del catálogo (como la compra
    // eventual): es una compra suelta, y «Proveedores varios» no pasa a ser el de esos productos.
    const itemsPrecio = proveedor.varios ? [] : await this.itemsPrecioDeEntrada(renglones.filter((r) => conCostoEscrito.has(r.sku)), dto.margenPct);
    const nombreDe = new Map(((prods ?? []) as any[]).map((p) => [String(p.sku), String(p.nombre)]));
    const motivos = motivosDelPago({
      numero, proveedor: proveedor.varios ? null : proveedor.nombre,
      renglones: renglones.map((r) => ({ nombre: nombreDe.get(r.sku) ?? r.sku, cantidad: Number(r.cantidad) })),
    });

    // la foto, recién cuando todo lo demás está bien (si no, quedaría suelta en el bucket)
    const archivoUrl = subirFoto ? await subirFoto() : null;

    const { data, error } = await this.db.rpc('sumar_por_remito', {
      p_datos: {
        usuario_id: usuarioId, proveedor_id: proveedor.id, sucursal_id: dto.sucursalId, numero_remito: numero, archivo_url: archivoUrl,
        items, items_precio: itemsPrecio.length ? itemsPrecio : null,
        pago: { forma: pago.forma, monto: pago.monto, medio: pago.medio, nota: pago.nota, sesion_id: pago.sesionId, motivo_caja: motivos.caja, motivo_dueno: motivos.dueno },
        recepciones: proveedor.varios ? [] : [...new Set((dto.recepcionIds ?? []).map(String))],
      },
    });
    if (error) throw new BadRequestException(this.errorDelRemito(error.message));
    invalidarAbastecimiento(); // entró mercadería
    const r = data as any;
    // con proveedor de verdad, la próxima vez trae el vínculo y la remarcación
    if (!proveedor.varios) await this.aprenderVinculos(proveedor.id, renglones.map((x) => ({ ...x, costo: Number(x.costo) })));
    return {
      ok: true, remitoId: r.remito_id, ocId: r.oc_id, total: Number(r.total) || 0, repreciados: Number(r.repreciados) || 0,
      proveedor: proveedor.varios ? null : proveedor.nombre, recepcionesCerradas: Number(r.recepciones_cerradas) || 0,
      pago: { forma: r.pago?.forma, monto: Number(r.pago?.monto) || pago.monto, texto: textoDelPago({ forma: r.pago?.forma, medio: r.pago?.medio, caja: r.pago?.caja, nota: pago.nota }) },
    };
  }

  // los errores de la base que no están en castellano
  private errorDelRemito(mensaje: string): string {
    if (/Renglon invalido/i.test(mensaje)) return 'Hay un renglón con la cantidad o el costo mal: revisalo';
    if (/lock timeout|canceling statement due to lock/i.test(mensaje)) return 'La base está ocupada: probá de nuevo en un momento. No se sumó nada.';
    return this.traducirError(mensaje);
  }

  /** Lo que quedó a pagar con un remito y todavía no tiene factura (Compras › Órdenes de pago). */
  async remitosAPagar() {
    const { data, error } = await this.db.from('remitos')
      .select('id, numero, creado_en, pago_monto, archivo_url, oc_id, proveedor:proveedores(id, razon_social, rubro), sucursal:sucursales(nombre), quien:usuarios!remitos_confirmado_por_fkey(nombre)')
      .eq('pago_forma', 'a_pagar').is('factura_id', null).neq('estado', 'anulado')
      .order('creado_en', { ascending: true }).limit(500);
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const filas = (data ?? []) as any[];
    const ocs = filas.map((r) => r.oc_id).filter(Boolean);
    const porOc = new Map<string, number>();
    if (ocs.length) {
      const items = await enLotes<any>(ocs, (lote) => this.db.from('ordenes_compra_items').select('oc_id').in('oc_id', lote));
      for (const it of items) porOc.set(it.oc_id, (porOc.get(it.oc_id) ?? 0) + 1);
    }
    return filas.map((r) => ({
      id: r.id, numero: r.numero ?? null, fecha: r.creado_en, monto: Number(r.pago_monto) || 0, tieneFoto: !!r.archivo_url,
      proveedor: r.proveedor?.rubro === 'varios' ? null : r.proveedor?.razon_social ?? null, sucursal: r.sucursal?.nombre ?? null,
      quien: r.quien?.nombre ?? null, productos: porOc.get(r.oc_id) ?? 0,
    }));
  }

  /** Pagar después un remito que quedó a pagar. */
  async pagarRemito(remitoId: string, dto: PagoPedido, usuarioId?: string) {
    if (!usuarioId) throw new ForbiddenException('No sé quién sos: volvé a entrar al sistema');
    const pago = revisarPago(dto, { aPagar: false });
    if (typeof pago === 'string') throw new BadRequestException(pago);
    const { data: rem } = await this.db.from('remitos')
      .select('id, numero, oc_id, proveedor:proveedores(razon_social, rubro)').eq('id', remitoId).maybeSingle();
    if (!rem) throw new BadRequestException('Ese remito no existe');
    const { data: oi } = (rem as any).oc_id
      ? await this.db.from('ordenes_compra_items').select('cantidad_recibida, producto:productos(nombre)').eq('oc_id', (rem as any).oc_id)
      : { data: [] as any[] };
    const motivos = motivosDelPago({
      numero: (rem as any).numero ?? null,
      proveedor: (rem as any).proveedor?.rubro === 'varios' ? null : (rem as any).proveedor?.razon_social ?? null,
      renglones: ((oi ?? []) as any[]).map((x) => ({ nombre: x.producto?.nombre ?? 'Producto', cantidad: Number(x.cantidad_recibida) || 0 })),
    });
    const { data, error } = await this.db.rpc('pagar_remito', {
      p_remito: remitoId,
      p_pago: { forma: pago.forma, monto: pago.monto, medio: pago.medio, nota: pago.nota, sesion_id: pago.sesionId, motivo_caja: motivos.caja, motivo_dueno: motivos.dueno },
      p_usuario: usuarioId,
    });
    if (error) throw new BadRequestException(this.errorDelRemito(error.message));
    const r = data as any;
    return { ok: true, pago: { forma: r?.forma, monto: Number(r?.monto) || pago.monto, texto: textoDelPago({ forma: r?.forma, medio: r?.medio, caja: r?.caja, nota: pago.nota }) } };
  }

  /** La foto del remito: un enlace firmado que vence en una hora (el bucket es privado). */
  async fotoRemito(remitoId: string) {
    const { data } = await this.db.from('remitos').select('archivo_url').eq('id', remitoId).maybeSingle();
    const ruta = (data as any)?.archivo_url;
    if (!ruta) throw new BadRequestException('Ese remito no tiene foto');
    const { data: firma } = await this.db.storage.from('comprobantes').createSignedUrl(ruta, 3600);
    if (!firma?.signedUrl) throw new BadRequestException('No se pudo abrir la foto: probá de nuevo');
    return { url: firma.signedUrl };
  }

  /**
   * LLEGÓ LA FACTURA DE UN REMITO QUE YA SE PAGÓ (3/12/2026): lo pagado con el remito queda como
   * pago de la factura, así nadie la paga otra vez. Hasta el saldo; nunca frena la conciliación.
   */
  private async pagoDelRemitoALaFactura(facturaId: string, remitos: { numero?: string | null; pago_forma?: string | null; pago_monto?: unknown; pago_medio?: string | null }[], usuarioId?: string) {
    const pagados = remitos.filter((r) => ['caja', 'caja_dueno', 'otro'].includes(String(r.pago_forma)) && Number(r.pago_monto) > 0);
    if (!pagados.length) return null;
    try {
      const { data: f } = await this.db.from('facturas_proveedor').select('monto, monto_pagado, estado').eq('id', facturaId).maybeSingle();
      if (!f || ['pagada', 'en_pago', 'anulada'].includes((f as any).estado)) return null;
      const saldo = Math.round((Number((f as any).monto) - Number((f as any).monto_pagado || 0)) * 100) / 100;
      const pagado = Math.round(pagados.reduce((s, r) => s + Number(r.pago_monto), 0) * 100) / 100;
      const monto = Math.min(saldo, pagado);
      if (!(monto > 0)) return null;
      const medios = [...new Set(pagados.map((r) => r.pago_medio || 'efectivo'))];
      const numeros = pagados.map((r) => r.numero).filter(Boolean);
      const { error } = await this.db.rpc('registrar_pago_factura', {
        p_factura: facturaId, p_monto: monto, p_medio: medios.length === 1 ? medios[0] : 'varios',
        p_nota: `Pagado al recibir la mercadería${numeros.length ? ` con el remito ${numeros.join(', ')}` : ' con el remito'}`, p_usuario: usuarioId ?? null, p_fecha: null,
      });
      if (error) throw new Error(error.message);
      return { monto };
    } catch (e: any) {
      this.log.error(`la factura ${facturaId} quedó cruzada, pero no pude pasarle el pago del remito: ${e?.message ?? e}`);
      return { error: 'La factura quedó cruzada con su remito. El pago que se hizo con el remito no se le pudo anotar: registralo a mano en la factura.' };
    }
  }

  /**
   * Lo devuelto al proveedor sale del stock (3/11/2026). Va DESPUÉS de la
   * entrada y renglón por renglón: si a uno le falta stock (el sistema dice 1 y
   * vuelven 3), la entrada no se pierde por eso. Lo que no se pudo restar vuelve
   * nombrado para que la persona lo ajuste a mano desde Stock.
   */
  async restarDevoluciones(dto: EntradaDirectaDto, ocId: string | null) {
    const { data: prov } = await this.db.from('proveedores').select('razon_social').eq('id', dto.proveedorId).maybeSingle();
    const quien = (prov as any)?.razon_social ? ` a ${(prov as any).razon_social}` : '';
    const dondeDice = dto.factura?.numero ?? dto.numeroRemito;
    const restadas: { sku: string; cantidad: number }[] = [];
    const sinRestar: { sku: string; cantidad: number; motivo: string }[] = [];
    for (const d of fusionarRenglonesPorSku((dto.devoluciones ?? []).map((x) => ({ sku: String(x.sku), cantidad: Number(x.cantidad), costo: 0 })))) {
      try {
        const { error } = await this.db.rpc('registrar_movimiento', {
          p_producto_id: await this.productoIdPorSku(d.sku),
          p_sucursal_id: dto.sucursalId,
          p_tipo: 'ajuste',
          p_cantidad: -Math.abs(Number(d.cantidad)),
          p_motivo: `Devolución al proveedor${quien}${dondeDice ? ` · comprobante ${dondeDice}` : ''}`,
          p_referencia_tipo: 'devolucion_proveedor',
          p_referencia_id: ocId,
          p_usuario_id: dto.usuarioId ?? null,
        });
        if (error) throw new Error(this.traducirError(error.message));
        restadas.push({ sku: d.sku, cantidad: Number(d.cantidad) });
      } catch (e: any) {
        sinRestar.push({ sku: d.sku, cantidad: Number(d.cantidad), motivo: String(e?.message ?? e) });
      }
    }
    if (restadas.length) invalidarAbastecimiento();
    return { restadas, sinRestar };
  }

  // Lo que entró a $0 de este proveedor y espera precio (10/10/2026): la carga
  // de facturas lo cruza con sus renglones y ofrece «solo precio, no suma
  // stock». Si la migración todavía no está, las consultas nuevas fallan y la
  // pantalla queda como antes (no se ofrece nada).
  async pendientesPrecioCero(proveedorId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(String(proveedorId ?? ''))) return [];
    const hoy = new Date();
    // margen para las órdenes creadas antes de recibirse; el corte fino de los
    // 45 días es por la fecha de entrada (precio-cero.ts)
    const desde = new Date(hoy.getTime() - (DIAS_PRECIO_CERO + 60) * 86_400_000).toISOString();
    const { data: ocs, error } = await this.db
      .from('ordenes_compra')
      .select('id, numero, proveedor_id, creado_en, items:ordenes_compra_items(producto_id, cantidad_recibida, costo_unitario, producto:productos(sku, nombre))')
      .eq('proveedor_id', proveedorId)
      .in('estado', ['recibida', 'recibida_parcial'])
      .gte('creado_en', desde)
      .order('creado_en');
    if (error) return [];
    const conCero = ((ocs ?? []) as unknown as OcCandidata[]).filter((oc) => (oc.items ?? []).some((it) => Number(it.costo_unitario) === 0 && Number(it.cantidad_recibida) > 0));
    if (!conCero.length) return [];
    const ids = conCero.map((oc) => oc.id);
    const [remitos, facturas, valorizadas] = await Promise.all([
      enLotes<any>(ids, (lote) => this.db.from('remitos').select('oc_id, numero, creado_en').in('oc_id', lote)).catch(() => []),
      enLotes<any>(ids, (lote) => this.db.from('facturas_proveedor').select('oc_id, numero, estado').in('oc_id', lote)).catch(() => []),
      enLotes<any>(ids, (lote) => this.db.from('valorizaciones_precio_cero').select('oc_id, producto_id').in('oc_id', lote)).catch(() => null),
    ]);
    if (valorizadas == null) return []; // sin la tabla nueva no se ofrece nada
    const numeros = [...new Set([...remitos, ...facturas].map((x: any) => x.numero).filter(Boolean))] as string[];
    const historial = numeros.length
      ? await enLotes<any>(numeros, (lote) => this.db.from('compras_historial').select('numero, producto_id, precio').eq('proveedor_id', proveedorId).in('numero', lote)).catch(() => [])
      : [];
    return pendientesPrecioCero({ proveedorId, hoy, ocs: conCero, remitos, facturas, valorizadas, historial });
  }

  // Guarda en el producto la alícuota que probó una factura A. Solo alícuotas
  // que existen, y un SKU con dos alícuotas distintas en la misma factura no se
  // toca (algo está mal y que lo mire una persona). Cada cambio queda auditado.
  async aprenderAlicuotas(
    verificadas: { sku: string; alicuota: number; origen: string }[],
    usuarioId?: string,
    numeroFactura?: string,
  ): Promise<{ sku: string; nombre: string; antes: number | null; ahora: number }[]> {
    const ALICUOTAS = [0, 2.5, 5, 10.5, 21, 27];
    const porSku = new Map<string, Set<number>>();
    for (const v of verificadas ?? []) {
      const a = Number(v.alicuota);
      if (!v.sku || !ALICUOTAS.includes(a) || !['impresa', 'elegida'].includes(v.origen)) continue;
      if (!porSku.has(v.sku)) porSku.set(v.sku, new Set());
      porSku.get(v.sku)!.add(a);
    }
    const unicas = [...porSku.entries()].filter(([, set]) => set.size === 1).map(([sku, set]) => ({ sku, alicuota: [...set][0] }));
    if (!unicas.length) return [];
    const { data: prods } = await this.db.from('productos').select('id, sku, nombre, alicuota_iva').in('sku', unicas.map((u) => u.sku));
    const cambios: { sku: string; nombre: string; antes: number | null; ahora: number }[] = [];
    for (const p of (prods ?? []) as any[]) {
      const nueva = unicas.find((u) => u.sku === p.sku)!.alicuota;
      const antes = p.alicuota_iva != null ? Number(p.alicuota_iva) : null;
      if (antes === nueva) continue;
      const { error } = await this.db.from('productos').update({ alicuota_iva: nueva }).eq('id', p.id);
      if (error) continue;
      cambios.push({ sku: p.sku, nombre: p.nombre, antes, ahora: nueva });
      await this.db.from('auditoria').insert({
        usuario_id: usuarioId ?? null,
        accion: 'producto_alicuota_iva',
        entidad: 'producto',
        entidad_id: p.id,
        datos_antes: { alicuotaIva: antes },
        datos_despues: { alicuotaIva: nueva, desde: 'factura_compra', factura: numeroFactura ?? null },
      }).then(() => null, () => null);
    }
    return cambios;
  }

  // Calcula los renglones {sku, costo, precio} para la regla de oro. Solo lee la OC
  // (no escribe): la escritura la hace la RPC transaccional junto con la recepción.
  private async itemsPrecioRecepcion(ocId: string, dto: RecibirDto): Promise<{ sku: string; costo: number; precio: number }[]> {
    const { data: oc } = await this.db
      .from('ordenes_compra')
      .select('proveedor_id, items:ordenes_compra_items(costo_unitario, producto:productos(sku, categoria:categorias(margen_sugerido)))')
      .eq('id', ocId)
      .single();
    if (!oc?.proveedor_id) return [];

    const info = new Map<string, { costo: number; margenRubro: number | null }>();
    for (const it of (oc.items ?? []) as any[]) {
      const sku = it.producto?.sku;
      if (sku) info.set(sku, { costo: Number(it.costo_unitario) || 0, margenRubro: it.producto?.categoria?.margen_sugerido ?? null });
    }

    const items: { sku: string; costo: number; precio: number }[] = [];
    for (const r of dto.items ?? []) {
      const i = info.get(r.sku);
      if (!i) continue;
      const costo = r.costo != null && Number(r.costo) > 0 ? Number(r.costo) : i.costo;
      if (!(costo > 0)) continue;
      const margen = margenAplicable(r.margenPct ?? dto.margenPct, i.margenRubro);
      items.push({ sku: r.sku, costo, precio: precioDesdeCosto(costo, margen) });
    }
    return items;
  }

  // Qué remarcación usar para estos productos con este proveedor. Devuelve la
  // aprendida en la última entrada (la que se editó a mano) y, como respaldo, la
  // sugerida del rubro. Con esto la pantalla propone el porcentaje en lugar de
  // pedirlo de nuevo cada vez que entra la misma mercadería.
  async remarcacionDe(proveedorId: string, skus: string[]) {
    const limpios = (skus ?? []).map((s) => String(s ?? '').trim()).filter(Boolean).slice(0, 200);
    if (!limpios.length) return {};

    const { data: prods } = await this.db
      .from('productos')
      .select('id, sku, categoria:categorias(margen_sugerido)')
      .in('sku', limpios);

    const porId = new Map<string, any>(((prods ?? []) as any[]).map((p) => [p.id, p]));
    let aprendidas: any[] = [];
    if (proveedorId && porId.size) {
      const { data } = await this.db
        .from('proveedor_productos')
        .select('producto_id, margen_pct, ultimo_costo')
        .eq('proveedor_id', proveedorId)
        .in('producto_id', [...porId.keys()]);
      aprendidas = data ?? [];
    }
    const porProducto = new Map<string, any>(aprendidas.map((a) => [a.producto_id, a]));

    const salida: Record<string, { margenPct: number | null; margenRubro: number | null; ultimoCosto: number | null }> = {};
    for (const p of (prods ?? []) as any[]) {
      const a = porProducto.get(p.id);
      salida[p.sku] = {
        margenPct: a?.margen_pct != null ? Number(a.margen_pct) : null,
        margenRubro: p.categoria?.margen_sugerido != null ? Number(p.categoria.margen_sugerido) : null,
        ultimoCosto: a?.ultimo_costo != null ? Number(a.ultimo_costo) : null,
      };
    }
    return salida;
  }

  // ---------- resumen (KPIs) ----------
  async resumen() {
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const [ocs, sug, facturas, remitosAPagar] = await Promise.all([
      this.db.from('ordenes_compra').select('estado, total, creado_en'),
      this.db.from('sugerencias_compra').select('sku'),
      this.db.from('facturas_proveedor').select('monto, estado'),
      // lo que quedó a pagar con un remito, sin factura (Sumar mercadería por remito, 3/12/2026)
      this.db.from('remitos').select('pago_monto').eq('pago_forma', 'a_pagar').is('factura_id', null).neq('estado', 'anulado'),
    ]);
    const o = (ocs.data ?? []) as any[];
    const compradoMes = o
      .filter((x) => !['borrador', 'cancelada'].includes(x.estado) && new Date(x.creado_en) >= inicioMes)
      .reduce((s, x) => s + Number(x.total), 0);
    const deuda = ((facturas.data ?? []) as any[])
      .filter((f) => f.estado !== 'pagada')
      .reduce((s, f) => s + Number(f.monto), 0)
      + ((remitosAPagar?.data ?? []) as any[]).reduce((s, r) => s + (Number(r.pago_monto) || 0), 0);
    return {
      compradoMes: Math.round(compradoMes),
      pendientesAprobacion: o.filter((x) => x.estado === 'pendiente_aprobacion').length,
      porRecibir: o.filter((x) => ['aprobada', 'enviada', 'recibida_parcial'].includes(x.estado)).length,
      sugerencias: (sug.data ?? []).length,
      deudaProveedores: Math.round(deuda),
    };
  }

  // ---------- proveedores CRUD ----------
  async crearProveedor(dto: any) {
    if (!dto.razonSocial?.trim()) throw new BadRequestException('La razón social es obligatoria');
    const { data, error } = await this.db
      .from('proveedores')
      .insert({
        razon_social: dto.razonSocial.trim(),
        cuit: dto.cuit || null,
        condicion_pago: dto.condicionPago || null,
        lead_time_dias: Number(dto.leadTimeDias) || 7,
        lead_time_confirmado: dto.leadTimeConfirmado === true && Number(dto.leadTimeDias) > 0,
        email: dto.email || null,
        telefono: dto.telefono || null,
      })
      .select('id')
      .single();
    if (error) {
      throw new BadRequestException(error.code === '23505' ? 'Ya existe un proveedor con ese CUIT' : error.message);
    }
    return { id: data.id };
  }

  async editarProveedor(id: string, dto: any) {
    const cambios: Record<string, any> = {};
    if (dto.razonSocial !== undefined) cambios.razon_social = dto.razonSocial;
    if (dto.cuit !== undefined) cambios.cuit = dto.cuit || null;
    if (dto.condicionPago !== undefined) cambios.condicion_pago = dto.condicionPago;
    if (dto.leadTimeDias !== undefined) cambios.lead_time_dias = Number(dto.leadTimeDias) || 7;
    // "plazo confirmado con el proveedor" se tilda a mano: guardar el formulario
    // no confirma solo el 7 por defecto (requisito para comprarle, 1/10/2026)
    if (dto.leadTimeConfirmado !== undefined) cambios.lead_time_confirmado = dto.leadTimeConfirmado === true;
    if (dto.email !== undefined) cambios.email = dto.email;
    if (dto.telefono !== undefined) cambios.telefono = dto.telefono;
    if (dto.activo !== undefined) cambios.activo = dto.activo;
    if (!Object.keys(cambios).length) return { ok: true };
    const { error } = await this.db.from('proveedores').update(cambios).eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // ---------- el pedido a proveedor a medio cargar (4/11/2026) ----------
  // «Cargamos un montón de cosas que queríamos pedir y se nos borraron»: las
  // cantidades vivían solo en el navegador hasta «Enviar a aprobación», y una
  // recarga las perdía. Ahora cada cambio se guarda acá, por proveedor y
  // sucursal, y lo ve cualquiera desde cualquier computadora. Al crear la
  // orden se borra (ver crear()).
  async borradorPedido(proveedorId: string, sucursalId: string) {
    const vacio = { items: {} as Record<string, number>, renglones: [] as any[], actualizadoEn: null, actualizadoPor: null };
    if (!proveedorId || !sucursalId) return vacio;
    const { data, error } = await this.db
      .from('pedidos_proveedor_borradores')
      .select('items, actualizado_en, autor:usuarios!pedidos_proveedor_borradores_actualizado_por_fkey(nombre)')
      .eq('proveedor_id', proveedorId)
      .eq('sucursal_id', sucursalId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) return vacio;
    const items = normalizarBorradorPedido(data.items);
    const skus = Object.keys(items);
    if (!skus.length) return vacio;
    // con nombre y costo, para que la nota de pedido se arme aunque el renglón
    // no esté en pantalla (la lista muestra solo lo que hay que reponer)
    const { data: prods } = await this.db.from('productos').select('id, sku, nombre').in('sku', skus);
    const ids = ((prods ?? []) as any[]).map((p) => p.id);
    const { data: pps } = ids.length
      ? await this.db.from('proveedor_productos').select('producto_id, ultimo_costo, codigo_proveedor').eq('proveedor_id', proveedorId).in('producto_id', ids)
      : { data: [] as any[] };
    const ppDe = new Map(((pps ?? []) as any[]).map((x) => [x.producto_id, x]));
    const renglones = ((prods ?? []) as any[]).map((p) => ({
      sku: p.sku,
      nombre: p.nombre,
      cantidad: items[p.sku],
      costo: ppDe.get(p.id)?.ultimo_costo != null ? Number(ppDe.get(p.id).ultimo_costo) : null,
      codigoProveedor: ppDe.get(p.id)?.codigo_proveedor ?? null,
    }));
    return { items, renglones, actualizadoEn: data.actualizado_en, actualizadoPor: (data as any).autor?.nombre ?? null };
  }

  async guardarBorradorPedido(proveedorId: string, sucursalId: string, crudo: unknown, usuarioId?: string) {
    if (!proveedorId || !sucursalId) throw new BadRequestException('Falta el proveedor o la sucursal');
    const items = normalizarBorradorPedido(crudo);
    if (!Object.keys(items).length) {
      const { error } = await this.db.from('pedidos_proveedor_borradores').delete().eq('proveedor_id', proveedorId).eq('sucursal_id', sucursalId);
      if (error) throw new BadRequestException(error.message);
      return { guardado: true, vacio: true };
    }
    const { data, error } = await this.db
      .from('pedidos_proveedor_borradores')
      .upsert(
        { proveedor_id: proveedorId, sucursal_id: sucursalId, items, actualizado_por: usuarioId ?? null, actualizado_en: new Date().toISOString() },
        { onConflict: 'proveedor_id,sucursal_id' },
      )
      .select('actualizado_en')
      .single();
    if (error) throw new BadRequestException(error.message);
    return { guardado: true, vacio: false, actualizadoEn: data.actualizado_en, productos: Object.keys(items).length };
  }

  // ---------- nota de pedido sin proveedor (10/11/2026) ----------
  // Se arma con lo que hace falta y el proveedor se decide después, renglón
  // por renglón (Don Satur está en la lista de Clan pero a veces se le compra a
  // Distri Sur), o se exporta tal cual. Ver nota-pedido.ts.
  private readonly camposNota = `id, numero, titulo, sucursal_id, renglones, estado, creada_en, actualizada_en,
    sucursal:sucursales(nombre),
    autor:usuarios!notas_pedido_creada_por_fkey(nombre),
    editor:usuarios!notas_pedido_actualizada_por_fkey(nombre)`;

  private notaParaPantalla(n: any) {
    return {
      id: n.id, numero: n.numero, titulo: n.titulo ?? null, sucursalId: n.sucursal_id, sucursal: n.sucursal?.nombre ?? null,
      renglones: (Array.isArray(n.renglones) ? n.renglones : []) as RenglonNota[], estado: n.estado,
      creadaEn: n.creada_en, creadaPor: n.autor?.nombre ?? null, actualizadaEn: n.actualizada_en, actualizadaPor: n.editor?.nombre ?? null,
    };
  }

  // Lo que falta en la sucursal, de todo el catálogo, con el sugerido de
  // siempre y quién lo vende; con `q`, el buscador (todo, falte o no).
  async faltantesNota(sucursalId: string, q?: string) {
    if (!sucursalId) throw new BadRequestException('Falta la sucursal');
    const busca = String(q ?? '').trim();
    const { data, error } = await this.db.rpc('faltantes_sucursal', {
      p_sucursal: sucursalId, p_q: busca || null, p_dias_venta: DIAS_VENTA, p_dias_cobertura: DIAS_COBERTURA,
      p_dias_urgente: DIAS_URGENTE, p_solo_faltantes: !busca, p_limite: busca ? 40 : 300,
    });
    if (error) throw new BadRequestException(error.message);
    const filas = (data ?? []) as any[];
    return {
      total: filas.length ? Number(filas[0].total) : 0,
      items: filas.map((r) => ({
        sku: r.sku, nombre: r.nombre, costo: r.costo != null ? Number(r.costo) : null,
        stock: Number(r.stock ?? 0), minimo: Number(r.minimo ?? 0), porDia: Number(r.por_dia ?? 0),
        diasDeStock: r.dias_de_stock != null ? Number(r.dias_de_stock) : null,
        sugerido: Number(r.sugerido ?? 0), urgente: !!r.urgente, proveedores: r.proveedores ?? null,
      })),
    };
  }

  // las abiertas y las últimas cerradas (para ver a qué orden fue cada renglón)
  async notasPedido() {
    const [abiertas, cerradas] = await Promise.all([
      this.db.from('notas_pedido').select(this.camposNota).eq('estado', 'abierta').order('actualizada_en', { ascending: false }).order('id').limit(100),
      this.db.from('notas_pedido').select(this.camposNota).eq('estado', 'cerrada').order('actualizada_en', { ascending: false }).order('id').limit(10),
    ]);
    if (abiertas.error) throw new BadRequestException(abiertas.error.message);
    if (cerradas.error) throw new BadRequestException(cerradas.error.message);
    return [...(abiertas.data ?? []), ...(cerradas.data ?? [])].map((n) => this.notaParaPantalla(n));
  }

  private async notaAbierta(id: string) {
    const { data, error } = await this.db.from('notas_pedido').select(this.camposNota).eq('id', id).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException('No existe esa nota de pedido');
    if ((data as any).estado !== 'abierta') throw new BadRequestException('Esa nota de pedido ya está cerrada');
    return data as any;
  }

  // Se guarda sola desde la pantalla: sin id la crea; con id la actualiza.
  async guardarNotaPedido(dto: { id?: string; sucursalId?: string; titulo?: string; renglones?: unknown }, usuarioId?: string) {
    const titulo = String(dto.titulo ?? '').trim().slice(0, 120) || null;
    const ahora = new Date().toISOString();
    if (dto.id) {
      const actual = await this.notaAbierta(dto.id);
      const renglones = normalizarRenglonesNota(dto.renglones, actual.renglones ?? []);
      const cambios: Record<string, any> = { titulo, renglones, actualizada_por: usuarioId ?? null, actualizada_en: ahora };
      // la sucursal se cambia mientras no haya nada asignado (las órdenes ya salieron para una)
      if (dto.sucursalId && !renglones.some((r) => r.ordenCompraId)) cambios.sucursal_id = dto.sucursalId;
      const { data, error } = await this.db.from('notas_pedido').update(cambios).eq('id', dto.id).eq('estado', 'abierta').select(this.camposNota).single();
      if (error) throw new BadRequestException(error.message);
      return this.notaParaPantalla(data);
    }
    if (!dto.sucursalId) throw new BadRequestException('Falta la sucursal');
    const { data, error } = await this.db.from('notas_pedido').insert({
      sucursal_id: dto.sucursalId, titulo, renglones: normalizarRenglonesNota(dto.renglones),
      creada_por: usuarioId ?? null, actualizada_por: usuarioId ?? null,
    }).select(this.camposNota).single();
    if (error) throw new BadRequestException(error.message);
    return this.notaParaPantalla(data);
  }

  // Asignar el proveedor: lo elegido (o todo lo que falta) se vuelve una orden
  // de compra de siempre, a aprobación del dueño. La nota queda con el número.
  async asignarProveedorNota(id: string, dto: { proveedorId?: string; skus?: string[] }, usuarioId?: string) {
    if (!dto.proveedorId) throw new BadRequestException('Elegí el proveedor');
    const nota = await this.notaAbierta(id);
    const renglones: RenglonNota[] = Array.isArray(nota.renglones) ? nota.renglones : [];
    const van = renglonesParaAsignar(renglones, dto.skus);
    if (!van.length) throw new BadRequestException('No hay renglones sin proveedor para asignar');
    const { data: prov } = await this.db.from('proveedores').select('id, razon_social').eq('id', dto.proveedorId).maybeSingle();
    if (!prov) throw new BadRequestException('No existe ese proveedor');
    const { ordenCompraId } = await this.crear(
      { proveedorId: dto.proveedorId, sucursalId: nota.sucursal_id, items: van.map((r) => ({ sku: r.sku, cantidad: r.cantidad })), usuarioId,
        observaciones: `Nota de pedido N.º ${nota.numero}${nota.titulo ? ` · ${nota.titulo}` : ''}` },
      { conservarBorrador: true },
    );
    const { data: oc } = await this.db.from('ordenes_compra').select('numero').eq('id', ordenCompraId).maybeSingle();
    const ordenNumero = oc?.numero != null ? Number(oc.numero) : null;
    const marcados = marcarAsignados(renglones, van.map((r) => r.sku), {
      proveedorId: prov.id, proveedor: prov.razon_social, ordenCompraId: String(ordenCompraId), ordenNumero,
    });
    const { data, error } = await this.db.from('notas_pedido').update({
      renglones: marcados, estado: notaCompleta(marcados) ? 'cerrada' : 'abierta', actualizada_por: usuarioId ?? null, actualizada_en: new Date().toISOString(),
    }).eq('id', id).select(this.camposNota).single();
    if (error) throw new BadRequestException(`La orden ${ordenNumero ?? ''} se creó, pero no pude marcar la nota: ${error.message}`);
    return { ordenCompraId, ordenNumero, proveedor: prov.razon_social, renglones: van.length, nota: this.notaParaPantalla(data) };
  }

  // Borrar la nota: lo que ya es una orden sigue su camino (se maneja en Órdenes).
  async anularNotaPedido(id: string, usuarioId?: string) {
    await this.notaAbierta(id);
    const { error } = await this.db.from('notas_pedido').update({ estado: 'anulada', actualizada_por: usuarioId ?? null, actualizada_en: new Date().toISOString() }).eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { anulada: true };
  }

  // ---------- parecidos (4/11/2026) ----------
  // «No tengo stock de puré de tomate La Campagnola, pero por ahí tengo Zika…
  // no tengo azúcar por 500 gramos, pero por ahí tengo por un kilo»: antes de
  // pedir, qué hay de lo mismo —otra marca, otro tamaño— y cuánto en cada
  // sucursal. La familia sale del nombre (ver parecidos.ts). Con `q` la persona
  // busca otra cosa a mano en todo el catálogo.
  async parecidos(sku: string, opts: { q?: string; proveedorId?: string } = {}) {
    const { data: base } = await this.db.from('productos').select('id, sku, nombre').eq('sku', String(sku ?? '')).maybeSingle();
    if (!base) throw new BadRequestException('No existe ese producto');
    const q = normalizarNombre(opts.q ?? '').replace(/[%_,()]/g, ' ').trim();
    const prefijo = prefijoDeFamilia(base.nombre);

    let consulta = this.db.from('productos').select('id, sku, nombre, costo').eq('activo', true).neq('id', base.id);
    if (q) {
      for (const palabra of q.split(' ').filter(Boolean).slice(0, 5)) consulta = consulta.ilike('nombre_normalizado', `%${palabra}%`);
    } else if (prefijo) {
      consulta = consulta.ilike('nombre_normalizado', `${prefijo}%`);
    }
    const { data: encontrados, error } = q || prefijo ? await consulta.order('nombre').limit(300) : { data: [] as any[], error: null };
    if (error) throw new BadRequestException(error.message);
    const prods = (encontrados ?? []) as any[];
    const ids = prods.map((p) => p.id);

    const [stocks, sucursales, vinculos] = await Promise.all([
      enLotes<any>([base.id, ...ids], (lote) => this.db.from('stock').select('producto_id, sucursal_id, cantidad').in('producto_id', lote)),
      this.db.from('sucursales').select('id, nombre').order('nombre').then((r) => (r.data ?? []) as any[]),
      ids.length
        ? enLotes<any>(ids, (lote) => this.db.from('proveedor_productos').select('producto_id, proveedor:proveedores(id, razon_social, rubro)').in('producto_id', lote))
        : Promise.resolve([] as any[]),
    ]);

    const stockDe = new Map<string, { sucursalId: string; cantidad: number }[]>();
    for (const s of stocks as any[]) {
      const lista = stockDe.get(s.producto_id) ?? [];
      lista.push({ sucursalId: s.sucursal_id, cantidad: Number(s.cantidad) || 0 });
      stockDe.set(s.producto_id, lista);
    }
    const total = (id: string) => (stockDe.get(id) ?? []).reduce((t, s) => t + Math.max(0, s.cantidad), 0);
    // quién lo vende, sin «Proveedores varios» (no es un proveedor de verdad)
    const provDe = new Map<string, { id: string; nombre: string }[]>();
    for (const v of vinculos as any[]) {
      if (!v.proveedor || v.proveedor.rubro === 'varios') continue;
      const lista = provDe.get(v.producto_id) ?? [];
      lista.push({ id: v.proveedor.id, nombre: v.proveedor.razon_social });
      provDe.set(v.producto_id, lista);
    }

    const items = ordenarParecidos(prods.map((p) => ({
      sku: p.sku as string,
      nombre: p.nombre as string,
      costo: p.costo != null ? Number(p.costo) : null,
      tamano: tamanoDe(p.nombre)?.texto ?? null,
      ...compararNombres(base.nombre, p.nombre),
      stock: stockDe.get(p.id) ?? [],
      stockTotal: total(p.id),
      proveedores: (provDe.get(p.id) ?? []).map((x) => x.nombre),
      enEsteProveedor: !!opts.proveedorId && (provDe.get(p.id) ?? []).some((x) => x.id === opts.proveedorId),
    })));

    return {
      base: { sku: base.sku, nombre: base.nombre, tamano: tamanoDe(base.nombre)?.texto ?? null, stock: stockDe.get(base.id) ?? [], stockTotal: total(base.id) },
      familia: q || prefijo,
      items,
      sucursales,
    };
  }

  // ---------- órdenes de pago (cuentas a pagar) ----------
  async deudaProveedores() {
    const { data, error } = await this.db
      .from('facturas_proveedor')
      .select('id, numero, tipo, monto, monto_pagado, vencimiento, fecha_pago, forma_pago, estado, creado_en, espera_nc, espera_nc_motivo, proveedor:proveedores(id, razon_social)')
      .not('estado', 'in', '("pagada","en_pago","anulada")')
      .order('vencimiento', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    const porProv = new Map<string, any>();
    for (const f of (data ?? []) as any[]) {
      const id = f.proveedor?.id ?? 'sin';
      const acc = porProv.get(id) ?? { proveedor: f.proveedor, total: 0, facturas: [] };
      // deuda real: saldo pendiente (monto - pagos parciales); las NC restan
      const saldo = Math.max(Number(f.monto) - Number(f.monto_pagado || 0), 0) * (f.tipo === 'nota_credito' ? -1 : 1);
      acc.total += saldo;
      acc.facturas.push({ id: f.id, numero: f.numero, tipo: f.tipo, monto: Math.abs(saldo), vencimiento: f.vencimiento, fechaPago: f.fecha_pago ?? null, formaPago: f.forma_pago ?? null, estado: f.estado, esperaNc: !!f.espera_nc, esperaNcMotivo: f.espera_nc_motivo ?? null });
      porProv.set(id, acc);
    }
    return [...porProv.values()].map((p) => ({ ...p, total: Math.round(p.total) })).sort((a, b) => b.total - a.total);
  }

  // Detalle completo de una factura de proveedor: encabezado + desglose fiscal +
  // los renglones del remito de esa entrada. Para poder abrirla y revisarla.
  async facturaDetalle(id: string) {
    const { data: f, error } = await this.db
      .from('facturas_proveedor')
      .select('id, numero, tipo, letra, monto, monto_pagado, neto, iva, percepcion_iva, percepcion_iibb, impuestos_internos, otros_impuestos, fecha_emision, vencimiento, fecha_pago, forma_pago, estado, empresa, categoria_gasto, condicion_venta, archivo_url, notas, creado_en, remito_id, oc_id, espera_nc, espera_nc_motivo, nc_id, cargada_por, compra_eventual, cargador:usuarios!facturas_proveedor_cargada_por_fkey(nombre), proveedor:proveedores(razon_social, cuit)')
      .eq('id', id)
      .single();
    if (error) throw new BadRequestException(error.message);

    // pagos parciales registrados sobre esta factura
    const { data: pagos } = await this.db
      .from('facturas_proveedor_pagos')
      .select('monto, medio, nota, fecha, creado_en')
      .eq('factura_id', id)
      .order('fecha', { ascending: true })
      .order('creado_en', { ascending: true });

    // comprobante original: URL firmada temporal (el bucket es privado)
    let comprobanteUrl: string | null = null;
    if (f.archivo_url) {
      const { data: firma } = await this.db.storage.from('comprobantes').createSignedUrl(f.archivo_url, 3600);
      comprobanteUrl = firma?.signedUrl ?? null;
    }
    (f as any).pagos = pagos ?? [];
    (f as any).comprobanteUrl = comprobanteUrl;
    (f as any).saldo = Math.max(Number(f.monto) - Number((f as any).monto_pagado || 0), 0);
    let items: any[] = [];
    if (f.remito_id) {
      const { data: ri } = await this.db
        .from('remitos_items')
        .select('cantidad, lote, vencimiento, producto:productos(sku, nombre, costo)')
        .eq('remito_id', f.remito_id);
      items = ((ri ?? []) as any[]).map((x) => ({
        sku: x.producto?.sku ?? null,
        nombre: x.producto?.nombre ?? '(producto eliminado)',
        cantidad: Number(x.cantidad),
        costo: x.producto?.costo != null ? Number(x.producto.costo) : null,
        lote: x.lote ?? null,
        vencimiento: x.vencimiento ?? null,
      }));
    }
    // RENGLONES (18/11/2026): lo que entró al stock con esta factura, para corregirlo.
    // Se corrigen solo si la factura es la entrada (orden directa y sin otra factura).
    let renglones: any[] = [];
    let corregible = false;
    if (f.oc_id) {
      const [{ data: oc }, { data: otras }, { data: oi }] = await Promise.all([
        this.db.from('ordenes_compra').select('origen').eq('id', f.oc_id).maybeSingle(),
        this.db.from('facturas_proveedor').select('id').eq('oc_id', f.oc_id).neq('id', id).neq('estado', 'anulada'),
        this.db.from('ordenes_compra_items').select('producto_id, cantidad_recibida, costo_unitario, producto:productos(sku, nombre)').eq('oc_id', f.oc_id),
      ]);
      corregible = (oc as any)?.origen === 'directa' && !(otras ?? []).length && f.estado !== 'anulada';
      renglones = ((oi ?? []) as any[])
        .map((x) => ({
          productoId: x.producto_id,
          sku: x.producto?.sku ?? null,
          nombre: x.producto?.nombre ?? '(producto eliminado)',
          cantidad: Number(x.cantidad_recibida ?? 0),
          costo: Number(x.costo_unitario ?? 0),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }
    // la lectura con la que se cargó (mismo archivo): «Corregir en la carga», aunque ya no esté en la bandeja (20/11/2026)
    let lecturaId: string | null = null;
    if (corregible && f.archivo_url) {
      const { data: lec } = await this.db.from('lecturas_comprobante').select('id')
        .eq('resultado->>archivoUrl', f.archivo_url).eq('estado', 'listo').order('creado_en', { ascending: false }).limit(1).maybeSingle();
      lecturaId = (lec as any)?.id ?? null;
    }
    return { ...f, items, renglones, corregible, lecturaId };
  }

  // Carga manual completa: facturas de mercadería, GASTOS (sin stock, con
  // categoría) y notas de crédito/débito, con desglose fiscal y multi-empresa.
  async registrarFactura(dto: any, usuarioId?: string) {
    if (!dto.proveedorId || !dto.numero || !(Number(dto.monto) > 0)) {
      throw new BadRequestException('Proveedor, número y monto son obligatorios');
    }
    const tipo = ['factura', 'nota_credito', 'nota_debito'].includes(dto.tipo) ? dto.tipo : 'factura';
    // aviso de duplicado: mismo proveedor + mismo número (no bloquea NC sobre la misma numeración)
    const { data: delProveedor } = await this.db
      .from('facturas_proveedor')
      .select('id, numero')
      .eq('proveedor_id', dto.proveedorId)
      .eq('tipo', tipo)
      .neq('estado', 'anulada')
      .order('creado_en', { ascending: false })
      .limit(2000);
    // el mismo punto de venta y número, aunque esté escrito distinto (11/11/2026)
    const dup = ((delProveedor ?? []) as any[]).filter((x) => mismoNumero(x.numero, dto.numero));
    if (dup?.length && !dto.permitirDuplicado) {
      throw new BadRequestException('Ya existe un comprobante con ese número para este proveedor. Si es correcto, marcá "cargar igual".');
    }
    const n = (v: any) => (v != null && v !== '' ? Number(v) : null);
    const nacePagada = !!dto.pagada && !(tipo === 'factura' && dto.devueltos?.length);
    // cuándo se paga (o se pagó) y cómo (3/12/2026); una nota de crédito no se paga
    const pagoDeLaCarga = tipo === 'nota_credito'
      ? { fecha_pago: null, forma_pago: null }
      : pagoAnotadoEnLaCarga(dto, nacePagada);
    // sin vencimiento: la emisión más el plazo de pago de la ficha del proveedor
    let vencimiento = dto.vencimiento || null;
    if (!vencimiento && tipo !== 'nota_credito' && dto.fechaEmision) {
      const { data: prov } = await this.db.from('proveedores').select('plazo_pago_dias').eq('id', dto.proveedorId).maybeSingle();
      vencimiento = vencimientoPorPlazo(dto.fechaEmision, (prov as any)?.plazo_pago_dias ?? null);
    }
    // sin empresa explícita pero con sucursal: la empresa fiscal sale de ahí
    let empresa = dto.empresa || null;
    if (!empresa && dto.sucursalId) {
      const { data: suc } = await this.db.from('sucursales').select('arca_emisor').eq('id', dto.sucursalId).maybeSingle();
      empresa = (suc as any)?.arca_emisor ?? null;
    }
    const { data, error } = await this.db
      .from('facturas_proveedor')
      .insert({
        proveedor_id: dto.proveedorId,
        numero: String(dto.numero),
        tipo,
        letra: dto.letra || null,
        monto: Number(dto.monto),
        neto: n(dto.neto),
        iva: n(dto.iva),
        percepcion_iva: Number(dto.percepcionIva ?? 0),
        percepcion_iibb: Number(dto.percepcionIibb ?? 0),
        impuestos_internos: Number(dto.impuestosInternos ?? 0),
        otros_impuestos: Number(dto.otros ?? 0),
        fecha_emision: dto.fechaEmision || null,
        vencimiento,
        empresa,
        categoria_gasto: dto.categoriaGasto || null,
        condicion_venta: dto.condicionVenta || null,
        notas: dto.notas || null,
        archivo_url: dto.archivoUrl || null,
        ...(tipo === 'factura' ? esperaDeNotaCredito(dto.devueltos) : {}),
        // la NC dice qué factura libera (la encontró el lector); sin dato, la base
        // libera la más vieja del proveedor que la esperaba
        ...(tipo === 'nota_credito' && dto.ncPara ? { nc_para: String(dto.ncPara) } : {}),
        estado: nacePagada ? 'pagada' : 'pendiente',
        monto_pagado: nacePagada ? Number(dto.monto) : 0,
        ...pagoDeLaCarga,
        cargada_por: usuarioId ?? null,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    // renglones de la factura: alimentan el cruce contra remitos y el detalle
    // si no se guardan, se dice en la respuesta (11/11/2026): antes se tragaba el error
    let renglonesError: string | null = null;
    if (Array.isArray(dto.items) && dto.items.length) {
      renglonesError = await this.guardarItemsFactura(data.id, dto.items).catch((e) => String(e?.message ?? e));
    }
    // la mercadería ya entró con estos remitos (10/11/2026): la factura queda
    // conciliada con ellos, y las diferencias registradas para el reclamo
    let conciliacion: any = null;
    const remitoIds = Array.isArray(dto.remitoIds) ? dto.remitoIds.map(String).filter(Boolean) : [];
    if (remitoIds.length && tipo === 'factura') {
      conciliacion = await this.confirmarConciliacion(data.id, remitoIds, usuarioId).catch((e) => ({ error: e?.message ?? String(e) }));
      // y lo que se recibió con ese comprobante queda cerrado con la factura (1/12/2026)
      if (!conciliacion?.error) {
        await this.recepcion?.cruzarAlCargar({
          facturaId: data.id, proveedorId: dto.proveedorId, numeros: [String(dto.numero)], archivoUrl: dto.archivoUrl ?? null,
          elegidas: Array.isArray(dto.recepcionIds) ? dto.recepcionIds : [], usuarioId: usuarioId ?? null,
        });
      }
    }
    return { ok: true, id: data.id, conciliacion, ...(renglonesError ? { renglonesFacturaError: renglonesError } : {}) };
  }

  // Listado completo con filtros para el back office
  async listarFacturas(q: any) {
    const pagina = Math.max(Number(q.pagina) || 1, 1);
    const porPagina = Math.min(Math.max(Number(q.porPagina) || 50, 1), 200);
    let query = this.db
      .from('facturas_proveedor')
      .select(
        'id, numero, tipo, letra, monto, monto_pagado, neto, iva, percepcion_iva, percepcion_iibb, impuestos_internos, otros_impuestos, fecha_emision, vencimiento, fecha_pago, forma_pago, estado, empresa, categoria_gasto, condicion_venta, archivo_url, notas, creado_en, espera_nc, espera_nc_motivo, cargada_por, cargador:usuarios!facturas_proveedor_cargada_por_fkey(nombre), proveedor:proveedores(id, razon_social)',
        { count: 'exact' },
      );
    if (q.estado === 'vencidas') {
      query = query.not('estado', 'in', '("pagada","anulada")').lt('vencimiento', new Date().toISOString().slice(0, 10));
    } else if (q.estado && q.estado !== 'todas') {
      query = query.eq('estado', q.estado);
    }
    if (q.proveedorId) query = query.eq('proveedor_id', q.proveedorId);
    if (q.empresa) query = query.eq('empresa', q.empresa);
    if (q.tipo) query = query.eq('tipo', q.tipo);
    if (q.categoria === 'mercaderia') query = query.is('categoria_gasto', null);
    else if (q.categoria === 'gastos') query = query.not('categoria_gasto', 'is', null);
    else if (q.categoria) query = query.eq('categoria_gasto', q.categoria);
    if (q.desde) query = query.gte('creado_en', q.desde);
    if (q.hasta) query = query.lte('creado_en', q.hasta + 'T23:59:59');
    if (q.buscar) query = query.ilike('numero', `%${String(q.buscar).trim()}%`);
    if (q.cargadaPor) query = query.eq('cargada_por', String(q.cargadaPor)); // "Mis facturas"
    const orden = ['vencimiento', 'monto', 'creado_en', 'fecha_emision'].includes(q.orden) ? q.orden : 'creado_en';
    query = query.order(orden, { ascending: q.dir === 'asc', nullsFirst: false });
    query = query.range((pagina - 1) * porPagina, pagina * porPagina - 1);

    const { data, count, error } = await query;
    if (error) throw new BadRequestException(error.message);
    const hoy = new Date().toISOString().slice(0, 10);
    const items = ((data ?? []) as any[]).map((f) => ({
      ...f,
      saldo: Math.max(Number(f.monto) - Number(f.monto_pagado || 0), 0),
      vencida: !!f.vencimiento && f.vencimiento < hoy && !['pagada', 'anulada'].includes(f.estado),
    }));
    return { items, total: count ?? items.length, pagina, porPagina };
  }

  // Tablero: cuánto se debe, qué está vencido y qué vence pronto (por empresa)
  async resumenFacturas() {
    const { data, error } = await this.db
      .from('facturas_proveedor')
      .select('tipo, monto, monto_pagado, vencimiento, estado, empresa')
      .not('estado', 'in', '("pagada","anulada")');
    if (error) throw new BadRequestException(error.message);
    const hoy = new Date();
    const d = (dias: number) => new Date(hoy.getTime() + dias * 86400000).toISOString().slice(0, 10);
    const hoyS = hoy.toISOString().slice(0, 10);
    let total = 0, vencido = 0, sem = 0, mes = 0;
    const porEmpresa: Record<string, number> = {};
    for (const f of (data ?? []) as any[]) {
      const saldo = Math.max(Number(f.monto) - Number(f.monto_pagado || 0), 0) * (f.tipo === 'nota_credito' ? -1 : 1);
      total += saldo;
      const emp = f.empresa || 'sin_asignar';
      porEmpresa[emp] = (porEmpresa[emp] || 0) + saldo;
      if (f.vencimiento) {
        if (f.vencimiento < hoyS) vencido += saldo;
        else if (f.vencimiento <= d(7)) sem += saldo;
        else if (f.vencimiento <= d(30)) mes += saldo;
      }
    }
    const r = (x: number) => Math.round(x);
    return { total: r(total), vencido: r(vencido), venceSemana: r(sem), venceMes: r(mes), porEmpresa: Object.fromEntries(Object.entries(porEmpresa).map(([k, v]) => [k, r(v)])) };
  }

  // Edición del encabezado y el desglose fiscal (con auditoría)
  async editarFactura(id: string, dto: any, usuarioId?: string) {
    const { data: f } = await this.db.from('facturas_proveedor').select('estado').eq('id', id).maybeSingle();
    if (!f) throw new BadRequestException('Factura inexistente');
    if (f.estado === 'anulada') throw new BadRequestException('La factura está anulada: no se puede editar');
    // la fecha y la forma de pago se corrigen como el resto (3/12/2026); revisadas antes de guardar
    const pagoCorregido = dto.fechaPago !== undefined || dto.formaPago !== undefined
      ? pagoAnotadoEnLaCarga(dto, f.estado === 'pagada')
      : null;
    const n = (v: any) => (v != null && v !== '' ? Number(v) : null);
    const cambios: Record<string, any> = {};
    if (dto.numero !== undefined) cambios.numero = String(dto.numero);
    if (dto.letra !== undefined) cambios.letra = dto.letra || null;
    if (dto.monto !== undefined && Number(dto.monto) > 0) cambios.monto = Number(dto.monto);
    for (const [k, col] of [['neto', 'neto'], ['iva', 'iva']] as const) {
      if (dto[k] !== undefined) cambios[col] = n(dto[k]);
    }
    for (const [k, col] of [['percepcionIva', 'percepcion_iva'], ['percepcionIibb', 'percepcion_iibb'], ['impuestosInternos', 'impuestos_internos'], ['otros', 'otros_impuestos']] as const) {
      if (dto[k] !== undefined) cambios[col] = Number(dto[k] ?? 0);
    }
    if (dto.fechaEmision !== undefined) cambios.fecha_emision = dto.fechaEmision || null;
    if (dto.vencimiento !== undefined) cambios.vencimiento = dto.vencimiento || null;
    if (dto.empresa !== undefined) cambios.empresa = dto.empresa || null;
    if (dto.categoriaGasto !== undefined) cambios.categoria_gasto = dto.categoriaGasto || null;
    if (dto.condicionVenta !== undefined) cambios.condicion_venta = dto.condicionVenta || null;
    if (dto.notas !== undefined) cambios.notas = dto.notas || null;
    if (pagoCorregido && dto.fechaPago !== undefined) cambios.fecha_pago = pagoCorregido.fecha_pago;
    if (pagoCorregido && dto.formaPago !== undefined) cambios.forma_pago = pagoCorregido.forma_pago;
    if (!Object.keys(cambios).length) return { ok: true };
    const { error } = await this.db.from('facturas_proveedor').update(cambios).eq('id', id);
    if (error) throw new BadRequestException(error.message);
    await this.db.from('auditoria').insert({ usuario_id: usuarioId ?? null, accion: 'editar_factura_proveedor', entidad: 'facturas_proveedor', entidad_id: id, datos_despues: { campos: Object.keys(cambios) } });
    return { ok: true };
  }

  // ---- Solicitudes de cambio sobre facturas (backoffice → dueño) ----
  // Quien carga no edita ni anula: pide el cambio con motivo, queda pendiente, y un
  // dueño (Juan Pablo) lo aprueba o rechaza por sistema. Al aprobar se aplica con
  // la misma lógica que la edición directa. Todo queda trazado: quién pidió,
  // quién resolvió, cuándo, y la auditoría de la edición resultante.
  async solicitarCambioFactura(facturaId: string, dto: { cambios?: Record<string, any>; motivo?: string; tipo?: 'editar' | 'anular' | 'renglones' }, usuarioId?: string) {
    const { data: f } = await this.db.from('facturas_proveedor').select('id, numero, estado, proveedor:proveedores(razon_social)').eq('id', facturaId).maybeSingle();
    if (!f) throw new BadRequestException('Factura inexistente');
    if (f.estado === 'anulada') throw new BadRequestException('La factura está anulada');
    // 'renglones' (18/11/2026): corregir lo que entró (cantidad, costo, producto, sacar o agregar)
    const tipo = dto.tipo === 'anular' ? 'anular' : dto.tipo === 'renglones' ? 'renglones' : 'editar';
    const cambios = tipo === 'anular'
      ? {}
      : tipo === 'renglones'
        ? { renglones: Array.isArray(dto.cambios?.renglones) ? dto.cambios!.renglones : [] }
        : Object.fromEntries(Object.entries(dto.cambios ?? {}).filter(([, v]) => v !== undefined));
    if (tipo === 'editar' && !Object.keys(cambios).length) throw new BadRequestException('No hay ningún cambio pedido');
    if (tipo === 'renglones' && !(cambios as any).renglones.length) throw new BadRequestException('No hay ningún renglón para corregir');
    const motivo = String(dto.motivo ?? '').trim();
    if (!motivo) throw new BadRequestException('Indique el motivo del cambio');
    // una sola pendiente por factura y tipo: si ya hay, se actualiza
    const { data: prev } = await this.db.from('facturas_proveedor_cambios').select('id').eq('factura_id', facturaId).eq('tipo', tipo).eq('estado', 'pendiente').maybeSingle();
    let id: string;
    if (prev?.id) {
      await this.db.from('facturas_proveedor_cambios').update({ cambios, motivo, solicitado_por: usuarioId ?? null, creado_en: new Date().toISOString() }).eq('id', prev.id);
      id = prev.id;
    } else {
      const { data, error } = await this.db.from('facturas_proveedor_cambios').insert({ factura_id: facturaId, solicitado_por: usuarioId ?? null, cambios, motivo, tipo }).select('id').single();
      if (error) throw new BadRequestException(error.message);
      id = data.id;
    }
    // aviso a los dueños (campanita): Juan Pablo aprueba
    const { data: duenos } = await this.db.from('usuarios').select('id').eq('rol', 'dueno').eq('activo', true);
    const { data: quien } = usuarioId ? await this.db.from('usuarios').select('nombre').eq('id', usuarioId).maybeSingle() : { data: null as any };
    const prov = (f as any).proveedor?.razon_social ?? '';
    const titulo = tipo === 'anular' ? `Pide anular la factura ${f.numero} (${prov})`
      : tipo === 'renglones' ? `Pide corregir renglones de la factura ${f.numero} (${prov})`
      : `Pide cambiar la factura ${f.numero} (${prov})`;
    const detalle = [
      `Lo pide ${quien?.nombre ?? 'un usuario'}.`,
      `Motivo: ${motivo}`,
      tipo === 'editar' ? `Cambia: ${Object.keys(cambios).map(campoDeFactura).join(', ')}.` : tipo === 'renglones' ? `Cambia ${cuantos((cambios as any).renglones.length, 'renglón', 'renglones')}.` : null,
      'Se aprueba en Facturas de compra → Cambios pendientes.',
    ].filter(Boolean).join('\n');
    for (const d of (duenos ?? []) as any[]) {
      await this.db.from('alertas_internas').insert({ para_usuario: d.id, tipo: 'cambio_factura', titulo, detalle, referencia: { facturaId, solicitudId: id } }).then(() => null, () => null);
    }
    return { ok: true, id, estado: 'pendiente' };
  }

  async listarCambiosFactura(q: { estado?: string; facturaId?: string } = {}) {
    let query = this.db
      .from('facturas_proveedor_cambios')
      .select('id, factura_id, tipo, cambios, motivo, estado, respuesta, creado_en, resuelto_en, solicitante:usuarios!facturas_proveedor_cambios_solicitado_por_fkey(nombre), resolutor:usuarios!facturas_proveedor_cambios_resuelto_por_fkey(nombre), factura:facturas_proveedor(numero, letra, tipo, monto, estado, proveedor:proveedores(razon_social))')
      .order('creado_en', { ascending: false })
      .limit(200);
    if (q.estado) query = query.eq('estado', q.estado);
    if (q.facturaId) query = query.eq('factura_id', q.facturaId);
    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async resolverCambioFactura(id: string, decision: 'aprobar' | 'rechazar', respuesta: string | undefined, usuarioId?: string) {
    const { data: c } = await this.db.from('facturas_proveedor_cambios').select('id, factura_id, tipo, cambios, motivo, estado, solicitado_por, factura:facturas_proveedor(numero)').eq('id', id).maybeSingle();
    if (!c) throw new BadRequestException('Solicitud inexistente');
    if (c.estado !== 'pendiente') throw new BadRequestException(`La solicitud ya está ${c.estado}`);
    if (decision === 'aprobar') {
      if (c.tipo === 'anular') await this.anularFactura(c.factura_id, [c.motivo, respuesta ? `aprobada: ${respuesta}` : 'aprobada'].filter(Boolean).join(' · '), usuarioId);
      else if (c.tipo === 'renglones') await this.corregirRenglonesFactura(c.factura_id, { renglones: (c.cambios as any)?.renglones ?? [], motivo: `${c.motivo ?? 'pedido'} (aprobado${respuesta ? `: ${respuesta}` : ''})` }, usuarioId);
      else await this.editarFactura(c.factura_id, c.cambios ?? {}, usuarioId);
    }
    const estado = decision === 'aprobar' ? 'aprobada' : 'rechazada';
    const { error } = await this.db.from('facturas_proveedor_cambios').update({ estado, resuelto_por: usuarioId ?? null, resuelto_en: new Date().toISOString(), respuesta: respuesta || null }).eq('id', id).eq('estado', 'pendiente');
    if (error) throw new BadRequestException(error.message);
    // aviso al que lo pidió
    if (c.solicitado_por) {
      const numero = (c as any).factura?.numero ?? '';
      await this.db.from('alertas_internas').insert({
        para_usuario: c.solicitado_por,
        tipo: 'cambio_factura',
        titulo: `${estado === 'aprobada' ? 'Aprobado' : 'Rechazado'}: ${c.tipo === 'anular' ? 'anulación' : c.tipo === 'renglones' ? 'corrección de renglones' : 'cambio'} de la factura ${numero}`,
        detalle: respuesta || (estado === 'aprobada' ? 'El cambio ya está aplicado.' : 'Sin detalle.'),
        referencia: { facturaId: c.factura_id, solicitudId: id },
      }).then(() => null, () => null);
    }
    return { ok: true, estado };
  }

  // ANULAR FACTURA (9/11/2026, Leandro: «agregale un botón que diga anular
  // factura, siempre»). Anulación lógica: nunca se borra, queda trazable. Y lo
  // que la factura sumó al stock VUELVE: antes solo cambiaba el estado y la
  // mercadería quedaba sumada (La Serenísima 06376-00001075, cargada dos veces).
  //  · Se anula cualquier factura, salvo la que tiene pagos cargados (primero se
  //    anula el pago) o está en una orden de pago. La «pagada» de contado sin
  //    pagos cargados sí se anula.
  //  · El stock: los movimientos de su entrada (la OC directa que nació con
  //    ella), sumados por producto y sucursal, salen con un ajuste en negativo.
  //    Si la OC es de un pedido (recibida contra la orden) o la comparte otra
  //    factura, no se adivina: se avisa que el stock se ajusta desde Stock.
  // 18/11/2026 (Leandro: «que eso conlleve a retirar del stock, y la factura y en
  // administración, todo lo que se ingresó»): la anulación es UNA transacción en la base
  // (anular_factura_proveedor, db/migracion-anular-factura-completa.sql). Además del stock:
  //  · el costo y el precio de venta que puso la factura vuelven a los de antes, salvo que
  //    otra compra o alguien los haya cambiado después (eso se dice, no se pisa);
  //  · sale del historial de compras, de cuentas a pagar, de la deuda con el proveedor y del
  //    libro IVA (estado «anulada»);
  //  · el stock nunca queda negativo: lo ya vendido se dice en «sinRestar»;
  //  · si la mercadería entró con el remito de la pistola, el remito vuelve a esperar su
  //    factura y el stock no se toca (lo contó el depósito).
  // Registrar pagos y anular facturas directo: gerente, dueño o quien tenga el permiso
  // pagar_anular_facturas (Anabella, 25/11/2026). Ver pagar-anular-facturas.ts.
  async exigirPagarAnular(usuario: any) {
    if (!(await pagaYAnulaFacturas(this.db, usuario))) throw new ForbiddenException(NO_PAGA_NI_ANULA);
  }

  async miPermisoFacturas(usuario: any) {
    return { pagaYAnula: await pagaYAnulaFacturas(this.db, usuario) };
  }

  async anularFactura(id: string, motivo: string, usuarioId?: string) {
    const { data, error } = await this.db.rpc('anular_factura_proveedor', {
      p_factura: id, p_motivo: motivo || null, p_usuario: usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const r = (data ?? {}) as any;
    if (r.ya_anulada) return { ok: true, stock: { restadas: [], sinRestar: [], sumadas: [], aviso: null }, costos: [] };
    invalidarAbastecimiento(); // cambió el stock y quizás el costo
    return { ok: true, stock: r.stock ?? { restadas: [], sinRestar: [], aviso: null }, costos: r.costos ?? [], remitosLiberados: r.remitosLiberados ?? 0 };
  }

  // CORREGIR LOS RENGLONES DE UNA FACTURA (18/11/2026, Leandro: «modificar algún ítem de esa
  // factura, retirarlo, lo que fuera»). Cambiar la cantidad, el costo o el producto, sacar un
  // renglón o agregar uno que faltó. La base lo hace todo junto (corregir_renglones_factura):
  // el stock, el costo y el precio de venta se acomodan; lo que se saca o se cambia de producto
  // vuelve a como estaba. El total de la factura no cambia (es el del papel). Acá solo se
  // calcula el precio de venta del costo nuevo, con la misma regla que al recibir.
  async corregirRenglonesFactura(
    facturaId: string,
    dto: { renglones?: { productoId?: string | null; productoNuevoId?: string | null; cantidad: number; costo: number; margenPct?: number | null }[]; motivo?: string },
    usuarioId?: string,
  ) {
    const motivo = String(dto?.motivo ?? '').trim();
    if (!motivo) throw new BadRequestException('Contá por qué se corrige (por ejemplo: «eran 6, no 12»)');
    const renglones = (dto?.renglones ?? []).filter((r) => r && (r.productoId || r.productoNuevoId));
    if (!renglones.length) throw new BadRequestException('No hay renglones para corregir');
    const { data: f } = await this.db.from('facturas_proveedor').select('proveedor_id, compra_eventual').eq('id', facturaId).maybeSingle();
    if (!f) throw new BadRequestException('Factura inexistente');
    const ids = [...new Set(renglones.map((r) => r.productoNuevoId || r.productoId).filter(Boolean) as string[])];
    const [{ data: prods }, { data: margenes }] = await Promise.all([
      this.db.from('productos').select('id, categoria:categorias(margen_sugerido)').in('id', ids),
      this.db.from('proveedor_productos').select('producto_id, margen_pct').eq('proveedor_id', (f as any).proveedor_id).in('producto_id', ids),
    ]);
    const rubro = new Map(((prods ?? []) as any[]).map((p) => [p.id, p.categoria?.margen_sugerido ?? null]));
    const delProveedor = new Map(((margenes ?? []) as any[]).map((m) => [m.producto_id, m.margen_pct ?? null]));
    const { data, error } = await this.db.rpc('corregir_renglones_factura', {
      p_factura: facturaId,
      p_renglones: renglones.map((r) => {
        const destino = r.productoNuevoId || r.productoId!;
        const costo = Number(r.costo);
        return {
          producto_id: r.productoId || null,
          producto_nuevo_id: r.productoNuevoId && r.productoNuevoId !== r.productoId ? r.productoNuevoId : null,
          cantidad: Number(r.cantidad),
          costo,
          // una compra eventual no remarca nada (la base tampoco toca el costo)
          // la remarcación de la carga corregida, si vino; si no, la del proveedor o la del rubro
          precio: (f as any).compra_eventual || !(costo > 0) ? null : precioDesdeCosto(costo, margenAplicable(r.margenPct ?? delProveedor.get(destino), rubro.get(destino))),
        };
      }),
      p_motivo: motivo,
      p_usuario: usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    invalidarAbastecimiento(); // cambió el stock y quizás el costo
    return data;
  }

  // ---- CORREGIR UNA FACTURA YA REGISTRADA DESDE LA CARGA (20/11/2026) ----
  // Leandro: «tenemos que poder modificar una factura ya hecha y que nos damos cuenta
  // que tiene un error». La pantalla de carga avisa que la factura ya está y, en vez de
  // registrarla otra vez, la corrige: compara lo que dice la carga con lo que entró y
  // aplica solo lo distinto (corregir_renglones_factura: stock, costo y precio juntos)
  // más el pie (total, neto, IVA, percepciones). Ver corregir-con-carga.ts.

  /** ¿Se puede corregir desde la carga? Solo la que fue «entrada + factura» (como Corregir renglones). */
  private async corregibleDesdeCarga(f: { id: string; oc_id?: string | null; estado?: string | null }): Promise<{ ok: boolean; motivo?: string }> {
    if (f.estado === 'anulada') return { ok: false, motivo: 'La factura está anulada.' };
    if (!f.oc_id) return { ok: false, motivo: 'Con esta factura no entró mercadería (se cargó para conciliar con un remito): corregí la recepción o el remito.' };
    const [{ data: oc }, { data: otras }] = await Promise.all([
      this.db.from('ordenes_compra').select('origen').eq('id', f.oc_id).maybeSingle(),
      this.db.from('facturas_proveedor').select('id').eq('oc_id', f.oc_id).neq('id', f.id).neq('estado', 'anulada'),
    ]);
    if ((oc as any)?.origen !== 'directa' || (otras ?? []).length) {
      return { ok: false, motivo: 'La mercadería de esta factura entró con una orden de compra o con el remito: corregila desde Facturas de compra → «Corregir renglones».' };
    }
    return { ok: true };
  }

  /** La factura de este proveedor con este número, si ya está registrada (y si se puede corregir desde la carga). */
  async facturaRegistrada(proveedorId: string, numero: string) {
    // siempre un objeto (null suelto llega vacío y el panel no lo puede leer)
    if (!proveedorId || !String(numero ?? '').trim()) return { registrada: null };
    const { data, error } = await this.db.from('facturas_proveedor')
      .select('id, numero, creado_en, estado, oc_id, cargada_por, monto')
      .eq('proveedor_id', proveedorId).eq('tipo', 'factura').neq('estado', 'anulada')
      .order('creado_en', { ascending: false }).limit(2000);
    if (error) throw new BadRequestException(error.message);
    const f = ((data ?? []) as any[]).find((x) => mismoNumero(x.numero, numero));
    if (!f) return { registrada: null };
    const [c, { data: u }] = await Promise.all([
      this.corregibleDesdeCarga(f),
      f.cargada_por ? this.db.from('usuarios').select('nombre').eq('id', f.cargada_por).maybeSingle() : Promise.resolve({ data: null } as any),
    ]);
    return { registrada: { id: f.id, numero: f.numero, creadoEn: f.creado_en, estado: f.estado, monto: Number(f.monto) || 0, cargadaPor: (u as any)?.nombre ?? null, corregible: c.ok, motivo: c.motivo ?? null } };
  }

  /**
   * Corrige la factura registrada con lo que dice la carga. `soloVer`: devuelve qué
   * cambiaría, sin tocar nada (la pantalla lo muestra antes de confirmar). Gerencia y
   * dueños corrigen directo; el resto lo pide y lo aprueba un dueño (como siempre).
   */
  async corregirConCarga(facturaId: string, dto: EntradaDirectaDto & { soloVer?: boolean }, usuario: { sub?: string; rol?: string; roles?: unknown } = {}) {
    const { data: fd } = await this.db.from('facturas_proveedor')
      .select('id, numero, proveedor_id, oc_id, estado, compra_eventual, monto, monto_pagado, neto, iva, percepcion_iva, percepcion_iibb, impuestos_internos, otros_impuestos, letra, fecha_emision, condicion_venta')
      .eq('id', facturaId).maybeSingle();
    const f = fd as any;
    if (!f) throw new BadRequestException('No existe la factura');
    if (dto.proveedorId && dto.proveedorId !== f.proveedor_id) throw new BadRequestException('La carga es de otro proveedor: no corresponde a esta factura');
    if (dto.factura?.numero && !mismoNumero(f.numero, dto.factura.numero)) throw new BadRequestException(`La carga dice ${dto.factura.numero} y la factura registrada es la ${f.numero}`);
    const c = await this.corregibleDesdeCarga(f);
    if (!c.ok) throw new BadRequestException(c.motivo);
    if (!dto.items?.length) throw new BadRequestException('La carga no tiene renglones');
    if (dto.items.some((i) => i.valorizaOc)) throw new BadRequestException('En una corrección no se le pone precio a una entrada vieja: hacelo aparte, desde la entrada a $0');
    if ((dto.devoluciones ?? []).length) throw new BadRequestException('Las devoluciones no se corrigen acá: ajustalas desde Stock');
    const malos: string[] = [];
    dto.items.forEach((i, n) => {
      const cual = i.descripcionLeida?.trim() || i.sku || `renglón ${n + 1}`;
      const cantidad = Number(i.cantidad);
      const costo = Number(i.costo);
      if (!Number.isFinite(cantidad) || cantidad <= 0) malos.push(`${cual}: la cantidad tiene que ser un número mayor a cero`);
      else if (i.costo != null && (!Number.isFinite(costo) || costo < 0)) malos.push(`${cual}: el costo no es un número válido`);
      else if (!i.sku) malos.push(`${cual}: falta elegir a qué producto corresponde`);
    });
    if (malos.length) throw new BadRequestException(malos.length === 1 ? `No pude corregir la factura — ${malos[0]}.` : `No pude corregir la factura. Revisá estos renglones: ${malos.join(' · ')}.`);
    // la cuenta de la carga tiene que cerrar contra el total, como al registrar
    const controlCuenta = dto.factura?.total && Number(dto.factura.total) > 0 ? controlarCuenta(dto.cuenta, Number(dto.factura.total), dto.items) : null;
    if (controlCuenta?.frena) throw new BadRequestException(controlCuenta.frena);

    const fusion = fusionarRenglonesPorSku(dto.items.map((i) => ({ ...i, sku: String(i.sku), cantidad: Number(i.cantidad), costo: esPrecioSimbolico(i.costo) ? 0 : Number(i.costo) || 0 })));
    const idsCarga = await Promise.all(fusion.map((i) => this.productoIdPorSku(i.sku)));
    const { data: oi, error: eOi } = await this.db.from('ordenes_compra_items').select('producto_id, cantidad_recibida, costo_unitario, producto:productos(nombre)').eq('oc_id', f.oc_id);
    if (eOi) throw new BadRequestException(eOi.message);
    const { data: prods } = await this.db.from('productos').select('id, nombre').in('id', [...new Set(idsCarga)]);
    const nombre = new Map(((prods ?? []) as any[]).map((p) => [String(p.id), String(p.nombre)]));
    const renglones = diferenciasConLoRegistrado(
      ((oi ?? []) as any[]).map((x) => ({ productoId: String(x.producto_id), nombre: x.producto?.nombre ?? 'Producto', cantidad: Number(x.cantidad_recibida ?? 0), costo: Number(x.costo_unitario ?? 0) })),
      fusion.map((i, k) => ({
        productoId: String(idsCarga[k]), nombre: nombre.get(String(idsCarga[k])) ?? i.sku, cantidad: Number(i.cantidad), costo: Number(i.costo) || 0,
        margenPct: (i as any).margenPct ?? dto.margenPct ?? null,
      })),
    );
    const enc = diferenciasDeEncabezado(f, dto.factura as any);
    // con pagos (o en una orden de pago) el total no se cambia desde acá: quedaría distinto de lo pagado
    if ('monto' in enc.cambios && (Number(f.monto_pagado) > 0 || f.estado === 'en_pago' || f.estado === 'pagada')) {
      throw new BadRequestException(`La factura ya tiene pagos${f.estado === 'en_pago' ? ' (está en una orden de pago)' : ''}: el total no se cambia desde la carga. Corregí todo lo demás con el total de antes (${'$' + Number(f.monto).toLocaleString('es-AR', { minimumFractionDigits: 2 })}) o pedile a un dueño que lo arregle desde Facturas.`);
    }
    const resumen = { renglones: renglones.map((r) => r.detalle), encabezado: enc.detalle };
    if (dto.soloVer) return { ...resumen, nada: !renglones.length && !enc.detalle.length };
    if (!renglones.length && !enc.detalle.length) throw new BadRequestException('No cambió nada respecto de lo que se registró');

    const motivo = `Corregida desde la carga de la factura: ${[...resumen.renglones, ...resumen.encabezado].join(' · ')}`.slice(0, 900);
    const directo = rolesDe(usuario).some((r) => r === 'gerente' || r === 'dueno');
    if (!directo) {
      if (renglones.length) {
        await this.solicitarCambioFactura(facturaId, {
          tipo: 'renglones', motivo,
          cambios: { renglones: renglones.map(({ productoId, productoNuevoId, cantidad, costo, detalle }) => ({ productoId, productoNuevoId, cantidad, costo, detalle })) },
        }, usuario.sub);
      }
      if (enc.detalle.length) await this.solicitarCambioFactura(facturaId, { tipo: 'editar', cambios: enc.cambios, motivo }, usuario.sub);
      return { ok: true, pedido: true, ...resumen };
    }
    const r: any = renglones.length ? await this.corregirRenglonesFactura(facturaId, { renglones, motivo }, usuario.sub) : null;
    if (enc.detalle.length) await this.editarFactura(facturaId, enc.cambios, usuario.sub);
    // el papel (los renglones leídos) queda como la carga corregida
    await this.db.from('facturas_proveedor_items').delete().eq('factura_id', facturaId).then(() => null, () => null);
    await this.guardarItemsFactura(facturaId, dto.items.map((i) => ({ sku: i.sku, descripcion: i.descripcionLeida ?? i.sku, cantidad: Number(i.cantidad), precio: (i as any).precioLeido ?? i.costo }))).catch(() => null);
    // la próxima factura del proveedor aprende de la corrección (vínculo y remarcación)
    if (!f.compra_eventual) await this.aprenderVinculos(f.proveedor_id, dto.items).catch(() => null);
    await this.db.from('auditoria').insert({
      usuario_id: usuario.sub ?? null, accion: 'corregir_factura_con_carga', entidad: 'facturas_proveedor', entidad_id: facturaId,
      datos_despues: { renglones: resumen.renglones, encabezado: resumen.encabezado },
    }).then(() => null, () => null);
    return { ok: true, ...resumen, stock: r?.stock ?? null, costos: r?.costos ?? [], sinRestar: r?.sinRestar ?? r?.stock?.sinRestar ?? [] };
  }

  // COMPRA EVENTUAL (18/11/2026): se ofrece cuando el proveedor nunca tuvo una factura
  // «de las de siempre» (las anuladas y las eventuales no cuentan).
  async primeraCompraProveedor(proveedorId: string) {
    if (!proveedorId) return { primeraVez: false };
    const { count, error } = await this.db.from('facturas_proveedor').select('id', { count: 'exact', head: true })
      .eq('proveedor_id', proveedorId).eq('tipo', 'factura').neq('estado', 'anulada').eq('compra_eventual', false);
    if (error) throw new BadRequestException(error.message);
    return { primeraVez: (count ?? 0) === 0 };
  }

  // Pago parcial directo (transferencia/efectivo/etc). Cuando completa el monto,
  // la factura pasa a pagada. Convive con el circuito de órdenes de pago.
  async pagoFactura(id: string, dto: { monto: number; medio?: string; nota?: string; fecha?: string }, usuarioId?: string) {
    const monto = Number(dto.monto);
    if (!(monto > 0)) throw new BadRequestException('El monto del pago debe ser mayor a cero');
    // la forma y el día del pago (3/12/2026): llegan precargados con lo anotado en la carga
    const medio = String(dto.medio ?? '').trim() || 'transferencia';
    if (!FORMAS_PAGO[medio]) throw new BadRequestException('La forma de pago tiene que ser transferencia, efectivo, cheque, Mercado Pago u otro.');
    // que sea una fecha; que no sea posterior a hoy lo frena la base, con su mensaje
    const fecha = dto.fecha ? pagoAnotadoEnLaCarga({ fechaPago: dto.fecha }, false).fecha_pago : null;
    // Todo el pago vive en una RPC con lock de fila: dos pagos concurrentes por
    // el mismo saldo se serializan y el segundo rebota contra el saldo real.
    const { data, error } = await this.db.rpc('registrar_pago_factura', {
      p_factura: id,
      p_monto: monto,
      p_medio: medio,
      p_nota: dto.nota || null,
      p_usuario: usuarioId ?? null,
      p_fecha: fecha,
    });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Acta de recepción con folio: el papel que firma el depósito contra lo que
  // bajó del camión. Compara contra lo pedido en la OC cuando la recepción
  // venía de una orden; si fue entrada directa, la columna "pedido" va vacía.
  async documentoRecepcion(remitoId: string, usuarioId?: string) {
    const { data: r } = await this.db
      .from('remitos')
      .select('id, numero, creado_en, oc_id, confirmado_por, proveedor:proveedores(razon_social, cuit), sucursal:sucursales(nombre)')
      .eq('id', remitoId)
      .maybeSingle();
    if (!r) throw new BadRequestException('No existe ese remito');

    const { data: items } = await this.db
      .from('remitos_items')
      .select('cantidad, producto:productos(sku, nombre)')
      .eq('remito_id', remitoId);

    // lo pedido, para poner las dos columnas al lado
    const pedidoPorSku = new Map<string, number>();
    if ((r as any).oc_id) {
      const { data: oci } = await this.db
        .from('ordenes_compra_items')
        .select('cantidad, producto:productos(sku)')
        .eq('oc_id', (r as any).oc_id);
      for (const i of (oci ?? []) as any[]) {
        if (i.producto?.sku) pedidoPorSku.set(i.producto.sku, Number(i.cantidad));
      }
    }

    const { data: doc, error } = await this.db.rpc('emitir_documento', {
      p_tipo: 'recepcion', p_entidad: 'remitos', p_entidad_id: remitoId,
      p_usuario: usuarioId ?? null, p_datos: { remito: (r as any).numero, oc_id: (r as any).oc_id },
    });
    if (error) throw new BadRequestException(error.message);

    const { data: quien } = (r as any).confirmado_por
      ? await this.db.from('usuarios').select('nombre').eq('id', (r as any).confirmado_por).maybeSingle()
      : { data: null as any };

    let numeroOc: number | null = null;
    if ((r as any).oc_id) {
      const { data: oc } = await this.db.from('ordenes_compra').select('numero').eq('id', (r as any).oc_id).maybeSingle();
      numeroOc = (oc as any)?.numero ?? null;
    }

    return remitoRecepcionPDF({
      folio: (doc as any).folio,
      emitidoEn: (doc as any).emitido_en,
      numeroRemito: (r as any).numero,
      fecha: (r as any).creado_en,
      proveedor: (r as any).proveedor ?? null,
      sucursal: (r as any).sucursal?.nombre ?? null,
      ordenCompra: numeroOc,
      items: ((items ?? []) as any[]).map((i) => ({
        nombre: i.producto?.nombre ?? '—',
        sku: i.producto?.sku ?? null,
        pedido: i.producto?.sku ? (pedidoPorSku.get(i.producto.sku) ?? null) : null,
        recibido: Number(i.cantidad),
      })),
      recibidoPor: quien?.nombre ?? null,
    });
  }

  // Autorización del DUEÑO para prorratear mercadería regalada entre todo el
  // grupo de la promo (el 10+1). No es automático a propósito: a veces el dueño
  // acepta repartir el regalo entre todos los varietales y a veces no, así que
  // la decisión es suya, con su PIN, y queda auditada. El PIN de un gerente no
  // alcanza: es una decisión de costos, como la cuenta corriente.
  async autorizarProrrateo(pin: string, solicitanteId?: string) {
    // 5 PIN errados seguidos (aquí o en la caja) frenan 15 minutos a quien los teclea
    const quien = solicitanteId ?? 'sin-usuario';
    this.frenoPin.revisar(quien);
    const { data, error } = await this.db.rpc('verificar_pin_supervisor', { p_pin: pin ?? '' }).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    const s = data as any;
    if (!s) {
      const frenado = this.frenoPin.errado(quien);
      await registrarPinErrado(this.db, solicitanteId, 'prorrateo', frenado);
      throw new BadRequestException('PIN incorrecto');
    }
    this.frenoPin.acerto(quien);
    if (s.rol !== 'dueno') throw new BadRequestException('El prorrateo de regalos lo autoriza un dueño con su PIN');
    // entidad_id es obligatoria en auditoría: con null el insert fallaba callado
    // y la autorización no quedaba registrada
    await Promise.resolve(this.db.from('auditoria').insert({
      usuario_id: s.id,
      accion: 'prorrateo_regalos_autorizado',
      entidad: 'entrada_compra',
      entidad_id: 'sin-entrada', // se autoriza antes de que exista la entrada
      datos_despues: { solicitadoPor: solicitanteId ?? null },
    })).catch(() => null);
    return { ok: true, nombre: s.nombre };
  }

  // ---------- pedido a proveedor desde el celular ----------

  // Lo que trae ESTE proveedor, con el stock al lado y cuánto conviene pedir.
  // Backoffice arma el pedido caminando el depósito con el teléfono, así que
  // por defecto solo se muestra lo que hace falta reponer: una lista de 1.400
  // productos en un celular no la mira nadie. Con `todo` o con una búsqueda se
  // ve el resto.
  async catalogoProveedor(
    proveedorId: string,
    opciones: { sucursalId?: string; q?: string; todo?: boolean } = {},
  ) {
    const { data: prov } = await this.db
      .from('proveedores').select('id, razon_social, cuit').eq('id', proveedorId).maybeSingle();
    if (!prov) throw new BadRequestException('No existe ese proveedor');

    let sucursalId = opciones.sucursalId;
    if (!sucursalId) {
      const { data: s } = await this.db.from('sucursales').select('id').order('nombre').limit(1).maybeSingle();
      sucursalId = (s as any)?.id;
    }

    // Todo el cálculo lo hace la base en una sola llamada. Antes se traían los
    // productos y el stock en lotes con `in(...)`: con 500 ids la URL se pasa
    // de largo y la consulta falla, y como el error se tragaba, la lista del
    // proveedor más grande (1.423 productos) se veía VACÍA. Una pantalla vacía
    // por un error silencioso es peor que un error a la vista.
    // El filtro y el recorte los hace la base: PostgREST corta cualquier
    // respuesta en 1.000 filas, así que traer la lista entera y filtrar acá
    // dejaba afuera 423 productos sin decir nada.
    const soloFaltantes = !opciones.q && !opciones.todo;
    const pedir = async (soloFalta: boolean) =>
      this.db.rpc('catalogo_proveedor', {
        p_proveedor: proveedorId,
        p_sucursal: sucursalId ?? null,
        p_q: opciones.q?.trim() || null,
        p_dias_venta: DIAS_VENTA,
        p_dias_cobertura: DIAS_COBERTURA,
        p_dias_urgente: DIAS_URGENTE,
        p_solo_faltantes: soloFalta,
        p_limite: TOPE_CATALOGO,
      });

    let { data, error } = await pedir(soloFaltantes);
    if (error) throw new BadRequestException(error.message);
    // sin ventas ni mínimos cargados no "falta" nada y la pantalla quedaría
    // vacía: en ese caso se muestra la lista completa
    if (soloFaltantes && !(data ?? []).length) {
      ({ data, error } = await pedir(false));
      if (error) throw new BadRequestException(error.message);
    }

    let items = ((data ?? []) as any[]).map((r) => ({
      sku: r.sku,
      nombre: r.nombre,
      unidadesPack: Number(r.unidades_pack ?? 1),
      codigoProveedor: r.codigo_proveedor ?? null,
      costo: r.costo != null ? Number(r.costo) : null,
      stock: Number(r.stock ?? 0),
      minimo: Number(r.minimo ?? 0),
      reposicion: Number(r.reposicion ?? 0),
      porDia: Number(r.por_dia ?? 0),
      diasDeStock: r.dias_de_stock != null ? Number(r.dias_de_stock) : null,
      sugerido: Number(r.sugerido ?? 0),
      urgente: !!r.urgente,
    }));

    if (!items.length) return { proveedor: prov, sucursalId, items: [], total: 0, sinLista: !opciones.q };

    // Lo que ya está pedido y no llegó (órdenes aprobadas o enviadas), con la
    // fecha confirmada más próxima: para no pedirlo dos veces (23/10/2026).
    const enCamino = await this.enCaminoPorSku(items.map((i) => i.sku), sucursalId).catch(() => new Map());
    items = items.map((i) => ({ ...i, enCamino: enCamino.get(i.sku)?.cantidad ?? 0, llega: enCamino.get(i.sku)?.fecha ?? null }));
    // El sugerido con su cuenta en palabras, descontando lo que ya está en
    // camino y en bultos enteros si el producto tiene bulto (4/11/2026).
    items = items.map((i) => ({ ...i, ...explicarSugerido(i as any, DIAS_COBERTURA, DIAS_VENTA) }));

    // Lo que hay del mismo producto en las OTRAS sucursales (4/11/2026, «hay
    // que agregar un filtro de stock Santa Inés / Sant Thomas»): antes de
    // pedirlo para una, se ve si en la otra sobra.
    const enOtras = await this.stockEnOtrasSucursales(items.map((i) => i.sku), sucursalId);
    items = items.map((i) => ({ ...i, stockOtras: enOtras.get(i.sku) ?? [] }));

    const total = Number(((data ?? []) as any[])[0]?.total ?? items.length);
    return {
      proveedor: prov,
      sucursalId,
      total,
      items,
      recortado: total > items.length,
    };
  }

  // El stock de esos productos en las demás sucursales (las que no son la del pedido).
  private async stockEnOtrasSucursales(skus: string[], sucursalId?: string | null) {
    const res = new Map<string, { sucursalId: string; sucursal: string; cantidad: number }[]>();
    if (!skus.length) return res;
    const { data: sucs } = await this.db.from('sucursales').select('id, nombre').order('nombre');
    const otras = ((sucs ?? []) as any[]).filter((s) => s.id !== sucursalId);
    if (!otras.length) return res;
    const { data, error } = await this.db.from('stock')
      .select('cantidad, sucursal_id, producto:productos!inner(sku)')
      .in('producto.sku', skus.slice(0, 300))
      .in('sucursal_id', otras.map((s) => s.id));
    if (error) throw new BadRequestException(error.message);
    const cantidad = new Map<string, number>();
    for (const r of (data ?? []) as any[]) {
      const sku = r.producto?.sku;
      if (sku) cantidad.set(`${sku}|${r.sucursal_id}`, Number(r.cantidad) || 0);
    }
    for (const sku of skus) {
      res.set(sku, otras.map((s) => ({ sucursalId: s.id, sucursal: s.nombre, cantidad: cantidad.get(`${sku}|${s.id}`) ?? 0 })));
    }
    return res;
  }

  private async enCaminoPorSku(skus: string[], sucursalId?: string | null): Promise<Map<string, { cantidad: number; fecha: string | null }>> {
    const res = new Map<string, { cantidad: number; fecha: string | null }>();
    if (!skus.length) return res;
    let q = this.db.from('ordenes_compra_items')
      .select('cantidad, cantidad_recibida, producto:productos!inner(sku), oc:ordenes_compra!inner(estado, sucursal_id, entrega_confirmada_para)')
      .in('producto.sku', skus.slice(0, 300)).in('oc.estado', ['aprobada', 'enviada']);
    if (sucursalId) q = q.eq('oc.sucursal_id', sucursalId);
    const { data } = await q;
    for (const r of (data ?? []) as any[]) {
      const sku = r.producto?.sku; if (!sku) continue;
      const falta = Math.max(0, Number(r.cantidad ?? 0) - Number(r.cantidad_recibida ?? 0));
      if (!falta) continue;
      const prev = res.get(sku) ?? { cantidad: 0, fecha: null };
      const f = r.oc?.entrega_confirmada_para ?? null;
      res.set(sku, { cantidad: prev.cantidad + falta, fecha: f && (!prev.fecha || f < prev.fecha) ? f : prev.fecha });
    }
    return res;
  }

  // Sumar un producto a la lista de un proveedor: la lista nunca va a estar
  // completa sola, y el momento en que alguien se da cuenta de que falta es
  // justo cuando está armando el pedido.
  async agregarAListaProveedor(proveedorId: string, sku: string, codigoProveedor?: string) {
    const productoId = await this.productoIdPorSku(sku);
    const { error } = await this.db.from('proveedor_productos').upsert(
      { proveedor_id: proveedorId, producto_id: productoId, codigo_proveedor: codigoProveedor?.trim() || null, actualizado_en: new Date().toISOString() },
      { onConflict: 'proveedor_id,producto_id' },
    );
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Proveedores con el tamaño de su lista: la pantalla del celular arranca acá.
  async proveedoresConLista() {
    // «Proveedores varios (sin clasificar)» (rubro 'varios', 4/11/2026) no es
    // un proveedor al que se le pida: es donde el Crack dejaba lo que nadie
    // clasificó. No va en la lista para armar pedidos.
    const { data: provs, error } = await this.db
      .from('proveedores').select('id, razon_social, cuit, activo').eq('activo', true).or('rubro.is.null,rubro.neq.varios').order('razon_social');
    if (error) throw new BadRequestException(error.message);

    const cuenta = new Map<string, number>();
    for (let desde = 0; ; desde += 1000) {
      const { data } = await this.db.from('proveedor_productos').select('proveedor_id').range(desde, desde + 999);
      for (const f of (data ?? []) as any[]) cuenta.set(f.proveedor_id, (cuenta.get(f.proveedor_id) ?? 0) + 1);
      if ((data ?? []).length < 1000) break;
    }
    return (provs ?? []).map((p: any) => ({ ...p, productos: cuenta.get(p.id) ?? 0 }));
  }

  // ---------- recepción con pistola + cruce remito↔factura ----------

  // Órdenes de un proveedor que esperan mercadería, con lo que falta de cada
  // renglón. La pantalla de recepción las ofrece para "recibir contra la orden".
  async ordenesParaRecibir(proveedorId: string) {
    if (!proveedorId) throw new BadRequestException('Falta el proveedor');
    const { data, error } = await this.db
      .from('ordenes_compra')
      .select('id, numero, estado, creado_en, enviada_en, sucursal_id, sucursal:sucursales(nombre), items:ordenes_compra_items(cantidad, cantidad_recibida, producto:productos(sku, nombre))')
      .eq('proveedor_id', proveedorId)
      .in('estado', ESTADOS_OC_RECIBIBLES)
      .order('creado_en', { ascending: false })
      .limit(20);
    if (error) throw new BadRequestException(error.message);
    return ((data ?? []) as any[])
      .map((o) => ({
        id: o.id,
        numero: o.numero,
        estado: o.estado,
        creadoEn: o.creado_en,
        enviadaEn: o.enviada_en ?? null,
        sucursalId: o.sucursal_id,
        sucursal: o.sucursal?.nombre ?? null,
        items: ((o.items ?? []) as any[]).map((i) => ({
          sku: i.producto?.sku ?? null,
          nombre: i.producto?.nombre ?? '—',
          pedido: Number(i.cantidad),
          recibido: Number(i.cantidad_recibida ?? 0),
          falta: Math.max(Number(i.cantidad) - Number(i.cantidad_recibida ?? 0), 0),
        })),
      }))
      .filter((o) => o.items.some((i) => i.falta > 0));
  }

  // Lookup del escáner: código de barras → producto
  async productoPorCodigo(codigo: string) {
    const limpio = String(codigo ?? '').trim();
    if (!limpio) throw new BadRequestException('Código vacío');
    const { data } = await this.db
      .from('codigos_barras')
      .select('producto:productos(id, sku, nombre, activo)')
      .eq('codigo', limpio)
      .maybeSingle();
    const p: any = (data as any)?.producto;
    if (!p) return { encontrado: false };
    // el código existe pero su producto está dado de baja: se avisa cuál es, si
    // no el operario ve "no existe" y después el alta le rebota sin explicación
    if (p.activo === false) return { encontrado: false, deBaja: true, sku: p.sku, nombre: p.nombre };
    return { encontrado: true, sku: p.sku, nombre: p.nombre };
  }

  // El código que no está en el sistema se aprende acá mismo: el depósito escanea,
  // dice a qué producto pertenece y queda vinculado para siempre. Así cada camión
  // deja el catálogo mejor que como lo encontró, sin pasar por Productos.
  async vincularCodigo(dto: { codigo: string; sku: string; usuarioId?: string }) {
    if (dto.codigo != null && typeof dto.codigo !== 'string' && typeof dto.codigo !== 'number') {
      throw new BadRequestException('Código de barras inválido');
    }
    const codigo = String(dto.codigo ?? '').trim().toUpperCase();
    const sku = String(dto.sku ?? '').trim();
    if (!codigo) throw new BadRequestException('Falta el código de barras');
    if (!sku) throw new BadRequestException('Elegí a qué producto pertenece');

    const { data: producto } = await this.db
      .from('productos')
      .select('id, sku, nombre, activo')
      .eq('sku', sku)
      .maybeSingle();
    if (!producto) throw new BadRequestException(`No existe el producto ${sku}`);
    if (producto.activo === false) throw new BadRequestException(`El producto ${sku} está dado de baja`);

    // Un código tiene que apuntar a un solo producto: si ya está tomado, se avisa
    // de quién es en vez de dejar que la pistola traiga cualquier cosa en la caja.
    const { data: tomado } = await this.db
      .from('codigos_barras')
      .select('producto:productos(id, sku, nombre, activo)')
      .eq('codigo', codigo)
      .maybeSingle();
    const duenoActual: any = (tomado as any)?.producto;
    if (duenoActual) {
      if (duenoActual.id === producto.id) {
        return { ok: true, yaEstaba: true, sku: producto.sku, nombre: producto.nombre };
      }
      // si el dueño del código está dado de baja, el código se muda al vigente
      // (es el caso normal: el producto se reemplazó o se cargó de nuevo)
      if (duenoActual.activo === false) {
        const { error: errMudanza } = await this.db
          .from('codigos_barras')
          .update({ producto_id: producto.id })
          .eq('codigo', codigo);
        if (errMudanza) throw new BadRequestException(errMudanza.message);
        await this.db.from('auditoria').insert({
          usuario_id: dto.usuarioId ?? null,
          accion: 'mudar_codigo_barras',
          entidad: 'productos',
          entidad_id: producto.id,
          datos_despues: { codigo, desde: duenoActual.sku, hacia: producto.sku },
        });
        return { ok: true, mudado: true, desde: duenoActual.nombre, sku: producto.sku, nombre: producto.nombre };
      }
      throw new BadRequestException(
        `Ese código ya es de ${duenoActual.nombre} (${duenoActual.sku}). Si está mal, corregilo desde Productos.`,
      );
    }

    const { error } = await this.db.from('codigos_barras').insert({ codigo, producto_id: producto.id });
    if (error) throw new BadRequestException(error.message);

    await this.db.from('auditoria').insert({
      usuario_id: dto.usuarioId ?? null,
      accion: 'vincular_codigo_barras',
      entidad: 'productos',
      entidad_id: producto.id,
      datos_despues: { codigo, sku: producto.sku },
    });

    return { ok: true, sku: producto.sku, nombre: producto.nombre };
  }

  // LOS REMITOS QUE ESPERAN SU FACTURA de un proveedor (10/11/2026), con lo que
  // entró de cada uno (vive en la OC retroactiva): la carga de la factura los
  // cruza y, si es el mismo pedido, carga solo la factura. También trae lo que se
  // recibió y espera su factura, para compararlo mientras se carga (1/12/2026).
  async remitosEsperando(proveedorId: string, factura: { numero?: string; archivoUrl?: string } = {}) {
    if (!proveedorId) return { remitos: [], recepciones: [] };
    const desde = new Date(Date.now() - 90 * 86400_000).toISOString();
    const [{ data: remitos, error }, recepciones] = await Promise.all([
      // también los marcados «no va a venir factura»: si un día llega, no puede volver a sumar
      this.db.from('remitos').select('id, numero, creado_en, oc_id').eq('proveedor_id', proveedorId).in('estado', ['pendiente_conciliar', 'sin_factura']).gte('creado_en', desde).order('creado_en', { ascending: false }).limit(20),
      this.recepcion?.esperandoDe(proveedorId, factura).catch(() => []) ?? [],
    ]);
    if (error) throw new BadRequestException(error.message);
    const ocs = ((remitos ?? []) as any[]).map((r) => r.oc_id).filter(Boolean);
    const { data: items } = ocs.length
      ? await this.db.from('ordenes_compra_items').select('oc_id, cantidad_recibida, costo_unitario, producto:productos(sku, nombre)').in('oc_id', ocs)
      : { data: [] as any[] };
    return {
      remitos: ((remitos ?? []) as any[]).map((r) => ({
        id: r.id, numero: r.numero ?? null, fecha: r.creado_en,
        items: ((items ?? []) as any[]).filter((i) => i.oc_id === r.oc_id && i.producto?.sku).map((i) => ({ sku: i.producto.sku, nombre: i.producto.nombre, cantidad: Number(i.cantidad_recibida ?? 0), costo: Number(i.costo_unitario ?? 0) })),
      })),
      // lo que se recibió (con foto o escaneando) y espera esta factura, con lo que llegó
      recepciones,
    };
  }

  // Bandeja de administración: remitos escaneados sin factura + facturas sin remito
  async bandejaConciliacion() {
    const [{ data: remitos }, { data: conciliados }] = await Promise.all([
      this.db
        .from('remitos')
        .select('id, numero, estado, creado_en, oc_id, proveedor:proveedores(id, razon_social), sucursal:sucursales(nombre)')
        .eq('estado', 'pendiente_conciliar')
        .order('creado_en', { ascending: false }),
      this.db.from('remitos').select('factura_id').not('factura_id', 'is', null),
    ]);
    const facturasVinculadas = new Set(((conciliados ?? []) as any[]).map((r) => r.factura_id));
    const { data: facturas } = await this.db
      .from('facturas_proveedor')
      .select('id, numero, letra, monto, creado_en, remito_id, proveedor:proveedores(id, razon_social)')
      .eq('tipo', 'factura')
      .not('estado', 'in', '("anulada")')
      .is('remito_id', null) // las de entrada-por-foto ya nacieron atadas a su remito
      .order('creado_en', { ascending: false })
      .limit(100);
    // cantidad de renglones por remito (viven en la OC retroactiva)
    const ocIds = ((remitos ?? []) as any[]).map((r) => r.oc_id).filter(Boolean);
    const porOc = new Map<string, number>();
    if (ocIds.length) {
      const { data: itemsOc } = await this.db.from('ordenes_compra_items').select('oc_id').in('oc_id', ocIds);
      for (const it of (itemsOc ?? []) as any[]) porOc.set(it.oc_id, (porOc.get(it.oc_id) ?? 0) + 1);
    }
    return {
      remitos: ((remitos ?? []) as any[]).map((r) => ({ ...r, renglones: porOc.get(r.oc_id) ?? 0 })),
      facturas: ((facturas ?? []) as any[]).filter((f) => !facturasVinculadas.has(f.id)),
    };
  }

  // Renglones físicos de un remito (recepción directa: viven en la OC retroactiva)
  private async itemsDeRemitos(remitoIds: string[]) {
    const { data: remitos } = await this.db.from('remitos').select('id, oc_id').in('id', remitoIds);
    const porProducto = new Map<string, number>();
    for (const r of (remitos ?? []) as any[]) {
      const { data: ri } = await this.db.from('remitos_items').select('producto_id, cantidad').eq('remito_id', r.id);
      let filas = (ri ?? []) as any[];
      if (!filas.length && r.oc_id) {
        const { data: oi } = await this.db.from('ordenes_compra_items').select('producto_id, cantidad_recibida').eq('oc_id', r.oc_id);
        filas = ((oi ?? []) as any[]).map((x) => ({ producto_id: x.producto_id, cantidad: x.cantidad_recibida }));
      }
      for (const f of filas) porProducto.set(f.producto_id, (porProducto.get(f.producto_id) ?? 0) + Number(f.cantidad || 0));
    }
    return porProducto;
  }

  // El cruce: facturado vs recibido, producto por producto
  async cruceRemitosFactura(facturaId: string, remitoIds: string[]) {
    if (!facturaId || !remitoIds?.length) throw new BadRequestException('Elegí la factura y al menos un remito');
    const [{ data: itemsFac }, recibido] = await Promise.all([
      this.db.from('facturas_proveedor_items').select('producto_id, descripcion, cantidad, precio').eq('factura_id', facturaId),
      this.itemsDeRemitos(remitoIds),
    ]);
    const facturado = new Map<string, { cantidad: number; descripcion: string; precio: number }>();
    const sinMatch: any[] = [];
    for (const it of (itemsFac ?? []) as any[]) {
      if (!it.producto_id) { sinMatch.push({ descripcion: it.descripcion, cantidad: Number(it.cantidad), precio: Number(it.precio) }); continue; }
      const prev = facturado.get(it.producto_id);
      facturado.set(it.producto_id, { cantidad: (prev?.cantidad ?? 0) + Number(it.cantidad), descripcion: it.descripcion, precio: Number(it.precio) });
    }
    const ids = [...new Set([...facturado.keys(), ...recibido.keys()])];
    const nombres = new Map<string, any>();
    if (ids.length) {
      const prods = await enLotes<any>(ids, (lote) =>
        this.db.from('productos').select('id, sku, nombre').in('id', lote));
      for (const p of prods) nombres.set(p.id, p);
    }
    const filas = ids.map((id) => {
      const f = facturado.get(id)?.cantidad ?? 0;
      const r = recibido.get(id) ?? 0;
      const p = nombres.get(id);
      return {
        productoId: id,
        sku: p?.sku ?? null,
        nombre: p?.nombre ?? facturado.get(id)?.descripcion ?? '(producto)',
        facturado: f,
        recibido: r,
        diferencia: r - f, // negativo = te facturaron más de lo que entró
        precio: facturado.get(id)?.precio ?? null,
      };
    }).sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia));
    const conDiferencia = filas.filter((x) => x.diferencia !== 0);
    return {
      filas,
      sinMatch, // renglones de factura sin producto identificado: revisar a mano
      coincide: conDiferencia.length === 0 && sinMatch.length === 0,
      resumen: {
        renglones: filas.length,
        conDiferencia: conDiferencia.length,
        faltanteFacturado: conDiferencia.filter((x) => x.diferencia < 0).length,
        recibidoNoFacturado: filas.filter((x) => x.facturado === 0 && x.recibido > 0).length,
      },
    };
  }

  // Administración confirma el cruce: el remito queda atado a la factura, con
  // las diferencias registradas (si las hay) para el reclamo al proveedor.
  async confirmarConciliacion(facturaId: string, remitoIds: string[], usuarioId?: string) {
    const cruce = await this.cruceRemitosFactura(facturaId, remitoIds);
    const diferencias = cruce.coincide ? null : { filas: cruce.filas.filter((x) => x.diferencia !== 0), sinMatch: cruce.sinMatch };
    const estado = cruce.coincide ? 'conciliado' : 'con_diferencias';
    const { data: cruzados, error } = await this.db
      .from('remitos')
      .update({ factura_id: facturaId, estado, conciliado_en: new Date().toISOString(), conciliado_por: usuarioId ?? null, diferencias })
      .in('id', remitoIds)
      .in('estado', ['pendiente_conciliar', 'sin_factura'])
      .select('id, numero, pago_forma, pago_monto, pago_medio');
    if (error) throw new BadRequestException(error.message);
    // lo que ya se pagó con el remito (Sumar mercadería por remito) pasa a la factura: no se paga dos veces.
    // Lo que quedó a pagar sale solo de la lista: la deuda ahora es la factura.
    const pagoDelRemito = await this.pagoDelRemitoALaFactura(facturaId, (cruzados ?? []) as any[], usuarioId);
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null,
      accion: 'conciliar_remito_factura',
      entidad: 'facturas_proveedor',
      entidad_id: facturaId,
      datos_despues: { remitos: remitoIds, estado, diferencias: cruce.resumen },
    });
    return { ok: true, estado, resumen: cruce.resumen, ...(pagoDelRemito ? { pagoDelRemito } : {}) };
  }

  // Guarda los renglones de la factura (para el cruce y el detalle)
  // Devuelve el error si no se pudieron guardar (null si salió bien): quien
  // llama decide cómo avisarlo. Reintenta una vez antes de darse por vencido.
  private async guardarItemsFactura(facturaId: string, items: { sku?: string; descripcion?: string; cantidad: number; precio?: number }[]): Promise<string | null> {
    if (!items?.length) return null;
    const filas = await Promise.all(items.map(async (i) => ({
      factura_id: facturaId,
      producto_id: i.sku ? await this.productoIdPorSku(i.sku).catch(() => null) : null,
      descripcion: i.descripcion || i.sku || '(renglón)',
      cantidad: Number(i.cantidad) || 1,
      precio: Number(i.precio) || 0,
    })));
    let { error } = await this.db.from('facturas_proveedor_items').insert(filas);
    if (error) ({ error } = await this.db.from('facturas_proveedor_items').insert(filas));
    if (error) this.log.error(`renglones de la factura ${facturaId} sin guardar: ${error.message}`);
    return error ? error.message : null;
  }

  // 1) Crear orden de pago: queda PENDIENTE de aprobación del dueño (no paga todavía).
  // RPC atómica con lock de facturas: dos OP simultáneas no pueden tomar la misma factura.
  async crearOrdenPago(dto: { facturaIds: string[]; medioPago?: string; vencimiento?: string; fechaProgramada?: string; observaciones?: string; usuarioId?: string }) {
    if (!dto.facturaIds?.length) throw new BadRequestException('Elegí al menos una factura');
    const { data, error } = await this.db.rpc('crear_orden_pago', {
      p_facturas: dto.facturaIds,
      p_medio: dto.medioPago || 'transferencia',
      p_vencimiento: dto.vencimiento || null,
      p_programada: dto.fechaProgramada || null,
      p_observaciones: dto.observaciones || null,
      p_usuario: dto.usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const r = data as any;
    return { ordenPagoId: r.orden_pago_id, numero: r.numero, total: Math.round(Number(r.total)) };
  }

  // 2) Aprobar OP — EXCLUSIVO del dueño. RPC atómica (estado + auditoría juntos).
  async aprobarOrdenPago(id: string, dto: { usuarioId?: string }) {
    await this.bancoConfirmadoParaPagar(id);
    const { error } = await this.db.rpc('aprobar_op_panel', { p_op: id, p_usuario: dto.usuarioId ?? null });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { aprobada: true };
  }

  // Una OP por transferencia no se aprueba ni se paga si los datos bancarios
  // del proveedor son nuevos o cambiaron y nadie los confirmó con él (3/11/2026:
  // el fraude más común es cambiarle el CBU a un proveedor real).
  private async bancoConfirmadoParaPagar(opId: string) {
    const { data } = await this.db.from('ordenes_pago')
      .select('medio_pago, proveedor:proveedores(razon_social, banco_confirmado, banco_cambiado_en)').eq('id', opId).maybeSingle();
    const prov = (data as any)?.proveedor;
    if (!data || !prov) return;
    if (String((data as any).medio_pago ?? '').startsWith('transferencia') && prov.banco_confirmado === false) {
      throw new BadRequestException(`Los datos bancarios de «${prov.razon_social}» cambiaron y todavía nadie los confirmó con el proveedor. Confirmalos en su ficha (otra persona, llamándolo a un número que ya tenían) y después aprobá o pagá.`);
    }
  }

  // Documento de la orden de pago, con folio. Se puede sacar antes de pagar
  // (para que el dueño firme el papel) y después (como constancia de lo pagado);
  // el folio es el mismo las dos veces.
  async documentoOrdenPago(id: string, usuarioId?: string) {
    const { data: op } = await this.db
      .from('ordenes_pago')
      .select('id, numero, total, estado, medio_pago, vencimiento, observaciones, pagada_en, creada_por, aprobada_por, rechazada_por, rechazada_en, rechazo_motivo, proveedor:proveedores(razon_social)')
      .eq('id', id)
      .maybeSingle();
    if (!op) throw new BadRequestException('No existe esa orden de pago');

    const { data: items } = await this.db
      .from('ordenes_pago_items')
      .select('monto, factura:facturas_proveedor(numero, monto, fecha_emision, creado_en)')
      .eq('orden_pago_id', id);

    const { data: doc, error } = await this.db.rpc('emitir_documento', {
      p_tipo: 'orden_pago', p_entidad: 'ordenes_pago', p_entidad_id: id,
      p_usuario: usuarioId ?? null, p_datos: { numero: (op as any).numero, total: (op as any).total },
    });
    if (error) throw new BadRequestException(error.message);

    const ids = [(op as any).creada_por, (op as any).aprobada_por, (op as any).rechazada_por].filter(Boolean);
    const { data: gente } = ids.length
      ? await this.db.from('usuarios').select('id, nombre').in('id', ids)
      : { data: [] as any[] };
    const nombre = (uid?: string | null) => ((gente ?? []) as any[]).find((u) => u.id === uid)?.nombre ?? null;

    return ordenDePagoPDF({
      folio: (doc as any).folio,
      emitidoEn: (doc as any).emitido_en,
      numeroInterno: (op as any).numero,
      proveedor: (op as any).proveedor?.razon_social ?? null,
      medioPago: (op as any).medio_pago ?? null,
      vencimiento: (op as any).vencimiento ?? null,
      observaciones: (op as any).observaciones ?? null,
      pagadaEn: (op as any).pagada_en ?? null,
      facturas: ((items ?? []) as any[]).map((i) => ({
        numero: i.factura?.numero ?? '—',
        fecha: i.factura?.fecha_emision ?? i.factura?.creado_en ?? null,
        total: Number(i.factura?.monto ?? 0),
        imputado: Number(i.monto ?? 0),
      })),
      total: Number((op as any).total ?? 0),
      pedidaPor: nombre((op as any).creada_por),
      aprobadaPor: nombre((op as any).aprobada_por),
      estado: (op as any).estado ?? null,
      rechazadaPor: nombre((op as any).rechazada_por),
      rechazadaEn: (op as any).rechazada_en ?? null,
      rechazoMotivo: (op as any).rechazo_motivo ?? null,
    });
  }

  // 3) Rechazar OP — solo si está pendiente de aprobación; devuelve las
  // facturas a su estado real. Antes no validaba nada (se podía "rechazar" una
  // OP ya aprobada), escribía el rechazo en aprobada_por (el PDF decía
  // "Autorizada por" quien la había rechazado) y no dejaba auditoría. Ahora es
  // una RPC atómica: estado, autor, facturas y auditoría juntos.
  async rechazarOrdenPago(id: string, dto: { usuarioId?: string; motivo?: string }) {
    if (!dto.usuarioId) throw new BadRequestException('No pude identificar quién rechaza');
    const { data, error } = await this.db.rpc('rechazar_op_panel', {
      p_op: id,
      p_usuario: dto.usuarioId,
      p_motivo: dto.motivo?.trim() || null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { rechazada: true, facturasLiberadas: Number((data as any)?.facturas ?? 0) };
  }

  // 4) Pagar OP — sólo si está aprobada por el dueño.
  // Opcional: emitir cheques propios y/o endosar cheques de terceros de cartera.
  async pagarOrdenPago(
    id: string,
    dto: {
      usuarioId?: string;
      chequesPropios?: { numero: string; banco?: string; importe: number; fechaCobro?: string; titular?: string }[];
      chequesTercerosIds?: string[];
    },
  ) {
    await this.bancoConfirmadoParaPagar(id);
    // RPC atómica: cheques emitidos/endosados + OP pagada + facturas pagadas,
    // todo o nada (no más OP "pagada" con cheques a medias o deuda fantasma).
    const { error } = await this.db.rpc('pagar_orden_pago', {
      p_op: id,
      p_cheques_propios: (dto.chequesPropios ?? []).map((ch) => ({
        numero: String(ch.numero ?? ''),
        banco: ch.banco ?? null,
        titular: ch.titular ?? null,
        importe: Number(ch.importe),
        fechaCobro: ch.fechaCobro ?? null,
      })),
      p_cheques_terceros: dto.chequesTercerosIds ?? [],
      p_usuario: dto.usuarioId ?? null,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { pagada: true };
  }

  async ordenesPago() {
    const { data, error } = await this.db
      .from('ordenes_pago')
      .select('id, numero, total, medio_pago, estado, vencimiento, fecha_programada, observaciones, aprobada_en, pagada_en, creado_en, rechazo_motivo, rechazada_en, proveedor:proveedores(razon_social), rechazador:usuarios!ordenes_pago_rechazada_por_fkey(nombre)')
      .order('numero', { ascending: false })
      .limit(80);
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  private async productoIdPorSku(sku: string): Promise<string> {
    const { data, error } = await this.db
      .from('productos')
      .select('id')
      .eq('sku', sku)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException(`No existe el producto ${sku}`);
    return data.id;
  }

  // Guarda, por cada renglón confirmado, el alias (texto leído), la remarcación
  // y el último costo en proveedor_productos, para que la próxima compra del
  // mismo proveedor matchee sola y traiga la misma remarcación (upsert por PK
  // proveedor_id+producto_id). No frena la entrada si algo falla acá.
  private async aprenderVinculos(proveedorId: string, items: EntradaDirectaDto['items']) {
    try {
      // Se aprende de TODOS los renglones, no solo de los que traen alias o
      // remarcación. Antes, una recepción con la pistola (que no lee
      // descripción) no dejaba rastro, y por eso la lista de productos de cada
      // proveedor quedaba casi vacía: seis proveedores activos sin un solo
      // producto, con mercadería suya entrando todas las semanas.
      const conAlias = items.filter((i) => i.sku);
      if (!conAlias.length) return;

      const productoIds = await Promise.all(conAlias.map((i) => this.productoIdPorSku(i.sku)));
      // Qué remarcación había aprendida antes de esta entrada. Hace falta para
      // no pisarla: si La Serenísima saca una promoción y se remarca al 40% por
      // única vez, el 61% de siempre tiene que seguir estando la próxima.
      const previas = await enLotes<any>(productoIds, (lote) =>
        this.db.from('proveedor_productos').select('producto_id, margen_pct')
          .eq('proveedor_id', proveedorId).in('producto_id', lote));
      const previoDe = new Map<string, number | null>(
        previas.map((p) => [p.producto_id, p.margen_pct != null ? Number(p.margen_pct) : null]),
      );

      const filas = conAlias.map((i, n) => {
        const productoId = productoIds[n];
        const previo = previoDe.get(productoId) ?? null;
        const puesto = i.margenPct != null ? Number(i.margenPct) : null;
        // 1) nunca se había fijado → lo que se puso ahora pasa a ser el habitual
        // 2) lo marcaron como fijo → reemplaza al habitual
        // 3) cualquier otro caso → se conserva el habitual (el % de hoy solo
        //    afecta el precio de esta entrada, que ya se calculó aparte)
        const margen = previo == null ? puesto : i.fijarMargen && puesto != null ? puesto : previo;
        return {
          proveedor_id: proveedorId,
          producto_id: productoId,
          alias_descripcion: i.descripcionLeida ? normalizarAlias(i.descripcionLeida) : null,
          margen_pct: margen,
          ultimo_costo: Number(i.costo) || null,
          actualizado_en: new Date().toISOString(),
        };
      });
      await this.db.from('proveedor_productos').upsert(filas, { onConflict: 'proveedor_id,producto_id' });
    } catch {
      // aprender el vínculo es best-effort: nunca debe tirar la entrada ya registrada
    }
  }

  private traducirError(mensaje: string): string {
    if (mensaje.includes('permission denied')) {
      return 'El backend no tiene permisos de escritura: falta la SUPABASE_SERVICE_KEY en apps/api/.env';
    }
    return mensaje;
  }
}
