"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Aviso, Boton, Campo, Cargando, Entrada, Etiqueta, Tarjeta, TextoClaro, Vacio, useConfirmar } from './kit';
import { pesos } from '../lib/formato';
import { cuantos } from '../lib/texto-claro';

// CONTROLES DE CAJA (Juan Pablo, 1/12/2026: «se arma un informe diario a administración
// para que haga los controles y correcciones necesarias»). Lo usa administración cada
// mañana: mira qué pasó, lo corrige donde corresponde y lo marca como revisado.

type Control = {
  id: string; tipo: 'sin_stock' | 'precio_gondola' | 'anulacion' | 'sin_red'; datos: any; creadoEn: string; ticket: string; anulada: boolean;
  producto: string | null; sku: string | null; sucursal: string | null; cajero: string | null; autorizo: string | null;
  revisado: { en: string; por: string | null; nota: string | null } | null;
};
type Informe = {
  dia: string; items: Control[]; cortado: boolean;
  ventasSinRegistrar: { ticket: string; recibidaEn: string; vendidaEn: string | null; intentos: number; total: number; productos: number }[];
  reembolsos: { id: string; ticket: string; motivo: string; monto: number; estado: string; creadoEn: string }[];
};

const GRUPOS: { tipo: Control['tipo']; titulo: string; ayuda: string }[] = [
  { tipo: 'sin_stock', titulo: 'Vendido sin stock', ayuda: 'El producto estaba en el local y el sistema decía que no alcanzaba. Revisá si falta cargar una factura o corregir el stock.' },
  { tipo: 'precio_gondola', titulo: 'Precio distinto en la góndola', ayuda: 'Se cobró el de la góndola con el PIN de un encargado. Corregí la etiqueta o el precio del sistema.' },
  { tipo: 'anulacion', titulo: 'Tickets anulados', ayuda: 'Quién lo anuló, por qué y quién lo autorizó.' },
  { tipo: 'sin_red', titulo: 'Ventas que llegaron demoradas', ayuda: 'Se cobraron durante un corte y entraron después. Si la caja ya estaba cerrada, ese cierre no las contó.' },
];
const num = (n: unknown) => (Number(n) || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });
const cuando = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

function Dato({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-tinta/60">{rotulo}</dt>
      <dd className="break-words text-sm font-semibold text-tinta">{children}</dd>
    </div>
  );
}

function Datos({ c }: { c: Control }) {
  const d = c.datos ?? {};
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {c.tipo === 'sin_stock' && <><Dato rotulo="Se vendió">{num(d.vendido)}</Dato><Dato rotulo="El sistema tenía">{num(d.habia)}</Dato><Dato rotulo="Quedó en">{num(d.quedo)}</Dato></>}
      {c.tipo === 'precio_gondola' && <><Dato rotulo="En la caja">{pesos(d.precio_caja)}</Dato><Dato rotulo="Se cobró">{pesos(d.precio_gondola)}</Dato><Dato rotulo="Cantidad">{num(d.cantidad)}</Dato></>}
      {c.tipo === 'anulacion' && <><Dato rotulo="Total">{pesos(d.total)}</Dato>{Number(d.por_mercado_pago) > 0 && <Dato rotulo="Volvió por Mercado Pago">{pesos(d.por_mercado_pago)}</Dato>}</>}
      {c.tipo === 'sin_red' && <><Dato rotulo="Se vendió el">{cuando(d.vendida_en)}</Dato><Dato rotulo="Se cobró">{pesos(d.cobrado)}</Dato>{d.a_precio_de_lista != null && <Dato rotulo="A precio de ese día">{pesos(d.a_precio_de_lista)}</Dato>}<Dato rotulo="La caja estaba">{d.caja_cerrada ? 'Cerrada' : 'Abierta'}</Dato></>}
      {c.cajero && <Dato rotulo="Cajera o cajero">{c.cajero}</Dato>}
      {c.autorizo && c.tipo !== 'sin_stock' && <Dato rotulo="Autorizó">{c.autorizo}</Dato>}
    </dl>
  );
}

export function ControlesCaja({ hoy, diaInicial }: { hoy: string; diaInicial: string }) {
  const [dia, setDia] = useState(diaInicial);
  const [informe, setInforme] = useState<Informe | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const pedido = useRef(0);
  const { pedirTexto, dialogo } = useConfirmar();

  const traer = useCallback(async (d: string) => {
    const n = ++pedido.current;
    try {
      const r = await fetch(`/api/controles-caja?dia=${d}`, { cache: 'no-store' });
      const j = await r.json();
      if (n !== pedido.current) return; // ya se eligió otro día
      if (!r.ok) throw new Error(j?.message ?? 'No se pudo leer el informe');
      setInforme(j); setError('');
    } catch (e) {
      if (n === pedido.current) { setInforme(null); setError(e instanceof Error ? e.message : 'No se pudo leer el informe'); }
    }
  }, []);
  useEffect(() => { setInforme(null); void traer(dia); }, [dia, traer]);

  async function hacer(cuerpo: Record<string, unknown>, id: string) {
    setOcupado(id); setAviso(''); setError('');
    try {
      const r = await fetch('/api/controles-caja', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cuerpo, id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.message ?? 'No se pudo hacer');
      if (cuerpo.accion === 'reintentar') setAviso(j.estado === 'devuelto' ? 'Mercado Pago confirmó la devolución.' : j.aviso ?? 'Mercado Pago todavía no confirmó la devolución.');
      await traer(dia);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer');
    }
    setOcupado(null);
  }
  async function revisar(c: Control) {
    const nota = await pedirTexto({ titulo: 'Marcar como revisado', texto: 'Si querés, dejá anotado qué encontraste o qué corregiste.', campo: { etiqueta: 'Qué se hizo (opcional)' }, textoConfirmar: 'Revisado' });
    if (nota === null) return;
    await hacer({ accion: 'revisar', nota }, c.id);
  }

  const items = informe?.items ?? [];
  const faltan = items.filter((i) => !i.revisado).length;
  const abiertas = (informe?.ventasSinRegistrar.length ?? 0) + (informe?.reembolsos.length ?? 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Campo etiqueta="Día">
          <Entrada type="date" value={dia} max={hoy} onChange={(e) => { if (e.target.value) setDia(e.target.value); }} />
        </Campo>
        {informe && items.length > 0 && <Etiqueta tono={faltan ? 'atencion' : 'ok'}>{faltan ? `${cuantos(faltan, 'control', 'controles')} para revisar` : 'Todo revisado'}</Etiqueta>}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      {aviso && <Aviso tono="info">{aviso}</Aviso>}
      {!informe && !error && <Cargando />}
      {informe?.cortado && <Aviso tono="atencion">Ese día tuvo más de 1.000 controles: acá están los últimos 1.000.</Aviso>}

      {informe && abiertas > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-bold text-tinta">Sigue abierto</h2>
          <p className="text-sm text-tinta/70">Queda acá, sea del día que sea, hasta que se resuelva.</p>
          {informe.ventasSinRegistrar.map((v) => (
            <Tarjeta key={v.ticket}>
              <p className="font-semibold text-tinta">Venta guardada sin registrar</p>
              <p className="text-sm text-tinta/70">Se cobró y el sistema tiene la copia, pero no la pudo registrar sola. Avisale a MetoGroup con el número de ticket.</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                <Dato rotulo="Ticket">{v.ticket}</Dato><Dato rotulo="Total">{pesos(v.total)}</Dato>
                <Dato rotulo="Se vendió el">{cuando(v.vendidaEn ?? v.recibidaEn)}</Dato><Dato rotulo="Productos">{num(v.productos)}</Dato>
              </dl>
            </Tarjeta>
          ))}
          {informe.reembolsos.map((r) => (
            <Tarjeta key={r.id}>
              <p className="font-semibold text-tinta">Falta confirmar una devolución por Mercado Pago</p>
              <p className="text-sm text-tinta/70">{r.estado === 'error' ? 'Mercado Pago no la aceptó.' : 'Mercado Pago no contestó: puede que la plata ya haya vuelto.'} No la devuelvas por otro medio. Al reintentar no se devuelve dos veces.</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                <Dato rotulo="Ticket">{r.ticket}</Dato><Dato rotulo="Monto">{pesos(r.monto)}</Dato>
                <Dato rotulo="Por">{r.motivo === 'anulacion' ? 'Ticket anulado' : 'Devolución'}</Dato><Dato rotulo="Se pidió el">{cuando(r.creadoEn)}</Dato>
              </dl>
              <div className="mt-3"><Boton tamano="chico" cargando={ocupado === r.id} onClick={() => void hacer({ accion: 'reintentar' }, r.id)}>Reintentar (solo un dueño)</Boton></div>
            </Tarjeta>
          ))}
        </section>
      )}

      {informe && items.length === 0 && (
        <Vacio titulo="No hay nada para controlar ese día" texto="Las ventas de prueba no entran en este informe." />
      )}
      {GRUPOS.map((g) => {
        const suyos = items.filter((i) => i.tipo === g.tipo);
        if (!suyos.length) return null;
        return (
          <section key={g.tipo} className="grid gap-2">
            <h2 className="text-lg font-bold text-tinta">{g.titulo} ({suyos.length})</h2>
            <p className="text-sm text-tinta/70">{g.ayuda}</p>
            {suyos.map((c) => (
              <Tarjeta key={c.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-tinta">{c.producto ?? `Ticket ${c.ticket}`}</p>
                    <p className="break-words text-xs text-tinta/60">{[cuando(c.creadoEn), c.sucursal, c.producto ? `Ticket ${c.ticket}` : null].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.anulada && c.tipo !== 'anulacion' && <Etiqueta>Ticket anulado</Etiqueta>}
                    {c.datos?.bajo_costo && <Etiqueta tono="error">Debajo del costo</Etiqueta>}
                    {c.revisado && <Etiqueta tono="ok">Revisado</Etiqueta>}
                  </div>
                </div>
                <Datos c={c} />
                {c.datos?.motivo && <TextoClaro texto={c.datos.motivo} rotulo="Motivo" className="mt-3" />}
                {c.revisado ? (
                  <div className="mt-3 text-sm text-tinta/70">
                    <p>Lo revisó {c.revisado.por ?? 'alguien del equipo'} el {cuando(c.revisado.en)}.</p>
                    {c.revisado.nota && <TextoClaro texto={c.revisado.nota} />}
                  </div>
                ) : (
                  <div className="mt-3"><Boton variante="secundario" tamano="chico" cargando={ocupado === c.id} onClick={() => void revisar(c)}>Marcar como revisado</Boton></div>
                )}
              </Tarjeta>
            ))}
          </section>
        );
      })}
      {dialogo}
    </div>
  );
}
