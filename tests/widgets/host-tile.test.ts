import { describe, expect, test, vi } from 'vitest';
import { createWidgetHost, HOST_LIMITS, type HostDeps } from '../../src/widgets/host';
import type { TileNews } from '../../src/widgets/tile-news';
import { parseWidgetFile } from '../../src/widgets/widget-file';
import { device } from '../helpers/build';

// What a host tells a widget that draws a tile, and that such a widget can do nothing at all.

type Message = Record<string, unknown>;
const tile = (over: Partial<TileNews> = {}): TileNews => ({
  kind: 'climate', name: 'Kitchen', icon: 'thermostat', state: 'on', text: 'Heating', value: null, level: null,
  device: { name: 'Kitchen', class: 'thermostat', capabilities: { target_temperature: { title: 'Target', type: 'number', value: 21, text: '21', unit: '°C' } } },
  size: { cols: 1, rows: 1, width: 180, height: 90, wide: false }, taken: [], ...over,
});

function bed(over: Partial<HostDeps> = {}) {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'ring', name: 'Ring', html: '', css: '', js: '', permissions: [], draws: { kinds: ['climate'] } }, { draws: true });
  if (!file.ok) throw new Error(file.reason);
  const posted: { at: number; message: Message }[] = [];
  const did = { setCapability: vi.fn(), guard: vi.fn(), ask: vi.fn(async () => true), startFlow: vi.fn(async () => true), openDevice: vi.fn(), onHeight: vi.fn(), onLeave: vi.fn(), onInput: vi.fn() };
  const states: string[] = [];
  let now = 1000;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  let count = 0;
  const lamp = device({ id: 'lamp', name: 'Lamp', deviceClass: 'light', caps: [] });
  const host = createWidgetHost({
    post: (message) => { posted.push({ at: now, message: structuredClone(message) }); },
    widget: file.widget, spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'own:ring', settings: {} }, language: 'en', instance: 't-1',
    device: () => lamp, theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }), canControl: () => true, ...did,
    now: () => now,
    setTimeout: (fn, ms) => { count += 1; timers.push({ id: count, at: now + ms, fn }); return count; },
    clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
    onState: (state) => states.push(state), paused: () => false, focused: () => true, busy: () => true, ...over,
  });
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
  const start = (): Message => { from({ type: 'hello' }); from({ type: 'ready' }); return posted.find(({ message }) => message['type'] === 'load')!.message; };
  return { host, from, run, start, did, states, lamp, posted: () => posted.map(({ message }) => message), news: () => posted.filter(({ message }) => message['type'] === 'news') };
}

describe('what it is told', () => {
  test('its tile at the start, and after that only when the tile is another', () => {
    let now: TileNews | null = tile();
    const b = bed({ tile: () => now, visible: () => true });
    expect(b.start()).toMatchObject({ tile: tile(), visible: true, settings: {}, devices: {}, groups: {} });
    now = tile();
    b.host.tile();
    b.run(1000);
    expect(b.news()).toEqual([]);
    now = tile({ text: 'Idle', state: 'off' });
    b.host.tile();
    expect(b.news().map(({ message }) => message)).toEqual([{ type: 'news', tile: now }]);
  });

  test('at most four times a second, and always how it is in the end', () => {
    let level = 0;
    const b = bed({ tile: () => tile({ level }), visible: () => true });
    b.start();
    b.run(1000);
    for (let next = 1; next <= 40; next += 1) { level = next; b.host.tile(); b.run(25); }
    b.run(1000);
    const told = b.news();
    expect(told.length).toBeGreaterThan(2);
    told.slice(1).forEach(({ at }, i) => expect(at - told[i]!.at).toBeGreaterThanOrEqual(1000 / HOST_LIMITS.newsPerSecond));
    expect(told.at(-1)!.message['tile']).toMatchObject({ level: 40 });
  });

  test('nothing while nobody sees it; what it missed comes with the news that it is seen again', () => {
    let [seen, now] = [true, tile()];
    const b = bed({ tile: () => now, visible: () => seen });
    b.start();
    seen = false;
    b.host.visible();
    now = tile({ text: 'Idle' });
    b.host.tile();
    b.run(1000);
    seen = true;
    b.host.visible();
    expect(b.news().map(({ message }) => message)).toEqual([{ type: 'news', visible: false }, { type: 'news', tile: now, visible: true }]);
  });

  test('of an alarm only that nobody sees it, in no word why', () => {
    let now: TileNews | null = tile();
    const b = bed({ tile: () => now, visible: () => true });
    b.start();
    now = null;
    b.host.tile();
    b.run(5000);
    b.host.theme();
    now = tile({ text: 'Idle' });
    b.host.tile();
    expect(b.news().map(({ message }) => message)).toEqual([{ type: 'news', visible: false }, { type: 'news', tile: now, visible: true }]);
    expect(JSON.stringify(b.posted())).not.toMatch(/danger|alarm|unavailable/);
  });

  test('one that begins in an alarm hears of no tile', () => {
    const load = bed({ tile: () => null, visible: () => true }).start();
    expect(load).not.toHaveProperty('tile');
    expect(load['visible']).toBe(false);
  });

  test('the colours of the tile during an alarm are not told; those of after it are', () => {
    let [now, colour] = [tile() as TileNews | null, 'green'];
    const b = bed({ tile: () => now, visible: () => true, theme: () => ({ tokens: { '--tile-bg': colour }, mode: 'light', density: 'comfortable' }) });
    b.start();
    [now, colour] = [null, 'red'];
    b.host.tile();
    b.host.theme();
    b.run(1000);
    expect(JSON.stringify(b.posted())).not.toContain('red');
    [now, colour] = [tile(), 'blue'];
    b.host.tile();
    expect(b.posted().slice(-2)).toEqual([{ type: 'theme', theme: { tokens: { '--tile-bg': 'blue' }, mode: 'light', density: 'comfortable' } }, { type: 'news', visible: true }]);
  });
});

describe('what it can do', () => {
  test('every question is refused, whatever it asks for', async () => {
    const b = bed({ tile: () => tile(), visible: () => true });
    b.start();
    const asked: [string, unknown[]][] = [
      ['setCapabilityValue', ['lamp', 'onoff', true]], ['startFlow', ['f-1']], ['openDevice', ['lamp']], ['openBoard', ['d-1']], ['zones', []], ['history', ['lamp', 'onoff', 'day']],
      ['weather', []], ['energy', ['day']], ['asset', ['photo']], ['store.get', ['a']], ['store.set', ['a', 1]], ['anything', []],
    ];
    asked.forEach(([method, args], id) => b.from({ type: 'call', id, method, args }));
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    const answers = b.posted().filter(({ type }) => type === 'answer').map(({ result }) => (typeof result === 'string' ? result : (result as { reason: string }).reason));
    expect(answers).toEqual(asked.map(() => 'not-allowed'));
    for (const one of ['setCapability', 'guard', 'ask', 'startFlow', 'openDevice'] as const) expect(b.did[one]).not.toHaveBeenCalled();
  });

  test('it asks for no height, takes no focus back, wants no news and never counts as somebody who is there', () => {
    const weather = { get: vi.fn(() => ({ value: null, at: null, error: null })), listen: vi.fn(() => () => {}) };
    const b = bed({ tile: () => tile(), visible: () => true, house: { snapshot: () => null, history: vi.fn(), openBoard: vi.fn(), asset: vi.fn(), weather } as never });
    b.start();
    for (const message of [{ type: 'height', px: 900 }, { type: 'leave' }, { type: 'input' }, { type: 'want', what: 'weather' }, { type: 'want', what: 'store' }]) b.from(message);
    b.host.device(b.lamp);
    b.host.structure();
    b.run(2000);
    expect([b.did.onHeight, b.did.onLeave, b.did.onInput, weather.listen].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0, 0]);
    expect(b.news()).toEqual([]);
    expect(b.host.chosen.devices).toEqual([]);
  });

  test('it has to stay alive like any other, and is stopped when it goes to another page', () => {
    const quiet = bed({ tile: () => tile(), visible: () => true });
    quiet.start();
    quiet.run(60_000);
    expect(quiet.states).toEqual(['loading', 'ready', 'stuck']);
    const gone = bed({ tile: () => tile(), visible: () => true });
    gone.start();
    gone.from({ type: 'pong', n: 1 });
    gone.from({ type: 'error', message: 'no' });
    gone.host.left();
    expect(gone.states).toEqual(['loading', 'ready', 'left']);
  });
});
