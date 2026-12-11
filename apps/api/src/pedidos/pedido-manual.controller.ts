import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { CharlaAPedidoService } from './charla-a-pedido.service';

// Pedidos › «Nuevo pedido» (11/12/2026): el pedido cargado a mano, sin IA. Lo pueden cargar
// los mismos que atienden pedidos y usan «Pasar a pedido» (administración entra por depósito).
@Controller('pedidos/manual')
export class PedidoManualController {
  constructor(private readonly charlas: CharlaAPedidoService) {}

  /** De qué sucursal sale (para el stock del buscador). */
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get()
  datos() {
    return this.charlas.sucursalDelPedido();
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post()
  crear(@Body() b: any, @Req() req: any) {
    return this.charlas.crearManual(b, { sub: req.usuario?.sub, nombre: req.usuario?.nombre });
  }
}
