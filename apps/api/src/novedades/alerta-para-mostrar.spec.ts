import { alertaParaMostrar, alertasParaMostrar, quienEscribio } from './alerta-para-mostrar';
import { avisoDe } from '../avisos-celular/aviso-celular';

// LA CAMPANITA SE ENTIENDE (Leandro, 1/12/2026: «no quiero más cosas así en todo el sistema»).
// Los avisos son los reales que veía el equipo.

const ENLACE = 'https://utemmsmuwocerhmuxrbs.supabase.co/storage/v1/object/sign/bot-adjuntos/whatsapp/53897980866684@lid/1796066064021.pdf?token=eyJraWQ.iOi';

it('el número interno se cambia por el nombre, o por el teléfono de verdad', () => {
  const a = { titulo: 'Consulta de +104054189498448', detalle: 'Pide precio de la picada.', referencia: { telefono: '104054189498448' } };
  expect(alertaParaMostrar(a, { nombre: null, nombre_wa: 'Natalia Lio' }).titulo).toBe('Consulta de Natalia Lio');
  expect(alertaParaMostrar(a, { telefono_real: '5491154713838' }).titulo).toBe('Consulta de 11 5471-3838');
  expect(alertaParaMostrar(a).titulo).toBe('Consulta de alguien sin identificar');
  // un contacto guardado con el número interno como nombre no tiene nombre
  expect(quienEscribio(a, { nombre: '+104054189498448' })).toBeNull();
});

it('el título va sin emoji, y lo urgente se marca aparte', () => {
  expect(alertaParaMostrar({ titulo: '🔴 Conversación derivada: Ailin', detalle: null, referencia: {} })).toMatchObject({ titulo: 'Conversación derivada: Ailin', urgente: true });
  expect(alertaParaMostrar({ titulo: '💳 Administración: Campos 169', detalle: null, referencia: {} })).toMatchObject({ titulo: 'Administración: Campos 169', urgente: false });
});

it('el archivo va en su botón, y no todo es un «Mensaje de voz»', () => {
  const a = { titulo: 'Mensaje de voz de +53897980866684@lid', detalle: `El cliente mandó un archivo. Escuchalo y respondele por WhatsApp. ${ENLACE}`, referencia: { telefono: '53897980866684@lid', enlace: ENLACE } };
  expect(alertaParaMostrar(a, { nombre_wa: 'Bodega Sur' })).toMatchObject({
    titulo: 'Archivo de Bodega Sur',
    renglones: ['El cliente mandó un archivo. Abrilo y respondele por WhatsApp.'],
    adjunto: 'whatsapp/53897980866684@lid/1796066064021.pdf',
  });
  expect(alertaParaMostrar({ titulo: 'Mensaje de voz de Ana', detalle: 'El cliente mandó un audio. Escuchalo.', referencia: {} }).titulo).toBe('Mensaje de voz de Ana');
  // los de antes tenían el enlace solo en el texto
  expect(alertaParaMostrar({ titulo: 'x', detalle: `Hay que abrirlo. ${ENLACE}`, referencia: {} }).adjunto).toBe('whatsapp/53897980866684@lid/1796066064021.pdf');
});

it('una tanda busca los contactos una sola vez, y si la base falla salen igual', async () => {
  const avisos = [
    { titulo: 'Consulta de +104054189498448', detalle: null, referencia: { telefono: '104054189498448' } },
    { titulo: 'Caja 1 cerró con un faltante de $10.000', detalle: null, referencia: { link: '/cierres' } },
    { titulo: 'Consulta de +104054189498448', detalle: null, referencia: { telefono: '104054189498448' } },
  ];
  const pedidos: string[][] = [];
  const db = (respuesta: any) => ({ from: () => ({ select: () => ({ in: (_c: string, chats: string[]) => { pedidos.push(chats); return respuesta(); } }) }) });
  const bien = await alertasParaMostrar(db(async () => ({ data: [{ telefono: '104054189498448', nombre: 'Natalia' }] })), avisos);
  expect(bien.map((a) => a.titulo)).toEqual(['Consulta de Natalia', 'Caja 1 cerró con un faltante de $10.000', 'Consulta de Natalia']);
  expect(pedidos).toEqual([['104054189498448']]);
  const mal = await alertasParaMostrar(db(async () => { throw new Error('se cortó'); }), avisos);
  expect(mal[0].titulo).toBe('Consulta de alguien sin identificar');
});

it('el aviso que llega al celular tampoco muestra errores ni números', () => {
  const a = alertaParaMostrar({
    id: 'a1', para_usuario: null, tipo: 'bot_caido', titulo: 'El bot de WhatsApp no puede responder',
    detalle: 'Error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_011"}. Mientras tanto hay que atender los chats a mano desde RESPONDE. Último: +129828304986246: "¿cuántos?"',
    referencia: { telefono: '129828304986246' },
  }, { nombre_wa: 'Jaqui' });
  const aviso = avisoDe({ ...a, detalle: a.renglones.join(' ') });
  expect(aviso.cuerpo).toBe('La clave de la IA dejó de funcionar. Mientras tanto hay que atender los chats a mano desde RESPONDE. Último: Jaqui: "¿cuántos?"');
});
