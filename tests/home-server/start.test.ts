import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { createOwnClient, filesOf, startHomeServer, type HomeySdk } from '../../src/home-server';
import camperRaw from '../../src/mock/fixtures/camper.raw.json';
import { camperSnapshot, fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { readQr } from '../helpers/qr-reader';

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const act of cleanup.splice(0)) await act(); });

function sdk(values: Record<string, unknown> = {}) {
  const homey: HomeySdk & { values: Record<string, unknown> } = {
    version: '13.5.5', values,
    settings: { get: (key) => values[key], set: (key, value) => { values[key] = structuredClone(value); } },
    api: { getOwnerApiToken: vi.fn(async () => 'owner-token'), getLocalUrl: vi.fn(async () => 'http://127.0.0.1:80') },
    cloud: { getHomeyId: vi.fn(async () => HOMEY_ID), getLocalAddress: vi.fn(async () => '192.168.1.20:80') },
  };
  return homey;
}

function folder() {
  const path = mkdtempSync(join(tmpdir(), 'mh-'));
  cleanup.push(() => rmSync(path, { recursive: true, force: true }));
  mkdirSync(join(path, 'public', 'assets'), { recursive: true });
  writeFileSync(join(path, 'public', 'index.html'), '<mh-app></mh-app>');
  writeFileSync(join(path, 'public', 'assets', 'main.js'), 'export {}');
  writeFileSync(join(path, 'public', 'manifest.webmanifest'), '{}');
  writeFileSync(join(path, 'secret.json'), '{}');
  return join(path, 'public');
}

test('files come from the folder only, with their type', async () => {
  const file = filesOf(folder());
  expect((await file('/index.html'))!.type).toBe('text/html; charset=utf-8');
  expect(new TextDecoder().decode((await file('/assets/main.js'))!.body)).toBe('export {}');
  expect((await file('/manifest.webmanifest'))!.type).toBe('application/manifest+json; charset=utf-8');
  for (const path of ['/../secret.json', '/assets/../../secret.json', '/nothing.js', '/assets', '/index.php', '']) expect([path, await file(path)]).toEqual([path, null]);
});

test('the app starts, shows its address, pairs and keeps that over a restart', async () => {
  const homey = sdk();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  const app = await start();
  const base = () => `http://127.0.0.1:${app.port()}`;
  expect(await app.address()).toBe('http://192.168.1.20:0');
  const page = await fetch(`${base()}/`);
  expect([page.status, await page.text()]).toEqual([200, '<mh-app></mh-app>']);
  const { code } = app.newCode('edit');
  const pair = await fetch(`${base()}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base() }, body: JSON.stringify({ code, name: 'Laptop' }) });
  expect(pair.status).toBe(200);
  const cookie = pair.headers.get('set-cookie')!.split(';')[0]!;
  expect(app.devices()).toMatchObject([{ name: 'Laptop', role: 'edit' }]);
  expect(JSON.stringify(homey.values)).not.toContain(cookie.split('=')[1]);
  await app.close();

  const again = await start();
  cleanup.push(() => again.close());
  const session = await fetch(`http://127.0.0.1:${again.port()}/api/session`, { headers: { cookie } });
  expect(await session.json()).toMatchObject({ paired: true, homeyId: HOMEY_ID });
  expect(again.removeDevice(again.devices()[0]!.id)).toBe(true);
});

test('without internet the id of the hub is the one that was kept', async () => {
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.cloud.getHomeyId = vi.fn(async () => { throw new Error('offline'); });
  homey.cloud.getLocalAddress = vi.fn(async () => { throw new Error('offline'); });
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect(await app.address()).toBeNull();
  const { code } = app.newCode('use');
  const base = `http://127.0.0.1:${app.port()}`;
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'x' }) });
  const session = await fetch(`${base}/api/session`, { headers: { cookie: pair.headers.get('set-cookie')!.split(';')[0]! } });
  expect(await session.json()).toMatchObject({ homeyId: HOMEY_ID });
});

test('the client of the app uses the local address and the token of the app, never an address on the internet', async () => {
  const made: Record<string, unknown>[] = [];
  const raw = camperRaw as unknown as Record<string, Record<string, unknown>>;
  class FakeApi {
    sessions = { getSessionMe: async () => ({ scopes: ['homey'] }) };
    devices = { getDevices: async () => raw['devices'], connect: async () => {}, on: () => {}, setCapabilityValue: vi.fn(async () => {}) };
    zones = { getZones: async () => raw['zones'] };
    system = { getInfo: async () => ({ wifiAddress: '192.168.1.20' }) };
    flow = { getFlows: async () => raw['flows'], getAdvancedFlows: async () => raw['advancedFlows'], triggerFlow: async () => {}, triggerAdvancedFlow: async () => {} };
    insights = { getLogs: async () => ({}), getLogEntries: async () => null };
    constructor(options: Record<string, unknown>) { made.push(options); }
    on() {}
    destroy() {}
  }
  const homey = sdk();
  const client = await createOwnClient(homey, FakeApi as unknown as Parameters<typeof createOwnClient>[1], HOMEY_ID);
  const snapshot = await client.connect();
  cleanup.push(() => client.disconnect());
  expect(made).toMatchObject([{ token: 'owner-token', baseUrl: 'http://127.0.0.1:80', properties: { id: HOMEY_ID, softwareVersion: '13.5.5' } }]);
  expect(snapshot.homeyId).toBe(HOMEY_ID);
  expect(Object.keys(snapshot.devices).length).toBeGreaterThan(10);
});

test('it does not wait for the internet: with a kept id it is there at once', async () => {
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.cloud.getHomeyId = vi.fn(() => new Promise<string>(() => {}));
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect((await fetch(`http://127.0.0.1:${app.port()}/`)).status).toBe(200);
});

test('also without a kept id the dashboard is there; the hub follows as soon as its id is known', async () => {
  const homey = sdk();
  let answer: (id: string) => void = () => {};
  homey.cloud.getHomeyId = vi.fn(() => new Promise<string>((done) => { answer = done; }));
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect((await fetch(`http://127.0.0.1:${app.port()}/`)).status).toBe(200);
  answer(HOMEY_ID);
  await vi.waitFor(() => expect(homey.values['homeyId']).toBe(HOMEY_ID));
});

test('what goes wrong with the connection is told in the log, without the token', async () => {
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.api.getLocalUrl = vi.fn(async () => 'http://10.0.0.1:80/some/path?token=owner-token');
  const log = vi.fn();
  class FakeApi {
    sessions = { getSessionMe: async () => { throw new Error('ECONNREFUSED owner-token'); } };
    on() {}
    destroy() {}
  }
  const app = await startHomeServer({ homey, HomeyAPIV3Local: FakeApi as unknown as Parameters<typeof createOwnClient>[1], folder: folder(), port: 0, log });
  cleanup.push(() => app.close());
  await vi.waitFor(() => expect(log.mock.calls.flat().join(' ')).toContain('No connection'));
  const told = log.mock.calls.flat().join(' ');
  expect(told).toContain('http://10.0.0.1:80');
  for (const secret of ['owner-token', 'some/path']) expect(told).not.toContain(secret);
});

test('what a flow said of the night outlives a restart of the app', async () => {
  const homey = sdk();
  const path = folder();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: path, port: 0 });
  const app = await start();
  app.setNight(true);
  expect(homey.values['wallNight']).toMatchObject({ night: true });
  await app.close();
  const again = await start();
  cleanup.push(() => again.close());
  expect(again.night()).toMatchObject({ night: true });
});

test('another version of the dashboard has another mark; one that cannot be read has none', async () => {
  const path = folder();
  const start = async () => {
    const app = await startHomeServer({ homey: sdk(), createClient: async () => fakeHub(), folder: path, port: 0 });
    const build = app.build();
    await app.close();
    return build;
  };
  const first = await start();
  expect(first).toMatch(/^[0-9a-f]{16}$/);
  expect(await start()).toBe(first);
  writeFileSync(join(path, 'index.html'), '<mh-app>2</mh-app>');
  expect(await start()).not.toBe(first);
  rmSync(join(path, 'index.html'));
  expect(await start()).toBe('');
});

// ----- the key for flows -----

const FLOW_KEY = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:11111111-2222-3333-4444-555555555555:0123456789abcdef';

/** A hub that answers over HTTP, as the local address does. */
async function httpHub(key: string) {
  const heard: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => { body += part.toString('utf8'); });
    request.on('end', () => {
      heard.push({ method: request.method!, url: request.url!, headers: request.headers, body });
      const ok = request.headers.authorization === `Bearer ${key}`;
      response.writeHead(ok ? 200 : 401, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(!ok ? { error: 'invalid_token' } : request.method === 'GET' ? { intersectedScopes: ['homey.flow.start'] } : {}));
    });
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', () => done()); });
  cleanup.push(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));
  return { heard, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

test('the key for flows goes to the hub itself and nowhere else, also after a restart', async () => {
  const remote = await httpHub(FLOW_KEY);
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.api.getLocalUrl = vi.fn(async () => remote.url);
  const log = vi.fn();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub({ ...camperSnapshot(), scopes: ['homey.device', 'homey.flow.readonly'] }), folder: folder(), port: 0, log });
  const first = await start();
  expect([first.flowKey(), await first.setFlowKey('verkeerd'), await first.setFlowKey(FLOW_KEY.replace('a', 'b'))]).toEqual(['none', 'not-a-key', 'refused']);
  expect([await first.setFlowKey(FLOW_KEY), first.flowKey()]).toEqual(['works', 'works']);
  expect(remote.heard.at(-1)).toMatchObject({ method: 'GET', url: '/api/manager/sessions/session/me', headers: { authorization: `Bearer ${FLOW_KEY}`, 'x-homey-id': HOMEY_ID } });
  await first.close();

  const app = await start();
  cleanup.push(() => app.close());
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('use');
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });
  const cookie = (await post('/api/pair', { code, name: 'x' })).headers.get('set-cookie')!.split(';')[0]!;
  const flow = camperSnapshot().flows.find((f) => f.startable && f.kind === 'flow')!;
  expect((await post('/api/flow', { id: flow.id }, { cookie })).status).toBe(200);
  expect(remote.heard.at(-1)).toMatchObject({ method: 'POST', url: `/api/manager/flow/flow/${flow.id}/trigger`, body: '{}', headers: { authorization: `Bearer ${FLOW_KEY}`, 'content-type': 'application/json' } });
  app.removeFlowKey();
  expect([app.flowKey(), JSON.stringify(homey.values).includes(FLOW_KEY)]).toEqual(['none', false]);
  expect(JSON.stringify(log.mock.calls)).not.toContain('aaaaaaaa');
});

test('a hub that sends somewhere else does not get the key sent there', async () => {
  const elsewhere = await httpHub(FLOW_KEY);
  const server = createServer((_request, response) => { response.writeHead(302, { location: `${elsewhere.url}/api/manager/sessions/session/me` }); response.end(); });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', () => done()); });
  cleanup.push(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.api.getLocalUrl = vi.fn(async () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect([await app.setFlowKey(FLOW_KEY), elsewhere.heard, app.flowKey()]).toEqual(['unreachable', [], 'none']);
});

test('an SDK that does not answer does not keep one waiting either', async () => {
  const homey = sdk({ homeyId: HOMEY_ID, flowKey: { key: FLOW_KEY, wide: false } });
  homey.api.getLocalUrl = vi.fn(() => new Promise<string>(() => {}));
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0, hubTimeout: 50 });
  cleanup.push(() => app.close());
  expect(await app.setFlowKey(FLOW_KEY)).toBe('unreachable');
});

test('the address of the hub is asked once; after a request that failed again', async () => {
  const remote = await httpHub(FLOW_KEY);
  const homey = sdk({ homeyId: HOMEY_ID });
  const gone = createServer();
  await new Promise<void>((done) => { gone.listen(0, '127.0.0.1', () => done()); });
  const old = `http://127.0.0.1:${(gone.address() as AddressInfo).port}`;
  await new Promise<void>((done) => { gone.close(() => done()); });
  homey.api.getLocalUrl = vi.fn(async () => old);
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect(await app.setFlowKey(FLOW_KEY)).toBe('unreachable');
  homey.api.getLocalUrl = vi.fn(async () => remote.url);
  expect([await app.setFlowKey(FLOW_KEY), await app.setFlowKey(FLOW_KEY), vi.mocked(homey.api.getLocalUrl).mock.calls.length]).toEqual(['works', 'works', 1]);
});

test('the end of the waiting says nothing after an answer came', async () => {
  const remote = await httpHub(FLOW_KEY);
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.api.getLocalUrl = vi.fn(async () => remote.url);
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  cleanup.push(() => process.off('unhandledRejection', unhandled));
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0, hubTimeout: 300 });
  cleanup.push(() => app.close());
  expect([await app.setFlowKey(FLOW_KEY), await app.setFlowKey(FLOW_KEY)]).toEqual(['works', 'works']);
  await new Promise((done) => { setTimeout(done, 450); });
  expect(unhandled).not.toHaveBeenCalled();
});

test('a hub that does not answer does not keep one waiting', async () => {
  const server = createServer(() => {});
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', () => done()); });
  cleanup.push(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));
  const homey = sdk({ homeyId: HOMEY_ID });
  homey.api.getLocalUrl = vi.fn(async () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0, hubTimeout: 50 });
  cleanup.push(() => app.close());
  expect(await app.setFlowKey(FLOW_KEY)).toBe('unreachable');
});

test('what the settings show for another device belongs together: the code, the address with it and the QR code', async () => {
  const app = await startHomeServer({ homey: sdk(), createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  const made = await app.code('scan', null, false);
  expect(made).toMatchObject({ role: 'edit', address: 'http://192.168.1.20:0', link: `http://192.168.1.20:0/#pair=${made.code}` });
  expect(readQr(made.qr!)).toBe(made.link);
  expect(await app.code('scan', null, false)).toEqual(made);
  expect((await app.code('here', 'use', false)).code).not.toBe(made.code);
  expect(app.codes()).toMatchObject({ scan: { open: { serial: made.serial } }, here: { open: { role: 'use' } } });
  expect(JSON.stringify(app.codes())).not.toContain(made.code);
  expect((await app.code('scan', 'use', true)).code).not.toBe(made.code);
});

test('a hub that does not tell its address has a code all the same, without a QR code', async () => {
  const homey = sdk();
  homey.cloud.getLocalAddress = vi.fn(async () => { throw new Error('offline'); });
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect(await app.code('scan', null, false)).toMatchObject({ code: expect.stringMatching(/^\d{6}$/), address: null, link: null, qr: null });
});

test('a hub that is slow with its address has the one it had, and asks once at a time', async () => {
  const homey = sdk();
  const path = folder();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: path, port: 0, addressTimeout: 20 });
  const app = await start();
  expect(await app.address()).toBe('http://192.168.1.20:0');
  await app.close();
  let answer: (address: string) => void = () => {};
  homey.cloud.getLocalAddress = vi.fn(() => new Promise<string>((done) => { answer = done; }));
  const again = await start();
  cleanup.push(() => again.close());
  expect(await again.address()).toBe('http://192.168.1.20:0');
  expect(await again.address()).toBe('http://192.168.1.20:0');
  expect(homey.cloud.getLocalAddress).toHaveBeenCalledOnce();
  // nobody waits for the same silence twice
  const before = performance.now();
  for (let i = 0; i < 20; i += 1) await again.address();
  expect(performance.now() - before).toBeLessThan(100);
  answer('192.168.1.30:80');
  await vi.waitFor(() => expect(homey.values['homeAddress']).toBe('192.168.1.30'));
});

test.each(['', '2001:db8::1', 'evil.example.com:80', 'a b', '8.8.8.8'])('what is no address on the own network is not shown: %s', async (address) => {
  const homey = sdk({ homeAddress: address });
  homey.cloud.getLocalAddress = vi.fn(async () => address);
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  expect(await app.address()).toBeNull();
});

test('the right of a device can be changed', async () => {
  const app = await startHomeServer({ homey: sdk(), createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = await app.code('scan', 'use', false);
  await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'Tablet' }) });
  expect(app.codes().scan.used).toMatchObject({ name: 'Tablet' });
  expect(app.setRole(app.devices()[0]!.id, 'edit')).toBe(true);
  expect(app.devices()).toMatchObject([{ name: 'Tablet', role: 'edit' }]);
});

test('the buttons come from the flow card, are there after a restart, and the settings know their names', async () => {
  let values = [{ button: 'Film kijken' }];
  const trigger = vi.fn(async () => {});
  const getTriggerCard = vi.fn(() => ({ getArgumentValues: async () => values, on: () => {}, registerRunListener: () => {}, trigger }));
  const homey: HomeySdk & { values: Record<string, unknown> } = { ...sdk(), flow: { getTriggerCard } };
  const path = folder();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: path, port: 0 });
  const app = await start();
  expect(getTriggerCard).toHaveBeenCalledWith('dashboard_button');
  await vi.waitFor(() => expect(app.buttons()).toEqual(['Film kijken']));
  expect(homey.values['dashboardButtons']).toEqual(['Film kijken']);
  await app.close();
  values = [];
  const again = await start();
  cleanup.push(() => again.close());
  await vi.waitFor(() => expect(again.buttons()).toEqual([]));
});

test('an app without the flow card, or with one that does not work, starts all the same', async () => {
  for (const flow of [undefined, { getTriggerCard: () => { throw new Error('Invalid Flow Card ID'); } }]) {
    const app = await startHomeServer({ homey: { ...sdk(), ...(flow ? { flow } : {}) }, createClient: async () => fakeHub(), folder: folder(), port: 0 });
    cleanup.push(() => app.close());
    expect(app.buttons()).toEqual([]);
  }
});

test('a hub that was silent once is asked again later, also when asking fails at once', async () => {
  const homey = sdk();
  homey.cloud.getLocalAddress = vi.fn(() => new Promise<string>(() => {}));
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0, addressTimeout: 10 });
  cleanup.push(() => app.close());
  expect(await app.address()).toBeNull();
  homey.cloud.getLocalAddress = vi.fn(() => { throw new Error('at once'); });
  await vi.waitFor(async () => { await app.address(); expect(homey.cloud.getLocalAddress).toHaveBeenCalled(); });
  homey.cloud.getLocalAddress = vi.fn(async () => '192.168.1.20:80');
  await vi.waitFor(async () => expect(await app.address()).toBe('http://192.168.1.20:0'));
});

test('a theme of format 2 is kept whole beside a shadow that 1.1 can read, also after a restart', async () => {
  const homey = sdk();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  const app = await start();
  const strak = { format: 2 as const, id: 't-bbbbbbbbbbbbbbbb', name: 'Strak', maker: '', base: 'leeg' as const, seed: null, userSeed: true, knobs: {}, app: '1.2.0', values: { both: { 'tile-bg': '#ffffff' } } };
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('edit');
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'Laptop' }) });
  const cookie = pair.headers.get('set-cookie')!.split(';')[0]!;
  const call = (method: string, body?: unknown) => fetch(`${base}/api/looks`, { method, headers: { 'content-type': 'application/json', origin: base, cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  expect((await call('POST', { ops: [{ save: strak }, { house: { theme: strak.id } }] })).status).toBe(200);
  await app.close();
  expect((homey.values['sharedLooks'] as { themes: unknown[] }).themes).toEqual([{ ...strak, format: 1, base: 'rustig', values: undefined }].map(({ values: _v, ...rest }) => rest));
  expect(homey.values['sharedLooksFull']).toEqual({ [strak.id]: strak });
  const again = await start();
  cleanup.push(() => again.close());
  const againBase = `http://127.0.0.1:${again.port()}`;
  const read = await fetch(`${againBase}/api/looks`, { headers: { origin: againBase, cookie } });
  expect(await read.json()).toMatchObject({ themes: [strak], house: { theme: strak.id } });
});

test('the CSS of a theme is kept under a key of its own, with its origin, also after a restart', async () => {
  const homey = sdk();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  const app = await start();
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('edit');
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'Laptop' }) });
  const cookie = pair.headers.get('set-cookie')!.split(';')[0]!;
  const terminal = { format: 1, id: 't-cccccccccccccccc', name: 'Terminal', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0' };
  const sent = await fetch(`${base}/api/looks`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie }, body: JSON.stringify({ ops: [{ save: terminal }, { css: { id: terminal.id, text: '::part(tile) { border-radius: 0 }', from: 'house' } }] }) });
  expect(sent.status).toBe(200);
  await app.close();
  expect(homey.values['sharedLooksCss']).toEqual({ [terminal.id]: { version: 1, text: '::part(tile) { border-radius: 0 }', from: 'house' } });
  expect(JSON.stringify(homey.values['sharedLooks'])).not.toContain('border-radius');
  const again = await start();
  cleanup.push(() => again.close());
  const againBase = `http://127.0.0.1:${again.port()}`;
  const read = await (await fetch(`${againBase}/api/looks`, { headers: { origin: againBase, cookie } })).json();
  expect(read).toMatchObject({ themes: [{ id: terminal.id, css: { version: 1, text: '::part(tile) { border-radius: 0 }' } }], cssFrom: { [terminal.id]: 'house' } });
});

test('a theme taken in from someone else is kept as such under a key of its own, also after a restart', async () => {
  const homey = sdk();
  const start = () => startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  const app = await start();
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('edit');
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'Laptop' }) });
  const cookie = pair.headers.get('set-cookie')!.split(';')[0]!;
  const zee = { format: 1, id: 't-dddddddddddddddd', name: 'Zee', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '1.4.0' };
  const post = (ops: unknown[]) => fetch(`${base}/api/looks`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie }, body: JSON.stringify({ ops }) });
  expect((await post([{ save: zee }])).status).toBe(200);
  expect((await post([{ takenIn: { id: zee.id, on: true } }])).status).toBe(200);
  await app.close();
  expect(homey.values['sharedLooksTakenIn']).toEqual([zee.id]);
  expect(homey.values['sharedLooks']).not.toHaveProperty('takenIn');
  const again = await start();
  cleanup.push(() => again.close());
  const againBase = `http://127.0.0.1:${again.port()}`;
  const read = await (await fetch(`${againBase}/api/looks`, { headers: { origin: againBase, cookie } })).json();
  expect(read).toMatchObject({ themes: [{ id: zee.id }], takenIn: [zee.id] });
});

test('the themes of the flow cards are named in the language of the hub', async () => {
  const english = await startHomeServer({ homey: sdk(), createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => english.close());
  expect(english.themeChoices('').map((choice) => choice.name).slice(0, 4)).toEqual(['Calm', 'Vivid', 'Glass', 'Clear']);
  const dutch = await startHomeServer({ homey: { ...sdk(), i18n: { getLanguage: () => 'nl' } }, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => dutch.close());
  expect(dutch.themeChoices('').map((choice) => choice.name).slice(0, 4)).toEqual(['Rustig', 'Uitbundig', 'Glas', 'Helder']);
});

test('the app records what the hero shows and Homey does not keep, and can be switched off and wiped', async () => {
  const homey = sdk();
  const logs = new Map<string, number[]>();
  const handle = (id: string) => ({ id, createEntry: async (value: number) => { logs.get(id)!.push(value); } });
  const insights = {
    createLog: vi.fn(async (id: string) => { logs.set(id, []); return handle(id); }),
    getLog: vi.fn(async (id: string) => { if (!logs.has(id)) throw new Error('Not found'); return handle(id); }),
    deleteLog: vi.fn(async (log: unknown) => { logs.delete((log as { id: string }).id); }),
  };
  const hub = fakeHub();
  const app = await startHomeServer({ homey: { ...homey, insights }, createClient: async () => hub, folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  await vi.waitFor(() => expect(app.connected()).toBe(true));
  // the camper's hero shows the sun, the use and the shore power; Homey keeps none of them here
  await vi.waitFor(() => expect(logs.size).toBeGreaterThanOrEqual(3));
  expect(app.recording()).toBe(true);
  app.setRecording(false);
  expect(homey.values['recordHistory']).toBe(false);
  await app.wipeRecording();
  expect(logs.size).toBe(0);
});

test('a recorded log is named in the language of the hub after its role, never after a device', async () => {
  const { recordedTitle } = await import('../../src/home-server/index');
  const snapshot = camperSnapshot();
  const hero = (await import('../../src/dashboard/hero')).pickHero(snapshot)!;
  const solar = hero.stats.find((stat) => stat.role === 'solar')!;
  expect(recordedTitle('ref' in solar ? solar.ref : hero.primary, snapshot)).toEqual({ en: 'Expressive Home: Solar', nl: 'Expressive Home: Zon' });
  const order = (await import('../../src/home-server/index')).heroValues(null, snapshot);
  expect(order[0]).toEqual(hero.primary);
});

test('live news of an app reaches a page with the key that may do everything, which goes only to the library on the own address', async () => {
  const { hubLayout, overview, ownSection, tileLayout } = await import('../helpers/layout');
  const remote = createServer((request, response) => {
    const ok = request.headers.authorization === `Bearer ${FLOW_KEY}`;
    response.writeHead(ok ? 200 : 401, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(!ok ? { error: 'invalid_token' } : request.url === '/api/manager/dashboards/appwidget' ? { 'homey:app:com.example:channels': { id: 'homey:app:com.example:channels', name: { en: 'Channels' } } } : {}));
  });
  await new Promise<void>((done) => { remote.listen(0, '127.0.0.1', () => done()); });
  cleanup.push(() => new Promise<void>((done) => { remote.close(() => done()); remote.closeAllConnections(); }));
  const widget = tileLayout({ kind: 'widget', id: 'w1', size: 'single', widget: 'app:com.example/channels', settings: {} });
  const homey = sdk({
    homeyId: HOMEY_ID, flowKey: { key: FLOW_KEY, wide: true },
    sharedLayouts: { revision: 1, layouts: { [HOMEY_ID]: hubLayout([overview([ownSection('own:s1', [widget])])]) }, sectionSeeds: {} },
  });
  homey.api.getLocalUrl = vi.fn(async () => `http://127.0.0.1:${(remote.address() as AddressInfo).port}`);
  const made: { options: Record<string, unknown>; handlers: Map<string, { onEvent(event: string, data: unknown): void }>; destroyed: boolean }[] = [];
  class FakeApi {
    handlers = new Map<string, { onEvent(event: string, data: unknown): void }>();
    destroyed = false;
    constructor(options: Record<string, unknown>) { made.push(Object.assign(this, { options })); }
    async subscribe(uri: string, handlers: { onEvent(event: string, data: unknown): void }) { this.handlers.set(uri, handlers); return { unsubscribe: () => { this.handlers.delete(uri); } }; }
    isConnected() { return true; }
    destroy() { this.destroyed = true; }
  }
  const log = vi.fn();
  const app = await startHomeServer({ homey, HomeyAPIV3Local: FakeApi as unknown as Parameters<typeof createOwnClient>[1], createClient: async () => fakeHub(), folder: folder(), port: 0, log });
  cleanup.push(() => app.close());
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('use');
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });
  const cookie = (await post('/api/pair', { code, name: 'x' })).headers.get('set-cookie')!.split(';')[0]!;
  const events = new AbortController();
  cleanup.push(() => events.abort());
  const stream = await fetch(`${base}/api/events`, { headers: { cookie }, signal: events.signal });
  const reader = stream.body!.getReader();
  let heard = '';
  const read = async () => { for (;;) { const part = await reader.read(); if (part.done) return; heard += new TextDecoder().decode(part.value); } };
  void read().catch(() => {});
  await vi.waitFor(() => expect(heard).toContain('"stream"'));
  const id = /"stream":"([0-9a-f]+)"/.exec(heard)![1]!;
  expect((await post('/api/app-live', { stream: id, wants: [{ ref: 'app:com.example/channels', events: ['state'] }] }, { cookie })).status).toBe(200);
  await vi.waitFor(() => expect(made[0]?.handlers.has('homey:app:com.example')).toBe(true), { timeout: 3000 });
  expect(made[0]!.options).toMatchObject({ token: FLOW_KEY, baseUrl: `http://127.0.0.1:${(remote.address() as AddressInfo).port}`, properties: { id: HOMEY_ID } });
  expect(app.appLive()).toEqual({ state: 'on', apps: 1 });
  made[0]!.handlers.get('homey:app:com.example')!.onEvent('state', { on: true });
  await vi.waitFor(() => expect(heard).toContain('event: app-event\ndata: {"app":"com.example","event":"state","data":{"on":true}}'));
  app.removeFlowKey();
  await vi.waitFor(() => expect([made[0]!.destroyed, app.appLive()]).toEqual([true, { state: 'none', apps: 0 }]));
  expect(JSON.stringify(log.mock.calls)).not.toContain('aaaaaaaa');
});

test('the days of Homey Energy are those of the time zone of the hub', async () => {
  const homey = Object.assign(sdk({ homeyId: HOMEY_ID }), { clock: { getTimezone: () => 'Europe/Amsterdam' } });
  const hub = fakeHub();
  const app = await startHomeServer({ homey, createClient: async () => hub, folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  const base = `http://127.0.0.1:${app.port()}`;
  const { code } = app.newCode('use');
  const cookie = (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'x' }) })).headers.get('set-cookie')!.split(';')[0]!;
  await vi.waitFor(async () => expect((await fetch(`${base}/api/energy?period=day`, { headers: { cookie } })).status).toBe(200));
  expect(hub.readEnergy).toHaveBeenCalledWith('day', 'Europe/Amsterdam');
});

test('the door gives who is home of the hub, only with a Who’s home on a dashboard of this hub', async () => {
  const { board, hubLayout, overview, ownSection, tileLayout } = await import('../helpers/layout');
  const { KNOWN_KINDS } = await import('../../src/layout/keep-widgets');
  const homey = sdk();
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0 });
  cleanup.push(() => app.close());
  await vi.waitFor(() => expect(app.connected()).toBe(true));
  const base = `http://127.0.0.1:${app.port()}`;
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code: app.newCode('edit').code, name: 'Tablet' }) });
  const cookie = pair.headers.get('set-cookie')!.split(';')[0]!;
  const token = ((await app.door({ call: 'pair', code: app.awayCode(null).code, name: 'Telefoon' })) as { token: string }).token;
  expect(await app.door({ call: 'session', token })).toMatchObject({ can: expect.arrayContaining(['people']) });
  expect(await app.door({ call: 'people', token })).toEqual({ error: 'none' });
  const who = tileLayout({ kind: 'widget', id: 'p-1', size: 'wide', widget: 'people', settings: {} });
  const put = await fetch(`${base}/api/layouts`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: base, cookie },
    body: JSON.stringify({ base: 0, layouts: { [HOMEY_ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [who])])]) }, sectionSeeds: {}, knows: [...KNOWN_KINDS] }),
  });
  expect(put.status).toBe(200);
  const { people } = (await app.door({ call: 'people', token })) as { people: Record<string, unknown>[] };
  expect(people.length).toBeGreaterThan(0);
  expect(people.every((person) => Object.keys(person).join() === 'id,name,state')).toBe(true);
});

test('the cards of the wall tablets get their choices from the app, and what did not arrive is logged without its text', async () => {
  const homey = sdk({ homeyId: HOMEY_ID });
  const said: string[] = [];
  const app = await startHomeServer({ homey, createClient: async () => fakeHub(), folder: folder(), port: 0, log: (line) => said.push(line) });
  cleanup.push(() => app.close());
  const { code } = app.newCode('use');
  const base = `http://127.0.0.1:${app.port()}`;
  await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ code, name: 'Tablet' }) });
  const { id } = app.devices()[0]!;
  expect(app.renameDevice(id, 'Hal')).toBe(true);
  expect(app.wallTablets('').map((choice) => choice.name)).toEqual(['All wall tablets', 'Hal']);
  await vi.waitFor(() => expect(app.wallBoards('').map((choice) => choice.id)).toContain('view:rooms'));
  expect(app.wallBoards('')[0]).toEqual({ id: 'overview', name: 'Overview' });
  // nothing listens on that tablet now
  await expect(app.wallSend(id, { do: 'message', text: 'Geheime code 1234', for: 10 })).resolves.toEqual({ ok: false, why: 'not-arrived' });
  await expect(app.wallSend(id, { do: 'show', board: 'nowhere' })).resolves.toEqual({ ok: false, why: 'unknown-board' });
  expect(said.filter((line) => line.includes('wall tablet'))).toEqual(['A card for a wall tablet did not arrive: not-arrived', 'A card for a wall tablet did not arrive: unknown-board']);
  expect(said.join('\n')).not.toContain('Geheime');
});
