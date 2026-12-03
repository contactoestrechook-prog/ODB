import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors, Res } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MesaComprasService } from './mesa-compras.service';
import { ComprasService } from './compras.service';
import type { AprobarDto, CrearOcDto, EntradaDirectaDto, RecibirDto } from './compras.service';
import { ListasService } from '../listas/listas.service';
import { Roles } from '../auth/decorators';

@Controller()
export class ComprasController {
  constructor(
    private readonly compras: ComprasService,
    private readonly listas: ListasService, private readonly mesa: MesaComprasService) {}

  // Pedido exportado del portal del proveedor (Excel/CSV/PDF): lo lee, matchea
  // contra el catálogo y devuelve los renglones listos para precargar la OC.
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/ordenes/importar')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 15 * 1024 * 1024 } }))
  importarPedido(
    @UploadedFile() archivo: Express.Multer.File,
    @Body('proveedorId') proveedorId: string,
  ) {
    if (!archivo) throw new BadRequestException('Subí el pedido exportado del proveedor (máx. 15MB)');
    return this.listas.analizarPedido(archivo, proveedorId);
  }

  // FOTO de la factura/remito que llegó con la mercadería: la IA extrae
  // proveedor, renglones e impuestos y devuelve la propuesta para revisar.
  // La confirmación va por /compras/entrada-directa (con factura incluida).
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto')
  @UseInterceptors(
    FileInterceptor('archivo', {
      // 32 MB: cubre un PDF de varias hojas y cualquier foto de celular sin achicar.
      // (Las fotos igual llegan ya comprimidas desde el navegador.)
      limits: { fileSize: 32 * 1024 * 1024 },
      // Aceptamos foto (JPG/PNG/WEBP/HEIC…) o PDF. Antes solo dejaba pasar imágenes
      // y descartaba los PDF en silencio.
      fileFilter: (_req, archivo, cb) =>
        cb(null, /^image\//.test(archivo.mimetype) || archivo.mimetype === 'application/pdf' || /\.pdf$/i.test(archivo.originalname ?? '')),
    }),
  )
  entradaFoto(@UploadedFile() archivo: Express.Multer.File, @Body('aclaraciones') aclaraciones?: string, @Req() req?: any) {
    if (!archivo) throw new BadRequestException('Subí una foto o el PDF de la factura/remito (máx. 32MB)');
    // Se responde al instante con el id: la lectura sigue en segundo plano y la
    // pantalla pregunta por el resultado. Un comprobante grande tarda minutos y
    // el gateway corta la conexión a los cinco.
    return this.listas.encolarComprobanteFoto(archivo, aclaraciones, req?.usuario?.sub);
  }

  // LA FACTURA A MANO (19/11/2026): sin que la IA lea. De cero (con o sin la
  // foto o el PDF como original) o desde una factura ya leída cuyos renglones
  // no sirven (`desdeLecturaId`). Vuelve el id de una lectura lista, sin renglones.
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto/a-mano')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: { fileSize: 32 * 1024 * 1024 },
      fileFilter: (_req, archivo, cb) =>
        cb(null, /^image\//.test(archivo.mimetype) || archivo.mimetype === 'application/pdf' || /\.pdf$/i.test(archivo.originalname ?? '')),
    }),
  )
  entradaAMano(@UploadedFile() archivo: Express.Multer.File | undefined, @Body() b: any, @Req() req: any) {
    // por formulario (con el original) los datos llegan como texto
    const deTexto = (v: unknown) => {
      if (typeof v !== 'string') return v;
      try { return JSON.parse(v); } catch { return undefined; }
    };
    return this.listas.crearLecturaAMano({
      desdeLecturaId: b?.desdeLecturaId || undefined,
      proveedorId: b?.proveedorId || undefined,
      comprobante: deTexto(b?.comprobante),
      impuestos: deTexto(b?.impuestos),
    }, archivo ?? null, req?.usuario?.sub);
  }

  @Get('compras/entrada-foto/:id')
  estadoEntradaFoto(@Param('id') id: string) {
    return this.listas.estadoLecturaComprobante(id);
  }

  // Bandeja de lectura: hasta 5 facturas a la vez, cada una en su carril
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/entrada-foto/:id/original')
  originalDeLectura(@Param('id') id: string) {
    return this.listas.originalDeLectura(id);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/lecturas')
  bandejaLecturas(@Req() req: any) {
    return this.listas.bandejaLecturas(req.usuario?.sub, req.usuario?.rol);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto/:id/abrir')
  abrirLectura(@Param('id') id: string) {
    return this.listas.marcarLectura(id, 'abierta_en');
  }

  // la factura a medio cargar se guarda sola (3/11/2026): solo lo que cambió la persona
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto/:id/borrador')
  guardarBorrador(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.listas.guardarBorrador(id, b?.borrador ?? null, req?.usuario?.sub);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto/:id/descartar')
  descartarLectura(@Param('id') id: string) {
    return this.listas.marcarLectura(id, 'descartada_en');
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/entrada-foto/:id/releer')
  releerLectura(@Param('id') id: string, @Body() b: { aclaraciones?: string }, @Req() req: any) {
    return this.listas.releerConAclaraciones(id, b?.aclaraciones ?? '', req.usuario?.sub);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno', 'op_salon')
  @Get('proveedores')
  proveedores() {
    return this.compras.proveedores();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('proveedores')
  crearProveedor(@Body() dto: any) {
    return this.compras.crearProveedor(dto);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Patch('proveedores/:id')
  editarProveedor(@Param('id') id: string, @Body() dto: any) {
    return this.compras.editarProveedor(id, dto);
  }

  // remarcación aprendida por producto (y la sugerida del rubro como respaldo)
  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Get('compras/remarcacion')
  remarcacion(@Query('proveedorId') proveedorId: string, @Query('skus') skus: string) {
    return this.compras.remarcacionDe(proveedorId, String(skus ?? '').split(',').filter(Boolean));
  }

  // Los remitos de este proveedor que esperan su factura (10/11/2026): la carga
  // de facturas los cruza solos y carga solo la factura, sin sumar stock otra vez
  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Get('compras/remitos-esperando')
  remitosEsperando(@Query('proveedorId') proveedorId: string, @Query('numero') numero?: string, @Query('archivo') archivo?: string) {
    return this.compras.remitosEsperando(proveedorId, { numero, archivoUrl: archivo });
  }

  // Lo que entró a $0 de este proveedor y espera precio (10/10/2026): la carga
  // de facturas lo ofrece como «solo precio, no suma stock»
  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Get('compras/precio-cero')
  precioCero(@Query('proveedorId') proveedorId: string) {
    return this.compras.pendientesPrecioCero(proveedorId);
  }

  // El dueño teclea su PIN para autorizar el prorrateo de cajas regaladas
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/autorizar-prorrateo')
  autorizarProrrateo(@Body() b: { pin: string }, @Req() req: any) {
    return this.compras.autorizarProrrateo(String(b?.pin ?? ''), req.usuario?.sub);
  }

  // ---------- pedido a proveedor (pantalla de celular de backoffice) ----------

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/proveedores-lista')
  proveedoresConLista() {
    return this.compras.proveedoresConLista();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/proveedores/:id/catalogo')
  catalogoProveedor(
    @Param('id') id: string,
    @Query('sucursalId') sucursalId?: string,
    @Query('q') q?: string,
    @Query('todo') todo?: string,
  ) {
    return this.compras.catalogoProveedor(id, { sucursalId, q, todo: todo === '1' });
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/proveedores/:id/catalogo')
  agregarAListaProveedor(@Param('id') id: string, @Body() b: { sku: string; codigoProveedor?: string }) {
    return this.compras.agregarAListaProveedor(id, b?.sku, b?.codigoProveedor);
  }

  // El pedido a medio cargar (4/11/2026): se guarda por proveedor y sucursal
  // para que no se pierda y lo pueda seguir cualquiera. Quién lo cargó sale del token.
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/proveedores/:id/borrador')
  borradorPedido(@Param('id') id: string, @Query('sucursalId') sucursalId?: string) {
    return this.compras.borradorPedido(id, String(sucursalId ?? ''));
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/proveedores/:id/borrador')
  guardarBorradorPedido(@Param('id') id: string, @Body() b: { sucursalId?: string; items?: unknown }, @Req() req: any) {
    return this.compras.guardarBorradorPedido(id, String(b?.sucursalId ?? ''), b?.items, req.usuario?.sub);
  }

  // Nota de pedido sin proveedor (10/11/2026): se arma primero, el proveedor
  // se asigna después renglón por renglón (cada uno es una orden de siempre)
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/notas-pedido')
  notasPedido() {
    return this.compras.notasPedido();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/notas-pedido/productos')
  faltantesNota(@Query('sucursalId') sucursalId?: string, @Query('q') q?: string) {
    return this.compras.faltantesNota(String(sucursalId ?? ''), q);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/notas-pedido')
  guardarNotaPedido(@Body() b: { id?: string; sucursalId?: string; titulo?: string; renglones?: unknown }, @Req() req: any) {
    return this.compras.guardarNotaPedido(b ?? {}, req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/notas-pedido/:id/asignar')
  asignarProveedorNota(@Param('id') id: string, @Body() b: { proveedorId?: string; skus?: string[] }, @Req() req: any) {
    return this.compras.asignarProveedorNota(id, b ?? {}, req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/notas-pedido/:id/anular')
  anularNotaPedido(@Param('id') id: string, @Req() req: any) {
    return this.compras.anularNotaPedido(id, req.usuario?.sub);
  }

  // Parecidos (4/11/2026): qué hay de lo mismo —otra marca, otro tamaño— y
  // cuánto en cada sucursal, antes de pedirlo
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/parecidos')
  parecidos(@Query('sku') sku?: string, @Query('q') q?: string, @Query('proveedorId') proveedorId?: string) {
    return this.compras.parecidos(String(sku ?? ''), { q, proveedorId });
  }

  // Orden de pago en PDF: la autorización escrita para que salga la plata
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/ordenes-pago/:id/documento')
  async documentoOp(@Param('id') id: string, @Req() req: any, @Res() res: any) {
    const pdf = await this.compras.documentoOrdenPago(id, req.usuario?.sub);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="orden-pago-${id.slice(0, 8)}.pdf"`);
    res.send(pdf);
  }

  // Acta de recepción en PDF: lo que realmente bajó del camión
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/recepciones/:id/documento')
  async documentoRecepcion(@Param('id') id: string, @Req() req: any, @Res() res: any) {
    const pdf = await this.compras.documentoRecepcion(id, req.usuario?.sub);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="recepcion-${id.slice(0, 8)}.pdf"`);
    res.send(pdf);
  }

  // Orden de compra en PDF, con folio, para mandarle al proveedor
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/ordenes/:id/documento')
  async documentoOc(@Param('id') id: string, @Req() req: any, @Res() res: any) {
    const pdf = await this.compras.documentoOrdenCompra(id, req.usuario?.sub);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="orden-compra-${id.slice(0, 8)}.pdf"`);
    res.send(pdf);
  }

  // detalle de UNA orden, con sus remitos y sus facturas (backoffice entra por
  // 'comprador', que su rol implica)
  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Get('compras/ordenes/:id')
  ordenDetalle(@Param('id') id: string) {
    return this.compras.ordenDetalle(id);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/resumen')
  resumen() {
    return this.compras.resumen();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/sugerencias')
  sugerencias() {
    return this.compras.sugerencias();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/deuda')
  deuda() {
    return this.compras.deudaProveedores();
  }

  // ---- Mesa de compras: costeo asistido + aprobación del dueño ----

  // El comprador charla con el analista (texto, dictado o foto de la lista)
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/mesa/charla')
  mesaCharla(@Body() b: { mensajes: any[] }, @Req() req: any) {
    return this.mesa.charlar(b.mensajes ?? [], req.usuario?.sub);
  }

  // Bandeja del dueño: lo que espera su visto bueno
  @Roles('gerente', 'dueno')
  @Get('compras/propuestas')
  propuestas() {
    return this.mesa.pendientes();
  }

  // Aplicar cuesta plata: solo el dueño, y queda auditado
  @Roles('dueno')
  @Post('compras/propuestas/:id/aprobar')
  aprobarPropuesta(@Param('id') id: string, @Req() req: any) {
    return this.mesa.aprobar(id, req.usuario?.sub);
  }

  @Roles('gerente', 'dueno')
  @Post('compras/propuestas/:id/rechazar')
  rechazarPropuesta(@Param('id') id: string, @Body() b: { motivo?: string }, @Req() req: any) {
    return this.mesa.rechazar(id, b.motivo ?? '', req.usuario?.sub);
  }

  // LA RECEPCIÓN VIEJA SUMABA AL STOCK (Leandro, 1/12/2026: «la mercaderia se suma al stock recien
  // cuando administracion carga la factura no cuando deposito recibe»). Ahora se recibe en
  // POST /recepciones, que no mueve stock. Esto queda para una pantalla abierta desde antes: en
  // vez de sumar, le pide que se actualice.
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/recepcion')
  recepcionVieja() {
    throw new BadRequestException('Esta pantalla cambió: actualizala (tecla F5) y cargá de nuevo lo que llegó. No se guardó ni sumó nada.');
  }

  // Órdenes del proveedor que esperan mercadería: la recepción ofrece
  // "recibir contra la orden #N" en vez de crear otra orden directa
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/recepcion/ordenes')
  ordenesParaRecibir(@Query('proveedorId') proveedorId: string) {
    return this.compras.ordenesParaRecibir(proveedorId);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/recepcion/codigo/:codigo')
  productoPorCodigo(@Param('codigo') codigo: string) {
    return this.compras.productoPorCodigo(codigo);
  }

  // Vincular un código desconocido a un producto sin salir de la recepción
  @Roles('deposito', 'cajero', 'comprador', 'gerente', 'dueno')
  @Post('compras/recepcion/codigo')
  vincularCodigo(@Body() dto: any, @Req() req: any) {
    return this.compras.vincularCodigo({ ...dto, usuarioId: req.usuario?.sub });
  }

  // Conciliación remito↔factura (administración)
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/conciliacion')
  bandejaConciliacion() {
    return this.compras.bandejaConciliacion();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/conciliacion/cruce')
  cruce(@Query('facturaId') facturaId: string, @Query('remitos') remitos: string) {
    return this.compras.cruceRemitosFactura(facturaId, String(remitos ?? '').split(',').filter(Boolean));
  }

  @Roles('gerente', 'dueno')
  @Post('compras/conciliacion/confirmar')
  confirmarConciliacion(@Body() dto: any, @Req() req: any) {
    return this.compras.confirmarConciliacion(dto.facturaId, dto.remitoIds ?? [], req.usuario?.sub);
  }

  // Back office de facturas: listado con filtros + tablero de vencimientos
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/facturas')
  listarFacturas(@Query() q: any) {
    return this.compras.listarFacturas(q);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/facturas/resumen')
  resumenFacturas() {
    return this.compras.resumenFacturas();
  }

  // si registra pagos y anula directo (gerente, dueño o con el permiso; 25/11/2026). Antes de ':id'.
  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Get('compras/facturas/mi-permiso')
  miPermisoFacturas(@Req() req: any) {
    return this.compras.miPermisoFacturas(req.usuario);
  }

  // (antes de ':id': si no, 'cambios' se toma como un id de factura)
  @Roles('gerente', 'dueno', 'comprador', 'deposito')
  @Get('compras/facturas/cambios')
  listarCambiosFactura(@Query() q: any) {
    return this.compras.listarCambiosFactura(q);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/facturas/:id')
  facturaDetalle(@Param('id') id: string) {
    return this.compras.facturaDetalle(id);
  }

  // Solicitudes de cambio: las pide quien carga (backoffice/comprador/depósito),
  // las ve gerencia, las aprueba un dueño. Van ANTES de ':id' para que la ruta
  // 'compras/facturas/cambios' no se tome como un id.
  @Roles('dueno')
  @Post('compras/facturas/cambios/:id/aprobar')
  aprobarCambioFactura(@Param('id') id: string, @Body() b: { respuesta?: string }, @Req() req: any) {
    return this.compras.resolverCambioFactura(id, 'aprobar', b?.respuesta, req.usuario?.sub);
  }

  @Roles('dueno')
  @Post('compras/facturas/cambios/:id/rechazar')
  rechazarCambioFactura(@Param('id') id: string, @Body() b: { respuesta?: string }, @Req() req: any) {
    return this.compras.resolverCambioFactura(id, 'rechazar', b?.respuesta, req.usuario?.sub);
  }

  @Roles('comprador', 'deposito', 'gerente', 'dueno')
  @Post('compras/facturas/:id/solicitar-cambio')
  solicitarCambioFactura(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.compras.solicitarCambioFactura(id, b ?? {}, req.usuario?.sub);
  }

  @Roles('gerente', 'dueno')
  @Patch('compras/facturas/:id')
  editarFactura(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.editarFactura(id, dto, req.usuario?.sub);
  }

  @Roles('administrativo', 'gerente', 'dueno')
  @Post('compras/facturas/:id/anular')
  async anularFactura(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    await this.compras.exigirPagarAnular(req.usuario);
    return this.compras.anularFactura(id, dto?.motivo ?? '', req.usuario?.sub);
  }

  // corregir lo que entró con la factura (18/11/2026); quien no es gerente ni dueño lo pide
  // por solicitar-cambio con tipo 'renglones' y lo aprueba un dueño
  @Roles('gerente', 'dueno')
  @Post('compras/facturas/:id/renglones')
  corregirRenglonesFactura(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.corregirRenglonesFactura(id, dto ?? {}, req.usuario?.sub);
  }

  // corregir una factura YA registrada desde la pantalla de carga (20/11/2026): la
  // pantalla pregunta si ya está y, si está, la corrige en vez de registrarla dos veces.
  // Quien no es gerente ni dueño queda como pedido de cambio (lo aprueba un dueño).
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/factura-registrada')
  facturaRegistrada(@Query('proveedorId') proveedorId: string, @Query('numero') numero: string) {
    return this.compras.facturaRegistrada(proveedorId, numero);
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Post('compras/facturas/:id/corregir-con-carga')
  corregirConCarga(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.corregirConCarga(id, dto ?? {}, req.usuario ?? {});
  }

  // ¿es la primera factura de este proveedor? (para ofrecer «Compra eventual», 18/11/2026)
  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/proveedores/:id/primera-compra')
  primeraCompraProveedor(@Param('id') id: string) {
    return this.compras.primeraCompraProveedor(id);
  }

  @Roles('administrativo', 'gerente', 'dueno')
  @Post('compras/facturas/:id/pagos')
  async pagoFactura(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    await this.compras.exigirPagarAnular(req.usuario);
    return this.compras.pagoFactura(id, dto, req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/ordenes-pago')
  ordenesPago() {
    return this.compras.ordenesPago();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/facturas')
  registrarFactura(@Body() dto: any, @Req() req: any) {
    return this.compras.registrarFactura(dto, req.usuario?.sub);
  }

  // Órdenes de pago: crear (queda pendiente) → aprobar (dueño) → pagar
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/ordenes-pago')
  crearOP(@Body() dto: any) {
    return this.compras.crearOrdenPago(dto);
  }

  @Roles('dueno')
  @Post('compras/ordenes-pago/:id/aprobar')
  aprobarOP(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.aprobarOrdenPago(id, { ...dto, usuarioId: req.usuario?.sub });
  }

  @Roles('dueno')
  @Post('compras/ordenes-pago/:id/rechazar')
  rechazarOP(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.rechazarOrdenPago(id, { ...dto, usuarioId: req.usuario?.sub });
  }

  @Roles('gerente', 'dueno')
  @Post('compras/ordenes-pago/:id/pagar')
  pagarOP(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.pagarOrdenPago(id, { ...dto, usuarioId: req.usuario?.sub });
  }

  @Roles('deposito', 'comprador', 'gerente', 'dueno')
  @Get('compras/ordenes')
  ordenes() {
    return this.compras.ordenes();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/ordenes')
  crear(@Body() dto: CrearOcDto) {
    return this.compras.crear(dto);
  }

  // Quién aprueba sale del TOKEN, nunca del cuerpo del pedido. Una firma que
  // el cliente puede elegir no es una firma: el papel diría "aprobada por Juan
  // Pablo" porque alguien escribió su id, no porque él haya entrado.
  @Roles('dueno')
  @Post('compras/ordenes/:id/aprobar')
  aprobar(@Param('id') id: string, @Body() dto: AprobarDto, @Req() req: any) {
    return this.compras.aprobar(id, { ...dto, usuarioId: req.usuario?.sub });
  }

  @Roles('dueno')
  @Post('compras/ordenes/:id/rechazar')
  rechazar(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.rechazar(id, { ...dto, usuarioId: req.usuario?.sub });
  }

  // Suma al stock: es de administración, no de quien recibe (1/12/2026). Lo mismo corregir un
  // ingreso y la entrada directa.
  @Roles('administrativo', 'gerente', 'dueno')
  @Post('compras/ordenes/:id/recibir')
  recibir(@Param('id') id: string, @Body() dto: RecibirDto, @Req() req: any) {
    // el movimiento de stock queda a nombre de quien recibió (token, no cuerpo)
    return this.compras.recibir(id, { ...dto, usuarioId: req.usuario?.sub ?? dto.usuarioId });
  }

  // Corregir un ingreso ya recibido (7/10/2026): los mismos roles que cargan
  // entradas directas; queda a nombre de quien corrige (token).
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/ordenes/:id/corregir-ingreso')
  corregirIngreso(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.compras.corregirIngreso(id, { renglones: dto?.renglones ?? [], motivo: dto?.motivo ?? '', usuarioId: req.usuario?.sub });
  }

  // Llegó mercadería sin OC previa (compra directa / remito del reparto):
  // se registra igual, con OC retroactiva trazable y regla de oro.
  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/entrada-directa')
  entradaDirecta(@Body() dto: EntradaDirectaDto, @Req() req: any) {
    return this.compras.entradaDirecta({ ...dto, usuarioId: dto.usuarioId ?? req.usuario?.sub });
  }

  // SUMAR MERCADERÍA POR REMITO (Leandro, 3/12/2026): los mismos roles que la entrada directa
  // (administrativo entra por comprador). El stock suma con el remito y se dice cómo se pagó, todo
  // junto. Queda a nombre de quien lo carga (token, nunca el cuerpo). La foto del remito es opcional.
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/sumar-por-remito/opciones')
  opcionesSumarPorRemito(@Req() req: any) {
    return this.compras.opcionesPagoRemito(req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/sumar-por-remito')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: { fileSize: 32 * 1024 * 1024 },
      fileFilter: (_req, archivo, cb) =>
        cb(null, /^image\//.test(archivo.mimetype) || archivo.mimetype === 'application/pdf' || /\.pdf$/i.test(archivo.originalname ?? '')),
    }),
  )
  sumarPorRemito(@UploadedFile() archivo: Express.Multer.File | undefined, @Body() b: any, @Req() req: any) {
    // con foto llega como formulario (los datos en «datos», como texto); sin foto, como JSON
    let datos = b;
    if (typeof b?.datos === 'string') {
      try { datos = JSON.parse(b.datos); } catch { throw new BadRequestException('Faltan los datos del remito'); }
    }
    const subirFoto = archivo?.buffer?.length
      ? async () => {
          const esPdf = /\.pdf$/i.test(archivo.originalname ?? '') || archivo.mimetype === 'application/pdf';
          const ruta = await this.listas.guardarOriginal(archivo, esPdf, 'remitos');
          if (!ruta) throw new BadRequestException('No se pudo guardar la foto del remito. Probá de nuevo, o cargalo sin la foto. No se sumó nada.');
          return ruta;
        }
      : undefined;
    return this.compras.sumarPorRemito(datos, req.usuario?.sub, subirFoto);
  }

  // lo que quedó a pagar con un remito sin factura (Compras › Órdenes de pago)
  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/remitos-a-pagar')
  remitosAPagar() {
    return this.compras.remitosAPagar();
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Post('compras/remitos/:id/pagar')
  pagarRemito(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.compras.pagarRemito(id, b ?? {}, req.usuario?.sub);
  }

  @Roles('comprador', 'gerente', 'dueno')
  @Get('compras/remitos/:id/foto')
  fotoRemito(@Param('id') id: string) {
    return this.compras.fotoRemito(id);
  }
}
