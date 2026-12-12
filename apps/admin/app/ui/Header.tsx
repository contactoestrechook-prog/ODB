import { cookies } from 'next/headers';
import { datosDesdeToken, puedeVer, recibeAvisosCelular, ROLES_ALTA_PRODUCTO, rolesDesdeToken } from '../lib/permisos';
import { fecha } from '../lib/formato';
import { apiFetch } from '../../lib/api';
import { BuscadorGlobal } from './BuscadorGlobal';
import { MobileMenu } from './MobileMenu';
import { CampanaAlertas } from './CampanaAlertas';
import { MenuNav, PieMenu, type GrupoMenu } from './MenuNav';

// soloRoles: entradas que ve únicamente ese rol (el repartidor tiene su propia pantalla)
type Grupo = GrupoMenu;

// path SVG (24x24, stroke) por sección
export const ICONOS: Record<string, string> = {
  inicio: 'M3 11l9-8 9 8M5 9v11h5v-6h4v6h5V9',
  ventas: 'M3 3h2l2 12h11l2-8H7M9 19a1 1 0 102 0 1 1 0 00-2 0zm7 0a1 1 0 102 0 1 1 0 00-2 0z',
  caja: 'M4 8h16v12H4zM4 8l2-4h12l2 4M9 12h6',
  facturacion: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  deposito: 'M3 9l9-6 9 6v11H3zM9 20v-6h6v6',
  frio: 'M14 14.8V5a2 2 0 10-4 0v9.8a4 4 0 104 0zM12 9v8',
  salida: 'M14 4h6v16h-6M10 8l-4 4 4 4M6 12h9',
  cierres: 'M5 4h14v16H5zM9 8h6M9 12h6M9 16h3',
  productos: 'M8 3h8l1 5H7zM6 8h12v13H6zM10 12h4',
  stock: 'M4 20V9h4v11M10 20V4h4v16M16 20v-7h4v7',
  promociones: 'M5 5l14 14M8 6a2 2 0 11-4 0 2 2 0 014 0zm12 12a2 2 0 11-4 0 2 2 0 014 0z',
  listas: 'M7 3h10l4 4v14H7zM17 3v4h4M10 12h6M10 16h6',
  compras: 'M6 7h12l1 13H5zM9 7a3 3 0 016 0',
  analista: 'M4 19l5-6 4 3 7-9M4 5v14h16',
  clientes: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20a6 6 0 0112 0M16 11a3 3 0 100-6M15 14a6 6 0 016 6',
  somelier: 'M8 3h8c0 5-1 8-4 9v6h3v2H9v-2h3v-6C9 11 8 8 8 3z',
  estadisticas: 'M12 3a9 9 0 109 9h-9z M14 3a9 9 0 017 7h-7z',
  informe: 'M5 3h14v18H5zM9 7h6M9 11h6M9 15h4',
  usuarios: 'M12 8a3 3 0 100-6 3 3 0 000 6zM5 21a7 7 0 0114 0M19 8h4M21 6v4',
  eficiencia: 'M12 8v4l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  mensajes: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  eventos: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M9 14h2v2H9z',
  envios: 'M3 7h10v8H3zM13 10h4l3 3v2h-7M6 18a1.6 1.6 0 100-3.2A1.6 1.6 0 006 18zm10 0a1.6 1.6 0 100-3.2A1.6 1.6 0 0016 18z',
  repartidor: 'M5 18a2 2 0 100-4 2 2 0 000 4zm14 0a2 2 0 100-4 2 2 0 000 4zM7 16l3-7h4l2 4h3M14 9l-1-3h-3',
  conciliacion: 'M7 8l-4 4 4 4M3 12h12M17 16l4-4-4-4M21 12H9',
  arca: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 15h8M8 18h5',
  tarjetas: 'M3 6h18v12H3zM3 10h18M6 15h5',
  mercadopago: 'M12 4C7 4 3 7 3 10.5S7 17 12 17s9-3 9-6.5S17 4 12 4zM7 17v3M17 17v3M8 10c1-1.5 2.5-1.5 3.5-.5l1 1c1 1 2.5 1 3.5-.5',
  comparador: 'M12 4v16M8 20h8M6 8h12M6 8l-2.5 5a2.5 2.5 0 005 0zm12 0l-2.5 5a2.5 2.5 0 005 0z',
  pedidos: 'M9 4h6a1 1 0 011 1v1h2v14H6V6h2V5a1 1 0 011-1zM9 6h6M9 11h6M9 15h4',
  reparto: 'M12 2a6 6 0 016 6c0 4-6 12-6 12S6 12 6 8a6 6 0 016-6zm0 4a2 2 0 100 4 2 2 0 000-4z',
  cheques: 'M3 7h18v10H3zM3 11h18M7 15h4',
  libroiva: 'M5 4h11l3 3v13H5zM9 4v16M12 9h5M12 13h5',
  tiendanube: 'M7 18a4 4 0 010-8 5 5 0 019.6-1.3A3.5 3.5 0 0117 18z',
  agente: 'M12 3v2M7 8h10a2 2 0 012 2v7a2 2 0 01-2 2H7a2 2 0 01-2-2v-7a2 2 0 012-2zM9 13h.01M15 13h.01',
  // pie del menú (escritorio y celular)
  manual: 'M4 5.5A1.5 1.5 0 015.5 4H10a2 2 0 012 2v13a2 2 0 00-2-2H5.5A1.5 1.5 0 014 15.5zM20 5.5A1.5 1.5 0 0018.5 4H14a2 2 0 00-2 2v13a2 2 0 012-2h4.5a1.5 1.5 0 001.5-1.5z',
  clave: 'M7 11V7a5 5 0 0110 0v4M6 11h12v9H6zM12 15v2',
  celular: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  salir: 'M10 4H4v16h6M14 8l4 4-4 4M8 12h10',
  cuenta: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
};

// Reparto del menú. 24/10/2026: grupos que se abren y se cierran. 17/11/2026
// (Leandro: «está muy muy cargado, hay que reducirlo con criterio, y que haya
// sub menú»): el dueño veía 63 entradas sueltas. Ahora:
//   · lo de todos los días va a un toque, como entrada suelta;
//   · lo que es lo mismo visto desde otro lado se junta en un SUBMENÚ
//     (`familia`): se abre adentro del grupo y muestra sus pantallas;
//   · lo que se toca poco (equipo, sistema, el bot de prueba) va al último grupo.
// Una familia que para un rol queda con una sola pantalla se ve como entrada
// suelta. Una pantalla nueva va en su grupo y, si corresponde, en su `familia`.
// exportados: el manual pregunta con estas mismas pantallas (app/api/manual)
export const GRUPOS: Grupo[] = [
  { titulo: 'Inicio', icono: 'inicio', items: [{ href: '/inicio', label: 'Inicio', icono: 'inicio' }] },
  // 26/11/2026 (Leandro: «no lo veo en el menú»): el manual iba abajo de todo,
  // al pie; ahora va arriba, como entrada suelta. Para el dueño dice «Manual del dueño».
  { titulo: 'Manual', icono: 'manual', items: [{ href: '/manual', label: 'Manual', icono: 'manual' }] },
  {
    titulo: 'Ventas y caja',
    icono: 'ventas',
    items: [
      { href: '/ventas', label: 'Ventas', icono: 'ventas' },
      { href: '/pedidos', label: 'Pedidos', icono: 'pedidos' },
      // los arma cualquiera del local y le llegan al cliente por WhatsApp (25/11/2026)
      { href: '/presupuestos', label: 'Presupuestos', icono: 'listas' },
      { href: '/caja', label: 'Caja', icono: 'caja', familia: 'Caja y cierres' },
      { href: '/cierres', label: 'Cierres de caja', icono: 'cierres', familia: 'Caja y cierres' },
      // informe diario para administración (Juan Pablo, 1/12/2026)
      { href: '/controles-caja', label: 'Controles de caja', icono: 'cierres', familia: 'Caja y cierres' },
      { href: '/salida', label: 'Control de salida', icono: 'salida', familia: 'Caja y cierres' },
      { href: '/facturacion', label: 'Facturación', icono: 'facturacion' },
    ],
  },
  {
    titulo: 'Depósito y reparto',
    icono: 'deposito',
    items: [
      { href: '/deposito', label: 'Depósito', icono: 'deposito', familia: 'Armado de pedidos' },
      { href: '/salon', label: 'Salón', icono: 'pedidos', familia: 'Armado de pedidos' },
      // administración le pasa los cajones a fiambrería (1/12/2026)
      { href: '/huevos', label: 'Huevos', icono: 'productos', familia: 'Armado de pedidos' },
      { href: '/recepcion', label: 'Recepción', icono: 'compras' },
      { href: '/traspasos', label: 'Traspasos entre locales', icono: 'reparto' },
      // Reparto tiene adentro Envíos, la hoja de ruta, repartidores y Mis entregas
      { href: '/reparto', label: 'Reparto', icono: 'reparto' },
      // el repartidor (y quien también entrega) ve solo lo suyo
      { href: '/repartidor', label: 'Mis entregas', icono: 'repartidor', soloRoles: ['repartidor', 'cajero', 'deposito'] },
      { href: '/frio', label: 'Frío', icono: 'frio' },
    ],
  },
  {
    titulo: 'Productos',
    icono: 'productos',
    items: [
      { href: '/productos', label: 'Productos', icono: 'productos' },
      // el botón quedaba debajo de cientos de fotos y no se veía (Leandro, 1/12/2026)
      { href: '/productos/nuevo', label: 'Nuevo producto', icono: 'productos', soloRoles: ROLES_ALTA_PRODUCTO },
      // los archivos del sistema del local: stock, precios y productos nuevos, de una (12/12/2026); solo dueños
      { href: '/actualizar-stock', label: 'Actualizar stock y precios', icono: 'stock', soloRoles: ['dueno'] },
      { href: '/stock', label: 'Stock', icono: 'stock', familia: 'Stock' },
      { href: '/inventario', label: 'Inventario de producto', icono: 'analista', familia: 'Stock' },
      { href: '/arqueo', label: 'Arqueo de stock', icono: 'stock', familia: 'Stock' },
      { href: '/fraccionar', label: 'Fraccionar', icono: 'stock', familia: 'Stock' },
      // lo que se lleva cada socio: sale del stock y queda a su nombre, al costo (3/12/2026)
      { href: '/retiros-socios', label: 'Retiros de socios', icono: 'stock', familia: 'Stock' },
      { href: '/precios', label: 'Precios', icono: 'productos', familia: 'Precios y canales' },
      { href: '/listas-venta', label: 'Listas de venta', icono: 'listas', familia: 'Precios y canales' },
      { href: '/promociones', label: 'Promociones', icono: 'promociones', familia: 'Precios y canales' },
      { href: '/balanzas', label: 'Balanzas', icono: 'productos', familia: 'Precios y canales' },
      { href: '/tiendanube', label: 'Tienda Nube', icono: 'tiendanube', familia: 'Precios y canales' },
    ],
  },
  {
    titulo: 'Clientes',
    icono: 'clientes',
    items: [
      { href: '/clientes', label: 'Todos', nombre: 'Base de clientes', icono: 'clientes', familia: 'Base de clientes' },
      { href: '/clientes?sucursal=st', label: 'Sant Thomas', nombre: 'Clientes Sant Thomas', icono: 'clientes', familia: 'Base de clientes' },
      { href: '/clientes?sucursal=si', label: 'Santa Inés', nombre: 'Clientes Santa Inés', icono: 'clientes', familia: 'Base de clientes' },
      { href: '/agenda', label: 'Agenda', icono: 'clientes' },
      { href: '/cuentas-corrientes', label: 'Clientes', nombre: 'Cuentas corrientes', icono: 'clientes', familia: 'Cuentas corrientes' },
      { href: '/cuentas-corrientes?tipo=sponsor', label: 'Sponsors WF', icono: 'clientes', familia: 'Cuentas corrientes' },
      { href: '/sommelier', label: 'Somelier ODB', icono: 'somelier' },
      { href: '/eventos', label: 'Eventos', icono: 'eventos' },
    ],
  },
  {
    titulo: 'WhatsApp',
    icono: 'mensajes',
    items: [
      { href: '/responde', label: 'RESPONDE', icono: 'agente' },
      { href: '/bandeja', label: 'Difusiones', icono: 'mensajes' },
      { href: '/mensajes', label: 'Mensajes', icono: 'mensajes' },
    ],
  },
  {
    titulo: 'Compras',
    icono: 'compras',
    items: [
      { href: '/pedido-proveedor', label: 'Pedido a proveedor', icono: 'compras', familia: 'Pedir' },
      { href: '/compras', label: 'Órdenes de compra', icono: 'compras', familia: 'Pedir' },
      { href: '/por-llegar', label: 'Por llegar', icono: 'compras', familia: 'Pedir' },
      { href: '/facturas-compra', label: 'Facturas de compra', icono: 'listas', familia: 'Facturas y costos' },
      { href: '/mesa-compras', label: 'Mesa de compras', icono: 'comparador', familia: 'Facturas y costos' },
      { href: '/puerta-deposito', label: 'Puerta de depósito', icono: 'compras', familia: 'Facturas y costos' },
      { href: '/trazabilidad', label: 'Trazabilidad', icono: 'listas', familia: 'Facturas y costos' },
      { href: '/proveedores', label: 'Fichas de proveedor', nombre: 'Proveedores', icono: 'compras', familia: 'Proveedores' },
      { href: '/comparador', label: 'Comparador de precios', icono: 'comparador', familia: 'Proveedores' },
      { href: '/listas', label: 'Listas de proveedor', icono: 'listas', familia: 'Proveedores' },
      { href: '/analista', label: 'Analista ODB', icono: 'analista' },
    ],
  },
  {
    titulo: 'Administración',
    icono: 'conciliacion',
    items: [
      // lo que espera firma va primero y suelto: el número rojo se ve con el grupo cerrado
      { href: '/aprobaciones', label: 'Aprobaciones', icono: 'conciliacion' },
      { href: '/mercadopago', label: 'Mercado Pago', icono: 'mercadopago', familia: 'Cobros y pagos' },
      { href: '/tarjetas', label: 'Tarjetas', icono: 'tarjetas', familia: 'Cobros y pagos' },
      { href: '/conciliacion', label: 'Conciliación', icono: 'conciliacion', familia: 'Cobros y pagos' },
      { href: '/cheques', label: 'Cheques', icono: 'cheques', familia: 'Cobros y pagos' },
      // la hoja de Juan Pablo (25/11/2026): solo quien tenga el permiso caja_dueno
      { href: '/caja-dueno', label: 'Caja del dueño', icono: 'conciliacion', familia: 'Cobros y pagos', soloPermiso: 'caja_dueno' },
      { href: '/arca', label: 'ARCA', icono: 'arca', familia: 'Impuestos' },
      { href: '/contable', label: 'Contable', icono: 'libroiva', familia: 'Impuestos' },
      { href: '/libro-iva', label: 'Libro IVA', icono: 'libroiva', familia: 'Impuestos' },
      { href: '/estadisticas', label: 'Estadísticas', icono: 'estadisticas', familia: 'Números' },
      { href: '/informes', label: 'Informe diario', icono: 'informe', familia: 'Números' },
    ],
  },
  {
    // lo que se abre de vez en cuando: quién trabaja, cómo, y las piezas del sistema
    titulo: 'Equipo y sistema',
    icono: 'usuarios',
    items: [
      { href: '/usuarios', label: 'Usuarios', icono: 'usuarios', familia: 'Equipo' },
      { href: '/actividad', label: 'Actividad del equipo', icono: 'usuarios', familia: 'Equipo' },
      { href: '/reportes', label: 'Reportes del equipo', icono: 'usuarios', familia: 'Equipo' },
      { href: '/eficiencia', label: 'Eficiencia', icono: 'eficiencia', familia: 'Equipo' },
      { href: '/mantenimiento', label: 'Mantenimiento', icono: 'informe', familia: 'Sistema' },
      { href: '/agente', label: 'Agente IA', icono: 'agente', familia: 'Sistema' },
      { href: '/bot', label: 'Probar el bot', icono: 'agente', familia: 'Sistema' },
    ],
  },
];

export const TITULOS: Record<string, { titulo: string; bajada: string }> = {
  '/inicio': { titulo: 'Inicio', bajada: 'El negocio de un vistazo: hoy, alertas y accesos' },
  '/ventas': { titulo: 'Ventas', bajada: 'Tickets del día y últimas operaciones de las dos sucursales' },
  '/caja': { titulo: 'Caja', bajada: 'Sesiones de caja, arqueos y facturación ARCA' },
  '/facturacion': { titulo: 'Facturación', bajada: 'Facturas, notas, remitos, recibos y cuentas corrientes' },
  '/mercadopago': { titulo: 'Mercado Pago', bajada: 'Cobros reales de tu cuenta: comisiones, neto y cuándo se libera la plata' },
  '/arca': { titulo: 'ARCA · Facturación electrónica', bajada: 'Comprobantes con CAE, pendientes de emisión y el paquete mensual para el contador' },
  '/tarjetas': { titulo: 'Tarjetas', bajada: 'Cobros con Getnet y Clover: por acreditar, comisiones y cuándo entra cada pago' },
  '/contable': { titulo: 'Contable', bajada: 'El cierre del mes: IVA ventas y compras, percepciones, Ingresos Brutos y los libros en CSV' },
  '/deposito': { titulo: 'Depósito', bajada: 'Pedidos web y PedidosYa: armado, retiro y entrega' },
  '/frio': { titulo: 'Frío', bajada: 'La temperatura de cada cámara y heladera, minuto a minuto, con los sensores QBIT' },
  '/salon': { titulo: 'Salón', bajada: 'Los pedidos que tenés que armar, los huevos, el stock con su lugar y lo que entra por puerta de depósito' },
  '/huevos': { titulo: 'Huevos', bajada: 'Pasale los cajones a fiambrería y mirá qué recibieron y en qué los dividieron' },
  '/puerta-deposito': { titulo: 'Puerta de depósito', bajada: 'Lo que está en prebodega. Pasa a bodega y suma al stock al registrar su factura en Compras' },
  '/recepcion': { titulo: 'Recepción', bajada: 'Cargá lo que llegó: con una foto, escaneando o a mano. Queda en prebodega hasta que administración registra la factura' },
  '/repartidor': { titulo: 'Mis entregas', bajada: 'Tus entregas asignadas y compartir tu ubicación en vivo' },
  '/salida': { titulo: 'Control de salida', bajada: 'Validación de códigos de Comprá Fácil' },
  '/controles-caja': { titulo: 'Controles de caja', bajada: 'Lo que hay que mirar de cada día: vendido sin stock, precios de góndola, tickets anulados y ventas demoradas' },
  '/cierres': { titulo: 'Cierres', bajada: 'Cierres de caja por sucursal y diferencias' },
  '/productos': { titulo: 'Productos', bajada: 'Catálogo completo: precios, stock y fotos' },
  '/productos/nuevo': { titulo: 'Nuevo producto', bajada: 'Cargá a mano un producto que todavía no está en el catálogo' },
  '/precios': { titulo: 'Precios', bajada: 'Escaneá y mirá el precio de góndola · imprimí la etiqueta' },
  '/balanzas': { titulo: 'Balanzas', bajada: 'La lista de PLU con el precio de la caja, lista para cargar en las balanzas Kretz con iTegra' },
  '/stock': { titulo: 'Stock', bajada: 'Quiebres, reposición y vencimientos por sucursal' },
  '/actualizar-stock': { titulo: 'Actualizar stock y precios', bajada: 'Subí los archivos del sistema del local y NÚCLEO queda con su stock y su lista de precios' },
  '/inventario': { titulo: 'Inventario de producto', bajada: 'Buscá un producto y mirá cuánto hay, cómo se movió, cuánto se vende y a cuánto se compra' },
  '/retiros-socios': { titulo: 'Retiros de socios', bajada: 'La mercadería que se lleva cada socio: sale del stock y queda a su nombre, al costo' },
  '/conteo': { titulo: 'Conteo de inventario', bajada: 'Contá el depósito y ajustá diferencias con autorización' },
  '/arqueo': { titulo: 'Arqueo de stock', bajada: 'El equipo cuenta con el celular; gerencia revisa las diferencias y aplica' },
  '/promociones': { titulo: 'Promociones', bajada: 'Descuentos vigentes, programados y Comunidad ODB' },
  '/listas-venta': { titulo: 'Listas de venta', bajada: 'Las 4 listas de precios (Minorista, Por caja, Mayorista, Eventos), su % y regeneración' },
  '/listas': { titulo: 'Listas de proveedor', bajada: 'Lectura con IA de listas de proveedores y aplicación de costos' },
  '/tiendanube': { titulo: 'Tienda Nube', bajada: 'Sincronización del catálogo y de los pedidos con tu tienda de Tienda Nube' },
  '/compras': { titulo: 'Compras', bajada: 'Órdenes de compra, aprobaciones con PIN y recepción' },
  '/facturas-compra': { titulo: 'Facturas de compra', bajada: 'Todas las facturas de proveedores: vencimientos, pagos, gastos y comprobantes' },
  '/mesa-compras': { titulo: 'Mesa de compras', bajada: 'El costo real de cada compra, con las cuentas hechas por el sistema. El dueño aprueba antes de que se toque un precio.' },
  '/proveedores': { titulo: 'Proveedores', bajada: 'La ficha de cada proveedor: datos, WhatsApp, personas, condiciones y catálogos' },
  '/comparador': { titulo: 'Comparador de precios', bajada: 'Cargá listas, compará precios y decidí dónde conviene comprar cada producto' },
  '/pedidos': { titulo: 'Pedidos', bajada: 'Centro omnicanal: WhatsApp, app, web, PedidosYa, pick-up y domicilio en un solo lugar' },
  '/traspasos': { titulo: 'Traspasos entre locales', bajada: 'Pedir, mandar y recibir mercadería entre Sant Thomas y Santa Inés, con remito y diferencias' },
  '/reparto': { titulo: 'Reparto', bajada: 'Envíos a domicilio, hojas de ruta, repartidores y tus entregas, en un solo lugar' },
  '/analista': { titulo: 'Analista ODB', bajada: 'El asesor de abastecimiento: quiebres, reposición y oportunidades' },
  '/agente': { titulo: 'Agente IA Operativo', bajada: 'Carga y mantiene el catálogo solo, con autonomía supervisada: audita cada acción y escala a un humano cuando duda' },
  '/cuentas-corrientes': { titulo: 'Cuentas corrientes', bajada: 'La plata en la calle: riesgo, topes y mejores pagadores' },
  '/cuentas-corrientes?tipo=sponsor': { titulo: 'Sponsors WF', bajada: 'Las cuentas de los sponsors del Wine Fest: lo que deben y lo que pagaron' },
  '/clientes?sucursal=st': { titulo: 'Clientes Sant Thomas', bajada: 'Los clientes de la sucursal Sant Thomas' },
  '/clientes?sucursal=si': { titulo: 'Clientes Santa Inés', bajada: 'Los clientes de la sucursal Santa Inés' },
  '/agenda': { titulo: 'Agenda', bajada: 'Todos los que escribieron a las líneas de WhatsApp: llamar, escribir o abrir la charla' },
  '/clientes': { titulo: 'Base de clientes', bajada: 'Todos los clientes, clasificación RFM y Comunidad ODB' },
  '/mensajes': { titulo: 'Mensajes', bajada: 'Solicitudes de clientes, envíos y notificaciones automáticas' },
  '/eventos': { titulo: 'Eventos', bajada: 'Cumpleaños, casamientos, corporativos y fin de año: de la propuesta al brindis' },
  '/sommelier': { titulo: 'Somelier ODB', bajada: 'Qué vino recomendarle a cada cliente, con lo que hay en el local' },
  '/bot': { titulo: 'Probar el bot', bajada: 'Probá el bot que atiende por WhatsApp: mismo cerebro, catálogo y pedidos reales' },
  '/responde': { titulo: 'RESPONDE', bajada: 'Las conversaciones reales de WhatsApp: contestar, pausar el bot, notas, programados y difusión' },
  '/bandeja': { titulo: 'Difusiones', bajada: 'Campañas por listas y mensajes programados de WhatsApp' },
  '/estadisticas': { titulo: 'Estadísticas', bajada: 'El negocio en números: 30 días de venta real' },
  '/conciliacion': { titulo: 'Conciliación', bajada: 'Acreditaciones de tarjeta y Mercado Pago: lo que te deben y las comisiones' },
  '/presupuestos': { titulo: 'Presupuestos', bajada: 'Lo que pide el cliente, con precio: se lo mandás por WhatsApp y vale 48 horas' },
  '/caja-dueno': { titulo: 'Caja del dueño', bajada: 'Cuánto tenés, y lo que entra y sale anotado al toque' },
  '/cheques': { titulo: 'Cheques', bajada: 'Cartera de valores: cheques de terceros y propios, depósitos, vencimientos y rechazos' },
  '/libro-iva': { titulo: 'Libro IVA', bajada: 'IVA ventas y compras del mes, débito vs crédito y saldo de la posición' },
  '/informes': { titulo: 'Informe diario', bajada: 'El parte matutino del Analista, todos los días a las 7:00' },
  '/eficiencia': { titulo: 'Eficiencia', bajada: 'Quién está conectado, cuándo fue la última vez de cada uno y sus tiempos de trabajo' },
  '/usuarios': { titulo: 'Usuarios', bajada: 'Equipo, roles y permisos de firma' },
  '/actividad': { titulo: 'Actividad del equipo', bajada: 'Quién hizo cada cosa: pedidos, compras, caja, stock, cobros y avisos' },
  '/mantenimiento': { titulo: 'Mantenimiento del sistema', bajada: 'Contale a MetoGroup un problema o pedile algo nuevo, y mirá lo que hizo cada mes' },
  '/reportes': { titulo: 'Reportes del equipo', bajada: 'Lo que marcaron con "Esto está mal", clasificado por la IA' },
  // Las cinco que faltaban: decían "O.D.B" en la barra y repetían un título propio.
  '/manual': { titulo: 'Manual', bajada: 'Preguntale lo que quieras del sistema, o recorrelo pantalla por pantalla' },
  '/pedido-proveedor': { titulo: 'Pedido a proveedor', bajada: 'Armá el pedido desde el celular, con la lista de cada proveedor' },
  '/por-llegar': { titulo: 'Mercadería por llegar', bajada: 'Lo pedido a proveedores y el día que confirmó cada uno por WhatsApp' },
  '/aprobaciones': { titulo: 'Aprobaciones', bajada: 'Todo lo que espera tu firma: órdenes, pagos, cobros y cambios de costos' },
  '/trazabilidad': { titulo: 'Trazabilidad', bajada: 'Cada compra, de la orden al pago: quién la hizo, la aprobó y la recibió' },
  '/avisos': { titulo: 'Avisos en el celular', bajada: 'Lo importante te llega al celular o a la computadora, aunque no tengas el sistema abierto' },
  '/fraccionar': { titulo: 'Fraccionar', bajada: 'Lo que se arma en el local (docenas, maples) para que la caja lo venda' },
};

/**
 * Menú lateral (escritorio), barra y cajón (celular) y la cabecera blanca de
 * la sección. `titulo`/`bajada` pisan los de TITULOS (fichas, sub-pantallas).
 * En el celular el título va solo en la barra negra; la cabecera blanca queda
 * para el buscador, a lo ancho.
 */
export async function Header({
  activo,
  sinCabecera,
  titulo,
  bajada,
}: {
  activo: string;
  sinCabecera?: boolean;
  titulo?: string;
  bajada?: string;
}) {
  const base = TITULOS[activo] ?? { titulo: 'O.D.B', bajada: '' };
  const seccion = { titulo: titulo ?? base.titulo, bajada: bajada ?? base.bajada };
  // el menú muestra solo lo que el rol puede abrir (backoffice ve Abastecimiento);
  // los roles sin restricción ven todo, como siempre
  const tokenSesion = (await cookies()).get('odb_token')?.value;
  const sesion = datosDesdeToken(tokenSesion);
  const rol = sesion.rol;
  // varios roles por persona (19/11/2026): el menú es la suma de todos
  const roles = rolesDesdeToken(tokenSesion);
  const nombre = sesion.nombre?.trim().split(/\s+/)[0] ?? null;

  // Lo que espera firma va con NÚMERO en el menú, no como alerta. Hay 124
  // alertas sin leer en el panel: un aviso que nadie mira no protege nada, y de
  // esto dependen la plata que trae el repartidor y los pedidos a proveedores.
  // la Caja del dueño sale en el menú solo con el permiso (se pregunta junto con las firmas, sin esperar de más)
  const jefe = rol === 'dueno' || rol === 'gerente';
  const [firmas, cajaDueno] = await Promise.all([
    (async () => {
      if (!jefe) return { porFirmar: 0, cobrosPendientes: 0 };
      try {
        const r = await apiFetch('/aprobaciones');
        if (!r.ok) return { porFirmar: 0, cobrosPendientes: 0 };
        const d = await r.json();
        return { porFirmar: Number(d?.total ?? 0), cobrosPendientes: Number(d?.porTipo?.cobranza ?? 0) };
      } catch { return { porFirmar: 0, cobrosPendientes: 0 }; /* el menú nunca se cae por el contador */ }
    })(),
    (async () => {
      if (!roles.includes('dueno')) return false;
      try {
        const r = await apiFetch('/caja-dueno/permiso');
        return r.ok ? !!(await r.json())?.puede : false;
      } catch { return false; /* sin respuesta, no se muestra */ }
    })(),
  ]);
  const { porFirmar, cobrosPendientes } = firmas;
  const permisosPropios = cajaDueno ? ['caja_dueno'] : [];
  const nombreManual = roles.includes('dueno') ? 'Manual del dueño' : 'Manual';
  const grupos = GRUPOS.map((g) => ({ ...g, items: g.items.filter((i) => puedeVer(roles, i.href.split('?')[0]) && (!i.soloRoles || i.soloRoles.some((r) => roles.includes(r))) && (!i.soloPermiso || permisosPropios.includes(i.soloPermiso))) }))
    .filter((g) => g.items.length > 0)
    .map((g) => (g.titulo === 'Manual' ? { ...g, titulo: nombreManual, items: g.items.map((i) => ({ ...i, label: nombreManual })) } : g));
  const pendientes: Record<string, number> = { '/aprobaciones': porFirmar, '/clientes': cobrosPendientes };

  return (
    <>
      {/* ---- barra lateral ---- */}
      <aside className="fixed inset-y-0 left-0 z-barra hidden w-64 flex-col bg-tinta text-white lg:flex">
        <div className="flex items-start justify-between px-6 pt-7 pb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/odb-logo-blanco.png" alt="O.D.B Premium Market" className="h-12 w-auto" />
          {/* avisos internos: proveedores que escribieron, pagos, derivaciones */}
          <CampanaAlertas esDuenio={rol === 'dueno'} avisosCelular={recibeAvisosCelular(roles)} />
        </div>

        <nav aria-label="Secciones del sistema" className="flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:rgb(255_255_255/0.15)_transparent] [scrollbar-width:thin]">
          <MenuNav grupos={grupos} iconos={ICONOS} activo={activo} pendientes={pendientes} />
        </nav>

        <div className="border-t border-white/10 px-3 py-3">
          <PieMenu iconos={ICONOS} activo={activo} nombre={nombre} avisosCelular={recibeAvisosCelular(roles)} />
        </div>
      </aside>

      {/* ---- navegación móvil: barra negra + cajón ---- */}
      <MobileMenu grupos={grupos} iconos={ICONOS} activo={activo} titulo={seccion.titulo} pendientes={pendientes} esDuenio={rol === 'dueno'} avisosCelular={recibeAvisosCelular(roles)} nombre={nombre} />

      {/* ---- cabecera de sección ----
          celular: solo el buscador, a lo ancho (el título ya está en la barra negra)
          escritorio: título + bajada a la izquierda, buscador y fecha a la derecha */}
      {!sinCabecera && (
        <div className="border-b border-black/[0.06] bg-white">
          <div className="flex flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:gap-6 lg:px-8 lg:py-5">
            <div className="hidden min-w-0 flex-1 lg:block">
              <h1 className="truncate text-xl font-bold tracking-tight text-tinta">{seccion.titulo}</h1>
              {seccion.bajada && <p className="mt-0.5 text-sm text-tinta/60">{seccion.bajada}</p>}
            </div>
            <div className="w-full lg:w-80 lg:shrink-0 xl:w-md">
              <BuscadorGlobal />
            </div>
            <p className="hidden shrink-0 whitespace-nowrap text-sm text-tinta/60 first-letter:uppercase xl:block">
              {fecha(new Date(), 'dia')}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
