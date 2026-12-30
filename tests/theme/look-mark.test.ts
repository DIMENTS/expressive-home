import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createLooksStore, emptyStoredLooks } from '../../src/storage/looks-store';
import { looksFromStore, looksToStore } from '../../src/theme/full-themes';
import type { ThemeFile } from '../../src/theme/look';
import { lookMark } from '../../src/theme/look-mark';
import { parseLookOps } from '../../src/theme/look-ops';
import { withPicks } from '../../src/theme/picks';
import { fromPackCode } from '../../src/theme/share-code';
import { written } from '../../src/theme/theme-file';
import { plainTheme } from '../helpers/style-packs';

// Whether the theme that a package goes with is there is told by its mark: the page reckons it before it sends the theme,
// and whoever keeps the theme reckons it of what it has.

const css = { version: 2, text: '/* rustig */\n::part(tile) { border-radius: 4px; background: url("asset:maan"); }' };
const themes: ThemeFile[] = [
  plainTheme(), plainTheme({ name: 'Ander', maker: '' }), plainTheme({ base: 'leeg', seed: null, userSeed: true, knobs: {} }), plainTheme({ css }), plainTheme({ css: { ...css, version: 1 } }),
  plainTheme({ values: { dark: { 'c-primary': '#a0c0ff', 'tile-bg': '#101418' }, both: { 'page-photo': 'asset:maan', 'tile-radius': '9px' }, light: { 'tile-bg': '#fffdf5' } } }),
  plainTheme({ css, values: { both: { 'later-value': 'iets', 'font-family': 'asset:nachtletter' } } }), withPicks(plainTheme(), { icons: 'tabler' }),
].map(written);
const codes = JSON.parse(readFileSync(new URL('./fixtures/pack-codes.json', import.meta.url), 'utf8')) as Record<string, string>;
for (const code of Object.values(codes)) {
  const read = fromPackCode(code);
  if (read.ok) themes.push(read.pack.theme);
}

test('of whatever a theme has, it is the same on the page, on the hub, after a start of that, and in a browser by itself', () => {
  expect(themes).toHaveLength(8 + 3);
  for (const file of themes) {
    let kept: ReturnType<typeof looksToStore> | null = null;
    const hub = () => createSharedLooks({
      load: () => (kept ? looksFromStore(kept.doc, kept.full, kept.css, kept.takenIn, kept.live) : undefined),
      save: (doc) => { kept = JSON.parse(JSON.stringify(looksToStore(doc))) as typeof kept; },
    });
    const ops = parseLookOps(JSON.parse(JSON.stringify([{ save: file }, { css: { id: file.id, text: file.css?.text ?? null, from: 'other', ...(file.css ? { version: file.css.version } : {}) } }])));
    const first = hub();
    first.apply(ops!);
    const values = new Map<string, string>();
    const store = createLooksStore({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } });
    store.save({ ...emptyStoredLooks(), own: { themes: [file], boards: {} } });
    expect([file.name, ...[first.get(), hub().get(), store.load().own].map((looks) => lookMark(looks.themes[0]!))]).toEqual([file.name, ...Array.from({ length: 3 }, () => lookMark(file))]);
  }
  // the codes are of one theme, packed in three ways
  expect(new Set(themes.map(lookMark)).size).toBe(8 + 1);
});
