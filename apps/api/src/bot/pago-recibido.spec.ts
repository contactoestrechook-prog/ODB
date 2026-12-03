import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import {
  compraEnArmado, type DeLaCasa, destinoDelPago, diferenciaDelPago, enOraciones, esDeHacePoco, loQueFalta, pagaLaCompra, preguntaQueFalta, renglonesDelPago,
} from './pago-recibido';
import { cobroParaMostrar, guardarAdjuntoDelBot } from '../clientes/cobro-para-mostrar';

// EL PAGO QUE ENTRA SIN PEDIDO (Leandro, 30/11/2026, por Juan Pablo: «le entró el pago y no
// el pedido… súper desprolijo todo el texto, escrito todo junto, no se entiende»). Los
// mensajes son los reales de Ailin («Campos 169», línea local) de ese día.

process.env.ANTHROPIC_API_KEY ??= 'test';

const LID = '74943001825485';
const LISTA = '• D.V. Catena Pinot-Pinot — 1 × $24.500 c/u = $24.500\n• Amiguito Criolla x750cc — 1 × $28.200 c/u = $28.200\n\n*Total: $52.700*, o $47.430 por transferencia.\n\n¿Lo retirás en la sucursal Saint Thomas o querés envío? El envío es para pedidos desde $70.000 y este suma $52.700.\n\nDecime también a nombre de quién lo dejo.';
const ALIAS = 'Alias: outlet.de.bebidas · CBU: 0720738120000000655518 · Titular: Chinvenguencha SRL (Santander). Cuando transfieras, mandame el comprobante por acá.';
const ANTES = 'Sí, tengo el Amiguito Criolla. Cambio el Amistad por ese.\n\n• 1 × D.V. Catena Pinot-Pinot\n• 1 × Amiguito Criolla 750 cc';
const MOTIVO = 'Transfirió $52.700 por Mercado Pago (Ailin Sofia Gatto) a Chinvenguencha SRL. Corresponde al pedido de D.V. Catena Pinot-Pinot y Amiguito Criolla ($52.700 lista; el total por transferencia era $47.430). Dice que son "ambos pagos" (ODB y Fruit). Pedido aún sin crear; falta retiro/envío y nombre.';
const FOTO = `https://utemmsmuwocerhmuxrbs.supabase.co/storage/v1/object/sign/bot-adjuntos/whatsapp/${LID}@lid/1796064426037.jpeg?token=eyJraWQiOiJ5`;
const RUTA = `whatsapp/${LID}@lid/1796064426037.jpeg`;

describe('la lista con total que mostró el bot ES una compra en curso', () => {
  it('AILIN: los dos vinos, los dos totales y lo que faltaba', () => {
    expect(compraEnArmado([ALIAS, LISTA, ANTES])).toEqual({
      renglones: ['1 × D.V. Catena Pinot-Pinot', '1 × Amiguito Criolla 750 cc'],
      total: 52700, totalTransferencia: 47430, faltaEntrega: true, faltaNombre: true,
    });
  });

  it('si después de esa lista hubo un pedido con su código, ya no hay nada en armado', () => {
    expect(compraEnArmado(['Pedido PICKUP-B5F389B7CD2A confirmado a nombre de Ailin. Total: $52.700.', LISTA])).toBeNull();
  });

  it('manda la lista más nueva, y sin ninguna lista no hay compra', () => {
    const otra = '• Coca Cola 1.75l — 4 × $4.700 c/u = $18.800\n\n*Total: $18.800*';
    expect(compraEnArmado([otra, LISTA])).toMatchObject({ total: 18800, totalTransferencia: null });
    expect(compraEnArmado([ALIAS, 'Buen día. ¿Qué necesitás?'])).toBeNull();
    expect(compraEnArmado([])).toBeNull();
  });

  // (3/12/2026) Vany, La Providencia 287: «Transferencia, recordame el alias» con la lista todavía sin
  // precios. El bot le pasó el alias y el CBU antes del total; transfirió y el pedido entró recién con
  // el comprobante, sin que el local pudiera ver si tenía todo.
  it('VANY: una lista todavía sin precios también es una compra en curso', () => {
    expect(compraEnArmado([VANY_LISTA])).toEqual({
      renglones: ['2 × Milanesa Pane Suprema de Pollo x 1 kg', '2 × Milanesa Pane de Peceto x 1 kg', '2 × Medallón de Merluza Berardi x 500 g', '1 × Papas Noisette Mc Cain x 600 g'],
      total: 0, totalTransferencia: null, faltaEntrega: false, faltaNombre: true, sinPrecios: true,
    });
    expect(compraEnArmado([ALIAS, ANTES])).toMatchObject({ sinPrecios: true, renglones: ['1 × D.V. Catena Pinot-Pinot', '1 × Amiguito Criolla 750 cc'] });
    // sin total no se dice «este suma $0»
    expect(preguntaQueFalta(compraEnArmado([VANY_LISTA])!, 70000)).toBe('¿A nombre de quién lo dejo?');
  });

  it('el precio en efectivo de un renglón no se toma por el total por transferencia', () => {
    const m = '• Chandon Extra Brut 750 cc — 2 × $22.700 c/u = $45.400 ($40.860 en efectivo o transferencia)\n• Coca Cola — 1 × $4.700 c/u = $4.700\n\n*Total: $50.100*, o $45.560 en efectivo o transferencia.';
    expect(compraEnArmado([m])).toMatchObject({ total: 50100, totalTransferencia: 45560 });
  });

  it('lo que falta se le vuelve a preguntar al cliente, con el mínimo del envío si no llega', () => {
    const c = compraEnArmado([LISTA])!;
    expect(preguntaQueFalta(c, 70000)).toBe('¿Lo retirás en la sucursal Saint Thomas o querés envío? El envío es para pedidos desde $70.000 y este suma $52.700. ¿A nombre de quién lo dejo?');
    expect(preguntaQueFalta({ ...c, total: 90000, faltaNombre: false }, 70000)).toBe('¿Lo retirás en la sucursal Saint Thomas o querés envío?');
    expect(preguntaQueFalta({ ...c, faltaEntrega: false }, 70000)).toBe('¿A nombre de quién lo dejo?');
    expect(loQueFalta(c)).toEqual(['si retira o se lo enviamos', 'a nombre de quién']);
  });
});

describe('lo que pagó contra lo que tenía que pagar', () => {
  it('AILIN y Grupo Pitford (5/11) pagaron el total de lista: transfirieron de más', () => {
    expect(diferenciaDelPago(52700, { total: 52700, totalTransferencia: 47430 })).toEqual({ tono: 'ojo', texto: 'Transfirió $5.270 de más: por transferencia eran $47.430.' });
    expect(diferenciaDelPago(95300, { total: 95300, totalTransferencia: 85770 })?.texto).toBe('Transfirió $9.530 de más: por transferencia eran $85.770.');
  });

  it('justo, de menos, sin descuento y sin datos', () => {
    expect(diferenciaDelPago(47430, { total: 52700, totalTransferencia: 47430 })).toEqual({ tono: 'bien', texto: 'Transfirió justo: por transferencia eran $47.430.' });
    expect(diferenciaDelPago(62400, { total: 62440 })).toEqual({ tono: 'ojo', texto: 'Faltan $40: el total era $62.440.' }); // Siciliano, 14/11
    expect(diferenciaDelPago(null, { total: 52700 })).toBeNull();
    expect(diferenciaDelPago(52700, null)).toBeNull();
  });
});

describe('qué es cada pago', () => {
  it('la cuenta corriente primero, después el pedido, y sin ninguno de los dos la compra', () => {
    expect(destinoDelPago({ cuenta: true, pedido: true, compra: true })).toBe('cuenta');
    expect(destinoDelPago({ cuenta: false, pedido: true, compra: false })).toBe('pedido');
    expect(destinoDelPago({ cuenta: false, pedido: false, compra: true })).toBe('sin_pedido');
    expect(destinoDelPago({ cuenta: false, pedido: false, compra: false })).toBe('suelto');
  });

  it('con cuenta corriente, es de la compra solo si el monto es justo el total', () => {
    const c = compraEnArmado([LISTA])!;
    expect(pagaLaCompra(52700, c, true)).toBe(true);
    expect(pagaLaCompra(47430, c, true)).toBe(true);
    expect(pagaLaCompra(300000, c, true)).toBe(false); // paga su deuda
    expect(pagaLaCompra(50000, c, false)).toBe(true);
    expect(pagaLaCompra(50000, null, false)).toBe(false);
  });
});

describe('el aviso se lee en renglones', () => {
  it('una oración por renglón, sin cortar las iniciales, las abreviaturas ni los montos', () => {
    expect(enOraciones(MOTIVO)).toEqual([
      'Transfirió $52.700 por Mercado Pago (Ailin Sofia Gatto) a Chinvenguencha SRL.',
      'Corresponde al pedido de D.V. Catena Pinot-Pinot y Amiguito Criolla ($52.700 lista; el total por transferencia era $47.430).',
      'Dice que son "ambos pagos" (ODB y Fruit).',
      'Pedido aún sin crear; falta retiro/envío y nombre.',
    ]);
    expect(enOraciones('Entregar en Av. Castex 3601. Recibe Ana.')).toEqual(['Entregar en Av. Castex 3601.', 'Recibe Ana.']);
    expect(enOraciones('Pagó la Sra. Gómez por Distri Sur S.A. Pide factura.')).toEqual(['Pagó la Sra. Gómez por Distri Sur S.A. Pide factura.']);
    expect(enOraciones(null)).toEqual([]);
  });

  it('AILIN: primero que el pedido no está cargado, qué compra, cuánto de más y qué falta; al final, la nota', () => {
    expect(renglonesDelPago({ destino: 'sin_pedido', monto: 52700, compra: compraEnArmado([ALIAS, LISTA]), motivo: MOTIVO }).slice(0, 7)).toEqual([
      '⚠ El pedido NO está cargado.',
      '• 1 × D.V. Catena Pinot-Pinot',
      '• 1 × Amiguito Criolla 750 cc',
      '⚠ Transfirió $5.270 de más: por transferencia eran $47.430.',
      'Falta saber si retira o se lo enviamos y a nombre de quién.',
      '',
      'Lo que anotó el bot:',
    ]);
  });

  it('el de un pedido y el de una cuenta corriente dicen de qué son', () => {
    expect(renglonesDelPago({ destino: 'pedido', monto: 61260, pedido: { codigo: 'DOM-C3AAA91EA42F', total: 61460, totalTransferencia: 61460 }, motivo: '' }))
      .toEqual(['Es del pedido DOM-C3AAA91EA42F ($61.460).', '⚠ Faltan $200: el total era $61.460.']);
    expect(renglonesDelPago({ destino: 'cuenta', monto: 50000, cuenta: { titular: 'Chagas 4325', saldo: 120000, enCobros: true }, motivo: '' }))
      .toEqual(['Cuenta corriente de Chagas 4325: debe $120.000.', 'Quedó en Clientes → Cobros a ingresar para aprobar.']);
  });

  it('el cobro de la captura, guardado como antes, ya se lee ordenado y su comprobante se puede volver a abrir', () => {
    const m = cobroParaMostrar({ nota: `WhatsApp +${LID}: ${MOTIVO} · comprobante: ${FOTO}`, comprobante_url: null, datos: null });
    expect(m).toMatchObject({ porWhatsapp: true, concepto: 'Pago a cuenta', comprobante: { bucket: 'bot-adjuntos', ruta: RUTA } });
    expect(m.detalle).toHaveLength(4);
    expect(JSON.stringify(m.detalle)).not.toMatch(/https?:|token|WhatsApp \+/);
  });

  it('los nuevos guardan la ruta (no el enlace que vence), y los que cargó la caja siguen igual', () => {
    expect(guardarAdjuntoDelBot(FOTO)).toBe(`bot-adjuntos/${RUTA}`);
    expect(guardarAdjuntoDelBot(undefined)).toBeNull();
    expect(cobroParaMostrar({ nota: MOTIVO, comprobante_url: `bot-adjuntos/${RUTA}`, datos: { origen: 'whatsapp', de: 'Ailin Sofia Gatto', telefono: '11 5471-3838' } }))
      .toMatchObject({ porWhatsapp: true, de: 'Ailin Sofia Gatto', telefono: '11 5471-3838', concepto: 'Pago a cuenta', comprobante: { bucket: 'bot-adjuntos', ruta: RUTA } });
    expect(cobroParaMostrar({ nota: 'Reparto Nº 12', comprobante_url: 'cobranzas/2026-11/x.jpg' }))
      .toEqual({ porWhatsapp: false, de: null, telefono: null, detalle: ['Reparto Nº 12'], concepto: 'Reparto Nº 12', comprobante: { bucket: 'comprobantes', ruta: 'cobranzas/2026-11/x.jpg' } });
  });
});

// ---- el servicio, con una base falsa ----

type Escritura = { tabla: string; op: string; fila: any };
function baseFalsa(config: Record<string, (op: string) => any> = {}) {
  const escrituras: Escritura[] = [];
  const db: any = {
    escrituras,
    rpc: jest.fn(async () => ({ data: null, error: null })),
    storage: { from: (bucket: string) => ({ createSignedUrl: async (ruta: string) => ({ data: { signedUrl: `https://firmado/${bucket}/${ruta}` } }) }) },
    from(tabla: string) {
      let op = 'select';
      const res = () => config[tabla]?.(op) ?? { data: op === 'insert' ? { id: `${tabla}-1` } : null, error: null };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res();
          if (['insert', 'update', 'upsert'].includes(String(k))) return (fila: any) => { op = String(k); escrituras.push({ tabla, op, fila }); return b; };
          return () => b;
        },
      });
      return b;
    },
  };
  return db;
}

const SIN_CUENTA = { existe: true, clienteId: '377a32b6', nombre: 'Campos 169', ctaCte: false, saldoCtaCte: 0 };
const CON_CUENTA = { ...SIN_CUENTA, ctaCte: true, saldoCtaCte: 120000, cuentaCorriente: { titularId: 'titular-1', titular: 'Chagas 4325', propia: false, comoPaga: '' } };

const casa = (...textos: string[]): DeLaCasa[] => textos.map((texto) => ({ texto }));
const VANY_LISTA = 'Sumo las papas.\n\n• 2 × Milanesa Pane Suprema de Pollo x 1 kg\n• 2 × Milanesa Pane de Peceto x 1 kg\n• 2 × Medallón de Merluza Berardi x 500 g\n• 1 × Papas Noisette Mc Cain x 600 g\n\n¿Cómo lo pagás: efectivo, transferencia, tarjeta o cuenta corriente? Decime también a nombre de quién va.';
const hace = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

function armar(ident: any, config: Record<string, (op: string) => any> = {}) {
  const db = baseFalsa({ bot_mensajes: () => ({ data: [{ respuesta: ALIAS }, { respuesta: LISTA }], error: null }), bot_contactos: () => ({ data: { telefono_real: '5491154713838', nombre_wa: 'Ailin' }, error: null }), ...config });
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  const envios: any[] = [];
  s.lineas = { config: jest.fn(async () => ({ derivar_pagos_a: '5491125213601', alias_pago: 'outlet.de.bebidas' })), etiqueta: jest.fn(async () => 'Línea local') };
  s.enviarPorWhatsapp = jest.fn(async (p: any) => { envios.push(p); return { enviado: true, id: 'W1' }; });
  s.identificarCliente = jest.fn(async () => ident);
  s.insertarAlerta = jest.fn(async (a: any) => { db.escrituras.push({ tabla: 'alertas_internas', op: 'insert', fila: a }); });
  const filas = (tabla: string) => db.escrituras.filter((e: Escritura) => e.tabla === tabla && e.op === 'insert').map((e: Escritura) => e.fila);
  const pagar = (extra: any = {}) => s.derivarPago('local', LID, MOTIVO, {
    tipo: 'comprobante_enviado', monto: 52700, deQuien: 'Ailin Sofia Gatto', comprobanteUrl: FOTO, delBot: casa(ALIAS, LISTA, ANTES), charlaViva: true, ...extra,
  });
  return { s, db, envios, filas, pagar };
}

describe('llega el comprobante', () => {
  it('AILIN: no es una deuda. No va a «Cobros a ingresar» y suena en la caja con la compra', async () => {
    const { filas, pagar } = armar(SIN_CUENTA);
    await pagar();
    expect(filas('cobranzas_pendientes')).toHaveLength(0);
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(1);
    expect(filas('bot_pedidos_sin_cargar')[0]).toMatchObject({
      linea: 'local', telefono: LID,
      pago: { monto: 52700, de: 'Ailin Sofia Gatto', comprobante: RUTA, compra: { total: 52700, totalTransferencia: 47430 } },
    });
  });

  it('AILIN: la campanita y el WhatsApp dicen que el pedido no está cargado, sin enlaces ni el número interno', async () => {
    const { filas, envios, pagar } = armar(SIN_CUENTA);
    await pagar();
    const alerta = filas('alertas_internas')[0];
    expect(alerta.titulo).toBe('Pagó $52.700 y el pedido NO está cargado: Campos 169');
    expect(alerta.referencia.link).toBe(`/pedidos?charla=local~${LID}`);
    expect(alerta.detalle.split('\n')[0]).toBe('⚠ El pedido NO está cargado.');
    const texto = envios[0].text as string;
    expect(texto).toContain('De: Campos 169 (transfirió Ailin Sofia Gatto) · 11 5471-3838');
    expect(texto).toContain('\n⚠ Transfirió $5.270 de más: por transferencia eran $47.430.\n');
    for (const t of [alerta.detalle, texto]) {
      expect(t).not.toMatch(/https?:|token=/);
      expect(t).not.toContain(LID);
    }
    expect(envios[0].imagenUrl).toBe(FOTO); // la foto va adjunta
  });

  it('con cuenta corriente va a «Cobros a ingresar», a nombre de la cuenta y con cada dato por separado', async () => {
    const { filas, pagar } = armar(CON_CUENTA);
    await pagar({ monto: 100000 });
    expect(filas('cobranzas_pendientes')).toEqual([expect.objectContaining({
      cliente_id: 'titular-1', monto: 100000, nota: MOTIVO, comprobante_url: `bot-adjuntos/${RUTA}`,
      datos: { origen: 'whatsapp', linea: 'local', chat: LID, telefono: '11 5471-3838', de: 'Ailin Sofia Gatto' },
    })]);
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(0); // paga su deuda, no la compra
  });

  it('con cuenta corriente y justo el total de la compra: va a la cuenta Y suena en la caja', async () => {
    const { filas, pagar } = armar(CON_CUENTA);
    await pagar({ monto: 47430 });
    expect(filas('cobranzas_pendientes')).toHaveLength(1);
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(1);
    expect(filas('alertas_internas')[0].detalle).toContain('el pedido NO está cargado');
  });

  it('una cuenta reconocida solo por la dirección no alcanza para acreditarle plata', async () => {
    const { filas, pagar } = armar({ ...SIN_CUENTA, cuentaCorriente: { ...CON_CUENTA.cuentaCorriente, porDireccion: 'Chagas 4325' } });
    await pagar();
    expect(filas('cobranzas_pendientes')).toHaveLength(0);
  });

  it('si el pedido ya está cargado (también a mano), el aviso dice cuál es y no suena nada', async () => {
    const pedido = { id: 'ped-1', estado: 'recibido', pagado_en: null, total: 52700, qr_retiro: 'PICKUP-AAAA1111', cliente_id: '377a32b6', creado_en: new Date(Date.now() - 20 * 3600_000).toISOString() };
    const { s, filas, pagar } = armar(SIN_CUENTA, { pedidos: () => ({ data: [pedido], error: null }) });
    s.totalTransferenciaDelPedido = jest.fn(async () => 47430);
    await pagar();
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(0);
    expect(filas('cobranzas_pendientes')).toHaveLength(0);
    expect(filas('alertas_internas')[0].detalle).toContain('Es del pedido PICKUP-AAAA1111 ($52.700).\n⚠ Transfirió $5.270 de más');
    expect(filas('alertas_internas')[0].referencia.link).toBe('/pedidos?pedido=ped-1');
  });

  it('un pedido viejo ya entregado, o cancelado, no tapa una compra nueva sin cargar', async () => {
    const base = { pagado_en: hace(40), total: 9000, qr_retiro: 'DOM-VIEJO123', cliente_id: 'x' };
    const { filas, pagar } = armar(SIN_CUENTA, { pedidos: () => ({ data: [{ ...base, id: 'a', estado: 'entregado', creado_en: hace(48) }, { ...base, id: 'b', estado: 'cancelado', creado_en: hace(1) }], error: null }) });
    await pagar();
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(1);
  });

  it('un pago suelto (sin ninguna compra en la charla) avisa como siempre, sin sonar en la caja', async () => {
    const { filas, envios, pagar } = armar({ existe: false });
    await pagar({ delBot: casa('Buen día. ¿Qué necesitás?') });
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(0);
    expect(filas('alertas_internas')[0].titulo).toBe('Comprobante de $52.700 de Ailin Sofia Gatto');
    expect(envios).toHaveLength(1);
  });

  it.each(['pedidos', 'bot_mensajes'])('si no se puede leer la base (%s), no se afirma que falta el pedido, y el aviso sale igual', async (tabla) => {
    const { filas, envios, pagar } = armar(SIN_CUENTA, { [tabla]: () => ({ data: null, error: { message: 'se cortó' } }) });
    await pagar();
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(0);
    expect(filas('alertas_internas')[0].detalle).not.toContain('NO está cargado');
    expect(envios).toHaveLength(1);
  });

  // la charla guardada no vence: la lista de la semana pasada sigue ahí cuando paga lo que compró hoy en el local
  it('una lista de días atrás no es la compra que está pagando: no suena en la caja', async () => {
    const { filas, envios, pagar } = armar(SIN_CUENTA, { bot_mensajes: () => ({ data: [{ respuesta: 'Hola. ¿En qué te ayudo?' }], error: null }) });
    await pagar();
    expect(filas('bot_pedidos_sin_cargar')).toHaveLength(0);
    expect(filas('cobranzas_pendientes')).toHaveLength(0);
    expect(filas('alertas_internas')[0].detalle).not.toContain('NO está cargado');
    expect(envios).toHaveLength(1);
  });

  it('la lista que escribió una persona cuenta por su propia hora', async () => {
    const sinNadaDelBot = { bot_mensajes: () => ({ data: [], error: null }) };
    const hoy = armar(SIN_CUENTA, sinNadaDelBot);
    await hoy.pagar({ delBot: [{ texto: ALIAS }, { texto: LISTA, en: hace(2) }] });
    expect(hoy.filas('bot_pedidos_sin_cargar')).toHaveLength(1);
    const vieja = armar(SIN_CUENTA, sinNadaDelBot);
    await vieja.pagar({ delBot: [{ texto: ALIAS }, { texto: LISTA, en: hace(50) }] });
    expect(vieja.filas('bot_pedidos_sin_cargar')).toHaveLength(0);
    expect(esDeHacePoco({ texto: LISTA, en: hace(50) }, new Set([LISTA]))).toBe(false); // manda su hora
  });

  it('sin nombre va el teléfono de verdad o «sin identificar», nunca el número interno; y no se inventa quién transfirió', async () => {
    const titulo = async (contacto: any) => {
      const x = armar({ existe: false }, { bot_contactos: () => ({ data: contacto, error: null }) });
      await x.pagar({ deQuien: undefined });
      expect(x.envios[0].text).not.toContain(LID);
      expect(x.envios[0].text).not.toContain('(transfirió');
      expect(x.filas('bot_pedidos_sin_cargar')[0].pago.de).toBeNull();
      return x.filas('alertas_internas')[0].titulo;
    };
    expect(await titulo({ telefono_real: '5491154713838', nombre_wa: 'Ailin' })).toBe('Pagó $52.700 y el pedido NO está cargado: Ailin (ver comprobante adjunto)');
    expect(await titulo({ telefono_real: '5491154713838' })).toBe('Pagó $52.700 y el pedido NO está cargado: 11 5471-3838 (ver comprobante adjunto)');
    expect(await titulo(null)).toBe('Pagó $52.700 y el pedido NO está cargado: Cliente sin identificar (ver comprobante adjunto)');
  });
});

describe('el alias no sale antes que el pedido', () => {
  const pedirAlias = (s: any, extra: any = {}) => s.derivarPago('local', LID, 'pide el alias', { tipo: 'quiere_pagar', delBot: casa(LISTA, ANTES), charlaViva: true, ...extra });

  it('AILIN: con la lista a la vista, le llega cuando esté listo y se le pregunta lo que falta', async () => {
    const { s } = armar(SIN_CUENTA);
    const r = await pedirAlias(s);
    expect(r.respuestaFija).toBe('El alias te llega cuando tu pedido esté listo, con el total final.\n¿Lo retirás en la sucursal Saint Thomas o querés envío? El envío es para pedidos desde $70.000 y este suma $52.700. ¿A nombre de quién lo dejo?');
    expect(JSON.stringify(r)).not.toContain('outlet.de.bebidas');
  });

  it('sin una compra a la vista (una deuda, un pago suelto), o con la charla vieja, se da como siempre', async () => {
    const { s } = armar(SIN_CUENTA);
    expect((await pedirAlias(s, { delBot: casa('Buen día. ¿Qué necesitás?') })).respuestaFija).toContain('outlet.de.bebidas');
    expect((await pedirAlias(s, { charlaViva: false })).respuestaFija).toContain('outlet.de.bebidas');
    // escribió hace un minuto, pero la lista es de la semana pasada: quiere pagar otra cosa
    const vieja = armar(SIN_CUENTA, { bot_mensajes: () => ({ data: [], error: null }) });
    expect((await pedirAlias(vieja.s)).respuestaFija).toContain('outlet.de.bebidas');
  });

  it('VANY: con la lista todavía sin precios tampoco sale: le llega con el pedido listo y se le pregunta lo que falta', async () => {
    const { s } = armar(SIN_CUENTA, { bot_mensajes: () => ({ data: [{ respuesta: VANY_LISTA }], error: null }) });
    const r = await pedirAlias(s, { delBot: casa(VANY_LISTA) });
    expect(r.respuestaFija).toBe('El alias te llega cuando tu pedido esté listo, con el total final.\n¿A nombre de quién lo dejo?');
    expect(JSON.stringify(r)).not.toContain('outlet.de.bebidas');
    expect(r.aviso).toMatch(/preparar_pedido/);
  });

  it('si alguien ya cargó el pedido a mano, el alias no se frena', async () => {
    const pedido = { id: 'ped-1', estado: 'listo', pagado_en: null, total: 52700, qr_retiro: 'PICKUP-AAAA1111', cliente_id: '377a32b6', creado_en: new Date().toISOString() };
    const { s } = armar(SIN_CUENTA, { pedidos: () => ({ data: [pedido], error: null }) });
    expect((await pedirAlias(s)).respuestaFija).toContain('outlet.de.bebidas');
  });

  it('el turno le pasa lo que dijo la casa y si la charla está viva', () => {
    const fuente = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');
    expect(fuente).toContain("filter((m: any) => m?.role === 'assistant').map((m: any) => ({ texto: String(m.content ?? ''), en: m.en ?? null })).reverse().slice(0, 8)");
    expect(fuente).toContain('charlaViva: ctx.charlaViva === true,');
  });
});

describe('la ventana de la caja', () => {
  it('AILIN: se ve sin resumen, con lo que pagó, la diferencia, lo que falta y el comprobante', async () => {
    const fila = {
      id: 'sc-1', linea: 'local', telefono: LID, dicho: '', cotizacion_id: null, creado_en: new Date(Date.now() - 6 * 60_000).toISOString(),
      pago: { monto: 52700, de: 'Ailin Sofia Gatto', comprobante: RUTA, compra: compraEnArmado([ALIAS, LISTA]) },
    };
    const { s } = armar(SIN_CUENTA, {
      bot_pedidos_sin_cargar: () => ({ data: [fila], error: null }),
      bot_conversaciones: () => ({ data: { bot_activo: true, mensajes: [{ role: 'user', content: 'ahí va el comprobante' }] }, error: null }),
      bot_cotizaciones: () => ({ data: null, error: null }),
    });
    s.pedidos = { sucursalPickup: jest.fn(async () => ({ id: 'suc-st' })) };
    s.bloqueadosEnResponde = jest.fn(async () => []);
    s.telefonoBloqueado = jest.fn(async () => false);
    s.renglonDeLinea = jest.fn(async () => 'WhatsApp: Línea local');
    s.nombreDeContacto = jest.fn(async () => 'Ailin');
    s.pedidoDeLaCharlaDesde = jest.fn(async () => null);
    const r = await s.pedidosSinCargarParaLaCaja();
    expect(r.pedidos[0]).toMatchObject({
      puedeCargar: false, linea: 'local', telefono: LID, total: 52700, entrega: 'Retiro o envío sin definir',
      renglones: ['1 × D.V. Catena Pinot-Pinot', '1 × Amiguito Criolla 750 cc'],
      pago: {
        monto: 52700, de: 'Ailin Sofia Gatto', comprobanteUrl: `https://firmado/bot-adjuntos/${RUTA}`,
        diferencia: { tono: 'ojo', texto: 'Transfirió $5.270 de más: por transferencia eran $47.430.' },
        falta: ['si retira o se lo enviamos', 'a nombre de quién'],
      },
    });
  });

  it('el panel: sin resumen ofrece «Pasar a pedido» y abre esa charla; los cobros no muestran la nota cruda', () => {
    const ADMIN = join(__dirname, '../../../admin/app');
    const ventana = readFileSync(join(ADMIN, 'ui/AvisoPedidoSinCargar.tsx'), 'utf8');
    expect(ventana).toContain('Pagó y no está cargado');
    expect(ventana).toContain('/pedidos?charla=${encodeURIComponent(`${p.linea}~${p.telefono}`)}');
    expect(readFileSync(join(ADMIN, 'ui/PedidosWorkspace.tsx'), 'utf8')).toContain("get('charla')");
    const cobros = readFileSync(join(ADMIN, 'ui/CobrosAIngresar.tsx'), 'utf8');
    expect(cobros).not.toContain('c.nota');
    expect(cobros).toContain('Aprobar igual');
  });
});
