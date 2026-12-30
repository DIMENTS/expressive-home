import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import { DOOR_CALLS, DOOR_CAN } from '../../src/sync/protocol';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';

// Who is home, away from home through the door: only with a Who's home widget on a dashboard of this hub, only who such a
// widget shows, and of them only a name and a word. Never a role, a picture, an account or an e-mail address.

const ID = '5f2a00000000000000000c81';
const OTHER_HUB = '5f2a00000000000000000c99';
const person = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id, name, enabled: true, present: true, asleep: false, role: 'owner', avatar: `https://example.com/${id}.png`, athomId: `athom-${id}`,
  inviteUrl: 'https://example.com/invite', localUsername: id, properties: { email: `${id}@example.com` }, ...more,
});
const USERS = {
  u1: person('u1', 'Sanne'),
  u2: person('u2', 'Joris', { present: false }),
  u3: person('u3', 'Kees', { asleep: true }),
  u4: person('u4', 'Uit', { enabled: false }),
  u5: person('u5', ''),
  u6: person('u6', 'Een heel erg lange naam die langer is dan veertig tekens'),
  u7: person('u7', 'Onbekend', { present: null }),
};
const who = (id: string, settings: Record<string, string | boolean> = {}) => tileLayout({ kind: 'widget', id, size: 'wide', widget: 'people', settings });

function setup(options: { read?: () => Promise<unknown>; people?: boolean } = {}) {
  let now = 1_000_000;
  let n = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String(n++), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const reads: number[] = [];
  const read = options.read ?? (async () => USERS);
  const door = createDoor({
    pairing, documents: createDocuments({ layouts, looks, widgets }), now: () => now, boot: 'b-1',
    ...(options.people === false ? {} : { people: { homeyId: () => ID, read: async () => { reads.push(now); return read(); } } }),
  });
  const pair = async (): Promise<string> => {
    const { code } = pairing.openAwayCode(null);
    return ((await door.handle({ call: 'pair', code, name: 'Telefoon' })) as { token: string }).token;
  };
  /** As a tablet at home saves it, on the dashboards of a hub. */
  const place = (tiles: ReturnType<typeof tileLayout>[], hub = ID) => layouts.put(layouts.get().revision, {
    layouts: { [hub]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), ...tiles])])]) }, sectionSeeds: {}, knows: [...KNOWN_KINDS],
  });
  return { door, pairing, pair, place, reads, later: (ms: number) => { now += ms; } };
}

test('the door knows the question, and says it can answer it only where it can', async () => {
  expect([DOOR_CALLS.includes('people'), DOOR_CAN.includes('people')]).toEqual([true, true]);
  const s = setup();
  expect(await s.door.handle({ call: 'session', token: await s.pair() })).toMatchObject({ can: ['people', 'panel-full', 'pages'] });
  const bare = setup({ people: false });
  expect(await bare.door.handle({ call: 'session', token: await bare.pair() })).toMatchObject({ can: ['panel-full', 'pages'] });
});

test('nothing without a pairing from outside, and nothing is read', async () => {
  const s = setup();
  s.place([who('p-1')]);
  const home = s.pairing.redeem(s.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  for (const token of ['onzin', home.token, undefined]) expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'not-paired' });
  expect(s.reads).toEqual([]);
});

test('only with a Who’s home on a dashboard of this hub: one on the dashboards of another hub gives nothing away', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'none' });
  s.place([who('p-1')], OTHER_HUB);
  expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'none' });
  expect(s.reads).toEqual([]);
  const bare = setup({ people: false });
  bare.place([who('p-1')]);
  expect(await bare.door.handle({ call: 'people', token: await bare.pair() })).toEqual({ error: 'none' });
});

test('everyone who is switched on, each only a name and a word; a long name is cut, an empty one stays empty', async () => {
  const s = setup();
  s.place([who('p-1')]);
  const answer = await s.door.handle({ call: 'people', token: await s.pair() });
  expect(answer).toEqual({ people: [
    { id: 'away:1', name: 'Sanne', state: 'home' },
    { id: 'away:2', name: 'Joris', state: 'away' },
    { id: 'away:3', name: 'Kees', state: 'asleep' },
    { id: 'away:4', name: '', state: 'home' },
    { id: 'away:5', name: 'Een heel erg lange naam die langer is da', state: 'home' },
    { id: 'away:6', name: 'Onbekend', state: 'unknown' },
  ] });
  const said = JSON.stringify(answer);
  for (const never of ['owner', 'example.com', 'athom', 'invite', 'u1', 'Uit']) expect([never, said.includes(never)]).toEqual([never, false]);
});

test('only who the widgets chose, under the name the layouts give them anyway; asleep only where a widget shows it', async () => {
  const s = setup();
  const token = await s.pair();
  s.place([who('p-1', { who: 'u3,u1', sleep: false })]);
  expect(await s.door.handle({ call: 'people', token })).toEqual({ people: [{ id: 'u1', name: 'Sanne', state: 'home' }, { id: 'u3', name: 'Kees', state: 'home' }] });
  // a second widget shows asleep, of who it shows only; someone switched off stays out even when chosen
  s.later(30_001);
  s.place([who('p-1', { who: 'u3,u1', sleep: false }), who('p-2', { who: 'u2,u4' })]);
  expect(await s.door.handle({ call: 'people', token })).toEqual({ people: [
    { id: 'u1', name: 'Sanne', state: 'home' }, { id: 'u2', name: 'Joris', state: 'away' }, { id: 'u3', name: 'Kees', state: 'home' },
  ] });
  s.later(30_001);
  s.place([who('p-1', { who: 'u3,u1', sleep: false }), who('p-2', { who: 'u2,u3' })]);
  expect(await s.door.handle({ call: 'people', token })).toEqual({ people: [
    { id: 'u1', name: 'Sanne', state: 'home' }, { id: 'u2', name: 'Joris', state: 'away' }, { id: 'u3', name: 'Kees', state: 'asleep' },
  ] });
  // next to a widget with everyone, those not chosen get a number
  s.later(30_001);
  s.place([who('p-1', { who: 'u3' }), who('p-2')]);
  const all = await s.door.handle({ call: 'people', token }) as { people: { id: string }[] };
  expect(all.people.map(({ id }) => id)).toEqual(['away:1', 'away:2', 'u3', 'away:3', 'away:4', 'away:5']);
});

test('the users are read once for every device for a while; what could not be read is read again', async () => {
  let fail = true;
  const s = setup({ read: async () => { if (fail) throw Object.assign(new Error('The hub answered 500'), { statusCode: 500 }); return USERS; } });
  s.place([who('p-1')]);
  const [one, two] = [await s.pair(), await s.pair()];
  expect(await s.door.handle({ call: 'people', token: one })).toEqual({ error: 'refused' });
  fail = false;
  expect(await s.door.handle({ call: 'people', token: one })).toMatchObject({ people: expect.any(Array) });
  expect(await s.door.handle({ call: 'people', token: two })).toMatchObject({ people: expect.any(Array) });
  expect(s.reads).toHaveLength(2);
  s.later(30_001);
  await s.door.handle({ call: 'people', token: two });
  expect(s.reads).toHaveLength(3);
  // a clock that is put back keeps nothing of before for longer
  s.later(-60_000);
  await s.door.handle({ call: 'people', token: two });
  expect(s.reads).toHaveLength(4);
});

test('a user the hub switched off never goes out, whatever else the hub says of them', async () => {
  const s = setup({ read: async () => ({ ...USERS, u8: person('u8', 'Weg', { enabled: false, state: 'home' }), u9: person('u9', 'Thuis', { state: 'away' }) }) });
  s.place([who('p-1')]);
  const answer = await s.door.handle({ call: 'people', token: await s.pair() }) as { people: { name: string; state: string }[] };
  expect(answer.people.map(({ name }) => name)).not.toContain('Weg');
  // present as the hub says it, not a word it might carry
  expect(answer.people.find(({ name }) => name === 'Thuis')?.state).toBe('home');
});

test('when the app may not read the users, or its hub has none to read, the door says so', async () => {
  for (const statusCode of [401, 403, 404]) {
    const s = setup({ read: async () => { throw Object.assign(new Error('Missing scopes'), { statusCode }); } });
    s.place([who('p-1')]);
    expect(await s.door.handle({ call: 'people', token: await s.pair() })).toEqual({ error: 'no-key' });
  }
});

test('an answer that came after the device was unpaired is not given; the bucket is that of the widgets', async () => {
  let unpair: (() => void) | null = null;
  const s = setup({ read: async () => { unpair?.(); return USERS; } });
  s.place([who('p-1')]);
  const token = await s.pair();
  for (let i = 0; i < DOOR_RATE.widget; i += 1) expect(await s.door.handle({ call: 'people', token })).toMatchObject({ people: expect.any(Array) });
  expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'busy' });
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ device: { name: 'Telefoon' } });
  s.later(60_001);
  unpair = () => { for (const device of s.pairing.list()) s.pairing.remove(device.id); };
  expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'not-paired' });
});

test('a widget taken off while the hub answered gives nothing away', async () => {
  let take: (() => void) | null = null;
  const s = setup({ read: async () => { take?.(); return USERS; } });
  s.place([who('p-1')]);
  const token = await s.pair();
  take = () => s.place([]);
  expect(await s.door.handle({ call: 'people', token })).toEqual({ error: 'none' });
});
