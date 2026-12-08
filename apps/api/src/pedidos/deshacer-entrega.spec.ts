import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module';
import { SUPABASE } from '../supabase.provider';
import { PedidosController } from './pedidos.controller';
import { PedidosService } from './pedidos.service';
import { esEntregaDeshecha, lineaEntregaDeshecha, mensajeAlNoDeshacer, queHacerAlDeshacerEntrega } from './deshacer-entrega';
import { motivoSinPasoAtras } from './transiciones';

// «Cómo hago para volver este pedido al estado anterior, porque en realidad no lo retiraron, lo puse
// por error» (Leandro, 8/12/2026, PICKUP-D85021EB6F7D: 12 Baron B Brut Nature, $583.200 por
// transferencia con el descuento) → «Sí, agregalo»: «Deshacer entregado», solo para dueños.

const BARON = { estado: 'listo', codigo: 'PICKUP-D85021EB6F7D', total: 583200, pagos: [{ medio: 'transferencia', monto: 583200, terminal: null }], caja_cerrada: false, revisar_stock: [] };

describe('deshacer un «Entregado»: lo que se le dice a quien lo deshizo', () => {
  it('el caso del Baron B: vuelve a Listos, ticket anulado, la transferencia y el WhatsApp de «fue entregado»', () => {
    const l = queHacerAlDeshacerEntrega(BARON, true);
    expect(l[0]).toBe('PICKUP-D85021EB6F7D volvió a Listos: se anuló el ticket de la entrega ($583.200 por transferencia) y lo del pedido quedó reservado otra vez. Cuando corresponda, se entrega de nuevo como siempre.');
    expect(l[1]).toContain('Los $583.200 por transferencia ya no figuran en la caja');
    expect(l[2]).toContain('avisale vos que lo sigue esperando para retirar');
    expect(l).toHaveLength(3);
  });

  it('un envío vuelve a En camino; el efectivo de una caja cerrada lo dice; sin WhatsApp no se menciona', () => {
    const l = queHacerAlDeshacerEntrega({ estado: 'en_camino', codigo: 'DOM-1', total: 159000, pagos: [{ medio: 'efectivo', monto: 159000 }], caja_cerrada: true }, false);
    expect(l[0]).toMatch(/^DOM-1 volvió a En camino: .*\(\$159\.000 en efectivo\)/);
    expect(l[1]).toBe('La caja ya no cuenta esos $159.000 en efectivo (esa caja ya estaba cerrada: cambia lo que tenía que dar su cierre). Si la plata entró de verdad, guardala para cuando se entregue.');
    expect(l.join(' ')).not.toMatch(/WhatsApp/);
  });

  it('tarjeta: anularlo en el posnet; y si después se cargó el stock del Crack, qué revisar', () => {
    const l = queHacerAlDeshacerEntrega({ estado: 'listo', total: 1000, pagos: [{ medio: 'tarjeta', monto: 1000, terminal: 'getnet' }], revisar_stock: ['Baron B Brut Nature'] }, false);
    expect(l).toContain('Si se pasó la tarjeta por $1.000, anulalo en el posnet Getnet.');
    expect(l[l.length - 1]).toBe('Después de la entrega se cargó el stock del Crack: revisá Baron B Brut Nature, que puede haber quedado de más.');
  });

  it('corregir (se lo llevó y algo quedó mal): sin WhatsApp al cliente, se entrega de nuevo con ticket nuevo', () => {
    const l = queHacerAlDeshacerEntrega({ ...BARON, corregir: true }, true);
    expect(l[0]).toBe('PICKUP-D85021EB6F7D quedó abierto para corregir: se anuló el ticket de la entrega ($583.200 por transferencia). Corregí lo que haga falta y entregalo de nuevo: sale un ticket nuevo con lo correcto.');
    expect(l.join(' ')).not.toMatch(/WhatsApp|retirar/);
    expect(l).toHaveLength(1);
  });

  it('corregir un envío: productos no, eso va con Devolución; el efectivo entra en la caja de hoy', () => {
    const l = queHacerAlDeshacerEntrega({ estado: 'en_camino', codigo: 'DOM-1', total: 159000, pagos: [{ medio: 'efectivo', monto: 159000 }], corregir: true }, false);
    expect(l[1]).toMatch(/En un envío se corrigen el pago, la entrega y la nota/);
    expect(l[2]).toBe('Los $159.000 en efectivo ya no cuentan en la caja. Al entregarlo de nuevo en efectivo, el cobro entra en la caja abierta de hoy.');
  });

  it('la línea del historial: qué volvió, el ticket y el motivo', () => {
    expect(lineaEntregaDeshecha({ total: 583200, motivo: 'No lo retiró' }, 'listo'))
      .toBe('Deshizo «Entregado»: el pedido volvió a Listos · se anuló el ticket de $583.200 · «No lo retiró»');
    expect(lineaEntregaDeshecha(null, 'en_camino')).toBe('Deshizo «Entregado»: el pedido volvió a En camino');
    expect(lineaEntregaDeshecha({ total: 1000, motivo: 'eran 6', corregir: true }, 'listo'))
      .toBe('Abrió la entrega para corregirla: el pedido volvió a Listos · se anuló el ticket de $1.000 · «eran 6»');
    expect(esEntregaDeshecha('entregado', 'listo')).toBe(true);
    expect(esEntregaDeshecha('entregado', 'en_camino')).toBe(true);
    expect(esEntregaDeshecha('listo', 'entregado')).toBe(false);
  });

  it('el «Stock insuficiente» de la base se dice en castellano; el resto, tal cual', () => {
    expect(mensajeAlNoDeshacer('Stock insuficiente: la operación dejaría -2 unidades')).toMatch(/No alcanza el stock/);
    expect(mensajeAlNoDeshacer('Se cobró con Mercado Pago y la plata está atada al ticket: esta entrega no se deshace desde acá'))
      .toBe('Se cobró con Mercado Pago y la plata está atada al ticket: esta entrega no se deshace desde acá');
  });

  it('el «no se puede volver atrás» de un entregado ahora nombra el botón', () => {
    expect(motivoSinPasoAtras('entregado')).toMatch(/Devolución/);
    expect(motivoSinPasoAtras('entregado')).toMatch(/Deshacer entregado/);
  });
});

/** Base falsa: el pedido entregado y lo que contesta deshacer_entrega_pedido. */
function armar(o: { error?: string; telefono?: string | null } = {}) {
  const llamadas: { rpc: string; args: any }[] = [];
  const pedido = { id: 'P-1', estado: 'entregado', canal: 'pickup', qr_retiro: 'PICKUP-D85021EB6F7D', contacto_telefono: null, cliente: { telefono: o.telefono ?? null } };
  const db: any = {
    from: () => {
      const q: any = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: pedido, error: null }) };
      return q;
    },
    rpc: (rpc: string, args: any) => {
      llamadas.push({ rpc, args });
      if (o.error) return Promise.resolve({ data: null, error: { message: o.error } });
      return Promise.resolve({ data: BARON, error: null });
    },
  };
  const svc = new PedidosService(db, { aCliente: jest.fn() } as any, undefined as any);
  return { svc, llamadas };
}

describe('deshacer un «Entregado»: el recorrido en el servidor', () => {
  it('llama a la base con el pedido, quién y el motivo, y devuelve qué hacer', async () => {
    const { svc, llamadas } = armar();
    const r: any = await svc.deshacerEntrega('P-1', '  No lo retiró, se marcó por error  ', 'U-LEANDRO');
    expect(llamadas).toEqual([{ rpc: 'deshacer_entrega_pedido', args: { p_pedido: 'P-1', p_usuario: 'U-LEANDRO', p_motivo: 'No lo retiró, se marcó por error', p_corregir: false } }]);
    expect(r.estado).toBe('listo');
    expect(r.queHacer[0]).toMatch(/volvió a Listos/);
  });

  it('corregir: va a la base con p_corregir y no habla de avisarle al cliente', async () => {
    const { svc, llamadas } = armar({ telefono: '5491169968174' });
    const r: any = await svc.deshacerEntrega('P-1', 'eran 6, no 12', 'U-LEANDRO', true);
    expect(llamadas[0].args).toMatchObject({ p_corregir: true, p_motivo: 'eran 6, no 12' });
    expect(r.corregir).toBe(true);
    expect(r.clienteAvisado).toBe(false);
    expect(r.queHacer[0]).toMatch(/quedó abierto para corregir/);
  });

  it('sin motivo no llama a la base', async () => {
    const { svc, llamadas } = armar();
    await expect(svc.deshacerEntrega('P-1', '   ', 'U-LEANDRO')).rejects.toThrow('Escribí por qué se deshace la entrega');
    expect(llamadas).toHaveLength(0);
  });

  it('lo que frena la base llega como error, en castellano', async () => {
    const { svc } = armar({ error: 'Se entregó a cuenta corriente y la deuda ya se cargó con la factura: esta entrega no se deshace desde acá' });
    await expect(svc.deshacerEntrega('P-1', 'por error', 'U-LEANDRO')).rejects.toThrow(/cuenta corriente/);
  });
});

// «Un botón solo para dueños»: la puerta la cuida el servidor, no solo la pantalla.
describe('deshacer un «Entregado»: quién entra', () => {
  let app: INestApplication;
  let rolesHoy: string[] = [];
  const claveAntes = process.env.JWT_SECRET;
  const deshizo: string[] = [];

  beforeAll(async () => {
    process.env.JWT_SECRET = 'clave-de-prueba-deshacer-entrega';
    const db = { rpc: async () => ({ data: null, error: null }), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { activo: true, nombre: 'Ana', rol: rolesHoy[0], roles: rolesHoy, sucursal_id: null }, error: null }) }) }) }) };
    const pedidos = { deshacerEntrega: async (id: string) => { deshizo.push(id); return { estado: 'listo', queHacer: [] }; } };
    const modulo = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [PedidosController],
      providers: [{ provide: PedidosService, useValue: pedidos }],
    }).overrideProvider(SUPABASE).useValue(db).compile();
    app = modulo.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    if (claveAntes === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = claveAntes;
  });

  let n = 0;
  const intenta = async (roles: string[]) => {
    rolesHoy = roles; n += 1;
    const token = await app.get(JwtService).signAsync({ sub: `persona-${n}`, rol: roles[0], roles });
    const r = await request(app.getHttpServer()).post(`/pedidos/P-${n}/deshacer-entrega`).set('Authorization', `Bearer ${token}`).send({ motivo: 'no lo retiró' });
    return r.status;
  };

  it('un dueño entra', async () => {
    expect(await intenta(['dueno'])).toBeLessThan(400);
    expect(deshizo).toHaveLength(1);
  });

  it('gerente, administrativo, caja, depósito, salón y reparto, no', async () => {
    for (const roles of [['gerente'], ['administrativo'], ['cajero'], ['deposito'], ['op_salon'], ['repartidor'], ['administrativo', 'cajero']]) {
      expect(await intenta(roles)).toBe(403);
    }
    expect(deshizo).toHaveLength(1);
  });
});

// «Fue entregado» va una sola vez: al entregar de nuevo un pedido deshecho o corregido, el cliente
// ya lo recibió (8/12/2026).
describe('el WhatsApp «fue entregado», una sola vez', () => {
  function armarAviso(entregasEnHistorial: number) {
    const db: any = {
      from: (tabla: string) => {
        const q: any = {
          select: () => q, eq: () => q, limit: () => q, in: () => q, order: () => q, is: () => q,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (ok: any) => Promise.resolve(tabla === 'pedidos_historial' ? { count: entregasEnHistorial, error: null } : { data: [], error: null }).then(ok),
        };
        return q;
      },
    };
    const svc: any = new PedidosService(db, { aCliente: jest.fn() } as any, undefined as any);
    return { svc };
  }

  it('si ya se había entregado antes (deshecha o corregida), no sale otra vez', async () => {
    const { svc } = armarAviso(2);
    expect(await svc.yaSeLeDijoEntregado('P-1')).toBe(true);
  });

  it('la primera entrega sí avisa', async () => {
    const { svc } = armarAviso(1);
    expect(await svc.yaSeLeDijoEntregado('P-1')).toBe(false);
  });
});
