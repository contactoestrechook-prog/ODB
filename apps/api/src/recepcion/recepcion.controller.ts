import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles, SinHerencia } from '../auth/decorators';
import { RecepcionService, type GuardarRecepcion } from './recepcion.service';

// Recibir mercadería (1/12/2026): con una foto o escaneando, siempre con la cantidad que llegó.
// NO mueve stock: lo suma administración al cargar la factura. Reciben depósito, salón,
// fiambrería («fiambreria tb puede recibir cualquier tipo de mercaderia») y administración.
@Controller('recepciones')
export class RecepcionController {
  constructor(private readonly recepcion: RecepcionService) {}

  @Roles('op_salon', 'fiambreria', 'deposito', 'gerente', 'dueno')
  @Post('foto')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: { fileSize: 32 * 1024 * 1024 },
      fileFilter: (_req, archivo, cb) => cb(null, /^image\//.test(archivo.mimetype) || archivo.mimetype === 'application/pdf' || /\.pdf$/i.test(archivo.originalname ?? '')),
    }),
  )
  foto(@UploadedFile() archivo: Express.Multer.File, @Req() req: any) {
    if (!archivo) throw new BadRequestException('Subí una foto o el PDF del remito o la factura (hasta 32 MB)');
    return this.recepcion.foto(archivo, req.usuario ?? {});
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'gerente', 'dueno')
  @Get('foto/:id')
  leida(@Param('id') id: string, @Req() req: any) {
    return this.recepcion.leida(id, req.usuario ?? {});
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'gerente', 'dueno')
  @Get('codigo/:codigo')
  codigo(@Param('codigo') codigo: string) {
    return this.recepcion.codigo(codigo);
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'comprador', 'gerente', 'dueno')
  @Get()
  lista(@Query('dias') dias: string, @Req() req: any) {
    return this.recepcion.lista(req.usuario ?? {}, Number(dias) || 30);
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'gerente', 'dueno')
  @Post()
  guardar(@Body() dto: GuardarRecepcion, @Req() req: any) {
    return this.recepcion.guardar(dto ?? {}, req.usuario ?? {});
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'comprador', 'gerente', 'dueno')
  @Get(':id')
  una(@Param('id') id: string, @Req() req: any) {
    return this.recepcion.una(id, req.usuario ?? {});
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'comprador', 'gerente', 'dueno')
  @Post(':id/anular')
  anular(@Param('id') id: string, @Body() dto: { motivo?: string }, @Req() req: any) {
    return this.recepcion.anular(id, dto?.motivo ?? '', req.usuario ?? {});
  }

  @Roles('op_salon', 'fiambreria', 'deposito', 'comprador', 'gerente', 'dueno')
  @Post(':id/recuperar')
  recuperar(@Param('id') id: string, @Req() req: any) {
    return this.recepcion.recuperar(id, req.usuario ?? {});
  }
}

// Conciliaciones: lo que llegó contra lo que se cargó. Es de administración y compras: depósito,
// salón y fiambrería no entran (administrativo entra por comprador).
@Controller('conciliaciones')
export class ConciliacionesController {
  constructor(private readonly recepcion: RecepcionService) {}

  @Roles('comprador', 'gerente', 'dueno')
  @Get()
  tablero() {
    return this.recepcion.tablero();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('comprobantes')
  comprobantes(@Query('proveedorId') proveedorId: string) {
    return this.recepcion.comprobantesDe(proveedorId);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('cruce')
  cruce(@Query('recepciones') recepciones: string, @Query('id') id: string) {
    return this.recepcion.verCruce(String(recepciones ?? '').split(',').filter(Boolean), id);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('cerrar')
  cerrar(@Body() dto: { recepcionIds?: string[]; facturaId?: string }, @Req() req: any) {
    return this.recepcion.cerrar(dto?.recepcionIds ?? [], dto?.facturaId, req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('revisar')
  revisar(@Body() dto: { ids?: string[]; nota?: string }, @Req() req: any) {
    return this.recepcion.revisar(dto?.ids ?? [], dto?.nota ?? '', req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('volver-a-revisar')
  volverARevisar(@Body() dto: { ids?: string[] }, @Req() req: any) {
    return this.recepcion.volverARevisar(dto?.ids ?? [], req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('sin-factura')
  sinFactura(@Body() dto: { remitoIds?: string[]; sinFactura?: boolean }, @Req() req: any) {
    return this.recepcion.marcarSinFactura(dto?.remitoIds ?? [], dto?.sinFactura !== false, req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('facturas/:id/esperar-nc')
  esperarNc(@Param('id') id: string, @Req() req: any) {
    return this.recepcion.esperarNotaDeCredito(id, req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('sin-producto/:id')
  resolver(@Param('id') id: string, @Body() dto: { sku?: string; descartar?: string; cantidad?: number | null }, @Req() req: any) {
    return this.recepcion.resolverSinProducto(id, dto ?? {}, req.usuario ?? {});
  }

  // saca stock: solo quien ya puede anular una factura (sin herencia: comprador no)
  @SinHerencia()
  @Roles('administrativo', 'gerente', 'dueno')
  @Post('remitos/:id/deshacer')
  deshacerIngreso(@Param('id') id: string, @Body() dto: { motivo?: string }, @Req() req: any) {
    return this.recepcion.anularIngresoSinPrecio(id, dto?.motivo ?? '', req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post(':id/separar')
  separar(@Param('id') id: string, @Body() dto: { skus?: string[] }, @Req() req: any) {
    return this.recepcion.separar(id, dto?.skus ?? [], req.usuario ?? {});
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post(':id/deshacer')
  deshacer(@Param('id') id: string, @Req() req: any) {
    return this.recepcion.deshacer(id, req.usuario ?? {});
  }
}
