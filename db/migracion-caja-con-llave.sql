-- CAJAS CON LLAVE (Leandro, 3/12/2026): «ODB tiene que tener una caja Administración
-- habilitada» y «la tiene que abrir Jaqueline, Juan, Ana, Romina».
--
-- cajas.permiso: si tiene algo, esa caja la ven, la abren, la cierran y le cargan
-- movimientos SOLO las personas que tienen ese mismo texto en usuarios.permisos (lo
-- controla la API: caja.service.ts › puedeUsarCaja). Ni el rol de dueño alcanza.
-- Vacío = como siempre, la usa cualquiera de la caja.
--
-- Aditiva: la API vieja no lee la columna y sigue andando igual. Se aplica ANTES de
-- publicar la API nueva, que la lee al listar las cajas.

alter table cajas add column if not exists permiso text;

comment on column cajas.permiso is
  'Llave de la caja: solo la usan quienes tienen este permiso en usuarios.permisos (vacío = cualquiera de la caja). 3/12/2026.';

-- Los datos (se cargan aparte, en la base real, con el mismo cambio):
--   update cajas set permiso = 'caja_administracion' where nombre = 'Caja Administración';
--   y 'caja_administracion' en usuarios.permisos de Jaqueline Cuadrado, Juan Pablo
--   Fernandez, Anabella y Romina.
