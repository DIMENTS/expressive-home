// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { startFrame } from '../../src/widgets/frame/runtime';

const HOME = 'http://hub.local';
const LAMP = { id: 'lamp', name: 'Lamp' };
const PLUG = { id: 'plug', name: 'Plug' };

/** `Homey` as the widget has it. */
interface Homey {
  getDeviceIds(setting?: string): string[];
  size(): unknown;
  on(event: string, listener: (value: unknown) => void): void;
  devices: { get(id: string): unknown };
  zones: { list(): Promise<unknown>; get(id: string): Promise<unknown> };
  history: { get(device: string, capability: string, period: string): Promise<unknown> };
  weather: { get(): Promise<unknown> };
  energy: { get(period?: string): Promise<unknown> };
  assets: { get(setting: string): Promise<unknown> };
  store: { get(key: string): Promise<unknown>; keys(prefix?: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown>; remove(key: string): Promise<unknown>; batch(changes: unknown[]): Promise<unknown>; update(key: string, revision: number, value: unknown): Promise<unknown> };
  openBoard(id: string): Promise<unknown>;
}

afterEach(() => { document.body.replaceChildren(); document.head.querySelectorAll('style').forEach((style) => style.remove()); });

const soon = () => new Promise((done) => { setTimeout(done, 0); });

/** A widget that started in its frame, with what the frame sent to the dashboard since. */
function widget(load: Record<string, unknown> = {}, own: PropertyDescriptorMap = {}) {
  const sent: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => { sent.push(message); } };
  let hear: (event: unknown) => void = () => {};
  const win = Object.create(window, {
    origin: { value: 'null' }, parent: { value: parent }, location: { value: { href: `${HOME}/widget-frame.html` } },
    addEventListener: { value: (type: string, fn: (event: unknown) => void) => { if (type === 'message') hear = fn; } },
    ...own,
  }) as Window & typeof globalThis;
  startFrame(win);
  const receive = (message: Record<string, unknown>) => hear({ data: { eh: 'widget', ...message }, source: parent, origin: HOME });
  receive({
    type: 'load', settings: {}, instance: 't-1', language: 'en', theme: {}, widget: { html: '', css: '', js: 'document.homey = Homey;', texts: {} },
    devices: { lamp: LAMP, plug: PLUG }, groups: { room: ['lamp', 'plug'], lamps: ['lamp'] },
    place: { cols: 2, rows: 1, panel: false, full: false, width: 320, height: 90 }, visible: true, ...load,
  });
  const homey = (document as unknown as { homey: Homey }).homey;
  sent.length = 0;
  const calls = () => sent.filter(({ type }) => type === 'call').map(({ method, args }) => [method, args]);
  /** What the widget hears of an event, in the order it hears it. */
  const heard = (event: string): unknown[] => {
    const all: unknown[] = [];
    homey.on(event, (value) => all.push(value));
    return all;
  };
  return { homey, sent, receive, calls, heard, news: (news: Record<string, unknown>) => receive({ type: 'news', ...news }), answer: (id: number, result: unknown) => receive({ type: 'answer', id, result }) };
}

test('every question is one call, and the answer comes as the dashboard gave it', async () => {
  const asks: [string, unknown[], (homey: Homey) => Promise<unknown>][] = [
    ['zones', [], (homey) => homey.zones.list()],
    ['zones', ['kitchen'], (homey) => homey.zones.get('kitchen')],
    ['history', ['lamp', 'measure_power', 'last7Days'], (homey) => homey.history.get('lamp', 'measure_power', 'last7Days')],
    ['weather', [], (homey) => homey.weather.get()],
    ['energy', ['day'], (homey) => homey.energy.get()],
    ['energy', ['month'], (homey) => homey.energy.get('month')],
    ['openBoard', ['b1'], (homey) => homey.openBoard('b1')],
    ['store.get', ['note'], (homey) => homey.store.get('note')],
    ['store.keys', [], (homey) => homey.store.keys()],
    ['store.keys', ['row/'], (homey) => homey.store.keys('row/')],
    ['store.set', ['note', { text: 'Milk' }], (homey) => homey.store.set('note', { text: 'Milk' })],
    ['store.remove', ['note'], (homey) => homey.store.remove('note')],
    ['store.batch', [[{ set: 'a', value: 1 }, { remove: 'b' }]], (homey) => homey.store.batch([{ set: 'a', value: 1 }, { remove: 'b' }])],
    ['store.update', ['note', 3, 'Milk'], (homey) => homey.store.update('note', 3, 'Milk')],
  ];
  for (const [method, args, ask] of asks) {
    for (const result of [{ ok: true, value: { some: method } }, { ok: false, reason: 'not-allowed' }, 'refused']) {
      const w = widget();
      const answer = ask(w.homey);
      expect(w.sent).toEqual([{ eh: 'widget', type: 'call', id: 1, method, args }]);
      w.answer(1, result);
      expect(await answer).toBe(result);
    }
  }
});

test('the devices of a widget are all of them, or those of one setting', () => {
  const { homey } = widget();
  expect(homey.getDeviceIds()).toEqual(['lamp', 'plug']);
  expect(homey.getDeviceIds('lamps')).toEqual(['lamp']);
  expect(homey.getDeviceIds('constructor')).toEqual([]);
  homey.getDeviceIds('room').pop();
  expect(homey.getDeviceIds('room')).toEqual(['lamp', 'plug']);
});

test('news of a device that changed reaches the widget per device, and says nothing of devices that came or went', () => {
  const w = widget();
  const [device, devices] = [w.heard('device'), w.heard('devices')];
  const changed = [{ ...LAMP, name: 'Lamp 2' }, { ...PLUG, name: 'Plug 2' }];
  w.news({ devices: { changed, gone: [], groups: { room: ['lamp', 'plug'], lamps: ['lamp'] } } });
  expect(device).toEqual(changed);
  expect(devices).toEqual([]);
  expect(w.homey.devices.get('lamp')).toEqual(changed[0]);
  // which devices belong to which setting is only said when that changed
  const again = { ...LAMP, name: 'Lamp 3' };
  w.news({ devices: { changed: [again], gone: [] } });
  expect(device).toEqual([...changed, again]);
  expect(devices).toEqual([]);
  expect([w.homey.getDeviceIds(), w.homey.getDeviceIds('room'), w.homey.getDeviceIds('lamps')]).toEqual([['lamp', 'plug'], ['lamp', 'plug'], ['lamp']]);
});

test('a device that came or went is said once, and is there or gone by then', () => {
  const w = widget();
  const seen: unknown[] = [];
  w.homey.on('devices', (ids) => seen.push([ids, w.homey.devices.get('spot'), w.homey.devices.get('lamp')]));
  const device = w.heard('device');
  const spot = { id: 'spot', name: 'Spot' };
  w.news({ devices: { changed: [spot], gone: ['lamp'], groups: { room: ['spot', 'plug'], lamps: ['spot'] } } });
  expect(seen).toEqual([[['spot', 'plug'], spot, null]]);
  expect(device).toEqual([spot]);
  expect(w.homey.getDeviceIds('lamps')).toEqual(['spot']);
  // out of one setting and still in the other
  w.news({ devices: { changed: [], gone: [], groups: { room: ['spot', 'plug'], lamps: [] } } });
  expect(seen).toHaveLength(2);
  expect(w.homey.getDeviceIds('lamps')).toEqual([]);
});

test('a device that belongs to no setting does not come in', () => {
  const w = widget();
  const [device, devices] = [w.heard('device'), w.heard('devices')];
  w.news({ devices: { changed: [{ id: 'lock', name: 'Lock' }, { name: 'no id' }, null], gone: [], groups: { room: ['lamp', 'plug'], lamps: ['lamp'] } } });
  expect(w.homey.devices.get('lock')).toBeNull();
  expect(w.homey.getDeviceIds()).toEqual(['lamp', 'plug']);
  expect([device, devices]).toEqual([[], []]);
});

test('news that is not whole changes nothing it does not name', () => {
  const w = widget();
  for (const devices of [null, 'x', {}, { changed: 'x', gone: 3, groups: null }, { gone: [] }]) w.news({ devices, place: null, visible: 'x', energy: 4 });
  expect(w.homey.getDeviceIds('room')).toEqual(['lamp', 'plug']);
  expect(w.homey.size()).toEqual({ cols: 2, rows: 1, panel: false, full: false, width: 320, height: 90 });
});

test('the weather and the energy are asked for once, however many listen, and every listener hears them', () => {
  const w = widget();
  const weather = [w.heard('weather'), w.heard('weather'), w.heard('weather')];
  const energy = [w.heard('energy'), w.heard('energy')];
  expect(w.sent).toEqual([{ eh: 'widget', type: 'want', what: 'weather' }, { eh: 'widget', type: 'want', what: 'energy' }]);
  const reply = { ok: true, value: { temperature: 12 } };
  w.news({ weather: reply, energy: { day: { ok: true, value: { slots: [] } }, week: { ok: false, reason: 'unavailable' } } });
  expect(weather).toEqual([[reply], [reply], [reply]]);
  expect(energy[1]).toEqual([{ period: 'day', ok: true, value: { slots: [] } }, { period: 'week', ok: false, reason: 'unavailable' }]);
  expect(energy[0]).toEqual(energy[1]);
});

test('the size is there from the start, and a new one is news', () => {
  const w = widget();
  const size = w.heard('size');
  expect(w.homey.size()).toEqual({ cols: 2, rows: 1, panel: false, full: false, width: 320, height: 90 });
  const larger = { cols: 4, rows: 2, panel: false, full: false, width: 640, height: 180 };
  w.news({ place: larger });
  expect(size).toEqual([larger]);
  expect(w.homey.size()).toEqual(larger);
});

test('whether it can be seen is news; who listens while it cannot be seen hears that at once', async () => {
  const w = widget();
  const shown = w.heard('visibility');
  await soon();
  expect(shown).toEqual([]);
  w.news({ visible: false });
  expect(shown).toEqual([{ visible: false }]);
  const late = w.heard('visibility');
  expect(late).toEqual([]);
  await soon();
  expect(late).toEqual([{ visible: false }]);
  expect(shown).toHaveLength(1);
  w.news({ visible: true });
  expect(late).toEqual([{ visible: false }, { visible: true }]);
  const hidden = widget({ visible: false }).heard('visibility');
  await soon();
  expect(hidden).toEqual([{ visible: false }]);
});

test('a dashboard of before, that names no settings, no size and no sight, starts a widget as well', async () => {
  const w = widget({ groups: undefined, place: undefined, visible: undefined });
  const shown = w.heard('visibility');
  await soon();
  expect(w.homey.size()).toEqual({ cols: 1, rows: 1, panel: false, full: false, width: 0, height: 0 });
  expect(w.homey.getDeviceIds('room')).toEqual([]);
  expect(w.homey.getDeviceIds()).toEqual(['lamp', 'plug']);
  expect(shown).toEqual([]);
  const device = w.heard('device');
  w.receive({ type: 'device', device: { ...LAMP, name: 'Lamp 2' } });
  expect(device).toEqual([{ ...LAMP, name: 'Lamp 2' }]);
});

test('a listener that throws does not hold up the others', () => {
  const w = widget();
  w.homey.on('device', () => { throw new Error('broken'); });
  const device = w.heard('device');
  const size = w.heard('size');
  w.news({ devices: { changed: [LAMP], gone: [], groups: { room: ['lamp', 'plug'] } }, place: { cols: 3 } });
  expect(device).toEqual([LAMP]);
  expect(size).toHaveLength(1);
  expect(w.sent.at(-1)).toEqual({ eh: 'widget', type: 'error', message: 'Error: broken' });
});

/** An image that loads only the addresses it is told to. */
const imageThat = (loads: (address: string) => boolean) => class {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(address: string) { setTimeout(() => (loads(address) ? this.onload : this.onerror)?.(), 0); }
};
const PICTURE = { ok: true, value: { bytes: new TextEncoder().encode('photo').buffer, type: 'image/webp', kind: 'image' } };

test('a picture becomes an address within the frame, asked for once', async () => {
  const w = widget({}, { Image: { value: imageThat(() => true) } });
  const both = [w.homey.assets.get('photo'), w.homey.assets.get('photo')];
  expect(w.calls()).toEqual([['asset', ['photo']]]);
  w.answer(1, PICTURE);
  const [first, second] = await Promise.all(both) as { ok: true; value: string }[];
  expect(first).toEqual({ ok: true, value: expect.stringMatching(/^blob:/) as unknown });
  expect(second).toEqual(first);
  expect(await w.homey.assets.get('photo')).toEqual(first);
  expect(w.calls()).toHaveLength(1);
});

test('a picture that does not load that way is given as a whole', async () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const w = widget({}, { Image: { value: imageThat((address) => !address.startsWith('blob:')) } });
  const answer = w.homey.assets.get('photo');
  w.answer(1, PICTURE);
  expect(await answer).toEqual({ ok: true, value: `data:image/webp;base64,${btoa('photo')}` });
  expect(revoke).toHaveBeenCalledTimes(1);
  revoke.mockRestore();
});

test('a font is on the page by the name of its setting when the widget gets it; one that cannot be read is not', async () => {
  const fonts = new Set<unknown>();
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  class FontFace {
    constructor(readonly family: string, readonly bytes: ArrayBuffer) {}
    load(): Promise<unknown> { return this.bytes.byteLength > 1 ? Promise.resolve(this) : Promise.reject(new Error('no font')); }
  }
  const w = widget({}, { FontFace: { value: FontFace } });
  const answer = w.homey.assets.get('letter');
  w.answer(1, { ok: true, value: { bytes: new ArrayBuffer(8), type: 'font/woff2', kind: 'font' } });
  const { value } = await answer as { value: FontFace };
  expect(value).toBeInstanceOf(FontFace);
  expect(value.family).toBe('letter');
  expect([...fonts]).toEqual([value]);
  const broken = w.homey.assets.get('other');
  w.answer(2, { ok: true, value: { bytes: new ArrayBuffer(1), type: 'font/woff2', kind: 'font' } });
  expect(await broken).toEqual({ ok: false, reason: 'bad' });
  expect([...fonts]).toEqual([value]);
  delete (document as unknown as { fonts?: unknown }).fonts;
});

test('a file that was not given can be asked for again', async () => {
  const w = widget({}, { Image: { value: imageThat(() => true) } });
  for (const [index, result] of [{ ok: false, reason: 'unavailable' }, 'refused'].entries()) {
    const answer = w.homey.assets.get('photo');
    w.answer(index + 1, result);
    expect(await answer).toBe(result);
  }
  expect(w.calls()).toHaveLength(2);
});

test('a value that cannot leave the frame is refused there, as an answer and not as an error', async () => {
  const w = widget();
  // the browser throws on what it cannot copy, a function for one
  const push = w.sent.push.bind(w.sent);
  w.sent.push = (message) => { if (message['type'] === 'call') structuredClone(message); return push(message); };
  const uncopied = { text: () => 'Milk' };
  expect(await w.homey.store.set('note', uncopied)).toEqual({ ok: false, reason: 'bad' });
  expect(await w.homey.store.batch([{ set: 'note', value: uncopied }])).toEqual({ ok: false, reason: 'bad' });
  expect(await w.homey.store.update('note', 1, uncopied)).toEqual({ ok: false, reason: 'bad' });
  const answer = w.homey.store.set('note', 'Milk');
  w.answer(w.sent.at(-1)!['id'] as number, { ok: true, value: { waiting: false } });
  expect(await answer).toEqual({ ok: true, value: { waiting: false } });
});

test('what changed in the store is asked for once, and each change is told by itself', () => {
  const w = widget();
  const heard = w.heard('store');
  const again = w.heard('store');
  expect(w.sent).toEqual([{ eh: 'widget', type: 'want', what: 'store' }]);
  const changes = [{ keys: ['a', 'b'], by: 'elsewhere' }, { keys: ['c'], by: 'here', reason: 'conflict' }];
  w.news({ store: changes });
  expect([heard, again]).toEqual([changes, changes]);
  for (const store of [null, 'a', {}, [1, null]]) w.news({ store });
  expect(heard).toHaveLength(2);
});
