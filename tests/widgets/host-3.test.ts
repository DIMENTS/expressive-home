import { describe, expect, test, vi } from 'vitest';
import type { WidgetInsets } from '../../src/ui/model/full-view';
import type { Device } from '../../src/homey/types';
import type { WidgetSettingValue } from '../../src/dashboard/types';
import { createWidgetHost, HOST_LIMITS, withLine, type HostDeps, type ProofLine } from '../../src/widgets/host';
import { applyStoreOps, emptyStore, newStoreId, STORE_MAX, storeBytes, type StoreChange, type StoreSight, type WidgetStore } from '../../src/widgets/stores';
import { parseWidgetFile } from '../../src/widgets/widget-file';
import type { FrameFault } from '../../src/widgets/workbench/problems';
import type { PointedPiece } from '../../src/widgets/workbench/where';

// What a host tells a widget of the room it has to leave, what it takes for somebody using it, and what a workbench hears of
// a widget that is tried out.

type Message = Record<string, unknown>;
const ROOM: WidgetInsets = { top: 0, right: 0, bottom: 0, left: 0, corner: { at: 'br', size: 88 } };
const alarmed = (top: number): WidgetInsets => ({ ...ROOM, top });

/** A widget that may do these things, with what was chosen for it. */
function widgetOf(permissions: string[], settings: object[], chosen: Record<string, WidgetSettingValue>): Pick<HostDeps, 'widget' | 'spec'> {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'night', name: 'Night', html: '', css: '', js: '', permissions, settings });
  if (!file.ok) throw new Error(`${file.reason} ${file.field ?? ''}`);
  return { widget: file.widget, spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'own:night', settings: chosen } };
}

/** What a widget keeps, for as long as a test takes. */
function keeper(): WidgetStore {
  let doc = emptyStore();
  const listeners = new Set<(sight: StoreSight, change: StoreChange | null) => void>();
  const get = (): StoreSight => ({ stand: 'ready', where: 'here', entries: new Map(Object.entries(doc.entries).map(([key, entry]) => [key, { ...entry, waiting: false }])), may: true, bytes: storeBytes(doc), waiting: 0, disk: false, readAt: 0, ahead: 0 });
  return {
    id: newStoreId(), get, revive: async () => 'ok', look: () => () => {},
    change: async (ops) => {
      const done = applyStoreOps(doc, ops, { now: 0 });
      doc = done.doc;
      return done.results as 'ok'[];
    },
    listen: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

function bed(over: Partial<HostDeps> = {}) {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'night', name: 'Night', html: '', css: '', js: '', permissions: [] });
  if (!file.ok) throw new Error(file.reason);
  const posted: { at: number; message: Message }[] = [];
  let now = 1000;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  let count = 0;
  const deps: HostDeps = {
    post: (message) => { posted.push({ at: now, message: structuredClone(message) }); },
    widget: file.widget, spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'own:night', settings: {} }, language: 'en', instance: 't-1',
    device: () => undefined, theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }), canControl: () => true,
    setCapability: () => {}, guard: () => {}, startFlow: async () => false, openDevice: () => {}, ask: async () => false,
    now: () => now,
    setTimeout: (fn, ms) => { count += 1; timers.push({ id: count, at: now + ms, fn }); return count; },
    clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
    onState: () => {}, onHeight: () => {}, onLeave: () => {}, paused: () => true,
    ...over,
  };
  const host = createWidgetHost(deps);
  const from = (message: Message) => host.receive({ eh: 'widget', ...message });
  const run = (ms: number): void => {
    const until = now + ms;
    for (;;) {
      const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((timer) => timer !== next);
      now = Math.max(now, next.at);
      next.fn();
    }
    now = until;
  };
  const sent = (type: string) => posted.filter(({ message }) => message['type'] === type);
  const start = (): Message => { from({ type: 'hello' }); from({ type: 'ready' }); return sent('load')[0]!.message; };
  return { host, from, run, start, posted: () => posted.map(({ message }) => message), news: () => sent('news'), back: (ms: number) => { now -= ms; } };
}

describe('the room it has to leave', () => {
  test('goes along at the start only where the dashboard has something to say of it', () => {
    expect(bed({ insets: () => ROOM }).start()['insets']).toEqual(ROOM);
    expect(bed({ insets: () => null }).start()).not.toHaveProperty('insets');
    expect(bed().start()).not.toHaveProperty('insets');
  });

  test('is told again when it is another, and not when it is the same', () => {
    const b = bed({ insets: () => ROOM });
    b.start();
    b.host.insets({ ...ROOM });
    b.run(1000);
    expect(b.news()).toEqual([]);
    b.host.insets(alarmed(72));
    expect(b.news().map(({ message }) => message)).toEqual([{ type: 'news', insets: alarmed(72) }]);
  });

  test('at most four times a second, the last as it is in the end', () => {
    const b = bed({ insets: () => ROOM });
    b.start();
    b.run(1000);
    for (let i = 1; i <= 40; i += 1) { b.host.insets(alarmed(i)); b.run(25); }
    b.run(1000);
    const told = b.news();
    expect(told.length).toBeLessThanOrEqual(HOST_LIMITS.newsPerSecond + 1);
    told.slice(1).forEach(({ at }, i) => expect(at - told[i]!.at).toBeGreaterThanOrEqual(1000 / HOST_LIMITS.newsPerSecond));
    expect(told.at(-1)!.message['insets']).toEqual(alarmed(40));
  });

  test('what comes and goes between two times is no news', () => {
    const b = bed({ insets: () => ROOM });
    b.start();
    b.host.insets(alarmed(10));
    b.host.insets(alarmed(20));
    b.host.insets(alarmed(10));
    b.run(1000);
    expect(b.news()).toHaveLength(1);
  });

  test('of a widget that is a usual tile again, it is told that there is none any more', () => {
    const b = bed({ insets: () => ROOM });
    b.start();
    b.host.insets(null);
    expect(b.news().map(({ message }) => message)).toEqual([{ type: 'news', insets: null }]);
  });

  test('what changes before the widget starts is what it starts with', () => {
    let room = ROOM;
    const b = bed({ insets: () => room });
    room = alarmed(30);
    b.host.insets(room);
    expect(b.start()['insets']).toEqual(alarmed(30));
    b.run(1000);
    expect(b.news()).toEqual([]);
  });

  test('says nothing to a widget that was stopped', () => {
    const b = bed({ insets: () => ROOM });
    b.start();
    b.host.stop();
    b.host.insets(alarmed(5));
    b.run(1000);
    expect(b.news()).toEqual([]);
  });
});

describe('somebody uses it', () => {
  const used = (focused: () => boolean, over: Partial<HostDeps> = {}) => {
    const onInput = vi.fn();
    const b = bed({ onInput, focused, ...over });
    b.start();
    return { ...b, onInput };
  };

  test('is passed on while the frame has the focus', () => {
    const b = used(() => true);
    b.from({ type: 'input' });
    expect(b.onInput.mock.calls).toEqual([[]]);
    b.run(5000);
    b.from({ type: 'input' });
    expect(b.onInput).toHaveBeenCalledTimes(2);
  });

  test('is not passed on of a frame that does not have it, whatever it says', () => {
    const b = used(() => false);
    for (let i = 0; i < 20; i += 1) { b.from({ type: 'input' }); b.run(700); }
    expect(b.onInput).not.toHaveBeenCalled();
  });

  test('the focus that comes with that very touch, a moment after it, counts', () => {
    let focus = false;
    const b = used(() => focus);
    b.from({ type: 'input' });
    b.run(200);
    focus = true;
    b.run(1000);
    expect(b.onInput).toHaveBeenCalledTimes(1);
    b.run(5000);
    expect(b.onInput).toHaveBeenCalledTimes(1);
  });

  test('a drag gives the frame no focus: what the browser says of somebody who touched just now counts as well', () => {
    let busy: boolean | undefined = true;
    const b = used(() => false, { busy: () => busy });
    b.from({ type: 'input' });
    expect(b.onInput).toHaveBeenCalledTimes(1);
    busy = false;
    for (let i = 0; i < 5; i += 1) { b.from({ type: 'input' }); b.run(3000); }
    // and one that cannot say goes by the focus alone
    busy = undefined;
    for (let i = 0; i < 5; i += 1) { b.from({ type: 'input' }); b.run(3000); }
    expect(b.onInput).toHaveBeenCalledTimes(1);
  });

  test('the browser says so only when a drag is over, and a moment after the widget said it', () => {
    let busy = false;
    const b = used(() => false, { busy: () => busy });
    b.from({ type: 'input' });
    b.run(900);
    b.from({ type: 'input' });
    b.run(200);
    busy = true;
    b.run(1000);
    expect(b.onInput).toHaveBeenCalledTimes(1);
    b.run(5000);
    expect(b.onInput).toHaveBeenCalledTimes(1);
  });

  test('a hundred times in a second is once, also when the clock was set back', () => {
    const b = used(() => true);
    for (let i = 0; i < 100; i += 1) { b.from({ type: 'input' }); b.run(9); }
    expect(b.onInput).toHaveBeenCalledTimes(1);
    b.back(3_600_000);
    b.from({ type: 'input' });
    expect(b.onInput).toHaveBeenCalledTimes(2);
  });

  test('a widget that was stopped is not used', () => {
    let focus = false;
    const b = used(() => focus);
    b.from({ type: 'input' });
    b.host.stop();
    focus = true;
    b.run(5000);
    b.from({ type: 'input' });
    expect(b.onInput).not.toHaveBeenCalled();
  });

  test('a dashboard that does not want to know hears nothing', () => {
    const b = bed();
    b.start();
    expect(() => b.from({ type: 'input' })).not.toThrow();
  });
});

describe('a trial', () => {
  /** What a workbench hears of a widget that is tried out. */
  function trial(over: Partial<HostDeps> = {}) {
    const [faults, pieces, log]: [FrameFault[], (PointedPiece | null)[], ProofLine[]] = [[], [], []];
    const b = bed({
      proof: { fault: (one) => { faults.push(one); }, pointed: (one) => { pieces.push(one); }, log: (line) => { log.push(line); } },
      place: () => ({ cols: 2, rows: 1, panel: false, full: false, width: 300, height: 150 }), ...over,
    });
    return { ...b, faults, pieces, log };
  }
  const fault = { type: 'fault', kind: 'run', message: 'x is not defined', line: 7, column: 3, wrap: 2 };
  const piece = { tag: 'span', id: 'a', classes: ['temp'], parents: [{ tag: 'h3', classes: ['top'] }], rect: { x: 10, y: 20, width: 40, height: 12 }, at: [0, 1], rules: ['.temp', 'h3 .temp'] };
  const pointed = { type: 'pointed', ...piece };
  const soon = () => new Promise<void>((done) => { setTimeout(done, 0); });

  test('is told to the widget at the start, and to a usual tile not a letter of it', () => {
    expect(trial().start()['proof']).toBe(true);
    const b = bed();
    expect(Object.keys(b.start())).toEqual(['type', 'widget', 'settings', 'instance', 'language', 'devices', 'groups', 'theme']);
    b.host.point({ x: 1, y: 2 });
    b.from(fault);
    b.from(pointed);
    b.run(1000);
    expect(b.posted().filter(({ type }) => type !== 'load')).toEqual([]);
  });

  test('of an error it says the line in the widget itself; without a line that can be, it says none', () => {
    const t = trial();
    t.start();
    t.from(fault);
    t.from({ ...fault, kind: 'syntax', message: 'a', line: 3, column: undefined });
    for (const [message, line] of [['b', 2], ['c', undefined], ['d', '7'], ['e', 7.5], ['f', Number.NaN]]) t.from({ ...fault, message, line });
    t.from({ ...fault, message: 'g', wrap: -4 });
    t.from({ ...fault, message: 'h', wrap: 'two' });
    expect(t.faults).toEqual([
      { kind: 'run', message: 'x is not defined', line: 5, column: 3 }, { kind: 'syntax', message: 'a', line: 1, column: null },
      ...['b', 'c', 'd', 'e', 'f'].map((message) => ({ kind: 'run', message, line: null, column: null })),
      { kind: 'run', message: 'g', line: 7, column: 3 }, { kind: 'run', message: 'h', line: 7, column: 3 },
    ]);
  });

  test('what is no error is not one, and a long one is cut short', () => {
    const t = trial();
    t.start();
    for (const wrong of [{ ...fault, kind: 'other' }, { ...fault, message: 5 }, { type: 'fault' }]) t.from(wrong);
    expect(t.faults).toEqual([]);
    t.from({ ...fault, message: 'x'.repeat(5000) });
    expect(t.faults[0]!.message.length).toBeLessThanOrEqual(300);
  });

  test('the same error is told once, however often it comes, and of all together no more than fifty', () => {
    const t = trial();
    t.start();
    for (let i = 0; i < 30; i += 1) t.from(fault);
    expect(t.faults).toHaveLength(1);
    for (let i = 0; i < 100; i += 1) { t.run(100); t.from({ ...fault, message: `error ${i}` }); }
    expect(t.faults).toHaveLength(50);
  });

  test('what is asked of a place goes to the widget, and the piece that stands there comes back', () => {
    const t = trial();
    // it has nothing to look at yet
    t.host.point({ x: 1, y: 2 });
    t.start();
    for (const ask of [{ x: 10, y: 20 }, { move: 'next' }, { move: 'previous' }] as const) t.host.point(ask);
    expect(t.posted().filter(({ type }) => type === 'point')).toEqual([{ type: 'point', x: 10, y: 20 }, { type: 'point', move: 'next' }, { type: 'point', move: 'previous' }]);
    t.from(pointed);
    t.from({ type: 'pointed' });
    expect(t.pieces).toEqual([piece, null]);
  });

  test('only while something is pointed at', () => {
    const t = trial();
    t.start();
    t.from(pointed);
    t.host.point({ x: 1, y: 2 });
    t.host.point({ off: true });
    expect(t.posted().at(-1)).toEqual({ type: 'point', off: true });
    t.from(pointed);
    expect(t.pieces).toEqual([]);
    t.host.point({ move: 'next' });
    t.from(pointed);
    t.host.stop();
    t.from(pointed);
    t.host.point({ move: 'next' });
    expect([t.pieces.length, t.posted().filter(({ type }) => type === 'point').length]).toEqual([1, 3]);
  });

  test('a piece stays within the frame, whatever the widget says of it', () => {
    const t = trial();
    t.start();
    t.host.point({ x: 1, y: 2 });
    const rects = [{ x: -10, y: -5, width: 50, height: 50 }, { x: 280, y: 140, width: 500, height: 500 }, { x: 900, y: 900, width: 5, height: 5 }, { x: 5, y: 5, width: -3, height: 4 }];
    for (const rect of rects) t.from({ ...pointed, rect });
    expect(t.pieces.map((one) => one!.rect)).toEqual([{ x: 0, y: 0, width: 40, height: 45 }, { x: 280, y: 140, width: 20, height: 10 }, { x: 300, y: 150, width: 0, height: 0 }, { x: 5, y: 5, width: 0, height: 4 }]);
  });

  test('its names are cut short and few, and a rule goes along whole or not at all', () => {
    const t = trial();
    t.start();
    t.host.point({ x: 1, y: 2 });
    const long = 'a'.repeat(5000);
    const rule = (length: number): string => `.${'r'.repeat(length - 1)}`;
    t.from({ ...pointed, tag: long, id: long, classes: [long, 1, 'b', 'c', 'd'], parents: [{ tag: long, classes: [long, 'x', 'y', 'z'] }, 'no', { tag: 4 }, { tag: 'main', classes: 'no' }, { tag: 'p', classes: [] }], rules: [rule(201), rule(200), 7, ...Array.from({ length: 30 }, (_, i) => `.c${i}`)] });
    const [told] = t.pieces;
    expect([told!.tag, told!.id, told!.classes[0], told!.parents[0]!.tag, told!.parents[0]!.classes[0]].map((name) => name!.length)).toEqual([100, 100, 100, 100, 100]);
    expect(told!.classes.slice(1)).toEqual(['b', 'c']);
    expect(told!.parents.map(({ tag, classes }) => [tag.slice(0, 4), classes.length])).toEqual([['aaaa', 3], ['main', 0]]);
    expect([told!.rules.length, told!.rules[0], told!.rules[1]]).toEqual([20, rule(200), '.c0']);
  });

  test('what is no piece is not told at all', () => {
    const t = trial();
    t.start();
    t.host.point({ x: 1, y: 2 });
    for (const wrong of [{ tag: 5 }, { tag: '' }, { rect: null }, { rect: { x: '1', y: 1, width: 1, height: 1 } }, { rect: { x: 1, y: 1, width: Number.POSITIVE_INFINITY, height: 1 } }]) t.from({ ...pointed, ...wrong });
    expect(t.pieces).toEqual([]);
    // a place in the page that cannot be is none, and the rest of the piece stands
    for (const at of [[0, -1], [0, 1.5], ['0'], 'no', Array.from({ length: 5000 }, () => 0)]) t.from({ ...pointed, at });
    expect(t.pieces.map((one) => one!.at)).toEqual([[], [], [], [], []]);
  });

  test('says how long the widget took before it was ready, once', () => {
    const t = trial();
    t.from({ type: 'hello' });
    t.run(240);
    t.from({ type: 'ready' });
    t.from({ type: 'ready' });
    expect(t.log).toEqual([{ kind: 'ready', at: 1240, ms: 240 }]);
  });

  test('says what the widget asked, in short, and the answer it got', async () => {
    const lamp = { id: 'lamp-1', name: 'Eettafel', zoneId: null, deviceClass: 'light', available: true, capabilityOrder: [], capabilities: {} } as unknown as Device;
    const t = trial({
      ...widgetOf(['devices', 'control', 'history', 'zones'], [{ id: 'lamp', type: 'device', title: 'Lamp' }], { lamp: 'lamp-1' }), device: (id) => (id === 'lamp-1' ? lamp : undefined),
      house: { snapshot: () => ({ devices: { 'lamp-1': { ...lamp, capabilities: { onoff: { id: 'onoff' } } } }, zones: {} }) as never, openBoard: () => {}, asset: async () => ({ ok: false, reason: 'none' }), history: async () => ({ ok: true, value: { unit: null, start: 0, end: 1, step: 1, points: [{}, {}, {}] as never } }) },
    });
    t.start();
    t.log.length = 0;
    lamp.capabilities = { temp: { id: 'temp' } } as never;
    const ask = async (method: unknown, ...args: unknown[]) => { t.from({ type: 'call', id: 1, method, args }); await soon(); return t.log.splice(0); };
    expect(await ask('setCapabilityValue', 'lamp-1', 'onoff', true)).toEqual([{ kind: 'call', at: 1000, method: 'setCapabilityValue', what: 'Eettafel, onoff, true', answer: 'refused' }]);
    expect(await ask('history', 'lamp-1', 'temp', 'lastHour')).toEqual([{ kind: 'call', at: 1000, method: 'history', what: 'Eettafel, temp, lastHour', answer: 'ok', points: 3 }]);
    expect(await ask('zones')).toMatchObject([{ method: 'zones', what: '', answer: 'ok' }]);
    expect(await ask('weather')).toMatchObject([{ method: 'weather', answer: 'not-allowed' }]);
    // what it is asked with can be anything
    const [odd] = await ask('x'.repeat(500), { a: ['y'.repeat(500)] }, null, undefined) as [Extract<ProofLine, { kind: 'call' }>];
    expect([odd.method.length, odd.what.length, odd.what.startsWith('{"a":["yy'), odd.answer]).toEqual([60, 60, true, 'refused']);
    expect(await ask(5, 1n)).toMatchObject([{ method: '', what: '1', answer: 'refused' }]);
  });

  test('says after every change how much the widget keeps', async () => {
    const store = keeper();
    const t = trial({ ...widgetOf(['storage'], [{ id: 'store', type: 'store', title: 'Opslag' }], { store: store.id }), store });
    t.start();
    t.log.length = 0;
    const ask = async (method: string, ...args: unknown[]) => { t.from({ type: 'call', id: 1, method, args }); await soon(); await soon(); return t.log.splice(0).filter(({ kind }) => kind === 'store'); };
    expect(await ask('store.set', 'milk', { n: 1 })).toEqual([{ kind: 'store', at: 1000, bytes: storeBytes({ version: 1, rev: 1, entries: { milk: { value: { n: 1 }, rev: 1, made: 0, at: 0 } } }), keys: 1 }]);
    expect(await ask('store.batch', [{ set: 'a', value: 1 }, { set: 'b', value: 2 }])).toMatchObject([{ keys: 3 }]);
    expect(await ask('store.remove', 'a')).toMatchObject([{ keys: 2 }]);
    // reading changes nothing, and neither does what was refused
    expect(await ask('store.get', 'milk')).toEqual([]);
    expect(await ask('store.keys')).toEqual([]);
    expect(await ask('store.set', 'big', 'x'.repeat(9000))).toEqual([]);
  });

  test('says it as well when only a part of what the widget wrote had room', async () => {
    const store = keeper();
    const large = 'x'.repeat(STORE_MAX.value - 2);
    expect(await store.change(Array.from({ length: 7 }, (_, at) => ({ set: `k${at}`, value: large })))).toEqual(Array(7).fill('ok'));
    const t = trial({ ...widgetOf(['storage'], [{ id: 'store', type: 'store', title: 'Opslag' }], { store: store.id }), store });
    t.start();
    t.log.length = 0;
    const write = async (...ops: object[]) => { t.from({ type: 'call', id: 1, method: 'store.batch', args: [ops] }); await soon(); await soon(); return t.log.splice(0); };
    // nothing of it was kept, so there is nothing to say of what is kept
    expect(await write({ set: 'k7', value: large })).toMatchObject([{ kind: 'call', answer: 'full' }]);
    expect(await write({ set: 'tea', value: 4 }, { set: 'k7', value: large })).toEqual([
      expect.objectContaining({ kind: 'call', answer: 'full' }),
      { kind: 'store', at: 1000, bytes: store.get().bytes, keys: 8 },
    ]);
    expect(store.get().entries.has('tea')).toBe(true);
    // and once is enough
    expect(await write({ set: 'k7', value: large })).toMatchObject([{ kind: 'call', answer: 'full' }]);
  });

  test('the log keeps the newest two hundred lines', () => {
    let log: ProofLine[] = [];
    for (let i = 0; i < 250; i += 1) log = withLine(log, { kind: 'ready', at: i, ms: 0 });
    expect([log.length, log[0]!.at, log.at(-1)!.at]).toEqual([200, 50, 249]);
  });
});
