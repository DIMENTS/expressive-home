import { expect, test } from 'vitest';
import { probeAppWidgets, type ProbeFrame } from '../../src/inspect/app-widget-probe';
import { decodeCrossframe, encodeCrossframe } from '../../src/widgets/crossframe';
import type { DoorFetch } from '../../src/inspect/app-door-probe';

// Whether a widget page of another app on the hub can stand in a sandboxed frame of a page elsewhere, straight from the
// cloud of Athom: the widgets placed on the dashboards come from the door of the app, with the pairing of this browser.

const ID = '5f2a00000000000000000c81';
const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';

const layouts = (tiles: unknown[]) => ({ revision: 3, layouts: { [ID]: { dashboards: [{ id: 'b', sections: [{ id: 's', tiles }] }] } } });
const appTile = (id: string, widget: string, settings: Record<string, unknown> = {}) => ({ id, spec: { kind: 'widget', id, size: 'wide', widget, settings } });

function door(answer: unknown): { fetch: DoorFetch; asked: Record<string, unknown>[]; urls: string[] } {
  const asked: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const fetch: DoorFetch = async (url, init) => {
    urls.push(url);
    asked.push(JSON.parse(init.body as string) as Record<string, unknown>);
    if (answer instanceof Error) throw answer;
    return { status: 200, text: async () => JSON.stringify(answer) };
  };
  return { fetch, asked, urls };
}

/** A frame that says what a script would say, a while after it is made; and a clock that only moves when asked. */
function setup(script: (url: string, say: (event: string, data?: unknown, callbackId?: number) => void, heard: unknown[]) => void) {
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const frames: { url: string; removed: boolean; heard: unknown[] }[] = [];
  const frame = (url: string): ProbeFrame => {
    const made = { url, removed: false, heard: [] as unknown[] };
    frames.push(made);
    let listener: ((data: unknown) => void) | null = null;
    queueMicrotask(() => script(url, (event, data, callbackId = 1) => listener?.(encodeCrossframe({ type: 'tx', event, data, callbackId })), made.heard));
    return { onMessage: (fn) => { listener = fn; }, post: (text) => made.heard.push(decodeCrossframe(text)), remove: () => { made.removed = true; } };
  };
  const later = async (ms: number): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    t += ms;
    for (const timer of timers.splice(0).sort((a, b) => a.at - b.at)) if (timer.at <= t) timer.fn(); else timers.push(timer);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  const clock = {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => { const timer = { at: t + ms, fn }; timers.push(timer); return timer; },
    clearTimeout: (handle: unknown) => { const at = timers.indexOf(handle as never); if (at !== -1) timers.splice(at, 1); },
  };
  return { frame, frames, later, clock };
}

test('without a hub id or a pairing it says so, and asks nothing', async () => {
  const { fetch, asked } = door({});
  const { frame, clock } = setup(() => {});
  expect(await probeAppWidgets({ homeyId: null, token: TOKEN, fetch, frame, language: 'nl', ...clock })).toBe('widget van een app via de cloud: geen Homey-ID bekend');
  expect(await probeAppWidgets({ homeyId: ID, token: null, fetch, frame, language: 'nl', ...clock })).toBe('widget van een app via de cloud: niet gekoppeld; koppel het dashboard in deze browser eerst met Gelijk met je Homey');
  expect(asked).toEqual([]);
});

test('it reads the layouts through the door with the pairing, and says when there is no widget of an app', async () => {
  const { fetch, asked, urls } = door(layouts([{ id: 'c', spec: { kind: 'widget', id: 'c', size: 'single', widget: 'clock', settings: {} } }]));
  const { frame, clock } = setup(() => {});
  expect(await probeAppWidgets({ homeyId: ID, token: TOKEN, fetch, frame, language: 'nl', ...clock })).toBe('widget van een app via de cloud: geen widgets van apps op de dashboards');
  expect(asked).toEqual([{ call: 'layouts', token: TOKEN }]);
  expect(urls).toEqual([`https://${ID}.connect.athom.com/api/app/app.expressive.home/sync`]);
});

test('a refusal of the door or no answer is told, without the pairing or the id', async () => {
  const { frame, clock } = setup(() => {});
  const refused = await probeAppWidgets({ homeyId: ID, token: TOKEN, fetch: door({ error: 'not-paired' }).fetch, frame, language: 'nl', ...clock });
  expect(refused).toBe('widget van een app via de cloud: de deur zegt not-paired');
  const gone = await probeAppWidgets({ homeyId: ID, token: TOKEN, fetch: door(new TypeError('network')).fetch, frame, language: 'nl', ...clock });
  expect(gone).toBe('widget van een app via de cloud: de deur is niet bereikbaar');
  for (const text of [refused, gone]) { expect(text).not.toContain(ID); expect(text).not.toContain(TOKEN); }
});

test('each widget once, in a sandboxed frame straight from the cloud of this hub, with the settings of its tile', async () => {
  const { fetch } = door(layouts([appTile('t1', 'app:com.example.relay/switches', { channel: 2 }), appTile('t2', 'app:com.example.relay/switches')]));
  const { frame, frames, later, clock } = setup((_, say) => { say('getInitialData', null, 1); });
  const result = probeAppWidgets({ homeyId: ID, token: TOKEN, fetch, frame, language: 'nl', ...clock });
  await later(20_000);
  await result;
  expect(frames).toHaveLength(1);
  expect(frames[0]!.url).toBe(`https://${ID}.connect.athom.com/app/com.example.relay/widgets/switches/index.html?widgetInstanceId=t1`);
  // Homey's script got the settings of the tile, as on the dashboard
  const initial = frames[0]!.heard.find((m) => (m as { callbackId?: number } | null)?.callbackId === 1) as { args: [null, { settings: Record<string, unknown>; language: string }] };
  expect(initial.args[1].settings).toEqual({ channel: 2 });
  expect(initial.args[1].language).toBe('nl');
});

test('ready ends the measurement of a widget at once; one that never speaks, or only Homey\'s script, is told as such', async () => {
  const { fetch } = door(layouts([appTile('a', 'app:com.example.one/w'), appTile('b', 'app:com.example.two/w'), appTile('c', 'app:com.example.three/w')]));
  const { frame, frames, later, clock } = setup((url, say) => {
    if (url.includes('com.example.one')) { say('getInitialData'); setTimeoutish(() => say('ready', { height: 120 }, 3)); }
    if (url.includes('com.example.two')) say('getInitialData');
  });
  let readyLater: (() => void) | null = null;
  function setTimeoutish(fn: () => void): void { readyLater = fn; }
  const result = probeAppWidgets({ homeyId: ID, token: TOKEN, fetch, frame, language: 'nl', ...clock });
  await later(800);
  readyLater!();
  await later(0);
  await later(20_000);
  await later(20_000);
  const text = await result;
  expect(text.split('\n')).toEqual([
    'widget van een app via de cloud, com.example.one: ja, de widget is klaar in 800 ms',
    "widget van een app via de cloud, com.example.two: deels: Homey's script draait, maar de widget zelf zei niets binnen 20 s",
    'widget van een app via de cloud, com.example.three: nee: niets uit het vak binnen 20 s (de Homey weigert het vak, of de pagina laadt niet)',
  ]);
  expect(frames.map((f) => f.removed)).toEqual([true, true, true]);
});

test('a widget whose own code runs but that never says ready: partly, with what it asked; at most three widgets', async () => {
  const tiles = ['one', 'two', 'three', 'four'].map((name) => appTile(name, `app:com.example.${name}/w`));
  const { fetch } = door(layouts(tiles));
  const { frame, frames, later, clock } = setup((url, say) => { if (url.includes('com.example.one')) { say('getInitialData'); say('api', { method: 'GET', path: '/' }, 2); say('setHeight', 90, 3); } });
  const result = probeAppWidgets({ homeyId: ID, token: TOKEN, fetch, frame, language: 'nl', ...clock });
  for (let i = 0; i < 4; i += 1) await later(20_000);
  const lines = (await result).split('\n');
  expect(lines[0]).toBe('widget van een app via de cloud, com.example.one: deels: de widget draait (api, setHeight), maar zei niet klaar binnen 20 s');
  expect(frames).toHaveLength(3);
  expect(lines).toHaveLength(4);
  expect(lines[3]).toBe('widget van een app via de cloud: nog 1 andere niet gemeten');
});
