// CONTROLES DE CAJA (Juan Pablo, 1/12/2026: «Se deja facturar pero se arma un informe
// diario a administración para que haga los controles y correcciones necesarias»).
//
// Qué entra: lo vendido sin stock, los precios de góndola, los tickets anulados y las
// ventas que llegaron demoradas. Aparte, lo que está abierto sea del día que sea: ventas
// guardadas que no se pudieron registrar y plata que falta devolver por Mercado Pago.
// Las ventas de PRUEBA no entran: en modo prueba el stock de ODB no es el del local.

import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { rolesDe } from '../auth/roles';
import { UUID } from '../ventas/venta-segura';

const TZ = 'America/Argentina/Buenos_Aires';
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TOPE = 1000;

export type TipoControl = 'sin_stock' | 'precio_gondola' | 'anulacion' | 'sin_red';

/** AAAA-MM-DD en la hora de acá. */
export const diaDe = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);

/** De las 0 a las 24 de ese día (la Argentina es UTC−3 todo el año). */
export function limitesDelDia(dia: string): { desde: string; hasta: string } {
  if (!DIA.test(dia) || Number.isNaN(Date.parse(`${dia}T00:00:00-03:00`))) throw new BadRequestException('Elegí un día');
  const desde = new Date(`${dia}T00:00:00-03:00`);
  return { desde: desde.toISOString(), hasta: new Date(desde.getTime() + 86_400_000).toISOString() };
}

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** El aviso de la mañana, en renglones. null = no hay nada para mirar. */
export function textoDelAviso(c: Record<TipoControl, number>, abiertas: { ventas: number; reembolsos: number }): { titulo: string; detalle: string } | null {
  const renglones = [
    c.sin_stock && cuantos(c.sin_stock, 'producto vendido sin stock.', 'productos vendidos sin stock.'),
    c.precio_gondola && cuantos(c.precio_gondola, 'precio distinto en la góndola.', 'precios distintos en la góndola.'),
    c.anulacion && cuantos(c.anulacion, 'ticket anulado.', 'tickets anulados.'),
    c.sin_red && cuantos(c.sin_red, 'venta que llegó demorada.', 'ventas que llegaron demoradas.'),
    abiertas.ventas && cuantos(abiertas.ventas, 'venta guardada sin registrar.', 'ventas guardadas sin registrar.'),
    abiertas.reembolsos && cuantos(abiertas.reembolsos, 'devolución por Mercado Pago sin confirmar.', 'devoluciones por Mercado Pago sin confirmar.'),
  ].filter(Boolean) as string[];
  if (!renglones.length) return null;
  return { titulo: 'Caja: lo de ayer para controlar', detalle: renglones.join('\n') };
}

@Injectable()
export class ControlesCajaService {
  private readonly log = new Logger(ControlesCajaService.name);
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  async delDia(dia: string) {
    const { desde, hasta } = limitesDelDia(dia);
    const [controles, abiertas] = await Promise.all([
      this.db.from('caja_controles')
        .select(`id, tipo, datos, creado_en, revisado_en, revision_nota, venta_id,
                 venta:ventas!inner(es_prueba, estado), producto:productos(nombre, sku), sucursal:sucursales(nombre),
                 cajero:usuarios!caja_controles_cajero_id_fkey(nombre), autorizo:usuarios!caja_controles_autorizado_por_fkey(nombre),
                 reviso:usuarios!caja_controles_revisado_por_fkey(nombre)`)
        .eq('venta.es_prueba', false).gte('creado_en', desde).lt('creado_en', hasta)
        .order('creado_en', { ascending: false }).limit(TOPE),
      this.abiertas(),
    ]);
    if (controles.error) throw new BadRequestException('No se pudo leer el informe. Probá de nuevo.');
    const items = ((controles.data ?? []) as any[]).map((c) => ({
      id: c.id, tipo: c.tipo as TipoControl, datos: c.datos ?? {}, creadoEn: c.creado_en,
      ticket: String(c.venta_id).slice(-8).toUpperCase(), anulada: c.venta?.estado === 'anulada',
      producto: c.producto?.nombre ?? null, sku: c.producto?.sku ?? null, sucursal: c.sucursal?.nombre ?? null,
      cajero: c.cajero?.nombre ?? null, autorizo: c.autorizo?.nombre ?? null,
      revisado: c.revisado_en ? { en: c.revisado_en, por: c.reviso?.nombre ?? null, nota: c.revision_nota ?? null } : null,
    }));
    // si algún día pasa el tope, se dice: un informe cortado parece completo
    return { dia, items, cortado: items.length >= TOPE, ...abiertas };
  }

  /** Lo que sigue abierto, del día que sea. */
  private async abiertas() {
    const [ventas, reembolsos] = await Promise.all([
      this.db.from('caja_ventas_entrantes').select('venta_id, cuerpo, estado, problema, recibida_en, intentos').neq('estado', 'registrada').order('recibida_en').limit(TOPE),
      this.db.from('ventas_reembolsos_mp').select('id, venta_id, motivo, monto, estado, creado_en').neq('estado', 'devuelto').order('creado_en').limit(TOPE),
    ]);
    if (ventas.error || reembolsos.error) throw new BadRequestException('No se pudo leer lo que quedó abierto. Probá de nuevo.');
    return {
      ventasSinRegistrar: ((ventas.data ?? []) as any[]).map((v) => ({
        ticket: String(v.venta_id).slice(-8).toUpperCase(), recibidaEn: v.recibida_en, intentos: v.intentos,
        vendidaEn: v.cuerpo?.demorada?.vendidaEn ?? null,
        total: ((v.cuerpo?.pagos ?? []) as any[]).reduce((a, p) => a + (Number(p?.monto) || 0), 0),
        productos: ((v.cuerpo?.items ?? []) as any[]).length,
      })),
      reembolsos: ((reembolsos.data ?? []) as any[]).map((r) => ({
        id: r.id, ticket: String(r.venta_id).slice(-8).toUpperCase(), motivo: r.motivo, monto: Number(r.monto), estado: r.estado, creadoEn: r.creado_en,
      })),
    };
  }

  async revisar(id: string, usuarioId: string | undefined, nota?: string) {
    if (!UUID.test(String(id))) throw new BadRequestException('No existe ese control');
    const { data, error } = await this.db.from('caja_controles')
      .update({ revisado_por: usuarioId ?? null, revisado_en: new Date().toISOString(), revision_nota: String(nota ?? '').trim().slice(0, 500) || null })
      .eq('id', id).is('revisado_en', null).select('id').maybeSingle();
    if (error) throw new BadRequestException('No se pudo marcar. Probá de nuevo.');
    if (!data) throw new BadRequestException('Ese control ya estaba revisado');
    return { ok: true };
  }

  // Todos los días a las 8, lo de ayer, a cada persona de administración (campanita)
  @Cron('0 8 * * *', { timeZone: TZ })
  async avisoDiario() {
    try {
      const n = await this.avisar();
      if (n) this.log.log(`informe de caja: avisado a ${n} de administración`);
    } catch (e) {
      this.log.error(`informe de caja: ${e instanceof Error ? e.message : e}`);
    }
  }

  async avisar(ahora = new Date()): Promise<number> {
    const ayer = diaDe(new Date(ahora.getTime() - 86_400_000));
    const r = await this.delDia(ayer);
    const c: Record<TipoControl, number> = { sin_stock: 0, precio_gondola: 0, anulacion: 0, sin_red: 0 };
    for (const i of r.items) c[i.tipo] += 1;
    const aviso = textoDelAviso(c, { ventas: r.ventasSinRegistrar.length, reembolsos: r.reembolsos.length });
    if (!aviso) return 0;
    const { data, error } = await this.db.from('usuarios').select('id, rol, roles').eq('activo', true);
    if (error) throw new Error(error.message);
    const administracion = ((data ?? []) as any[]).filter((u) => rolesDe(u).includes('administrativo'));
    // sin nadie de administración, lo ve la dirección: el informe no se pierde
    const para: (string | null)[] = administracion.length ? administracion.map((u) => u.id) : [null];
    const { error: e2 } = await this.db.from('alertas_internas').insert(para.map((id) => ({
      para_usuario: id, tipo: 'caja_controles', titulo: aviso.titulo, detalle: aviso.detalle,
      referencia: { dia: ayer, link: `/controles-caja?dia=${ayer}` },
    })));
    if (e2) throw new Error(e2.message);
    return para.length;
  }
}
