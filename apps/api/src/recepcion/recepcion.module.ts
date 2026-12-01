import { Module } from '@nestjs/common';
import { ConciliacionesController, RecepcionController } from './recepcion.controller';
import { RecepcionService } from './recepcion.service';
import { supabaseProvider } from '../supabase.provider';
import { ListasModule } from '../listas/listas.module';

// Recibir mercadería y conciliarla con su comprobante (1/12/2026). Compras lo usa para cruzar
// sola la factura que se carga; Salón, para cerrar lo de Puerta de depósito.
@Module({
  imports: [ListasModule],
  controllers: [RecepcionController, ConciliacionesController],
  providers: [RecepcionService, supabaseProvider],
  exports: [RecepcionService],
})
export class RecepcionModule {}
