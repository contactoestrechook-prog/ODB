// La factura como tabla (8/10/2026). La cuenta vive en el panel
// (apps/admin/app/lib/tabla-factura.ts) porque se recalcula en vivo; se prueba
// acá porque la API es la que tiene los tests. Casos reales de Oxxon y Distri Sur.
import { aplicarCambiosIA, aplicarPapel, frenarReglasAbsurdas, cuentaDelPapel, entraDeRenglon, papelDeLectura, tablaParaIA, unidadesDelPapel, facturadoDe, faltanteDe, cantidadQueEntra, separarRenglon, vistaDelPapel, cambiarDatoDelPapel } from '../../../admin/app/lib/tabla-factura';

const lectura = (cantidad: number, precio: number, importe: number, extra: Record<string, unknown> = {}) => ({ cantidad, precio, importe, ...extra });

describe('papelDeLectura: el renglón como está impreso', () => {
  it('Oxxon 5/11, Pronto Manzana: el lector da 4 bultos y 4 sueltas aparte y «cantidad» 8 → 36 unidades, cierra', () => {
    const p = papelDeLectura(lectura(8, 1439.61, 46643.23, { bultos: 4, unidadesSueltas: 4, unidadesPorBulto: 8, bonificacionPct: 10, interpretado: { decision: 'bonificado', cantidad: 8, unidadesPorBulto: 8 } }));
    expect(p).toMatchObject({ bultos: 4, uxb: 8, sueltas: 4, desc: 10 });
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 36, cierra: true });
  });

  // 12/12/2026, Marina Mapaca 0001-00287345: el lector vio «1 bulto | 1 suelta» de los Doritos ×14 y puso
  // como precio el total del renglón. Se registraron 15 ($5.076,74 c/u, igual que el 19/11); la cuenta
  // del renglón los abría como una caja de 14 y perdía la suelta.
  it('bultos Y sueltas leídos juntos no se tiran aunque la cuenta no cierre (Doritos 200g ×14 de Marina Mapaca)', () => {
    const p = papelDeLectura(lectura(1, 76151.1, 76151.1, { bultos: 1, unidadesSueltas: 1, unidadesPorBulto: 14, interpretado: { decision: 'bulto_pendiente', cantidad: 1, unidadesPorBulto: 14 } }));
    expect(p).toMatchObject({ bultos: 1, uxb: 14, sueltas: 1 });
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 15, cierra: false });
  });

  it('si los bultos leídos no cierran, sigue mirando la cantidad como antes', () => {
    const p = papelDeLectura(lectura(5, 1439.61, 51825.82, { bultos: 2, unidadesPorBulto: 8, bonificacionPct: 10 }));
    expect(p).toMatchObject({ bultos: 5, uxb: 8, sueltas: 0 });
  });

  it('Galletitas del Sur 5/11, Jorgito «18 x 6U»: 1 bulto leído ×6, el importe da 18 → 1 bulto de 18, cierra solo', () => {
    const p = papelDeLectura(lectura(1, 2255.68, 39384.17, { unidadesPorBulto: 6, unidadesDelCatalogo: 6, bonificacionPct: 3, interpretado: { decision: 'bonificado', cantidad: 1, unidadesPorBulto: 6 } }));
    expect(p).toMatchObject({ bultos: 1, uxb: 18, sueltas: 0, desc: 3 });
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 18, cierra: true });
  });
  it('si el importe no da un entero de unidades (algo por kilo), no inventa bultos', () => {
    const p = papelDeLectura(lectura(1, 1000, 5530, { unidadesPorBulto: 6 }));
    expect(p).toMatchObject({ bultos: 1, uxb: 6 });
    expect(cuentaDelPapel(p).cierra).toBe(false);
  });

  it('Oxxon, Tiritas: 1 bulto de 12 a $3.598,93 con 10% = $38.868,42', () => {
    const p = papelDeLectura(lectura(1, 3598.93, 38868.42, { unidadesPorBulto: 12, bonificacionPct: 10 }));
    expect(p).toMatchObject({ bultos: 1, uxb: 12, sueltas: 0, precio: 3598.93, desc: 10, importe: 38868.42 });
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 12, cierra: true });
  });
  it('Oxxon, Durazno: 4 sueltas con 10%', () => {
    const p = papelDeLectura(lectura(4, 2183.46, 7860.47, { bonificacionPct: 10 }));
    expect(p).toMatchObject({ bultos: 0, uxb: null, sueltas: 4 });
    expect(cuentaDelPapel(p).cierra).toBe(true);
  });
  it('Oxxon, Vienissima: la interpretación ya corrigió 1 → 20; el papel dice 1 bulto de 20', () => {
    const p = papelDeLectura(lectura(1, 1814.31, 36286.14, { unidadesPorBulto: 20, interpretado: { decision: 'cantidad_corregida', cantidad: 20, cantidadOriginal: 1, bultoConsumido: 20 } }));
    expect(p).toMatchObject({ bultos: 1, uxb: 20, sueltas: 0 });
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 20, cierra: true });
  });
  it('Distri Sur, Azafrán: 12 blísters de 2 (la interpretación dedujo 24)', () => {
    const p = papelDeLectura(lectura(12, 2338.18, 56116.44, { interpretado: { decision: 'cantidad_corregida', cantidad: 24, cantidadOriginal: 12 } }));
    expect(p).toMatchObject({ bultos: 12, uxb: 2, sueltas: 0 });
    expect(cuentaDelPapel(p).cierra).toBe(true);
  });
  it('Distri Sur, Ferrero T12: 60 unidades sueltas (el ×12 es la caja del catálogo, no del papel)', () => {
    const p = papelDeLectura(lectura(60, 827.49, 49649.4, { unidadesDelCatalogo: 12, interpretado: { decision: 'unidades_a_envase', cantidad: 5, cantidadOriginal: 60 } }));
    expect(p).toMatchObject({ bultos: 0, sueltas: 60 });
    expect(cuentaDelPapel(p).cierra).toBe(true);
  });
  it('Distri Sur del 11/9, el 5% que el lector no leyó: el renglón queda en rojo con la diferencia', () => {
    const p = papelDeLectura(lectura(18, 2345.25, 40103.82));
    const c = cuentaDelPapel(p);
    expect(c.cierra).toBe(false);
    expect(c.dif).toBeCloseTo(2110.68, 2);
    expect(cuentaDelPapel({ ...p, desc: 5 }).cierra).toBe(true);
  });
  it('un regalo (importe 0 con 100%) cierra', () => {
    expect(cuentaDelPapel(papelDeLectura(lectura(1, 864000, 0, { bonificacionPct: 100 }))).cierra).toBe(true);
  });
});

describe('aplicarPapel: lo que entra al stock', () => {
  const fila = { descripcion: 'SD-TIRITAS DE POLLO X (300 GRS)', cantidad: 1, precio: 3598.93, importe: 38868.42, bonificacionPct: 10, unidadesPorBulto: 12, sku: 'L12590' };
  it('en unidades: 12 Tiritas, el importe del papel, el bulto decidido', () => {
    const p = papelDeLectura(fila);
    const r = aplicarPapel(fila, p, { como: 'unidades' });
    expect(r).toMatchObject({ cantidad: 12, precio: 3598.93, importe: 38868.42, bonificacionPct: 10, unidadesPorBulto: null, bultoAplicado: 12, envaseAplicado: null, sku: 'L12590' });
    expect(r.importe / r.cantidad).toBeCloseTo(3239.04, 1);
  });
  it('en cajas (el producto del catálogo es la caja de 12): 1 caja al precio de la caja', () => {
    const r = aplicarPapel(fila, papelDeLectura(fila), { como: 'cajas', de: 12 });
    expect(r).toMatchObject({ cantidad: 1, envaseAplicado: 12, bultoAplicado: null });
    expect(r.precio).toBeCloseTo(43187.16, 2);
  });
  it('Ana corrige la cantidad en la tabla: 2 bultos en vez de 1 → 24 unidades', () => {
    const p = { ...papelDeLectura(fila), bultos: 2, importe: 77736.84 };
    expect(aplicarPapel(fila, p, { como: 'unidades' }).cantidad).toBe(24);
  });
  it('cómo entra un renglón recién cargado', () => {
    expect(entraDeRenglon({ envaseAplicado: 12 }, papelDeLectura(fila))).toEqual({ como: 'cajas', de: 12 });
    expect(entraDeRenglon({ unidadesPorBulto: 12 }, papelDeLectura(fila))).toBeNull();
    expect(entraDeRenglon({}, papelDeLectura(fila))).toEqual({ como: 'unidades' });
  });
  it('unidades del papel', () => {
    expect(unidadesDelPapel({ bultos: 2, uxb: 12, sueltas: 3, precio: 1, desc: null, iva: null, importe: null })).toBe(27);
  });
});

describe('aplicarCambiosIA: lo que corrige el chat', () => {
  const esDesc = (f: any) => !!f.esDescuento;
  const items = [
    { descripcion: 'Tom.Triturado BOTELLA X950Grs Inca', cantidad: 18, precio: 2345.25, importe: 40103.82 },
    { descripcion: 'Bocadito Ferrero Rocher T12', cantidad: 12, precio: 827.49, importe: 9929.93 },
    { descripcion: 'Descuento', esDescuento: true, cantidad: 1, precio: 0, importe: -9929.93 },
  ];
  it('«aplicale 5 % al renglón 1» y el importe leído no lo tenía: descuento + ajustarImporte → cierra con la cuenta de la persona', () => {
    const fila: any = { cantidad: 10, precio: 1000, importe: 10000, sku: 'A' };
    const r = aplicarCambiosIA([fila], [
      { renglon: 1, campo: 'descuentoPct', valor: 5, motivo: 'lo dijo la persona' },
      { renglon: 1, campo: 'ajustarImporte', valor: true, motivo: 'manda su cuenta' },
    ], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0].papel).toMatchObject({ desc: 5, importe: 9500 });
    expect(cuentaDelPapel(r.items[0].papel).cierra).toBe(true);
    // queda anotado como un cambio de importe: se deshace como cualquier otro
    expect(r.registros.map((g) => g.campo)).toEqual(['desc', 'importe']);
  });
  it('«el precio es por bulto» (2 bultos de 12 a $12.000): sueltas 2 y entra abriendo la caja → 24 a $1.000', () => {
    const fila = { cantidad: 24, precio: 12000, importe: 24000, sku: 'A', papel: { bultos: 2, uxb: 12, sueltas: 0, precio: 12000, desc: null, iva: 21, importe: 24000 } };
    const r = aplicarCambiosIA([fila], [
      { renglon: 1, campo: 'bultos', valor: 0 }, { renglon: 1, campo: 'sueltas', valor: 2 }, { renglon: 1, campo: 'entraComo', valor: 'abiertas' },
    ], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(cuentaDelPapel(r.items[0].papel).cierra).toBe(true);
    expect(r.items[0]).toMatchObject({ cantidad: 24, precio: 1000 });
  });

  it('«del Pronto Manzana llegaron 3 bultos» (Oxxon, 4/11/2026) → recibidas 28 de 36, el papel no se toca', () => {
    const papel = { bultos: 4, uxb: 8, sueltas: 4, precio: 1439.61, desc: 10, iva: 21, importe: 46643.23 };
    const fila = [{ descripcion: 'BG- PRONTO MANZANA X (1000 CC)', cantidad: 36, precio: 1439.61, importe: 46643.23, bonificacionPct: 10, papel }];
    const r = aplicarCambiosIA(fila, [{ renglon: 1, campo: 'recibidas', valor: 28, motivo: 'la nota dice ingresaron 3 bultos' }], esDesc);
    expect(r.descartados).toEqual([]);
    expect(r.items[0]).toMatchObject({ recibidoAMano: 28, cantidad: 36, importe: 46643.23, papel });
    // más de lo facturado no puede llegar; todas = sin marca
    expect(aplicarCambiosIA(fila, [{ renglon: 1, campo: 'recibidas', valor: 40 }], esDesc).descartados).toHaveLength(1);
    expect(aplicarCambiosIA(fila, [{ renglon: 1, campo: 'recibidas', valor: 36 }], esDesc).items[0]).toMatchObject({ recibidoAMano: null });
  });
  it('«el jamón va por peso, 39 kg» (Oxxon, 4/11/2026) → entra en kilos y el costo es por kilo', () => {
    const jamon = [{ descripcion: 'BCT- JAMON NAT BOCATTI X (6,6 KG)', cantidad: 6, precio: 17614.03, importe: 619520.7, kg: 39, bonificacionPct: 10 }];
    const r = aplicarCambiosIA(jamon, [{ renglon: 1, campo: 'kilos', valor: 39, motivo: 'la persona dice que va por peso' }], esDesc);
    expect(r.descartados).toEqual([]);
    expect(r.items[0]).toMatchObject({ cantidad: 39, porPeso: true, importe: 619520.7 });
    expect((r.items[0] as any).precio).toBeCloseTo(15885.15, 1);
    expect(aplicarCambiosIA(jamon, [{ renglon: 1, campo: 'kilos', valor: 0 }], esDesc).descartados).toHaveLength(1);
  });
  it('«el tomate tiene 5%» → el renglón 1 cierra', () => {
    const r = aplicarCambiosIA(items, [{ renglon: 1, campo: 'descuentoPct', valor: 5, motivo: 'la columna %Des. dice 5,0' }], esDesc);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'desc', antes: null, despues: 5, motivo: 'la columna %Des. dice 5,0' }]);
    expect(r.items[0].bonificacionPct).toBe(5);
    expect(cuentaDelPapel(r.items[0].papel).cierra).toBe(true);
  });
  it('«no apliques ese descuento» → noAplicar en el renglón de descuento', () => {
    const r = aplicarCambiosIA(items, [{ renglon: 3, campo: 'noAplicar', valor: true }], esDesc);
    expect(r.items[2].noAplicar).toBe(true);
  });
  it('descarta lo que no entiende sin romper nada', () => {
    const r = aplicarCambiosIA(items, [
      { renglon: 9, campo: 'precio', valor: 10 },
      { renglon: 1, campo: 'color', valor: 'rojo' },
      { renglon: 1, campo: 'precio', valor: 'mucho' },
      { renglon: 3, campo: 'precio', valor: 1 },
    ], esDesc);
    expect(r.descartados).toHaveLength(4);
    expect(r.items).toEqual(items);
  });
  it('la tabla que lee la IA lleva lo del papel y si cierra', () => {
    const t = tablaParaIA(items, esDesc, (k) => (k === 2 ? 'renglón 2' : null));
    expect(t[0]).toMatchObject({ renglon: 1, sueltas: 18, precio: 2345.25, importe: 40103.82, cierra: false });
    expect(t[2]).toMatchObject({ renglon: 3, descuento: true, aplicaA: 'renglón 2' });
  });
});

describe('el bulto pendiente no se resuelve solo', () => {
  // Tiritas recién leída: 1 bulto de 12, nadie eligió todavía cómo entra
  const fila: Record<string, any> = { descripcion: 'SD-TIRITAS DE POLLO X (300 GRS)', cantidad: 1, precio: 3598.93, importe: 38868.42, unidadesPorBulto: 12 };
  it('corregir el descuento deja el bulto por decidir', () => {
    const r = aplicarCambiosIA([fila], [{ renglon: 1, campo: 'descuentoPct', valor: 10 }], () => false);
    expect(r.items[0]).toMatchObject({ cantidad: 1, unidadesPorBulto: 12, bonificacionPct: 10 });
    expect(entraDeRenglon(r.items[0], r.items[0].papel)).toBeNull();
  });
  it('elegir «unidades» lo resuelve: 12 unidades', () => {
    const r = aplicarCambiosIA([fila], [{ renglon: 1, campo: 'entraComo', valor: 'unidades' }], () => false);
    expect(r.items[0]).toMatchObject({ cantidad: 12, unidadesPorBulto: null, bultoAplicado: 12 });
    expect(entraDeRenglon(r.items[0], r.items[0].papel)).toEqual({ como: 'unidades' });
  });
  it('elegir «cajas» entra 1 caja de 12 y queda así', () => {
    const r = aplicarCambiosIA([fila], [{ renglon: 1, campo: 'entraComo', valor: 'cajas' }], () => false);
    expect(r.items[0]).toMatchObject({ cantidad: 1, envaseAplicado: 12 });
    expect(entraDeRenglon(r.items[0], r.items[0].papel)).toEqual({ como: 'cajas', de: 12 });
  });
});

describe('cómo está entrando hoy: Oxxon 0006-00295763 (7/10/2026)', () => {
  it('Fuet: el papel dice 3 bultos de 10 y el renglón entra 3 → son 3 cajas de 10', () => {
    const raw = { cantidad: 3, precio: 3950.89, importe: 106674.17, bonificacionPct: 10, unidadesPorBulto: 10, interpretado: { decision: 'bonificado', cantidad: 3 } };
    const p = papelDeLectura(raw);
    expect(p).toMatchObject({ bultos: 3, uxb: 10, sueltas: 0 });
    expect(cuentaDelPapel(p).cierra).toBe(true);
    expect(entraDeRenglon({ cantidad: 3 }, p)).toEqual({ como: 'cajas', de: 10 });
    // Ana elige unidades: 30 Fuet a $3.950,89 menos 10%
    const r = aplicarPapel({ cantidad: 3, precio: 3950.89, importe: 106674.17 }, p, { como: 'unidades' });
    expect(r).toMatchObject({ cantidad: 30, precio: 3950.89, bultoAplicado: 10, envaseAplicado: null });
    expect(entraDeRenglon(r, p)).toEqual({ como: 'unidades' });
  });
  it('Mantecol: 1 bulto de 12 entrando como 1 → 1 caja de 12', () => {
    const p = papelDeLectura({ cantidad: 1, precio: 1957.87, importe: 21144.95, bonificacionPct: 10, unidadesPorBulto: 12 });
    expect(entraDeRenglon({ cantidad: 1 }, p)).toEqual({ como: 'cajas', de: 12 });
  });
  it('Jugo de pomelo: la interpretación ya lo pasó a 12 → unidades', () => {
    const p = papelDeLectura({ cantidad: 1, precio: 3519.76, importe: 42237.17, unidadesPorBulto: 12, interpretado: { decision: 'cantidad_corregida', cantidad: 12, cantidadOriginal: 1 } });
    expect(entraDeRenglon({ cantidad: 12 }, p)).toEqual({ como: 'unidades' });
  });
  it('Paty Light caja ×4: 6 cajas a $5.927,19; abrirlas da 24 hamburguesas a $1.481,80', () => {
    const fila = { cantidad: 6, precio: 5927.19, importe: 35563.15, unidadesPorBulto: 4 };
    const p = papelDeLectura(fila);
    expect(p).toMatchObject({ bultos: 0, uxb: 4, sueltas: 6 });
    expect(cuentaDelPapel(p).cierra).toBe(true);
    expect(entraDeRenglon(fila, p)).toBeNull(); // bulto pendiente
    const abiertas = aplicarPapel(fila, p, { como: 'abiertas', de: 4 });
    expect(abiertas).toMatchObject({ cantidad: 24, precio: 1481.8, bultoAplicado: 4, unidadesPorBulto: null, importe: 35563.15 });
    expect(entraDeRenglon(abiertas, p)).toEqual({ como: 'abiertas', de: 4 });
    const tal = aplicarPapel(fila, p, { como: 'unidades' });
    expect(tal).toMatchObject({ cantidad: 6, precio: 5927.19, unidadesPorBulto: null });
    expect(entraDeRenglon(tal, p)).toEqual({ como: 'unidades' });
  });
  it('la IA puede pedir «abrir» la caja', () => {
    const r = aplicarCambiosIA([{ cantidad: 6, precio: 5927.19, importe: 35563.15, unidadesPorBulto: 4 }], [{ renglon: 1, campo: 'entraComo', valor: 'abrir' }], () => false);
    expect(r.items[0]).toMatchObject({ cantidad: 24 });
    expect(r.registros[0]).toMatchObject({ antes: null, despues: 'abiertas' });
  });
});

describe('se vende en paquetes (Ana, 10/10/2026: las Rodesias vienen por 36 y se venden de a 3)', () => {
  it('2 cajas × 36 a $929,44 por unidad → entran 24 paquetes de 3 a $2.788,32 cada uno; la cuenta del papel no cambia', () => {
    const fila: any = { descripcion: 'RODESIA X36', cantidad: 2, precio: 33459.84, importe: 66919.68 };
    const papel = { bultos: 2, uxb: 36, sueltas: null, precio: 929.44, desc: null, iva: 21, importe: 66919.68 };
    const conPapel = { ...fila, papel };
    const r = aplicarCambiosIA([conPapel], [{ renglon: 1, campo: 'unidadesPorVenta', valor: 3, motivo: 'se venden de a 3' }], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0].cantidad).toBe(24);
    expect(r.items[0].precio).toBeCloseTo(2788.32, 2);
    expect(cuentaDelPapel(r.items[0].papel).cuenta).toBeCloseTo(66919.68, 1);
    // si después se corrige otra cosa del renglón, sigue entrando en paquetes de 3
    expect(entraDeRenglon(r.items[0], r.items[0].papel)).toEqual({ como: 'cajas', de: 3 });
  });
  it('un valor que no sirve (1, 0, texto) se descarta', () => {
    const fila: any = { descripcion: 'RODESIA X36', cantidad: 2, precio: 1, importe: 72, papel: { bultos: 2, uxb: 36, sueltas: null, precio: 1, desc: null, iva: 21, importe: 72 } };
    for (const v of [1, 0, 'tres']) expect(aplicarCambiosIA([fila], [{ renglon: 1, campo: 'unidadesPorVenta', valor: v as any, motivo: '' }], () => false).descartados).toHaveLength(1);
  });
});

// Rueda Que Rueda 0007-00136173 (22/10/2026): el lector marcó «bonif. 18%» en
// renglones cuyo precio ya venía bonificado (12 × $4.004,07 = $48.048,84 justo),
// y Melba y Milka Avellana no ingresaron. Se veía «no cierra» y el Oreo a $5.587.
describe('Rueda Que Rueda: bonificación ya incluida y lo que no ingresó', () => {
  it('la bonificación que ya está en el precio no se descuenta otra vez: el renglón cierra', () => {
    const p = papelDeLectura(lectura(12, 4004.07, 48048.84, { bonificacionPct: 18, unidadesPorBulto: 12 }));
    expect(p.desc).toBeNull();
    expect(p.descIncluido).toBe(18);
    expect(cuentaDelPapel(p)).toMatchObject({ unidades: 12, cierra: true });
  });
  it('si el importe sí trae el descuento, se aplica como siempre (Oxxon 10%)', () => {
    const p = papelDeLectura(lectura(1, 3598.93, 38868.42, { unidadesPorBulto: 12, bonificacionPct: 10 }));
    expect(p.desc).toBe(10);
    expect(p.descIncluido).toBeUndefined();
  });
  it('si no cierra de ninguna de las dos formas, el descuento queda y el renglón sigue en rojo', () => {
    const p = papelDeLectura(lectura(12, 4004.07, 40000, { bonificacionPct: 18 }));
    expect(p.desc).toBe(18);
    expect(cuentaDelPapel(p).cierra).toBe(false);
  });
  it('«Melba no ingresó» → ingresa = false: sale del stock sin tocar el papel', () => {
    const fila: any = { descripcion: 'MELBA TRIPACK X 360GR', sku: 'L100', incluir: true, cantidad: 15, precio: 2479.87, importe: 37198.05 };
    const r = aplicarCambiosIA([fila], [{ renglon: 1, campo: 'ingresa', valor: false, motivo: 'no llegó' }], () => false);
    expect(r.items[0].incluir).toBe(false);
    expect(r.items[0].cantidad).toBe(15);
    expect(r.items[0].importe).toBe(37198.05);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'ingresa', antes: true, despues: false, motivo: 'no llegó' }]);
  });
  it('no se puede hacer ingresar un renglón sin producto elegido', () => {
    const fila: any = { descripcion: 'ALGO SIN MATCH', sku: null, incluir: false, cantidad: 1, precio: 10, importe: 10 };
    expect(aplicarCambiosIA([fila], [{ renglon: 1, campo: 'ingresa', valor: true }], () => false).descartados).toHaveLength(1);
  });
  it('el chat recibe el costo final, si ingresa y la bonificación incluida', () => {
    const fila: any = { descripcion: 'OREO', incluir: false, cantidad: 12, precio: 4004.07, importe: 48048.84, bonificacionPct: 18 };
    const [t] = tablaParaIA([fila], () => false, () => null, () => ({ costoFinalConIva: 5165.25, comoSeCalcula: '4004,07 + IVA 21% + percepciones 8%' })) as any[];
    expect(t).toMatchObject({ ingresa: false, bonificacionYaEnElPrecio: 18, costoFinalConIva: 5165.25, cierra: true });
  });
});

// 5/11/2026, Grupo Modo (lectura b1ba1749): la regla «la cantidad es en paquetes,
// 1 por bulto», dicha por una factura de cigarrillos, se aplicó sola a las barras.
describe('frenarReglasAbsurdas: una regla aplicada sola no rompe un renglón', () => {
  const esDesc = () => false;
  const lucky: any = { descripcion: 'LUCKY COOL BOX 20 XL', cantidad: 30, precio: 5622.69, importe: 168680.7, alicuotaIva: 21, unidadesPorBulto: 20, unidadesDelCatalogo: 20, interpretado: { cantidad: 30, bultoDescartado: 20, unidadesPorBulto: null } };
  const barra: any = { descripcion: 'BARRA PROTEICA PASTA MANI/ARANDANO X 10u', cantidad: 2, precio: 15625.03, importe: 31250.07, alicuotaIva: 21, unidadesPorBulto: 10, interpretado: { cantidad: 2, unidadesPorBulto: 10 } };
  const fila = (raw: any, costoCatalogo: number) => ({ ...raw, unidadesPorBulto: raw.interpretado.unidadesPorBulto, bultoDescartado: raw.interpretado.bultoDescartado ?? null, costoCatalogo, papel: papelDeLectura(raw) });
  const regla = (renglon: number, cantidad: number) => [
    { renglon, campo: 'unidadesPorBulto', valor: 1, motivo: 'Regla del proveedor' },
    { renglon, campo: 'bultos', valor: cantidad, motivo: 'Regla del proveedor' },
    { renglon, campo: 'sueltas', valor: 0, motivo: 'Regla del proveedor' },
  ];

  it('las barras «X 10u» vuelven a como se leyeron y los cigarrillos quedan con la regla', () => {
    const antes = [fila(lucky, 5831.9), fila(barra, 1496.89)];
    const r = aplicarCambiosIA(antes, [...regla(1, 30), ...regla(2, 2)], esDesc);
    const f = frenarReglasAbsurdas(antes, r.items, r.registros);
    expect(f.frenados).toEqual([2]);
    expect(f.items[1]).toBe(antes[1]);
    expect(f.items[1].unidadesPorBulto).toBe(10);
    expect(f.registros.every((g) => g.renglon === 1)).toBe(true);
    expect(f.items[0]).toBe(r.items[0]);
  });

  it('sin costo de catálogo no frena nada', () => {
    const antes = [fila(barra, 0)];
    const r = aplicarCambiosIA(antes, regla(1, 2), esDesc);
    expect(frenarReglasAbsurdas(antes, r.items, r.registros).frenados).toEqual([]);
  });

  it('un cambio que acerca el costo al catálogo pasa', () => {
    // estaba cargada como 2 barras a $15.625 y la regla dice que la caja trae 10
    const mal = { ...fila(barra, 1496.89), unidadesPorBulto: null };
    const bien = { ...mal, cantidad: 20, precio: 1562.5 };
    const f = frenarReglasAbsurdas([mal], [bien], [{ renglon: 1, campo: 'uxb', antes: 1, despues: 10, motivo: '' }]);
    expect(f.frenados).toEqual([]);
    expect(f.items[0]).toBe(bien);
  });
});

// 9/11/2026, quesos fraccionados de La Serenísima: el chat dijo «les saqué el
// peso» y la pantalla contestó «el valor no es válido para ese dato».
describe('«kilos» vacío le saca el peso al renglón', () => {
  const esDesc = () => false;
  it('si pasó a peso en la pantalla, vuelve a como estaba', () => {
    const queso: any[] = [lectura(6, 0.1, 0.6, { descripcion: 'QUESO LS GOUDA FRACC 340GR' })];
    const enKilos = aplicarCambiosIA(queso, [{ renglon: 1, campo: 'kilos', valor: 2.04 }], esDesc).items;
    expect(enKilos[0].porPeso).toBe(true);
    const r = aplicarCambiosIA(enKilos, [{ renglon: 1, campo: 'kilos', valor: null, motivo: 'los fraccionados van por unidad' }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ porPeso: false, cantidad: 6, precio: 0.1, importe: 0.6, antesDePeso: null });
  });
  it('si lo leyó así el lector, las unidades salen del papel', () => {
    const queso: any[] = [lectura(2.04, 0.29, 0.6, { porPeso: true, papel: { bultos: 0, uxb: null, sueltas: 6, precio: 0.1, desc: null, iva: 21, importe: 0.6 } })];
    const r = aplicarCambiosIA(queso, [{ renglon: 1, campo: 'kilos', valor: 0 }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ porPeso: false, cantidad: 6, precio: 0.1 });
  });
});

// 9/11/2026, Ricardo Nini: la Playadito (3 bultos × 5) pintada con «-1» se leyó
// como devuelta entera. Volvió UN paquete: recibidas 14, entra lo que quedó.
describe('«recibidas» en un renglón marcado como devuelto entero', () => {
  it('deja de estar devuelto y entra lo recibido', () => {
    const yerba: any[] = [{ ...lectura(3, 3139.67, 47095.05), descripcion: 'PLAYADITO yerba c/palo 5x1', unidadesPorBulto: 5, sku: 'Y1', devueltoAMano: true, incluir: false }];
    const r = aplicarCambiosIA(yerba, [{ renglon: 1, campo: 'recibidas', valor: 14, motivo: 'volvió 1 paquete' }], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ recibidoAMano: 14, devueltoAMano: false, incluir: true });
  });
});

// 10/11/2026, la Rhodesia: la factura trae 1 caja × 36 a $27.883,11 y se vende de a 3.
// Agrupar de a 3 sin abrir la caja daba 0,333 paquetes a $83.649: entran 12 a $2.323,59.
describe('paquetes de N en un renglón que cuenta cajas', () => {
  it('abre la caja y agrupa: 12 paquetes de 3, la misma plata', () => {
    const rhodesia: any[] = [{ descripcion: 'RHODESIA CLASICA 36 X22G x1 un', cantidad: 1, precio: 27883.11, importe: 27883.11, papel: { bultos: 0, uxb: 36, sueltas: 1, precio: 27883.11, desc: null, iva: 21, importe: 27883.11 } }];
    const r = aplicarCambiosIA(rhodesia, [{ renglon: 1, campo: 'unidadesPorVenta', valor: 3, motivo: 'se vende de a 3' }], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ cantidad: 12, importe: 27883.11 });
    expect((r.items[0] as any).precio).toBeCloseTo(2323.59, 1);
    expect(cuentaDelPapel((r.items[0] as any).papel).cierra).toBe(true);
  });
  it('si el papel ya cuenta unidades, agrupa como siempre', () => {
    const fila: any[] = [{ descripcion: 'RODESIA x 36', cantidad: 72, precio: 774.53, importe: 55766.16, papel: { bultos: 2, uxb: 36, sueltas: 0, precio: 774.53, desc: null, iva: 21, importe: 55766.16 } }];
    expect(aplicarCambiosIA(fila, [{ renglon: 1, campo: 'unidadesPorVenta', valor: 3 }], () => false).items[0]).toMatchObject({ cantidad: 24 });
  });
});

// 18/11/2026, Conallison 0020-00127749. La carne se leyó «1 × $38.495 = $173.997,40»
// con 4,52 en la columna de kilos. Ana: «el precio es por kilo» → el chat la pasó a
// peso. Después: «en rack de ojo no entró 4,52 kilos, entraron 3,475» → la pantalla
// contestó tres veces «recibidas: el valor no es válido para ese dato» (comparaba
// los kilos contra la pieza del papel) mientras el chat decía «ahora sí». La
// factura se descartó sin cargar.
describe('llegó una parte de un renglón por peso: se cuenta en kilos', () => {
  const esDesc = () => false;
  const rack = () => {
    const leido: any = { ...lectura(1, 38495, 173997.4, { descripcion: 'RACK DE OJO PORCIONADO', kg: 4.52, sku: 'L13832', incluir: true }) };
    leido.papel = papelDeLectura(leido);
    return aplicarCambiosIA([leido], [{ renglon: 1, campo: 'kilos', valor: 4.52 }], esDesc).items;
  };
  it('pasada a peso por el chat queda en 4,52 kg a $38.495 el kilo, con su papel de 1 pieza', () => {
    expect(rack()[0]).toMatchObject({ porPeso: true, cantidad: 4.52, precio: 38495, importe: 173997.4 });
    expect(unidadesDelPapel(rack()[0].papel)).toBe(1);
    expect(facturadoDe(rack()[0])).toBe(4.52);
  });
  it('«entraron 3,475 kg» se aplica: entran 3,475, faltan 1,045 y la plata no se toca', () => {
    const r = aplicarCambiosIA(rack(), [{ renglon: 1, campo: 'recibidas', valor: 3.475, motivo: 'el resto vino en mal estado' }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'recibidas', antes: null, despues: 3.475, motivo: 'el resto vino en mal estado' }]);
    expect(r.items[0]).toMatchObject({ recibidoAMano: 3.475, cantidad: 4.52, precio: 38495, importe: 173997.4 });
    expect(faltanteDe(r.items[0])).toBe(1.045);
    expect(cantidadQueEntra(r.items[0])).toBe(3.475);
  });
  it('lo que ve el chat después dice cuánto se facturó, cuánto faltó y cuánto entra', () => {
    const r = aplicarCambiosIA(rack(), [{ renglon: 1, campo: 'recibidas', valor: 3.475 }], esDesc);
    expect(tablaParaIA(r.items, esDesc, () => null)[0]).toMatchObject({ recibidas: 3.475, facturado: 4.52, faltaron: 1.045, entraAlStockLoQueLlego: 3.475 });
  });
  it('más kilos que los facturados no se aplican, y dice por qué', () => {
    const r = aplicarCambiosIA(rack(), [{ renglon: 1, campo: 'recibidas', valor: 5 }], esDesc);
    expect(r.registros).toHaveLength(0);
    expect(r.descartados[0].porque).toBe('no pueden entrar más kg (5) que las facturadas (4,52)');
  });
  it('todos los kilos (o vacío) borra la marca', () => {
    const con = aplicarCambiosIA(rack(), [{ renglon: 1, campo: 'recibidas', valor: 3.475 }], esDesc).items;
    expect(aplicarCambiosIA(con, [{ renglon: 1, campo: 'recibidas', valor: 4.52 }], esDesc).items[0].recibidoAMano).toBeNull();
    expect(aplicarCambiosIA(con, [{ renglon: 1, campo: 'recibidas', valor: null }], esDesc).items[0].recibidoAMano).toBeNull();
  });
  it('un renglón que el lector ya leyó por peso (sin papel) también', () => {
    const queso: any[] = [lectura(3.06, 15416, 47172.96, { porPeso: true, papel: null, sku: 'Q1', incluir: true })];
    const r = aplicarCambiosIA(queso, [{ renglon: 1, campo: 'recibidas', valor: 2.5 }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(cantidadQueEntra(r.items[0])).toBe(2.5);
    expect(faltanteDe(r.items[0])).toBe(0.56);
  });
  it('en unidades sigue como siempre: Pronto Manzana de Oxxon, 36 facturadas y 28 que entraron', () => {
    const pronto: any = lectura(8, 1439.61, 46643.23, { bultos: 4, unidadesSueltas: 4, unidadesPorBulto: 8, bonificacionPct: 10, sku: 'P1', incluir: true });
    pronto.papel = papelDeLectura(pronto);
    const fila = aplicarPapel(pronto, pronto.papel, { como: 'unidades' });
    const r = aplicarCambiosIA([fila], [{ renglon: 1, campo: 'recibidas', valor: 28 }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(facturadoDe(r.items[0])).toBe(36);
    expect(faltanteDe(r.items[0])).toBe(8);
    expect(cantidadQueEntra(r.items[0])).toBe(28);
    expect(aplicarCambiosIA([fila], [{ renglon: 1, campo: 'recibidas', valor: 40 }], esDesc).descartados[0].porque).toBe('no pueden entrar más unidades (40) que las facturadas (36)');
  });
  it('«recibidas» = 0 no se guarda callado: va por «ingresa»', () => {
    const r = aplicarCambiosIA(rack(), [{ renglon: 1, campo: 'recibidas', valor: 0 }], esDesc);
    expect(r.registros).toHaveLength(0);
    expect(r.descartados[0].porque).toMatch(/no ingresa/);
  });
});

// 18/11/2026, Distribuidora City 12046: 54 renglones, 46 de Saphirus (uno por
// aroma, 2 unidades cada uno). Ana, el 10/11 y otra vez hoy: «los saphirus en un
// solo renglón agrupados por textil, difusor y aero». El chat los dejaba en cero,
// quedaban «no cierra» y el registro se trababa.
describe('juntar renglones', () => {
  const esDesc = (f: any) => !!f.esDescuento;
  const aroma = (descripcion: string, precio = 3525, extra: Record<string, unknown> = {}) => {
    const leido: any = lectura(2, precio, 2 * precio, { descripcion, sku: '7454', nombre: 'Aromatizante Saphirus Textil VARIOS', incluir: true, alicuotaIva: 21, ...extra });
    return { ...leido, papel: papelDeLectura(leido) };
  };
  const textiles = () => [aroma('SAPHIRUS TEXTIL COCO X 2'), aroma('SAPHIRUS TEXTIL UVA X 2'), aroma('SAPHIRUS TEXTIL BEBE X 2'), aroma('FOSFOROS X 10', 500, { sku: 'F1' })];
  const suma = (xs: any[]) => xs.reduce((s, x) => s + (Number(x.importe) || 0), 0);

  it('el destino suma unidades e importe, los juntados quedan en cero y la plata de la factura no cambia', () => {
    const antes = textiles();
    const r = aplicarCambiosIA(antes, [{ renglon: 2, campo: 'juntarEn', valor: 1, motivo: 'un renglón por tipo' }, { renglon: 3, campo: 'juntarEn', valor: 1 }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.registros.map((g) => [g.renglon, g.campo, g.despues])).toEqual([[2, 'juntarEn', 1], [3, 'juntarEn', 1]]);
    expect(r.items[0]).toMatchObject({ cantidad: 6, precio: 3525, importe: 21150, incluir: true });
    expect(cuentaDelPapel(r.items[0].papel)).toMatchObject({ unidades: 6, cierra: true });
    expect(r.items[0].junta.map((x: any) => x.renglon)).toEqual([2, 3]);
    expect(r.items[1]).toMatchObject({ juntadoEn: 1, cantidad: 0, importe: 0, incluir: false });
    expect(r.items[2]).toMatchObject({ juntadoEn: 1, cantidad: 0, importe: 0, incluir: false });
    expect(r.items[3]).toBe(antes[3]);
    expect(suma(r.items)).toBe(suma(antes));
  });
  it('con precios distintos el destino queda al promedio y la cuenta sigue dando el importe', () => {
    const r = aplicarCambiosIA([aroma('AERO A', 4850), aroma('AERO B', 4900)], [{ renglon: 2, campo: 'juntarEn', valor: 1 }], esDesc);
    expect(r.items[0]).toMatchObject({ cantidad: 4, precio: 4875, importe: 19500 });
    expect(cuentaDelPapel(r.items[0].papel).cierra).toBe(true);
  });
  it('separar uno lo deja como estaba y el destino lo descuenta; separar todos deja la tabla igual que antes', () => {
    const antes = textiles();
    const juntos = aplicarCambiosIA(antes, [{ renglon: 2, campo: 'juntarEn', valor: 1 }, { renglon: 3, campo: 'juntarEn', valor: 1 }], esDesc).items;
    const uno = separarRenglon(juntos, 2);
    expect(uno[2]).toMatchObject({ cantidad: 2, importe: 7050, incluir: true, juntadoEn: null });
    expect(uno[0]).toMatchObject({ cantidad: 4, importe: 14100 });
    expect(uno[0].junta.map((x: any) => x.renglon)).toEqual([2]);
    const ninguno = separarRenglon(uno, 1);
    for (const k of [0, 1, 2]) expect(ninguno[k]).toMatchObject({ cantidad: 2, precio: 3525, importe: 7050, incluir: true, papel: antes[k].papel });
    expect(ninguno[0].junta).toBeNull();
    expect(suma(ninguno)).toBe(suma(antes));
  });
  it('el chat también separa: «juntarEn» vacío', () => {
    const juntos = aplicarCambiosIA(textiles(), [{ renglon: 2, campo: 'juntarEn', valor: 1 }], esDesc).items;
    const r = aplicarCambiosIA(juntos, [{ renglon: 2, campo: 'juntarEn', valor: null }], esDesc);
    expect(r.registros).toEqual([{ renglon: 2, campo: 'juntarEn', antes: 1, despues: null, motivo: '' }]);
    expect(r.items[1]).toMatchObject({ cantidad: 2, importe: 7050, juntadoEn: null });
    expect(r.items[0]).toMatchObject({ cantidad: 2, importe: 7050 });
  });
  it('un renglón sin producto elegido toma el del destino; al revés no se puede', () => {
    const filas = [aroma('SAPHIRUS TEXTIL COCO X 2'), aroma('SAPHIRUS TEXTIL NUEVO X 2', 3525, { sku: '', nombre: null, incluir: false })];
    expect(aplicarCambiosIA(filas, [{ renglon: 2, campo: 'juntarEn', valor: 1 }], esDesc).items[0]).toMatchObject({ cantidad: 4, importe: 14100, incluir: true });
    expect(aplicarCambiosIA(filas, [{ renglon: 1, campo: 'juntarEn', valor: 2 }], esDesc).descartados[0].porque).toMatch(/no tiene producto elegido/);
  });
  it('no junta lo que no se puede sumar, y dice por qué', () => {
    const filas: any[] = [
      aroma('SAPHIRUS AERO A', 4850),
      aroma('SAPHIRUS AERO B', 4850, { incluir: false }),
      aroma('SAPHIRUS AERO C', 4850, { alicuotaIva: 10.5 }),
      { ...aroma('QUESO', 15000), porPeso: true },
      { ...aroma('YERBA X 10', 3000), unidadesPorBulto: 10 },
      { descripcion: 'DESCUENTO', esDescuento: true, cantidad: 1, precio: -100, importe: -100 },
    ];
    const r = aplicarCambiosIA(filas, [2, 3, 4, 5, 6, 1, 9].map((n) => ({ renglon: n, campo: 'juntarEn', valor: n === 1 ? 1 : 1 })), esDesc);
    expect(r.registros).toHaveLength(0);
    expect(r.items).toEqual(filas);
    expect(r.descartados.map((d) => d.porque)).toEqual([
      'uno entra al stock y el otro no: no se pueden sumar',
      'no tiene el mismo IVA que el renglón 1',
      'va por peso',
      'todavía no se decidió cómo entra su bulto',
      'es un renglón de descuento',
      'un renglón no se junta consigo mismo',
      'ese renglón no existe',
    ]);
  });
  it('un renglón juntado no se toca: el cambio va en el destino', () => {
    const juntos = aplicarCambiosIA(textiles(), [{ renglon: 2, campo: 'juntarEn', valor: 1 }], esDesc).items;
    const r = aplicarCambiosIA(juntos, [{ renglon: 2, campo: 'sueltas', valor: 5 }, { renglon: 3, campo: 'juntarEn', valor: 2 }], esDesc);
    expect(r.registros).toHaveLength(0);
    expect(r.descartados[0].porque).toMatch(/está junto con el 1/);
    expect(r.descartados[1].porque).toBe('el renglón 2 ya está junto con el renglón 1');
  });
  it('la IA ve los juntados como tales y el destino dice a cuáles junta', () => {
    const juntos = aplicarCambiosIA(textiles(), [{ renglon: 2, campo: 'juntarEn', valor: 1 }, { renglon: 3, campo: 'juntarEn', valor: 1 }], esDesc).items;
    const t = tablaParaIA(juntos, esDesc, () => null);
    expect(t[0]).toMatchObject({ renglon: 1, unidades: 6, importe: 21150, cierra: true, juntaLosRenglones: [2, 3] });
    expect(t[1]).toMatchObject({ renglon: 2, juntadoEnElRenglon: 1 });
    expect((t[1] as any).importe).toBeUndefined();
  });
  it('los 15 Textil de City: 30 unidades a $3.525 en un renglón, $105.750', () => {
    const quince = Array.from({ length: 15 }, (_, k) => aroma(`SAPHIRUS TEXTIL AROMA ${k + 1} X 2`));
    const r = aplicarCambiosIA(quince, quince.slice(1).map((_, k) => ({ renglon: k + 2, campo: 'juntarEn', valor: 1 })), esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ cantidad: 30, precio: 3525, importe: 105750 });
    expect(r.items.filter((x) => x.juntadoEn === 1)).toHaveLength(14);
    expect(suma(r.items)).toBe(105750);
  });
  it('si una regla aplicada sola deja el destino a un costo absurdo, vuelve el grupo entero', () => {
    const antes = [{ ...aroma('SAPHIRUS TEXTIL COCO X 2'), costoCatalogo: 4265 }, { ...aroma('CAJA MAYORISTA X 2', 90000), costoCatalogo: 4265 }];
    const r = aplicarCambiosIA(antes, [{ renglon: 2, campo: 'juntarEn', valor: 1 }], esDesc);
    const f = frenarReglasAbsurdas(antes, r.items, r.registros);
    expect(f.frenados).toEqual([1, 2]);
    expect(f.items).toEqual(antes);
    expect(f.registros).toHaveLength(0);
  });
});

// 18/11/2026, Leoncio Arizu 0175-00004531 (vinos). El papel: «LUIGI BOSCA DE SANGRE
// WHITE BLEND Caja 6x750», 5 cajas a $177.520,66 la caja, 61,5 % de bonificación,
// $341.727,27. La pantalla mostraba «Bultos 0 · Sueltas 5». Leandro: «toma los
// bultos como suelto, y no se lo puede explicar». Del 16 al 18/11 se lo escribieron
// al chat cuatro veces; el chat hacía entrar las botellas y la pantalla seguía igual.
describe('la unidad del renglón: bultos a precio de bulto', () => {
  const esDesc = () => false;
  // como llegó a la pantalla: 5 en «sueltas», ×6 por decidir
  const whiteBlend = (): any => ({
    descripcion: 'LUIGI BOSCA DE SANGRE WHITE BLEND Caja 6x750', cantidad: 5, precio: 177520.6612, importe: 341727.27, bonificacionPct: 61.5, unidadesPorBulto: 6, sku: 'L4742', incluir: true,
    papel: { bultos: 0, uxb: 6, sueltas: 5, precio: 177520.6612, desc: 61.5, iva: 21, importe: 341727.27 },
  });
  // el bonificado al 100 %: el lector lo dejó como 1 bulto de 6
  const regalo = (): any => ({
    descripcion: 'LUIGI BOSCA DE SANGRE MALBEC ED.LIMITADA Caja 6x750', cantidad: 1, precio: 355041.3223, importe: 0, bonificacionPct: 100, unidadesPorBulto: 6, sku: '', incluir: false,
    papel: { bultos: 1, uxb: 6, sueltas: 0, precio: 355041.3223, desc: 100, iva: 21, importe: 0 },
  });

  it('sin decidir todavía, se ve como se leyó', () => {
    expect(vistaDelPapel(whiteBlend())).toMatchObject({ bultos: 0, sueltas: 5, precioPor: 'unidad' });
  });
  it('«el precio es por bulto»: UN cambio, y la pantalla muestra 5 bultos de 6, entran 30 botellas y la plata no cambia', () => {
    const r = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto', motivo: 'son cajas' }], esDesc);
    expect(r.descartados).toHaveLength(0);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'precioPor', antes: 'unidad', despues: 'bulto', motivo: 'son cajas' }]);
    const f = r.items[0];
    expect(vistaDelPapel(f)).toMatchObject({ bultos: 5, uxb: 6, sueltas: 0, precio: 177520.6612, precioPor: 'bulto' });
    expect(f).toMatchObject({ cantidad: 30, importe: 341727.27, bonificacionPct: 61.5, unidadesPorBulto: null });
    expect(f.precio).toBeCloseTo(29586.78, 2);
    expect(cuentaDelPapel(f.papel).cierra).toBe(true);
  });
  it('lo que hacía el chat hasta ese día («entraComo» = abiertas) ahora también se ve como bultos', () => {
    const f = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'entraComo', valor: 'abiertas' }], esDesc).items[0];
    expect(f.cantidad).toBe(30);
    expect(vistaDelPapel(f)).toMatchObject({ bultos: 5, sueltas: 0, precioPor: 'bulto' });
  });
  it('el chat lo ve igual que la persona: bultos 5, precio por bulto, 30 unidades de adentro', () => {
    const f = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items;
    expect(tablaParaIA(f, esDesc, () => null)[0]).toMatchObject({ bultos: 5, unidadesPorBulto: 6, sueltas: 0, precio: 177520.6612, precioPor: 'bulto', unidades: 30, precioDeCadaUnidad: 29586.78, cierra: true });
    // y uno con precio por unidad dice «unidad»
    expect(tablaParaIA([whiteBlend()], esDesc, () => null)[0]).toMatchObject({ bultos: 0, sueltas: 5, precioPor: 'unidad' });
  });
  it('el bonificado que estaba como «1 bulto de 6» también pasa a precio por bulto: entran 6', () => {
    const f = aplicarCambiosIA([regalo()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items[0];
    expect(vistaDelPapel(f)).toMatchObject({ bultos: 1, sueltas: 0, precioPor: 'bulto' });
    expect(f.cantidad).toBe(6);
  });
  it('con precio por bulto, corregir «bultos» corrige los bultos (y se puede deshacer)', () => {
    const porBulto = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items;
    const r = aplicarCambiosIA(porBulto, [{ renglon: 1, campo: 'bultos', valor: 4 }], esDesc);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'bultos', antes: 5, despues: 4, motivo: '' }]);
    expect(vistaDelPapel(r.items[0])).toMatchObject({ bultos: 4, sueltas: 0, precioPor: 'bulto' });
    expect(r.items[0].cantidad).toBe(24);
    const vuelta = cambiarDatoDelPapel(r.items[0], 'bultos', 5) as any;
    expect(vuelta.cantidad).toBe(30);
    expect(vistaDelPapel(vuelta)).toMatchObject({ bultos: 5, precioPor: 'bulto' });
  });
  it('si el producto del catálogo es la caja, entran 5 cajas y la pantalla sigue diciendo 5 bultos', () => {
    const porBulto = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items;
    const f = aplicarCambiosIA(porBulto, [{ renglon: 1, campo: 'entraComo', valor: 'unidades' }], esDesc).items[0];
    expect(f).toMatchObject({ cantidad: 5, precio: 177520.6612 });
    expect(vistaDelPapel(f)).toMatchObject({ bultos: 5, sueltas: 0, precioPor: 'bulto' });
  });
  it('«el precio es de cada unidad»: quedan 5 bultos de 6 a ese precio cada botella (la cuenta deja de cerrar, y se ve)', () => {
    const porBulto = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items;
    const f = aplicarCambiosIA(porBulto, [{ renglon: 1, campo: 'precioPor', valor: 'unidad' }], esDesc).items[0];
    expect(vistaDelPapel(f)).toMatchObject({ bultos: 5, sueltas: 0, precioPor: 'unidad' });
    expect(f).toMatchObject({ cantidad: 30, precio: 177520.6612 });
    expect(cuentaDelPapel(f.papel).cierra).toBe(false);
  });
  it('bultos a precio de bulto más unidades sueltas: la misma plata dicha por unidad', () => {
    const porBulto = aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).items;
    const f = cambiarDatoDelPapel(porBulto[0], 'sueltas', 2) as any;
    expect(f.papel).toMatchObject({ bultos: 5, uxb: 6, sueltas: 2 });
    expect(f.papel.precio).toBeCloseTo(29586.7769, 3);
    expect(f.cantidad).toBe(32);
    expect(vistaDelPapel(f).precioPor).toBe('unidad');
  });
  it('dice por qué cuando no se puede', () => {
    const sinBulto: any = { descripcion: 'VINO SUELTO', cantidad: 5, precio: 1000, importe: 5000, papel: { bultos: 0, uxb: null, sueltas: 5, precio: 1000, desc: null, iva: 21, importe: 5000 } };
    expect(aplicarCambiosIA([sinBulto], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).descartados[0].porque).toMatch(/no dice cuántas unidades trae el bulto/);
    const mezclado: any = { ...whiteBlend(), unidadesPorBulto: null, cantidad: 32, papel: { ...whiteBlend().papel, bultos: 5, sueltas: 2 } };
    expect(aplicarCambiosIA([mezclado], [{ renglon: 1, campo: 'precioPor', valor: 'bulto' }], esDesc).descartados[0].porque).toMatch(/bultos y además unidades sueltas/);
    expect(aplicarCambiosIA([whiteBlend()], [{ renglon: 1, campo: 'precioPor', valor: 'caja' }], esDesc).descartados[0].porque).toMatch(/«unidad» o por «bulto»/);
  });
  it('lo que ya andaba no cambia: bultos a precio de unidad y unidades sueltas se ven como siempre', () => {
    const pronto: any = lectura(8, 1439.61, 46643.23, { bultos: 4, unidadesSueltas: 4, unidadesPorBulto: 8, bonificacionPct: 10 });
    pronto.papel = papelDeLectura(pronto);
    expect(vistaDelPapel(pronto)).toMatchObject({ bultos: 4, uxb: 8, sueltas: 4, precioPor: 'unidad' });
    const durazno: any = lectura(4, 2183.46, 7860.47, { bonificacionPct: 10 });
    durazno.papel = papelDeLectura(durazno);
    expect(vistaDelPapel(durazno)).toMatchObject({ bultos: 0, sueltas: 4, precioPor: 'unidad' });
    // y cambiar un dato en ellos da lo mismo que antes
    const r = aplicarCambiosIA([{ ...pronto, cantidad: 36 }], [{ renglon: 1, campo: 'sueltas', valor: 0 }], esDesc);
    expect(r.registros).toEqual([{ renglon: 1, campo: 'sueltas', antes: 4, despues: 0, motivo: '' }]);
    expect(r.items[0].papel).toMatchObject({ bultos: 4, uxb: 8, sueltas: 0 });
  });
});

// 18/11/2026 13:46, Oxxon 0006-00301307, renglón 9: «QF- PATY CLASICO X (4 UNID)»,
// 1 bulto de 24 a $5.507,47 cada uno, 10 % → $118.961,42. Le escribieron «paty clasico
// un bulto de 24 unidades», el chat mandó «entraComo» = abiertas y quedaron 576. Lo
// corrigieron a mano a 24. Lo encontró el examen al comparar esa charla con lo registrado.
describe('«abrir» un renglón que ya cuenta las unidades de adentro no multiplica dos veces', () => {
  const paty = (): any => ({
    descripcion: 'QF- PATY CLASICO X (4 UNID)', cantidad: 24, precio: 5507.47, importe: 118961.42, bonificacionPct: 10, sku: 'P9', incluir: true,
    papel: { bultos: 1, uxb: 24, sueltas: 0, precio: 5507.47, desc: 10, iva: 21, importe: 118961.42 },
  });
  it('entran las 24, al mismo precio, y la plata no cambia', () => {
    const r = aplicarCambiosIA([paty()], [{ renglon: 1, campo: 'entraComo', valor: 'abiertas', motivo: 'un bulto de 24' }], () => false);
    expect(r.descartados).toHaveLength(0);
    expect(r.items[0]).toMatchObject({ cantidad: 24, precio: 5507.47, importe: 118961.42 });
    expect(cuentaDelPapel(r.items[0].papel).cierra).toBe(true);
    expect(entraDeRenglon(r.items[0], r.items[0].papel)).toEqual({ como: 'unidades' });
  });
  it('y por la tabla tampoco: aplicarPapel con «abiertas» sobre bultos deja las unidades de adentro', () => {
    expect(aplicarPapel(paty(), paty().papel, { como: 'abiertas', de: 24 })).toMatchObject({ cantidad: 24, precio: 5507.47 });
  });
  it('las cajas cerradas a precio de caja se siguen abriendo como siempre', () => {
    const cajas: any = { descripcion: 'VINO Caja 6x750', cantidad: 5, precio: 60000, importe: 300000, papel: { bultos: 0, uxb: 6, sueltas: 5, precio: 60000, desc: null, iva: 21, importe: 300000 } };
    expect(aplicarPapel(cajas, cajas.papel, { como: 'abiertas', de: 6 })).toMatchObject({ cantidad: 30, precio: 10000 });
  });
});
