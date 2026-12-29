import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles, SinHerencia } from '../auth/decorators';
import { SalonService } from './salon.service';

// Op salón (5/11/2026): stock con ubicación, ingreso por puerta de depósito y armado
// de pedidos asignados. Ver salon.service.ts.
@Controller('salon')
export class SalonController {
  constructor(private readonly salon: SalonService) {}

  // --- stock y ubicación ---
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('stock')
  stock(@Query('q') q: string, @Req() req: any) {
    return this.salon.buscarStock(q, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'gerente', 'dueno')
  @Patch('ubicacion')
  ubicacion(@Body() dto: any, @Req() req: any) {
    return this.salon.guardarUbicacion(dto ?? {}, req.usuario ?? {});
  }

  // cuánto tiene lugar y qué falta (17/11/2026)
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('lugares')
  lugares(@Query('sucursalId') sucursalId: string, @Req() req: any) {
    return this.salon.lugares(sucursalId || undefined, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('sin-lugar')
  sinLugar(@Query('sucursalId') sucursalId: string, @Query('categoriaId') categoriaId: string, @Req() req: any) {
    return this.salon.sinLugar(sucursalId, categoriaId || undefined, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'gerente', 'dueno')
  @Patch('ubicacion/categoria')
  lugarDeCategoria(@Body() dto: any, @Req() req: any) {
    return this.salon.lugarDeCategoria(dto ?? {}, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('codigo/:codigo')
  codigo(@Param('codigo') codigo: string) {
    return this.salon.codigo(codigo);
  }

  // --- puerta de depósito: el salón lo carga, administración confirma con la factura ---
  // fiambrería también recibe, y cualquier mercadería (Leandro, 1/12/2026: «fiambreria tb puede
  // recibir cualquier tipo de mercaderia»). Todos los que entran van nombrados.
  @SinHerencia()
  @Roles('op_salon', 'fiambreria', 'deposito', 'administrativo', 'gerente', 'dueno')
  @Post('ingresos')
  crearIngreso(@Body() dto: any, @Req() req: any) {
    return this.salon.crearIngreso(dto ?? {}, req.usuario ?? {});
  }

  @SinHerencia()
  @Roles('op_salon', 'fiambreria', 'deposito', 'comprador', 'administrativo', 'gerente', 'dueno')
  @Get('ingresos')
  ingresos(@Query('estado') estado?: string) {
    return this.salon.ingresos(estado || 'espera_factura');
  }

  // administrativo entra por herencia (comprador)
  @Roles('comprador', 'gerente', 'dueno')
  @Post('ingresos/:id/confirmar')
  confirmar(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.confirmarIngreso(id, dto ?? {}, req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('ingresos/:id/rechazar')
  rechazar(@Param('id') id: string, @Body() dto: { motivo?: string }, @Req() req: any) {
    return this.salon.rechazarIngreso(id, dto?.motivo ?? '', req.usuario?.sub);
  }

  // --- armado de pedidos ---
  @Roles('cajero', 'deposito', 'gerente', 'dueno', 'op_salon')
  @Get('preparadores')
  preparadores(@Query('pedidoId') pedidoId?: string) {
    return this.salon.preparadores(pedidoId || undefined);
  }

  @Roles('cajero', 'deposito', 'gerente', 'dueno')
  @Post('pedidos/:id/asignar')
  asignar(@Param('id') id: string, @Body() dto: { usuarioId?: string }, @Req() req: any) {
    return this.salon.asignar(id, String(dto?.usuarioId ?? ''), req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('pedidos')
  misPedidos(@Query('todos') todos: string, @Req() req: any) {
    return this.salon.misPedidos(req.usuario ?? {}, todos === '1');
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/carro')
  sumar(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.sumarAlCarro(id, dto ?? {}, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Delete('pedidos/:id/carro/:carga')
  sacar(@Param('id') id: string, @Param('carga') carga: string, @Req() req: any) {
    return this.salon.sacarDelCarro(id, carga, req.usuario ?? {});
  }

  // falta stock al armar (19/11/2026): queda lo que hay, sale del pedido o va otro en su lugar
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/falta')
  falta(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.faltaEnArmado(id, dto ?? {}, req.usuario ?? {});
  }

  // «Tengo parecido» y la consulta al cliente (Leandro y Jaqui, 20/11/2026)
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno', 'fiambreria')
  @Get('pedidos/:id/parecidos')
  parecidos(@Param('id') id: string, @Query('productoId') productoId: string, @Query('faltan') faltan: string, @Req() req: any) {
    return this.salon.parecidos(id, productoId, faltan ? Number(faltan) : undefined, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno', 'fiambreria')
  @Post('pedidos/:id/consultar')
  consultar(@Param('id') id: string, @Req() req: any) {
    return this.salon.consultarCambios(id, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno', 'fiambreria')
  @Post('pedidos/:id/cambios/:cambio/decidir')
  decidir(@Param('id') id: string, @Param('cambio') cambio: string, @Body() dto: { acepta?: boolean; elegida?: string }, @Req() req: any) {
    return this.salon.decidirCambio(id, cambio, dto?.acepta === true, req.usuario ?? {}, typeof dto?.elegida === 'string' ? dto.elegida : null);
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno', 'fiambreria')
  @Delete('pedidos/:id/cambios/:cambio')
  anularCambio(@Param('id') id: string, @Param('cambio') cambio: string, @Req() req: any) {
    return this.salon.anularCambio(id, cambio, req.usuario ?? {});
  }

  // --- devolver, deshacer y consultar (21/11/2026) ---
  // «No lo puedo armar» (quien lo arma, con el motivo) o «Sacárselo» (la caja)
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/devolver')
  devolver(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.devolver(id, dto?.motivo, req.usuario ?? {});
  }

  // «Lo finalicé sin querer»: vuelve de Listos a En preparación
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/reabrir')
  reabrir(@Param('id') id: string, @Req() req: any) {
    return this.salon.reabrir(id, req.usuario ?? {});
  }

  // SUMAR UN PRODUCTO a un pedido que ya entró: el cliente agregó algo (25/11/2026)
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/sumar')
  sumarProducto(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.sumarProducto(id, dto ?? {}, req.usuario ?? {});
  }

  // EDITAR un pedido que ya entró: cantidades, productos, entrega, pago y notas (Jaqui, 3/12/2026)
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/editar')
  editar(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.editar(id, dto ?? {}, req.usuario ?? {});
  }

  // la charla del pedido entre quien arma y la caja
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Get('pedidos/:id/mensajes')
  mensajes(@Param('id') id: string, @Req() req: any) {
    return this.salon.mensajes(id, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/mensajes')
  escribir(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.escribir(id, dto?.texto, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/mensajes/vistos')
  vistos(@Param('id') id: string, @Req() req: any) {
    return this.salon.marcarVistos(id, req.usuario ?? {});
  }

  // lo que espera a la caja: preguntas sin ver y pedidos devueltos
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('consultas')
  consultas(@Req() req: any) {
    return this.salon.consultas(req.usuario ?? {});
  }

  // «Empezar» / «Volver a Para hacer» en el tablero de fiambrería (23/12/2026)
  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/empezar')
  empezar(@Param('id') id: string, @Body() dto: { volver?: boolean }, @Req() req: any) {
    return this.salon.empezar(id, dto?.volver === true, req.usuario ?? {});
  }

  @Roles('op_salon', 'deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/terminar')
  terminar(@Param('id') id: string, @Req() req: any) {
    return this.salon.terminar(id, req.usuario ?? {});
  }

  // --- fiambrería (19/11/2026): lo que tiene que preparar de cada pedido ---
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria')
  fiambreria(@Req() req: any) {
    return this.salon.fiambreriaPendientes(req.usuario ?? {});
  }

  // «Para otro día» (21/12/2026): lo que se entrega más adelante, a la vista y sin sonar hasta ese día
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/otro-dia')
  fiambreriaOtroDia(@Req() req: any) {
    return this.salon.fiambreriaOtroDia(req.usuario ?? {});
  }

  // lo que tomó con «Lo preparo» y sigue abierto: queda en el tablero (29/12/2026)
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/tomados')
  fiambreriaTomados(@Req() req: any) {
    return this.salon.fiambreriaTomados(req.usuario ?? {});
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Post('fiambreria/:id/lista')
  fiambreriaLista(@Param('id') id: string, @Body() dto: { volver?: boolean }, @Req() req: any) {
    return this.salon.fiambreriaLista(id, dto?.volver === true, req.usuario ?? {});
  }

  // «Para entregar» (5/12/2026): lo que armó fiambrería y el cliente todavía no se llevó.
  // Fiambrería entrega y nunca cobra: si falta cobrar, lo cobra la caja.
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/para-entregar')
  fiambreriaParaEntregar(@Req() req: any) {
    return this.salon.fiambreriaParaEntregar(req.usuario ?? {});
  }

  // «Entregadas» de un día (5/12/2026): ?dia=AAAA-MM-DD; sin día, hoy
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/entregadas')
  fiambreriaEntregadas(@Query('dia') dia: string, @Req() req: any) {
    return this.salon.fiambreriaEntregadas(req.usuario ?? {}, dia);
  }

  // «Armados» (9/12/2026): todo lo que armó fiambrería en las últimas ?horas=24|48|168, y en qué quedó
  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/armados')
  fiambreriaArmados(@Query('horas') horas: string, @Req() req: any) {
    return this.salon.fiambreriaArmados(req.usuario ?? {}, Number(horas) || undefined);
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Post('fiambreria/:id/entregue')
  fiambreriaEntregue(@Param('id') id: string, @Req() req: any) {
    return this.salon.fiambreriaEntregue(id, req.usuario ?? {});
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Post('fiambreria/:id/preparo')
  fiambreriaPreparo(@Param('id') id: string, @Req() req: any) {
    return this.salon.fiambreriaPreparo(id, req.usuario ?? {});
  }

  // «No hay» desde la ventana de fiambrería (19/11/2026)
  @Roles('fiambreria', 'gerente', 'dueno')
  @Post('fiambreria/:id/falta')
  fiambreriaFalta(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.salon.fiambreriaFalta(id, dto ?? {}, req.usuario ?? {});
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Get('fiambreria/:id/parecidos')
  fiambreriaParecidos(@Param('id') id: string, @Query('productoId') productoId: string, @Query('faltan') faltan: string, @Req() req: any) {
    return this.salon.fiambreriaParecidos(id, productoId, faltan ? Number(faltan) : undefined, req.usuario ?? {});
  }

  @Roles('gerente', 'dueno')
  @Get('tiempos')
  tiempos(@Query('dias') dias?: string) {
    return this.salon.tiempos(Number(dias) || 7);
  }
}
