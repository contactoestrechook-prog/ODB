import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import { MODELO_BOT } from '../comun/modelos';
import { cerroLaLista, conElPrecio, esListaSinPrecios, tieneTotal } from './precio-al-cerrar';

// EL PRECIO SALE SÍ O SÍ (Leandro, 2/12/2026: «Pero por qué no le pasó precio?», y al proponerle que
// el código lo asegure: «Sí»). El cliente de Jaqui contestó «Transferencia» a la lista sin precios con
// «¿Querés sumar algo y cómo lo pagás?» y no le llegó ningún total. Va con el candado del cobro al
// final (infra/servidor/publicar.sh): si falla, no se publica.

process.env.ANTHROPIC_API_KEY ??= 'test';

// lo que vio el cliente el 2/12/2026 a las 18:51
const LISTA_SIN_PRECIOS = 'Buenas tardes.\n• 6 × Coca Cola 1,75 L\n• 6 × Sprite 1,75 L\n\n¿Querés sumar algo y cómo lo pagás: efectivo, transferencia o tarjeta?';
const COT = {
  renglones: [
    { sku: 'CC', nombre: 'Coca Cola 1,75 L', cantidad: 6, precio: 4700, renglon: '6 × $4.700 c/u = $28.200', subtotal: 28200 },
    { sku: 'SP', nombre: 'Sprite 1,75 L', cantidad: 6, precio: 4500, renglon: '6 × $4.500 c/u = $27.000', subtotal: 27000 },
  ],
  total: 55200,
};
const ALIAS_AL_LISTO = 'El alias te llega cuando tu pedido esté listo, con el total final.';

describe('cuándo el cliente cerró la lista', () => {
  it('JAQUI: «Transferencia» a la lista sin precios con «¿cómo lo pagás?» la cierra', () => {
    expect(esListaSinPrecios(LISTA_SIN_PRECIOS)).toBe(true);
    expect(cerroLaLista('Transferencia', [LISTA_SIN_PRECIOS])).toBe(true);
    expect(cerroLaLista('en efectivo', [LISTA_SIN_PRECIOS])).toBe(true);
    expect(cerroLaLista('Pago con mercado pago', [LISTA_SIN_PRECIOS])).toBe(true);
  });

  it('«es todo» a la lista con «¿Está completo?» también la cierra, y lo que suma junto con cómo paga', () => {
    expect(cerroLaLista('Es todo', ['• 2 × Fernet Branca 750 cc\n• 1 × Coca Cola 2,25 L\n\n¿Está completo el pedido o querés sumar algo?'])).toBe(true);
    expect(cerroLaLista('1 manteca la serenísima\nTransferencia', [LISTA_SIN_PRECIOS])).toBe(true);
  });

  it('sumar sin decir cómo paga, preguntar otra cosa o no haber lista sin precios, no', () => {
    expect(cerroLaLista('sumale 2 fernet', [LISTA_SIN_PRECIOS])).toBe(false);
    expect(cerroLaLista('¿tenés sprite zero?', [LISTA_SIN_PRECIOS])).toBe(false);
    expect(cerroLaLista('Transferencia', ['El Fernet Branca 750 cc cuesta $21.900, o $19.710 en efectivo o transferencia.'])).toBe(false);
    expect(cerroLaLista('Transferencia', ['• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n\nTotal: $28.200\n\n¿Cómo lo pagás?'])).toBe(false);
    expect(cerroLaLista('Transferencia', ['• 2 × Fernet Branca 750 cc\n\n¿Lo retirás o querés envío?'])).toBe(false);
  });

  it('qué es un total: con plata; «el total final» sin plata, no', () => {
    expect(tieneTotal('*Total: $55.200*')).toBe(true);
    expect(tieneTotal('Total a transferir: $55.200.')).toBe(true);
    expect(tieneTotal('El total es $55.200')).toBe(true);
    expect(tieneTotal(ALIAS_AL_LISTO)).toBe(false);
    expect(tieneTotal('• Coca Cola 1,75 L — $28.200')).toBe(false);
  });
});

describe('la respuesta con el precio', () => {
  it('JAQUI: lista con precios, total, el aviso del alias y la pregunta del retiro; nada de lo ya contestado', () => {
    const r = conElPrecio('Perfecto, con transferencia. El alias te llega cuando tu pedido esté listo, con el total final. ¿Querés sumar algo y cómo lo pagás?', COT, { minimoEnvio: 70000, pagaConTransferencia: true });
    expect(r).toBe([
      '• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000',
      'Total: $55.200',
      'Perfecto, con transferencia.',
      ALIAS_AL_LISTO,
      '¿Lo retirás en la sucursal Saint Thomas o querés envío? El envío es para pedidos desde $70.000 y este suma $55.200. ¿A nombre de quién lo dejo?',
    ].join('\n\n'));
  });

  it('la pregunta que escribió el modelo queda; la lista sin precios que repitió, se va', () => {
    const r = conElPrecio('Te anoto:\n• 6 × Coca Cola 1,75 L\n• 6 × Sprite 1,75 L\n\n¿Lo retirás o te lo enviamos?', COT, { minimoEnvio: 50000 });
    expect(r).toBe('• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000\n\nTotal: $55.200\n\n¿Lo retirás o te lo enviamos?');
  });

  it('con el descuento por efectivo o transferencia, va en el total', () => {
    const r = conElPrecio('', { ...COT, renglones: COT.renglones.map((x) => ({ ...x, subtotalEfectivo: x.subtotal * 0.9 })), totalEfectivo: 49680 }, { minimoEnvio: 50000 });
    expect(r).toContain('Total: $55.200, o $49.680 en efectivo o transferencia');
    expect(r).not.toContain('alias');
  });

  it('con faltantes, un reemplazo por aceptar o un renglón con error, no se arma: el total sería parcial', () => {
    expect(conElPrecio('', { ...COT, hayFaltantes: true }, { minimoEnvio: 70000 })).toBeNull();
    expect(conElPrecio('', { ...COT, reemplazoSinConfirmar: true }, { minimoEnvio: 70000 })).toBeNull();
    expect(conElPrecio('', { ...COT, renglones: [...COT.renglones, { nombre: 'Fanta', error: 'sin stock' } as any] }, { minimoEnvio: 70000 })).toBeNull();
    expect(conElPrecio('', null, { minimoEnvio: 70000 })).toBeNull();
  });
});

// ---------- de punta a punta, en charla() ----------

function cumple(fila: any, filtros: any[]): boolean {
  return filtros.every(([k, col, val]) => {
    if (k === 'eq') return col in fila && String(fila[col]) === String(val);
    if (k === 'neq') return String(fila[col]) !== String(val);
    if (k === 'is') return (fila[col] ?? null) === val;
    return true;
  });
}

function baseFalsa(config: Record<string, Record<string, any>> = {}) {
  const db: any = {
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from(tabla: string) {
      let op = 'select';
      const filtros: any[] = [];
      const res = () => {
        const out = config[tabla]?.[op] ?? { data: null, error: null };
        return op === 'select' && Array.isArray(out.data) ? { ...out, data: out.data.filter((f: any) => cumple(f, filtros)) } : out;
      };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res();
          if (k === 'select') return () => b;
          if (['insert', 'update', 'upsert', 'delete'].includes(String(k))) return () => { op = String(k); return b; };
          return (...args: any[]) => { filtros.push([String(k), ...args]); return b; };
        },
      });
      return b;
    },
  };
  return db;
}

const TEL = '5491155501234';
const CFG = { derivar_pagos_a: '5491125213601', avisar_proveedores_a: null, bot_activo: true, alias_pago: 'outlet.de.bebidas', cbu_pago: '0720738120000000655518', titular_pago: 'Chinvenguencha SRL' };
const HIST = [
  { role: 'user', content: 'Hola, quiero 6 coca de 1,75 y 6 sprite de 1,75' },
  { role: 'assistant', content: LISTA_SIN_PRECIOS },
];
const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 11000, cache_creation_input_tokens: 300 };
const pensar = (firma: string) => ({ type: 'thinking', thinking: '', signature: firma });
const herramienta = (id: string, name: string, input: any) => ({ type: 'tool_use', id, name, input });
const conHerramientas = (...content: any[]) => ({ stop_reason: 'tool_use', content, usage });
const final = (firma: string, t: string) => ({ stop_reason: 'end_turn', content: [pensar(firma), { type: 'text', text: t }], usage });
const COTIZAR = herramienta('c1', 'cotizar_pedido', { items: [{ sku: 'CC', cantidad: 6 }, { sku: 'SP', cantidad: 6 }] });

function servicio(...principal: any[]) {
  const db = baseFalsa({
    bot_conversaciones: { select: { data: { mensajes: HIST, bot_activo: true, actualizado_en: new Date(Date.now() - 60_000).toISOString(), importes_verificados: [] }, error: null } },
    lineas_whatsapp: { select: { data: CFG, error: null } },
  });
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => ({ existe: false }));
  s.enviarPorWhatsapp = jest.fn(async () => ({ enviado: true, id: 'W-1' }));
  s.respondeRegistrar = jest.fn(async () => null);
  s.estadoAtencion = jest.fn(async () => ({ abierto: true, cierra: '21:00' }));
  s.cotizarPedido = jest.fn(async () => COT);
  s.consultarInterno = jest.fn(async () => ({ consultado: true, tema: 'el total de tu pedido' }));
  const llamadas: any[] = [];
  s.claude = { messages: { create: jest.fn(async (p: any) => {
    llamadas.push(JSON.parse(JSON.stringify(p)));
    if (p.model !== MODELO_BOT) return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"sin_responder":[]}' }], usage };
    return principal.shift() ?? final('fin', 'Listo.');
  }) } };
  const delBot = () => llamadas.filter((p) => p.model === MODELO_BOT);
  return { s, delBot };
}
const charla = (s: any, mensaje: string) => s.charla({ linea: 'pedidos', telefono: TEL, mensaje });
const SIN_ALIAS = /outlet\.de\.bebidas|0720738120000000655518|\balias\s*:|\bcbu\s*:/i;

describe('el precio sale sí o sí, en el bot entero', () => {
  it('JAQUI: contesta «Transferencia» y el modelo no cotizó: tiene una vuelta para cotizar y el total sale', async () => {
    const { s, delBot } = servicio(
      final('a', `Perfecto, con transferencia. ${ALIAS_AL_LISTO}`),
      conHerramientas(pensar('b'), COTIZAR),
      final('c', 'Perfecto, con transferencia.\n\n• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000\n\nTotal: $55.200\n\n¿Lo retirás en la sucursal Saint Thomas o querés envío? ¿A nombre de quién lo dejo?'),
    );
    const r = await charla(s, 'Transferencia');
    expect(r.respuesta).toMatch(/Total: \$55\.200/);
    expect(r.respuesta).toContain('• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200');
    expect(r.respuesta).not.toMatch(SIN_ALIAS);
    expect(s.cotizarPedido).toHaveBeenCalled();
    // la vuelta lleva la nota y solo deja cotizar
    expect(JSON.stringify(delBot()[1].messages)).toContain('el cliente ya cerró la lista');
    expect(s.consultarInterno).not.toHaveBeenCalled();
  });

  it('si en la vuelta cotiza pero vuelve a escribir sin total, la lista con precios y el total salen de la cotización', async () => {
    const { s } = servicio(
      final('a', 'Perfecto, con transferencia.'),
      conHerramientas(pensar('b'), COTIZAR),
      final('c', `Perfecto, con transferencia. ${ALIAS_AL_LISTO}`),
    );
    const r = await charla(s, 'Transferencia');
    expect(r.respuesta).toContain('• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000');
    expect(r.respuesta).toContain('Total: $55.200');
    expect(r.respuesta).toContain(ALIAS_AL_LISTO);
    expect(r.respuesta).toMatch(/¿Lo retirás en la sucursal Saint Thomas o querés envío\?/);
    expect(r.respuesta).not.toMatch(SIN_ALIAS);
    expect(s.consultarInterno).not.toHaveBeenCalled();
  });

  it('si ya cotizó en el turno y escribió sin total, sale de esa cotización: sin otra vuelta', async () => {
    const { s, delBot } = servicio(
      conHerramientas(pensar('a'), COTIZAR),
      final('b', 'Perfecto. ¿Lo retirás o querés envío?'),
    );
    const r = await charla(s, 'Efectivo');
    expect(r.respuesta).toContain('Total: $55.200');
    expect(r.respuesta).toContain('¿Lo retirás o querés envío?');
    expect(r.respuesta).not.toContain('alias');
    expect(delBot()).toHaveLength(2);
  });

  it('si ni así se puede cotizar, la caja recibe la consulta para pasarle el total', async () => {
    const { s } = servicio(
      final('a', 'Perfecto, con transferencia.'),
      final('b', 'Perfecto, con transferencia.'),
    );
    const r = await charla(s, 'Transferencia');
    expect(s.consultarInterno).toHaveBeenCalledWith('pedidos', TEL, 'administracion', expect.stringContaining('Pasale el total'), '', undefined, 'el total de tu pedido');
    expect(String(s.consultarInterno.mock.calls[0][3]).split('\n').slice(0, 2)).toEqual(['Pasale el total: el cliente cerró su pedido y el bot no pudo cotizarlo.', 'Contestó: «Transferencia»']);
    expect(String(s.consultarInterno.mock.calls[0][3])).toContain('• 6 × Coca Cola 1,75 L');
    expect(String(r.respuesta ?? '')).not.toMatch(SIN_ALIAS);
  });

  it('si el modelo ya dio el total, no se toca: una sola llamada', async () => {
    const TEXTO = '• Coca Cola 1,75 L — 6 × $4.700 c/u = $28.200\n• Sprite 1,75 L — 6 × $4.500 c/u = $27.000\n\nTotal: $55.200\n\n¿Lo retirás en la sucursal Saint Thomas o querés envío?';
    const { s, delBot } = servicio(conHerramientas(pensar('a'), COTIZAR), final('b', TEXTO));
    const r = await charla(s, 'Transferencia');
    expect(r.respuesta).toContain('Total: $55.200');
    expect(delBot()).toHaveLength(2);
    expect(s.consultarInterno).not.toHaveBeenCalled();
  });

  it('si suma algo sin decir cómo paga, sale la lista actualizada: todavía no es el cierre', async () => {
    const LISTA = '• 6 × Coca Cola 1,75 L\n• 6 × Sprite 1,75 L\n• 2 × Fernet Branca 750 cc\n\n¿Querés sumar algo y cómo lo pagás: efectivo, transferencia o tarjeta?';
    const { s, delBot } = servicio(final('a', LISTA));
    const r = await charla(s, 'sumale 2 fernet');
    expect(r.respuesta).toContain('• 2 × Fernet Branca 750 cc');
    expect(r.respuesta).not.toMatch(/Total/);
    expect(delBot()).toHaveLength(1);
    expect(s.cotizarPedido).not.toHaveBeenCalled();
  });

  it('el gancho está en charla(), después del último recorte y antes de las guardas', () => {
    const src = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');
    const i = src.indexOf('// EL PRECIO SALE SÍ O SÍ');
    expect(i).toBeGreaterThan(src.indexOf('// Última barrera: nada de cocina interna'));
    expect(i).toBeLessThan(src.indexOf('// C (ronda 11)'));
    expect(src).toContain('cerroLaLista(textoDelCliente,');
    expect(readFileSync(join(__dirname, '../../../../infra/servidor/publicar.sh'), 'utf8')).toContain('src/bot/precio-al-cerrar.spec.ts');
  });
});
