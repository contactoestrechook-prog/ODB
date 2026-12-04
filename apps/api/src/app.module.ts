import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { SaludController } from './salud.controller';
import { AsistenteModule } from './asistente/asistente.module';
import { NovedadesController } from './novedades/novedades.controller';
import { ActividadController } from './actividad/actividad.controller';
import { MantenimientoController } from './mantenimiento/mantenimiento.controller';
import { supabaseProvider } from './supabase.provider';
import { CatalogoModule } from './catalogo/catalogo.module';
import { StockModule } from './stock/stock.module';
import { TraspasosModule } from './traspasos/traspasos.module';
import { DescuentosModule } from './descuentos/descuentos.module';
import { ComprasModule } from './compras/compras.module';
import { AbastecimientoModule } from './abastecimiento/abastecimiento.module';
import { PedidosProveedorModule } from './pedidos-proveedor/pedidos-proveedor.module';
import { ProveedoresModule } from './proveedores/proveedores.module';
import { VentasModule } from './ventas/ventas.module';
import { AuthModule } from './auth/auth.module';
import { ListasModule } from './listas/listas.module';
import { CajaModule } from './caja/caja.module';
import { SommelierModule } from './sommelier/sommelier.module';
import { AnalistaModule } from './analista/analista.module';
import { ExtrasModule } from './estadisticas/extras.module';
import { PedidosModule } from './pedidos/pedidos.module';
import { ClientesAuthModule } from './clientes-auth/clientes-auth.module';
import { CompraFacilModule } from './comprafacil/comprafacil.module';
import { InformesModule } from './informes/informes.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { FacturacionModule } from './facturacion/facturacion.module';
import { PromosModule } from './promos/promos.module';
import { DifusionesModule } from './difusiones/difusiones.module';
import { EficienciaModule } from './eficiencia/eficiencia.module';
import { ConexionesModule } from './conexiones/conexiones.module';
import { BuscarModule } from './buscar/buscar.module';
import { InventarioModule } from './inventario/inventario.module';
import { MensajesModule } from './mensajes/mensajes.module';
import { EventosModule } from './eventos/eventos.module';
import { FidelizacionModule } from './fidelizacion/fidelizacion.module';
import { FrioModule } from './frio/frio.module';
import { BalanzasModule } from './balanzas/balanzas.module';
import { SalonModule } from './salon/salon.module';
import { RecepcionModule } from './recepcion/recepcion.module';
import { ConciliacionModule } from './conciliacion/conciliacion.module';
import { MercadoPagoModule } from './mercadopago/mercadopago.module';
import { TarjetasModule } from './tarjetas/tarjetas.module';
import { ContableModule } from './contable/contable.module';
import { ComparadorModule } from './comparador/comparador.module';
import { RepartosModule } from './repartos/repartos.module';
import { RepartidoresModule } from './repartidores/repartidores.module';
import { GpsModule } from './gps/gps.module';
import { ListasVentaModule } from './listas-venta/listas-venta.module';
import { ChequesModule } from './cheques/cheques.module';
import { CajaDuenoModule } from './caja-dueno/caja-dueno.module';
import { RetirosSociosModule } from './retiros-socios/retiros-socios.module';
import { PresupuestosModule } from './presupuestos/presupuestos.module';
import { SyncModule } from './sync/sync.module';
import { TiendanubeModule } from './tiendanube/tiendanube.module';
import { AgenteModule } from './agente/agente.module';
import { BotModule } from './bot/bot.module';
import { DocumentosModule } from './documentos/documentos.module';
import { AprobacionesModule } from './aprobaciones/aprobaciones.module';
import { ReportesModule } from './reportes/reportes.module';
import { ManualModule } from './manual/manual.module';
import { AvisosModule } from './avisos/avisos.module';
import { AvisosCelularModule } from './avisos-celular/avisos-celular.module';
import { ScheduleModule } from '@nestjs/schedule';

@Module({
  controllers: [SaludController, NovedadesController, ActividadController, MantenimientoController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }, supabaseProvider],
  imports: [
    // límite global de tráfico por IP (anti-abuso); los endpoints de IA
    // tienen límites más estrictos en sus controllers
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    // Solo .env: lo que se programa y se prueba en la Mac también usa la clave de
    // ODB (Leandro, 4/12/2026: «tenemos que usar la de odb no la mia», «el sistema
    // ya está entregado»). Hasta ese día iba primero .env.desarrollo, con la clave
    // de Leandro. En el servidor las variables del servicio siempre ganan.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env'] }),
    CatalogoModule,
    AsistenteModule,
    StockModule,
    TraspasosModule,
    DescuentosModule,
    ComprasModule,
    AbastecimientoModule,
    PedidosProveedorModule,
    ProveedoresModule,
    VentasModule,
    AuthModule,
    ListasModule,
    CajaModule,
    SommelierModule,
    AnalistaModule,
    ExtrasModule,
    PedidosModule,
    ClientesAuthModule,
    CompraFacilModule,
    // cron interno (informe diario a las 7:00 ART, bot, avisos, ARCA…).
    // ODB_TAREAS=0 las apaga todas (21/10/2026): el servidor propio arranca así
    // mientras convive con Railway sobre la MISMA base, para que no haya dos
    // procesos mandando WhatsApp o reclamando lo mismo. Sin la variable, como siempre.
    ...(process.env.ODB_TAREAS === '0' ? [] : [ScheduleModule.forRoot()]),
    InformesModule,
    UsuariosModule,
    FacturacionModule,
    PromosModule,
    DifusionesModule,
    EficienciaModule,
    ConexionesModule,
    BuscarModule,
    InventarioModule,
    MensajesModule,
    EventosModule,
    FidelizacionModule,
    ConciliacionModule,
    MercadoPagoModule,
    TarjetasModule,
    ContableModule,
    ComparadorModule,
    RepartosModule,
    RepartidoresModule,
    GpsModule,
    ListasVentaModule,
    ChequesModule,
    CajaDuenoModule,
    RetirosSociosModule,
    PresupuestosModule,
    SyncModule,
    TiendanubeModule,
    AgenteModule,
    BotModule,
    DocumentosModule,
    AprobacionesModule,
    ReportesModule,
    ManualModule,
    AvisosModule,
    AvisosCelularModule,
    FrioModule,
    SalonModule,
    RecepcionModule,
    BalanzasModule,
  ],
})
export class AppModule {}
