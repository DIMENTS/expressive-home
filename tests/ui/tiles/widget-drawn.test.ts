// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Capability, CapabilityValue, Device } from '../../../src/homey/types';
import type { SmartClock, TileSmart } from '../../../src/smart/clock';
import { TEMPLATE_KINDS } from '../../../src/templates/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext, UiContext, WidgetContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { widgetDrawnStyles } from '../../../src/ui/tiles/widget-drawing';
import { loadDrawing } from '../../../src/ui/tiles/widget-drawn';
import type { MhTileWidget } from '../../../src/ui/tiles/tile-widget';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import type { FramePool } from '../../../src/widgets/frame-pool';
import { HOST_LIMITS } from '../../../src/widgets/host';
import type { WidgetFile } from '../../../src/widgets/widget-file';
import type { Faces } from '../../../src/widgets/widget-library';
import { cap, device as deviceOf } from '../../helpers/build';
import { appliances, cars, fans, guards, hoods, humidifiers, mowers, vacuums } from '../../helpers/devices';
import { everyTile, tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { inside, key, record } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { templatesOf } from '../../helpers/templates-context';
import { inFace } from '../../helpers/template-texts';
import { drawsWidget, frameIn, poolOf, watching } from '../../helpers/tile-widgets';
import { fakeContext } from '../../helpers/ui-context';

// A tile whose inside a widget draws: what the dashboard keeps for itself, and when it draws all of it.

let watched: ReturnType<typeof watching>;
beforeAll(loadDrawing);
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34) });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  watched = watching();
});
afterEach(() => {
  document.body.replaceChildren();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
const ALL_KINDS = drawsWidget(TEMPLATE_KINDS);
/** Own CSS that draws the inside of every kind of tile. */
const FREE: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
const TEMPLATE = inFace('<stack gap="s"><icon/><name/><state/></stack>');

const of = (kind: TileKind, own: Device, extra: Record<string, unknown> = {}): TileCase => ({ kind, device: structuredClone(own), spec: { kind, id: `t-${own.id}`, deviceId: own.id, size: 'single', ...extra } as TileSpec });
const withSpec = ({ spec, ...own }: TileCase, extra: Record<string, unknown>): TileCase => ({ ...own, spec: { ...spec, ...extra } as TileSpec });
const wide = (own: TileCase): TileCase => withSpec(own, { size: 'wide', ...(own.kind === 'flow' ? { cols: 2 } : own.kind === 'multi' ? {} : { phoneSize: 'wide' }) });
/** With a limit of the owner on what it measures. */
const warm = withSpec(tileOf('sensor'), { limits: { measure_temperature: { alarm: { above: 30 }, warn: { above: 25 } } } });
const flag = (id: string, value: boolean, more: Parameters<typeof cap>[1] = {}): Device => deviceOf({ id: 'one', name: 'Achter', deviceClass: 'sensor', caps: [cap(id, { type: 'boolean', value, ...more })] });

interface More { density?: ShownDensity; props?: Partial<TileElement>; widget?: WidgetFile; faces?: Faces; widgets?: Partial<WidgetContext>; ctx?: Partial<UiContext>; template?: boolean; status?: Parameters<typeof fakeContext>[1] }

/** A tile on the page; every kind is drawn by one widget of the house, unless `faces` says otherwise. */
async function drawn({ device: own, spec }: TileCase, { density = 'comfortable', props = {}, widget = ALL_KINDS, faces, widgets = {}, ctx = {}, template = false, status = {} }: More = {}) {
  const fake = fakeContext(own ? [own] : [], status, [flow]);
  const pool = poolOf();
  let past: 'alarm' | 'warn' | null = null;
  let hidden = false;
  const smart = Object.assign(Object.create(fake.smart) as SmartClock, {
    tile: (): TileSmart => ({ hidden, level: past, levels: own ? { [own.capabilityOrder[0]!]: past } : {} }) as TileSmart,
  });
  Object.assign(fake.ctx, {
    smart, ...(template ? { templates: templatesOf((id) => fake.store.getDevice(id), { tpl: TEMPLATE }, { kinds: { any: 'tpl' } }) } : {}),
    widgets: { boards: () => [], openBoard: () => {}, own: () => [widget], faces: () => faces ?? Object.fromEntries(TEMPLATE_KINDS.map((kind) => [kind, widget.id])), pool, ...widgets }, ...ctx,
  });
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  const settled = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await tile.updateComplete; await element()?.updateComplete; for (let i = 0; i < 3; i += 1) await tile.updateComplete; };
  const element = (): MhTileWidget | null => tile.shadowRoot!.querySelector<MhTileWidget>('mh-tile-widget');
  const frame = (): HTMLIFrameElement | null => element()?.shadowRoot!.querySelector('iframe') ?? null;
  await settled();
  const seen = async (): Promise<void> => {
    watched.size(inside(tile, '.tile'), 180, 90);
    await settled();
    if (element()) watched.see(element()!, true);
    await settled();
  };
  return {
    tile, ...fake, pool: pool as FramePool, settled, element, frame, seen,
    /** Its widget begins and draws. */
    shows: async () => {
      await seen();
      const talk = frameIn(frame()!);
      await talk.start();
      await vi.advanceTimersByTimeAsync(40);
      await settled();
      return talk;
    },
    says: async (capabilityId: string, value: CapabilityValue): Promise<void> => {
      fake.store.apply({ type: 'capability', deviceId: own!.id, capabilityId, value, at: null });
      fake.flush();
      await settled();
    },
    put: async (next: Device): Promise<void> => { fake.store.apply({ type: 'device', device: next }); fake.flush(); await settled(); },
    hide: async (): Promise<void> => { hidden = true; tile.editing = true; await settled(); },
    past: async (level: 'alarm' | 'warn' | null): Promise<void> => { past = level; tile.requestUpdate(); await settled(); },
  };
}

const all = (tile: Element, selector: string): HTMLElement[] => [...tile.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const byWidget = (tile: Element): boolean => all(tile, '.tile.free.by-widget').length === 1;
const words = (element: Element | undefined): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
/** What of the dashboard can be seen on a tile that a widget draws: all that is not there unseen, for its size. */
const strips = (tile: Element): string[] => all(tile, '.layer .strip').map(words);
const marks = (tile: Element): HTMLElement[] => all(tile, '.layer .mark');
const touch = (tile: Element): HTMLElement => inside(tile, '.tile > .face');
const away = (tile: Element): boolean => inside(tile, '.widget-face').classList.contains('away');
/** A tile without the frame of its widget. */
const withoutFrame = (tile: Element): string => structure(tile).replace(/<div[^>]*class="widget-face.*?<\/mh-tile-widget><\/div>/g, '');
/** The looks of a tile that a widget draws, once they hang on it. */
const cssOf = (tile: Element): string => {
  expect(tile.shadowRoot!.adoptedStyleSheets.filter((sheet) => sheet === widgetDrawnStyles.styleSheet)).toHaveLength(1);
  return widgetDrawnStyles.cssText;
};

describe('a tile for which no widget was chosen', () => {
  test('is built as it always was, also on a page that knows of widgets', async () => {
    const wanted = readFileSync(join(import.meta.dirname, 'fixtures/plain-tiles.snap.txt'), 'utf8');
    const lines: string[] = [];
    const note = async (what: string, own: TileCase, density: ShownDensity, props: Partial<TileElement> = {}): Promise<void> => {
      const { tile } = await drawn(own, { density, props, faces: {} });
      lines.push(`${own.kind} ${density} ${what}: ${structure(tile)}`);
      tile.remove();
    };
    for (const own of everyTile()) {
      for (const density of DENSITIES) {
        await note('single', own, density);
        await note('wide', wide(own), density);
      }
      await note('wide, editing', wide(own), 'comfortable', { editing: true });
      await note('two rows', withSpec(wide(own), { rows: 2 }), 'compact');
      if (own.device) await note('wide, away', { ...wide(own), device: { ...own.device, available: false } }, 'comfortable');
    }
    expect(`${lines.join('\n')}\n` === wanted).toBe(true);
  });

  test('a camera and a widget are never drawn by one', async () => {
    for (const kind of ['camera', 'widget'] as const) {
      const { element } = await drawn(tileOf(kind));
      expect([kind, element()]).toEqual([kind, null]);
    }
  });
});

describe('a tile that a widget draws', () => {
  test('of every kind: the frame first, then what is touched, and nothing to be seen of the name and the state of the dashboard', async () => {
    for (const kind of TEMPLATE_KINDS) {
      const s = await drawn(tileOf(kind));
      if (!s.element()) { expect([kind, 'plain']).toEqual(['multi', 'plain']); continue; }
      await s.shows();
      expect([kind, byWidget(s.tile), away(s.tile)]).toEqual([kind, true, false]);
      const [first, second] = [...inside(s.tile, '.tile').children];
      // the plain button of a flow is there unseen before what is touched of it
      expect([first!.className, second!.className.split(' ')[0]], kind).toEqual(['widget-face', kind === 'flow' ? 'keep' : 'face']);
      expect([touch(s.tile).classList.contains('touch'), touch(s.tile).childElementCount], kind).toEqual([true, 0]);
      expect(all(s.tile, '.inside'), kind).toEqual([]);
      for (const text of all(s.tile, '.name, .state, .value')) expect(text.closest('.keep, .stands'), kind).not.toBeNull();
      s.tile.remove();
    }
  });

  test('keeps its button: the same element, with the same words for a screen reader and the focus it had', async () => {
    const s = await drawn(tileOf('climate'));
    const button = touch(s.tile);
    const heard = ['role', 'tabindex', 'aria-label', 'aria-pressed', 'aria-describedby'].map((name) => button.getAttribute(name));
    s.tile.focus();
    await s.shows();
    expect(byWidget(s.tile)).toBe(true);
    expect(touch(s.tile)).toBe(button);
    expect(s.tile.shadowRoot!.activeElement).toBe(button);
    expect(['role', 'tabindex', 'aria-label', 'aria-pressed', 'aria-describedby'].map((name) => button.getAttribute(name))).toEqual(heard);
  });

  test('is as large as it was: the plain tile is there unseen', async () => {
    const s = await drawn(wide(tileOf('light')));
    await s.shows();
    expect(all(s.tile, '.tile > .keep .name').map(words)).toEqual(['Leeslamp']);
    expect(all(s.tile, '.place > .keep mh-slider')).toHaveLength(1);
  });

  test('is no lower than the template that stood there before', async () => {
    const s = await drawn(tileOf('climate'), { template: true });
    expect(all(s.tile, 'mh-template-face')).toHaveLength(1);
    Object.defineProperty(inside(s.tile, '.tile'), 'offsetHeight', { configurable: true, value: 140 });
    await s.shows();
    expect([all(s.tile, 'mh-template-face').length, byWidget(s.tile), s.tile.style.getPropertyValue('--_was')]).toEqual([0, true, '140px']);
    s.tile.spec = { ...s.tile.spec, size: 'wide' } as TileSpec;
    await s.settled();
    expect(s.tile.style.getPropertyValue('--_was')).toBe('');
  });

  test('own CSS reaches its box and what is touched of it, and never the frame', async () => {
    const s = await drawn(wide(tileOf('light')), { ctx: { box: FREE } });
    expect(all(s.tile, '.inside')).toHaveLength(1);
    await s.shows();
    expect(all(s.tile, '.inside')).toEqual([]);
    expect(inside(s.tile, '.tile').getAttribute('part')).toContain('tile ');
    expect(all(s.tile, '.widget-face, .widget-face *, .over').map((own) => own.getAttribute('part') ?? own.getAttribute('exportparts'))).toEqual([null, null, null]);
  });

  test('what was chosen for the tile goes before the widget of the house', async () => {
    const plain = await drawn(withSpec(tileOf('climate'), { template: { use: false } }));
    expect(plain.element()).toBeNull();
    const own = await drawn(withSpec(tileOf('climate'), { template: { use: 'widget:ring' } }), { faces: {} });
    expect(own.element()).not.toBeNull();
  });

  test('a press always comes to the tile, also in a browser that does not know what is inert', async () => {
    const s = await drawn(tileOf('light'));
    await s.shows();
    const css = cssOf(s.tile);
    const rule = css.split('}').find((one) => one.trim().startsWith('.widget-face {'));
    expect(rule).toContain('pointer-events: none');
    expect(rule).toContain('z-index: var(--layer-box-inside)');
    touch(s.tile).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
    expect(s.actions.toggle).toHaveBeenCalledOnce();
    key(touch(s.tile), 'Enter');
    expect(s.actions.toggle).toHaveBeenCalledTimes(2);
    const at = { bubbles: true, composed: true, clientX: 5, clientY: 5, pointerId: 1, button: 0, isPrimary: true };
    const climate = await drawn(tileOf('climate'));
    await climate.shows();
    touch(climate.tile).dispatchEvent(new PointerEvent('pointerdown', at));
    await vi.advanceTimersByTimeAsync(LONG_PRESS_MS + 10);
    expect(climate.actions.openDevice).toHaveBeenCalledOnce();
    // let go of: the click that comes of it is no press
    touch(climate.tile).dispatchEvent(new PointerEvent('pointerup', at));
    touch(climate.tile).dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
    expect(climate.actions.openDevice).toHaveBeenCalledOnce();
  });

  test('its slider and the button in its corner lie on a ground of the dashboard, and the widget hears where they are', async () => {
    const s = await drawn(wide(tileOf('light')));
    const talk = await s.shows();
    const css = cssOf(s.tile);
    expect(css).toMatch(/\.by-widget[^{]*\.over[^{]*\{[^}]*--box-control-bg/);
    // that ground is one piece: of one with a shadow around it the edge between them shows, over a dark drawing
    expect(css).toMatch(/\.over::before \{[^}]*inset: calc\(-1 \* var\(--box-control-spread\)\)[^}]*--box-control-bg/);
    expect(css).not.toMatch(/\.over(?:::before)? \{[^}]*box-shadow/);
    const place = (element: HTMLElement, left: number, top: number, width: number, height: number): void => {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect);
    };
    place(inside(s.tile, '.tile'), 100, 100, 300, 120);
    place(inside(s.tile, '.over'), 110, 170, 280, 40);
    place(inside(s.tile, '.more'), 360, 104, 32, 32);
    watched.size(inside(s.tile, '.tile'), 300, 120);
    await s.settled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(talk.of('news').at(-1)).toMatchObject({ tile: { size: { cols: 2, rows: 1, width: 300, height: 120, wide: true }, taken: [{ x: 10, y: 70, width: 280, height: 40 }, { x: 260, y: 4, width: 32, height: 32 }] } });
    const slider = inside(s.tile, '.over mh-slider');
    slider.dispatchEvent(new CustomEvent('commit', { detail: { fraction: 0.5 }, bubbles: true, composed: true }));
    expect(s.actions.slide).toHaveBeenCalledWith('lamp', 'dim', 0.5, true);
    // in the same place there is nothing to tell
    const before = talk.sent.length;
    watched.size(inside(s.tile, '.tile'), 300, 120);
    await s.settled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(talk.sent.slice(before).filter((message) => message['type'] === 'news')).toEqual([]);
  });

  test('is still moved, opened and made larger while it is arranged', async () => {
    const s = await drawn(tileOf('climate'));
    await s.shows();
    const menus = record(s.tile, 'tile-menu');
    s.tile.editing = true;
    await s.settled();
    expect([byWidget(s.tile), all(s.tile, '.tile > .grip').length, all(s.tile, '.layer > .resize').length]).toEqual([true, 1, 1]);
    touch(s.tile).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
    expect(menus).toHaveLength(1);
  });
});

describe('the drawing of the theme is there', () => {
  const plainOf = async (own: TileCase, more: More = {}): Promise<string> => {
    const { tile } = await drawn(own, { ...more, faces: {} });
    const found = structure(tile);
    tile.remove();
    return found;
  };

  test('until the widget draws, and again when it got stuck; never an empty tile', async () => {
    const own = tileOf('climate');
    for (const more of [{}, { template: true }, { ctx: { box: FREE } }] satisfies More[]) {
      const wanted = await plainOf(own, more);
      const s = await drawn(own, more);
      expect([withoutFrame(s.tile) === wanted, away(s.tile), s.frame()]).toEqual([true, true, null]);
      await s.seen();
      expect([withoutFrame(s.tile) === wanted, s.frame() !== null]).toEqual([true, true]);
      const talk = frameIn(s.frame()!);
      await talk.start();
      await s.settled();
      expect(withoutFrame(s.tile) === wanted).toBe(true);
      await vi.advanceTimersByTimeAsync(40);
      await s.settled();
      expect(byWidget(s.tile)).toBe(true);
      await vi.advanceTimersByTimeAsync(HOST_LIMITS.silentMs + 2 * HOST_LIMITS.pingMs);
      await s.settled();
      expect([byWidget(s.tile), withoutFrame(s.tile) === wanted, away(s.tile)]).toEqual([false, true, true]);
      s.tile.remove();
    }
  });

  test('once its frame went because nobody looked', async () => {
    const s = await drawn(tileOf('climate'));
    await s.shows();
    watched.see(s.element()!, false);
    await vi.advanceTimersByTimeAsync(120_000);
    await s.settled();
    expect([s.frame(), byWidget(s.tile), all(s.tile, '.face .name').map(words)]).toEqual([null, false, ['Vloer']]);
  });

  test('in safe mode, where widgets draw no tiles, with high contrast, without places, in another size, and when the widget is gone, draws no such kind or got stuck too often', async () => {
    const own = tileOf('climate');
    const wanted = await plainOf(own);
    const cases: Record<string, More> = {
      safe: { widgets: { safe: () => true } }, held: { widgets: { facesHeld: () => true } }, contrast: { ctx: { style: { shape: null, ownLetters: false, plain: true } as never } },
      gone: { widgets: { own: () => [] } }, kind: { widget: drawsWidget(['sensor']) }, off: { widgets: { pool: { ...poolOf(), off: () => true } } },
      size: { widget: drawsWidget(['climate'], { sizes: { cols: [2, 4], rows: [1, 3], panel: true, full: false } }) },
    };
    for (const [why, more] of Object.entries(cases)) {
      const { tile, element } = await drawn(own, more);
      expect([why, element(), structure(tile) === wanted]).toEqual([why, null, true]);
      tile.remove();
    }
    const s = await drawn(own);
    const { pool, ...others } = s.tile.ctx.widgets!;
    expect(pool).toBeDefined();
    s.tile.ctx = { ...s.tile.ctx, widgets: others };
    await s.settled();
    expect([s.element(), structure(s.tile) === wanted]).toEqual([null, true]);
  });

  test('on a tile that is hidden while it is arranged', async () => {
    const s = await drawn(tileOf('climate'));
    const talk = await s.shows();
    const frame = s.frame();
    await s.hide();
    expect([byWidget(s.tile), away(s.tile), s.frame() === frame, all(s.tile, '.face .name').length]).toEqual([false, true, true, 1]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(talk.of('news').at(-1)).toMatchObject({ visible: false });
  });
});

describe('an alarm', () => {
  const smoke = (on: boolean): Device => deviceOf({ id: 'smoke', name: 'Zolder', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: on })] });

  test('is the plain tile of the dashboard, without a name for own CSS; the widget hears nothing but that nobody sees it, and is there again after it', async () => {
    const own = of('generic', smoke(false), { capabilityId: 'alarm_smoke' });
    const s = await drawn(own);
    const talk = await s.shows();
    expect(byWidget(s.tile)).toBe(true);
    const frame = s.frame();
    talk.sent.length = 0;
    await s.says('alarm_smoke', true);
    // at once, and not when the widget has let go
    expect([s.tile.state, byWidget(s.tile), away(s.tile), all(s.tile, '.tile [part], .tile[part]').length]).toEqual(['danger', false, true, 0]);
    expect(all(s.tile, '.face .name').map(words)).toEqual(['Zolder']);
    expect(s.frame()).toBe(frame);
    await vi.advanceTimersByTimeAsync(1000);
    expect(talk.of('news')).toEqual([expect.objectContaining({ visible: false })]);
    expect(JSON.stringify(talk.sent)).not.toMatch(/danger|alarm|smoke|true/i);
    await s.says('alarm_smoke', false);
    expect([byWidget(s.tile), away(s.tile), s.frame() === frame]).toEqual([true, false, true]);
  });

  test('of a limit is one too', async () => {
    const s = await drawn(warm);
    await s.shows();
    await s.past('alarm');
    expect([s.tile.state, byWidget(s.tile), away(s.tile)]).toEqual(['danger', false, true]);
  });

  test('from the start is never drawn by a widget, whatever it says', async () => {
    const s = await drawn(of('generic', smoke(true), { capabilityId: 'alarm_smoke' }));
    await s.seen();
    expect([s.frame(), byWidget(s.tile)]).toEqual([null, false]);
    s.element()!.dispatchEvent(new CustomEvent('tile-widget-ready', { detail: { ready: true } }));
    await s.settled();
    expect(byWidget(s.tile)).toBe(false);
  });
});

test('a device that does not answer has the pale tile of the dashboard, and the widget hears nothing of it', async () => {
  const own = tileOf('climate');
  const s = await drawn(own);
  const talk = await s.shows();
  talk.sent.length = 0;
  await s.put({ ...own.device!, available: false });
  expect([s.tile.state, byWidget(s.tile), away(s.tile), all(s.tile, '.face .state').map(words)]).toEqual(['unavailable', false, true, ['Niet bereikbaar']]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(talk.of('news')).toEqual([expect.objectContaining({ visible: false })]);
  expect(talk.of('news')[0]).not.toHaveProperty('tile.text');
});

describe('attention', () => {
  test('of a limit: the widget stays, with a ring around it and why', async () => {
    const s = await drawn(warm);
    await s.shows();
    await s.past('warn');
    expect([byWidget(s.tile), all(s.tile, '.layer.warned').length, marks(s.tile).length]).toEqual([true, 1, 1]);
    expect(words(marks(s.tile)[0])).not.toBe('');
  });

  test('of an almost empty battery', async () => {
    const own = tileOf('climate');
    const low = cap('alarm_battery', { type: 'boolean', value: true });
    const s = await drawn({ ...own, device: { ...own.device!, capabilities: { ...own.device!.capabilities, [low.id]: low }, capabilityOrder: [...own.device!.capabilityOrder, low.id] } });
    await s.shows();
    expect([byWidget(s.tile), all(s.tile, '.layer.warned').length, marks(s.tile).length]).toEqual([true, 1, 1]);
    expect(marks(s.tile)[0]!.querySelector('mh-icon')).not.toBeNull();
  });
});

describe('that something is the matter', () => {
  const withCap = (own: Device, ...more: Capability[]): Device => deviceOf({ ...own, caps: [...own.capabilityOrder.map((id) => own.capabilities[id]!).filter((one) => !more.some(({ id }) => id === one.id)), ...more] });
  const yes = (id: string, title = id): Capability => cap(id, { type: 'boolean', value: true, title });

  test('is said by the dashboard, of every kind that has something to say of it, and what the tile says besides stays apart', async () => {
    const mower = structuredClone(Object.values(mowers)[0]!);
    // one that nobody can start here says no real state
    for (const own of Object.values(mower.capabilities)) own.setable = false;
    const washer = structuredClone(appliances.washer);
    for (const own of Object.values(washer.capabilities)) own.setable = false;
    const cases: [string, TileCase][] = [
      ['Zit vast', of('vacuum', withCap(Object.values(vacuums)[0]!, yes('alarm_stuck')))],
      ['Waterbak leeg', of('humidity', withCap(Object.values(humidifiers)[0]!, yes('alarm_tank_empty')))],
      ['Zit vast', of('mower', withCap(mower, yes('alarm_stuck')))],
      ['Filter vervangen', of('fan', hoods.full)],
      ['Storing', of('appliance', withCap(washer, cap('operational_state', { type: 'enum', value: 'error', setable: false })))],
      ['Filter verstopt', of('generic', flag('alarm_clogged', true, { title: 'Filter verstopt' }), { capabilityId: 'alarm_clogged' })],
      ['Filter verstopt', of('sensor', flag('alarm_clogged', true, { title: 'Filter verstopt' }), { capabilityId: 'alarm_clogged', showCapabilityTitle: false })],
    ];
    for (const [text, own] of cases) {
      const s = await drawn(own);
      await s.shows();
      expect([own.kind, byWidget(s.tile), marks(s.tile).map(words)]).toEqual([own.kind, true, [text]]);
      expect(touch(s.tile).getAttribute('aria-label')!.toLowerCase(), own.kind).toContain(own.kind === 'generic' || own.kind === 'sensor' ? 'achter' : text.toLowerCase());
      s.tile.remove();
      // and over an inside that own CSS draws just the same
      const free = await drawn(own, { faces: {}, ctx: { box: FREE } });
      expect([own.kind, all(free.tile, '.layer .front .mark').map(words)]).toEqual([own.kind, [text]]);
      free.tile.remove();
    }
  });

  test('is not said of a device that has nothing the matter', async () => {
    for (const own of [of('vacuum', Object.values(vacuums)[0]!), of('fan', Object.values(fans)[0]!), of('generic', flag('alarm_clogged', false), { capabilityId: 'alarm_clogged' })]) {
      const s = await drawn(own);
      await s.shows();
      expect(marks(s.tile).map(words)).toEqual([]);
      s.tile.remove();
    }
  });
});

describe('how something really is', () => {
  test('stands over the widget: of a lock, a garage door, an alarm, a lock that is only read, a door and a car', async () => {
    const cases: [string, TileCase][] = [
      ['Op slot', of('guard', guards.lock)], ['Dicht', of('guard', guards.garage)], ['Uit', of('guard', guards.alarm)],
      ['Op slot', of('sensor', flag('locked', true), { capabilityId: 'locked', showCapabilityTitle: false })],
      ['Open', of('sensor', flag('alarm_contact', true), { capabilityId: 'alarm_contact', showCapabilityTitle: false })],
      ['Op slot', of('car', cars.tesla)],
    ];
    for (const [text, own] of cases) {
      const s = await drawn(own);
      await s.shows();
      expect([own.device!.id, byWidget(s.tile), strips(s.tile)]).toEqual([own.device!.id, true, [text]]);
      const box = inside(s.tile, '.tile');
      expect(inside(s.tile, '.strip').closest('.layer')!.parentElement).toBe(box);
      s.tile.remove();
    }
  });

  test('is what is so and not what the widget says, for the eye and for a screen reader; and a lock still asks to be held', async () => {
    const own = wide(of('guard', guards.lock));
    const plain = await drawn(own, { faces: {} });
    // its widget has "On lock" in its page, whatever the door does
    const s = await drawn(own);
    const talk = await s.shows();
    for (const one of [plain, s]) await one.says('locked', false);
    expect(strips(s.tile)).toEqual(['Van slot']);
    expect(touch(s.tile).getAttribute('aria-label')).toBe(touch(plain.tile).getAttribute('aria-label'));

    talk.say({ type: 'call', id: 1, method: 'setCapabilityValue', args: ['lock', 'locked', false] });
    await vi.advanceTimersByTimeAsync(0);
    for (const action of Object.values(s.actions)) expect(action).not.toHaveBeenCalled();

    for (const one of [plain, s]) {
      await one.says('locked', true);
      const asked = record(one.tile, 'confirm-danger');
      const buttons = all(one.tile, 'mh-hold-button').filter((button) => !button.closest('.keep'));
      const open = buttons.find((button) => button.hasAttribute('guarded'))!;
      expect(open).toBeDefined();
      open.dispatchEvent(new CustomEvent('ask'));
      expect(asked).toEqual([{ deviceId: 'lock', capabilityId: 'locked', value: false }]);
      expect(one.actions.guard).not.toHaveBeenCalled();
      open.dispatchEvent(new CustomEvent('go'));
      expect(one.actions.guard).toHaveBeenCalledWith('lock', 'locked', false);
    }
  });

  const foot = (tile: Element): HTMLElement => inside(tile, '.tile > .layer > .foot');
  const place = (element: Element, left: number, top: number, width: number, height: number): void => {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect);
  };

  test('stands in a bar of the dashboard from edge to edge, with the name of the device itself', async () => {
    const own = of('guard', { ...guards.lock, name: 'Achterdeur' });
    const s = await drawn(own);
    await s.shows();
    await s.says('locked', false);
    expect([words(foot(s.tile)), all(s.tile, '.foot > .line > mh-icon').map((icon) => icon.getAttribute('name') ?? (icon as unknown as { name: string }).name), foot(s.tile).closest('[aria-hidden="true"]') !== null]).toEqual(['Achterdeur Van slot', ['lock_open'], true]);
    const css = cssOf(s.tile);
    const rule = css.split('}').find((one) => one.trim().startsWith('.by-widget > .layer > .foot {'))!;
    // the drawing cannot go on in it: it reaches the edges, nothing shows through it, and its upper edge is a line that is also there in forced colours
    expect(rule).toMatch(/inset: auto 0 0/);
    // its upper edge, and on a section of the same colour the tile still has an edge, to its own corners
    expect(rule).toMatch(/box-shadow: inset 0 0 0 var\(--box-bar-line-width\) var\(--box-bar-line\)/);
    expect(rule).toMatch(/border-end-start-radius: inherit; border-end-end-radius: inherit/);
    expect(rule).toMatch(/background: linear-gradient\(var\(--box-state-bg\) 0 0\), linear-gradient\(var\(--c-surface-container-lowest\) 0 0\)/);
    expect(css).toMatch(/\.tile\.free\.by-widget \{[^}]*overflow: clip/);
    // whatever own CSS does to the box, the bar and what stands in it have the same edges
    expect(css).toMatch(/\.tile\.by-widget\.barred \{[^}]*padding: var\(--tile-pad\) !important/);
  });

  test('is one block with the button to hold, and the widget hears of that as one', async () => {
    const s = await drawn(wide(of('guard', guards.lock)));
    const talk = await s.shows();
    expect(all(s.tile, '.foot .keep mh-hold-button').length).toBeGreaterThan(0);
    expect(all(s.tile, '.foot .keep')[0]!.hasAttribute('inert')).toBe(true);
    place(inside(s.tile, '.tile'), 100, 100, 300, 180);
    place(foot(s.tile), 100, 180, 300, 100);
    place(inside(s.tile, '.held > .over'), 114, 220, 272, 40);
    watched.size(inside(s.tile, '.tile'), 300, 180);
    await s.settled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(talk.of('news').at(-1)).toMatchObject({ tile: { taken: [{ x: 0, y: 80, width: 300, height: 100 }] } });
  });

  test('that leaves the drawing no room is on the plain tile, until there is more of it', async () => {
    const s = await drawn(of('guard', guards.lock), { density: 'compact' });
    await s.shows();
    const box = inside(s.tile, '.tile');
    box.style.setProperty('--box-bar-room', '48px');
    place(box, 0, 0, 200, 56);
    place(foot(s.tile), 0, 28, 200, 28);
    watched.size(box, 200, 56);
    await s.settled();
    expect([byWidget(s.tile), away(s.tile)]).toEqual([false, true]);
    // another word is no more room
    watched.size(box, 200, 56);
    await s.settled();
    expect(byWidget(s.tile)).toBe(false);
    place(box, 0, 0, 200, 120);
    watched.size(box, 200, 120);
    await s.settled();
    expect(byWidget(s.tile)).toBe(true);
  });

  test('of one of several values leaves the plain tile', async () => {
    const own = deviceOf({ id: 'many', name: 'Deur', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 }), cap('alarm_contact', { type: 'boolean', value: false })] });
    const s = await drawn(of('multi', own, { size: 'wide', capabilityIds: ['measure_temperature', 'alarm_contact'] }));
    expect(s.element()).toBeNull();
  });
});

describe('a button that starts a flow', () => {
  test('has the widget under its one real button, and over it what came of a start', async () => {
    const s = await drawn(tileOf('flow'));
    await s.seen();
    const box = inside(s.tile, '.tile.flow');
    expect([box.firstElementChild!.className, words(inside(s.tile, '.inside .name'))]).toEqual(['widget-face away', 'Alles uit']);
    // it stays as high as a button, and does not become as high as a tile
    expect(cssOf(s.tile)).toMatch(/\.tile\.flow\.free\.by-widget \{ min-height: max\(var\(--flow-height\)/);
    const frame = s.frame();
    const button = inside<HTMLButtonElement>(s.tile, 'button.face.touch');
    s.tile.focus();
    const talk = await s.shows();
    expect(talk.of('load')[0]).toMatchObject({ tile: { kind: 'flow', name: 'Alles uit', device: null } });
    expect([byWidget(s.tile), away(s.tile), s.frame() === frame, all(s.tile, '.inside').length]).toEqual([true, false, true, 0]);
    expect(inside(s.tile, 'button.face.touch')).toBe(button);
    expect([button.getAttribute('aria-label'), s.tile.shadowRoot!.activeElement === button]).toEqual(['Alles uit', true]);
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    await s.settled();
    expect(s.actions.startFlow).toHaveBeenCalledOnce();
    expect(all(s.tile, '.layer .pill').map(words)).toEqual(['Gestart']);
  });

  test('has its own name in a bar of the dashboard, and is as much higher as the drawing over that needs', async () => {
    const s = await drawn(tileOf('flow'));
    await s.shows();
    expect([words(inside(s.tile, '.layer > .foot')), s.tile.hasAttribute('bar-room')]).toEqual(['Alles uit', true]);
    expect(cssOf(s.tile)).toMatch(/:host\(\[bar-room\]\) \.tile\.flow\.free \{ min-height: calc\(var\(--flow-height\) \+ var\(--box-bar-room\)\)/);
  });

  test('that cannot start has the veil over it, and starts nothing', async () => {
    const s = await drawn(tileOf('flow'), { status: { canStartFlows: false } });
    await s.shows();
    expect([s.tile.state, byWidget(s.tile), inside<HTMLButtonElement>(s.tile, 'button.face.touch').disabled]).toEqual(['unavailable', true, true]);
  });

  test('that is hidden while it is arranged is the plain one', async () => {
    const s = await drawn(tileOf('flow'));
    await s.hide();
    expect([s.element(), all(s.tile, '.tile').length, all(s.tile, 'button').length]).toEqual([null, 0, 1]);
  });
});
