import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { SHARED_FORMAT } from '../../src/sync/protocol';

// The door of the app on the hub: open to anyone through the cloud, so it answers only the questions it knows, only to a
// device paired from outside, never with anything but the shared documents, and never with an error it throws.

function setup() {
  let now = 1_000_000;
  let n = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String(n++), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const door = createDoor({ pairing, documents: createDocuments({ layouts, looks, widgets }), now: () => now, boot: 'b-1' });
  const pair = async (role: 'use' | 'edit' | null = null): Promise<string> => {
    const { code } = pairing.openAwayCode(role);
    const answer = await door.handle({ call: 'pair', code, name: 'Telefoon' }) as { token: string };
    return answer.token;
  };
  return { door, pairing, layouts, pair, later: (ms: number) => { now += ms; } };
}

test('pairing from outside gives a token once, with the device and its right; nothing else of the hub', async () => {
  const s = setup();
  const { code } = s.pairing.openAwayCode(null);
  const answer = await s.door.handle({ call: 'pair', code, name: 'Telefoon' });
  expect(answer).toEqual({ token: expect.stringMatching(/^[\w-]{43}$/), device: { name: 'Telefoon', role: 'use' } });
  expect(await s.door.handle({ call: 'pair', code, name: 'Ander' })).toEqual({ error: 'code' });
  // a code for home does not open the door
  expect(await s.door.handle({ call: 'pair', code: s.pairing.newCode('edit').code, name: 'X' })).toEqual({ error: 'code' });
});

test('a session tells the device, the shape of the documents, which start of the app this is, the revisions and what more the door can do', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'session', token })).toEqual({ device: { name: 'Telefoon', role: 'use' }, format: SHARED_FORMAT, boot: 'b-1', revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0 }, can: [] });
});

test('without a pairing from outside the door says only that, whatever is asked', async () => {
  const s = setup();
  const home = s.pairing.redeem(s.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  for (const call of ['session', 'layouts', 'put-layouts', 'looks', 'looks-ops', 'widgets', 'unpair']) {
    expect([call, await s.door.handle({ call, token: 'onzin' })]).toEqual([call, { error: 'not-paired' }]);
    expect([call, await s.door.handle({ call })]).toEqual([call, { error: 'not-paired' }]);
    // a pairing of home does not work at the door
    expect([call, await s.door.handle({ call, token: home.token })]).toEqual([call, { error: 'not-paired' }]);
  }
});

test('a question it does not know, or no question at all, is refused; it never throws, and always answers later', async () => {
  expect(setup().door.handle({ call: 'session' })).toBeInstanceOf(Promise);
  const s = setup();
  for (const request of [null, undefined, 'tekst', [], { call: 'control', token: await s.pair() }, { call: 'snapshot' }, { call: 42 }, { call: 'session', token: 7 }]) {
    expect(await s.door.handle(request)).toEqual({ error: expect.stringMatching(/^(bad|not-paired)$/) });
  }
});

test('reading needs a pairing; arranging needs the right, the same shape and the revision it knew', async () => {
  const s = setup();
  const use = await s.pair();
  const edit = await s.pair('edit');
  expect(await s.door.handle({ call: 'layouts', token: use })).toMatchObject({ revision: 0 });
  expect(await s.door.handle({ call: 'put-layouts', token: use, format: SHARED_FORMAT, base: 0, layouts: {} })).toEqual({ error: 'role' });
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT + 1, base: 0, layouts: {} })).toEqual({ error: 'format' });
  expect(await s.door.handle({ call: 'put-layouts', token: edit, base: 0, layouts: {} })).toEqual({ error: 'format' });
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: 0, layouts: {}, sectionSeeds: { 'type:lights': '#3b6939' } })).toMatchObject({ ok: true, doc: { revision: 1 } });
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: 0, layouts: {} })).toMatchObject({ error: 'conflict', doc: { revision: 1 } });
  expect(await s.door.handle({ call: 'looks-ops', token: edit, format: SHARED_FORMAT, ops: [{ house: { mode: 'dark' } }] })).toMatchObject({ doc: { house: { mode: 'dark' } } });
  expect(await s.door.handle({ call: 'looks-ops', token: use, format: SHARED_FORMAT, ops: [{ house: { mode: 'dark' } }] })).toEqual({ error: 'role' });
});

test('own widgets are seen from outside, never changed: not even by a device that may arrange', async () => {
  const s = setup();
  const edit = await s.pair('edit');
  expect(await s.door.handle({ call: 'widgets', token: edit })).toMatchObject({ revision: 0, widgets: [] });
  expect(await s.door.handle({ call: 'widgets-ops', token: edit, format: SHARED_FORMAT, ops: [{ remove: 'w-1' }] })).toEqual({ error: 'role' });
});

test('too much is refused before anything is done', async () => {
  const s = setup();
  const edit = await s.pair('edit');
  const huge = 'x'.repeat(4 * 1024 * 1024 + 10);
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: 0, layouts: {}, extra: huge })).toEqual({ error: 'too-big' });
  expect(await s.door.handle({ call: 'pair', code: '1', name: huge })).toEqual({ error: 'too-big' });
});

test('a device unpairs itself, and its token works no more', async () => {
  const s = setup();
  const token = await s.pair();
  expect(await s.door.handle({ call: 'unpair', token })).toEqual({});
  expect(await s.door.handle({ call: 'session', token })).toEqual({ error: 'not-paired' });
  expect(s.pairing.list()).toEqual([]);
});

test('measuring tells only the length of what arrived, for anyone', async () => {
  const s = setup();
  expect(await s.door.handle({ call: 'measure', fill: 'x'.repeat(1000) })).toEqual({ size: 1000 });
  expect(await s.door.handle({ call: 'measure' })).toEqual({ size: 0 });
});

test('questions without a pairing have their own limit, so they cannot shut out a paired device; a paired device has one of its own', async () => {
  const s = setup();
  const token = await s.pair();
  for (let i = 0; i < DOOR_RATE.unpaired; i += 1) await s.door.handle({ call: 'session', token: 'onzin' });
  expect(await s.door.handle({ call: 'session', token: 'onzin' })).toEqual({ error: 'busy' });
  // pairing has a limit of its own
  expect(await s.door.handle({ call: 'pair', code: '00000000', name: 'X' })).toEqual({ error: 'code' });
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ device: { name: 'Telefoon' } });
  for (let i = 0; i < DOOR_RATE.paired; i += 1) await s.door.handle({ call: 'session', token });
  expect(await s.door.handle({ call: 'session', token })).toEqual({ error: 'busy' });
  s.later(60_001);
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ device: { name: 'Telefoon' } });
  expect(await s.door.handle({ call: 'session', token: 'onzin' })).toEqual({ error: 'not-paired' });
});

test('no answer ever holds a token, except the one pairing gives', async () => {
  const s = setup();
  const token = await s.pair('edit');
  for (const call of ['session', 'layouts', 'looks', 'widgets']) expect(JSON.stringify(await s.door.handle({ call, token }))).not.toContain(token);
});

test('pairing and measuring each have a limit of their own: junk questions cannot keep a phone from pairing', async () => {
  const s = setup();
  for (let i = 0; i < DOOR_RATE.unpaired + 5; i += 1) await s.door.handle({ call: 'session', token: 'onzin' });
  for (let i = 0; i < DOOR_RATE.measure + 5; i += 1) await s.door.handle({ call: 'measure', fill: 'x' });
  expect(await s.door.handle({ call: 'measure', fill: 'x' })).toEqual({ error: 'busy' });
  const { code } = s.pairing.openAwayCode(null);
  expect(await s.door.handle({ call: 'pair', code, name: 'Telefoon' })).toMatchObject({ device: { name: 'Telefoon' } });
  for (let i = 0; i < DOOR_RATE.pair; i += 1) await s.door.handle({ call: 'pair', code: '00000000', name: 'X' });
  expect(await s.door.handle({ call: 'pair', code: '00000000', name: 'X' })).toEqual({ error: 'busy' });
});

test('a paired device changes the documents at most so often; it can still read', async () => {
  const s = setup();
  const token = await s.pair('edit');
  for (let i = 0; i < DOOR_RATE.changes; i += 1) {
    expect(await s.door.handle({ call: 'looks-ops', token, format: SHARED_FORMAT, ops: [{ house: { mode: i % 2 ? 'dark' : 'light' } }] })).not.toEqual({ error: 'busy' });
  }
  expect(await s.door.handle({ call: 'looks-ops', token, format: SHARED_FORMAT, ops: [{ house: { mode: 'dark' } }] })).toEqual({ error: 'busy' });
  expect(await s.door.handle({ call: 'session', token })).toMatchObject({ device: { name: 'Telefoon' } });
});

test('sizes count in bytes, as at home', async () => {
  const s = setup();
  const edit = await s.pair('edit');
  // three bytes a letter: less than the limit in letters, more in bytes
  const wide = '€'.repeat(Math.ceil((4 * 1024 * 1024) / 3) + 10);
  expect(await s.door.handle({ call: 'put-layouts', token: edit, format: SHARED_FORMAT, base: 0, layouts: {}, extra: wide })).toEqual({ error: 'too-big' });
});

test('the public door never serves camera images or exposes camera access', async () => {
  const s = setup();
  const token = await s.pair('edit');
  expect(await s.door.handle({ call: 'camera', token, deviceId: 'cam1', imageId: 'img1' })).toEqual({ error: 'bad' });
  const session = await s.door.handle({ call: 'session', token });
  expect(JSON.stringify(session)).not.toContain('camera');
});
