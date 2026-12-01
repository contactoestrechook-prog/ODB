'use client';

import { useState } from 'react';
import { Aviso, Boton, Etiqueta, Pestanas } from './kit';
import { Armar } from './salon/Armar';
import { Stock } from './salon/Stock';
import { Puerta } from './salon/Puerta';
import { HuevosFiambreria, useHuevosPorRecibir } from './salon/Huevos';
import type { PestanaSalon } from '../lib/permisos';
import type { Sucursal } from './salon/comun';

// SALÓN (op salón, 5/11/2026; rediseño del 17/11/2026: «pantalla digna»).
//  · Armar pedidos: para el op salón, los suyos (con la comanda en la mano, va
//    sumando al carro y se mide). Para los que mandan, la sala de control: qué
//    espera armador, quién arma qué y por dónde va, la mesa de retiro y la gente.
//  · Huevos (1/12/2026): fiambrería recibe los que le pasa administración y los divide.
//  · Stock y ubicación: dónde está cada producto; se carga por categoría.
//  · Puerta de depósito: lo que baja con remito espera la factura; no suma al
//    stock hasta que administración lo confirma.
// Las piezas están en ./salon/.

export function SalonWorkspace({ pestanas, proveedores, sucursales, sucursalPropia, verTodos, miId = null }: {
  /** las que le tocan según sus roles (lib/permisos › pestanasDelSalon) */
  pestanas: PestanaSalon[];
  proveedores: { id: string; nombre: string }[];
  sucursales: Sucursal[];
  sucursalPropia: string | null;
  /** dueño, gerente, depósito, caja: ven los pedidos de todos */
  verTodos: boolean;
  /** quién entró: lo que tiene asignado se le abre solo aunque vea los de todos */
  miId?: string | null;
}) {
  const [vista, setVista] = useState<PestanaSalon>('armar');
  const [pendientes, setPendientes] = useState<number | undefined>(undefined);
  // con la pestaña abierta, la cuenta sale de ahí y no se pide dos veces
  const conHuevos = pestanas.includes('huevos');
  const [porRecibir, setPorRecibir] = useHuevosPorRecibir(conHuevos && vista !== 'huevos');
  return (
    <div className="space-y-5">
      <Pestanas<PestanaSalon>
        etiquetaAccesible="Secciones del salón"
        valor={vista}
        onCambiar={setVista}
        aLoAncho={!verTodos}
        opciones={[
          { valor: 'armar' as const, etiqueta: verTodos ? 'Armado de pedidos' : 'Armar pedidos', cuenta: pendientes },
          { valor: 'huevos' as const, etiqueta: 'Huevos', cuenta: porRecibir || undefined },
          { valor: 'stock' as const, etiqueta: 'Stock y ubicación' },
          { valor: 'puerta' as const, etiqueta: 'Puerta de depósito' },
        ].filter((o) => pestanas.includes(o.valor))}
      />
      {conHuevos && porRecibir > 0 && vista !== 'huevos' && (
        <Aviso tono="atencion" titulo="Te pasaron huevos" accion={<Boton tamano="chico" variante="secundario" onClick={() => setVista('huevos')}>Ver</Boton>}>
          Contalos y tocá «Recibí».
        </Aviso>
      )}
      {vista === 'armar' && <Armar verTodos={verTodos} miId={miId} sucursales={sucursales} onCuenta={setPendientes} irAStock={pestanas.includes('stock') ? () => setVista('stock') : undefined} />}
      {vista === 'huevos' && <HuevosFiambreria onPorRecibir={setPorRecibir} />}
      {vista === 'stock' && <Stock sucursalPropia={sucursalPropia} />}
      {vista === 'puerta' && <Puerta proveedores={proveedores} sucursales={sucursales} sucursalPropia={sucursalPropia} />}
    </div>
  );
}

// También lo usa Compras › Puerta de depósito (PuertaDepositoAdmin).
export function EstadoIngreso({ estado }: { estado: string }) {
  if (estado === 'ingresado') return <Etiqueta tono="ok">En stock</Etiqueta>;
  if (estado === 'rechazado') return <Etiqueta tono="error">Rechazado</Etiqueta>;
  return <Etiqueta tono="atencion" punto>Espera factura</Etiqueta>;
}
