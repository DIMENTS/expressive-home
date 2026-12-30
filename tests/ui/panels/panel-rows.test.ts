import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The rows of the panels get their room and their corners from one shared style. A rule of a panel itself comes after it,
// so one that begins with taking everything away leaves a row without them.

const PANELS = readdirSync('src/ui/panels').filter((file) => file.endsWith('.ts')).map((file) => [file, readFileSync(`src/ui/panels/${file}`, 'utf8')] as const);
const SHARED = PANELS.filter(([, source]) => /\bpanelStyles\b/.test(source));

/** The other classes of what is drawn as a row. */
const besideRow = (source: string): string[] => [...new Set([...source.matchAll(/class="row ([a-z -]+)"/g)].flatMap(([, names]) => names!.trim().split(' ')))];

test('no panel takes away what makes a row of it a row', () => {
  const bare = SHARED.flatMap(([file, source]) => besideRow(source).filter((name) => new RegExp(`\\.${name}\\s*\\{\\s*all:\\s*unset`).test(source)).map((name) => `${file}: .${name}`));
  expect(bare).toEqual([]);
});

test('it looks at panels that have such rows', () => {
  expect(SHARED.length).toBeGreaterThan(5);
  expect(SHARED.flatMap(([, source]) => besideRow(source))).toContain('check');
});
