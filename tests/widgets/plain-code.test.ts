import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The app on the hub reads these files as well: nothing they need may draw, know a page, or be of the hub alone.

const FILES = new Set(readdirSync('src', { recursive: true }).map((path) => `src/${path}`));
const IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^;]*?from\s+)?'([^']+)';/gm;

/** A file and everything it needs to run; what is only a type is not there when it runs. */
function needs(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, from] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    if (!from!.startsWith('.')) { seen.add(from!); continue; }
    const path = new URL(from!, `file:///${file}`).pathname.slice(1);
    needs([`${path}.ts`, `${path}/index.ts`].find((one) => FILES.has(one))!, seen);
  }
  return seen;
}

test.each(['widget-file', 'permissions', 'chosen', 'stores', 'widget-library'])('%s is plain code, with nothing of a page or of the hub', (name) => {
  const file = `src/widgets/${name}.ts`;
  expect([...needs(file)].filter((one) => one.startsWith('src/ui/') || !one.startsWith('src/'))).toEqual([]);
  expect(readFileSync(file, 'utf8')).not.toMatch(/\b(?:document|window|navigator|localStorage)\.|\bHTML\w*Element\b/);
});
