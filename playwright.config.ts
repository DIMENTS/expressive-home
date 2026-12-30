import { defineConfig, devices } from '@playwright/test';

// The smoke test: the built app with the example hub, in Chromium and WebKit. It runs against `vite preview` on its own port;
// SMOKE_PORT is another one, for two checkouts at a time. A new test takes `baseURL` instead of writing the port.
const PORT = Number(process.env['SMOKE_PORT'] ?? 5276);
const shared = { locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' };

export default defineConfig({
  testDir: 'smoke',
  testMatch: ['**/app.smoke.ts', '**/phone.smoke.ts', '**/wall.smoke.ts', '**/fit.smoke.ts', '**/motion.smoke.ts', '**/house.smoke.ts', '**/themes.smoke.ts', '**/charts.smoke.ts', '**/places.smoke.ts', '**/widgets.smoke.ts', '**/weather-energy.smoke.ts', '**/devices.smoke.ts', '**/kitchen.smoke.ts', '**/framed.smoke.ts', '**/away-widgets.smoke.ts', '**/smart.smoke.ts', '**/widgets-new.smoke.ts', '**/wall-tablet.smoke.ts', '**/free-layout.smoke.ts', '**/box.smoke.ts', '**/box-styles.smoke.ts', '**/value-text.smoke.ts', '**/popups.smoke.ts', '**/swipe.smoke.ts', '**/files-window.smoke.ts', '**/away-files.smoke.ts', '**/photos.smoke.ts', '**/frame.smoke.ts', '**/lists.smoke.ts', '**/gestures.smoke.ts', '**/live.smoke.ts', '**/letters-icons.smoke.ts', '**/templates.smoke.ts', '**/packages.smoke.ts', '**/plan-proof.smoke.ts', '**/plan.smoke.ts', '**/plan-edit.smoke.ts', '**/full-screen.smoke.ts', '**/workbench.smoke.ts', '**/plan-draw.smoke.ts', '**/tile-widgets.smoke.ts', '**/windows.smoke.ts', '**/language.smoke.ts', '**/panel.smoke.ts'],
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}/`, trace: 'off' },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, url: `http://localhost:${PORT}/`, reuseExistingServer: false, timeout: 60_000 },
  projects: [
    // PW_CHROMIUM: a Chromium of another version than the one Playwright expects
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...shared, ...(process.env['PW_CHROMIUM'] ? { launchOptions: { executablePath: process.env['PW_CHROMIUM'] } } : {}) } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...shared } },
  ],
});
