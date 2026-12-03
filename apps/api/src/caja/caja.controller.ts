import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { CajaService } from './caja.service';
import type { ParaEncargado } from './caja.service';
import { ArcaService } from './arca.service';
import { ControlesCajaService, diaDe } from './controles.service';
import { DolarService } from './dolar.service';
import { Roles } from '../auth/decorators';

@Controller()
export class CajaController {
  constructor(
    private readonly caja: CajaService,
    private readonly arca: ArcaService,
    private readonly controles: ControlesCajaService,
    private readonly dolar: DolarService,
  ) {}

  // El dólar blue de Ámbito que usa la caja para cobrar en dólares (3/12/2026)
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/dolar')
  async dolarHoy() {
    return { dolar: await this.dolar.paraCaja() };
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/dolar/dias')
  dolarPorDia(@Query('dias') dias?: string) {
    return this.dolar.porDia(Number(dias) || 10);
  }

  // volver a leer Ámbito ya (la caja lo pide cuando la cotización quedó vieja)
  @Roles('cajero', 'gerente', 'dueno')
  @Post('caja/dolar/actualizar')
  async dolarActualizar() {
    const r = await this.dolar.actualizar();
    return { estado: r.estado, dolar: r.dolar, motivo: 'motivo' in r ? r.motivo : null };
  }

  @Roles('gerente', 'dueno')
  @Get('caja/resumen')
  resumen() {
    return this.caja.resumen();
  }

  // modo prueba (provisorio): la caja lo lee para mostrar el cartel; lo cambia el dueño
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/modo-prueba')
  modoPrueba() {
    return this.caja.modoPrueba();
  }

  @Roles('dueno')
  @Post('caja/modo-prueba')
  cambiarModoPrueba(@Body() body: { sucursalId: string; activo: boolean }, @Req() req: any) {
    return this.caja.cambiarModoPrueba(body.sucursalId, body.activo === true, req.usuario?.sub);
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/cajas')
  cajas(@Req() req: any) {
    return this.caja.cajas(req.usuario?.sub);
  }

  @Roles('gerente', 'dueno')
  @Get('caja/por-cajero')
  porCajero() {
    return this.caja.porCajero();
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Post('caja/abrir')
  abrir(@Body() body: { cajaId: string; montoInicial: number; empleadoId?: string }, @Req() req: any) {
    // La caja se abre a nombre del usuario logueado. Solo gerencia puede abrirla
    // a nombre de otro empleado (turno que arranca alguien más); un cajero no
    // puede endosar su caja a un tercero.
    const rol = req.usuario?.rol;
    const empleadoId = (rol !== 'cajero' && body.empleadoId) ? body.empleadoId : req.usuario.sub;
    return this.caja.abrir(body.cajaId, Number(body.montoInicial), empleadoId, req.usuario.sub);
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Post('caja/cerrar')
  cerrar(@Body() body: { sesionId: string; montoCierre: number; dolaresContados?: number | null }, @Req() req: any) {
    // los dólares del cajón se cuentan aparte (solo si en el turno entraron dólares)
    const usd = body.dolaresContados == null || (body.dolaresContados as any) === '' ? undefined : Number(body.dolaresContados);
    return this.caja.cerrar(body.sesionId, Number(body.montoCierre), req.usuario?.sub, req.usuario?.rol, usd);
  }

  // planilla de cierre de una sesión (abierta = cómo va; cerrada = cómo terminó)
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/sesion-resumen')
  resumenSesion(@Query('sesionId') sesionId: string, @Req() req: any) {
    return this.caja.resumenSesion(sesionId, req.usuario?.sub, req.usuario?.rol);
  }

  // ---- "Mi turno": lo que la cajera ve sin salir de la caja ----
  // Cabecera del turno: cuánto lleva vendido, por medio de pago, cuántos
  // tickets y qué comprobantes emitió (incluidos los que quedaron sin CAE).
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/turno/resumen')
  turnoResumen(@Query('sesionId') sesionId: string, @Req() req: any) {
    return this.caja.turnoResumen(sesionId, req.usuario?.sub, req.usuario?.rol);
  }

  // Los tickets del turno, paginados. `buscar` acepta el número de ticket, el
  // importe, el número de factura o el cliente: lo que el cliente trae al mostrador.
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/turno/ventas')
  turnoVentas(
    @Query('sesionId') sesionId: string,
    @Query('buscar') buscar: string,
    @Query('medio') medio: string,
    @Query('limite') limite: string,
    @Query('offset') offset: string,
    @Req() req: any,
  ) {
    return this.caja.turnoVentas(
      sesionId,
      { buscar, medio, limite: limite ? Number(limite) : undefined, offset: offset ? Number(offset) : undefined },
      req.usuario?.sub,
      req.usuario?.rol,
    );
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/sesiones')
  sesiones(@Query('limite') limite?: string) {
    return this.caja.sesiones(limite ? Number(limite) : undefined);
  }

  // ingreso/retiro de efectivo de la sesión (entra al arqueo)
  @Roles('cajero', 'gerente', 'dueno')
  @Post('caja/movimiento')
  movimiento(
    @Body() body: { sesionId: string; tipo: 'ingreso' | 'egreso'; monto: number; motivo: string },
    @Req() req: any,
  ) {
    return this.caja.registrarMovimiento(body, req.usuario?.sub);
  }

  // cuánto efectivo hay en el turno: el retiro no puede pasarse de eso (3/12/2026)
  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/efectivo')
  async efectivo(@Query('sesionId') sesionId: string) {
    return { efectivo: await this.caja.efectivoEnCaja(sesionId) };
  }

  @Roles('cajero', 'gerente', 'dueno')
  @Get('caja/movimientos')
  movimientos(@Query('sesionId') sesionId: string) {
    return this.caja.movimientos(sesionId);
  }

  // el supervisor teclea su PIN en la caja para autorizar descuentos/devoluciones.
  // Depósito también (21/10/2026): los ajustes de stock, el conteo y la carga
  // del pozo en Fraccionar le piden el PIN de un supervisor arriba del tope, y
  // sin este permiso el pedido del token le daba 403 y nunca podía hacerlos.
  // El token solo prueba que un supervisor tecleó su PIN; se consume una vez.
  // Administrativo también llega (hereda depósito) y lo necesita: desde que no
  // se autoriza solo, cerrar un conteo le pide el PIN de un supervisor. Contra
  // probar PINes en bucle: 5 errados y ese usuario queda frenado 15 minutos, y
  // cada error queda en auditoría (comun/freno-pin.ts).
  @Roles('cajero', 'deposito', 'gerente', 'dueno')
  @Post('caja/autorizar')
  autorizar(@Body() body: { pin: string }, @Req() req: any) {
    return this.caja.autorizar(body?.pin, req.usuario?.sub);
  }

  // Lo que administración controla cada día (sin stock, góndola, anulados, demoradas)
  @Roles('administrativo', 'gerente', 'dueno')
  @Get('caja/controles')
  controlesDelDia(@Query('dia') dia?: string) {
    return this.controles.delDia(dia || diaDe(new Date()));
  }

  @Roles('administrativo', 'gerente', 'dueno')
  @Post('caja/controles/:id/revisar')
  revisarControl(@Param('id') id: string, @Body() body: { nota?: string } | undefined, @Req() req: any) {
    return this.controles.revisar(id, req.usuario?.sub, body?.nota);
  }

  // El PIN del encargado: solo para anular un ticket o cobrar el precio de la góndola
  @Roles('cajero', 'gerente', 'dueno')
  @Post('caja/autorizar-encargado')
  autorizarEncargado(@Body() body: { pin: string; para: ParaEncargado; datos?: any }, @Req() req: any) {
    return this.caja.autorizarEncargado(body?.pin, req.usuario?.sub, body?.para, body?.datos ?? {});
  }

  @Roles('gerente', 'dueno')
  @Get('arca/pendientes')
  pendientes() {
    return this.arca.pendientes();
  }

  // Prueba la conexión con ARCA (certificado + WSAA + WSFE) sin emitir nada
  @Roles('gerente', 'dueno')
  @Get('arca/estado')
  estadoArca() {
    return this.arca.estado();
  }

  // Paquete mensual para el contador: comprobantes con CAE, neto/IVA y resumen
  @Roles('gerente', 'dueno')
  @Get('arca/contador')
  contador(
    @Query('mes') mes?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('emisor') emisor?: string,
  ) {
    return this.arca.contador({ mes, desde, hasta }, ['principal', 'santa_ines'].includes(emisor ?? '') ? emisor : 'principal');
  }

  @Roles('gerente', 'dueno')
  @Post('arca/emitir')
  emitir() {
    return this.arca.emitirPendientes();
  }
}
