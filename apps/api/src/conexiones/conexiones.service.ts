import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { rolesDe } from '../auth/roles';
import {
  aparatoValido, diaDe, estadoDePersona, inicioDelDia, minutosDeUso, pantallaLimpia, tramosDelDia, usoPorDia,
  type FilaConexion, type Tramo,
} from './conexiones';

const DIAS_DEL_DETALLE = 14;
// el mismo aviso dos veces seguidas (varias pestañas) no va dos veces a la base
const SENAL_CADA_MS = 45_000;
const USO_CADA_MS = 20_000;
// lo último que hizo cada uno recorre 92 días de movimientos (1,5 s): se guarda un rato
const ULTIMA_ACCION_VALE_MS = 10 * 60_000;

@Injectable()
export class ConexionesService {
  private readonly log = new Logger(ConexionesService.name);
  private readonly anotado = new Map<string, { senal: number; uso: number; pantalla: string | null }>();
  private acciones: { hasta: number; porUsuario: Map<string, string> } | null = null;
  private avisadoEn = 0;

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  /** El sistema está abierto en ese aparato. Nunca falla: medir no puede frenar a nadie. */
  async senal(usuarioId: string, aparato: unknown): Promise<void> {
    await this.registrar(usuarioId, aparato, false, null);
  }

  /** La persona tocó algo en esa pantalla. Nunca falla. */
  async uso(usuarioId: string, aparato: unknown, pantalla: unknown): Promise<void> {
    await this.registrar(usuarioId, aparato, true, pantallaLimpia(pantalla));
  }

  private async registrar(usuarioId: string, crudo: unknown, uso: boolean, pantalla: string | null): Promise<void> {
    const aparato = aparatoValido(crudo);
    if (!usuarioId || !aparato) return;
    const clave = `${usuarioId}|${aparato}`;
    const ahora = Date.now();
    const antes = this.anotado.get(clave);
    if (uso && antes && ahora - antes.uso < USO_CADA_MS && antes.pantalla === pantalla) return;
    if (!uso && antes && ahora - antes.senal < SENAL_CADA_MS) return;
    this.anotado.set(clave, { senal: ahora, uso: uso ? ahora : antes?.uso ?? 0, pantalla: uso ? pantalla : antes?.pantalla ?? null });
    try {
      const { error } = await this.db.rpc('registrar_conexion', { p_usuario: usuarioId, p_aparato: aparato, p_uso: uso, p_pantalla: pantalla });
      if (error) throw new Error(error.message);
    } catch (e) {
      // se vuelve a intentar con el próximo aviso; en el log, como mucho una vez cada 10 minutos
      this.anotado.delete(clave);
      if (ahora - this.avisadoEn > 10 * 60_000) {
        this.avisadoEn = ahora;
        this.log.warn(`no se pudo anotar la conexión: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /**
   * Tocó «Salir» en ese aparato (5/12/2026): desde ahora figura cerrado ahí, hasta que vuelva a
   * entrar. Nunca falla: salir no puede quedar trabado por esto.
   */
  async salir(usuarioId: string, crudo: unknown): Promise<void> {
    const aparato = aparatoValido(crudo);
    if (!usuarioId || !aparato) return;
    // la próxima señal (cuando vuelva a entrar) se anota enseguida, sin esperar el minuto
    this.anotado.delete(`${usuarioId}|${aparato}`);
    try {
      const { error } = await this.db.from('conexiones_equipo').update({ cerrada_en: new Date().toISOString() })
        .eq('usuario_id', usuarioId).eq('aparato', aparato);
      if (error) throw new Error(error.message);
    } catch (e) {
      this.log.warn(`no se pudo anotar que salió del sistema: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Todo el equipo activo: cómo está cada uno, la última vez y lo de hoy. */
  async listar() {
    const ahora = Date.now();
    const hoy = diaDe(ahora);
    const [usuarios, conexiones, tramos, primero] = await Promise.all([
      this.db.from('usuarios').select('id, nombre, rol, roles, sucursal:sucursales(nombre)').eq('activo', true),
      this.db.from('conexiones_equipo').select('usuario_id, aparato, ultima_senal, ultimo_uso, pantalla, cerrada_en'),
      this.db.from('conexiones_tramos').select('usuario_id, aparato, desde, hasta').gte('hasta', new Date(inicioDelDia(hoy)).toISOString()),
      this.db.from('conexiones_tramos').select('desde').order('desde').limit(1).maybeSingle(),
    ]);
    const error = usuarios.error ?? conexiones.error ?? tramos.error ?? primero.error;
    if (error) throw new BadRequestException(error.message);

    const filasDe = agrupar((conexiones.data ?? []) as (FilaConexion & { usuario_id: string })[]);
    const tramosDe = agrupar((tramos.data ?? []) as (Tramo & { usuario_id: string })[]);
    const personas = ((usuarios.data ?? []) as any[]).map((u) => {
      const delDia = tramosDelDia(tramosDe.get(u.id) ?? [], hoy);
      return {
        id: u.id as string,
        nombre: String(u.nombre ?? ''),
        roles: rolesDe(u),
        sucursal: (u.sucursal?.nombre ?? null) as string | null,
        ...estadoDePersona(filasDe.get(u.id) ?? [], ahora),
        hoy: delDia.length ? { desde: delDia[0].desde, hasta: delDia[delDia.length - 1].hasta, minutos: minutosDeUso(delDia) } : null,
        // solo para quien no tiene ningún uso medido todavía
        ultimaAccion: null as string | null,
      };
    });
    if (personas.some((p) => !p.ultimoUso)) {
      const acciones = await this.ultimasAcciones();
      for (const p of personas) if (!p.ultimoUso) p.ultimaAccion = acciones.get(p.id) ?? null;
    }

    const ORDEN = { en_linea: 0, sin_usar: 1, desconectado: 2, sin_registro: 2 };
    const cuando = (p: (typeof personas)[number]) => Date.parse(p.ultimoUso ?? p.ultimaAccion ?? '') || 0;
    personas.sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || cuando(b) - cuando(a) || a.nombre.localeCompare(b.nombre));
    return { ahora: new Date(ahora).toISOString(), midiendoDesde: ((primero.data as any)?.desde ?? null) as string | null, personas };
  }

  /** Los últimos 14 días de una persona, con los horarios en que lo usó. */
  async detalle(usuarioId: string) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(usuarioId)) throw new NotFoundException('No encontré a esa persona');
    const ahora = Date.now();
    const desde = inicioDelDia(diaDe(ahora)) - (DIAS_DEL_DETALLE - 1) * 86_400_000;
    const [usuario, tramos, primero] = await Promise.all([
      this.db.from('usuarios').select('id, nombre').eq('id', usuarioId).maybeSingle(),
      this.db.from('conexiones_tramos').select('aparato, desde, hasta').eq('usuario_id', usuarioId)
        .gte('hasta', new Date(desde).toISOString()).order('hasta', { ascending: false }).limit(1000),
      this.db.from('conexiones_tramos').select('desde').order('desde').limit(1).maybeSingle(),
    ]);
    const error = usuario.error ?? tramos.error ?? primero.error;
    if (error) throw new BadRequestException(error.message);
    if (!usuario.data) throw new NotFoundException('No encontré a esa persona');
    const midiendoDesde = ((primero.data as any)?.desde ?? null) as string | null;
    // los días de antes de empezar a medir no son días sin uso: no se muestran
    const primerDia = midiendoDesde ? diaDe(Date.parse(midiendoDesde)) : null;
    return {
      id: usuarioId,
      nombre: String((usuario.data as any).nombre ?? ''),
      midiendoDesde,
      dias: primerDia ? usoPorDia((tramos.data ?? []) as Tramo[], ahora, DIAS_DEL_DETALLE).filter((d) => d.dia >= primerDia) : [],
    };
  }

  // Si no se puede leer, la pantalla sale igual (sin ese dato) y se vuelve a probar.
  private async ultimasAcciones(): Promise<Map<string, string>> {
    if (this.acciones && this.acciones.hasta > Date.now()) return this.acciones.porUsuario;
    const { data, error } = await this.db.rpc('ultima_accion_equipo');
    if (error) {
      this.log.warn(`no se pudo leer lo último que hizo cada uno: ${error.message}`);
      return new Map();
    }
    const porUsuario = new Map(((data ?? []) as any[]).map((f) => [String(f.usuario_id), String(f.cuando)]));
    this.acciones = { hasta: Date.now() + ULTIMA_ACCION_VALE_MS, porUsuario };
    return porUsuario;
  }
}

function agrupar<T extends { usuario_id: string }>(filas: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.usuario_id, [...(m.get(f.usuario_id) ?? []), f]);
  return m;
}
