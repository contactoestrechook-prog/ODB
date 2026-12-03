-- LA CAJA NUNCA QUEDA EN NEGATIVO (3/12/2026). Leandro: «en la caja no tienen que poder hacer
-- retiros si la caja esta en 0 o permitir que la caja quede en negativo». El caso: ese mismo día a
-- las 12:46 se registró un retiro de $2.500.000 en la Caja 1 (turno abierto el 27/11, sin ninguna
-- venta en efectivo): para el sistema la caja quedó en −$2.500.000.
--
-- Lo que hay en efectivo es lo mismo que espera el arqueo del cierre (cerrar_sesion_caja): lo de
-- la apertura, más las ventas cobradas en efectivo, más los ingresos, menos los retiros.
-- Todo retiro (el de la caja y el reintegro en efectivo de una devolución) pasa por acá: si la caja
-- está en $0 o el retiro la deja en negativo, no entra. El turno se bloquea mientras se mira, así
-- dos retiros a la vez no salen los dos con la misma plata.
--
-- APLICADA por MCP en utemmsmuwocerhmuxrbs (caja_sin_negativo).
create or replace function public.efectivo_en_caja(p_sesion uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select round(coalesce(s.monto_inicial, 0)
    + coalesce((select sum(p.monto) from pagos p join ventas v on v.id = p.venta_id
                 where v.sesion_caja_id = s.id and v.estado = 'completada' and p.medio = 'efectivo'), 0)
    + coalesce((select sum(case when m.tipo = 'ingreso' then m.monto else -m.monto end)
                  from caja_movimientos m where m.sesion_id = s.id), 0), 2)
  from sesiones_caja s where s.id = p_sesion
$$;
revoke all on function public.efectivo_en_caja(uuid) from public, anon, authenticated;

-- «$2.500.000», «−$2.500.000»
create or replace function public.pesos_legibles(p numeric)
returns text
language sql
immutable
as $$
  select case when p < 0 then '−' else '' end || '$' || replace(to_char(round(abs(coalesce(p, 0))), 'FM999G999G999G990'), ',', '.')
$$;
revoke all on function public.pesos_legibles(numeric) from public, anon, authenticated;

create or replace function public.caja_movimiento_sin_negativo()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_hay numeric;
begin
  if new.tipo <> 'egreso' then return new; end if;
  -- un retiro por vez en cada turno (cerrar_sesion_caja también lo bloquea)
  perform 1 from sesiones_caja where id = new.sesion_id for update;
  v_hay := coalesce(efectivo_en_caja(new.sesion_id), 0);
  -- al corregir un retiro, lo que ya estaba retirado vuelve a contar
  if tg_op = 'UPDATE' and old.tipo = 'egreso' and old.sesion_id = new.sesion_id then v_hay := v_hay + old.monto; end if;
  if v_hay <= 0 then
    raise exception 'En la caja hay % en efectivo: no se puede retirar', pesos_legibles(greatest(v_hay, 0))
      using errcode = 'P0001', hint = 'caja_sin_efectivo';
  end if;
  if new.monto > v_hay then
    raise exception 'En la caja hay % en efectivo: no se puede retirar %, la caja quedaría en negativo', pesos_legibles(v_hay), pesos_legibles(new.monto)
      using errcode = 'P0001', hint = 'caja_sin_efectivo';
  end if;
  return new;
end;
$function$;
revoke all on function public.caja_movimiento_sin_negativo() from public, anon, authenticated;

drop trigger if exists caja_movimientos_sin_negativo on public.caja_movimientos;
create trigger caja_movimientos_sin_negativo
  before insert or update of tipo, monto, sesion_id on public.caja_movimientos
  for each row execute function public.caja_movimiento_sin_negativo();
