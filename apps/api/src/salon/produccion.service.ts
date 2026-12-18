import { BadRequestException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';

// SALÓN › «PRODUCCIÓN» (Juan Pablo, 18/12/2026: «me faltaría agregarlo de picadas, sándwich
// de miga, picadas chicas, grandes, para que las chicas ingresen… que sea más fácil, porque si
// no yo tengo que entrar ahora por remito y todo»).
// Lo que se hace en ODB (productos.produccion_propia) se suma al stock con + y −, sin remito
// ni proveedor. Quién y cuándo queda anotado; quien lo cargó lo deshace el mismo día y el
// dueño o el gerente, siempre. Las cuentas y el stock van juntos en la base
// (db/migracion-produccion-propia.sql): o se anota todo o nada.

type Usuario = { sub?: string; rol?: string };
export type AnotarProduccionDto = { sucursalId?: string; items?: { productoId?: string; cantidad?: number | string }[] };

const ULTIMAS = 40;
const MAXIMO = 500;
const ABIERTOS = ['recibido', 'pagado', 'en_preparacion', 'listo', 'en_camino'];
const diaDe = (cuando: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(cuando));
const esJefe = (u: Usuario) => u.rol === 'dueno' || u.rol === 'gerente';
const esId = (v: unknown) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v ?? ''));

/** «Picadas», «Sándwiches de miga»: cómo se agrupan en la pantalla. */
export function grupoDe(nombre: string): string {
  if (/miga/i.test(nombre)) return 'Sándwiches de miga';
  if (/picada/i.test(nombre)) return 'Picadas';
  return 'Otros';
}
const ORDEN_GRUPOS = ['Picadas', 'Sándwiches de miga', 'Otros'];
/** «x4», «x 10», «x 12»: los de miga van de menor a mayor, no por orden alfabético. */
const tamanoDe = (nombre: string) => Number(/\bx\s*(\d+)/i.exec(nombre)?.[1] ?? 0);
export function enOrden<T extends { nombre: string }>(lista: T[]): T[] {
  return [...lista].sort((a, b) =>
    ORDEN_GRUPOS.indexOf(grupoDe(a.nombre)) - ORDEN_GRUPOS.indexOf(grupoDe(b.nombre))
    || tamanoDe(a.nombre) - tamanoDe(b.nombre)
    || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Lo que la base dice a propósito se muestra tal cual; el resto, en castellano. */
export function porQueNoSePudo(mensaje: string): string {
  if (/Stock insuficiente/i.test(mensaje)) return 'No alcanza el stock para hacer eso. Revisá las cantidades.';
  return /^(Volvé|Elegí|Poné|Son demasiados|Revisá|Eso no es|No encontré|Esa carga|Solo la|Es de otro día|No se puede deshacer)/.test(mensaje)
    ? mensaje
    : 'No se pudo guardar. Probá de nuevo.';
}

@Injectable()
export class ProduccionService {
  private readonly log = new Logger(ProduccionService.name);

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  /** Dónde puede cargar: en su sucursal si tiene una fija; el dueño y el gerente, en todas. */
  private async sucursalesDe(quien: Usuario): Promise<{ id: string; nombre: string }[]> {
    const [sucursales, suya] = await Promise.all([
      this.db.from('sucursales').select('id, nombre').eq('activa', true).order('nombre'),
      esJefe(quien) ? Promise.resolve({ data: [], error: null }) : this.db.from('usuarios').select('sucursal_id').eq('id', quien.sub ?? ''),
    ]);
    // sin poder leer dónde trabaja no se abre a todas: se vuelve a probar
    if (sucursales.error || suya.error) throw new BadRequestException('No pude leer las sucursales. Probá de nuevo.');
    const fija = ((suya.data ?? []) as { sucursal_id: string | null }[])[0]?.sucursal_id ?? null;
    return ((sucursales.data ?? []) as any[]).filter((s) => !fija || s.id === fija).map((s) => ({ id: s.id, nombre: s.nombre }));
  }

  private async sucursalPara(sucursalId: string | undefined, quien: Usuario) {
    const sucursales = await this.sucursalesDe(quien);
    const una = sucursalId ? sucursales.find((s) => s.id === sucursalId) : sucursales.length === 1 ? sucursales[0] : null;
    if (sucursalId && !una) throw new ForbiddenException('Esa sucursal no es la tuya');
    return { sucursales, sucursal: una ?? null };
  }

  async ver(sucursalId: string | undefined, quien: Usuario) {
    const { sucursales, sucursal } = await this.sucursalPara(sucursalId, quien);
    if (!sucursal) return { sucursales, sucursalId: null };

    const productos = await this.db.from('productos').select('id, nombre').eq('produccion_propia', true).eq('activo', true);
    if (productos.error) throw new BadRequestException('No pude leer los productos. Probá de nuevo.');
    const lista = enOrden((productos.data ?? []) as { id: string; nombre: string }[]);
    const ids = lista.map((p) => p.id);

    const [stock, pedidos, cargas] = await Promise.all([
      ids.length ? this.db.from('stock').select('producto_id, cantidad').eq('sucursal_id', sucursal.id).in('producto_id', ids) : Promise.resolve({ data: [], error: null }),
      // lo que piden los pedidos abiertos: para saber cuántas hay que hacer
      ids.length
        ? this.db.from('pedidos_items').select('producto_id, cantidad, pedidos!inner(sucursal_id, estado)')
          .eq('pedidos.sucursal_id', sucursal.id).in('pedidos.estado', ABIERTOS).in('producto_id', ids)
        : Promise.resolve({ data: [], error: null }),
      this.db.from('produccion_propia_cargas')
        .select('id, producto_id, cantidad, creado_en, usuario_id, deshecho_en, producto:productos(nombre), usuario:usuarios!produccion_propia_cargas_usuario_id_fkey(nombre), deshizo:usuarios!produccion_propia_cargas_deshecho_por_fkey(nombre)')
        .eq('sucursal_id', sucursal.id).order('creado_en', { ascending: false }).limit(ULTIMAS),
    ]);
    if (stock.error || pedidos.error || cargas.error) throw new BadRequestException('No pude leer la producción. Probá de nuevo.');

    const hay = new Map<string, number>();
    for (const s of (stock.data ?? []) as any[]) hay.set(s.producto_id, Number(s.cantidad));
    const piden = new Map<string, number>();
    for (const i of (pedidos.data ?? []) as any[]) piden.set(i.producto_id, (piden.get(i.producto_id) ?? 0) + Number(i.cantidad));

    const hoy = diaDe(Date.now());
    const filas = (cargas.data ?? []) as any[];
    return {
      sucursales,
      sucursalId: sucursal.id,
      sucursal: sucursal.nombre,
      productos: lista.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        grupo: grupoDe(p.nombre),
        // con stock negativo de una carga vieja se muestra 0: no se puede tener menos que nada
        hay: Math.max(0, hay.get(p.id) ?? 0),
        enPedidos: piden.get(p.id) ?? 0,
      })),
      hoy: filas.filter((c) => !c.deshecho_en && diaDe(c.creado_en) === hoy).reduce((t, c) => t + Number(c.cantidad), 0),
      cargas: filas.map((c) => ({
        id: c.id,
        producto: c.producto?.nombre ?? 'Producto',
        cantidad: Number(c.cantidad),
        quien: c.usuario?.nombre ?? null,
        cuando: c.creado_en,
        deshecho: !!c.deshecho_en,
        deshizo: c.deshizo?.nombre ?? null,
        puedeDeshacer: !c.deshecho_en && (esJefe(quien) || (c.usuario_id === quien.sub && diaDe(c.creado_en) === hoy)),
      })),
    };
  }

  /** Suma al stock lo que se hizo. Lo que viene en 0 no se manda. */
  async anotar(dto: AnotarProduccionDto, quien: Usuario) {
    this.conSesion(quien);
    if (!Array.isArray(dto.items)) throw new BadRequestException('Poné cuánto hicieron');
    const items: { productoId: string; cantidad: number }[] = [];
    for (const i of dto.items) {
      const cantidad = i?.cantidad == null || i.cantidad === '' ? 0 : Number(i.cantidad);
      if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > MAXIMO) throw new BadRequestException(`Revisá las cantidades: van de 1 a ${MAXIMO}, sin decimales`);
      if (!cantidad) continue;
      if (!esId(i?.productoId)) throw new BadRequestException('Revisá lo que cargaste');
      items.push({ productoId: String(i!.productoId), cantidad });
    }
    if (!items.length) throw new BadRequestException('Poné cuánto hicieron');
    const { sucursal } = await this.sucursalPara(dto.sucursalId, quien);
    if (!sucursal) throw new BadRequestException('Elegí la sucursal');
    const renglones = await this.guardar('anotar_produccion', { p_sucursal: sucursal.id, p_usuario: quien.sub, p_items: items });
    return { ok: true, renglones: Number(renglones), unidades: items.reduce((t, i) => t + i.cantidad, 0) };
  }

  async deshacer(id: string, quien: Usuario) {
    this.conSesion(quien);
    if (!esId(id)) throw new BadRequestException('No encontré esa carga');
    await this.guardar('deshacer_produccion', { p_id: id, p_usuario: quien.sub, p_jefe: esJefe(quien) });
    return { ok: true };
  }

  // ---------------------------------------------------------------- ayudas

  private conSesion(quien: Usuario): Usuario {
    if (!quien.sub) throw new ForbiddenException('Volvé a entrar al sistema');
    return quien;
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
}
