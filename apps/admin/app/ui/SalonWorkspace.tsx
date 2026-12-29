'use client';

import { useState } from 'react';
import { Aviso, Boton, Pestanas } from './kit';
import { Armar } from './salon/Armar';
import { CocinaFiambreria } from './salon/CocinaFiambreria';
import { Stock } from './salon/Stock';
import { RecibirMercaderia } from './recepcion/RecibirMercaderia';
import { HuevosFiambreria, useHuevosPorRecibir } from './salon/Huevos';
import { ParaEntregarFiambreria, useParaEntregar } from './salon/ParaEntregar';
import { ParaOtroDia } from './salon/ParaOtroDia';
import { Armados } from './salon/Armados';
import { ProduccionSalon } from './salon/Produccion';
import type { PestanaSalon } from '../lib/permisos';
import type { Sucursal } from './salon/comun';

// SALÓN (op salón, 5/11/2026; rediseño del 17/11/2026: «pantalla digna»).
//  · Armar pedidos: para el op salón, los suyos (con la comanda en la mano, va
//    sumando al carro y se mide). Para los que mandan, la sala de control: qué
//    espera armador, quién arma qué y por dónde va, la mesa de retiro y la gente.
//    Fiambrería ve además «Para otro día» (21/12/2026): lo que se entrega más adelante, sin sonar hasta ese día.
//  · Para entregar (5/12/2026): fiambrería le da al cliente lo que armó; nunca cobra (lo cobra la caja).
//  · Armados (9/12/2026): lo que armó fiambrería en las últimas 24 h, 48 h o 7 días, retiros y envíos, y en qué quedó.
//  · Huevos (1/12/2026): fiambrería recibe los que le pasa administración y los divide.
//  · Producción (18/12/2026): las picadas y los sándwiches de miga que se hacen en ODB van
//    directo al stock, sin remito (Juan Pablo: «para que las chicas ingresen»).
//  · Stock y ubicación: dónde está cada producto; se carga por categoría.
//  · Puerta de depósito: se recibe con una foto o escaneando (1/12/2026). No suma al
//    stock: lo suma administración al cargar la factura.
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
  const conEntregar = pestanas.includes('entregar');
  const [paraEntregar, errorEntregar, recargarEntregar] = useParaEntregar(conEntregar);
  const cocina = conEntregar && !verTodos;
  return (
    <div className="space-y-5">
      <Pestanas<PestanaSalon>
        etiquetaAccesible="Secciones del salón"
        valor={vista}
        onCambiar={setVista}
        aLoAncho={!verTodos}
        opciones={[
          { valor: 'armar' as const, etiqueta: verTodos ? 'Armado de pedidos' : 'Armar pedidos', cuenta: pendientes },
          { valor: 'entregar' as const, etiqueta: 'Para entregar', cuenta: paraEntregar?.length || undefined },
          { valor: 'armados' as const, etiqueta: 'Armados' },
          { valor: 'huevos' as const, etiqueta: 'Huevos', cuenta: porRecibir || undefined },
          { valor: 'produccion' as const, etiqueta: 'Producción' },
          { valor: 'stock' as const, etiqueta: 'Stock y ubicación' },
          { valor: 'puerta' as const, etiqueta: 'Puerta de depósito' },
        ].filter((o) => pestanas.includes(o.valor))}
      />
      {conHuevos && porRecibir > 0 && vista !== 'huevos' && (
        <Aviso tono="atencion" titulo="Te pasaron huevos" accion={<Boton tamano="chico" variante="secundario" onClick={() => setVista('huevos')}>Ver</Boton>}>
          Contalos y tocá «Recibí».
        </Aviso>
      )}
      {/* fiambrería: el tablero Para hacer → Preparando → Listos (Leandro, 23/12/2026: «como mc donalds») */}
      {vista === 'armar' && cocina && (
        <CocinaFiambreria miId={miId} listos={paraEntregar} recargarListos={recargarEntregar} onCuenta={setPendientes} irAProduccion={() => setVista('produccion')} />
      )}
      {vista === 'armar' && !cocina && <Armar verTodos={verTodos} miId={miId} sucursales={sucursales} onCuenta={setPendientes} irAStock={pestanas.includes('stock') ? () => setVista('stock') : undefined} />}
      {/* el tablero ya la trae: puesta también acá, fiambrería veía cada pedido dos veces (29/12/2026) */}
      {vista === 'armar' && conEntregar && !cocina && <ParaOtroDia />}
      {vista === 'entregar' && <ParaEntregarFiambreria lista={paraEntregar} error={errorEntregar} recargar={recargarEntregar} />}
      {vista === 'armados' && <Armados />}
      {vista === 'huevos' && <HuevosFiambreria onPorRecibir={setPorRecibir} />}
      {vista === 'produccion' && <ProduccionSalon />}
      {vista === 'stock' && <Stock sucursalPropia={sucursalPropia} />}
      {vista === 'puerta' && <RecibirMercaderia proveedores={proveedores} sucursales={sucursales} sucursalPropia={sucursalPropia} />}
    </div>
  );
}
