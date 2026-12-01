'use client';

import { useState } from 'react';
import { numero } from '../../lib/formato';
import { cuantos } from '../../lib/texto-claro';
import { conUnidad } from '../../lib/recibir';
import { recepcionesPosibles, volverALaFactura, type DiferenciaFactura, type RecepcionEsperando } from '../../lib/recibido-en-factura';
import { Aviso, Boton, Chips, Etiqueta, unir, useConfirmar } from '../kit';
import { conciliaciones, cuandoFue, nombrePropio } from './datos';
import { EditarRecepcion } from './EditarRecepcion';
import { IconoCaja, IconoDeshacer, IconoEditar, IconoPapel, IconoTilde, IconoUnir, TalonDoble, TiraDeProductos } from './piezas';

// CONCILIAR EN LA MISMA CARGA DE LA FACTURA (Leandro, 1/12/2026: «la conciliacion que sea en la
// misma carga de la factura», «botones editar seleccionar agrupar, de todo, cards»).
//
//  · Las entregas de ese proveedor que esperan su factura, en tarjetas. La del mismo número o
//    la misma foto ya viene unida; otra la elige una persona. Varias se juntan.
//  · Producto por producto: qué cobra la factura, qué llegó y qué va a entrar al stock. Con un
//    toque entra lo que llegó, y también se puede volver atrás.
//  · Al registrar, pasan de PREBODEGA a BODEGA y quedan conciliadas («ese ingreso de puerta no
//    suma stock solo recibime mercaderia prebodega, pasa a bodega cuando administracion aprueba
//    factura»). El stock lo suma esta carga, una sola vez. El producto nuevo que no se lee se
//    avisa acá («avisa a admin cuando carga esa factura»).

type Vista = 'diferencias' | 'todo';
const QUE_PASA: Record<DiferenciaFactura['tipo'], string> = { falta: 'Llegó de menos', no_llego: 'No llegó', sobra: 'Llegó de más', no_figura: 'No está en esta factura' };

export function ConciliarEnLaCarga({ filas, recepciones, sucursalId, elegidas, diferencias, alElegir, alAplicar, alRecargar }: {
  /** los renglones de la factura, como están en la carga */
  filas: any[];
  /** lo que se recibió de este proveedor y espera su factura */
  recepciones: RecepcionEsperando[];
  sucursalId: string;
  /** las que eligió una persona (las que tienen prueba van siempre) */
  elegidas: string[];
  diferencias: DiferenciaFactura[];
  alElegir: (ids: string[]) => void;
  /** aplica los cambios en los renglones; devuelve lo que no se pudo */
  alAplicar: (cambios: unknown[]) => Promise<string[]>;
  alRecargar: () => void;
}) {
  const [vista, setVista] = useState<Vista>('diferencias');
  const [verOtras, setVerOtras] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirmar, dialogo } = useConfirmar();

  const { probadas, posibles } = recepcionesPosibles(filas, recepciones, sucursalId);
  const deAca = recepciones.filter((r) => !sucursalId || r.sucursalId === sucursalId);
  const otras = deAca.filter((r) => !probadas.includes(r) && !posibles.includes(r));
  // una elegida no se esconde nunca, aunque al cambiar la factura deje de parecerse
  const aLaVista = [...probadas, ...posibles, ...otras.filter((r) => verOtras || elegidas.includes(r.id))];
  const escondidas = otras.filter((r) => !aLaVista.includes(r)).length;
  const unidas = deAca.filter((r) => r.prueba || elegidas.includes(r.id));

  if (!deAca.length) {
    return (
      <section className="flex items-start gap-3 rounded-2xl border border-dashed border-black/15 px-4 py-3">
        <IconoCaja className="mt-0.5 size-5 shrink-0 text-tinta/60" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-tinta">Conciliación: no hay ninguna recepción para comparar</p>
          <p className="text-tinta/70">No hay nada de este proveedor en prebodega{sucursalId ? ' en esta sucursal' : ''}. Si la registrás así, a bodega entra lo que dice la factura, sin haberlo contado.</p>
        </div>
      </section>
    );
  }

  async function aplicar(cambios: unknown[]) {
    if (!cambios.length) return;
    setOcupado(true); setError(null);
    try {
      const no = await alAplicar(cambios);
      if (no.length) setError(`No se pudo cambiar: ${no.join('. ')}`);
    } catch { setError('No se pudo cambiar. Corregilo en el renglón de la factura.'); }
    finally { setOcupado(false); }
  }

  async function separar() {
    // se separa de la única unida: si hay varias, no se sabe de cuál es cada producto
    const r = unidas[0];
    const ajenos = diferencias.filter((d) => d.tipo === 'no_figura');
    const si = await confirmar({
      titulo: `¿${cuantos(ajenos.length, 'producto')} de otra factura?`,
      texto: `${ajenos.map((d) => d.nombre).join(', ')}. Pasan a otra recepción, que espera la otra factura. No cambia ninguna cantidad.`,
      textoConfirmar: 'Sí, separarlos', textoCancelar: 'Volver',
    });
    if (!si) return;
    setOcupado(true); setError(null);
    try { await conciliaciones.hacer({ accion: 'separar', id: r.id, skus: ajenos.map((d) => d.sku) }); alRecargar(); }
    catch (e: any) { setError(e.message); }
    finally { setOcupado(false); }
  }

  const deFactura = new Map<string, { nombre: string; cantidad: number }>();
  for (const f of filas) {
    if (!f?.sku || f.esDescuento || f.esDevolucion || f.juntadoEn || f.sugerido) continue;
    deFactura.set(f.sku, { nombre: f.nombre ?? f.descripcion, cantidad: Math.round(((deFactura.get(f.sku)?.cantidad ?? 0) + (Number(f.cantidad) || 0)) * 1000) / 1000 });
  }
  const distintos = new Set(diferencias.map((d) => d.sku));
  const iguales = [...deFactura.entries()].filter(([sku]) => !distintos.has(sku)).map(([sku, x]) => ({ sku, ...x })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const productosQueLlegaron = new Set(unidas.flatMap((r) => r.items.filter((i) => i.cantidad > 0).map((i) => i.sku)));
  const sueltos = unidas.flatMap((r) => r.sinResolver);
  const sinReconocer = sueltos.length;
  const arreglables = diferencias.map((d) => d.cambio).filter(Boolean);
  const ajenos = diferencias.filter((d) => d.tipo === 'no_figura').length;
  const pendientes = diferencias.filter((d) => d.tipo !== 'no_figura' && !d.enDuda && Math.abs(d.entra - d.llego) > 0.0005).length;
  const todoIgual = unidas.length > 0 && !diferencias.length && !sinReconocer && deFactura.size > 0;
  const elegibles = aLaVista.filter((r) => !r.prueba);

  return (
    <section id="registro-conciliacion" aria-labelledby="titulo-conciliacion" className="@container space-y-4 rounded-2xl border border-black/[0.08] bg-white p-4 shadow-tarjeta sm:p-5">
      {dialogo}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="titulo-conciliacion" className="text-base font-semibold text-tinta">Conciliación: lo que llegó y lo que cobra la factura</h3>
          <p className="text-sm text-tinta/70">{unidas.length ? 'Está en prebodega. Al registrar la factura pasa a bodega, suma al stock y queda conciliada.' : 'Elegí la entrega de esta factura. Si fueron varias, elegilas todas.'}</p>
        </div>
        {!unidas.length ? <Etiqueta tono="neutro" punto>Falta elegir la entrega</Etiqueta>
          : sinReconocer ? <Etiqueta tono="atencion" punto>Hay productos sin reconocer</Etiqueta>
          : todoIgual ? <Etiqueta tono="ok" punto>Coincide todo</Etiqueta>
            : pendientes ? <Etiqueta tono="atencion" punto>{pendientes === 1 ? 'Una cantidad para decidir' : `${pendientes} cantidades para decidir`}</Etiqueta>
              : <Etiqueta tono="ok" punto>{diferencias.length ? 'Entra lo que llegó' : 'Cantidades iguales'}</Etiqueta>}
      </div>

      {/* las entregas: se eligen, se juntan y se corrigen acá mismo */}
      <div className="space-y-2">
        {elegibles.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-tinta/70">{unidas.length > 1 ? `${unidas.length} entregas juntas` : cuantos(aLaVista.length, 'entrega')}</span>
            <Boton tamano="chico" variante="fantasma" icono={<IconoUnir className="size-4" />} onClick={() => alElegir([...new Set([...elegidas, ...elegibles.map((r) => r.id)])])}>Juntar todas</Boton>
            {elegidas.length > 0 && <Boton tamano="chico" variante="fantasma" onClick={() => alElegir([])}>Soltar las elegidas</Boton>}
          </div>
        )}
        <div className="grid gap-2 @2xl:grid-cols-2">
          {aLaVista.map((r) => {
            const unida = !!r.prueba || elegidas.includes(r.id);
            return (
              <article key={r.id} className={unir('relative rounded-xl border p-3 transition-colors', unida ? 'border-ok/50 bg-ok-suave/60' : 'border-black/10 bg-white')}>
                <label className={unir('flex items-start gap-3', !r.prueba && 'cursor-pointer')}>
                  <input type="checkbox" checked={unida} disabled={!!r.prueba} className="mt-0.5 size-5 shrink-0 accent-ok"
                    onChange={(e) => alElegir(e.target.checked ? [...elegidas, r.id] : elegidas.filter((x) => x !== r.id))} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="break-words text-sm font-semibold text-tinta">Recepción #{r.numero}</span>
                      {r.prueba ? <Etiqueta tono="ok">{r.prueba === 'foto' ? 'La misma foto' : 'El mismo número'}</Etiqueta>
                        : posibles.includes(r) && <Etiqueta tono="neutro">Productos parecidos</Etiqueta>}
                    </span>
                    <span className="mt-0.5 block break-words text-xs text-tinta/70">Remito o factura {r.comprobante}</span>
                    <span className="block text-xs text-tinta/60">{r.quien ? nombrePropio(r.quien) : 'Sin nombre'}, {cuandoFue(r.creadoEn)}</span>
                  </span>
                </label>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pl-8">
                  <span className="text-xs text-tinta/70">{cuantos(r.items.length + r.sinResolver.length, 'producto')}{r.sinResolver.length ? `, ${r.sinResolver.length} sin reconocer` : ''}</span>
                  <Boton tamano="chico" variante="fantasma" onClick={() => setEditando(r.id)} icono={<IconoEditar className="size-4" />}>Ver y editar</Boton>
                </div>
              </article>
            );
          })}
        </div>
        {escondidas > 0 && <Boton tamano="chico" variante="fantasma" onClick={() => setVerOtras(true)}>Ver {escondidas === 1 ? 'la otra entrega' : `las otras ${escondidas} entregas`} de este proveedor</Boton>}
        {verOtras && otras.length > 0 && <Boton tamano="chico" variante="fantasma" onClick={() => setVerOtras(false)}>Ver sólo las parecidas</Boton>}
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}

      {unidas.length > 0 && (
        <>
          <TalonDoble
            estado={todoIgual ? 'unido' : 'diferencia'} sello={todoIgual ? undefined : String(diferencias.length + sinReconocer)}
            llego={<LadoDelTalon icono={<IconoCaja className="size-5" />} titulo="Llegó" valor={cuantos(productosQueLlegaron.size + sinReconocer, 'producto')} nota={unidas.length > 1 ? `En ${unidas.length} entregas` : `Recepción #${unidas[0].numero}`} />}
            comprobante={<LadoDelTalon icono={<IconoPapel className="size-5" />} titulo="Cobra la factura" valor={cuantos(deFactura.size, 'producto')} nota={iguales.length ? `${cuantos(iguales.length, 'producto')} con la misma cantidad` : 'Ninguno con la misma cantidad'} />}
          />
          <TiraDeProductos tramos={[
            ...diferencias.map((d) => ({ clave: d.sku, tipo: d.enDuda ? 'duda' as const : d.tipo === 'falta' || d.tipo === 'no_llego' ? 'falta' as const : 'sobra' as const, titulo: `${d.nombre}: ${d.enDuda ? 'puede ser uno sin reconocer' : QUE_PASA[d.tipo].toLowerCase()}` })),
            ...Array.from({ length: sinReconocer }, (_, k) => ({ clave: `duda-${k}`, tipo: 'duda' as const, titulo: 'Sin reconocer' })),
            ...iguales.map((i) => ({ clave: i.sku, tipo: 'igual' as const, titulo: `${i.nombre}: igual` })),
          ]} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Chips<Vista> etiquetaAccesible="Qué productos ver" valor={vista} onCambiar={setVista} opciones={[
              { valor: 'diferencias', etiqueta: 'Diferencias', cuenta: diferencias.length },
              { valor: 'todo', etiqueta: 'Todos', cuenta: diferencias.length + iguales.length },
            ]} />
            <div className="flex flex-wrap gap-2">
              {ajenos > 0 && unidas.length === 1 && <Boton tamano="chico" variante="secundario" onClick={separar} disabled={ocupado}>Separar {ajenos === 1 ? 'el que es' : `los ${ajenos} que son`} de otra factura</Boton>}
              {arreglables.length > 0 && <Boton tamano="chico" onClick={() => aplicar(arreglables)} cargando={ocupado} icono={<IconoTilde className="size-4" />}>Que entre lo que llegó{arreglables.length > 1 ? ` (${arreglables.length} productos)` : ''}</Boton>}
            </div>
          </div>

          {sinReconocer > 0 && (
            <Aviso tono="atencion" titulo={sinReconocer === 1 ? 'Llegó un producto nuevo que el sistema no reconoce' : `Llegaron ${sinReconocer} productos nuevos que el sistema no reconoce`}
              accion={<Boton tamano="chico" variante="secundario" onClick={() => setEditando(unidas.find((r) => r.sinResolver.length)!.id)}>Decir cuáles son</Boton>}>
              <ul className="space-y-0.5">
                {sueltos.map((x, k) => <li key={k} className="break-words"><b className="font-semibold">{conUnidad(x.cantidad, x.unidad)}</b> de {x.descripcion}{x.codigo && !x.descripcion.includes(x.codigo) ? `, código ${x.codigo}` : ''}</li>)}
              </ul>
              <p className="mt-1">Si no existe en el sistema, dalo de alta y después decí cuál es. Hasta entonces no se puede saber qué falta, así que no se saca nada de la factura.</p>
            </Aviso>
          )}

          {vista === 'diferencias' && diferencias.length === 0 && (
            <p className="flex items-center justify-center gap-2 rounded-xl bg-ok-suave px-4 py-4 text-sm font-semibold text-ok"><IconoTilde className="size-5 shrink-0" />Las cantidades coinciden con las de la factura.</p>
          )}
          {(diferencias.length > 0 || (vista === 'todo' && iguales.length > 0)) && (
            <ul className="divide-y divide-black/[0.06] overflow-hidden rounded-xl border border-black/[0.08]">
              {diferencias.map((d) => {
                const entraLoQueLlego = d.tipo !== 'no_figura' && Math.abs(d.entra - d.llego) <= 0.0005;
                const atras = volverALaFactura(d);
                return (
                  <li key={d.sku} className="grid gap-x-4 gap-y-2 px-3 py-3 @2xl:grid-cols-[minmax(0,1fr)_auto_11rem] @2xl:items-center">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-tinta">{d.nombre}</p>
                      <p className={unir('text-xs font-medium', !d.enDuda && (d.tipo === 'falta' || d.tipo === 'no_llego') ? 'text-marca-hondo' : 'text-atencion')}>
                        {d.enDuda ? 'Puede ser uno de los que no se reconocieron' : QUE_PASA[d.tipo]}{d.enDuda ? '' : d.tipo === 'falta' ? `: ${cuanto('falta', d.factura - d.llego)}` : d.tipo === 'sobra' ? `: ${cuanto('sobra', d.llego - d.factura)}` : ''}
                      </p>
                    </div>
                    <dl className="grid grid-cols-3 gap-3 text-right @2xl:w-64">
                      <Numero titulo="Factura" n={d.factura} />
                      <Numero titulo={d.enDuda ? 'Reconocido' : 'Llegó'} n={d.llego} fuerte />
                      <Numero titulo="A bodega" n={d.entra} tono={entraLoQueLlego ? 'ok' : d.tipo === 'no_figura' ? undefined : 'atencion'} />
                    </dl>
                    <div className="flex flex-wrap items-center gap-2 @2xl:justify-end">
                      {d.cambio ? <Boton tamano="chico" variante="secundario" disabled={ocupado} onClick={() => aplicar([d.cambio])}>{d.tipo === 'no_llego' ? 'Que no entre' : `Que entren ${numero(d.llego, 3)}`}</Boton>
                        : atras ? <Boton tamano="chico" variante="fantasma" disabled={ocupado} onClick={() => aplicar([atras])} icono={<IconoDeshacer className="size-4" />}>Volver a {numero(d.factura, 3)}</Boton>
                          : <span className="text-xs text-tinta/60">{d.enDuda ? 'Primero decí qué son los que no se reconocieron' : d.tipo === 'no_figura' ? 'No entra con esta factura' : d.tipo === 'sobra' ? 'Entra lo que cobra la factura' : 'Está en varios renglones: cambialo en la factura'}</span>}
                    </div>
                  </li>
                );
              })}
              {vista === 'todo' && iguales.map((i) => (
                <li key={i.sku} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0 break-words text-sm text-tinta">{i.nombre}</span>
                  <span className="flex shrink-0 items-center gap-2 text-sm font-semibold text-ok"><span className="importe">{numero(i.cantidad, 3)}</span><IconoTilde className="size-4" /><span className="sr-only">coincide</span></span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {editando && <EditarRecepcion id={editando} alCerrar={() => setEditando(null)} alGuardar={() => { setEditando(null); alRecargar(); }} />}
    </section>
  );
}

const cuanto = (que: 'falta' | 'sobra', n: number) => `${que === 'falta' ? (n === 1 ? 'falta' : 'faltan') : n === 1 ? 'sobra' : 'sobran'} ${numero(n, 3)}`;

function LadoDelTalon({ icono, titulo, valor, nota }: { icono: React.ReactNode; titulo: string; valor: string; nota: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 shrink-0 text-tinta/60">{icono}</span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-tinta/60">{titulo}</p>
        <p className="text-lg font-semibold leading-tight text-tinta">{valor}</p>
        <p className="text-xs text-tinta/70">{nota}</p>
      </div>
    </div>
  );
}

function Numero({ titulo, n, fuerte = false, tono }: { titulo: string; n: number; fuerte?: boolean; tono?: 'ok' | 'atencion' }) {
  return (
    <div>
      <dt className="text-xs text-tinta/60">{titulo}</dt>
      <dd className={unir('importe text-base', fuerte || tono ? 'font-semibold' : '', tono === 'ok' ? 'text-ok' : tono === 'atencion' ? 'text-atencion' : 'text-tinta')}>{numero(n, 3)}</dd>
    </div>
  );
}
