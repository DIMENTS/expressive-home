import { expect, test } from 'vitest';
import { offAtNight } from '../../src/wall/screen';
import { defaultFrame, defaultWall, emptyWallHub, FRAME_EVERY, normalizeWall, wallHubOf, withWallHub, type WallSettings } from '../../src/wall/settings';

const hub = (n: number): string => String(n).padStart(24, 'a');
const full = (): WallSettings => ({
  on: true, after: 5, night: { on: false, from: '21:00', to: '06:45' }, lowBattery: false,
  hubs: { [hub(1)]: { inside: { deviceId: 'd1', capabilityId: 'measure_temperature' }, outside: null, tanks: { tank1: 'low', tank2: 'high' } } },
  screen: { rest: 50, night: 'dim', off: true, motion: true, offTried: { at: 1_796_000_000_000, ok: true } }, kiosk: true,
});
const SCREEN = { rest: 'none', night: 'none', off: false, motion: false, offTried: null };

test('a device is no wall tablet until it is made one', () => {
  expect(defaultWall()).toEqual({ on: false, after: 2, night: { on: true, from: '22:30', to: '07:30' }, lowBattery: true, hubs: {}, screen: SCREEN, kiosk: false });
  expect(normalizeWall(undefined)).toEqual(defaultWall());
  expect(normalizeWall('x')).toEqual(defaultWall());
  expect(normalizeWall([])).toEqual(defaultWall());
});

test('what was chosen is read back', () => {
  expect(normalizeWall(full())).toEqual(full());
  expect(normalizeWall(JSON.parse(JSON.stringify(full())))).toEqual(full());
});

test.each([
  ['on', { on: 'ja' }, { on: false }],
  ['after', { after: 3 }, { after: 2 }],
  ['after as text', { after: '5' }, { after: 2 }],
  ['the battery', { lowBattery: null }, { lowBattery: true }],
  ['night', { night: 7 }, { night: defaultWall().night }],
  ['the hubs', { hubs: [] }, { hubs: {} }],
  ['kiosk mode', { kiosk: 'ja' }, { kiosk: false }],
  ['kiosk mode as a number', { kiosk: 1 }, { kiosk: false }],
])('a wrong value is the default, the others stay: %s', (_name, wrong, expected) => {
  expect(normalizeWall({ ...full(), ...wrong })).toEqual({ ...full(), ...expected });
});

test.each(['24:00', '7:30', '12:60', '', 'ab:cd', '07:30:00', 5, null])('a time that is none is the default: %s', (wrong) => {
  expect(normalizeWall({ ...full(), night: { on: false, from: wrong, to: '06:45' } }).night).toEqual({ on: false, from: '22:30', to: '06:45' });
  expect(normalizeWall({ ...full(), night: { on: false, from: '21:00', to: wrong } }).night).toEqual({ on: false, from: '21:00', to: '07:30' });
});

test('what belongs to a hub is checked one by one', () => {
  const wrong = normalizeWall({ ...full(), hubs: {
    [hub(1)]: { inside: { deviceId: 'd1' }, outside: { deviceId: 'd2', capabilityId: 'x'.repeat(201) }, tanks: { a: 'low', b: 'empty', c: 4, ['d'.repeat(201)]: 'high' } },
    'no-hub': emptyWallHub(),
    [hub(2).toUpperCase()]: { inside: null, outside: { deviceId: 'd9', capabilityId: 'measure_temperature' } },
    [hub(3)]: 'x',
  } });
  expect(wrong.hubs).toEqual({
    [hub(1)]: { inside: null, outside: null, tanks: { a: 'low' } },
    [hub(2)]: { inside: null, outside: { deviceId: 'd9', capabilityId: 'measure_temperature' }, tanks: {} },
  });
});

test('a name that belongs to every object is no tank and no hub', () => {
  const wall = normalizeWall(JSON.parse(`{"on":true,"hubs":{"__proto__":{"tanks":{"a":"low"}},"${hub(1)}":{"tanks":{"__proto__":"low","constructor":"high"}}}}`));
  expect(Object.keys(wall.hubs)).toEqual([hub(1)]);
  expect(({} as Record<string, unknown>)['tanks']).toBeUndefined();
  expect(Object.keys(wall.hubs[hub(1)]!.tanks)).toEqual(['constructor']);
  expect(wallHubOf(wall, 'constructor')).toEqual(emptyWallHub());
});

test('there is an end to what is kept', () => {
  const tanks = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`t${i}`, 'low']));
  const hubs = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [hub(i + 1), { tanks: i === 6 ? tanks : {} }]));
  const wall = normalizeWall({ hubs });
  expect(Object.keys(wall.hubs)).toEqual([3, 4, 5, 6, 7].map(hub));
  expect(Object.keys(wall.hubs[hub(7)]!.tanks)).toHaveLength(100);
});

test('every hub has its own choices; the one that changed goes last and the oldest goes', () => {
  let wall = defaultWall();
  for (const n of [1, 2, 3, 4, 5]) wall = withWallHub(wall, hub(n), { ...emptyWallHub(), tanks: { [`t${n}`]: 'low' } });
  wall = withWallHub(wall, hub(1), { ...emptyWallHub(), tanks: { x: 'high' } });
  expect(Object.keys(wall.hubs)).toEqual([2, 3, 4, 5, 1].map(hub));
  wall = withWallHub(wall, hub(6), emptyWallHub());
  expect(Object.keys(wall.hubs)).toEqual([3, 4, 5, 1, 6].map(hub));
  expect(wallHubOf(wall, hub(1)).tanks).toEqual({ x: 'high' });
  expect(wallHubOf(wall, hub(1).toUpperCase()).tanks).toEqual({ x: 'high' });
  expect(wallHubOf(wall, hub(2))).toEqual(emptyWallHub());
  expect(wallHubOf(wall, null)).toEqual(emptyWallHub());
  expect(Object.keys(defaultWall().hubs)).toEqual([]);
});

test('the screen of a tablet with Fully Kiosk: not dimmed until chosen', () => {
  expect(defaultWall().screen).toEqual(SCREEN);
  expect(normalizeWall({ screen: { rest: 10, night: 'dim' } }).screen).toEqual({ ...SCREEN, rest: 10, night: 'dim' });
  // off is kept beside the night, not as a night of its own
  expect(normalizeWall({ screen: { rest: 33, night: 'off' } }).screen).toEqual(SCREEN);
  // kept from before there was a screen
  expect(normalizeWall({ on: true }).screen).toEqual(SCREEN);
});

test('the screen off at night counts only beside very dim, and only once a trial on this device worked', () => {
  const tried = { at: 1_796_000_000_000, ok: true };
  const off = normalizeWall({ screen: { rest: 25, night: 'dim', off: true, offTried: tried } }).screen;
  expect(off).toEqual({ rest: 25, night: 'dim', off: true, motion: false, offTried: tried });
  expect(offAtNight(off)).toBe(true);
  // without a trial, or with one that did not work, it is very dim
  expect(offAtNight({ ...off, offTried: null })).toBe(false);
  expect(offAtNight({ ...off, offTried: { ...tried, ok: false } })).toBe(false);
  expect(offAtNight({ ...off, off: false })).toBe(false);
  // off without very dim beside it is not off; the trial stays, whatever is chosen
  expect(normalizeWall({ screen: { night: 'none', off: true, offTried: tried } }).screen).toEqual({ ...SCREEN, offTried: tried });
  // a page that knows nothing of off reads very dim
  const { rest, night } = full().screen;
  expect(normalizeWall({ screen: { rest, night } }).screen.night).toBe('dim');
});

test.each([
  ['off', { off: 'ja' }, { off: false }],
  ['motion', { motion: 1 }, { motion: false }],
  ['the trial', { offTried: 'ok' }, { offTried: null }],
  ['the trial as a list', { offTried: [1, true] }, { offTried: null }],
  ['the time of the trial as text', { offTried: { at: '1796000000000', ok: true } }, { offTried: null }],
  ['the time of the trial before all time', { offTried: { at: -1, ok: true } }, { offTried: null }],
  ['the time of the trial in parts', { offTried: { at: 1.5, ok: true } }, { offTried: null }],
  ['the time of the trial without end', { offTried: { at: Number.POSITIVE_INFINITY, ok: true } }, { offTried: null }],
  ['whether the trial worked', { offTried: { at: 1_796_000_000_000, ok: 'ja' } }, { offTried: null }],
])('a wrong value of the screen is the default, the others stay: %s', (_name, wrong, expected) => {
  expect(normalizeWall({ ...full(), screen: { ...full().screen, ...wrong } }).screen).toEqual({ ...full().screen, ...expected });
});

test('what more comes along with a trial is left out', () => {
  expect(normalizeWall({ screen: { offTried: { at: 5, ok: false, by: 'x' } } }).screen.offTried).toEqual({ at: 5, ok: false });
});

test('kiosk mode is off until it is chosen, also for what was kept before there was one', () => {
  expect(defaultWall().kiosk).toBe(false);
  expect(normalizeWall({ kiosk: true }).kiosk).toBe(true);
  expect(normalizeWall({ on: true, after: 5 }).kiosk).toBe(false);
});

// ----- the photo frame -----

test('a photo frame is there only once it is chosen: without one, what is kept is to the letter what it was', () => {
  const kept = `{"on":true,"after":5,"night":{"on":true,"from":"22:30","to":"07:30"},"lowBattery":true,"hubs":{"${hub(1)}":{"inside":null,"outside":{"deviceId":"d2","capabilityId":"measure_temperature"},"tanks":{"a":"low"}}},"screen":{"rest":"none","night":"none","off":false,"motion":false,"offTried":null},"kiosk":false}`;
  expect(JSON.stringify(normalizeWall(JSON.parse(kept)))).toBe(kept);
  expect([defaultWall(), normalizeWall({ on: true })].map((wall) => 'frame' in wall)).toEqual([false, false]);
  expect([emptyWallHub(), wallHubOf(normalizeWall(full()), hub(1))].map((one) => 'album' in one)).toEqual([false, false]);
});

test('how the photos of an album follow each other, and which album, are read back', () => {
  expect(defaultFrame()).toEqual({ every: 5, order: 'shuffle', name: true });
  expect(FRAME_EVERY).toEqual([1, 5, 15, 60]);
  const wall: WallSettings = { ...full(), frame: { every: 60, order: 'order', name: false }, hubs: { [hub(1)]: { ...emptyWallHub(), album: 'a-zomer' }, [hub(2)]: emptyWallHub() } };
  expect(normalizeWall(JSON.parse(JSON.stringify(wall)))).toEqual(wall);
  expect([wallHubOf(wall, hub(1)).album, wallHubOf(wall, hub(2)).album]).toEqual(['a-zomer', undefined]);
  expect(wallHubOf(withWallHub(wall, hub(2), { ...emptyWallHub(), album: 'a-winter' }), hub(2)).album).toBe('a-winter');
});

test.each([
  ['every', { every: 3 }, { every: 5 }],
  ['every as text', { every: '15' }, { every: 5 }],
  ['the order', { order: 'random' }, { order: 'shuffle' }],
  ['the order of every object', { order: 'constructor' }, { order: 'shuffle' }],
  ['the name', { name: 'ja' }, { name: true }],
])('a wrong value of the photo frame is the default, the others stay: %s', (_name, wrong, expected) => {
  const frame = { every: 60, order: 'order', name: false } as const;
  expect(normalizeWall({ ...full(), frame: { ...frame, ...wrong, more: 1 } }).frame).toEqual({ ...frame, ...expected });
});

test.each([null, 'x', 7, true, [], ['order']])('a photo frame that is none falls away: %j', (wrong) => {
  expect(normalizeWall({ ...full(), frame: wrong })).toStrictEqual(full());
});

test.each([null, '', 5, {}, 'x'.repeat(201)])('an album that is none falls away: %j', (wrong) => {
  expect(normalizeWall({ hubs: { [hub(1)]: { album: wrong } } }).hubs).toStrictEqual({ [hub(1)]: emptyWallHub() });
});
