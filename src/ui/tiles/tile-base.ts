import { LitElement, css, html, nothing, type CSSResult, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import { isBusy } from '../../controls/doing';
import { mayBeFree, realStateOf } from '../../controls/real-state';
import type { DeviceTileSpec, TileCols, TileRows, TileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import { canPhoto } from '../../layout/photos';
import { effectiveCols, effectiveRows } from '../../layout/tiles';
import { ruleText } from '../../smart/describe';
import { belongsHere } from '../../smart/screens';
import { limitView } from '../../smart/limit-view';
import { tapText } from '../../smart/tap';
import { FREE_STATE } from '../../theme/css/parts';
import { wideRoom, type ShapeName } from '../../theme/shapes';
import type { ShownDensity } from '../../theme/types';
import type { StyleContext, UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import { TILE_ROW_NARROW_PX, TILE_ROW_PHONE_NARROW_PX, TILE_ROW_WIDE_NARROW_PX, TILE_SHAPE_ROW_PX } from '../breakpoints';
import { cutIcon, iconCutStyles } from '../icon-cut';
import { checkKey } from '../model/inside-check';
import { iconCut, saysReal, tileIcon, type TileIcon } from '../model/tile-icon';
import { phoneWide } from '../model/phone-tiles';
import { realStateView } from '../model/real-state-view';
import { snapTileSize, type SizeBounds } from '../model/resize';
import { pixels } from '../pixels';
import { tileView, type Busy, type TileState, type TileView } from '../model/tile-view';
import { watchPlay } from '../own-play';
import { brokenWords, controlsIn, controlsNamed, liesOver, linesUnder, measureControls, measureShape, measureTexts, reachesUp, sticksOut, unfinished, widthsOf, type Lettered } from '../parts/inside-measure';
import { InsideWatch, sectionOf } from '../parts/inside-watch';
import { letGoIn } from '../parts/let-go';
import { outerLayerStyles } from '../parts/outer-layer';
import { NameFit } from '../parts/name-fit';
import { conditionsNow, hearConditions } from '../parts/own-conditions';
import { safeLetters, sharedStyles } from '../parts/shared-styles';
import { TilePress } from '../parts/tile-press';
import '../parts/icon';
import { SLIDER_PARTS, tileStatePart } from '../part-names';
import { keepTheme } from './keep-theme';
import { TemplateTile, templateTileStyles } from './template-tile';
import { WidgetDrawn } from './widget-drawn';

export type { FlowTapDetail, TileMenuDetail } from '../parts/tile-press';

/** Why the width of a tile on a phone cannot change: three values, alone in its section, a second row, a flow. */
export type SizeLock = 'multi' | 'alone' | 'rows' | 'flow';

/** A tile asks for its other width on a phone. */
export interface TileSizeDetail { tileId: string; wide: boolean; lock: SizeLock | null; name: string }

/** A tile asks its section for the current grid geometry during a resize drag or step. */
export interface TileResizeMeasureDetail {
  reply(measured: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 }): void;
}

/**
 * A tile reports a finished corner resize drag or keyboard resize step: the size it now shows, and `keepRows` when
 * the height was left as it was without ever being chosen, so the rows the tile asks for itself stay unchosen.
 */
export interface TileResizeDetail { tileId: string; cols: TileCols; rows: TileRows; keepRows?: true }

/**
 * What every tile shares: its spec, the context, the density, and the attributes `state`, `wide`,
 * `density`, `stale` (no route), `panel` and `editing` that the styles read. A tile listens to the store only while it is
 * on the page, and redraws at most once per store flush. It tells its section with `tile-shape` when it becomes
 * wider, narrower, hidden or shown: on a phone the section fills its gaps by that.
 */
export abstract class TileElement<S extends TileSpec = TileSpec> extends LitElement {
  static override properties: PropertyDeclarations = {
    spec: { attribute: false },
    ctx: { attribute: false },
    density: { type: String, reflect: true },
    state: { type: String, reflect: true },
    wide: { type: Boolean, reflect: true },
    panel: { type: Boolean, reflect: true },
    stale: { type: Boolean, reflect: true },
    editing: { type: Boolean, reflect: true },
    alone: { type: Boolean },
    sizing: { type: Boolean, reflect: true },
    concealed: { type: Boolean, reflect: true },
    leaving: { type: Boolean, reflect: true },
    resizePreview: { state: true },
  };

  declare spec: S;
  declare ctx: UiContext;
  declare density: ShownDensity;
  declare state: TileState;
  declare wide: boolean;
  /** Fills the available space in panel view without resize handles or size attributes. */
  declare panel: boolean;
  declare stale: boolean;
  /** In the edit mode: a tap opens the tile's menu and switches nothing. */
  declare editing: boolean;
  /** It is arranged for a small panel on the wall, whatever screen that happens on. */
  onWall = false;
  /** The only tile its section shows: on a phone it takes the whole width. */
  declare alone: boolean;
  /**
   * "Tegels breder of smaller" on a phone, always with `editing`: a tap asks for the other width with `tile-size` and
   * does nothing else; there is nothing to drag.
   */
  declare sizing: boolean;
  /** Hidden by its conditions now, and shown faded because the dashboard is being arranged. */
  declare concealed: boolean;
  /** On its way out: a short fade before it is hidden. */
  declare leaving: boolean;
  protected declare resizePreview: { cols: TileCols; rows: TileRows } | null;
  /** Hidden by its conditions; a kind of tile that hides itself for its own reasons adds them to it. */
  protected byRules = false;
  /** The fade before a tile goes has ended. */
  private faded = false;
  private listening: (() => void)[] = [];
  /** What the section last heard: wide, and hidden. */
  private shape = '';
  private widthWatch: ResizeObserver | null = null;
  private watchedWidth: number | null = null;
  private widthFrame = 0;
  private stopResize: (() => void) | null = null;
  private restoreFaceFocus = false;

  constructor() {
    super();
    this.density = 'comfortable';
    this.state = 'neutral';
    this.wide = false;
    this.panel = false;
    this.stale = false;
    this.editing = false;
    this.alone = false;
    this.sizing = false;
    this.concealed = false;
    this.leaving = false;
    this.resizePreview = null;
    // a tile that has to go waits while it has the focus, and goes when the focus does
    this.addEventListener('focusout', () => { if (this.spec && this.ctx?.smart?.tile(this.spec.id)?.hidden) this.requestUpdate(); });
  }

  /** The window it is in closes: what is held on it now does nothing any more. */
  letGo(): void {
    if (this.shadowRoot) letGoIn(this.shadowRoot);
  }

  /** The store keys this tile listens to; a device tile listens to its device. */
  protected abstract deviceIds(): string[];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    // what changed while it was not on the page it did not hear, and what it watches while it is drawn begins there
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
    this.stopWatchingLayout();
    this.stopResize?.();
    this.stopResize = null;
  }

  private listen(): void {
    this.stopListening();
    if (!this.ctx || !this.spec || !this.isConnected) return;
    const redraw = () => this.requestUpdate();
    this.listening = [
      // a tile that follows every device follows one that joins as well
      this.ctx.store.subscribeStructure(() => { if (this.deviceIds().join('\n') !== this.listenedIds) this.listenToDevices(); redraw(); }),
      ...(this.ctx.smart ? [this.ctx.smart.subscribe(redraw)] : []),
    ];
    this.listenToDevices();
  }

  /** The devices listened to now, and how to stop. */
  private listenedIds = '';
  private listeningToDevices: (() => void)[] = [];

  private listenToDevices(): void {
    for (const stop of this.listeningToDevices) stop();
    const ids = this.deviceIds();
    this.listenedIds = ids.join('\n');
    this.listeningToDevices = ids.map((id) => this.ctx.store.subscribeDevice(id, () => this.requestUpdate()));
  }

  /** Whether the focus is in this tile. */
  private get focused(): boolean {
    return this.shadowRoot?.activeElement != null || document.activeElement === this;
  }

  /**
   * Whether the tile is hidden by its conditions now: at once when it is first drawn, after a short fade when it was
   * shown (without one with less motion), never while it has the focus. While editing it stays, faded.
   */
  private hiddenByRules(): boolean {
    const away = this.away();
    const stays = this.editing || this.onWall;
    this.concealed = away && stays;
    if (!away || stays || (this.focused && !this.hidden)) {
      this.leaving = false;
      this.faded = false;
      return false;
    }
    if (!this.hasUpdated || this.hidden || this.faded || reducedMotion()) {
      this.leaving = false;
      return true;
    }
    this.leaving = true;
    return false;
  }

  /** Whether it does not belong on the screen it is shown for: the one it is on, or the wall it is arranged for. */
  private elsewhere(): boolean {
    return this.onWall ? !belongsHere(this.spec.screens, 'wall') : this.ctx.smart?.tile(this.spec.id)?.elsewhere === true;
  }

  private away(): boolean {
    const now = this.ctx?.smart?.tile(this.spec.id);
    return this.onWall ? this.elsewhere() || (now?.hidden === true && !now.elsewhere) : now?.hidden === true;
  }

  /** "Nu verborgen" and why, for the state line of a hidden tile while editing; first of all that it does not belong on this screen. */
  protected concealedText(): string {
    const { t } = this.ctx;
    if (this.elsewhere()) return t('screens.notHere');
    const [first] = this.spec.show ?? [];
    const devices = Object.fromEntries(this.ctx.store.getDevices().map((device) => [device.id, device]));
    const own = 'deviceId' in this.spec ? this.spec.deviceId : null;
    return first ? t('tile.join', { a: t('smart.hiddenNow'), b: ruleText(first, t, devices, this.ctx.names?.() ?? {}, own) }) : t('smart.hiddenNow');
  }

  protected renderConcealed(part: string | typeof nothing = 'tile-state'): TemplateResult {
    return html`<span class="state concealed" part=${part}><mh-icon name="visibility_off"></mh-icon><span>${this.concealedText()}</span></span>`;
  }

  /** Reports that the menu of this tile is asked for; while sizing, that its other width is. */
  protected openMenu(): void {
    if (this.sizing) {
      const detail: TileSizeDetail = { tileId: this.spec.id, wide: this.wide, lock: this.sizeLock(), name: this.shownName() };
      this.dispatchEvent(new CustomEvent('tile-size', { detail, bubbles: true, composed: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId: this.spec.id }, bubbles: true, composed: true }));
  }

  /** The name this tile shows. */
  protected abstract shownName(): string;

  /** Whether the widget has a second row: then it is wide on a phone, whatever its width there. */
  protected hasSecondRow(): boolean {
    return false;
  }

  /** Why the width of this tile on a phone cannot change, or null when it can. */
  private sizeLock(): SizeLock | null {
    if (this.spec.kind === 'multi') return 'multi';
    if (this.alone) return 'alone';
    if (this.hasSecondRow()) return 'rows';
    return this.spec.kind === 'flow' ? 'flow' : null;
  }

  /** What a screen reader hears of the one button of the tile while editing: what a tap does, and that it is hidden now. */
  protected editLabel(name: string): string {
    const label = this.editAction(name);
    return this.concealed ? `${label}, ${this.concealedText()}` : label;
  }

  private editAction(name: string): string {
    const { t } = this.ctx;
    if (!this.sizing) return t('edit.tile.open', { name });
    if (this.sizeLock() !== null) return t(this.wide ? 'sizing.isWide' : 'sizing.isSingle', { name });
    return t(this.wide ? 'sizing.makeSingle' : 'sizing.makeWide', { name });
  }

  // ----- an inside that somebody else draws -----

  /** Whether own CSS, or a theme that cuts its tiles to a shape, draws the inside of this kind of tile, and of this one with this device it may. */
  protected mayDraw(device?: Device): boolean {
    const free = this.ctx.box?.free.tile;
    return free !== undefined && (free === 'all' || free.includes(this.spec.kind)) && mayBeFree(this.spec, device);
  }

  /** What the theme cuts this tile to; only while it is drawn from the inside. */
  protected get cut(): StyleContext['shape'] {
    return null;
  }

  /** Hands the styles the room there is in that shape, and takes away what they had of one that is no longer there. */
  protected handRoom(all: Readonly<Record<string, string>>): void {
    for (const of of ROOM) {
      if (of in all) this.style.setProperty(of, all[of]!);
      else this.style.removeProperty(of);
    }
  }

  /**
   * Own CSS that cuts the ground of a tile goes before the shape of the theme. For an ordinary shape it does by itself; a
   * drawing is a mask, which would count as well as that, so then it is left out.
   */
  protected watchOwnCut(): void {
    const ground = this.ctx?.box?.version && this.cut?.mask ? this.shadowRoot!.querySelector('.inside > .backdrop') : null;
    const clip = ground ? getComputedStyle(ground).clipPath : '';
    this.toggleAttribute('own-cut', clip !== '' && clip !== 'none');
  }

  /** Puts the focus on the part of the tile that can be operated. */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('.face, button')?.focus(options);
  }

  private stopListening(): void {
    for (const stop of [...this.listening, ...this.listeningToDevices]) stop();
    this.listening = [];
    this.listeningToDevices = [];
    this.listenedIds = '';
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('spec') || changed.has('ctx')) this.listen();
    this.toggleAttribute('boxes', this.ctx?.box?.boxes === true);
    const activeResizeAllowed = this.editing && !this.sizing && !this.panel && this.density !== 'phone' && this.spec?.kind !== 'flow';
    if (!activeResizeAllowed) {
      this.stopResize?.();
      this.restoreFaceFocus = false;
    }
    if (this.spec) {
      if (this.panel) this.wide = true;
      else if (this.density === 'phone') this.wide = phoneWide(this.spec, this.alone);
      else if (this.resizePreview) this.wide = this.resizePreview.cols >= 2;
      else this.wide = this.spec.kind === 'flow'
        ? (this.spec.cols !== undefined && this.spec.cols >= 2)
        : effectiveCols(this.spec.kind, this.spec.size, this.spec.cols) >= 2;
      this.syncSizeAttributes();
    }
    if (this.ctx) this.stale = this.ctx.status().route === null;
    if (this.spec) {
      this.byRules = this.hiddenByRules();
      this.hidden = this.byRules;
    }
  }

  protected syncSizeAttributes(): void {
    if (!this.spec) return;
    if (this.panel) {
      this.removeAttribute('data-cols');
      this.removeAttribute('data-rows');
      return;
    }
    if (this.resizePreview !== null) {
      this.dataset['cols'] = String(this.resizePreview.cols);
      if (this.resizePreview.rows > 1) this.dataset['rows'] = String(this.resizePreview.rows);
      else this.removeAttribute('data-rows');
      return;
    }
    if (this.density === 'phone' || this.spec.cols === undefined) this.removeAttribute('data-cols');
    else this.dataset['cols'] = String(this.spec.cols);
    const allowRows = this.density !== 'phone' || this.spec.kind === 'widget' || this.spec.kind === 'camera';
    if (allowRows && (this.spec.rows === 2 || this.spec.rows === 3)) this.dataset['rows'] = String(this.spec.rows);
    else this.removeAttribute('data-rows');
  }

  protected currentCols(): TileCols {
    return this.resizePreview?.cols ?? effectiveCols(this.spec.kind, this.spec.size, this.spec.cols);
  }

  protected currentRows(): TileRows {
    return this.resizePreview?.rows ?? effectiveRows(this.spec.rows);
  }

  /** The fewest and the most columns and rows this tile can have. */
  protected sizeBounds(): SizeBounds {
    return { cols: [this.spec.kind === 'multi' ? 2 : 1, 4], rows: [1, 3] };
  }

  protected get canResize(): boolean {
    return this.editing && !this.sizing && !this.panel && this.density !== 'phone' && this.spec?.kind !== 'flow'
      && (this.density === 'comfortable' || this.resizePreview !== null || this.currentRows() >= 2);
  }

  protected renderResizeHandle(): TemplateResult | typeof nothing {
    if (!this.canResize) return nothing;
    const badge = this.resizePreview === null ? nothing
      : html`<span class="resize-badge" aria-hidden="true">${this.resizePreview.cols} × ${this.resizePreview.rows}</span>`;
    return html`${badge}<button class="resize hit" data-resize type="button"
      aria-label=${this.ctx.t('edit.tile.resizeLabel', { name: this.shownName(), cols: this.currentCols(), rows: this.currentRows() })}
      @pointerdown=${(event: PointerEvent) => this.startResize(event)}
      @click=${(event: Event) => { event.stopPropagation(); event.preventDefault(); }}
      @keydown=${(event: KeyboardEvent) => this.onResizeKey(event)}><span class="corner" aria-hidden="true"></span></button>`;
  }

  private measureGrid(): { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 } {
    let measured: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 } | undefined;
    this.dispatchEvent(new CustomEvent<TileResizeMeasureDetail>('tile-resize-measure', {
      detail: { reply: (result) => { measured = result; } },
      bubbles: true,
      composed: true,
    }));
    if (measured) return measured;
    const rect = this.getBoundingClientRect();
    return { colWidth: rect.width || 120, rowHeight: rect.height || 112, gap: 10, maxCols: 4 };
  }

  /** What a new size of this tile keeps to, whether by a drag or by a key. */
  private resizeLimits(startRows: TileRows) {
    const { cols: [minCols, mostCols], rows: [minRows, maxRows] } = this.sizeBounds();
    return { minCols, mostCols, minRows, maxRows, allowRows: this.spec.kind !== 'flow', ownRows: this.asksRows(startRows) };
  }

  /** More rows than were ever chosen are rows the tile asks for itself. */
  private asksRows(rows: TileRows): boolean {
    return rows > 1 && this.spec.rows === undefined;
  }

  private startResize(event: PointerEvent): void {
    if (!this.canResize || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.stopPropagation();
    event.preventDefault();
    this.stopResize?.();
    const measured = this.measureGrid();
    const startCols = this.currentCols();
    const startRows = this.currentRows();
    const limits = this.resizeLimits(startRows);
    const startX = event.clientX;
    const startY = event.clientY;
    const { pointerId } = event;
    this.resizePreview = { cols: startCols, rows: startRows };
    let disarmTimer: ReturnType<typeof setTimeout> | null = null;
    let armed = true;

    const endDrag = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      this.resizePreview = null;
    };

    const disarm = (): void => {
      if (!armed) return;
      armed = false;
      if (disarmTimer !== null) {
        clearTimeout(disarmTimer);
        disarmTimer = null;
      }
      endDrag();
      window.removeEventListener('pointerup', onEscapeRelease);
      window.removeEventListener('pointercancel', onEscapeRelease);
      window.removeEventListener('pointerdown', disarm, true);
      window.removeEventListener('click', swallowClick, true);
      if (this.stopResize === disarm) this.stopResize = null;
    };

    const swallowClick = (click: Event): void => {
      if (!click.composedPath().includes(this)) return;
      click.preventDefault();
      click.stopImmediatePropagation();
      disarm();
    };

    const scheduleDisarm = (): void => {
      if (disarmTimer !== null) clearTimeout(disarmTimer);
      disarmTimer = setTimeout(disarm, 0);
    };

    const onEscapeRelease = (releaseEvent: PointerEvent): void => {
      if (releaseEvent.pointerId !== pointerId) return;
      window.removeEventListener('pointerup', onEscapeRelease);
      window.removeEventListener('pointercancel', onEscapeRelease);
      scheduleDisarm();
    };

    const onMove = (moveEvent: PointerEvent): void => {
      if (moveEvent.pointerId !== pointerId) return;
      const next = snapTileSize({
        startCols, startRows,
        dx: moveEvent.clientX - startX,
        dy: moveEvent.clientY - startY,
        colWidth: measured.colWidth,
        rowHeight: measured.rowHeight,
        gap: measured.gap,
        maxCols: measured.maxCols,
        ...limits,
      });
      if (next.cols !== this.resizePreview?.cols || next.rows !== this.resizePreview?.rows) {
        this.resizePreview = next;
      }
    };

    const onUp = (upEvent: PointerEvent): void => {
      if (upEvent.pointerId !== pointerId) return;
      const final = this.resizePreview;
      endDrag();
      scheduleDisarm();
      if (final && (final.cols !== startCols || final.rows !== startRows)) this.emitResize(final.cols, final.rows, startRows);
    };

    const onCancel = (cancelEvent: PointerEvent): void => {
      if (cancelEvent.pointerId !== pointerId) return;
      endDrag();
      scheduleDisarm();
    };

    const onKey = (keyEvent: KeyboardEvent): void => {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      endDrag();
      window.addEventListener('pointerup', onEscapeRelease);
      window.addEventListener('pointercancel', onEscapeRelease);
      window.addEventListener('pointerdown', disarm, true);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', swallowClick, true);
    this.stopResize = disarm;
  }

  private onResizeKey(event: KeyboardEvent): void {
    const dCols = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const dRows = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (dCols === 0 && dRows === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const measured = this.measureGrid();
    const startCols = this.currentCols();
    const startRows = this.currentRows();
    // a key is a drag of one step: one pixel in a grid of one pixel
    const { cols, rows } = snapTileSize({
      startCols, startRows, dx: dCols, dy: dRows, colWidth: 1, rowHeight: 1, gap: 0, maxCols: measured.maxCols, ...this.resizeLimits(startRows),
    });
    if (cols === startCols && rows === startRows) return;
    if (this.density === 'compact' && rows === 1) this.restoreFaceFocus = true;
    this.emitResize(cols, rows, startRows);
  }

  private emitResize(cols: TileCols, rows: TileRows, startRows: TileRows): void {
    const keep = rows === startRows && this.asksRows(startRows);
    const detail: TileResizeDetail = keep ? { tileId: this.spec.id, cols, rows, keepRows: true } : { tileId: this.spec.id, cols, rows };
    this.dispatchEvent(new CustomEvent<TileResizeDetail>('tile-resize', { detail, bubbles: true, composed: true }));
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (changed.has('leaving') && this.leaving) void this.fadeOut();
    if (this.restoreFaceFocus && !this.canResize) {
      this.restoreFaceFocus = false;
      this.shadowRoot?.querySelector<HTMLElement>('.face, .own')?.focus();
    }
    const shape = `${this.wide} ${this.hidden} ${this.hasAttribute('data-rows')}`;
    if (shape === this.shape) return;
    this.shape = shape;
    this.dispatchEvent(new CustomEvent('tile-shape', { bubbles: true }));
  }

  /** The tile has another width, or the page other letters: what was made to fit is tried whole again, at the redraw that follows. */
  protected layoutChanged(): void {}

  /**
   * Watches the width of the tile and the letters of the page, which can come in after the first drawing or change with
   * the theme: either way it redraws in the next frame, never while the browser measures.
   */
  protected watchLayout(): void {
    if (!this.isConnected || this.widthWatch || typeof ResizeObserver === 'undefined') return;
    this.widthWatch = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? null;
      if (width === this.watchedWidth) return;
      this.watchedWidth = width;
      this.layoutAgain();
    });
    this.widthWatch.observe(this);
    this.ownerDocument.fonts?.addEventListener('loadingdone', this.layoutAgain);
  }

  protected readonly layoutAgain = (): void => {
    if (this.widthFrame !== 0) return;
    this.widthFrame = requestAnimationFrame(() => {
      this.widthFrame = 0;
      this.layoutChanged();
      this.requestUpdate();
    });
  };

  private stopWatchingLayout(): void {
    this.widthWatch?.disconnect();
    this.widthWatch = null;
    this.watchedWidth = null;
    this.ownerDocument.fonts?.removeEventListener('loadingdone', this.layoutAgain);
    if (this.widthFrame !== 0) cancelAnimationFrame(this.widthFrame);
    this.widthFrame = 0;
  }

  /** Hidden once the fade has run; at once when there is none to wait for. */
  private async fadeOut(): Promise<void> {
    const running = typeof this.getAnimations === 'function' ? this.getAnimations() : [];
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
    if (!this.leaving) return;
    this.faded = true;
    this.requestUpdate();
  }

  static override styles: CSSResultGroup = [sharedStyles, css`
    :host { display: block; min-width: 0; }
    :host([wide]) { grid-column: span 2; }
    :host([data-rows="2"]) { grid-row: span 2; }
    :host([data-rows="3"]) { grid-row: span 3; }
    :host([panel]) { flex: 1; display: flex; flex-direction: column; min-height: 0; height: 100%; }
    :host([hidden]) { display: none; }
    :host([leaving]) { animation: tile-leave var(--motion-effects) forwards; }
    :host([concealed]) { opacity: var(--photo-stale-opacity, var(--state-stale)); }
    .concealed {
      display: flex; align-items: center; gap: var(--space-4); min-width: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line);
      font-weight: var(--weight-regular); --icon-size: var(--icon-xs);
    }
    .concealed span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .resize {
      all: unset; box-sizing: border-box; position: absolute; right: 0; bottom: 0;
      width: var(--target-min); height: var(--target-min); z-index: var(--layer-tile-resize);
      cursor: nwse-resize; touch-action: none; display: flex; align-items: flex-end; justify-content: flex-end;
      padding: var(--resize-handle-inset); border-radius: var(--tile-radius); color: var(--edit-handle-fg);
    }
    .resize .corner {
      display: block; width: var(--resize-handle-size); height: var(--resize-handle-size);
      border-right: var(--resize-handle-stroke) solid currentColor;
      border-bottom: var(--resize-handle-stroke) solid currentColor;
      border-bottom-right-radius: var(--shape-xs);
    }
    .resize:hover, .resize:active { color: var(--c-primary); }
    .resize:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-offset) * -1); }
    .resize-badge {
      position: absolute; right: var(--space-8); bottom: var(--space-8); z-index: var(--layer-tile-resize);
      pointer-events: none; padding: var(--resize-badge-pad); border-radius: var(--shape-full);
      background: var(--c-inverse-surface); color: var(--c-inverse-on-surface);
      font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); font-variant-numeric: tabular-nums;
    }
    @keyframes tile-leave { to { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      :host([leaving]) { animation: none; }
    }
  `];
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const LOW_BATTERY = html`<mh-icon class="warn" name="battery_alert" filled></mh-icon>`;

/** A row with a button for a menu, that has less room beside that than `under`: its icon is smaller, or little of its name would be left. What is on it to touch keeps its size. */
const narrowRow = (under: number, sizes: CSSResult): CSSResult => css`
  @container (width < ${under}px) {
    :host([gestures]${sizes}) .tile > :is(.face, .keep, .inside, .layer) { --tile-icon-box: var(--icon-l); }
    :host([gestures]${sizes}) .icon { --icon-size: var(--icon-xs); }
    :host([gestures]${sizes}) .stands { --_gap: var(--space-6); }
    :host([gestures]${sizes}) .head { gap: var(--space-6); }
  }
`;

/** The styles every device tile shares, in both densities. */
export const deviceTileStyles = css`
  .tile {
    --_bg: var(--_stale-bg, var(--tile-bg)); --_fg: var(--tile-fg); --_state: var(--tile-state-fg);
    /* over a photo its buttons stand on its own ground once more, so that their words read better than those beside them; elsewhere this is no value */
    --_control: color-mix(in srgb, var(--_bg) var(--photo-control-ground), transparent);
    position: relative; display: flex; flex-direction: column; gap: var(--space-10); min-width: 0; height: 100%;
    min-height: var(--tile-height); padding: var(--tile-pad); border-radius: var(--tile-radius);
    background: var(--_bg); color: var(--_fg); -webkit-user-select: none; user-select: none; text-align: left; cursor: pointer;
    box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline);
    transition: background-color var(--motion-effects), color var(--motion-effects), opacity var(--motion-effects),
      border-radius var(--motion-spatial), transform var(--motion-spatial);
  }
  :host([state="on"]) .tile {
    --_bg: var(--_stale-on-bg, var(--tile-on-bg)); --_fg: var(--tile-on-fg); --_state: var(--tile-on-fg);
    --slider-fill: var(--tile-on-slider-fill); --slider-track: var(--tile-on-slider-track);
    box-shadow: inset 0 0 0 var(--photo-on-edge-width) var(--photo-on-edge), inset 0 0 0 var(--tile-outline-width) var(--tile-outline);
  }
  :host([state="danger"]) .tile { --_bg: var(--tile-alert-bg); --_fg: var(--tile-alert-fg); --_state: var(--tile-alert-fg); }
  /* an alarm reads as an alarm whatever own CSS says: from inside, !important wins over ::part() from outside */
  :host([state="danger"]) .tile {
    background: var(--tile-alert-bg) !important; background-image: none !important; color: var(--tile-alert-fg) !important;
    text-shadow: none !important; box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline) !important; border: 0 none !important;
    padding: var(--tile-pad) !important;
    /* a transition wins over !important: the alarm keeps its own, never one that makes the old colour linger */
    transition: background-color var(--motion-effects), color var(--motion-effects), opacity var(--motion-effects), border-radius var(--motion-spatial), transform var(--motion-spatial) !important;
  }
  /* over a photo a pale or a red sky can shine through the tiles beside it: there a line tells them apart */
  :host([state="danger"]) .tile { outline: var(--photo-alert-edge-width) solid var(--photo-alert-edge); outline-offset: calc(var(--photo-alert-edge-width) * -1); }
  :host([state="danger"]) .tile:hover { background: color-mix(in srgb, var(--tile-alert-fg) var(--state-hover), var(--tile-alert-bg)) !important; }
  :host([state="danger"]) .tile::before, :host([state="danger"]) .tile::after { content: none !important; }
  :host([state="danger"]) .name, :host([state="danger"]) .state { color: var(--tile-alert-fg) !important; text-shadow: none !important; transition: none !important; }
  :host([state="danger"]) .name { font-size: var(--type-label-l-size) !important; }
  :host([state="danger"]) .state { font-size: var(--type-body-s-size) !important; }
  :host([state="warn"]) .tile { --_bg: var(--tile-warn-bg); --_fg: var(--tile-warn-fg); --_state: var(--tile-warn-fg); }
  /* attention too: own CSS shapes the rest of such a tile through ::part(warn), never its colours */
  :host([state="warn"]) .tile {
    background: var(--tile-warn-bg) !important; background-image: none !important; color: var(--tile-warn-fg) !important;
    text-shadow: none !important; box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline) !important; border: 0 none !important;
    padding: var(--tile-pad) !important;
    transition: background-color var(--motion-effects), color var(--motion-effects), opacity var(--motion-effects), border-radius var(--motion-spatial), transform var(--motion-spatial) !important;
  }
  :host([state="warn"]) .tile:hover { background: color-mix(in srgb, var(--tile-warn-fg) var(--state-hover), var(--tile-warn-bg)) !important; }
  :host([state="warn"]) .tile::before, :host([state="warn"]) .tile::after { content: none !important; }
  :host([state="warn"]) .name, :host([state="warn"]) .state { color: var(--tile-warn-fg) !important; text-shadow: none !important; transition: none !important; }
  /*
   * While the theme has letters out of a file: "open" could be drawn as "locked" in those. A tile in alarm is in letters of the
   * app altogether, and so are a real state, its large value, what asks for attention and what a camera sees.
   */
  :host([kept-letter][state="danger"]) :is(.tile, .tile *) { ${safeLetters} }
  :host([kept-letter="real"]) :is(.state, .value) { ${safeLetters} }
  :host([kept-letter][state="warn"]) .state { ${safeLetters} }
  :host([kept-letter]) .badge { ${safeLetters} }
  :host([state="unavailable"]) .tile { --_bg: var(--tile-unavailable-bg); }
  /* over a photo what fades would let more of that through: its ground lets less of it through then, and elsewhere these are no value */
  :host([stale]) .tile {
    --_stale-bg: color-mix(in srgb, var(--tile-bg) var(--photo-stale-part), var(--c-surface-container-lowest)); --_stale-on-bg: color-mix(in srgb, var(--tile-on-bg) var(--photo-stale-part), var(--c-surface-container-lowest));
    opacity: var(--photo-stale-opacity, var(--state-stale)); cursor: default;
  }
  .tile:hover { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }
  .tile:active:not(:has(mh-slider:active, .more:active, .controls:active, .laid:active)) { transform: scale(var(--press-scale)); border-radius: var(--tile-radius-pressed); }
  .tile:has(.face:focus-visible) { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  :host(:is([state="danger"], [state="warn"])) .tile:has(.face:focus-visible) { box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline), 0 0 0 var(--focus-offset) var(--photo-ring-bg) !important; }
  /* while own CSS is written: a line around every box it reaches, over what it sets itself, but not over the ring of the focus or that of a camera */
  :host([boxes]) .tile[part~="tile"]:not(.motion, .tamper, :has(.face:focus-visible)) { outline: var(--box-outline-width) dashed var(--box-outline-color) !important; }
  .face { display: flex; flex-direction: column; flex: 1; min-width: 0; outline: none; }
  :host([wide]) .face { flex: 0 0 auto; }

  .head { display: flex; flex-direction: column; justify-content: space-between; gap: var(--space-10); flex: 1; min-width: 0; }
  :host([wide]) .head { flex-direction: row; align-items: center; justify-content: flex-start; flex: 0 0 auto; }
  .icon {
    flex: none; width: var(--tile-icon-box); height: var(--tile-icon-box); display: grid; place-items: center;
    background: var(--tile-icon-bg); color: var(--tile-icon-fg); clip-path: var(--shape-icon-off);
    transition: background-color var(--motion-effects), color var(--motion-effects), clip-path var(--motion-spatial);
    --icon-size: var(--icon-l);
  }
  :host([state="on"]) .icon { background: var(--tile-icon-on-bg); color: var(--tile-icon-on-fg); clip-path: var(--shape-icon-on); }
  :host([state="danger"]) .icon {
    background: var(--tile-icon-alert-bg) !important; color: var(--tile-icon-alert-fg) !important; clip-path: var(--shape-cookie);
    box-shadow: none !important; border: 0 none !important;
    transition: background-color var(--motion-effects), color var(--motion-effects), clip-path var(--motion-spatial) !important;
  }
  :host([state="warn"]) .icon {
    background: var(--tile-icon-warn-bg) !important; color: var(--tile-icon-warn-fg) !important; clip-path: var(--shape-cookie);
    box-shadow: none !important; border: 0 none !important;
    transition: background-color var(--motion-effects), color var(--motion-effects), clip-path var(--motion-spatial) !important;
  }
  :host([state="unavailable"]) .icon {
    background: transparent; clip-path: none; border-radius: 50%; box-shadow: inset 0 0 0 var(--tile-unavailable-ring) var(--c-outline-variant);
  }
  :host([state="unavailable"]) .icon, :host([state="unavailable"]) .name { opacity: var(--tile-unavailable-opacity); }
  /* a photo of the device fills its place, whatever its own size, and is cut to that shape; out of reach it lies within the ring */
  .icon:has(> .picture) { grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  .picture { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; pointer-events: none; transition: filter var(--motion-effects); }
  :host([state="off"]) .picture { filter: brightness(var(--tile-picture-off)); }
  :host([state="unavailable"]) .picture { width: calc(100% - 2 * var(--tile-unavailable-ring)); height: calc(100% - 2 * var(--tile-unavailable-ring)); }
  .text { display: grid; gap: var(--space-2); min-width: 0; }
  .name {
    font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .state {
    display: flex; align-items: center; gap: var(--space-4); min-width: 0;
    font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--_state); white-space: nowrap;
  }
  .state span { overflow: hidden; text-overflow: ellipsis; }
  .warn { color: var(--tile-badge-fg); --icon-size: var(--icon-xs); }
  .limit, .stand { flex: none; --icon-size: var(--icon-xs); }

  .more {
    all: unset; box-sizing: border-box; position: absolute; top: var(--space-6); right: var(--space-6);
    width: var(--tile-more-size); height: var(--tile-more-size); display: grid; place-items: center;
    border-radius: var(--shape-full); color: var(--_state); cursor: pointer; opacity: 0;
    transition: opacity var(--motion-effects), background-color var(--motion-effects);
    --icon-size: var(--icon-m);
  }
  .grip { position: absolute; top: var(--space-8); right: var(--space-8); display: grid; color: var(--edit-handle-fg); --icon-size: var(--icon-m); touch-action: none; }
  :host([editing]) .tile { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); cursor: grab; }
  :host([editing]) .tile:has(.face:focus-visible) { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  :host([editing][panel]) .tile { cursor: default; }
  :host([editing][state="on"]) .grip, :host([editing][state="danger"]) .grip, :host([editing][state="warn"]) .grip,
  :host([editing][state="on"]) .resize, :host([editing][state="danger"]) .resize, :host([editing][state="warn"]) .resize { color: var(--_fg); }
  :host([editing]) mh-slider { pointer-events: none; }
  :host([editing]) .head { padding-right: calc(var(--icon-m) + var(--space-4)); }
  :host([editing][density="compact"]) .head { padding-right: 0; }
  :host([editing][density="compact"]) .tile { padding-right: calc(var(--icon-m) + var(--space-16)); }
  /* while sizing or in a panel there is no grip to keep room for */
  :host([sizing]) .head, :host([panel]) .head { padding-right: 0; }
  :host([density="compact"]) .grip { top: 50%; transform: translateY(-50%); }
  :host([density="compact"][data-rows]) .grip { top: var(--space-8); transform: none; }
  :host([data-rows]) .tile { justify-content: space-between; }
  :host([panel]) .tile { flex: 1; min-height: 0; justify-content: space-between; }
  .more:hover { background: color-mix(in srgb, currentColor var(--state-pressed), transparent); }
  .tile:hover .more, .more:focus-visible { opacity: 1; }
  .more:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }

  :host([density="compact"]) .tile { flex-direction: row; align-items: center; }
  :host([density="compact"]) .face { flex: 1 1 0; }
  :host([density="compact"][wide]) .face { flex: 0 0 var(--tile-wide-face-basis); }
  /* a wide tile with nothing beside its head: the head takes the whole width */
  :host([wide]) .tile:not(.light, .multi, .tank, :has(.controls)) .face { flex: 1 1 0; justify-content: center; }
  :host([density="compact"]) .head { flex-direction: row; align-items: center; justify-content: flex-start; flex: 1 1 0; }
  :host([density="compact"]) .icon { --icon-size: var(--icon-m); }
  :host([density="compact"]) .more { top: 50%; right: var(--space-4); transform: translateY(-50%); }

  /* a phone: a row of two, the icon beside the name */
  :host([density="phone"]) .tile { flex-direction: row; align-items: center; }
  :host([density="phone"]) .face { flex: 1 1 0; }
  :host([density="phone"]) .head { flex-direction: row; align-items: center; justify-content: flex-start; flex: 1 1 0; }
  :host([density="phone"]) .icon { --icon-size: var(--icon-m); }
  :host([density="phone"]) .text { gap: 0; }
  :host([density="phone"]) .name {
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); white-space: normal; overflow-wrap: anywhere; hyphens: auto;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  }
  :host([density="phone"]) .state { font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); white-space: normal; }
  :host([density="phone"]) .state span { overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  /* holding opens the window; only the keyboard still needs the button, and a finger must not hit it unseen */
  :host([density="phone"]) .more { top: 50%; right: var(--space-4); transform: translateY(-50%); pointer-events: none; }
  :host([density="phone"]) .more:focus-visible { pointer-events: auto; }
  :host([density="phone"]) .tile:hover .more:not(:focus-visible) { opacity: 0; }
  /* wide on a phone: the name and state above, the buttons and the slider below; the button stays off them */
  :host([density="phone"][wide]) .tile { flex-direction: column; align-items: stretch; }
  :host([density="phone"][wide]) .more { top: var(--space-6); right: var(--space-6); transform: none; }

  /*
   * A tile with holding or a double tap of its own: the button is always there, on a phone too and beside buttons, large enough
   * for a finger, and nothing runs under it. It is in the corner of a tile with its name at the top, and in the middle of a row.
   */
  :host([gestures]) .more { top: 0; right: 0; width: var(--target-min); height: var(--target-min); }
  :host([gestures][density]) .tile > .more.hit[aria-haspopup] { opacity: 1; pointer-events: auto; }
  :host([gestures][wide]) .head { padding-right: var(--tile-more-room); }
  :host([gestures][density="compact"]) .more, :host([gestures][density="phone"]:not([wide])) .more { top: 50%; right: 0; }
  :host([gestures][density="compact"]) .head, :host([gestures][density="phone"]:not([wide])) .head { padding-right: 0; }
  :host([gestures][density="compact"]) :is(.tile, .stands), :host([gestures][density="phone"]:not([wide])) :is(.tile, .stands) { padding-right: var(--tile-more-room) !important; }
  /* the buttons of a row are as wide as without it: what it takes, the name gives */
  :host([gestures][density="compact"][wide]) .tile:has(.controls) { --_gives: calc((var(--tile-more-room) - var(--space-12)) / 2); }
  :host([gestures][density="compact"][wide]) .tile:has(.controls) .face { flex-basis: calc(var(--tile-wide-face-basis) - var(--_gives)); }
  :host([gestures][density="compact"]) .tile, :host([gestures][density="phone"]:not([wide])) .tile { container-type: inline-size; }
  ${narrowRow(TILE_ROW_NARROW_PX, css`[density="compact"]:not([wide])`)}
  ${narrowRow(TILE_ROW_WIDE_NARROW_PX, css`[density="compact"][wide]`)}
  ${narrowRow(TILE_ROW_PHONE_NARROW_PX, css`[density="phone"]:not([wide])`)}
  :host([gestures~="double"]) .tile { touch-action: manipulation; }
  /* felt, while it waits for a second tap: as it looks under a finger */
  :host([gestures]) .tile.waiting { transform: scale(var(--press-scale)); border-radius: var(--tile-radius-pressed); }

  @media (prefers-reduced-motion: reduce) {
    :host([state="on"]) .icon { clip-path: var(--shape-icon-still); }
    :host([state="danger"]) .icon, :host([state="warn"]) .icon { clip-path: var(--shape-circle); }
  }
  ${iconCutStyles}
`;

/** A tile in a shape that is as high as it is wide, or nearly, with nothing to touch beside the tile itself. */
const STACKED = css`:host([density="comfortable"]:not([wide])) .tile.free.shaped:not(:has(> .place, > .inside > .bar))`;

/** The box of a tile whose inside is drawn by somebody else: under everything that inside, over it what is touched, and at the top what the dashboard says itself. */
export const freeBoxStyles = css`
  .tile.free { overflow: clip; contain: paint; isolation: isolate; container-type: inline-size; }
  .inside > .backdrop { position: absolute; inset: 0; }
  .inside > .backdrop, .inside > .trend { z-index: calc(var(--layer-box-inside) - 1); }
  .tile.free > .face.touch { position: absolute; inset: 0; z-index: var(--layer-box-hit); }
  .tile.free > .layer { position: absolute; inset: 0; z-index: var(--layer-box-top); border-radius: inherit; pointer-events: none; }
  /* what own CSS draws would lie over the ring of the tile itself */
  :host([editing]) .tile.free > .layer { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); }
  /* a device that does not answer: a veil over the inside, under what can still be touched and what is said of it */
  :host([state="unavailable"]) .tile.free > .face.touch { background: var(--box-veil-bg); border-radius: inherit; }
`;

/** The letters and the pills of what the dashboard says itself. */
export const saidStyles = css`
  /* what the dashboard says itself takes nothing over of what own CSS chose around it: other letters may be drawn as others */
  .tile.free .room,
  .tile.free > .layer {
    color: var(--c-on-surface); font-family: var(--font-family-safe); font-size: var(--box-state-size); line-height: var(--box-state-line);
    font-weight: var(--box-state-weight); font-style: normal; font-variant: normal; letter-spacing: normal; word-spacing: normal;
    text-transform: none; text-align: start; text-shadow: none;
  }
  :host([density="phone"]) .tile.free .room,
  :host([density="phone"]) .tile.free > .layer { font-size: var(--box-state-small-size); }
  .pill {
    display: flex; flex: none; align-items: center; gap: var(--box-state-gap); box-sizing: border-box; max-width: 100%; padding: var(--box-state-pad);
    border-radius: var(--box-state-radius); background: var(--box-state-bg); color: var(--box-state-fg); --icon-size: var(--box-state-icon);
  }
  /* as round as one line can be: no letter of a second one comes over a corner */
  @supports (max-height: 1lh) { .pill { border-radius: min(var(--box-state-radius), max(1lh, var(--box-state-icon)) / 2 + var(--box-state-bleed)); } }
  .pill.attention { background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
  .words { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

/** A name that own CSS writes too wide: in smaller letters, or in those of the dashboard. */
export const wholeNameStyles = css`
  .inside .name.smaller { font-size: var(--_letters) !important; }
  .inside .name.safe {
    --_line: var(--type-label-l-line); font: var(--weight-strong) var(--_letters) / var(--_line) var(--font-family-safe) !important;
    letter-spacing: normal !important; word-spacing: normal !important; text-transform: none !important;
  }
  :host([density="phone"]) .inside .name.safe { --_line: var(--type-label-m-line); }
`;

/** The ground of a tile that is cut to a shape. */
export const shapeStyles = css`
  /*
   * A theme can cut its tiles to a shape: that lies under all of the tile in its colours, and the box itself has none. What is
   * touched, the ring of the focus and what the dashboard says of attention go around the whole tile as they always do.
   */
  :host .tile.free.shaped { overflow: visible; contain: none; background: transparent; box-shadow: none; }
  :host([state="warn"]) .tile.free.shaped { background: transparent !important; box-shadow: none !important; }
  /* but for the one between it and the ring of the focus, on a photo */
  :host .tile.free.shaped:has(.face:focus-visible) { box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  :host([state="warn"]) .tile.free.shaped:has(.face:focus-visible) { box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg) !important; }
  .shaped > .inside { border-radius: 0; color: var(--_fg); }
  .shaped > .inside > .backdrop { background: var(--_bg); transition: background-color var(--motion-effects); }
  /* in a row a tank shows how full it is as the ground of the whole tile */
  :host([density="compact"]) .tank.shaped > .inside > .backdrop { background: linear-gradient(to right, var(--tank-compact-fill) calc(var(--_level) * 1%), var(--_bg) 0); }
  .shaped:hover > .inside > .backdrop { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }
  :host([state="unavailable"]) .tile.free.shaped > .face.touch { background: none; }
  :host([state="unavailable"]) .shaped > .face.touch::before { content: ""; position: absolute; inset: 0; background: var(--box-veil-bg); }
  .shaped > .inside > :is(.backdrop, .trend), :host([state="unavailable"]) .shaped > .face.touch::before { clip-path: var(--shape-tile, inset(0 round var(--tile-radius))); }
  /* a drawing of the house is no value of clip-path; own CSS that cuts the tile in another way goes before it */
  .masked > .inside > :is(.backdrop, .trend), :host([state="unavailable"]) .masked > .face.touch::before { clip-path: none; }
  :host(:not([own-cut])) .masked > .inside > .backdrop, .masked > .inside > .trend, :host([state="unavailable"]) .masked > .face.touch::before {
    -webkit-mask: var(--shape-tile-mask) center / 100% 100% no-repeat; mask: var(--shape-tile-mask) center / 100% 100% no-repeat;
  }
`;

/**
 * A tile whose inside own CSS draws: what it draws, then what is touched, then the controls, then what the dashboard says
 * itself, always in that order. Without further CSS all of it stands where the plain tile has it: the plain tile is still
 * there, unseen, to keep the size, and the controls lie where it has them. What is inside follows the same rules in a grid.
 */
export const freeTileStyles = css`
  ${freeBoxStyles}
  .tile.free > .more, .tile.free > .grip { z-index: var(--layer-box-controls); }
  .tile.free > .layer > .resize { pointer-events: auto; }
  /* what is touched of a small control may reach past a plain tile; what this one cuts off of that it gets back within it */
  :host([density="compact"]) .tile.free > .more::after { margin-left: calc(var(--space-2) * -1); }
  :host([density="phone"][wide]) .tile.free.light mh-slider { --_reach: var(--space-4); }
  /* what the dashboard says itself is whole, however round the box: there the inside is cut off to its corners instead */
  .tile.free.says { overflow: visible; contain: none; }
  .tile.free.says > .inside { border-radius: inherit; }

  .keep { visibility: hidden; }
  .tile.free > .keep { display: contents; }
  /*
   * The controls over their unseen copy: its place in the tile is theirs, until own CSS gives them another in the box. Only that
   * copy gives the tile its size: what holds the controls has none to tell, so nothing own CSS does to them makes the tile larger,
   * and what it pushes out of the box is found there. It is not positioned: where own CSS puts them counts from the tile.
   */
  .place { display: grid; flex: none; min-width: 0; }
  .place:has(.controls) { margin-top: auto; }
  :host([density="compact"]) .place { flex: 1 1 0; margin-top: 0; }
  .place > * { grid-area: 1 / 1; min-width: 0; }
  .place > .held { contain: size; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  .held > .over { min-width: 0; z-index: var(--layer-box-controls) !important; }

  .inside { padding: inherit; gap: inherit; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  /* the head: in the middle, at the top where something stands under it, and over the whole height where its icon and its text do */
  :is(.inside, .stands) > .head { align-self: center; }
  :host([density="comfortable"]:not([wide])) :is(.inside, .stands) > .head, :host([density="phone"][wide]) :is(.inside, .stands) > .head { align-self: stretch; }
  :host([density="comfortable"][wide]) .tile:is(.light, .multi, .tank, :has(.controls)) :is(.inside, .stands) > .head,
  :host([density="phone"][wide]) .tile:is(.multi, :has(.place)) :is(.inside, .stands) > .head { align-self: start; }
  :host([density="compact"][wide]) .tile:is(.light, .tank, :has(.controls)) .inside > .head { width: var(--tile-wide-face-basis); }
  :host([density="compact"][wide]) .tile:is(.light, .tank, :has(.controls)) .stands > .head { width: var(--box-state-face); }
  :host([gestures][density="compact"][wide]) .tile:has(.controls) .inside > .head { width: calc(var(--tile-wide-face-basis) - var(--_gives)); }
  :host([gestures][density="compact"][wide]) .tile:has(.controls) .stands > .head { width: calc(var(--box-state-face) - var(--_gives)); }

  ${saidStyles}
  .pill > .warn { --icon-size: var(--box-state-icon); }

  /* the second line of the plain tile: room for what the dashboard says there, and beside it what the tile says more, as many whole pieces as fit */
  .second { --_row: min(var(--space-4), var(--space-8)); display: flex; align-items: center; gap: var(--_row) var(--space-6); min-width: 0; }
  .text:not(:has(.value)) > .second { grid-column: 1 / -1; }
  /* one that needs more than that goes on over the space beside it */
  .second .pill { margin-block: calc(-1 * var(--box-state-bleed)); max-width: calc(100% + var(--space-8)); }
  /* but not where the button for a menu always is */
  :host([gestures]:is([density="compact"], [density="phone"]:not([wide]))) .second > .room { max-width: 100%; }
  :host([gestures]:is([density="compact"], [density="phone"]:not([wide]))) .second > .front { right: calc(-1 * var(--_right, 0px)); }
  .room { visibility: hidden !important; }
  .besides {
    min-width: 0; overflow: hidden; overflow-wrap: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1;
    font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--_state);
  }
  /* before the first piece: one that does not fit goes to the next line whole, which is not drawn */
  .besides > i { display: inline-block; }
  /* a value has no dots after it, which would take the end of a number for themselves; only a state in words ends in them, as on the plain tile */
  @supports (max-height: 1lh) { .besides:not(.in-words) { display: block; max-height: 1lh; } }
  :host([density="phone"]:not([wide])) .second { --_two: calc(2 * var(--box-state-line) * var(--box-state-small-size) + var(--_row)); flex-wrap: wrap; max-height: var(--_two); }
  :host([density="phone"]:not([wide])) .inside .second { overflow: clip; }
  :host([density="phone"]) .besides { font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
  :host([density="phone"]) .second .words { white-space: normal; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  /* the name above it is as high as the plain one, in whatever letters: what the dashboard says stands under that, and would lie over a line more */
  /* letters of own CSS can need fewer lines for it than that: it stands right over what the dashboard says then */
  :host([density="phone"]) .says > .inside .text > .name { min-height: var(--_name, 0); align-content: end; -webkit-box-pack: end; }
  :host([density="phone"]) .says > .inside.one-line .text > .name { display: block; white-space: nowrap; }
  /* letters of own CSS in which not all of a name fits are as much smaller as that takes; and where those would be too small, they are the ones of the dashboard */
  ${wholeNameStyles}
  /* under a value there is one line for it */
  :host([density="phone"]:not([wide])) .text:has(.value) > .second { flex-wrap: nowrap; }
  :host([density="phone"]) .text:has(.value) > .second .words { display: block; white-space: nowrap; }

  /*
   * The plain tile once more, unseen, for the place of that line. What it is spaced with has an end, for own CSS can set
   * those sizes too. It hangs from the bottom: when own CSS leaves the tile lower than its lines are together, this one, the
   * last, is still in it. From the start of the letters on, or as far from the edge as the theme says, but never out of the tile.
   */
  .stands {
    --_gap: min(var(--space-10), calc(1.25 * var(--space-8))); --_start: calc(var(--tile-icon-box) + var(--_gap));
    position: absolute; inset: auto 0 0; min-height: 100%; box-sizing: border-box; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: var(--tile-pad); visibility: hidden;
  }
  :host([density="comfortable"]:not([wide])) .stands { --_start: 0px; }
  /* in the middle of a row, whatever is in it: that may take the space above and below it as well, but for what the line sticks out of its own height */
  :host([density="compact"]) .stands, :host([density="phone"]:not([wide])) .tile:not(.tank) > .layer > .stands { padding-block: calc(2 * var(--box-state-bleed)); }
  /* a name with that line and a value under it is just as high as a small tile then */
  :host([density="phone"]:not([wide])) .tile:not(.tank) > .layer > .stands:has(.besides) { padding-block: calc(1.5 * var(--box-state-bleed)); }
  /*
   * The plain tile has a shorter word there, or none: its name and all that the dashboard says under it can then need more height
   * than it gives. They may come as close to its edges as in the middle of a row, but a tile that grows for them has some room around them too.
   */
  :host([density="phone"]:not([wide])) .tile.free.says {
    --_least: calc(var(--_lines, 0px) + 2 * var(--box-state-bleed));
    min-height: max(var(--tile-height), var(--_least) + clamp(0px, 1000 * (var(--_least) - var(--tile-height)), 4 * var(--box-state-bleed)));
  }
  .stands > .head { gap: var(--_gap); }
  .stands .text { gap: min(var(--space-2), var(--space-8)); }
  :host([density="phone"]) .stands .text { gap: 0; }
  .stands .second { position: relative; }
  /* a line that own CSS draws around the tile takes no room from it: as wide as each side of that is measured to be */
  .front {
    position: absolute; inset: 0 calc(-1 * var(--space-8) - var(--_right, 0px)) 0 calc(-1 * var(--_start) - var(--_left, 0px));
    display: flex; align-items: center; visibility: visible;
  }
  .front::before { content: ""; flex: 0 1 calc(var(--_left, 0px) + max(var(--box-state-inset), calc(var(--_start) - 1000 * var(--box-state-inset)))); }
  .front > .pill { max-width: calc(100% - var(--_start)); }
  .front > .pill > .words { width: var(--_words, auto); }
  /* on a phone it can be the first of two lines, and the name stands right above it */
  :host([density="phone"]) .front { top: var(--box-state-bleed); align-items: flex-start; }
  /* a value that is not whole beside that line stands over the name, as a large one does, where there is room for it */
  :host([above]) .inside .besides { position: absolute; align-self: flex-start; margin-top: calc(-1 * var(--_up)); width: max-content; max-width: var(--_wide); }
  /* words that would be broken or cut off beside the icon of that line get its place, and as many lines as they need */
  :host([tight]) .second .pill > mh-icon:not(.warn) { display: none; }
  :host([tight]) .second .pill { padding-inline: calc(2 * var(--box-state-bleed)); }
  :host([tight]) .second .pill:has(> .warn) { gap: var(--box-state-bleed); }
  :host([tight][density="phone"]) .text > .second { flex-wrap: nowrap; max-height: none; }
  /* a row is only one line high: there they get the smallest letters such words have, and more of the space beside them, before they take another */
  :host([tight][density="compact"]) .second .pill { font-size: var(--box-state-small-size); padding-inline: var(--box-state-bleed); }
  :host([tight][density="compact"]) .second > .room { max-width: calc(100% + 1.25 * var(--space-8)); }
  :host([tight][density="compact"]) .second > .front { right: calc(-1.25 * var(--space-8) - var(--_right, 0px)); }
  /* the battery has room of its own on either side, which the words need */
  :host([tight]) .second .pill > .warn { margin-inline: calc(-1 * var(--box-state-bleed)) calc(-2 * var(--box-state-bleed)); }
  :host([tight]:not([editing])) .text > .second .words { display: block; white-space: normal; }
  /* on a larger screen a tile is only higher for those lines, in a row with some room around them too */
  :host([tight]:not([density="phone"])) .tile.free.says { min-height: max(var(--tile-height), var(--_lines, 0px) + var(--_around, 0px)); }
  :host([tight][density="compact"]) .tile.free.says { --_around: calc(4 * var(--box-state-bleed)); }

  /* words of own CSS lay under that line: it goes down to the bottom of the tile, and what own CSS draws ends above it; the space between has an end here too */
  :host([apart]) .tile.says > .layer > .stands { grid-template-rows: minmax(0, 1fr); }
  :host([apart]) .tile.says > .layer > .stands > .head { align-self: end; margin-bottom: min(var(--space-4), var(--space-8)); }
  :host([apart]) .stands .besides, :host([apart]) .stands > :not(.head), :host([apart]) .inside .room, :host([apart]) .inside .second:not(:has(.besides)) { display: none; }
  :host([apart]) .inside { padding-bottom: calc(var(--_foot) + min(var(--space-4), var(--space-8))) !important; }

  /* attention: the line around the tile, and why; at the top, beside the button in its corner, where its own line is no place for it */
  .layer.warned::before { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 var(--box-warn-width) var(--box-warn-color); }
  .layer > .mark {
    --_aside: calc(min(var(--tile-more-size), var(--target-min)) + var(--space-8));
    position: absolute; top: 0; right: calc(var(--_aside) - var(--_right, 0px)); max-width: calc(100% - var(--_aside) - var(--space-8) + var(--_left, 0px) + var(--_right, 0px)); box-shadow: inset 0 0 0 var(--box-outline-width) var(--box-warn-color);
  }
  :host([density="compact"]) .layer > .mark, :host([density="phone"]:not([wide])) .layer > .mark { --_aside: calc(2 * var(--space-8)); }
  :host([gestures][density]) .layer > .mark { --_aside: var(--tile-more-room); }

  /* in alarm: the plain tile without part names, in the letters it has when own CSS sets nothing on what it lies in, and without a line through or under them */
  .tile.nameless {
    font-family: var(--font-family-safe); font-size: var(--type-body-l-size); line-height: var(--type-body-l-line);
    font-weight: normal; font-style: normal; font-variant: normal; letter-spacing: normal; word-spacing: normal; text-transform: none; text-align: left;
    float: left; width: 100%;
  }

  ${shapeStyles}
  /* the buttons in its corner can lie beside the shape */
  .shaped > :is(.more, .grip) { background: var(--box-state-bg); color: var(--box-state-fg); }
  .shaped > .more:hover { background: color-mix(in srgb, var(--box-state-fg) var(--state-pressed), var(--box-state-bg)); }
  .shaped > .grip { border-radius: var(--shape-full); }
  :host([editing]) .tile.free.shaped > .layer > .resize { color: var(--edit-handle-fg); }

  /*
   * What stands on it keeps to the room in the shape, which stretches with it: tracks in percents count from the height of the
   * tile, a padding in percents never does. In the middle of that room: its icon beside its words, no higher than there is room
   * for at that side, and under them what the tile has more.
   */
  :host .tile.free.shaped {
    --_icon: min(var(--tile-icon-box), var(--_high)); --_above: calc(var(--tile-icon-box) * .75);
    --_left-side: var(--_from-icon); --_right-side: var(--_from-name); --_under: var(--_less);
  }
  :host .tile.free.shaped:has(> .place, > .inside > :is(.bar, .cells)) { --_left-side: var(--_from-left); }
  :host .tile.free.shaped:has(> .place, > .inside > :is(.bar, .cells), .value) { --_right-side: var(--_from-right); --_under: 0px; }
  /* in a row what stands at the other side of its words is no higher than an icon either, and in a high tile neither is a name with its state */
  :host([density="compact"]) .tile.free.shaped:has(> .place, > .inside > .cells, > .inside > .head > .text > .value) { --_left-side: var(--_from-icon); --_right-side: max(var(--_from-aside), var(--space-12)); }
  :host([density="comfortable"]) .tile.free.shaped:not(:has(> .place, > .inside > :is(.bar, .cells), .value)) { --_right-side: var(--_from-aside); --_under: 0px; }
  :host .tile.free.shaped > .inside, :host .tile.free.shaped > .layer > .stands {
    --tile-icon-box: var(--_icon); --_gap: var(--space-8); --_start: calc(var(--_icon) + var(--_gap)); inset: 0; min-height: 0; padding: 0 !important; gap: 0; container-type: size;
    grid-template: var(--_from-top) auto auto var(--_from-bottom) / var(--_left-side) minmax(0, 1fr) var(--_right-side); align-content: center;
  }
  :host .tile.free.shaped :is(.inside, .stands) > .head {
    grid-area: 2 / 2; align-self: center; flex-flow: row nowrap; align-items: center; justify-content: flex-start; gap: var(--_gap); padding: 0;
  }
  :host .tile.free.shaped :is(.inside, .stands) > .head > .text { flex: 1 1 0; min-width: 0; }
  /* what is under a name is further from the middle of the shape, and can have less room for that */
  :host .tile.free.shaped :is(.inside, .stands) :is(.state, .second) { margin-inline-end: var(--_under); }
  :host .tile.free.shaped :is(.inside, .stands) > :is(.bar, .cells) { grid-area: 3 / 2; align-self: start; margin-top: var(--_gap); }
  :host .tile.free.shaped :is(.inside, .stands) > .bar { margin-top: var(--space-4); }
  :host .tile.free.shaped :is(.inside, .stands) .icon { --icon-size: min(var(--icon-l), calc(var(--tile-icon-box) * .6)); }
  .shaped .front { right: 0; }
  .shaped .second > .room { max-width: 100%; }
  /* low as a row is, what the dashboard says itself is no higher in it than its letters need */
  :host(:is([density="compact"], [density="phone"])) .tile.free.shaped .second .pill { padding-block: 0; margin-block: 0; }
  .tile.free.shaped > .inside > .trend { inset: 0; height: 100%; border-radius: 0; display: grid; grid-template: var(--chart-tile-share) / minmax(0, 1fr); align-content: end; }

  /* its controls in the same room, under those words, or beside them in a row */
  .tile.free.shaped > .place > .held {
    position: absolute; inset: var(--_from-top) var(--_right-side) var(--_from-bottom) var(--_left-side); contain: none;
    grid-template: auto / minmax(0, 1fr); align-content: end;
  }
  :host .tile.free.shaped:has(> .place) > .inside, :host .tile.free.shaped:has(> .place) > .layer > .stands { align-content: start; }
  :host([density="compact"]) .tile.free.shaped > .place > .held { grid-template-columns: var(--tile-wide-face-basis) minmax(0, 1fr); column-gap: var(--space-8); align-content: center; }
  :host([density="compact"]) .shaped > .place > .held > .over { grid-column: 2; }
  :host([density="compact"]) .tile.free.shaped:has(> .place) > .inside, :host([density="compact"]) .tile.free.shaped:has(> .place) > .layer > .stands { align-content: center; }
  :host([density="compact"]) .tile.free.shaped:has(> .place) :is(.inside, .stands) > .head { width: var(--tile-wide-face-basis); }
  :host([density="compact"]) .tile.free.shaped.multi > .inside, :host([density="compact"]) .tile.free.shaped.multi > .layer > .stands {
    grid-template-columns: var(--_left-side) minmax(var(--_icon), 1fr) minmax(min-content, auto) var(--_right-side);
  }
  :host([density="compact"]) .tile.free.shaped.multi > .inside > .cells { grid-area: 2 / 3; align-self: center; margin: 0 0 0 var(--_gap); }

  /* a small screen has two lines for a name and for a state, a shape has one for each */
  :host([density="phone"]) .tile.free.shaped :is(.inside, .stands) :is(.name, .value, .state span) { display: block; white-space: nowrap; min-height: 0; }
  :host([density="phone"]:not([tight])) .tile.free.shaped .second .words { display: block; white-space: nowrap; }
  :host([density="phone"]) .tile.free.shaped .second { flex-wrap: nowrap; }

  /* a button that is always there, and the grip, are beside what they would lie over */
  :host([gestures]:is([wide], [density="compact"], [density="phone"])) .tile.free.shaped { --_right-side: max(var(--_from-right), var(--tile-more-room)) !important; }
  :host([editing]:not([panel], [sizing])[density="compact"]) .tile.free.shaped { --_right-side: max(var(--_from-right), calc(var(--icon-m) + var(--space-16))) !important; }

  /* a small tile has no room beside its icon: that stands above its words then, all in the middle, and only where there is no value above them already */
  @container (width < ${TILE_SHAPE_ROW_PX}px) {
    ${STACKED} > .inside, ${STACKED} > .layer > .stands { --tile-icon-box: var(--_above); --_under: 0px; --_narrow: var(--_broad); grid-template-columns: var(--_from-icon) minmax(0, 1fr) var(--_from-aside); }
    ${STACKED} :is(.inside, .stands) > .head { flex-direction: column; gap: var(--space-2); }
    ${STACKED} :is(.inside, .stands) > .head:has(.value, .besides) > .icon { display: none; }
    ${STACKED} :is(.inside, .stands) > .head > .text { flex: none; width: 100%; grid-template-columns: minmax(0, 1fr); justify-items: center; }
    ${STACKED} :is(.name, .value) { max-width: 100%; }
    /* the middle of a shape is its widest: what is above or below that has less room */
    ${STACKED} :is(.state, .besides, .second > .room), ${STACKED} .text:has(.besides) > .name { max-width: var(--_narrow); }
    ${STACKED} :is(.state, .besides) { justify-content: center; text-align: center; }
    ${STACKED} .second { justify-self: stretch; flex-direction: column; justify-content: center; }
    ${STACKED} .second:has(.besides) > .room { max-width: 100%; }
    ${STACKED} .front { inset: 0 0 auto; justify-content: center; }
    ${STACKED} .front::before { content: none; }
    ${STACKED} .front > .pill { max-width: var(--_narrow); }
    ${STACKED} .second:has(.besides) > .front > .pill { max-width: 100%; }
  }
`;

/** How own CSS reaches what is drawn now: by the names it always had, by those of an inside that it draws itself, or not at all; `layer`: neither, over that inside. */
type Reach = 'plain' | 'free' | 'none' | 'layer';

/**
 * What the dashboard says itself where the plain tile has its state, and what the tile says besides. `real`: the real state
 * of the device, which is always said; else that it does not answer, that something is the matter with it, that a value is past its limit, or that its battery is almost empty.
 */
interface Said { why: 'real' | 'away' | 'problem' | 'limit' | 'battery'; icon: IconName | null; text: string; besides: string }

/** How much of the height of a tile a name with its state under it takes at most, in percents; with a slider, a bar or cells under those; and with buttons, which are higher. */
const [WORDS, WORDS_AND_MORE, WORDS_AND_BUTTONS] = [56, 66, 74];
/** And for that name alone, which is nearer the middle than its state where the tile is a little higher than a row. */
const NAME = 46;
/** Where all of that begins, how high an icon can be at its side, and how wide a line is above or below the middle: as parts of the tile, for the styles. */
const ROOM = ['--_from-left', '--_from-top', '--_from-right', '--_from-bottom', '--_from-name', '--_less', '--_from-icon', '--_from-aside', '--_high', '--_broad'];

/** How far from its side something in a shape begins: the round ends of a pill are as wide as it is high, and that is `higher` than its least height. */
export const sideOf = (name: ShapeName | undefined, far: number, height: string, higher = 1): string => (name === 'pill' ? `min(${far}%, calc(${height} * ${(far * higher) / 100}))` : `${far}%`);

/** How often the same words in as much room are looked at again when a movement ends. */
const PLACE_TRIES = 3;
const NOT_PLACED = { key: '', tries: 0, moved: false };

/** What a tile says besides, in pieces that a line does not break: each value, or with `whole` whatever stands between two dots. */
function inPieces(text: string, whole: boolean): string {
  const [dot, space] = [' · ', '\u00a0'];
  return text.split(dot).map((piece) => (whole || /\d/.test(piece) ? piece.replaceAll(' ', space) : piece)).join(` ·${space}`);
}

/** The letters of an inside by the names own CSS has for them, and where the unseen plain drawing has the same. */
const LETTERS = [['tile-name', '.keep .name'], ['tile-state', '.keep .state'], ['tile-value', '.keep .value, .keep .cell, .keep .state']] as const;

/** Whether these words stand among others, between spaces, commas or dots in the middle. */
const holds = (all: string, text: string): boolean => {
  const [within, wanted] = [all, text].map((words) => ` ${words.replace(/[\s,·]+/g, ' ').trim()} `) as [string, string];
  return within.includes(wanted);
};

/**
 * A tile for one device. It shows the head (icon, name, state) as a button for assistive technology,
 * the "Meer" button for the device window, and whatever the kind adds; a tap does what the view says.
 */
export abstract class DeviceTileElement<S extends DeviceTileSpec = DeviceTileSpec> extends TileElement<S> {
  protected view!: TileView;
  /** What a press does. */
  private readonly press = new TilePress(this, () => ({ ctx: this.ctx, spec: this.spec, device: this.ctx.store.getDevice(this.spec.deviceId), view: this.view, editing: this.editing }), {
    openMenu: () => this.openMenu(), watchHold: (box) => this.watchHold(box),
  });
  /** The whole of why that did not fit the state line: the line then says only the limit, until another width. Apart for the layer over what own CSS draws. */
  private shortFor: { line: string | null; layer: string | null } = { line: null, layer: null };
  protected reach: Reach = 'plain';
  /** On a tile that own CSS draws: what the dashboard says there itself, whatever that CSS does. */
  protected said: Said | null = null;
  /** Where the photo of the device is that stands in the place of its icon; null where the icon does. */
  private photo: string | null = null;
  /** What stands for the icon now. */
  private icon: TileIcon | null = null;
  /** The photo that did not load: which, and what the files were then. */
  private missed: string | null = null;
  /** The icon of the real state, for the line of the state while a photo has the place where it would be seen. */
  private standIcon: IconName | null = null;
  /** Whether `renderExtra` is something to touch; if not, it is only looked at. */
  protected readonly extraIsControl: boolean = true;
  /** The template that draws its inside, where it has one. */
  private readonly template = new TemplateTile(this);
  /** The widget that draws its inside, where one was chosen. */
  private readonly drawn = new WidgetDrawn(this);
  /** Measures what comes of an inside that own CSS draws. */
  protected readonly insideWatch = new InsideWatch();
  /** Keeps its name whole in the letters of own CSS. */
  protected readonly nameFit = new NameFit();
  /** Tells when what own CSS draws around the tile leaves another width in it. */
  private edgeWatch: ResizeObserver | null = null;
  private stopConditions: (() => void) | null = null;
  private edged: HTMLElement | null = null;
  /** The unseen plain name that the line of the dashboard stands under, on a phone. */
  private underName: HTMLElement | null = null;
  /** For which words, in how much room, it is decided whether they stand beside the icon of that line. */
  private fitted = '';
  /** For which words, in how much room, it is decided where the line of the dashboard stands, and whether something moved since. */
  private placed = { ...NOT_PLACED };
  /** Something of own CSS moves in this tile, which is held while it is out of view. */
  private stopPlay: (() => void) | null = null;
  /** In alarm it has the values of the theme from the dashboard itself. */
  private stopTheme: (() => void) | null = null;
  /** What the styles have of the room in the shape it is cut to. */
  private room = '';
  /** Whether it was in alarm among tiles that own CSS draws, what of it kept its letters, and which CSS that is. */
  private drawnBy = '';

  static override styles: CSSResultGroup = [TileElement.styles, deviceTileStyles, outerLayerStyles, freeTileStyles, templateTileStyles];

  protected deviceIds(): string[] {
    return [this.spec.deviceId];
  }

  protected shownName(): string {
    return this.editName;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.spec && this.ctx) {
      const device = this.ctx.store.getDevice(this.spec.deviceId);
      const busy = this.ctx.busy(this.spec.deviceId);
      const view = tileView(this.spec, device, this.ctx.t, busy);
      // the colours of the owner's limits go on top of what the device says
      this.view = limitView(view, this.spec, device, this.ctx.smart?.tile(this.spec.id), this.ctx.t);
      this.press.read();
      this.drawn.prepare({
        ctx: this.ctx, spec: this.spec, device, view: this.view, wide: this.wide, panel: this.panel, hidden: this.concealed,
        cols: this.density === 'phone' ? (this.wide ? 2 : 1) : this.currentCols(), rows: this.density === 'phone' ? 1 : this.currentRows(),
      });
      const kept = this.keepLetters(device);
      const drawnBy = `${this.nameless} ${kept} ${this.ctx.box?.cssKey ?? ''}`;
      if (drawnBy !== this.drawnBy) {
        this.drawnBy = drawnBy;
        // in other letters than before
        this.layoutChanged();
      }
      this.template.prepare({
        ctx: this.ctx, spec: this.spec, device, view: this.view, state: this.view.state === 'warn' ? view.state : this.view.state, wide: this.wide,
        rows: this.panel ? 2 : this.density === 'phone' ? 1 : this.currentRows(), editing: this.editing, plain: !device || this.view.state === 'danger' || this.concealed || this.drawn.draws, runs: this.runs,
      });
      const free = this.isFree;
      this.said = free && device ? this.saysItself(device, busy) : null;
      // on a tile that own CSS draws attention is only in the layer of the dashboard: the colours it is pinned to are made for a plain tile
      this.state = free && this.view.state === 'warn' ? view.state : this.view.state;
      // the hub answers again: what did not load may do so now
      if (changed.has('stale') && !this.stale) this.missed = null;
      this.photo = this.photoNow(device);
      this.icon = tileIcon({ spec: this.spec, ...(device ? { device } : {}), name: this.view.icon, danger: this.view.state === 'danger', ctx: this.ctx });
      const real = device && this.photo !== null ? realStateOf(this.spec, device) : null;
      this.standIcon = real && realStateView(real, this.spec, device!, this.view, this.ctx.t, busy).icon;
    }
  }

  /** While the theme has letters out of a file: that some of this tile keeps those of the app, and whether a real state on it does. */
  private keepLetters(device: Device | undefined): string {
    if (!this.ctx.style?.ownLetters) {
      this.removeAttribute('kept-letter');
      return '';
    }
    const kept = device && this.saysReal(device) ? 'real' : '';
    this.setAttribute('kept-letter', kept);
    return `kept ${kept}`;
  }

  /**
   * Whether its device runs now, as far as is known: then its icon may move. Never in alarm or with attention, which a battery
   * that is almost empty asks for as well, nor where a lock, a door or a detector says its state, whichever icon somebody
   * chose for that. A value, a cover that is open and somebody who is there can be on as well, but nothing runs by that.
   */
  private get runs(): boolean {
    const { spec } = this;
    const device = this.ctx.store.getDevice(spec.deviceId);
    if (!device || this.view.state !== 'on' || this.view.warn || this.stale) return false;
    switch (spec.kind) {
      // of these the real state is that they run, which a plug does not know
      case 'appliance': return isBusy(device);
      case 'charger': case 'mower': case 'cooking': return true;
      case 'light': case 'switch': case 'climate': case 'media': case 'fan': case 'vacuum': case 'car': case 'humidity': return !this.saysReal(device);
      default: return false;
    }
  }

  /** Whether the line of its state, or its large value, says a real state. */
  protected saysReal(device: Device): boolean {
    return realStateOf(this.spec, device) !== null;
  }

  /** The small version of the photo of its device; none in alarm, for a device that is gone, or when it is not there or not for a tile. */
  private photoNow(device: Device | undefined): string | null {
    const { photo } = this.spec;
    if (!device || !photo || !canPhoto(this.spec) || this.view.state === 'danger') return null;
    const file = this.ctx.files?.find(photo, 'photo');
    const src = file && !file.info.noTile ? file.address('small') : null;
    return src !== null && this.missed !== this.asPhoto(src) ? src : null;
  }

  /** A photo as the files have it now: after a change of them it may be asked for once more. */
  private asPhoto(src: string): string {
    return `${this.ctx.files?.version()} ${src}`;
  }

  /** The real state of what is guarded, watched or locked; of anything else only what is the matter with it. */
  private saysItself(device: Device, busy: Busy): Said | null {
    const { spec, view } = this;
    const { t } = this.ctx;
    const real = realStateOf(spec, device);
    if (real) {
      const { icon, text, besides } = realStateView(real, spec, device, view, t, busy);
      // a tile that only switches does not tell its state apart from its number
      const first = t('tile.join', { a: text, b: '' });
      return { why: 'real', icon, text, besides: besides || (view.stateText.startsWith(first) ? view.stateText.slice(first.length) : '') };
    }
    if (view.state === 'unavailable') return { why: 'away', icon: view.icon, text: view.stateText, besides: '' };
    if (view.problem) return { why: 'problem', icon: 'warning', ...view.problem };
    const besides = view.stateText || view.subText;
    // a sensor that is no row has room for it at the top
    if (view.limit && !(spec.kind === 'sensor' && this.density === 'comfortable')) return { why: 'limit', icon: 'warning', text: '', besides };
    return view.warn ? { why: 'battery', icon: null, text: '', besides } : null;
  }

  protected override firstUpdated(): void {
    this.hold();
    this.renderRoot.addEventListener('animationstart', () => { if (this.isFree) this.stopPlay ??= watchPlay(this); });
    // where own CSS brings its words is known once they are there
    for (const ended of ['animationend', 'transitionend']) this.renderRoot.addEventListener(ended, () => {
      if (!this.edged) return;
      this.placed.moved = true;
      this.watchEdge();
    });
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    cutIcon(this, iconCut(this.ctx?.style, this.state, this.spec !== undefined && saysReal(this.spec, this.ctx?.store.getDevice(this.spec.deviceId))));
    this.watchRoom();
    this.watchOwnCut();
    // it can be drawn once more just after it left the page: what it would watch then would keep it for as long as the page is open
    if (this.isConnected) {
      this.watchTheme();
      this.fitLimit();
      this.watchEdge();
    }
    this.watchInside();
    this.drawn.watch();
    if (!this.isFree) this.letPlay();
  }

  /**
   * Measures whether what is touched on an inside that own CSS draws still can be, and its letters be read, against the
   * plain drawing that is there unseen. While it is arranged nothing on it is used, but the grip takes room beside its name.
   * Off the page nothing has a size.
   */
  protected watchInside(): void {
    // `drawsFree` too: what stands there may be from before it was away
    const box = this.isConnected && this.hasUpdated && this.drawsFree ? this.renderRoot.querySelector<HTMLElement>('.tile.free') : null;
    // a tile is not watched itself while it is arranged: how wide it is goes with its section then, or it is drawn anew
    this.nameFit.follow(box, box && this.editing ? sectionOf(box) : box);
    if (!box || this.editing) {
      this.insideWatch.stop();
      return;
    }
    const { report, house } = this.ctx.box!;
    const [inside, place, copy, strip] = ['.inside', '.held > .over', '.place > .keep', '.front > .strip'].map((which) => box.querySelector<HTMLElement>(which)) as [HTMLElement, ...(HTMLElement | null)[]];
    // on a tile that does not answer the dashboard veils them
    const lettered = (): Lettered[] => LETTERS.flatMap(([part, plain]) => (
      [...inside.querySelectorAll(`[part~="${part}"]`)].map((text) => ({ text, plain: box.querySelector(plain), value: part === 'tile-value' }))));
    const texts = (): Lettered[] => (this.view.state === 'unavailable' ? [] : lettered());
    const { cut } = this;
    // what has to fit in a shape: the words of the inside, and what the dashboard says itself
    const words = cut ? [...inside.querySelectorAll<HTMLElement>('.name, .state, .value, .cell'), ...box.querySelectorAll<HTMLElement>('.front > .pill > .words')] : [];
    this.insideWatch.follow({
      box, place: place!, strip: strip!, words, key: this.insideKey, kind: this.spec.kind, state: tileStatePart(this.view.state), report,
      measure: {
        controls: () => {
          // where only a key reaches the button of the window it is in nobody's way
          const more = [...box.querySelectorAll('.more')].filter((button) => getComputedStyle(button).pointerEvents !== 'none');
          const [controls, plain] = [place, copy].map((own) => [...(own ? controlsIn(own) : []), ...more]) as [Element[], Element[]];
          const found = measureControls({ box, strip: strip!, controls, plain });
          if (found !== 'ok' || !cut) return found;
          // as it will be shown: that line may still have to find its room
          this.settle();
          return measureShape({
            backdrop: inside.querySelector('.backdrop')!, room: cut.room, texts: lettered(), said: box.querySelector('.front > .pill > .words'),
            controls: place ? controlsIn(place) : [], grounds: [...inside.querySelectorAll(this.density === 'compact' ? '.bar' : '.bar, .cell')],
          });
        },
        texts: () => measureTexts({ box, inside, texts: texts(), house }),
        moving: () => unfinished({ box, inside, texts: texts() }),
      },
    });
  }

  /**
   * What the dashboard says itself is as wide as it needs, whatever line own CSS draws around the tile: how wide that is on
   * either side. On a phone it stands under a name of one or two lines: how high the plain one is, own CSS keeps to, and a
   * small tile is at least as high as that and its real state need together with the line that own CSS draws around it.
   */
  private watchEdge(): void {
    const layer = this.shadowRoot?.querySelector<HTMLElement>('.tile.says > .layer') ?? null;
    const name = this.density === 'phone' ? layer?.querySelector<HTMLElement>('.stands .text > .name') ?? null : null;
    if (typeof ResizeObserver === 'undefined') return;
    if (layer !== this.edged || name !== this.underName) {
      this.edgeWatch?.disconnect();
      [this.edged, this.underName] = [layer, name];
      this.placed = { ...NOT_PLACED };
      this.fitted = '';
    }
    if (!layer) {
      this.stopConditions?.();
      this.stopConditions = null;
      for (const how of ['apart', 'above', 'tight']) this.toggleAttribute(how, false);
      return;
    }
    // own CSS can put its words elsewhere in a window of another height, or while less movement is asked for
    this.stopConditions ??= hearConditions(() => this.watchEdge());
    this.edgeWatch ??= new ResizeObserver(() => this.settle());
    // it tells of what it begins to watch once that is laid out and before it is seen: so after every drawing it begins again
    for (const own of [layer, name, layer.querySelector('.front > .pill')]) {
      if (!own) continue;
      this.edgeWatch.unobserve(own);
      this.edgeWatch.observe(own);
    }
  }

  /** A kind that gives its own words their place after it is laid out says so here: only then is known what lies where. */
  protected laidOut(): void {
    this.placed = { ...NOT_PLACED };
    this.nameFit.fit();
    this.settle();
  }

  private settle(): void {
    const box = this.edged?.parentElement;
    if (!box) return;
    const { style } = this.edged!;
    const left = box.clientLeft;
    const sides = { '--_left': pixels(left), '--_right': pixels(box.offsetWidth - box.clientWidth - left) };
    // with another line around it there is more or less room for why a limit is passed: that is tried anew
    if (this.view.limit && Object.entries(sides).some(([name, width]) => (style.getPropertyValue(name) || pixels(0)) !== width)) this.layoutAgain();
    for (const [name, width] of Object.entries(sides)) style.setProperty(name, width);
    const inside = box.querySelector<HTMLElement>(':scope > .inside');
    if (!inside) return;
    this.fitWords();
    if (this.underName) {
      const height = this.underName.offsetHeight;
      const oneLine = height < 1.5 * Number.parseFloat(getComputedStyle(this.underName).lineHeight);
      inside.style.setProperty('--_name', pixels(height));
      const before = inside.classList.contains('one-line');
      if (inside.classList.toggle('one-line', oneLine) !== before) this.nameFit.fit();
    }
    box.style.setProperty('--_lines', this.linesIn(box));
    this.clearWords(box, inside);
  }

  /** How high all that the dashboard says in the tile is with the name over it, where that can be more than the plain tile gives it. */
  private linesIn(box: HTMLElement): string {
    // in a shape a higher tile has hardly more room: what does not fit there is drawn the plain way
    if (this.room !== '') return '';
    const [stands, line, room, value] = ['.stands', '.front > .pill', '.stands .room', '.stands .besides'].map((which) => this.edged!.querySelector<HTMLElement>(which));
    const around = box.offsetHeight - box.clientHeight;
    if (this.underName) {
      if (this.wide || !line) return '';
      // a value that has no place beside that line stands under it, but is not drawn under a second line of that
      const [from, to] = [room, value].map((own) => (own ? own.offsetTop + own.offsetHeight : 0)) as [number, number];
      const under = room && value && value.offsetTop > from - room.offsetHeight / 2 && to <= room.parentElement!.offsetHeight + 1 ? to - from : 0;
      return pixels(this.underName.offsetHeight + line.offsetHeight + under + around);
    }
    const words = line?.querySelector<HTMLElement>('.words');
    if (!stands || !words || this.editing || !this.hasAttribute('tight') || widthsOf(words).length < 2) return '';
    stands.style.setProperty('min-height', pixels(0));
    const height = stands.offsetHeight;
    stands.style.removeProperty('min-height');
    return pixels(height + around);
  }

  /**
   * Whether the words of that line are whole beside its icon (not: `tight`), and how wide they are then: tried anew with other
   * words, or in another width. Why a limit is passed is said in fewer words first; what is no real state keeps to one line if it can.
   */
  private fitWords(): void {
    const line = this.edged!.querySelector<HTMLElement>('.front > .pill');
    const words = line?.querySelector<HTMLElement>('.words');
    if (!line || !words || (words.matches('.said') && this.shortFor.layer !== this.view.limit?.text)) {
      this.besideIcon();
      return;
    }
    const key = (): string => [this.density, this.editing, words.textContent, this.edged!.clientWidth, line.offsetWidth, line.offsetHeight].join('|');
    if (key() === this.fitted) return;
    this.besideIcon();
    this.toggleAttribute('tight', brokenWords(words) || (!line.matches('.strip') && widthsOf(words).length > 1));
    // a text of more lines takes all the width there is, however short they are
    const widths = widthsOf(words);
    if (widths.length > 1) this.edged!.style.setProperty('--_words', pixels(Math.ceil(Math.max(...widths))));
    this.fitted = key();
  }

  /** Those words stand beside the icon again, in all the room there is: only so is known whether they fit there. */
  private besideIcon(): void {
    this.fitted = '';
    this.edged?.style.removeProperty('--_words');
    this.toggleAttribute('tight', false);
  }

  /**
   * What the dashboard says itself stands where the plain tile has it, and own CSS cannot know where that is in every row and
   * at every height. Where it draws words there, that line goes down to the bottom of the tile and all that own CSS draws ends
   * above it: only if that helps, never out of the tile, nor over what is touched or a bar, nor where that bar then lies over
   * words. Why a limit is passed, at the top, is shorter where it lies over words.
   */
  private clearWords(box: HTMLElement, inside: HTMLElement): void {
    const words = LETTERS.flatMap(([part]) => [...inside.querySelectorAll(`[part~="${part}"]`)]);
    const [line, mark] = ['.stands .front > .pill', ':scope > .mark'].map((which) => this.edged!.querySelector<HTMLElement>(which));
    // the same words in as much room lie as they did, but for what has moved since: and what this moves itself does not ask for ever
    const { key, tries, moved } = this.placed;
    const now = [this.insideKey, conditionsNow(), ...[box, line, mark, this.underName].map((own) => `${own?.offsetWidth}x${own?.offsetHeight}`), ...words.map((own) => `${own.getAttribute('part')} ${own.textContent}`)].join('|');
    if (now === key && (!moved || tries >= PLACE_TRIES)) return;
    this.placed = { key: now, tries: now === key ? tries + 1 : 1, moved: false };
    this.toggleAttribute('apart', false);
    this.placeValue(box, inside);
    const under = line ? linesUnder(line, words) : 0;
    if (line && under > 0) {
      this.toggleAttribute('apart', true);
      inside.style.setProperty('--_foot', pixels(reachesUp(box, line)));
      const [place, bar] = [box.querySelector('.held > .over'), inside.querySelector('.bar')];
      const kept = [...(place ? controlsIn(place) : []), ...(bar ? [bar] : [])];
      if (sticksOut(box, line) || linesUnder(line, words, box) >= under || liesOver(line, kept) || (bar && linesUnder(bar, words) > 0)) this.toggleAttribute('apart', false);
    }
    const limit = this.view.limit;
    if (!mark || !limit || this.shortFor.layer === limit.text || linesUnder(mark, words) === 0) return;
    this.shortFor = { ...this.shortFor, layer: limit.text };
    this.requestUpdate();
  }

  /** A value beside a real state that has no room there for all of it stands over the name, if that is above it and nothing else is there. */
  private placeValue(box: HTMLElement, inside: HTMLElement): void {
    this.toggleAttribute('above', false);
    const [line, value, name] = ['.second', '.besides:not(.in-words)', '.name'].map((which) => inside.querySelector<HTMLElement>(which));
    if (this.density === 'phone' || this.room !== '' || !line || !value || !name || inside.querySelector('.value') || (value.scrollWidth <= value.clientWidth + 1 && value.scrollHeight <= value.clientHeight + 1)) return;
    const up = reachesUp(box, name) - reachesUp(box, line);
    if (up <= 0) return;
    inside.style.setProperty('--_up', pixels(up + value.offsetHeight));
    inside.style.setProperty('--_wide', pixels(line.offsetWidth));
    this.toggleAttribute('above', true);
    const place = box.querySelector('.held > .over');
    const others = [...inside.querySelectorAll('.icon, .bar'), ...(place ? controlsIn(place) : []), ...box.querySelectorAll('.layer > .mark')];
    if (sticksOut(box, value) || liesOver(value, others) || linesUnder(value, [name]) > 0) this.toggleAttribute('above', false);
  }

  private stopWatchingEdge(): void {
    this.stopConditions?.();
    this.stopConditions = null;
    this.edgeWatch?.disconnect();
    this.edgeWatch = null;
    this.edged = null;
    this.underName = null;
  }

  /** What own CSS makes of the theme on the page or on a section does not come down to a tile in alarm. */
  private watchTheme(): void {
    if (this.nameless) this.stopTheme ??= keepTheme(this);
    else this.letTheme();
  }

  private letTheme(): void {
    this.stopTheme?.();
    this.stopTheme = null;
  }

  private letPlay(): void {
    this.stopPlay?.();
    this.stopPlay = null;
  }

  /** A state line too narrow for why says only what the value is past: "onder 12 °C" for "Temperatuur · onder 12 °C". */
  private fitLimit(): void {
    const limit = this.view?.limit;
    if (!limit || this.concealed) return;
    this.watchLayout();
    // where own CSS draws the inside the plain line is still there, unseen: it gives the tile its size, whatever fits in the layer
    const all = (which: string): HTMLElement[] => [...(this.shadowRoot?.querySelectorAll<HTMLElement>(which) ?? [])];
    const line = all('.state > .said').every((said) => said.scrollWidth <= said.clientWidth + 1 && said.scrollHeight <= said.clientHeight + 1);
    const { shortFor } = this;
    const front = all('.front > .pill > .said');
    // the whole of it is only tried beside its icon, whose place the short of it can have
    if (front.length > 0 && shortFor.layer !== limit.text) this.besideIcon();
    // the dots are there already for less than a pixel too much
    const layer = ![...front, ...all('.layer > .pill > .said')].some(brokenWords);
    const next = { line: line ? shortFor.line : limit.text, layer: layer ? shortFor.layer : limit.text };
    if (next.line === shortFor.line && next.layer === shortFor.layer) return;
    this.shortFor = next;
    this.requestUpdate();
  }

  /** At another width or with other letters the whole of why is tried anew. */
  protected override layoutChanged(): void {
    this.shortFor = { line: null, layer: null };
  }

  // ----- what a press does -----

  /** What a tap, holding and a double tap do: checked against what there is now. */
  protected get gestures(): TilePress['gestures'] {
    return this.press.gestures;
  }

  /** A tap that still waits comes to nothing. */
  protected forgetTap(): void {
    this.press.forgetTap();
  }

  /** Begins to watch, anew when it already did, for what holding the tile does, and for a second press. */
  protected hold(): void {
    this.press.hold(null);
    this.press.hold(this.shadowRoot?.querySelector<HTMLElement>('.tile') ?? null);
  }

  override letGo(): void {
    super.letGo();
    this.press.letGo();
  }

  /** Watches for what holding the tile does; a kind of tile can do so in a way of its own. Returns how to stop. */
  protected watchHold(box: HTMLElement): () => void {
    return this.press.watchHold(box);
  }

  protected openDevice(): void {
    this.press.openDevice();
  }

  /** What a click on the tile does. */
  protected tapped(event: MouseEvent): void {
    this.press.tapped(event);
  }

  protected onKey(event: KeyboardEvent): void {
    this.press.onKey(event);
  }

  /** The button on the tile: it opens the window, or on a tile with a gesture of its own the menu with all of them. */
  protected renderMore(type?: 'button'): TemplateResult {
    const { own } = this.gestures;
    return html`<button class="more hit" type=${type ?? nothing} aria-label=${this.ctx.t('tile.more', { name: this.view.name })} aria-haspopup=${own ? 'menu' : nothing}
      @pointerdown=${(event: Event) => event.stopPropagation()}
      @click=${(event: Event) => { event.stopPropagation(); this.press.more(); }}><mh-icon name="more_vert"></mh-icon></button>`;
  }

  /** The id of the text that says what holding and a double tap do; nothing where neither has a choice of its own. */
  protected get helpId(): string | typeof nothing {
    return this.gestures.own && !this.editing ? 'gestures' : nothing;
  }

  protected renderHelp(): TemplateResult | typeof nothing {
    const { helpId } = this;
    return helpId === nothing ? nothing : html`<span class="help" id=${helpId} hidden>${this.press.help}</span>`;
  }

  /** By which texts it is told what the tile is besides: what those gestures do, and what its template says. */
  private get describedBy(): string | typeof nothing {
    return [this.helpId, this.template.said ? 'said' : nothing].filter((id) => id !== nothing).join(' ') || nothing;
  }

  /** What the box of the tile is besides, while it waits for a second tap. */
  protected get waitingClass(): string {
    return this.press.waits ? ' waiting' : '';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopWatchingEdge();
    this.nameFit.follow(null);
    this.insideWatch.stop();
    this.drawn.stop();
    this.letTheme();
    this.letPlay();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasUpdated) return;
    this.watchTheme();
    this.fitLimit();
    this.watchEdge();
    this.watchInside();
    this.drawn.watch();
  }

  /** What stands in the place of the icon: the icon, or a file for it, or the photo of the device. What is drawn unseen or over that never has the photo, so it is there once, nor an icon that moves. */
  protected renderIcon(filled: boolean): TemplateResult {
    const { photo: src } = this;
    const unseen = this.reach === 'none' || this.reach === 'layer';
    if (src === null || unseen) {
      const { name, file, kept } = this.icon ?? { name: this.view.icon, file: null, kept: false };
      return html`<mh-icon name=${name} .set=${kept ? 'material' : null} .file=${file} .living=${!unseen && this.runs} ?filled=${filled}></mh-icon>`;
    }
    return html`<img class="picture" part=${this.named('tile-picture')} loading="lazy" decoding="async" alt="" src=${src} @error=${() => { this.missed = this.asPhoto(src); this.requestUpdate(); }}>`;
  }

  /** The real state by its icon, before the words, where a photo stands instead of an icon that tells it. */
  private renderStandIcon(): TemplateResult | typeof nothing {
    return this.standIcon !== null && this.reach === 'plain' ? html`<mh-icon class="stand" name=${this.standIcon}></mh-icon>` : nothing;
  }

  protected renderHead(): TemplateResult {
    const { view, state } = this;
    const filled = state === 'on' || state === 'danger' || state === 'warn';
    return html`<div class="head" part=${this.inner('tile-head')}>
      <span class="icon" part=${this.named('tile-icon')}>${this.renderIcon(filled)}</span>
      <span class="text" part=${this.inner('tile-text')}><span class="name" part=${this.named('tile-name')}>${view.name}</span>${this.renderState()}</span>
    </div>`;
  }

  /** Why a value is past its limit, after a triangle for attention or a filled circle for an alarm: not by colour alone. */
  private renderLimit(limit: NonNullable<TileView['limit']>): TemplateResult {
    const alarm = limit.level === 'alarm';
    return html`<span class="state" part=${this.named('tile-state')}>${this.renderStandIcon()}<mh-icon class="limit" name=${alarm ? 'error' : 'warning'} .set=${'material'} ?filled=${alarm}></mh-icon><span class="said">${this.limitText(limit, 'line')}</span></span>`;
  }

  private limitText(limit: NonNullable<TileView['limit']>, where: 'line' | 'layer'): string {
    return this.shortFor[where] === limit.text ? limit.past : limit.text;
  }

  /** Own CSS draws what is drawn now, or it is laid over that: the layer of the dashboard then says the real state, a limit and an empty battery. */
  private get besideLayer(): boolean {
    return this.reach === 'free' || this.reach === 'layer';
  }

  /** The large value of a tile; none where it is the real state, which the dashboard says itself. */
  protected get shownValue(): TileView['value'] {
    return this.besideLayer && this.said?.why === 'real' ? null : this.view.value;
  }

  protected renderState(): TemplateResult | typeof nothing {
    const { view, said } = this;
    if (this.concealed) return this.renderConcealed(this.reach === 'none' ? nothing : undefined);
    const over = this.besideLayer;
    if (over && said) return this.renderSecond(said);
    if (!over && view.limit) return this.renderLimit(view.limit);
    const text = view.stateText || view.subText;
    const stand = this.renderStandIcon();
    if (!text && !view.warn && stand === nothing) return nothing;
    return html`<span class="state" part=${this.named('tile-state')}>${stand}${view.warn ? LOW_BATTERY : nothing}<span>${text}</span></span>`;
  }

  /** The line of the state where the dashboard says something itself: unseen room for that, and what the tile says besides. In the layer over it that itself. */
  private renderSecond({ why, icon, text, besides }: Said): TemplateResult {
    const { view } = this;
    const words = why === 'limit' && view.limit ? this.limitText(view.limit, 'layer') : text;
    const pill = html`${icon ? html`<mh-icon name=${icon} .set=${signSet(icon)}></mh-icon>` : nothing}${words ? html`<span class=${why === 'limit' ? 'words said' : 'words'}>${words}</span>` : nothing}${view.warn ? LOW_BATTERY : nothing}`;
    // of what has a real state the rest is a value; of anything else it is its state, which is whole or not there where a limit of it is passed
    const value = why === 'real';
    const whole = value || why === 'limit';
    return html`<span class="second"><span class="pill room">${pill}</span>${besides ? html`<span class=${whole ? 'besides' : 'besides in-words'} part=${this.named(value ? 'tile-value' : 'tile-state')}><i></i><wbr>${inPieces(besides, whole)}</span>` : nothing}${this.reach === 'layer'
      ? html`<span class="front"><span class=${`pill ${why === 'real' ? 'strip' : why === 'limit' || why === 'problem' ? 'mark attention' : 'mark'}`}>${pill}</span></span>` : nothing}</span>`;
  }

  /** The plain tile once more, as far as the line of its state gets its place from it. */
  protected renderStands(): TemplateResult {
    return this.renderFace();
  }

  /** Why a value is past its limit, at the top of the tile, where the line of its state does not say it. */
  private renderMark(): TemplateResult | typeof nothing {
    const { limit } = this.view;
    if (!limit || this.said?.why === 'limit') return nothing;
    return html`<span class="pill mark attention" aria-hidden="true"><mh-icon name="warning" .set=${'material'}></mh-icon><span class="words said">${this.limitText(limit, 'layer')}</span></span>`;
  }

  /** What the dashboard says itself, over everything that own CSS draws and out of its reach; what is touched says it to a screen reader. */
  private renderLayer(): TemplateResult {
    const { limit, warn } = this.view;
    if (this.drawn.draws) return html`<div class=${limit || warn ? 'layer warned' : 'layer'} aria-hidden="true">${this.renderBar()}${this.renderResizeHandle()}</div>`;
    if (this.template.draws) return html`<div class=${limit || warn ? 'layer warned' : 'layer'}>${this.template.renderFoot(this.said)}${this.renderResizeHandle()}</div>`;
    return html`<div class=${limit || warn ? 'layer warned' : 'layer'}>${this.said ? html`<div class="stands" aria-hidden="true">${this.reached('layer', () => this.renderStands())}</div>` : nothing}${this.renderMark()}${this.renderResizeHandle()}</div>`;
  }

  /** Under what a widget draws: the name of the device and what is to be said of it, in one block with what can be set. */
  private renderBar(): TemplateResult | typeof nothing {
    const { said, view: { name, limit, warn } } = this;
    const own = said && said.why !== 'limit' && said.why !== 'battery' ? { real: said.why === 'real', icon: said.icon, text: said.text } : undefined;
    const extra = this.reached('none', () => this.renderExtra());
    return this.drawn.renderBar({ t: this.ctx.t, name, said: own, limit: limit?.text, warn, controls: this.extraIsControl ? extra : nothing });
  }

  /** The part names of the tile: what it is, its state, its width and its kind, for own CSS. */
  protected partNames(...what: string[]): string {
    return ['tile', ...what, tileStatePart(this.view.state), this.wide ? 'wide' : '', `kind-${this.spec.kind}`].filter(Boolean).join(' ');
  }

  /** A part inside the tile, with its state. */
  protected named(name: string, ofState = true): string | typeof nothing {
    if (this.reach === 'plain') return ofState ? `${name} ${tileStatePart(this.view.state)}` : name;
    return this.inner(name);
  }

  /** A part that is only there in an inside that own CSS draws: with everything it can be told apart by, for a rule cannot say what a part is in. */
  protected inner(name: string): string | typeof nothing {
    if (this.reach !== 'free' || this.drawn.draws) return nothing;
    return [name, tileStatePart(this.view.state), this.wide ? 'wide' : '', FREE_STATE, `kind-${this.spec.kind}`].filter(Boolean).join(' ');
  }

  /** What an element with parts of its own passes up of them (`exportparts`). */
  protected handed(parts: string): string | typeof nothing {
    return this.reach === 'none' || this.reach === 'layer' || this.drawn.draws ? nothing : parts;
  }

  /** Draws something that own CSS reaches in this way. */
  private reached<T>(reach: Reach, draw: () => T): T {
    const before = this.reach;
    this.reach = reach;
    try {
      return draw();
    } finally {
      this.reach = before;
    }
  }

  /** Own CSS draws the inside of this kind of tile, and of this tile it may. */
  protected get placeFree(): boolean {
    return this.mayDraw(this.ctx.store.getDevice(this.spec.deviceId));
  }

  /** Under what is kept what measuring its inside found: all that makes it lie another way, and which controls it has. */
  protected get insideKey(): string {
    const controls = [this.extraIsControl ? controlsNamed(this.renderExtra()).replaceAll(' ', '+') : '', this.gestures.own ? 'more' : ''].filter(Boolean).join('+');
    const size = this.panel ? 'panel' : this.density === 'phone' ? (this.wide ? 'wide' : 'single') : `${this.currentCols()}x${this.currentRows()}`;
    return checkKey({ css: [this.ctx.box?.cssKey, this.template.key].filter(Boolean).join(' '), density: this.density, kind: this.spec.kind, size: controls === '' ? size : `${size}:${controls}` });
  }

  /** Own CSS draws the inside now: never in alarm, nor of a tile that is hidden while editing, nor where it was measured to go wrong. */
  protected get drawsFree(): boolean {
    if (this.template.draws || this.drawn.draws || !this.placeFree || this.view.state === 'danger' || this.concealed) return false;
    const { fell } = this.ctx.box!;
    return fell.size === 0 || !fell.has(this.insideKey);
  }

  /** Something else than the plain tile is drawn now, by own CSS, a template or a widget: over that lies what the dashboard says itself. */
  private get isFree(): boolean {
    return this.template.draws || this.drawn.draws || this.drawsFree;
  }

  /** What lies behind the face, such as the history of a wide sensor tile. */
  protected renderBehind(): TemplateResult | typeof nothing {
    return nothing;
  }

  /** What a screen reader hears after the name and the state. */
  protected ariaExtra(): string {
    return '';
  }

  /** The part below or beside the head: a slider, cells or a bar. */
  protected renderExtra(): TemplateResult | typeof nothing {
    return nothing;
  }

  protected renderFace(): TemplateResult {
    return this.renderHead();
  }

  /** The name while editing: a sensor with its value, so two tiles of one device are told apart. */
  private get editName(): string {
    const { view } = this;
    return this.spec.kind === 'sensor' && view.subText ? this.ctx.t('tile.join', { a: view.name, b: view.subText }) : view.name;
  }

  protected override get cut(): StyleContext['shape'] {
    return this.drawsFree ? this.ctx.style?.shape ?? null : null;
  }

  /**
   * Hands the styles the room in that shape: as wide as it can be for what stands in it. An icon is less high than words are,
   * so that can begin nearer the side. The round ends of a pill are as wide as it is high, whatever its own width: a tile of
   * more rows is as high as those with what lies between them.
   */
  private watchRoom(): void {
    const cut = this.ctx && this.spec ? this.cut : null;
    const has = (what: string): boolean => this.shadowRoot!.querySelector(what) !== null;
    const more = this.density === 'compact' ? false : has('.tile > .place, .inside > :is(.bar, .cells)') || (this.density === 'phone' && has('.inside .value'));
    const high = !more ? WORDS : has('.place .controls, .inside > .bar') ? WORDS_AND_BUTTONS : WORDS_AND_MORE;
    const rows = this.panel || this.density === 'phone' ? 1 : this.currentRows();
    const key = cut === null ? '' : [cut.name, ...cut.room, high, this.density, rows].join(' ');
    if (key === this.room) return;
    this.room = key;
    const all: Record<string, string> = {};
    if (cut) {
      const { name, room: most } = cut;
      const [left, top, right, bottom] = name && !(name === 'pill' && high === WORDS_AND_MORE) ? wideRoom(name, high) : most;
      const nameTo = name && name !== 'pill' && this.density !== 'compact' ? Math.min(right, wideRoom(name, NAME)[2]) : right;
      // a small tile with a bar is that much higher than the least there is
      const higher = this.density === 'phone' && has('.inside > .bar') ? 1.5 : 1;
      const height = rows === 1 ? 'var(--tile-height)' : `(var(--tile-height) * ${rows} + var(--tile-gap) * ${rows - 1})`;
      const side = (far: number): string => sideOf(name, far, height, higher);
      const [icon, aside] = name === 'pill' ? [most[0], most[2]] : [Math.min(left, most[0]), Math.min(right, most[2])];
      Object.assign(all, {
        '--_from-left': side(left), '--_from-top': `${top}%`, '--_from-right': side(right), '--_from-bottom': `${bottom}%`,
        '--_from-name': side(nameTo), '--_less': `${right - nameTo}cqw`, '--_from-icon': side(icon), '--_from-aside': side(aside), '--_high': `${100 - most[1] - most[3]}cqh`, '--_broad': `${100 - left - right}cqw`,
      });
    }
    this.handRoom(all);
  }

  /** What own CSS draws, and only that: nothing in it is touched or read out. */
  private renderInside(): TemplateResult | typeof nothing {
    if (this.drawn.draws) return nothing;
    if (this.template.draws) return html`<div class="inside" aria-hidden="true"><div class="backdrop" part=${this.inner('tile-backdrop')}></div>${this.template.renderFace()}${this.template.renderFoot(this.said, true)}</div>`;
    return html`<div class="outer inside" part=${this.inner('tile-inside')} aria-hidden="true">
      <div class="backdrop" part=${this.inner('tile-backdrop')}></div>${this.renderBehind()}${this.renderFace()}${this.extraIsControl ? nothing : this.renderExtra()}
    </div>`;
  }

  /** The plain tile unseen, for its size; the controls stand over their copy in it. */
  private renderKept(): TemplateResult | typeof nothing {
    if (this.template.draws) return this.template.renderControls(this.handed(SLIDER_PARTS));
    const extra = this.reached('none', () => this.renderExtra());
    const controls = this.extraIsControl && extra !== nothing;
    return html`<div class="keep" inert aria-hidden="true"><div class="face">${this.reached('none', () => this.renderFace())}</div>${controls ? nothing : extra}</div>
      ${controls ? html`<div class="place"><div class="keep" inert aria-hidden="true">${extra}</div><div class="held"><div class="over" part=${this.inner('tile-controls')}>${this.renderExtra()}</div></div></div>` : nothing}`;
  }

  /** Own CSS or a widget draws a tile like this one, but not in alarm: then it is the plain one, of which nothing has a name. */
  protected get nameless(): boolean {
    return (this.placeFree || this.drawn.wants) && this.view.state === 'danger';
  }

  override render() {
    return this.isFree ? this.reached('free', () => this.renderBox(true)) : this.renderPlain({ named: !this.nameless });
  }

  /** The tile as the dashboard draws it; not `named`, no own CSS reaches anything of it. */
  protected renderPlain({ named }: { named: boolean }): TemplateResult {
    return this.reached(named ? 'plain' : 'none', () => this.renderBox(false));
  }

  /** The name and the state, as a screen reader hears them: with what the dashboard says itself, where the words of the tile do not have it. */
  private heard(): string {
    const { view, said } = this;
    return said?.why !== 'real' || holds(view.ariaLabel.slice(view.name.length), said.text) ? view.ariaLabel : `${view.ariaLabel}, ${said.text}`;
  }

  /** The box is the same element in either drawing, as is what is touched: the focus stays, and so does what holding it does. */
  protected renderBox(free: boolean): TemplateResult {
    const { view } = this;
    const editing = this.editing;
    // a tap of its own switches nothing: then it is no switch for a screen reader either
    const toggles = view.tap === 'toggle' && !editing && this.gestures.tap.do === 'default';
    const extra = [this.ariaExtra(), tapText(this.gestures.tap, this.ctx.t)].filter(Boolean).join(', ');
    const heard = [this.heard(), extra].filter(Boolean).join(', ');
    const { draws, said } = this.template;
    const barred = this.drawn.draws && (this.said !== null || view.limit !== undefined || view.warn);
    const says = free && !draws && !this.drawn.draws && (this.said !== null || view.limit !== undefined);
    const nameless = this.reach === 'none';
    const { cut } = this;
    const shaped = cut ? (cut.mask === null ? ' shaped' : ' shaped masked') : '';
    return html`<div class=${`tile ${this.spec.kind}${free ? ' free' : ''}${draws ? ' templated' : ''}${this.drawn.draws ? ' by-widget' : ''}${barred ? ' barred' : ''}${shaped}${says ? ' says' : ''}${nameless ? ' nameless' : ''}${this.waitingClass}`} part=${nameless ? nothing : this.partNames()} @click=${(event: MouseEvent) => this.tapped(event)}>
      ${this.drawn.render()}${free ? this.renderInside() : this.renderBehind()}
      <div class=${free ? 'face touch' : 'face'} role="button" tabindex="0" aria-label=${editing ? this.editLabel(this.editName) : heard}
        aria-pressed=${toggles ? (view.state === 'on' ? 'true' : 'false') : nothing} aria-describedby=${this.describedBy}
        @keydown=${(event: KeyboardEvent) => this.onKey(event)}>${free ? nothing : this.renderFace()}</div>
      ${free ? this.renderKept() : this.renderExtra()}
      ${editing ? (this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`) : this.renderMore()}
      ${free ? this.renderLayer() : this.renderResizeHandle()}${this.renderHelp()}${said ? html`<span id="said" hidden>${said}</span>` : nothing}
    </div>`;
  }
}
