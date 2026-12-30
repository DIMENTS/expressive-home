import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, test } from 'vitest';
import { nl } from '../../src/i18n/nl';
import { oldBrowserScript } from '../../tools/old-browser.mjs';

let script: string;
beforeAll(async () => { script = await oldBrowserScript(); }, 60_000);

test('it stays small, and has none of the texts of the app', () => {
  expect(Buffer.byteLength(script)).toBeLessThan(8_000);
  expect(script).not.toContain(nl['settings.language.help']);
});

test('a browser of years ago can read it: nothing newer than 2015 is in it', () => {
  expect(script).not.toMatch(/\?\.[a-z([]|\?\?|\*\*|\basync\b|\bcatch\s*\{|\bimport\b|\bexport\b|#[a-z]+\s*[=(]/i);
});

describe.each(['vite.config.ts', 'vite.homey.config.ts'])('%s', (config) => {
  test('has it before the app, on the page that people open', () => {
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
    delete env['VITEST'];
    const { pages, others } = JSON.parse(execFileSync(process.execPath, ['tests/helpers/built-scripts.mjs', config], { env, maxBuffer: 2 ** 28, encoding: 'utf8' })) as { pages: Record<string, string>; others: string[] };
    const page = pages['index.html']!;
    expect(page.indexOf('src="./old-browser.js"')).toBeGreaterThan(page.indexOf('Content-Security-Policy'));
    expect(page).toMatch(/<script src="\.\/old-browser\.js"><\/script>/);
    expect(others).toEqual(expect.arrayContaining(['old-browser.js', 'old-browser.css']));
  }, 120_000);
});
