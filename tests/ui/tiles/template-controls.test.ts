// @vitest-environment happy-dom
import { LitElement, html, nothing } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { CapabilityValue, Device } from '../../../src/homey/types';
import { readTemplate } from '../../../src/templates/check';
import { drawFace, type DrawFacts, type DrawnControl, type DrawnFace } from '../../../src/templates/draw';
import { createPreparer } from '../../../src/templates/prepare';
import type { UiContext } from '../../../src/ui/app/context';
import { tileView } from '../../../src/ui/model/tile-view';
import type { MhChoiceGroup } from '../../../src/ui/parts/choice-group';
import { MhDial } from '../../../src/ui/parts/dial';
import { HOLD_GO_MS, type MhHoldButton } from '../../../src/ui/parts/hold-button';
import type { MenuItem } from '../../../src/ui/parts/menu';
import { MhSlider } from '../../../src/ui/parts/slider';
import type { MhSwitch } from '../../../src/ui/parts/switch';
import { TemplateControls, judge } from '../../../src/ui/tiles/template-controls';
import '../../../src/ui/tiles/template-face';
import { templateControlStyles } from '../../../src/ui/tiles/template-styles';
import { cap, device as deviceOf } from '../../helpers/build';
import { cookers, covers, guards, heating } from '../../helpers/devices';
import { tileOf, type TileKind } from '../../helpers/every-tile';
import { inside, key, record } from '../../helpers/mount';
import { inFace } from '../../helpers/template-texts';
import { fakeContext } from '../../helpers/ui-context';

type Place = [left: number, top: number, width: number, height: number];

/** A tile as far as its controls need one: a face, what is touched, the controls and the button of the window, in that order. */
class TestTile extends LitElement {
  static override properties = { drawn: { attribute: false }, editing: { type: Boolean }, plain: { type: Boolean } };
  declare drawn: DrawnFace | null;
  declare editing: boolean;
  /** Drawn the plain way: nothing of a template on it. */
  declare plain: boolean;
  ctx!: UiContext;
  spec!: TileSpec;
  /** What it did itself, and what it was asked to draw. */
  taps: string[] = [];
  draws = 0;
  readonly controls = new TemplateControls(this, () => this.renderRoot.querySelector('.strip'));

  constructor() {
    super();
    this.drawn = null;
    this.editing = false;
    this.plain = false;
  }

  override render() {
    this.draws += 1;
    if (this.plain || !this.drawn) return html`<div class="tile"><div class="face" role="button" tabindex="0"></div></div>`;
    const view = tileView(this.spec as never, this.ctx.store.getDevice((this.spec as { deviceId: string }).deviceId), this.ctx.t);
    const did = (event: Event): void => { this.taps.push(event.type); };
    return html`<div class="tile" @click=${did} @pointerdown=${did} @contextmenu=${did}>
      <mh-template-face .drawn=${this.drawn} .on=${view.state === 'on'}></mh-template-face>
      <div class="face touch" role="button" tabindex="0"></div>
      ${this.controls.render({ ctx: this.ctx, spec: this.spec as never, view, drawn: this.drawn, editing: this.editing, parts: 'slider, on, off' })}
      <button class="more"></button><div class="layer"><span class="strip"></span></div>
    </div>`;
  }
}
customElements.define('test-template-tile', TestTile);

const DIAL: Place = [112, 62, 84, 84];
/** Where everything is, by what it is: the tile, its strip, and the places of the controls in their order. `own`: how wide the tile is of itself; `word`: the widest of the choices, with what is around it. */
const laid: { box: Place; strip: Place; places: Place[]; own: number; word: number } = { box: [0, 0, 0, 0], strip: [0, 0, 0, 0], places: [], own: 0, word: 0 };
/** How often it was looked where everything is. */
let measured = 0;
let observers: { tell: () => void; seen: Set<Element>; off: boolean }[] = [];
let frames: (() => void)[] = [];

beforeEach(() => {
  Object.assign(laid, { box: [100, 50, 240, 112], strip: [0, 0, 0, 0], places: [], own: 0, word: 52 });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('laid') ? laid.own : this.classList.contains('words') ? laid.word : 0; });
  [measured, observers, frames] = [0, [], []];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const place = (): Place => {
      if (this.classList.contains('laid')) return laid.box;
      if (this.classList.contains('strip')) { measured += 1; return laid.strip; }
      // what stands within a control: a dial works out where a finger is from it
      if (!this.closest('mh-template-face') && (this.getRootNode() as ShadowRoot).host?.localName !== 'mh-template-face') return DIAL;
      const all = [...((this.getRootNode() as ShadowRoot).querySelectorAll?.('[data-control]') ?? [])];
      return laid.places[all.indexOf(this)] ?? [0, 0, 0, 0];
    };
    const [left, top, width, height] = place();
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { frames.push(run); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', (at: number) => { frames[at - 1] = () => {}; });
  vi.stubGlobal('ResizeObserver', class {
    private readonly own: (typeof observers)[number];
    constructor(tell: ResizeObserverCallback) { this.own = { tell: () => tell([...this.own.seen].map((target) => ({ target }) as ResizeObserverEntry), this as unknown as ResizeObserver), seen: new Set(), off: false }; observers.push(this.own); }
    observe(target: Element): void { this.own.seen.add(target); }
    unobserve(target: Element): void { this.own.seen.delete(target); }
    disconnect(): void { this.own.seen.clear(); this.own.off = true; }
  });
});
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** The next picture: what waits for it is done, and what comes of that. */
async function picture(tile: TestTile): Promise<void> {
  await tile.updateComplete;
  for (const run of frames.splice(0)) run();
  await tile.updateComplete;
  await Promise.all([...tile.shadowRoot!.querySelectorAll<LitElement>('.laid *')].map((one) => one.updateComplete));
}

interface More { places?: Place[]; box?: Place; strip?: Place; device?: Device; spec?: Partial<TileSpec>; values?: Record<string, CapabilityValue>; status?: Parameters<typeof fakeContext>[1]; editing?: boolean; facts?: Partial<DrawFacts> }

/** A tile of a kind with these blocks, its controls where `places` says; `again` draws it anew, with other values or another template. */
async function tileWith(kind: TileKind, blocks: string, { places = [DIAL], box, strip, device: own, spec: more = {}, values = {}, status = {}, editing = false, facts = {} }: More = {}) {
  const found = tileOf(kind, more);
  const device = structuredClone(own ?? found.device!);
  const spec = { ...found.spec, deviceId: device.id } as Extract<TileSpec, { deviceId: string }>;
  Object.assign(laid, { places, ...(box ? { box } : {}), ...(strip ? { strip } : {}) });
  for (const [id, value] of Object.entries(values)) device.capabilities[id]!.value = value;
  const fake = fakeContext([device], status);
  const tile = document.createElement('test-template-tile') as TestTile;
  const draw = (text: string, now: Partial<DrawFacts> = {}): DrawnFace => {
    const prepared = createPreparer().of({ id: 'tpl', rev: 1, text: inFace(text) });
    if (!prepared) throw new Error(JSON.stringify(readTemplate(inFace(text)).problems));
    const live = fake.store.getDevice(device.id);
    return drawFace(prepared, 'small', {
      spec: spec as DrawFacts['spec'], device: live, view: tileView(spec as never, live, fake.ctx.t), slots: {}, now: new Date(2026, 10, 24, 19, 8), t: fake.ctx.t, snapshot: null, net: null,
      getDevice: (id) => fake.store.getDevice(id), canControl: fake.state.canControl, editing: tile.editing, house: true, ...facts, ...now,
    })!;
  };
  Object.assign(tile, { ctx: fake.ctx, spec, editing });
  tile.drawn = draw(blocks);
  document.body.append(tile);
  await picture(tile);
  const again = async (text = blocks, now: Partial<DrawFacts> = {}): Promise<void> => {
    tile.drawn = draw(text, now);
    await picture(tile);
  };
  return { ...fake, tile, spec, device, again };
}
type Laid = Awaited<ReturnType<typeof tileWith>>;

const layer = (tile: TestTile): HTMLElement => inside(tile, '.laid');
const laidOn = (tile: TestTile): HTMLElement[] => [...layer(tile).children] as HTMLElement[];
const part = <E extends Element>(tile: TestTile, selector: string): E => { const all = layer(tile).querySelectorAll<E>(selector); expect([selector, all.length]).toEqual([selector, 1]); return all[0]!; };
const all = <E extends Element>(tile: TestTile, selector: string): E[] => [...layer(tile).querySelectorAll<E>(selector)];
const seen = (element: HTMLElement): boolean => element.style.visibility !== 'hidden';
const placesOf = (tile: TestTile): HTMLElement[] => [...inside(tile, 'mh-template-face').shadowRoot!.querySelectorAll<HTMLElement>('[data-control]')];
const tell = (on: Element, type: 'slide' | 'commit', fraction: number): void => { on.dispatchEvent(new CustomEvent(type, { detail: { fraction }, bubbles: true, composed: true })); };
const inShadow = (on: Element, selector: string): HTMLElement => inside(on, selector);
/** Every action that was asked for, by its name. */
const asked = ({ actions }: Laid): unknown[][] => Object.entries(actions).flatMap(([name, spy]) => (spy.mock.calls as unknown[][]).map((call) => [name, ...call]));

const press = (on: Element, type: string, init: PointerEventInit = {}): boolean => on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, clientX: 150, clientY: 100, ...init }));
const click = (on: Element): boolean => on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1 }));

const lamp = '<dial of="dim" size="l"><icon/></dial>';
const dimOnly = (value: number, range: { min: number; max: number } = { min: 0, max: 1 }): More => ({
  device: deviceOf({ id: 'dimonly', name: 'Hanglamp', deviceClass: 'light', caps: [cap('dim', { setable: true, value, ...range })] }), spec: { onoffCapabilityId: null } as Partial<TileSpec>, places: [[112, 62, 52, 48]],
});
const SIDE: Place = [112, 62, 160, 48];

describe('where a control lies', () => {
  test('exactly over its empty place, and no further than that', async () => {
    const { tile } = await tileWith('light', `${lamp}<slider of="dim"/>`, { places: [DIAL, [112, 150, 216, 48]], box: [100, 50, 240, 160] });
    const [dial, slider] = laidOn(tile) as [HTMLElement, HTMLElement];
    expect([dial.style.transform, dial.style.width, dial.style.height]).toEqual(['translate(12px, 12px)', '84px', '84px']);
    expect([slider.style.transform, slider.style.width, slider.style.height, slider.firstElementChild!.localName]).toEqual(['translate(12px, 100px)', '216px', '48px', 'mh-slider']);
    expect(tile.shadowRoot!.querySelectorAll('[style*="visibility: hidden"]').length + laidOn(tile).filter((one) => !seen(one)).length).toBe(0);
  });

  test('also while the tile is shown smaller than it is, as one that is pressed', async () => {
    laid.own = 480;
    const { tile } = await tileWith('light', lamp);
    expect([laidOn(tile)[0]!.style.transform, laidOn(tile)[0]!.style.width]).toEqual(['translate(24px, 24px)', '168px']);
  });

  test('a dial stays round in the middle of a place that is not square', async () => {
    const { tile } = await tileWith('light', lamp, { places: [[112, 62, 100, 60]] });
    const { transform, width, height } = laidOn(tile)[0]!.style;
    expect([transform, width, height]).toEqual(['translate(32px, 12px)', '60px', '60px']);
  });

  test('nothing is to be seen of one before it has its place, nor on a tile without a size', async () => {
    expect(templateControlStyles.cssText).toMatch(/\.laid > \* \{[^}]*visibility: hidden/);
    const { tile } = await tileWith('light', lamp, { box: [0, 0, 0, 0] });
    expect([laidOn(tile)[0]!.style.visibility, tile.controls.fell]).toEqual(['', []]);
    laid.box = [100, 50, 240, 112];
    for (const { tell: told } of observers) told();
    expect(laidOn(tile)[0]!.style.visibility).toBe('inherit');
  });

  test('never within a button, after what is touched of the tile and before its own button, in the order they are read', async () => {
    const { tile } = await tileWith('climate', '<row><slider/><buttons of="thermostat_mode"/></row>', { places: [[112, 62, 100, 48], [220, 62, 60, 48]] });
    expect(tile.shadowRoot!.querySelectorAll('[role="button"] .laid, [role="button"] mh-slider, [role="button"] button').length).toBe(0);
    expect([...inside(tile, '.tile').children].map((one) => one.className || one.localName)).toEqual(['mh-template-face', 'face touch', 'laid', 'more', 'layer']);
    expect(laidOn(tile).map((one) => one.dataset['for'])).toEqual(placesOf(tile).map((one) => one.dataset['control']));
    expect(laidOn(tile).map((one) => one.firstElementChild!.localName)).toEqual(['mh-slider', 'button']);
    // the tab stops of the page are in that order as long as none has a number of its own
    expect(tile.shadowRoot!.querySelectorAll('[tabindex]:not([tabindex="0"], [tabindex="-1"])').length).toBe(0);
    expect(templateControlStyles.cssText).toMatch(/\.laid \{[^}]*z-index: var\(--layer-box-controls\)/);
  });

  test('a template without anything to set has none of it: no layer, nothing measured, nothing watched', async () => {
    const { tile } = await tileWith('light', '<icon/><name/>');
    expect([tile.shadowRoot!.querySelector('.laid'), measured, observers.filter(({ off }) => !off).length]).toEqual([null, 0, 0]);
  });
});

describe('what is touched of a dial outside its square', () => {
  const above = `<stack><toggle/>${lamp}</stack>`;

  test('leaves what else is touched alone: it knows where that is, counted from its own corner', async () => {
    const { tile, again } = await tileWith('light', above, { box: [100, 50, 240, 160], places: [[112, 62, 52, 48], [112, 114, 84, 84]] });
    const dial = part<MhDial>(tile, 'mh-dial');
    expect(dial.room).toEqual({ side: 84, taken: [{ left: 0, top: -52, width: 52, height: 48 }] });
    // in the middle of a place that is not square
    laid.places = [[112, 62, 52, 48], [112, 114, 104, 84]];
    await again();
    expect([part<MhDial>(tile, 'mh-dial') === dial, dial.room]).toEqual([true, { side: 84, taken: [{ left: -10, top: -52, width: 52, height: 48 }] }]);
  });

  test('of another dial only its own square, and nothing of what is far off or was left out', async () => {
    const { tile, again } = await tileWith('light', `<row><dial of="dim"/><dial of="dim"/><toggle/></row>`, { box: [100, 50, 400, 160], places: [[112, 62, 72, 72], [188, 62, 92, 72], [440, 150, 52, 48]] });
    const [one, other] = all<MhDial>(tile, 'mh-dial') as [MhDial, MhDial];
    expect([one.room, other.room]).toEqual([{ side: 72, taken: [{ left: 86, top: 0, width: 72, height: 72 }] }, { side: 72, taken: [{ left: -86, top: 0, width: 72, height: 72 }] }]);
    laid.places = [[112, 62, 72, 72], [188, 62, 40, 40], [440, 150, 52, 48]];
    await again();
    expect([tile.controls.fell.length, one.room]).toEqual([1, null]);
  });

  test('alone it has all the room there is', async () => {
    const { tile } = await tileWith('light', lamp);
    expect(part<MhDial>(tile, 'mh-dial').room).toBeNull();
  });
});

describe('when it is measured', () => {
  test('after a drawing in the next picture and when something gets another size; not picture after picture', async () => {
    const { tile, again } = await tileWith('light', `<stack><text>{dim}</text>${lamp}</stack>`);
    const before = measured;
    expect(frames).toEqual([]);
    await again();
    expect([measured, frames.length]).toEqual([before + 1, 0]);
    const [own] = observers.filter(({ off }) => !off);
    expect(observers.length).toBe(1);
    // whatever can push a place aside is watched, not the place alone
    const names = [...own!.seen].map((one) => one.className.split(' ').slice(0, 2).join(' '));
    expect(names).toEqual(expect.arrayContaining(['laid', 'block stack', 'block text', 'block dial', 'strip']));
    laid.places = [[112, 70, 84, 84]];
    own!.tell();
    expect([measured, laidOn(tile)[0]!.style.transform]).toEqual([before + 2, 'translate(12px, 20px)']);
  });

  test('all that were drawn together are read before one of them is laid', async () => {
    const [one, other] = [await tileWith('light', lamp), await tileWith('light', lamp)];
    const order: string[] = [];
    const watch = (own: Laid, name: string): void => {
      const { style } = laidOn(own.tile)[0]!;
      const set = style.setProperty.bind(style);
      vi.spyOn(style, 'setProperty').mockImplementation((...all) => { order.push(`lay ${name}`); set(...all); });
    };
    watch(one, 'one');
    watch(other, 'other');
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      if (this.classList.contains('strip')) order.push('read');
      const place = this.classList.contains('laid') ? [100, 50, 240, 112] : [130, 60, 84, 84];
      return { left: place[0], top: place[1], width: place[2], height: place[3] } as DOMRect;
    });
    one.tile.requestUpdate();
    other.tile.requestUpdate();
    await other.tile.updateComplete;
    await picture(one.tile);
    const [first, last] = [order.findIndex((what) => what.startsWith('lay')), order.lastIndexOf('read')];
    expect(order.filter((what) => what === 'read')).toHaveLength(2);
    expect(first).toBeGreaterThan(last);
    expect(new Set(order.slice(first))).toEqual(new Set(['lay one', 'lay other']));
  });

  test('all that get another size together are read before one of them is laid as well', async () => {
    const tiles = [await tileWith('light', lamp), await tileWith('light', lamp)];
    const order: string[] = [];
    for (const { tile } of tiles) {
      const { style } = laidOn(tile)[0]!;
      const set = style.setProperty.bind(style);
      vi.spyOn(style, 'setProperty').mockImplementation((...all) => { order.push('lay'); set(...all); });
    }
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      if (this.classList.contains('strip')) order.push('read');
      const place = this.classList.contains('laid') ? [100, 50, 240, 112] : [130, 60, 84, 84];
      return { left: place[0], top: place[1], width: place[2], height: place[3] } as DOMRect;
    });
    for (const { tell: told } of observers.filter(({ off }) => !off)) told();
    expect([order.indexOf('lay'), order.filter((what) => what === 'read').length, order.lastIndexOf('read')]).toEqual([2, 2, 1]);
  });

  test('one that goes leaves the others watched', async () => {
    const [one, other] = [await tileWith('light', lamp), await tileWith('light', lamp)];
    one.tile.remove();
    laid.places = [[112, 70, 84, 84]];
    for (const { tell: told } of observers.filter(({ off }) => !off)) told();
    expect([laidOn(one.tile)[0]!.style.transform, laidOn(other.tile)[0]!.style.transform]).toEqual(['translate(12px, 12px)', 'translate(12px, 20px)']);
  });

  test('where nothing moved nothing is laid again, and the tile is not drawn for it', async () => {
    const { tile, again } = await tileWith('light', lamp);
    const { style } = laidOn(tile)[0]!;
    const set = vi.spyOn(style, 'setProperty');
    const { draws } = tile;
    await again();
    for (const { tell: told } of observers) told();
    await tile.updateComplete;
    expect([set.mock.calls, tile.draws]).toEqual([[], draws + 1]);
  });

  test('off the page and on a tile without the template nothing is watched any more; back on it, it is', async () => {
    const { tile } = await tileWith('light', lamp);
    const live = (): number => observers.filter(({ off, seen: watched }) => !off && watched.size > 0).length;
    expect(live()).toBe(1);
    tile.remove();
    expect(live()).toBe(0);
    document.body.append(tile);
    await picture(tile);
    expect(live()).toBe(1);
    tile.plain = true;
    await picture(tile);
    expect([live(), tile.controls.fell]).toEqual([0, []]);
    tile.plain = false;
    await picture(tile);
    expect([live(), laidOn(tile)[0]!.style.visibility]).toEqual([1, 'inherit']);
  });

  test('a finger that turns it keeps it where it is; once lifted it goes to its place', async () => {
    const { tile, again, store, flush } = await tileWith('light', `<row>${lamp}<text>{dim}</text></row>`);
    const dial = part<MhDial>(tile, 'mh-dial');
    const knob = inShadow(dial, '.knob');
    press(knob, 'pointerdown');
    await dial.updateComplete;
    expect(dial.dragging).toBe(true);
    const held = dial.held;
    laid.places = [[150, 62, 84, 84]];
    store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'dim', value: 0.1, at: '2026-11-24T19:08:00Z' });
    flush();
    await again();
    expect([part<MhDial>(tile, 'mh-dial') === dial, dial.dragging, dial.held, laidOn(tile)[0]!.style.transform]).toEqual([true, true, held, 'translate(12px, 12px)']);
    press(knob, 'pointerup');
    await picture(tile);
    expect([dial.dragging, laidOn(tile)[0]!.style.transform]).toEqual([false, 'translate(50px, 12px)']);
  });
});

describe('own CSS that moves a block', () => {
  /** What moves now, by the class of the block it is of. */
  let motions: Record<string, { ends: number; at?: number; state?: string; what?: string }[]> = {};
  beforeEach(() => {
    motions = {};
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value(this: Element) {
      return Object.entries(motions).filter(([name]) => this.classList.contains(name)).flatMap(([, own]) => own).map(({ ends, at = 0, state = 'running', what = 'transform' }) => ({
        playState: state, currentTime: at, effect: { getComputedTiming: () => ({ endTime: ends }), getKeyframes: () => [{ offset: 0, computedOffset: 0, easing: 'linear', composite: 'auto', [what]: 'x' }, { offset: 1, [what]: 'y' }] },
      }));
    } });
  });
  afterEach(() => { Reflect.deleteProperty(Element.prototype, 'getAnimations'); });
  const ends = (tile: TestTile, type: string, name = 'dial'): void => { inside(inside(tile, 'mh-template-face'), `.${name}`).dispatchEvent(new Event(type, { bubbles: true })); };
  const SMALL: Place = [130, 80, 16, 16];

  test.each(['animationend', 'animationcancel', 'transitionend', 'transitioncancel'])('nothing is laid over it, nor left out, until it is where it stays: %s', async (type) => {
    motions = { dial: [{ ends: 700 }] };
    const { tile } = await tileWith('light', lamp, { places: [SMALL] });
    expect([laidOn(tile)[0]!.style.visibility, laidOn(tile)[0]!.style.transform, tile.controls.fell, seen(placesOf(tile)[0]!)]).toEqual(['', '', [], true]);
    motions = {};
    laid.places = [DIAL];
    ends(tile, type);
    expect(frames.length).toBe(1);
    await picture(tile);
    expect([laidOn(tile)[0]!.style.visibility, laidOn(tile)[0]!.style.transform]).toEqual(['inherit', 'translate(12px, 12px)']);
  });

  test('also when what it is in moves; what stands still is there meanwhile, and one that was laid stays where it was', async () => {
    const { tile, again } = await tileWith('light', `<row><toggle/><stack>${lamp}</stack></row>`, { box: [100, 50, 400, 160], places: [[112, 62, 52, 48], [200, 62, 84, 84]] });
    motions = { stack: [{ ends: 700 }] };
    laid.places = [[112, 70, 52, 48], [120, 62, 20, 20]];
    await again();
    expect([laidOn(tile).map(({ style }) => style.transform), laidOn(tile).map(seen), tile.controls.fell]).toEqual([['translate(12px, 20px)', 'translate(100px, 12px)'], [true, true], []]);
    motions = {};
    ends(tile, 'transitionend', 'stack');
    await picture(tile);
    expect(tile.controls.fell.map(({ why }) => why)).toEqual(['small']);
    // left out it stays that while it moves again
    motions = { stack: [{ ends: 700 }] };
    laid.places = [[112, 70, 52, 48], [200, 62, 84, 84]];
    await again();
    expect([tile.controls.fell.map(({ why }) => why), laidOn(tile).map(seen)]).toEqual([['small'], [true, false]]);
    motions = {};
    ends(tile, 'transitionend', 'stack');
    await picture(tile);
    expect([tile.controls.fell, laidOn(tile).map(seen)]).toEqual([[], [true, true]]);
  });

  test.each<[string, (typeof motions)[string][number]]>([
    ['never ends', { ends: Infinity }], ['goes on for long', { ends: 60_000 }], ['is held', { ends: 700, state: 'paused' }], ['is over', { ends: 700, state: 'finished' }],
    ['only has other colours', { ends: 700, what: 'backgroundColor' }], ['only fades', { ends: 700, what: 'opacity' }],
  ])('what %s is not waited for', async (_, motion) => {
    motions = { dial: [motion] };
    const { tile } = await tileWith('light', lamp);
    expect([laidOn(tile)[0]!.style.visibility, laidOn(tile)[0]!.style.transform]).toEqual(['inherit', 'translate(12px, 12px)']);
  });

  test('the last bit of what goes on for long is waited for; and what ends in a block, such as how full a bar is, is not looked at', async () => {
    motions = { dial: [{ ends: 60_000, at: 59_000 }] };
    const { tile } = await tileWith('light', `<stack>${lamp}<bar of="dim"/></stack>`);
    expect(laidOn(tile)[0]!.style.visibility).toBe('');
    inside(inside(tile, 'mh-template-face'), '.bar > i').dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(frames).toEqual([]);
  });

  test('choices that move do not become one button for that', async () => {
    motions = { stack: [{ ends: 700 }] };
    const { tile } = await tileWith('climate', '<stack><buttons of="thermostat_mode"/></stack>', { device: heating.tenths, places: [[112, 62, 140, 48]] });
    const meanwhile = [all(tile, 'mh-choice-group').length, all(tile, '.pick').length];
    motions = {};
    ends(tile, 'animationend', 'stack');
    await picture(tile);
    expect([meanwhile, all(tile, '.pick').length]).toEqual([[1, 0], 1]);
  });

  test('off the page nothing is heard any more', async () => {
    const { tile } = await tileWith('light', lamp);
    tile.remove();
    ends(tile, 'animationend');
    expect(frames).toEqual([]);
    document.body.append(tile);
    await picture(tile);
    ends(tile, 'animationend');
    expect(frames.length).toBe(1);
  });
});

describe('a place where nothing can be touched', () => {
  const box = { left: 0, top: 0, width: 240, height: 112 };
  const at = ([left, top, width, height]: Place) => ({ left, top, width, height });
  const why = (own: Place, { strip = null, others = [] }: { strip?: Place | null; others?: Place[] } = {}): string | undefined =>
    judge(box, new Map([...others, own].map((place, i) => [`${i}`, at(place)])), strip && at(strip), 48).get(`${others.length}`);

  test.each<[string, Place, string | undefined, Parameters<typeof why>[1]?]>([
    ['one that fits', [12, 12, 84, 84], undefined],
    ['as small as a finger is wide', [12, 12, 48, 48], undefined],
    ['smaller than that', [12, 12, 47, 84], 'small'],
    ['of no size', [12, 12, 0, 0], 'small'],
    ['past the bottom', [12, 40, 84, 84], 'outside'],
    ['past the left', [-1, 12, 84, 84], 'outside'],
    ['a rounding past it', [156, 48.4, 84, 64], undefined],
    ['under the button of the tile', [150, 12, 84, 84], 'corner'],
    ['against that corner', [108, 12, 84, 84], undefined],
    ['under that corner', [180, 48, 48, 48], undefined],
    ['over what the tile says itself', [12, 40, 84, 60], 'over-state', { strip: [10, 90, 80, 16] }],
    ['beside that', [100, 40, 84, 60], undefined, { strip: [10, 90, 80, 16] }],
    ['over another one', [60, 12, 84, 84], 'over-control', { others: [[12, 12, 60, 60]] }],
    ['over one that is gone itself', [60, 12, 84, 84], undefined, { others: [[12, 12, 60, 30]] }],
  ])('%s', (_, place, expected, more = {}) => expect(why(place, more)).toBe(expected));

  test('takes that block away, with what is in it, and leaves the rest; it is told which and why', async () => {
    const { tile, again } = await tileWith('light', `<row>${lamp}<name/><toggle/></row>`, { places: [[112, 62, 84, 84], [285, 60, 52, 48]] });
    const [dial, toggle] = placesOf(tile) as [HTMLElement, HTMLElement];
    expect(tile.controls.fell).toEqual([{ key: toggle.dataset['control'], why: 'corner' }]);
    expect([seen(dial), seen(toggle)]).toEqual([true, false]);
    expect(laidOn(tile).map(seen)).toEqual([true, false]);
    // own CSS from outside the face does not bring it back
    expect(toggle.style.getPropertyPriority('visibility')).toBe('important');
    // with room for it, it is there again
    laid.places = [[112, 62, 84, 84], [220, 110, 52, 48]];
    laid.box = [100, 50, 240, 160];
    await again();
    expect([tile.controls.fell, laidOn(tile).map(seen), seen(toggle), toggle.getAttribute('style')]).toEqual([[], [true, true], true, null]);
  });

  test('what is told of it draws the tile once, and stays the same as long as it is', async () => {
    const { tile } = await tileWith('light', lamp, { places: [[112, 62, 40, 40]] });
    const { fell } = tile.controls;
    expect([fell.map(({ why: own }) => own), tile.draws, frames.length]).toEqual([['small'], 2, 1]);
    await picture(tile);
    expect([tile.controls.fell === fell, tile.draws, frames.length]).toEqual([true, 2, 0]);
  });

  test('a block that is no place of a control any more is seen again', async () => {
    const { tile, again } = await tileWith('light', `<row>${lamp}</row>`, { places: [[112, 62, 40, 40]] });
    const [own] = placesOf(tile);
    expect(seen(own!)).toBe(false);
    await again('<row><stack><icon/></stack></row>');
    expect([...inside(tile, 'mh-template-face').shadowRoot!.querySelectorAll<HTMLElement>('.block')].map(seen)).toEqual([true, true, true]);
    expect(tile.controls.fell).toEqual([]);
  });

  test('whoever shows the tile hears it when that becomes something else, and nobody around it does', async () => {
    const { tile, again } = await tileWith('light', lamp, { places: [[112, 62, 84, 84]] });
    const told = record<{ fell: { why: string }[] }>(tile, 'template-fell');
    const around = record(document, 'template-fell');
    await again();
    expect(told).toEqual([]);
    laid.places = [[112, 62, 40, 40]];
    await again();
    expect(told.map(({ fell }) => fell.map(({ why: own }) => own))).toEqual([['small']]);
    // without anything to set on it there is nothing left to say
    await again('<icon/>');
    expect([told.length, told.at(-1), around]).toEqual([2, { fell: [] }, []]);
  });

  test('the real state lies over it: what would lie under that goes', async () => {
    const { tile } = await tileWith('guard', '<buttons/>', { device: guards.lock, places: [[112, 100, 216, 48]], strip: [110, 130, 90, 24] });
    expect(tile.controls.fell.map(({ why: own }) => own)).toEqual(['over-state']);
  });
});

describe('turning and sliding', () => {
  test.each(['dial', 'slider'] as const)('a %s sends what the tile of the device sends', async (kind) => {
    const laidDown = await tileWith('light', `<${kind} of="dim"/>`, { places: [kind === 'dial' ? DIAL : SIDE] });
    const own = part<MhDial | MhSlider>(laidDown.tile, `mh-${kind}`);
    expect([own.fraction, own.step, own.label, own.valueText, own.dimmed]).toEqual([0.6, 0.01, 'Helderheid Leeslamp', '60%', false]);
    tell(own, 'slide', 0.704);
    tell(own, 'commit', 0.8);
    expect(asked(laidDown)).toEqual([['slide', 'lamp', 'dim', 0.7, false], ['slide', 'lamp', 'dim', 0.8, true]]);
  });

  test('when nothing came of it, it goes back to where the device is', async () => {
    const { tile } = await tileWith('light', lamp);
    const dial = part<MhDial>(tile, 'mh-dial');
    dial.fraction = 0.9;
    tell(dial, 'commit', 0.9);
    await picture(tile);
    expect(dial.fraction).toBe(0.6);
  });

  test('of an awning the other way round, and a motor is told once, where it is let go', async () => {
    const { awning } = covers;
    const laidDown = await tileWith('cover', '<slider/>', { device: awning, values: { windowcoverings_set: 0.25 }, places: [SIDE] });
    const slider = part<MhSlider>(laidDown.tile, 'mh-slider');
    expect(slider.fraction).toBe(0.75);
    tell(slider, 'slide', 0.9);
    tell(slider, 'commit', 1);
    expect(asked(laidDown)).toEqual([['slide', awning.id, 'windowcoverings_set', 0, true]]);
  });

  test('in the steps of the device, so that a key always moves it', async () => {
    const laidDown = await tileWith('climate', '<slider/>', { places: [SIDE] });
    const { range } = laidDown.tile.drawn!.controls[0]!;
    expect(part<MhSlider>(laidDown.tile, 'mh-slider').step).toBeCloseTo((range!.step ?? 0) / (range!.max - range!.min));
  });

  test('a dial has the colour of its block and of a tile that is on, one that is off is faded', async () => {
    const { tile } = await tileWith('light', '<dial of="dim" size="s" colour="tertiary"/>');
    const dial = part<MhDial>(tile, 'mh-dial');
    expect([dial.colour, dial.size, dial.on, dial.dimmed]).toEqual(['tertiary', 's', true, false]);
    const off = await tileWith('light', lamp, { values: { onoff: false } });
    const other = part<MhDial>(off.tile, 'mh-dial');
    expect([other.colour, other.on, other.dimmed]).toEqual(['auto', false, true]);
  });

  test('on a device that draws sparingly a dial and a slider stand at another value at once; elsewhere they go there', async () => {
    const { tile, again } = await tileWith('light', `<stack>${lamp}<slider of="dim"/></stack>`, { places: [[112, 62, 84, 84], [112, 100, 160, 48]] });
    const still = (): boolean[] => [part<MhDial>(tile, 'mh-dial'), part<MhSlider>(tile, 'mh-slider')].map((own) => own.hasAttribute('still'));
    expect(still()).toEqual([false, false]);
    const { box } = tile.ctx;
    tile.ctx = { ...tile.ctx, box: { ...box, calm: true } as NonNullable<typeof box> };
    await again();
    expect(still()).toEqual([true, true]);
    // the styles of both know it
    for (const own of [MhDial, MhSlider]) expect([own.styles].flat(3).map((sheet) => (sheet as { cssText: string }).cssText).join('')).toContain(':host([still])');
  });

  test('own CSS of the page reaches a slider by the names it has on a tile', async () => {
    const { tile } = await tileWith('light', '<slider of="dim"/>', { places: [SIDE] });
    expect(part(tile, 'mh-slider').getAttribute('exportparts')).toBe('slider, on, off');
  });
});

describe('switching', () => {
  const flick = async (laidDown: Laid): Promise<MhSwitch> => {
    const own = part<MhSwitch>(laidDown.tile, 'mh-switch');
    click(inShadow(own, '[role="switch"]'));
    await picture(laidDown.tile);
    return own;
  };
  const TOGGLE: Place = [112, 62, 52, 48];

  test('a lamp or a plug goes as with a tap on its tile, and shows what the device is', async () => {
    const laidDown = await tileWith('light', '<toggle/>', { places: [TOGGLE] });
    const own = await flick(laidDown);
    expect([own.label, own.checked]).toEqual([laidDown.tile.drawn!.controls[0]!.label, true]);
    expect(asked(laidDown)).toEqual([['toggle', laidDown.spec]]);
  });

  test('another value that is on or off', async () => {
    const laidDown = await tileWith('media', '<toggle of="volume_mute"/>', { places: [TOGGLE] });
    await flick(laidDown);
    expect(asked(laidDown)).toEqual([['setCapability', 'full', 'volume_mute', true]]);
  });

  test('a lamp that is only a brightness gets numbers, never a yes or a no', async () => {
    const [on, off] = [await tileWith('light', '<toggle/>', dimOnly(0.4)), await tileWith('light', '<toggle/>', dimOnly(10, { min: 10, max: 90 }))];
    await flick(on);
    expect(asked(on)).toEqual([['setCapability', 'dimonly', 'dim', 0]]);
    await flick(off);
    expect(asked(off)).toEqual([['setCapability', 'dimonly', 'dim', 90]]);
  });
});

describe('choosing', () => {
  const mode = (count: number): Device => deviceOf({ id: 'fanmode', name: 'Pomp', caps: [cap('pump_mode', { type: 'enum', setable: true, value: 'm1', options: Array.from({ length: count }, (_, i) => ({ id: `m${i}`, title: `Stand ${i}` })) })] });

  test('up to three stand beside each other, in the words of the dashboard', async () => {
    const laidDown = await tileWith('generic', '<buttons/>', { device: mode(3), places: [SIDE] });
    const group = part<MhChoiceGroup>(laidDown.tile, 'mh-choice-group');
    expect([group.options.map(({ label }) => label), group.value, group.label]).toEqual([['Stand 0', 'Stand 1', 'Stand 2'], 'm1', laidDown.tile.drawn!.controls[0]!.label]);
    click(inShadow(group, '[data-id="m2"]'));
    expect(asked(laidDown)).toEqual([['setCapability', 'fanmode', 'pump_mode', 'm2']]);
    // nothing came of it
    await picture(laidDown.tile);
    expect(group.value).toBe('m1');
  });

  test('a yes or a no goes as one', async () => {
    const laidDown = await tileWith('media', '<buttons of="volume_mute"/>', { places: [SIDE] });
    click(inShadow(part(laidDown.tile, 'mh-choice-group'), '[data-id="true"]'));
    expect(asked(laidDown)).toEqual([['setCapability', 'full', 'volume_mute', true]]);
  });

  test('more than three are one button with the choice of now, that opens a menu over the page', async () => {
    const laidDown = await tileWith('generic', '<buttons/>', { device: mode(5), places: [SIDE] });
    const { tile } = laidDown;
    const button = part<HTMLButtonElement>(tile, 'button');
    expect([button.textContent!.trim(), button.getAttribute('aria-haspopup'), button.getAttribute('aria-label')]).toEqual(['Stand 1', 'menu', `${tile.drawn!.controls[0]!.label} · Stand 1`]);
    const menus = record<{ anchor: HTMLElement; label: string; items: MenuItem[]; choose(id: string): void }>(tile, 'tile-menu');
    click(button);
    expect([menus.length, menus[0]!.anchor, menus[0]!.label]).toEqual([1, button, tile.drawn!.controls[0]!.label]);
    expect(menus[0]!.items).toEqual(Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, label: `Stand ${i}`, checked: i === 1 })));
    menus[0]!.choose('m1');
    expect(asked(laidDown)).toEqual([]);
    menus[0]!.choose('m4');
    expect(asked(laidDown)).toEqual([['setCapability', 'fanmode', 'pump_mode', 'm4']]);
    // the tile changed while the menu was open
    tile.drawn = null;
    await picture(tile);
    menus[0]!.choose('m3');
    expect(asked(laidDown)).toHaveLength(1);
  });

  test('where not each of them would be as wide as a finger, or a word would not be whole, they are one button too, until there is room', async () => {
    const { tile, again } = await tileWith('generic', '<buttons/>', { device: mode(3), places: [[112, 62, 155, 48]] });
    const shown = (): string[] => all(tile, 'mh-choice-group, mh-hold-button, button').map((one) => one.localName);
    const words = part<HTMLElement>(tile, '.words');
    expect([shown(), words.getAttribute('aria-hidden'), [...words.children].map((one) => one.textContent)]).toEqual([['button'], 'true', ['Stand 0', 'Stand 1', 'Stand 2']]);
    laid.places = [[112, 62, 156, 48]];
    await again();
    expect(shown()).toEqual(['mh-choice-group']);
    // other letters, without anything else that changes
    const [own] = observers.filter(({ off }) => !off);
    expect(own!.seen.has(words)).toBe(true);
    laid.word = 80;
    own!.tell();
    await picture(tile);
    expect(shown()).toEqual(['button']);
    // out of sight, each as wide as the widest and never narrower than a finger
    expect(templateControlStyles.cssText).toMatch(/\.laid \.words \{[^}]*position: absolute[^}]*visibility: hidden[^}]*min-width: calc\(var\(--target-min\) \+ var\(--control-gap\)\)/);
    const alarm = await tileWith('guard', '<buttons/>', { places: [SIDE] });
    expect(all(alarm.tile, 'button, mh-hold-button').map((one) => one.localName)).toEqual(['button']);
  });

  test('what is only pressed is a button, that can be pressed again', async () => {
    const laidDown = await tileWith('button', '<buttons of="button"/>', { places: [SIDE] });
    const own = part<MhHoldButton>(laidDown.tile, 'mh-hold-button');
    expect([own.guarded, own.text]).toEqual([false, laidDown.tile.drawn!.controls[0]!.options![0]!.label]);
    click(inShadow(own, 'button'));
    click(inShadow(own, 'button'));
    expect(asked(laidDown)).toEqual([['press', 'bell', 'button'], ['press', 'bell', 'button']]);
  });
});

describe('what is guarded', () => {
  /** Everything with a value that is never set with one tap, and what stands there for it. */
  const GUARDED: [string, TileKind, Device, string, CapabilityValue][] = [
    ['a lock that is locked', 'guard', guards.lock, 'locked', true],
    ['a lock that is not', 'guard', guards.lock, 'locked', false],
    ['a lock that does not say', 'guard', guards.lock, 'locked', null],
    ['a garage door', 'guard', guards.garage, 'garagedoor_closed', true],
    ['an alarm that is off', 'guard', guards.alarm, 'homealarm_state', 'disarmed'],
    ['an alarm that watches', 'guard', guards.alarm, 'homealarm_state', 'armed'],
    ['the lock of a car', 'car', guards.car, 'locked', true],
    ['the switch of an oven', 'cooking', cookers.oven, 'onoff', false],
  ];

  test.each(GUARDED)('%s: held, or asked first, and never done with a tap or a key', async (_, kind, device, id, value) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const laidDown = await tileWith(kind, `<buttons of="${id}"/>`, { device, values: { [id]: value }, places: [[112, 104, 216, 48]] });
    const { tile, spec } = laidDown;
    const [control] = tile.drawn!.controls as [DrawnControl];
    expect([control.guarded, tile.controls.fell]).toEqual([true, []]);
    const buttons = all<MhHoldButton>(tile, 'mh-hold-button');
    expect(all(tile, 'mh-switch, mh-slider, mh-dial, mh-choice-group, button')).toEqual([]);
    expect([buttons.length, buttons.every(({ guarded }) => guarded)]).toEqual([control.options!.length, true]);
    const questions = record<{ deviceId: string; capabilityId: string; value: CapabilityValue }>(tile, 'confirm-danger');
    for (const [at, own] of buttons.entries()) {
      const option = control.options![at]!;
      const now = option.id === control.chosen;
      const wanted = typeof device.capabilities[id]!.value === 'boolean' || device.capabilities[id]!.type === 'boolean' ? option.id === 'true' : option.id;
      questions.length = 0;
      const inner = inShadow(own, 'button');
      press(inner, 'pointerdown');
      press(inner, 'pointerup');
      click(inner);
      // a key and a screen reader give a click too
      inner.click();
      expect(asked(laidDown)).toEqual([]);
      expect(questions).toEqual(now ? [] : Array.from({ length: 2 }, () => ({ deviceId: (spec as { deviceId: string }).deviceId, capabilityId: id, value: wanted })));
      press(inner, 'pointerdown');
      vi.advanceTimersByTime(HOLD_GO_MS);
      expect(asked(laidDown)).toEqual(now ? [] : [['guard', device.id, id, wanted]]);
      laidDown.actions.guard.mockClear();
      press(inner, 'pointerup');
      vi.advanceTimersByTime(1000);
    }
  });

  test('there are the buttons, in the words, that the tile of the dashboard has', async () => {
    const { tile } = await tileWith('guard', '<buttons/>', { device: guards.lock, places: [SIDE] });
    const lock = part<MhHoldButton>(tile, 'mh-hold-button');
    expect([lock.text, lock.short, lock.label, lock.icon]).toEqual(['Houd vast om te ontgrendelen', 'Ontgrendelen', 'Voordeur ontgrendelen', 'lock_open']);
    const alarm = await tileWith('guard', '<buttons/>', { places: [SIDE] });
    expect(all<MhHoldButton>(alarm.tile, 'mh-hold-button').map(({ text, pressed, main }) => [text, pressed, main])).toEqual([['Uit', 'true', true], ['Deels', 'false', false], ['Aan', 'false', false]]);
  });

  test('from a menu it is asked first as well', async () => {
    const laidDown = await tileWith('guard', '<buttons/>', { places: [[112, 62, 100, 48]] });
    const { tile } = laidDown;
    const menus = record<{ choose(id: string): void }>(tile, 'tile-menu');
    const questions = record(tile, 'confirm-danger');
    click(part(tile, 'button'));
    for (const id of ['armed', 'partially_armed', 'disarmed']) menus[0]!.choose(id);
    expect([asked(laidDown), questions]).toEqual([[], ['armed', 'partially_armed'].map((value) => ({ deviceId: 'alarm', capabilityId: 'homealarm_state', value }))]);
  });

  test('while it was told something and did not answer, nothing more is told', async () => {
    const laidDown = await tileWith('guard', '<buttons/>', { device: guards.lock, places: [SIDE] });
    laidDown.busy.set('lock', { capabilityId: 'locked', value: false });
    await laidDown.again();
    expect(part<MhHoldButton>(laidDown.tile, 'mh-hold-button').busy).toBe(true);
    const alarm = await tileWith('guard', '<buttons/>', { places: [[112, 62, 100, 48]] });
    alarm.busy.set('alarm', { capabilityId: 'homealarm_state', value: 'armed' });
    await alarm.again();
    const menus = record(alarm.tile, 'tile-menu');
    const button = part<HTMLButtonElement>(alarm.tile, 'button');
    click(button);
    expect([button.getAttribute('aria-disabled'), menus]).toEqual(['true', []]);
  });
});

describe('what is done on a control is not done on the tile', () => {
  const EVERY: [string, TileKind, string, string][] = [
    ['dial', 'light', lamp, '.knob'], ['line of a dial', 'light', lamp, '.touch'], ['slider', 'light', '<slider of="dim"/>', '.slider'], ['switch', 'light', '<toggle/>', '[role="switch"]'],
    ['choice', 'media', '<buttons of="volume_mute"/>', '[role="radio"]'], ['button that is held', 'guard', '<buttons/>', 'button'],
  ];

  test.each(EVERY)('a %s keeps every touch, click and menu for itself, and a swipe over it goes nowhere', async (_, kind, blocks, selector) => {
    const { tile } = await tileWith(kind, blocks, { places: [SIDE] });
    const own = laidOn(tile)[0]!.querySelector('[data-control] *, mh-dial, mh-slider, mh-switch, mh-choice-group, mh-hold-button')!;
    const within = inShadow(own, selector);
    let path: EventTarget[] = [];
    tile.addEventListener('pointerdown', (event) => { path = event.composedPath(); }, true);
    for (const type of ['pointerdown', 'pointerup']) press(within, type, { pointerType: 'touch' });
    click(within);
    press(within, 'contextmenu', { pointerType: 'mouse' });
    expect(tile.taps).toEqual([]);
    expect(path.some((one) => one instanceof Element && one.hasAttribute('data-own-swipe'))).toBe(true);
  });

  test('beside a switch, on its place, a finger does nothing either; the middle of a dial is the tile', () => {
    const css = templateControlStyles.cssText;
    expect(css).toMatch(/\.laid \{[^}]*pointer-events: none/);
    expect(css).toMatch(/\.laid > \* \{[^}]*pointer-events: auto/);
    expect(css).toMatch(/\.laid > \.dial \{[^}]*pointer-events: none/);
  });

  test('what it tells itself does not leave the tile', async () => {
    const { tile } = await tileWith('light', `${lamp}<slider of="dim"/><toggle/>`, { places: [DIAL, [112, 150, 160, 48], [280, 110, 52, 48]], box: [100, 50, 240, 160] });
    const told = ['slide', 'commit', 'change', 'go', 'ask'].map((type) => record(tile, type));
    for (const name of ['mh-dial', 'mh-slider']) { tell(part(tile, name), 'slide', 0.2); tell(part(tile, name), 'commit', 0.3); }
    click(inShadow(part(tile, 'mh-switch'), '[role="switch"]'));
    expect(told).toEqual([[], [], [], [], []]);
  });
});

describe('what cannot be used now', () => {
  const BLOCKS: [string, TileKind, string, string][] = [
    ['dial', 'light', lamp, '.knob'], ['slider', 'light', '<slider of="dim"/>', '.slider'], ['switch', 'light', '<toggle/>', '[role="switch"]'],
    ['choice', 'media', '<buttons of="volume_mute"/>', '[data-id="true"]'], ['button', 'button', '<buttons of="button"/>', 'button'], ['button that is held', 'guard', '<buttons/>', 'button'],
  ];
  const PARTS = 'mh-dial, mh-slider, mh-switch, mh-choice-group, mh-hold-button';

  test.each(BLOCKS)('a %s on a device that may only look is off, and says why when it is touched', async (_, kind, blocks, selector) => {
    const laidDown = await tileWith(kind, blocks, { places: [SIDE], status: { canControl: false } });
    const own = all<MhDial>(laidDown.tile, PARTS)[0]!;
    expect([own.disabled, layer(laidDown.tile).hasAttribute('inert')]).toEqual([true, false]);
    const questions = record(laidDown.tile, 'confirm-danger');
    click(inShadow(own, selector));
    // the way that never leads to something dangerous: here it only tells why not
    const [control] = laidDown.tile.drawn!.controls;
    expect(asked(laidDown)).toEqual([['setCapability', control!.deviceId, control!.capabilityId, laidDown.store.getDevice(control!.deviceId)!.capabilities[control!.capabilityId]!.value]]);
    expect([questions, laidDown.tile.taps]).toEqual([[], []]);
  });

  test('nothing is sent for what tells something all the same', async () => {
    const { tile, ...laidDown } = await tileWith('light', `${lamp}<toggle/>`, { places: [DIAL, [220, 110, 52, 48]], box: [100, 50, 240, 160], status: { canControl: false } });
    tell(part(tile, 'mh-dial'), 'slide', 0.2);
    tell(part(tile, 'mh-dial'), 'commit', 0.2);
    part(tile, 'mh-switch').dispatchEvent(new CustomEvent('change', { detail: { checked: false }, bubbles: true, composed: true }));
    expect(asked({ tile, ...laidDown })).toEqual([]);
  });

  test('while the dashboard is arranged they look as they are, and every touch is for the tile', async () => {
    const laidDown = await tileWith('light', `${lamp}<toggle/>`, { places: [DIAL, [220, 110, 52, 48]], box: [100, 50, 240, 160], editing: true });
    const { tile } = laidDown;
    expect([layer(tile).hasAttribute('inert'), part<MhDial>(tile, 'mh-dial').disabled, part<MhSwitch>(tile, 'mh-switch').disabled]).toEqual([true, false, false]);
    tell(part(tile, 'mh-dial'), 'commit', 0.2);
    click(inShadow(part(tile, 'mh-switch'), '[role="switch"]'));
    expect(asked(laidDown)).toEqual([]);
  });

  test('of a device that does not answer they are off and out of the way: a tap tells more, as on every tile', async () => {
    const away = structuredClone(tileOf('light').device!);
    away.available = false;
    const { tile } = await tileWith('light', lamp, { device: away });
    expect([layer(tile).hasAttribute('inert'), part<MhDial>(tile, 'mh-dial').disabled]).toEqual([true, true]);
  });

  test('the button of a menu says why too, and opens nothing', async () => {
    const laidDown = await tileWith('guard', '<buttons/>', { places: [[112, 62, 100, 48]], status: { canControl: false } });
    const menus = record(laidDown.tile, 'tile-menu');
    const button = part<HTMLButtonElement>(laidDown.tile, 'button');
    click(button);
    expect([button.getAttribute('aria-disabled'), menus, asked(laidDown)]).toEqual(['true', [], [['setCapability', 'alarm', 'homealarm_state', 'disarmed']]]);
  });
});

test('Tab goes over the controls in the order they are read, and no key on them reaches the tile', async () => {
  const { tile } = await tileWith('light', `<row>${lamp}<stack><slider of="dim"/><toggle/></stack></row>`, { places: [DIAL, [112, 150, 160, 48], [280, 110, 52, 48]], box: [100, 50, 240, 160] });
  const stops = all(tile, 'mh-dial, mh-slider, mh-switch').flatMap((own) => [...own.shadowRoot!.querySelectorAll('[tabindex="0"]')].map((stop) => stop.getAttribute('role')));
  expect(stops).toEqual(['slider', 'slider', 'switch']);
  const keys: string[] = [];
  inside(tile, '.tile').querySelector('[role="button"]')!.addEventListener('keydown', () => keys.push('tile'));
  key(inShadow(part(tile, 'mh-switch'), '[role="switch"]'), ' ');
  expect(keys).toEqual([]);
});

test('it draws nothing when there is no face', () => {
  const host = document.createElement('test-template-tile') as TestTile;
  const { ctx } = fakeContext([]);
  expect(host.controls.render({ ctx, spec: {} as never, view: {} as never, drawn: null, editing: false })).toBe(nothing);
});
