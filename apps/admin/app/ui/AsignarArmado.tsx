'use client';

import { useEffect, useState } from 'react';
import { Aviso, Boton, Selector } from './kit';
import { imprimirComanda } from '../lib/comanda';
import { haceCuanto, type PedidoCola } from '../lib/pedidos';
import { dondeLoTiene, sistemaEnPalabras, ultimaVezEnPalabras, type SistemaDe } from '../lib/conexiones';
import { fechaISO } from '../lib/formato';
import { nombrePropio } from './salon/comun';

// «¿A quién se le asigna?» (op salón, 5/11/2026). En la caja, con la comanda
// recién impresa: se elige quién lo arma, se le da la comanda en la mano y le
// aparece el pedido en el celular. Desde ahí corre el reloj.
//
// CON EL SISTEMA ABIERTO (Leandro, 5/12/2026): Jaqui le asignó una picada a
// Romina y en fiambrería no les apareció. La compu de fiambrería estaba entrada
// como «Fiambre ODB» y Romina no abría el sistema desde el 3/12. Cada uno ve solo
// lo asignado a SU usuario, así que la lista dice quién lo tiene abierto (y en
// qué aparato) y, antes de dárselo a alguien que no, avisa y propone a quien sí.

type Area = 'salon' | 'fiambreria' | 'deposito';
type Preparador = { id: string; nombre: string; rol: string; area?: Area; sistema?: SistemaDe | null };

const areaDe = (g: Preparador): Area => g.area ?? (g.rol === 'deposito' ? 'deposito' : g.rol === 'fiambreria' ? 'fiambreria' : 'salon');
const AREA_EN_LA_LISTA: Record<Area, string> = { salon: '', fiambreria: ' (fiambrería)', deposito: ' (depósito)' };
const AREA_EN_EL_AVISO: Record<Area, string> = { salon: 'En salón', fiambreria: 'En fiambrería', deposito: 'En depósito' };

/** «Fiambre ODB (fiambrería) · abierto en la compu». */
function etiqueta(g: Preparador): string {
  const sistema = sistemaEnPalabras(g.sistema);
  return `${g.nombre}${AREA_EN_LA_LISTA[areaDe(g)]}${sistema ? ` · ${sistema}` : ''}`;
}

export function AsignarArmado({ p, onAsignado }: { p: PedidoCola; onAsignado: () => void }) {
  const [gente, setGente] = useState<Preparador[] | null>(null);
  const [elegido, setElegido] = useState(p.asignado_a ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recien, setRecien] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/salon?recurso=preparadores&pedidoId=${encodeURIComponent(p.id)}`, { cache: 'no-store' })
      .then(async (r) => { const d = await r.json(); setGente(r.ok && Array.isArray(d) ? d : []); if (!r.ok) setError(d?.message ?? null); })
      .catch(() => setGente([]));
  }, [p.id]);

  async function asignar(usuarioId = elegido) {
    setOcupado(true);
    setError(null);
    try {
      const r = await fetch('/api/salon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'asignar', pedidoId: p.id, usuarioId }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.message ?? 'No se pudo asignar');
      setElegido(usuarioId);
      setRecien(d.nombre);
      onAsignado();
    } catch (e: any) { setError(e.message); }
    finally { setOcupado(false); }
  }

  // «SACÁRSELO» (21/11/2026): el pedido queda sin quién lo arme (a quien lo tenía
  // le llega «YA NO LO ARMÁS» y se le va de la pantalla). Lo cargado queda en el carro.
  async function sacar() {
    setOcupado(true);
    setError(null);
    try {
      const r = await fetch('/api/salon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'devolver', pedidoId: p.id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.message ?? 'No se pudo sacar la asignación');
      setRecien(null);
      setElegido('');
      onAsignado();
    } catch (e: any) { setError(e.message); }
    finally { setOcupado(false); }
  }

  const nombre = recien ?? p.asignadoNombre ?? null;
  const yaEsSuyo = !!elegido && elegido === (p.asignado_a ?? '') && !recien;
  // el elegido (o el que ya lo tiene) sin ninguna pantalla abierta: no lo va a ver
  const quien = (gente ?? []).find((g) => g.id === elegido) ?? null;
  const sinPantalla = quien?.sistema && !quien.sistema.abierto && !recien ? quien : null;
  // lo cerró hoy (el celular bloqueado, por ejemplo): al abrirlo le aparece solo.
  // Se avisa igual, pero suave; lo fuerte es para quien no lo abrió en todo el día
  const cerroHoy = !!sinPantalla?.sistema?.ultimaVez && fechaISO(sinPantalla.sistema.ultimaVez) === fechaISO(sinPantalla.sistema.ahora);
  // los de su misma área que sí lo tienen abierto (la compu de fiambrería, por ejemplo)
  const conPantalla = sinPantalla
    ? (gente ?? []).filter((g) => g.id !== sinPantalla.id && g.sistema?.abierto && areaDe(g) === areaDe(sinPantalla)).slice(0, 2)
    : [];
  const textoBoton = p.asignado_a ? 'Cambiar' : 'Asignar';

  return (
    <section aria-label="Quién lo arma" className="space-y-2 rounded-xl border border-black/[0.08] bg-crema-claro p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-tinta">Quién lo arma</h3>
        {nombre && <span className="text-xs text-tinta/60">{nombre}{p.asignado_en && !recien ? ` · ${haceCuanto(p.asignado_en)}` : recien ? ' · recién' : ''}</span>}
      </div>
      <div className="flex gap-2">
        <Selector
          className="min-w-0 flex-1"
          aria-label="Quién lo arma"
          value={elegido}
          onChange={(e) => setElegido(e.target.value)}
          vacio={gente === null ? 'Cargando…' : gente.length ? 'Elegí a quién' : 'No hay nadie de salón en esta sucursal'}
          opciones={(gente ?? []).map((g) => ({ valor: g.id, etiqueta: etiqueta(g) }))}
        />
        <Boton onClick={() => asignar()} disabled={!elegido || elegido === (p.asignado_a ?? '') || ocupado} cargando={ocupado}>
          {sinPantalla && !yaEsSuyo && !cerroHoy ? `${textoBoton} igual` : textoBoton}
        </Boton>
      </div>
      {sinPantalla?.sistema && (
        <Aviso
          tono={cerroHoy ? 'info' : 'atencion'}
          titulo={`${nombrePropio(sinPantalla.nombre)} no tiene el sistema abierto`}
          accion={conPantalla.length ? (
            <span className="flex flex-wrap gap-2">
              {conPantalla.map((g) => (
                <Boton key={g.id} tamano="chico" variante="secundario" onClick={() => asignar(g.id)} disabled={ocupado}>
                  Dárselo a {nombrePropio(g.nombre)}
                </Boton>
              ))}
            </span>
          ) : undefined}
        >
          <p>
            {ultimaVezEnPalabras(sinPantalla.sistema)}.{' '}
            {yaEsSuyo
              ? 'Este pedido no le aparece en ninguna pantalla hasta que abra el sistema con su usuario.'
              : 'Si se lo asignás, no le va a aparecer en ninguna pantalla hasta que abra el sistema con su usuario: mientras tanto, solo le llega el WhatsApp.'}
          </p>
          {conPantalla.length > 0 && (
            <p className="mt-1">
              {AREA_EN_EL_AVISO[areaDe(sinPantalla)]} {conPantalla.length > 1 ? 'lo tienen' : 'lo tiene'} abierto {conPantalla.map((g) => `${nombrePropio(g.nombre)} (${dondeLoTiene(g.sistema!)})`).join(' y ')}.
            </p>
          )}
        </Aviso>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
      {nombre && (
        <div className="flex flex-wrap gap-2">
          <Boton tamano="chico" variante="secundario" onClick={() => imprimirComanda({ ...p, asignadoNombre: nombre })}>
            Imprimir comanda para {nombre.split(' ')[0]}
          </Boton>
          {(p.asignado_a || recien) && (
            <Boton tamano="chico" variante="fantasma" onClick={sacar} disabled={ocupado} title="Queda sin quién lo arme, para dárselo después a otra persona">
              Sacárselo
            </Boton>
          )}
        </div>
      )}
    </section>
  );
}
