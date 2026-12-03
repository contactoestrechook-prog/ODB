import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { rolesDe } from '../auth/roles';
import {
  errorEnPalabras,
  hoyEnBuenosAires,
  leerRetiro,
  rangoDelPeriodo,
  totalesPorSocio,
  type RetiroVisto,
} from './retiros-socios';

const CAMPOS = `id, creado_en, nota, total_costo, total_precio, anulado_en, motivo_anulacion, socio_id,
  socio:usuarios!retiros_socios_socio_id_fkey(nombre),
  sucursal:sucursales(id, nombre),
  autor:usuarios!retiros_socios_creado_por_fkey(nombre),
  anulador:usuarios!retiros_socios_anulado_por_fkey(nombre),
  items:retiros_socios_items(id, cantidad, costo_unitario, precio_unitario, producto:productos(id, sku, nombre, vendido_por_peso))`;

// Retiro de mercadería de los socios (3/12/2026). Ver retiros-socios.ts y db/migracion-retiro-socios.sql.
@Injectable()
export class RetirosSociosService {
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  private minorista: string | null = null;
  /** La lista de góndola (Minorista): el precio de referencia de lo que se llevó. */
  private async listaMinorista(): Promise<string> {
    if (this.minorista) return this.minorista;
    const { data } = await this.db.from('listas_precios').select('id').eq('nombre', 'Minorista').maybeSingle();
    // sin la lista, ningún precio (no se guarda: la próxima vez se vuelve a buscar)
    if (!data?.id) return '00000000-0000-0000-0000-000000000000';
    this.minorista = String(data.id);
    return this.minorista;
  }

  /** Quiénes son los socios (usuarios activos con es_socio). */
  async socios() {
    const { data, error } = await this.db.from('usuarios').select('id, nombre').eq('es_socio', true).eq('activo', true).order('nombre');
    if (error) throw new BadRequestException(error.message);
    return ((data ?? []) as any[]).map((u) => ({ id: String(u.id), nombre: String(u.nombre ?? '') }));
  }

  private paraPantalla(r: any) {
    const items = ((r.items ?? []) as any[])
      .map((i) => ({
        id: Number(i.id),
        sku: i.producto?.sku ?? null,
        nombre: String(i.producto?.nombre ?? ''),
        porPeso: !!i.producto?.vendido_por_peso,
        cantidad: Number(i.cantidad),
        costo: Number(i.costo_unitario ?? 0),
        precio: i.precio_unitario == null ? null : Number(i.precio_unitario),
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return {
      id: Number(r.id),
      creadoEn: r.creado_en as string,
      socioId: String(r.socio_id),
      socioNombre: String(r.socio?.nombre ?? ''),
      sucursal: r.sucursal?.nombre ?? null,
      nota: r.nota ?? null,
      totalCosto: Number(r.total_costo ?? 0),
      totalPrecio: Number(r.total_precio ?? 0),
      anotadoPor: r.autor?.nombre ?? null,
      anulado: !!r.anulado_en,
      anuladoEn: r.anulado_en ?? null,
      anuladoPor: r.anulador?.nombre ?? null,
      motivoAnulacion: r.motivo_anulacion ?? null,
      items,
    };
  }

  /** La pantalla: los socios, cuánto se llevó cada uno en el período y cada retiro. */
  async listar(periodoPedido: unknown, usuario: any) {
    const { periodo, desde, hasta } = rangoDelPeriodo(periodoPedido, hoyEnBuenosAires());
    let q = this.db.from('retiros_socios').select(CAMPOS).order('creado_en', { ascending: false }).limit(500);
    if (desde) q = q.gte('creado_en', desde);
    if (hasta) q = q.lt('creado_en', hasta);
    const [{ data, error }, socios] = await Promise.all([q, this.socios()]);
    if (error) throw new BadRequestException(error.message);
    const retiros = ((data ?? []) as any[]).map((r) => this.paraPantalla(r));
    const vistos: RetiroVisto[] = retiros.map((r) => ({ ...r, items: r.items }));
    return {
      periodo,
      socios,
      resumen: totalesPorSocio(socios, vistos),
      retiros,
      // anular devuelve el stock y tacha el retiro: solo un dueño
      puedeAnular: rolesDe(usuario).includes('dueno'),
    };
  }

  /** El buscador del formulario: lo más parecido primero, con costo, precio de góndola y stock en la sucursal. */
  async buscarProductos(q: string, sucursalId?: string | null) {
    const texto = String(q ?? '').trim();
    if (texto.length < 2) return [];
    const { data, error } = await this.db.rpc('buscar_productos', { p_q: texto, p_solo_activos: true });
    if (error) throw new BadRequestException(error.message);
    const ids = ((data ?? []) as any[])
      .sort((a, b) => Number(a.nivel) - Number(b.nivel) || Number(b.en_nombre) - Number(a.en_nombre) || Number(b.parecido) - Number(a.parecido))
      .slice(0, 20)
      .map((r) => String(r.producto_id));
    if (!ids.length) return [];
    const [{ data: prods }, { data: precios }, stockRes] = await Promise.all([
      this.db.from('productos').select('id, sku, nombre, costo, vendido_por_peso').in('id', ids),
      this.db
        .from('precios')
        .select('producto_id, precio, vigente_desde')
        .eq('lista_id', await this.listaMinorista())
        .in('producto_id', ids)
        .lte('vigente_desde', new Date().toISOString())
        .order('vigente_desde', { ascending: false }),
      sucursalId
        ? this.db.from('stock').select('producto_id, cantidad').eq('sucursal_id', sucursalId).in('producto_id', ids)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const precio = new Map<string, number>();
    for (const p of (precios ?? []) as any[]) if (!precio.has(p.producto_id)) precio.set(p.producto_id, Number(p.precio));
    const stock = new Map<string, number>(((stockRes.data ?? []) as any[]).map((s) => [String(s.producto_id), Number(s.cantidad ?? 0)]));
    const porId = new Map(((prods ?? []) as any[]).map((p) => [String(p.id), p]));
    return ids
      .filter((id) => porId.has(id))
      .map((id) => {
        const p = porId.get(id);
        return {
          productoId: id,
          sku: p.sku ?? null,
          nombre: String(p.nombre ?? ''),
          costo: Number(p.costo ?? 0),
          precio: precio.get(id) ?? null,
          stock: sucursalId ? stock.get(id) ?? 0 : null,
          porPeso: !!p.vendido_por_peso,
        };
      });
  }

  async registrar(dto: unknown, usuarioId?: string) {
    const r = leerRetiro(dto);
    if (typeof r === 'string') throw new BadRequestException(r);
    const { data, error } = await this.db.rpc('registrar_retiro_socio', {
      p_socio: r.socioId,
      p_sucursal: r.sucursalId,
      p_items: r.items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
      p_nota: r.nota,
      p_usuario: usuarioId ?? null,
    });
    if (error) throw new BadRequestException(errorEnPalabras(error.message));
    return data;
  }

  async anular(id: unknown, motivo: unknown, usuarioId?: string) {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('Ese retiro no existe');
    const texto = String(motivo ?? '').trim().slice(0, 300);
    if (!texto) throw new BadRequestException('Escribí por qué se anula');
    const { data, error } = await this.db.rpc('anular_retiro_socio', { p_retiro: n, p_usuario: usuarioId ?? null, p_motivo: texto });
    if (error) throw new BadRequestException(errorEnPalabras(error.message));
    return data;
  }
}
