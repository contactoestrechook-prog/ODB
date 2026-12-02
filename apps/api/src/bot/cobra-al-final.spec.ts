import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import { compraSinCerrar, muestraUnaCompra, sinAliasSinPermiso, traeDatosParaTransferir } from './cobra-al-final';

// CANDADO: EL BOT COBRA AL FINAL (Leandro, 2/12/2026: «el bot siempre cobra al final, ya lo
// habíamos hablado, no sé qué pasa, solucioná de raíz»). Jaqui: «acá nuevamente está tomando un
// pedido y a su vez le está pidiendo transferencia, pero no tiene el monto el cliente».
// infra/servidor/publicar.sh corre esta prueba antes de mandar nada: si falla, no se publica.
// La regla la cambia Leandro: nunca se arregla una falla de este candado aflojando la prueba.

process.env.ANTHROPIC_API_KEY ??= 'test';

const CHAT = '5491100000999';
// lo que vio el cliente el 2/12/2026 a las 18:51 (la placa «TU PEDIDO», 6 productos)
const LISTA_SIN_PRECIOS = 'Buenas tardes.\n• 6 × Coca Cola 1,75 L\n• 12 × Coca Cola lata 354 cc\n• 24 × Sprite lata 355 cc\n• 6 × Sprite 1,75 L\n• 15 packs de Villavicencio sin gas 500 cc (6 botellas por pack, 90 botellas)\n• 6 × KO agua 1 L\n\n¿Querés sumar algo y cómo lo pagás: efectivo, transferencia o tarjeta?';
// y lo que le llegó a las 18:54, después de «Transferencia»
const ALIAS_SUELTO = 'Alias: outlet.de.bebidas · CBU: 0720738120000000655518 · Titular: Chinvenguencha SRL (Santander). Cuando transfieras, mandame el comprobante por acá.';
const LISTA_CON_TOTAL = '• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000\n\n*Total: $55.200*\n\n¿Lo retirás en la sucursal Saint Thomas o querés envío? Decime también a nombre de quién lo dejo.';
const CFG = { derivar_pagos_a: '5491125213601', alias_pago: 'outlet.de.bebidas', cbu_pago: '0720738120000000655518', titular_pago: 'Chinvenguencha SRL', banco_pago: 'Santander' };

describe('qué es una compra que todavía no se cerró', () => {
  it('JAQUI: la lista SIN precios con «¿cómo lo pagás?» es una compra', () => {
    expect(muestraUnaCompra(LISTA_SIN_PRECIOS)).toBe(true);
    expect(compraSinCerrar([LISTA_SIN_PRECIOS])).toBe(LISTA_SIN_PRECIOS);
  });

  it('también la lista sola, la lista con total, «¿Lo confirmo?», el retiro o envío y el nombre', () => {
    expect(muestraUnaCompra('Te anoto:\n• 2 × Fernet Branca 750 cc\n• 1 × Coca Cola 2,25 L')).toBe(true);
    expect(muestraUnaCompra('• 250 g de jamón cocido natural')).toBe(true);
    expect(muestraUnaCompra(LISTA_CON_TOTAL)).toBe(true);
    expect(muestraUnaCompra('Total: $55.200. ¿Lo confirmo?')).toBe(true);
    expect(muestraUnaCompra('¿Lo retirás en la sucursal o querés envío?')).toBe(true);
    expect(muestraUnaCompra('Perfecto. ¿A nombre de quién lo dejo?')).toBe(true);
    expect(muestraUnaCompra('¿Está completo el pedido o querés sumar algo?')).toBe(true);
  });

  it('un precio suelto, un horario o un saludo no son una compra', () => {
    expect(muestraUnaCompra('El Fernet Branca 750 cc cuesta $21.900, o $19.710 en efectivo o transferencia.')).toBe(false);
    expect(muestraUnaCompra('• Ramen Arcor de Pollo Picante — $3.500\n• Ramen Cup Arcor de pollo picante x 65gr — $3.700')).toBe(false);
    expect(muestraUnaCompra('Hoy la sucursal Saint Thomas atiende hasta las 21:00.')).toBe(false);
    expect(muestraUnaCompra('Buen día. ¿Qué necesitás?')).toBe(false);
    expect(compraSinCerrar(['Buen día. ¿Qué necesitás?', ALIAS_SUELTO])).toBeNull();
    expect(compraSinCerrar([])).toBeNull();
  });

  it('después del código de un pedido, manda ese pedido; una lista nueva vuelve a abrir', () => {
    expect(compraSinCerrar(['Listo, tu pedido DOM-1284BEF14D1D quedó confirmado.', LISTA_SIN_PRECIOS])).toBeNull();
    expect(compraSinCerrar([LISTA_SIN_PRECIOS, 'Tu pedido DOM-1284BEF14D1D ya está listo.'])).toBe(LISTA_SIN_PRECIOS);
  });
});

describe('el candado sobre lo que escribe el modelo', () => {
  it('JAQUI: el alias suelto se va y queda que le llega con el pedido listo', () => {
    const r = sinAliasSinPermiso(`Perfecto.\n${ALIAS_SUELTO}`, CFG);
    expect(r.saco).toBe(true);
    expect(r.texto).toBe('Perfecto.\n\nEl alias te llega cuando tu pedido esté listo, con el total final.');
    expect(r.texto).not.toMatch(/outlet|0720738|Chinvenguencha|comprobante/);
  });

  it('el alias o el CBU dentro de una oración, aunque el modelo los escriba a su manera', () => {
    for (const t of [
      'Transferime a outlet.de.bebidas y mandame el comprobante.',
      'El CBU es 0720 7381 2000 0000 6555 18.',
      'Te paso el CVU: 0000003100012345678901',
      'alias = otro.alias.viejo',
    ]) expect(traeDatosParaTransferir(t, CFG)).toBe(true);
    const r = sinAliasSinPermiso('• 6 × Coca Cola 1,75 L — $28.200\n\nTotal: $28.200. Transferime a outlet.de.bebidas. ¿Lo retirás o querés envío?', CFG);
    expect(r.texto).toBe('• 6 × Coca Cola 1,75 L — $28.200\n\nTotal: $28.200. ¿Lo retirás o querés envío?\n\nEl alias te llega cuando tu pedido esté listo, con el total final.');
  });

  it('lo que no da el alias no se toca: el aviso de que llega con el pedido, totales, teléfonos, códigos', () => {
    for (const t of [
      'El alias te llega cuando tu pedido esté listo, con el total final.',
      'Perfecto, por transferencia: el alias te llega cuando el pedido esté listo. Total $55.200. ¿Lo confirmo?',
      'Tu pedido DOM-1284BEF14D1D quedó confirmado. Total: $118.200.',
      'Sí, pagás por transferencia y tiene descuento.',
    ]) expect(sinAliasSinPermiso(t, CFG)).toEqual({ texto: t, saco: false });
  });
});

// ---- el servicio, con una base falsa ----

function baseFalsa(config: Record<string, (op: string) => any> = {}) {
  const escrituras: { tabla: string; op: string; fila: any }[] = [];
  const db: any = {
    escrituras,
    rpc: jest.fn(async () => ({ data: null, error: null })),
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

const CLIENTE = { existe: true, clienteId: 'cli-1', nombre: 'Los Talas 15', ctaCte: false, saldoCtaCte: 0 };

function armar(config: Record<string, (op: string) => any> = {}, ident: any = CLIENTE) {
  const db = baseFalsa({ bot_mensajes: () => ({ data: [{ respuesta: LISTA_SIN_PRECIOS }, { respuesta: LISTA_CON_TOTAL }], error: null }), ...config });
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  s.lineas = { config: jest.fn(async () => CFG), etiqueta: jest.fn(async () => 'Línea local') };
  s.enviarPorWhatsapp = jest.fn(async () => ({ enviado: true, id: 'W1' }));
  s.identificarCliente = jest.fn(async () => ident);
  s.insertarAlerta = jest.fn(async () => undefined);
  const pedirAlias = (extra: any = {}) => s.derivarPago('local', CHAT, 'paga con transferencia', { tipo: 'quiere_pagar', delBot: [{ texto: LISTA_SIN_PRECIOS }], ...extra });
  return { s, db, pedirAlias };
}
const sinAlias = (r: any) => expect(JSON.stringify(r)).not.toMatch(/outlet\.de\.bebidas|0720738120000000655518/);

describe('derivar_pago (quiere_pagar): el alias no sale antes del total', () => {
  it('JAQUI: «Transferencia» a la lista sin precios no da el alias; el modelo sigue cotizando', async () => {
    const { pedirAlias } = armar();
    const r = await pedirAlias();
    sinAlias(r);
    expect(r).toMatchObject({ derivado: false, aliasAlListo: true, datosParaResumen: 'El alias te llega cuando tu pedido esté listo, con el total final.' });
    // sin texto fijo: si no, tapaba la cotización y la charla quedaba sin total
    expect(r.respuestaFija).toBeUndefined();
    expect(r.aviso).toMatch(/cotizar_pedido/);
    expect(r.aviso).toMatch(/No le pases alias ni CBU/);
  });

  it('la lista con total sin cerrar: tampoco, aunque la charla ya no esté viva', async () => {
    const { pedirAlias } = armar();
    const r = await pedirAlias({ delBot: [{ texto: LISTA_CON_TOTAL }] });
    sinAlias(r);
    expect(r.respuestaFija).toMatch(/^El alias te llega cuando tu pedido esté listo, con el total final\.\n¿Lo retirás en la sucursal Saint Thomas o querés envío\?/);
  });

  it('el pedido escrito en el mismo mensaje, antes de que la casa conteste: tampoco', async () => {
    const { pedirAlias } = armar();
    const r = await pedirAlias({ delBot: [{ texto: 'Buen día. ¿Qué necesitás?' }], compraEnElTurno: true });
    sinAlias(r);
    expect(r.aliasAlListo).toBe(true);
  });

  it('un pedido cargado a mano y todavía en preparación: el alias llega con su «listo»', async () => {
    const pedido = { id: 'ped-1', estado: 'en_preparacion', pagado_en: null, total: 55200, forma_pago: 'efectivo', qr_retiro: 'PICKUP-AAAA1111', origen: 'local', cliente_id: 'cli-1', creado_en: new Date().toISOString() };
    const { db, pedirAlias } = armar({ pedidos: () => ({ data: [pedido], error: null }) });
    const r = await pedirAlias({ delBot: [{ texto: 'Buen día. ¿Qué necesitás?' }] });
    sinAlias(r);
    expect(r.respuestaFija).toBe('El alias te llega cuando tu pedido PICKUP-AAAA1111 esté listo, con el total final.');
    expect(db.escrituras).toContainEqual({ tabla: 'pedidos', op: 'update', fila: { forma_pago: 'transferencia' } });
  });

  it('un pedido en cuenta corriente no frena el alias de su deuda ni cambia cómo paga', async () => {
    const pedido = { id: 'ped-2', estado: 'en_preparacion', pagado_en: null, total: 90000, forma_pago: 'cuenta_corriente', qr_retiro: 'DOM-BBBB2222', origen: 'local', cliente_id: 'cli-1', creado_en: new Date().toISOString() };
    const { db, pedirAlias } = armar({ pedidos: () => ({ data: [pedido], error: null }) }, { ...CLIENTE, ctaCte: true, saldoCtaCte: 300000 });
    const r = await pedirAlias({ delBot: [{ texto: 'Buen día. ¿Qué necesitás?' }] });
    expect(r.respuestaFija).toContain('Alias: outlet.de.bebidas');
    expect(db.escrituras.filter((e: any) => e.tabla === 'pedidos')).toHaveLength(0);
  });

  it('si no se puede saber si hay una compra abierta, ante la duda no se da', async () => {
    const { pedirAlias } = armar({ bot_mensajes: () => ({ data: null, error: { message: 'se cortó' } }) });
    sinAlias(await pedirAlias());
  });

  it('con el pedido listo y completo, sale con su total', async () => {
    const pedido = { id: 'ped-1', estado: 'listo', pagado_en: null, total: 55200, forma_pago: 'transferencia', qr_retiro: 'PICKUP-AAAA1111', origen: 'local', cliente_id: 'cli-1', creado_en: new Date().toISOString() };
    const { pedirAlias } = armar({ pedidos: () => ({ data: [pedido], error: null }) });
    const r = await pedirAlias();
    expect(r.respuestaFija).toMatch(/^Total a transferir: \$55\.200\.\nAlias: outlet\.de\.bebidas/);
  });

  it('sin NINGUNA compra en la charla (una deuda, un pago suelto), el alias sale como siempre', async () => {
    const { pedirAlias } = armar({}, { existe: false });
    const r = await pedirAlias({ delBot: [{ texto: 'Buen día. ¿Qué necesitás?' }] });
    expect(r.respuestaFija).toContain('Alias: outlet.de.bebidas');
    // y una lista de días atrás no es una compra de hoy
    const vieja = armar({ bot_mensajes: () => ({ data: [{ respuesta: 'Hola. ¿En qué te ayudo?' }], error: null }) }, { existe: false });
    expect((await vieja.pedirAlias()).respuestaFija).toContain('Alias: outlet.de.bebidas');
  });
});

describe('el enganche en el bot', () => {
  const fuente = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');

  it('el turno le dice a derivar_pago si el cliente escribió un pedido o se cotizó', () => {
    expect(fuente).toContain("compraEnElTurno: cantidadesPedidas(ctx.textoCliente ?? '').length > 0 || !!ctx.cotizacion,");
  });

  it('el alias suelto queda detrás de todas las compras', () => {
    const quierePagar = fuente.slice(fuente.indexOf("if (tipo === 'quiere_pagar') {"), fuente.indexOf("if (tipo === 'quiere_pagar' || tipo === 'reclamo_pago'"));
    const suelto = quierePagar.indexOf('respuestaFija: `${datos}. Cuando transfieras');
    expect(suelto).toBeGreaterThan(0);
    for (const antes of ['resumenPendiente ||', 'this.pedidoEnCursoDelCliente(telefono)', 'this.compraAbiertaEnLaCharla(', 'AVISO_COBRA_AL_FINAL']) {
      const i = quierePagar.indexOf(antes);
      expect(i).toBeGreaterThan(0);
      expect(i).toBeLessThan(suelto);
    }
  });

  it('el candado corre sobre toda respuesta al cliente, salvo cuando el alias lo dio el código o lo manda la caja', () => {
    expect(fuente).toContain('if (respuesta && !deLaCaja && !respuestaFija.aliasPermitido) {');
    expect(fuente).toContain('const sinAlias = sinAliasSinPermiso(respuesta, lineaCfg as any);');
    expect(fuente).toContain('if ((out as any)?.datosDePago && ctx.fija) ctx.fija.aliasPermitido = true;');
  });

  it('publicar.sh no publica sin este candado', () => {
    const publicar = readFileSync(join(__dirname, '../../../../infra/servidor/publicar.sh'), 'utf8');
    expect(publicar).toContain('npx jest src/bot/cobra-al-final.spec.ts');
  });
});
