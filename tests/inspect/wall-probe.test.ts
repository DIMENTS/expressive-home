import { expect, test } from 'vitest';
import { PROBE_WIDGET, probeWall, WALL_PAGES, type WallFrame, type WallPage } from '../../src/inspect/wall-probe';
import { FRAME_PAGE } from '../../src/ui/tiles/own-widget';
import { FULLY_FRAME_FILE } from '../../tools/fully-frame.mjs';

// What a wall tablet with Fully Kiosk gives the dashboard: which calls the main window has, and whether a frame as a widget
// of an app or an own widget gets the object too (then such a frame could run code in the dashboard). Only yes and no.

const FULL = ['getScreenBrightness', 'setScreenBrightness', 'turnScreenOff', 'turnScreenOn', 'getScreenOn', 'bind',
  'startMotionDetection', 'stopMotionDetection', 'isMotionDetectionRunning', 'triggerMotion'];

/** Frames that answer as given, after they load; a clock that only moves when asked. */
function setup(answers: Partial<Record<WallPage, unknown>>, top: unknown) {
  let t = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let ids = 0;
  const made: { page: WallPage; posted: unknown[]; removed: boolean }[] = [];
  const frame = (page: WallPage): WallFrame => {
    const one = { page, posted: [] as unknown[], removed: false };
    made.push(one);
    let heard: ((data: unknown) => void) | null = null;
    let loaded: (() => void) | null = null;
    queueMicrotask(() => {
      loaded?.();
      // an own widget only answers once it was given its code
      if (page === 'plain' || one.posted.length > 0) if (page in answers) heard?.(answers[page]);
    });
    return { onMessage: (fn) => { heard = fn; }, onLoad: (fn) => { loaded = fn; }, post: (message) => one.posted.push(message), remove: () => { one.removed = true; } };
  };
  const run = probeWall({
    top, frame,
    setTimeout: (fn, ms) => { ids += 1; timers.push({ at: t + ms, fn, id: ids }); return ids; },
    clearTimeout: (id) => { const at = timers.findIndex((timer) => timer.id === id); if (at >= 0) timers.splice(at, 1); },
  });
  const later = async (ms: number): Promise<void> => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    t += ms;
    for (const timer of timers.filter((one) => one.at <= t)) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };
  return { run, made, later };
}

const fullyWith = (names: string[], extra: Record<string, unknown> = {}) => ({ ...Object.fromEntries(names.map((name) => [name, () => {}])), ...extra });

test('a tablet whose frames get nothing: the calls of the main window, and no twice', async () => {
  const { run, made, later } = setup({
    plain: { eh: 'fully-probe', fully: 'undefined', kiosk: 'undefined' },
    widget: { eh: 'widget', type: 'call', id: 1, method: 'startFlow', args: ['undefined undefined'] },
  }, { fully: fullyWith(FULL) });
  await later(0);
  const text = await run;
  expect(text).toBe([
    'wandtablet: fully in het hoofdvenster: ja',
    `wandtablet: handelingen van fully: ${FULL.map((name) => `${name} ja`).join(', ')}`,
    'wandtablet: fully in een frame zoals een widget van een app: nee',
    'wandtablet: fully in het frame van een eigen widget: nee',
  ].join('\n'));
  expect(made.map((one) => [one.page, one.removed])).toEqual([['plain', true], ['widget', true]]);
});

test('the own widget is given only the code that asks, and a frame that has the object says yes', async () => {
  const { run, made, later } = setup({
    plain: { eh: 'fully-probe', fully: 'object', kiosk: 'undefined' },
    widget: { eh: 'widget', type: 'call', id: 1, method: 'startFlow', args: ['undefined object'] },
  }, { fully: fullyWith(['getScreenBrightness', 'setScreenBrightness']) });
  await later(0);
  const text = await run;
  expect(text).toContain('wandtablet: fully in een frame zoals een widget van een app: ja');
  expect(text).toContain('wandtablet: fully in het frame van een eigen widget: ja');
  expect(text).toContain('turnScreenOff nee');
  const widget = made.find((one) => one.page === 'widget')!;
  expect(widget.posted).toEqual([{ eh: 'widget', type: 'load', widget: PROBE_WIDGET, settings: {}, devices: {}, instance: 'probe', language: 'nl' }]);
  expect(PROBE_WIDGET.js).toBe("Homey.flows.start(typeof fully + ' ' + typeof FullyKiosk);");
});

test('without the kiosk app: no in the main window, and nothing of its calls', async () => {
  const { run, later } = setup({
    plain: { eh: 'fully-probe', fully: 'undefined', kiosk: 'undefined' },
    widget: { eh: 'widget', type: 'call', id: 1, method: 'startFlow', args: ['undefined undefined'] },
  }, {});
  await later(0);
  const text = await run;
  expect(text.split('\n')[0]).toBe('wandtablet: fully in het hoofdvenster: nee');
  expect(text).not.toContain('handelingen');
});

test('a frame that does not answer in time, or answers something else, says no answer; nothing of what it said leaves', async () => {
  const { run, made, later } = setup({
    plain: { eh: 'fully-probe', fully: '<b>naam van de tablet</b>', kiosk: 'undefined' },
  }, { fully: fullyWith(FULL, { name: 'Tablet in de hal', getScreenOn: 'yes' }) });
  await later(10_000);
  const text = await run;
  expect(text).toContain('wandtablet: fully in een frame zoals een widget van een app: geen antwoord');
  expect(text).toContain('wandtablet: fully in het frame van een eigen widget: geen antwoord');
  expect(text).toContain('getScreenOn nee');
  expect(text).not.toMatch(/naam|hal|<b>|yes/);
  expect(made.every((one) => one.removed)).toBe(true);
});

test('a main window whose object cannot be read says no', async () => {
  const top = Object.defineProperty({}, 'fully', { get() { throw new Error('blocked'); } });
  const { run, later } = setup({}, top);
  await later(10_000);
  expect((await run).split('\n')[0]).toBe('wandtablet: fully in het hoofdvenster: nee');
});

test('the frames are the pages the build makes: the probe page, and the very page of an own widget', () => {
  expect(WALL_PAGES).toEqual({ plain: FULLY_FRAME_FILE, widget: FRAME_PAGE });
});
