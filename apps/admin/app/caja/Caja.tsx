'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ResumenCierre } from '../ui/ResumenCierre';
import { Aviso, BarraInferior, Boton, BotonLink, Entrada, IconoCerrar, IconoOk, Modal, Selector, TextoClaro, unir, useConfirmar, FOCO, ROTULO } from '../ui/kit';
import { hora, pesos } from '../lib/formato';
import { coincideAproximado, terminosDeBusqueda } from '../lib/busqueda';
import MiTurno from './MiTurno';
import { AnularTicket } from './AnularTicket';
import {
  ESPERA_MS, borrarVenta, discosDelNavegador, guardarVenta, mandarGuardadas, quePaso, traerColaVieja, ventasSinMandar,
  type Disco, type Respuesta, type Resultado, type VentaGuardada,
} from './ventas-sin-mandar';
import { NotasTicket, type NotaTicket } from './NotasTicket';
import { cuentaDePedidos, EVENTO_CUENTA, type CuentaPedidos } from '../ui/AvisoPedidoNuevo';
import { cuantos } from '../lib/texto-claro';
import {
  aPesos, ajustarDolares, billetesSugeridos, cobroEnDolares, comoDolares, deCuando, dolaresQueAlcanzan, textoUsd, vueltoDeDolares,
  type DolarCaja,
} from '../lib/dolares';

type Producto = {
  imagenUrl: string | null;
  sku: string;
  nombre: string;
  precio: number | null;
  precioMayorista?: number | null;
  // pagando en efectivo o transferencia (bebidas con alcohol menos cerveza, 10%,
  // 22/10/2026): lo calcula la base, igual que al registrar la venta
  precioContado?: number | null;
  precioContadoMayorista?: number | null;
  precioLista: number | null;
  descuento: string | null;
  esAlcohol: boolean;
  codigosBarras: string[];
  codigo?: string | null; // código interno de ODB (lo que se escanea / imprime en la etiqueta)
  stock?: number | null; // stock en la sucursal de la caja (null = desconocido, <= 0 = sin stock)
  activo?: boolean; // false = dado de baja (se reconoce por código, no se vende)
  sinStockDesde?: string | null; // fecha del último egreso en la sucursal, si hoy no hay
  porPeso?: boolean; // se vende por kilo: la balanza manda gramos y el precio es $/kg
  plu?: string | null; // PLU de la balanza interna
  deBalanza?: boolean; // vino de una etiqueta de balanza
  cantidadBalanza?: number; // kilos o unidades que dice la etiqueta
};

// gondola: el precio que decía la góndola, con la autorización de un encargado atada a
// ese producto y a ese precio
type Renglon = Producto & { cantidad: number; gondola?: { precio: number; token: string; nombre: string } };

// Un cliente de la lista para elegir. Puede no tener DNI: los de cuenta corriente y
// las empresas vinieron del sistema anterior con su CUIT, y un mismo CUIT puede ser
// varias cuentas (3/12/2026). Por eso se elige por el id.
type OpcionCliente = { id: string; dni: string | null; cuit: string | null; nombre: string; domicilio?: string | null; ctaCte?: boolean };

const soloNumeros = (s: string) => (s || '').replace(/[\s.\-]/g, '');
// DNI (7-8) o CUIT (11), con o sin puntos y guiones
const esDocumento = (s: string) => /^\d{7,11}$/.test(soloNumeros(s));
const cuitLegible = (c: string) => (/^\d{11}$/.test(c) ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c);
type ClienteCrudo = {
  id: string | number; dni?: string | null; cuit?: string | null; nombre?: string | null; razon_social?: string | null;
  domicilio?: string | null; ctaCte?: boolean; cta_cte_habilitada?: boolean | null;
};
const aOpcion = (c: ClienteCrudo): OpcionCliente => ({
  id: String(c.id),
  dni: c.dni ?? null,
  cuit: c.cuit ?? null,
  nombre: c.razon_social ?? c.nombre ?? (c.cuit ? cuitLegible(c.cuit) : c.dni) ?? 'Sin nombre',
  domicilio: c.domicilio ?? null,
  ctaCte: c.ctaCte === true || c.cta_cte_habilitada === true,
});

type Cliente = {
  existe: boolean;
  id?: string;
  dni: string | null;
  nombre?: string;
  domicilio?: string | null;
  // varias cuentas con el mismo CUIT: el cajero elige
  opciones?: OpcionCliente[];
  razonSocial?: string | null;
  cuit?: string | null;
  tipo?: string;
  compras?: number;
  ticketPromedio?: number;
  // cuenta corriente: saldo > 0 = el cliente DEBE
  ctaCte?: { habilitada: boolean; saldo: number; limite: number; disponible: number | null };
  // perfil de compra: aparece recién con 3 compras
  perfil?: {
    compras: number; gastado: number; ticketPromedio: number;
    cadaCuantosDias: number | null; diasDesdeUltima: number | null;
    rubros: { rubro: string; pct: number }[];
    habituales: { sku: string; nombre: string; veces: number }[];
  } | null;
  faltanParaPerfil?: number;
};

// en dólares (3/12/2026): usd = los dólares que entrega el cliente; cotizacion_id = la lectura del
// blue de Ámbito que mostró la caja (la base pone la cotización y el vuelto). cotizacion y vuelto,
// solo para el papel.
type Pago = { medio: string; monto: number; terminal?: string; usd?: number; cotizacion_id?: string; cotizacion?: number; vuelto?: number };

type SesionCaja = { sesionId: string; cajaId: string; cajaNombre: string; abiertaEn?: string };

type CajaInfo = {
  id: string;
  nombre: string;
  sucursal?: { id: string; nombre: string } | null;
  sesionAbierta?: { id: string; monto_inicial: number; abierta_en: string; usuario?: { nombre: string } } | null;
};

type TicketData = {
  numero?: string; // "FB 0001-00001234" (si hay comprobante emitido)
  etiqueta: string; // "Factura B" | "Remito" | "Ticket"
  fecha: string;
  items: { cantidad: number; nombre: string; precioUnitario: number; total: number }[];
  total: number;
  descuento: number;
  pagos: Pago[];
  vuelto: number | null;
  dni?: string;
  offline?: boolean;
  // copia de un ticket ya impreso (falló la impresora, el cliente pidió otro)
  reimpresion?: { hora: string; vez?: number };
};

type Estacionado = {
  id: string;
  etiqueta: string;
  carrito: Renglon[];
  dni: string;
  clienteId?: string;
  comprobante: TipoComprobante;
  ts: number;
};

const norm = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const MEDIOS = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'mercadopago', label: 'MP QR' },
  { id: 'tarjeta', label: 'Tarjeta' },
  // en el local se acepta transferencia (pedido de Leandro, 22/10/2026: hacía falta
  // para la prueba en paralelo y la caja no la tenía; la base ya la aceptaba)
  { id: 'transferencia', label: 'Transferencia' },
  // el cliente paga con dólares en billete: la caja lo pasa a pesos con el blue de Ámbito (3/12/2026)
  { id: 'dolares', label: 'Dólares' },
  { id: 'cta_cte', label: 'Cta. cte.' },
  // Lo que se vende por PedidosYa queda aparte de todo lo demás: en el turno, en
  // el cierre y en Ventas › Medios de pago (Leandro, 3/12/2026: «que en caja se
  // pueda discriminar todas las op de pedidos ya es suficiente»). La base ya lo
  // aceptaba (pagos_medio_valido) y los pedidos de PedidosYa entregados ya lo usaban.
  { id: 'pedidosya', label: 'PedidosYa' },
];
const MEDIO_LABEL: Record<string, string> = Object.fromEntries(MEDIOS.map((m) => [m.id, m.label]));

// Lo PRIMERO que define el cajero: qué comprobante emite (pedido del dueño).
// 1 sola razón social por local → NO hay selector de emisor.
const COMPROBANTES = [
  { id: 'B', label: 'B', desc: 'Consumidor final' },
  { id: 'A', label: 'A', desc: 'Resp. inscripto' },
  { id: 'R', label: 'R', desc: 'Remito' },
] as const;
type TipoComprobante = (typeof COMPROBANTES)[number]['id'];

const ETIQUETA_COMP: Record<TipoComprobante, string> = { A: 'Factura A', B: 'Factura B', R: 'Remito' };

const TERMINAL_LABEL: Record<string, string> = { getnet: 'Getnet', clover: 'Clover' };

const NOTA_MEDIO: Record<string, string> = {
  mercadopago: 'Al cobrar, el importe se manda al QR de la caja y la venta se registra cuando MP confirma el pago',
  tarjeta: 'Cobrá en el posnet',
  transferencia: 'El cliente transfiere a la cuenta del local: verificá que llegó antes de entregar',
  cta_cte: 'Se carga a la cuenta corriente del cliente',
  pedidosya: 'Lo cobra PedidosYa: no entra plata a la caja',
  dolares: 'Al dólar blue de Ámbito (venta). El vuelto se da en pesos.',
};

// ---- persistencia local (la caja tiene que sobrevivir a un F5 y a un corte de internet) ----
const LS = {
  sesion: 'odb_caja_sesion',
  carrito: 'odb_caja_carrito',
  estacionados: 'odb_caja_estacionados',
  autoprint: 'odb_caja_autoprint',
  dolar: 'odb_caja_dolar', // la última cotización: sirve también sin conexión
};
const leerLS = <T,>(k: string, def: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
};
const escribirLS = (k: string, v: unknown) => {
  try {
    if (v == null || (Array.isArray(v) && v.length === 0)) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

const fmtNumero = (c: { tipo: string; punto_venta: number; numero: number }) =>
  `${c.tipo} ${String(c.punto_venta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}`;

// ---- presentación: ¿la pantalla es de escritorio (lg, 1024 px)? ----
// En el celular y la tableta, Cobrar va en la barra fija de abajo
// (<BarraInferior>); en escritorio queda el botón grande al pie de la columna
// derecha. La barra se monta solo en pantallas chicas: si no, escondería el
// botón "Esto está mal" también en la caja de escritorio.
const CONSULTA_ANCHA = '(min-width: 1024px)';
const suscribirAncho = (avisar: () => void) => {
  const m = window.matchMedia(CONSULTA_ANCHA);
  m.addEventListener('change', avisar);
  return () => m.removeEventListener('change', avisar);
};
const leerAncho = () => window.matchMedia(CONSULTA_ANCHA).matches;
const anchoEnServidor = () => false;

// Íconos de línea de la cabecera de la caja (en el celular van solos, sin texto)
function IconoCaja({ d, className = 'size-5' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
const ICONO = {
  imprimir: 'M7 9V4h10v5M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v6H7z',
  efectivo: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM6.5 10v4M17.5 10v4',
  turno: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  stock: 'M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9',
  devolucion: 'M9 14l-5-5 5-5M4 9h11a5 5 0 010 10h-3',
  candado: 'M7 11V7a5 5 0 0110 0v4M6 11h12v9H6z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  pedidos: 'M6 7h12l-1 13H7zM9 7a3 3 0 016 0',
  pausa: 'M9 6v12M15 6v12',
};

// Botón de la cabecera negra (sobre oscuro: foco blanco hacia adentro, que no
// lo corta el scroll de la fila)
const BOTON_CABECERA =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm transition-colors hover:bg-white/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 sm:min-h-10';

/** De la Caja a Pedidos, con cuántos hay abiertos en la sucursal (rojo si alguno está sin tomar). */
function SalidaPedidos({ cuenta, className }: { cuenta: CuentaPedidos | null; className?: string }) {
  const n = cuenta?.enCurso ?? 0;
  return (
    <Link href="/pedidos" className={unir(BOTON_CABECERA, 'bg-white/15 font-semibold text-white', className)}
      aria-label={n ? `Pedidos: ${n} en curso${cuenta?.sinTomar ? `, ${cuenta.sinTomar} sin tomar` : ''}` : 'Pedidos'}>
      <IconoCaja d={ICONO.pedidos} />
      Pedidos
      {n > 0 && (
        <span className={unir('importe -mr-1 rounded-full px-1.5 text-xs font-bold leading-5', cuenta?.sinTomar ? 'bg-marca text-white' : 'bg-white text-tinta')}>{n}</span>
      )}
    </Link>
  );
}

export function Caja({ sucursales }: { sucursales: { id: string; nombre: string; terminales_tarjeta?: string[] }[] }) {
  const [sucursalId, setSucursalId] = useState(sucursales[0]?.id ?? '');
  // cuántos pedidos tiene abiertos la sucursal: lo publica la ventana «Llegó un pedido»
  const [cuentaPedidos, setCuentaPedidos] = useState<CuentaPedidos | null>(null);
  useEffect(() => {
    setCuentaPedidos(cuentaDePedidos());
    const oir = (e: Event) => setCuentaPedidos((e as CustomEvent<CuentaPedidos>).detail);
    window.addEventListener(EVENTO_CUENTA, oir);
    return () => window.removeEventListener(EVENTO_CUENTA, oir);
  }, []);
  // MODO PRUEBA (22/10/2026, provisorio): cobrando en paralelo con el sistema
  // viejo, que es el que factura. La venta se registra (arqueo y stock) pero no
  // va a ARCA. Lo decide el servidor. Leandro: «sacá la caja normal, dejá solo
  // el modo prueba» → está prendido en las dos sucursales y la caja no tiene
  // botón para apagarlo (se apaga desde la base cuando arranque la operación real).
  const [modoPrueba, setModoPrueba] = useState<Record<string, boolean>>({});
  const enPrueba = modoPrueba[sucursalId] === true;
  useEffect(() => {
    let vivo = true;
    const leer = () => fetch('/api/caja?recurso=modo-prueba', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: Record<string, boolean>) => { if (vivo && d && typeof d === 'object' && !('message' in d)) setModoPrueba(d); })
      .catch(() => {});
    void leer();
    const t = setInterval(leer, 60_000); // si el dueño lo cambia desde otra caja
    return () => { vivo = false; clearInterval(t); };
  }, []);
  // confirmaciones con el diseño del panel (en lugar de confirm/prompt)
  const { confirmar, pedirTexto, dialogo } = useConfirmar();
  const pantallaAncha = useSyncExternalStore(suscribirAncho, leerAncho, anchoEnServidor);
  const sucursalNombre = sucursales.find((s) => s.id === sucursalId)?.nombre ?? 'esta sucursal';
  const fechaCorta = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
  const haceDias = (iso?: string | null) => { if (!iso) return ''; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
  const textoSinStock = (p: Producto) => `sin stock en ${sucursalNombre}${p.sinStockDesde ? ` · se terminó el ${fechaCorta(p.sinStockDesde)} (${haceDias(p.sinStockDesde)})` : ''}`;
  // Sant Thomas tiene DOS posnet (Getnet y Clover): la tarjeta se elige por terminal
  const [terminal, setTerminal] = useState<string | undefined>(undefined);
  const terminales = sucursales.find((s) => s.id === sucursalId)?.terminales_tarjeta ?? [];
  const medios = useMemo(
    () =>
      MEDIOS.flatMap((m) => {
        if (m.id !== 'tarjeta') return [{ ...m, terminal: undefined as string | undefined }];
        if (terminales.length <= 1) return [{ ...m, terminal: terminales[0] }];
        return terminales.map((t) => ({ id: 'tarjeta', label: `Tarjeta ${TERMINAL_LABEL[t] ?? t}`, terminal: t }));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sucursalId],
  );
  const [comprobante, setComprobante] = useState<TipoComprobante>('B');
  const [busqueda, setBusqueda] = useState('');
  // '6*' (o '6x') antes de escanear: el próximo producto entra con esa cantidad
  const [multiplicador, setMultiplicador] = useState<number | null>(null);
  // código escaneado que el sistema no conoce: se busca el producto por nombre y se vincula
  const [codigoPendiente, setCodigoPendiente] = useState<string | null>(null);
  // "C" + cantidad + Enter: la cantidad va al ÚLTIMO producto escaneado (o al próximo si no hay)
  const [ultimoSku, setUltimoSku] = useState<string | null>(null);
  const modoCantidad = /^[cC]\d{0,3}$/.test(busqueda.trim());
  const cantidadTecleada = modoCantidad && busqueda.trim().length > 1 ? Number(busqueda.trim().slice(1)) : null;
  const [resultados, setResultados] = useState<Producto[]>([]);
  const [carrito, setCarrito] = useState<Renglon[]>([]);
  const [dni, setDni] = useState('');
  const [sinDni, setSinDni] = useState(false); // el cliente no quiso darlo: no se vuelve a preguntar en esta venta
  // alta del WhatsApp del cliente: sin teléfono y sin permiso no hay a quién
  // difundir, y este es el único momento en que la persona está enfrente
  const [waTel, setWaTel] = useState('');
  const [waGuardando, setWaGuardando] = useState(false);
  // pago a cuenta: el cajero lo TOMA pero no lo aplica; queda pendiente de que
  // el dueño lo apruebe en "Cobros a ingresar"
  const [cobro, setCobro] = useState<null | { monto: string; medio: string; nota: string; mandando: boolean; listo: boolean; error: string }>(null);
  const [waHecho, setWaHecho] = useState<'alta' | 'baja' | null>(null);
  const [clientes, setClientes] = useState<OpcionCliente[]>([]); // autocompletar por nombre, DNI o CUIT
  const busquedaClienteRef = useRef(0); // la respuesta vieja no pisa a la nueva
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [receptorCuit, setReceptorCuit] = useState('');
  const [receptorNombre, setReceptorNombre] = useState('');
  const [medio, setMedio] = useState('efectivo');
  const [mayorista, setMayorista] = useState(false); // venta a precio mayorista
  // "Mi turno": la cajera ve lo que lleva vendido sin salir de la caja (F7)
  const [verTurno, setVerTurno] = useState(false);
  const [pagos, setPagos] = useState<Pago[]>([]); // vacío = "todo con `medio`" (camino rápido)
  const [dividido, setDividido] = useState(false);
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const [pagaCon, setPagaCon] = useState('');
  // cobro en dólares: cuántos dólares entrega el cliente y el blue de Ámbito que usa la caja
  const [pagaUsd, setPagaUsd] = useState('');
  const [dolar, setDolar] = useState<DolarCaja | null>(null);
  const [verDolar, setVerDolar] = useState(false);
  const [dolarDias, setDolarDias] = useState<{ dia: string; compra: number; venta: number }[] | null>(null);
  const [actualizandoDolar, setActualizandoDolar] = useState(false);
  // cierre: los dólares del turno (para pedir que se cuenten) y los contados
  const [dolaresTurno, setDolaresTurno] = useState<number | null>(null);
  const [usdBuf, setUsdBuf] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [catalogoLocal, setCatalogoLocal] = useState<any[]>([]);
  // teclado numérico: qué edita ('linea' cantidad, 'pago' monto, o pagaCon)
  const [foco, setFoco] = useState<{ tipo: 'linea'; sku: string } | { tipo: 'pago'; idx: number } | null>(null);
  const [cantBuf, setCantBuf] = useState('');
  // kilos de un renglón por peso mientras se escriben (se aplican con Enter o al salir)
  const [pesoTexto, setPesoTexto] = useState<{ sku: string; texto: string } | null>(null);
  const [hidratado, setHidratado] = useState(false);

  // sesión de caja (línea de caja = caja física con su sesión y arqueo)
  const [sesion, setSesion] = useState<SesionCaja | null>(null);
  const [cajas, setCajas] = useState<CajaInfo[]>([]);
  const [modalCaja, setModalCaja] = useState<'abrir' | 'cerrar' | null>(null);
  const [montoBuf, setMontoBuf] = useState('');
  const [sesionCerradaId, setSesionCerradaId] = useState<string | null>(null); // para la planilla final
  const [cajaElegida, setCajaElegida] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const [arqueo, setArqueo] = useState<{ esperado: number; contado: number; diferencia: number } | null>(null);

  // descuento autorizado, movimientos de efectivo y devoluciones
  const [descuento, setDescuento] = useState<{ monto: number; autorizacionToken: string; nombre: string } | null>(null);
  const [modalExtra, setModalExtra] = useState<'descuento' | 'movimiento' | 'devolucion' | null>(null);
  const [pinBuf, setPinBuf] = useState('');
  const [descBuf, setDescBuf] = useState('');
  const [movTipo, setMovTipo] = useState<'ingreso' | 'egreso'>('egreso');
  const [movMonto, setMovMonto] = useState('');
  const [movMotivo, setMovMotivo] = useState('');
  // LA CAJA NUNCA QUEDA EN NEGATIVO (Leandro, 3/12/2026: «no tienen que poder hacer retiros si la
  // caja esta en 0»): lo que hay en efectivo en el turno, para no retirar de más. null = no se sabe.
  const [efectivoCaja, setEfectivoCaja] = useState<number | null>(null);
  const [devVentas, setDevVentas] = useState<any[]>([]);
  const [devVenta, setDevVenta] = useState<any | null>(null);
  const [devolver, setDevolver] = useState<Record<string, number>>({});
  // devolución pedida a distancia (sin supervisor en el local): se sigue hasta que la aprueban o rechazan
  type DevPedido = { id: string; monto: number; estado: 'pendiente' | 'aprobada' | 'rechazada' | 'error'; respuesta?: string | null; resueltaPor?: string | null; resultado?: any; error?: string | null; avisados?: string[] };
  const [devPedido, setDevPedido] = useState<DevPedido | null>(null);
  const [devMedio, setDevMedio] = useState<'efectivo' | 'mercadopago' | 'otro'>('efectivo');
  // Lo que se cobró por PedidosYa lo devuelve PedidosYa: la caja no propone
  // sacar efectivo (3/12/2026).
  const cobradaPorPedidosYa = (v: any) => (v?.pagos ?? []).length > 0 && (v.pagos as any[]).every((p) => p.medio === 'pedidosya');
  function elegirParaDevolver(v: any) {
    setDevVenta(v);
    setDevolver({});
    if (cobradaPorPedidosYa(v)) setDevMedio('otro');
  }
  const [procesando, setProcesando] = useState(false);

  // tickets estacionados + cola offline + impresión
  const [estacionados, setEstacionados] = useState<Estacionado[]>([]);
  // lo que el servidor todavía no confirmó: ver ventas-sin-mandar.ts
  const [cola, setCola] = useState<VentaGuardada[]>([]);
  const [verCola, setVerCola] = useState(false);
  const [anulando, setAnulando] = useState<{ id: string; total: number } | null>(null);
  const [turnoClave, setTurnoClave] = useState(0); // Mi turno se relee después de anular
  const [gondola, setGondola] = useState<{ sku: string; nombre: string; precio: string; pin: string; error: string } | null>(null);
  const [mandandoCola, setMandandoCola] = useState(false);
  const discosRef = useRef<Disco[]>([]);
  // el número del último intento que quedó en duda sin poder guardarse: si el ticket no
  // cambió, se repite el mismo y el servidor no la registra dos veces
  const enDudaRef = useRef<{ ventaId: string; firma: string } | null>(null);
  const mandandoRef = useRef<Promise<{ registradas: number; cortada: boolean }> | null>(null);
  const [ticket, setTicket] = useState<TicketData | null>(null); // lo que se imprime
  const [autoPrint, setAutoPrint] = useState(true);
  const [ultima, setUltima] = useState<{ ventaId: string; ticket: TicketData } | null>(null);
  // «Nota» de la última venta: escrita o en audio, sin salir de la caja (5/11/2026)
  const [notaUltima, setNotaUltima] = useState<{ ventaId: string; notas: NotaTicket[] } | null>(null);
  const [sinRed, setSinRed] = useState(false);

  // consulta de stock por sucursal (ambas sucursales, para responderle al cliente)
  const [modalStock, setModalStock] = useState(false);
  const [stockQ, setStockQ] = useState('');
  const [stockRes, setStockRes] = useState<{ sku: string; nombre: string; total: number; sucursales: { sucursal: string; cantidad: number }[] }[]>([]);
  const [stockBuscando, setStockBuscando] = useState(false);
  const stockDebRef = useRef<any>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const dniRef = useRef<HTMLInputElement>(null);
  const debRef = useRef<any>(null);
  const debCliRef = useRef<any>(null);
  const seqRef = useRef(0);
  const cobrarRef = useRef<() => void>(() => {});
  const imprimirRef = useRef<TicketData | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [carrito.length]);

  // ---- hidratación: carrito, estacionados, cola y preferencias sobreviven al F5 ----
  useEffect(() => {
    setCarrito(leerLS<Renglon[]>(LS.carrito, []));
    setEstacionados(leerLS<Estacionado[]>(LS.estacionados, []));
    discosRef.current = discosDelNavegador();
    // que el navegador no borre estas ventas si le falta lugar
    void navigator.storage?.persist?.().catch(() => false);
    void traerColaVieja(discosRef.current, window.localStorage).catch(() => {}).then(() => releerCola());
    setAutoPrint(leerLS<boolean>(LS.autoprint, true));
    setSesion(leerLS<SesionCaja | null>(LS.sesion, null));
    setHidratado(true);
  }, []);
  useEffect(() => { if (hidratado) escribirLS(LS.carrito, carrito); }, [carrito, hidratado]);
  useEffect(() => { if (hidratado) escribirLS(LS.estacionados, estacionados); }, [estacionados, hidratado]);
  useEffect(() => { if (hidratado) escribirLS(LS.autoprint, autoPrint); }, [autoPrint, hidratado]);
  useEffect(() => { if (hidratado) escribirLS(LS.sesion, sesion); }, [sesion, hidratado]);

  // ---- sesión de caja: valida la guardada contra el servidor / pide apertura ----
  async function cargarCajas() {
    try {
      const r = await fetch('/api/caja?recurso=cajas');
      if (!r.ok) return;
      const data: CajaInfo[] = await r.json();
      setCajas(data);
      const guardada = leerLS<SesionCaja | null>(LS.sesion, null);
      if (guardada) {
        // ¿la sesión guardada sigue abierta en el servidor?
        const caja = data.find((c) => c.id === guardada.cajaId);
        if (caja?.sesionAbierta?.id === guardada.sesionId) return; // vigente
        setSesion(null); // la cerraron desde otro lado
      }
      if (!leerLS<SesionCaja | null>(LS.sesion, null)) setModalCaja('abrir');
      if (data[0]) setCajaElegida((prev) => prev || data[0].id);
    } catch {
      // sin red: se puede vender igual (cola offline); la sesión guardada vale
    }
  }
  useEffect(() => {
    if (hidratado) cargarCajas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidratado]);

  async function abrirCaja() {
    const caja = cajas.find((c) => c.id === cajaElegida);
    if (!caja) return;
    // si la caja ya tiene una sesión abierta (p.ej. la abrió el turno anterior), se retoma
    if (caja.sesionAbierta) {
      setSesion({ sesionId: caja.sesionAbierta.id, cajaId: caja.id, cajaNombre: caja.nombre, abiertaEn: caja.sesionAbierta.abierta_en });
      setModalCaja(null);
      return;
    }
    const monto = Number(montoBuf);
    if (!(monto >= 0)) return;
    try {
      const r = await fetch('/api/caja', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'abrir', cajaId: caja.id, montoInicial: monto }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo abrir la caja');
      setSesion({ sesionId: d.sesionId, cajaId: caja.id, cajaNombre: caja.nombre });
      setModalCaja(null);
      setMontoBuf('');
      setEstado(null);
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudo abrir la caja' });
    }
  }

  // ---- EL DÓLAR BLUE DE ÁMBITO (3/12/2026) ----
  // La caja muestra la última lectura y la usa para cobrar en dólares. Si quedó vieja (la API no
  // pudo leer Ámbito en la última hora), pide leerla de nuevo una vez y lo avisa en pantalla.
  useEffect(() => {
    setDolar(leerLS<DolarCaja | null>(LS.dolar, null));
    let vivo = true;
    let pedidaOtraVez = false;
    const traer = async () => {
      try {
        const r = await fetch('/api/caja?recurso=dolar', { cache: 'no-store' });
        const d = await r.json().catch(() => null);
        if (!vivo || !r.ok || d?.dolar === undefined) return;
        setDolar(d.dolar ?? null);
        escribirLS(LS.dolar, d.dolar ?? null);
        if (d.dolar?.vieja && !pedidaOtraVez) {
          pedidaOtraVez = true;
          const a = await fetch('/api/caja', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'dolar-actualizar' }) });
          const da = await a.json().catch(() => null);
          if (vivo && a.ok && da?.dolar) { setDolar(da.dolar); escribirLS(LS.dolar, da.dolar); }
        }
      } catch {}
    };
    void traer();
    const id = setInterval(traer, 10 * 60 * 1000);
    const alVolver = () => { if (document.visibilityState === 'visible') void traer(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { vivo = false; clearInterval(id); document.removeEventListener('visibilitychange', alVolver); };
  }, []);

  async function abrirVerDolar() {
    setVerDolar(true);
    setDolarDias(null);
    try {
      const r = await fetch('/api/caja?recurso=dolar-dias&dias=7', { cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (r.ok && Array.isArray(d)) setDolarDias(d);
    } catch {}
  }
  async function actualizarDolarAhora() {
    setActualizandoDolar(true);
    try {
      const r = await fetch('/api/caja', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'dolar-actualizar' }) });
      const d = await r.json().catch(() => null);
      if (r.ok && d?.dolar) { setDolar(d.dolar); escribirLS(LS.dolar, d.dolar); }
      if (r.ok && (d?.estado === 'sin_respuesta' || d?.estado === 'descartada')) {
        setEstado({ tipo: 'error', texto: 'Ámbito no contestó: sigue la última cotización que hubo.' });
      }
    } catch {}
    setActualizandoDolar(false);
  }

  // Cerrar: si en el turno entraron dólares, se piden contados aparte
  function abrirCierre() {
    setModalCaja('cerrar');
    setMontoBuf('');
    setUsdBuf('');
    setDolaresTurno(null);
    if (!sesion) return;
    fetch(`/api/caja?recurso=turno-resumen&sesionId=${encodeURIComponent(sesion.sesionId)}`, { cache: 'no-store' })
      .then(async (r) => { const d = await r.json().catch(() => null); if (r.ok && d) setDolaresTurno(Number(d.dolares) || 0); })
      .catch(() => {});
  }

  async function cerrarCaja() {
    if (!sesion || cerrando) return;
    const contado = Number(montoBuf);
    if (!(contado >= 0)) return;
    setCerrando(true);
    try {
      // Primero se manda lo que falte: el arqueo tiene que contar todas las ventas.
      // Las que el servidor ya guardó y no pudo registrar no traban el cierre.
      await vaciarCola(true);
      const faltan = (await ventasSinMandar(discosRef.current)).filter((v) => !v.recibida && v.body?.sesionCajaId === sesion.sesionId);
      if (faltan.length) {
        throw new Error(`Todavía no se puede cerrar: ${faltan.length === 1 ? 'hay 1 venta sin mandar' : `hay ${faltan.length} ventas sin mandar`}. Están guardadas en esta computadora y se mandan solas cuando vuelva la conexión.`);
      }
      const r = await fetch('/api/caja', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'cerrar', sesionId: sesion.sesionId, montoCierre: contado,
          // los dólares del cajón se cuentan aparte (3/12/2026)
          ...(usdBuf !== '' || (dolaresTurno ?? 0) > 0 ? { dolaresContados: Number(usdBuf) || 0 } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo cerrar la caja');
      setArqueo({ esperado: Number(d.esperado ?? 0), contado: Number(d.contado ?? contado), diferencia: Number(d.diferencia ?? 0) });
      setUsdBuf('');
      setDolaresTurno(null);
      setSesionCerradaId(sesion.sesionId);
      setSesion(null);
      setMontoBuf('');
      cargarCajas();
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudo cerrar la caja' });
    }
    setCerrando(false);
  }

  // ---- catálogo local para búsqueda instantánea, con copia en DISCO ----
  // La copia en localStorage es lo que permite que la caja siga vendiendo con
  // el internet cortado: si la página se recarga durante el corte, el service
  // worker sirve la pantalla y el catálogo (productos, códigos y precios) sale
  // de acá. Cuando hay red, se pisa con la versión fresca del servidor.
  useEffect(() => {
    try {
      const guardado = localStorage.getItem('odb_caja_catalogo');
      if (guardado) {
        const { items } = JSON.parse(guardado);
        if (Array.isArray(items) && items.length) {
          setCatalogoLocal(items.map((p: any) => ({ ...p, _n: norm(p.nombre) })));
        }
      }
    } catch { /* copia rota o inexistente: se sigue con la de red */ }
    fetch('/api/pos-catalogo')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        const items = d.items ?? [];
        if (!items.length) return;
        setCatalogoLocal(items.map((p: any) => ({ ...p, _n: norm(p.nombre) })));
        try {
          localStorage.setItem('odb_caja_catalogo', JSON.stringify({ ts: Date.now(), items }));
        } catch { /* catálogo muy grande para el disco de este navegador: sin copia, todo sigue igual */ }
      })
      .catch(() => {});
  }, []);

  // La bandera de "sin red" también escucha al navegador, que se entera antes
  // que nosotros: así el cartel y el candado de medios aparecen al instante.
  useEffect(() => {
    const off = () => setSinRed(true);
    const on = () => setSinRed(false);
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => { window.removeEventListener('offline', off); window.removeEventListener('online', on); };
  }, []);

  // Sin red: la misma regla que la búsqueda del servidor (lib/busqueda.ts):
  // todas las palabras en cualquier orden, sin tildes ni plurales; si no hay
  // nada, con errores de tipeo.
  function filtrarLocal(t: string): Producto[] {
    const terminos = terminosDeBusqueda(t);
    const low = t.toLowerCase();
    const exactos = catalogoLocal.filter((p) =>
      p.codigo === t ||
      (terminos.length > 0 && terminos.every((w) => p._n?.includes(w))) ||
      p.sku?.toLowerCase().startsWith(low) ||
      (p.codigosBarras ?? []).some((c: string) => c.includes(t)),
    );
    if (exactos.length) return exactos.slice(0, 8);
    return catalogoLocal.filter((p) => coincideAproximado(p._n, t)).slice(0, 8);
  }

  // precio efectivo del renglón: mayorista si la venta es mayorista y el producto
  // tiene precio en esa lista; si no, el minorista. El server recalcula igual.
  // Pagando en efectivo o transferencia, las bebidas con alcohol (menos cerveza)
  // van con 10% (22/10/2026). La base decide por el medio del pago más grande:
  // la caja usa el mismo criterio para que el total coincida.
  const medioDelPrecio = dividido && pagos.length
    ? pagos.reduce((a, b) => (Number(b.monto) > Number(a.monto) ? b : a)).medio
    : medio;
  // los dólares en billete son contado: mismo precio que en efectivo (la base hace lo mismo)
  const esContado = medioDelPrecio === 'efectivo' || medioDelPrecio === 'transferencia' || medioDelPrecio === 'dolares';
  const precioNormal = (r: Renglon | Producto) => {
    const conMayorista = mayorista && r.precioMayorista != null;
    const contado = conMayorista ? r.precioContadoMayorista : r.precioContado;
    if (esContado && contado != null) return Number(contado) || 0;
    return Number(conMayorista ? r.precioMayorista : r.precio) || 0;
  };
  // el más bajo de los dos, igual que la base
  const precioDe = (r: Renglon | Producto) => {
    const g = 'gondola' in r ? r.gondola : undefined;
    return g ? Math.min(precioNormal(r), g.precio) : precioNormal(r);
  };
  const conDescuentoContado = (r: Renglon | Producto) =>
    esContado && ((mayorista && r.precioMayorista != null) ? r.precioContadoMayorista : r.precioContado) != null;

  // El total cobrable se recalcula también en el servidor: esto es solo display
  const total = carrito.reduce((s, r) => s + precioDe(r) * r.cantidad, 0);
  const unidades = carrito.reduce((s, r) => s + r.cantidad, 0);
  const subtotalLista = carrito.reduce(
    (s, r) => s + (Number(r.precioLista ?? r.precio) || 0) * r.cantidad,
    0,
  );
  const pagaConN = Number(pagaCon) || 0;

  // total a cobrar: display menos el descuento autorizado (el servidor lo revalida)
  const totalFinal = Math.max(0, Math.round((total - (descuento?.monto ?? 0)) * 100) / 100);

  // pagos efectivos a enviar: divididos, o todo con el medio activo
  const pagaUsdN = Number(pagaUsd) || 0;
  const pagosVenta: Pago[] = useMemo(() => {
    // dividido: el pago en dólares cubre lo que dejan los otros, hasta lo que valen sus dólares
    if (dividido) return ajustarDolares(pagos, totalFinal, dolar);
    if (medio === 'dolares') return [{ medio: 'dolares', monto: totalFinal, usd: pagaUsdN, ...(dolar ? { cotizacion_id: dolar.id } : {}) }];
    return [{ medio, monto: totalFinal, ...(medio === 'tarjeta' && terminal ? { terminal } : {}) }];
  }, [dividido, pagos, medio, totalFinal, terminal, pagaUsdN, dolar]);
  const pagado = pagosVenta.reduce((s, p) => s + p.monto, 0);
  const restante = Math.round((totalFinal - pagado) * 100) / 100;
  const esEfectivoSimple = !dividido && medio === 'efectivo';
  const esDolaresSimple = !dividido && medio === 'dolares';
  const vuelto = esEfectivoSimple && pagaConN > 0 ? pagaConN - totalFinal : null;
  // con dólares: lo que cubren, el vuelto en pesos (sale del cajón) y lo que falta
  const cobroUsd = esDolaresSimple && dolar && pagaUsdN > 0 ? cobroEnDolares(totalFinal, pagaUsdN, dolar.valor) : null;
  const vueltoUsd = vueltoDeDolares(pagosVenta, dolar);
  const hayDolares = pagosVenta.some((p) => p.medio === 'dolares');
  const usaCtaCte = pagosVenta.some((p) => p.medio === 'cta_cte' && p.monto > 0);

  // Cuenta corriente y Factura A necesitan identificar al cliente (CUIT / cuenta).
  const requiereCliente = comprobante === 'A' || usaCtaCte;
  const clienteIdentificado = comprobante === 'A'
    ? receptorCuit.trim().length >= 8
    : (!!cliente?.existe || esDocumento(dni));
  const faltaCliente = requiereCliente && !clienteIdentificado;

  // Suma un habitual del perfil con un toque. Se busca el producto por su SKU
  // para llevarlo con el precio y el stock del momento: el perfil dice QUÉ
  // lleva, nunca a qué precio lo llevó la vez pasada.
  async function agregarPorSku(sku: string) {
    try {
      const res = await fetch(`/api/pos-buscar?q=${encodeURIComponent(sku)}&sucursal=${encodeURIComponent(sucursalId)}`);
      if (!res.ok) return;
      const items = (await res.json()).items ?? [];
      const p = items.find((x: any) => x.sku === sku) ?? items[0];
      if (p) agregar(p);
      else setEstado({ tipo: 'error', texto: 'Ese producto ya no está disponible' });
    } catch {
      setEstado({ tipo: 'error', texto: 'No pude agregarlo, buscalo a mano' });
    }
  }

  const esCodigoBalanza = (t: string) => /^2\d{12}$/.test(t.trim());
  // largo de un código de barras completo: EAN-8, UPC-A, EAN-13 y DUN-14
  const esBarrasCompleto = (t: string) => /^(\d{8}|\d{12,14})$/.test(t.trim());
  // Peso escrito a mano (23/10/2026: la etiqueta del pan entró con 0,001 kg y no se
  // podía corregir). Con coma o punto son kilos («0,350»); un número entero de 10 o
  // más son gramos («350»); menos de 10, kilos («2» = 2 kg).
  const leerPeso = (texto: string): number | null => {
    const t = texto.trim().replace(',', '.');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    let v = Number(t);
    if (!Number.isFinite(v) || v <= 0) return null;
    if (!t.includes('.') && v >= 10) v = v / 1000;
    v = Math.round(v * 1000) / 1000;
    return v >= 0.001 && v <= 999 ? v : null;
  };
  const kilos = (n: number) => n.toFixed(3).replace('.', ',');

  function agregar(p: Producto, cantidadFija?: number) {
    if (p.activo === false) {
      setEstado({ tipo: 'error', texto: `"${p.nombre}" está dado de baja: se reconoce pero no se vende. Avisá a backoffice si hay que reactivarlo.` });
      setBusqueda(''); setResultados([]);
      return;
    }
    if (p.precio == null) {
      setEstado({ tipo: 'error', texto: `"${p.nombre}" no tiene precio cargado — no se puede vender` });
      setBusqueda(''); setResultados([]);
      return;
    }
    const cant = cantidadFija ?? multiplicador ?? 1;
    setUltimoSku(p.sku);
    setCarrito((c) => {
      const existente = c.find((r) => r.sku === p.sku);
      if (existente) {
        // por peso: dos etiquetas del mismo producto suman kilos (0,290 + 0,415)
        const suma = existente.porPeso ? Math.round((existente.cantidad + cant) * 1000) / 1000 : Math.min(999, existente.cantidad + cant);
        return c.map((r) => (r.sku === p.sku ? { ...r, cantidad: suma } : r));
      }
      return [...c, { ...p, cantidad: cant }];
    });
    const sinStock = p.stock != null && p.stock <= 0;
    if (sinStock) setEstado({ tipo: 'ok', texto: `${p.nombre}: ${textoSinStock(p)}. Si lo tenés en la mano, cobralo: queda en el informe de administración.` });
    else if (cantidadFija != null && p.porPeso) setEstado({ tipo: 'ok', texto: `⚖ ${p.nombre}: ${cantidadFija.toFixed(3).replace('.', ',')} kg a ${pesos(p.precio)} el kilo = ${pesos((p.precio ?? 0) * cantidadFija)}` });
    else if (cantidadFija != null && cantidadFija !== 1) setEstado({ tipo: 'ok', texto: `${cantidadFija} × ${p.nombre} (etiqueta de balanza)` });
    else if (multiplicador) setEstado({ tipo: 'ok', texto: `×${multiplicador} · ${p.nombre}` });
    else setEstado(null);
    setMultiplicador(null);
    setCodigoPendiente(null);
    setBusqueda('');
    setResultados([]);
  }

  // Un código que el sistema no conoce: la cajera busca el producto por nombre
  // y lo vincula acá mismo. La próxima vez, el escaneo lo encuentra solo.
  async function vincularCodigo(p: Producto) {
    const codigo = codigoPendiente;
    if (!codigo) return;
    try {
      const esPlu = codigo.startsWith('PLU:');
      const cuerpo = esPlu
        ? { sku: p.sku, codigo: codigo.slice(4).split('|')[0], tipo: 'plu', porPeso: codigo.endsWith('|kg') }
        : { sku: p.sku, codigo };
      const r = await fetch('/api/pos-vincular', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setEstado({ tipo: 'error', texto: d.message ?? 'No se pudo vincular el código' }); return; }
      if (esPlu) {
        const plu = codigo.slice(4).split('|')[0]; const porPeso = codigo.endsWith('|kg');
        const valor = Number(codigo.split('|')[1] ?? '1') || 1;
        setCatalogoLocal((c) => c.map((x) => (x.sku === p.sku ? { ...x, plu, porPeso } : x)));
        agregar({ ...p, plu, porPeso }, porPeso ? Math.round(valor) / 1000 : Math.max(1, Math.round(valor)));
        setEstado({ tipo: 'ok', texto: `✓ PLU ${plu} vinculado a ${p.nombre}${porPeso ? ' (se vende por peso)' : ''}. La próxima etiqueta entra sola.` });
        return;
      }
      setCatalogoLocal((c) => c.map((x) => (x.sku === p.sku ? { ...x, codigosBarras: [...(x.codigosBarras ?? []), codigo] } : x)));
      agregar({ ...p, codigosBarras: [...(p.codigosBarras ?? []), codigo] });
      setEstado({ tipo: 'ok', texto: `✓ Código ${codigo} vinculado a ${p.nombre}. La próxima vez entra solo.` });
    } catch { setEstado({ tipo: 'error', texto: 'No se pudo vincular el código (revisá la conexión)' }); }
  }

  // C → modo cantidad: el buscador queda con "c", el último renglón queda
  // seleccionado (así el teclado numérico en pantalla también lo edita) y
  // "c10" + Enter pone 10 unidades. Sin producto escaneado, arma el próximo.
  function entrarModoCantidad() {
    setBusqueda('c');
    setResultados([]);
    if (ultimoSku && carrito.some((r) => r.sku === ultimoSku)) { setFoco({ tipo: 'linea', sku: ultimoSku }); setCantBuf(''); }
    setEstado(null);
    inputRef.current?.focus();
  }
  function aplicarCantidad(n: number) {
    const cant = Math.max(1, Math.min(999, Math.round(n)));
    const linea = ultimoSku ? carrito.find((r) => r.sku === ultimoSku) : null;
    if (linea) {
      if (linea.porPeso) {
        // por peso: «c350» = 350 gramos, «c2» = 2 kilos (misma regla que el casillero)
        const kg = leerPeso(String(n));
        if (kg == null) setEstado({ tipo: 'error', texto: `Peso no válido para ${linea.nombre}: escribí los gramos (c350)` });
        else {
          setCarrito((c) => c.map((r) => (r.sku === linea.sku ? { ...r, cantidad: kg } : r)));
          setEstado({ tipo: 'ok', texto: `⚖ ${linea.nombre}: ${kilos(kg)} kg = ${pesos(precioDe(linea) * kg)}` });
        }
      } else {
        setCarrito((c) => c.map((r) => (r.sku === linea.sku ? { ...r, cantidad: cant } : r)));
        setEstado({ tipo: 'ok', texto: `${linea.nombre}: ${cant} unidades` });
      }
    } else {
      setMultiplicador(cant);
      setEstado({ tipo: 'ok', texto: `×${cant} para el próximo producto que escanees` });
    }
    setFoco(null); setCantBuf('');
    setBusqueda('');
    inputRef.current?.focus();
  }

  // "6*" → los próximos productos escaneados entran de a 6. También "6*7791234567890"
  // todo junto (cantidad, asterisco, código). Devuelve true si el texto era eso.
  function tomarMultiplicador(texto: string): boolean {
    const t = texto.trim();
    const solo = /^(\d{1,3})\s*[*xX×]$/.exec(t);
    if (solo) {
      const n = Math.max(1, Math.min(999, Number(solo[1])));
      setMultiplicador(n);
      setBusqueda('');
      setResultados([]);
      setEstado({ tipo: 'ok', texto: `×${n} para el próximo producto que escanees` });
      return true;
    }
    const junto = /^(\d{1,3})\s*[*xX×]\s*([A-Za-z0-9-]{3,20})$/.exec(t);
    if (junto) {
      const n = Math.max(1, Math.min(999, Number(junto[1])));
      setMultiplicador(n);
      setTimeout(() => escanearRef.current?.(junto[2]), 0); // con el multiplicador ya seteado
      setBusqueda('');
      return true;
    }
    return false;
  }

  function onBuscar(termino: string) {
    setBusqueda(termino);
    setEstado(null);
    if (debRef.current) clearTimeout(debRef.current);
    const t = termino.trim();
    if (/^[cC]\d{0,3}$/.test(t)) {
      // recién entra en modo cantidad: seleccionar el último renglón
      if (t.length === 1 && ultimoSku && carrito.some((r) => r.sku === ultimoSku)) { setFoco({ tipo: 'linea', sku: ultimoSku }); setCantBuf(''); }
      setResultados([]);
      return;
    }
    if (t.length < 2) { setResultados([]); return; }
    if (esCodigoBalanza(t)) { ejecutar(t, true); return; }
    // Mientras se tipea, entra solo un código de barras COMPLETO (EAN-8, UPC,
    // EAN-13, DUN-14) que coincide exacto. Error grave del 22/10/2026: la pistola
    // tipea de a un dígito y con «7790» (el principio de casi todo código
    // argentino) ya entraba el Café Starbucks Verona, cuyo código interno es 7790.
    // Un código interno corto se agrega con Enter.
    if (esBarrasCompleto(t)) {
      const ex = catalogoLocal.find((p) => (p.codigosBarras ?? []).includes(t));
      if (ex) { agregar(ex); return; }
    }
    const locales = filtrarLocal(t);
    setResultados(locales);
    // Siempre refinamos contra el server: trae el stock por sucursal para marcar en rojo lo agotado.
    debRef.current = setTimeout(() => ejecutar(t, false), 170);
  }

  async function ejecutar(t: string, esEnter: boolean) {
    const seq = ++seqRef.current;
    setBuscando(true);
    try {
      const res = await fetch(`/api/pos-buscar?q=${encodeURIComponent(t)}&sucursal=${encodeURIComponent(sucursalId)}`);
      const j: any = res.ok ? await res.json() : {};
      const datos: Producto[] = j.items ?? [];
      if (seq !== seqRef.current) return;
      if (j.balanza) {
        // etiqueta de balanza: el producto entra con la cantidad de la etiqueta
        const it = datos[0];
        if (it) { agregar(it, it.cantidadBalanza ?? 1); return; }
        const gramos = Number(j.balanza.valor) >= 100; // 290 = gramos; 1 = unidades
        setCodigoPendiente(`PLU:${j.balanza.plu}|${j.balanza.valor}${gramos ? '|kg' : ''}`);
        setEstado({ tipo: 'error', texto: `Etiqueta de balanza con PLU ${j.balanza.plu}: el sistema no lo tiene vinculado. Buscá el producto por nombre y tocá «Vincular PLU ${j.balanza.plu}» en el resultado.` });
        setResultados([]);
        return;
      }
      // un número va SOLO por coincidencia exacta (código de barras, código interno
      // o sku): nunca «el único resultado» de una búsqueda parecida. Sin Enter, solo
      // un código de barras completo; un código corto a medio tipear no agrega nada.
      const esNumero = /^\d+$/.test(t);
      const esCodigo = esNumero && (esEnter || esBarrasCompleto(t));
      if (esCodigo || esEnter) {
        const exacto = datos.find((p) => p.codigo === t || p.sku === t || (p.codigosBarras ?? []).includes(t))
          ?? (!esNumero && datos.length === 1 ? datos[0] : null);
        if (exacto) { agregar(exacto); return; }
        if (esCodigo) {
          setCodigoPendiente(t);
          setEstado({ tipo: 'error', texto: `Código ${t}: el sistema no lo tiene vinculado a ningún producto. Buscá el producto por nombre y tocá «Vincular este código» en el resultado.` });
          setResultados([]);
          return;
        }
      }
      setResultados(datos);
    } catch {
      if (seq === seqRef.current) setEstado({ tipo: 'error', texto: 'No se pudo buscar (revisá la conexión)' });
    } finally {
      if (seq === seqRef.current) setBuscando(false);
    }
  }

  function onKeyBuscar(e: React.KeyboardEvent) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (debRef.current) clearTimeout(debRef.current);
    const t = busqueda.trim();
    const mc = /^[cC](\d*)$/.exec(t);
    if (mc) {
      if (!mc[1]) { // "C" solo + Enter: ir al casillero de cantidad del último renglón
        const el = document.querySelector<HTMLInputElement>(`input[data-cantidad-de="${ultimoSku ?? ''}"]`);
        setBusqueda(''); if (el) { el.focus(); el.select(); } else if (!ultimoSku) setEstado({ tipo: 'error', texto: 'Escaneá un producto y después C + cantidad' });
        return;
      }
      if (mc[1].length <= 3) { aplicarCantidad(Number(mc[1])); return; }
      setBusqueda(''); escanear(mc[1]); return; // la pistola tipeó el código después de la c
    }
    if (tomarMultiplicador(t)) return;
    if (esCodigoBalanza(t)) { ejecutar(t, true); return; }
    const ex = catalogoLocal.find((p) => p.codigo === t || p.sku === t || (p.codigosBarras ?? []).includes(t));
    if (ex) { agregar(ex); return; }
    // un número (escaneado o tipeado) va SOLO por coincidencia exacta: si no, el
    // Enter agregaba el primer resultado en pantalla aunque no tuviera nada que ver
    if (/^\d+$/.test(t)) { ejecutar(t, true); return; }
    if (resultados[0]) { agregar(resultados[0]); return; }
    if (t.length >= 1) ejecutar(t, true);
  }

  // Escaneo de un código venga de donde venga el foco (la pistola tipea rápido
  // y termina en Enter; el listener global de abajo la captura aunque el
  // buscador no esté enfocado). Agrega directo si lo tiene el catálogo local,
  // si no lo busca en el server.
  function escanear(codigo: string) {
    const t = codigo.trim();
    if (!t) return;
    if (tomarMultiplicador(t)) return;
    setBusqueda('');
    if (esCodigoBalanza(t)) { ejecutar(t, true); inputRef.current?.focus(); return; }
    const ex = catalogoLocal.find((p) => p.codigo === t || p.sku === t || (p.codigosBarras ?? []).includes(t));
    if (ex) { agregar(ex); return; }
    ejecutar(t, true);
    inputRef.current?.focus();
  }

  function cambiarCantidad(sku: string, delta: number) {
    setCarrito((c) =>
      c
        .map((r) => (r.sku === sku ? { ...r, cantidad: r.cantidad + delta } : r))
        .filter((r) => r.cantidad > 0),
    );
  }
  function quitar(sku: string) {
    setCarrito((c) => c.filter((r) => r.sku !== sku));
    if (foco?.tipo === 'linea' && foco.sku === sku) setFoco(null);
  }

  function confirmarPeso(r: Renglon) {
    const texto = pesoTexto?.sku === r.sku ? pesoTexto.texto : null;
    setPesoTexto(null);
    if (texto == null || texto.trim() === kilos(r.cantidad)) return;
    const kg = leerPeso(texto);
    if (kg == null) {
      setEstado({ tipo: 'error', texto: `Peso no válido para ${r.nombre}: escribí los gramos (350) o los kilos con coma (0,350)` });
      return;
    }
    setCarrito((c) => c.map((x) => (x.sku === r.sku ? { ...x, cantidad: kg } : x)));
    setEstado({ tipo: 'ok', texto: `⚖ ${r.nombre}: ${kilos(kg)} kg = ${pesos(precioDe(r) * kg)}` });
  }

  // ---- teclado numérico en pantalla (cantidad de línea, monto de pago o efectivo) ----
  function seleccionarLinea(sku: string) {
    setFoco((f) => (f?.tipo === 'linea' && f.sku === sku ? null : { tipo: 'linea', sku }));
    setCantBuf('');
  }
  function tecla(k: string) {
    const apply = (cur: string) => (k === 'C' ? '' : k === '⌫' ? cur.slice(0, -1) : cur === '0' ? k : cur + k);
    if (foco?.tipo === 'linea') {
      const nb = apply(cantBuf);
      setCantBuf(nb);
      const n = Number(nb);
      // por peso, los números del teclado son gramos: 3-5-0 = 0,350 kg (antes ponía 350 kilos)
      setCarrito((c) => c.map((r) => (r.sku === foco.sku
        ? { ...r, cantidad: nb === '' ? r.cantidad : r.porPeso ? Math.max(0.001, Math.min(999, (n || 1) / 1000)) : Math.max(1, Math.min(999, n || 1)) }
        : r)));
    } else if (foco?.tipo === 'pago') {
      const nb = apply(cantBuf);
      setCantBuf(nb);
      // en el pago en dólares se teclean los DÓLARES que entrega; los pesos salen solos
      setPagos((ps) => ps.map((p, i) => (i !== foco.idx ? p
        : p.medio === 'dolares' ? { ...p, usd: Number(nb) || 0, monto: dolar ? aPesos(Number(nb) || 0, dolar.valor) : 0 }
        : { ...p, monto: Number(nb) || 0 })));
    } else if (medio === 'dolares' && !dividido) {
      setPagaUsd((p) => apply(p));
    } else {
      setPagaCon((p) => apply(p));
    }
  }
  function sumarCash(n: number) { setFoco(null); setPagaCon((p) => String((Number(p) || 0) + n)); }

  // ---- pagos divididos ----
  function activarDividido() {
    setDividido(true);
    if (medio === 'dolares') {
      // lo que ya dijo que entrega en dólares queda como primer pago; el resto, por otro medio
      const usd = pagaUsdN || (dolar ? dolaresQueAlcanzan(totalFinal, dolar.valor) : 0);
      setPagos([{ medio: 'dolares', usd, monto: dolar ? aPesos(usd, dolar.valor) : 0 }]);
    } else {
      setPagos([{ medio, monto: totalFinal, ...(medio === 'tarjeta' && terminal ? { terminal } : {}) }]);
    }
    setPagaCon('');
    setPagaUsd('');
    setFoco(null);
  }
  function agregarPago(m: { id: string; terminal?: string }) {
    if (m.id === 'dolares') {
      if (!dolar) { setEstado({ tipo: 'error', texto: 'Todavía no hay cotización del dólar: no se puede cobrar en dólares.' }); return; }
      const ya = pagos.findIndex((p) => p.medio === 'dolares');
      if (ya >= 0) { setFoco({ tipo: 'pago', idx: ya }); setCantBuf(''); return; } // uno solo: se corrige ése
    }
    setPagos((ps) => {
      const falta = Math.max(0, Math.round((totalFinal - ajustarDolares(ps, totalFinal, dolar).reduce((s, p) => s + p.monto, 0)) * 100) / 100);
      const usd = m.id === 'dolares' && dolar ? dolaresQueAlcanzan(falta, dolar.valor) : 0;
      const nuevos = [...ps, m.id === 'dolares' && dolar
        ? { medio: 'dolares', usd, monto: aPesos(usd, dolar.valor) }
        : { medio: m.id, monto: falta, ...(m.terminal ? { terminal: m.terminal } : {}) }];
      setFoco({ tipo: 'pago', idx: nuevos.length - 1 });
      setCantBuf('');
      return nuevos;
    });
  }
  function quitarPago(idx: number) {
    setPagos((ps) => ps.filter((_, i) => i !== idx));
    setFoco(null);
  }
  function salirDividido() {
    setDividido(false);
    setPagos([]);
    setFoco(null);
  }

  // ---- cliente: por nombre, DNI o CUIT (autocompletar) ----
  // 3/12/2026 (Leandro: «cuando pongo el cuit de los clientes de odb no me los trae»):
  // la lista dejaba afuera a los que no tienen DNI (770 de los 1.084 con CUIT: casi
  // todas las cuentas corrientes) y con números no buscaba nada. Ahora busca también
  // por DNI o CUIT desde el 5.º número y muestra a todos.
  function onCambioCliente(v: string) {
    setDni(v);
    setCliente(null);
    if (debCliRef.current) clearTimeout(debCliRef.current);
    const t = v.trim();
    const numeros = soloNumeros(t);
    const esNumero = /^\d+$/.test(numeros);
    const turno = ++busquedaClienteRef.current;
    if (esNumero ? numeros.length < 5 : t.length < 3) { setClientes([]); return; }
    debCliRef.current = setTimeout(async () => {
      try {
        const r = await fetch(`/api/buscar-cliente?q=${encodeURIComponent(esNumero ? numeros : t)}`);
        if (!r.ok || turno !== busquedaClienteRef.current) return;
        const d = await r.json();
        const lista = (Array.isArray(d) ? d : d.clientes ?? d.items ?? [])
          .filter((c: any) => c?.id)
          .slice(0, 8)
          .map(aOpcion);
        if (turno === busquedaClienteRef.current) setClientes(lista);
      } catch {}
    }, 250);
  }

  // Enter en el campo del cliente: con una sola opción en la lista, es ésa; con un
  // nombre y varias opciones, se elige de la lista; con un DNI o CUIT, se busca.
  function enterCliente() {
    if (clientes.length === 1) { buscarCliente(clientes[0]); return; }
    if (clientes.length > 1 && !esDocumento(dni)) return;
    buscarCliente();
  }

  // ---- consulta de stock en ambas sucursales ----
  function abrirStock() {
    setModalStock(true);
    setStockQ('');
    setStockRes([]);
    setTimeout(() => stockInputRef.current?.focus(), 50);
  }
  function onBuscarStock(q: string) {
    setStockQ(q);
    if (stockDebRef.current) clearTimeout(stockDebRef.current);
    const t = q.trim();
    if (t.length < 2) { setStockRes([]); return; }
    // primero mira el catálogo ya precargado (instantáneo); si el término no está
    // ahí igual consulta al server para traer el detalle por sucursal
    stockDebRef.current = setTimeout(async () => {
      setStockBuscando(true);
      try {
        const r = await fetch(`/api/pos-stock?q=${encodeURIComponent(t)}`);
        if (r.ok) setStockRes((await r.json()).items ?? []);
      } catch {}
      setStockBuscando(false);
    }, 200);
  }

  // Identifica al cliente: el elegido de la lista va por su id (tenga DNI o no); lo
  // escrito, por DNI o CUIT. Si el CUIT es de varias cuentas, vuelven para elegir.
  async function buscarCliente(elegido?: string | (Partial<OpcionCliente> & { id: string })) {
    const op = typeof elegido === 'object' ? elegido : null;
    const d = (typeof elegido === 'string' ? elegido : dni).trim();
    if (!op && !d) return;
    busquedaClienteRef.current++; // lo que estaba en camino ya no sirve
    if (debCliRef.current) clearTimeout(debCliRef.current);
    setClientes([]);
    if (op && (op.dni || op.cuit)) setDni(op.dni || op.cuit || '');
    else if (typeof elegido === 'string') setDni(elegido);
    try {
      const res = await fetch(op ? `/api/cliente?id=${encodeURIComponent(op.id)}` : `/api/cliente?dni=${encodeURIComponent(d)}`);
      if (res.ok) {
        const c = await res.json();
        if (!c?.existe && Array.isArray(c?.opciones) && c.opciones.length) {
          setCliente(null);
          setClientes(c.opciones.map(aOpcion));
          return;
        }
        setCliente(c);
        setWaTel(c?.telefono ?? '');
        setWaHecho(c?.aceptaMarketing ? 'alta' : null);
      }
    } catch {}
  }

  // Factura A con el cliente identificado: el CUIT y la razón social salen de su ficha
  // (lo que ya se escribió a mano no se pisa)
  useEffect(() => {
    if (comprobante !== 'A' || !cliente?.existe) return;
    const cuit = cliente.cuit ? soloNumeros(cliente.cuit) : '';
    if (cuit) setReceptorCuit((v) => (v.trim() ? v : cuit));
    const nombre = cliente.razonSocial ?? cliente.nombre ?? '';
    if (nombre) setReceptorNombre((v) => (v.trim() ? v : nombre));
  }, [cliente, comprobante]);

  // Factura A: al completar el CUIT del receptor se busca al cliente con ese CUIT
  function onCambioReceptorCuit(v: string) {
    const limpio = v.replace(/[^\d-]/g, '');
    setReceptorCuit(limpio);
    const cuit = soloNumeros(limpio);
    if (cuit.length === 11 && soloNumeros(cliente?.cuit ?? '') !== cuit) buscarCliente(cuit);
  }

  // Toma un pago a cuenta. NO baja la deuda: crea el cobro pendiente y le avisa
  // al dueño. El cajero solo necesita saber que quedó registrado.
  async function tomarCobro() {
    if (!cobro || cobro.mandando || !cliente?.existe) return;
    const monto = Number(cobro.monto);
    if (!Number.isFinite(monto) || monto <= 0) { setCobro({ ...cobro, error: 'Poné el monto que dejó el cliente' }); return; }
    setCobro({ ...cobro, mandando: true, error: '' });
    try {
      const r = await fetch('/api/cobranzas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clienteId: (cliente as any).id, monto, medio: cobro.medio, nota: cobro.nota.trim() || undefined }),
      });
      const d = await r.json();
      if (!r.ok) { setCobro({ ...cobro, mandando: false, error: d?.message ?? 'No se pudo registrar' }); return; }
      setCobro({ ...cobro, mandando: false, listo: true, error: '' });
    } catch {
      setCobro({ ...cobro, mandando: false, error: 'Sin conexión: probá de nuevo' });
    }
  }

  // Guarda teléfono + permiso. Un toque, sin sacar al cajero de la venta.
  async function guardarWhatsapp(acepta: boolean) {
    const d = (cliente?.dni ?? dni).trim();
    const clienteId = cliente?.existe ? cliente.id : undefined;
    if ((!d && !clienteId) || waGuardando) return;
    setWaGuardando(true);
    try {
      const res = await fetch('/api/cliente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: d, clienteId, telefono: acepta ? waTel : undefined, acepta }),
      });
      const j = await res.json();
      if (!res.ok) { setEstado({ tipo: 'error', texto: j?.message ?? 'No pude guardar el contacto' }); return; }
      setWaHecho(acepta ? 'alta' : 'baja');
      setCliente((c: any) => (c ? { ...c, telefono: j.telefono ?? c.telefono, aceptaMarketing: acepta } : c));
    } catch {
      setEstado({ tipo: 'error', texto: 'No pude guardar el contacto' });
    } finally {
      setWaGuardando(false);
    }
  }

  // ---- estacionar / retomar tickets (multi-cliente en la misma línea de caja) ----
  function estacionar() {
    if (!carrito.length) return;
    const et: Estacionado = {
      id: crypto.randomUUID(),
      etiqueta: cliente?.razonSocial || cliente?.nombre || (dni.trim() ? `DNI ${dni.trim()}` : new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })),
      carrito,
      dni,
      clienteId: cliente?.existe ? cliente.id : undefined,
      comprobante,
      ts: Date.now(),
    };
    setEstacionados((e) => [...e, et]);
    limpiarVenta();
    setEstado({ tipo: 'ok', texto: `⏸ Ticket estacionado (${et.etiqueta}) — retomalo desde la barra de arriba` });
  }
  function retomar(id: string) {
    const et = estacionados.find((e) => e.id === id);
    if (!et) return;
    if (carrito.length) {
      setEstado({ tipo: 'error', texto: 'Estacioná o cobrá el ticket actual antes de retomar otro' });
      return;
    }
    setCarrito(et.carrito);
    setDni(et.dni);
    setComprobante(et.comprobante);
    setEstacionados((e) => e.filter((x) => x.id !== id));
    if (et.clienteId) buscarCliente({ id: et.clienteId });
    else if (et.dni) buscarCliente(et.dni);
  }

  function limpiarVenta() {
    fijarCobroMP(null);
    setCarrito([]);
    setCliente(null);
    setClientes([]);
    setDni('');
    setSinDni(false); // al cliente siguiente se le pregunta de nuevo
    setReceptorCuit('');
    setReceptorNombre('');
    setPagaCon('');
    setPagaUsd('');
    setFoco(null);
    setDividido(false);
    setPagos([]);
    setDescuento(null);
    setMayorista(false);
    setComprobante('B');
    inputRef.current?.focus();
  }

  // PIN de supervisor: valida contra gerentes/dueños y devuelve un token de un
  // solo uso (no el usuarioId — así no se puede reusar la autorización)
  async function autorizarPin(pin: string): Promise<{ token: string; nombre: string }> {
    const r = await fetch('/api/caja', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'autorizar', pin }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message ?? 'PIN incorrecto');
    return d;
  }

  // PRECIO DE LA GÓNDOLA (Juan Pablo, 1/12/2026): se cobra ése, con el PIN de un encargado
  async function aplicarGondola() {
    if (!gondola) return;
    const r = carrito.find((x) => x.sku === gondola.sku);
    if (!r) { setGondola(null); return; }
    const precio = Number(gondola.precio.replace(/\./g, '').replace(',', '.'));
    if (!(precio > 0)) { setGondola({ ...gondola, error: 'Poné el precio que dice la góndola' }); return; }
    if (precio >= precioNormal(r)) { setGondola({ ...gondola, error: `Ya se cobra ${pesos(precioNormal(r))}, que no es más caro` }); return; }
    if (!gondola.pin.trim()) { setGondola({ ...gondola, error: 'Falta el PIN del encargado' }); return; }
    setProcesando(true);
    try {
      const res = await fetch('/api/caja', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'autorizar-encargado', pin: gondola.pin.trim(), para: 'precio_gondola', datos: { sku: r.sku, precio } }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(typeof d?.message === 'string' ? d.message : 'No se pudo autorizar');
      const final = Math.round(precio * 100) / 100;
      setCarrito((c) => c.map((x) => (x.sku === r.sku ? { ...x, gondola: { precio: final, token: d.token, nombre: d.nombre } } : x)));
      setGondola(null);
      setEstado({ tipo: 'ok', texto: `${r.nombre}: se cobra ${pesos(final)}, el precio de la góndola. Autorizó ${d.nombre}.` });
    } catch (e) {
      setGondola((g) => (g ? { ...g, pin: '', error: e instanceof Error ? e.message : 'No se pudo autorizar' } : g));
    }
    setProcesando(false);
  }

  async function aplicarDescuento() {
    const monto = Number(descBuf);
    if (!(monto > 0)) { setEstado({ tipo: 'error', texto: 'Ingresá el monto del descuento' }); return; }
    if (monto >= total) { setEstado({ tipo: 'error', texto: 'El descuento no puede superar el total' }); return; }
    setProcesando(true);
    try {
      const aut = await autorizarPin(pinBuf);
      setDescuento({ monto, autorizacionToken: aut.token, nombre: aut.nombre });
      setModalExtra(null);
      setPinBuf(''); setDescBuf('');
      setEstado({ tipo: 'ok', texto: `Descuento de ${pesos(monto)} autorizado por ${aut.nombre}` });
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'PIN incorrecto' });
    }
    setProcesando(false);
  }

  function abrirMovimiento() {
    setModalExtra('movimiento'); setMovMonto(''); setMovMotivo(''); setEfectivoCaja(null);
    if (!sesion) return;
    fetch(`/api/caja?recurso=efectivo&sesionId=${encodeURIComponent(sesion.sesionId)}`, { cache: 'no-store' })
      .then(async (r) => { const d = await r.json().catch(() => null); if (r.ok && typeof d?.efectivo === 'number') setEfectivoCaja(d.efectivo); })
      .catch(() => null);
  }
  // un retiro no puede pasarse de lo que hay (la base igual lo frena)
  const retiroSinEfectivo = movTipo === 'egreso' && efectivoCaja !== null && (efectivoCaja <= 0 || Number(movMonto) > efectivoCaja);

  async function registrarMovimiento() {
    if (!sesion) return;
    const monto = Number(movMonto);
    if (!(monto > 0) || !movMotivo.trim()) {
      setEstado({ tipo: 'error', texto: 'Completá monto y motivo del movimiento' });
      return;
    }
    if (retiroSinEfectivo) return;
    setProcesando(true);
    try {
      const r = await fetch('/api/caja', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'movimiento', sesionId: sesion.sesionId, tipo: movTipo, monto, motivo: movMotivo.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo registrar');
      setModalExtra(null);
      setMovMonto(''); setMovMotivo('');
      setEstado({ tipo: 'ok', texto: `✓ ${movTipo === 'ingreso' ? 'Ingreso' : 'Retiro'} de ${pesos(monto)} registrado (entra al arqueo)` });
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudo registrar' });
    }
    setProcesando(false);
  }

  async function abrirDevolucion() {
    setModalExtra('devolucion');
    setDevVenta(null);
    setDevolver({});
    setPinBuf('');
    try {
      const r = await fetch('/api/ventas?dias=1&estado=completada&limite=15');
      if (r.ok) setDevVentas(await r.json());
    } catch { setDevVentas([]); }
  }

  // Devolución arrancando desde un ticket puntual (viene de "Mi turno"): evita
  // que la cajera tenga que buscarlo de nuevo en la lista de las últimas 24 h.
  async function abrirDevolucionDeVenta(ventaId: string) {
    setModalExtra('devolucion');
    setDevVenta(null);
    setDevolver({});
    setPinBuf('');
    try {
      const r = await fetch(`/api/ventas?dias=1&estado=completada&limite=300`);
      const lista = r.ok ? await r.json() : [];
      setDevVentas(lista);
      const v = (lista ?? []).find((x: any) => x.id === ventaId);
      if (v) elegirParaDevolver(v);
    } catch { setDevVentas([]); }
  }

  async function confirmarDevolucion() {
    if (!devVenta) return;
    const items = Object.entries(devolver)
      .filter(([, c]) => c > 0)
      .map(([sku, cantidad]) => ({ sku, cantidad }));
    if (!items.length) { setEstado({ tipo: 'error', texto: 'Elegí qué renglones se devuelven' }); return; }
    setProcesando(true);
    try {
      const aut = await autorizarPin(pinBuf);
      const r = await fetch('/api/devolver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ventaId: devVenta.id,
          items,
          reintegro: devMedio,
          sesionCajaId: sesion?.sesionId,
          autorizacionToken: aut.token,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo devolver');
      setModalExtra(null);
      setPinBuf('');
      const ncTxt = d.nc ? ` · ${fmtNumero(d.nc)}` : '';
      setEstado({ tipo: 'ok', texto: `✓ Devolución de ${pesos(d.monto)}${ncTxt} — stock repuesto${devMedio === 'efectivo' ? ' y egreso de caja registrado' : ''}.${d.mp ? (d.mp.estado === 'devuelto' ? ' La plata ya volvió por Mercado Pago.' : ' La plata todavía NO volvió por Mercado Pago: ya se avisó a los dueños. No la devuelvas en efectivo.') : ''}` });
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudo devolver' });
    }
    setProcesando(false);
  }

  // ---- devolución SIN supervisor presente: se pide a distancia ----
  // ANTES la devolución solo salía con el PIN tecleado en el mostrador: si el
  // supervisor no estaba, no había forma de avisarle y la nota de crédito no se
  // hacía (2026-09-08). AHORA la cajera pide la autorización; a los supervisores
  // les llega WhatsApp + campanita, aprueban desde /aprobaciones y el sistema
  // ejecuta la devolución (stock + NC + egreso) solo. La caja lo sigue acá.
  async function pedirAutorizacionDevolucion() {
    if (!devVenta) return;
    const items = Object.entries(devolver).filter(([, c]) => c > 0).map(([sku, cantidad]) => ({ sku, cantidad }));
    if (!items.length) { setEstado({ tipo: 'error', texto: 'Elegí qué renglones se devuelven' }); return; }
    setProcesando(true);
    try {
      const r = await fetch('/api/devolucion-pedir', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ventaId: devVenta.id, items, reintegro: devMedio, sesionCajaId: sesion?.sesionId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message ?? 'No se pudo pedir la autorización');
      setDevPedido({ id: d.id, monto: Number(d.monto), estado: 'pendiente', avisados: d.avisados });
      setModalExtra(null); setPinBuf('');
      setEstado({ tipo: 'ok', texto: `Pedido enviado: ${(d.avisados ?? []).join(', ') || 'los supervisores'} ya tienen el aviso. Podés seguir vendiendo.` });
    } catch (e) {
      setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudo pedir la autorización' });
    }
    setProcesando(false);
  }
  useEffect(() => {
    if (!devPedido || devPedido.estado !== 'pendiente') return;
    let vivo = true;
    const tick = async () => {
      try {
        const d = await fetch(`/api/devolucion-pedir?id=${encodeURIComponent(devPedido.id)}`, { cache: 'no-store' }).then((r) => r.json());
        if (!vivo || !d?.estado || d.estado === 'pendiente') return;
        setDevPedido((p) => (p ? { ...p, estado: d.estado, respuesta: d.respuesta, resueltaPor: d.resueltaPor, resultado: d.resultado, error: d.error } : p));
      } catch { /* sin red momentánea */ }
    };
    const t = setInterval(tick, 5000);
    return () => { vivo = false; clearInterval(t); };
  }, [devPedido]);

  // ---- impresión de ticket (térmica 80mm vía diálogo del navegador) ----
  // El diálogo de impresión se abre DESPUÉS de que el ticket quedó dibujado.
  // Con un setTimeout de 60 ms, en la PC de la caja salía la hoja en blanco
  // (2026-09-08): React todavía no había pintado #ticket-odb.
  const [pendienteImprimir, setPendienteImprimir] = useState(0);
  function imprimir(t: TicketData) {
    imprimirRef.current = t;
    setTicket(t);
    setPendienteImprimir((n) => n + 1);
  }
  useEffect(() => {
    if (!pendienteImprimir || !ticket) return;
    let vivo = true;
    const esperar = (intentos: number) => {
      const el = document.getElementById('ticket-odb');
      if (el && el.textContent && el.textContent.trim().length > 0) {
        requestAnimationFrame(() => requestAnimationFrame(() => { if (vivo) window.print(); }));
      } else if (intentos > 0) setTimeout(() => esperar(intentos - 1), 50);
      else window.print();
    };
    esperar(20);
    return () => { vivo = false; };
  }, [pendienteImprimir, ticket]);

  // REIMPRIMIR (Leandro, 5/11/2026: «por si falla la impresora»). Sale el
  // mismo ticket marcado REIMPRESIÓN y la API anota quién y cuándo. Si el
  // registro no responde (sin red, base sin migrar), se imprime igual: lo
  // urgente es que el cliente se lleve su ticket.
  async function reimprimir(ventaId: string, t: TicketData) {
    let vez: number | undefined;
    try {
      const r = await fetch('/api/venta-reimpresion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ventaId }),
        signal: AbortSignal.timeout(2500),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && Number(d?.veces) > 0) vez = Number(d.veces);
    } catch {}
    const ahora = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    imprimir({ ...t, offline: false, reimpresion: { hora: ahora, vez } });
  }

  // abre la nota de la última venta con las que ya tenga (si alguien anotó antes)
  async function abrirNotaUltima(ventaId: string) {
    setNotaUltima({ ventaId, notas: [] });
    try {
      const r = await fetch(`/api/venta-pagos?ventaId=${encodeURIComponent(ventaId)}`);
      const d = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(d?.notas)) setNotaUltima((n) => (n?.ventaId === ventaId ? { ventaId, notas: d.notas } : n));
    } catch {}
  }

  function armarTicket(base: { items: TicketData['items']; total: number; descuento: number }, extras: Partial<TicketData>): TicketData {
    return {
      etiqueta: enPrueba ? 'PRUEBA · NO VÁLIDO COMO FACTURA' : ETIQUETA_COMP[comprobante] ?? 'Ticket',
      fecha: new Date().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }),
      items: base.items,
      total: base.total,
      descuento: base.descuento,
      // en dólares, el papel dice cuántos dólares y a cuánto
      pagos: pagosVenta.map((p) => (p.medio === 'dolares' && dolar
        ? { ...p, cotizacion: dolar.valor, vuelto: Math.max(0, aPesos(p.usd ?? 0, dolar.valor) - p.monto) } : p)),
      vuelto: vuelto != null && vuelto > 0 ? vuelto : vueltoUsd > 0 ? vueltoUsd : null,
      dni: dni.trim() || undefined,
      ...extras,
    };
  }

  // ---- cobro (con cola offline idempotente) ----
  // ───────── Cobro con QR integrado de Mercado Pago (2026-09-08) ─────────
  // ANTES: "Cobrar" registraba la venta (y facturaba) al instante y el cliente
  // tenía que tipear el importe en el QR fijo. AHORA: primero se cobra. La caja
  // manda el importe exacto al QR de MP de esta caja, espera la aprobación y
  // recién entonces registra la venta e imprime. Cancelar = no se registra nada.
  type CobroMP = {
    id?: string;
    monto: number;
    estado: 'iniciando' | 'esperando' | 'aprobado' | 'omitido' | 'sin_qr' | 'error';
    qr?: string | null;
    mpPaymentId?: string;
    aviso?: string;
    error?: string;
    opcionesQR?: { id: string; nombre: string; externalId: string | null }[];
  };
  const [cobroMP, setCobroMP] = useState<CobroMP | null>(null);
  const cobroMPRef = useRef<CobroMP | null>(null);
  function fijarCobroMP(v: CobroMP | null) {
    cobroMPRef.current = v; // el ref se actualiza en el acto: cobrar() lo lee en la misma llamada
    setCobroMP(v);
  }
  async function pedirMP(body: Record<string, unknown>) {
    const r = await fetch('/api/mp-cobro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return { ok: r.ok, d };
  }
  function textoError(d: any, porDefecto: string): string {
    const m = d?.message;
    if (typeof m === 'string') return m;
    if (m && typeof m.message === 'string') return m.message;
    return porDefecto;
  }
  async function iniciarCobroMP(monto: number) {
    if (!sesion) {
      setEstado({ tipo: 'error', texto: 'Abrí la caja antes de cobrar con Mercado Pago' });
      return;
    }
    fijarCobroMP({ monto, estado: 'iniciando' });
    const detalle = `${carrito.length} artículo${carrito.length === 1 ? '' : 's'} · ${sesion.cajaNombre}`;
    const { ok, d } = await pedirMP({ accion: 'iniciar', cajaId: sesion.cajaId, monto, detalle });
    if (ok) {
      fijarCobroMP({ id: d.cobroId, monto, estado: 'esperando', qr: d.qr ?? null });
      return;
    }
    const codigo = d?.codigo ?? d?.message?.codigo;
    if (codigo === 'sin_qr') {
      const l = await fetch(`/api/mp-cobro?cajas=1&sucursalId=${encodeURIComponent(sucursalId)}`).then((x) => x.json()).catch(() => ({}));
      fijarCobroMP({ monto, estado: 'sin_qr', opcionesQR: l?.cajas ?? [] });
      return;
    }
    if (codigo === 'sin_mp') {
      // sucursal sin Mercado Pago integrado: se registra como siempre
      fijarCobroMP({ monto, estado: 'omitido' });
      void cobrar();
      return;
    }
    fijarCobroMP({ monto, estado: 'error', error: textoError(d, 'Mercado Pago no respondió') });
  }
  async function vincularQR(posId: string) {
    if (!sesion) return;
    const monto = cobroMPRef.current?.monto ?? 0;
    const { ok, d } = await pedirMP({ accion: 'vincular', cajaId: sesion.cajaId, posId });
    if (!ok) {
      fijarCobroMP({ monto, estado: 'error', error: textoError(d, 'No se pudo asignar ese QR') });
      return;
    }
    await iniciarCobroMP(monto);
  }
  async function cambiarQR() {
    const c = cobroMPRef.current;
    if (!c) return;
    if (c.id && c.estado === 'esperando') void pedirMP({ accion: 'cancelar', id: c.id });
    const l = await fetch(`/api/mp-cobro?cajas=1&sucursalId=${encodeURIComponent(sucursalId)}`).then((x) => x.json()).catch(() => ({}));
    fijarCobroMP({ monto: c.monto, estado: 'sin_qr', opcionesQR: l?.cajas ?? [] });
  }
  function cancelarCobroMP() {
    const c = cobroMPRef.current;
    if (c?.id && c.estado === 'esperando') void pedirMP({ accion: 'cancelar', id: c.id });
    fijarCobroMP(null);
    setEstado({ tipo: 'error', texto: 'Cobro con Mercado Pago cancelado: la venta NO se registró' });
  }
  function registrarIgual() {
    const c = cobroMPRef.current;
    if (!c) return;
    if (c.id && c.estado === 'esperando') void pedirMP({ accion: 'cancelar', id: c.id });
    fijarCobroMP({ ...c, estado: 'omitido' });
    void cobrar();
  }
  // Mientras se espera el pago: se consulta cada 2 segundos.
  useEffect(() => {
    if (cobroMP?.estado !== 'esperando' || !cobroMP.id) return;
    const id = cobroMP.id;
    let vivo = true;
    const tick = async () => {
      try {
        const d = await fetch(`/api/mp-cobro?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((r) => r.json());
        if (!vivo || cobroMPRef.current?.id !== id) return;
        if (d.estado === 'aprobado') {
          fijarCobroMP({ ...(cobroMPRef.current as CobroMP), estado: 'aprobado', mpPaymentId: d.mpPaymentId });
        } else if (d.estado === 'vencido' || d.estado === 'cancelado' || d.estado === 'fallido') {
          fijarCobroMP(null);
          setEstado({
            tipo: 'error',
            texto: d.estado === 'vencido' ? 'Pasaron 10 minutos sin pago: el cobro venció y la venta NO se registró' : 'El cobro con Mercado Pago se canceló: la venta NO se registró',
          });
        } else if (d.aviso && cobroMPRef.current?.aviso !== d.aviso) {
          fijarCobroMP({ ...(cobroMPRef.current as CobroMP), aviso: d.aviso });
        }
      } catch {
        /* sin red momentánea: se vuelve a intentar en el próximo tick */
      }
    };
    const t = setInterval(tick, 2000);
    return () => { vivo = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cobroMP?.estado, cobroMP?.id]);
  // Aprobado → recién ahora se registra la venta (y se imprime).
  useEffect(() => {
    if (cobroMP?.estado === 'aprobado' && !cobrando) void cobrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cobroMP?.estado]);

  // ---- NINGUNA VENTA SE PIERDE (Leandro, 1/12/2026) ----
  async function releerCola() {
    try { setCola(await ventasSinMandar(discosRef.current)); } catch { /* no se pudo leer: queda lo que había */ }
  }
  // Nunca tira error: sin respuesta a tiempo, o con una que no se entiende, se reintenta
  async function pedirVenta(cuerpo: any): Promise<Respuesta> {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), ESPERA_MS);
    try {
      const r = await fetch('/api/venta', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: corte.signal,
      });
      return { status: r.status, datos: await r.json().catch(() => null) };
    } catch {
      return { status: null, datos: null };
    } finally {
      clearTimeout(reloj);
    }
  }
  // Se guarda en el disco ANTES de mandarla y se borra solo si el servidor la registró
  // (o la rechazó con la cajera adelante: ahí la venta no se hizo y el ticket sigue en
  // pantalla). `guardada: false` = quedó sin mandar y sin guardar: el ticket no se borra.
  async function mandarVenta(v: VentaGuardada): Promise<{ paso: Resultado; datos: any; status: number | null; guardada: boolean }> {
    const discos = discosRef.current;
    const antes = await guardarVenta(discos, { ...v, enCurso: Date.now(), ultimo: Date.now() });
    const r = await pedirVenta(v.body);
    const paso = quePaso(r);
    let guardada = antes;
    if (paso === 'reintentar') guardada = (await guardarVenta(discos, { ...v, enCurso: null, ultimo: Date.now() })) || antes;
    else await borrarVenta(discos, v.ventaId);
    await releerCola();
    return { paso, datos: r.datos ?? {}, status: r.status, guardada };
  }
  // Una ronda a la vez; con dos pestañas abiertas, una sola manda
  function vaciarCola(todas = false): Promise<{ registradas: number; cortada: boolean }> {
    if (mandandoRef.current) return todas ? mandandoRef.current.then(() => vaciarCola(true)) : mandandoRef.current;
    const ronda = () => mandarGuardadas({
      discos: discosRef.current,
      mandar: pedirVenta,
      todas,
      alRegistrar: (v) => { if (v.mpCobroId) void pedirMP({ accion: 'venta', id: v.mpCobroId, ventaId: v.ventaId }).catch(() => {}); },
    });
    const conTurno = async () => (navigator.locks ? await navigator.locks.request('odb-caja-ventas', ronda) : await ronda());
    const p = conTurno()
      .then((r) => {
        if (r.registradas) {
          setSinRed(false);
          setEstado({ tipo: 'ok', texto: r.registradas === 1 ? '✓ Se mandó 1 venta que estaba guardada' : `✓ Se mandaron ${r.registradas} ventas que estaban guardadas` });
        } else if (r.cortada) setSinRed(true);
        return r;
      })
      .finally(() => { mandandoRef.current = null; void releerCola(); });
    mandandoRef.current = p;
    return p;
  }
  async function mandarAhora() {
    setMandandoCola(true);
    try { await vaciarCola(true); } catch (e) { setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'No se pudieron mandar' }); }
    setMandandoCola(false);
  }

  async function cobrar() {
    if (carrito.length === 0 || cobrando) return;
    // La restricción del candado también acá: el botón puede haber quedado
    // elegido de ANTES del corte (o el pago dividido esquiva los botones).
    // sin red: efectivo, y dólares en billete si la caja ya tiene la cotización guardada
    const anda = (m: string) => m === 'efectivo' || (m === 'dolares' && !!dolar);
    if (sinRed && (dividido ? pagos.some((p: any) => !anda(p.medio)) : !anda(medio))) {
      setEstado({ tipo: 'error', texto: 'Sin conexión: solo se puede cobrar en efectivo. La venta queda guardada y se envía sola al volver la red.' });
      return;
    }
    // DÓLARES (3/12/2026): con la cotización, cuántos entregó y que alcancen
    if (hayDolares) {
      if (!dolar) { setEstado({ tipo: 'error', texto: 'Todavía no hay cotización del dólar: cobrá en pesos o esperá a que cargue.' }); return; }
      const enUsd = pagosVenta.filter((p) => p.medio === 'dolares');
      if (enUsd.some((p) => !(Number(p.usd) > 0))) {
        setEstado({ tipo: 'error', texto: '¿Con cuántos dólares paga? Anotalos en el teclado.' });
        return;
      }
      if (cobroUsd && cobroUsd.falta > 0) {
        setEstado({ tipo: 'error', texto: `Con ${textoUsd(pagaUsdN)} no alcanza: faltan ${pesos(cobroUsd.falta)}. Pedí más dólares o tocá «Dividir pago» para cobrar el resto con otro medio.` });
        return;
      }
      if (dividido && enUsd.some((p) => !(p.monto > 0))) {
        setEstado({ tipo: 'error', texto: 'Los otros medios ya pagan todo: sacá el pago en dólares.' });
        return;
      }
    }
    if (faltaCliente) {
      setEstado({ tipo: 'error', texto: comprobante === 'A' ? 'Factura A: cargá el CUIT del receptor' : 'Cuenta corriente: identificá al cliente' });
      dniRef.current?.focus();
      return;
    }
    if (dividido && restante !== 0) {
      setEstado({ tipo: 'error', texto: restante > 0 ? `Falta asignar ${pesos(restante)} entre los medios de pago` : `Los pagos superan el total por ${pesos(-restante)}` });
      return;
    }
    // MERCADO PAGO: primero se cobra, después se registra. Si todavía no hay un
    // pago aprobado (ni el cajero eligió registrar igual), se manda el importe
    // al QR y se espera; cobrar() vuelve a llamarse solo al aprobarse.
    const montoMP = pagosVenta.filter((p) => p.medio === 'mercadopago').reduce((s, p) => s + p.monto, 0);
    const cMP = cobroMPRef.current;
    if (!enPrueba && montoMP > 0 && !(cMP && (cMP.estado === 'aprobado' || cMP.estado === 'omitido'))) {
      if (cMP && (cMP.estado === 'iniciando' || cMP.estado === 'esperando')) return; // ya está en curso
      await iniciarCobroMP(montoMP);
      return;
    }
    // Renglones cargados antes de que existiera el precio contado (carrito guardado
    // de antes de actualizar): se refrescan, si no la base cobra con 10% y la caja
    // sin él, y la venta se rechaza.
    const sinDato = esContado && !sinRed ? carrito.filter((r) => r.precioContado === undefined) : [];
    if (sinDato.length) {
      const frescos = await Promise.all(sinDato.map(async (r) => {
        const j = await fetch(`/api/pos-buscar?q=${encodeURIComponent(r.sku)}&sucursal=${encodeURIComponent(sucursalId)}`).then((x) => x.json()).catch(() => ({}));
        return (j.items ?? []).find((x: any) => x.sku === r.sku) ?? null;
      }));
      setCarrito((c) => c.map((r) => {
        const f = frescos.find((x: any) => x?.sku === r.sku);
        return f ? { ...r, precioContado: f.precioContado ?? null, precioContadoMayorista: f.precioContadoMayorista ?? null } : r;
      }));
      setEstado({ tipo: 'ok', texto: 'Actualicé los precios de contado del ticket: revisá el total y cobrá de nuevo.' });
      return;
    }
    setCobrando(true);
    setEstado(null);

    // idempotencia: si se corta la red, el reintento no duplica
    const firma = JSON.stringify([carrito.map((r) => [r.sku, r.cantidad, r.gondola?.precio]), pagosVenta, descuento?.monto ?? 0, sesion?.sesionId]);
    const ventaId = enDudaRef.current?.firma === firma ? enDudaRef.current.ventaId : crypto.randomUUID();
    const body = {
      ventaId,
      sucursalId,
      canal: 'mostrador',
      comprobante,
      items: carrito.map((r) => ({ sku: r.sku, cantidad: r.cantidad, ...(r.gondola ? { precioGondola: r.gondola.precio, gondolaToken: r.gondola.token } : {}) })),
      pagos: pagosVenta,
      // el cliente identificado va por su id (puede no tener DNI); si no hay, el DNI
      // escrito registra uno nuevo, nunca un nombre a medio escribir
      ...(cliente?.existe && cliente.id
        ? { clienteId: cliente.id, clienteDni: cliente.dni || undefined }
        : { clienteDni: /^\d{7,8}$/.test(soloNumeros(dni)) ? soloNumeros(dni) : undefined }),
      sesionCajaId: sesion?.sesionId,
      ...(mayorista ? { mayorista: true } : {}),
      ...(descuento ? { descuentoExtra: descuento.monto, autorizacionToken: descuento.autorizacionToken } : {}),
      ...(comprobante === 'A'
        ? { receptor: { nombre: receptorNombre.trim() || undefined, docNumero: receptorCuit.trim() } }
        : {}),
    };
    // snapshot local por si hay que imprimir sin respuesta del servidor (offline)
    const itemsLocales = carrito.map((r) => ({
      porPeso: !!r.porPeso,
      cantidad: r.cantidad,
      nombre: r.nombre,
      precioUnitario: precioDe(r),
      total: precioDe(r) * r.cantidad,
    }));

    const ticketSinRed = armarTicket({ items: itemsLocales, total: totalFinal, descuento: Math.max(0, subtotalLista - totalFinal) }, { offline: true });
    const venta: VentaGuardada = {
      ventaId, body, ticket: ticketSinRed, ts: Date.now(),
      cobrado: carrito.map((r) => ({ sku: r.sku, cantidad: r.cantidad, precioUnitario: Math.round(precioDe(r) * 100) / 100 })),
      ...(cobroMPRef.current?.id && cobroMPRef.current.estado === 'aprobado' ? { mpCobroId: cobroMPRef.current.id } : {}),
    };
    // Sin internet, con el servidor caído o sin respuesta: la venta ya está en el disco
    // y se manda sola. El negocio no para.
    const quedaGuardada = (guardada: boolean, status: number | null) => {
      setSinRed(true);
      if (!guardada) {
        enDudaRef.current = { ventaId, firma };
        setEstado({ tipo: 'error', texto: 'No hay conexión y esta computadora no pudo guardar la venta. NO cierres esta pantalla ni borres el ticket: avisá a un encargado y volvé a tocar Cobrar cuando haya conexión.' });
        setCobrando(false);
        return;
      }
      setEstado({
        tipo: 'ok',
        texto: status === 401
          ? `Venta guardada (${pesos(totalFinal)}). Para mandarla hay que volver a entrar con tu usuario: no se pierde.`
          : `⚡ Sin conexión con el sistema: venta guardada (${pesos(totalFinal)}). Se manda sola cuando vuelva.`,
      });
      fijarCobroMP(null);
      if (autoPrint) imprimir(ticketSinRed);
      limpiarVenta();
      setCobrando(false);
    };

    const { paso, datos, status, guardada } = await mandarVenta(venta);
    if (paso === 'reintentar') { quedaGuardada(guardada, status); return; }
    enDudaRef.current = null;
    if (paso === 'registrada') {
      setSinRed(false);
      const numero = datos.comprobante ? fmtNumero(datos.comprobante) : undefined;
      const t = armarTicket(
        {
          items: (datos.items?.length ? datos.items : itemsLocales).map((i: any) => ({
            cantidad: i.cantidad, nombre: i.nombre, precioUnitario: i.precioUnitario, total: i.total,
          })),
          total: Number(datos.total ?? totalFinal),
          descuento: Number(datos.descuento ?? 0),
        },
        { numero },
      );
      setUltima({ ventaId, ticket: t });
      if (cobroMPRef.current?.id && cobroMPRef.current.estado === 'aprobado') {
        void pedirMP({ accion: 'venta', id: cobroMPRef.current.id, ventaId });
      }
      fijarCobroMP(null);
      const vueltoTxt = vuelto != null && vuelto > 0 ? ` · VUELTO ${pesos(vuelto)}` : vueltoUsd > 0 ? ` · VUELTO ${pesos(vueltoUsd)} en pesos` : '';
      const compTxt = datos.prueba ? 'PRUEBA (sin ARCA)' : numero ?? ETIQUETA_COMP[comprobante];
      setEstado({
        tipo: 'ok',
        texto: `✓ ${compTxt} · ${pesos(Number(datos.total ?? totalFinal))}${Number(datos.descuento) > 0 ? ` (ahorró ${pesos(datos.descuento)})` : ''}${datos.tipo_cliente ? ` · ${datos.tipo_cliente}` : ''}${vueltoTxt}${datos.comprobanteError ? ` · ⚠ comprobante manual: ${datos.comprobanteError}` : ''}`,
      });
      if (autoPrint) imprimir(t);
      limpiarVenta();
    } else if (/debajo del costo/i.test(datos.message ?? '')) {
      // Guardarraíl de precio: la venta quedaría por debajo del costo. Un
      // supervisor puede autorizarla (liquidación real) tecleando su PIN; se
      // reintenta con el MISMO ventaId, así no hay riesgo de duplicar.
      const pin = await pedirTexto({
        titulo: 'Venta por debajo del costo',
        texto: datos.message,
        campo: { etiqueta: 'PIN de supervisor para autorizar la venta bajo costo', obligatorio: true },
        textoConfirmar: 'Autorizar',
      });
      if (pin && pin.trim()) {
        try {
          const aut = await autorizarPin(pin.trim());
          const r2 = await mandarVenta({ ...venta, body: { ...body, autorizacionToken: aut.token } });
          const d2 = r2.datos;
          if (r2.paso === 'reintentar') { quedaGuardada(r2.guardada, r2.status); return; }
          if (r2.paso === 'registrada') {
            setEstado({ tipo: 'ok', texto: `✓ Venta autorizada por ${aut.nombre} · ${pesos(d2.total)}` });
            if (autoPrint) imprimir(armarTicket({ items: itemsLocales, total: Number(d2.total ?? totalFinal), descuento: Number(d2.descuento ?? 0) }, {}));
            limpiarVenta();
          } else {
            setEstado({ tipo: 'error', texto: d2.message ?? 'No se pudo registrar la venta' });
          }
        } catch (e) {
          setEstado({ tipo: 'error', texto: e instanceof Error ? e.message : 'PIN incorrecto' });
        }
      } else {
        setEstado({ tipo: 'error', texto: 'Venta cancelada (precio por debajo del costo)' });
      }
    } else {
      setEstado({ tipo: 'error', texto: datos.message ?? 'No se pudo registrar la venta' });
    }
    setCobrando(false);
  }

  // ---- lo guardado se manda solo: al abrir, cada 15 segundos y apenas vuelve internet ----
  // NUNCA se borra por un error: antes cualquier respuesta que no fuera «ok» (hasta un
  // 500 con el servidor caído) sacaba la venta de la cola para siempre.
  const vaciarRef = useRef<() => void>(() => {});
  vaciarRef.current = () => { if (cola.length) void vaciarCola().catch(() => {}); };
  const hayCola = cola.length > 0;
  useEffect(() => {
    if (!hayCola) return;
    const mandar = () => vaciarRef.current();
    mandar();
    const timer = setInterval(mandar, 15000);
    window.addEventListener('online', mandar);
    return () => { clearInterval(timer); window.removeEventListener('online', mandar); };
  }, [hayCola]);

  // Atajos de teclado (el equipo pidió operar con mínimo mouse).
  cobrarRef.current = cobrar;
  const estacionarRef = useRef<() => void>(() => {});
  estacionarRef.current = estacionar;
  const reimprimirRef = useRef<() => void>(() => {});
  reimprimirRef.current = () => { if (ultima) void reimprimir(ultima.ventaId, ultima.ticket); };
  const stockRef = useRef<() => void>(() => {});
  stockRef.current = abrirStock;
  const escanearRef = useRef<(c: string) => void>(() => {});
  escanearRef.current = escanear;
  const modoCantidadRef = useRef<() => void>(() => {});
  modoCantidadRef.current = entrarModoCantidad;

  // Captura global del lector de código de barras: la pistola manda los dígitos
  // muy rápido y cierra con Enter. Si el foco NO está en un campo de texto (el
  // caso en que "pita pero no impacta"), armamos el código y lo escaneamos.
  // Si el foco está en el buscador u otro input, dejamos que lo maneje el campo.
  useEffect(() => {
    let buffer = '';
    let ultima = 0;
    let limpiar: any = null;
    function esEditable(el: Element | null) {
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
    }
    function onScan(e: KeyboardEvent) {
      if (esEditable(document.activeElement)) return; // un input activo maneja lo suyo
      const ahora = Date.now();
      // C suelta (no parte de un escaneo): modo cantidad para el último producto
      if ((e.key === 'c' || e.key === 'C') && buffer.length === 0 && ahora - ultima > 120 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); modoCantidadRef.current?.(); return;
      }
      if (e.key === 'Enter') {
        if (buffer.length >= 3) { escanearRef.current?.(buffer); }
        buffer = '';
        return;
      }
      if (e.key.length === 1 && /[A-Za-z0-9\-*×]/.test(e.key)) {
        if (ahora - ultima > 120) buffer = ''; // gap grande = arranque de un escaneo nuevo
        ultima = ahora;
        buffer += e.key;
        clearTimeout(limpiar);
        limpiar = setTimeout(() => { buffer = ''; }, 250); // sin Enter en 250ms, se descarta
      }
    }
    window.addEventListener('keydown', onScan);
    return () => window.removeEventListener('keydown', onScan);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      switch (e.key) {
        case 'F9': // consultar stock en ambas sucursales
          e.preventDefault();
          stockRef.current?.();
          break;
        case 'F2': // ciclar comprobante A/B/R
          e.preventDefault();
          setComprobante((c) => (c === 'B' ? 'A' : c === 'A' ? 'R' : 'B'));
          break;
        case 'F3': // identificar cliente / cta cte
          e.preventDefault();
          dniRef.current?.focus();
          break;
        case 'F4': // ciclar medio de pago
          e.preventDefault();
          {
            const i = medios.findIndex((x) => x.id === medio && x.terminal === terminal);
            const prox = medios[(i + 1) % medios.length];
            setMedio(prox.id);
            setTerminal(prox.terminal);
          }
          break;
        case 'F6': // estacionar ticket
          e.preventDefault();
          estacionarRef.current?.();
          break;
        case 'F7': // mi turno: lo vendido, las facturas y el cambio de medio de pago
          e.preventDefault();
          setVerTurno((v) => !v);
          break;
        case 'F8': // reimprimir último ticket
          e.preventDefault();
          reimprimirRef.current?.();
          break;
        case 'F12': // cobrar
          e.preventDefault();
          cobrarRef.current?.();
          break;
        case 'F10': // salir al panel
          e.preventDefault();
          window.location.href = '/inicio';
          break;
        case 'Escape':
          setFoco(null);
          setModalStock(false);
          break;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const lineaFoco = foco?.tipo === 'linea' ? carrito.find((r) => r.sku === foco.sku) || null : null;
  const pagoFoco = foco?.tipo === 'pago' ? pagos[foco.idx] : null;
  const tecladoVisible = !!lineaFoco || !!pagoFoco || esEfectivoSimple || (esDolaresSimple && !!dolar);

  // botón Cobrar: el mismo en la barra del celular y al pie de la columna en escritorio
  const cobrarDeshabilitado = carrito.length === 0 || cobrando || faltaCliente || (dividido && restante !== 0);
  const textoCobrar = cobrando ? 'Cobrando…' : usaCtaCte && !dividido ? `Cargar a cuenta ${pesos(totalFinal)}` : `Cobrar ${pesos(totalFinal)}`;

  // ✕ y Escape del modal de apertura/cierre: hacen lo mismo que su botón
  // (Listo en el arqueo, Cancelar en el cierre). La apertura no se cierra:
  // sin caja abierta no se vende (las salidas son «Menú» e «Ir a Pedidos»).
  const cerrarModalCaja = () => {
    if (arqueo) { setArqueo(null); setSesionCerradaId(null); setModalCaja('abrir'); }
    else if (modalCaja === 'cerrar') setModalCaja(null);
  };

  // ✕ del cobro con QR: lo mismo que el botón de cancelar/cerrar de cada paso.
  // Mientras se manda el importe o se registra la venta, no se cierra.
  const cobroMPOcupado = cobroMP?.estado === 'iniciando' || (cobroMP?.estado === 'aprobado' && (cobrando || estado?.tipo !== 'error'));
  const cerrarCobroMP = () => {
    if (cobroMP?.estado === 'esperando') cancelarCobroMP();
    else fijarCobroMP(null);
  };

  return (
    <main className="flex min-h-dvh flex-col bg-crema print:hidden lg:h-dvh lg:overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 bg-tinta px-3 py-2 sm:px-4 lg:flex-row lg:items-center lg:justify-between lg:py-3">
        <div className="flex min-w-0 flex-col gap-1.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-3 lg:gap-y-1">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <span className="font-medium tracking-widest text-white">
              O.D.B <span className="font-normal tracking-normal text-crema/70">· Caja</span>
            </span>
            {/* SALIR DE LA CAJA, siempre a la vista en el celular (Juan Pablo, 20/11/2026:
                «quieren volver porque entró un pedido y no pueden volver para atrás»).
                La única salida era el ícono «Panel», sin nombre y al final de la fila
                de abajo, que hay que deslizar de costado. El ticket empezado no se
                pierde: queda guardado en el aparato. */}
            <div className="flex shrink-0 items-center gap-2 lg:hidden">
              <SalidaPedidos cuenta={cuentaPedidos} />
              <Link href="/inicio" className={unir(BOTON_CABECERA, 'bg-white/15 font-semibold text-white')}>
                <IconoCaja d={ICONO.menu} />
                Menú
              </Link>
            </div>
          </div>
          {(sesion || sinRed || cola.length > 0 || enPrueba) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {sesion && <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-crema/80">{sesion.cajaNombre}</span>}
              {sinRed && cola.length === 0 && <span className="rounded-full bg-marca px-2.5 py-1 text-xs font-semibold text-white">SIN CONEXIÓN</span>}
              {cola.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVerCola(true)}
                  className={unir('min-h-9 rounded-full px-3 py-1 text-xs font-semibold text-white underline underline-offset-2', sinRed ? 'bg-marca' : 'bg-atencion', FOCO)}
                >
                  {sinRed ? 'SIN CONEXIÓN · ' : ''}{cuantos(cola.length, 'venta')} sin mandar
                </button>
              )}
              {enPrueba && <span className="rounded-full bg-atencion px-2.5 py-1 text-xs font-bold tracking-wide text-white">MODO PRUEBA · NO FACTURA</span>}
            </div>
          )}
        </div>
        {/* en el celular, una sola fila que se desliza de costado (solo íconos) */}
        <div className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 lg:justify-end [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setAutoPrint((a) => !a)}
            title={autoPrint ? 'Impresión automática: SÍ' : 'Impresión automática: NO'}
            aria-label={autoPrint ? 'Impresión automática: SÍ' : 'Impresión automática: NO'}
            aria-pressed={autoPrint}
            className={unir(BOTON_CABECERA, autoPrint ? 'bg-white/20 text-white' : 'bg-white/10 text-white/60')}
          >
            <IconoCaja d={ICONO.imprimir} />
            <span className="hidden sm:inline">{autoPrint ? 'Auto' : 'Manual'}</span>
          </button>
          <select
            value={sucursalId}
            onChange={(e) => setSucursalId(e.target.value)}
            aria-label="Sucursal"
            className="min-h-11 max-w-44 shrink-0 rounded-xl bg-white/10 px-3 text-sm text-crema focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 sm:min-h-10"
          >
            {sucursales.map((s) => (
              <option key={s.id} value={s.id} className="text-tinta">{s.nombre}</option>
            ))}
          </select>
          {/* el dólar blue de Ámbito que usa la caja (3/12/2026) */}
          <button
            type="button"
            onClick={abrirVerDolar}
            className={unir(BOTON_CABECERA, dolar?.vieja ? 'bg-marca text-white' : 'bg-white/10 text-crema/80')}
            title={dolar ? `Dólar blue de Ámbito · compra ${pesos(dolar.compra)} · venta ${pesos(dolar.venta)}` : 'Dólar blue: todavía no hay cotización'}
            aria-label="Dólar blue"
          >
            <span className="text-xs font-semibold">Dólar</span>
            <span className="importe">{dolar ? pesos(dolar.valor) : '—'}</span>
          </button>
          {sesion && (
            <button type="button" onClick={abrirMovimiento} className={unir(BOTON_CABECERA, 'bg-white/10 text-crema/80')} title="Ingreso / retiro de efectivo" aria-label="Movimiento de efectivo">
              <IconoCaja d={ICONO.efectivo} />
              <span className="hidden sm:inline">Mov.</span>
            </button>
          )}
          {sesion && (
            <button type="button" onClick={() => setVerTurno(true)} className={unir(BOTON_CABECERA, 'bg-white/10 text-crema/80')} title="Lo que vendiste en este turno: tickets, facturas y medios de pago (F7)" aria-label="Mi turno">
              <IconoCaja d={ICONO.turno} />
              <span className="hidden sm:inline">Mi turno</span>
            </button>
          )}
          <button type="button" onClick={abrirStock} className={unir(BOTON_CABECERA, 'bg-white/10 text-crema/80')} title="Consultar stock en ambas sucursales (F9)" aria-label="Stock">
            <IconoCaja d={ICONO.stock} />
            <span className="hidden sm:inline">Stock</span>
          </button>
          <button type="button" onClick={abrirDevolucion} className={unir(BOTON_CABECERA, 'bg-white/10 text-crema/80')} title="Devolución de una venta" aria-label="Devolución">
            <IconoCaja d={ICONO.devolucion} />
            <span className="hidden sm:inline">Dev.</span>
          </button>
          {sesion && (
            <button type="button" onClick={abrirCierre} className={unir(BOTON_CABECERA, 'bg-white/10 text-crema/80')} aria-label="Cerrar caja">
              <IconoCaja d={ICONO.candado} />
              <span className="hidden sm:inline">Cerrar caja</span>
            </button>
          )}
          {/* en el celular estas dos salidas van arriba, al lado del título */}
          <SalidaPedidos cuenta={cuentaPedidos} className="hidden lg:inline-flex" />
          <Link href="/inicio" className={unir(BOTON_CABECERA, 'hidden bg-white/10 text-crema/80 lg:inline-flex')}>
            <IconoCaja d={ICONO.menu} />
            Menú
          </Link>
        </div>
      </header>
      {enPrueba && (
        <div role="status" className="shrink-0 bg-atencion px-3 py-1.5 text-center text-sm font-semibold text-white sm:px-4">
          MODO PRUEBA en {sucursalNombre}: las ventas quedan registradas para el arqueo pero NO van a ARCA ni facturan. El cobro de verdad va en el otro sistema.
        </div>
      )}
      {devPedido && (
        <div className={'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm ' + (devPedido.estado === 'pendiente' ? 'bg-atencion-suave text-atencion' : devPedido.estado === 'aprobada' ? 'bg-ok-suave text-ok' : 'bg-marca-suave text-marca-hondo')}>
          {devPedido.estado === 'pendiente' && <><span className="inline-block size-2.5 animate-pulse rounded-full bg-atencion motion-reduce:animate-none" /><b>Devolución de {pesos(devPedido.monto)} esperando autorización</b><span>{(devPedido.avisados ?? []).length ? `Avisados: ${devPedido.avisados!.join(', ')}` : 'Los supervisores ya tienen el aviso'}</span></>}
          {devPedido.estado === 'aprobada' && <><b className="inline-flex items-center gap-1"><IconoOk className="size-4 shrink-0" />Devolución de {pesos(devPedido.monto)} autorizada{devPedido.resueltaPor ? ` por ${devPedido.resueltaPor}` : ''}</b><span>Stock repuesto{devPedido.resultado?.nc ? ` · ${fmtNumero(devPedido.resultado.nc)}` : ''}{devPedido.resultado?.egreso ? ' · egreso de caja registrado: entregá el efectivo' : ''}</span></>}
          {devPedido.estado === 'rechazada' && <><b>Devolución de {pesos(devPedido.monto)} rechazada{devPedido.resueltaPor ? ` por ${devPedido.resueltaPor}` : ''}</b>{devPedido.respuesta && <span>«{devPedido.respuesta}»</span>}</>}
          {devPedido.estado === 'error' && <><b>La devolución fue autorizada pero no se pudo ejecutar</b><span>{devPedido.error}. Avisá a un supervisor.</span></>}
          {devPedido.estado !== 'pendiente' && <button type="button" onClick={() => setDevPedido(null)} className={unir('ml-auto inline-flex min-h-9 items-center rounded-sm text-xs font-semibold underline', FOCO)}>Cerrar</button>}
        </div>
      )}

      {/* tickets estacionados: la barra del "segundo cliente" */}
      {estacionados.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pt-2">
          <span className={ROTULO}>En espera</span>
          {estacionados.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => retomar(e.id)}
              className={unir('inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl border border-atencion/30 bg-atencion-suave px-3 text-sm font-medium text-atencion active:scale-[0.98] sm:min-h-10', FOCO)}
            >
              <IconoCaja d={ICONO.pausa} className="size-4 shrink-0" />
              <span className="truncate">{e.etiqueta} · {e.carrito.reduce((s, r) => s + r.cantidad, 0)} u.</span>
            </button>
          ))}
        </div>
      )}

      {/* PASO 1: qué comprobante + a quién (lo primero que define el cajero) */}
      <div className="shrink-0 px-3 pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-white px-3 py-2.5 shadow-tarjeta">
          <div className="flex items-center gap-2">
            <span className={unir(ROTULO, 'hidden sm:inline')}>Comprobante</span>
            <div className="flex gap-1.5">
              {COMPROBANTES.map((c) => {
                const on = comprobante === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setComprobante(c.id)}
                    className={unir(
                      'min-h-11 rounded-xl border-2 px-3.5 py-1.5 text-left transition active:scale-[0.98]',
                      on ? 'border-tinta bg-tinta text-white' : 'border-transparent bg-crema text-tinta',
                      FOCO,
                    )}
                  >
                    <span className="text-xl font-bold leading-none">{c.label}</span>
                    <span className={'block text-xs leading-tight ' + (on ? 'text-white/70' : 'text-tinta/60')}>{c.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative flex w-full min-w-0 items-center gap-2 sm:ml-auto sm:w-auto">
            <span className={'hidden text-xs font-semibold uppercase tracking-[0.08em] sm:inline ' + (requiereCliente ? 'text-marca-hondo' : 'text-tinta/60')}>
              Cliente{requiereCliente ? ' *' : ''}
            </span>
            <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
              <Entrada
                ref={dniRef}
                value={dni}
                onChange={(e) => onCambioCliente(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && enterCliente()}
                placeholder={requiereCliente ? 'Nombre, DNI o CUIT (requerido)' : 'Nombre, DNI o CUIT (opcional)'}
                aria-label="Cliente: nombre, DNI o CUIT"
                invalido={faltaCliente && comprobante !== 'A'}
              />
            </div>
            <Boton variante="secundario" onClick={() => buscarCliente()}>Buscar</Boton>
            {clientes.length > 0 && (
              <div className="absolute right-0 top-full z-contenido mt-1 max-h-[60vh] w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white shadow-flotante sm:w-80">
                {clientes.map((c) => (
                  <button key={c.id} type="button" onClick={() => buscarCliente(c)} className="block min-h-11 w-full border-b border-black/[0.06] px-3 py-2.5 text-left text-sm text-tinta last:border-0 hover:bg-crema focus-visible:bg-crema focus-visible:outline-none">
                    <span className="font-medium">{c.nombre}</span>
                    {c.ctaCte && <span className="ml-1.5 rounded-full bg-crema px-2 py-0.5 text-xs text-marca-hondo">cuenta corriente</span>}
                    <span className="block text-xs text-tinta/60">
                      {[c.cuit ? `CUIT ${cuitLegible(soloNumeros(c.cuit))}` : null, c.dni ? `DNI ${c.dni}` : null, c.domicilio].filter(Boolean).join(' · ') || 'sin DNI ni CUIT'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Alta de WhatsApp: aparece solo cuando el cliente está identificado y
            todavía no dio el permiso. La lista de difusión se construye acá, de
            a un cliente por vez, con su consentimiento fechado. */}
        {cliente?.existe && waHecho !== 'alta' && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-2xl bg-white px-3 py-2 shadow-tarjeta">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-dorado-hondo">WhatsApp</span>
            {waHecho === 'baja' ? (
              <span className="text-sm text-tinta/60">Listo, no le mandamos nada.</span>
            ) : (
              <>
                <div className="w-40">
                  <Entrada
                    value={waTel}
                    onChange={(e) => setWaTel(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="11 2345 6789"
                    inputMode="numeric"
                    aria-label="WhatsApp del cliente"
                  />
                </div>
                <span className="text-sm text-tinta/70">¿Le mandamos ofertas y novedades?</span>
                <Boton
                  tamano="chico"
                  onClick={() => guardarWhatsapp(true)}
                  disabled={waGuardando || waTel.replace(/\D/g, '').length < 10}
                >
                  {waGuardando ? 'Guardando…' : 'Sí, sumar'}
                </Boton>
                <Boton variante="fantasma" tamano="chico" onClick={() => guardarWhatsapp(false)} disabled={waGuardando}>
                  No quiere
                </Boton>
              </>
            )}
          </div>
        )}

        {/* Factura A: datos del receptor (CUIT obligatorio) */}
        {comprobante === 'A' && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-2xl bg-white px-3 py-2 shadow-tarjeta">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-marca-hondo">Receptor A *</span>
            <div className="w-full sm:w-48">
              <Entrada
                value={receptorCuit}
                onChange={(e) => onCambioReceptorCuit(e.target.value)}
                placeholder="CUIT (20-12345678-9)"
                inputMode="numeric"
                aria-label="CUIT del receptor"
                invalido={faltaCliente}
              />
            </div>
            <div className="min-w-0 flex-1 basis-40">
              <Entrada
                value={receptorNombre}
                onChange={(e) => setReceptorNombre(e.target.value)}
                placeholder="Razón social"
                aria-label="Razón social del receptor"
              />
            </div>
          </div>
        )}
        {cliente && (
          <p className={'mt-1.5 inline-block max-w-full rounded-xl px-3 py-1.5 text-sm ' + (cliente.existe ? 'bg-tinta text-white' : 'bg-white text-tinta')}>
            {cliente.existe
              ? `${cliente.razonSocial || cliente.nombre ? (cliente.razonSocial || cliente.nombre) + ' · ' : ''}${cliente.cuit && !cliente.dni ? `CUIT ${cuitLegible(soloNumeros(cliente.cuit))} · ` : ''}${cliente.tipo} · ${cliente.compras} compras · ticket ${pesos(cliente.ticketPromedio)}`
              : /^\d{7,8}$/.test(soloNumeros(dni))
                ? 'Cliente nuevo: se registra con esta venta'
                : `No hay ningún cliente con «${dni.trim()}»: probá con el nombre, el DNI o el CUIT`}
          </p>
        )}

        {/* PERFIL DE COMPRA. Con 3 compras el sistema ya sabe qué lleva este
            cliente y cada cuánto viene: el cajero lo usa para atenderlo por su
            nombre ("¿le pongo el de siempre?"). Antes de la tercera, se avisa
            cuántas faltan en vez de inventar un perfil con una sola visita. */}
        {cliente?.existe && cliente.perfil && (
          <div className="mt-1.5 max-w-2xl rounded-xl border border-black/[0.06] bg-white/95 px-3 py-2">
            <p className={ROTULO}>
              Suele llevar
              {cliente.perfil.cadaCuantosDias ? ` · viene cada ${cliente.perfil.cadaCuantosDias} días` : ''}
              {cliente.perfil.diasDesdeUltima != null ? ` · última hace ${cliente.perfil.diasDesdeUltima}` : ''}
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {cliente.perfil.habituales.slice(0, 5).map((h) => (
                <button
                  key={h.sku}
                  type="button"
                  onClick={() => agregarPorSku(h.sku)}
                  title={`Lo llevó en ${h.veces} compras · tocá para agregarlo`}
                  className={unir('relative inline-flex min-h-9 max-w-full items-center rounded-full bg-crema px-3 text-xs text-tinta before:absolute before:inset-x-0 before:-inset-y-1 hover:bg-marca hover:text-white sm:before:hidden', FOCO)}
                >
                  <span className="truncate">{h.nombre}</span>
                </button>
              ))}
              {!cliente.perfil.habituales.length && <span className="text-xs text-tinta/60">todavía sin un producto que repita</span>}
            </div>
            {cliente.perfil.rubros?.length > 0 && (
              <p className="mt-1 text-xs text-tinta/60">
                {cliente.perfil.rubros.slice(0, 3).map((r) => `${r.rubro} ${r.pct}%`).join(' · ')}
              </p>
            )}
          </div>
        )}
        {cliente?.existe && !cliente.perfil && (cliente.faltanParaPerfil ?? 0) > 0 && (
          <p className="mt-1.5 text-xs text-tinta/60">
            {cliente.faltanParaPerfil === 1
              ? 'Con una compra más, el sistema arma su perfil.'
              : `Faltan ${cliente.faltanParaPerfil} compras para armar su perfil.`}
          </p>
        )}

        {/* CUENTA CORRIENTE. El cajero tiene que poder decirle al cliente, sin
            salir de la venta: "debías tanto, con lo de hoy es tanto". Antes ese
            dato no aparecía en ningún lado de la caja y había que ir a buscarlo
            a otra pantalla — o sea, no se lo decía nadie. */}
        {cliente?.existe && cliente.ctaCte?.habilitada && (
          <div className="mt-1.5 inline-flex max-w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-marca/20 bg-marca-suave px-3 py-2 text-marca-hondo">
            <span className="text-xs font-semibold uppercase tracking-[0.08em]">Cuenta corriente</span>
            <span className="text-sm">
              Saldo anterior <b className="importe text-base">{pesos(cliente.ctaCte.saldo)}</b>
            </span>
            {total > 0 && (
              <span className="text-sm">
                Con esta venta <b className="importe text-base">{pesos(cliente.ctaCte.saldo + totalFinal)}</b>
              </span>
            )}
            {cliente.ctaCte.disponible != null && (
              <span className="text-xs text-tinta/70">
                disponible {pesos(cliente.ctaCte.disponible)} de {pesos(cliente.ctaCte.limite)}
              </span>
            )}
            <Boton
              variante="secundario"
              tamano="chico"
              onClick={() => setCobro(cobro ? null : { monto: '', medio: 'efectivo', nota: '', mandando: false, listo: false, error: '' })}
            >
              Dejó un pago
            </Boton>
          </div>
        )}

        {/* Pago a cuenta: queda PENDIENTE hasta que lo apruebe el dueño. El
            cajero nunca toca la cuenta corriente — toma el pago, avisa, sigue. */}
        {cobro && cliente?.existe && (
          <div className="mt-1.5 max-w-xl rounded-xl border-2 border-marca/30 bg-white p-3">
            {cobro.listo ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ok">
                <span className="inline-flex items-center gap-1"><IconoOk className="size-4 shrink-0" />Registrado. Le avisamos a Juan Pablo: cuando lo apruebe, se descuenta de la cuenta.</span>
                <Boton variante="fantasma" tamano="chico" onClick={() => setCobro(null)}>cerrar</Boton>
              </p>
            ) : (
              <>
                <p className="mb-2 text-sm text-tinta/70">
                  El pago <b>no</b> baja la deuda todavía: queda para que lo apruebe Juan Pablo.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-32">
                    <Entrada
                      value={cobro.monto}
                      onChange={(e) => setCobro({ ...cobro, monto: e.target.value })}
                      type="number" inputMode="decimal" placeholder="$ monto" autoFocus
                      aria-label="Monto del pago"
                    />
                  </div>
                  <Selector value={cobro.medio} onChange={(e) => setCobro({ ...cobro, medio: e.target.value })} aria-label="Medio del pago" className="w-44">
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="tarjeta">Tarjeta / posnet</option>
                    <option value="cheque">Cheque</option>
                  </Selector>
                  <div className="min-w-0 flex-1 basis-32">
                    <Entrada
                      value={cobro.nota}
                      onChange={(e) => setCobro({ ...cobro, nota: e.target.value })}
                      placeholder="Nota (opcional)"
                      aria-label="Nota del pago"
                    />
                  </div>
                  <Boton onClick={tomarCobro} cargando={cobro.mandando}>
                    Registrar
                  </Boton>
                </div>
                {cobro.error && <p role="alert" className="mt-1.5 text-sm font-medium text-marca-hondo">{cobro.error}</p>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="grid flex-1 grid-cols-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[1fr_420px] lg:overflow-hidden">
        {/* IZQUIERDA: búsqueda + carrito */}
        <section className="flex min-w-0 flex-col rounded-2xl bg-white p-3 shadow-tarjeta lg:min-h-0 lg:overflow-hidden">
          <div className="relative shrink-0">
            <input
              ref={inputRef}
              value={busqueda}
              onChange={(e) => onBuscar(e.target.value)}
              onKeyDown={onKeyBuscar}
              placeholder="Escaneá o buscá un producto…"
              aria-label="Escaneá o buscá un producto"
              autoFocus
              inputMode="search"
              className="w-full rounded-2xl border-2 border-marca bg-white px-4 py-3.5 text-lg text-tinta outline-none placeholder:text-tinta/40 focus:ring-4 focus:ring-marca/15 sm:px-5 sm:py-4"
            />
            {buscando && <span className="absolute right-5 top-1/2 -translate-y-1/2 text-sm text-tinta/60">buscando…</span>}
            {modoCantidad && (
              <span className="absolute right-3 top-1/2 flex max-w-[calc(100%-2rem)] -translate-y-1/2 items-center gap-2 rounded-full bg-tinta px-3 py-1 text-sm font-semibold text-crema">
                <span className="min-w-0 truncate">Cantidad{ultimoSku && carrito.some((r) => r.sku === ultimoSku) ? ` de ${carrito.find((r) => r.sku === ultimoSku)?.nombre}` : ' para el próximo'}: {cantidadTecleada ?? '…'}</span> <span className="shrink-0 font-normal text-crema/60">Enter</span>
              </span>
            )}
            {multiplicador && !buscando && !modoCantidad && (
              <span className="absolute right-3 top-1/2 flex max-w-[calc(100%-2rem)] -translate-y-1/2 items-center gap-1 rounded-full bg-tinta py-1 pl-3 pr-1 text-sm font-semibold text-crema">
                ×{multiplicador} al próximo
                <button type="button" onClick={() => setMultiplicador(null)} aria-label="Cancelar cantidad" className="grid size-8 place-items-center rounded-full text-crema/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                  <IconoCerrar className="size-4" />
                </button>
              </span>
            )}
            {resultados.length > 0 && (
              <div className="absolute z-contenido mt-1 w-full overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-flotante">
                {resultados.map((p) => {
                  const sinStock = p.stock != null && p.stock <= 0;
                  const pocoStock = p.stock != null && p.stock > 0 && p.stock <= 3;
                  return (
                  <button
                    key={p.sku}
                    type="button"
                    onClick={() => agregar(p)}
                    className={`flex w-full items-center justify-between gap-3 border-b border-black/[0.06] px-3 py-3 text-left last:border-0 focus-visible:outline-none sm:px-4 sm:py-3.5 ${sinStock ? 'bg-marca-suave text-marca-hondo hover:bg-marca/15 focus-visible:bg-marca/15 active:bg-marca/15' : 'text-tinta hover:bg-crema focus-visible:bg-crema active:bg-crema'}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      {p.imagenUrl && <img src={p.imagenUrl} alt="" className="size-11 shrink-0 rounded-xl object-cover" />}
                      <span className="min-w-0">
                        <span className="block min-w-0 break-words text-base">{p.nombre}</span>
                        {p.activo === false && <span className="block text-xs font-semibold text-tinta/70">Dado de baja · se reconoce pero no se vende</span>}
                        {sinStock && p.activo !== false && <span className="block text-xs font-semibold text-marca-hondo">Sin stock en {sucursalNombre}{p.sinStockDesde ? ` · se terminó el ${fechaCorta(p.sinStockDesde)} (${haceDias(p.sinStockDesde)})` : ''}</span>}
                        {pocoStock && <span className="text-xs text-tinta/60">Quedan {Math.round(p.stock as number)} u.</span>}
                        {codigoPendiente && p.activo !== false && (
                          <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); vincularCodigo(p); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); vincularCodigo(p); } }}
                            className="mt-1 inline-block rounded-full bg-tinta px-3 py-1.5 text-xs font-semibold text-crema hover:bg-tinta/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca">
                            {codigoPendiente.startsWith('PLU:') ? `Vincular PLU ${codigoPendiente.slice(4).split('|')[0]}${codigoPendiente.endsWith('|kg') ? ' (por peso)' : ''}` : `Vincular este código (${codigoPendiente})`}
                          </span>
                        )}
                      </span>
                      {p.esAlcohol && <span className="shrink-0 rounded-full bg-tinta px-1.5 py-0.5 text-xs text-white">+18</span>}
                    </span>
                    <span className="importe shrink-0 text-lg font-semibold">{pesos(p.precio)}</span>
                  </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* carrito: en el celular cada renglón va en dos líneas (nombre arriba,
              cantidad y total abajo) para que nada se salga del ancho */}
          <div className="-mx-1 mt-3 px-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {carrito.length === 0 && (
              <div className="flex min-h-32 items-center justify-center text-center text-base text-tinta/60 lg:h-full">
                Escaneá un producto para empezar
              </div>
            )}
            {carrito.map((r) => {
              const sel = foco?.tipo === 'linea' && foco.sku === r.sku;
              return (
                <div
                  key={r.sku}
                  className={`mb-2 flex flex-wrap items-center gap-2 rounded-xl border-2 px-3 py-2.5 sm:flex-nowrap ${sel ? 'border-marca bg-marca-suave' : 'border-transparent bg-crema/50'}`}
                >
                  <button type="button" onClick={() => seleccionarLinea(r.sku)} className={unir('order-1 min-w-0 flex-1 basis-[calc(100%-3rem)] rounded-xl text-left sm:order-none sm:basis-auto', FOCO)}>
                    <p className="break-words font-medium leading-tight text-tinta">
                      {r.nombre}
                      {r.stock != null && r.stock <= 0 && <span className="ml-2 inline-block rounded-full bg-marca/15 px-2 py-0.5 align-middle text-xs font-semibold text-marca-hondo">sin stock{r.sinStockDesde ? ` · desde el ${fechaCorta(r.sinStockDesde)}` : ''}</span>}
                    </p>
                    <p className="text-xs text-tinta/60">{pesos(precioDe(r))} {r.porPeso ? 'el kilo' : 'c/u'}{mayorista && r.precioMayorista != null ? ' · may.' : ''}{r.gondola && precioDe(r) < precioNormal(r) ? ` · precio de góndola (autorizó ${r.gondola.nombre})` : conDescuentoContado(r) ? ' · 10% contado' : ''}{r.descuento ? ` · ${r.descuento}` : ''}{sel ? (r.porPeso ? ' · tocá los números: gramos' : ' · tocá los números para la cantidad') : ''}</p>
                  </button>
                  {!r.porPeso && <button type="button" onClick={() => cambiarCantidad(r.sku, -1)} className={unir('order-3 size-11 shrink-0 rounded-xl border border-black/15 bg-white text-2xl text-tinta active:scale-95 sm:order-none sm:size-12', FOCO)} aria-label="Restar">−</button>}
                  {r.porPeso ? (
                  <input
                    type="text" inputMode="decimal"
                    value={pesoTexto?.sku === r.sku ? pesoTexto.texto : kilos(r.cantidad)}
                    onFocus={(e) => { setPesoTexto({ sku: r.sku, texto: kilos(r.cantidad) }); e.currentTarget.select(); }}
                    onChange={(e) => setPesoTexto({ sku: r.sku, texto: e.target.value })}
                    onBlur={() => confirmarPeso(r)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); (e.target as HTMLInputElement).blur(); inputRef.current?.focus(); } }}
                    aria-label="Kilos"
                    data-cantidad-de={r.sku}
                    title="Escribí los gramos (350) o los kilos con coma (0,350) y Enter"
                    className="order-3 h-11 w-20 shrink-0 rounded-xl border border-black/15 bg-white text-center text-xl font-bold tabular-nums text-tinta outline-none focus:border-marca focus:ring-4 focus:ring-marca/15 sm:order-none sm:h-12 sm:w-24 sm:text-2xl"
                  />
                  ) : (
                  <input
                    type="number" inputMode={r.porPeso ? 'decimal' : 'numeric'} min={r.porPeso ? 0.001 : 1} max={999} step={r.porPeso ? 0.001 : 1} value={r.cantidad}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => { const v = Number(e.target.value); const n = r.porPeso ? Math.max(0.001, Math.min(999, Math.round((v || 0.001) * 1000) / 1000)) : Math.max(1, Math.min(999, Math.round(v || 1))); setCarrito((c) => c.map((x) => (x.sku === r.sku ? { ...x, cantidad: n } : x))); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); (e.target as HTMLInputElement).blur(); inputRef.current?.focus(); } }}
                    aria-label="Cantidad"
                    data-cantidad-de={r.sku}
                    title="Escribí la cantidad y Enter"
                    className="order-3 h-11 w-16 shrink-0 rounded-xl border border-black/15 bg-white text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none text-xl font-bold tabular-nums text-tinta outline-none focus:border-marca focus:ring-4 focus:ring-marca/15 sm:order-none sm:h-12 sm:w-20 sm:text-2xl"
                  />
                  )}
                  {r.porPeso ? <span className="order-3 w-11 shrink-0 text-center text-sm text-tinta/60 sm:order-none sm:w-12">kg</span> : <button type="button" onClick={() => cambiarCantidad(r.sku, 1)} className={unir('order-3 size-11 shrink-0 rounded-xl bg-crema-hondo text-2xl text-tinta active:scale-95 sm:order-none sm:size-12', FOCO)} aria-label="Sumar">+</button>}
                  <span className="importe order-3 ml-auto shrink-0 text-right text-lg font-bold text-tinta sm:order-none sm:w-28 sm:text-xl">{pesos(precioDe(r) * r.cantidad)}</span>
                  <button type="button" onClick={() => quitar(r.sku)} className={unir('order-2 grid h-11 w-10 shrink-0 place-items-center self-start rounded-xl text-tinta/60 hover:text-marca-hondo active:text-marca sm:order-none sm:h-12 sm:self-center', FOCO)} aria-label="Quitar">
                    <IconoCerrar className="size-6" />
                  </button>
                  {sel && !sinRed && (
                    <button
                      type="button"
                      onClick={() => setGondola({ sku: r.sku, nombre: r.nombre, precio: '', pin: '', error: '' })}
                      className={unir('order-4 min-h-11 basis-full rounded-xl text-left text-sm font-semibold text-marca-hondo underline underline-offset-2 sm:basis-auto', FOCO)}
                    >
                      En la góndola dice menos
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* acciones del ticket actual */}
          {carrito.length > 0 && (
            <div className="flex shrink-0 flex-wrap gap-2 pt-2">
              <Boton variante="secundario" onClick={estacionar} icono={<IconoCaja d={ICONO.pausa} className="size-4" />}>
                Estacionar (F6)
              </Boton>
              <Boton
                variante="fantasma"
                onClick={async () => { if (await confirmar({ titulo: '¿Vaciar el ticket actual?', variante: 'peligro', textoConfirmar: 'Vaciar' })) limpiarVenta(); }}
              >
                Vaciar
              </Boton>
            </div>
          )}
        </section>

        {/* DERECHA: total + medios + teclado + cobrar */}
        <section className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-3 shadow-tarjeta lg:min-h-0 lg:overflow-y-auto">
          {/* total */}
          <div className="rounded-xl bg-tinta px-4 py-3 text-white">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-white/70">{unidades} u.</span>
              {subtotalLista > total && <span className="importe text-xs text-crema/60 line-through">{pesos(subtotalLista)}</span>}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-sm text-white/70">Total</span>
              <span className="importe text-4xl font-bold">{pesos(totalFinal)}</span>
            </div>
            {descuento && (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl bg-white/10 py-0.5 pl-2 pr-0.5">
                <span className="text-xs text-ok-suave">Desc. {pesos(descuento.monto)} · aut. {descuento.nombre}</span>
                <button type="button" onClick={() => setDescuento(null)} aria-label="Quitar descuento" className="grid size-9 place-items-center rounded-xl text-white/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                  <IconoCerrar className="size-4" />
                </button>
              </div>
            )}
            {mayorista && (
              <div className="mt-1 rounded-xl bg-dorado/25 px-2 py-1 text-center text-xs font-semibold tracking-wide text-dorado">
                PRECIO MAYORISTA
              </div>
            )}
          </div>

          {/* toggle mayorista: cambia la lista de precios de toda la venta */}
          <button
            type="button"
            aria-pressed={mayorista}
            onClick={() => setMayorista((v) => !v)}
            className={unir(
              'min-h-11 rounded-xl border-2 py-2.5 text-sm font-semibold active:scale-[0.98]',
              mayorista ? 'border-dorado bg-dorado text-tinta' : 'border-black/10 bg-white text-tinta/70',
              FOCO,
            )}
          >
            {mayorista ? '★ Vendiendo MAYORISTA' : 'Precio mayorista'}
          </button>

          {carrito.length > 0 && !descuento && (
            <button
              type="button"
              onClick={() => { setModalExtra('descuento'); setDescBuf(''); setPinBuf(''); }}
              className={unir('-mt-1 inline-flex min-h-9 items-center self-end rounded-sm text-xs font-semibold text-marca-hondo underline underline-offset-2', FOCO)}
            >
              % Descuento con autorización
            </button>
          )}

          {/* medios: camino rápido (1 toque) o dividido (chips) */}
          {!dividido ? (
            <>
              {/* Sin red, solo EFECTIVO. El posnet y el QR están muertos igual
                  (necesitan internet propio), y la cuenta corriente sería vender
                  a ciegas: el saldo y el tope no se pueden verificar hasta que
                  vuelva la conexión, y el rechazo llegaría con el cliente ya ido. */}
              {sinRed && (
                <p className="rounded-xl bg-marca-suave px-3 py-2 text-xs font-medium text-marca-hondo">
                  Sin conexión: solo efectivo{dolar ? ' (pesos o dólares)' : ''}. La venta queda guardada en esta máquina y se envía sola al volver la red.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {medios.map((m) => {
                  // sin red, efectivo; y dólares si la cotización ya está guardada en la máquina
                  const bloqueado = (sinRed && m.id !== 'efectivo' && !(m.id === 'dolares' && dolar)) || (m.id === 'dolares' && !dolar);
                  const elegido = medio === m.id && terminal === m.terminal;
                  return (
                  <button
                    key={m.id + (m.terminal ?? '')}
                    type="button"
                    disabled={bloqueado}
                    aria-pressed={elegido}
                    title={bloqueado ? (m.id === 'dolares' ? 'Todavía no hay cotización del dólar' : 'Sin conexión: solo efectivo') : undefined}
                    onClick={() => { setMedio(m.id); setTerminal(m.terminal); }}
                    className={unir(
                      'min-h-12 rounded-xl border-2 px-2 py-3 text-base font-medium active:scale-[0.98] disabled:opacity-30',
                      elegido ? 'border-tinta bg-tinta text-white' : 'border-black/10 bg-white text-tinta',
                      FOCO,
                    )}
                  >
                    {m.label}
                  </button>
                  );
                })}
              </div>
              <div className="-mt-1 flex flex-wrap items-center justify-between gap-x-3">
                {enPrueba ? <p className="min-w-0 flex-1 text-xs font-medium text-atencion">Modo prueba: solo se anota la forma de pago. El cobro de verdad va en el otro sistema.</p> : NOTA_MEDIO[medio] ? <p className="min-w-0 flex-1 text-xs text-tinta/60">{medio === 'tarjeta' && terminal ? `Cobrá en el posnet ${TERMINAL_LABEL[terminal] ?? terminal}` : NOTA_MEDIO[medio]}</p> : <span />}
                <button type="button" onClick={activarDividido} className={unir('inline-flex min-h-9 shrink-0 items-center rounded-sm text-xs font-semibold text-marca-hondo underline underline-offset-2', FOCO)}>
                  Dividir pago
                </button>
              </div>
              {/* EN DÓLARES: el total pasado a dólares con el blue de Ámbito (3/12/2026) */}
              {esDolaresSimple && dolar && (
                <div className="rounded-xl border-2 border-black/10 bg-white px-3 py-2.5">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="text-sm text-tinta/70">Total en dólares</span>
                    <span className="importe text-2xl font-bold text-tinta">{textoUsd(comoDolares(totalFinal, dolar.valor))}</span>
                  </p>
                  <p className="text-xs text-tinta/60">Blue de Ámbito, venta {pesos(dolar.valor)} · {deCuando(dolar.fechaFuente)}</p>
                  {dolar.vieja && <p className="mt-1 text-xs font-semibold text-marca-hondo">No se pudo actualizar desde {deCuando(dolar.verificadaEn)}: avisá a administración.</p>}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-1.5 rounded-xl border-2 border-black/10 p-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className={ROTULO}>Pago dividido</span>
                <button type="button" onClick={salirDividido} className={unir('inline-flex min-h-9 items-center rounded-sm text-xs text-tinta/60 underline', FOCO)}>volver a un solo medio</button>
              </div>
              {pagos.map((p, i) => {
                const sel = foco?.tipo === 'pago' && foco.idx === i;
                const enUsd = p.medio === 'dolares';
                return (
                  <div key={i} className={'flex items-center gap-2 rounded-xl border-2 py-1 pl-3 pr-1 ' + (sel ? 'border-marca bg-marca-suave' : 'border-transparent bg-crema/60')}>
                    <span className="min-w-0 flex-1 break-words text-sm font-medium">
                      {p.medio === 'tarjeta' && p.terminal ? `Tarjeta ${TERMINAL_LABEL[p.terminal] ?? p.terminal}` : MEDIO_LABEL[p.medio] ?? p.medio}
                      {enUsd && <span className="block text-xs font-normal text-tinta/60">cubre {pesos(pagosVenta[i]?.monto ?? 0)}{dolar ? ` · a ${pesos(dolar.valor)}` : ''}</span>}
                    </span>
                    <button type="button" onClick={() => { setFoco({ tipo: 'pago', idx: i }); setCantBuf(''); }} className={unir('importe min-h-11 shrink-0 rounded-xl px-1 text-lg font-semibold', FOCO)}>
                      {enUsd ? textoUsd(p.usd ?? 0) : pesos(p.monto)}
                    </button>
                    <button type="button" onClick={() => quitarPago(i)} className={unir('grid size-11 shrink-0 place-items-center rounded-xl text-tinta/60 hover:text-marca-hondo', FOCO)} aria-label="Quitar pago">
                      <IconoCerrar className="size-5" />
                    </button>
                  </div>
                );
              })}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {medios.map((m) => (
                  <button key={m.id + (m.terminal ?? '')} type="button" onClick={() => agregarPago(m)} className={unir('min-h-11 rounded-xl border border-black/10 bg-white px-1 py-2 text-xs font-medium active:scale-[0.98]', FOCO)}>
                    + {m.label}
                  </button>
                ))}
              </div>
              <p className={'flex items-center justify-center gap-1 text-center text-sm font-semibold ' + (restante === 0 ? 'text-ok' : 'text-marca-hondo')}>
                {restante === 0 ? <><IconoOk className="size-4 shrink-0" />Pagos completos</> : restante > 0 ? `Falta asignar ${pesos(restante)}` : `Sobran ${pesos(-restante)}`}
              </p>
              {vueltoUsd > 0 && (
                <p className="importe rounded-xl bg-ok-suave px-3 py-2 text-center text-base font-semibold text-ok">Vuelto {pesos(vueltoUsd)} en pesos</p>
              )}
            </div>
          )}

          {/* display del teclado: cantidad / monto de pago / paga con */}
          {tecladoVisible && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-crema/60 px-4 py-2.5">
              {lineaFoco ? (
                <>
                  <span className="mr-2 min-w-0 break-words text-sm text-tinta/70">Cantidad · {lineaFoco.nombre}</span>
                  <span className="importe text-2xl font-semibold">{lineaFoco.cantidad}</span>
                </>
              ) : pagoFoco ? (
                pagoFoco.medio === 'dolares' ? (
                  <>
                    <span className="mr-2 truncate text-sm text-tinta/70">Dólares que entrega</span>
                    <span className="importe text-2xl font-semibold">{textoUsd(pagoFoco.usd ?? 0)}</span>
                  </>
                ) : (
                  <>
                    <span className="mr-2 truncate text-sm text-tinta/70">Monto · {MEDIO_LABEL[pagoFoco.medio]}</span>
                    <span className="importe text-2xl font-semibold">{pesos(pagoFoco.monto)}</span>
                  </>
                )
              ) : esDolaresSimple ? (
                <>
                  <span className="text-sm text-tinta/70">Paga con</span>
                  <span className="importe text-2xl font-semibold">{textoUsd(pagaUsdN)}</span>
                </>
              ) : (
                <>
                  <span className="text-sm text-tinta/70">Paga con</span>
                  <span className="importe text-2xl font-semibold">{pagaCon ? pesos(pagaConN) : '$0'}</span>
                </>
              )}
            </div>
          )}

          {/* atajos de efectivo */}
          {!lineaFoco && !pagoFoco && esEfectivoSimple && (
            <div className="grid grid-cols-4 gap-2">
              <button type="button" onClick={() => setPagaCon(String(total))} className={unir('min-h-11 rounded-xl border border-ok/20 bg-ok-suave py-2.5 text-sm font-semibold text-ok active:scale-[0.98]', FOCO)}>Justo</button>
              {[1000, 2000, 5000].map((n) => (
                <button key={n} type="button" onClick={() => sumarCash(n)} className={unir('min-h-11 rounded-xl border border-black/10 bg-white py-2.5 text-sm font-medium active:scale-[0.98]', FOCO)}>+{n / 1000}k</button>
              ))}
            </div>
          )}

          {/* atajos de dólares: lo justo y los billetes redondos */}
          {!lineaFoco && !pagoFoco && esDolaresSimple && dolar && (
            <div className="grid grid-cols-4 gap-2">
              {billetesSugeridos(totalFinal, dolar.valor).map((n, i) => (
                <button key={n} type="button" onClick={() => { setFoco(null); setPagaUsd(String(n)); }} className={unir('importe min-h-11 rounded-xl border py-2.5 text-sm font-semibold active:scale-[0.98]', i === 0 ? 'border-ok/20 bg-ok-suave text-ok' : 'border-black/10 bg-white text-tinta', FOCO)}>
                  {textoUsd(n)}
                </button>
              ))}
            </div>
          )}

          {/* teclado numérico */}
          {tecladoVisible && (
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => tecla(k)}
                  aria-label={k === 'C' ? 'Borrar todo' : k === '⌫' ? 'Borrar' : undefined}
                  className={unir(
                    'rounded-xl py-3.5 text-2xl font-medium active:scale-95 sm:py-4',
                    k === 'C' ? 'bg-marca-suave text-marca-hondo' : k === '⌫' ? 'bg-tinta/5 text-tinta' : 'bg-crema text-tinta',
                    FOCO,
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          )}

          {vuelto != null && (
            <div className={`importe rounded-xl px-4 py-3 text-center text-lg font-semibold ${vuelto < 0 ? 'bg-marca-suave text-marca-hondo' : 'bg-ok-suave text-ok'}`}>
              {vuelto < 0 ? `Faltan ${pesos(-vuelto)}` : `Vuelto ${pesos(vuelto)}`}
            </div>
          )}
          {cobroUsd && (
            <div className={`rounded-xl px-4 py-3 text-center ${cobroUsd.falta > 0 ? 'bg-marca-suave text-marca-hondo' : 'bg-ok-suave text-ok'}`}>
              <p className="importe text-lg font-semibold">
                {cobroUsd.falta > 0 ? `Faltan ${pesos(cobroUsd.falta)}` : `Vuelto ${pesos(cobroUsd.vuelto)} en pesos`}
              </p>
              <p className="importe text-xs opacity-80">{textoUsd(pagaUsdN)} × {pesos(dolar?.valor ?? 0)} = {pesos(cobroUsd.recibido)}</p>
              {cobroUsd.falta > 0 && <p className="text-xs">Pedí más dólares o tocá «Dividir pago» para el resto.</p>}
            </div>
          )}

          {faltaCliente && (
            <p className="rounded-xl bg-marca-suave px-3 py-2 text-center text-sm text-marca-hondo">
              {comprobante === 'A' ? 'Factura A: cargá el CUIT del receptor' : 'Cuenta corriente: identificá al cliente (F3)'}
            </p>
          )}

          {/* Pedir el DNI ANTES de cobrar. Sin DNI la venta no queda asociada a
              nadie y el cliente nunca junta las 3 compras que arman su perfil:
              es lo que convierte la caja en historia del cliente. No es
              obligatorio —hay quien no lo quiere dar— pero hay que preguntarlo,
              así que el pedido está a la vista y se salta con un toque. */}
          {!faltaCliente && carrito.length > 0 && !cliente && dni.trim().length < 7 && !sinDni && (
            <div className="rounded-xl bg-tinta px-3 py-2.5 text-center text-white">
              <p className="text-sm font-medium">¿Me decís tu DNI?</p>
              <p className="mt-0.5 text-xs text-white/70">
                Con 3 compras el sistema le arma su perfil y le recomienda lo que lleva siempre.
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <Boton variante="secundario" tamano="chico" onClick={() => dniRef.current?.focus()}>
                  Cargar DNI (F3)
                </Boton>
                <button type="button" onClick={() => setSinDni(true)} className="inline-flex min-h-9 items-center rounded-sm text-xs text-white/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                  No quiere darlo
                </button>
              </div>
            </div>
          )}

          {/* cobrar (escritorio: botón grande al pie; celular: barra fija de abajo) */}
          {pantallaAncha && (
            <button
              type="button"
              onClick={cobrar}
              disabled={cobrarDeshabilitado}
              className={unir('mt-auto rounded-2xl bg-marca py-6 text-2xl font-semibold text-white transition-colors hover:bg-marca-hondo active:scale-[0.98] disabled:opacity-40', FOCO)}
            >
              {textoCobrar}
            </button>
          )}

          {/* última venta: reimprimir / anular */}
          {ultima && (
            <div className="flex gap-2 *:flex-1">
              <Boton variante="secundario" onClick={() => void reimprimir(ultima.ventaId, ultima.ticket)} icono={<IconoCaja d={ICONO.imprimir} className="size-4" />}>
                Reimprimir (F8)
              </Boton>
              <Boton
                variante="secundario"
                onClick={() => void abrirNotaUltima(ultima.ventaId)}
              >
                Nota
              </Boton>
              <Boton variante="peligro" onClick={() => setAnulando({ id: ultima.ventaId, total: ultima.ticket.total })}>
                Anular última
              </Boton>
            </div>
          )}

          <p className="-mt-1 hidden text-center text-xs text-tinta/60 sm:block">
            C + cantidad + Enter = cantidad del último producto · 6* y escaneá = 6 unidades · etiqueta de balanza = entra con su peso/cantidad · F2 comprobante · F3 cliente · F4 medio · F6 estacionar · F7 mi turno · F8 reimprimir · F9 stock · F12 cobrar · F10 salir
          </p>

          {estado && (
            <p role={estado.tipo === 'error' ? 'alert' : 'status'} className={'rounded-xl px-3 py-3 text-base ' + (estado.tipo === 'ok' ? 'bg-ok-suave text-ok' : 'bg-marca-suave text-marca-hondo')}>
              {estado.texto}
            </p>
          )}
        </section>
      </div>

      {/* celular y tableta: Cobrar siempre a mano, fijo abajo */}
      {!pantallaAncha && (
        <BarraInferior etiqueta="Cobrar">
          <button
            type="button"
            onClick={cobrar}
            disabled={cobrarDeshabilitado}
            className={unir('min-h-14 w-full rounded-2xl bg-marca px-4 text-xl font-semibold text-white transition-colors hover:bg-marca-hondo active:scale-[0.98] disabled:opacity-40', FOCO)}
          >
            {textoCobrar}
          </button>
        </BarraInferior>
      )}

      {/* ---- modal apertura / cierre de caja ---- */}
      <Modal
        abierto={!!(modalCaja || arqueo)}
        onCerrar={cerrarModalCaja}
        titulo={arqueo ? 'Cierre de caja' : modalCaja === 'abrir' ? 'Abrir caja' : 'Cerrar caja · arqueo'}
        descripcion={arqueo ? undefined : modalCaja === 'abrir' ? 'Elegí tu línea de caja e ingresá la base de efectivo.' : 'Así va la caja. Contá el efectivo del cajón e ingresá el total: el sistema compara contra lo que tiene que haber.'}
        bloquearCierre={(!arqueo && modalCaja === 'abrir') || cerrando}
        cerrarAlTocarAfuera={false}
        pie={arqueo ? (
          <Boton anchoCompleto onClick={() => { setArqueo(null); setSesionCerradaId(null); setModalCaja('abrir'); }}>
            Listo
          </Boton>
        ) : modalCaja === 'abrir' ? (
          <>
            {/* sin abrir la caja también se llega a los pedidos (21/11/2026) */}
            <BotonLink variante="fantasma" href="/inicio">Menú</BotonLink>
            <BotonLink variante="secundario" href="/pedidos">Ir a Pedidos</BotonLink>
            <Boton onClick={abrirCaja} disabled={!cajaElegida || cajas.length === 0}>
              {cajas.find((c) => c.id === cajaElegida)?.sesionAbierta ? 'Retomar sesión' : 'Abrir caja'}
            </Boton>
          </>
        ) : (
          <>
            <Boton variante="secundario" onClick={() => setModalCaja(null)}>Cancelar</Boton>
            <Boton onClick={cerrarCaja} disabled={cerrando || montoBuf === '' || ((dolaresTurno ?? 0) > 0 && usdBuf === '')} cargando={cerrando}>
              {cerrando ? 'Cerrando…' : 'Cerrar y arquear'}
            </Boton>
          </>
        )}
      >
        {arqueo ? (
          <>
            {sesionCerradaId && <ResumenCierre sesionId={sesionCerradaId} />}
            <div className={'space-y-1.5 text-tinta' + (sesionCerradaId ? ' hidden' : '')}>
              <p className="flex justify-between gap-3"><span className="text-tinta/70">Efectivo esperado</span><span className="importe font-semibold">{pesos(arqueo.esperado)}</span></p>
              <p className="flex justify-between gap-3"><span className="text-tinta/70">Contado</span><span className="importe font-semibold">{pesos(arqueo.contado)}</span></p>
              <p className={'flex justify-between gap-3 rounded-xl px-2 py-1.5 ' + (arqueo.diferencia === 0 ? 'bg-ok-suave text-ok' : 'bg-marca-suave text-marca-hondo')}>
                <span>Diferencia</span>
                <span className="importe inline-flex items-center gap-1 font-bold">{arqueo.diferencia === 0 ? <>Sin diferencia <IconoOk className="size-4 shrink-0" /></> : pesos(arqueo.diferencia)}</span>
              </p>
            </div>
          </>
        ) : modalCaja === 'abrir' ? (
          <>
            <div className="grid gap-1.5">
              {cajas.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={cajaElegida === c.id}
                  onClick={() => setCajaElegida(c.id)}
                  className={unir('min-h-11 rounded-xl border-2 px-3 py-2.5 text-left', cajaElegida === c.id ? 'border-marca bg-marca-suave' : 'border-black/10', FOCO)}
                >
                  <span className="font-semibold text-tinta">
                    {c.nombre}
                    {c.sucursal?.nombre ? <span className="font-normal text-tinta/60"> · {c.sucursal.nombre}</span> : null}
                  </span>
                  <span className="block text-xs text-tinta/60">
                    {c.sesionAbierta ? `Abierta por ${c.sesionAbierta.usuario?.nombre ?? '—'} · se retoma la sesión` : 'Cerrada · se abre nueva sesión'}
                  </span>
                </button>
              ))}
              {cajas.length === 0 && <p className="text-sm text-tinta/60">No hay cajas configuradas (se pueden crear desde Cierres).</p>}
            </div>
            {!cajas.find((c) => c.id === cajaElegida)?.sesionAbierta && (
              <Entrada
                value={montoBuf}
                onChange={(e) => setMontoBuf(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Base de efectivo (ej: 20000)"
                aria-label="Base de efectivo"
                inputMode="numeric"
                className="mt-3"
              />
            )}
          </>
        ) : (
          <>
            {sesion && <div className="rounded-xl border border-black/[0.06] p-3"><ResumenCierre sesionId={sesion.sesionId} imprimible={false} /></div>}
            <Entrada
              value={montoBuf}
              onChange={(e) => setMontoBuf(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="Efectivo contado (pesos)"
              aria-label="Efectivo contado en pesos"
              inputMode="numeric"
              autoFocus
              className="mt-3"
            />
            {/* en el turno entraron dólares: se cuentan aparte (3/12/2026) */}
            {(dolaresTurno ?? 0) > 0 && (
              <div className="mt-3">
                <p className="mb-1 text-sm text-tinta/70">En este turno entraron <b className="importe text-tinta">{textoUsd(dolaresTurno ?? 0)}</b>. Contalos aparte:</p>
                <Entrada
                  value={usdBuf}
                  onChange={(e) => setUsdBuf(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="Dólares contados (US$)"
                  aria-label="Dólares contados"
                  inputMode="numeric"
                />
              </div>
            )}
            {cola.length > 0 && (
              <Aviso tono="atencion" className="mt-2">
                {cuantos(cola.length, 'venta')} sin mandar. Al cerrar se {cola.length === 1 ? 'manda' : 'mandan'} primero. Si no hay conexión, la caja no se cierra hasta que {cola.length === 1 ? 'salga' : 'salgan'}.
              </Aviso>
            )}
          </>
        )}
      </Modal>

      {/* ---- el dólar blue de Ámbito ---- */}
      <Modal
        abierto={verDolar}
        onCerrar={() => { setVerDolar(false); setTimeout(() => inputRef.current?.focus(), 60); }}
        titulo="Dólar blue · Ámbito"
        descripcion="Con este valor la caja pasa a pesos lo que el cliente paga en dólares."
        pie={<>
          <Boton variante="secundario" onClick={actualizarDolarAhora} cargando={actualizandoDolar}>{actualizandoDolar ? 'Leyendo…' : 'Actualizar ahora'}</Boton>
          <Boton onClick={() => setVerDolar(false)}>Listo</Boton>
        </>}
      >
        {dolar ? (
          <div className="space-y-3 text-tinta">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border-2 border-black/10 px-4 py-3">
                <p className={ROTULO}>Compra</p>
                <p className="importe text-3xl font-bold">{pesos(dolar.compra)}</p>
              </div>
              <div className="rounded-xl bg-tinta px-4 py-3 text-white">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-white/60">Venta · la usa la caja</p>
                <p className="importe text-3xl font-bold">{pesos(dolar.venta)}</p>
              </div>
            </div>
            <p className="text-sm text-tinta/70">Publicado por Ámbito {deCuando(dolar.fechaFuente)}. Se vuelve a leer cada 10 minutos.</p>
            {dolar.vieja && (
              <Aviso tono="error" titulo="No se pudo actualizar">
                La última lectura buena es de {deCuando(dolar.verificadaEn)}. Tocá «Actualizar ahora» o avisá a administración.
              </Aviso>
            )}
            {dolarDias && dolarDias.length > 0 && (
              <div>
                <p className={ROTULO}>Los últimos días</p>
                <ul className="mt-1 divide-y divide-black/5">
                  {dolarDias.map((d) => (
                    <li key={d.dia} className="flex justify-between gap-3 py-1.5 text-sm">
                      <span className="text-tinta/70">{new Date(`${d.dia}T12:00:00-03:00`).toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit' })}</span>
                      <span className="importe">compra {pesos(d.compra)} · venta <b>{pesos(d.venta)}</b></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <Aviso tono="atencion" titulo="Todavía no hay cotización">Hasta que cargue, no se puede cobrar en dólares. Tocá «Actualizar ahora».</Aviso>
        )}
      </Modal>

      <AnularTicket
        ticket={anulando}
        onCerrar={() => setAnulando(null)}
        onAnulado={() => { if (anulando && ultima?.ventaId === anulando.id) setUltima(null); setTurnoClave((n) => n + 1); }}
      />
      <Modal
        abierto={!!gondola}
        onCerrar={() => setGondola(null)}
        bloquearCierre={procesando}
        cerrarAlTocarAfuera={false}
        titulo="El precio de la góndola"
        descripcion={gondola ? `${gondola.nombre}. Se cobra el de la góndola con el PIN de un encargado y administración lo ve para corregirlo.` : undefined}
        pie={
          <>
            <Boton variante="secundario" onClick={() => setGondola(null)} disabled={procesando}>Cancelar</Boton>
            <Boton onClick={() => void aplicarGondola()} cargando={procesando}>{procesando ? 'Verificando…' : 'Cobrar ese precio'}</Boton>
          </>
        }
      >
        {gondola && (
          <div className="grid gap-2">
            <label className="text-sm font-semibold text-tinta" htmlFor="gondola-precio">Cuánto dice la góndola</label>
            <Entrada
              id="gondola-precio" inputMode="decimal" autoFocus prefijo="$" value={gondola.precio}
              onChange={(e) => {
                // con puntos de miles, y coma para los centavos
                const [entero, ...dec] = e.target.value.replace(/[^\d,]/g, '').split(',');
                setGondola({ ...gondola, error: '', precio: entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec.length ? `,${dec.join('').slice(0, 2)}` : '') });
              }}
            />
            <label className="text-sm font-semibold text-tinta" htmlFor="gondola-pin">PIN del encargado</label>
            <Entrada id="gondola-pin" type="password" inputMode="numeric" autoComplete="off" value={gondola.pin} onChange={(e) => setGondola({ ...gondola, error: '', pin: e.target.value })} />
            {gondola.error && <Aviso tono="error">{gondola.error}</Aviso>}
          </div>
        )}
      </Modal>

      {/* ---- ventas sin mandar: a la vista hasta que el servidor las confirma ---- */}
      <Modal
        abierto={verCola}
        onCerrar={() => setVerCola(false)}
        titulo={cola.length ? `${cuantos(cola.length, 'venta')} sin mandar` : 'No queda ninguna venta sin mandar'}
        descripcion="Están guardadas en esta computadora y se mandan solas cuando hay conexión. Ninguna se borra hasta que el sistema confirma que la registró."
        pie={
          <>
            <Boton variante="secundario" onClick={() => setVerCola(false)}>Cerrar</Boton>
            {cola.length > 0 && <Boton onClick={() => void mandarAhora()} cargando={mandandoCola}>{mandandoCola ? 'Mandando…' : 'Mandar ahora'}</Boton>}
          </>
        }
      >
        <ul className="grid gap-2">
          {cola.map((v) => (
            <li key={v.ventaId} className="rounded-xl border border-black/[0.06] p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold text-tinta">Ticket {v.ventaId.slice(-8).toUpperCase()}</span>
                <span className="importe font-bold text-tinta">{pesos(v.ticket?.total ?? 0)}</span>
              </div>
              <p className="text-tinta/60">{new Date(v.ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })} · {(v.body?.pagos ?? []).map((p: any) => MEDIO_LABEL[p.medio] ?? 'Otro medio').join(' + ')}</p>
              {v.problema
                ? <TextoClaro texto={v.problema} className="mt-1 font-medium text-marca-hondo" />
                : <p className="mt-1 text-tinta/70">Esperando conexión</p>}
              {v.recibida && <p className="mt-1 text-ok">El sistema ya tiene una copia: la revisa administración.</p>}
            </li>
          ))}
        </ul>
      </Modal>

      {/* ---- modales: descuento / movimiento de efectivo / devolución ---- */}
      <Modal
        abierto={!!modalExtra}
        onCerrar={() => setModalExtra(null)}
        titulo={modalExtra === 'descuento' ? 'Descuento con autorización' : modalExtra === 'movimiento' ? 'Movimiento de efectivo' : 'Devolución de venta'}
        descripcion={
          modalExtra === 'descuento' ? 'Un gerente o el dueño autoriza con su PIN de firma. Queda auditado.'
          : modalExtra === 'movimiento' ? 'Ingresos (cambio) o retiros (a tesorería). Entra al arqueo del cierre.'
          : !devVenta ? 'Elegí la venta (últimas 24 h).'
          : 'Marcá qué se devuelve (repone stock y emite nota de crédito).'
        }
        bloquearCierre={procesando}
        cerrarAlTocarAfuera={false}
        pie={
          modalExtra === 'descuento' ? (
            <>
              <Boton variante="secundario" onClick={() => setModalExtra(null)}>Cancelar</Boton>
              <Boton onClick={aplicarDescuento} cargando={procesando}>{procesando ? 'Verificando…' : 'Autorizar'}</Boton>
            </>
          ) : modalExtra === 'movimiento' ? (
            <>
              <Boton variante="secundario" onClick={() => setModalExtra(null)}>Cancelar</Boton>
              <Boton onClick={registrarMovimiento} cargando={procesando} disabled={retiroSinEfectivo}>{procesando ? 'Guardando…' : 'Registrar'}</Boton>
            </>
          ) : !devVenta ? (
            <Boton variante="secundario" onClick={() => setModalExtra(null)}>Cancelar</Boton>
          ) : (
            <>
              <Boton variante="secundario" onClick={() => setDevVenta(null)}>Volver</Boton>
              <Boton onClick={confirmarDevolucion} cargando={procesando}>{procesando ? 'Procesando…' : 'Confirmar devolución'}</Boton>
            </>
          )
        }
      >
        {modalExtra === 'descuento' && (
          <div className="space-y-2">
            <Entrada
              value={descBuf}
              onChange={(e) => setDescBuf(e.target.value.replace(/[^\d]/g, ''))}
              placeholder={`Monto a descontar (total ${pesos(total)})`}
              aria-label="Monto a descontar"
              inputMode="numeric"
              autoFocus
            />
            <Entrada
              value={pinBuf}
              onChange={(e) => setPinBuf(e.target.value)}
              placeholder="PIN del supervisor"
              aria-label="PIN del supervisor"
              type="password"
              inputMode="numeric"
            />
          </div>
        )}

        {modalExtra === 'movimiento' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {(['ingreso', 'egreso'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={movTipo === t}
                  onClick={() => setMovTipo(t)}
                  className={unir('min-h-11 rounded-xl border-2 py-3 font-medium', movTipo === t ? 'border-tinta bg-tinta text-white' : 'border-black/10 bg-white text-tinta', FOCO)}
                >
                  {t === 'ingreso' ? '↓ Ingreso' : '↑ Retiro'}
                </button>
              ))}
            </div>
            <Entrada
              value={movMonto}
              onChange={(e) => setMovMonto(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="Monto"
              aria-label="Monto"
              inputMode="numeric"
            />
            <Entrada
              value={movMotivo}
              onChange={(e) => setMovMotivo(e.target.value)}
              placeholder={movTipo === 'ingreso' ? 'Motivo (ej: cambio de tesorería)' : 'Motivo (ej: retiro a tesorería)'}
              aria-label="Motivo"
            />
            {/* lo que hay en efectivo: el retiro no puede dejar la caja en negativo (3/12/2026) */}
            {movTipo === 'egreso' && efectivoCaja !== null && (
              efectivoCaja <= 0
                ? <Aviso tono="error" titulo="No hay efectivo en la caja">La caja está en {pesos(0)}: no se puede retirar.</Aviso>
                : Number(movMonto) > efectivoCaja
                  ? <Aviso tono="error" titulo="No alcanza el efectivo">En la caja hay {pesos(efectivoCaja)}: no se puede retirar más que eso.</Aviso>
                  : <p className="text-sm text-tinta/70">En la caja hay <b className="importe font-semibold text-tinta">{pesos(efectivoCaja)}</b> en efectivo.</p>
            )}
          </div>
        )}

        {modalExtra === 'devolucion' && (
          !devVenta ? (
            <div className="grid gap-1.5">
              {devVentas.length === 0 && <p className="text-sm text-tinta/60">No hay ventas completadas hoy.</p>}
              {devVentas.map((v: any) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => elegirParaDevolver(v)}
                  className={unir('min-h-11 rounded-xl border-2 border-black/10 px-3 py-2.5 text-left hover:border-marca', FOCO)}
                >
                  <span className="flex justify-between gap-3">
                    <span className="font-semibold text-tinta">
                      {hora(v.vendida_en)}
                      {v.cliente?.dni ? ` · DNI ${v.cliente.dni}` : ''}
                    </span>
                    <span className="importe shrink-0 font-semibold text-tinta">{pesos(v.total)}</span>
                  </span>
                  <span className="block min-w-0 break-words text-xs text-tinta/60">
                    {(v.items ?? []).map((i: any) => `${i.cantidad}x ${i.producto?.nombre}`).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="grid gap-1.5">
                {(devVenta.items ?? []).map((i: any) => {
                  const sku = i.producto?.sku;
                  const max = Number(i.cantidad);
                  const cant = devolver[sku] ?? 0;
                  return (
                    <div key={sku} className="flex items-center gap-2 rounded-xl bg-crema/60 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block min-w-0 break-words text-sm font-medium text-tinta">{i.producto?.nombre}</span>
                        <span className="text-xs text-tinta/60">{pesos(i.precio_unitario)} c/u · compró {max}</span>
                      </span>
                      <button type="button" aria-label="Devolver uno menos" onClick={() => setDevolver((d) => ({ ...d, [sku]: Math.max(0, (d[sku] ?? 0) - 1) }))} className={unir('size-11 shrink-0 rounded-xl border border-black/10 bg-white text-xl', FOCO)}>−</button>
                      <span className="importe w-7 text-center font-semibold">{cant}</span>
                      <button type="button" aria-label="Devolver uno más" onClick={() => setDevolver((d) => ({ ...d, [sku]: Math.min(max, (d[sku] ?? 0) + 1) }))} className={unir('size-11 shrink-0 rounded-xl bg-crema-hondo text-xl text-tinta', FOCO)}>+</button>
                    </div>
                  );
                })}
              </div>
              <label className="mt-3 block text-sm font-semibold text-tinta" htmlFor="dev-medio">Cómo se devuelve la plata</label>
              <Selector id="dev-medio" value={devMedio} onChange={(e) => setDevMedio(e.target.value as typeof devMedio)} className="mt-1">
                <option value="efectivo">En efectivo (sale de la caja)</option>
                <option value="mercadopago">Por Mercado Pago (vuelve sola)</option>
                <option value="otro">Otro medio</option>
              </Selector>
              <p className="mt-1 text-xs text-tinta/70">
                {cobradaPorPedidosYa(devVenta) && devMedio !== 'efectivo' ? 'Se cobró por PedidosYa: la plata la devuelve PedidosYa, no sale de esta caja.'
                  : devMedio === 'mercadopago' ? 'Solo si se pagó con Mercado Pago. La autoriza un dueño: con su PIN acá o a distancia desde su celular.'
                  : devMedio === 'otro' ? 'Si se pagó con tarjeta, devolvela en el mismo posnet con el que se cobró.'
                  : 'Queda anotada como egreso de esta caja.'}
              </p>
              <Entrada
                value={pinBuf}
                onChange={(e) => setPinBuf(e.target.value)}
                placeholder="PIN del supervisor"
                aria-label="PIN del supervisor"
                type="password"
                inputMode="numeric"
                className="mt-2"
              />
              <button
                type="button"
                onClick={pedirAutorizacionDevolucion}
                disabled={procesando}
                className={unir('mt-2 min-h-11 w-full rounded-xl border-2 border-dashed border-marca/40 px-3 py-3 text-sm font-semibold text-marca-hondo hover:bg-marca-suave disabled:opacity-50', FOCO)}
              >
                ¿No hay supervisor en el local? Pedir autorización a distancia
              </button>
              <p className="mt-1 text-xs text-tinta/60">Les llega por WhatsApp y campanita a los supervisores; cuando uno aprueba, la devolución se hace sola y acá te avisa.</p>
            </>
          )
        )}
      </Modal>

      {/* ---- cobro con el QR de Mercado Pago ---- */}
      <Modal
        abierto={!!cobroMP && cobroMP.estado !== 'omitido'}
        onCerrar={cerrarCobroMP}
        ancho="chico"
        titulo={`Mercado Pago · QR de la caja${cobroMP?.qr ? ` (${cobroMP.qr})` : ''}`}
        bloquearCierre={cobroMPOcupado}
        cerrarAlTocarAfuera={false}
        pie={
          cobroMP?.estado === 'esperando' ? (
            <>
              <Boton variante="secundario" onClick={cancelarCobroMP}>Cancelar cobro</Boton>
              <Boton onClick={registrarIgual} title="Solo si ya viste el pago acreditado en el teléfono o en el Point">
                Ya pagó por fuera: registrar igual
              </Boton>
            </>
          ) : cobroMP?.estado === 'aprobado' && !cobrando && estado?.tipo === 'error' ? (
            <>
              <Boton variante="secundario" onClick={() => fijarCobroMP(null)}>Cerrar</Boton>
              <Boton onClick={() => void cobrar()}>Reintentar el registro</Boton>
            </>
          ) : cobroMP?.estado === 'sin_qr' ? (
            <>
              <Boton variante="secundario" onClick={() => fijarCobroMP(null)}>Cancelar</Boton>
              <Boton onClick={registrarIgual}>Cobrar con el QR fijo (como antes)</Boton>
            </>
          ) : cobroMP?.estado === 'error' ? (
            <>
              <Boton variante="secundario" onClick={() => fijarCobroMP(null)}>Cerrar</Boton>
              <Boton variante="secundario" onClick={registrarIgual}>Registrar igual</Boton>
              <Boton onClick={() => void iniciarCobroMP(cobroMP.monto)}>Reintentar</Boton>
            </>
          ) : undefined
        }
      >
        {cobroMP && (
          <>
            <div className="mb-4 flex items-center gap-3">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-info text-sm font-bold text-white" aria-hidden="true">MP</span>
              <p className="importe text-3xl font-bold leading-tight">{pesos(cobroMP.monto)}</p>
            </div>
            {cobroMP.estado === 'iniciando' && <p className="text-sm text-tinta/70">Mandando el importe al QR…</p>}
            {cobroMP.estado === 'esperando' && (
              <>
                <p className="text-sm">
                  El cliente escanea el <b>QR de esta caja</b> con la app de Mercado Pago: ve <b>{pesos(cobroMP.monto)}</b> ya cargado y solo confirma.
                </p>
                <p role="status" className="mt-3 flex items-center gap-2 text-sm text-tinta/70">
                  <span className="inline-block size-3 shrink-0 animate-pulse rounded-full bg-info motion-reduce:animate-none" />
                  Esperando la confirmación del pago… al aprobarse, la venta se registra e imprime sola.
                </p>
                {cobroMP.aviso && <p className="mt-2 text-sm text-atencion">{cobroMP.aviso}</p>}
                <button type="button" onClick={() => void cambiarQR()} className={unir('mt-3 inline-flex min-h-9 items-center rounded-sm text-xs text-tinta/60 underline', FOCO)}>¿No es este QR? Cambiar</button>
              </>
            )}
            {cobroMP.estado === 'aprobado' && (
              <>
                <p className="flex items-center gap-1 text-sm font-semibold text-ok">
                  <IconoOk className="size-4 shrink-0" />Pago aprobado por Mercado Pago{cobroMP.mpPaymentId ? ` · operación ${cobroMP.mpPaymentId}` : ''}
                </p>
                <p className="mt-1 text-sm text-tinta/70">
                  {cobrando || estado?.tipo !== 'error' ? 'Registrando la venta…' : `El pago está cobrado pero la venta no se pudo registrar: ${estado.texto}`}
                </p>
              </>
            )}
            {cobroMP.estado === 'sin_qr' && (
              <>
                <p className="text-sm">
                  Esta caja todavía no tiene asignado su QR de Mercado Pago. Elegí el QR que está en este mostrador (queda guardado):
                </p>
                <div className="mt-3 grid gap-2">
                  {(cobroMP.opcionesQR ?? []).map((q) => (
                    <button key={q.id} type="button" onClick={() => void vincularQR(q.id)} className={unir('min-h-11 rounded-xl border border-black/15 px-3 py-2 text-left text-sm hover:border-tinta', FOCO)}>
                      <b>{q.nombre}</b>
                      {q.externalId ? <span className="text-tinta/60"> · {q.externalId}</span> : null}
                    </button>
                  ))}
                  {!(cobroMP.opcionesQR ?? []).length && <p className="text-sm text-tinta/60">No hay QR en la cuenta de Mercado Pago de esta sucursal.</p>}
                </div>
              </>
            )}
            {cobroMP.estado === 'error' && (
              <p role="alert" className="text-sm text-marca-hondo">{cobroMP.error}</p>
            )}
          </>
        )}
      </Modal>
      {/* ---- "Mi turno": lo vendido, las facturas y el cambio de medio de pago ---- */}
      {verTurno && sesion && (
        <MiTurno
          key={turnoClave}
          sesionId={sesion.sesionId}
          onAnular={setAnulando}
          cajaNombre={`${sesion.cajaNombre}${sucursalNombre ? ` · ${sucursalNombre}` : ''}`}
          abiertaEn={sesion.abiertaEn}
          onCerrar={() => { setVerTurno(false); setTimeout(() => inputRef.current?.focus(), 60); }}
          onReimprimir={(d) => {
            // el ticket se rearma con lo que quedó guardado en la venta, no con
            // el carrito de ahora (que puede tener otra cosa a medio cobrar)
            const comp = (d.comprobantes ?? []).find((c: any) => ['FA', 'FB', 'FC', 'REM'].includes(c.tipo));
            return reimprimir(d.id, {
              numero: comp ? `${comp.tipo} ${comp.numero}` : undefined,
              etiqueta: comp ? (ETIQUETA_COMP[(comp.tipo === 'FA' ? 'A' : comp.tipo === 'REM' ? 'R' : 'B') as TipoComprobante] ?? 'Ticket') : 'Ticket',
              fecha: new Date(d.vendidaEn).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }),
              items: d.items.map((i: any) => ({ cantidad: i.cantidad, nombre: i.nombre, precioUnitario: i.precioUnitario, total: i.total })),
              total: d.total,
              descuento: d.descuento,
              pagos: d.pagos.map((p: any) => ({ medio: p.medio, monto: p.monto, terminal: p.terminal ?? undefined, usd: p.usd ?? undefined, cotizacion: p.cotizacion ?? undefined })),
              vuelto: d.pagos.reduce((s: number, p: any) => s + (Number(p.vuelto) || 0), 0) || null,
              dni: d.cliente?.dni ?? undefined,
            });
          }}
          onDevolver={(ventaId) => { setVerTurno(false); void abrirDevolucionDeVenta(ventaId); }}
        />
      )}

      {/* ---- nota de la última venta (escrita o en audio) ---- */}
      <Modal abierto={!!notaUltima} onCerrar={() => { setNotaUltima(null); setTimeout(() => inputRef.current?.focus(), 60); }} titulo="Nota del último ticket">
        {notaUltima && (
          <NotasTicket
            ventaId={notaUltima.ventaId}
            notas={notaUltima.notas}
            enfocar
            onGuardada={(notas) => setNotaUltima((n) => (n ? { ...n, notas } : n))}
          />
        )}
      </Modal>

      {/* ---- consulta de stock en ambas sucursales ---- */}
      <Modal abierto={modalStock} onCerrar={() => setModalStock(false)} titulo="Stock por sucursal">
        <div className="relative">
          <Entrada
            ref={stockInputRef}
            value={stockQ}
            onChange={(e) => onBuscarStock(e.target.value)}
            placeholder="Escaneá o buscá el producto…"
            aria-label="Escaneá o buscá el producto"
          />
          {stockBuscando && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-tinta/60">buscando…</span>}
        </div>
        <div className="mt-3">
          {stockQ.trim().length >= 2 && !stockBuscando && stockRes.length === 0 && (
            <p className="py-8 text-center text-sm text-tinta/60">Sin resultados.</p>
          )}
          {stockRes.map((p) => (
            <div key={p.sku} className="mb-2 rounded-xl bg-crema/50 px-4 py-3">
              <p className="break-words font-medium leading-tight text-tinta">{p.nombre}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.sucursales.map((s) => (
                  <span
                    key={s.sucursal}
                    className={'rounded-xl px-3 py-1.5 text-sm font-semibold tabular-nums ' +
                      (s.cantidad > 0 ? 'bg-ok-suave text-ok' : 'bg-marca-suave text-marca-hondo')}
                  >
                    {s.sucursal}: {Math.round(s.cantidad)}
                  </span>
                ))}
                <span className="rounded-xl bg-tinta px-3 py-1.5 text-sm font-semibold tabular-nums text-white">Total {Math.round(p.total)}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-tinta/60">Consulta sin afectar la venta · Esc o F9 para cerrar</p>
      </Modal>

      {dialogo}

      {/* ---- ticket 80mm (solo visible al imprimir) ---- */}
      <TicketPrint t={ticket} />
    </main>
  );
}

// Ticket térmico 80mm: se imprime con el diálogo del navegador (la impresora
// térmica se configura como predeterminada con papel de 80mm, sin márgenes).
function TicketPrint({ t }: { t: TicketData | null }) {
  if (!t) return null;
  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #ticket-odb, #ticket-odb * { visibility: visible; }
          #ticket-odb { position: absolute; left: 0; top: 0; width: 72mm; }
          @page { size: 80mm auto; margin: 2mm; }
        }
        #ticket-odb { display: none; }
        @media print { #ticket-odb { display: block; } }
      `}</style>
      <div id="ticket-odb" style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11.5, color: '#000', lineHeight: 1.35 }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 3 }}>O.D.B</div>
          <div>Outlet de Bebidas</div>
          <div style={{ marginTop: 3 }}>
            {t.numero ?? t.etiqueta}{t.offline ? ' · PENDIENTE DE ENVÍO' : ''}
          </div>
          <div>{t.fecha}</div>
          {t.dni && <div>Cliente: {t.dni}</div>}
          {t.reimpresion && (
            <>
              <div style={{ marginTop: 4, fontWeight: 700, letterSpacing: 1 }}>*** REIMPRESIÓN ***</div>
              <div>{t.reimpresion.vez ? `Copia ${t.reimpresion.vez} · ` : ''}impresa {t.reimpresion.hora}</div>
            </>
          )}
        </div>
        <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
        {t.items.map((i, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ flex: 1, overflow: 'hidden' }}>
              {(i as any).porPeso ? `${Number(i.cantidad).toFixed(3).replace('.', ',')} kg` : `${i.cantidad} x`} {i.nombre.slice(0, 26)}
            </span>
            <span>{pesos(i.total)}</span>
          </div>
        ))}
        <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
        {t.descuento > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Ahorro</span>
            <span>-{pesos(t.descuento)}</span>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700 }}>
          <span>TOTAL</span>
          <span>{pesos(t.total)}</span>
        </div>
        {t.pagos.map((p, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{p.medio === 'dolares' && p.usd ? `Dólares ${textoUsd(p.usd)}${p.cotizacion ? ` a ${pesos(p.cotizacion)}` : ''}` : MEDIO_LABEL[p.medio] ?? p.medio}</span>
            <span>{pesos(p.monto)}</span>
          </div>
        ))}
        {t.vuelto != null && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Vuelto</span>
            <span>{pesos(t.vuelto)}</span>
          </div>
        )}
        <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
        <div style={{ textAlign: 'center' }}>
          {!t.numero && <div>Documento no válido como factura</div>}
          <div style={{ marginTop: 2 }}>¡Gracias por tu compra! 🍷</div>
        </div>
      </div>
    </>
  );
}
