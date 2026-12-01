"use client";

import { useState } from 'react';
import { Aviso, Boton, Entrada, Modal } from '../ui/kit';
import { pesos } from '../lib/formato';

// ANULAR UN TICKET (Juan Pablo, 1/12/2026: «La cajera puede anularlo con pin supervisor
// no del dueño»). Un dueño o gerente, con su usuario, no necesita PIN: si lo deja vacío,
// la API decide. Al terminar dice qué hacer con la plata de cada medio de pago.
export function AnularTicket({ ticket, onCerrar, onAnulado }: {
  ticket: { id: string; total: number } | null;
  onCerrar: () => void;
  onAnulado: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [listo, setListo] = useState<string[] | null>(null);

  function cerrar() {
    setMotivo(''); setPin(''); setError(''); setListo(null);
    onCerrar();
  }
  async function anular() {
    if (!ticket) return;
    if (!motivo.trim()) { setError('Escribí por qué se anula'); return; }
    setProcesando(true); setError('');
    const pedir = async (ruta: string, cuerpo: unknown) => {
      const r = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof d?.message === 'string' ? d.message : 'No se pudo anular. Antes de probar de nuevo, fijate en Mi turno si ya quedó anulado.');
      return d;
    };
    try {
      // el PIN se cambia por una autorización de un solo uso, solo para este ticket
      const aut = pin.trim() ? await pedir('/api/caja', { accion: 'autorizar-encargado', pin: pin.trim(), para: 'anular', datos: { ventaId: ticket.id } }) : null;
      const d = await pedir('/api/anular', { ventaId: ticket.id, motivo: motivo.trim(), autorizacionToken: aut?.token });
      setListo(Array.isArray(d.queHacer) ? d.queHacer : []);
      onAnulado();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo anular');
    }
    setPin('');
    setProcesando(false);
  }

  return (
    <Modal
      abierto={!!ticket}
      onCerrar={cerrar}
      bloquearCierre={procesando}
      cerrarAlTocarAfuera={false}
      titulo={listo ? 'Ticket anulado' : `Anular el ticket de ${pesos(ticket?.total ?? 0)}`}
      descripcion={listo ? 'El stock ya volvió. Falta la plata:' : 'El stock vuelve. Lo autoriza un encargado con su PIN. Si se pagó con Mercado Pago, lo anula un dueño con su usuario.'}
      pie={listo ? <Boton onClick={cerrar}>Listo</Boton> : (
        <>
          <Boton variante="secundario" onClick={cerrar} disabled={procesando}>Cancelar</Boton>
          <Boton variante="peligro" onClick={() => void anular()} cargando={procesando}>{procesando ? 'Anulando…' : 'Anular'}</Boton>
        </>
      )}
    >
      {listo ? (
        <ul className="grid gap-2">{listo.map((x) => <li key={x} className="rounded-xl bg-atencion-suave px-3 py-2 font-semibold text-atencion">{x}</li>)}</ul>
      ) : (
        <div className="grid gap-2">
          <label className="text-sm font-semibold text-tinta" htmlFor="anular-motivo">Por qué se anula</label>
          <Entrada id="anular-motivo" value={motivo} maxLength={300} onChange={(e) => { setMotivo(e.target.value); setError(''); }} autoFocus />
          <label className="text-sm font-semibold text-tinta" htmlFor="anular-pin">PIN del encargado</label>
          <Entrada id="anular-pin" value={pin} onChange={(e) => { setPin(e.target.value); setError(''); }} type="password" inputMode="numeric" autoComplete="off" />
          <p className="text-xs text-tinta/60">Si entraste como dueño o gerente, dejalo vacío.</p>
          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Modal>
  );
}
