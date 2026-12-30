// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { UiContext, WidgetContext } from '../../../src/ui/app/context';
import '../../../src/ui/tiles/index';
import type { WidgetInsets } from '../../../src/ui/model/full-view';
import { FREEZE_AFTER_MS, MhOwnWidget, STARTING_KEY } from '../../../src/ui/tiles/own-widget';
import { createTile } from '../../../src/ui/tiles/registry';
import { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { HOST_LIMITS } from '../../../src/widgets/host';
import type { ReadSource, ReadState } from '../../../src/widgets/live-reads';
import type { Weather } from '../../../src/widgets/weather';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { inside, mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// An own widget that fills the whole screen: nothing of a tile around it, the room it leaves, and what becomes of it under the rest screen.

type Message = Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
});
afterEach(() => {
  document.body.replaceChildren();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const read = (over: Message = {}): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'night', name: 'Nachtpaneel', html: '<p>Hi</p>', css: '', js: '', permissions: ['storage'],
    sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true }, settings: [{ id: 'title', type: 'text', title: 'Title' }], ...over,
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const NIGHT = read();
const spec = (over: Partial<WidgetTileSpec> = {}): WidgetTileSpec => ({ kind: 'widget', id: 't-1', size: 'single', widget: 'own:night', settings: { title: 'Avond' }, ...over });
const INSETS: WidgetInsets = { top: 0, right: 0, bottom: 0, left: 0, corner: { at: 'br', size: 82 } };

/** The app around it: a rest screen that comes when the test says so, and what it hears of somebody who is busy. */
function app(over: Partial<WidgetContext> = {}) {
  let resting = false;
  const heard = new Set<() => void>();
  const used = vi.fn<() => void>();
  const widgets: WidgetContext = {
    boards: () => [], openBoard: () => {}, own: () => [NIGHT], used,
    resting: () => resting, onResting: (listener) => { heard.add(listener); return () => { heard.delete(listener); }; }, ...over,
  };
  const ctx: UiContext = { ...fakeContext([]).ctx, widgets };
  return { ctx, used, heard, rest: (on: boolean): void => { resting = on; for (const tell of [...heard]) tell(); } };
}

/** The frame it has now, with what that was sent and what it says. */
function frameOf(element: HTMLElement) {
  const frame = inside<HTMLIFrameElement>(element, 'iframe');
  const sent: Message[] = [];
  const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const say = (message: Message): void => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); };
  const of = (type: string): Message[] => sent.filter((message) => message['type'] === type);
  return {
    frame, sent, say, of,
    start: async (ready = true): Promise<Message> => {
      say({ type: 'hello' });
      frame.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(0);
      if (ready) say({ type: 'ready' });
      return of('load')[0]!;
    },
  };
}
async function setup(props: Partial<MhOwnWidget> = {}, at = app()) {
  const element = await mount<MhOwnWidget>('mh-own-widget', { spec: spec(), ctx: at.ctx, widget: NIGHT, panel: true, fill: true, full: true, insets: INSETS, ...props });
  await element.updateComplete;
  const give = async (next: Partial<MhOwnWidget>): Promise<void> => { Object.assign(element, next); await element.updateComplete; await element.updateComplete; };
  return { ...at, element, ...frameOf(element), give, shown: () => element.shadowRoot!.querySelector('iframe'), text: () => element.shadowRoot!.textContent!.trim(), pass: async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await element.updateComplete; } };
}
const sheetOf = (element: { styles: unknown }): string => [element.styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const rulesWith = (css: string, part: string): [string, string][] => [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector!.replace(/\s+/g, ' ').trim(), body!.replace(/\s+/g, ' ').trim()] as [string, string]).filter(([selector]) => selector.includes(part));

test('over the whole screen there is nothing of a tile around it, and without that nothing is different', async () => {
  const at = app();
  const element = createTile(spec(), at.ctx, 'comfortable') as MhWidgetTile;
  element.panel = true;
  document.body.append(element);
  await element.updateComplete;
  const own = inside<MhOwnWidget>(element, 'mh-own-widget');
  await own.updateComplete;
  const drawn = () => [element.hasAttribute('full'), own.hasAttribute('full'), own.full, own.insets];
  expect(drawn()).toEqual([false, false, false, null]);
  const plain = element.shadowRoot!.innerHTML;
  Object.assign(element, { full: true, insets: INSETS });
  await element.updateComplete;
  await own.updateComplete;
  expect(drawn()).toEqual([true, true, true, INSETS]);
  Object.assign(element, { full: false, insets: null });
  await element.updateComplete;
  await own.updateComplete;
  expect([drawn(), element.shadowRoot!.innerHTML === plain]).toEqual([[false, false, false, null], true]);

  const rules = rulesWith(sheetOf(MhWidgetTile), '[full]');
  // only the frame of an own widget; the ground is one for over a photo, and none everywhere else
  expect(rules.map(([selector]) => selector).every((selector) => /^:host\(\[full\]\) \.tile\.own/.test(selector))).toBe(true);
  const said = rules.map(([, body]) => body).join(' ');
  for (const part of ['background: var(--photo-full-bg, none)', 'border-radius: 0', 'box-shadow: 0 0 0 var(--full-alarm-ring-width) var(--photo-full-bg, transparent)', 'padding: 0', 'transform: none']) expect(said).toContain(part);
  expect(rulesWith(sheetOf(MhWidgetTile), '.tile.own').length).toBeGreaterThan(rules.length);
});

test('it hears that it is the whole screen and what room to leave, and of another one', async () => {
  const s = await setup();
  const load = await s.start();
  expect([load['place'], load['insets']]).toEqual([expect.objectContaining({ panel: true, full: true }), INSETS]);
  await s.pass(1000);
  const alarm = { ...INSETS, top: 72 };
  await s.give({ insets: alarm });
  await s.give({ insets: { ...alarm } });
  await s.pass(1000);
  expect(s.of('news').map((message) => message['insets'])).toEqual([alarm]);
  // a usual panel again, in the same frame
  await s.give({ insets: null, full: false });
  await s.pass(1000);
  const last = s.of('news').at(-1)!;
  expect([last['insets'], last['place'], s.shown() === s.frame]).toEqual([null, expect.objectContaining({ panel: true, full: false }), true]);
});

test('a usual tile hears nothing of any room to leave', async () => {
  const s = await setup({ full: false, insets: null });
  const load = await s.start();
  expect([load['place'], 'insets' in load]).toEqual([expect.objectContaining({ full: false }), false]);
});

test('somebody who is busy in it counts for the rest screen, but not while something else has the focus', async () => {
  const s = await setup();
  await s.start();
  s.say({ type: 'input' });
  await s.pass(HOST_LIMITS.focusMs + 1);
  expect(s.used).not.toHaveBeenCalled();
  vi.spyOn(s.element.shadowRoot!, 'activeElement', 'get').mockReturnValue(s.frame);
  s.say({ type: 'input' });
  expect(s.used).toHaveBeenCalledTimes(1);

  // an app that does not listen for it, and a usual tile, which counts too
  document.body.replaceChildren();
  const quiet = await setup({ full: false, insets: null }, app({ used: undefined as never }));
  await quiet.start();
  vi.spyOn(quiet.element.shadowRoot!, 'activeElement', 'get').mockReturnValue(quiet.frame);
  expect(() => quiet.say({ type: 'input' })).not.toThrow();
});

test('a drag in it gives the frame no focus: then it counts by what the browser says of somebody who touched just now', async () => {
  const s = await setup();
  await s.start();
  vi.stubGlobal('navigator', { userActivation: { isActive: false } });
  s.say({ type: 'input' });
  expect(s.used).not.toHaveBeenCalled();
  vi.stubGlobal('navigator', { userActivation: { isActive: true } });
  s.say({ type: 'input' });
  expect(s.used).toHaveBeenCalledTimes(1);
  // one that does not know it leaves it to the focus
  await s.pass(HOST_LIMITS.inputMs);
  vi.stubGlobal('navigator', {});
  s.say({ type: 'input' });
  await s.pass(HOST_LIMITS.focusMs + 1);
  expect(s.used).toHaveBeenCalledTimes(1);
});

test('under the rest screen it hears at once that nobody sees it, after half a minute it is gone, and it starts anew when somebody is there', async () => {
  expect(FREEZE_AFTER_MS).toBe(30_000);
  const s = await setup();
  await s.start();
  await s.pass(1000);
  s.rest(true);
  expect(s.of('news').at(-1)).toMatchObject({ visible: false });
  await s.pass(FREEZE_AFTER_MS - 1);
  expect(s.shown()).toBe(s.frame);
  await s.pass(1);
  expect([s.shown(), s.text(), s.element.state, window.sessionStorage.getItem(STARTING_KEY)]).toEqual([null, '', 'frozen', null]);
  // nothing goes on in the meantime
  expect(vi.getTimerCount()).toBe(0);
  await s.pass(8 * 60 * 60_000);
  s.rest(false);
  await s.pass(0);
  const again = frameOf(s.element);
  expect(again.frame).not.toBe(s.frame);
  expect(s.element.state).toBe('loading');
  const load = await again.start();
  expect(load).toMatchObject({ settings: { title: 'Avond' }, insets: INSETS, visible: true });
  await s.pass(0);
  expect([s.element.state, s.text(), s.shown() === again.frame, s.heard.size]).toEqual(['ready', '', true, 1]);
  // and once more the next night
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS);
  expect(s.shown()).toBeNull();
});

test('a rest screen that is gone within half a minute leaves it as it is, and the next one counts from its own start', async () => {
  const s = await setup();
  await s.start();
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS - 1000);
  s.rest(false);
  await s.pass(1000);
  expect([s.shown() === s.frame, s.of('news').at(-1)!['visible']]).toEqual([true, true]);
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS - 1000);
  expect(s.shown()).toBe(s.frame);
  await s.pass(1000);
  expect(s.shown()).toBeNull();
});

test('a usual tile keeps its frame under the rest screen, also one that was the whole screen when that came', async () => {
  const s = await setup({ full: false, insets: null });
  await s.start();
  s.rest(true);
  await s.pass(3 * FREEZE_AFTER_MS);
  expect(s.shown()).toBe(s.frame);
  // chosen meanwhile, on another screen of the house
  await s.give({ full: true });
  await s.pass(FREEZE_AFTER_MS - 1);
  expect(s.shown()).toBe(s.frame);
  await s.give({ full: false });
  await s.pass(FREEZE_AFTER_MS);
  expect(s.shown()).toBe(s.frame);
  await s.give({ full: true });
  await s.pass(FREEZE_AFTER_MS);
  expect(s.shown()).toBeNull();
  await s.give({ full: false });
  expect([s.shown() === null, s.element.state]).toEqual([false, 'loading']);
});

test('what changed while it was gone waits until somebody is there', async () => {
  const s = await setup();
  await s.start();
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS);
  await s.give({ spec: spec({ settings: { title: 'Nacht' } }) });
  await s.give({ widget: read({ name: 'Nachtpaneel 2' }) });
  await s.pass(FREEZE_AFTER_MS);
  expect([s.shown(), s.element.state, vi.getTimerCount()]).toEqual([null, 'frozen', 0]);
  s.rest(false);
  await s.pass(0);
  const again = frameOf(s.element);
  expect([again.frame.title, (await again.start())['settings']]).toEqual(['Nachtpaneel 2', { title: 'Nacht' }]);
});

test('one that is taken off the page while it was gone listens to nothing any more, and one that starts under the rest screen goes too', async () => {
  const s = await setup();
  await s.start();
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS);
  s.element.remove();
  expect([s.heard.size, vi.getTimerCount()]).toEqual([0, 0]);
  document.body.append(s.element);
  await s.pass(0);
  expect(s.shown()).not.toBeNull();
  await frameOf(s.element).start();
  await s.pass(FREEZE_AFTER_MS);
  expect([s.shown(), s.heard.size]).toEqual([null, 1]);
});

test('one that asked something as it went gets no answer any more', async () => {
  const listeners = new Set<(state: ReadState<Weather>) => void>();
  const weather: ReadSource<Weather> = {
    get: () => ({ value: null, at: null, error: null }), refresh: () => {}, clear: () => {},
    listen: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  const asks = read({ permissions: ['weather'] });
  const s = await setup({ widget: asks }, app({ weather }));
  await s.start();
  s.rest(true);
  await s.pass(FREEZE_AFTER_MS - 100);
  s.say({ type: 'call', id: 1, method: 'weather', args: [] });
  await s.pass(0);
  expect([listeners.size, s.of('answer')]).toEqual([1, []]);
  await s.pass(100);
  expect([listeners.size, vi.getTimerCount(), s.shown()]).toEqual([0, 0, null]);
  const before = s.sent.length;
  s.say({ type: 'call', id: 2, method: 'weather', args: [] });
  await s.pass(60_000);
  expect([s.sent.length, vi.getTimerCount(), listeners.size]).toEqual([before, 0, 0]);
});

test('one that takes a while to start says so after a second and a half, and that it does not answer after ten seconds', async () => {
  const s = await setup();
  await s.start(false);
  const line = () => s.element.shadowRoot!.querySelector('.starting');
  await s.pass(1499);
  expect(line()).toBeNull();
  await s.pass(1);
  expect([line()!.textContent!.trim(), line()!.getAttribute('role'), s.shown() === s.frame]).toEqual(['Nachtpaneel start…', 'status', true]);
  s.say({ type: 'ready' });
  await s.pass(0);
  expect([line(), s.element.state]).toEqual([null, 'ready']);

  document.body.replaceChildren();
  const slow = await setup();
  await slow.start(false);
  await slow.pass(HOST_LIMITS.readyMs);
  expect([slow.element.state, slow.element.shadowRoot!.querySelector('.starting'), slow.shown()]).toEqual(['stuck', null, null]);
  expect(slow.text()).toContain('Nachtpaneel reageert niet');
  inside(slow.element, 'mh-button').click();
  await slow.pass(0);
  expect([slow.shown() !== null, slow.element.shadowRoot!.querySelector('.starting')]).toEqual([true, null]);
  await slow.pass(1500);
  expect(slow.element.shadowRoot!.querySelector('.starting')).not.toBeNull();

  // a usual tile says nothing of it, as it always did
  document.body.replaceChildren();
  const tile = await setup({ full: false, insets: null });
  await tile.start(false);
  await tile.pass(5000);
  expect([tile.text(), tile.element.shadowRoot!.querySelector('.starting')]).toEqual(['', null]);
});
