-- ACTUALIZAR STOCK Y PRECIOS CON LOS ARCHIVOS DEL LOCAL (Leandro, 12/12/2026: «un módulo
-- para que puedan subir ellos archivos como los que subo por acá y se actualice stock y
-- lista de precios, solo dueños lo pueden hacer, tiene que funcionar a la perfección»).
--
-- Hasta hoy la carga la hacía MetoGroup con scripts/sistema-viejo (simular-csv.py y
-- aplicar-csv.sql). Ahora la hace un dueño desde «Actualizar stock y precios»: el
-- navegador lee los archivos, la API arma el plan con las mismas reglas
-- (apps/api/src/abastecimiento/carga-del-local.ts) y estas dos funciones leen la base de
-- una sola vez y aplican el plan, todo o nada.
--
--   1. carga_del_local_base(): lo que hay hoy (productos, precio vigente, cuáles se cambiaron a mano, barras).
--   2. aplicar_carga_del_local(plan, usuario, ensayo).

-- ============================================================
-- 1. LO QUE HAY HOY, EN UNA SOLA LECTURA
-- ============================================================
-- Son 20.000 productos, 19.000 precios y 9.600 barras: de a páginas de mil serían
-- cincuenta consultas, y entre una y otra la base puede cambiar. Así es una foto.
-- Cada producto va como [id, sku, nombre, código del local, activo, costo, categoría, PLU].
create or replace function public.carga_del_local_base()
returns jsonb
language sql
stable
set search_path = public
set statement_timeout to '60s'
as $fn$
  select jsonb_build_object(
    'lista_id', (select id from listas_precios where es_base order by orden limit 1),
    'productos', (select coalesce(jsonb_agg(jsonb_build_array(p.id, p.sku, p.nombre, p.codigo_legacy, p.activo, p.costo, p.categoria_id, p.plu) order by p.id), '[]'::jsonb)
                    from productos p),
    -- el precio que rige hoy en la lista base (Minorista)
    'precios', (select coalesce(jsonb_object_agg(x.producto_id, x.precio), '{}'::jsonb)
                  from (select distinct on (pr.producto_id) pr.producto_id, pr.precio
                          from precios pr
                         where pr.lista_id = (select id from listas_precios where es_base order by orden limit 1)
                           and pr.vigente_desde <= now()
                         order by pr.producto_id, pr.vigente_desde desc, pr.id desc) x),
    -- los que alguien cambió a mano en NÚCLEO después de la última carga de precios: la carga
    -- los vuelve al precio del local, y el dueño tiene que verlo antes de aplicar. (Un precio
    -- con creado_por anterior a la última carga no es «a mano»: las cargas de junio a octubre
    -- grababan con el usuario del dueño.)
    'a_mano', (select coalesce(jsonb_agg(x.producto_id), '[]'::jsonb)
                 from (select distinct on (pr.producto_id) pr.producto_id, pr.creado_por, pr.vigente_desde
                         from precios pr
                        where pr.lista_id = (select id from listas_precios where es_base order by orden limit 1)
                          and pr.vigente_desde <= now()
                        order by pr.producto_id, pr.vigente_desde desc, pr.id desc) x
                where x.creado_por is not null
                  and x.vigente_desde > coalesce((select max(a.creado_en) from auditoria a
                                                   where (a.accion = 'importacion_sistema_viejo_aplicada' and a.entidad_id not like 'crack-si-%')
                                                      or (a.accion = 'carga_del_local_aplicada' and a.datos_despues->>'con_lista' = 'true')), '-infinity'::timestamptz)),
    'barras', (select coalesce(jsonb_object_agg(b.codigo, b.producto_id), '{}'::jsonb) from codigos_barras b)
  );
$fn$;

revoke all on function public.carga_del_local_base() from public, anon, authenticated;
grant execute on function public.carga_del_local_base() to service_role;

-- ============================================================
-- 2. APLICAR LA CARGA
-- ============================================================
-- p_plan (lo arma cuerpoParaLaBase, en carga-del-local.ts):
--   { puesta:    { sucursal_id, referencia, corte, stock: [...], ventas: [...] },   ← el de aplicar_puesta_al_dia
--     articulos: null (este local no manda la lista) o
--                { unir:           [{ codigo, producto_id }],
--                  altas:          [{ codigo, nombre, categoria_id, es_alcohol, precio, costo, alicuota_iva, plu, stock, barras: [..] }],
--                  costos:         [{ producto_id, costo }],
--                  precios:        [{ producto_id, precio }],
--                  barras_nuevas:  [{ barra, producto_id }],
--                  barras_de_caja: [{ barra, producto_id }] } }
--
-- El orden importa:
--   · Primero el stock y las ventas, con aplicar_puesta_al_dia (la misma de siempre: valida
--     el local y el corte, aplica la diferencia y deja su renglón en auditoria, que es el
--     que miran «de cuándo es el stock» y la carga siguiente). Va primero porque las altas
--     dejan movimientos de stock de este momento, y ella frena si ve uno posterior al corte.
--   · Después los artículos: unir, altas, costos, precios y barras.
-- Los precios son una vigencia NUEVA en la lista base; nunca se pisa ni se borra una
-- anterior (el 11/8 se perdió el historial así). Van sin creado_por, como toda carga: quién
-- la hizo queda en auditoria.
-- Todo en una transacción. En auditoria queda `carga_del_local_aplicada`, con el detalle
-- para deshacer: cada precio con el que había, cada alta, cada producto unido, cada barra.
-- p_ensayo = true: hace todo, termina con un error que trae los números y vuelve todo
-- atrás (el método de siempre para probar contra la base real).
create or replace function public.aplicar_carga_del_local(p_plan jsonb, p_usuario uuid default null, p_ensayo boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '300s'
as $fn$
declare
  v_puesta jsonb := p_plan->'puesta';
  a jsonb := case when jsonb_typeof(p_plan->'articulos') = 'object' then p_plan->'articulos' end;
  v_suc uuid := (v_puesta->>'sucursal_id')::uuid;
  v_ref text := v_puesta->>'referencia';
  v_lista uuid;
  e jsonb; v_barra text; v_prod uuid; v_stock numeric;
  r_puesta jsonb;
  n_unidos int := 0; n_altas int := 0; n_costos int := 0; n_precios int := 0; n_barras int := 0; n_cajas int := 0;
  d_unidos jsonb := '[]'::jsonb; d_altas jsonb := '[]'::jsonb; d_costos jsonb := '[]'::jsonb;
  d_precios jsonb := '[]'::jsonb; d_barras jsonb := '[]'::jsonb; d_cajas jsonb := '[]'::jsonb;
  v_res jsonb;
begin
  if v_puesta is null or v_suc is null or coalesce(v_ref, '') = '' then
    raise exception 'Plan incompleto: falta el local o la referencia';
  end if;
  -- una sola carga a la vez: el catálogo y los precios son de todos los locales
  perform pg_advisory_xact_lock(hashtext('carga_del_local'));

  -- 1. stock y ventas
  r_puesta := aplicar_puesta_al_dia(v_puesta, p_usuario);

  if a is not null then
    select id into v_lista from listas_precios where es_base order by orden limit 1;
    if v_lista is null then raise exception 'No hay una lista de precios base'; end if;

    -- 2. UNIR: el artículo del local que NÚCLEO ya tenía sin código (lo creó al cargar una
    --    factura) recibe el código; no se crea otro
    for e in select * from jsonb_array_elements(coalesce(a->'unir', '[]'::jsonb)) loop
      if exists (select 1 from productos where codigo_legacy = e->>'codigo') then
        raise exception 'El código % ya lo tiene otro producto: volvé a subir los archivos', e->>'codigo';
      end if;
      update productos set codigo_legacy = e->>'codigo' where id = (e->>'producto_id')::uuid and codigo_legacy is null;
      if not found then
        raise exception 'El producto que se iba a unir con el código % ya tiene otro código: volvé a subir los archivos', e->>'codigo';
      end if;
      n_unidos := n_unidos + 1;
      d_unidos := d_unidos || jsonb_build_object('producto_id', e->>'producto_id', 'codigo', e->>'codigo');
    end loop;

    -- 3. ALTAS: el producto, su precio, su stock en este local y sus barras de unidad
    for e in select * from jsonb_array_elements(coalesce(a->'altas', '[]'::jsonb)) loop
      if exists (select 1 from productos where codigo_legacy = e->>'codigo' or sku = 'L' || (e->>'codigo')) then
        raise exception 'El artículo % ya está en NÚCLEO: volvé a subir los archivos', e->>'codigo';
      end if;
      if coalesce((e->>'precio')::numeric, 0) < 100 or coalesce(btrim(e->>'nombre'), '') = '' then
        raise exception 'El artículo % no tiene nombre o precio: no se puede crear', e->>'codigo';
      end if;
      insert into productos (sku, nombre, categoria_id, es_alcohol, codigo_legacy, activo, costo, alicuota_iva, plu)
      values ('L' || (e->>'codigo'), btrim(e->>'nombre'), nullif(e->>'categoria_id', '')::uuid, coalesce((e->>'es_alcohol')::boolean, false),
              e->>'codigo', true, nullif((e->>'costo')::numeric, 0), coalesce((e->>'alicuota_iva')::numeric, 21),
              case when nullif(e->>'plu', '') is not null and not exists (select 1 from productos where plu = e->>'plu') then e->>'plu' end)
      returning id into v_prod;
      insert into precios (lista_id, producto_id, precio, vigente_desde) values (v_lista, v_prod, (e->>'precio')::numeric, now());
      v_stock := coalesce((e->>'stock')::numeric, 0);
      if v_stock > 0 then
        perform registrar_movimiento(v_prod, v_suc, 'ajuste', v_stock, 'Alta desde el sistema del local (' || v_ref || ')', 'importacion', v_ref, p_usuario);
      end if;
      for v_barra in select * from jsonb_array_elements_text(coalesce(e->'barras', '[]'::jsonb)) loop
        insert into codigos_barras (codigo, producto_id) values (v_barra, v_prod) on conflict do nothing;
      end loop;
      n_altas := n_altas + 1;
      d_altas := d_altas || jsonb_build_object('producto_id', v_prod, 'codigo', e->>'codigo');
    end loop;

    -- 4. COSTOS: solo el que sigue vacío (el de NÚCLEO sale de sus facturas y vale más)
    with puestos as (
      update productos p set costo = (f->>'costo')::numeric
        from jsonb_array_elements(coalesce(a->'costos', '[]'::jsonb)) f
       where p.id = (f->>'producto_id')::uuid and coalesce(p.costo, 0) = 0 and (f->>'costo')::numeric > 0
      returning p.id
    )
    select count(*), coalesce(jsonb_agg(id), '[]'::jsonb) into n_costos, d_costos from puestos;

    -- 5. PRECIOS: vigencia nueva en la lista base, solo si de verdad cambia
    with nuevos as (
      select distinct on ((f->>'producto_id')::uuid) (f->>'producto_id')::uuid producto_id, (f->>'precio')::numeric precio
        from jsonb_array_elements(coalesce(a->'precios', '[]'::jsonb)) f
       where (f->>'precio')::numeric >= 100
       order by (f->>'producto_id')::uuid
    ), actuales as (
      select n.producto_id, n.precio,
             (select pr.precio from precios pr
               where pr.lista_id = v_lista and pr.producto_id = n.producto_id and pr.vigente_desde <= now()
               order by pr.vigente_desde desc, pr.id desc limit 1) antes
        from nuevos n join productos p on p.id = n.producto_id
    ), puestos as (
      insert into precios (lista_id, producto_id, precio, vigente_desde)
      select v_lista, producto_id, precio, now() from actuales where antes is null or abs(antes - precio) >= 0.01
      returning id, producto_id, precio
    )
    select count(*), coalesce(jsonb_agg(jsonb_build_object('precio_id', p.id, 'producto_id', p.producto_id, 'precio', p.precio, 'antes', ac.antes)), '[]'::jsonb)
      into n_precios, d_precios
      from puestos p join actuales ac using (producto_id);

    -- 6. BARRAS: la de la unidad que faltaba; y se saca la de la caja que estaba puesta como unidad
    with puestas as (
      insert into codigos_barras (codigo, producto_id)
      select f->>'barra', (f->>'producto_id')::uuid from jsonb_array_elements(coalesce(a->'barras_nuevas', '[]'::jsonb)) f
      on conflict do nothing
      returning codigo, producto_id
    )
    select count(*), coalesce(jsonb_agg(jsonb_build_object('barra', codigo, 'producto_id', producto_id)), '[]'::jsonb) into n_barras, d_barras from puestas;

    with sacadas as (
      delete from codigos_barras b
       using jsonb_array_elements(coalesce(a->'barras_de_caja', '[]'::jsonb)) f
       where b.codigo = f->>'barra' and b.producto_id = (f->>'producto_id')::uuid
      returning b.codigo, b.producto_id
    )
    select count(*), coalesce(jsonb_agg(jsonb_build_object('barra', codigo, 'producto_id', producto_id)), '[]'::jsonb) into n_cajas, d_cajas from sacadas;
  end if;

  v_res := jsonb_build_object(
    'referencia', v_ref, 'con_lista', a is not null,
    'stock_ajustes', r_puesta->'stock_ajustes', 'stock_sube', r_puesta->'stock_sube', 'stock_baja', r_puesta->'stock_baja',
    'ventas_renglones', r_puesta->'ventas_renglones',
    'unidos', n_unidos, 'altas', n_altas, 'costos', n_costos, 'precios', n_precios, 'barras_nuevas', n_barras, 'barras_de_caja', n_cajas);

  insert into auditoria (usuario_id, accion, entidad, entidad_id, datos_antes, datos_despues)
  values (p_usuario, 'carga_del_local_aplicada', 'sucursal', v_ref,
    -- lo que había: el precio anterior de cada producto que cambió
    jsonb_build_object('precios', (select coalesce(jsonb_agg(jsonb_build_object('producto_id', x->'producto_id', 'precio', x->'antes')), '[]'::jsonb) from jsonb_array_elements(d_precios) x)),
    v_res || jsonb_build_object('sucursal_id', v_suc, 'corte', v_puesta->>'corte',
      -- para deshacer: borrar los precio_id, quitar el código a los unidos, y las altas y barras de esta carga
      'detalle', jsonb_build_object('unidos', d_unidos, 'altas', d_altas, 'costos', d_costos, 'precios', d_precios, 'barras_nuevas', d_barras, 'barras_de_caja', d_cajas)));

  if p_ensayo then
    raise exception 'ENSAYO OK (se vuelve todo atrás): %', v_res::text;
  end if;
  return v_res;
end $fn$;

revoke all on function public.aplicar_carga_del_local(jsonb, uuid, boolean) from public, anon, authenticated;
grant execute on function public.aplicar_carga_del_local(jsonb, uuid, boolean) to service_role;
