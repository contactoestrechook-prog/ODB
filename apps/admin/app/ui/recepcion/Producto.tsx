'use client';

import { useEffect, useRef, useState } from 'react';
import { mismoNombre, pareceCodigo, type Corto } from '../../lib/recibir';
import { Boton, Entrada, FOCO_ADENTRO, unir } from '../kit';

export type ProductoCorto = Corto;

/**
 * Buscar un producto por el nombre o el código escrito. Con `alEscribir`, si no está se puede
 * cargar con el nombre escrito. Se ofrece también cuando hay resultados: la búsqueda casi nunca
 * queda vacía, porque trae lo que se parece (y que se parezcan no es prueba).
 */
export function BuscarProducto({ alElegir, alEscribir, alCodigo, etiqueta, ayuda = 'Nombre del producto', autoFocus = false }: {
  alElegir: (p: ProductoCorto) => void;
  /** no está: se carga con este nombre y lo resuelve administración */
  alEscribir?: (nombre: string) => void;
  /** escribieron un código que no está */
  alCodigo?: (codigo: string) => void;
  etiqueta: string;
  ayuda?: string;
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState('');
  // la lista y con qué texto se buscó: con otro texto, todavía no vale
  const [hallado, setHallado] = useState<{ q: string; lista: ProductoCorto[] } | null>(null);
  const [error, setError] = useState(false);
  const pedido = useRef(0);
  useEffect(() => {
    const q = texto.trim();
    const este = ++pedido.current;
    if (q.length < 2) { setHallado(null); setError(false); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/buscar-producto?q=${encodeURIComponent(q)}`);
        if (!r.ok) throw new Error();
        const d = await r.json();
        // sólo vale la última búsqueda: una respuesta vieja no pisa a la nueva
        if (este !== pedido.current) return;
        setHallado({ q, lista: ((d.items ?? []) as any[]).map((p) => ({ sku: p.sku, nombre: p.nombre, porKilo: p.vendidoPorPeso === true })) });
        setError(false);
      } catch { if (este === pedido.current) { setHallado(null); setError(true); } }
    }, 250);
    return () => clearTimeout(t);
  }, [texto]);

  const lista = hallado?.lista ?? null;
  const escrito = texto.replace(/\s+/g, ' ').trim();
  const alDia = !!hallado && hallado.q === texto.trim();
  const esCodigo = pareceCodigo(escrito);
  // si está en la lista con ese mismo nombre, hay que elegirlo: no se carga aparte
  const nombreNuevo = alDia && !!alEscribir && !esCodigo && escrito.length >= 3 && /\p{L}/u.test(escrito) && !lista!.some((p) => mismoNombre(p.nombre, escrito));
  const codigoNuevo = alDia && !!alCodigo && esCodigo && !lista!.length;
  const limpiar = () => { setTexto(''); setHallado(null); };

  return (
    <div className="min-w-0">
      <Entrada value={texto} onChange={(e) => setTexto(e.target.value)} aria-label={etiqueta} placeholder={ayuda} autoFocus={autoFocus} autoComplete="off" />
      {error && <p role="alert" className="mt-1 text-xs text-marca-hondo">No se pudo buscar. Probá de nuevo.</p>}
      {!!lista?.length && (
        <ul className="mt-1 max-h-60 divide-y divide-black/[0.06] overflow-y-auto rounded-xl border border-black/10 bg-white">
          {lista.map((p) => (
            <li key={p.sku}>
              <button type="button" onClick={() => { alElegir(p); limpiar(); }} className={unir('flex min-h-11 w-full flex-col justify-center px-3 py-2 text-left hover:bg-crema-claro', FOCO_ADENTRO)}>
                <span className="break-words text-sm font-medium text-tinta">{p.nombre}</span>
                <span className="text-xs text-tinta/60">{p.sku}{p.porKilo ? ', por kilo' : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {lista?.length === 0 && !nombreNuevo && !codigoNuevo && (
        <p className="mt-1 text-xs text-tinta/60">{esCodigo ? 'No hay ningún producto con ese código.' : 'No hay ningún producto con ese nombre.'}</p>
      )}
      {nombreNuevo && (
        <div className="mt-2 space-y-2 rounded-xl bg-crema-claro px-3 py-2.5 text-left">
          <p className="break-words text-sm text-tinta">
            {lista!.length ? '¿No es ninguno de éstos?' : 'No hay ningún producto con ese nombre.'} Cargalo como <b className="font-semibold">{escrito}</b> y administración dice qué producto es.
          </p>
          <Boton type="button" tamano="chico" variante="secundario" onClick={() => { alEscribir!(escrito); limpiar(); }}>Cargarlo con ese nombre</Boton>
        </div>
      )}
      {codigoNuevo && (
        <div className="mt-2 space-y-2 rounded-xl bg-crema-claro px-3 py-2.5 text-left">
          <p className="break-words text-sm text-tinta">No hay ningún producto con el código <b className="font-semibold">{escrito}</b>.</p>
          <Boton type="button" tamano="chico" variante="secundario" onClick={() => { alCodigo!(escrito.replace(/\s/g, '')); limpiar(); }}>Decir qué producto es</Boton>
        </div>
      )}
    </div>
  );
}
