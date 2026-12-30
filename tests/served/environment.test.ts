// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HIDDEN_MS, servedEnvironment } from '../../src/ui/app/served';
import { STORAGE_KEY } from '../../src/storage/local-store';
import { SAVE_EVERY_MS } from '../../src/served/store';
import { fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { board, hubLayout } from '../helpers/layout';

// What a page that the app on the hub served does when nobody looks at it, when it closes, and beside another tab.

class FakeStream {
  static all: FakeStream[] = [];
  readyState = 0;
  closed = false;
  private on = new Map<string, (event: { data: string }) => void>();
  constructor(readonly url: string) { FakeStream.all.push(this); }
  addEventListener(type: string, listener: (event: { data: string }) => void) { this.on.set(type, listener); }
  close() { this.closed = true; }
  hello(more: Record<string, unknown> = {}) { this.send('hello', { revision: 1, role: 'edit', route: 'local', ...more }); }
  send(type: string, data: unknown) { this.on.get(type)?.({ data: JSON.stringify(data) }); }
}
const open = () => FakeStream.all.filter((stream) => !stream.closed);

let hidden = false;
const puts: string[] = [];
const clients: { disconnect(): void }[] = [];
const settle = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
const look = (away: boolean) => { hidden = away; document.dispatchEvent(new Event('visibilitychange')); };

beforeEach(() => {
  vi.useFakeTimers();
  FakeStream.all = [];
  puts.length = 0;
  hidden = false;
  localStorage.clear();
  vi.stubGlobal('EventSource', FakeStream);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'));
  vi.spyOn(window, 'fetch').mockImplementation(async (path, init) => {
    if (init?.method === 'PUT') puts.push(String(init.body));
    const snapshot = await fakeHub().connect();
    const body = path === 'api/session' ? { paired: true, device: { name: 'x', role: 'edit' }, homeyId: HOMEY_ID }
      : path === 'api/layouts' ? { revision: 1 + puts.length, layouts: {}, sectionSeeds: {} } : { snapshot, route: 'local' };
    return new Response(JSON.stringify(body), { status: 200 });
  });
});
afterEach(() => { for (const client of clients.splice(0)) client.disconnect(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function connected() {
  const env = servedEnvironment(() => fakeHub());
  const config = await env.configStore.load();
  const client = env.createRealClient({ homeyId: HOMEY_ID, localAddress: null, apiKey: 'paired' })!;
  clients.push(client);
  const connecting = client.connect();
  await settle();
  FakeStream.all.at(-1)!.hello();
  await connecting;
  return { env, config, client };
}

test('a tab that is out of sight for a while lets go of its stream, and takes it again in sight', async () => {
  await connected();
  look(true);
  vi.advanceTimersByTime(HIDDEN_MS - 1);
  expect(open()).toHaveLength(1);
  look(false);
  vi.advanceTimersByTime(1);
  expect(open()).toHaveLength(1);
  look(true);
  vi.advanceTimersByTime(HIDDEN_MS);
  expect(open()).toHaveLength(0);
  look(false);
  expect(open()).toHaveLength(1);
});

test('a page that comes back, or gets its network back, looks whether its stream still lives', async () => {
  await connected();
  for (const event of [new Event('pageshow'), new Event('online')]) {
    const count = FakeStream.all.length;
    vi.setSystemTime(Date.now() + 3_600_000);
    window.dispatchEvent(event);
    expect([FakeStream.all.length, open().length]).toEqual([count + 1, 1]);
    open()[0]!.hello();
    await settle();
  }
});

test('what is not saved yet is sent when the page goes out of sight or closes', async () => {
  const { env, config } = await connected();
  const layouts = (name: string) => ({ [HOMEY_ID]: hubLayout([board('d-1', [], { name })]) });
  for (const [name, leave] of [['b', () => look(true)], ['d', () => window.dispatchEvent(new Event('pagehide'))]] as const) {
    vi.advanceTimersByTime(SAVE_EVERY_MS);
    await env.configStore.save({ ...config, layouts: layouts(`first ${name}`) });
    await settle();
    const count = puts.length;
    await env.configStore.save({ ...config, layouts: layouts(name) });
    await settle();
    expect(puts).toHaveLength(count);
    leave();
    await settle();
    expect([puts.length, puts.at(-1)!.includes(`"name":"${name}"`)]).toEqual([count + 1, true]);
  }
});

test('what the app on the hub can do is what its session says of it', async () => {
  const { env } = await connected();
  // an app of before says nothing
  expect(env.served!.can?.()).toEqual([]);
});

test('what widgets keep is on the hub, once the app there said that it can; asked again when it said nothing as the page opened', async () => {
  const usual = vi.mocked(window.fetch).getMockImplementation()!;
  const said: { answers: boolean; can?: string[] } = { answers: true };
  vi.mocked(window.fetch).mockImplementation(async (path, init) => {
    if (path !== 'api/session') return usual(path, init);
    if (!said.answers) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ paired: true, device: { name: 'x', role: 'edit' }, homeyId: HOMEY_ID, ...(said.can ? { can: said.can } : {}) }), { status: 200 });
  });
  const { env } = await connected();
  expect([env.served!.stores!.where, env.served!.stores!.can()]).toEqual(['home', false]);
  said.can = ['stores'];
  expect((await connected()).env.served!.stores!.can()).toBe(true);
  // paired before, and the hub is only just starting
  said.answers = false;
  const late = servedEnvironment(() => fakeHub());
  await late.configStore.load();
  expect([late.served!.can!(), late.served!.stores!.can()]).toEqual([null, null]);
  said.answers = true;
  const client = late.createRealClient({ homeyId: HOMEY_ID, localAddress: null, apiKey: 'paired' })!;
  clients.push(client);
  void client.connect();
  await settle();
  FakeStream.all.at(-1)!.hello();
  await settle();
  expect([late.served!.can!(), late.served!.stores!.can()]).toEqual([['stores'], true]);
});

test('a page that stays open while the app on the hub becomes one of before, or a newer one again, knows what that one can do, and what widgets keep hears of it', async () => {
  const usual = vi.mocked(window.fetch).getMockImplementation()!;
  let can: string[] | undefined = ['widgets-2', 'stores'];
  vi.mocked(window.fetch).mockImplementation(async (path, init) => (path === 'api/session' ? new Response(JSON.stringify({ paired: true, device: { name: 'x', role: 'edit' }, homeyId: HOMEY_ID, can }), { status: 200 }) : usual(path, init)));
  const { served } = (await connected()).env;
  const news = vi.fn();
  const stop = served!.stores!.onNews(news);
  const stream = open()[0]!;
  stream.hello({ build: 'one' });
  await settle();
  expect([served!.can!(), served!.stores!.can(), news.mock.calls]).toEqual([['widgets-2', 'stores'], true, []]);
  can = undefined;
  stream.hello({ build: 'before' });
  await settle();
  expect([served!.can!(), served!.stores!.can(), news.mock.calls]).toEqual([[], false, [[null]]]);
  can = ['widgets-2', 'stores'];
  stream.hello({ build: 'one' });
  await settle();
  expect([served!.can!(), served!.stores!.can(), news.mock.calls]).toEqual([['widgets-2', 'stores'], true, [[null], [null]]]);
  stop();
  can = undefined;
  stream.hello({ build: 'before' });
  await settle();
  expect([served!.stores!.can(), news.mock.calls.length]).toEqual([false, 2]);
});

test('whom this device is paired with is what the hub itself says, and so are the dashboards', async () => {
  const { env } = await connected();
  expect([env.served!.pairedWith!(), env.served!.givenByHub!()]).toEqual([HOMEY_ID, true]);
  const usual = vi.mocked(window.fetch).getMockImplementation()!;
  let session: () => unknown = () => { throw new TypeError('Failed to fetch'); };
  vi.mocked(window.fetch).mockImplementation(async (path, init) => (path === 'api/session' ? new Response(JSON.stringify(session()), { status: 200 }) : usual(path, init)));
  const [silent, gone] = [servedEnvironment(() => fakeHub()), servedEnvironment(() => fakeHub())];
  await silent.configStore.load();
  expect(silent.served!.pairedWith!()).toBeUndefined();
  session = () => ({ paired: false });
  await gone.configStore.load();
  expect([gone.served!.pairedWith!(), gone.served!.givenByHub!()]).toEqual([null, false]);
});

test.each(['unpairs itself', 'is told by the hub'])('a page that %s says that it is not paired any more', async (how) => {
  const { env, client } = await connected();
  const unpaired = vi.fn();
  env.served!.onUnpaired!(unpaired);
  if (how === 'is told by the hub') {
    open()[0]!.send('unpaired', null);
  } else {
    client.disconnect();
    await env.configStore.clearConnection();
  }
  await settle();
  expect(unpaired).toHaveBeenCalled();
});

test('a theme that is chosen in another tab of this device comes in', async () => {
  const { env } = await connected();
  const changed = vi.fn();
  const stop = env.watchStored!(changed);
  window.dispatchEvent(new StorageEvent('storage', { key: 'something else' }));
  expect(changed).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
  expect(changed).toHaveBeenCalledTimes(1);
});

test('what a flow said is told with the time it was said, on the clock of this device', async () => {
  const { env } = await connected();
  const heard = vi.fn();
  env.served!.onNight(heard);
  open()[0]!.send('night', { night: true, age: 60_000 });
  open()[0]!.hello({ night: null });
  expect(heard.mock.calls).toEqual([[{ night: true, at: Date.now() - 60_000 }], [null]]);
});

test('another version of the dashboard is told once; the one this page is, is not', async () => {
  const { env } = await connected();
  const heard = vi.fn();
  env.served!.onNewBuild(heard);
  const stream = open()[0]!;
  for (const build of ['one', 'one', '', 'one']) stream.hello({ build });
  expect(heard).not.toHaveBeenCalled();
  stream.hello({ build: 'two' });
  stream.hello({ build: 'two' });
  expect(heard).toHaveBeenCalledTimes(1);
  stream.hello({ build: 'three' });
  expect(heard).toHaveBeenCalledTimes(2);
});

test('the version this page is, is known however late somebody asks to hear of another', async () => {
  const { env } = await connected();
  const stream = open()[0]!;
  stream.hello({ build: 'one' });
  const heard = vi.fn();
  env.served!.onNewBuild(heard);
  stream.hello({ build: 'two' });
  expect(heard).toHaveBeenCalledTimes(1);
});

test('what this device is called in the flow cards is known however late somebody asks, and told again when it changes', async () => {
  const { env } = await connected();
  const stream = open()[0]!;
  stream.hello({ name: 'Tablet' });
  const heard = vi.fn();
  env.served!.wall!.onName(heard);
  stream.send('name', { name: 'Tablet in de hal' });
  stream.hello({ name: 'Tablet in de hal' });
  stream.hello();
  expect(heard.mock.calls).toEqual([['Tablet'], ['Tablet in de hal']]);
});

test('a page that was opened with a scanned code knows it, and the address does not show it any more', async () => {
  window.location.hash = '#pair=482913';
  const env = servedEnvironment(() => fakeHub());
  expect([env.served!.scanned(), window.location.hash]).toEqual(['482913', '']);
  const heard: string[] = [];
  env.served!.onScanned((code) => heard.push(code));
  // scanned again in the same tab
  window.location.hash = '#pair=555666';
  window.dispatchEvent(new Event('hashchange'));
  window.location.hash = '#elsewhere';
  window.dispatchEvent(new Event('hashchange'));
  expect([heard, window.location.hash]).toEqual([['555666'], '#elsewhere']);
  window.location.hash = '';
  expect(['phone', 'tablet', 'laptop']).toContain(env.served!.kind());
});

test('the page tells the hub over its stream what it is for the flows, also when it goes out of sight; a flow reaches it only in sight', async () => {
  const { env } = await connected();
  const walls = () => vi.mocked(window.fetch).mock.calls.filter(([path]) => path === 'api/wall').map(([, init]) => JSON.parse(String(init!.body)) as unknown);
  const done: unknown[] = [];
  env.served!.wall!.onAction((action) => { done.push(action); return true; });
  env.served!.wall!.set({ rest: true, fully: false, dark: false });
  open()[0]!.hello({ stream: 's1' });
  await settle();
  expect(walls()).toEqual([{ stream: 's1', rest: true, visible: true, fully: false, cards: 2 }]);
  look(true);
  await settle();
  expect(walls().at(-1)).toEqual({ stream: 's1', rest: true, visible: false, fully: false, cards: 2 });
  open()[0]!.send('wall', { id: 'm1', do: 'wake' });
  look(false);
  await settle();
  open()[0]!.send('wall', { id: 'm2', do: 'wake' });
  await settle();
  expect(done).toEqual([{ do: 'wake' }]);
  expect(walls().slice(-2)).toEqual([{ stream: 's1', rest: true, visible: true, fully: false, cards: 2 }, { ack: 'm2' }]);
});

test('while the dashboard has the screen off itself, a page out of sight keeps its stream, is a wall tablet in sight to the flows, and hears at once', async () => {
  const { env } = await connected();
  // pages of tests before still listen to the document: only what this stream told
  const walls = () => vi.mocked(window.fetch).mock.calls.filter(([path]) => path === 'api/wall').map(([, init]) => JSON.parse(String(init!.body)) as { stream?: string }).filter((body) => body.stream === 'dark');
  const done: unknown[] = [];
  env.served!.wall!.onAction((action) => { done.push(action); return true; });
  env.served!.wall!.set({ rest: true, fully: true, dark: false });
  open()[0]!.hello({ stream: 'dark' });
  await settle();
  env.served!.wall!.set({ rest: true, fully: true, dark: true });
  look(true);
  await settle();
  expect(walls().at(-1)).toEqual({ stream: 'dark', rest: true, visible: true, fully: true, cards: 2 });
  vi.advanceTimersByTime(5 * HIDDEN_MS);
  expect(open()).toHaveLength(1);
  // a flow wakes it after more than a minute
  open()[0]!.send('wall', { id: 'm1', do: 'wake' });
  await settle();
  expect(done).toEqual([{ do: 'wake' }]);
  // what is heard is done at once, not at a drawing that does not come
  const frames = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frames);
  const flushed = vi.fn();
  env.schedule(flushed);
  vi.advanceTimersByTime(1);
  expect([flushed.mock.calls.length, frames.mock.calls.length]).toEqual([1, 0]);
  // on again out of sight: after a while it lets go, as before
  env.served!.wall!.set({ rest: true, fully: true, dark: false });
  await settle();
  expect(walls().at(-1)).toEqual({ stream: 'dark', rest: true, visible: false, fully: true, cards: 2 });
  vi.advanceTimersByTime(HIDDEN_MS);
  expect(open()).toHaveLength(0);
});

test('a page out of sight that let go of its stream takes it again when the dashboard switches the screen off', async () => {
  const { env } = await connected();
  env.served!.wall!.set({ rest: true, fully: true, dark: false });
  look(true);
  vi.advanceTimersByTime(HIDDEN_MS);
  expect(open()).toHaveLength(0);
  env.served!.wall!.set({ rest: true, fully: true, dark: true });
  expect(open()).toHaveLength(1);
  // and keeps it while the screen is off
  vi.advanceTimersByTime(5 * HIDDEN_MS);
  expect(open()).toHaveLength(1);
});

test('what waited for a drawing when the screen went off is done all the same, and once', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => { frames.push(frame); return frames.length; });
  const env = servedEnvironment(() => fakeHub());
  const flushed = vi.fn();
  env.schedule(flushed);
  vi.advanceTimersByTime(1000);
  expect(flushed).not.toHaveBeenCalled();
  env.served!.wall!.set({ rest: true, fully: true, dark: true });
  vi.advanceTimersByTime(1);
  expect(flushed).toHaveBeenCalledTimes(1);
  for (const frame of frames) frame(0);
  expect(flushed).toHaveBeenCalledTimes(1);
  // without the screen off, at the drawing, as always
  env.served!.wall!.set({ rest: true, fully: true, dark: false });
  const later = vi.fn();
  env.schedule(later);
  vi.advanceTimersByTime(1000);
  expect(later).not.toHaveBeenCalled();
  frames.at(-1)!(0);
  expect(later).toHaveBeenCalledTimes(1);
});

test('while pairing, a device is what its pointer and the shorter side of its screen say, however it is turned', () => {
  const env = servedEnvironment(() => fakeHub());
  const kind = (coarse: boolean, width: number, height: number) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)' }));
    vi.stubGlobal('screen', { width, height });
    return env.served!.kind();
  };
  expect([kind(true, 390, 844), kind(true, 844, 390), kind(true, 1280, 800), kind(false, 1920, 1080), kind(false, 390, 844)]).toEqual(['phone', 'phone', 'tablet', 'laptop', 'laptop']);
  vi.stubGlobal('matchMedia', undefined);
  expect(env.served!.kind()).toBe('laptop');
});

test.each(['unpairs itself', 'is refused before its stream could tell why'])('the files of the house come from the hub; of a page that %s the browser lets go of every one it had an address of', async (how) => {
  const id = 'a'.repeat(32);
  const file = { id, name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/jpeg', bytes: 3, small: 0, light: false, added: '2026-01-01T00:00:00.000Z' };
  const usual = vi.mocked(window.fetch).getMockImplementation()!;
  const asked: [string, string | undefined][] = [];
  vi.mocked(window.fetch).mockImplementation(async (path, init) => {
    if (/files?\b/.test(String(path))) asked.push([String(path), init?.cache]);
    return path === 'api/files' ? new Response(JSON.stringify({ revision: 2, files: [file] })) : usual(path, init);
  });
  const { env, client, config } = await connected();
  expect([env.files!.where, env.files!.why()]).toEqual(['home', 'none']);
  open()[0]!.hello({ files: 2 });
  await settle();
  expect([env.files!.view().files.map(({ name }) => name), env.files!.mayChange(), env.files!.address(id)]).toEqual([['avondmeer'], true, `/api/file/${id}`]);
  open()[0]!.send('role', { role: 'use' });
  expect(env.files!.mayChange()).toBe(false);
  asked.length = 0;
  // the page lets go of its stream first, so the hub cannot tell it
  client.disconnect();
  if (how === 'unpairs itself') await env.configStore.clearConnection();
  else await env.configStore.save({ ...config, connection: { ...config.connection, apiKey: null } });
  await settle();
  expect([env.files!.view().files, env.files!.address(id), asked]).toEqual([[], null, [[`/api/file/${id}`, 'reload']]]);
  env.files!.stop();
});

test.each(['unpairs itself', 'is told by the hub', 'is refused before its stream could tell why'])('the templates of the house come from the hub; a page that %s has none of them any more', async (how) => {
  const { env, client, config } = await connected();
  const usual = vi.mocked(window.fetch).getMockImplementation()!;
  const entry = { id: 'tpl-aaaaaaaaaaaaaaaa', text: '<template name="Strak" for="any"><face size="small"><name/></face></template>', from: 'house', rev: 2 };
  vi.mocked(window.fetch).mockImplementation(async (path, init) => (path === 'api/templates' ? new Response(JSON.stringify({ revision: 2, items: [entry], themes: {} })) : usual(path, init)));
  const { templates } = env;
  // an app of before says nothing of them
  expect([templates!.where(), templates!.why()]).toEqual(['house', 'update']);
  open()[0]!.hello({ templates: 2 });
  await settle();
  expect([templates!.why(), templates!.list().items]).toEqual([null, [entry]]);
  if (how === 'is told by the hub') {
    open()[0]!.send('unpaired', null);
  } else {
    // the page lets go of its stream first, so the hub cannot tell it
    client.disconnect();
    if (how === 'unpairs itself') await env.configStore.clearConnection();
    else await env.configStore.save({ ...config, connection: { ...config.connection, apiKey: null } });
  }
  await settle();
  expect([templates!.why(), templates!.list().items]).toEqual(['none', []]);
});
