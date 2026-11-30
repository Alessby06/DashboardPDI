import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calcularHashes, sincronizarCsp } from '../scripts/sync-csp-hashes.mjs';

function temporal() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pdi-csp-'));
}

test('calcula solo los scripts inline, no los que tienen src', () => {
  const dir = temporal();
  try {
    fs.mkdirSync(path.join(dir, 'dist', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'index.html'),
      '<script>console.log("a")</script><script src="/x.js"></script>');
    fs.writeFileSync(path.join(dir, 'dist', 'sub', 'page.html'),
      '<script> console.log("b") </script>');

    const hashes = calcularHashes(path.join(dir, 'dist'));
    assert.equal(hashes.length, 2);
    assert.ok(hashes.every((hash) => /^'sha256-/.test(hash)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check no muta el archivo; write actualiza solo script-src', () => {
  const dir = temporal();
  try {
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<script>console.log("a")</script>');
    const vercel = path.join(dir, 'vercel.json');
    const original = JSON.stringify({
      headers: [{
        key: 'Content-Security-Policy',
        value: "default-src 'self'; script-src 'self'; style-src 'self'",
      }],
    }, null, 2);
    fs.writeFileSync(vercel, original);

    const check = sincronizarCsp({ distDir: path.join(dir, 'dist'), vercelPath: vercel, write: false });
    assert.equal(check.changed, true);
    assert.equal(fs.readFileSync(vercel, 'utf8'), original);

    const write = sincronizarCsp({ distDir: path.join(dir, 'dist'), vercelPath: vercel, write: true });
    assert.equal(write.changed, true);
    const actualizado = fs.readFileSync(vercel, 'utf8');
    assert.match(actualizado, /script-src 'self' 'sha256-/);
    assert.match(actualizado, /style-src 'self'/);

    const segunda = sincronizarCsp({ distDir: path.join(dir, 'dist'), vercelPath: vercel, write: false });
    assert.equal(segunda.changed, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('el build verifica el CSP y existe un comando explícito para sincronizar', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.build, /sync-csp-hashes\.mjs --check/);
  assert.match(pkg.scripts['csp:sync'], /sync-csp-hashes\.mjs --write/);
  assert.match(pkg.scripts['csp:check'], /sync-csp-hashes\.mjs --check/);
});
