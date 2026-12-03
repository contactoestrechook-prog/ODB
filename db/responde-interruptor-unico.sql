-- ============================================================
-- UN SOLO INTERRUPTOR ENTRE ODB Y LA APP DE RESPONDE (Leandro, 3/12/2026, «Sí, armalo»)
-- SE CORRE EN LA BASE DE RESPONDE (smcghyecpzzimadtuern), NO en la de ODB.
--
-- Había dos interruptores que no coincidían: el bot_activo de cada charla en ODB y el IA/Vos de cada
-- contacto en la app. Desde el 6/10 solo se copiaban en la línea general: en la local la app mostraba
-- «IA» con el bot apagado desde el 28/10 (Vany, La Providencia 287) y nadie le contestaba. Y ODB
-- copiaba el «Vos» de acá en cada mensaje: un «Vos» viejo apagaba el bot para siempre (322 contactos
-- de ODB en «Vos» el 3/12). Ahora manda ODB:
--   1) odb_interruptor: ODB pone IA/Vos al contacto que la app muestra EN ESA LÍNEA (contacts.linea;
--      sin línea = la general). Si la app lo muestra en la otra línea, no se toca: ese interruptor es
--      el de la otra charla.
--   2) avisar_interruptor: cuando en la app tocan IA/Vos (o escriben, que la pone en «Vos»), o vence
--      un «hasta», se le avisa a ODB en el momento (POST a puentes_externos.aviso_interruptor_url con
--      la clave del puente). Lo que cambia ODB no rebota: sus funciones marcan la transacción.
-- Las funciones viejas (odb_pausar_contacto / odb_reactivar_contacto) quedan para el código de ODB
-- anterior a este cambio, también marcadas.
-- Se deshace con: drop trigger trg_avisar_interruptor on responde.contacts;
--                 update responde.puentes_externos set aviso_interruptor_url = null;
-- ============================================================

alter table responde.puentes_externos add column if not exists aviso_interruptor_url text;

-- 1) ODB → app
create or replace function public.odb_interruptor(
  p_clave text, p_whatsapp_id text, p_linea text, p_principal boolean, p_modo_humano boolean, p_nombre text default null
) returns jsonb
language plpgsql security definer set search_path to 'responde', 'public' as $$
declare
  v_tenant uuid;
  v_base text := split_part(p_whatsapp_id, '@', 1);
  v_n int := 0;
  v_existe boolean;
begin
  select tenant_id into v_tenant from responde.puentes_externos where clave = p_clave;
  if v_tenant is null then raise exception 'clave de puente inválida'; end if;
  -- el cambio viene de ODB: el aviso de vuelta no sale
  perform set_config('responde.desde_puente', 'si', true);
  update responde.contacts c
     set modo_humano = p_modo_humano, modo_humano_hasta = null
   where c.tenant_id = v_tenant
     and (c.whatsapp_id = p_whatsapp_id or split_part(c.whatsapp_id, '@', 1) = v_base)
     and (c.linea = p_linea or (c.linea is null and p_principal))
     and c.modo_humano is distinct from p_modo_humano;
  get diagnostics v_n = row_count;
  -- una persona contestó antes de que el contacto exista acá: se crea en «Vos», en su línea
  if p_modo_humano then
    select exists (select 1 from responde.contacts c where c.tenant_id = v_tenant
                     and (c.whatsapp_id = p_whatsapp_id or split_part(c.whatsapp_id, '@', 1) = v_base)) into v_existe;
    if not v_existe then
      insert into responde.contacts (tenant_id, whatsapp_id, nombre, etapa, fase_descubrimiento, origen, cantidad_mensajes, info_extraida, last_interaction, modo_humano, linea)
      values (v_tenant, p_whatsapp_id, nullif(p_nombre, ''), 'nuevo', 'rompimiento_hielo', 'whatsapp', 0, '{}'::jsonb, now(), true, p_linea)
      on conflict (tenant_id, whatsapp_id) do nothing;
      get diagnostics v_n = row_count;
    end if;
  end if;
  return jsonb_build_object('actualizados', v_n, 'modo_humano', p_modo_humano);
end $$;

grant execute on function public.odb_interruptor(text, text, text, boolean, boolean, text) to anon, authenticated, service_role;

-- las viejas, marcadas para que tampoco reboten mientras quede código que las use
create or replace function public.odb_pausar_contacto(p_clave text, p_whatsapp_id text, p_nombre text default null)
returns jsonb language plpgsql security definer set search_path to 'responde', 'public' as $function$
declare v_tenant uuid; v_id uuid; v_base text := split_part(p_whatsapp_id, '@', 1);
begin
  select tenant_id into v_tenant from responde.puentes_externos where clave = p_clave;
  if v_tenant is null then raise exception 'clave de puente inválida'; end if;
  perform set_config('responde.desde_puente', 'si', true);
  update responde.contacts set modo_humano = true
   where tenant_id = v_tenant and (whatsapp_id = p_whatsapp_id or split_part(whatsapp_id, '@', 1) = v_base);
  select id into v_id from responde.contacts
   where tenant_id = v_tenant and (whatsapp_id = p_whatsapp_id or split_part(whatsapp_id, '@', 1) = v_base) limit 1;
  if v_id is null then
    insert into responde.contacts (tenant_id, whatsapp_id, nombre, etapa, fase_descubrimiento, origen, cantidad_mensajes, info_extraida, last_interaction, modo_humano)
    values (v_tenant, p_whatsapp_id, nullif(p_nombre, ''), 'nuevo', 'rompimiento_hielo', 'whatsapp', 0, '{}'::jsonb, now(), true)
    on conflict (tenant_id, whatsapp_id) do update set modo_humano = true
    returning id into v_id;
  end if;
  return jsonb_build_object('contact_id', v_id, 'modo_humano', true);
end $function$;

create or replace function public.odb_reactivar_contacto(p_clave text, p_whatsapp_id text)
returns jsonb language plpgsql security definer set search_path to 'responde', 'public' as $function$
declare v_tenant uuid; v_n int; v_base text := split_part(p_whatsapp_id, '@', 1);
begin
  select tenant_id into v_tenant from responde.puentes_externos where clave = p_clave;
  if v_tenant is null then raise exception 'clave de puente inválida'; end if;
  perform set_config('responde.desde_puente', 'si', true);
  update responde.contacts set modo_humano = false
   where tenant_id = v_tenant and (whatsapp_id = p_whatsapp_id or split_part(whatsapp_id, '@', 1) = v_base);
  get diagnostics v_n = row_count;
  return jsonb_build_object('actualizados', v_n, 'modo_humano', false);
end $function$;

-- 2) app → ODB
create or replace function responde.avisar_interruptor() returns trigger
language plpgsql security definer set search_path to 'responde', 'public' as $$
declare v_url text; v_clave text;
begin
  if coalesce(current_setting('responde.desde_puente', true), '') = 'si' then return new; end if;
  select p.aviso_interruptor_url, p.clave into v_url, v_clave
    from responde.puentes_externos p
   where p.tenant_id = new.tenant_id and p.aviso_interruptor_url is not null
   limit 1;
  if v_url is null then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('whatsapp_id', new.whatsapp_id, 'linea', new.linea, 'modo_humano', coalesce(new.modo_humano, false), 'hasta', new.modo_humano_hasta),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-puente-clave', v_clave),
    timeout_milliseconds := 8000
  );
  return new;
end $$;

drop trigger if exists trg_avisar_interruptor on responde.contacts;
create trigger trg_avisar_interruptor
  after update of modo_humano on responde.contacts
  for each row when (old.modo_humano is distinct from new.modo_humano)
  execute function responde.avisar_interruptor();

-- el aviso de ODB va a su servidor (solo el puente de ODB lo tiene: las demás empresas no avisan a nadie)
-- update responde.puentes_externos set aviso_interruptor_url = 'https://api.odbpremiummarket.com.ar/bot/responde/interruptor'
--  where tenant_id = (select id from responde.tenants where slug = 'odb');
-- (se prende DESPUÉS de publicar el servidor de ODB con este cambio: antes, la ruta no existe)
