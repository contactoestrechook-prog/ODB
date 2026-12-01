import { cobroParaMostrar } from '../clientes/cobro-para-mostrar';
import { BadRequestException, Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { cuantos } from '../comun/texto-claro';
import { Roles } from '../auth/decorators';
import { ComprasService, ESTADO_OP_A_FIRMAR } from '../compras/compras.service';
import { aprobarCobranza, rechazarCobranza } from '../clientes/cobranzas.circuito';
import { MesaComprasService } from '../compras/mesa-compras.service';
import { VentasService } from '../ventas/ventas.service';
import { PedidosProveedorService } from '../pedidos-proveedor/pedidos-proveedor.service';
import { montoCotizacion, resolverCotizacion } from '../mantenimiento/cotizaciones';

// Todo lo que espera la firma del dueño, en una sola bandeja.
//
// Hasta ahora cada circuito tenía su pantalla: las órdenes de compra en
// Compras, las órdenes de pago abajo de todo, los cobros a cuenta en Clientes,
// los cambios de factura en otra pestaña y las propuestas de costo en Mesa de
// compras. Nadie mira cinco pantallas todos los días, así que lo que quedaba
// sin firmar se enteraba el proveedor antes que la dirección.
//
// Acá no hay lógica nueva: cada aprobación termina llamando al mismo circuito
// de siempre, con sus validaciones y su auditoría. Lo único que cambia es que
// están todas juntas y ordenadas por lo que más cuesta dejar esperando.
// El cobro en renglones (30/11/2026): con qué pagó, quién figura en la transferencia y la nota
function detalleDelCobro(c: any): string {
  const m = cobroParaMostrar(c);
  const medio = String(c.medio ?? 'efectivo');
  return [
    `${medio.charAt(0).toUpperCase()}${medio.slice(1)}${m.de ? ` de ${m.de}` : ''}${m.porWhatsapp ? ' · avisó por WhatsApp' : ''}`,
    ...m.detalle,
    'La deuda no baja hasta aprobarlo.',
  ].join('\n');
}

type Pendiente = {
  tipo: 'orden_compra' | 'orden_pago' | 'cobranza' | 'cambio_factura' | 'propuesta_costo' | 'devolucion' | 'mantenimiento';
  id: string;
  titulo: string;
  detalle: string;
  monto: number | null;
  pidio: string | null;
  cuando: string;
  dias: number;
  /** Los productos, cuando el pedido los detalla (devolución): el panel los dibuja en la Placa roja. */
  productos?: { nombre: string; cantidad: number; precio: number }[];
};

const NOMBRE_TIPO: Record<Pendiente['tipo'], string> = {
  orden_compra: 'Orden de compra',
  orden_pago: 'Orden de pago',
  cobranza: 'Cobro a cuenta',
  cambio_factura: 'Cambio en factura',
  propuesta_costo: 'Cambio de costos',
  devolucion: 'Devolución en caja',
  mantenimiento: 'Horas extra de mantenimiento',
};

@Controller('aprobaciones')
export class AprobacionesController {
  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly compras: ComprasService,
    private readonly mesa: MesaComprasService,
    private readonly ventas: VentasService,
    private readonly pedidos: PedidosProveedorService,
  ) {}

  private dias(s: string) {
    return Math.floor((Date.now() - new Date(s).getTime()) / 86400000);
  }

  @Roles('gerente', 'dueno')
  @Get()
  async pendientes(): Promise<{ items: Pendiente[]; total: number; porTipo: Record<string, number> }> {
    const [ocs, ops, cobros, cambios, propuestas, devoluciones, mantenimiento] = await Promise.all([
      this.db.from('ordenes_compra')
        .select('id, numero, total, creado_en, proveedor:proveedores(razon_social), autor:usuarios!ordenes_compra_creada_por_fkey(nombre)')
        .eq('estado', 'pendiente_aprobacion').order('creado_en'),
      this.db.from('ordenes_pago')
        .select('id, numero, total, medio_pago, vencimiento, creado_en, proveedor:proveedores(razon_social), autor:usuarios!ordenes_pago_creada_por_fkey(nombre)')
        // nacen 'pendiente_aprobacion' (crear_orden_pago): con 'pendiente' no
        // aparecía ninguna, ni en la bandeja ni en el contador del menú
        .eq('estado', ESTADO_OP_A_FIRMAR).order('creado_en'),
      this.db.from('cobranzas_pendientes')
        .select('id, monto, medio, nota, datos, cargada_en, cliente:clientes(nombre, razon_social), cargador:usuarios!cobranzas_pendientes_cargada_por_fkey(nombre)')
        .eq('estado', 'pendiente').order('cargada_en'),
      this.db.from('facturas_proveedor_cambios')
        .select('id, tipo, motivo, creado_en, factura:facturas_proveedor(numero, monto), solicitante:usuarios!facturas_proveedor_cambios_solicitado_por_fkey(nombre)')
        .eq('estado', 'pendiente').order('creado_en'),
      this.db.from('propuestas_costo')
        .select('id, titulo, creada_en, proveedor:proveedores(razon_social), autor:usuarios!propuestas_costo_creada_por_fkey(nombre), items:propuestas_costo_items(costo_nuevo)')
        .eq('estado', 'pendiente').order('creada_en'),
      this.ventas.devolucionesPendientes(),
      // horas de MetoGroup por encima del abono de 6 h (9/11/2026)
      this.db.from('mantenimiento_cotizaciones')
        .select('id, titulo, detalle, horas, precio_hora, moneda, creada_en')
        .eq('estado', 'pendiente').order('creada_en'),
    ]);

    // Una consulta rota NO puede leerse como "no hay nada que firmar": esta
    // pantalla se mira para confiar en que está todo al día. Si una falla,
    // falla la pantalla entera y se ve el error.
    for (const r of [ocs, ops, cobros, cambios, propuestas, mantenimiento]) {
      if (r.error) throw new BadRequestException(`No pude leer la cola de aprobaciones: ${r.error.message}`);
    }

    const items: Pendiente[] = [];

    for (const o of ((ocs.data ?? []) as any[])) {
      items.push({
        tipo: 'orden_compra', id: o.id,
        titulo: `OC #${o.numero} · ${o.proveedor?.razon_social ?? 'sin proveedor'}`,
        detalle: 'Al firmarla sale sola por WhatsApp al proveedor, con la nota de pedido en PDF.',
        monto: Number(o.total ?? 0), pidio: o.autor?.nombre ?? null, cuando: o.creado_en, dias: this.dias(o.creado_en),
      });
    }
    for (const o of ((ops.data ?? []) as any[])) {
      items.push({
        tipo: 'orden_pago', id: o.id,
        titulo: `OP #${o.numero} · ${o.proveedor?.razon_social ?? 'varios proveedores'}`,
        detalle: `${o.medio_pago ?? 'transferencia'}${o.vencimiento ? ` · vence ${new Date(o.vencimiento).toLocaleDateString('es-AR')}` : ''}`,
        monto: Number(o.total ?? 0), pidio: o.autor?.nombre ?? null, cuando: o.creado_en, dias: this.dias(o.creado_en),
      });
    }
    for (const c of ((cobros.data ?? []) as any[])) {
      items.push({
        tipo: 'cobranza', id: c.id,
        titulo: `${c.cliente?.razon_social || c.cliente?.nombre || 'Cliente'} dejó un pago`,
        detalle: detalleDelCobro(c),
        monto: Number(c.monto ?? 0), pidio: c.cargador?.nombre ?? null, cuando: c.cargada_en, dias: this.dias(c.cargada_en),
      });
    }
    for (const c of ((cambios.data ?? []) as any[])) {
      items.push({
        tipo: 'cambio_factura', id: c.id,
        titulo: `${c.tipo === 'anulacion' ? 'Anular' : 'Corregir'} factura ${c.factura?.numero ?? ''}`.trim(),
        detalle: c.motivo || 'Sin motivo declarado',
        monto: c.factura?.monto != null ? Number(c.factura.monto) : null,
        pidio: c.solicitante?.nombre ?? null, cuando: c.creado_en, dias: this.dias(c.creado_en),
      });
    }
    for (const p of ((propuestas.data ?? []) as any[])) {
      items.push({
        tipo: 'propuesta_costo', id: p.id,
        titulo: p.titulo || `Costos de ${p.proveedor?.razon_social ?? 'un proveedor'}`,
        detalle: `${cuantos((p.items ?? []).length, 'producto cambia', 'productos cambian')} de costo y de precio de venta`,
        monto: null, pidio: p.autor?.nombre ?? null, cuando: p.creada_en, dias: this.dias(p.creada_en),
      });
    }

    for (const c of ((mantenimiento.data ?? []) as any[])) {
      const monto = montoCotizacion(c);
      items.push({
        tipo: 'mantenimiento', id: c.id,
        titulo: `${c.titulo} · ${Number(c.horas).toLocaleString('es-AR')} h${monto ? ` · ${monto}` : ''}`,
        detalle: c.detalle ?? 'Horas por encima del abono de mantenimiento',
        // el monto va en el título con su moneda: la bandeja dibuja los montos en pesos
        monto: null, pidio: 'MetoGroup', cuando: c.creada_en, dias: this.dias(c.creada_en),
      });
    }

    // Devoluciones en caja pedidas a distancia: la cajera está esperando con el
    // cliente adelante, así que es lo más urgente de la bandeja.
    for (const d of (devoluciones as any[])) {
      const renglones = ((d.detalle ?? []) as any[]).map((x) => `${x.cantidad}× ${x.nombre}`).join(', ');
      items.push({
        tipo: 'devolucion', id: d.id,
        titulo: `Devolución en caja · ${renglones || 'venta'}`,
        detalle: `${d.caja_nombre ?? 'Caja'}${d.sucursal?.nombre ? ' · ' + d.sucursal.nombre : ''} · ${d.reintegro === 'efectivo' ? 'reintegro en efectivo' : 'sin reintegro en efectivo'}${d.motivo ? ' · ' + d.motivo : ''} · al aprobar se repone stock y sale la nota de crédito`,
        monto: Number(d.monto ?? 0), pidio: d.cajero?.nombre ?? null, cuando: d.creada_en, dias: this.dias(d.creada_en),
        // renglón por renglón para la Placa roja del panel (2/10/2026): antes
        // solo viajaba el título "2× Fernet, 1× Coca" y no se veía qué costaba cada uno
        productos: ((d.detalle ?? []) as any[]).map((x) => ({ nombre: String(x.nombre ?? ''), cantidad: Number(x.cantidad), precio: Number(x.precio ?? 0) })),
      });
    }

    // Lo que más tiempo lleva esperando va arriba: lo urgente no es lo caro,
    // es lo que hace días que frena a alguien.
    items.sort((a, b) => b.dias - a.dias || (b.monto ?? 0) - (a.monto ?? 0));

    const porTipo: Record<string, number> = {};
    for (const i of items) porTipo[i.tipo] = (porTipo[i.tipo] ?? 0) + 1;
    return { items, total: items.length, porTipo };
  }

  // Firmar. El que firma sale del token; el cuerpo solo puede traer el motivo.
  @Roles('dueno')
  @Post(':tipo/:id/:decision')
  async resolver(
    @Param('tipo') tipo: string,
    @Param('id') id: string,
    @Param('decision') decision: string,
    @Body() body: { motivo?: string },
    @Req() req: any,
  ) {
    if (decision !== 'aprobar' && decision !== 'rechazar') throw new BadRequestException('Decisión inválida');
    const usuarioId: string | undefined = req.usuario?.sub;
    // sin firmante no hay firma: mejor rebotar que registrar "aprobó nadie"
    if (!usuarioId) throw new BadRequestException('No pude identificar quién aprueba');
    const motivo = body?.motivo?.trim() || undefined;
    const aprueba = decision === 'aprobar';

    let resultado: any;
    switch (tipo) {
      case 'orden_compra':
        resultado = aprueba
          ? await this.compras.aprobar(id, { usuarioId })
          : await this.compras.rechazar(id, { usuarioId, motivo });
        // firmada, sale sola al proveedor por WhatsApp. Si no sale, la firma
        // vale igual: la orden queda aprobada, el cron reintenta y se avisa.
        if (aprueba) resultado = { ...resultado, envio: await this.pedidos.enviar(id, { usuarioId, automatico: true }) };
        break;
      case 'orden_pago':
        resultado = aprueba
          ? await this.compras.aprobarOrdenPago(id, { usuarioId })
          : await this.compras.rechazarOrdenPago(id, { usuarioId, motivo });
        break;
      case 'cobranza':
        // mismo circuito que Clientes → Cobros a ingresar: recibo con folio y
        // aviso a quien lo cargó, aprobado o rechazado
        resultado = aprueba
          ? await aprobarCobranza(this.db, id, usuarioId, motivo ?? null)
          : await rechazarCobranza(this.db, id, usuarioId, motivo ?? null);
        break;
      case 'cambio_factura':
        resultado = await this.compras.resolverCambioFactura(id, aprueba ? 'aprobar' : 'rechazar', motivo, usuarioId);
        break;
      case 'propuesta_costo':
        resultado = aprueba
          ? await this.mesa.aprobar(id, usuarioId)
          : await this.mesa.rechazar(id, motivo ?? '', usuarioId);
        break;
      case 'devolucion':
        resultado = await this.ventas.resolverDevolucion(id, aprueba ? 'aprobar' : 'rechazar', usuarioId, motivo);
        break;
      case 'mantenimiento':
        resultado = await resolverCotizacion(this.db, id, aprueba, usuarioId, motivo ?? null);
        break;
      default:
        throw new BadRequestException('Tipo de aprobación desconocido');
    }

    // La firma queda registrada aunque el circuito de origen no audite: es lo
    // que después contesta "¿quién autorizó esto?".
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null,
      accion: aprueba ? 'aprobacion_firmada' : 'aprobacion_rechazada',
      entidad: tipo,
      entidad_id: id,
      datos_despues: { decision, motivo: motivo ?? null, desde: 'bandeja de aprobaciones' },
    }).then(() => null, () => null);

    return { ok: true, tipo: NOMBRE_TIPO[tipo as Pendiente['tipo']] ?? tipo, ...resultado };
  }
}
