// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetSettingValue, WidgetTileSpec } from '../../../src/dashboard/types';
import type { HistorySource } from '../../../src/homey/client';
import type { Device, Zone } from '../../../src/homey/types';
import { withOwnLetters } from '../../../src/theme/letters';
import type { ShownDensity } from '../../../src/theme/types';
import type { UiContext, WidgetContext } from '../../../src/ui/app/context';
import { trapFocus } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/tiles/index';
import { STARTING_KEY, type MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileResizeMeasureDetail } from '../../../src/ui/tiles/tile-base';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { EnergyPeriod, EnergyReport } from '../../../src/widgets/energy';
import { HOST_LIMITS } from '../../../src/widgets/host';
import type { ReadSource, ReadState } from '../../../src/widgets/live-reads';
import type { Weather } from '../../../src/widgets/weather';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { cap, device, snapshot } from '../../helpers/build';
import { fakeStore, fakeStores } from '../../helpers/fake-stores';
import { fakeFiles, filesContext } from '../../helpers/files';
import { OTHER_STORE, STORE } from '../../helpers/lists';
import { inside, mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { asPicked } from '../../helpers/picked';

// What the tile of an own widget gives its frame of the house around it, of its size, and of whether anybody can see it.

type Message = Record<string, unknown>;
type Observed = { told(width: number, height: number): void; targets: Set<Element> };
/** Every observer that still looks, of either kind. */
let sizes: Set<Observed>;
let sights: Set<{ tell(seen: boolean): void }>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  [sizes, sights] = [new Set(), new Set()];
  vi.stubGlobal('ResizeObserver', class {
    private readonly own: Observed;
    constructor(callback: ResizeObserverCallback) {
      this.own = { targets: new Set(), told: (width, height) => callback([{ contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver) };
    }
    observe(target: Element): void { this.own.targets.add(target); sizes.add(this.own); }
    unobserve(target: Element): void { this.own.targets.delete(target); }
    disconnect(): void { sizes.delete(this.own); }
  });
  vi.stubGlobal('IntersectionObserver', class {
    private readonly own: { tell(seen: boolean): void };
    constructor(callback: IntersectionObserverCallback) { this.own = { tell: (seen) => callback([{ isIntersecting: seen } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }; }
    observe(): void { sights.add(this.own); }
    disconnect(): void { sights.delete(this.own); }
  });
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const read = (over: Message): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', id: 'card', name: 'Card', html: '<p>Hi</p>', css: '', js: '', ...over });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const ROOM = read({ version: 2, permissions: ['devices'], settings: [{ id: 'room', type: 'zone', title: 'Room' }, { id: 'title', type: 'text', title: 'Title' }] });
const ONE = read({ version: 1, sizes: ['single'], settings: [{ id: 'device', type: 'device', title: 'Device' }] });

const ZONES: Record<string, Zone> = Object.fromEntries(['kitchen', 'hall'].map((id, order) => [id, { id, name: id, parentId: null, order }]));
const lamp = (id: string, zoneId: string, on = false): Device => device({ id, name: id, zoneId, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on })] });

/** Something the hub is asked every while, that a test says the value of. */
function source<T>() {
  const listeners = new Set<(state: ReadState<T>) => void>();
  let state: ReadState<T> = { value: null, at: null, error: null };
  const feed: ReadSource<T> = {
    get: () => state,
    listen: (listener) => { listeners.add(listener); if (state.at !== null) listener(state); return () => { listeners.delete(listener); }; },
    refresh: () => {}, clear: () => {},
  };
  return { feed, listeners, say: (value: T): void => { state = { value, at: 1, error: null }; for (const listener of [...listeners]) listener(state); } };
}

/** A context with a house around it: every listener of it is counted, and a rest screen comes when the test says so. */
function house(devices: Device[] = [], over: Partial<UiContext> = {}) {
  const fake = fakeContext([]);
  fake.store.load(snapshot(devices, { zones: ZONES }));
  fake.flush();
  const heard = { devices: new Map<string, number>(), structure: 0, rest: new Set<() => void>() };
  const { subscribeDevice, subscribeStructure } = fake.store;
  const count = (id: string, by: number): void => { heard.devices.set(id, (heard.devices.get(id) ?? 0) + by); if (heard.devices.get(id) === 0) heard.devices.delete(id); };
  fake.store.subscribeDevice = (id, listener) => { const stop = subscribeDevice(id, listener); count(id, 1); return () => { stop(); count(id, -1); }; };
  fake.store.subscribeStructure = (listener) => { const stop = subscribeStructure(listener); heard.structure += 1; return () => { stop(); heard.structure -= 1; }; };
  const weather = source<Weather>();
  const energy = { day: source<EnergyReport>(), week: source<EnergyReport>(), month: source<EnergyReport>() };
  let resting = false;
  const openBoard = vi.fn<(id: string) => void>();
  const widgets: WidgetContext = {
    boards: () => [], openBoard, weather: weather.feed, energy: (period: EnergyPeriod) => energy[period].feed,
    resting: () => resting,
    onResting: (listener) => { heard.rest.add(listener); return () => { heard.rest.delete(listener); }; },
  };
  const ctx: UiContext = { ...fake.ctx, widgets, ...over };
  return {
    ...fake, ctx, heard, weather, energy, openBoard,
    rest: (on: boolean): void => { resting = on; for (const listener of [...heard.rest]) listener(); },
    /** A device as it is from now on, new or not; without one it is gone. */
    put: (next: Device | string): void => { fake.store.apply(typeof next === 'string' ? { type: 'deviceRemoved', deviceId: next } : { type: 'device', device: next }); fake.flush(); },
  };
}
type House = ReturnType<typeof house>;

/** The frame of an own widget, with what it was sent and what it says. */
function frameOf(element: HTMLElement) {
  const frame = inside<HTMLIFrameElement>(element, 'iframe');
  const sent: Message[] = [];
  const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const say = (message: Message): void => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); };
  const soon = () => vi.advanceTimersByTimeAsync(0);
  let calls = 0;
  return {
    frame, sent, say,
    /** The browser is done with a page in the frame. */
    loaded: async (): Promise<void> => { frame.dispatchEvent(new Event('load')); await soon(); },
    of: (type: string): Message[] => sent.filter((message) => message['type'] === type),
    /** What the frame starts with: its script says hello before the browser is done with the page. */
    start: async (): Promise<Message> => { say({ type: 'hello' }); frame.dispatchEvent(new Event('load')); await soon(); say({ type: 'ready' }); return sent.find((message) => message['type'] === 'load')!; },
    ask: async (method: string, ...args: unknown[]): Promise<unknown> => {
      calls += 1;
      const id = calls;
      say({ type: 'call', id, method, args });
      await soon();
      return sent.find((message) => message['type'] === 'answer' && message['id'] === id)?.['result'];
    },
    /** What it was told since, once its turn came. */
    news: async (): Promise<Message[]> => { const before = sent.length; await vi.advanceTimersByTimeAsync(1000); return sent.slice(before).filter((message) => message['type'] === 'news'); },
  };
}

const spec = (settings: Record<string, WidgetSettingValue> = {}): WidgetTileSpec => ({ kind: 'widget', id: 't-1', size: 'single', widget: 'own:card', settings });
const placed = async (at: House, widget: WidgetFile, settings: Record<string, WidgetSettingValue> = {}, props: Partial<MhOwnWidget> = {}) => {
  const element = await mount<MhOwnWidget>('mh-own-widget', { spec: spec(asPicked(widget, settings)), ctx: at.ctx, widget, ...props });
  await element.updateComplete;
  return { element, ...frameOf(element) };
};
const devicesIn = (message: Message | undefined): { changed: { id: string }[]; gone: string[]; groups: Record<string, string[]> } => message?.['devices'] as never;

describe('the house', () => {
  test('a device that comes into the chosen room reaches the widget without its frame starting anew, and from then on it hears of it', async () => {
    const at = house([lamp('spot', 'kitchen'), lamp('door', 'hall')]);
    const s = await placed(at, ROOM, { room: 'kitchen' });
    const load = await s.start();
    expect([Object.keys(load['devices'] as object), load['groups']]).toEqual([['spot'], { room: ['spot'] }]);
    at.put(lamp('strip', 'kitchen'));
    expect(devicesIn((s.of('news'))[0])).toMatchObject({ changed: [{ id: 'strip' }], gone: [], groups: { room: ['spot', 'strip'] } });
    await s.news();
    at.put(lamp('strip', 'kitchen', true));
    expect(devicesIn(s.of('news').at(-1))).toMatchObject({ changed: [{ id: 'strip', capabilities: { onoff: { value: true } } }] });
    expect([inside(s.element, 'iframe') === s.frame, s.of('load').length]).toEqual([true, 1]);
  });

  test('one that goes to another room or leaves the house is gone, and nothing listens to it any more', async () => {
    const at = house([lamp('spot', 'kitchen'), lamp('strip', 'kitchen'), lamp('door', 'hall')]);
    const s = await placed(at, ROOM, { room: 'kitchen' });
    await s.start();
    expect([...at.heard.devices.keys()]).toEqual(['spot', 'strip']);
    at.put(lamp('strip', 'hall'));
    expect(devicesIn(s.of('news')[0])).toMatchObject({ gone: ['strip'], groups: { room: ['spot'] } });
    expect([...at.heard.devices.keys()]).toEqual(['spot']);
    at.put('spot');
    expect(devicesIn((await s.news())[0])).toMatchObject({ gone: ['spot'], groups: { room: [] } });
    expect([...at.heard.devices.keys()]).toEqual([]);
  });

  test('another setting starts the frame anew, with what it chose', async () => {
    const at = house([lamp('spot', 'kitchen'), lamp('door', 'hall')]);
    const s = await placed(at, ROOM, { room: 'kitchen' });
    s.element.spec = spec({ room: 'hall' });
    await s.element.updateComplete;
    await s.element.updateComplete;
    const again = frameOf(s.element);
    expect(again.frame).not.toBe(s.frame);
    expect(Object.keys((await again.start())['devices'] as object)).toEqual(['door']);
    expect([...at.heard.devices.keys()]).toEqual(['door']);
  });

  test('history comes from the logs of the hub: of a number, with its unit, and without when the hub has more', async () => {
    const meter = device({ id: 'meter', zoneId: 'kitchen', caps: [cap('measure_power', { units: 'W', value: 3 }), cap('measure_co2', { value: 1 }), cap('onoff', { type: 'boolean', value: true })] });
    const log = (capabilityId: string, type: HistorySource['type']): HistorySource => ({ deviceId: 'meter', capabilityId, log: `log-${capabilityId}`, kind: 'device', type });
    const series = vi.fn(async () => ({ start: 0, end: 10, step: 5, updatesIn: 60_000, points: [{ at: 0, value: 3 }, { at: 5, value: null }] }));
    let logs: HistorySource[] | null = [log('measure_power', 'number'), log('onoff', 'boolean')];
    const history = { sources: async () => logs ?? [], listed: async () => logs, series, switches: async () => null };
    const at = house([meter], { history });
    const s = await placed(at, read({ version: 2, permissions: ['devices', 'history'], settings: [{ id: 'room', type: 'zone', title: 'Room' }] }), { room: 'kitchen' });
    await s.start();
    expect(await s.ask('history', 'meter', 'measure_power', 'last24Hours')).toEqual({ ok: true, value: { unit: 'W', start: 0, end: 10, step: 5, points: [{ at: 0, value: 3 }, { at: 5, value: null }] } });
    expect(series.mock.calls).toEqual([[logs[0], 'last24Hours']]);
    // a yes or no is no number, and not every number has a log
    expect(await s.ask('history', 'meter', 'onoff', 'last24Hours')).toEqual({ ok: false, reason: 'none' });
    expect(await s.ask('history', 'meter', 'measure_co2', 'last24Hours')).toEqual({ ok: false, reason: 'none' });
    series.mockResolvedValueOnce(null as never);
    expect(await s.ask('history', 'meter', 'measure_power', 'lastHour')).toEqual({ ok: false, reason: 'none' });
    series.mockRejectedValueOnce(new Error('no answer'));
    expect(await s.ask('history', 'meter', 'measure_power', 'last7Days')).toEqual({ ok: false, reason: 'unavailable' });
    // without a connection the logs are not known
    logs = null;
    expect(await s.ask('history', 'meter', 'measure_power', 'last24Hours')).toEqual({ ok: false, reason: 'unavailable' });
  });

  test('the weather, energy and a dashboard are those of the app; where a page has no files none can be given', async () => {
    const at = house([lamp('spot', 'kitchen')]);
    const file = read({ version: 2, permissions: ['weather', 'energy', 'boards', 'assets'], settings: [{ id: 'board', type: 'board', title: 'Board' }, { id: 'photo', type: 'asset', title: 'Photo' }] });
    const s = await placed(at, file, { board: 'd-2', photo: 'asset:lake' });
    await s.start();
    at.weather.say({ temperature: 12 } as Weather);
    expect(await s.ask('weather')).toEqual({ ok: true, value: { temperature: 12 } });
    at.energy.week.say({ totals: { consumed: 4 }, slots: [], devices: [] } as unknown as EnergyReport);
    expect(await s.ask('energy', 'week')).toMatchObject({ ok: true, value: { totals: { consumed: 4 } } });
    // only from a frame somebody is in
    expect([await s.ask('openBoard', 'd-2'), at.openBoard.mock.calls]).toEqual(['refused', []]);
    vi.spyOn(s.element.shadowRoot!, 'activeElement', 'get').mockReturnValue(s.frame);
    expect([await s.ask('openBoard', 'd-2'), at.openBoard.mock.calls]).toEqual(['done', [['d-2']]]);
    // and that somebody was busy in just now, where the browser can tell
    vi.stubGlobal('navigator', { userActivation: { isActive: false } });
    expect([await s.ask('openBoard', 'd-2'), at.openBoard.mock.calls.length]).toEqual(['refused', 1]);
    vi.stubGlobal('navigator', { userActivation: { isActive: true } });
    expect([await s.ask('openBoard', 'd-2'), at.openBoard.mock.calls.length]).toEqual(['done', 2]);
    expect(await s.ask('asset', 'photo')).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('its size', () => {
  const place = (over: Message = {}) => ({ cols: 1, rows: 1, panel: false, full: false, width: 0, height: 0, ...over });

  test('the frame starts with its size, and hears of another one: in whole pixels, and only a real change', async () => {
    const s = await placed(house(), ROOM, {}, { cols: 2, rows: 1 });
    const [observed] = [...sizes].filter((one) => one.targets.has(s.frame));
    observed!.told(310.4, 96.2);
    expect((await s.start())['place']).toEqual(place({ cols: 2, width: 310, height: 96 }));
    observed!.told(310.2, 96.4);
    expect(await s.news()).toEqual([]);
    observed!.told(480.6, 200);
    expect(s.of('news').map((message) => message['place'])).toEqual([place({ cols: 2, width: 481, height: 200 })]);
    await s.news();
    Object.assign(s.element, { cols: 4, rows: 2 });
    await s.element.updateComplete;
    expect(s.of('news').at(-1)!['place']).toEqual(place({ cols: 4, rows: 2, width: 481, height: 200 }));
    // a tile that is not drawn for a while keeps the size it had
    await s.news();
    observed!.told(0, 0);
    expect(await s.news()).toEqual([]);
    expect(inside(s.element, 'iframe')).toBe(s.frame);
  });

  test('before the browser told of its size it is measured', async () => {
    const s = await placed(house(), ROOM);
    vi.spyOn(s.frame, 'clientWidth', 'get').mockReturnValue(120);
    vi.spyOn(s.frame, 'clientHeight', 'get').mockReturnValue(80);
    expect((await s.start())['place']).toEqual(place({ width: 120, height: 80 }));
  });

  const SIZED = read({ version: 2, permissions: [], sizes: { cols: [1, 4], rows: [1, 3], panel: true } });
  async function tile(own: Partial<WidgetTileSpec>, density: ShownDensity = 'comfortable', props: Partial<MhWidgetTile> = {}, file: WidgetFile = SIZED) {
    const at = house();
    at.ctx.widgets!.own = () => [file];
    const element = createTile({ ...spec(), ...own }, at.ctx, density) as MhWidgetTile;
    Object.assign(element, props);
    element.addEventListener('tile-resize-measure', (event) => { (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 }); });
    document.body.append(element);
    await element.updateComplete;
    const widget = inside<MhOwnWidget>(element, 'mh-own-widget');
    return { element, widget, size: () => ({ cols: widget.cols, rows: widget.rows, panel: widget.panel }) };
  }

  test('a tile says how many columns and rows were chosen for it, on a phone as wide as it is there, and whether it is a panel', async () => {
    expect((await tile({})).size()).toEqual({ cols: 1, rows: 1, panel: false });
    expect((await tile({ size: 'wide' })).size()).toEqual({ cols: 2, rows: 1, panel: false });
    expect((await tile({ size: 'wide', cols: 4, rows: 3 })).size()).toEqual({ cols: 4, rows: 3, panel: false });
    expect((await tile({ size: 'wide', cols: 4, rows: 2 }, 'phone')).size()).toEqual({ cols: 2, rows: 2, panel: false });
    expect((await tile({ size: 'wide', cols: 3 }, 'comfortable', { panel: true })).size()).toMatchObject({ panel: true });
  });

  test('the height a widget asks for itself is no other choice of rows: it would draw itself for what it just asked', async () => {
    const s = await tile({});
    s.element.style.setProperty('--tile-height', '112px');
    s.element.style.setProperty('--tile-gap', '10px');
    s.widget.dispatchEvent(new CustomEvent('widget-height', { detail: { px: 300 }, bubbles: true, composed: true }));
    await s.element.updateComplete;
    expect(s.element.style.getPropertyValue('grid-row')).toBe('span 3');
    expect(s.size()).toEqual({ cols: 1, rows: 1, panel: false });
  });

  describe('on a phone, where a tile that needs more height is as wide as the screen', () => {
    type Sized = Awaited<ReturnType<typeof tile>>;
    const onPhone = async (file: WidgetFile = SIZED, props: Partial<MhWidgetTile> = {}): Promise<Sized> => {
      const s = await tile({ label: 'Card' }, 'phone', props, file);
      s.element.style.setProperty('--tile-height', '60px');
      s.element.style.setProperty('--tile-gap', '8px');
      return s;
    };
    const ask = async (s: Sized, px: number): Promise<void> => {
      s.widget.dispatchEvent(new CustomEvent('widget-height', { detail: { px }, bubbles: true, composed: true }));
      await s.element.updateComplete;
    };
    /** The columns it had, time after time: the widget puts its things under each other in one column, and beside each other in two. */
    const drawn = async (s: Sized): Promise<number[]> => {
      const seen: number[] = [];
      for (let time = 0; time < 8; time += 1) {
        seen.push(s.widget.cols);
        await ask(s, s.widget.cols === 1 ? 150 : 56);
      }
      return seen;
    };

    test('a widget that needs that height only while it is narrow comes to rest, wide', async () => {
      const s = await onPhone();
      expect(await drawn(s)).toEqual([1, 2, 2, 2, 2, 2, 2, 2]);
      expect([s.element.wide, s.element.style.getPropertyValue('grid-row')]).toEqual([true, '']);
    });

    test('it starts from its own width again with another choice or another screen', async () => {
      const s = await onPhone();
      await drawn(s);
      s.element.spec = { ...s.element.spec, settings: { title: 'Other' } };
      await s.element.updateComplete;
      expect(s.element.wide).toBe(false);
      await drawn(s);
      // the same choice once more, as after every change of something else on the dashboard, is no other
      s.element.spec = structuredClone(s.element.spec);
      await s.element.updateComplete;
      expect(s.element.wide).toBe(true);
      s.element.density = 'comfortable';
      await s.element.updateComplete;
      expect(s.element.wide).toBe(false);
      s.element.density = 'phone';
      await s.element.updateComplete;
      expect(s.element.wide).toBe(false);
    });

    describe('one that was high in both widths, and starts anew', () => {
      const high = async (file: WidgetFile = SIZED): Promise<Sized> => {
        const s = await onPhone(file);
        const frame = frameOf(s.widget);
        await frame.start();
        for (let time = 0; time < 2; time += 1) {
          frame.say({ type: 'height', px: 150 });
          await s.element.updateComplete;
        }
        expect(shape(s)).toEqual({ wide: true, rows: 'span 3', sized: true });
        return s;
      };
      const shape = (s: Sized) => ({ wide: s.element.wide, rows: s.element.style.getPropertyValue('grid-row'), sized: s.widget.hasAttribute('sized') });
      /** The widget is a part of its tile: what it does after an update of the tile is another one. */
      const settled = async (s: Sized): Promise<void> => { await s.element.updateComplete; await s.widget.updateComplete; await s.element.updateComplete; };
      const other = async (s: Sized): Promise<void> => { s.element.spec = { ...s.element.spec, settings: { title: 'Other' } }; await settled(s); };

      test('with other settings it is as it would be on a page that just opened, and stays single when it is low now', async () => {
        const s = await high();
        await other(s);
        expect([shape(s), s.widget.cols]).toEqual([{ wide: false, rows: '', sized: false }, 1]);
        await ask(s, 56);
        expect(shape(s)).toMatchObject({ wide: false, rows: '' });
      });

      test('with another version of its file as well', async () => {
        const s = await high();
        const next = read({ version: 2, permissions: [], sizes: { cols: [1, 4], rows: [1, 3], panel: true }, name: 'Next' });
        s.element.ctx.widgets!.own = () => [next];
        s.element.requestUpdate();
        await settled(s);
        expect([shape(s), s.widget.cols]).toEqual([{ wide: false, rows: '', sized: false }, 1]);
      });

      test('one that is only moved on the page keeps its width: becoming wide can be what moved it', async () => {
        const s = await high();
        s.element.remove();
        document.body.append(s.element);
        await settled(s);
        expect([shape(s), s.widget.cols]).toEqual([{ wide: true, rows: 'span 3', sized: true }, 2]);
      });

      test('one of version 1 keeps the height it asked for until it asks for another', async () => {
        const s = await high(ONE);
        await other(s);
        expect(shape(s)).toEqual({ wide: true, rows: 'span 3', sized: true });
        await ask(s, 56);
        expect(shape(s)).toMatchObject({ wide: false, rows: '' });
      });
    });

    test('its width there cannot be chosen, as of any tile that needs more height', async () => {
      const s = await onPhone(SIZED, { editing: true, sizing: true });
      const label = () => s.widget.coverLabel;
      expect(label()).toBe('Card, enkel. Breed maken');
      await drawn(s);
      expect(label()).toBe('Card, breed');
    });

    test('one of version 1, that goes back beside another tile when it is low, does not hear of the width that its own height gave it', async () => {
      const s = await onPhone(ONE);
      expect(await drawn(s)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
      expect(s.element.wide).toBe(true);
      await ask(s, 56);
      expect([s.element.wide, s.widget.cols]).toEqual([false, 1]);
    });

    test('one that is wide by choice is not held to it', async () => {
      const chosen = await tile({ label: 'Card', phoneSize: 'wide' }, 'phone', { editing: true, sizing: true });
      chosen.element.style.setProperty('--tile-height', '60px');
      await ask(chosen, 150);
      await ask(chosen, 56);
      expect(chosen.widget.coverLabel).toBe('Card, breed. Enkel maken');
      expect([chosen.element.wide, chosen.widget.cols]).toEqual([true, 2]);
    });
  });

  test('while the corner is dragged the widget has the size of that moment', async () => {
    const s = await tile({}, 'comfortable', { editing: true });
    const at = (target: EventTarget, type: string, x: number, y: number): void => {
      target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true }));
    };
    at(inside(s.element, '[data-resize]'), 'pointerdown', 500, 500);
    at(window, 'pointermove', 500 + 2 * 130, 500 + 122);
    await s.element.updateComplete;
    expect(s.size()).toEqual({ cols: 3, rows: 2, panel: false });
  });
});

describe('whether anybody sees it', () => {
  const hide = (away: boolean): void => { vi.spyOn(document, 'hidden', 'get').mockReturnValue(away); document.dispatchEvent(new Event('visibilitychange')); };
  const ways: [string, (at: House, away: boolean) => void][] = [
    ['under the rest screen', (at, away) => at.rest(away)],
    ['in another tab', (_at, away) => hide(away)],
    ['out of sight', (_at, away) => { for (const one of sights) one.tell(!away); }],
  ];

  test.each(ways.flatMap(([name, go]) => [ROOM, ONE].map((widget) => [name, widget.version, go, widget] as const)))('nobody does %s, and after that somebody does (version %i)', async (_name, _version, go, widget) => {
    const at = house([lamp('spot', 'kitchen')]);
    const s = await placed(at, widget);
    expect((await s.start())['visible']).toBe(true);
    go(at, true);
    await s.news();
    go(at, false);
    await s.news();
    expect(s.of('news').map((message) => message['visible'])).toEqual([false, true]);
    // what is not seen is not asked for a sign of life: a browser lets it stand still
    go(at, true);
    const before = s.of('ping').length;
    await vi.advanceTimersByTimeAsync(3 * HOST_LIMITS.silentMs);
    expect([s.of('ping').length, s.element.state]).toEqual([before, 'ready']);
    go(at, false);
    await vi.advanceTimersByTimeAsync(HOST_LIMITS.pingMs);
    expect(s.of('ping').length).toBeGreaterThan(before);
  });

  test.each([ROOM, ONE])('a tab that the browser let stand still while nobody saw it comes back with its widget (version $version)', async (widget) => {
    const s = await placed(house([lamp('spot', 'kitchen')]), widget);
    await s.start();
    hide(true);
    await s.news();
    // the clock went on, and nothing that waited for it ran
    vi.setSystemTime(Date.now() + 600_000);
    hide(false);
    await vi.advanceTimersByTimeAsync(HOST_LIMITS.pingMs);
    expect([s.of('news').map((message) => message['visible']), s.of('ping').length, s.element.state]).toEqual([[false, true], 1, 'ready']);
  });

  test('one that starts under the rest screen knows it, and two reasons at once are one', async () => {
    const at = house();
    at.rest(true);
    const s = await placed(at, ROOM);
    expect((await s.start())['visible']).toBe(false);
    hide(true);
    at.rest(false);
    expect(await s.news()).toEqual([]);
    hide(false);
    expect(s.of('news')).toEqual([{ eh: 'widget', type: 'news', visible: true }]);
  });

  test('where nothing says there is a rest screen, it is seen', async () => {
    const at = house();
    delete at.ctx.widgets;
    expect((await (await placed(at, ROOM)).start())['visible']).toBe(true);
  });
});

describe.each([ROOM, ONE])('a widget that sends its frame to another page (version $version)', (widget) => {
  test('it gets its code only when its frame has its page, and that first page is no other', async () => {
    const s = await placed(house([lamp('spot', 'kitchen')]), widget);
    s.say({ type: 'hello' });
    await vi.advanceTimersByTimeAsync(1000);
    expect([s.sent, s.element.state]).toEqual([[], 'loading']);
    await s.loaded();
    s.say({ type: 'ready' });
    expect([s.sent.map((message) => message['type']), s.element.state]).toEqual([['load'], 'ready']);
    expect(inside(s.element, 'iframe')).toBe(s.frame);
  });

  test('the next page takes its frame away, and the tile says why without a button to try again', async () => {
    const at = house([lamp('spot', 'kitchen')]);
    const s = await placed(at, widget, { room: 'kitchen', device: 'spot' });
    await s.start();
    const before = s.sent.length;
    await s.loaded();
    await s.element.updateComplete;
    expect([s.element.state, s.frame.isConnected, s.element.shadowRoot!.querySelector('iframe')]).toEqual(['left', false, null]);
    expect(inside(s.element, '.stuck').textContent).toMatch(/^\s*Card is gestopt\s*Hij probeerde een andere pagina te openen\.\s*$/);
    expect(s.element.shadowRoot!.querySelector('mh-button')).toBeNull();
    // what comes from the other page counts for nothing, and nothing goes there
    s.say({ type: 'hello' });
    s.say({ type: 'ready' });
    expect(await s.ask('openDevice', 'spot')).toBeUndefined();
    at.put(lamp('spot', 'kitchen', true));
    at.rest(true);
    await vi.advanceTimersByTimeAsync(3 * HOST_LIMITS.silentMs);
    expect([s.sent.length, s.element.state]).toEqual([before, 'left']);
  });

  test('one that goes before it was ready is stopped as well, and is not taken for one that hung the page', async () => {
    const s = await placed(house(), widget);
    s.say({ type: 'hello' });
    await s.loaded();
    expect([s.of('load').length, window.sessionStorage.getItem(STARTING_KEY)]).toEqual([1, '["t-1"]']);
    await s.loaded();
    await s.element.updateComplete;
    expect([s.element.state, window.sessionStorage.getItem(STARTING_KEY)]).toEqual(['left', null]);
  });

  test('while arranging the tile can still be opened, and another setting starts it anew', async () => {
    const s = await placed(house([lamp('spot', 'kitchen')]), widget, {}, { editing: true });
    await s.start();
    await s.loaded();
    await s.element.updateComplete;
    expect([s.element.state, inside(s.element, '.cover').localName, s.element.shadowRoot!.querySelector('mh-button')]).toEqual(['left', 'button', null]);
    s.element.spec = spec({ room: 'kitchen', device: 'spot' });
    await s.element.updateComplete;
    await s.element.updateComplete;
    const again = frameOf(s.element);
    expect(again.frame).not.toBe(s.frame);
    // a page of the frame of before says nothing about this one
    await s.loaded();
    await again.start();
    expect(s.element.state).toBe('ready');
  });
});

describe.each([ROOM, ONE])('a widget that takes the keyboard from the dashboard (version $version)', (widget) => {
  /** The frame has the focus, by a tap or by itself. */
  const take = async (frame: HTMLIFrameElement): Promise<void> => {
    const was = frame.inert;
    frame.inert = false;
    frame.focus();
    frame.inert = was;
    window.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(200);
  };

  test('nothing in it can be tapped behind a window, and it keeps its frame', async () => {
    const s = await placed(house(), widget);
    await s.start();
    const over = document.body.appendChild(document.createElement('div'));
    const close = trapFocus(over, over);
    expect(s.frame.inert).toBe(true);
    s.element.editing = true;
    await s.element.updateComplete;
    close();
    expect(s.frame.inert).toBe(true);
    s.element.editing = false;
    await s.element.updateComplete;
    expect([s.frame.inert, s.frame.isConnected, s.element.state]).toEqual([false, true, 'ready']);
  });

  test('one that goes on with it while somebody types elsewhere is stopped, with the reason and a button to try again', async () => {
    const s = await placed(house(), widget);
    await s.start();
    const field = document.body.appendChild(document.createElement('input'));
    await take(s.frame);
    field.focus();
    await take(s.frame);
    await take(s.frame);
    expect([document.activeElement, s.element.state]).toEqual([field, 'ready']);
    await take(s.frame);
    await s.element.updateComplete;
    expect([document.activeElement, s.element.state, s.frame.isConnected]).toEqual([field, 'took', false]);
    expect(inside(s.element, '.stuck').textContent).toMatch(/^\s*Card is gestopt\s*Hij bleef het toetsenbord pakken terwijl je ergens anders bezig was\.\s*Opnieuw\s*$/);
    inside(s.element, 'mh-button').click();
    await s.element.updateComplete;
    await s.element.updateComplete;
    const again = frameOf(s.element);
    await again.start();
    expect([again.frame.inert, s.element.state]).toEqual([false, 'ready']);
  });
});

describe.each([ROOM, ONE])('a widget that is held on this screen (version $version)', (widget) => {
  /** A house where the page says which own widgets do not start on this screen. */
  const withHeld = (held: (id: string) => boolean, more: Partial<WidgetContext> = {}): House => {
    const at = house([lamp('spot', 'kitchen')]);
    return { ...at, ctx: { ...at.ctx, widgets: { ...at.ctx.widgets!, held, ...more } } };
  };
  const mounted = async (at: House, props: Partial<MhOwnWidget> = {}): Promise<MhOwnWidget> => {
    const element = await mount<MhOwnWidget>('mh-own-widget', { spec: spec(), ctx: at.ctx, widget, ...props });
    await element.updateComplete;
    return element;
  };
  const parts = (element: MhOwnWidget) => ['iframe', '.cover', 'mh-button'].map((selector) => element.shadowRoot!.querySelector(selector)?.localName ?? null);

  test('it gets no frame, and its tile says why and what to do, without a button to try again', async () => {
    const asked: string[] = [];
    const at = withHeld((id) => { asked.push(id); return true; });
    const element = await mounted(at);
    expect(asked).toContain('card');
    expect([element.state, parts(element)]).toEqual(['held', [null, null, null]]);
    // a long sentence beside the icon would make a narrow tile three times as high: it has the whole width under it
    expect([inside(element, '.stuck .msg'), inside(element, '.stuck > .why')].map((part) => part.textContent!.trim()))
      .toEqual(['Card', 'Op deze tablet starten widgets van anderen niet, omdat Fully Kiosk ze te veel laat doen. Zet in Fully de JavaScript-koppeling uit.']);
    // nothing started, so nothing hung the page, and nothing listens to the house for it
    expect([window.sessionStorage.getItem(STARTING_KEY), at.heard.devices.size, at.heard.structure, at.heard.rest.size]).toEqual([null, 0, 0, 0]);
  });

  test('one that is not held starts as it always did', async () => {
    const s = await placed(withHeld((id) => id !== 'card'), widget);
    await s.start();
    expect(s.element.state).toBe('ready');
  });

  test('a new version of a widget that was there already is held from the moment it is there; put back it starts', async () => {
    let held = false;
    const at = withHeld(() => held);
    const s = await placed(at, widget);
    await s.start();
    held = true;
    s.element.widget = { ...widget, widgetVersion: '2.0.0' };
    await s.element.updateComplete;
    await s.element.updateComplete;
    expect([s.element.state, s.frame.isConnected, parts(s.element)]).toEqual(['held', false, [null, null, null]]);
    // the frame that was there says nothing any more
    const before = s.sent.length;
    at.put(lamp('spot', 'kitchen', true));
    s.say({ type: 'ready' });
    await vi.advanceTimersByTimeAsync(3 * HOST_LIMITS.silentMs);
    expect([s.sent.length, s.element.state]).toEqual([before, 'held']);
    held = false;
    s.element.widget = widget;
    await s.element.updateComplete;
    await s.element.updateComplete;
    await frameOf(s.element).start();
    expect(s.element.state).toBe('ready');
  });

  test('the same file that came in once more is held as well, though nothing in it changed', async () => {
    let held = false;
    const s = await placed(withHeld(() => held), widget);
    await s.start();
    held = true;
    s.element.widget = structuredClone(widget);
    await s.element.updateComplete;
    await s.element.updateComplete;
    expect([s.element.state, s.frame.isConnected]).toEqual(['held', false]);
  });

  test('while arranging its tile can still be opened, and another setting does not start it', async () => {
    const element = await mounted(withHeld(() => true), { editing: true });
    expect(parts(element)).toEqual([null, 'button', null]);
    element.spec = spec({ room: 'kitchen', device: 'spot' });
    await element.updateComplete;
    await element.updateComplete;
    expect([element.state, parts(element)]).toEqual(['held', [null, 'button', null]]);
  });

  test('a page that was opened to be safe says that, as it does of every own widget', async () => {
    const element = await mounted(withHeld(() => true, { safe: () => true }));
    expect(element.state).toBe('safe');
  });

  test('one that hung this page before is held as well, and gives no button', async () => {
    window.sessionStorage.setItem(STARTING_KEY, '["t-1"]');
    const element = await mounted(withHeld(() => true));
    expect([element.state, parts(element)]).toEqual(['held', [null, null, null]]);
  });
});

test.each([ROOM, ONE])('the values of the theme never name a file of the house, whatever version the widget is', async (widget) => {
  const root = document.documentElement.style;
  // every element has the values of the root, which happy-dom does not work out
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => root.getPropertyValue(name) }));
  root.setProperty('--page-photo', 'asset:avondmeer');
  root.setProperty('--page-veil', '70%');
  root.setProperty('--c-primary', '#a6422a');
  const s = await placed(house(), widget);
  const { tokens } = (await s.start())['theme'] as { tokens: Record<string, string> };
  expect(tokens).toEqual({ '--page-veil': '70%', '--c-primary': '#a6422a' });
  s.sent.length = 0;
  root.setProperty('--page-photo', 'asset:strand');
  await vi.advanceTimersByTimeAsync(0);
  expect(JSON.stringify(s.sent)).not.toContain('asset:');
});

test.each([ROOM, ONE])('nor a letter of the house, only the letter that shows without it, whatever version the widget is', async (widget) => {
  const root = document.documentElement.style;
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => root.getPropertyValue(name) }));
  const behind = { '--font-family': 'Georgia, serif', '--font-display': '"Outfit Variable", sans-serif' };
  const tokens = withOwnLetters({ '--font-family': 'asset:letter-of-somebody', '--font-display': 'asset:own-2026' }, { 'font-family': behind['--font-family'], 'font-display': behind['--font-display'] }, false);
  for (const [name, value] of Object.entries(tokens)) root.setProperty(name, value);
  const s = await placed(house(), widget);
  expect(((await s.start())['theme'] as { tokens: Record<string, string> }).tokens).toEqual({ ...behind, '--font-family-safe': behind['--font-family'], '--font-family-control': behind['--font-family'] });
  s.sent.length = 0;
  root.setProperty('--font-display', withOwnLetters({ '--font-family': 'serif', '--font-display': 'asset:letter-of-another' }, {}, false)['--font-display']!);
  await vi.advanceTimersByTimeAsync(0);
  const told = s.sent.filter(({ type }) => type === 'theme').at(-1)!;
  expect((told['theme'] as { tokens: Record<string, string> }).tokens['--font-display']).toBe('serif');
  expect(JSON.stringify(s.sent)).not.toContain('letter-of');
});

test('the values that a dashboard or a section gets over a photo reach the widget at once, as does what a section without a frame makes of them, and nothing is said when they stay the same', async () => {
  const root = document.documentElement;
  const [dashboard, section] = [document.createElement('div'), document.createElement('div')];
  for (const host of [dashboard, section]) host.attachShadow({ mode: 'open' });
  document.body.append(dashboard);
  dashboard.shadowRoot!.append(section);
  // as the browser works it out: the nearest one that says it
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) => (name === '--tile-bg' && section.hasAttribute('frameless') ? 'none' : [section, dashboard, root].map(({ style }) => style.getPropertyValue(name)).find((value) => value !== '') ?? ''),
  }));
  root.style.setProperty('--tile-bg', 'white');
  root.style.setProperty('--tile-fg', 'black');
  const s = await placed(house(), ONE);
  section.shadowRoot!.append(s.element);
  await s.element.updateComplete;
  const { start, sent } = frameOf(s.element);
  expect(((await start())['theme'] as { tokens: unknown }).tokens).toEqual({ '--tile-bg': 'white', '--tile-fg': 'black' });
  const told = async (): Promise<unknown[]> => { sent.length = 0; await vi.advanceTimersByTimeAsync(0); return sent.filter(({ type }) => type === 'theme').map(({ theme }) => Object.values((theme as { tokens: object }).tokens)); };
  dashboard.style.setProperty('--tile-bg', 'glass');
  expect(await told()).toEqual([['glass', 'black']]);
  section.style.setProperty('--tile-fg', 'red');
  expect(await told()).toEqual([['glass', 'red']]);
  section.toggleAttribute('frameless', true);
  expect(await told()).toEqual([['none', 'red']]);
  section.style.setProperty('--own-play', 'paused');
  root.style.setProperty('--tile-bg', 'grey');
  expect(await told()).toEqual([]);
  root.dataset['mode'] = 'dark';
  expect(await told()).toHaveLength(1);
  delete root.dataset['mode'];
  section.toggleAttribute('frameless', false);
  dashboard.style.removeProperty('--tile-bg');
  expect(await told()).toEqual([['grey', 'red']]);
  s.element.remove();
  dashboard.style.setProperty('--tile-bg', 'glass');
  expect(await told()).toEqual([]);
});

test('taken off the page nothing of a widget listens any more, however often it was there', async () => {
  const at = house(Array.from({ length: 200 }, (_one, index) => lamp(`lamp-${index}`, 'kitchen')));
  const file = read({ version: 2, permissions: ['devices', 'weather', 'energy'], settings: [{ id: 'room', type: 'zone', title: 'Room' }] });
  const listening = new Map<string, number>();
  for (const [name, target] of [['window', window], ['document', document]] as const) {
    const [add, remove] = [target.addEventListener.bind(target), target.removeEventListener.bind(target)];
    vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, ...rest: [never]) => { listening.set(`${name} ${type}`, (listening.get(`${name} ${type}`) ?? 0) + 1); add(type, ...rest); }) as never);
    vi.spyOn(target, 'removeEventListener').mockImplementation(((type: string, ...rest: [never]) => { listening.set(`${name} ${type}`, (listening.get(`${name} ${type}`) ?? 0) - 1); remove(type, ...rest); }) as never);
  }
  const all = () => ({
    devices: at.heard.devices.size, structure: at.heard.structure, rest: at.heard.rest.size, weather: at.weather.listeners.size, energy: at.energy.day.listeners.size,
    sizes: sizes.size, sights: sights.size, window: listening.get('window message') ?? 0, document: listening.get('document visibilitychange') ?? 0,
  });
  const none = all();
  expect(new Set(Object.values(none))).toEqual(new Set([0]));
  for (let time = 0; time < 20; time += 1) {
    const s = await placed(at, file, { room: 'kitchen' });
    await s.start();
    s.say({ type: 'want', what: 'weather' });
    s.say({ type: 'want', what: 'energy' });
    expect(all()).toEqual({ devices: 200, structure: 1, rest: 1, weather: 1, energy: 1, sizes: 1, sights: 1, window: 1, document: 1 });
    s.element.remove();
    expect(all()).toEqual(none);
  }
  expect(vi.getTimerCount()).toBe(0);
});

describe('what it keeps', () => {
  const NOTES = read({ version: 2, permissions: ['storage'], settings: [{ id: 'store', type: 'store', title: 'Kept in' }, { id: 'title', type: 'text', title: 'Title' }] });
  /** A house whose app knows these stores. */
  const keeping = (...stores: ReturnType<typeof fakeStore>[]) => {
    const at = house();
    const { client, opened } = fakeStores(...stores);
    at.ctx.widgets!.stores = client;
    return { at, opened, client };
  };

  test('the store that was chosen goes to its frame, and what changes elsewhere is heard there', async () => {
    const store = fakeStore();
    const { at, opened } = keeping(store);
    const s = await placed(at, NOTES, { store: STORE });
    await s.start();
    expect(opened).toEqual([`own:card ${STORE}`]);
    expect(await s.ask('store.set', 'note', 'Milk')).toEqual({ ok: true, value: { waiting: false } });
    expect(await s.ask('store.get', 'note')).toEqual({ ok: true, value: { value: 'Milk', revision: 1 } });
    s.say({ type: 'want', what: 'store' });
    store.elsewhere([{ set: 'note', value: 'Bread' }]);
    expect((await s.news()).concat(s.of('news'))[0]).toMatchObject({ store: [{ keys: ['note'], by: 'elsewhere' }] });
  });

  test('another store starts it anew; the one before is let go, and so it is when the tile goes', async () => {
    const [store, other] = [fakeStore(), fakeStore(OTHER_STORE)];
    const { at, opened } = keeping(store, other);
    const s = await placed(at, NOTES, { store: STORE });
    expect([store.listeners.size, store.looking()]).toEqual([1, 1]);
    s.element.spec = spec({ store: OTHER_STORE });
    await s.element.updateComplete;
    expect([opened, store.listeners.size, store.looking(), other.listeners.size]).toEqual([[`own:card ${STORE}`, `own:card ${OTHER_STORE}`], 0, 0, 1]);
    expect(inside(s.element, 'iframe')).not.toBe(s.frame);
    s.element.remove();
    expect([other.listeners.size, other.looking()]).toEqual([0, 0]);
  });

  test('a page that went to another hub, or found its hub, reads its store there', async () => {
    const store = fakeStore();
    const at = house();
    const s = await placed(at, NOTES, { store: STORE });
    await s.start();
    expect(await s.ask('store.get', 'note')).toEqual({ ok: false, reason: 'unavailable' });
    at.ctx.widgets!.stores = fakeStores(store).client;
    s.element.ctx = { ...at.ctx };
    await s.element.updateComplete;
    expect([inside(s.element, 'iframe') === s.frame, store.listeners.size]).toEqual([false, 1]);
  });

  test('nothing is opened for a widget that keeps nothing, that chose nothing yet, or that does not start here', async () => {
    const { at, opened } = keeping(fakeStore());
    for (const [widget, settings] of [[ROOM, { store: STORE }], [NOTES, {}], [NOTES, { store: 'one' }]] as const) (await placed(at, widget, settings)).element.remove();
    at.ctx.widgets!.safe = () => true;
    expect((await mount<MhOwnWidget>('mh-own-widget', { spec: spec({ store: STORE }), ctx: at.ctx, widget: NOTES })).state).toBe('safe');
    at.ctx.widgets!.safe = () => false;
    at.ctx.widgets!.held = () => true;
    expect((await mount<MhOwnWidget>('mh-own-widget', { spec: spec({ store: STORE }), ctx: at.ctx, widget: NOTES })).state).toBe('held');
    at.ctx.widgets!.held = () => false;
    window.sessionStorage.setItem(STARTING_KEY, JSON.stringify(['t-1']));
    expect((await mount<MhOwnWidget>('mh-own-widget', { spec: spec({ store: STORE }), ctx: at.ctx, widget: NOTES })).state).toBe('crashed');
    expect(opened).toEqual([]);
  });
});

describe('its files', () => {
  const PHOTO = { id: 'photo', type: 'asset', title: 'Background' };
  const CARD = read({ version: 2, permissions: ['assets'], settings: [PHOTO, { id: 'letter', type: 'asset', title: 'Letter', file: 'font' }, { id: 'sign', type: 'asset', title: 'Sign', file: 'icon' }] });
  const [WHOLE, SMALL] = [new Uint8Array([1, 2, 3]), new Uint8Array([0xff, 0xd8, 0xff, ...Array<number>(9).fill(0)])];
  type Given = { ok: boolean; reason?: string; value: { bytes: ArrayBuffer; type: string; kind: string } };

  /** A house with files; every change of them gives the tile another context, as the app does. */
  const having = (files: Parameters<typeof fakeFiles>[0], screen?: UiContext['screen']) => {
    const source = fakeFiles(files);
    source.bytes.mockImplementation(async (id, size) => (source.view().files.some((file) => file.id === id) ? (size === 'small' ? SMALL : WHOLE) : null));
    const at = house([], { files: filesContext(source), ...(screen ? { screen } : {}) });
    const showing = async (settings: Record<string, WidgetSettingValue>, start = true) => {
      const s = await placed(at, CARD, settings);
      source.onChange(() => { s.element.ctx = { ...s.element.ctx, files: { ...s.element.ctx.files! } }; });
      if (start) await s.start();
      const settled = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0); await s.element.updateComplete; };
      return { ...s, settled, given: async (id: string): Promise<Given> => await s.ask('asset', id) as Given, anew: (): boolean => inside(s.element, 'iframe') !== s.frame };
    };
    return { at, source, showing };
  };

  test('the widget gets the contents of the file that was chosen, and never its name, its number or an address', async () => {
    const { source, showing } = having([{ name: 'lake' }, { name: 'sea' }, { name: 'round', kind: 'font' }, { name: 'sun', kind: 'icon' }]);
    const s = await showing({ photo: 'asset:lake', letter: 'asset:round', sign: 'asset:sun' });
    const photo = await s.given('photo');
    expect([Object.keys(photo.value), new Uint8Array(photo.value.bytes), photo.value.type, photo.value.kind]).toEqual([['bytes', 'type', 'kind'], WHOLE, 'image/webp', 'image']);
    expect(await s.given('letter')).toMatchObject({ ok: true, value: { type: 'font/woff2', kind: 'font' } });
    expect(await s.given('sign')).toMatchObject({ ok: true, value: { type: 'image/svg+xml', kind: 'icon' } });
    expect(source.bytes.mock.calls.map(([id]) => source.view().files.find((file) => file.id === id)!.name)).toEqual(['lake', 'round', 'sun']);
    const told = JSON.stringify(s.sent);
    for (const word of ['lake', 'round', 'sun', 'asset:', '/api/file', ...source.view().files.map(({ id }) => id)]) expect(told, word).not.toContain(word);
  });

  test('a file that is gone, lost, or of another kind than the setting asks is none', async () => {
    const { source, showing } = having([{ name: 'lake', lost: 'missing' }, { name: 'round' }]);
    const s = await showing({ photo: 'asset:lake', letter: 'asset:round', sign: 'asset:sun' });
    for (const id of ['photo', 'letter', 'sign']) expect(await s.given(id), id).toEqual({ ok: false, reason: 'none' });
    expect(source.bytes).not.toHaveBeenCalled();
  });

  test('a phone gets the small version of a photo, with the kind of picture that is, and all of what has none', async () => {
    const { source, showing } = having([{ name: 'lake' }, { name: 'sea', small: 0 }, { name: 'round', kind: 'font' }], { wall: false, phone: true });
    const s = await showing({ photo: 'asset:lake', letter: 'asset:round' });
    const { value } = await s.given('photo');
    expect([new Uint8Array(value.bytes), value.type]).toEqual([SMALL, 'image/jpeg']);
    expect((await s.given('letter')).value.type).toBe('font/woff2');
    const other = await showing({ photo: 'asset:sea' });
    expect(new Uint8Array((await other.given('photo')).value.bytes)).toEqual(WHOLE);
    expect(source.bytes.mock.calls.map(([, size]) => size)).toEqual(['small', 'whole', 'whole']);
  });

  test('away from home a file above the most of one answer is too big, before anything of it is asked for', async () => {
    const most = 1024 * 1024;
    const { source, showing } = having([{ name: 'round', kind: 'font', bytes: most + 1 }, { name: 'lake', bytes: most }]);
    const at = await showing({ photo: 'asset:lake', letter: 'asset:round' });
    expect(await at.given('letter')).toMatchObject({ ok: true });
    source.say({ where: 'door' });
    source.bytes.mockClear();
    const s = await showing({ photo: 'asset:lake', letter: 'asset:round' });
    expect(await s.given('letter')).toEqual({ ok: false, reason: 'too-big' });
    expect(source.bytes).not.toHaveBeenCalled();
    expect(await s.given('photo')).toMatchObject({ ok: true });
  });

  test('on a phone away from home only the small version of a photo counts for that', async () => {
    const { source, showing } = having([{ name: 'lake', bytes: 2 * 1024 * 1024 }], { wall: false, phone: true });
    source.say({ where: 'door' });
    expect((await (await showing({ photo: 'asset:lake' })).given('photo')).value.type).toBe('image/jpeg');
  });

  test('other contents behind the name start the widget anew, and it gets those', async () => {
    const { source, showing } = having([{ name: 'lake', id: 'a'.repeat(32) }, { name: 'sea' }]);
    const s = await showing({ photo: 'asset:lake' });
    await s.given('photo');
    // another file, or another name for this one, says nothing new to it
    source.put([{ name: 'meer', id: 'a'.repeat(32), aliases: ['lake'] }]);
    await s.settled();
    expect(s.anew()).toBe(false);
    source.put([{ name: 'lake', id: 'b'.repeat(32) }]);
    await s.settled();
    expect(s.anew()).toBe(true);
    const next = frameOf(s.element);
    await next.start();
    expect(await next.ask('asset', 'photo')).toMatchObject({ ok: true });
    expect(source.bytes.mock.lastCall![0]).toBe('b'.repeat(32));
  });

  test('so does a file that goes, or comes, when the widget asked for it', async () => {
    const { source, showing } = having([{ name: 'lake' }]);
    const s = await showing({ photo: 'asset:lake', letter: 'asset:round' });
    source.put([]);
    await s.settled();
    // nothing of it was asked for yet
    expect(s.anew()).toBe(false);
    expect(await s.given('photo')).toEqual({ ok: false, reason: 'none' });
    source.put([{ name: 'round', kind: 'font' }]);
    await s.settled();
    expect(s.anew()).toBe(false);
    source.put([{ name: 'lake' }]);
    await s.settled();
    expect(s.anew()).toBe(true);
  });

  test('while the list is not here a file is not there yet, and the widget starts anew once it is', async () => {
    const { source, showing } = having([]);
    source.say({ why: 'wait' });
    const s = await showing({ photo: 'asset:lake' });
    expect(await s.given('photo')).toEqual({ ok: false, reason: 'unavailable' });
    source.say({ why: null });
    source.put([{ name: 'lake' }]);
    await s.settled();
    expect(s.anew()).toBe(true);
  });

  test('contents that do not come now are asked for again when they can be, and only then the widget starts anew', async () => {
    const { source, showing } = having([{ name: 'lake' }]);
    source.bytes.mockResolvedValue(null);
    const s = await showing({ photo: 'asset:lake' });
    expect(await s.given('photo')).toEqual({ ok: false, reason: 'unavailable' });
    s.element.ctx = { ...s.element.ctx };
    await s.settled();
    expect(source.bytes).toHaveBeenCalledTimes(1);
    source.say({});
    await s.settled();
    await s.settled();
    expect([source.bytes.mock.calls.length, s.anew()]).toEqual([2, false]);
    source.bytes.mockResolvedValue(WHOLE);
    source.say({});
    await s.settled();
    await s.settled();
    expect(s.anew()).toBe(true);
  });
});
