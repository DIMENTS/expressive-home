import { expect, test } from 'vitest';
import { freezeOverview } from '../../src/layout/freeze';
import { defaultHubLayout, LIMITS, type HubLayout, type SectionLayout, type TileLayout } from '../../src/layout/types';
import { housePlans, planBytes } from '../../src/plan/size';
import { PLAN_LIMITS } from '../../src/plan/types';
import { normalizeHubLayout, normalizeLayouts } from '../../src/storage/layout-normalize';
import { camper } from '../helpers/camper';
import { board, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { aPlan, aPlanSection, aSpot, biggestPlan } from '../helpers/plans';
import { BIG_NUMBER, withEveryTemplate } from '../helpers/templates';

const ID = '64a1b2c3d4e5f60718293a4b';
const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });

const good = (): HubLayout => hubLayout([
  overview([
    heroSection('hero:main', { main: ref('w', 'tank_level'), line: null, stats: [{ net: true }, ref('p', 'onoff')], name: 'Water' }),
    ownSection('own:s-a', [sensorTile('t-1', 'd1', 'measure_temperature', { label: 'Binnen', icon: 'cabin' }), flowTile('t-2', 'f1')], { name: 'Buiten', icon: 'park', column: 'right' }),
  ]),
  board('d-buiten', [ownSection('own:s-b', [sensorTile('t-3', 'd1', 'measure_humidity', { source: 'value' })])], { name: 'Buiten', icon: 'deck' }),
], { known: ['d1', 'flow:f1'], names: { d1: 'Sensor', 'flow:f1': 'Uit' } });

test('a layout that is right comes back as it was', () => {
  expect(normalizeHubLayout(round(good()))).toEqual(good());
  expect(normalizeHubLayout(round(defaultHubLayout()))).toEqual(defaultHubLayout());
  const { dashboard, snapshot } = camper();
  const frozen = freezeOverview(dashboard, snapshot);
  const layout = hubLayout([overview(frozen.sections)], { known: frozen.known, names: frozen.names });
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
});

test('every kind of tile comes back with its own fields', () => {
  const specs = [
    { kind: 'light', id: 't-1', deviceId: 'd', size: 'single', onoffCapabilityId: null, dimCapabilityId: 'dim.white' },
    { kind: 'switch', id: 't-2', deviceId: 'd', size: 'wide', onoffCapabilityId: 'onoff', detailCapabilityId: null },
    { kind: 'tank', id: 't-3', deviceId: 'd', size: 'single', levelCapabilityId: 'tank_level', volumeCapabilityId: null, capacityCapabilityId: null },
    { kind: 'button', id: 't-4', deviceId: 'd', size: 'single', capabilityId: 'button' },
    { kind: 'sensor', id: 't-5', deviceId: 'd', size: 'single', capabilityId: 'measure_power', showCapabilityTitle: true },
    { kind: 'multi', id: 't-6', deviceId: 'd', size: 'wide', capabilityIds: ['a', 'b', 'c'] },
    { kind: 'generic', id: 't-7', deviceId: 'd', size: 'single', capabilityId: null },
    { kind: 'flow', id: 't-8', flowId: 'f', flowKind: 'advanced', size: 'single' },
  ] as const;
  const layout = hubLayout([overview([ownSection('own:s-a', specs.map((spec) => tileLayout(spec.kind === 'multi' ? { ...spec, capabilityIds: [...spec.capabilityIds] } : spec)))])]);
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
});

test('what is no layout gives null', () => {
  for (const raw of [null, undefined, 5, 'x', [], {}, { dashboards: {} }]) expect([raw, normalizeHubLayout(raw)]).toEqual([raw, null]);
});

test('an unknown tile kind, a duplicate id and a second hero fall away, the rest stays', () => {
  const raw = round(good()) as { dashboards: { id: string; sections: { id: string; tiles: unknown[] }[] }[] };
  raw.dashboards[0]!.sections[1]!.tiles.push(
    { ...sensorTile('t-9', 'd1'), spec: { kind: 'widget', id: 't-9', deviceId: 'd1', size: 'single' } },
    sensorTile('t-1', 'd2'), sensorTile('t-10', ''), { id: 't-11' }, null, 'x',
    tileLayout({ kind: 'sensor', id: 't-12', deviceId: 'd1', size: 'single', capabilityId: 7 as unknown as string, showCapabilityTitle: true }),
    tileLayout({ kind: 'multi', id: 't-13', deviceId: 'd1', size: 'wide', capabilityIds: [] }),
    tileLayout({ kind: 'flow', id: 't-14', flowId: 'f', flowKind: 'other' as 'flow', size: 'single' }),
  );
  raw.dashboards[0]!.sections.push(heroSection('hero:two') as never, ownSection('own:s-a') as never, ownSection('geen id') as never, { id: 'own:s-q', kind: 'nonsense', column: 'left', tiles: [] } as never);
  raw.dashboards[1]!.sections[0]!.tiles.push(sensorTile('t-2', 'd1'));
  raw.dashboards.push(board('d-buiten', []) as never, board('not a good id!', []) as never);
  expect(normalizeHubLayout(raw)).toEqual(good());
});

test('a layout without an overview gets an automatic one first', () => {
  const layout = hubLayout([board('d-buiten', [])]);
  expect(normalizeHubLayout(round(layout))!.dashboards).toEqual([defaultHubLayout().dashboards[0], board('d-buiten', [])]);
});

test('only the overview can be automatic', () => {
  expect(normalizeHubLayout({ dashboards: [{ id: 'd-1', sections: null }, { id: 'overview', sections: 'x' }] })).toEqual(hubLayout([board('d-1', []), overview(null)]));
});

test('__proto__, a huge layout and a name of 10 000 characters are kept in check', () => {
  const raw = JSON.parse(JSON.stringify(good()).replace('"names":{', '"names":{"__proto__":"x","constructor":"x",').replace('"known":[', '"known":["__proto__",5,')) as {
    dashboards: { name: unknown; sections: { name: unknown; tiles: unknown[] }[] }[];
  };
  raw.dashboards[0]!.sections[1]!.name = 'x'.repeat(10_000);
  raw.dashboards[0]!.sections[1]!.tiles.push(
    sensorTile('t-20', '__proto__'), sensorTile('t-21', 'd1', 'constructor'),
    ...Array.from({ length: 5000 }, (_, i) => sensorTile(`t-m${i}`, 'd1', 'measure_temperature', { label: '<b>x</b>' })),
  );
  raw.dashboards.push(...Array.from({ length: 100 }, (_, i) => board(`d-${i}`, Array.from({ length: 100 }, (_x, n) => ownSection(`own:s-${i}-${n}`)))) as never[]);
  const layout = normalizeHubLayout(raw)!;
  expect(Object.getPrototypeOf(layout.names)).toBe(Object.prototype);
  expect(Object.keys(layout.names)).toEqual(['d1', 'flow:f1']);
  expect(layout.known).toEqual(['d1', 'flow:f1']);
  expect(JSON.stringify(layout)).not.toContain('__proto__');
  expect(layout.dashboards[0]!.sections![1]!.name).toBe('x'.repeat(LIMITS.nameLength));
  expect(layout.dashboards[0]!.sections!.flatMap((s) => s.tiles)).toHaveLength(LIMITS.tilesPerDashboard);
  expect(layout.dashboards).toHaveLength(LIMITS.dashboards);
  expect(layout.dashboards[5]!.sections).toHaveLength(LIMITS.sectionsPerDashboard);
  // a name is kept as the text it is; the screen shows it as text
  expect(layout.dashboards[0]!.sections![1]!.tiles.at(-1)!.label).toBe('<b>x</b>');
});

test('the overview stays when there are too many dashboards', () => {
  const layout = normalizeHubLayout({ dashboards: [...Array.from({ length: 40 }, (_, i) => board(`d-${i}`, [])), overview([])] })!;
  expect(layout.dashboards).toHaveLength(LIMITS.dashboards);
  expect(layout.dashboards.at(-1)!.id).toBe('overview');
});

test('a strange icon name is dropped, a well-formed unknown one is kept', () => {
  const raw = round(good()) as HubLayout;
  raw.dashboards[0]!.icon = '<svg onload=x>';
  raw.dashboards[1]!.icon = 'icon_of_later';
  raw.dashboards[0]!.sections![1]!.icon = 'Not An Icon';
  raw.dashboards[0]!.sections![1]!.tiles[0]!.icon = 'a'.repeat(41);
  const layout = normalizeHubLayout(raw)!;
  expect(layout.dashboards.map((d) => d.icon)).toEqual([null, 'icon_of_later']);
  expect(layout.dashboards[0]!.sections![1]!.icon).toBeNull();
  expect(layout.dashboards[0]!.sections![1]!.tiles[0]!.icon).toBeNull();
});

test('an own hero without a big number is automatic; a broken stat or line falls away', () => {
  const heroOf = (hero: unknown) => normalizeHubLayout({ dashboards: [{ id: 'overview', sections: [{ ...heroSection(), hero }] }] })!.dashboards[0]!.sections![0]!.hero;
  expect(heroOf({ main: { deviceId: 'w' }, line: null, stats: [] })).toBeNull();
  expect(heroOf({ main: ref('w', 'x'), line: { deviceId: 5 }, stats: [null, ref('a', 'b'), { net: true }, { net: false }, ...Array.from({ length: 9 }, () => ref('c', 'd'))], name: '  ' }))
    .toEqual({ main: ref('w', 'x'), line: null, stats: [ref('a', 'b'), { net: true }, ref('c', 'd'), ref('c', 'd')], name: null });
  expect(heroOf({ main: ref('w', 'x'), stats: 'x' })).toEqual({ main: ref('w', 'x'), line: null, stats: [], name: null });
});

test('a size, column or source that makes no sense becomes the usual one', () => {
  const tile = { ...sensorTile('t-1', 'd1'), size: 'huge', source: 'magic', label: 5 };
  const multi = { ...tileLayout({ kind: 'multi', id: 't-2', deviceId: 'd1', size: 'wide', capabilityIds: ['a', 'b', 'c', 'd', 'e'] }), size: 'single', source: 'value' };
  const layout = normalizeHubLayout({ dashboards: [{ id: 'overview', sections: [{ ...ownSection('own:s-a'), column: 'middle', tiles: [tile, multi] }] }] })!;
  expect(layout.dashboards[0]!.sections![0]!.column).toBe('left');
  expect(layout.dashboards[0]!.sections![0]!.tiles).toEqual([
    sensorTile('t-1', 'd1'),
    tileLayout({ kind: 'multi', id: 't-2', deviceId: 'd1', size: 'wide', capabilityIds: ['a', 'b', 'c'] }),
  ]);
});

test('layouts are kept per Homey id, for at most five hubs', () => {
  const keys = Array.from({ length: 7 }, (_, i) => `${i}${ID.slice(1)}`);
  const layouts = normalizeLayouts({ ...Object.fromEntries(keys.map((key) => [key, good()])), 'no-homey': good(), ['f'.repeat(24)]: 'x' });
  // the last ones: the hub in use is always written last
  expect(Object.keys(layouts)).toEqual(keys.slice(-5));
  expect(normalizeLayouts([good()])).toEqual({});
  expect(normalizeLayouts(null)).toEqual({});
});

test('a button is kept as a flow, as every version of the app knows it', () => {
  for (const name of ['film kijken', '"><b>', '😀'.repeat(60), 'constructor']) {
    const tile = { id: `flow:button:${name}`, spec: { kind: 'flow', id: `flow:button:${name}`, flowId: `button:${name}`, flowKind: 'flow', size: 'single' }, size: 'single', label: null, icon: null, source: 'device' };
    const layout = { ...good(), known: [`flow:button:${name}`], names: { [`flow:button:${name}`]: 'Film' } };
    layout.dashboards[0]!.sections![1]!.tiles = [tile as never];
    expect(normalizeHubLayout(round(layout))).toEqual(layout);
  }
});

test('"Verloop achter de waarde" of a sensor tile is kept as it was, and absent stays absent', () => {
  const on = { kind: 'sensor', id: 't-1', deviceId: 'd', size: 'wide', capabilityId: 'measure_temperature', showCapabilityTitle: false, trend: true } as const;
  const off = { ...on, id: 't-2', trend: false } as const;
  const before = { kind: 'sensor', id: 't-3', deviceId: 'd', size: 'wide', capabilityId: 'measure_temperature', showCapabilityTitle: false } as const;
  const layout = hubLayout([overview([ownSection('own:s-a', [tileLayout(on), tileLayout(off), tileLayout(before)])])]);
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
  const odd = round(layout) as { dashboards: { sections: { tiles: { spec: Record<string, unknown> }[] }[] }[] };
  odd.dashboards[0]!.sections[0]!.tiles[0]!.spec['trend'] = 'ja';
  const read = JSON.stringify(normalizeHubLayout(odd));
  expect(read).not.toContain('"trend":"ja"');
  expect(read.match(/"trend"/g)).toHaveLength(1);
});

test('the chart of a hero is kept when it is one there is; anything else falls away', () => {
  const layout = hubLayout([{ ...overview([]), chart: 'solar-use' }, { ...board('d-a', []), chart: 'battery' }]);
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
  const odd = round(layout) as { dashboards: Record<string, unknown>[] };
  odd.dashboards[0]!['chart'] = 'taart';
  expect(JSON.stringify(normalizeHubLayout(odd))).not.toContain('taart');
});

test('the width on a phone comes back as it was; one a kind cannot have follows the kind; nonsense falls away', () => {
  const lamp = { kind: 'light', id: 't-1', deviceId: 'd', size: 'wide', onoffCapabilityId: null, dimCapabilityId: 'dim' } as const;
  const kept = hubLayout([overview([ownSection('own:s-a', [
    tileLayout(lamp, { phoneSize: 'wide' }),
    sensorTile('t-2', 'd', 'measure_power', { phoneSize: 'single' }),
    sensorTile('t-3', 'd', 'measure_humidity'),
  ])])]);
  expect(normalizeHubLayout(round(kept))).toEqual(kept);
  const odd = round(hubLayout([overview([ownSection('own:s-a', [
    tileLayout({ kind: 'multi', id: 't-4', deviceId: 'd', size: 'wide', capabilityIds: ['a', 'b', 'c'] }, { phoneSize: 'single' }),
    flowTile('t-5', 'f'),
    sensorTile('t-6', 'd', 'measure_power'),
  ])])])) as { dashboards: { sections: { tiles: Record<string, unknown>[] }[] }[] };
  const tiles = odd.dashboards[0]!.sections[0]!.tiles;
  tiles[1]!['phoneSize'] = 'wide';
  tiles[2]!['phoneSize'] = 'huge';
  const read = normalizeHubLayout(odd)!.dashboards[0]!.sections![0]!.tiles;
  expect(read.map((tile) => tile.phoneSize)).toEqual(['wide', 'single', undefined]);
  expect(read[2]).not.toHaveProperty('phoneSize');
});

test('the widths on a phone beside the automatic overview come back; only there, only sane ones, and not too many', () => {
  const automatic = hubLayout([board('overview', null, { phoneSizes: { 'd1:light': 'wide', 'd2:switch': 'single' } })]);
  expect(normalizeHubLayout(round(automatic))).toEqual(automatic);
  const raw = JSON.parse('{"dashboards":[{"id":"overview","name":null,"icon":null,"sections":null,"phoneSizes":{"d1:light":"huge","__proto__":"wide","d2:switch":"wide"}}'
    + ',{"id":"d-own","name":null,"icon":null,"sections":[],"phoneSizes":{"d3:light":"wide"}}],"known":[],"names":{}}') as unknown;
  const read = normalizeHubLayout(raw)!;
  expect(read.dashboards[0]!.phoneSizes).toEqual({ 'd2:switch': 'wide' });
  expect(read.dashboards[1]).not.toHaveProperty('phoneSizes');
  const many = Object.fromEntries(Array.from({ length: LIMITS.tilesPerDashboard + 5 }, (_, i) => [`d${i}:light`, 'wide']));
  expect(Object.keys(normalizeHubLayout({ dashboards: [{ id: 'overview', name: null, icon: null, sections: null, phoneSizes: many }] })!.dashboards[0]!.phoneSizes!)).toHaveLength(LIMITS.tilesPerDashboard);
  // nothing to remember: no field at all, as before this version
  expect(normalizeHubLayout(round(hubLayout([board('overview', null, { phoneSizes: {} })])))!.dashboards[0]).not.toHaveProperty('phoneSizes');
});

test('a collapsed section, a dashboard outside the bar and rooms as a pop-up come back as they were', () => {
  const layout = hubLayout([
    overview([ownSection('own:s-a', [], { folded: true, heading: false })]),
    board('d-a', [ownSection('own:s-b')], { inBar: false }),
  ], { roomsOpen: 'popup' });
  expect(normalizeHubLayout(round(layout))).toEqual(layout);
});

test('anything else than those falls away', () => {
  const read = (folded: unknown, inBar: unknown, roomsOpen: unknown) =>
    normalizeHubLayout({ dashboards: [overview(null), { ...board('d-a', []), sections: [{ ...ownSection('own:s-b'), folded }], inBar }], known: [], names: {}, roomsOpen });
  for (const wrong of [1, 'true', false, null, {}]) expect([wrong, read(wrong, undefined, undefined)]).toEqual([wrong, hubLayout([overview(null), board('d-a', [ownSection('own:s-b')])])]);
  for (const wrong of [true, 0, 'false', null]) expect([wrong, read(undefined, wrong, undefined)]).toEqual([wrong, hubLayout([overview(null), board('d-a', [ownSection('own:s-b')])])]);
  for (const wrong of ['page', true, null, 1, {}]) {
    const layout = read(undefined, undefined, wrong)!;
    expect([wrong, Object.hasOwn(layout, 'roomsOpen')]).toEqual([wrong, false]);
  }
});

test('a hero is never collapsed, and the overview always stands in the bar', () => {
  const layout = hubLayout([
    board('overview', [{ ...heroSection('hero:main'), folded: true }, ownSection('own:s-a')], { inBar: false }),
    board('d-a', [{ ...heroSection('hero:d-a'), folded: true }]),
  ]);
  expect(normalizeHubLayout(round(layout))).toEqual(hubLayout([overview([heroSection('hero:main'), ownSection('own:s-a')]), board('d-a', [heroSection('hero:d-a')])]));
  expect(normalizeHubLayout(round(hubLayout([board('overview', null, { inBar: false })])))).toEqual(hubLayout([overview(null)]));
});

test('a layout without photos is read and written letter by letter as it was', () => {
  const text = JSON.stringify({
    dashboards: [
      { id: 'overview', name: null, icon: null, sections: null, phoneSizes: { 'device-1:light': 'wide' } },
      {
        id: 'd-1', name: 'Buiten', icon: 'deck', sections: [
          { id: 'hero:d-1', kind: 'hero', column: 'left', name: null, icon: null, tiles: [], hero: null },
          {
            id: 'own:a', kind: 'own', column: 'right', name: 'Licht', icon: 'park',
            tiles: [
              { id: 't-1', spec: { kind: 'light', id: 't-1', deviceId: 'd1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'wide', label: 'Lamp', icon: 'park', source: 'device', phoneSize: 'single', cols: 3, rows: 2, tap: { do: 'rooms' } },
              { id: 't-2', spec: { kind: 'camera', id: 't-2', deviceId: 'd2', size: 'single' }, size: 'single', label: null, icon: null, source: 'device' },
            ],
            hero: null, zone: 'z-1', span: 2, frame: false, heading: false, folded: true, counter: false,
          },
        ], arrangement: { kind: 'grid', columns: 3 }, inBar: false,
      },
    ],
    known: ['d1'], names: { d1: 'Lamp' }, grouping: 'zone', rooms: false, roomsOpen: 'popup', themeSlots: { glas: { out: { deviceId: 'd1' } } }, houseSlots: { out: { deviceId: 'd1' } },
  });
  expect(JSON.stringify(normalizeHubLayout(JSON.parse(text)))).toBe(text);
});

// ----- a template of a tile -----

/** What is kept of a template on a tile of a device, or on another tile. */
const templateOf = (template: unknown, tile = sensorTile('t-1', 'd1')) =>
  normalizeHubLayout(round(hubLayout([overview([ownSection('own:a', [{ ...tile, template } as TileLayout])])])))!.dashboards[0]!.sections![0]!.tiles[0]!;

test('the template of a tile comes back as it was: by its id, a widget in its place, the plain tile, and the devices for it', () => {
  expect(normalizeHubLayout(round(withEveryTemplate()))).toEqual(withEveryTemplate());
  const slots = { outside: { deviceId: 'out' }, power: { deviceId: 'meter', capabilityId: 'measure_power' } };
  for (const template of [{ use: BIG_NUMBER }, { use: 'tpl-start-round-dial' }, { use: 'widget:abc' }, { use: false }, { use: BIG_NUMBER, slots }, { use: 'widget:abc', slots }]) expect(templateOf(template)).toEqual({ ...sensorTile('t-1', 'd1'), template });
  // and stands after what was there already, whatever the order it came in
  expect(Object.keys(templateOf({ use: false }, { ...sensorTile('t-1', 'd1'), photo: 'asset:zee', screens: ['wall'], tap: { do: 'open' } }))).toEqual(['id', 'spec', 'size', 'label', 'icon', 'source', 'tap', 'screens', 'photo', 'template']);
});

test('a template that cannot be one falls away, and nothing else of the tile', () => {
  const wrong = [
    undefined, null, true, 'x', 5, [], {}, BIG_NUMBER, { use: null }, { use: true }, { use: '' }, { use: 'tpl-' }, { use: 'tpl-ABCDEF0123456789' }, { use: `${BIG_NUMBER}0` }, { use: '__proto__' },
    { use: 'widget:' }, { use: 'widget:A' }, { use: `widget:${'a'.repeat(41)}` }, { use: 'widget:a/b' }, { use: 'own:abc' }, { use: 'https://example.org' }, { slots: { outside: { deviceId: 'out' } } },
  ];
  for (const template of wrong) expect([template, templateOf(template)]).toEqual([template, sensorTile('t-1', 'd1')]);
});

test('of the devices for a template only what is wrong falls away: a bad name, one without a device, the ninth', () => {
  const at = { deviceId: 'out' };
  const kept = (slots: unknown) => templateOf({ use: BIG_NUMBER, slots }).template;
  expect(kept({ outside: at, Outside: at, value: at, measure_power: at, ['__proto__']: at, empty: {}, worse: { deviceId: 'out', capabilityId: 7 } })).toEqual({ use: BIG_NUMBER, slots: { outside: at } });
  const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`slot_${i}`, at]));
  expect(Object.keys((kept(nine) as { slots: object }).slots)).toEqual(Object.keys(nine).slice(0, 8));
  for (const none of [{}, null, 'x', [], { value: at }]) expect([none, kept(none)]).toEqual([none, { use: BIG_NUMBER }]);
  // the plain tile has no devices for a template
  expect(templateOf({ use: false, slots: { outside: at } }).template).toEqual({ use: false });
});

test('a camera and a widget have no template, every other tile can', () => {
  const template = { use: BIG_NUMBER };
  const drawThemselves = [tileLayout({ kind: 'camera', id: 't-1', deviceId: 'd1', size: 'wide' }), tileLayout({ kind: 'widget', id: 't-1', size: 'wide', widget: 'clock', settings: {} })];
  for (const tile of drawThemselves) expect(templateOf(template, tile)).toEqual(tile);
  const tank = tileLayout({ kind: 'tank', id: 't-1', deviceId: 'd1', size: 'single', levelCapabilityId: null, volumeCapabilityId: null, capacityCapabilityId: null });
  for (const tile of [tank, flowTile('t-1', 'f1'), tileLayout({ kind: 'guard', id: 't-1', deviceId: 'd1', size: 'single' })]) expect(templateOf(template, tile)).toEqual({ ...tile, template });
});

test('a layout without templates is read and written letter by letter as it was', () => {
  const text = JSON.stringify(normalizeHubLayout(round(good())));
  expect(text).toBe(JSON.stringify(good()));
  expect(text).not.toContain('template');
});

/** What is read of a panel dashboard with this arrangement and one tile. */
const readPanel = (arrangement: unknown) => normalizeHubLayout({ dashboards: [board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'd1')])], { arrangement: arrangement as never })] })!.dashboards[1]!;

test('a panel over the whole screen comes back with its corner, and without one for the usual corner', () => {
  for (const corner of ['bl', 'tr', 'tl'] as const) {
    const layout = hubLayout([overview(null), board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'd1')])], { arrangement: { kind: 'panel', hideHeader: true, full: true, corner } })]);
    expect(JSON.stringify(normalizeHubLayout(round(layout)))).toBe(JSON.stringify(layout));
  }
  expect(readPanel({ kind: 'panel', full: true, corner: 'br' }).arrangement).toEqual({ kind: 'panel', full: true });
  expect(readPanel({ kind: 'panel', full: true }).arrangement).toEqual({ kind: 'panel', full: true });
});

test('a corner only stands beside a whole screen, and what is no whole screen or corner takes nothing else along', () => {
  const plain = { kind: 'panel', hideHeader: true };
  for (const wrong of [{ corner: 'tl' }, { full: 1 }, { full: 'ja', corner: 'tl' }, { full: false, corner: 'tl' }, { full: null }]) expect([wrong, readPanel({ ...plain, ...wrong }).arrangement]).toEqual([wrong, plain]);
  for (const corner of ['midden', 'BR', 1, null, ['tl'], { tl: true }]) expect([corner, readPanel({ ...plain, full: true, corner }).arrangement]).toEqual([corner, { ...plain, full: true }]);
  expect(readPanel({ kind: 'panel', full: 'ja', corner: 'midden' }).sections![0]!.tiles).toEqual([sensorTile('t-1', 'd1')]);
  expect(readPanel({ kind: 'grid', columns: 3, full: true, corner: 'tl' }).arrangement).toEqual({ kind: 'grid', columns: 3 });
});

test('a panel without a whole screen is read and written letter by letter as it was', () => {
  for (const arrangement of [{ kind: 'panel' }, { kind: 'panel', hideHeader: true }] as const) {
    const layout = hubLayout([overview(null), board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'd1')])], { arrangement })]);
    expect(JSON.stringify(normalizeHubLayout(round(layout)))).toBe(JSON.stringify(layout));
  }
});

// ----- floor plans -----

const spotted = (layout: HubLayout): (string | null)[] => layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles).filter((tile) => tile.at).map((tile) => tile.id);

test('a section with a floor plan comes back letter by letter as it was, with the places of its tiles', () => {
  const layout = hubLayout([overview([heroSection('hero:main'), aPlanSection()]), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1')])])]);
  expect(JSON.stringify(normalizeHubLayout(round(layout)))).toBe(JSON.stringify(layout));
});

test('without a floor plan a layout is written as it always was, letter by letter', () => {
  // one section and one tile with everything they can have beside a plan, in the order in which it is kept
  const written = '{"dashboards":[{"id":"overview","name":null,"icon":null,"sections":[{"id":"own:a","kind":"own","column":"right","name":"Binnen","icon":"home","tiles":[{"id":"t-1","spec":{"kind":"sensor","id":"t-1","deviceId":"d1","size":"wide","capabilityId":"measure_temperature","showCapabilityTitle":false},"size":"wide","label":"Buiten","icon":"thermostat","source":"value","phoneSize":"single","cols":3,"rows":2,"tap":{"do":"board","boardId":"d-1"},"screens":["phone"],"photo":"asset:tuin"}],"hero":null,"zone":"z-1","screens":["wall"],"span":2,"frame":false,"heading":false,"folded":true,"title":{"text":"{on} aan"},"counter":false,"backdrop":{"file":"asset:tuin","veil":40,"focus":[50,50],"phone":true}}]},{"id":"d-1","name":"Paneel","icon":null,"sections":[{"id":"own:panel:d-1","kind":"own","column":"left","name":null,"icon":null,"tiles":[{"id":"t-2","spec":{"kind":"flow","id":"t-2","flowId":"f1","flowKind":"flow","size":"single"},"size":"single","label":null,"icon":null,"source":"device"}],"hero":null}],"arrangement":{"kind":"panel","full":true,"corner":"tl"}}],"known":["d1"],"names":{}}';
  expect(JSON.stringify(normalizeHubLayout(JSON.parse(written)))).toBe(written);
});

test('only an own section has a floor plan, and without one no tile has a place on it', () => {
  const plan = aPlan();
  const placed = (id: string) => sensorTile(id, 'd1', 'measure_temperature', { at: [aSpot()] });
  const raw = { dashboards: [
    { ...overview(null), sections: [
      { ...heroSection('hero:main'), plan }, { ...ownSection('type:lights', [placed('t-1')]), kind: 'lights', plan },
      ownSection('own:a', [placed('t-2')]), { ...ownSection('own:b', [placed('t-3')]), plan: { floors: [] } }, { ...ownSection('own:c', [placed('t-4')]), plan: 'x' },
      { ...ownSection('own:d', [placed('t-5')]), plan },
    ] },
  ] };
  const layout = normalizeHubLayout(round(raw))!;
  expect(layout.dashboards[0]!.sections!.map((s) => [s.id, s.plan !== undefined])).toEqual([['hero:main', false], ['type:lights', false], ['own:a', false], ['own:b', false], ['own:c', false], ['own:d', true]]);
  expect(spotted(layout)).toEqual(['t-5']);
  // and what stands on none is written as any other section
  expect(layout.dashboards[0]!.sections![2]).toEqual(ownSection('own:a', [sensorTile('t-2', 'd1')]));
});

test('a panel keeps a floor plan whole, with all of its tiles, and any other section to one', () => {
  const panel = (...sections: SectionLayout[]) => normalizeHubLayout(round(hubLayout([overview(null), board('d-p', sections, { arrangement: { kind: 'panel' } })])))!.dashboards[1]!.sections;
  expect(panel(aPlanSection())).toEqual([aPlanSection()]);
  const empty = aPlanSection('own:plan', { tiles: [] });
  expect(panel(ownSection('own:a', []), empty, ownSection('own:b', [sensorTile('t-1', 'd1')]))).toEqual([empty]);
  expect(panel(ownSection('own:b', [sensorTile('t-1', 'd1'), sensorTile('t-2', 'd1')]))).toEqual([ownSection('own:b', [sensorTile('t-1', 'd1')])]);
});

test('a panel whose floor plan cannot be read keeps every tile, as a dashboard like any other', () => {
  const read = (section: object) => normalizeHubLayout(round({ dashboards: [overview(null), { ...board('d-p', [], { arrangement: { kind: 'panel', hideHeader: true } }), sections: [section] }] }))!.dashboards[1]!;
  const { plan: _plan, ...section } = aPlanSection();
  const loose = read({ ...section, plan: { floors: [] } });
  expect(loose).toEqual(board('d-p', [{ ...section, tiles: section.tiles.map(({ at: _at, ...tile }) => tile) }]));
  expect(read(loose.sections![0]!)).toEqual(board('d-p', [{ ...loose.sections![0]!, tiles: loose.sections![0]!.tiles.slice(0, 1) }], { arrangement: { kind: 'panel', hideHeader: true } }));
  // with the one tile that a panel has it stays a panel
  const one = { ...section, tiles: section.tiles.slice(4, 5) };
  expect(read({ ...one, plan: { floors: [] } })).toEqual(board('d-p', [one], { arrangement: { kind: 'panel', hideHeader: true } }));
});

test('a house has at most eight floor plans, and at most 512 kB of them; the next one is a section with its tiles', () => {
  const plans = Array.from({ length: 9 }, (_, i) => {
    const section = aPlanSection(`own:plan-${i}`);
    return { ...section, tiles: section.tiles.map((tile) => ({ ...tile, id: `${tile.id}-${i}`, spec: { ...tile.spec, id: `${tile.id}-${i}` } })) };
  });
  const layout = hubLayout([overview(plans.slice(0, 5)), board('d-1', plans.slice(5))]);
  const read = normalizeHubLayout(round(layout))!;
  expect(housePlans(read)).toEqual({ plans: 8, bytes: expect.any(Number) });
  expect(read.dashboards[1]!.sections![3]).toEqual({ ...ownSection('own:plan-8', plans[8]!.tiles.map(({ at: _at, ...tile }) => tile)) });
  expect(PLAN_LIMITS.plans * PLAN_LIMITS.bytes).toBeLessThanOrEqual(PLAN_LIMITS.houseBytes);
});

test('no more than 150 tiles have a place on a floor plan, and no tile is lost over it', () => {
  const tiles = Array.from({ length: 151 }, (_, i) => sensorTile(`t-${i}`, 'd1', 'measure_temperature', { at: [aSpot()] }));
  const layout = normalizeHubLayout(round(hubLayout([overview([aPlanSection('own:plan', { tiles })])])))!;
  expect([layout.dashboards[0]!.sections![0]!.tiles.length, spotted(layout).length, spotted(layout).at(-1)]).toEqual([151, 150, 't-149']);
});

test('a floor plan that is too large, and one of another size, are the same the second time they are read', () => {
  const tiles = Array.from({ length: PLAN_LIMITS.tiles }, (_, i) => sensorTile(`t-${i}`, 'd1', 'measure_temperature', { at: Array.from({ length: 4 }, (_spot, n) => aSpot({ floor: `f-${n}`, x: i, y: n })) }));
  const other = { ...aPlan(), floors: aPlan().floors.map((floor) => ({ ...floor, w: floor.w * 0.7, h: floor.h * 0.7 })) };
  const raw = { [ID]: hubLayout([overview([aPlanSection('own:big', { tiles, plan: biggestPlan() }), aPlanSection('own:other', { plan: other })])]) };
  const once = normalizeLayouts(round(raw));
  const [big, small] = once[ID]!.dashboards[0]!.sections!;
  expect([big!.plan!.floors.length, big!.tiles.every((tile) => tile.at?.length === 4), small!.plan!.floors.map((floor) => Math.max(floor.w, floor.h))]).toEqual([6, true, [1000, 1000]]);
  expect(planBytes(big!.plan!, big!.tiles.map((tile) => tile.at!))).toBeLessThanOrEqual(PLAN_LIMITS.bytes);
  expect(JSON.stringify(normalizeLayouts(round(once)))).toBe(JSON.stringify(once));
});
