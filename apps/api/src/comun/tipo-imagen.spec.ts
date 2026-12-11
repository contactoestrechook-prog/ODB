// El formato verdadero de las imágenes que van a la IA (11/12/2026, Juampi: «El bot de WhatsApp no
// puede responder · Falló el servicio de IA»: era una imagen marcada jpeg que no lo era).
import { esRechazoDeImagen, IMAGEN_QUE_NO_ABRE, sacarImagenes, tipoDeImagen, tipoParaLaIA } from './tipo-imagen';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');

// el error tal cual llegó el 11/12/2026 a las 13:00 (alertas_internas, referencia.error)
const RECHAZO_DE_HOY = Object.assign(new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"messages.0.content.0.image.source.base64: The image was specified using the image/jpeg media type, but the image appears to be a image/png. Please ensure the media type matches the image."}}'), { status: 400 });

describe('el formato de una imagen sale de sus bytes', () => {
  it('reconoce jpeg, png, gif y webp, de un Buffer o de un base64', () => {
    expect(tipoDeImagen(JPEG)).toBe('image/jpeg');
    expect(tipoDeImagen(PNG)).toBe('image/png');
    expect(tipoDeImagen(GIF)).toBe('image/gif');
    expect(tipoDeImagen(WEBP)).toBe('image/webp');
    expect(tipoDeImagen(PNG.toString('base64'))).toBe('image/png');
    expect(tipoDeImagen('data:image/jpeg;base64,' + WEBP.toString('base64'))).toBe('image/webp');
  });

  it('el caso de hoy: WhatsApp dice jpeg y es png → va como png', () => {
    expect(tipoParaLaIA(PNG.toString('base64'), 'image/jpeg')).toBe('image/png');
    expect(tipoParaLaIA(WEBP, 'image/jpeg; charset=binary')).toBe('image/webp');
  });

  it('si los bytes no dicen nada: lo declarado si la IA lo lee; si no, jpeg', () => {
    const raro = Buffer.from('no es una imagen');
    expect(tipoParaLaIA(raro, 'image/png')).toBe('image/png');
    expect(tipoParaLaIA(raro, 'image/jpg')).toBe('image/jpeg');
    expect(tipoParaLaIA(raro, 'image/heic')).toBe('image/jpeg');
    expect(tipoParaLaIA('', undefined)).toBe('image/jpeg');
  });
});

describe('una imagen que la IA no abre no deja al cliente sin respuesta', () => {
  it('el rechazo de hoy es un rechazo de imagen; una caída de verdad, no', () => {
    expect(esRechazoDeImagen(RECHAZO_DE_HOY)).toBe(true);
    expect(esRechazoDeImagen(Object.assign(new Error('400 Could not process image'), { status: 400 }))).toBe(true);
    expect(esRechazoDeImagen(Object.assign(new Error('529 overloaded'), { status: 529 }))).toBe(false);
    expect(esRechazoDeImagen(Object.assign(new Error('400 credit balance is too low'), { status: 400 }))).toBe(false);
    expect(esRechazoDeImagen(new Error('fetch failed'))).toBe(false);
  });

  it('se sacan las imágenes del turno (en el lugar) y queda el aviso para el modelo', () => {
    const mensajes: any[] = [
      { role: 'user', content: 'hola' },
      { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'xx' } }, { type: 'text', text: '[el cliente mandó esta foto]' }] },
    ];
    expect(sacarImagenes(mensajes)).toBe(1);
    expect(mensajes[1].content).toEqual([{ type: 'text', text: IMAGEN_QUE_NO_ABRE }, { type: 'text', text: '[el cliente mandó esta foto]' }]);
    expect(sacarImagenes(mensajes)).toBe(0);   // sin imágenes no se reintenta: el error sigue su camino
  });
});
