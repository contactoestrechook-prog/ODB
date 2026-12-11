// La IP de quien compra cuando el pedido llega por el pase /api/* de una web publicada en Netlify
// (la tienda de O.D.B, 11/12/2026). Netlify llama a la API desde sus servidores: sin esto, todos
// los clientes de la web comparten la IP de Netlify y el tope de pedidos por conexión
// (ODB_APP_PEDIDOS_HORA, 6 por hora) se agota entre todos.
//
// Netlify manda la IP real en `x-nf-client-connection-ip`, pero ese encabezado lo puede inventar
// cualquiera que le pegue directo a la API. Por eso solo se usa si el pedido trae la firma del
// pase (`signed = "ODB_NETLIFY_FIRMA"` en el netlify.toml del sitio → encabezado `x-nf-sign`,
// un JWS HS256 con el secreto de la variable ODB_NETLIFY_FIRMA, la misma en Netlify y en la API).
// Sin la variable, todo sigue como antes: la IP de la conexión.
import { createHmac, timingSafeEqual } from 'crypto';

const desdeBase64Url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

/** ¿La firma `x-nf-sign` es de Netlify con nuestro secreto y no venció? */
export function firmaDeNetlifyValida(jws: string, secreto: string, ahora = Date.now()): boolean {
  const partes = String(jws ?? '').split('.');
  if (partes.length !== 3 || !secreto) return false;
  const [cab, cuerpo, firma] = partes;
  let c: any, p: any;
  try {
    c = JSON.parse(desdeBase64Url(cab));
    p = JSON.parse(desdeBase64Url(cuerpo));
  } catch {
    return false;
  }
  if (c?.alg !== 'HS256') return false;
  const esperada = Buffer.from(createHmac('sha256', secreto).update(`${cab}.${cuerpo}`).digest('base64url'));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return false;
  if (p?.iss !== undefined && p.iss !== 'netlify') return false;
  if (typeof p?.exp === 'number' && p.exp * 1000 < ahora) return false;
  return true;
}

/** La clave para el tope de pedidos: la IP real del cliente si vino firmada por Netlify; si no, la de la conexión. */
export function ipDelCliente(req: any, secreto = process.env.ODB_NETLIFY_FIRMA ?? ''): string {
  const ip = String(req?.ip ?? 'sin-ip');
  if (!secreto) return ip;
  const h = req?.headers ?? {};
  const firma = h['x-nf-sign'];
  const real = String(h['x-nf-client-connection-ip'] ?? '').trim();
  if (typeof firma !== 'string' || !real || real.length > 64) return ip;
  return firmaDeNetlifyValida(firma, secreto) ? `nf:${real}` : ip;
}
