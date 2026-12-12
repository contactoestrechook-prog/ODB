'use client';

// VENCIMIENTO DE LA MERCADERÍA QUE ENTRA (12/12/2026). Leandro, con la pantalla «Sumar mercadería por
// remito»: «más allá que le tire calendario, que le tire 15 días, 30 días, 45 días, 60 días, 90 días,
// ya establecido con botones para tocar, que sea mucho más práctico». Juan Pablo, el mismo día: «lo de
// vencimiento poder poner días o fecha». Un toque pone la fecha (hoy + N días); el calendario sigue
// para una fecha exacta. Se guarda siempre la fecha: con ella nace el lote para la vigilancia.
// (No es VencimientoPlazo: ese es el plazo de pago de una factura, cuenta desde la emisión.)
import type { ReactNode } from 'react';
import { unir, FOCO } from './kit';
import { sumarDias, diasEntre } from './VencimientoPlazo';

export const PLAZOS_VENCE = [15, 30, 45, 60, 90] as const;

/** Hoy en Canning, AAAA-MM-DD (no la hora de la compu). */
export function hoyEnCanning(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}

const esIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** «en 30 días», «hoy», «venció hace 3 días»: cómo queda la fecha elegida, contada desde hoy. */
export function cuandoVence(valor: string, hoy = hoyEnCanning()): string | null {
  if (!esIso(valor)) return null;
  const d = diasEntre(hoy, valor);
  if (d === 0) return 'vence hoy';
  if (d < 0) return `ojo: venció hace ${-d} día${d === -1 ? '' : 's'}`;
  return `vence en ${d} día${d === 1 ? '' : 's'}`;
}

type Props = {
  /** AAAA-MM-DD o vacío (sin vencimiento). */
  valor: string;
  onCambiar: (fecha: string) => void;
  /** El producto, para los lectores de pantalla. */
  nombre: string;
  /** Las clases del campo de la fila de cada pantalla (así se ve igual que sus vecinos). */
  campoClassName: string;
  rotulo?: ReactNode;
};

export function VenceMercaderia({ valor, onCambiar, nombre, campoClassName, rotulo }: Props) {
  const hoy = hoyEnCanning();
  const nota = cuandoVence(valor, hoy);
  const vencido = esIso(valor) && diasEntre(hoy, valor) < 0;
  return (
    <div className="min-w-0">
      {rotulo}
      <input type="date" value={valor} onChange={(e) => onCambiar(e.target.value)} aria-label={`Vencimiento de ${nombre} (opcional)`}
        className={unir(campoClassName, 'text-left', vencido && 'border-marca text-marca-hondo')} />
      <div role="group" aria-label={`Vence en (días) · ${nombre}`} className="mt-1 flex flex-wrap items-center gap-1">
        {PLAZOS_VENCE.map((n) => {
          const fecha = sumarDias(hoy, n);
          const activo = valor === fecha;
          return (
            <button key={n} type="button" aria-pressed={activo} title={`Vence en ${n} días`}
              onClick={() => onCambiar(activo ? '' : fecha)}
              className={unir('min-h-9 min-w-9 rounded-full border px-1.5 text-xs font-medium tabular-nums transition-colors md:min-h-7 md:min-w-7', FOCO,
                activo ? 'border-tinta bg-tinta text-white' : 'border-black/10 bg-white text-tinta/70 hover:border-black/25 hover:text-tinta')}>
              {n}
            </button>
          );
        })}
      </div>
      <p className={unir('mt-0.5 text-xs', vencido ? 'font-medium text-marca-hondo' : 'text-tinta/60')}>{nota ?? 'días desde hoy, o la fecha'}</p>
    </div>
  );
}
