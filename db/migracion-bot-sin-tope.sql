-- SIN TOPE EN EL PEDIDO DEL BOT (Leandro, 16/12/2026: «sacá ese tope por ahora y que lea bien… borrala
-- de raíz, no pongas parches»).
--
-- confirmar_cotizacion_bot rechazaba cualquier renglón de más de 60 unidades («Cantidad invalida»): era
-- el mismo tope de 60 que tenía el bot en el código (ODB_BOT_MAX_UNIDADES), y con 15 packs de
-- Villavicencio 500 (180 botellas, Los Talas lote 15) el pedido no podía entrar nunca.
--
-- Se toma la función tal como está en la base y se le borra SOLO « or cantidad>60». Lo demás queda
-- igual: cantidad vacía, cero o negativa sigue rechazada, y lo que no se vende por peso tiene que ser
-- entero. Se puede correr más de una vez: si ya no tiene el tope, no hace nada.
-- md5(pg_get_functiondef) antes: a7e0d37a80228f042a975126e089da8a (16/12/2026).
do $$
declare
  d text := pg_get_functiondef('public.confirmar_cotizacion_bot(uuid,text,text,text,text,numeric)'::regprocedure);
begin
  if position(' or cantidad>60' in d) = 0 then
    raise notice 'confirmar_cotizacion_bot ya no tiene el tope de 60';
    return;
  end if;
  execute replace(d, ' or cantidad>60', '');
end $$;
