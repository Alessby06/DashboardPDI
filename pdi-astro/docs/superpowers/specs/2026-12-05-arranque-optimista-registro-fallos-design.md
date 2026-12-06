# Diseño: arranque optimista con prueba local corta y registro único de fallos

**Fecha:** 2026-12-05  
**Proyecto:** Programa Desarrollo Infantil (PDI) — Astro  
**Estado:** Propuesto; pendiente de aprobación

## 1. Intención

Hoy una recarga con snapshot espera la respuesta de `/api/cuenta/sesion` antes de aplicar los modelos y revelar el contenido. Con 700 ms de latencia de sesión el arranque tibio tarda ~0,82–0,85 s pese a que los datos clínicos ya están en el dispositivo. Además, los fallos de conexión se anuncian desde varios módulos y se repiten en cada reintento.

El uso confirmado es **un dispositivo por persona**. El snapshot ya vive en ese dispositivo; mostrarlo antes de revalidar no añade una exposición nueva relevante. El riesgo a acotar es mostrar datos de una sesión caducada tras un periodo largo sin uso, o de un alcance que el servidor ya redujo.

## 2. Objetivos

- Aplicar el snapshot y mostrar el contenido en una recarga cuando exista una prueba local reciente (≤ 10 min desde la última **confirmación del servidor**) y el snapshot sea válido para el usuario/alcance actual.
- Mantener el contenido **legible pero sin acciones de escritura** hasta que el servidor confirme la sesión, sin sacarlo del árbol de accesibilidad.
- Revalidar en segundo plano; si hay 401, cambio de usuario, rol o alcance, limpiar y volver a la puerta actual.
- No cargar datos de red ni iniciar la capa de datos antes de la confirmación del servidor.
- Un solo `console.warn` accionable por clave de fallo, sin repetirse en cada reintento; un solo toast por causa.

## 3. No objetivos

- SSR, middleware o un rol firmado por el servidor.
- Soporte para equipos compartidos entre personas.
- Cambiar el TTL del snapshot (24 h) ni el diseño del login.
- Mostrar datos nuevos de la nube antes de autorizar.

## 4. Enfoques considerados

1. **Revelación optimista con prueba local corta (elegido).** Se guarda `{ usuario, rol, verificadoEn }` tras cada sesión confirmada por el servidor. En una recarga, si la prueba es reciente y el snapshot es válido, se monta la página con el snapshot, legible y sin acciones, y se revalida en segundo plano. Cambio medio, centrado en Bootstrap/autenticación/LoadingState.
2. **Rol verificado desde el servidor (SSR/middleware).** Más sólido, sin depender del dispositivo, pero exige cambiar el renderizado, el caché y el despliegue. Se descarta para esta fase.
3. **Mantener la puerta y acelerar solo la verificación.** Sin revelación temprana; se abarata el endpoint o se muestra solo la cáscara. Conservador, pero no resuelve la espera percibida. Se descarta porque el uso es personal.

## 5. Cómo funciona

### 5.1 Prueba de sesión reciente

- Clave: `pdi_sesion_reciente_v1` en `localStorage`.
- Contenido: `{ usuario, rol, verificadoEn }`.
- Se escribe **solo** cuando `/api/cuenta/sesion` responde `ok` (en `aplicarCuenta()`). Las navegaciones internas que usan `cuentaConfirmada` en memoria **no** refrescan la marca: el TTL mide cuánto hace que el servidor confirmó, no cuánto hace que la pestaña navega. Una recarga tras 20 minutos de uso vuelve a la puerta actual (0,8 s); es el comportamiento buscado.
- Se considera fresca si `Date.now() - verificadoEn <= 10 min` y el `usuario` coincide con el login actual.
- Se borra en logout, 401 de sesión, **401 de `/api/pdi`**, cambio de usuario y limpieza del snapshot.
- No es un token de autorización: solo habilita mostrar el snapshot local; el servidor sigue siendo la única fuente del rol.

### 5.2 Arranque rápido común

En `Bootstrap.arrancarComun()`:

1. Si hay prueba fresca y snapshot válido (`aplicarSnapshotInicial()` lo confirma), se inicializan modelos y chrome con el rol guardado, se resuelve el slug de la página y se llama a `iniciarEstadoCarga()` en modo **revalidando**.
2. `arrancarComun()` devuelve el slug **sin esperar** la sesión, para que el script de la página ejecute `montar()` y pinte el snapshot. Expone `window.PDI.sesionConfirmada` (promesa) y `window.PDI.esperarSesion()`.
3. Los scripts de página que hacen peticiones propias al montar **esperan** esa promesa antes de pedirlas. Como mínimo: `pages/voluntariados.js` (`SesionModel.cargar`), `pages/auditoria.js` (`fetchBitacora`) y `pages/cuentas.js` (`/api/cuenta/admin`). Si alguna vista no tiene contenido en el snapshot, muestra su estado de carga real, no un vacío falso.
4. En segundo plano se espera la promesa de sesión ya adelantada en el `<head>`, con **timeout de 8 s** (`AbortController`):
   - `ok` y mismo usuario/rol/alcance: se inicia `iniciarCapaDatos()`, se confirma la UI y se habilitan las acciones.
   - `ok` con otro rol **o sedes/alcance**: se limpia snapshot y prueba y se recarga para entrar por la puerta normal. Evita mantener filas fuera del alcance nuevo hasta que termine la hidratación.
   - `ok` con otro usuario: se limpia todo y se va a `/login`.
   - `401`: se limpia snapshot/prueba/marcas y se va a `/login`.
   - `5xx`, timeout o red: no se borra la sesión; se mantiene el snapshot legible y sin acciones, se muestra un toast y se reintenta con backoff (5 s → 30 s).
5. `precargarBitacora()`, `prepararPreSwap()` y la capa de datos siguen ejecutándose solo tras la confirmación.

Sin prueba fresca o sin snapshot, el camino es el actual: esperar la sesión, aplicar snapshot y revelar.

### 5.3 Lectura sin acciones, accesible

- **No se usa `inert`**: saca el contenido del árbol de accesibilidad y rompe la lectura con lector de pantalla. El contenido sigue siendo legible, seleccionable y desplazable.
- Mientras `window.PDI.__pdiRevalidando` sea verdadero, un guardián en captura intercepta `click` y `submit` **dentro de `#pdiViewContent`** y cancela las acciones (botones, enlaces, submits). No bloquea el topbar, el menú lateral ni el desplazamiento.
- Se muestra una banda persistente y accesible (`role="status"`, `aria-live="polite"`) con “Revalidando sesión…”; en 5xx/timeout cambia a “Sin conexión; reintentando…”. No es un toast.
- Al confirmar, se retira el guardián y la banda, y se habilitan las acciones. Si falla con 401, se redirige antes de habilitar.
- Tradeoff aceptado: durante la revalidación tampoco se abren detalles de solo lectura; la ventana normal es < 1 s y en una caída el usuario puede leer y desplazarse, que es lo importante.

### 5.4 Fallos, roles y toasts

- **401 de sesión y 401 de `/api/pdi`** comparten una única rutina `limpiarSesionLocal()`: borra marcas, snapshot, prueba y redirige a login. Hoy el 401 del token no borra el snapshot; se corrige para que no quede una prueba fresca apuntando a una sesión revocada.
- **5xx/timeout de sesión:** un toast propio “No se pudo revalidar la sesión”, una vez por caída, con reintento. La capa de datos no arranca, así que no compite con el toast de `db.js`.
- **Hidratación o LIVE con fallo:** conserva el toast y el backoff actuales de `db.js`.
- **Cambio de alcance/rol:** limpiar y recargar, como en 5.2.

### 5.5 Registro único de fallos

- Nuevo `src/scripts/core/registroFallos.js`:
  - `registrarFallo(clave, mensaje, detalle)`: escribe `console.warn` solo si esa clave no está registrada; devuelve si escribió.
  - `limpiarFallo(clave)`: permite volver a avisar cuando **ese** subsistema se recupera.
  - `limpiarFallos()`: limpieza total en logout.
- Claves y recuperación:
  - `conexion` / `token`: se limpian al confirmar hidratación (`cambiarEstado('ok')`).
  - `sesiones-a6`: al terminar `cargarSesiones` con éxito.
  - `acciones`: al terminar `AccionesNutricionalesView.sincronizar` con éxito.
  - `bitacora`: al responder `fetchBitacora`.
- Los reintentos esperados bajan a `console.debug`; el primer warning de cada clave conserva el detalle accionable.
- El toast de conexión sigue siendo uno por caída (`_avisoConexionMostrado`) y se rearma al volver `ok`. El toast de revalidación de sesión es distinto y tiene su propio flag.

## 6. Archivos previstos

- `src/scripts/core/Bootstrap.js`: camino rápido, `sesionConfirmada`, timeout, confirmación en segundo plano, arranque de la capa de datos tras `ok`.
- `src/scripts/auth/usuarios.js`: prueba de sesión, `limpiarSesionLocal`, timeout del fetch normal.
- `src/scripts/core/snapshot.js` y `cache.js`: limpieza compartida de snapshot/prueba.
- `src/scripts/core/LoadingState.js`: modo revalidando, banda accesible, confirmación posterior.
- `src/scripts/core/registroFallos.js` (nuevo): dedupe por clave.
- `src/scripts/core/db.js`: usar el registro y la limpieza de sesión en el 401 del token.
- `src/scripts/views/AccionesNutricionalesView.js`: registro de `acciones`.
- `src/scripts/pages/voluntariados.js`, `auditoria.js`, `cuentas.js`: esperar `sesionConfirmada` antes de sus fetches.
- `src/layouts/AppLayout.astro` + CSS: banda “Revalidando sesión…” y guardián de acciones si no vive en Bootstrap.
- `tests/`: unidad para prueba, registro y limpieza; Playwright local para arranque lento, 401, 5xx/timeout, rol/alcance y conteo de warnings.

## 7. Criterios de aceptación

1. Con prueba fresca y snapshot, una recarga con 700 ms de latencia de sesión muestra el contenido (snapshot) **antes** de la respuesta; el contenido es legible pero las acciones no responden hasta `ok`.
2. Sin prueba, prueba vencida o snapshot inválido, el comportamiento es el actual.
3. Un 401 de sesión **o del token** limpia snapshot/prueba y lleva a login.
4. Un rol o alcance distinto limpia y recarga; no se muestran filas fuera del alcance nuevo.
5. Un 5xx/timeout mantiene el contenido legible sin acciones, muestra un toast y reintenta sin borrar la sesión.
6. Páginas con fetch propio no piden red antes de `ok` (voluntariados, auditoría, cuentas).
7. Durante una caída con reintentos, se registra **un** warning por clave y **un** toast por causa; al recuperarse esa clave, un fallo posterior vuelve a registrar.
8. La suite completa, el build y el CSP pasan; las pruebas nuevas cubren el camino rápido, el 401 (sesión y token), el 5xx/timeout, el cambio de rol y el dedupe.

## 8. Riesgos y mitigación

- **Rol guardado obsoleto:** lectura sin acciones, revalidación en segundo plano y recarga si cambia el rol/alcance.
- **Carrera con la capa de datos:** no se inicia hasta `ok`; el snapshot es local y no se hidrata antes.
- **Sesión caducada mostrada:** la prueba caduca a los 10 min desde la última confirmación del servidor; el 401 limpia todo.
- **Página con datos fuera del snapshot:** su fetch espera `sesionConfirmada` y muestra un estado de carga real.
- **Regresión en otras páginas:** Playwright cubre dashboard, padrón, salud, voluntariados, auditoría/cuentas y login.
- **CSP:** si cambia el script inline del `<head>`, se sincronizan los hashes (`npm run csp:sync`).
- **Rollback:** constante `PERMITIR_ARRANQUE_OPTIMISTA`; apagarla restaura el camino actual sin tocar datos.

## 9. Decisiones dejadas al builder

- Formato exacto de la banda “Revalidando…” respetando el diseño existente.
- Si el guardián de acciones vive en Bootstrap o en un módulo `ui/` propio.
- Temporizador exacto del reintento de sesión en 5xx (se propone el mismo backoff 5 s → 30 s).
- Representación DOM del modo revalidando (`data-*`, clase o atributo) para CSS y pruebas.

## 10. Resoluciones de la revisión de builder

1. **Páginas sin contenido en el snapshot:** el camino rápido es común, pero los scripts con fetch propio esperan `window.PDI.sesionConfirmada` antes de pedir red. No se muestran vacíos falsos; se muestra su estado de carga. Playwright cubre una de esas páginas.
2. **`inert`:** descartado. La lectura se mantiene accesible; solo se bloquean clicks/submits dentro del contenido mediante un guardián en captura. La banda informa.
3. **Sesión colgada:** timeout de 8 s en el prefetch y en el fetch normal; al abortar entra en el camino 5xx (toast, lectura sin acciones, backoff).
4. **Frescura de la prueba:** se mide desde la última **respuesta del servidor**, no desde la última navegación SPA. Es deliberado: una pestaña abierta 20 min no renueva la confianza sin volver a preguntar.
5. **Cambio de rol/alcance:** se limpia snapshot y prueba y se recarga; no se mantiene contenido del alcance anterior hasta la hidratación.
6. **Toast de sesión:** distinto del toast de base de datos, con su propio flag. La capa de datos no arranca si la sesión no confirma, así que no se duplican.
7. **Reset de warnings:** por clave, no global. Cada subsistema limpia su clave al recuperarse; un `ok` global no borra las claves de otros.
8. **401 del token:** comparte `limpiarSesionLocal()` con el 401 de sesión y borra snapshot/prueba. Sin esto, la prueba fresca sobreviviría a una sesión revocada.
