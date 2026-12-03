import { MetaWebhookController } from './meta.controller';
import { Module } from '@nestjs/common';
import { BotController, BotPruebaController } from './bot.controller';
import { RespondeAppController } from './responde-app.controller';
import { RespondeInterruptorController } from './responde-interruptor.controller';
import { BotService } from './bot.service';
import { supabaseProvider } from '../supabase.provider';
import { PedidosModule } from '../pedidos/pedidos.module';
import { CatalogoModule } from '../catalogo/catalogo.module';
import { ListasModule } from '../listas/listas.module';
import { MercadoPagoModule } from '../mercadopago/mercadopago.module';
import { PedidosProveedorModule } from '../pedidos-proveedor/pedidos-proveedor.module';
import { ReemplazosModule } from '../reemplazos/reemplazos.module';

@Module({
  imports: [PedidosModule, CatalogoModule, ListasModule, MercadoPagoModule, PedidosProveedorModule, ReemplazosModule],
  controllers: [BotController, BotPruebaController, RespondeAppController, MetaWebhookController, RespondeInterruptorController],
  providers: [BotService, supabaseProvider],
})
export class BotModule {}
