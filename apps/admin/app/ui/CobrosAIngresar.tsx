'use client';

import { useCallback, useEffect, useState } from 'react';
import { fechaHora, pesos as pesosFmt } from '../lib/formato';
import { Aviso, Boton, Chips, Etiqueta, Tarjeta, TarjetaCabecera, TarjetaCuerpo, clasesBoton, unir, useConfirmar } from './kit';

// Bandeja del dueño: los pagos a cuenta que tomaron los cajeros y todavía no
// bajaron la deuda. Los mira contra la caja o el posnet y los aprueba — recién
// ahí se aplica el pago a la cuenta corriente del cliente.
//
// 30/11/2026 (Leandro, por Juan Pablo: «no entiende nada… súper desprolijo todo el texto,
// escrito todo junto»): cada cobro muestra primero la cuenta (cuánto debe, cuánto paga, cómo
// queda), avisa si aprobarlo le deja plata a favor, y la nota va abajo, una oración por
// renglón. El comprobante es un botón. Lo de antes, que venía todo en la nota, llega ya
// ordenado desde la API (clientes/cobro-para-mostrar.ts).
const MEDIO: Record<string, string> = { transferencia: 'Transferencia', efectivo: 'Efectivo', tarjeta: 'Tarjeta', mercadopago: 'Mercado Pago', cheque: 'Cheque' };
const medioDe = (m: string) => MEDIO[m] ?? (m ? m.charAt(0).toUpperCase() + m.slice(1) : 'Sin medio');
const pesos = (n: number) => pesosFmt(Number(n) || 0);
const fecha = (s: string) => fechaHora(s);

type Cobro = {
  id: string; monto: number | string; medio: string; cargada_en: string; respuesta?: string | null;
  porWhatsapp?: boolean; de?: string | null; telefono?: string | null; detalle?: string[]; comprobanteUrl?: string | null;
  cliente?: { nombre?: string | null; razon_social?: string | null; saldo_cta_cte?: number | string | null; cta_cte_habilitada?: boolean | null } | null;
  cargador?: { nombre?: string | null } | null; aprobador?: { nombre?: string | null } | null;
};
const nombreDe = (c: Cobro) => c.cliente?.razon_social || c.cliente?.nombre || '—';
const cuentaDe = (c: Cobro) => {
  const debe = Number(c.cliente?.saldo_cta_cte) || 0;
  return { debe, queda: Math.round((debe - (Number(c.monto) || 0)) * 100) / 100 };
};

/** Un número de la cuenta, con su rótulo arriba. */
function Dato({ rotulo, valor, tono = 'normal' }: { rotulo: string; valor: string; tono?: 'normal' | 'ok' | 'atencion' }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-0.5 px-3 py-2">
      <dt className="text-xs text-tinta/60">{rotulo}</dt>
      <dd className={unir('importe break-words text-base font-semibold', tono === 'ok' ? 'text-ok' : tono === 'atencion' ? 'text-atencion' : 'text-tinta')}>{valor}</dd>
    </div>
  );
}

function CuentaDelCobro({ c }: { c: Cobro }) {
  const { debe, queda } = cuentaDe(c);
  const sinCuenta = c.cliente?.cta_cte_habilitada === false;
  return (
    <>
      <dl className="grid grid-cols-3 divide-x divide-black/[0.06] rounded-xl bg-crema-claro">
        <Dato rotulo={debe < 0 ? 'A favor hoy' : 'Debe hoy'} valor={pesos(Math.abs(debe))} />
        <Dato rotulo="Paga" valor={pesos(Number(c.monto))} />
        <Dato rotulo={queda < 0 ? 'Queda a favor' : 'Queda debiendo'} valor={pesos(Math.abs(queda))} tono={queda < 0 ? 'atencion' : 'ok'} />
      </dl>
      {sinCuenta ? (
        <Aviso tono="atencion">
          No tiene cuenta corriente: no hay deuda que bajar. Si es el pago de un pedido, rechazalo acá y cobralo con el pedido.
        </Aviso>
      ) : queda < 0 && (
        <Aviso tono="atencion">
          Paga más de lo que debe: si lo aprobás, le quedan {pesos(-queda)} a favor.
        </Aviso>
      )}
    </>
  );
}

export function CobrosAIngresar({ esDueno }: { esDueno: boolean }) {
  const [items, setItems] = useState<Cobro[]>([]);
  const [vista, setVista] = useState<'pendiente' | 'aprobada' | 'rechazada'>('pendiente');
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const { confirmar, pedirTexto, dialogo } = useConfirmar();

  const cargar = useCallback(async (estado: string) => {
    try {
      const r = await fetch(`/api/cobranzas?estado=${estado}`);
      if (r.ok) setItems(await r.json());
    } catch { /* se reintenta al cambiar de pestaña */ }
  }, []);

  useEffect(() => { cargar(vista); }, [vista, cargar]);

  const resolver = async (c: Cobro, accion: 'aprobar' | 'rechazar') => {
    if (trabajando) return;
    const id: string = c.id;
    // aprobar más de lo que debe le deja plata a favor: que se decida sabiendo
    const aFavor = -cuentaDe(c).queda;
    if (accion === 'aprobar' && aFavor > 0 && !(await confirmar({
      titulo: `Va a quedar con ${pesos(aFavor)} a favor`,
      texto: `${nombreDe(c)} ${cuentaDe(c).debe > 0 ? `debe ${pesos(cuentaDe(c).debe)}` : 'no debe nada'} y este pago es de ${pesos(Number(c.monto))}. Si es el pago de un pedido, no lo apruebes acá.`,
      variante: 'ok',
      textoConfirmar: 'Aprobar igual',
    }))) return;
    const respuesta =
      accion === 'rechazar'
        ? ((await pedirTexto({
            titulo: 'Rechazar el cobro',
            textoConfirmar: 'Rechazar',
            variante: 'peligro',
            campo: { etiqueta: 'Motivo del rechazo (le llega a quien lo cargó)', multilinea: true },
          })) ?? undefined)
        : undefined;
    if (accion === 'rechazar' && respuesta === undefined) return;
    setTrabajando(id);
    setAviso('');
    try {
      const r = await fetch('/api/cobranzas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion, id, respuesta }),
      });
      const d = await r.json();
      if (!r.ok) { setAviso(d?.message ?? 'No se pudo resolver'); return; }
      if (accion === 'aprobar' && d?.saldoNuevo != null) {
        setAviso(`Aplicado. El cliente queda con saldo ${pesos(d.saldoNuevo)}.`);
      }
      cargar(vista);
    } finally {
      setTrabajando(null);
    }
  };

  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera
        titulo="Cobros a ingresar"
        sub="Pagos de cuentas corrientes. La deuda baja recién cuando lo aprobás: antes fijate que la plata haya entrado."
      />
      <TarjetaCuerpo className="space-y-3">
        <Chips
          etiquetaAccesible="Estado de los cobros"
          valor={vista}
          onCambiar={setVista}
          opciones={[
            { valor: 'pendiente', etiqueta: 'Pendientes' },
            { valor: 'aprobada', etiqueta: 'Aplicados' },
            { valor: 'rechazada', etiqueta: 'Rechazados' },
          ]}
        />

        {aviso && <Aviso tono={aviso.startsWith('Aplicado') ? 'ok' : 'error'}>{aviso}</Aviso>}

        {items.length === 0 ? (
          <p className="py-2 text-sm text-tinta/60">Nada {vista === 'pendiente' ? 'pendiente' : `en ${vista}s`}.</p>
        ) : (
          <div className="divide-y divide-black/[0.06] rounded-xl border border-black/[0.06]">
            {items.map((c) => (
              <article key={c.id} className="space-y-3 px-4 py-4">
                <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <h3 className="min-w-0 break-words text-base font-semibold text-tinta">{nombreDe(c)}</h3>
                    <p className="text-sm text-tinta/60">
                      {medioDe(c.medio)} · {fecha(c.cargada_en)} · {c.porWhatsapp ? 'avisó por WhatsApp' : `lo cargó ${c.cargador?.nombre ?? '—'}`}
                    </p>
                  </div>
                  {vista !== 'pendiente' && <p className="importe text-base font-semibold text-tinta">{pesos(Number(c.monto))}</p>}
                </header>

                {vista === 'pendiente' && <CuentaDelCobro c={c} />}

                {(c.de || c.telefono) && (
                  <p className="break-words text-sm text-tinta">
                    {c.de && <>Transfirió <b className="font-semibold">{c.de}</b></>}
                    {c.telefono && <span className="text-tinta/60">{c.de ? ' · ' : ''}{c.telefono}</span>}
                  </p>
                )}

                {Array.isArray(c.detalle) && c.detalle.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-tinta/60">{c.porWhatsapp ? 'Lo que anotó el bot' : 'Nota'}</p>
                    <ul className="mt-1 max-w-prose space-y-1 text-sm text-tinta">
                      {c.detalle.map((d: string, i: number) => <li key={i} className="break-words">{d}</li>)}
                    </ul>
                  </div>
                )}

                {vista !== 'pendiente' && (c.aprobador?.nombre || c.respuesta) && (
                  <p className="break-words text-sm text-tinta/60">
                    {c.aprobador?.nombre && `${vista === 'aprobada' ? 'Lo aprobó' : 'Lo rechazó'} ${c.aprobador.nombre}`}
                    {c.aprobador?.nombre && c.respuesta && ' · '}{c.respuesta}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {c.comprobanteUrl ? (
                    <a href={c.comprobanteUrl} target="_blank" rel="noreferrer" className={clasesBoton({ variante: 'secundario', tamano: 'chico' })}>
                      Ver comprobante
                    </a>
                  ) : <span className="text-sm text-tinta/60">Sin comprobante</span>}
                {vista === 'pendiente' && esDueno && (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Boton variante="ok" tamano="chico" onClick={() => resolver(c, 'aprobar')} cargando={trabajando === c.id}>
                      Aprobar
                    </Boton>
                    <Boton variante="peligro" tamano="chico" onClick={() => resolver(c, 'rechazar')} disabled={trabajando === c.id}>
                      Rechazar
                    </Boton>
                  </div>
                )}
                {vista === 'pendiente' && !esDueno && (
                  <Etiqueta tono="atencion" className="shrink-0 self-start sm:self-center">espera aprobación</Etiqueta>
                )}
                {/* Aplicado el pago, el cliente tiene derecho a su papel: recibo
                    con folio propio, que se puede volver a imprimir sin renumerar. */}
                {vista === 'aprobada' && (
                  <a
                    href={`/api/documento?tipo=recibo&id=${c.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className={clasesBoton({ variante: 'secundario', tamano: 'chico', className: 'shrink-0 self-start sm:self-center' })}
                  >
                    Recibo
                  </a>
                )}
                </div>
              </article>
            ))}
          </div>
        )}
      </TarjetaCuerpo>
      {dialogo}
    </Tarjeta>
  );
}
