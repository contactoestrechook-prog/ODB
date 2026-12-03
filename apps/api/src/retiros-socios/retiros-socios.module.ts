import { Module } from '@nestjs/common';
import { RetirosSociosController } from './retiros-socios.controller';
import { RetirosSociosService } from './retiros-socios.service';
import { supabaseProvider } from '../supabase.provider';

@Module({
  controllers: [RetirosSociosController],
  providers: [RetirosSociosService, supabaseProvider],
})
export class RetirosSociosModule {}
