import { readFileSync } from 'fs';
import { join } from 'path';
import { dominioDe, enlacesDelTexto, estadoDeSesion, fallaEnCastellano, renglonesClaros, telefonoDeVerdad, textoSinRuido } from './texto-claro';

// TEXTO CLARO (Leandro, 1/12/2026: «no quiero más cosas así en todo el sistema de ODB a nivel
// gráfico»). Los textos son los que se veían en la campanita y en las notas del equipo.

describe('lo que nunca se ve', () => {
  it('el número interno de WhatsApp: va el nombre, o «alguien sin identificar»', () => {
    expect(textoSinRuido('Consulta de +104054189498448', 'Natalia Lio')).toBe('Consulta de Natalia Lio');
    expect(textoSinRuido('💳 Administración: +154133558468719')).toBe('💳 Administración: alguien sin identificar');
    expect(textoSinRuido('Mensaje de voz de +53897980866684@lid')).toBe('Mensaje de voz de alguien sin identificar');
    expect(textoSinRuido('Escribió 5491154713838@c.us')).toBe('Escribió 11 5471-3838');
  });

  it('los teléfonos, los CBU, los CAE y los códigos de barras siguen como están', () => {
    for (const t of ['Tel: 11 3774-3164', 'WhatsApp +54 9 11 5181-7706', '+5491154713838', 'CBU: 0720738120000000655518', 'CAE 75123456789012', 'op. 190046211760', 'EAN 17791234567890']) {
      expect(textoSinRuido(t)).toBe(t);
    }
  });

  it('el enlace del archivo, con su rótulo', () => {
    const enlace = 'https://utemmsmuwocerhmuxrbs.supabase.co/storage/v1/object/sign/bot-adjuntos/whatsapp/53897980866684@lid/1796066064021.ogg?token=eyJraWQ.iOiI5-NGY';
    expect(textoSinRuido(`El cliente mandó un audio. Escuchalo y respondele por WhatsApp. ${enlace}`)).toBe('El cliente mandó un audio. Escuchalo y respondele por WhatsApp.');
    expect(textoSinRuido(`Hay que abrirlo. Archivo: ${enlace}`)).toBe('Hay que abrirlo.');
    expect(textoSinRuido(`Transfirió $52.700 · comprobante: ${enlace}`)).toBe('Transfirió $52.700');
    expect(enlacesDelTexto(`${enlace} y https://sello.legal.`)).toEqual(['https://sello.legal']);
  });

  it('un enlace común se lee por su sitio, sin cortar la oración', () => {
    expect(textoSinRuido('La web es https://www.sello.legal/consultas?codigo=SELLO10. Piden turno.')).toBe('La web es sello.legal. Piden turno.');
    expect(textoSinRuido('Mirá (https://wa.me/5491176369642), por favor')).toBe('Mirá (wa.me), por favor');
    expect(dominioDe('https://odb.com.ar:8080/x')).toBe('odb.com.ar');
  });

  it('los errores de programa, enteros o cortados: dice qué pasa y sigue', () => {
    const entero = 'Error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_011CgjwwEwCNviNBTQPXb1xT"}. Mientras tanto hay que atender los chats a mano desde RESPONDE. Último: +129828304986246: "Jaqui santa Inés cuántos?"';
    expect(renglonesClaros(entero, 'Jaqui')).toEqual([
      'La clave de la IA dejó de funcionar.', 'Mientras tanto hay que atender los chats a mano desde RESPONDE.', 'Último: Jaqui: "Jaqui santa Inés cuántos?"',
    ]);
    expect(textoSinRuido('Error: 529 {"type":"error","error":{"type":"overloaded_error","mess. Mientras tanto, a mano.')).toBe('El servicio de IA está saturado. Mientras tanto, a mano.');
    expect(textoSinRuido('Error: 500 {"type":"error","error":{"ty')).toBe('Falló el servicio de IA.');
    expect(textoSinRuido('Llave {azul} del depósito')).toBe('Llave {azul} del depósito');
  });

  it('los estados en inglés y las fechas al revés', () => {
    expect(textoSinRuido('La sesión de WhatsApp está FAILED. Sigue caída.')).toBe('La sesión de WhatsApp está caída. Sigue caída.');
    expect(estadoDeSesion(null)).toBe('sin respuesta');
    expect(textoSinRuido('Entrega 2026-11-30, pedido del 2026-11-30T19:45:27.758Z')).toBe('Entrega 30/11/2026, pedido del 30/11/2026 16:45');
    expect(textoSinRuido('Lote 2026-13-45 y orden 12-2026-11-30')).toBe('Lote 2026-13-45 y orden 12-2026-11-30');
  });

  it('el restito del modelo, y nada de nada', () => {
    expect(renglonesClaros('Dejar en la guardia</antml name')).toEqual(['Dejar en la guardia']);
    expect(renglonesClaros(null)).toEqual([]);
    expect(renglonesClaros('null')).toEqual([]);
  });
});

describe('se lee en renglones', () => {
  it('lo corto va de corrido; lo largo, una oración por renglón', () => {
    expect(renglonesClaros('Lo retira Ana. Paga en efectivo.')).toEqual(['Lo retira Ana. Paga en efectivo.']);
    const largo = 'Natalia Lio pide que ODB sea la copa de bienvenida en el show Azul de Cantares, jueves 10/12 20:30, Espacio Aguaribay. Ofrece flyer, agradecimiento en escenario y banner. Requiere decisión de la casa.';
    expect(renglonesClaros(largo)).toEqual([
      'Natalia Lio pide que ODB sea la copa de bienvenida en el show Azul de Cantares, jueves 10/12 20:30, Espacio Aguaribay.',
      'Ofrece flyer, agradecimiento en escenario y banner.', 'Requiere decisión de la casa.',
    ]);
  });

  it('los datos pegados con « · » también, sin romper una lista de números', () => {
    const t = 'El cliente insiste en que Fruit lleva los dos pedidos juntos en un solo envío y que ya pagó por los dos. · dirección: Campos 169, Canning · Contestarle desde RESPONDE.';
    expect(renglonesClaros(t)).toEqual([
      'El cliente insiste en que Fruit lleva los dos pedidos juntos en un solo envío y que ya pagó por los dos.', 'dirección: Campos 169, Canning', 'Contestarle desde RESPONDE.',
    ]);
    const numeros = `Cajas de ${'botellas surtidas '.repeat(8)}en packs de 6 · 12 · 24`;
    expect(renglonesClaros(numeros)).toHaveLength(1);
  });

  it('los renglones que escribió la persona se respetan', () => {
    expect(renglonesClaros('Lote 12\n\nTimbre roto\n- llamar')).toEqual(['Lote 12', 'Timbre roto', '- llamar']);
  });

  it('no se pierde ninguna palabra', () => {
    const t = 'Ofrece servicios legales (marcas, contratos, sociedades, T&C). Primera consulta sin costo y 10% OFF con código SELLO10 hasta el 31/12. Pide coordinar horario. WhatsApp +54 9 11 5181-7706, web sello.legal.';
    expect(renglonesClaros(t).join(' ')).toBe(t);
  });
});

it('el teléfono y la falla, dichos para una persona', () => {
  expect(telefonoDeVerdad('5491154713838')).toBe('11 5471-3838');
  expect(telefonoDeVerdad('74943001825485')).toBeNull();
  expect(telefonoDeVerdad('')).toBeNull();
  expect(fallaEnCastellano('Your credit balance is too low')).toBe('Se acabó el crédito de la IA: hay que recargarlo.');
  expect(fallaEnCastellano('fetch failed')).toBe('Se cortó la conexión con la IA.');
});

it('la copia del panel es idéntica (cambia solo de dónde sale la limpieza)', () => {
  const sinPrimera = (ruta: string) => readFileSync(join(__dirname, ruta), 'utf8').split('\n').slice(1).join('\n');
  expect(sinPrimera('../../../admin/app/lib/texto-claro.ts')).toBe(sinPrimera('texto-claro.ts'));
});
