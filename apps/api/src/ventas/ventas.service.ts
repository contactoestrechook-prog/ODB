import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { FacturacionService } from '../facturacion/facturacion.service';
import { CajaService, mensajeSinEfectivo } from '../caja/caja.service';
import { etiquetaMedio, etiquetaPago } from '../caja/cierre';
import { MercadoPagoService } from '../mercadopago/mercadopago.service';
import { enviarImagenWhatsapp, enviarTextoWhatsapp } from '../comun/whatsapp';
import { cartelPedido, nombreParaCartel } from '../comun/cartel-pedido';
import { AVISO_CORTE, UUID, esCorte, esRechazo, frenarSiEsCorte, horaDeLaVenta, motivoClaro, yaEstaba } from './venta-segura';
import { ReembolsosMP, type Reembolso } from './reembolsos-mp';

const plata = (n: unknown) => `$${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('es-AR')}`;

// lo que la caja muestra del cliente identificado
const COLUMNAS_CLIENTE_CAJA =
  'id, dni, cuit, nombre, razon_social, domicilio, tipo, puntos, verificado, telefono, acepta_marketing, cta_cte_habilitada, saldo_cta_cte, limite_credito, creado_en';
const clienteIdValido = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

export type CrearVentaDto = {
  sucursalId: string;
  canal?: 'mostrador' | 'self_checkout' | 'web' | 'whatsapp' | 'pickup';
  // precioGondola: el que se cobra si en la góndola decía menos, con el PIN de un
  // encargado (gondolaToken, atado a ese producto y a ese precio)
  items: { sku: string; cantidad: number; precioGondola?: number; gondolaToken?: string }[];
  // terminal: con cuál posnet se cobró la tarjeta (getnet/clover) — Sant Thomas tiene los dos
  // en dólares (medio 'dolares'): usd = los dólares que entregó el cliente y cotizacion_id = la
  // lectura del blue que mostró la caja; la base pone la cotización y el vuelto (3/12/2026)
  pagos: { medio: string; monto: number; terminal?: string; usd?: number; cotizacion_id?: string }[];
  clienteDni?: string;
  // el cliente que se eligió en la caja (3/12/2026): los de cuenta corriente y las
  // empresas suelen tener CUIT y no DNI, y un CUIT puede ser varias cuentas
  clienteId?: string;
  sesionCajaId?: string;
  usuarioId?: string;
  ventaId?: string; // idempotencia POS offline
  // comprobante fiscal a emitir junto con la venta (A/B/R). Sin él, la venta
  // queda solo en la cola ARCA como FB (comportamiento histórico).
  comprobante?: 'A' | 'B' | 'R';
  // para Factura A: CUIT y razón social del receptor (si el cliente no los tiene cargados)
  receptor?: { nombre?: string; docNumero?: string; condicionIva?: string };
  // descuento manual del ticket, autorizado con PIN de supervisor (auditado en la base)
  descuentoExtra?: number;
  // resuelto server-side: por el propio gerente/dueño autenticado (VentasController)
  // o consumiendo autorizacionToken (cajero) — nunca confiar en un valor del cliente.
  autorizadoPor?: string;
  autorizacionToken?: string;
  // venta a precio mayorista (lista Mayorista). El cliente marcado mayorista lo fuerza igual.
  mayorista?: boolean;
  // VENTA DEMORADA (1/12/2026): ya se cobró y no salió en el momento (corte de internet,
  // de luz o del servidor). Trae cuándo fue y lo que se cobró por cada renglón.
  // Nunca se rechaza por algo que cambió después.
  demorada?: { vendidaEn?: string; items: { sku: string; cantidad: number; precioUnitario: number }[] };
};

export type DevolverDto = {
  items: { sku: string; cantidad: number }[];
  // efectivo = registra egreso en la sesión de caja; mercadopago = vuelve por Mercado Pago
  reintegro?: 'efectivo' | 'mercadopago' | 'otro';
  sesionCajaId?: string;
  autorizadoPor?: string;
  autorizacionToken?: string;
  usuarioId?: string;
};

@Injectable()
export class VentasService {
  private readonly log = new Logger(VentasService.name);
  private readonly reembolsos: ReembolsosMP;

  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly facturacion: FacturacionService,
    private readonly caja: CajaService,
    private readonly mp: MercadoPagoService,
  ) {
    this.reembolsos = new ReembolsosMP(db, mp);
  }

  async registrar(dto: CrearVentaDto) {
    return dto.demorada ? this.registrarDemorada(dto) : this.registrarAhora(dto);
  }

  // ============================================================
  // NINGUNA VENTA SE PIERDE (Leandro, 1/12/2026)
  // ANTES: si la venta guardada en la caja volvía con cualquier error (cambió un
  // precio, se cerró la caja, venció un PIN, el servidor estaba caído), la caja la
  // borraba. AHORA: apenas llega se guarda tal cual; se prueba como siempre y, si una
  // regla la rechaza, entra por lo que se cobró con un control para administración.
  // Un corte contesta 503 y la caja la vuelve a mandar.
  // ============================================================
  private async registrarDemorada(dto: CrearVentaDto) {
    const id = String(dto.ventaId ?? '');
    if (!UUID.test(id)) throw new BadRequestException('La venta demorada llegó sin su número');

    // Lo primero es la copia. El PIN ya es un token de un solo uso: no se guarda.
    const { autorizacionToken: _t, autorizadoPor: _a, ...cuerpo } = dto;
    const copia = { ...cuerpo, items: (dto.items ?? []).map(({ gondolaToken: _g, ...i }) => i) };
    const { error: errCopia } = await this.db.rpc('guardar_venta_entrante', {
      p_venta: id, p_cuerpo: copia, p_sesion: UUID.test(String(dto.sesionCajaId ?? '')) ? dto.sesionCajaId : null, p_usuario: dto.usuarioId ?? null,
    });
    if (errCopia) {
      this.log.error(`venta demorada ${id}: no se pudo guardar la copia: ${errCopia.message}`);
      throw new ServiceUnavailableException(AVISO_CORTE);
    }

    let motivo: string;
    try {
      const venta = await this.registrarAhora(dto, true);
      if (!venta?.duplicada) await this.anotarDemora(id, dto);
      await this.marcarEntrante(id, 'registrada');
      return venta;
    } catch (e) {
      if (!esRechazo(e)) throw e; // un corte: la caja la reintenta
      motivo = e instanceof Error ? e.message : String(e);
      this.log.warn(`venta demorada ${id}: la manera de siempre la rechazó (${motivo}); entra por lo cobrado`);
    }

    try {
      const venta = await this.registrarPorLoCobrado(dto, motivo);
      await this.marcarEntrante(id, 'registrada', motivoClaro(motivo));
      return venta;
    } catch (e) {
      if (!esRechazo(e)) throw e;
      const problema = e instanceof Error ? e.message : String(e);
      this.log.error(`venta demorada ${id}: quedó guardada sin registrar: ${problema}`);
      await this.marcarEntrante(id, 'con_problema', problema);
      // la copia quedó en el servidor; la caja tampoco la borra
      throw new BadRequestException({ statusCode: 400, recibida: true, message: 'La venta quedó guardada, pero no se pudo registrar sola. Avisale a administración.' });
    }
  }

  private async marcarEntrante(id: string, estado: 'registrada' | 'con_problema', problema: string | null = null) {
    const { error } = await this.db.from('caja_ventas_entrantes')
      .update({ estado, problema, actualizada_en: new Date().toISOString() }).eq('venta_id', id);
    if (error) this.log.warn(`venta demorada ${id}: no pude marcarla ${estado}: ${error.message}`);
  }

  // Entró como siempre: queda con la hora en que se vendió. Si su caja ya estaba
  // cerrada, administración lo tiene que saber (el cierre no la contó).
  private async anotarDemora(id: string, dto: CrearVentaDto) {
    const vendidaEn = horaDeLaVenta(dto.demorada?.vendidaEn);
    const { error } = await this.db.from('ventas')
      .update({ vendida_en: vendidaEn, sincronizada_en: new Date().toISOString() }).eq('id', id);
    if (error) this.log.warn(`venta demorada ${id}: no pude guardar la hora: ${error.message}`);
    if (!dto.sesionCajaId) return;
    const { data: sesion } = await this.db.from('sesiones_caja').select('cerrada_en, caja:cajas(sucursal_id)').eq('id', dto.sesionCajaId).maybeSingle();
    if (!(sesion as any)?.cerrada_en) return;
    const cobrado = (dto.pagos ?? []).reduce((a, p) => a + Number(p.monto), 0);
    await this.control('sin_red', id, (sesion as any).caja?.sucursal_id ?? dto.sucursalId, {
      motivo: 'Entró después de cerrar la caja.', cobrado, vendida_en: vendidaEn, caja_cerrada: true, por_lo_cobrado: false,
    }, dto.usuarioId);
  }

  private async control(tipo: string, ventaId: string, sucursalId: string | null | undefined, datos: any, cajeroId?: string | null, autorizadoPor?: string | null) {
    const { error } = await this.db.from('caja_controles').insert({
      tipo, venta_id: ventaId, sucursal_id: sucursalId ?? null, datos, cajero_id: cajeroId ?? null, autorizado_por: autorizadoPor ?? null,
    });
    if (error) this.log.error(`no pude dejar el control «${tipo}» de la venta ${ventaId}: ${error.message}`);
  }

  private async registrarPorLoCobrado(dto: CrearVentaDto, motivo: string) {
    const cobrados = dto.demorada?.items ?? [];
    if (!cobrados.length) throw new BadRequestException('La venta demorada no trae lo que se cobró por cada producto');
    const items = await Promise.all(cobrados.map(async (i) => ({
      producto_id: await this.productoIdPorSku(i.sku),
      cantidad: Number(i.cantidad),
      precio_unitario: Math.round(Number(i.precioUnitario) * 100) / 100,
    })));
    if (items.some((i) => !Number.isFinite(i.cantidad) || !Number.isFinite(i.precio_unitario))) {
      throw new BadRequestException('La venta demorada trae un precio o una cantidad que no se entiende');
    }
    let sucursalId = dto.sucursalId;
    if (dto.sesionCajaId) {
      const { data: sesion, error: errSesion } = await this.db.from('sesiones_caja').select('caja:cajas(sucursal_id)').eq('id', dto.sesionCajaId).maybeSingle();
      frenarSiEsCorte(errSesion);
      sucursalId = (sesion as any)?.caja?.sucursal_id ?? dto.sucursalId;
    }
    const { data, error } = await this.db.rpc('registrar_venta_ya_cobrada', {
      p_venta_id: dto.ventaId,
      p_sucursal: sucursalId,
      p_items: items,
      p_pagos: dto.pagos,
      p_canal: dto.canal ?? 'mostrador',
      p_cliente_dni: dto.clienteDni ?? null,
      p_sesion_caja: dto.sesionCajaId ?? null,
      p_usuario: dto.usuarioId ?? null,
      p_vendida_en: horaDeLaVenta(dto.demorada?.vendidaEn),
      p_motivo: motivoClaro(motivo),
      p_mayorista: dto.mayorista ?? false,
      ...(clienteIdValido(dto.clienteId) ? { p_cliente_id: dto.clienteId } : {}),
    });
    if (yaEstaba(error)) return { venta_id: dto.ventaId, duplicada: true };
    frenarSiEsCorte(error);
    if (error) throw new BadRequestException(await this.enCastellano(error.message));
    const venta = data as any;
    if (venta?.duplicada) return venta;
    venta.items = await this.itemsTicket(venta.venta_id);
    if (!venta.prueba) {
      const esCtaCte = (dto.pagos ?? []).some((p) => p.medio === 'cta_cte' && Number(p.monto) > 0);
      await this.emitirSiCorresponde({ ...dto, sucursalId }, venta, esCtaCte);
    }
    return venta;
  }

  // La venta ya está registrada y el stock movido: no se revierte por un fallo de
  // numeración. El comprobante puede emitirse desde Facturación.
  private async emitirSiCorresponde(dto: CrearVentaDto, venta: any, esCtaCte: boolean) {
    if (!dto.comprobante) return;
    try {
      venta.comprobante = await this.emitirComprobanteVenta(dto, venta.venta_id, esCtaCte);
    } catch (e) {
      venta.comprobanteError = e instanceof Error ? e.message : 'No se pudo emitir el comprobante';
      this.log.error(`Venta ${venta.venta_id} sin comprobante: ${venta.comprobanteError}`);
    }
  }

  // ---- PRECIO DE LA GÓNDOLA (Juan Pablo, 1/12/2026) ----
  // Cada autorización vale para ese producto a ese precio. Devuelve quién firmó cada uno.
  private async usarGondola(dto: CrearVentaDto): Promise<{ porSku: Map<string, { precio: number; por: string }>; tokens: string[] }> {
    const porSku = new Map<string, { precio: number; por: string }>();
    const tokens: string[] = [];
    try {
      for (const i of dto.items ?? []) {
        if (i.precioGondola == null) continue;
        const precio = Math.round(Number(i.precioGondola) * 100) / 100;
        if (!Number.isFinite(precio) || precio <= 0) throw new BadRequestException('El precio de la góndola no es válido');
        if (!i.gondolaToken) throw new ForbiddenException('El precio de la góndola requiere el PIN de un encargado');
        const a = await this.caja.consumirEncargado(i.gondolaToken, 'precio_gondola');
        tokens.push(i.gondolaToken);
        if (a.datos?.sku !== i.sku || Math.abs(Number(a.datos?.precio) - precio) > 0.001) {
          throw new BadRequestException('El PIN del encargado era para otro producto o para otro precio. Pedíselo de nuevo.');
        }
        porSku.set(i.sku, { precio, por: a.usuarioId });
      }
    } catch (e) {
      await this.caja.liberarEncargado(tokens);
      throw e;
    }
    return { porSku, tokens };
  }

  // demorada = ya se cobró: la caja puede estar cerrada
  private async registrarAhora(dto: CrearVentaDto, demorada = false) {
    // un reintento de algo que ya entró no gasta de nuevo las autorizaciones
    if (dto.ventaId) {
      const { data: previa, error: errPrevia } = await this.db.from('ventas').select('id').eq('id', dto.ventaId).maybeSingle();
      frenarSiEsCorte(errPrevia);
      if ((previa as any)?.id && (previa as any).id === dto.ventaId) return { venta_id: dto.ventaId, duplicada: true } as any;
    }
    if (demorada && (dto.descuentoExtra ?? 0) > 0 && !dto.autorizadoPor && !dto.autorizacionToken) {
      throw new ForbiddenException('El descuento manual requiere autorización de un supervisor (PIN)');
    }
    // Si la venta entra por una caja abierta, la sucursal SIEMPRE se deriva de
    // la sesión (no del sucursalId que manda el cliente): así no se puede
    // cobrar en la caja de una sucursal y descontar stock de la otra. Además
    // valida que la sesión exista y esté abierta.
    let sucursalId = dto.sucursalId;
    if (dto.sesionCajaId) {
      const { data: sesion, error: errSesion } = await this.db
        .from('sesiones_caja')
        .select('cerrada_en, caja:cajas(sucursal_id)')
        .eq('id', dto.sesionCajaId)
        .maybeSingle();
      // antes, con la base caída decía «No existe la sesión» y la venta se perdía
      frenarSiEsCorte(errSesion);
      if (!sesion) throw new BadRequestException('No existe la sesión de caja');
      if (sesion.cerrada_en && !demorada) throw new BadRequestException('La sesión de caja está cerrada');
      const sucursalSesion = (sesion.caja as any)?.sucursal_id;
      if (sucursalSesion && dto.sucursalId && sucursalSesion !== dto.sucursalId) {
        throw new BadRequestException('La caja abierta pertenece a otra sucursal');
      }
      sucursalId = sucursalSesion ?? dto.sucursalId;
    }

    // SIN STOCK SE VENDE IGUAL en el mostrador (Juan Pablo, 1/12/2026: «se deja facturar
    // pero se arma un informe diario a administración»). Lo decide el servidor: los
    // pedidos, la web y WhatsApp siguen frenando.
    const enMostrador = !!dto.sesionCajaId && (dto.canal ?? 'mostrador') === 'mostrador';
    const itemsBase = await Promise.all(
      (dto.items ?? []).map(async (i) => ({
        sku: i.sku,
        producto_id: await this.productoIdPorSku(i.sku),
        cantidad: Number(i.cantidad),
      })),
    );
    const armarItems = (porSku: Map<string, { precio: number; por: string }>) => itemsBase.map(({ sku, ...i }) => {
      const g = porSku.get(sku);
      return { ...i, ...(enMostrador ? { vender_sin_stock: true } : {}), ...(g ? { precio_gondola: g.precio, gondola_autorizado_por: g.por } : {}) };
    });

    // MODO PRUEBA (22/10/2026, provisorio): la sucursal cobra de verdad con el
    // sistema viejo. La venta se registra para el arqueo y mueve stock, pero no va
    // a ARCA, no emite comprobante, no espera acreditaciones y no lleva cliente
    // (sin puntos ni deuda de cuenta corriente). Lo decide el servidor, no la caja.
    if (await this.sucursalEnModoPrueba(sucursalId)) {
      let autorizadoPrueba = dto.autorizadoPor;
      if (!autorizadoPrueba && dto.autorizacionToken) {
        const auth = await this.caja.consumirAutorizacion(dto.autorizacionToken);
        autorizadoPrueba = auth?.usuarioId;
      }
      const gondola = await this.usarGondola(dto);
      const { data, error } = await this.db.rpc('registrar_venta_prueba', {
        p_sucursal: sucursalId,
        p_items: armarItems(gondola.porSku),
        p_pagos: dto.pagos,
        p_canal: dto.canal ?? 'mostrador',
        p_sesion_caja: dto.sesionCajaId ?? null,
        p_usuario: dto.usuarioId ?? null,
        p_venta_id: dto.ventaId ?? null,
        p_descuento_extra: dto.descuentoExtra ?? 0,
        p_autorizado_por: autorizadoPrueba ?? null,
        p_mayorista: dto.mayorista ?? false,
      });
      if (yaEstaba(error)) return { venta_id: dto.ventaId, duplicada: true };
      if (error) await this.rechazarVenta(error, gondola.tokens);
      const venta = data as any;
      if (venta?.duplicada) return venta;
      venta.items = await this.itemsTicket(venta.venta_id);
      venta.prueba = true;
      return venta;
    }

    // Cta cte: validar ANTES de registrar la venta (si el límite no alcanza,
    // la venta no debe existir — evita ventas cobradas "a cuenta" sin asiento).
    const montoCtaCte = (dto.pagos ?? [])
      .filter((p) => p.medio === 'cta_cte')
      .reduce((s, p) => s + Number(p.monto), 0);
    if (montoCtaCte > 0) await this.validarCtaCte(dto.clienteDni, montoCtaCte, dto.clienteId);

    // Autorización de supervisor (PIN de un solo uso): habilita tanto el
    // descuento manual como forzar una venta por debajo del costo (liquidación
    // real). Si no vino ya autorizado por el propio gerente/dueño, se consume
    // el token cuando esté presente.
    let autorizadoPor = dto.autorizadoPor;
    if (!autorizadoPor && dto.autorizacionToken) {
      const auth = await this.caja.consumirAutorizacion(dto.autorizacionToken);
      autorizadoPor = auth?.usuarioId;
    }

    const gondola = await this.usarGondola(dto);
    const { data, error } = await this.db.rpc('registrar_venta', {
      p_sucursal: sucursalId,
      p_items: armarItems(gondola.porSku),
      p_pagos: dto.pagos,
      p_canal: dto.canal ?? 'mostrador',
      p_cliente_dni: dto.clienteDni ?? null,
      p_sesion_caja: dto.sesionCajaId ?? null,
      p_usuario: dto.usuarioId ?? null,
      p_venta_id: dto.ventaId ?? null,
      p_descuento_extra: dto.descuentoExtra ?? 0,
      p_autorizado_por: autorizadoPor ?? null,
      p_mayorista: dto.mayorista ?? false,
      ...(clienteIdValido(dto.clienteId) ? { p_cliente_id: dto.clienteId } : {}),
    });
    if (yaEstaba(error)) return { venta_id: dto.ventaId, duplicada: true } as any;
    if (error) await this.rechazarVenta(error, gondola.tokens);

    const venta = data as any;
    // reintento offline de una venta ya registrada: no volver a emitir comprobante
    if (venta?.duplicada) return venta;

    // renglones con precio final (para el ticket impreso)
    venta.items = await this.itemsTicket(venta.venta_id);

    await this.emitirSiCorresponde({ ...dto, sucursalId }, venta, montoCtaCte > 0);
    return venta;
  }

  // La base no registró la venta: las autorizaciones de góndola vuelven a servir. En un
  // corte no se sabe si entró, así que no se tocan (el reintento ve que ya está).
  private async rechazarVenta(error: any, tokens: string[]): Promise<never> {
    if (esCorte(error)) throw new ServiceUnavailableException(AVISO_CORTE);
    await this.caja.liberarEncargado(tokens);
    throw new BadRequestException(await this.enCastellano(error.message));
  }

  // sin la migración del modo prueba la columna no existe: cuenta como apagado
  private async sucursalEnModoPrueba(sucursalId?: string): Promise<boolean> {
    if (!sucursalId) return false;
    const { data, error } = await this.db.from('sucursales').select('caja_modo_prueba').eq('id', sucursalId).maybeSingle();
    // con la base caída no se adivina: una venta de prueba no puede ir a ARCA
    frenarSiEsCorte(error);
    return !error && (data as any)?.caja_modo_prueba === true;
  }

  // Emite el comprobante fiscal de la venta (FA/FB/REM) con numeración propia,
  // y corrige la cola ARCA que registrar_venta crea siempre como FB.
  private async emitirComprobanteVenta(dto: CrearVentaDto, ventaId: string, esCtaCte: boolean) {
    const tipo = dto.comprobante === 'A' ? 'FA' : dto.comprobante === 'R' ? 'REM' : 'FB';
    const { data: v } = await this.db.from('ventas').select('cliente_id').eq('id', ventaId).single();

    const receptor = dto.receptor
      ? {
          nombre: dto.receptor.nombre,
          docTipo: dto.comprobante === 'A' ? 'CUIT' : undefined,
          docNumero: dto.receptor.docNumero,
          condicionIva: dto.receptor.condicionIva ?? (dto.comprobante === 'A' ? 'responsable_inscripto' : undefined),
        }
      : undefined;

    const comprobante = await this.facturacion.emitir(
      {
        tipo,
        clienteId: v?.cliente_id ?? undefined,
        receptor,
        ventaId,
        condicionPago: esCtaCte ? 'cta_cte' : 'contado',
        sucursalId: dto.sucursalId,
        moverStock: false, // el stock ya lo movió registrar_venta
      },
      dto.usuarioId,
    );

    // cola ARCA: FA reemplaza al FB por defecto; el remito no es fiscal (sin CAE)
    if (tipo === 'FA') {
      await this.db.from('comprobantes_arca').update({ tipo: 'FA' }).eq('venta_id', ventaId);
    } else if (tipo === 'REM') {
      await this.db.from('comprobantes_arca').delete().eq('venta_id', ventaId);
    }
    return comprobante;
  }

  // Renglones de la venta con el precio final que cobró la base (no el del
  // display de la caja): es lo que se imprime en el ticket.
  private async itemsTicket(ventaId: string) {
    const { data } = await this.db
      .from('ventas_items')
      .select('cantidad, precio_unitario, producto:productos(sku, nombre)')
      .eq('venta_id', ventaId);
    return (data ?? []).map((r: any) => ({
      sku: r.producto?.sku,
      nombre: r.producto?.nombre,
      cantidad: Number(r.cantidad),
      precioUnitario: Number(r.precio_unitario),
      total: Math.round(Number(r.cantidad) * Number(r.precio_unitario) * 100) / 100,
    }));
  }

  // Devolución parcial desde caja: repone stock (RPC atómica con tope por lo ya
  // devuelto), emite la NC real si la venta tiene comprobante, y si el reintegro
  // es en efectivo registra el egreso en la sesión (para que cierre el arqueo).
  /**
   * Lo que va a devolver devolver_venta_parcial, con su misma cuenta: el precio del renglón por lo
   * que se devuelve, sin pasarse de lo cobrado menos las notas de crédito que ya tiene.
   */
  private async montoADevolver(ventaId: string, items: { producto_id: string; cantidad: number }[]): Promise<number> {
    const [{ data: renglones, error: e1 }, { data: venta, error: e2 }, { data: ncs, error: e3 }] = await Promise.all([
      this.db.from('ventas_items').select('producto_id, precio_unitario').eq('venta_id', ventaId),
      this.db.from('ventas').select('total').eq('id', ventaId).maybeSingle(),
      this.db.from('comprobantes_arca').select('monto').eq('venta_id', ventaId).in('tipo', ['NCA', 'NCB']),
    ]);
    const error = e1 ?? e2 ?? e3;
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const precio = new Map<string, number>();
    for (const r of (renglones ?? []) as any[]) precio.set(String(r.producto_id), Math.max(precio.get(String(r.producto_id)) ?? 0, Number(r.precio_unitario) || 0));
    const bruto = items.reduce((a, i) => a + Math.round(Number(i.cantidad) * (precio.get(String(i.producto_id)) ?? 0) * 100) / 100, 0);
    const total = Number((venta as any)?.total) || 0;
    const acreditado = ((ncs ?? []) as any[]).reduce((a, n) => a + (n.monto != null ? Number(n.monto) : total), 0);
    return Math.min(Math.round(bruto * 100) / 100, Math.max(total - acreditado, 0));
  }

  async devolver(ventaId: string, dto: DevolverDto) {
    const items = await Promise.all(
      (dto.items ?? []).map(async (i) => ({
        producto_id: await this.productoIdPorSku(i.sku),
        cantidad: Number(i.cantidad),
      })),
    );

    // Igual que en registrar(): sin autorizadoPor directo (gerente/dueño self),
    // se exige un token de PIN de un solo uso consumido acá mismo.
    let autorizadoPor = dto.autorizadoPor;
    if (!autorizadoPor && dto.autorizacionToken) {
      const auth = await this.caja.consumirAutorizacion(dto.autorizacionToken);
      autorizadoPor = auth?.usuarioId;
    }
    if (!autorizadoPor) throw new BadRequestException('La devolución requiere autorización de un supervisor (PIN)');

    // Por Mercado Pago (1/12/2026): antes de mover stock se mira que se pueda
    if (dto.reintegro === 'mercadopago') await this.exigirDueno(autorizadoPor);
    // En efectivo, solo lo que hay en la caja (3/12/2026, Leandro: «no permitir que la caja quede en
    // negativo»). Se mira ANTES: después ya volvió el stock y salió la nota de crédito.
    if (dto.reintegro === 'efectivo' && dto.sesionCajaId) {
      const [hay, aDevolver] = await Promise.all([this.caja.efectivoEnCaja(dto.sesionCajaId), this.montoADevolver(ventaId, items)]);
      const falta = mensajeSinEfectivo(hay, aDevolver, 'devolver');
      if (falta) throw new BadRequestException(falta);
    }
    const plan = dto.reintegro === 'mercadopago' ? await this.planDevolucionMP(ventaId, items) : null;

    const { data, error } = await this.db.rpc('devolver_venta_parcial', {
      p_venta: ventaId,
      p_items: items,
      p_usuario: dto.usuarioId ?? null,
      p_autorizado_por: autorizadoPor,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const resultado = data as any;
    const monto = Number(resultado.monto);

    // NC fiscal real, referenciando la factura original de la venta (si existe).
    // Una venta del modo prueba no tiene factura: su devolución no emite nada.
    let nc: any = null;
    const { data: vPrueba } = await this.db.from('ventas').select('es_prueba').eq('id', ventaId).maybeSingle();
    if ((vPrueba as any)?.es_prueba !== true) try {
      const { data: original } = await this.db
        .from('comprobantes')
        .select('id, tipo, cliente_id')
        .eq('venta_id', ventaId)
        .in('tipo', ['FA', 'FB', 'FC'])
        .maybeSingle();
      const letra = original ? original.tipo.slice(-1) : 'B';
      nc = await this.facturacion.emitir(
        {
          tipo: `NC${letra}` as any,
          clienteId: original?.cliente_id ?? undefined,
          referenciaId: original?.id ?? undefined,
          importe: monto,
          concepto: 'Devolución parcial de venta',
          observaciones: `Devolución parcial · venta ${ventaId}`,
        },
        dto.usuarioId,
      );
    } catch (e) {
      this.log.error(`Devolución ${ventaId} sin NC en comprobantes: ${e instanceof Error ? e.message : e}`);
    }

    // reintegro en efectivo: egreso de la sesión → el arqueo cierra
    if (dto.reintegro === 'efectivo' && dto.sesionCajaId) {
      const { error: errEgreso } = await this.db.from('caja_movimientos').insert({
        sesion_id: dto.sesionCajaId,
        tipo: 'egreso',
        monto,
        motivo: `Reintegro devolución venta ${ventaId.slice(0, 8)}`,
        usuario_id: dto.usuarioId ?? null,
      });
      // ya se miró arriba; si igual no entra (otro retiro al mismo tiempo), que quede a la vista en el registro
      if (errEgreso) this.log.error(`devolución ${ventaId}: el reintegro de ${monto} en efectivo no quedó en la caja (${errEgreso.message})`);
    }

    let mp: Reembolso | null = null;
    if (plan?.pago && monto > 0) {
      mp = await this.devolverPorMP(ventaId, 'devolucion', Math.min(monto, plan.disponible), plan.pago, dto.usuarioId, autorizadoPor);
    }

    return { ...resultado, nc, ...(mp ? { mp } : {}) };
  }

  // Juan Pablo (1/12/2026): «Si es con mercado pago el dueño puede hacer la misma». El
  // sistema la hace solo, pero la firma un dueño: con su usuario, su PIN o desde Aprobaciones.
  private async exigirDueno(usuarioId: string) {
    const { data, error } = await this.db.from('usuarios').select('rol, activo').eq('id', usuarioId).maybeSingle();
    frenarSiEsCorte(error);
    if (error || (data as any)?.rol !== 'dueno' || (data as any)?.activo === false) {
      throw new ForbiddenException('La plata de Mercado Pago la devuelve un dueño. Pedísela a distancia o elegí otro medio.');
    }
  }

  // ¿Esta devolución puede volver por Mercado Pago? Si no, se dice ANTES de tocar nada.
  private async planDevolucionMP(ventaId: string, items: { producto_id: string; cantidad: number }[]) {
    const plan = await this.reembolsos.plan(ventaId, 'devolucion');
    if (plan.cobrado <= 0) throw new BadRequestException('Esa venta no se pagó con Mercado Pago');
    if (!plan.pago) {
      throw new BadRequestException('Esa venta no tiene identificada la operación de Mercado Pago. Devolvé la plata desde la app de Mercado Pago y elegí «Otro medio».');
    }
    const { data: renglones, error } = await this.db.from('ventas_items').select('producto_id, precio_unitario').eq('venta_id', ventaId);
    frenarSiEsCorte(error);
    if (error) throw new BadRequestException('No se pudieron leer los precios de esa venta. Probá de nuevo.');
    const precio = new Map(((renglones ?? []) as any[]).map((r) => [r.producto_id, Number(r.precio_unitario)]));
    const estimado = items.reduce((a, i) => a + Math.round(i.cantidad * (precio.get(i.producto_id) ?? 0) * 100) / 100, 0);
    if (estimado > plan.disponible + 0.01) {
      throw new BadRequestException(`Por Mercado Pago quedan ${plata(plan.disponible)} para devolver y esto suma ${plata(estimado)}. Devolvé menos o elegí otro medio.`);
    }
    return plan;
  }

  private async devolverPorMP(
    ventaId: string, motivo: 'anulacion' | 'devolucion', monto: number,
    pago: { paymentId: string; cuenta: string; monto: number }, usuarioId?: string | null, autorizadoPor?: string | null,
  ): Promise<Reembolso> {
    let r: Reembolso;
    try {
      r = await this.reembolsos.devolver({ ventaId, motivo, monto, pago, usuarioId, autorizadoPor });
    } catch (e) {
      this.log.error(`venta ${ventaId}: no se pidió la devolución por MP: ${e instanceof Error ? e.message : e}`);
      r = { id: '', estado: 'error', monto, aviso: 'No se pudo pedir la devolución a Mercado Pago.' };
    }
    if (r.estado !== 'devuelto') {
      const { error } = await this.db.from('alertas_internas').insert({
        para_usuario: null, tipo: 'devolucion',
        titulo: `Falta devolver ${plata(monto)} por Mercado Pago`,
        detalle: [`Ticket ${ventaId.slice(-8).toUpperCase()}.`, r.aviso ?? '', 'Se puede reintentar desde Controles de caja: no se devuelve dos veces.'].filter(Boolean).join('\n'),
        referencia: { venta_id: ventaId, reembolso_id: r.id || null, link: '/controles-caja' },
      });
      if (error) this.log.error(`venta ${ventaId}: no salió el aviso de la devolución por MP pendiente: ${error.message}`);
    }
    return r;
  }

  async reintentarReembolso(id: string) {
    if (!UUID.test(id)) throw new BadRequestException('No existe esa devolución');
    return this.reembolsos.reintentar(id);
  }

  // ============================================================
  // DEVOLUCIÓN CON AUTORIZACIÓN A DISTANCIA (2026-09-09)
  // ANTES: la devolución solo salía con el PIN del supervisor tecleado en el
  // mostrador. Si no estaba, no había forma de avisarle y la nota de crédito no
  // se hacía. AHORA: la cajera pide, a los supervisores les llega WhatsApp +
  // campanita, aprueban desde /aprobaciones y acá se ejecuta la devolución con
  // el mismo circuito de siempre (stock + NC + egreso), autorizada por quien firmó.
  // ============================================================
  async pedirDevolucion(
    ventaId: string,
    dto: { items: { sku: string; cantidad: number }[]; reintegro?: 'efectivo' | 'mercadopago' | 'otro'; sesionCajaId?: string; motivo?: string; usuarioId?: string },
  ) {
    const items = (dto.items ?? [])
      .map((i) => ({ sku: String(i.sku ?? '').trim(), cantidad: Number(i.cantidad) }))
      .filter((i) => i.sku && Number.isFinite(i.cantidad) && i.cantidad > 0);
    if (!items.length) throw new BadRequestException('Elegí qué renglones se devuelven');
    const { data: venta, error } = await this.db
      .from('ventas')
      .select('id, sucursal_id, estado, items:ventas_items(cantidad, precio_unitario, producto:productos(sku, nombre))')
      .eq('id', ventaId)
      .maybeSingle();
    if (error || !venta) throw new BadRequestException('Venta inexistente');
    const porSku = new Map<string, any>(((venta as any).items ?? []).map((i: any) => [i.producto?.sku, i]));
    const detalle: { nombre: string; cantidad: number; precio: number }[] = [];
    let monto = 0;
    for (const it of items) {
      const v = porSku.get(it.sku);
      if (!v) throw new BadRequestException(`El producto ${it.sku} no está en esa venta`);
      if (it.cantidad > Number(v.cantidad)) throw new BadRequestException(`No se pueden devolver ${it.cantidad} de ${v.producto?.nombre}: la venta tiene ${v.cantidad}`);
      const precio = Number(v.precio_unitario);
      monto += precio * it.cantidad;
      detalle.push({ nombre: v.producto?.nombre ?? it.sku, cantidad: it.cantidad, precio });
    }
    monto = Math.round(monto * 100) / 100;
    const { data: previo } = await this.db
      .from('devoluciones_pendientes').select('id').eq('venta_id', ventaId).eq('estado', 'pendiente').maybeSingle();
    if (previo) throw new BadRequestException('Esa venta ya tiene una devolución esperando autorización');

    let cajaNombre: string | null = null;
    if (dto.sesionCajaId) {
      const { data: ses } = await this.db.from('sesiones_caja').select('caja:cajas(nombre)').eq('id', dto.sesionCajaId).maybeSingle();
      cajaNombre = (ses as any)?.caja?.nombre ?? null;
    }
    const { data: cajero } = dto.usuarioId
      ? await this.db.from('usuarios').select('nombre').eq('id', dto.usuarioId).maybeSingle()
      : { data: null as any };
    const reintegro = dto.reintegro === 'efectivo' || dto.reintegro === 'mercadopago' ? dto.reintegro : 'otro';
    // si no puede volver por Mercado Pago, se sabe antes de pedir la firma
    if (reintegro === 'mercadopago') {
      await this.planDevolucionMP(ventaId, await Promise.all(items.map(async (i) => ({ producto_id: await this.productoIdPorSku(i.sku), cantidad: i.cantidad }))));
    }
    const { data: pedido, error: e2 } = await this.db
      .from('devoluciones_pendientes')
      .insert({
        venta_id: ventaId, items, detalle, monto, reintegro,
        sesion_caja_id: dto.sesionCajaId ?? null, cajero_id: dto.usuarioId ?? null,
        sucursal_id: (venta as any).sucursal_id ?? null, caja_nombre: cajaNombre,
        motivo: (dto.motivo ?? '').trim() || null,
      })
      .select('id')
      .single();
    if (e2 || !pedido) throw new BadRequestException(`No se pudo registrar el pedido: ${e2?.message ?? 'sin datos'}`);

    // El aviso sale YA, a todos los supervisores, por los dos canales.
    const { data: sup } = await this.db
      .from('usuarios').select('id, nombre, telefono').in('rol', ['dueno', 'gerente']).eq('activo', true);
    const { data: suc } = await this.db.from('sucursales').select('nombre').eq('id', (venta as any).sucursal_id).maybeSingle();
    const pesos = '$' + Math.round(monto).toLocaleString('es-AR');
    const renglones = detalle.map((d) => `${d.cantidad}× ${d.nombre}`).join(', ');
    const titulo = `Devolución en caja: ${pesos} esperando tu autorización`;
    const texto = `${cajero?.nombre ?? 'La caja'} (${cajaNombre ?? 'caja'}${suc?.nombre ? ' · ' + suc.nombre : ''}) pide devolver ${renglones}${reintegro === 'efectivo' ? ', con reintegro en efectivo' : reintegro === 'mercadopago' ? '. La plata vuelve por Mercado Pago' : ''}.`;
    const link = `${(process.env.ADMIN_URL ?? 'https://odb-admin-production.up.railway.app').replace(/\/$/, '')}/aprobaciones`;
    const mensaje = `ODB · ${titulo}\n${texto}\nAprobala o rechazala acá: ${link}`;
    // Por WhatsApp la devolución va como tarjeta Placa roja (2/10/2026, pedido
    // de Leandro: "siempre que se detallen productos vamos a usar el paquete
    // gráfico de pedidos y lista de precio"). Antes llegaba "2× Fernet, 1× Coca"
    // en una sola línea. Se dibuja una vez para todos los supervisores y el
    // texto de siempre viaja como epígrafe: es lo que se lee en la notificación.
    const tarjeta = ((sup ?? []) as any[]).some((u) => u.telefono)
      ? await this.tarjetaDevolucion(pedido.id, { detalle, monto, reintegro, cajero: cajero?.nombre ?? null, caja: cajaNombre, sucursal: suc?.nombre ?? null })
      : null;
    const avisos: any[] = [];
    for (const u of (sup ?? []) as any[]) {
      await this.db.from('alertas_internas').insert({
        para_usuario: u.id, tipo: 'devolucion', titulo,
        detalle: `${texto} Aprobala o rechazala en Aprobaciones.`,
        referencia: { devolucion_id: pedido.id, venta_id: ventaId, link: '/aprobaciones' },
      });
      let whatsapp = false;
      if (u.telefono) {
        try {
          // si la tarjeta no se armó o no salió, va el texto como antes: el
          // aviso no se pierde nunca. Un envío "incierto" de la imagen también
          // cae al texto: a un supervisor le puede llegar dos veces, pero la
          // cajera está esperando con el cliente adelante.
          let r: { enviado: boolean; motivo?: string } | null = null;
          if (tarjeta) {
            r = await enviarImagenWhatsapp(this.db, u.telefono, tarjeta, mensaje, 'devolucion')
              .catch((e) => ({ enviado: false, motivo: e instanceof Error ? e.message : String(e) }));
            if (!r.enviado) this.log.warn(`la tarjeta de devolución a ${u.nombre} no salió (${r.motivo}): va el texto`);
          }
          if (!r?.enviado) r = await enviarTextoWhatsapp(this.db, u.telefono, mensaje, 'devolucion');
          whatsapp = !!r.enviado;
          if (!r.enviado) this.log.warn(`aviso de devolución a ${u.nombre} sin WhatsApp: ${r.motivo}`);
        } catch (e) { this.log.warn(`aviso de devolución a ${u.nombre} falló: ${e instanceof Error ? e.message : e}`); }
      }
      avisos.push({ usuario: u.nombre, campanita: true, whatsapp });
    }
    await this.db.from('devoluciones_pendientes').update({ avisos }).eq('id', pedido.id);
    this.log.log(`devolución pedida a distancia: venta ${ventaId.slice(0, 8)} ${pesos} · avisados ${avisos.length}`);
    return { id: pedido.id, monto, avisados: ((sup ?? []) as any[]).map((u) => String(u.nombre).split(' ')[0]) };
  }

  // La devolución pedida como tarjeta Placa roja: un renglón por producto
  // (cantidad, unitario y subtotal), lo que se devuelve en la píldora negra y,
  // en el recuadro, quién la pide y cómo se reintegra. WAHA baja la imagen de
  // una URL, así que va al bucket público (como las tarjetas del bot), con el
  // id del pedido en el nombre. Si no se puede dibujar o subir, null: sale el texto.
  private async tarjetaDevolucion(
    id: string,
    d: { detalle: { nombre: string; cantidad: number; precio: number }[]; monto: number; reintegro: 'efectivo' | 'mercadopago' | 'otro'; cajero: string | null; caja: string | null; sucursal: string | null },
  ): Promise<string | null> {
    try {
      const png = await cartelPedido({
        titulo: 'DEVOLUCIÓN',
        subtitulo: [d.caja ?? 'Caja', d.sucursal].filter(Boolean).join(' · '),
        renglones: d.detalle.map((x) => ({
          nombre: nombreParaCartel(x.nombre),
          cantidad: x.cantidad,
          unitario: x.precio,
          subtotal: Math.round(x.cantidad * x.precio * 100) / 100,
        })),
        total: d.monto,
        entrega: { titulo: `Pide ${d.cajero ?? 'la caja'}`, detalle: d.reintegro === 'efectivo' ? 'Reintegro en efectivo' : d.reintegro === 'mercadopago' ? 'Vuelve por Mercado Pago' : 'Sin reintegro en efectivo' },
        confirmar: false,
        pie: '',
        nota: 'Autorizala en Aprobaciones',
      });
      const ruta = `carteles/${new Date().toISOString().slice(0, 7)}/devolucion-${id}.png`;
      const { error } = await this.db.storage.from('publico').upload(ruta, png, { contentType: 'image/png', upsert: true });
      if (error) throw new Error(`no pude subirla: ${error.message}`);
      return this.db.storage.from('publico').getPublicUrl(ruta).data.publicUrl;
    } catch (e) {
      this.log.warn(`la tarjeta de la devolución ${id.slice(0, 8)} no se armó, el aviso va en texto: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  async estadoDevolucion(id: string) {
    const { data } = await this.db
      .from('devoluciones_pendientes')
      .select('id, estado, monto, respuesta, resultado, error, resuelto:usuarios!devoluciones_pendientes_resuelta_por_fkey(nombre)')
      .eq('id', id)
      .maybeSingle();
    if (!data) throw new BadRequestException('Pedido inexistente');
    const d = data as any;
    return { id, estado: d.estado, monto: Number(d.monto), respuesta: d.respuesta, resultado: d.resultado, error: d.error, resueltaPor: d.resuelto?.nombre ?? null };
  }

  // Lo que ve la bandeja de aprobaciones.
  async devolucionesPendientes() {
    const { data, error } = await this.db
      .from('devoluciones_pendientes')
      .select('id, monto, detalle, reintegro, caja_nombre, motivo, creada_en, cajero:usuarios!devoluciones_pendientes_cajero_id_fkey(nombre), sucursal:sucursales(nombre)')
      .eq('estado', 'pendiente')
      .order('creada_en');
    if (error) throw new BadRequestException(error.message);
    return (data ?? []) as any[];
  }

  // Firma del supervisor desde la bandeja: acá se ejecuta la devolución real.
  async resolverDevolucion(id: string, decision: 'aprobar' | 'rechazar', usuarioId: string, motivo?: string) {
    const { data: p } = await this.db.from('devoluciones_pendientes').select('*').eq('id', id).maybeSingle();
    if (!p) throw new BadRequestException('Pedido inexistente');
    if (p.estado !== 'pendiente') throw new BadRequestException('Ese pedido ya fue resuelto');
    const ahora = new Date().toISOString();
    const { data: quien } = await this.db.from('usuarios').select('nombre').eq('id', usuarioId).maybeSingle();
    const pesos = '$' + Math.round(Number(p.monto)).toLocaleString('es-AR');
    const avisarCajero = async (titulo: string, detalle: string) => {
      if (!p.cajero_id) return;
      await this.db.from('alertas_internas').insert({
        para_usuario: p.cajero_id, tipo: 'devolucion', titulo, detalle, referencia: { devolucion_id: id, venta_id: p.venta_id },
      });
    };
    if (decision === 'rechazar') {
      await this.db.from('devoluciones_pendientes')
        .update({ estado: 'rechazada', resuelta_por: usuarioId, resuelta_en: ahora, respuesta: motivo ?? null })
        .eq('id', id).eq('estado', 'pendiente');
      await avisarCajero(`Devolución de ${pesos} rechazada por ${quien?.nombre ?? 'un supervisor'}`, motivo ? `Motivo: ${motivo}` : 'Sin motivo indicado.');
      return { rechazada: true };
    }
    // si no la puede firmar, el pedido sigue pendiente para un dueño
    if (p.reintegro === 'mercadopago') await this.exigirDueno(usuarioId);
    try {
      const res: any = await this.devolver(p.venta_id, {
        items: p.items, reintegro: p.reintegro, sesionCajaId: p.sesion_caja_id ?? undefined,
        autorizadoPor: usuarioId, usuarioId: p.cajero_id ?? usuarioId,
      });
      const resultado = { monto: res?.monto ?? p.monto, nc: res?.nc ?? null, egreso: p.reintegro === 'efectivo' && !!p.sesion_caja_id, ...(res?.mp ? { mp: res.mp } : {}) };
      await this.db.from('devoluciones_pendientes')
        .update({ estado: 'aprobada', resuelta_por: usuarioId, resuelta_en: ahora, respuesta: motivo ?? null, resultado })
        .eq('id', id);
      await avisarCajero(`Devolución de ${pesos} autorizada por ${quien?.nombre ?? 'un supervisor'}`, [`Stock repuesto${resultado.egreso ? ' · egreso de caja registrado: entregá el efectivo' : ''}.`,
        res?.mp ? (res.mp.estado === 'devuelto' ? 'La plata ya volvió por Mercado Pago.' : 'La plata todavía no volvió por Mercado Pago: ya se avisó a los dueños. No la devuelvas en efectivo.') : ''].filter(Boolean).join('\n'));
      this.log.log(`devolución ${id.slice(0, 8)} autorizada por ${quien?.nombre ?? usuarioId} y ejecutada`);
      return { aprobada: true, ...resultado };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.db.from('devoluciones_pendientes')
        .update({ estado: 'error', resuelta_por: usuarioId, resuelta_en: ahora, error: msg })
        .eq('id', id);
      await avisarCajero(`La devolución de ${pesos} fue autorizada pero no se pudo ejecutar`, msg);
      throw new BadRequestException(`Se autorizó pero la devolución falló: ${msg}`);
    }
  }

  // La cuenta corriente exige cliente con cuenta habilitada y crédito disponible.
  // El cliente elegido llega por su id (los de cuenta corriente casi siempre tienen
  // CUIT y no DNI); si no, por el DNI como antes.
  private async validarCtaCte(clienteDni: string | undefined, monto: number, clienteId?: string) {
    const dni = clienteDni?.trim();
    const porId = clienteIdValido(clienteId);
    if (!dni && !porId) throw new BadRequestException('Cuenta corriente: identificá al cliente');
    const base = this.db.from('clientes').select('id, nombre, razon_social, cta_cte_habilitada, limite_credito');
    const { data: cliente } = porId
      ? await base.eq('id', clienteId as string).maybeSingle()
      : await base.eq('dni', dni as string).maybeSingle();
    if (!cliente) throw new BadRequestException('Cuenta corriente: el cliente no está registrado');
    if (!cliente.cta_cte_habilitada) {
      throw new BadRequestException(`${cliente.razon_social ?? cliente.nombre ?? 'El cliente'} no tiene cuenta corriente habilitada`);
    }
    const limite = Number(cliente.limite_credito ?? 0);
    if (limite > 0) {
      const { data: saldo } = await this.db.rpc('saldo_cuenta', { p_cliente: cliente.id });
      if (Number(saldo ?? 0) + monto > limite + 0.01) {
        throw new BadRequestException(
          `Supera el límite de crédito: saldo $${Number(saldo ?? 0).toLocaleString('es-AR')} + $${monto.toLocaleString('es-AR')} > límite $${limite.toLocaleString('es-AR')}`,
        );
      }
    }
  }

  async listar(f: { limite?: number; estado?: string; sucursalId?: string; medioPago?: string; dias?: number; buscar?: string } = {}) {
    // Con un medio elegido se buscan primero los pagos de ese medio: antes se
    // miraban las últimas 300 ventas y se filtraba ahí, así que una venta de
    // PedidosYa de hace unos días ya no aparecía (3/12/2026).
    let ventasDelMedio: string[] | null = null;
    if (f.medioPago) {
      const { data: ps, error: errPagos } = await this.db
        .from('pagos')
        .select('venta_id')
        .eq('medio', f.medioPago)
        .order('creado_en', { ascending: false })
        .limit(200);
      if (errPagos) throw new BadRequestException(errPagos.message);
      ventasDelMedio = [...new Set(((ps ?? []) as any[]).map((p) => p.venta_id).filter(Boolean))];
      if (!ventasDelMedio.length) return [];
    }
    let query = this.db
      .from('ventas')
      .select(
        `id, canal, estado, subtotal, descuento, total, vendida_en,
         sucursal:sucursales(nombre),
         cliente:clientes(dni, nombre, tipo),
         items:ventas_items(cantidad, precio_unitario, producto:productos(sku, nombre)),
         pagos(medio, monto)`,
      )
      .order('vendida_en', { ascending: false })
      .limit(Math.min((f.medioPago || f.buscar) ? 300 : (f.limite ?? 30), 300));
    if (ventasDelMedio) query = query.in('id', ventasDelMedio);
    if (f.estado) query = query.eq('estado', f.estado);
    if (f.sucursalId) query = query.eq('sucursal_id', f.sucursalId);
    if (f.dias) query = query.gte('vendida_en', new Date(Date.now() - f.dias * 86400_000).toISOString());
    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);

    let filas = (data ?? []) as any[];
    // medio de pago y búsqueda libre se filtran sobre la página (display intacto)
    if (f.medioPago) filas = filas.filter((v) => (v.pagos ?? []).some((p: any) => p.medio === f.medioPago));
    if (f.buscar?.trim()) {
      const t = f.buscar.trim().toLowerCase();
      filas = filas.filter((v) =>
        v.id.toLowerCase().includes(t) ||
        (v.cliente?.dni ?? '').includes(t) ||
        (v.cliente?.nombre ?? '').toLowerCase().includes(t),
      );
    }
    return filas.slice(0, f.limite ?? 50);
  }

  // ============================================================
  // DETALLE Y CAMBIO DE MEDIO DE PAGO (2026-09-12)
  // El cliente ya pagó y se arrepiente ("¿me lo podés pasar a efectivo?").
  // Antes la única salida era anular la venta y rehacerla: se perdía el
  // comprobante y se ensuciaba el arqueo. Ahora se cambian los pagos dejando
  // la venta y la factura como están (la factura no depende del medio), con
  // PIN de supervisor y auditoría de qué había antes.
  // ============================================================

  // Todo lo de una venta para el panel de la caja: renglones, pagos,
  // comprobante y los cambios de medio de pago que ya tuvo.
  async detalle(ventaId: string) {
    const { data, error } = await this.db
      .from('ventas')
      .select(
        `id, canal, estado, subtotal, descuento, total, vendida_en, sesion_caja_id,
         sucursal:sucursales(nombre),
         cliente:clientes(id, dni, nombre, tipo),
         items:ventas_items(cantidad, precio_unitario, producto:productos(sku, nombre)),
         pagos(id, medio, monto, terminal, mp_payment_id, monto_usd, cotizacion, vuelto)`,
      )
      .eq('id', ventaId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException('Esa venta no existe');
    const v = data as any;

    const { data: comprobantes } = await this.db
      .from('comprobantes')
      .select('id, tipo, punto_venta, numero, cae, cae_vencimiento, estado, emitido_en, total')
      .eq('venta_id', ventaId)
      .order('emitido_en', { ascending: false });

    const { data: cambios } = await this.db
      .from('ventas_cambios_pago')
      .select('pagos_antes, pagos_despues, motivo, mp_refund_id, mp_estado, creado_en, usuario:usuarios!ventas_cambios_pago_usuario_id_fkey(nombre), autorizante:usuarios!ventas_cambios_pago_autorizado_por_fkey(nombre)')
      .eq('venta_id', ventaId)
      .order('creado_en', { ascending: false });

    return {
      id: v.id,
      ticket: v.id.slice(-8).toUpperCase(),
      estado: v.estado,
      canal: v.canal,
      vendidaEn: v.vendida_en,
      sesionCajaId: v.sesion_caja_id,
      sucursal: v.sucursal?.nombre ?? null,
      cliente: v.cliente ?? null,
      subtotal: Number(v.subtotal),
      descuento: Number(v.descuento),
      total: Number(v.total),
      items: (v.items ?? []).map((i: any) => ({
        sku: i.producto?.sku ?? null,
        nombre: i.producto?.nombre ?? '—',
        cantidad: Number(i.cantidad),
        precioUnitario: Number(i.precio_unitario),
        total: Math.round(Number(i.cantidad) * Number(i.precio_unitario) * 100) / 100,
      })),
      pagos: (v.pagos ?? []).map((p: any) => ({
        id: p.id,
        medio: p.medio,
        terminal: p.terminal ?? null,
        monto: Number(p.monto),
        mpPaymentId: p.mp_payment_id ?? null,
        // en dólares: cuántos entregó, a cuánto y el vuelto en pesos (3/12/2026)
        usd: p.monto_usd != null ? Number(p.monto_usd) : null,
        cotizacion: p.cotizacion != null ? Number(p.cotizacion) : null,
        vuelto: p.vuelto != null ? Number(p.vuelto) : null,
        etiqueta: etiquetaPago({ medio: p.medio, terminal: p.terminal, usd: p.monto_usd, cotizacion: p.cotizacion }),
      })),
      comprobantes: (comprobantes ?? []).map((c: any) => ({
        id: c.id,
        tipo: c.tipo,
        numero: `${String(c.punto_venta).padStart(5, '0')}-${String(c.numero).padStart(8, '0')}`,
        cae: c.cae,
        caeVencimiento: c.cae_vencimiento,
        estado: c.estado,
        emitidoEn: c.emitido_en,
        total: Number(c.total),
      })),
      cambiosPago: (cambios ?? []).map((c: any) => ({
        antes: c.pagos_antes,
        despues: c.pagos_despues,
        motivo: c.motivo,
        mpRefundId: c.mp_refund_id,
        mpEstado: c.mp_estado,
        creadoEn: c.creado_en,
        usuario: c.usuario?.nombre ?? null,
        autorizante: c.autorizante?.nombre ?? null,
      })),
    };
  }

  // Reemplaza los pagos de una venta ya cobrada. Si lo que se saca es un pago
  // de Mercado Pago, PRIMERO se le devuelve la plata al cliente por MP: si el
  // reembolso falla, no se toca nada (si no, el arqueo diría efectivo y la
  // plata seguiría en la cuenta de MP).
  async cambiarMedioPago(
    ventaId: string,
    dto: {
      pagos: { medio: string; monto: number; terminal?: string }[];
      motivo?: string;
      autorizadoPor?: string;
      autorizacionToken?: string;
      usuarioId?: string;
    },
  ) {
    const pagos = (dto.pagos ?? [])
      .map((p) => ({
        medio: String(p.medio ?? '').trim(),
        monto: Math.round(Number(p.monto) * 100) / 100,
        terminal: p.terminal?.trim() || undefined,
      }))
      .filter((p) => p.medio && Number.isFinite(p.monto) && p.monto > 0);
    if (!pagos.length) throw new BadRequestException('Indicá con qué queda pagada la venta');

    let autorizadoPor = dto.autorizadoPor;
    if (!autorizadoPor && dto.autorizacionToken) {
      const auth = await this.caja.consumirAutorizacion(dto.autorizacionToken);
      autorizadoPor = auth?.usuarioId;
    }
    if (!autorizadoPor) throw new BadRequestException('Cambiar el medio de pago requiere autorización de un supervisor (PIN)');

    const { data: venta } = await this.db.from('ventas').select('id, total, estado').eq('id', ventaId).maybeSingle();
    if (!venta) throw new BadRequestException('Esa venta no existe');
    if ((venta as any).estado !== 'completada') throw new BadRequestException('La venta no está completada');
    const suma = pagos.reduce((a, p) => a + p.monto, 0);
    if (Math.abs(suma - Number((venta as any).total)) > 0.01) {
      throw new BadRequestException(
        `Los pagos suman $${suma.toLocaleString('es-AR')} y la venta es de $${Number((venta as any).total).toLocaleString('es-AR')}`,
      );
    }

    // ¿había Mercado Pago y deja de haberlo (o baja el importe)? → devolver la diferencia
    const { data: pagosActuales } = await this.db
      .from('pagos').select('medio, monto').eq('venta_id', ventaId);
    const mpAntes = ((pagosActuales ?? []) as any[])
      .filter((p) => p.medio === 'mercadopago')
      .reduce((a, p) => a + Number(p.monto), 0);
    const mpDespues = pagos.filter((p) => p.medio === 'mercadopago').reduce((a, p) => a + p.monto, 0);
    const aDevolver = Math.round((mpAntes - mpDespues) * 100) / 100;

    let mp: { paymentId: string; refundId: string | null; estado: string } | null = null;
    if (aDevolver > 0) {
      // si ya volvió plata por Mercado Pago (una devolución o una anulación a medias),
      // devolver otra vez el total sería pagarle de más
      const { data: yaPedidos, error: errPedidos } = await this.db.from('ventas_reembolsos_mp').select('id, estado').eq('venta_id', ventaId);
      frenarSiEsCorte(errPedidos);
      if (errPedidos) throw new BadRequestException('No se pudo revisar si ya se devolvió plata de esa venta. Probá de nuevo.');
      if ((yaPedidos ?? []).length) throw new BadRequestException('De esa venta ya se pidió una devolución por Mercado Pago. El medio de pago no se puede cambiar.');
      const pagoMP = await this.mp.pagoMPDeVenta(ventaId);
      if (!pagoMP) {
        throw new BadRequestException(
          'Esa venta no tiene identificada la operación de Mercado Pago, así que no se puede devolver automáticamente. Devolvela desde la app de Mercado Pago y avisá a gerencia.',
        );
      }
      const total = Math.abs(aDevolver - pagoMP.monto) < 0.01;
      const r = await this.mp.reembolsar(pagoMP.paymentId, total ? undefined : aDevolver, pagoMP.cuenta);
      mp = { paymentId: pagoMP.paymentId, refundId: r.refundId, estado: r.estado };
    }

    const { data, error } = await this.db.rpc('cambiar_medio_pago_venta', {
      p_venta: ventaId,
      p_pagos: pagos,
      p_usuario: dto.usuarioId ?? null,
      p_autorizado_por: autorizadoPor,
      p_motivo: dto.motivo ?? null,
      p_mp: mp,
    });
    if (error) {
      // el reembolso ya salió: que quede el rastro aunque el cambio no entre
      if (mp) this.log.error(`Venta ${ventaId}: se reembolsó MP ${mp.paymentId} pero falló el cambio de pagos: ${error.message}`);
      throw new BadRequestException(this.traducirError(error.message));
    }
    this.log.log(`Venta ${ventaId}: medio de pago cambiado por ${dto.usuarioId ?? '—'} (autorizó ${autorizadoPor})${mp ? ` · devuelto por MP ${mp.refundId ?? mp.paymentId}` : ''}`);
    return { ...(data as any), mp };
  }

  async resumenHoy() {
    const desde = new Date();
    desde.setHours(0, 0, 0, 0);
    const { data, error } = await this.db
      .from('ventas')
      .select('total, descuento, canal, sucursal:sucursales(nombre)')
      .eq('estado', 'completada')
      .gte('vendida_en', desde.toISOString());
    if (error) throw new BadRequestException(error.message);

    const ventas = (data ?? []) as any[];
    const facturado = ventas.reduce((s, v) => s + Number(v.total), 0);
    const descuentos = ventas.reduce((s, v) => s + Number(v.descuento), 0);
    const porSucursal: Record<string, { facturado: number; tickets: number }> = {};
    const porCanal: Record<string, number> = {};
    for (const v of ventas) {
      const suc = v.sucursal?.nombre ?? '—';
      porSucursal[suc] ??= { facturado: 0, tickets: 0 };
      porSucursal[suc].facturado += Number(v.total);
      porSucursal[suc].tickets += 1;
      porCanal[v.canal] = (porCanal[v.canal] ?? 0) + Number(v.total);
    }

    // medios de pago del día
    const { data: pagos } = await this.db
      .from('pagos')
      .select('medio, monto, venta:ventas!inner(vendida_en, estado)')
      .gte('venta.vendida_en', desde.toISOString())
      .eq('venta.estado', 'completada');
    const porMedio: Record<string, number> = {};
    for (const p of (pagos ?? []) as any[]) porMedio[p.medio] = (porMedio[p.medio] ?? 0) + Number(p.monto);

    return {
      tickets: ventas.length,
      facturado,
      descuentos,
      ticketPromedio: ventas.length ? facturado / ventas.length : 0,
      porSucursal,
      porMedio,
      porCanal,
    };
  }

  // ============================================================
  // ANULAR UN TICKET (1/12/2026)
  // Juan Pablo: «La cajera puede anularlo con pin supervisor no del dueño». La plata:
  // «Según mercado pago».
  // - La cajera anula los tickets de SU caja abierta, con motivo y el PIN de un
  //   encargado atado a ese ticket. Gerente y dueño, con su usuario, como siempre.
  // - Un ticket pagado con Mercado Pago lo anula un DUEÑO («si es con mercado pago el
  //   dueño puede hacer la misma»). El PIN de un encargado no mueve esa plata.
  // - Mercado Pago devuelve ANTES de anular: si no contesta o no acepta, no se anula.
  //   Al reintentar se sigue con la misma devolución, así que no se repite.
  // - El resto se dice en pantalla: el sistema no mueve plata del posnet ni del banco.
  // ============================================================
  async anular(
    ventaId: string,
    d: { usuarioId?: string; esJefe: boolean; esDueno?: boolean; autorizacionToken?: string; motivo?: string },
  ) {
    if (!UUID.test(String(ventaId ?? ''))) throw new BadRequestException('Elegí el ticket que se anula');
    const motivo = String(d.motivo ?? '').trim().slice(0, 300);
    const { data: fila, error: errVenta } = await this.db
      .from('ventas')
      .select('id, total, estado, es_prueba, sucursal_id, sesion:sesiones_caja(usuario_id, cerrada_en), pagos(medio, monto, terminal, monto_usd, vuelto)')
      .eq('id', ventaId)
      .maybeSingle();
    frenarSiEsCorte(errVenta);
    if (errVenta) throw new BadRequestException('No se pudo leer ese ticket. Probá de nuevo.');
    if (!fila) throw new BadRequestException('Ese ticket no existe');
    const v = fila as any;
    if (v.estado !== 'completada') throw new BadRequestException('Ese ticket ya está anulado');
    const pagos = ((v.pagos ?? []) as any[]).map((p) => ({
      medio: String(p.medio), monto: Number(p.monto), terminal: p.terminal ?? null,
      ...(p.medio === 'dolares' ? { usd: Number(p.monto_usd) || 0, vuelto: Number(p.vuelto) || 0 } : {}),
    }));

    if (!d.esDueno && pagos.some((p) => p.medio === 'mercadopago')) {
      throw new ForbiddenException('Se pagó con Mercado Pago, así que la plata la devuelve un dueño. Este ticket lo anula un dueño con su usuario.');
    }
    if (!d.esJefe) {
      if (!motivo) throw new BadRequestException('Escribí por qué se anula');
      if (!v.sesion || v.sesion.usuario_id !== d.usuarioId) throw new BadRequestException('Solo podés anular tickets de tu caja. Este lo anula un dueño.');
      if (v.sesion.cerrada_en) throw new BadRequestException('Esa caja ya se cerró. Este ticket lo anula un dueño.');
      if (pagos.some((p) => p.medio === 'cta_cte')) throw new BadRequestException('Se pagó con cuenta corriente: hay que corregir la deuda. Este ticket lo anula un dueño.');
      const { data: devueltos, error: errDev } = await this.db.from('movimientos_stock').select('id')
        .eq('referencia_tipo', 'devolucion_parcial').eq('referencia_id', ventaId).limit(1);
      frenarSiEsCorte(errDev);
      if (errDev) throw new BadRequestException('No se pudo revisar si ese ticket tuvo devoluciones. Probá de nuevo.');
      if ((devueltos ?? []).length) throw new BadRequestException('Ese ticket ya tuvo una devolución. Lo anula un dueño.');
    }

    const plan = pagos.some((p) => p.medio === 'mercadopago') ? await this.reembolsos.plan(ventaId, 'anulacion') : null;
    // en modo prueba se cobró con el Crack: si no hay operación de ODB, no hay qué devolver acá
    const porMP = !!plan && plan.disponible > 0 && !!plan.pago;
    let autorizadoPor: string | null = d.usuarioId ?? null;
    if (!d.esJefe) {
      if (!d.autorizacionToken) throw new ForbiddenException('Anular un ticket requiere el PIN de un encargado');
      const a = await this.caja.consumirEncargado(d.autorizacionToken, 'anular');
      if (String(a.datos?.ventaId ?? '') !== String(ventaId).toLowerCase()) {
        throw new BadRequestException('El PIN del encargado era para otro ticket. Pedíselo de nuevo.');
      }
      autorizadoPor = a.usuarioId;
    }

    if (porMP) {
      const r = await this.reembolsos.devolver({
        ventaId, motivo: 'anulacion', monto: plan!.disponible, pago: plan!.pago!, usuarioId: d.usuarioId, autorizadoPor,
      });
      if (r.estado !== 'devuelto') {
        throw new BadRequestException(`${r.aviso ?? 'Mercado Pago no devolvió la plata.'} El ticket no se anuló. Probá de nuevo: no se devuelve dos veces.`);
      }
    }

    const { data, error } = await this.db.rpc('anular_venta', { p_venta: ventaId, p_usuario: d.usuarioId ?? null });
    if (error) {
      if (porMP) this.log.error(`Venta ${ventaId}: MP ya devolvió la plata pero no se anuló: ${error.message}`);
      frenarSiEsCorte(error);
      throw new BadRequestException(porMP
        ? 'Mercado Pago ya devolvió la plata, pero el ticket no se anuló. Probá de nuevo: no se devuelve dos veces.'
        : await this.enCastellano(error.message));
    }

    const queHacer = pagos.map((p) => {
      const monto = plata(p.monto);
      if (p.medio === 'efectivo') return `Devolvele ${monto} en efectivo.`;
      if (p.medio === 'dolares') {
        const usd = `US$ ${Number((p as any).usd || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
        return Number((p as any).vuelto) > 0 ? `Devolvele ${usd} y que te devuelva el vuelto de ${plata((p as any).vuelto)}.` : `Devolvele ${usd}.`;
      }
      if (p.medio === 'mercadopago') return porMP ? `Mercado Pago ya devolvió ${plata(plan!.disponible)}.` : v.es_prueba ? `Los ${monto} de Mercado Pago se cobraron con el Crack: devolvelos desde ahí.` : `Devolvé ${monto} desde la app de Mercado Pago: no vuelven solos.`;
      if (p.medio === 'tarjeta') return `Anulá ${monto} en el posnet${p.terminal === 'getnet' ? ' Getnet' : p.terminal === 'clover' ? ' Clover' : ''}.`;
      if (p.medio === 'cta_cte') return `La deuda de ${monto} no se saca sola: corregila en Cuentas corrientes.`;
      if (p.medio === 'transferencia') return `Los ${monto} de la transferencia se devuelven desde el banco: avisale a administración.`;
      if (p.medio === 'pedidosya') return `Los ${monto} los cobró PedidosYa: el pedido se cancela o se reclama desde PedidosYa. Avisale a administración.`;
      return `Quedan ${monto} para devolver (${etiquetaMedio(p.medio, p.terminal)}).`;
    });
    await this.control('anulacion', ventaId, v.sucursal_id, {
      motivo: motivo || null, total: Number(v.total), pagos, por_mercado_pago: porMP ? plan!.disponible : 0,
    }, d.usuarioId, autorizadoPor);
    return { anulada: true, total: Number((data as any)?.total ?? v.total), queHacer };
  }

  // Lo que ve el cajero al pedir el DNI: categoría e historial resumido
  // Busca por DNI o por CUIT: en el mostrador tanto da lo que tenga a mano el
  // cliente, y los de cuenta corriente casi siempre dan el CUIT.
  //
  // 3/12/2026: un mismo CUIT puede ser varias cuentas (una administración con varios
  // edificios: 110 CUIT de los 1.084). Antes se traía una cualquiera; ahora, si hay
  // más de una, vuelven todas como `opciones` y el cajero elige.
  async clientePorDni(dni: string) {
    const doc = String(dni ?? '').trim();
    const soloDigitos = doc.replace(/\D/g, '');

    // DNI tal cual o con puntos («30.123.456»)
    let { data: cliente, error } = await this.db
      .from('clientes')
      .select(COLUMNAS_CLIENTE_CAJA)
      .eq('dni', doc)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!cliente && soloDigitos && soloDigitos !== doc && soloDigitos.length <= 9) {
      const r = await this.db.from('clientes').select(COLUMNAS_CLIENTE_CAJA).eq('dni', soloDigitos).maybeSingle();
      cliente = r.data ?? null;
    }

    // por CUIT, con y sin guiones (se guarda de las dos formas según de dónde vino)
    if (!cliente && soloDigitos.length === 11) {
      const conGuiones = `${soloDigitos.slice(0, 2)}-${soloDigitos.slice(2, 10)}-${soloDigitos.slice(10)}`;
      const { data } = await this.db
        .from('clientes')
        .select(COLUMNAS_CLIENTE_CAJA)
        .or(`cuit.eq.${soloDigitos},cuit.eq.${conGuiones}`)
        .order('cta_cte_habilitada', { ascending: false, nullsFirst: false })
        .order('creado_en', { ascending: true })
        .limit(20);
      const lista = (data ?? []) as any[];
      if (lista.length > 1) {
        return {
          existe: false,
          dni: doc,
          opciones: lista.map((c) => ({
            id: c.id,
            dni: c.dni ?? null,
            cuit: c.cuit ?? null,
            nombre: c.razon_social ?? c.nombre ?? null,
            domicilio: c.domicilio ?? null,
            ctaCte: c.cta_cte_habilitada === true,
          })),
        };
      }
      cliente = lista[0] ?? null;
    }
    if (!cliente) return { existe: false, dni: doc };
    return this.resumenClienteCaja(cliente);
  }

  // El cliente que el cajero eligió de la lista: por su id, tenga DNI o no
  async clientePorId(id: string) {
    if (!clienteIdValido(id)) throw new BadRequestException('Cliente inválido');
    const { data: cliente, error } = await this.db.from('clientes').select(COLUMNAS_CLIENTE_CAJA).eq('id', id).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!cliente) return { existe: false, dni: '' };
    return this.resumenClienteCaja(cliente);
  }

  private async resumenClienteCaja(cliente: any) {

    const { data: ventas } = await this.db
      .from('ventas')
      .select('total')
      .eq('cliente_id', cliente.id)
      .eq('estado', 'completada');
    const compras = ventas?.length ?? 0;
    const gastado = (ventas ?? []).reduce((s, v) => s + Number(v.total), 0);
    // Perfil de compra: con 3 compras o más, el cajero ve qué suele llevar y
    // cada cuánto viene. Sirve para atender ("¿le pongo el Speed de siempre?")
    // y para que el sistema catalogue solo al cliente por lo que consume.
    const { data: perfilRaw } = await this.db.rpc('perfil_compra', { p_cliente: cliente.id });
    const perfil: any = perfilRaw ?? {};

    // Cuenta corriente: el cajero tiene que poder decirle al cliente cuánto
    // debía ANTES de esta venta. Saldo positivo = debe.
    const saldo = Number((cliente as any).saldo_cta_cte ?? 0);
    const limite = Number((cliente as any).limite_credito ?? 0);
    return {
      existe: true,
      ...cliente,
      razonSocial: (cliente as any).razon_social ?? null,
      aceptaMarketing: cliente.acepta_marketing === true,
      ctaCte: {
        habilitada: (cliente as any).cta_cte_habilitada === true,
        saldo, // > 0 = el cliente debe
        limite,
        disponible: limite > 0 ? Math.max(limite - saldo, 0) : null,
      },
      compras,
      ticketPromedio: compras ? Math.round(gastado / compras) : 0,
      perfil: perfil?.listo === true
        ? {
            compras: perfil.compras,
            gastado: perfil.gastado,
            ticketPromedio: perfil.ticketPromedio,
            cadaCuantosDias: perfil.cadaCuantosDias,
            diasDesdeUltima: perfil.diasDesdeUltima,
            rubros: perfil.rubros ?? [],
            habituales: perfil.habituales ?? [],
          }
        : null,
      // cuántas compras faltan para que el perfil aparezca
      faltanParaPerfil: perfil?.listo === true ? 0 : Math.max(0, 3 - Number(perfil?.compras ?? 0)),
    };
  }

  // Alta del contacto de WhatsApp desde la caja. Es lo único que el cajero puede
  // tocar del cliente: teléfono y consentimiento, nada fiscal ni de crédito.
  // Sin este dato no hay a quién difundir: la lista se construye acá, cliente
  // por cliente, en el momento en que la persona está enfrente.
  async sumarContactoWhatsapp(dni: string, dto: { telefono?: string; acepta: boolean; clienteId?: string }, usuarioId?: string) {
    const doc = String(dni ?? '').trim();
    const porId = clienteIdValido(dto.clienteId);
    if (!doc && !porId) throw new BadRequestException('Falta el DNI del cliente');

    const telefono = String(dto.telefono ?? '').replace(/\D/g, '');
    if (telefono && telefono.length < 10) {
      throw new BadRequestException('El teléfono tiene que tener al menos 10 dígitos (con característica, sin 0 ni 15)');
    }

    // el cliente elegido en la caja va por su id: el de CUIT puede no tener DNI
    const { data: cliente } = porId
      ? await this.db.from('clientes').select('id').eq('id', dto.clienteId as string).maybeSingle()
      : await this.db.from('clientes').select('id').eq('dni', doc).maybeSingle();
    if (!cliente) throw new BadRequestException('Primero registrá al cliente en la venta');

    const cambios: Record<string, any> = { acepta_marketing: dto.acepta };
    if (telefono) cambios.telefono = telefono;
    // el opt-out queda fechado: es la prueba de que se respetó la baja
    cambios.marketing_optout_en = dto.acepta ? null : new Date().toISOString();
    if (dto.acepta) cambios.consentimiento_datos = new Date().toISOString();

    const { error } = await this.db.from('clientes').update(cambios).eq('id', cliente.id);
    if (error) throw new BadRequestException(error.message);

    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null,
      accion: dto.acepta ? 'alta_contacto_whatsapp' : 'baja_contacto_whatsapp',
      entidad: 'clientes',
      entidad_id: cliente.id,
      datos_despues: { telefono: telefono || undefined, acepta: dto.acepta },
    });

    return { ok: true, telefono: telefono || undefined, aceptaMarketing: dto.acepta };
  }

  private async productoIdPorSku(sku: string): Promise<string> {
    const { data, error } = await this.db
      .from('productos')
      .select('id')
      .eq('sku', sku)
      .maybeSingle();
    frenarSiEsCorte(error);
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException(`No existe el producto ${sku}`);
    return data.id;
  }

  // Lo que dice la base, con el nombre del producto en lugar de su código interno
  private async enCastellano(mensaje: string): Promise<string> {
    const id = /producto ([0-9a-f]{8}-[0-9a-f-]{27})/i.exec(mensaje)?.[1];
    if (!id) return this.traducirError(mensaje);
    const { data } = await this.db.from('productos').select('nombre').eq('id', id).maybeSingle();
    const nombre = (data as any)?.nombre ? `«${(data as any).nombre}»` : 'Un producto';
    if (/no tiene precio de lista/i.test(mensaje)) {
      return `${nombre} no tiene precio cargado, así que no se puede vender. Avisale a administración para que lo cargue.`;
    }
    return this.traducirError(mensaje.replace(/(El |el )?producto [0-9a-f]{8}-[0-9a-f-]{27}/i, nombre));
  }

  private traducirError(mensaje: string): string {
    if (mensaje.includes('permission denied')) {
      return 'El backend no tiene permisos de escritura: falta la SUPABASE_SERVICE_KEY en apps/api/.env';
    }
    return mensaje;
  }
}
