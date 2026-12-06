// Guardas estáticas: el código no puede volver a confiar en localStorage para
// decidir el acceso. Se leen las fuentes, no se ejecuta nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('el arranque optimista exige prueba fresca y no adelanta datos', () => {
  const bootstrap = leer('../src/scripts/core/Bootstrap.js');
  assert.match(bootstrap, /await\s+sincronizarSesion\(\)/);
  assert.doesNotMatch(bootstrap, /haySesion/);

  // Excepción deliberada al orden estricto sesión→guard: con una prueba
  // reciente y un snapshot local se puede pintar en solo lectura antes de la
  // respuesta. La prueba se lee antes del guardián y sin ella no hay atajo.
  const posPrueba = bootstrap.indexOf('leerPruebaSesion()');
  const posGuard = bootstrap.indexOf('PageGuard.init()');
  assert.ok(posPrueba >= 0 && posGuard > posPrueba, 'la prueba se lee antes del guardián');
  assert.match(bootstrap, /if \(!prueba\) return null/);
  assert.match(bootstrap, /aplicarSnapshotInicial\(\)/);

  // La capa de datos (red) sigue empezando solo tras la confirmación.
  const optimista = bootstrap.slice(
    bootstrap.indexOf('async function confirmarSesionOptimista'),
    bootstrap.indexOf('export async function arrancarComun'),
  );
  const posSesion = optimista.indexOf('await sincronizarSesion()');
  const posServicios = optimista.indexOf('iniciarServiciosDeSesion(');
  assert.ok(posSesion >= 0 && posServicios > posSesion, 'la capa de datos arranca tras confirmar');
  assert.match(bootstrap, /function iniciarServiciosDeSesion[\s\S]*?iniciarCapaDatos\(\)/);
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
