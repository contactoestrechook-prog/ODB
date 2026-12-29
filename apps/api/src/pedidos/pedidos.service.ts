import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { FacturacionService } from '../facturacion/facturacion.service';
import { cuentaParaEntregar, type CuentaParaEntregar } from './entregar-cta-cte';
import { rolesDe } from '../auth/roles';
import { SupabaseClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { RAZONAMIENTO_HAIKU } from '../comun/modelos';
import { SUPABASE } from '../supabase.provider';
import { NotificarService } from '../mensajes/notificar.service';
import { esPasoAtras, motivoSinPasoAtras, pasoAtras, transicionValida } from './transiciones';
import { verificarFirmaMercadoPago } from '../comun/firmas';
import { fetchConTimeout } from '../comun/http';
import { celularWhatsapp, enviarTextoWhatsapp } from '../comun/whatsapp';
import { hayWhatsapp, Lineas } from '../comun/lineas';
import { diaCompleto, leerRepartos, textoRepartosCompletos } from '../comun/repartos-completos';
import { sinRestosDeMarcado, textoONulo, unirLimpio } from '../comun/texto-limpio';
import { exigirPrecio } from './sin-precio';
import { faltasEnSistema, reservadoDelRenglon, stockDe } from './sin-stock';
import {
  armarEnvio, avisoAlCliente, clasificar, cobroDe, COLUMNAS_ENVIO, ESTADOS_ACTIVOS, fechaBA, FRANJAS, lineaDeCambioDeEnvio, medioPorDefecto, ordenarEnvios,
  ROLES_DEL_LOCAL_QUE_LLEVAN, ROLES_QUE_LLEVAN, type Envio, type FilaEnvio,
} from './envios';
import { anotarAliasPasado, avisoConAlias, pasarAliasPendiente } from './alias-pendiente';
import { EVENTO_AVISO, lineaDeAviso, lineaDePregunta, lineaSinAviso, sacadosSinAviso, type CambioConsultado } from './aviso-faltante';
import { cambiosAbiertos, CODIGO_CAMBIO_SIN_RESPUESTA, mensajeDeCambiosAbiertos, PASOS_QUE_CIERRAN } from './cambio-sin-respuesta';
import { lineasDeEdicion } from './editar-pedido';
import { avisarRecibido, EVENTO_RECIBIDO, lineaDeRecibido } from './aviso-recibido';
import { contadoParaEntregar, renglonesParaCobrar, totalContado } from './cobro-contado';
import { esEntregaDeshecha, lineaEntregaDeshecha, mensajeAlNoDeshacer, plata as plataEntera, queHacerAlDeshacerEntrega, type EntregaDeshecha } from './deshacer-entrega';

// Radio (m) para considerar que el cliente "está llegando" y asignarle estacionamiento.
const GEOFENCE_M = 400;

// Distancia entre dos coordenadas en metros (haversine).
function distanciaM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const t = (g: number) => (g * Math.PI) / 180;
  const dLat = t(lat2 - lat1), dLng = t(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(t(lat1)) * Math.cos(t(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// Pipeline de pedidos externos (PedidosYa, web, pick-up).
// El canal real se codifica en el prefijo de la referencia (PY- / WEB- / PICKUP-)
// hasta aplicar db/migracion-pedidos.sql (suma 'pedidosya' al enum y funciones atómicas).

export type ItemPedidoYa = {
  sku?: string;
  name: string;
  quantity: number;
};

export type PedidoYaPayload = {
  orderId: string | number;
  customer?: { name?: string; dni?: string };
  items: ItemPedidoYa[];
  notes?: string;
};

// Velocidad urbana promedio para estimar el ETA del repartidor (~22 km/h)
const METROS_POR_MIN = 360;

// Por dónde entró un pedido (6/10/2026). Los nuevos lo traen en pedidos.origen;
// los viejos se deducen del código (PY-, TN-, WA-) como hacía la cola.
export type OrigenPedido = 'bot' | 'web' | 'app' | 'panel' | 'pedidosya' | 'tiendanube' | 'simulador';
/** los pedidos del botón «Simular PedidosYa»: suenan en las cajas, pero no se entregan */
export const ORIGEN_PRUEBA = 'simulador';
export function origenDe(p: { origen?: string | null; qr_retiro?: string | null; canal?: string | null }): string {
  if (p.origen) return p.origen;
  const qr = String(p.qr_retiro ?? '');
  if (qr.startsWith('PY-')) return 'pedidosya';
  if (qr.startsWith('TN-')) return 'tiendanube';
  if (qr.startsWith('WA-') || p.canal === 'whatsapp') return 'panel';
  return String(p.canal ?? 'otro');
}

const NOMBRE_ORIGEN: Record<string, string> = {
  bot: 'el WhatsApp de la casa (bot)',
  web: 'la tienda web',
  app: 'la app',
  panel: 'el panel (cargado a mano)',
  pedidosya: 'PedidosYa',
  tiendanube: 'Tiendanube',
  simulador: 'el botón «Pedido de prueba» (no es un pedido real)',
  charla:'una charla de WhatsApp (pasada a pedido en el panel)',
  pickup: 'la tienda web o la app',
  domicilio: 'la tienda web o la app',
};
export const ETIQUETA_ESTADO: Record<string, string> = {
  recibido: 'Recibido',
  pagado: 'Pagado',
  en_preparacion: 'Empezó a prepararlo',
  listo: 'Lo marcó listo',
  en_camino: 'Salió a entregarlo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

/** El WhatsApp que deja quien compra sin cuenta: 10 dígitos argentinos (con o sin 0, 15 o +54). null si no sirve. */
export function telefonoDeContacto(crudo: unknown): string | null {
  const d = celularWhatsapp(String(crudo ?? ''));
  return /^549\d{10}$/.test(d) ? d : null;
}

@Injectable()
export class PedidosService {
  private readonly claude = new Anthropic();
  private readonly log = new Logger(PedidosService.name);
  constructor(
    @Inject(SUPABASE) private readonly db: SupabaseClient,
    private readonly notificar: NotificarService,
    // entregar a cuenta corriente: factura y asienta la deuda (25/11/2026)
    @Optional() private readonly facturacion?: FacturacionService,
  ) {}

  // --- Geolocalización pick-up: el cliente reporta su posición; si está cerca,
  //     se le asigna un estacionamiento libre y se le avisa. ---
  async reportarUbicacion(pedidoId: string, lat: number, lng: number) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
      throw new BadRequestException('Ubicación inválida');
    }
    const { data: p } = await this.db
      .from('pedidos')
      .select('id, estado, canal, cliente_id, estacionamiento, sucursal:sucursales(nombre, lat, lng, direccion)')
      .eq('id', pedidoId)
      .single();
    if (!p) throw new BadRequestException('No existe el pedido');
    const suc: any = p.sucursal;
    if (!suc?.lat || !suc?.lng) return this.estadoSeguimiento(p, null);

    const dist = distanciaM(Number(lat), Number(lng), Number(suc.lat), Number(suc.lng));
    await this.db.from('pedidos').update({ cliente_lat: lat, cliente_lng: lng, distancia_m: dist }).eq('id', pedidoId);

    const activo = !['entregado', 'cancelado'].includes(p.estado);
    let estac: number | null = p.estacionamiento ?? null;
    // El estacionamiento es solo para pick-up (no para domicilio).
    if (p.canal === 'pickup' && activo && estac == null && dist <= GEOFENCE_M) {
      const { data: num } = await this.db.rpc('asignar_estacionamiento', { p_pedido: pedidoId });
      estac = (num as number) ?? null;
      if (estac != null && p.cliente_id) {
        await this.notificar.aCliente(
          p.cliente_id,
          `Llegaste 🚗 Estacioná en el N° ${estac}`,
          `Dejá el auto en el estacionamiento ${estac} de ${suc.nombre} y te llevamos tu pedido.`,
          'pickup',
        );
      }
    }
    return this.estadoSeguimiento({ ...p, estacionamiento: estac }, dist);
  }

  async seguimiento(pedidoId: string) {
    const { data: p } = await this.db
      .from('pedidos')
      .select(`id, estado, canal, estacionamiento, distancia_m,
               destino_direccion, destino_lat, destino_lng,
               repartidor_id, repartidor_lat, repartidor_lng, repartidor_en,
               sucursal:sucursales(nombre, lat, lng, direccion)`)
      .eq('id', pedidoId)
      .single();
    if (!p) throw new BadRequestException('No existe el pedido');
    if (p.canal === 'domicilio') return this.seguimientoDomicilio(p);
    return this.estadoSeguimiento(p, p.distancia_m ?? null);
  }

  private estadoSeguimiento(p: any, dist: number | null) {
    const suc: any = p.sucursal;
    return {
      tipo: 'pickup',
      estado: p.estado,
      distancia_m: dist,
      llegando: dist != null && dist <= GEOFENCE_M,
      estacionamiento: p.estacionamiento ?? null,
      sucursal: suc ? { nombre: suc.nombre, direccion: suc.direccion, lat: suc.lat, lng: suc.lng } : null,
    };
  }

  private async seguimientoDomicilio(p: any) {
    let repartidor: any = null;
    if (p.repartidor_id) {
      const { data: u } = await this.db.from('usuarios').select('nombre').eq('id', p.repartidor_id).maybeSingle();
      repartidor = { nombre: u?.nombre ?? 'Repartidor', lat: p.repartidor_lat, lng: p.repartidor_lng, en: p.repartidor_en };
    }
    let distancia: number | null = null;
    let etaMin: number | null = null;
    if (p.repartidor_lat != null && p.destino_lat != null) {
      distancia = distanciaM(Number(p.repartidor_lat), Number(p.repartidor_lng), Number(p.destino_lat), Number(p.destino_lng));
      etaMin = Math.max(1, Math.round(distancia / METROS_POR_MIN));
    }
    const suc: any = p.sucursal;
    return {
      tipo: 'domicilio',
      estado: p.estado,
      destino: { direccion: p.destino_direccion, lat: p.destino_lat, lng: p.destino_lng },
      repartidor,
      distancia_m: distancia,
      etaMin,
      sucursal: suc ? { nombre: suc.nombre, lat: suc.lat, lng: suc.lng } : null,
    };
  }

  async estacionamientos(sucursalId?: string) {
    let q = this.db
      .from('estacionamientos')
      .select('numero, ocupado, asignado_en, sucursal:sucursales(nombre), pedido:pedidos(id, qr_retiro, cliente:clientes(nombre, dni))')
      .order('numero');
    if (sucursalId) q = q.eq('sucursal_id', sucursalId);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  // --- Recepción desde PedidosYa (webhook o simulador) ---
  async recibirDePedidosYa(payload: PedidoYaPayload, opciones: { simulado?: boolean } = {}) {
    // la prueba no lleva el «PY-» de PedidosYa: no la cobra ni la retira nadie
    const referencia = `${opciones.simulado ? 'PRUEBA' : 'PY'}-${payload.orderId}`;
    const { data: existente } = await this.db
      .from('pedidos')
      .select('id')
      .eq('qr_retiro', referencia)
      .maybeSingle();
    if (existente) return { pedidoId: existente.id, duplicado: true };

    // matching de renglones contra el catálogo
    const items: { producto_id: string; cantidad: number }[] = [];
    const sinMatch: string[] = [];
    for (const item of payload.items ?? []) {
      let productoId: string | null = null;
      if (item.sku) {
        // solo un artículo activo: uno dado de baja no tiene stock y el pedido
        // no se podría entregar (16/11/2026, la cerveza de prueba CER-0001)
        const { data } = await this.db
          .from('productos')
          .select('id')
          .eq('sku', item.sku)
          .eq('activo', true)
          .maybeSingle();
        productoId = data?.id ?? null;
      }
      if (!productoId && item.name) {
        const { data } = await this.db
          .rpc('buscar_producto_similar', { p_texto: item.name })
          .maybeSingle();
        if (data) {
          const { data: prod } = await this.db
            .from('productos')
            .select('id')
            .eq('sku', (data as any).sku)
            .single();
          productoId = prod?.id ?? null;
        }
      }
      if (productoId) items.push({ producto_id: productoId, cantidad: Number(item.quantity) });
      else sinMatch.push(item.name);
    }
    if (!items.length) {
      throw new BadRequestException(
        `Ningún renglón del pedido matcheó con el catálogo: ${sinMatch.join(', ')}`,
      );
    }

    const { data: suc } = await this.db
      .from('sucursales')
      .select('id')
      .order('nombre')
      .limit(1)
      .single();

    const pedidoId = await this.crear({
      canal: 'web', // TODO(migracion-pedidos): 'pedidosya' cuando esté el enum
      sucursalId: suc!.id,
      items,
      clienteDni: payload.customer?.dni,
      referencia,
      // cada pedazo limpio por separado: una etiqueta en la nota del cliente no
      // se lleva el «SIN MATCHEAR» de atrás (texto-limpio.ts, unirLimpio)
      notas: unirLimpio([payload.customer?.name, payload.notes, sinMatch.length ? `SIN MATCHEAR: ${sinMatch.join(', ')}` : null]),
      reservar: false,
    });
    // El simulador del panel es una prueba: no se le avisa a administración
    // (la base deja el aviso pendiente y se toma recién a los 10 segundos), y
    // queda marcada como prueba en todas las pantallas y sin poder entregarse.
    if (opciones.simulado) {
      await this.db.from('avisos_pedidos').update({ estado: 'omitido', motivo: 'simulador de PedidosYa (prueba)' }).eq('pedido_id', pedidoId).then(() => null, () => null);
      await this.db.from('pedidos').update({ origen: ORIGEN_PRUEBA }).eq('id', pedidoId).then(() => null, () => null);
    }
    return { pedidoId, renglones: items.length, sinMatch };
  }

  // --- Pedido por WhatsApp: el cliente escribe en lenguaje natural, la IA arma el pedido ---
  private async parsearWhatsApp(texto: string) {
    const ESQ = {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, quantity: { type: 'number' } }, required: ['name', 'quantity'], additionalProperties: false } },
        nombre: { type: ['string', 'null'] },
        notas: { type: ['string', 'null'] },
      },
      required: ['items', 'nombre', 'notas'],
      additionalProperties: false,
    };
    const PROMPT = `Sos quien toma pedidos por WhatsApp de un comercio de bebidas, fiambrería y almacén en Argentina. Del mensaje del cliente extraé: items (cada PRODUCTO pedido: name = lo que pidió tal cual, quantity = cantidad; si no aclara cantidad poné 1; "una docena"=12, "un cajón/caja"=1), nombre del cliente si aparece, y notas (aclaraciones de entrega, dirección, horario, forma de pago). Ignorá saludos y charla. Si pide algo sin cantidad clara igual incluilo con quantity 1.`;
    // razonamiento encendido (regla del 9/9; iba sin él, revisión del 6/10/2026): Haiku 4.5 va con presupuesto, el mínimo, y el tope queda por encima
    const r = await this.claude.messages
      .stream({ model: 'claude-haiku-4-5', max_tokens: 4096, thinking: RAZONAMIENTO_HAIKU, output_config: { format: { type: 'json_schema', schema: ESQ } } as any, messages: [{ role: 'user', content: [{ type: 'text', text: `Mensaje del cliente: "${texto.trim()}"` }, { type: 'text', text: PROMPT }] }] })
      .finalMessage();
    return JSON.parse(((r.content as any[]).find((b) => b.type === 'text')?.text) ?? '{"items":[],"nombre":null,"notas":null}');
  }

  async matchearRenglones(items: { sku?: string; name: string; quantity: number }[]) {
    const matched: any[] = [];
    const sinMatch: string[] = [];
    for (const item of items ?? []) {
      let prod: any = null;
      if (item.sku) { const { data } = await this.db.from('productos').select('id, nombre, sku').eq('sku', item.sku).maybeSingle(); prod = data; }
      if (!prod && item.name) {
        const { data: sim } = await this.db.rpc('buscar_producto_similar', { p_texto: item.name }).maybeSingle();
        if (sim) { const { data } = await this.db.from('productos').select('id, nombre, sku').eq('sku', (sim as any).sku).maybeSingle(); prod = data; }
      }
      if (prod) matched.push({ producto_id: prod.id, cantidad: Number(item.quantity) || 1, pedido: item.name, match: prod.nombre, sku: prod.sku });
      else sinMatch.push(item.name);
    }
    // el precio vigente de cada renglón, para la Placa roja de la vista previa
    // (2/10/2026: sin precio la placa no podía mostrar subtotal ni total)
    const ids = [...new Set(matched.map((m) => m.producto_id))];
    if (ids.length) {
      const { data: precios } = await this.db.rpc('catalogo_precios', { p_ids: ids });
      const precioDe = new Map(((precios ?? []) as any[]).map((r) => [r.producto_id ?? r.id, r]));
      for (const m of matched) {
        const pr: any = precioDe.get(m.producto_id);
        const precio = pr?.precio_final ?? pr?.precio_lista ?? null;
        m.precio = precio != null && Number.isFinite(Number(precio)) ? Number(precio) : null;
      }
    }
    return { matched, sinMatch };
  }

  // Preview: interpreta el mensaje y matchea (sin crear nada).
  async analizarWhatsApp(texto: string) {
    if (!texto?.trim()) throw new BadRequestException('Pegá o dictá el mensaje del cliente');
    const parsed = await this.parsearWhatsApp(texto);
    const { matched, sinMatch } = await this.matchearRenglones(parsed.items);
    return { nombre: parsed.nombre ?? null, notas: parsed.notas ?? null, items: matched, sinMatch };
  }

  // Confirmar: crea el pedido (canal whatsapp) con los ítems ya matcheados/editados.
  async recibirWhatsApp(p: { items: { producto_id: string; cantidad: number }[]; nombre?: string; notas?: string; dni?: string }, usuarioId?: string) {
    if (!p.items?.length) throw new BadRequestException('No hay ítems para crear el pedido');
    await exigirPrecio(this.db, p.items.map((i) => i.producto_id)); // no reserva: nada más frenaría uno a $0
    const { data: suc } = await this.db.from('sucursales').select('id').order('nombre').limit(1).single();
    const pedidoId = await this.crear({
      canal: 'whatsapp',
      sucursalId: suc!.id,
      items: p.items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(i.cantidad) || 1 })),
      clienteDni: p.dni,
      referencia: `WA-${Date.now()}`,
      notas: [p.nombre, p.notas].filter(Boolean).join(' · ') || undefined,
      reservar: false, // pedido "a pedido": no bloquea por stock
    });
    // quién lo cargó (6/10/2026): el alta del historial queda a su nombre y,
    // como lo cargó, ya lo tiene tomado
    const ahora = new Date().toISOString();
    await this.db.from('pedidos').update({
      origen: 'panel',
      contacto_nombre: textoONulo(p.nombre, { unaLinea: true }),
      ...(usuarioId ? { creado_por: usuarioId, tomado_por: usuarioId, tomado_en: ahora, cambio_por: usuarioId, cambio_en: ahora } : {}),
    }).eq('id', pedidoId).then(({ error }) => { if (error) this.log.warn(`no pude anotar quién cargó ${pedidoId}: ${error.message}`); });
    return { pedidoId, renglones: p.items.length };
  }

  // --- Núcleo: crear pedido con reserva de stock ---
  // Todo (pedido + items + reservas) corre en UNA transacción en la base
  // (RPC crear_pedido): si un renglón no tiene stock, no queda nada persistido.
  async crear(p: {
    canal: string;
    sucursalId: string;
    items: { producto_id: string; cantidad: number }[];
    clienteDni?: string;
    clienteId?: string;
    referencia?: string;
    notas?: string;
    reservar?: boolean; // false = pedido "a pedido" (no reserva stock, p.ej. WhatsApp)
  }) {
    const { data, error } = await this.db.rpc('crear_pedido', {
      p_canal: p.canal,
      p_sucursal: p.sucursalId,
      p_items: p.items.map((i) => ({ producto_id: i.producto_id, cantidad: i.cantidad })),
      p_cliente_id: p.clienteId ?? null,
      p_cliente_dni: p.clienteDni ?? null,
      p_qr_retiro: p.referencia ?? null,
      p_reservar: p.reservar !== false,
    });
    if (error) {
      const m = error.message ?? '';
      throw new BadRequestException(m.includes('Stock insuficiente') ? `Sin stock disponible: ${m}` : m);
    }
    const pedidoId = (data as any).pedido_id as string;
    // crear_pedido no recibe las notas (nombre del cliente, "SIN MATCHEAR", lo
    // que pidió): se perdían. Van acá, antes de que salga el aviso a
    // administración, que se arma 10 segundos después con el pedido completo.
    // Sin restos de marcado (21/10/2026): de acá salen las notas de PedidosYa,
    // Tiendanube y los pedidos por WhatsApp cargados desde el panel.
    const notas = sinRestosDeMarcado(p.notas);
    if (notas) {
      const { error: eNotas } = await this.db.from('pedidos').update({ notas: notas.slice(0, 1000) }).eq('id', pedidoId);
      if (eNotas) this.log.warn(`no pude guardar las notas del pedido ${pedidoId}: ${eNotas.message}`);
    }
    return pedidoId;
  }

  // --- Pedidos desde la app del cliente (pick-up) ---
  async crearDesdeApp(p: {
    tipo?: 'pickup' | 'domicilio';
    items: { sku: string; cantidad: number }[];
    dni?: string;
    clienteId?: string;
    destino?: { direccion?: string; lat?: number; lng?: number };
    origen?: string;
    contacto?: { nombre?: string; telefono?: string };
    /** lo que aclara el cliente al pedir en la web («sin hielo», «tocar el timbre»), 11/12/2026 */
    notas?: string;
  }) {
    if (!p.items?.length) throw new BadRequestException('El pedido está vacío');
    // el WhatsApp de quien compra (6/10/2026): sin él no había a quién avisarle
    // que el pedido estaba listo ni a quién llamar desde el local
    const telefonoContacto = p.contacto?.telefono ? telefonoDeContacto(p.contacto.telefono) : null;
    if (p.contacto?.telefono && !telefonoContacto) {
      throw new BadRequestException('Revisá el WhatsApp: tiene que ser un celular con código de área (ej. 11 2345-6789)');
    }
    // tope del canal self-checkout: es venta minorista, no mayorista — un
    // pedido "real" de un cliente no necesita cientos de renglones ni miles
    // de unidades de un mismo producto (endpoint público, sin login).
    const maxRenglonesApp = Number(process.env.ODB_APP_MAX_RENGLONES ?? 20);
    if (p.items.length > maxRenglonesApp) {
      throw new BadRequestException(`El pedido supera el máximo de renglones (${maxRenglonesApp})`);
    }
    const domicilio = p.tipo === 'domicilio';
    const direccionLimpia = sinRestosDeMarcado(p.destino?.direccion, { unaLinea: true }).slice(0, 300);
    if (domicilio && !direccionLimpia) {
      throw new BadRequestException('Falta la dirección de entrega');
    }
    // los repartos de ese día ya están completos (Leandro, 23/12/2026); la tienda no pide fecha
    const completo = domicilio ? diaCompleto(await leerRepartos(this.db)) : null;
    if (completo) throw new BadRequestException(`${textoRepartosCompletos(completo)} Elegí «Retiro en local» para confirmar el pedido.`);
    const items: { producto_id: string; cantidad: number }[] = [];
    for (const i of p.items) {
      const cant = Number(i.cantidad);
      if (!Number.isFinite(cant) || cant <= 0 || cant > 50) {
        throw new BadRequestException(`Cantidad inválida para ${i.sku}`);
      }
      const { data } = await this.db.from('productos').select('id, activo, vendido_por_peso').eq('sku', i.sku).maybeSingle();
      if (!data || data.activo === false) throw new BadRequestException(`No existe el producto ${i.sku}`);
      if (!data.vendido_por_peso && !Number.isInteger(cant)) throw new BadRequestException(`El producto ${i.sku} requiere unidades enteras`);
      items.push({ producto_id: data.id, cantidad: cant });
    }
    // Todos los pedidos de la app (pick-up y domicilio) salen de la sucursal
    // central (Suc Sant Thomas, la única con pickup habilitado).
    const sucursalId = await this.sucursalPickupId();
    const referencia = `${domicilio ? 'DOM' : 'PICKUP'}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const pedidoId = await this.crear({
      canal: domicilio ? 'domicilio' : 'pickup',
      sucursalId,
      items,
      clienteDni: p.dni,
      clienteId: p.clienteId,
      referencia,
      // endpoint público: sin restos de marcado y con tope, como el nombre y la dirección
      notas: textoONulo(p.notas, { unaLinea: true })?.slice(0, 300) ?? undefined,
    });
    // dirección, origen y contacto en una sola escritura, antes de que salga el
    // aviso a administración (se arma 10 segundos después con el pedido completo)
    const origen = p.origen === 'web' || p.origen === 'app' ? p.origen : 'app';
    await this.db.from('pedidos').update({
      origen,
      // sin restos de marcado (21/10/2026): el endpoint es público y lo que se
      // graba acá lo leen Envíos, el repartidor y la guardia del barrio
      contacto_nombre: textoONulo(p.contacto?.nombre, { unaLinea: true })?.slice(0, 120) ?? null,
      contacto_telefono: telefonoContacto,
      ...(domicilio
        ? { destino_direccion: direccionLimpia, destino_lat: p.destino?.lat ?? null, destino_lng: p.destino?.lng ?? null }
        : {}),
    }).eq('id', pedidoId);
    // «RECIBIMOS TU PEDIDO» por WhatsApp (Leandro, 11/12/2026): sale ya si es horario; si no,
    // la vuelta de avisos lo manda a las 8. No frena la respuesta a la web.
    if (telefonoContacto || p.clienteId) void avisarRecibido(this.db, pedidoId, this.log);
    return this.obtener(pedidoId);
  }

  // --- Delivery a domicilio ---

  // Quién puede llevar un envío: un repartidor activo o, si no hay (hoy no hay
  // ninguno cargado), alguien del local (21/10/2026). Antes se aceptaba
  // cualquier id: se podía «asignar» a un usuario dado de baja o a un pedido
  // ya entregado, y el error no se veía en la pantalla. Del local, solo los que
  // después lo ven en «Mis entregas» y lo pueden cerrar (dueño, encargado, caja
  // y depósito): un administrativo elegido salía sin la dirección ni el
  // teléfono y no podía marcarlo entregado (revisión del 21/10/2026).
  async quienLleva(): Promise<{ repartidores: { id: string; nombre: string; telefono: string | null }[]; delLocal: { id: string; nombre: string; rol: string }[] }> {
    const { data, error } = await this.db.from('usuarios').select('id, nombre, rol, roles, telefono, activo').order('nombre');
    if (error) throw new BadRequestException(error.message);
    const activos = ((data ?? []) as any[]).filter((u) => u.activo !== false && u.rol && u.rol !== 'cliente');
    // por cualquiera de sus roles (19/11/2026): quien es de caja y también hace
    // reparto figura como repartidor, una sola vez
    const reparten = activos.filter((u) => rolesDe(u).includes('repartidor'));
    const yaEsta = new Set(reparten.map((u) => String(u.id)));
    return {
      repartidores: reparten.map((u) => ({ id: String(u.id), nombre: String(u.nombre ?? 'Repartidor'), telefono: u.telefono ?? null })),
      delLocal: activos.filter((u) => !yaEsta.has(String(u.id)) && rolesDe(u).some((r) => ROLES_DEL_LOCAL_QUE_LLEVAN.includes(r))).map((u) => ({ id: String(u.id), nombre: String(u.nombre ?? 'Alguien del equipo'), rol: String(u.rol) })),
    };
  }

  /** El que va a llevar el envío existe, está activo y es del equipo. */
  private async validarQuienLleva(usuarioId: string): Promise<{ id: string; nombre: string; rol: string }> {
    const { data } = await this.db.from('usuarios').select('id, nombre, rol, activo').eq('id', usuarioId).maybeSingle();
    const u: any = data;
    if (!u || !u.rol || u.rol === 'cliente') throw new BadRequestException('Esa persona no es del equipo: elegí a alguien de la lista');
    if (u.activo === false) throw new BadRequestException(`${u.nombre ?? 'Esa persona'} está dada de baja: elegí a otra`);
    if (!ROLES_QUE_LLEVAN.includes(u.rol)) {
      throw new BadRequestException(`${u.nombre ?? 'Esa persona'} no tiene «Mis entregas» en su usuario: elegí un repartidor o a alguien de caja, depósito o encargado`);
    }
    return { id: String(u.id), nombre: String(u.nombre ?? ''), rol: String(u.rol) };
  }

  async asignarRepartidor(pedidoId: string, repartidorId: string | null | undefined, usuarioId?: string) {
    const { data: pedido } = await this.db.from('pedidos').select('id, canal, estado, repartidor_id').eq('id', pedidoId).maybeSingle();
    const p: any = pedido;
    if (!p) throw new BadRequestException('No existe el pedido');
    if (p.canal !== 'domicilio') throw new BadRequestException('Solo los envíos a domicilio llevan repartidor');
    if (!ESTADOS_ACTIVOS.includes(p.estado)) throw new BadRequestException('El pedido ya está cerrado: no se le cambia el repartidor');
    const quien = String(repartidorId ?? '').trim() || null;
    if (!quien && p.estado === 'en_camino') {
      throw new BadRequestException('Está en la calle: elegí quién lo lleva en lugar de dejarlo sin nadie');
    }
    const persona = quien ? await this.validarQuienLleva(quien) : null;
    const { error } = await this.db.from('pedidos')
      .update({ repartidor_id: quien, ...(usuarioId ? { cambio_por: usuarioId, cambio_en: new Date().toISOString() } : {}) })
      .eq('id', pedidoId);
    if (error) throw new BadRequestException(error.message);
    return { ok: true, repartidor: persona ? { id: persona.id, nombre: persona.nombre } : null };
  }

  // El repartidor comparte su ubicación; el cliente la ve en el seguimiento.
  // soloDe: quien la manda solo actualiza los envíos que lleva él (desde el
  // 21/10/2026 también caja y depósito llevan envíos; dueño y encargado, todos).
  async repartidorUbicacion(pedidoId: string, lat: number, lng: number, soloDe?: string) {
    let q = this.db
      .from('pedidos')
      .update({ repartidor_lat: lat, repartidor_lng: lng, repartidor_en: new Date().toISOString() })
      .eq('id', pedidoId);
    if (soloDe) q = q.eq('repartidor_id', soloDe);
    const { error } = await q;
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Los envíos armados para despachar (Envíos y la vista del repartidor), con
  // el nombre de quien los lleva.
  private async armarEnvios(filas: FilaEnvio[]): Promise<Envio[]> {
    const ids = [...new Set(filas.filter((f) => f.repartidor_id).map((f) => String(f.repartidor_id)))];
    const nombres = new Map<string, string>();
    if (ids.length) {
      const { data: us } = await this.db.from('usuarios').select('id, nombre').in('id', ids);
      ((us ?? []) as any[]).forEach((u) => nombres.set(String(u.id), String(u.nombre ?? '')));
    }
    const ahora = new Date();
    return ordenarEnvios(filas.map((f) => armarEnvio(f, { ahora, nombres })));
  }

  async misEntregas(repartidorId: string) {
    const { data, error } = await this.db
      .from('pedidos')
      .select(COLUMNAS_ENVIO)
      .eq('canal', 'domicilio')
      .eq('repartidor_id', repartidorId)
      .in('estado', ['listo', 'en_camino'])
      .order('creado_en');
    if (error) throw new BadRequestException(error.message);
    return this.armarEnvios((data ?? []) as any[]);
  }

  // Despacho (panel): todos los envíos a domicilio activos, con todo lo que
  // hace falta para salir (21/10/2026). Antes, si la consulta fallaba devolvía
  // una lista vacía y la pantalla decía «No hay envíos».
  async enviosDomicilio() {
    const { data, error } = await this.db
      .from('pedidos')
      .select(COLUMNAS_ENVIO)
      .eq('canal', 'domicilio')
      .in('estado', ESTADOS_ACTIVOS)
      .order('creado_en');
    if (error) throw new BadRequestException(`No pude leer los envíos: ${error.message}`);
    return this.armarEnvios((data ?? []) as any[]);
  }

  async repartidores() {
    const { data } = await this.db.from('usuarios').select('id, nombre, email').overlaps('roles', ['repartidor']).order('nombre');
    return data ?? [];
  }

  // --- Mercado Pago: checkout del pedido ---
  async crearPreferenciaMP(pedidoId: string) {
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!token) {
      throw new BadRequestException(
        'Mercado Pago sin configurar: poné MERCADOPAGO_ACCESS_TOKEN (Access Token de tu cuenta MP) en apps/api/.env',
      );
    }
    const ped: any = await this.obtener(pedidoId);
    if (ped.pagado_en || !['recibido', 'en_preparacion', 'listo'].includes(ped.estado)) throw new BadRequestException('Este pedido no admite un nuevo cobro');
    const items = (ped.items ?? [])
      .map((i: any) => ({
        title: `${Number(i.cantidad)} × ${i.producto?.nombre ?? 'Producto O.D.B'}`,
        quantity: 1,
        unit_price: Math.round(Number(i.cantidad) * Number(i.precio_unitario) * 100) / 100,
        currency_id: 'ARS',
      }))
      .filter((i: any) => i.unit_price > 0);
    if (!items.length) {
      throw new BadRequestException('El pedido no tiene importes válidos para cobrar (revisá los precios).');
    }
    if (items.reduce((n: number, i: any) => n + Math.round(i.unit_price * 100), 0) !== Math.round(Number(ped.total) * 100)) throw new BadRequestException('El total del pedido no coincide con sus renglones');
    const base = process.env.API_PUBLIC_URL ?? 'https://odb-api-production.up.railway.app';
    const res = await fetchConTimeout("https://api.mercadopago.com/checkout/preferences", {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        items,
        external_reference: pedidoId,
        // la web vuelve a su pantalla de seguimiento; la app, a la página de la API
        back_urls: ped.origen === 'web'
          ? Object.fromEntries(['success', 'pending', 'failure'].map((k) => [k, `${(process.env.WEB_PUBLIC_URL ?? 'https://odb-web-production.up.railway.app').replace(/\/$/, '')}/pedido/${pedidoId}`]))
          : { success: `${base}/pago/ok`, pending: `${base}/pago/ok`, failure: `${base}/pago/ok` },
        auto_return: 'approved',
        notification_url: `${base}/mercadopago/webhook`,
        statement_descriptor: 'O.D.B',
      }),
    });
    const d: any = await res.json();
    if (!res.ok) throw new BadRequestException(d?.message ?? 'No se pudo crear el pago en Mercado Pago');
    return { url: d.init_point ?? d.sandbox_init_point, preferenciaId: d.id };
  }

  async webhookMP(body: any, query: any, headers: Record<string, string> = {}) {
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!token) return { ok: true };
    const tipo = body?.type ?? query?.type ?? query?.topic;
    const pagoId = body?.data?.id ?? query?.['data.id'] ?? query?.id;
    if (tipo !== 'payment' || !pagoId) return { ok: true };
    // rechaza notificaciones falsificadas antes de tocar la base
    verificarFirmaMercadoPago(headers, pagoId);
    try {
      const r = await fetchConTimeout(`https://api.mercadopago.com/v1/payments/${pagoId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const pay: any = await r.json();
      if (pay?.status === 'approved' && pay?.external_reference) {
        // marca durable del pago: aunque el pedido ya haya avanzado de estado,
        // pagado_en le dice a entregar_pedido que el cobro real fue por MP
        await this.db.from('pedidos').update({ pagado_en: new Date().toISOString() }).eq('id', pay.external_reference);
        await this.db.from('pedidos').update({ estado: 'pagado' }).eq('id', pay.external_reference).eq('estado', 'recibido');
      }
    } catch {
      // si MP falla, no rompemos el webhook (MP reintenta)
    }
    return { ok: true };
  }

  // La sucursal central (única con pick-up); de acá salen los pedidos de la app.
  async sucursalPickup() {
    const { data } = await this.db
      .from('sucursales')
      .select('id, nombre, direccion, lat, lng')
      .eq('pickup', true)
      .order('nombre')
      .limit(1)
      .maybeSingle();
    return data;
  }

  private async sucursalPickupId(): Promise<string> {
    const s = await this.sucursalPickup();
    if (!s?.id) throw new BadRequestException('No hay una sucursal con pick-up configurada');
    return s.id;
  }

  // Perfil mínimo para personalizar la home de la app (solo el segmento)
  // Perfil del cliente para la app: además de nombre y puntos, LO QUE CONSUME.
  // Con eso la app puede mostrarle destacado lo que lleva siempre, en vez de
  // una portada igual para todos. El perfil recién aparece con 3 compras: con
  // una sola visita, "lo que consume habitualmente" es una invención.
  async perfil(dni: string) {
    const { data } = await this.db
      .from('clientes')
      .select('id, nombre, tipo, puntos')
      .eq('dni', dni.trim())
      .maybeSingle();
    if (!data) return { existe: false, tipo: 'nuevo' };

    const { data: perfil } = await this.db.rpc('perfil_compra', { p_cliente: data.id });
    const p: any = perfil ?? {};
    const listo = p?.listo === true;

    // los habituales se devuelven con precio y stock actual: la app los muestra
    // como "lo de siempre" y se pueden agregar al carrito de una
    let habituales: any[] = [];
    if (listo && Array.isArray(p.habituales) && p.habituales.length) {
      const skus = p.habituales.map((h: any) => h.sku);
      const { data: prods } = await this.db
        .from('productos')
        .select('id, sku, nombre, activo')
        .in('sku', skus)
        .eq('activo', true);
      const ids = (prods ?? []).map((x: any) => x.id);
      const { data: precios } = ids.length ? await this.db.rpc('catalogo_precios', { p_ids: ids }) : { data: [] as any[] };
      const precioDe = new Map((precios ?? []).map((r: any) => [r.producto_id ?? r.id, r]));
      habituales = (prods ?? []).map((x: any) => {
        const h = p.habituales.find((y: any) => y.sku === x.sku);
        const pr: any = precioDe.get(x.id);
        return {
          sku: x.sku,
          nombre: x.nombre,
          veces: h?.veces ?? 0,
          precio: pr?.precio_final != null ? Math.round(Number(pr.precio_final)) : null,
        };
      }).sort((a, b) => b.veces - a.veces);
    }

    return {
      existe: true,
      nombre: data.nombre,
      tipo: data.tipo,
      puntos: data.puntos,
      // el perfil solo viaja cuando tiene sustento
      perfil: listo
        ? {
            compras: p.compras,
            ticketPromedio: p.ticketPromedio,
            cadaCuantosDias: p.cadaCuantosDias,
            rubros: p.rubros ?? [],
          }
        : null,
      habituales,
    };
  }

  async obtener(pedidoId: string) {
    const { data, error } = await this.db
      .from('pedidos')
      .select(
        `id, canal, estado, total, qr_retiro, creado_en, listo_en, pagado_en, en_camino_en, entregado_en, origen, destino_direccion,
         sucursal:sucursales(nombre, direccion),
         items:pedidos_items(cantidad, precio_unitario, producto:productos(sku, nombre))`,
      )
      .eq('id', pedidoId)
      .single();
    if (error || !data) throw new BadRequestException('No existe el pedido');
    return data;
  }

  // --- Cola del depósito ---
  // Los nombres del equipo (id → nombre) para mostrar quién tomó o hizo cada cosa.
  private async nombresDelEquipo(): Promise<Map<string, string>> {
    const { data } = await this.db.from('usuarios').select('id, nombre');
    return new Map(((data ?? []) as any[]).map((u) => [String(u.id), String(u.nombre ?? '')]));
  }

  async cola(estados: string[] = ['recibido', 'pagado', 'en_preparacion', 'listo'], desde?: string) {
    let q = this.db
      .from('pedidos')
      .select(
        `id, canal, estado, total, qr_retiro, creado_en, listo_en, pagado_en, en_camino_en, entregado_en, notas, forma_pago, entrega_fecha, entrega_franja, sucursal_id,
         destino_direccion, origen, contacto_nombre, contacto_telefono, tomado_por, tomado_en, repartidor_id, asignado_a, asignado_en, asignado_por, armado_terminado_en, reserva_stock,
         devuelto_por, devuelto_en, devuelto_motivo, retirado_en, retirado_por,
         sucursal:sucursales(nombre),
         cliente:clientes(dni, tipo, nombre, telefono, mayorista),
         items:pedidos_items(producto_id, cantidad, precio_unitario, reservado, producto:productos(sku, nombre, categoria:categorias(nombre)))`,
      )
      .in('estado', estados);
    if (desde) q = q.gte('creado_en', desde);
    const [{ data, error }, nombres] = await Promise.all([q.order('creado_en', { ascending: !desde }).limit(desde ? 200 : 1000), this.nombresDelEquipo()]);
    if (error) throw new BadRequestException(error.message);
    // "hoy" en Buenos Aires: después de las 21 h, toISOString() ya da mañana
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
    // LO QUE EL SISTEMA DA SIN STOCK, en los que todavía se arman (20/11/2026): la
    // caja lo ve antes de mandarlo a armar. Si no se puede leer el stock, sin marca.
    const seArman = ((data ?? []) as any[]).filter((p) => ['recibido', 'pagado', 'en_preparacion'].includes(p.estado));
    const stock = seArman.length
      ? await stockDe(this.db, seArman.flatMap((p) => ((p.items ?? []) as any[]).map((i) => String(i.producto_id)))).catch(() => null)
      : null;
    // lo que quien arma le escribió a la caja y nadie vio todavía (21/11/2026)
    const sinVer = new Map<string, { n: number; ultimo: string }>();
    if (seArman.length) {
      const { data: msjs } = await this.db.from('pedidos_mensajes').select('pedido_id, texto')
        .in('pedido_id', seArman.map((p) => p.id)).eq('lado', 'armado').is('visto_en', null).order('creado_en');
      for (const m of (msjs ?? []) as any[]) sinVer.set(String(m.pedido_id), { n: (sinVer.get(String(m.pedido_id))?.n ?? 0) + 1, ultimo: String(m.texto) });
    }
    const sinStockDe = (p: any) => stock && seArman.includes(p)
      ? faltasEnSistema(((p.items ?? []) as any[]).map((i) => ({
          productoId: String(i.producto_id), nombre: String(i.producto?.nombre ?? 'Producto'), cantidad: Number(i.cantidad),
          reservado: reservadoDelRenglon(p.reserva_stock, Number(i.cantidad), i.reservado),
        })), (id) => stock.get(`${id}|${p.sucursal_id}`) ?? 0)
      : [];
    return (data ?? []).map((p: any) => ({
      ...p,
      // pagando en efectivo o transferencia (5/12/2026, cobro-contado.ts): el total con el descuento
      totalContado: totalContado(p.total, renglonesParaCobrar(p.items), p.cliente?.mayorista === true),
      sinStock: sinStockDe(p),
      // sin restos de marcado (21/10/2026): la nota de DOM-YD5GNY se veía en
      // Pedidos, Depósito y Envíos con la sintaxis del bot adentro
      notas: sinRestosDeMarcado(p.notas) || null,
      // programado = tiene fecha y NO es para hoy: depósito lo ve aparte y no
      // lo prepara antes de tiempo ("reparto no es delivery")
      programado: !!(p.entrega_fecha && p.entrega_fecha > hoy),
      entregaEtiqueta: p.entrega_fecha
        ? `${p.entrega_fecha === hoy ? 'HOY' : new Date(`${p.entrega_fecha}T00:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit' })}${p.entrega_franja ? ` · ${p.entrega_franja}` : ''}`
        : null,
      origen: origenDe(p),
      // quién es el cliente: la ficha, o lo que dejó al comprar sin cuenta
      clienteNombre: p.cliente?.nombre?.trim() || p.contacto_nombre?.trim() || null,
      clienteTelefono: p.cliente?.telefono || p.contacto_telefono || null,
      tomadoPorNombre: p.tomado_por ? nombres.get(String(p.tomado_por)) ?? 'alguien del equipo' : null,
      repartidorNombre: p.repartidor_id ? nombres.get(String(p.repartidor_id)) ?? null : null,
      // fiambrería se lo dio al cliente (5/12/2026): si sigue en Listos, falta cobrarlo
      retiradoPorNombre: p.retirado_en ? (p.retirado_por ? nombres.get(String(p.retirado_por)) ?? 'fiambrería' : 'fiambrería') : null,
      // quién lo arma (op salón, 5/11/2026): lo asigna la caja al imprimir la comanda
      asignadoNombre: p.asignado_a ? nombres.get(String(p.asignado_a)) ?? null : null,
      asignadoPorNombre: p.asignado_por ? nombres.get(String(p.asignado_por)) ?? null : null,
      // quien lo armaba dijo «No lo puedo armar» y todavía no tiene otro armador (21/11/2026)
      devuelto: p.devuelto_en && !p.asignado_a && seArman.includes(p)
        ? { porNombre: p.devuelto_por ? nombres.get(String(p.devuelto_por)) ?? null : null, motivo: p.devuelto_motivo ?? null, en: p.devuelto_en }
        : null,
      // lo que le preguntó quien arma y nadie de la caja vio
      consultaSinVer: sinVer.get(String(p.id)) ?? null,
      minutosArmado: p.asignado_en && p.armado_terminado_en
        ? Math.max(0, Math.round((new Date(p.armado_terminado_en).getTime() - new Date(p.asignado_en).getTime()) / 60000))
        : null,
      minutos: Math.round((Date.now() - new Date(p.creado_en).getTime()) / 60000),
    }));
  }

  // Entregados y cancelados de los últimos días: el panel no tenía dónde verlos.
  async terminados(dias = 7) {
    const d = Math.min(Math.max(Math.round(Number(dias) || 7), 1), 60);
    return this.cola(['entregado', 'cancelado', 'en_camino'], new Date(Date.now() - d * 86400_000).toISOString());
  }

  // "Lo tomo": queda el nombre de quien recibió el pedido. El primero gana; el
  // segundo ve quién lo tiene (tomar_pedido es atómica en la base).
  async tomar(pedidoId: string, usuarioId: string) {
    if (!usuarioId) throw new BadRequestException('No sé quién sos: volvé a entrar al sistema');
    const { data, error } = await this.db.rpc('tomar_pedido', { p_pedido: pedidoId, p_usuario: usuarioId });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // «Soltarlo»: deshace el «Lo tomo» (Juan Pablo, 20/11/2026: «si tienen que
  // deshacer algo… tiene que estar previsto desde la app»). El pedido vuelve a
  // quedar sin tomar: la ventana «Llegó un pedido» y la alarma suenan de nuevo en
  // las cajas. Solo mientras nadie lo empezó a preparar; lo suelta quien lo tomó
  // (o un encargado).
  async soltar(pedidoId: string, quien: { sub?: string; rol?: string; roles?: unknown }) {
    if (!quien?.sub) throw new BadRequestException('No sé quién sos: volvé a entrar al sistema');
    const { data: p, error } = await this.db.from('pedidos').select('id, estado, tomado_por, asignado_a').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!p) throw new BadRequestException('No existe el pedido');
    if (!(p as any).tomado_por) return { ok: true, yaEstabaSuelto: true };
    if (!['recibido', 'pagado'].includes((p as any).estado) || (p as any).asignado_a) {
      throw new BadRequestException('Ese pedido ya se está preparando: no se suelta. Si lo sigue otra persona, cambiá quién lo arma.');
    }
    const manda = rolesDe(quien).some((r) => r === 'dueno' || r === 'gerente');
    if ((p as any).tomado_por !== quien.sub && !manda) {
      const nombres = await this.nombresDelEquipo();
      throw new ForbiddenException(`Lo tomó ${nombres.get(String((p as any).tomado_por)) ?? 'otra persona'}: lo suelta esa persona o un encargado.`);
    }
    const ahora = new Date().toISOString();
    const { data: filas, error: e2 } = await this.db.from('pedidos')
      .update({ tomado_por: null, tomado_en: null, cambio_por: quien.sub, cambio_en: ahora })
      .eq('id', pedidoId).eq('tomado_por', (p as any).tomado_por).in('estado', ['recibido', 'pagado']).select('id');
    if (e2) throw new BadRequestException(e2.message);
    if (!filas?.length) throw new BadRequestException('El pedido cambió mientras tanto: actualizá la pantalla');
    await this.db.from('pedidos_historial').insert({ pedido_id: pedidoId, evento: 'soltado', estado_despues: (p as any).estado, usuario_id: quien.sub })
      .then(() => null, () => null);
    return { ok: true };
  }

  // UN PASO ATRÁS: un «listo» o un «salió» marcados por error (ver pasoAtras).
  // No toca stock ni plata. Al cliente NO se le escribe solo: si ya le llegó el
  // WhatsApp de que estaba listo o en camino, se le dice a quien lo deshace para
  // que le avise.
  async deshacer(pedidoId: string, usuarioId?: string) {
    const { data: p, error } = await this.db.from('pedidos')
      .select('id, estado, canal, qr_retiro, contacto_telefono, cliente:clientes(telefono)').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!p) throw new BadRequestException('No existe el pedido');
    const antes = String((p as any).estado);
    const atras = pasoAtras(antes);
    if (!atras) throw new BadRequestException(motivoSinPasoAtras(antes));
    const ahora = new Date().toISOString();
    const { data: filas, error: e2 } = await this.db.from('pedidos')
      .update({
        estado: atras,
        ...(usuarioId ? { cambio_por: usuarioId, cambio_en: ahora } : {}),
        // se borra la hora del paso deshecho: la eficiencia y «lo armó en N min» salen de ahí
        ...(antes === 'listo' ? { listo_en: null, armado_terminado_en: null } : { en_camino_en: null }),
      })
      .eq('id', pedidoId).eq('estado', antes).select('id');
    if (e2) throw new BadRequestException(e2.message);
    if (!filas?.length) throw new BadRequestException('El pedido cambió de estado mientras tanto: actualizá la pantalla');
    const telefono = (p as any).cliente?.telefono || (p as any).contacto_telefono;
    // ¿el cliente recibió el aviso del paso que se deshace? (solo si hay a dónde y por dónde)
    const clienteAvisado = !!telefono && hayWhatsapp() && !!avisoAlCliente(p as any, antes);
    return { estado: atras, antes, clienteAvisado };
  }

  // DESHACER UN «ENTREGADO» (Leandro, 8/12/2026, PICKUP-D85021EB6F7D: lo marcaron entregado y el
  // cliente no lo había retirado). Solo dueños (lo frena el controlador). Todo lo de la base va en
  // una sola transacción (deshacer_entrega_pedido): anula el ticket, vuelve a reservar y el pedido
  // vuelve a Listo o En camino. Al cliente NO se le escribe: si le llegó «fue entregado», se le dice
  // a quien lo deshizo para que le avise.
  // corregir (8/12/2026, «deshacer o editar» → dos botones): el cliente SÍ se lo llevó y algo quedó
  // mal. Lo de la base es lo mismo; cambia la constancia y lo que se le dice a quien lo hizo.
  async deshacerEntrega(pedidoId: string, motivo: string | undefined, usuarioId?: string, corregir = false) {
    const texto = String(motivo ?? '').trim();
    if (!texto) throw new BadRequestException('Escribí por qué se deshace la entrega');
    const { data: p, error } = await this.db.from('pedidos')
      .select('id, estado, canal, qr_retiro, contacto_telefono, cliente:clientes(telefono)').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!p) throw new BadRequestException('No existe el pedido');
    const { data, error: e2 } = await this.db.rpc('deshacer_entrega_pedido', {
      p_pedido: pedidoId, p_usuario: usuarioId ?? null, p_motivo: texto.slice(0, 500), p_corregir: corregir,
    });
    if (e2) throw new BadRequestException(mensajeAlNoDeshacer(e2.message));
    const r = data as EntregaDeshecha;
    const telefono = (p as any).cliente?.telefono || (p as any).contacto_telefono;
    // al que se lo llevó (corregir) no hay nada que avisarle: tiene su pedido
    const clienteAvisado = !corregir && !!telefono && hayWhatsapp() && !!avisoAlCliente(p as any, 'entregado');
    this.log.log(`entrega ${corregir ? 'abierta para corregir' : 'deshecha'}: ${r?.codigo ?? pedidoId} volvió a ${r?.estado} (ticket ${plataEntera(r?.total)} anulado) · «${texto.slice(0, 120)}»`);
    return { estado: r?.estado, corregir, clienteAvisado, queHacer: queHacerAlDeshacerEntrega({ ...r, corregir }, clienteAvisado) };
  }

  // Todo lo que pasó con un pedido, con quién y cuándo: el historial de la base
  // (cada cambio de estado, quién lo tomó, el repartidor, el pago) más los
  // WhatsApp a administración (cuándo salió, cuándo llegó, quién marcó "Ya avisé").
  async historial(pedidoId: string) {
    const [{ data: pasos, error }, { data: avisos }, nombres, { data: pedido }, { data: mensajes }, { data: cambios }] = await Promise.all([
      this.db.from('pedidos_historial').select('evento, estado_antes, estado_despues, usuario_id, detalle, creado_en').eq('pedido_id', pedidoId).order('creado_en'),
      this.db.from('avisos_pedidos').select('tipo, estado, enviado_en, entregado_en, visto_en, visto_por, escalado_en, motivo, detalle').eq('pedido_id', pedidoId),
      this.nombresDelEquipo(),
      this.db.from('pedidos').select('origen, qr_retiro, canal').eq('id', pedidoId).maybeSingle(),
      // lo que se escribieron quien arma y la caja (21/11/2026)
      this.db.from('pedidos_mensajes').select('de, lado, texto, creado_en').eq('pedido_id', pedidoId).order('creado_en'),
      // lo que se le preguntó al cliente porque faltaba algo (22/11/2026)
      this.db.from('pedidos_reemplazos').select('tipo, nombre_falta, nombre_reemplazo, cantidad, pedida, variedades, preguntado_en').eq('pedido_id', pedidoId).not('preguntado_en', 'is', null),
    ]);
    if (error) throw new BadRequestException(error.message);
    const origenPedido = pedido ? origenDe(pedido as any) : null;
    const quien = (id: unknown) => (id ? nombres.get(String(id)) ?? 'alguien del equipo' : null);
    // renglones: cada cambio de una edición en su renglón (3/12/2026), nunca todo pegado
    const lineas: { cuando: string; que: string; quien: string | null; tono: 'neutro' | 'ok' | 'atencion' | 'error' | 'info'; reconstruido?: boolean; renglones?: string[] }[] = [];
    for (const h of (pasos ?? []) as any[]) {
      const reconstruido = !!h.detalle?.reconstruido;
      if (h.evento === 'alta') {
        lineas.push({ cuando: h.creado_en, que: `Entró por ${NOMBRE_ORIGEN[String(h.detalle?.origen ?? origenPedido ?? '')] ?? 'otro canal'}`, quien: quien(h.usuario_id), tono: 'info', reconstruido });
      } else if (h.evento === 'tomado') {
        lineas.push({ cuando: h.creado_en, que: 'Lo tomó', quien: quien(h.usuario_id), tono: 'ok' });
      } else if (h.evento === 'estado') {
        // el pago por Mercado Pago ya tiene su línea (evento 'pago')
        if (h.estado_despues === 'pagado') continue;
        // un «Entregado» deshecho por un dueño (8/12/2026): qué volvió, el ticket anulado y por qué
        if (esEntregaDeshecha(h.estado_antes, h.estado_despues)) {
          lineas.push({ cuando: h.creado_en, que: lineaEntregaDeshecha(h.detalle, h.estado_despues), quien: quien(h.usuario_id), tono: 'atencion' });
          continue;
        }
        // un paso atrás (21/11/2026): se dice qué se deshizo, no «En preparación» a secas
        if (esPasoAtras(String(h.estado_antes), String(h.estado_despues))) {
          lineas.push({ cuando: h.creado_en, que: h.estado_antes === 'en_camino' ? 'Deshizo «Salió»: el pedido volvió a Listos' : 'Deshizo «Listo»: el pedido volvió a En preparación', quien: quien(h.usuario_id), tono: 'atencion' });
          continue;
        }
        lineas.push({ cuando: h.creado_en, que: ETIQUETA_ESTADO[String(h.estado_despues)] ?? String(h.estado_despues), quien: quien(h.usuario_id) ?? (h.estado_despues === 'pagado' ? 'Mercado Pago' : null), tono: h.estado_despues === 'cancelado' ? 'error' : h.estado_despues === 'entregado' ? 'ok' : 'neutro', reconstruido });
      } else if (h.evento === 'repartidor') {
        lineas.push({ cuando: h.creado_en, que: h.detalle?.repartidor ? `Repartidor: ${h.detalle.repartidor}` : 'Se sacó el repartidor', quien: quien(h.usuario_id), tono: 'neutro' });
      } else if (h.evento === 'agregado') {
        lineas.push({ cuando: h.creado_en, que: lineaDeProductoSumado(h.detalle), quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'productos') {
        lineas.push({ cuando: h.creado_en, que: lineaDeCambioDeProductos(h.detalle), quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'reemplazo') {
        // «Tengo parecido» (20/11/2026): qué contestó el cliente (o lo que anotó quien arma)
        const d = h.detalle ?? {};
        const que = `${d.acepta ? 'Aceptó' : 'No quiso'} ${d.reemplazo ?? 'el parecido'} en lugar de ${d.falta ?? 'lo que faltaba'}${d.por_whatsapp ? ' (lo contestó el cliente por WhatsApp)' : ''}`;
        lineas.push({ cuando: h.creado_en, que, quien: d.por_whatsapp ? null : quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'codigo') {
        // un código que el sistema no conocía, asociado al armar (20/11/2026)
        const d = h.detalle ?? {};
        lineas.push({ cuando: h.creado_en, que: `${d.aprendido ? 'Se aprendió el código' : 'Se usó el código'} ${d.codigo ?? ''} para ${d.producto ?? 'un producto'}`, quien: quien(h.usuario_id), tono: 'neutro' });
      } else if (h.evento === 'devuelto') {
        // quien lo armaba lo devolvió, o la caja le sacó el armado (21/11/2026)
        const d = h.detalle ?? {};
        lineas.push({ cuando: h.creado_en, que: d.por_caja ? `Le sacó el armado a ${d.de ?? 'quien lo armaba'}: quedó sin armador` : `Devolvió el pedido sin armar: «${d.motivo ?? 'sin motivo'}»`, quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'soltado') {
        lineas.push({ cuando: h.creado_en, que: 'Lo soltó: el pedido volvió a quedar sin tomar', quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'retirado') {
        // fiambrería se lo dio al cliente (5/12/2026); ella nunca cobra
        lineas.push({ cuando: h.creado_en, que: h.detalle?.falta_cobrar ? 'Se lo dio al cliente en fiambrería: falta cobrarlo en la caja' : 'Se lo dio al cliente en fiambrería', quien: quien(h.usuario_id), tono: 'ok' });
      } else if (h.evento === 'fiambreria_lista' || h.evento === 'fiambreria_no_lista') {
        // fiambrería terminó lo suyo; el pedido lo sigue la caja (29/12/2026)
        const lista = h.evento === 'fiambreria_lista';
        lineas.push({ cuando: h.creado_en, que: lista ? 'Fiambrería terminó lo suyo' : 'Fiambrería lo volvió a poner sin terminar', quien: quien(h.usuario_id), tono: lista ? 'ok' : 'atencion' });
      } else if (h.evento === 'pago') {
        lineas.push({ cuando: h.creado_en, que: 'Pagado por Mercado Pago', quien: null, tono: 'ok' });
      } else if (h.evento === 'alias') {
        // el alias para transferir, recién con el pedido listo (21/11/2026)
        const d = h.detalle ?? {};
        const monto = Number(d.total_transferencia ?? d.total);
        lineas.push({ cuando: h.creado_en, que: `Le llegó al cliente el alias para transferir${monto > 0 ? ` ($${Math.round(monto).toLocaleString('es-AR')})` : ''}`, quien: null, tono: 'info' });
      } else if (h.evento === 'envio') {
        lineas.push({ cuando: h.creado_en, que: lineaDeCambioDeEnvio(h.detalle), quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === 'editado') {
        // lo editó alguien del local (3/12/2026): qué había y qué quedó, cada cosa en su renglón
        const l = lineasDeEdicion(h.detalle);
        lineas.push({ cuando: h.creado_en, que: l.que, renglones: l.renglones, quien: quien(h.usuario_id), tono: 'atencion' });
      } else if (h.evento === EVENTO_RECIBIDO) {
        // el «recibimos tu pedido» al que compró en la web o la app (11/12/2026)
        lineas.push({ cuando: h.creado_en, que: lineaDeRecibido(h.detalle), quien: null, tono: 'info' });
      } else if (h.evento === EVENTO_AVISO) {
        // cuándo se le avisó al cliente que faltaba algo (Leandro, 22/11/2026: «la Cindor»)
        const l = lineaDeAviso(h.detalle);
        lineas.push({ cuando: h.creado_en, que: l.que, quien: h.detalle?.por === 'telefono' ? null : quien(h.usuario_id), tono: l.tono });
      }
    }
    // la pregunta por un parecido u otra variedad también le avisa que no hay
    const consultados = (cambios ?? []) as CambioConsultado[];
    for (const c of consultados) lineas.push({ cuando: String(c.preguntado_en), que: lineaDePregunta(c), quien: null, tono: 'info' });
    // y lo que se sacó sin ningún aviso al cliente, a la vista
    for (const s of sacadosSinAviso((pasos ?? []) as any[], consultados)) lineas.push({ cuando: s.cuando, que: lineaSinAviso(s.nombre), quien: null, tono: 'error' });
    for (const m of (mensajes ?? []) as any[]) {
      lineas.push({ cuando: m.creado_en, que: `${m.lado === 'armado' ? 'Preguntó mientras armaba' : 'Le escribió a quien arma'}: «${String(m.texto).slice(0, 300)}»`, quien: quien(m.de), tono: 'info' });
    }
    const TIPO_AVISO: Record<string, string> = { pedido_nuevo: 'el pedido', pedido_cancelado: 'la cancelación', pedido_pagado: 'el pago', pedido_sin_tomar: 'el reclamo (nadie lo había tomado)' };
    for (const a of (avisos ?? []) as any[]) {
      // el aviso a quien lo arma va a su celular, no a administración (16/11/2026)
      // lo que se dicen quien arma y la caja ya está arriba, mensaje por mensaje (21/11/2026)
      if (a.tipo === 'consulta_armado' || a.tipo === 'respuesta_armado') continue;
      if (a.tipo === 'armado_devuelto') {
        if (a.entregado_en || a.enviado_en) lineas.push({ cuando: a.entregado_en ?? a.enviado_en, que: `Le llegó por WhatsApp a ${a.detalle?.nombre ? String(a.detalle.nombre) : 'quien lo asignó'} que devolvieron el pedido`, quien: null, tono: 'neutro' });
        continue;
      }
      if (a.tipo === 'pedido_asignado' || a.tipo === 'cambios_respondidos' || a.tipo === 'armado_sacado') {
        const a_quien = a.detalle?.nombre ? String(a.detalle.nombre) : 'quien lo arma';
        if (a.tipo === 'armado_sacado') {
          if (a.entregado_en || a.enviado_en) lineas.push({ cuando: a.entregado_en ?? a.enviado_en, que: `Le llegó por WhatsApp a ${a_quien} que ya no lo arma`, quien: null, tono: 'neutro' });
          continue;
        }
        if (a.tipo === 'cambios_respondidos') {
          if (a.entregado_en || a.enviado_en) lineas.push({ cuando: a.entregado_en ?? a.enviado_en, que: `Le llegaron por WhatsApp a ${a_quien} los cambios que confirmó el cliente`, quien: null, tono: 'neutro' });
          continue;
        }
        if (a.entregado_en) lineas.push({ cuando: a.entregado_en, que: `Le llegó el pedido por WhatsApp a ${a_quien}`, quien: null, tono: 'neutro' });
        else if (a.enviado_en) lineas.push({ cuando: a.enviado_en, que: `Salió el pedido por WhatsApp a ${a_quien}`, quien: null, tono: 'neutro' });
        continue;
      }
      const de = TIPO_AVISO[String(a.tipo)] ?? 'un aviso';
      if (a.entregado_en) lineas.push({ cuando: a.entregado_en, que: `Le llegó a administración el WhatsApp con ${de}`, quien: null, tono: 'neutro' });
      else if (a.enviado_en) lineas.push({ cuando: a.enviado_en, que: `Salió el WhatsApp a administración con ${de}`, quien: null, tono: 'neutro' });
      if (a.escalado_en) lineas.push({ cuando: a.escalado_en, que: `El WhatsApp con ${de} no llegaba: se avisó a los dueños`, quien: null, tono: 'atencion' });
      if (a.visto_en) lineas.push({ cuando: a.visto_en, que: 'Marcó «Ya avisé al local»', quien: quien(a.visto_por), tono: 'neutro' });
    }
    lineas.sort((x, y) => Date.parse(x.cuando) - Date.parse(y.cuando));
    return lineas;
  }

  // --- Avance de estados (al entregar: libera reserva y registra la venta) ---
  async avanzar(
    pedidoId: string,
    estado: string,
    usuarioId?: string,
    medioPago?: string,
    opciones: {
      /** Despachar un envío: quién lo lleva (si no tenía o cambia en el momento). */
      repartidorId?: string;
      /** false = no se le manda WhatsApp al cliente (cierre de un envío viejo). */
      avisar?: boolean;
      /** Cierre de un envío atrasado («Se entregó»): se entrega aunque no haya salido. */
      cierre?: boolean;
      /** Entregado a cuenta corriente: el cliente de la cuenta (25/11/2026). */
      clienteCtaCte?: string;
    } = {},
  ) {
    const { data: pedido, error } = await this.db
      .from('pedidos')
      .select('*, items:pedidos_items(producto_id, cantidad, precio_unitario, producto:productos(nombre, categoria:categorias(nombre))), cliente:clientes(dni, nombre, telefono, tipo, verificado, mayorista)')
      .eq('id', pedidoId)
      .single();
    if (error || !pedido) throw new BadRequestException('No existe el pedido');

    // UN PEDIDO DE PRUEBA NO ES UNA VENTA (16/11/2026: Juan Pablo quiso cerrar uno
    // del botón «Simular PedidosYa» y el sistema le decía que no había la cerveza
    // de prueba). Hasta el 20/11 «Entregar» lo frenaba con «Cancelalo» y el pedido
    // seguía en la pantalla. Leandro, 20/11/2026: «lo marco como entregado por el
    // simple hecho de no tenerlo más ahí… me advierte pero no lo saca. quiero que
    // lo saque». Ahora «Entregar» una prueba la cierra (ver cerrarPrueba).
    if (estado === 'entregado' && pedido.origen === ORIGEN_PRUEBA && !['entregado', 'cancelado'].includes(pedido.estado)) {
      return this.cerrarPrueba(pedido, usuarioId);
    }
    if (!transicionValida(pedido.estado, estado)) {
      throw new BadRequestException(`Transición inválida: ${pedido.estado} → ${estado}`);
    }

    // Con un cambio sin contestar no pasa a listo, no sale y no se entrega
    // (23/11/2026, DOM-F0CF53FF6465: se entregó cobrando el Feta que no había y el
    // Crottin que eligió el cliente nunca entró). La pantalla pide lo que dijo.
    if (PASOS_QUE_CIERRAN.includes(estado)) await this.frenarSiHayCambioAbierto(pedidoId);

    // Un envío a domicilio se entrega DESPUÉS de salir (revisión del 21/10/2026).
    // Desde Depósito, «Entregar» un envío listo lo pasaba a entregado sin nadie
    // que lo llevara, le mandaba al cliente «fue entregado» con el paquete en el
    // local y registraba el cobro sin preguntar. La única excepción es el cierre
    // de un atrasado («¿Se entregó o se cancela?» → «Se entregó»).
    if (estado === 'entregado' && pedido.canal === 'domicilio' && pedido.estado !== 'en_camino' && !opciones.cierre) {
      throw new BadRequestException({
        statusCode: 400,
        codigo: 'ENVIO_SIN_SALIR',
        message: 'Un envío a domicilio se entrega después de salir: tocá «Despachar» y elegí quién lo lleva.',
      });
    }

    // Un envío no sale sin alguien que lo lleve (21/10/2026): DOM-YD5GNY pasó a
    // «en camino» el 28/8 sin repartidor y quedó dos meses en la calle sin dueño.
    let repartidorNuevo: string | null = null;
    if (estado === 'en_camino' && pedido.canal === 'domicilio') {
      const elegido = String(opciones.repartidorId ?? '').trim() || null;
      if (!elegido && !pedido.repartidor_id) {
        throw new BadRequestException({ statusCode: 400, codigo: 'FALTA_REPARTIDOR', message: 'Elegí quién lleva el pedido antes de despacharlo' });
      }
      if (elegido && elegido !== pedido.repartidor_id) {
        await this.validarQuienLleva(elegido);
        repartidorNuevo = elegido;
      }
    }

    // ENTREGAR es la operación crítica: liberar reserva + registrar venta +
    // cambiar estado tienen que ser atómicos. Todo eso vive ahora en la RPC
    // entregar_pedido (una sola transacción, con lock de fila e idempotente),
    // así un corte a mitad de camino no deja stock fantasma ni venta doble.
    let venta: any = null;
    if (estado === 'entregado') {
      // Si falta algo, no se intenta: se devuelve QUÉ falta para que la pantalla
      // pregunte si se saca o se reemplaza (21/10/2026: cuatro "Stock insuficiente"
      // seguidos sin decir de qué producto).
      await this.frenarSiFalta(pedidoId, pedido.sucursal_id);
      // A CUENTA CORRIENTE (25/11/2026): la cuenta se revisa ANTES de entregar (habilitada y
      // dentro del tope), así nunca queda una venta «a cuenta» sin la deuda asentada
      const ctaCte = medioPago === 'cta_cte' ? await this.prepararCtaCte(pedido, opciones.clienteCtaCte) : null;
      // medio REAL del cobro (efectivo/tarjeta al retirar); la RPC lo pisa con
      // 'mercadopago'/'pedidosya' cuando el pago vino por esos canales. Si
      // nadie eligió, el que dijo el cliente (21/10/2026): antes un envío que
      // se pagaba por transferencia quedaba registrado como efectivo.
      const medio = medioPago ?? medioPorDefecto(pedido.forma_pago);
      // EN EFECTIVO O POR TRANSFERENCIA, CON EL DESCUENTO (5/12/2026, DOM-89B2B4B0C7C1: cotizado
      // $176.100 / $158.490 por transferencia, la clienta transfirió $158.490 y la venta se
      // registraba a $176.100). La base lo aplica solo si el medio final es efectivo o transferencia.
      const contado = pedido.pagado_en || String(pedido.qr_retiro ?? '').startsWith('PY-')
        ? null
        : contadoParaEntregar(medio, renglonesParaCobrar(pedido.items), pedido.cliente?.mayorista === true);
      const { data, error: errEntregar } = await this.db.rpc('entregar_pedido', {
        p_pedido: pedidoId,
        p_usuario: usuarioId ?? null,
        p_medio: medio,
        ...(contado ? { p_contado: contado } : {}),
      });
      if (errEntregar) {
        // alguien vendió lo último entre la consulta y la entrega
        if (/Stock insuficiente/.test(errEntregar.message)) await this.frenarSiFalta(pedidoId, pedido.sucursal_id);
        throw new BadRequestException(errEntregar.message);
      }
      venta = (data as any)?.venta ?? data;
      if (ctaCte) venta = { ...(venta ?? {}), ctaCte: await this.facturarCtaCte(pedido, ctaCte, (data as any)?.venta_id ?? (venta as any)?.venta_id, usuarioId) };
    } else if (estado === 'cancelado') {
      // CANCELAR también toca stock (libera la reserva): misma receta que la
      // entrega — RPC con lock de fila e idempotente, así dos cancelaciones
      // concurrentes no liberan la reserva dos veces.
      const { error: errCancelar } = await this.db.rpc('cancelar_pedido', {
        p_pedido: pedidoId,
        p_usuario: usuarioId ?? null,
      });
      if (errCancelar) throw new BadRequestException(errCancelar.message);
    } else {
      // Estados intermedios (no tocan stock): update condicionado al estado leído,
      // así dos avances concurrentes no pisan la máquina de estados.
      const ahora = new Date().toISOString();
      const { data: filas, error: errUpdate } = await this.db
        .from('pedidos')
        .update({
          estado,
          // quién hizo este paso (queda en pedidos_historial por el trigger)
          ...(usuarioId ? { cambio_por: usuarioId, cambio_en: ahora } : {}),
          // preparar un pedido que nadie había tomado, lo toma
          ...(usuarioId && !pedido.tomado_por && estado === 'en_preparacion' ? { tomado_por: usuarioId, tomado_en: ahora } : {}),
          // cronometraje + responsable de cada etapa (eficiencia por empleado)
          preparacion_en: estado === 'en_preparacion' ? ahora : pedido.preparacion_en,
          preparado_por: estado === 'en_preparacion' ? (usuarioId ?? pedido.preparado_por) : pedido.preparado_por,
          listo_en: estado === 'listo' ? ahora : pedido.listo_en,
          en_camino_en: estado === 'en_camino' ? ahora : pedido.en_camino_en,
          ...(repartidorNuevo ? { repartidor_id: repartidorNuevo } : {}),
        })
        .eq('id', pedidoId)
        .eq('estado', pedido.estado)
        .select('id');
      if (errUpdate) throw new BadRequestException(errUpdate.message);
      if (!filas?.length) throw new BadRequestException('El pedido cambió de estado mientras tanto: actualizá la pantalla');
    }

    // aviso al cliente por WhatsApp (lo envía n8n; acá solo se dispara el evento)
    if (opciones.avisar !== false) {
      this.notificarWhatsApp(pedido, estado).catch((e) =>
        this.log.warn(`No se pudo notificar el pedido ${pedidoId}: ${e?.message ?? e}`),
      );
    }

    return { estado, venta };
  }

  /**
   * «Entregar» un pedido de prueba lo cierra (20/11/2026): sale de todas las
   * pantallas, no se cobra, no hay venta y no se descuenta stock (se libera lo
   * reservado, como al cancelar). No sale ningún WhatsApp: ni al cliente (era
   * el celular de quien probaba) ni la BAJA a administración.
   */
  // ---------- entregar a cuenta corriente (25/11/2026) ----------
  // Juan Pablo, por Leandro, con la ventana «Entregar … ¿Cómo pagó?»: «agregar que fue cuenta
  // corriente para que lo facture pero lo deje en cuenta del cliente». Como en la caja: la
  // factura sale con condición cuenta corriente y eso asienta la deuda (FacturacionService).

  /** Las cuentas corrientes abiertas que coinciden con lo que se escribe (para elegir al entregar). */
  async cuentasParaEntregar(q?: string) {
    let consulta = this.db.from('clientes')
      .select('id, nombre, razon_social, saldo_cta_cte, limite_credito, condicion_iva, cuit')
      .eq('cta_cte_habilitada', true).order('nombre').limit(15);
    const t = String(q ?? '').replace(/[%,()]/g, ' ').trim();
    if (t) consulta = consulta.or(`nombre.ilike.%${t}%,razon_social.ilike.%${t}%`);
    const { data, error } = await consulta;
    if (error) throw new BadRequestException(error.message);
    const lista = [...((data ?? []) as any[])];
    // buscando a quien pidió («Cristina St Thomas 470») aparece la cuenta a la que compra (26/11/2026)
    if (t) {
      const { data: personas } = await this.db.from('clientes').select('cuenta_corriente_de')
        .not('cuenta_corriente_de', 'is', null).or(`nombre.ilike.%${t}%,razon_social.ilike.%${t}%`).limit(10);
      const extra = [...new Set(((personas ?? []) as any[]).map((p) => String(p.cuenta_corriente_de)))].filter((id) => !lista.some((c) => String(c.id) === id));
      if (extra.length) {
        const { data: mas } = await this.db.from('clientes').select('id, nombre, razon_social, saldo_cta_cte, limite_credito, condicion_iva, cuit')
          .in('id', extra).eq('cta_cte_habilitada', true);
        lista.unshift(...((mas ?? []) as any[]));
      }
    }
    return lista.map((c) => ({
      id: String(c.id), nombre: String(c.razon_social || c.nombre || 'Sin nombre'),
      debe: Number(c.saldo_cta_cte ?? 0), tope: Number(c.limite_credito ?? 0),
      factura: c.condicion_iva === 'responsable_inscripto' && c.cuit ? 'A' : 'B',
    }));
  }

  /** Antes de entregar: la cuenta existe, está abierta y el pedido entra en el tope. El pedido queda a su nombre. */
  private async prepararCtaCte(pedido: any, clienteId?: string): Promise<CuentaParaEntregar> {
    if (!this.facturacion) throw new BadRequestException('La facturación no está disponible: entregalo con otro medio');
    if (pedido.pagado_en || String(pedido.qr_retiro ?? '').startsWith('PY-')) {
      throw new BadRequestException('Este pedido ya está pagado: no va a cuenta corriente');
    }
    const id = String(clienteId ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestException('Elegí el cliente de la cuenta corriente');
    const { data: c } = await this.db.from('clientes')
      .select('id, nombre, razon_social, cuit, condicion_iva, cta_cte_habilitada, limite_credito, saldo_cta_cte').eq('id', id).maybeSingle();
    let saldo: number | null = null;
    if (c && Number((c as any).limite_credito ?? 0) > 0) {
      const { data: s } = await this.db.rpc('saldo_cuenta', { p_cliente: id });
      saldo = Number(s ?? (c as any).saldo_cta_cte ?? 0);
    }
    const cuenta = cuentaParaEntregar(c as any, Number(pedido.total ?? 0), saldo);
    if (typeof cuenta === 'string') throw new BadRequestException(cuenta);
    if (pedido.cliente_id !== cuenta.clienteId) {
      const { error } = await this.db.from('pedidos').update({ cliente_id: cuenta.clienteId }).eq('id', pedido.id);
      if (error) throw new BadRequestException(error.message);
    }
    return cuenta;
  }

  /** Después de entregar: la factura con condición cuenta corriente, que asienta la deuda. Nunca tira. */
  private async facturarCtaCte(pedido: any, cuenta: CuentaParaEntregar, ventaId: string | undefined, usuarioId?: string) {
    const codigo = pedido.qr_retiro ?? pedido.id;
    try {
      if (!ventaId) throw new Error('la entrega no devolvió la venta');
      await this.db.from('ventas').update({ cliente_id: cuenta.clienteId }).eq('id', ventaId).is('cliente_id', null).then(() => null, () => null);
      const comp: any = await this.facturacion!.emitir(
        { tipo: cuenta.tipo, clienteId: cuenta.clienteId, ventaId, condicionPago: 'cta_cte', sucursalId: pedido.sucursal_id, moverStock: false, observaciones: `Pedido ${codigo}` },
        usuarioId,
      );
      // la cola de ARCA nace como factura B: si es A, se corrige (igual que en la caja)
      if (cuenta.tipo === 'FA') await this.db.from('comprobantes_arca').update({ tipo: 'FA' }).eq('venta_id', ventaId).then(() => null, () => null);
      this.log.log(`pedido ${codigo} entregado a cuenta corriente de ${cuenta.nombre}: ${cuenta.tipo} ${comp?.numero ?? ''}`);
      return { ok: true, cliente: cuenta.nombre, comprobante: { tipo: cuenta.tipo, numero: comp?.numero ?? null, puntoVenta: comp?.punto_venta ?? null } };
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      this.log.error(`pedido ${codigo}: se entregó a cuenta corriente de ${cuenta.nombre} pero no se pudo facturar: ${motivo}`);
      await this.db.from('alertas_internas').insert({
        tipo: 'cta_cte_sin_factura',
        titulo: `Pedido ${codigo}: falta la factura a cuenta corriente`,
        detalle: `Se entregó a cuenta corriente de ${cuenta.nombre}, pero la factura no salió (${motivo}). Emitila desde Facturación con condición cuenta corriente: así se carga la deuda.`,
        referencia: { pedidoId: pedido.id, ventaId: ventaId ?? null, clienteId: cuenta.clienteId, link: '/facturacion' },
      }).then(() => null, () => null);
      return { ok: false, cliente: cuenta.nombre, error: motivo };
    }
  }

  private async cerrarPrueba(pedido: any, usuarioId?: string) {
    // la baja a administración queda anotada como omitida ANTES de cancelar: la
    // base no encola otra encima (avisos_pedidos es una por pedido y tipo)
    await this.db.from('avisos_pedidos')
      .insert({ pedido_id: pedido.id, tipo: 'pedido_cancelado', estado: 'omitido', motivo: 'era un pedido de prueba: se cerró al entregarlo' })
      .then(() => null, () => null);
    const { error } = await this.db.rpc('cancelar_pedido', { p_pedido: pedido.id, p_usuario: usuarioId ?? null });
    if (error) throw new BadRequestException(error.message);
    this.log.log(`pedido de prueba ${pedido.qr_retiro ?? pedido.id} cerrado al entregarlo (sin venta ni stock)`);
    return { estado: 'cancelado', venta: null, prueba: true, mensaje: 'Era un pedido de prueba: se cerró sin cobrar ni descontar stock.' };
  }

  // «¿Se entregó o se cancela?» → «Se entregó» (21/10/2026). Para los envíos
  // viejos que se entregaron sin que nadie lo marcara (tres pedidos del bot
  // quedaron días en «Recibido»): si todavía no estaba listo, queda listo sin
  // avisarle al cliente y se entrega como siempre (venta, caja, stock y, si
  // falta algo, la ventana de faltantes). Al cliente no le llega ningún
  // WhatsApp: lo recibió hace días.
  //
  // Revisión del mismo día:
  // - Solo para los atrasados viejos: la condición (paraCerrar) la mira acá el
  //   servidor, no solo la pantalla. Antes cualquier envío recién entrado se
  //   podía pasar a entregado salteando preparación, salida y repartidor.
  // - Lo que puede hacer fallar la entrega (faltantes y, en efectivo, la caja
  //   cerrada) se mira ANTES de tocar el estado. Antes el pedido quedaba
  //   «listo» con la hora de ahora: salía de Atrasados, perdía la pregunta y lo
  //   único que ofrecía era «Salió», con WhatsApp al cliente 11 días tarde. Si
  //   la entrega igual falla, vuelve al estado y las fechas que tenía.
  //   (Hacerlo en una sola transacción pide cambiar entregar_pedido en la base,
  //   que acepta solo «listo» o «en camino»: eso es una migración.)
  // - El cobro hay que elegirlo (no se toma solo lo que dijo el cliente) y el
  //   efectivo pide confirmar que la plata está HOY en el cajón: entregar_pedido
  //   lo suma a la caja abierta de hoy y, si se cobró otro día, el arqueo da
  //   faltante. Qué hacer con un efectivo cobrado otro día lo decide Leandro.
  async seEntrego(pedidoId: string, usuarioId?: string, medioPago?: string, { efectivoEnCaja = false, clienteCtaCte }: { efectivoEnCaja?: boolean; clienteCtaCte?: string } = {}) {
    const { data, error: errLeer } = await this.db
      .from('pedidos')
      .select('id, canal, estado, sucursal_id, qr_retiro, origen, forma_pago, creado_en, pagado_en, preparacion_en, preparado_por, listo_en, en_camino_en, entrega_fecha')
      .eq('id', pedidoId)
      .maybeSingle();
    if (errLeer) throw new BadRequestException(errLeer.message);
    const p: any = data;
    if (!p) throw new BadRequestException('No existe el pedido');
    if (p.canal !== 'domicilio') throw new BadRequestException('Esto es para los envíos a domicilio');
    if (!ESTADOS_ACTIVOS.includes(p.estado)) throw new BadRequestException('El pedido ya está cerrado');
    if (!clasificar(p).paraCerrar) {
      throw new BadRequestException('«Se entregó» es para cerrar un envío atrasado que se entregó sin marcarlo. Este sigue su curso: usá los botones de la tarjeta.');
    }
    const cobro = cobroDe(p);
    // pagado (Mercado Pago) o de PedidosYa: la base pone el medio
    const medio = cobro.pagado ? undefined : medioPago;
    if (cobro.preguntar && !medio) throw new BadRequestException('Elegí cómo se cobró');
    if (medio === 'efectivo' && !efectivoEnCaja) {
      throw new BadRequestException({
        statusCode: 400,
        codigo: 'CONFIRMAR_EFECTIVO',
        message: 'El efectivo se suma a la caja abierta de hoy: confirmá que esa plata está hoy en el cajón.',
      });
    }
    // antes de tocar el estado, lo que haría fallar la entrega
    await this.frenarSiHayCambioAbierto(pedidoId);
    await this.frenarSiFalta(pedidoId, p.sucursal_id);
    if (medio === 'efectivo' && !(await this.hayCajaAbierta(p.sucursal_id))) {
      throw new BadRequestException('Abrí la caja de la sucursal antes de cerrarlo cobrado en efectivo');
    }

    const opciones = { avisar: false, cierre: true, clienteCtaCte };
    if (!['recibido', 'pagado', 'en_preparacion'].includes(p.estado)) {
      return this.avanzar(pedidoId, 'entregado', usuarioId, medio, opciones);
    }
    // cómo estaba, para volverlo atrás si la entrega no sale
    const comoEstaba = { estado: p.estado, listo_en: p.listo_en ?? null, preparacion_en: p.preparacion_en ?? null, preparado_por: p.preparado_por ?? null };
    const ahora = new Date().toISOString();
    const { data: filas, error } = await this.db
      .from('pedidos')
      .update({
        estado: 'listo',
        listo_en: ahora,
        preparacion_en: p.preparacion_en ?? ahora,
        preparado_por: p.preparado_por ?? usuarioId ?? null,
        ...(usuarioId ? { cambio_por: usuarioId, cambio_en: ahora } : {}),
      })
      .eq('id', pedidoId)
      .eq('estado', p.estado)
      .select('id');
    if (error) throw new BadRequestException(error.message);
    if (!filas?.length) throw new BadRequestException('El pedido cambió de estado mientras tanto: actualizá la pantalla');
    try {
      return await this.avanzar(pedidoId, 'entregado', usuarioId, medio, opciones);
    } catch (e) {
      // la entrega no salió: vuelve al estado y las fechas que tenía, así sigue
      // en Atrasados con su pregunta (y no aparece «listo» desde hace 0 horas)
      const { error: errVolver } = await this.db
        .from('pedidos')
        .update({ ...comoEstaba, ...(usuarioId ? { cambio_por: usuarioId, cambio_en: new Date().toISOString() } : {}) })
        .eq('id', pedidoId)
        .eq('estado', 'listo');
      if (errVolver) this.log.error(`«Se entregó» de ${pedidoId} falló y no pude volverlo a ${comoEstaba.estado}: ${errVolver.message}`);
      throw e;
    }
  }

  /** Hay una caja abierta en la sucursal (la misma búsqueda que entregar_pedido). */
  private async hayCajaAbierta(sucursalId: string | null | undefined): Promise<boolean> {
    if (!sucursalId) return false;
    const { data, error } = await this.db
      .from('sesiones_caja')
      .select('id, caja:cajas!inner(sucursal_id)')
      .is('cerrada_en', null)
      .eq('caja.sucursal_id', sucursalId)
      .limit(1);
    if (error) throw new BadRequestException(`No pude ver si hay una caja abierta: ${error.message}`);
    return (data ?? []).length > 0;
  }

  // Cambiar cuándo (fecha y franja) o corregir la dirección de un envío
  // (revisión del 21/10/2026). Antes no había dónde: un atrasado que el cliente
  // pedía para el viernes quedaba para siempre en Atrasados diciendo «Era el
  // miércoles 14/10». Queda en el historial del pedido.
  async cambiarEnvio(
    pedidoId: string,
    cambios: { entregaFecha?: string | null; entregaFranja?: string | null; direccion?: string | null },
    usuarioId?: string,
  ) {
    const { data, error } = await this.db
      .from('pedidos')
      .select('id, canal, estado, entrega_fecha, entrega_franja, destino_direccion')
      .eq('id', pedidoId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    const p: any = data;
    if (!p) throw new BadRequestException('No existe el pedido');
    if (p.canal !== 'domicilio') throw new BadRequestException('Esto es para los envíos a domicilio');
    if (!ESTADOS_ACTIVOS.includes(p.estado)) throw new BadRequestException('El pedido ya está cerrado');

    const antes: Record<string, string | null> = {};
    const despues: Record<string, string | null> = {};
    const cambia = (columna: string, viejo: string | null, nuevo: string | null) => {
      if (viejo === nuevo) return;
      antes[columna] = viejo;
      despues[columna] = nuevo;
    };
    if (cambios.entregaFecha !== undefined) {
      const f = String(cambios.entregaFecha ?? '').trim() || null;
      if (f && (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`)))) throw new BadRequestException('La fecha no se entiende: elegila en el calendario');
      if (f && f < fechaBA(new Date())) throw new BadRequestException('La fecha nueva no puede ser anterior a hoy');
      cambia('entrega_fecha', p.entrega_fecha ? String(p.entrega_fecha).slice(0, 10) : null, f);
    }
    if (cambios.entregaFranja !== undefined) {
      const fr = String(cambios.entregaFranja ?? '').trim() || null;
      if (fr && !FRANJAS.includes(fr)) throw new BadRequestException('La franja es «mañana» o «tarde» (o sin franja)');
      cambia('entrega_franja', p.entrega_franja ?? null, fr);
    }
    if (cambios.direccion !== undefined) {
      // la misma limpieza que al entrar el pedido
      const d = sinRestosDeMarcado(cambios.direccion, { unaLinea: true }).slice(0, 300);
      if (!d) throw new BadRequestException('Falta la dirección');
      cambia('destino_direccion', p.destino_direccion ?? null, d);
    }
    if (!Object.keys(despues).length) return { ok: true, cambios: 0 };

    const ahora = new Date().toISOString();
    const { data: filas, error: errUpdate } = await this.db
      .from('pedidos')
      .update({
        ...despues,
        // las coordenadas eran de la dirección vieja: el mapa usa la nueva
        ...('destino_direccion' in despues ? { destino_lat: null, destino_lng: null } : {}),
        ...(usuarioId ? { cambio_por: usuarioId, cambio_en: ahora } : {}),
      })
      .eq('id', pedidoId)
      .eq('estado', p.estado)
      .select('id');
    if (errUpdate) throw new BadRequestException(errUpdate.message);
    if (!filas?.length) throw new BadRequestException('El pedido cambió de estado mientras tanto: actualizá la pantalla');
    // el disparador del historial no mira estas columnas: la línea va acá
    const { error: errHist } = await this.db.from('pedidos_historial').insert({
      pedido_id: pedidoId,
      evento: 'envio',
      estado_despues: p.estado,
      usuario_id: usuarioId ?? null,
      detalle: {
        antes,
        despues,
        // cómo quedó la entrega completa (si cambió solo la franja, la fecha sigue)
        ...('entrega_fecha' in despues || 'entrega_franja' in despues
          ? {
              entrega: {
                fecha: 'entrega_fecha' in despues ? despues.entrega_fecha : p.entrega_fecha ? String(p.entrega_fecha).slice(0, 10) : null,
                franja: 'entrega_franja' in despues ? despues.entrega_franja : p.entrega_franja ?? null,
              },
            }
          : {}),
      },
    });
    if (errHist) this.log.warn(`no pude anotar en el historial el cambio del envío ${pedidoId}: ${errHist.message}`);
    return { ok: true, cambios: Object.keys(despues).length };
  }

  // Lo que falta para entregar el pedido en su sucursal (lo reservado por el
  // propio pedido cuenta como disponible).
  async faltantes(pedidoId: string): Promise<Faltante[]> {
    const { data, error } = await this.db.rpc('faltantes_pedido', { p_pedido: pedidoId });
    if (error) throw new BadRequestException(error.message);
    return ((data ?? []) as any[]).map((f) => ({
      productoId: String(f.producto_id),
      sku: f.sku ?? null,
      nombre: String(f.nombre ?? ''),
      pide: Number(f.pide),
      hay: Number(f.hay),
    }));
  }

  /** Los cambios que esperan al cliente: la pantalla los muestra para anotar lo que dijo. */
  private async frenarSiHayCambioAbierto(pedidoId: string) {
    const cambios = await cambiosAbiertos(this.db, pedidoId);
    if (!cambios.length) return;
    throw new ConflictException({ statusCode: 409, codigo: CODIGO_CAMBIO_SIN_RESPUESTA, message: mensajeDeCambiosAbiertos(cambios), cambios });
  }

  private async frenarSiFalta(pedidoId: string, sucursalId?: string | null) {
    const faltantes = await this.faltantes(pedidoId);
    if (!faltantes.length) return;
    // la sucursal viaja para que el buscador del reemplazo muestre el stock de ahí
    throw new ConflictException({ statusCode: 409, codigo: 'FALTA_STOCK', message: mensajeDeFaltantes(faltantes), faltantes, sucursalId: sucursalId ?? null });
  }

  /** ¿El pedido lo lleva este usuario? (el repartidor solo toca los suyos) */
  async loLleva(pedidoId: string, usuarioId?: string): Promise<boolean> {
    if (!usuarioId) return false;
    const { data, error } = await this.db.from('pedidos').select('repartidor_id').eq('id', pedidoId).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    return !!data && String((data as any).repartidor_id ?? '') === usuarioId;
  }

  // Saca del pedido lo que no hay y, si se eligió, pone otro producto en su
  // lugar (resolver_faltante_pedido: una sola transacción, con el pedido bloqueado).
  async resolverFaltante(pedidoId: string, productoId: string, reemplazoSku?: string, cantidad?: number, usuarioId?: string) {
    if (!productoId) throw new BadRequestException('Falta decir qué producto');
    let reemplazo: string | null = null;
    if (reemplazoSku?.trim()) {
      const { data: prod } = await this.db.from('productos').select('id').eq('sku', reemplazoSku.trim()).maybeSingle();
      if (!prod) throw new BadRequestException('No encuentro el producto elegido para reemplazar');
      reemplazo = String((prod as any).id);
    }
    const cant = cantidad != null && Number.isFinite(Number(cantidad)) ? Number(cantidad) : null;
    if (cant != null && cant <= 0) throw new BadRequestException('La cantidad del reemplazo tiene que ser mayor que 0');
    const { data, error } = await this.db.rpc('resolver_faltante_pedido', {
      p_pedido: pedidoId,
      p_producto: productoId,
      p_reemplazo: reemplazo,
      p_cantidad: cant,
      p_usuario: usuarioId ?? null,
    });
    if (error) throw new BadRequestException(error.message);
    const faltantes = await this.faltantes(pedidoId);
    // resuelto lo que faltaba, si el pedido ya estaba listo y paga por transferencia, le llega el alias (21/11/2026)
    if (!faltantes.length) void pasarAliasPendiente(this.db, pedidoId);
    return { ...(data as any), faltantes };
  }

  // El WhatsApp "pedido listo / en camino / entregado" al cliente. Sale por el
  // WhatsApp de la casa, igual que los avisos a administración (hasta el
  // 2/11/2026 quedaba un camino viejo a un webhook de n8n que ya no existía).
  // Si no sale, NO rompe el cambio de estado: queda en el registro.
  private async notificarWhatsApp(pedido: any, estado: string) {
    if (!hayWhatsapp()) return;
    // la ficha del cliente o el WhatsApp que dejó al comprar sin cuenta (6/10/2026)
    const telefono = pedido.cliente?.telefono || pedido.contacto_telefono;
    // solo estados que le importan al cliente y solo si tenemos su teléfono;
    // el texto depende del canal (un envío listo no se retira en la sucursal)
    let mensaje = avisoAlCliente(pedido, estado);
    if (!telefono || !mensaje) return;
    // «FUE ENTREGADO» VA UNA SOLA VEZ (8/12/2026): si se deshizo la entrega (no se lo había llevado,
    // o se abrió para corregirla) y se entrega de nuevo, el cliente ya lo recibió
    if (estado === 'entregado' && await this.yaSeLeDijoEntregado(pedido.id)) return;
    // un pedido del bot le avisa al cliente por la línea por la que lo pidió
    // (6/10/2026); el resto, por la principal como siempre
    const { data: cot } = await this.db.from('bot_cotizaciones').select('linea, telefono').eq('pedido_id', pedido.id).limit(1).maybeSingle();
    const lineas = new Lineas(this.db);
    const sesion = (cot as any)?.linea ? await lineas.sesion(String((cot as any).linea)) : undefined;
    // EL ALIAS, CUANDO SABEMOS QUE ESTÁ TODO (Leandro, 21/11/2026): el que paga por
    // transferencia recibe el alias con el «listo» (o con el «salió», si al «listo»
    // faltaba algo y no le había llegado), con el total final. Si queda un cambio sin
    // contestar o un faltante, espera: sale cuando se resuelve (alias-pendiente.ts)
    const alias = await avisoConAlias(this.db, pedido, (cot as any)?.linea ?? await lineas.principal(), estado).catch((e) => {
      this.log.error(`pedido ${pedido.qr_retiro ?? pedido.id}: no pude armar el alias: ${e?.message ?? e}`);
      return null;
    });
    if (alias) mensaje = alias.texto;
    const r = await enviarTextoWhatsapp(this.db, String(telefono), mensaje, 'aviso-cliente-pedido', sesion);
    if (!r.enviado) {
      this.log.warn(`aviso al cliente del pedido ${pedido.id} (${estado}) no salió: ${r.motivo ?? 'sin motivo'}`);
      return;
    }
    // el bot sabe que ya le pasó el alias: si manda el comprobante o lo vuelve a pedir, sigue de ahí
    if (alias) await anotarAliasPasado(this.db, pedido.id, estado, alias, cot as any);
  }

  /** ¿Este pedido ya se había entregado antes? (la entrega de ahora ya está en el historial: dos o más) */
  private async yaSeLeDijoEntregado(pedidoId: string): Promise<boolean> {
    const { count, error } = await this.db.from('pedidos_historial').select('id', { count: 'exact', head: true })
      .eq('pedido_id', pedidoId).eq('evento', 'estado').eq('estado_despues', 'entregado');
    // si no se puede mirar, se avisa como siempre
    return !error && (count ?? 0) >= 2;
  }

}

export type Faltante = { productoId: string; sku: string | null; nombre: string; pide: number; hay: number };

const cantidadLegible = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 3 }));

// "No hay stock de Quilmes lata 473: el pedido lleva 6 y hay 0."
export function mensajeDeFaltantes(faltantes: Faltante[]): string {
  const uno = (f: Faltante) => `${f.nombre}: el pedido lleva ${cantidadLegible(f.pide)} y hay ${cantidadLegible(f.hay)}`;
  if (faltantes.length === 1) return `No alcanza el stock de ${uno(faltantes[0])}. ¿Lo sacamos o lo reemplazamos?`;
  return `No alcanza el stock de ${faltantes.length} productos (${faltantes.map(uno).join('; ')}). ¿Los sacamos o los reemplazamos?`;
}

// La línea del historial cuando el cliente agregó algo: "Sumó 4 × Bidon Villa del Sur 6,25 LT ($43.200 → $59.600)"
export function lineaDeProductoSumado(d: any): string {
  const pesos = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
  const puso = d?.puso ? `${cantidadLegible(Number(d.puso.cantidad))} × ${d.puso.nombre}` : 'un producto';
  const total = d?.total_antes != null && d?.total != null ? ` (${pesos(d.total_antes)} → ${pesos(d.total)})` : '';
  return `Sumó ${puso}${total}`;
}

// La línea del historial: "Sacó 6 × Quilmes lata 473 y puso 6 × Quilmes x473cc ($42.760 → $46.840)"
export function lineaDeCambioDeProductos(d: any): string {
  const pesos = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
  const saco = d?.saco ? `${cantidadLegible(Number(d.saco.cantidad))} × ${d.saco.nombre}` : 'un producto';
  const puso = d?.puso ? ` y puso ${cantidadLegible(Number(d.puso.cantidad))} × ${d.puso.nombre}` : '';
  const total = d?.total_antes != null && d?.total != null && Number(d.total_antes) !== Number(d.total) ? ` (${pesos(d.total_antes)} → ${pesos(d.total)})` : '';
  return `Faltaba stock: sacó ${saco}${puso}${total}`;
}
