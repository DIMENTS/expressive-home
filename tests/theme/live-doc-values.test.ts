import { describe, expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import type { SharedLayouts } from '../../src/home-server/shared-layouts';
import type { SharedWidgets } from '../../src/home-server/shared-widgets';
import { LIVE_LOOKS_KEY, LOOKS_KEY, createLooksStore, emptyStoredLooks } from '../../src/storage/looks-store';
import { looksFromStore, looksToStore } from '../../src/theme/full-themes';
import { liveBytes } from '../../src/theme/live-doc';
import { LIVE_LIMITS, liveCount, liveSlots, type LiveTheme } from '../../src/theme/live-file';
import type { ThemeFile } from '../../src/theme/look';
import type { LookOp } from '../../src/theme/look-ops';
import { fromPackText, packText, writtenPack } from '../../src/theme/package-file';
import { fromPackCode, toFileText, toPackCode, toShareCode } from '../../src/theme/share-code';
import { BY_LAMP, BY_SKY, EVERYTHING_LIVE } from '../helpers/live-themes';
import { packOfTheme, plainTheme } from '../helpers/style-packs';

// Values of a theme that follow the house, layer by layer: how they are kept on the hub and in a browser, what takes them
// away and what does not, and that nothing of the house itself goes along with a theme.

/** Every source there is, over the base colour and all three layers. */
const LAYERS: LiveTheme = {
  seed: BY_SKY,
  both: { 'page-bg': { source: 'season', colours: { spring: '#dfeedd', autumn: '#eeddcc' } }, 'tile-bg': BY_LAMP },
  light: { 'tile-fg': { source: 'weather', colours: { sun: '#33271a', rain: '#1a2733' } } },
  dark: { 'page-bg': { source: 'value', colours: { low: '#101c2c', high: '#2c1c10' }, slot: 'buiten', prop: 'measure_temperature', from: 0, to: 25 }, 'chip-bg': { source: 'value', colours: { low: '#1d3b2a', high: '#3b1d1d' }, prop: 'net', from: -2000, to: 2000 } },
};
const A = 't-aaaaaaaaaaaaaaaa';
const B = 't-bbbbbbbbbbbbbbbb';
const theme = (id: string, more: Partial<ThemeFile> = {}): ThemeFile => plainTheme({ format: 2, id, name: id, values: { both: { 'page-bg': '#e8e8f0' } }, ...more });

/** A hub that keeps its looks the way it does on disk: in text, each part apart. */
function hub() {
  let kept: Record<string, unknown> = {};
  const make = () => createSharedLooks({
    load: () => looksFromStore(kept['doc'], kept['full'], kept['css'], kept['takenIn'], kept['live']),
    save: (doc) => { kept = JSON.parse(JSON.stringify(looksToStore(doc))) as Record<string, unknown>; },
  });
  const looks = make();
  const documents = createDocuments({ layouts: {} as SharedLayouts, widgets: {} as SharedWidgets, looks });
  return { looks, again: () => make().get(), kept: () => kept, send: (ops: LookOp[], away = false) => documents.looksOps('edit', JSON.parse(JSON.stringify(ops)), away) };
}

test('it holds all there is: every source, the base colour and three layers', () => {
  expect(new Set([LAYERS.seed!, ...(['both', 'light', 'dark'] as const).flatMap((layer) => Object.values(LAYERS[layer]!))].map(({ source }) => source)).size).toBe(5);
  expect([liveCount(LAYERS), liveSlots(LAYERS)]).toEqual([6, [{ name: 'lamp', for: 'lamp' }, { name: 'buiten', for: 'number' }]]);
});

describe('on the hub', () => {
  test.each([false, true])('a theme and what follows in every layer come in one request and are there after a restart (away: %s)', (away) => {
    const { send, looks, again, kept } = hub();
    expect(send([{ save: theme(A) }, { liveTheme: { id: A, live: LAYERS } }], away)).toMatchObject({ doc: { revision: 1, live: { themes: { [A]: LAYERS } } } });
    expect(again()).toEqual(looks.get());
    // apart from the themes: those are what a version of before reads
    expect(JSON.stringify([kept()['doc'], kept()['full']])).not.toMatch(/season|weather|"lamp"/);
    expect(kept()['live']).toEqual({ themes: { [A]: LAYERS } });
  });

  test('saving the theme without a word about it leaves it, only its own operation takes it away', () => {
    const { send, looks } = hub();
    send([{ save: theme(A) }, { liveTheme: { id: A, live: LAYERS } }]);
    // a page that only knows themes writes the whole of one back
    send([{ save: theme(A, { name: 'Zee', values: { dark: { 'page-bg': '#101010' } } }) }]);
    expect([looks.get().themes[0]!.name, looks.get().live]).toEqual(['Zee', { themes: { [A]: LAYERS } }]);
    send([{ liveTheme: { id: A, live: null } }]);
    expect(looks.get()).not.toHaveProperty('live');
    expect(looks.get().themes[0]!.name).toBe('Zee');
  });

  test('a copy gets what it was a copy of has, and throwing one away leaves the other', () => {
    const { send, looks } = hub();
    send([{ save: theme(A) }, { liveTheme: { id: A, live: LAYERS } }]);
    send([{ save: theme(B) }, { liveTheme: { id: B, live: looks.get().live!.themes![A]! } }]);
    expect(looks.get().live).toEqual({ themes: { [A]: LAYERS, [B]: LAYERS } });
    send([{ remove: A }]);
    expect(looks.get().live).toEqual({ themes: { [B]: LAYERS } });
  });

  test('more than the house may keep is refused as a whole, and what makes it smaller always goes', () => {
    const { send, looks } = hub();
    const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
    const one = (i: number): LookOp[] => [{ save: theme(id(i)) }, { liveTheme: { id: id(i), live: { light: EVERYTHING_LIVE.both! } } }];
    let count = 0;
    while (!('error' in send(one(count)))) count += 1;
    const full = looks.get();
    expect(count).toBeGreaterThan(5);
    expect(liveBytes(full.live)).toBeGreaterThan(LIVE_LIMITS.docBytes * 0.9);
    expect(send(one(count))).toEqual({ error: 'too-big' });
    // not half of it: the theme is not there either
    expect(looks.get()).toBe(full);
    expect(send([{ liveTheme: { id: id(0), live: LAYERS } }])).toMatchObject({ doc: { revision: full.revision + 1 } });
    expect(send([{ liveTheme: { id: id(1), live: null } }])).toMatchObject({ doc: { revision: full.revision + 2 } });
  });
});

describe('in a browser', () => {
  function memory() {
    const items = new Map<string, string>();
    return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  }

  test('its own themes keep it under a key of its own, in every layer, through a page that does not know of it', () => {
    const storage = memory();
    const looks = { ...emptyStoredLooks(), own: { themes: [theme(A)], boards: {}, live: { house: { south: true as const }, themes: { [A]: LAYERS } } } };
    expect(createLooksStore(storage).save(looks)).toBe(true);
    expect(createLooksStore(storage).load().own).toEqual(looks.own);
    expect(storage.items.get(LOOKS_KEY)).not.toMatch(/season|south/);
    storage.setItem(LOOKS_KEY, storage.items.get(LOOKS_KEY)!.replace(`"name":"${A}"`, '"name":"Zee"'));
    expect(createLooksStore(storage).load().own).toMatchObject({ themes: [{ name: 'Zee' }], live: looks.own.live });
    expect(JSON.parse(storage.items.get(LIVE_LOOKS_KEY)!)).toEqual({ own: looks.own.live });
  });
});

describe('which half of the world the house is in', () => {
  test('is kept beside what the house follows, also by itself, and goes nowhere with a theme', () => {
    const { send, again } = hub();
    send([{ save: theme(A) }, { liveTheme: { id: A, live: LAYERS } }, { liveHouse: { south: true } }]);
    expect(again().live).toEqual({ house: { south: true }, themes: { [A]: LAYERS } });
    const [file] = again().themes;
    const pack = packOfTheme(file!, { live: again().live!.themes![A]! });
    for (const text of [toFileText(file!), toPackCode(pack), packText(pack), JSON.stringify(writtenPack(pack, 'all'))]) expect(text).not.toContain('south');
    expect(atob(toShareCode(file!).split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).not.toContain('south');
    expect(fromPackCode(toPackCode(pack))).toEqual({ ok: true, pack, dropped: [] });
  });

  test('is never taken from a theme, not from its operation and not from a file', () => {
    const { send, looks } = hub();
    send([{ save: theme(A) }, { liveTheme: { id: A, live: { ...LAYERS, south: true } as LiveTheme } }]);
    expect(looks.get().live).toEqual({ themes: { [A]: LAYERS } });
    const text = packText(packOfTheme(theme(A), { live: LAYERS })).replace('"live": {', '"live": { "south": true, "house": { "south": true },');
    expect(fromPackText(text)).toMatchObject({ ok: true, pack: { live: LAYERS }, dropped: ['live.south', 'live.house'] });
  });

  test('stays when every device goes back to Rustig: the house has not moved', () => {
    const { send, looks, again } = hub();
    send([{ save: theme(A) }, { liveTheme: { id: A, live: LAYERS } }, { liveHouse: { seed: BY_LAMP, south: true } }]);
    expect(looks.reset().live).toEqual({ house: { south: true }, themes: { [A]: LAYERS } });
    expect(again().live).toEqual(looks.get().live);
  });
});
