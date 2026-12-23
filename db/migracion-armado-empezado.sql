-- TABLERO DE FIAMBRERÍA (Leandro, 23/12/2026: «tiene que ser como mc donalds… algo superador con el
-- proceso de preparación»). Cada pedido pasa por Para hacer → Preparando → Listo. Cuándo tocaron
-- «Empezar» queda en el pedido, así la compu y los celulares ven lo mismo.
-- Se puede correr dos veces. No cambia ningún dato.
alter table public.pedidos add column if not exists armado_empezado_en timestamptz;
comment on column public.pedidos.armado_empezado_en is 'Cuándo quien lo arma tocó «Empezar» (tablero de fiambrería, 23/12/2026). Vacío: todavía no lo empezó.';
