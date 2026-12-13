// LO QUE TIENE QUE SABER QUIEN ARMA (Leandro, 5/12/2026: «Cuando la comanda le baja a la parte de
// fiambrería, como para armar una picada, tiene que decir quién retira, la forma de pago y el
// domicilio, si es que hay que enviarlo… Si ya está pago o la forma de pago»). La ficha la arma la
// API (apps/api/src/pedidos/ficha-armado.ts); acá se muestra igual en la ventana de fiambrería y en
// la pantalla del armado: cada dato en su renglón, con su rótulo.
// (13/12/2026, Leandro: «necesito que les aparezca el nombre del cliente y además el número de
// teléfono») el nombre y el teléfono van siempre juntos; si no dijo su nombre, «sin nombre» con el
// teléfono al lado (antes iba el teléfono solo, como si fuera el nombre); y si retira otra persona,
// el cliente como figura en su ficha va en su propio renglón.

import { FOCO, ROTULO, unir } from './kit';

export type Ficha = {
  rotuloQuien: 'Retira' | 'Recibe';
  quien: string;
  telefono: string | null;
  /** el cliente como figura en su ficha, cuando quien retira o recibe es otro nombre */
  cliente?: string | null;
  entrega: string;
  pago: string;
  pagado: boolean;
  notas: string | null;
};

export function FichaDelPedido({ ficha, className }: { ficha: Ficha | null | undefined; className?: string }) {
  if (!ficha) return null;
  const tel = String(ficha.telefono ?? '').replace(/\D/g, '');
  return (
    <dl className={unir('grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm', className)}>
      <dt className={unir(ROTULO, 'pt-0.5')}>{ficha.rotuloQuien}</dt>
      <dd className={unir('min-w-0 break-words font-semibold', ficha.quien === 'sin nombre' ? 'text-marca-hondo' : 'text-tinta')}>
        {ficha.quien === 'sin nombre' ? 'Sin nombre' : ficha.quien}
        {ficha.telefono && (
          <>
            <span className="font-normal text-tinta/60"> · </span>
            <a href={`tel:${tel.length === 10 ? `+549${tel}` : `+${tel}`}`} className={unir('importe font-normal text-tinta underline underline-offset-2', FOCO)}>{ficha.telefono}</a>
          </>
        )}
      </dd>
      {ficha.cliente && (
        <>
          <dt className={unir(ROTULO, 'pt-0.5')}>Cliente</dt>
          <dd className="min-w-0 break-words text-tinta">{ficha.cliente}</dd>
        </>
      )}
      <dt className={unir(ROTULO, 'pt-0.5')}>Entrega</dt>
      <dd className="min-w-0 break-words text-tinta">{ficha.entrega}</dd>
      <dt className={unir(ROTULO, 'pt-0.5')}>Pago</dt>
      <dd className={unir('min-w-0 break-words font-semibold', ficha.pagado ? 'text-ok' : 'text-marca-hondo')}>{ficha.pago}</dd>
    </dl>
  );
}
