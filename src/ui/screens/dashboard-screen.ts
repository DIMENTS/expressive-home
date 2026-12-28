import type { HeroChart } from '../../layout/types';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { repeat } from 'lit/directives/repeat.js';
import { sectionId, type Section, type SectionKind, type SectionSpan, type TileCols, type TileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import { ownWidgetId } from '../../widgets/widget-ref';
import { isButton } from '../../homey/buttons';
import { shownBlocks, shownColumns, type Block, type BoardView } from '../../layout/board';
import type { LayoutEdit } from '../../layout/edit';
import type { GoneItem, NewItem } from '../../layout/reconcile';
import { OVERVIEW_ID, type Column, roomBoardId, ROOMS_ID } from '../../layout/types';
import type { Room } from '../../rooms/rooms';
import type { Mode, ShownDensity } from '../../theme/types';
import { ALARM_DANGER } from '../../recognition/table';
import type { UiContext } from '../app/context';
import { COLUMNS_MIN_PX, GRID_2_MIN_PX, GRID_3_MIN_PX, GRID_4_MIN_PX, PHONE_MAX_PX } from '../breakpoints';
import { RUSTIG_STYLE, applySectionTheme } from '../apply-theme';
import type { Style } from '../../theme/styles';
import { headerChips, type HeaderChip } from '../model/header-view';
import { limitNotes } from '../../smart/past';
import { sectionTitle, shownSectionIcon } from '../model/layout';
import type { Slot } from '../model/drop';
import { flowView, tileView } from '../model/tile-view';
import { pixels } from '../pixels';
import { attachDrag, type DragHost, type DropResult } from '../parts/drag';
import type { IconName } from '../icons/icons';
import { sharedStyles } from '../parts/shared-styles';
import { createTile, tileTag } from '../tiles/registry';
import type { DimDetail } from '../tiles/light-tile';
import type { TileResizeDetail } from '../tiles/tile-base';
import type { MenuGroup } from '../parts/menu';
import { addSlotStyles } from './add-slot';
import { moveToGroups, tileMenuGroups, type SectionAction, type SectionPlace } from './edit-menus';
import type { MhHero } from './hero';
import type { RailBoard } from './rail';
import type { DropPlace, MhSection, TileHost } from './section';
import '../parts/banner';
import '../parts/button';
import '../parts/chip';
import '../parts/dimmer';
import '../parts/empty-state';
import '../parts/menu';
import type { MhMenu } from '../parts/menu';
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
import './section';
import './skeleton';
import { HEADER_PARTS, HERO_PARTS, NAV_PARTS, RAIL_PARTS, SECTION_PARTS, TILE_PARTS } from '../part-names';

/** How long a dimmer takes to shrink back to its tile (motion-effects). */
export const DIM_CLOSE_MS = 200;

/**
 * The dashboard screen: the rail, the bar at the top when the
 * connection is gone or back, the header, and then the skeleton, an empty state or the blocks of the open
 * dashboard (a BoardView) in two columns (7 to 5) from COLUMNS_MIN_PX wide. While editing, the edit bar is
 * at the top and every column ends with "Sectie toevoegen"; the menus of tiles and sections report `layout-edit`,
 * and a move is announced for screen readers. Tiles and sections can be dragged (8.4); this element is what the
 * dragging measures and shows its empty place on. On a phone, while tiles are made wider or narrower, the bar of that
 * is at the top and Escape ends it (`sizing-done`).
 */
export class MhDashboard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    ownCss: { type: Boolean },
    board: { attribute: false },
    heroChart: { attribute: false },
    boards: { attribute: false },
    rooms: { attribute: false },
    room: { attribute: false },
    boardName: { type: String },
    boardIcon: { type: String },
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
    freshTiles: { attribute: false },
    news: { attribute: false },
    gone: { attribute: false },
    nameOfBoard: { attribute: false },
    next: { attribute: false },
    arriving: { type: Boolean, reflect: true },
    pointEdit: { type: Boolean },
    tileMenu: { state: true },
    drag: { state: true },
    dragging: { type: Boolean, reflect: true },
    announcement: { state: true },
    dim: { state: true },
  };

  declare ctx: UiContext;
  /** Own CSS is on: the buttons to the theme and the settings keep their own ground. */
  declare ownCss: boolean;
  /** The open dashboard. */
  declare board: BoardView | null;
  /** The chart in the hero of this dashboard; null for none. */
  declare heroChart: HeroChart | null;
  /** Every dashboard, for the rail. */
  declare boards: RailBoard[];
  /** Every room, for the screen with them, and the room that is open. */
  declare rooms: Room[];
  declare room: Room | null;
  declare boardName: string;
  declare boardIcon: IconName;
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
  /** The lamp tile that is held and dimmed. */
  declare dim: (DimDetail & { closing: boolean }) | null;
  private dimTimer: ReturnType<typeof setTimeout> | null = null;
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

  constructor() {
    super();
    this.ownCss = false;
    this.board = null;
    this.boards = [];
    this.rooms = [];
    this.room = null;
    this.boardName = '';
    this.boardIcon = 'dashboard';
    this.boardMenu = [];
    this.editing = false;
    this.sizing = false;
    this.sizable = false;
    this.canUndo = false;
    this.firstTime = false;
    this.tileMenu = null;
    this.announcement = '';
    this.dim = null;
    this.next = null;
    this.arriving = false;
    this.pointEdit = false;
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
  }

  static override styles = [sharedStyles, addSlotStyles, css`
    :host { display: block; }
    /* the rest screen lies over it: nothing of it is drawn, and nothing in it moves */
    :host([resting]) { content-visibility: hidden; }
    /* after the first start the sections come in one after the other, the two columns side by side */
    :host([arriving]) .col > * { animation: arrive var(--motion-spatial) both; animation-delay: calc(var(--i, 0) * var(--onboarding-stagger)); }
    @keyframes arrive { from { opacity: 0; transform: translateY(var(--onboarding-rise)) scale(var(--onboarding-arrive-scale)); } }
    .app { display: grid; grid-template-columns: var(--rail-width) minmax(0, 1fr); max-width: var(--page-max-width); margin: 0 auto; padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left); }
    .app.wide-page { max-width: var(--page-wide-max-width); }
    /* a tablet in kiosk mode is touched, not read from */
    .app.kiosk { user-select: none; -webkit-user-select: none; }
    main { padding: var(--page-pad) var(--page-pad) calc(var(--space-40) + var(--space-32)) var(--space-8); min-width: 0; outline: none; position: relative; }
    .app.panel > main { display: flex; flex-direction: column; min-height: 100dvh; padding-bottom: var(--page-pad); }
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
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
    this.endDrag();
    this.endDim();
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
      .filter((d) => d.capabilityOrder.some((id) => ALARM_DANGER.includes(d.capabilities[id]?.baseId ?? '')))
      .map((d) => this.ctx.store.subscribeDevice(d.id, redraw));
    // a section hidden by its conditions takes no column
    this.listening = [this.ctx.store.subscribeStructure(() => { this.listen(); redraw(); }), ...watched, ...(this.ctx.smart ? [this.ctx.smart.subscribe(redraw)] : [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx')) this.listen();
    if (changed.has('editing')) {
      this.leftBar = !this.editing && this.barFocused;
      this.moved = null;
    }
    if (changed.has('board')) this.forgetGone();
    // the hub changed: what is dragged is not there any more
    if (this.drag && !(this.drag.kind === 'tile' ? this.findTile(this.drag.id) : this.placeOf(this.drag.id))) this.endDrag();
    if (this.dim && (changed.has('density') || !this.findTile(this.dim.tileId))) this.endDim();
    if (this.tileMenu && (!this.editing || !this.tiles.has(this.tileMenu.tileId))) this.tileMenu = null;
  }

  protected override updated(changed: PropertyValues<this>): void {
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
    if (changed.has('board') && this.moved) void this.announceMove(this.moved);
    this.attachDrag();
    if (this.leftBar) {
      this.leftBar = false;
      this.barFocused = false;
      this.shadowRoot?.querySelector('mh-rail')?.focusEdit();
    }
    if (changed.has('freshTiles')) void this.showFresh();
    this.placeSizingBar(changed);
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
    return this.sizing && this.phone && this.phase === 'ready';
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

  private allBlocks(): Block[] {
    return !this.board ? [] : this.board.blocks ?? [...this.board.left, ...this.board.right];
  }

  /** Dragging works only in the edit mode, on a non-panel board that is shown. */
  private attachDrag(): void {
    const wanted = this.editing && this.phase === 'ready' && this.board !== null && !this.isPanel;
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
    applySectionTheme(copy, this.sectionSeeds[sectionId] ?? null, this.mode, this.look);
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
    const tile = this.tiles.get(tileId)?.getBoundingClientRect();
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

  private tileName(spec: TileSpec): string {
    const { store, t } = this.ctx;
    if (spec.kind === 'flow') return flowView(spec, store.getSnapshot()?.flows.find((f) => f.id === spec.flowId), t).name;
    if (spec.kind === 'widget') return widgetName(spec, t);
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
    this.tiles.get(moved.id)?.focus();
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
    if (spec) this.tiles.get(spec.id)?.focus();
    else section?.focusAdd();
  }

  /** The focus on a new section (where its first tile goes) or the hero (its menu). */
  async focusSection(id: string): Promise<void> {
    await this.updateComplete;
    const section = this.sections.get(id);
    const hero = this.heroes.get(id);
    await (section ?? hero)?.updateComplete;
    section?.focusAdd();
    hero?.focusMenu();
  }

  /** The focus after a section was taken away: the menu of the one that stands there now, or the last of the column. */
  async focusSectionAt(column: Column, index: number): Promise<void> {
    await this.updateComplete;
    const blocks = this.isFlowGrid ? this.allBlocks() : (this.board?.[column] ?? []);
    const block = blocks[Math.min(index, blocks.length - 1)];
    const element = block ? (block.type === 'hero' ? this.heroes.get(block.id) : this.sections.get(block.section.id)) : undefined;
    await element?.updateComplete;
    if (element) element.focusMenu();
    else this.shadowRoot?.querySelector<HTMLElement>(this.isFlowGrid ? '.flow-grid > .add-slot, mh-empty-state mh-button' : `.col[data-column="${column}"] .add-slot, mh-empty-state mh-button`)?.focus();
  }

  private edit(edit: LayoutEdit): void {
    this.dispatchEvent(new CustomEvent('layout-edit', { detail: { edit }, bubbles: true, composed: true }));
  }

  private onTileMenu(event: CustomEvent<{ tileId: string }>): void {
    event.stopPropagation();
    if (!this.editing || this.isPanel) return;
    this.tileMenu = this.tileMenu?.tileId === event.detail.tileId ? null : { tileId: event.detail.tileId, to: false };
  }

  private async closeTileMenu(focus = true): Promise<void> {
    const tileId = this.tileMenu?.tileId;
    this.tileMenu = null;
    await this.updateComplete;
    if (focus && tileId !== undefined) this.tiles.get(tileId)?.focus();
  }

  private onTileChoice(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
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
    this.edit({ type: 'set-tile', dashboardId: this.board.id, tileId, patch: keepRows ? { cols } : { cols, rows } });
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
      case 'settings': this.emit('open-hero', { sectionId }); return;
      case 'remove': this.emit('remove-section', { sectionId }); return;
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
    }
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

  /** The dimmer stands outside the sections: a section is the frame of what is fixed inside it. */
  private onDim(event: CustomEvent<DimDetail>): void {
    if (event.detail.phase !== 'start' && this.dim === null) return;
    if (this.dimTimer !== null) clearTimeout(this.dimTimer);
    this.dimTimer = null;
    const closing = event.detail.phase === 'end';
    this.dim = { ...event.detail, closing };
    if (closing) this.dimTimer = setTimeout(() => this.endDim(), DIM_CLOSE_MS);
  }

  private endDim(): void {
    if (this.dimTimer !== null) clearTimeout(this.dimTimer);
    this.dimTimer = null;
    this.dim = null;
  }

  private renderDim() {
    const { dim } = this;
    if (!dim) return nothing;
    const section = this.findTile(dim.tileId)?.section.id
      ?? (this.board?.panel?.tile?.id === dim.tileId ? (this.board.panel.sectionId ?? undefined) : undefined);
    return html`<mh-dimmer .box=${dim.box} .from=${dim.from} .level=${dim.level} .percent=${dim.percent} name=${dim.name} icon=${dim.icon} .seed=${(section === undefined ? undefined : this.sectionSeeds[section]) ?? null} mode=${this.mode} .look=${this.look} ?closing=${dim.closing}></mh-dimmer>`;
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
    const found = this.tileMenu ? this.findTile(this.tileMenu.tileId) : null;
    const name = found ? this.tileName(found.spec) : '';
    const groups = !found ? [] : this.tileMenu?.to ? moveToGroups(this.allSections(), found.section.id, name, t)
      : tileMenuGroups(found.spec, name, { index: found.index, count: found.section.tiles.length }, t);
    return html`<div class="menu-anchor"><mh-menu class="tile-menu" .t=${t} .open=${found !== null} label=${t('menu.section', { name })} .groups=${groups}
      .anchor=${found ? this.tiles.get(found.spec.id) ?? null : null}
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

  /** Puts the focus at the start of the content, as when a screen opens; the next Tab reaches the first control. */
  closeMenus(): void {
    const walk = (root: ParentNode): void => {
      for (const element of root.querySelectorAll('*')) {
        if (element.localName === 'mh-menu') (element as MhMenu).dismiss();
        if (element.shadowRoot) walk(element.shadowRoot);
      }
    };
    if (this.shadowRoot) walk(this.shadowRoot);
  }

  focusContent(): void {
    this.shadowRoot?.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }

  private emit(type: 'retry' | 'reload' | 'change-connection' | 'toggle-edit' | 'add-hero' | 'open-section-dialog' | 'open-tile' | 'open-hero' | 'open-show' | 'remove-section' | 'open-panel-pick', detail?: unknown): void {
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

  /** Why flows in a section cannot be started. */
  private flowNote(tiles: readonly TileSpec[]): string {
    const { t, store } = this.ctx;
    const { canStartFlows, served } = this.ctx.status();
    const flows = tiles.flatMap((spec) => (spec.kind === 'flow' ? [spec.flowId] : []));
    const locked = !canStartFlows && flows.some((id) => !isButton(id));
    const off = flows.some((id) => isButton(id) && store.getSnapshot()?.flows.some((flow) => flow.id === id && !flow.startable));
    return [...(locked ? [t(!served ? 'flows.locked' : store.getSnapshot()?.flowAccess === 'refused' ? 'flows.refused' : 'flows.lockedServed')] : []), ...(off ? [t('flows.off')] : [])].join(' ');
  }

  /** The element of a block, with what it shows now. */
  private elementFor(block: Block, place: SectionPlace): HTMLElement {
    const id = block.type === 'hero' ? block.id : block.section.id;
    const seed = this.sectionSeeds[id] ?? null;
    const common = { ctx: this.ctx, seed, mode: this.mode, look: this.look, baseSeed: this.baseSeed, editing: this.editing, place };
    if (block.type === 'hero') {
      const hero = this.heroes.get(id) ?? document.createElement('mh-hero');
      hero.setAttribute('exportparts', HERO_PARTS);
      this.heroes.set(id, hero);
      this.mark(hero, id, place.flow?.span);
      return Object.assign(hero, common, { hero: block.hero, sectionId: id, chart: this.heroChart, sizing: this.shownSizing });
    }
    const section = this.sections.get(id) ?? document.createElement('mh-section');
    section.setAttribute('exportparts', SECTION_PARTS);
    this.sections.set(id, section);
    const note = this.flowNote(block.section.tiles);
    this.mark(section, id, place.flow?.span);
    const dragged = this.drag?.kind === 'tile' ? this.drag.id : null;
    return Object.assign(section, common, {
      section: block.section, fixed: this.room !== null, sizing: this.shownSizing, density: this.density, note, tileStore: this.tiles, dropAt: this.dropPlaceIn(id), dragged, freshTiles: this.freshTiles,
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
      @section-action=${(e: CustomEvent<{ sectionId: string; action: SectionAction }>) => this.onSectionAction(e)}>
      ${repeat(this.withFlowPlaceholder(blocks), (block) => (block === 'placeholder' ? block : idOf(block)), (block) => (block === 'placeholder'
        ? html`<div class="placeholder" data-span=${draggedSpan}></div>`
        : this.elementFor(block, { column: 'left', first: block === blocks[0], last: block === blocks.at(-1), flow: { columns, span: spanOf(block) } })))}
      ${add}
    </div>`;
  }

  private renderPanel() {
    const panel = this.board?.panel;
    if (!this.board || !panel) return nothing;
    const { t } = this.ctx;
    const editing = this.editing && this.phase === 'ready';
    const canPick = this.mayArrange && !this.ctx.status().kiosk;
    if (!panel.tile && !panel.missing) {
      return html`<div class="panel-stage"><mh-empty-state icon="fit_width" heading=${t('panel.emptyTitle')}>${t('panel.emptyBody')}${canPick ? html`<mh-button slot="actions" @click=${() => this.emit('open-panel-pick')}><mh-icon name="add"></mh-icon>${t('panel.pick')}</mh-button>` : nothing}</mh-empty-state></div>`;
    }
    const spec = panel.tile;
    const ownId = spec?.kind === 'widget' ? ownWidgetId(spec.widget) : null;
    const hasBoardsFn = typeof this.ctx.widgets?.boards === 'function';
    const knownBoards = hasBoardsFn ? this.ctx.widgets!.boards() : this.boards;
    const widgetMissing = spec?.kind === 'widget' && (
      (spec.widget === 'board' && (hasBoardsFn || this.boards.length > 0)
        && !knownBoards.some((b) => b.id === (typeof spec.settings['board'] === 'string' ? spec.settings['board'] : '')))
      || (ownId !== null && typeof this.ctx.widgets?.own === 'function' && !this.ctx.widgets.own().some((w) => w.id === ownId))
    );
    if (panel.missing || !spec || widgetMissing) {
      return html`<div class="panel-stage"><mh-empty-state icon="error" heading=${t('panel.missingTitle')}>${t('panel.missingBody')}${canPick ? html`<mh-button slot="actions" @click=${() => this.emit('open-panel-pick')}><mh-icon name="swap_horiz"></mh-icon>${t('panel.replace')}</mh-button>` : nothing}</mh-empty-state></div>`;
    }
    if (!editing && this.ctx.smart?.tile(spec.id)?.hidden === true) {
      return html`<div class="panel-stage"><mh-empty-state icon="visibility_off" heading=${t('panel.hiddenTitle')}>${t('panel.hiddenBody')}</mh-empty-state></div>`;
    }
    let tile = this.tiles.get(spec.id);
    if (!tile || tile.localName !== tileTag(spec.kind)) {
      tile = createTile(spec, this.ctx, this.density) as TileHost;
      tile.setAttribute('exportparts', TILE_PARTS);
      this.tiles.set(spec.id, tile);
    }
    if (tile.spec !== spec) tile.spec = spec;
    if (tile.ctx !== this.ctx) tile.ctx = this.ctx;
    if (tile.density !== this.density) tile.density = this.density;
    if (tile.editing !== editing) tile.editing = editing;
    if (tile.sizing) tile.sizing = false;
    if (!tile.panel) tile.panel = true;
    if (!tile.wide) tile.wide = true;
    if (!tile.alone) tile.alone = true;
    tile.dataset['tileId'] = spec.id;
    tile.removeAttribute('data-dragged');
    tile.toggleAttribute('data-fresh', this.freshTiles.includes(spec.id));
    const openTileSettings = () => {
      if (spec.kind === 'flow') this.emit('open-show', { kind: 'tile', id: spec.id });
      else this.emit('open-tile', { tileId: spec.id });
    };
    return html`${editing ? html`<div class="panel-bar">
        <mh-button variant="tonal" @click=${openTileSettings}><mh-icon name="tune"></mh-icon>${t('panel.settings')}</mh-button>
        <mh-button variant="tonal" @click=${() => this.emit('open-panel-pick')}><mh-icon name="swap_horiz"></mh-icon>${t('panel.replace')}</mh-button>
        <mh-button variant="text" @click=${() => this.edit({ type: 'set-panel-tile', dashboardId: this.board!.id, tile: null })}><mh-icon name="delete"></mh-icon>${t('panel.clear')}</mh-button>
      </div>` : nothing}
      <div class="panel-stage" @tile-menu=${(e: CustomEvent<{ tileId: string }>) => { e.stopPropagation(); openTileSettings(); }}>${tile}</div>`;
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

  private goTo(boardId: string): void {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { to: `board:${boardId}` }, bubbles: true, composed: true }));
  }

  /** The room that was left: its card gets the focus when the rooms are there again. */
  private leftRoom: string | null = null;
  private goingBack = false;

  private openRoom(event: CustomEvent<{ id: string }>): void {
    event.stopPropagation();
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
    if (this.board.id === ROOMS_ID) return html`<mh-rooms .ctx=${this.ctx} .rooms=${this.rooms} @open-room=${(e: CustomEvent<{ id: string }>) => this.openRoom(e)}></mh-rooms>`;
    if (this.board.arrangement?.kind === 'panel' && this.board.panel) return this.renderPanel();
    if (this.board.arrangement?.kind === 'grid') return this.renderFlowGrid();
    // while sizing a hidden section stands there faded, as while editing
    const { left, right } = shownColumns(this.board, this.editing, (id) => !this.shownSizing && this.ctx.smart?.sectionHidden(id) === true);
    if (left.length + right.length === 0) return this.renderEmptyBoard();
    return html`<div class="cols" @tile-menu=${(e: CustomEvent<{ tileId: string }>) => this.onTileMenu(e)}
      @tile-resize=${(e: CustomEvent<TileResizeDetail>) => this.onTileResize(e)}
      @section-action=${(e: CustomEvent<{ sectionId: string; action: SectionAction }>) => this.onSectionAction(e)}>${this.renderColumn('left', left)}${this.renderColumn('right', right)}</div>`;
  }

  override render() {
    const status = this.ctx.status();
    const devices = this.ctx.store.getDevices();
    const limits = this.ctx.smart ? limitNotes(this.ctx.smart.pastLimits(), Object.fromEntries(devices.map((device) => [device.id, device])), this.ctx.t) : [];
    const chips = headerChips({ devices, route: status.route, connecting: this.connecting, canControl: status.canControl, demo: status.demo, limits }, this.ctx.t);
    const editing = this.editing && this.phase === 'ready';
    const kiosk = status.kiosk === true;
    const widePage = this.board?.arrangement?.kind === 'grid' && this.board.arrangement.columns >= 3;
    const panelMode = this.isPanel && this.phase === 'ready' && this.emptyReason === 'none' && !this.isRooms;
    const hideHeader = panelMode && this.board?.panel?.hideHeader === true;
    const appClass = ['app', ...(kiosk ? ['kiosk'] : []), ...(widePage ? ['wide-page'] : []), ...(panelMode ? ['panel'] : [])].join(' ');
    return html`<div class=${appClass} part=${panelMode ? 'page panel' : 'page'} @dim=${(e: CustomEvent<DimDetail>) => this.onDim(e)} @keydown=${(e: KeyboardEvent) => this.onKey(e)}>
      ${this.phone ? html`<mh-nav-bar exportparts=${NAV_PARTS} ?own-css=${this.ownCss} ?canSize=${this.sizable} .t=${this.ctx.t} .boards=${this.boards} activeBoard=${this.isRooms ? ROOMS_ID : this.board?.id ?? ''} panel=${this.activePanel} ?kiosk=${kiosk}></mh-nav-bar>` : html`<mh-rail exportparts=${RAIL_PARTS} ?own-css=${this.ownCss} .t=${this.ctx.t} .boards=${this.boards} activeBoard=${this.isRooms ? ROOMS_ID : this.board?.id ?? ''} panel=${this.activePanel} ?editing=${editing} ?editBlocked=${this.phase !== 'ready' || this.isRooms} ?useOnly=${status.canArrange === false} ?kiosk=${kiosk} .pointEdit=${this.pointEdit}></mh-rail>`}
      <main tabindex="-1">
        ${this.renderBanner()}
        ${editing ? html`<mh-edit-bar .t=${this.ctx.t} boardName=${this.boardName} ?canUndo=${this.canUndo} ?firstTime=${this.firstTime} .menu=${this.boardMenu}
          @focusin=${() => { this.barFocused = true; }} @focusout=${() => { this.barFocused = false; }}></mh-edit-bar>` : nothing}
        ${this.shownSizing ? html`<mh-sizing-bar .t=${this.ctx.t} @focusin=${() => { this.sizingBarFocused = true; }} @focusout=${() => { this.sizingBarFocused = false; }}></mh-sizing-bar>` : nothing}
        ${hideHeader
          ? html`<h1 class="unseen">${this.boardName}</h1>${this.renderPanelAlarms(chips)}`
          : html`<mh-header exportparts=${HEADER_PARTS} .chips=${chips} .ctx=${this.ctx} ?phone=${this.phone} ?kiosk=${kiosk}></mh-header>`}
        ${this.renderNews()}
        ${this.renderNext()}
        ${this.room && this.phase === 'ready' ? html`<mh-room-head .ctx=${this.ctx} .room=${this.room} @back=${(e: Event) => { e.stopPropagation(); this.goingBack = true; this.goTo(ROOMS_ID); }}></mh-room-head>` : nothing}
        ${this.renderContent()}
        ${this.renderTileMenu()}
        <p class="unseen" aria-live="polite">${this.announcement}</p>
      </main>
    </div>${this.renderDim()}`;
  }
}

if (!customElements.get('mh-dashboard')) customElements.define('mh-dashboard', MhDashboard);

declare global {
  interface HTMLElementTagNameMap { 'mh-dashboard': MhDashboard }
}
