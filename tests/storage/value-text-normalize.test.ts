import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { readLayoutFile, writeLayoutFile } from '../../src/layout/file';
import type { HubLayout, SectionLayout } from '../../src/layout/types';
import { createDefaultConfig } from '../../src/storage/config';
import { hubChoices, normalizeHubLayout } from '../../src/storage/layout-normalize';
import { createLocalConfigStore, STORAGE_KEY } from '../../src/storage/local-store';
import { LIMITS_LOOKS } from '../../src/theme/theme-file';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { noteTile, OWN_THEME, ownHero, withEveryText } from '../helpers/value-text';

const ID = '5f2a00000000000000000c81';
const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const read = (layout: unknown): HubLayout => normalizeHubLayout(round(layout))!;
const out = { out: { deviceId: 'd-out' } };

test('every text with values comes back as it was, also a greeting of the overview that fills itself', () => {
  expect(read(withEveryText())).toEqual(withEveryText());
  expect(read(withEveryText()).dashboards[0]!.sections).toBeNull();
  expect(read(read(withEveryText()))).toEqual(withEveryText());
});

test('every text with values comes back through the storage of a browser, the hub and a file', async () => {
  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } };
  await createLocalConfigStore(storage).save({ ...createDefaultConfig(), layouts: { [ID]: withEveryText() } });
  expect(map.has(STORAGE_KEY)).toBe(true);
  expect((await createLocalConfigStore(storage).load()).layouts[ID]).toEqual(withEveryText());

  let kept: unknown;
  const hub = createSharedLayouts({ load: () => undefined, save: (doc) => { kept = round(doc); } });
  expect(hub.put(0, round({ layouts: { [ID]: withEveryText() }, sectionSeeds: {}, knows: KNOWN_KINDS })).doc.layouts[ID]).toEqual(withEveryText());
  expect(createSharedLayouts({ load: () => kept, save: () => {} }).get().layouts[ID]).toEqual(withEveryText());

  const { dashboards, themeSlots, houseSlots } = withEveryText();
  const file = writeLayoutFile({ homeyId: ID, theme: { seed: '#a6422a', mode: 'dark', density: 'compact' }, sectionSeeds: {}, layout: withEveryText() }, new Date());
  expect(readLayoutFile(file)).toMatchObject({ version: 1, dashboards, themeSlots, houseSlots });
});

test('a layout of before is read and written as it was, letter by letter', () => {
  const text = JSON.stringify({
    dashboards: [
      { id: 'overview', name: null, icon: null, sections: null, chart: 'solar', phoneSizes: { 'device-1:light': 'wide' } },
      {
        id: 'd-1', name: 'Buiten', icon: 'deck', sections: [
          { id: 'hero:d-1', kind: 'hero', column: 'left', name: null, icon: null, tiles: [], hero: { main: { deviceId: 'accu', capabilityId: 'measure_battery' }, line: null, stats: [{ net: true }], name: 'Accu {thuis}' } },
          {
            id: 'own:a', kind: 'own', column: 'right', name: 'Licht {1}', icon: 'park',
            tiles: [{ id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'note', settings: { text: 'Sleutel onder {de} mat' } }, size: 'wide', label: null, icon: null, source: 'device', phoneSize: 'single' }],
            hero: null, zone: 'z-1', span: 2, frame: false, heading: false,
          },
        ], arrangement: { kind: 'grid', columns: 3 },
      },
    ],
    known: ['accu'], names: { accu: 'Accu' }, grouping: 'zone', rooms: false,
  });
  expect(JSON.stringify(normalizeHubLayout(JSON.parse(text)))).toBe(text);
});

test('a text that is wrong falls away and takes nothing along', () => {
  const wrong = [null, 5, 'tekst', {}, { text: '' }, { text: 7 }, { text: 'x'.repeat(501) }, { slots: out }];
  for (const text of wrong) {
    const layout = withEveryText();
    const [first, second] = layout.dashboards as unknown as [Record<string, unknown>, Record<string, unknown>];
    const [hero, section] = second['sections'] as [SectionLayout, SectionLayout];
    first['greeting'] = text;
    second['greeting'] = text;
    Object.assign(hero.hero!, { nameText: text, lineText: text });
    Object.assign(section, { title: text });
    Object.assign(section.tiles[0]!.spec, { values: text });
    expect([text, read(layout)]).toEqual([text, hubLayout([
      overview(null),
      board('d-1', [heroSection('hero:d-1', ownHero()), ownSection('own:a', [noteTile('t-note', 'Binnen is het warm'), sensorTile('t-1', 'd1')], { name: 'Licht', counter: false })]),
    ], { themeSlots: layout.themeSlots!, houseSlots: layout.houseSlots! })]);
  }
});

test('a wrong device in a text falls away, the text stays', () => {
  const layout = hubLayout([{ ...overview(null), greeting: { text: 'Buiten {out}', slots: { out: { deviceId: '__proto__' }, Wrong: { deviceId: 'd-out' } } } }]);
  expect(read(layout)).toEqual(hubLayout([{ ...overview(null), greeting: { text: 'Buiten {out}' } }]));
});

test('each place has its own limit', () => {
  const text = { text: 'x'.repeat(140) };
  const layout = read(hubLayout([{ ...overview([
    heroSection('hero:main', ownHero({ nameText: text, lineText: text })), ownSection('own:a', [noteTile('t-1', 'x', text)], { title: text }),
  ]), greeting: text }]));
  expect(layout).toEqual(hubLayout([{ ...overview([heroSection('hero:main', ownHero()), ownSection('own:a', [noteTile('t-1', 'x', text)])]), greeting: text }]));
});

test('a title and a counter that is off belong to a section, not to a hero', () => {
  const extra = { title: { text: '{time}' }, counter: false as const };
  expect(read(hubLayout([overview([{ ...heroSection(), ...extra }, ownSection('own:a', [], extra)])])))
    .toEqual(hubLayout([overview([heroSection(), ownSection('own:a', [], extra)])]));
});

test('a counter is off, or there is nothing to say of it', () => {
  for (const counter of [true, null, 0, 'false', undefined]) {
    const section = read(hubLayout([overview([ownSection('own:a', [], { counter: counter as unknown as false })])])).dashboards[0]!.sections![0]!;
    expect([counter, Object.hasOwn(section, 'counter')]).toEqual([counter, false]);
  }
});

test('only a note has a text with values', () => {
  const values = { text: 'Het is {time}' };
  const clock = tileLayout({ kind: 'widget', id: 't-1', size: 'wide', widget: 'clock', settings: {}, values });
  const sensor = { ...sensorTile('t-2', 'd1'), spec: { ...sensorTile('t-2', 'd1').spec, values } } as unknown as ReturnType<typeof sensorTile>;
  const tiles = read(hubLayout([overview([ownSection('own:a', [clock, sensor, noteTile('t-3', 'Hoi', values)])])])).dashboards[0]!.sections![0]!.tiles;
  expect(tiles.map((tile) => Object.hasOwn(tile.spec, 'values'))).toEqual([false, false, true]);
});

test('the places of a theme are kept under a theme there can be, those of the house by themselves', () => {
  const choices = hubChoices({
    themeSlots: { rustig: out, [OWN_THEME]: out, onbekend: out, constructor: out, 't-kort': out, helder: { Wrong: out.out }, glas: 'x' },
    houseSlots: { ...out, Wrong: out.out },
  });
  expect(choices).toEqual({ themeSlots: { rustig: out, [OWN_THEME]: out }, houseSlots: out });
  for (const raw of [null, 'x', [], {}, { onbekend: out }, { glas: {} }]) expect(hubChoices({ themeSlots: raw, houseSlots: raw })).toEqual({});
});

test('there are places for as many themes as there can be', () => {
  const themeSlots = Object.fromEntries(Array.from({ length: LIMITS_LOOKS.themes + 5 }, (_, i) => [`t-${String(i).padStart(16, '0')}`, out]));
  expect(Object.keys(hubChoices({ themeSlots }).themeSlots!)).toEqual(Object.keys(themeSlots).slice(0, 50));
});
