import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { HuevosService, type AnotarHuevosDto } from './huevos.service';

// Los huevos son de fiambrería (1/12/2026). El dueño y el gerente lo ven y lo pueden corregir.
@Roles('fiambreria', 'gerente', 'dueno')
@Controller('salon/huevos')
export class HuevosController {
  constructor(private readonly huevos: HuevosService) {}

  @Get()
  ver(@Query('sucursalId') sucursalId: string, @Req() req: any) {
    return this.huevos.ver(sucursalId || undefined, req.usuario ?? {});
  }

  @Post()
  anotar(@Body() dto: AnotarHuevosDto, @Req() req: any) {
    return this.huevos.anotar(dto ?? {}, req.usuario ?? {});
  }

  @Post(':id/deshacer')
  deshacer(@Param('id') id: string, @Req() req: any) {
    return this.huevos.deshacer(id, req.usuario ?? {});
  }
}
