import { Module } from '@nestjs/common';
import { SalonController } from './salon.controller';
import { SalonService } from './salon.service';
import { HuevosController } from './huevos.controller';
import { HuevosService } from './huevos.service';
import { ProduccionController } from './produccion.controller';
import { ProduccionService } from './produccion.service';
import { supabaseProvider } from '../supabase.provider';
import { ComprasModule } from '../compras/compras.module';
import { PedidosModule } from '../pedidos/pedidos.module';
import { ReemplazosModule } from '../reemplazos/reemplazos.module';
import { RecepcionModule } from '../recepcion/recepcion.module';

// Op salón: stock con ubicación, puerta de depósito y armado de pedidos (5/11/2026)
@Module({
  imports: [ComprasModule, PedidosModule, ReemplazosModule, RecepcionModule],
  controllers: [SalonController, HuevosController, ProduccionController],
  providers: [SalonService, HuevosService, ProduccionService, supabaseProvider],
})
export class SalonModule {}
