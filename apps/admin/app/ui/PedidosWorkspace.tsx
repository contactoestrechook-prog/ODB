'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { numero, pesos as pesosFmt } from '../lib/formato';
import { textoVisible } from '../lib/texto';
import {
  cantidadLegible, cobroDelPedido, codigoDe, entregaDe, esDomicilio, ESTADOS, haceCuanto, linkWhatsapp, medioConDescuento, origenDe, pedidosRepetidos, pideMedioAlEntregar,
  siguientePaso, sinTomar, telefonoLegible, totalSegunMedio, type PedidoCola as PedidoDeLaCola,
} from '../lib/pedidos';
import { BotonMicrofono } from './BotonMicrofono';
import { FaltantesAlEntregar, faltaDeStock, type FaltaDeStock } from './FaltantesAlEntregar';
import { ModalDespachar } from './EnvioPartes';
import {
  AreaTexto, Aviso, Boton, Cargando, Chips, Entrada, Etiqueta, FOCO, IconoCerrar, Modal, Pestanas, PlacaRoja, TablaResponsiva, Tarjeta, unir,
  useConfirmar, Vacio,
  TextoClaro,
} from './kit';
import { conCodigo } from '../lib/codigo-producto';
import { imprimirComanda } from '../lib/comanda';
import { ComandasEstaPc } from './ComandasEstaPc';
import { AsignarArmado } from './AsignarArmado';
import { ElegirCuentaCorriente, type CuentaElegible } from './ElegirCuentaCorriente';
import { CharlasDeWhatsapp, paraRevisar, useCharlas } from './CharlasDeWhatsapp';
import { CharlaPedido } from './CharlaPedido';
import { EditarPedido, formaLegible, queSeEdita, type ResultadoEdicion } from './EditarPedido';
import { nombrePropio, type NovedadesDeArmado } from './salon/comun';
import { NuevoPedido, type PedidoCargado } from './NuevoPedido';

/** El pedido de la cola, con lo que trae del armado (devuelto, pregunta sin ver). */
type PedidoCola = PedidoDeLaCola & NovedadesDeArmado;

const pesos = (n: any) => pesosFmt(Number(n) || 0);
// Las cifras de arriba, igual que en Aprobaciones: rótulo chico y número grande.
const ROTULO_CIFRA = 'text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60';
const CIFRA = 'importe mt-1 text-2xl font-bold leading-none tracking-tight sm:text-3xl';
// Precio unitario de un renglón interpretado del WhatsApp: el análisis
// (apps/api/src/pedidos › analizarWhatsApp) manda el `precio` vigente de cada
// renglón y la Placa roja muestra "2 × $1.500", el subtotal y el total.
type RenglonWa = { cantidad?: unknown; precio?: unknown };
const precioDe = (it: RenglonWa | null | undefined): number | null => {
  const n = Number(it?.precio);
  return it?.precio != null && it.precio !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

// El filtro de arriba: por dónde entró (6/10/2026; antes mezclaba canal y origen).
const FILTROS = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'bot', etiqueta: 'WhatsApp (bot)' },
  { valor: 'panel', etiqueta: 'Cargados a mano' },
  { valor: 'charla', etiqueta: 'WhatsApp (equipo)' },
  { valor: 'presupuesto', etiqueta: 'Presupuestos' },
  { valor: 'web', etiqueta: 'Tienda web' },
  { valor: 'app', etiqueta: 'App' },
  { valor: 'pedidosya', etiqueta: 'PedidosYa' },
  { valor: 'tiendanube', etiqueta: 'Tiendanube' },
];
const origenClave = (p: PedidoCola) => {
  const o = String(p.origen ?? p.canal);
  return o === 'whatsapp' ? 'panel' : o;
};

// Las tres etapas del tablero, cada una con su color (Leandro, 17/11/2026: «los
// títulos de en qué estadio está cada pedido no se notan casi; diferentes
// colores»). Rojo marca, ciruela (dato-3) y verde: ni azul ni ámbar, que ya usan
// las etiquetas de Tienda web/App y «Sin tomar» (regla: nunca azul + amarillo).
// Las clases van escritas enteras para que Tailwind las encuentre.
type Etapa = {
  paso: number; titulo: string; bajada: string; vacio: string; estados: string[];
  cabecera: string; numero: string; fondo: string; franja: string;
};
const ETAPAS: Etapa[] = [
  {
    paso: 1, titulo: 'Nuevos', bajada: 'Entraron · falta tomarlos y armarlos', vacio: 'No entró nada nuevo', estados: ['recibido', 'pagado'],
    cabecera: 'bg-marca', numero: 'text-marca', fondo: 'bg-marca-suave', franja: 'border-l-marca',
  },
  {
    paso: 2, titulo: 'En preparación', bajada: 'Se están armando', vacio: 'Nadie está armando nada', estados: ['en_preparacion'],
    cabecera: 'bg-dato-3', numero: 'text-dato-3', fondo: 'bg-[#F2EBF4]', franja: 'border-l-dato-3',
  },
  {
    paso: 3, titulo: 'Listos', bajada: 'En la mesa de retiro o esperando reparto', vacio: 'La mesa de retiro está vacía', estados: ['listo'],
    cabecera: 'bg-ok', numero: 'text-ok', fondo: 'bg-ok-suave', franja: 'border-l-ok',
  },
];
const etapaDe = (p: PedidoCola) => ETAPAS.find((e) => e.estados.includes(p.estado)) ?? ETAPAS[0];
// El botón que pasa el pedido a otra columna se pinta del color de esa columna
// (Preparar = ciruela, Marcar listo = verde). El kit no resuelve choques de
// clases: el `!` de Tailwind hace que estas ganen sobre las de la variante.
const BOTON_HACIA: Record<string, { lleno: string; borde: string }> = {
  en_preparacion: {
    lleno: 'bg-dato-3! hover:bg-[#673D74]! focus-visible:outline-dato-3!',
    borde: 'border-dato-3/45! text-dato-3! hover:bg-[#F2EBF4]! focus-visible:outline-dato-3!',
  },
  listo: {
    lleno: 'bg-ok! hover:bg-[#11552F]! focus-visible:outline-ok!',
    borde: 'border-ok/45! text-ok! hover:bg-ok-suave! focus-visible:outline-ok!',
  },
};

const MEDIOS = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'tarjeta', etiqueta: 'Tarjeta' },
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  // se factura y queda en la cuenta del cliente (25/11/2026)
  { valor: 'cta_cte', etiqueta: 'Cuenta corriente' },
];

// "mar 6/10 · 09:54" (toLocaleString daba "mar 6-10, 09:54")
const ZONA = 'America/Argentina/Buenos_Aires';
function cuandoFue(iso: string): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: ZONA }).replace(/[.,]/g, '');
  const [a, m, dd] = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(d).split('-').map(Number);
  const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA });
  return `${dia} ${dd}/${m}${a !== new Date().getFullYear() ? `/${a}` : ''} · ${hora}`;
}

// renglones: cada cambio de una edición, en su renglón (3/12/2026)
type LineaHistorial = { cuando: string; que: string; quien: string | null; tono: 'neutro' | 'ok' | 'atencion' | 'error' | 'info'; reconstruido?: boolean; renglones?: string[] };

/** Lo que se le cuenta a quien editó, cada cosa en su renglón. */
function lineasDeLoEditado(r: ResultadoEdicion, p: PedidoCola): string[] {
  const productos = (r.productos?.length ?? 0) > 0;
  return [
    r.total !== r.totalAntes ? `El total pasó de ${pesos(r.totalAntes)} a ${pesos(r.total)}.` : `El total sigue en ${pesos(r.total)}.`,
    r.avisado ? `Le llegaron los cambios a ${nombrePropio(r.avisado).split(' ')[0]} en el armado y por WhatsApp.` : null,
    productos && r.estado === 'listo' ? 'Ya estaba listo: corregí también la bolsa.' : null,
    r.aliasSalio ? 'Al cliente le llegó el alias para transferir, con el total nuevo.' : r.total !== r.totalAntes && (p.clienteTelefono || p.clienteNombre) ? 'Al cliente no le llegó nada: si hace falta, contale vos el total nuevo.' : null,
    productos ? 'Si ya imprimiste la comanda, imprimila de nuevo.' : null,
  ].filter((x): x is string => !!x);
}

// PEDIDOS: quién lo recibió y quién hizo cada paso (Leandro, 6/10/2026: "llega
// un pedido, a quién le avisa, cómo lo recepciona, en dónde lo hace, en dónde
// nos quedan los datos de quién hizo cada cosa"). Cada tarjeta dice quién lo
// tiene ("Sin tomar" hasta que alguien toca "Lo tomo"), el detalle trae el
// historial completo con nombre y hora, y los terminados se pueden consultar.
export function PedidosWorkspace({ inicial, puedeSimular = false, puedeCargarRepartidor = false, puedeDeshacerEntrega = false }: { inicial: PedidoCola[]; puedeSimular?: boolean; puedeCargarRepartidor?: boolean; puedeDeshacerEntrega?: boolean }) {
  const [pedidos, setPedidos] = useState<PedidoCola[]>(inicial);
  const [vista, setVista] = useState<'curso' | 'terminados' | 'charlas'>('curso');
  // las charlas de WhatsApp sin pedido (14/11/2026): la pestaña muestra cuántas hay para revisar
  const charlas = useCharlas();
  const [terminados, setTerminados] = useState<PedidoCola[] | null>(null);
  const [filtro, setFiltro] = useState('todos');
  const [aviso, setAviso] = useState('');
  // lo que hay que saber después de deshacer un paso (no es un error)
  const [nota, setNota] = useState('');
  const [wa, setWa] = useState(false);
  // «Nuevo pedido» cargado a mano (11/12/2026) y lo que quedó, para decirlo arriba
  const [nuevo, setNuevo] = useState(false);
  const [cargado, setCargado] = useState<PedidoCargado | null>(null);
  const [abierto, setAbierto] = useState<PedidoCola | null>(null);
  // editar un pedido que ya entró (Jaqui, 3/12/2026) y lo que quedó, para mostrarlo en el detalle
  const [editando, setEditando] = useState<PedidoCola | null>(null);
  // si se abrió desde el detalle, «Volver» vuelve al detalle; desde la tarjeta, al tablero
  const [editarDesdeDetalle, setEditarDesdeDetalle] = useState(false);
  const [editado, setEditado] = useState<{ pedidoId: string; lineas: string[]; productos: boolean } | null>(null);
  // un entregado abierto para corregir (8/12/2026): qué falta, hasta que se entrega de nuevo
  const [corrigiendo, setCorrigiendo] = useState<{ pedidoId: string; lineas: string[] } | null>(null);
  // «¿Quién lo arma?» desde la tarjeta, sin abrir el detalle (5/11/2026)
  const [asignando, setAsignando] = useState<PedidoCola | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [entregando, setEntregando] = useState<PedidoCola | null>(null);
  // al entregar faltaba stock: la ventana pregunta si se saca o se reemplaza
  const [falta, setFalta] = useState<{ datos: FaltaDeStock; body: any } | null>(null);
  const { confirmar, pedirTexto, avisar, dialogo } = useConfirmar();
  const timer = useRef<any>(null);
  // despachar un envío: quién lo lleva, acá mismo (caja y depósito no abren Reparto)
  const [despachando, setDespachando] = useState<PedidoCola | null>(null);
  const [errorDespacho, setErrorDespacho] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const r = await fetch('/api/pedidos', { cache: 'no-store' }).catch(() => null);
    if (r?.ok) { const d = await r.json(); if (Array.isArray(d)) setPedidos(d); }
  }, []);
  const cargarTerminados = useCallback(async () => {
    const r = await fetch('/api/pedidos?vista=terminados&dias=7', { cache: 'no-store' }).catch(() => null);
    if (r?.ok) { const d = await r.json(); if (Array.isArray(d)) { setTerminados(d); return d as PedidoCola[]; } }
    setTerminados((t) => t ?? []);
    return [] as PedidoCola[];
  }, []);
  useEffect(() => {
    timer.current = setInterval(recargar, 8000);
    // "Lo tomo" en la ventana emergente: la lista se entera en el momento
    window.addEventListener('odb-pedidos-cambio', recargar);
    return () => { clearInterval(timer.current); window.removeEventListener('odb-pedidos-cambio', recargar); };
  }, [recargar]);
  useEffect(() => { if (vista === 'terminados') cargarTerminados(); }, [vista, cargarTerminados]);

  // ?charla=<línea>~<teléfono>: «Pasar a pedido» de la ventana de la caja y el aviso del pago sin pedido (30/11/2026)
  const [charlaPedida, setCharlaPedida] = useState<string | null>(null);
  useEffect(() => {
    const clave = new URLSearchParams(window.location.search).get('charla');
    if (!clave) return;
    const t = setTimeout(() => { setCharlaPedida(clave); setVista('charlas'); }, 0);
    return () => clearTimeout(t);
  }, []);

  // ?pedido=<id>: el link del WhatsApp a administración y el "Ver" de la ventana emergente
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('pedido');
    if (!id) return;
    const enCurso = inicial.find((p) => p.id === id);
    if (enCurso) { setAbierto(enCurso); return; }
    cargarTerminados().then((lista) => {
      const t = lista.find((p) => p.id === id);
      if (t) { setVista('terminados'); setAbierto(t); } else setAviso('Ese pedido no está entre los activos ni entre los terminados de la última semana.');
    });
  }, [inicial, cargarTerminados]);

  // el pedido abierto se mantiene al día con la recarga
  useEffect(() => {
    if (!abierto) return;
    const fresco = pedidos.find((p) => p.id === abierto.id) ?? terminados?.find((p) => p.id === abierto.id);
    if (fresco && fresco !== abierto) setAbierto(fresco);
  }, [pedidos, terminados, abierto]);

  const post = async (body: any) => {
    setAviso('');
    const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (!r) { setAviso('Sin conexión. Probá de nuevo.'); return null; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      // falta stock al entregar, o un cambio sin contestar al pasar a listo, salir o entregar (23/11/2026)
      const fs = body.estado === 'entregado' || d?.codigo === 'CAMBIO_SIN_RESPUESTA' ? faltaDeStock(body.pedidoId, r.status, d) : null;
      if (fs) { setFalta({ datos: fs, body }); return null; }
      // un envío sin quién lo lleve, o que se quiso entregar sin que saliera: se elige acá
      if (d?.codigo === 'FALTA_REPARTIDOR' || d?.codigo === 'ENVIO_SIN_SALIR') {
        const p = pedidos.find((x) => x.id === body.pedidoId);
        if (p) { setErrorDespacho(null); setDespachando(p); return null; }
      }
      setAviso(d.message ?? 'No se pudo hacer el cambio.');
      return null;
    }
    await recargar();
    if (vista === 'terminados' || body.estado === 'entregado' || body.estado === 'cancelado') cargarTerminados();
    return d;
  };

  async function tomar(p: PedidoCola) {
    setTrabajando(p.id);
    const d = await post({ accion: 'tomar', pedidoId: p.id });
    setTrabajando(null);
    if (d && d.tomado === false) setAviso(`Ese pedido ya lo tomó ${d.nombre ?? 'otra persona'}.`);
  }

  async function avanzar(p: PedidoCola, estado: string, medioPago?: string, clienteCtaCte?: string) {
    // Un envío a domicilio sale con alguien que lo lleve (21/10/2026: sin eso la
    // API no lo deja salir). Se elige acá mismo: antes «Despachar» mandaba a
    // Reparto › Envíos y a caja y depósito, que no abren Reparto, el panel los
    // devolvía a su inicio sin decir nada (revisión del 21/10/2026).
    if (estado === 'en_camino' && esDomicilio(p)) { setErrorDespacho(null); setDespachando(p); return; }
    if (estado === 'entregado' && !medioPago && pideMedioAlEntregar(p)) { setEntregando(p); return; }
    setTrabajando(p.id);
    const d = await post({ pedidoId: p.id, estado, medioPago, ...(clienteCtaCte ? { clienteCtaCte } : {}) });
    setTrabajando(null);
    // el entregado que se abrió para corregir ya se entregó de nuevo (8/12/2026)
    if (d && estado === 'entregado') setCorrigiendo((c) => (c?.pedidoId === p.id ? null : c));
    // a cuenta corriente (25/11/2026): si la factura no salió, que se sepa
    const cta = d?.venta?.ctaCte;
    if (cta?.ok === false) setAviso(`Se entregó, pero la factura a cuenta corriente de ${cta.cliente} no salió (${cta.error}). Emitila desde Facturación con condición cuenta corriente.`);
  }

  // DESHACER (Juan Pablo, 20/11/2026: «si tienen que deshacer algo… tiene que
  // estar previsto desde la app»). Soltar un pedido tomado por error, y volver un
  // paso atrás un «listo» o un «salió». Lo entregado se devuelve en la Caja.
  async function soltar(p: PedidoCola) {
    const ok = await confirmar({
      titulo: `¿Soltar el pedido ${codigoDe(p)}?`,
      texto: 'Vuelve a quedar sin tomar: la ventana «Llegó un pedido» y la alarma suenan de nuevo en las cajas hasta que alguien lo tome.',
      textoConfirmar: 'Soltarlo', textoCancelar: 'Volver',
    });
    if (!ok) return;
    setTrabajando(p.id); setNota('');
    await post({ accion: 'soltar', pedidoId: p.id });
    setTrabajando(null);
  }
  async function deshacer(p: PedidoCola) {
    const salio = p.estado === 'en_camino';
    const ok = await confirmar({
      titulo: salio ? `¿El pedido ${codigoDe(p)} no salió?` : `¿Volver ${codigoDe(p)} a En preparación?`,
      texto: salio
        ? 'Vuelve a Listos, con el mismo repartidor puesto. No cambia el stock ni se cobra nada.'
        : `Vuelve a En preparación${p.asignadoNombre ? ` y le aparece de nuevo a ${nombrePropio(p.asignadoNombre).split(' ')[0]} para seguir armándolo` : ''}. No cambia el stock ni se cobra nada.`,
      textoConfirmar: salio ? 'No salió: a Listos' : 'Volver a En preparación', textoCancelar: 'Dejarlo así',
    });
    if (!ok) return;
    setTrabajando(p.id); setNota('');
    const d = await post({ accion: 'deshacer', pedidoId: p.id });
    setTrabajando(null);
    if (!d) return;
    if (salio) { setVista('curso'); cargarTerminados(); }
    if (d.clienteAvisado) setNota(`Al cliente ya le había llegado el WhatsApp de que su pedido ${salio ? 'estaba en camino' : 'estaba listo'}: avisale vos que todavía no. Cuando ${salio ? 'salga' : 'esté listo'} de verdad, le llega de nuevo.`);
  }

  // DESHACER O EDITAR UN «ENTREGADO» (Leandro, 8/12/2026, PICKUP-D85021EB6F7D: lo marcaron entregado
  // y el cliente no lo había retirado; después, «deshacer o editar» → dos botones). Solo dueños.
  //  - Deshacer entregado: no se lo llevó. Vuelve a Listos (o En camino) y espera.
  //  - Editar pedido: se lo llevó y algo quedó mal. Se abre la edición de una y se entrega de nuevo.
  // El error se dice en una ventana, encima del detalle.
  async function deshacerEntrega(p: PedidoCola, corregir = false) {
    const motivo = await pedirTexto(corregir ? {
      titulo: `¿Corregir el pedido entregado ${codigoDe(p)}?`,
      texto: 'Para cuando el cliente se lo llevó pero algo quedó mal: cantidades, productos o cómo pagó. Se anula el ticket de la entrega, se abre el pedido para corregirlo y después lo entregás de nuevo: sale un ticket nuevo con lo correcto. Al cliente no le llega ningún WhatsApp. Queda a tu nombre en el historial.',
      campo: { etiqueta: '¿Qué hay que corregir?', placeholder: 'Ej.: eran 6, no 12; pagó con tarjeta', obligatorio: true, multilinea: true },
      textoConfirmar: 'Abrir para corregir',
      textoCancelar: 'Dejarlo así',
    } : {
      titulo: `¿Deshacer la entrega de ${codigoDe(p)}?`,
      texto: 'Para cuando se marcó «Entregado» por error. Se anula el ticket de la entrega (el stock vuelve), el pedido vuelve a como estaba antes de entregarlo (Listos o En camino) con lo suyo reservado, y se entrega de nuevo cuando corresponda. Queda a tu nombre en el historial.',
      campo: { etiqueta: '¿Qué pasó?', placeholder: 'Ej.: no lo retiró, se marcó por error', obligatorio: true, multilinea: true },
      variante: 'peligro',
      textoConfirmar: 'Deshacer la entrega',
      textoCancelar: 'Dejarlo así',
    });
    if (motivo === null) return;
    setTrabajando(p.id); setNota(''); setAviso('');
    const r = await fetch('/api/pedidos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'deshacerEntrega', pedidoId: p.id, motivo, corregir }),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : null;
    setTrabajando(null);
    if (!r || !r.ok) {
      await avisar({ titulo: corregir ? 'El pedido no se abrió para corregir' : 'La entrega no se deshizo', texto: d?.message ?? 'Sin conexión. Probá de nuevo.' });
      return;
    }
    const lineas: string[] = Array.isArray(d?.queHacer) ? d.queHacer : [];
    setAbierto(null);
    setVista('curso');
    setNota(lineas.length ? lineas.join(' ') : 'El pedido volvió atrás.');
    cargarTerminados();
    if (!corregir) { await recargar(); return; }
    // corregir: el pedido, ya abierto, va derecho a la edición; al volver, el detalle dice qué falta
    const lista = await fetch('/api/pedidos', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    const fresco = Array.isArray(lista) ? (lista as PedidoCola[]).find((x) => x.id === p.id) : undefined;
    if (Array.isArray(lista)) setPedidos(lista);
    setCorrigiendo({ pedidoId: p.id, lineas });
    if (fresco) { setEditado(null); setEditarDesdeDetalle(true); setEditando(fresco); }
  }

  async function cancelar(p: PedidoCola) {
    const ok = await confirmar({
      titulo: `¿Eliminar el pedido ${codigoDe(p)}?`,
      texto: 'Sale del tablero y se devuelve el stock reservado. A administración le llega el aviso de la baja; al cliente no le llega nada. Queda en Terminados como cancelado, a tu nombre.',
      variante: 'peligro',
      textoConfirmar: 'Eliminar el pedido',
      textoCancelar: 'Volver',
    });
    if (!ok) return;
    setTrabajando(p.id);
    await post({ pedidoId: p.id, estado: 'cancelado' });
    setTrabajando(null);
  }

  // Arriba, los más nuevos (Leandro, 6/11/2026): lo que acaba de entrar se ve sin desplazar
  const visibles = (filtro === 'todos' ? pedidos : pedidos.filter((p) => origenClave(p) === filtro))
    .slice()
    // primero, lo que el cliente ya se llevó y falta cobrar (lo entregó fiambrería, 5/12/2026)
    .sort((a, b) => Number(!!b.retirado_en && b.estado === 'listo') - Number(!!a.retirado_en && a.estado === 'listo')
      || String(b.creado_en).localeCompare(String(a.creado_en)));
  const cols =ETAPAS.map((etapa) => ({ etapa, lista: visibles.filter((p) => etapa.estados.includes(p.estado)) }));
  const cuentaSinTomar = pedidos.filter(sinTomar).length;
  // el mismo cliente con dos pedidos casi iguales (29/12/2026): se avisa en las dos tarjetas
  const repetidos = useMemo(() => pedidosRepetidos(pedidos), [pedidos]);
  const porOrigen = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of pedidos) { const o = origenClave(p); m[o] = (m[o] ?? 0) + 1; }
    return m;
  }, [pedidos]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="flex flex-wrap items-end gap-x-6 gap-y-3 sm:gap-x-10">
          <div>
            <dt className={ROTULO_CIFRA}>Sin tomar</dt>
            <dd className={unir(CIFRA, cuentaSinTomar ? 'text-marca-hondo' : 'text-tinta')}>{cuentaSinTomar}</dd>
          </div>
          <div><dt className={ROTULO_CIFRA}>En curso</dt><dd className={unir(CIFRA, 'text-tinta')}>{pedidos.length}</dd></div>
          {Object.entries(porOrigen).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([o, n]) => (
            <div key={o}><dt className={ROTULO_CIFRA}>{origenDe({ origen: o, canal: o }).label}</dt><dd className={unir(CIFRA, 'text-tinta/70')}>{n}</dd></div>
          ))}
        </dl>
        <div className="grid w-full gap-2 sm:flex sm:w-auto">
          <Boton onClick={() => { setCargado(null); setNuevo(true); }}>Nuevo pedido</Boton>
          <Boton variante="secundario" onClick={() => setWa(true)}>Pedido por WhatsApp</Boton>
          {puedeSimular && <Boton variante="secundario" onClick={() => post({ simular: true })} title="Crea un pedido de PRUEBA: suena en las cajas, pero no se entrega; se cancela">Pedido de prueba (PedidosYa)</Boton>}
        </div>
      </div>

      <ComandasEstaPc />

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <Pestanas
        className="min-w-0 max-w-full xl:w-auto"
        etiquetaAccesible="Qué pedidos ver"
        valor={vista}
        onCambiar={(v) => setVista(v as 'curso' | 'terminados' | 'charlas')}
        opciones={[
          { valor: 'curso', etiqueta: 'En curso', cuenta: pedidos.length },
          { valor: 'terminados', etiqueta: 'Terminados (7 días)', cuenta: terminados?.length },
          { valor: 'charlas', etiqueta: 'Charlas de WhatsApp', cuenta: charlas.charlas?.filter(paraRevisar).length },
        ]}
      />
      {vista === 'curso' && <Chips className="min-w-0 max-w-full" etiquetaAccesible="Por dónde entró" valor={filtro} onCambiar={setFiltro} desplazable opciones={FILTROS} />}
      </div>

      {aviso && <Aviso tono="error" accion={<Boton tamano="chico" variante="secundario" onClick={() => setAviso('')}>Entendido</Boton>}>{aviso}</Aviso>}
      {nota && <Aviso tono="atencion" titulo="Paso deshecho" accion={<Boton tamano="chico" variante="secundario" onClick={() => setNota('')}>Entendido</Boton>}>{nota}</Aviso>}
      {cargado && (
        <Aviso tono={cargado.sinStock.length || cargado.sinReserva ? 'atencion' : 'ok'} titulo={`Pedido ${cargado.codigo} cargado`}
          accion={<Boton tamano="chico" variante="secundario" onClick={() => setCargado(null)}>Entendido</Boton>}>
          <p>{cargado.total != null ? `Total ${pesosFmt(cargado.total)}. ` : ''}Ya suena en las cajas: alguien lo toma y elige quién lo arma.</p>
          {cargado.sinStock.length > 0 && <p>Sin stock en el sistema: {cargado.sinStock.join(', ')}. {cargado.sinReserva ? 'No se pudo reservar nada.' : 'Se reservó lo que hay.'}</p>}
          {!cargado.sinStock.length && cargado.sinReserva && <p>No alcanzaba el stock para reservarlo: quedó anotado en el pedido.</p>}
        </Aviso>
      )}

      {vista === 'charlas' ? (
        <CharlasDeWhatsapp
          charlas={charlas.charlas}
          error={charlas.error}
          recargar={charlas.cargar}
          abrir={charlaPedida}
          onCreado={recargar}
          onVerPedido={(id) => {
            const p = pedidos.find((x) => x.id === id) ?? terminados?.find((x) => x.id === id);
            if (p) setAbierto(p);
            else window.location.href = `/pedidos?pedido=${id}`;
          }}
        />
      ) : vista === 'curso' ? (
        <>
          {/* Tres carriles que ocupan el alto de la pantalla; cada uno desplaza lo
              suyo y, si el ancho da, pone las tarjetas de a dos (6/11/2026) */}
          <div className="grid gap-4 md:grid-cols-3">
            {cols.map(({ etapa, lista }) => (
              <section key={etapa.paso} aria-labelledby={`etapa-${etapa.paso}`} className={unir('flex min-w-0 flex-col rounded-2xl md:max-h-[calc(100dvh-7rem)] md:min-h-72', etapa.fondo)}>
                {/* la cabecera de la etapa: color lleno, número de paso y la cuenta grande.
                    En el celular las columnas van una abajo de la otra: la cabecera queda
                    pegada bajo la barra negra mientras se recorre su lista. */}
                <header className={unir('flex items-center gap-3 rounded-t-2xl px-4 py-3 text-white max-md:sticky max-md:top-(--alto-barra-movil) max-md:z-contenido', etapa.cabecera)}>
                  <span aria-hidden="true" className={unir('importe flex size-7 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold', etapa.numero)}>{etapa.paso}</span>
                  <div className="min-w-0 flex-1">
                    <h2 id={`etapa-${etapa.paso}`} className="truncate text-[15px] font-bold leading-tight">{etapa.titulo}</h2>
                    <p className="truncate text-xs leading-snug text-white/85">{etapa.bajada}</p>
                  </div>
                  <span className="importe shrink-0 text-[26px] font-bold leading-none tracking-tight" aria-label={`${lista.length} ${lista.length === 1 ? 'pedido' : 'pedidos'}`}>{lista.length}</span>
                </header>
                <div className="min-h-0 flex-1 p-3 md:overflow-y-auto">
                <div className="grid items-start gap-3 min-[1800px]:grid-cols-2">
                {lista.length === 0 && <p className="col-span-full py-8 text-center text-xs text-tinta/60">{etapa.vacio}</p>}
                {lista.map((p) => (
                  <TarjetaPedido
                    key={p.id}
                    p={p}
                    trabajando={trabajando === p.id}
                    onTomar={() => tomar(p)}
                    onAvanzar={(estado) => avanzar(p, estado)}
                    onAbrir={() => setAbierto(p)}
                    onAsignar={() => setAsignando(p)}
                    onEliminar={() => cancelar(p)}
                    repetido={repetidos.get(p.id) ?? null}
                    onEditar={() => { setEditado(null); setEditarDesdeDetalle(false); setEditando(p); }}
                  />
                ))}
                </div>
                </div>
              </section>
            ))}
          </div>
        </>
      ) : terminados === null ? (
        <Cargando bloque texto="Buscando los terminados…" />
      ) : (
        <TablaResponsiva
          etiqueta="Pedidos terminados de la última semana"
          filas={terminados}
          claveFila="id"
          vacio={<Vacio titulo="No hay pedidos terminados esta semana" texto="Los entregados, en camino y cancelados de los últimos 7 días aparecen acá." />}
          columnas={[
            { clave: 'codigo', titulo: 'Pedido', principal: true, celda: (p) => <button type="button" onClick={() => setAbierto(p)} className={unir('importe text-left font-semibold text-tinta underline-offset-2 hover:underline', FOCO)}>{codigoDe(p)}</button> },
            { clave: 'estado', titulo: 'Estado', celda: (p) => <Etiqueta tono={ESTADOS[p.estado]?.tono ?? 'neutro'}>{ESTADOS[p.estado]?.label ?? p.estado}</Etiqueta> },
            { clave: 'origen', titulo: 'Entró por', celda: (p) => origenDe(p).label },
            { clave: 'cliente', titulo: 'Cliente', celda: (p) => p.clienteNombre || telefonoLegible(p.clienteTelefono) || '—' },
            { clave: 'tomo', titulo: 'Lo tomó', ocultarEnMovil: true, celda: (p) => p.tomadoPorNombre ?? '—' },
            { clave: 'fecha', titulo: 'Entró', ocultarEnMovil: true, celda: (p) => haceCuanto(p.creado_en) },
            { clave: 'total', titulo: 'Total', importe: true, celda: (p) => pesos(p.total) },
            { clave: 'acciones', titulo: '', acciones: true, celda: (p) => <Boton tamano="chico" variante="fantasma" onClick={() => setAbierto(p)}>Ver historial</Boton> },
          ]}
        />
      )}

      {abierto && (
        <DetallePedido
          p={abierto}
          trabajando={trabajando === abierto.id}
          onCerrar={() => {
            setAbierto(null);
            setEditado(null);
            // que el link ?pedido= no lo vuelva a abrir al recargar
            if (window.location.search.includes('pedido=')) window.history.replaceState(null, '', '/pedidos');
          }}
          onTomar={() => tomar(abierto)}
          onAvanzar={(estado) => avanzar(abierto, estado)}
          onCancelar={() => cancelar(abierto)}
          onSoltar={() => soltar(abierto)}
          onDeshacer={() => deshacer(abierto)}
          onDeshacerEntrega={puedeDeshacerEntrega ? () => deshacerEntrega(abierto) : undefined}
          onCorregirEntrega={puedeDeshacerEntrega ? () => deshacerEntrega(abierto, true) : undefined}
          corregir={corrigiendo?.pedidoId === abierto.id && abierto.estado !== 'entregado' ? corrigiendo.lineas : null}
          onEditar={() => { setEditado(null); setEditarDesdeDetalle(true); setEditando(abierto); setAbierto(null); }}
          editado={editado?.pedidoId === abierto.id ? editado : null}
          onAsignado={async () => {
            const r = await fetch('/api/pedidos', { cache: 'no-store' }).catch(() => null);
            if (r?.ok) { const d = await r.json(); if (Array.isArray(d)) { setPedidos(d); const nuevo = d.find((x: PedidoCola) => x.id === abierto.id); if (nuevo) setAbierto(nuevo); } }
          }}
        />
      )}
      {editando && (
        <EditarPedido
          key={editando.id}
          p={editando}
          onCerrar={() => { const p = editando; setEditando(null); if (editarDesdeDetalle) setAbierto(p); }}
          onGuardado={async (r) => {
            const p = editando;
            setEditando(null);
            setEditado({ pedidoId: p.id, lineas: lineasDeLoEditado(r, p), productos: (r.productos?.length ?? 0) > 0 });
            await recargar();
            const lista = ['en_camino'].includes(p.estado) ? await cargarTerminados() : null;
            setAbierto((lista ?? []).find((x) => x.id === p.id) ?? p);
          }}
        />
      )}
      {asignando && (
        <Modal abierto ancho="chico" onCerrar={() => setAsignando(null)} titulo={`¿Quién arma ${codigoDe(asignando)}?`}
          descripcion="Le aparece en el celular y empieza a correr el reloj. Dale la comanda en la mano."
          pie={<Boton variante="secundario" onClick={() => setAsignando(null)}>Listo</Boton>}>
          <AsignarArmado key={`${asignando.id}|${asignando.asignado_a ?? ''}`} p={asignando} onAsignado={async () => {
            await recargar();
          }} />
        </Modal>
      )}
      {entregando && (
        <ModalEntregar
          p={entregando}
          onCerrar={() => setEntregando(null)}
          onConfirmar={async (medio, clienteCtaCte) => { const p = entregando; setEntregando(null); await avanzar(p, 'entregado', medio, clienteCtaCte); }}
        />
      )}
      {falta && (
        <FaltantesAlEntregar
          falta={falta.datos}
          onCerrar={() => { setFalta(null); recargar(); }}
          onEntregar={async () => { const b = falta.body; setFalta(null); setTrabajando(b.pedidoId); await post(b); setTrabajando(null); }}
        />
      )}
      {despachando && (
        <ModalDespachar
          envio={{
            id: despachando.id,
            codigo: codigoDe(despachando),
            cliente: despachando.clienteNombre || null,
            direccion: textoVisible(despachando.destino_direccion, { unaLinea: true }),
            repartidorId: despachando.repartidor_id ?? null,
          }}
          puedeCargarRepartidor={puedeCargarRepartidor}
          trabajando={trabajando === despachando.id}
          error={errorDespacho}
          onCerrar={() => { setDespachando(null); setErrorDespacho(null); }}
          onConfirmar={async (repartidorId) => {
            const p = despachando;
            setTrabajando(p.id);
            setErrorDespacho(null);
            const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedidoId: p.id, estado: 'en_camino', repartidorId }) }).catch(() => null);
            const d = r ? await r.json().catch(() => ({})) : null;
            setTrabajando(null);
            // si algo falla, se ve en la ventana, que queda abierta
            if (!r) { setErrorDespacho('Sin conexión. Probá de nuevo.'); return; }
            if (!r.ok) { setErrorDespacho(d?.message ?? 'No se pudo despachar.'); return; }
            setDespachando(null);
            await recargar();
            cargarTerminados();
          }}
        />
      )}
      {wa && <ModalWhatsApp cerrar={() => setWa(false)} post={post} />}
      {nuevo && (
        <NuevoPedido
          onCerrar={() => setNuevo(false)}
          onCargado={(r) => { setNuevo(false); setCargado(r); setVista('curso'); void recargar(); }}
        />
      )}
      {dialogo}
    </div>
  );
}

// Quién lo tiene: lo primero que se mira en la tarjeta.
function Responsable({ p }: { p: PedidoCola }) {
  if (sinTomar(p)) return <Etiqueta tono="atencion" punto>Sin tomar</Etiqueta>;
  if (!p.tomadoPorNombre) return null;
  return <span className="min-w-0 truncate text-xs text-tinta/70">Lo tiene <b className="font-semibold text-tinta">{p.tomadoPorNombre}</b>{p.tomado_en ? ` · ${haceCuanto(p.tomado_en)}` : ''}</span>;
}

function TarjetaPedido({ p, trabajando, repetido, onTomar, onAvanzar, onAbrir, onAsignar, onEditar, onEliminar }: {
  repetido: { codigo: string; masNuevo: boolean } | null; onEliminar: () => void;
  p: PedidoCola; trabajando: boolean; onTomar: () => void; onAvanzar: (estado: string) => void; onAbrir: () => void; onAsignar: () => void; onEditar: () => void;
}) {
  const seArma = ['recibido', 'pagado', 'en_preparacion'].includes(p.estado);
  const origen = origenDe(p);
  const sig = siguientePaso(p);
  const tel = telefonoLegible(p.clienteTelefono);
  const tarde = sinTomar(p) && (p.minutos ?? 0) >= 15;
  const hacia = sig ? BOTON_HACIA[sig.estado] : undefined;
  return (
    <Tarjeta className={unir('border-l-4', etapaDe(p).franja, tarde && 'ring-2 ring-marca/40')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Etiqueta tono={origen.tono}>{origen.label}</Etiqueta>
          {p.pagado_en && <Etiqueta tono="ok">Pagado</Etiqueta>}
        </div>
        <span className={unir('importe shrink-0 text-xs', tarde ? 'font-semibold text-marca-hondo' : 'text-tinta/60')}>{haceCuanto(p.creado_en)}</span>
      </div>
      <button type="button" onClick={onAbrir} className={unir('mt-2 block w-full min-w-0 rounded-lg text-left', FOCO)}>
        <p className="importe text-sm font-semibold text-tinta">{codigoDe(p)}</p>
        <p className="mt-0.5 break-words text-sm text-tinta">{p.clienteNombre || (p.cliente?.dni ? `Cliente ${p.cliente.dni}` : 'Cliente sin nombre')}{tel && <span className="whitespace-nowrap text-tinta/70"> · {tel}</span>}</p>
        <p className="mt-0.5 break-words text-xs text-tinta/70">{entregaDe(p)}</p>
        <p className="mt-1.5 break-words text-sm leading-snug text-tinta/70">
          {(p.items ?? []).slice(0, 3).map((it) => `${cantidadLegible(it.cantidad)}× ${conCodigo(it.producto?.nombre ?? '', it.producto)}`).join(' · ')}
          {(p.items ?? []).length > 3 && ` +${(p.items ?? []).length - 3}`}
        </p>
      </button>
      {repetido && (
        <p className="mt-2 rounded-lg bg-marca-suave px-2.5 py-1.5 text-xs leading-snug text-marca-hondo">
          <b className="font-semibold">Parece repetido:</b> el mismo cliente tiene también {repetido.codigo}, {repetido.masNuevo ? 'que entró después' : 'que entró antes'}. Miralos y eliminá el que no va.
        </p>
      )}
      {/* lo que el sistema da sin stock (20/11/2026): se ve ANTES de mandarlo a armar */}
      {seArma && (p.sinStock?.length ?? 0) > 0 && (
        <p className="mt-2 rounded-lg bg-marca-suave px-2.5 py-1.5 text-xs leading-snug text-marca-hondo">
          <b className="font-semibold">Sin stock en el sistema:</b> {p.sinStock!.map((f) => `${f.nombre} (pide ${cantidadLegible(f.pide)}, hay ${cantidadLegible(f.hay)})`).join(' · ')}
        </p>
      )}
      {/* quién lo arma: se elige acá mismo (op salón, 5/11/2026) */}
      {seArma && (
        <button type="button" onClick={onAsignar} className={unir('mt-3 flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors', p.asignadoNombre ? 'border-ok/30 bg-ok-suave/60 hover:bg-ok-suave' : 'border-dashed border-marca/40 bg-marca-suave/40 hover:bg-marca-suave', FOCO)}>
          {p.asignadoNombre
            ? <span className="min-w-0 truncate text-tinta">Lo arma <b className="font-semibold">{p.asignadoNombre}</b>{p.asignado_en ? ` · ${haceCuanto(p.asignado_en)}` : ''}</span>
            : <span className="font-semibold text-marca-hondo">¿Quién lo arma?</span>}
          <span className="shrink-0 text-xs font-semibold text-tinta/60">{p.asignadoNombre ? 'Cambiar' : 'Asignar'}</span>
        </button>
      )}
      {/* quien lo armaba lo devolvió, o pregunta algo (21/11/2026) */}
      {seArma && p.devuelto && (
        <p className="mt-2 rounded-lg bg-marca-suave px-2.5 py-1.5 text-xs leading-snug text-marca-hondo">
          <b className="font-semibold">Lo devolvió {nombrePropio(p.devuelto.porNombre).split(' ')[0] || 'quien lo armaba'}:</b> «{p.devuelto.motivo ?? 'sin motivo'}». Dáselo a otra persona.
        </p>
      )}
      {seArma && p.consultaSinVer && (
        <button type="button" onClick={onAbrir} className={unir('mt-2 block w-full rounded-lg bg-tinta px-2.5 py-1.5 text-left text-xs leading-snug text-white hover:bg-tinta-2', FOCO)}>
          <b className="font-semibold">{nombrePropio(p.asignadoNombre).split(' ')[0] || 'Quien lo arma'} pregunta:</b> «{p.consultaSinVer.ultimo}» · Contestar
        </button>
      )}
      {p.estado === 'listo' && !esDomicilio(p) && (p.retirado_en ? (
        // fiambrería se lo dio al cliente y ella no cobra: lo cobra la caja (5/12/2026)
        <p className="mt-3 rounded-xl bg-marca px-3 py-2 text-sm font-semibold text-white">
          Ya se lo llevó · lo entregó {nombrePropio(p.retiradoPorNombre) || 'fiambrería'} {haceCuanto(p.retirado_en)} · falta cobrar
        </p>
      ) : (
        <p className="mt-3 rounded-xl bg-ok px-3 py-2 text-sm font-semibold text-white">
          En la mesa de retiro{p.asignadoNombre ? ` · lo armó ${p.asignadoNombre}` : ''}{p.minutosArmado != null ? ` en ${p.minutosArmado} min` : ''}
        </p>
      ))}
      <div className="mt-3 flex min-w-0 items-center justify-between gap-2">
        <Responsable p={p} />
        <ImporteDelPedido p={p} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {sinTomar(p) ? (
          <>
            <Boton tamano="chico" onClick={onTomar} cargando={trabajando} className="flex-1">Lo tomo</Boton>
            {sig && <Boton tamano="chico" variante="secundario" onClick={() => onAvanzar(sig.estado)} disabled={trabajando} className={unir('flex-1', hacia?.borde)}>{sig.label}</Boton>}
          </>
        ) : (
          sig && <Boton tamano="chico" onClick={() => onAvanzar(sig.estado)} cargando={trabajando} className={unir('flex-1', hacia?.lleno)}>{sig.label}</Boton>
        )}
        <Boton tamano="chico" variante="fantasma" onClick={onAbrir}>Detalle</Boton>
        {queSeEdita(p).algo && <Boton tamano="chico" variante="fantasma" onClick={onEditar} disabled={trabajando}>Editar</Boton>}
        <Boton tamano="chico" variante="fantasma" onClick={onEliminar} disabled={trabajando} className="text-marca-hondo!">Eliminar</Boton>
      </div>
    </Tarjeta>
  );
}

function DetallePedido({ p, trabajando, onCerrar, onTomar, onAvanzar, onCancelar, onSoltar, onDeshacer, onDeshacerEntrega, onCorregirEntrega, corregir, onAsignado, onEditar, editado }: {
  p: PedidoCola; trabajando: boolean; onCerrar: () => void; onTomar: () => void; onAvanzar: (estado: string) => void; onCancelar: () => void;
  onSoltar: () => void; onDeshacer: () => void; onAsignado: () => void; onEditar: () => void;
  /** Solo para dueños: deshacer un «Entregado» marcado por error (8/12/2026). */
  onDeshacerEntrega?: () => void;
  /** Solo para dueños: abrir un entregado para corregirlo y entregarlo de nuevo (8/12/2026). */
  onCorregirEntrega?: () => void;
  /** Lo que falta de un entregado abierto para corregir (hasta que se entrega de nuevo). */
  corregir?: string[] | null;
  editado: { lineas: string[]; productos: boolean } | null;
}) {
  const [historial, setHistorial] = useState<LineaHistorial[] | null>(null);
  const [error, setError] = useState(false);
  const origen = origenDe(p);
  const sig = siguientePaso(p);
  const tel = telefonoLegible(p.clienteTelefono);
  // en efectivo o por transferencia, con el descuento (5/12/2026)
  const cobro = cobroDelPedido(p);
  const wa = linkWhatsapp(p.clienteTelefono);
  const terminado = ['entregado', 'cancelado'].includes(p.estado);
  const seArma = ['recibido', 'pagado', 'en_preparacion'].includes(p.estado);
  // deshacer (21/11/2026): soltar lo tomado por error, o volver atrás un «listo» o un «salió»
  const sePuedeSoltar = !!p.tomado_por && ['recibido', 'pagado'].includes(p.estado) && !p.asignado_a;
  const pasoAtras = p.estado === 'listo' ? 'Volver a En preparación' : p.estado === 'en_camino' ? 'No salió: volver a Listos' : null;
  // editar (3/12/2026): cantidades, productos, entrega, pago y nota, según cómo esté el pedido
  const seEdita = queSeEdita(p).algo;
  // la clave cambia con cada paso: el historial se vuelve a leer después de tocar un botón
  const clave = `${p.id}|${p.estado}|${p.tomado_por ?? ''}|${p.asignado_a ?? ''}|${p.consultaSinVer?.n ?? 0}`;

  useEffect(() => {
    let vivo = true;
    setError(false);
    fetch(`/api/pedidos?historial=${encodeURIComponent(p.id)}`, { cache: 'no-store' })
      .then(async (r) => { const d = await r.json(); if (!vivo) return; if (r.ok && Array.isArray(d)) setHistorial(d); else setError(true); })
      .catch(() => vivo && setError(true));
    return () => { vivo = false; };
  }, [clave, p.id]);

  const items = p.items ?? [];
  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Pedido ${codigoDe(p)}`}
      descripcion={`${origen.label} · ${ESTADOS[p.estado]?.label ?? p.estado} · entró ${haceCuanto(p.creado_en)}`}
      bloquearCierre={trabajando}
      pie={
        terminado ? (
          <>
            {p.estado === 'entregado' && onDeshacerEntrega && (
              <Boton variante="fantasma" onClick={onDeshacerEntrega} disabled={trabajando}>Deshacer entregado</Boton>
            )}
            {p.estado === 'entregado' && onCorregirEntrega && (
              <Boton variante="fantasma" onClick={onCorregirEntrega} disabled={trabajando}>Editar pedido</Boton>
            )}
            <Boton variante="secundario" onClick={onCerrar}>Cerrar</Boton>
          </>
        ) : (
          <>
            {/* si la impresora se trabó o no tenía papel */}
            <Boton variante="fantasma" onClick={() => imprimirComanda(p)}>Imprimir comanda</Boton>
            {sePuedeSoltar && <Boton variante="fantasma" onClick={onSoltar} disabled={trabajando}>Soltarlo</Boton>}
            {pasoAtras && <Boton variante="fantasma" onClick={onDeshacer} disabled={trabajando}>{pasoAtras}</Boton>}
            <Boton variante="peligro" onClick={onCancelar} disabled={trabajando}>Eliminar pedido</Boton>
            {sinTomar(p) && <Boton variante={sig ? 'secundario' : 'primario'} onClick={onTomar} cargando={trabajando}>Lo tomo</Boton>}
            {sig && <Boton onClick={() => onAvanzar(sig.estado)} cargando={trabajando && !sinTomar(p)} disabled={trabajando}>{sig.label}</Boton>}
          </>
        )
      }
    >
      <div className="space-y-4">
        {/* un entregado abierto para corregir (8/12/2026): falta entregarlo de nuevo */}
        {!!corregir?.length && (
          <Aviso tono="atencion" titulo="Abierto para corregir: falta entregarlo de nuevo">
            <ul className="space-y-0.5">{corregir.map((l) => <li key={l}>{l}</li>)}</ul>
          </Aviso>
        )}
        {/* lo que quedó después de editarlo, cada cosa en su renglón */}
        {editado && (
          <Aviso tono="ok" titulo="Pedido editado"
            accion={editado.productos && !terminado ? <Boton tamano="chico" variante="secundario" onClick={() => imprimirComanda(p)}>Imprimir comanda</Boton> : undefined}>
            <ul className="space-y-0.5">{editado.lineas.map((l) => <li key={l}>{l}</li>)}</ul>
          </Aviso>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          <div className="min-w-0"><dt className="text-xs text-tinta/60">Cliente</dt><dd className="break-words text-tinta">{p.clienteNombre || (p.cliente?.dni ? `DNI ${p.cliente.dni}` : 'Sin nombre')}</dd></div>
          <div className="min-w-0">
            <dt className="text-xs text-tinta/60">WhatsApp</dt>
            <dd className="break-words text-tinta">{tel ? (wa ? <a href={wa} target="_blank" rel="noreferrer" className={unir('font-semibold text-marca underline-offset-2 hover:underline', FOCO)}>{tel}</a> : tel) : 'No lo dejó'}</dd>
          </div>
          <div className="col-span-2 min-w-0"><dt className="text-xs text-tinta/60">Entrega</dt><dd className="break-words text-tinta">{entregaDe(p)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-tinta/60">Pago</dt><dd className="text-tinta">{p.pagado_en ? 'Pagado por Mercado Pago' : String(p.qr_retiro ?? '').startsWith('PY-') ? 'Lo cobra PedidosYa' : p.forma_pago === 'mercadopago' ? 'A cobrar con Mercado Pago' : `A cobrar al entregar${formaLegible(p.forma_pago) ? ` · ${formaLegible(p.forma_pago)}` : ''}`}{cobro.conDescuento && <>: <b className="importe font-semibold">{pesos(cobro.importe)}</b> <span className="text-tinta/60">(con tarjeta, {pesos(cobro.lista)})</span></>}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-tinta/60">Quién lo tiene</dt><dd className="text-tinta">{p.tomadoPorNombre ?? (sinTomar(p) ? 'Nadie todavía' : '—')}</dd></div>
          {p.repartidorNombre && <div className="min-w-0"><dt className="text-xs text-tinta/60">Repartidor</dt><dd className="text-tinta">{p.repartidorNombre}</dd></div>}
          {textoVisible(p.notas) && <div className="col-span-2 min-w-0"><dt className="text-xs text-tinta/60">Notas</dt><dd className="whitespace-pre-wrap break-words text-tinta">{textoVisible(p.notas)}</dd></div>}
        </dl>

        {/* lo que el sistema da sin stock (20/11/2026): quien arma lo va a ver marcado */}
        {['recibido', 'pagado', 'en_preparacion'].includes(p.estado) && (p.sinStock?.length ?? 0) > 0 && (
          <Aviso tono="atencion" titulo={`${p.sinStock!.length === 1 ? 'Un producto' : `${p.sinStock!.length} productos`} sin stock en el sistema`}>
            <ul className="list-disc space-y-0.5 pl-4">{p.sinStock!.map((f) => <li key={f.productoId}>{f.nombre}: pide {cantidadLegible(f.pide)}, el sistema dice que hay {cantidadLegible(f.hay)}</li>)}</ul>
            <p className="mt-1">Quien lo arme lo ve marcado. Si en la góndola no está, toca «No hay» y le ofrece un parecido al cliente.</p>
          </Aviso>
        )}
        {/* quien lo armaba lo devolvió (21/11/2026): por qué, y a elegir a otra persona acá abajo */}
        {seArma && p.devuelto && (
          <Aviso tono="atencion" titulo={`${nombrePropio(p.devuelto.porNombre).split(' ')[0] || 'Quien lo armaba'} no lo puede armar`}>
            «{p.devuelto.motivo ?? 'sin motivo'}». Quedó sin quién lo arme: elegí a otra persona. Lo que ya cargó sigue en el carro.
          </Aviso>
        )}
        {/* op salón (5/11/2026): a quién se le da la comanda para armarlo */}
        {seArma && <AsignarArmado key={`${p.id}|${p.asignado_a ?? ''}`} p={p} onAsignado={onAsignado} />}
        {/* la charla con quien lo arma (21/11/2026): lo que pregunta y lo que se le contesta */}
        {seArma && p.asignado_a && (
          <section aria-label="Mensajes con quien lo arma" className="space-y-2 rounded-xl border border-black/[0.08] bg-crema-claro p-3">
            <h3 className="text-sm font-semibold text-tinta">Mensajes con {nombrePropio(p.asignadoNombre).split(' ')[0] || 'quien lo arma'}</h3>
            <CharlaPedido key={p.id} pedidoId={p.id} miLado="caja" otro={p.asignadoNombre ?? null}
              etiquetaCampo={`Mensaje para ${nombrePropio(p.asignadoNombre).split(' ')[0] || 'quien lo arma'}`}
              vacio="Si te pregunta algo mientras arma, aparece acá. También le podés escribir vos: le llega al armado y por WhatsApp." />
          </section>
        )}

        {items.length > 0 && (
          <PlacaRoja
            titulo="PEDIDO"
            sub={items.length === 1 ? '1 producto' : `${items.length} productos`}
            renglones={items.map((it, i) => {
              const cant = Number(it.cantidad) || 0;
              const unit = Number(it.precio_unitario);
              return {
                clave: String(i),
                cantidad: cant,
                nombre: conCodigo(it.producto?.nombre ?? 'Producto', it.producto),
                detalle: Number.isFinite(unit) && unit > 0 ? `${cantidadLegible(cant)} × ${pesos(unit)}` : it.producto?.sku,
                importe: Number.isFinite(unit) && unit > 0 ? pesos(cant * unit) : undefined,
              };
            })}
            total={{ etiqueta: 'Total', valor: pesos(p.total) }}
            recuadro={cobro.conDescuento ? <CobroConDescuento cobro={cobro} /> : undefined}
          />
        )}
        {/* el cliente cambió algo (3/12/2026): cantidades, productos, entrega, pago o la nota */}
        {seEdita && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.08] bg-crema-claro px-3 py-2.5">
            <p className="text-sm text-tinta">¿El cliente cambió algo?</p>
            <Boton tamano="chico" onClick={onEditar} disabled={trabajando}>Editar pedido</Boton>
          </div>
        )}

        <section aria-label="Historial del pedido">
          <h3 className="mb-2 text-sm font-semibold text-tinta">Quién hizo cada cosa</h3>
          {error ? (
            <Aviso tono="atencion">No pude traer el historial. Cerrá y volvé a abrir el pedido.</Aviso>
          ) : historial === null ? (
            <Cargando texto="Buscando el historial…" />
          ) : historial.length === 0 ? (
            <p className="text-sm text-tinta/60">Todavía no hay pasos registrados.</p>
          ) : (
            <ol className="relative space-y-3 border-l border-black/[0.08] pl-4">
              {historial.map((h, i) => (
                <li key={i} className="relative min-w-0">
                  <span aria-hidden="true" className={unir('absolute -left-[1.3rem] top-1.5 size-2.5 rounded-full ring-2 ring-white', h.tono === 'ok' ? 'bg-ok' : h.tono === 'error' ? 'bg-marca' : h.tono === 'atencion' ? 'bg-atencion' : h.tono === 'info' ? 'bg-info' : 'bg-tinta/40')} />
                  <p className="break-words text-sm text-tinta">
                    {h.que}
                    {h.quien && <> · <b className="font-semibold">{h.quien}</b></>}
                  </p>
                  {!!h.renglones?.length && (
                    <ul className="mt-0.5 space-y-0.5 text-sm text-tinta/80">
                      {h.renglones.map((r, j) => <li key={j} className="break-words">{r}</li>)}
                    </ul>
                  )}
                  <p className="text-xs text-tinta/60">
                    {cuandoFue(h.cuando)}
                    {h.reconstruido && ' · dato de antes del 6/10 (sin nombre)'}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Modal>
  );
}

// Entregar sin elegir cómo pagó registraba la venta como "efectivo" siempre.
function ModalEntregar({ p, onCerrar, onConfirmar }: { p: PedidoCola; onCerrar: () => void; onConfirmar: (medio: string, clienteCtaCte?: string) => void }) {
  // viene marcado lo que dijo el cliente (21/10/2026). Si no figura, no se marca
  // nada: hay que elegirlo (23/11/2026, PICKUP-933DB75009F5: lo pagó por
  // transferencia, la ventana traía «Efectivo» marcado, el sistema pidió la caja
  // abierta y el pedido quedó clavado en Listos)
  const dicho = MEDIOS.some((m) => m.valor === p.forma_pago);
  const [medio, setMedio] = useState(dicho ? String(p.forma_pago) : '');
  // a cuenta corriente: de quién es la cuenta (25/11/2026)
  const [cuenta, setCuenta] = useState<CuentaElegible | null>(null);
  const listo = !!medio && !(medio === 'cta_cte' && !cuenta);
  return (
    <Modal
      abierto
      ancho="chico"
      onCerrar={onCerrar}
      titulo={`Entregar ${codigoDe(p)}`}
      descripcion={`${medioConDescuento(medio) && totalSegunMedio(p, medio) < Math.round(Number(p.total) || 0)
        ? `Se cobran ${pesos(totalSegunMedio(p, medio))} ${medio === 'efectivo' ? 'en efectivo' : 'por transferencia'} (con el descuento; con tarjeta, ${pesos(p.total)})`
        : `Total ${pesos(p.total)}`}. ¿Cómo pagó?${dicho ? '' : ' (no figura lo que dijo el cliente: elegilo)'}`}
      pie={<>
        <Boton variante="secundario" onClick={onCerrar}>Volver</Boton>
        <Boton variante="ok" disabled={!listo} onClick={() => listo && onConfirmar(medio, medio === 'cta_cte' ? cuenta?.id : undefined)}>{medio === 'cta_cte' ? 'Entregado a cuenta corriente' : 'Entregado y cobrado'}</Boton>
      </>}
    >
      <Chips etiquetaAccesible="Cómo pagó" valor={medio} onCambiar={setMedio} opciones={MEDIOS} />
      {medio === 'efectivo' && <p className="mt-3 text-sm text-tinta/70">El efectivo entra en la caja abierta de la sucursal. Si no hay caja abierta, el sistema te lo va a pedir.</p>}
      {medio === 'cta_cte' && <div className="mt-3"><ElegirCuentaCorriente sugerido={p.clienteNombre} elegida={cuenta} onElegir={setCuenta} total={Number(p.total) || 0} /></div>}
    </Modal>
  );
}

function ModalWhatsApp({ cerrar, post }: { cerrar: () => void; post: (b: any) => Promise<any> }) {
  const [texto, setTexto] = useState('');
  const [analisis, setAnalisis] = useState<any>(null);
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState('');

  const analizar = async () => {
    if (!texto.trim()) return;
    setCargando(true); setAviso('');
    try {
      const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'waAnalizar', texto: texto.trim() }) });
      const d = await r.json();
      if (!r.ok) setAviso(d.message ?? 'Error'); else setAnalisis(d);
    } catch {
      setAviso('No se pudo conectar. Reintentá.');
    } finally {
      setCargando(false);
    }
  };
  const crear = async () => {
    setCargando(true);
    try {
      const items = (analisis.items ?? []).map((i: any) => ({ producto_id: i.producto_id, cantidad: i.cantidad }));
      const d = await post({ accion: 'waCrear', items, nombre: analisis.nombre, notas: analisis.notas });
      if (d) cerrar();
    } finally {
      setCargando(false);
    }
  };
  // el total de la placa, solo si todos los renglones tienen precio: uno sin precio lo dejaría corto
  const renglonesWa: RenglonWa[] = analisis?.items ?? [];
  const totalConPrecios = renglonesWa.length > 0 && renglonesWa.every((it) => precioDe(it) != null)
    ? renglonesWa.reduce((t, it) => t + (Number(it.cantidad) || 0) * (precioDe(it) ?? 0), 0)
    : null;

  return (
    <Modal
      abierto
      onCerrar={cerrar}
      titulo="Pedido por WhatsApp"
      descripcion="Pegá (o dictá) el mensaje del cliente. La IA arma el pedido y lo matchea con el catálogo."
      bloquearCierre={cargando}
      cerrarAlTocarAfuera={false}
      pie={
        !analisis ? (
          <>
            <Boton variante="secundario" onClick={cerrar}>Cancelar</Boton>
            <Boton onClick={analizar} cargando={cargando} disabled={cargando || !texto.trim()}>{cargando ? 'Leyendo…' : 'Interpretar'}</Boton>
          </>
        ) : (
          <>
            <Boton variante="secundario" onClick={() => setAnalisis(null)}>Volver</Boton>
            <Boton onClick={crear} cargando={cargando} disabled={cargando || !analisis.items.length}>{cargando ? 'Creando…' : 'Crear pedido'}</Boton>
          </>
        )
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* dictado de corrido que suma a lo escrito (BotonMicrofono, 2/10/2026) */}
          <BotonMicrofono textoActual={texto} onTexto={setTexto} titulo="Dictar el pedido" />
          <span className="text-xs text-tinta/60">Dictalo o pegalo abajo</span>
        </div>
        <AreaTexto value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} placeholder="ej: Hola! me mandás 6 quilmes litro, 2 coca de 2.25 y un fernet? Para Av. Mate 123, pago en efectivo" aria-label="Mensaje del cliente" />

        {analisis && (
          <div className="space-y-3">
            {analisis.items.length > 0 ? (
              // Lo reconocido como Placa roja RESUMEN (2/10/2026): el mismo paquete
              // gráfico de los pedidos del bot. La cantidad se sigue corrigiendo en
              // cada renglón y el círculo rojo la acompaña mientras se escribe.
              <PlacaRoja
                titulo="RESUMEN"
                sub={[
                  analisis.nombre ? `Cliente: ${analisis.nombre}` : null,
                  analisis.items.length === 1 ? '1 producto reconocido' : `${analisis.items.length} productos reconocidos`,
                ].filter(Boolean).join(' · ')}
                renglones={analisis.items.map((it: any, i: number) => {
                  const cantidad = Number(it.cantidad) || 0;
                  const unitario = precioDe(it);
                  return {
                    clave: String(i),
                    cantidad,
                    nombre: it.match,
                    detalle: [`pidió: ${it.pedido}`, unitario != null ? `${numero(cantidad, 2)} × ${pesos(unitario)}` : null].filter(Boolean).join(' · '),
                    importe: unitario != null ? pesos(cantidad * unitario) : undefined,
                    acciones: (
                      <div className="flex items-center gap-2">
                        <div className="w-24 shrink-0">
                          <Entrada type="number" inputMode="decimal" value={it.cantidad} onChange={(e) => setAnalisis((a: any) => ({ ...a, items: a.items.map((x: any, j: number) => j === i ? { ...x, cantidad: Number(e.target.value) } : x) }))} aria-label={`Cantidad de ${it.match}`} className="text-right" />
                        </div>
                        <button
                          type="button"
                          onClick={() => setAnalisis((a: any) => ({ ...a, items: a.items.filter((_: any, j: number) => j !== i) }))}
                          aria-label={`Quitar ${it.match}`}
                          className={unir('ml-auto flex size-11 shrink-0 items-center justify-center rounded-full text-tinta/60 hover:bg-marca-suave hover:text-marca-hondo', FOCO)}
                        >
                          <IconoCerrar className="size-5" />
                        </button>
                      </div>
                    ),
                  };
                })}
                total={totalConPrecios != null ? { etiqueta: 'Total', valor: pesos(totalConPrecios) } : undefined}
                recuadro={analisis.notas ? <TextoClaro rotulo="Nota" texto={analisis.notas} className="text-tinta/70" /> : undefined}
              />
            ) : (
              <div className="space-y-2 rounded-xl border border-black/[0.06] bg-crema-claro p-3">
                {analisis.nombre && <p className="text-sm text-tinta"><b className="font-semibold">Cliente:</b> {analisis.nombre}</p>}
                <p className="text-xs text-tinta/60">0 productos reconocidos.</p>
                <TextoClaro rotulo="Nota" texto={analisis.notas} className="text-sm text-tinta/70" />
              </div>
            )}
            {analisis.sinMatch?.length > 0 && <Aviso tono="atencion">No encontré en el catálogo: {analisis.sinMatch.join(', ')}</Aviso>}
            {aviso && <Aviso tono="error">{aviso}</Aviso>}
          </div>
        )}
        {aviso && !analisis && <Aviso tono="error">{aviso}</Aviso>}
      </div>
    </Modal>
  );
}

/**
 * EN EFECTIVO O POR TRANSFERENCIA, CON EL DESCUENTO (Leandro, 5/12/2026: DOM-89B2B4B0C7C1 decía
 * $176.100 y la clienta había transferido los $158.490 que le cotizó el bot). La tarjeta muestra lo
 * que se cobra con lo que dijo el cliente, y abajo cómo.
 */
function ImporteDelPedido({ p }: { p: PedidoCola }) {
  const cobro = cobroDelPedido(p);
  if (!cobro.conDescuento) return <span className="importe shrink-0 text-sm font-semibold text-tinta">{pesos(p.total)}</span>;
  return (
    <span className="shrink-0 text-right leading-tight">
      <span className="importe block text-sm font-semibold text-tinta">{pesos(cobro.importe)}</span>
      <span className="block text-xs text-tinta/60">{cobro.como}</span>
    </span>
  );
}

/** Debajo del total de la placa: lo que se cobra con el descuento. */
function CobroConDescuento({ cobro }: { cobro: ReturnType<typeof cobroDelPedido> }) {
  return (
    <p className="text-sm text-tinta">
      <b className="font-semibold">Se cobran <span className="importe">{pesos(cobro.importe)}</span> {cobro.como}</b>
      <span className="text-tinta/70"> (con el descuento; con tarjeta, {pesos(cobro.lista)}).</span>
    </p>
  );
}
