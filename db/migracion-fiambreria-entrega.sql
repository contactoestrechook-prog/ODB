-- ============================================================
-- FIAMBRERÍA ENTREGA, NUNCA COBRA (Leandro, 5/12/2026: «Esta pantalla que la vea fiambrería y
-- que sean ellas las que toquen entregado, no el dueño del negocio… Nunca cobran ellas, pero sí
-- la picada la tienen ellas y entregan»).
--
-- retirado_en / retirado_por: cuándo y quién le dio el pedido al cliente, aparte del cobro
-- (entregado_en / entregado_por siguen siendo el «Entregado» de la caja, que registra la venta).
-- Fiambrería anota el retiro; si falta cobrar, el pedido sigue en Listos con «Ya se lo llevó ·
-- falta cobrar» hasta que la caja lo cobra.
--
-- Los pedidos ya entregados se dan por retirados cuando se entregaron: si no, los de las últimas
-- 12 horas le aparecerían a fiambrería como «Ya pagó en la caja: entregáselo».
-- ============================================================

alter table public.pedidos
  add column if not exists retirado_en timestamptz,
  add column if not exists retirado_por uuid references public.usuarios(id);

update public.pedidos set retirado_en = entregado_en
 where estado = 'entregado' and retirado_en is null and entregado_en is not null;
