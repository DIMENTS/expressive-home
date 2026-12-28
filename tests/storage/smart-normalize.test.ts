import { expect, test } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { LIMITS, type HubLayout, type SectionLayout, type TileLayout } from '../../src/layout/types';
import { normalizeHubLayout } from '../../src/storage/layout-normalize';
import { flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

const round = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });

const tank: TileSpec = { kind: 'tank', id: 't-tank', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity' };
const multi: TileSpec = { kind: 'multi', id: 't-multi', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] };
const lamp: TileSpec = { kind: 'light', id: 't-lamp', deviceId: 'l', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
const widget: TileSpec = { kind: 'widget', id: 't-clock', size: 'single', widget: 'clock', settings: {} };

const smart = (): HubLayout => hubLayout([overview([
  ownSection('own:s-a', [
    sensorTile('t-1', 'd1', 'measure_co2', {
      show: [{ self: 'alarm' }, { value: ref('raam', 'alarm_contact'), is: true }, { value: ref('d1', 'measure_co2'), above: 1000 }],
      tap: { do: 'flow', flowId: 'f1', flowKind: 'advanced' },
      limits: { measure_co2: { warn: { above: 1000 }, alarm: { above: 1400 } } },
    }),
    tileLayout(lamp, { show: [{ self: 'active' }, { value: ref('wm', 'operational_state'), oneOf: ['done', 'running'] }], tap: { do: 'board', boardId: 'd-buiten' } }),
    tileLayout(tank, { limits: { level: { warn: { below: 25 }, alarm: { below: 10, above: 95 } } }, tap: { do: 'nothing' } }),
    tileLayout(multi, { limits: { measure_humidity: { warn: { above: 70 } } }, tap: { do: 'rooms' } }),
    tileLayout({ ...lamp, id: 't-lamp-2' }, { tap: { do: 'room', zoneId: 'zone-1' }, show: [{ value: ref('d1', 'measure_temperature'), above: 18, below: 24 }] }),
    tileLayout({ ...lamp, id: 't-lamp-3' }, { tap: { do: 'open' } }),
    { ...flowTile('t-flow', 'f2'), show: [{ value: ref('p', 'onoff'), is: false }] },
    tileLayout(widget, { show: [{ value: ref('d1', 'measure_temperature'), below: 5 }] }),
  ], { show: [{ value: ref('p', 'onoff'), is: true }] }),
])]);

/** The first own section of a layout as it comes out of the checks. */
const sectionOf = (layout: unknown): SectionLayout => normalizeHubLayout(layout)!.dashboards[0]!.sections!.find((s) => s.kind !== 'hero')!;
const tileOf = (tile: TileLayout): TileLayout => sectionOf(hubLayout([overview([ownSection('own:s-a', [tile])])])).tiles[0]!;
const rawTile = (tile: TileLayout, extra: Record<string, unknown>): TileLayout => ({ ...tile, ...extra }) as TileLayout;

test('conditions, an own tap and limits come back as they were', () => {
  expect(normalizeHubLayout(round(smart()))).toEqual(smart());
});

test('a tile without them stays without them', () => {
  const tile = tileOf(sensorTile('t-1', 'd1'));
  expect(Object.keys(tile).sort()).toEqual(['icon', 'id', 'label', 'size', 'source', 'spec']);
});

test('a condition that is wrong falls away, the rest of the tile stays', () => {
  const good = { value: ref('d1', 'measure_co2'), above: 1000 };
  const tile = tileOf(rawTile(sensorTile('t-1', 'd1', 'measure_co2'), { show: [
    { value: ref('d1', 'measure_co2'), above: Infinity }, { value: ref('d1', 'measure_co2'), above: '5' }, { value: ref('d1', 'measure_co2') },
    { value: ref('d1', 'measure_co2'), above: 24, below: 18 }, { value: ref('d1', 'x'), oneOf: [] }, { value: ref('__proto__', 'x'), is: true },
    { value: ref('d1', ''), is: true }, { value: 'd1', is: true }, { self: 'sometimes' }, { is: true }, null, 'x', 7, good,
  ] }));
  expect(tile.show).toEqual([good]);
  expect(tile.spec).toEqual(sensorTile('t-1', 'd1', 'measure_co2').spec);
});

test('only what belongs to a condition is kept', () => {
  const tile = tileOf(rawTile(sensorTile('t-1', 'd1'), { show: [
    { value: { ...ref('d1', 'onoff'), extra: 1 }, is: true, above: 4, evil: '<b>' },
    { value: ref('d1', 'measure_temperature'), oneOf: ['a', 5, 'b', 'a', '__proto__'], below: 3 },
  ] }));
  expect(tile.show).toEqual([{ value: ref('d1', 'onoff'), is: true }, { value: ref('d1', 'measure_temperature'), oneOf: ['a', 'b'] }]);
});

test('at most five conditions, of at most twenty choices', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ value: ref('d1', `c${i}`), is: true }));
  const choices = Array.from({ length: 30 }, (_, i) => `s${i}`);
  expect(tileOf(rawTile(sensorTile('t-1', 'd1'), { show: many })).show).toHaveLength(LIMITS.rules);
  expect(tileOf(rawTile(sensorTile('t-1', 'd1'), { show: [{ value: ref('d1', 'x'), oneOf: choices }] })).show).toEqual([{ value: ref('d1', 'x'), oneOf: choices.slice(0, LIMITS.oneOf) }]);
});

test('no list, or nothing good in it, is always', () => {
  for (const show of [{}, 'x', [], [null], true]) expect(Object.hasOwn(tileOf(rawTile(sensorTile('t-1', 'd1'), { show })), 'show')).toBe(false);
});

test('a condition on the tile itself only on a tile of a device', () => {
  const self = [{ self: 'active' }, { self: 'alarm' }];
  expect(tileOf(rawTile(sensorTile('t-1', 'd1'), { show: self })).show).toEqual(self);
  expect(Object.hasOwn(tileOf(rawTile(flowTile('t-2', 'f'), { show: self })), 'show')).toBe(false);
  expect(Object.hasOwn(tileOf(rawTile(tileLayout(widget), { show: self })), 'show')).toBe(false);
});

test('an own tap only on a tile of a device, and only of a known shape', () => {
  const tapOf = (tap: unknown, tile: TileLayout = tileLayout(lamp)): unknown => tileOf(rawTile(tile, { tap })).tap;
  expect(tapOf({ do: 'flow', flowId: 'f1', flowKind: 'flow', extra: 1 })).toEqual({ do: 'flow', flowId: 'f1', flowKind: 'flow' });
  expect(tapOf({ do: 'board', boardId: 'overview' })).toEqual({ do: 'board', boardId: 'overview' });
  for (const tap of [
    { do: 'flow', flowId: 'f1', flowKind: 'other' }, { do: 'flow', flowId: '', flowKind: 'flow' }, { do: 'board', boardId: 'view:rooms' },
    { do: 'board', boardId: 'room:z' }, { do: 'board' }, { do: 'room', zoneId: '' }, { do: 'room' }, { do: 'explode' }, 'open', null, [],
  ]) expect([tap, tapOf(tap)]).toEqual([tap, undefined]);
  expect(tapOf({ do: 'open' }, flowTile('t-2', 'f'))).toBeUndefined();
  expect(tapOf({ do: 'open' }, tileLayout(widget))).toBeUndefined();
});

test('limits only for a value that is on the tile', () => {
  const limitsOf = (limits: unknown, tile: TileLayout): unknown => tileOf(rawTile(tile, { limits })).limits;
  const both = { warn: { above: 1000 }, alarm: { above: 1400, below: 300 } };
  expect(limitsOf({ measure_co2: both, measure_temperature: both }, sensorTile('t-1', 'd1', 'measure_co2'))).toEqual({ measure_co2: both });
  expect(limitsOf({ level: both, volume: both }, tileLayout(tank))).toEqual({ level: both });
  expect(limitsOf({ measure_co2: both, measure_humidity: both, measure_pm25: both }, tileLayout(multi))).toEqual({ measure_co2: both, measure_humidity: both });
  expect(limitsOf({ onoff: both }, tileLayout(lamp))).toBeUndefined();
  expect(limitsOf({ measure_co2: both }, flowTile('t-2', 'f'))).toBeUndefined();
});

test('a limit that is wrong falls away', () => {
  const limitsOf = (limits: unknown): unknown => tileOf(rawTile(sensorTile('t-1', 'd1', 'measure_co2'), { limits })).limits;
  expect(limitsOf({ measure_co2: { warn: { above: NaN, below: 3 }, alarm: { above: 'x' }, extra: { above: 1 } } })).toEqual({ measure_co2: { warn: { below: 3 } } });
  for (const limits of [{ measure_co2: {} }, { measure_co2: { warn: {} } }, { measure_co2: { warn: { above: Infinity } } }, { measure_co2: null }, [], 'x', { __proto__: { warn: { above: 1 } } }]) {
    expect([limits, limitsOf(limits)]).toEqual([limits, undefined]);
  }
});

test('a section can be shown when, but never on the tile itself and never the hero', () => {
  const show = [{ self: 'active' }, { value: ref('p', 'onoff'), is: true }];
  const layout = hubLayout([overview([
    { ...heroSection('hero:main'), show } as SectionLayout,
    { ...ownSection('own:s-a'), show } as SectionLayout,
    { ...ownSection('own:s-b'), show: [{ self: 'alarm' }] } as SectionLayout,
  ])]);
  const [hero, a, b] = normalizeHubLayout(round(layout))!.dashboards[0]!.sections!;
  expect(Object.hasOwn(hero!, 'show')).toBe(false);
  expect(a!.show).toEqual([{ value: ref('p', 'onoff'), is: true }]);
  expect(Object.hasOwn(b!, 'show')).toBe(false);
});
