import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, keepPhotos, KNOWN_KINDS, knowsPhotos, withoutPhotos } from '../../src/layout/keep-widgets';
import { photosIn } from '../../src/layout/photos';
import type { HubLayout, SectionLayout } from '../../src/layout/types';
import { board, deepFreeze, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { asOlderPage } from '../helpers/older-page';
import { album, backdrop, EVERY_PHOTO, roomPhoto, withEveryPhoto, withPlanPhotos } from '../helpers/photos';

const ID = '5f2a00000000000000000c81';
const BEFORE = KNOWN_KINDS.filter((kind) => kind !== 'photo');

const current = (): HubLayout => deepFreeze(withEveryPhoto());
/** What the hub keeps when a page that does not know photos saves the layout after `change`. */
const saved = (change: (layout: HubLayout) => void, was = current()): HubLayout => {
  const layout = asOlderPage(was);
  change(layout);
  return keepPhotos({ [ID]: deepFreeze(layout) }, { [ID]: was })[ID]!;
};
const section = (layout: HubLayout, id: string): SectionLayout => layout.dashboards.flatMap((d) => d.sections ?? []).find((s) => s.id === id)!;
const files = (layout: HubLayout): string[] => photosIn(layout).map(({ file }) => file);

test('a page says it knows photos, after what came before them', () => {
  expect(KNOWN_KINDS.slice(KNOWN_KINDS.indexOf('popups')).slice(0, 2)).toEqual(['popups', 'photo']);
  expect([knowsPhotos({ knows: [...KNOWN_KINDS] }), knowsPhotos({ knows: BEFORE }), knowsPhotos({}), knowsPhotos(null)]).toEqual([true, false, false, false]);
});

test('a page of before has no photo and no album, and keeps every one, also behind the overview that fills itself', () => {
  expect([files(asOlderPage(current())), asOlderPage(current())]).toEqual([[], withoutPhotos({ [ID]: current() })[ID]]);
  expect(saved(() => {})).toEqual(current());
  // a tile it moved to another section takes its photo along
  const moved = saved((layout) => { section(layout, 'own:b').tiles.push(section(layout, 'own:a').tiles.shift()!); });
  const expected = withEveryPhoto();
  section(expected, 'own:b').tiles.push(section(expected, 'own:a').tiles.shift()!);
  expect(moved).toEqual(expected);
  expect(files(moved).sort()).toEqual([...EVERY_PHOTO].sort());
});

test('another icon that such a page chose for a tile takes the photo in its place away; another name, size or value does not', () => {
  const kept = saved((layout) => {
    section(layout, 'own:a').tiles[0]!.icon = 'bolt';
    Object.assign(section(layout, 'own:b').tiles[0]!, { label: 'Eettafel', size: 'wide', spec: { ...section(layout, 'own:b').tiles[0]!.spec, capabilityId: 'measure_power' } });
  });
  expect(section(kept, 'own:a').tiles[0]).toEqual(sensorTile('t-1', 'd1', 'measure_temperature', { icon: 'bolt' }));
  expect(section(kept, 'own:b').tiles[0]).toMatchObject({ label: 'Eettafel', size: 'wide', photo: 'asset:eettafel' });
  // no icon of its own any more is another icon too
  expect(section(saved((layout) => { section(layout, 'own:a').tiles[0]!.icon = null; }), 'own:a').tiles[0]).not.toHaveProperty('photo');
  // and on a tile that shows something else there, no photo comes
  const tank = tileLayout({ kind: 'tank', id: 't-3', deviceId: 'd3', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null });
  expect(section(saved((layout) => { section(layout, 'own:b').tiles[0] = tank; }), 'own:b').tiles).toEqual([tank]);
});

test('a tile, section or dashboard that such a page took away does not come back, and its photo neither', () => {
  const kept = saved((layout) => {
    section(layout, 'own:b').tiles = [];
    layout.dashboards[1]!.sections = layout.dashboards[1]!.sections!.filter((s) => s.id !== 'own:a');
  });
  expect(kept.dashboards[1]).toEqual(board('d-1', [heroSection('hero:d-1'), ownSection('own:b')], { backdrop: backdrop('duinen', { veil: 0 }) }));
  const without = saved((layout) => { layout.dashboards.pop(); });
  expect(without).toEqual({ ...current(), dashboards: current().dashboards.slice(0, 1) });
  // a dashboard of its own that is put back to one that fills itself keeps what stands behind it
  const own = deepFreeze(hubLayout([{ ...overview([ownSection('own:a', [], { backdrop: backdrop('tuin') })]), backdrop: backdrop('meer') }]));
  expect(saved((layout) => { layout.dashboards[0]!.sections = null; }, own)).toEqual(hubLayout([{ ...overview(null), backdrop: backdrop('meer') }]));
});

test('a photo never comes behind a hero', () => {
  const kept = saved((layout) => { Object.assign(section(layout, 'own:a'), { kind: 'hero' }); });
  expect(section(kept, 'own:a')).not.toHaveProperty('backdrop');
});

test('a house the hub did not know, and one without photos, come in as they are', () => {
  const plain = deepFreeze(hubLayout([overview([ownSection('own:a', [sensorTile('t-1', 'd1')])]), board('d-2', [])]));
  expect(keepPhotos({ [ID]: plain }, {})).toEqual({ [ID]: plain });
  expect(JSON.stringify(keepPhotos({ [ID]: plain }, { [ID]: plain }))).toBe(JSON.stringify({ [ID]: plain }));
  expect(withoutPhotos({ [ID]: plain })[ID]).toBe(plain);
});

test('through the hub: a page of before that sends along what it was given keeps the photos, and brings none back that was taken away meanwhile', () => {
  const hub = createSharedLayouts({ load: () => undefined, save: () => {} });
  const put = (layout: HubLayout, knows: readonly string[]) => {
    const { doc } = hub.put(hub.get().revision, structuredClone({ layouts: { [ID]: layout }, sectionSeeds: {}, knows }));
    return { revision: doc.revision, layout: fromHub(doc.layouts)[ID]! };
  };
  put(withEveryPhoto(), KNOWN_KINDS);
  // whether it leaves them out or sends them along unread, nothing changes
  expect([put(asOlderPage(current()), BEFORE), put(current(), BEFORE)]).toEqual([{ revision: 1, layout: current() }, { revision: 1, layout: current() }]);
  const changed = withEveryPhoto();
  section(changed, 'own:a').tiles[0]!.icon = 'bolt';
  changed.dashboards[1]!.name = 'Tuin';
  const expected = structuredClone(changed);
  delete section(expected, 'own:a').tiles[0]!.photo;
  expect(put(changed, BEFORE)).toEqual({ revision: 2, layout: expected });
  // a page of now takes them away, one by one or all together
  const fewer = { ...asOlderPage(expected), roomPhotos: { 'z-1': roomPhoto('keuken') }, albums: [album('a-zomer', 'Zomer')] };
  expect(put(fewer, KNOWN_KINDS)).toEqual({ revision: 3, layout: fewer });
  expect(put(changed, BEFORE)).toEqual({ revision: 3, layout: fewer });
  expect(put(asOlderPage(fewer), KNOWN_KINDS)).toEqual({ revision: 4, layout: asOlderPage(fewer) });
});

test('a floor plan is left alone, with what lies under its floors', () => {
  const layout = deepFreeze(withPlanPhotos());
  const [bare] = withoutPhotos({ [ID]: layout })[ID]!.dashboards[1]!.sections!;
  expect(bare!.plan).toBe(layout.dashboards[1]!.sections![0]!.plan);
  expect(files(withoutPhotos({ [ID]: layout })[ID]!)).toEqual(['asset:camper', 'asset:camper-donker', 'asset:kelder']);
});
