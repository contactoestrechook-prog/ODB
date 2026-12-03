'use client';

import { useCallback, useEffect, useState } from 'react';
import { numero } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import { conUnidad } from '../../lib/recibir';
import { Aviso, Boton, Cargando, Chips, Etiqueta, FOCO_ADENTRO, TextoClaro, unir, Vacio, type TonoEtiqueta } from '../kit';
import { cuandoFue, nombrePropio, recepciones, type RecepcionGuardada } from './datos';
import { IconoDeshacer, IconoEditar, Talon, TiraDeProductos } from './piezas';

// Lo que ya se recibió: se abre, se sigue cargando, se deshace y se vuelve a poner (1/12/2026).

type Filtro = 'espera' | 'cerrada' | 'deshecha';
const CUAL: Record<string, Filtro> = { espera_factura: 'espera', ingresado: 'cerrada', rechazado: 'deshecha', anulado: 'deshecha' };
const ESTADO: Record<string, [string, TonoEtiqueta]> = {
  espera_factura: ['En prebodega', 'atencion'], ingresado: ['En bodega', 'ok'], rechazado: ['Rechazada', 'error'], anulado: ['Deshecha', 'neutro'],
};

export function Recibidas({ vuelta, alSeguir, alDeshacer }: {
  /** cambia cuando hay que volver a pedir la lista */
  vuelta: number;
  alSeguir: (id: string) => void;
  alDeshacer: (id: string, nro: number) => Promise<boolean>;
}) {
  const [lista, setLista] = useState<RecepcionGuardada[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('espera');
  const cargar = useCallback(async () => {
    try { setLista(await recepciones.pedir<RecepcionGuardada[]>({ recurso: 'lista' })); setError(null); }
    catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar, vuelta]);

  const cuenta = (f: Filtro) => (lista ?? []).filter((r) => CUAL[r.estado] === f).length;
  const vistas = (lista ?? []).filter((r) => CUAL[r.estado] === filtro);
  return (
    <section className="space-y-3" aria-labelledby="lo-recibido">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="lo-recibido" className="text-lg font-semibold text-tinta">Lo que ya se recibió</h2>
        <span className="text-sm text-tinta/60">Últimos 30 días</span>
      </div>
      <Chips etiquetaAccesible="Estado" valor={filtro} onCambiar={setFiltro} desplazable opciones={[
        { valor: 'espera', etiqueta: 'En prebodega', cuenta: cuenta('espera') },
        { valor: 'cerrada', etiqueta: 'En bodega', cuenta: cuenta('cerrada') },
        { valor: 'deshecha', etiqueta: 'Deshechas', cuenta: cuenta('deshecha') },
      ]} />
      {error && <Aviso tono="error" accion={<Boton tamano="chico" variante="secundario" onClick={cargar}>Reintentar</Boton>}>{error}</Aviso>}
      {!lista && !error && <Cargando bloque />}
      {lista && vistas.length === 0 && (
        <Vacio titulo={filtro === 'espera' ? 'No hay nada en prebodega' : filtro === 'cerrada' ? 'Todavía no pasó nada a bodega' : 'No hay recepciones deshechas'}
          texto={filtro === 'espera' ? 'Lo que recibas queda acá hasta que administración registre la factura. Mientras tanto, lo podés abrir y corregir.' : undefined} />
      )}
      <div className="grid gap-3 @3xl:grid-cols-2">
        {vistas.map((r) => {
          const [texto, tono] = ESTADO[r.estado] ?? ['Sin estado', 'neutro'];
          return (
            <Talon key={r.id} cabeza={
              <div>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 break-words text-base font-semibold text-tinta">{r.proveedor?.nombre ?? 'Proveedor'}</p>
                  <Etiqueta tono={tono} punto className="shrink-0">{texto}</Etiqueta>
                </div>
                <p className="break-words text-sm text-tinta/70">Remito o factura {r.comprobante}</p>
                <p className="text-xs text-tinta/60">#{r.numero} · {r.quien ? nombrePropio(r.quien) : 'Sin nombre'}, {cuandoFue(r.creadoEn)}</p>
                <TiraDeProductos className="mt-3" tramos={[
                  ...r.items.map((i, k) => ({
                    clave: `${i.sku ?? 'i'}-${k}`,
                    tipo: i.papel == null || Math.abs(i.cantidad - i.papel) <= 0.0005 ? 'igual' as const : i.cantidad < i.papel ? 'falta' as const : 'sobra' as const,
                    titulo: `${i.nombre}: ${numero(i.cantidad, 3)}`,
                  })),
                  ...r.sinResolver.map((s) => ({ clave: s.id, tipo: 'duda' as const, titulo: `${s.descripcion}: sin reconocer` })),
                ]} />
              </div>
            }>
              <details className="group">
                <summary className={unir('flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-medium text-tinta hover:bg-crema-claro sm:px-5 [&::-webkit-details-marker]:hidden', FOCO_ADENTRO)}>
                  {cuantos(r.items.length + r.sinResolver.length, 'producto')}
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-tinta/60 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                </summary>
                <ul className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
                  {r.items.map((i, k) => (
                    <li key={`${i.sku ?? 'i'}-${k}`} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm sm:px-5">
                      <span className="min-w-0 break-words text-tinta">{i.nombre}{i.papel != null && Math.abs(i.papel - i.cantidad) > 0.0005 && <span className="block text-xs text-atencion">El papel dice {numero(i.papel, 3)}</span>}</span>
                      <span className="importe shrink-0 font-semibold text-tinta">{conUnidad(i.cantidad, i.unidad)}</span>
                    </li>
                  ))}
                  {r.sinResolver.map((s) => (
                    <li key={s.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm sm:px-5">
                      <span className="min-w-0 break-words text-tinta">{s.descripcion}<span className="block text-xs text-tinta/60">Lo ve administración</span></span>
                      <span className="importe shrink-0 font-semibold text-tinta">{conUnidad(s.cantidad, s.unidad)}</span>
                    </li>
                  ))}
                </ul>
              </details>
              {(r.notas || r.motivo || r.cerradaCon || r.cerradaPorRemito) && (
                <div className="space-y-1 border-t border-black/[0.06] px-4 py-2.5 text-sm text-tinta/70 sm:px-5">
                  {r.cerradaCon && <p>Pasó a bodega con la factura {r.cerradaCon}</p>}
                  {!r.cerradaCon && r.cerradaPorRemito && <p>Pasó a bodega con el remito, sin factura</p>}
                  <TextoClaro rotulo="Nota" texto={r.notas} />
                  <TextoClaro rotulo="Por qué" texto={r.motivo} />
                </div>
              )}
              {(r.sePuedeCorregir || r.estado === 'anulado') && (
                <div className="flex flex-wrap gap-2 border-t border-black/[0.06] px-4 py-3 sm:px-5">
                  {r.sePuedeCorregir && <>
                    <Boton tamano="chico" variante="secundario" onClick={() => alSeguir(r.id)} icono={<IconoEditar className="size-4" />}>Seguir cargando o corregir</Boton>
                    <Boton tamano="chico" variante="fantasma" onClick={() => alDeshacer(r.id, r.numero)} icono={<IconoDeshacer className="size-4" />}>Deshacer</Boton>
                  </>}
                  {r.estado === 'anulado' && <Boton tamano="chico" variante="secundario" onClick={async () => {
                    try { await recepciones.hacer({ accion: 'recuperar', id: r.id }); setFiltro('espera'); await cargar(); } catch (e: any) { setError(e.message); }
                  }}>Volver a ponerla</Boton>}
                </div>
              )}
            </Talon>
          );
        })}
      </div>
    </section>
  );
}
