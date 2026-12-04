// LOS CIERRES CONFIRMAN EL RESUMEN (4/12/2026). La base (confirmar_cotizacion_bot) ya aceptaba «es
// todo», «nada más», «así está bien»; el código no, frenaba crear_pedido y el bot le mandaba la misma
// lista otra vez (banco del 4/12: pedido-02 «es todo», cierre-07 «Listo, nada más, gracias»).
import { aceptaElResumen } from './cierre-con-dato';

describe('al «¿Lo confirmo?», un cierre es el OK (los cuatro pasos: no hay otra pregunta abierta)', () => {
  it.each(['es todo', 'Es todo!', 'Listo, nada más, gracias', 'Eso es todo', 'Así está bien', 'Con eso estamos, gracias', 'ya está', 'nada más', 'Completo', 'Está completo, dale'])(
    '«%s» confirma', (t) => expect(aceptaElResumen(t).modo).toBe('si'));

  it.each(['Sí, sumale una coca', 'mañana te confirmo', 'Hola, soy Leandro', 'nada más que eso?', 'es todo? cuánto sale el envío', 'Con eso no alcanza, sumame 2'])(
    '«%s» no confirma', (t) => expect(aceptaElResumen(t).modo).not.toBe('si'));

  it('a la base le llega con un sí adelante que ella conoce', () => {
    expect(aceptaElResumen('es todo').paraLaBase).toMatch(/^(?:dale · )?es todo$/);
  });
});
