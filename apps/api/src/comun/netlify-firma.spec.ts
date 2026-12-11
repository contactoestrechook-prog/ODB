// La IP real de quien compra en la web de Netlify, solo con la firma del pase (11/12/2026).
import { createHmac } from 'crypto';
import { firmaDeNetlifyValida, ipDelCliente } from './netlify-firma';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const firmar = (cuerpo: unknown, secreto: string, cab: unknown = { alg: 'HS256', typ: 'JWT' }) => {
  const h = b64(cab), p = b64(cuerpo);
  return `${h}.${p}.${createHmac('sha256', secreto).update(`${h}.${p}`).digest('base64url')}`;
};
const SECRETO = 'secreto-de-prueba';
const ahora = Date.parse('2026-12-11T13:00:00Z');
const valida = firmar({ iss: 'netlify', site_url: 'https://odb-tienda-ultra.netlify.app', exp: ahora / 1000 + 60 }, SECRETO);

describe('firma del pase de Netlify', () => {
  it('la nuestra, vigente: sí', () => expect(firmaDeNetlifyValida(valida, SECRETO, ahora)).toBe(true));
  it('con otro secreto, vencida, de otro emisor o sin HS256: no', () => {
    expect(firmaDeNetlifyValida(valida, 'otro', ahora)).toBe(false);
    expect(firmaDeNetlifyValida(firmar({ iss: 'netlify', exp: ahora / 1000 - 1 }, SECRETO), SECRETO, ahora)).toBe(false);
    expect(firmaDeNetlifyValida(firmar({ iss: 'otro' }, SECRETO), SECRETO, ahora)).toBe(false);
    expect(firmaDeNetlifyValida(firmar({ iss: 'netlify' }, SECRETO, { alg: 'none' }), SECRETO, ahora)).toBe(false);
    expect(firmaDeNetlifyValida('basura', SECRETO, ahora)).toBe(false);
  });
});

describe('la IP para el tope de pedidos', () => {
  const req = (h: Record<string, string> = {}) => ({ ip: '3.4.5.6', headers: h });
  it('sin la variable, la de la conexión (como siempre)', () => {
    expect(ipDelCliente(req({ 'x-nf-client-connection-ip': '181.1.2.3' }), '')).toBe('3.4.5.6');
  });
  it('el encabezado sin firma no se cree (cualquiera lo puede inventar)', () => {
    expect(ipDelCliente(req({ 'x-nf-client-connection-ip': '181.1.2.3' }), SECRETO)).toBe('3.4.5.6');
    expect(ipDelCliente(req({ 'x-nf-client-connection-ip': '181.1.2.3', 'x-nf-sign': firmar({ iss: 'netlify' }, 'otro') }), SECRETO)).toBe('3.4.5.6');
  });
  it('con la firma, la IP real de quien compra', () => {
    const sinVencer = firmar({ iss: 'netlify' }, SECRETO);
    expect(ipDelCliente(req({ 'x-nf-client-connection-ip': '181.1.2.3', 'x-nf-sign': sinVencer }), SECRETO)).toBe('nf:181.1.2.3');
  });
});
