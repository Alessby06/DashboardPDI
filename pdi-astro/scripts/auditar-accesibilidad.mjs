// Auditoría axe (WCAG 2.2 AA) de las fichas y drawers.
// Uso: PDI_ADMIN_CLAVE=... node scripts/auditar-accesibilidad.mjs
// Requiere `astro dev --background` en localhost:4321.
import { chromium } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://localhost:4321";
const CLAVE = process.env.PDI_ADMIN_CLAVE || "";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const resultados = {};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1534, height: 950 }, bypassCSP: true });
const page = await ctx.newPage();

async function login() {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.fill("#inputUsuario", "admin");
  await page.fill("#inputClave", CLAVE);
  await page.click("#btnLogin");
  await page.waitForURL(/\/dashboard/, { waitUntil: "domcontentloaded", timeout: 90000 });
}

async function auditar(nombre, selector) {
  try {
    // El iframe de Google Maps es contenido de terceros: su botón interno de
    // 14px no se puede corregir desde la app y no debe ocultar el resto.
    const builder = new AxeBuilder({ page }).withTags(TAGS).exclude("#expGoogleMapIframe");
    if (selector) builder.include(selector);
    const res = await builder.analyze();
    resultados[nombre] = res.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
      summary: v.nodes[0]?.failureSummary || "",
    }));
    const total = res.violations.length;
    const graves = res.violations.filter((v) => ["critical", "serious"].includes(v.impact)).length;
    console.log(`[${nombre}] ${total} reglas, ${graves} críticas/serias`);
    for (const v of res.violations) {
      console.log(`  - ${v.impact}: ${v.id} (${v.nodes.length}) ${v.help}`);
    }
  } catch (err) {
    console.log(`[${nombre}] ERROR ${String(err?.message || err).slice(0, 200)}`);
  }
}

try {
  await login();

  await page.goto(`${BASE}/voluntariados`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector("#tbodyVoluntarios tr[data-id]", { timeout: 90000 });
  await page.waitForTimeout(2500);
  await auditar("padron", "#view-voluntarios");

  await page.click("#tbodyVoluntarios tr[data-id]:nth-child(2) .row-actions .row-action:first-child");
  await page.waitForTimeout(800);
  await auditar("ficha-voluntario", "#modalFichaVoluntario");
  await page.click("#btnCerrarFichaVol");
  await page.waitForTimeout(400);

  await page.click("#btnNuevaSesionA6");
  await page.waitForTimeout(800);
  await auditar("modal-sesion-a6", "#modalSesionA6");
  await page.click("#btnCerrarSesionA6");
  await page.waitForTimeout(400);

  await page.goto(`${BASE}/salud`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.getElementById("tabBtnSaludColectiva")?.click());
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById("btnSubSaludCapacitacion")?.click());
  await page.waitForSelector("#formCapacitacionVoluntarias", { state: "visible", timeout: 30000 });
  await page.waitForTimeout(500);
  await auditar("salud-a6", "#secSaludCapacitacion");

  await page.goto(`${BASE}/padron?expediente=2026010`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForTimeout(3500);
  await auditar("expediente", "#modalExpedienteDrawer");
  await page.click("#modalExpedienteDrawer .btn-close-modal");
  await page.waitForTimeout(400);

  await page.click("#btnNuevoBeneficiario");
  await page.waitForTimeout(800);
  await auditar("inscripcion", "#modalNuevoUsuario");

  writeFileSync(`${process.env.TEMP}/a11y-report.json`, JSON.stringify(resultados, null, 2));
  console.log("Reporte:", `${process.env.TEMP}\\a11y-report.json`);
} catch (err) {
  console.log("ERROR GENERAL", String(err?.message || err).slice(0, 300));
} finally {
  await browser.close();
}
