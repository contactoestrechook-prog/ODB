import { Body, Controller, Param, Patch, Post, Req } from '@nestjs/common';
import { ProductosAdminService } from './productos-admin.service';
import type { CrearProductoDto, EditarProductoDto } from './productos-admin.service';
import { CREAN_PRODUCTOS, haceAltaCompleta, type FichaDto } from './alta-ficha';
import { Roles } from '../auth/decorators';
import { rolesDe } from '../auth/roles';

// Escritura del catálogo: solo staff con poder de decisión sobre surtido
// (backoffice entra por "comprador", que su rol implica). Caja y depósito
// pueden crear un producto, y solo con su ficha (ver alta-ficha.ts): no editan.
@Roles('dueno', 'gerente', 'comprador')
@Controller('productos')
export class ProductosAdminController {
  constructor(private readonly servicio: ProductosAdminService) {}

  // POST y no GET a propósito: 'productos/:sku' es público y se comería
  // 'productos/revisar' según el orden en que Nest registre las rutas
  @Roles(...CREAN_PRODUCTOS)
  @Post('revisar')
  revisar(@Body() dto: { codigo?: string; nombre?: string }) {
    return this.servicio.revisar(dto ?? {});
  }

  // Cómo está (sin porPeso) o cambiar (con porPeso) si el producto se vende por
  // kilo. POST por el mismo motivo que 'revisar': 'productos/:sku' es público.
  @Post('por-peso')
  porPeso(@Body() dto: { sku?: string; porPeso?: boolean; desde?: string }, @Req() req: any) {
    // desde: de qué pantalla vino el cambio, solo para la auditoría
    const desde = dto?.desde === 'fraccionar' ? 'fraccionar' : 'carga_factura';
    return this.servicio.porPesoPorSku(dto?.sku ?? '', dto?.porPeso, req.usuario?.sub, desde);
  }

  @Roles(...CREAN_PRODUCTOS)
  @Post()
  crear(@Body() dto: CrearProductoDto & FichaDto, @Req() req: any) {
    return haceAltaCompleta(rolesDe(req.usuario))
      ? this.servicio.crear(dto, req.usuario?.sub)
      : this.servicio.crearFicha(dto ?? ({} as FichaDto), req.usuario?.sub);
  }

  @Patch(':id')
  editar(@Param('id') id: string, @Body() dto: EditarProductoDto, @Req() req: any) {
    return this.servicio.editar(id, dto, req.usuario?.sub);
  }
}
