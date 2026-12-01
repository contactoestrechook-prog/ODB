'use client';

import { useEffect, useState } from 'react';
import { numero } from '../../lib/formato';
import { cantidadEscrita } from '../../lib/rafaga-lector';
import { conProducto, elegirProducto, faltaEn, paraGuardar, seguirGuardada, type Renglon } from '../../lib/recibir';
import { Aviso, Boton, Campo, Cargando, Entrada, Etiqueta, FOCO, Modal, unir } from '../kit';
import { nuevaClave, recepciones, YaCargada, type RecepcionGuardada } from './datos';
import { IconoQuitar } from './piezas';
import { BuscarProducto } from './Producto';

/**
 * Corregir lo que se contó, sin salir de donde se está (la carga de la factura o la lista de
 * pendientes). Queda escrito quién lo cambió y qué decía antes. No mueve stock (1/12/2026).
 */
export function EditarRecepcion({ id, alCerrar, alGuardar }: { id: string; alCerrar: () => void; alGuardar: () => void }) {
  const [r, setR] = useState<RecepcionGuardada | null>(null);
  const [comprobante, setComprobante] = useState('');
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    let vivo = true;
    recepciones.pedir<RecepcionGuardada>({ recurso: 'una', id })
      .then((x) => { if (vivo) { setR(x); setComprobante(x.comprobante); setRenglones(seguirGuardada([], x)); } })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [id]);

  const cambiar = (clave: string, x: Partial<Renglon>) => setRenglones((l) => l.map((y) => (y.clave === clave ? { ...y, ...x } : y)));
  const incompletos = renglones.filter((x) => faltaEn(x)).length;

  async function guardar() {
    if (!r) return;
    setGuardando(true); setError(null);
    try {
      await recepciones.hacer({
        accion: 'guardar',
        datos: {
          id: r.id, forma: r.forma ?? 'escaneo', lecturaId: r.lecturaId ?? undefined, proveedorId: r.proveedor?.id, sucursalId: r.sucursal?.id,
          numero: comprobante, notas: r.notas ?? undefined, ...paraGuardar(renglones),
        },
      });
      alGuardar();
    } catch (e: any) {
      setError(e instanceof YaCargada ? `Ese número ya está en la recepción #${e.previa.numero} de este proveedor.` : e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal abierto onCerrar={alCerrar} ancho="ancho" bloquearCierre={guardando} cerrarAlTocarAfuera={false}
      titulo={r ? `Corregir la recepción #${r.numero}` : 'Corregir la recepción'} descripcion={r?.proveedor?.nombre}
      pie={<>
        <Boton variante="secundario" onClick={alCerrar} disabled={guardando}>Volver sin cambiar</Boton>
        <Boton onClick={guardar} cargando={guardando} disabled={!r || !r.sePuedeCorregir || !renglones.length || incompletos > 0 || !comprobante.trim()}>Guardar los cambios</Boton>
      </>}>
      {error && <Aviso tono="error" className="mb-3">{error}</Aviso>}
      {!r ? (!error && <Cargando bloque />) : !r.sePuedeCorregir ? (
        <Aviso tono="atencion">Ya está cerrada con su comprobante. Para corregirla, primero deshacé el cruce.</Aviso>
      ) : (
        <div className="space-y-4">
          <Campo etiqueta="N.º del remito o la factura" obligatorio>
            <Entrada value={comprobante} onChange={(e) => setComprobante(e.target.value)} maxLength={60} autoComplete="off" />
          </Campo>
          <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
            {renglones.map((x) => (
              <li key={x.clave} className="space-y-2 px-3 py-2.5">
                <div className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-tinta">{x.nombre}</p>
                    <div className="mt-0.5 flex flex-wrap gap-1 empty:hidden">
                      {!x.sku && <Etiqueta tono="atencion">Sin reconocer</Etiqueta>}
                      {x.papel != null && <Etiqueta tono="neutro">El papel dice {numero(x.papel, 3)}</Etiqueta>}
                      {x.antes != null && cantidadEscrita(x.cantidad) !== x.antes && <Etiqueta tono="neutro">Antes decía {numero(x.antes, 3)}</Etiqueta>}
                    </div>
                    {x.aviso && <p className="mt-1 text-xs text-atencion">{x.aviso}</p>}
                  </div>
                  <Entrada value={x.cantidad} onChange={(e) => cambiar(x.clave, { cantidad: e.target.value })} inputMode="decimal" autoComplete="off" sufijo={x.unidad === 'kg' ? 'kg' : undefined}
                    invalido={cantidadEscrita(x.cantidad) == null} aria-label={`Cantidad de ${x.nombre}`} className="text-right font-semibold" />
                  <button type="button" onClick={() => setRenglones((l) => l.filter((y) => y.clave !== x.clave))} aria-label={`Quitar ${x.nombre}`} title="Quitar" className={unir('grid size-11 place-items-center rounded-full text-tinta/60 hover:bg-marca-suave hover:text-marca-hondo sm:size-9', FOCO)}><IconoQuitar className="size-4" /></button>
                </div>
                {!x.sku && <BuscarProducto etiqueta={`Qué producto es ${x.nombre}`} ayuda="¿Qué producto es?" alElegir={(p) => setRenglones((l) => elegirProducto(l, x.clave, p))} />}
              </li>
            ))}
          </ul>
          <div>
            <p className="mb-1 text-sm font-semibold text-tinta">Agregar un producto que faltó</p>
            <BuscarProducto etiqueta="Agregar un producto que faltó" alElegir={(p) => setRenglones((l) => {
              const n = conProducto(l, p, nuevaClave());
              return n.yaEstaba ? l : [...n.renglones.slice(1), n.renglones[0]];
            })} />
          </div>
          {incompletos > 0 && <p className="text-sm text-atencion">Falta completar la cantidad de {incompletos === 1 ? 'un producto' : `${incompletos} productos`}.</p>}
        </div>
      )}
    </Modal>
  );
}
