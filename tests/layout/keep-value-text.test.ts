import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { keepValueText, KNOWN_KINDS, knowsValueText } from '../../src/layout/keep-widgets';
import { layoutSlotRefs } from '../../src/layout/slots';
import type { HeroChoice, HubLayout, SectionLayout, TileLayout } from '../../src/layout/types';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';
import { noteTile, ownHero, withEveryText } from '../helpers/value-text';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'value-text');

/** What stands on the hub: every text with values, and the names of the devices in them. */
const current = (): HubLayout => {
  const layout = withEveryText();
  return deepFreeze({ ...layout, names: Object.fromEntries(['accu', 'd1', ...layoutSlotRefs(layout)].map((ref) => [ref, `Naam ${ref}`])) });
};
/** What the hub keeps when a page that does not know them saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = asOlderPage(was);
  change(layout);
  return keepValueText({ [ID]: deepFreeze(layout) }, { [ID]: was })[ID]!;
};
const own = (layout: HubLayout) => layout.dashboards.find((d) => d.id === 'd-1')!;
const hero = (layout: HubLayout): SectionLayout => own(layout).sections!.find((s) => s.id === 'hero:d-1')!;
const section = (layout: HubLayout, id = 'own:a'): SectionLayout => own(layout).sections!.find((s) => s.id === id)!;
const note = (layout: HubLayout): TileLayout | undefined => own(layout).sections!.flatMap((s) => s.tiles).find((tile) => tile.id === 't-note');
const values = (tile: TileLayout | undefined) => (tile?.spec.kind === 'widget' ? tile.spec.values : undefined);

test('a page says it knows texts with values', () => {
  expect(KNOWN_KINDS).toContain('value-text');
  expect([knowsValueText({ knows: [...KNOWN_KINDS] }), knowsValueText({ knows: BEFORE }), knowsValueText({}), knowsValueText(null)]).toEqual([true, false, false, false]);
});

test('a page of before that moves a tile keeps every text with values, the places of themes and the house, and their names', () => {
  const kept = saved((layout) => { section(layout).tiles.reverse(); });
  const expected = structuredClone(current());
  section(expected).tiles.reverse();
  expect(kept).toEqual(expected);
});

test('the greeting stays on an overview that fills itself, also when such a page makes it an own one or puts it back', () => {
  const greeting = current().dashboards[0]!.greeting;
  expect(saved(() => {}).dashboards[0]).toEqual({ ...overview(null), greeting });
  expect(saved((layout) => { layout.dashboards[0] = overview([ownSection('own:n')]); }).dashboards[0]).toEqual({ ...overview([ownSection('own:n')]), greeting });
  const arranged = hubLayout([{ ...overview([ownSection('own:n', [], { title: { text: '{time}' } })]), greeting: greeting! }]);
  expect(saved((layout) => { layout.dashboards[0]!.sections = null; }, arranged)).toEqual(hubLayout([{ ...overview(null), greeting: greeting! }]));
});

test('a name such a page changes counts: the title goes and the count beside it is back, the rest stays', () => {
  const kept = saved((layout) => { section(layout).name = 'Lampen'; });
  const { title: _title, counter: _counter, ...rest } = structuredClone(section(current()));
  expect(section(kept)).toEqual({ ...rest, name: 'Lampen' });
  expect([hero(kept), own(kept).greeting, kept.themeSlots, kept.houseSlots]).toEqual([hero(current()), own(current()).greeting, current().themeSlots, current().houseSlots]);
  // the device that only that title named is not needed any more
  expect(kept.names).not.toHaveProperty('titles');
});

test('a section whose name stays keeps its count switched off, whatever else such a page changes', () => {
  const kept = saved((layout) => { Object.assign(section(layout), { icon: 'lightbulb' }); });
  expect(section(kept)).toEqual({ ...section(current()), icon: 'lightbulb' });
});

test('another name or line of a hero counts, each for itself; another number leaves both', () => {
  const [{ nameText, lineText, ...plain }, line] = [hero(current()).hero!, { deviceId: 'accu', capabilityId: 'measure_time' }];
  const after = (change: Partial<HeroChoice>): HeroChoice | null => hero(saved((layout) => { Object.assign(hero(layout).hero!, change); })).hero;
  expect(after({ name: 'Batterij' })).toEqual({ ...plain, name: 'Batterij', lineText });
  expect(after({ line })).toEqual({ ...plain, line, nameText });
  expect(after({ main: { deviceId: 'zon', capabilityId: 'measure_power' } })).toEqual({ ...plain, main: { deviceId: 'zon', capabilityId: 'measure_power' }, nameText, lineText });
  // automatic again: no name or line of its own, so no texts either
  expect(hero(saved((layout) => { hero(layout).hero = null; }))).toEqual(heroSection('hero:d-1', null));
  // and a hero that was automatic gets nothing
  const automatic = hubLayout([overview(null), board('d-1', [heroSection('hero:d-1', null)])]);
  expect(hero(saved((layout) => { hero(layout).hero = ownHero(); }, automatic))).toEqual(heroSection('hero:d-1', ownHero()));
});

test('another text of a note counts; anything else of it leaves the values', () => {
  expect(note(saved((layout) => { (note(layout)!.spec as { settings: Record<string, unknown> }).settings['text'] = 'Buiten is het koud'; }))).toEqual(noteTile('t-note', 'Buiten is het koud'));
  const wider = saved((layout) => { Object.assign(note(layout)!, { size: 'single', label: 'Weer' }); });
  expect(values(note(wider))).toEqual(values(note(current())));
  // another widget under the same id is no note any more
  const clock = saved((layout) => { Object.assign(note(layout)!.spec, { widget: 'clock', settings: { text: 'Binnen is het warm' } }); });
  expect(note(clock)!.spec).not.toHaveProperty('values');
});

test('what such a page takes away takes its text along, and a tile it moves keeps it', () => {
  const noTile = saved((layout) => { section(layout).tiles.shift(); });
  expect(section(noTile).tiles).toEqual([sensorTile('t-1', 'd1')]);
  const noSection = saved((layout) => { own(layout).sections!.pop(); });
  expect(own(noSection).sections!.map((s) => s.id)).toEqual(['hero:d-1']);
  const noBoard = saved((layout) => { layout.dashboards.pop(); });
  expect(noBoard.dashboards).toEqual([current().dashboards[0]]);
  for (const kept of [noTile, noSection, noBoard]) {
    expect(kept.names).not.toHaveProperty('notes');
    expect(kept.houseSlots).toEqual(current().houseSlots);
  }
  // elsewhere, in a section it made itself
  const moved = saved((layout) => { layout.dashboards[0] = overview([ownSection('own:new', [section(layout).tiles.shift()!])]); });
  expect(moved.dashboards[0]!.sections![0]!.tiles).toEqual([note(current())]);
  expect(moved.names['notes']).toBe('Naam notes');
});

test('a house the hub did not know, and one without such texts, come in as they are', () => {
  const plain = deepFreeze(hubLayout([overview(null), board('d-1', [heroSection('hero:d-1'), ownSection('own:a', [noteTile('t-note', 'x')])])], { names: { d1: 'Een' } }));
  expect(keepValueText({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepValueText({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
});

test('through the hub: a page of before loses nothing and makes no new version for it, a page that knows them can take them away', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (layout: HubLayout, knows: readonly string[]) => hub.put(hub.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
  put(current(), KNOWN_KINDS);
  const same = put(asOlderPage(current()), BEFORE);
  expect([same.doc.revision, same.doc.layouts[ID]]).toEqual([1, current()]);
  const older = asOlderPage(current());
  own(older).name = 'Buiten';
  expect(put(older, BEFORE).doc.layouts[ID]).toEqual({ ...current(), dashboards: [current().dashboards[0], { ...own(current()), name: 'Buiten' }] });
  expect(put(older, KNOWN_KINDS).doc.layouts[ID]).toEqual(older);
});

// Such a page does not check what it reads: it keeps the fields it does not know, and sends them along with what it changed.

/** What the hub keeps when a page that passes on everything it was given saves the layout after `change`. */
const passedOn = (change: (layout: HubLayout) => void): HubLayout => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  hub.put(0, structuredClone({ layouts: { [ID]: current() }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  const { layouts, revision } = structuredClone(hub.get());
  change(layouts[ID]!);
  return hub.put(revision, { layouts, sectionSeeds: {}, knows: BEFORE }).doc.layouts[ID]!;
};

test('a name, line or text that such a page changes counts, also when it sends the text with values along', () => {
  const named = passedOn((layout) => { section(layout).name = 'Lampen'; });
  const { title: _title, counter: _counter, ...rest } = structuredClone(section(current()));
  expect(section(named)).toEqual({ ...rest, name: 'Lampen' });
  const { nameText, lineText, ...plain } = hero(current()).hero!;
  expect(hero(passedOn((layout) => { hero(layout).hero!.name = 'Batterij'; })).hero).toEqual({ ...plain, name: 'Batterij', lineText });
  const line = { deviceId: 'accu', capabilityId: 'measure_time' };
  expect(hero(passedOn((layout) => { hero(layout).hero!.line = line; })).hero).toEqual({ ...plain, line, nameText });
  expect(note(passedOn((layout) => { (note(layout)!.spec as { settings: Record<string, unknown> }).settings['text'] = 'Heel iets anders'; }))).toEqual(noteTile('t-note', 'Heel iets anders'));
});

test('anything else that such a page changes leaves every text with values it sends along', () => {
  expect(passedOn(() => {})).toEqual(current());
  const expected = structuredClone(current());
  section(expected).tiles.reverse();
  expect(passedOn((layout) => { section(layout).tiles.reverse(); })).toEqual(expected);
});

test('what such a page still sends of a text or a place of the house that was taken away meanwhile does not bring it back', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  hub.put(0, structuredClone({ layouts: { [ID]: current() }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  const stale = structuredClone(hub.get().layouts);
  const without = asOlderPage(current());
  hub.put(1, structuredClone({ layouts: { [ID]: without }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  const saved = hub.put(2, { layouts: stale, sectionSeeds: {}, knows: BEFORE });
  expect(saved.doc.layouts[ID]).toEqual({ ...without, names: current().names });
});
