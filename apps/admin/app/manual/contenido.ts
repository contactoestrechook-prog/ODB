// El manual del sistema, área por área.
//
// Está escrito como datos y no como una página de texto por dos motivos: se
// puede buscar por palabra (que es como la gente lo va a usar de verdad, con
// una duda concreta y el cliente esperando) y se puede filtrar por el rol de
// quien lo abre, para que un cajero no tenga que pasar por seis pantallas que
// no va a ver nunca.
//
// Regla al escribirlo: cada paso tiene que corresponder a algo que la pantalla
// hace hoy. Un manual que promete de más se deja de leer a la segunda vez.

import { SECCIONES_PANTALLAS } from './secciones-pantallas';

export type Bloque =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'pasos'; titulo?: string; pasos: string[] }
  | { tipo: 'ojo'; titulo?: string; puntos: string[] }
  | { tipo: 'campos'; titulo?: string; filas: [string, string][] };

export type Seccion = {
  id: string;
  titulo: string;
  area: string;
  roles: string[]; // qué roles la usan a diario (para ordenar, no para esconder)
  /** los href del menú (GRUPOS de ui/Header.tsx) que esta sección explica: arman
   *  «Todo el sistema» del manual y el candado de cobertura (scripts/manual-cobertura.mjs) */
  pantallas: string[];
  bajada: string;
  bloques: Bloque[];
};

export const AREAS = [
  'Para empezar',
  'Salón y caja',
  'Depósito',
  'Administración',
  'Compras',
  'Clientes y cuenta corriente',
  'Reparto',
  'Dirección',
  'WhatsApp',
] as const;

// Los temas escritos a mano, por área. Las pantallas que no tenían su tema están
// en secciones-pantallas.ts (26/11/2026); entre los dos cubren todo el menú
// (lo controla scripts/manual-cobertura.mjs).
const ESCRITAS: Seccion[] = [
  // ---------------------------------------------------------------- empezar
  {
    id: 'entrar',
    titulo: 'Entrar al sistema y tenerlo a mano',
    area: 'Para empezar',
    roles: ['dueno', 'gerente', 'comprador', 'cajero', 'deposito', 'administrativo', 'repartidor'],
    pantallas: ['/inicio', '/avisos', '/manual', '/cambiar-clave'],
    bajada: 'Usuario, clave y cómo dejarlo instalado en el teléfono como una aplicación.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'La primera vez',
        pasos: [
          'Entrá con el usuario y la clave que te dieron.',
          'El sistema te va a pedir que cambies la clave. Elegí una que no uses en otro lado.',
          'Cada persona entra con SU usuario. Todo lo que se hace queda con nombre y hora: quién cobró, quién recibió la mercadería, quién aprobó un pago. Prestar el usuario es prestar la firma.',
          'La sesión no se cierra sola: una vez que entraste, seguís adentro hasta que toques «Salir». A alguien que se da de baja en Usuarios el sistema lo saca al minuto.',
          'El manual está arriba de todo en el menú, debajo de Inicio (al dueño le dice «Manual del dueño»), y en Inicio, en la tarjeta negra. Ahí le preguntás lo que quieras, escrito o dictado.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Dejarlo como aplicación en el celular',
        pasos: [
          'Abrí el panel en el navegador del teléfono.',
          'Cuando aparezca el cartel de abajo, tocá "Instalar".',
          'Queda un ícono en la pantalla de inicio y abre en pantalla completa, sin la barra del navegador.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'La campanita de avisos',
        pasos: [
          'En la computadora está arriba del menú lateral; en el celular, en la barra negra de arriba, al lado del logo. El número rojo es la cantidad de avisos sin leer.',
          'Ahí llegan los avisos que el sistema deja para vos: un proveedor que escribió, un pago para revisar, un pedido que nadie tomó, un arreglo que se hizo en tu área.',
          'Cada aviso dice quién escribió y va en renglones. Si es largo, «Ver todo» lo muestra entero; si el cliente mandó un archivo, se abre con «Ver archivo».',
          'Los avisos del WhatsApp de la casa (pagos, consultas, derivaciones) les llegan a los tres dueños. El primero que toca "Listo" lo cierra para todos y queda su nombre.',
          'La pestaña "Atendidos" muestra quién cerró cada aviso en las últimas 48 horas.',
          'Muchos avisos se cierran solos cuando el tema se resuelve: el cobro que se aprobó, el pedido que alguien tomó, el WhatsApp que finalmente llegó.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Avisos en el celular',
        pasos: [
          'Lo importante de la campanita te puede llegar al celular o a la computadora aunque no tengas el sistema abierto. Se activa en cada aparato: menú → "Avisos en el celular" → "Activar avisos", y tocá "Permitir" cuando el navegador pregunte.',
          'En el iPhone, primero agregá el sistema a la pantalla de inicio (Safari → Compartir → "Agregar a pantalla de inicio") y activalo desde ese ícono: en una pestaña de Safari los avisos no llegan. La pantalla muestra los pasos.',
          'A los dueños les suena un pedido que nadie tomó, un pedido cuyo aviso no le llegó a administración, un comprobante o consulta de pago, y cuando se cae una línea de WhatsApp o el bot. A administración, un proveedor para completar. Lo demás sigue solo en la campanita.',
          'De 22 a 8 no suena: lo que llega de noche sale a las 8 en un solo aviso. Al tocar un aviso se abre la pantalla donde se resuelve.',
          'En la misma pantalla ves en qué aparatos los tenés y podés quitar uno (por ejemplo, un celular que ya no usás).',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Si algo está mal: "Esto está mal"',
        pasos: [
          'En cualquier pantalla, abajo a la izquierda, está el botón "Esto está mal". Tocalo y contá qué esperabas (escrito o dictado con el micrófono). La pantalla y los datos se adjuntan solos.',
          'La IA te contesta en el momento: si es un dato que se corrige ahí mismo, te dice exactamente qué tocar; si es un error del sistema, le llega a Leandro como tarea y te avisamos por la campanita cuando quede arreglado.',
          'En Entrada por foto, el cuadro "Aclaraciones para la IA" también se puede dictar: tocá "Dictar", hablá, y después "Volver a leer con mis aclaraciones".',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Cuando algo se ve raro',
        puntos: [
          'Si aparece el aviso de actualización arriba, tocá "Actualizar ahora": estás viendo una versión vieja de la pantalla.',
          'Si en el celular algo se ve cortado o fuera de la pantalla, sacá una captura y mandala: es un error de pantalla, no tuyo, y se arregla en el sistema.',
          'Cada persona ve el menú de su área. Si no ves una pantalla, es porque tu rol no la abre, no porque esté rota.',
        ],
      },
    ],
  },

  // ------------------------------------------------------------------- caja
  {
    id: 'caja-vender',
    titulo: 'Cobrar una venta',
    area: 'Salón y caja',
    roles: ['cajero', 'gerente', 'dueno'],
    pantallas: ['/caja'],
    bajada: 'El circuito de todos los días: abrir la caja, cargar, cobrar y cerrar.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Abrir la caja',
        pasos: [
          'Al empezar el turno, "Abrir caja" y cargá la base inicial: el efectivo que hay en el cajón antes de vender.',
          'Si la base está mal cargada, el arqueo del cierre va a dar diferencia toda la jornada.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cargar los productos',
        pasos: [
          'Pasá el código de barras con el lector, o buscá por nombre.',
          'Varias unidades del mismo producto: escaneá una y tocá C, tipeá la cantidad y Enter (C 10 = diez unidades). También podés escribirla en el casillero del renglón, o antes de escanear tipear "6*" para que el próximo entre de a 6.',
          'Si el producto no tiene stock en tu sucursal, igual lo reconoce: te dice "sin stock" y desde cuándo (la fecha del último egreso). Si lo tenés en la mano, el stock está mal: avisá a depósito.',
          'Si el código no está vinculado a ningún producto, el sistema te lo dice: buscá el producto por nombre y tocá "Vincular este código" en el resultado. Queda guardado y la próxima vez entra solo.',
          'Etiquetas de la balanza (pan al peso, fiambres, tortas): escanealas como cualquier código. El sistema reconoce el PLU y toma de la etiqueta los kilos (si el producto se vende por peso) o las unidades; el precio sale de la lista. Si un PLU no está cargado, la caja avisa y se vincula ahí mismo; en la ficha del producto están el PLU y la casilla "se vende por peso".',
          'Si el peso de la etiqueta vino mal (por ejemplo 0,001 kg), corregilo en el casillero de kilos del renglón: escribí los gramos ("350") o los kilos con coma ("0,350") y Enter. También sirve C 350, o tocar el renglón y los números del teclado en pantalla, que en un producto por peso son gramos.',
          'Si un producto no aparece, probá con parte del nombre. Si sigue sin aparecer, avisá a backoffice: falta darlo de alta o vincularle el código.',
          'El precio sale de la lista, no se escribe a mano.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Devolución sin supervisor en el local',
        pasos: [
          'En la caja, "Devolución": elegí la venta, marcá qué se devuelve y, si no hay nadie con el PIN, tocá "Pedir autorización a distancia".',
          'A los supervisores les llega en el acto por WhatsApp y por la campanita del panel. Aprueban o rechazan desde el celular, en Aprobaciones.',
          'Si la plata vuelve por Mercado Pago, la tiene que aprobar un dueño. El sistema la devuelve solo. Si Mercado Pago no confirma, avisa a los dueños: no la devuelvas por otro medio.',
          'Cuando uno aprueba, el sistema hace la devolución solo: repone el stock, emite la nota de crédito y, si marcaste reintegro en efectivo, registra el egreso. La caja lo muestra en un cartel arriba; hasta entonces podés seguir vendiendo.',
          'Supervisores: la campanita tiene el botón "Ir a Aprobaciones" y el WhatsApp trae el link. La devolución que se pide con el cliente adelante es lo primero de la bandeja.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Antes de cobrar: el documento del cliente',
        pasos: [
          'Pedí el DNI (o el CUIT si es cuenta corriente) y cargalo.',
          'Si el cliente ya compró antes, aparece su nombre y, después de tres compras, qué suele llevar. Ese atajo suma el producto de un toque.',
          'Si es cliente de cuenta corriente, aparece el saldo anterior, cómo queda con esta venta y cuánto le queda disponible.',
          'Si el cliente no lo quiere dar, seguí sin DNI. No frena la venta.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Formas de cobro',
        filas: [
          ['Efectivo', 'Entra al arqueo del turno.'],
          ['Mercado Pago (QR)', 'Al tocar Cobrar, el importe viaja al QR de tu caja: el cliente escanea el mismo QR de siempre, ve el monto ya cargado y solo confirma. La venta se registra y el ticket se imprime solos cuando Mercado Pago aprueba el pago; "Cancelar cobro" no registra nada. Si el cliente ya pagó por fuera o Mercado Pago no responde, "registrar igual". La primera vez, la caja te pide elegir cuál de los QR de la cuenta es el que está en tu mostrador (queda guardado).'],
          ['Tarjeta (posnet)', 'Elegí la terminal que usaste. El sistema después cruza contra lo que liquida la tarjeta.'],
          ['Dólares', 'El cliente paga con dólares en billete. La caja muestra el total en dólares con el dólar blue de Ámbito (la venta; el valor está arriba, en «Dólar», y se actualiza solo cada 10 minutos). Anotá con cuántos dólares paga (o tocá un atajo: lo justo, o un billete redondo) y la caja dice el vuelto, que se da en pesos. Si no alcanzan, «Dividir pago» y el resto por otro medio. Paga precio de contado, igual que en efectivo. Los dólares se cuentan aparte al cerrar.'],
          ['Cuenta corriente', 'Solo si el cliente la tiene habilitada y le queda disponible. No baja plata: sube la deuda.'],
          ['PedidosYa', 'Para todo lo que sale por PedidosYa. Lo cobra PedidosYa: no entra plata a la caja y no hace falta el DNI. Esas ventas se ven aparte en Mi turno, en el cierre y en Ventas › Medios de pago.'],
          ['Cheque', 'Queda en cartera y se ve en la pantalla de Cheques.'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Si se corta el internet',
        pasos: [
          'La caja sigue vendiendo, SOLO en efectivo (en pesos, o en dólares con la última cotización que tenía la máquina). Arriba aparece "SIN CONEXIÓN" con la cantidad de ventas sin mandar. Tocalo para ver cada una.',
          'Cada venta se guarda en el disco de esa máquina antes de mandarla y sale sola cuando vuelve la conexión, también si se corta la luz o se cae el sistema. No se borra hasta que el sistema confirma que la registró.',
          'Si mientras tanto cambió un precio o se cerró la caja, la venta entra igual por lo que se cobró, con la hora en que se hizo. Administración la ve en Controles de caja.',
          'Si dice que la computadora no pudo guardar la venta, no cierres la pantalla ni borres el ticket: avisá a un encargado y volvé a tocar Cobrar cuando haya conexión.',
          'Tarjeta, QR y cuenta corriente quedan bloqueados: el posnet está muerto igual, y la cuenta corriente no puede verificar el saldo sin conexión.',
          'Al cerrar la caja primero se mandan las ventas que falten. Si no hay conexión, no se cierra hasta que salgan.',
          'Si el corte es largo, la salida rápida es compartir internet desde un celular: el sistema anda igual por cualquier conexión.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Sin stock, sin código o sin precio',
        pasos: [
          'Si el sistema dice que no hay stock y el producto está en la mano, cobralo. Queda en el informe diario de administración.',
          'Si no tiene código, buscalo por el nombre y cobralo.',
          'Si no tiene precio cargado, no se vende: avisale a administración.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'En la góndola dice menos',
        pasos: [
          'Tocá el producto en el ticket y después «En la góndola dice menos».',
          'Poné el precio de la góndola. Un encargado escribe su PIN, que vale solo para ese producto a ese precio.',
          'Se cobra el más bajo de los dos. Administración lo ve en Controles de caja para corregirlo.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Anular un ticket',
        pasos: [
          'En «Mi turno», elegí el ticket y tocá «Anular este ticket». El último también se anula con «Anular última».',
          'Escribí el motivo. Un encargado escribe su PIN, que vale solo para ese ticket. Nadie se autoriza a sí mismo.',
          'La pantalla dice qué hacer con la plata: devolverla en efectivo, anularla en el posnet o avisarle a administración.',
          'Los tickets pagados con Mercado Pago los anula un dueño con su usuario. Primero vuelve la plata y después se anula. Si Mercado Pago no confirma, el ticket no se anula.',
          'También los anula un dueño si son de otra caja, si la caja ya se cerró, si se pagaron con cuenta corriente o si ya tuvieron una devolución.',
          'Si se cobró por PedidosYa, la plata la devuelve PedidosYa: la caja no saca efectivo. Al devolver, queda elegido «Otro medio».',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Cosas que no se hacen a mano',
        puntos: [
          'El descuento necesita autorización: pide el PIN de un supervisor. No es desconfianza, es que quede registrado quién lo dio.',
          'Una devolución se hace desde "Devolución de venta", eligiendo la venta y los renglones. Nunca cobrando en negativo.',
          'La consulta de precio (F9) no toca la venta en curso.',
        ],
      },
    ],
  },
  {
    id: 'caja-pago-cuenta',
    titulo: 'Un cliente de cuenta corriente deja un pago',
    area: 'Salón y caja',
    roles: ['cajero', 'administrativo', 'gerente', 'dueno'],
    pantallas: ['/caja'],
    bajada: 'Lo tomás vos, pero la deuda baja recién cuando lo aprueba el dueño.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'Quien cargó el cobro recibe un aviso en la campanita cuando el dueño lo aprueba (con el saldo nuevo del cliente) o lo rechaza (con el motivo).',
      },
      {
        tipo: 'pasos',
        pasos: [
          'En la caja, "Dejó un pago". Cargá el monto y con qué pagó.',
          'Si hay comprobante (foto de la transferencia, ticket del posnet), sacale una foto y adjuntala. Es lo que después zanja cualquier discusión.',
          'El pago queda en "Cobros a ingresar" y al dueño le llega el aviso.',
          'Cuando él lo aprueba, ahí sí baja la deuda del cliente y se emite el recibo con número.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Hasta que no está aprobado, el cliente sigue debiendo ese monto en el sistema. Es a propósito: nadie más que el dueño toca la cuenta corriente.',
          'Vos podés ver los pagos que cargaste vos, para saber si ya se aplicaron. La cola completa del local la ve dirección.',
        ],
      },
    ],
  },
  {
    id: 'caja-controles',
    titulo: 'Controles de caja: el informe de cada día',
    area: 'Salón y caja',
    roles: ['administrativo', 'gerente', 'dueno'],
    pantallas: ['/controles-caja'],
    bajada: 'Lo que pasó en la caja y hay que mirar o corregir.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Todos los días a las 8 le llega a administración, por la campanita, el resumen de lo que pasó ayer. Si no hubo nada, no llega.',
          'En Controles de caja elegí el día. Están los productos vendidos sin stock, los precios distintos en la góndola, los tickets anulados y las ventas que llegaron demoradas.',
          'Corregí lo que corresponda (el stock, la factura que falta, el precio o la etiqueta) y tocá «Marcar como revisado». Podés anotar qué hiciste.',
          '«Sigue abierto» muestra las ventas guardadas sin registrar y las devoluciones por Mercado Pago sin confirmar. Quedan ahí hasta que se resuelven. «Reintentar» es solo para un dueño y no devuelve dos veces.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: ['Las ventas hechas en modo prueba no entran en el informe.'],
      },
      {
        tipo: 'texto',
        texto: 'Los encargados los elige un dueño en Usuarios: marca «Encargado de caja» y les pone un PIN. Con ese PIN solo autorizan anular un ticket y cobrar el precio de la góndola.',
      },
    ],
  },
  {
    id: 'caja-cierre',
    titulo: 'Cerrar la caja y arquear',
    area: 'Salón y caja',
    roles: ['cajero', 'gerente', 'dueno'],
    pantallas: ['/caja', '/cierres'],
    bajada: 'Contar lo que hay contra lo que el sistema dice que tendría que haber.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'Queda quién cerró la caja (columna "Cerró" en Cierres). Un cierre con diferencia le avisa a la dirección por la campanita, con lo que tenía que haber y lo que se contó.',
      },
      {
        tipo: 'pasos',
        pasos: [
          '"Cerrar caja · arqueo" al terminar el turno.',
          'Aparece la planilla de cierre: cuántas ventas hubo, cuánto se cobró por cada medio (efectivo, Mercado Pago, tarjeta por posnet, transferencia, dólares, cuenta corriente, PedidosYa) y el efectivo que tiene que haber en el cajón: base inicial más ventas en efectivo, menos los vueltos en pesos de los cobros en dólares, más ingresos, menos retiros.',
          'Contá el cajón y cargá lo que hay de verdad. Si en el turno entraron dólares, se cuentan aparte: la caja pide «Dólares contados» y no cierra sin ese número.',
          'Al cerrar queda la planilla final con la diferencia. Se imprime con el botón "Imprimir cierre" y queda guardada en Cierres → Histórico (botón Ver).',
          'Si hay diferencia, se registra. No la ajustes para que dé cero: la diferencia sirve justamente para encontrar el error.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Todo retiro o ingreso de efectivo que no sea una venta se carga como movimiento de caja, con monto y motivo, en el momento.',
          'Un retiro nunca deja la caja en negativo: al elegir «Retiro» se ve cuánto efectivo hay (lo de la apertura, más las ventas en efectivo, más los ingresos, menos los retiros). Con la caja en $0 no se puede retirar nada, y no se puede retirar más de lo que hay. Lo mismo para devolver en efectivo: si no alcanza, se devuelve por otro medio.',
          'Una caja que queda abierta de un día para otro ensucia el arqueo del día siguiente.',
        ],
      },
    ],
  },

  // --------------------------------------------------------------- depósito
  {
    id: 'pedido-llega',
    titulo: 'Llega un pedido: quién se entera, quién lo toma y dónde queda',
    area: 'Salón y caja',
    roles: ['dueno', 'gerente', 'cajero', 'deposito', 'administrativo'],
    pantallas: ['/pedidos'],
    bajada: 'El recorrido completo, del WhatsApp del cliente a la entrega, con el nombre de quien hizo cada paso.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Cómo llega y cómo se recibe',
        pasos: [
          'Un pedido entra por el WhatsApp de la casa (el bot), la tienda web, la app, PedidosYa, Tiendanube o cargado a mano en Pedidos («Nuevo pedido» o «Pedido por WhatsApp»).',
          'Al teléfono de administración le llega en el acto un WhatsApp con la tarjeta del pedido y el link "Tomalo acá".',
          'En el panel, a quien atiende pedidos (dueños, caja y depósito) le aparece la ventana "Llegó un pedido", con sonido, en cualquier pantalla.',
          'El que lo va a atender toca "Lo tomo" (en la ventana, en Pedidos o desde el link del WhatsApp). Queda su nombre y la ventana se va para todos.',
          'Desde la Caja se sale por arriba a la derecha: «Pedidos» (dice cuántos hay abiertos en la sucursal; en rojo si alguno está sin tomar) y «Menú». El ticket que estabas cargando no se pierde: al volver a la Caja sigue ahí. Con el cartel «Abrir caja» en pantalla, las salidas son «Ir a Pedidos» y «Menú».',
          'A quien le asignan un pedido para armar le aparece la ventana «Te toca armar» en cualquier pantalla, también en la Caja, con vibración y un sonido. «Armarlo» abre el armado; al terminar, «Volver a la Caja» lo deja cobrando de nuevo.',
          'Si a los 15 minutos (en horario de 8 a 21) nadie lo tomó, sale UN reclamo por WhatsApp a administración y un aviso a los dueños. Se cierran solos cuando alguien lo toma.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cargar un pedido a mano («Nuevo pedido»)',
        pasos: [
          'Para el cliente que llama, escribe o pide en el mostrador algo para armar. Pedidos › «Nuevo pedido», arriba a la derecha.',
          'El cliente: el nombre y, si lo tenés, el celular con la característica. Con el celular, el pedido queda unido a su WhatsApp: si después manda el comprobante, no se arma otro pedido.',
          'Lo que pide: buscá cada producto por nombre o código. Se ve el precio y cuánto hay en el local; lo que no tiene stock no se puede elegir. Corregí la cantidad o sacalo con la ×.',
          'Cómo lo recibe: «Lo retira en el local» o «Envío a domicilio» (pide la dirección). Cómo paga, si lo dijo, y algo más para quien lo arma.',
          '«Cargar pedido»: entra sin tomar, con el stock reservado, y suena en las cajas como cualquier otro. Arriba queda el código y el total. Si algo no alcanzaba, se reserva lo que hay y el pedido sale marcado.',
          'Si el mismo cliente ya tiene un pedido cargado hace menos de 10 minutos, no deja cargar otro: abrí ese pedido y usá «+ Sumar un producto».',
          '«Pedido por WhatsApp» es la otra forma: pegás o dictás el mensaje del cliente y la IA arma la lista.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Cada paso y dónde queda registrado',
        filas: [
          ['Entra', 'Pedidos › Detalle › "Quién hizo cada cosa": por dónde entró y, si lo cargó alguien, quién.'],
          ['Aviso a administración', 'Cuándo salió el WhatsApp y cuándo le llegó al teléfono.'],
          ['Lo tomo', 'Quién lo tomó y a qué hora. En la tarjeta dice "Lo tiene …".'],
          ['Preparar / Marcar listo', 'Quién y cuándo. Preparar un pedido que nadie tomó, lo toma.'],
          ['Despachar / Repartidor', 'Quién lo despachó y quién le asignó repartidor.'],
          ['Cambió el envío', 'Quién cambió la fecha, la franja o la dirección de un envío, y cómo quedó.'],
          ['Entregado', 'Quién lo entregó y cómo pagó (efectivo, tarjeta o transferencia). El efectivo entra en la caja abierta.'],
          ['Faltaba stock', 'Qué se sacó, qué se puso en su lugar y cómo cambió el total, con el nombre de quien lo hizo.'],
          ['Se le avisó al cliente', 'Cuándo supo el cliente que faltaba un producto: el WhatsApp del «No hay» del armado, la pregunta por un parecido o lo que se le escribió desde el teléfono del local (con el texto). Si se sacó algo y no figura ningún aviso, lo dice en rojo. Una llamada no queda: anotala en el armado («Lo llamé y dijo que sí / que no»).'],
          ['Cancelar', 'Quién lo canceló. Se devuelve el stock y le llega la baja a administración.'],
          ['Devolvió el pedido', 'Quien lo armaba, cuándo y por qué. Si la caja le sacó el armado a alguien, también queda.'],
          ['Preguntó / le escribieron', 'Cada mensaje entre quien arma y la caja, con nombre y hora.'],
          ['Deshizo un paso', 'Quién volvió atrás un «Listo» o un «Salió», y quién soltó un pedido que había tomado.'],
          ['Sumó un producto', 'Quién lo sumó, cuántos y cómo cambió el total («Sumó 4 × … ($43.200 → $59.600)»).'],
          ['Editó el pedido', 'Quién lo editó, cuándo y cada cambio en su renglón: cantidades de antes y de ahora, lo que sacó y lo que sumó, la entrega, la forma de pago, la nota y el total de antes y el de ahora.'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'El cliente cambia algo con el pedido ya cargado (editar el pedido)',
        pasos: [
          'Pedidos › «Editar» en la tarjeta del pedido, o abrí el pedido › «Editar pedido».',
          'Productos: «−» y «+» o escribí la cantidad (1,5 para un kilo y medio). «Sacar» lo saca; «Volver a poner» lo devuelve. «+ Sumar un producto» busca otro: se ve el precio de lista que le corresponde a ese cliente y cuánto hay en la sucursal; lo que no tiene stock no se puede elegir.',
          'Entrega: el día (vacío = lo antes posible), la franja y, si es un envío, la dirección.',
          'Retiro o envío: «Retira en la sucursal» o «Envío a domicilio». Pasarlo a envío pide la dirección y el pedido pasa a Envíos (si ya estaba listo, sale desde ahí); pasarlo a retiro va a la mesa de retiro. Se puede hasta que sale. El código del pedido no cambia. Si el cliente lo pide por WhatsApp, el bot lo cambia solo.',
          'Cómo paga: efectivo, tarjeta, transferencia, Mercado Pago o cuenta corriente. Si la nota dice «Paga con …», se corrige sola.',
          'La nota del pedido: la ven quien lo arma, la caja y el repartidor.',
          'Abajo, «Lo que cambia» muestra todo junto con el total de antes y el de ahora. «Guardar cambios» lo guarda; «Volver sin cambiar» no toca nada.',
          'Al subir una cantidad se reserva el stock; al bajarla o sacar un producto, se libera. Lo que ya llevaba conserva su precio; lo que se suma va al precio de hoy.',
          'Si alguien ya lo está armando, le llega cada cambio en su pantalla y por WhatsApp. Si ya estaba listo, corregí la bolsa. Si paga por transferencia y ya estaba listo, le llega el alias con el total nuevo. Al cliente no le llega nada más: avisale vos.',
          'Si mientras lo editabas alguien lo cambió (por ejemplo, el armado sacó algo que faltaba), no se guarda y avisa: cerrá, volvé a abrir el pedido y hacelo de nuevo.',
          'Productos: hasta que está listo, y nunca si ya está pagado por Mercado Pago o es de PedidosYa (lo nuevo va en otro pedido). La entrega, el pago y la nota se cambian también con el pedido en camino. Un pedido cancelado no se edita. Uno entregado lo abre un dueño con «Editar pedido» y se entrega de nuevo; lo que el cliente devuelve se hace con «Devolución» en la Caja.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Entregar y cobrar',
        pasos: [
          '«Entregar» pregunta «¿Cómo pagó?». El efectivo no viene marcado solo: elegí cómo pagó de verdad.',
          'Efectivo entra en la caja abierta de la sucursal. Transferencia: confirmá que entró antes de darlo por cobrado.',
          '«Cuenta corriente»: buscá la cuenta del cliente (solo aparecen las abiertas, con lo que deben, el tope y si la factura sale A o B) y tocá «Entregado a cuenta corriente». Se factura con condición cuenta corriente y la deuda queda en su cuenta. Si el cliente no tiene cuenta abierta, primero se abre en Cuentas corrientes › «Sumar cuenta».',
          'Si se entregó pero la factura no salió, el pedido queda entregado y te avisa: se emite desde Facturación con condición cuenta corriente.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Si hay que devolver, deshacer o consultar',
        pasos: [
          'Quien arma tiene arriba del armado, siempre a la vista, «Preguntarle a …» (el nombre de quien se lo asignó) y «No lo puedo armar».',
          '«Preguntarle a …»: escribe o dicta la duda y la manda. A la caja de esa sucursal le aparece la ventana «Pregunta del armado» en cualquier pantalla, con sonido, y a quien se lo asignó le llega además por WhatsApp. Se contesta ahí mismo, o en Pedidos › Detalle › «Mensajes con …».',
          'La respuesta le llega a quien arma en el armado (el botón se pone rojo: «… te escribió», suena y vibra) y por WhatsApp. La caja también le puede escribir primero, desde el detalle del pedido.',
          '«No lo puedo armar»: pide el motivo y devuelve el pedido. Queda sin quién lo arme, con lo que ya estaba cargado en el carro, y a la caja le aparece «Devolvieron un pedido» con el motivo y el botón «Dárselo a otra persona». A quien se lo asignó le llega por WhatsApp.',
          'Para sacarle el armado a alguien sin dárselo todavía a otro: Pedidos › «Lo arma … · Cambiar» › «Sacárselo».',
          'Finalizó sin querer: apenas termina, el cartel «¡Listo!» trae «Lo finalicé sin querer» (dura 20 segundos) y el pedido se le abre de nuevo. Después de eso lo vuelve atrás la caja: Pedidos › Detalle › «Volver a En preparación».',
          'Se marcó «Despachar» y no salió: Pedidos › Terminados › el pedido › «No salió: volver a Listos». Queda con el mismo repartidor.',
          'Tomó un pedido por error: Pedidos › Detalle › «Soltarlo». Vuelve a quedar sin tomar y suena de nuevo en las cajas. Solo mientras nadie lo empezó a preparar; lo suelta quien lo tomó o un encargado.',
          'Se marcó «Entregado» y el cliente no se lo llevó: un dueño entra a Pedidos › Terminados › el pedido › «Deshacer entregado» y escribe qué pasó. Se anula el ticket de la entrega (el stock vuelve), el pedido vuelve a Listos (o a En camino, si era un envío) con lo suyo reservado y se entrega de nuevo cuando corresponda. La pantalla dice qué hacer con la plata y si al cliente le había llegado el WhatsApp de «fue entregado».',
          'Se lo llevó pero algo quedó mal (cantidades, productos o cómo pagó): un dueño entra al pedido entregado › «Editar pedido» y escribe qué hay que corregir. Se anula el ticket, se abre la edición de una y, cuando está bien, se entrega de nuevo: sale un ticket nuevo con lo correcto. Al cliente no le llega otro WhatsApp. En un envío se corrigen el pago, la entrega y la nota; si cambian productos, se entrega y se hace la «Devolución» en la Caja.',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Lo que no se deshace desde Pedidos',
        puntos: [
          'Un pedido entregado ya tiene su venta y su cobro: lo que el cliente devuelve se hace con «Devolución» en la Caja. Si se marcó entregado por error, o hay que corregirlo, lo hace un dueño (arriba). No se deshace si se cobró con Mercado Pago, fue a cuenta corriente, lo cobró PedidosYa, el ticket ya tuvo una devolución o la factura ya salió.',
          'Un pedido cancelado no vuelve: se liberó el stock y se avisó la baja. Se carga de nuevo.',
          'Al deshacer «Listo» o «Salió» no se le escribe solo al cliente. Si ya le había llegado el WhatsApp de que estaba listo o en camino, la pantalla lo dice para que le avises; cuando esté listo o salga de verdad, le llega otra vez.',
          'De 22 a 8 no sale ningún WhatsApp entre quien arma y la caja: queda para las 8. En la pantalla se ve igual, en el momento.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          '"Más tarde" (la X de la ventana) la esconde 10 minutos en tu pantalla, nada más: el pedido sigue sin tomar y el reclamo sale igual.',
          'Si al entregar falta algo en el stock, el sistema no entrega a medias: muestra qué producto falta, cuántos lleva el pedido y cuántos hay, y pregunta qué hacemos. "Sacarlo" lo saca del pedido (si hay algunos, se entregan los que hay). "Reemplazarlo" busca otro producto con stock en esa sucursal y lo pone al precio de hoy. Cuando no falta nada, "Entregar" sigue con el total nuevo.',
          'Si el pedido ya estaba pagado (Mercado Pago o PedidosYa) y el total cambia, la ventana dice cuánto hay que devolverle o cobrarle al cliente.',
          'Si al cliente se le ofreció un cambio (un parecido por algo que faltaba) y no figura la respuesta, el pedido no pasa a listo, no sale y no se entrega: la ventana pregunta «¿Qué dijo?» y hay que anotarlo primero.',
          'Los entregados y cancelados de la última semana están en Pedidos › "Terminados (7 días)".',
          'Al cliente le llega un WhatsApp cuando su pedido está listo, sale y se entrega. Por eso la web y la app ahora le piden su WhatsApp.',
        ],
      },
    ],
  },
  {
    id: 'deposito-pedidos',
    titulo: 'Preparar pedidos',
    area: 'Depósito',
    roles: ['deposito', 'cajero', 'gerente', 'dueno'],
    pantallas: ['/deposito', '/salon'],
    bajada: 'La cola de lo que hay que armar, en orden.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'La pantalla de Depósito muestra tres columnas: recibidos, en preparación y listos para retirar.',
          'Quien ve toda la cola (dueños y encargados) tiene en cada pedido «¿Quién lo arma?»: elegís a la persona y le aparece «Te toca armar». Si ya tiene a alguien dice «Lo arma … · Cambiar». Si el pedido no trae nada de fiambrería, fiambrería no aparece en la lista.',
          'Al lado de cada nombre dice si tiene el sistema abierto y dónde («abierto en el celular»). Abierto es que entró hoy y no tocó «Salir»: aunque haya pasado a WhatsApp o tenga el celular guardado, sigue abierto y se le puede asignar (le llega el WhatsApp y al volver lo ve). Si no entró hoy o tocó «Salir», lo dice. El pedido le aparece solo a esa persona, con SU usuario: si elegís a alguien que no lo tiene abierto, avisa y te propone a quien sí lo tiene abierto en su área. En fiambrería, la compu está entrada como «Fiambre ODB».',
          '"Empezar a preparar" cuando lo agarrás. Así el resto sabe que ese pedido ya tiene dueño.',
          '"Marcar listo" cuando está armado.',
          '"Entregar" cuando se lo lleva el cliente o sale con el repartidor.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Si falta un producto mientras armás: tocalo y elegí «No hay en la góndola (o hay menos)». Poné cuánto hay (0 si no hay nada). Si no ofrecés nada en su lugar, el pedido y su total se corrigen solos, y en el historial queda cuánto había y cuánto decía el sistema. Si el cliente ya pagó, avisa para que se lo digas a la caja.',
          '«¿Tenés algo parecido?»: el sistema te sugiere lo que se parece y hay en la sucursal, con su precio y cuántos equivalen (si falta una manteca de 200 g, sugiere 2 de 100 g). Elegís uno (o buscás otro) y queda «Para consultar»: el pedido todavía no cambia.',
          'Cuando terminaste de recorrer el pedido, tocá «Consultar al cliente»: le llega un WhatsApp por cada cambio, de a uno («Manteca 200 g no hay. En su lugar va 2 × Manteca 100 g. ¿Te sirve? Respondé SÍ o NO»), al mismo chat donde pidió. Con el SÍ entra el parecido; con el NO sale lo que falta. Cada respuesta te aparece en la pantalla, y al final te llega un WhatsApp con los cambios confirmados y el total nuevo. Sumá al carro lo que entró y finalizá.',
          'Si el cliente pregunta algo en vez de contestar sí o no, lo ves en la pantalla («Escribió: …») y el bot le contesta. Si te contesta por teléfono o no tiene WhatsApp, anotá su respuesta con «Me dijo que sí» o «Me dijo que no». De 22 a 8 no sale ningún mensaje: la consulta queda en cola y sale a las 8.',
          'Un pedido incompleto marcado como listo llega mal al cliente y vuelve como reclamo: lo que no hay se corrige antes de finalizar.',
          'En fiambrería, la ventana del pedido tiene «No hay» en cada renglón (mismo funcionamiento: cuánto hay, en kilos, y si tenés algo parecido; el parecido se lo consulta al cliente quien arma el pedido). El pedido que tomaste con «Lo preparo» queda en la ventana en verde, «Lo estás preparando», sin sonar, hasta que tocás «Listo, ya está».',
          'El tablero de fiambrería (23/12/2026): Salón › «Armar pedidos» tiene tres columnas, «Para hacer», «Preparando» y «Listos para entregar», y cada pedido avanza con un toque: «Empezar», «Listo» y «Entregado». Arriba dice cuánto hay que hacer hoy de cada cosa, sumando los pedidos, y cuántas hay en stock. Si el pedido trae varios productos, se toca cada uno al ponerlo y recién ahí se habilita «Listo». Si tocaste «Listo» sin querer, «Deshacer» está arriba durante 30 segundos. Los pedidos para otro día van abajo, en «Más adelante», y pasan solos a «Para hacer» el día que se retiran; los que quedaron sin terminar van en «De días anteriores». Si falta algo, tenés que preguntarle a la caja o no lo podés armar: «Falta algo o tengo una duda».',
          'En fiambrería, el pedido que se entrega otro día no suena cuando entra (21/12/2026). Queda a la vista en Salón › «Armar pedidos», abajo, en «Para otro día», con lo que lleva, para quién es y cuándo va a sonar. La alarma empieza cuando abre el local el día de la entrega y no para hasta que alguien toca «Lo preparo». Si conviene adelantarlo, tocá «Lo preparo ahora». El pedido para hoy, o sin día, suena apenas entra, como siempre.',
          'Fiambrería entrega lo que armó y nunca cobra (5/12/2026). En Salón › «Para entregar» están los retiros que armó fiambrería y el cliente todavía no se llevó: quién retira, cuándo y si ya está pago. Cuando se la dan, tocan «Entregado». Si falta cobrar, en Pedidos la tarjeta queda primera en Listos, en rojo, «Ya se lo llevó · falta cobrar», con el botón «Cobrar»: lo cobra la caja. Si ya estaba pago (Mercado Pago o PedidosYa), se cierra solo. Abajo, «Entregadas»: las que se llevaron hoy (o ayer, u otro día eligiendo la fecha), con el cliente y su teléfono, quién retiró, quién se la dio, a qué hora y cómo se cobró; se busca por nombre, teléfono o código.',
          'En Salón › «Armados» (9/12/2026) está todo lo que armó fiambrería en las últimas 24 horas, 48 horas o 7 días: retiros y envíos a domicilio, lo haya entregado fiambrería, la caja o el repartidor. Cada pedido dice en qué quedó (armado esperando, se lo llevó el cliente, en camino, entregado o cancelado), cuándo entró, quién lo armó y a qué hora, quién lo entregó y cómo se cobró. Arriba de todo, en rojo, quedan los pedidos asignados a fiambrería que todavía no se armaron, sean del día que sean (aunque hayan entrado antes de las 24 horas, 48 horas o 7 días elegidos): si ya se entregaron o el cliente no los quiere, hay que avisarle al encargado para cerrarlos. Se busca por nombre, teléfono, código o producto.',
          'El nombre y el teléfono, siempre (13/12/2026). En la ventana del pedido, en el armado, en «Para entregar», en «Entregadas» y en «Armados», cada pedido dice quién retira (o quién recibe, si es un envío) con su teléfono al lado, para buscarlo o llamarlo. Si retira otra persona, abajo va el cliente como figura en su ficha. El bot de WhatsApp ya no anota el teléfono en el lugar del nombre: si no sabe cómo se llama el cliente, se lo pregunta al pasarle el pedido («¿A nombre de quién lo anoto?») y con la respuesta el pedido queda confirmado. Se pregunta una sola vez: después el nombre queda en su ficha. Los pedidos de antes que entraron sin nombre dicen «Sin nombre», con el teléfono al lado.',
        ],
      },
    ],
  },
  {
    id: 'deposito-recepcion',
    titulo: 'Recibir mercadería: con una foto, escaneando o a mano',
    area: 'Depósito',
    roles: ['deposito', 'administrativo', 'gerente', 'dueno'],
    pantallas: ['/recepcion'],
    bajada: 'Se anota qué llegó y cuánto: queda en prebodega. Pasa a bodega y suma al stock cuando administración registra la factura.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Con una foto',
        pasos: [
          'En Recepción tocá «Con una foto» y sacale una foto al remito o a la factura. Que entre toda la hoja.',
          'Cuando termina de leerla, revisá el proveedor, el número y la sucursal.',
          'De cada producto, contá y tocá «Conté N» si es lo que dice el papel. Si es otra cantidad, escribila. Si no vino, tocá «No llegó». Ninguna cantidad se pone sola.',
          'Si pregunta «¿Es…?», mirá el producto antes de contestar. Si no sabés cuál es, tocá «No sé: que lo vea administración» y contalo igual.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Escaneando uno por uno',
        pasos: [
          'En Recepción tocá «Escaneando uno por uno» y completá el proveedor, el número y la sucursal.',
          'Pasá el producto por el lector, sin tocar ningún campo, o tocá «Escanear con la cámara». Si no tiene código, buscalo por el nombre.',
          'Escribí cuántos llegaron y tocá «Agregar y seguir». Ese botón agrega sólo ese producto: no cierra nada.',
          'Si el sistema no conoce el código, elegí qué producto es. Si no está, escribí cómo se llama y tocá «Cargarlo con ese nombre», o tocá «No lo encuentro: que lo vea administración».',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'A mano',
        pasos: [
          'En Recepción tocá «A mano» y completá el proveedor, el número y la sucursal.',
          'Escribí el nombre o el código del producto y elegilo de la lista. Después poné cuántos llegaron y tocá «Agregar y seguir».',
          'Si no está, aunque la lista muestre otros parecidos, tocá «Cargarlo con ese nombre». Elegí «En unidades» o «En kilos» y contalo. También se puede con la foto o escaneando.',
          'Administración dice qué producto es. Cargarlo acá no lo crea en el catálogo.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Para terminar',
        pasos: [
          'Cuando cargaste todo, tocá «Terminé: ver el repaso». Todavía no se guarda nada.',
          'Mirá la lista. Si falta algo, tocá «Seguir cargando». Si está completa, tocá «Guardar la recepción completa».',
          'Si ese número ya estaba cargado, el sistema avisa quién lo cargó y cuándo. Con «Es la misma: seguir con esa» se juntan sin sumar dos veces la misma cantidad.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Lo que recibís queda en prebodega y no cambia el stock. Pasa a bodega y suma una sola vez, cuando administración registra la factura. Un remito solo no pasa lo recibido a bodega, salvo que administración lo cargue con «Sumar mercadería por remito».',
          'Si llega un producto que no está en el sistema, contalo igual. Administración recibe el aviso cuando carga esa factura.',
          'Lo que se lleva por kilo se carga en kilos: si preguntan «¿Cuántos kilos llegaron?», pesalo. Dos hormas no son dos kilos.',
          'Mientras está en prebodega, en «Lo que ya se recibió» podés tocar «Seguir cargando o corregir» o «Deshacer». Una deshecha se recupera con «Volver a ponerla».',
          'Si tocás «Volver» o se cierra la página, lo que estabas cargando queda en ese aparato. Al volver a entrar, tocá «Seguir cargando».',
          'Si el lector se pasa con el cursor en una cantidad, el código no cae ahí: la cantidad queda como estaba.',
        ],
      },
    ],
  },
  {
    id: 'stock-productos',
    titulo: 'Stock: buscar, filtrar y exportar',
    area: 'Depósito',
    roles: ['deposito', 'administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/stock', '/productos'],
    bajada: 'La lista de todos los productos con su stock, que se filtra por rubro, marca, proveedor, sucursal, estado y más.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Cómo se usa',
        pasos: [
          'Entrá a Productos › Stock. Abre en la pestaña «Productos».',
          'Arriba buscás por nombre, SKU o código, y elegís la sucursal (sin elegir, suma las dos).',
          'Tocá un estado (Sin stock, Bajo mínimo, Se termina, Sin movimiento, Sobra…) o un rubro para filtrar. Se pueden prender varios a la vez; cada uno dice cuántos productos tiene.',
          'En «Más filtros» están marca, proveedor, por peso o por unidad, con o sin código de barras, activos o inactivos, y los rangos de stock, valor y lo vendido en 30 días.',
          'Tocá el encabezado de una columna para ordenar por ella; tocarlo otra vez da vuelta el orden.',
          'Tocá un producto para abrir su ficha de inventario. «Volver al stock» te deja como estabas, con los mismos filtros.',
          'La columna «Proveedor» dice a quién se le compra hoy cada producto. Compras, administración, gerencia y dueños ven al lado «cambiar»: se pasa a otro proveedor en dos toques (ver «Cambiar el proveedor de un producto»).',
          '«Exportar a Excel» baja todo lo filtrado, no solo la página que se ve.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Qué quiere decir cada estado',
        filas: [
          ['Sin stock', 'No queda nada.'],
          ['Negativo', 'Se vendió más de lo que había cargado: hay que contarlo.'],
          ['Bajo mínimo', 'Quedó por debajo del mínimo o del punto de reposición.'],
          ['Se termina', 'Al ritmo de venta, alcanza para 7 días o menos.'],
          ['Sin movimiento', 'Hay stock y no se vendió nada en 30 días: plata parada.'],
          ['Sobra', 'Alcanza para más de 90 días.'],
          ['Normal', 'Entre 7 y 90 días de venta.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Los filtros quedan en la dirección de la página: copiala y mandala, y el otro ve la misma lista.',
          'La venta de 30 días suma lo vendido en el sistema y lo que vino del sistema anterior.',
        ],
      },
    ],
  },
  {
    id: 'deposito-stock',
    titulo: 'Stock, conteos, ajustes y mermas',
    area: 'Depósito',
    roles: ['deposito', 'administrativo', 'gerente', 'dueno'],
    pantallas: ['/stock', '/retiros-socios'],
    bajada: 'Cómo se corrige el stock sin romper el número.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'Al mandar una transferencia le llega un aviso a depósito y gerencia de la sucursal que la recibe. Queda quién la mandó, quién la recibió y cuándo. En Movimientos se ve quién hizo cada movimiento.',
      },
      {
        tipo: 'campos',
        titulo: 'Qué es cada cosa',
        filas: [
          ['Arqueo de stock', 'Contás una parte del local (o todo) con el celular y el sistema muestra las diferencias contra lo que tenía. Es la forma limpia de corregir: ver «Arqueo de stock».'],
          ['Ajuste', 'Corrección puntual de un producto. Pide motivo.'],
          ['Merma', 'Lo que se rompió, venció o se perdió. Pide motivo.'],
          ['Retiro de socio', 'Lo que se lleva un socio. No es venta ni merma: en «Retiros de socios» se elige el socio, la sucursal y los productos; sale del stock y queda a su nombre, al costo del día (y a precio de góndola, de referencia). Solo un dueño lo anula, y el stock vuelve.'],
          ['Transferencia', 'Mercadería que se manda a la otra sucursal. La sucursal que recibe la confirma.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Los ajustes y mermas grandes piden el PIN de un supervisor.',
          'Un ajuste sin motivo escrito es un agujero que nadie va a poder explicar en tres meses.',
          'La pantalla de Stock tiene una vista de negativos: si un producto está en negativo, entró una venta de algo que el sistema creía que no había. Se corrige contando, no ajustando a ojo.',
        ],
      },
    ],
  },

  {
    id: 'deposito-inventario',
    titulo: 'Inventario de producto',
    area: 'Depósito',
    roles: ['dueno', 'gerente', 'administrativo', 'comprador', 'deposito', 'cajero'],
    pantallas: ['/inventario'],
    bajada: 'Buscás un producto y ves cuánto hay, cómo se movió, cuánto se vende y a cuánto se compra.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Cómo se usa',
        pasos: [
          'Entrá a Productos › Inventario de producto. También hay un botón en Stock y otro en la ficha de cada producto.',
          'Escribí parte del nombre, el SKU o pasá el lector de códigos. Con Enter se abre el primero de la lista; cada renglón ya muestra lo que hay en cada sucursal.',
          'Arriba está cuánto hay en total y en cada sucursal, con su estado y para cuántos días alcanza.',
          'Pasá el mouse o tocá cualquier gráfico para ver el detalle de ese día o de ese período. «Ver los números» abre la tabla.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Qué muestra',
        filas: [
          ['Cuánto hubo', 'El stock de cada sucursal en el tiempo. Cada escalón es una compra cargada, una venta hecha en ODB, un ajuste o una sincronización con el sistema viejo.'],
          ['Cuánto se vende', 'Las unidades por día en cada período del sistema viejo. La línea de puntos es el ritmo de hoy, el mismo que usa Mesa de compras.'],
          ['A cuánto se compra y a cuánto se vende', 'El costo y el precio de la lista Minorista en el tiempo; entre los dos, lo que se le gana. La caja no ve esta parte.'],
          ['Qué pasó con el stock', 'Cada movimiento con su fecha, quién lo hizo y cuánto quedó. Se puede ver una sola sucursal.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Mientras Saint Thomas venda con el sistema viejo, sus ventas no aparecen una por una: el stock baja de golpe en cada sincronización.',
          'Es una pantalla para mirar. Para corregir el stock se usa Stock (ajuste, merma, transferencia) o el Arqueo.',
        ],
      },
    ],
  },

  {
    id: 'deposito-arqueo',
    titulo: 'Arqueo de stock',
    area: 'Depósito',
    roles: ['cajero', 'deposito', 'administrativo', 'gerente', 'dueno'],
    pantallas: ['/arqueo'],
    bajada: 'El equipo cuenta con el celular; gerencia revisa y aplica.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Gerencia arma el arqueo en «Arqueo de stock» → «Nuevo arqueo»: qué se cuenta (un rubro, un proveedor o todo el local), conteo ciego y desde qué diferencia se vuelve a contar.',
          'Cada persona entra desde el celular a «Arqueo de stock» → «Contar» y elige en qué lugar está (Góndola 3, Depósito, Heladera). El lugar queda fijo hasta cambiarlo.',
          'Escanea con el lector de mano (no hace falta tocar nada: el código entra solo) o con «Cámara» en el celular, y escribe la cantidad. Con «+ 1 caja» suma una caja entera.',
          'Si el mismo producto está en dos lugares, se cuenta en cada uno: el sistema los suma. Con «Escaneo rápido», cada lectura suma 1.',
          'Un producto que el sistema no reconoce se anota con «Tengo un producto que el sistema no reconoce».',
          'Si te equivocaste, en «Mis lecturas» tocás «Anular». No se borra: queda quién la anuló.',
          'Gerencia ve el avance en vivo. Al terminar, «Cerrar conteo y revisar»: lo que da una diferencia grande va a la pestaña «Recontar» del celular de todos.',
          'Con los reconteos hechos, gerencia elige qué hacer con lo que no se contó (dejarlo o ponerlo en cero) y toca «Aplicar el arqueo». Queda el informe para imprimir.',
          'Para la segunda pasada, la pestaña «Faltan» del celular muestra por rubro lo que el sistema dice que hay y nadie contó (sin cantidades). Si está, «Contar»; si no hay ninguno, «No hay» (queda contado en cero). Ahí se cuentan también los productos sin código de barras.',
          'Plan del mes («Arqueo de stock» → «Plan del mes»): es la planilla de la pared. Cada rubro por semana, con quién lo contó y qué día («Ale 21/10»), que se completa solo con lo que se cuenta en el celular. Ana y Romina asignan cada celda o tocan «Repartir el mes» para repartir los rubros pendientes entre el equipo.',
          'Cada uno pone su nombre en el celular la primera vez («¿Quién cuenta?»). En la pantalla de arqueos le aparece «esta semana te toca contar» con sus rubros: un toque y empieza.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'El que cuenta nunca ve cuánto dice el sistema (conteo ciego): cuenta lo que hay de verdad.',
          'Las responsables del arqueo son Ana y Romina: arman, reparten el plan, revisan y aplican (sin PIN).',
          'En el plan, en rojo los rubros que hace más de 30 días que nadie cuenta.',
          'Sin señal no se pierde nada: las lecturas quedan guardadas en el celular y se mandan solas cuando vuelve la conexión.',
          'Se puede seguir vendiendo mientras se cuenta: cada producto se compara con el stock del momento en que se contó.',
          'La cámara lee códigos en celulares Android con Chrome. En iPhone se usa el lector de mano o se busca por nombre.',
          'Mientras Saint Thomas siga sincronizando el stock desde el sistema viejo, una carga nueva de stock pisa lo que ajustó el arqueo.',
        ],
      },
    ],
  },

  // --------------------------------------------------------- administración
  {
    id: 'admin-factura',
    titulo: 'Cargar una factura de proveedor',
    area: 'Administración',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/compras', '/facturas-compra'],
    bajada: 'Lo que define la deuda con el proveedor y los costos reales.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Entrá a Facturas de compra y cargá la factura: proveedor, número, fecha y los renglones.',
          'Adjuntá el archivo o la foto de la factura. Después nadie tiene que ir a buscar el papel.',
          'Si venís con varias: en Compras → Entrada por foto elegí hasta 5 fotos de una vez. Se leen todas juntas, en segundo plano, y van apareciendo en la bandeja de lectura de Compras. Mientras tanto seguí con otra cosa; abrí cada una cuando diga "lista".',
          'En cada renglón, la primera línea es el papel tal cual (cantidad × precio = importe) para cotejar con la factura. En la columna Costo hay dos números en la misma línea: a la izquierda el precio unitario del papel (sin IVA, se puede corregir) y a la derecha, con la flecha, el costo final c/IVA: el mismo precio más el IVA, las percepciones y los impuestos internos de la factura repartidos entre los renglones. Ese costo final es el que queda en stock y del que sale el margen y el precio de venta. Al lado, × cantidad = el total del renglón a ese costo final.',
          'Al lado del producto dice el costo que tenía antes y cuánto cambió ("costo antes $ 1.700 · +9%"). Debajo del precio de venta, el precio que tenía antes ("antes $ 2.700").',
          'El precio de venta se puede poner de dos maneras: con el % de remarcación, o escribiendo el precio directo en la columna P. venta; el % se calcula solo. El precio se redondea a la centena, como en góndola. Si el precio no cubre el costo, avisa y no lo toma.',
          'Revisá el desglose: neto, IVA, percepciones e impuestos internos van separados. De ahí sale el Libro IVA.',
          'El vencimiento se carga en "Días" (lo que dice casi toda factura: 30, 60…) o en "Fecha", con el botoncito al lado del rótulo. En días se cuenta desde la fecha de emisión y abajo muestra en qué fecha vence; si cambiás la emisión, el vencimiento se corre solo. Si una fecha da antes de la emisión, avisa: casi siempre es el año mal tipeado.',
          'Fecha y forma de pago (opcionales): al lado de "Pagada (contado)" en la carga por foto, o debajo de "Ya está pagada" en la carga a mano, poné cuándo se paga o se pagó y cómo (transferencia, efectivo, cheque, Mercado Pago u otro). Si la tildás como pagada, la fecha arranca en hoy y no puede ser posterior.',
          'Guardá. La factura queda como deuda pendiente de pago, o pagada si la tildaste, con la fecha y la forma anotadas.',
          'Esos dos datos pasan ya puestos a Facturas de compra: la lista dice debajo del estado "Se paga el 15/12/26 · Transferencia" o "Pagada el 03/12/26 · Efectivo", y al registrar el pago la forma ya está elegida y el día es el anotado (si todavía no llegó, el de hoy). La orden de pago de Compras también los trae. Todo se puede cambiar.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Una factura ya cargada no se edita de prepo: se pide el cambio con el motivo, y lo aprueba un dueño. Queda el antes y el después.',
          'Si un renglón no matchea con ningún producto, se puede dar de alta el producto ahí mismo. No lo dejes sin vincular: ese costo no llega al precio de venta.',
          'Lo anotado a mano sobre la factura (tildes, rayas, tachaduras, fechas, firmas, renglones pintados con resaltador) no cambia la carga: todo entra según lo impreso y el sistema no pregunta por esas marcas. Las anotaciones se ven arriba de la factura, en "Anotado a mano en el papel". Si alguna hay que tomarla —algo que volvió, algo que llegó de menos— decíselo a la IA ("lo pintado se devolvió", "del renglón 3 llegaron 2 bultos") o tocá "Tomá lo que está anotado a mano en el papel". Un remito o una planilla que el proveedor completa a mano se lee normal: eso es el comprobante.',
          'La foto: sacala con la cámara desde el panel, o mandala por WhatsApp como DOCUMENTO. Una foto que pasó por WhatsApp como imagen llega chica (1.280 píxeles): a la lectura le cuesta el doble, tarda más y es donde se equivoca. El panel avisa cuando la foto es chica.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Tres cosas que hay que mirar en cada renglón',
        filas: [
          ['Viene por bulto', 'Si el renglón dice "X 24B", "PACK X 6", "200GX14" o similar, el sistema pregunta si la cantidad del papel son cajas o unidades, y muestra la cuenta de cada salida: "Ya vienen en unidades" (entra como dice el papel: 2 bultos de 14 = 28 unidades), "Multiplicar ×24" (84 cajas = 2.016 botellas, si el producto es la botella suelta) o "Dejar en cajas" (si vinculaste el cajón entero). Cuando la factura y el costo del producto lo prueban sin contradecirse, el sistema ya lo deja resuelto y explica por qué; con "cambiar" se vuelve a la pregunta. Si quedó "ya en unidades" y el producto vinculado es la caja, aparece "Armar cajas".'],
          ['Bonificado', 'Lo que viene sin cargo es más cantidad del mismo producto por la misma plata. Si el proveedor lo imprime aparte —un renglón a precio de lista y abajo un «Descuento» que lo anula, como Distri-Sur, o un renglón con 100 % de bonificación, como las bodegas— y hay otro renglón del mismo artículo al mismo precio, al abrir la factura se juntan solos: el renglón pago se queda con todas las unidades y con lo que se pagó, y dice «60 pagas + 12 sin cargo». Así 60 Ferrero T12 más 12 de regalo son 72 bombones, 6 cajas de 12 a lo pagado ÷ 6. El botón «Separar» los deja como vinieron en el papel. Lo sin cargo que no tiene renglón pago queda marcado «sin cargo» y entra a costo cero.'],
          ['El costo no coincide', 'Abajo está la cuenta escrita: de cuánto se leyó a cuánto quedó, y con qué impuestos. Si aparece un aviso amarillo, los renglones no suman el neto del pie y hay que revisarlo ANTES de registrar.'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cuando la IA no reconoce los renglones: cargala a mano',
        pasos: [
          'En Compras → Entrada por foto, abajo, tocá "Cargar a mano". Si querés que quede el original, tocá "con la foto o el PDF guardado": el archivo se guarda pero la IA no lo lee.',
          'Si la factura ya está abierta y lo que no sirve son los renglones, tocá arriba "¿No reconoce los renglones? Cargarlos a mano". Se quedan el proveedor, el número, los impuestos y el original; los renglones de la IA quedan afuera y los escribís vos. Si la IA no pudo leer el comprobante, en el aviso del error está el mismo botón.',
          'Arriba escribí el tipo de comprobante (factura A, B, C o remito), el número y la fecha. Elegí el proveedor y la sucursal.',
          'En "Impuestos de la factura" escribí lo que dice el pie: el neto, el IVA, las percepciones y el total. La cuenta te dice si cierra.',
          'Agregá un renglón por cada renglón del papel: buscá el producto (por nombre, código o con la pistola), poné las unidades y el precio de cada unidad como dice el papel (en la factura A, sin IVA). Después de cada renglón el cursor vuelve al buscador para el siguiente.',
          'Si un renglón viene en bultos o con bonificación, se ajusta en el renglón, como en una factura leída.',
          'Registrá como siempre: entra al stock, se recalcula el costo y el precio de venta, y la factura queda con su desglose de impuestos. Lo que escribiste a mano no le enseña a la memoria del proveedor cómo viene el papel.',
          'Si te vas a mitad de camino, la carga queda en la bandeja de lectura como "A mano · …" con todo lo que escribiste.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'El sistema se acuerda de cómo entra cada producto',
        pasos: [
          'Cuando registrás una factura, queda guardado cómo vino y cómo entró cada artículo de ese proveedor: si la cantidad eran cajas o unidades, cuántas trae cada caja, si se arma en paquetes, si va por kilo.',
          'La próxima factura de ese proveedor se acomoda sola al abrirla: los artículos que ya vinieron entran como la última vez. No hay que explicarlo de nuevo.',
          'Lo que acomodó aparece en la pestaña "Cambios" a nombre de "Memoria", con la factura de la que lo tomó. Cada cambio se puede deshacer.',
          'Solo lo hace si la cuenta del renglón sigue dando el importe impreso. Si no da, deja el renglón como se leyó y avisa cuál es para que lo mires.',
          'Si esta vez el artículo entra distinto, corregilo como siempre: al registrar, la memoria se queda con lo último.',
          'En Administración › Mantenimiento se ve, semana por semana, cuántas facturas entraron sin que nadie las toque.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Las cajas entran como cajas, en cualquier proveedor',
        pasos: [
          'Cuando el renglón dice "x 6", "CAJA X 4" o "6X750" y el precio es el de la caja, el sistema lo prueba con la cuenta: el precio dividido lo que trae la caja da el costo del producto (o la columna de bultos del papel es la cantidad). Con esa prueba lo carga solo como cajas que se abren: "2 bultos de 4 a precio de bulto", y entran las 8 unidades a precio de unidad.',
          'Vale para cualquier proveedor, aunque sea su primera factura o todavía no se sepa quién factura. No hace falta explicárselo a la IA.',
          'En "Cambios" aparece a nombre de "Memoria" con la cuenta que lo prueba ("Son cajas de 4 y se abren: …"). Si alguno va distinto, deshacelo ahí.',
          'La palabra "caja" sola no alcanza: hay "cajas" que son el paquete que se vende entero (las hamburguesas "caja x 4"). Sin la prueba del costo, el renglón queda con la pregunta de siempre o lo decide la memoria del proveedor.',
          'Si el renglón no dice cuántas trae cada caja (un vino que dice solo "Malbec" con el precio de la caja), decíselo a la IA: "son cajas de 6".',
          'Si el renglón nombra un envase adentro de otro ("CAJA X 2 EST X 3 BO": una caja de 2 estuches de 3 botellas), el sistema cuenta las unidades de más adentro —6 por caja— cuando el costo del producto vinculado lo prueba, y lo carga solo como cajas que se abren, con la cuenta a la vista en "Cambios". Si no lo puede probar (el producto no tiene costo, o la casa vende el estuche), queda con la pregunta de siempre: ahí la costumbre del proveedor no decide sola.',
          'Tampoco decide sola la costumbre del proveedor cuando el precio del renglón no se parece al costo del producto ni contando la cantidad como unidades ni abriéndola: suele ser que el "x N" o el producto quedaron mal leídos. Lo resuelve una persona, como cualquier renglón con la pregunta.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'También se acuerda de cómo factura cada proveedor',
        pasos: [
          'Un artículo que viene por primera vez no tiene memoria propia, pero el proveedor sí: si sus renglones que dicen "x 9", "X 24" o "CAJA X 12" entraron siempre igual (la cantidad ya son los paquetes, o son bultos que se abren), el artículo nuevo entra de la misma manera, sin preguntar.',
          'En "Cambios" aparece a nombre de "Memoria" con el motivo "Como entran los artículos de ese proveedor que dicen «x N»" y cuántos artículos lo respaldan. Se deshace como cualquier otro cambio.',
          'Hace falta que el proveedor lo haya mostrado en al menos dos artículos distintos y siempre igual. Si un proveedor trae de las dos maneras, o el costo del producto dice otra cosa, el renglón queda con la pregunta de siempre.',
          'Si el comprobante no trae CUIT ni nombre (remitos de pan, huevos, hielo), el sistema reconoce al proveedor por sus artículos cuando ya vinieron antes. Lo avisa debajo del proveedor: si es otro, cambialo ahí.',
          'Si no lo reconoce, se lo podés escribir a la IA: "el proveedor es Bimbo". Lo elige en el momento y corren solas su memoria y sus reglas, sin tocar lo que ya corregiste.',
          'Lo que le expliques a la IA antes de elegir el proveedor no se pierde: queda anotado y se guarda para ese proveedor cuando lo elegís y registrás la factura.',
          'Antes de registrar, el sistema pregunta "¿es el mismo producto?" cuando lo que dice el papel no nombra la marca del producto vinculado. Entiende las abreviaturas del proveedor ("MAY" es mayonesa, "LS" es La Serenísima, "CTC" es Citric), el singular y el plural, y una letra mal leída: esos no los pregunta. Deja de preguntarlo por un artículo cuando ya lo registraste igual, con ese proveedor y ese producto, en dos facturas. Si cambiás el producto vinculado, vuelve a preguntar. El costo y el precio de venta muy lejos de los de hoy se siguen avisando siempre.',
          'Cada aviso de "Antes de registrar" apaga el botón hasta que tocás "Está bien" en ese aviso o corregís el renglón. Al lado del botón dice siempre qué falta ("Para registrar: …"), y el chat de la factura ve esa misma lista: si le preguntás por qué no te deja registrar, te contesta con ella.',
          '"Entra partido" (0,75 caja) se mira por producto, no por renglón: si el mismo producto viene en dos renglones —el bonificado y el pago— se suman, porque así entran al stock. 6 unidades de regalo más 42 pagas de una caja de 8 son 6 cajas enteras y no se avisa nada.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Llegó menos, vino en mal estado o hay muchos renglones del mismo producto',
        pasos: [
          'Si de un renglón entró una parte, decíselo a la IA como te salga: "del rack entraron 3,475 kg", "vinieron 28", "faltaron 8". En lo que va por peso se cuenta en kilos; en lo demás, en unidades.',
          'La factura queda como el papel y se registra entera. Al stock entra solo lo que llegó, el renglón muestra "entran 3,475 de 4,52 kg · faltan 1,045 · espera nota de crédito", y el pago queda frenado hasta que cargues la nota de crédito del proveedor.',
          'Si el proveedor factura un renglón por aroma, sabor o color y en el sistema es un solo producto, pedile a la IA que los junte: "los Saphirus en un solo renglón por tipo". El renglón que queda suma las unidades y el importe de los demás, y los otros dejan de verse. La plata de la factura no cambia.',
          'El renglón que junta a otros lo dice ("junta 15 renglones del papel") y tiene el botón "Separar". También podés pedírselo a la IA ("no agrupes nada") o deshacerlo en "Cambios".',
          'Antes de contestarte, la IA prueba el cambio en la factura. Si la pantalla no lo puede tomar, o deja algún renglón trabando el registro, lo ve, prueba de otra forma y recién ahí te contesta. Si no hay forma, te dice qué no se pudo y por qué: no da por hecho lo que no quedó.',
          'La carne y los fiambres con columna de kilos ya entran por peso sin que lo escribas.',
          'Cuando la factura cuenta cajas y el precio impreso es el de la caja (vinos, bebidas), el renglón lo muestra como dice el papel: las cajas en "Bultos", lo que trae cada una en "U×B" y "Precio bulto". Al stock entran las unidades de adentro, cada una al precio de la caja dividido.',
          'Si un renglón quedó con las cajas en "Sueltas", debajo de los números elegí "El precio impreso es de: cada bulto de 6". O decíselo a la IA como te salga: "son bultos", "el precio es por caja". La plata del renglón no cambia.',
          'En cada renglón, "Dice el papel" es el texto de la factura y "Entra al stock como" es el producto del sistema: ese es el nombre que se usa. Si el nombre del catálogo quedó viejo, se cambia en la ficha del producto.',
          'Al final de la lista, antes de registrar, está el "Resumen de la entrada": cada producto con su nombre en el sistema, cuántas unidades entran (ya abiertas las cajas), de qué renglones del papel salen y el costo. Abajo, lo que no entra y por qué. Es exactamente lo que se registra.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Descuentos y bonificaciones de la factura',
        pasos: [
          'Un renglón de descuento ("Desc. 15%", "Bonif.", "15% DTO SWIFT") no es mercadería: baja el costo del producto que nombra, del de arriba si es un regalo, o de su grupo. Lo dice en el sello: "aplicada", "repartida en N" o "sin destino".',
          '"Sin destino" quiere decir que no se sabe a qué producto corresponde: mientras tanto baja el costo de todos los renglones, en proporción.',
          'Si el descuento no tiene que bajar ningún costo (queda a favor de la casa), tocá "No aplicar — dejar a precio de lista". Los productos entran con su costo de lista y la cuenta de la factura resta la bonificación una sola vez: cierra con el total del papel sin aceptar ninguna diferencia. También se lo podés pedir a la IA ("las bonificaciones no van a ningún producto"). Se vuelve atrás con "Aplicar de nuevo".',
          'Los renglones del papel con cantidad 0 y sin importe (el "Promocion 0145993" que Nini imprime debajo de cada oferta) no se cargan: no entregan ni cobran nada. Un cartel celeste dice cuáles quedaron afuera.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Compra eventual: comprar una vez, sin cambiar costo ni precio',
        pasos: [
          'Cuando es la primera factura de un proveedor, debajo de "Pagada (contado)" aparece el recuadro "Compra eventual".',
          'Tildalo cuando es una compra de una sola vez: por ejemplo, faltó Coca-Cola, se salió a buscar y se pagó más cara que siempre.',
          'La mercadería entra al stock y la factura queda para pagar (y en el libro IVA) por lo que se pagó de verdad.',
          'Lo que NO hace: no cambia el costo ni el precio de venta de esos productos, y ese proveedor no queda como el de ellos (no aparece al armar pedidos).',
          'En la factura queda un recuadro "Compra eventual" que lo explica. Si ese proveedor vuelve a aparecer y pasa a ser de los de siempre, cargá la factura sin tildar.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Corregir una factura ya registrada desde la carga (con el papel a la vista)',
        pasos: [
          'Si después de registrar te das cuenta de un error (cajas de 4 que eran de 6, un precio, un producto), abrí de nuevo la factura leída desde la bandeja de lectura.',
          'Arriba aparece "Esta factura ya está registrada" con quién y cuándo la cargó. Corregí ahí lo que haga falta, igual que al cargarla: bultos, U×B, sueltas, precio, el producto.',
          'Abajo el botón dice "Corregir la factura registrada". Antes de aplicar te muestra qué cambia, renglón por renglón (por ejemplo «18 → 12 · $13.425 → $20.138»).',
          'Al confirmar, el stock, el costo y el precio de venta se acomodan solos, y la factura queda con lo nuevo (también el total, el IVA o las percepciones si los cambiaste).',
          'Gerencia y dueños corrigen directo; el resto lo pide y lo aprueba un dueño desde la campanita.',
          'Sirve para las facturas cargadas como "entrada + factura". Si la mercadería entró con una orden de compra o con el remito de la pistola, se corrige desde Facturas de compra → "Corregir renglones".',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Corregir los renglones de una factura ya cargada',
        pasos: [
          'Abrí la factura en Facturas de compra. En "Lo que entró con esta factura" están los productos, la cantidad que entró y el costo por unidad.',
          'Tocá "Corregir renglones" (gerencia y dueños; el resto ve "Pedir corrección de renglones" y lo aprueba un dueño).',
          'En cada renglón podés cambiar la cantidad o el costo, "Cambiar producto" si se vinculó con otro, o "Sacar". Con "+ Agregar un renglón que faltó" sumás uno.',
          'Escribí el motivo y guardá. El stock, el costo y el precio de venta se acomodan solos; lo que sacás o cambiás de producto vuelve a como estaba antes de la factura.',
          'El total de la factura no cambia: es el del papel. Si el total se leyó mal, se corrige arriba, en el desglose.',
          'Si algo ya se vendió y no alcanza el stock para sacarlo, el sistema saca lo que hay (queda en cero) y te dice cuánto faltó.',
          'Cada renglón dice además a quién se le compra hoy ese producto. Si dice «Se le compra a X» en ámbar, es de otro proveedor: con «cambiar» se lo pasás al de esta factura (aparece primero en la lista). La factura no cambia.',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Anular una factura: qué vuelve atrás',
        puntos: [
          'Abajo de todo en la factura: "Anular factura" (gerencia y dueños) o "Anular factura (la aprueba un dueño)". El motivo es obligatorio. No se borra: queda anulada, con quién y por qué.',
          'Sale del stock lo que entró con esa factura. Si ya se vendió parte, se saca lo que hay (queda en cero) y se dice cuánto faltó.',
          'El costo y el precio de venta que puso esa factura vuelven a los de antes. Si después otra compra o alguien los cambió, esos no se tocan y se avisa.',
          'Sale de cuentas a pagar, de la deuda con el proveedor y del libro IVA.',
          'Si la factura tiene un pago cargado, primero hay que anular el pago. Si está en una orden de pago, primero hay que sacarla de la orden. La que se tildó como pagada al cargarla no tiene un pago cargado (en "Pagos registrados" dice "Pago anotado en la factura"): se anula directo.',
          'Si la mercadería entró con el remito de la pistola, el stock no se toca (lo contó el depósito) y el remito vuelve a esperar la factura correcta.',
        ],
      },
    ],
  },
  {
    id: 'compras-por-remito',
    titulo: 'Sumar mercadería por remito (sin factura) y decir cómo se pagó',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/compras'],
    bajada: 'Llegó mercadería con su remito y sin factura: suma al stock en el momento y queda anotado cómo se pagó.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'En Compras tocá «Sumar mercadería por remito».',
          'Elegí el proveedor. Si no hay, elegí «Sin proveedor»: queda en «Proveedores varios».',
          'Elegí la sucursal donde entra. El número del remito y la foto son opcionales: la foto se guarda con el remito y la IA no la lee.',
          'Buscá cada producto y escribí la cantidad y el costo de cada uno, como dice el remito. Con proveedor, también la remarcación, como en una factura.',
          'Si el producto vence, tocá 15, 30, 45, 60 o 90 (días desde hoy) o elegí la fecha en el calendario; abajo dice en cuántos días vence. Tocar de nuevo el mismo número lo saca. Con la fecha nace el lote para la vigilancia de vencimientos. Lo mismo al recibir una orden de compra.',
          'Abajo, en «¿Cómo se pagó?», elegí una de las cuatro formas. El monto arranca en el total de los renglones; si pagaron otra cosa, cambialo y se ve la diferencia.',
          'Si es producción propia (el proveedor «Produccion Propia ODB», o picadas y sándwiches de miga), el costo es opcional y no se pregunta cómo se pagó: con el producto y la cantidad alcanza.',
          'Tocá «Sumar al stock». La pantalla dice cuánto sumó y cómo quedó el pago.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Las cuatro formas de pago',
        filas: [
          ['Todavía no', 'Queda a pagar. Aparece en Compras › Órdenes de pago, en «Remitos sin factura que quedaron a pagar», con su botón «Pagar». También suma en «Deuda proveedores».'],
          ['Efectivo de una caja abierta', 'Elegís la caja (dice cuánto efectivo hay): sale como retiro de esa caja, con el remito, el proveedor y los productos, y entra en su arqueo. Si no alcanza el efectivo, no deja: la caja nunca queda en negativo. La Caja Administración la usan solo quienes tienen su llave. Otra caja la usa quien la abrió, un gerente o un dueño.'],
          ['Lo pagó el dueño', 'Se anota la salida en la caja del dueño. Solo para quien lleva esa caja.'],
          ['Transferencia u otro medio', 'Transferencia, Mercado Pago, cheque u otro (con qué, escrito). Queda anotado y no toca ninguna caja.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Es la excepción a la regla de la factura: con «Sumar mercadería por remito» la mercadería pasa a bodega en el momento, sin esperar la factura.',
          'Stock y pago van juntos: si el pago no se puede anotar (la caja se cerró, falta la llave), no suma nada. Se corrige y se vuelve a tocar «Sumar al stock».',
          'Queda como «por remito, sin factura» y se ve en Facturas de compra › Conciliaciones › «Sin factura». Si un día llega la factura, al cargarla se cruza con este remito y no vuelve a sumar. Si el remito ya estaba pagado, ese pago queda en la factura.',
          'Si en la puerta ya se recibió esa entrega del mismo proveedor, aparece arriba de los productos: tildala y se cierra con este remito. «Pasar estos productos a los renglones» copia lo que se contó.',
          'Si el mismo número de remito de ese proveedor ya se cargó, avisa antes de sumar. Si es otro remito con el mismo número, tocá «Es otro remito: cargarlo igual».',
          '«Sin proveedor» es una compra suelta: no cambia el costo ni el precio de venta del catálogo.',
        ],
      },
    ],
  },
  {
    id: 'compras-analista',
    titulo: 'Costear una compra con el analista',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/analista'],
    bajada: 'Sacar el costo real de una oferta mientras estás con el proveedor, y ver qué pasa con el precio de venta.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'Es un chat. Le contás la oferta como te la dijo el proveedor, con tus palabras: podés escribir, dictar, sacarle una foto a la lista, mandar el PDF o adjuntar la planilla de Excel. Él saca el costo real por unidad (descuentos en cascada, bonificación, flete, impuestos internos y lo que cuesta el plazo de pago) y después te muestra cómo queda el precio de venta contra el vigente.',
      },
      {
        tipo: 'ojo',
        puntos: [
          'Las cuentas las hace el sistema, no la IA: el analista tiene prohibido hacer una multiplicación de cabeza. Cada número que te muestra sale de la calculadora del sistema.',
          'Las percepciones NO son costo (son pago a cuenta). Los impuestos internos SÍ. Si no aclarás, te lo pregunta una vez.',
          'El IVA no es costo: siempre se trabaja sobre el neto. Si le pasás un precio con IVA, avisale.',
          'Cuando los números cierran y le decís que avance, arma la propuesta. Eso NO cambia ningún precio: queda esperando la firma del dueño en Aprobaciones.',
        ],
      },
      {
        tipo: 'texto',
        texto:
          'Con una planilla larga trabaja de a 25 renglones por vez. Si le pedís 100, los hace en tandas y te los muestra juntos. Si te dice que fue demasiado de una, pedile "los primeros 25" o pasale los SKU que más te interesan: no repitas la lista entera.',
      },
    ],
  },
  {
    id: 'admin-remarcacion',
    titulo: 'Costos, remarcación y precio de venta',
    area: 'Administración',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/mesa-compras', '/productos'],
    bajada: 'Cómo se convierte el costo de la factura en el precio de la góndola.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'La primera vez que entra un producto de un proveedor se elige el porcentaje de remarcación. A partir de ahí el sistema lo recuerda: la próxima vez que ese producto entre por ese proveedor, propone el mismo porcentaje, con opción de cambiarlo.',
      },
      {
        tipo: 'campos',
        filas: [
          ['Remarcación habitual', 'La que el sistema recuerda y aplica sola.'],
          ['Remarcación ocasional', 'Para una compra puntual (el proveedor sacó un precio excepcional). Afecta solo esa entrada; la próxima vuelve la habitual.'],
          ['Fijar la remarcación', 'Marcala como fija cuando querés que ese porcentaje pase a ser el nuevo habitual.'],
          ['Percepciones', 'Las percepciones de IVA e IIBB entran al costo. Son pago a cuenta de impuestos propios, así que en los libros no serían costo, pero solo dejan de serlo si después se usan contra ese impuesto: acumuladas sin consumir son plata que salió y no vuelve. Se pueden sacar en una factura puntual con el tilde "Percepciones al costo".'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Los precios se redondean a la centena: de 50 para arriba sube, de 50 para abajo baja. Los de menos de cien pesos quedan como están.',
          'El precio que ve el cliente sale de la lista. Si un precio quedó mal, se corrige en el sistema, no con una etiqueta escrita a mano.',
        ],
      },
    ],
  },
  {
    id: 'admin-productos',
    titulo: 'Dar de alta un producto',
    area: 'Administración',
    roles: ['administrativo', 'comprador', 'cajero', 'deposito', 'gerente', 'dueno'],
    pantallas: ['/productos', '/productos/nuevo'],
    bajada: 'Cargar a mano un producto que todavía no está en el catálogo.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'En el menú: Productos › Nuevo producto. También está en Productos, con el botón «+ Nuevo producto», arriba de todo.',
          'Empezá por el código de barras: si ya es de otro producto, el sistema te avisa en el momento. Cargar el mismo artículo dos veces rompe el stock y los pedidos, y arreglarlo después es a mano.',
          'Nombre, rubro y marca. Si el nombre se parece a uno que ya existe, aparece el aviso.',
          'Medida, unidades por pack, graduación e IVA: el pack es importante, porque de ahí sale que "una de agua" no cotice como el bulto.',
          'Alias de búsqueda: cómo lo pide el cliente. Lo usan el buscador y el bot.',
          'Proveedores que lo traen, con el código de cada uno: eso hace que la próxima factura lo reconozca sola.',
          'Precios y foto. Guardá, o "Guardar y cargar otro" si venís con varios.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Si sos de caja o de depósito',
        pasos: [
          'En el menú: Productos › Nuevo producto. Cargás qué producto es: código de barras, nombre, rubro, marca, medida y unidades por bulto, y si lleva alcohol, va por peso o tiene vencimiento.',
          'El rubro se elige de la lista. Si el nombre se parece a otro, mirá los que aparecen. Si no es ninguno, tocá «Ninguno es este, sigo»: sin eso no se puede guardar.',
          'Tocá «Guardar producto». La pantalla queda lista para cargar otro.',
          'A administración le llega el aviso «Producto nuevo para completar», con el enlace para ponerle el precio y el costo. Hasta que tenga precio, la caja no lo vende y no se puede poner en un pedido cargado desde una charla.',
          'No cargás precio, costo, stock ni foto. El stock entra con la factura.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Fotos por código de barras',
        pasos: [
          'Debajo de la lista de Productos, administración, compras, gerencia y los dueños tienen la tarjeta "Fotos por código de barras": muestra cuántos productos activos con código todavía no tienen foto.',
          '"Traer fotos faltantes" consulta el catálogo externo (EZ Catalog) producto por producto y guarda la foto en el mismo lugar que las subidas a mano: la web, la app y el panel la muestran al instante. Podés parar y seguir después; no vuelve a pedir un código que ya dio foto.',
          'Para uno solo, escribí el SKU y tocá "Buscar su foto por código". Si el producto no tiene código de barras cargado, primero vinculalo desde la caja o la ficha.',
          'Calidad de las fotos: el catálogo externo no tiene foto propia de todo, así que sale a buscarla. Casi la mitad salen de una base colaborativa donde la gente fotografía el producto con el celular, y llegan con la mano de la persona, la mesa de madera o la heladera de fondo. El botón "Revisar calidad" hace que la IA mire cada foto y saque las que no sirven: ese producto vuelve a quedar sin foto, que se ve mejor que una foto casera. Solo mira la calidad de la imagen, nunca qué producto es.',
          'Fotos para revisar: el catálogo a veces devuelve la ficha de otro producto con nuestro código (a un vino le devolvió una pintura, a una sal una creatina). Cuando el nombre no coincide, la foto NO se guarda sola: queda en la tarjeta. Tocá "Ver y revisar" para abrir la lista con las imágenes: "Es este" la guarda, "No es" la descarta y no se vuelve a pedir. También caen acá las fichas escritas en otro idioma (un champagne que figura como "Champagner"): esas son buenas, aceptalas.',
          'La clave de EZ Catalog ya está cargada (plan Básico: hasta 60 consultas por minuto). Si la tarjeta dice que fue rechazada o que se acabó el cupo, avisale a Leandro: la clave se cambia en la configuración del sistema, no desde el panel.',
        ],
      },
    ],
  },
  {
    id: 'admin-etiquetas',
    titulo: 'Verificador de precios y etiquetas',
    area: 'Administración',
    roles: ['cajero', 'deposito', 'op_salon', 'fiambreria', 'administrativo', 'comprador', 'repartidor', 'gerente', 'dueno'],
    pantallas: ['/precios'],
    bajada: 'Consultar un precio e imprimir la etiqueta. Lo puede hacer cualquiera, con cualquier rol.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Abrí Precios: en el menú, Productos › Precios. Quien está en Salón lo tiene arriba, en la barra negra.',
          'Pasá el código: aparece el precio en grande.',
          'Abajo del precio aparece la etiqueta tal cual va a salir impresa: nombre, precio, la promo si tiene, código de barras, el logo de ODB y la fecha de hoy.',
          'Si hace falta etiqueta, elegí cuántas copias con − y + y tocá «Imprimir etiqueta».',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Desde la compu',
        pasos: [
          'La etiqueta sale por la impresora instalada en la compu (la Zebra conectada por cable USB, por ejemplo). Arriba dice «Imprime por la impresora de esta compu».',
          'Al tocar «Imprimir etiqueta» se abre la impresión de la compu: elegí la Zebra y tocá Imprimir. Sale una etiqueta por cada copia.',
          'En «Etiqueta» elegí la misma medida del rollo que tiene cargada la impresora en la compu.',
          'Si en esa compu preferís una impresora por Bluetooth, tocá «usar una por Bluetooth».',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Desde un iPhone',
        pasos: [
          'Se consulta el precio igual, pero la etiqueta no se imprime: Apple no deja que el sistema use el Bluetooth. Imprimila desde la compu o desde un celular Android.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'La impresora de etiquetas (Zebra) en un celular Android o equipo de mano, la primera vez en cada equipo',
        pasos: [
          'Prendé la Zebra y cargale el rollo de etiquetas.',
          'En el equipo de mano, entrá a Ajustes › Bluetooth y emparejala. Figura con su número de serie, que empieza con XXQL, o con el nombre que le pusieron (en ODB, «ImpresoraPrecios»).',
          'Abrí el panel en Google Chrome (no en el navegador de Samsung): es el que se conecta con la Zebra. Si Precios dice «Para la Zebra hace falta Google Chrome», el panel está abierto en otro navegador o Chrome está viejo: actualizalo desde Play Store.',
          'En Precios tocá «conectar impresora». Elegí la Zebra de la lista y tocá «Conectar». Si se conectó, arriba dice «Impresora: Zebra QLn320».',
          'En Ajustes › Bluetooth del celular la Zebra queda como «Vinculado» y no llega a decir «Conectado»: está bien así, la conexión se hace desde Precios.',
          'La Zebra atiende a un equipo por vez. Precios la suelta sola a los 15 segundos de no usarla, así otro celular la puede usar. Si no conecta y en el menú Bluetooth de la Zebra dice «Connected: yes», la tiene tomada otro equipo: cerrá Precios en los demás, apagá y prendé la Zebra, y probá de nuevo.',
          'En «Etiqueta» elegí la medida del rollo y tocá «imprimir prueba». Tiene que salir «Prueba ODB» con un marco justo al borde de la etiqueta. Si sale corrido o cortado, la medida elegida no es la del rollo.',
          'Abajo de «imprimir prueba» aparece lo que contestó la Zebra: si tiene papel, si la tapa está cerrada y en qué idioma está. Si dice que la tapa está abierta o que no tiene papel, arreglá eso y volvé a probar.',
          'Si no sale nada, probá la Zebra sola: apagala, mantené apretado el botón de avance de papel, apretá y soltá el de prender, y soltá el de avance cuando empiece a imprimir. Si tampoco sale nada, el problema es la impresora o el rollo, no el sistema. Si sale en blanco, el rollo no es de papel térmico (raspado con la uña, el térmico se pone negro).',
          'Desde ahí, el equipo recuerda la impresora y la medida: solo se imprime.',
          'Si la impresora no aparece en la lista: que esté prendida y emparejada en Ajustes › Bluetooth. Si la lista sale vacía, a Chrome le falta el permiso de «Dispositivos cercanos»: Ajustes › Aplicaciones › Chrome › Permisos › Dispositivos cercanos › Permitir.',
        ],
      },
    ],
  },

  // ---------------------------------------------------------------- compras
  {
    id: 'compras-que-comprar',
    titulo: 'Qué comprar: lo sugerido para tildar',
    area: 'Compras',
    roles: ['comprador', 'gerente', 'dueno'],
    pantallas: ['/mesa-compras'],
    bajada: 'Mesa de compras → Qué comprar. Una nota de pedido por proveedor, lista para tildar.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Elegí la sucursal arriba a la derecha (Saint Thomas o Santa Inés).',
          'Arriba, cada local dice cuántos huecos tiene, cuántos principales en falta y cuántos productos tienen reemplazo; y qué es lo que más venta deja afuera.',
          'Si aparece "Antes de comprar: pasar entre locales", es mercadería que a un local le falta y al otro le sobra. "Pedir el traspaso" abre Traspasos con la lista ya buscada: se trae sin comprar.',
          'Cada local dice de cuándo es su stock. Si un local no se actualiza hace más de 7 días, lo avisa en rojo: sus números son de ese día y no sirven para comprar. Mientras pase eso con algún local, no se sugieren traspasos (no se sabe qué le sobra ni qué le falta).',
          'Cada proveedor aparece como una nota de pedido con lo que conviene reponer. Arriba de todo, el que deja más huecos y principales sin cubrir; después, el que tiene más urgencias.',
          'Para ir directo a uno, escribí su nombre en "Buscar proveedor" (no importan las tildes ni los errores de tipeo). Los filtros "Con urgentes" y "Les faltan datos" achican la lista.',
          'Si querés pedirle algo que no está sugerido, o a un proveedor que hoy no tiene nota, buscalo y tocá "Pedirle algo": se abre su lista para armarle el pedido.',
          'Dentro de cada nota, primero van los huecos, después los principales en falta, después lo que tiene reemplazo. Lo que no registra ventas queda al final.',
          'Lo urgente (sin stock o que no llega a tiempo) viene tildado. Lo que solo bajó de 12 queda sin tildar para que decidas vos.',
          'Tildá o destildá cada producto y corregí la cantidad con − y +. Si cambiás la cantidad, el producto se tilda solo.',
          'Cada renglón dice «Proveedor: X · cambiar». Si ese producto se le compra a otro, tocá «cambiar» y elegilo: sale de esta nota y aparece en la del proveedor nuevo. Lo tildado en las otras notas no se pierde.',
          'Abajo ves el total de lo tildado. "Armar pedido con lo tildado" crea la orden de compra y la deja esperando la firma del dueño en Aprobaciones.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Qué dice cada renglón',
        filas: [
          ['Sin stock / No llega / Menos de 12', 'Por qué se sugiere. "No llega" es que se termina antes de que el proveedor pueda entregar.'],
          ['Hueco / Se viene un hueco', 'No queda nada de lo mismo con stock en ese local: ni otro tamaño ni otra marca. Es lo primero que hay que resolver. "Se viene" es que todavía hay, pero se termina antes de que llegue el pedido.'],
          ['Falta el principal', 'Quedan otros de lo mismo, pero este es el que más se vende (40 % o más de lo suyo). El renglón dice qué queda.'],
          ['Hay reemplazo / Hay parecidos', 'Lo cubre otro que sí está: el mismo en otro tamaño, otra variedad u otra marca. El renglón dice cuál, cuánto stock tiene y para cuántos días alcanza. Puede esperar al próximo pedido de ese proveedor.'],
          ['Sin venta registrada', 'Está sin stock pero no se vendió en el período: no urge.'],
          ['En el otro local sobran…', 'Lo que se puede traer del otro local sin dejarlo corto. "Pedir el traspaso" lo abre en Traspasos.'],
          ['La barrita', 'Cuántos días le alcanza el stock. La marca negra es lo que tarda el proveedor: si la barra no llega a la marca, se queda sin stock antes de que llegue el pedido.'],
          ['Sugerido', 'La cantidad que cubre el plazo de entrega, un margen y 14 días más, según lo que se vende.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Si al proveedor le faltan datos (CUIT, teléfono, plazo de entrega…), la nota lo dice en rojo. El pedido se arma igual, pero queda frenado hasta que administración los complete.',
          'Mientras el ritmo de venta venga del sistema viejo, las cantidades son orientativas.',
          'Qué es "lo mismo" sale del nombre del producto y de su categoría (el catálogo no tiene la marca cargada). Si un reemplazo no te parece tal, el renglón igual está en la nota y se pide como siempre: nada se saca de la lista.',
          'Para algo puntual (un rubro, un producto, a quién comprarle lo que no tiene proveedor) preguntale al agente de abajo: lo que propone aparece como otra nota para tildar.',
        ],
      },
    ],
  },
  // 12/12/2026: la carga del sistema del local la hacen los dueños. Reemplaza a «Poner al
  // día» (Mesa de compras), que solo traía stock y ventas.
  {
    id: 'actualizar-stock-y-precios',
    titulo: 'Actualizar stock y precios con los archivos del local',
    area: 'Dirección',
    roles: ['dueno'],
    pantallas: ['/actualizar-stock'],
    bajada: 'Productos → Actualizar stock y precios. Subís los archivos del sistema del local (el Crack) y NÚCLEO queda con su stock, su lista de precios y sus productos nuevos. Solo dueños.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'Mientras un local venda con su sistema, NÚCLEO no se entera de cada venta ni de cada precio que se cambia allá: sabe lo que había el día de la última actualización. Arriba de la pantalla dice de cuándo es lo que tiene de cada local. Con esta pantalla lo ponés al día vos, sin esperar a MetoGroup.',
      },
      {
        tipo: 'pasos',
        pasos: [
          'Bajá los archivos del sistema del local, como siempre. Tienen que ser todos de la misma bajada y de un solo local.',
          'En "1 · Subí los archivos del local" tocá "Elegir los archivos" y elegilos todos juntos (o arrastralos). No importa cómo se llamen: el sistema reconoce cada uno. Se usan cuatro: stock, artículos, ventas y códigos de barras. Los demás (clientes, cuenta corriente, proveedores) no hacen falta; si los elegís igual, no pasa nada.',
          'Abajo de cada archivo dice qué leyó: de qué local es y de qué día y hora es el corte.',
          'En "2 · Mirá qué va a cambiar" aparecen los números: cuántos productos cambian de stock, cuántos precios cambian, cuántos productos nuevos entran y qué días de ventas se cargan. Cada número se toca y abre la lista entera, con buscador. Todavía no se tocó nada.',
          'Si un producto nuevo se parece a uno que NÚCLEO ya tenía (cargado desde una factura), te pregunta: "Sí, es el mismo" lo une y no queda duplicado; "No, es otro producto" lo crea.',
          'En "3 · Aplicá los cambios" tocá "Aplicar" y confirmá. Se hace todo junto o nada. Al terminar te dice qué cambió y que lo controló contra los archivos.',
          'Abajo, "Últimas actualizaciones" muestra cuándo se hizo cada una, quién la hizo y con qué archivos.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Cómo decide',
        filas: [
          ['Stock', 'Queda como dice el sistema del local, menos lo reservado para pedidos abiertos de NÚCLEO. Lo que se cargó solo en NÚCLEO (una factura, una corrección) no se suma: si al local le falta, se carga en su sistema.'],
          ['Negativos', 'Un stock negativo del local queda en cero.'],
          ['Precios', 'Manda el sistema del local: el precio de su lista 1 pasa a ser el precio Minorista, tal cual. Un precio cambiado a mano en NÚCLEO vuelve al del local (te avisa cuáles antes de aplicar). Los cambios de precio se hacen en el sistema del local.'],
          ['Precios para mirar', 'Si un precio queda por debajo del costo o a más de diez veces el costo, se copia igual y te lo marca para que lo mires antes de aplicar.'],
          ['Productos nuevos', 'Entran con su precio, su stock, su categoría (la de su rubro) y sus códigos de barras.'],
          ['Ventas', 'Se cargan solo los días completos que faltaban. El día del corte, que está a medias, entra con la próxima.'],
          ['Lo que no se toca', 'Precios de $0 o $0,01, códigos que el sistema del local usa para dos artículos distintos, barras que en NÚCLEO son de otro producto. En "Lo que no se toca" está cada uno con su motivo.'],
          ['Qué local manda la lista', 'El catálogo y los precios son uno solo para los dos locales y salen de los archivos de Saint Thomas. Con los de Santa Inés se actualizan el stock y las ventas de Santa Inés.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Solo lo puede hacer un dueño. Queda registrado quién lo hizo y con qué archivos.',
          'Un local por vez. Si elegís archivos de los dos locales, o de dos bajadas distintas, te lo dice y no deja seguir.',
          'Archivos de antes de la última actualización no se pueden aplicar: hay que bajar otros.',
          'Sin el archivo de ventas se puede actualizar igual: las ventas entran completas la próxima vez que lo subas.',
          'Clientes, cuenta corriente y proveedores no entran por acá: eso lo sigue cargando MetoGroup.',
          'Si después de aplicar aparece un aviso rojo de que algo no quedó igual a los archivos, avisale a MetoGroup antes de usar esos datos.',
        ],
      },
    ],
  },
  // 2/10/2026: el Analista ODB decía «no hay nada que comprar» porque calculaba
  // el ritmo solo con las ventas de la caja de ODB. Pasó al mismo cálculo de
  // Qué comprar y contesta por proveedor, con la Placa roja.
  {
    id: 'analista-odb',
    titulo: 'El Analista ODB: qué comprar y dónde hay plata parada',
    area: 'Compras',
    roles: ['comprador', 'gerente', 'dueno'],
    pantallas: ['/analista'],
    bajada: 'Menú → Analista ODB. Preguntás con tus palabras y te contesta con el veredicto y la cuenta por proveedor.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'Es un chat. Preguntale como le preguntarías a alguien de compras: "¿Qué compro esta semana?", "¿Dónde tengo plata inmovilizada?". Arriba te contesta en dos o tres renglones qué es lo urgente y con quién; abajo te lo muestra por proveedor, con las mismas tarjetas rojas de los pedidos.',
      },
      {
        tipo: 'campos',
        titulo: 'Cómo leer la placa COMPRAS',
        filas: [
          ['El círculo rojo', 'Cuántos productos hay que pedirle a ese proveedor.'],
          ['La plata de la derecha', 'Lo sugerido para ese proveedor, al último costo conocido ("$8,1M"; dejando el dedo o el mouse encima se ve el número completo).'],
          ['La barra', 'Es esa misma plata partida en dos. El tramo rojo es lo urgente (sin stock o que se termina antes de que llegue el pedido); el gris, lo que puede esperar. La barra más larga es la del proveedor al que más hay que comprarle.'],
          ['Debajo de la barra', 'Cuántos productos urgentes tiene, cuánto va a cada sucursal y cuántos días tarda en entregar.'],
          ['En cursiva', 'Lo que dice el analista de ese proveedor: comprar, esperar, revisar datos o completarlos.'],
          ['"N costos a revisar"', 'Productos con un costo de menos de $100 o sin costo: no suman en la plata hasta que se corrija la lista de ese proveedor.'],
          ['La píldora negra', 'El total a comprar entre todos los proveedores. Al pie, cuánto de eso es urgente y cuánto puede esperar.'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Pedir desde el chat',
        pasos: [
          'Tocá el nombre de un proveedor en la placa COMPRAS: el chat baja a su nota de pedido.',
          'Las notas son las mismas de Mesa de compras → Qué comprar: arriba elegís la sucursal, se ven tres y "Ver N notas más" abre el resto.',
          'Tildá, corregí las cantidades y tocá "Armar pedido con lo tildado". La orden queda esperando la firma del dueño en Aprobaciones (frenada, si al proveedor le faltan datos).',
          'Lo que ya pediste desde una nota desaparece de las demás notas del chat, para no pedirlo dos veces.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'La placa PLATA PARADA',
        filas: [
          ['Tramo oscuro', 'Productos con stock que no se vendieron en el período de ventas que hay cargado.'],
          ['Tramo claro', 'Lo que sobra por encima de 90 días de stock, al ritmo de venta.'],
          ['"El más caro"', 'El producto de ese proveedor que más plata tiene parada.'],
          ['Tocar un proveedor', 'Le pregunta al analista qué liquidar de ese proveedor.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Los números los calcula el sistema, con el mismo cálculo de Qué comprar; no la IA. El analista solo escribe el veredicto y la línea de cada proveedor.',
          'Al pie de cada placa dice hasta qué fecha hay ventas cargadas. Si es un dato viejo (lo marca en rojo), las cantidades son orientativas hasta que se cargue el reporte de ventas reciente.',
          'Mientras el plazo de entrega de un proveedor no esté confirmado, se calcula con uno provisorio (7 días si no hay otro dato). La placa avisa cuando ningún plazo está confirmado.',
          'Lo que no tiene proveedor habitual no entra en la plata: la placa dice cuántos productos son y te deja preguntarle al analista a quién comprárselos.',
          'Si el analista dice que no tiene ventas cargadas, no quiere decir que no haga falta comprar: falta el dato para calcularlo.',
        ],
      },
    ],
  },
  {
    id: 'compras-pedido',
    titulo: 'Armar un pedido a un proveedor',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/pedido-proveedor'],
    bajada: 'Desde el celular, caminando el depósito.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Abrí "Pedido a proveedor" y elegí a quién le vas a pedir (o entrá desde Mesa de compras → Qué comprar → "Pedirle algo", que lo abre directo).',
          'Aparece toda la lista de productos de ese proveedor, de menor a mayor stock. Cada producto muestra su stock en un recuadro de color: rojo lleno = sin stock, rojo claro = se termina en 5 días, naranja = alcanza menos de 2 semanas, verde = bien. Arriba está el resumen de cuántos hay de cada uno. Con "Solo lo que hay que reponer" quedan solo los que hacen falta.',
          'El sugerido cubre 14 días según lo que se vendió en los últimos 30, contando las ventas del sistema anterior y las de ODB.',
          'Cada renglón muestra el stock, cuántos días aguanta y cuánto conviene pedir. El sugerido se calcula con lo que se vendió en los últimos 30 días, para cubrir 14.',
          'Si un producto ya está pedido y todavía no llegó, abajo del stock dice "Ya pedido: N en camino" y el día que confirmó el proveedor. Así no se pide dos veces.',
          'Cargá las cantidades con los botones, o escribí el número.',
          'Cada producto dice a quién se le compra hoy. Si dice «Se le compra a X» en ámbar, ya es de otro proveedor; con «cambiar» se lo pasás a quien quieras.',
          'Al final ves la nota de pedido con lo elegido (la tarjeta roja): cantidad, producto, costo y total. Es lo que va a recibir el proveedor.',
          'Si un producto no está en la lista del proveedor, tocá "+ Producto que no está", buscalo y agregalo. Queda cargado para siempre.',
          '"Enviar a aprobación". El pedido queda esperando la firma del dueño.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Mientras no haya ventas cargadas en el sistema, el sugerido va a mostrar cero: no tiene con qué calcular todavía.',
          'La lista de cada proveedor se completa sola cada vez que se recibe mercadería suya.',
        ],
      },
    ],
  },
  {
    // 18/11/2026, Leandro: «tenemos que poder cambiar un producto de proveedor desde
    // cualquier lado, tiene que ser muy fácil reasignarlo».
    id: 'compras-cambiar-proveedor',
    titulo: 'Cambiar el proveedor de un producto',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/productos', '/pedido-proveedor'],
    bajada: 'Desde cualquier pantalla donde aparece el producto, en dos toques: «Proveedor: X · cambiar».',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Donde aparece un producto dice a quién se le compra hoy: «Proveedor: X». Está en la ficha del producto, en Stock, en cada renglón de Qué comprar, en el armado de un pedido, en los renglones de una factura ya cargada (Facturas de compra → abrir la factura), en la lista de productos de la ficha del proveedor y en Mesa de compras → Proveedores.',
          'Tocá «cambiar» (o «asignar», si no tiene proveedor). Se abre la lista de proveedores activos con un buscador: escribí el nombre o el CUIT.',
          'Tocá el proveedor nuevo. Listo: abajo aparece qué cambió. Si te equivocaste, «Volver a …» lo deja como estaba.',
          'En una factura, el proveedor de esa factura aparece primero en la lista.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Qué pasa cuando lo cambiás',
        filas: [
          ['El proveedor nuevo', 'Queda como el proveedor decidido del producto: lo usan Qué comprar, los pedidos y el Analista desde ese momento, y la carga del sistema viejo (el Crack) lo respeta y no lo pisa.'],
          ['El proveedor viejo', 'Si nunca se le compró ese producto (ni factura, ni orden, ni código suyo cargado), el producto sale de su lista. Si ya se le compró, queda en su lista como historia, pero ya no se le sugiere.'],
          ['El historial', 'No se borra nada: facturas, órdenes y costos de antes quedan como estaban.'],
          ['Quién lo hizo', 'Queda registrado quién lo cambió, cuándo, de qué proveedor a cuál y desde qué pantalla.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Lo cambian compras, administración, gerencia y dueños. Depósito y caja ven el proveedor, pero no «cambiar».',
          '«Se le compra a X» en ámbar quiere decir que estás mirando la lista de otro proveedor (un pedido, una factura o una ficha) y ese producto hoy se le compra a X.',
          'Mientras no tenga un proveedor decidido, el de un producto es el último que se lo vendió. Una vez que lo cambiás con «cambiar», queda ese aunque una factura o una orden vengan de otro, hasta que lo vuelvas a cambiar.',
          'Un proveedor dado de baja no aparece en la lista: primero hay que reactivarlo en su ficha.',
        ],
      },
    ],
  },
  {
    id: 'compras-proveedores',
    titulo: 'La ficha de cada proveedor',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/proveedores'],
    bajada: 'Todos los datos del proveedor, las personas y los catálogos en un solo lugar.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Entrá a Compras › Proveedores. Arriba dice cuántas fichas están completas; cada fila muestra lo que le falta (CUIT, WhatsApp, dirección…).',
          'Usá los filtros: "Con compras en ODB" (a los que ya se les pidió o facturó desde ODB), "Ficha incompleta", "Sin WhatsApp", "Todos los activos" y "Dados de baja".',
          'Tocá un proveedor para abrir su ficha. Completá los datos fiscales, el contacto y la dirección, las condiciones (pago, plazo, días de pedido y de entrega, pedido mínimo) y los datos bancarios. Cuando cambiás algo aparece abajo "Guardar".',
          'En "Personas" cargá al vendedor, a cobranzas o al que reparte, con su teléfono o mail.',
          'En "Catálogos y papeles" elegí qué es (catálogo, lista de precios, constancia de CUIT, datos bancarios…), elegí el PDF o la foto y tocá "Subir". "Abrir" lo muestra; "Sacar" lo quita de la ficha.',
          'Para crear uno nuevo: "Nuevo proveedor", con la razón social (y el CUIT si lo tenés), y después se completa la ficha.',
          'En «Productos» está su lista: cada producto dice a quién se le compra hoy y con «cambiar» se pasa a otro proveedor. «Se le compran a otro» muestra los que están en su lista pero hoy se le compran a otro.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'El CUIT y el CBU se revisan con su dígito verificador: si no dan, el sistema avisa y no guarda. Un CUIT que ya tiene otro proveedor tampoco se acepta, para no duplicarlo.',
          'El "WhatsApp para pedidos" es el número al que sale solo el pedido firmado: antes de guardarlo se revisa que tenga WhatsApp.',
          'Una lista de precios subida acá queda guardada en la ficha, pero no actualiza costos: para eso se sube en Listas de proveedor.',
          'Dar de baja un proveedor lo saca de los pedidos y las compras; no borra nada y se puede reactivar.',
          'El logo se sube tocando el cuadro de la izquierda del nombre, o se trae de la web del proveedor. Además, todos los lunes el sistema busca solo los logos que faltan: los que trae dicen «Logo traído solo: revisalo». Si está mal, tocá el logo y «Sacar el logo».',
        ],
      },
    ],
  },
  {
    id: 'compras-por-llegar',
    titulo: 'Mercadería por llegar y la fecha de entrega',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'deposito', 'gerente', 'dueno'],
    pantallas: ['/por-llegar'],
    bajada: 'El proveedor confirma por WhatsApp para qué día y la fecha queda anotada sola.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Cuando el dueño aprueba la nota de pedido, sale sola por WhatsApp al proveedor, sin precios, y le pregunta para qué día la puede entregar.',
          'Cuando el proveedor contesta con un día ("el jueves a la mañana"), el sistema lo anota, le agradece y avisa a administración. Si contesta sin día, le vuelve a preguntar una sola vez.',
          'Si no contesta en un día, se le recuerda. Si sigue sin contestar, o contesta algo que no se entiende, el pedido queda marcado para que una persona lo resuelva.',
          'En "Por llegar" están todos los pedidos aprobados que todavía no llegaron, agrupados: atrasados, hoy, mañana, los próximos 7 días y los que no tienen fecha.',
          'Si el proveedor avisó por teléfono, tocá "Anotar fecha" y cargá el día. Cuando llega el camión, "Recibir" te lleva a Recepción.',
          'En la pestaña "WhatsApp de proveedores" están los que no tienen número cargado. Tocá "Cargar WhatsApp", escribí el número con código de área y guardá: el sistema revisa que tenga WhatsApp antes de guardarlo.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Sin el WhatsApp del proveedor cargado, el pedido aprobado no le llega solo ni se le puede preguntar la fecha.',
          'Si el proveedor avisa que le falta algo, queda escrito en la tarjeta del pedido ("Avisó que falta").',
          'Las respuestas del proveedor las lee el bot solo para anotar la fecha: no conversa ni cambia el pedido.',
        ],
      },
    ],
  },
  {
    id: 'compras-circuito',
    titulo: 'El circuito completo de una compra',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/compras', '/aprobaciones', '/trazabilidad'],
    bajada: 'Pedido, aprobación, recepción, factura y pago. Cada paso deja su papel.',
    bloques: [
      {
        tipo: 'pasos',
        pasos: [
          'Orden de compra: qué se le pide al proveedor. En el detalle de la orden hay dos PDF: «PDF para el proveedor (sin precios)», que es lo que se le manda, y «Con precios (interno)», para la casa (respalda el reclamo si lo que llega no coincide).',
          'Aprobación: la firma el dueño en Aprobaciones. Apenas la firma, la orden sale sola por WhatsApp al proveedor: un mensaje con el pedido y la nota de pedido en PDF, con su número y sin precios. Al aprobar, la pantalla dice a qué número salió o por qué no salió.',
          'Recepción: quien recibe carga con una foto, escaneando o a mano cuánto llegó de cada producto. Queda en prebodega y no suma al stock.',
          'Factura y conciliación, juntas: al cargar la factura, administración ve lo que se recibió de ese proveedor. Si es el mismo número o la misma foto, ya viene unida; si no, elige la entrega (o varias). Compara cada producto y con «Que entre lo que llegó» entra lo que llegó de verdad. Si llegó un producto que no está en el sistema, avisa antes de registrar y hay que decir cuál es (si se contó en unidades y se lleva por kilo, pide los kilos). Al registrar, la entrega pasa a bodega, suma al stock y queda conciliada.',
          'En Facturas de compra › Conciliaciones se ve lo que falta: para revisar, en espera, conciliadas y compras sin factura. Se puede buscar, agrupar, elegir varias, juntar entregas en una factura, copiar el reclamo, esperar la nota de crédito y deshacer un cruce.',
          'Orden de pago: junta las facturas que se van a pagar. La firma el dueño y recién ahí se paga.',
          'Sin factura: con «Sumar mercadería por remito» la mercadería suma con su remito y se dice cómo se pagó (ver esa sección).',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'La conciliación no es un trámite: es lo único que evita pagar mercadería que no llegó.',
          'Si va a entrar una cantidad distinta de la que llegó, la carga pide que lo cambies o confirmes con «Está bien» antes de registrar.',
          'Si una entrega vino con dos facturas, tocá «Separar» en la carga de la primera: esos productos quedan esperando la segunda.',
          'Cada documento lleva número de la casa y no se renumera. Si lo volvés a imprimir, sale el mismo.',
        ],
      },
    ],
  },
  {
    id: 'compras-trazabilidad',
    titulo: 'Trazabilidad: qué quedó sin cerrar',
    area: 'Compras',
    roles: ['administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/trazabilidad'],
    bajada: 'La pantalla que se mira todos los días para que no se pierda nada.',
    bloques: [
      {
        tipo: 'campos',
        titulo: 'Qué muestra',
        filas: [
          ['Órdenes sin recepción', 'Se pidió y nadie registró que haya llegado.'],
          ['Recibido sin factura', 'Entró stock y la deuda no está cargada.'],
          ['Facturas sin cruzar', 'Están la mercadería y la factura, pero nadie verificó que digan lo mismo.'],
          ['Facturas sin respaldo', 'Se va a pagar algo que nadie contó contra un pedido.'],
          ['Vencidas impagas', 'Vencieron y siguen con saldo.'],
        ],
      },
      {
        tipo: 'texto',
        texto:
          'Desde cualquier orden se abre "Ver cadena": la línea de tiempo completa de esa compra, con quién hizo cada paso, cuándo, y el documento que lo respalda. Es lo que contesta "¿quién autorizó esto?" sin depender de la memoria de nadie.',
      },
    ],
  },

  // --------------------------------------------------------------- clientes
  {
    id: 'eventos',
    titulo: 'Eventos: vender cumpleaños, casamientos y fin de año',
    area: 'Clientes y cuenta corriente',
    roles: ['cajero', 'gerente', 'dueno'],
    pantallas: ['/eventos'],
    bajada: 'Cargar un evento, armarle la propuesta de bebidas y llevarlo de Prospecto a Realizado.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'Cargar un evento',
        pasos: [
          'Tocá "Nuevo evento" (arriba de todo, siempre a la vista).',
          'Elegí para quién: buscá al cliente por nombre, DNI o CUIT, o pasá a "Contacto nuevo" y poné nombre y WhatsApp con característica y sin el 15 (11 2281-2200, no 15 2281-2200). Si ese teléfono ya es de un cliente, el sistema lo encuentra solo; si no, lo da de alta.',
          'Elegí qué festejan (cumpleaños, casamiento, corporativo, fin de año u otro). El nombre del evento se arma solo ("Casamiento de Ana"; si el cliente está cargado por lote, como "Campos 51", queda solo "Casamiento"); lo podés borrar y escribir otro.',
          'Cargá fecha, invitados, lugar y notas si los sabés, y tocá "Crear evento". Se abre el evento para armar la propuesta.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Armar la propuesta y mandarla',
        pasos: [
          'Con los invitados cargados, "Sugerir bebidas con IA" arma una propuesta con lo que hay en stock. Si ya había renglones, pregunta antes de reemplazarlos y deja "Deshacer".',
          'En cada renglón se corrigen la cantidad y el precio unitario (el acordado con el cliente, con descuento). Con el buscador de abajo se agregan productos, y "Renglón libre" suma lo que no es un producto: servicio de barra, hielo, copas, envío.',
          '"Guardar propuesta" la deja guardada y pasa el evento a Propuesta. "Descartar cambios" vuelve a lo guardado.',
          '"Escribir por WhatsApp" abre el chat con el cliente (o con el contacto del evento) y "Descargar PDF" baja el presupuesto con el diseño de la casa para adjuntarlo. Si hay cambios sin guardar, el botón dice "Guardar y bajar PDF": primero guarda, así el PDF sale con lo que ves.',
          'Si el cliente usa la app de ODB, un gerente o el dueño también le puede "Dejar aviso en la app". La pantalla dice si le llegó al celular o si quedó solo en su cuenta.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Llevarlo de etapa en etapa',
        pasos: [
          'Las etapas son Prospecto → Propuesta → Confirmado → Realizado. En el evento, el botón principal dice cuál sigue: "Pasar a Confirmado", "Marcar como realizado".',
          'Si te equivocaste, "Volver a…" lo regresa una etapa.',
          '"Cancelar evento" pide un motivo (opcional) que queda en las notas. Un cancelado se puede reabrir. Cancelar es también la forma de cerrar una oportunidad que dijo que no: no vuelve a aparecer en Oportunidades.',
          'En "Datos del evento" se cambian el cliente ("Cambiar cliente"), el contacto y su WhatsApp. Si no hay un WhatsApp que sirva, en vez de "Escribir por WhatsApp" aparece "Cargá el WhatsApp para escribirle".',
          'Un gerente o el dueño puede "Eliminar evento" uno cargado por error o de prueba: se borra y no cuenta en la tasa de cierre.',
          'En la compu, la pantalla muestra un tablero con una columna por etapa, con la cantidad y la plata de cada una. En el celular, los chips de arriba filtran por etapa ("En curso" junta los tres abiertos).',
          'Lo que es esta semana tiene el borde marcado y dice cuántos días faltan.',
        ],
      },
      {
        tipo: 'campos',
        titulo: 'Los números de arriba',
        filas: [
          ['Próximos 30 días', 'Eventos abiertos con fecha en el próximo mes (y cuántos son esta semana).'],
          ['Propuestas abiertas', 'Plata de las propuestas que esperan respuesta del cliente.'],
          ['Confirmados', 'Plata de los eventos confirmados que todavía no se hicieron.'],
          ['Tasa de cierre', 'Confirmados y realizados sobre todo lo decidido (los cancelados cuentan como perdidos).'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Oportunidades',
        pasos: [
          'Fin de año: las empresas (CUIT 30, 33 o 34, responsables inscriptos o mayoristas) que compraron o escribieron por WhatsApp en el último año y todavía no tienen su fiesta cargada, las que más compraron primero. Una con CUIT pero sin compras ni charlas no aparece.',
          'Compras grandes: clientes identificados que en los últimos 60 días hicieron una compra de $100.000 o más (cuando haya 30 compras o más en 90 días, el doble de un pedido típico, si es más). Solo cuentan los pedidos que avanzaron: un pedido que nadie tomó no es una compra. Seguro festejaron algo: ofreceles el próximo.',
          'Cumpleaños: los clientes que cumplen hoy o en los próximos 60 días. Solo salen los que tienen la fecha de nacimiento cargada: la carga un gerente o el dueño en Clientes, con "Configurar" en la fila del cliente.',
          '"Armar propuesta" abre "Nuevo evento" con el cliente y el tipo ya puestos. Cuando la empresa o el cliente ya tiene su evento, o lo canceló porque dijo que no, deja de aparecer.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Un evento abierto con la fecha pasada hace aparecer un aviso arriba: marcalo como realizado o cancelalo, así los números dicen la verdad.',
          'El sistema no manda el WhatsApp solo: "Escribir por WhatsApp" abre el chat con el saludo listo, y el PDF lo adjuntás y lo mandás vos.',
          '"Dejar aviso en la app" solo le llega al celular a quien tiene la app de ODB con las notificaciones activadas (en octubre de 2026, nadie): por eso el camino de siempre es el WhatsApp.',
        ],
      },
    ],
  },

  // ---------------------------------------------------------------- reparto
  {
    id: 'envios',
    titulo: 'Despachar los envíos a domicilio',
    area: 'Reparto',
    roles: ['dueno', 'gerente', 'comprador'],
    pantallas: ['/reparto'],
    bajada: 'Reparto › Envíos: qué hay que preparar, quién lo lleva, qué se cobra y lo que quedó atrasado.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'Es la primera sección de Reparto (hasta el 21/10/2026 era otra entrada del menú, «Envíos»). Muestra los pedidos a domicilio abiertos, del bot, la tienda web y la app, ordenados por lo que hay que hacer.',
      },
      {
        tipo: 'campos',
        titulo: 'Cómo está ordenada',
        filas: [
          ['Atrasados (en rojo)', 'La fecha de entrega ya pasó, nadie lo movió en 24 horas o salió hace más de 12 y nadie lo marcó entregado. Cada uno dice por qué y cuánto hace.'],
          ['Para hoy', 'Los pactados para hoy y los que no tienen fecha (lo antes posible).'],
          ['Programados', 'Tienen fecha más adelante: se preparan ese día.'],
          ['Adentro de cada grupo', 'Por paso: para preparar, preparando, listos para salir y en la calle.'],
          ['Los números de arriba', 'Atrasados, para hoy (y cuántos programados), en la calle y sin repartidor.'],
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cada envío',
        pasos: [
          'La tarjeta trae al cliente con su teléfono («WhatsApp» abre el chat y «Llamar» lo llama), la dirección con «Abrir en el mapa», cuándo se entrega, cómo se cobra, las indicaciones y, en la Placa roja, qué lleva.',
          'Un botón por paso, en orden: «Empezar a preparar», «Marcar listo», «Salió» y «Entregado». Lo que pasa con cada uno (o el error, si algo falla) se ve en la misma tarjeta.',
          '«Quién lo lleva»: un repartidor o, si no hay o están todos en la calle, alguien del local: encargado, caja o depósito (aparecen aparte en la lista). Esa persona ve el envío en «Mis entregas» (en el menú, o en Reparto › Mis entregas), con la dirección, el teléfono y qué cobrar, y lo marca entregado desde ahí.',
          '«Salió» abre una ventana para confirmar quién lo lleva: sin alguien elegido el envío no sale, y al cliente le llega el WhatsApp de que salió.',
          '«Cambiar cuándo o dirección»: otra fecha o franja (por ejemplo, si el cliente lo pide para el viernes) o la dirección corregida. Queda en el historial del pedido; al cliente no se le manda nada.',
          '«Autorización para la guardia» (cuando ya hay alguien elegido): el texto para la seguridad del barrio, con quién entra, el vehículo y a dónde va, para copiar o mandar por WhatsApp.',
          '«Entregado» pregunta cómo pagó, con lo que dijo el cliente ya marcado. El efectivo entra en la caja abierta de la sucursal. Con «Cuenta corriente» elegís la cuenta del cliente y queda a deber en su cuenta (como en Pedidos).',
          'Si al entregar falta algo en el stock, se abre la misma ventana de siempre para sacarlo o reemplazarlo.',
          '«Cancelar» pide confirmación, devuelve el stock reservado y le avisa la baja a administración. Al cliente avisale vos.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'A un atrasado de más de dos días, o que salió hace más de 12 horas, la tarjeta le pregunta directo «¿Se entregó o se cancela?». «Se entregó» registra hoy la venta, el cobro y la salida del stock, sin mandarle WhatsApp al cliente (ya lo recibió). «Se cancela» lo da de baja. El tercer botón («Sigue: …», «Todavía no salió: despacharlo») lo deja seguir su curso.',
          'En «Se entregó» hay que elegir cómo se cobró (no viene nada marcado). El efectivo se suma a la caja abierta de HOY: pide confirmar que esa plata está hoy en el cajón. Si se cobró otro día y ya no está, no lo cierres ahí: consultalo con el dueño, porque el arqueo de hoy daría faltante.',
          'Si al cerrarlo falta stock o la caja está cerrada (cobrando en efectivo), no se toca nada: el envío sigue en Atrasados con su pregunta.',
          '«Se entregó» es solo para los atrasados: el sistema no deja cerrar así un envío que sigue su curso.',
          'Si no hay repartidores cargados, arriba aparece «Cargar un repartidor», que lleva a Reparto › Repartidores.',
          'Al cliente le llega un WhatsApp cuando su envío está preparado, cuando sale y cuando se entrega. Ya no le dice que lo pase a retirar por la sucursal.',
          'Las indicaciones se ven limpias: sin la forma de pago (tiene su propio renglón) ni restos de texto del sistema.',
          'Desde Pedidos y desde Depósito, «Despachar» un envío a domicilio abre ahí mismo la ventana de quién lo lleva (caja y depósito no abren Reparto).',
          'Un envío a domicilio se entrega después de salir: en Depósito, los envíos listos dicen «Despachar» y no «Entregar».',
        ],
      },
    ],
  },
  {
    id: 'reparto',
    titulo: 'Armar el reparto y salir a la calle',
    area: 'Reparto',
    roles: ['repartidor', 'cajero', 'gerente', 'dueno'],
    pantallas: ['/reparto', '/repartidor'],
    bajada: 'La hoja de ruta, las entregas y la rendición al volver.',
    bloques: [
      {
        tipo: 'pasos',
        titulo: 'En el local',
        pasos: [
          'Todo el reparto está en un solo lugar del menú, Reparto, con cuatro secciones: Envíos (el despacho de los pedidos a domicilio, ver arriba), Hojas de ruta, Repartidores (alta de choferes, vehículos y seguros) y Mis entregas (lo que lleva quien está usando el sistema, como lo ve el repartidor en su celular; lo que está en la calle de todos se ve en Envíos).',
          'Reparto › Hojas de ruta → nueva hoja de ruta. Agregá los clientes que salen en ese viaje.',
          'Cada reparto se numera con el día de la semana y el orden de salida, así se identifica sin confusión.',
          '"Salir a la calle" cuando el repartidor arranca.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'En la calle',
        pasos: [
          'El repartidor ve sus entregas en su pantalla con lo mismo que el local: la dirección con el mapa, el WhatsApp del cliente para escribirle o llamarlo, qué se cobra y qué lleva. Si un envío sale con alguien de caja o depósito, esa persona lo ve igual en «Mis entregas», en el menú.',
          'Puede compartir la ubicación mientras reparte, para saber dónde está el camión.',
          '"Marcar entregado" en cada parada: pregunta cómo pagó, con lo que dijo el cliente ya marcado. Si falta algo en el stock, el repartidor puede sacarlo del pedido; cambiarlo por otro producto se hace desde el local.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Reparto no es lo mismo que envío a domicilio: el reparto sale con fecha y franja horaria pactadas.',
          'Al volver se rinde: lo que se cobró y lo que quedó a cuenta. Lo cobrado entra como pago pendiente de aprobación; lo no cobrado queda como deuda del cliente en el momento.',
        ],
      },
    ],
  },

  // -------------------------------------------------------------- dirección
  {
    id: 'direccion-actividad',
    titulo: 'Quién hizo qué: Actividad del equipo',
    area: 'Dirección',
    roles: ['dueno', 'gerente'],
    pantallas: ['/actividad'],
    bajada: 'Todo lo que tiene nombre en el sistema, en una sola lista.',
    bloques: [
      {
        tipo: 'texto',
        texto: 'En Dirección › Actividad del equipo está, día por día, quién hizo cada cosa: tomó, preparó, entregó o canceló un pedido; creó, aprobó, rechazó o envió una orden; cargó o pagó una factura; recibió mercadería; abrió o cerró la caja (y con qué diferencia); mandó o recibió una transferencia; aprobó un cobro; atendió un aviso.',
      },
      {
        tipo: 'pasos',
        pasos: [
          'Elegí el período (hoy, 7, 30 o 90 días), una persona o un área.',
          'Arriba, cuántas cosas hizo cada uno en el período.',
          '"Ver" lleva a la pantalla donde está eso (el pedido, la orden, el cierre).',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Lo que hace el sistema solo (un pago de Mercado Pago, un aviso automático) no aparece: acá está lo que hizo una persona.',
          'Lo de antes del 6/10/2026 aparece solo donde ya se guardaba el nombre (compras, facturas, caja). Los pasos de pedidos tienen nombre desde ese día.',
        ],
      },
    ],
  },
  {
    id: 'aprobaciones',
    titulo: 'Aprobaciones: la cola de firmas',
    area: 'Dirección',
    roles: ['dueno', 'gerente'],
    pantallas: ['/aprobaciones'],
    bajada: 'Todo lo que espera la firma del dueño, en una sola pantalla.',
    bloques: [
      {
        tipo: 'campos',
        titulo: 'Qué llega acá',
        filas: [
          ['Órdenes de compra', 'Sin firma no se le manda el pedido al proveedor.'],
          ['Órdenes de pago', 'Es lo único que saca plata de la casa.'],
          ['Cobros a cuenta', 'La deuda del cliente no baja hasta aprobarlo.'],
          ['Cambios en facturas', 'Correcciones o anulaciones de facturas ya cargadas.'],
          ['Cambios de costos', 'Cambian el costo y el precio de venta de varios productos de una.'],
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Arriba va lo que más días lleva esperando, no lo más caro: lo urgente es lo que está frenando a alguien.',
          'Las órdenes de pago aparecen acá y en el número del menú desde el 6/10/2026 (antes se quedaban afuera sin avisar).',
          'Un rechazo queda con el nombre de quien rechazó y el motivo: en Trazabilidad y en el PDF dice "Rechazada por …", nunca "Autorizada".',
          'Antes de firmar una orden de compra o de pago se puede abrir el documento desde la misma fila.',
          'Firma solo el dueño. Gerencia ve la cola pero no firma. Quien firma queda registrado con su usuario.',
        ],
      },
    ],
  },
  {
    id: 'direccion-numeros',
    titulo: 'Los números del negocio',
    area: 'Dirección',
    roles: ['dueno', 'gerente'],
    pantallas: ['/estadisticas', '/informes'],
    bajada: 'Dónde mirar cada cosa.',
    bloques: [
      {
        tipo: 'campos',
        filas: [
          ['Informe diario', 'Resumen del día anterior, sin tener que entrar a buscarlo.'],
          ['Estadísticas', 'Ventas por período, por rubro y por sucursal.'],
          ['Cierres', 'Arqueos por cajero y diferencias de caja.'],
          ['Contable y Libro IVA', 'Lo que se le pasa al contador.'],
          ['ARCA', 'Comprobantes electrónicos con CAE y lo que quedó pendiente de emitir.'],
          ['Mercado Pago y Tarjetas', 'Lo que liquidan contra lo que se cobró.'],
          ['Cheques', 'Cartera de cheques recibidos y emitidos.'],
          ['Eficiencia', 'Cuánto tarda cada área en lo suyo.'],
        ],
      },
    ],
  },

  // --------------------------------------------------------------- whatsapp
  {
    id: 'fraccionar',
    titulo: 'Fraccionar (huevos, quesos y similares)',
    area: 'Depósito',
    roles: ['cajero', 'deposito', 'administrativo', 'gerente', 'dueno'],
    pantallas: ['/fraccionar'],
    bajada: 'La mercadería entra al pozo, se arman las presentaciones y la caja vende lo armado.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'Hay productos que entran a granel y se venden fraccionados, como los huevos: entran por cajón (tantos maples de 30) y se venden por docena, media docena o maple. El circuito tiene tres pasos: (1) la mercadería entra al POZO (el producto "Huevos x unidad"), en unidades o en kilos si es una horma; (2) en la pantalla Fraccionar se anota lo que se arma — "armé 20 docenas" — y el sistema saca del pozo y carga el stock de la docena; (3) la caja vende la docena como cualquier producto, de su stock armado. Arriba se elige la sucursal (arranca en la tuya): todo lo que muestra y lo que se hace es de esa sucursal. Arman y abren la caja, depósito, administración, gerencia y el dueño.',
      },
      {
        tipo: 'pasos',
        titulo: 'Armar',
        pasos: [
          'En la tarjeta del pozo se ve cuánto hay en el pozo y, en cada presentación, cuántas hay armadas y para cuántas alcanza lo del pozo.',
          'Tocá Armar en la presentación. Elegí la cantidad con − y +, o tocá "Todo lo que alcanza". Abajo te dice cuánto sale del pozo y cómo queda.',
          'Tocá el botón rojo (Armar). El stock pasa del pozo a la presentación y ya se puede vender en la caja.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Abrir y pasar al pozo',
        pasos: [
          'Para armar docenas abriendo un maple, o si se rompió un envase o se armó de más: tocá "Abrir y pasar al pozo" en la presentación.',
          'Elegí cuántas abrís. Lo que tienen (30 huevos por maple, por ejemplo) vuelve al pozo y ya se puede armar otra cosa.',
          'Si el pozo está vacío, la tarjeta lo avisa y ofrece abrir la presentación más grande que haya armada.',
          'De a 1.000 por vez como máximo: si hay más, se repite con el resto.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cargar el pozo (depósito, administración, gerencia y dueño)',
        pasos: [
          'Lo normal es que el pozo se cargue con la factura del proveedor. Si entró mercadería sin factura, tocá "Cargar el pozo".',
          'Poné cuánto entra (unidades, o kilos si el pozo es por kilo) y el motivo.',
          'Es un ajuste de stock con las mismas reglas: si es mucho, depósito y administración necesitan el PIN de un supervisor; gerencia y dueño se autorizan solos.',
          'Solo suma. Para bajar el pozo (rotura, vencimiento, un conteo que dio menos) se usa Stock › Ajustes o Mermas.',
          'Si el pozo está en negativo (se vendió más de lo que entró), primero hay que cargar al menos lo que falta para dejarlo en cero: la pantalla dice cuánto.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Configurar (solo gerencia y dueño)',
        pasos: [
          'Fraccionable nuevo: "Sumar fraccionable", buscá el producto que entra a granel (el pozo) y cargá la primera presentación.',
          'Si el pozo es una horma que figura "por unidad" (stock con decimales o "x fracción" en el nombre), la pantalla avisa y ofrece "Se cuenta en kilos": así el cuarto lleva 0,25 kg. Con "por unidad", lo que lleva va sin decimales.',
          'Más presentaciones: "Sumar presentación" en la tarjeta del pozo. Elegí un producto que ya existe o creá uno nuevo con nombre y precio (se da de alta igual que en la ficha de productos, con el costo que sale del pozo).',
          'En los dos casos se indica cuánto del pozo lleva cada una: 12 la docena, 30 el maple, 0,25 kg el cuarto.',
          'Editar (en cada presentación): nombre, precio y lo que lleva. Lo que lleva no se puede cambiar mientras haya armadas (en stock o reservadas en pedidos abiertos): primero se abren y se pasan al pozo. Si cambia, el costo se recalcula con el del pozo.',
          '"Quitar del grupo" (dentro de Editar) no borra el producto: sigue en el catálogo y en la caja, solo deja de armarse desde el pozo. Tampoco se puede con armadas: primero se abren (o se venden).',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Si la caja dice que no hay stock de docenas pero hay huevos, falta ARMAR: se arma en Fraccionar y ya se puede vender.',
          'Nunca queda stock negativo: no se puede armar más de lo que alcanza el pozo ni abrir más de lo que hay armado.',
          'Abajo de todo está el historial de la sucursal: qué se armó, se abrió o se cargó al pozo, con quién y cuándo. Los movimientos completos están en Stock › Movimientos.',
          'Una presentación no puede ser pozo de otra (no hay cadenas) y un producto que se vende por kilo no puede ser presentación: las presentaciones se venden por paquete.',
          'Mientras Sant Thomas siga vendiendo con el sistema viejo, lo que trae su planilla (el maple, la media docena, los quesos x fracción) no se arma, no se abre ni se carga ahí: la carga siguiente de la planilla lo pisaría y los huevos quedarían contados dos veces o perdidos. La pantalla lo avisa.',
        ],
      },
    ],
  },
  {
    id: 'balanzas',
    titulo: 'Balanzas: la lista de precios para las Kretz',
    area: 'Salón y caja',
    roles: ['deposito', 'administrativo', 'comprador', 'gerente', 'dueno'],
    pantallas: ['/balanzas'],
    bajada: 'Bajá la lista de PLU con el precio de la caja y cargala en las balanzas con iTegra.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'La caja lee las etiquetas de la balanza: toma el PLU y los gramos, y cobra con la lista Minorista. Para que la etiqueta diga el mismo precio que el ticket, la balanza tiene que tener la misma lista. En Productos › Balanzas está esa lista armada: cada producto que se vende por peso, más los que se venden por unidad con etiqueta de balanza, con su PLU, el nombre como lo imprime la balanza (en mayúsculas y sin tildes) y el precio. Es la misma para las dos sucursales. La bajan depósito, administración, compras, gerencia y el dueño.',
      },
      {
        tipo: 'pasos',
        titulo: 'Bajar la lista',
        pasos: [
          'Arriba dice cuándo se bajó la última vez, quién la bajó y cuántos cambios hubo desde entonces.',
          '"Bajar la lista completa" baja el archivo con todos los productos. La primera vez, bajá esa.',
          'Después de la primera vez, "Bajar solo los N cambios" baja nada más que lo nuevo y lo que cambió de precio, nombre o si se vende por kilo o por unidad.',
          'En "Desde la última vez" está cada cambio, con el precio de antes y el de ahora. Los que dicen "Ya no va" no se mandan: hay que borrarlos a mano de la balanza.',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Cargarla en iTegra',
        pasos: [
          'En iTegra: Archivo › Importar › Desde archivo, y elegí "PLU\'s". Elegí el archivo que bajaste.',
          '"Importar desde la fila": 2. Separador: caracteres especiales, con el punto y coma (;).',
          'Los campos, en este orden: Número de PLU, Código de PLU, Nombre de PLU, Tipo de PLU, Precio, Código de Departamento y Código de etiqueta.',
          'Guardar e Importar, y después mandá la lista a las balanzas desde iTegra. Los mismos pasos están en la pantalla, en "Cómo se carga en iTegra".',
        ],
      },
      {
        tipo: 'pasos',
        titulo: 'Productos por unidad (compras, administración, gerencia y dueño)',
        pasos: [
          'Los productos por peso van solos. Uno que se vende por unidad con etiqueta de la balanza (la torta matera, por ejemplo) se suma con "Sumar un producto por unidad": buscalo y tocá "Sumar".',
          'Para sacarlo, tocá "Sacar" en su renglón. El producto sigue en el catálogo y en la caja.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'En "No entran en la lista" están los productos por peso que no pueden ir a la balanza: sin PLU, sin precio o con un PLU que tiene otro producto. Se corrigen en la ficha del producto.',
          'Una balanza apagada cuando se mandó la lista queda con los precios viejos. La caja igual cobra bien, pero la etiqueta muestra otro precio.',
          'Si alguien configura una balanza para que el código lleve el precio en vez del peso, la caja lo va a leer como gramos. El código tiene que seguir siendo 2, PLU de seis números y los gramos.',
        ],
      },
    ],
  },
  {
    id: 'bot',
    titulo: 'El bot de WhatsApp',
    area: 'WhatsApp',
    roles: ['dueno'],
    pantallas: ['/bot', '/responde'],
    bajada: 'Qué contesta solo, qué deriva y cómo se apaga.',
    bloques: [
      {
        tipo: 'texto',
        texto:
          'La asistente se llama Emilia. Atiende la línea del local: responde precios, arma pedidos, escucha audios, lee PDFs, mira fotos y la vista previa de los videos, y contesta corto, sin explicaciones de más. Saluda según la hora (buen día / buenas tardes / buenas noches) y da la bienvenida en el primer mensaje. Cuando la consulta es de administración (un pago, un comprobante, una factura), le reenvía al WhatsApp de administración el comprobante tal como llegó (la foto o el PDF) junto con lo que escribió el cliente, además de registrarlo en el panel — al cliente nunca lo manda a otro teléfono.',
      },
      {
        tipo: 'texto',
        texto:
          'Las respuestas largas van con imagen de la marca: una lista de 2 productos o más sale como cartel con los precios; el resumen de un pedido, como tarjeta roja con los productos, el total y el recuadro de envío o retiro; y el pedido confirmado, con el código de retiro bien grande para mostrar en el mostrador. Lo que no entra en la imagen va como texto de la foto. Las tarjetas son cuadradas, para que el celular las muestre enteras en la charla sin recortarlas; si son muchos productos, salen dos o tres imágenes seguidas ("PEDIDO · 2/3").',
      },
      {
        tipo: 'pasos',
        titulo: 'Cómo toma un pedido',
        pasos: [
          'El cliente pide: el bot anota la lista, sin precios, y pregunta "¿Está completo el pedido o querés sumar algo?".',
          'Cuando el cliente dice que está completo, el bot pasa los precios y el total, pregunta si lo retira por la sucursal Saint Thomas o se lo enviamos y muestra el resumen con "¿Lo confirmo?".',
          'Con el "sí" del cliente el pedido queda confirmado, con su código, y le llega la tarjeta del pedido.',
          'Apenas se confirma, sale un WhatsApp al teléfono de administración con la tarjeta del pedido (ver abajo).',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Cada pedido le llega a administración',
        puntos: [
          'Todo pedido nuevo (del bot, la tienda web, la app, PedidosYa o Tiendanube) sale solo por WhatsApp al teléfono de administración —el mismo de pagos y consultas— con la tarjeta del pedido: código, productos, total, retiro o envío, día y cliente. Si después se cancela llega "PEDIDO CANCELADO"; si se paga por Mercado Pago, "PEDIDO PAGADO".',
          'Si un cliente confirmó y el pedido no se pudo cargar, llega "PEDIDO CONFIRMADO SIN CARGAR" con lo que pidió: hay que cargarlo a mano y confirmarle por el chat.',
          'El sistema verifica que el mensaje llegó al teléfono. Si no sale o no llega en unos minutos, les escribe a los dueños y aparece una franja roja arriba de todas las pantallas. Cuando ya avisaron al local por otro medio, se toca "Ya avisé al local".',
          'Al aviso no hace falta contestarle. Si se contesta, que sea citándolo: así no se confunde con la respuesta a un pago o una consulta.',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Lo que el bot no sabe',
        puntos: [
          'Si el cliente pregunta algo que el bot no sabe, al cliente no le dice nada y la pregunta suena en la caja de la sucursal de los pedidos (Saint Thomas), en cualquier pantalla y con la alarma al máximo: es la ventana «Pregunta de un cliente». No sale ningún WhatsApp a administración y el bot sigue atendiendo la charla.',
          'La ventana tiene dos botones. «Al cliente»: lo que escribís le llega al cliente tal cual, por WhatsApp. «Al bot»: es una indicación para el bot («sí, se puede», «salen $44.500 c/u», «confirmalo»); el cliente no ve tu texto, el bot lo usa y le escribe él, con sus palabras. Si ya hay producto y precio, le pasa el total y le pide que confirme: el pedido lo confirma siempre el cliente. La ventana te muestra lo que el bot le escribió.',
          'Si escribís algo dirigido al bot («confirmalo», «decile», «cargalo») y tocás «Al cliente», la ventana pregunta antes: «Pasárselo al bot» o «Mandárselo al cliente así».',
          '«Ya no hace falta: cerrarla sin escribirle» la cierra sin mandarle nada al cliente.',
          'Lo que la caja contestó, el bot lo ve y no lo vuelve a preguntar. Si a la respuesta le falta un dato (por ejemplo el precio), pregunta una sola vez más por ese dato.',
          'Si el cliente insiste («¿me responden?»), la ventana dice «El cliente insiste» y vuelve a avisar. Si la charla está en pausa (la atiende una persona), no aparece «Al bot»: lo que contestes queda anotado en su charla y hay que pasárselo desde RESPONDE.',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Pedido sin cargar',
        puntos: [
          'Si el cliente dice que sí o habla de pagar («confirmo», «te transfiero», «pasame el alias», «ya te paso el comprobante») después de un resumen con precio, y a los 5 minutos el pedido no entró, suena en la caja la ventana «Pedido sin cargar», con la misma alarma de los pedidos. Pasa aunque la charla esté en pausa.',
          'La ventana dice qué escribió el cliente, el resumen que vio (productos, retiro o envío y total) y por qué pudo no haber entrado: la charla estaba en pausa, el resumen había vencido o el bot no lo tomó como un «sí».',
          '«Cargar el pedido» lo carga con ese resumen y al cliente le llega la confirmación de siempre, con su código, como si lo hubiera cargado el bot. Si desde el resumen cambió un precio o falta la dirección del envío, la ventana lo dice y hay que cargarlo a mano desde Pedidos.',
          'También suena, con el título «Pagó y no está cargado», cuando alguien manda el comprobante de una compra y no hay ningún pedido. Dice cuánto pagó, si transfirió de más o de menos, qué está comprando y qué falta saber. «Pasar a pedido» abre su charla para revisarlo y crearlo.',
          'El alias no se pasa mientras el pedido no esté armado: si lo piden antes, el bot contesta que les llega cuando esté listo y pregunta lo que falta (si retira o quiere envío, y a nombre de quién).',
          'El bot arma el pedido con el nombre del cliente (13/12/2026): el que dijo, el de su ficha o el de su WhatsApp. Si no tiene ninguno, el resumen termina en «¿A nombre de quién lo anoto?» en vez de «¿Lo confirmo?», y lo que contesta lo confirma. Un «sí» sin el nombre no arma el pedido: el bot se lo vuelve a preguntar en una línea.',
          '«No hace falta: cerrarlo sin cargar» es para cuando el cliente no quería comprar o ya se resolvió por otro lado. Si el pedido entra solo o alguien lo carga a mano, la ventana se va sola.',
        ],
      },
      {
        tipo: 'ojo',
        puntos: [
          'Todo lo que el bot cotiza sale de la lista de precios del sistema. Si un precio está mal en el sistema, el bot lo va a repetir mal.',
          'Las picadas se arman cuando las piden: el bot las ofrece, las cotiza y carga el pedido aunque no tengan stock, sin preguntarle a la caja. Lo que el cliente pide distinto (sin roquefort, sin un fiambre) va en las notas del pedido. Su stock no se mueve: ni al vender, ni al entregar, ni con la carga del Crack. La «picada chica» es la Combo Picada Box.',
          'Cada picada dice para cuántas personas es: pican 3 con la Combo Picada Box, 6 con la Picada ODB XL y 8 con la XXL. Sale en las tarjetas y en los mensajes del bot, en el resumen del pedido y en la tienda. Si el cliente dice cuántos son y la que eligió no alcanza, el bot le avisa una vez y respeta lo que decida. La Picada Solo quesos y las Picada San Valentín todavía no tienen ese dato y no muestran nada: para cargarlo o cambiarlo, pedíselo a MetoGroup.',
          'Las conversaciones se ven en RESPONDE (menú Clientes): es la app con la línea real de WhatsApp, donde se contesta, se pausa o se devuelve al bot cada charla y se dejan notas y mensajes programados. Las campañas por listas están en Difusiones. Para probar el bot sin escribirle a un cliente está Probar el bot (ojo: los pedidos que confirmes ahí son reales). Ahí se ve también la tarjeta roja que le llegaría al cliente (resumen, precios o pedido) con su epígrafe.',
          'Pausar el bot en UNA charla: abrila y tocá el botón de pausa (rojo). Desde ese momento el bot no contesta nada en esa conversación —ni un acuse—, los mensajes del cliente siguen entrando al hilo y la atendés vos, desde el panel o desde el teléfono. Cuando terminaste, "Devolver al bot". Contestar desde el panel también pausa la charla sola. El interruptor de arriba ("Pausar en todas") apaga la línea entera.',
          'Para apagar el bot en TODA la línea: en RESPONDE, arriba, "Pausar en todas" (y "Encender en todas" para volver). Para una sola charla, con la pausa de esa charla.',
        ],
      },
      {
        tipo: 'ojo',
        titulo: 'Si hay más de un número de WhatsApp',
        puntos: [
          'Cada número (por ejemplo, la línea general y la de otro sector del local) atiende con el mismo bot y la misma configuración: alias y CBU, a quién se derivan los pagos y las consultas, la información vigente y las reglas. Lo único propio de cada uno es el número.',
          'A cada cliente se le contesta por el número al que escribió. Si el mismo cliente escribe a los dos, son dos charlas distintas.',
          'Los avisos a administración (pagos, consultas, pedidos nuevos o sin cargar) siguen llegando por el número de siempre y dicen de qué línea es la charla: "WhatsApp: Línea …". En la campanita, cada aviso muestra su línea.',
          'En RESPONDE y en Difusiones hay una tarjeta por número, cada una con su "Pausar esta línea": apaga el bot SOLO en ese número. Lo que contestás desde RESPONDE sale por el número de esa charla. En Difusiones se elige por qué número sale cada campaña, y en Probar el bot, qué línea probar.',
          'Si el WhatsApp de una línea se desvincula, su tarjeta lo dice en rojo y llega un aviso a la campanita con el nombre de la línea: hay que volver a escanear el QR con el teléfono de ese número.',
          'Pausar una charla en un número no la pausa en el otro, ni reactivarla. En el número nuevo la pausa se maneja desde el teléfono, desde el panel o desde RESPONDE dentro del panel; el interruptor de la app de RESPONDE por fuera del panel solo vale para el número de siempre.',
          'Para que administración confirme un pago o conteste una consulta, tiene que responder el aviso en el chat del número de siempre (el que manda los avisos). Lo que administración, reparto o compras le escriben al otro número no le llega a ningún cliente y el bot no les contesta. Tampoco se contestan entre sí los dos números de la casa.',
          'Al encender el bot en el número nuevo, las charlas que alguien venía atendiendo desde ese teléfono en las últimas 24 horas quedan en pausa: el bot no se mete en medio. Si el teléfono todavía no está vinculado, no se puede encender.',
        ],
      },
    ],
  },
];

export const SECCIONES: Seccion[] = [...ESCRITAS, ...SECCIONES_PANTALLAS];
