// Guardas estáticas: el código no puede volver a confiar en localStorage para
// decidir el acceso. Se leen las fuentes, no se ejecuta nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('Bootstrap verifica la sesión contra el servidor antes de PageGuard', () => {
  const bootstrap = leer('../src/scripts/core/Bootstrap.js');
  assert.match(bootstrap, /await\s+sincronizarSesion\(\)/);
  assert.doesNotMatch(bootstrap, /haySesion/);

  const posSesion = bootstrap.indexOf('sincronizarSesion()');
  const posGuard = bootstrap.indexOf('PageGuard.init()');
  assert.ok(posSesion >= 0 && posGuard > posSesion, 'la sesión se confirma antes del guardián');
  assert.doesNotMatch(
    bootstrap,
    /else if \(!PageGuard\.leerRol\(\)\)/,
    'sin confirmación no puede seguir con el rol del almacenamiento',
  );
});

test('login.astro ya no salta al dashboard por marcas locales', () => {
  const login = leer('../src/pages/login.astro');
  assert.doesNotMatch(login, /haySesion/);
  assert.doesNotMatch(
    login,
    /localStorage\.getItem\(\s*["']pdi_sesion_activa["']\s*\)/,
    'la marca local no puede decidir la redirección',
  );
  assert.match(login, /sincronizarSesion\(\)/);
});

test('AppLayout no redirige leyendo solo el almacenamiento', () => {
  const layout = leer('../src/layouts/AppLayout.astro');
  assert.doesNotMatch(layout, /getItem\(\s*["']pdi_sesion_activa["']/);
  assert.doesNotMatch(layout, /getItem\(\s*["']pdi_session_exp["']/);
  assert.doesNotMatch(layout, /location\.replace\(\s*["']\/login["']\s*\)\s*;\s*return;/);
});

test('PageGuard no tiene rol por defecto', () => {
  const guard = leer('../src/scripts/auth/PageGuard.js');
  assert.doesNotMatch(guard, /ROL_POR_DEFECTO/);
  assert.match(guard, /return ROLES_CONOCIDOS\.includes\(guardado\) \? guardado : null;/);
});

test('usuarios.js no cachea la sesión en sessionStorage', () => {
  const usuarios = leer('../src/scripts/auth/usuarios.js');
  assert.doesNotMatch(usuarios, /pdi_sesion_cache/);
  assert.doesNotMatch(usuarios, /guardarSesionCache|leerSesionCache/);
});
