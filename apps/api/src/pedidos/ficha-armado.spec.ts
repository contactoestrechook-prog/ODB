// La ficha de quien arma (Leandro, 5/12/2026: «Cuando la comanda le baja a la parte de fiambrería,
// como para armar una picada, tiene que decir quién retira, la forma de pago y el domicilio, si es
// que hay que enviarlo… Si ya está pago o la forma de pago»). Con los pedidos de picadas de esa
// semana, tal como están en la base.
import { fichaParaQuienArma, fichaEnTexto, pagoParaQuienArma } from './ficha-armado';
import { parteDeFiambreria } from '../salon/salon.service';
import { textoDeAsignado, type PedidoParaAviso } from '../avisos/aviso-pedido';

// sábado 5/12/2026, 13:00 en Buenos Aires
const AHORA = new Date('2026-12-05T13:00:00-03:00');
const ST = { nombre: 'Suc Sant Thomas' };

const FABIANA = {
  canal: 'pickup', origen: 'bot', qr_retiro: 'PICKUP-53C0921BE319', notas: 'Retira: Fabiana · Retira a la tarde',
  entrega_fecha: '2026-12-05', entrega_franja: 'tarde', forma_pago: null, pagado_en: null,
  cliente: { nombre: 'Fabiana Degustación Lista St Este 72', telefono: '1132819239' }, sucursal: ST,
};

describe('la ficha de quien arma: quién retira, cuándo, el domicilio y el pago', () => {
  it('Fabiana (PICKUP-53C0921BE319): quién retira, su teléfono, hoy a la tarde y que no dijo cómo paga', () => {
    const f = fichaParaQuienArma(FABIANA, { ahora: AHORA });
    expect(f).toEqual({
      rotuloQuien: 'Retira', quien: 'Fabiana', telefono: '11 3281-9239',
      // (13/12/2026) el cliente como figura en su ficha, porque quien retira es otro nombre
      cliente: 'Fabiana Degustación Lista St Este 72',
      entrega: 'Retiro en Sant Thomas, hoy por la tarde',
      pago: 'No dijo cómo paga: se cobra al retirar.', pagado: false,
      // «Retira: Fabiana» ya está arriba: en la nota no se repite
      notas: 'Retira a la tarde',
    });
  });

  // (13/12/2026, Leandro: «necesito que les aparezca el nombre del cliente y además el número de
  // teléfono») hasta ese día la ficha de este pedido decía «Retira: 11 5384-6427»: el teléfono en el
  // lugar del nombre. Un teléfono no es un nombre: dice «sin nombre» y el teléfono va al lado.
  it('11 5384-6427 (PICKUP-91C016AEDF4A): para mañana a la mañana; el teléfono no pasa por nombre', () => {
    const f = fichaParaQuienArma({
      ...FABIANA, qr_retiro: 'PICKUP-91C016AEDF4A', notas: 'Retira: 11 5384-6427 · Retira mañana domingo a las 9 hs',
      entrega_fecha: '2026-12-06', entrega_franja: 'mañana', cliente: { nombre: '11 5384-6427', telefono: '5491153846427' },
    }, { ahora: AHORA });
    expect(f.quien).toBe('sin nombre');
    expect(f.telefono).toBe('11 5384-6427');
    expect(f.cliente).toBeNull();
    expect(f.entrega).toBe('Retiro en Sant Thomas, mañana (domingo 6/12) por la mañana');
    expect(f.notas).toBe('Retira mañana domingo a las 9 hs');
    expect(fichaEnTexto(f)[0]).toBe('Retira: sin nombre · 11 5384-6427');
  });

  it('el nombre y el teléfono, los dos: lo que dijo el cliente en el bot y su número al lado', () => {
    // la picada del 12/12 (PICKUP-6552BF342041) como entra ahora: el bot le preguntó a nombre de quién
    const f = fichaParaQuienArma({
      ...FABIANA, qr_retiro: 'PICKUP-6552BF342041', notas: 'Retira: Marcela · Aclaraciones: Picada ODB XXL «sin mortadela» · Retira hoy a las 20:30',
      cliente: { nombre: 'Marcela', telefono: '5491157820991' },
    }, { ahora: AHORA });
    expect(f).toMatchObject({ rotuloQuien: 'Retira', quien: 'Marcela', telefono: '11 5782-0991', cliente: null });
    expect(fichaEnTexto(f)[0]).toBe('Retira: Marcela · 11 5782-0991');
  });

  it('retira otra persona: van quien retira, el teléfono y el cliente como figura en su ficha', () => {
    const f = fichaParaQuienArma({ ...FABIANA, notas: 'Retira: Carola · Retira hoy a las 17 hs', cliente: { nombre: 'Carolina Erculiani', telefono: '1164562779' } }, { ahora: AHORA });
    expect(f).toMatchObject({ quien: 'Carola', telefono: '11 6456-2779', cliente: 'Carolina Erculiani' });
    expect(fichaEnTexto(f).slice(0, 2)).toEqual(['Retira: Carola · 11 6456-2779', 'Cliente: Carolina Erculiani']);
    // el mismo nombre (con otra mayúscula o tilde) no se repite
    expect(fichaParaQuienArma({ ...FABIANA, notas: 'Retira: maria elina', cliente: { nombre: 'María Elina', telefono: '5491121883945' } }, { ahora: AHORA }).cliente).toBeNull();
    // el nombre de una casa con su lote es un nombre; con el teléfono escrito adentro, no se repite el teléfono
    expect(fichaParaQuienArma({ ...FABIANA, notas: null, cliente: { nombre: 'St Thomas 684/685', telefono: '1131397275' } }, { ahora: AHORA })).toMatchObject({ quien: 'St Thomas 684/685', telefono: '11 3139-7275', cliente: null });
    expect(fichaParaQuienArma({ ...FABIANA, notas: null, cliente: { nombre: 'Facu Barman Ayudantes 11 5804-1459', telefono: '5491158041459' } }, { ahora: AHORA })).toMatchObject({ quien: 'Facu Barman Ayudantes 11 5804-1459', telefono: null });
  });

  it('un envío de quien no dijo su nombre: «Recibe: sin nombre» con el teléfono, nunca el teléfono de nombre', () => {
    const f = fichaParaQuienArma({ ...FABIANA, canal: 'domicilio', qr_retiro: 'DOM-E3FEB494ACD5', destino_direccion: 'Lote 509', notas: 'Contacto 11 6981-7781. Paga por transferencia.', cliente: { nombre: '11 6981-7781', telefono: '5491169817781' } }, { ahora: AHORA });
    expect(f).toMatchObject({ rotuloQuien: 'Recibe', quien: 'sin nombre', telefono: '11 6981-7781', cliente: null });
  });

  it('cómo paga: tarjeta, efectivo, transferencia, cuenta corriente, Mercado Pago, PedidosYa', () => {
    const pago = (o: any) => pagoParaQuienArma({ ...FABIANA, ...o });
    expect(pago({ forma_pago: 'tarjeta' })).toEqual({ texto: 'Paga con tarjeta al retirar.', pagado: false });
    expect(pago({ forma_pago: 'efectivo', canal: 'domicilio' })).toEqual({ texto: 'Paga en efectivo al recibir.', pagado: false });
    expect(pago({ forma_pago: 'transferencia' })).toEqual({ texto: 'Paga por transferencia: todavía no transfirió.', pagado: false });
    expect(pago({ forma_pago: 'cuenta_corriente' })).toEqual({ texto: 'Va a su cuenta corriente: no se cobra al retirar.', pagado: true });
    expect(pago({ pagado_en: '2026-12-05T12:00:00Z', forma_pago: 'mercadopago' })).toEqual({ texto: 'YA ESTÁ PAGADO (Mercado Pago): no se cobra nada.', pagado: true });
    expect(pago({ origen: 'pedidosya', qr_retiro: 'PY-123' }).pagado).toBe(true);
  });

  it('el que ya transfirió (DOM-AF242DE10213, Vany): YA TRANSFIRIÓ, recibe y el domicilio', () => {
    const f = fichaParaQuienArma({
      canal: 'domicilio', origen: 'bot', qr_retiro: 'DOM-AF242DE10213', destino_direccion: 'La Providencia, lote 287',
      notas: 'YA TRANSFIRIÓ $170.600 por WhatsApp, a confirmar por administración: si está acreditada NO se cobra nada al recibir; si no, se cobran $170.600 · Llevar después de las 17',
      entrega_fecha: '2026-12-05', entrega_franja: 'tarde', forma_pago: 'transferencia', pagado_en: null,
      cliente: { nombre: 'Vanina Lopez', telefono: '5491164430011' }, sucursal: ST,
    }, { ahora: AHORA });
    expect(f.rotuloQuien).toBe('Recibe');
    expect(f.quien).toBe('Vanina Lopez');
    expect(f.entrega).toBe('Envío a La Providencia, lote 287, hoy por la tarde');
    expect(f.pago).toBe('YA TRANSFIRIÓ $170.600: lo confirma administración. Si está acreditada, no se cobra nada al recibir.');
    expect(f.pagado).toBe(true);
    expect(f.notas).toBe('Llevar después de las 17');
  });

  it('un envío sin dirección lo dice fuerte; sin día, «lo antes posible»', () => {
    const f = fichaParaQuienArma({ ...FABIANA, canal: 'domicilio', destino_direccion: null, entrega_fecha: null, entrega_franja: null }, { ahora: AHORA });
    expect(f.entrega).toBe('Envío a DIRECCIÓN SIN CARGAR (preguntale a la caja), lo antes posible');
  });

  it('la ventana de fiambrería trae la ficha y la nota sin repetir quién retira', () => {
    const parte: any = parteDeFiambreria({
      id: 'a1d56782', ...FABIANA, creado_en: '2026-12-05T12:03:00Z',
      items: [{ producto_id: 'p1', cantidad: 1, producto: { sku: 'PIC-XL', nombre: 'Picada ODB XL', vendido_por_peso: false, categoria: { nombre: 'Fiambres' } } }],
    });
    expect(parte.ficha.quien).toBe('Fabiana');
    expect(parte.ficha.pago).toMatch(/se cobra al retirar/);
    expect(parte.notas).toBe('Retira a la tarde');
  });

  it('el WhatsApp «PEDIDO PARA ARMAR» dice quién retira, su teléfono y el pago', () => {
    const p: PedidoParaAviso = {
      id: 'a1d56782', qr_retiro: 'PICKUP-53C0921BE319', canal: 'pickup', estado: 'en_preparacion', total: 79500, creado_en: '2026-12-05T12:03:00Z',
      notas: 'Retira: Fabiana · Retira a la tarde', destino_direccion: null, entrega_fecha: '2026-12-05', entrega_franja: 'tarde', pagado_en: null, forma_pago: 'tarjeta',
      cliente: { nombre: 'Fabiana Degustación Lista St Este 72', telefono: '1132819239' }, telefonoReal: null, items: [], esDelBot: true, origen: 'bot',
    };
    const texto = textoDeAsignado(p, { nombre: 'Fiambre ODB', conRenglones: false });
    expect(texto).toContain('Retira: Fabiana · 11 3281-9239');
    // (13/12/2026) y el cliente como figura en su ficha
    expect(texto).toContain('Cliente: Fabiana Degustación Lista St Este 72');
    expect(texto).toContain('Pago: Paga con tarjeta al retirar.');
    expect(texto).toContain('Notas: Retira a la tarde');
    expect(texto).not.toMatch(/Notas: Retira: Fabiana/);
    expect(fichaEnTexto(fichaParaQuienArma(FABIANA, { ahora: AHORA }))).toEqual([
      'Retira: Fabiana · 11 3281-9239', 'Cliente: Fabiana Degustación Lista St Este 72', 'Retiro en Sant Thomas, hoy por la tarde.', 'Pago: No dijo cómo paga: se cobra al retirar.',
    ]);
  });
});
