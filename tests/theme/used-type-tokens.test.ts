import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { computeTokens } from '../../src/theme/engine';
import { rustigExpressive } from '../../src/theme/rustig-expressive';

/** Every file of the page's parts, tiles and windows. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : entry.name.endsWith('.ts') ? [path] : [];
  });
}

test('every size and line of type the page reads is one the theme has: else the text falls back unseen', () => {
  const tokens = computeTokens(rustigExpressive, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
  const missing = sources('src/ui').flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/var\((--type-[a-z0-9-]+)/g)]
    .map((match) => match[1]!).filter((name) => !(name in tokens)).map((name) => `${path}: ${name}`));
  expect([...new Set(missing)]).toEqual([]);
});
