import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The README says nothing about the version that a new version would make untrue.

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

test.each(['README.md', 'README.nl.md'])('%s names no version of the app other than the current one', (path) => {
  const named = [...readFileSync(path, 'utf8').matchAll(/\b(?:version|versie)\s+(\d+\.\d+\.\d+)/gi)].map(([, number]) => number);
  expect(named.filter((number) => number !== version)).toEqual([]);
});

test('the calendar is not said to be at home only: a phone paired for away from home shows its titles and times', () => {
  const calendar = (path: string, name: string) => readFileSync(path, 'utf8').split('\n').find((line) => line.startsWith(`- **${name}**`)) ?? '';
  expect(calendar('README.md', 'Calendar')).not.toMatch(/at home only/i);
  expect(calendar('README.md', 'Calendar')).toContain('Away from home, on a paired phone, only their titles and times.');
  expect(calendar('README.nl.md', 'Agenda')).not.toMatch(/alleen thuis/i);
  expect(calendar('README.nl.md', 'Agenda')).toContain('Onderweg, op een gekoppelde telefoon, alleen de titels en tijden.');
});

test('the examples for makers are free to use, and both READMEs say under which licence', () => {
  expect(readFileSync('docs/widgets/LICENSE', 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 DIMENTS\n/);
  const licence = (path: string, heading: string) => readFileSync(path, 'utf8').split(`## ${heading}`)[1] ?? '';
  expect(licence('README.md', 'License')).toContain('The examples in `docs/widgets/` are under the [MIT licence](docs/widgets/LICENSE)');
  expect(licence('README.nl.md', 'Licentie')).toContain('De voorbeelden in `docs/widgets/` vallen onder de [MIT-licentie](docs/widgets/LICENSE)');
});
