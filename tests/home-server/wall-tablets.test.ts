import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WALL_ACK_MS, WALL_LIMITS, createWallTablets, knownBoard, type WallReport } from '../../src/home-server/wall-tablets';
import { NO_ROOM } from '../../src/dashboard/types';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID } from '../../src/layout/types';
import { camperSnapshot } from '../helpers/fake-hub';
import { board, hubLayout, overview } from '../helpers/layout';

// The way from a flow on the hub to the page of one wall tablet: what the pages say of themselves, what is sent, what
// came, and how much.

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

const WALL: WallReport = { rest: true, visible: true, fully: false, cards: 1 };

function setup() {
  const streams: { id: string; deviceId: string }[] = [];
  const sent: [string, unknown][] = [];
  const paired = new Set(['hal', 'keuken', 'telefoon']);
  /** The devices that may not view cameras. */
  const blind = new Set<string>();
  const walls: string[] = [];
  let next = 0;
  const tablets = createWallTablets({
    streams: () => streams,
    send: (streamId, data) => { sent.push([streamId, data]); },
    paired: (id) => paired.has(id),
    mayViewCameras: (id) => paired.has(id) && !blind.has(id),
    seenAsWall: (id) => { walls.push(id); },
    now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    id: () => `m${(next += 1)}`,
  });
  const open = (id: string, deviceId: string, report?: WallReport) => {
    streams.push({ id, deviceId });
    if (report) tablets.report(id, report);
  };
  /** The page of a stream says the message came. */
  const answer = (deviceId: string, index = -1) => tablets.ack(deviceId, (sent.at(index)![1] as { id: string }).id);
  return { tablets, streams, sent, paired, blind, walls, open, answer };
}

test('a message goes to every stream of the device, and counts as done when one page says it came', async () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  s.open('b', 'hal', { ...WALL, visible: false });
  s.open('c', 'keuken', WALL);
  const done = s.tablets.send('hal', { do: 'wake' });
  expect(s.sent).toEqual([['a', { id: 'm1', do: 'wake' }], ['b', { id: 'm1', do: 'wake' }]]);
  // another device cannot answer for it
  expect(s.tablets.ack('keuken', 'm1')).toBe(false);
  expect(s.answer('hal')).toBe(true);
  await expect(done).resolves.toEqual({ ok: true });
  // once is enough
  expect(s.answer('hal')).toBe(false);
});

test('without an answer within five seconds it did not come; why is told by what the pages said', async () => {
  const s = setup();
  const silent = (deviceId: string) => {
    const done = s.tablets.send(deviceId, { do: 'wake' });
    vi.advanceTimersByTime(WALL_ACK_MS);
    return done;
  };
  // no stream at all, or a stream that went quiet: it did not come
  await expect(silent('hal')).resolves.toEqual({ ok: false, why: 'not-arrived' });
  s.open('a', 'hal', WALL);
  await expect(silent('hal')).resolves.toEqual({ ok: false, why: 'not-arrived' });
  // a page that never said it knows the cards: an older version
  s.open('k', 'keuken');
  await expect(silent('keuken')).resolves.toEqual({ ok: false, why: 'older' });
  // a page without a rest screen, such as a phone: no wall tablet
  s.open('t', 'telefoon', { ...WALL, rest: false });
  await expect(silent('telefoon')).resolves.toEqual({ ok: false, why: 'not-wall' });
  // a tablet whose page is out of sight did not take it
  s.tablets.report('a', { ...WALL, visible: false });
  await expect(silent('hal')).resolves.toEqual({ ok: false, why: 'not-arrived' });
  // one second sooner it would still have counted
  const late = s.tablets.send('hal', { do: 'wake' });
  vi.advanceTimersByTime(WALL_ACK_MS - 1);
  s.answer('hal');
  await expect(late).resolves.toEqual({ ok: true });
});

test('a device that is no longer paired is said so at once', async () => {
  const s = setup();
  await expect(s.tablets.send('weg', { do: 'wake' })).resolves.toEqual({ ok: false, why: 'unpaired' });
  expect(s.sent).toEqual([]);
});

test('a stream that goes takes what it said along', async () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  expect(s.tablets.walls()).toEqual(['hal']);
  s.streams.splice(0);
  s.tablets.drop('a');
  expect(s.tablets.walls()).toEqual([]);
  const done = s.tablets.send('hal', { do: 'wake' });
  vi.advanceTimersByTime(WALL_ACK_MS);
  await expect(done).resolves.toEqual({ ok: false, why: 'not-arrived' });
});

test('all wall tablets: those with a rest screen in sight now; it failed only when none took it', async () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  s.open('b', 'keuken', WALL);
  s.open('c', 'telefoon', { ...WALL, rest: false });
  s.open('d', 'keuken', { ...WALL, visible: false });
  expect(s.tablets.walls()).toEqual(['hal', 'keuken']);
  const done = s.tablets.send('all', { do: 'show', board: 'overview' });
  expect(s.sent.map(([stream]) => stream)).toEqual(['a', 'b', 'd']);
  s.tablets.ack('keuken', 'm1');
  vi.advanceTimersByTime(WALL_ACK_MS);
  await expect(done).resolves.toEqual({ ok: true });
  const none = s.tablets.send('all', { do: 'wake' });
  vi.advanceTimersByTime(WALL_ACK_MS);
  await expect(none).resolves.toEqual({ ok: false, why: 'none-arrived' });
  s.streams.splice(0);
  for (const id of ['a', 'b', 'c', 'd']) s.tablets.drop(id);
  await expect(s.tablets.send('all', { do: 'wake' })).resolves.toEqual({ ok: false, why: 'none-arrived' });
});

test('a device that was a wall tablet is remembered as one', () => {
  const s = setup();
  s.open('a', 'hal', { ...WALL, visible: false });
  s.open('b', 'telefoon', { ...WALL, rest: false });
  expect(s.walls).toEqual([]);
  s.tablets.report('a', WALL);
  expect(s.walls).toEqual(['hal']);
});

test('five shortly after each other and ten a minute for one tablet; a doorbell with three cards fits', async () => {
  expect(WALL_LIMITS).toEqual({ burst: 5, burstMs: 10_000, minute: 10 });
  const s = setup();
  s.open('a', 'hal', WALL);
  const sendAndAnswer = async () => {
    const before = s.sent.length;
    const done = s.tablets.send('hal', { do: 'wake' });
    if (s.sent.length > before) s.answer('hal');
    return done;
  };
  // the doorbell: wake, a dashboard, a message
  for (let i = 0; i < 3; i += 1) await expect(sendAndAnswer()).resolves.toEqual({ ok: true });
  await expect(sendAndAnswer()).resolves.toEqual({ ok: true });
  await expect(sendAndAnswer()).resolves.toEqual({ ok: true });
  await expect(s.tablets.send('hal', { do: 'wake' })).resolves.toEqual({ ok: false, why: 'too-many' });
  expect(s.sent).toHaveLength(5);
  vi.advanceTimersByTime(WALL_LIMITS.burstMs);
  for (let i = 0; i < 5; i += 1) await expect(sendAndAnswer()).resolves.toEqual({ ok: true });
  vi.advanceTimersByTime(WALL_LIMITS.burstMs);
  // ten in this minute already
  await expect(s.tablets.send('hal', { do: 'wake' })).resolves.toEqual({ ok: false, why: 'too-many' });
  vi.advanceTimersByTime(60_000);
  await expect(sendAndAnswer()).resolves.toEqual({ ok: true });
});

test('with all wall tablets, one over its limit is left out', async () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  s.open('b', 'keuken', WALL);
  for (let i = 0; i < WALL_LIMITS.burst; i += 1) {
    const done = s.tablets.send('hal', { do: 'wake' });
    s.answer('hal');
    await done;
  }
  s.sent.splice(0);
  const done = s.tablets.send('all', { do: 'wake' });
  expect(s.sent.map(([stream]) => stream)).toEqual(['b']);
  s.answer('keuken');
  await expect(done).resolves.toEqual({ ok: true });
});

test('what a page says of itself is taken strictly', () => {
  const s = setup();
  s.open('a', 'hal');
  for (const bad of [null, {}, { rest: 'yes', visible: true, fully: false, cards: 1 }, { rest: true, visible: true, fully: false, cards: -1 }]) {
    expect(s.tablets.report('a', bad)).toBe(false);
  }
  expect(s.tablets.walls()).toEqual([]);
  expect(s.tablets.report('a', WALL)).toBe(true);
  // a stream that is not there says nothing
  expect(s.tablets.report('x', WALL)).toBe(false);
});

test('a dashboard the house has; the rooms screen and a room with devices only when the page shows them too', () => {
  const house = camperSnapshot();
  const withEmpty = { ...house, zones: { ...house.zones, 'zone-empty': { ...Object.values(house.zones)[0]!, id: 'zone-empty', name: 'Zolder' } } };
  const room = Object.values(house.devices)[0]!.zoneId!;
  const layout = hubLayout([overview(null), board('kitchen', [])]);
  for (const [board, known] of [
    [OVERVIEW_ID, true], ['kitchen', true], ['nonsense', false], [ROOMS_ID, true], [roomBoardId(room), true],
    // a room without devices is no room on the page; neither is one that is not there
    [roomBoardId('zone-empty'), false], [roomBoardId('nowhere'), false], [roomBoardId(NO_ROOM), false],
  ] as const) expect([board, knownBoard(layout, withEmpty, board)]).toEqual([board, known]);
  // nobody arranged anything yet: the Overzicht alone
  expect(knownBoard(null, house, 'kitchen')).toBe(false);
  expect(knownBoard(null, house, OVERVIEW_ID)).toBe(true);
  // the rooms screen hidden, or a hub with one room only: no rooms
  expect(knownBoard(hubLayout([overview(null)], { rooms: false }), house, ROOMS_ID)).toBe(false);
  const oneRoom = { ...house, devices: Object.fromEntries(Object.entries(house.devices).map(([id, device]) => [id, { ...device, zoneId: room }])) };
  expect(knownBoard(layout, oneRoom, ROOMS_ID)).toBe(false);
  // before the hub answered nobody knows: the page looks for itself
  expect(knownBoard(layout, null, roomBoardId(room))).toBe(true);
});

// ----- a trial of switching the screen off -----

test('a page that tries switching its screen off is woken over that stream after ninety seconds, and can say it came', () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  s.open('b', 'hal', WALL);
  expect(s.tablets.tryWake('a', 90)).toBe(true);
  vi.advanceTimersByTime(89_999);
  expect(s.sent).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(s.sent).toEqual([['a', { id: 'm1', do: 'wake', try: true }]]);
  // its answer is taken, as of anything sent
  expect(s.answer('hal')).toBe(true);
  // it is no flow: the limits of the tablet stay for the flows
  for (let i = 0; i < WALL_LIMITS.burst; i += 1) expect(s.tablets.tryWake('a', 90)).toBe(true);
});

test('only for ninety seconds, only on a stream that is there, once per stream; a stream that goes takes its trial along', () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  for (const seconds of [89, 91, 0, -90, 90.5, Number.NaN, '90']) expect(s.tablets.tryWake('a', seconds)).toBe(false);
  expect(s.tablets.tryWake('x', 90)).toBe(false);
  expect(s.tablets.tryWake('a', 90)).toBe(true);
  vi.advanceTimersByTime(45_000);
  // asked again: from now
  expect(s.tablets.tryWake('a', 90)).toBe(true);
  vi.advanceTimersByTime(45_000);
  expect(s.sent).toEqual([]);
  vi.advanceTimersByTime(45_000);
  expect(s.sent).toHaveLength(1);
  s.tablets.tryWake('a', 90);
  s.tablets.drop('a');
  s.tablets.tryWake('a', 90);
  s.streams.splice(0);
  vi.advanceTimersByTime(90_000);
  expect(s.sent).toHaveLength(1);
  s.open('b', 'hal', WALL);
  s.tablets.tryWake('b', 90);
  s.tablets.stop();
  vi.advanceTimersByTime(90_000);
  expect([s.sent.length, vi.getTimerCount()]).toEqual([1, 0]);
});

const DOOR = { do: 'camera', deviceId: 'deurbel', for: 30 } as const;
const CAMERAS: WallReport = { ...WALL, cards: 2 };

test('a camera goes only to the streams of a page that knows cameras; a tablet with only older pages is said to be older', async () => {
  const s = setup();
  s.open('a', 'hal', CAMERAS);
  s.open('b', 'hal', WALL);
  const done = s.tablets.send('hal', DOOR);
  expect(s.sent).toEqual([['a', { id: 'm1', ...DOOR }]]);
  s.answer('hal');
  await expect(done).resolves.toEqual({ ok: true });
  s.open('k', 'keuken', WALL);
  await expect(s.tablets.send('keuken', DOOR)).resolves.toEqual({ ok: false, why: 'older' });
  expect(s.sent).toHaveLength(1);
  // what every page knows still goes to the older one
  void s.tablets.send('keuken', { do: 'wake' });
  expect(s.sent.at(-1)).toMatchObject(['k', { do: 'wake' }]);
});

test('a tablet that may not view cameras is never sent one, and that does not count for its limits', async () => {
  const s = setup();
  s.open('a', 'hal', CAMERAS);
  s.blind.add('hal');
  for (let i = 0; i < WALL_LIMITS.minute + 2; i += 1) await expect(s.tablets.send('hal', DOOR)).resolves.toEqual({ ok: false, why: 'no-camera-access' });
  expect(s.sent).toEqual([]);
  // a device that is no longer paired is said so first
  s.paired.delete('hal');
  await expect(s.tablets.send('hal', DOOR)).resolves.toEqual({ ok: false, why: 'unpaired' });
  // a message still goes
  s.paired.add('hal');
  void s.tablets.send('hal', { do: 'message', text: 'De deur', for: 30 });
  expect(s.sent).toHaveLength(1);
});

test('with all wall tablets, a camera goes to those that may view it; when none may, that is said', async () => {
  const s = setup();
  s.open('a', 'hal', CAMERAS);
  s.open('c', 'keuken', CAMERAS);
  s.blind.add('hal');
  const done = s.tablets.send('all', DOOR);
  expect(s.sent).toEqual([['c', { id: 'm1', ...DOOR }]]);
  s.answer('keuken');
  await expect(done).resolves.toEqual({ ok: true });
  s.blind.add('keuken');
  await expect(s.tablets.send('all', DOOR)).resolves.toEqual({ ok: false, why: 'no-camera-access' });
  expect(s.sent).toHaveLength(1);
  // no wall tablet at all: none took it, as before
  s.tablets.drop('a');
  s.tablets.drop('c');
  await expect(s.tablets.send('all', DOOR)).resolves.toEqual({ ok: false, why: 'none-arrived' });
});

test('with all wall tablets that only have older pages, a camera is said to be older, and counts for no limit', async () => {
  const s = setup();
  s.open('a', 'hal', WALL);
  s.open('c', 'keuken', CAMERAS);
  s.blind.add('keuken');
  for (let i = 0; i < WALL_LIMITS.minute + 2; i += 1) await expect(s.tablets.send('all', DOOR)).resolves.toEqual({ ok: false, why: 'older' });
  expect(s.sent).toEqual([]);
  // the older page still takes everything else, as many as its limits allow
  void s.tablets.send('hal', { do: 'wake' });
  expect(s.sent).toHaveLength(1);
});
