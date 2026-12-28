import { defineConfig, devices } from '@playwright/test';

const PORT = 5283;
const CONTROL_PORT = 5284;
const shared = { locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' };

export default defineConfig({
  testDir: 'smoke',
  testMatch: ['**/cameras.smoke.ts'],
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}/`, trace: 'off' },
  webServer: { command: `node smoke/camera-server.mjs ${PORT} ${CONTROL_PORT}`, url: `http://localhost:${PORT}/`, reuseExistingServer: false, timeout: 30_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...shared, ...(process.env['PW_CHROMIUM'] ? { launchOptions: { executablePath: process.env['PW_CHROMIUM'] } } : {}) } },
  ],
});
