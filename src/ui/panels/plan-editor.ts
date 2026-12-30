import { LitElement, css, html, nothing, svg, type PropertyValues, type TemplateResult } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { repeat } from 'lit/directives/repeat.js';
import { isDeviceTile, type Dashboard, type Section } from '../../dashboard/types';
import type { MessageKey, Translate } from '../../i18n';
import { applyEdit, type LayoutEdit } from '../../layout/edit';
import type { HubLayout, SectionLayout } from '../../layout/types';
import { areasOf } from '../../plan/area';
import { setCorner, setPart, type DrawNo, type Drawn, type PlanPart, type SpotsOf } from '../../plan/draw';
import { fitOf, holds, inSight, liesOnSide, overlap, roomAt, toScreen, within, type Fit, type Rect, type Size, type Spot2 } from '../../plan/geometry';
import { boxOf } from '../../plan/furniture';
import { nextPoint, readingOrder } from '../../plan/keys';
import { insideOf, linesOn, wholeOf } from '../../plan/inside';
import {
  boxOfThing, changeOf, freePlace, moveThing, removeThing, roomBetween, settledNow, spotAt, thingAt, withRoom, type PlanNow, type PlanThing,
} from '../../plan/parts';
import { placeNames, type PlacedPoint } from '../../plan/place';
import { housePlans, planBytes, planSpace } from '../../plan/size';
import { snapTo, type Guide, type Snapped } from '../../plan/snap';
import { PLAN_GRID, PLAN_LIMITS, type PlanFloor, type PlanOutline, type PlanPoint, type PlanRoom } from '../../plan/types';
import { cornersOf, inWall, nearestWall, openingIn, wallsOf } from '../../plan/walls';
import type { Mode } from '../../theme/types';
import type { UiContext } from '../app/context';
import { GRID_2_MIN_PX } from '../breakpoints';
import type { IconName } from '../icons/icons';
import { sectionTitle } from '../model/layout';
import { photoFile } from '../model/photo-file';
import { lookFor, PlanModel, type PointView } from '../model/plan-view';
import { DRAG_THRESHOLD_PX, TOUCH_HOLD_MS } from '../parts/drag';
import { deepActiveElement } from '../parts/focus-trap';
import { groundOf, type MhPlanDrawing } from '../parts/plan-drawing';
import { lampColour, outlineOf } from '../parts/plan-glow';
import { PlanZoom, zoomButtons, zoomStyles, type PlanMoves } from '../parts/plan-zoom';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import { floorName, freshIds, newRoomName, planAnswer, shownFloor, type PlanAsk, type PlanAskDetail, type PlanEditDetail, type PlanWhere } from './plan-floors';
import { swingOf } from './plan-parts/door-part';
import { heardAgain, withSpot, type PlanDrawDetail, type PlanMarkDetail, type PlanOutlineDetail } from './plan-parts/part';
import { doorTool } from './plan-tools/door';
import { itemTool } from './plan-tools/item';
import { shapeTool } from './plan-tools/shape';
import { textTool } from './plan-tools/text';
import type { DrawToolId, PlanTool, ToolHost, ToolMaker, ToolMark } from './plan-tools/tool';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import '../screens/edit-bar';
import './plan-ground';
import './plan-parts/link-rooms';
import './plan-props';

// Changing a floor plan: its rooms, what is drawn in them and where the devices stand. While something is moved only the
// picture changes; letting go of it is one change of the layout.

type ToolId = 'select' | 'room' | 'ground' | DrawToolId;
/** `make`: one that draws has a file of its own, with what makes it there; null: it is not there yet. `apart`: after a line of its own. */
interface ToolLine { id: ToolId; icon: IconName; label: MessageKey; make?: ToolMaker | null; apart?: boolean }
/** The tools in their row, one line for each; one that is not there yet has no button. */
export const TOOLS: readonly ToolLine[] = ([
  { id: 'select', icon: 'arrow_selector_tool', label: 'plan.tool.select' },
  { id: 'room', icon: 'crop_square', label: 'plan.tool.room' },
  { id: 'shape', icon: 'pentagon', label: 'plan.tool.shape', make: shapeTool },
  { id: 'door', icon: 'door_front', label: 'plan.tool.door', make: doorTool },
  { id: 'item', icon: 'chair', label: 'plan.tool.item', make: itemTool },
  { id: 'text', icon: 'text_fields', label: 'plan.tool.text', make: textTool },
  { id: 'ground', icon: 'add_photo_alternate', label: 'plan.tool.ground', apart: true },
] satisfies ToolLine[]).filter(({ make }: ToolLine) => make !== null);

/** So much can be touched of a point, and of everything else that is small. */
const TOUCH = themePixels('target-min');
/** So large a corner is seen: on it a finger always has the corner. */
const CORNER = themePixels('plan-corner-size');
/** How far below the middle of a point the words of its real state begin. */
const BELOW = themePixels('space-20');
/** Within so many pixels something jumps to a line. */
const NEAR = 8;
/** The lines of the grid are no closer to each other than this. */
const GRID_APART = 12;
/** So long after the last key the change is told. */
const REST_MS = 400;
/** So many devices that are not on the plan are shown before somebody wants to see all. */
const FIRST = 8;
/** A new room, in units, when nobody drew how large it is. */
const ROOM: Size = { w: 160, h: 120 };
/** What is less than this apart in height, in pixels, is one line for the keys. */
const LINE = 24;
/** The arrows, as they are on the screen. */
const WAYS: Readonly<Record<string, readonly [x: number, y: number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** Keys that are held beside something else, also beside the mouse: by themselves they do nothing. */
const BESIDE: ReadonlySet<string> = new Set(['Alt', 'AltGraph', 'Control', 'Meta', 'Shift']);

/** What stands on a floor, from the back to the front. */
const KINDS: readonly PlanThing['kind'][] = ['shape', 'room', 'item', 'door', 'text', 'point'];
const KIND_ICONS: Readonly<Record<PlanPart['kind'], IconName>> = { room: 'crop_square', shape: 'pentagon', item: 'chair', door: 'door_front', text: 'text_fields' };
/** Why something cannot be; what is gone is seen to be. */
const REFUSALS: Readonly<Record<Exclude<DrawNo, 'gone'>, readonly [key: MessageKey, max?: number]>> = {
  full: ['plan.full'], count: ['plan.no.count', PLAN_LIMITS.parts], rooms: ['plan.no.rooms', PLAN_LIMITS.rooms], corners: ['plan.no.corners', PLAN_LIMITS.corners], small: ['plan.no.small'],
  wall: ['plan.no.wall'], 'wall-short': ['plan.no.wallShort'],
};
/** What takes the focus while a tool that draws is in the hand: the plan as a whole. */
const HAND = 'hand';

const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value));
const keyOf = ({ kind, id }: PlanThing): string => `${kind} ${id}`;
const isSame = (a: PlanThing | null, b: PlanThing | null): boolean => a?.kind === b?.kind && a?.id === b?.id;
const middleOf = ({ x, y, w, h }: Rect): Spot2 => ({ x: x + w / 2, y: y + h / 2 });
const apart = (a: Spot2, b: Spot2): number => Math.hypot(a.x - b.x, a.y - b.y);
const equal = (a: ReadonlyMap<string, Rect>, b: ReadonlyMap<string, Rect>): boolean => JSON.stringify([...a]) === JSON.stringify([...b]);
/** What lies around both. */

/** Something on the floor as it can be chosen: `box` in units, `middle` and `touch` in pixels of the plan as it is seen. */
interface Standing { thing: PlanThing; name: string; said: string; box: Rect; middle: Spot2; touch: Size; point: PointView | null }

/** What a finger has: something that stands there, a corner of it, a new room, a tool that draws, or a device that is not on the plan yet. */
type Held = { do: 'move'; thing: PlanThing } | { do: 'corner'; thing: PlanPart; corner: number } | { do: 'draw' } | { do: 'tool' } | { do: 'place'; point: PointView };
/** A tool that draws while it is in the hand: on which floor, and for whom when somebody asked for an outline of what is chosen. */
interface InHand { tool: PlanTool; host: ToolHost; floor: string; asked: { of: PlanThing | null; done: NonNullable<PlanOutlineDetail['done']> } | null }
interface Press {
  pointer: number;
  /** What a tap chooses; `held` is null when moving is for the page or the plan. */
  thing: PlanThing | null; held: Held | null;
  /** On the page: where it came down and where it is. */
  from: Spot2; at: Spot2; alt: boolean;
  begun: boolean; touch: boolean;
  /** A finger that has to hold still first. */
  hold: ReturnType<typeof setTimeout> | null; waits: boolean;
  /** How the plan was, and how it is now with what is moved, without what goes along with that; null: as it was. */
  start: PlanNow | null; to: PlanNow | null;
  /** In units: where a new device comes, or what is new of a room. */
  place: PlanPoint | null; room: PlanRoom | null;
}
/** A row of keys that move one thing. */
interface Series { thing: PlanThing; corner: number | null; start: PlanNow; aim: PlanPoint; to: PlanNow }
/** What is said of a place while something is moved to it. */
interface Pointing { label: string; at: Spot2; low: number; guides: readonly Guide[] }

/**
 * A floor plan while it is changed. It shows the plan with everything on it to be chosen and moved, its floors, what it can
 * begin with, and what is chosen beside it. Reports `plan-edit` { edit, group? } for every change, `plan-ask` for what has to
 * be asked first, `plan-undo` and `plan-done`; `plan-floor` { id } tells which floor is shown. It says what was changed for a
 * screen reader, but not that something was undone: whoever has the steps says that.
 */
export class MhPlanEditor extends LitElement {
  static override properties = {
    section: { attribute: false }, layout: { attribute: false }, dashboard: { attribute: false }, ctx: { attribute: false }, canUndo: { type: Boolean }, phone: { type: Boolean, reflect: true }, floor: { type: String },
    start: { type: String }, tool: { state: true }, chosen: { state: true }, ground: { state: true }, again: { state: true }, aligned: { state: true }, opened: { state: true },
    whole: { state: true }, draft: { state: true }, pointing: { state: true }, lifted: { state: true }, notice: { state: true }, spoken: { state: true }, names: { state: true },
    stands: { state: true }, crowded: { state: true }, room: { state: true }, upright: { state: true }, byHand: { state: true }, marked: { state: true }, linking: { state: true }, reached: { state: true },
  };

  /** The section as it is shown, with its plan. */
  declare section: Section | null;
  declare layout: HubLayout | null;
  /** The dashboard that is made by itself, for what a tap can open as a pop-up. */
  declare dashboard: Dashboard | null;
  declare ctx: UiContext | null;
  declare canUndo: boolean;
  declare phone: boolean;
  /** The floor that is shown first, by its id. */
  declare floor: string;
  /** What is open at the beginning: what a floor can begin with. */
  declare start: 'starters' | null;

  private declare tool: Exclude<ToolId, 'ground'>;
  private declare chosen: PlanThing | null;
  /** What lies under the floor is shown in the place of what is chosen. */
  private declare ground: boolean;
  /** What a floor can begin with is shown; null: as nobody said anything of it yet. */
  private declare again: boolean | null;
  private declare aligned: boolean;
  /** On a phone: all of what is chosen is seen, and not only its name. */
  private declare opened: boolean;
  /** Every device that is not on the plan is shown. */
  private declare whole: boolean;
  /** The plan as it would be with what is being moved; null: as it is. */
  private declare draft: PlanNow | null;
  private declare pointing: Pointing | null;
  /** The device that is on its way to the plan. */
  private declare lifted: PointView | null;
  /** Why something could not be done, for in the bar. */
  private declare notice: string;
  private declare spoken: string;
  private declare names: ReadonlyMap<string, Rect>;
  /** Where the texts and the pills of the values stand, in pixels. */
  private declare stands: ReadonlyMap<string, Rect>;
  /** The values that have no room for their number now, by the id of their point. */
  private declare crowded: ReadonlySet<string>;
  /** How much room there is for the plan. */
  private declare room: Size | null;
  private declare upright: boolean;
  /** What was done last was with a finger or the mouse. */
  private declare byHand: boolean;
  /** What the panel points at, of what is chosen. */
  private declare marked: PlanMarkDetail;
  /** The rooms of the plan are being linked, in the place of what is not on it. */
  private declare linking: boolean;
  /** The one of the tools that Tab comes to: where the focus was last. */
  private declare reached: ToolId;

  private readonly model = new PlanModel();
  /** The same, for what is not on the plan. */
  private readonly beside = new PlanModel();
  private readonly zoom = new PlanZoom(this, {
    fit: () => this.fit, slid: () => { this.putBack(); }, settled: () => { this.requestUpdate(); }, moves: () => this.moves(),
    held: () => this.press?.held != null,
  });
  private press: Press | null = null;
  /** What is chosen was put on the plan from elsewhere on the page, and that may be far from it. */
  private arrived = false;
  /** The floor that an example comes in the place of: that is shown as a whole once it is there. */
  private waits: PlanFloor | null = null;
  private series: Series | null = null;
  private inHand: InHand | null = null;
  /** What was chosen when the last drawing was made. */
  private had: PlanThing | null = null;
  /** The tools that were made here, which know what was chosen in them last. */
  private readonly made = new Map<ToolId, PlanTool>();
  /** Where the mouse was last: a browser also tells of one that did not move. */
  private hovered: Spot2 | null = null;
  private resting: ReturnType<typeof setTimeout> | null = null;
  /** A device was lifted from the list: the click that a browser makes of putting it back there is none. */
  private carried = false;
  /** On the page: where a press on the plan was let go of last, for the click that a browser makes of it. */
  private left: Spot2 | null = null;
  /** What can be chosen now, from the back to the front, and the same as its buttons follow each other in the document. */
  private standing: readonly Standing[] = [];
  private buttons: readonly Standing[] = [];
  private fit: Fit | null = null;
  /** The thing that Tab comes to, and the one that takes the focus once it is there. */
  private stop = '';
  private focusing: string | null = null;
  /** The layout with what was told a moment ago, for as long as the one that comes of it is not here. */
  private told: { of: HubLayout; layout: HubLayout } | null = null;
  /** The plan and the places of all tiles, read once from a section. */
  private read: { of: SectionLayout; now: PlanNow } | null = null;
  private sizes: ResizeObserver | null = null;
  private listening = '';
  /** On a phone: what the sheet was about when the plan was last put above it, and whether it was open. */
  private above = '';
  /** What the panel was for when it was drawn last. */
  private about = '';
  /** The plan was drawn as large as there is room for: what a new one can begin with has been brought into sight. */
  private begun = false;
  private stops: (() => void)[] = [];
  /** The last change that could not be, by its group, until the focus goes elsewhere. */
  private refused: string | undefined;

  constructor() {
    super();
    this.section = null;
    this.layout = null;
    this.dashboard = null;
    this.ctx = null;
    this.canUndo = false;
    this.phone = false;
    this.floor = '';
    this.start = null;
    this.tool = 'select';
    this.chosen = null;
    this.ground = false;
    this.again = null;
    this.aligned = true;
    this.opened = false;
    this.whole = false;
    this.draft = null;
    this.pointing = null;
    this.lifted = null;
    this.notice = '';
    this.spoken = '';
    this.names = new Map();
    this.stands = new Map();
    this.crowded = new Set();
    this.room = null;
    this.upright = false;
    this.byHand = false;
    this.marked = {};
    this.linking = false;
    this.reached = 'select';
    // in the panel too, where a tool can be asked for
    this.addEventListener('pointerdown', () => { this.byHand = true; this.left = null; }, true);
    this.addEventListener('click', this.onAnyClick, true);
  }

  static override styles = [sharedStyles, zoomStyles, css`
    :host { display: block; --_line: var(--field-outline-width); }
    /* the plan itself is drawn as it is on the page, but for what a point says of a lock or a door */
    .tools, .offer, .under, .again, .panel, .real, .bubble, .lifted { ${keptLetters} }
    .page { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); align-items: start; }
    .plan { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); min-width: 0; }
    @media (width >= ${GRID_2_MIN_PX}px) {
      :host(:not([phone])) .page { grid-template-columns: minmax(0, 1fr) minmax(0, min(calc(var(--sheet-width) - var(--space-40) - var(--space-20)), 40%)); --_top: var(--_bar, calc(var(--edit-bar-height) + 2 * var(--space-8))); }
      /* it goes by itself under the bar at the top, so that the plan stays in sight beside what is set of it, and what is not on it yet can be dragged there */
      :host(:not([phone])) .panel { position: sticky; top: var(--_top); box-sizing: border-box; max-height: calc(100dvh - var(--_top) - var(--space-16)); overflow: auto; }
    }

    .tools, .under, .side { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); min-width: 0; }
    .under { justify-content: space-between; align-items: start; }
    .side { flex: 1 1 auto; justify-content: flex-end; }
    /* on two lines before anything goes to another row: its text can only be broken off in one place */
    .side > span { flex: 1; min-width: min-content; width: min-content; max-width: max-content; text-align: end; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .tool {
      all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--button-height); padding: 0 var(--space-12) 0 var(--space-10);
      border-radius: var(--shape-full); background: var(--c-surface); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--_line) var(--c-outline-variant); white-space: nowrap;
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); --icon-size: var(--icon-m);
    }
    .tool:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--c-surface)); }
    .tool[aria-pressed="true"] { background: var(--c-secondary-container); color: var(--c-on-secondary-container); box-shadow: none; }
    .align[aria-pressed="true"] { background: var(--c-tertiary-container); color: var(--c-on-tertiary-container); }
    .tool:focus-visible, .chip:focus-visible, .peek:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    /* the line before the last tool lies in the gap: at the beginning of a row that is outside, where only the ring of the focus is still seen */
    .tools { gap: var(--space-8) var(--space-6); clip-path: inset(calc(-1 * (var(--focus-width) + var(--focus-offset)))); }
    .tool:has(+ .apart) { margin-inline-end: var(--space-8); }
    .apart { position: relative; }
    .apart::before { content: ""; position: absolute; inset-inline-start: calc(-1 * var(--space-8)); height: var(--icon-l); border-inline-start: var(--_line) solid var(--c-outline-variant); }

    .frame {
      position: relative; display: grid; justify-items: center; padding: var(--space-16); border-radius: var(--section-radius); background: var(--section-bg); overflow-x: clip;
      box-shadow: inset 0 0 0 var(--_line) var(--c-primary); --_height: var(--plan-height);
    }
    :host([phone]) .frame { padding: var(--space-8); --_height: var(--plan-height-phone); }
    /* how much room there is; it is never seen */
    .ruler { width: 100%; height: var(--_height); margin-bottom: calc(-1 * var(--_height)); visibility: hidden; pointer-events: none; }
    .stage { position: relative; width: var(--_w); height: var(--_h); -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    .lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; transform-origin: 0 0; fill: none; border-radius: var(--plan-radius); }
    .lines * { vector-effect: non-scaling-stroke; }
    .grid { stroke: color-mix(in srgb, var(--plan-line) 32%, transparent); }
    .guide { stroke: var(--plan-guide); stroke-width: var(--plan-pen-width); stroke-dasharray: var(--plan-dash); }
    .outline { stroke: var(--plan-pen-line); stroke-width: var(--plan-pen-width); fill: color-mix(in srgb, var(--plan-pen-line) var(--state-hover), transparent); }
    .outline.line { stroke-width: calc(var(--plan-pen-width) + var(--plan-wall-width)); }

    .things, .over, .hand { position: absolute; inset: 0; }
    /* how wide all of it is, for what would stick out: each thing has a width of its own */
    .things { --_wide: var(--_w); }
    /* only what is in it can be touched */
    .over { pointer-events: none; }
    .over > :is(.hand, .corner) { pointer-events: auto; }
    .zoomed :is(.things, .over) { overflow: hidden; }
    .offer { min-width: 0; }
    .hand { touch-action: none; cursor: crosshair; }
    .hand:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); border-radius: var(--plan-radius); }
    .drawing .things { touch-action: none; cursor: crosshair; }
    .drawing .thing { pointer-events: none; }
    .thing, .corner { all: unset; box-sizing: border-box; position: absolute; left: var(--_x); top: var(--_y); translate: -50% -50%; cursor: pointer; }
    /* a strip of light is longer than what is touched, as far to either side */
    .thing { width: var(--_w); height: var(--_h); display: grid; grid-template: 100% / 100%; place-items: center; border-radius: var(--shape-sm); }
    .thing.point { border-radius: var(--shape-full); touch-action: none; }
    .thing[aria-pressed="true"] { cursor: move; touch-action: none; }
    .thing.point[aria-pressed="true"]::before {
      content: ""; position: absolute; inset: 0; border-radius: var(--shape-full); border: var(--plan-pen-width) dashed var(--plan-guide);
    }
    .thing:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .thing.point:focus-visible { outline-offset: 0px; }
    .corner { width: var(--_reach); height: var(--_reach); display: grid; place-items: center; border-radius: var(--shape-full); touch-action: none; cursor: nwse-resize; }
    .corner:is([data-corner="1"], [data-corner="3"]) { cursor: nesw-resize; }
    /* one that goes any way by itself */
    .corner.loose { cursor: move; }
    .corner::before { content: ""; }
    .corner::before, .mark:is([data-look="corner"], [data-look="first"]) {
      box-sizing: border-box; width: var(--plan-corner-size); height: var(--plan-corner-size); border-radius: var(--shape-full);
      background: var(--plan-corner-bg); border: var(--plan-pen-width) solid var(--plan-pen-line);
    }
    .corner.marked::before, .mark[data-look="first"] { background: var(--plan-pen-line); }
    .mark { position: absolute; left: var(--_x); top: var(--_y); translate: -50% -50%; pointer-events: none; }
    .mark[data-look="cross"] { display: grid; place-items: center; width: var(--plan-cross-size); height: var(--plan-cross-size); }
    .mark[data-look="cross"]::before, .mark[data-look="cross"]::after { content: ""; grid-area: 1 / 1; background: var(--plan-pen-line); }
    .mark[data-look="cross"]::before { width: 100%; height: var(--plan-pen-width); }
    .mark[data-look="cross"]::after { width: var(--plan-pen-width); height: 100%; }
    .corner:focus-visible::before { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    /* what a finger chose has the focus too, and is marked already */
    .byhand :is(.thing, .hand):focus-visible { outline: none; }

    .dot, .sign { box-sizing: border-box; display: grid; place-items: center; width: var(--_size); height: var(--_size); border-radius: var(--shape-full); }
    .dot { --_size: var(--plan-dot); background: var(--plan-floor); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-ring); }
    .dot.on { background: var(--_colour, var(--plan-glow-warm)); border: var(--plan-dot-edge) solid var(--plan-floor); box-shadow: 0 0 0 var(--plan-dot-ring) var(--plan-ring); }
    .dot.small { --_size: var(--plan-dot-small); }
    .dot.large { --_size: var(--plan-dot-large); }
    .strip { width: var(--_long); height: var(--plan-strip); border-radius: var(--shape-full); background: var(--plan-floor); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-ring); }
    /* two lines around it, as a dot has them: it is too thin for one within */
    .strip.on { background: var(--_colour, var(--plan-glow-warm)); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-floor), 0 0 0 calc(var(--plan-dot-edge) + var(--plan-dot-ring)) var(--plan-ring); }
    .strip.upright { width: var(--plan-strip); height: var(--_long); }
    .sign { --_size: var(--plan-icon); background: var(--plan-pill-bg); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--plan-dot-edge) var(--plan-pill-line); --icon-size: var(--icon-m); }
    .sign.small { --_size: var(--plan-icon-small); --icon-size: var(--icon-s); }
    .sign.large { --_size: var(--plan-icon-large); --icon-size: var(--icon-l); }
    .sign.on { background: var(--c-primary-container); color: var(--c-on-primary-container); }
    .sign.warn, .sign.alarm { background: var(--chip-alert-bg); color: var(--chip-alert-fg); }
    .sign.away, .sign.gone, .dot.away { opacity: var(--tile-unavailable-opacity); }
    .real {
      position: absolute; top: calc(50% + var(--space-20)); display: flex; align-items: center; gap: var(--space-4); padding: var(--space-2) var(--space-8); border-radius: var(--shape-full);
      background: var(--plan-real-bg); color: var(--plan-real-fg); font-size: var(--plan-name-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); white-space: nowrap;
      --icon-size: var(--icon-xs); translate: var(--_aside, 0px) var(--_down, 0px);
    }
    .real.out { visibility: hidden; }
    /* on the edge it stays on the plan, so that a phone is not made wider by it */
    .stage:not(.zoomed) .real { translate: clamp(calc(50% - var(--_x)), var(--_aside, 0px), calc(var(--_wide) - var(--_x) - 50%)) var(--_down, 0px); }
    .bubble {
      position: absolute; left: var(--_x); top: var(--_y); z-index: var(--layer-box-top); pointer-events: none; width: max-content; max-width: 100%; box-sizing: border-box; padding: var(--space-4) var(--space-12);
      border-radius: var(--shape-sm); background: var(--c-primary); color: var(--c-on-primary); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
      translate: clamp(calc(-1 * var(--_x)), -50%, calc(var(--_w) - var(--_x) - 100%)) 0;
    }
    .bubble.above { translate: clamp(calc(-1 * var(--_x)), -50%, calc(var(--_w) - var(--_x) - 100%)) -100%; }
    .lifted {
      position: fixed; left: var(--_x); top: var(--_y); z-index: var(--layer-drag); translate: -50% -50%; pointer-events: none; display: flex; align-items: center; gap: var(--space-8);
      padding: var(--space-6) var(--space-20) var(--space-6) var(--space-6); border-radius: var(--shape-full); background: var(--plan-pill-bg); color: var(--c-on-surface); box-shadow: var(--shadow-overlay);
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); white-space: nowrap;
    }

    .again { position: relative; display: grid; scroll-margin-block-end: var(--space-24); }
    :host([phone]) .again { scroll-margin-block-end: calc(var(--nav-bar-height) + var(--space-16)); }
    .again.open { padding: var(--space-20); border-radius: var(--section-radius); background: var(--section-bg); }
    .again.closed { justify-items: start; }
    .again.open > mh-button { position: absolute; top: var(--space-8); inset-inline-end: var(--space-8); }

    .panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); min-width: 0; padding: var(--space-20); border-radius: var(--sheet-radius); background: var(--sheet-bg); color: var(--sheet-fg); }
    .chosen { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); min-width: 0; }
    .head { display: flex; align-items: center; gap: var(--space-12); min-width: 0; }
    .head > mh-button { margin-inline-start: auto; }
    .peek { all: unset; box-sizing: border-box; cursor: pointer; flex: 1; display: flex; align-items: center; gap: var(--space-12); min-width: 0; min-height: var(--target-min); border-radius: var(--shape-lg); }
    .box { flex: none; display: grid; place-items: center; width: var(--sheet-icon-box); height: var(--sheet-icon-box); border-radius: var(--shape-full); background: var(--c-primary); color: var(--c-on-primary); }
    .title { display: grid; min-width: 0; }
    .title b { font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .title span { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    /* it stays beside what is moved, and the plan above it can still be used */
    .sheet {
      position: fixed; inset-inline: 0; bottom: 0; z-index: var(--layer-sheet); overflow: auto; overscroll-behavior: contain;
      /* half of the plan is still seen between it and the bar at the top, unless the screen is so low that nothing would be left of the sheet */
      max-height: clamp(40%, calc(100% - var(--plan-height-phone) / 2 - var(--_bar, var(--edit-bar-height)) - var(--space-8)), var(--sheet-wide-phone-height));
      padding: var(--space-12) var(--space-16) calc(var(--space-12) + env(safe-area-inset-bottom)); border-end-start-radius: 0; border-end-end-radius: 0; box-shadow: var(--shadow-overlay);
    }
    /* the bar with the dashboards lies over the end of the page */
    :host([phone]) .panel:not(.sheet) { --_under: var(--nav-bar-height); }
    /* while something is drawn for what is in it */
    .sheet.aside { display: none; }
    /* so the end of the page can be seen above it */
    .page.under-sheet { padding-bottom: var(--sheet-wide-phone-height); }
    .todo { display: grid; gap: var(--space-8); min-width: 0; }
    .chosen + .todo { padding-top: var(--space-20); border-top: var(--_line) solid var(--c-outline-variant); }
    h3 { display: flex; align-items: center; gap: var(--space-12); margin: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-strong); }
    .count { display: grid; place-items: center; min-width: var(--icon-l); min-height: var(--icon-l); padding: 0 var(--space-6); box-sizing: border-box; border-radius: var(--shape-full); background: var(--c-secondary-container); color: var(--c-on-secondary-container); font-size: var(--type-label-m-size); }
    .todo p { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .chips { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .chip {
      all: unset; box-sizing: border-box; cursor: grab; min-height: var(--target-min); max-width: 100%; display: inline-flex; align-items: center; padding: 0 var(--space-16); border-radius: var(--shape-md);
      box-shadow: inset 0 0 0 var(--_line) var(--c-outline-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
    }
    .chip:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .chip.more { cursor: pointer; }
    @media (forced-colors: active) { .dot, .strip, .mark, .corner.marked::before { forced-color-adjust: none; } }
  `];

  // ----- the plan as it is, and as it is shown -----

  /** The layout with everything that was done here. */
  private get known(): HubLayout | null {
    return this.told?.of === this.layout ? this.told.layout : this.layout;
  }

  private get own(): { where: PlanWhere; section: SectionLayout } | null {
    for (const { id, sections } of this.known?.dashboards ?? []) {
      const section = sections?.find((one) => one.id === this.section?.id);
      if (section) return { where: { dashboardId: id, sectionId: section.id }, section };
    }
    return null;
  }

  /** The plan as it is stored, with the places of every tile, also of one whose device is gone. */
  private get now(): PlanNow | null {
    const section = this.own?.section;
    if (!section?.plan) return null;
    if (this.read?.of !== section) this.read = { of: section, now: { view: section.plan, spots: Object.fromEntries(section.tiles.map(({ id, at }) => [id, at ?? []])) } };
    return this.read.now;
  }

  private get shown(): PlanNow | null {
    return this.draft ?? this.now;
  }

  private get shownFloor(): PlanFloor | null {
    return shownFloor(this.shown?.view, this.floor) ?? null;
  }

  /** The section with the plan as it is shown. */
  private sectionWith({ view, spots }: PlanNow): Section {
    const section = this.section!;
    const placed = section.tiles.flatMap(({ id }) => (spots[id]?.length ? [[id, spots[id]] as const] : []));
    return { ...section, plan: { view, spots: Object.fromEntries(placed), gone: (section.plan?.gone ?? []).map((tile) => ({ ...tile, spots: spots[tile.tileId] ?? [] })) } };
  }

  // ----- telling of a change -----

  private report(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** Tells a change, and goes on from what comes of it: whoever holds the layout gives that back a moment later. */
  private tell(edit: LayoutEdit, group?: string): void {
    const { layout, known } = this;
    if (layout && known) {
      this.told = { of: layout, layout: applyEdit(known, edit) };
      // a change that was not taken never comes back
      setTimeout(() => { this.forget(); });
      this.requestUpdate();
    }
    this.report('plan-edit', { edit, ...(group ? { group } : {}) } satisfies PlanEditDetail);
  }

  private forget(): void {
    if (this.known !== this.layout) this.requestUpdate();
    this.told = null;
  }

  private say(text: string): void {
    this.spoken = heardAgain(this.spoken, text);
  }

  /** `again`: whether it is heard when that is the reason already; not while a finger or a row of keys goes on where it cannot be. */
  private refuse(text: string, again = true): false {
    if (again || this.notice !== text) this.say(text);
    this.notice = text;
    return false;
  }

  private refuseFor(no: DrawNo, t: Translate, again = true): void {
    if (no === 'gone') return;
    const [key, max] = REFUSALS[no];
    this.refuse(max === undefined ? t(key) : t(key, { max }), again);
  }

  /** Why the layout would not take this plan; null when it is for nothing that somebody has to know. */
  private whyNot(to: PlanNow, t: Translate): string | null {
    const { floors } = to.view;
    if (floors.length > PLAN_LIMITS.floors) return t('plan.floor.max');
    if (floors.some(({ rooms }) => rooms.length > PLAN_LIMITS.rooms)) return t('plan.no.rooms', { max: PLAN_LIMITS.rooms });
    if (floors.some(({ shapes, items, doors, texts }) => shapes.length + items.length + doors.length + texts.length > PLAN_LIMITS.parts)) return t('plan.no.count', { max: PLAN_LIMITS.parts });
    if (Object.values(to.spots).some(({ length }) => length > PLAN_LIMITS.spots)) return t('plan.more.max');
    const [was, is] = [this.now!, to].map(({ view, spots }) => planBytes(view, Object.values(spots))) as [number, number];
    if (is <= was) return null;
    if (is > PLAN_LIMITS.bytes) return t('plan.full');
    return housePlans(this.known!).bytes - was + is > PLAN_LIMITS.houseBytes ? t('plan.limit.house') : null;
  }

  /** Whether what cannot be was not said of this row of changes yet, such as of the letters that are typed in one field. */
  private anew(group?: string): boolean {
    const anew = group === undefined || group !== this.refused;
    this.refused = group;
    return anew;
  }

  /** The focus goes elsewhere. Going from one field to the next within one part is told to nobody around it, so what brings the focus there counts too. */
  private readonly onElsewhere = (event: Event): void => {
    if (event.type !== 'keydown' || (event as KeyboardEvent).key === 'Tab') this.refused = undefined;
  };

  /** Whether the layout takes this change; when it does not, it is said why. */
  private fits(edit: LayoutEdit, to: PlanNow, group?: string): boolean {
    const { known, ctx } = this;
    if (!known || !ctx) return false;
    if (applyEdit(known, edit) !== known) return true;
    const why = this.whyNot(to, ctx.t);
    if (why !== null) this.refuse(why, this.anew(group));
    return false;
  }

  /** The one place where the plan is changed, with everything that goes along with it. True: it is as it was asked. */
  private keep(to: PlanNow, { group, said }: { group?: string | undefined; said?: string | undefined } = {}): boolean {
    const { now, own } = this;
    if (!now || !own) return false;
    const settled = settledNow(now, to);
    const change = changeOf(now, settled);
    if (!change) return true;
    const edit: LayoutEdit = { type: 'set-plan', ...own.where, ...change };
    if (!this.fits(edit, settled, group)) return false;
    this.notice = '';
    this.tell(edit, group);
    if (said) this.say(said);
    return true;
  }

  /** What was drawn, or was done to the drawing. `spots`: those of all tiles, when they are not as they were. */
  private draw(drawn: Drawn, { spots, ...how }: Omit<PlanDrawDetail, 'drawn'> = {}): boolean {
    const { now, ctx } = this;
    if (!now || !ctx) return false;
    if (drawn.ok) return this.keep({ view: drawn.view, spots: spots ?? now.spots }, how);
    this.refuseFor(drawn.no, ctx.t, this.anew(how.group));
    return false;
  }

  // ----- what the parts around the plan report -----

  private readonly onEdit = (event: Event): void => {
    event.stopPropagation();
    this.flush();
    const { edit, group, said } = (event as CustomEvent<PlanEditDetail>).detail;
    const { now, shownFloor: before } = this;
    if (!now) return;
    if (edit.type !== 'set-plan' || edit.plan === null) this.tell(edit, group);
    else if (this.keep({ view: edit.plan ?? now.view, spots: { ...now.spots, ...edit.at } }, { group, said }) && (event.composedPath()[0] as Element).localName === 'mh-plan-starters') this.waits = before;
  };

  private readonly onDraw = (event: Event): void => {
    event.stopPropagation();
    this.flush();
    const { drawn, ...how } = (event as CustomEvent<PlanDrawDetail>).detail;
    const { chosen, opened } = this;
    // a room that was made of a shape is what is chosen from then on, in the panel that it was asked for in
    if (!this.draw(drawn, how)) event.preventDefault();
    else if (drawn.ok && drawn.part && chosen && chosen.kind !== 'point' && !isSame(drawn.part, chosen)) { this.choose(drawn.part); this.opened = opened; }
  };

  private readonly onOutline = (event: Event): void => {
    event.stopPropagation();
    const { done } = (event as CustomEvent<PlanOutlineDetail>).detail;
    if (!done) {
      if (this.inHand?.asked) this.putAway();
      return;
    }
    this.flush();
    this.notice = '';
    // the panel that asks is open, and still is when the screen becomes that of a phone meanwhile
    this.opened = true;
    if (!this.use('shape', done)) done(null);
  };

  private readonly onMark = (event: Event): void => {
    event.stopPropagation();
    this.marked = (event as CustomEvent<PlanMarkDetail>).detail;
  };

  private readonly onLink = (event: CustomEvent<{ list: boolean }>): void => {
    event.stopPropagation();
    this.linking = event.detail.list;
  };

  private readonly onFloor = (event: Event): void => {
    event.stopPropagation();
    this.flush();
    const { id } = (event as CustomEvent<{ id: string }>).detail;
    // one that could not be added is not there to be shown
    if (this.notice !== '' && !this.now?.view.floors.some((floor) => floor.id === id)) return;
    if (id === this.shownFloor?.id) return;
    this.choose(null);
    this.showFloor(id);
  };

  private showFloor(id: string): void {
    this.floor = id;
    this.zoom.fit(true);
    this.report('plan-floor', { id });
  }

  /** The change after a yes to what was asked with `plan-ask`, to the plan as it is by then; null when it cannot be done any more. */
  answer(ask: PlanAsk): LayoutEdit | null {
    this.flush();
    const { now, own, ctx } = this;
    const edit = now && own && ctx ? planAnswer(ask, now.view, own.where, ctx.t) : null;
    if (edit && ask.what === 'start-over') this.waits = this.shownFloor;
    return edit;
  }

  private readonly onAsk = (event: Event): void => {
    this.flush();
    const ask = (event as CustomEvent<PlanAskDetail>).detail;
    const { now, own, ctx } = this;
    if (ask.what !== 'start-over' || !now || !own || !ctx) return;
    // what would not fit is not asked first
    const answer = planAnswer(ask, now.view, own.where, ctx.t);
    if (answer?.type === 'set-plan' && answer.plan && !this.fits(answer, { ...now, view: answer.plan })) event.stopPropagation();
    else this.notice = '';
  };

  private readonly onGround = (event: Event): void => {
    event.stopPropagation();
    this.showGround();
  };

  private showGround(): void {
    this.flush();
    this.putAway();
    this.chosen = null;
    this.linking = false;
    this.ground = true;
    this.opened = true;
  }

  private readonly onOff = (event: Event): void => {
    event.stopPropagation();
    this.takeAway();
  };

  private readonly onMore = (event: Event): void => {
    event.stopPropagation();
    this.placeAgain((event as CustomEvent<{ floor: string }>).detail.floor);
  };

  private readonly onNo = (event: Event): void => {
    event.stopPropagation();
    const { no, group } = (event as CustomEvent<{ no: DrawNo; group?: string }>).detail;
    if (this.ctx) this.refuseFor(no, this.ctx.t, this.anew(group));
  };

  private readonly onUndo = (event: Event): void => {
    event.stopPropagation();
    this.putBack();
    this.flush();
    this.leaveField();
    this.notice = '';
    const { tool } = this.inHand ?? {};
    if (tool?.busy?.()) {
      tool.undo?.();
      // there is nothing left to take back, so the button that has the focus goes off
      if (!tool.busy() && !this.canUndo && this.shadowRoot!.activeElement?.localName === 'mh-edit-bar') this.focusing = HAND;
      this.requestUpdate();
      return;
    }
    this.report('plan-undo');
    this.forget();
  };

  private get undoable(): boolean {
    return this.canUndo || this.series !== null || this.inHand?.tool.busy?.() === true;
  }

  /** As the button does; also when nothing has the focus, as after a tap beside the plan. A text field has an undo of its own. */
  private readonly onUndoKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || this.press || !this.undoable) return;
    const [from] = event.composedPath();
    if (from !== document.body && !event.composedPath().includes(this)) return;
    if (from instanceof HTMLTextAreaElement || (from instanceof HTMLInputElement && !['range', 'checkbox', 'radio'].includes(from.type))) return;
    event.preventDefault();
    this.onUndo(event);
  };

  private readonly onDone = (event: Event): void => {
    event.stopPropagation();
    this.putBack();
    this.flush();
    this.leaveField();
    this.putAway();
    this.made.clear();
    this.report('plan-done');
  };

  // ----- choosing -----

  /** Also takes the focus there, so that the keys are for it. */
  private choose(thing: PlanThing | null, focus = true): void {
    this.flush();
    this.chosen = thing;
    this.linking = this.ground = this.opened = false;
    if (!thing) return;
    this.stop = keyOf(thing);
    if (focus) this.focusing = this.stop;
  }

  /** The button for it takes the focus away with it, so that goes back to what it was opened with. */
  private close(): void {
    const { ground } = this;
    this.letGo();
    if (ground) this.focusTool('ground');
  }

  private focusTool(id: ToolId): void {
    this.renderRoot.querySelectorAll<HTMLElement>('.tools .tool')[TOOLS.findIndex((tool) => tool.id === id)]?.focus();
  }

  private letGo(): void {
    this.flush();
    const { chosen } = this;
    this.chosen = null;
    this.ground = false;
    if (chosen) this.focusing = keyOf(chosen);
  }

  private take(tool: ToolId): void {
    this.flush();
    this.notice = '';
    this.reached = tool;
    if (tool !== 'ground') {
      this.ground = false;
      this.use(tool);
    } else if (this.ground) this.letGo();
    else this.showGround();
  }

  private takeAway(): void {
    this.flush();
    const { chosen, now, shownFloor: floor } = this;
    if (!chosen || !now || !floor) return;
    const at = this.standing.findIndex(({ thing }) => isSame(thing, chosen));
    const next = this.standing[at + 1] ?? this.standing[at - 1];
    if (!this.keep(removeThing(now, floor.id, chosen), { said: this.ctx!.t('plan.drew.removed', { name: this.nameOf(chosen) }) })) return;
    this.chosen = null;
    this.stop = next ? keyOf(next.thing) : '';
    if (next) this.focusing = this.stop;
    else this.focusTool(this.tool);
  }

  // ----- a tool that draws -----

  /** Takes a tool, for as long as nobody takes another one; one that draws has the focus on the plan. `asked`: who wants an outline from it. */
  private use(id: Exclude<ToolId, 'ground'>, asked?: NonNullable<PlanOutlineDetail['done']>): boolean {
    const make = TOOLS.find((one) => one.id === id)?.make;
    if (asked && !make) return false;
    // it is in the hand already
    if (make && !asked && this.inHand && !this.inHand.asked && this.tool === id) {
      if (this.inHand.tool.offer) this.renderRoot.querySelector<HTMLElement>('.offer > *')?.focus();
      else this.focusing = HAND;
      this.requestUpdate();
      return true;
    }
    this.stopTool();
    this.tool = id;
    if (!make) return true;
    const tool = this.made.get(id) ?? make();
    this.made.set(id, tool);
    // it makes something new, unless that is for what is chosen
    if (!asked) this.chosen = null;
    const request = asked ? { of: this.chosen, done: asked } : null;
    const host = this.hostOf(id, request && ((points) => {
      // it was finished, so nobody has to hear that it was not
      if (this.inHand) this.inHand.asked = null;
      this.putAway();
      const told = request.done(points);
      if (told && request.of?.kind === 'point' && this.now) this.keep(withSpot(this.now, request.of.id, told.change), told);
    }));
    this.inHand = { tool, host, floor: this.shownFloor?.id ?? '', asked: request };
    if (!tool.offer) this.focusing = HAND;
    tool.begin(host);
    return true;
  }

  /** What was not finished is gone. */
  private stopTool(): void {
    const { inHand } = this;
    if (!inHand) return;
    this.inHand = null;
    this.pointing = null;
    inHand.tool.stop();
    inHand.asked?.done(null);
  }

  /** No tool that draws any more: the focus goes back to what is chosen, or to its button. */
  private putAway(): void {
    if (!this.inHand) return;
    const { tool, chosen } = this;
    const had = this.shadowRoot!.activeElement?.closest('.over, .offer') != null;
    this.use('select');
    if (this.focusing === HAND) this.focusing = null;
    if (!had) return;
    if (chosen) this.focusing = keyOf(chosen);
    else this.focusTool(tool);
  }

  private hostOf(id: ToolId, give: ToolHost['give']): ToolHost {
    return {
      t: this.ctx!.t,
      view: () => this.now!.view, spots: () => this.now!.spots, floor: () => this.shownFloor!,
      middle: () => this.middle, reach: () => this.units(TOUCH / 2), keys: () => !this.byHand,
      snap: (at, event) => this.snapFor(id, at, event?.altKey === true),
      show: (at) => { if (at) this.showAt(at, { guides: [], beside: null }); else this.pointing = null; },
      commit: (drawn, said, group) => this.draw(drawn, { said, group }),
      choose: (part, field = false) => {
        this.use('select');
        this.choose(part, !field);
        if (part && field) { this.opened = true; void this.toField(); }
      },
      give, say: (text) => { this.say(text); },
      redraw: () => { this.requestUpdate(); },
    };
  }

  /** A shape goes to the lines of the rooms and the other shapes, and what is small to those of everything. */
  private snapFor(id: ToolId, [x, y]: PlanPoint, alt: boolean): PlanPoint {
    const floor = this.shownFloor;
    if (!floor) return [x, y];
    const jump = this.jump({ x, y, w: 0, h: 0 }, { kind: id === 'shape' ? 'shape' : 'text', id: '' }, alt, floor);
    this.showAt([jump.x, jump.y], jump);
    return [Math.round(jump.x), Math.round(jump.y)];
  }

  /** Where the keys go comes into sight; where the mouse or a finger is that already is. */
  private showAt(at: PlanPoint, to: Pick<Snapped, 'guides' | 'beside'>): void {
    this.pointTo({ x: at[0], y: at[1], w: 0, h: 0 }, to);
    if (!this.byHand) this.slideTo(at);
  }

  /** A finger chooses something else before the field is left, and some browsers say nothing of a field that goes with its panel. */
  private leaveField(): void {
    const { now } = this;
    if (now) this.renderRoot.querySelector('mh-plan-props')?.leaveField(now);
  }

  private async toField(): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector('mh-plan-props')?.toField();
  }

  /** To what comes first in the panel of what is chosen: with Tab all that stands around the plan is in between. */
  private async toPanel(): Promise<void> {
    this.opened = true;
    await this.updateComplete;
    await this.renderRoot.querySelector('mh-plan-props')?.toFirst();
  }

  /** From its panel back to what is chosen; in a field for text the keys are for that. */
  private readonly onPanelKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.chosen || event.composedPath()[0] instanceof HTMLInputElement) return;
    event.preventDefault();
    event.stopPropagation();
    this.goTo(keyOf(this.chosen));
  };

  /** Out of what there is to choose from, back to the row of tools. */
  private readonly onOfferKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.putAway();
  };

  /** What it had not finished was of another floor, or for something that is no longer chosen. */
  private followTool(): void {
    const { inHand } = this;
    const id = this.shownFloor?.id;
    if (!inHand || (inHand.floor === id && (!inHand.asked || isSame(inHand.asked.of, this.chosen)))) return;
    const { tool, focusing } = this;
    this.stopTool();
    this.use(id === undefined || inHand.asked ? 'select' : tool);
    // the plan has the focus still when it had it, and who took another floor is at the row of floors
    this.focusing = focusing;
  }

  /** Tells the tool in the hand what a finger or the mouse does there. */
  private toTool(does: 'down' | 'move' | 'up', event: PointerEvent): void {
    this.byHand = true;
    this.inHand?.tool[does](this.unitsAt({ x: event.clientX, y: event.clientY }), event);
  }

  /** Only a mouse moves with nothing down: a finger that still is had a press that something else ended. */
  private readonly onHover = (event: PointerEvent): void => {
    const { hovered } = this;
    if (!this.inHand || this.press || !event.isPrimary || event.pointerType === 'touch' || event.buttons !== 0) return;
    this.hovered = { x: event.clientX, y: event.clientY };
    if (hovered && apart(hovered, this.hovered) === 0) return;
    this.toTool('move', event);
  };

  private readonly onOut = (): void => {
    if (!this.inHand || this.press) return;
    this.hovered = this.pointing = null;
    this.inHand.tool.leave?.();
  };

  /** The mouse that is let go of beside the plan left it while it was down, and does not do that again. */
  private outAt(at: Spot2): void {
    if (!this.overStage(at)) this.onOut();
  }

  // ----- in pixels and in units -----

  /** Where that place on the page is on the floor, also beside it. */
  private unitsAt({ x, y }: Spot2): PlanPoint {
    const { fit } = this;
    const origin = this.stage?.getBoundingClientRect();
    return fit && origin ? this.unitsIn({ x: x - origin.left, y: y - origin.top }, fit) : [0, 0];
  }

  private unitsIn({ x, y }: Spot2, { unit, turned, floor }: Fit): PlanPoint {
    const { zoom, dx, dy } = this.zoom.sight;
    const [across, down] = [(x - dx) / (unit * zoom), (y - dy) / (unit * zoom)];
    return turned ? [down, floor.h - across] : [across, down];
  }

  /** So many pixels in units, as the plan is seen now. */
  private units(px: number): number {
    return this.fit ? px / (this.fit.unit * this.zoom.sight.zoom) : 0;
  }

  /** The other way round for a box. */
  private onScreen({ x, y, w, h }: Rect, fit: Fit): Rect {
    const [a, b] = [toScreen([x, y], fit, this.zoom.sight), toScreen([x + w, y + h], fit, this.zoom.sight)];
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  }

  private inUnits(rect: Rect, fit: Fit): Rect {
    const [a, b] = [this.unitsIn(rect, fit), this.unitsIn({ x: rect.x + rect.w, y: rect.y + rect.h }, fit)];
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
  }

  private thingUnder(at: Spot2): PlanThing | null {
    const { fit, shownFloor: floor } = this;
    if (!fit || !floor) return null;
    const boxes = new Map([...this.stands].map(([id, rect]) => [id, this.inUnits(rect, fit)]));
    const points = this.standing.flatMap(({ point }) => (point ? [{ id: point.id, box: boxes.get(`value:${point.id}`) ?? { x: point.x, y: point.y, w: 0, h: 0 } }] : []));
    return thingAt(floor, points, this.unitsAt(at), this.units(TOUCH / 2), { letters: boxes, prefer: this.chosen });
  }

  // ----- jumping to lines -----

  /** The lines that something can jump to: a room and a shape to each other, everything else to what stands in the rooms and to those. */
  private linesFor(thing: PlanThing | null): (Rect & { id: string })[] {
    const large = thing?.kind === 'room' || thing?.kind === 'shape';
    const kinds: readonly PlanThing['kind'][] = large ? ['room', 'shape'] : ['point', 'room', 'item', 'text'];
    return this.standing.filter((one) => kinds.includes(one.thing.kind) && !isSame(one.thing, thing)).map((one) => ({ ...one.box, id: keyOf(one.thing) }));
  }

  private jump(box: Rect, thing: PlanThing | null, alt: boolean, floor: PlanFloor): Snapped {
    const held = { ...box, x: between(0, Math.max(0, floor.w - box.w), box.x), y: between(0, Math.max(0, floor.h - box.h), box.y) };
    return snapTo(held, this.linesFor(thing), floor, { on: this.aligned && !alt, near: this.units(NEAR) });
  }

  private pointTo(at: Rect, { guides, beside }: Pick<Snapped, 'guides' | 'beside'>): void {
    const { fit, ctx } = this;
    if (!fit || !ctx) return;
    const place = { x: Math.round(at.x), y: Math.round(at.y) };
    const other = beside && this.standing.find(({ thing }) => keyOf(thing) === beside.id);
    const label = other ? ctx.t(`plan.at.${beside.how}`, { ...place, name: other.name }) : ctx.t('plan.at', place);
    const { x, y, w, h } = this.onScreen(at, fit);
    this.pointing = { label, at: { x: x + w / 2, y }, low: y + Math.max(h, h / 2 + TOUCH / 2), guides };
  }

  // ----- with a finger or the mouse -----

  private readonly onDown = (event: PointerEvent): void => {
    if (!event.isPrimary || event.button > 0 || !this.fit) return;
    this.putBack();
    this.flush();
    this.notice = '';
    const at = { x: event.clientX, y: event.clientY };
    const { chosen, inHand } = this;
    const corner = (event.composedPath()[0] as Element | undefined)?.closest?.('.corner') ? this.cornerUnder(at) : null;
    if (inHand) {
      this.begin(event, null, { do: 'tool' });
      this.toTool('down', event);
    } else if (this.tool === 'room') this.begin(event, null, { do: 'draw' });
    else if (corner !== null && chosen && chosen.kind !== 'point') this.begin(event, chosen, { do: 'corner', thing: chosen, corner });
    else {
      const thing = this.thingUnder(at);
      // a room lies under most of the plan: before it is chosen, a finger that moves there is for the page, or for a plan that is zoomed in
      const large = thing?.kind === 'room' || thing?.kind === 'shape';
      const free = thing && (!large || isSame(thing, chosen) || (event.pointerType === 'mouse' && this.zoom.sight.zoom === 1));
      this.begin(event, thing, free ? { do: 'move', thing } : null);
    }
  };

  /** As much of a corner of what is chosen as can be touched: of something small there is something left between them to take hold of. */
  private get cornerReach(): number {
    const { chosen } = this;
    const small = chosen && this.standing.find(({ thing }) => isSame(thing, chosen))?.touch;
    return small ? between(TOUCH / 2, TOUCH, Math.min(small.w, small.h) / 2) : TOUCH;
  }

  /** The corner that is nearest, for several can lie over each other; null in something small where its middle is nearer. */
  private cornerUnder({ x, y }: Spot2): number | null {
    const origin = this.stage!.getBoundingClientRect();
    const at = { x: x - origin.left, y: y - origin.top };
    const off = this.cornerSpots().map((corner) => apart(corner, at));
    const nearest = Math.min(...off);
    if (nearest > CORNER / 2 && this.cornerReach < TOUCH && this.middleBy(at) < nearest) return null;
    return off.indexOf(nearest);
  }

  /** How far the middle of what is chosen is from there, in pixels, for as long as that is in it. */
  private middleBy(at: Spot2): number {
    const { chosen, shown, shownFloor: floor, fit } = this;
    const box = this.standing.find(({ thing }) => isSame(thing, chosen))?.box;
    const outline = chosen && chosen.kind !== 'point' && shown && floor ? this.outlineOfPart(shown, chosen, floor.id) : null;
    return box && outline && fit && within(outline, this.unitsIn(at, fit)) ? apart(middleOf(this.onScreen(box, fit)), at) : Infinity;
  }

  private onChipDown(event: PointerEvent, point: PointView): void {
    if (!event.isPrimary || event.button > 0) return;
    this.putBack();
    this.flush();
    this.begin(event, null, { do: 'place', point }, event.pointerType === 'touch');
  }

  private begin(event: PointerEvent, thing: PlanThing | null, held: Held | null, waits = false): void {
    this.byHand = true;
    this.carried = false;
    const from = { x: event.clientX, y: event.clientY };
    this.press = {
      pointer: event.pointerId, thing, held, from, at: from, alt: event.altKey, begun: false, waits, hold: waits ? setTimeout(() => { this.lift(); }, TOUCH_HOLD_MS) : null,
      start: null, to: null, place: null, room: null, touch: event.pointerType === 'touch',
    };
    for (const [type, listener] of this.hearing) window.addEventListener(type, listener as EventListener, { capture: true, passive: false });
  }

  /** The press is over, whatever came of it. */
  private end(): Press | null {
    const { press } = this;
    if (!press) return null;
    if (press.hold !== null) clearTimeout(press.hold);
    for (const [type, listener] of this.hearing) window.removeEventListener(type, listener as EventListener, true);
    this.press = null;
    this.lifted = null;
    this.pointing = null;
    this.draft = null;
    return press;
  }

  /** What was moved is where it was. */
  private putBack(): void {
    const press = this.end();
    if (press?.held?.do !== 'tool') return;
    // a finger that showed something is not over the plan any more once it is for something else
    if (press.touch && press.begun) this.onOut();
    else this.outAt(press.at);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const { press } = this;
    if (!press || event.pointerId !== press.pointer) return;
    press.at = { x: event.clientX, y: event.clientY };
    if (event.pointerType === 'mouse' && event.buttons === 0) { this.putBack(); return; }
    press.alt = event.altKey;
    if (press.held?.do === 'tool') { press.begun = true; this.toTool('move', event); return; }
    if (!press.begun) {
      if (Math.hypot(press.at.x - press.from.x, press.at.y - press.from.y) <= DRAG_THRESHOLD_PX) return;
      // it scrolls the page, or slides the plan
      if (press.waits && press.hold !== null) this.putBack();
      if (!press.held || press.waits) return;
      this.lift();
    } else this.follow();
  };

  /** From here on it moves. */
  private lift(): void {
    const { press, now } = this;
    if (!press?.held || press.begun || !now) return;
    if (press.hold !== null) clearTimeout(press.hold);
    press.hold = null;
    press.begun = true;
    press.start = now;
    if (press.held.do === 'move' && !isSame(press.held.thing, this.chosen)) this.choose(press.held.thing, false);
    if (press.held.do === 'place') { this.lifted = press.held.point; this.carried = true; }
    this.follow();
  }

  /** The picture as it is with the finger where it is. */
  private follow(): void {
    const { press, fit, shownFloor: floor } = this;
    if (!press?.held || !press.start || !fit || !floor) return;
    const { held, start, alt } = press;
    const [from, at] = [this.unitsAt(press.from), this.unitsAt(press.at)];
    const by: PlanPoint = [at[0] - from[0], at[1] - from[1]];
    if (held.do === 'move') this.followThing(press, held.thing, by, floor);
    else if (held.do === 'corner') {
      const corner = this.cornersOf(start, held.thing, floor.id)[held.corner];
      if (!corner) return;
      const { x, y, guides, beside } = this.jump({ x: corner[0] + by[0], y: corner[1] + by[1], w: 0, h: 0 }, held.thing, alt, floor);
      const drawn = setCorner(start.view, floor.id, held.thing, held.corner, [x, y], start.spots);
      // where it can go again there is nothing to say any more
      if (drawn.ok) { this.notice = ''; this.showWith(press, { ...start, view: drawn.view }); }
      else this.refuseFor(drawn.no, this.ctx!.t, false);
      this.pointTo({ x, y, w: 0, h: 0 }, { guides, beside });
    } else if (held.do === 'draw') {
      const [one, other] = [from, at].map(([x, y]) => this.jump({ x, y, w: 0, h: 0 }, { kind: 'room', id: '' }, alt, floor)) as [Snapped, Snapped];
      press.room ??= { id: freshIds(start.view)(), name: newRoomName(floor, this.ctx!.t), shape: { x: 0, y: 0, w: 0, h: 0 } };
      this.showWith(press, withRoom(start, floor.id, { ...press.room, shape: roomBetween([one.x, one.y], [other.x, other.y], floor) }));
      this.pointTo({ x: other.x, y: other.y, w: 0, h: 0 }, other);
    } else {
      this.requestUpdate();
      const inside = at[0] >= 0 && at[1] >= 0 && at[0] <= floor.w && at[1] <= floor.h && this.overStage(press.at);
      const jump = inside ? this.jump({ x: at[0], y: at[1], w: 0, h: 0 }, { kind: 'point', id: '' }, alt, floor) : null;
      press.place = jump && [Math.round(jump.x), Math.round(jump.y)];
      if (jump) this.pointTo({ x: jump.x, y: jump.y, w: 0, h: 0 }, jump);
      else this.pointing = null;
    }
  }

  /** The plan was changed elsewhere while something is moved here: from now on that is done to the plan as it is now. */
  private goOn(): void {
    const { press, series, now } = this;
    if (press?.start && press.start !== now) {
      [press.start, press.to, press.room] = [now, null, null];
      this.draft = this.pointing = null;
      this.follow();
    }
    if (!series || series.start === now) return;
    const to = now && this.put(now, series.thing, series.corner, series.aim);
    if (now && to !== null && typeof to !== 'string') {
      this.series = { ...series, start: now, to };
      this.draft = settledNow(now, to);
    } else this.drop();
  }

  private followThing(press: Press, thing: PlanThing, by: PlanPoint, floor: PlanFloor): void {
    const start = press.start!;
    const box = boxOfThing(start, floor.id, thing);
    if (!box) return;
    const asked = { ...box, x: box.x + by[0], y: box.y + by[1] };
    // a door has a wall to go along, and no other line
    const jump = thing.kind === 'door' ? { ...asked, guides: [], beside: null } : this.jump(asked, thing, press.alt, floor);
    const moved = moveThing(start, floor.id, thing, [jump.x, jump.y]);
    if (typeof moved === 'string') { this.refuseFor(moved, this.ctx!.t, false); return; }
    this.notice = '';
    this.showWith(press, moved);
    this.pointTo(boxOfThing(moved, floor.id, thing)!, jump);
  }

  private showWith(press: Press, to: PlanNow): void {
    press.to = to;
    this.draft = settledNow(press.start!, to);
  }

  /** What is seen through the box of the plan, and no more than that. */
  private overStage({ x, y }: Spot2): boolean {
    const origin = this.stage?.getBoundingClientRect();
    return !!origin && !!this.fit && x >= origin.left && y >= origin.top && x <= origin.left + this.fit.box.w && y <= origin.top + this.fit.box.h;
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.press?.pointer) return;
    if (event.type !== 'pointerup') { this.putBack(); return; }
    const press = this.end()!;
    const { shownFloor: floor, ctx } = this;
    if (!floor || !ctx) return;
    if (press.held?.do !== 'place') this.left = { x: event.clientX, y: event.clientY };
    if (press.held?.do === 'tool') { this.toTool('up', event); this.outAt({ x: event.clientX, y: event.clientY }); return; }
    if (!press.begun) { this.tapped(press); return; }
    const { held, to } = press;
    if (held?.do === 'place') { if (press.place) this.place(held.point, press.place); return; }
    if (!to || !held) return;
    if (held.do === 'move') { if (this.keep(to, { said: this.movedText(to, held.thing, floor.id) })) this.choose(held.thing); }
    if (held.do === 'corner') { if (this.keep(to, { said: this.sizedText(to, held.thing, floor.id) })) this.focusing = keyOf(held.thing); }
    if (held.do === 'draw' && press.room) this.added(to, press.room);
  };

  /** The click of a tap on the plan is not for the sheet that came under the finger with that tap. */
  private readonly onAnyClick = (event: MouseEvent): void => {
    const { left, stage } = this;
    this.left = null;
    if (!left || event.detail === 0 || apart(left, { x: event.clientX, y: event.clientY }) > DRAG_THRESHOLD_PX || (stage && event.composedPath().includes(stage))) return;
    event.preventDefault();
    event.stopPropagation();
  };

  private tapped({ thing, held }: Press): void {
    // the click of a device that is not on the plan puts it there, and that of a corner is nothing
    if (held?.do === 'place' || held?.do === 'corner' || held?.do === 'draw') return;
    if (this.phone && thing && isSame(thing, this.chosen)) { this.opened = !this.opened; return; }
    this.choose(thing);
  }

  private readonly onPressKey = (event: KeyboardEvent): void => {
    const { press } = this;
    if (!press) return;
    if (event.key === 'Escape' && event.type === 'keydown') {
      event.preventDefault();
      event.stopPropagation();
      this.putBack();
      if (this.inHand && !this.inHand.tool.key(event)) this.putAway();
    }
    if (event.key === 'Alt' && press.begun) {
      event.preventDefault();
      press.alt = event.type === 'keydown';
      this.follow();
    }
  };

  /** The page does not scroll under what is moved. */
  private readonly onTouchMove = (event: Event): void => {
    const { press } = this;
    if (event.cancelable && press?.held && (press.begun || !press.waits)) event.preventDefault();
  };

  private readonly hearing: readonly (readonly [string, (event: never) => void])[] = [
    ['pointermove', this.onPointerMove], ['pointerup', this.onPointerUp], ['pointercancel', this.onPointerUp], ['keydown', this.onPressKey], ['keyup', this.onPressKey],
    ['touchmove', this.onTouchMove], ['blur', (event: Event) => { if (!(event.target instanceof Element)) this.putBack(); }],
  ];

  // ----- something new -----

  private added(to: PlanNow, room: PlanRoom): void {
    if (!this.keep(to, { said: this.ctx!.t('plan.drew.added', { name: room.name }) })) return;
    this.use('select');
    this.choose({ kind: 'room', id: room.id });
  }

  /** The middle of what is seen of the floor. */
  private get middle(): PlanPoint {
    const { fit } = this;
    const [x, y] = fit ? this.unitsIn({ x: fit.box.w / 2, y: fit.box.h / 2 }, fit) : [0, 0];
    return [Math.round(x), Math.round(y)];
  }

  private roomInMiddle(): void {
    this.flush();
    const { now, shownFloor: floor } = this;
    if (!now || !floor) return;
    const [w, h] = [Math.min(ROOM.w, floor.w), Math.min(ROOM.h, floor.h)];
    const middles = floor.rooms.map(({ id }) => middleOf(boxOfThing(now, floor.id, { kind: 'room', id })!)).map(({ x, y }): PlanPoint => [x, y]);
    const [x, y] = freePlace(middles, this.middle, 2 * PLAN_GRID, floor);
    const shape = { x: Math.round(between(0, floor.w - w, x - w / 2)), y: Math.round(between(0, floor.h - h, y - h / 2)), w, h };
    const room: PlanRoom = { id: freshIds(now.view)(), name: newRoomName(floor, this.ctx!.t), shape };
    this.added(withRoom(now, floor.id, room), room);
    this.showChosen();
  }

  /** Puts a device on the plan: there, or in the middle, beside what is there already. */
  private place(point: PointView, at: PlanPoint | null): void {
    const { now, ctx, shownFloor: floor } = this;
    if (!now || !ctx || !floor || !point.spec) return;
    const taken = this.standing.flatMap((one): PlanPoint[] => (one.point ? [[one.point.x, one.point.y]] : []));
    const [x, y] = at ?? (freePlace(taken, this.middle, Math.ceil(this.units(TOUCH)), floor).map(Math.round) as unknown as PlanPoint);
    const look = lookFor(point.spec, isDeviceTile(point.spec) ? ctx.store.getDevice(point.spec.deviceId) : undefined);
    const said = at ? ctx.t('plan.moved', { name: point.name, x, y }) : ctx.t('plan.todo.placed', { name: point.name });
    if (!this.keep({ ...now, spots: { ...now.spots, [point.tileId]: [{ floor: floor.id, x, y, look }] } }, { said })) return;
    this.use('select');
    this.choose({ kind: 'point', id: `${point.tileId}@0` });
    this.arrived = !at;
  }

  /** The tile of the chosen point in one more place, looking the same: beside it, or in the middle of another floor. */
  private placeAgain(floorId: string): void {
    this.flush();
    const { now, chosen, ctx } = this;
    const floor = now?.view.floors.find(({ id }) => id === floorId);
    const found = now && chosen?.kind === 'point' ? spotAt(now, chosen.id) : null;
    if (!now || !ctx || !floor || !found) return;
    const { tileId, spot: { area: _area, ...spot } } = found;
    const taken = Object.values(now.spots).flatMap((places) => places.flatMap((one): PlanPoint[] => (one.floor === floorId ? [[one.x, one.y]] : [])));
    const [x, y] = freePlace(taken, floorId === spot.floor ? [spot.x, spot.y] : [floor.w / 2, floor.h / 2], Math.ceil(this.units(TOUCH)), floor).map(Math.round) as [number, number];
    const places = [...now.spots[tileId]!, { ...spot, floor: floorId, x, y, look: spot.look === 'area' ? 'icon' as const : spot.look }];
    const said = ctx.t('plan.moved', { name: this.nameOf(chosen!), x, y });
    if (!this.keep({ ...now, spots: { ...now.spots, [tileId]: places } }, { said })) return;
    if (floorId !== this.shownFloor?.id) this.showFloor(floorId);
    this.choose({ kind: 'point', id: `${tileId}@${places.length - 1}` });
    this.arrived = true;
  }

  // ----- with the keyboard -----

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || this.press) return;
    const from = event.composedPath()[0] as HTMLElement;
    const corner = from.dataset?.['corner'];
    const thing = this.standing.find((one) => one.thing.kind === from.dataset?.['kind'] && one.thing.id === from.dataset['id'])?.thing ?? null;
    // what could not be is said until something else is done
    if (this.inHand && !BESIDE.has(event.key)) this.notice = '';
    if (!this.inHand?.tool.key(event, this.wayOf(event)) && !this.onKeyOf(event, thing, corner === undefined ? null : Number(corner))) return;
    event.preventDefault();
    event.stopPropagation();
  };

  /** Where an arrow goes in units: as it is seen, so on its side to the right is up. Null for any other key. */
  private wayOf({ key, shiftKey }: KeyboardEvent): PlanPoint | null {
    const [way, far] = [WAYS[key], shiftKey ? 10 : 1];
    if (!way || !this.fit) return null;
    const [dx, dy] = this.fit.turned ? [way[1], -way[0]] : way;
    return [dx * far, dy * far];
  }

  /** True: the key did something here. */
  private onKeyOf(event: KeyboardEvent, thing: PlanThing | null, corner: number | null): boolean {
    const { chosen } = this;
    const { key } = event;
    const way = this.wayOf(event);
    if (key === 'Escape') return this.stepBack();
    if (this.tool === 'room' && (key === 'Enter' || key === ' ')) { this.roomInMiddle(); return true; }
    // with a tool in the hand they are not for what was chosen before
    if (way && chosen && !this.inHand) { this.nudge(chosen, corner, way); return true; }
    if (!thing) return false;
    if ((key === 'r' || key === 'R') && chosen?.kind === 'item') { this.turn(chosen.id); return true; }
    if (key === 'Enter' && isSame(thing, chosen)) {
      // the one that chose it, or that ended what was drawn, can still be down
      if (!event.repeat) void this.toPanel();
      return true;
    }
    if (key === 'Enter' || key === ' ') { this.choose(thing); return true; }
    if ((key === 'Delete' || key === 'Backspace') && chosen) { this.takeAway(); return true; }
    if (!way && key !== 'Home' && key !== 'End') return false;
    const next = nextPoint(this.standing.map((one) => ({ id: keyOf(one.thing), ...one.middle })), keyOf(thing), key as 'Home', LINE);
    if (next !== null) this.goTo(next);
    return true;
  }

  private stepBack(): boolean {
    if (this.inHand) this.putAway();
    else if (this.tool !== 'select') this.use('select');
    else if (this.chosen || this.ground) this.letGo();
    else if (this.zoom.sight.zoom > 1) this.zoom.fit();
    else return false;
    return true;
  }

  /** Furniture a quarter to the right, as with the button for it. */
  private turn(id: string): void {
    this.flush();
    const { now, shownFloor: floor, ctx } = this;
    if (!now || !floor || !ctx) return;
    const drawn = setPart(now.view, floor.id, { kind: 'item', id }, { quarter: true }, now.spots);
    const turned = drawn.ok ? drawn.view.floors.find((one) => one.id === floor.id)?.items.find((item) => item.id === id) : undefined;
    this.draw(drawn, { said: ctx.t('plan.drew.turned', { name: this.nameOf({ kind: 'item', id }), deg: turned?.turn ?? 0 }) });
  }

  private goTo(key: string): void {
    this.flush();
    this.stop = this.focusing = key;
    this.showStanding(key);
    this.requestUpdate();
  }

  /** What has the focus, or was put there, is slid into sight. */
  private showStanding(key: string): void {
    const at = this.standing.find(({ thing }) => keyOf(thing) === key)?.box;
    if (!at) return;
    const { x, y } = middleOf(at);
    this.slideTo([x, y]);
  }

  private slideTo(at: PlanPoint): void {
    if (this.fit && !inSight(at, this.fit, this.zoom.sight)) this.zoom.showOn([at]);
  }

  private showChosen(): void {
    void this.updateComplete.then(() => { if (this.chosen) this.showStanding(keyOf(this.chosen)); });
  }

  /** The plan with that thing, or that corner of it, there; or why it cannot be. */
  private put(plan: PlanNow, thing: PlanThing, corner: number | null, at: PlanPoint): PlanNow | DrawNo {
    const floor = this.shownFloor;
    if (!floor) return 'gone';
    if (corner === null || thing.kind === 'point') return moveThing(plan, floor.id, thing, at);
    const drawn = setCorner(plan.view, floor.id, thing, corner, at, plan.spots);
    return drawn.ok ? { ...plan, view: drawn.view } : drawn.no;
  }

  private nudge(thing: PlanThing, corner: number | null, by: PlanPoint): void {
    if (this.series && (!isSame(this.series.thing, thing) || this.series.corner !== corner)) this.flush();
    const { now, shownFloor: floor } = this;
    if (!now || !floor) return;
    const placeOf = (plan: PlanNow): PlanPoint | null => {
      if (corner !== null) return thing.kind === 'point' ? null : this.cornersOf(plan, thing, floor.id)[corner] ?? null;
      const box = boxOfThing(plan, floor.id, thing);
      return box && [box.x, box.y];
    };
    const { start, aim, to: was } = this.series ?? { start: now, aim: placeOf(now), to: now };
    if (!aim) return;
    const into = this.series ? null : this.intoWall(now, thing, floor);
    // a door goes by its middle, and one that was turned to go into its wall can begin beyond the edge
    const { w, h } = thing.kind === 'door' ? boxOfThing(start, floor.id, thing)! : { w: 0, h: 0 };
    const wanted = into ?? [between(-w / 2, floor.w - w / 2, aim[0] + by[0]), between(-h / 2, floor.h - h / 2, aim[1] + by[1])] as const;
    const to = this.put(start, thing, corner, wanted);
    if (typeof to === 'string') { this.refuseFor(to, this.ctx!.t, this.resting === null); this.rest(); return; }
    const [before, after] = [placeOf(was)!, placeOf(to)!];
    // what could not go further is not first brought back
    const stood = !into && before[0] === after[0] && before[1] === after[1];
    this.series = { thing, corner, start, to, aim: stood ? aim : thing.kind === 'door' ? wanted : after };
    this.notice = '';
    this.draft = settledNow(start, to);
    this.pointTo(corner === null ? boxOfThing(to, floor.id, thing)! : { x: after[0], y: after[1], w: 0, h: 0 }, { guides: [], beside: null });
    this.rest();
  }

  /** The row of keys goes on until there was none of them for a while. */
  private rest(): void {
    if (this.resting !== null) clearTimeout(this.resting);
    this.resting = setTimeout(() => { this.resting = null; this.flush(); }, REST_MS);
  }

  /** The nearest wall with room for a door that stands in none any more: step by step it would never come near one. Null for anything else. */
  private intoWall(now: PlanNow, { kind, id }: PlanThing, floor: PlanFloor): PlanPoint | null {
    const door = kind === 'door' ? floor.doors.find((one) => one.id === id) : undefined;
    const walls = wallsOf(floor);
    if (!door || inWall(door, walls)) return null;
    const box = boxOfThing(now, floor.id, { kind, id })!;
    const { x, y } = middleOf(box);
    const width = Math.hypot(box.w, box.h);
    const found = nearestWall([x, y], walls.filter((wall) => openingIn(wall, 0, width) !== null), Infinity);
    const opening = found && openingIn(found.wall, found.along, width);
    return opening && [(opening.x1 + opening.x2 - box.w) / 2, (opening.y1 + opening.y2 - box.h) / 2];
  }

  /** Tells what the keys did so far. */
  private flush(): void {
    const { series, shownFloor: floor } = this;
    if (!series) return;
    const { thing, corner, to } = series;
    this.drop();
    if (!floor) return;
    if (corner === null) this.keep(to, { group: `plan:move:${thing.id}`, said: this.movedText(to, thing, floor.id) });
    else this.keep(to, { group: `plan:size:${thing.id}`, said: this.sizedText(to, thing, floor.id) });
  }

  /** The row of keys is over, whatever comes of it. */
  private drop(): void {
    if (this.resting !== null) clearTimeout(this.resting);
    this.resting = this.series = null;
    this.draft = this.pointing = null;
  }

  private readonly onAnyKey = ({ key }: KeyboardEvent): void => { if (!BESIDE.has(key)) this.byHand = false; };

  private readonly onAway = (event: Event): void => {
    if (event.type === 'pagehide' || document.visibilityState === 'hidden') this.flush();
    // somebody can come back to a page that is only out of sight
    if (event.type === 'pagehide') this.leaveField();
  };

  /** What is done elsewhere comes after what the keys did here. */
  private readonly onLeave = (event: FocusEvent): void => {
    if (event.relatedTarget instanceof Node && this.stage?.contains(event.relatedTarget)) return;
    this.flush();
    this.requestUpdate();
  };

  private onToolKey(event: KeyboardEvent, id: ToolId): void {
    if (id === 'room' && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.roomInMiddle();
    }
    const [at, count] = [TOOLS.findIndex((tool) => tool.id === id), TOOLS.length];
    const places: Readonly<Record<string, number>> = { ArrowRight: at + 1, ArrowLeft: at - 1 + count, Home: 0, End: count - 1 };
    const place = places[event.key];
    if (place === undefined) return;
    event.preventDefault();
    this.focusTool(TOOLS[place % count]!.id);
  }

  // ----- in words -----

  private nameOf(thing: PlanThing): string {
    return this.standing.find((one) => isSame(one.thing, thing))?.name ?? '';
  }

  private movedText(to: PlanNow, thing: PlanThing, floorId: string): string {
    const box = boxOfThing(to, floorId, thing);
    return box ? this.ctx!.t('plan.moved', { name: this.nameOf(thing), x: Math.round(box.x), y: Math.round(box.y) }) : '';
  }

  private sizedText(to: PlanNow, thing: PlanThing, floorId: string): string {
    const box = boxOfThing(to, floorId, thing);
    return box ? this.ctx!.t('plan.drew.sized', { name: this.nameOf(thing), w: Math.round(box.w), h: Math.round(box.h) }) : '';
  }

  /** What has corners that can be pulled: a room, a shape and furniture. */
  private outlineOfPart({ view }: PlanNow, { kind, id }: PlanPart, floorId: string): PlanOutline | null {
    const floor = view.floors.find((one) => one.id === floorId);
    if (kind === 'item') { const item = floor?.items.find((one) => one.id === id); return item ? boxOf(item) : null; }
    return (kind === 'room' ? floor?.rooms : kind === 'shape' ? floor?.shapes : undefined)?.find((one) => one.id === id)?.shape ?? null;
  }

  private cornersOf(now: PlanNow, part: PlanPart, floorId: string): readonly PlanPoint[] {
    const outline = this.outlineOfPart(now, part, floorId);
    return outline ? cornersOf(outline) : [];
  }

  // ----- on the page -----

  private get stage(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.stage');
  }

  private get drawing(): MhPlanDrawing | null {
    return this.renderRoot.querySelector('mh-plan-drawing');
  }

  private moves(): PlanMoves {
    const of = new Map(this.standing.map(({ thing, middle }) => [keyOf(thing), middle]));
    const things = [...this.renderRoot.querySelectorAll<HTMLElement>('.thing')].flatMap((element) => {
      const at = of.get(`${element.dataset['kind']} ${element.dataset['id']}`);
      return at ? [{ element, of: at }] : [];
    });
    const corners = this.cornerSpots();
    const handles = [...this.renderRoot.querySelectorAll<HTMLElement>('.corner')].flatMap((element, i) => (corners[i] ? [{ element, of: corners[i] }] : []));
    const spots = this.markSpots();
    const marks = [...this.renderRoot.querySelectorAll<HTMLElement>('.mark')].flatMap((element, i) => (spots[i] ? [{ element, of: spots[i] }] : []));
    const { grows, goes } = this.drawing?.moves() ?? { grows: [], goes: [] };
    return { grows, goes: [...goes, ...things, ...handles, ...marks, ...this.renderRoot.querySelectorAll<SVGElement>('.lines')] };
  }

  /** Where the corners of what is chosen are, in pixels. */
  private cornerSpots(): Spot2[] {
    const { chosen, shown, shownFloor: floor, fit } = this;
    if (!chosen || chosen.kind === 'point' || !shown || !floor || !fit || this.tool !== 'select') return [];
    return this.cornersOf(shown, chosen, floor.id).map((corner) => toScreen(corner, fit, this.zoom.sight));
  }

  private get marks(): readonly ToolMark[] {
    return this.inHand?.tool.marks?.() ?? [];
  }

  private markSpots(): Spot2[] {
    const { fit } = this;
    return fit ? this.marks.map(({ at }) => toScreen(at, fit, this.zoom.sight)) : [];
  }

  private measure(): void {
    const ruler = this.renderRoot.querySelector<HTMLElement>('.ruler');
    if (!ruler) return;
    const { clientWidth: w, clientHeight: h } = ruler;
    // while it is not to be seen it has no size at all
    if (w <= 0 || h <= 0) return;
    if (w !== this.room?.w || h !== this.room.h) this.room = { w, h };
    this.upright = typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // before whoever stores the layout looks at it for the last time
    window.addEventListener('visibilitychange', this.onAway, true);
    window.addEventListener('pagehide', this.onAway, true);
    window.addEventListener('keydown', this.onAnyKey, true);
    window.addEventListener('keydown', this.onUndoKey);
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.putBack();
    this.flush();
    this.leaveField();
    if (this.inHand) this.use('select');
    window.removeEventListener('visibilitychange', this.onAway, true);
    window.removeEventListener('pagehide', this.onAway, true);
    window.removeEventListener('keydown', this.onAnyKey, true);
    window.removeEventListener('keydown', this.onUndoKey);
    this.sizes?.disconnect();
    this.sizes = null;
    for (const stop of this.stops) stop();
    this.stops = [];
    this.listening = '';
  }

  /** The panel that was there last is gone, folded or for something else. */
  private get panelGone(): boolean {
    return !isSame(this.had, this.chosen) || this.ground || (this.chosen !== null && this.phone && !this.opened);
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (this.panelGone) this.leaveField();
    this.goOn();
    const { shown, ctx, section, room } = this;
    const floor = this.shownFloor;
    this.fit = floor && room && shown ? fitOf(floor, room, liesOnSide(floor, this.phone, this.upright, shown.view.turn ?? 'auto')) : null;
    this.standing = floor && ctx && section && shown ? this.standingOn(floor, shown, section, ctx) : [];
    this.buttons = this.inTheirPlace(this.standing);
    this.keepFocus();
    // what is gone cannot be chosen any more; something new comes with the section
    if (!this.draft && this.chosen && (changed.has('section') || changed.has('layout')) && !this.standing.some(({ thing }) => isSame(thing, this.chosen))) this.chosen = null;
    this.followTool();
    // what pointed at it is gone with its panel
    if (this.panelGone) this.marked = {};
    this.had = this.chosen;
  }

  /** What was taken off the plan takes its panel with it: the keys that were in there go on with what is left, or with the tools. */
  private keepFocus(): void {
    const { chosen } = this;
    if (!chosen || this.draft || this.standing.some(({ thing }) => isSame(thing, chosen)) || !this.shadowRoot?.querySelector('.chosen')) return;
    // first a browser gives the focus to what it was on its way to, and that can be gone with it
    setTimeout(() => {
      if (!this.isConnected || (deepActiveElement() ?? document.body) !== document.body) return;
      if (this.standing.length === 0) { this.focusTool(this.tool); return; }
      this.focusing = this.tabStop;
      this.requestUpdate();
    });
  }

  /**
   * In the order of reading; but while one of the buttons has the focus they stay where they are in the document, and what is
   * new comes last of its kind: a browser takes the focus away from what is put elsewhere.
   */
  private inTheirPlace(standing: readonly Standing[]): readonly Standing[] {
    if (!this.stage?.contains(deepActiveElement())) return standing;
    const places = new Map(this.buttons.map(({ thing }, i) => [keyOf(thing), i]));
    const placeOf = ({ thing }: Standing): number => places.get(keyOf(thing)) ?? places.size;
    return [...standing].sort((a, b) => KINDS.indexOf(a.thing.kind) - KINDS.indexOf(b.thing.kind) || placeOf(a) - placeOf(b));
  }

  /** Everything on the floor, what is large behind what is small, and of each kind in the order of reading. */
  private standingOn(floor: PlanFloor, shown: PlanNow, section: Section, ctx: UiContext): Standing[] {
    const { t } = ctx;
    const { fit } = this;
    if (!fit) return [];
    const points = this.model.points(this.draft || this.known !== this.layout || !section.plan ? this.sectionWith(shown) : section, floor.id, ctx, true);
    const areas = new Map(areasOf(floor, t).map(({ key, name }) => [key, name]));
    const standing = (thing: PlanThing, name: string, said: string, point: PointView | null = null): Standing[] => {
      const box = boxOfThing(shown, floor.id, thing);
      if (!box) return [];
      const rect = this.onScreen(box, fit);
      const pill = point && !this.crowded.has(point.id) && this.stands.get(`value:${point.id}`);
      const seen = pill || rect;
      return [{ thing, name, said, box, middle: middleOf(seen), touch: { w: Math.max(TOUCH, seen.w), h: Math.max(TOUCH, seen.h) }, point }];
    };
    const named = (name: string, kind: string): [string, string] => (name.trim() === '' ? [kind, kind] : [name, `${name}, ${kind}`]);
    const groups = [
      floor.shapes.flatMap(({ id }) => standing({ kind: 'shape', id }, areas.get(id) ?? '', areas.get(id) ?? '')),
      floor.rooms.flatMap(({ id, name }) => standing({ kind: 'room', id }, ...named(name, t('plan.kind.room')))),
      floor.items.flatMap(({ id, kind }) => standing({ kind: 'item', id }, t(`plan.item.${kind}`), t(`plan.item.${kind}`))),
      floor.doors.flatMap(({ id }) => standing({ kind: 'door', id }, areas.get(id) ?? '', areas.get(id) ?? '')),
      floor.texts.flatMap(({ id, text }) => standing({ kind: 'text', id }, ...named(text, t('plan.kind.text')))),
      points.flatMap((point) => standing({ kind: 'point', id: point.id }, point.name, point.said, point)),
    ];
    return groups.flatMap((group) => {
      const byId = new Map(group.map((one) => [one.thing.id, one]));
      return readingOrder(group.map((one) => ({ id: one.thing.id, ...one.middle })), LINE).map((id) => byId.get(id)!);
    });
  }

  protected override updated(): void {
    this.listen();
    const { stage, fit } = this;
    const ruler = this.renderRoot.querySelector('.ruler');
    if (ruler && !this.sizes && this.isConnected && typeof ResizeObserver === 'function') {
      this.sizes = new ResizeObserver(() => { this.measure(); });
      this.sizes.observe(ruler);
    }
    if (ruler && !this.room) this.measure();
    this.zoom.watch(stage);
    if (!stage || !fit) return;
    const put = (element: HTMLElement | null | undefined, values: Readonly<Record<string, number>>): void => { for (const [name, value] of Object.entries(values)) element?.style.setProperty(name, pixels(value)); };
    put(stage, { '--_w': fit.box.w, '--_h': fit.box.h });
    const things = new Map([...this.renderRoot.querySelectorAll<HTMLElement>('.thing')].map((element) => [`${element.dataset['kind']} ${element.dataset['id']}`, element]));
    for (const { thing, middle, touch, point } of this.standing) {
      const element = things.get(keyOf(thing));
      put(element, { '--_x': middle.x, '--_y': middle.y, '--_w': touch.w, '--_h': touch.h, ...(point?.strip ? { '--_long': point.strip.length * fit.unit * this.zoom.sight.zoom } : {}) });
      if (point?.light) element?.style.setProperty('--_colour', lampColour(point.light.colour));
    }
    const [corners, reach] = [this.cornerSpots(), this.cornerReach];
    [...this.renderRoot.querySelectorAll<HTMLElement>('.corner')].forEach((element, i) => { if (corners[i]) put(element, { '--_x': corners[i].x, '--_y': corners[i].y, '--_reach': reach }); });
    const marks = this.markSpots();
    [...this.renderRoot.querySelectorAll<HTMLElement>('.mark')].forEach((element, i) => { if (marks[i]) put(element, { '--_x': marks[i].x, '--_y': marks[i].y }); });
    const { pointing, press } = this;
    if (pointing) {
      const below = pointing.low + TOUCH <= fit.box.h;
      const bubble = this.renderRoot.querySelector<HTMLElement>('.bubble');
      bubble?.classList.toggle('above', !below);
      put(bubble, { '--_x': pointing.at.x, '--_y': below ? pointing.low + NEAR : Math.max(TOUCH, Math.min(pointing.at.y, pointing.low - TOUCH) - NEAR) });
    }
    if (press) put(this.renderRoot.querySelector<HTMLElement>('.lifted'), { '--_x': press.at.x, '--_y': press.at.y });
    if (this.focusing !== null) {
      const element = this.focusing === HAND ? this.renderRoot.querySelector<HTMLElement>('.hand') : things.get(this.focusing);
      if (element) {
        this.focusing = null;
        element.focus({ preventScroll: true });
        // on a phone the sheet of what is chosen sees to that
        if (this.arrived && !this.phone) requestAnimationFrame(() => { this.scrollToChosen(); });
        this.arrived = false;
      }
    }
    this.followSheet();
    const about = this.chosen ? keyOf(this.chosen) : this.ground ? 'ground' : '';
    if (about !== this.about) {
      this.about = about;
      // that it was scrolled was for what was in it before
      for (const panel of this.renderRoot.querySelectorAll('.panel')) panel.scrollTop = 0;
    }
    if (this.waits && this.waits !== this.shownFloor) {
      this.waits = null;
      // once it is as large as it stays
      requestAnimationFrame(() => { this.scrollToPlan(); });
    }
    void this.arrange();
    if (this.begun) return;
    this.begun = true;
    // once the plan above it is as large as it stays
    if (this.start === 'starters') requestAnimationFrame(() => { this.renderRoot.querySelector('.again')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  }

  private followSheet(): void {
    const { phone, chosen, ground, opened } = this;
    const above = phone && (chosen || ground) ? `${chosen ? keyOf(chosen) : ''} ${opened}` : '';
    if (this.press || above === this.above) return;
    this.above = above;
    // once what is in it is drawn too
    if (above !== '') requestAnimationFrame(() => { this.scrollToChosen(); });
  }

  /** The page goes to where what is chosen can be seen between the bar at the top and the sheet, or the end of the screen, and, once a sheet is open, as much of the plan as fits there. */
  private scrollToChosen(): void {
    const { stage, chosen, opened } = this;
    const [bar, page, frame, sheet] = [
      this.renderRoot.querySelector('mh-edit-bar')?.renderRoot.querySelector('.bar'), ...['.page', '.frame', '.sheet'].map((name) => this.renderRoot.querySelector<HTMLElement>(name)),
    ];
    if (!stage || !bar || !page || !frame) return;
    // as far from the bar as that is from the top
    const from = bar.getBoundingClientRect().height + 2 * (parseFloat(getComputedStyle(bar).top) || 0);
    page.style.setProperty('--_bar', pixels(from));
    const [plan, to] = [frame.getBoundingClientRect(), sheet ? sheet.getBoundingClientRect().top : window.innerHeight];
    if (plan.height === 0 || to <= from) return;
    const middle = this.standing.find(({ thing }) => isSame(thing, chosen))?.middle;
    const at = middle ? stage.getBoundingClientRect().top - plan.top + middle.y : plan.height / 2;
    const seen = Math.min(plan.bottom, to) - Math.max(plan.top, from);
    if (plan.top + at >= from + TOUCH / 2 && plan.top + at <= to - TOUCH / 2 && (!sheet || !opened || seen >= plan.height / 2)) return;
    const [least, most] = [from, to - plan.height].sort((a, b) => a - b) as [number, number];
    frame.style.scrollMarginTop = pixels(between(least, most, (from + to) / 2 - at));
    frame.scrollIntoView({ block: 'start', inline: 'nearest' });
  }

  /** The page goes to where all of the plan can be seen; one that is higher than that from its top. */
  private scrollToPlan(): void {
    const [bar, frame] = [this.renderRoot.querySelector('mh-edit-bar')?.renderRoot.querySelector('.bar'), this.renderRoot.querySelector<HTMLElement>('.frame')];
    if (!bar || !frame) return;
    const from = bar.getBoundingClientRect().height + 2 * (parseFloat(getComputedStyle(bar).top) || 0);
    // on a phone the bar with the dashboards lies over the end of it
    const to = window.innerHeight - (this.phone ? themePixels('nav-bar-height') : 0) - NEAR;
    const { top, bottom, height } = frame.getBoundingClientRect();
    if (height === 0 || (top >= from && bottom <= to)) return;
    frame.style.scrollMarginTop = pixels(Math.max(from, (from + to - height) / 2));
    frame.scrollIntoView({ block: 'start', inline: 'nearest' });
  }

  private placeOf({ x, y }: PointView): Spot2 { return toScreen([x, y], this.fit!, this.zoom.sight); }

  /** How large what is drawn of a point is, with the ring around it. */
  private sizeOf(id: string): Size {
    const drawn = this.renderRoot.querySelector<HTMLElement>(`.thing.point[data-id="${CSS.escape(id)}"] > :is(.dot, .strip, .sign)`);
    const ring = drawn && !drawn.matches('.sign') ? 2 * themePixels('plan-dot-ring') : 0;
    return { w: (drawn?.offsetWidth ?? 0) + ring, h: (drawn?.offsetHeight ?? 0) + ring };
  }

  /** The values whose pill would lie against another point or its value: only their icon is there, until somebody chooses them. */
  private crowdedAmong(stands: ReadonlyMap<string, Rect>): Set<string> {
    const points = this.standing.flatMap(({ point }) => point ?? []);
    const pillOf = ({ id }: PointView): Rect | undefined => stands.get(`value:${id}`);
    const kept: Rect[] = points.filter((point) => !pillOf(point)).map((point) => { const [{ x, y }, { w, h }] = [this.placeOf(point), this.sizeOf(point.id)]; return { x: x - w / 2, y: y - h / 2, w, h }; });
    return new Set(points.filter((point) => {
      const pill = pillOf(point);
      if (!pill || point.id === this.chosen?.id) return false;
      if (kept.some((other) => overlap(pill, other))) return true;
      kept.push(pill);
      return false;
    }).map(({ id }) => id));
  }

  /** Finds a place for every name, once it is known how large they are. */
  private async arrange(): Promise<void> {
    const { drawing } = this;
    await drawing?.updateComplete;
    const { fit, shownFloor: floor } = this;
    if (!drawing || !fit || !floor || this.draft || drawing !== this.drawing || drawing.floor !== floor) return;
    const [sizes, stands] = [drawing.sizes(), drawing.stands()];
    const real = new Map([...this.renderRoot.querySelectorAll<HTMLElement>('.real')].map((element) => [element.closest<HTMLElement>('.thing')!.dataset['id']!, element]));
    const gap = themePixels('space-4');
    const inside = new Map(floor.rooms.map((room) => [room, this.onScreen(insideOf(room.shape), fit)]));
    const crowded = this.crowdedAmong(stands);
    const points = this.standing.flatMap(({ point, middle: seen, touch }): PlacedPoint[] => {
      if (!point) return [];
      const at = crowded.has(point.id) ? undefined : stands.get(`value:${point.id}`);
      const middle = crowded.has(point.id) ? this.placeOf(point) : seen;
      const square = at ?? { x: middle.x - touch.w / 2, y: middle.y - touch.h / 2, ...touch };
      const words = real.get(point.id);
      const own = roomAt(floor.rooms, [point.x, point.y]);
      const room = own && inside.get(own);
      return [{
        id: point.id, at: middle, touch: square, alarm: point.tone === 'alarm', real: words ? { w: words.offsetWidth, h: words.offsetHeight } : null, label: sizes.get(point.id) ?? null,
        // the words of a real state stand right below it
        foot: words ? BELOW - gap : at ? square.y + square.h - middle.y : this.sizeOf(point.id).h / 2, ...(room && holds(room, { ...middle, w: 0, h: 0 }) ? { room } : {}),
      }];
    });
    const rooms = [...inside].flatMap(([{ id, shape }, inside]) => { const [name, whole] = [sizes.get(id), wholeOf(shape, fit, this.zoom.sight, gap)]; return name ? [{ id, inside, name, ...(whole ? { whole } : {}) }] : []; });
    const lines = linesOn(floor).map((line) => this.onScreen(line, fit));
    const names = placeNames({ points, rooms, lines, alarms: floor.texts.flatMap(({ id }) => stands.get(id) ?? []), area: { x: 0, y: 0, ...fit.box }, gap });
    for (const { id, at } of points) {
      const words = real.get(id);
      const place = names.get(`real:${id}`);
      // where there is no room for them they would only make those of another point unreadable, but what is chosen says it always
      words?.classList.toggle('out', !place && this.chosen?.id !== id);
      words?.style.setProperty('--_aside', pixels(place ? place.x + place.w / 2 - at.x : 0));
      words?.style.setProperty('--_down', pixels(place ? place.y - at.y - BELOW : 0));
    }
    // the name of what is chosen is there too, right below it, over whatever is there
    const chosen = points.find(({ id }) => id === this.chosen?.id);
    if (chosen?.label && !chosen.real && !names.has(chosen.id)) names.set(chosen.id, { x: between(0, Math.max(0, fit.box.w - chosen.label.w), chosen.at.x - chosen.label.w / 2), y: chosen.at.y + chosen.foot! + gap, ...chosen.label });
    if ([...crowded].join(' ') !== [...this.crowded].join(' ')) this.crowded = crowded;
    if (!equal(names, this.names)) this.names = names;
    if (!equal(stands, this.stands)) this.stands = stands;
  }

  /** What changes in the house is seen here too. */
  private listen(): void {
    const { ctx, section, now } = this;
    const ids = new Set([
      ...(section?.tiles ?? []).flatMap((spec) => (isDeviceTile(spec) ? [spec.deviceId] : [])),
      ...(now?.view.floors ?? []).flatMap(({ doors }) => doors.flatMap(({ contact }) => (contact ? [contact.deviceId] : []))),
    ]);
    const listening = ctx ? [...ids].sort().join(' ') || '-' : '';
    if (listening === this.listening || !this.isConnected) return;
    for (const stop of this.stops) stop();
    this.listening = listening;
    const redraw = (): void => { this.requestUpdate(); };
    this.stops = ctx ? [ctx.store.subscribeStructure(redraw), ...[...ids].map((id) => ctx.store.subscribeDevice(id, redraw))] : [];
  }

  // ----- drawing it -----

  private renderPoint({ id, look, size, tone, icon, light, strip, real, value }: PointView) {
    const lit = light?.on === true;
    const words = real ? html`<span class="real"><mh-icon name=${real.icon}></mh-icon>${real.text}</span>` : nothing;
    if (value && !real && tone !== 'alarm' && !this.crowded.has(id)) return nothing;
    if (look === 'dot' && tone !== 'alarm') return html`${strip ? html`<span class=${`strip${lit ? ' on' : ''}${(strip.turn === 90) !== (this.fit?.turned === true) ? ' upright' : ''}`}></span>` : html`<span class=${`dot ${size} ${tone}${lit ? ' on' : ''}`}></span>`}${words}`;
    return html`<span class=${`sign ${size} ${tone}`}><mh-icon name=${icon} ?filled=${tone === 'on'}></mh-icon></span>${words}`;
  }

  private renderThing({ thing, said, point }: Standing) {
    const chosen = isSame(thing, this.chosen);
    return html`<button class=${`thing ${thing.kind}`} data-kind=${thing.kind} data-id=${thing.id} aria-label=${said} aria-pressed=${chosen ? 'true' : 'false'} tabindex=${keyOf(thing) === this.tabStop ? '0' : '-1'}
      @click=${(event: MouseEvent) => { if (event.detail === 0) this.choose(thing); }}>${point ? this.renderPoint(point) : nothing}</button>`;
  }

  private get tabStop(): string {
    const chosen = this.chosen && keyOf(this.chosen);
    const all = this.standing.map(({ thing }) => keyOf(thing));
    return [chosen, this.stop].find((key) => key && all.includes(key)) ?? all.at(-1) ?? '';
  }

  private renderCorners(t: Translate) {
    const { chosen, shown, shownFloor: floor, marked } = this;
    const outline = chosen && chosen.kind !== 'point' && shown && floor && this.tool === 'select' ? this.outlineOfPart(shown, chosen, floor.id) : null;
    if (!outline) return nothing;
    const loose = 'points' in outline ? ' loose' : '';
    return cornersOf(outline).map(([x, y], i) => html`<button class=${`corner${loose}${marked.corner === i ? ' marked' : ''}`} data-corner=${i} aria-label=${t('plan.drew.corner', { n: i + 1, x: Math.round(x), y: Math.round(y) })}></button>`);
  }

  /** From units to where they are seen. */
  private matrix({ unit: large, turned, floor }: Fit): string {
    const { zoom, dx, dy } = this.zoom.sight;
    const unit = large * zoom;
    return turned ? `matrix(0 ${unit} ${-unit} 0 ${unit * floor.h + dx} ${dy})` : `matrix(${unit} 0 0 ${unit} ${dx} ${dy})`;
  }

  /** What a tool draws, over everything that stands on the plan. */
  private renderHand(fit: Fit, t: Translate) {
    const { inHand } = this;
    const line = TOOLS.find(({ id }) => id === this.tool);
    if (!inHand || !line) return nothing;
    return html`<div class="hand" role="application" tabindex="0" aria-label=${t(line.label)} aria-describedby="how"><svg class="lines" aria-hidden="true"><g transform=${this.matrix(fit)}>${inHand.tool.render()}</g></svg>
      ${this.marks.map(({ look }) => html`<span class="mark" data-look=${look}></span>`)}<span id="how" class="unseen">${t(inHand.tool.hint(inHand.host))}</span></div>`;
  }

  /** The grid, the lines that something jumped to, and an edge around what is chosen and what the panel points at. */
  private renderLines(floor: PlanFloor, fit: Fit) {
    const unit = fit.unit * this.zoom.sight.zoom;
    let step = PLAN_GRID;
    while (step * unit < GRID_APART) step += PLAN_GRID;
    const { aligned, pointing, press } = this;
    const chosen: PlanThing | null = press?.held?.do === 'draw' && press.room ? { kind: 'room', id: press.room.id } : this.chosen;
    const chosenPart = chosen && chosen.kind !== 'point' ? this.outlineFor(chosen, floor) : null;
    // the panel lights up which way a door opens, and on a phone that is not there while the sheet is closed
    const door = this.phone && !this.opened && chosen?.kind === 'door' ? floor.doors.find(({ id }) => id === chosen.id) : undefined;
    const lit = this.marked.area ?? (door && swingOf(door));
    return html`<svg class="lines" aria-hidden="true"><g transform=${this.matrix(fit)}>
      ${aligned ? guard([floor.w, floor.h, step], () => svg`<path class="grid" d=${gridOf(floor, step)}></path>`) : nothing}
      ${chosenPart ? svg`<path class=${chosen?.kind === 'door' ? 'outline line' : 'outline'} d=${chosenPart}></path>` : nothing}
      ${lit ? svg`<path class="outline marked" d=${outlineOf(lit)}></path>` : nothing}
      ${(pointing?.guides ?? []).map(({ axis, at }) => svg`<path class="guide" d=${axis === 'x' ? `M${at} 0V${floor.h}` : `M0 ${at}H${floor.w}`}></path>`)}</g></svg>`;
  }

  private outlineFor({ kind, id }: PlanPart, floor: PlanFloor): string | null {
    if (kind === 'room' || kind === 'shape') {
      const shape = (kind === 'room' ? floor.rooms : floor.shapes).find((one) => one.id === id)?.shape;
      return shape ? outlineOf(shape) : null;
    }
    const door = kind === 'door' ? floor.doors.find((one) => one.id === id) : undefined;
    if (door) return `M${door.x1} ${door.y1}L${door.x2} ${door.y2}`;
    if (kind === 'text') { const at = this.stands.get(id); return at && this.fit ? outlineOf(this.inUnits(at, this.fit)) : null; }
    const box = this.shown && boxOfThing(this.shown, floor.id, { kind, id });
    return box ? outlineOf(box) : null;
  }

  /** The names, with that of what is moved beside it. */
  private get shownNames(): ReadonlyMap<string, Rect> {
    const { names, fit, shownFloor: floor, now } = this;
    const thing = this.series?.thing ?? (this.press?.held?.do === 'move' || this.press?.held?.do === 'corner' ? this.press.held.thing : null);
    const place = thing && names.get(thing.id);
    if (!this.draft || !thing || !place || !fit || !floor || !now) return names;
    const [was, is] = [now, this.draft].map((plan) => { const box = boxOfThing(plan, floor.id, thing); return box && middleOf(this.onScreen(box, fit)); });
    return was && is ? new Map([...names, [thing.id, { ...place, x: place.x + is.x - was.x, y: place.y + is.y - was.y }]]) : names;
  }

  private renderStage(floor: PlanFloor, ctx: UiContext, mode: Mode) {
    const { fit, pointing, section, shown } = this;
    if (!fit || !section || !shown) return nothing;
    const { t } = ctx;
    const doors = this.model.doorsOf(floor, ctx);
    return html`<div class=${`stage${this.tool === 'room' ? ' drawing' : ''}${this.zoom.sight.zoom > 1 ? ' zoomed' : ''}${this.byHand ? ' byhand' : ''}`} role="tabpanel" data-own-swipe
        aria-label=${t('plan.label', { name: sectionTitle(section, t), floor: floorName(shown.view, floor, t) })} aria-describedby="keys"
        @pointerdown=${this.onDown} @pointermove=${this.onHover} @pointerleave=${this.onOut} @keydown=${this.onKey} @focusout=${this.onLeave} @contextmenu=${(event: Event) => { if (this.press) event.preventDefault(); }}>
      <mh-plan-drawing .ctx=${ctx} .floor=${floor} .points=${this.standing.flatMap(({ point }) => point ?? [])} .doors=${new Set(doors.open)} .unsure=${new Set(doors.unsure)} .names=${this.shownNames} .bundled=${this.crowded} .fit=${fit} .sight=${this.zoom.sight}
        .mode=${mode} .ground=${groundOf(floor, mode, ctx.files)}></mh-plan-drawing>
      ${this.renderLines(floor, fit)}
      <div class="things">${repeat(this.buttons, ({ thing }) => keyOf(thing), (one) => this.renderThing(one))}</div>
      <div class="over">${this.renderHand(fit, t)}${this.renderCorners(t)}</div>
      ${pointing ? html`<span class="bubble" aria-hidden="true">${pointing.label}</span>` : nothing}</div>`;
  }

  private isWindow({ kind, id }: PlanThing, { doors }: PlanFloor): boolean {
    return kind === 'door' && doors.find((door) => door.id === id)?.kind === 'window';
  }

  /** What is chosen, or what lies under the floor, with a place for all that can be set of it. */
  private renderChosen(section: Section, shown: PlanNow, floor: PlanFloor, where: PlanWhere, ctx: UiContext): TemplateResult | null {
    const { t } = ctx;
    const chosen = this.standing.find(({ thing }) => isSame(thing, this.chosen));
    if (!chosen && !this.ground) return null;
    const point = chosen?.point;
    const [name, kind, icon]: [string, string, IconName] = !chosen ? [t('plan.ground'), floor.name, 'add_photo_alternate']
      // what a screen reader hears begins with the name
      : [chosen.name, chosen.said.startsWith(`${chosen.name}, `) ? chosen.said.slice(chosen.name.length + 2) : '', point ? point.icon : this.isWindow(chosen.thing, floor) ? 'window' : KIND_ICONS[(chosen.thing as PlanPart).kind]];
    const title = html`<span class="box"><mh-icon name=${icon}></mh-icon></span><span class="title"><b>${name}</b>${kind ? html`<span>${kind}</span>` : nothing}</span>`;
    const open = !this.phone || this.opened;
    return html`<div class="chosen" @keydown=${this.onPanelKey}><div class="head">${this.phone ? html`<button class="peek" aria-expanded=${open ? 'true' : 'false'} @click=${() => { this.opened = !open; }}>${title}</button>` : title}
        <mh-button variant="icon" label=${t('panel.close')} @click=${() => { this.close(); }}><mh-icon name="close"></mh-icon></mh-button></div>
      ${!open ? nothing : this.ground ? html`<mh-plan-ground .section=${section} .floor=${floor.id} .where=${where} .ctx=${ctx}></mh-plan-ground>`
        : html`<mh-plan-props .section=${section} .layout=${this.known} .dashboard=${this.dashboard} .now=${shown} .floor=${floor.id} .thing=${chosen!.thing} .point=${point ?? null} .where=${where} .ctx=${ctx} .drawing=${this.inHand?.asked != null}></mh-plan-props>`}</div>`;
  }

  private renderTodo(ctx: UiContext, shown: PlanNow, floor: PlanFloor) {
    const { t } = ctx;
    const section = this.section!;
    const spots: SpotsOf = Object.fromEntries(section.tiles.filter(({ id }) => !shown.spots[id]?.length).map(({ id }) => [id, [{ floor: floor.id, x: 0, y: 0, look: 'icon' as const }]]));
    const places = this.beside.points({ ...section, plan: { view: shown.view, spots, gone: [] } }, floor.id, ctx, true);
    const todo = section.tiles.flatMap(({ id }) => places.find(({ tileId }) => tileId === id) ?? []);
    const seen = this.whole || todo.length <= FIRST ? todo : todo.slice(0, FIRST);
    return html`<div class="todo"><h3 id="todo">${t('plan.todo')}${todo.length > 0 ? html`<span class="count">${todo.length}</span>` : nothing}</h3>
      <p>${t(todo.length > 0 ? 'plan.todo.text' : section.tiles.some(({ id }) => shown.spots[id]?.length) ? 'plan.todo.none' : 'plan.todo.empty')}</p>
      ${todo.length === 0 ? nothing : html`<div class="chips" role="group" aria-labelledby="todo">${repeat(seen, ({ tileId }) => tileId, (point) => html`<button class="chip"
          @pointerdown=${(event: PointerEvent) => { this.onChipDown(event, point); }} @click=${(event: MouseEvent) => { if (event.detail === 0 || !this.carried) this.place(point, null); }}>${point.name}</button>`)}
        ${seen.length < todo.length ? html`<button class="chip more" @click=${() => { void this.showAll(); }}>${t('chip.more', { n: todo.length - seen.length })}</button>` : nothing}</div>`}</div>`;
  }

  private async showAll(): Promise<void> {
    this.whole = true;
    await this.updateComplete;
    this.renderRoot.querySelectorAll<HTMLElement>('.chip')[FIRST]?.focus();
  }

  private renderAgain(shown: PlanNow, floor: PlanFloor, where: PlanWhere, ctx: UiContext) {
    const { t } = ctx;
    const empty = [floor.rooms, floor.shapes, floor.items, floor.doors, floor.texts].every(({ length }) => length === 0);
    const open = this.again ?? (this.start === 'starters' || empty);
    const name = t(empty ? 'plan.begin' : 'plan.again');
    return html`<div class=${`again ${open ? 'open' : 'closed'}`}>
      ${open ? html`<mh-plan-starters .plan=${shown.view} .floor=${floor.id} .where=${where} .ctx=${ctx}></mh-plan-starters>` : nothing}
      <mh-button variant=${open ? 'icon' : 'text'} label=${name} expanded=${open ? 'true' : 'false'} @click=${() => { this.again = !open; }}>
        <mh-icon name=${open ? 'keyboard_arrow_up' : 'restart_alt'}></mh-icon>${open ? nothing : name}</mh-button></div>`;
  }

  /** The photo under the rooms was thrown away. */
  private groundGone({ ground }: PlanFloor, { files }: UiContext): boolean {
    return !!ground && !!files && !files.find(ground.file, 'photo') && !photoFile(files, ground.file) && files.source.why() === null;
  }

  private barHint({ view, spots }: PlanNow, t: Translate): string {
    const { state, used, most } = planSpace(planBytes(view, Object.values(spots)));
    const { inHand } = this;
    return this.notice || (state === 'full' ? t('plan.full') : inHand ? t(inHand.tool.hint(inHand.host)) : state === 'almost' ? t('plan.almostFull', { used, most }) : t(this.chosen && !this.byHand ? 'plan.editor.keys' : 'plan.editor.hint'));
  }

  override render() {
    const { ctx, section, shown, own, phone, tool } = this;
    const floor = this.shownFloor;
    if (!ctx || !section || !shown || !own || !floor) return nothing;
    const { t } = ctx;
    const { where } = own;
    const mode: Mode = document.documentElement.dataset['mode'] === 'dark' ? 'dark' : 'light';
    const chosen = this.renderChosen(section, shown, floor, where, ctx);
    const offer = this.inHand?.tool.offer?.();
    const linking = this.linking && !chosen;
    const pressed = (id: ToolId): boolean => (this.ground ? id === 'ground' : id === tool);
    const name = sectionTitle(section, t);
    return html`<mh-edit-bar .t=${t} .heading=${name === t('plan.add.name') ? t('plan.edit') : t('plan.editor.title', { name })} .hint=${this.barHint(shown, t)} .canUndo=${this.undoable}
        @undo=${this.onUndo} @done=${this.onDone}></mh-edit-bar>
      <p class="said unseen" role="status">${this.spoken}</p>
      <div class=${phone && chosen ? 'page under-sheet' : 'page'} @plan-edit=${this.onEdit} @plan-floor=${this.onFloor} @plan-ask=${this.onAsk} @plan-ground=${this.onGround}
          @plan-off=${this.onOff} @plan-more=${this.onMore} @plan-no=${this.onNo}
          @focusout=${this.onElsewhere} @keydown=${this.onElsewhere} @pointerdown=${this.onElsewhere} @plan-draw=${this.onDraw} @plan-outline=${this.onOutline} @plan-mark=${this.onMark}>
        <div class="plan">
          ${phone ? html`<mh-note icon="info">${t('plan.editor.phone')}</mh-note>` : nothing}
          ${this.groundGone(floor, ctx) ? html`<mh-note icon="info">${t('plan.groundMissing')}</mh-note>` : nothing}
          <div class="tools" role="toolbar" aria-label=${t('plan.tools')}>${TOOLS.map(({ id, icon, label, apart }) => html`<button class=${apart ? 'tool apart' : 'tool'}
            aria-pressed=${pressed(id) ? 'true' : 'false'} tabindex=${id === this.reached ? '0' : '-1'} @focusin=${() => { this.reached = id; }} @keydown=${(event: KeyboardEvent) => { this.onToolKey(event, id); }} @click=${(event: MouseEvent) => { this.byHand = event.detail > 0; this.take(id); }}><mh-icon name=${icon}></mh-icon>${t(label)}</button>`)}</div>
          ${offer && offer !== nothing ? html`<div class="offer" @keydown=${this.onOfferKey}>${offer}</div>` : nothing}
          <div class="frame"><div class="ruler"></div>${this.renderStage(floor, ctx, mode)}</div>
          <div class="under"><mh-plan-floors .plan=${shown.view} .floor=${floor.id} .spots=${shown.spots} .where=${where} .ctx=${ctx}></mh-plan-floors>
            <div class="side">${zoomButtons(this.zoom, t)}<span id="keys" class=${phone ? 'unseen' : ''}>${t('plan.keysHint')}</span>
              <button class="tool align" aria-pressed=${this.aligned ? 'true' : 'false'} @click=${() => { this.aligned = !this.aligned; }}><mh-icon name="grid_on"></mh-icon>${t('plan.tool.snap')}</button></div></div>
          ${this.renderAgain(shown, floor, where, ctx)}
        </div>
        <div class="panel">${phone ? nothing : chosen}${chosen ? nothing : html`<mh-plan-link-rooms .now=${shown} .floor=${floor.id} .ctx=${ctx} .list=${this.linking} @plan-link=${this.onLink}></mh-plan-link-rooms>`}
          ${linking ? nothing : this.renderTodo(ctx, shown, floor)}</div>
        ${phone && chosen ? html`<div class=${`panel sheet${this.inHand?.asked ? ' aside' : ''}`}>${chosen}</div>` : nothing}
      </div>
      ${this.lifted ? html`<div class="lifted" aria-hidden="true"><span class="sign"><mh-icon name=${this.lifted.icon}></mh-icon></span>${this.lifted.name}</div>` : nothing}`;
  }
}

/** Lines over a whole floor, so many units apart. */
function gridOf({ w, h }: Size, step: number): string {
  const upTo = (most: number): number[] => Array.from({ length: Math.max(0, Math.ceil(most / step) - 1) }, (_, i) => (i + 1) * step);
  return `${upTo(w).map((x) => `M${x} 0V${h}`).join('')}${upTo(h).map((y) => `M0 ${y}H${w}`).join('')}`;
}

if (!customElements.get('mh-plan-editor')) customElements.define('mh-plan-editor', MhPlanEditor);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-editor': MhPlanEditor }
}
