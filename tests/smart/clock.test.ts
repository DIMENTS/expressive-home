import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CapabilityValue, Device } from '../../src/homey/types';
import type { ShowRule, TileSpec } from '../../src/dashboard/types';
import { t } from '../../src/i18n';
import { createSmartClock, HOLD_MS, type Watch } from '../../src/smart/clock';
import type { ScreenKind } from '../../src/smart/screens';
import { createStore } from '../../src/state/store';
import { cap, device, snapshot } from '../helpers/build';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const air = () => device({ id: 'air', caps: [cap('measure_co2', { value: 1200, units: 'ppm' })] });
const smoke = (value: boolean) => device({ id: 'smoke', caps: [cap('alarm_smoke', { type: 'boolean', value })] });
const lamp = () => device({ id: 'lamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: false })] });

const sensor = (id: string, extra: Partial<TileSpec> = {}): TileSpec => ({ kind: 'sensor', id, deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false, ...extra } as TileSpec);
const smokeTile: TileSpec = { kind: 'generic', id: 't-smoke', deviceId: 'smoke', size: 'single', capabilityId: 'alarm_smoke' };
const lampTile = (show?: ShowRule[]): TileSpec => ({ kind: 'light', id: 't-lamp', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'onoff', ...(show ? { show } : {}) });
const highCo2: ShowRule[] = [{ value: ref('air', 'measure_co2'), above: 1000 }];

function setup(devices: Device[], watch: Watch) {
  const store = createStore((flush) => flush());
  store.load(snapshot(devices));
  const clock = createSmartClock({ store, t: () => t });
  clock.watch(watch);
  const heard = vi.fn();
  clock.subscribe(heard);
  const set = (deviceId: string, capabilityId: string, value: CapabilityValue) => store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
  return { store, clock, heard, set };
}

test('a tile appears at once and goes a minute after its condition stops holding', () => {
  const s = setup([air()], { tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-1')?.hidden).toBe(false);
  s.set('air', 'measure_co2', 900);
  expect(s.clock.tile('t-1')?.hidden).toBe(false);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect(s.clock.tile('t-1')?.hidden).toBe(false);
  vi.advanceTimersByTime(1);
  expect(s.clock.tile('t-1')?.hidden).toBe(true);
  expect(s.heard).toHaveBeenCalled();
  s.set('air', 'measure_co2', 1001);
  expect(s.clock.tile('t-1')?.hidden).toBe(false);
});

test('a value that swings around the limit does not make the tile come and go', () => {
  const s = setup([air()], { tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }], sections: [] });
  for (const value of [998, 1003, 997, 1002, 999]) {
    s.set('air', 'measure_co2', value);
    vi.advanceTimersByTime(HOLD_MS / 3);
    expect(s.clock.tile('t-1')?.hidden).toBe(false);
  }
});

test('what does not hold when it is first seen is hidden at once', () => {
  const s = setup([{ ...air(), capabilities: { measure_co2: cap('measure_co2', { value: 400 }) } }], { tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-1')?.hidden).toBe(true);
});

test('a tile on itself: busy shows it, and an unavailable one is shown', () => {
  const s = setup([lamp()], { tiles: [{ spec: lampTile([{ self: 'active' }]), sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-lamp')?.hidden).toBe(true);
  s.set('lamp', 'onoff', true);
  expect(s.clock.tile('t-lamp')?.hidden).toBe(false);
  s.store.apply({ type: 'device', device: { ...lamp(), available: false } });
  vi.advanceTimersByTime(HOLD_MS * 2);
  expect(s.clock.tile('t-lamp')?.hidden).toBe(false);
});

test('attention and alarm come at once and go a minute later; alarm goes before attention', () => {
  const limits = { measure_co2: { warn: { above: 1000 }, alarm: { above: 1400 } } };
  const s = setup([air()], { tiles: [{ spec: sensor('t-1', { limits }), sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-1')).toMatchObject({ level: 'warn', levels: { measure_co2: 'warn' } });
  s.set('air', 'measure_co2', 1500);
  expect(s.clock.tile('t-1')).toMatchObject({ level: 'alarm', levels: { measure_co2: 'alarm' } });
  s.set('air', 'measure_co2', 1100);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect(s.clock.tile('t-1')?.level).toBe('alarm');
  vi.advanceTimersByTime(1);
  expect(s.clock.tile('t-1')?.level).toBe('warn');
  s.set('air', 'measure_co2', 500);
  vi.advanceTimersByTime(HOLD_MS);
  expect(s.clock.tile('t-1')).toMatchObject({ level: null, levels: { measure_co2: null } });
});

test('attention in one value of a multi-value tile colours that value; an alarm the whole tile', () => {
  const multi: TileSpec = { kind: 'multi', id: 't-m', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2'], limits: { measure_co2: { warn: { above: 1000 }, alarm: { above: 1400 } } } };
  const s = setup([air()], { tiles: [{ spec: multi, sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-m')).toMatchObject({ level: null, levels: { measure_co2: 'warn' } });
  s.set('air', 'measure_co2', 1500);
  expect(s.clock.tile('t-m')).toMatchObject({ level: 'alarm', levels: { measure_co2: 'alarm' } });
});

test('an alarm never hides, nor its section', () => {
  const never: ShowRule[] = [{ value: ref('air', 'measure_co2'), above: 99_999 }];
  const s = setup([air(), smoke(true)], {
    tiles: [
      { spec: { ...smokeTile, show: never }, sectionId: 'own:a' },
      { spec: sensor('t-1', { show: never, limits: { measure_co2: { alarm: { above: 1000 } } } }), sectionId: 'own:b' },
    ],
    sections: [{ id: 'own:a', show: never, tileIds: ['t-smoke'] }, { id: 'own:b', show: never, tileIds: ['t-1'] }],
  });
  expect([s.clock.tile('t-smoke')?.hidden, s.clock.tile('t-1')?.hidden]).toEqual([false, false]);
  expect([s.clock.sectionHidden('own:a'), s.clock.sectionHidden('own:b')]).toEqual([false, false]);
  s.set('smoke', 'alarm_smoke', false);
  vi.advanceTimersByTime(HOLD_MS);
  expect([s.clock.tile('t-smoke')?.hidden, s.clock.sectionHidden('own:a')]).toEqual([true, true]);
});

test('a section goes with its conditions, or when all its tiles are hidden; an empty one stays', () => {
  const s = setup([air(), lamp()], {
    tiles: [
      { spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' },
      { spec: lampTile([{ self: 'active' }]), sectionId: 'own:a' },
      { spec: sensor('t-2'), sectionId: 'own:b' },
      { spec: sensor('t-3', { show: highCo2 }), sectionId: 'own:b' },
    ],
    sections: [
      { id: 'own:a', tileIds: ['t-1', 't-lamp'] }, { id: 'own:b', tileIds: ['t-2', 't-3'] },
      { id: 'own:c', show: highCo2, tileIds: [] }, { id: 'own:d', tileIds: [] },
    ],
  });
  expect(['own:a', 'own:b', 'own:c', 'own:d'].map((id) => s.clock.sectionHidden(id))).toEqual([false, false, false, false]);
  s.set('air', 'measure_co2', 500);
  vi.advanceTimersByTime(HOLD_MS);
  // the lamp is off and the value low: all of own:a is hidden; own:b has a tile that is always there
  expect(['own:a', 'own:b', 'own:c', 'own:d'].map((id) => s.clock.sectionHidden(id))).toEqual([true, false, true, false]);
});

test('one timer, at the first moment something has to change', () => {
  const s = setup([air()], {
    tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }, { spec: sensor('t-2', { show: [{ value: ref('air', 'measure_co2'), above: 1100 }] }), sectionId: 'own:a' }],
    sections: [],
  });
  s.set('air', 'measure_co2', 1050);
  vi.advanceTimersByTime(HOLD_MS / 2);
  s.set('air', 'measure_co2', 900);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(HOLD_MS / 2);
  expect([s.clock.tile('t-1')?.hidden, s.clock.tile('t-2')?.hidden]).toEqual([false, true]);
  vi.advanceTimersByTime(HOLD_MS / 2);
  expect([s.clock.tile('t-1')?.hidden, s.clock.tile('t-2')?.hidden]).toEqual([true, true]);
  expect(vi.getTimerCount()).toBe(0);
});

test('another watch listens to other devices only, and keeps what it knew of a tile', () => {
  const s = setup([air(), lamp()], { tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }], sections: [] });
  s.set('air', 'measure_co2', 900);
  s.clock.watch({ tiles: [{ spec: sensor('t-1', { show: highCo2 }), sectionId: 'own:a' }, { spec: lampTile([{ self: 'active' }]), sectionId: 'own:a' }], sections: [] });
  // still within its minute
  expect(s.clock.tile('t-1')?.hidden).toBe(false);
  s.clock.watch({ tiles: [], sections: [] });
  s.heard.mockClear();
  s.set('air', 'measure_co2', 2000);
  expect(s.heard).not.toHaveBeenCalled();
  expect(s.clock.tile('t-1')).toBeUndefined();
  s.clock.dispose();
});

test('what to watch of a house: tiles with conditions or limits, and sections with conditions with all their tiles', async () => {
  const { smartWatch } = await import('../../src/smart/watch');
  const { board, hubLayout, overview, ownSection, sensorTile } = await import('../helpers/layout');
  const show = [{ value: ref('air', 'measure_co2'), above: 1000 }];
  const layout = hubLayout([overview(null), board('d-1', [
    ownSection('own:a', [sensorTile('t-1', 'air', 'measure_co2', { show }), sensorTile('t-2', 'air', 'measure_co2')]),
    ownSection('own:b', [sensorTile('t-3', 'air', 'measure_co2', { limits: { measure_co2: { warn: { above: 1000 } } } }), sensorTile('t-4', 'air', 'measure_co2')]),
    ownSection('own:c', [sensorTile('t-5', 'air', 'measure_co2'), sensorTile('t-6', 'gone', 'measure_co2')], { show }),
    ownSection('own:d', [sensorTile('t-7', 'air', 'measure_co2')]),
  ]), board('d-2', [ownSection('own:e', [sensorTile('t-8', 'air', 'measure_co2', { show })])])]);
  const watch = smartWatch(layout, snapshot([air()]));
  expect(watch.tiles.map((tile) => [tile.spec.id, tile.sectionId])).toEqual([['t-1', 'own:a'], ['t-2', 'own:a'], ['t-3', 'own:b'], ['t-5', 'own:c'], ['t-8', 'own:e']]);
  expect(watch.sections).toEqual([{ id: 'own:a', tileIds: ['t-1', 't-2'] }, { id: 'own:c', show, tileIds: ['t-5'] }, { id: 'own:e', tileIds: ['t-8'] }]);
  expect(watch.tiles[0]!.spec).toMatchObject({ show });
  expect(smartWatch(layout, null)).toEqual({ tiles: [], sections: [] });
});

test('a limit that is changed counts at once: typing 1, 10, 100, 1000 leaves no alarm behind', () => {
  const s = setup([air()], { tiles: [{ spec: sensor('t-1'), sectionId: 'own:a' }], sections: [] });
  for (const above of [1, 10, 100, 1000, 10_000]) s.clock.watch({ tiles: [{ spec: sensor('t-1', { limits: { measure_co2: { alarm: { above } } } }), sectionId: 'own:a' }], sections: [] });
  expect(s.clock.tile('t-1')?.level).toBeNull();
  expect(s.clock.pastLimits()).toEqual([]);
});

test('a tile shown only by its alarm goes a minute after the alarm, not two', () => {
  const never: ShowRule[] = [{ value: ref('air', 'measure_co2'), above: 99_999 }];
  const limits = { measure_co2: { alarm: { above: 1000 } } };
  const s = setup([air()], { tiles: [{ spec: sensor('t-1', { show: never, limits }), sectionId: 'own:b' }], sections: [{ id: 'own:b', show: never, tileIds: ['t-1'] }] });
  expect([s.clock.tile('t-1')?.hidden, s.clock.sectionHidden('own:b')]).toEqual([false, false]);
  s.set('air', 'measure_co2', 500);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect([s.clock.tile('t-1')?.hidden, s.clock.sectionHidden('own:b')]).toEqual([false, false]);
  vi.advanceTimersByTime(1);
  expect([s.clock.tile('t-1')?.hidden, s.clock.sectionHidden('own:b')]).toEqual([true, true]);
});

// ----- only on some screens -----

/** The same on a device that can be told what kind of screen it is. */
function onScreen(kind: ScreenKind, devices: Device[], watch: Watch) {
  const store = createStore((flush) => flush());
  store.load(snapshot(devices));
  let now = kind;
  const clock = createSmartClock({ store, t: () => t, screen: () => now });
  clock.watch(watch);
  const heard = vi.fn();
  clock.subscribe(heard);
  const set = (deviceId: string, capabilityId: string, value: CapabilityValue) => store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
  /** The kind of screen changes; the clock is told, as the app does. */
  const become = (next: ScreenKind) => { now = next; clock.refresh(); };
  const tile = (id: string) => { const found = clock.tile(id); return [found?.hidden, found?.elsewhere]; };
  const section = (id: string) => { const only = clock.sectionOnly(id); return [clock.sectionHidden(id), clock.sectionElsewhere(id), only && [...only]]; };
  return { store, clock, heard, set, become, tile, section };
}
const HERE = [false, false];
const ELSEWHERE = [true, true];
const phone = { screens: ['phone' as const] };

test('a tile for phones is not on a laptop, and says that it is the screen; on a phone it is there', () => {
  const watch: Watch = { tiles: [{ spec: sensor('t-1', phone), sectionId: 'own:a' }, { spec: sensor('t-2', { screens: ['phone', 'laptop'] }), sectionId: 'own:a' }, { spec: sensor('t-3'), sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: ['t-1', 't-2', 't-3'] }] };
  const laptop = onScreen('laptop', [air()], watch);
  expect(['t-1', 't-2', 't-3'].map(laptop.tile)).toEqual([ELSEWHERE, HERE, HERE]);
  expect(laptop.section('own:a')).toEqual([false, false, null]);
  const small = onScreen('phone', [air()], watch);
  expect(['t-1', 't-2', 't-3'].map(small.tile)).toEqual([HERE, HERE, HERE]);
  // where nobody says what kind of screen it is, everything belongs
  const any = setup([air()], watch);
  any.clock.refresh();
  expect(any.clock.tile('t-1')).toMatchObject({ hidden: false, elsewhere: false });
});

test('a tile in alarm by its device is on every screen, until a minute after the alarm', () => {
  const s = onScreen('laptop', [smoke(false)], { tiles: [{ spec: { ...smokeTile, ...phone }, sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: ['t-smoke'] }] });
  expect(s.tile('t-smoke')).toEqual(ELSEWHERE);
  s.set('smoke', 'alarm_smoke', true);
  expect([s.tile('t-smoke'), s.section('own:a')]).toEqual([HERE, [false, false, null]]);
  vi.advanceTimersByTime(HOLD_MS * 3);
  expect(s.tile('t-smoke')).toEqual(HERE);
  s.set('smoke', 'alarm_smoke', false);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect(s.tile('t-smoke')).toEqual(HERE);
  s.heard.mockClear();
  vi.advanceTimersByTime(1);
  expect([s.tile('t-smoke'), s.section('own:a')[0], s.heard.mock.calls.length]).toEqual([ELSEWHERE, true, 1]);
  expect(vi.getTimerCount()).toBe(0);
});

test('a tile in alarm by a limit is on every screen, until the minute of its colour is over', () => {
  const limits = { measure_co2: { warn: { above: 1000 }, alarm: { above: 1400 } } };
  const s = onScreen('laptop', [air()], { tiles: [{ spec: sensor('t-1', { ...phone, limits }), sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: ['t-1'] }] });
  // attention alone is no alarm
  expect([s.clock.tile('t-1')?.level, s.tile('t-1')]).toEqual(['warn', ELSEWHERE]);
  s.set('air', 'measure_co2', 1500);
  expect(s.tile('t-1')).toEqual(HERE);
  s.set('air', 'measure_co2', 500);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect([s.clock.tile('t-1')?.level, s.tile('t-1')]).toEqual(['alarm', HERE]);
  vi.advanceTimersByTime(1);
  expect([s.clock.tile('t-1')?.level, s.tile('t-1')]).toEqual([null, ELSEWHERE]);
});

test('another kind of screen counts at once, without the minute, and is told only when it changes something', () => {
  const s = onScreen('phone', [air()], { tiles: [{ spec: sensor('t-1', phone), sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: ['t-1'] }] });
  expect(s.tile('t-1')).toEqual(HERE);
  s.become('laptop');
  expect([s.tile('t-1'), s.heard.mock.calls.length]).toEqual([ELSEWHERE, 1]);
  s.become('laptop');
  // from one screen it is not on to another
  s.become('tablet');
  expect([s.tile('t-1'), s.heard.mock.calls.length]).toEqual([ELSEWHERE, 1]);
  s.become('phone');
  expect([s.tile('t-1'), s.heard.mock.calls.length]).toEqual([HERE, 2]);
  expect(vi.getTimerCount()).toBe(0);
});

test('conditions and screens together: both have to be right, and only the screen is called the screen', () => {
  const both = (screens: ScreenKind[]) => ({ show: highCo2, screens });
  const s = onScreen('laptop', [air()], { tiles: [{ spec: sensor('t-1', both(['laptop'])), sectionId: 'own:a' }, { spec: sensor('t-2', both(['phone'])), sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: ['t-1', 't-2'] }] });
  expect([s.tile('t-1'), s.tile('t-2')]).toEqual([HERE, ELSEWHERE]);
  s.set('air', 'measure_co2', 500);
  vi.advanceTimersByTime(HOLD_MS);
  expect([s.tile('t-1'), s.tile('t-2')]).toEqual([[true, false], ELSEWHERE]);
  s.become('phone');
  expect([s.tile('t-1'), s.tile('t-2')]).toEqual([ELSEWHERE, [true, false]]);
});

test('a section that does not belong here is hidden; with a tile in alarm it is there with that tile alone', () => {
  const s = onScreen('laptop', [air(), smoke(false)], {
    tiles: [{ spec: smokeTile, sectionId: 'own:a' }, { spec: sensor('t-1'), sectionId: 'own:a' }],
    sections: [{ id: 'own:a', ...phone, tileIds: ['t-smoke', 't-1'] }],
  });
  expect(s.section('own:a')).toEqual([true, true, []]);
  // its tiles have no choice of their own: a pop-up can still show them
  expect([s.tile('t-smoke'), s.tile('t-1')]).toEqual([HERE, HERE]);
  s.set('smoke', 'alarm_smoke', true);
  expect(s.section('own:a')).toEqual([false, false, ['t-smoke']]);
  s.set('smoke', 'alarm_smoke', false);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect(s.section('own:a')).toEqual([false, false, ['t-smoke']]);
  vi.advanceTimersByTime(1);
  expect(s.section('own:a')).toEqual([true, true, []]);
  // where it does belong it has all its tiles, also in alarm
  s.become('phone');
  expect(s.section('own:a')).toEqual([false, false, null]);
  s.set('smoke', 'alarm_smoke', true);
  expect(s.section('own:a')).toEqual([false, false, null]);
});

test('a section with conditions and screens needs both, and an alarm goes before either', () => {
  const s = onScreen('laptop', [air(), smoke(false)], {
    tiles: [{ spec: smokeTile, sectionId: 'own:a' }],
    sections: [{ id: 'own:a', ...phone, show: highCo2, tileIds: ['t-smoke'] }],
  });
  expect(s.section('own:a')).toEqual([true, true, []]);
  s.set('air', 'measure_co2', 500);
  s.become('phone');
  vi.advanceTimersByTime(HOLD_MS);
  expect(s.section('own:a')).toEqual([true, false, null]);
  s.become('laptop');
  s.set('smoke', 'alarm_smoke', true);
  expect(s.section('own:a')).toEqual([false, false, ['t-smoke']]);
});

test('a section of which no tile belongs here is hidden by the screen too; not when a condition hides one of them', () => {
  const s = onScreen('laptop', [air(), smoke(false)], {
    tiles: [
      { spec: sensor('t-1', phone), sectionId: 'own:a' }, { spec: sensor('t-2', { screens: ['tablet'] }), sectionId: 'own:a' },
      { spec: sensor('t-3', phone), sectionId: 'own:b' }, { spec: sensor('t-4', { show: [{ value: ref('air', 'measure_co2'), above: 9999 }] }), sectionId: 'own:b' },
    ],
    sections: [{ id: 'own:a', tileIds: ['t-1', 't-2'] }, { id: 'own:b', tileIds: ['t-3', 't-4'] }, { id: 'own:c', ...phone, tileIds: [] }],
  });
  expect([s.section('own:a'), s.section('own:b'), s.section('own:c')]).toEqual([[true, true, null], [true, false, null], [true, true, []]]);
  s.become('tablet');
  expect([s.section('own:a'), s.section('own:b')]).toEqual([[false, false, null], [true, false, null]]);
});

test('a section nobody looks at belongs everywhere', () => {
  const s = onScreen('laptop', [air()], { tiles: [], sections: [] });
  expect(s.section('own:x')).toEqual([false, false, null]);
});

test('what to watch of a house: also tiles and sections with a choice of screens; without one it is what it was', async () => {
  const { smartWatch } = await import('../../src/smart/watch');
  const { board, hubLayout, overview, ownSection, sensorTile } = await import('../helpers/layout');
  const house = (screens: { screens?: ScreenKind[] }) => hubLayout([overview(null), board('d-1', [
    ownSection('own:a', [sensorTile('t-1', 'air', 'measure_co2', screens), sensorTile('t-2', 'air', 'measure_co2')]),
    ownSection('own:b', [sensorTile('t-3', 'air', 'measure_co2')], screens),
    ownSection('own:c', [sensorTile('t-4', 'air', 'measure_co2')]),
  ])]);
  const watch = smartWatch(house(phone), snapshot([air()]));
  expect(watch.tiles.map((tile) => [tile.spec.id, tile.sectionId])).toEqual([['t-1', 'own:a'], ['t-2', 'own:a'], ['t-3', 'own:b']]);
  expect(watch.sections).toEqual([{ id: 'own:a', tileIds: ['t-1', 't-2'] }, { id: 'own:b', ...phone, tileIds: ['t-3'] }]);
  expect(watch.tiles[0]!.spec).toMatchObject(phone);
  expect(smartWatch(house({}), snapshot([air()]))).toEqual({ tiles: [], sections: [] });
});
