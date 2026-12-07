-- ============================================================
-- EL SISTEMA QUEDA SIEMPRE ABIERTO (Leandro, 5/12/2026: «Tiene que quedar siempre abierto, ya lo
-- hablamos»). Juan Pablo no podía asignarles pedidos a los chicos: salían del programa sin
-- cerrarlo (WhatsApp, el celular bloqueado) y a los 3 minutos figuraban cerrados.
--
-- Desde ahora la sesión de un aparato figura abierta todo el día en que entró, aunque el celular
-- esté guardado, hasta que toque «Salir» (apps/api/src/conexiones/conexiones.ts, sesionAbierta).
-- cerrada_en: cuándo tocó «Salir» en ese aparato; si después vuelve a entrar, la señal nueva es
-- posterior y vuelve a figurar abierto.
-- ============================================================

alter table public.conexiones_equipo add column if not exists cerrada_en timestamptz;
