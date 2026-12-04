import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The README says nothing about the version that a new version would make untrue.

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

test.each(['README.md', 'README.nl.md'])('%s names no version of the app other than the current one', (path) => {
  const named = [...readFileSync(path, 'utf8').matchAll(/\b(?:version|versie)\s+(\d+\.\d+\.\d+)/gi)].map(([, number]) => number);
  expect(named.filter((number) => number !== version)).toEqual([]);
});
