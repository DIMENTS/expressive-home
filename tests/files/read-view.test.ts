import { describe, expect, test } from 'vitest';
import { addFile, applyFileOps, normalizeFilesDoc, readFilesView, viewOf } from '../../src/files';
import { FILE_LIMITS } from '../../src/files/limits';
import type { FilesDoc } from '../../src/files/types';

// The library as it comes from the hub, or as a browser kept it: what a page cannot read of it is left out, and the rest counts.

const AT = '2026-02-03T04:05:06.000Z';
const id = (n: number): string => n.toString(16).padStart(32, '0');
function library(): FilesDoc {
  let doc = normalizeFilesDoc(null);
  let keys = 0;
  const key = (): string => `k${keys += 1}`;
  const add = (n: number, name: string, more: object = {}): void => {
    const made = addFile(doc, { id: id(n), name, kind: 'photo', type: 'image/webp', bytes: 900 + n, small: 90, light: true, width: 1600, height: 900, colours: ['#112233'], average: '#445566', added: AT, hash: String(n).repeat(64), seal: 's', by: 'laptop', from: 'house', ...more }, AT, key);
    if ('no' in made) throw new Error(made.no);
    ({ doc } = made);
  };
  add(1, 'avondmeer');
  add(2, 'letter', { kind: 'font', type: 'font/woff2', small: 0, light: false, variable: true });
  add(3, 'weg');
  const changed = applyFileOps(doc, [{ do: 'rename', name: 'avondmeer', to: 'meer' }, { do: 'remove', name: 'weg' }], AT, key);
  if ('no' in changed) throw new Error(changed.no);
  return changed.doc;
}
/** As it arrives: only what can be written down. */
const sent = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('a list as the hub gives it', () => {
  test.each(['edit', 'use', 'away'] as const)('comes out as it went in, for who may %s', (who) => {
    const view = viewOf(library(), who, { lost: (file) => (file.name === 'letter' ? 'key' : null), noTile: (file) => file.name === 'meer' });
    expect(view.files).toHaveLength(2);
    expect(readFilesView(sent(view))).toEqual(view);
  });

  test('that is empty is a list too', () => {
    const view = viewOf(normalizeFilesDoc(null), 'away');
    expect(readFilesView(sent(view))).toEqual(view);
  });

  test.each([null, undefined, 'x', 7, [], {}, { files: [] }, { revision: 1 }, { revision: '1', files: [] }, { revision: 1, files: {} }])('of which nothing can be made is none: %j', (raw) => {
    expect(readFilesView(raw)).toBeNull();
  });

  test('says only the files that this version knows, such as none of a kind that came later', () => {
    const view = viewOf(library(), 'edit');
    const [photo, font] = view.files;
    const [thrown] = view.trash;
    const wrong = [{ ...photo, kind: 'sound' }, { ...photo, id: '../x' }, { ...photo, name: 'A b' }, { ...photo, bytes: -1 }, { ...photo, type: 'text/html' }, null, 'x'];
    const read = readFilesView(sent({ ...view, files: [...wrong, photo, font], trash: [{ ...thrown, key: '' }, thrown] }));
    expect(read).toEqual(view);
  });

  test('has a use for what is left out of the numbers, and for what makes no sense in a file', () => {
    const view = viewOf(library(), 'use');
    const read = readFilesView(sent({ revision: 4, files: view.files.map((file) => ({ ...file, lost: 'perhaps', noTile: 'yes', colours: ['red'], by: 7, from: 'afar' })), used: 'much', limit: { bytes: 'x' }, photos: 'none' }));
    expect(read).toMatchObject({ revision: 4, trash: [], used: { bytes: 0, files: 0 }, limit: { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }, photos: 'whole' });
    for (const field of ['lost', 'noTile', 'colours', 'by', 'from']) expect(read!.files.filter((file) => field in file)).toEqual([]);
  });
});
