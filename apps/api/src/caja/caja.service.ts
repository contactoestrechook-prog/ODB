import { BadRequestException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase.provider';
import { contarNotasYReimpresiones } from '../ventas/notas-venta.service';
import { FrenoDePin, frenoDePin, registrarPinErrado } from '../comun/freno-pin';
import { agruparPorMedio, etiquetaPago } from './cierre';
import { UUID, frenarSiEsCorte } from '../ventas/venta-segura';

// Lo que puede autorizar un encargado (Juan Pablo, 1/12/2026: «pin autorizante de
// encargado» para el precio de la góndola y «pin supervisor no del dueño» para anular).
// Descuentos, devoluciones, stock y compras siguen pidiendo gerente o dueño.
export const PERMISO_ENCARGADO = 'encargado_caja';
export type ParaEncargado = 'anular' | 'precio_gondola';
// La góndola queda atada al producto y al precio: puede durar el turno sin riesgo y no
// hace perder una venta si se corta la red entre el PIN y el cobro.
const HORAS_GONDOLA = 12;

// CAJAS CON LLAVE (Leandro, 3/12/2026: la Caja Administración «la tiene que abrir
// Jaqueline, Juan, Ana, Romina»). Una caja con `cajas.permiso` la ven, la abren, la
// cierran y le cargan movimientos SOLO las personas que tienen ese permiso en
// usuarios.permisos: ni el rol de dueño alcanza. Una caja sin permiso sigue como siempre.
export const PERMISO_CAJA_ADMINISTRACION = 'caja_administracion';
export function puedeUsarCaja(caja: { permiso?: string | null } | null | undefined, permisos: readonly string[]): boolean {
  const llave = String(caja?.permiso ?? '').trim();
  return !llave || permisos.includes(llave);
}

const pesos = (n: unknown) => `$${Math.round(Math.abs(Number(n) || 0)).toLocaleString('es-AR')}`;

// LA CAJA NUNCA QUEDA EN NEGATIVO (Leandro, 3/12/2026: «en la caja no tienen que poder hacer
// retiros si la caja esta en 0 o permitir que la caja quede en negativo»). Lo frena la base en
// cada retiro (caja_movimiento_sin_negativo); esto es el mismo mensaje para lo que se mira antes.
export function mensajeSinEfectivo(hay: number, sale: number, para: 'retirar' | 'devolver' = 'retirar'): string | null {
  const h = Math.round((Number(hay) || 0) * 100) / 100;
  const s = Math.round((Number(sale) || 0) * 100) / 100;
  if (s <= h && h > 0) return null;
  if (para === 'devolver') return `En la caja hay ${pesos(Math.max(h, 0))} en efectivo: no alcanza para devolver ${pesos(s)} en efectivo. Devolvelo por otro medio.`;
  return h <= 0 ? `En la caja hay ${pesos(0)} en efectivo: no se puede retirar` : `En la caja hay ${pesos(h)} en efectivo: no se puede retirar ${pesos(s)}, la caja quedaría en negativo`;
}

// El aviso de un cierre con diferencia: "Caja 1 (Saint Thomas) cerró con un
// faltante de $3.200". Suelto para poder probarlo sin base.
export function textoDiferenciaCaja(d: {
  caja: string; sucursal?: string | null; cerro: string; cajero?: string | null;
  diferencia: number; esperado?: number | null; contado?: number | null;
  // los dólares del cajón (3/12/2026), cuando en el turno entraron dólares
  dolares?: { esperado?: number | null; contado?: number | null; diferencia?: number | null } | null;
}): { titulo: string; detalle: string } {
  const donde = `${d.caja}${d.sucursal ? ` (${d.sucursal})` : ''}`;
  const enPesos = Math.round((Number(d.diferencia) || 0) * 100) !== 0;
  const difUsd = Number(d.dolares?.diferencia ?? 0) || 0;
  const enDolares = Math.round(difUsd * 100) !== 0;
  const cuanto = (dif: number, texto: string) => `${dif < 0 ? 'un faltante' : 'un sobrante'} de ${texto}`;
  const titulo = `${donde} cerró con ${[
    enPesos ? cuanto(d.diferencia, pesos(d.diferencia)) : null,
    enDolares ? cuanto(difUsd, dolares(Math.abs(difUsd))) : null,
  ].filter(Boolean).join(' y ') || cuanto(d.diferencia, pesos(d.diferencia))}`;
  const partes = [
    `Cerró ${d.cerro}${d.cajero && d.cajero !== d.cerro ? ` (la caja era de ${d.cajero})` : ''}.`,
    d.esperado != null && d.contado != null ? `Tenía que haber ${pesos(d.esperado)} y se contaron ${pesos(d.contado)}.` : null,
    enDolares && d.dolares?.esperado != null && d.dolares?.contado != null
      ? `En dólares tenía que haber ${dolares(d.dolares.esperado)} y se contaron ${dolares(d.dolares.contado)}.` : null,
    'El detalle está en Cierres → Diferencias.',
  ].filter(Boolean);
  return { titulo, detalle: partes.join(' ') };
}

/** «US$ 100», «US$ 12,50», «−US$ 20» */
export function dolares(n: number): string {
  const v = Math.round(Math.abs(Number(n) || 0) * 100) / 100;
  const txt = v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return `${Number(n) < 0 ? '−' : ''}US$ ${txt}`;
}

@Injectable()
export class CajaService {
  private readonly log = new Logger(CajaService.name);

  // el freno de PIN errados (uno solo para todo el API; las pruebas ponen uno propio)
  freno: FrenoDePin = frenoDePin;

  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  // ---- Modo prueba de la caja (22/10/2026, provisorio) ----
  // Dos días cobrando en paralelo con el sistema viejo, que es el que factura: con
  // el interruptor prendido las ventas de esa sucursal se registran (entran al
  // arqueo y mueven stock) pero no van a ARCA. Ver db/migracion-caja-modo-prueba.sql.
  // Si la migración no está aplicada, todo queda apagado (la caja sigue como siempre).
  async modoPrueba(): Promise<Record<string, boolean>> {
    const { data, error } = await this.db.from('sucursales').select('id, caja_modo_prueba');
    if (error) return {};
    return Object.fromEntries((data ?? []).map((s: any) => [s.id, s.caja_modo_prueba === true]));
  }

  async cambiarModoPrueba(sucursalId: string, activo: boolean, usuarioId?: string) {
    if (!sucursalId) throw new BadRequestException('Falta la sucursal');
    const { data, error } = await this.db
      .from('sucursales').update({ caja_modo_prueba: activo === true }).eq('id', sucursalId).select('id, nombre').maybeSingle();
    if (error) throw new BadRequestException('El modo prueba todavía no está disponible en la base');
    if (!data) throw new BadRequestException('No existe la sucursal');
    await this.db.from('auditoria').insert({
      usuario_id: usuarioId ?? null, accion: activo ? 'caja_modo_prueba_on' : 'caja_modo_prueba_off',
      entidad: 'sucursales', entidad_id: sucursalId, datos_despues: { caja_modo_prueba: activo === true },
    });
    return { sucursalId, activo: activo === true };
  }

  // Lo que la persona tiene además de su rol. Si la lectura falla o está dada de baja,
  // nada: una caja con llave queda cerrada, nunca abierta de más.
  private async permisosDe(usuarioId?: string | null): Promise<string[]> {
    const id = String(usuarioId ?? '').trim();
    if (!id) return [];
    const { data, error } = await this.db.from('usuarios').select('permisos, activo').eq('id', id).maybeSingle();
    if (error || !data || (data as any).activo === false) return [];
    const permisos = (data as any).permisos;
    return Array.isArray(permisos) ? permisos.map(String) : [];
  }

  private async exigirCaja(caja: { nombre?: string | null; permiso?: string | null } | null | undefined, ...usuarios: (string | null | undefined)[]) {
    if (!String(caja?.permiso ?? '').trim()) return;
    for (const u of new Set(usuarios)) {
      if (!puedeUsarCaja(caja, await this.permisosDe(u))) {
        throw new ForbiddenException(`La ${caja?.nombre ?? 'caja'} la usan solo las personas habilitadas`);
      }
    }
  }

  // usuarioId: quien pide la lista. Las cajas con llave solo le aparecen a quien la tiene.
  async cajas(usuarioId?: string) {
    const { data: todas, error } = await this.db
      .from('cajas')
      .select('id, nombre, permiso, sucursal:sucursales(id, nombre)')
      .order('nombre');
    if (error) throw new BadRequestException(error.message);
    const conLlave = (todas ?? []).some((c: any) => String(c.permiso ?? '').trim());
    const permisos = conLlave ? await this.permisosDe(usuarioId) : [];
    const data = (todas ?? []).filter((c: any) => puedeUsarCaja(c, permisos));

    const { data: abiertas } = await this.db
      .from('sesiones_caja')
      .select('id, caja_id, monto_inicial, abierta_en, usuario:usuarios!sesiones_caja_usuario_id_fkey(nombre)')
      .is('cerrada_en', null);
    const porCaja = new Map((abiertas ?? []).map((s: any) => [s.caja_id, s]));
    return (data ?? []).map((c: any) => ({ ...c, sesionAbierta: porCaja.get(c.id) ?? null }));
  }

  // usuarioId: a nombre de quién queda el turno; actorId: quien la abre (gerencia puede
  // abrirla a nombre de otro). Con una caja con llave, los dos tienen que tenerla.
  async abrir(cajaId: string, montoInicial: number, usuarioId: string, actorId?: string) {
    const { data: caja } = await this.db.from('cajas').select('nombre, permiso').eq('id', cajaId).maybeSingle();
    await this.exigirCaja(caja as any, usuarioId, actorId ?? usuarioId);
    const { data, error } = await this.db.rpc('abrir_sesion_caja', {
      p_caja: cajaId,
      p_usuario: usuarioId,
      p_monto_inicial: montoInicial,
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { sesionId: data };
  }

  // usuarioId/rol: un cajero solo puede cerrar SU sesión; gerencia cierra cualquiera.
  // dolaresContados: los dólares del cajón, contados aparte (la base lo pide si en el turno entraron)
  async cerrar(sesionId: string, montoCierre: number, usuarioId?: string, rol?: string, dolaresContados?: number) {
    const { data: deLaCaja } = await this.db.from('sesiones_caja').select('caja:cajas(nombre, permiso)').eq('id', sesionId).maybeSingle();
    await this.exigirCaja((deLaCaja as any)?.caja, usuarioId);
    if (rol === 'cajero') {
      const { data: sesion } = await this.db
        .from('sesiones_caja')
        .select('usuario_id')
        .eq('id', sesionId)
        .maybeSingle();
      if (!sesion) throw new BadRequestException('No existe la sesión de caja');
      if (sesion.usuario_id !== usuarioId) {
        throw new BadRequestException('Solo podés cerrar tu propia caja (pedile a un supervisor para cerrar la de otro)');
      }
    }
    if (dolaresContados !== undefined && !(Number.isFinite(dolaresContados) && dolaresContados >= 0)) {
      throw new BadRequestException('Los dólares contados tienen que ser un número (0 si no hay)');
    }
    const { data, error } = await this.db.rpc('cerrar_sesion_caja', {
      p_sesion: sesionId,
      p_monto_cierre: montoCierre,
      ...(dolaresContados !== undefined ? { p_contado_usd: dolaresContados } : {}),
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));

    // Quién cerró: cerrar_sesion_caja no lo recibe y la columna quedaba vacía
    // siempre (cuando cierra un supervisor, no es el cajero de la sesión). La
    // caja ya está cerrada: si esto falla se registra, pero no se le tira un
    // error al cajero (reintentar diría "la sesión ya está cerrada").
    if (usuarioId) {
      const { error: errCierre } = await this.db
        .from('sesiones_caja')
        .update({ cerrada_por: usuarioId })
        .eq('id', sesionId)
        .is('cerrada_por', null);
      if (errCierre) this.log.warn(`no pude guardar quién cerró la sesión ${sesionId}: ${errCierre.message}`);
    }

    const diferencia = Number((data as any)?.diferencia ?? 0);
    const difUsd = Number((data as any)?.dolares?.diferencia ?? 0);
    if ((Number.isFinite(diferencia) && Math.round(diferencia * 100) !== 0) || (Number.isFinite(difUsd) && Math.round(difUsd * 100) !== 0)) {
      await this.avisarDiferencia(sesionId, data as any, usuarioId).catch((e) =>
        this.log.warn(`aviso de diferencia de caja ${sesionId} no salió: ${e instanceof Error ? e.message : e}`),
      );
    }
    return data;
  }

  // Un cierre con faltante o sobrante va a la campanita de la dirección (sin
  // destinatario: la ven dueños y gerentes) con la caja, el monto y quién cerró.
  private async avisarDiferencia(sesionId: string, arqueo: { diferencia?: number; esperado?: number; contado?: number; dolares?: { esperado?: number; contado?: number | null; diferencia?: number | null } | null }, usuarioId?: string) {
    const [{ data: sesion }, { data: quien }] = await Promise.all([
      this.db
        .from('sesiones_caja')
        .select('caja:cajas(nombre, sucursal:sucursales(nombre)), usuario:usuarios!sesiones_caja_usuario_id_fkey(nombre)')
        .eq('id', sesionId)
        .maybeSingle(),
      usuarioId ? this.db.from('usuarios').select('nombre').eq('id', usuarioId).maybeSingle() : Promise.resolve({ data: null as any }),
    ]);
    const s = (sesion ?? {}) as any;
    const caja = s.caja?.nombre ?? 'Caja';
    const sucursal = s.caja?.sucursal?.nombre;
    const cerro = (quien as any)?.nombre ?? 'alguien sin identificar';
    const cajero = s.usuario?.nombre;
    const { titulo, detalle } = textoDiferenciaCaja({
      caja, sucursal, cerro, cajero,
      diferencia: Number(arqueo.diferencia ?? 0),
      esperado: arqueo.esperado,
      contado: arqueo.contado,
      dolares: arqueo.dolares ?? null,
    });
    const { error } = await this.db.from('alertas_internas').insert({
      para_usuario: null,
      tipo: 'caja_diferencia',
      titulo,
      detalle,
      referencia: {
        sesionId, diferencia: Number(arqueo.diferencia ?? 0),
        ...(arqueo.dolares?.diferencia ? { diferenciaUsd: Number(arqueo.dolares.diferencia) } : {}),
        link: '/cierres',
      },
    });
    if (error) throw new Error(error.message);
  }

  // Ingresos/retiros de efectivo de la sesión (cambio, retiro a tesorería,
  // reintegro de devolución). Entran al arqueo de cerrar_sesion_caja.
  async registrarMovimiento(dto: { sesionId: string; tipo: 'ingreso' | 'egreso'; monto: number; motivo: string }, usuarioId?: string) {
    if (!['ingreso', 'egreso'].includes(dto.tipo)) throw new BadRequestException('Tipo inválido');
    if (!(Number(dto.monto) > 0)) throw new BadRequestException('El monto debe ser mayor a cero');
    if (!dto.motivo?.trim()) throw new BadRequestException('Indicá el motivo del movimiento');
    const { data: sesion } = await this.db.from('sesiones_caja').select('id, cerrada_en, caja:cajas(nombre, permiso)').eq('id', dto.sesionId).maybeSingle();
    if (!sesion) throw new BadRequestException('No existe la sesión de caja');
    if (sesion.cerrada_en) throw new BadRequestException('La sesión ya está cerrada');
    await this.exigirCaja((sesion as any).caja, usuarioId);
    const { data, error } = await this.db
      .from('caja_movimientos')
      .insert({ sesion_id: dto.sesionId, tipo: dto.tipo, monto: Number(dto.monto), motivo: dto.motivo.trim(), usuario_id: usuarioId ?? null })
      .select('id')
      .single();
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return { id: data.id };
  }

  /** Lo que hay en efectivo en el turno: lo mismo que espera el arqueo del cierre (efectivo_en_caja). */
  async efectivoEnCaja(sesionId: string): Promise<number> {
    if (!sesionId) throw new BadRequestException('Falta la sesión de caja');
    const { data, error } = await this.db.rpc('efectivo_en_caja', { p_sesion: sesionId });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    return Math.round((Number(data) || 0) * 100) / 100;
  }

  async movimientos(sesionId: string) {
    const { data, error } = await this.db
      .from('caja_movimientos')
      .select('id, tipo, monto, motivo, creado_en, usuario:usuarios(nombre)')
      .eq('sesion_id', sesionId)
      .order('creado_en', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // PIN de supervisor (gerente/dueño): autoriza descuentos y devoluciones en caja.
  // Devuelve un token opaco de un solo uso (no el usuarioId): así el cajero no
  // puede reusar ni inventar una autorización sin volver a teclear el PIN.
  // solicitanteId: quien pide la autorización (el usuario logueado). Con 5 PIN
  // errados seguidos queda frenado 15 minutos (comun/freno-pin.ts).
  async autorizar(pin: string, solicitanteId?: string) {
    const quien = solicitanteId ?? 'sin-usuario';
    this.freno.revisar(quien);
    const { data, error } = await this.db.rpc('verificar_pin_supervisor', { p_pin: pin ?? '' }).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) {
      const frenado = this.freno.errado(quien);
      await registrarPinErrado(this.db, solicitanteId, 'caja', frenado);
      throw new BadRequestException('PIN incorrecto');
    }
    this.freno.acerto(quien);
    const s = data as any;
    const { data: fila, error: errorToken } = await this.db
      .from('autorizaciones_caja')
      .insert({ usuario_id: s.id, rol: s.rol })
      .select('id')
      .single();
    if (errorToken) throw new BadRequestException(errorToken.message);
    return { token: fila.id, nombre: s.nombre, rol: s.rol };
  }

  // Consume el token emitido por autorizar(): un solo uso, con vencimiento, y
  // atómico (el UPDATE con `usado_en is null` hace que una segunda consulta
  // concurrente con el mismo token ya no matchee ninguna fila). Nunca aceptar
  // un usuarioId de autorización que venga directo del cliente.
  async consumirAutorizacion(token?: string): Promise<{ usuarioId: string; nombre: string; rol: string } | null> {
    if (!token) return null;
    const { data, error } = await this.db
      .from('autorizaciones_caja')
      .update({ usado_en: new Date().toISOString() })
      .eq('id', token)
      .is('para', null) // la de un encargado no sirve para otra cosa
      .is('usado_en', null)
      .gt('expira_en', new Date().toISOString())
      .select('usuario_id, usuario:usuarios!autorizaciones_caja_usuario_id_fkey(nombre, rol)')
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException('Autorización de supervisor inválida, vencida o ya utilizada');
    const fila = data as any;
    return { usuarioId: fila.usuario_id, nombre: fila.usuario?.nombre, rol: fila.usuario?.rol };
  }

  // ---- EL PIN DEL ENCARGADO (1/12/2026) ----
  // Vale para UNA cosa: ese ticket, o ese producto a ese precio. El del dueño no entra
  // («no del dueño»): el dueño anula con su propio usuario.
  async autorizarEncargado(
    pin: string,
    solicitanteId: string | undefined,
    para: ParaEncargado,
    datos: { ventaId?: string; sku?: string; precio?: number },
  ) {
    let atado: Record<string, unknown>;
    if (para === 'anular') {
      if (!UUID.test(String(datos?.ventaId ?? ''))) throw new BadRequestException('Elegí el ticket que se anula');
      atado = { ventaId: String(datos.ventaId).toLowerCase() };
    } else if (para === 'precio_gondola') {
      const precio = Math.round(Number(datos?.precio) * 100) / 100;
      if (!datos?.sku || !Number.isFinite(precio) || precio <= 0) throw new BadRequestException('Poné el precio que dice la góndola');
      atado = { sku: String(datos.sku), precio };
    } else {
      throw new BadRequestException('Eso no lo autoriza un encargado');
    }

    const quien = solicitanteId ?? 'sin-usuario';
    this.freno.revisar(quien);
    const { data, error } = await this.db.rpc('verificar_pin_encargado', { p_pin: pin ?? '' }).maybeSingle();
    frenarSiEsCorte(error);
    if (error) throw new BadRequestException(error.message);
    if (!data) {
      if (!(await this.hayEncargados())) {
        throw new BadRequestException('Todavía no hay ningún encargado con PIN. Lo carga un dueño en Usuarios.');
      }
      const frenado = this.freno.errado(quien);
      await registrarPinErrado(this.db, solicitanteId, 'caja', frenado);
      throw new BadRequestException('Ese PIN no es de un encargado');
    }
    this.freno.acerto(quien);
    const s = data as any;
    if (s.id === solicitanteId) throw new BadRequestException('Lo tiene que autorizar otra persona: tu propio PIN no alcanza');
    const { data: fila, error: errorToken } = await this.db
      .from('autorizaciones_caja')
      .insert({
        usuario_id: s.id, rol: s.rol, para, datos: atado,
        ...(para === 'precio_gondola' ? { expira_en: new Date(Date.now() + HORAS_GONDOLA * 3600_000).toISOString() } : {}),
      })
      .select('id')
      .single();
    frenarSiEsCorte(errorToken);
    if (errorToken) throw new BadRequestException(errorToken.message);
    return { token: fila.id, nombre: s.nombre };
  }

  private async hayEncargados(): Promise<boolean> {
    const { data, error } = await this.db.from('usuarios').select('rol, permisos, pin_firma').eq('activo', true);
    if (error) return true; // ante la duda, el mensaje de siempre
    return ((data ?? []) as any[]).some((u) => u.pin_firma != null && u.rol !== 'dueno'
      && (u.rol === 'gerente' || (Array.isArray(u.permisos) && u.permisos.map(String).includes(PERMISO_ENCARGADO))));
  }

  /** Usa la autorización de un encargado, una sola vez y solo para lo que se pidió. */
  async consumirEncargado(token: string | undefined, para: ParaEncargado): Promise<{ usuarioId: string; nombre: string; datos: any }> {
    const { data, error } = UUID.test(String(token ?? ''))
      ? await this.db
        .from('autorizaciones_caja')
        .update({ usado_en: new Date().toISOString() })
        .eq('id', token as string)
        .eq('para', para)
        .is('usado_en', null)
        .gt('expira_en', new Date().toISOString())
        .select('usuario_id, datos, usuario:usuarios!autorizaciones_caja_usuario_id_fkey(nombre)')
        .maybeSingle()
      : { data: null, error: null };
    frenarSiEsCorte(error);
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new BadRequestException('La autorización del encargado venció o ya se usó. Pedile el PIN de nuevo.');
    const f = data as any;
    return { usuarioId: f.usuario_id, nombre: f.usuario?.nombre, datos: f.datos ?? {} };
  }

  /** La venta no entró: las autorizaciones de góndola vuelven a servir para cobrarla. */
  async liberarEncargado(tokens: string[]) {
    if (!tokens.length) return;
    const { error } = await this.db.from('autorizaciones_caja').update({ usado_en: null }).in('id', tokens).eq('para', 'precio_gondola');
    if (error) this.log.warn(`no pude liberar ${tokens.length} autorizaciones de góndola: ${error.message}`);
  }

  // Cómo terminó (o cómo va) una sesión de caja: ventas, cada medio de pago,
  // arqueo de efectivo y movimientos. Sirve antes de cerrar (para saber qué
  // tendría que haber) y después (planilla de cierre, imprimible).
  async resumenSesion(sesionId: string, usuarioId?: string, rol?: string) {
    const { data: sesion, error } = await this.db
      .from('sesiones_caja')
      .select(`id, usuario_id, monto_inicial, monto_cierre, diferencia, monto_cierre_usd, diferencia_usd, abierta_en, cerrada_en,
               caja:cajas(nombre, sucursal:sucursales(nombre)),
               usuario:usuarios!sesiones_caja_usuario_id_fkey(nombre)`)
      .eq('id', sesionId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!sesion) throw new BadRequestException('No existe la sesión de caja');
    const s = sesion as any;
    if (rol === 'cajero' && s.usuario_id !== usuarioId) throw new BadRequestException('Solo podés ver el cierre de tu propia caja');

    // El grueso (ventas del turno + sus pagos agrupados por medio) lo resuelve
    // Postgres de una. Antes se traían todas las ventas y los pagos de a 300
    // desde Node: con el volumen de un turno real eso tardaba segundos.
    const { data: agregado, error: errorAgregado } = await this.db.rpc('caja_turno_resumen', { p_sesion: sesionId });
    if (errorAgregado) throw new BadRequestException(this.traducirError(errorAgregado.message));
    const ag = (agregado ?? {}) as any;
    const pagos: any[] = (ag.medios ?? []).map((m: any) => ({ medio: m.medio, terminal: m.terminal, monto: m.monto, usd: m.usd }));

    const { data: movs } = await this.db
      .from('caja_movimientos').select('tipo, monto, motivo, creado_en, usuario:usuarios(nombre)')
      .eq('sesion_id', sesionId).order('creado_en');
    const movimientos = ((movs ?? []) as any[]).map((m) => ({ tipo: m.tipo, monto: Number(m.monto), motivo: m.motivo, creadoEn: m.creado_en, usuario: m.usuario?.nombre ?? null }));
    const ingresos = movimientos.filter((m) => m.tipo === 'ingreso').reduce((a, m) => a + m.monto, 0);
    const egresos = movimientos.filter((m) => m.tipo === 'egreso').reduce((a, m) => a + m.monto, 0);
    const medios = agruparPorMedio(pagos);
    const ventasEfectivo = medios.find((m) => m.medio === 'efectivo')?.monto ?? 0;
    // cobros en dólares (3/12/2026): los dólares van aparte y el vuelto en pesos sale del cajón
    const usd = Number(ag.dolares ?? 0) || 0;
    const vueltosDolares = Number(ag.vueltosDolares ?? 0) || 0;
    const base = Number(s.monto_inicial) || 0;
    const esperado = base + ventasEfectivo - vueltosDolares + ingresos - egresos;
    const cerrada = !!s.cerrada_en;
    const conDolares = usd > 0 || s.monto_cierre_usd != null;
    return {
      sesion: {
        id: s.id, caja: s.caja?.nombre ?? null, sucursal: s.caja?.sucursal?.nombre ?? null, cajero: s.usuario?.nombre ?? null,
        abiertaEn: s.abierta_en, cerradaEn: s.cerrada_en, cerrada,
      },
      ventas: {
        cantidad: Number(ag.tickets ?? 0),
        total: Number(ag.total ?? 0),
        anuladas: Number(ag.anuladas ?? 0),
      },
      medios,
      cobrado: Math.round(medios.reduce((a, m) => a + m.monto, 0) * 100) / 100,
      efectivo: {
        base, ventas: ventasEfectivo, ingresos, egresos, vueltosDolares,
        esperado: Math.round(esperado * 100) / 100,
        contado: cerrada ? Number(s.monto_cierre) : null,
        diferencia: cerrada ? Number(s.diferencia) : null,
      },
      dolares: conDolares ? {
        esperado: Math.round(usd * 100) / 100,
        contado: cerrada && s.monto_cierre_usd != null ? Number(s.monto_cierre_usd) : null,
        diferencia: cerrada && s.diferencia_usd != null ? Number(s.diferencia_usd) : null,
      } : null,
      movimientos,
    };
  }

  // ============================================================
  // "MI TURNO" (2026-09-12)
  // La cajera cobraba a ciegas: no volvía a ver ni lo que vendió ni las
  // facturas que emitió. Esto le da su turno en vivo. Lo pesado (agrupar
  // pagos, buscar comprobantes) lo resuelve Postgres en una sola consulta:
  // con cientos de tickets por turno, traerlos a Node no escala.
  // ============================================================

  // Un cajero solo mira SU sesión, y solo mientras sea suya. Gerencia, cualquiera.
  private async verificarSesionPropia(sesionId: string, usuarioId?: string, rol?: string) {
    const { data: sesion } = await this.db
      .from('sesiones_caja')
      .select('id, usuario_id')
      .eq('id', sesionId)
      .maybeSingle();
    if (!sesion) throw new BadRequestException('No existe la sesión de caja');
    if (rol === 'cajero' && (sesion as any).usuario_id !== usuarioId) {
      throw new BadRequestException('Solo podés ver tu propio turno');
    }
    return sesion as any;
  }

  async turnoResumen(sesionId: string, usuarioId?: string, rol?: string) {
    await this.verificarSesionPropia(sesionId, usuarioId, rol);
    const { data, error } = await this.db.rpc('caja_turno_resumen', { p_sesion: sesionId });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const r = (data ?? {}) as any;
    const cobros = new Map<string, number>();
    for (const m of (r.medios ?? []) as any[]) cobros.set(m.terminal ? `${m.medio}:${m.terminal}` : m.medio, Number(m.pagos) || 0);
    const medios = agruparPorMedio(
      (r.medios ?? []).map((m: any) => ({ medio: m.medio, terminal: m.terminal, monto: m.monto, usd: m.usd })),
    ).map((m) => ({ ...m, pagos: cobros.get(m.clave) ?? m.pagos }));
    return { ...r, dolares: Number(r.dolares ?? 0) || 0, vueltosDolares: Number(r.vueltosDolares ?? 0) || 0, medios };
  }

  async turnoVentas(
    sesionId: string,
    f: { buscar?: string; medio?: string; limite?: number; offset?: number },
    usuarioId?: string,
    rol?: string,
  ) {
    await this.verificarSesionPropia(sesionId, usuarioId, rol);
    const { data, error } = await this.db.rpc('caja_turno_ventas', {
      p_sesion: sesionId,
      p_buscar: f.buscar?.trim() || null,
      p_medio: f.medio?.trim() || null,
      p_limite: Math.min(Math.max(Number(f.limite) || 50, 1), 200),
      p_offset: Math.max(Number(f.offset) || 0, 0),
    });
    if (error) throw new BadRequestException(this.traducirError(error.message));
    const r = (data ?? { total: 0, items: [] }) as any;
    // notas y reimpresiones de cada ticket (5/11/2026): la lista marca cuáles tienen
    const conteos = await contarNotasYReimpresiones(this.db, (r.items ?? []).map((v: any) => v.id));
    return {
      total: r.total ?? 0,
      items: (r.items ?? []).map((v: any) => ({
        ...v,
        notas: conteos[v.id]?.notas ?? 0,
        reimpresiones: conteos[v.id]?.reimpresiones ?? 0,
        total: Number(v.total),
        pagos: (v.pagos ?? []).map((p: any) => ({
          ...p,
          monto: Number(p.monto),
          etiqueta: etiquetaPago(p),
        })),
      })),
    };
  }

  async sesiones(limite = 30) {
    const { data, error } = await this.db
      .from('sesiones_caja')
      .select(
        `id, monto_inicial, monto_cierre, diferencia, abierta_en, cerrada_en,
         caja:cajas(nombre, sucursal:sucursales(nombre)),
         usuario:usuarios!sesiones_caja_usuario_id_fkey(nombre),
         cerrador:usuarios!sesiones_caja_cerrada_por_fkey(nombre)`,
      )
      .order('abierta_en', { ascending: false })
      .limit(Math.min(limite, 100));
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Arqueos agrupados por cajero (control de desempeño y faltantes)
  async porCajero() {
    const { data, error } = await this.db
      .from('sesiones_caja')
      .select('monto_cierre, diferencia, cerrada_en, abierta_en, usuario:usuarios!sesiones_caja_usuario_id_fkey(id, nombre, rol)')
      .not('cerrada_en', 'is', null)
      .order('cerrada_en', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    const porUsuario = new Map<string, any>();
    for (const s of (data ?? []) as any[]) {
      const u = s.usuario;
      if (!u) continue;
      const acc = porUsuario.get(u.id) ?? {
        usuario: u.nombre, rol: u.rol, cierres: 0, totalCerrado: 0,
        diferenciaNeta: 0, conDiferencia: 0, ultimoCierre: null as string | null,
      };
      acc.cierres += 1;
      acc.totalCerrado += Number(s.monto_cierre ?? 0);
      acc.diferenciaNeta += Number(s.diferencia ?? 0);
      if (Number(s.diferencia ?? 0) !== 0) acc.conDiferencia += 1;
      if (!acc.ultimoCierre || s.cerrada_en > acc.ultimoCierre) acc.ultimoCierre = s.cerrada_en;
      porUsuario.set(u.id, acc);
    }
    return [...porUsuario.values()]
      .map((a) => ({ ...a, totalCerrado: Math.round(a.totalCerrado), diferenciaNeta: Math.round(a.diferenciaNeta) }))
      .sort((a, b) => b.cierres - a.cierres);
  }

  // Resumen de cajas y arqueos (KPIs del workspace)
  async resumen() {
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const [cajasR, abiertasR, mesR] = await Promise.all([
      this.db.from('cajas').select('id'),
      this.db.from('sesiones_caja').select('id, monto_inicial').is('cerrada_en', null),
      this.db.from('sesiones_caja').select('diferencia').gte('abierta_en', inicioMes.toISOString()).not('cerrada_en', 'is', null),
    ]);
    const cerradasMes = (mesR.data ?? []) as any[];
    return {
      cajasTotal: (cajasR.data ?? []).length,
      cajasAbiertas: (abiertasR.data ?? []).length,
      baseEnCajas: (abiertasR.data ?? []).reduce((s: number, x: any) => s + Number(x.monto_inicial), 0),
      sesionesMes: cerradasMes.length,
      conDiferenciaMes: cerradasMes.filter((s) => Number(s.diferencia) !== 0).length,
      diferenciaNetaMes: Math.round(cerradasMes.reduce((s, x) => s + Number(x.diferencia ?? 0), 0)),
    };
  }

  private traducirError(mensaje: string): string {
    if (mensaje.includes('permission denied')) {
      return 'El backend no tiene permisos de escritura: falta la SUPABASE_SERVICE_KEY en apps/api/.env';
    }
    return mensaje;
  }
}
