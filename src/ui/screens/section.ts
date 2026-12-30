import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { realStateOf } from '../../controls/real-state';
import { isDeviceTile, type DeviceTileSpec, type Section, type TileCols, type TileRows, type TileSpec } from '../../dashboard/types';
import type { FoundFile } from '../../files/resolve';
import type { Device } from '../../homey/types';
import type { LayoutEdit } from '../../layout/edit';
import { liesOnSide } from '../../plan/geometry';
import { ruleText } from '../../smart/describe';
import { limitView } from '../../smart/limit-view';
import { FREES_FROM } from '../../theme/css/free-places';
import { FREE_STATE } from '../../theme/css/parts';
import { shownVeil } from '../../theme/photo-light';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Mode, ShownDensity } from '../../theme/types';
import type { UiContext } from '../app/context';
import { RUSTIG_STYLE, applySectionTheme } from '../apply-theme';
import { isOverPhoto, overPhoto, type Style } from '../../theme/styles';
import { PHONE_MAX_PX, TILE_GRID_WIDE_MIN_PX } from '../breakpoints';
import { coloursOn, veilUnder } from '../model/backdrop-view';
import type { Slot } from '../model/drop';
import { pixels } from '../pixels';
import { countedTiles, sectionTitle, shownSectionIcon } from '../model/layout';
import { filledOrder, phoneWide, secondRow } from '../model/phone-tiles';
import { photoLights } from '../model/photo-lights';
import { photoSize } from '../model/photo-math';
import { drawsPlan, standsOnPlan } from '../model/plan-view';
import { tileView } from '../model/tile-view';
import { WatchedPlay } from '../own-play';
import { FilledTexts, titleCounts, titleUse } from '../parts/filled-text';
import { focusables } from '../parts/focus-trap';
import { hasGround } from '../parts/inside-measure';
import { outerLayerStyles } from '../parts/outer-layer';
import { hearConditions } from '../parts/own-conditions';
import { safeLetters, sharedStyles } from '../parts/shared-styles';
import { createTile, tileTag } from '../tiles/registry';
import { addSlotStyles } from './add-slot';
import { headCount, headDeviceIds, shownTiles, titleReadsReal } from './board-parts';
import { placeChanged, planItems, sectionMenuGroups, type SectionAction, type SectionPlace } from './edit-menus';
import '../backdrop';
import '../parts/icon';
import './plan-section';
import { chosenSeed, colourGroups } from './section-menu';
import './section-menu';
import type { MhSectionMenu } from './section-menu';
import type { MenuGroup, MenuItem } from '../parts/menu';
import { PLAN_PARTS, TILE_PARTS } from '../part-names';

/** Whether nothing on the page has the focus. */
const focusLost = (): boolean => document.activeElement === null || document.activeElement === document.body;

export type TileHost = HTMLElement & {
  spec: TileSpec; ctx: UiContext; density: ShownDensity; editing: boolean; onWall: boolean; sizing: boolean; alone: boolean; wide: boolean; hasUpdated: boolean; panel?: boolean; requestUpdate(): void; letGo(): void;
};

/** The empty place of a dragged tile: the place among the other tiles, and the size of what is dragged. */
export interface DropPlace { index: number; wide: boolean; flow?: boolean; cols?: TileCols; rows?: TileRows; height: number }

/** Marks the empty place in the list of tiles. */
const PLACEHOLDER = Symbol('placeholder');

/** So far beside a tile stands one after it that is on the plan: enough to be further on, and nothing to be seen or touched. */
const BESIDE = 0.001;

/** A device that says it has less memory than this, in GB, gets no large photo behind a section. A browser says so only on a page that is secure. */
const ROOMY = 4;
const littleMemory = (): boolean => ((navigator as { deviceMemory?: number }).deviceMemory ?? ROOMY) < ROOMY;

let headingSeq = 0;

const wideOnes = new WeakMap<DeviceTileSpec, DeviceTileSpec>();

/** A tile as it stands by itself under the row of a collapsed section: wide, whatever its size in the section. The same one every time. */
function wideOne(spec: DeviceTileSpec): DeviceTileSpec {
  const known = wideOnes.get(spec);
  if (known) return known;
  const { cols: _cols, rows: _rows, ...rest } = spec;
  const wide = { ...rest, size: 'wide' } as DeviceTileSpec;
  wideOnes.set(spec, wide);
  return wide;
}

/** Sections that were drawn just now, and have to say whether they have a ground. */
const drawnNow = new Set<MhSection>();
/**
 * All of them look before one of them is changed: what is asked of the looks of a page right after a change has the browser
 * work them out anew, which would be once for each section.
 */
function sayBare(sections: readonly MhSection[]): void {
  const found = sections.map((section) => [section, section.groundless] as const);
  for (const [section, groundless] of found) section.toggleAttribute('bare', groundless);
}
/** Once all that are drawn at the same time have been. */
function lookLater(section: MhSection): void {
  drawnNow.add(section);
  if (drawnNow.size > 1) return;
  queueMicrotask(() => {
    const all = [...drawnNow];
    drawnNow.clear();
    sayBare(all);
  });
}

/**
 * A section of the dashboard: title with its icon, which can have values in it, the count when it holds lamps or switches, an optional
 * reason under the title, and the tile grid (four columns from 600 wide inside, otherwise two; flow
 * buttons always two side by side). Tiles keep their element while the section draws again. While editing
 * it has a grip before its title and ends with "Tegel toevoegen". On a phone the only tile it shows is wide, and a
 * single tile further on moves up into the gap before a wide one, also on the page itself.
 *
 * Collapsed (`folded`) it is one row, which is its heading and a button: it asks to open the section in a window with
 * `open-section` { sectionId }. None of its tiles is drawn, but those in alarm, which stand under the row until it is over.
 *
 * One that does not belong on this screen is not there, but for its tiles in alarm; where the dashboard is arranged it says so.
 *
 * Own CSS can draw what lies under its tiles and, in a strip of its own, its heading: never on a row, and no heading that
 * says a real state. All that the plain section has is still there, so what is drawn over it changes nothing for anybody's hands or ears.
 *
 * With a floor plan that stands in the place of its tiles, and under it only those that have no place on it; the floors and the
 * way to see it as a list are beside its name. Which floor is shown is remembered here, and never changes by itself.
 *
 * A photo that was chosen for it lies in its box, under its heading and its tiles, and goes before what own CSS draws there.
 */
export class MhSection extends LitElement {
  static override properties = {
    section: { attribute: false },
    ctx: { attribute: false },
    density: { type: String },
    note: { type: String },
    seed: { attribute: false },
    mode: { type: String },
    look: { attribute: false },
    baseSeed: { attribute: false },
    menuOpen: { type: Boolean, reflect: true, attribute: 'menu-open' },
    editing: { type: Boolean, reflect: true },
    sizing: { type: Boolean },
    fixed: { type: Boolean },
    always: { type: Boolean },
    folded: { type: Boolean, reflect: true },
    tileStore: { attribute: false },
    place: { attribute: false, hasChanged: placeChanged },
    dropAt: { attribute: false, hasChanged: placeChanged },
    dragged: { attribute: false },
    freshTiles: { attribute: false, hasChanged: placeChanged },
    boardId: { type: String },
    canPlan: { type: Boolean },
    still: { type: Boolean },
    panel: { type: Boolean, reflect: true },
    floor: { state: true },
  };

  declare section: Section;
  declare ctx: UiContext;
  declare density: ShownDensity;
  /** A reason under the title, such as a missing right. */
  declare note: string;
  /** The section's own colour, or null to follow the dashboard. */
  declare seed: string | null;
  /** Light or dark as the dashboard shows it now, also when it follows the system. */
  declare mode: Mode;
  /** The style of the page, which a section with its own colour keeps. */
  declare look: Style;
  /** The dashboard's colour, for the dot of "Zoals het dashboard". */
  declare baseSeed: string;
  /** While the menu is open the section lies above its neighbours, so the menu floats over them. */
  declare menuOpen: boolean;
  declare editing: boolean;
  /** "Tegels breder of smaller" on a phone: its tiles are that only, the section itself is not edited. */
  declare sizing: boolean;
  /** Of a room, or in a window: nothing in it is arranged. */
  declare fixed: boolean;
  /** It was asked for by itself: it is there whatever its own conditions say, and its tiles follow theirs. */
  declare always: boolean;
  /** Draws it as one row; a section that is collapsed stands whole where it is arranged and where nothing can open it. */
  declare folded: boolean;
  /** The tile elements by id; the dashboard shares one, so a tile keeps its element in another section. */
  declare tileStore: Map<string, TileHost> | null;
  /** Where the section stands, for its menu while editing. */
  declare place: SectionPlace;
  /** Where a dragged tile would land in this section; null: not here. */
  declare dropAt: DropPlace | null;
  /** The id of the tile that is dragged. */
  declare dragged: string | null;
  /** The tiles that were just added: they light up for a moment (5.4). */
  declare freshTiles: readonly string[];
  /** The dashboard it stands on, for what is chosen of its floor plan; empty where nothing can be. */
  declare boardId: string;
  /** Its floor plan can be opened to draw on it: whoever has this section does so for `open-plan`. */
  declare canPlan: boolean;
  /** Nobody sees it, such as under the rest screen: nothing on its floor plan moves. */
  declare still: boolean;
  /** It is the whole of a dashboard: its ground fills the place that it is in, and its floor plan what is left there. */
  declare panel: boolean;
  /** The floor of its plan that is shown; empty for the first. */
  private declare floor: string;
  private ownTiles = new Map<string, TileHost>();
  /** Hidden by its conditions, or not for this screen, and shown faded because the dashboard is being arranged. */
  private concealed = false;
  /** The section with the tiles that stand in it here, as it is drawn. */
  private here!: Section;
  /** Its floor plan is drawn here now, and not its tiles as a list. */
  private planned = false;
  /** The tile, or the row it is collapsed to, that had the focus before the section drew again. */
  private focused: HTMLElement | null = null;
  private listening: (() => void)[] = [];
  /** Tells how wide the count is in the plain head, where own CSS draws it. */
  private widths: ResizeObserver | null = null;
  private counted: HTMLElement | null = null;
  private stopConditions: (() => void) | null = null;
  /** The photo behind its tiles, as the house has it. */
  private photo: FoundFile | null = null;
  /** The look it is drawn in: over a photo, its own or that of the page, one can be drawn in another way. */
  private drawnLook: Style = RUSTIG_STYLE;
  /** The one whose values stand on this element. */
  private themed: Style | null = null;
  private readonly lights = photoLights(() => this.requestUpdate());
  /** How wide it stands, for how large that photo has to be: only looked at while there is one. 0: not known yet. */
  private wide = 0;
  private wideness: ResizeObserver | null = null;
  private headingId = `section-${++headingSeq}`;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.section && this.showsHead ? [titleUse(this.section, this.ctx)] : []) });

  constructor() {
    super();
    new WatchedPlay(this, () => this.free);
    // a section that has to go waits while a tile in it has the focus, and goes when the focus does; so does a tile under its row
    this.addEventListener('focusout', () => { if (this.away || this.folded || this.only) this.requestUpdate(); });
    this.density = 'comfortable';
    this.note = '';
    this.seed = null;
    this.mode = 'light';
    this.look = RUSTIG_STYLE;
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.menuOpen = false;
    this.editing = false;
    this.sizing = false;
    this.fixed = false;
    this.always = false;
    this.folded = false;
    this.tileStore = null;
    this.place = { column: 'left', first: true, last: true };
    this.dropAt = null;
    this.dragged = null;
    this.freshTiles = [];
    this.boardId = '';
    this.canPlan = false;
    this.still = false;
    this.panel = false;
    this.floor = '';
  }

  static override styles = [sharedStyles, addSlotStyles, outerLayerStyles, css`
    :host { display: block; min-width: 0; }
    :host([hidden]) { display: none; }
    :host([menu-open]) { position: relative; z-index: var(--layer-menu); }
    .head[data-concealed] > :not(.grip) { opacity: var(--photo-stale-opacity, var(--state-stale)); }
    .head[data-heading-hidden] h2, .head[data-heading-hidden] > mh-icon { opacity: var(--photo-stale-opacity, var(--state-stale)); }
    .concealed { display: flex; align-items: center; gap: var(--space-4); min-width: 0; --icon-size: var(--icon-xs); }
    section {
      container-type: inline-size; background: var(--section-bg); color: var(--section-fg); border-radius: var(--section-radius); padding: var(--section-pad);
      box-shadow: inset 0 0 0 var(--section-outline-width) var(--section-outline);
      transition: background-color var(--motion-effects), color var(--motion-effects);
    }
    /* while own CSS is written: a line around the box, over what it sets itself */
    :host([boxes]) section { outline: var(--box-outline-width) dashed var(--box-outline-color) !important; }
    :host([frameless]) section {
      background: transparent; box-shadow: none; padding: var(--section-frameless-pad);
      --tile-bg: var(--tile-frameless-bg); --tile-icon-bg: var(--tile-frameless-inner-bg);
    }
    /* over a photo every tile is the same pane, and so is a cell in it */
    :host([frameless]:not([over-photo])) section { --tile-cell-bg: var(--tile-frameless-inner-bg); }
    :host([frameless][editing]) section, :host([unfolded]) section {
      border: var(--edit-ring-width) dashed var(--drop-border); border-radius: var(--section-radius); padding: var(--section-pad);
    }
    /* one row: all of it can be tapped, also what is around it in the frame, but for what stands under it */
    :host([folded]) section {
      position: relative; display: flex; flex-direction: column; justify-content: center; gap: var(--section-title-gap); min-height: var(--target-min);
    }
    :host([folded][frameless]) section { padding-block: 0; }
    /* with a tile under it, what is left of the row is still large enough for a finger */
    .fold { display: flex; border-radius: inherit; min-height: calc(var(--target-min) - var(--section-pad) - min(var(--section-pad), var(--section-title-gap))); }
    :host([frameless]:not([over-photo])) .fold { min-height: var(--target-min); }
    .row { all: unset; box-sizing: border-box; cursor: pointer; border-radius: inherit; -webkit-tap-highlight-color: transparent; }
    .row::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
    :host([frameless]:not([over-photo])) .row::after { inset-inline: calc(var(--space-8) * -1); }
    .row:hover::after { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .row:active::after { background: color-mix(in srgb, currentColor var(--state-pressed), transparent); }
    .row:focus-visible { outline: none; }
    .row:focus-visible::after { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-width) * -1); }
    :host([folded]) .tiles > * { position: relative; }
    .head {
      display: flex; align-items: center; gap: var(--space-8); margin: 0 0 var(--section-title-gap);
      font-size: var(--section-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong);
      --icon-size: var(--section-title-size);
    }
    .head.row { flex: 1; min-width: 0; margin: 0; }
    h2 { min-width: 0; margin: 0; font: inherit; }
    .head > mh-icon { color: var(--section-title-icon-fg); }
    :host([data-own-seed]) .head > mh-icon { color: var(--section-own-title-icon-fg); }
    :host([folded]) .row > .arrow { flex: none; color: var(--section-count-fg); --icon-size: var(--icon-m); }
    .row > .title + .arrow { margin-left: auto; }
    .grip {
      all: unset; box-sizing: border-box; position: relative; cursor: grab; touch-action: none; flex: none; display: grid; place-items: center;
      width: var(--icon-button-size); height: var(--icon-button-size); margin: calc(var(--space-8) * -1) 0 calc(var(--space-8) * -1) calc(var(--space-8) * -1);
      border-radius: var(--shape-full); color: var(--edit-handle-fg); --icon-size: var(--icon-m);
    }
    .grip:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    /*
     * Over a photo that is seen well each tile is a pane of its own, and the section has none under them. Its name with its icon,
     * its count, its button and what else would lie straight on the photo get a small ground, in the room they have anyway.
     * A frame is not to be seen then: with one or without, an open section is as wide, but for where own CSS can draw one, and
     * a collapsed one is the same strip. While editing a line shows how far each of them reaches.
     */
    :host([over-photo]:not([folded])) section:not(.pictured) { background: transparent; box-shadow: none; }
    :host([over-photo][editing]) section:not(.pictured) { border: var(--edit-ring-width) dashed var(--drop-border); }
    /* beside that line another one, for a photo that has its colour */
    :host([over-photo]:not([folded]):is([editing], [unfolded])) section:not(.pictured), :host([over-photo]:is([frameless][editing], [unfolded])) section.pictured { box-shadow: 0 0 0 var(--edit-ring-width) var(--photo-ring-bg); }
    :host([over-photo]:not([folded], [editing], [unfolded], [own-css])) section:not(.pictured) { padding: var(--section-frameless-pad); }
    :host([over-photo][folded]) section { background: var(--section-bg); box-shadow: inset 0 0 0 var(--section-outline-width) var(--section-outline); padding: var(--section-pad); }
    :host([over-photo]:not([folded])) :is(h2, .count, .note, .empty) { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    :host([over-photo]) .head:not(.row) {
      --_before: calc(var(--section-title-size) + var(--space-8) + var(--space-12)); padding-left: var(--space-12);
      margin-bottom: calc(var(--section-title-gap) + var(--space-4));
    }
    :host([over-photo]) .head > mh-icon { position: relative; }
    :host([over-photo]:not([folded])) h2 {
      margin: calc(var(--space-6) * -1) 0 calc(var(--space-6) * -1) calc(var(--_before) * -1); padding: var(--space-6) var(--space-16) var(--space-6) var(--_before); border-radius: var(--shape-xl);
    }
    :host([over-photo]:not([folded])) .count { margin-block: calc(var(--space-4) * -1); padding: var(--space-4) var(--space-12); border-radius: var(--shape-lg); }
    /* a count is short; what is said there while arranging can be a whole sentence, that makes way for the name and the button */
    :host([over-photo]) .head > .count:not(.concealed, .heading-hidden) { flex: none; white-space: nowrap; }
    :host([over-photo]) :is(.note, .empty) { width: fit-content; padding: var(--space-6) var(--space-12); border-radius: var(--shape-lg); }
    :host([over-photo]) .note { margin-top: 0; }
    :host([over-photo]) .grip > mh-icon, :host([over-photo]:not([bare])) .as > mh-icon { border-radius: var(--shape-full); background: var(--photo-text-bg); box-shadow: 0 0 0 var(--space-4) var(--photo-text-bg); }
    :host([over-photo]) mh-section-menu { margin-right: var(--space-4); --_ground: var(--photo-text-bg); --_round: var(--shape-full); }
    /*
     * No ground of its own among what own CSS draws, such as a picture under the page: what the dashboard puts on it itself then
     * brings the one that it has for the real state of a tile.
     */
    :host([bare]) :is(.grip > mh-icon, .row > mh-icon) {
      border-radius: var(--shape-full); background: var(--box-state-bg); box-shadow: 0 0 0 var(--space-4) var(--box-state-bg); color: var(--box-state-fg);
    }
    :host([bare]) .as { background: var(--box-state-bg); color: var(--box-state-fg); }
    :host([bare]) .add-slot { background-color: var(--box-state-bg); color: var(--box-state-fg); }
    :host([bare]) .add-slot:hover { background-color: color-mix(in srgb, currentColor var(--state-hover), var(--box-state-bg)); }
    :host([bare]) mh-section-menu { --_ground: var(--box-state-bg); --_round: var(--shape-full); --section-menu-trigger-fg: var(--box-state-fg); }
    .grip:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    /* what is said of a section goes under its name where the two do not fit beside each other */
    .fits { flex: 1; min-width: 0; display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; column-gap: var(--space-8); }
    .title { font-family: var(--font-display, inherit); overflow-wrap: anywhere; }
    /* a title or a count that says whether something is open or locked is never in letters out of a file, in which the one could be drawn as the other */
    :host([kept-letter~="title"]) .title { ${safeLetters} }
    :host([kept-letter~="count"]) .count { ${safeLetters} }
    .head > mh-section-menu { margin-left: auto; }
    :is(.count, .as) + mh-section-menu { margin-left: var(--space-4); }
    /* the floors beside the name and before what is counted, and the plan as a list before the menu */
    mh-plan-tabs { flex: 0 1 auto; margin: calc(var(--space-12) * -1) 0 calc(var(--space-12) * -1) var(--space-12); }
    .as {
      all: unset; box-sizing: border-box; position: relative; cursor: pointer; flex: none; display: grid; place-items: center; width: var(--icon-button-size); height: var(--icon-button-size); margin: calc(var(--space-8) * -1) 0 calc(var(--space-8) * -1) auto;
      border-radius: var(--shape-full); color: var(--section-menu-trigger-fg); --icon-size: var(--icon-m);
    }
    .count + .as { margin-left: var(--space-4); }
    .as:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .as:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    /* without a head they stand over the drawing */
    .over { display: flex; align-items: center; gap: var(--space-8); margin: 0 0 var(--section-title-gap); }
    .over > mh-plan-tabs { margin: 0; }
    .over > .as { margin-block: 0; }
    mh-plan-section + .tiles { margin-top: var(--section-title-gap); }
    /*
     * As a panel: what its place leaves goes to the plan, which has room there for the buttons below it whether they stand there or
     * not. How large it was drawn says nothing about that room, or it would never get smaller again. Rather than small above many
     * tiles it is nearly as large as elsewhere, and then the page is longer. The labels of alarms below it are beside that room.
     */
    :host([panel]) { --_usual: var(--plan-height); --_usual-phone: var(--plan-height-phone); }
    :host([panel]:not([hidden])), :host([panel]) section { display: flex; flex-direction: column; }
    :host([panel]) section { flex: 1 0 auto; }
    :host([panel]) mh-plan-section {
      --plan-height: calc(100% - var(--target-min) - var(--space-12)); --plan-height-phone: var(--plan-height);
      display: flex; flex-direction: column; justify-content: safe center; flex: 1 0 calc(var(--_usual) * .75); min-height: 0; margin-bottom: var(--_free, 0);
    }
    :host([panel]) mh-plan-section[phone] { flex-basis: calc(var(--_usual-phone) * .75); }
    /* without a frame there is little beside it, and nothing on the edge of the plan makes the page wider */
    :host([frameless]) mh-plan-section { --_beside: var(--space-8); }
    .count + .count { margin-left: var(--space-8); }
    .fits > .count { max-width: 100%; margin-left: 0; }
    .count { margin-left: auto; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-medium); color: var(--section-count-fg); }
    .note {
      display: flex; align-items: center; gap: var(--space-8); margin: calc(var(--space-6) * -1) 0 var(--section-title-gap);
      font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--section-count-fg); --icon-size: var(--icon-s);
    }
    .note.no-head { margin: 0 0 var(--section-title-gap); }
    .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--tile-gap); }
    .tiles[data-tall] { grid-auto-rows: minmax(var(--tile-height), auto); }
    /* a flow is half as wide as the section */
    .tiles > mh-flow-tile { grid-column: span 2; }
    .placeholder.wide, .placeholder.flow { grid-column: span 2; }
    .tiles > [data-cols="1"] { grid-column: span 1; }
    .tiles > [data-cols="2"] { grid-column: span 2; }
    .tiles > [data-cols="3"] { grid-column: span 3; }
    .tiles > [data-cols="4"] { grid-column: span 4; }
    .tiles > [data-rows="2"] { grid-row: span 2; }
    .tiles > [data-rows="3"] { grid-row: span 3; }
    .tiles > [data-fresh] { border-radius: var(--tile-radius); animation: arrive var(--motion-arrive) both; }
    @keyframes arrive { 0%, 60% { outline: var(--focus-width) solid var(--drop-border); } 100% { outline: var(--focus-width) solid transparent; } }
    .empty { grid-column: 1 / -1; margin: 0; padding: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--section-count-fg); }
    @container (width < ${TILE_GRID_WIDE_MIN_PX}px) {
      .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .tiles > mh-flow-tile:not([wide]):not([data-cols]), .placeholder.flow:not([data-cols]) { grid-column: span 1; }
      .tiles > :is([data-cols="2"], [data-cols="3"], [data-cols="4"]) { grid-column: span 2; }
      .head.floors { flex-wrap: wrap; }
      .head.floors > :is(h2, .fits) { flex: 1 1 0; }
      .head.floors > mh-plan-tabs { order: 1; flex-basis: 100%; margin: 0; }
    }
    /* what own CSS draws lies under everything; its box cuts off itself, for the menu has to reach past the section */
    section.free { position: relative; isolation: isolate; }
    section.free > .outer { border-radius: inherit; }
    /* so does a photo, that lies within the line around the box */
    section.pictured { position: relative; isolation: isolate; }
    section > mh-backdrop { position: absolute; inset: var(--section-outline-width); border-radius: inherit; }
    section.free > :is(.note, .tiles) { position: relative; z-index: var(--layer-box-hit); }
    /* a floor plan and what stands over it as well; it does not lie over the open menu of the head */
    section.free > :is(.over, mh-plan-section) { position: relative; z-index: var(--layer-box-hit); }
    section.free > mh-plan-section[menu-open] { z-index: var(--layer-box-controls); }
    /* a head that is drawn the plain way: over the backdrop as well, and its menu over the tiles */
    section.free > .head:not(.free) { position: relative; z-index: var(--layer-box-controls); }
    /* the plain head is there, unseen: it gives the strip over it its size, and who does not see the screen its heading */
    .head.free { position: relative; }
    .head.free > :is(mh-icon, h2, .count) { opacity: 0; }
    .head.free > :is(.grip, mh-section-menu) { z-index: var(--layer-box-controls); }
    /* a frame that own CSS puts around the name gets its room there too */
    @media (width >= ${PHONE_MAX_PX}px) { .head.free > h2 > .title { display: block; } }
    /* without more own CSS everything in the strip stands where the plain head has it, and stays off the grip and the button */
    .head > .outer { grid-template: minmax(0, 1fr) / auto minmax(0, 1fr); grid-auto-flow: dense; align-items: center; }
    .head:has(> .count) > .outer { grid-template-columns: auto minmax(0, 1fr) var(--_count, auto); }
    .head:has(> .count) > .outer > .title { margin-right: var(--space-8); }
    .head:has(> .grip) > .outer { padding-left: var(--icon-button-size); }
    .head:has(> mh-section-menu) > .outer { padding-right: var(--icon-button-size); }
    .head:has(> .count + mh-section-menu) > .outer { padding-right: calc(var(--icon-button-size) + var(--space-4)); }
    /* the space before the name goes with the icon, and the count has the last column: where own CSS leaves out the icon, the name starts in its place and the count stays */
    .outer > .icon { margin-right: var(--space-8); display: grid; color: var(--section-title-icon-fg); }
    :host([data-own-seed]) .outer > .icon { color: var(--section-own-title-icon-fg); }
    .outer > .title { justify-self: start; min-width: 0; }
    .outer > .count { grid-column: -2 / -1; }
    /* over a photo the same small grounds, no higher than the line: this layer cuts off what comes out of it */
    :host([over-photo]) .head > .outer > .icon { position: relative; }
    :host([over-photo]) .head > .outer > :is(.title, .count) { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); border-radius: var(--shape-xl); padding-inline: var(--space-12); }
    :host([over-photo]) .head > .outer > .title { margin-left: calc(var(--_before) * -1); padding-left: var(--_before); }
    :host([over-photo]) .head:not(:has(> .grip)) > .outer { padding-left: var(--space-12); }
    @media (width < ${PHONE_MAX_PX}px) {
      .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
      .count { flex: none; }
    }
    /* a value can be of any length; all of it is still there to be heard */
    :host([filled]) :is(h2, .outer) .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--section-title-lines); overflow: hidden; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    if (!this.hasUpdated) return;
    // what changed while it was not on the page neither it nor its tiles heard
    this.requestUpdate();
    for (const tile of this.shadowRoot?.querySelectorAll<TileHost>('[data-tile-id]') ?? []) tile.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.listening) stop();
    this.listening = [];
    this.watchCount(null);
    this.watchWidth(false);
    this.watchGround();
  }

  protected override firstUpdated(): void {
    // a colour that turns into another is only there once it did
    this.renderRoot.addEventListener('transitionend', (event) => { if ((event.target as Element).matches('section, .outer')) this.watchGround(); });
  }

  /** Its conditions hide it now, or it does not belong on this screen. */
  private get away(): boolean {
    return !this.always && this.section !== undefined && this.ctx?.smart?.sectionHidden(this.section.id) === true;
  }

  /** Of a section that does not belong on this screen the tiles that are there all the same: those in alarm. Null for all of them. */
  private get only(): ReadonlySet<string> | null {
    return this.always || !this.section ? null : this.ctx?.smart?.sectionOnly(this.section.id) ?? null;
  }

  /** The section as it stands here now: all of it while arranging. A tile that has to go waits while the focus is in it. */
  private standing(): Section {
    const { section, only } = this;
    if (only === null || this.editing || this.sizing) return section;
    const focus = this.focused?.dataset['tileId'];
    return { ...section, tiles: section.tiles.filter((spec) => only.has(spec.id) || spec.id === focus) };
  }

  /** Its heading was hidden; one that is collapsed has it whatever was chosen, also where it stands whole. */
  private get headingHidden(): boolean {
    return this.section.heading === false && !this.section.folded;
  }

  /** The head stands there: always while editing, otherwise unless it was hidden. */
  private get showsHead(): boolean {
    return !this.headingHidden || this.editing || this.folded;
  }

  /** Own CSS draws something in it. As one row it is one large button, and plain. */
  private get free(): boolean {
    return this.ctx?.box?.free.section === true && !this.folded;
  }

  /** Own CSS draws the heading: not one that says a real state, nor where something is said beside the name while arranging, nor with the floors of a plan beside it. */
  private get freeHead(): boolean {
    if (!this.free || this.concealed || this.headingHidden || this.arrangedWhole || this.section.plan) return false;
    return !titleReadsReal(this.here, this.ctx);
  }

  /**
   * While the theme has letters out of a file: which keeps to those of the app, the title or the count beside it, because
   * it says of something that it is locked, open or in alarm.
   */
  private get keptLetter(): string {
    if (this.ctx?.style?.ownLetters !== true || !this.section) return '';
    const { here, ctx } = this;
    const counts = countedTiles({ ...here, tiles: shownTiles(here, ctx) }).some((spec) => {
      const device = ctx.store.getDevice(spec.deviceId);
      return device !== undefined && realStateOf(spec, device) !== null;
    });
    return [...(titleReadsReal(here, ctx) ? ['title'] : []), ...(counts ? ['count'] : [])].join(' ');
  }

  /**
   * The photo behind it. Without its frame there is no box to lie in, and as one row it is a button; one that was not
   * chosen for a phone as well stays away there.
   */
  private findPhoto(): FoundFile | null {
    const { backdrop, frame } = this.section;
    if (!backdrop || frame === false || this.folded || (!backdrop.phone && this.ctx.screen?.phone === true)) return null;
    return this.ctx.files?.find(backdrop.file, 'photo') ?? null;
  }

  /** Which version of a photo is sharp enough as wide as it stands; null while that is not known. */
  private get version(): 'whole' | 'small' | null {
    return this.wide === 0 ? null : photoSize(this.wide, devicePixelRatio, this.ctx.screen?.wall === true || littleMemory());
  }

  /** What did not come of the photo may do so now. */
  private askPhotoAgain(): void {
    this.lights.again();
    this.shadowRoot?.querySelector('mh-backdrop')?.askAgain();
  }

  /** Whether a tile is red now, as it is itself: for an alarm of its device or for a limit of the owner. */
  private inAlarm(spec: DeviceTileSpec): boolean {
    const { store, smart, t } = this.ctx;
    const device = store.getDevice(spec.deviceId);
    return limitView(tileView(spec, device, t), spec, device, smart?.tile(spec.id), t).state === 'danger';
  }

  /**
   * A section whose head says something redraws when one of the devices it is about changes, and a collapsed one when any
   * in it does; one with conditions or a choice of screens, or with tiles that have them, when what is shown changes, and one
   * that is collapsed or whose title counts alarms when a limit is passed.
   */
  private listen(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
    if (!this.ctx || !this.section || !this.isConnected) return;
    const { smart } = this.ctx;
    const counts = this.folded || titleCounts(this.section);
    const turns = (spec: TileSpec): boolean => spec.show !== undefined || spec.screens !== undefined || (counts && spec.limits !== undefined);
    if (smart && (this.section.show !== undefined || this.section.screens !== undefined || this.section.tiles.some(turns))) this.listening.push(smart.subscribe(() => this.requestUpdate()));
    const ids = new Set([...headDeviceIds(this.section, this.ctx), ...(this.folded ? this.section.tiles.filter(isDeviceTile).map((spec) => spec.deviceId) : [])]);
    this.listening.push(...[...ids].map((id) => this.ctx.store.subscribeDevice(id, () => this.requestUpdate())));
    if (this.section.backdrop) this.listening.push(this.ctx.store.subscribeStructure(() => this.askPhotoAgain()));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.focused = this.focusedPart();
    if (changed.has('section') || changed.has('ctx') || changed.has('folded')) this.listen();
    this.photo = this.section && this.ctx ? this.findPhoto() : null;
    this.drawnLook = this.photo ? overPhoto(this.look) : this.look;
    this.toggleAttribute('over-photo', isOverPhoto(this.drawnLook));
    // not for whatever else is new: that a photo did not come changes what is known of the tiles, and would ask for it without end
    if (changed.has('ctx') && changed.get('ctx')?.files !== this.ctx?.files) this.askPhotoAgain();
    this.toggleAttribute('frameless', this.section?.frame === false);
    this.toggleAttribute('unfolded', this.arrangedWhole);
    this.toggleAttribute('filled', this.section?.title !== undefined);
    this.toggleAttribute('boxes', this.ctx?.box?.boxes === true);
    this.toggleAttribute('own-css', (this.ctx?.box?.version ?? 0) > 0);
    // hidden by its conditions or by the screen: while arranging it stays, faded; with the focus in it, it waits
    const { away } = this;
    const arranged = this.editing || this.sizing;
    // one that is not for this device says so while an alarm in it keeps it there as well
    this.concealed = arranged && (away || this.only !== null);
    this.hidden = away && !arranged && (this.hidden || this.focused === null);
    if (this.section) this.here = this.standing();
    // where only what is in alarm stands, that stands there as tiles
    this.planned = !!this.section && !!this.ctx && !this.folded && (this.only === null || arranged) && drawsPlan(this.section, this.ctx, { list: this.asList, sizing: this.sizing });
    const { keptLetter } = this;
    if (keptLetter) this.setAttribute('kept-letter', keptLetter);
    else this.removeAttribute('kept-letter');
    if (changed.has('section')) {
      const ids = new Set(this.section.tiles.map((spec) => spec.id));
      for (const id of [...this.ownTiles.keys()]) if (!ids.has(id)) this.ownTiles.delete(id);
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    const { focused } = this;
    this.focused = null;
    if (focused && focusLost()) {
      // a tile that moved up or down on a phone lost the focus on the way: it gets it back where it stands now
      if (focused.isConnected) focused.focus({ preventScroll: true });
      // what is not there any more, now that the section is collapsed or opened out
      else if (this.folded || changed.has('folded')) void this.keepFocus();
    }
    if (changed.has('seed') || changed.has('mode') || changed.has('look') || this.themed !== this.drawnLook) applySectionTheme(this, this.seed, this.mode, this.themed = this.drawnLook, this.look);
    this.watchCount(this.isConnected ? this.shadowRoot?.querySelector<HTMLElement>('.head.free > .count') ?? null : null);
    this.watchWidth(this.isConnected && this.photo !== null);
    // not for every value that a device tells
    if (changed.size > 0 || !this.stopConditions) this.watchGround(true);
    if (this.dropAt) this.shadowRoot?.querySelector<HTMLElement>('.placeholder')?.style.setProperty('--_height', pixels(this.dropAt.height));
  }

  /** Beside a name that is too long the count gives way, and only the plain head knows how much: never less than that, whatever is rounded. */
  private watchCount(count: HTMLElement | null): void {
    if (count === this.counted || typeof ResizeObserver === 'undefined') return;
    this.widths?.disconnect();
    this.counted?.closest<HTMLElement>('.head')?.style.removeProperty('--_count');
    this.counted = count;
    if (!count) return;
    this.widths ??= new ResizeObserver(([entry]) => {
      const width = entry?.borderBoxSize[0]?.inlineSize;
      if (width !== undefined) this.counted?.closest<HTMLElement>('.head')?.style.setProperty('--_count', pixels(Math.ceil(width * 100) / 100));
    });
    this.widths.observe(count);
  }

  /** How wide it stands, for as long as it has a photo. It is drawn again only when that asks for another version of it. */
  private watchWidth(on: boolean): void {
    if (on === (this.wideness !== null) || typeof ResizeObserver === 'undefined') return;
    this.wideness?.disconnect();
    this.wideness = null;
    if (!on) return;
    this.wideness = new ResizeObserver(([entry]) => {
      const wide = entry?.borderBoxSize[0]?.inlineSize ?? 0;
      // while it is hidden it has none, and keeps the one it had
      if (wide === 0) return;
      const before = this.version;
      this.wide = wide;
      if (this.version !== before) this.requestUpdate();
    });
    this.wideness.observe(this);
  }

  /**
   * Whether it has no ground of its own (`bare`), where own CSS can draw what is behind it: looked at again when a condition of
   * that CSS turns. `drawn`: it was drawn just now, and others with it.
   */
  private watchGround(drawn = false): void {
    const { hears } = this;
    if (hears) this.stopConditions ??= hearConditions(() => this.watchGround());
    else {
      this.stopConditions?.();
      this.stopConditions = null;
    }
    if (drawn && hears) lookLater(this);
    else sayBare([this]);
  }

  /** Whether its ground counts: only where own CSS can draw it. */
  private get hears(): boolean { return this.isConnected && (this.ctx?.box?.version ?? 0) >= FREES_FROM; }

  /** Whether it is seen to have no ground of its own now. */
  get groundless(): boolean {
    const box = this.hears ? this.shadowRoot?.querySelector('section') : null;
    return !!box && !hasGround(box);
  }

  /** It is collapsed, but stands whole because it is arranged. */
  private get arrangedWhole(): boolean {
    return this.section?.folded === true && (this.editing || this.sizing);
  }

  /** The tile of this section that has the focus, or the row it is collapsed to, found along the way the focus goes down from the page. */
  private focusedPart(): HTMLElement | null {
    let element: Element | null = document.activeElement;
    while (element) {
      if (element instanceof HTMLElement && (element.dataset['tileId'] !== undefined || element.classList.contains('row')) && element.getRootNode() === this.shadowRoot) return element;
      element = element.shadowRoot?.activeElement ?? null;
    }
    return null;
  }

  /** Its floor plan was chosen to be seen as a list on this device. */
  private get asList(): boolean {
    return this.ctx.plans?.asList(this.section.id) === true;
  }

  /** The tiles in its grid: all of them, or with its floor plan drawn those that have no place on that. */
  private inGrid(tiles: readonly TileSpec[]): TileSpec[] {
    return this.planned ? tiles.filter((spec) => !standsOnPlan(this.section, spec)) : [...tiles];
  }

  /** The places of the tiles on the page, in order. */
  tileSlots(): Slot[] {
    const slots = this.inGrid(this.section.tiles).flatMap((spec) => {
      const tile = (this.tileStore ?? this.ownTiles).get(spec.id);
      if (!tile) return [];
      const { left, top, width, height } = tile.getBoundingClientRect();
      return [{ id: spec.id, left: left + window.scrollX, top: top + window.scrollY, width, height }];
    });
    return this.planned ? this.withOnPlan(slots) : slots;
  }

  /** One on the plan gets a place without any width beside the tile it comes after, so that the places still count every tile. */
  private withOnPlan(slots: Slot[]): Slot[] {
    const first = slots.find(({ id }) => id !== this.dragged);
    if (!first) return slots;
    const { tiles } = this.section;
    let [near, edge] = [first, first.left - BESIDE * tiles.length];
    return tiles.flatMap((spec) => {
      const own = slots.find(({ id }) => id === spec.id);
      if (own) {
        if (own.id !== this.dragged) [near, edge] = [own, own.left + own.width];
        return [own];
      }
      edge += BESIDE;
      return [{ id: spec.id, left: edge, top: near.top, width: 0, height: near.height }];
    });
  }

  private onSelect(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
    if (event.detail.group === 'layout' || event.detail.group === 'span' || event.detail.group === 'display') {
      this.emit('section-action', { action: event.detail.id as SectionAction });
      return;
    }
    if (event.detail.group === 'plan') {
      if (event.detail.id === 'edit') this.emit('open-plan');
      else this.emit('section-action', { action: event.detail.id as SectionAction });
      return;
    }
    if (event.detail.group === 'plan-turn') { this.turnPlan(event.detail.id !== 'never'); return; }
    const seed = chosenSeed(event.detail);
    if (seed === undefined) return;
    this.dispatchEvent(new CustomEvent('section-seed', { detail: { sectionId: this.section.id, seed }, bubbles: true, composed: true }));
  }

  /** `whole`: it takes the width of its row, as the only one there. */
  private tileFor(spec: TileSpec, whole = this.shownAlone === spec.id): TileHost {
    const tiles = this.tileStore ?? this.ownTiles;
    let tile = tiles.get(spec.id);
    // a tile whose device changed can become another kind
    if (!tile || tile.localName !== tileTag(spec.kind)) {
      tile = createTile(spec, this.ctx, this.density) as TileHost;
      tile.setAttribute('exportparts', TILE_PARTS);
      tiles.set(spec.id, tile);
    }
    if (tile.spec !== spec) tile.spec = spec;
    if (tile.ctx !== this.ctx) tile.ctx = this.ctx;
    if (tile.density !== this.density) tile.density = this.density;
    const editing = this.editing || this.sizing;
    if (tile.editing !== editing) tile.editing = editing;
    if (tile.sizing !== this.sizing) tile.sizing = this.sizing;
    if (tile.panel) tile.panel = false;
    tile.dataset['tileId'] = spec.id;
    if (tile.alone !== whole) tile.alone = whole;
    tile.toggleAttribute('data-dragged', spec.id === this.dragged);
    tile.toggleAttribute('data-fresh', this.freshTiles.includes(spec.id));
    return tile;
  }

  /** The name, for everything that is named after the section: the owner's own, otherwise that of the app in the language of the app. */
  get heading(): string {
    return sectionTitle(this.section, this.ctx.t);
  }

  private emit(type: 'open-add' | 'open-section' | 'open-plan' | 'section-action', detail: { action?: SectionAction } = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail: { sectionId: this.section.id, ...detail }, bubbles: true, composed: true }));
  }

  /** The focus goes to where the section starts: the row it is collapsed to, or the first thing in it that can be operated. */
  focusContent(): void {
    if (this.shadowRoot) focusables(this.shadowRoot)[0]?.focus();
  }

  /** What had the focus is gone: once all of the section is drawn it goes to where that starts, unless it went somewhere else. */
  private async keepFocus(): Promise<void> {
    await Promise.all([...this.shadowRoot?.querySelectorAll<LitElement>('mh-section-menu, [data-tile-id]') ?? []].map((part) => part.updateComplete));
    if (focusLost()) this.focusContent();
  }

  /** The focus goes to the menu button, where a moved section is moved further. */
  focusMenu(): void {
    this.shadowRoot?.querySelector<MhSectionMenu>('mh-section-menu')?.focus();
  }

  /** What has this tile on its floor plan; null where it is not to be seen on that. */
  onPlan(tileId: string): HTMLElement | null {
    return this.shadowRoot?.querySelector('mh-plan-section')?.seenBy(tileId) ?? null;
  }

  /** The focus goes to the place to add a tile: where a new section goes on, or one whose last tile is gone. */
  focusAdd(): void {
    this.shadowRoot?.querySelector<HTMLElement>('.add-slot')?.focus();
  }

  private openMenu(): void {
    const menu = this.shadowRoot?.querySelector<MhSectionMenu>('mh-section-menu');
    if (menu) menu.toggle(true);
  }

  /** "Nu verborgen" and why; first of all that it does not belong on this screen. */
  private concealedText(): string {
    const { t, store, smart } = this.ctx;
    if (this.only !== null || smart?.sectionElsewhere(this.section.id)) return t('screens.notHere');
    const [first] = this.section.show ?? [];
    const devices = Object.fromEntries(store.getDevices().map((device) => [device.id, device]));
    return first ? t('tile.join', { a: t('smart.hiddenNow'), b: ruleText(first, t, devices, this.ctx.names?.() ?? {}, null) }) : t('smart.hiddenNow');
  }

  /** What is said after the title of a hidden section while arranging. */
  private renderConcealed() {
    return html`<span class="count concealed"><mh-icon name="visibility_off"></mh-icon>${this.concealedText()}</span>`;
  }

  private renderGrip() {
    // in a panel it stands alone, and is not dragged
    if (!this.editing || this.panel) return nothing;
    return html`<button class="grip hit" data-grip aria-label=${this.ctx.t('edit.grip', { name: this.heading })} @click=${() => this.openMenu()}><mh-icon name="drag_indicator"></mh-icon></button>`;
  }

  /** The id of the only tile that is shown, a tile that hides itself not counted; null when there are more or none. */
  private get shownAlone(): string | null {
    const tiles = this.tileStore ?? this.ownTiles;
    const shown = this.inGrid(this.here.tiles).filter((spec) => tiles.get(spec.id)?.hidden !== true);
    return shown.length === 1 ? shown[0]!.id : null;
  }

  /**
   * The tiles in rows of two on a phone, with the gaps before wide ones filled; as they are anywhere else. A tile that
   * is not drawn yet is as wide as it will be: so no tile moves once it stands, and a widget does not load again.
   */
  private ordered(): TileSpec[] {
    const tiles = this.inGrid(this.here.tiles);
    if (this.density !== 'phone') return tiles;
    const elements = new Map(tiles.map((spec) => [spec, this.tileFor(spec)]));
    const wide = (spec: TileSpec): boolean => {
      const tile = elements.get(spec)!;
      return tile.hasUpdated ? tile.wide : phoneWide(spec, tile.alone) || secondRow(spec, this.density) || (spec.kind === 'widget' && spec.rows !== undefined && spec.rows > 1);
    };
    return filledOrder(tiles, wide, (spec) => !elements.get(spec)!.hidden);
  }

  /** Replies to a tile resize drag with the current grid column width, row height, gap and active column count. */
  private onResizeMeasure(event: CustomEvent<{ reply: (m: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 }) => void }>): void {
    event.stopPropagation();
    const grid = this.shadowRoot?.querySelector<HTMLElement>('.tiles');
    const innerWidth = grid?.clientWidth || grid?.getBoundingClientRect().width || 0;
    const maxCols: 2 | 4 = innerWidth > 0 && innerWidth < TILE_GRID_WIDE_MIN_PX ? 2 : 4;
    const computed = grid ? getComputedStyle(grid) : null;
    const parsePx = (value: string | undefined): number => {
      const n = value ? Number.parseFloat(value) : Number.NaN;
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const fallback = rustigExpressive.density[this.density];
    const gap = parsePx(computed?.columnGap) || parsePx(computed?.getPropertyValue('--tile-gap')) || parsePx(fallback['density-tile-gap']);
    const rowHeight = parsePx(computed?.getPropertyValue('--tile-height')) || parsePx(fallback['density-tile-height']);
    const colWidth = innerWidth > 0 ? (innerWidth - gap * (maxCols - 1)) / maxCols : rowHeight;
    event.detail.reply({ colWidth, rowHeight, gap, maxCols });
  }

  /** The tiles with the empty place between them; the dragged tile itself does not count. */
  private withPlaceholder(): (TileSpec | typeof PLACEHOLDER)[] {
    if (!this.dropAt) return this.ordered();
    const tiles = this.inGrid(this.section.tiles);
    // the place counts all tiles, also those on the plan
    const before = this.section.tiles.filter((spec) => spec.id !== this.dragged).slice(this.dropAt.index).find((spec) => tiles.includes(spec));
    const at = before === undefined ? tiles.length : tiles.indexOf(before);
    return [...tiles.slice(0, at), PLACEHOLDER, ...tiles.slice(at)];
  }

  private renderTiles() {
    const { section, ctx, editing, dropAt, planned } = this;
    const tiles = this.inGrid(this.here.tiles);
    // under a plan that has all of them there is nothing, also no gap
    if (planned && tiles.length === 0 && !editing && !dropAt) return nothing;
    const isTall = (spec: TileSpec) => (spec.rows === 2 || spec.rows === 3) && (this.density !== 'phone' || spec.kind === 'widget');
    const store = this.tileStore ?? this.ownTiles;
    const previewTall = this.density !== 'phone' && tiles.some((spec) => store.get(spec.id)?.hasAttribute('data-rows') === true);
    const hasTall = tiles.some((spec) => isTall(spec) && (editing || ctx.smart?.tile(spec.id)?.hidden !== true))
      || previewTall
      || (dropAt?.rows !== undefined && dropAt.rows > 1 && this.density !== 'phone');
    const empty = section.tiles.length === 0 && !dropAt && !planned ? html`<p class="empty">${ctx.t(editing ? 'edit.sectionEmpty' : 'section.empty')}</p>` : nothing;
    const add = editing ? html`<button class="add-slot" @click=${() => this.emit('open-add')}><mh-icon name="add"></mh-icon>${ctx.t('edit.addTile')}</button>` : nothing;
    // a tile that becomes wider, narrower, hidden or shown changes the rows on a phone
    return html`<div class="tiles" ?data-tall=${hasTall} @tile-shape=${() => this.requestUpdate()}
      @tile-resize-measure=${(e: CustomEvent<{ reply: (m: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 }) => void }>) => this.onResizeMeasure(e)}>${repeat(this.withPlaceholder(), (item) => (item === PLACEHOLDER ? item : item.id), (item) => (item === PLACEHOLDER
      ? html`<div class="placeholder ${dropAt?.wide ? 'wide' : ''} ${dropAt?.flow ? 'flow' : ''}" data-cols=${dropAt?.cols ?? nothing} data-rows=${dropAt?.rows && dropAt.rows > 1 ? dropAt.rows : nothing}></div>` : this.tileFor(item)))}${empty}${add}</div>`;
  }

  private readonly openRow = (event: Event): void => {
    // where a tap gives a button no focus, it gets it here: that is what the focus goes back to
    (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    this.emit('open-section');
  };

  /** Collapsed: the heading as one button, and under it what is in alarm. The tile of a device that has the focus keeps its place until the focus goes. */
  private renderFolded(parts: string) {
    const { section, here, ctx, focused } = this;
    const { t } = ctx;
    const count = headCount(here, ctx);
    const title = this.texts.fill(titleUse(here, ctx), this.heading);
    const shown = here.tiles.filter(isDeviceTile).filter((spec) => this.inAlarm(spec) || focused?.dataset['tileId'] === spec.id);
    return html`<section part=${parts} aria-labelledby=${this.headingId}>
      <h2 class="fold"><button class="row head" aria-label=${count ? t('section.foldedOpen', { name: title, count }) : t('section.foldedOpenPlain', { name: title })} @click=${this.openRow}><mh-icon name=${shownSectionIcon(section)} filled></mh-icon><span class="title" id=${this.headingId} part="section-title">${title}</span>${count ? html`<span class="count" part="section-count">${count}</span>` : nothing}<mh-icon class="arrow" name="chevron_right"></mh-icon></button></h2>
      ${shown.length > 0 ? html`<div class="tiles">${repeat(shown, (spec) => spec.id, (spec) => this.tileFor(wideOne(spec), true))}</div>` : nothing}
    </section>`;
  }

  /** The name as it stands large on the page, in the plain head as in what own CSS draws. */
  private renderTitle(name: string, part = 'section-title') {
    return html`<span class="title" part=${part}>${this.texts.fill(titleUse(this.here, this.ctx), name)}</span>`;
  }

  /** What is counted beside the name; for the label of a collapsed section it makes way. */
  private renderCount(part = 'section-count') {
    const count = this.headingHidden || this.arrangedWhole ? '' : headCount(this.here, this.ctx);
    return count ? html`<span class="count" part=${part}>${count}</span>` : nothing;
  }

  /** The name in the head, with what is said beside it. */
  private renderNamed(name: string) {
    const { ctx, headingHidden } = this;
    return html`<h2 id=${this.headingId}>${this.renderTitle(name)}</h2>${this.renderFloors()}${this.concealed ? this.renderConcealed() : this.renderCount()}${headingHidden && this.editing ? html`<span class="count heading-hidden">${ctx.t('edit.section.headingHidden')}</span>` : nothing}`;
  }

  // ----- its floor plan -----

  /** The floors of its plan as tabs, while that is drawn. */
  private renderFloors() {
    if (!this.planned || this.section.plan!.view.floors.length < 2) return nothing;
    return html`<mh-plan-tabs .section=${this.here} .ctx=${this.ctx} .floor=${this.floor} @plan-floor=${this.onFloor}></mh-plan-tabs>`;
  }

  /** From the plan to its tiles as a list and back, which this device remembers; not where only tiles are drawn anyhow. */
  private renderAs() {
    const { ctx: { plans, widgets, t }, section, asList } = this;
    if (!plans || !section.plan || this.sizing || widgets?.safe?.() === true || (this.only !== null && !this.editing)) return nothing;
    return html`<button class="as hit" type="button" aria-label=${t(asList ? 'plan.asPlan' : 'plan.asList')} @click=${() => { plans.setList(section.id, !asList); this.requestUpdate(); }}><mh-icon name=${asList ? 'map' : 'view_agenda'}></mh-icon></button>`;
  }

  /** Without a head, what would be in that. */
  private renderOver() {
    const [floors, as] = [this.renderFloors(), this.renderAs()];
    return floors === nothing && as === nothing ? nothing : html`<div class="over">${floors}${as}</div>`;
  }

  private readonly onFloor = (event: CustomEvent<{ id: string }>): void => {
    event.stopPropagation();
    this.floor = event.detail.id;
  };

  private renderPlan() {
    const { here, ctx } = this;
    if (!this.planned) return nothing;
    return html`<mh-plan-section exportparts=${PLAN_PARTS} .section=${here} .ctx=${ctx} .name=${this.heading} .floor=${this.floor} .mode=${this.mode} ?editing=${this.editing} ?still=${this.still} ?phone=${this.density === 'phone'} .onPage=${!this.fixed && !this.panel} .panel=${this.panel} .overPhoto=${isOverPhoto(this.drawnLook)} ?canPlan=${this.mayPlan}
      @plan-floor=${this.onFloor} @toggle=${this.onToggle}></mh-plan-section>`;
  }

  /** Who is here can open its floor plan to draw on it. */
  private get mayPlan(): boolean {
    const { canArrange, kiosk } = this.ctx.status();
    return this.canPlan && this.section.plan !== undefined && canArrange !== false && kiosk !== true && !this.fixed;
  }

  /** What is chosen of its plan, before the colours: to draw on it, to make or to lose one while editing, and whether a long one lies on its side on a phone. */
  private planGroups(): MenuGroup[] {
    const { section: { plan }, ctx: { t } } = this;
    const items: MenuItem[] = [...(this.mayPlan ? [{ id: 'edit', label: t('plan.edit'), checked: null, icon: 'edit' as const }] : []), ...(this.editing ? planItems(this.place, t) : [])];
    const own: MenuGroup[] = items.length > 0 ? [{ kind: 'items', id: 'plan', title: t('plan.add'), items }] : [];
    if (!plan) return own;
    const long = this.boardId !== '' && plan.view.floors.some((floor) => liesOnSide(floor, true, true, 'auto'));
    const never = plan.view.turn === 'never';
    return [
      ...own,
      ...(long ? [{ kind: 'items' as const, id: 'plan-turn', title: t('plan.turn'), items: [{ id: 'auto', label: t('plan.turn.auto'), checked: !never }, { id: 'never', label: t('plan.turn.never'), checked: never }] }] : []),
    ];
  }

  private turnPlan(turns: boolean): void {
    const { turn: _turn, ...view } = this.section.plan!.view;
    const edit: LayoutEdit = { type: 'set-plan', dashboardId: this.boardId, sectionId: this.section.id, plan: turns ? view : { ...view, turn: 'never' } };
    this.dispatchEvent(new CustomEvent('layout-edit', { detail: { edit }, bubbles: true, composed: true }));
  }

  /** While a menu of it is open it lies over its neighbours. */
  private readonly onToggle = (event: CustomEvent<{ open: boolean }>): void => {
    event.stopPropagation();
    this.menuOpen = event.detail.open;
  };

  /** The photo under everything in its box, with its veil: as strong as somebody chose it, or else as was measured for the colours of this section. */
  private renderPhoto(file: FoundFile) {
    const { section, version } = this;
    const { veil, focus } = section.backdrop!;
    const light = this.lights.of(file);
    // it waits while it is measured, so that the veil never jumps under the eyes, and until it is known how large it has to be, so that it is fetched once
    const src = version === null || (veil === undefined && light === undefined) ? null : file.address(version);
    const least = light && veil === undefined ? veilUnder(light, coloursOn(this.drawnLook, this.baseSeed, this.mode, this.seed), 'section') : null;
    return html`<mh-backdrop .section=${section.id} .free=${false} .photo=${{ src, focus, from: 'layout' }} .veil=${shownVeil(veil, least)} .known=${{ id: file.info.id, light: light ?? null }}></mh-backdrop>`;
  }

  override render() {
    const { section, ctx, headingHidden, photo } = this;
    const frameless = section.frame === false;
    const states = [...(this.seed !== null ? ['own-colour'] : []), ...(frameless ? ['frameless'] : [])];
    const parts = ['section', ...states].join(' ');
    if (this.folded) return this.renderFolded(parts);
    const { free, freeHead } = this;
    // a rule cannot say what a part is in, so each says itself of what section it is; one without its frame has nothing under its tiles
    const drawn = (name: string): string => [name, ...states, FREE_STATE].join(' ');
    const showHead = this.showsHead;
    const title = this.heading;
    const icon = shownSectionIcon(section);
    const colours = [...this.planGroups(), ...colourGroups(title, this.seed, this.baseSeed, ctx.t)];
    const groups = this.editing ? [...sectionMenuGroups('section', { ...this.place, frame: !frameless, heading: section.heading !== false, ...(this.panel ? {} : { folded: section.folded === true }) }, ctx.t), ...colours] : colours;
    const kinds = [...(free ? ['free'] : []), ...(photo ? ['pictured'] : [])].join(' ');
    return html`<section class=${kinds || nothing} part=${parts} aria-labelledby=${showHead ? this.headingId : nothing} aria-label=${showHead ? nothing : title}>
      ${photo ? this.renderPhoto(photo) : free && !frameless ? html`<div class="outer" part=${drawn('section-backdrop')} aria-hidden="true"></div>` : nothing}
      ${showHead ? html`<div class=${freeHead ? 'head free' : this.planned ? 'head floors' : 'head'} ?data-concealed=${this.concealed} ?data-heading-hidden=${headingHidden && this.editing}>${this.renderGrip()}<mh-icon name=${icon} filled></mh-icon>${this.arrangedWhole ? html`<div class="fits">${this.renderNamed(title)}<span class="count">${ctx.t('edit.section.folded')}</span></div>` : this.renderNamed(title)}${this.renderAs()}${ctx.status().canArrange === false || this.fixed || this.sizing ? nothing : html`<mh-section-menu
        label=${title} .t=${ctx.t} .groups=${groups}
        @select=${(e: CustomEvent<{ group: string; id: string }>) => this.onSelect(e)}
        @toggle=${this.onToggle}></mh-section-menu>`}${freeHead ? html`<div class="outer" part=${drawn('section-head')} aria-hidden="true"><span class="icon" part=${drawn('section-icon')}><mh-icon name=${icon} filled></mh-icon></span>${this.renderTitle(title, drawn('section-title'))}${this.renderCount(drawn('section-count'))}</div>` : nothing}</div>` : nothing}
      ${this.note && this.here === section ? html`<p class=${showHead ? 'note' : 'note no-head'}><mh-icon name="lock"></mh-icon>${this.note}</p>` : nothing}
      ${showHead ? nothing : this.renderOver()}${this.renderPlan()}${this.renderTiles()}
    </section>`;
  }
}

if (!customElements.get('mh-section')) customElements.define('mh-section', MhSection);

declare global {
  interface HTMLElementTagNameMap { 'mh-section': MhSection }
}
