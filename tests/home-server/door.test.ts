import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { SHARED_FORMAT } from '../../src/sync/protocol';
import { parseWidgetFile } from '../../src/widgets/widget-file';
import type { LookOp } from '../../src/theme/look-ops';
import { DOOR_LIMITS } from '../../src/sync/protocol';
import { LIVE_LIMITS } from '../../src/theme/live-file';
import { liveBytes } from '../../src/theme/live-doc';
import { BY_LAMP, EVERYTHING_LIVE, PAGE_BY_SKY } from '../helpers/live-themes';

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
  return { door, pairing, layouts, looks, widgets, pair, later: (ms: number) => { now += ms; } };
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
  expect(await s.door.handle({ call: 'session', token })).toEqual({ device: { name: 'Telefoon', role: 'use' }, format: SHARED_FORMAT, boot: 'b-1', revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0 }, can: ['panel-full', 'pages'] });
});

test('without a pairing from outside the door says only that, whatever is asked', async () => {
  const s = setup();
  const home = s.pairing.redeem(s.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  for (const call of ['session', 'layouts', 'put-layouts', 'looks', 'looks-ops', 'widgets', 'files', 'file', 'stores', 'store-ops', 'templates', 'templates-ops', 'unpair']) {
    expect([call, await s.door.handle({ call, token: 'onzin' })]).toEqual([call, { error: 'not-paired' }]);
    expect([call, await s.door.handle({ call })]).toEqual([call, { error: 'not-paired' }]);
    // a pairing of home does not work at the door
    expect([call, await s.door.handle({ call, token: home.token })]).toEqual([call, { error: 'not-paired' }]);
    // a minute further: what is looked at here is not how many questions fit in one
    s.later(60_001);
  }
});

test('a door without files, and without anything widgets keep, knows the questions and says it has nothing for them', async () => {
  const s = setup();
  for (const token of [await s.pair(), await s.pair('edit')]) {
    for (const call of ['files', 'file', 'stores', 'store-ops']) expect([call, await s.door.handle({ call, token, format: SHARED_FORMAT })]).toEqual([call, { error: 'bad' }]);
    const session = await s.door.handle({ call: 'session', token });
    // that a panel takes the whole screen stands in the dashboards, which every door keeps
    expect(session['can']).toEqual(['panel-full', 'pages']);
    expect(Object.keys(session['revisions'] as object)).toEqual(['layouts', 'looks', 'rescue', 'widgets']);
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

const terminal = { format: 1, id: 't-00000000000000c1', name: 'Terminal', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0' } as const;
const SQUARE = '::part(tile) { border-radius: 0 }';
const GREEN = '::part(tile) { color: #77ff77 }';
const css = (text: string | null, from: 'house' | 'other'): LookOp => ({ css: { id: terminal.id, text, from } });

test.each<[string, { home: LookOp[]; door: LookOp[]; text: string | undefined; from: 'house' | 'other' | undefined }]>([
  ['new CSS', { home: [], door: [{ save: terminal }, css(SQUARE, 'house')], text: SQUARE, from: 'other' }],
  ['the same CSS, sent as the house’s', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [css(SQUARE, 'house')], text: SQUARE, from: 'house' }],
  ['the same CSS, sent as someone else’s', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [css(SQUARE, 'other')], text: SQUARE, from: 'house' }],
  ['another CSS', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [css(GREEN, 'house')], text: GREEN, from: 'other' }],
  ['another CSS and back again in one request', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [css(GREEN, 'house'), css(SQUARE, 'house')], text: SQUARE, from: 'other' }],
  ['the theme removed and saved anew in one request', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [{ remove: terminal.id }, { save: terminal }, css(SQUARE, 'house')], text: SQUARE, from: 'other' }],
  ['the same CSS of someone else, sent as the house’s', { home: [{ save: terminal }, css(SQUARE, 'other')], door: [css(SQUARE, 'house')], text: SQUARE, from: 'other' }],
  ['the CSS taken away', { home: [{ save: terminal }, css(SQUARE, 'house')], door: [css(null, 'house')], text: undefined, from: undefined }],
])('own CSS through the door is never the house’s, whatever the page says: %s', async (_what, { home, door, text, from }) => {
  const s = setup();
  if (home.length > 0) s.looks.apply(home);
  const token = await s.pair('edit');
  const answer = await s.door.handle({ call: 'looks-ops', token, format: SHARED_FORMAT, ops: door }) as { doc: ReturnType<typeof s.looks.get> };
  expect([s.looks.get().themes[0]!.css?.text, s.looks.get().cssFrom?.[terminal.id]]).toEqual([text, from]);
  // the page hears at once what was kept
  expect(answer.doc).toEqual(s.looks.get());
});

test('CSS through the door keeps its version; the same text in another version is no longer the house’s', async () => {
  const s = setup();
  const inVersion = (version: number, id: string = terminal.id): LookOp => ({ css: { id, text: SQUARE, from: 'house', version } });
  s.looks.apply([{ save: terminal }, inVersion(2)]);
  const token = await s.pair('edit');
  const send = (ops: LookOp[]) => s.door.handle({ call: 'looks-ops', token, format: SHARED_FORMAT, ops });
  const kept = (id: string) => [s.looks.get().themes.find((file) => file.id === id)?.css, s.looks.get().cssFrom?.[id]];
  await send([inVersion(2)]);
  expect(kept(terminal.id)).toEqual([{ version: 2, text: SQUARE }, 'house']);
  // a copy with other values and exactly this CSS is the house’s too; with another version it is not
  const copy = { ...terminal, id: 't-00000000000000c2', name: 'Kopie', base: 'helder' } as const;
  await send([{ save: copy }, inVersion(2, copy.id)]);
  expect(kept(copy.id)).toEqual([{ version: 2, text: SQUARE }, 'house']);
  await send([inVersion(1, copy.id)]);
  expect(kept(copy.id)).toEqual([{ version: 1, text: SQUARE }, 'other']);
  await send([inVersion(1)]);
  expect(kept(terminal.id)).toEqual([{ version: 1, text: SQUARE }, 'other']);
  expect(await send([inVersion(0)])).toEqual({ error: 'bad' });
});

test('own widgets are seen from outside, never changed: not even by a device that may arrange', async () => {
  const s = setup();
  const edit = await s.pair('edit');
  expect(await s.door.handle({ call: 'widgets', token: edit })).toMatchObject({ revision: 0, widgets: [] });
  expect(await s.door.handle({ call: 'widgets-ops', token: edit, format: SHARED_FORMAT, ops: [{ remove: 'w-1' }] })).toEqual({ error: 'role' });
  const add = { format: 'expressive-home-widget', version: 1, id: 'w-1', name: 'Mijn widget', html: '', css: '', js: '' };
  for (const op of [{ add }, { add, made: true }]) expect(await s.door.handle({ call: 'widgets-ops', token: edit, format: SHARED_FORMAT, ops: [op] })).toEqual({ error: 'role' });
  expect(await s.door.handle({ call: 'widgets', token: edit })).toMatchObject({ revision: 0, widgets: [] });
});

test('which widget draws a kind of tile is seen from outside, never chosen there', async () => {
  const s = setup();
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'ring', name: 'Ring', html: '', css: '', js: '', permissions: [], draws: { kinds: ['climate'] } }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  s.widgets.apply([{ add: parsed.widget }, { face: { kind: 'climate', widget: 'ring' } }]);
  const edit = await s.pair('edit');
  for (const widget of [null, 'ring']) expect(await s.door.handle({ call: 'widgets-ops', token: edit, format: SHARED_FORMAT, ops: [{ face: { kind: 'climate', widget } }] })).toEqual({ error: 'role' });
  expect(await s.door.handle({ call: 'widgets', token: await s.pair('use') })).toMatchObject({ revision: 1, faces: { climate: 'ring' } });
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

test('what follows something is seen by every paired device, and changed only by one that may arrange', async () => {
  const s = setup();
  const [use, edit] = [await s.pair(), await s.pair('edit')];
  const send = (token: string, ops: unknown) => s.door.handle({ call: 'looks-ops', token, format: SHARED_FORMAT, ops });
  const ops = [{ save: terminal }, { liveTheme: { id: terminal.id, live: PAGE_BY_SKY } }, { liveHouse: { seed: BY_LAMP } }];
  const live = { house: { seed: BY_LAMP }, themes: { [terminal.id]: PAGE_BY_SKY } };
  expect(await send(use, ops)).toEqual({ error: 'role' });
  expect(s.looks.get().revision).toBe(0);
  expect(await send(edit, ops)).toMatchObject({ doc: { revision: 1, live } });
  for (const token of [use, edit]) expect(await s.door.handle({ call: 'looks', token })).toMatchObject({ revision: 1, live });
  expect(await s.door.handle({ call: 'looks' })).toEqual({ error: 'not-paired' });
  // half a change is no change
  expect(await send(edit, [{ liveHouse: null }, { liveTheme: { id: terminal.id, live: { seed: 'sky' } } }])).toEqual({ error: 'bad' });
  expect(s.looks.get().live).toEqual(live);
});

test('all that may follow something goes through the door in one question, and more than that is refused', async () => {
  const s = setup();
  const token = await s.pair('edit');
  const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
  const theme = (i: number): LookOp => ({ save: { ...terminal, id: id(i) } });
  const live = (i: number): LookOp => ({ liveTheme: { id: id(i), live: EVERYTHING_LIVE } });
  s.looks.apply(Array.from({ length: 50 }, (_, i) => theme(i)));
  const send = async (ops: LookOp[]) => {
    const question = { call: 'looks-ops', token, format: SHARED_FORMAT, ops };
    expect(new TextEncoder().encode(JSON.stringify(question)).length).toBeLessThan(DOOR_LIMITS.looks);
    return s.door.handle(question);
  };
  let most = 1;
  while (s.looks.fits(Array.from({ length: most + 1 }, (_, i) => live(i)))) most += 1;
  const all = Array.from({ length: most }, (_, i) => live(i));
  expect(await send([...all, live(most)])).toEqual({ error: 'too-big' });
  expect(s.looks.get()).not.toHaveProperty('live');
  expect(await send(all)).toMatchObject({ doc: { revision: 2 } });
  expect(liveBytes(s.looks.get().live)).toBeGreaterThan(LIVE_LIMITS.docBytes * 0.9);
});
