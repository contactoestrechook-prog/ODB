-- ============================================================
-- CADA MENSAJE DE LA CHARLA CON SU HORA (3/12/2026)
-- Leandro: «le está preguntando cosas de otra charla pasada el bot» / «tiene que hablar solo cosas
-- del día». La charla del bot (bot_conversaciones.mensajes) guardaba la hora solo de lo que escribía
-- una persona desde el teléfono o el panel; lo del cliente y lo del bot iban sin hora, así que no
-- había forma de saber qué era de hoy (a Vany, La Providencia 287, le ofreció sumar una lista del
-- 28/10). El bot ahora trabaja solo con lo del día (apps/api/src/bot/dia.ts) y para eso cada mensaje
-- nuevo lleva su hora: la pone la base al guardarlo, así vale para todos los caminos que escriben la
-- charla (el bot, la caja, el panel, el teléfono, los archivos) sin tocar cada uno.
--
-- Qué es «nuevo»: lo que no estaba en la charla guardada (comparando el mensaje entero, contando
-- repetidos). Lo que ya estaba queda como estaba, con o sin hora. Un upsert pasa primero por el
-- disparador de INSERT: ahí la charla guardada se busca a mano (OLD no existe todavía).
-- Se deshace con: drop trigger trg_bot_conversaciones_marcar_hora on public.bot_conversaciones;
-- ============================================================

create or replace function public.bot_conversaciones_marcar_hora() returns trigger
language plpgsql as $$
declare
  viejos jsonb := '[]'::jsonb;
  usados boolean[];
  salida jsonb := '[]'::jsonb;
  hora text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  m jsonb;
  i int;
  j int;
  hallado boolean;
begin
  if new.mensajes is null or jsonb_typeof(new.mensajes) <> 'array' then return new; end if;
  if tg_op = 'UPDATE' then
    if new.mensajes is not distinct from old.mensajes then return new; end if;
    viejos := coalesce(old.mensajes, '[]'::jsonb);
  else
    select coalesce(c.mensajes, '[]'::jsonb) into viejos
      from public.bot_conversaciones c where c.linea = new.linea and c.telefono = new.telefono;
    viejos := coalesce(viejos, '[]'::jsonb);
  end if;
  if jsonb_typeof(viejos) <> 'array' then viejos := '[]'::jsonb; end if;
  usados := array_fill(false, array[greatest(jsonb_array_length(viejos), 1)]);
  for i in 0 .. jsonb_array_length(new.mensajes) - 1 loop
    m := new.mensajes -> i;
    if jsonb_typeof(m) = 'object' and not (m ? 'en') then
      hallado := false;
      for j in 0 .. jsonb_array_length(viejos) - 1 loop
        if not usados[j + 1] and (viejos -> j) = m then
          usados[j + 1] := true;
          hallado := true;
          exit;
        end if;
      end loop;
      if not hallado then m := m || jsonb_build_object('en', hora); end if;
    end if;
    salida := salida || jsonb_build_array(m);
  end loop;
  new.mensajes := salida;
  return new;
end $$;

drop trigger if exists trg_bot_conversaciones_marcar_hora on public.bot_conversaciones;
create trigger trg_bot_conversaciones_marcar_hora
  before insert or update of mensajes on public.bot_conversaciones
  for each row execute function public.bot_conversaciones_marcar_hora();
