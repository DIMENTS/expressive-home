import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import type { FilesNo, FilesView, SeenFile } from '../../src/files/types';
import { createButtons } from '../../src/home-server/buttons';
import { createSharedFiles, type SharedFiles } from '../../src/home-server/files';
import { createFlowKey } from '../../src/home-server/flow-key';
import { createHubLink } from '../../src/home-server/hub-link';
import { createNight } from '../../src/home-server/night';
import { createPairing } from '../../src/home-server/pairing';
import { createHomeServer } from '../../src/home-server/server';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createUserdata } from '../../src/home-server/userdata';
import { fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { cameraNote, exifSegment, jpegOf, pngOf, woff2Of } from '../helpers/file-bytes';
import { liveStream, received, socketsOf } from '../helpers/live-stream';
import { turn } from '../helpers/turn';
import { until } from '../helpers/until';

// The files of the house at home: every paired device sees and gets them, only one that may arrange adds and changes them,
// and nothing of a file goes on to a device that was taken away while it was sent.

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const act of cleanup.splice(0).reverse()) await act(); });

const sleep = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

const base64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64');
/** Another photo for every number; `length`: with so many bytes in its picture. */
const photo = (n: number, length = 0): Uint8Array => { const whole = jpegOf(100 + n, 100); return Buffer.concat([whole.subarray(0, -2), new Uint8Array(length).fill(5), whole.subarray(-2)]); };
const LIGHT = base64(Buffer.alloc(2 + 6 * 24 * 16, 9));
const sent = (name: string, n: number, more: Record<string, unknown> = {}) => ({ name, kind: 'photo', data: base64(photo(n)), ...more });
/** A photo of three pieces. */
const LARGE = photo(1, 2 * FILE_LIMITS.piece + 1000);

type Library = Pick<SharedFiles, 'view' | 'info' | 'piece' | 'add' | 'change' | 'revision' | 'subscribe'>;
interface Answer { status: number; headers: IncomingMessage['headers']; bytes: Buffer; body: Record<string, unknown>; whole: boolean }

/** `files`: another library over the real one; null: a hub without files. */
async function home(files: ((real: SharedFiles) => Library) | null = (real) => real) {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
  const clock = { now: 1_000_000 };
  const kept: { list?: string; key?: string } = {};
  const library = createSharedFiles({
    load: () => (kept.list === undefined ? undefined : JSON.parse(kept.list)), save: (doc) => { kept.list = JSON.stringify(doc); },
    userdata: createUserdata({ folder, load: () => kept.key, save: (key) => { kept.key = key; }, random: randomBytes }),
    now: () => Date.now(), random: randomBytes, setTimeout: () => 0, clearTimeout: () => {},
  });
  expect(await library.ready()).toBe(true);
  const hub = createHubLink({ createClient: async () => fakeHub(), setTimeout: () => 0, clearTimeout: () => {}, now: () => 0 });
  let codes = 100_000;
  let away = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => Date.now(), token: () => randomBytes(32).toString('base64url'),
    code: () => String((codes += 1)), awayCode: () => String((away += 1)), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const said: string[] = [];
  let ping = (): void => {};
  const server = createHomeServer({
    pairing, hub, ...(files ? { files: files(library) } : {}),
    layouts: createSharedLayouts({ load: () => undefined, save: () => {} }), looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }),
    night: createNight({ load: () => undefined, save: () => {}, now: () => 0 }), flowKey: createFlowKey({ load: () => undefined, save: () => {}, request: async () => ({ status: 200, body: {} }) }),
    buttons: createButtons({ load: () => undefined, save: () => {}, card: null, flows: () => [], setTimeout: () => 0, clearTimeout: () => {}, now: () => 0 }),
    build: () => 'abc', homeyId: () => HOMEY_ID, setInterval: (fn) => { ping = fn; return 0; }, clearInterval: () => {}, file: async () => null, now: () => clock.now, log: (text) => { said.push(text); },
  });
  cleanup.push(() => server.close());
  const sockets = socketsOf(server.server);
  await new Promise<void>((done) => { server.server.listen(0, '127.0.0.1', done); });
  const { port } = server.server.address() as AddressInfo;
  const host = `127.0.0.1:${port}`;

  /** A question as a page of the server sends it; `headers` over that. What is sent, and the answer once it begins. */
  function open(method: string, path: string, headers: Record<string, string> = {}): { sending: ClientRequest; answer: Promise<IncomingMessage> } {
    const sending = httpRequest({ host: '127.0.0.1', port, method, path, headers: { host, ...(method === 'GET' ? {} : { origin: `http://${host}`, 'content-type': 'application/json' }), ...headers } });
    const answer = new Promise<IncomingMessage>((done, fail) => { sending.on('response', done); sending.on('error', fail); });
    // whoever does not wait for it went away itself
    answer.catch(() => {});
    return { sending, answer };
  }
  /** All that comes of an answer, also when it is cut off. */
  async function read(response: IncomingMessage): Promise<Answer> {
    const parts: Buffer[] = [];
    response.on('data', (part: Buffer) => { parts.push(part); });
    response.on('error', () => {});
    await new Promise<void>((done) => { response.on('close', done); });
    const bytes = Buffer.concat(parts);
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>; } catch { /* no JSON */ }
    return { status: response.statusCode!, headers: response.headers, bytes, body, whole: response.complete };
  }
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const { sending, answer } = open(method, path, headers);
    sending.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    return read(await answer);
  }
  /** A device of this house, with what it asks. */
  function device(role: 'use' | 'edit') {
    const made = pairing.redeem(pairing.newCode(role).code, 'Tablet');
    if (!made.ok) throw new Error('not paired');
    const cookie = `mh_device=${made.token}`;
    return {
      id: made.device.id, cookie, gone: () => { pairing.remove(made.device.id); },
      as: (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => call(method, path, body, { cookie, ...headers }),
      open: (method: string, path: string) => open(method, path, { cookie }),
    };
  }
  const listen = (cookie: string) => liveStream(server.server, cookie);
  async function added(raw: unknown): Promise<SeenFile> {
    const answer = await library.add('laptop', raw);
    if ('no' in answer) throw new Error(`refused: ${answer.no}`);
    return answer.file;
  }
  return { library, kept, folder, pairing, server, sockets, said, clock, host, call, read, device, listen, added, ping: () => ping(), onDisk: () => readdirSync(join(folder, 'files')).sort() };
}

describe('who may do what', () => {
  test('every paired device sees the files and gets them; only one that may arrange adds and changes', async () => {
    const h = await home();
    const [edit, use] = [h.device('edit'), h.device('use')];
    const add = await edit.as('POST', '/api/files', sent('avondmeer', 1, { small: base64(pngOf(48, 31)), light: LIGHT, colours: ['#112233'], average: '#445566' }));
    expect(add.status).toBe(200);
    expect(add.body).toEqual({ file: h.library.view('edit').files[0], same: false, revision: 1 });
    const { id } = add.body['file'] as SeenFile;
    expect(add.body['file']).toMatchObject({ name: 'avondmeer', by: edit.id, from: 'house', width: 101, colours: ['#112233'] });
    expect((await edit.as('POST', '/api/files', sent('avondmeer', 1))).body).toMatchObject({ file: { id }, same: true, revision: 1 });

    for (const one of [edit, use]) {
      expect([(await one.as('GET', '/api/files')).status, (await one.as('GET', `/api/file/${id}`)).bytes.equals(photo(1))]).toEqual([200, true]);
    }
    expect((await edit.as('GET', '/api/files')).body).toEqual({ ...h.library.view('edit') });
    expect((await use.as('GET', '/api/files')).body).toEqual({ ...h.library.view('use') });

    for (const [path, body] of [['/api/files', sent('ander', 2)], ['/api/files-ops', { ops: [{ do: 'remove', name: 'avondmeer' }] }]] as const) {
      const no = await use.as('POST', path, body);
      expect([path, no.status, no.body]).toEqual([path, 403, { error: 'use-only' }]);
    }
    expect(h.library.view('edit')).toMatchObject({ revision: 1, files: [{ name: 'avondmeer' }], trash: [] });
    const renamed = await edit.as('POST', '/api/files-ops', { ops: [{ do: 'rename', name: 'avondmeer', to: 'meer' }] });
    expect([renamed.status, renamed.body]).toEqual([200, { revision: 2 }]);
    expect(h.library.view('use').files).toMatchObject([{ id, name: 'meer', aliases: ['avondmeer'] }]);
  });

  test('without a pairing of home there is nothing, also not with one from outside', async () => {
    const h = await home();
    const { id } = await h.added(sent('avondmeer', 1, { small: base64(photo(2)) }));
    const phone = h.pairing.redeemAway(h.pairing.openAwayCode('edit').code, 'Telefoon');
    if (!phone.ok) throw new Error('not paired');
    const before = h.kept.list;
    for (const cookie of ['', 'mh_device=nonsense', `mh_device=${phone.token}`]) {
      for (const [method, path, body] of [
        ['GET', '/api/files'], ['GET', `/api/file/${id}`], ['GET', `/api/file/${id}?size=small`], ['GET', `/api/file/${id}?part=light`], ['GET', '/api/file/nothing'],
        ['POST', '/api/files', sent('ander', 2)], ['POST', '/api/files-ops', { ops: [{ do: 'remove', name: 'avondmeer' }] }],
      ] as const) {
        const answer = await h.call(method, path, body, { cookie, 'if-none-match': `"${id}-whole"` });
        expect([path, answer.status, answer.body, answer.headers['cache-control']]).toEqual([path, 401, { error: 'not-paired' }, 'no-store']);
      }
    }
    expect(h.kept.list).toBe(before);
  });

  test('a device that only uses the dashboard hears nothing of who added a file, nor of what was thrown away', async () => {
    const h = await home();
    const [edit, use] = [h.device('edit'), h.device('use')];
    const away = await h.added(sent('weg', 1, { small: base64(photo(2)), light: LIGHT }));
    await h.added(sent('avondmeer', 3));
    await edit.as('POST', '/api/files-ops', { ops: [{ do: 'remove', name: 'weg' }] });
    const seen = (await use.as('GET', '/api/files')).body as unknown as FilesView;
    expect(seen.files.map(({ name }) => name)).toEqual(['avondmeer']);
    expect(seen.trash).toEqual([]);
    expect(JSON.stringify(seen)).not.toMatch(/"(?:by|from|hash|seal|key)"|laptop/);
    // whoever may put it back sees what it was
    for (const query of ['', '?size=small', '?part=light']) {
      expect([query, (await edit.as('GET', `/api/file/${away.id}${query}`)).status, (await use.as('GET', `/api/file/${away.id}${query}`)).status]).toEqual([query, 200, 404]);
    }
    h.pairing.setRole(edit.id, 'use');
    expect((await edit.as('GET', `/api/file/${away.id}`)).status).toBe(404);
  });

  test('a hub without files has none of it, and says nothing of them', async () => {
    const h = await home(null);
    const edit = h.device('edit');
    for (const [method, path, body] of [['GET', '/api/files'], ['GET', `/api/file/${'a'.repeat(32)}`], ['POST', '/api/files', sent('avondmeer', 1)], ['POST', '/api/files-ops', { ops: [] }]] as const) {
      const answer = await edit.as(method, path, body);
      expect([path, answer.status, answer.body]).toEqual([path, 404, { error: 'none' }]);
    }
    expect((await h.listen(edit.cookie)).events[0]![1]).not.toHaveProperty('files');
  });
});

describe('the contents', () => {
  test('come whole, in the kind they are, to look at in a page and never to open as one', async () => {
    const h = await home();
    const { as } = h.device('use');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>';
    const { cleanSvg } = await import('../../src/files/svg-clean');
    const icon = cleanSvg(svg)!;
    const font = woff2Of([0, 1, 2, 3, 4, 5, 6, 7, 10, 11]);
    const [large, letter, drawn] = [
      await h.added(sent('avondmeer', 1, { data: base64(LARGE), small: base64(pngOf(48, 31)), light: LIGHT })),
      await h.added({ name: 'letter', kind: 'font', data: base64(font) }), await h.added({ name: 'zon', kind: 'icon', data: base64(icon) }),
    ];
    const headers = {
      'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'",
      'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'x-frame-options': 'DENY',
    };
    for (const [path, type, etag, bytes] of [
      [`${large.id}`, 'image/jpeg', `"${large.id}-whole"`, LARGE],
      [`${large.id}?size=whole`, 'image/jpeg', `"${large.id}-whole"`, LARGE],
      // the small version of a photo can be another kind of picture
      [`${large.id}?size=small`, 'image/png', `"${large.id}-small"`, pngOf(48, 31)],
      [`${large.id}?part=light`, 'application/json; charset=utf-8', `"${large.id}-light"`, Buffer.from(JSON.stringify({ light: LIGHT }))],
      [`${letter.id}`, 'font/woff2', `"${letter.id}-whole"`, font],
      [`${drawn.id}`, 'image/svg+xml', `"${drawn.id}-whole"`, Buffer.from(icon)],
    ] as const) {
      const answer = await as('GET', `/api/file/${path}`);
      expect([path, answer.status, answer.whole, answer.bytes.equals(bytes)]).toEqual([path, 200, true, true]);
      expect(answer.headers).toMatchObject({ ...headers, 'content-type': type, 'content-length': String(bytes.length), etag });
    }
  });

  test('a photo comes without the place and the camera that were in it', async () => {
    const h = await home();
    const { as } = h.device('edit');
    const noted = jpegOf(300, 200, { before: [exifSegment(cameraNote(1))] });
    expect(Buffer.from(noted).includes('GPS 52.1')).toBe(true);
    const { file } = (await as('POST', '/api/files', { name: 'avondmeer', kind: 'photo', data: base64(noted) })).body as { file: SeenFile };
    const answer = await as('GET', `/api/file/${file.id}`);
    expect([answer.status, answer.bytes.includes('GPS'), answer.bytes.includes('Exif')]).toEqual([200, false, false]);
  });

  test('a browser that has it is told so, without reading it; not one that was taken away', async () => {
    const pieces = vi.fn();
    const h = await home((real) => ({ ...real, piece: (...asked) => { pieces(...asked); return real.piece(...asked); } }));
    const { id } = await h.added(sent('avondmeer', 1, { small: base64(photo(2)) }));
    const use = h.device('use');
    for (const has of [`"${id}-whole"`, `W/"${id}-whole"`, `"ander", "${id}-whole"`]) {
      const answer = await use.as('GET', `/api/file/${id}`, undefined, { 'if-none-match': has });
      expect([has, answer.status, answer.bytes.length, answer.headers.etag, answer.headers['cache-control']]).toEqual([has, 304, 0, `"${id}-whole"`, 'private, max-age=86400']);
    }
    expect(pieces).not.toHaveBeenCalled();
    expect((await use.as('GET', `/api/file/${id}?size=small`, undefined, { 'if-none-match': `"${id}-whole"` })).status).toBe(200);
    await h.library.change([{ do: 'remove', name: 'avondmeer' }]);
    expect((await use.as('GET', `/api/file/${id}`, undefined, { 'if-none-match': `"${id}-whole"` })).status).toBe(404);
  });

  test('a number that is none, a part that is not there and contents that are lost are not found', async () => {
    const h = await home();
    const { as } = h.device('edit');
    const { id } = await h.added(sent('avondmeer', 1));
    for (const path of [id.toUpperCase(), id.slice(1), `${id}0`, `${id}/`, `../file/${id}`, '..', '%2e%2e', '', 'constructor', `${id}?size=small`, `${id}?part=light`]) {
      const answer = await as('GET', `/api/file/${path}`);
      expect([path, answer.status, answer.body, answer.headers['cache-control']]).toEqual([path, 404, { error: 'gone' }, 'no-store']);
    }
    // never something else than was asked
    for (const query of ['size=big', 'part=whole', 'part=', 'size=']) expect([query, (await as('GET', `/api/file/${id}?${query}`)).status]).toEqual([query, 400]);
    for (const method of ['HEAD', 'POST', 'DELETE']) expect([method, (await as(method, `/api/file/${id}`, method === 'POST' ? {} : undefined)).status]).toEqual([method, 405]);
    rmSync(join(h.folder, 'files', id));
    expect((await as('GET', `/api/file/${id}`)).status).toBe(404);
  });

  test('another site gets nothing, and nothing is opened as a page; a browser that says neither gets it', async () => {
    const h = await home();
    const { as } = h.device('edit');
    const { id } = await h.added(sent('avondmeer', 1));
    const asked = async (headers: Record<string, string>) => { const { status, body } = await as('GET', `/api/file/${id}`, undefined, headers); return [headers, status, body['error']]; };
    for (const site of ['cross-site', 'same-site', 'none']) expect(await asked({ 'sec-fetch-site': site })).toEqual([{ 'sec-fetch-site': site }, 403, 'fetch-site']);
    for (const dest of ['document', 'iframe', 'frame', 'object', 'embed']) {
      const headers = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': dest };
      expect(await asked(headers)).toEqual([headers, 403, 'fetch-dest']);
    }
    // a picture of a mask is asked for with cors, and its dest is that of a picture all the same
    for (const headers of [{}, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'cors' }, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'empty' }] as Record<string, string>[]) {
      expect(await asked(headers)).toEqual([headers, 200, undefined]);
    }
  });
});

describe('while a file is sent', () => {
  /** A house whose library does something at every piece that is asked for. */
  async function watched(at: (n: number) => void) {
    const asked: number[] = [];
    const h = await home((real) => ({ ...real, piece: async (id, part, n) => { const piece = await real.piece(id, part, n); asked.push(n); at(n); return piece; } }));
    const { id } = await h.added(sent('avondmeer', 1, { data: base64(LARGE) }));
    return { ...h, id, asked };
  }

  test('a device that is taken away gets no next piece', async () => {
    const act: { at: number; do: () => void } = { at: 1, do: () => {} };
    const h = await watched((n) => { if (n === act.at) act.do(); });
    const one = h.device('use');
    act.do = one.gone;
    const cut = await one.as('GET', `/api/file/${h.id}`);
    expect([cut.status, cut.whole, h.asked]).toEqual([200, false, [0, 1]]);
    expect(cut.bytes.length).toBeLessThanOrEqual(FILE_LIMITS.piece);
    // before the first piece went out it is told
    const other = h.device('use');
    Object.assign(act, { at: 0, do: other.gone });
    const told = await other.as('GET', `/api/file/${h.id}`);
    expect([told.status, told.body]).toEqual([401, { error: 'not-paired' }]);
  });

  test('what was thrown away does not go on to a device that may no longer arrange', async () => {
    let act = (): void => {};
    const h = await watched((n) => { if (n === 1) act(); });
    const { as, id } = h.device('edit');
    await h.library.change([{ do: 'remove', name: 'avondmeer' }]);
    act = () => { h.pairing.setRole(id, 'use'); };
    const cut = await as('GET', `/api/file/${h.id}`);
    expect([cut.status, cut.whole, h.asked]).toEqual([200, false, [0, 1]]);
  });

  test('contents that cannot be read to their end are never a whole answer', async () => {
    const h = await home((real) => ({ ...real, piece: async (id, part, n) => (n === 2 ? null : real.piece(id, part, n)) }));
    const { id } = await h.added(sent('avondmeer', 1, { data: base64(LARGE) }));
    const cut = await h.device('use').as('GET', `/api/file/${id}`);
    expect([cut.status, cut.whole, cut.headers['content-length']]).toEqual([200, false, String(LARGE.length)]);
  });

  /** A house with a file of very many pieces; `held`: the most that waited in the server when a next piece was read. */
  async function endless() {
    const PIECES = 64;
    const piece = Buffer.alloc(FILE_LIMITS.piece, 7);
    const state = { asked: 0, held: 0 };
    let sockets: Socket[] = [];
    const h = await home((real) => ({ ...real, piece: async (_id, _part, n) => {
      state.asked = n + 1;
      state.held = Math.max(state.held, ...sockets.map((socket) => socket.writableLength));
      return { bytes: piece, pieces: PIECES, total: PIECES * piece.length };
    } }));
    sockets = h.sockets;
    const { id } = await h.added(sent('avondmeer', 1));
    const { sending, answer } = h.device('use').open('GET', `/api/file/${id}`);
    sending.end();
    const response = await answer;
    /** Until no more pieces are read, though the browser took nothing yet; with turns in which what the connection still took is seen. */
    async function stuck(): Promise<void> {
      let before = -1;
      while (before !== state.asked) { before = state.asked; await sleep(100); await turn(); await turn(); }
    }
    await stuck();
    return { ...h, state, response, PIECES, stuck, waiting: () => Math.max(...h.sockets.map((socket) => socket.writableLength)) };
  }

  test('one that reads slowly holds at most two pieces in memory, and gets all of it in the end', async () => {
    const h = await endless();
    expect(h.state.asked).toBeLessThan(h.PIECES);
    expect(h.waiting()).toBeLessThanOrEqual(2 * FILE_LIMITS.piece);
    const { bytes, whole } = await h.read(h.response);
    expect([whole, bytes.length, h.state.asked]).toEqual([true, h.PIECES * FILE_LIMITS.piece, h.PIECES]);
    // the piece that was read then comes on top of what still waited
    expect(h.state.held + FILE_LIMITS.piece).toBeLessThanOrEqual(2 * FILE_LIMITS.piece);
  });

  test('nothing more is read for a browser that went away', async () => {
    const h = await endless();
    const { asked } = h.state;
    h.response.on('error', () => {}).destroy();
    await until('the server hears of it', () => h.sockets.every((socket) => socket.destroyed));
    await h.stuck();
    expect(h.state.asked).toBeLessThanOrEqual(asked + 1);
    expect(h.said).toEqual([]);
  });
});

describe('adding and changing', () => {
  /** Half of a question, so that something can happen before the rest. */
  async function half({ sockets }: { sockets: Socket[] }, one: { open(method: string, path: string): { sending: ClientRequest; answer: Promise<IncomingMessage> } }, path: string, body: unknown) {
    const text = JSON.stringify(body);
    const { sending, answer } = one.open('POST', path);
    sending.write(text.slice(0, 20));
    await received(sockets, sending);
    return { sending, answer, rest: () => { sending.end(text.slice(20)); return answer; } };
  }

  test('only a page of the server itself, with JSON that is not too large', async () => {
    const h = await home();
    const { as } = h.device('edit');
    for (const path of ['/api/files', '/api/files-ops']) {
      for (const origin of ['http://evil.example', 'null', `https://${h.host}`]) {
        const answer = await as('POST', path, sent('avondmeer', 1), { origin });
        expect([path, origin, answer.status, answer.body]).toEqual([path, origin, 403, { error: 'origin' }]);
      }
      expect([path, (await as('POST', path, '{}', { 'content-type': 'text/plain' })).status]).toEqual([path, 415]);
      expect([path, (await as('POST', path, '[]')).status]).toEqual([path, 400]);
      const large = await as('POST', path, { ...sent('avondmeer', 1), more: 'x'.repeat(3 * 1024 * 1024) });
      expect([path, large.status, large.body]).toEqual([path, 413, { error: 'too-big' }]);
    }
    expect(h.kept).toEqual({});
    // what is as large as a font may be comes in, and is looked at
    expect((await as('POST', '/api/files', { name: 'letter', kind: 'font', data: base64(new Uint8Array(FILE_LIMITS.font)) })).body).toEqual({ error: 'kind' });
    // and so do as many changes as one question may hold
    const long = 'x'.repeat(FILE_LIMITS.name);
    expect((await as('POST', '/api/files-ops', { ops: Array.from({ length: 500 }, () => ({ do: 'drop-alias', name: long, alias: long })) })).body).toEqual({ error: 'gone' });
  });

  test.each<[FilesNo, number]>([
    ['bad', 400], ['gone', 404], ['name', 409], ['aliases', 409], ['full', 413], ['count', 413], ['disk', 413], ['too-big', 413], ['kind', 415],
  ])('a no says why: %s', async (no, status) => {
    const h = await home((real) => ({ ...real, add: async () => ({ no }), change: async () => ({ no }) }));
    const { as } = h.device('edit');
    for (const path of ['/api/files', '/api/files-ops']) {
      const answer = await as('POST', path, { ops: [] });
      expect([path, answer.status, answer.body]).toEqual([path, status, { error: no }]);
    }
  });

  test('what the library itself says no to is told, and nothing is kept', async () => {
    const h = await home();
    const { as } = h.device('edit');
    for (const [body, status, error] of [
      [{}, 400, 'bad'], [sent('Avondmeer', 1), 400, 'bad'], [sent('avondmeer', 1, { data: base64(photo(1, FILE_LIMITS.photo)) }), 413, 'too-big'], [sent('avondmeer', 1, { kind: 'font' }), 415, 'kind'],
    ] as const) {
      const answer = await as('POST', '/api/files', body);
      expect([answer.status, answer.body]).toEqual([status, { error }]);
    }
    for (const [ops, status, error] of [[undefined, 400, 'bad'], [[{ do: 'remove', name: 'avondmeer' }], 404, 'gone']] as const) {
      const answer = await as('POST', '/api/files-ops', { ops });
      expect([answer.status, answer.body]).toEqual([status, { error }]);
    }
    expect([h.kept, h.onDisk()]).toEqual([{}, []]);
  });

  test('a device that lost its right, or was taken away, while it was sending changes nothing', async () => {
    const h = await home();
    await h.added(sent('avondmeer', 1));
    const before = [h.kept.list, h.onDisk()];
    for (const [path, body] of [['/api/files', sent('ander', 2)], ['/api/files-ops', { ops: [{ do: 'remove', name: 'avondmeer' }] }]] as const) {
      const one = h.device('edit');
      const lost = await half(h, one, path, body);
      h.pairing.setRole(one.id, 'use');
      const refused = await h.read(await lost.rest());
      expect([path, refused.status, refused.body]).toEqual([path, 403, { error: 'use-only' }]);
      const other = h.device('edit');
      const gone = await half(h, other, path, body);
      other.gone();
      expect([path, (await h.read(await gone.rest())).status]).toEqual([path, 401]);
    }
    expect([h.kept.list, h.onDisk()]).toEqual(before);
  });

  test('a device adds sixty times a minute, right or wrong; another one is not held up, and neither is changing', async () => {
    const h = await home();
    const [one, other] = [h.device('edit'), h.device('edit')];
    expect((await one.as('POST', '/api/files', sent('avondmeer', 1))).status).toBe(200);
    for (let n = 1; n < FILE_LIMITS.addsPerMinute; n += 1) expect((await one.as('POST', '/api/files', {})).status).toBe(400);
    const often = await one.as('POST', '/api/files', sent('ander', 2));
    expect([often.status, often.body]).toEqual([429, { error: 'too-many' }]);
    expect(h.library.view('edit').files).toHaveLength(1);
    expect((await one.as('POST', '/api/files-ops', { ops: [{ do: 'rename', name: 'avondmeer', to: 'meer' }] })).status).toBe(200);
    expect((await other.as('POST', '/api/files', sent('ander', 2))).status).toBe(200);
    h.clock.now += 60_000;
    expect((await one.as('POST', '/api/files', sent('derde', 3))).status).toBe(200);
  });

  test('two are taken in at once; a third hears that it is busy, which does not count, until one is done or gone', async () => {
    const h = await home();
    // who may not add is told at once, and takes up no place
    const use = h.device('use');
    for (const waiting of [await half(h, use, '/api/files', sent('een', 1)), await half(h, use, '/api/files', sent('een', 1))]) {
      expect((await waiting.answer).statusCode).toBe(403);
      waiting.sending.destroy();
    }
    const { as, open } = h.device('edit');
    const [first, second] = [await half(h, { open }, '/api/files', sent('een', 1)), await half(h, { open }, '/api/files', sent('twee', 2))];
    for (let n = 0; n < FILE_LIMITS.addsPerMinute; n += 1) {
      const busy = await as('POST', '/api/files', sent('drie', 3));
      expect([busy.status, busy.body]).toEqual([503, { error: 'busy' }]);
    }
    // changing goes on, and so does looking
    expect((await as('POST', '/api/files-ops', { ops: [] })).status).toBe(200);
    expect((await first.rest()).statusCode).toBe(200);
    expect((await as('POST', '/api/files', sent('drie', 3))).status).toBe(200);
    second.sending.destroy();
    const third = await half(h, { open }, '/api/files', sent('vier', 4));
    expect((await as('POST', '/api/files', sent('vijf', 5))).status).toBe(200);
    expect((await third.rest()).statusCode).toBe(200);
    expect(h.library.view('edit').files.map(({ name }) => name)).toEqual(['een', 'drie', 'vijf', 'vier']);
  });

  test('one of which nothing comes any more gives its place back; one that only comes slowly keeps it', async () => {
    const h = await home();
    const [phone, laptop] = [h.device('edit'), h.device('edit')];
    const [silent, slow] = [await half(h, phone, '/api/files', sent('twee', 1)), await half(h, phone, '/api/files', sent('een', 2))];
    h.ping();
    expect((await laptop.as('POST', '/api/files', sent('drie', 3))).body).toEqual({ error: 'busy' });
    // it stopped after a name of a value, where JSON may have a space
    const line = h.sockets.find(({ remotePort }) => remotePort === slow.sending.socket!.localPort)!;
    const before = line.bytesRead;
    slow.sending.write(' ');
    await until('the space comes in', () => line.bytesRead > before);
    h.ping();
    expect((await laptop.as('POST', '/api/files', sent('drie', 3))).status).toBe(200);
    const told = await h.read(await silent.answer);
    expect([told.status, told.body, told.headers.connection]).toEqual([503, { error: 'busy' }, 'close']);
    expect((await slow.rest()).statusCode).toBe(200);
    expect(h.library.view('edit').files.map(({ name }) => name)).toEqual(['drie', 'een']);
    // both places are there again, and none more
    const [first, second] = [await half(h, laptop, '/api/files', sent('vier', 4)), await half(h, laptop, '/api/files', sent('vijf', 5))];
    expect((await laptop.as('POST', '/api/files', sent('zes', 6))).status).toBe(503);
    expect([(await first.rest()).statusCode, (await second.rest()).statusCode]).toEqual([200, 200]);
  });

  test('one that is taken away gives its places back at once, and hears why', async () => {
    const h = await home();
    const [phone, laptop] = [h.device('edit'), h.device('edit')];
    const sending = [await half(h, phone, '/api/files', sent('een', 1)), await half(h, phone, '/api/files', sent('twee', 2))];
    expect((await laptop.as('POST', '/api/files', sent('drie', 3))).status).toBe(503);
    phone.gone();
    expect((await laptop.as('POST', '/api/files', sent('drie', 3))).status).toBe(200);
    for (const { answer } of sending) {
      const told = await h.read(await answer);
      expect([told.status, told.body, told.headers.connection]).toEqual([401, { error: 'not-paired' }, 'close']);
    }
    expect(h.library.view('edit').files.map(({ name }) => name)).toEqual(['drie']);
  });

  test('a file that came whole is not given up while the hub still writes it', async () => {
    const writing: (() => void)[] = [];
    const h = await home((real) => ({ ...real, add: async (...asked) => { await new Promise<void>((done) => { writing.push(done); }); return real.add(...asked); } }));
    const answer = h.device('edit').as('POST', '/api/files', sent('avondmeer', 1));
    await until('all of it came', () => writing.length > 0);
    h.ping();
    h.ping();
    writing[0]!();
    expect((await answer).status).toBe(200);
  });
});

test('every page hears which start of the app it is, so that it can tell when the files were looked at anew', async () => {
  const boots = async (): Promise<unknown[]> => {
    const h = await home();
    const heard = [await h.listen(h.device('edit').cookie), await h.listen(h.device('use').cookie)];
    return heard.map(({ events }) => (events[0]![1] as { boot?: unknown }).boot);
  };
  const [first, second] = [await boots(), await boots()];
  expect(first[0]).toEqual(expect.stringMatching(/^[0-9a-f]{12}$/));
  expect(first[1]).toBe(first[0]);
  expect(second[1]).toBe(second[0]);
  expect(second[0]).not.toBe(first[0]);
});

test('a page hears the number of the list when it comes, and of every change after that', async () => {
  let listening = 0;
  const h = await home((real) => ({ ...real, subscribe: (listener) => { const stop = real.subscribe(listener); listening += 1; return () => { listening -= 1; stop(); }; } }));
  await h.added(sent('avondmeer', 1));
  const [edit, use] = [h.device('edit'), h.device('use')];
  const [one, two] = [await h.listen(edit.cookie), await h.listen(use.cookie)];
  for (const { events } of [one, two]) expect(events[0]).toEqual(['hello', expect.objectContaining({ files: 1 })]);
  await edit.as('POST', '/api/files', sent('ander', 2));
  await edit.as('POST', '/api/files-ops', { ops: [{ do: 'remove', name: 'ander' }] });
  // nothing changed, so there is no news
  await edit.as('POST', '/api/files-ops', { ops: [] });
  await Promise.all([one.arrived(), two.arrived()]);
  for (const { events } of [one, two]) expect(events.slice(1)).toEqual([['files', { revision: 2 }], ['files', { revision: 3 }]]);
  // it stops with the server
  expect(listening).toBe(1);
  await h.server.close();
  expect(listening).toBe(0);
});
