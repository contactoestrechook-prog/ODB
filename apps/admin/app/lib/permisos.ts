// Qué partes del panel ve cada rol. La seguridad real está en el API (@Roles);
// esto es la capa de experiencia: que un usuario de backoffice no vea Caja,
// Ventas ni Dirección en el menú ni pueda abrirlas por URL.
//
// Hoy solo "administrativo" y "repartidor" están restringidos (backoffice: facturas de compra,
// remitos y recepción de mercadería, compras y proveedores). Los demás roles
// siguen viendo todo el menú como hasta ahora: restringirlos es una decisión
// del dueño, no un efecto colateral.

export type Rol = 'dueno' | 'gerente' | 'comprador' | 'cajero' | 'deposito' | 'administrativo' | 'repartidor' | 'op_salon' | 'fiambreria' | string;

// Varios roles por persona (19/11/2026, planilla de St Thomas y Santa Inés):
// el menú es la SUMA de lo que ve cada uno de sus roles. Donde se pasa un solo
// rol (el principal), todo sigue como antes.
type Roles = string | null | undefined | readonly string[];
const lista = (r: Roles): string[] => (Array.isArray(r) ? (r as string[]) : r ? [r as string] : []).filter(Boolean);

/** Roles que solo ven su pantalla de celular (op salón y fiambrería). */
export const ROLES_ENCERRADOS = ['op_salon', 'fiambreria'];
/** Encerrado solo si TODOS sus roles lo son: el cajero que también arma, no. */
// Quién ve el armado de TODOS (19/11/2026, «todos pueden ver el pedido que
// prepara el resto, está pésimo»): dueños, gerentes y la caja que no arma. El
// que arma (salón, depósito, fiambrería), aunque también sea caja, ve lo suyo.
// La misma regla está en la API (salon.service › veTodoElArmado).
const ROLES_ARMAN = ['op_salon', 'deposito', 'fiambreria'];
export function veTodoElArmado(roles: string[]): boolean {
  if (roles.some((r) => r === 'dueno' || r === 'gerente')) return true;
  return roles.includes('cajero') && !roles.some((r) => ROLES_ARMAN.includes(r));
}

export type PestanaSalon = 'armar' | 'entregar' | 'armados' | 'huevos' | 'produccion' | 'stock' | 'puerta';
/**
 * Las pestañas de Salón (Leandro, 1/12/2026). En «Huevos», fiambrería recibe y divide los
 * que le pasa administración (que los pasa desde /huevos). Stock y Puerta de depósito son de
 * todos, también de quien es solo fiambrería: «que tengan acceso a stock también» y «puede
 * recibir cualquier tipo de mercadería».
 */
export function pestanasDelSalon(roles: string[]): PestanaSalon[] {
  const fiambreria = roles.includes('fiambreria');
  // «Para entregar» (5/12/2026): fiambrería le da al cliente lo que armó; nunca cobra
  // «Armados» (9/12/2026): lo que armó en las últimas 24 h, 48 h o 7 días, y en qué quedó
  // «Producción» (18/12/2026): las picadas y los sándwiches de miga que se hacen en ODB van al
  // stock sin remito; los cargan fiambrería, administración, el gerente y los dueños
  const produce = fiambreria || roles.some((r) => r === 'administrativo' || r === 'gerente' || r === 'dueno');
  return ['armar', ...(fiambreria ? (['entregar', 'armados', 'huevos'] as const) : []), ...(produce ? (['produccion'] as const) : []), 'stock', 'puerta'];
}

export function esEncerrado(roles: Roles): boolean {
  const l = lista(roles);
  return l.length > 0 && l.every((r) => ROLES_ENCERRADOS.includes(r));
}

const RUTAS_POR_ROL: Record<string, string[]> = {
  administrativo: [
    '/facturas-compra', // carga y consulta de facturas de proveedor
    '/controles-caja', // informe diario de la caja (Juan Pablo, 1/12/2026)
    '/recepcion', // remitos y recepción de mercadería
    '/compras', // órdenes de compra, deuda con proveedores
    '/pedido-proveedor', // armar el pedido desde el celular, con la lista de cada proveedor
    '/por-llegar', // qué mercadería llega y cuándo (fecha confirmada por el proveedor), 23/10/2026
    '/proveedores', // ficha de cada proveedor: datos, personas, catálogos (27/10/2026)
    '/comparador', // proveedores y sus listas
    '/listas', // listas de precios de proveedor
    '/stock', // stock completo: existencias, ajustes, mermas, transferencias
    '/retiros-socios', // lo que se lleva cada socio, al costo (3/12/2026); anular, solo el dueño
    '/inventario', // inventario de un producto: cuánto hay, cómo se movió, ventas y costos (5/11/2026)
    '/productos', // catálogo: alta de productos que llegan sin estar cargados
    '/precios', // verificador de precios del salón (equipo de mano con lector)
    '/balanzas', // la lista de PLU con precio para las balanzas Kretz (11/11/2026)
    '/conteo', // conteos de inventario
    '/arqueo', // arqueo de stock: cuenta desde el celular (24/10/2026)
    '/fraccionar', // cargar el pozo y armar (el API ya se lo permite: hereda depósito), 21/10/2026
    '/trazabilidad', // cadena orden → recepción → factura → pago y sus documentos
    '/puerta-deposito', // lo que entró con remito y espera la factura para sumar al stock (5/11/2026)
    '/huevos', // pasarle a fiambrería los cajones de huevos que entran (1/12/2026)
    // Todo el sector de pedidos (Leandro, 6/11/2026: «de cuando llega un pedido,
    // cómo se prepara, ellas también lo pueden recibir»). El API ya se lo permitía
    // por heredar depósito; faltaba ofrecérselo.
    '/pedidos', // los pedidos que llegan: tomarlos y seguirlos
    '/presupuestos', // presupuestos para el cliente, por WhatsApp (25/11/2026)
    '/deposito', // cola de preparación
    '/salon', // armado en el salón
    '/traspasos', // traspasos entre locales: ve y opera todo (10/11/2026)
    '/avisos', // avisos al celular: «Completá el proveedor» (6/11/2026)
    '/usuarios', // completar las altas: email, WhatsApp y clave (19/11/2026); roles y bajas siguen siendo del dueño
    '/manual', // el manual lo abre cualquiera
    '/cambiar-clave',
  ],
  repartidor: ['/repartidor', '/manual', '/cambiar-clave'],
  // Op salón (5/11/2026): SOLO su pantalla, en el celular (Leandro: «que no
  // accedan ni a cajas ni a administración ni a nada, solo a esto»). La API
  // también lo encierra (ROLES_ENCERRADOS en auth/decorators.ts).
  op_salon: ['/salon', '/presupuestos', '/cambiar-clave'],
  // Fiambrería (19/11/2026): arma como el op salón, en su sucursal y en el celular
  fiambreria: ['/salon', '/presupuestos', '/cambiar-clave'],
  // El menú tiene que ofrecer solo lo que el rol puede ABRIR de verdad. Antes,
  // un cajero veía Contable, Libro IVA, Estadísticas y Mercado Pago en el menú
  // y al entrar recibía "No pude consultar la API": el API ya lo bloqueaba
  // (403), así que la única consecuencia era una pantalla rota. Esto alinea el
  // menú con lo que el API permite; no quita ningún permiso que hoy tuvieran.
  cajero: [
    '/caja', // punto de venta
    '/ventas', // ventas del día
    '/pedidos', // pedidos para preparar y entregar
    '/presupuestos', // presupuestos para el cliente, por WhatsApp (25/11/2026)
    '/deposito', // cola de preparación
    '/salida', // control de salida de Comprá Fácil
    '/precios', // verificador de precios
    '/productos', // catálogo (consulta)
    '/inventario', // inventario de un producto, sin costos ni margen (el API no se los manda), 5/11/2026
    '/sommelier', // qué vino recomendarle al cliente, con lo que hay en el local (13/11/2026)
    '/cheques', // cheques que recibe en el mostrador
    // «Mis entregas»: los envíos que lleva (21/10/2026: sin repartidores
    // cargados, un envío sale con alguien del local y tiene que ver la
    // dirección, el teléfono y qué cobrar). Solo ve los suyos.
    '/repartidor',
    '/fraccionar', // armar docenas y abrir maples en el local (el API ya se lo permitía), 21/10/2026
    '/arqueo', // contar en el arqueo de stock desde el celular (24/10/2026)
    '/traspasos', // pedir, mandar y recibir mercadería entre locales (10/11/2026)
    '/manual', // el manual lo abre cualquiera
    '/cambiar-clave',
  ],
  // Comprador (21/10/2026): antes no figuraba y veía todo el menú, y en
  // Reparto, Eventos, Fraccionar, Pedidos o Depósito el API le daba 403
  // («No pude consultar la API», listas vacías sin explicación). Su lista va
  // alineada con los @Roles del API que lo incluyen: abastecimiento, compras,
  // proveedores y sus listas, documentos y catálogo.
  comprador: [
    '/presupuestos', // presupuestos para el cliente, por WhatsApp (25/11/2026)
    '/compras', // órdenes de compra, sugerencias, deuda con proveedores
    '/pedido-proveedor', // armar el pedido desde el celular
    '/por-llegar', // qué mercadería llega y cuándo
    '/facturas-compra',
    '/mesa-compras', // abastecimiento
    '/proveedores', // ficha de cada proveedor (27/10/2026)
    '/comparador', // proveedores
    '/listas', // listas de precios de proveedor
    '/trazabilidad', // cadena orden → recepción → factura → pago
    '/puerta-deposito', // confirmar con la factura lo que entró por puerta de depósito (5/11/2026)
    '/analista',
    '/productos', // catálogo
    '/inventario', // inventario de un producto (5/11/2026)
    '/balanzas', // la lista de PLU con precio para las balanzas Kretz (11/11/2026)
    '/manual', // el manual lo abre cualquiera
    '/cambiar-clave',
  ],
  deposito: [
    '/deposito', // cola de preparación
    '/pedidos',
    '/presupuestos', // presupuestos para el cliente, por WhatsApp (25/11/2026)
    '/recepcion', // recepción de mercadería con lector
    '/por-llegar', // qué mercadería llega y cuándo
    '/stock',
    '/inventario', // inventario de un producto (5/11/2026)
    '/conteo',
    '/arqueo', // arqueo de stock (24/10/2026)
    '/fraccionar', // armar presentaciones y cargar el pozo (con PIN de supervisor arriba del tope), 21/10/2026
    '/precios',
    '/productos',
    '/repartidor', // «Mis entregas»: los envíos que lleva (ver cajero)
    '/salon', // armado asignado, stock con ubicación y puerta de depósito (5/11/2026)
    '/frio', // temperatura de cámaras y heladeras (3/11/2026)
    '/balanzas', // bajar la lista de PLU con precio para iTegra (11/11/2026)
    '/manual', // el manual lo abre cualquiera
    '/cambiar-clave',
  ],
};

// A dónde entra cada rol al loguearse (el resto va a /inicio)
const LANDING_POR_ROL: Record<string, string> = {
  administrativo: '/facturas-compra',
  comprador: '/compras',
  repartidor: '/repartidor',
  cajero: '/caja',
  deposito: '/deposito',
  op_salon: '/salon',
  fiambreria: '/salon',
};

export function rutasPermitidas(rol?: Roles): string[] | null {
  const l = lista(rol);
  if (!l.length) return null;
  // con un rol sin restricción (dueño, gerente) ve todo; si no, la suma
  if (l.some((r) => !RUTAS_POR_ROL[r])) return null; // null = todas
  return [...new Set(l.flatMap((r) => RUTAS_POR_ROL[r]))];
}

/** Entra por su rol principal (el primero). */
export function landingDe(rol?: Roles): string {
  const principal = lista(rol)[0];
  return (principal && LANDING_POR_ROL[principal]) || '/inicio';
}

// Rutas reservadas a un rol puntual, se tenga o no menú restringido.
// RESPONDE (el monitor del bot de WhatsApp) es de los dueños: ahí están las
// conversaciones completas de los clientes.
// /caja-dueno: además, el permiso propio caja_dueno (lo decide la API, 25/11/2026)
// '/actualizar-stock' (12/12/2026): cambia el stock y la lista de precios de todo el catálogo
const RUTAS_SOLO_DUENO = ['/whatsapp', '/responde', '/caja-dueno', '/actualizar-stock'];

// La cola de firmas la mira dirección. Un comprador que la viera solo se
// llevaría un 403 del API al entrar: el menú tiene que ofrecer lo que se puede
// abrir de verdad.
// La agenda tiene el teléfono de todos los que escribieron (24/10/2026).
const RUTAS_DIRECCION = ['/aprobaciones', '/actividad', '/agenda', '/mantenimiento'];

// Pantallas de TODOS, cualquiera sea el rol, también los que solo ven su
// pantalla de celular (op salón, fiambrería) y los roles que se sumen después.
// Precios (18/12/2026, Leandro: «quiero que todos los usuarios tengan visible eso
// de precios, porque esto lo va a hacer cualquiera. Desde un cajero, un
// repositor, cualquiera»): consultar el precio e imprimir la etiqueta. La API
// del catálogo es pública, así que no hay nada más que abrir.
export const RUTAS_DE_TODOS = ['/precios'];

/**
 * Cargar repartidores (Reparto › Repartidores, gestion/repartidores en el API)
 * es de gerencia y dueño. Caja y depósito despachan desde Pedidos y Depósito
 * pero no abren Reparto: a ellos no se les ofrece el link (el panel los
 * devolvía a su inicio sin explicar nada y perdían el despacho a medio hacer).
 */
export function puedeCargarRepartidores(rol: string | null | undefined): boolean {
  return rol === 'dueno' || rol === 'gerente';
}

/**
 * Quién crea productos (Leandro, 1/12/2026). 'completa': dueño, gerente, compras y
 * administración. 'ficha': caja y depósito, sin precio, costo ni stock, que completa
 * administración. Si tiene de los dos, manda la completa. La API decide igual
 * (catalogo/alta-ficha.ts) y alta-ficha.spec.ts controla que las dos coincidan.
 */
export const ROLES_ALTA_PRODUCTO = ['dueno', 'gerente', 'administrativo', 'comprador', 'cajero', 'deposito'];
export function altaDeProducto(rol: Roles): 'completa' | 'ficha' | null {
  const l = lista(rol);
  if (l.some((r) => ['dueno', 'gerente', 'administrativo', 'comprador'].includes(r))) return 'completa';
  return l.some((r) => r === 'cajero' || r === 'deposito') ? 'ficha' : null;
}

/**
 * Avisos al celular (6/11/2026): solo los roles a los que la campanita les deja
 * algo que suena (dueños y gerentes: pedidos, pagos y caídas; administrativo: el
 * proveedor para completar). Al resto no se le ofrece: activaría algo que no le
 * llega nunca. Si cambia configuracion.avisos_celular.tipos, revisar esto.
 */
export function recibeAvisosCelular(rol: Roles): boolean {
  return lista(rol).some((r) => r === 'dueno' || r === 'gerente' || r === 'administrativo');
}

export function puedeVer(rol: Roles, pathname: string): boolean {
  const l = lista(rol);
  if (RUTAS_SOLO_DUENO.some((r) => pathname === r || pathname.startsWith(r + '/'))) {
    return l.includes('dueno');
  }
  if (RUTAS_DIRECCION.some((r) => pathname === r || pathname.startsWith(r + '/'))) {
    return l.includes('dueno') || l.includes('gerente');
  }
  if (RUTAS_DE_TODOS.some((r) => pathname === r || pathname.startsWith(r + '/'))) return true;
  const permitidas = rutasPermitidas(rol);
  if (!permitidas) return true;
  return permitidas.some((r) => pathname === r || pathname.startsWith(r + '/'));
}

// El rol viaja en el JWT (cookie odb_token). Acá solo se LEE el payload para
// decidir qué mostrar; la verificación de firma la hace el API en cada llamada.
function payloadDe(token?: string | null): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('utf8');
    return JSON.parse(decodeURIComponent(escape(json)));
  } catch {
    return null;
  }
}

export function datosDesdeToken(token?: string | null): { sub: string | null; rol: string | null; nombre: string | null } {
  const datos = payloadDe(token);
  return {
    sub: typeof datos?.sub === 'string' ? datos.sub : null,
    rol: typeof datos?.rol === 'string' ? datos.rol : null,
    nombre: typeof datos?.nombre === 'string' ? datos.nombre : null,
  };
}

/** La sucursal asignada al usuario (usuarios.sucursal_id), si tiene. */
export function sucursalDesdeToken(token?: string | null): string | null {
  const datos = payloadDe(token);
  return typeof datos?.sucursalId === 'string' && datos.sucursalId ? datos.sucursalId : null;
}

export function rolDesdeToken(token?: string | null): string | null {
  return datosDesdeToken(token).rol;
}

/** Todos sus roles, con el principal primero (los tokens viejos traen solo `rol`). */
export function rolesDesdeToken(token?: string | null): string[] {
  const datos = payloadDe(token);
  const principal = typeof datos?.rol === 'string' ? datos.rol : null;
  const otros = Array.isArray(datos?.roles) ? (datos!.roles as unknown[]).filter((r): r is string => typeof r === 'string') : [];
  return [...new Set([...(principal ? [principal] : []), ...otros])];
}
