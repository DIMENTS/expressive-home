import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { canAlarm } from '../../dashboard/status';
import type { TileSpec } from '../../dashboard/types';
import type { Block, BoardView, PanelView } from '../../layout/board';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Style } from '../../theme/styles';
import type { Mode, ShownDensity } from '../../theme/types';
import type { UiContext } from '../app/context';
import { RUSTIG_STYLE } from '../apply-theme';
import { drawsPlan } from '../model/plan-view';
import { popupTiles, type PopupView } from '../model/popup-view';
import { HERO_PARTS, SECTION_PARTS, WINDOW_PARTS } from '../part-names';
import { FilledTexts, titleUse } from '../parts/filled-text';
import { letGoIn, PressIn } from '../parts/let-go';
import type { MhPopup } from '../parts/popup';
import { sharedStyles } from '../parts/shared-styles';
import { asRow, DimLayer, flowNote, fullPanel, headCount, headDeviceIds, measureSafeEdges, panelTile, RoomToLeave, safeEdges, safeEdgeStyles, setFull, shownTiles, withLiveCamera } from './board-parts';
import type { MhPlanSection } from './plan-section';
import { alarmStyles, placesOf, PopupAlarms } from './popup-alarms';
import { roomNow } from './room-card';
import type { TileHost } from './section';
import '../parts/popup';
import './hero';
import './section';

/** How long a window takes to leave the screen (duration-spatial). */
export const POPUP_CLOSE_MS = 500;
/** The tiles of so many windows that are not on the screen are kept for the next time. */
const KEPT = 2;
/** What goes on by itself in these stops only once they are gone, so they are made anew every time. */
const NOT_KEPT: readonly TileSpec['kind'][] = ['camera', 'widget'];

const NO_EDGES = { top: 0, right: 0, bottom: 0, left: 0 };

/** A floor plan with the labels on it: it is drawn again once it knows how large it can be. */
async function planDrawn(plan: MhPlanSection): Promise<void> {
  while (!(await plan.updateComplete));
  await plan.shadowRoot?.querySelector('mh-plan-alarms')?.updateComplete;
}

const idOf = (block: Block): string => (block.type === 'hero' ? block.id : block.section.id);

/** The one tile that fills the window; null for everything else. */
const tilePanel = ({ panel }: BoardView): PanelView | null => (panel && !panel.plan ? panel : null);

/** What stands in the window one below the other. A floor plan that is a whole dashboard is a section like any other here, as high as it is. */
const blocksOf = ({ left, panel }: BoardView): readonly Block[] => (panel?.plan ? [{ type: 'section', section: panel.plan }] : left);

/**
 * What is in the window over the page: a section, a whole dashboard or a room, with the sections and tiles of the page
 * itself. `view` is what is on top, or null when nothing is open; what was in it stays until the window left the
 * screen. The dimmer stands beside the window: the window has a movement of its own and would cut it off. It passes on
 * `close` and `back` of the window. The label of an alarm of something in it opens that device over it; of something else
 * it asks for that with `open-outside` { deviceId }.
 *
 * A dashboard that is over the whole screen on its page is a panel here: the window has a head and shows the alarms. Its
 * widget hears of the safe edges the window touches, and from the moment the window closes that nobody sees it.
 */
export class MhPopupScreen extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    view: { attribute: false },
    canBack: { type: Boolean },
    last: { type: Boolean },
    density: { type: String },
    sectionSeeds: { attribute: false },
    mode: { type: String },
    look: { attribute: false },
    baseSeed: { attribute: false },
    resting: { type: Boolean },
  };

  /** That of the page; in the window the cameras do not stand still. */
  declare ctx: UiContext;
  declare view: PopupView | null;
  /** It was opened from another one. */
  declare canBack: boolean;
  /** No other one can open over it: its collapsed sections stand whole. */
  declare last: boolean;
  declare density: ShownDensity;
  /** The own colours, by section id. */
  declare sectionSeeds: Record<string, string>;
  declare mode: Mode;
  /** The style and the colour of the dashboard under it. */
  declare look: Style;
  declare baseSeed: string;
  /** Nobody sees it under the rest screen: its floor plans stand still. */
  declare resting: boolean;
  /** What is drawn: what is open, or what was until the window left the screen. */
  private drawn: PopupView | null = null;
  /** Whether that has an arrow back, and whether it is the last there can be. */
  private arrow = false;
  private atEnd = false;
  /** The elements of its tiles, and those of the windows before, the last one last. */
  private tiles = new Map<string, TileHost>();
  private readonly kept = new Map<string, Map<string, TileHost>>();
  private leaving: ReturnType<typeof setTimeout> | null = null;
  /** What is drawn now is not kept, and gone at once when it closes. */
  private forget = false;
  /** There is nothing to see in it now. */
  private bare = false;
  private listening: (() => void)[] = [];
  private readonly press = new PressIn(this);
  private readonly alarms = new PopupAlarms(() => this.requestUpdate());
  /** The label of an alarm had the focus when this was drawn. */
  private onLabel = false;
  private readonly dimmer = new DimLayer(this);
  /** What is drawn is over the whole screen on its page. */
  private whole = false;
  /** On a phone the window is at the edge of the screen on three sides; elsewhere it stays away from every one of them. */
  private readonly leaves = new RoomToLeave(this, () => (this.whole ? { ring: 0, safe: this.density === 'phone' ? { ...measureSafeEdges(this.shadowRoot), top: 0 } : NO_EDGES, strip: 0, corner: null } : null),
    (insets) => { setFull(this.tiles.get(this.drawn?.board.panel?.tile?.id ?? ''), false, insets); });
  /** The widgets that hear when the window closes, or opens again while it leaves. */
  private readonly closings = new Set<() => void>();
  private aware: { of: UiContext; ctx: UiContext } | null = null;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.drawn?.section ? [titleUse(this.drawn.section, this.ctx)] : []) });

  constructor() {
    super();
    this.view = null;
    this.canBack = false;
    this.last = false;
    this.density = 'comfortable';
    this.sectionSeeds = {};
    this.mode = 'light';
    this.look = RUSTIG_STYLE;
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.resting = false;
    // what has the focus is not taken away; once the focus went it can be
    this.addEventListener('focusout', () => this.requestUpdate());
  }

  static override styles = [sharedStyles, safeEdgeStyles, css`
    :host { display: contents; }
    .stage { display: flex; flex-direction: column; height: var(--popup-panel-height); }
    .stage > * { flex: 1; min-height: 0; }
    ${alarmStyles}
    .empty { margin: 0; padding: var(--space-24) var(--space-12); text-align: center; color: var(--c-on-surface-variant); }
  `];

  /** Read by a screen reader in the window, as the page under it is not heard. */
  announce(text: string): void {
    this.popup?.announce(text);
  }

  /** The focus to the window, when what had it is gone from the screen. */
  focusContent(): void {
    this.popup?.focusPanel();
  }

  /** Throws every tile that is kept away, also of a window that is still leaving the screen, or that is about to close. */
  clear(): void {
    this.kept.clear();
    this.forget = this.drawn !== null;
    if (this.view === null && this.drawn) this.leave();
  }

  private get popup(): MhPopup | null {
    return this.shadowRoot?.querySelector('mh-popup') ?? null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    if (this.drawn) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
    this.alarms.rest();
    if (this.leaving !== null) this.leave();
  }

  private stopListening(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
  }

  private stopLeaving(): void {
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.leaving = null;
  }

  /** Follows the devices the line under the name says something of, every one that can raise an alarm, what is shown or hidden, and what joins or goes. */
  private listen(): void {
    this.stopListening();
    const { ctx, drawn } = this;
    if (!ctx || !drawn || !this.isConnected) return;
    const redraw = (): void => this.requestUpdate();
    this.listening.push(ctx.store.subscribeStructure(() => { this.listen(); redraw(); }), ...(ctx.smart ? [ctx.smart.subscribe(redraw)] : []));
    const ids = new Set([...(drawn.section ? headDeviceIds(drawn.section, ctx) : drawn.room?.deviceIds ?? []), ...ctx.store.getDevices().filter(canAlarm).map((device) => device.id)]);
    this.listening.push(...[...ids].map((id) => ctx.store.subscribeDevice(id, redraw)));
  }

  /** Puts the tiles of what is drawn away for the next time. */
  private putAway(): void {
    const { drawn, tiles, forget } = this;
    this.tiles = new Map();
    this.forget = false;
    if (!drawn || forget) return;
    for (const [id, tile] of tiles) if (NOT_KEPT.includes(tile.spec.kind)) tiles.delete(id);
    this.kept.delete(drawn.key);
    this.kept.set(drawn.key, tiles);
    for (const key of [...this.kept.keys()].slice(0, -KEPT)) this.kept.delete(key);
  }

  /** The window left the screen: nothing is drawn any more. */
  private leave(): void {
    this.stopLeaving();
    this.putAway();
    this.alarms.clear();
    this.drawn = null;
    this.listen();
    this.requestUpdate();
  }

  /** Something else is on top. */
  private draw(view: PopupView): void {
    this.stopLeaving();
    if (this.drawn?.key !== view.key) {
      this.putAway();
      this.alarms.clear();
      this.tiles = this.kept.get(view.key) ?? new Map();
      this.kept.delete(view.key);
      this.bare = false;
      // what changed while they were off the screen they did not hear
      for (const tile of this.tiles.values()) (tile as unknown as LitElement).requestUpdate();
    }
    this.drawn = view;
    const ids = new Set(popupTiles(view).map((spec) => spec.id));
    for (const id of [...this.tiles.keys()]) if (!ids.has(id)) this.tiles.delete(id);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('view')) {
      // what is held in it does nothing any more: its tiles and floor plans are there until it left the screen
      if (!this.view) {
        for (const tile of this.tiles.values()) tile.letGo();
        letGoIn(this.renderRoot);
      }
      if (this.drawn && this.drawn.key !== this.view?.key) this.press.letGo();
      if (this.view) this.draw(this.view);
      else if (this.forget) this.leave();
      else if (this.drawn && this.leaving === null) this.leaving = setTimeout(() => this.leave(), POPUP_CLOSE_MS);
    }
    if (this.view) {
      this.arrow = this.canBack;
      this.atEnd = this.last;
    }
    if (changed.has('view') || changed.has('ctx')) this.listen();
    const { drawn } = this;
    // what comes over the whole page (its corner, the kiosk app of a tablet) does not count in a window
    const view = fullPanel(drawn?.board.panel ?? null, this.ctx, { safe: this.ctx?.widgets?.safe?.() ?? false, editing: false, popup: true, fully: false, framesFully: 'no' });
    this.whole = !view.full && view.why === 'popup';
    // while it leaves nothing in it moves any more: a new alarm is in the header of the page
    if (this.view && drawn) this.alarms.follow(drawn, this.ctx);
    else this.alarms.rest();
    this.onLabel = this.alarmRow !== null && this.labelFocused();
    // with the focus in it, what has to go waits
    if (drawn) this.bare = this.nothingIn(drawn) && (this.bare || !this.focusInside());
    const { tileId } = this.dimmer;
    if (tileId !== null && (!this.view || changed.has('density') || !popupTiles(this.view).some((spec) => spec.id === tileId))) this.dimmer.end();
  }

  protected override updated(changed: PropertyValues<this>): void {
    const before = changed.get('view');
    if (changed.has('view') && !this.view !== !before) for (const tell of [...this.closings]) tell();
    const { popup, view } = this;
    if (!popup || !view) return;
    const row = this.alarmRow;
    if (row) this.alarms.toStart(row, this.labelFocused());
    // it went with its alarm
    if (this.onLabel && this.shadowRoot?.activeElement === null) popup.focusPanel();
    void this.lookAround();
    if (!before || before.key === view.key) return;
    // the window stayed, and something else is in it
    void popup.updateComplete.then(() => { if (this.view?.key === view.key) popup.focusStart(); });
  }

  /** Once everything in the window is drawn: which red tiles are in sight. */
  private async lookAround(): Promise<void> {
    const { drawn, popup } = this;
    await popup?.updateComplete;
    const sections = [...popup?.querySelectorAll('mh-section') ?? []];
    await Promise.all(sections.map((section) => section.updateComplete));
    const plans = sections.flatMap((section) => section.shadowRoot?.querySelector('mh-plan-section') ?? []);
    await Promise.all(plans.map(planDrawn));
    const scroller = popup?.scroller;
    if (scroller && this.view && this.drawn === drawn && this.isConnected) this.alarms.look(scroller, placesOf(this.tiles, plans));
  }

  /** The labels of the alarms, when there are any. */
  private get alarmRow(): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>('.alarms') ?? null;
  }

  /** Whether the focus is on the label of an alarm. */
  private labelFocused(): boolean {
    return this.shadowRoot?.activeElement?.localName === 'mh-chip';
  }

  /** Whether the focus is in what the window shows, and not on the window itself or on the label of an alarm. */
  private focusInside(): boolean {
    const active = this.shadowRoot?.activeElement ?? null;
    return active !== null && active !== this.popup && !this.labelFocused();
  }

  private nothingIn({ section, board }: PopupView): boolean {
    const { ctx } = this;
    // a floor plan without any tile still has its rooms to go to, also from its list; hidden tiles take it away here as they do on the page
    if (section) return shownTiles(section, ctx).length === 0 && !(section.tiles.length === 0 && drawsPlan(section, ctx, { list: false, sizing: false }));
    return !tilePanel(board) && blocksOf(board).every((block) => block.type === 'section' && ctx.smart?.sectionHidden(block.section.id) === true);
  }

  private get heading(): string {
    const { drawn } = this;
    return drawn?.section ? this.texts.fill(titleUse(drawn.section, this.ctx), drawn.name) : drawn?.name ?? '';
  }

  /** Where it is from and what goes on in it. What goes wrong in a room is an alarm, which is said in its own way. */
  private get sub(): string {
    const { ctx, drawn } = this;
    const facts = drawn?.section ? [drawn.under ?? '', headCount(drawn.section, ctx)]
      : drawn?.room ? [ctx.t('popup.room'), ...(roomNow(drawn.room, ctx)?.facts ?? []).filter((fact) => !fact.danger).map((fact) => fact.text)] : [];
    return facts.filter(Boolean).reduce((a, b) => (a ? ctx.t('tile.join', { a, b }) : b), '');
  }

  private renderBlock(block: Block, kind: PopupView['kind']) {
    const { mode, look, baseSeed, density } = this;
    const ctx = withLiveCamera(this.ctx);
    const seed = this.sectionSeeds[idOf(block)] ?? null;
    if (block.type === 'hero') {
      return html`<mh-hero exportparts=${HERO_PARTS} fixed .hero=${block.hero} sectionId=${block.id} density=${density} .chart=${this.drawn?.chart ?? null} .ctx=${ctx} .seed=${seed} mode=${mode} .look=${look} .baseSeed=${baseSeed}></mh-hero>`;
    }
    const { section } = block;
    return html`<mh-section exportparts=${SECTION_PARTS} fixed ?always=${kind === 'section'} ?folded=${!this.atEnd && asRow(section, ctx)} .section=${section} .tileStore=${this.tiles} .still=${this.resting} density=${density} note=${flowNote(shownTiles(section, ctx), ctx)}
      .ctx=${ctx} .seed=${seed} mode=${mode} .look=${look} .baseSeed=${baseSeed}></mh-section>`;
  }

  /** For a widget that is over the whole screen on its page: a window that leaves the screen is one nobody sees, as the page is under the rest screen of the app. */
  private closingAware(of: UiContext): UiContext {
    const { widgets } = of;
    if (!widgets) return of;
    if (this.aware?.of !== of) {
      this.aware = { of, ctx: { ...of, widgets: {
        ...widgets,
        resting: () => this.view === null || widgets.resting?.() === true,
        onResting: (listener) => {
          this.closings.add(listener);
          const stop = widgets.onResting?.(listener);
          return () => { this.closings.delete(listener); stop?.(); };
        },
      } } };
    }
    return this.aware.ctx;
  }

  private renderInside() {
    const { drawn, density, tiles, whole } = this;
    if (!drawn) return nothing;
    if (this.bare) return html`<p class="empty">${this.ctx.t('popup.empty')}</p>`;
    const panel = tilePanel(drawn.board);
    if (panel) {
      const ctx = withLiveCamera(this.ctx);
      return html`<div class="stage" @widget-leave=${whole ? () => this.popup?.focusClose() : nothing}>${panelTile({ panel, ctx: whole ? this.closingAware(ctx) : ctx, density, tiles, boards: [], editing: false, fresh: false, pick: null, full: false, insets: whole ? this.leaves.now : null, edge: whole && density === 'phone' })}</div>`;
    }
    // of another window nothing is the same, whatever it is called
    return repeat(blocksOf(drawn.board), (block) => `${drawn.key} ${idOf(block)}`, (block) => this.renderBlock(block, drawn.kind));
  }

  private renderDim() {
    const { tileId } = this.dimmer;
    if (tileId === null || !this.drawn) return nothing;
    const section = this.drawn.board.left.find((block) => block.type === 'section' && block.section.tiles.some((spec) => spec.id === tileId));
    return this.dimmer.render({ seed: (section && this.sectionSeeds[idOf(section)]) ?? null, mode: this.mode, look: this.look });
  }

  /** A menu in what is shown closes too; that is not the window. */
  private readonly onAsk = (event: Event): void => {
    if (event.target !== event.currentTarget) event.stopPropagation();
  };

  /** On a floor plan something else came into sight, or went out of it. */
  private readonly lookAgain = (): void => { if (this.view) void this.lookAround(); };

  private readonly openSection = (event: CustomEvent<{ sectionId: string }>): void => {
    event.stopPropagation();
    if (this.view) this.ctx.popups?.open({ boardId: this.view.board.id, sectionId: event.detail.sectionId });
  };

  private readonly openAlarm = (deviceId: string): void => {
    const inside = this.view !== null && popupTiles(this.view).some((spec) => 'deviceId' in spec && spec.deviceId === deviceId);
    if (inside) this.ctx.actions.openDevice(deviceId);
    else this.dispatchEvent(new CustomEvent('open-outside', { detail: { deviceId }, bubbles: true, composed: true }));
  };

  override render() {
    if (!this.ctx) return nothing;
    const { drawn } = this;
    // only while there is something in it: what own CSS draws can move, and a closed window has nothing to do
    const backdrop = drawn !== null && this.ctx.box?.free.popup === true;
    return html`<mh-popup exportparts=${backdrop ? WINDOW_PARTS : nothing} ?backdrop=${backdrop} ?flush=${this.whole} .t=${this.ctx.t} ?open=${this.view !== null} ?phone=${this.density === 'phone'} size=${drawn === null || drawn.kind === 'section' ? 'section' : 'board'} mode=${this.mode}
      heading=${this.heading} icon=${drawn?.icon ?? ''} sub=${this.sub} ?canBack=${this.arrow} @close=${this.onAsk} @back=${this.onAsk} @open-section=${this.openSection} @plan-sight=${this.lookAgain} @dim=${this.dimmer.onDim}>${drawn ? this.alarms.render(this.ctx.t, this.openAlarm) : nothing}${this.renderInside()}</mh-popup>${this.whole ? safeEdges : nothing}${this.renderDim()}`;
  }
}

if (!customElements.get('mh-popup-screen')) customElements.define('mh-popup-screen', MhPopupScreen);

declare global {
  interface HTMLElementTagNameMap { 'mh-popup-screen': MhPopupScreen }
}
