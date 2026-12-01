import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';

// LOS HUEVOS, EN FIAMBRERÍA (Leandro, 1/12/2026: «falta todo el fraccionamiento de huevos
// que llevan por cajones, de cajones los pasan a maple y de maple lo pasan a docena y media
// docena, a ellos»; regla del dueño del 3/9/2026). Las cuentas y el stock van juntos en la
// base (db/migracion-huevos-fiambreria.sql): o se anota todo o no se anota nada.

type Usuario = { sub?: string; rol?: string };
type Fila = {
  id: string; paso: 'cajon' | 'maple'; cajones: number | string; maples: number; docenas: number; medias: number; rotos: number;
  creado_en: string; anulado_en: string | null; usuario_id: string; usuario: { nombre: string } | null;
};
export type AnotarHuevosDto = { sucursalId?: string; paso?: string; cajones?: number; maples?: number; docenas?: number; medias?: number; rotos?: number };

const ULTIMOS = 30;
const diaDe = (cuando: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(cuando));
const esJefe = (u: Usuario) => u.rol === 'dueno' || u.rol === 'gerente';
const esId = (v: unknown) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v ?? ''));

/** Un número de los botones + y −. Vacío es 0; otra cosa rara no se adivina. */
function cantidad(v: unknown, que: string, enMedios = false): number {
  if (v == null || v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(enMedios ? n * 2 : n)) throw new BadRequestException(`Revisá la cantidad de ${que}`);
  return n;
}

/** Lo que la base dice a propósito se muestra tal cual; el resto, en castellano. */
export function porQueNoSePudo(mensaje: string): string {
  if (/Stock insuficiente/i.test(mensaje)) return 'No alcanza el stock de la sucursal para hacer eso. Revisá las cantidades o avisale a administración.';
  return /^(Elegí|Poné|Faltan|Falta|Revisá|No entendí|No encontré|Esa|Solo|Es de otro|Esos)/.test(mensaje) ? mensaje : 'No se pudo guardar. Probá de nuevo.';
}

@Injectable()
export class HuevosService {
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  /** Las sucursales donde puede anotar: la suya, o todas si no tiene una fija (27/11/2026). */
  private async sucursalesDe(quien: Usuario): Promise<{ id: string; nombre: string; vendeConOdb: boolean }[]> {
    const [sucursales, ficha] = await Promise.all([
      this.db.from('sucursales').select('id, nombre, caja_modo_prueba').eq('activa', true).order('nombre'),
      esJefe(quien) ? null : this.db.from('usuarios').select('sucursal_id').eq('id', quien.sub ?? '').maybeSingle(),
    ]);
    // sin poder leer su sucursal no se abre a todas: se vuelve a probar
    if (sucursales.error || ficha?.error) throw new BadRequestException('No pude leer las sucursales. Probá de nuevo.');
    const propia = (ficha?.data as any)?.sucursal_id ?? null;
    return ((sucursales.data ?? []) as any[])
      .filter((s) => !propia || s.id === propia)
      .map((s) => ({ id: s.id, nombre: s.nombre, vendeConOdb: s.caja_modo_prueba === false }));
  }

  async ver(sucursalId: string | undefined, quien: Usuario) {
    const sucursales = await this.sucursalesDe(quien);
    const lista = sucursales.map(({ id, nombre }) => ({ id, nombre }));
    const sucursal = sucursalId ? sucursales.find((s) => s.id === sucursalId) : sucursales.length === 1 ? sucursales[0] : null;
    if (sucursalId && !sucursal) throw new ForbiddenException('Esa sucursal no es la tuya');
    if (!sucursal) return { sucursales: lista, sucursalId: null };

    const hoy = diaDe(Date.now());
    const [filas, deHoy, sueltos] = await Promise.all([
      this.db.from('huevos_fraccionados')
        .select('id, paso, cajones, maples, docenas, medias, rotos, creado_en, anulado_en, usuario_id, usuario:usuarios!huevos_fraccionados_usuario_id_fkey(nombre)')
        .eq('sucursal_id', sucursal.id).order('creado_en', { ascending: false }).limit(ULTIMOS),
      this.db.from('huevos_fraccionados').select('paso, cajones, maples, docenas, medias, rotos')
        .eq('sucursal_id', sucursal.id).is('anulado_en', null).gte('creado_en', `${hoy}T00:00:00-03:00`),
      this.db.rpc('huevos_sueltos', { p_sucursal: sucursal.id }),
    ]);
    if (filas.error || deHoy.error || sueltos.error) throw new BadRequestException('No pude leer lo de los huevos. Probá de nuevo.');

    const total = { cajones: 0, maples: 0, docenas: 0, medias: 0, rotos: 0 };
    for (const f of (deHoy.data ?? []) as any[]) {
      total.cajones += Number(f.cajones);
      // los maples que se abrieron; los que salen de un cajón se ven con el cajón
      if (f.paso === 'maple') total.maples += Number(f.maples);
      total.docenas += Number(f.docenas);
      total.medias += Number(f.medias);
      total.rotos += Number(f.rotos);
    }
    return {
      sucursales: lista,
      sucursalId: sucursal.id,
      sucursal: sucursal.nombre,
      mueveStock: sucursal.vendeConOdb,
      sueltos: Number(sueltos.data ?? 0),
      hoy: total,
      ultimos: ((filas.data ?? []) as unknown as Fila[]).map((f) => ({
        id: f.id, paso: f.paso, cajones: Number(f.cajones), maples: f.maples, docenas: f.docenas, medias: f.medias, rotos: f.rotos,
        cuando: f.creado_en, quien: f.usuario?.nombre ?? null, deshecho: !!f.anulado_en,
        puedeDeshacer: !f.anulado_en && (esJefe(quien) || (f.usuario_id === quien.sub && diaDe(f.creado_en) === hoy)),
      })),
    };
  }

  async anotar(dto: AnotarHuevosDto, quien: Usuario) {
    if (!quien.sub) throw new ForbiddenException('Volvé a entrar al sistema');
    const sucursales = await this.sucursalesDe(quien);
    const sucursal = dto.sucursalId ? sucursales.find((s) => s.id === dto.sucursalId) : sucursales.length === 1 ? sucursales[0] : null;
    if (!sucursal) throw dto.sucursalId ? new ForbiddenException('Esa sucursal no es la tuya') : new BadRequestException('Elegí la sucursal');
    if (dto.paso !== 'cajon' && dto.paso !== 'maple') throw new BadRequestException('No entendí qué se anota');
    const cajon = dto.paso === 'cajon';
    const { data, error } = await this.db.rpc('anotar_huevos', {
      p_sucursal: sucursal.id,
      p_usuario: quien.sub,
      p_paso: dto.paso,
      p_cajones: cajon ? cantidad(dto.cajones, 'cajones', true) : 0,
      p_maples: cajon ? 0 : cantidad(dto.maples, 'maples'),
      p_docenas: cajon ? 0 : cantidad(dto.docenas, 'docenas'),
      p_medias: cajon ? 0 : cantidad(dto.medias, 'medias docenas'),
      p_rotos: cajon ? 0 : cantidad(dto.rotos, 'huevos rotos'),
    });
    if (error) throw new BadRequestException(porQueNoSePudo(error.message));
    return { id: data };
  }

  async deshacer(id: string, quien: Usuario) {
    if (!quien.sub) throw new ForbiddenException('Volvé a entrar al sistema');
    if (!esId(id)) throw new BadRequestException('No encontré esa anotación');
    const { error } = await this.db.rpc('deshacer_huevos', { p_id: id, p_usuario: quien.sub, p_jefe: esJefe(quien) });
    if (error) throw new BadRequestException(porQueNoSePudo(error.message));
    return { ok: true };
  }
}
