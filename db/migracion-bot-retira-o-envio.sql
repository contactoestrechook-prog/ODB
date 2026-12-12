-- RETIRO O ENVÍO NO SE SUPONE (12/12/2026). Juan Pablo, en el grupo «Metagroup + ODB»: «el cliente
-- pasa pedido pero no pasa dirección. El sistema automáticamente lo define como pick up… debería
-- consultarle si es para envío o pick up, no asumirlo»; «que pregunte en algún momento antes de
-- generar el ticket de pick up o de envío». Leandro: «ok que pregunte de entrada si es envío o pick up».
--
-- El resumen del bot que todavía no sabe si retira o se lo enviamos se guarda con tipo vacío (null):
-- termina en «¿Lo retirás en la sucursal Saint Thomas o te lo enviamos?» y lo que contesta lo confirma.
-- La base no puede armar un pedido así: pedidos.canal es NOT NULL y confirmar_cotizacion_bot inserta
-- q.tipo::canal_venta, así que una cotización sin tipo nunca se confirma (la API además lo frena
-- antes, con la pregunta). El CHECK (pickup | domicilio) sigue igual para lo que sí tiene tipo.
--
-- APLICADA por MCP en utemmsmuwocerhmuxrbs (bot_retira_o_envio).
alter table public.bot_cotizaciones alter column tipo drop not null;
comment on column public.bot_cotizaciones.tipo is 'pickup | domicilio; null = el cliente todavía no dijo si retira o se lo enviamos (12/12/2026: el resumen se lo pregunta)';
