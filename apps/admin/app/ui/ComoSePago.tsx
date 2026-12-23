'use client';

// «¿CÓMO SE PAGÓ?» (Leandro, 3/12/2026, Sumar mercadería por remito). Obligatorio: todavía no,
// efectivo de una caja abierta, lo pagó el dueño o transferencia u otro medio. El monto arranca
// en el total de los renglones; si pagaron otra cosa se cambia y se ve la diferencia.
// Lo usan «Sumar mercadería por remito» y «Pagar» un remito que quedó a pagar.
import { Campo, Entrada, Selector, unir, FOCO } from './kit';
import { fecha, pesos } from '../lib/formato';
import { conPuntos, montoEscrito, montoParaCampo } from '../lib/montos';

export type FormaDePago = 'a_pagar' | 'caja' | 'caja_dueno' | 'otro';
export type CajaAbierta = { sesionId: string; caja: string; sucursal: string | null; sucursalId: string | null; abrio: string | null; abiertaEn: string; propia: boolean; /** efectivo que hay (null = no se pudo saber) */ hay?: number | null };
export type OpcionesDePago = { cajas: CajaAbierta[]; cajaDueno: boolean; /** lo que se hace en ODB: sin costo ni pago (23/12/2026) */ produccionPropia?: { proveedores: string[]; skus: string[] } };
export type PagoElegido = { forma: FormaDePago | ''; montoTexto: string; montoTocado: boolean; sesionId: string; medio: string; nota: string };

export const PAGO_VACIO: PagoElegido = { forma: '', montoTexto: '', montoTocado: false, sesionId: '', medio: '', nota: '' };

// los mismos códigos del pago de una factura (lib/forma-pago.ts), sin el efectivo: ese sale de una caja
const MEDIOS: [string, string][] = [['transferencia', 'Transferencia'], ['mp', 'Mercado Pago'], ['cheque', 'Cheque'], ['otro', 'Otro']];

const FORMAS: { forma: FormaDePago; titulo: string; texto: string }[] = [
  { forma: 'a_pagar', titulo: 'Todavía no', texto: 'Queda a pagar. Se ve en Compras › Órdenes de pago hasta que se pague o llegue la factura.' },
  { forma: 'caja', titulo: 'Efectivo de una caja abierta', texto: 'Sale de la caja que elijas y entra en su arqueo.' },
  { forma: 'caja_dueno', titulo: 'Lo pagó el dueño', texto: 'Se anota la salida en la caja del dueño.' },
  { forma: 'otro', titulo: 'Transferencia u otro medio', texto: 'Queda anotado con qué se pagó. No toca ninguna caja.' },
];

/** El monto que vale: el escrito, o el total de los renglones si nadie lo tocó. */
export function montoDelPago(p: PagoElegido, total: number): number | null {
  if (!p.montoTocado) return total > 0 ? Math.round(total * 100) / 100 : null;
  return montoEscrito(p.montoTexto);
}

/** Lo que falta elegir, en castellano. Vacío = listo. */
export function faltaDelPago(p: PagoElegido, total: number, opciones: OpcionesDePago | null): string[] {
  if (!p.forma) return ['Elegí cómo se pagó'];
  const falta: string[] = [];
  if (!(Number(montoDelPago(p, total)) > 0)) falta.push(p.forma === 'a_pagar' ? 'Poné cuánto queda a pagar' : 'Poné cuánto se pagó');
  const caja = p.forma === 'caja' ? opciones?.cajas.find((c) => c.sesionId === p.sesionId) : undefined;
  if (p.forma === 'caja' && !caja) falta.push('Elegí de qué caja salió la plata');
  // la caja nunca queda en negativo (3/12/2026): la base lo frena igual, acá se avisa antes
  const monto = montoDelPago(p, total);
  if (caja && caja.hay != null && monto != null && monto > caja.hay) falta.push(`En la ${caja.caja} hay ${pesos(Math.max(caja.hay, 0))} en efectivo: no alcanza`);
  if (p.forma === 'caja_dueno' && !opciones?.cajaDueno) falta.push('La caja del dueño la usa solo quien la lleva');
  if (p.forma === 'otro' && !p.medio) falta.push('Elegí con qué se pagó');
  if (p.forma === 'otro' && p.medio === 'otro' && !p.nota.trim()) falta.push('Contá con qué se pagó');
  return falta;
}

/** Lo que va a la API. */
export function pagoParaEnviar(p: PagoElegido, total: number) {
  return {
    forma: p.forma, monto: montoDelPago(p, total),
    sesionId: p.forma === 'caja' ? p.sesionId : undefined,
    medio: p.forma === 'otro' ? p.medio : undefined,
    nota: p.forma === 'otro' && p.nota.trim() ? p.nota.trim() : undefined,
  };
}

export function ComoSePago({ valor, onCambiar, total, opciones, sinAPagar = false, sucursalId, totalEtiqueta = 'Total de los renglones', comparadoCon = 'el total de los renglones' }: {
  valor: PagoElegido;
  onCambiar: (p: PagoElegido) => void;
  total: number;
  /** null mientras se cargan */
  opciones: OpcionesDePago | null;
  /** Al pagar algo que ya quedó a pagar, «Todavía no» no va. */
  sinAPagar?: boolean;
  /** Las cajas de esta sucursal van primero. */
  sucursalId?: string;
  totalEtiqueta?: string;
  /** «que el total de los renglones», «que lo que quedó a pagar» */
  comparadoCon?: string;
}) {
  const cambiar = (x: Partial<PagoElegido>) => onCambiar({ ...valor, ...x });
  const monto = montoDelPago(valor, total);
  const diferencia = monto != null && total > 0 ? Math.round((monto - total) * 100) / 100 : 0;
  const cajas = [...(opciones?.cajas ?? [])].sort((a, b) => Number(b.sucursalId === sucursalId) - Number(a.sucursalId === sucursalId));
  const formas = FORMAS.filter((f) => !(sinAPagar && f.forma === 'a_pagar'));
  const nombreCaja = (c: CajaAbierta) => `${c.caja}${c.sucursal ? ` · ${c.sucursal}` : ''}${c.hay != null ? ` · hay ${pesos(Math.max(c.hay, 0))}` : ''} · ${c.propia ? 'la abriste vos' : `abrió ${c.abrio ?? 'otra persona'}`} el ${fecha(c.abiertaEn, 'corta')}`;
  const cajaElegida = valor.forma === 'caja' ? cajas.find((c) => c.sesionId === valor.sesionId) : undefined;
  const noAlcanza = cajaElegida?.hay != null && monto != null && monto > cajaElegida.hay;

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-base font-semibold text-tinta">¿Cómo se pagó?</legend>
      <div role="radiogroup" aria-label="Cómo se pagó" className="grid gap-2 sm:grid-cols-2">
        {formas.map((f) => {
          const elegida = valor.forma === f.forma;
          const apagada = f.forma === 'caja_dueno' && opciones != null && !opciones.cajaDueno;
          const sinCajas = f.forma === 'caja' && opciones != null && !opciones.cajas.length;
          return (
            <button
              key={f.forma}
              type="button"
              role="radio"
              aria-checked={elegida}
              disabled={apagada}
              onClick={() => cambiar({ forma: f.forma, sesionId: f.forma === 'caja' && cajas.length === 1 ? cajas[0].sesionId : valor.sesionId })}
              className={unir(
                'flex min-h-11 flex-col items-start gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                elegida ? 'border-marca bg-marca-suave' : 'border-black/15 bg-white hover:border-black/25',
                apagada && 'cursor-not-allowed bg-crema opacity-70 hover:border-black/15',
                FOCO,
              )}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-tinta">
                <span aria-hidden="true" className={unir('grid size-4 shrink-0 place-items-center rounded-full border', elegida ? 'border-marca' : 'border-black/30')}>
                  {elegida && <span className="size-2 rounded-full bg-marca" />}
                </span>
                {f.titulo}
              </span>
              <span className="text-xs text-tinta/70">
                {apagada ? 'La caja del dueño la usa solo quien la lleva.' : sinCajas ? 'No tenés ninguna caja abierta para usar.' : f.texto}
              </span>
            </button>
          );
        })}
      </div>

      {valor.forma === 'caja' && (
        cajas.length ? (
          <Campo etiqueta="¿De qué caja salió?" obligatorio
            error={noAlcanza ? `En la ${cajaElegida!.caja} hay ${pesos(Math.max(cajaElegida!.hay!, 0))} en efectivo: no alcanza para pagar ${pesos(monto!)}. Elegí otra caja u otra forma de pago.` : undefined}>
            <Selector vacio="Elegí la caja…" value={valor.sesionId} onChange={(e) => cambiar({ sesionId: e.target.value })}
              opciones={cajas.map((c) => ({ valor: c.sesionId, etiqueta: nombreCaja(c) }))} />
          </Campo>
        ) : (
          <p className="text-sm text-marca-hondo">No tenés ninguna caja abierta para usar. Abrila en Caja, o elegí otra forma de pago.</p>
        )
      )}

      {valor.forma === 'otro' && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-tinta">¿Con qué se pagó?</p>
          <div className="flex flex-wrap gap-2">
            {MEDIOS.map(([m, nombre]) => (
              <button key={m} type="button" aria-pressed={valor.medio === m} onClick={() => cambiar({ medio: m })}
                className={unir('relative inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-medium transition-colors before:absolute before:inset-x-0 before:-inset-y-1 sm:before:hidden',
                  valor.medio === m ? 'border-tinta bg-tinta text-white' : 'border-black/15 bg-white text-tinta/70 hover:border-black/25 hover:text-tinta', FOCO)}>
                {nombre}
              </button>
            ))}
          </div>
          <Campo etiqueta={valor.medio === 'otro' ? 'Contá con qué se pagó' : 'Nota (opcional)'} obligatorio={valor.medio === 'otro'}>
            <Entrada value={valor.nota} maxLength={200} onChange={(e) => cambiar({ nota: e.target.value })} />
          </Campo>
        </div>
      )}

      {valor.forma && (
        <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
          <div className="text-sm">
            <p className="text-tinta/70">{totalEtiqueta}</p>
            <p className="importe text-lg font-semibold text-tinta">{pesos(total, { decimales: true })}</p>
          </div>
          <Campo etiqueta={valor.forma === 'a_pagar' ? 'Queda a pagar' : 'Se pagó'} obligatorio>
            <Entrada
              inputMode="decimal"
              prefijo="$"
              value={valor.montoTocado ? valor.montoTexto : total > 0 ? montoParaCampo(total) : ''}
              onChange={(e) => cambiar({ montoTexto: conPuntos(e.target.value), montoTocado: true })}
              onFocus={(e) => e.target.select()}
            />
          </Campo>
          {diferencia !== 0 && (
            <p className="text-sm text-atencion sm:col-span-2">
              {diferencia < 0 ? `${pesos(-diferencia, { decimales: true })} menos` : `${pesos(diferencia, { decimales: true })} más`} que {comparadoCon}.
              {' '}
              <button type="button" onClick={() => cambiar({ montoTocado: false, montoTexto: '' })} className={unir('relative rounded-sm underline underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3', FOCO)}>
                Volver al total
              </button>
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
