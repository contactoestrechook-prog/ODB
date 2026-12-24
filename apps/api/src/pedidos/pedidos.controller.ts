import { TEXTO_TIENDA_CERRADA, tiendaCerrada } from '../comun/tienda-cerrada';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, Param, Patch, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { PedidosService } from './pedidos.service';
import type { PedidoYaPayload } from './pedidos.service';
import { ParaCualquierRol, Publico, Roles, SinHerencia } from '../auth/decorators';
import { loQueVeElQueArma, soloArma } from '../auth/roles';
import { LimitadorTasa } from '../comun/limitador';
import { MEDIOS_AL_ENTREGAR } from './envios';
import { ipDelCliente } from '../comun/netlify-firma';

// POST /app/pedidos es público (guest checkout de la app del cliente, sin
// login) y reserva stock real: sin límite, cualquiera podría bombardearlo
// para bloquear stock de productos ajenos. Tope bajo por IP.
const limitadorPedidosApp = new LimitadorTasa(Number(process.env.ODB_APP_PEDIDOS_HORA ?? 6), 3_600_000);

// Medios aceptados al entregar un pedido. Cuenta corriente queda afuera a
// propósito: exige validar el límite del cliente y generar la deuda, y eso vive
// en el circuito de ventas. Si entrara por acá, la mercadería saldría del local
// sin plata y sin deuda registrada.
// más la cuenta corriente: factura y deja la deuda en la cuenta del cliente (25/11/2026)
const MEDIOS_ENTREGA = [...MEDIOS_AL_ENTREGAR, 'cta_cte'];

function medioValido(medioPago?: string): string | undefined {
  const medio = medioPago?.trim();
  if (medio && !MEDIOS_ENTREGA.includes(medio)) {
    throw new BadRequestException(`Medio de pago inválido: usá ${MEDIOS_ENTREGA.join(', ')}`);
  }
  return medio || undefined;
}

@Controller()
export class PedidosController {
  constructor(
    private readonly pedidos: PedidosService,
    private readonly jwt: JwtService,
  ) {}

  // Si llega un token de cliente, devuelve su id para atribuirle el pedido
  // (la web loguea por email; el pedido suma puntos e historial). Opcional: el
  // guest checkout sigue funcionando sin token.
  private async clienteDeToken(auth?: string): Promise<string | undefined> {
    const token = (auth ?? '').replace(/^Bearer /, '');
    if (!token) return undefined;
    try {
      const p = await this.jwt.verifyAsync(token);
      return p.rol === 'cliente' && p.sub ? p.sub : undefined;
    } catch {
      return undefined;
    }
  }

  // Webhook real de PedidosYa: configurar la URL pública + token en el portal de partners.
  // Hasta tener las credenciales, el simulador genera pedidos idénticos.
  @Publico()
  @Post('pedidosya/webhook')
  webhook(
    @Body() payload: PedidoYaPayload,
    @Headers('x-webhook-token') tokenHeader?: string,
    @Query('token') tokenQuery?: string,
  ) {
    const esperado = process.env.PEDIDOSYA_WEBHOOK_TOKEN;
    if (!esperado) {
      // fail-closed: sin token configurado no se aceptan pedidos externos
      throw new UnauthorizedException('Webhook de PedidosYa sin configurar');
    }
    // preferimos el header (no queda en logs/proxies); el query se mantiene por compatibilidad
    const recibido = tokenHeader ?? tokenQuery ?? '';
    const a = Buffer.from(recibido);
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Token de webhook inválido');
    }
    return this.pedidos.recibirDePedidosYa(payload);
  }

  @Roles('gerente', 'dueno')
  @Post('pedidosya/simular')
  simular() {
    const ejemplos: PedidoYaPayload[] = [
      {
        orderId: Math.floor(100000 + Math.random() * 900000),
        customer: { name: 'Cliente PedidosYa' },
        items: [
          // sin código: los de prueba (CER-0001, VIN-0005) están dados de baja
          { name: 'Cerveza Quilmes lata 473', quantity: 6 },
          { name: 'fernet branca 750', quantity: 1 },
          { name: 'picada aceitunas verdes', quantity: 1 },
        ],
        notes: 'Tocar timbre depto 3B',
      },
      {
        orderId: Math.floor(100000 + Math.random() * 900000),
        customer: { name: 'Cliente PedidosYa' },
        items: [
          { name: 'coca cola original 2.25', quantity: 2 },
          { name: 'jamon crudo feteado', quantity: 1 },
          { name: 'queso brie', quantity: 1 },
          { name: 'Zuccardi Serie A Malbec', quantity: 1 },
        ],
      },
    ];
    return this.pedidos.recibirDePedidosYa(ejemplos[Math.floor(Math.random() * ejemplos.length)], { simulado: true });
  }

  // Pedido por WhatsApp: la IA interpreta el mensaje del cliente → preview → crear
  @Roles('cajero', 'gerente', 'dueno', 'deposito')
  @Post('pedidos/whatsapp/analizar')
  analizarWa(@Body() b: { texto: string }) {
    return this.pedidos.analizarWhatsApp(b.texto);
  }

  @Roles('cajero', 'gerente', 'dueno', 'deposito')
  @Post('pedidos/whatsapp')
  crearWa(@Body() b: { items: any[]; nombre?: string; notas?: string; dni?: string }, @Req() req: any) {
    return this.pedidos.recibirWhatsApp(b, req.usuario?.sub);
  }

  // LO QUE HACE SONAR «LLEGÓ UN PEDIDO» EN TODAS LAS MÁQUINAS (regla con candado,
  // Leandro, 21/11/2026: «en todas las máquinas, sin excepción»): los pedidos sin
  // tomar, para CUALQUIER rol con sesión (también el que solo arma, fiambrería,
  // administración). Tomarlo sigue siendo de la caja: ver pedidos/:id/tomar.
  // Candado: alarma-escandalosa.spec.ts.
  @ParaCualquierRol()
  @Get('pedidos/sin-tomar')
  async sinTomar() {
    const lista = await this.pedidos.cola(['recibido', 'pagado']);
    return (lista as any[]).filter((p) => !p.tomado_por);
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('pedidos')
  async cola(@Req() req: any) {
    const lista = await this.pedidos.cola();
    // el que solo arma ve lo suyo (20/11/2026): Depósito, Pedidos y la ventana
    // «Llegó un pedido» leen de acá
    return soloArma(req.usuario) ? loQueVeElQueArma(lista, req.usuario?.sub) : lista;
  }

  // Entregados, en camino y cancelados de los últimos días (6/10/2026: el panel no tenía historial).
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('pedidos/terminados')
  terminados(@Query('dias') dias?: string, @Req() req?: any) {
    // lo terminado sale de la pantalla del que arma (20/11/2026)
    if (soloArma(req?.usuario)) return [];
    return this.pedidos.terminados(Number(dias) || 7);
  }

  // "Lo tomo": queda quién recibió el pedido (6/10/2026).
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/tomar')
  tomar(@Param('id') id: string, @Req() req: any) {
    return this.pedidos.tomar(id, req.usuario?.sub);
  }

  // «Soltarlo»: deshace el «Lo tomo» (21/11/2026). Vuelve a sonar en las cajas.
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/soltar')
  soltar(@Param('id') id: string, @Req() req: any) {
    if (soloArma(req.usuario)) throw new ForbiddenException('Los pedidos los toma y los suelta la caja');
    return this.pedidos.soltar(id, req.usuario ?? {});
  }

  // Un paso atrás: un «listo» o un «salió» marcados por error (21/11/2026).
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Post('pedidos/:id/deshacer')
  deshacer(@Param('id') id: string, @Req() req: any) {
    if (soloArma(req.usuario)) throw new ForbiddenException('Eso lo vuelve atrás la caja. Si lo finalizaste sin querer, usá «Deshacer» apenas lo terminás.');
    return this.pedidos.deshacer(id, req.usuario?.sub);
  }

  // Deshacer un «Entregado» marcado por error (Leandro, 8/12/2026): SOLO DUEÑOS. Anula el ticket de
  // la entrega, vuelve a reservar y el pedido vuelve a Listo o En camino. Pide el motivo.
  @Roles('dueno')
  @SinHerencia()
  @Post('pedidos/:id/deshacer-entrega')
  // corregir: true = «Editar pedido» sobre un entregado (se lo llevó y algo quedó mal)
  deshacerEntrega(@Param('id') id: string, @Body() body: { motivo?: string; corregir?: boolean }, @Req() req: any) {
    return this.pedidos.deshacerEntrega(id, body?.motivo, req.usuario?.sub, body?.corregir === true);
  }

  // Quién hizo cada cosa con el pedido, y cuándo.
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('pedidos/:id/historial')
  historial(@Param('id') id: string) {
    return this.pedidos.historial(id);
  }

  // --- Endpoints públicos para la app del cliente ---
  // Guest checkout intencional (sin login obligatorio); el límite por IP es
  // la defensa contra bombardeo automatizado que reserve stock ajeno.
  @Publico()
  @Post('app/pedidos')
  async crearDesdeApp(
    @Body() body: { tipo?: 'pickup' | 'domicilio'; items: { sku: string; cantidad: number }[]; dni?: string; destino?: any; origen?: string; contacto?: { nombre?: string; telefono?: string }; notas?: string },
    @Headers('authorization') auth?: string,
    @Req() req?: any,
  ) {
    if (tiendaCerrada()) throw new BadRequestException(TEXTO_TIENDA_CERRADA);
    // la IP real de quien compra en la web (pase /api de Netlify, firmado): 11/12/2026
    if (limitadorPedidosApp.superaLimite(ipDelCliente(req))) {
      throw new BadRequestException('Demasiados pedidos desde esta conexión. Probá de nuevo en un rato.');
    }
    const clienteId = await this.clienteDeToken(auth);
    return this.pedidos.crearDesdeApp({ ...body, clienteId });
  }

  // Sucursal central (única con pick-up): la app la muestra como punto de retiro.
  @Publico()
  @Get('sucursal-pickup')
  sucursalPickup() {
    return this.pedidos.sucursalPickup();
  }

  @Publico()
  @Get('app/pedidos/:id')
  obtener(@Param('id') id: string) {
    return this.pedidos.obtener(id);
  }

  // El cliente reporta su ubicación; si está llegando, se le asigna estacionamiento.
  @Publico()
  @Post('app/pedidos/:id/ubicacion')
  ubicacion(@Param('id') id: string, @Body() body: { lat: number; lng: number }) {
    return this.pedidos.reportarUbicacion(id, body.lat, body.lng);
  }

  @Publico()
  @Get('app/pedidos/:id/seguimiento')
  seguimiento(@Param('id') id: string) {
    return this.pedidos.seguimiento(id);
  }

  // --- Mercado Pago ---
  @Publico()
  @Post('app/pedidos/:id/pago')
  pago(@Param('id') id: string) {
    return this.pedidos.crearPreferenciaMP(id);
  }

  @Publico()
  @Post('mercadopago/webhook')
  webhookMP(@Body() body: any, @Query() query: any, @Headers() headers: Record<string, string>) {
    return this.pedidos.webhookMP(body, query, headers);
  }

  @Publico()
  @Get('pago/ok')
  @Header('Content-Type', 'text/html; charset=utf-8')
  pagoOk() {
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pago O.D.B</title></head>
<body style="margin:0;font-family:system-ui,sans-serif;background:#1A1412;color:#F4EEE4;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center">
<div style="padding:32px"><div style="font-size:54px">🍷</div>
<h1 style="color:#C9A96E;letter-spacing:3px;margin:8px 0 0">O.D.B</h1>
<p style="font-size:20px;font-weight:700;margin:18px 0 6px">¡Listo!</p>
<p style="color:#cfc4b8">Ya podés volver a la app O.D.B para ver tu pedido.</p></div></body></html>`;
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('estacionamientos')
  estacionamientos(@Query('sucursalId') sucursalId?: string) {
    return this.pedidos.estacionamientos(sucursalId);
  }

  // --- Delivery a domicilio ---
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Patch('pedidos/:id/repartidor')
  asignarRepartidor(@Param('id') id: string, @Body() body: { repartidorId?: string | null }, @Req() req: any) {
    // repartidorId vacío = sacarle el repartidor (no si ya está en la calle)
    return this.pedidos.asignarRepartidor(id, body?.repartidorId, req.usuario?.sub);
  }

  // «Mis entregas»: los envíos que lleva quien entra. Desde el 21/10/2026 un
  // envío puede salir con alguien de caja o depósito (no hay repartidores
  // cargados): esa persona también tiene que ver la dirección, el teléfono y
  // qué cobrar, y poder marcarlo entregado. Cada uno ve solo los suyos.
  // @SinHerencia: administrativo no lleva envíos (quienLleva no lo ofrece)
  @Roles('repartidor', 'cajero', 'deposito', 'gerente', 'dueno')
  @SinHerencia()
  @Get('repartidor/mis-entregas')
  misEntregas(@Req() req: any) {
    return this.pedidos.misEntregas(req.usuario.sub);
  }

  @Roles('repartidor', 'cajero', 'deposito', 'gerente', 'dueno')
  @SinHerencia()
  @Post('repartidor/pedidos/:id/ubicacion')
  repartidorUbicacion(@Param('id') id: string, @Body() body: { lat: number; lng: number }, @Req() req: any) {
    // cada uno manda la ubicación de lo que lleva; dueño y encargado, de cualquiera
    const soloDe = ['gerente', 'dueno'].includes(req.usuario?.rol) ? undefined : req.usuario?.sub;
    return this.pedidos.repartidorUbicacion(id, body.lat, body.lng, soloDe);
  }

  // El DNI sale del token del cliente (no del path): así nadie puede enumerar
  // la base de clientes probando DNIs ajenos.
  @Roles('cliente')
  @Get('app/perfil')
  perfil(@Req() req: any) {
    return this.pedidos.perfil(req.usuario.dni);
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno', 'repartidor')
  @Post('pedidos/:id/avanzar')
  async avanzar(@Param('id') id: string, @Body() body: { estado: string; medioPago?: string; repartidorId?: string; clienteCtaCte?: string }, @Req() req: any) {
    const medio = medioValido(body.medioPago);
    await this.soloSiLoLleva(id, req);
    // despachar un envío: quién lo lleva (21/10/2026, sin eso no sale); a cuenta corriente, de quién es la cuenta
    return this.pedidos.avanzar(id, body.estado, req.usuario?.sub, medio, { repartidorId: body.repartidorId || undefined, clienteCtaCte: body.clienteCtaCte || undefined });
  }

  // las cuentas corrientes abiertas, para elegir al entregar a cuenta corriente (25/11/2026)
  @Roles('deposito', 'cajero', 'gerente', 'dueno', 'repartidor')
  @Get('cuentas-para-entregar')
  cuentasParaEntregar(@Query('q') q?: string) {
    return this.pedidos.cuentasParaEntregar(q);
  }

  // El repartidor solo toca los pedidos que lleva él (como la ubicación). Los
  // del local (caja, depósito, encargado) manejan cualquiera desde Pedidos.
  private async soloSiLoLleva(pedidoId: string, req: any) {
    if (req.usuario?.rol !== 'repartidor') return;
    if (!(await this.pedidos.loLleva(pedidoId, req.usuario?.sub))) {
      throw new ForbiddenException('Ese pedido no lo llevás vos: solo podés cambiar los que tenés en «Mis entregas».');
    }
  }

  // Al entregar faltaba stock: sacar ese producto del pedido o reemplazarlo por otro
  // administrativo prepara pedidos como depósito (6/11/2026): también resuelve el faltante
  @Roles('deposito', 'cajero', 'gerente', 'dueno', 'repartidor', 'administrativo')
  @SinHerencia()
  @Post('pedidos/:id/faltante')
  async resolverFaltante(@Param('id') id: string, @Body() body: { productoId: string; reemplazoSku?: string; cantidad?: number }, @Req() req: any) {
    // el repartidor está en la puerta del cliente: puede sacar, no cambiar por
    // otro, y solo en un pedido que lleva él
    if (body?.reemplazoSku && req.usuario?.rol === 'repartidor') throw new BadRequestException('Desde el reparto solo se puede sacar el producto');
    await this.soloSiLoLleva(id, req);
    return this.pedidos.resolverFaltante(id, body?.productoId, body?.reemplazoSku, body?.cantidad, req.usuario?.sub);
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('envios')
  envios() {
    return this.pedidos.enviosDomicilio();
  }

  // Quién puede llevar un envío: los repartidores activos y, si no hay o
  // están todos en la calle, alguien del local (21/10/2026)
  // administrativo despacha lo que preparó (6/11/2026): elige quién lo lleva,
  // pero ella no figura para llevarlo (no tiene «Mis entregas»)
  @Roles('deposito', 'cajero', 'gerente', 'dueno', 'administrativo')
  @SinHerencia()
  @Get('envios/quien-lleva')
  quienLleva() {
    return this.pedidos.quienLleva();
  }

  // «¿Se entregó o se cancela?» → se entregó: cierra un envío viejo que se
  // entregó sin que nadie lo marcara (registra la venta, sin WhatsApp al cliente).
  // efectivoEnCaja: quien cierra confirma que el efectivo está hoy en el cajón.
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @SinHerencia()
  @Post('envios/:id/se-entrego')
  seEntrego(@Param('id') id: string, @Body() body: { medioPago?: string; efectivoEnCaja?: boolean; clienteCtaCte?: string }, @Req() req: any) {
    return this.pedidos.seEntrego(id, req.usuario?.sub, medioValido(body?.medioPago), { efectivoEnCaja: body?.efectivoEnCaja === true, clienteCtaCte: body?.clienteCtaCte || undefined });
  }

  // Cambiar cuándo (fecha y franja) o corregir la dirección de un envío.
  // Cada campo es opcional: el que no viene no se toca; fecha vacía = lo antes posible.
  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @SinHerencia()
  @Patch('envios/:id')
  cambiarEnvio(
    @Param('id') id: string,
    @Body() body: { entregaFecha?: string | null; entregaFranja?: string | null; direccion?: string | null },
    @Req() req: any,
  ) {
    return this.pedidos.cambiarEnvio(
      id,
      { entregaFecha: body?.entregaFecha, entregaFranja: body?.entregaFranja, direccion: body?.direccion },
      req.usuario?.sub,
    );
  }

  @Roles('deposito', 'cajero', 'gerente', 'dueno')
  @Get('repartidores')
  repartidores() {
    return this.pedidos.repartidores();
  }
}
