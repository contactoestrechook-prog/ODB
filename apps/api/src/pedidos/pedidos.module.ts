import { Module } from '@nestjs/common';
import { PedidosController } from './pedidos.controller';
import { PedidosService } from './pedidos.service';
import { CharlaAPedidoController } from './charla-a-pedido.controller';
import { CharlaAPedidoService } from './charla-a-pedido.service';
import { PedidoManualController } from './pedido-manual.controller';
import { MensajesModule } from '../mensajes/mensajes.module';
import { FacturacionModule } from '../facturacion/facturacion.module';
import { supabaseProvider } from '../supabase.provider';

@Module({
  // facturación: entregar a cuenta corriente factura y asienta la deuda (25/11/2026)
  imports: [MensajesModule, FacturacionModule],
  // «Nuevo pedido» (11/12/2026) antes que PedidosController: pedidos/manual no es un :id
  controllers: [CharlaAPedidoController, PedidoManualController, PedidosController],
  providers: [PedidosService, CharlaAPedidoService, supabaseProvider],
  // CharlaAPedidoService: también lo usa «Pasar a pedido» de los presupuestos (25/11/2026)
  exports: [PedidosService, CharlaAPedidoService],
})
export class PedidosModule {}
