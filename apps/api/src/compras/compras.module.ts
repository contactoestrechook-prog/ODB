import { Module } from '@nestjs/common';
import { ComprasController } from './compras.controller';
import { FacturaChatController } from './factura-chat.controller';
import { FacturaChatService } from './factura-chat.service';
import { HistorialComprasController } from './historial-compras.controller';
import { HistorialComprasService } from './historial-compras.service';
import { FichaArticuloService } from './ficha-articulo.service';
import { MesaComprasService } from './mesa-compras.service';
import { ComprasService } from './compras.service';
import { CasillaComprasService } from './casilla-compras.service';
import { supabaseProvider } from '../supabase.provider';
import { ListasModule } from '../listas/listas.module';
import { RecepcionModule } from '../recepcion/recepcion.module';

@Module({
  // lo que se recibió se cruza solo con la factura que se carga (1/12/2026)
  imports: [ListasModule, RecepcionModule],
  controllers: [ComprasController, FacturaChatController, HistorialComprasController],
  providers: [MesaComprasService, ComprasService, FacturaChatService, HistorialComprasService, FichaArticuloService, CasillaComprasService, supabaseProvider],
  // la bandeja única de aprobaciones despacha a estos mismos circuitos
  exports: [ComprasService, MesaComprasService],
})
export class ComprasModule {}
