// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/chart';
import '../../../src/ui/parts/menu';
import '../../../src/ui/parts/slider';
import '../../../src/ui/parts/stepper';
import '../../../src/ui/screens/header';
import '../../../src/ui/screens/section';
import '../../../src/ui/screens/swipe-tip';
import '../../../src/ui/tiles/index';
import type { TileSpec } from '../../../src/dashboard/types';
import type { HistorySeries, HistorySource } from '../../../src/homey/client';
import { t } from '../../../src/i18n';
import type { MhMenu } from '../../../src/ui/parts/menu';
import { HOLD_DIM_MS, observeHoldDim, SCROLL_QUIET_MS, toTopOfPage } from '../../../src/ui/parts/hold-dim';
import {
  observeSwipe, OWN_SWIPE, startsOwnSwipe, SWIPE_BEGIN_MS, SWIPE_BEGIN_PX, SWIPE_EDGE_PX, SWIPE_FLICK_PX, SWIPE_PART, SWIPE_SLOPE, SWIPE_SPEED,
  SWIPE_STRETCH, SWIPE_STRETCH_MAX_PX, swipeLands, SWIPES_TOO, swipeStretch, swipeVerdict, type SwipeSide,
} from '../../../src/ui/parts/swipe-boards';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { createTile } from '../../../src/ui/tiles/registry';
import { readWeather } from '../../../src/widgets/weather';
import { cap, device } from '../../helpers/build';
import { camper } from '../../helpers/camper';
import { deep } from '../../helpers/deep';
import { heating } from '../../helpers/devices';
import { mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

const WIDTH = 390;

// the moment of the last scroll is shared by the whole page: every test is later than the one before
let clock = 1_000_000;
beforeEach(() => {
  vi.useFakeTimers({ now: (clock += 60_000) });
  vi.stubGlobal('innerWidth', WIDTH);
  vi.stubGlobal('visualViewport', { scale: 1 });
});
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** An event as the browser gives it: with the moment at which it happened, not at which it is heard. */
const at = <E extends Event>(event: E, ms = Date.now()): E => {
  Object.defineProperty(event, 'timeStamp', { value: ms });
  return event;
};

type Call = ['begin', SwipeSide] | ['move', number, SwipeSide, boolean] | ['end', SwipeSide | null];

function setup({ previous = true, next = true, enabled = true, page }: { previous?: boolean; next?: boolean; enabled?: boolean; page?: HTMLElement } = {}) {
  const main = document.createElement('main');
  const tile = document.createElement('div');
  main.append(tile);
  document.body.append(main);
  const captured = { set: vi.spyOn(main, 'setPointerCapture'), released: vi.spyOn(main, 'releasePointerCapture') };
  const calls: Call[] = [];
  const state = { enabled, leaves: false, arrives: true, arrived: 0 };
  const stop = observeSwipe(main, {
    enabled: () => state.enabled,
    leaves: () => state.leaves,
    arrive: () => {
      state.arrived += 1;
      if (state.arrives) state.leaves = false;
    },
    has: (side) => (side === 'next' ? next : previous),
    begin: (side) => calls.push(['begin', side]),
    move: (offset, side, ready) => calls.push(['move', offset, side, ready]),
    end: (side) => calls.push(['end', side]),
  }, page);
  stops.push(stop);
  const point = (type: string, x: number, y = 300, init: PointerEventInit = {}, target: EventTarget = tile) =>
    target.dispatchEvent(at(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true, ...init })));
  /** Whether the browser is told to do nothing itself with this movement. */
  const held = (target: EventTarget = tile): boolean => {
    const event = at(new Event('touchmove', { bubbles: true, composed: true, cancelable: true }));
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  /** A finger that goes from one place to another in steps of 10 milliseconds, without being lifted. */
  const slide = (from: number, to: number, ms = 100, target: EventTarget = tile) => {
    point('pointerdown', from, 300, {}, target);
    for (let passed = 10; passed <= ms; passed += 10) {
      vi.advanceTimersByTime(10);
      point('pointermove', from + ((to - from) * passed) / ms, 300, {}, target);
    }
  };
  const click = (target: HTMLElement = tile): boolean => {
    const event = at(new Event('click', { bubbles: true, composed: true, cancelable: true }));
    target.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  return {
    main, tile, state, stop, calls, captured, point, held, slide, click,
    kinds: () => calls.map(([kind]) => kind).filter((kind, index, all) => kind !== all[index - 1]),
    ends: () => calls.filter(([kind]) => kind === 'end'),
  };
}

describe('what counts as a swipe', () => {
  test('far enough across, soon enough, and at least twice as far across as up or down', () => {
    expect([SWIPE_BEGIN_MS, SWIPE_BEGIN_PX, SWIPE_SLOPE]).toEqual([200, 16, 2]);
    expect([swipeVerdict(16, 0, 200), swipeVerdict(-16, 0, 200), swipeVerdict(16, 0, 201)]).toEqual(['swipe', 'swipe', 'no']);
    expect([swipeVerdict(16, 8, 100), swipeVerdict(16, -8, 100), swipeVerdict(16, 9, 100), swipeVerdict(-16, -9, 100)]).toEqual(['swipe', 'swipe', 'no', 'no']);
    // up first is scrolling
    expect([swipeVerdict(0, 16, 50), swipeVerdict(8, -16, 50)]).toEqual(['no', 'no']);
    expect([swipeVerdict(0, 0, 0), swipeVerdict(10, 0, 100), swipeVerdict(15, 15, 200)]).toEqual(['wait', 'wait', 'wait']);
    expect(swipeVerdict(10, 0, 201)).toBe('no');
  });

  test('it lands past a third of the width, or thrown over a shorter way', () => {
    expect([SWIPE_PART, SWIPE_SPEED, SWIPE_FLICK_PX]).toEqual([0.35, 0.5, 60]);
    expect([swipeLands(137, 0, WIDTH), swipeLands(-137, 0, WIDTH), swipeLands(136, 0, WIDTH), swipeLands(-136, 0, WIDTH)]).toEqual([true, true, false, false]);
    expect([swipeLands(60, 0.5, WIDTH), swipeLands(-60, -0.5, WIDTH), swipeLands(59, 0.5, WIDTH), swipeLands(60, 0.49, WIDTH)]).toEqual([true, true, false, false]);
    // thrown back
    expect([swipeLands(60, -0.5, WIDTH), swipeLands(-60, 0.5, WIDTH)]).toEqual([false, false]);
  });

  test('where there is nothing to go to, the page gives way a little and no further', () => {
    expect([SWIPE_STRETCH, SWIPE_STRETCH_MAX_PX]).toEqual([0.2, 48]);
    expect([swipeStretch(0), swipeStretch(100), swipeStretch(-100), swipeStretch(240), swipeStretch(390), swipeStretch(-390)]).toEqual([0, 20, -20, 48, 48, -48]);
  });
});

describe('what needs a finger itself', () => {
  /** The way of a touch on a part, as the window hears it. */
  const path = (part: Element): readonly EventTarget[] => {
    let found: readonly EventTarget[] = [];
    window.addEventListener('pointerdown', (event) => { found = event.composedPath(); }, { once: true, capture: true });
    part.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    return found;
  };
  const inside = (part: Element): HTMLElement => {
    const main = document.createElement('main');
    main.append(part);
    document.body.append(main);
    return main;
  };
  const box = (...children: Element[]): HTMLElement => {
    const element = document.createElement('div');
    element.append(...children);
    return element;
  };
  /** A box with something wider in it. */
  const wide = (overflow: string, needed = 500, room = 300): HTMLElement => {
    const element = box();
    element.style.overflowX = overflow;
    Object.defineProperty(element, 'scrollWidth', { value: needed });
    Object.defineProperty(element, 'clientWidth', { value: room });
    return element;
  };

  test('a part that says so, however deep the finger is in it', () => {
    expect(OWN_SWIPE).toBe('data-own-swipe');
    const icon = box();
    const own = box(box(icon));
    own.setAttribute(OWN_SWIPE, '');
    const beside = box();
    const main = inside(box(own, beside));
    expect([startsOwnSwipe(path(icon), main), startsOwnSwipe(path(own), main), startsOwnSwipe(path(beside), main)]).toEqual([true, true, false]);
  });

  test('also in a part with a tree of its own', () => {
    const host = box();
    const own = box(box());
    own.setAttribute(OWN_SWIPE, '');
    const beside = box();
    host.attachShadow({ mode: 'open' }).append(own, beside);
    const main = inside(host);
    expect([startsOwnSwipe(path(own.firstElementChild!), main), startsOwnSwipe(path(beside), main)]).toEqual([true, false]);
  });

  test('what lies around the content does not count', () => {
    const main = inside(box());
    const around = wide('auto');
    around.setAttribute(OWN_SWIPE, '');
    around.append(main);
    main.setAttribute(OWN_SWIPE, '');
    document.body.append(around);
    expect(startsOwnSwipe(path(main.firstElementChild!), main)).toBe(false);
  });

  test.each(['input', 'textarea', 'select', 'iframe'])('something to type or choose in, or a page of its own: %s', (name) => {
    const main = document.createElement('main');
    expect(startsOwnSwipe([document.createElement(name), box(), main, document.body], main)).toBe(true);
  });

  test('a text that can be changed, and not one that cannot', () => {
    const word = document.createElement('b');
    const text = box(word);
    text.setAttribute('contenteditable', '');
    const fixed = box();
    fixed.setAttribute('contenteditable', 'false');
    const main = inside(box(text, fixed));
    expect([startsOwnSwipe(path(word), main), startsOwnSwipe(path(fixed), main)]).toEqual([true, false]);
  });

  test('a box that really moves sideways; not one in which everything fits, or that only cuts off', () => {
    const own = (part: HTMLElement) => {
      const main = inside(part);
      return startsOwnSwipe(path(part), main);
    };
    expect([own(wide('auto')), own(wide('scroll')), own(wide('auto', 300)), own(wide('hidden')), own(wide('visible')), own(wide('clip'))]).toEqual([true, true, false, false, false, false]);
  });

  describe('of what the dashboard is made of', () => {
    const lamp = device({ id: 'lamp', name: 'Plafond', deviceClass: 'light', caps: [
      cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, units: '%', value: 0.8 }),
    ] });
    const sensor = device({ id: 'room', name: 'Klimaatsensor', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value: 20.5 })] });
    const source: HistorySource = { log: 'homey:device:room:measure_temperature', kind: 'device', type: 'number', deviceId: 'room', capabilityId: 'measure_temperature' };
    const series = (): HistorySeries => ({ start: clock - 86_400_000, end: clock, step: 300_000, updatesIn: null, points: [{ at: clock - 7_200_000, value: 17.6 }, { at: clock - 3_600_000, value: 23.1 }] });
    const weather = () => readWeather({
      when: new Date(clock).toISOString(), iconId: 'clear_day', state: 'Zonnig', temperature: 7, temperatureMax: 9, temperatureMin: 2, temperatureUnits: '°C',
      forecastHourly: [1, 2, 3, 4, 5].map((h) => ({ time: clock / 1000 + h * 3600, iconId: 'clear_day', temperature: 7 + h, temperatureMax: 7 + h, temperatureMin: 6 + h })), forecast: [],
    });

    /** A tile on the page, in view, with a history and the weather. */
    const tile = async (spec: TileSpec): Promise<TileElement> => {
      vi.stubGlobal('IntersectionObserver', class {
        constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(): void { queueMicrotask(() => this.told([{ isIntersecting: true }])); }
        disconnect(): void {}
      });
      const { ctx } = fakeContext([lamp, sensor, heating.ownMode]);
      ctx.history = { sources: async () => [source], series: async () => series(), switches: async () => null };
      const now = weather();
      ctx.widgets = {
        boards: () => [], openBoard: () => {}, openChart: () => {},
        weather: { get: () => ({ value: now, at: clock, error: null }), refresh: () => {}, clear: () => {}, listen: (told) => { told({ value: now, at: clock, error: null }); return () => {}; } },
      };
      const element = createTile(spec, ctx, 'comfortable') as TileElement;
      inside(element);
      await element.updateComplete;
      return element;
    };
    const chartTile = (form: 'apart' | 'together') => tile({ kind: 'widget', id: 'c', size: 'wide', widget: 'chart', settings: { values: 'room/measure_temperature', ...(form === 'together' ? { form } : {}) } });
    const part = async (tag: string, props: Record<string, unknown>): Promise<HTMLElement> => {
      const element = await mount(tag, props);
      inside(element);
      return element;
    };
    const chart = (props: Record<string, unknown>) => part('mh-chart', { series: series(), now: clock, t, format: String, ...props });
    const header = () => part('mh-header', { ctx: fakeContext([]).ctx, phone: true, chips: [{ kind: 'route', route: 'local', connecting: false }, { kind: 'demo' }] });
    /** Whether a finger that comes down there has its own use for going across. */
    const own = async (host: HTMLElement, where: string[]): Promise<boolean> => {
      const found = await vi.waitFor(() => where.reduce(deep, host));
      return startsOwnSwipe(path(found), document.querySelector('main')!);
    };

    test.each<[string, () => Promise<HTMLElement>, string[]]>([
      ['a slider', () => part('mh-slider', { fraction: 0.5, label: 'Helderheid' }), ['.handle']],
      ['the slider in the tile of a lamp', () => tile({ kind: 'light', id: 'l', deviceId: 'lamp', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }), ['.handle']],
      ['a button of a stepper', () => part('mh-stepper', { value: '20', less: 'Kouder', more: 'Warmer' }), ['button.more mh-icon']],
      ['the value of a stepper', () => part('mh-stepper', { value: '20', less: 'Kouder', more: 'Warmer' }), ['.value']],
      ['the stepper in the tile of the heating', () => tile({ kind: 'climate', id: 'h', deviceId: heating.ownMode.id, size: 'wide' }), ['mh-stepper', '.value']],
      ['a chart in a window', () => chart({ variant: 'window' }), ['.reader']],
      ['the chart in the hero', () => chart({ variant: 'hero' }), ['.reader']],
      ['a strip of the chart tile', () => chartTile('apart'), ['.strip', '.plot']],
      ['the chart tile with all values in one', () => chartTile('together'), ['mh-chart.together', '.legend']],
      ['the button that lies over the chart tile', () => chartTile('apart'), ['button.open']],
      ['the hours of the weather', () => tile({ kind: 'widget', id: 'w', size: 'wide', widget: 'weather', settings: {} }), ['.hours .deg']],
      ['a label in the row under the greeting', header, ['.chips > mh-chip', '.chip']],
    ])('for the part itself: %s', async (_name, make, where) => {
      expect(await own(await make(), where)).toBe(true);
    });

    test.each<[string, () => Promise<HTMLElement>, string[]]>([
      ['the tile of a lamp', () => tile({ kind: 'light', id: 'l', deviceId: 'lamp', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }), ['.name']],
      ['the tile of a sensor with its day behind the value', () => tile({ kind: 'sensor', id: 's', deviceId: 'room', size: 'wide', capabilityId: 'measure_temperature', showCapabilityTitle: false, trend: true }), ['mh-chart', '.plot']],
      ['the weather of now', () => tile({ kind: 'widget', id: 'w', size: 'wide', widget: 'weather', settings: {} }), ['.main .temp']],
      ['the name of a section', async () => {
        const { ctx, dashboard } = camper();
        return part('mh-section', { section: dashboard.sections.find((section) => section.kind === 'lights')!, ctx, density: 'phone', note: '' });
      }, ['h2']],
      ['the greeting', header, ['h1']],
    ])('for the page: %s', async (_name, make, where) => {
      expect(await own(await make(), where)).toBe(false);
    });
  });
});

describe('a finger on the page', () => {
  test('to the left is the next one: the page goes along, and lifted far enough it lands', () => {
    const s = setup();
    s.slide(300, 280, 20);
    // the page lies under the finger from the moment it turns out to swipe
    expect(s.calls).toEqual([['begin', 'next'], ['move', -20, 'next', false]]);
    expect(s.captured.set.mock.calls).toEqual([[1]]);
    s.point('pointermove', 164);
    s.point('pointermove', 163);
    expect(s.calls.slice(2)).toEqual([['move', -136, 'next', false], ['move', -137, 'next', true]]);
    vi.advanceTimersByTime(500);
    s.point('pointerup', 163);
    expect(s.calls.slice(4)).toEqual([['end', 'next']]);
  });

  test('to the right is the previous one', () => {
    const s = setup();
    s.slide(100, 240);
    s.point('pointerup', 240);
    expect([s.calls[0], s.calls.at(-1)]).toEqual([['begin', 'previous'], ['end', 'previous']]);
  });

  test('not far enough and slowly it comes back; thrown it lands', () => {
    const s = setup();
    s.slide(300, 220, 100);
    vi.advanceTimersByTime(300);
    s.point('pointerup', 220);
    expect(s.calls.at(-1)).toEqual(['end', null]);
    s.slide(300, 220, 100);
    s.point('pointerup', 220);
    expect(s.calls.at(-1)).toEqual(['end', 'next']);
    // thrown, but not over a real distance
    s.slide(300, 241, 50);
    s.point('pointerup', 241);
    expect(s.calls.at(-1)).toEqual(['end', null]);
  });

  test('thrown back it comes back', () => {
    const s = setup();
    s.slide(300, 180, 100);
    vi.advanceTimersByTime(40);
    s.point('pointermove', 210);
    s.point('pointerup', 210);
    vi.advanceTimersByTime(100);
    expect(s.calls.at(-1)).toEqual(['end', null]);
  });

  test('how fast it goes is told by the moments of the events, also when the page was busy in between', () => {
    const s = setup();
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(20);
    s.point('pointermove', 280);
    // one event for a long movement, and the finger lifted just after it
    vi.advanceTimersByTime(110);
    s.point('pointermove', 200);
    vi.advanceTimersByTime(1);
    s.point('pointerup', 200);
    expect(s.calls.at(-1)).toEqual(['end', 'next']);
  });

  test('a finger that turns round shows the other side, and lands there', () => {
    const s = setup();
    s.slide(200, 170, 30);
    s.point('pointermove', 200);
    s.point('pointermove', 230);
    s.point('pointermove', 340);
    s.point('pointerup', 340);
    expect(s.calls).toEqual([
      ['begin', 'next'], ['move', -20, 'next', false], ['move', -30, 'next', false], ['move', 0, 'next', false],
      ['move', 30, 'previous', false], ['move', 140, 'previous', true], ['end', 'previous'],
    ]);
  });

  test('at the end the page only gives way', () => {
    const s = setup({ next: false });
    s.slide(360, 60, 200);
    s.point('pointerup', 60);
    expect(s.calls.filter(([kind]) => kind === 'begin')).toEqual([['begin', 'next']]);
    const moves = s.calls.filter((call) => call[0] === 'move');
    expect(moves[0]).toEqual(['move', -6, 'next', false]);
    expect(moves.at(-1)).toEqual(['move', -48, 'next', false]);
    expect(moves.some(([, , , ready]) => ready)).toBe(false);
    expect(s.calls.at(-1)).toEqual(['end', null]);
  });

  test('beginning near an edge is for the phone itself', () => {
    expect(SWIPE_EDGE_PX).toBe(24);
    const s = setup();
    s.slide(23, 200);
    s.point('pointerup', 200);
    s.slide(WIDTH - 23, 200);
    s.point('pointerup', 200);
    expect(s.calls).toEqual([]);
    s.slide(24, 200);
    s.point('pointerup', 200);
    s.slide(WIDTH - 24, 200);
    s.point('pointerup', 200);
    expect(s.ends()).toEqual([['end', 'previous'], ['end', 'next']]);
  });

  test('up and down, askew, and after lying still first is not swiping, however far it goes after that', () => {
    const s = setup();
    const goes = (moves: [x: number, y: number, ms: number][]) => {
      s.point('pointerdown', 200, 300);
      for (const [x, y, ms] of moves) {
        vi.advanceTimersByTime(ms);
        s.point('pointermove', x, y);
      }
      s.point('pointerup', 20, 300);
    };
    goes([[200, 284, 20], [60, 284, 20]]);
    goes([[184, 291, 20], [60, 291, 20]]);
    goes([[184, 300, 201], [60, 300, 20]]);
    expect(s.calls).toEqual([]);
    goes([[184, 292, 200], [60, 292, 20]]);
    expect(s.kinds()).toEqual(['begin', 'move', 'end']);
  });

  test('a touch that begins on something that needs the finger itself', () => {
    const s = setup();
    s.tile.setAttribute(OWN_SWIPE, '');
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.calls).toEqual([]);
    s.tile.removeAttribute(OWN_SWIPE);
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.kinds()).toEqual(['begin', 'move', 'end']);
  });

  test('a touch beside the content', () => {
    const s = setup();
    const bar = document.createElement('nav');
    document.body.append(bar);
    s.slide(300, 100, 100, bar);
    s.point('pointerup', 100, 300, {}, bar);
    expect(s.calls).toEqual([]);
  });

  test('a touch on a part beside the content that swipes too, but not on what needs the finger in it', () => {
    const s = setup({ page: document.body });
    const note = document.createElement('div');
    const button = document.createElement('button');
    note.setAttribute(SWIPES_TOO, '');
    button.setAttribute(OWN_SWIPE, '');
    note.append(button);
    document.body.append(note);
    s.slide(300, 100, 100, button);
    expect(s.held(button)).toBe(false);
    s.point('pointerup', 100, 300, {}, button);
    expect(s.calls).toEqual([]);
    s.slide(300, 100, 100, note);
    // there too the browser is told to leave the finger alone
    expect(s.held(note)).toBe(true);
    expect(s.captured.set.mock.calls).toEqual([[1]]);
    s.point('pointerup', 100, 300, {}, note);
    expect([s.kinds(), s.ends()]).toEqual([['begin', 'move', 'end'], [['end', 'next']]]);
  });

  test('the tip that tells about it is such a part; its button is a button', () => {
    const s = setup({ page: document.body });
    const tip = document.createElement('mh-swipe-tip');
    document.body.append(tip);
    return tip.updateComplete.then(() => {
      s.slide(300, 100, 100, deep(tip, 'button'));
      s.point('pointerup', 100, 300, {}, deep(tip, 'button'));
      expect(s.calls).toEqual([]);
      s.slide(300, 100, 100, deep(tip, 'span'));
      expect(s.kinds()).toEqual(['begin', 'move']);
    });
  });

  test('a part that keeps its touches to itself does not keep them from this', () => {
    const s = setup();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'touchmove']) s.tile.addEventListener(type, (event) => event.stopPropagation());
    s.slide(300, 100);
    expect(s.held()).toBe(true);
    s.point('pointerup', 100);
    expect(s.kinds()).toEqual(['begin', 'move', 'end']);
    expect(s.ends()).toEqual([['end', 'next']]);
  });

  test('it is asked whether it may at the touch, and again when it turns out to swipe', () => {
    const s = setup({ enabled: false });
    s.point('pointerdown', 300);
    s.state.enabled = true;
    s.point('pointermove', 200);
    s.point('pointerup', 200);
    s.point('pointerdown', 300);
    s.state.enabled = false;
    s.point('pointermove', 200);
    s.state.enabled = true;
    s.point('pointermove', 100);
    s.point('pointerup', 100);
    expect(s.calls).toEqual([]);
    s.slide(300, 100);
    expect(s.kinds()).toEqual(['begin', 'move']);
  });

  test('with a menu open the finger is for the menu, also when it closes by that touch', async () => {
    const s = setup();
    const menu = await mount<MhMenu>('mh-menu', { open: true, groups: [{ kind: 'items', id: 'a', title: '', items: [{ id: 'b', label: 'B', checked: null }] }] });
    const closes = vi.fn(() => { menu.open = false; });
    menu.addEventListener('close', closes);
    s.point('pointerdown', 300);
    await menu.updateComplete;
    expect(closes).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(20);
    s.point('pointermove', 200);
    s.point('pointerup', 100);
    expect(s.calls).toEqual([]);
    s.slide(300, 100);
    expect(s.kinds()).toEqual(['begin', 'move']);
  });

  test('a finger that stops the scrolling of the page', () => {
    const s = setup();
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(SCROLL_QUIET_MS - 1);
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.calls).toEqual([]);
    vi.advanceTimersByTime(SCROLL_QUIET_MS);
    s.slide(300, 100);
    expect(s.kinds()).toEqual(['begin', 'move']);
  });

  test('not a finger that comes right after the page was put back at its top: nothing was running on', () => {
    const s = setup();
    vi.stubGlobal('scrollY', 300);
    vi.stubGlobal('scrollTo', () => { vi.stubGlobal('scrollY', 0); });
    toTopOfPage();
    document.dispatchEvent(new Event('scroll'));
    s.slide(300, 100);
    expect(s.kinds()).toEqual(['begin', 'move']);
  });

  test('a page that is zoomed in moves under the finger itself', () => {
    const s = setup();
    vi.stubGlobal('visualViewport', { scale: 1.02 });
    s.slide(300, 100);
    expect(s.held()).toBe(false);
    s.point('pointerup', 100);
    expect(s.calls).toEqual([]);
    // no more than the rounding of a browser
    vi.stubGlobal('visualViewport', { scale: 1.01 });
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.ends()).toEqual([['end', 'next']]);
    // a browser that does not tell it
    vi.stubGlobal('visualViewport', undefined);
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.ends()).toHaveLength(2);
  });

  test('a mouse never swipes; a pen does', () => {
    const s = setup();
    const swipe = (pointerType: string) => {
      s.point('pointerdown', 300, 300, { pointerType });
      vi.advanceTimersByTime(20);
      s.point('pointermove', 200, 300, { pointerType });
      s.point('pointerup', 100, 300, { pointerType });
    };
    swipe('mouse');
    expect(s.calls).toEqual([]);
    swipe('pen');
    expect(s.kinds()).toEqual(['begin', 'move', 'end']);
  });
});

describe('what the browser does with the movement', () => {
  test('nothing while the finger goes across, and what it always does otherwise', () => {
    const s = setup();
    expect(s.held()).toBe(false);
    s.point('pointerdown', 300);
    expect(s.held()).toBe(false);
    vi.advanceTimersByTime(20);
    // it leans across, though it is not far enough yet
    s.point('pointermove', 295, 302);
    expect([s.held(), s.calls.length]).toEqual([true, 0]);
    s.point('pointermove', 260, 305);
    expect([s.held(), s.kinds()]).toEqual([true, ['begin', 'move']]);
    // a swipe goes on, also at an angle at which it would not begin
    s.point('pointermove', 240, 340);
    expect(s.held()).toBe(true);
    s.point('pointerup', 240, 340);
    expect(s.held()).toBe(false);
  });

  test.each([['up', 200, 290], ['askew', 191, 294], ['up a little and across a little', 194, 306]])('it scrolls: %s', (_name, x, y) => {
    const s = setup();
    s.point('pointerdown', 200, 300);
    vi.advanceTimersByTime(20);
    s.point('pointermove', x, y);
    expect(s.held()).toBe(false);
  });

  test('it is let go once it is too late to swipe', () => {
    const s = setup();
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(SWIPE_BEGIN_MS);
    s.point('pointermove', 290);
    expect(s.held()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.held()).toBe(false);
    s.point('pointermove', 280);
    expect(s.held()).toBe(false);
  });

  test('a second finger is for zooming, before a swipe and during one', () => {
    const s = setup();
    const second = { pointerId: 2, isPrimary: false };
    s.point('pointerdown', 300);
    s.point('pointermove', 290);
    s.point('pointerdown', 100, 300, second);
    expect(s.held()).toBe(false);
    s.point('pointermove', 200);
    s.point('pointerup', 200, 300);
    s.point('pointerup', 100, 300, second);
    expect(s.calls).toEqual([]);
    s.slide(300, 200);
    s.point('pointerdown', 100, 300, second);
    expect([s.held(), s.ends()]).toEqual([false, [['end', null]]]);
    s.point('pointermove', 60);
    s.point('pointerup', 60);
    expect(s.ends()).toHaveLength(1);
  });

  test('a swipe that turns up or down is given back: the page scrolls after all', () => {
    const s = setup();
    s.slide(300, 260, 40);
    s.point('pointermove', 255, 345);
    expect(s.held()).toBe(true);
    expect(s.captured.released).not.toHaveBeenCalled();
    s.point('pointermove', 255, 346);
    expect([s.held(), s.calls.at(-1)]).toEqual([false, ['end', null]]);
    expect(s.captured.released.mock.calls).toEqual([[1]]);
    // the same finger does not begin again
    s.point('pointermove', 100, 346);
    s.point('pointerup', 100, 346);
    expect(s.ends()).toHaveLength(1);
  });

  test('a movement that the browser no longer lets go of is left alone', () => {
    const s = setup();
    s.slide(300, 200);
    const event = at(new Event('touchmove', { bubbles: true, cancelable: false }));
    const prevent = vi.spyOn(event, 'preventDefault');
    s.tile.dispatchEvent(event);
    expect(prevent).not.toHaveBeenCalled();
  });
});

describe('a swipe that is broken off', () => {
  test.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ['the browser takes the finger', (s) => { s.point('pointercancel', 200); }],
    ['a second finger', (s) => { s.point('pointerdown', 100, 300, { pointerId: 2, isPrimary: false }, document.body); }],
    ['another window comes over the page', () => { window.dispatchEvent(new Event('blur')); }],
    ['the page goes out of sight', () => { document.dispatchEvent(new Event('visibilitychange')); }],
    ['the finger is taken from the content', (s) => { s.main.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true })); }],
    ['it is no longer watched', (s) => { s.stop(); }],
  ])('comes back once: %s', (_name, breaks) => {
    const s = setup();
    s.slide(300, 100);
    breaks(s);
    expect(s.ends()).toEqual([['end', null]]);
    const heard = s.calls.length;
    // everything that can still come after it
    s.point('pointermove', 60);
    s.point('pointerup', 60);
    s.point('pointercancel', 60);
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    s.stop();
    expect(s.calls).toHaveLength(heard);
  });

  test('a finger that did not swipe yet ends without a word', () => {
    const s = setup();
    for (const breaks of [() => s.point('pointercancel', 290), () => window.dispatchEvent(new Event('blur')), () => document.dispatchEvent(new Event('visibilitychange'))]) {
      s.point('pointerdown', 300);
      s.point('pointermove', 290);
      breaks();
      s.point('pointermove', 100);
      s.point('pointerup', 100);
    }
    expect(s.calls).toEqual([]);
  });

  test('a part inside that loses the finger to the content does not end it', () => {
    const s = setup();
    s.slide(300, 280, 20);
    s.tile.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true }));
    s.point('pointermove', 200);
    expect(s.calls.at(-1)).toEqual(['move', -100, 'next', false]);
  });

  test('a finger of which nobody told that it was lifted does not hold up the next one', () => {
    const s = setup();
    s.slide(300, 200);
    s.point('pointerdown', 300, 300, { pointerId: 7 });
    expect(s.ends()).toEqual([['end', null]]);
    vi.advanceTimersByTime(20);
    s.point('pointermove', 100, 300, { pointerId: 7 });
    s.point('pointerup', 100, 300, { pointerId: 7 });
    expect(s.ends()).toEqual([['end', null], ['end', 'next']]);
  });

  test('a browser that refuses the finger is no reason to stop', () => {
    const s = setup();
    s.captured.set.mockImplementation(() => { throw new Error('lifted'); });
    s.captured.released.mockImplementation(() => { throw new Error('lifted'); });
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect(s.ends()).toEqual([['end', 'next']]);
  });
});

describe('the tile under the finger', () => {
  test('is not tapped by a swipe, and is by the next tap', () => {
    const s = setup();
    const tapped = vi.fn();
    s.tile.addEventListener('click', tapped);
    s.slide(300, 100);
    s.point('pointerup', 100);
    expect([s.click(), tapped.mock.calls.length]).toEqual([false, 0]);
    expect([s.click(), tapped.mock.calls.length]).toEqual([true, 1]);
    s.slide(300, 100);
    s.point('pointerup', 100);
    vi.advanceTimersByTime(100);
    expect([s.click(), tapped.mock.calls.length]).toEqual([true, 2]);
  });

  test('is not tapped either by a swipe that came back or was given back', () => {
    const s = setup();
    s.slide(300, 280, 20);
    vi.advanceTimersByTime(300);
    s.point('pointerup', 280);
    expect(s.click()).toBe(false);
    s.slide(300, 260, 40);
    s.point('pointermove', 260, 400);
    s.point('pointerup', 260, 400);
    expect(s.click()).toBe(false);
  });

  test('is tapped by a finger with the number of one of which nobody told that it was lifted', () => {
    const s = setup();
    s.slide(300, 100);
    window.dispatchEvent(new Event('blur'));
    s.point('pointerdown', 300);
    s.point('pointerup', 300);
    expect(s.click()).toBe(true);
  });

  test('is not tapped by a finger that came down on the page that was there before, however it was lifted', () => {
    const s = setup();
    s.state.leaves = true;
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(150);
    // the next page stands there by now
    s.state.leaves = false;
    s.point('pointerup', 300);
    expect([s.click(), s.calls]).toEqual([false, []]);
    s.point('pointerdown', 300);
    s.point('pointerup', 300);
    expect(s.click()).toBe(true);
  });

  test('swipes on with a finger that came down on the page before: that is gone at once then', () => {
    const s = setup();
    s.state.leaves = true;
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(10);
    s.point('pointermove', 290);
    expect([s.state.arrived, s.calls]).toEqual([0, []]);
    vi.advanceTimersByTime(10);
    s.point('pointermove', 280);
    // the browser is told to leave it alone from the first moment on
    expect([s.state.arrived, s.calls, s.held()]).toEqual([1, [], true]);
    // however long the page takes to come
    vi.advanceTimersByTime(400);
    s.point('pointermove', 180);
    expect(s.calls).toEqual([['begin', 'next'], ['move', -120, 'next', false]]);
    s.point('pointermove', 100);
    s.point('pointerup', 100);
    expect([s.state.arrived, s.ends(), s.click()]).toEqual([1, [['end', 'next']], false]);
  });

  test('swipes on as well when nothing was heard of that finger between the page that came and its lifting', () => {
    const s = setup();
    s.state.leaves = true;
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(50);
    s.point('pointermove', 180);
    s.point('pointerup', 180);
    expect([s.state.arrived, s.kinds(), s.ends()]).toEqual([1, ['begin', 'end'], [['end', 'next']]]);
  });

  test('is left alone by that finger when it goes up or down, or when no other page comes', () => {
    const s = setup();
    s.state.leaves = true;
    s.point('pointerdown', 300);
    vi.advanceTimersByTime(50);
    s.point('pointermove', 300, 200);
    s.point('pointermove', 180, 200);
    s.point('pointerup', 180, 200);
    expect([s.state.arrived, s.calls]).toEqual([0, []]);
    s.state.arrives = false;
    s.slide(300, 180);
    s.point('pointerup', 180);
    expect([s.calls, s.click()]).toEqual([[], false]);
  });

  test('opens no menu for a finger that is there still, which came down on the page before or swiped; for the next one it does', () => {
    const s = setup();
    const menu = vi.fn();
    s.tile.addEventListener('contextmenu', menu);
    /** What Android sends for a finger that lies still, to whatever is under it by then. */
    const lies = (): boolean => s.tile.dispatchEvent(at(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true })));
    s.state.leaves = true;
    s.point('pointerdown', 300);
    s.state.leaves = false;
    vi.advanceTimersByTime(500);
    expect([lies(), menu.mock.calls.length]).toEqual([false, 0]);
    s.point('pointerup', 300);
    s.slide(300, 280, 20);
    expect([lies(), menu.mock.calls.length]).toEqual([false, 0]);
    s.point('pointercancel', 280);
    s.point('pointerdown', 300);
    expect([lies(), menu.mock.calls.length]).toEqual([true, 1]);
  });

  test('an ordinary tap is an ordinary tap', () => {
    const s = setup();
    s.point('pointerdown', 300);
    s.point('pointermove', 303);
    s.point('pointerup', 303);
    expect(s.click()).toBe(true);
  });

  test('a lamp that is held first is dimmed, and one that is swiped over at once is not', () => {
    const s = setup();
    const dims: string[] = [];
    stops.push(observeHoldDim(s.tile, {
      enabled: () => true, canDim: () => true, start: () => dims.push('start'), move: () => dims.push('move'), end: () => dims.push('end'), open: () => dims.push('open'),
    }));
    s.point('pointerdown', 200, 300);
    vi.advanceTimersByTime(HOLD_DIM_MS);
    s.point('pointermove', 100, 300);
    s.point('pointermove', 100, 200);
    s.point('pointerup', 100, 200);
    expect([dims, s.calls]).toEqual([['start', 'move', 'end'], []]);
    dims.length = 0;
    s.slide(200, 40);
    vi.advanceTimersByTime(HOLD_DIM_MS * 2);
    s.point('pointerup', 40);
    expect([dims, s.ends()]).toEqual([[], [['end', 'next']]]);
  });
});

test('no longer watched, nothing of it is left on the page', () => {
  const left = new Set<string>();
  const named = (name: string, target: EventTarget) => {
    const [add, remove] = [target.addEventListener.bind(target), target.removeEventListener.bind(target)];
    const listeners: unknown[] = [];
    const id = (type: string, listener: unknown, options: unknown): string => {
      if (!listeners.includes(listener)) listeners.push(listener);
      return `${name} ${type} ${listeners.indexOf(listener)} ${typeof options === 'object' && options !== null ? (options as AddEventListenerOptions).capture === true : options === true}`;
    };
    vi.spyOn(target, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) => { left.add(id(type, listener, options)); add(type, listener, options); });
    vi.spyOn(target, 'removeEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) => { left.delete(id(type, listener, options)); remove(type, listener, options); });
  };
  named('window', window);
  named('document', document);
  const main = document.createElement('main');
  named('main', main);
  document.body.append(main);
  const page = document.createElement('div');
  named('page', page);
  for (const around of [undefined, page]) {
    const stop = observeSwipe(main, { enabled: () => true, has: () => true, begin: () => {}, move: () => {}, end: () => {} }, around);
    expect([...left].some((item) => item.startsWith('main touchmove')) && [...left].some((item) => item.startsWith('window pointerdown'))).toBe(true);
    expect([...left].some((item) => item.startsWith('page touchmove'))).toBe(around !== undefined);
    stop();
    expect([...left]).toEqual([]);
  }
});
