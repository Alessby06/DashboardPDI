import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const vercelPath = path.resolve(rootDir, '..', 'vercel.json');

function walkHtml(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkHtml(fullPath));
    } else if (entry.name.endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results;
}

/** Hashes de los bloques <script> inline del build. */
export function calcularHashes(dirDist) {
  const hashes = new Set();
  const scriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

  for (const htmlFile of walkHtml(dirDist)) {
    const html = fs.readFileSync(htmlFile, 'utf8');
    let match;
    while ((match = scriptRe.exec(html)) !== null) {
      const body = match[1];
      if (body) {
        const digest = crypto.createHash('sha256').update(body, 'utf8').digest('base64');
        hashes.add(`'sha256-${digest}'`);
      }
    }
  }

  return [...hashes].sort();
}

/** Sustituye solo la directiva script-src; el resto del CSP se conserva. */
export function aplicarHashes(vercelRaw, hashes) {
  return vercelRaw.replace(
    /script-src\s+'self'(?:\s+'sha256-[^']+')*/,
    `script-src 'self' ${hashes.join(' ')}`,
  );
}

/**
 * Compara el CSP del archivo con los hashes del build.
 * Con `write: true` lo actualiza; con `write: false` no toca nada.
 */
export function sincronizarCsp({ distDir: dirDist, vercelPath: archivo, write = false }) {
  if (!fs.existsSync(dirDist)) {
    throw new Error(`No existe el build en ${dirDist}. Ejecuta primero astro build.`);
  }
  const hashes = calcularHashes(dirDist);
  const vercelRaw = fs.readFileSync(archivo, 'utf8');
  const updated = aplicarHashes(vercelRaw, hashes);
  const changed = updated !== vercelRaw;

  if (changed && write) fs.writeFileSync(archivo, updated, 'utf8');

  return { hashes, changed };
}

function ejecutarCli() {
  const write = process.argv.includes('--write');
  const check = process.argv.includes('--check') || !write;

  try {
    const { hashes, changed } = sincronizarCsp({ distDir, vercelPath, write });

    if (write) {
      console.log(
        changed
          ? `CSP actualizado en vercel.json con ${hashes.length} hashes únicos.`
          : `CSP ya está sincronizado (${hashes.length} hashes).`,
      );
      return;
    }

    if (changed) {
      console.error(
        `CSP desactualizado: vercel.json no coincide con los ${hashes.length} hashes del build.\n` +
        'Ejecuta `npm run csp:sync` y commitea vercel.json antes de desplegar.',
      );
      process.exitCode = 1;
      return;
    }

    console.log(`CSP verificado (${hashes.length} hashes).`);
  } catch (error) {
    console.error(error?.message || error);
    process.exitCode = 1;
  }
}

const esEjecucionDirecta = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (esEjecucionDirecta) ejecutarCli();
