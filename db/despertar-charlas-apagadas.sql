-- ============================================================
-- UNA SOLA VEZ, AL PUBLICAR «TODA PAUSA VENCE» (3/12/2026): despertar las charlas que quedaron
-- apagadas para siempre con las reglas viejas (400 el 3/12: 265 pausas del teléfono de antes del
-- 16/10, 52 contestadas desde el panel, 25 «Vos» de RESPONDE, 20 archivos, 15 consultas vencidas de
-- la regla que se sacó el 21/11 y unas 20 derivaciones). NO LE ESCRIBE A NADIE: el bot vuelve a
-- atender cuando la persona escriba, y con lo del día (no retoma lo viejo). Los contactos
-- silenciados siguen callados.
-- Se corre DESPUÉS de publicar el servidor con el arreglo (antes, el código viejo las volvería a
-- apagar con el «Vos» viejo de RESPONDE).
-- ============================================================

-- ---------- 1) EN LA BASE DE ODB (utemmsmuwocerhmuxrbs) ----------
-- copia para deshacer: update bot_conversaciones c set bot_activo = r.bot_activo, derivada_motivo = r.derivada_motivo,
--   derivacion_vence_en = r.derivacion_vence_en, resuelta_en = r.resuelta_en from respaldo_charlas_apagadas_20261203 r
--   where r.linea = c.linea and r.telefono = c.telefono;
create table if not exists public.respaldo_charlas_apagadas_20261203 as
  select linea, telefono, bot_activo, derivada_en, derivada_motivo, derivacion_vence_en, atendida_por, resuelta_en, now() as copiado_en
    from public.bot_conversaciones
   where bot_activo = false;

-- los proveedores que una persona había pausado a mano (Porti, City, ViandaSur, Los Jazmines, Luvik,
-- Fecovita… 18 el 3/12) quedan SILENCIADOS: era la intención de la pausa, y despiertos el bot les
-- contestaría «Buenas tardes.» o «Recibimos las ofertas» a cada difusión (simulado el 3/12).
-- Para deshacer: quitarles 'silenciado' a los de respaldo_silenciados_20261203.
create table if not exists public.respaldo_silenciados_20261203 as
  select k.telefono, k.etiquetas, now() as copiado_en
    from public.bot_contactos k
   where k.tipo = 'proveedor' and not ('silenciado' = any (coalesce(k.etiquetas, '{}')))
     and exists (select 1 from public.bot_conversaciones c where c.telefono = k.telefono and c.bot_activo = false and c.derivacion_vence_en is null);
update public.bot_contactos k
   set etiquetas = array_append(coalesce(k.etiquetas, '{}'), 'silenciado')
 where k.telefono in (select telefono from public.respaldo_silenciados_20261203);

-- (como se corrió el 3/12 a las 17:27, publicado en horario de atención) no se prenden de un
-- golpe: se les pone plazo y las devuelve el reloj del servidor (reanudarPausasVencidas), cada una
-- con su copia a la app y su retoma. La que alguien pausó hace menos de media hora conserva lo que
-- le queda; las sin fecha de pausa vuelven ya.
update public.bot_conversaciones c
   set derivacion_vence_en = case when c.derivada_en is null then now() else greatest(now(), c.derivada_en + interval '30 minutes') end
 where c.bot_activo = false
   and c.derivacion_vence_en is null
   and c.telefono not like '%@g.us'
   and not exists (select 1 from public.bot_contactos k where k.telefono = c.telefono and 'silenciado' = any (coalesce(k.etiquetas, '{}')));
-- las que ya tienen plazo las devuelve el reloj del servidor (reanudarPausasVencidas), con su retoma

-- ---------- 2) EN LA BASE DE RESPONDE (smcghyecpzzimadtuern), en UNA sola llamada ----------
-- la app pasa a mostrar «IA» en los contactos de ODB: el estado de verdad es el de ODB, y cada pausa
-- nueva se vuelve a copiar con su línea (odb_interruptor). La marca evita que cada cambio le avise a ODB.
-- select set_config('responde.desde_puente', 'si', true);
-- update responde.contacts c set modo_humano = false, modo_humano_hasta = null
--  where c.tenant_id = (select id from responde.tenants where slug = 'odb') and c.modo_humano;
