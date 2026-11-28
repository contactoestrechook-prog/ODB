-- ============================================================
-- ODB — «Confirmó y no entró»: suena en la caja (28/11/2026)
--
-- Leandro, 28/11/2026: «pasa muchas veces que se genera un bug que no manda el
-- pedido al sistema, queda inconcluso» → «Sí, seguí» (la red «confirmó y no entró»).
-- En 14 días, 15 clientes que querían comprar no tuvieron pedido, y el aviso de
-- «pedido sin cargar» no saltó ni una vez: mira lo que dice el bot, no lo que dice el
-- cliente. Fabiana (lote 112, $472.180) escribió «Ya aquí he confirmado el pedido» con
-- la charla en pausa; Lorena ($586.600) «Si confirmado pásame alias», «En 5 te
-- transfiero»: ninguno entró.
--
-- Cada vez que el cliente dice que sí o habla de pagar (sí, confirmo, transfiero, alias,
-- comprobante) con un resumen con precio de las últimas 3 horas sin pedido, queda una
-- fila acá. A los 5 minutos, si el pedido no entró (ni lo cargó nadie a mano), la caja
-- de la sucursal de los pedidos la ve en la ventana «Pedido sin cargar», con alarma,
-- hasta que alguien lo carga o dice que no hace falta. Una abierta por charla.
-- ============================================================

create table if not exists public.bot_pedidos_sin_cargar (
  id uuid primary key default gen_random_uuid(),
  linea text not null,
  telefono text not null,
  cotizacion_id uuid references public.bot_cotizaciones(id) on delete set null,
  -- lo que escribió el cliente (si escribió más de una vez, se suma)
  dicho text,
  creado_en timestamptz not null default now(),
  -- desde cuándo suena en la caja (5 minutos después del primer «sí»)
  avisar_desde timestamptz not null default now() + interval '5 minutes',
  -- «Cargar el pedido» la toma: dos cajas a la vez no cargan dos pedidos
  tomado_en timestamptz,
  resuelto_en timestamptz,
  resuelto_por uuid,
  -- 'entró solo' · 'cargado a mano' · 'cargado desde la caja' · 'no hacía falta'
  resultado text,
  pedido_id uuid references public.pedidos(id) on delete set null
);

create unique index if not exists bot_pedidos_sin_cargar_uno_abierto
  on public.bot_pedidos_sin_cargar (linea, telefono) where resuelto_en is null;
create index if not exists bot_pedidos_sin_cargar_por_avisar
  on public.bot_pedidos_sin_cargar (avisar_desde) where resuelto_en is null;

-- como las otras tablas del bot: solo el servidor (service_role)
alter table public.bot_pedidos_sin_cargar enable row level security;
revoke all on public.bot_pedidos_sin_cargar from anon, authenticated;

comment on table public.bot_pedidos_sin_cargar is
  'El cliente dijo que sí (o habló de pagar) a un resumen con precio y el pedido no entró: suena en la caja a los 5 minutos (28/11/2026).';
