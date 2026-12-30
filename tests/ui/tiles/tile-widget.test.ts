// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { STARTING_KEY } from '../../../src/ui/tiles/own-widget';
import type { UiContext } from '../../../src/ui/app/context';
import type { WidgetContext } from '../../../src/ui/app/context';
import type { MhTileWidget } from '../../../src/ui/tiles/tile-widget';
import '../../../src/ui/tiles/own-widget';
import '../../../src/ui/tiles/tile-widget';
import { POOL_LIMITS } from '../../../src/widgets/frame-pool';
import { HOST_LIMITS } from '../../../src/widgets/host';
import type { TileNews } from '../../../src/widgets/tile-news';
import type { WidgetFile } from '../../../src/widgets/widget-file';
import { parseWidgetFile } from '../../../src/widgets/widget-file';
import { mount } from '../../helpers/mount';
import { drawsWidget, frameIn, newsOf, poolOf, watching } from '../../helpers/tile-widgets';
import { fakeContext } from '../../helpers/ui-context';

// The frame of a widget that draws a tile: when it is there, what it can do, and what it says of itself.

let watched: ReturnType<typeof watching>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  watched = watching();
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const contextOf = (widgets: Partial<WidgetContext> = {}) => {
  const fake = fakeContext([]);
  const pool = poolOf();
  return { ...fake, pool, ctx: { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, pool, ...widgets } } };
};
type At = ReturnType<typeof contextOf>;

async function placed(at: At, { widget = drawsWidget(), news = newsOf(), tileId = 't-1' }: { widget?: WidgetFile; news?: TileNews | null; tileId?: string } = {}) {
  const element = await mount<MhTileWidget>('mh-tile-widget', { ctx: at.ctx, widget, news, tileId });
  const ready: boolean[] = [];
  element.addEventListener('tile-widget-ready', (event) => ready.push((event as CustomEvent<{ ready: boolean }>).detail.ready));
  const frame = (): HTMLIFrameElement | null => element.shadowRoot!.querySelector('iframe');
  return { element, ready, frame, see: (seen: boolean) => watched.see(element, seen), set: async (props: Partial<MhTileWidget>) => { Object.assign(element, props); await element.updateComplete; } };
}
const other = (frame: HTMLIFrameElement | null, before: HTMLIFrameElement): boolean => frame !== null && frame !== before;
const twoPictures = () => vi.advanceTimersByTimeAsync(40);

describe('its frame', () => {
  test('is in a sandbox, out of reach of a finger, a key and a screen reader', async () => {
    const s = await placed(contextOf());
    s.see(true);
    const frame = s.frame()!;
    expect(['sandbox', 'aria-hidden', 'tabindex', 'title'].map((name) => frame.getAttribute(name))).toEqual(['allow-scripts', 'true', '-1', null]);
    expect(frame.inert || frame.classList.contains('inert-by-hand')).toBe(true);
    const css = [(customElements.get('mh-tile-widget') as unknown as { styles: unknown }).styles].flat(9).map((sheet) => String((sheet as { cssText?: string }).cssText ?? '')).join('');
    expect(css.split('}').find((rule) => rule.trim().startsWith('iframe {'))).toContain('pointer-events: none');
    expect(s.element.shadowRoot!.textContent!.trim()).toBe('');
  });

  test('they are told together what is in view, in the order in which they stand', async () => {
    const told: { callback: (entries: unknown[]) => void; targets: Element[] }[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      private readonly own: (typeof told)[number];
      constructor(callback: (entries: unknown[]) => void) { this.own = { callback, targets: [] }; told.push(this.own); }
      observe(target: Element): void { this.own.targets.push(target); }
      unobserve(target: Element): void { this.own.targets = this.own.targets.filter((one) => one !== target); }
      disconnect(): void { this.own.targets = []; }
    });
    const at = contextOf();
    const all = [];
    for (const tileId of ['t-1', 't-2', 't-3']) all.push(await placed(at, { tileId }));
    const watchers = told.filter(({ targets }) => targets.length > 0);
    expect(watchers.map(({ targets }) => targets)).toEqual([all.map(({ element }) => element)]);
    const { callback, targets } = watchers[0]!;
    callback(targets.map((target) => ({ target, isIntersecting: true })));
    // two at a time
    expect(all.map(({ frame }) => frame() !== null)).toEqual([true, true, false]);
    // another widget that goes does not take the watcher away
    all[0]!.element.remove();
    callback([{ target: all[0]!.element, isIntersecting: true }, { target: all[1]!.element, isIntersecting: false }]);
    expect(told.flatMap(({ targets: left }) => left)).toEqual([all[1]!.element, all[2]!.element]);
    for (const { element } of all) element.remove();
    expect(told.flatMap(({ targets: left }) => left)).toEqual([]);
  });

  test('begins only in view, and goes when nobody looks at it for a while', async () => {
    const s = await placed(contextOf());
    expect(s.frame()).toBeNull();
    s.see(true);
    await frameIn(s.frame()!).start();
    await twoPictures();
    s.see(false);
    // it lives as long as it is not known to be gone
    await vi.advanceTimersByTimeAsync(POOL_LIMITS.awayMs - 1000);
    expect(s.frame()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect([s.frame(), s.ready]).toEqual([null, [true, false]]);
    s.see(true);
    expect(s.frame()).not.toBeNull();
  });

  test('is one of as many as the page has room for: another waits its turn, and gets the place of one that goes', async () => {
    const at = contextOf({ pool: poolOf(1) });
    const [one, other] = [await placed(at), await placed(at, { tileId: 't-2' })];
    one.see(true);
    other.see(true);
    expect([one.frame() !== null, other.frame()]).toEqual([true, null]);
    one.element.remove();
    expect(other.frame()).not.toBeNull();
  });

  test('is not there without anybody who hands out places', async () => {
    const at = contextOf();
    delete (at.ctx.widgets as WidgetContext).pool;
    const s = await placed(at);
    s.see(true);
    expect(s.frame()).toBeNull();
  });

  test('does not begin in an alarm', async () => {
    const s = await placed(contextOf(), { news: null });
    s.see(true);
    expect(s.frame()).toBeNull();
    await s.set({ news: newsOf() });
    expect(s.frame()).not.toBeNull();
  });
});

describe('what it says of itself', () => {
  test('that it draws only once two pictures of it are made', async () => {
    const s = await placed(contextOf());
    s.see(true);
    await frameIn(s.frame()!).start();
    expect(s.ready).toEqual([]);
    await vi.advanceTimersByTimeAsync(20);
    expect(s.ready).toEqual([]);
    await vi.advanceTimersByTimeAsync(20);
    expect(s.ready).toEqual([true]);
  });

  test('at once that it does not, when it is stuck, and it gets one more chance and no third', async () => {
    const at = contextOf();
    const s = await placed(at);
    s.see(true);
    await frameIn(s.frame()!).start();
    await twoPictures();
    const first = s.frame();
    await vi.advanceTimersByTimeAsync(HOST_LIMITS.silentMs + 2 * HOST_LIMITS.pingMs);
    expect(s.ready).toEqual([true, false]);
    expect([s.frame() === null, s.frame() === first, at.pool.off('ring')]).toEqual([false, false, false]);
    await vi.advanceTimersByTimeAsync(HOST_LIMITS.readyMs + 1000);
    expect([s.frame(), at.pool.off('ring'), at.pool.changes()]).toEqual([null, true, 1]);
  });

  test('a widget that goes to another page is taken away with all its tiles once it did so twice', async () => {
    const at = contextOf();
    const [s, calm] = [await placed(at), await placed(at, { tileId: 't-2' })];
    for (const one of [s, calm]) one.see(true);
    await frameIn(calm.frame()!).start();
    for (let times = 0; times < 2; times += 1) {
      await frameIn(s.frame()!).start();
      s.frame()!.dispatchEvent(new Event('load'));
    }
    expect([s.frame(), calm.frame(), at.pool.off('ring')]).toEqual([null, null, true]);
  });

  test('one that is taken away before those pictures says nothing any more', async () => {
    const s = await placed(contextOf());
    s.see(true);
    await frameIn(s.frame()!).start();
    s.element.remove();
    await twoPictures();
    expect(s.ready).toEqual([]);
  });
});

describe('what it hears', () => {
  test('its tile, another one and another theme; of an alarm only that nobody sees it', async () => {
    // as the browser works it out: what the page says comes down to it
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => document.documentElement.style.getPropertyValue(name) }));
    document.documentElement.style.setProperty('--c-primary', 'green');
    const s = await placed(contextOf());
    s.see(true);
    const frame = frameIn(s.frame()!);
    expect(await frame.start()).toMatchObject({ tile: newsOf(), visible: true, instance: 't-1', settings: {}, devices: {} });
    await s.set({ news: newsOf({ text: 'Idle' }) });
    document.documentElement.style.setProperty('--c-primary', 'blue');
    await vi.advanceTimersByTimeAsync(1000);
    expect(frame.of('news')).toEqual([expect.objectContaining({ tile: newsOf({ text: 'Idle' }) })]);
    expect(frame.of('theme')).toEqual([expect.objectContaining({ theme: expect.objectContaining({ tokens: expect.objectContaining({ '--c-primary': 'blue' }) }) })]);
    await s.set({ news: null });
    await vi.advanceTimersByTimeAsync(1000);
    expect(frame.of('news').at(-1)).toMatchObject({ visible: false });
    expect(s.frame()).toBe(frame.frame);
  });

  test('a new version of the widget starts anew, the same one read again does not', async () => {
    const s = await placed(contextOf());
    s.see(true);
    const frame = s.frame()!;
    await frameIn(frame).start();
    await twoPictures();
    await s.set({ widget: drawsWidget() });
    expect(s.frame()).toBe(frame);
    await s.set({ widget: drawsWidget(['climate'], { js: 'let a = 1;' }) });
    s.see(true);
    expect(s.frame() === null || s.frame() === frame).toBe(false);
    expect(s.ready).toEqual([true, false]);
  });

  test('nothing it asks for is done', async () => {
    const at = contextOf();
    const s = await placed(at);
    s.see(true);
    const frame = frameIn(s.frame()!);
    await frame.start();
    frame.say({ type: 'call', id: 1, method: 'setCapabilityValue', args: ['lock', 'locked', false] });
    frame.say({ type: 'call', id: 2, method: 'openDevice', args: ['lock'] });
    frame.say({ type: 'height', px: 900 });
    frame.say({ type: 'leave' });
    await vi.advanceTimersByTimeAsync(0);
    expect(frame.of('answer').map((message) => message['result'])).toEqual(['not-allowed', 'not-allowed']);
    for (const action of Object.values(at.actions)) expect(action).not.toHaveBeenCalled();
    expect(s.element.getAttribute('style')).toBeNull();
  });
});

describe('one that hung the page', () => {
  const marks = () => JSON.parse(window.sessionStorage.getItem(STARTING_KEY) ?? '[]') as string[];

  test('leaves a mark for the widget, whichever of its tiles starts, until the last of them ran for a while', async () => {
    const at = contextOf();
    const [one, other] = [await placed(at), await placed(at, { tileId: 't-2' })];
    one.see(true);
    other.see(true);
    expect(marks()).toHaveLength(1);
    const first = frameIn(one.frame()!);
    await first.start();
    await first.lives(3);
    expect(marks()).toHaveLength(1);
    const second = frameIn(other.frame()!);
    await second.start();
    // one that is ready can still hang the page a moment later
    expect(marks()).toHaveLength(1);
    await second.lives(2);
    expect(marks()).toHaveLength(1);
    // what it says without being asked is no sign that it runs
    second.say({ type: 'pong', n: 9 });
    second.say({ type: 'pong', n: 9 });
    expect(marks()).toHaveLength(1);
    await second.lives(1);
    expect(marks()).toEqual([]);
  });

  test('leaves it again when somebody sees it again, and has none while nobody does', async () => {
    const s = await placed(contextOf());
    s.see(true);
    const frame = frameIn(s.frame()!);
    await frame.start();
    s.see(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(marks()).toEqual([]);
    s.see(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(marks()).toHaveLength(1);
    await frame.lives(3);
    expect(marks()).toEqual([]);
  });

  test('is off for the page after that, at every start, until somebody asks for it once more', async () => {
    window.sessionStorage.setItem(STARTING_KEY, '["face:ring"]');
    for (const time of [1, 2]) {
      const at = contextOf();
      const s = await placed(at);
      s.see(true);
      expect([time, s.frame(), at.pool.off('ring'), marks()]).toEqual([time, null, true, ['face:ring']]);
      if (time === 1) { s.element.remove(); continue; }
      at.pool.again('ring');
      expect(s.frame()).not.toBeNull();
      const frame = frameIn(s.frame()!);
      await frame.start();
      await frame.lives(3);
      expect(marks()).toEqual([]);
    }
  });

  test('says nothing of another widget', async () => {
    window.sessionStorage.setItem(STARTING_KEY, '["face:other"]');
    const at = contextOf();
    const s = await placed(at);
    s.see(true);
    expect([s.frame() !== null, at.pool.off('ring')]).toEqual([true, false]);
  });
});

test('off the page nothing of it listens any more', async () => {
  const at = contextOf();
  const s = await placed(at);
  s.see(true);
  await frameIn(s.frame()!).start();
  s.element.remove();
  expect([watched.left(), s.frame(), window.sessionStorage.getItem(STARTING_KEY)]).toEqual([0, null, null]);
  document.body.append(s.element);
  s.see(true);
  expect(s.frame()).not.toBeNull();
});

test('an ordinary own widget says that it is there as long as its frame is', async () => {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 1, id: 'card', name: 'Card', html: '', css: '', js: '', sizes: ['single'], settings: [] });
  if (!file.ok) throw new Error(file.reason);
  let there = 0;
  const pool = { ...poolOf(), ordinary: () => { there += 1; let gone = false; return () => { if (!gone) there -= 1; gone = true; }; } };
  const { ctx } = contextOf({ pool });
  const spec = { kind: 'widget', id: 't-1', size: 'single', widget: 'own:card', settings: {} } as const;
  const element = await mount<HTMLElement>('mh-own-widget', { spec, ctx, widget: file.widget });
  expect(there).toBe(1);
  element.remove();
  expect(there).toBe(0);
  document.body.append(element);
  expect(there).toBe(1);
  await vi.advanceTimersByTimeAsync(HOST_LIMITS.readyMs + 100);
  expect([element.shadowRoot!.querySelector('iframe'), there]).toEqual([null, 0]);
});

test('who counts the frames can come later: a widget that runs by then counts too, once', async () => {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 1, id: 'card', name: 'Card', html: '', css: '', js: '', sizes: ['single'], settings: [] });
  if (!file.ok) throw new Error(file.reason);
  let there = 0;
  const pool = { ...poolOf(), ordinary: () => { there += 1; let gone = false; return () => { if (!gone) there -= 1; gone = true; }; } };
  const { ctx } = contextOf({});
  const without: UiContext = { ...ctx, widgets: { ...ctx.widgets!, pool: undefined as never } };
  const spec = { kind: 'widget', id: 't-1', size: 'single', widget: 'own:card', settings: {} } as const;
  const element = await mount<HTMLElement & { ctx: UiContext; updateComplete: Promise<unknown> }>('mh-own-widget', { spec, ctx: without, widget: file.widget });
  const frame = element.shadowRoot!.querySelector('iframe');
  for (let i = 0; i < 2; i += 1) {
    element.ctx = { ...ctx, widgets: { ...ctx.widgets!, pool } };
    await element.updateComplete;
  }
  expect([there, element.shadowRoot!.querySelector('iframe') === frame]).toEqual([1, true]);
  // one that got stuck counts no more, whatever is drawn after that
  await vi.advanceTimersByTimeAsync(HOST_LIMITS.readyMs + 100);
  element.ctx = { ...element.ctx };
  await element.updateComplete;
  expect(there).toBe(0);
});

test('a tile that gets another device has a new frame, for the widget knows things of the one before', async () => {
  const s = await placed(contextOf());
  await s.set({ of: 'climate device-1' });
  s.see(true);
  const first = s.frame()!;
  await frameIn(first).start();
  await twoPictures();
  expect(s.ready.at(-1)).toBe(true);
  await s.set({ of: 'climate device-1', news: newsOf({ text: 'Off' }) });
  expect(s.frame()).toBe(first);
  await s.set({ of: 'climate device-2', news: newsOf({ name: 'Bedroom' }) });
  s.see(true);
  expect([s.ready.at(-1), other(s.frame(), first)]).toEqual([false, true]);
});
