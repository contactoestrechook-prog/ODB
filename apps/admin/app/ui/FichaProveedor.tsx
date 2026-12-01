'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AreaTexto, Aviso, BarraInferior, Boton, BotonLink, Campo, Cargando, Entrada, Etiqueta, Kpi, Selector, Tarjeta, TarjetaCabecera, TarjetaCuerpo, useConfirmar,
  TextoClaro,
} from './kit';
import { cuit as cuitLegible, fecha, pesos } from '../lib/formato';
import { ProductosDelProveedor } from './ProductosDelProveedor';

// Ficha de un proveedor (27/10/2026): datos fiscales, contacto, condiciones,
// banco, las personas y los papeles (catálogos, listas, constancia de CUIT).
// Todo se guarda con un solo botón; el WhatsApp se verifica contra WhatsApp
// porque es el número al que sale el pedido.

type Proveedor = Record<string, any> & { id: string; razon_social: string; activo: boolean; faltan: string[] };
type Contacto = { id: string; nombre: string; rol: string; telefono: string | null; email: string | null; notas: string | null };
type Documento = { id: string; tipo: string; nombre: string; tipo_archivo: string | null; tamano: number | null; vigencia_hasta: string | null; creado_en: string; subidoPor: string | null };
type Movimiento = { fecha: string; tipo: string; detalle: string; debe: number; haber: number; saldo: number; facturaId: string };
type CambioBanco = { id: string; antes: Record<string, string | null> | null; despues: Record<string, string | null>; cambiadoEn: string; cambiadoPor: string | null; confirmadoEn: string | null; confirmadoPor: string | null; confirmadoComo: string | null };
type Ficha = {
  proveedor: Proveedor; contactos: Contacto[]; documentos: Documento[]; ordenes: any[]; facturasPendientes: any[];
  deuda: number; productos: number; listas: any[];
  cuentaCorriente: { saldo: number; movimientos: Movimiento[]; total: number };
  cumplimiento: { recibidas: number; conFecha: number; aTiempo: number; diasPromedio: number | null; conFaltantes: number };
  cambiosBanco: CambioBanco[];
};
type DatosArca = { cuit: string; razonSocial: string | null; estado: string | null; direccion: string | null; localidad: string | null; provincia: string | null; condicionIva: string | null; actividad: string | null; error: string | null };

const IVA = [
  { valor: 'responsable_inscripto', etiqueta: 'Responsable inscripto' },
  { valor: 'monotributo', etiqueta: 'Monotributo' },
  { valor: 'exento', etiqueta: 'Exento' },
  { valor: 'consumidor_final', etiqueta: 'Consumidor final' },
];
const IIBB = [
  { valor: 'local', etiqueta: 'Contribuyente local (una provincia)' },
  { valor: 'convenio_multilateral', etiqueta: 'Convenio Multilateral' },
  { valor: 'exento', etiqueta: 'Exento' },
  { valor: 'no_inscripto', etiqueta: 'No inscripto' },
];
const ROLES = [
  { valor: 'vendedor', etiqueta: 'Vendedor / preventista' },
  { valor: 'cobranzas', etiqueta: 'Cobranzas' },
  { valor: 'reparto', etiqueta: 'Reparto' },
  { valor: 'administracion', etiqueta: 'Administración' },
  { valor: 'dueno', etiqueta: 'Dueño' },
  { valor: 'otro', etiqueta: 'Otro' },
];
const TIPOS_DOC = [
  { valor: 'catalogo', etiqueta: 'Catálogo' },
  { valor: 'lista_precios', etiqueta: 'Lista de precios' },
  { valor: 'constancia_cuit', etiqueta: 'Constancia de CUIT' },
  { valor: 'datos_bancarios', etiqueta: 'Datos bancarios' },
  { valor: 'contrato', etiqueta: 'Contrato o acuerdo' },
  { valor: 'otro', etiqueta: 'Otro' },
];
const nombreDe = (lista: { valor: string; etiqueta: string }[], v: string) => lista.find((x) => x.valor === v)?.etiqueta ?? v;

// campo de pantalla → columna de la base (lo que se compara para saber si cambió)
const CAMPOS: [string, string][] = [
  ['razonSocial', 'razon_social'], ['nombreFantasia', 'nombre_fantasia'], ['cuit', 'cuit'], ['condicionIva', 'condicion_iva'],
  ['telefono', 'telefono'], ['telefonoFijo', 'telefono_fijo'], ['email', 'email'], ['web', 'web'],
  ['direccion', 'direccion'], ['localidad', 'localidad'],
  ['condicionPago', 'condicion_pago'], ['leadTimeDias', 'lead_time_dias'], ['leadTimeConfirmado', 'lead_time_confirmado'],
  ['diasPedido', 'dias_pedido'], ['diasEntrega', 'dias_entrega'], ['pedidoMinimo', 'pedido_minimo'], ['descuentoEfectivo', 'descuento_efectivo'],
  ['banco', 'banco'], ['cbu', 'cbu'], ['aliasCbu', 'alias_cbu'], ['notas', 'notas'],
  ['rubro', 'rubro'], ['iibbRegimen', 'iibb_regimen'], ['iibbNumero', 'iibb_numero'], ['plazoPagoDias', 'plazo_pago_dias'],
  ['titularCuenta', 'titular_cuenta'],
];

function formularioDe(p: Proveedor): Record<string, any> {
  const f: Record<string, any> = {};
  for (const [campo, col] of CAMPOS) {
    const v = p[col];
    if (campo === 'leadTimeConfirmado') f[campo] = v === true;
    else if (campo === 'cuit') f[campo] = v ? cuitLegible(v) : '';
    else if (campo === 'telefono') f[campo] = telefonoLegible(v);
    else f[campo] = v == null ? '' : String(v);
  }
  return f;
}

// 5491123456789 → 11 2345-6789
function telefonoLegible(t: unknown) {
  const s = String(t ?? '');
  const d = s.replace(/\D/g, '').replace(/^549/, '');
  return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}` : s;
}

function tamanoLegible(n: number | null) {
  if (!n) return '';
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

async function enviar(cuerpo: Record<string, unknown>) {
  const r = await fetch('/api/proveedores-ficha', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(Array.isArray(j?.message) ? j.message.join('. ') : (j?.message ?? 'No se pudo guardar'));
  return j;
}

export function FichaProveedor({ id }: { id: string }) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [inicial, setInicial] = useState<Record<string, any>>({});
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [arca, setArca] = useState<{ trabajando: boolean; error: string | null; datos: DatosArca | null }>({ trabajando: false, error: null, datos: null });
  const { confirmar, dialogo } = useConfirmar();

  // Trae de ARCA lo que dice la constancia del CUIT y completa el formulario;
  // se revisa y se guarda con el botón de siempre.
  async function traerDeArca() {
    setArca({ trabajando: true, error: null, datos: null });
    try {
      const d: DatosArca = await enviar({ accion: 'arca', id, cuit: form.cuit });
      setForm((f) => ({
        ...f,
        cuit: cuitLegible(d.cuit),
        ...(d.razonSocial ? { razonSocial: d.razonSocial } : {}),
        ...(d.condicionIva ? { condicionIva: d.condicionIva } : {}),
        ...(d.direccion && !f.direccion ? { direccion: d.direccion } : {}),
        ...(d.localidad && !f.localidad ? { localidad: d.localidad } : {}),
        ...(d.actividad && !f.rubro ? { rubro: d.actividad } : {}),
      }));
      setArca({ trabajando: false, error: null, datos: d });
    } catch (e: any) { setArca({ trabajando: false, error: e.message, datos: null }); }
  }

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await fetch(`/api/proveedores-ficha?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message ?? 'No pude abrir la ficha');
      setFicha(j);
      const f = formularioDe(j.proveedor);
      setForm(f);
      setInicial(f);
    } catch (e: any) { setError(e.message); }
  }, [id]);
  useEffect(() => { void cargar(); }, [cargar]);

  const cambios = useMemo(() => Object.keys(form).filter((k) => form[k] !== inicial[k]), [form, inicial]);
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  // avisar si se va con cambios sin guardar
  useEffect(() => {
    if (!cambios.length) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [cambios.length]);

  async function guardar() {
    if (!cambios.length) return;
    setGuardando(true); setError(null); setAviso(null);
    try {
      const cuerpo: Record<string, unknown> = { accion: 'guardar', id };
      for (const k of cambios) cuerpo[k] = form[k];
      const j = await enviar(cuerpo);
      setFicha(j);
      const f = formularioDe(j.proveedor);
      setForm(f); setInicial(f);
      setAviso('Guardado.');
    } catch (e: any) { setError(e.message); } finally { setGuardando(false); }
  }

  async function cambiarActivo() {
    if (!ficha) return;
    const activo = ficha.proveedor.activo;
    const ok = await confirmar(activo
      ? { titulo: '¿Dar de baja este proveedor?', texto: 'Deja de aparecer para pedir y comprar. Se puede reactivar desde «Dados de baja».', textoConfirmar: 'Dar de baja', variante: 'peligro' }
      : { titulo: '¿Reactivar este proveedor?', texto: 'Vuelve a aparecer para pedir y comprar.', textoConfirmar: 'Reactivar' });
    if (!ok) return;
    try { await enviar({ accion: 'activo', id, activo: !activo }); await cargar(); } catch (e: any) { setError(e.message); }
  }

  if (!ficha) return error ? <Aviso tono="error">{error}</Aviso> : <Cargando bloque />;
  const p = ficha.proveedor;

  return (
    <div className="space-y-4">
      {dialogo}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Logo id={id} url={p.logo_url ?? null} tieneWeb={!!p.web} onCambio={cargar} />
          <div className="min-w-0">
          <Link href="/proveedores" className="text-sm text-tinta/70 hover:text-tinta">← Proveedores</Link>
          <h1 className="mt-1 text-2xl font-bold text-tinta [overflow-wrap:anywhere]">{p.razon_social}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {!p.activo && <Etiqueta tono="error">Dado de baja</Etiqueta>}
            {p.logo_url && p.logo_auto && <Etiqueta tono="info">Logo traído solo: revisalo</Etiqueta>}
            {p.faltan.length === 0
              ? <Etiqueta tono="ok">Ficha completa</Etiqueta>
              : <p className="text-sm text-tinta/70"><b className="text-tinta">Falta:</b> {p.faltan.join(', ')}</p>}
          </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <BotonLink variante="secundario" tamano="chico" href={`/pedido-proveedor?proveedor=${id}`}>Armar pedido</BotonLink>
          <BotonLink variante="secundario" tamano="chico" href={`/compras?proveedor=${id}`}>Ver en Compras</BotonLink>
        </div>
      </div>

      {p.banco_confirmado === false && <ConfirmarBanco id={id} p={p} onListo={(j) => { setFicha(j); }} />}
      {p.arca_estado && p.arca_estado !== 'ACTIVO' && (
        <Aviso tono="error">Según ARCA la CUIT de este proveedor está <b>{String(p.arca_estado).toLowerCase()}</b> (consultado el {fecha(p.arca_consultado_en)}). Sus facturas pueden no servir para el IVA: hablalo con el contador antes de comprarle o pagarle.</Aviso>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi etiqueta="Productos" valor={String(ficha.productos)} />
        <Kpi etiqueta="Deuda" valor={pesos(ficha.deuda)} tono={ficha.deuda > 0 ? 'error' : 'neutro'} />
        <Kpi etiqueta="Sin pagar" valor={String(ficha.facturasPendientes.length)} />
        <Kpi etiqueta="Papeles" valor={String(ficha.documentos.length)} />
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta relleno={false}>
          <TarjetaCabecera titulo="Datos fiscales" />
          <TarjetaCuerpo className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Razón social" obligatorio className="sm:col-span-2">
              <Entrada value={form.razonSocial} onChange={(e) => set('razonSocial', e.target.value)} />
            </Campo>
            <Campo etiqueta="Nombre de fantasía" ayuda="Como lo conocen en el local." className="sm:col-span-2">
              <Entrada value={form.nombreFantasia} onChange={(e) => set('nombreFantasia', e.target.value)} />
            </Campo>
            <Campo etiqueta="CUIT" ayuda="Los 11 números. Con el CUIT, «Traer de ARCA» completa razón social, IVA, domicilio y rubro." className="sm:col-span-2">
              <div className="flex items-center gap-2 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1">
                <Entrada inputMode="numeric" value={form.cuit} onChange={(e) => set('cuit', e.target.value)} />
                <Boton variante="secundario" tamano="chico" className="shrink-0 whitespace-nowrap" onClick={() => void traerDeArca()} cargando={arca.trabajando} disabled={!String(form.cuit ?? '').replace(/\D/g, '')}>Traer de ARCA</Boton>
              </div>
            </Campo>
            <Campo etiqueta="Condición de IVA" className="sm:col-span-2">
              <Selector vacio="Elegí…" opciones={IVA} value={form.condicionIva} onChange={(e) => set('condicionIva', e.target.value)} />
            </Campo>
            {(arca.error || arca.datos || p.arca_consultado_en) && (
              <div className="text-sm sm:col-span-2">
                {arca.error && <Aviso tono="atencion">{arca.error}</Aviso>}
                {arca.datos && (arca.datos.error
                  ? <Aviso tono="atencion">ARCA respondió: {arca.datos.error}</Aviso>
                  : <Aviso tono="ok">Datos de ARCA cargados en el formulario: revisalos y guardá. Clave {String(arca.datos.estado ?? 'sin estado').toLowerCase()}{arca.datos.provincia ? ` · ${arca.datos.provincia}` : ''}.</Aviso>)}
                {!arca.datos && !arca.error && p.arca_consultado_en && (
                  <p className="text-tinta/60">ARCA, consultado el {fecha(p.arca_consultado_en)}: clave {String(p.arca_estado ?? 'sin estado').toLowerCase()}{p.arca_actividad ? ` · ${p.arca_actividad}` : ''}.</p>
                )}
              </div>
            )}
            <Campo etiqueta="Ingresos Brutos">
              <Selector vacio="Elegí…" opciones={IIBB} value={form.iibbRegimen} onChange={(e) => set('iibbRegimen', e.target.value)} />
            </Campo>
            <Campo etiqueta="Número de Ingresos Brutos">
              <Entrada value={form.iibbNumero} onChange={(e) => set('iibbNumero', e.target.value)} />
            </Campo>
            <Campo etiqueta="Rubro" ayuda="Qué vende: bebidas, lácteos, limpieza…" className="sm:col-span-2">
              <Entrada value={form.rubro} onChange={(e) => set('rubro', e.target.value)} />
            </Campo>
          </TarjetaCuerpo>
        </Tarjeta>

        <Tarjeta relleno={false}>
          <TarjetaCabecera titulo="Contacto y dirección" />
          <TarjetaCuerpo className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="WhatsApp para pedidos" ayuda="A este número sale el pedido firmado. Se verifica que tenga WhatsApp.">
              <Entrada inputMode="tel" value={form.telefono} onChange={(e) => set('telefono', e.target.value)} />
            </Campo>
            <Campo etiqueta="Teléfono fijo" ayuda="Con el código de área.">
              <Entrada inputMode="tel" value={form.telefonoFijo} onChange={(e) => set('telefonoFijo', e.target.value)} />
            </Campo>
            <Campo etiqueta="Mail">
              <Entrada type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </Campo>
            <Campo etiqueta="Web">
              <Entrada value={form.web} onChange={(e) => set('web', e.target.value)} />
            </Campo>
            <Campo etiqueta="Dirección" ayuda="Calle y número.">
              <Entrada value={form.direccion} onChange={(e) => set('direccion', e.target.value)} />
            </Campo>
            <Campo etiqueta="Localidad">
              <Entrada value={form.localidad} onChange={(e) => set('localidad', e.target.value)} />
            </Campo>
          </TarjetaCuerpo>
        </Tarjeta>

        <Tarjeta relleno={false}>
          <TarjetaCabecera titulo="Condiciones comerciales" />
          <TarjetaCuerpo className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Plazo de pago (días)" ayuda="0 es contado. Con este número, la factura que entra sin vencimiento lo calcula sola.">
              <Entrada inputMode="numeric" value={form.plazoPagoDias} onChange={(e) => set('plazoPagoDias', e.target.value)} />
            </Campo>
            <Campo etiqueta="Condición de pago" ayuda="Lo que haga falta aclarar: cheque, valores, a quién se paga.">
              <Entrada value={form.condicionPago} onChange={(e) => set('condicionPago', e.target.value)} />
            </Campo>
            <Campo etiqueta="Pedido mínimo">
              <Entrada inputMode="decimal" prefijo="$" value={form.pedidoMinimo} onChange={(e) => set('pedidoMinimo', e.target.value)} />
            </Campo>
            <Campo etiqueta="Plazo de entrega (días)">
              <Entrada inputMode="numeric" value={form.leadTimeDias} onChange={(e) => set('leadTimeDias', e.target.value)} />
            </Campo>
            <Campo etiqueta="Descuento por pago en efectivo">
              <Entrada inputMode="decimal" sufijo="%" value={form.descuentoEfectivo} onChange={(e) => set('descuentoEfectivo', e.target.value)} />
            </Campo>
            <label className="flex items-center gap-2 text-sm text-tinta sm:col-span-2">
              <input type="checkbox" className="size-4 accent-marca" checked={!!form.leadTimeConfirmado} onChange={(e) => set('leadTimeConfirmado', e.target.checked)} />
              El plazo de entrega está confirmado con el proveedor
            </label>
            <Campo etiqueta="Días que toma pedidos">
              <Entrada value={form.diasPedido} onChange={(e) => set('diasPedido', e.target.value)} />
            </Campo>
            <Campo etiqueta="Días que entrega" ayuda="Con el horario, si lo tiene.">
              <Entrada value={form.diasEntrega} onChange={(e) => set('diasEntrega', e.target.value)} />
            </Campo>
          </TarjetaCuerpo>
        </Tarjeta>

        <Tarjeta relleno={false}>
          <TarjetaCabecera titulo="Datos bancarios" sub="Para pagarle por transferencia. Si se cargan o cambian, otra persona los confirma con el proveedor antes de pagar." />
          <TarjetaCuerpo className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Banco">
              <Entrada value={form.banco} onChange={(e) => set('banco', e.target.value)} />
            </Campo>
            <Campo etiqueta="Alias">
              <Entrada value={form.aliasCbu} onChange={(e) => set('aliasCbu', e.target.value)} />
            </Campo>
            <Campo etiqueta="CBU o CVU" ayuda="Los 22 números." className="sm:col-span-2">
              <Entrada inputMode="numeric" value={form.cbu} onChange={(e) => set('cbu', e.target.value)} />
            </Campo>
            <Campo etiqueta="Titular de la cuenta" ayuda="Tiene que ser el mismo proveedor. Si la cuenta es de otra persona, preguntá por qué antes de pagar." className="sm:col-span-2">
              <Entrada value={form.titularCuenta} onChange={(e) => set('titularCuenta', e.target.value)} />
            </Campo>
            {p.banco_confirmado && p.banco_confirmado_en && (
              <p className="text-sm text-tinta/60 sm:col-span-2">Confirmados el {fecha(p.banco_confirmado_en)}: {p.banco_confirmado_como}</p>
            )}
            {ficha.cambiosBanco.length > 0 && <CambiosBanco cambios={ficha.cambiosBanco} />}
          </TarjetaCuerpo>
        </Tarjeta>
      </div>

      <Tarjeta relleno={false}>
        <TarjetaCabecera titulo="Notas" />
        <TarjetaCuerpo>
          <AreaTexto rows={3} value={form.notas} onChange={(e) => set('notas', e.target.value)} aria-label="Notas: con quién hablar, horarios de descarga, acuerdos" />
        </TarjetaCuerpo>
      </Tarjeta>

      <CuentaCorriente cc={ficha.cuentaCorriente} />
      <Cumplimiento c={ficha.cumplimiento} plazo={p.lead_time_dias} />

      <Contactos id={id} contactos={ficha.contactos} onCambio={cargar} confirmar={confirmar} />
      <Documentos id={id} documentos={ficha.documentos} onCambio={cargar} confirmar={confirmar} />
      {/* su lista de productos, cada uno con «Proveedor: X · cambiar» (18/11/2026) */}
      <ProductosDelProveedor id={id} nombre={p.razon_social} />

      {(ficha.facturasPendientes.length > 0 || ficha.ordenes.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="Facturas sin pagar" accion={<BotonLink variante="fantasma" tamano="chico" href="/facturas-compra">Ver todas</BotonLink>} />
            <ul className="divide-y divide-black/[0.06]">
              {ficha.facturasPendientes.length === 0 && <li className="px-4 py-3 text-sm text-tinta/60 sm:px-5">No debe nada.</li>}
              {ficha.facturasPendientes.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-5">
                  <span className="min-w-0 truncate">{[f.tipo, f.letra, f.numero].filter(Boolean).join(' ')} · vence {fecha(f.vencimiento)}</span>
                  <span className="font-semibold tabular-nums">{pesos(Number(f.monto) - Number(f.monto_pagado ?? 0))}</span>
                </li>
              ))}
            </ul>
          </Tarjeta>
          <Tarjeta relleno={false}>
            <TarjetaCabecera titulo="Últimas órdenes de compra" />
            <ul className="divide-y divide-black/[0.06]">
              {ficha.ordenes.length === 0 && <li className="px-4 py-3 text-sm text-tinta/60 sm:px-5">Todavía no se le pidió nada desde ODB.</li>}
              {ficha.ordenes.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-5">
                  <span className="min-w-0 truncate">OC {o.numero ?? ''} · {fecha(o.creado_en)} · {String(o.estado).replace(/_/g, ' ')}</span>
                  <span className="font-semibold tabular-nums">{pesos(o.total)}</span>
                </li>
              ))}
            </ul>
          </Tarjeta>
        </div>
      )}

      <div className="flex justify-end">
        <Boton variante={p.activo ? 'peligro' : 'secundario'} tamano="chico" onClick={() => void cambiarActivo()}>
          {p.activo ? 'Dar de baja el proveedor' : 'Reactivar el proveedor'}
        </Boton>
      </div>

      {/* Guardar siempre a mano, también en el celular */}
      {cambios.length > 0 ? (
        <BarraInferior etiqueta="Guardar la ficha" resumen={error
          ? <span className="text-sm font-semibold text-marca-hondo">{error}</span>
          : <span className="text-sm text-tinta/70">{cambios.length} cambio{cambios.length === 1 ? '' : 's'} sin guardar</span>}>
          <Boton variante="secundario" onClick={() => { setForm(inicial); setError(null); }} disabled={guardando}>Descartar</Boton>
          <Boton onClick={() => void guardar()} cargando={guardando}>Guardar</Boton>
        </BarraInferior>
      ) : aviso && <Aviso tono="ok">{aviso}</Aviso>}
    </div>
  );
}

type Confirmar = ReturnType<typeof useConfirmar>['confirmar'];

function Contactos({ id, contactos, onCambio, confirmar }: { id: string; contactos: Contacto[]; onCambio: () => Promise<void>; confirmar: Confirmar }) {
  const vacio = { nombre: '', rol: 'vendedor', telefono: '', email: '', notas: '' };
  const [editando, setEditando] = useState<(typeof vacio & { contactoId?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!editando) return;
    setGuardando(true); setError(null);
    try {
      const { contactoId, ...datos } = editando;
      await enviar(contactoId ? { accion: 'editarContacto', contactoId, ...datos } : { accion: 'contacto', id, ...datos });
      setEditando(null);
      await onCambio();
    } catch (e: any) { setError(e.message); } finally { setGuardando(false); }
  }

  async function borrar(c: Contacto) {
    if (!(await confirmar({ titulo: `¿Borrar a ${c.nombre}?`, textoConfirmar: 'Borrar', variante: 'peligro' }))) return;
    try { await enviar({ accion: 'borrarContacto', contactoId: c.id }); await onCambio(); } catch (e: any) { setError(e.message); }
  }

  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera
        titulo="Personas"
        sub="Vendedor, cobranzas, reparto: a quién llamar para cada cosa"
        accion={!editando && <Boton variante="secundario" tamano="chico" onClick={() => setEditando(vacio)}>Agregar</Boton>}
      />
      <ul className="divide-y divide-black/[0.06]">
        {contactos.length === 0 && !editando && <li className="px-4 py-3 text-sm text-tinta/60 sm:px-5">Todavía no hay personas cargadas.</li>}
        {contactos.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-tinta">{c.nombre} <span className="font-normal text-tinta/60">· {nombreDe(ROLES, c.rol)}</span></p>
              <p className="text-tinta/70 [overflow-wrap:anywhere]">{[c.telefono, c.email].filter(Boolean).join(' · ')}</p>
              <TextoClaro texto={c.notas} className="text-xs text-tinta/60" />
            </div>
            <div className="flex gap-1">
              <Boton variante="fantasma" tamano="chico" onClick={() => setEditando({ contactoId: c.id, nombre: c.nombre, rol: c.rol, telefono: c.telefono ?? '', email: c.email ?? '', notas: c.notas ?? '' })}>Editar</Boton>
              <Boton variante="fantasma" tamano="chico" onClick={() => void borrar(c)}>Borrar</Boton>
            </div>
          </li>
        ))}
      </ul>
      {editando && (
        <TarjetaCuerpo className="grid gap-3 border-t border-black/[0.06] sm:grid-cols-2">
          <Campo etiqueta="Nombre" obligatorio>
            <Entrada value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} autoFocus />
          </Campo>
          <Campo etiqueta="Qué hace">
            <Selector opciones={ROLES} value={editando.rol} onChange={(e) => setEditando({ ...editando, rol: e.target.value })} />
          </Campo>
          <Campo etiqueta="Teléfono">
            <Entrada inputMode="tel" value={editando.telefono} onChange={(e) => setEditando({ ...editando, telefono: e.target.value })} />
          </Campo>
          <Campo etiqueta="Mail">
            <Entrada type="email" value={editando.email} onChange={(e) => setEditando({ ...editando, email: e.target.value })} />
          </Campo>
          <Campo etiqueta="Nota" className="sm:col-span-2">
            <Entrada value={editando.notas} onChange={(e) => setEditando({ ...editando, notas: e.target.value })} />
          </Campo>
          {error && <Aviso tono="error" className="sm:col-span-2">{error}</Aviso>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Boton variante="secundario" onClick={() => { setEditando(null); setError(null); }}>Cancelar</Boton>
            <Boton onClick={() => void guardar()} cargando={guardando}>Guardar persona</Boton>
          </div>
        </TarjetaCuerpo>
      )}
      {error && !editando && <TarjetaCuerpo><Aviso tono="error">{error}</Aviso></TarjetaCuerpo>}
    </Tarjeta>
  );
}

function Documentos({ id, documentos, onCambio, confirmar }: { id: string; documentos: Documento[]; onCambio: () => Promise<void>; confirmar: Confirmar }) {
  const [tipo, setTipo] = useState('catalogo');
  const [nombre, setNombre] = useState('');
  const [vigencia, setVigencia] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function subir() {
    if (!archivo) { setError('Elegí el archivo'); return; }
    if (archivo.size > 25 * 1024 * 1024) { setError('El archivo pesa más de 25 MB'); return; }
    setSubiendo(true); setError(null);
    try {
      const fd = new FormData();
      fd.append('archivo', archivo);
      fd.append('proveedorId', id);
      fd.append('tipo', tipo);
      if (nombre.trim()) fd.append('nombre', nombre.trim());
      if (vigencia) fd.append('vigenciaHasta', vigencia);
      const r = await fetch('/api/proveedores-ficha', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.message ?? 'No pude subir el archivo');
      setArchivo(null); setNombre(''); setVigencia('');
      if (input.current) input.current.value = '';
      await onCambio();
    } catch (e: any) { setError(e.message); } finally { setSubiendo(false); }
  }

  async function abrir(d: Documento) {
    // la ventana se abre ya (si se abre después del await, el celular la bloquea)
    const ventana = window.open('', '_blank');
    try {
      const r = await fetch(`/api/proveedores-ficha?documento=${encodeURIComponent(d.id)}`);
      const j = await r.json();
      if (!r.ok || !j?.url) throw new Error(j?.message ?? 'No pude abrir el archivo');
      if (ventana) ventana.location.href = j.url; else window.location.href = j.url;
    } catch (e: any) { ventana?.close(); setError(e.message); }
  }

  async function borrar(d: Documento) {
    if (!(await confirmar({ titulo: `¿Sacar «${d.nombre}»?`, texto: 'Deja de verse en la ficha. Queda registrado quién lo sacó.', textoConfirmar: 'Sacar', variante: 'peligro' }))) return;
    try { await enviar({ accion: 'borrarDocumento', documentoId: d.id }); await onCambio(); } catch (e: any) { setError(e.message); }
  }

  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Catálogos y papeles" sub="PDF o foto, hasta 25 MB: catálogo, lista de precios, constancia de CUIT, datos bancarios" />
      <ul className="divide-y divide-black/[0.06]">
        {documentos.length === 0 && <li className="px-4 py-3 text-sm text-tinta/60 sm:px-5">Todavía no hay papeles cargados.</li>}
        {documentos.map((d) => {
          const vencido = d.vigencia_hasta && d.vigencia_hasta < hoy;
          return (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-tinta [overflow-wrap:anywhere]">{d.nombre}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-tinta/60">
                  <span>{nombreDe(TIPOS_DOC, d.tipo)}</span>
                  <span>· {fecha(d.creado_en)}{d.subidoPor ? ` · ${d.subidoPor}` : ''}</span>
                  {d.tamano ? <span>· {tamanoLegible(d.tamano)}</span> : null}
                  {d.vigencia_hasta && (vencido ? <Etiqueta tono="atencion">Venció el {fecha(d.vigencia_hasta)}</Etiqueta> : <span>· vale hasta {fecha(d.vigencia_hasta)}</span>)}
                </p>
              </div>
              <div className="flex gap-1">
                <Boton variante="secundario" tamano="chico" onClick={() => void abrir(d)}>Abrir</Boton>
                <Boton variante="fantasma" tamano="chico" onClick={() => void borrar(d)}>Sacar</Boton>
              </div>
            </li>
          );
        })}
      </ul>
      <TarjetaCuerpo className="grid gap-3 border-t border-black/[0.06] sm:grid-cols-2">
        <Campo etiqueta="Qué es">
          <Selector opciones={TIPOS_DOC} value={tipo} onChange={(e) => setTipo(e.target.value)} />
        </Campo>
        <Campo etiqueta="Archivo">
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            className="block w-full min-w-0 text-sm text-tinta file:mr-3 file:rounded-full file:border file:border-black/15 file:bg-white file:px-4 file:py-2 file:text-sm file:text-tinta"
          />
        </Campo>
        <Campo etiqueta="Nombre" ayuda="Si lo dejás vacío, usa el nombre del archivo.">
          <Entrada value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </Campo>
        <Campo etiqueta="Vale hasta" ayuda="Opcional: para listas de precios y constancias.">
          <Entrada type="date" value={vigencia} onChange={(e) => setVigencia(e.target.value)} />
        </Campo>
        {error && <Aviso tono="error" className="sm:col-span-2">{error}</Aviso>}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
          {tipo === 'lista_precios'
            ? <p className="text-xs text-tinta/60">Para leer los precios y actualizar costos, subila también en <Link className="underline" href="/listas">Listas de proveedor</Link>.</p>
            : <span />}
          <Boton onClick={() => void subir()} cargando={subiendo} disabled={!archivo}>Subir</Boton>
        </div>
      </TarjetaCuerpo>
    </Tarjeta>
  );
}

// El logo de la marca: se sube a mano o se trae de la web del proveedor.
function Logo({ id, url, tieneWeb, onCambio }: { id: string; url: string | null; tieneWeb: boolean; onCambio: () => Promise<void> }) {
  const [abierto, setAbierto] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function hacer(f: () => Promise<Response>) {
    setTrabajando(true); setError(null);
    try {
      const r = await f();
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.message ?? 'No pude cambiar el logo');
      setAbierto(false);
      await onCambio();
    } catch (e: any) { setError(e.message); } finally { setTrabajando(false); }
  }
  const subir = (archivo: File) => hacer(() => {
    const fd = new FormData();
    fd.append('archivo', archivo); fd.append('proveedorId', id); fd.append('destino', 'logo');
    return fetch('/api/proveedores-ficha', { method: 'POST', body: fd });
  });
  const json = (accion: string) => hacer(() => fetch('/api/proveedores-ficha', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, id }),
  }));

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-label={url ? 'Cambiar el logo' : 'Agregar el logo'}
        className="flex size-16 items-center justify-center overflow-hidden rounded-2xl border border-black/10 bg-white text-xs text-tinta/60 hover:border-black/25 sm:size-20"
      >
        {url ? <img src={url} alt="" className="size-full object-contain p-1.5" /> : 'Logo'}
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); e.target.value = ''; }} />
      {abierto && (
        <div className="absolute left-0 top-full z-modal mt-2 w-64 space-y-2 rounded-2xl border border-black/10 bg-white p-3 shadow-flotante">
          <Boton variante="secundario" tamano="chico" anchoCompleto onClick={() => input.current?.click()} cargando={trabajando}>Subir una imagen</Boton>
          <Boton variante="secundario" tamano="chico" anchoCompleto onClick={() => void json('logoWeb')} disabled={!tieneWeb || trabajando}>Traerlo de su web</Boton>
          {!tieneWeb && <p className="text-xs text-tinta/60">Para traerlo solo, cargá y guardá la web del proveedor.</p>}
          {url && <Boton variante="fantasma" tamano="chico" anchoCompleto onClick={() => void json('sacarLogo')} disabled={trabajando}>Sacar el logo</Boton>}
          {error && <p className="text-xs font-semibold text-marca-hondo">{error}</p>}
        </div>
      )}
    </div>
  );
}

// CBU nuevo o cambiado: hasta que otra persona lo confirme con el proveedor, no
// se aprueba ni se paga por transferencia.
function ConfirmarBanco({ id, p, onListo }: { id: string; p: Proveedor; onListo: (f: Ficha) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [como, setComo] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmarlo() {
    setTrabajando(true); setError(null);
    try { onListo(await enviar({ accion: 'confirmarBanco', id, como })); } catch (e: any) { setError(e.message); } finally { setTrabajando(false); }
  }

  return (
    <Aviso tono="atencion">
      <div className="space-y-2">
        <p><b>Datos bancarios sin confirmar.</b> Se cargaron o cambiaron el {fecha(p.banco_cambiado_en)}. Hasta que alguien los confirme, no se aprueba ni se paga por transferencia a este proveedor.</p>
        <p className="text-sm">Lo confirma una persona distinta de la que los cargó, llamando al proveedor a un número que ya tenían. Nunca al que vino en el mismo mensaje o mail que el CBU nuevo.</p>
        {!abierto ? (
          <Boton variante="secundario" tamano="chico" onClick={() => setAbierto(true)}>Ya lo confirmé</Boton>
        ) : (
          <div className="space-y-2">
            <Campo etiqueta="Cómo lo confirmaste" ayuda="Con quién hablaste y a qué número.">
              <Entrada value={como} onChange={(e) => setComo(e.target.value)} autoFocus />
            </Campo>
            {error && <p className="text-sm font-semibold text-marca-hondo">{error}</p>}
            <div className="flex gap-2">
              <Boton variante="secundario" tamano="chico" onClick={() => { setAbierto(false); setError(null); }}>Cancelar</Boton>
              <Boton tamano="chico" onClick={() => void confirmarlo()} cargando={trabajando} disabled={!como.trim()}>Confirmar los datos bancarios</Boton>
            </div>
          </div>
        )}
      </div>
    </Aviso>
  );
}

function CambiosBanco({ cambios }: { cambios: CambioBanco[] }) {
  const linea = (d: Record<string, string | null> | null) =>
    !d ? 'nada' : [d.cbu && `CBU ${d.cbu}`, d.alias_cbu && `alias ${d.alias_cbu}`, d.titular_cuenta && `titular ${d.titular_cuenta}`].filter(Boolean).join(' · ') || 'nada';
  return (
    <details className="text-sm sm:col-span-2">
      <summary className="cursor-pointer text-tinta/70">Historial de cambios ({cambios.length})</summary>
      <ul className="mt-2 space-y-2">
        {cambios.map((c) => (
          <li key={c.id} className="text-tinta/70 [overflow-wrap:anywhere]">
            <p><b className="text-tinta">{fecha(c.cambiadoEn)}</b>{c.cambiadoPor ? ` · lo cargó ${c.cambiadoPor}` : ''}</p>
            <p>Antes: {linea(c.antes)}</p>
            <p>Quedó: {linea(c.despues)}</p>
            <p>{c.confirmadoEn ? `Confirmado el ${fecha(c.confirmadoEn)}${c.confirmadoPor ? ` por ${c.confirmadoPor}` : ''}: ${c.confirmadoComo ?? ''}` : 'Sin confirmar'}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

// La cuenta corriente: facturas y notas de débito al debe; notas de crédito y
// pagos al haber; el saldo de cada momento. El saldo final es lo que se le debe.
function CuentaCorriente({ cc }: { cc: Ficha['cuentaCorriente'] }) {
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera
        titulo="Cuenta corriente"
        sub={cc.total ? `Saldo: ${pesos(cc.saldo)}${cc.saldo > 0 ? ' a pagarle' : cc.saldo < 0 ? ' a favor de ODB' : ''}` : undefined}
        accion={<BotonLink variante="fantasma" tamano="chico" href="/facturas-compra">Facturas</BotonLink>}
      />
      {cc.movimientos.length === 0 ? (
        <TarjetaCuerpo><p className="text-sm text-tinta/60">Todavía no hay facturas ni pagos de este proveedor en ODB.</p></TarjetaCuerpo>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-tinta/60">
              <tr><th className="px-4 py-2 sm:px-5">Fecha</th><th className="px-2 py-2">Comprobante</th><th className="px-2 py-2 text-right">Debe</th><th className="px-2 py-2 text-right">Haber</th><th className="px-4 py-2 text-right sm:px-5">Saldo</th></tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {cc.movimientos.map((m, i) => (
                <tr key={`${m.facturaId}-${i}`}>
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums sm:px-5">{fecha(m.fecha)}</td>
                  <td className="px-2 py-2">{m.detalle}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{m.debe ? pesos(m.debe) : ''}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{m.haber ? pesos(m.haber) : ''}</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums sm:px-5">{pesos(m.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {cc.total > cc.movimientos.length && <p className="px-4 py-2 text-xs text-tinta/60 sm:px-5">Se ven los últimos {cc.movimientos.length} de {cc.total} movimientos.</p>}
        </div>
      )}
    </Tarjeta>
  );
}

// Cómo cumple con lo que se le pide, con las órdenes recibidas del último año.
function Cumplimiento({ c, plazo }: { c: Ficha['cumplimiento']; plazo: number | null }) {
  if (!c.recibidas) return null;
  return (
    <Tarjeta relleno={false}>
      <TarjetaCabecera titulo="Cómo cumple" sub={`Con las ${c.recibidas} órdenes de compra recibidas en el último año`} />
      <TarjetaCuerpo className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Llegaron a tiempo" valor={c.conFecha ? `${c.aTiempo} de ${c.conFecha}` : 'Sin fecha pactada'} tono={c.conFecha && c.aTiempo / c.conFecha < 0.8 ? 'error' : 'neutro'} />
        <Kpi etiqueta="Días que tarda de verdad" valor={c.diasPromedio == null ? '—' : String(c.diasPromedio).replace('.', ',')} tono={plazo != null && c.diasPromedio != null && c.diasPromedio > plazo + 1 ? 'error' : 'neutro'} />
        <Kpi etiqueta="Vinieron con faltantes" valor={`${c.conFaltantes} de ${c.recibidas}`} tono={c.conFaltantes ? 'error' : 'neutro'} />
      </TarjetaCuerpo>
      {plazo != null && c.diasPromedio != null && (
        <TarjetaCuerpo className="pt-0"><p className="text-sm text-tinta/60">En la ficha dice {plazo} día{plazo === 1 ? '' : 's'} de plazo de entrega. Los días se cuentan desde que se le manda el pedido hasta que se recibe.</p></TarjetaCuerpo>
      )}
    </Tarjeta>
  );
}
