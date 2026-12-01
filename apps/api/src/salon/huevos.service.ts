import { BadRequestException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { cuantos } from '../comun/texto-claro';

// LA RUTA DE LOS HUEVOS (Leandro, 1/12/2026: «entran a administración por cajón, cajón 12
// maples, administración lo pasa a fiambrería y ellos lo dividen»):
//   1. administración PASA cajones (12 maples cada uno);
//   2. fiambrería los RECIBE y dice cuántos maples llegaron;
//   3. fiambrería los DIVIDE en maples enteros, docenas, medias docenas y rotos.
// Las cuentas y el stock van juntos en la base (db/migracion-huevos-ruta.sql): o se anota
// todo o no se anota nada. El gerente y los dueños miran y corrigen: no reciben ni dividen,
// así siempre se sabe quién tenía los huevos.

type Usuario = { sub?: string; rol?: string };
export type DividirHuevosDto = { sucursalId?: string; enteros?: number; docenas?: number; medias?: number; rotos?: number };

const ULTIMOS = 30;
const PASES = 15;
const diaDe = (cuando: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(cuando));
const esJefe = (u: Usuario) => u.rol === 'dueno' || u.rol === 'gerente';
const esFiambreria = (u: Usuario) => u.rol === 'fiambreria';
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
  return /^(Elegí|Poné|Faltan?|Revisá|No hay huevos|No encontré|Es[ae] (anotación|pase)|Es de otro|Solo|Esos)/.test(mensaje) ? mensaje : 'No se pudo guardar. Probá de nuevo.';
}

@Injectable()
export class HuevosService {
  private readonly log = new Logger(HuevosService.name);

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  /**
   * Dónde puede trabajar. Fiambrería: en su sucursal, o en todas si no tiene una fija
   * (27/11/2026). Administración y los dueños: donde hay alguien de fiambrería que lo
   * reciba, para no pasarle huevos a nadie.
   */
  private async sucursalesDe(quien: Usuario): Promise<{ id: string; nombre: string; vendeConOdb: boolean }[]> {
    const [sucursales, gente] = await Promise.all([
      this.db.from('sucursales').select('id, nombre, caja_modo_prueba').eq('activa', true).order('nombre'),
      esFiambreria(quien)
        ? this.db.from('usuarios').select('sucursal_id').eq('id', quien.sub ?? '')
        : this.db.from('usuarios').select('sucursal_id').eq('activo', true).overlaps('roles', ['fiambreria']),
    ]);
    // sin poder leer quién está dónde no se abre a todas: se vuelve a probar
    if (sucursales.error || gente.error) throw new BadRequestException('No pude leer las sucursales. Probá de nuevo.');
    const filas = (gente.data ?? []) as { sucursal_id: string | null }[];
    const enTodas = filas.some((g) => !g.sucursal_id);
    return ((sucursales.data ?? []) as any[])
      .filter((s) => enTodas || filas.some((g) => g.sucursal_id === s.id))
      .map((s) => ({ id: s.id, nombre: s.nombre, vendeConOdb: s.caja_modo_prueba === false }));
  }

  private async sucursalPara(sucursalId: string | undefined, quien: Usuario) {
    const sucursales = await this.sucursalesDe(quien);
    if (!sucursales.length) throw new BadRequestException('No hay nadie de fiambrería cargado en Usuarios');
    const una = sucursalId ? sucursales.find((s) => s.id === sucursalId) : sucursales.length === 1 ? sucursales[0] : null;
    if (sucursalId && !una) throw new ForbiddenException(esFiambreria(quien) ? 'Esa sucursal no es la tuya' : 'En esa sucursal no hay nadie de fiambrería');
    return { sucursales, sucursal: una };
  }

  async ver(sucursalId: string | undefined, quien: Usuario) {
    const { sucursales, sucursal } = await this.sucursalPara(sucursalId, quien);
    const lista = sucursales.map(({ id, nombre }) => ({ id, nombre }));
    if (!sucursal) return { sucursales: lista, sucursalId: null };

    const hoy = diaDe(Date.now());
    const desdeHoy = `${hoy}T00:00:00-03:00`;
    const [porRecibir, pases, divisiones, recibidoHoy, divididoHoy, maples, sueltos] = await Promise.all([
      // los que faltan recibir van TODOS, aunque sean de hace mucho
      this.pases(sucursal.id).is('recibidos', null).is('anulado_en', null).order('pasado_en', { ascending: true }),
      this.pases(sucursal.id).order('pasado_en', { ascending: false }).limit(PASES),
      this.db.from('huevos_fraccionados')
        .select('id, paso, cajones, maples, enteros, docenas, medias, rotos, creado_en, anulado_en, usuario_id, usuario:usuarios!huevos_fraccionados_usuario_id_fkey(nombre)')
        .eq('sucursal_id', sucursal.id).not('enteros', 'is', null).order('creado_en', { ascending: false }).limit(ULTIMOS),
      this.db.from('huevos_pases').select('recibidos').eq('sucursal_id', sucursal.id).is('anulado_en', null).gte('recibido_en', desdeHoy),
      this.db.from('huevos_fraccionados').select('enteros, docenas, medias, rotos').eq('sucursal_id', sucursal.id).not('enteros', 'is', null).is('anulado_en', null).gte('creado_en', desdeHoy),
      this.db.rpc('huevos_maples', { p_sucursal: sucursal.id }),
      this.db.rpc('huevos_sueltos', { p_sucursal: sucursal.id }),
    ]);
    if ([porRecibir, pases, divisiones, recibidoHoy, divididoHoy, maples, sueltos].some((r) => r.error)) {
      throw new BadRequestException('No pude leer lo de los huevos. Probá de nuevo.');
    }
    const suma = (filas: any[] | null, campo: string) => (filas ?? []).reduce((t, f) => t + Number(f[campo] ?? 0), 0);
    const paraVer = (f: any) => ({
      id: f.id, cajones: Number(f.cajones), maples: f.maples, recibidos: f.recibidos as number | null,
      pasadoPor: f.paso?.nombre ?? null, pasadoEn: f.pasado_en, recibidoPor: f.recibio?.nombre ?? null, recibidoEn: f.recibido_en, anulado: !!f.anulado_en,
      puedeAnular: !f.anulado_en && f.recibidos == null && !esFiambreria(quien),
      puedeDeshacer: f.recibidos != null && (esJefe(quien) || (esFiambreria(quien) && f.recibido_por === quien.sub && diaDe(f.recibido_en) === hoy)),
    });
    return {
      sucursales: lista,
      sucursalId: sucursal.id,
      sucursal: sucursal.nombre,
      mueveStock: sucursal.vendeConOdb,
      // lo que fiambrería tiene sin dividir
      maples: Number(maples.data ?? 0),
      sueltos: Number(sueltos.data ?? 0),
      hoy: {
        recibidos: suma(recibidoHoy.data, 'recibidos'),
        enteros: suma(divididoHoy.data, 'enteros'),
        docenas: suma(divididoHoy.data, 'docenas'),
        medias: suma(divididoHoy.data, 'medias'),
        rotos: suma(divididoHoy.data, 'rotos'),
      },
      porRecibir: ((porRecibir.data ?? []) as any[]).map(paraVer),
      pases: ((pases.data ?? []) as any[]).map(paraVer),
      divisiones: ((divisiones.data ?? []) as any[]).map((f) => ({
        id: f.id, enteros: f.enteros, docenas: f.docenas, medias: f.medias, rotos: f.rotos,
        cuando: f.creado_en, quien: f.usuario?.nombre ?? null, deshecho: !!f.anulado_en,
        puedeDeshacer: !f.anulado_en && (esJefe(quien) || (esFiambreria(quien) && f.usuario_id === quien.sub && diaDe(f.creado_en) === hoy)),
      })),
    };
  }

  private pases(sucursalId: string) {
    return this.db.from('huevos_pases')
      .select('id, cajones, maples, recibidos, pasado_en, recibido_en, recibido_por, anulado_en, paso:usuarios!huevos_pases_pasado_por_fkey(nombre), recibio:usuarios!huevos_pases_recibido_por_fkey(nombre)')
      .eq('sucursal_id', sucursalId);
  }

  /** 1. Administración le pasa cajones a fiambrería. */
  async pasar(dto: { sucursalId?: string; cajones?: number }, quien: Usuario) {
    const { sucursal } = await this.sucursalPara(dto.sucursalId, this.conSesion(quien));
    if (!sucursal) throw new BadRequestException('Elegí la sucursal');
    return { id: await this.guardar('pasar_huevos', { p_sucursal: sucursal.id, p_usuario: quien.sub, p_cajones: cantidad(dto.cajones, 'cajones', true) }) };
  }

  async anularPase(id: string, quien: Usuario) {
    this.conSesion(quien);
    await this.guardar('anular_pase_huevos', { p_pase: this.idDe(id), p_usuario: quien.sub });
    return { ok: true };
  }

  /** 2. Fiambrería recibe y dice cuántos maples llegaron. Si faltan, se entera quien los pasó. */
  async recibir(id: string, dto: { recibidos?: number }, quien: Usuario) {
    const pase = await this.paseDeSuSucursal(id, quien);
    if (dto.recibidos == null) throw new BadRequestException('Poné cuántos maples llegaron');
    const recibidos = cantidad(dto.recibidos, 'maples');
    await this.guardar('recibir_huevos', { p_pase: pase.id, p_usuario: quien.sub, p_recibidos: recibidos });
    const faltan = Number(pase.maples) - recibidos;
    if (faltan > 0) await this.avisarFaltante(pase, recibidos, faltan);
    return { ok: true, faltan };
  }

  async deshacerRecepcion(id: string, quien: Usuario) {
    const pase = await this.paseDeSuSucursal(id, quien);
    await this.guardar('deshacer_recepcion_huevos', { p_pase: pase.id, p_usuario: quien.sub, p_jefe: esJefe(quien) });
    return { ok: true };
  }

  /** 3. Fiambrería divide lo que recibió. Cuántos maples hay que abrir lo calcula la base. */
  async dividir(dto: DividirHuevosDto, quien: Usuario) {
    const { sucursal } = await this.sucursalPara(dto.sucursalId, this.conSesion(quien));
    if (!sucursal) throw new BadRequestException('Elegí la sucursal');
    return {
      id: await this.guardar('dividir_huevos', {
        p_sucursal: sucursal.id,
        p_usuario: quien.sub,
        p_enteros: cantidad(dto.enteros, 'maples enteros'),
        p_docenas: cantidad(dto.docenas, 'docenas'),
        p_medias: cantidad(dto.medias, 'medias docenas'),
        p_rotos: cantidad(dto.rotos, 'huevos rotos'),
      }),
    };
  }

  async deshacer(id: string, quien: Usuario) {
    this.conSesion(quien);
    await this.guardar('deshacer_huevos', { p_id: this.idDe(id), p_usuario: quien.sub, p_jefe: esJefe(quien) });
    return { ok: true };
  }

  // ---------------------------------------------------------------- ayudas

  private conSesion(quien: Usuario): Usuario {
    if (!quien.sub) throw new ForbiddenException('Volvé a entrar al sistema');
    return quien;
  }

  private idDe(id: string): string {
    if (!esId(id)) throw new BadRequestException('No encontré esa anotación');
    return id;
  }

  private async guardar(funcion: string, datos: Record<string, unknown>) {
    const { data, error } = await this.db.rpc(funcion, datos);
    if (error) {
      const texto = porQueNoSePudo(error.message);
      if (texto.startsWith('No se pudo guardar')) this.log.warn(`${funcion}: ${error.message}`);
      throw new BadRequestException(texto);
    }
    return data;
  }

  private async paseDeSuSucursal(id: string, quien: Usuario) {
    this.conSesion(quien);
    const { data, error } = await this.db.from('huevos_pases').select('id, sucursal_id, cajones, maples, pasado_por').eq('id', this.idDe(id)).maybeSingle();
    if (error) throw new BadRequestException('No pude leer ese pase. Probá de nuevo.');
    if (!data) throw new BadRequestException('No encontré ese pase');
    const pase = data as any;
    const suyas = await this.sucursalesDe(quien);
    if (!suyas.some((s) => s.id === pase.sucursal_id)) throw new ForbiddenException('Esos huevos son de otra sucursal');
    return pase;
  }

  // El aviso no puede frenar la recepción, que ya quedó anotada.
  private async avisarFaltante(pase: any, recibidos: number, faltan: number) {
    try {
      const { error } = await this.db.from('alertas_internas').insert({
        para_usuario: pase.pasado_por,
        tipo: 'huevos',
        titulo: `Huevos: ${faltan === 1 ? 'falta' : 'faltan'} ${cuantos(faltan, 'maple')}`,
        detalle: `Pasaste ${cuantos(Number(pase.maples), 'maple')} a fiambrería.\nRecibieron ${cuantos(recibidos, 'maple')}.`,
        referencia: { link: '/huevos' },
      });
      if (error) throw new Error(error.message);
    } catch (e) {
      this.log.warn(`no salió el aviso de maples faltantes: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
