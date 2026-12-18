'use client';

import { useState } from 'react';
import { numero } from '../../lib/formato';
import { Boton, FOCO, unir } from '../kit';

// El renglón con − y + que usan Huevos (1/12/2026) y Producción (18/12/2026). Se usa en la
// compu de fiambrería y en el celular: la cantidad se toca con + y − o se escribe, y se
// anota con Enter.

/**
 * Un renglón: qué es, la cantidad y cuánto es en total. La cantidad se toca con + y − o se
 * escribe (fiambrería y administración lo usan en la compu). El nombre nunca se aplasta: si
 * no entra todo, los botones bajan.
 */
export function Contador({ etiqueta, ayuda, valor, paso = 1, maximo = 999, total, onCambiar }: {
  etiqueta: string; ayuda?: string; valor: number; paso?: number; maximo?: number;
  /** a la derecha, si hay lugar: «60 huevos» */
  total?: string;
  onCambiar: (n: number) => void;
}) {
  // lo que se está escribiendo («1,» todavía no es un número). Solo se muestra si es la
  // cantidad de verdad: al anotar con Enter vuelve a cero aunque el campo siga elegido
  const [texto, setTexto] = useState<string | null>(null);
  const aNumero = (v: string) => Number(v.replace(',', '.') || 0);
  const sirve = paso < 1 ? /^\d{0,3}([.,]5?)?$/ : /^\d{0,4}$/;
  const escribir = (v: string) => {
    if (!sirve.test(v)) return;
    const n = aNumero(v);
    setTexto(n > maximo ? String(maximo) : v);
    onCambiar(Math.min(n, maximo));
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2" role="group" aria-label={etiqueta}>
      <div className="min-w-28 flex-1">
        <p className="text-sm font-semibold text-tinta">{etiqueta}</p>
        {ayuda && <p className="text-xs text-tinta/60">{ayuda}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" disabled={valor <= 0} onClick={() => { setTexto(null); onCambiar(Math.max(0, valor - paso)); }} aria-label={`Menos ${etiqueta.toLowerCase()}`}>−</Boton>
        <input
          aria-label={etiqueta}
          inputMode={paso < 1 ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={texto != null && aNumero(texto) === valor ? texto : numero(valor, 1)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => escribir(e.target.value)}
          onBlur={() => setTexto(null)}
          className={unir('importe h-11 w-16 rounded-xl border border-black/15 bg-crema-claro text-center text-lg font-semibold text-tinta sm:h-10', FOCO)}
        />
        <Boton variante="secundario" className="min-w-11 text-lg leading-none" disabled={valor >= maximo} onClick={() => { setTexto(null); onCambiar(Math.min(maximo, valor + paso)); }} aria-label={`Más ${etiqueta.toLowerCase()}`}>+</Boton>
      </div>
      {total != null && <p className="importe hidden w-24 shrink-0 text-right text-sm text-tinta/70 @lg:block">{total}</p>}
    </div>
  );
}
