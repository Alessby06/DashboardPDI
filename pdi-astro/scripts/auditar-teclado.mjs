// Prueba de teclado: trampa de foco, Escape y retorno de foco.
// Uso: PDI_ADMIN_CLAVE=... node scripts/auditar-teclado.mjs
// Requiere `astro dev --background` en localhost:4321.
import { chromium } from "@playwright/test";

const BASE = "http://localhost:4321";
const CLAVE = process.env.PDI_ADMIN_CLAVE || "";
const resultados = [];

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1534, height: 950 } });

async function login() {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.fill("#inputUsuario", "admin");
  await page.fill("#inputClave", CLAVE);
  await page.click("#btnLogin");
  await page.waitForURL(/\/dashboard/, { waitUntil: "domcontentloaded", timeout: 90000 });
}

async function infoFoco() {
  return await page.evaluate(() => {
    const a = document.activeElement;
    return {
      tag: a?.tagName || "",
      id: a?.id || "",
      cls: typeof a?.className === "string" ? a.className.slice(0, 70) : "",
      outline: a ? `${getComputedStyle(a).outlineStyle} ${getComputedStyle(a).outlineWidth} ${getComputedStyle(a).outlineColor}` : "",
      shadow: a ? getComputedStyle(a).boxShadow.slice(0, 80) : "",
    };
  });
}

async function probar(nombre, abrir, modalSel) {
  await abrir();
  await page.waitForTimeout(700);

  const inicial = await page.evaluate((sel) => {
    const m = document.querySelector(sel);
    return {
      abierto: m?.classList.contains("open") ?? false,
      dentro: m?.contains(document.activeElement) ?? false,
      foco: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
    };
  }, modalSel);

  const fuera = [];
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press("Tab");
    const estado = await page.evaluate((sel) => {
      const m = document.querySelector(sel);
      return {
        dentro: m?.contains(document.activeElement) ?? false,
        foco: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
      };
    }, modalSel);
    if (!estado.dentro) fuera.push(estado.foco);
  }

  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  const cierre = await page.evaluate((sel) => ({
    abierto: document.querySelector(sel)?.classList.contains("open") ?? false,
    foco: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
  }), modalSel);

  resultados.push({ nombre, inicial, tabFuera: fuera.length, ejemplosFuera: fuera.slice(0, 4), cierre });
}

try {
  await login();

  await page.goto(`${BASE}/voluntariados`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector("#tbodyVoluntarios tr[data-id]", { timeout: 90000 });
  await page.waitForTimeout(2500);

  await probar("ficha-voluntario", async () => {
    await page.evaluate(() => {
      const btn = document.querySelector("#tbodyVoluntarios tr[data-id] .row-actions .row-action");
      btn?.focus();
    });
    await page.keyboard.press("Enter");
  }, "#modalFichaVoluntario");

  await probar("modal-sesion-a6", async () => {
    await page.evaluate(() => document.getElementById("btnNuevaSesionA6")?.focus());
    await page.keyboard.press("Enter");
  }, "#modalSesionA6");

  await page.goto(`${BASE}/padron?expediente=2026010`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(3500);
  await probar("expediente", async () => {}, "#modalExpedienteDrawer");

  await page.goto(`${BASE}/padron`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(2500);
  await probar("inscripcion", async () => {
    await page.evaluate(() => document.getElementById("btnNuevoBeneficiario")?.focus());
    await page.keyboard.press("Enter");
  }, "#modalNuevoUsuario");

  await page.goto(`${BASE}/voluntariados`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.body.focus());
  await page.keyboard.press("Tab");
  resultados.push({ nombre: "primer-tab", foco: await infoFoco() });
  await page.keyboard.press("Tab");
  resultados.push({ nombre: "segundo-tab", foco: await infoFoco() });

  console.log(JSON.stringify(resultados, null, 2));
} catch (err) {
  console.log("ERROR", String(err?.message || err).slice(0, 300));
} finally {
  await browser.close();
}
