import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, keepPopups, KNOWN_KINDS, knowsPopups, toPages } from '../../src/layout/keep-widgets';
import type { HubLayout, SectionLayout } from '../../src/layout/types';
import { board, deepFreeze, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';
import { popupTile, withEveryPopup } from '../helpers/popups';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'popups');

const current = (): HubLayout => deepFreeze(withEveryPopup());
/** What the hub keeps when a page that does not know pop-ups saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = asOlderPage(was);
  change(layout);
  return keepPopups({ [ID]: deepFreeze(layout) }, { [ID]: was })[ID]!;
};
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;

test('a page says it knows pop-ups, after what came before them', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('free-layout')).slice(0, 4)).toEqual(['free-layout', 'value-text', 'popups', 'photo']);
  expect([knowsPopups({ knows: [...KNOWN_KINDS] }), knowsPopups({ knows: BEFORE }), knowsPopups({}), knowsPopups(null)]).toEqual([true, false, false, false]);
});

test('a page of before keeps every pop-up, also of a tile it moved to another section', () => {
  expect(saved(() => {})).toEqual(current());
  const moved = saved((layout) => { section(layout, 'own:b').tiles.push(...section(layout, 'own:a').tiles.splice(0, 2)); });
  expect(section(moved, 'own:b').tiles).toEqual(section(current(), 'own:a').tiles.slice(0, 2));
  expect(section(moved, 'own:a')).toEqual({ ...section(current(), 'own:a'), tiles: section(current(), 'own:a').tiles.slice(2) });
});

test('another tap that such a page chose stays', () => {
  const kept = saved((layout) => {
    const [first, second] = section(layout, 'own:a').tiles;
    first!.tap = { do: 'nothing' };
    second!.tap = { do: 'board', boardId: 'd-2' };
  });
  expect(section(kept, 'own:a').tiles.map((tile) => tile.tap)).toEqual([{ do: 'nothing' }, { do: 'board', boardId: 'd-2' }, { do: 'popup', zoneId: 'z-1' }, undefined]);
  // only a pop-up comes back: another tap was known, so taking it away was a choice
  const other = deepFreeze(hubLayout([overview([ownSection('own:a', [popupTile('t-1', { do: 'rooms' })])])]));
  expect(saved((layout) => { delete section(layout, 'own:a').tiles[0]!.tap; }, other)).toEqual(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'device-t-1')])])]));
  // nor on something that has no tap of its own
  const flow = saved((layout) => { section(layout, 'own:a').tiles[0] = flowTile('t-1', 'f1'); });
  expect(section(flow, 'own:a').tiles[0]).toEqual(flowTile('t-1', 'f1'));
});

test('a tile, section or dashboard that such a page took away does not come back', () => {
  const kept = saved((layout) => {
    section(layout, 'own:a').tiles.shift();
    layout.dashboards[0]!.sections = layout.dashboards[0]!.sections!.filter((s) => s.id !== 'own:b');
    layout.dashboards.pop();
  });
  expect(kept).toEqual(hubLayout([overview([heroSection('hero:main'), { ...section(current(), 'own:a'), tiles: section(current(), 'own:a').tiles.slice(1) }])], { roomsOpen: 'popup' }));
  // put back to a dashboard that fills itself: its sections are gone
  expect(saved((layout) => { layout.dashboards[0] = overview(null); }).dashboards[0]).toEqual(overview(null));
});

test('the overview never leaves the bar, and a hero is never collapsed', () => {
  const wrong = deepFreeze(hubLayout([
    { ...overview([{ ...heroSection('hero:main'), folded: true }, ownSection('own:a', [], { folded: true })]), inBar: false },
    board('d-2', [ownSection('own:c', [], { folded: true })], { inBar: false }),
  ]));
  const kept = saved((layout) => { layout.dashboards[1]!.sections!.unshift(heroSection('hero:d-2')); }, wrong);
  expect(kept).toEqual(hubLayout([
    overview([heroSection('hero:main'), ownSection('own:a', [], { folded: true })]),
    board('d-2', [heroSection('hero:d-2'), ownSection('own:c', [], { folded: true })], { inBar: false }),
  ]));
  // a section that such a page made a hero of
  const hero = saved((layout) => { Object.assign(section(layout, 'own:c'), { kind: 'hero' }); });
  expect(section(hero, 'own:c')).not.toHaveProperty('folded');
});

test('a house the hub did not know, and one without pop-ups, come in as they are', () => {
  const plain = deepFreeze(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'd1')])]), board('d-2', [])]));
  expect(keepPopups({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepPopups({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
});

// ----- on its way to a page -----

/** The taps a page of before draws: at any other it stops halfway, and the tile stays empty. */
const DRAWN = ['open', 'nothing', 'flow', 'board', 'rooms', 'room'];
const tilesOf = (layouts: Record<string, HubLayout>) => layouts[ID]!.dashboards.flatMap((d) => (d.sections ?? []).flatMap((s) => s.tiles));

test('a tap that opens a pop-up goes to a page beside the tap, where a page of before does not look', () => {
  const sent = toPages({ [ID]: current() });
  expect(tilesOf(sent).slice(0, 3).map((tile) => [tile.tap, (tile as { popup?: unknown }).popup])).toEqual([
    [undefined, { boardId: 'd-2', sectionId: 'own:c' }], [undefined, { boardId: 'd-2' }], [undefined, { zoneId: 'z-1' }],
  ]);
  // everything else as it was, and a page of now has it back to the letter
  expect(asOlderPage(sent[ID]!).dashboards[1]).toEqual(asOlderPage(current()).dashboards[1]);
  expect(JSON.stringify(fromHub(sent))).toBe(JSON.stringify({ [ID]: current() }));
});

test('other taps, and what stands around them, go as they are and in the same order', () => {
  const limits = { measure_temperature: { warn: { above: 25 } } };
  const plain = deepFreeze({ [ID]: hubLayout([overview(null), board('d-2', [ownSection('own:a', [popupTile('t-1', { do: 'rooms' }, { limits }), flowTile('t-2', 'f1')])])]) });
  expect(toPages(plain)).toBe(plain);
  expect(fromHub(plain)).toBe(plain);
  const between = deepFreeze({ [ID]: hubLayout([overview([ownSection('own:a', [{ ...popupTile('t-1'), limits }])])]) });
  expect(JSON.stringify(fromHub(toPages(between)))).toBe(JSON.stringify(between));
});

test('through the hub: whatever a page is told, it never gets a tap that a page of before cannot draw', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const first = hub.put(0, structuredClone({ layouts: { [ID]: withEveryPopup() }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  const refused = hub.put(0, { layouts: {}, sectionSeeds: {}, knows: BEFORE });
  const same = hub.put(1, { layouts: structuredClone(hub.get().layouts), sectionSeeds: {}, knows: BEFORE });
  expect([first.ok, refused.ok, same.ok, same.doc.revision]).toEqual([true, false, true, 1]);
  for (const doc of [hub.get(), first.doc, refused.doc, same.doc]) {
    expect(tilesOf(doc.layouts).flatMap((tile) => (tile.tap ? [tile.tap.do] : [])).every((tap) => DRAWN.includes(tap))).toBe(true);
    expect(fromHub(doc.layouts)).toEqual({ [ID]: withEveryPopup() });
  }
});

test('a page of before that sends along what it was given keeps the pop-ups, chooses another tap, and brings nothing back that was taken away meanwhile', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  hub.put(0, structuredClone({ layouts: { [ID]: withEveryPopup() }, sectionSeeds: {}, knows: KNOWN_KINDS }));
  const given = structuredClone(hub.get().layouts);
  const changed = structuredClone(given);
  section(changed[ID]!, 'own:a').tiles[0]!.tap = { do: 'rooms' };
  const expected = withEveryPopup();
  section(expected, 'own:a').tiles[0]!.tap = { do: 'rooms' };
  expect(fromHub(hub.put(1, { layouts: changed, sectionSeeds: {}, knows: BEFORE }).doc.layouts)).toEqual({ [ID]: expected });
  // a page of now takes every pop-up away; the page of before still has them from its first reading
  const without = { [ID]: asOlderPage(withEveryPopup()) };
  hub.put(2, structuredClone({ layouts: without, sectionSeeds: {}, knows: KNOWN_KINDS }));
  expect(hub.put(3, { layouts: given, sectionSeeds: {}, knows: BEFORE }).doc.layouts).toEqual(without);
});
