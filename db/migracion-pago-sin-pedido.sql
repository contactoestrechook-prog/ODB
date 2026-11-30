-- EL PAGO QUE ENTRA SIN PEDIDO (Leandro, 30/11/2026: «le entró el pago y no el pedido… súper
-- desprolijo todo el texto, escrito todo junto, no se entiende»). El caso: Ailin («Campos
-- 169»), $52.700, en apps/api/src/bot/pago-recibido.ts.
--
-- · cobranzas_pendientes.datos: de dónde vino el cobro, quién figura en la transferencia y el
--   teléfono de verdad, cada cosa por separado (antes iba todo junto en la nota).
--   { origen: 'whatsapp', linea, chat, telefono, de }
-- · bot_pedidos_sin_cargar.pago: pagó una compra y no hay pedido cargado. La ventana «Pedido
--   sin cargar» de la caja lo muestra aunque el bot no haya llegado a armar el resumen.
--   { monto, de, comprobante (ruta en bot-adjuntos), compra: { renglones, total, … } | null }
--
-- Solo suma columnas vacías: no cambia nada de lo guardado. Va ANTES de publicar la API.

alter table public.cobranzas_pendientes add column if not exists datos jsonb;
comment on column public.cobranzas_pendientes.datos is
  'De dónde vino el cobro, por separado (WhatsApp: origen, linea, chat, telefono, de). 30/11/2026.';

alter table public.bot_pedidos_sin_cargar add column if not exists pago jsonb;
comment on column public.bot_pedidos_sin_cargar.pago is
  'Pagó una compra y no hay pedido cargado: monto, quién transfirió, ruta del comprobante y la compra. 30/11/2026.';
