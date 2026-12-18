import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { ProduccionService, type AnotarProduccionDto } from './produccion.service';

// Salón › «Producción» (18/12/2026): las picadas y los sándwiches de miga que se hacen en ODB
// se suman al stock sin remito. Cargan fiambrería, administración, el gerente y los dueños;
// deshacer lo de otro o lo de otro día, solo el gerente y los dueños (lo frena la base).
@Controller('salon/produccion')
export class ProduccionController {
  constructor(private readonly produccion: ProduccionService) {}

  @Roles('fiambreria', 'administrativo', 'gerente', 'dueno')
  @Get()
  ver(@Query('sucursalId') sucursalId: string, @Req() req: any) {
    return this.produccion.ver(sucursalId || undefined, req.usuario ?? {});
  }

  @Roles('fiambreria', 'administrativo', 'gerente', 'dueno')
  @Post()
  anotar(@Body() dto: AnotarProduccionDto, @Req() req: any) {
    return this.produccion.anotar(dto ?? {}, req.usuario ?? {});
  }

  @Roles('fiambreria', 'administrativo', 'gerente', 'dueno')
  @Post(':id/deshacer')
  deshacer(@Param('id') id: string, @Req() req: any) {
    return this.produccion.deshacer(id, req.usuario ?? {});
  }
}
