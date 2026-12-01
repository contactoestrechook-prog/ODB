import { Body, Controller, Get, HttpCode, Module, Param, Post, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ParaCualquierRol, Roles } from '../auth/decorators';
import { supabaseProvider } from '../supabase.provider';
import { ConexionesService } from './conexiones.service';

// Quién está conectado y cuándo fue la última vez (1/12/2026). Lo mira el dueño
// y el gerente en Eficiencia; lo anota el panel de cualquiera del equipo.
@Controller('conexiones')
export class ConexionesController {
  constructor(private readonly conexiones: ConexionesService) {}

  // Todo el panel sale por la misma dirección: sin @SkipThrottle, estos avisos
  // le sacarían lugar a las consultas de trabajo en el límite general.
  @SkipThrottle()
  @ParaCualquierRol()
  @HttpCode(204)
  @Post('uso')
  uso(@Body() body: { aparato?: string; pantalla?: string }, @Req() req: any): void {
    // los clientes de la tienda también tienen sesión: acá solo va el equipo
    if (req.usuario?.rol === 'cliente') return;
    void this.conexiones.uso(String(req.usuario?.sub ?? ''), body?.aparato, body?.pantalla);
  }

  @Roles('dueno', 'gerente')
  @Get()
  listar() {
    return this.conexiones.listar();
  }

  @Roles('dueno', 'gerente')
  @Get(':usuarioId')
  detalle(@Param('usuarioId') usuarioId: string) {
    return this.conexiones.detalle(usuarioId);
  }
}

@Module({
  controllers: [ConexionesController],
  providers: [ConexionesService, supabaseProvider],
  exports: [ConexionesService],
})
export class ConexionesModule {}
