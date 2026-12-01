import type { ReactNode } from 'react';
import { unir } from '../kit';

// EL PAQUETE GRÁFICO DE RECIBIR Y CONCILIAR (1/12/2026). La idea es una sola: lo que llegó y lo
// que se factura son las dos mitades del mismo talón. Cuando coinciden están unidas; cuando no,
// el sello del medio dice cuánto falta; sin factura, la mitad está vacía. Con los colores, la
// letra y las formas del kit (ui/kit/LEEME.md).

type PropsIcono = { className?: string };
const trazo = (d: string) => function Icono({ className = 'size-5' }: PropsIcono) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
};

export const IconoCaja = trazo('M3.5 8L12 3.5 20.5 8v8.5L12 21l-8.5-4.5zM3.5 8L12 12.5 20.5 8M12 12.5V21M7.7 5.8l8.6 4.5');
export const IconoPapel = trazo('M6 3h9l4 4v14l-2.2-1.4L14.6 21l-2.1-1.4L10.4 21l-2.2-1.4L6 21zM15 3v4h4M9.5 11h6M9.5 14.5h4');
export const IconoCamara = trazo('M4 8h3.2L9 5.5h6L16.8 8H20v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z');
export const IconoLector = trazo('M3 8V5h3M18 5h3v3M21 16v3h-3M6 19H3v-3M7 9v6M10 9v6M13 9v6M17 9v6');
export const IconoVolver = trazo('M10 6l-6 6 6 6M4.5 12H20');
export const IconoDeshacer = trazo('M8 5L4 9l4 4M4.5 9H14a5.5 5.5 0 010 11h-4');
export const IconoEditar = trazo('M4 20l1-4L16 5l3 3L8 19zM14 7l3 3');
export const IconoUnir = trazo('M9.5 14.5l5-5M8 11l-2.2 2.2a3.5 3.5 0 005 5L13 16M16 13l2.2-2.2a3.5 3.5 0 00-5-5L11 8');
export const IconoSumar = trazo('M12 5v14M5 12h14');
export const IconoQuitar = trazo('M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7M10.5 10.5v6M13.5 10.5v6');
export const IconoReloj = trazo('M12 21a9 9 0 100-18 9 9 0 000 18zM12 7.5V12l3 2');
export const IconoTilde = trazo('M5 12.5l4.5 4.5L19 7.5');
export const IconoCopiar = trazo('M9 9h11v11H9zM5 15H4V4h11v1');

/** El corte perforado entre dos partes de un talón, con sus dos muescas. */
export function Perforado({ vertical = false, fondo = 'bg-crema' }: { vertical?: boolean; fondo?: string }) {
  const muesca = unir('absolute size-3.5 rounded-full shadow-[inset_0_1px_2px_rgb(20_20_20/0.08)]', fondo);
  return vertical ? (
    <div aria-hidden="true" className="relative w-px self-stretch border-l border-dashed border-black/20">
      <span className={unir(muesca, '-left-[7px] -top-[7px]')} /><span className={unir(muesca, '-bottom-[7px] -left-[7px]')} />
    </div>
  ) : (
    <div aria-hidden="true" className="relative h-px border-t border-dashed border-black/20">
      <span className={unir(muesca, '-left-[7px] -top-[7px]')} /><span className={unir(muesca, '-right-[7px] -top-[7px]')} />
    </div>
  );
}

/** Un talón de una sola pieza: arriba de quién es, abajo lo que trae. */
export function Talon({ cabeza, children, className }: { cabeza: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={unir('overflow-hidden rounded-2xl bg-white shadow-tarjeta', className)}>
      <div className="px-4 py-3.5 sm:px-5">{cabeza}</div>
      <Perforado />
      <div>{children}</div>
    </section>
  );
}

export type EstadoTalon = 'unido' | 'diferencia' | 'espera' | 'propuesta';

const SELLOS: Record<EstadoTalon, { clase: string; icono: ReactNode }> = {
  unido: { clase: 'bg-ok text-white', icono: <IconoTilde className="size-5" /> },
  diferencia: { clase: 'bg-atencion text-white', icono: null },
  espera: { clase: 'bg-crema-hondo text-tinta/70', icono: <IconoReloj className="size-5" /> },
  propuesta: { clase: 'bg-tinta text-white', icono: <IconoUnir className="size-5" /> },
};

/** Las dos mitades: lo que llegó y el comprobante, con el sello que dice cómo están. */
export function TalonDoble({ estado, sello, llego, comprobante, vacio, fondo = 'bg-white', className }: {
  estado: EstadoTalon;
  /** «−2»: cuántos productos no coinciden */
  sello?: string;
  llego: ReactNode;
  comprobante: ReactNode | null;
  /** qué falta, si no hay comprobante */
  vacio?: ReactNode;
  fondo?: string;
  className?: string;
}) {
  const s = SELLOS[estado];
  return (
    <div className={unir('@container', className)}>
      <div className="relative grid grid-cols-1 rounded-xl border border-black/[0.08] bg-crema-claro @md:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]">
        <div className="min-w-0 px-4 pb-5 pt-3 @md:pb-3 @md:pr-7">{llego}</div>
        <div className="relative @md:contents">
          <div className="@md:hidden"><Perforado fondo={fondo} /></div>
          <div className="hidden @md:grid"><Perforado vertical fondo={fondo} /></div>
          <span className={unir('absolute left-1/2 top-0 grid h-9 min-w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full px-2 text-sm font-bold shadow-tarjeta ring-4 ring-crema-claro @md:top-1/2', s.clase)}>
            {sello ? <span className="importe">{sello}</span> : s.icono}
          </span>
        </div>
        <div className={unir('min-w-0 px-4 pb-3 pt-6 @md:pl-7 @md:pt-3', !comprobante && 'grid place-items-center text-center')}>
          {comprobante ?? <div className="w-full rounded-lg border border-dashed border-black/20 px-3 py-3 text-sm text-tinta/60">{vacio}</div>}
        </div>
      </div>
    </div>
  );
}

/** Un producto por tramo: de un vistazo, cuántos coinciden y cuántos no. */
export function TiraDeProductos({ tramos, className }: { tramos: { clave: string; tipo: 'igual' | 'falta' | 'sobra' | 'duda'; titulo: string }[]; className?: string }) {
  if (!tramos.length) return null;
  const color = { igual: 'bg-ok', falta: 'bg-marca', sobra: 'bg-atencion', duda: 'bg-tinta/25' };
  const n = (t: string) => tramos.filter((x) => x.tipo === t).length;
  const resumen = [[n('igual'), 'iguales'], [n('falta'), 'con faltante'], [n('sobra'), 'de más'], [n('duda'), 'sin reconocer']]
    .filter(([c]) => Number(c) > 0).map(([c, q]) => `${c} ${q}`).join(', ');
  return (
    <div role="img" aria-label={`Productos: ${resumen}`} className={unir('flex h-2 w-full gap-0.5', className)}>
      {tramos.slice(0, 60).map((t) => <span key={t.clave} title={t.titulo} className={unir('min-w-0.5 flex-1 rounded-full', color[t.tipo])} />)}
    </div>
  );
}
