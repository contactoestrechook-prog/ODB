# ODB — reglas para trabajar en este proyecto

## REGLA CON CANDADO: todo aviso de pedido suena escandaloso, en todas las máquinas (21/11/2026)

Leandro: «necesito que todos los pop-ups de ODB de pedido hagan un ruido escandaloso
en todas las máquinas, sin excepción, con candado esta regla».

- Una sola alarma: `apps/admin/app/lib/alarma-pedido.ts` (`ALARMA`, `sonarEscandalo`),
  al máximo desde el primer toque. Todo aviso de pedido suena con
  `useAlarmaHastaQueSeAtienda` (sin parar hasta que se atiende) o
  `useRafagaAlLlegar` / `sonarRafaga` (en la pantalla donde ya se trabaja), de
  `apps/admin/app/lib/usar-alarma.ts`. Nada de volumen bajo, «Más tarde», tope de
  horas ni filtro de rol o sucursal para sonar.
- «Llegó un pedido» está en TODAS las máquinas con sesión (layout: `{token && …}`) y
  lee `GET /pedidos/sin-tomar`, abierta a cualquier rol.
- El candado: `apps/api/src/pedidos/alarma-escandalosa.spec.ts`, y
  `infra/servidor/publicar.sh` lo corre antes de mandar nada (si falla, no publica).
  Un aviso nuevo de pedido va en `AVISOS_DE_PEDIDO` de esa prueba. La regla la cambia
  Leandro: nunca se arregla una falla de ese candado aflojando la prueba.

## REGLA CON CANDADO: nada de texto pegado ni datos internos en pantalla (1/12/2026)

Leandro: «no quiero más cosas así en todo el sistema de ODB a nivel gráfico», por un cobro
que se aprobó mal porque la pantalla no se entendía («súper desprolijo todo el texto, escrito
todo junto»). Vale para pantallas, ventanas, campanita, avisos al celular, WhatsApp al equipo
y papeles.

- Primero qué es y qué hay que hacer; después los datos, cada uno con su rótulo; la nota
  larga al final, una oración por renglón.
- Nunca a la vista: enlaces crudos (el archivo va en un botón), números internos de
  WhatsApp (14 cifras o `@lid`), códigos del sistema, errores técnicos, estados en inglés.
  En un mensaje al equipo, el número interno va SOLO si no hay ni teléfono ni nombre.
- Todo texto libre (lo que escribe el bot, la IA, el sistema o alguien) se muestra con
  `<TextoClaro>` (kit). Un código, con `enPalabras()`; una cantidad, con `cuantos()` («3
  ventas», nunca «venta(s)»). La regla es una sola: `apps/api/src/comun/texto-claro.ts` y su
  copia `apps/admin/app/lib/texto-claro.ts`. Lo que escribió un cliente en una charla se ve
  tal cual.
- Al guardar, cada dato en su campo: nunca pegar varios en un solo texto. Un aviso nuevo va en
  renglones (`\n`) y nombra a la persona con `nombreDeContacto()`.
- El candado: `apps/api/src/comun/texto-claro-candado.spec.ts` y `texto-claro.spec.ts`;
  `infra/servidor/publicar.sh` los corre antes de mandar nada. No se agrega una excepción
  para que pase: la decide Leandro.

## REGLA CON CANDADO: el bot cobra al final (2/12/2026)

Leandro: «el bot siempre cobra al final, ya lo habíamos hablado, solucioná de raíz». Jaqui: el
cliente contestó «Transferencia» a la lista sin precios y le llegó el alias sin total («No tengo
el monto»).

- El alias y el CBU los da SOLO el código (`derivarPago` en `apps/api/src/bot/bot.service.ts`):
  con el pedido listo y completo, con su total; o en el aviso de «listo»
  (`apps/api/src/pedidos/alias-pendiente.ts`). Sin total, nunca.
- El alias suelto (sin total) sale solo si en la charla no hay NINGUNA compra: ni pedido (tampoco
  uno cargado a mano), ni resumen, ni lista con o sin precios, ni pregunta del cierre, ni un pedido
  escrito en el mismo mensaje. Ante la duda, no sale. Las reglas: `apps/api/src/bot/cobra-al-final.ts`.
- Lo que escribe el modelo pasa por `sinAliasSinPermiso`: si trae alias o CBU que el código no dio
  en ese turno, se saca.
- El precio sale sí o sí (Leandro, 2/12/2026: «Pero por qué no le pasó precio?» → «Sí»): si el
  cliente cierra la lista sin precios (dice cómo paga o que está completa) y la respuesta no trae el
  total, el código lo pone desde la cotización; sin cotización, el bot tiene una vuelta para cotizar,
  y si ni así, la caja recibe la consulta. Las reglas: `apps/api/src/bot/precio-al-cerrar.ts`.
- El candado: `apps/api/src/bot/cobra-al-final.spec.ts` y `precio-al-cerrar.spec.ts`, y `infra/servidor/publicar.sh` los corre
  antes de mandar nada (si falla, no publica). La regla la cambia Leandro: nunca se arregla una
  falla de ese candado aflojando la prueba.

## Producción es el SERVIDOR PROPIO, no Railway (24/10/2026)

ODB se mudó a un servidor propio. Lo que usa la gente es:

- panel: `https://sistema.odbpremiummarket.com.ar`
- API: `https://api.odbpremiummarket.com.ar`
- tienda: `https://www.odbpremiummarket.com.ar`

(`panel.odbpremiummarket.com.ar` es la página del proveedor de hosting, no el
sistema.) Railway quedó de la mudanza: publicar ahí no le llega a nadie. El
24/10 una sesión publicó en Railway con el script viejo y en el panel «no
actualizó nada».

## Publicar a producción: UNA sola versión (9/10/2026)

Si dos sesiones publican desde ramas distintas, la segunda borra lo de la
primera (pasó el 9/10: el panel salió de una rama vieja y volvió la factura con
el formato anterior).

- **`main` es producción.** Toda rama nueva sale de `origin/main` actualizado.
- **Antes de publicar:** `git merge origin/main` en tu rama, pruebas, commit.
- **Publicar SOLO con el candado:**
  `scripts/publicar.sh <copia de trabajo> <api|admin|web>… "<mensaje>"`
  (ej.: `scripts/publicar.sh ~/Projects/odb-mirama api admin "Cuentas corrientes"`).
  Se niega si la copia no contiene todo `origin/main` o tiene cambios sin
  commitear. Publica en el servidor propio con `infra/servidor/publicar.sh`
  (manda el commit, compila con docker compose y levanta) y después sube esa
  versión a `main`.
- La copia es la RAÍZ del repositorio, no `apps/api`.
- Para ver que salió: una ruta nueva en `https://sistema.odbpremiummarket.com.ar/api/…`
  responde 401 (existe, pide sesión) y una inventada, 404.
- Nunca `railway up` ni `docker compose` a mano contra producción.
- Las ramas `release-1006` y `admin-multilinea` quedaron viejas: no publicar
  desde ellas.

## El manual siempre al día (10/11/2026)

Leandro: «necesito que el manual de uso odb esté siempre actualizado, que sea
muy inteligente y si lo que están pidiendo no existe en el sistema que lo
digan, que tienen que hablar con MetoGroup».

- `/manual` tiene «Preguntale al manual» (`apps/api/src/manual`). Contesta con
  tres cosas: el manual escrito, el menú del panel tal como está publicado y lo
  que se publicó en los últimos 60 días (`mantenimiento_trabajos`). Si un
  cambio reciente contradice al manual, manda el cambio. Si lo que preguntan no
  está en ninguna de las tres, dice que no existe y que hay que hablar con
  MetoGroup. Con «Pedírselo a MetoGroup» queda en Reportes del equipo y avisa
  por la campanita y por WhatsApp, igual que «Esto está mal».
- «Lo nuevo en el sistema» se arma solo con lo publicado en los últimos 30 días.
- **Quien cambia cómo se usa una pantalla cambia el manual en el mismo commit**
  (`apps/admin/app/manual/contenido.ts`). Cada paso tiene que ser algo que la
  pantalla hace hoy. `scripts/publicar.sh` avisa si se tocaron pantallas y el
  manual no.
- Una pantalla nueva entra en el menú (`GRUPOS` y `TITULOS` de
  `apps/admin/app/ui/Header.tsx`) con su bajada: de ahí sabe el manual que existe.
- **Candado del manual (26/11/2026, «Manual del dueño», «100% actualizado»):** cada
  sección dice qué pantallas explica (`pantallas: ['/ruta']`, en
  `apps/admin/app/manual/contenido.ts` y `secciones-pantallas.ts`). Con eso se
  arma «Pantalla por pantalla» y «Cómo se usa» del manual. `scripts/manual-cobertura.mjs`
  corre en `scripts/publicar.sh` y NO publica si una pantalla del menú no tiene
  sección o si una sección apunta a una pantalla que ya no está. Pantalla nueva =
  sección nueva en el mismo commit.

## Mantenimiento: cada commit entra solo al módulo (9/11/2026)

El panel tiene «Administración › Mantenimiento» (`/mantenimiento`): lo que
hizo MetoGroup cada mes contra las 6 h de abono. Lo carga
`scripts/mantenimiento-sync.mjs`, que corre solo al final de
`scripts/publicar.sh` (también a mano: `node scripts/mantenimiento-sync.mjs`).
Lee los commits de `origin/main` (sin merges ni autoguardados), así que el
mensaje del commit ES el registro que ve el dueño:

- Formato: `Área: qué se hizo, en castellano para el dueño (Nombre, d/m/aaaa: «sus palabras»)`.
  Lo de antes de los dos puntos es el título; el paréntesis dice quién lo pidió,
  cuándo y con qué palabras.
- Si fue idea nuestra: `(Propuesta de MetoGroup, d/m/aaaa)` → tipo «propuesta».
- El tipo (bug, arreglo, mejora, nuevo) y el área salen de reglas sobre el
  mensaje; el tiempo, de las sesiones de commits de ese día (estimación).
- Lo que pasa de 6 h por mes (desde `MANTENIMIENTO_DESDE`, 2026-11) se cotiza solo:
  `mantenimiento_cotizaciones`, a `MANTENIMIENTO_PRECIO_HORA` y `MANTENIMIENTO_MONEDA`
  (en apps/api/.env de ~/Projects/odb; sin precio no se cotiza). Va a Aprobaciones
  y a la campanita; la firma el dueño. Una cotización previa a un trabajo grande
  se carga a mano con `automatica = false`.
- Tabla `mantenimiento_trabajos` (db/migracion-mantenimiento.sql). Para corregir
  un trabajo mal clasificado, se edita su fila.
