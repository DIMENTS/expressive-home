import { expect, test } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { fromHub, KNOWN_KINDS } from '../../src/layout/keep-widgets';
import type { HubLayout, SectionLayout } from '../../src/layout/types';
import type { PlanView } from '../../src/plan/types';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile, tileIds, tileLayout } from '../helpers/layout';
import { KNOWS_1_8_1 } from '../helpers/older-page';
import { aFloor, aSpot } from '../helpers/plans';

const ID = '5f2a00000000000000000c81';
const PANEL = 'own:panel:d-p';

const plan = (): PlanView => ({ floors: [aFloor('f-in', {
  ground: { file: 'asset:camper', fit: 'cover', opacity: 0.6, dark: 'other', darkFile: 'asset:camper-donker' },
  rooms: [{ id: 'r-1', name: 'Keuken', zone: 'z-2', shape: { x: 0, y: 0, w: 300, h: 400 }, tap: { do: 'popup', boardId: 'd-1' } }],
  doors: [{ id: 'o-1', kind: 'door', x1: 300, y1: 100, x2: 300, y2: 160, hinge: 'start', side: -1, contact: { deviceId: 'contact', capabilityId: 'alarm_contact' } }],
})] });
const lamp = (id: string) => tileLayout({ kind: 'light', id, deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { at: [aSpot({ look: 'dot', strip: { length: 220, turn: 90 } }), aSpot({ look: 'dot', x: 900 })] });
const warm = (id: string) => sensorTile(id, 'd1', 'measure_temperature', { at: [aSpot({ look: 'area', area: { x: 300, y: 200, w: 200, h: 200 }, label: { text: 'Buiten {value}' } })] });

/** A floor plan between other sections, and one that is a dashboard by itself. */
const current = (): HubLayout => deepFreeze(hubLayout([
  overview(null),
  board('d-1', [ownSection('own:plan', [lamp('t-1'), sensorTile('t-2', 'd2')], { plan: plan() }), ownSection('own:b', [sensorTile('t-3', 'd3')])]),
  board('d-p', [ownSection(PANEL, [warm('t-4'), lamp('t-5'), sensorTile('t-6', 'd6')], { name: null, plan: plan() })], { arrangement: { kind: 'panel', hideHeader: true } }),
]));

/** The same as an app or a page of 1.8.1 reads and writes it, letter by letter. */
const FROM_1_8_1 = '{"dashboards":[{"id":"overview","name":null,"icon":null,"sections":null},{"id":"d-1","name":null,"icon":null,"sections":[{"id":"own:plan","kind":"own","column":"left","name":"own:plan","icon":null,"tiles":[{"id":"t-1","spec":{"kind":"light","id":"t-1","deviceId":"lamp","size":"single","onoffCapabilityId":"onoff","dimCapabilityId":"dim"},"size":"single","label":null,"icon":null,"source":"device"},{"id":"t-2","spec":{"kind":"sensor","id":"t-2","deviceId":"d2","size":"single","capabilityId":"measure_temperature","showCapabilityTitle":false},"size":"single","label":null,"icon":null,"source":"device"}],"hero":null},{"id":"own:b","kind":"own","column":"left","name":"own:b","icon":null,"tiles":[{"id":"t-3","spec":{"kind":"sensor","id":"t-3","deviceId":"d3","size":"single","capabilityId":"measure_temperature","showCapabilityTitle":false},"size":"single","label":null,"icon":null,"source":"device"}],"hero":null}]},{"id":"d-p","name":null,"icon":null,"sections":[{"id":"own:panel:d-p","kind":"own","column":"left","name":null,"icon":null,"tiles":[{"id":"t-4","spec":{"kind":"sensor","id":"t-4","deviceId":"d1","size":"single","capabilityId":"measure_temperature","showCapabilityTitle":false},"size":"single","label":null,"icon":null,"source":"device"}],"hero":null}],"arrangement":{"kind":"panel","hideHeader":true}}],"known":[],"names":{}}';
const old = (change: (layout: HubLayout) => void = () => {}): HubLayout => {
  const layout = JSON.parse(FROM_1_8_1) as HubLayout;
  change(layout);
  return layout;
};

/** The settings of a hub, with the app of now and one of 1.8.1 that take turns on it. */
function hub(layout = current()) {
  const settings = new Map<string, string>();
  const read = (key: string): unknown => (settings.has(key) ? JSON.parse(settings.get(key)!) : undefined);
  const write = (key: string, value: unknown): void => { if (value === null) settings.delete(key); else settings.set(key, JSON.stringify(value)); };
  const start = () => createSharedLayouts({ load: () => read('layouts'), save: (doc) => write('layouts', doc), kept: { load: () => read('copy'), save: (doc) => write('copy', doc) } });
  /** What there is after a page saved this on the app of now. */
  const put = (next: HubLayout, knows: readonly string[] = KNOWS_1_8_1): HubLayout => {
    const shared = start();
    return fromHub(shared.put(shared.get().revision, structuredClone({ layouts: { [ID]: next }, sectionSeeds: {}, knows })).doc.layouts)[ID]!;
  };
  put(layout, KNOWN_KINDS);
  return {
    settings, put,
    /** The app of 1.8.1 saves this, without a look at the copy. */
    older: (next: HubLayout): void => write('layouts', { revision: (read('layouts') as { revision: number }).revision + 1, layouts: { [ID]: next }, sectionSeeds: {} }),
    now: (): { revision: number; layout: HubLayout } => { const { revision, layouts } = start().get(); return { revision, layout: fromHub(layouts)[ID]! }; },
  };
}
const panelIn = (layout: HubLayout): SectionLayout => layout.dashboards.find((d) => d.id === 'd-p')!.sections![0]!;

test('what a page of 1.8.1 saves has both floor plans again, with every tile and place', () => {
  expect(FROM_1_8_1).not.toMatch(/"plan"|"at"|asset:/);
  const house = hub();
  expect(house.put(old())).toEqual(current());
  expect(house.now()).toEqual({ revision: 1, layout: current() });
});

test('from the app of now to that of 1.8.1 and back everything is there again, once', () => {
  const house = hub();
  house.older(old());
  expect(house.now()).toEqual({ revision: 3, layout: current() });
  // and at the start after it nothing is new
  expect(house.now()).toEqual({ revision: 3, layout: current() });
});

test('what was done on the app of 1.8.1 stays done', () => {
  const house = hub();
  house.older(old((layout) => {
    const [first, other] = layout.dashboards[1]!.sections!;
    other!.tiles.push(first!.tiles.shift()!);
    panelIn(layout).tiles = [sensorTile('t-new', 'd9')];
  }));
  const { layout } = house.now();
  expect(layout.dashboards[1]!.sections).toEqual([
    ownSection('own:plan', [sensorTile('t-2', 'd2')], { plan: plan() }),
    ownSection('own:b', [sensorTile('t-3', 'd3'), { ...lamp('t-1'), at: undefined }]),
  ]);
  expect(panelIn(layout)).toEqual(ownSection(PANEL, [sensorTile('t-new', 'd9')], { name: null }));
  house.older(old((next) => { next.dashboards.splice(1); }));
  expect(house.now().layout.dashboards.map((d) => d.id)).toEqual(['overview']);
});

test('a floor plan alone is enough to keep a copy, and the copy goes with the last of them', () => {
  const plain = hubLayout([overview(null), board('d-1', [ownSection('own:plan', [])])]);
  const house = hub(plain);
  expect([...house.settings.keys()]).toEqual(['layouts']);
  house.put({ ...plain, dashboards: [plain.dashboards[0]!, board('d-1', [ownSection('own:plan', [], { plan: plan() })])] }, KNOWN_KINDS);
  expect([...house.settings.keys()].sort()).toEqual(['copy', 'layouts']);
  house.put(plain, KNOWN_KINDS);
  expect([...house.settings.keys()]).toEqual(['layouts']);
  house.older(plain);
  expect(house.now().layout).toEqual(plain);
});

test('a page that leaves a panel for columns keeps all of its tiles', () => {
  const house = hub();
  const loose = house.put(old((layout) => { delete layout.dashboards[2]!.arrangement; }));
  expect([loose.dashboards[2]!.arrangement, tileIds(loose, 'd-p', PANEL), panelIn(loose).plan]).toEqual([undefined, ['t-4', 't-5', 't-6'], plan()]);
});
