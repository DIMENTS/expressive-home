import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetSettingValue, WidgetTileSpec } from '../../../src/dashboard/types';
import { createFileLookup } from '../../../src/files/resolve';
import type { FileSource } from '../../../src/files/source';
import type { FileInfo } from '../../../src/files/types';
import type { Device, HomeySnapshot, Zone } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { createStore, type Store } from '../../../src/state/store';
import { TEMPLATE_KINDS } from '../../../src/templates/types';
import { mayBeFree } from '../../../src/controls/real-state';
import { tileView } from '../../../src/ui/model/tile-view';
import type { UiContext } from '../../../src/ui/app/context';
import { createWidgetFiles } from '../../../src/ui/model/widget-files';
import { chosenOf } from '../../../src/widgets/chosen';
import { createWidgetHost, HOST_LIMITS, type ProofLine } from '../../../src/widgets/host';
import { createReadSource } from '../../../src/widgets/live-reads';
import { pickedValue } from '../../../src/widgets/picked';
import { STORE_ID, STORE_MAX } from '../../../src/widgets/stores';
import type { Weather } from '../../../src/widgets/weather';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { alarmOn, createProofContext, guessSettings, proofSizes, proofTile, type ProofHouse } from '../../../src/widgets/workbench/proof';
import { STARTERS } from '../../../src/widgets/workbench/starters';
import { cap, device, snapshot } from '../../helpers/build';

// The house a widget is tried out in: the example house, or one's own to look at. Nothing that is asked there reaches a hub,
// what other widgets keep, or the dashboards.

type Settings = Record<string, WidgetSettingValue>;

function widgetOf(permissions: string[], settings: object[] = [], more: object = {}): WidgetFile {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'mine', name: 'Mine', html: '', css: '', js: '', permissions, settings: settings.map((one) => ({ title: 'x', ...one })), ...more });
  if (!file.ok) throw new Error(`${file.reason} ${file.field ?? ''}`);
  return file.widget;
}

// ----- a page with a real house, on which nothing may be asked to do something -----

const touched = (what: string): never => { throw new Error(`touched: ${what}`); };
/** What nobody may even look at. */
const never = <T extends object>(what: string): T => new Proxy({}, {
  get: (_, key) => touched(`${what}.${String(key)}`), has: (_, key) => touched(`${what}.${String(key)}`), ownKeys: () => touched(what), getOwnPropertyDescriptor: (_, key) => touched(`${what}.${String(key)}`),
}) as T;

const onoff = (value: boolean) => cap('onoff', { type: 'boolean', setable: true, value });
const LAMP = device({ id: 'my-lamp', name: 'My lamp', zoneId: 'attic', deviceClass: 'light', caps: [onoff(false), cap('dim', { setable: true, min: 0, max: 1, value: 0.5 })] });
const LOCK = device({ id: 'my-lock', name: 'My door', zoneId: 'attic', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] });
const METER = device({ id: 'my-meter', name: 'My sensor', zoneId: 'cellar', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 18, units: '°C' })] });
const zone = (id: string, name: string, parentId: string | null = null): Zone => ({ id, name, parentId });
const ZONES = { attic: zone('attic', 'Attic'), cellar: zone('cellar', 'Cellar'), empty: zone('empty', 'Empty room') };
const FLOWS: HomeySnapshot['flows'] = [{ id: 'my-flow', name: 'Everything off', kind: 'flow', startable: true }];

const PHOTO: FileInfo = { id: 'a'.repeat(32), name: 'lake', aliases: ['pond'], kind: 'photo', type: 'image/jpeg', bytes: 3, small: 0, light: false, added: '2026-01-01T00:00:00Z' };

function page() {
  let listening = 0;
  const counted = <Args extends unknown[]>(listen: (...args: Args) => () => void) => (...args: Args): (() => void) => {
    const stop = listen(...args);
    let on = true;
    listening += 1;
    return () => { if (on) listening -= 1; on = false; stop(); };
  };
  const inner = createStore((flush) => flush());
  inner.load(snapshot([LAMP, LOCK, METER], { zones: ZONES, flows: FLOWS }));
  const store: Store = {
    ...inner, subscribeDevice: counted(inner.subscribeDevice), subscribeStructure: counted(inner.subscribeStructure),
    load: () => touched('store.load'), apply: () => touched('store.apply'), touch: () => touched('store.touch'), control: () => touched('store.control'),
  };
  const read = vi.fn(async () => ({}));
  const weather = createReadSource<Weather>({
    read, parse: () => ({ temperature: 7 }) as unknown as Weather, everyMs: 60_000, setTimeout: () => 0, clearTimeout: () => {}, now: () => Date.now(), visible: () => true, onVisible: () => () => {},
  });
  const source: FileSource = {
    where: 'home', why: () => null, mayChange: () => true, address: () => 'blob:lake', bytes: async () => new Uint8Array([1, 2, 3]), light: async () => null,
    view: () => ({ revision: 1, files: [PHOTO], trash: [], used: { bytes: 3, files: 1 }, limit: { bytes: 9, files: 9 }, photos: 'whole' }),
    add: () => touched('files.add'), change: () => touched('files.change'), stop: () => touched('files.stop'), onChange: counted(() => () => {}),
  };
  const series = vi.fn(async () => ({ start: 0, end: 10, step: 5, updatesIn: 5, points: [{ at: 0, value: 18 }, { at: 5, value: 19 }] }));
  const real: UiContext = {
    store, t: createTranslate('en'), busy: () => touched('busy'), get actions(): never { return touched('actions'); },
    status: () => ({ route: 'local', canControl: true, canStartFlows: true, canArrange: true, demo: false }),
    history: {
      sources: async () => [], listed: async () => [{ log: 'homey:device:my-meter:measure_temperature', kind: 'device', type: 'number', deviceId: 'my-meter', capabilityId: 'measure_temperature' }],
      series, switches: async () => null, onBack: counted(() => () => {}),
    },
    files: { find: createFileLookup(source), source, version: () => 4 },
    widgets: {
      boards: () => [{ id: 'b-1', name: 'Downstairs', icon: 'home' }], own: () => [],
      weather: { ...weather, listen: counted(weather.listen), refresh: () => touched('weather.refresh'), clear: () => touched('weather.clear') } as typeof weather,
      get openBoard(): never { return touched('openBoard'); }, get stores(): never { return touched('stores'); }, get ask(): never { return touched('ask'); },
    },
  };
  return { real, inner, read, series, listening: () => listening };
}

const UNTOUCHED = (): UiContext => never('real');
const stops: (() => void)[] = [];
function proof(house: ProofHouse, widget: WidgetFile, { real = UNTOUCHED(), from = 'house' as 'house' | 'other', page: around = {}, language = 'en' as 'en' | 'nl' }: Partial<Omit<Parameters<typeof createProofContext>[0], 'house' | 'widget'>> = {}) {
  const made = createProofContext({ house, from, real, page: around, widget, language });
  stops.push(made.stop);
  return made;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
});

/** The widget run as a tile runs it, with nothing but what the context gives; `log`: what whoever tries it out sees. */
function run(ctx: UiContext, widget: WidgetFile, settings: Settings) {
  const posted: Record<string, unknown>[] = [];
  const log: ProofLine[] = [];
  const spec: WidgetTileSpec = { kind: 'widget', id: 't-1', size: 'wide', widget: `own:${widget.id}`, settings };
  const { widgets, history } = ctx;
  const chosen = chosenOf(widget, spec, null).store;
  const host = createWidgetHost({
    post: (message) => { posted.push(structuredClone(message)); },
    widget, spec, language: ctx.t.language, instance: spec.id, device: (id) => ctx.store.getDevice(id), theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }),
    canControl: () => ctx.status().canControl, setCapability: ctx.actions.setCapability, guard: ctx.actions.guard, ask: (...asked) => widgets!.ask!(...asked),
    async startFlow(id) {
      const flow = ctx.store.getSnapshot()!.flows.find((one) => one.id === id);
      return flow ? ctx.actions.startFlow(flow.id, flow.kind) : false;
    },
    openDevice: (id) => ctx.actions.openDevice(id), now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as never),
    onState: () => {}, onHeight: () => {}, onLeave: () => {}, paused: () => true, proof: { fault: () => {}, pointed: () => {}, log: (line) => { log.push(line); } },
    house: {
      snapshot: () => ctx.store.getSnapshot(), openBoard: (id) => widgets!.openBoard(id), asset: createWidgetFiles(ctx).asset,
      async history(ref, period) {
        const found = (await history!.listed!())!.find((one) => one.deviceId === ref.deviceId && one.capabilityId === ref.capabilityId);
        const read = found ? await history!.series(found, period) : null;
        return read ? { ok: true, value: { unit: null, start: read.start, end: read.end, step: read.step, points: read.points } } : { ok: false, reason: 'none' };
      },
      ...(widgets?.weather ? { weather: widgets.weather } : {}), ...(widgets?.energy ? { energy: widgets.energy } : {}),
    },
    ...(widgets?.stores && chosen !== null ? { store: widgets.stores.open(spec.widget, chosen) } : {}),
  });
  stops.push(() => host.stop());
  stops.push(ctx.store.subscribeStructure(() => host.structure()), ...host.chosen.devices.map((id) => ctx.store.subscribeDevice(id, () => host.device(ctx.store.getDevice(id)!))));
  const said = (message: object): void => host.receive({ eh: 'widget', ...message });
  const settle = async (ms = 0): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };
  let id = 0;
  return {
    host, log, posted, settle,
    async start(): Promise<void> { said({ type: 'hello' }); await settle(); said({ type: 'ready' }); },
    async call(method: string, ...args: unknown[]): Promise<unknown> {
      const mine = id += 1;
      said({ type: 'call', id: mine, method, args });
      await settle();
      return posted.find((message) => message['type'] === 'answer' && message['id'] === mine)?.['result'];
    },
    calls: () => log.flatMap((line) => (line.kind === 'call' ? [`${line.method} ${line.answer}`] : [])),
  };
}

const CONTROLS = widgetOf(['devices', 'control', 'flows', 'boards'], [{ id: 'one', type: 'device' }, { id: 'other', type: 'device' }, { id: 'flow', type: 'flow' }, { id: 'board', type: 'board' }]);

describe('my own house', () => {
  test('shows its devices, and a widget controls nothing there: it hears no, and that stands in the log once', async () => {
    const { real, inner } = page();
    const { ctx } = proof('mine', CONTROLS, { real });
    expect(ctx.store.getDevices()).toEqual([LAMP, LOCK, METER]);
    expect(ctx.status()).toMatchObject({ canControl: false, canStartFlows: false, canArrange: false });
    const tried = run(ctx, CONTROLS, { one: 'my-lamp', other: 'my-lock', flow: 'my-flow', board: pickedValue('board', 'b-1') });
    await tried.start();
    expect(await tried.call('setCapabilityValue', 'my-lamp', 'onoff', true)).toBe('refused');
    expect(await tried.call('setCapabilityValue', 'my-lock', 'locked', false)).toBe('refused');
    expect(await tried.call('startFlow', 'my-flow')).toBe('refused');
    // these say nothing of whether something opened, and nothing does
    await tried.call('openDevice', 'my-lamp');
    await tried.call('openBoard', 'b-1');
    expect(tried.calls()).toEqual(['setCapabilityValue refused', 'setCapabilityValue refused', 'startFlow refused', 'openDevice done', 'openBoard done']);
    expect(inner.getDevices()).toEqual([LAMP, LOCK, METER]);
  });

  test('no command leads out of it, whoever asks: every action of the page throws at the first touch', async () => {
    const { real, inner } = page();
    const { ctx } = proof('mine', CONTROLS, { real });
    const lamp = { kind: 'light', id: 'x', deviceId: 'my-lamp', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' } as const;
    ctx.actions.toggle(lamp);
    ctx.actions.slide('my-lamp', 'dim', 1, true);
    ctx.actions.press('my-lamp', 'onoff');
    ctx.actions.setCapability('my-lamp', 'onoff', true);
    ctx.actions.guard('my-lock', 'locked', false);
    ctx.actions.lamps(['my-lamp'], true);
    ctx.actions.nudge('my-lamp', 1);
    ctx.actions.aim('my-lamp', 'dim', 1);
    ctx.actions.openDevice('my-lamp');
    expect(await ctx.actions.startFlow('my-flow', 'flow')).toBe(false);
    expect(await ctx.widgets!.ask!('my-lock', 'locked', false, 'Mine')).toBe(false);
    ctx.widgets!.openBoard('b-1');
    ctx.store.apply({ type: 'deviceRemoved', deviceId: 'my-lamp' });
    ctx.store.load(snapshot([]));
    ctx.store.touch('my-lamp');
    await ctx.store.control('my-lamp', 'onoff', true, async () => touched('a command'));
    expect(ctx.busy('my-lock')).toBeNull();
    expect(inner.getDevices()).toEqual([LAMP, LOCK, METER]);
    // what could set or change something of the house is not there at all
    for (const way of ['setMood', 'setVariable', 'lists', 'appApi', 'live']) expect(ctx.widgets).not.toHaveProperty(way);
    for (const way of ['popups', 'plans', 'camera']) expect(ctx).not.toHaveProperty(way);
  });

  test('what changes in the house comes along, and nothing after the trial stopped', async () => {
    const { real, inner } = page();
    const { ctx, stop } = proof('mine', CONTROLS, { real });
    const heard = vi.fn();
    ctx.store.subscribeDevice('my-lamp', heard);
    inner.apply({ type: 'capability', deviceId: 'my-lamp', capabilityId: 'onoff', value: true, at: null });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ctx.store.getDevice('my-lamp')?.capabilities['onoff']?.value).toBe(true);
    stop();
    inner.apply({ type: 'capability', deviceId: 'my-lamp', capabilityId: 'onoff', value: false, at: null });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('history and the weather come from what the page shares, within what a widget may ask', async () => {
    const { real, read, series } = page();
    const widget = widgetOf(['devices', 'history', 'weather'], [{ id: 'one', type: 'device' }]);
    const { ctx } = proof('mine', widget, { real });
    const tried = run(ctx, widget, { one: 'my-meter' });
    await tried.start();
    expect(await tried.call('weather')).toEqual({ ok: true, value: { temperature: 7 } });
    await tried.call('weather');
    expect(read).toHaveBeenCalledTimes(1);
    for (let i = 0; i < HOST_LIMITS.history; i += 1) expect(await tried.call('history', 'my-meter', 'measure_temperature', 'last24Hours')).toMatchObject({ ok: true, value: { points: [{ value: 18 }, { value: 19 }] } });
    expect(await tried.call('history', 'my-meter', 'measure_temperature', 'last24Hours')).toEqual({ ok: false, reason: 'too-often' });
    expect(series).toHaveBeenCalledTimes(HOST_LIMITS.history);
    expect(tried.log.at(-1)).toMatchObject({ kind: 'call', method: 'history', what: 'My sensor, measure_temperature, last24Hours', answer: 'too-often' });
  });

  test('a file is the one that was chosen, to read and not to change', async () => {
    const { real } = page();
    const widget = widgetOf(['assets'], [{ id: 'photo', type: 'asset' }]);
    const { ctx } = proof('mine', widget, { real });
    const tried = run(ctx, widget, { photo: pickedValue('asset', 'asset:lake') });
    await tried.start();
    expect(await tried.call('asset', 'photo')).toMatchObject({ ok: true, value: { type: 'image/jpeg', kind: 'image' } });
    const { source } = ctx.files!;
    expect(source.view().files).toEqual([PHOTO]);
    expect(source.mayChange()).toBe(false);
    expect(await source.add({} as never)).toHaveProperty('no');
    expect(await source.change([])).toHaveProperty('no');
    source.stop();
    expect(ctx.files!.version()).toBe(4);
  });

  test('is only the house of the page: without files, history or weather there are none in the trial either', () => {
    const { real } = page();
    const { store, t, status } = real;
    const { ctx } = proof('mine', CONTROLS, { real: { store, t, status, busy: () => null, get actions(): never { return touched('actions'); } } });
    expect(ctx.history).toBeUndefined();
    expect(ctx.files).toBeUndefined();
    expect(ctx.widgets!.weather).toBeUndefined();
    expect(ctx.widgets!.boards()).toEqual([]);
  });
});

describe('a widget from someone else', () => {
  test.each(['mine', 'example'] as const)('is always tried out in the example house, also when it is asked for %s', async (house) => {
    const { ctx, stop } = proof(house, CONTROLS, { from: 'other' });
    expect(ctx.store.getSnapshot()!.homeyId).toBe('example-house');
    const tried = run(ctx, CONTROLS, guessSettings(CONTROLS, ctx.store.getSnapshot()!, {}));
    await tried.start();
    expect(await tried.call('setCapabilityValue', tried.host.chosen.devices[0], 'onoff', true)).toBe('done');
    stop();
  });

  test('does not start on a screen that keeps those off, and one of this house does', () => {
    const around = { held: () => true, safe: () => false };
    expect(proof('example', CONTROLS, { from: 'other', page: around }).ctx.widgets!.held!('mine')).toBe(true);
    expect(proof('example', CONTROLS, { from: 'house', page: around }).ctx.widgets!.held!('mine')).toBe(false);
    expect(proof('example', CONTROLS, { from: 'other' }).ctx.widgets!.held!('mine')).toBe(false);
  });
});

describe('the example house', () => {
  test('a lamp goes on, and the widget hears it', async () => {
    const { ctx } = proof('example', CONTROLS);
    const tried = run(ctx, CONTROLS, { one: 'living-mood', other: 'hall-lock', flow: ctx.store.getSnapshot()!.flows[0]!.id });
    await tried.start();
    expect(await tried.call('setCapabilityValue', 'living-mood', 'onoff', true)).toBe('done');
    await tried.settle(1000);
    const news = tried.posted.filter(({ type }) => type === 'news').flatMap(({ devices }) => (devices as { changed: Device[] } | undefined)?.changed ?? []);
    expect(news.filter(({ id }) => id === 'living-mood').at(-1)?.capabilities['onoff']?.value).toBe(true);
    expect(await tried.call('startFlow', tried.host.chosen.flows[0])).toBe('done');
    expect(tried.calls()).toEqual(['setCapabilityValue done', 'startFlow done']);
  });

  test.each([['a lock', 'hall-lock', 'locked', false], ['a garage door', 'garage-door', 'garagedoor_closed', false], ['an alarm', 'hall-alarm', 'homealarm_state', 'armed']] as const)('%s is always asked first, and the answer is no', async (_, id, capabilityId, value) => {
    const { ctx } = proof('example', CONTROLS);
    const before = ctx.store.getDevice(id)!.capabilities[capabilityId]!.value;
    expect(before).not.toBe(value);
    const tried = run(ctx, CONTROLS, { one: id });
    await tried.start();
    expect(await tried.call('setCapabilityValue', id, capabilityId, value)).toBe('declined');
    // also by a way around the question
    ctx.actions.setCapability(id, capabilityId, value);
    ctx.actions.guard(id, capabilityId, value);
    await tried.settle(60_000);
    expect(ctx.store.getDevice(id)!.capabilities[capabilityId]!.value).toBe(before);
    expect(tried.calls()).toEqual(['setCapabilityValue declined']);
  });

  test('has history, weather, energy, dashboards and a picture of its own', async () => {
    const widget = widgetOf(['devices', 'history', 'weather', 'energy', 'boards', 'assets', 'zones'], [{ id: 'one', type: 'device' }, { id: 'photo', type: 'asset' }, { id: 'drawing', type: 'asset', file: 'icon' }, { id: 'board', type: 'board' }]);
    const { ctx } = proof('example', widget);
    // a name of a file of one's own house stands for the same picture
    const tried = run(ctx, widget, { one: 'living-motion', photo: pickedValue('asset', 'asset:lake'), drawing: pickedValue('asset', 'asset:star'), board: pickedValue('board', ctx.widgets!.boards()[0]!.id) });
    await tried.start();
    const history = await tried.call('history', 'living-motion', 'measure_temperature', 'last24Hours') as { ok: true; value: { points: unknown[] } };
    expect(history.value.points.length).toBeGreaterThan(100);
    expect(await tried.call('weather')).toMatchObject({ ok: true });
    expect(await tried.call('energy', 'week')).toMatchObject({ ok: true });
    expect(await tried.call('openBoard', tried.host.chosen.boards[0])).toBe('done');
    for (const [id, kind] of [['photo', 'image'], ['drawing', 'icon']] as const) {
      const { value } = await tried.call('asset', id) as { value: { bytes: ArrayBuffer; type: string; kind: string } };
      expect(value).toMatchObject({ type: 'image/svg+xml', kind });
      expect(new TextDecoder().decode(value.bytes)).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^]*<\/svg>$/);
    }
    expect(ctx.files!.source.mayChange()).toBe(false);
    expect(ctx.files!.find('asset:lake', 'font')).toBeNull();
  });

  test('is there at once and speaks the language that is asked', () => {
    const [en, nl] = (['en', 'nl'] as const).map((language) => proof('example', CONTROLS, { language }).ctx);
    expect(en!.store.getDevice('living-mood')!.name).toBe('Mood lamp');
    expect(nl!.store.getDevice('living-mood')!.name).toBe('Sfeerlamp');
    expect(nl!.t.language).toBe('nl');
    expect(en!.status()).toMatchObject({ route: 'local', canControl: true, demo: true, canArrange: false });
  });

  test('has no other own widget than the one that is made', () => {
    expect(proof('example', CONTROLS).ctx.widgets!.own!()).toEqual([CONTROLS]);
    expect(proof('mine', CONTROLS, { real: page().real }).ctx.widgets!.own!()).toEqual([CONTROLS]);
  });
});

describe('what a widget keeps in a trial', () => {
  const NOTES = widgetOf(['storage'], [{ id: 'store', type: 'store' }]);
  const real = (house: ProofHouse): UiContext => (house === 'mine' ? page().real : UNTOUCHED());

  test.each(['mine', 'example'] as const)('stands in the memory of the trial alone, begins empty and is gone after it (%s)', async (house) => {
    const { ctx, store, stop } = proof(house, NOTES, { real: real(house) });
    const settings = guessSettings(NOTES, ctx.store.getSnapshot()!, {});
    expect(settings['store']).toMatch(STORE_ID);
    expect(ctx.widgets!.stores!.open('own:mine', settings['store'] as string)).toBe(store);
    expect(ctx.widgets!.stores).toBe(ctx.widgets!.stores);
    const tried = run(ctx, NOTES, settings);
    await tried.start();
    expect(await tried.call('store.keys')).toEqual({ ok: true, value: [] });
    expect(await tried.call('store.set', 'tea', { at: 4 })).toEqual({ ok: true, value: { waiting: false } });
    expect(await tried.call('store.get', 'tea')).toEqual({ ok: true, value: { value: { at: 4 }, revision: 1 } });
    expect(tried.log.at(-2)).toMatchObject({ kind: 'store', keys: 1 });
    expect(proof(house, NOTES, { real: real(house) }).store.get().entries.size).toBe(0);
    stop();
    expect(store.get()).toMatchObject({ stand: 'gone', bytes: 0 });
    expect(store.get().entries.size).toBe(0);
    expect(await store.change([{ set: 'tea', value: 1 }])).toEqual(['gone']);
    expect(store.get().entries.size).toBe(0);
  });

  test('keeps to the most a store can hold, and tells who listens what changed', async () => {
    const { store } = proof('example', NOTES);
    const heard = vi.fn();
    const stopHearing = store.listen(heard);
    const large = 'x'.repeat(STORE_MAX.value - 2);
    const said: string[] = [];
    for (let i = 0; i < 10; i += 1) said.push(...await store.change([{ set: `k${i}`, value: large }]));
    expect(said).toContain('full');
    expect(store.get().bytes).toBeLessThanOrEqual(STORE_MAX.bytes);
    expect(await store.change([{ set: 'k0', value: `${large}more` }])).toEqual(['too-big']);
    expect(heard).toHaveBeenNthCalledWith(1, expect.objectContaining({ stand: 'ready' }), { keys: ['k0'], by: 'here' });
    stopHearing();
    heard.mockClear();
    expect(await store.change([{ remove: 'k0' }])).toEqual(['ok']);
    expect(store.get().entries.has('k0')).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });

  test('is not there for a widget that may not keep anything', () => {
    expect(proof('example', CONTROLS).ctx.widgets!.stores).toBeUndefined();
    expect(proof('mine', CONTROLS, { real: page().real }).ctx.widgets!.stores).toBeUndefined();
  });

  test('nothing else can be asked of what is kept in the house', async () => {
    const { stores } = proof('mine', NOTES, { real: page().real }).ctx.widgets!;
    expect(stores!.infos.get()).toEqual([]);
    expect(await stores!.manage({ remove: '0'.repeat(32) })).toBe('refused');
    stores!.infos.refresh();
    await stores!.forget();
    stores!.stop();
  });
});

describe('the end of a trial', () => {
  test('nobody listens to the house any more, and who still asks hears nothing', () => {
    const { real, listening } = page();
    let resting = 0;
    const around = { onResting: () => { resting += 1; return () => { resting -= 1; }; } };
    const { ctx, stop } = proof('mine', CONTROLS, { real, page: around });
    const listenAll = (): (() => void)[] => [
      ctx.store.subscribeDevice('my-lamp', () => {}), ctx.store.subscribeStructure(() => {}), ctx.widgets!.weather!.listen(() => {}),
      ctx.files!.source.onChange(() => {}), ctx.history!.onBack!(() => {}), ctx.widgets!.onResting!(() => {}),
    ];
    const [first] = listenAll();
    expect([listening(), resting]).toEqual([5, 1]);
    first!();
    expect(listening()).toBe(4);
    stop();
    expect([listening(), resting]).toEqual([0, 0]);
    for (const again of listenAll()) again();
    first!();
    expect([listening(), resting]).toEqual([0, 0]);
  });

  test('nothing of the example house goes on', async () => {
    const { ctx, stop } = proof('example', CONTROLS);
    const heard = vi.fn();
    ctx.widgets!.weather!.listen(heard);
    ctx.widgets!.energy!('day').listen(heard);
    ctx.store.subscribeDevice('living-plug', heard);
    await vi.advanceTimersByTimeAsync(5000);
    // the values move by themselves
    expect(heard.mock.calls.length).toBeGreaterThan(2);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    heard.mockClear();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(heard).not.toHaveBeenCalled();
  });

  test('what the page says of itself goes along: own widgets off, resting, and that somebody is busy', () => {
    const used = vi.fn();
    const { widgets } = proof('example', CONTROLS, { page: { safe: () => true, resting: () => true, used } }).ctx;
    expect([widgets!.safe!(), widgets!.resting!()]).toEqual([true, true]);
    widgets!.used!();
    expect(used).toHaveBeenCalledTimes(1);
  });
});

describe('what is chosen for a trial', () => {
  const house = (): HomeySnapshot => proof('example', CONTROLS).ctx.store.getSnapshot()!;
  const mine = snapshot([LOCK, METER, LAMP], { zones: ZONES, flows: FLOWS });
  const readable = (one: Device | undefined) => Object.values(one?.capabilities ?? {}).filter(({ value }) => typeof value === 'number');

  test('a device that can do what the widget does, with a value to show', () => {
    const one = STARTERS.find(({ id }) => id === 'one-device')!.widget;
    const { device: id, value } = guessSettings(one, house(), {}) as Record<string, string>;
    const chosen = house().devices[id!]!;
    expect(chosen.capabilities['onoff']).toMatchObject({ setable: true });
    expect(readable(chosen).map((capability) => capability.id)).toContain(value);
    // of a widget that only shows, one that measures
    const shows = widgetOf(['devices'], [{ id: 'one', type: 'device' }, { id: 'value', type: 'capability', device: 'one' }]);
    expect(guessSettings(shows, mine, {})).toEqual({ one: 'my-meter', value: 'measure_temperature' });
    // the property its file names goes first
    const dims = widgetOf(['devices'], [{ id: 'one', type: 'device' }, { id: 'value', type: 'capability', device: 'one', default: 'dim' }]);
    expect(guessSettings(dims, mine, {})).toEqual({ one: 'my-lamp', value: 'dim' });
    // never a lock for one that switches
    expect(guessSettings(widgetOf(['devices', 'control'], [{ id: 'one', type: 'device' }]), mine, {})).toEqual({ one: 'my-lamp' });
  });

  test('others for every setting, as long as there are', () => {
    const three = widgetOf(['devices'], [{ id: 'a', type: 'device' }, { id: 'b', type: 'device' }, { id: 'c', type: 'device' }, { id: 'd', type: 'device' }]);
    const { a, b, c, d } = guessSettings(three, mine, {});
    expect(new Set([a, b, c]).size).toBe(3);
    expect(typeof d).toBe('string');
    const panel = STARTERS.find(({ id }) => id === 'full')!.widget;
    const rooms = Object.values(guessSettings(panel, house(), {}));
    expect(new Set(rooms).size).toBe(4);
    for (const room of rooms) expect(Object.values(house().devices).some(({ zoneId }) => zoneId === room)).toBe(true);
    // two rooms with something in them: the others stay empty
    expect(Object.values(guessSettings(panel, mine, {}))).toEqual(['attic', 'cellar']);
    // what somebody chose further on is not chosen once more before it
    expect(guessSettings(panel, mine, { room2: 'attic/*' })).toEqual({ room1: 'cellar', room2: 'attic/*' });
  });

  test('a room that has what goes with it', () => {
    const warmth = widgetOf(['devices'], [{ id: 'room', type: 'zone' }, { id: 'kind', type: 'class', kind: 'climate', zone: 'room' }]);
    expect(guessSettings(warmth, mine, {})).toEqual({ room: 'cellar', kind: pickedValue('class', 'climate@here') });
    // somebody chose a room without it: then of the whole house
    expect(guessSettings(warmth, mine, { room: 'attic' })).toEqual({ room: 'attic', kind: pickedValue('class', 'climate') });
  });

  test('every kind of setting, as the window with the settings of a widget keeps it', () => {
    const all = widgetOf(['devices', 'flows', 'boards', 'assets', 'storage', 'zones'], [
      { id: 'lamps', type: 'devices', max: 2, kind: 'lights' }, { id: 'room', type: 'zone' }, { id: 'kind', type: 'class', kind: 'climate' }, { id: 'here', type: 'class', kind: 'lights', zone: 'room' }, { id: 'any', type: 'class' },
      { id: 'flow', type: 'flow' }, { id: 'board', type: 'board' }, { id: 'photo', type: 'asset' }, { id: 'store', type: 'store' },
      { id: 'form', type: 'dropdown', values: [{ id: 'round', title: 'Round' }, { id: 'square', title: 'Square' }] },
    ]);
    const { ctx } = proof('example', all);
    const chosen = guessSettings(all, ctx.store.getSnapshot()!, {}, { boards: ctx.widgets!.boards(), files: ctx.files!.source.view().files });
    const { devices } = ctx.store.getSnapshot()!;
    const lamps = (chosen['lamps'] as string).split(',');
    expect(lamps.map((id) => devices[id]!.deviceClass)).toEqual(['light', 'light']);
    expect(chosen['kind']).toBe(pickedValue('class', 'climate'));
    expect(chosen['here']).toBe(pickedValue('class', 'lights@here'));
    expect(chosen['any']).toBe(pickedValue('class', 'lights'));
    expect(chosen['board']).toBe(pickedValue('board', ctx.widgets!.boards()[0]!.id));
    expect(chosen['photo']).toBe(pickedValue('asset', `asset:${ctx.files!.source.view().files.find(({ kind }) => kind === 'photo')!.name}`));
    expect(chosen['form']).toBe('round');
    const { found, groups, flows, boards, assets, store } = chosenOf(all, { kind: 'widget', id: 't', size: 'wide', widget: 'own:mine', settings: chosen }, ctx.store.getSnapshot()!);
    expect(found).toBeGreaterThan(0);
    for (const [id, ids] of Object.entries(groups)) expect(ids.length, id).toBeGreaterThan(0);
    expect([flows.length, boards.length, Object.keys(assets), store]).toEqual([1, 1, ['photo'], chosen['store']]);
    // where nobody says what there is, nothing is chosen that may not be there
    const without = guessSettings(all, ctx.store.getSnapshot()!, {});
    expect([without['board'], without['photo']]).toEqual([undefined, undefined]);
  });

  test('what the file gives by itself, and what somebody writes, is left alone', () => {
    const plain = widgetOf([], [{ id: 'title', type: 'text', default: 'Hello' }, { id: 'most', type: 'number', default: 3 }, { id: 'on', type: 'checkbox', default: true }, { id: 'form', type: 'dropdown', default: 'b', values: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }]);
    expect(guessSettings(plain, mine, {})).toEqual({});
    expect(guessSettings(plain, mine, { title: '', most: 7, on: false, form: 'a', gone: 'x' })).toEqual({ title: '', most: 7, on: false, form: 'a' });
    expect(guessSettings(plain, mine, { title: 4, most: 'many', on: 'yes', form: 'c' })).toEqual({});
  });

  test('what somebody chose in the trial stays while it is there, also when that is nothing', () => {
    const some = widgetOf(['devices', 'flows', 'boards', 'assets'], [
      { id: 'one', type: 'device' }, { id: 'value', type: 'capability', device: 'one' }, { id: 'more', type: 'devices', max: 3 }, { id: 'room', type: 'zone' }, { id: 'kind', type: 'class', zone: 'room' },
      { id: 'flow', type: 'flow' }, { id: 'board', type: 'board' }, { id: 'photo', type: 'asset' },
    ]);
    const there = { boards: [{ id: 'b-1', name: 'Downstairs', icon: 'home' }, { id: 'b-2', name: 'Upstairs', icon: 'home' }], files: [PHOTO, { ...PHOTO, name: 'sea', aliases: [] }] };
    const kept: Settings = {
      one: 'my-lamp', value: 'onoff', more: 'my-lock,my-lamp', room: 'cellar/*', kind: pickedValue('class', 'security'), flow: 'my-flow', board: pickedValue('board', 'b-2'), photo: pickedValue('asset', 'asset:sea'),
    };
    expect(guessSettings(some, mine, kept, there)).toEqual(kept);
    expect(guessSettings(some, mine, { ...kept, photo: pickedValue('asset', 'asset:pond') }, there)['photo']).toBe(pickedValue('asset', 'asset:pond'));
    const nothing = Object.fromEntries(Object.keys(kept).map((id) => [id, null]));
    expect(guessSettings(some, mine, nothing, there)).toEqual(nothing);
    // of what is gone, or was kept for another kind of setting, another takes its place
    const gone = guessSettings(some, mine, {
      one: 'sold', value: 'onoff', more: 'sold,my-lamp', room: 'garage', kind: 'lights', flow: 'old', board: pickedValue('board', 'b-9'), photo: pickedValue('asset', 'asset:gone'),
    }, there);
    expect(gone).toMatchObject({ one: 'my-meter', value: 'measure_temperature', more: 'my-lamp', room: 'attic', flow: 'my-flow', board: pickedValue('board', 'b-1'), photo: pickedValue('asset', 'asset:lake') });
    expect(gone['kind']).toBe(pickedValue('class', 'lights@here'));
  });

  test('the same house always gives the same choice, however it is read, and an empty one gives none', () => {
    const turned: HomeySnapshot = {
      ...house(), devices: Object.fromEntries(Object.entries(house().devices).reverse()), zones: Object.fromEntries(Object.entries(house().zones).reverse()), flows: [...house().flows].reverse(),
    };
    const every = widgetOf(['devices', 'control', 'flows'], [{ id: 'a', type: 'device' }, { id: 'b', type: 'devices' }, { id: 'c', type: 'zone' }, { id: 'd', type: 'class' }, { id: 'e', type: 'flow' }]);
    expect(guessSettings(every, turned, {})).toEqual(guessSettings(every, house(), {}));
    for (const { widget } of STARTERS) expect(guessSettings(widget, turned, {})).toEqual(guessSettings(widget, house(), {}));
    expect(guessSettings(every, snapshot([]), {})).toEqual({});
    expect(house().flows.length).toBeGreaterThan(1);
  });
});

describe('the sizes of a trial', () => {
  const fits = (widget: WidgetFile): string[] => proofSizes(widget).filter((one) => one.fits).map(({ id }) => id);
  const sized = (cols: number[], rows: number[], more: object = {}): WidgetFile => widgetOf([], [], { sizes: { cols, rows, ...more } });

  test('are those of a tile, a panel and the whole dashboard, and the file says which it can have', () => {
    const all = proofSizes(sized([1, 4], [1, 3], { panel: true, full: true }));
    expect(all.map(({ id }) => id)).toEqual(['1x1', '2x1', '2x2', '4x2', '4x3', 'panel', 'full']);
    expect(all.map(({ cols, rows }) => `${cols}x${rows}`).slice(0, 5)).toEqual(['1x1', '2x1', '2x2', '4x2', '4x3']);
    expect(all.map(({ panel, full }) => [panel, full])).toEqual([...Array.from({ length: 5 }, () => [false, false]), [true, false], [true, true]]);
    expect(all.every((one) => one.fits)).toBe(true);
    expect(fits(sized([1, 2], [1, 2]))).toEqual(['1x1', '2x1', '2x2']);
    expect(fits(sized([2, 4], [3, 3], { panel: true }))).toEqual(['4x3', 'panel']);
    expect(proofSizes(sized([1, 2], [1, 2])).map(({ id }) => id)).toEqual(all.map(({ id }) => id));
  });

  test('there is always one of a tile: a widget that fits in none of these has its smallest too', () => {
    const odd = sized([3, 3], [1, 1], { panel: true });
    expect(proofSizes(odd)[0]).toEqual({ id: '3x1', cols: 3, rows: 1, panel: false, full: false, fits: true });
    expect(fits(odd)).toEqual(['3x1', 'panel']);
  });

  test('a file of version 1 has the sizes it names', () => {
    const first = (sizes: string[]): WidgetFile => {
      const file = parseWidgetFile({ format: 'expressive-home-widget', version: 1, id: 'old', name: 'Old', html: '', css: '', js: '', sizes });
      if (!file.ok) throw new Error(file.reason);
      return file.widget;
    };
    expect(fits(first(['single']))).toEqual(['1x1', 'panel']);
    expect(fits(first(['wide']))).toEqual(['2x1', '2x2', '4x2', '4x3', 'panel']);
    expect(fits(first(['single', 'wide']))).toEqual(['1x1', '2x1', '2x2', '4x2', '4x3', 'panel']);
  });
});

describe('a widget that draws tiles', () => {
  const t = createTranslate('nl');
  const ring = (kinds: string[] = ['climate'], sizes: object = { cols: [1, 2], rows: [1, 2], panel: true }): WidgetFile => widgetOf([], [], { sizes, draws: { kinds } });

  test('has only the sizes of a tile', () => {
    expect(proofSizes(ring()).map(({ id, fits }) => [id, fits])).toEqual([['1x1', true], ['2x1', true], ['2x2', true], ['4x2', false], ['4x3', false]]);
  });

  test('has a tile of every kind in the example house, that may be drawn in another way', () => {
    for (const kind of TEMPLATE_KINDS) {
      const found = proofTile(kind, 'example', { devices: {}, flows: [] }, t);
      expect(found?.spec.kind, kind).toBe(kind);
      expect(mayBeFree(found!.spec, found!.device), kind).toBe(true);
    }
  });

  test('has the first tile of its kind that can be reached in the own house, or none', () => {
    const mine = { devices: { [LOCK.id]: { ...LOCK, available: false }, [LAMP.id]: LAMP, 'other-lock': { ...LOCK, id: 'other-lock' } }, flows: FLOWS };
    expect(proofTile('guard', 'mine', mine, t)?.device?.id).toBe('other-lock');
    expect(proofTile('light', 'mine', mine, t)?.spec).toMatchObject({ kind: 'light', deviceId: LAMP.id });
    expect(proofTile('flow', 'mine', mine, t)?.spec).toMatchObject({ kind: 'flow', flowId: 'my-flow' });
    expect(proofTile('climate', 'mine', mine, t)).toBeNull();
  });

  test('can be seen with an alarm where the dashboard shows one on such a tile', () => {
    const danger = TEMPLATE_KINDS.filter((kind) => {
      const found = alarmOn(proofTile(kind, 'example', { devices: {}, flows: [] }, t)!, t);
      if (found) expect(tileView(found.spec as never, found.device!, t).state, kind).toBe('danger');
      return found !== null;
    });
    expect(danger).toEqual(expect.arrayContaining(['climate', 'guard', 'generic', 'cover']));
    expect(danger).not.toContain('light');
    expect(danger).not.toContain('flow');
  });
});
