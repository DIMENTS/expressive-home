import { createHash, randomBytes } from 'node:crypto';
import { afterEach, expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createDoorLink, POLL_MS } from '../../src/served/door-link';
import { createServedStore, KEY_SAVE_EVERY_MS } from '../../src/served/store';
import { applyEdit, type LayoutEdit } from '../../src/layout/edit';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { LIMITS, type HubLayout } from '../../src/layout/types';
import { STORAGE_KEY } from '../../src/storage/local-store';
import { createDefaultConfig, type AppConfig } from '../../src/storage/config';
import { SHARED_FORMAT } from '../../src/sync/protocol';
import { board, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { album, backdrop, roomPhoto } from '../helpers/photos';
import { withEveryPopup } from '../helpers/popups';

// A page with a key that is paired with the app on its hub: the key and the settings of this device stay in this browser,
// the dashboards are the hub's, and a copy of them stays here for when the hub cannot be reached.

const HOMEY = '5f2a00000000000000000c81';
const timers: { at: number; fn: () => void; id: number }[] = [];
let now = 0;
let ids = 0;
afterEach(() => { timers.length = 0; now = 0; });
async function tick(ms: number): Promise<void> {
  now += ms;
  for (let guard = 0; guard < 1000; guard += 1) {
    const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
    if (!due) break;
    timers.splice(timers.indexOf(due), 1);
    due.fn();
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  }
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function memory(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); }, clear: () => map.clear(), key: () => null, length: 0 } as Storage & { map: Map<string, string> };
}

function hub() {
  const pairing = createPairing({ load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'), code: () => '123456', awayCode: () => String(10_000_000 + Math.floor(Math.random() * 89_999_999)), fingerprint: (t) => createHash('sha256').update(t).digest('hex') });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const door = createDoor({ pairing, documents: createDocuments({ layouts, looks, widgets }), now: () => now, boot: 'b1' });
  let reachable = true;
  return { pairing, layouts, door, reach: (on: boolean) => { reachable = on; }, reachable: () => reachable };
}

async function phone(house: ReturnType<typeof hub>, role: 'use' | 'edit', storage = memory(), stored?: Partial<AppConfig>) {
  const config: AppConfig = { ...createDefaultConfig(), connection: { homeyId: HOMEY, localAddress: null, apiKey: 'de-sleutel' }, ...stored };
  if (!storage.map.has(STORAGE_KEY)) storage.setItem(STORAGE_KEY, JSON.stringify(config));
  let token: string | null = storage.getItem('test.token');
  if (token === null) {
    const { code } = house.pairing.openAwayCode(role);
    token = ((await house.door.handle({ call: 'pair', code, name: 'Telefoon' })) as { token: string }).token;
    storage.setItem('test.token', token);
  }
  const link = createDoorLink({
    fetch: async (_url, init) => {
      if (!house.reachable()) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(await house.door.handle(JSON.parse(init!.body as string))), { status: 200 });
    },
    base: () => 'https://hub.example', token: () => storage.getItem('test.token'),
    keepToken: (next) => { if (next === null) storage.removeItem('test.token'); else storage.setItem('test.token', next); },
    setTimeout: (fn, ms) => { timers.push({ at: now + ms, fn, id: (ids += 1) }); return ids; },
    clearTimeout: (handle) => { const at = timers.findIndex((t) => t.id === handle); if (at >= 0) timers.splice(at, 1); },
    now: () => now,
  });
  let unpaired = 0;
  let conflicts = 0;
  const gone: string[] = [];
  const refused: string[] = [];
  const served = createServedStore(storage, link, { key: { paired: () => storage.getItem('test.token') !== null, forgetPairing: () => storage.removeItem('test.token') } });
  served.onUnpaired((by) => { unpaired += 1; gone.push(by); });
  served.onConflict(() => { conflicts += 1; });
  served.onRefused((why) => { refused.push(why); });
  const release = link.hold();
  return { served, link, storage, release, unpaired: () => unpaired, gone, refused, conflicts: () => conflicts, kept: () => JSON.parse(storage.getItem(STORAGE_KEY)!) as AppConfig };
}

const layoutWith = (name: string) => ({ [HOMEY]: hubLayout([overview(null)], { names: { a: name } }) });
/** Arranged: a dashboard of its own, by name. */
const arrangedAs = (name: string) => ({ [HOMEY]: hubLayout([overview(null), board(`d-${name.replace(/\W/g, '')}`, [ownSection(`own:${name.replace(/\W/g, '')}`, [sensorTile(`t-${name.replace(/\W/g, '')}`, 'device-1')])], { name })]) });

test('the key and the settings of this device stay here; the dashboards are the hub\'s, and a copy stays here', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: layoutWith('van de Homey'), sectionSeeds: {} });
  const p = await phone(house, 'use', undefined, { layouts: layoutWith('van de telefoon'), language: 'en' });
  const config = await p.served.store.load();
  expect(config.connection).toEqual({ homeyId: HOMEY, localAddress: null, apiKey: 'de-sleutel' });
  expect(config.language).toBe('en');
  expect(config.layouts[HOMEY]!.names).toEqual({ a: 'van de Homey' });
  await tick(0);
  expect(p.kept().layouts[HOMEY]!.names).toEqual({ a: 'van de Homey' });
  expect(p.kept().connection.apiKey).toBe('de-sleutel');
  expect(p.served.mayArrange()).toBe(false);
});

test('a change on the hub comes in at the next look', async () => {
  const house = hub();
  const p = await phone(house, 'use');
  await p.served.store.load();
  let changes = 0;
  p.served.onChanged(() => { changes += 1; });
  await tick(0);
  house.layouts.put(house.layouts.get().revision, { layouts: layoutWith('nieuw'), sectionSeeds: {} });
  await tick(POLL_MS);
  expect(changes).toBeGreaterThan(0);
  expect((await p.served.store.load()).layouts[HOMEY]!.names).toEqual({ a: 'nieuw' });
});

test('a device that may arrange saves on the hub, not more often than every two seconds, with the shape of the documents', async () => {
  const house = hub();
  const p = await phone(house, 'edit');
  const config = await p.served.store.load();
  await tick(0);
  expect(p.served.mayArrange()).toBe(true);
  await p.served.store.save({ ...config, layouts: layoutWith('een'), sectionSeeds: {} });
  await tick(0);
  await p.served.store.save({ ...config, layouts: layoutWith('twee'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS / 2);
  expect(house.layouts.get().layouts[HOMEY]?.names).toEqual({ a: 'een' });
  await tick(KEY_SAVE_EVERY_MS);
  expect(house.layouts.get().layouts[HOMEY]?.names).toEqual({ a: 'twee' });
  expect(SHARED_FORMAT).toBe(6);
});

test('a device that may only use saves nothing on the hub', async () => {
  const house = hub();
  const p = await phone(house, 'use');
  const config = await p.served.store.load();
  await tick(0);
  await p.served.store.save({ ...config, layouts: layoutWith('stiekem'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS * 2);
  expect(house.layouts.get().revision).toBe(0);
});

test('without the hub the copy here is shown, and nothing can be arranged until the hub is there', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: layoutWith('van de Homey'), sectionSeeds: {} });
  const storage = memory();
  const first = await phone(house, 'edit', storage);
  await first.served.store.load();
  await tick(0);
  first.release();
  house.reach(false);
  const again = await phone(house, 'edit', storage);
  const config = await again.served.store.load();
  expect(config.layouts[HOMEY]!.names).toEqual({ a: 'van de Homey' });
  expect(again.served.mayArrange()).toBe(false);
  house.reach(true);
  await tick(POLL_MS);
  expect(again.served.mayArrange()).toBe(true);
});

test('two devices that arrange at the same time: the one that came too late hears it, as at home', async () => {
  const house = hub();
  const a = await phone(house, 'edit');
  const b = await phone(house, 'edit', memory());
  const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
  await tick(0);
  await a.served.store.save({ ...ca, layouts: arrangedAs('A'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS);
  await b.served.store.save({ ...cb, layouts: arrangedAs('B'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS);
  expect(b.conflicts()).toBe(1);
  expect(house.layouts.get().revision).toBeGreaterThanOrEqual(1);
});

test('taken away on the hub: it says so, forgets the pairing, and the copy stays here as its own', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: layoutWith('laatst bekend'), sectionSeeds: {} });
  const p = await phone(house, 'use');
  await p.served.store.load();
  await tick(0);
  for (const device of house.pairing.list()) house.pairing.remove(device.id);
  await tick(POLL_MS);
  expect(p.unpaired()).toBe(1);
  expect(p.storage.getItem('test.token')).toBeNull();
  expect(p.kept().layouts[HOMEY]!.names).toEqual({ a: 'laatst bekend' });
});

test('breaking the connection also takes this device off the hub, and forgets the pairing', async () => {
  const house = hub();
  const p = await phone(house, 'use');
  await p.served.store.load();
  await tick(0);
  const cleared = await p.served.store.clearConnection!();
  expect(cleared.connection.apiKey).toBeNull();
  expect(house.pairing.list()).toEqual([]);
  expect(p.storage.getItem('test.token')).toBeNull();
});

test('taken away on the hub while the page was closed: it is told at once, the copy here stays', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: layoutWith('laatst bekend'), sectionSeeds: {} });
  const storage = memory();
  const first = await phone(house, 'use', storage);
  await first.served.store.load();
  await tick(0);
  first.release();
  for (const device of house.pairing.list()) house.pairing.remove(device.id);
  const again = await phone(house, 'use', storage);
  await again.served.store.load();
  expect(again.gone).toEqual(['hub']);
  expect(again.kept().layouts[HOMEY]!.names).toEqual({ a: 'laatst bekend' });
});

test('breaking the connection here is told too, so the page starts anew without the hub', async () => {
  const house = hub();
  const p = await phone(house, 'use');
  await p.served.store.load();
  await tick(0);
  await p.served.store.clearConnection!();
  expect(p.gone).toEqual(['here']);
});

test('a change that did not reach the hub before the page closed goes there when it opens again', async () => {
  const house = hub();
  const storage = memory();
  const first = await phone(house, 'edit', storage);
  const config = await first.served.store.load();
  await tick(0);
  house.reach(false);
  await first.served.store.save({ ...config, layouts: arrangedAs('onderweg'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS);
  first.release();
  // the page is closed: nothing of it goes on
  timers.length = 0;
  house.reach(true);
  const again = await phone(house, 'edit', storage);
  await again.served.store.load();
  await tick(KEY_SAVE_EVERY_MS * 2);
  expect(house.layouts.get().revision).toBe(1);
  expect(again.conflicts()).toBe(0);
});

test('when another device saved in between, that change is not lost without a word', async () => {
  const house = hub();
  const storage = memory();
  const first = await phone(house, 'edit', storage);
  const config = await first.served.store.load();
  await tick(0);
  house.reach(false);
  await first.served.store.save({ ...config, layouts: arrangedAs('onderweg'), sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS);
  first.release();
  // the page is closed: nothing of it goes on
  timers.length = 0;
  house.reach(true);
  house.layouts.put(0, { layouts: arrangedAs('thuis'), sectionSeeds: {} });
  const again = await phone(house, 'edit', storage);
  await again.served.store.load();
  await tick(KEY_SAVE_EVERY_MS * 2);
  expect(again.conflicts()).toBe(1);
});

test('an album or a photo for the house that did not reach the hub before the page closed goes there too, or it is said that it is gone', async () => {
  const start = { ...arrangedAs('Samen')[HOMEY]!, albums: [album('a-1', 'Een')] };
  const edits: LayoutEdit[] = [
    { type: 'set-album', album: album('a-2', 'Twee', 'zee') }, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('keuken') }, { type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: backdrop('duin') },
  ];
  for (const edit of edits) for (const other of [false, true]) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const storage = memory();
    const first = await phone(house, 'edit', storage);
    const config = await first.served.store.load();
    await tick(0);
    house.reach(false);
    const mine = applyEdit(config.layouts[HOMEY]!, edit);
    await first.served.store.save({ ...config, layouts: { [HOMEY]: mine } });
    await tick(KEY_SAVE_EVERY_MS);
    first.release();
    // the page is closed: nothing of it goes on
    timers.length = 0;
    house.reach(true);
    const theirs = { ...start, albums: [album('a-1', 'Eerste')] };
    if (other) house.layouts.put(1, { layouts: { [HOMEY]: theirs }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const again = await phone(house, 'edit', storage);
    await again.served.store.load();
    await tick(KEY_SAVE_EVERY_MS * 2);
    expect([edit.type, house.layouts.get().layouts[HOMEY], again.conflicts()]).toEqual([edit.type, other ? theirs : mine, other ? 1 : 0]);
    again.release();
  }
});

test('a change that is too big for the hub is said so, not promised for later', async () => {
  const house = hub();
  const p = await phone(house, 'edit');
  const config = await p.served.store.load();
  await tick(0);
  const huge = { [HOMEY]: hubLayout([overview(null)], { names: Object.fromEntries(Array.from({ length: 30_000 }, (_, n) => [`d${n}`, 'x'.repeat(150)])) }) };
  await p.served.store.save({ ...config, layouts: huge, sectionSeeds: {} });
  await tick(KEY_SAVE_EVERY_MS);
  expect(p.refused).toEqual(['too-big']);
});

test('a hub without dashboards gets those of a device that may arrange; it never empties the copy here', async () => {
  const house = hub();
  const mine = arrangedAs('van de telefoon');
  const edit = await phone(house, 'edit', memory(), { layouts: mine });
  await edit.served.store.load();
  await tick(KEY_SAVE_EVERY_MS * 2);
  expect(house.layouts.get().revision).toBe(1);
  expect(house.layouts.get().layouts[HOMEY]).toBeDefined();
  const other = hub();
  const use = await phone(other, 'use', memory(), { layouts: mine });
  await use.served.store.load();
  await tick(KEY_SAVE_EVERY_MS * 2);
  expect(other.layouts.get().revision).toBe(0);
  expect(use.kept().layouts[HOMEY]).toEqual(mine[HOMEY]);
});

test('two devices at the same time, one chooses a place of the house and the other moves a tile: both stay', async () => {
  const [sun, wind] = [{ sun: { deviceId: 'device-1', capabilityId: 'measure_power' } }, { wind: { deviceId: 'device-2' } }];
  const start = (): HubLayout => ({ ...arrangedAs('Samen')[HOMEY]!, houseSlots: sun, themeSlots: { glas: sun, helder: wind } });
  const chosen = (): HubLayout => ({ ...start(), houseSlots: wind, themeSlots: { glas: wind } });
  const moved = (): HubLayout => ({ ...start(), dashboards: arrangedAs('Verplaatst')[HOMEY]!.dashboards });
  for (const [first, second] of [[chosen(), moved()], [moved(), chosen()]] as const) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start() }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
    await tick(0);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: first } });
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: second } });
    for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
    const both = { ...moved(), houseSlots: wind, themeSlots: { glas: wind } };
    expect(house.layouts.get().layouts[HOMEY]).toEqual(both);
    // and each hears of it at its next look
    await tick(POLL_MS);
    for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]).toEqual(both);
    expect([a.conflicts(), b.conflicts()]).toEqual([0, 0]);
    a.release();
    b.release();
  }
});

test('two devices choose devices for themes and for the house at the same time: both choices stay, and of the same place there is one', async () => {
  const [old, one, two] = ['device-0', 'device-1', 'device-2'].map((deviceId) => ({ deviceId }));
  const start: HubLayout = { ...arrangedAs('Samen')[HOMEY]!, themeSlots: { rustig: { lamp: old! } } };
  const mine: LayoutEdit[] = [{ type: 'set-theme-slots', themeId: 'glas', slots: { lamp: one! } }, { type: 'set-theme-slots', themeId: 'rustig', slots: { lamp: old!, sun: one! } }, { type: 'set-house-slots', slots: { lamp: one!, sun: one! } }];
  const theirs: LayoutEdit[] = [{ type: 'set-theme-slots', themeId: 'helder', slots: { lamp: two! } }, { type: 'set-theme-slots', themeId: 'rustig', slots: { lamp: old!, wind: two! } }, { type: 'set-house-slots', slots: { lamp: two!, wind: two! } }];
  for (const [first, second] of [[mine, theirs], [theirs, mine]] as const) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
    await tick(0);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: first.reduce(applyEdit, ca.layouts[HOMEY]!) } });
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: second.reduce(applyEdit, cb.layouts[HOMEY]!) } });
    for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
    await tick(POLL_MS);
    const { themeSlots, houseSlots } = house.layouts.get().layouts[HOMEY]!;
    expect(themeSlots).toEqual({ rustig: { lamp: old, sun: one, wind: two }, glas: { lamp: one }, helder: { lamp: two } });
    expect([houseSlots!['sun'], houseSlots!['wind'], [one, two].some((lamp) => lamp!.deviceId === houseSlots!['lamp']!.deviceId)]).toEqual([one, two, true]);
    for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]).toMatchObject({ themeSlots, houseSlots });
    expect([a.conflicts(), b.conflicts()]).toEqual([0, 0]);
    a.release();
    b.release();
  }
});

test('a place of the house that one device takes away stays away when another device arranges', async () => {
  const sun = { sun: { deviceId: 'device-1' } };
  const house = hub();
  house.layouts.put(0, { layouts: { [HOMEY]: { ...arrangedAs('Samen')[HOMEY]!, houseSlots: sun } }, sectionSeeds: {}, knows: KNOWN_KINDS });
  const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
  const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
  await tick(0);
  await a.served.store.save({ ...ca, layouts: arrangedAs('Samen') });
  await b.served.store.save({ ...cb, layouts: { [HOMEY]: { ...arrangedAs('Verplaatst')[HOMEY]!, houseSlots: sun } } });
  for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
  expect(house.layouts.get().layouts[HOMEY]).toEqual(arrangedAs('Verplaatst')[HOMEY]);
});

test('two devices at the same time, one chooses how a room opens and the other moves a tile: both stay', async () => {
  const start = (): HubLayout => arrangedAs('Samen')[HOMEY]!;
  const chosen = (): HubLayout => ({ ...start(), roomsOpen: 'popup' });
  const moved = (): HubLayout => ({ ...start(), dashboards: arrangedAs('Verplaatst')[HOMEY]!.dashboards });
  for (const [first, second] of [[chosen(), moved()], [moved(), chosen()]] as const) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start() }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
    await tick(0);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: first } });
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: second } });
    for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
    expect(house.layouts.get().layouts[HOMEY]).toEqual({ ...moved(), roomsOpen: 'popup' });
    await tick(POLL_MS);
    for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]).toEqual({ ...moved(), roomsOpen: 'popup' });
    expect([a.conflicts(), b.conflicts()]).toEqual([0, 0]);
    a.release();
    b.release();
  }
});

test('a tap that opens a pop-up comes in as it was chosen, also when another device saved first, and goes back as it is', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: { [HOMEY]: withEveryPopup() }, sectionSeeds: {}, knows: KNOWN_KINDS });
  const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
  const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
  await tick(0);
  for (const p of [a, b]) expect(p.kept().layouts[HOMEY]).toEqual(withEveryPopup());
  expect([ca.layouts[HOMEY], cb.layouts[HOMEY]]).toEqual([withEveryPopup(), withEveryPopup()]);
  // one changes how a room opens, the other takes the first pop-up away
  const { roomsOpen: _roomsOpen, ...page } = withEveryPopup();
  const rooms = structuredClone(withEveryPopup());
  rooms.dashboards[0]!.sections![1]!.tiles[0]!.tap = { do: 'rooms' };
  await a.served.store.save({ ...ca, layouts: { [HOMEY]: page } });
  await b.served.store.save({ ...cb, layouts: { [HOMEY]: rooms } });
  for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
  await tick(POLL_MS);
  const { roomsOpen: _gone, ...both } = rooms;
  for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]).toEqual(both);
  expect([a.conflicts(), b.conflicts()]).toEqual([0, 0]);
});

test('two devices at the same time, each with a photo of another room and another album: everything stays', async () => {
  const photos = { backdrop: backdrop('strand'), roomPhotos: { 'z-1': roomPhoto('keuken'), 'z-2': roomPhoto('zolder') }, albums: [album('a-1', 'Een', 'zee'), album('a-2', 'Twee'), album('a-3', 'Drie')] };
  const start = (): HubLayout => ({ ...arrangedAs('Samen')[HOMEY]!, ...photos });
  // one: another photo for a room, an album with one more, and another photo behind all dashboards
  const first = (): HubLayout => ({ ...start(), backdrop: backdrop('duin'), roomPhotos: { ...photos.roomPhotos, 'z-1': roomPhoto('fornuis') }, albums: [album('a-1', 'Een', 'zee', 'kade'), ...photos.albums.slice(1)] });
  // the other: a photo for a new room, none for another, an album away and a new one
  const second = (): HubLayout => ({ ...start(), roomPhotos: { 'z-1': roomPhoto('keuken'), 'z-3': roomPhoto('gang') }, albums: [photos.albums[0]!, photos.albums[2]!, album('a-4', 'Vier', 'bos')] });
  const both = {
    backdrop: backdrop('duin'), roomPhotos: { 'z-1': roomPhoto('fornuis'), 'z-3': roomPhoto('gang') },
    albums: [album('a-1', 'Een', 'zee', 'kade'), album('a-3', 'Drie'), album('a-4', 'Vier', 'bos')],
  };
  for (const [one, two] of [[first(), second()], [second(), first()]] as const) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start() }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
    await tick(0);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: one } });
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: two } });
    for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
    expect(house.layouts.get().layouts[HOMEY]).toEqual({ ...start(), ...both });
    const revision = house.layouts.get().revision;
    await tick(POLL_MS);
    for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]).toEqual({ ...start(), ...both });
    // and then nobody has anything left to say
    for (let i = 0; i < 3; i += 1) await tick(POLL_MS);
    expect([a.conflicts(), b.conflicts(), house.layouts.get().revision]).toEqual([0, 0, revision]);
    a.release();
    b.release();
  }
});

test('two devices at the same time with a photo of the same room: the last one counts', async () => {
  const start = (): HubLayout => ({ ...arrangedAs('Samen')[HOMEY]!, roomPhotos: { 'z-1': roomPhoto('keuken') }, albums: [album('a-1', 'Een', 'zee')] });
  const house = hub();
  house.layouts.put(0, { layouts: { [HOMEY]: start() }, sectionSeeds: {}, knows: KNOWN_KINDS });
  const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
  const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
  await tick(0);
  const { roomPhotos: _none, ...without } = start();
  await a.served.store.save({ ...ca, layouts: { [HOMEY]: without } });
  await b.served.store.save({ ...cb, layouts: { [HOMEY]: { ...start(), roomPhotos: { 'z-1': roomPhoto('fornuis') }, albums: [album('a-1', 'Eerste', 'zee')] } } });
  for (let i = 0; i < 6; i += 1) await tick(KEY_SAVE_EVERY_MS);
  expect(house.layouts.get().layouts[HOMEY]).toEqual({ ...start(), roomPhotos: { 'z-1': roomPhoto('fornuis') }, albums: [album('a-1', 'Eerste', 'zee')] });
});

test('what was arranged and saved here is no work that got lost, in whatever order it was done', async () => {
  const at = { dashboardId: 'd-Samen' };
  const [photo, greeting, wide]: LayoutEdit[] = [
    { type: 'set-backdrop', ...at, backdrop: backdrop('duin') }, { type: 'set-greeting', ...at, greeting: { text: 'Hallo {time}' } }, { type: 'set-tile', ...at, tileId: 't-Samen', patch: { size: 'wide' } },
  ] as const;
  for (const before of [[greeting!, photo!], [photo!, greeting!], [wide!]]) {
    const house = hub();
    house.layouts.put(0, { layouts: arrangedAs('Samen'), sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const ca = await a.served.store.load();
    await tick(0);
    const edited = before.reduce(applyEdit, ca.layouts[HOMEY]!);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: edited } });
    for (let i = 0; i < 4; i += 1) await tick(POLL_MS);
    // the other gives the dashboard a name, while here a room gets a photo
    const cb = await b.served.store.load();
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: applyEdit(cb.layouts[HOMEY]!, { type: 'set-dashboard', ...at, name: 'Buiten', icon: null }) } });
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: applyEdit(edited, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('keuken') }) } });
    for (let i = 0; i < 6; i += 1) await tick(POLL_MS);
    expect(house.layouts.get().layouts[HOMEY]).toMatchObject({ dashboards: [{}, { name: 'Buiten' }], roomPhotos: { 'z-1': roomPhoto('keuken') } });
    expect([before.map((edit) => edit.type), a.conflicts(), b.conflicts()]).toEqual([before.map((edit) => edit.type), 0, 0]);
    a.release();
    b.release();
  }
});

test('what was sent without an answer and is on the hub after all is no work of another device, in whatever order it was arranged', async () => {
  const house = hub();
  house.layouts.put(0, { layouts: arrangedAs('Samen'), sectionSeeds: {}, knows: KNOWN_KINDS });
  const p = await phone(house, 'edit');
  const config = await p.served.store.load();
  await tick(0);
  const at = { dashboardId: 'd-Samen' };
  const edits: LayoutEdit[] = [{ type: 'set-backdrop', ...at, backdrop: backdrop('duin') }, { type: 'set-greeting', ...at, greeting: { text: 'Hallo {time}' } }];
  const edited = edits.reduce(applyEdit, config.layouts[HOMEY]!);
  house.reach(false);
  await p.served.store.save({ ...config, layouts: { [HOMEY]: edited } });
  await tick(KEY_SAVE_EVERY_MS);
  // it did come in: only the answer got lost
  house.layouts.put(house.layouts.get().revision, { layouts: { [HOMEY]: edited }, sectionSeeds: {}, knows: KNOWN_KINDS });
  const named = applyEdit(edited, { type: 'set-dashboard', ...at, name: 'Buiten', icon: null });
  await p.served.store.save({ ...config, layouts: { [HOMEY]: named } });
  house.reach(true);
  for (let i = 0; i < 6; i += 1) await tick(POLL_MS);
  expect([p.conflicts(), house.layouts.get().layouts[HOMEY]!.dashboards[1]]).toEqual([0, named.dashboards[1]]);
});

test('two devices at the same time each make an album with room for one: the saved one stays, and the other device hears that its own is not there', async () => {
  const start: HubLayout = { ...arrangedAs('Samen')[HOMEY]!, albums: Array.from({ length: LIMITS.albums - 1 }, (_, i) => album(`a-${i}`, `Album ${i}`)) };
  const make = (layout: HubLayout, id: string) => applyEdit(layout, { type: 'set-album', album: album(id, id) });
  // with only an album, and with something arranged besides, which goes on top of what is there
  for (const besides of [false, true]) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const [a, b] = [await phone(house, 'edit'), await phone(house, 'edit', memory())];
    const [ca, cb] = [await a.served.store.load(), await b.served.store.load()];
    await tick(0);
    await a.served.store.save({ ...ca, layouts: { [HOMEY]: make(ca.layouts[HOMEY]!, 'a-first') } });
    const mine = make(cb.layouts[HOMEY]!, 'a-second');
    await b.served.store.save({ ...cb, layouts: { [HOMEY]: besides ? applyEdit(mine, { type: 'set-dashboard', dashboardId: 'd-Samen', name: 'Buiten', icon: null }) : mine } });
    for (let i = 0; i < 6; i += 1) await tick(POLL_MS);
    const all = [...start.albums!.map(({ id }) => id), 'a-first'];
    expect([besides, house.layouts.get().layouts[HOMEY]!.albums!.map(({ id }) => id)]).toEqual([besides, all]);
    for (const p of [a, b]) expect((await p.served.store.load()).layouts[HOMEY]!.albums!.map(({ id }) => id)).toEqual(all);
    expect(house.layouts.get().layouts[HOMEY]!.dashboards[1]!.name).toBe(besides ? 'Buiten' : 'Samen');
    expect([a.conflicts(), b.conflicts()]).toEqual([0, 1]);
    a.release();
    b.release();
  }
});

test('what was sent without an answer and changed again here since stays as it is here: it was no choice of another device', async () => {
  const start: HubLayout = { ...arrangedAs('Samen')[HOMEY]!, albums: [album('a-1', 'Een')] };
  const chosen: LayoutEdit[] = [
    { type: 'set-album', album: album('a-2', 'Twee', 'zee') }, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('keuken') }, { type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: backdrop('duin') },
  ];
  const named: LayoutEdit = { type: 'set-dashboard', dashboardId: 'd-Samen', name: 'Buiten', icon: null };
  // only the choices again, or a dashboard as well; and with another device that chose something of its own after it
  for (const besides of [false, true]) for (const other of [false, true]) {
    const house = hub();
    house.layouts.put(0, { layouts: { [HOMEY]: start }, sectionSeeds: {}, knows: KNOWN_KINDS });
    const p = await phone(house, 'edit');
    const config = await p.served.store.load();
    await tick(0);
    const sent = chosen.reduce(applyEdit, config.layouts[HOMEY]!);
    house.reach(false);
    await p.served.store.save({ ...config, layouts: { [HOMEY]: sent } });
    await tick(KEY_SAVE_EVERY_MS);
    // it did come in: only the answer got lost
    house.layouts.put(house.layouts.get().revision, { layouts: { [HOMEY]: other ? applyEdit(sent, { type: 'set-album', album: album('a-3', 'Drie') }) : sent }, sectionSeeds: {}, knows: KNOWN_KINDS });
    // here all of it is taken back, except the photo of the room: that becomes another one
    const back: LayoutEdit[] = [{ type: 'remove-album', id: 'a-2' }, { type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('fornuis') }, { type: 'set-backdrop', dashboardId: 'overview', backdrop: null, all: null }, ...(besides ? [named] : [])];
    const mine = back.reduce(applyEdit, sent);
    await p.served.store.save({ ...config, layouts: { [HOMEY]: mine } });
    house.reach(true);
    for (let i = 0; i < 6; i += 1) await tick(POLL_MS);
    const expected = other ? applyEdit(mine, { type: 'set-album', album: album('a-3', 'Drie') }) : mine;
    expect([besides, other, p.conflicts(), house.layouts.get().layouts[HOMEY]]).toEqual([besides, other, 0, expected]);
    expect((await p.served.store.load()).layouts[HOMEY]).toEqual(expected);
    p.release();
  }
});
