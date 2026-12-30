import { isPages, pagesOf, PANELS_ID } from '../../layout/pages';
import type { HeroChart } from '../../layout/types';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import { canAlarm } from '../../dashboard/status';
import { sectionId, type Dashboard, type Section, type SectionKind, type SectionSpan, type TileCols, type TileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import { shownBlocks, shownColumns, type Block, type BoardView } from '../../layout/board';
import type { FoundFile } from '../../files/resolve';
import type { LayoutEdit } from '../../layout/edit';
import type { GoneItem, NewItem } from '../../layout/reconcile';
import { OVERVIEW_ID, type Column, type Focus, type HubLayout, type PanelCorner, roomBoardId, ROOMS_ID, type RoomPhoto } from '../../layout/types';
import type { Room } from '../../rooms/rooms';
import type { Mode, ShownDensity } from '../../theme/types';
import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { COLUMNS_MIN_PX, GRID_2_MIN_PX, GRID_3_MIN_PX, GRID_4_MIN_PX, PHONE_MAX_PX } from '../breakpoints';
import { RUSTIG_STYLE, applySectionTheme } from '../apply-theme';
import { isOverPhoto, overPhoto, type Style } from '../../theme/styles';
import type { BoardSketch } from '../model/board-sketch';
import { cornerItems, fullAlarms, type CornerGo, type FullAsk } from '../model/full-view';
import { headerChips, type HeaderChip } from '../model/header-view';
import { limitNotes, type LimitNote } from '../../smart/past';
import { sectionTitle, shownSectionIcon } from '../model/layout';
import type { Slot } from '../model/drop';
import { flowView, tileView } from '../model/tile-view';
import { ownNames } from '../model/own-name';
import { widgetSpan } from '../model/resize';
import { pixels } from '../pixels';
import { attachDrag, type DragHost, type DropResult } from '../parts/drag';
import type { IconName } from '../icons/icons';
import { sharedStyles } from '../parts/shared-styles';
import { observeSwipe, type SwipeHandlers, type SwipeSide } from '../parts/swipe-boards';
import { createTile } from '../tiles/registry';
import type { TileResizeDetail } from '../tiles/tile-base';
import type { MenuGroup } from '../parts/menu';
import { firstPlan, noPlanFor, planRemoval } from '../model/new-plan';
import { goneName } from '../model/plan-view';
import { addSlotStyles } from './add-slot';
import { asRow, DIM_CLOSE_MS, DimLayer, flowNote, fullPanel, measureSafeEdges, panelTile, planAway, RoomToLeave, safeEdges, safeEdgeStyles, setFull, shownTiles } from './board-parts';
import { goneMenuGroups, moveToGroups, tileMenuGroups, type SectionAction, type SectionPlace } from './edit-menus';
import type { MhHero } from './hero';
import type { RailBoard, RailTarget } from './rail';
import type { MhPagesEditor } from './pages-editor';
import type { DropPlace, MhSection, TileHost } from './section';
import '../backdrop';
import { photoLights } from '../model/photo-lights';
import { behindPage } from '../model/theme-photo';
import '../parts/banner';
import '../parts/button';
import '../parts/chip';
import '../parts/corner-button';
import type { MhCornerButton } from '../parts/corner-button';
import '../parts/empty-state';
import type { PlanAsk } from '../panels/plan-floors';
import { deepActiveElement, holdsFocus } from '../parts/focus-trap';
import '../parts/full-alarm';
import '../parts/menu';
import type { MhMenu } from '../parts/menu';
import './board-sketch';
import './edit-bar';
import './sizing-bar';
import type { MhSizingBar } from './sizing-bar';
import './header';
import './hero';
import './news-card';
import type { PlaceOption } from './news-card';
import type { NextStep } from '../../onboarding/next-steps';
import './next-card';
import './nav-bar';
import './rail';
import './room-card';
import './rooms-screen';
import type { MhRooms } from './rooms-screen';
import './section';
import './skeleton';
import './swipe-tip';
import { BACKDROP_PARTS, HEADER_PARTS, HERO_PARTS, NAV_PARTS, RAIL_PARTS, SECTION_PARTS } from '../part-names';

export { DIM_CLOSE_MS };

/** The section whose floor plan is drawn on, and what is open of that at the beginning. */
export interface PlanEditing { sectionId: string; start?: 'starters' }

interface Drawn { boardId: string; sectionId: string; floor: string; top: number; from: HTMLElement | null }

/** So long the pages of a small panel are waited for. */
const PAGES_WAIT_MS = 4000;
/** How long the page takes to go away once a swipe is lifted, before the other dashboard opens (motion-effects). */
export const SWIPE_SETTLE_MS = 200;
/** How long it takes to come back (motion-spatial). */
export const SWIPE_BACK_MS = 500;

/** A swipe, from the moment a finger turns out to swipe until the page is still again. */
interface Sweep {
  side: SwipeSide;
  /** Where it goes, and what shows of it meanwhile; null where there is nothing on that side. */
  to: { board: RailBoard; sketch: BoardSketch } | null;
  /** Lifted now, it goes there. */
  ready: boolean;
  /** Under the finger; or lifted, and coming back or going out by itself. */
  phase: 'finger' | 'back' | 'out';
  /** For who asked for less movement: the page stays where it is, and only the label shows. */
  still: boolean;
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The dashboard screen: the rail, the bar at the top when the
 * connection is gone or back, the header, and then the skeleton, an empty state or the blocks of the open
 * dashboard (a BoardView) in two columns (7 to 5) from COLUMNS_MIN_PX wide. While editing, the edit bar is
 * at the top and every column ends with "Sectie toevoegen"; the menus of tiles and sections report `layout-edit`,
 * and a move is announced for screen readers. Tiles and sections can be dragged (8.4); this element is what the
 * dragging measures and shows its empty place on. On a phone, while tiles are made wider or narrower, the bar of that
 * is at the top and Escape ends it (`sizing-done`). There a finger that goes across changes the dashboard too (`swipe`):
 * the page goes along with it, with a sketch of the other one beside it, and when that opens this reports `swiped` and
 * `navigate`. While nobody knows of that yet (`swipeTip`) a tip above the bar says it, until `swipe-tip-ok`.
 * What own CSS draws under the page and a photo there stand still, also while a swipe moves the page over them. Under the
 * rest screen (`resting`) the photo is let go of.
 *
 * A panel that somebody chose to have over the whole screen (`fullScreen`) has no bar and no header: the button in the
 * corner leads to the rest, by the events of the bar, and the alarms lie over the widget. Whatever keeps it from that, the
 * usual panel is drawn.
 */
export class MhDashboard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    ownCss: { type: Boolean },
    cssAtBars: { attribute: false },
    board: { attribute: false },
    heroChart: { attribute: false },
    boards: { attribute: false },
    rooms: { attribute: false },
    roomsOpen: { type: String },
    room: { attribute: false },
    boardName: { type: String },
    boardIcon: { type: String },
    greeting: { attribute: false },
    boardMenu: { attribute: false },
    editing: { type: Boolean },
    sizing: { type: Boolean },
    sizable: { type: Boolean },
    canUndo: { type: Boolean },
    firstTime: { type: Boolean },
    phase: { type: String },
    emptyReason: { type: String },
    banner: { type: String },
    density: { type: String },
    connecting: { type: Boolean },
    activePanel: { type: String },
    sectionSeeds: { attribute: false },
    mode: { type: String },
    look: { attribute: false },
    baseSeed: { attribute: false },
    photo: { attribute: false },
    roomPhotos: { attribute: false },
    roomsBeside: { attribute: false },
    canPlan: { type: Boolean },
    layout: { attribute: false },
    dashboard: { attribute: false },
    planEditing: { attribute: false },
    resting: { type: Boolean, reflect: true },
    freshTiles: { attribute: false },
    news: { attribute: false },
    gone: { attribute: false },
    nameOfBoard: { attribute: false },
    next: { attribute: false },
    arriving: { type: Boolean, reflect: true },
    pointEdit: { type: Boolean },
    swipe: { type: Boolean },
    swipeTip: { type: Boolean },
    overlaid: { type: Boolean },
    sketchOf: { attribute: false },
    panels: { attribute: false },
    nameOfTile: { attribute: false },
    fullScreen: { attribute: false },
    panelHere: { type: Boolean },
    pagesScript: { state: true },
    now: { state: true },
    sweep: { state: true },
    tipHeight: { state: true },
    tileMenu: { state: true },
    drag: { state: true },
    dragging: { type: Boolean, reflect: true },
    announcement: { state: true },
  };

  declare ctx: UiContext;
  /** Own CSS is on. */
  declare ownCss: boolean;
  /** It changes something where the bars are: the buttons to the theme and the settings keep their own ground. */
  declare cssAtBars: boolean;
  /** The open dashboard. */
  declare board: BoardView | null;
  /** The chart in the hero of this dashboard; null for none. */
  declare heroChart: HeroChart | null;
  /** What stands in the bar. */
  declare boards: RailBoard[];
  /** Every room, for the screen with them, and the room that is open. */
  declare rooms: Room[];
  declare room: Room | null;
  /** Whether a room opens as a page, or in a window over the rooms. */
  declare roomsOpen: 'page' | 'popup';
  declare boardName: string;
  declare boardIcon: IconName;
  /** The own greeting above it; null for the usual one. */
  declare greeting: ValueText | null;
  /** The menu of the dashboard in the edit bar. */
  declare boardMenu: MenuGroup[];
  declare editing: boolean;
  /** "Tegels breder of smaller" on a phone. */
  declare sizing: boolean;
  /** Whether "Meer" offers it: this phone may arrange, and a dashboard of its own is open. */
  declare sizable: boolean;
  declare canUndo: boolean;
  /** The Overzicht is still automatic: the first change makes it an own one. */
  declare firstTime: boolean;
  declare phase: 'loading' | 'ready' | 'unreachable';
  declare emptyReason: 'none' | 'no-devices' | 'no-right';
  declare banner: 'none' | 'offline' | 'restored' | 'update';
  declare density: ShownDensity;
  declare connecting: boolean;
  declare activePanel: 'none' | 'theme' | 'settings';
  /** The own colour per section id; a section that is not in it follows the dashboard. */
  declare sectionSeeds: Record<string, string>;
  /** Light or dark as shown now, for the sections with their own palette. */
  declare mode: Mode;
  /** The style the page shows: sections with their own colour keep it. */
  declare look: Style;
  /** The dashboard's colour. */
  declare baseSeed: string;
  /** The photo behind the page, by the name of its file; null: none. `veil`: how strong the veil over it is, where somebody chose that. */
  declare photo: { file: string; focus: Focus; veil?: number; from: 'theme' | 'layout' } | null;
  /** The photos on the cards of the rooms, by the id of the room. */
  declare roomPhotos: Record<string, RoomPhoto> | undefined;
  /** The window about the photo of a room is open: the cards stand beside it, or above it on a phone. */
  declare roomsBeside: boolean;
  /** The rest screen covers all of it. */
  declare resting: boolean;
  /** A floor plan can be made, drawn on and taken away: whoever has this page does so for `open-plan`, `plan-edit` and what else is reported of it. */
  declare canPlan: boolean;
  /** The whole layout as it is kept, and the dashboard that is made by itself: for the room there is for plans, and for drawing on one. */
  declare layout: HubLayout | null;
  declare dashboard: Dashboard | null;
  /** The floor plan that is drawn on, in the place of the page; the script for that comes later, so not before it is there. */
  declare planEditing: PlanEditing | null;
  /** What is new on the hub and what is gone; shown on the Overzicht only, not while editing. */
  declare news: NewItem[];
  declare gone: GoneItem[];
  /** The name of a dashboard by its id, for the notices. */
  declare nameOfBoard: (id: string) => string;
  /** The card "Verder inrichten" after a first start; null: none. */
  declare next: { steps: NextStep[]; done: NextStep[] } | null;
  /** The first time after the first start: the sections come in one after the other. */
  declare arriving: boolean;
  /** A pointer beside "Bewerken" in the rail. */
  declare pointEdit: boolean;
  /** This phone changes dashboards by swiping. */
  declare swipe: boolean;
  /** That is still to be told here, where there is somewhere to swipe to. */
  declare swipeTip: boolean;
  /** A window, pop-up or question lies over the dashboard. */
  declare overlaid: boolean;
  /** What shows of a dashboard that is not open, by its id; null when there is nothing to show but its name. */
  declare sketchOf: (boardId: string) => BoardSketch | null;
  /** This device is a small panel on the wall, and a dashboard for one is open: its pages fill the screen. */
  declare panelHere: boolean;
  /** Every dashboard for a small panel, for the menu there. */
  declare panels: readonly { id: string; name: string }[];
  /** What a tile is called, by its id. */
  declare nameOfTile: (tileId: string) => string;
  /** What draws those is fetched for such a device only; where it cannot be had, its pages stand here as sections. */
  private declare pagesScript: 'no' | 'there' | 'failed';
  declare fullScreen: Pick<FullAsk, 'safe' | 'fully' | 'framesFully'> | undefined;
  /** The clock of the alarms over a widget. */
  private declare now: Date;
  /** The swipe that is going on. */
  private declare sweep: Sweep | null;
  /** How high the tip about swiping is, as it was measured last. */
  private declare tipHeight: number;
  /** The tiles that were just added: they light up for a moment (5.4). */
  declare freshTiles: readonly string[];
  /** What is being dragged, its height, and where it would land. */
  declare drag: { kind: 'tile' | 'section'; id: string; height: number; target: DropResult | null } | null;
  declare dragging: boolean;
  private stopDrag: (() => void) | null = null;
  /** The tile whose menu is open; `to`: its list of sections to move to. */
  declare tileMenu: { tileId: string; to: boolean } | null;
  /** What a screen reader hears after a move. */
  declare announcement: string;
  private readonly dimmer = new DimLayer(this);
  /** What was just moved: once it is drawn it is announced and, after a menu, gets the focus. */
  private moved: { kind: 'tile' | 'section'; id: string; focus: boolean } | null = null;
  /** The focus is in the edit bar. */
  private barFocused = false;
  /** The edit bar had the focus and goes: it moves to "Bewerken". */
  private leftBar = false;
  private listening: (() => void)[] = [];
  /** The elements of sections, heroes and tiles by id: they stay when they move. */
  private sections = new Map<string, MhSection>();
  private heroes = new Map<string, MhHero>();
  private tiles = new Map<string, TileHost>();
  /** Where the button lies that leads to the rest, while the panel is over the whole screen; null for the usual page. */
  private corner: PanelCorner | null = null;
  /** What had the focus as the bar went or came back. */
  private turned: { from: Element | null; shown: boolean } | null = null;
  /** The red line of an alarm is around the widget now, which leaves room for it. */
  private ringed = false;
  /** How far what stands at the top over the widget reaches down. */
  private strip = 0;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private readonly leaves = new RoomToLeave(this, () => {
    const button = this.corner === null ? null : this.shadowRoot?.querySelector('mh-corner-button');
    if (this.corner === null || !button) return null;
    const ring = this.ringed ? Number.parseFloat(getComputedStyle(this).getPropertyValue('--full-alarm-ring-width')) || 0 : 0;
    return { ring, safe: measureSafeEdges(this.shadowRoot), strip: this.strip, corner: { at: this.corner, ...button.box() } };
  }, (insets) => { setFull(this.tiles.get(this.board?.panel?.tile?.id ?? ''), insets !== null, insets); });

  constructor() {
    super();
    this.ownCss = false;
    this.cssAtBars = false;
    this.board = null;
    this.boards = [];
    this.rooms = [];
    this.roomsOpen = 'page';
    this.room = null;
    this.boardName = '';
    this.boardIcon = 'dashboard';
    this.greeting = null;
    this.boardMenu = [];
    this.editing = false;
    this.sizing = false;
    this.sizable = false;
    this.canUndo = false;
    this.firstTime = false;
    this.tileMenu = null;
    this.announcement = '';
    this.next = null;
    this.arriving = false;
    this.pointEdit = false;
    this.swipe = false;
    this.swipeTip = false;
    this.tipHeight = 0;
    this.overlaid = false;
    this.sketchOf = () => null;
    this.fullScreen = undefined;
    this.panelHere = false;
    this.panels = [];
    this.nameOfTile = () => '';
    this.pagesScript = 'no';
    this.now = new Date();
    this.sweep = null;
    this.freshTiles = [];
    this.news = [];
    this.gone = [];
    this.nameOfBoard = () => '';
    this.drag = null;
    this.dragging = false;
    this.phase = 'loading';
    this.emptyReason = 'none';
    this.banner = 'none';
    this.density = 'comfortable';
    this.connecting = false;
    this.activePanel = 'none';
    this.heroChart = null;
    this.sectionSeeds = {};
    this.mode = 'light';
    this.look = RUSTIG_STYLE;
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.photo = null;
    this.roomPhotos = undefined;
    this.roomsBeside = false;
    this.canPlan = false;
    this.layout = null;
    this.dashboard = null;
    this.planEditing = null;
    this.resting = false;
  }

  static override styles = [sharedStyles, addSlotStyles, safeEdgeStyles, css`
    :host { display: block; }
    /* the rest screen lies over it: nothing of it is drawn, and nothing in it moves */
    :host([resting]) { content-visibility: hidden; }
    /* after the first start the sections come in one after the other, the two columns side by side */
    :host([arriving]) .col > * { animation: arrive var(--motion-spatial) both; animation-delay: calc(var(--i, 0) * var(--onboarding-stagger)); }
    @keyframes arrive { from { opacity: 0; transform: translateY(var(--onboarding-rise)) scale(var(--onboarding-arrive-scale)); } }
    .app { display: grid; grid-template-columns: var(--rail-width) minmax(0, 1fr); max-width: var(--page-max-width); margin: 0 auto; padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left); }
    .app.wide-page { max-width: var(--page-wide-max-width); }
    /* what a theme lays on the page would lie over the photo that was chosen for it */
    .app.pictured { background: none !important; }
    /* a tablet in kiosk mode is touched, not read from: the page, and what lies over a widget that fills the screen */
    .kiosk { user-select: none; -webkit-user-select: none; }
    main { padding: var(--page-pad) var(--page-pad) calc(var(--space-40) + var(--space-32)) var(--space-8); min-width: 0; outline: none; position: relative; }
    .app.panel > main { display: flex; flex-direction: column; min-height: 100dvh; padding-bottom: var(--page-pad); }
    /* under everything on the page, where a finger finds nothing else: a short page ends far above the bar. As large as the window
       and no larger, so it adds nothing to scroll; not fixed to it, for then the browser draws what lies above it apart */
    .ground { position: absolute; inset: 0; }
    /* only during a swipe, so that the page has no layer of its own at rest; without the clip it would grow as wide as it is moved */
    .app.swiping { overflow: clip; }
    .app.swiping > :is(main, mh-board-sketch) { will-change: transform; }
    /* the ring of the focus lies outside the window; on a page that moves it would be a line between the two dashboards */
    .app.swiping > main { outline: none; }
    .app.swiping.back > :is(main, mh-board-sketch) { transition: transform var(--motion-spatial); }
    .app.swiping.out > :is(main, mh-board-sketch) { transition: transform var(--motion-effects); }
    /* a tap does nothing any more on a page that goes */
    .app.swiping.out > main { pointer-events: none; }
    /* its room is under the page, wherever it stands for who goes through the page with the keyboard; a menu is not under it */
    .app > :is(mh-swipe-tip, .tip-room) { order: 1; }
    .app:has(> mh-nav-bar[menu-open], mh-section[menu-open], mh-hero[menu-open]) > mh-swipe-tip { visibility: hidden; }
    .col > .placeholder, .flow-grid > .placeholder { border-radius: var(--section-radius); }
    .flow-grid > .placeholder { min-height: var(--edit-bar-height); }
    :host([dragging]) { cursor: grabbing; user-select: none; }
    .lifted {
      position: fixed; z-index: var(--layer-drag); left: var(--_left); top: var(--_top); width: var(--_width); height: var(--_height); pointer-events: none;
      transform: translate(var(--_dx, 0), var(--_dy, 0)) scale(var(--drag-lift-scale)); border-radius: var(--tile-radius); box-shadow: var(--drag-shadow);
    }
    .lifted > * { width: 100%; height: 100%; }
    .lifted.bar {
      display: flex; align-items: center; gap: var(--space-8); padding: 0 var(--section-pad); border-radius: var(--section-radius); background: var(--section-bg); color: var(--section-fg);
      font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: var(--type-title-size);
    }
    .lifted.bar > * { width: auto; height: auto; }
    .lifted.bar > mh-icon { width: var(--icon-size); height: var(--icon-size); }
    @media (prefers-reduced-motion: reduce) { .lifted { transform: translate(var(--_dx, 0), var(--_dy, 0)); } }
    .menu-anchor { position: absolute; top: var(--_top); right: var(--_right); z-index: var(--layer-menu); margin-top: var(--space-4); }
    mh-banner { margin-bottom: var(--space-20); }
    /* the words of an empty page stand straight on what lies behind it: over a photo they bring a ground */
    mh-empty-state { border-radius: var(--section-radius); background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    /* the ground of the greeting comes up a little, and keeps off what stands above it */
    @media (width >= ${PHONE_MAX_PX}px) { :is(mh-banner, mh-edit-bar, mh-sizing-bar) + mh-header[over-photo] { padding-top: var(--space-2); } }
    .cols { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: var(--section-gap); align-items: start; }
    :host([editing]) .cols, :host([editing]) .flow-grid { user-select: none; }
    @media (width < ${COLUMNS_MIN_PX}px) {
      .cols { grid-template-columns: minmax(0, 1fr); }
      :host(:not([dragging])) .col.empty { display: none; }
    }
    @media (width < ${PHONE_MAX_PX}px) {
      .app { grid-template-columns: minmax(0, 1fr); }
      main, .app.panel > main { padding: max(var(--page-pad), env(safe-area-inset-top)) var(--page-pad) calc(var(--nav-bar-height) + env(safe-area-inset-bottom) + var(--space-24)); }
    }
    .col { display: grid; align-content: start; gap: var(--section-gap); min-width: 0; }
    .col > .add-slot, .flow-grid > .add-slot { min-height: var(--edit-bar-height); border-radius: var(--section-radius); }
    .flow-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--section-gap); align-items: start; }
    .flow-grid > * { min-width: 0; }
    .flow-grid > [data-span="full"], .flow-grid > .add-slot { grid-column: 1 / -1; }
    @media (width >= ${GRID_2_MIN_PX}px) {
      .flow-grid:is([data-columns="2"], [data-columns="3"], [data-columns="4"]) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .flow-grid > :is([data-span="2"], [data-span="3"]) { grid-column: 1 / -1; }
    }
    @media (width >= ${GRID_3_MIN_PX}px) {
      .flow-grid:is([data-columns="3"], [data-columns="4"]) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .flow-grid:is([data-columns="3"], [data-columns="4"]) > [data-span="2"] { grid-column: span 2; }
    }
    @media (width >= ${GRID_4_MIN_PX}px) {
      .flow-grid[data-columns="4"] { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .flow-grid[data-columns="4"] > [data-span="3"] { grid-column: span 3; }
    }
    .panel-alarms { display: flex; flex-wrap: wrap; gap: var(--space-8); margin: 0 0 var(--space-16); }
    .panel-bar { display: flex; flex-wrap: wrap; gap: var(--space-8); justify-content: flex-end; margin: 0 0 var(--space-12); }
    .panel-stage { flex: 1; display: flex; flex-direction: column; min-height: 0; }
    .panel-stage > * { flex: 1; min-height: 0; }
    /* a floor plan can have tiles beneath it, and then the page goes on */
    .panel-stage.plan, .panel-stage.plan > * { flex: 1 0 auto; }
    /* over the whole screen, to every edge; while there is an alarm the widget makes room for its red line, which it can never
       be over. What a theme lays on the page still lies under it */
    .app.paged { display: block; max-width: none; padding: 0; }
    .app.full { display: block; max-width: none; min-height: 100dvh; padding: 0; }
    .app.panel.full > main { min-height: 0; padding: 0; }
    .app.full .panel-stage { position: fixed; inset: 0; }
    .app.full .panel-stage.ringed { inset: var(--full-alarm-ring-width); }
    .strip > mh-banner { margin-bottom: 0; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    this.watchSwipe();
    this.tick();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
    this.endDrag();
    this.watchSwipe();
    this.tick();
    this.endSweep();
    if (this.sizingRoom) document.documentElement.style.removeProperty('scroll-padding-top');
    this.sizingRoom = false;
  }

  private stopListening(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
  }

  /** The header's alarm labels must follow live changes: listen to the structure and to devices that can raise a danger alarm. */
  private listen(): void {
    this.stopListening();
    if (!this.ctx || !this.isConnected) return;
    const redraw = () => this.requestUpdate();
    const watched = this.ctx.store.getDevices()
      .filter(canAlarm)
      .map((d) => this.ctx.store.subscribeDevice(d.id, redraw));
    // a section hidden by its conditions takes no column
    this.listening = [this.ctx.store.subscribeStructure(() => { this.listen(); this.askPhotoAgain(); redraw(); }), ...watched, ...(this.ctx.smart ? [this.ctx.smart.subscribe(redraw)] : [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx')) {
      this.listen();
      // not for whatever else is new: that a photo did not come changes what is known of the tiles, and would ask for it without end
      if (changed.get('ctx')?.files !== this.ctx.files) this.askPhotoAgain();
    }
    if (changed.has('editing')) {
      this.leftBar = !this.editing && this.barFocused;
      this.moved = null;
    }
    if (changed.has('board')) this.forgetGone();
    this.turn();
    // the hub changed: what is dragged is not there any more
    if (this.drag && !(this.drag.kind === 'tile' ? this.findTile(this.drag.id) : this.placeOf(this.drag.id))) this.endDrag();
    if (this.dimmer.tileId !== null && (changed.has('density') || !this.findTile(this.dimmer.tileId))) this.dimmer.end();
    this.followDrawing();
    if (this.tileMenu && (!this.editing || this.drawing || !(this.findTile(this.tileMenu.tileId) ?? this.findGone(this.tileMenu.tileId)))) this.tileMenu = null;
    this.followSweep(changed);
    // the tip goes with the focus in it: that is not lost
    const tip = this.tellsSwipe ? null : this.shadowRoot?.querySelector('mh-swipe-tip');
    if (tip && this.shadowRoot?.activeElement === tip) this.focusContent();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if ((this.wantsPages || this.arranges) && this.pagesScript === 'no') void this.fetchPages();
    this.themeOverPhoto(changed);
    if (changed.has('arriving') && this.arriving) {
      for (const column of this.shadowRoot?.querySelectorAll('.col') ?? []) {
        [...column.children].forEach((block, index) => (block as HTMLElement).style.setProperty('--i', String(index * 2 + (column.getAttribute('data-column') === 'right' ? 1 : 0))));
      }
    }
    if (changed.has('room') && this.room !== null && this.room.id === this.leftRoom) {
      void this.updateComplete.then(() => this.shadowRoot?.querySelector('mh-room-head')?.updateComplete).then(() => this.shadowRoot?.querySelector('mh-room-head')?.focus({ preventScroll: true }));
    }
    // left another way than back: the rooms begin at their start
    if (changed.has('board') && !this.goingBack && this.leftRoom !== null && this.room?.id !== this.leftRoom) this.leftRoom = null;
    if (changed.has('board') && this.board?.id === ROOMS_ID && this.goingBack && this.leftRoom !== null) {
      const id = this.leftRoom;
      this.leftRoom = null;
      this.goingBack = false;
      void this.updateComplete.then(() => this.shadowRoot?.querySelector('mh-rooms')?.updateComplete).then(() => this.shadowRoot?.querySelector('mh-rooms')?.focusRoom(id));
    }
    if (this.tileMenu) this.placeTileMenu(this.tileMenu.tileId);
    void this.placeDrawing();
    // it reads whether it is light or dark as it draws
    if (changed.has('mode')) this.shadowRoot?.querySelector('mh-plan-editor')?.requestUpdate();
    if (changed.has('board') && this.moved) void this.announceMove(this.moved);
    this.attachDrag();
    if (this.leftBar) {
      this.leftBar = false;
      this.barFocused = false;
      this.shadowRoot?.querySelector('mh-rail')?.focusEdit();
    }
    void this.keepFocus();
    if (changed.has('freshTiles')) void this.showFresh();
    this.placeSizingBar(changed);
    this.keepTipRoom();
    this.placeSketch();
    this.watchSwipe();
  }

  /** The panel comes to be over the whole screen, or no longer is: the bar goes or comes, and the tile is told, wherever it stands from now on. */
  private turn(): void {
    const before = this.corner;
    const view = this.panelMode && this.fullScreen ? fullPanel(this.board?.panel ?? null, this.ctx, { ...this.fullScreen, editing: this.editing || this.drawing !== null, popup: false }) : null;
    this.corner = view?.full ? view.corner : null;
    if ((before === null) === (this.corner === null)) return;
    this.turned = { from: this.shadowRoot?.activeElement ?? null, shown: deepActiveElement()?.matches(':focus-visible') === true };
    this.strip = 0;
    this.now = new Date();
    this.tick();
    if (this.corner === null) for (const tile of this.tiles.values()) setFull(tile, false, null);
  }

  /** What had the focus went with the bar, or with the button in the corner: it goes to what stands in its place. Who did not use a key sees no ring around a button nobody chose. */
  private async keepFocus(): Promise<void> {
    const { turned } = this;
    this.turned = null;
    if (!turned?.from || turned.from.isConnected) return;
    const [button, rail] = [this.shadowRoot?.querySelector('mh-corner-button'), this.shadowRoot?.querySelector('mh-rail')];
    await (button ?? rail)?.updateComplete;
    if (button && turned.shown) button.focusButton();
    else if (rail && this.editing) rail.focusEdit();
    else this.focusContent();
  }

  /** The time the alarms over a widget are told goes on at each whole minute, for as long as they can stand there. */
  private tick(): void {
    clearTimeout(this.clock);
    if (this.corner === null || !this.isConnected) return;
    this.clock = setTimeout(() => {
      this.now = new Date();
      this.tick();
    }, 60_000 - (Date.now() % 60_000));
  }

  /** The focus was in the bar of sizing: when it goes, the focus goes to the content. */
  private sizingBarFocused = false;

  /**
   * What the keyboard brings into view stays below the bar of sizing: the page keeps room for it at the top. The bar
   * gets the focus when it comes.
   */
  private placeSizingBar(changed: PropertyValues<this>): void {
    const bar = this.shadowRoot?.querySelector<MhSizingBar>('mh-sizing-bar');
    if (!bar) {
      if (this.sizingRoom) document.documentElement.style.removeProperty('scroll-padding-top');
      this.sizingRoom = false;
      if (this.sizingBarFocused) {
        this.sizingBarFocused = false;
        this.focusContent();
      }
      return;
    }
    this.sizingRoom = true;
    void bar.updateComplete.then(() => {
      if (!bar.isConnected) return;
      document.documentElement.style.setProperty('scroll-padding-top', pixels(bar.room()));
      if (changed.has('sizing')) bar.focus({ preventScroll: true });
    });
  }

  /** The page keeps room for the bar of sizing. */
  private sizingRoom = false;

  private get shownSizing(): boolean {
    return this.sizing && this.phone && this.phase === 'ready' && !this.drawing;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.shownSizing) return;
    event.preventDefault();
    this.dispatchEvent(new CustomEvent('sizing-done', { bubbles: true, composed: true }));
  }

  /** A tile that was just added is brought into view. */
  private async showFresh(): Promise<void> {
    const id = this.freshTiles[0];
    if (id === undefined) return;
    await Promise.all([...this.sections.values()].map((section) => section.updateComplete));
    this.tiles.get(id)?.scrollIntoView?.({ block: 'nearest' });
  }

  private get isFlowGrid(): boolean {
    return this.board?.arrangement?.kind === 'grid';
  }

  private get isPanel(): boolean {
    return this.board?.arrangement?.kind === 'panel';
  }

  /** A panel with one tile or none, so not one that is a section with a floor plan. */
  private get isTilePanel(): boolean {
    return this.isPanel && !this.board?.panel?.plan;
  }

  /** The page is its panel, and nothing stands in the place of that. */
  private get panelMode(): boolean {
    return this.isPanel && this.phase === 'ready' && this.emptyReason === 'none' && !this.isRooms;
  }

  private allBlocks(): Block[] {
    return !this.board ? [] : this.board.blocks ?? [...this.board.left, ...this.board.right];
  }

  /** The section whose floor plan is drawn on, for as long as that is asked, it has one, and who is here may change it. */
  private get drawing(): Section | null {
    const { planEditing, layout } = this;
    if (!planEditing || !layout || this.phase !== 'ready' || this.isRooms) return null;
    const { kiosk, canArrange } = this.ctx.status();
    if (kiosk === true || canArrange === false) return null;
    return this.allSections().find(({ id, plan }) => id === planEditing.sectionId && plan !== undefined) ?? null;
  }

  /** What is drawn on, and where somebody was before that: how far down the page, on what, and at which floor. */
  private drawn: Drawn | null = null;
  /** Another plan is drawn on than before, or none: what that was. */
  private turnedFrom: { drawn: Drawn | null } | null = null;

  /** The page goes when a floor plan is opened to draw on, so where somebody is on it is kept until that closes. */
  private followDrawing(): void {
    const sectionId = this.drawing?.id;
    const { drawn } = this;
    if (sectionId === drawn?.sectionId) return;
    this.turnedFrom = { drawn };
    const floor = this.sections.get(sectionId ?? '')?.shadowRoot?.querySelector('mh-plan-section')?.floor ?? '';
    this.drawn = sectionId === undefined ? null : { boardId: this.board!.id, sectionId, floor, top: drawn?.top ?? window.scrollY, from: drawn ? null : deepActiveElement() };
  }

  /** The editor begins at its top, and who closes it is where he was: at the same place on the page, with the focus on what opened it. */
  private async placeDrawing(): Promise<void> {
    const { drawn, turnedFrom } = this;
    if (!turnedFrom) return;
    this.turnedFrom = null;
    if (drawn) {
      window.scrollTo?.(0, 0);
      this.focusContent();
      return;
    }
    const left = turnedFrom.drawn;
    if (!left || left.boardId !== this.board?.id) return;
    window.scrollTo?.(0, left.top);
    const section = this.sections.get(left.sectionId);
    await section?.updateComplete;
    // the way to an empty plan goes when there is something on it
    await section?.shadowRoot?.querySelector('mh-plan-section')?.updateComplete;
    const at = deepActiveElement();
    // somebody can be somewhere else by now
    if (at && at !== document.body && at !== this.shadowRoot?.querySelector('main')) return;
    for (const go of [() => { left.from?.focus({ preventScroll: true }); }, () => { section?.focusMenu(); }, () => { this.focusContent(); }]) {
      go();
      if (section && holdsFocus(section)) return;
    }
  }

  /** The change after a yes to what was asked of the plan that is drawn on (`plan-ask`), as that is by then; null when it cannot be done any more. */
  planAnswer(ask: PlanAsk): LayoutEdit | null {
    return this.shadowRoot?.querySelector('mh-plan-editor')?.answer(ask) ?? null;
  }

  /** Dragging works only in the edit mode, on a board that is shown and where there is another place to drag to. */
  private attachDrag(): void {
    const wanted = this.editing && this.phase === 'ready' && this.board !== null && !this.isTilePanel && !this.drawing;
    if (!wanted) this.endDrag();
    const main = this.shadowRoot?.querySelector<HTMLElement>('main');
    if (wanted && !this.stopDrag && main) this.stopDrag = attachDrag(main, this.dragHost, (result) => this.onDrop(result));
  }

  /** Ends a drag that is going on and stops listening; updated() listens again while editing. */
  private endDrag(): void {
    this.stopDrag?.();
    this.stopDrag = null;
  }

  private readonly dragHost: DragHost = {
    measure: () => {
      const slotOf = (id: string, element: Element): Slot => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { id, left: left + window.scrollX, top: top + window.scrollY, width, height };
      };
      const grid = this.shadowRoot?.querySelector<HTMLElement>('.flow-grid');
      const flowGrid = grid ? {
        rect: slotOf('flow-grid', grid),
        sections: [...grid.children].flatMap((child) => (child instanceof HTMLElement && child.dataset['sectionId'] !== undefined ? [slotOf(child.dataset['sectionId'], child)] : [])),
      } : undefined;
      const columns = flowGrid ? [] : [...(this.shadowRoot?.querySelectorAll<HTMLElement>('.col') ?? [])].map((col) => ({
        column: col.dataset['column'] as Column, rect: slotOf(col.dataset['column'] ?? '', col),
        sections: [...col.children].flatMap((child) => (child instanceof HTMLElement && child.dataset['sectionId'] !== undefined ? [slotOf(child.dataset['sectionId'], child)] : [])),
      }));
      const sections = [...this.sections].filter(([, element]) => element.isConnected).map(([id, element]) => ({ id, rect: slotOf(id, element), tiles: element.tileSlots() }));
      return { sections, columns, ...(flowGrid ? { flowGrid } : {}) };
    },
    preview: (target) => {
      this.drag = this.drag && target ? { ...this.drag, target } : null;
      this.dragging = this.drag !== null;
    },
    lift: (kind, id) => this.lift(kind, id),
  };

  /** The floating copy: a new tile with the same spec, or the title bar of a section as wide as the section. */
  private lift(kind: 'tile' | 'section', id: string): HTMLElement {
    const copy = document.createElement('div');
    const found = kind === 'tile' ? this.findTile(id) : null;
    const sectionId = found?.section.id ?? id;
    const original = kind === 'tile' ? this.tiles.get(id) : this.sections.get(id) ?? this.heroes.get(id);
    const rect = original?.getBoundingClientRect();
    copy.className = kind === 'tile' ? 'lifted' : 'lifted bar';
    if (found) {
      const tile = createTile(found.spec, this.ctx, this.density) as TileHost;
      tile.editing = true;
      copy.append(tile);
    } else {
      const section = this.allSections().find((s) => s.id === id);
      const icon = document.createElement('mh-icon');
      icon.name = section ? shownSectionIcon(section) : 'battery_5_bar';
      icon.filled = true;
      const title = document.createElement('span');
      title.textContent = this.placeOf(id)?.title ?? '';
      copy.append(icon, title);
      copy.style.setProperty('--_height', 'var(--edit-bar-height)');
    }
    if (rect) {
      copy.style.setProperty('--_left', pixels(rect.left));
      copy.style.setProperty('--_top', pixels(rect.top));
      copy.style.setProperty('--_width', pixels(rect.width));
      if (kind === 'tile') copy.style.setProperty('--_height', pixels(rect.height));
    }
    applySectionTheme(copy, this.sectionSeeds[sectionId] ?? null, this.mode, this.drawnLook);
    this.shadowRoot?.append(copy);
    this.drag = { kind, id, height: rect?.height ?? 0, target: null };
    this.dragging = true;
    this.tileMenu = null;
    return copy;
  }

  private onDrop(result: DropResult): void {
    if (!this.board) return;
    const dashboardId = this.board.id;
    // where it already was: nothing changes, so there is nothing to say either
    if (result.kind === 'tile') {
      const found = this.findTile(result.tileId);
      if (found?.section.id === result.toSectionId && found.index === result.index) return;
      this.moved = { kind: 'tile', id: result.tileId, focus: false };
      this.edit({ type: 'move-tile', dashboardId, tileId: result.tileId, toSectionId: result.toSectionId, index: result.index });
      return;
    }
    if (result.kind === 'section-flow') {
      const place = this.placeOf(result.sectionId);
      if (place?.index === result.index) return;
      this.moved = { kind: 'section', id: result.sectionId, focus: false };
      this.edit({ type: 'reorder-section', dashboardId, sectionId: result.sectionId, index: result.index });
      return;
    }
    const place = this.placeOf(result.sectionId);
    if (place?.column === result.column && place.index === result.index) return;
    this.moved = { kind: 'section', id: result.sectionId, focus: false };
    this.edit({ type: 'move-section', dashboardId, sectionId: result.sectionId, column: result.column, index: result.index });
  }

  /** The empty place in a section, while a tile would land there. */
  private dropPlaceIn(sectionId: string): DropPlace | null {
    const { drag } = this;
    if (drag?.target?.kind !== 'tile' || drag.target.toSectionId !== sectionId) return null;
    const spec = this.findTile(drag.id)?.spec;
    return {
      index: drag.target.index, wide: spec?.size === 'wide', flow: spec?.kind === 'flow',
      ...(spec?.cols === undefined ? {} : { cols: spec.cols }),
      ...(spec?.rows === undefined ? {} : { rows: spec.rows }),
      height: drag.height,
    };
  }

  /** The menu of a tile hangs under it, aligned to its right edge; the place goes in through the CSSOM. */
  private placeTileMenu(tileId: string): void {
    const anchor = this.shadowRoot?.querySelector<HTMLElement>('.menu-anchor');
    const tile = this.seenBy(tileId)?.getBoundingClientRect();
    const main = this.shadowRoot?.querySelector('main')?.getBoundingClientRect();
    if (!anchor || !tile || !main) return;
    anchor.style.setProperty('--_top', pixels(tile.bottom - main.top));
    anchor.style.setProperty('--_right', pixels(main.right - tile.right));
  }

  /** Every section on the board, in display order. */
  private allSections(): Section[] {
    return this.allBlocks().flatMap((b) => (b.type === 'section' ? [b.section] : []));
  }

  private findTile(tileId: string): { spec: TileSpec; section: Section; index: number } | null {
    for (const section of this.allSections()) {
      const index = section.tiles.findIndex((spec) => spec.id === tileId);
      if (index !== -1) return { spec: section.tiles[index]!, section, index };
    }
    return null;
  }

  /** A tile on a floor plan whose device or flow is gone from the house: only its point is left, by the name that is still known of it. */
  private findGone(tileId: string): { tileId: string; sectionId: string; name: string } | null {
    for (const { id: sectionId, plan } of this.allSections()) {
      const gone = plan?.gone.find((one) => one.tileId === tileId);
      if (gone) return { tileId, sectionId, name: goneName(gone.label, gone.ref, this.ctx) };
    }
    return null;
  }

  /** What a tile is seen by: itself, or what has it on the floor plan of its section; null when that shows another floor. */
  private seenBy(tileId: string): HTMLElement | null {
    const tile = this.tiles.get(tileId);
    if (tile?.isConnected) return tile;
    return this.sections.get(this.findTile(tileId)?.section.id ?? this.findGone(tileId)?.sectionId ?? '')?.onPlan(tileId) ?? null;
  }

  private tileName(spec: TileSpec): string {
    const { store, t } = this.ctx;
    if (spec.kind === 'flow') return flowView(spec, store.getSnapshot()?.flows.find((f) => f.id === spec.flowId), t).name;
    if (spec.kind === 'widget') return widgetName(spec, t, ownNames(this.ctx.widgets?.own?.(), t.language));
    return tileView(spec, store.getDevice(spec.deviceId), t).name;
  }

  /** Where a section or hero stands in the columns or flowing grid as they are shown. */
  private placeOf(id: string): { column: Column; index: number; count: number; title: string; flow?: boolean } | null {
    if (!this.board) return null;
    if (this.isFlowGrid) {
      const blocks = this.allBlocks();
      const index = blocks.findIndex((b) => (b.type === 'hero' ? b.id : b.section.id) === id);
      const block = blocks[index];
      if (!block) return null;
      return { column: 'left', index, count: blocks.length, title: block.type === 'section' ? sectionTitle(block.section, this.ctx.t) : this.ctx.t('hero.title'), flow: true };
    }
    for (const column of ['left', 'right'] as const) {
      const blocks = this.board[column];
      const index = blocks.findIndex((b) => (b.type === 'hero' ? b.id : b.section.id) === id);
      const block = blocks[index];
      if (block) return { column, index, count: blocks.length, title: block.type === 'section' ? sectionTitle(block.section, this.ctx.t) : this.ctx.t('hero.title') };
    }
    return null;
  }

  /** Says where the moved tile or section stands now, and puts the focus on it. */
  private async announceMove(moved: { kind: 'tile' | 'section'; id: string; focus: boolean }): Promise<void> {
    this.moved = null;
    const { t } = this.ctx;
    if (moved.kind === 'section') {
      const place = this.placeOf(moved.id);
      if (!place) return;
      this.announcement = place.flow
        ? t('edit.section.movedFlow', { name: place.title, index: place.index + 1, count: place.count })
        : t('edit.moved', { name: place.title, index: place.index + 1, count: place.count, section: t(`edit.column.${place.column}`) });
      if (!moved.focus) return;
      const element = this.sections.get(moved.id) ?? this.heroes.get(moved.id);
      await element?.updateComplete;
      element?.focusMenu();
      return;
    }
    const found = this.findTile(moved.id);
    if (!found) return;
    this.announcement = t('edit.moved', { name: this.tileName(found.spec), index: found.index + 1, count: found.section.tiles.length, section: sectionTitle(found.section, t) });
    if (!moved.focus) return;
    await this.sections.get(found.section.id)?.updateComplete;
    this.seenBy(moved.id)?.focus();
  }

  /** Says something for screen readers; the same words again are said again. */
  announce(text: string): void {
    this.announcement = this.announcement === text ? `${text}\u00a0` : text;
  }

  /** The focus after something was taken away: the tile that stands there now, the last one, or the place to add. */
  async focusTileAt(sectionId: string, index: number): Promise<void> {
    await this.updateComplete;
    const section = this.sections.get(sectionId);
    await section?.updateComplete;
    const specs = this.allSections().find((s) => s.id === sectionId)?.tiles ?? [];
    const spec = specs[Math.min(index, specs.length - 1)];
    const seen = spec ? this.seenBy(spec.id) : null;
    if (seen) seen.focus();
    else section?.focusAdd();
  }

  /** Where the pages of a small panel are arranged. */
  private get editor(): MhPagesEditor | null {
    return this.shadowRoot?.querySelector('mh-pages-editor') ?? null;
  }

  /** The focus on a new section (where its first tile goes) or the hero (its menu). */
  async focusSection(id: string): Promise<void> {
    await this.updateComplete;
    if (this.editor) { await this.editor.focusPage(id); return; }
    const section = this.sections.get(id);
    const hero = this.heroes.get(id);
    await (section ?? hero)?.updateComplete;
    section?.focusAdd();
    hero?.focusMenu();
  }

  /** The focus after a section was taken away: the menu of the one that stands there now, or the last of the column. */
  async focusSectionAt(column: Column, index: number): Promise<void> {
    await this.updateComplete;
    if (this.editor) { await this.editor.focusPage(index); return; }
    const blocks = this.isFlowGrid ? this.allBlocks() : (this.board?.[column] ?? []);
    const block = blocks[Math.min(index, blocks.length - 1)];
    const element = block ? (block.type === 'hero' ? this.heroes.get(block.id) : this.sections.get(block.section.id)) : undefined;
    await element?.updateComplete;
    if (element) element.focusMenu();
    else this.shadowRoot?.querySelector<HTMLElement>(this.isFlowGrid ? '.flow-grid > .add-slot, mh-empty-state mh-button' : `.col[data-column="${column}"] .add-slot, mh-empty-state mh-button`)?.focus();
  }

  /** `name`: of what goes, where nothing else can say what that was. */
  private edit(edit: LayoutEdit, name?: string): void {
    this.dispatchEvent(new CustomEvent('layout-edit', { detail: { edit, ...(name === undefined ? {} : { name }) }, bubbles: true, composed: true }));
  }

  private onTileMenu(event: CustomEvent<{ tileId: string }>): void {
    // the menu with what a tile does is for the app
    if (!this.editing) return;
    event.stopPropagation();
    // a panel with one tile opens the settings of that itself
    if (this.isTilePanel) return;
    this.tileMenu = this.tileMenu?.tileId === event.detail.tileId ? null : { tileId: event.detail.tileId, to: false };
  }

  private async closeTileMenu(focus = true): Promise<void> {
    const tileId = this.tileMenu?.tileId;
    this.tileMenu = null;
    await this.updateComplete;
    if (focus && tileId !== undefined) this.seenBy(tileId)?.focus();
  }

  private onTileChoice(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
    const gone = this.tileMenu && this.findGone(this.tileMenu.tileId);
    if (gone && this.board) {
      void this.closeTileMenu(false);
      // the point goes, and the menu of its section stays
      this.sections.get(gone.sectionId)?.focusMenu();
      this.edit({ type: 'remove-tile', dashboardId: this.board.id, tileId: gone.tileId }, gone.name);
      return;
    }
    const found = this.tileMenu ? this.findTile(this.tileMenu.tileId) : null;
    if (!found || !this.board) return;
    const { spec, section, index } = found;
    const dashboardId = this.board.id;
    const move = (toSectionId: string, to: number): void => {
      this.moved = { kind: 'tile', id: spec.id, focus: true };
      this.edit({ type: 'move-tile', dashboardId, tileId: spec.id, toSectionId, index: to });
    };
    const { group, id } = event.detail;
    if (group === 'move' && id === 'to') { this.tileMenu = { tileId: spec.id, to: true }; return; }
    if (group === 'back') { this.tileMenu = { tileId: spec.id, to: false }; return; }
    const stays = group === 'section' && id === section.id && index === section.tiles.length - 1;
    // a panel gives the focus back to what has it as it opens: the tile, and not the menu, which goes
    if (group === 'tile') this.seenBy(spec.id)?.focus();
    void this.closeTileMenu(group === 'size' || stays);
    if (stays) return;
    if (group === 'tile' && id === 'show') this.emit('open-show', { kind: 'tile', id: spec.id });
    else if (group === 'tile') this.emit('open-tile', { tileId: spec.id });
    else if (group === 'size') {
      const patch = id === 'cols:auto' ? { cols: null }
        : id.startsWith('cols:') ? { cols: Number(id.slice(5)) as TileCols }
          : { size: (id === 'wide' ? 'wide' : 'single') as 'wide' | 'single' };
      this.edit({ type: 'set-tile', dashboardId, tileId: spec.id, patch });
    }
    else if (group === 'move') move(section.id, id === 'forward' ? index - 1 : index + 1);
    else if (group === 'section') move(id, this.allSections().find((s) => s.id === id)?.tiles.filter((other) => other.id !== spec.id).length ?? 0);
    else if (group === 'remove') this.edit({ type: 'remove-tile', dashboardId, tileId: spec.id });
  }

  private onTileResize(event: CustomEvent<TileResizeDetail>): void {
    event.stopPropagation();
    if (!this.board) return;
    const { tileId, cols, rows, keepRows } = event.detail;
    const found = this.findTile(tileId);
    this.edit({ type: 'set-tile', dashboardId: this.board?.id ?? '', tileId, patch: keepRows ? { cols } : { cols, rows } });
    const name = found ? this.tileName(found.spec) : '';
    this.announce(this.ctx.t('edit.tile.resized', { name, cols, rows }));
  }

  private onSectionAction(event: CustomEvent<{ sectionId: string; action: SectionAction }>): void {
    event.stopPropagation();
    const { sectionId, action } = event.detail;
    const place = this.placeOf(sectionId);
    if (!place || !this.board) return;
    const dashboardId = this.board.id;
    const move = (column: Column, index: number): void => {
      this.moved = { kind: 'section', id: sectionId, focus: true };
      if (place.flow) this.edit({ type: 'reorder-section', dashboardId, sectionId, index });
      else this.edit({ type: 'move-section', dashboardId, sectionId, column, index });
    };
    switch (action) {
      case 'rename': this.emit('open-section-dialog', { sectionId, column: place.column }); return;
      case 'show': this.emit('open-show', { kind: 'section', id: sectionId }); return;
      case 'backdrop': this.emit('open-backdrop', { kind: 'section', sectionId }); return;
      case 'settings': this.emit('open-hero', { sectionId }); return;
      case 'remove': this.emit('remove-section', { sectionId }); return;
      case 'make-plan':
        this.edit({ type: 'set-plan', dashboardId, sectionId, plan: firstPlan(this.ctx.t) });
        this.emit('open-plan', { sectionId, start: 'starters' });
        return;
      case 'remove-plan': if (this.layout) this.emit('remove-plan', planRemoval(this.layout, { dashboardId, sectionId }, this.ctx.t)); return;
      case 'up': move(place.column, place.index - 1); return;
      case 'down': move(place.column, place.index + 1); return;
      case 'other': move(place.column === 'left' ? 'right' : 'left', place.index); return;
      case 'span:1': case 'span:2': case 'span:3': case 'span:full': {
        const span: SectionSpan = action === 'span:full' ? 'full' : Number(action.slice(5)) as SectionSpan;
        this.edit({ type: 'set-section-display', dashboardId, sectionId, span });
        return;
      }
      case 'toggle-frame': {
        const section = this.allSections().find((s) => s.id === sectionId);
        this.edit({ type: 'set-section-display', dashboardId, sectionId, frame: section?.frame === false });
        return;
      }
      case 'toggle-heading': {
        const section = this.allSections().find((s) => s.id === sectionId);
        this.edit({ type: 'set-section-display', dashboardId, sectionId, heading: section?.heading === false });
        return;
      }
      case 'toggle-folded': {
        const section = this.allSections().find((s) => s.id === sectionId);
        this.edit({ type: 'set-section-display', dashboardId, sectionId, folded: section?.folded !== true });
        return;
      }
    }
  }

  /** A collapsed section opens in a window over the page. */
  private openSection(event: CustomEvent<{ sectionId: string }>): void {
    event.stopPropagation();
    if (this.board) this.ctx.popups?.open({ boardId: this.board?.id ?? '', sectionId: event.detail.sectionId });
  }

  /** The sections of this dashboard, to put something new in. */
  private placeOptions(): PlaceOption[] {
    return this.allSections().map((section) => ({ id: section.id, title: sectionTitle(section, this.ctx.t), icon: shownSectionIcon(section) }));
  }

  /** The name of the section a kind of device goes to: as it stands on this dashboard, otherwise as the app calls it. */
  private readonly sectionNameOf = (kind: SectionKind): string => {
    const section = this.allSections().find((s) => s.id === sectionId('type', kind));
    return section ? sectionTitle(section, this.ctx.t) : this.ctx.t(`section.${kind}`);
  };

  /** The dashboard next to the open one in the bar. One that stands there only while it is open has nothing beside it. */
  private beside(side: SwipeSide): RailBoard | null {
    const order = this.boards.filter((board) => !board.hidden);
    const here = order.findIndex((board) => board.id === this.board?.id);
    return (here === -1 ? undefined : order[here + (side === 'next' ? 1 : -1)]) ?? null;
  }

  /** Whether a finger can go to another dashboard from here, once nothing lies over this one. */
  private get swipesHere(): boolean {
    return this.swipe && this.phone && this.corner === null && this.phase === 'ready' && !this.editing && !this.sizing && !this.hasAttribute('resting')
      && this.room === null && !this.drawing && (this.beside('previous') ?? this.beside('next')) !== null;
  }

  private get canSwipe(): boolean {
    return this.swipesHere && !this.overlaid;
  }

  private get maySwipe(): boolean {
    return this.canSwipe && this.dimmer.tileId === null;
  }

  private get tellsSwipe(): boolean {
    return this.swipeTip && this.canSwipe;
  }

  private stopSwipe: (() => void) | null = null;
  private sweepTimer: ReturnType<typeof setTimeout> | null = null;
  /** What was sketched during this swipe: a finger that turns round and back makes nothing twice. */
  private readonly sketched = new Map<string, BoardSketch>();

  private readonly swipeHandlers: SwipeHandlers = {
    enabled: () => this.maySwipe,
    leaves: () => this.sweep?.phase === 'out',
    arrive: () => {
      if (this.sweep?.phase === 'out' && this.sweep.to && !this.sweep.still) this.openSwiped(this.sweep.to.board);
    },
    has: (side) => this.beside(side) !== null,
    begin: (side) => {
      this.endSweep();
      this.measureStart();
      this.sweep = { side, to: this.towards(side), ready: false, phase: 'finger', still: reducedMotion() };
    },
    move: (offset, side, ready) => {
      const { sweep } = this;
      if (sweep?.phase !== 'finger') return;
      // the page moves without being drawn again; that is only for another side, or a label that changes colour
      if (side !== sweep.side || ready !== sweep.ready) this.sweep = { ...sweep, side, to: this.towards(side), ready };
      if (!sweep.still) this.placePage(pixels(offset));
    },
    end: (side) => {
      if (this.sweep?.phase !== 'finger') return;
      if (side === null) this.sweepBack();
      else this.sweepOut(side);
    },
  };

  /** Listens to fingers for as long as they can change the dashboard here. */
  private watchSwipe(): void {
    const main = this.isConnected && this.swipe && this.phone ? this.shadowRoot?.querySelector<HTMLElement>('main') : null;
    if (main) this.stopSwipe ??= observeSwipe(main, this.swipeHandlers, this);
    else {
      this.stopSwipe?.();
      this.stopSwipe = null;
    }
  }

  /** How far under the top of the page its blocks begin, measured at the last swipe on a dashboard with a header. */
  private contentStart = 0;

  /** Under the same header the blocks of the other dashboard begin just as high, once the page stands at its top. */
  private measureStart(): void {
    const content = this.shadowRoot?.querySelector('mh-header')?.nextElementSibling;
    if (content) this.contentStart = content.getBoundingClientRect().top + window.scrollY;
  }

  private towards(side: SwipeSide): Sweep['to'] {
    const board = this.beside(side);
    if (!board) return null;
    const sketch = this.sketched.get(board.id) ?? this.sketchOf(board.id) ?? { name: board.name, heads: [] };
    this.sketched.set(board.id, sketch);
    return { board, sketch };
  }

  /** How far the page is moved during a swipe; null: it lies where it belongs. */
  private pageAt: string | null = null;

  /**
   * Moves the page and the sketch beside it. Each on its own: a custom property around both would be worked out again for
   * every tile on the page, at every step of the finger.
   */
  private placePage(offset: string | null): void {
    this.pageAt = offset;
    const main = this.shadowRoot?.querySelector<HTMLElement>('main');
    if (offset !== null) main?.style.setProperty('transform', `translateX(${offset})`);
    // asked for first: Chromium leaves an empty attribute behind when it did not write it out yet
    else if (main?.hasAttribute('style')) main.removeAttribute('style');
    this.placeSketch();
  }

  /** Also when it was drawn just now. */
  private placeSketch(): void {
    if (this.pageAt !== null) this.shadowRoot?.querySelector<HTMLElement>('mh-board-sketch')?.style.setProperty('--_swipe', this.pageAt);
  }

  private afterSweep(ms: number, then: () => void): void {
    if (this.sweepTimer !== null) clearTimeout(this.sweepTimer);
    this.sweepTimer = setTimeout(then, ms);
  }

  private endSweep(): void {
    if (this.sweepTimer !== null) clearTimeout(this.sweepTimer);
    this.sweepTimer = null;
    this.sketched.clear();
    if (!this.sweep) return;
    this.sweep = null;
    this.placePage(null);
  }

  private sweepBack(): void {
    const { sweep } = this;
    if (!sweep || sweep.still) {
      this.endSweep();
      return;
    }
    this.sweep = { ...sweep, ready: false, phase: 'back' };
    this.placePage(pixels(0));
    this.afterSweep(SWIPE_BACK_MS, () => this.endSweep());
  }

  private sweepOut(side: SwipeSide): void {
    const { sweep } = this;
    const to = this.towards(side);
    if (!sweep || !to) {
      this.sweepBack();
      return;
    }
    this.sweep = { ...sweep, side, to, ready: true, phase: 'out' };
    if (sweep.still) {
      this.openSwiped(to.board);
      return;
    }
    this.placePage(side === 'next' ? '-100%' : '100%');
    this.afterSweep(SWIPE_SETTLE_MS, () => this.openSwiped(to.board));
  }

  private openSwiped(board: RailBoard): void {
    // what has the focus goes with its dashboard
    const focused = this.shadowRoot?.activeElement;
    if (focused && this.shadowRoot?.querySelector('main')?.contains(focused)) this.focusContent();
    // the sketch goes in the same drawing in which the dashboard comes; when nobody opens it, right after
    this.afterSweep(0, () => this.endSweep());
    this.dispatchEvent(new CustomEvent('swiped', { bubbles: true, composed: true }));
    this.goTo(board.id);
    this.announce(board.name);
  }

  /** What changes during a swipe: another dashboard ends it; when it may not or cannot go there any more, the page comes back. */
  private followSweep(changed: PropertyValues<this>): void {
    const { sweep } = this;
    if (!sweep) return;
    if (changed.has('board') && changed.get('board')?.id !== this.board?.id) this.endSweep();
    else if (sweep.phase !== 'back' && (!this.maySwipe || sweep.to?.board.id !== this.beside(sweep.side)?.id)) this.sweepBack();
  }

  private renderSketch() {
    const { sweep } = this;
    if (!sweep?.to) return nothing;
    return html`<mh-board-sketch .sketch=${sweep.to.sketch} side=${sweep.side} label=${sweep.to.board.name} ?ready=${sweep.ready} .start=${this.contentStart} ?over-photo=${isOverPhoto(this.drawnLook)}></mh-board-sketch>`;
  }

  /** Under something that lies over the page the tip is gone and its room is not: a shorter page would move, and stay there. */
  private renderSwipeTip() {
    if (this.swipeTip && this.overlaid && this.swipesHere) return html`<div class="tip-room"></div>`;
    if (!this.tellsSwipe) return nothing;
    return html`<mh-swipe-tip .t=${this.ctx.t} @swipe-tip-ok=${() => this.focusContent()}
      @swipe-tip-height=${(e: CustomEvent<{ height: number }>) => { this.tipHeight = e.detail.height; }}></mh-swipe-tip>`;
  }

  /** The room of the tip as it was measured last; the tip that comes back has it from the start. */
  private keepTipRoom(): void {
    const part = this.tipHeight > 0 ? this.shadowRoot?.querySelector<HTMLElement>('.tip-room, mh-swipe-tip') : null;
    if (part?.style.height === '') part.style.setProperty('height', pixels(this.tipHeight));
  }

  private renderDim() {
    const { tileId } = this.dimmer;
    if (tileId === null) return nothing;
    const section = this.findTile(tileId)?.section.id
      ?? (this.board?.panel?.tile?.id === tileId ? (this.board.panel.sectionId ?? undefined) : undefined);
    return this.dimmer.render({ seed: (section === undefined ? undefined : this.sectionSeeds[section]) ?? null, mode: this.mode, look: this.look });
  }

  private get phone(): boolean {
    return this.density === 'phone';
  }

  /** Arranging is for a device that may, on a larger screen than a phone. */
  private get mayArrange(): boolean {
    return !this.phone && this.ctx.status().canArrange !== false;
  }

  private renderNext() {
    const { next } = this;
    if (!next || this.editing || this.phase !== 'ready' || this.board?.id !== OVERVIEW_ID || this.room !== null) return nothing;
    return html`<mh-next-card .t=${this.ctx.t} .steps=${next.steps} .done=${next.done} ?phone=${this.phone}></mh-next-card>`;
  }

  private renderNews() {
    if (this.editing || !this.mayArrange || this.phase !== 'ready' || this.board?.id !== OVERVIEW_ID || this.isPanel || this.news.length + this.gone.length === 0) return nothing;
    return html`<mh-news-card .t=${this.ctx.t} .news=${this.news} .gone=${this.gone} .sections=${this.placeOptions()} .sectionName=${this.sectionNameOf} .boardName=${this.nameOfBoard}></mh-news-card>`;
  }

  private renderTileMenu() {
    if (!this.editing) return nothing;
    const { t } = this.ctx;
    const { tileId = '', to = false } = this.tileMenu ?? {};
    const found = this.findTile(tileId);
    const gone = this.findGone(tileId);
    const name = found ? this.tileName(found.spec) : gone?.name ?? '';
    const groups = gone ? goneMenuGroups(name, t) : !found ? [] : to ? moveToGroups(this.allSections(), found.section.id, name, t)
      : tileMenuGroups(found.spec, name, { index: found.index, count: found.section.tiles.length }, t, widgetSpan(found.spec, this.ctx.widgets?.own?.()));
    return html`<div class="menu-anchor"><mh-menu class="tile-menu" .t=${t} .open=${groups.length > 0} label=${t('menu.section', { name })} .groups=${groups}
      .anchor=${groups.length > 0 ? this.seenBy(tileId) : null}
      @select=${(e: CustomEvent<{ group: string; id: string }>) => this.onTileChoice(e)}
      @close=${(e: Event) => { e.stopPropagation(); void this.closeTileMenu(); }}></mh-menu></div>`;
  }

  /** Lets go of the elements of sections, heroes and tiles that are not on the board any more. */
  private forgetGone(): void {
    const blocks = this.allBlocks();
    const keep = (map: Map<string, unknown>, ids: string[]): void => { for (const id of [...map.keys()]) if (!ids.includes(id)) map.delete(id); };
    keep(this.sections, blocks.flatMap((b) => (b.type === 'section' ? [b.section.id] : [])));
    keep(this.heroes, blocks.flatMap((b) => (b.type === 'hero' ? [b.id] : [])));
    const tileIds = [
      ...blocks.flatMap((b) => (b.type === 'section' ? b.section.tiles.map((spec) => spec.id) : [])),
      ...(this.board?.panel?.tile ? [this.board.panel.tile.id] : []),
    ];
    keep(this.tiles, tileIds);
  }

  /** Closes every menu that is open on the page: those of the bar, of the sections and the tiles, and of the button in the corner. */
  closeMenus(): void {
    const walk = (root: ParentNode): void => {
      for (const element of root.querySelectorAll('*')) {
        if (element.localName === 'mh-menu' || element.localName === 'mh-corner-button') (element as MhMenu | MhCornerButton).dismiss();
        if (element.shadowRoot) walk(element.shadowRoot);
      }
    };
    if (this.shadowRoot) walk(this.shadowRoot);
  }

  /** Puts the focus at the start of the content, as when a screen opens; the next Tab reaches the first control. */
  focusContent(): void {
    this.shadowRoot?.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }

  private emit(type: 'retry' | 'reload' | 'change-connection' | 'toggle-edit' | 'add-hero' | 'open-section-dialog' | 'open-tile' | 'open-hero' | 'open-show' | 'open-backdrop' | 'remove-section' | 'open-panel-pick' | 'open-plan' | 'remove-plan', detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private renderBanner() {
    const t = this.ctx.t;
    if (this.banner === 'offline') {
      return html`<mh-banner tone="error" heading=${t('banner.offline.title')} text=${t('banner.offline.text')}>
        <mh-button slot="action" variant="text" @click=${() => this.emit('retry')}>${t('banner.retry')}</mh-button>
      </mh-banner>`;
    }
    if (this.banner === 'update') {
      return html`<mh-banner tone="ok" icon="refresh" heading=${t('banner.update.title')} text=${t('banner.update.text')}>
        <mh-button slot="action" variant="text" @click=${() => this.emit('reload')}>${t('banner.update.action')}</mh-button>
      </mh-banner>`;
    }
    if (this.banner === 'restored') return html`<mh-banner tone="ok" heading=${t('banner.back.title')} text=${t('banner.back.text')}></mh-banner>`;
    return nothing;
  }

  /** What the menu of a section says of the photo behind it; nothing on a page without files to choose from, nor in a panel, which shows none. */
  private photoPlace(section: Section): Pick<SectionPlace, 'photo'> {
    const { files } = this.ctx;
    if (!this.editing || this.isPanel || !files || files.source.where === 'none') return {};
    const others = this.allSections().filter(({ id, backdrop }) => id !== section.id && backdrop !== undefined).length;
    return { photo: { own: section.backdrop !== undefined, others } };
  }

  /** What the menu of a section says of its floor plan: only of an own one, on a page of whoever can open one to draw on. */
  private planPlace(section: Section): Pick<SectionPlace, 'plan'> {
    const { layout, board } = this;
    if (!this.editing || !this.canPlan || !layout || !board || section.kind !== 'own') return {};
    return { plan: { own: section.plan !== undefined, no: noPlanFor(layout, board.id, section.id) } };
  }

  /** The element of a block, with what it shows now. */
  private elementFor(block: Block, place: SectionPlace): HTMLElement {
    const id = block.type === 'hero' ? block.id : block.section.id;
    const seed = this.sectionSeeds[id] ?? null;
    const common = { ctx: this.ctx, seed, mode: this.mode, look: this.drawnLook, baseSeed: this.baseSeed, editing: this.editing, place };
    if (block.type === 'hero') {
      const hero = this.heroes.get(id) ?? document.createElement('mh-hero');
      hero.setAttribute('exportparts', HERO_PARTS);
      this.heroes.set(id, hero);
      this.mark(hero, id, place.flow?.span);
      return Object.assign(hero, common, { hero: block.hero, sectionId: id, chart: this.heroChart, sizing: this.shownSizing, density: this.density });
    }
    const section = this.sections.get(id) ?? document.createElement('mh-section');
    section.setAttribute('exportparts', SECTION_PARTS);
    this.sections.set(id, section);
    // while it is arranged every tile is there, also one that is hidden now
    const note = flowNote(this.editing || this.shownSizing ? block.section.tiles : shownTiles(block.section, this.ctx), this.ctx);
    this.mark(section, id, place.flow?.span);
    const dragged = this.drag?.kind === 'tile' ? this.drag.id : null;
    return Object.assign(section, common, {
      // while it is arranged it stands whole
      place: { ...place, ...this.photoPlace(block.section), ...this.planPlace(block.section) },
      section: block.section, folded: !this.editing && !this.shownSizing && asRow(block.section, this.ctx),
      fixed: this.room !== null, sizing: this.shownSizing, density: this.density, note, tileStore: this.tiles, dropAt: this.dropPlaceIn(id), dragged, freshTiles: this.freshTiles, boardId: this.board?.id ?? '',
      still: this.resting, panel: this.isPanel, canPlan: this.canPlan,
    });
  }

  /** Says which block an element is, for dragging and span styling, and hides the one that is dragged. */
  private mark(element: HTMLElement, id: string, span?: SectionSpan): void {
    element.dataset['sectionId'] = id;
    if (span !== undefined) element.dataset['span'] = String(span);
    else element.removeAttribute('data-span');
    element.toggleAttribute('data-dragged', this.drag?.kind === 'section' && this.drag.id === id);
  }

  /** The blocks of a column with the empty place of a dragged section between them; the dragged one does not count. */
  private withPlaceholder(column: Column, blocks: Block[]): (Block | 'placeholder')[] {
    const { drag } = this;
    if (drag?.target?.kind !== 'section' || drag.target.column !== column) return blocks;
    const idOf = (block: Block): string => (block.type === 'hero' ? block.id : block.section.id);
    const before = blocks.filter((block) => idOf(block) !== drag.id)[drag.target.index];
    const at = before === undefined ? blocks.length : blocks.indexOf(before);
    return [...blocks.slice(0, at), 'placeholder', ...blocks.slice(at)];
  }

  /** The blocks of a flowing grid with the empty place of a dragged section inserted. */
  private withFlowPlaceholder(blocks: Block[]): (Block | 'placeholder')[] {
    const { drag } = this;
    if (drag?.target?.kind !== 'section-flow') return blocks;
    const idOf = (block: Block): string => (block.type === 'hero' ? block.id : block.section.id);
    const before = blocks.filter((block) => idOf(block) !== drag.id)[drag.target.index];
    const at = before === undefined ? blocks.length : blocks.indexOf(before);
    return [...blocks.slice(0, at), 'placeholder', ...blocks.slice(at)];
  }

  private renderColumn(column: Column, blocks: Block[]) {
    const add = this.editing ? html`<button class="add-slot" @click=${() => this.emit('open-section-dialog', { sectionId: null, column })}><mh-icon name="add"></mh-icon>${this.ctx.t('edit.addSection')}</button>` : nothing;
    return html`<div class="col ${blocks.length === 0 ? 'empty' : ''}" data-column=${column}>${repeat(this.withPlaceholder(column, blocks), (block) => (block === 'placeholder' ? block : block.type === 'hero' ? block.id : block.section.id), (block) => (block === 'placeholder'
      ? html`<div class="placeholder"></div>` : this.elementFor(block, { column, first: block === blocks[0], last: block === blocks.at(-1) })))}${add}</div>`;
  }

  private renderFlowGrid() {
    if (!this.board || this.board.arrangement?.kind !== 'grid') return nothing;
    const { columns } = this.board.arrangement;
    const blocks = shownBlocks(this.board, this.editing, (id) => !this.shownSizing && this.ctx.smart?.sectionHidden(id) === true);
    if (blocks.length === 0) return this.renderEmptyBoard();
    const idOf = (block: Block): string => (block.type === 'hero' ? block.id : block.section.id);
    const spanOf = (block: Block): SectionSpan => (block.type === 'hero' ? block.span : block.section.span) ?? 1;
    const draggedBlock = this.drag?.kind === 'section' ? blocks.find((b) => idOf(b) === this.drag!.id) : undefined;
    const draggedSpan: SectionSpan = draggedBlock ? spanOf(draggedBlock) : 1;
    const add = this.editing ? html`<button class="add-slot" @click=${() => this.emit('open-section-dialog', { sectionId: null, column: 'left' })}><mh-icon name="add"></mh-icon>${this.ctx.t('edit.addSection')}</button>` : nothing;
    return html`<div class="flow-grid" data-columns=${columns}
      @tile-menu=${(e: CustomEvent<{ tileId: string }>) => this.onTileMenu(e)}
      @tile-resize=${(e: CustomEvent<TileResizeDetail>) => this.onTileResize(e)}
      @section-action=${(e: CustomEvent<{ sectionId: string; action: SectionAction }>) => this.onSectionAction(e)}
      @open-section=${(e: CustomEvent<{ sectionId: string }>) => this.openSection(e)}>
      ${repeat(this.withFlowPlaceholder(blocks), (block) => (block === 'placeholder' ? block : idOf(block)), (block) => (block === 'placeholder'
        ? html`<div class="placeholder" data-span=${draggedSpan}></div>`
        : this.elementFor(block, { column: 'left', first: block === blocks[0], last: block === blocks.at(-1), flow: { columns, span: spanOf(block) } })))}
      ${add}
    </div>`;
  }

  private renderPanel() {
    const panel = this.board?.panel;
    if (!this.board || !panel) return nothing;
    if (panel.plan) return this.renderPlanPanel(this.board.id, panel.plan);
    const { t } = this.ctx;
    const editing = this.editing && this.phase === 'ready';
    const pick = this.mayArrange && !this.ctx.status().kiosk ? () => this.emit('open-panel-pick') : null;
    const spec = panel.tile;
    const fresh = spec !== null && this.freshTiles.includes(spec.id);
    const full = this.corner !== null;
    const shown = panelTile({ panel, ctx: this.ctx, density: this.density, tiles: this.tiles, boards: this.boards, editing, fresh, pick, full, insets: full ? this.leaves.now : null });
    if (!spec || !(shown instanceof HTMLElement)) return html`<div class="panel-stage">${shown}</div>`;
    const openTileSettings = () => {
      if (spec.kind === 'flow') this.emit('open-show', { kind: 'tile', id: spec.id });
      else this.emit('open-tile', { tileId: spec.id });
    };
    return html`${editing ? html`<div class="panel-bar">
        <mh-button variant="tonal" @click=${openTileSettings}><mh-icon name="tune"></mh-icon>${t('panel.settings')}</mh-button>
        <mh-button variant="tonal" @click=${() => this.emit('open-panel-pick')}><mh-icon name="swap_horiz"></mh-icon>${t('panel.replace')}</mh-button>
        ${this.renderClear(this.board.id)}
      </div>` : nothing}
      <div class=${full && this.ringed ? 'panel-stage ringed' : 'panel-stage'} @tile-menu=${(e: Event) => { if (!editing) return; e.stopPropagation(); openTileSettings(); }} @widget-leave=${() => this.shadowRoot?.querySelector('mh-corner-button')?.focusButton()}>${shown}</div>`;
  }

  /** The last button above what fills a panel. It has no ground, but on a photo it gets the one of those beside it: no veil goes by its letters. */
  private renderClear(dashboardId: string) {
    return html`<mh-button variant=${this.photoFile ? 'tonal' : 'text'} @click=${() => this.edit({ type: 'set-panel-tile', dashboardId, tile: null })}><mh-icon name="delete"></mh-icon>${this.ctx.t('panel.clear')}</mh-button>`;
  }

  /** A section with a floor plan fills the panel, whole: with the menus that it and its tiles have on every page. */
  private renderPlanPanel(dashboardId: string, section: Section) {
    const { ctx: { t }, editing } = this;
    const away = editing || this.shownSizing ? null : planAway(section, this.ctx);
    return html`${editing ? html`<div class="panel-bar">
        <mh-button variant="tonal" @click=${() => this.emit('open-panel-pick')}><mh-icon name="swap_horiz"></mh-icon>${t('panel.replace')}</mh-button>
        ${this.renderClear(dashboardId)}
      </div>` : nothing}
      <div class=${away ? 'panel-stage' : 'panel-stage plan'} @tile-menu=${(e: CustomEvent<{ tileId: string }>) => this.onTileMenu(e)}
        @tile-resize=${(e: CustomEvent<TileResizeDetail>) => this.onTileResize(e)}
        @section-action=${(e: CustomEvent<{ sectionId: string; action: SectionAction }>) => this.onSectionAction(e)}>${away
          // nothing stands beside it, so there is no other column to go to
          ?? this.elementFor({ type: 'section', section }, { column: 'left', first: true, last: true, flow: { columns: 1 } })}</div>`;
  }

  /** What is open as the bar calls it. */
  private get barId(): string {
    const id = this.isRooms ? ROOMS_ID : this.board?.id ?? '';
    return isPages(this.board ?? undefined) && !this.boards.some((board) => board.id === id) ? PANELS_ID : id;
  }

  /** Whether the pages of a small panel are drawn now. */
  private get paged(): boolean {
    return this.wantsPages && this.pagesScript === 'there';
  }

  private get wantsPages(): boolean {
    return this.panelHere && this.phase === 'ready' && isPages(this.board ?? undefined) && !this.editing && !this.sizing;
  }

  /** The pages of a small panel are shown on a larger screen, to arrange them. */
  private get arranges(): boolean {
    return !this.wantsPages && this.phase === 'ready' && !this.drawing && isPages(this.board ?? undefined);
  }

  private fetchingPages = false;

  private async fetchPages(): Promise<void> {
    if (this.fetchingPages) return;
    this.fetchingPages = true;
    // not waited for without end: until it comes everything stands there as sections
    const late = setTimeout(() => { this.pagesScript = 'failed'; }, PAGES_WAIT_MS);
    try {
      await Promise.all([import('./pages-screen'), import('./pages-editor')]);
      this.pagesScript = 'there';
    } catch {
      this.pagesScript = 'failed';
    } finally {
      clearTimeout(late);
    }
  }

  /** Back to the first page, when the screen of a small panel wakes up. */
  firstPage(): void {
    this.shadowRoot?.querySelector('mh-pages-screen')?.begin();
  }

  private get pagesNow(): Section[] {
    return this.board!.left.flatMap((block) => (block.type === 'section' ? [block.section] : []));
  }

  private renderPages(limits: readonly LimitNote[]) {
    const { ctx, board } = this;
    const { store, t } = ctx;
    return html`<div class="app paged" part="page" @dim=${this.dimmer.onDim}><h1 class="unseen">${this.boardName}</h1>
      <mh-pages-screen .ctx=${ctx} boardId=${board!.id} .pages=${this.pagesNow} .value=${pagesOf(board!)?.value ?? null} .panels=${this.panels} note=${this.banner} ?overlaid=${this.overlaid || this.dimmer.tileId !== null}
        .alarms=${fullAlarms(store.getDevices(), store.getSnapshot()?.zones ?? {}, limits, t, 'worst')}></mh-pages-screen></div>${this.renderDim()}`;
  }

  private onCornerGo(event: CustomEvent<{ go: CornerGo }>): void {
    event.stopPropagation();
    const { go } = event.detail;
    // the lock is held in the menu itself
    if (go === 'edit') this.emit('toggle-edit');
    else if (go !== 'lock') this.navigate(typeof go === 'object' ? `board:${go.board}` : go === 'rooms' ? `board:${ROOMS_ID}` : go);
  }

  /** What lies over a widget that fills the screen, before it in the page and beside what a theme can move: the button in the corner first, for the keyboard, then the alarms. */
  private renderFull(corner: PanelCorner, limits: readonly LimitNote[]) {
    const { ctx, boards } = this;
    const { t, store } = ctx;
    const { kiosk, canArrange } = ctx.status();
    const alarms = fullAlarms(store.getDevices(), store.getSnapshot()?.zones ?? {}, limits, t);
    // drawn before the widget itself, that reads it
    this.ringed = alarms.length > 0;
    const items = cornerItems({ boards, active: this.board?.id ?? '', rooms: boards.some(({ id }) => id === ROOMS_ID), kiosk: kiosk === true, canArrange: canArrange !== false, phone: this.phone });
    const banner = this.renderBanner();
    const touched = kiosk === true ? 'kiosk' : nothing;
    return html`<mh-corner-button class=${touched} .t=${t} .items=${items} corner=${corner} ?alarm=${alarms.length > 0} @corner-go=${(e: CustomEvent<{ go: CornerGo }>) => this.onCornerGo(e)}></mh-corner-button>
      <mh-full-alarm class=${touched} .t=${t} .alarms=${alarms} .now=${this.now} corner=${corner} @open-device=${(e: CustomEvent<{ id: string }>) => { e.stopPropagation(); ctx.actions.openDevice(e.detail.id); }}
        @strip-height=${(e: CustomEvent<{ px: number }>) => { e.stopPropagation(); this.strip = e.detail.px; this.leaves.measure(); }}>${banner === nothing ? nothing : html`<div class="strip" slot="strip">${banner}</div>`}</mh-full-alarm>${safeEdges}`;
  }

  private renderPanelAlarms(chips: HeaderChip[]) {
    const alarms = chips.filter((chip): chip is Extract<HeaderChip, { kind: 'alarm' | 'more' }> => chip.kind === 'alarm' || chip.kind === 'more');
    if (alarms.length === 0) return nothing;
    const t = this.ctx.t;
    return html`<div class="panel-alarms" role="region" aria-label=${t('panel.alarmLabel')}>
      ${alarms.map((chip) => (chip.kind === 'alarm'
        ? html`<mh-chip part="chip alert" icon="warning" tone="alert" interactive @click=${() => this.ctx.actions.openDevice(chip.deviceId)}>${chip.text}</mh-chip>`
        : html`<mh-chip part="chip alert" tone="alert">${t('chip.more', { n: chip.count })}</mh-chip>`))}
    </div>`;
  }

  /** A dashboard with nothing on it (5.9): while editing what to begin with, otherwise the way to the edit mode. */
  private renderEmptyBoard() {
    const { t } = this.ctx;
    const actions = this.editing
      ? html`<mh-button slot="actions" @click=${() => this.emit('open-section-dialog', { sectionId: null, column: 'left' })}><mh-icon name="add"></mh-icon>${t('board.empty.addSection')}</mh-button>
        <mh-button slot="actions" variant="tonal" @click=${() => this.emit('add-hero')}><mh-icon name="battery_5_bar"></mh-icon>${t('board.empty.addHero')}</mh-button>`
      : !this.mayArrange ? nothing : html`<mh-button slot="actions" @click=${() => this.emit('toggle-edit')}><mh-icon name="edit"></mh-icon>${t('board.empty.edit')}</mh-button>`;
    return html`<mh-empty-state icon=${this.boardIcon} heading=${t('board.empty.title', { name: this.boardName })}>${t(this.mayArrange ? 'board.empty.text' : 'board.empty.textUse')}${actions}</mh-empty-state>`;
  }

  /** The screen with the rooms, or a room: nothing there is a dashboard of the owner. */
  private get isRooms(): boolean {
    return this.board?.id === ROOMS_ID || this.room !== null;
  }

  private navigate(to: RailTarget): void {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { to }, bubbles: true, composed: true }));
  }

  private goTo(boardId: string): void {
    this.navigate(`board:${boardId}`);
  }

  /** The screen with the rooms, while that is the one that is open. */
  get roomsScreen(): MhRooms | null {
    return this.shadowRoot?.querySelector('mh-rooms') ?? null;
  }

  /** The room that was left: its card gets the focus when the rooms are there again. */
  private leftRoom: string | null = null;
  private goingBack = false;

  private openRoom(event: CustomEvent<{ id: string }>): void {
    event.stopPropagation();
    const { popups } = this.ctx;
    if (this.roomsOpen === 'popup' && popups) {
      // where a tap gives nothing the focus, the card gets it here: that is what the focus goes back to
      const [card] = event.composedPath();
      if (card instanceof HTMLElement) card.focus({ preventScroll: true });
      popups.open({ zoneId: event.detail.id });
      return;
    }
    this.leftRoom = event.detail.id;
    this.goingBack = false;
    window.scrollTo?.(0, 0);
    this.goTo(roomBoardId(event.detail.id));
  }

  private renderContent() {
    const t = this.ctx.t;
    if (this.phase === 'loading') return html`<mh-skeleton></mh-skeleton>`;
    if (this.phase === 'unreachable') {
      return html`<mh-empty-state icon="cloud_off" heading=${t('empty.nostart.title')}>${t(this.ctx.status().served ? 'empty.nostart.servedText' : 'empty.nostart.text')}
        <mh-button slot="actions" @click=${() => this.emit('retry')}>${t('empty.nostart.retry')}</mh-button>
        ${this.ctx.status().served || this.ctx.status().kiosk === true ? nothing : html`<mh-button slot="actions" variant="text" @click=${() => this.emit('change-connection')}>${t('empty.nostart.other')}</mh-button>`}
      </mh-empty-state>`;
    }
    if (this.emptyReason === 'no-right') return html`<mh-empty-state icon="lock" heading=${t('empty.noRead.title')}>${t('empty.noRead.text')}</mh-empty-state>`;
    if (this.emptyReason === 'no-devices' || !this.board) return html`<mh-empty-state icon="devices_other" heading=${t('empty.devices.title')}>${t('empty.devices.text')}</mh-empty-state>`;
    if (this.board.id === ROOMS_ID) return html`<mh-rooms .ctx=${this.ctx} .rooms=${this.rooms} .photos=${this.roomPhotos} .look=${this.drawnLook} .mode=${this.mode} .baseSeed=${this.baseSeed} ?beside=${this.roomsBeside} @open-room=${(e: CustomEvent<{ id: string }>) => this.openRoom(e)}></mh-rooms>`;
    if (this.arranges && this.pagesScript !== 'failed') return this.pagesScript === 'no' ? nothing : html`<mh-pages-editor .ctx=${this.ctx} boardId=${this.board.id} .pages=${this.pagesNow} .value=${pagesOf(this.board)?.value ?? null}
      .panels=${this.panels} ?editing=${this.editing && !this.phone} .nameOf=${this.nameOfTile}></mh-pages-editor>`;
    if (this.board.arrangement?.kind === 'panel' && this.board.panel) return this.renderPanel();
    if (this.board.arrangement?.kind === 'grid') return this.renderFlowGrid();
    // while sizing a hidden section stands there faded, as while editing
    const { left, right } = shownColumns(this.board, this.editing, (id) => !this.shownSizing && this.ctx.smart?.sectionHidden(id) === true);
    if (left.length + right.length === 0) return this.renderEmptyBoard();
    return html`<div class="cols" @tile-menu=${(e: CustomEvent<{ tileId: string }>) => this.onTileMenu(e)}
      @tile-resize=${(e: CustomEvent<TileResizeDetail>) => this.onTileResize(e)}
      @section-action=${(e: CustomEvent<{ sectionId: string; action: SectionAction }>) => this.onSectionAction(e)}
      @open-section=${(e: CustomEvent<{ sectionId: string }>) => this.openSection(e)}>${this.renderColumn('left', left)}${this.renderColumn('right', right)}</div>`;
  }

  /** The last of what is reported can come when the editor has left the page already: then it goes no further than itself. */
  private readonly passOn = (event: Event): void => {
    const { currentTarget, type, detail } = event as CustomEvent<unknown>;
    if (!(currentTarget as Element).isConnected) this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  };

  /** The floor plan of a section to draw on, in the place of everything else but the bar: an alarm still stands over it. */
  private renderDrawing(section: Section, chips: HeaderChip[]) {
    const pass = this.passOn;
    return html`<h1 class="unseen">${this.boardName}</h1>${this.renderPanelAlarms(chips)}
      ${keyed(section.id, html`<mh-plan-editor .section=${section} .layout=${this.layout} .dashboard=${this.dashboard} .ctx=${this.ctx} .canUndo=${this.canUndo} .phone=${this.phone}
        .floor=${this.drawn?.floor ?? ''} .start=${this.planEditing?.start ?? null} @plan-edit=${pass} @plan-ask=${pass} @plan-undo=${pass} @plan-done=${pass}></mh-plan-editor>`)}`;
  }

  /** How light the photos behind the page are. */
  private readonly lights = photoLights(() => this.requestUpdate());

  /** What did not come of the photo behind the page may do so now. */
  private askPhotoAgain(): void {
    this.lights.again();
    this.shadowRoot?.querySelector('mh-backdrop')?.askAgain();
  }

  /** The photo behind the page, as the house has it. */
  private get photoFile(): FoundFile | null {
    return (this.photo && this.ctx.files?.find(this.photo.file, 'photo')) ?? null;
  }

  /** The look of what stands on the page: over a photo one can be drawn in another way. */
  private get drawnLook(): Style {
    return this.photoFile ? overPhoto(this.look) : this.look;
  }

  /** The look whose values for a page with a photo stand on this element, for all that is drawn in it; null: none. */
  private themed: Style | null = null;

  private themeOverPhoto(changed: PropertyValues<this>): void {
    const look = isOverPhoto(this.drawnLook) ? this.drawnLook : null;
    if (look === this.themed && (look === null || !changed.has('mode'))) return;
    this.themed = look;
    applySectionTheme(this, null, this.mode, look ?? this.look, this.look);
  }

  /** `file`: the photo as the house has it. */
  private renderBackdrop(file: FoundFile | null) {
    const free = this.ctx.box?.free.page === true;
    const { photo } = this;
    if (!free && !file) return nothing;
    const behind = file && behindPage(file, photo!.veil ?? null, this.lights, { style: this.drawnLook, seed: this.baseSeed, mode: this.mode });
    return html`<mh-backdrop exportparts=${BACKDROP_PARTS} .free=${free} .photo=${behind && { src: behind.src, focus: photo!.focus, from: photo!.from }} .veil=${behind?.veil ?? 0}
      .known=${behind && { id: file!.info.id, light: behind.light }} .away=${this.resting}></mh-backdrop>`;
  }

  override render() {
    const status = this.ctx.status();
    const devices = this.ctx.store.getDevices();
    const limits = this.ctx.smart ? limitNotes(this.ctx.smart.pastLimits(), Object.fromEntries(devices.map((device) => [device.id, device])), this.ctx.t) : [];
    const chips = headerChips({ devices, route: status.route, connecting: this.connecting, canControl: status.canControl, demo: status.demo, limits }, this.ctx.t);
    if (this.paged) return this.renderPages(limits);
    // a moment without anything rather than another form first
    if (this.wantsPages && this.pagesScript === 'no') return html`<div class="app"><main tabindex="-1">${this.renderBanner()}${this.renderPanelAlarms(chips)}</main></div>`;
    const editing = this.editing && this.phase === 'ready';
    const kiosk = status.kiosk === true;
    const widePage = this.drawing !== null || (this.board?.arrangement?.kind === 'grid' && this.board.arrangement.columns >= 3);
    const { corner, drawing } = this;
    const panelMode = this.panelMode && !drawing;
    const full = corner !== null;
    const hideHeader = panelMode && this.board?.panel?.hideHeader === true;
    const swiping = !this.sweep ? [] : this.sweep.phase === 'finger' ? ['swiping'] : ['swiping', this.sweep.phase];
    const file = this.photoFile;
    const over = isOverPhoto(this.drawnLook);
    const appClass = ['app', ...(file && this.photo!.from === 'layout' ? ['pictured'] : []), ...(kiosk ? ['kiosk'] : []), ...(widePage ? ['wide-page'] : []), ...(panelMode ? ['panel'] : []), ...(full ? ['full'] : []), ...swiping].join(' ');
    return html`${full ? this.renderFull(corner, limits) : this.swipe && this.phone ? html`<div class="ground" data-swipes-too></div>` : nothing}<div class=${appClass} part=${panelMode ? 'page panel' : 'page'} @dim=${this.dimmer.onDim} @keydown=${(e: KeyboardEvent) => this.onKey(e)}>
      ${full ? nothing : this.phone ? html`<mh-nav-bar exportparts=${NAV_PARTS} ?own-css=${this.ownCss && this.cssAtBars} ?canSize=${this.sizable} .t=${this.ctx.t} .boards=${this.boards} activeBoard=${this.barId} panel=${this.activePanel} ?kiosk=${kiosk} .above=${this.tellsSwipe ? this.tipHeight : 0}></mh-nav-bar>` : html`<mh-rail exportparts=${RAIL_PARTS} ?own-css=${this.ownCss && this.cssAtBars} ?over-photo=${over} .t=${this.ctx.t} .boards=${this.boards} activeBoard=${this.barId} panel=${this.activePanel} ?editing=${editing} ?editBlocked=${this.phase !== 'ready' || this.isRooms} ?useOnly=${status.canArrange === false} ?kiosk=${kiosk} .pointEdit=${this.pointEdit}></mh-rail>`}
      ${this.renderSwipeTip()}
      ${this.renderBackdrop(file)}
      <main tabindex="-1">
        ${full ? nothing : this.renderBanner()}
        ${drawing ? this.renderDrawing(drawing, chips) : html`${editing ? html`<mh-edit-bar .t=${this.ctx.t} boardName=${this.boardName} ?canUndo=${this.canUndo} ?firstTime=${this.firstTime} .menu=${this.boardMenu} .hint=${this.arranges ? this.ctx.t('pages.hint') : ''}
          @focusin=${() => { this.barFocused = true; }} @focusout=${() => { this.barFocused = false; }}></mh-edit-bar>` : nothing}
        ${this.shownSizing ? html`<mh-sizing-bar .t=${this.ctx.t} @focusin=${() => { this.sizingBarFocused = true; }} @focusout=${() => { this.sizingBarFocused = false; }}></mh-sizing-bar>` : nothing}
        ${full || hideHeader || (this.arranges && this.pagesScript === 'there')
          ? html`<h1 class="unseen">${this.boardName}</h1>${full ? nothing : this.renderPanelAlarms(chips)}`
          : html`<mh-header exportparts=${HEADER_PARTS} .chips=${chips} .ctx=${this.ctx} .greeting=${this.greeting} ?phone=${this.phone} ?kiosk=${kiosk} ?over-photo=${over}></mh-header>`}
        ${this.renderNews()}
        ${full ? nothing : this.renderNext()}
        ${this.room && this.phase === 'ready' ? html`<mh-room-head ?over-photo=${over} .ctx=${this.ctx} .room=${this.room} @back=${(e: Event) => { e.stopPropagation(); this.goingBack = true; this.goTo(ROOMS_ID); }}></mh-room-head>` : nothing}
        ${this.renderContent()}
        ${this.renderTileMenu()}`}
        <p class="unseen" aria-live="polite">${this.announcement}</p>
      </main>
      ${this.renderSketch()}
    </div>${this.renderDim()}`;
  }
}

if (!customElements.get('mh-dashboard')) customElements.define('mh-dashboard', MhDashboard);

declare global {
  interface HTMLElementTagNameMap { 'mh-dashboard': MhDashboard }
}
