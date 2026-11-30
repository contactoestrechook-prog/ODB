-- PARA CUÁNTAS PERSONAS ES CADA PICADA (Leandro, 30/11/2026: «En cada picada hay que poner
-- para cuántas personas son»). Los números los dio Jaqueline Cuadrado ese día: la Box, pican
-- 3; la XL, 6; la XXL, 8.
--
-- Va en un campo propio y NO en la descripción: el agente que completa fichas
-- (agente.service.ts y la herramienta enrich_metadata) puede reescribir la descripción, y el
-- panel no la deja editar. Sin número (null) no se muestra nada: no se inventa. Todavía no lo
-- tienen Picada Solo quesos (L10001) ni las dos Picada San Valentín (L10157 y L12396).
--
-- Lo usan apps/api/src/comun/pican.ts (tarjetas, textos y avisos del bot) y la ficha de la
-- tienda (catalogo.service.ts). Va ANTES de publicar la API, que ya lee esta columna.

alter table public.productos add column if not exists pican_personas smallint;

alter table public.productos drop constraint if exists productos_pican_personas_ok;
alter table public.productos add constraint productos_pican_personas_ok
  check (pican_personas between 1 and 100);

comment on column public.productos.pican_personas is
  'Picadas: cuántas personas pican (no es una comida). Null = no se sabe y no se muestra.';

update public.productos p
   set pican_personas = v.personas
  from (values ('L3652', 3), ('L4418', 6), ('L4429', 8)) as v(sku, personas)
 where p.sku = v.sku;
