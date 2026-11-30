import { readFileSync } from 'fs';
import { join } from 'path';
import { BotService } from './bot.service';
import { totalConSuLista } from './candados';
import { cierraConElDato } from './cierre-con-dato';
import { mismasPalabras } from './prolijo';
import { cartelLista, cartelListaPrecios, cartelPedido, leerListaDePedido, leerResumenDePedido, nombreParaCartel, preciosDeLaRespuesta } from '../comun/cartel-pedido';
import {
  AVISO_PERSONAS, avisoDePersonas, conPersonas, descripcionConPersonas, nombreConPersonas,
  personasDichas, personasValidas, picanEnTexto, sinPican, textoPican,
} from '../comun/pican';

// PARA CUÁNTAS PERSONAS ES CADA PICADA (Leandro, 30/11/2026: «En cada picada hay que poner
// para cuántas personas son»). El caso real es de ese día, línea pedidos: Sandra pidió «alguna
// picada ya armada, como para 6 personas», la tarjeta no decía para cuántos era cada una,
// eligió la Combo Picada Box (para 3) y se la llevó.

process.env.ANTHROPIC_API_KEY ??= 'test';

const BOX = { sku: 'L3652', nombre: 'Combo Picada Box', pican: 3 };
const XL = { sku: 'L4418', nombre: 'Picada ODB XL', pican: 6 };
const XXL = { sku: 'L4429', nombre: 'Picada ODB XXL', pican: 8 };
const PICADAS = [BOX, XL, XXL]; // Solo quesos todavía no tiene el número: no está en la lista

const LISTA_DE_SANDRA = [
  'Tenemos estas picadas, que se arman a pedido:', '',
  '• Combo Picada Box — $44.500', '• Picada Solo quesos — $52.500', '• Picada ODB XL — $79.500', '• Picada ODB XXL — $115.000',
].join('\n');

describe('el dato', () => {
  it('la migración carga los números que dio Jaqueline, en su propio campo y sin inventar los que faltan', () => {
    const sql = readFileSync(join(__dirname, '../../../../db/migracion-picadas-personas.sql'), 'utf8');
    expect(sql).toMatch(/add column if not exists pican_personas smallint/);
    expect(sql).toContain("('L3652', 3), ('L4418', 6), ('L4429', 8)");
    const carga = sql.slice(sql.indexOf('update public.productos'));
    for (const sinDato of ['L10001', 'L10157', 'L12396']) expect(carga).not.toContain(sinDato);
  });

  it('sin número, o con uno que no puede ser, no se dice nada', () => {
    for (const n of [null, undefined, '', 0, -2, 2.5, 101, 'seis', NaN]) {
      expect(personasValidas(n)).toBeNull();
      expect(textoPican(n)).toBeNull();
      expect(nombreConPersonas('Picada Solo quesos', n)).toBe('Picada Solo quesos');
    }
  });

  it('se escribe «Pican 6 personas»; con más de una, «cada una»', () => {
    expect(textoPican(6)).toBe('Pican 6 personas');
    expect(textoPican('3')).toBe('Pican 3 personas');
    expect(textoPican(6, 2)).toBe('Pican 6 personas cada una');
    expect(textoPican(1)).toBe('Pica 1 persona');
  });

  it('en el nombre va una sola vez, y se puede leer y sacar', () => {
    const una = nombreConPersonas('Picada ODB XL', 6);
    expect(una).toBe('Picada ODB XL (pican 6 personas)');
    expect(nombreConPersonas(una, 6)).toBe(una);
    expect(picanEnTexto(una)).toBe(6);
    expect(sinPican(una)).toBe('Picada ODB XL');
    expect(nombreParaCartel('Combo Picada Box (pican 3 personas) (sin roquefort)')).toBe('Combo Picada Box (sin roquefort)');
  });

  it('en la ficha de la tienda va al final de la descripción, sin tocar las demás', () => {
    expect(descripcionConPersonas('Picada surtida, tamaño grande', 6)).toBe('Picada surtida, tamaño grande. Pican 6 personas.');
    expect(descripcionConPersonas('Combo con fiambres y quesos.', 3)).toBe('Combo con fiambres y quesos. Pican 3 personas.');
    expect(descripcionConPersonas(null, 3)).toBe('Pican 3 personas.');
    expect(descripcionConPersonas('Vino tinto', null)).toBe('Vino tinto');
    expect(descripcionConPersonas(null, null)).toBeNull();
  });
});

describe('lo que escribe el bot', () => {
  it('la lista que vio Sandra ahora dice para cuántas personas es cada una; Solo quesos queda igual', () => {
    expect(conPersonas(LISTA_DE_SANDRA, PICADAS).split('\n').slice(2)).toEqual([
      '• Combo Picada Box (pican 3 personas) — $44.500',
      '• Picada Solo quesos — $52.500',
      '• Picada ODB XL (pican 6 personas) — $79.500',
      '• Picada ODB XXL (pican 8 personas) — $115.000',
    ]);
  });

  it('aplicarla dos veces da lo mismo que una', () => {
    const una = conPersonas(LISTA_DE_SANDRA, PICADAS);
    expect(conPersonas(una, PICADAS)).toBe(una);
  });

  it('la XL no se confunde con la XXL, y «Picada XL» es la Picada ODB XL', () => {
    expect(conPersonas('La Picada XXL sale $115.000.', PICADAS)).toBe('La Picada XXL (pican 8 personas) sale $115.000.');
    expect(conPersonas('La picada XL sale $79.500.', PICADAS)).toBe('La picada XL (pican 6 personas) sale $79.500.');
    expect(conPersonas('• 2 × Picadas ODB XL', PICADAS)).toBe('• 2 × Picadas ODB XL (pican 6 personas)');
    expect(conPersonas('*Picada ODB XL* — $79.500', PICADAS)).toContain('(pican 6 personas)');
  });

  it('«Para 6 personas tenés la Box» no alcanza: ese 6 es lo que pidió el cliente, y la Box es para 3', () => {
    expect(conPersonas('Para 6 personas tenés el Combo Picada Box a $44.500.', PICADAS))
      .toBe('Para 6 personas tenés el Combo Picada Box (pican 3 personas) a $44.500.');
  });

  it('si ya lo dice bien no se repite, y si el modelo puso otro número manda la ficha', () => {
    for (const bien of ['La Picada ODB XL es para 6 personas.', 'La Picada ODB XL, que es para 6 personas, sale $79.500.', 'Con la Picada ODB XL pican 6.', '• Picada ODB XL (para 6 personas) — $79.500']) {
      expect(conPersonas(bien, PICADAS)).toBe(bien);
    }
    expect(conPersonas('• Combo Picada Box (pican 6 personas) — $44.500', PICADAS)).toBe('• Combo Picada Box (pican 3 personas) — $44.500');
  });

  it('si está en una lista va en el renglón, no en la oración de arriba', () => {
    expect(conPersonas('Te anoto la Picada ODB XL.\n• 1 × Picada ODB XL', PICADAS)).toBe('Te anoto la Picada ODB XL.\n• 1 × Picada ODB XL (pican 6 personas)');
  });

  it('lo que no es una picada no se toca', () => {
    for (const t of ['• Coca Cola 1.75l — $4.700', 'Caja box de regalo — $20.000', 'Hola, ¿qué necesitás?', '']) expect(conPersonas(t, PICADAS)).toBe(t);
  });

  it('la misma respuesta dos veces se sigue reconociendo, con las personas y sin ellas', () => {
    expect(mismasPalabras(conPersonas(LISTA_DE_SANDRA, PICADAS), LISTA_DE_SANDRA)).toBe(true);
  });

  it('la lista que arma el candado de los totales también lo dice', () => {
    const r = totalConSuLista('El total es $44.500.', { total: 44500, renglones: [{ nombre: 'Combo Picada Box', renglon: '1 × $44.500 c/u = $44.500', picanPersonas: 3 }] });
    expect(r).toContain('• Combo Picada Box (pican 3 personas) — 1 × $44.500 c/u = $44.500');
  });
});

describe('las tarjetas', () => {
  const alto = (png: Buffer) => png.readUInt32BE(20);
  const catalogo = [
    { sku: 'L3652', nombre: 'Combo Picada Box', precio: 44500, pican: 3 },
    { sku: 'L10001', nombre: 'Picada Solo quesos', precio: 52500, pican: null },
    { sku: 'L4418', nombre: 'Picada ODB XL', precio: 79500, pican: 6 },
    { sku: 'L4429', nombre: 'Picada ODB XXL', precio: 115000, pican: 8 },
  ];

  it('PRECIOS: sale con los 4 productos y cada picada con dato tiene su línea', async () => {
    const productos = preciosDeLaRespuesta(conPersonas(LISTA_DE_SANDRA, PICADAS), catalogo);
    expect(productos.map((p) => [p.nombre, p.pican])).toEqual(catalogo.map((p) => [p.nombre, p.pican]));
    const con = await cartelListaPrecios(productos, '30/11');
    const sin = await cartelListaPrecios(productos.map((p) => ({ ...p, pican: null })), '30/11');
    expect(alto(con) - alto(sin)).toBe(3 * 32); // 3 picadas con dato; Solo quesos no crece
  });

  it('PRECIOS: las personas y el precio en efectivo entran los dos', async () => {
    const base = { nombre: 'Picada ODB XL', precio: 79500 };
    const otra = { nombre: 'Queso', precio: 1000 };
    const a = alto(await cartelListaPrecios([{ ...base, precioEfectivo: 70000 }, otra], '30/11'));
    const b = alto(await cartelListaPrecios([{ ...base, precioEfectivo: 70000, pican: 6 }, otra], '30/11'));
    expect(b - a).toBe(36);
  });

  it('el resumen se sigue leyendo entero, con el nombre limpio y las personas aparte', async () => {
    const r = leerResumenDePedido('• Combo Picada Box (pican 3 personas) — 2 × $44.500 c/u = $89.000\nTotal: $89.000\nRetiro en la sucursal Saint Thomas. Retira Sandra.\n¿Lo confirmo?')!;
    expect(r.renglones).toEqual([{ nombre: 'Combo Picada Box', cantidad: 2, unitario: 44500, subtotal: 89000, pican: 3 }]);
    expect(r.total).toBe(89000);
    expect((await cartelPedido(r)).length).toBeGreaterThan(1000);
  });

  it('la lista sin precios también, y la cantidad sigue siendo la del pedido', async () => {
    const l = leerListaDePedido('• 2 × Picada ODB XL (pican 6 personas)\n• 6 × Coca Cola 1.75l\n• 250 g de jamón crudo')!;
    expect(l.renglones[0]).toEqual({ nombre: 'Picada ODB XL', cantidad: 2, pican: 6 });
    expect(l.renglones[1]).toEqual({ nombre: 'Coca Cola 1.75l', cantidad: 6 });
    expect((await cartelLista(l.renglones)).length).toBeGreaterThan(1000);
  });
});

describe('cuántos dijo el cliente que son', () => {
  it('lee el número, con letras, en rango y con «somos»', () => {
    expect(personasDichas(['Quería saber si tienen alguna picada ya armada . Como para 6 personas'])).toBe(6);
    expect(personasDichas(['¿Me puedo encargar una picada para seis personas?'])).toBe(6);
    expect(personasDichas(['picada para 14/15 personas'])).toBe(15);
    expect(personasDichas(['picadas para 2 o 3 personas'])).toBe(3);
    expect(personasDichas(['somos como 8'])).toBe(8);
  });

  it('vale lo último que dijo, y una cantidad de productos no es gente', () => {
    expect(personasDichas(['para 6 personas', 'al final somos 10', 'a nombre de Sandra'])).toBe(10);
    expect(personasDichas(['2 picadas XL', 'Castex 3601', 'a las 16 horas'])).toBeNull();
    expect(personasDichas([])).toBeNull();
  });

  it('avisa solo si lo que eligió no alcanza, y si falta el dato de una picada no dice nada', () => {
    const picada = (picanPersonas: number | null, cantidad = 1) => ({ cantidad, picanPersonas, seArmaAPedido: true });
    expect(avisoDePersonas([picada(3)], ['para 6 personas'])).toMatch(/dijo que son 6 .* piquen 3\. Avisale UNA sola vez/);
    expect(avisoDePersonas([picada(3, 2)], ['para 6 personas'])).toBeNull(); // dos Box alcanzan
    expect(avisoDePersonas([picada(6)], ['para 6 personas'])).toBeNull();
    expect(avisoDePersonas([picada(3)], ['a nombre de Sandra'])).toBeNull();
    expect(avisoDePersonas([picada(3), picada(null)], ['para 6 personas'])).toBeNull();
    expect(avisoDePersonas([{ cantidad: 1 }], ['para 6 personas'])).toBeNull(); // no es una picada
  });
});

// ---- el servicio ----

function baseFalsa(config: Record<string, () => any>) {
  const pedidas: string[] = [];
  const db: any = {
    pedidas,
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from(tabla: string) {
      pedidas.push(tabla);
      const res = () => config[tabla]?.() ?? { data: null, error: null };
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') return (ok: any, err: any) => Promise.resolve(res()).then(ok, err);
          if (k === 'maybeSingle' || k === 'single') return async () => res();
          return () => b;
        },
      });
      return b;
    },
  };
  return db;
}
const servicio = (db: any) => {
  const s: any = new BotService(db, {} as any, {} as any, {} as any, {} as any);
  s.identificarCliente = jest.fn(async () => ({ existe: false }));
  s.preciosDelCliente = jest.fn(async () => [{ producto_id: 'p-box', precio_final: 44500 }]);
  return s;
};
const FILA_BOX = {
  id: 'p-box', sku: 'L3652', nombre: 'Combo Picada Box', activo: true, es_alcohol: false, unidades_pack: 1, vendido_por_peso: false,
  unidades_vendidas: 3, se_arma_a_pedido: true, pican_personas: 3, categoria: { nombre: 'Picadas' }, stock: [{ cantidad: 0, sucursal_id: 'suc-st' }],
};

describe('el bot tiene el dato', () => {
  it('al buscar, la picada trae para cuántas personas es y cómo usarlo', async () => {
    const s = servicio(baseFalsa({
      categorias: () => ({ data: [], error: null }),
      sucursales: () => ({ data: { nombre: 'Suc Sant Thomas' }, error: null }),
      productos: () => ({ data: [FILA_BOX], error: null }),
    }));
    s.catalogo = { consultarStock: jest.fn(async () => ({ items: [{ sku: 'L3652', nombre: 'Combo Picada Box', total: 0, sucursales: [] }] })) };
    const r: any = await s.buscarProductos('picada', () => undefined, '111');
    expect(r.items[0]).toMatchObject({ sku: 'L3652', picanPersonas: 3 });
    expect(r.personas).toBe(AVISO_PERSONAS);
  });

  it('SANDRA: pidió para 6 y eligió la Box → la cotización le avisa al bot que no alcanza', async () => {
    const s = servicio(baseFalsa({
      sucursales: () => ({ data: { id: 'suc-st', nombre: 'Suc Sant Thomas' }, error: null }),
      productos: () => ({ data: FILA_BOX, error: null }),
    }));
    const dichos = ['Quería saber si tienen alguna picada ya armada . Como para 6 personas', 'Yo las necesito para las 16 horas . Un rato antes digamos .\nSería la picada box', 'Pago en efectivo\nNo , con eso estaría bien'];
    const r: any = await s.cotizarPedido([{ sku: 'L3652', cantidad: 1 }], '111', { textoCliente: dichos[2], dichos });
    expect(r.renglones[0]).toMatchObject({ picanPersonas: 3, seArmaAPedido: true });
    expect(r.avisoPersonas).toMatch(/son 6 .* piquen 3/);
    expect(r.total).toBe(44500); // avisa, pero no frena ni cambia el pedido
    expect(r.hayFaltantes).toBe(false);
    const dos: any = await s.cotizarPedido([{ sku: 'L3652', cantidad: 2 }], '111', { dichos });
    expect(dos.avisoPersonas).toBeUndefined();
  });

  it('agrega las personas sin volver a leer la base cada vez, y si no se nombra una picada ni la lee', async () => {
    const db = baseFalsa({ productos: () => ({ data: [{ sku: 'L4418', nombre: 'Picada ODB XL', pican_personas: 6 }], error: null }) });
    const s = servicio(db);
    expect(await s.conPersonasDeLasPicadas('• Coca Cola — $4.700')).toBe('• Coca Cola — $4.700');
    expect(db.pedidas).toEqual([]);
    expect(await s.conPersonasDeLasPicadas('• Picada ODB XL — $79.500')).toBe('• Picada ODB XL (pican 6 personas) — $79.500');
    await s.conPersonasDeLasPicadas('• Picada ODB XL — $79.500');
    expect(db.pedidas).toEqual(['productos']);
  });

  it('si la base falla, la respuesta sale igual', async () => {
    const s = servicio(baseFalsa({ productos: () => ({ data: null, error: { message: 'se cortó' } }) }));
    expect(await s.conPersonasDeLasPicadas('• Picada ODB XL — $79.500')).toBe('• Picada ODB XL — $79.500');
  });
});

describe('el pedido se sigue confirmando', () => {
  const preparar = async () => {
    const inserts: any[] = [];
    const b: any = { insert: (f: any) => { inserts.push(f); return b; }, select: () => b, single: async () => ({ data: { id: 'cot-1' }, error: null }) };
    const s: any = new BotService({ from: () => b, rpc: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any);
    s.identificarCliente = jest.fn(async () => ({ existe: false }));
    s.cotizarPedido = jest.fn(async () => ({
      renglones: [{ sku: 'L3652', nombre: 'Combo Picada Box', cantidad: 1, precioUnitario: 44500, subtotal: 44500, renglon: '1 × $44.500 c/u = $44.500', alcanzaElStock: true, picanPersonas: 3 }],
      total: 44500, hayFaltantes: false, sucursalId: 'suc-st',
    }));
    const out = await s.prepararPedido('111', 'pedidos', { tipo: 'pickup', nombre: 'Sandra', items: [{ sku: 'L3652', cantidad: 1, aclaracion: 'sin roquefort' }] });
    return { out, inserts };
  };

  // crear_pedido compara el resumen guardado con el que vio el cliente, letra por letra: si las
  // personas se agregaran después de guardarlo, el «sí» de Sandra no lo encontraría.
  it('TRAMPA 1: el resumen trae las personas, es el mismo que se guarda y nada lo vuelve a cambiar', async () => {
    const { out, inserts } = await preparar();
    expect(out.resumen).toMatch(/^• Combo Picada Box \(pican 3 personas\) \(sin roquefort\) — 1 × \$44\.500 c\/u = \$44\.500$/m);
    expect(inserts[0].resumen).toBe(out.resumen);
    expect(conPersonas(out.resumen, PICADAS)).toBe(out.resumen);
    expect(leerResumenDePedido(out.resumen)!.renglones[0]).toMatchObject({ nombre: 'Combo Picada Box (sin roquefort)', pican: 3 });
    const fuente = readFileSync(join(__dirname, 'bot.service.ts'), 'utf8');
    expect(fuente).toContain('if (respuesta && !respuestaFija.operacion) respuesta = await this.conPersonasDeLasPicadas(respuesta);');
    expect(fuente).toContain('const coincideResumen = !!q && !!ultimo && q.resumen === ultimo;');
  });

  // «¿A nombre de quién lo dejo?» → «Sandra» confirma si la lista que vio tiene los mismos
  // productos que la cotización: «pican» y «personas» no son parte del nombre.
  it('TRAMPA 2: dar el nombre confirma el pedido aunque la lista que vio diga las personas', () => {
    const cotizacion: any = { total: 44500, tipo: 'pickup', nombre: 'Sandra', renglones: [{ nombre: 'Combo Picada Box', renglon: '1 × $44.500 c/u = $44.500' }] };
    const vista = conPersonas('• Combo Picada Box — 1 × $44.500 c/u = $44.500\n\n*Total: $44.500*', PICADAS);
    expect(vista).toContain('(pican 3 personas)');
    const p = { textoCliente: 'Sandra', ultimoBot: '¿A nombre de quién lo dejo?', cotizacion };
    expect(cierraConElDato({ ...p, ultimosBot: [vista] })).toMatchObject({ ok: true });
    // y otro producto con el mismo precio sigue sin valer
    expect(cierraConElDato({ ...p, ultimosBot: [vista.replace('Combo Picada Box', 'Combo Quesos Box')] }).ok).toBe(false);
  });
});
