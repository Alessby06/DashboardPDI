import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('el head adelanta la sesión y consultarSesion la reutiliza', () => {
  const layout = leer('src/layouts/AppLayout.astro');
  const auth = leer('src/scripts/auth/usuarios.js');

  assert.match(layout, /window\.__pdiSesionPrefetch = fetch\("\/api\/cuenta\/sesion"/);
  assert.match(layout, /credentials: "same-origin"/);
  assert.match(layout, /cache: "no-store"/);
  assert.match(layout, /window\.__pdiSesionPrefetch\.catch/);

  assert.match(auth, /window\.__pdiSesionPrefetch/);
  assert.match(auth, /window\.__pdiSesionPrefetch = null/);
  assert.match(auth, /if \(prefetch\) \{[\s\S]*?res = await prefetch;[\s\S]*?\} else \{[\s\S]*?await fetch\("\/api\/cuenta\/sesion"/s);
  assert.match(auth, /new AbortController\(\)/);
  assert.match(auth, /signal: control\.signal/);
});
