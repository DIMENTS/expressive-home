import type { CalendarsRead } from '../../src/home-server/calendars';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { createButtons } from '../../src/home-server/buttons';
import { createFlowKey } from '../../src/home-server/flow-key';
import { createHubLink } from '../../src/home-server/hub-link';
import { createNight } from '../../src/home-server/night';
import { createPairing } from '../../src/home-server/pairing';
import { catchUp, createHomeServer, filePath, isLocalAddress, isLocalHost, NEWS_LAG, writeNews } from '../../src/home-server/server';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { filesOf } from '../../src/home-server';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { parseWidgetFile } from '../../src/widgets/widget-file';
import { createAppWidgets } from '../../src/home-server/app-widgets';
import type { HomeServerDeps } from '../../src/home-server/server';
import { board, hubLayout, overview, ownSection, tileLayout } from '../helpers/layout';
import { templateShelves } from '../helpers/template-shelves';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID } from '../../src/layout/types';
import { placedAppWidgets } from '../../src/home-server/app-live';
import { camperSnapshot, fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { missingFeatures, missingWidgetRights, WIDGET_SCOPES } from '../../src/homey/permissions';
import { liveStream, received, socketsOf } from '../helpers/live-stream';
import { turn } from '../helpers/turn';
import { until } from '../helpers/until';

const open: { close(): Promise<void> }[] = [];
afterEach(async () => { for (const server of open.splice(0)) await server.close(); });

async function setup(scopes?: string[] | Partial<HomeServerDeps>, more: Partial<HomeServerDeps> = {}) {
  if (scopes !== undefined && !Array.isArray(scopes)) return setup(undefined, scopes);
  const hub = fakeHub(scopes ? { ...camperSnapshot(), scopes } : undefined);
  const clock = { now: 0 };
  const link = createHubLink({ createClient: async () => hub, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), now: () => clock.now });
  const pairing = createPairing({ load: () => [], save: () => {}, now: () => Date.now(), token: () => randomBytes(32).toString('base64url'), code: () => '123456', fingerprint: (t) => createHash('sha256').update(t).digest('hex') });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const nightClock = { now: 0 };
  const night = createNight({ load: () => undefined, save: () => {}, now: () => nightClock.now });
  const asked: string[] = [];
  const said: string[] = [];
  const hubSays = { status: 200 };
  const flowKey = createFlowKey({
    load: () => undefined, save: () => {},
    request: async (method, path) => {
      asked.push(`${method} ${path}`);
      return { status: hubSays.status, body: { scopes: ['homey.flow.start'] } };
    },
  });
  const card = { values: [] as string[], update: (): void => {}, trigger: vi.fn(async (_tokens: unknown, _state: unknown): Promise<unknown> => undefined) };
  const buttons = createButtons({
    load: () => undefined, save: () => {}, flows: () => link.snapshot()?.flows ?? [], pressTimeout: 60, now: () => clock.now, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    card: { getArgumentValues: async () => card.values.map((button) => ({ button })), on: (_event, listener) => { card.update = listener; }, registerRunListener: () => {}, trigger: card.trigger },
  });
  let ping: () => void = () => {};
  const server = createHomeServer({
    ...more,
    log: (line) => said.push(line), pairing, layouts, looks, widgets, night, flowKey, buttons, build: () => 'abc', hub: link, homeyId: () => HOMEY_ID, setInterval: (fn) => { ping = fn; return 0; }, clearInterval: () => {},
    file: more.file ?? (async (path) => (path === '/index.html' || path === '/widget-frame.html' ? { body: new TextEncoder().encode('<mh-app></mh-app>'), type: 'text/html; charset=utf-8' } : null)),
  });
  open.push(server);
  const sockets = socketsOf(server.server);
  await new Promise<void>((done) => { server.server.listen(0, '127.0.0.1', () => done()); });
  const { port } = server.server.address() as AddressInfo;
  const host = `127.0.0.1:${port}`;
  link.start();
  // nothing in that goes over a connection: it was read by the next turn, or it never will be, and then no test waits for it
  await turn();
  expect(link.snapshot(), 'the hub was read').not.toBeNull();

  /** A request as a browser sends it from a page of the server; `headers` over that. */
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await new Promise<IncomingMessage>((done, fail) => {
      const sent = httpRequest({ host: '127.0.0.1', port, method, path, headers: { host, ...(method === 'GET' ? {} : { origin: `http://${host}`, 'content-type': 'application/json' }), ...headers } }, done);
      sent.on('error', fail);
      sent.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    });
    const parts: Buffer[] = [];
    for await (const part of response) parts.push(part as Buffer);
    const text = Buffer.concat(parts).toString('utf8');
    let value: unknown = text;
    try { value = JSON.parse(text); } catch { /* text */ }
    return { status: response.statusCode!, headers: response.headers, body: value as Record<string, unknown> };
  }
  async function paired(role: 'use' | 'edit' = 'edit', name = 'Tablet') {
    const { code } = pairing.newCode(role);
    const result = await call('POST', '/api/pair', { code, name });
    const cookie = result.headers['set-cookie']![0]!.split(';')[0]!;
    return { cookie, as: (method: string, path: string, body?: unknown) => call(method, path, body, { cookie }) };
  }
  /** Opens the live stream and collects what comes. */
  const listen = (cookie: string) => liveStream(server.server, cookie);
  /** Sends the first part of a question, and gives what sends the rest once the server has read that. */
  async function half(method: string, path: string, body: unknown, cookie: string): Promise<() => Promise<number>> {
    const text = JSON.stringify(body);
    const sending = httpRequest({ host: '127.0.0.1', port, method, path, headers: { host, origin: `http://${host}`, cookie, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } });
    const status = new Promise<number>((done, fail) => { sending.on('error', fail).on('response', (response) => { response.resume(); done(response.statusCode!); }); });
    sending.write(text.slice(0, 5));
    await received(sockets, sending);
    return () => { sending.end(text.slice(5)); return status; };
  }
  return { card, said, flowKey, asked, hubSays, night, nightClock, hub, link, pairing, layouts, looks, widgets, server, port, clock, call, paired, listen, half, ping: () => ping(), host };
}

test('the dashboard itself is for everyone, the rest only for paired devices', async () => {
  const s = await setup();
  const page = await s.call('GET', '/');
  expect([page.status, page.headers['content-type'], page.body]).toEqual([200, 'text/html; charset=utf-8', '<mh-app></mh-app>']);
  expect(page.headers['x-frame-options']).toBe('DENY');
  expect((await s.call('GET', '/api/session')).body).toEqual({ paired: false });
  for (const [method, path] of [['GET', '/api/snapshot'], ['GET', '/api/events'], ['GET', '/api/layouts'], ['PUT', '/api/layouts'], ['GET', '/api/looks'], ['POST', '/api/looks'], ['POST', '/api/control'], ['POST', '/api/flow'], ['POST', '/api/unpair']] as const) {
    expect([path, (await s.call(method, path, method === 'GET' ? undefined : {})).status]).toEqual([path, 401]);
  }
  expect((await s.call('GET', '/api/snapshot', undefined, { cookie: 'mh_device=nonsense' })).status).toBe(401);
  expect((await s.call('GET', '/api/nothing')).status).toBe(404);
});

test('pairing with a code gives a cookie that a script cannot read and no other site gets', async () => {
  const s = await setup();
  s.pairing.newCode('use');
  expect((await s.call('POST', '/api/pair', { code: '999999', name: 'x' })).status).toBe(403);
  const result = await s.call('POST', '/api/pair', { code: '123456', name: 'Tablet' });
  expect(result.body).toMatchObject({ device: { name: 'Tablet', role: 'use' } });
  expect(result.headers['set-cookie']![0]).toMatch(/^mh_device=[\w-]{40,}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
  const cookie = result.headers['set-cookie']![0]!.split(';')[0]!;
  expect((await s.call('GET', '/api/session', undefined, { cookie })).body).toEqual({ paired: true, device: { name: 'Tablet', role: 'use', cameras: true }, homeyId: HOMEY_ID, can: ['widgets-2', 'panel-full', 'faces', 'pages'] });
});

test('the first device that may arrange, on a hub nobody arranged or gave a look, hears it is the first; no device after it does', async () => {
  const s = await setup();
  const pair = async (role: 'use' | 'edit', name: string) => {
    const { code } = s.pairing.newCode(role);
    return (await s.call('POST', '/api/pair', { code, name })).body;
  };
  // a device that may only use is no first start, and makes the next one none either
  const only = await setup();
  const { code } = only.pairing.newCode('use');
  expect((await only.call('POST', '/api/pair', { code, name: 'Telefoon' })).body).toMatchObject({ first: false });
  const after = only.pairing.newCode('edit');
  expect((await only.call('POST', '/api/pair', { code: after.code, name: 'Tablet' })).body).toMatchObject({ first: false });
  expect(await pair('edit', 'Tablet')).toMatchObject({ device: { name: 'Tablet' }, first: true });
  expect(await pair('edit', 'Laptop')).toMatchObject({ first: false });
  // all devices gone, but the hub was arranged once: no first start either
  for (const device of s.pairing.list()) s.pairing.remove(device.id);
  s.layouts.put(0, { layouts: {}, sectionSeeds: { 'type:lights': '#a6422a' } });
  expect(await pair('edit', 'Tablet')).toMatchObject({ first: false });
  // or a look was chosen for the house
  const looked = await setup();
  looked.looks.apply([{ house: { theme: 'glas' } }]);
  const again = looked.pairing.newCode('edit');
  expect((await looked.call('POST', '/api/pair', { code: again.code, name: 'Tablet' })).body).toMatchObject({ first: false });
});

test('a page on the internet cannot reach it: the address must be of the own network, writing only from its own page', async () => {
  const s = await setup();
  const { cookie } = await s.paired();
  expect((await s.call('GET', '/', undefined, { host: 'evil.example' })).status).toBe(403);
  for (const origin of ['http://evil.example', 'null', `https://${s.host}`]) {
    expect((await s.call('POST', '/api/control', {}, { cookie, origin })).status).toBe(403);
  }
  expect((await s.call('POST', '/api/control', {}, { cookie, 'content-type': 'text/plain' })).status).toBe(415);
  for (const host of ['192.168.1.20:8790', '10.0.0.4', 'localhost:8790', 'homey-5f2a.local:8790', 'homey', '172.20.1.1', '169.254.2.3']) expect([host, isLocalHost(host)]).toEqual([host, true]);
  for (const host of [undefined, '', '8.8.8.8', 'evil.example', '192.168.1.20.evil.example', '172.32.0.1', 'a.local.evil.example', 'x.local@evil']) expect([host, isLocalHost(host)]).toEqual([host, false]);
});

test('a file outside the folder cannot be asked for', () => {
  expect([filePath('/'), filePath('/assets/main.js')]).toEqual(['/index.html', '/assets/main.js']);
  for (const path of ['/../secret', '/a/../../b', '/%2e%2e/secret', '/..%2fsecret', '/a\\..\\b', '/%00', '/%zz']) expect([path, filePath(path)]).toEqual([path, null]);
});

test('the licences of what the dashboard uses are a text, sent as every other file', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  for (const name of ['licences.txt', 'main.js', 'notes.md']) writeFileSync(join(folder, name), 'Apache 2.0 — ©');
  const s = await setup({ file: filesOf(folder) });
  const [text, script] = [await s.call('GET', '/licences.txt'), await s.call('GET', '/main.js')];
  expect([text.status, text.headers['content-type'], text.body]).toEqual([200, 'text/plain; charset=utf-8', 'Apache 2.0 — ©']);
  const plain = ({ date: _date, 'content-type': _type, ...headers }: IncomingMessage['headers']) => headers;
  expect(plain(text.headers)).toEqual(plain(script.headers));
  expect((await s.call('GET', '/notes.md')).status).toBe(404);
  rmSync(folder, { recursive: true, force: true });
});

test('the script of a window is kept by the browser for good, as its name changes with it; one that is not there is not remembered', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'mh-'));
  mkdirSync(join(folder, 'assets'));
  writeFileSync(join(folder, 'index.html'), '<mh-app></mh-app>');
  writeFileSync(join(folder, 'assets', 'settings-panel-1.js'), 'export {}');
  const s = await setup({ file: filesOf(folder) });
  const [page, there, gone] = [await s.call('GET', '/'), await s.call('GET', '/assets/settings-panel-1.js'), await s.call('GET', '/assets/settings-panel-0.js')];
  expect([there.status, there.headers['content-type'], there.headers['cache-control']]).toEqual([200, 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable']);
  expect([page.status, page.headers['cache-control']]).toEqual([200, 'no-cache']);
  expect([gone.status, gone.headers['cache-control'] ?? '']).toEqual([404, expect.not.stringContaining('max-age')]);
  rmSync(folder, { recursive: true, force: true });
});

test('a paired device gets what the hub has now, and controls it', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  const first = await as('GET', '/api/snapshot');
  expect(first.body).toMatchObject({ route: 'local', snapshot: { homeyId: camperSnapshot().homeyId } });
  s.hub.emit({ type: 'capability', deviceId: 'device-1', capabilityId: 'onoff', value: true, at: null });
  const second = (await as('GET', '/api/snapshot')).body as { snapshot: { devices: Record<string, { capabilities: Record<string, { value: unknown }> }> } };
  expect(second.snapshot.devices['device-1']!.capabilities['onoff']!.value).toBe(true);
  expect((await as('POST', '/api/control', { deviceId: 'device-1', capabilityId: 'onoff', value: false })).status).toBe(200);
  expect(s.hub.setCapability).toHaveBeenCalledWith('device-1', 'onoff', false);
  for (const bad of [{ deviceId: 'device-1', capabilityId: 'nothing', value: 1 }, { deviceId: '__proto__', capabilityId: 'toString', value: 1 }, {}]) expect((await as('POST', '/api/control', bad)).status).toBe(404);
  expect((await as('POST', '/api/control', { deviceId: 'device-1', capabilityId: 'onoff', value: { a: 1 } })).status).toBe(400);
  s.hub.failControl = true;
  expect((await as('POST', '/api/control', { deviceId: 'device-1', capabilityId: 'onoff', value: false })).status).toBe(502);
  const flow = camperSnapshot().flows.find((f) => f.startable)!;
  expect((await as('POST', '/api/flow', { id: flow.id })).status).toBe(200);
  expect(s.hub.startFlow).toHaveBeenCalledWith(expect.objectContaining({ id: flow.id, kind: flow.kind }));
  expect((await as('POST', '/api/flow', { id: 'nothing' })).status).toBe(404);
});

test('live reports go to every paired device that listens, and a ping now and then', async () => {
  const s = await setup();
  const a = await s.paired('use', 'A');
  const b = await s.paired('edit', 'B');
  const [one, two] = [await s.listen(a.cookie), await s.listen(b.cookie)];
  // every stream has a number of its own, also without widgets of apps; the name is the one in the flow cards
  const stream = expect.stringMatching(/^[0-9a-f]{24}$/);
  expect(one.events).toEqual([['hello', { revision: 0, looks: 0, rescue: 0, widgets: 0, role: 'use', route: 'local', ready: true, night: null, build: 'abc', stream, name: 'A', cameras: true }]]);
  expect(two.events).toEqual([['hello', { revision: 0, looks: 0, rescue: 0, widgets: 0, role: 'edit', route: 'local', ready: true, night: null, build: 'abc', stream, name: 'B', cameras: true }]]);
  s.hub.emit({ type: 'capability', deviceId: 'device-1', capabilityId: 'onoff', value: true, at: null });
  s.hub.emit({ type: 'localAddress', address: '192.168.1.2' });
  s.ping();
  await Promise.all([one.arrived(), two.arrived()]);
  for (const stream of [one, two]) expect(stream.events.slice(1)).toEqual([['hub', { type: 'capability', deviceId: 'device-1', capabilityId: 'onoff', value: true, at: null }], ['ping', {}]]);
  one.response.destroy();
  await until('the server hears that it went', () => s.server.streams() < 2);
  expect(s.server.streams()).toBe(1);
});

test('the layouts are shared: one saves, the other hears it; an older one is refused', async () => {
  const s = await setup();
  const laptop = await s.paired('edit', 'Laptop');
  const phone = await s.paired('edit', 'Telefoon');
  const stream = await s.listen(phone.cookie);
  const layouts = { [HOMEY_ID]: hubLayout([overview([ownSection('own:a')])]) };
  expect((await laptop.as('PUT', '/api/layouts', { base: 0, layouts, sectionSeeds: { 'type:lights': '#a6422a' } })).body).toMatchObject({ revision: 1 });
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['layouts', { revision: 1 }]);
  expect((await phone.as('GET', '/api/layouts')).body).toMatchObject({ revision: 1, layouts, sectionSeeds: { 'type:lights': '#a6422a' } });
  const late = await phone.as('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: {} });
  expect([late.status, late.body]).toMatchObject([409, { revision: 1, layouts }]);
});

test('a device that may only use the dashboard cannot change the layouts', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  expect((await as('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: {} })).status).toBe(403);
  expect((await as('GET', '/api/layouts')).status).toBe(200);
});

test('a device that is taken away hears it and has no access any more', async () => {
  const s = await setup();
  const { cookie, as } = await s.paired();
  const stream = await s.listen(cookie);
  s.pairing.remove(s.pairing.list()[0]!.id);
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['unpaired', {}]);
  expect(stream.ended()).toBe(true);
  expect((await as('GET', '/api/snapshot')).status).toBe(401);
});

test('a device hears at once that it may do something else, and only that device', async () => {
  const s = await setup();
  const a = await s.paired('edit', 'A');
  const b = await s.paired('edit', 'B');
  const [one, two] = [await s.listen(a.cookie), await s.listen(b.cookie)];
  s.pairing.setRole(s.pairing.list().find((d) => d.name === 'A')!.id, 'use');
  await Promise.all([one.arrived(), two.arrived()]);
  expect([one.events.slice(1), two.events.slice(1), one.ended()]).toEqual([[['role', { role: 'use' }]], [], false]);
  expect((await a.as('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: {} })).status).toBe(403);
  expect((await b.as('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: {} })).status).toBe(200);
});

test('a right that is taken while a layout is on its way counts for that layout too', async () => {
  const s = await setup();
  const { cookie } = await s.paired('edit');
  const rest = await s.half('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: { 'type:lights': '#a6422a' } }, cookie);
  s.pairing.setRole(s.pairing.list()[0]!.id, 'use');
  expect(await rest()).toBe(403);
  expect(s.layouts.get()).toMatchObject({ revision: 0 });
});

test('a button that the hub does not start in time is told, and does not keep the request', async () => {
  const s = await setup();
  s.card.values = ['Film'];
  s.card.update();
  await turn();
  const { as } = await s.paired();
  s.card.trigger.mockImplementationOnce(() => new Promise(() => {}));
  expect((await as('POST', '/api/flow', { id: 'button:film' })).status).toBe(502);
});

test('a device can take itself away', async () => {
  const s = await setup();
  const { as } = await s.paired();
  const result = await as('POST', '/api/unpair', {});
  expect([result.status, result.headers['set-cookie']![0]]).toEqual([200, 'mh_device=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0']);
  expect(s.pairing.list()).toEqual([]);
});

test('too much and broken requests are refused without breaking the server', async () => {
  const s = await setup();
  const { as } = await s.paired();
  expect((await as('POST', '/api/control', 'geen json')).status).toBe(400);
  expect((await as('POST', '/api/control', '[]')).status).toBe(400);
  expect((await as('POST', '/api/control', JSON.stringify({ x: 'a'.repeat(20_000) }))).status).toBe(413);
  expect((await s.call('POST', '/', {})).status).toBe(405);
  expect((await s.call('GET', '/api/session')).status).toBe(200);
});

test('until the hub was read there is nothing to show', async () => {
  const hub = fakeHub();
  hub.failWith = new Error('away');
  const timers: (() => void)[] = [];
  const log = vi.fn();
  const link = createHubLink({ createClient: async () => hub, setTimeout: (fn) => { timers.push(fn); return 0; }, clearTimeout: () => {}, now: () => 0, log });
  link.start();
  await turn();
  expect([link.snapshot(), link.route(), timers.length]).toEqual([null, null, 1]);
  await expect(link.setCapability('device-1', 'onoff', true)).rejects.toThrow();
  // it keeps trying, and tells who listens to read everything
  const heard: unknown[] = [];
  link.subscribe((event) => heard.push(event));
  hub.failWith = null;
  timers[0]!();
  await turn();
  expect(heard).toEqual([{ type: 'route', route: 'local' }, { type: 'reset' }]);
  expect(link.snapshot()).not.toBeNull();
  // a refused token: the link is dropped and made again with a fresh client
  hub.emit({ type: 'authError' });
  expect([link.route(), timers.length]).toEqual([null, 2]);
  timers[1]!();
  await turn();
  expect(link.route()).toBe('local');
  link.stop();
  expect(link.route()).toBeNull();
});

test('only the own network is served, also when the request says it is for an address there', () => {
  for (const own of ['192.168.1.20', '10.0.0.5', '172.17.0.1', '127.0.0.1', '::ffff:192.168.1.20', '169.254.3.4']) expect([own, isLocalAddress(own)]).toEqual([own, true]);
  for (const other of ['8.8.8.8', '::ffff:8.8.8.8', '2001:db8::1', '172.32.0.1', '', undefined]) expect([other, isLocalAddress(other)]).toEqual([other, false]);
});

test('a device that is taken away gets nothing any more from that moment, also one that does not read', async () => {
  const s = await setup();
  const { cookie } = await s.paired();
  const stream = await s.listen(cookie);
  s.pairing.remove(s.pairing.list()[0]!.id);
  expect(s.server.streams()).toBe(0);
  s.hub.emit({ type: 'capability', deviceId: 'device-1', capabilityId: 'onoff', value: true, at: null });
  s.layouts.put(0, { layouts: {}, sectionSeeds: { 'type:lights': '#a6422a' } });
  s.ping();
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['unpaired', {}]);
});

test('a request that was on its way when the device was taken away does nothing any more', async () => {
  const s = await setup();
  for (const [method, path, body] of [
    ['PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: { 'type:lights': '#a6422a' } }],
    ['POST', '/api/control', { deviceId: 'device-1', capabilityId: 'onoff', value: true }],
    ['POST', '/api/flow', { id: camperSnapshot().flows.find((f) => f.startable)!.id }],
  ] as const) {
    const { cookie } = await s.paired();
    const rest = await s.half(method, path, body, cookie);
    s.pairing.remove(s.pairing.list()[0]!.id);
    expect([path, await rest()]).toEqual([path, 401]);
  }
  expect([s.layouts.get().revision, s.hub.setCapability.mock.calls.length, s.hub.startFlow.mock.calls.length]).toEqual([0, 0, 0]);
});

test('a device that only listens was seen too', async () => {
  const s = await setup();
  const touch = vi.spyOn(s.pairing, 'touch');
  const { cookie } = await s.paired();
  await s.listen(cookie);
  s.ping();
  expect(touch).toHaveBeenCalledWith(s.pairing.list()[0]!.id);
});

test('the rooms and flows of the hub are read again for who opens a page, and now and then while someone looks', async () => {
  const s = await setup();
  const { cookie, as } = await s.paired();
  const { zones, flows } = s.link.snapshot()!;
  const added = { id: 'new', name: 'Nieuwe flow', kind: 'flow' as const, startable: true };
  s.hub.structure = { zones, flows: [...flows, added] };
  // nobody looks: the hub is left alone
  s.clock.now += 3_600_000;
  s.ping();
  await turn();
  expect(s.hub.readStructure).not.toHaveBeenCalled();
  const read = (await as('GET', '/api/snapshot')).body as { snapshot: { flows: { id: string }[] } };
  expect(read.snapshot.flows.map((f) => f.id)).toContain('new');
  // a moment later it is not read again
  await as('GET', '/api/snapshot');
  expect(s.hub.readStructure).toHaveBeenCalledTimes(1);

  const stream = await s.listen(cookie);
  s.ping();
  await turn();
  expect(s.hub.readStructure).toHaveBeenCalledTimes(1);
  s.hub.structure = { zones, flows };
  s.clock.now += 61_000;
  s.ping();
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['hub', { type: 'structure', zones, flows }]);
  // the same again is no news
  s.clock.now += 61_000;
  const before = stream.events.length;
  s.ping();
  await stream.arrived();
  expect([s.hub.readStructure.mock.calls.length, stream.events.slice(before)]).toEqual([3, [['ping', {}]]]);
});

test('a hub that is slow with its flows does not keep a page waiting', async () => {
  const s = await setup();
  const { as } = await s.paired();
  s.clock.now += 3_600_000;
  s.hub.readStructure.mockImplementation(() => new Promise(() => {}));
  const started = Date.now();
  expect((await as('GET', '/api/snapshot')).status).toBe(200);
  expect(Date.now() - started).toBeLessThan(4000);
  s.hub.readStructure.mockRejectedValue(new Error('away'));
  expect((await as('GET', '/api/snapshot')).status).toBe(200);
});

test('a device that is taken away while its page waits for the hub gets nothing', async () => {
  const s = await setup();
  const { as } = await s.paired();
  s.clock.now += 3_600_000;
  let answer: (value: null) => void = () => {};
  s.hub.readStructure.mockImplementation(() => new Promise((done) => { answer = done; }));
  const asked = as('GET', '/api/snapshot');
  await vi.waitFor(() => expect(s.hub.readStructure).toHaveBeenCalled());
  s.pairing.remove(s.pairing.list()[0]!.id);
  answer(null);
  expect((await asked).status).toBe(401);
});

test('a clock that is set back does not keep the flows from being read again', async () => {
  const s = await setup();
  const { as } = await s.paired();
  s.clock.now -= 3_600_000;
  await as('GET', '/api/snapshot');
  expect(s.hub.readStructure).toHaveBeenCalledTimes(1);
});

test('what a flow says of the night goes to every paired device, and to those that come later', async () => {
  const s = await setup();
  const a = await s.paired('use', 'A');
  const one = await s.listen(a.cookie);
  s.night.set(true);
  await one.arrived();
  expect(one.events.slice(1)).toEqual([['night', { night: true, age: 0 }]]);
  s.nightClock.now += 5000;
  const two = await s.listen(a.cookie);
  expect((two.events[0]![1] as { night: unknown }).night).toEqual({ night: true, age: 5000 });
  s.night.set(false);
  await Promise.all([one.arrived(), two.arrived()]);
  expect([one.events.at(-1), two.events.at(-1)]).toEqual([['night', { night: false, age: 0 }], ['night', { night: false, age: 0 }]]);
  // who is not paired hears nothing
  expect((await s.call('GET', '/api/events')).status).toBe(401);
});

// ----- starting flows with a key -----

const APP_SCOPES = ['homey.device', 'homey.zone.readonly', 'homey.flow.readonly'];
/** The rights of the widgets that the app reads and sets for the pages itself. */
const GIVEN = Object.values(WIDGET_SCOPES);
const FLOW_KEY = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:11111111-2222-3333-4444-555555555555:0123456789abcdef';

test('with a key flows start, and the pages hear at once that they can', async () => {
  const s = await setup(APP_SCOPES);
  const { cookie, as } = await s.paired('use');
  const scopes = async () => ((await as('GET', '/api/snapshot')).body['snapshot'] as { scopes: string[] }).scopes;
  expect(await scopes()).toEqual([...APP_SCOPES, ...GIVEN]);
  expect((await as('GET', '/api/snapshot')).body['snapshot']).toMatchObject({ flowAccess: 'none' });
  const stream = await s.listen(cookie);
  await s.flowKey.set(FLOW_KEY);
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['hub', { type: 'scopes', scopes: [...APP_SCOPES, 'homey.flow.start', ...GIVEN], flowAccess: 'works' }]);
  expect(await scopes()).toEqual([...APP_SCOPES, 'homey.flow.start', ...GIVEN]);
  const flow = camperSnapshot().flows.find((f) => f.startable)!;
  expect((await as('POST', '/api/flow', { id: flow.id })).status).toBe(200);
  expect([s.asked.at(-1), s.hub.startFlow.mock.calls.length]).toEqual([`POST /api/manager/flow/${flow.kind === 'flow' ? 'flow' : 'advancedflow'}/${flow.id}/trigger`, 0]);
  // only a flow the hub has, and that can be started by hand
  const asked = s.asked.length;
  for (const id of ['nothing', '../../devices', camperSnapshot().flows.find((f) => !f.startable)?.id ?? '']) expect((await as('POST', '/api/flow', { id })).status).toBe(404);
  expect(s.asked).toHaveLength(asked);
  // and without pairing nothing at all
  expect([(await s.call('POST', '/api/flow', { id: flow.id })).status, s.asked.length]).toEqual([401, asked]);

  s.flowKey.remove();
  await stream.arrived();
  expect([stream.events.at(-1), await scopes()]).toEqual([['hub', { type: 'scopes', scopes: [...APP_SCOPES, ...GIVEN], flowAccess: 'none' }], [...APP_SCOPES, ...GIVEN]]);
});

test('a key the hub no longer takes: the flow does not start, and the pages hear that they cannot', async () => {
  const s = await setup(APP_SCOPES);
  const { cookie, as } = await s.paired('edit');
  await s.flowKey.set(FLOW_KEY);
  const stream = await s.listen(cookie);
  s.hubSays.status = 401;
  const flow = camperSnapshot().flows.find((f) => f.startable)!;
  const answer = await as('POST', '/api/flow', { id: flow.id });
  await stream.arrived();
  expect([answer.status, answer.body, stream.events.at(-1)]).toEqual([502, { error: 'hub-refused' }, ['hub', { type: 'scopes', scopes: [...APP_SCOPES, ...GIVEN], flowAccess: 'refused' }]]);
  expect(((await as('GET', '/api/snapshot')).body['snapshot'] as { flowAccess: string }).flowAccess).toBe('refused');
  // the log of the app says why, without the key
  expect(s.said).toEqual(['Not done: The hub answered 401']);
});

test('an app that may start flows itself needs no key', async () => {
  const s = await setup(['homey']);
  const { as } = await s.paired();
  const flow = camperSnapshot().flows.find((f) => f.startable)!;
  expect((await as('POST', '/api/flow', { id: flow.id })).status).toBe(200);
  expect([s.hub.startFlow.mock.calls.length, s.asked]).toEqual([1, []]);
  await s.flowKey.set(FLOW_KEY);
  expect((await as('GET', '/api/snapshot')).body['snapshot']).toMatchObject({ scopes: ['homey'], flowAccess: 'works' });
});

test('the page of the app hears the rights of the widgets the app gives itself, and nothing more of the seven', async () => {
  const s = await setup(APP_SCOPES);
  const { cookie, as } = await s.paired();
  const scopes = ((await as('GET', '/api/snapshot')).body['snapshot'] as { scopes: string[] }).scopes;
  expect([missingWidgetRights(scopes), missingFeatures(scopes)]).toEqual([[], missingFeatures(APP_SCOPES)]);
  const stream = await s.listen(cookie);
  await s.flowKey.set(FLOW_KEY);
  await stream.arrived();
  const heard = (stream.events.at(-1)![1] as { scopes: string[] }).scopes;
  expect([missingWidgetRights(heard), missingFeatures(heard)]).toEqual([[], missingFeatures([...APP_SCOPES, 'homey.flow.start'])]);
  // a right the app has already is not said twice
  const wide = await setup(['homey.device', 'homey.logic', 'homey.mood']);
  const own = ((await (await wide.paired()).as('GET', '/api/snapshot')).body['snapshot'] as { scopes: string[] }).scopes;
  expect(own).toEqual(['homey.device', 'homey.logic', 'homey.mood', 'homey.user.readonly', 'homey.notifications.readonly']);
});

test('the key itself is in nothing that a browser gets', async () => {
  const s = await setup(APP_SCOPES);
  const { cookie, as } = await s.paired('edit');
  const stream = await s.listen(cookie);
  await s.flowKey.set(FLOW_KEY);
  await stream.arrived();
  const all = [stream.events, ...(await Promise.all(['/api/session', '/api/snapshot', '/api/layouts', '/api/flow-key'].map((path) => as('GET', path))))];
  expect(JSON.stringify(all)).not.toContain(FLOW_KEY.slice(0, 20));
});

test('what a key says before the hub was read waits for that', async () => {
  const s = await setup(APP_SCOPES);
  const { cookie } = await s.paired();
  const stream = await s.listen(cookie);
  vi.spyOn(s.link, 'snapshot').mockReturnValue(null);
  await s.flowKey.set(FLOW_KEY);
  await stream.arrived();
  expect(stream.events.map(([type]) => type)).toEqual(['hello']);
});

test('the buttons come before the flows, and are pressed without a key, also by a device that may only use it', async () => {
  const s = await setup(['homey.device', 'homey.flow.readonly']);
  s.card.values = ['Welterusten', 'Film kijken'];
  s.card.update();
  const { as } = await s.paired('use', 'Tablet');
  const { flows } = (await as('GET', '/api/snapshot')).body['snapshot'] as { flows: { id: string; name: string }[] };
  expect(flows.slice(0, 2)).toEqual([{ id: 'button:film kijken', name: 'Film kijken', kind: 'flow', startable: true }, { id: 'button:welterusten', name: 'Welterusten', kind: 'flow', startable: true }]);
  expect(flows.slice(2)).toEqual(camperSnapshot().flows);
  expect((await as('POST', '/api/flow', { id: 'button:film kijken' })).status).toBe(200);
  expect(s.card.trigger.mock.calls).toEqual([[{ device: 'Tablet' }, { button: 'film kijken' }]]);
  expect([s.hub.startFlow.mock.calls.length, s.asked]).toEqual([0, []]);
  expect((await as('POST', '/api/flow', { id: 'button:weg' })).status).toBe(404);
  s.card.trigger.mockRejectedValueOnce(new Error('too many'));
  expect((await as('POST', '/api/flow', { id: 'button:film kijken' })).status).toBe(502);
  expect((await s.call('POST', '/api/flow', { id: 'button:film kijken' })).status).toBe(401);
});

test('a button that comes or goes is told at once, with everything else as it is', async () => {
  const s = await setup();
  const a = await s.paired();
  const stream = await s.listen(a.cookie);
  s.card.values = ['Film'];
  s.card.update();
  await stream.arrived();
  const last = () => stream.events.at(-1) as [string, { type: string; zones: unknown; flows: { id: string }[] }];
  expect(last()).toMatchObject(['hub', { type: 'structure', zones: camperSnapshot().zones }]);
  expect(last()[1].flows.map((f) => f.id)).toEqual(['button:film', ...camperSnapshot().flows.map((f) => f.id)]);
  // and the flows of the hub come with the buttons in front
  s.hub.emit({ type: 'structure', zones: {}, flows: [{ id: 'f9', name: 'Nieuw', kind: 'flow', startable: false, buttons: ['Nacht'], off: true }] });
  await stream.arrived();
  expect(last()[1].flows).toEqual([{ id: 'button:film', name: 'Film', kind: 'flow', startable: true }, { id: 'button:nacht', name: 'Nacht', kind: 'flow', startable: false }, { id: 'f9', name: 'Nieuw', kind: 'flow', startable: false }]);
  s.card.values = [];
  s.card.update();
  await stream.arrived();
  expect(last()[1].flows.map((f) => f.id)).toEqual(['button:nacht', 'f9']);
});

test('a page that is opened asks for the buttons as they are now', async () => {
  const s = await setup();
  const { as } = await s.paired();
  s.card.values = ['Film'];
  s.clock.now += 60_000;
  const { flows } = (await as('GET', '/api/snapshot')).body['snapshot'] as { flows: { id: string }[] };
  expect(flows[0]!.id).toBe('button:film');
});

// ----- looks -----

const A = 't-aaaaaaaaaaaaaaaa';
const avond = { format: 1, id: A, name: 'Avondlicht', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '1.1.0' };

test('the looks of the house: every paired device reads them, a device that may edit changes them, the others hear it', async () => {
  const s = await setup();
  const laptop = await s.paired('edit', 'Laptop');
  const phone = await s.paired('use', 'Telefoon');
  const stream = await s.listen(phone.cookie);
  expect(stream.events[0]![1]).toMatchObject({ looks: 0 });
  expect((await phone.as('GET', '/api/looks')).body).toEqual({ revision: 0, house: { theme: 'rustig', seed: null, mode: 'auto' }, themes: [], boards: {}, rescue: 0 });
  const done = await laptop.as('POST', '/api/looks', { ops: [{ save: avond }, { house: { theme: A, seed: null, mode: 'dark' } }] });
  expect([done.status, done.body]).toMatchObject([200, { revision: 1, house: { theme: A, mode: 'dark' }, themes: [avond] }]);
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['looks', { revision: 1, reset: false }]);
});

test('a theme of format 2 is kept whole, and a save that makes all themes together too big is refused', async () => {
  const s = await setup();
  const { as } = await s.paired('edit');
  const strak = { format: 2, id: 't-bbbbbbbbbbbbbbbb', name: 'Strak', maker: '', base: 'leeg', seed: null, userSeed: true, knobs: {}, app: '1.2.0', values: { both: { 'tile-bg': '#ffffff' } } };
  expect((await as('POST', '/api/looks', { ops: [{ save: strak }] })).body).toMatchObject({ themes: [strak] });
  // themes just under the limit of one each, until all of them together near the limit of all
  const big = (n: number) => ({ ...strak, id: `t-${String(n).padStart(16, '0')}`, values: { both: Object.fromEntries(Array.from({ length: 300 }, (_, k) => [`x${k}`, 'a'.repeat(190)])) } });
  let n = 0;
  while (JSON.stringify(s.looks.get().themes).length < 1_048_576 - 70_000) expect((await as('POST', '/api/looks', { ops: [{ save: big((n += 1)) }] })).status).toBe(200);
  const before = s.looks.get();
  const refused = await as('POST', '/api/looks', { ops: [{ save: big(99) }] });
  expect([refused.status, refused.body]).toEqual([413, { error: 'too-big' }]);
  expect(s.looks.get()).toEqual(before);
  // what makes it smaller is always allowed
  expect((await as('POST', '/api/looks', { ops: [{ remove: big(1).id }] })).status).toBe(200);
});

test('a device that may only use cannot change the looks of the house, whatever it sends', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  expect((await as('POST', '/api/looks', { ops: [{ house: { theme: 'glas', seed: null, mode: 'dark' } }] })).body).toEqual({ error: 'use-only' });
  expect((await as('POST', '/api/looks', '{broken')).status).toBe(403);
  expect(s.looks.get().revision).toBe(0);
});

test('what is no operation is refused as a whole, and nothing changes', async () => {
  const s = await setup();
  const { as } = await s.paired('edit');
  for (const body of [{}, { ops: [] }, { ops: [{ save: avond }, { reset: true }] }, { ops: [{ house: { theme: 'glas' } }, 'x'] }]) {
    expect((await as('POST', '/api/looks', body)).status).toBe(400);
  }
  expect(s.looks.get().revision).toBe(0);
});

test('saving the layouts, as a page of 1.0.0 does, leaves the looks alone', async () => {
  const s = await setup();
  const { as } = await s.paired('edit');
  await as('POST', '/api/looks', { ops: [{ save: avond }] });
  await as('PUT', '/api/layouts', { base: 0, layouts: {}, sectionSeeds: {} });
  expect(s.looks.get().themes).toEqual([avond]);
});

test('the rescue is heard by every device, and a device that opens its stream later is told how many there were', async () => {
  const s = await setup();
  const { cookie } = await s.paired('use');
  const stream = await s.listen(cookie);
  s.looks.reset();
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['looks', { revision: 1, reset: true }]);
  const later = await s.listen(cookie);
  expect(later.events[0]![1]).toMatchObject({ looks: 1, rescue: 1 });
});

test('history: every paired device reads the logs and their points through the app, and the hub is asked once', async () => {
  const s = await setup();
  const power = { log: 'homey:device:d1:measure_power', kind: 'device' as const, type: 'number' as const, deviceId: 'd1', capabilityId: 'measure_power' };
  const lamp = { ...power, log: 'homey:device:d1:onoff', type: 'boolean' as const, capabilityId: 'onoff' };
  s.hub.listHistory.mockResolvedValue([power, lamp]);
  s.hub.readSeries.mockResolvedValue({ start: 0, end: 1, step: 300_000, updatesIn: 60_000, points: [{ at: 0, value: null }, { at: 300_000, value: 4 }] });
  s.hub.readSwitches.mockResolvedValue({ changes: [{ at: 5, on: true }] });
  expect((await s.call('GET', '/api/history/sources')).status).toBe(401);
  const use = await s.paired('use');
  expect(await use.as('GET', '/api/history/sources')).toMatchObject({ status: 200, body: { sources: [power, lamp] } });
  // the hub was told every value it has, so it finds what the app records too
  expect(s.hub.listHistory.mock.calls[0]![0]!.length).toBeGreaterThan(10);
  const asked = `/api/history?log=${encodeURIComponent(power.log)}&period=last24Hours`;
  expect(await use.as('GET', asked)).toMatchObject({ status: 200, body: { series: { points: [{ at: 0, value: null }, { at: 300_000, value: 4 }] } } });
  await use.as('GET', asked);
  expect(s.hub.readSeries).toHaveBeenCalledTimes(1);
  expect(s.hub.readSeries).toHaveBeenCalledWith(power, 'last24Hours');
  expect(await use.as('GET', `/api/history?log=${encodeURIComponent(lamp.log)}&period=switches`)).toMatchObject({ status: 200, body: { switches: { changes: [{ at: 5, on: true }] } } });
  expect((await use.as('GET', '/api/history?log=homey%3Adevice%3Ad9%3Ax&period=today')).status).toBe(404);
  expect((await use.as('GET', `/api/history?log=${encodeURIComponent(power.log)}&period=lastMinute`)).status).toBe(400);
  // the last hour, for the chart widget
  expect((await use.as('GET', `/api/history?log=${encodeURIComponent(power.log)}&period=lastHour`)).status).toBe(200);
  expect(s.hub.readSeries).toHaveBeenCalledWith(power, 'lastHour');
  s.hub.readSeries.mockRejectedValue(new Error('slow'));
  expect((await use.as('GET', `/api/history?log=${encodeURIComponent(power.log)}&period=today`)).status).toBe(502);
});

// ----- own widgets -----

const gauge = { format: 'expressive-home-widget', version: 1, id: 'gauge', name: { en: 'Gauge' }, description: {}, icon: null, widgetVersion: '', sizes: ['single', 'wide'], settings: [], html: '', css: '', js: '', texts: {} };

test('the own widgets of the house: every paired device reads them, a device that may edit adds them, the others hear it', async () => {
  const s = await setup();
  const laptop = await s.paired('edit', 'Laptop');
  const phone = await s.paired('use', 'Telefoon');
  const stream = await s.listen(phone.cookie);
  expect(stream.events[0]![1]).toMatchObject({ widgets: 0 });
  expect((await phone.as('GET', '/api/widgets')).body).toEqual({ revision: 0, widgets: [] });
  const done = await laptop.as('POST', '/api/widgets', { ops: [{ add: gauge }] });
  expect([done.status, done.body]).toEqual([200, { revision: 1, widgets: [gauge], from: { gauge: 'other' } }]);
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['widgets', { revision: 1 }]);
  expect((await phone.as('POST', '/api/widgets', { ops: [{ remove: 'gauge' }] })).body).toEqual({ error: 'use-only' });
  expect((await laptop.as('POST', '/api/widgets', { ops: [{ add: { ...gauge, id: 'Bad Id' } }] })).status).toBe(400);
  expect(s.widgets.get().revision).toBe(1);
});

test('which widget draws a kind of tile: every paired device reads it, a device that may edit chooses it, the others hear it', async () => {
  const s = await setup();
  const parsed = parseWidgetFile({ ...gauge, id: 'ring', version: 2, sizes: undefined, settings: undefined, permissions: [], draws: { kinds: ['climate'] } }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  s.widgets.apply([{ add: parsed.widget }]);
  const laptop = await s.paired('edit', 'Laptop');
  const phone = await s.paired('use', 'Telefoon');
  const stream = await s.listen(phone.cookie);
  const choose = (kind: string, widget: string | null = 'ring') => ({ ops: [{ face: { kind, widget } }] });
  expect((await phone.as('POST', '/api/widgets', choose('climate'))).body).toEqual({ error: 'use-only' });
  expect((await laptop.as('POST', '/api/widgets', choose('climate'))).body).toMatchObject({ revision: 2, faces: { climate: 'ring' } });
  await stream.arrived();
  expect(stream.events.at(-1)).toEqual(['widgets', { revision: 2 }]);
  expect((await phone.as('GET', '/api/widgets')).body).toMatchObject({ faces: { climate: 'ring' } });
  expect((await laptop.as('POST', '/api/widgets', choose('camera'))).status).toBe(400);
  expect((await laptop.as('POST', '/api/widgets', choose('climate', null))).body).not.toHaveProperty('faces');
});

test('the templates of the house: every paired device reads them, a device that may edit changes them, every page hears it', async () => {
  const templates = createSharedTemplates({ ...templateShelves(), themes: () => [] });
  const s = await setup({ templates });
  const TEXT = '<template name="Strak" for="any"><face size="small"><name/></face></template>';
  const ID = 'tpl-aaaaaaaaaaaaaaaa';
  for (const method of ['GET', 'POST']) expect((await s.call(method, '/api/templates', method === 'GET' ? undefined : { ops: [{ remove: ID }] })).status).toBe(401);
  const laptop = await s.paired('edit', 'Laptop');
  const tablet = await s.paired('use', 'Tablet');
  expect((await laptop.as('GET', '/api/session')).body).toMatchObject({ can: ['widgets-2', 'templates', 'panel-full', 'faces', 'pages'] });
  const [near, far] = [await s.listen(laptop.cookie), await s.listen(tablet.cookie)];
  expect(far.events[0]).toEqual(['hello', expect.objectContaining({ templates: 0 })]);
  expect((await tablet.as('GET', '/api/templates')).body).toEqual({ revision: 0, items: [], themes: {} });
  const made = { revision: 1, items: [{ id: ID, text: TEXT, from: 'house', rev: 1 }], themes: {} };
  const saved = await laptop.as('POST', '/api/templates', { ops: [{ save: { id: ID, text: TEXT } }] });
  expect([saved.status, saved.body]).toEqual([200, made]);
  // the same again is no news
  await laptop.as('POST', '/api/templates', { ops: [{ save: { id: ID, text: TEXT } }] });
  await Promise.all([near.arrived(), far.arrived()]);
  for (const page of [near, far]) expect(page.events.filter(([event]) => event === 'templates')).toEqual([['templates', { revision: 1 }]]);
  expect((await tablet.as('GET', '/api/templates')).body).toEqual(made);
  const post = async (page: typeof laptop, ops: unknown) => { const { status, body } = await page.as('POST', '/api/templates', { ops }); return [status, body['error']]; };
  expect(await post(tablet, [{ remove: ID }])).toEqual([403, 'use-only']);
  expect(await post(laptop, [{ nonsense: ID }])).toEqual([400, 'bad-templates']);
  expect(await post(laptop, [{ save: { id: ID, text: TEXT.padEnd(17 * 1024) } }])).toEqual([413, 'too-big']);
  expect(await post(laptop, [{ save: { id: ID, text: TEXT.padEnd(641 * 1024) } }])).toEqual([413, 'too-big']);
  expect(await post(laptop, Array.from({ length: 50 }, (_, at) => ({ save: { id: `tpl-${String(at).padStart(16, '0')}`, text: TEXT } })))).toEqual([403, 'full']);
  expect((await tablet.as('GET', '/api/templates')).body).toEqual(made);
});

test('an app that keeps no templates does not know them, and says nothing of them', async () => {
  const s = await setup();
  const { as, cookie } = await s.paired();
  expect([(await as('GET', '/api/templates')).status, (await as('POST', '/api/templates', { ops: [{ remove: 'tpl-aaaaaaaaaaaaaaaa' }] })).status]).toEqual([404, 404]);
  expect(Object.keys((await s.listen(cookie)).events[0]![1] as object)).not.toContain('templates');
});

test('the page of the frame of a widget may only be framed by the dashboard, and is always sandboxed', async () => {
  const s = await setup();
  const response = await fetch(`http://${s.host}/widget-frame.html`);
  expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  expect(response.headers.get('content-security-policy')).toBe('sandbox allow-scripts');
  const page = await fetch(`http://${s.host}/index.html`);
  expect(page.headers.get('x-frame-options')).toBe('DENY');
  expect(page.headers.get('content-security-policy')).toBeNull();
});

// ----- widgets of other apps -----

test('without widgets of apps the list says there is no key, and their files are not there', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  expect((await as('GET', '/api/app-widgets')).body).toEqual({ state: 'no-key', widgets: [] });
  expect((await fetch(`http://${s.host}/app-widget/com.example/today/index.html`)).status).toBe(404);
});

test('the back end of a widget of an app is only reached for a widget that stands on a dashboard', async () => {
  const s = await setup();
  const { as } = await s.paired('edit');
  expect((await as('POST', '/api/app-widget-api', { ref: 'app:com.example/today', method: 'GET', route: 'x' })).status).toBe(404);
});

test('the files Homey adds to a widget page are passed on with what a sandboxed page needs, and a page of a widget names this server', async () => {
  const s = await setup({
    appWidgets: createAppWidgets({
      keyRequest: async () => null,
      fetchFile: async (path) => ({ status: 200, type: path.endsWith('.css') ? 'text/css' : 'text/javascript', body: new TextEncoder().encode(`/* ${path} */`) }),
    }),
  });
  const script = await fetch(`http://${s.host}/widgets/js/homey.widgets.js`);
  expect([script.status, await script.text()]).toEqual([200, '/* /widgets/js/homey.widgets.js */']);
  expect(script.headers.get('access-control-allow-origin')).toBe('*');
  expect(script.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  expect((await fetch(`http://${s.host}/js/crossframe.js`)).status).toBe(200);
  expect((await fetch(`http://${s.host}/js/other.js`)).status).toBe(404);
  const page = await fetch(`http://${s.host}/app-widget/com.example/today/index.html`);
  expect(page.headers.get('content-security-policy')).toContain(`default-src http://${s.host} 'unsafe-inline'`);
  expect(page.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts;/);
});

function fakeLive() {
  const calls: unknown[][] = [];
  let tell: (streams: string[], event: 'app-event' | 'app-gap', text: string, app: string) => void = () => {};
  const live = {
    want: (stream: string, wants: unknown) => { calls.push(['want', stream, wants]); },
    drop: (stream: string) => { calls.push(['drop', stream]); },
    placedChanged: () => { calls.push(['placed']); },
    restart: () => { calls.push(['restart']); },
    subscribe: (listener: typeof tell) => { tell = listener; return () => {}; },
    state: () => ({ state: 'idle' as const, apps: 0 }),
    stop: () => { calls.push(['stop']); },
  };
  return { live, calls, tell: (streams: string[], event: 'app-event' | 'app-gap', text: string, app: string) => tell(streams, event, text, app) };
}

test('a page says per stream which widgets of apps listen to what, only for its own stream; whether they stand on a dashboard is for later', async () => {
  const f = fakeLive();
  const s = await setup({ appLive: f.live });
  const widget = tileLayout({ kind: 'widget', id: 'w1', size: 'single', widget: 'app:com.example/channels', settings: {} });
  s.layouts.put(0, { knows: ['widget'], layouts: { [HOMEY_ID]: hubLayout([overview([ownSection('own:s1', [widget])])]) }, sectionSeeds: {} });
  expect(placedAppWidgets(s.layouts.get())).toEqual(new Set(['app:com.example/channels']));
  const one = await s.paired('use', 'Tablet');
  const two = await s.paired('edit', 'Phone');
  const stream = await s.listen(one.cookie);
  const hello = stream.events[0]![1] as { stream: string };
  expect(hello.stream).toMatch(/^[0-9a-f]{24}$/);
  const wants = [{ ref: 'app:com.example/channels', events: ['state'] }, { ref: 'app:com.example/elsewhere', events: ['state'] }];
  expect((await one.as('POST', '/api/app-live', { stream: hello.stream, wants })).status).toBe(200);
  // a widget just placed may be there before its dashboard is saved
  expect(f.calls.filter(([kind]) => kind === 'want')).toEqual([['want', hello.stream, wants]]);
  // twenty widgets with fifty long names each fit
  const many = Array.from({ length: 20 }, (_, i) => ({ ref: `app:com.example/w${i}`, events: Array.from({ length: 50 }, (_, n) => `${'x'.repeat(60)}${n}`) }));
  expect((await one.as('POST', '/api/app-live', { stream: hello.stream, wants: many })).status).toBe(200);
  expect((await two.as('POST', '/api/app-live', { stream: hello.stream, wants })).status).toBe(404);
  expect((await one.as('POST', '/api/app-live', { stream: hello.stream, wants: 'all' })).status).toBe(400);
  expect((await one.as('POST', '/api/app-live', { stream: 'nonsense', wants })).status).toBe(404);
  stream.response.destroy();
  await until('the server hears that it went', () => s.server.streams() === 0);
  expect(f.calls.at(-1)).toEqual(['drop', hello.stream]);
});

/** A paired device at home with an open stream whose page says it is a wall tablet. */
async function wallTablet(s: Awaited<ReturnType<typeof setup>>, name: string) {
  const device = await s.paired('use', name);
  const stream = await s.listen(device.cookie);
  const { stream: id } = stream.events[0]![1] as { stream: string };
  expect((await device.as('POST', '/api/wall', { stream: id, rest: true, visible: true, fully: false, cards: 1 })).status).toBe(200);
  const deviceId = s.pairing.list().find((one) => one.name === name)!.id;
  /** What came over the stream with `wall`, said to have come. */
  const took = async () => {
    await stream.arrived();
    const [event, data] = stream.events.at(-1)!;
    expect(event).toBe('wall');
    expect((await device.as('POST', '/api/wall', { ack: (data as { id: string }).id })).status).toBe(200);
    return data;
  };
  return { device, stream, streamId: id, deviceId, took };
}

test('a page says of its own stream whether it is a wall tablet, and says that what the app sent came', async () => {
  const s = await setup();
  const hal = await s.paired('use', 'Hal');
  const phone = await s.paired('edit', 'Telefoon');
  const stream = await s.listen(hal.cookie);
  const { stream: streamId } = stream.events[0]![1] as { stream: string };
  const halId = s.pairing.list().find((one) => one.name === 'Hal')!.id;
  const report = { stream: streamId, rest: true, visible: true, fully: false, cards: 1 };
  // only for a stream of its own, and only what a page can say
  expect((await phone.as('POST', '/api/wall', report)).status).toBe(404);
  expect((await hal.as('POST', '/api/wall', { ...report, stream: 'nonsense' })).status).toBe(404);
  expect((await hal.as('POST', '/api/wall', { ...report, rest: 'yes' })).status).toBe(400);
  expect((await s.call('POST', '/api/wall', report)).status).toBe(401);
  expect(s.server.wall.walls()).toEqual([]);
  expect(s.pairing.list().find((one) => one.id === halId)!.wallSeen).toBeUndefined();
  expect((await hal.as('POST', '/api/wall', report)).status).toBe(200);
  expect(s.server.wall.walls()).toEqual([halId]);
  // remembered for the list in the flow cards
  expect(s.pairing.list().find((one) => one.id === halId)!.wallSeen).toEqual(expect.any(String));
  const done = s.server.wall.send(halId, { do: 'wake' });
  await stream.arrived();
  const [event, sent] = stream.events.at(-1)!;
  expect(event).toBe('wall');
  expect(sent).toEqual({ id: expect.stringMatching(/^[0-9a-f]{18}$/), do: 'wake' });
  const { id } = sent as { id: string };
  // another device cannot say it came for this one
  expect((await phone.as('POST', '/api/wall', { ack: id })).status).toBe(404);
  expect((await hal.as('POST', '/api/wall', { ack: 7 })).status).toBe(400);
  expect((await hal.as('POST', '/api/wall', { ack: id })).status).toBe(200);
  await expect(done).resolves.toEqual({ ok: true });
  expect((await hal.as('POST', '/api/wall', { ack: id })).status).toBe(404);
  // a stream that goes takes the wall tablet along
  stream.response.destroy();
  await until('the server hears that it went', () => s.server.streams() === 0);
  expect(s.server.wall.walls()).toEqual([]);
});

test('a page asks over its own stream to be woken after a trial of switching its screen off', async () => {
  const s = await setup();
  const hal = await wallTablet(s, 'Hal');
  const phone = await s.paired('edit', 'Telefoon');
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const trials = () => timers.mock.calls.filter(([, ms]) => ms === 90_000);
  // only for a stream of its own, only a trial as it is, and nothing else beside it
  expect((await phone.as('POST', '/api/wall', { stream: hal.streamId, try: 90 })).status).toBe(404);
  expect((await hal.device.as('POST', '/api/wall', { stream: hal.streamId, try: 60 })).status).toBe(400);
  expect((await hal.device.as('POST', '/api/wall', { stream: hal.streamId, try: 90, rest: true, visible: true, fully: true, cards: 1 })).status).toBe(400);
  expect(trials()).toEqual([]);
  expect((await hal.device.as('POST', '/api/wall', { stream: hal.streamId, try: 90 })).status).toBe(200);
  expect(trials()).toHaveLength(1);
  // the ninety seconds are over: woken as by a flow, and it says it came
  (trials()[0]![0] as () => void)();
  expect(await hal.took()).toEqual({ id: expect.any(String), do: 'wake', try: true });
});

test('a device that gets another name hears it on its streams; another device does not', async () => {
  const s = await setup();
  const hal = await wallTablet(s, 'Tablet');
  const other = await s.paired('use', 'Keuken');
  const elsewhere = await s.listen(other.cookie);
  expect(s.pairing.rename(hal.deviceId, 'Hal')).toBe(true);
  await Promise.all([hal.stream.arrived(), elsewhere.arrived()]);
  expect(hal.stream.events.at(-1)).toEqual(['name', { name: 'Hal' }]);
  expect(elsewhere.events.map(([event]) => event)).toEqual(['hello']);
});

test('to a wall tablet: only a device at home that is still paired', async () => {
  const s = await setup();
  const { code } = s.pairing.openAwayCode('use');
  const away = s.pairing.redeemAway(code, 'Weg');
  if (!away.ok) throw new Error('not paired');
  // a device paired from outside has no stream, and gets nothing through the door
  await expect(s.server.wall.send(away.device.id, { do: 'wake' })).resolves.toEqual({ ok: false, why: 'unpaired' });
  await expect(s.server.wall.send('nobody', { do: 'wake' })).resolves.toEqual({ ok: false, why: 'unpaired' });
  const hal = await wallTablet(s, 'Hal');
  const done = s.server.wall.send(hal.deviceId, { do: 'message', text: 'De deur', for: 30 });
  expect(await hal.took()).toMatchObject({ do: 'message', text: 'De deur', for: 30 });
  await expect(done).resolves.toEqual({ ok: true });
  // what a tablet gets is made fit to show; nothing to show is no message, and goes nowhere
  const long = s.server.wall.send(hal.deviceId, { do: 'message', text: ` \u202E${'x'.repeat(300)}\r\n`, for: 10 });
  expect(await hal.took()).toMatchObject({ do: 'message', text: `${'x'.repeat(199)}…`, for: 10 });
  await expect(long).resolves.toEqual({ ok: true });
  const sentBefore = hal.stream.events.length;
  await expect(s.server.wall.send(hal.deviceId, { do: 'message', text: ' \u2066\n', for: 10 })).resolves.toEqual({ ok: false, why: 'empty' });
  await expect(s.server.wall.send('all', { do: 'message', text: '', for: 'ok' })).resolves.toEqual({ ok: false, why: 'empty' });
  await hal.stream.arrived();
  expect(hal.stream.events).toHaveLength(sentBefore);
  expect(s.pairing.remove(hal.deviceId)).toBe(true);
  await expect(s.server.wall.send(hal.deviceId, { do: 'wake' })).resolves.toEqual({ ok: false, why: 'unpaired' });
});

test('a dashboard only when the house has it; the rooms screen and its rooms only when they are shown and the room is there', async () => {
  const s = await setup();
  const hal = await wallTablet(s, 'Hal');
  const room = Object.keys(s.link.snapshot()!.zones)[0]!;
  const show = (board: string) => s.server.wall.send(hal.deviceId, { do: 'show', board });
  const shown = async (board: string) => {
    const done = show(board);
    expect(await hal.took()).toMatchObject({ do: 'show', board });
    await expect(done).resolves.toEqual({ ok: true });
  };
  const sentBefore = hal.stream.events.length;
  for (const board of ['nonsense', 'room:nowhere', 'kitchen', '']) await expect(show(board)).resolves.toEqual({ ok: false, why: 'unknown-board' });
  await hal.stream.arrived();
  expect(hal.stream.events).toHaveLength(sentBefore);
  // nobody arranged anything yet: the Overzicht, the rooms and a room are there
  for (const board of [OVERVIEW_ID, ROOMS_ID, roomBoardId(room)]) await shown(board);
  s.layouts.put(s.layouts.get().revision, { knows: [], layouts: { [HOMEY_ID]: hubLayout([overview(null), board('kitchen', [])], { rooms: false }) }, sectionSeeds: {} });
  await shown('kitchen');
  for (const board of [ROOMS_ID, roomBoardId(room)]) await expect(show(board)).resolves.toEqual({ ok: false, why: 'unknown-board' });
});

test('news of apps goes only to the streams it is for, as it came', async () => {
  const f = fakeLive();
  const s = await setup({ appLive: f.live });
  const one = await s.paired('use', 'Tablet');
  const a = await s.listen(one.cookie);
  const b = await s.listen(one.cookie);
  const idA = (a.events[0]![1] as { stream: string }).stream;
  f.tell([idA], 'app-event', JSON.stringify({ app: 'com.example', event: 'state', data: { on: true } }), 'com.example');
  f.tell([idA, 'gone'], 'app-gap', JSON.stringify({ app: 'com.example' }), 'com.example');
  await Promise.all([a.arrived(), b.arrived()]);
  expect(a.events.slice(1)).toEqual([['app-event', { app: 'com.example', event: 'state', data: { on: true } }], ['app-gap', { app: 'com.example' }]]);
  expect(b.events.slice(1)).toEqual([]);
});

test('without live news there is nowhere to say what is listened to; the stream has its number for the wall tablet', async () => {
  const s = await setup();
  const one = await s.paired('use');
  const stream = await s.listen(one.cookie);
  expect(stream.events[0]![1]).toHaveProperty('stream');
  expect((await one.as('POST', '/api/app-live', { stream: 'x', wants: [] })).status).toBe(404);
});

test('other dashboards, another key or a new connection with the hub reach the live news', async () => {
  const f = fakeLive();
  const s = await setup({ appLive: f.live });
  // the connection of the app with the hub began when it started
  expect(f.calls).toContainEqual(['restart']);
  f.calls.length = 0;
  s.layouts.put(0, { knows: ['widget'], layouts: { [HOMEY_ID]: hubLayout([overview(null)]) }, sectionSeeds: {} });
  expect(f.calls).toEqual([['placed']]);
  await s.flowKey.set('k'.repeat(30));
  expect(f.calls).toEqual([['placed'], ['restart']]);
});

test('a stream that does not keep up gets no news of apps and is not closed for it; once it caught up it hears what it missed', () => {
  const written: string[] = [];
  const response = { writableLength: 0, writableEnded: false, destroyed: false, write: (text: string) => { written.push(text); return true; } };
  const stream = { response, missed: new Set<string>() };
  writeNews(stream, 'com.example', 'app-event', '{"a":1}');
  response.writableLength = NEWS_LAG + 1;
  writeNews(stream, 'com.example', 'app-event', '{"a":2}');
  writeNews(stream, 'org.radio', 'app-gap', '{"app":"org.radio"}');
  catchUp(stream);
  expect(written).toEqual(['event: app-event\ndata: {"a":1}\n\n']);
  response.writableLength = 0;
  catchUp(stream);
  writeNews(stream, 'com.example', 'app-event', '{"a":3}');
  expect(written.slice(1)).toEqual([
    'event: app-gap\ndata: {"app":"com.example"}\n\n', 'event: app-gap\ndata: {"app":"org.radio"}\n\n', 'event: app-event\ndata: {"a":3}\n\n',
  ]);
});

test('the weather and the energy of the hub come to every paired device, only what the dashboard uses, kept a while', async () => {
  const s = await setup({ timeZone: () => 'Europe/Amsterdam' });
  expect((await s.call('GET', '/api/weather')).status).toBe(401);
  const { as } = await s.paired('use');
  const weather = await as('GET', '/api/weather');
  expect(weather.status).toBe(200);
  expect(weather.body).toEqual({ weather: { temperature: 3, iconId: 'clear_day', when: '2026-11-25T23:00:00.000Z', forecast: [], forecastHourly: [] } });
  await as('GET', '/api/weather');
  expect(s.hub.readWeather).toHaveBeenCalledTimes(1);
  const energy = await as('GET', '/api/energy?period=week');
  expect(energy.status).toBe(200);
  expect(JSON.stringify(energy.body)).not.toContain('MeasurePower');
  expect((energy.body as { report: { electricity: { consumedPeriod: number } } }).report.electricity.consumedPeriod).toBe(4.8);
  expect(s.hub.readEnergy).toHaveBeenCalledWith('week', 'Europe/Amsterdam');
  await as('GET', '/api/energy?period=week');
  expect(s.hub.readEnergy).toHaveBeenCalledTimes(1);
  expect((await as('GET', '/api/energy?period=year')).status).toBe(400);
});

test('a hub that may not, or has no weather, is said as such and not kept', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  s.hub.weather = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  expect((await as('GET', '/api/weather')).body).toEqual({ error: 'no-right' });
  s.hub.weather = Object.assign(new Error('none'), { statusCode: 404 });
  expect((await as('GET', '/api/weather')).status).toBe(404);
  s.hub.weather = { temperature: 1 };
  expect((await as('GET', '/api/weather')).status).toBe(200);
  s.hub.energy = new Error('away');
  expect((await as('GET', '/api/energy?period=day')).status).toBe(502);
});

test('one report is kept per period, the one of now: what was read of yesterday is gone', async () => {
  let at = Date.UTC(2026, 10, 25, 23, 57);
  const s = await setup({ timeZone: () => 'UTC', now: () => at });
  const { as } = await s.paired('use');
  await as('GET', '/api/energy?period=day');
  at = Date.UTC(2026, 10, 26, 0, 1);
  await as('GET', '/api/energy?period=day');
  expect(s.hub.readEnergy).toHaveBeenCalledTimes(2);
  // within the while it would be kept, but it is no longer there
  at = Date.UTC(2026, 10, 25, 23, 58);
  await as('GET', '/api/energy?period=day');
  expect(s.hub.readEnergy).toHaveBeenCalledTimes(3);
});

test('the calendars come to every paired device, as the page reads them, and never with a link', async () => {
  const read = vi.fn((): CalendarsRead => ({
    timeZone: 'Europe/Amsterdam',
    calendars: [
      { id: 'c-1', name: 'Gezin', colour: 1, source: 'link', updatedAt: 5, problem: null, events: [{ title: 'Tandarts', location: 'Dorpsstraat 12', start: 10, end: 20 }, { title: 'Oud papier', startDate: '2026-11-30', endDate: '2026-12-01' }] },
      { id: 'app:no.runely.calendar:Sport', name: 'Sport', colour: 3, source: 'app', updatedAt: null, problem: 'unreachable', events: [] },
    ],
  }));
  const s = await setup({ calendars: { read } });
  expect((await s.call('GET', '/api/calendar')).status).toBe(401);
  const { as } = await s.paired('use');
  const answer = await as('GET', '/api/calendar');
  expect(answer.status).toBe(200);
  expect(answer.body).toEqual({
    calendar: {
      timeZone: 'Europe/Amsterdam',
      calendars: [
        { id: 'c-1', name: 'Gezin', colour: 1, source: 'link', updatedAt: 5, problem: null },
        { id: 'app:no.runely.calendar:Sport', name: 'Sport', colour: 3, source: 'app', updatedAt: null, problem: 'unreachable' },
      ],
      events: [
        { calendar: 'c-1', title: 'Tandarts', location: 'Dorpsstraat 12', start: 10, end: 20 },
        { calendar: 'c-1', title: 'Oud papier', location: null, startDate: '2026-11-30', endDate: '2026-12-01' },
      ],
    },
  });
  // without the calendars of the app: there are none on this hub
  const without = await setup();
  const away = await without.paired('use');
  expect((await away.as('GET', '/api/calendar')).status).toBe(404);
});

test('the moods, the variables, who is home and the timeline come to every paired device, only what the widgets use', async () => {
  const s = await setup();
  for (const path of ['/api/moods', '/api/logic', '/api/people', '/api/timeline']) expect((await s.call('GET', path)).status).toBe(401);
  const { as } = await s.paired('use');
  const moods = (await as('GET', '/api/moods')).body as { moods: unknown[] };
  expect(moods.moods).toHaveLength(6);
  // the names of the states a mood sets, never their values
  expect(moods.moods[0]).toEqual({ id: 'mood-evening', name: 'Avond', zone: 'living', devices: { 'living-ceiling': ['onoff', 'dim'], 'living-reading': ['onoff', 'dim'], 'living-mood': ['onoff', 'dim'] } });
  expect(JSON.stringify(moods)).not.toMatch(/0\.4|preset|armed/);
  const logic = (await as('GET', '/api/logic')).body as { variables: unknown[] };
  expect(logic.variables.slice(0, 2)).toEqual([{ id: 'var-holiday', name: 'Vakantiestand', type: 'boolean', value: false }, { id: 'var-guests', name: 'Gasten', type: 'boolean', value: true }]);
  // each with a word, and not who is switched off
  expect((await as('GET', '/api/people')).body).toEqual({ people: [
    { id: 'user-1', name: 'Sanne', state: 'home' }, { id: 'user-2', name: 'Joris', state: 'away' }, { id: 'user-3', name: 'Mila', state: 'asleep' }, { id: 'user-4', name: 'Oma Wil', state: 'unknown' },
  ] });
  const timeline = (await as('GET', '/api/timeline')).body as { notifications: { id: string }[]; owners: unknown[] };
  expect(timeline.notifications.map((notice) => notice.id)).toEqual(['note-1', 'note-2', 'note-3', 'note-4', 'note-5', 'note-6']);
  expect(timeline.notifications[0]).toEqual({ id: 'note-1', ownerUri: 'homey:manager:flow', ownerName: 'Flows', dateCreated: '2026-12-07T11:57:00.000Z', excerpt: 'De **wasmachine** is klaar' });
  expect(timeline.owners).toEqual([{ id: 'homey:manager:flow', name: 'Flows' }, { id: 'homey:app:com.example.weather', name: 'Weerbericht' }, { id: 'homey:manager:energy', name: 'Energie' }]);
});

test('the timeline gives the newest fifty', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  s.hub.widgets.notifications = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`n${i}`,
    { id: `n${i}`, ownerUri: 'homey:manager:flow', ownerName: 'Flows', dateCreated: new Date(Date.UTC(2026, 11, 7, 12) - (59 - i) * 60_000).toISOString(), excerpt: `Melding ${i}` }]));
  const ids = ((await as('GET', '/api/timeline')).body as { notifications: { id: string }[] }).notifications.map((notice) => notice.id);
  expect([ids.length, ids[0], ids.at(-1)]).toEqual([50, 'n59', 'n10']);
});

test('the timeline gives the newest fifty of every sender, so a widget of one sender shows fifty too; the newest are never lost', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  const { as } = await s.paired('use');
  const notice = (i: number, owner: string, minutesAgo: number) => [`n${i}`,
    { id: `n${i}`, ownerUri: owner, ownerName: owner, dateCreated: new Date(Date.UTC(2026, 11, 7, 12) - minutesAgo * 60_000).toISOString(), excerpt: `Melding ${i}` }];
  // a sender that sends a lot lately, and one that sent before
  s.hub.widgets.notifications = Object.fromEntries([
    ...Array.from({ length: 10 }, (_, i) => notice(100 + i, 'homey:app:quiet', 500 + i)),
    ...Array.from({ length: 60 }, (_, i) => notice(i, 'homey:manager:flow', 60 - i)),
  ]);
  const read = async () => ((await as('GET', '/api/timeline')).body as { notifications: { id: string; ownerUri: string }[] }).notifications;
  const first = await read();
  expect(first.filter((one) => one.ownerUri === 'homey:app:quiet')).toHaveLength(10);
  expect(first.filter((one) => one.ownerUri === 'homey:manager:flow')).toHaveLength(50);
  expect(first[0]!.id).toBe('n59');
  // a hub with a great many, oldest first: the newest are given
  s.hub.widgets.notifications = Object.fromEntries(Array.from({ length: 800 }, (_, i) => notice(i, 'homey:manager:flow', 800 - i)));
  at += 10_001;
  expect((await read())[0]!.id).toBe('n799');
});

test('the hub is asked once for every tablet: moods and users kept 30 seconds, variables and the timeline 10', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  const { as } = await s.paired('use');
  const all = async () => { for (const path of ['/api/moods', '/api/logic', '/api/people', '/api/timeline']) expect((await as('GET', path)).status).toBe(200); };
  const asked = () => [s.hub.readMoods, s.hub.readVariables, s.hub.readPeople, s.hub.readTimeline, s.hub.readTimelineOwners].map((read) => read.mock.calls.length);
  await all();
  await all();
  expect(asked()).toEqual([1, 1, 1, 1, 1]);
  at = 11_000;
  await all();
  expect(asked()).toEqual([1, 2, 1, 2, 2]);
  at = 31_000;
  await all();
  expect(asked()).toEqual([2, 3, 2, 3, 3]);
});

test('a read of the variables that began before a change is not kept after it: the next tablet hears the change', async () => {
  const s = await setup();
  const one = await s.paired('use', 'Tablet');
  const two = await s.paired('use', 'Telefoon');
  widgetHouse(s);
  // a read that is slow to come, of the variables as they were
  const before = s.hub.readVariables.getMockImplementation()!;
  const old = await before();
  let come: () => void = () => {};
  s.hub.readVariables.mockImplementationOnce(async () => { await new Promise<void>((done) => { come = done; }); return old; });
  const slow = two.as('GET', '/api/logic');
  await until('the hub is asked', () => s.hub.readVariables.mock.calls.length > 0);
  expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(200);
  come();
  await slow;
  const reads = s.hub.readVariables.mock.calls.length;
  await one.as('GET', '/api/logic');
  expect(s.hub.readVariables.mock.calls.length).toBe(reads + 1);
});

test('a hub that may not, or has no such manager, is said as such and not kept', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  s.hub.widgets.users = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  expect((await as('GET', '/api/people')).body).toEqual({ error: 'no-right' });
  s.hub.widgets.moods = Object.assign(new Error('This hub has no such manager'), { statusCode: 404 });
  expect((await as('GET', '/api/moods')).status).toBe(404);
  s.hub.widgets.notifications = new Error('away');
  expect((await as('GET', '/api/timeline')).status).toBe(502);
  s.hub.widgets.users = {};
  expect((await as('GET', '/api/people')).body).toEqual({ people: [] });
});

/** A house with a moods widget for one room and Logic widgets with and without Adjust. */
function widgetHouse(s: { layouts: { get(): { revision: number }; put(base: number, doc: unknown): unknown } }, moods: Record<string, string | boolean> = { zone: 'living' }) {
  const tile = (id: string, widget: string, settings: Record<string, string | boolean>) => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings });
  s.layouts.put(s.layouts.get().revision, { knows: ['widget'], sectionSeeds: {}, layouts: { [HOMEY_ID]: hubLayout([overview([ownSection('own:s1', [
    tile('m1', 'mood', moods),
    tile('l1', 'logic', { variables: 'var-holiday,var-target,var-status', adjust: true }),
    tile('l2', 'logic', { variables: 'var-guests', adjust: false }),
  ])])]) } });
}

test('a mood is set by the app only when it can stand in a moods widget of the house, and one that guards asks first', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  expect((await s.call('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(401);
  const paired = await s.paired('use');
  // one question every two seconds: never too many
  const as: typeof paired.as = (...args) => { at += 2_001; return paired.as(...args); };
  // a lamp the app knows, and a door it does not
  s.hub.widgets.moods = {
    'mood-calm': { id: 'mood-calm', name: 'Rustig', zone: 'living', devices: { 'device-1': { state: { onoff: true, dim: 0.3 } } } },
    'mood-out': { id: 'mood-out', name: 'Weg', zone: 'living', devices: { 'device-1': { state: { onoff: false } }, 'door-x': { state: { locked: false } } } },
    'mood-bed': { id: 'mood-bed', name: 'Bed', zone: 'bedroom', devices: { 'device-1': { state: { onoff: false } } } },
  };
  // not in a widget: as if it were not there, so the page does not speak of rights
  expect((await as('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(404);
  widgetHouse(s);
  expect((await as('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(200);
  expect(s.hub.setMood).toHaveBeenCalledWith('mood-calm');
  // read afresh: what it sets now counts, and the question comes first
  expect((await as('POST', '/api/mood', { id: 'mood-out' })).body).toEqual({ error: 'confirm' });
  expect((await as('POST', '/api/mood', { id: 'mood-out', confirmed: 'yes' })).status).toBe(409);
  expect((await as('POST', '/api/mood', { id: 'mood-out', confirmed: true })).status).toBe(200);
  // what it sets cannot be read: as if it guards
  s.hub.widgets.moods = { ...(s.hub.widgets.moods as object), 'mood-calm': { id: 'mood-calm', name: 'Rustig', zone: 'living' } };
  expect((await as('POST', '/api/mood', { id: 'mood-calm' })).body).toEqual({ error: 'confirm' });
  // of another room, or not chosen
  expect((await as('POST', '/api/mood', { id: 'mood-bed' })).body).toEqual({ error: 'not-placed' });
  widgetHouse(s, { zone: 'living', moods: 'mood-out' });
  expect((await as('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(404);
  expect((await as('POST', '/api/mood', { id: 'gone' })).body).toEqual({ error: 'unknown-mood' });
  expect(s.hub.setMood.mock.calls).toEqual([['mood-calm'], ['mood-out']]);
  s.hub.widgets.moods = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  expect((await as('POST', '/api/mood', { id: 'mood-out', confirmed: true })).body).toEqual({ error: 'no-right' });
  expect(s.said.join('\n')).not.toMatch(/Rustig|Weg|mood-/);
});

test('a variable is changed by the app only of its own kind, in a Logic widget of the house with Adjust on, never text', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  expect((await s.call('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(401);
  const paired = await s.paired('use');
  // one question every two seconds: never too many
  const as: typeof paired.as = (...args) => { at += 2_001; return paired.as(...args); };
  widgetHouse(s);
  expect((await as('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(200);
  expect((await as('POST', '/api/logic', { id: 'var-target', value: 21.5 })).status).toBe(200);
  expect(s.hub.setVariable.mock.calls).toEqual([['var-holiday', true], ['var-target', 21.5]]);
  expect((await as('POST', '/api/logic', { id: 'var-holiday', value: 1 })).body).toEqual({ error: 'bad-value' });
  expect((await as('POST', '/api/logic', { id: 'var-target', value: 'warm' })).body).toEqual({ error: 'bad-value' });
  expect((await as('POST', '/api/logic', { id: 'var-status', value: 'Weg' })).body).toEqual({ error: 'bad-value' });
  expect(await as('POST', '/api/logic', { id: 'var-guests', value: false })).toMatchObject({ status: 404, body: { error: 'not-placed' } });
  expect((await as('POST', '/api/logic', { id: 'var-washes', value: 4 })).body).toEqual({ error: 'not-placed' });
  expect((await as('POST', '/api/logic', { id: 'gone', value: true })).body).toEqual({ error: 'unknown-variable' });
  expect(s.hub.setVariable).toHaveBeenCalledTimes(2);
  expect(s.said.join('\n')).not.toMatch(/Vakantiestand|21\.5|var-/);
});

test('what the hub refuses to set is said as a no of the right; while the app renews its own right that is no answer, to read neither', async () => {
  const s = await setup();
  const { as } = await s.paired('use');
  s.hub.widgets.moods = { 'mood-calm': { id: 'mood-calm', name: 'Rustig', zone: 'living', devices: { 'device-1': { state: { onoff: true } } } } };
  widgetHouse(s);
  const refused = Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  const renewing = Object.assign(new Error('Session expired'), { statusCode: 401 });
  s.hub.setMood.mockRejectedValueOnce(refused);
  expect(await as('POST', '/api/mood', { id: 'mood-calm' })).toMatchObject({ status: 403, body: { error: 'no-right' } });
  s.hub.setMood.mockRejectedValueOnce(renewing);
  expect(await as('POST', '/api/mood', { id: 'mood-calm' })).toMatchObject({ status: 502, body: { error: 'hub-refused' } });
  s.hub.setVariable.mockRejectedValueOnce(refused);
  expect(await as('POST', '/api/logic', { id: 'var-holiday', value: true })).toMatchObject({ status: 403, body: { error: 'no-right' } });
  s.hub.setVariable.mockRejectedValueOnce(renewing);
  expect(await as('POST', '/api/logic', { id: 'var-holiday', value: true })).toMatchObject({ status: 502, body: { error: 'hub-refused' } });
  s.hub.widgets.users = renewing;
  expect(await as('GET', '/api/people')).toMatchObject({ status: 502, body: { error: 'hub-refused' } });
});

test('a device asks to set at most five moods and five variables in ten seconds, counted before the hub is asked; another device is not held up', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  const one = await s.paired('use', 'Tablet');
  const two = await s.paired('use', 'Telefoon');
  s.hub.widgets.moods = { 'mood-calm': { id: 'mood-calm', name: 'Rustig', zone: 'living', devices: { 'device-1': { state: { onoff: true } } } } };
  widgetHouse(s);
  for (let i = 0; i < 5; i += 1) expect((await one.as('POST', '/api/mood', { id: i < 3 ? 'gone' : 'mood-calm' })).status).not.toBe(429);
  const read = s.hub.readMoods.mock.calls.length;
  expect(await one.as('POST', '/api/mood', { id: 'mood-calm' })).toMatchObject({ status: 429, body: { error: 'too-many' } });
  expect(s.hub.readMoods.mock.calls.length).toBe(read);
  expect((await two.as('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(200);
  // what is not right counts as well, and asks the hub no more
  for (let i = 0; i < 5; i += 1) expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: 'no' })).body).toEqual({ error: 'bad-value' });
  const variables = s.hub.readVariables.mock.calls.length;
  expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: true })).body).toEqual({ error: 'too-many' });
  expect(s.hub.readVariables.mock.calls.length).toBe(variables);
  at = 10_001;
  expect((await one.as('POST', '/api/mood', { id: 'mood-calm' })).status).toBe(200);
  expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(200);
});

test('a device unpaired while the hub was read sets nothing', async () => {
  const s = await setup();
  s.hub.widgets.moods = { 'mood-calm': { id: 'mood-calm', name: 'Rustig', zone: 'living', devices: { 'device-1': { state: { onoff: true } } } } };
  widgetHouse(s);
  const cases = [[s.hub.readMoods, '/api/mood', { id: 'mood-calm' }], [s.hub.readVariables, '/api/logic', { id: 'var-holiday', value: true }]] as const;
  for (const [read, path, body] of cases) {
    const { as } = await s.paired('use');
    const before = read.getMockImplementation()!;
    read.mockImplementationOnce(async () => { for (const device of s.pairing.list()) s.pairing.remove(device.id); return before(); });
    expect((await as('POST', path, body)).status).toBe(401);
  }
  expect(s.hub.setMood).not.toHaveBeenCalled();
  expect(s.hub.setVariable).not.toHaveBeenCalled();
});

test('a device changes at most five variables in ten seconds; another device is not held up by it', async () => {
  let at = 0;
  const s = await setup({ now: () => at });
  const one = await s.paired('use', 'Tablet');
  const two = await s.paired('use', 'Telefoon');
  widgetHouse(s);
  for (let i = 0; i < 5; i += 1) expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: i % 2 === 0 })).status).toBe(200);
  expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: true })).body).toEqual({ error: 'too-many' });
  expect((await two.as('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(200);
  at = 10_001;
  expect((await one.as('POST', '/api/logic', { id: 'var-holiday', value: true })).status).toBe(200);
});
