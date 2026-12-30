import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

/** Per configuration of Playwright the names of the files it runs. */
const runs = new Map<string, string[]>();

beforeAll(async () => {
  for (const file of readdirSync('.').filter((name) => /^playwright(?:\.\w+)?\.config\.ts$/.test(name))) {
    const { default: config } = await import(/* @vite-ignore */ pathToFileURL(resolve(file)).href) as { default: { testMatch: string[] } };
    // a whole name after the last slash, so `files` never takes `away-files` along
    expect(config.testMatch.filter((pattern) => !/^\*\*\/[\w-]+\.(?:smoke|perf)\.ts$/.test(pattern)), file).toEqual([]);
    runs.set(file, config.testMatch.map((pattern) => pattern.slice('**/'.length)));
  }
});

const runBy = (name: string): string[] => [...runs].filter(([, names]) => names.includes(name)).map(([file]) => file);

test('every browser test is run by exactly one configuration', () => {
  const files = readdirSync('smoke').filter((name) => /\.(?:smoke|perf)\.ts$/.test(name));
  expect(files.length).toBeGreaterThan(20);
  expect(files.map((name) => `${name}: ${runBy(name).length}`)).toEqual(files.map((name) => `${name}: 1`));
});

test.each([
  ['playwright.config.ts', [
    'files-window.smoke.ts', 'away-files.smoke.ts', 'photos.smoke.ts', 'frame.smoke.ts', 'lists.smoke.ts',
    'gestures.smoke.ts', 'live.smoke.ts', 'letters-icons.smoke.ts', 'templates.smoke.ts', 'packages.smoke.ts',
    'plan-proof.smoke.ts', 'plan.smoke.ts', 'plan-edit.smoke.ts', 'full-screen.smoke.ts', 'workbench.smoke.ts',
    'plan-draw.smoke.ts', 'tile-widgets.smoke.ts',
  ]],
  ['playwright.homey.config.ts', ['files.smoke.ts', 'homey-lists.smoke.ts', 'homey-packages.smoke.ts', 'homey-plan.smoke.ts']],
  ['playwright.perf.config.ts', ['photos.perf.ts', 'templates.perf.ts', 'full-screen.perf.ts', 'plans.perf.ts', 'tile-widgets.perf.ts', 'everything.perf.ts']],
])('%s, and no other, runs the tests that belong to it, also those that are still to come', (file, names) => {
  expect(names.map((name) => [name, runBy(name)])).toEqual(names.map((name) => [name, [file]]));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test.each([[undefined, '5276'], ['5405', '5405']])('with SMOKE_PORT %s the smoke test serves and opens the app on port %s', async (given, port) => {
  vi.stubEnv('SMOKE_PORT', given);
  vi.resetModules();
  const { default: { use, webServer } } = await import('../../playwright.config') as { default: { use: { baseURL: string }; webServer: { command: string; url: string } } };
  expect([use.baseURL, webServer.url]).toEqual([`http://localhost:${port}/`, `http://localhost:${port}/`]);
  expect(webServer.command).toContain(`--port ${port} --strictPort`);
});
