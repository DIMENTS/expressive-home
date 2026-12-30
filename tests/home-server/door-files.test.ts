import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { cleanSvg } from '../../src/files/svg-clean';
import type { FilePart, FilesView, SeenFile } from '../../src/files/types';
import { createDocuments } from '../../src/home-server/documents';
import * as door from '../../src/home-server/door';
import * as shelf from '../../src/home-server/files';
import type { SharedFiles } from '../../src/home-server/files';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createUserdata } from '../../src/home-server/userdata';
import { DOOR_CALLS, DOOR_LIMITS, SHARED_FORMAT } from '../../src/sync/protocol';
import { jpegOf, pngOf, woff2Of } from '../helpers/file-bytes';

// The files of the house for a device away from home: the list without who added what, and the contents a piece at a time.
// Only to look at: whatever is asked, nothing of the files ever changes through the door.

const { DOOR_RATE } = door;
const cleanup: (() => void)[] = [];
afterEach(() => { for (const act of cleanup.splice(0)) act(); vi.doUnmock('../../src/files/limits'); vi.resetModules(); });

const base64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64');
/** Another photo for every number; `length`: with so many bytes in its picture. */
const photo = (n: number, length = 0): Uint8Array => { const whole = jpegOf(100 + n, 100); return Buffer.concat([whole.subarray(0, -2), new Uint8Array(length).fill(5), whole.subarray(-2)]); };
const LIGHT = base64(Buffer.alloc(2 + 6 * 24 * 16, 9));
const sent = (name: string, n: number, more: Record<string, unknown> = {}) => ({ name, kind: 'photo', data: base64(photo(n)), ...more });
/** As large as a photo may be: two whole pieces and most of a third. */
const LARGE = photo(1, FILE_LIMITS.photo - photo(1).length);
const FONT = woff2Of([0, 1, 2, 3, 4, 5, 6, 7, 10, 11]);
const ICON = cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>')!;

interface Options { list?: unknown; over?: (real: SharedFiles) => Pick<SharedFiles, 'view' | 'info' | 'piece'>; code?: { door: typeof door; shelf: typeof shelf } }
/** `list`: the files as the settings already had them; `over`: other files over the real ones; `code`: read again, with other limits. */
async function house({ list, over = (real) => real, code = { door, shelf } }: Options = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
  let now = 1_000_000;
  const kept: { list: string | undefined; key?: string } = { list: list === undefined ? undefined : JSON.stringify(list) };
  const files = code.shelf.createSharedFiles({
    load: () => (kept.list === undefined ? undefined : JSON.parse(kept.list)), save: (doc) => { kept.list = JSON.stringify(doc); },
    userdata: createUserdata({ folder, load: () => kept.key, save: (key) => { kept.key = key; }, random: randomBytes }),
    now: () => Date.now(), random: randomBytes, setTimeout: () => 0, clearTimeout: () => {},
  });
  expect(await files.ready()).toBe(true);
  let away = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String((away += 1)), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const one = code.door.createDoor({ pairing, documents: createDocuments({ layouts, looks, widgets, files }), files: over(files), now: () => now, boot: 'b-1' });
  const ask = (token: string | undefined, call: string, more: Record<string, unknown> = {}) => one.handle({ call, token, ...more });
  return {
    files, pairing, kept, ask, later: (ms: number) => { now += ms; },
    pair(role: 'use' | 'edit' = 'use'): { token: string; gone(): void } {
      const made = pairing.redeemAway(pairing.openAwayCode(role).code, 'Telefoon');
      if (!made.ok) throw new Error('not paired');
      return { token: made.token, gone: () => { pairing.remove(made.device.id); } };
    },
    async added(raw: unknown): Promise<SeenFile> {
      const answer = await files.add('laptop', raw);
      if ('no' in answer) throw new Error(`refused: ${answer.no}`);
      return answer.file;
    },
    /** All of the files as they are: the list, and every byte in the folder. */
    everything: () => [kept.list, readdirSync(join(folder, 'files')).sort().map((name) => [name, readFileSync(join(folder, 'files', name), 'base64')])],
  };
}

/** What a phone does: ask for piece after piece, and put them together. */
async function whole(ask: (more: Record<string, unknown>) => Promise<Record<string, unknown>>, part: FilePart = 'whole') {
  const parts: Buffer[] = [];
  let type: unknown;
  for (let n = 0, pieces = 1; n < pieces; n += 1) {
    const answer = await ask({ part, piece: n }) as { data: string; piece: number; pieces: number; type: string; total: number };
    expect(answer).toEqual({ data: expect.any(String), piece: n, pieces: expect.any(Number), type: expect.any(String), total: expect.any(Number) });
    ({ pieces, type } = answer);
    parts.push(Buffer.from(answer.data, 'base64'));
    if (n === pieces - 1) expect(Buffer.concat(parts).length).toBe(answer.total);
  }
  return { bytes: Buffer.concat(parts), type, pieces: parts.length };
}

test('a session says that there are files, and the number of the list', async () => {
  const h = await house();
  const { token } = h.pair();
  expect(await h.ask(token, 'session')).toMatchObject({ can: ['files', 'panel-full', 'pages'], revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0, files: 0 } });
  await h.added(sent('avondmeer', 1));
  expect(await h.ask(token, 'session')).toMatchObject({ revisions: { files: 1 } });
});

test('nothing without a pairing from outside, and nothing after it went', async () => {
  const h = await house();
  const { id } = await h.added(sent('avondmeer', 1));
  const home = h.pairing.redeem(h.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  const phone = h.pair();
  expect(await h.ask(phone.token, 'unpair')).toEqual({});
  for (const token of ['onzin', undefined, home.token, phone.token]) {
    for (const [call, more] of [['files', {}], ['file', { id, part: 'whole', piece: 0 }]] as const) expect([call, await h.ask(token, call, more)]).toEqual([call, { error: 'not-paired' }]);
  }
});

test('the list tells nothing of who added what, where it came from or what was thrown away, whatever the device may do', async () => {
  const h = await house();
  const { id } = await h.added(sent('avondmeer', 1, { small: base64(pngOf(48, 31)), light: LIGHT, colours: ['#112233'], from: 'package' }));
  await h.added(sent('weg', 2));
  await h.files.change([{ do: 'remove', name: 'weg' }]);
  const [use, edit] = [h.pair('use'), h.pair('edit')];
  const answer = await h.ask(use.token, 'files') as { view: FilesView };
  expect(Object.keys(answer)).toEqual(['view']);
  expect(answer.view).toMatchObject({ revision: 3, files: [{ id, name: 'avondmeer', colours: ['#112233'] }], trash: [], photos: 'whole', used: { files: 2 } });
  expect(answer.view.files).toHaveLength(1);
  expect(JSON.stringify(answer)).not.toMatch(/"(?:by|from|hash|seal|key|gone|why|unread)"|laptop|package|weg/);
  expect(await h.ask(edit.token, 'files')).toEqual(answer);
  // the shape of the shared documents says nothing of files
  for (const format of [SHARED_FORMAT, SHARED_FORMAT - 1, 'x']) expect(await h.ask(use.token, 'files', { format })).toEqual(answer);
});

test('a photo of a package that looks like an alarm says so here as well, and nothing of why', async () => {
  const h = await house();
  await h.added(sent('nacht', 1, { colours: ['#93000a'], from: 'package' }));
  await h.added(sent('eigen', 2, { colours: ['#93000a'] }));
  const { view } = await h.ask(h.pair('use').token, 'files') as { view: FilesView };
  expect(view.files.map(({ name, noTile, from }) => [name, noTile, from])).toEqual([['nacht', true, undefined], ['eigen', undefined, undefined]]);
});

test('the pieces make exactly the file, in the kind it is', async () => {
  const h = await house();
  const [large, font, icon] = [
    await h.added(sent('avondmeer', 1, { data: base64(LARGE), small: base64(pngOf(48, 31)), light: LIGHT })), await h.added({ name: 'letter', kind: 'font', data: base64(FONT) }), await h.added({ name: 'zon', kind: 'icon', data: base64(ICON) }),
  ];
  for (const { token } of [h.pair('use'), h.pair('edit')]) {
    const of = (id: string) => (more: Record<string, unknown>) => h.ask(token, 'file', { id, ...more });
    const photos = await whole(of(large.id));
    expect([photos.bytes.equals(LARGE), photos.type, photos.pieces]).toEqual([true, 'image/jpeg', 3]);
    // the small version can be another kind of picture
    expect(await whole(of(large.id), 'small')).toEqual({ bytes: Buffer.from(pngOf(48, 31)), type: 'image/png', pieces: 1 });
    expect(await of(large.id)({ part: 'light', piece: 0 })).toEqual({ light: LIGHT });
    expect(await whole(of(font.id))).toEqual({ bytes: Buffer.from(FONT), type: 'font/woff2', pieces: 1 });
    expect(await whole(of(icon.id))).toEqual({ bytes: Buffer.from(ICON), type: 'image/svg+xml', pieces: 1 });
  }
});

test('no answer is larger than the door says: not one with a whole piece, nor the list of as many files as there may be', async () => {
  const h = await house();
  const { token } = h.pair();
  const { id } = await h.added(sent('avondmeer', 1, { data: base64(LARGE) }));
  const answer = await h.ask(token, 'file', { id, part: 'whole', piece: 0 });
  expect(Buffer.from(answer['data'] as string, 'base64')).toHaveLength(FILE_LIMITS.piece);
  const length = JSON.stringify(answer).length;
  expect([length > 512 * 1024, length <= DOOR_LIMITS.file]).toEqual([true, true]);

  const hex = (n: number, size: number): string => n.toString(16).padStart(size, '0');
  const name = (n: number): string => `foto-${n}-`.padEnd(FILE_LIMITS.name, 'x');
  const lines = Array.from({ length: FILE_LIMITS.files }, (_, n) => ({
    id: hex(n, 32), name: name(n), aliases: Array.from({ length: FILE_LIMITS.aliases }, (_each, at) => name(1000 * (at + 1) + n)), kind: 'photo', type: 'image/jpeg', bytes: 100_000, small: 1000, light: true, width: 1920, height: 1080,
    colours: ['#112233', '#445566', '#778899', '#aabbcc'], average: '#123456', added: '2026-01-01T00:00:00.000Z', hash: hex(n, 64), seal: '01234567', by: 'f'.repeat(16), from: 'house',
  }));
  const full = await house({ list: { version: 1, revision: 9, files: lines, trash: [] } });
  const list = await full.ask(full.pair().token, 'files') as { view: FilesView };
  expect(list.view.files).toHaveLength(FILE_LIMITS.files);
  expect(JSON.stringify(list).length).toBeLessThan(DOOR_LIMITS.file);
});

test('what was thrown away, what is lost and what never was is not there; a question that cannot be read is no question', async () => {
  const h = await house({ over: (real) => ({ ...real, piece: async (id, part, n) => (id === real.view('use').files.find(({ name }) => name === 'stuk')?.id ? null : real.piece(id, part, n)) }) });
  const { token } = h.pair('edit');
  const thrown = await h.added(sent('weg', 2));
  await h.files.change([{ do: 'remove', name: 'weg' }]);
  const [{ id }, broken] = [await h.added(sent('avondmeer', 1, { data: base64(LARGE) })), await h.added(sent('stuk', 3))];
  const ask = (more: Record<string, unknown>) => h.ask(token, 'file', { id, part: 'whole', piece: 0, ...more });
  for (const more of [
    { id: thrown.id }, { id: 'a'.repeat(32) }, { id: '' }, { id: '..' }, { id: 'constructor' }, { id: id.toUpperCase() }, { id: broken.id }, { id: broken.id, piece: 1 }, { part: 'small' }, { part: 'light' }, { part: 'light', piece: 1 },
  ]) expect([more, await ask(more)]).toEqual([more, { error: 'none' }]);
  for (const more of [
    { piece: -1 }, { piece: 1.5 }, { piece: 3 }, { piece: 1e9 }, { piece: Number.NaN }, { piece: '0' }, { piece: undefined }, { piece: null }, { part: undefined }, { part: 'trash' }, { part: 'constructor' }, { id: 7 }, { id: undefined }, { id: [id] },
  ]) expect([more, await ask(more)]).toEqual([more, { error: 'bad' }]);
  expect(await ask({ piece: 2 })).toMatchObject({ piece: 2, pieces: 3 });
});

test('a device that is taken away while the hub reads gets nothing', async () => {
  let act = (): void => {};
  const h = await house({ over: (real) => ({ ...real, piece: async (...asked) => { const piece = await real.piece(...asked); act(); return piece; } }) });
  const { id } = await h.added(sent('avondmeer', 1));
  const phone = h.pair();
  act = phone.gone;
  expect(await h.ask(phone.token, 'file', { id, part: 'whole', piece: 0 })).toEqual({ error: 'not-paired' });
});

test('one device asks for so many pieces a minute, and all of them together for not much more; the rest goes on', async () => {
  expect(DOOR_RATE).toMatchObject({ files: 30, file: 180, fileAll: 360 });
  const h = await house();
  const { id } = await h.added(sent('avondmeer', 1));
  const [one, two, three] = [h.pair('edit'), h.pair(), h.pair()];
  const file = (token: string) => h.ask(token, 'file', { id, part: 'whole', piece: 0 });
  const fine = expect.objectContaining({ pieces: 1 });
  // a question that is refused for what it asks counts too
  expect(await h.ask(one.token, 'file', {})).toEqual({ error: 'bad' });
  for (let n = 1; n < DOOR_RATE.file; n += 1) expect(await file(one.token)).toEqual(fine);
  for (let n = 0; n < 50; n += 1) expect(await file(one.token)).toEqual({ error: 'busy' });
  expect(await h.ask(one.token, 'put-layouts', { format: SHARED_FORMAT, base: 0, layouts: {}, sectionSeeds: { 'type:lights': '#3b6939' } })).toMatchObject({ ok: true });
  expect(await h.ask(one.token, 'session')).toMatchObject({ can: ['files', 'panel-full', 'pages'] });
  expect(await h.ask(one.token, 'files')).toHaveProperty('view');
  // what the first one asked too much took nothing from the others
  for (let n = 0; n < DOOR_RATE.fileAll - DOOR_RATE.file; n += 1) expect(await file(two.token)).toEqual(fine);
  expect(await file(three.token)).toEqual({ error: 'busy' });
  h.later(60_001);
  for (const { token } of [one, two, three]) expect(await file(token)).toEqual(fine);
});

test('the list is asked for so often a minute, whoever else asks', async () => {
  const h = await house();
  const [one, two] = [h.pair(), h.pair()];
  for (let n = 0; n < DOOR_RATE.files; n += 1) expect(await h.ask(one.token, 'files')).toHaveProperty('view');
  expect(await h.ask(one.token, 'files')).toEqual({ error: 'busy' });
  expect(await h.ask(two.token, 'files')).toHaveProperty('view');
  expect(await h.ask(one.token, 'file', { id: 'x', part: 'whole', piece: 0 })).toEqual({ error: 'none' });
});

test('where away from home only gets the small version, a whole photo is too large; letters and drawings come whole', async () => {
  vi.resetModules();
  vi.doMock('../../src/files/limits', async (original) => ({ ...await original<typeof import('../../src/files/limits')>(), AWAY_PHOTOS: 'small' }));
  const h = await house({ code: { door: await import('../../src/home-server/door'), shelf: await import('../../src/home-server/files') } });
  const [picture, font, icon] = [await h.added(sent('avondmeer', 1, { small: base64(photo(2)), light: LIGHT })), await h.added({ name: 'letter', kind: 'font', data: base64(FONT) }), await h.added({ name: 'zon', kind: 'icon', data: base64(ICON) })];
  const { token } = h.pair();
  expect(await h.ask(token, 'files')).toMatchObject({ view: { photos: 'small' } });
  const of = (id: string) => (more: Record<string, unknown>) => h.ask(token, 'file', { id, ...more });
  expect(await of(picture.id)({ part: 'whole', piece: 0 })).toEqual({ error: 'too-big' });
  expect((await whole(of(picture.id), 'small')).bytes.equals(photo(2))).toBe(true);
  expect(await of(picture.id)({ part: 'light', piece: 0 })).toEqual({ light: LIGHT });
  expect([(await whole(of(font.id))).bytes.equals(FONT), (await whole(of(icon.id))).bytes.equals(Buffer.from(ICON))]).toEqual([true, true]);
});

test('no question changes anything of the files, not even of a device that may arrange', async () => {
  const h = await house();
  const { id } = await h.added(sent('avondmeer', 1, { small: base64(photo(2)), light: LIGHT }));
  await h.added(sent('weg', 3));
  await h.files.change([{ do: 'remove', name: 'weg' }]);
  const key = h.files.view('edit').trash[0]!.key;
  const before = h.everything();
  const ops = [{ do: 'rename', name: 'avondmeer', to: 'meer' }, { do: 'remove', name: 'avondmeer' }, { do: 'restore', key }, { do: 'forget', key }];
  const more = { id, part: 'whole', piece: 0, ...sent('nieuw', 5), replace: 'avondmeer', ops, format: SHARED_FORMAT, base: 0, layouts: {}, method: 'POST', files: [], trash: [], add: sent('nieuw', 5), change: ops, manage: ops, view: { files: [] } };
  // each of them alone too, as a change is all or nothing
  const asked = [more, ...ops.map((op) => ({ ...more, ops: [op], change: [op] }))];
  for (const call of [...DOOR_CALLS, 'files-ops', 'put-files', 'post-files', 'file-ops', 'add', 'change', 'add-file', 'POST /api/files']) {
    for (const role of ['edit', 'use'] as const) {
      const { token, gone } = h.pair(role);
      for (const question of asked) {
        await h.ask(token, call, question);
        // an own answer for each: what is looked at is not how many fit in a minute
        h.later(60_001);
      }
      gone();
    }
  }
  expect(h.everything()).toEqual(before);
});

test('files that fail are a no without a word of why', async () => {
  const h = await house({ over: (real) => ({ ...real, piece: async () => { throw new Error('avondmeer in /userdata'); } }) });
  const { id } = await h.added(sent('avondmeer', 1));
  expect(await h.ask(h.pair().token, 'file', { id, part: 'whole', piece: 0 })).toEqual({ error: 'bad' });
});
