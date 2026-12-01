import { conLaFoto, conNombre, conProducto, conUnidad, cuentaDe, elegirProducto, faltaEn, formaDe, mismoNombre, pareceCodigo, paraGuardar, seguirGuardada, type Papel, type Renglon } from '../../../admin/app/lib/recibir';

const P = (sku: string) => ({ sku, nombre: `Producto ${sku}` });
const cargar = (...xs: [string, string][]) => xs.reduce<Renglon[]>((lista, [sku, cantidad]) => {
  const r = conProducto(lista, P(sku), `c-${sku}`);
  return r.renglones.map((x) => (x.clave === r.clave ? { ...x, cantidad } : x));
}, []);
const papel = (indice: number, x: Partial<Papel> = {}): Papel => ({ indice, texto: `RENGLON ${indice}`, codigo: null, dice: 12, duda: null, unidad: 'u.', producto: null, parecido: null, ...x });

describe('escaneando', () => {
  it('cada producto entra SIN cantidad: hay que ponerla, y sin eso no se guarda', () => {
    const { renglones } = conProducto([], P('A'), 'c1', '779');
    expect([renglones[0].cantidad, faltaEn(renglones[0])]).toEqual(['', 'cantidad']);
    expect(() => paraGuardar(renglones)).toThrow('Falta completar Producto A');
  });

  it('volver a escanear el mismo no suma otro ni cambia la cantidad: lleva a ese renglón', () => {
    const lista = cargar(['A', '20'], ['B', '5']);
    const r = conProducto(lista, P('A'), 'nueva');
    expect([r.yaEstaba, r.clave, r.renglones]).toEqual([true, 'c-A', lista]);
  });

  it('el 0 vale (figuraba y no llegó); un código de barras como cantidad, no', () => {
    expect(faltaEn(cargar(['A', '0'])[0])).toBeNull();
    expect(faltaEn(cargar(['A', '7790001234567'])[0])).toBe('cantidad');
  });
});

describe('con la foto', () => {
  it('nunca pone una cantidad sola, aunque el papel la diga y el producto esté reconocido', () => {
    const r = conLaFoto([], [papel(0, { producto: P('A'), dice: 36 })], 'f1');
    expect([r[0].sku, r[0].papel, r[0].cantidad, faltaEn(r[0])]).toEqual(['A', 36, '', 'cantidad']);
  });

  it('lo parecido y lo desconocido esperan a una persona', () => {
    const r = conLaFoto([], [papel(0, { parecido: P('A') }), papel(1)], 'f1').map((x) => ({ ...x, cantidad: '12' }));
    expect(r.map((x) => [x.sku, x.parecido?.sku ?? null, faltaEn(x)])).toEqual([[null, 'A', 'producto'], [null, null, 'producto']]);
    expect(() => paraGuardar(r)).toThrow(/Falta completar/);
    const resuelto = elegirProducto(r, r[0].clave, P('A')).map((x) => (x.sku ? x : { ...x, paraAdministracion: true }));
    expect(paraGuardar(resuelto)).toEqual({
      items: [{ sku: 'A', cantidad: 12, papel: 12 }],
      sinProducto: [{ descripcion: 'RENGLON 1', codigo: null, cantidad: 12, papel: 12, unidad: 'u.', delPapel: true }],
    });
  });

  it('el mismo producto en dos renglones se junta: el papel suma; lo contado no se duplica', () => {
    const r = conLaFoto([], [papel(0, { producto: P('A'), dice: 10 }), papel(1, { producto: P('A'), dice: 2 })], 'f1');
    expect(r.map((x) => [x.sku, x.papel, x.cantidad])).toEqual([['A', 12, '']]);
    const contado = conLaFoto(cargar(['A', '11']), [papel(0, { producto: P('A'), dice: 12 })], 'f1');
    expect(contado.map((x) => [x.sku, x.papel, x.cantidad])).toEqual([['A', 12, '11']]);
  });

  it('leer dos veces la misma foto no repite renglones', () => {
    const uno = conLaFoto([], [papel(0), papel(1)], 'f1');
    expect(conLaFoto(uno, [papel(0), papel(1)], 'f1')).toEqual(uno);
    expect(conLaFoto(uno, [papel(0)], 'f2')).toHaveLength(3);
  });
});

describe('a mano: lo que no está en el sistema', () => {
  const uno = (nombre: string | null, codigo: string | null = null, antes: Renglon[] = []) => conNombre(antes, nombre, `m-${antes.length}`, codigo);

  it('queda con el nombre escrito y sin cantidad, para administración; no es ningún producto', () => {
    const [r] = uno('  Alfajor   triple  ').renglones;
    expect([r.sku, r.nombre, r.texto, r.parecido, r.cantidad, r.paraAdministracion, faltaEn(r)]).toEqual([null, 'Alfajor triple', null, null, '', true, 'cantidad']);
    expect(paraGuardar([{ ...r, cantidad: '1,05', unidad: 'kg' }]).sinProducto).toEqual([
      { descripcion: 'Alfajor triple', codigo: null, cantidad: 1.05, papel: null, unidad: 'kg', delPapel: false },
    ]);
  });

  it('escribir el mismo otra vez (con otra mayúscula o tilde) lleva al que está; uno parecido es otro', () => {
    const lista = uno('Té en hebras').renglones.map((x) => ({ ...x, cantidad: '6' }));
    expect(uno('TE EN  HEBRAS', null, lista)).toEqual({ renglones: lista, clave: 'm-0', yaEstaba: true });
    expect(uno('Té en hebras verde', null, lista).renglones.map((x) => x.nombre)).toEqual(['Té en hebras verde', 'Té en hebras']);
  });

  it('un código desconocido escaneado dos veces es un solo renglón, y después se le puede poner el nombre', () => {
    const a = uno(null, '9990001112223');
    expect(a.renglones[0]).toMatchObject({ nombre: 'Código 9990001112223', codigo: '9990001112223', paraAdministracion: true });
    const b = uno('Alfajor triple', '9990001112223', a.renglones);
    expect([b.yaEstaba, b.renglones.length, b.renglones[0].nombre]).toEqual([true, 1, 'Alfajor triple']);
    // volver a leer sólo el código no le saca el nombre, y otro código es otro renglón aunque se llame igual
    expect(uno(null, '9990001112223', b.renglones).renglones[0].nombre).toBe('Alfajor triple');
    expect(uno('Alfajor triple', '7790001', b.renglones).renglones).toHaveLength(2);
  });

  it('si ya está en el papel con ese nombre, no se carga dos veces', () => {
    const foto = conLaFoto([], [papel(0, { texto: 'SERVILLETA ELITE 3X' })], 'f1');
    expect(uno('Servilleta Elite 3x', null, foto)).toMatchObject({ yaEstaba: true, clave: 'f1-0', renglones: [{ texto: 'SERVILLETA ELITE 3X' }] });
  });

  it('se guarda cómo se cargó de verdad', () => {
    const escaneado = conProducto([], P('A'), 'c1', '779').renglones;
    expect(formaDe(uno('Alfajor').renglones, null)).toBe('mano');
    expect(formaDe(conProducto([], P('A'), 'c1').renglones, null)).toBe('mano');
    expect(formaDe([...escaneado, ...uno('Alfajor').renglones], null)).toBe('escaneo');
    expect(formaDe(escaneado, 'lec-1')).toBe('foto');
  });

  it('distingue un código de un nombre, y un nombre igual de uno parecido', () => {
    expect(['7790001234567', '779 0001 234567', 'L2683', '7up', '12345'].map(pareceCodigo)).toEqual([true, true, false, false, false]);
    expect([mismoNombre('Ñoquis  de papá', 'noquis de papa'), mismoNombre('Yerba 1 kg', 'Yerba 500 g'), mismoNombre(' ', '')]).toEqual([true, false, false]);
  });
});

describe('unidades y kilos: dos hormas no son dos kilos', () => {
  const queso = { ...P('queso'), porKilo: true };

  it('lo que se lleva por kilo se pregunta en kilos, también escaneando', () => {
    expect([conProducto([], queso, 'c').renglones[0].unidad, conProducto([], P('A'), 'c').renglones[0].unidad]).toEqual(['kg', 'u.']);
    expect([conUnidad(1.05, 'kg'), conUnidad(1250, 'u.'), conUnidad(3)]).toEqual(['1,05 kg', '1.250', '3']);
  });

  it('si el papel habla en unidades, no se compara con los kilos: lo dice y hay que pesar', () => {
    const [r] = conLaFoto([], [papel(0, { dice: 2, producto: queso })], 'f1');
    expect([r.unidad, r.papel, r.cantidad, r.duda]).toEqual(['kg', null, '', null]);
    expect(r.aviso).toBe('El papel dice 2 en unidades, pero este producto se lleva por kilo. Pesalo y poné cuántos kilos son.');
    const [enKilos] = conLaFoto([], [papel(0, { dice: 3.405, unidad: 'kg', producto: queso })], 'f1');
    expect([enKilos.unidad, enKilos.papel, enKilos.aviso]).toEqual(['kg', 3.405, null]);
  });

  it('lo contado en unidades no pasa a kilos solo; un 0 sigue siendo 0', () => {
    const contado = (cantidad: string) => elegirProducto(conNombre([], 'Horma sardo', 'm').renglones.map((x) => ({ ...x, cantidad })), 'm', queso)[0];
    expect([contado('2').sku, contado('2').unidad, contado('2').cantidad]).toEqual(['queso', 'kg', '']);
    expect(contado('2').aviso).toMatch(/^Se contaron 2 en unidades, pero/);
    expect(contado('0').cantidad).toBe('0');
  });

  it('lo contado en kilos de un producto que figura por unidad queda como está, y lo avisa', () => {
    const [r] = elegirProducto(conNombre([], 'Pan', 'm').renglones.map((x) => ({ ...x, cantidad: '1,05', unidad: 'kg' as const })), 'm', { ...P('pan'), porKilo: false });
    expect([r.cantidad, r.aviso]).toEqual(['1,05', 'Se contaron 1,05 kg y este producto figura por unidad. Fijate que la cantidad esté bien.']);
  });
});

describe('al decir qué era lo que no se reconocía, lo contado no se pierde', () => {
  const con = (cantidad: number, suelto: number, x: any = {}) => seguirGuardada([], {
    items: [{ ...P('A'), cantidad, papel: null, ...x.item }], sinResolver: [{ id: 's', descripcion: 'A SUELTO', codigo: null, cantidad: suelto, papel: null, ...x.suelto }],
  });

  it('10 + 5 son 15, igual que en la base, y pide mirarlo (antes quedaban 10 sin avisar)', () => {
    const r = elegirProducto(con(10, 5), 'guardado-s', P('A'));
    expect(r.map((x) => [x.sku, x.cantidad, x.aviso])).toEqual([['A', '15', 'Estaba en dos renglones, con 10 y 5. Fijate que el total esté bien.']]);
  });

  it('«no llegó» + 12 sin reconocer son 12 (antes quedaba en 0); los decimales no se ensucian', () => {
    expect(elegirProducto(con(0, 12), 'guardado-s', P('A'))[0]).toMatchObject({ cantidad: '12', aviso: null });
    expect(elegirProducto(con(12, 0), 'guardado-s', P('A'))[0]).toMatchObject({ cantidad: '12', aviso: null });
    expect(elegirProducto(con(0.1, 0.2), 'guardado-s', P('A'))[0].cantidad).toBe('0,3');
  });

  it('kilos y unidades no se suman: hay que poner el total', () => {
    const r = elegirProducto(con(10, 1.05, { suelto: { unidad: 'kg' } }), 'guardado-s', P('A'));
    expect(r.map((x) => [x.cantidad, faltaEn(x), x.aviso])).toEqual([['', 'cantidad', 'Estaba en dos renglones, con 10 y 1,05 kg. Poné cuánto llegó en total.']]);
  });
});

describe('seguir una que ya estaba guardada', () => {
  it('EL CASO REAL: 20 algodones guardados + los 4 en pantalla quedan en 20, no en 40', () => {
    const r = seguirGuardada(cargar(['mayonesa', '36'], ['magistral', '21'], ['ayudin', '16'], ['algodon', '20']),
      { items: [{ ...P('algodon'), cantidad: 20, papel: null }], sinResolver: [] });
    expect(paraGuardar(r).items.map((i) => [i.sku, i.cantidad]).sort()).toEqual([['algodon', 20], ['ayudin', 16], ['magistral', 21], ['mayonesa', 36]]);
    expect(r.find((x) => x.sku === 'algodon')!.antes).toBe(20);
  });

  it('lo guardado que no está en pantalla se conserva, con decimales y lo que no se reconoció', () => {
    const g = { items: [{ ...P('queso'), cantidad: 3.405, papel: 3.5 }], sinResolver: [{ id: 's1', descripcion: 'BOLSA', codigo: '779', cantidad: 2, papel: null }] };
    const r = seguirGuardada(cargar(['algodon', '20']), g);
    expect(r.map((x) => [x.nombre, x.cantidad])).toEqual([['Producto algodon', '20'], ['Producto queso', '3,405'], ['BOLSA', '2']]);
    expect(paraGuardar(r)).toEqual({
      items: [{ sku: 'algodon', cantidad: 20, papel: null }, { sku: 'queso', cantidad: 3.405, papel: 3.5 }],
      sinProducto: [{ descripcion: 'BOLSA', codigo: '779', cantidad: 2, papel: null, unidad: 'u.', delPapel: false }],
    });
    expect(seguirGuardada(r, g).map((x) => x.cantidad)).toEqual(['20', '3,405', '2']); // seguirla dos veces no la repite
  });

  it('EL MISMO CASO, A MANO: lo escrito que ya estaba guardado no se carga dos veces', () => {
    const suelto = (id: string, x: any = {}) => ({ id, descripcion: 'Alfajor triple', codigo: null, cantidad: 20, papel: null, unidad: 'u.' as const, delPapel: false, ...x });
    const pantalla = (cantidad: string, x: any = {}) => conNombre([], 'ALFAJOR TRIPLE', 'm').renglones.map((r) => ({ ...r, cantidad, ...x }));
    expect(seguirGuardada(pantalla('24'), { items: [], sinResolver: [suelto('s1')] }).map((r) => [r.cantidad, r.antes])).toEqual([['24', 20]]);
    expect(seguirGuardada(pantalla(''), { items: [], sinResolver: [suelto('s1')] }).map((r) => r.cantidad)).toEqual(['20']);
    // dos guardados iguales son dos renglones: uno solo se junta con el de la pantalla
    expect(seguirGuardada(pantalla('24'), { items: [], sinResolver: [suelto('s1'), suelto('s2', { cantidad: 3 })] }).map((r) => r.cantidad)).toEqual(['24', '3']);
    // uno parecido no se junta, y con otra unidad no se copia la cantidad
    expect(seguirGuardada(pantalla('24'), { items: [], sinResolver: [suelto('s1', { descripcion: 'Alfajor triple blanco' })] })).toHaveLength(2);
    const [otra] = seguirGuardada(pantalla('', { unidad: 'kg' }), { items: [], sinResolver: [suelto('s1')] });
    expect([otra.cantidad, otra.antes, otra.aviso]).toEqual(['', null, 'Antes decía 20 en unidades. Fijate cuál es la cantidad correcta.']);
  });

  it('al reabrirla conserva los kilos, y lo escrito a mano no pasa a «Del papel» si se borra la cantidad', () => {
    const r = seguirGuardada([], {
      items: [{ ...P('queso'), cantidad: 3.405, papel: null, unidad: 'kg' }],
      sinResolver: [
        { id: 'a', descripcion: 'Sardo nuevo', codigo: null, cantidad: 1.05, papel: null, unidad: 'kg', delPapel: false },
        { id: 'b', descripcion: 'SERVILLETA 3X', codigo: '99', cantidad: 24, papel: 24, unidad: 'u.', delPapel: true },
      ],
    });
    expect(r.map((x) => [x.nombre, x.unidad, x.texto])).toEqual([['Producto queso', 'kg', null], ['Sardo nuevo', 'kg', null], ['SERVILLETA 3X', 'u.', 'SERVILLETA 3X']]);
    expect(paraGuardar(r).sinProducto.map((s) => [s.descripcion, s.unidad, s.delPapel])).toEqual([['Sardo nuevo', 'kg', false], ['SERVILLETA 3X', 'u.', true]]);
  });

  it('si el renglón en pantalla no tenía cantidad, queda la guardada', () => {
    expect(seguirGuardada(cargar(['A', '']), { items: [{ ...P('A'), cantidad: 7, papel: null }], sinResolver: [] })[0].cantidad).toBe('7');
  });
});

it('el resumen separa unidades y kilos, y cuenta lo que falta', () => {
  const lista: Renglon[] = [...cargar(['A', '20'], ['B', '']), ...conLaFoto([], [papel(0, { producto: P('Q'), unidad: 'kg', dice: 1.1 }), papel(1)], 'f')]
    .map((r) => (r.sku === 'Q' ? { ...r, cantidad: '1,05' } : r));
  expect(cuentaDe(lista)).toEqual({ productos: 4, unidades: 20, kilos: 1.05, sinProducto: 1, sinCantidad: 1, distintos: 1, aAdministracion: 0 });
});
