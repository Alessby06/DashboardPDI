import { test, expect } from '@playwright/test';
import { cuentas } from './env.js';
import { entrar } from './helpers.js';

const DRAWER = '#modalExpedienteDrawer';
const CERRAR = '#btnCerrarExpedienteDrawer';

async function abrirExpediente(page) {
  await page.goto('/padron');
  await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
  await page.locator('#tbodyBeneficiarios tr[data-id] .row-action[aria-label="Ver expediente"]').first().click();
  await expect(page.locator(DRAWER)).toHaveClass(/open/);
}

test.describe('expediente en drawer', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, cuentas().coord);
  });

  test('abre sobre el padrón, conserva el filtro y devuelve el foco', async ({ page }) => {
    await page.goto('/padron');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    await page.fill('#inputPadronSearch', 'a');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    await page.evaluate(() => { document.querySelector('.content-viewport').scrollTop = 200; });
    const scroll = await page.evaluate(() => document.querySelector('.content-viewport').scrollTop);

    const ojo = page.locator('#tbodyBeneficiarios tr[data-id] .row-action[aria-label="Ver expediente"]').first();
    await ojo.click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);
    await expect(page.locator(CERRAR)).toBeFocused();
    await expect(page.locator('[id="view-expediente"]')).toHaveCount(1);
    expect(await page.locator('#mainContent').getAttribute('inert')).not.toBeNull();

    await page.keyboard.press('Escape');
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
    await expect(page.locator('#inputPadronSearch')).toHaveValue('a');
    expect(await page.evaluate(() => document.querySelector('.content-viewport').scrollTop)).toBe(scroll);
    expect(await page.locator('#mainContent').getAttribute('inert')).toBeNull();
    await expect(ojo).toBeFocused();
  });

  test('el CTA móvil abre la hoja y Atrás la cierra', async ({ page }) => {
    await page.goto('/padron');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });

    const cta = page.locator('#mobileCardsBeneficiarios a[href^="/expediente?"]').first();
    await expect(cta).toHaveCount(1);
    // En un viewport móvil la tarjeta puede estar fuera del área visible; el
    // evento sigue pasando por el listener delegado en captura.
    await cta.dispatchEvent('click');
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);

    await page.evaluate(() => history.back());
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);
  });

  test('las secciones cambian dentro del drawer sin tocar la URL', async ({ page }) => {
    await abrirExpediente(page);
    await page.locator('#tabBtn-salud').click();
    await expect(page.locator('#tabBtn-salud')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#tab-salud')).toBeVisible();
    await expect(page).toHaveURL(/\/padron/);
  });

  test('cerrar con cambios sin guardar pide confirmación', async ({ page }) => {
    await abrirExpediente(page);
    await expect(page.locator('#btnToggleEditExp')).toBeVisible();
    await page.locator('#btnToggleEditExp').click();
    await expect(page.locator('#expNombres')).toBeEditable();
    await page.fill('#expNombres', 'Cambio sin guardar');
    await page.locator(CERRAR).click();

    await expect(page.locator('#modalConfirmacion')).toHaveClass(/open/);
    await page.locator('#btnConfirmacionCancelar').click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);

    await page.locator(CERRAR).click();
    await expect(page.locator('#modalConfirmacion')).toHaveClass(/open/);
    await page.locator('#btnConfirmacionAceptar').click();
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
  });

  test('un enlace /expediente redirige al padrón y abre la ficha', async ({ page }) => {
    await page.goto('/padron');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    const id = await page.locator('#tbodyBeneficiarios tr[data-id]').first().getAttribute('data-id');

    await page.goto(`/expediente?id=${id}`);
    await expect(page).toHaveURL(new RegExp(`/padron\\?expediente=${id}`));
    await expect(page.locator(DRAWER)).toHaveClass(/open/);

    await page.keyboard.press('Escape');
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron$/);
  });

  test('la rail recupera Ver, Actualizar y Eliminar foto', async ({ page }) => {
    await abrirExpediente(page);
    await expect(page.locator('.exp-drawer-photo-actions .exp-photo-action')).toHaveCount(3);
    const selector = page.waitForEvent('filechooser');
    await page.locator('#expDrawerFotoActualizar').click();
    await selector;
  });

  test('la impresión vive en su ruta propia', async ({ page }) => {
    await page.goto('/padron');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    const id = await page.locator('#tbodyBeneficiarios tr[data-id]').first().getAttribute('data-id');

    await page.goto(`/expediente?print=1&id=${id}`);
    await expect(page).toHaveURL(/\/expediente\/print/);
    await expect(page.locator('#expPrintBtn')).toBeVisible();
  });

  test('anterior y siguiente cambian de ficha sin cerrar el drawer', async ({ page }) => {
    await abrirExpediente(page);
    const antes = await page.locator('#expDrawerNombre').innerText();
    await page.locator('#expNextBtn').click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page.locator('#expDrawerNombre')).not.toHaveText(antes);
    await expect(page).toHaveURL(/expediente=/);
  });

  test('un retirado conserva su identidad en el drawer', async ({ page }) => {
    await page.goto('/padron');
    await page.locator('#btnPadronArchivo').click();
    await expect(page).toHaveURL(/vista=archivo/);
    const filas = page.locator('#tbodyBeneficiarios tr[data-id]:has(.row-action[href*="archivo=1"])');
    await expect(filas.first()).toBeVisible();
    test.skip(!(await filas.count()), 'No hay usuarios en el archivo para probar');

    // Ancla la fila por id: el listado puede reordenarse entre leer y pulsar.
    const id = await filas.first().getAttribute('data-id');
    const fila = page.locator(`#tbodyBeneficiarios tr[data-id="${id}"]`);
    const nombre = (await fila.locator('.padron-user-name').innerText()).trim();
    await fila.locator('.row-action[aria-label="Ver expediente"]').click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page.locator('#expDrawerNombre')).toContainText(nombre.split(' ')[0]);
  });
});
