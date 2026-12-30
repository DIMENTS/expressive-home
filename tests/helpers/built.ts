import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

/** The app as it is built for the laptop, for GitHub Pages and for the app on the hub. */
export const BUILDS = ['vite.config.ts', 'vite.pages.config.ts', 'vite.homey.config.ts'] as const;
export type Build = (typeof BUILDS)[number];

const made = new Map<Build, { folder: string; files: readonly string[] }>();
afterAll(() => {
  for (const { folder } of made.values()) rmSync(folder, { recursive: true, force: true });
  made.clear();
});

/**
 * Builds the app into a folder of its own, once in every test file that asks for it, and says which files that gave.
 * In a process of its own: under the test runner a build would take the packages' versions for development.
 */
export function builtApp(config: Build): { folder: string; files: readonly string[] } {
  const known = made.get(config);
  if (known) return known;
  const folder = mkdtempSync(join(tmpdir(), 'built-app-'));
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
  delete env['VITEST'];
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '-c', config, '--outDir', folder, '--emptyOutDir', '--logLevel', 'error'], { env });
  const files = readdirSync(folder, { recursive: true }).map((path) => String(path).split('\\').join('/')).sort();
  const build = { folder, files };
  made.set(config, build);
  return build;
}
