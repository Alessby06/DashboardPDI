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

    const ojo = page.locator('#tbodyBeneficiarios tr[data-id] .row-action[aria-label="Ver expediente"]').first();
    await ojo.click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);
    await expect(page.locator(CERRAR)).toBeFocused();
    await expect(page.locator('[id="view-expediente"]')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
    await expect(page.locator('#inputPadronSearch')).toHaveValue('a');
    await expect(ojo).toBeFocused();
  });

  test('el CTA móvil abre la hoja y Atrás la cierra', async ({ page }) => {
    await page.goto('/padron');
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });

    const cta = page.locator('#mobileCardsBeneficiarios a[href^="/expediente?"]').first();
    await expect(cta).toHaveCount(1);
    await cta.click({ force: true });
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);

    await page.evaluate(() => history.back());
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
    await expect(page).toHaveURL(/\/padron/);
  });

  test('Abrir completo conserva la sección activa', async ({ page }) => {
    await abrirExpediente(page);
    await page.locator('#tabBtn-salud').click();
    await expect(page.locator('#tabBtn-salud')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#expDrawerAbrirCompleto')).toHaveAttribute('href', /seccion=salud/);
    await page.locator('#expDrawerAbrirCompleto').click();
    await expect(page).toHaveURL(/\/expediente\?.*seccion=salud/);
  });

  test('cerrar con cambios sin guardar pide confirmación', async ({ page }) => {
    await abrirExpediente(page);
    await page.locator('#btnToggleEditExp').click();
    await page.fill('#expNombres', 'Cambio sin guardar');
    await page.locator(CERRAR).click();

    await expect(page.locator('#modalConfirmacion')).toHaveClass(/open/);
    await page.locator('#btnConfirmacionCancelar').click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);

    await page.locator(CERRAR).click();
    await page.locator('#btnConfirmacionAceptar').click();
    await expect(page.locator(DRAWER)).not.toHaveClass(/open/);
  });

  test('un retirado conserva su identidad en el drawer', async ({ page }) => {
    await page.goto('/padron');
    await page.locator('#btnPadronArchivo').click();
    const filas = page.locator('#tbodyBeneficiarios tr[data-id]');
    if (!(await filas.count())) return;

    const nombre = (await filas.first().locator('.padron-user-name').innerText()).trim();
    await filas.first().locator('.row-action[aria-label="Ver expediente"]').click();
    await expect(page.locator(DRAWER)).toHaveClass(/open/);
    await expect(page.locator('#expDrawerNombre')).toContainText(nombre.split(' ')[0]);
  });
});
