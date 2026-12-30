import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import { isDeviceTile, type Section } from '../../dashboard/types';
import { fitOf, holds, liesOnSide, roomAt, toScreen, toUnits, type Fit, type Rect, type Sight, type Size, type Spot2 } from '../../plan/geometry';
import { nextPoint, readingOrder, type KeyPoint } from '../../plan/keys';
import { insideOf, linesOn, wholeOf } from '../../plan/inside';
import { bundlesOf, edgeLabels, placeAlarms, placeNames, slideLabels, type AlarmPlace, type Bundle, type Edge, type PlacedPoint } from '../../plan/place';
import { PLAN_LIMITS, type PlanFloor, type PlanPoint } from '../../plan/types';
import type { Mode } from '../../theme/types';
import type { UiContext } from '../app/context';
import { alarmMarks, floorName, PlanModel, shownFloor, type AlarmMark, type PlanAlarm, type PointView, type RoomView, type WayView } from '../model/plan-view';
import { PLAN_PARTS } from '../part-names';
import type { MhMenu } from '../parts/menu';
import type { AlarmEdge, MhPlanAlarms } from '../parts/plan-alarms';
import { groundOf, type MhPlanDrawing } from '../parts/plan-drawing';
import { openRoom, type MhPlanPlace, type MhPlanPoint } from '../parts/plan-point';
import { PlanZoom, zoomButtons, zoomStyles, type PlanMoves } from '../parts/plan-zoom';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import '../parts/button';
import '../parts/menu';
import '../parts/plan-alarms';
import '../parts/plan-drawing';
import '../parts/plan-point';

const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
/** Zoomed in as far as it goes. */
const CLOSEST: Sight = { ...WHOLE, zoom: PLAN_LIMITS.zoom };
const TARGET = themePixels('target-min');
/** What is less than this apart in height is read as one line. */
const LINE = TARGET / 2;
/** What stays free around a name and a label. */
const GAP = themePixels('space-4');
/** What the buttons to zoom take, with what is free beside and above them: under each other beside a plan, with what is said of them, or in a row below it. */
const ZOOMS: Size = { w: 2 * TARGET + themePixels('space-12'), h: TARGET + themePixels('space-12') };
/** A plan that would become smaller than this share of its height stays as high as it is: then it is too small to touch. */
const MUCH = 0.8;
/** The red mark of an alarm, with its ring. */
const MARK = themePixels('plan-alarm-mark') + 2 * themePixels('plan-alarm-ring');

/** The keys that go from one thing on the plan to another. */
const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'] as const;
type Key = (typeof KEYS)[number];
const isKey = (key: string): key is Key => (KEYS as readonly string[]).includes(key);

const NONE: ReadonlySet<string> = new Set();
const NO_MARKS: readonly AlarmMark[] = [];
const NO_EDGES: readonly AlarmEdge[] = [];

/** What of the labels stands below the drawing while the alarms with these marks go on: `most` is the most so far, and `held` says that they came back there. */
interface Under { of: string; below: number; most: number; held: boolean }

/** Where everything is that had to look for a place, once it was known how large it is. */
interface Places {
  /** Of points, rooms and stairs, by their id. */
  names: ReadonlyMap<string, Rect>;
  /** Of the words of a real state and of the pills with a value, by the id of their point. */
  words: ReadonlyMap<string, Rect>; pills: ReadonlyMap<string, Rect>;
  alarms: readonly AlarmPlace[]; edges: ReadonlyMap<Edge, number>;
  under: Under;
}
const UNWRITTEN: ReadonlyMap<string, string> = new Map();
const NOWHERE: Places = { names: new Map(), words: new Map(), pills: new Map(), alarms: [], edges: new Map(), under: { of: '', below: 0, most: 0, held: false } };

/** Everything there is to be seen of a floor, as it stands on the screen now. */
interface Seen {
  floor: PlanFloor; fit: Fit | null; points: readonly PointView[]; rooms: readonly RoomView[]; ways: readonly WayView[]; alarms: readonly PlanAlarm[];
  sight: Sight; marks: readonly AlarmMark[]; edges: readonly AlarmEdge[]; bundles: readonly ShownBundle[]; bundled: ReadonlySet<string>;
}
/** `tight`: no zoom takes it apart. */
interface ShownBundle extends Bundle { id: string; points: readonly PointView[]; tight: boolean }
/** Something on the drawing. `at`: where it is on the whole plan; `reached`: the arrows come to it. */
interface Thing extends KeyPoint { reached: boolean; draw: () => TemplateResult }

const rectOf = (all: readonly Spot2[]): Rect => {
  const [x, y] = [Math.min(...all.map((one) => one.x)), Math.min(...all.map((one) => one.y))];
  return { x, y, w: Math.max(...all.map((one) => one.x)) - x, h: Math.max(...all.map((one) => one.y)) - y };
};
const squareOn = ({ x, y }: Spot2, size: number): Rect => ({ x: x - size / 2, y: y - size / 2, w: size, h: size });
/** Large enough for a finger. */
const touchOf = ({ x, y, w, h }: Rect): Rect => {
  const [wide, high] = [Math.max(w, TARGET), Math.max(h, TARGET)];
  return { x: x + (w - wide) / 2, y: y + (h - high) / 2, w: wide, h: high };
};
/** Nothing stands on its plan, and nothing did. */
const isBare = ({ plan }: Pick<Section, 'plan'>): boolean => !!plan && plan.gone.length === 0 && Object.values(plan.spots).every((spots) => spots.length === 0);
const boxOf = (fit: Fit): Rect => ({ x: 0, y: 0, ...fit.box });
const nothingHasFocus = (): boolean => document.activeElement === null || document.activeElement === document.body;

/**
 * The floor plan of a section: its drawing, what can be touched on that, the alarms in a layer over it, and the buttons to
 * zoom. It finds the places for all names and labels, and goes over everything with the keys as one stop. Whose floor is
 * shown says who holds it: another one is only asked for, with `plan-floor` { id }, so nothing here changes it by itself.
 * Reports `plan-sight` when other alarms are in sight, and `open-plan` { sectionId } to draw on it. While its menu is open
 * it says so with `toggle` { open }, as the menu of a section does.
 */
export class MhPlanSection extends LitElement {
  static override properties = {
    section: { attribute: false },
    ctx: { attribute: false },
    name: { type: String },
    floor: { type: String },
    mode: { type: String },
    editing: { type: Boolean },
    still: { type: Boolean },
    phone: { type: Boolean, reflect: true },
    overPhoto: { type: Boolean, attribute: 'over-photo', reflect: true },
    onPage: { type: Boolean },
    panel: { type: Boolean },
    canPlan: { type: Boolean },
    space: { state: true },
    places: { state: true },
    stop: { state: true },
    menu: { state: true },
    written: { state: true },
    inView: { state: true },
  };

  declare section: Section | null;
  declare ctx: UiContext | null;
  /** What its section is called. */
  declare name: string;
  /** The floor that is shown; the first when it is not there. */
  declare floor: string;
  declare mode: Mode;
  declare editing: boolean;
  /** Nobody sees it, such as under the rest screen: nothing moves, and its photo is let go of. */
  declare still: boolean;
  /** On a phone a long plan lies on its side, and the buttons to zoom are always there. */
  declare phone: boolean;
  /** A photo lies behind the section that is seen well (`overPhoto`): what stands straight on it brings a small ground. */
  declare overPhoto: boolean;
  /** It stands on the page with the bar with the dashboards below that, and not in a window or as a panel. */
  declare onPage: boolean;
  /** It is the whole of a dashboard: what is left under it is kept free for the buttons to zoom. */
  declare panel: boolean;
  /** Who is here can open the plan to draw on it. */
  declare canPlan: boolean;
  /** The room there is for it, whether the screen is upright, and how far it is from its top to the end of what is seen of the page. */
  private declare space: Size & { upright: boolean; seen: number };
  private declare places: Places;
  /** What the Tab key comes to: where the keyboard was last. */
  private declare stop: string | null;
  /** The bundle whose menu is open. */
  private declare menu: string | null;
  /** What the texts of somebody's own say, as the drawing has them, by the id of their point. */
  private declare written: ReadonlyMap<string, string>;
  private declare inView: boolean;

  private readonly model = new PlanModel();
  private readonly zoom = new PlanZoom(this, {
    fit: () => this.fit,
    slid: () => { for (const point of this.points) point.slid(); },
    settled: () => { this.going = false; this.placedFor = []; },
    moves: () => this.moves(),
  });
  /** What was made last of what, by its name. */
  private readonly made = new Map<string, { of: readonly unknown[]; is: unknown }>();
  /** The floor that is shown, and how it stands in its box. */
  private shown: PlanFloor | null = null;
  private fit: Fit | null = null;
  /** The buttons to zoom stand beside it. */
  private aside = false;
  private seen: Seen | null = null;
  /** The floor that was shown before; null until there was another one. */
  private last: string | null = null;
  /** What the places were looked for, and the last time that it was begun; null when it is done. */
  private placedFor: readonly unknown[] = [];
  private looking: object | null = null;
  /** How large everything in letters was then; null as long as that has yet to be read. */
  private measured: ReadonlyMap<string, Size> | null = null;
  /** The plan is hidden: nothing has a size, so nothing can be looked for. */
  private hides = false;
  /** So far above a red mark reaches the icon of a real state: kept free also while its words stand there in place of that. */
  private over = 0;
  /** The plan is on its way to where it was asked to be. */
  private going = false;
  /** What gets the keyboard once everything lies still, and what had it when it was drawn anew. */
  private goal: string | null = null;
  private held: string | null = null;
  /** What was in a bundle the last time that everything lay still. */
  private stood: ReadonlySet<string> = NONE;
  /** The tile whose menu was asked for last, and by what: its point, or the bundle that it was chosen from. */
  private asked: { tileId: string; id: string } | null = null;
  /** The alarms in sight that were told of. */
  private told = '';
  private sizes: ResizeObserver | null = null;
  private view: IntersectionObserver | null = null;
  private listening: (() => void)[] = [];

  constructor() {
    super();
    this.section = null;
    this.ctx = null;
    this.name = '';
    this.floor = '';
    this.mode = 'light';
    this.editing = false;
    this.still = false;
    this.phone = false;
    this.overPhoto = false;
    this.onPage = false;
    this.panel = false;
    this.canPlan = false;
    this.space = { w: 0, h: 0, upright: false, seen: 0 };
    this.places = NOWHERE;
    this.stop = null;
    this.menu = null;
    this.written = UNWRITTEN;
    this.inView = true;
  }

  static override styles = [sharedStyles, zoomStyles, css`
    :host { --_height: var(--plan-height); position: relative; display: block; min-width: 0; }
    :host([phone]) { --_height: var(--plan-height-phone); }
    /* how much room there is, without taking any */
    .measure { position: absolute; inset: 0; overflow: clip; visibility: hidden; pointer-events: none; }
    .ruler { width: 100%; height: var(--_height); }
    .end { height: calc(var(--nav-bar-height) + env(safe-area-inset-bottom)); }

    /* nothing here cuts off: the labels of alarms can stand below the drawing, which keeps that free */
    .stage { position: relative; width: var(--_w); height: var(--_h); margin: 0 auto var(--_below, 0); -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    /* what is zoomed in goes no further than its edge; what stands on the edge of a whole plan is there whole */
    .window { --_out: min(var(--target-min) / 2, var(--_beside, var(--target-min))); position: absolute; inset: calc(var(--target-min) / -2) calc(var(--_out) * -1); overflow: clip; isolation: isolate; pointer-events: none; }
    .inner { position: absolute; inset: calc(var(--target-min) / 2) var(--_out); }
    .zoomed > .window { inset: 0; border-radius: var(--plan-radius); }
    .zoomed .inner { inset: 0; }
    .window.comes { animation: come var(--motion-effects); }
    @keyframes come { from { opacity: 0; } }
    /* a dot goes before the name or the value that it lies on */
    mh-plan-point, .bundle { z-index: var(--layer-box-hit); }
    mh-plan-place, .flat { z-index: var(--layer-box-inside); }
    :is(mh-plan-point, mh-plan-place):focus-within, .bundle:focus-visible { z-index: var(--layer-box-top); }
    /* in reach of a screen reader; for the eye there is the number */
    .bundled { opacity: 0; pointer-events: none; }
    .bundle {
      all: unset; box-sizing: border-box; position: absolute; left: var(--_x); top: var(--_y); z-index: var(--layer-box-hit); display: grid; place-items: center; width: var(--target-min); height: var(--target-min);
      translate: -50% -50%; cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent;
    }
    .bundle span {
      display: grid; place-items: center; min-width: var(--plan-icon); height: var(--plan-icon); border-radius: var(--shape-full); background: var(--c-primary-container); color: var(--c-on-primary-container);
      box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-room); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
    }
    .bundle:hover span { background: color-mix(in srgb, currentColor var(--state-hover), var(--c-primary-container)); }
    .bundle:focus-visible { outline: none; }
    .bundle:focus-visible span { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--plan-dot-edge) + var(--focus-offset)); }
    .anchor { position: absolute; left: var(--_x); top: calc(var(--_y) + var(--target-min) / 2 + var(--space-4)); z-index: var(--layer-menu); }

    .under, .empty { display: flex; align-items: center; justify-content: space-between; gap: var(--space-12); margin-top: var(--space-12); }
    .empty { justify-content: center; flex-wrap: wrap; }
    .under.aside { position: absolute; right: 0; bottom: 0; flex-direction: column; align-items: flex-end; width: calc(2 * var(--target-min)); margin: 0; text-align: end; overflow-wrap: anywhere; }
    .aside > .zooms { flex-direction: column; }
    p { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .zooms { flex: none; margin-left: auto; }
    :host([over-photo]) p:not(:empty), :host([over-photo]) .empty > mh-button { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    :host([over-photo]) p:not(:empty) { padding: var(--space-6) var(--space-12); border-radius: var(--shape-lg); }
    /* its letters halfway to those around it, as every coloured word on a pane has them */
    :host([over-photo]) .empty > mh-button { border-radius: var(--button-radius); --button-text-fg: var(--block-primary-fg); }
  `];

  // ----- on the page -----

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    // what changed while it was off the page
    if (this.hasUpdated) this.redraw();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.listening) stop();
    this.listening = [];
    this.sizes?.disconnect();
    this.sizes = null;
    this.watchView(false);
    for (const point of this.points) point.letGo();
  }

  /** Points do not hear by themselves what changes, but for what a gesture leads to. */
  private redraw(deviceId?: string): void {
    this.requestUpdate();
    for (const point of this.points) {
      const spec = point.view?.spec;
      if (deviceId === undefined || (spec && isDeviceTile(spec) && spec.deviceId === deviceId)) point.requestUpdate();
    }
  }

  private listen(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
    const { ctx, section } = this;
    if (!ctx || !section?.plan || !this.isConnected) return;
    const ids = new Set([
      ...section.tiles.flatMap((spec) => (isDeviceTile(spec) ? [spec.deviceId] : [])),
      ...section.plan.view.floors.flatMap(({ doors }) => doors.flatMap(({ contact }) => (contact ? [contact.deviceId] : []))),
    ]);
    this.listening = [
      ctx.store.subscribeStructure(() => { this.drawing?.askAgain(); this.redraw(); }),
      ...[...ids].map((id) => ctx.store.subscribeDevice(id, () => { this.redraw(id); })),
      ...(ctx.smart ? [ctx.smart.subscribe(() => { this.redraw(); })] : []),
    ];
  }

  /** How much room there is, once per size. While it is hidden there is none, and it keeps what it had. */
  private readonly measure = (): void => {
    const ruler = this.renderRoot.querySelector<HTMLElement>('.ruler');
    if (!ruler) return;
    const [w, h, upright] = [ruler.clientWidth, ruler.clientHeight, typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches];
    const { space, hides } = this;
    this.hides = w === 0 || h === 0;
    if (this.hides) return;
    if (w !== space.w || h !== space.h || upright !== space.upright) {
      const end = this.renderRoot.querySelector<HTMLElement>('.end')?.offsetHeight ?? 0;
      this.space = { w, h, upright, seen: window.innerHeight - end - GAP - ruler.getBoundingClientRect().top - window.scrollY };
    }
    // what came in the meantime has no place yet
    if (hides) { this.placedFor = []; this.requestUpdate(); }
  };

  /** Only something that moves by itself has to know whether it can be seen. */
  private watchView(on: boolean): void {
    if (on === (this.view !== null) || typeof IntersectionObserver !== 'function') return;
    this.view?.disconnect();
    this.view = null;
    this.inView = true;
    if (!on) return;
    this.view = new IntersectionObserver((entries) => { this.inView = entries.at(-1)?.isIntersecting ?? true; });
    this.view.observe(this);
  }

  // ----- what is there -----

  private get drawing(): MhPlanDrawing | null { return this.renderRoot?.querySelector<MhPlanDrawing>('mh-plan-drawing') ?? null; }
  private get layer(): MhPlanAlarms | null { return this.renderRoot?.querySelector<MhPlanAlarms>('mh-plan-alarms') ?? null; }
  private get stage(): HTMLElement | null { return this.renderRoot?.querySelector<HTMLElement>('.stage') ?? null; }
  private get points(): MhPlanPoint[] { return [...this.renderRoot?.querySelectorAll<MhPlanPoint>('mh-plan-point') ?? []]; }
  private get ways(): MhPlanPlace[] { return [...this.renderRoot?.querySelectorAll<MhPlanPlace>('mh-plan-place') ?? []]; }
  private bundle(id: string | null): HTMLElement | null { return [...this.renderRoot.querySelectorAll<HTMLElement>('.bundle')].find(({ dataset }) => dataset['id'] === id) ?? null; }

  /** By tile, the label of its alarm where that is in sight: what an alarm is seen by here. */
  alarmPlaces(): ReadonlyMap<string, Element> {
    const { layer, seen } = this;
    const labels = [...layer?.shadowRoot?.querySelectorAll<HTMLElement>('mh-chip[data-mark]') ?? []];
    const tiles = new Map(seen?.points.map(({ id, tileId }) => [id, tileId]));
    return new Map([...seen?.marks ?? []].reverse().flatMap(({ id, point }): [string, Element][] => {
      const [label, tile] = [labels.find(({ dataset }) => dataset['mark'] === id), tiles.get(point)];
      return label && tile !== undefined ? [[tile, label]] : [];
    }));
  }

  /** What a tile is seen by on this floor: what its menu was asked for by, or else its point, or the bundle that has that. */
  seenBy(tileId: string): HTMLElement | null {
    const { asked, points, seen } = this;
    const found = (id: string | undefined): HTMLElement | null => this.bundle(id ?? null) ?? points.find(({ dataset }) => dataset['id'] === id)?.touch ?? null;
    const id = points.find(({ view }) => view?.tileId === tileId)?.dataset['id'];
    return (asked?.tileId === tileId ? found(asked.id) : null) ?? (id === undefined ? null : found(seen?.bundles.find(({ ids }) => ids.includes(id))?.id ?? id));
  }

  /** The same as the last time, for as long as it is made of the same: what is handed on is only drawn again when it changed. */
  private kept<T>(name: string, of: readonly unknown[], make: () => T): T {
    const was = this.made.get(name);
    if (was && was.of.length === of.length && was.of.every((one, i) => Object.is(one, of[i]))) return was.is as T;
    const is = make();
    this.made.set(name, { of, is });
    return is;
  }

  /** What goes along with the plan while it moves. */
  private moves(): PlanMoves {
    const drawn = this.drawing?.moves();
    const goes = (): PlanMoves['goes'] => {
      const bundles = (this.seen?.bundles ?? []).flatMap(({ id, at }) => { const element = this.bundle(id); return element ? [{ element, of: at }] : []; });
      return [...drawn?.goes ?? [], ...this.points, ...this.ways, ...bundles, ...this.layer?.goes() ?? []];
    };
    const slides = (): PlanMoves['slides'] => {
      const whole = this.renderRoot.querySelector<HTMLElement>('.inner');
      return whole ? { whole, beside: this.layer?.goes() ?? [] } : undefined;
    };
    return { grows: drawn?.grows ?? [], get goes() { return goes(); }, get slides() { return slides(); } };
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const { ctx, section } = this;
    if (changed.has('section') || changed.has('ctx')) this.listen();
    if (changed.has('ctx') && changed.get('ctx')?.files !== ctx?.files) this.drawing?.askAgain();
    const floor = shownFloor(section?.plan?.view, this.floor) ?? null;
    const was = this.shown;
    this.shown = floor;
    this.toggleAttribute('menu-open', this.menu !== null);
    // who arranges it with the keyboard goes on from there
    this.held = this.focused() ?? this.held;
    // another floor has a drawing of its own, that only tells of what it has to say
    if (was?.id !== floor?.id) this.written = UNWRITTEN;
    if (!floor) { this.fit = null; return; }
    const { w, upright } = this.space;
    const turned = liesOnSide(floor, this.phone, upright, section!.plan!.view.turn ?? 'auto');
    const h = this.heightFor(section!, floor, turned);
    this.fit = w > 0 ? this.kept('fit', [floor.w, floor.h, w, h, turned], () => fitOf(floor, { w, h }, turned)) : null;
    if (!was || was.id === floor.id) return;
    this.last = was.id;
    this.places = NOWHERE;
    this.menu = this.goal = null;
    this.zoom.fit(true);
  }

  /** How high the plan can be. One that lies on its side is seen from end to end where that makes it only a little smaller. */
  private heightFor(section: Section, floor: PlanFloor, turned: boolean): number {
    const { space: { w, h, seen }, onPage, panel } = this;
    this.aside = panel && h > 0 && !isBare(section) && fitOf(floor, { w, h: h + ZOOMS.h }, turned).box.w + 2 * ZOOMS.w <= w;
    if (this.aside) return h + ZOOMS.h;
    return turned && onPage && seen < h && seen >= h * MUCH ? seen : h;
  }

  /** What is to be seen of that floor: asked when it is drawn, for by then the zoom knows of another size. */
  private look(ctx: UiContext, section: Section, floor: PlanFloor): Seen {
    const { model, fit, zoom: { sight } } = this;
    const points = model.points(section, floor.id, ctx, this.editing);
    const alarms = model.alarmsPerFloor(section, ctx).get(floor.id) ?? [];
    const marks = fit && alarms.length > 0 ? this.kept('marks', [points, JSON.stringify(alarms), fit, sight], () => alarmMarks(points, alarms, fit, sight)) : NO_MARKS;
    const edges = fit && marks.length > 0 ? this.kept('edges', [marks], () => edgeLabels(marks, boxOf(fit))) : NO_EDGES;
    const standing = JSON.stringify(points.map(({ id, x, y, tone }) => [id, x, y, tone === 'alarm']));
    const groups = !fit ? [] : this.kept('bundles', [standing, fit, sight], () => this.bundlesAt(points, fit, sight));
    const tight = !fit || groups.length === 0 ? NONE : this.kept('tight', [standing, fit], () => new Set(this.bundlesAt(points, fit, CLOSEST).map(({ ids }) => ids.join(' '))));
    const byId = new Map(points.map((point) => [point.id, point]));
    return {
      floor, fit, points, alarms, sight, marks, edges,
      // one without a name and without anything it opens has nothing to say
      rooms: model.rooms(section, floor.id, ctx).filter(({ name, tap }) => name.trim() !== '' || tap.do !== 'nothing'),
      ways: model.ways(section, floor.id, ctx),
      bundles: groups.map((group) => ({ ...group, id: `bundle ${group.ids[0]}`, points: group.ids.map((id) => byId.get(id)!), tight: tight.has(group.ids.join(' ')) })),
      bundled: groups.length === 0 ? NONE : this.kept('bundled', [groups], () => new Set(groups.flatMap(({ ids }) => ids))),
    };
  }

  /** By the place of each point: that is what zooming takes apart. */
  private bundlesAt(points: readonly PointView[], fit: Fit, sight: Sight): readonly Bundle[] {
    return bundlesOf(points.map(({ id, x, y, tone }) => {
      const at = toScreen([x, y], fit, sight);
      return { id, at, touch: squareOn(at, TARGET), alarm: tone === 'alarm', real: null, label: null };
    }), TARGET);
  }

  // ----- the places of names and labels -----

  /** What another place for something can come of. Of a text only how long it is. */
  private placedOf({ floor, fit, sight, points, alarms, rooms, ways }: Seen): readonly unknown[] {
    const long = (text: string | null | undefined): number => text?.length ?? -1;
    const standing = points.map(({ id, x, y, tone, look, real, under, value, own }) => [id, x, y, look, tone === 'alarm', real?.text, long(under.name), long(under.value), long(value?.text), long(value?.more), own?.value?.text]);
    const { ctx, editing } = this;
    return [floor, fit, sight, editing, ctx!.t, ctx!.style, ctx!.box, JSON.stringify([standing, alarms, rooms.map(({ tap }) => tap.do), ways.map(({ name }) => name)])];
  }

  /** Finds a place for every label and name, once it is known how large they are: an alarm goes first, then a real state. */
  private async place(): Promise<void> {
    const mine = this.looking = {};
    const { drawing, layer, seen } = this;
    if (!drawing || !layer || !seen) return;
    await Promise.all([drawing, layer, ...this.points, ...this.ways].map((part) => part.updateComplete));
    if (mine !== this.looking) return;
    // once it is back on the page it is looked for again
    if (!this.isConnected || !seen.fit) { this.looking = null; this.placedFor = []; return; }
    const { fit, sight, floor, bundles, bundled, marks } = seen;
    const onScreen = ({ x, y, w, h }: Rect): Rect => rectOf([toScreen([x, y], fit, sight), toScreen([x + w, y + h], fit, sight)]);
    const [area, sizes, stands] = [boxOf(fit), drawing.sizes(), drawing.stands()];
    this.measured = sizes;
    const pills = new Map([...stands].flatMap(([id, rect]): [string, Rect][] => (id.startsWith('value:') ? [[id.slice('value:'.length), rect]] : [])));

    const rooms = new Map(floor.rooms.map((room) => [room, onScreen(insideOf(room.shape))]));
    /** The room that a point is in, where that is straight around it. */
    const roomOf = (view: { x: number; y: number }, at: Spot2): Rect | undefined => {
      const room = roomAt(floor.rooms, [view.x, view.y]);
      const inside = room && rooms.get(room);
      return inside && holds(inside, { ...at, w: 0, h: 0 }) ? inside : undefined;
    };
    const signs: Rect[] = [];
    const points = this.points.flatMap((element): PlacedPoint[] => {
      const { view } = element;
      const own = element.stands();
      if (!view || !own || bundled.has(view.id)) return [];
      const at = toScreen([view.x, view.y], fit, sight);
      const pill = pills.get(view.id);
      const alarm = view.tone === 'alarm';
      this.over = own.over ?? this.over;
      if (alarm && own.real) signs.push({ x: at.x - MARK / 2, y: at.y - this.over, w: MARK, h: this.over });
      return [{
        id: view.id, at, touch: pill ? touchOf(pill) : own.touch, alarm, real: own.real, label: sizes.get(view.id) ?? null, foot: pill ? pill.y + pill.h - at.y : own.foot, room: roomOf(view, at),
      }];
    });
    const ways = this.ways.flatMap((element): PlacedPoint[] => {
      const own = element.stands();
      const { view } = element;
      if (!view || !own || !('to' in view)) return [];
      const at = toScreen([view.x, view.y], fit, sight);
      return [{ id: view.id, at, touch: own.touch, alarm: false, real: null, label: own.label, foot: own.foot, room: roomOf(view, at) }];
    });
    const standing = [...points, ...ways, ...bundles.map(({ id, at }): PlacedPoint => ({ id, at, touch: squareOn(at, TARGET), alarm: false, real: null, label: null }))];

    const labels = layer.sizes();
    const touches = [...standing.filter(({ alarm }) => !alarm).map(({ touch }) => touch), ...signs];
    const leads = layer.taken().flatMap(({ edge, label }) => { const at = seen.edges.find((one) => one.edge === edge)?.at; return at ? [{ edge, at, label }] : []; });
    const edges = slideLabels({ edges: leads, touches: [...touches, ...seen.marks.filter(({ at }) => holds(area, { ...at, w: 0, h: 0 })).map(({ at }) => squareOn(at, MARK))], area, gap: GAP });
    const taken = leads.map(({ edge, label }): Rect => (edge === 'left' || edge === 'right' ? { ...label, y: edges.get(edge)! - label.h / 2 } : { ...label, x: edges.get(edge)! - label.w / 2 }));
    const alarms = placeAlarms({
      marks: marks.flatMap(({ id, at }) => { const label = labels.get(id); return label ? [{ id, at, label }] : []; }),
      touches: [...touches, ...taken], area, gap: GAP, mark: MARK,
    });
    const found = placeNames({
      points: standing, area, gap: GAP, lines: this.kept('lines', [floor, fit, sight], () => linesOn(floor).map(onScreen)),
      rooms: [...rooms].flatMap(([{ id, shape }, inside]) => { const [name, whole] = [sizes.get(id), wholeOf(shape, fit, sight, GAP)]; return name ? [{ id, inside, name, ...(whole ? { whole } : {}) }] : []; }),
      alarms: [...alarms.map(({ at }) => at), ...signs, ...taken, ...floor.texts.flatMap(({ id }) => stands.get(id) ?? [])],
    });
    const isWord = (id: string): boolean => id.startsWith('real:');
    const below = Math.max(0, ...alarms.flatMap(({ at, where }) => (where === 'below' ? [at.y + at.h - area.h] : [])));
    const places: Places = {
      names: new Map([...found].filter(([id]) => !isWord(id))), words: new Map([...found].flatMap(([id, at]) => (isWord(id) ? [[id.slice('real:'.length), at]] : []))), pills, alarms, edges,
      under: underNow(marks.map(({ id }) => id).join(' '), below, this.places.under),
    };
    if (!samePlaces(places, this.places)) this.places = places;
    await this.updateComplete;
    await layer.updateComplete;
    if (mine !== this.looking) return;
    this.looking = null;
    if (this.isConnected) this.arrive();
  }

  /**
   * A text of somebody's own says something else. That is only a reason to look for places when it does not fit the one it
   * has, or takes less than when there was none for it, or was not there at all then: a value changes all day.
   */
  private readonly onWritten = (): void => {
    const { drawing, seen, places, measured } = this;
    if (!drawing || !seen) return;
    this.written = drawing.written;
    // whoever is about to look for places reads this one too
    if (!measured) return;
    const sizes = drawing.sizes();
    const fits = (inner: Size, outer: Size): boolean => inner.w <= outer.w && inner.h <= outer.h;
    const moved = seen.points.some(({ id, own }) => {
      const [now, place, was] = [sizes.get(id), places.names.get(id), measured.get(id)];
      // while it is hidden nothing has a size
      if (!own || !now?.w) return false;
      return place ? !fits(now, place) : !was || !fits(was, now);
    });
    if (moved) this.placedFor = [];
  };

  /** Everything stands where it is: whoever waited for that goes on. */
  private arrive(): void {
    const seen = [this.shown?.id, ...this.alarmPlaces().keys()].join(' ');
    if (seen !== this.told) {
      this.told = seen;
      this.dispatchEvent(new CustomEvent('plan-sight', { bubbles: true, composed: true }));
    }
    if (this.going) return;
    const { goal, held, stood } = this;
    const bundled = this.stood = this.seen?.bundled ?? NONE;
    this.goal = this.held = null;
    if (goal !== null) this.focusOn(goal);
    // what comes to lie in a bundle is seen as that; who is read a point that was in one already stays at that
    else if (held !== null && (nothingHasFocus() || (bundled.has(held) && !stood.has(held)))) this.focusOn(this.insteadOf(held));
  }

  // ----- the keyboard -----

  /** What the keyboard is at here, by its id. */
  private focused(): string | null {
    let element: Element | null = this.shadowRoot?.activeElement ?? null;
    for (; element; element = element.shadowRoot?.activeElement ?? null) {
      const { id, mark } = (element as HTMLElement).dataset;
      if (id !== undefined || mark !== undefined) return id ?? mark!;
    }
    return null;
  }

  /** Everything the arrows go to, where it is on the whole plan: so the way does not change with the zoom. */
  private get row(): KeyPoint[] {
    const { seen } = this;
    if (!seen?.fit) return [];
    const beyond = new Set(seen.edges.flatMap(({ ids }) => ids));
    const points = new Map(seen.points.map(({ id, x, y }) => [id, toScreen([x, y], seen.fit!, WHOLE)]));
    return [...this.things(seen, seen.fit).filter(({ reached }) => reached), ...seen.marks.filter(({ id }) => !beyond.has(id)).map(({ id, point }) => ({ id, ...points.get(point)! }))];
  }

  /** What is there in place of something that is gone, or that cannot be seen now. */
  private insteadOf(id: string): string | null {
    const { seen, last, row } = this;
    if (!seen || row.length === 0) return null;
    const there = (one: string | undefined): string | undefined => (row.some((other) => other.id === one) ? one : undefined);
    // the first of a bundle that opened, or the point whose alarm is over
    const [first = '', second = ''] = id.split(' ');
    const point = first === 'bundle' ? second : first;
    return there(id) ?? there(seen.bundles.find(({ ids }) => ids.includes(point))?.id) ?? there(point)
      ?? seen.ways.find(({ to }) => to === last)?.id ?? readingOrder(row, LINE)[0]!;
  }

  private focusOn(id: string | null): void {
    if (id === null || this.layer?.focusOn(id)) return;
    [...this.points, ...this.ways, this.bundle(id)].find((one) => one?.dataset['id'] === id)?.focus();
  }

  /** Which thing on the plan an event is of. */
  private idOf(event: Event): string | null {
    for (const one of event.composedPath()) {
      if (one === this.stage) return null;
      const { id, mark } = one instanceof HTMLElement ? one.dataset : {};
      if (id !== undefined || mark !== undefined) return id ?? mark!;
    }
    return null;
  }

  private readonly onFocus = (event: Event): void => {
    const id = this.idOf(event);
    const { seen } = this;
    if (id === null || !seen?.fit) return;
    this.stop = id;
    const { fit, sight } = seen;
    const thing = seen.points.find((one) => one.id === id) ?? seen.ways.find((one) => one.id === id) ?? seen.rooms.find((one) => one.id === id && !this.places.names.has(id));
    // of a point in a bundle there is only that to be seen
    const bundle = seen.bundles.find((one) => one.id === id || one.ids.includes(id));
    const place: PlanPoint | null = bundle ? toUnits(bundle.at, fit, sight) : thing ? [thing.x, thing.y] : null;
    if (this.going || !place || holds(boxOf(fit), { ...toScreen(place, fit, sight), w: 0, h: 0 })) return;
    this.goTo([place], id);
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !isKey(event.key)) return;
    const id = this.idOf(event);
    const next = id === null ? null : nextPoint(this.row, id, event.key, LINE);
    // what lies beyond the last one is for the page
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.focusOn(next);
  };

  /** Escape makes the plan whole again; when it is, it is for what is around it. */
  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.zoom.can(-1)) return;
    event.preventDefault();
    event.stopPropagation();
    this.goal = null;
    this.zoom.fit();
  };

  // ----- what is touched -----

  /** Slides or zooms there, and then the keyboard goes to that. */
  private goTo(places: readonly PlanPoint[], goal: string | null): void {
    this.goal = goal;
    this.going = true;
    this.zoom.showOn(places);
  }

  /** From the edge to the alarms beyond it. */
  private readonly onGo = (event: CustomEvent<{ id: string; ids: string[] }>): void => {
    event.stopPropagation();
    const { seen } = this;
    const of = new Set(seen?.marks.filter(({ id }) => event.detail.ids.includes(id)).map(({ point }) => point));
    this.goTo(seen?.points.filter(({ id }) => of.has(id)).map(({ x, y }): PlanPoint => [x, y]) ?? [], event.detail.id);
  };

  private open(bundle: ShownBundle): void {
    if (bundle.tight) this.showMenu(this.menu === bundle.id ? null : bundle.id);
    // under a finger the keyboard is nowhere, and stays there
    else this.goTo(bundle.points.map(({ x, y }): PlanPoint => [x, y]), this.focused() === bundle.id ? bundle.ids[0]! : null);
  }

  private showMenu(id: string | null): void {
    if (id === this.menu) return;
    this.menu = id;
    this.dispatchEvent(new CustomEvent('toggle', { detail: { open: id !== null }, bubbles: true, composed: true }));
  }

  /** What was chosen does what a tap on it does. */
  private readonly onChoose = (event: CustomEvent<{ id: string }>): void => {
    event.stopPropagation();
    this.closeMenu();
    this.points.find(({ dataset }) => dataset['id'] === event.detail.id)?.activate();
  };

  /** While it is arranged the menu of a tile is for who has the dashboard; that asks later where it is and where the keyboard goes back to. */
  private readonly onAsk = (event: Event): void => {
    const [id, at] = [this.idOf(event), this.focused()];
    const point = this.seen?.points.find((one) => one.id === id);
    if (!this.editing || !point) return;
    const from = this.seen!.bundles.find((bundle) => bundle.id === at && bundle.ids.includes(point.id));
    this.asked = { tileId: point.tileId, id: from?.id ?? point.id };
  };

  private closeMenu(): void {
    const bundle = this.bundle(this.menu);
    this.showMenu(null);
    bundle?.focus();
  }

  /** The floor of a room, where nothing else lies: only a room for which that was chosen opens by it. */
  private readonly onFloor = (event: MouseEvent): void => {
    const { seen, ctx, stage } = this;
    if (event.target !== stage || !stage || !seen?.fit || !ctx || this.editing) return;
    const { left, top } = stage.getBoundingClientRect();
    const id = roomAt(seen.floor.rooms, toUnits({ x: event.clientX - left, y: event.clientY - top }, seen.fit, seen.sight))?.id;
    const room = seen.rooms.find((one) => one.id === id);
    if (room?.floorTap) openRoom(room, ctx);
  };

  // ----- drawing -----

  protected override firstUpdated(): void {
    this.measure();
  }

  protected override updated(): void {
    const { stage, fit, seen, places } = this;
    if (!this.isConnected) return;
    if (!this.sizes && typeof ResizeObserver === 'function') {
      this.sizes = new ResizeObserver(this.measure);
      const ruler = this.renderRoot.querySelector('.ruler');
      if (ruler) this.sizes.observe(ruler);
    }
    this.zoom.watch(stage);
    this.watchView(seen?.points.some(({ pulse }) => pulse) === true);
    const { below, most, held } = places.under;
    this.style.setProperty('--_free', pixels(held ? most : below));
    if (!stage || !seen || !fit) return;
    for (const [name, value] of [['--_w', fit.box.w], ['--_h', fit.box.h], ['--_below', places.under.below]] as const) stage.style.setProperty(name, pixels(value));
    const put = (element: HTMLElement | null, { x, y }: Spot2): void => { element?.style.setProperty('--_x', pixels(x)); element?.style.setProperty('--_y', pixels(y)); };
    for (const { id, at } of seen.bundles) {
      put(this.bundle(id), at);
      if (id === this.menu) put(stage.querySelector<HTMLElement>('.anchor'), at);
    }
    if (this.menu !== null && !seen.bundles.some(({ id }) => id === this.menu)) this.showMenu(null);
    const now = this.placedOf(seen);
    if (now.length === this.placedFor.length && now.every((one, i) => Object.is(one, this.placedFor[i]))) {
      // nothing has to be looked for, so what had the keyboard still has it
      if (!this.looking) this.held = null;
      return;
    }
    this.placedFor = now;
    this.measured = null;
    void this.place();
  }

  /** Nobody can see it now, or it is night: nothing has to move. */
  private get quiet(): boolean { return this.still || !this.inView || this.ctx?.plans?.calm === true; }

  /** Everything that stands on the drawing, with where that is on the whole plan. */
  private things({ floor, points, rooms, ways, bundles, bundled, sight }: Seen, fit: Fit): Thing[] {
    const { ctx, places, editing, quiet, written } = this;
    const at = (x: number, y: number): Spot2 => toScreen([x, y], fit, WHOLE);
    const place = (view: RoomView | WayView) => html`<mh-plan-place data-id=${view.id} .view=${view} .ctx=${ctx} .fit=${fit} .sight=${sight} .place=${places.names.get(view.id) ?? null} ?editing=${editing} .stop=${view.id === this.tabStop}></mh-plan-place>`;
    return [
      ...points.map((view): Thing => ({
        id: view.id, ...at(view.x, view.y), reached: !bundled.has(view.id),
        draw: () => html`<mh-plan-point class=${bundled.has(view.id) ? 'bundled' : places.pills.has(view.id) ? 'flat' : ''} data-id=${view.id} .view=${view} .ctx=${ctx} .fit=${fit} .sight=${sight}
          .pill=${places.pills.get(view.id) ?? null} .word=${places.words.get(view.id) ?? null} .own=${written.get(view.id) ?? ''} ?editing=${editing} .quiet=${quiet} .stop=${view.id === this.tabStop}></mh-plan-point>`,
      })),
      ...rooms.map((view): Thing => ({ id: view.id, ...at(view.x, view.y), reached: view.tap.do !== 'nothing' && !editing, draw: () => place(view) })),
      ...ways.map((view): Thing => ({ id: view.id, ...at(view.x, view.y), reached: true, draw: () => place(view) })),
      // the drawing has these for the eye, and nobody hears that
      ...floor.texts.filter(({ text }) => text.trim() !== '').map(({ id, x, y, text }): Thing => ({ id, ...at(x, y), reached: false, draw: () => html`<span class="unseen">${text}</span>` })),
      ...this.doorsSaid(floor, points).map(({ id, x, y, text }): Thing => ({ id, ...at(x, y), reached: false, draw: () => html`<span class="unseen">${text}</span>` })),
      ...bundles.map((bundle): Thing => ({
        id: bundle.id, x: (bundle.at.x - sight.dx) / sight.zoom, y: (bundle.at.y - sight.dy) / sight.zoom, reached: true, draw: () => this.renderBundle(bundle),
      })),
    ];
  }

  /** What the drawing shows of the doors that a contact opens, in words; not of one whose contact is a point here, as that says so itself. */
  private doorsSaid({ doors }: PlanFloor, points: readonly PointView[]): { id: string; x: number; y: number; text: string }[] {
    const { t, store } = this.ctx!;
    const said = new Set(points.map(({ spec }) => (spec && isDeviceTile(spec) ? spec.deviceId : '')));
    return doors.flatMap((door) => {
      const name = door.contact && !said.has(door.contact.deviceId) ? store.getDevice(door.contact.deviceId)?.name.trim() : '';
      const open = this.model.doorOpen(door, this.ctx!);
      const state = open === null ? 'tile.unavailable' : open ? 'cover.open' : 'cover.closed';
      return name ? [{ id: `said ${door.id}`, x: (door.x1 + door.x2) / 2, y: (door.y1 + door.y2) / 2, text: t('tile.join', { a: name, b: t(state) }) }] : [];
    });
  }

  /** The one thing that the Tab key comes to, worked out once for a drawing. */
  private tabStop = '';

  private renderBundle(bundle: ShownBundle): TemplateResult {
    const { id, points, tight } = bundle;
    return html`<button class="bundle" type="button" data-id=${id} tabindex=${id === this.tabStop ? nothing : '-1'} aria-haspopup=${tight ? 'menu' : nothing} aria-expanded=${tight ? String(this.menu === id) : nothing}
      aria-label=${this.ctx!.t(tight ? 'plan.bundle.open' : 'plan.bundle', { n: points.length, names: points.map(({ name }) => name).join(', ') })}
      @click=${() => { this.open(bundle); }}><span>${points.length}</span></button>`;
  }

  private renderMenu({ bundles }: Seen, { t }: UiContext) {
    const bundle = bundles.find(({ id }) => id === this.menu);
    if (!bundle) return nothing;
    const items = bundle.points.map(({ id, name, icon }) => ({ id, label: name, checked: null, icon }));
    return html`<div class="anchor"><mh-menu .open=${true} .t=${t} label=${t('plan.bundle.open', { n: items.length, names: items.map(({ label }) => label).join(', ') })}
      .groups=${[{ kind: 'items', id: 'bundle', title: '', items }] satisfies MhMenu['groups']} .anchor=${this.bundle(bundle.id)}
      @select=${this.onChoose} @close=${(event: Event) => { event.stopPropagation(); this.closeMenu(); }}></mh-menu></div>`;
  }

  /** What can be done with it now, in a line beside the buttons. */
  private hint({ floor, fit, sight, bundles }: Seen, { t }: UiContext): string {
    if (!fit) return '';
    if (sight.zoom > 1) {
      const n = sight.zoom.toLocaleString(t.locale, { maximumFractionDigits: 1 });
      const room = roomAt(floor.rooms, toUnits({ x: fit.box.w / 2, y: fit.box.h / 2 }, fit, sight))?.name.trim();
      return room ? t('plan.hint.zoomedIn', { room, n }) : t('plan.hint.zoomed', { n });
    }
    return bundles.length > 0 ? t('plan.hint.bundle') : fit.turned ? t('plan.hint.turned') : '';
  }

  private renderZooms(seen: Seen, ctx: UiContext) {
    // one that is used does not go from under the keyboard
    const used = this.shadowRoot?.activeElement?.closest('.zooms') != null;
    if (!this.phone && seen.bundles.length === 0 && seen.sight.zoom <= 1 && !used) return nothing;
    return html`<div class=${this.aside ? 'under aside' : 'under'} @focusout=${() => { this.requestUpdate(); }}><p class="hint" role="status">${this.hint(seen, ctx)}</p>${zoomButtons(this.zoom, ctx.t)}</div>`;
  }

  private renderEmpty({ plan, id }: Section, { t }: UiContext) {
    if (!plan || !isBare({ plan })) return nothing;
    const edit = (): void => { this.dispatchEvent(new CustomEvent('open-plan', { detail: { sectionId: id }, bubbles: true, composed: true })); };
    return html`<div class="empty"><p>${t('plan.empty')}</p>${this.canPlan ? html`<mh-button variant="text" @click=${edit}>${t('plan.empty.edit')}</mh-button>` : nothing}</div>`;
  }

  protected override render() {
    const { ctx, section, shown: floor, fit } = this;
    if (!ctx || !section?.plan || !floor) { this.seen = null; return nothing; }
    const { t } = ctx;
    const seen = this.seen = this.look(ctx, section, floor);
    const { points, sight, marks, edges, bundled } = seen;
    const { open: doors, unsure } = this.model.doorsOf(floor, ctx);
    this.tabStop = '';
    this.tabStop = this.stop !== null && this.row.some(({ id }) => id === this.stop) ? this.stop : this.insteadOf(this.stop ?? '') ?? '';
    const things = fit ? this.things(seen, fit) : [];
    const beats = !this.quiet && !ctx.box?.calm;
    const byId = new Map(things.map((thing) => [thing.id, thing]));
    return html`<div class="measure" aria-hidden="true"><div class="ruler"></div><div class="end"></div></div>
      <div role="group" aria-label=${t('plan.label', { name: this.name, floor: floorName(section.plan.view, floor, t) })} aria-describedby="keys" @keydown=${this.onEscape}>
        <div class=${sight.zoom > 1 ? 'stage zoomed' : 'stage'} @click=${this.onFloor} @focusin=${this.onFocus} @keydown=${this.onKey} @tile-menu=${this.onAsk}>
          ${keyed(floor.id, html`<div class=${this.last === null ? 'window' : 'window comes'}><div class="inner things">
            <mh-plan-drawing exportparts=${PLAN_PARTS} .ctx=${ctx} .floor=${floor} .points=${points} .doors=${this.kept('doors', [doors.join(' ')], () => new Set(doors))} .unsure=${this.kept('unsure', [unsure.join(' ')], () => new Set(unsure))} .names=${this.places.names} .bundled=${bundled}
              .fit=${fit} .sight=${sight} .mode=${this.mode} .ground=${groundOf(floor, this.mode, ctx.files)} .away=${this.still} ?beats=${beats} @plan-written=${this.onWritten}></mh-plan-drawing>
            ${repeat(readingOrder(things, LINE), (id) => id, (id) => byId.get(id)!.draw())}</div></div>`)}
          <mh-plan-alarms .ctx=${ctx} .marks=${marks} .edges=${edges} .places=${this.places.alarms} .slid=${this.places.edges} .stop=${this.tabStop} @plan-go=${this.onGo}></mh-plan-alarms>
          ${this.renderMenu(seen, ctx)}
        </div>
        <span id="keys" hidden>${t('plan.keys')}</span>
        ${this.renderEmpty(section, ctx)}${this.renderZooms(seen, ctx)}
      </div>`;
  }
}

/** Where the drawing is as large as what is left it would become smaller and larger by turns: what came back below it keeps its room while the same alarms go on. */
const underNow = (of: string, below: number, before: Under): Under => (of !== before.of ? { of, below, most: below, held: false }
  : { of, below, most: Math.max(below, before.most), held: before.held || (below > before.below && before.below < before.most) });

const samePlaces = (a: Places, b: Places): boolean => {
  const said = ({ names, words, pills, alarms, edges, under }: Places): string => JSON.stringify([[...names], [...words], [...pills], alarms, [...edges], under]);
  return said(a) === said(b);
};

/**
 * The floors of a plan as tabs, for beside the name of its section; not there with only one. A floor with an alarm has a red
 * dot, and says how many. Reports `plan-floor` { id }.
 */
export class MhPlanTabs extends LitElement {
  static override properties = {
    section: { attribute: false },
    ctx: { attribute: false },
    floor: { type: String },
  };

  declare section: Section | null;
  declare ctx: UiContext | null;
  declare floor: string;
  private readonly model = new PlanModel();
  private listening: (() => void)[] = [];

  constructor() {
    super();
    this.section = null;
    this.ctx = null;
    this.floor = '';
  }

  static override styles = [sharedStyles, css`
    /* it slides when there are more than fit, and is as high as what is touched */
    :host { display: block; min-width: 0; overflow-x: auto; scrollbar-width: none; }
    :host::-webkit-scrollbar { display: none; }
    .tabs { display: flex; box-sizing: border-box; width: max-content; height: var(--icon-button-size); margin-block: calc((var(--target-min) - var(--icon-button-size)) / 2); padding: var(--space-4); border-radius: var(--shape-full); background: var(--c-surface-container-highest); ${keptLetters} }
    .tab {
      all: unset; box-sizing: border-box; position: relative; cursor: pointer; display: flex; align-items: center; gap: var(--space-6); flex: none; padding: 0 var(--space-16); border-radius: var(--shape-full);
      color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); white-space: nowrap; transition: background-color var(--motion-effects);
    }
    .tab::after { content: ""; position: absolute; inset: calc((100% - var(--target-min)) / 2) 0; }
    .tab:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .tab[aria-selected="true"] { background: var(--c-primary-container); color: var(--c-on-primary-container); }
    .tab:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .alarm { flex: none; width: var(--space-10); height: var(--space-10); border-radius: var(--shape-full); background: var(--c-error); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.listening) stop();
    this.listening = [];
  }

  private listen(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
    const { ctx, section } = this;
    if (!ctx || !section || !this.isConnected) return;
    const redraw = (): void => { this.requestUpdate(); };
    const ids = new Set(section.tiles.flatMap((spec) => (isDeviceTile(spec) ? [spec.deviceId] : [])));
    this.listening = [ctx.store.subscribeStructure(redraw), ...[...ids].map((id) => ctx.store.subscribeDevice(id, redraw)), ...(ctx.smart ? [ctx.smart.subscribe(redraw)] : [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('section') || changed.has('ctx')) this.listen();
  }

  private ask(id: string): void {
    this.dispatchEvent(new CustomEvent('plan-floor', { detail: { id }, bubbles: true, composed: true }));
  }

  private onKey(event: KeyboardEvent, at: number, floors: readonly PlanFloor[]): void {
    const places: Readonly<Record<string, number>> = { ArrowRight: at + 1, ArrowLeft: at - 1 + floors.length, Home: 0, End: floors.length - 1 };
    const place = places[event.key];
    if (place === undefined) return;
    event.preventDefault();
    const next = place % floors.length;
    this.ask(floors[next]!.id);
    this.shadowRoot?.querySelectorAll<HTMLElement>('.tab')[next]?.focus();
  }

  protected override render() {
    const { ctx, section } = this;
    const view = section?.plan?.view;
    if (!ctx || !section || !view || view.floors.length < 2) return nothing;
    const { t } = ctx;
    const [chosen, alarms] = [shownFloor(view, this.floor), this.model.alarmsPerFloor(section, ctx)];
    return html`<div class="tabs" role="tablist" aria-label=${t('plan.floors')}>${repeat(view.floors, ({ id }) => id, (floor, at) => {
      const [name, n] = [floorName(view, floor, t), alarms.get(floor.id)?.length ?? 0];
      return html`<button class="tab" type="button" role="tab" aria-selected=${floor === chosen ? 'true' : 'false'} tabindex=${floor === chosen ? '0' : '-1'}
        aria-label=${n === 0 ? nothing : t(n === 1 ? 'plan.floors.alarm.one' : 'plan.floors.alarm.other', { name, n })} @keydown=${(event: KeyboardEvent) => { this.onKey(event, at, view.floors); }}
        @click=${() => { this.ask(floor.id); }}>${name}${n > 0 ? html`<span class="alarm"></span>` : nothing}</button>`;
    })}</div>`;
  }
}

if (!customElements.get('mh-plan-section')) customElements.define('mh-plan-section', MhPlanSection);
if (!customElements.get('mh-plan-tabs')) customElements.define('mh-plan-tabs', MhPlanTabs);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-section': MhPlanSection; 'mh-plan-tabs': MhPlanTabs }
}
