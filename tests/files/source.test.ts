import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { createNoFiles } from '../../src/files/source';

test('a page without files has an empty list, and says that there is nothing', async () => {
  const none = createNoFiles();
  expect(none.where).toBe('none');
  expect(none.why()).toBe('none');
  expect(none.mayChange()).toBe(false);
  expect(none.view()).toEqual({
    revision: 0, files: [], trash: [], used: { bytes: 0, files: 0 }, limit: { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }, photos: 'whole',
  });
  expect(none.address('0123456789abcdef0123456789abcdef')).toBeNull();
  expect(await none.bytes('0123456789abcdef0123456789abcdef', 'small')).toBeNull();
  expect(await none.light('0123456789abcdef0123456789abcdef')).toBeNull();
});

test('nothing can be added to it or changed in it, and nobody ever hears of it', async () => {
  const none = createNoFiles();
  const heard = vi.fn();
  const stop = none.onChange(heard);
  expect(await none.add({ name: 'avondmeer', kind: 'photo', whole: new Uint8Array(1) })).toEqual({ no: 'bad' });
  expect(await none.change([{ do: 'remove', name: 'avondmeer' }])).toEqual({ no: 'bad' });
  expect(none.view().files).toEqual([]);
  stop();
  none.stop();
  expect(heard).not.toHaveBeenCalled();
});

test('a browser, the hub and the check of the gallery all read these: they lean on nothing but each other', () => {
  for (const name of ['limits', 'types', 'source', 'resolve', 'names']) {
    const text = readFileSync(new URL(`../../src/files/${name}.ts`, import.meta.url), 'utf8');
    const from = [...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((match) => match[1]!);
    expect([name, from.filter((path) => !/^\.\/(?:limits|types|source|resolve|names)$/.test(path))]).toEqual([name, []]);
  }
});
