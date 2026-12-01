#!/usr/bin/env node
// ===========================================================================
//  ROTAR EL SECRETO DE LAS CUENTAS
// ===========================================================================
//  Cambia CUENTAS_SECRETO sin tocar las contraseñas: descifra cada hash con el
//  secreto viejo y lo vuelve a cifrar con el nuevo. No hay que repartir claves
//  temporales ni pedir a nadie que cambie la suya.
//
//  Uso:
//    node scripts/rotar-secreto.mjs --generar
//    node scripts/rotar-secreto.mjs --generar --dry-run
//    node scripts/rotar-secreto.mjs --nuevo "<secreto-de-32-o-mas>"
//    node scripts/rotar-secreto.mjs --verificar
//
//  --generar    crea un secreto aleatorio, lo escribe en pdi-astro/.env y lo
//               imprime una sola vez para copiarlo a Vercel.
//  --nuevo      usa el secreto indicado (queda en el historial del shell: si
//               se puede, preferir --generar).
//  --verificar  comprueba que todos los hashes se descifran con el secreto
//               actual. No escribe nada.
//  --dry-run    muestra lo que haría sin modificar la base ni el .env.
//
//  ORDEN EN PRODUCCIÓN (importante):
//    1. Ejecutar este script (deja la base y el .env local con el secreto nuevo).
//    2. Copiar el secreto nuevo a CUENTAS_SECRETO en Vercel y desplegar.
//    3. Mientras el despliegue viejo siga vivo, los logins fallan: el hash ya
//       está cifrado con el secreto nuevo y el servidor viejo usa el anterior.
//       Hacerlo en una ventana de mantenimiento corta.
// ===========================================================================
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { configDe, consulta, cifrar, descifrar, secretoDe } from '../../api/_cuentaBase.mjs';

function cargarEnv() {
  const ruta = fileURLToPath(new URL('../.env', import.meta.url));
  const env = {};
  for (const linea of fs.readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return { env, ruta };
}

function argumento(nombre) {
  const i = process.argv.indexOf('--' + nombre);
  return i >= 0 ? process.argv[i + 1] : null;
}

const lit = (valor) => JSON.stringify(String(valor ?? ''));
const banderas = new Set(process.argv.slice(2));

function nuevoSecreto() {
  // 36 bytes -> 48 caracteres base64url, sin caracteres que peleen con el .env.
  return crypto.randomBytes(36).toString('base64url');
}

function guardarEnEnv(ruta, secreto) {
  const texto = fs.readFileSync(ruta, 'utf8');
  const linea = `CUENTAS_SECRETO=${secreto}`;
  const actualizado = /^CUENTAS_SECRETO=.*$/m.test(texto)
    ? texto.replace(/^CUENTAS_SECRETO=.*$/m, linea)
    : texto.replace(/\s*$/, '\n' + linea + '\n');
  fs.writeFileSync(ruta, actualizado, 'utf8');
}

async function main() {
  const { env, ruta } = cargarEnv();
  const cfg = configDe(env);

  const soloVerificar = banderas.has('--verificar');
  const dryRun = banderas.has('--dry-run');

  const viejo = secretoDe(env);
  let secretoNuevo = null;
  if (!soloVerificar) {
    secretoNuevo = argumento('nuevo') || (banderas.has('--generar') ? nuevoSecreto() : null);
    if (!secretoNuevo) {
      console.error('Indica --generar o --nuevo <secreto>. Para solo comprobar: --verificar.');
      process.exit(1);
    }
    if (secretoNuevo.length < 32) {
      console.error('El secreto nuevo debe tener al menos 32 caracteres.');
      process.exit(1);
    }
    if (secretoNuevo === String(env.CUENTAS_SECRETO || '')) {
      console.error('El secreto nuevo es igual al actual: no hay nada que rotar.');
      process.exit(1);
    }
  }

  const nuevo = secretoNuevo ? secretoDe({ CUENTAS_SECRETO: secretoNuevo }) : null;

  const filas = await consulta(cfg, 'SELECT id, usuario, hash_cifrado, totp_secret FROM cuenta;');
  if (!Array.isArray(filas) || !filas.length) {
    console.error('No hay cuentas que rotar.');
    process.exit(1);
  }

  // Primera pasada: descifrar TODO con el secreto actual antes de escribir
  // nada. Si una sola fila no abre, se aborta sin dejar la tabla a medias.
  const preparadas = [];
  for (const fila of filas) {
    const id = String(fila.id || '');
    if (!/^[a-z_]+:[A-Za-z0-9_]+$/.test(id)) {
      console.error(`Identificador no válido en la tabla: ${id}`);
      process.exit(1);
    }
    let hash;
    try {
      hash = descifrar(fila.hash_cifrado, viejo);
    } catch {
      console.error(`No se pudo descifrar el hash de "${fila.usuario}" con el secreto actual.`);
      console.error('Si el secreto ya se rotó antes, restaura CUENTAS_SECRETO en .env y reintenta.');
      process.exit(1);
    }
    let totp = null;
    if (fila.totp_secret) {
      try {
        totp = descifrar(fila.totp_secret, viejo);
      } catch {
        console.error(`No se pudo descifrar el TOTP de "${fila.usuario}". Nada se ha modificado.`);
        process.exit(1);
      }
    }
    if (soloVerificar) {
      preparadas.push({ id, usuario: fila.usuario, ok: true });
      continue;
    }

    // Cifrar con el nuevo y comprobar de inmediato que el paquete abre.
    const hashNuevo = cifrar(hash, nuevo);
    if (descifrar(hashNuevo, nuevo) !== hash) {
      console.error(`La verificación del cifrado falló para "${fila.usuario}". Nada se ha modificado.`);
      process.exit(1);
    }
    const totpNuevo = totp === null ? null : cifrar(totp, nuevo);
    preparadas.push({ id, usuario: fila.usuario, hashNuevo, totpNuevo });
  }

  if (soloVerificar) {
    console.log(`Verificación correcta: ${preparadas.length} hashes se descifran con el secreto actual.`);
    return;
  }

  if (dryRun) {
    console.log(`[dry-run] se re-cifrarían ${preparadas.length} cuentas; no se escribió nada.`);
    return;
  }

  for (const p of preparadas) {
    const campos = [`hash_cifrado = ${lit(p.hashNuevo)}`];
    if (p.totpNuevo !== null) campos.push(`totp_secret = ${lit(p.totpNuevo)}`);
    await consulta(cfg, `UPDATE ${p.id} SET ${campos.join(', ')};`);
    console.log(`  ${p.usuario}: re-cifrada`);
  }

  guardarEnEnv(ruta, secretoNuevo);

  console.log('\nSecreto rotado. Cópialo a CUENTAS_SECRETO en Vercel y despliega:');
  console.log(`\n  ${secretoNuevo}\n`);
  console.log('Se muestra una sola vez. No lo pegues en el chat ni en un commit.');
  console.log('Mientras el despliegue anterior siga vivo, los inicios de sesión fallarán.');
}

main().catch((err) => {
  console.error('Error:', err?.message || err);
  process.exitCode = 1;
});
