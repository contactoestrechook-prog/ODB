-- Corte de los envíos del día: 19:45 (Leandro, 1/12/2026: «los repartos de ODB hasta 19.45
-- tomamos pedidos para delivery para el mismo día»).
-- Antes Sant Thomas (de donde salen los envíos) tenía 20:15 y el bot lo contaba como la hora
-- hasta la que SALEN los envíos. Ahora delivery_hasta es hasta cuándo se TOMA un pedido para
-- el mismo día, y estado_atencion() dice qué día sale lo que se pide ahora. El sábado después
-- de las 19:45 es el lunes (antes decía «para mañana», que es domingo y no hay reparto).

-- YA APLICADO en producción el 1/12/2026 (Santa Inés ya estaba en 19:45). Volver atrás: '20:15'.
update public.sucursales set delivery_hasta = '19:45' where nombre = 'Suc Sant Thomas' and delivery_hasta = '20:15';

-- Se aplica justo antes de publicar la API de esta misma versión (1/12/2026, con el OK de Leandro).
comment on column public.sucursales.delivery_hasta is
  'Hasta qué hora se toma un pedido con envío para el mismo día (1/12/2026: 19:45). Cuentan los datos de la sucursal de retiro, de donde salen los envíos.';

CREATE OR REPLACE FUNCTION public.estado_atencion()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  with ahora as (
    select (now() at time zone 'America/Argentina/Buenos_Aires') as t
  ),
  base0 as (
    select s.*, a.t, extract(dow from a.t)::smallint as dia, a.t::time as hora
    from sucursales s cross join ahora a
    where s.activa
  ),
  base as (
    select nombre, direccion, pickup, dias_abierta, delivery_desde, delivery_dias, t, dia, hora,
           -- el horario de HOY: lo del día si figura en horario_por_dia, si no el de siempre
           coalesce((horario_por_dia -> dia::text ->> 'abre')::time, abre) as abre,
           coalesce((horario_por_dia -> dia::text ->> 'cierra')::time, cierra) as cierra,
           horario_semana(abre, cierra, dias_abierta, horario_por_dia) as semana,
           delivery_hasta
    from base0
  ),
  base2 as (
    select *, coalesce(delivery_hasta, (cierra - interval '45 minutes')::time) as delivery_hasta_hoy from base
  ),
  -- el día en que sale un envío que se pide AHORA: hoy si hay reparto y todavía no es la hora
  -- de corte; si no, el próximo día de reparto (el sábado a la noche es el lunes)
  base3 as (
    select *, (
      select d::date from generate_series(t::date, t::date + 7, interval '1 day') d
      where extract(dow from d)::smallint = any(delivery_dias) and (d::date > t::date or hora < delivery_hasta_hoy)
      order by d limit 1
    ) as sale from base2
  ),
  base4 as (
    select *, case when sale = t::date then 'hoy'
      else case when sale = t::date + 1 then 'mañana ' else '' end
        || (array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow from sale)::int + 1]
        || ' ' || to_char(sale, 'FMDD/FMMM') end as sale_texto
    from base3
  )
  select jsonb_build_object(
    'ahora', to_char((select t from ahora), 'YYYY-MM-DD HH24:MI'),
    'dia_semana', case extract(dow from (select t from ahora))
                    when 0 then 'domingo' when 1 then 'lunes' when 2 then 'martes' when 3 then 'miércoles'
                    when 4 then 'jueves' when 5 then 'viernes' else 'sábado' end,
    'saludo', case
                when (select t from ahora)::time < '13:00' then 'Buen día'
                when (select t from ahora)::time < '20:00' then 'Buenas tardes'
                else 'Buenas noches' end,
    'sucursales', (
      select jsonb_agg(jsonb_build_object(
        'nombre', nombre,
        'direccion', direccion,
        'horario', case when dia = any(dias_abierta) then to_char(abre, 'HH24:MI') || ' a ' || to_char(cierra, 'HH24:MI') else 'hoy cerrada' end,
        'horarios_semana', semana,
        'abierta_ahora', dia = any(dias_abierta) and hora >= abre and hora < cierra,
        'cierra_en_minutos', case when dia = any(dias_abierta) and hora >= abre and hora < cierra
                                  then extract(epoch from (cierra - hora))::int / 60 else null end,
        'retiro_de_pedidos', pickup
      ) order by nombre) from base2
    ),
    'retiro', (select 'Los pedidos por WhatsApp se retiran únicamente en ' || nombre || ' (' || direccion || ').' from base2 where pickup limit 1),
    'reparto', (
      select jsonb_build_object(
        'hay_reparto_hoy', dia = any(delivery_dias),
        'salen_desde', to_char(delivery_desde, 'HH24:MI'),
        'pedidos_para_hoy_hasta', to_char(delivery_hasta_hoy, 'HH24:MI'),
        'si_pide_ahora_sale', sale_texto,
        'motivo', case
          when not (dia = any(delivery_dias)) then 'Hoy no hay reparto a domicilio (los domingos no se reparte): lo que se pide ahora sale ' || sale_texto
          when hora >= delivery_hasta_hoy then 'Los pedidos con envío para hoy se tomaron hasta las ' || to_char(delivery_hasta_hoy, 'HH24:MI') || ': lo que se pide ahora sale ' || sale_texto
          else 'Los pedidos con envío para hoy se toman hasta las ' || to_char(delivery_hasta_hoy, 'HH24:MI')
            || case when hora < delivery_desde then ' (los envíos empiezan a salir a las ' || to_char(delivery_desde, 'HH24:MI') || ')' else '' end
        end
      )
      from base4 where pickup limit 1
    )
  );
$function$;
