import { defineConfig } from '@playwright/test';

// Suite de layout local: no usa la base de producción ni crea cuentas. Sirve
// para repetir las comprobaciones de columnas y pestañas contra un preview con
// datos sembrados y APIs simuladas.
//
// `npm run test:layout` construye el sitio y levanta el preview en 4322.
export default defineConfig({
  testDir: './e2e/layout',
  testMatch: /.*\.spec\.js/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4322',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4322',
    url: 'http://localhost:4322',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
