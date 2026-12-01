// LA PLATA VUELVE POR MERCADO PAGO (1/12/2026). Juan Pablo: «Según mercado pago».
// Leandro: «mercado pago está interno, así que las devoluciones entiendo que también
// serán de la misma manera». Vale para anular y para devolver.
//
// Cada devolución de plata se ANOTA ANTES de pedirla (ventas_reembolsos_mp):
// - si Mercado Pago no contesta, queda «pendiente» y se repite con la MISMA clave: no
//   devuelve dos veces;
// - si la RECHAZA, queda en «error» y el reintento va con otra clave (la rechazada ya
//   no sirve);
// - dos devoluciones iguales del mismo pago son dos, porque la clave es la de cada una.

import { BadRequestException, Logger } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { frenarSiEsCorte } from './venta-segura';

type MercadoPago = {
  pagoMPDeVenta(ventaId: string): Promise<{ paymentId: string; cuenta: string; monto: number } | null>;
  reembolsar(paymentId: string, monto?: number, cuenta?: string, clave?: string): Promise<{ refundId: string | null; estado: string; monto: number }>;
};

export type PlanMP = {
  /** lo que se cobró por Mercado Pago en esa venta */
  cobrado: number;
  /** lo que queda por devolver */
  disponible: number;
  /** la operación a la que se le pide la devolución; null = no está identificada */
  pago: { paymentId: string; cuenta: string; monto: number } | null;
};
export type Reembolso = { id: string; estado: 'pendiente' | 'devuelto' | 'error'; monto: number; aviso?: string };

const centavos = (n: number) => Math.round(n * 100) / 100;

export class ReembolsosMP {
  private readonly log = new Logger('ReembolsosMP');
  constructor(private readonly db: SupabaseClient, private readonly mp: MercadoPago) {}

  // Al anular no se cuenta la propia anulación (el reintento sigue con ésa). Para todo lo
  // demás sí: si ya se pidió devolver el ticket entero, no queda nada por devolver.
  async plan(ventaId: string, para: 'anulacion' | 'devolucion'): Promise<PlanMP> {
    const [pagos, previos] = await Promise.all([
      this.db.from('pagos').select('medio, monto').eq('venta_id', ventaId),
      this.db.from('ventas_reembolsos_mp').select('monto, estado, motivo').eq('venta_id', ventaId),
    ]);
    // sin saber qué se pagó o qué ya se devolvió, no se mueve plata
    for (const { error } of [pagos, previos]) {
      frenarSiEsCorte(error);
      if (error) throw new BadRequestException('No se pudo revisar el pago de esa venta. Probá de nuevo.');
    }
    const cobrado = centavos(((pagos.data ?? []) as any[]).filter((p) => p.medio === 'mercadopago').reduce((a, p) => a + Number(p.monto), 0));
    // lo «pendiente» cuenta: puede que Mercado Pago ya lo haya devuelto
    const devuelto = ((previos.data ?? []) as any[])
      .filter((r) => (para === 'devolucion' || r.motivo === 'devolucion') && (r.estado !== 'error' || r.motivo === 'anulacion')).reduce((a, r) => a + Number(r.monto), 0);
    const disponible = Math.max(0, centavos(cobrado - devuelto));
    const pago = cobrado > 0 ? await this.mp.pagoMPDeVenta(ventaId) : null;
    // si la operación no cubre lo cobrado (dos QR en un ticket), no alcanza para devolver sola
    return { cobrado, disponible, pago: pago && pago.monto + 0.01 >= cobrado ? pago : null };
  }

  /** Anota y pide la devolución. Si algo falla no tira error: lo dice en el estado. */
  async devolver(d: {
    ventaId: string; motivo: 'anulacion' | 'devolucion'; monto: number;
    pago: NonNullable<PlanMP['pago']>; usuarioId?: string | null; autorizadoPor?: string | null;
  }): Promise<Reembolso> {
    const monto = centavos(d.monto);
    if (!(monto > 0)) throw new BadRequestException('No hay plata para devolver por Mercado Pago');
    // una anulación es una sola: si ya se pidió, se sigue con esa
    let fila: any = null;
    if (d.motivo === 'anulacion') {
      const { data, error } = await this.db.from('ventas_reembolsos_mp').select('*').eq('venta_id', d.ventaId).eq('motivo', 'anulacion').maybeSingle();
      frenarSiEsCorte(error);
      if (error) throw new BadRequestException('No se pudo revisar si ya se devolvió la plata. Probá de nuevo.');
      fila = data;
    }
    if (!fila) {
      const { data, error } = await this.db.from('ventas_reembolsos_mp').insert({
        venta_id: d.ventaId, motivo: d.motivo, mp_payment_id: d.pago.paymentId, cuenta: d.pago.cuenta,
        monto, usuario_id: d.usuarioId ?? null, autorizado_por: d.autorizadoPor ?? null,
      }).select('*').single();
      frenarSiEsCorte(error);
      // sin anotarla no se pide: si no, un reintento podría devolver dos veces
      if (error || !data) throw new BadRequestException('No se pudo anotar la devolución, así que no se pidió. Probá de nuevo.');
      fila = data;
    }
    return this.pedir(fila);
  }

  async reintentar(id: string): Promise<Reembolso> {
    const { data, error } = await this.db.from('ventas_reembolsos_mp').select('*').eq('id', id).maybeSingle();
    frenarSiEsCorte(error);
    if (error || !data) throw new BadRequestException('No existe esa devolución');
    return this.pedir(data);
  }

  private async pedir(fila: any): Promise<Reembolso> {
    const monto = Number(fila.monto);
    if (fila.estado === 'devuelto') return { id: fila.id, estado: 'devuelto', monto };
    const intento = Number(fila.intento ?? 1);
    try {
      const r = await this.mp.reembolsar(fila.mp_payment_id, monto, fila.cuenta, `odb-${fila.id}-${intento}`);
      const { error } = await this.db.from('ventas_reembolsos_mp')
        .update({ estado: 'devuelto', mp_refund_id: r.refundId, error: null, resuelto_en: new Date().toISOString() }).eq('id', fila.id);
      // la plata ya volvió: si no se pudo anotar, el reintento usa la misma clave y no repite
      if (error) this.log.error(`reembolso ${fila.id}: devuelto por MP (${r.refundId}) pero no se pudo anotar: ${error.message}`);
      return { id: fila.id, estado: 'devuelto', monto };
    } catch (e: any) {
      const detalle = e instanceof Error ? e.message : String(e);
      const rechazado = [400, 401, 403, 404, 422].includes(Number(e?.mpStatus));
      const estado = rechazado ? 'error' : 'pendiente';
      await this.db.from('ventas_reembolsos_mp')
        .update({ estado, error: detalle.slice(0, 500), ...(rechazado ? { intento: intento + 1 } : {}) }).eq('id', fila.id);
      this.log.error(`reembolso ${fila.id} de la venta ${fila.venta_id}: ${estado} · ${detalle}`);
      return {
        id: fila.id, estado, monto,
        aviso: rechazado ? 'Mercado Pago no aceptó la devolución.' : 'Mercado Pago no contestó. Puede que la plata ya haya vuelto.',
      };
    }
  }
}
