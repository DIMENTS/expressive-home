import { readdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { expect, test } from 'vitest';

// Every window is a file of its own, that comes when it is asked for. What another file takes from it besides a type brings it
// along there: then it is part of what those share, and has no file of its own any more.

const LIST = 'src/ui/app/windows.ts';
const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts')).map((name) => join('src', name));

test('nothing but a type is taken from the file of a window', () => {
  const windows = new Set([...readFileSync(LIST, 'utf8').matchAll(/=> import\('([^']+)'\)/g)].map(([, from]) => `${normalize(join('src/ui/app', from!))}.ts`));
  expect(windows.size).toBeGreaterThan(20);
  const takes = files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:([^;'"]*?)\s*from\s+)?'(\.[^']+)';/gm)].flatMap(([, names = '', from]) => {
    const taken = `${normalize(join(file, '..', from!))}.ts`;
    const only = names.startsWith('{') && names.replace(/[{}]/g, '').split(',').every((name) => name.trim() === '' || name.trim().startsWith('type '));
    return windows.has(taken) && !only ? [`${file} takes ${names} from ${taken}`] : [];
  }));
  expect(takes).toEqual([]);
});
