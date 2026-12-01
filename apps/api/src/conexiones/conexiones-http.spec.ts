// «Quién está conectado» (1/12/2026) con los módulos, el guardia y los permisos de verdad:
// que el servidor arranque con todo enchufado y que cada uno entre solo a lo suyo.
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module';
import { SUPABASE } from '../supabase.provider';
import { ConexionesModule } from './conexiones.module';

const ANA = '5f0c1111-2222-3333-4444-555566667777';

describe('conexiones, de punta a punta en la API', () => {
  let app: INestApplication;
  let rol = 'cajero';
  let activo = true;
  const anotado: any[] = [];
  const claveAntes = process.env.JWT_SECRET;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'clave-de-prueba-de-conexiones';
    const db = {
      rpc: async (nombre: string, args: any) => { if (nombre === 'registrar_conexion') anotado.push(args); return { data: [], error: null }; },
      from: (tabla: string) => {
        const ficha = { id: ANA, nombre: 'Ana', activo, rol, roles: [rol], sucursal_id: null, sucursal: null };
        const filas = tabla === 'usuarios' ? [ficha] : [];
        const q: any = { then: (ok: any, mal: any) => Promise.resolve({ data: filas, error: null }).then(ok, mal) };
        for (const m of ['select', 'eq', 'gte', 'order', 'limit']) q[m] = () => q;
        q.maybeSingle = async () => ({ data: filas[0] ?? null, error: null });
        return q;
      },
    };
    const modulo = await Test.createTestingModule({ imports: [AuthModule, ConexionesModule] }).overrideProvider(SUPABASE).useValue(db).compile();
    app = modulo.createNestApplication();
    // un solo puerto y en 127.0.0.1: si no, puede contestar otro programa (ver salon/huevos.spec.ts)
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    if (claveAntes === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = claveAntes;
  });
  beforeEach(() => { anotado.length = 0; activo = true; });

  // cada caso con un usuario distinto: el guardia se acuerda de la ficha un minuto
  let n = 0;
  const como = async (r: string, estaActivo = true) => {
    rol = r; activo = estaActivo; n += 1;
    return { id: `persona-${n}`, auth: `Bearer ${await app.get(JwtService).signAsync({ sub: `persona-${n}`, rol: r, roles: [r] })}` };
  };

  it.each(['dueno', 'cajero', 'administrativo', 'deposito', 'repartidor', 'op_salon', 'fiambreria'])('%s puede avisar que lo está usando', async (r) => {
    const { id, auth } = await como(r);
    await request(app.getHttpServer()).post('/conexiones/uso').set('Authorization', auth).send({ aparato: 'celular', pantalla: '/salon?pedido=1' }).expect(204);
    expect(anotado).toEqual([{ p_usuario: id, p_aparato: 'celular', p_uso: true, p_pantalla: '/salon' }]);
  });

  it('un cliente de la tienda no queda anotado', async () => {
    const { auth } = await como('cliente');
    await request(app.getHttpServer()).post('/conexiones/uso').set('Authorization', auth).send({ aparato: 'celular', pantalla: '/' }).expect(204);
    expect(anotado).toEqual([]);
  });

  it.each([['dueno', 200], ['gerente', 200], ['administrativo', 403], ['cajero', 403], ['deposito', 403], ['op_salon', 403], ['cliente', 403]])('%s mira la lista y los días: %i', async (r, estado) => {
    const { auth } = await como(r);
    await request(app.getHttpServer()).get('/conexiones').set('Authorization', auth).expect(estado);
    await request(app.getHttpServer()).get(`/conexiones/${ANA}`).set('Authorization', auth).expect(estado);
  });

  it('sin sesión no se entra a nada; un id inventado no rompe', async () => {
    await request(app.getHttpServer()).get('/conexiones').expect(401);
    await request(app.getHttpServer()).post('/conexiones/uso').send({ aparato: 'celular' }).expect(401);
    const { auth } = await como('dueno');
    await request(app.getHttpServer()).get('/conexiones/cualquiera').set('Authorization', auth).expect(404);
  });

  it('al renovar la sesión queda anotado que está abierto, sin contarlo como uso', async () => {
    const { id, auth } = await como('op_salon');
    await request(app.getHttpServer()).get('/auth/sesion-al-dia').set('Authorization', auth).set('x-odb-aparato', 'celular').expect(200);
    expect(anotado).toEqual([{ p_usuario: id, p_aparato: 'celular', p_uso: false, p_pantalla: null }]);
  });

  it('el dado de baja queda afuera y no figura conectado', async () => {
    const { auth } = await como('cajero', false);
    await request(app.getHttpServer()).get('/auth/sesion-al-dia').set('Authorization', auth).set('x-odb-aparato', 'computadora').expect(401);
    await request(app.getHttpServer()).post('/conexiones/uso').set('Authorization', auth).send({ aparato: 'computadora', pantalla: '/caja' }).expect(401);
    expect(anotado).toEqual([]);
  });
});
