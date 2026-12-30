import { LitElement, css, html, nothing, svg, type PropertyValues, type TemplateResult } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import { toScreen, type Fit, type Rect, type Sight, type Size, type Spot2 } from '../../plan/geometry';
import type { PlanDoor, PlanFloor, PlanItem, PlanItemKind, PlanPoint, PlanRoom, PlanShape, PlanText } from '../../plan/types';
import type { Mode } from '../../theme/types';
import type { FilesContext, UiContext } from '../app/context';
import type { PointTone, PointView } from '../model/plan-view';
import { pixels } from '../pixels';
import { FilledTexts } from './filled-text';
import { outerLayerStyles } from './outer-layer';
import { areaStyles, renderAreas } from './plan-areas';
import { glowStyles, outlineOf, renderGlow } from './plan-glow';
import type { PlanMoves } from './plan-zoom';
import { sharedStyles } from './shared-styles';
import './icon';
import './photo';

const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
const NONE: ReadonlySet<string> = new Set();
/** The state a tone is for own CSS; an alarm has none here, as the dashboard draws that itself. */
const STATES: Readonly<Record<PointTone, string>> = { on: 'on', off: 'off', warn: 'warn', away: 'unavailable', gone: 'unavailable', alarm: '' };

/** Where the photo under the rooms of a floor is: in the dark the other one, when that was chosen. Null when there is none, or its file is not there. */
export function groundOf({ ground }: Pick<PlanFloor, 'ground'>, mode: Mode, files: Pick<FilesContext, 'find'> | undefined): string | null {
  if (!ground || !files) return null;
  const { file, dark, darkFile } = ground;
  const other = mode === 'dark' && (dark === 'other' || dark === 'invert') && darkFile ? files.find(darkFile, 'photo')?.address() : null;
  return other ?? files.find(file, 'photo')?.address() ?? null;
}

// ----- furniture and doors -----

/**
 * A line of a piece of furniture, in a box of 1 by 1 with its back at the top: a box, a ring or a line through places. How
 * round a box is and how large a ring is are parts of the shorter side, so that they stay round in any box.
 */
type Stroke = { box: readonly [x: number, y: number, w: number, h: number]; round: number } | { ring: readonly [x: number, y: number, r: number] } | { line: readonly PlanPoint[] };
const box = (round: number, x = 0, y = 0, w = 1, h = 1): Stroke => ({ box: [x, y, w, h], round });
const line = (...places: PlanPoint[]): Stroke => ({ line: places });
const FURNITURE: Readonly<Record<PlanItemKind, readonly Stroke[]>> = {
  bed: [box(0.1), box(0.06, 0.1, 0.05, 0.8, 0.17)],
  sofa: [box(0.2), line([0.1, 1], [0.1, 0.32], [0.9, 0.32], [0.9, 1])],
  table: [box(0.12)],
  chair: [box(0.3), line([0.12, 0.24], [0.88, 0.24])],
  counter: [box(0.06)],
  hob: [{ ring: [0.27, 0.5, 0.25] }, { ring: [0.73, 0.5, 0.25] }],
  fridge: [box(0.06), line([0, 0.82], [1, 0.82])],
  toilet: [box(0.06, 0, 0, 1, 0.24), box(0.5, 0.1, 0.24, 0.8, 0.76)],
  shower: [box(0.06), line([0.02, 0.02], [0.98, 0.98]), line([0.98, 0.02], [0.02, 0.98])],
  bath: [box(0.12), box(0.3, 0.07, 0.14, 0.86, 0.72), { ring: [0.17, 0.5, 0.05] }],
  desk: [box(0.08), line([0.3, 0.24], [0.7, 0.24])],
  cupboard: [box(0.06), line([0.5, 0], [0.5, 1])],
  stairs: [...Array.from({ length: 9 }, (_, i) => line([0, i / 8], [1, i / 8])), line([0.5, 0.94], [0.5, 0.04]), line([0.4, 0.1], [0.5, 0.04], [0.6, 0.1])],
};

const round = (value: number): number => Math.round(value * 100) / 100;
const lineOf = (places: readonly PlanPoint[]): string => `M${places.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;

function renderStroke(stroke: Stroke, { w, h }: Size) {
  const short = Math.min(w, h);
  if ('ring' in stroke) return svg`<circle cx=${round(stroke.ring[0] * w)} cy=${round(stroke.ring[1] * h)} r=${round(stroke.ring[2] * short)}></circle>`;
  if ('line' in stroke) return svg`<path d=${lineOf(stroke.line.map(([x, y]) => [x * w, y * h]))}></path>`;
  const [x, y, wide, high] = stroke.box;
  return svg`<path d=${outlineOf({ x: round(x * w), y: round(y * h), w: round(wide * w), h: round(high * h), round: stroke.round * short })}></path>`;
}

function renderItem({ id, kind, x, y, w, h, turn }: PlanItem) {
  // as it stands before it is turned
  const size = turn % 180 === 0 ? { w, h } : { w: h, h: w };
  return svg`<g class="item" part="plan-item" data-id=${id} transform=${`translate(${x + w / 2} ${y + h / 2}) rotate(${turn}) translate(${-size.w / 2} ${-size.h / 2})`}>
    ${FURNITURE[kind].map((stroke) => renderStroke(stroke, size))}</g>`;
}

/** How far an open door stands from its wall. */
const OPEN = Math.PI / 3;

/** In its wall, and when it is open away from it: from the end it turns around, with the circle that the other end goes. `unsure`: in dashes. */
function renderDoor({ id, kind, x1, y1, x2, y2, hinge, side }: PlanDoor, open: boolean, unsure: boolean) {
  const [from, to]: PlanPoint[] = hinge === 'start' ? [[x1, y1], [x2, y2]] : [[x2, y2], [x1, y1]];
  const [dx, dy] = [to![0] - from![0], to![1] - from![1]];
  // clockwise on the screen
  const right = (hinge === 'start') === (side === 1);
  const angle = right ? OPEN : -OPEN;
  const away: PlanPoint = [from![0] + dx * Math.cos(angle) - dy * Math.sin(angle), from![1] + dx * Math.sin(angle) + dy * Math.cos(angle)];
  const wide = round(Math.hypot(dx, dy));
  const arc = `A${wide} ${wide} 0 0 ${right ? 1 : 0} ${round(away[0])} ${round(away[1])}`;
  return svg`<g class=${`door ${kind}${open ? ' open' : ''}`} part=${open ? 'plan-item on' : 'plan-item'} data-id=${id}>
    <path class="gap" d=${lineOf([[x1, y1], [x2, y2]])}></path>
    ${open ? svg`<path class="swing" d=${`${lineOf([from!, to!])}${arc}Z`}></path><path class="arc dash" d=${`${lineOf([to!])}${arc}`}></path>` : nothing}
    <path class=${unsure ? 'leaf dash' : 'leaf'} d=${lineOf([from!, open ? away : to!])}></path></g>`;
}

// ----- the drawing -----

/**
 * Something in letters on the plan. `at`: where its middle is, or null without a place; `of`: the place that it goes along
 * with. A name is put where there is room for it, a text and the pill of a value stand on a place of their own.
 */
interface Label { id: string; kind: 'name' | 'text' | 'value'; at: Spot2 | null; of: Spot2; show: () => TemplateResult }

/** The same as the rule for `.entire .label` does: along the edge of the picture, never over it. */
const heldIn = (box: Size, { x, y, w, h }: Rect): Rect => ({ x: Math.max(0, Math.min(box.w - w, x)), y: Math.max(0, Math.min(box.h - h, y)), w, h });
const middleOf = ({ x, y, w, h }: Rect): Spot2 => ({ x: x + w / 2, y: y + h / 2 });
/** What a value lies on its place as a pill. One with a sign of the dashboard there, the real state or an alarm, says it below. */
const asPill = ({ value, real, tone }: PointView): boolean => value !== null && !real && tone !== 'alarm';

/**
 * A floor as it is seen from above: rooms, furniture, doors and the light of lamps, with names and values over it. It fills
 * what holds it, which is as large as the box of `fit`, and tells nothing: whatever is touched, heard or never hidden (the
 * points, a real state, an alarm) lies in a layer over it. What it shows is what own CSS can reach. With `mini` it is a small
 * picture of the floor, that needs no `fit`. Reports `plan-written` when a text of somebody's own says something else.
 */
export class MhPlanDrawing extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    floor: { attribute: false },
    points: { attribute: false },
    doors: { attribute: false },
    unsure: { attribute: false },
    names: { attribute: false },
    bundled: { attribute: false },
    fit: { attribute: false },
    sight: { attribute: false },
    ground: { attribute: false },
    away: { type: Boolean },
    beats: { type: Boolean },
    mode: { type: String, reflect: true },
    mini: { type: Boolean, reflect: true },
    came: { state: true },
    attempt: { state: true },
  };

  /** What the texts of somebody's own are filled in from; without it what was chosen from the list stands there. */
  declare ctx: UiContext | null;
  declare floor: PlanFloor | null;
  /** What shines, what has an area in its colour, and what has a name or a value. */
  declare points: readonly PointView[];
  /** The doors and windows that are open, by their id. */
  declare doors: ReadonlySet<string>;
  /** Those that a contact draws which says nothing now: they are not known to be shut. */
  declare unsure: ReadonlySet<string>;
  /** Where the name of each point and of each room is, by its id. One without a place is not seen, but is there to be measured. */
  declare names: ReadonlyMap<string, Rect>;
  /** The points that are in a bundle: no value of theirs is seen. */
  declare bundled: ReadonlySet<string>;
  /** How the floor stands on the screen; null while nobody knows. */
  declare fit: Fit | null;
  /** How the plan lay still last: lines are as thick in that as in the whole plan. */
  declare sight: Sight;
  /** Where the photo under the rooms is, from `groundOf`. */
  declare ground: string | null;
  /** Nobody sees the plan: its photo is let go of. */
  declare away: boolean;
  /** Things may move now: an area with movement in it beats. */
  declare beats: boolean;
  declare mode: Mode;
  declare mini: boolean;
  /** The photo is there to be seen. */
  private declare came: boolean;
  /** Counts how often a photo that did not come was asked for again. */
  private declare attempt: number;
  private failed = false;
  /** The photo that is shown, or waited for. */
  private wanted: string | null = null;
  /** No other drawing on the page has this in its ids. */
  private readonly ids = `p${(made += 1)}`;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx ?? undefined, uses: () => (this.mini ? [] : this.points.flatMap(({ own }) => own ?? [])) });
  /** What the texts of somebody's own say now, by the id of their point, for who says them aloud. One that cannot be filled in is not in it. */
  written: ReadonlyMap<string, string> = new Map();
  /** What they said when that was told last. */
  private told = '[]';

  constructor() {
    super();
    this.ctx = null;
    this.floor = null;
    this.points = [];
    this.doors = NONE;
    this.unsure = NONE;
    this.names = new Map();
    this.bundled = NONE;
    this.fit = null;
    this.sight = WHOLE;
    this.ground = null;
    this.away = false;
    this.beats = false;
    this.mode = 'light';
    this.mini = false;
    this.came = false;
    this.attempt = 0;
  }

  static override styles = [sharedStyles, outerLayerStyles, glowStyles, areaStyles, css`
    :host { position: absolute; inset: 0; display: block; pointer-events: none; }
    .outer { background: var(--plan-floor); border-radius: var(--plan-radius); }
    .outer, .outer * { pointer-events: none !important; }
    .whole, .ground, .veil { position: absolute; inset: 0; }
    /* a quarter to the right, as the svg over it: as wide as the picture is high */
    .turned .ground { inset: auto; left: 50%; top: 50%; width: var(--_h); height: var(--_w); translate: -50% -50%; rotate: 90deg; }
    .veil { background: color-mix(in srgb, var(--plan-floor) var(--plan-ground-dim), transparent); }

    /* a line is as thick in a small drawing as in a large one, and while the plan lies still also when it is zoomed in */
    svg { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: hidden; fill: none; fill-rule: evenodd; stroke-linejoin: round; stroke-linecap: round; }
    .whole svg * { vector-effect: non-scaling-stroke; }
    :host([mini]) .whole svg * { vector-effect: none; }
    /* own CSS can set a colour, not a fill: so each of these is drawn in its own */
    .fill { fill: var(--plan-floor); }
    .room { color: var(--plan-room); fill: currentColor; }
    .room.out { fill: none; }
    .over .room, .over .fill { fill: none; }
    .edge { stroke: var(--plan-line); stroke-width: calc(var(--plan-line-width) / var(--_zoom, 1)); }
    .item { color: var(--plan-item); stroke: currentColor; stroke-width: calc(var(--plan-item-width) / var(--_zoom, 1)); }
    .wall { color: var(--plan-wall); stroke: currentColor; stroke-width: calc(var(--plan-wall-width) / var(--_zoom, 1)); }
    .dash { stroke-dasharray: var(--_dash, var(--plan-dash)); }
    .door { color: var(--plan-wall); stroke: currentColor; stroke-width: calc((var(--plan-wall-width) + var(--plan-line-width)) / var(--_zoom, 1)); }
    .door.open { color: var(--plan-open); }
    .gap { stroke: var(--plan-room); }
    /* round ends of a line this wide would close the gaps between its dashes */
    .leaf.dash { stroke-linecap: butt; }
    .arc { stroke-width: calc(var(--plan-line-width) / var(--_zoom, 1)); }
    .window .leaf { stroke-width: calc(var(--plan-line-width) / var(--_zoom, 1)); }
    .swing { fill: var(--plan-area-on); stroke: none; }

    /* half of a small plan is too little for a name or a number, and a number that is cut off is another one */
    .label { position: absolute; left: var(--_x); top: var(--_y); display: flex; max-width: min(100%, max(50%, var(--plan-pill-width))); translate: -50% -50%; }
    /* a value of something beside a wall is read as a whole; in a plan that is zoomed in it may leave the picture */
    .entire .label { translate: clamp(calc(-1 * var(--_x)), -50%, calc(var(--_w) - var(--_x) - 100%)) clamp(calc(-1 * var(--_y)), -50%, calc(var(--_h) - var(--_y) - 100%)); }
    .unplaced, .unplaced * { visibility: hidden !important; }
    .plate {
      min-width: 0; padding: 0 var(--space-6); border-radius: var(--shape-sm); background: var(--plan-plate); color: var(--c-on-surface);
      font-size: var(--plan-name-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .plate.normal { font-size: var(--plan-room-name-size); }
    .plate.large { font-size: var(--type-title-size); }
    .pill {
      display: flex; align-items: center; gap: var(--space-6); min-width: 0; padding: var(--space-6) var(--space-12); border-radius: var(--shape-full);
      background: var(--plan-pill-bg); color: var(--c-on-surface); outline: var(--plan-dot-edge) solid var(--plan-pill-line); outline-offset: calc(-1 * var(--plan-dot-edge));
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); white-space: nowrap; --icon-size: var(--icon-s);
    }
    .pill .number, .pill .more { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .pill .number { font-weight: var(--weight-strong); }
    /* what goes with it is gone before anything of the number is */
    .pill .more { flex-shrink: 999999; color: var(--c-on-surface-variant); }
    .pill mh-icon { flex: none; }
    .pill.away { outline-style: dashed; }
    .pill.away > * { opacity: var(--tile-unavailable-opacity); }
  `];

  // ----- for whoever places and moves what is on it -----

  private get placed(): HTMLElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('.label')];
  }

  /** How large everything in letters is: the name of a point and of a room, and a text, by its id, and the pill of a value by `value:` and that of its point. */
  sizes(): ReadonlyMap<string, Size> {
    return new Map(this.placed.map((label) => [label.dataset['id']!, { w: label.offsetWidth, h: label.offsetHeight }]));
  }

  /**
   * Where everything is that stands on a place of its own, by its id in `sizes`: each text, and the pill of each value, also
   * one in a bundle. Beside the edge of a plan that is seen as a whole that is not around its place: whatever is touched of a
   * value, or has to keep clear of it, goes by this.
   */
  stands(): ReadonlyMap<string, Rect> {
    const { fit, sight } = this;
    const sizes = this.sizes();
    return new Map(this.labels().flatMap(({ id, kind, of }): [string, Rect][] => {
      const size = sizes.get(id);
      if (!fit || !size || kind === 'name') return [];
      const rect = { x: of.x - size.w / 2, y: of.y - size.h / 2, ...size };
      return [[id, sight.zoom === 1 ? heldIn(fit.box, rect) : rect]];
    }));
  }

  /** What grows along with a plan that moves, and what stays as large as it is, each with the place it is of. */
  moves(): PlanMoves {
    const whole = this.renderRoot.querySelector<HTMLElement>('.whole');
    const goes = (): PlanMoves['goes'] => {
      const elements = new Map(this.placed.map((label) => [label.dataset['id']!, label]));
      return this.labels().flatMap(({ id, at, of }) => { const element = elements.get(id); return at && element ? [{ element, of }] : []; });
    };
    return { grows: whole ? [whole] : [], get goes() { return goes(); } };
  }

  /** The photo under the rooms may come now when it did not before, such as when the hub is there again. */
  askAgain(): void {
    if (this.failed) this.attempt += 1;
    this.failed = false;
  }

  // ----- the lines -----

  /** What lies under the light: the ground of a house, its rooms, and what is drawn solid in them. */
  private renderRooms({ rooms, shapes }: PlanFloor) {
    const solid = (walls: boolean) => shapes.filter(({ fill, line: kind }) => fill && (kind === 'wall') === walls).map(({ shape }) => svg`<path class="fill" d=${outlineOf(shape)}></path>`);
    return svg`${solid(true)}${rooms.map(({ id, shape, dash }) => svg`<path class=${dash ? 'room out' : 'room'} part="plan-room" data-id=${id} d=${outlineOf(shape)}></path>`)}${solid(false)}`;
  }

  private renderLines({ rooms, shapes, items, doors }: PlanFloor) {
    const edge = ({ shape, dash }: PlanRoom) => svg`<path class=${dash ? 'edge dash' : 'edge'} d=${outlineOf(shape)}></path>`;
    const kinds = { wall: 'wall', thin: 'item', dash: 'item dash' } as const;
    const outline = ({ id, shape, line: kind }: PlanShape) => svg`<path class=${kinds[kind]} part="plan-item" data-id=${id} d=${outlineOf(shape)}></path>`;
    return svg`${rooms.map(edge)}${items.map(renderItem)}${shapes.map(outline)}${doors.map((door) => renderDoor(door, this.doors.has(door.id), this.unsure.has(door.id)))}`;
  }

  private readonly onPhoto = (event: CustomEvent<{ src: string }>): void => {
    if (event.detail.src !== this.wanted) return;
    this.came = event.type === 'photo-shown';
    this.failed = !this.came;
  };

  private renderGround({ ground }: PlanFloor) {
    if (!ground || this.ground === null) return nothing;
    return html`<div class="ground">${keyed(this.attempt, html`<mh-photo .src=${this.ground} fit=${ground.fit} .away=${this.away} @photo-shown=${this.onPhoto} @photo-failed=${this.onPhoto}></mh-photo>`)}</div>
      ${ground.dark === 'dim' && this.mode === 'dark' ? html`<div class="veil"></div>` : nothing}`;
  }

  // ----- the letters -----

  private nameOf({ rooms, texts }: PlanFloor, id: string): string {
    return rooms.find((room) => room.id === id)?.name ?? texts.find((text) => text.id === id)?.text ?? '';
  }

  private fillIn(): ReadonlyMap<string, string> {
    return new Map(this.points.flatMap(({ id, own }): [string, string][] => { const text = own && !this.mini ? this.texts.fill(own, '') : ''; return text === '' ? [] : [[id, text]]; }));
  }

  /** From the bottom up: what stands on the plan by itself, then the rooms, then what is of a point. */
  private labels(): Label[] {
    const { floor, fit, sight, names } = this;
    if (!floor || !fit || this.mini) return [];
    const plate = (size: string, part: string, ...words: (string | null)[]) => html`<span class=${`plate ${size}`.trim()} part=${part}>${words.filter(Boolean).join(' ')}</span>`;
    const onPlace = (id: string, of: Spot2 | null, show: Label['show']): Label => {
      const place = names.get(id);
      const at = place ? middleOf(place) : null;
      return { id, kind: 'name', at, of: of ?? at ?? { x: 0, y: 0 }, show };
    };
    const texts = floor.texts.map(({ id, x, y, size }: PlanText): Label => {
      const at = toScreen([x, y], fit, sight);
      return { id, kind: 'text', at, of: at, show: () => plate(size ?? 'normal', 'plan-name', this.nameOf(floor, id)) };
    });
    const rooms = floor.rooms.filter(({ name }) => name.trim() !== '').map(({ id }) => onPlace(id, null, () => plate('normal', 'plan-name', this.nameOf(floor, id))));
    const ofPoints = this.points.flatMap((point): Label[] => {
      const { id, x, y, under, value, tone, icon } = point;
      const at = toScreen([x, y], fit, sight);
      const state = STATES[tone];
      const pill = asPill(point);
      const own = this.written.get(id);
      const said = [...(own === undefined ? [under.name, under.value] : [own]), ...(pill || !value ? [] : [value.text, value.more])];
      const name = said.some(Boolean) ? [onPlace(id, at, () => plate('', `plan-name ${state}`.trim(), ...said))] : [];
      return !pill ? name : [...name, {
        id: `value:${id}`, kind: 'value', at: this.bundled.has(id) ? null : at, of: at,
        // where it lies on its side it is narrow
        show: () => html`<span class=${state === 'unavailable' ? 'pill away' : 'pill'} part=${`plan-value ${state}`}><mh-icon name=${icon}></mh-icon><span class="number">${value!.text}</span>${
          value!.more && !fit.turned ? html` <span class="more">${value!.more}</span>` : nothing}</span>`,
      }];
    });
    return [...texts, ...rooms, ...ofPoints];
  }

  // ----- on the page -----

  protected override willUpdate(): void {
    const wanted = this.away || !this.floor?.ground ? null : this.ground;
    if (wanted !== this.wanted) this.came = this.failed = false;
    this.wanted = wanted;
  }

  protected override updated(changed: PropertyValues): void {
    const { floor, fit, sight: { zoom } } = this;
    const written = JSON.stringify([...this.written]);
    if (written !== this.told) {
      this.told = written;
      this.dispatchEvent(new CustomEvent('plan-written', { bubbles: true }));
    }
    const whole = this.renderRoot.querySelector<HTMLElement>('.whole');
    if (!floor || !whole) return;
    if (fit && (changed.has('fit') || changed.has('floor'))) for (const [name, size] of [['--_w', fit.box.w], ['--_h', fit.box.h]] as const) whole.parentElement!.style.setProperty(name, pixels(size));
    if (changed.has('sight') || changed.has('floor')) {
      // two lengths, which CSS cannot divide as one
      const dashes = zoom === 1 ? [] : getComputedStyle(this).getPropertyValue('--plan-dash').trim().split(/[\s,]+/).filter(Boolean);
      for (const [name, value] of [['--_zoom', zoom === 1 ? '' : String(zoom)], ['--_dash', dashes.map((dash) => `calc(${dash} / ${zoom})`).join(' ')]] as const) {
        if (value) whole.style.setProperty(name, value);
        else whole.style.removeProperty(name);
      }
    }
    if (floor.ground) whole.querySelector<HTMLElement>('mh-photo')?.style.setProperty('opacity', String(floor.ground.opacity));
    const places = new Map(this.labels().map(({ id, at }) => [id, at]));
    for (const { dataset, style } of this.placed) {
      const at = places.get(dataset['id']!);
      if (!at) continue;
      style.setProperty('--_x', pixels(at.x));
      style.setProperty('--_y', pixels(at.y));
    }
  }

  override render() {
    const { floor, doors, unsure, mini } = this;
    this.written = this.fillIn();
    if (!floor) return nothing;
    const { w, h } = floor;
    const turned = this.fit?.turned === true && !mini;
    const shining = mini ? [] : this.points.flatMap(({ x, y, light, glow, strip }) => (glow && light ? [{ x, y, light, strip }] : []));
    const areas = renderAreas(mini ? [] : this.points, floor, turned, this.beats, this.ids);
    // what has no device is made once: a lamp that changes costs no more than its own light
    return html`<div class=${`outer${turned ? ' turned' : ''}${this.sight.zoom === 1 ? ' entire' : ''}`} part="plan-drawing" aria-hidden="true">
      <div class="whole">${this.renderGround(floor)}
        <svg class=${this.came ? 'over' : ''} viewBox=${turned ? `0 0 ${h} ${w}` : `0 0 ${w} ${h}`}><g transform=${turned ? `translate(${h} 0) rotate(90)` : nothing}>${guard([floor], () => this.renderRooms(floor))}
          ${areas.under}${renderGlow(shining, floor.rooms, this.ids)}${guard([floor, [...doors].join(' '), [...unsure].join(' ')], () => this.renderLines(floor))}${areas.over}</g></svg>${areas.beats}</div>
      ${repeat(this.labels(), ({ id }) => id, ({ id, kind, at, show }) => html`<span class=${`label ${kind}${at ? '' : ' unplaced'}`} data-id=${id}>${show()}</span>`)}
    </div>`;
  }
}

/** How many drawings there were on this page. */
let made = 0;

if (!customElements.get('mh-plan-drawing')) customElements.define('mh-plan-drawing', MhPlanDrawing);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-drawing': MhPlanDrawing }
}
