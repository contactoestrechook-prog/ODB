import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import {
  DolarCaja, FilaCotizacion, LecturaDolar, URL_AMBITO, URL_DOLARAPI,
  dolarParaCaja, leerAmbito, leerDolarApi, motivoParaDescartar, unaPorDia,
} from './dolar';

const COLUMNAS = 'id, compra, venta, fecha_fuente, via, leida_en, verificada_en';

export type ResultadoLectura =
  | { estado: 'nueva' | 'igual'; dolar: DolarCaja | null }
  | { estado: 'descartada'; motivo: string; dolar: DolarCaja | null }
  | { estado: 'sin_respuesta'; motivo: string; dolar: DolarCaja | null };

// El dólar blue de Ámbito (3/12/2026): se lee cada 10 minutos, se guarda cada vez que cambia y la
// caja usa la última lectura. Si Ámbito no contesta, su copia en dolarapi.com; si ninguno contesta,
// la caja sigue con la última que hubo y avisa desde qué hora no se pudo actualizar.
@Injectable()
export class DolarService implements OnModuleInit {
  private readonly log = new Logger(DolarService.name);
  private leyendo: Promise<ResultadoLectura> | null = null;
  // quién trae cada página (las pruebas ponen uno propio)
  traer: (url: string) => Promise<any> = traerJson;

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  onModuleInit() {
    // al levantar, una lectura (así no hay que esperar 10 minutos después de publicar)
    if (process.env.ODB_TAREAS === '0' || process.env.JEST_WORKER_ID) return;
    setTimeout(() => { void this.actualizar().catch(() => {}); }, 5_000);
  }

  @Cron('0 */10 * * * *')
  async cadaDiezMinutos() {
    const r = await this.actualizar().catch((e) => ({ estado: 'sin_respuesta', motivo: String(e?.message ?? e) }) as ResultadoLectura);
    if (r.estado === 'nueva') this.log.log(`dólar blue: compra $${r.dolar?.compra} · venta $${r.dolar?.venta}`);
    else if (r.estado === 'descartada' || r.estado === 'sin_respuesta') this.log.warn(`dólar blue no actualizado: ${r.motivo}`);
  }

  /** Lee Ámbito y guarda si cambió. Dos pedidos a la vez comparten la misma lectura. */
  actualizar(): Promise<ResultadoLectura> {
    if (!this.leyendo) this.leyendo = this.leer().finally(() => { this.leyendo = null; });
    return this.leyendo;
  }

  private async leer(): Promise<ResultadoLectura> {
    const fallas: string[] = [];
    let lectura: LecturaDolar | null = null;
    try {
      lectura = leerAmbito(await this.traer(URL_AMBITO));
      if (!lectura) fallas.push('Ámbito contestó algo que no se entiende');
    } catch (e) {
      fallas.push(`Ámbito no contestó (${e instanceof Error ? e.message : e})`);
    }
    if (!lectura) {
      try {
        lectura = leerDolarApi(await this.traer(URL_DOLARAPI));
        if (!lectura) fallas.push('dolarapi contestó algo que no se entiende');
      } catch (e) {
        fallas.push(`dolarapi no contestó (${e instanceof Error ? e.message : e})`);
      }
    }
    const ultima = await this.ultimaFila();
    if (!lectura) return { estado: 'sin_respuesta', motivo: fallas.join(' · '), dolar: dolarParaCaja(ultima) };

    const motivo = motivoParaDescartar(lectura, ultima ? { compra: Number(ultima.compra), venta: Number(ultima.venta) } : null);
    if (motivo) return { estado: 'descartada', motivo, dolar: dolarParaCaja(ultima) };

    const ahora = new Date().toISOString();
    const misma = ultima && Number(ultima.compra) === lectura.compra && Number(ultima.venta) === lectura.venta
      && new Date(ultima.fecha_fuente).getTime() === new Date(lectura.fechaFuente).getTime();
    if (misma) {
      const { data, error } = await this.db.from('cotizaciones_dolar').update({ verificada_en: ahora }).eq('id', ultima!.id).select(COLUMNAS).maybeSingle();
      if (error) throw new Error(error.message);
      return { estado: 'igual', dolar: dolarParaCaja((data as FilaCotizacion) ?? ultima) };
    }
    // la misma lectura ya guardada (otro proceso la guardó): se marca verificada
    const { data, error } = await this.db.from('cotizaciones_dolar')
      .upsert({ tipo: 'blue', compra: lectura.compra, venta: lectura.venta, fecha_fuente: lectura.fechaFuente, via: lectura.via, verificada_en: ahora },
        { onConflict: 'tipo,fecha_fuente,compra,venta' })
      .select(COLUMNAS).maybeSingle();
    if (error) throw new Error(error.message);
    return { estado: 'nueva', dolar: dolarParaCaja(data as FilaCotizacion) };
  }

  private async ultimaFila(): Promise<FilaCotizacion | null> {
    const { data, error } = await this.db.from('cotizaciones_dolar').select(COLUMNAS)
      .eq('tipo', 'blue').order('fecha_fuente', { ascending: false }).order('leida_en', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as FilaCotizacion) ?? null;
  }

  /** Lo que muestra la caja: la última lectura buena (null si todavía no hubo ninguna). */
  async paraCaja(): Promise<DolarCaja | null> {
    return dolarParaCaja(await this.ultimaFila());
  }

  /** El blue de cada día (el último de cada día), para ver cómo vino la semana. */
  async porDia(dias = 10) {
    const n = Math.min(Math.max(Math.trunc(Number(dias) || 10), 1), 60);
    const desde = new Date(Date.now() - (n + 1) * 86_400_000).toISOString();
    const { data, error } = await this.db.from('cotizaciones_dolar').select(COLUMNAS)
      .eq('tipo', 'blue').gte('fecha_fuente', desde).order('fecha_fuente', { ascending: false }).limit(2000);
    if (error) throw new Error(error.message);
    return unaPorDia((data ?? []) as FilaCotizacion[]).slice(0, n);
  }
}

async function traerJson(url: string): Promise<any> {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ODB-caja/1.0)', Accept: 'application/json' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
