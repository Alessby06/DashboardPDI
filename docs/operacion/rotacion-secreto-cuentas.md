# Rotación de `CUENTAS_SECRETO`

El secreto de las cuentas cifra los hashes de contraseña (AES-256-GCM) y deriva
de `CUENTAS_SECRETO`. Si se filtra —una copia del `.env`, un backup del
repositorio, una captura de pantalla— hay que cambiarlo **sin obligar a nadie a
cambiar su contraseña**.

Para eso está `pdi-astro/scripts/rotar-secreto.mjs`: descifra cada hash con el
secreto viejo y lo vuelve a cifrar con el nuevo. Los hashes Argon2id no se
tocan, así que las contraseñas siguen siendo válidas.

## Cuándo rotar

- El `.env` salió del equipo donde debería estar (commit, ZIP, chat, backup).
- Cambió la persona que administra el servidor.
- Se sospecha lectura de la tabla `cuenta` con las credenciales del servidor.

No hay que rotarlo al cambiar la contraseña de `pdi_web` ni la de `pdi_auth`:
el secreto es independiente a propósito.

## Procedimiento (producción)

1. **Ventana de mantenimiento corta.** Mientras el despliegue viejo siga vivo,
   los inicios de sesión fallarán: el servidor viejo usa el secreto anterior y
   los hashes ya están cifrados con el nuevo.

2. Comprobar que el secreto actual abre todos los hashes:

   ```powershell
   cd pdi-astro
   node scripts/rotar-secreto.mjs --verificar
   ```

3. Rotar (genera el secreto, re-cifra y actualiza `pdi-astro/.env`):

   ```powershell
   node scripts/rotar-secreto.mjs --generar
   ```

   Imprime el secreto nuevo **una sola vez**. No lo pegues en un chat ni en un
   commit. Si prefieres fijarlo tú, usa `--nuevo "<secreto>"` (queda en el
   historial del shell) o `--dry-run` para ver qué haría.

4. Copiar el secreto a `CUENTAS_SECRETO` en Vercel (Settings → Environment
   Variables, Production y Preview) y desplegar.

5. Verificar: iniciar sesión con una cuenta conocida y abrir `/perfil`. Si
   responde 401 con cualquier contraseña, revisar que Vercel tenga el valor
   nuevo y que el despliegue haya terminado.

6. Rotar también el resto de secretos que estuvieran en la misma copia
   (`SURREAL_AUTH_PASS`, `CUENTAS_SECRETO` de otros entornos). Un secreto que
   llegó a un remoto está comprometido desde ese momento.

## Reversión

No hay vuelta atrás automática: la base ya está cifrada con el secreto nuevo.
Si el despliegue nuevo falla, el arreglo es corregir la variable en Vercel, no
volver al secreto anterior. Guarda el secreto nuevo en el gestor de secretos
del equipo antes de cerrar la ventana.

## Qué NO arregla

- No cambia las contraseñas de las personas.
- No sustituye el aislamiento de la base de cuentas: el usuario del navegador
  (`pdi_web`) no puede autenticarse contra `pdi_auth_ns`, y eso hay que
  mantenerlo así.
- No protege contra un volcado de la tabla `cuenta` **junto con** el `.env`:
  con ambos, los hashes se descifran. Para eso están la rotación y el control
  de acceso a los backups.
