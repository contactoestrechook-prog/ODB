'use client';

import { useState } from 'react';
import { dominioDe, enlacesDelTexto, renglonesClaros } from '../../lib/texto-claro';
import { FOCO, unir } from './clases';

type Props = {
  /** El texto como está guardado: acá se ordena. */
  texto?: string | null;
  /** Los renglones, si la API ya los mandó ordenados. */
  renglones?: string[] | null;
  /** Cuántos renglones se ven antes de «Ver todo». Sin esto, se ven todos. */
  max?: number;
  /** Adentro de otro renglón: de corrido, sin partir. */
  enLinea?: boolean;
  /** Lo que va adelante, en negrita: «Nota», «Motivo». */
  rotulo?: string;
  className?: string;
};

/**
 * Todo texto libre del panel se muestra con esto (Leandro, 1/12/2026: «no quiero más cosas así
 * en todo el sistema»): el largo va en renglones y sin enlaces crudos, números internos ni
 * errores de programa. La regla está en lib/texto-claro.ts, y apps/api/src/comun/
 * texto-claro-candado.spec.ts no deja publicar una pantalla que lo muestre crudo.
 * Lo que escribió un cliente en una charla NO pasa por acá: se ve tal cual.
 */
export function TextoClaro({ texto, renglones, max, enLinea = false, rotulo, className }: Props) {
  const [todo, setTodo] = useState(false);
  const lista = renglones ?? renglonesClaros(texto);
  const enlaces = renglones ? [] : enlacesDelTexto(texto);
  if (!lista.length && !enlaces.length) return null;

  const delante = rotulo ? <b className="font-semibold">{rotulo}: </b> : null;
  if (enLinea) return <span className={unir('break-words', className)}>{delante}{lista.join(' ')}</span>;

  // si lo que falta es un solo renglón, se muestra: «Ver todo» ocuparía lo mismo
  const corta = max != null && !todo && lista.length > max + 1;
  const aLaVista = corta ? lista.slice(0, max) : lista;
  return (
    <span className={unir('block min-w-0 space-y-1 break-words', className)}>
      {aLaVista.map((renglon, i) => <span key={i} className="block">{i === 0 && delante}{renglon}</span>)}
      {enlaces.map((e) => (
        <span key={e} className="block">
          <a href={e} target="_blank" rel="noreferrer" className={unir('font-semibold text-marca underline-offset-2 hover:underline', FOCO)}>Abrir {dominioDe(e)}</a>
        </span>
      ))}
      {max != null && lista.length > max + 1 && (
        <button type="button" aria-expanded={todo} onClick={() => setTodo((v) => !v)} className={unir('block py-1 text-left text-xs font-semibold text-marca underline-offset-2 hover:underline', FOCO)}>
          {todo ? 'Ver menos' : 'Ver todo'}
        </button>
      )}
    </span>
  );
}
