import { Module } from '@nestjs/common';
import { CajaController } from './caja.controller';
import { CajaService } from './caja.service';
import { ArcaService } from './arca.service';
import { ControlesCajaService } from './controles.service';
import { supabaseProvider } from '../supabase.provider';

@Module({
  controllers: [CajaController],
  providers: [CajaService, ArcaService, ControlesCajaService, supabaseProvider],
  exports: [CajaService],
})
export class CajaModule {}
