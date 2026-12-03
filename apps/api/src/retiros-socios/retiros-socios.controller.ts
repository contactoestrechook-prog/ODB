import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { RetirosSociosService } from './retiros-socios.service';
import { esUuid } from './retiros-socios';

// Retiro de mercadería de los socios (3/12/2026). Lo ven y lo anotan dueños, gerencia y
// administración (Ana y Romina llevan la Caja Administración y el stock); anular, solo un dueño.
@Roles('administrativo', 'gerente', 'dueno')
@Controller('retiros-socios')
export class RetirosSociosController {
  constructor(private readonly retiros: RetirosSociosService) {}

  // ?periodo=mes | mes-pasado | anio | todo (sin nada: el mes en curso)
  @Get()
  listar(@Query('periodo') periodo: string | undefined, @Req() req: any) {
    return this.retiros.listar(periodo, req.usuario);
  }

  // antes de ':id'
  @Get('productos')
  productos(@Query('q') q: string, @Query('sucursalId') sucursalId?: string) {
    return this.retiros.buscarProductos(q, esUuid(sucursalId) ? sucursalId : null);
  }

  @Post()
  registrar(@Body() dto: unknown, @Req() req: any) {
    return this.retiros.registrar(dto, req.usuario?.sub);
  }

  @Roles('dueno')
  @Post(':id/anular')
  anular(@Param('id') id: string, @Body() dto: { motivo?: string }, @Req() req: any) {
    return this.retiros.anular(id, dto?.motivo, req.usuario?.sub);
  }
}
