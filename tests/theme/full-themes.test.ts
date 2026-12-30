import { expect, test } from 'vitest';
import { applyLookOps as applyOld } from '../fixtures/v1-1/look-ops';
import { normalizeLooksDoc as normalizeOld } from '../fixtures/v1-1/looks-doc';
import { createLooksStore as createOldStore } from '../fixtures/v1-1/looks-store';
import { createSharedLooks as createOldHub } from '../fixtures/v1-1/shared-looks';
import { joinThemes, looksFromStore, looksToStore, shadowOf, splitThemes } from '../../src/theme/full-themes';
import type { ThemeFile } from '../../src/theme/look';
import { emptyLooksDoc, normalizeLooksDoc, type LooksDoc } from '../../src/theme/looks-doc';
import { chooseLook } from '../../src/theme/choose';
import { followOf, liveBytes } from '../../src/theme/live-doc';
import { LIVE_LIMITS } from '../../src/theme/live-file';
import { applyLookOps } from '../../src/theme/look-ops';
import { BY_LAMP, BY_SKY, EVERYTHING_LIVE, PAGE_BY_SKY } from '../helpers/live-themes';
import { FULL_LOOKS_KEY, LOOKS_KEY, createLooksStore, emptyStoredLooks } from '../../src/storage/looks-store';

const full: ThemeFile = {
  format: 2, id: 't-00000000000000aa', name: 'Strak', maker: 'x', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '1.2.0',
  values: { both: { 'tile-bg': '#ffffff' }, dark: { 'tile-bg': '#111111' } },
};
const plain: ThemeFile = { format: 1, id: 't-00000000000000bb', name: 'Zacht', maker: '', base: 'glas', seed: '#3a5ba9', userSeed: false, knobs: { strength: 'soft' }, app: '1.1.0' };
const doc = (): LooksDoc => ({ ...emptyLooksDoc(), revision: 4, themes: [plain, full], house: { theme: full.id, seed: null, mode: 'auto' }, boards: { main: full.id } });

test('the shadow of a theme is format 1 with the same id, name and knobs; the empty base becomes Rustig', () => {
  expect(shadowOf(full)).toEqual({ format: 1, id: full.id, name: 'Strak', maker: 'x', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.2.0' });
  expect(shadowOf(plain)).toEqual(plain);
});

test('split and join give back the same themes', () => {
  const { shadows, full: kept } = splitThemes([plain, full]);
  expect(shadows).toEqual([plain, shadowOf(full)]);
  expect(Object.keys(kept)).toEqual([full.id]);
  expect(joinThemes(shadows, kept)).toEqual([plain, full]);
});

test('a full theme without its shadow is gone; the name and knobs of the shadow win; a broken full theme leaves the shadow', () => {
  expect(joinThemes([plain], { [full.id]: full })).toEqual([plain]);
  const renamed = { ...shadowOf(full), name: 'Nieuw', knobs: { roundness: 'square' as const } };
  expect(joinThemes([renamed], { [full.id]: full })).toEqual([{ ...full, name: 'Nieuw', knobs: { roundness: 'square' } }]);
  expect(joinThemes([shadowOf(full)], { [full.id]: { nonsense: true } })).toEqual([shadowOf(full)]);
  const rebased = { ...shadowOf(full), base: 'uitbundig' as const };
  expect(joinThemes([rebased], { [full.id]: full })).toEqual([{ ...full, base: 'uitbundig' }]);
});

test('the looks of a hub go into two stores and come back whole', () => {
  const stored = looksToStore(doc());
  expect(stored.doc.themes).toEqual([plain, shadowOf(full)]);
  expect(normalizeLooksDoc(looksFromStore(stored.doc, stored.full))).toEqual(doc());
});

test('a hub of 1.1 keeps the theme, the house and the dashboard: going back loses nothing', () => {
  const stored = looksToStore(doc());
  const settings: Record<string, unknown> = { looks: JSON.parse(JSON.stringify(stored.doc)), full: JSON.parse(JSON.stringify(stored.full)) };
  // 1.1 starts, a flow changes light or dark, and 1.1 saves only what it knows
  const old = createOldHub({ load: () => settings['looks'], save: (saved) => { settings['looks'] = JSON.parse(JSON.stringify(saved)); } });
  expect(old.get().house.theme).toBe(full.id);
  old.setHouseMode('dark');
  expect(old.get().boards).toEqual({ main: full.id });
  // and 1.2 again
  const back = normalizeLooksDoc(looksFromStore(settings['looks'], settings['full']));
  expect(back.themes).toEqual([plain, full]);
  expect(back.house).toEqual({ theme: full.id, seed: null, mode: 'dark' });
});

test('a photo behind the page survives a page that writes back only the shadow of its theme', () => {
  const pictured: ThemeFile = { ...full, base: 'glas', values: { both: { 'page-photo': 'asset:avondmeer' }, dark: { 'page-photo': 'asset:nacht', 'page-veil': '60%' } } };
  const stored = looksToStore({ ...doc(), themes: [plain, pictured] });
  expect(JSON.stringify(stored.doc)).not.toContain('asset:');
  const saved = applyOld(normalizeOld(stored.doc), [{ save: { ...shadowOf(pictured), knobs: { roundness: 'square' } } }]);
  expect(normalizeLooksDoc(looksFromStore(JSON.parse(JSON.stringify(saved)), JSON.parse(JSON.stringify(stored.full)))).themes[1]).toEqual({ ...pictured, knobs: { roundness: 'square' } });
});

test('what 1.1 does with the shadow, 1.2 follows: removed is removed, renamed is renamed', () => {
  const stored = looksToStore(doc());
  const removed = applyOld(normalizeOld(stored.doc), [{ remove: full.id }]);
  expect(normalizeLooksDoc(looksFromStore(removed, stored.full)).themes).toEqual([plain]);
  const renamed = applyOld(normalizeOld(stored.doc), [{ save: { ...shadowOf(full), name: 'Anders' } }]);
  expect(normalizeLooksDoc(looksFromStore(renamed, stored.full)).themes[1]).toEqual({ ...full, name: 'Anders' });
});

test('a browser keeps the full themes under a key of its own, which a tab of 1.1 never touches', () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } };
  const looks = { ...emptyStoredLooks(), own: { themes: [plain, full], boards: { main: full.id } }, hub: doc() };
  expect(createLooksStore(storage).save(looks)).toBe(true);
  expect(memory.has(FULL_LOOKS_KEY)).toBe(true);
  expect(JSON.parse(memory.get(LOOKS_KEY)!).own.themes).toEqual([plain, shadowOf(full)]);
  // a tab of 1.1 that is still open reads and writes its own key again
  const old = createOldStore(storage);
  old.save({ ...old.load(), rescue: 3 });
  const back = createLooksStore(storage).load();
  expect(back.own.themes).toEqual([plain, full]);
  expect(back.hub!.themes).toEqual([plain, full]);
  expect(back.rescue).toBe(3);
});

const living = (): LooksDoc => ({ ...doc(), live: { house: { seed: BY_LAMP }, themes: { [full.id]: PAGE_BY_SKY } } });
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test('what follows something is stored apart: what versions of before read stays exactly as it was', () => {
  const { live, ...rest } = looksToStore(living());
  expect(JSON.stringify(rest)).toBe(JSON.stringify((({ live: _none, ...plainly }) => plainly)(looksToStore(doc()))));
  expect(live).toEqual(living().live);
  expect(looksToStore(doc()).live).toBeUndefined();
  expect(normalizeLooksDoc(looksFromStore(rest.doc, rest.full, rest.css, rest.takenIn, live))).toEqual(living());
  expect(normalizeLooksDoc(looksFromStore(rest.doc, rest.full, rest.css, rest.takenIn))).toEqual(doc());
});

test('a version that knows of nothing that follows sees a plain theme with its fixed colours, and what it writes back leaves the rest', () => {
  const stored = copy(looksToStore(living()));
  // it reads the four places it knows, changes the theme, and writes those four again
  const seen = normalizeLooksDoc(looksFromStore(stored.doc, stored.full, stored.css, stored.takenIn));
  expect(seen.themes).toEqual([plain, full]);
  expect(normalizeOld(living())).toEqual(normalizeOld(doc()));
  const written = looksToStore(applyLookOps(seen, [{ save: { ...full, name: 'Zee' } }, { house: { mode: 'dark' } }]));
  const back = normalizeLooksDoc(looksFromStore(written.doc, written.full, written.css, written.takenIn, stored.live));
  expect(back.themes).toEqual([plain, { ...full, name: 'Zee' }]);
  expect(back.live).toEqual(living().live);
});

test('the line of a theme that such a version threw away stays, follows nothing, and goes when the theme is taken out here', () => {
  const stored = copy(looksToStore(living()));
  const removed = applyOld(normalizeOld(stored.doc), [{ remove: full.id }]);
  const back = normalizeLooksDoc(looksFromStore(removed, stored.full, stored.css, stored.takenIn, stored.live));
  expect(back.themes).toEqual([plain]);
  expect(back.live).toEqual(living().live);
  const device = { followStyle: false, followMode: true, theme: full.id, seed: null, mode: 'auto' as const, fromBefore: false, helder: false, ignoreBoards: false };
  const chosen = chooseLook({ role: 'edit', device, house: back.house, board: full.id, themes: back.themes });
  expect(followOf({ chosen, live: { themes: back.live!.themes! }, device: null, slots: {} })).toBeNull();
  expect(applyLookOps(back, [{ remove: full.id }]).live).toEqual({ house: { seed: BY_LAMP } });
});

test('looks that are not there or cannot be read take nothing along of what follows', () => {
  const { live } = looksToStore(living());
  for (const lost of [undefined, null, 'broken', [], {}, { themes: 'broken' }]) {
    const read = normalizeLooksDoc(looksFromStore(lost, undefined, undefined, undefined, live));
    expect([lost, read]).toEqual([lost, { ...emptyLooksDoc(), live }]);
    // and it is there for whatever is written after that
    expect(looksToStore(applyLookOps(read, [{ house: { mode: 'dark' } }])).live).toEqual(live);
  }
  expect(normalizeLooksDoc(looksFromStore(undefined, undefined, undefined, undefined, 'broken'))).toEqual(emptyLooksDoc());
});

test('when there is too much, which themes there are is only looked at once the whole ones are put together again', () => {
  const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
  const all = Array.from({ length: 24 }, (_, i) => id(i));
  // whole themes of the later format, of which a version of before wrote back only the shadows, and only of the last ones
  const here = all.slice(14).map((theme): ThemeFile => ({ ...full, id: theme }));
  const { shadows, full: kept } = splitThemes(here);
  const raw = { house: { seed: BY_SKY }, themes: Object.fromEntries(all.map((theme) => [theme, EVERYTHING_LIVE])) };
  const read = normalizeLooksDoc(looksFromStore({ ...doc(), themes: shadows }, kept, undefined, undefined, raw));
  expect(read.themes).toEqual(here);
  expect(liveBytes(read.live)).toBeLessThanOrEqual(LIVE_LIMITS.docBytes);
  expect(here.filter((theme) => !(theme.id in read.live!.themes!))).toEqual([]);
  expect(Object.keys(read.live!.themes!).length).toBeGreaterThan(here.length);
});
