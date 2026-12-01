import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { HuevosService, type DividirHuevosDto } from './huevos.service';

// La ruta de los huevos (1/12/2026): administración los pasa; fiambrería los recibe y los
// divide. El gerente y los dueños también pueden pasar, miran todo y corrigen.
@Controller('salon/huevos')
export class HuevosController {
  constructor(private readonly huevos: HuevosService) {}

  @Roles('fiambreria', 'administrativo', 'gerente', 'dueno')
  @Get()
  ver(@Query('sucursalId') sucursalId: string, @Req() req: any) {
    return this.huevos.ver(sucursalId || undefined, req.usuario ?? {});
  }

  // --- 1. administración pasa ---
  @Roles('administrativo', 'gerente', 'dueno')
  @Post('pases')
  pasar(@Body() dto: { sucursalId?: string; cajones?: number }, @Req() req: any) {
    return this.huevos.pasar(dto ?? {}, req.usuario ?? {});
  }

  @Roles('administrativo', 'gerente', 'dueno')
  @Post('pases/:id/anular')
  anularPase(@Param('id') id: string, @Req() req: any) {
    return this.huevos.anularPase(id, req.usuario ?? {});
  }

  // --- 2. fiambrería recibe ---
  @Roles('fiambreria')
  @Post('pases/:id/recibir')
  recibir(@Param('id') id: string, @Body() dto: { recibidos?: number }, @Req() req: any) {
    return this.huevos.recibir(id, dto ?? {}, req.usuario ?? {});
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Post('pases/:id/deshacer')
  deshacerRecepcion(@Param('id') id: string, @Req() req: any) {
    return this.huevos.deshacerRecepcion(id, req.usuario ?? {});
  }

  // --- 3. fiambrería divide ---
  @Roles('fiambreria')
  @Post()
  dividir(@Body() dto: DividirHuevosDto, @Req() req: any) {
    return this.huevos.dividir(dto ?? {}, req.usuario ?? {});
  }

  @Roles('fiambreria', 'gerente', 'dueno')
  @Post(':id/deshacer')
  deshacer(@Param('id') id: string, @Req() req: any) {
    return this.huevos.deshacer(id, req.usuario ?? {});
  }
}
