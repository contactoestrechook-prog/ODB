-- ============================================================
-- ODB — Quién está conectado y cuándo fue la última vez (1/12/2026)
--
-- Leandro, 1/12/2026: «necesitamos un módulo para ver qué usuarios están online,
-- los que están offline, cuándo fue la última vez, etc.; entiendo que está en
-- Eficacia, pero si no está, sumalo». No estaba: ninguna tabla guardaba ni el
-- ingreso ni la última vez de nadie, y como la sesión del equipo no vence
-- (24/11/2026), el ingreso con clave tampoco lo habría dicho.
--
-- Se guardan DOS cosas distintas, porque el panel consulta solo cada pocos
-- segundos y una compu prendida sin nadie parecería conectada toda la noche:
--   · ultima_senal: el sistema está abierto (lo anota el servidor, una vez por
--     minuto, cuando el panel renueva la sesión);
--   · ultimo_uso: una persona tocó la pantalla o escribió.
--
-- conexiones_equipo: cómo está cada uno AHORA (una fila por persona y aparato).
-- conexiones_tramos: cuándo lo usó. Cada tramo es uso seguido; más de 10 minutos
-- sin tocar nada corta el tramo. De ahí salen las horas de cada día.
-- ============================================================

create table if not exists public.conexiones_equipo (
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  aparato text not null check (aparato in ('computadora', 'celular', 'tablet')),
  ultima_senal timestamptz not null default now(),
  ultimo_uso timestamptz,
  -- en qué pantalla lo usó por última vez: solo la ruta («/caja»), sin datos
  pantalla text,
  primary key (usuario_id, aparato)
);

create table if not exists public.conexiones_tramos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  aparato text not null check (aparato in ('computadora', 'celular', 'tablet')),
  desde timestamptz not null,
  hasta timestamptz not null,
  check (hasta >= desde)
);
create index if not exists conexiones_tramos_por_usuario on public.conexiones_tramos (usuario_id, aparato, hasta desc);
create index if not exists conexiones_tramos_por_fecha on public.conexiones_tramos (hasta);

-- solo el servidor (service_role): nadie lee los horarios del equipo desde afuera
alter table public.conexiones_equipo enable row level security;
alter table public.conexiones_tramos enable row level security;
revoke all on public.conexiones_equipo from anon, authenticated;
revoke all on public.conexiones_tramos from anon, authenticated;

-- Anota una señal (p_uso = false: el sistema está abierto) o un uso (p_uso = true:
-- tocó algo). El upsert deja tomada la fila de esa persona y ese aparato hasta el
-- final, así dos pestañas a la vez no abren dos tramos.
create or replace function public.registrar_conexion(
  p_usuario uuid,
  p_aparato text,
  p_uso boolean default false,
  p_pantalla text default null
) returns void
language plpgsql security definer set search_path to 'public'
as $function$
begin
  insert into conexiones_equipo as c (usuario_id, aparato, ultima_senal, ultimo_uso, pantalla)
  values (p_usuario, p_aparato, now(), case when p_uso then now() end, case when p_uso then p_pantalla end)
  on conflict (usuario_id, aparato) do update
    set ultima_senal = greatest(c.ultima_senal, now()),
        ultimo_uso = case when p_uso then greatest(c.ultimo_uso, now()) else c.ultimo_uso end,
        pantalla = case when p_uso then coalesce(p_pantalla, c.pantalla) else c.pantalla end;

  if not p_uso then return; end if;

  update conexiones_tramos t
     set hasta = greatest(t.hasta, now())
   where t.id = (
     select x.id from conexiones_tramos x
      where x.usuario_id = p_usuario and x.aparato = p_aparato
        and x.hasta >= now() - interval '10 minutes'
      order by x.hasta desc
      limit 1);
  if not found then
    insert into conexiones_tramos (usuario_id, aparato, desde, hasta)
    values (p_usuario, p_aparato, now(), now());
  end if;
end;
$function$;

-- La última vez que cada uno hizo algo que quedó guardado (pedidos, compras, caja,
-- ventas, stock, firmas…), de los últimos 92 días. Es para quien todavía no tiene
-- conexiones medidas: antes del 1/12/2026 no se medían.
create or replace function public.ultima_accion_equipo()
returns table(usuario_id uuid, cuando timestamptz)
language sql stable security definer set search_path to 'public'
as $function$
  select x.usuario_id, max(x.cuando)
    from (
      select a.usuario_id, a.cuando from actividad_equipo(now() - interval '92 days') a
      union all
      select s.usuario_id, v.vendida_en
        from ventas v join sesiones_caja s on s.id = v.sesion_caja_id
       where s.usuario_id is not null and v.vendida_en >= now() - interval '92 days' and v.vendida_en <= now()
    ) x
   where x.usuario_id is not null
   group by x.usuario_id
$function$;

revoke all on function public.registrar_conexion(uuid, text, boolean, text) from public, anon, authenticated;
revoke all on function public.ultima_accion_equipo() from public, anon, authenticated;
grant execute on function public.registrar_conexion(uuid, text, boolean, text) to service_role;
grant execute on function public.ultima_accion_equipo() to service_role;

comment on table public.conexiones_equipo is
  'Cómo está cada persona del equipo ahora, por aparato: última señal (sistema abierto) y último uso (tocó algo). Eficiencia › Quién está conectado (1/12/2026).';
comment on table public.conexiones_tramos is
  'Cuándo usó el sistema cada persona: un tramo es uso seguido, más de 10 minutos sin tocar nada lo corta (1/12/2026).';
