import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:3001';

async function reenviar(ruta: string, init: RequestInit = {}) {
  const token = (await cookies()).get('odb_token')?.value;
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
  return NextResponse.json(await res.json().catch(() => ({ message: 'La API no respondió bien' })), { status: res.status });
}
const id = (v: unknown) => encodeURIComponent(String(v ?? ''));

// Op salón (5/11/2026). GET ?recurso=stock&q=… | lugares[&sucursalId] | sinlugar&sucursalId[&categoriaId] | codigo&codigo=… | ingresos&estado=… |
// preparadores | pedidos[&todos=1] | tiempos&dias=7 | parecidos&pedidoId&productoId[&faltan][&fiambreria=1]
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  switch (q.get('recurso')) {
    case 'stock': return reenviar(`/salon/stock?q=${id(q.get('q'))}`);
    // cuánto tiene lugar y qué falta (17/11/2026)
    case 'lugares': return reenviar(`/salon/lugares${q.get('sucursalId') ? `?sucursalId=${id(q.get('sucursalId'))}` : ''}`);
    case 'sinlugar': return reenviar(`/salon/sin-lugar?sucursalId=${id(q.get('sucursalId'))}${q.get('categoriaId') ? `&categoriaId=${id(q.get('categoriaId'))}` : ''}`);
    case 'codigo': return reenviar(`/salon/codigo/${id(q.get('codigo'))}`);
    case 'ingresos': return reenviar(`/salon/ingresos?estado=${id(q.get('estado') ?? 'espera_factura')}`);
    case 'preparadores': return reenviar(`/salon/preparadores${q.get('pedidoId') ? `?pedidoId=${id(q.get('pedidoId'))}` : ''}`);
    case 'tiempos': return reenviar(`/salon/tiempos?dias=${id(q.get('dias') ?? '7')}`);
    case 'pedidos': return reenviar(`/salon/pedidos${q.get('todos') === '1' ? '?todos=1' : ''}`);
    // fiambrería (19/11/2026): los pedidos con algo para preparar
    case 'fiambreria': return reenviar('/salon/fiambreria');
    // «Para otro día» (21/12/2026): lo que se entrega más adelante, sin sonar hasta ese día
    case 'otro-dia': return reenviar('/salon/fiambreria/otro-dia');
    // lo que fiambrería tomó y sigue abierto (29/12/2026)
    case 'tomados': return reenviar('/salon/fiambreria/tomados');
    // «Para entregar» (5/12/2026): lo que armó fiambrería y el cliente todavía no se llevó
    case 'para-entregar': return reenviar('/salon/fiambreria/para-entregar');
    // las entregadas de un día (5/12/2026): ?dia=AAAA-MM-DD, sin día hoy
    case 'entregadas': return reenviar(`/salon/fiambreria/entregadas${q.get('dia') ? `?dia=${id(q.get('dia'))}` : ''}`);
    // los armados de fiambrería (9/12/2026): ?horas=24|48|168
    case 'armados': return reenviar(`/salon/fiambreria/armados${q.get('horas') ? `?horas=${id(q.get('horas'))}` : ''}`);
    // los huevos (1/12/2026): lo que hay para recibir y dividir, y lo que se hizo
    case 'huevos': return reenviar(`/salon/huevos${q.get('sucursalId') ? `?sucursalId=${id(q.get('sucursalId'))}` : ''}`);
    // producción propia (18/12/2026): las picadas y los sándwiches de miga, con su stock y lo cargado
    case 'produccion': return reenviar(`/salon/produccion${q.get('sucursalId') ? `?sucursalId=${id(q.get('sucursalId'))}` : ''}`);
    // «Tengo parecido» (20/11/2026): lo que se parece al que falta, con stock y precio
    case 'parecidos': return reenviar(`/salon/${q.get('fiambreria') === '1' ? 'fiambreria' : 'pedidos'}/${id(q.get('pedidoId'))}/parecidos?productoId=${id(q.get('productoId'))}${q.get('faltan') ? `&faltan=${id(q.get('faltan'))}` : ''}`);
    // devolver y consultar (21/11/2026): lo que espera a la caja y la charla de un pedido
    case 'consultas': return reenviar('/salon/consultas');
    case 'mensajes': return reenviar(`/salon/pedidos/${id(q.get('pedidoId'))}/mensajes`);
    default: return NextResponse.json({ message: 'Recurso desconocido' }, { status: 400 });
  }
}

// POST { accion, … }
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const cuerpo = (x: unknown) => ({ method: 'POST', body: JSON.stringify(x ?? {}) });
  switch (b?.accion) {
    case 'ubicacion': return reenviar('/salon/ubicacion', { method: 'PATCH', body: JSON.stringify({ productoId: b.productoId, sucursalId: b.sucursalId, ubicacion: b.ubicacion }) });
    case 'lugarcategoria': return reenviar('/salon/ubicacion/categoria', { method: 'PATCH', body: JSON.stringify({ sucursalId: b.sucursalId, categoriaId: b.categoriaId, ubicacion: b.ubicacion }) });
    case 'ingreso': return reenviar('/salon/ingresos', cuerpo({ proveedorId: b.proveedorId, sucursalId: b.sucursalId, numeroRemito: b.numeroRemito, notas: b.notas, items: b.items }));
    case 'confirmar': return reenviar(`/salon/ingresos/${id(b.ingresoId)}/confirmar`, cuerpo({ numeroFactura: b.numeroFactura, items: b.items }));
    case 'rechazar': return reenviar(`/salon/ingresos/${id(b.ingresoId)}/rechazar`, cuerpo({ motivo: b.motivo }));
    case 'asignar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/asignar`, cuerpo({ usuarioId: b.usuarioId }));
    // + aprender: un código que el sistema no conocía (20/11/2026)
    case 'carro': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/carro`, cuerpo({ codigo: b.codigo, productoId: b.productoId, cantidad: b.cantidad, aprender: b.aprender === true }));
    case 'sacar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/carro/${id(b.cargaId)}`, { method: 'DELETE' });
    case 'empezar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/empezar`, cuerpo({ volver: b.volver === true }));
    case 'terminar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/terminar`, cuerpo({}));
    // falta stock al armar (19/11/2026)
    // + variedades / avisar (20/11/2026: «no hay ese sabor, y cuáles sí»)
    case 'falta': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/falta`, cuerpo({ productoId: b.productoId, hay: b.hay, reemplazoId: b.reemplazoId, cantidad: b.cantidad, variedades: Array.isArray(b.variedades) ? b.variedades : undefined, pedida: typeof b.pedida === 'string' ? b.pedida : undefined, avisar: b.avisar === true }));
    // «Tengo parecido» y la consulta al cliente (20/11/2026)
    case 'consultar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/consultar`, cuerpo({}));
    case 'decidir-cambio': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/cambios/${id(b.cambioId)}/decidir`, cuerpo({ acepta: b.acepta === true, elegida: typeof b.elegida === 'string' ? b.elegida : undefined }));
    case 'anular-cambio': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/cambios/${id(b.cambioId)}`, { method: 'DELETE' });
    // devolver, deshacer y consultar (21/11/2026)
    case 'devolver': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/devolver`, cuerpo({ motivo: typeof b.motivo === 'string' ? b.motivo : undefined }));
    case 'reabrir': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/reabrir`, cuerpo({}));
    case 'mensaje': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/mensajes`, cuerpo({ texto: b.texto }));
    // sumar un producto que el cliente agregó (25/11/2026)
    case 'sumar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/sumar`, cuerpo({ productoId: b.productoId, cantidad: b.cantidad }));
    // editar un pedido que ya entró (3/12/2026): solo lo que cambió
    case 'editar': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/editar`, cuerpo({
      productos: b.productos, entregaFecha: b.entregaFecha, entregaFranja: b.entregaFranja, direccion: b.direccion, canal: b.canal, formaPago: b.formaPago, notas: b.notas,
    }));
    case 'mensajes-vistos': return reenviar(`/salon/pedidos/${id(b.pedidoId)}/mensajes/vistos`, cuerpo({}));
    case 'fiambreria-preparo': return reenviar(`/salon/fiambreria/${id(b.pedidoId)}/preparo`, cuerpo({}));
    case 'fiambreria-lista': return reenviar(`/salon/fiambreria/${id(b.pedidoId)}/lista`, cuerpo({ volver: b.volver === true }));
    // fiambrería se lo dio al cliente; nunca cobra (5/12/2026)
    case 'fiambreria-entregue': return reenviar(`/salon/fiambreria/${id(b.pedidoId)}/entregue`, cuerpo({}));
    // «No hay» desde la ventana de fiambrería (19/11/2026)
    case 'fiambreria-falta': return reenviar(`/salon/fiambreria/${id(b.pedidoId)}/falta`, cuerpo({ productoId: b.productoId, hay: b.hay, reemplazoId: b.reemplazoId, cantidad: b.cantidad }));
    // los huevos (1/12/2026): administración pasa; fiambrería recibe y divide
    case 'huevos-pasar': return reenviar('/salon/huevos/pases', cuerpo({ sucursalId: b.sucursalId, cajones: b.cajones }));
    case 'huevos-anular-pase': return reenviar(`/salon/huevos/pases/${id(b.id)}/anular`, cuerpo({}));
    case 'huevos-recibir': return reenviar(`/salon/huevos/pases/${id(b.id)}/recibir`, cuerpo({ recibidos: b.recibidos }));
    case 'huevos-deshacer-recepcion': return reenviar(`/salon/huevos/pases/${id(b.id)}/deshacer`, cuerpo({}));
    case 'huevos': return reenviar('/salon/huevos', cuerpo({ sucursalId: b.sucursalId, enteros: b.enteros, docenas: b.docenas, medias: b.medias, rotos: b.rotos }));
    case 'huevos-deshacer': return reenviar(`/salon/huevos/${id(b.id)}/deshacer`, cuerpo({}));
    // producción propia (18/12/2026): lo que se hizo va directo al stock
    case 'produccion': return reenviar('/salon/produccion', cuerpo({ sucursalId: b.sucursalId, items: Array.isArray(b.items) ? b.items : undefined }));
    case 'produccion-deshacer': return reenviar(`/salon/produccion/${id(b.id)}/deshacer`, cuerpo({}));
    default: return NextResponse.json({ message: 'Acción desconocida' }, { status: 400 });
  }
}
