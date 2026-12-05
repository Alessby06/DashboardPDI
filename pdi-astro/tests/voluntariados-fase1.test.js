import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Guardas de la fase 1 de voluntariados: sin estímulo, sin canasta por
// voluntaria y con la ficha ordenada por bloques, sin códigos de ficha en la
// interfaz. No sustituyen la prueba de navegador; evitan que un refactor
// devuelva la copia vieja.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('la ficha del voluntario no ofrece canasta de estímulo', () => {
  const modales = leer('components/GlobalModals.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  assert.doesNotMatch(modales, /chkEntregarCanastaCap/);
  assert.doesNotMatch(modales, /id="fichaVolCanastas"/);
  assert.doesNotMatch(vista, /incrementCanasta|btnFichaVolEntregarCanasta/);
  assert.doesNotMatch(vista, /canasta de estímulo/i);
});

test('la capacitación se llama capacitación, no taller', () => {
  const modales = leer('components/GlobalModals.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  assert.doesNotMatch(modales, /Registrar taller/);
  assert.match(modales, /Sesiones de capacitación/);
  assert.doesNotMatch(vista, /Registrar taller/);
  assert.doesNotMatch(vista, /Taller "/);
});

test('la ficha se ordena en bloques y lee el reparto de la sede', () => {
  const modales = leer('components/GlobalModals.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  const sede = leer('scripts/models/SedeModel.js');
  assert.match(modales, /Datos personales/);
  assert.match(modales, /Asignación/);
  assert.match(modales, /fichaVolRepartoDir/);
  assert.match(modales, /fichaVolResponsable/);
  assert.match(vista, /SedeModel\.getPorNombre/);
  assert.match(sede, /getPorNombre\s*\(/);
});

test('los roles de facilitador, promotora, director y apoyo están en el formulario y en el filtro', () => {
  const modales = leer('components/GlobalModals.astro');
  const pagina = leer('pages/voluntariados.astro');
  for (const rol of ['Facilitador Comunitario', 'Promotora Educativa', 'Director', 'Personal de Apoyo']) {
    assert.match(modales, new RegExp(rol));
    assert.match(pagina, new RegExp(rol));
  }
});

test('la exportación no arrastra el contador legado', () => {
  const vista = leer('scripts/views/VoluntariadosView.js');
  assert.doesNotMatch(vista, /Canastas Recibidas/);
  assert.doesNotMatch(vista, /v\.canastasRecibidas/);
});
