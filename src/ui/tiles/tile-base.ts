import { LitElement, css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { DeviceTileSpec, TileCols, TileRows, TileSpec } from '../../dashboard/types';
import { effectiveCols, effectiveRows } from '../../layout/tiles';
import { ruleText } from '../../smart/describe';
import { limitView } from '../../smart/limit-view';
import { tapDecision, tapText, type Places, type TapDecision } from '../../smart/tap';
import type { ShownDensity } from '../../theme/types';
import type { UiContext } from '../app/context';
import { phoneWide } from '../model/phone-tiles';
import { snapTileSize } from '../model/resize';
import { tileView, type TileState, type TileView } from '../model/tile-view';
import { LONG_PRESS_MS, observeLongPress } from '../parts/long-press';
import { HOLD_GO_MS } from '../parts/hold-button';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import { tileStatePart } from '../part-names';

/** Why the width of a tile on a phone cannot change: three values, alone in its section, a second row, a flow. */
export type SizeLock = 'multi' | 'alone' | 'rows' | 'flow';

/** A tap that starts a flow of its own: the app starts it, or first asks when the tile is of a guarded device. */
export interface FlowTapDetail { flowId: string; flowKind: 'flow' | 'advanced'; name: string; guardedBy: string | null; held: boolean }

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

  /** The store keys this tile listens to; a device tile listens to its device. */
  protected abstract deviceIds(): string[];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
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
    const away = this.ctx?.smart?.tile(this.spec.id)?.hidden === true;
    this.concealed = away && this.editing;
    if (!away || this.editing || (this.focused && !this.hidden)) {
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

  /** "Nu verborgen" and why, for the state line of a hidden tile while editing. */
  protected concealedText(): string {
    const { t } = this.ctx;
    const [first] = this.spec.show ?? [];
    const devices = Object.fromEntries(this.ctx.store.getDevices().map((device) => [device.id, device]));
    const own = 'deviceId' in this.spec ? this.spec.deviceId : null;
    return first ? t('tile.join', { a: t('smart.hiddenNow'), b: ruleText(first, t, devices, this.ctx.names?.() ?? {}, own) }) : t('smart.hiddenNow');
  }

  protected renderConcealed(): TemplateResult {
    return html`<span class="state concealed" part="tile-state"><mh-icon name="visibility_off"></mh-icon><span>${this.concealedText()}</span></span>`;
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

  private startResize(event: PointerEvent): void {
    if (!this.canResize || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.stopPropagation();
    event.preventDefault();
    this.stopResize?.();
    const measured = this.measureGrid();
    const startCols = this.currentCols();
    const startRows = this.currentRows();
    const minCols: 1 | 2 = this.spec.kind === 'multi' ? 2 : 1;
    const allowRows = this.spec.kind !== 'flow';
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
        minCols,
        allowRows,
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
    const minCols: 1 | 2 = this.spec.kind === 'multi' ? 2 : 1;
    const cols = (dCols === 0 ? Math.max(minCols, startCols) : Math.min(measured.maxCols, Math.max(minCols, startCols + dCols))) as TileCols;
    const rows = Math.min(3, Math.max(1, startRows + dRows)) as TileRows;
    if (cols === startCols && rows === startRows) return;
    if (this.density === 'compact' && rows === 1) this.restoreFaceFocus = true;
    this.emitResize(cols, rows, startRows);
  }

  private emitResize(cols: TileCols, rows: TileRows, startRows: TileRows): void {
    // more rows than were ever chosen are rows the tile asks for itself
    const keep = rows === startRows && startRows > 1 && this.spec.rows === undefined;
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
    if (this.widthWatch || typeof ResizeObserver === 'undefined') return;
    this.widthWatch = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? null;
      if (width === this.watchedWidth) return;
      this.watchedWidth = width;
      this.layoutAgain();
    });
    this.widthWatch.observe(this);
    this.ownerDocument.fonts?.addEventListener('loadingdone', this.layoutAgain);
  }

  private readonly layoutAgain = (): void => {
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
    :host([concealed]) { opacity: var(--state-stale); }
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

/** The styles every device tile shares, in both densities. */
export const deviceTileStyles = css`
  .tile {
    --_bg: var(--tile-bg); --_fg: var(--tile-fg); --_state: var(--tile-state-fg);
    position: relative; display: flex; flex-direction: column; gap: var(--space-10); min-width: 0; height: 100%;
    min-height: var(--tile-height); padding: var(--tile-pad); border-radius: var(--tile-radius);
    background: var(--_bg); color: var(--_fg); -webkit-user-select: none; user-select: none; text-align: left; cursor: pointer;
    box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline);
    transition: background-color var(--motion-effects), color var(--motion-effects), opacity var(--motion-effects),
      border-radius var(--motion-spatial), transform var(--motion-spatial);
  }
  :host([state="on"]) .tile {
    --_bg: var(--tile-on-bg); --_fg: var(--tile-on-fg); --_state: var(--tile-on-fg);
    --slider-fill: var(--tile-on-slider-fill); --slider-track: var(--tile-on-slider-track);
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
  :host([state="unavailable"]) .tile { --_bg: var(--tile-unavailable-bg); }
  :host([stale]) .tile { opacity: var(--state-stale); cursor: default; }
  .tile:hover { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }
  .tile:active:not(:has(mh-slider:active, .more:active, .controls:active)) { transform: scale(var(--press-scale)); border-radius: var(--tile-radius-pressed); }
  .tile:has(.face:focus-visible) { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .face { display: flex; flex-direction: column; flex: 1; min-width: 0; outline: none; }
  :host([wide]) .face { flex: 0 0 auto; }

  .head { display: flex; flex-direction: column; justify-content: space-between; gap: var(--space-10); flex: 1; min-width: 0; }
  :host([wide]) .head { flex-direction: row; align-items: center; justify-content: flex-start; flex: 0 0 auto; }
  .icon {
    flex: none; width: var(--tile-icon-box); height: var(--tile-icon-box); display: grid; place-items: center;
    background: var(--tile-icon-bg); color: var(--tile-icon-fg); clip-path: var(--shape-circle);
    transition: background-color var(--motion-effects), color var(--motion-effects), clip-path var(--motion-spatial);
    --icon-size: var(--icon-l);
  }
  :host([state="on"]) .icon { background: var(--tile-icon-on-bg); color: var(--tile-icon-on-fg); clip-path: var(--shape-cookie); }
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
  .limit { flex: none; --icon-size: var(--icon-xs); }

  .more {
    all: unset; box-sizing: border-box; position: absolute; top: var(--space-6); right: var(--space-6);
    width: var(--tile-more-size); height: var(--tile-more-size); display: grid; place-items: center;
    border-radius: var(--shape-full); color: var(--_state); cursor: pointer; opacity: 0;
    transition: opacity var(--motion-effects), background-color var(--motion-effects);
    --icon-size: var(--icon-m);
  }
  .grip { position: absolute; top: var(--space-8); right: var(--space-8); display: grid; color: var(--edit-handle-fg); --icon-size: var(--icon-m); touch-action: none; }
  :host([editing]) .tile { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); cursor: grab; }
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

  @media (prefers-reduced-motion: reduce) {
    :host([state="on"]) .icon, :host([state="danger"]) .icon, :host([state="warn"]) .icon { clip-path: var(--shape-circle); }
  }
`;

/**
 * A tile for one device. It shows the head (icon, name, state) as a button for assistive technology,
 * the "Meer" button for the device window, and whatever the kind adds; a tap does what the view says.
 */
export abstract class DeviceTileElement<S extends DeviceTileSpec = DeviceTileSpec> extends TileElement<S> {
  protected view!: TileView;
  /** What a tap does when the owner chose: checked against what there is now. */
  protected tap: TapDecision = { do: 'default' };
  private stopLongPress: (() => void) | null = null;
  /** The whole of why that did not fit the state line: the line then says only the limit, until another width. */
  private shortFor: string | null = null;

  static override styles: CSSResultGroup = [TileElement.styles, deviceTileStyles];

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
      const view = tileView(this.spec, device, this.ctx.t, this.ctx.busy(this.spec.deviceId));
      // the colours of the owner's limits go on top of what the device says
      this.view = limitView(view, this.spec, device, this.ctx.smart?.tile(this.spec.id), this.ctx.t);
      this.state = this.view.state;
      this.tap = this.spec.tap ? tapDecision(this.spec, this.view, device, this.places()) : { do: 'default' };
    }
  }

  /** The dashboards, flows and rooms there are now. */
  private places(): Places {
    const snapshot = this.ctx.store.getSnapshot();
    return {
      boards: this.ctx.widgets?.boards() ?? [], flows: snapshot?.flows ?? [],
      zones: Object.fromEntries(Object.values(snapshot?.zones ?? {}).map((zone) => [zone.id, zone.name])),
    };
  }

  protected override firstUpdated(): void {
    this.hold();
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.fitLimit();
  }

  /** A state line too narrow for why says only what the value is past: "onder 12 °C" for "Temperatuur · onder 12 °C". */
  private fitLimit(): void {
    const limit = this.view?.limit;
    if (!limit || this.concealed) return;
    this.watchLayout();
    if (this.shortFor === limit.text) return;
    const said = this.shadowRoot?.querySelector<HTMLElement>('.state .said');
    if (!said || (said.scrollWidth <= said.clientWidth + 1 && said.scrollHeight <= said.clientHeight + 1)) return;
    this.shortFor = limit.text;
    this.requestUpdate();
  }

  /** At another width or with other letters the whole of why is tried anew. */
  protected override layoutChanged(): void {
    this.shortFor = null;
  }

  /** Begins to watch, anew when it already did, for what holding the tile does. */
  protected hold(): void {
    this.stopLongPress?.();
    const box = this.shadowRoot?.querySelector<HTMLElement>('.tile');
    this.stopLongPress = box ? this.watchHold(box) : null;
  }

  /**
   * What holding the tile does: it opens the window of its device; on a guarded device with a flow of its own it starts
   * the flow at once, as holding does what the device does: as long as a guarded button is held, and never by a right
   * click, which opens the window. Returns how to stop.
   */
  protected watchHold(box: HTMLElement): () => void {
    const guardedFlow = (): boolean => this.tap.do === 'flow' && this.tap.guarded;
    return observeLongPress(box, (how) => {
      if (how === 'press' && this.tap.do === 'flow' && this.tap.guarded) this.startOwnFlow(this.tap, true);
      else this.openDevice();
    }, () => !this.editing, { ms: () => (guardedFlow() ? HOLD_GO_MS : LONG_PRESS_MS), pressOverMenu: guardedFlow });
  }

  /** Asks the app to start the flow of the tile's own tap; it asks first on a guarded device unless it was held. */
  private startOwnFlow(tap: Extract<TapDecision, { do: 'flow' }>, held: boolean): void {
    const detail: FlowTapDetail = { flowId: tap.flowId, flowKind: tap.flowKind, name: tap.name, guardedBy: tap.guarded ? this.view.name : null, held };
    this.dispatchEvent(new CustomEvent<FlowTapDetail>('tile-flow', { detail, bubbles: true, composed: true }));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopLongPress?.();
    this.stopLongPress = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // reattached after a move: the long press needs its listeners again
    if (this.hasUpdated && !this.stopLongPress) this.hold();
    if (this.hasUpdated) this.fitLimit();
  }

  protected openDevice(): void {
    this.ctx.actions.openDevice(this.spec.deviceId);
  }

  /** What a tap, Enter or space does. */
  protected activate(): void {
    const { spec, ctx, view, tap } = this;
    if (this.editing) this.openMenu();
    else if (tap.do === 'nothing') return;
    else if (tap.do === 'open') this.openDevice();
    else if (tap.do === 'flow') this.startOwnFlow(tap, false);
    else if (tap.do === 'board') ctx.widgets?.openBoard(tap.boardId);
    else if (view.tap === 'toggle' && (spec.kind === 'light' || spec.kind === 'switch')) ctx.actions.toggle(spec);
    else if (view.tap === 'press' && spec.kind === 'button') ctx.actions.press(spec.deviceId, spec.capabilityId);
    else this.openDevice();
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.activate();
  }

  protected renderHead(): TemplateResult {
    const { view } = this;
    const filled = view.state === 'on' || view.state === 'danger' || view.state === 'warn';
    return html`<div class="head">
      <span class="icon" part=${`tile-icon ${tileStatePart(view.state)}`}><mh-icon name=${view.icon} ?filled=${filled}></mh-icon></span>
      <span class="text"><span class="name" part=${`tile-name ${tileStatePart(view.state)}`}>${view.name}</span>${this.renderState()}</span>
    </div>`;
  }

  /** Why a value is past its limit, after a triangle for attention or a filled circle for an alarm: not by colour alone. */
  protected renderLimit(limit: NonNullable<TileView['limit']>): TemplateResult {
    const alarm = limit.level === 'alarm';
    const said = this.shortFor === limit.text ? limit.past : limit.text;
    return html`<span class="state" part=${`tile-state ${tileStatePart(this.view.state)}`}><mh-icon class="limit" name=${alarm ? 'error' : 'warning'} ?filled=${alarm}></mh-icon><span class="said">${said}</span></span>`;
  }

  protected renderState(): TemplateResult | typeof nothing {
    const { view } = this;
    if (this.concealed) return this.renderConcealed();
    if (view.limit) return this.renderLimit(view.limit);
    if (!view.stateText && !view.warn) return nothing;
    return html`<span class="state" part=${`tile-state ${tileStatePart(view.state)}`}>${view.warn ? html`<mh-icon class="warn" name="battery_alert" filled></mh-icon>` : nothing}<span>${view.stateText}</span></span>`;
  }

  /** The part names of the tile: what it is and its state, for own CSS. */
  private partNames(): string {
    return ['tile', this.localName === 'mh-flow-tile' ? 'flow' : '', tileStatePart(this.view.state), this.wide ? 'wide' : ''].filter(Boolean).join(' ');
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

  override render() {
    const { view } = this;
    const editing = this.editing;
    // a tap of its own switches nothing: then it is no switch for a screen reader either
    const toggles = view.tap === 'toggle' && !editing && this.tap.do === 'default';
    const extra = [this.ariaExtra(), tapText(this.tap, this.ctx.t)].filter(Boolean).join(', ');
    return html`<div class="tile ${this.spec.kind}" part=${this.partNames()} @click=${() => this.activate()}>
      ${this.renderBehind()}
      <div class="face" role="button" tabindex="0" aria-label=${editing ? this.editLabel(this.editName) : extra ? `${view.ariaLabel}, ${extra}` : view.ariaLabel}
        aria-pressed=${toggles ? (view.state === 'on' ? 'true' : 'false') : nothing}
        @keydown=${(event: KeyboardEvent) => this.onKey(event)}>${this.renderFace()}</div>
      ${this.renderExtra()}
      ${editing ? (this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`) : html`<button class="more hit" aria-label=${this.ctx.t('tile.more', { name: view.name })}
        @pointerdown=${(event: Event) => event.stopPropagation()}
        @click=${(event: Event) => { event.stopPropagation(); this.openDevice(); }}><mh-icon name="more_vert"></mh-icon></button>`}
      ${this.renderResizeHandle()}
    </div>`;
  }
}
