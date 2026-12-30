import { css, html, nothing, svg, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { TileRows, WidgetTileSpec } from '../../dashboard/types';
import { clockView, nextTick } from '../../widgets/clock';
import { widgetIcon, widgetName } from '../../widgets/catalog';
import type { WidgetFile } from '../../widgets/widget-file';
import type { WidgetInsets } from '../model/full-view';
import { ownWidgetId } from '../../widgets/widget-ref';
import type { OwnTrial } from './own-widget';
import type { WidgetInside } from './widget-inside';
import './own-widget';
import { lampOn } from '../../rooms/rooms';
import { daysUntil, gaugeShare, groupIds } from '../../widgets/more';
import { formatValue } from '../../i18n/format';
import type { ReadState } from '../../widgets/live-reads';
import { weatherAge, type Weather } from '../../widgets/weather';
import type { EnergyPeriod } from '../../widgets/energy';
import { weatherFace, weatherStyles } from './weather-face';
import { energyFace, energyStyles, type EnergyFit } from './energy-face';
import { calendarFace, calendarStyles } from './calendar-face';
import { calendarShow } from './calendar-show';
import { careFace, careLabel, careStyles } from './care-face';
import { careList, careOptions, type CareItem } from '../../widgets/care';
import './chart-face';
import { alsoParts, CHART_PARTS, FACE_INSIDE, tileStatePart } from '../part-names';
import type { Calendar } from '../../widgets/calendar';
import type { EnergyReport } from '../../widgets/energy';

/** The length of the arc of the gauge, in its own units: half a circle of radius 64. */
const ARC = Math.PI * 64;
/** How much of a row a widget may need beyond its rows before it gets another one. */
const ROW_SLACK = 0.25;
/** The widgets whose face keeps asking the hub while it is there. */
const READS_FROM_HUB: ReadonlySet<string> = new Set(['chart', 'mood', 'logic', 'people', 'timeline', 'list']);
import './app-widget';
import './mood-face';
import './list-face';
import './logic-face';
import './people-face';
import './timeline-face';
import { ICONS, type IconName } from '../icons/icons';
import { deviceTileStyles, TileElement } from './tile-base';
import { phoneWide, SECOND_ROW, secondRow } from '../model/phone-tiles';
import { ownNames } from '../model/own-name';
import { widgetSpan, type SizeBounds } from '../model/resize';
import { widgetFreedom } from '../model/widget-freedom';
import { checkKey } from '../model/inside-check';
import { FREES_FROM } from '../../theme/css/free-places';
import { FREE_STATE } from '../../theme/css/parts';
import { WatchedPlay } from '../own-play';
import { holdsFocus } from '../parts/focus-trap';
import { FilledTexts, type TextUse } from '../parts/filled-text';
import '../parts/icon';

let inside: typeof WidgetInside | null = null;
let coming: Promise<void> | null = null;
/** Fetches all that it takes for own CSS to draw the inside of a widget: nobody waits for that where it draws none. */
export function loadInside(): Promise<void> {
  coming ??= import('./widget-inside').then((module) => { inside = module.WidgetInside; }, () => { coming = null; });
  return coming;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** The text of a note with values in it. */
const noteUse = (spec: WidgetTileSpec): TextUse => ({ value: spec.widget === 'note' ? spec.values : undefined, place: 'note' });
/** The period an energy widget shows; today unless another is chosen. */
const periodOf = (spec: WidgetTileSpec): EnergyPeriod => (spec.settings['period'] === 'week' || spec.settings['period'] === 'month' ? spec.settings['period'] : 'day');

/**
 * A widget on a dashboard: the clock, a note, a link to another dashboard, an own widget or one of another app.
 * It is a tile like the others: same shape, colours and sizes. While editing a tap opens its menu and does nothing else.
 */
export class MhWidgetTile extends TileElement<WidgetTileSpec> {
  static override properties: PropertyDeclarations = { now: { state: true }, full: { type: Boolean, reflect: true }, edge: { type: Boolean, reflect: true }, insets: { attribute: false }, proof: { attribute: false } };

  declare now: Date;
  /** Its own widget fills the whole screen: nothing of a tile is drawn around it. */
  declare full: boolean;
  /** Its own widget goes on to the lower edge of the screen, in a window from below. */
  declare edge: boolean;
  /** The room that widget has to leave for what the dashboard draws over it; null for a usual tile. */
  declare insets: WidgetInsets | null;
  /** Its own widget is tried out where it is made; null on a dashboard. */
  declare proof: OwnTrial | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.spec ? [noteUse(this.spec)] : []) });

  constructor() {
    super();
    this.now = new Date();
    this.full = false;
    this.edge = false;
    this.insets = null;
    this.proof = null;
    new WatchedPlay(this, () => this.hasUpdated && this.isFree);
  }

  static override styles: CSSResultGroup = [TileElement.styles, deviceTileStyles, weatherStyles, energyStyles, calendarStyles, careStyles, css`
    :host([hidden]) { display: none; }
    .tile { cursor: default; }
    :host([editing]) .tile { cursor: grab; }
    .why { position: absolute; inset-inline: var(--tile-pad); bottom: var(--space-6); padding: var(--space-2) var(--space-6); border-radius: var(--shape-sm); background: var(--tile-bg); color: var(--tile-fg); }
    .tile:active { transform: none; border-radius: var(--tile-radius); }
    .face { justify-content: center; gap: var(--space-4); }
    button.face { all: unset; box-sizing: border-box; display: flex; flex-direction: column; flex: 1; min-width: 0; cursor: pointer; }
    button.face:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); border-radius: var(--tile-radius); }
    /* a calendar opens its window from anywhere on it; its lists stay lists, under a button that covers them */
    .tile:has(> button.open) { position: relative; }
    button.open { all: unset; position: absolute; inset: 0; border-radius: var(--tile-radius); cursor: pointer; }
    button.open:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }

    .time { font-size: var(--widget-clock-size); line-height: var(--type-greeting-line); font-weight: var(--weight-medium); letter-spacing: var(--tracking-display); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .date { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); color: var(--_state); }
    .clock-wide { display: flex; flex-direction: row; align-items: center; gap: var(--space-20); }
    .clock-wide .time { font-size: var(--widget-clock-wide-size); }
    .days { display: grid; gap: var(--space-2); min-width: 0; }
    .weekday { font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); }

    .note { justify-content: flex-start; gap: var(--space-10); }
    .note .head { flex: 0 0 auto; flex-direction: row; align-items: center; justify-content: flex-start; }
    .note .text { font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); white-space: pre-line; overflow-wrap: anywhere;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--widget-note-lines); overflow: hidden; }
    :host([wide]) .note .text { -webkit-line-clamp: var(--widget-note-wide-lines); }
    .tile.accent { --_bg: var(--widget-note-accent-bg); --_fg: var(--widget-note-accent-fg); --_state: var(--widget-note-accent-fg); }
    .tile.accent .icon { background: var(--widget-note-accent-icon-bg); color: var(--widget-note-accent-icon-fg); }

    .link { justify-content: space-between; }
    .link .bottom { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--space-10); min-width: 0; }
    .arrow { flex: none; width: var(--tile-icon-box); height: var(--tile-icon-box); display: grid; place-items: center; border-radius: var(--shape-full);
      background: var(--widget-link-arrow-bg); color: var(--widget-link-arrow-fg); --icon-size: var(--icon-l); }
    .tile:has(button.face:hover) { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }
    .own { padding: 0; overflow: hidden; outline: none; }
    .own:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    :host([edge]) .tile.own { border-end-start-radius: 0; border-end-end-radius: 0; }
    /* over a photo it keeps the pane that a widget is drawn to lie on, also where the room is for the ring of an alarm around it */
    :host([full]) .tile.own { padding: 0; border-radius: 0; background: var(--photo-full-bg, none); box-shadow: 0 0 0 var(--full-alarm-ring-width) var(--photo-full-bg, transparent); transform: none; }
    .gauge { align-items: center; justify-content: center; gap: var(--space-2); }
    .gauge svg { width: 100%; max-width: var(--widget-gauge-width); height: auto; display: block; }
    .gauge path { fill: none; stroke-width: var(--widget-gauge-stroke); stroke-linecap: round; }
    .gauge .track { stroke: var(--widget-gauge-track); }
    .gauge .fill { stroke: var(--widget-gauge-fill); transition: stroke-dashoffset var(--motion-spatial); }
    .gauge .reading { margin-top: calc(-1 * var(--widget-gauge-lift)); font-size: var(--type-value-size); line-height: var(--type-value-line); font-weight: var(--weight-strong); font-variant-numeric: tabular-nums; }
    .gauge .unit { font-size: var(--type-label-m-size); font-weight: var(--weight-medium); margin-left: var(--space-2); }
    .countdown { justify-content: space-between; gap: var(--space-10); }
    .countdown .head { flex: 0 0 auto; flex-direction: row; align-items: center; justify-content: flex-start; }
    .countdown .days { display: flex; align-items: baseline; gap: var(--space-8); flex-wrap: wrap; }
    button.face:disabled { cursor: default; opacity: var(--state-disabled-content); }
    @media (prefers-reduced-motion: reduce) { .gauge .fill { transition: none; } }
    .missing { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--widget-missing-border); }

    /* on a phone and when compact, everything stands under each other, smaller */
    :host([density="compact"]) .note .text, :host([density="phone"]) .note .text { -webkit-line-clamp: 2; }
    :host([data-rows="2"]) .note .text { -webkit-line-clamp: var(--widget-note-tall-lines); }
    :host([data-rows="3"]) .note .text { -webkit-line-clamp: var(--widget-note-extra-lines); }
    :host([panel]) .note .text { -webkit-line-clamp: unset; overflow: auto; }
    :host([panel]) .tile, :host([density="compact"][data-rows]) .tile { flex-direction: column; align-items: stretch; }
    :host([panel]) .tile { flex: 1; min-height: 0; }
    :host([panel]) .tile.own, :host([data-rows]) .tile.own { display: flex; flex-direction: column; }
    :host([panel]) :is(mh-own-widget, mh-app-widget), :host([data-rows]) :is(mh-own-widget, mh-app-widget) { flex: 1; min-height: 0; }
    /* a list is as wide and as high as its tile, also as one button; it goes on working without a connection */
    :host .tile.list { flex-direction: column; align-items: stretch; }
    :host .tile.list > button.face { flex: 1 1 auto; }
    :host([stale]) .tile.list { opacity: 1; }
    .tile.list.fill { overflow: hidden; }
    /* only a line answers a tap, not the tile */
    .tile.list:hover { background: var(--_bg); }
    :host .tile.list:active { transform: none; border-radius: var(--tile-radius); }
    /* the clock and the countdown; the times of a calendar keep their own size */
    :host([density="phone"]) :is(.clock, .countdown) .time { font-size: var(--type-value-size); }
    :host([density="phone"]) .date, :host([density="phone"]) .name { font-size: var(--type-label-m-size); }
    :host([density="phone"]) .gauge .reading { font-size: var(--type-title-size); margin-top: calc(-1 * var(--widget-gauge-lift) / 2); }

    /* a frame of another maker fills its tile, whatever room own CSS leaves in others */
    .tile.own[part] { padding: 0 !important; }
  `];

  /** The gauge follows its device, a group its devices, maintenance every device. */
  protected deviceIds(): string[] {
    if (!this.spec) return [];
    if (this.spec.widget === 'care') return this.ctx?.store.getDevices().map((device) => device.id) ?? [];
    if (this.spec.widget === 'gauge') return typeof this.spec.settings['device'] === 'string' ? [this.spec.settings['device']] : [];
    return this.spec.widget === 'group' ? groupIds(this.spec.settings['devices']) : [];
  }

  private get choice(): { seconds: boolean; date: boolean } {
    return { seconds: this.spec.settings['seconds'] === true, date: this.spec.settings['date'] !== false };
  }

  /** What the widget shows of the hub (the weather, a period of energy), and how to stop listening to it. */
  protected read: ReadState<unknown> | null = null;
  private watching: { key: string; stop(): void } | null = null;

  /** Listens to what the widget shows of the hub while it is on the page; another period is another source. */
  private watch(): void {
    const key = !this.isConnected || !this.spec || !this.ctx ? null
      : this.spec.widget === 'weather' ? 'weather' : this.spec.widget === 'calendar' ? 'calendar' : this.spec.widget === 'energy' ? `energy:${periodOf(this.spec)}` : null;
    if (this.watching?.key === key) return;
    this.watching?.stop();
    this.watching = null;
    this.read = null;
    const source = key === null ? undefined : key === 'weather' ? this.ctx.widgets?.weather : key === 'calendar' ? this.ctx.widgets?.calendar : this.ctx.widgets?.energy?.(periodOf(this.spec));
    if (!key || !source) return;
    const stop = (source as { listen(listener: (state: ReadState<unknown>) => void): () => void }).listen((state) => { this.read = state; this.requestUpdate(); });
    this.watching = { key, stop };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.watch();
    this.tick();
    this.addEventListener('widget-height', this.onHeight);
    this.addEventListener('face-fault', this.onFault);
    this.addEventListener('widget-anew', this.onAnew);
    if (this.hasUpdated) this.followInside();
  }

  /**
   * A widget that asks for more height than a tile spans as many rows as it needs, so the tiles beside it stand under
   * each other instead of stretching. A little more than a row is still one row; from a quarter on, it is the next.
   * A widget that measured what lies inside the padding of the tile (`inside`) gets that padding added. A list with a
   * height of its own asks for the least it can do with, one line and the way to the rest: there a little less is nothing.
   */
  private readonly onHeight = (event: Event): void => {
    const detail = (event as CustomEvent<{ px: number; inside?: boolean }>).detail;
    const px = detail?.px;
    if (typeof px !== 'number' || !Number.isFinite(px)) return;
    const style = getComputedStyle(this);
    const row = parseFloat(style.getPropertyValue('--tile-height'));
    const gap = parseFloat(style.getPropertyValue('--tile-gap')) || 0;
    if (!(row > 0)) return;
    const box = detail.inside === true ? this.renderRoot.querySelector('.tile') : null;
    const boxStyle = box ? getComputedStyle(box) : null;
    const pad = boxStyle ? (parseFloat(boxStyle.paddingTop) || 0) + (parseFloat(boxStyle.paddingBottom) || 0) : 0;
    const rows = Math.max(1, Math.ceil((px + pad + gap) / (row + gap) - (this.spec?.widget === 'list' && this.chosenRows >= 2 ? 0 : ROW_SLACK)));
    this.autoRows = rows;
    this.applyRowSpan();
    this.requestUpdate();
  };

  /**
   * Its own widget starts anew, with other settings or another version of its file: it asks for its height again, from the
   * width it has without. Not when the tile only moves on the page, for becoming wide can be what moved it.
   */
  private readonly onAnew = (): void => {
    this.autoRows = 1;
    this.grew = false;
    this.requestUpdate();
  };

  /** How many rows of tiles the widget content itself asked for. */
  private autoRows = 1;
  /**
   * On a phone: the tile became wide because its own widget, which hears its size, asked for more height. It stays wide
   * then: a widget that is low when it is wide would make it narrow again, and so on without end.
   */
  private grew = false;
  /** How far the number of a narrow energy widget gives way, so that nothing of it is cut off. */
  private energyFit: EnergyFit = 0;
  /** The number it gave way for, and the density: another, like another width, is tried whole again. */
  private energyFitFor: string | null = null;

  private get effectiveRows(): number {
    return Math.max(this.autoRows, this.spec?.rows ?? 1);
  }

  /** The rows the owner chose with a free size; absent is one. */
  private get chosenRows(): number {
    return this.spec?.rows ?? 1;
  }

  /**
   * The columns and rows an own widget has: those chosen for its tile, or of now while the corner is dragged. Rows it asks
   * for itself by its height are none: it would draw itself for what it only just asked. So is the width that these give
   * it on a phone, unless it keeps that.
   */
  private get place(): { cols: number; rows: number } {
    const wide = phoneWide(this.spec, this.alone) || this.panel || this.chosenRows > 1 || this.grew;
    return { cols: this.density === 'phone' ? (wide ? 2 : 1) : this.currentCols(), rows: this.resizePreview?.rows ?? this.chosenRows };
  }

  private get compactFace(): boolean {
    return this.density === 'compact' && this.chosenRows < 2 && !this.panel;
  }

  private applyRowSpan(): void {
    if (!this.spec) return;
    if (this.panel) {
      this.removeAttribute('data-rows');
      this.style.removeProperty('grid-row');
      return;
    }
    if (this.resizePreview !== null) {
      this.style.removeProperty('grid-row');
      return;
    }
    const total = this.effectiveRows;
    // with no rows chosen, the rows the widget asks for itself leave the section around it as it was before free sizes
    if (this.chosenRows < 2) {
      this.removeAttribute('data-rows');
      if (total > 1) this.style.setProperty('grid-row', `span ${total}`);
      else this.style.removeProperty('grid-row');
      return;
    }
    if (total > 3) {
      this.removeAttribute('data-rows');
      this.style.setProperty('grid-row', `span ${total}`);
    } else if (total === 2 || total === 3) {
      this.dataset['rows'] = String(total);
      this.style.removeProperty('grid-row');
    } else {
      this.removeAttribute('data-rows');
      this.style.removeProperty('grid-row');
    }
  }

  protected override syncSizeAttributes(): void {
    super.syncSizeAttributes();
    this.applyRowSpan();
  }

  /** An own widget says in its file which sizes it can have. */
  protected override sizeBounds(): SizeBounds {
    return widgetSpan(this.spec, this.ctx.widgets?.own?.()) ?? super.sizeBounds();
  }

  protected override currentRows(): TileRows {
    return Math.min(3, Math.max(1, this.resizePreview?.rows ?? this.effectiveRows)) as TileRows;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener('widget-height', this.onHeight);
    this.removeEventListener('widget-anew', this.onAnew);
    this.watching?.stop();
    this.watching = null;
    this.inner?.stop();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The clock follows the clock of the device, to the minute (or the second). */
  private tick(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (!this.spec || !['clock', 'countdown', 'calendar', 'timeline'].includes(this.spec.widget) || !this.isConnected) return;
    this.now = new Date();
    // a countdown changes at midnight; a calendar on the minute, when what is over goes; a timeline says "3 min"
    const wait = this.spec.widget === 'clock' ? nextTick(this.now, this.choice.seconds)
      : this.spec.widget === 'calendar' || this.spec.widget === 'timeline' ? nextTick(this.now, false)
        : new Date(this.now.getFullYear(), this.now.getMonth(), this.now.getDate() + 1).getTime() - this.now.getTime();
    this.timer = setTimeout(() => this.tick(), wait);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('spec') && changed.get('spec')?.widget !== this.spec?.widget) this.autoRows = 1;
    // a widget that reads the hub, such as the weather or the timeline, has a second row when wide and asked for;
    // a chart measures what it shows, as an own widget does
    if (this.spec && SECOND_ROW[this.spec.widget] !== undefined && this.spec.widget !== 'chart') {
      this.autoRows = secondRow(this.spec, this.density) ? 2 : 1;
    }
    // chosen anew, or on another screen, it starts from its own width again
    if (changed.has('density') || (changed.has('spec') && JSON.stringify(changed.get('spec')) !== JSON.stringify(this.spec))) this.grew = false;
    super.willUpdate(changed);
    this.watch();
    if (this.spec && this.ctx) this.prepareInside();
    // on a phone a tall widget takes the whole width, as Homey shows widgets there; everything else follows under it
    if (this.spec && this.density === 'phone' && !this.wide) {
      if (this.autoRows > 1 && this.ctx && this.ownWidget()?.version === 2) this.grew = true;
      if (this.hasSecondRow() || this.spec.widget === 'list') this.wide = true;
    }
    if (changed.has('spec')) this.tick();
    if (this.spec && this.ctx && this.spec.widget === 'group') {
      const devices = groupIds(this.spec.settings['devices']).flatMap((id) => this.ctx.store.getDevice(id) ?? []);
      this.state = devices.some(lampOn) ? 'on' : 'neutral';
    }
    if (this.spec && this.ctx && this.spec.widget === 'care') {
      this.care = careList(this.ctx.store.getDevices(), careOptions(this.spec.settings));
      // attention, never alarm: a flat battery is no danger. On what own CSS draws it is in the layer of the dashboard
      this.state = this.care.length > 0 && !this.isFree ? 'warn' : 'neutral';
    }
    if (this.spec && this.ctx) {
      // while sizing it stays away: it takes no place on the phone
      this.hidden = this.byRules || ((!this.editing || this.sizing) && this.isGone);
    }
    const { wasFree } = this;
    this.wasFree = this.spec !== undefined && this.ctx !== undefined && this.isFree;
    this.focusStays = this.wasFree !== wasFree && this.hasUpdated && holdsFocus(this);
  }

  /** What a maintenance widget lists now. */
  private care: CareItem[] = [];

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.focusStays && !this.shadowRoot!.activeElement) this.focus();
    this.fitEnergy();
    this.followInside();
  }

  // ----- an inside that own CSS draws -----

  /** It was drawn by own CSS the last time, and had the focus when that changed: its button is another one then. */
  private wasFree = false;
  private focusStays = false;
  /** What draws and measures that inside, from the first time that own CSS draws one here. */
  private inner: WidgetInside | null = null;

  /** Gets it when own CSS is to draw. Until it is there the widget stays the plain one. */
  private prepareInside(): void {
    if (this.inner || !this.asksFree) return;
    if (inside) this.inner = new inside(this);
    else void loadInside().then(() => { if (inside) this.requestUpdate(); });
  }

  /** What the face of a widget with a shadow tree of its own said last, and of which widget. */
  private faceFault: string | null = null;
  private readonly onFault = (event: Event): void => {
    event.stopPropagation();
    const fault = (event as CustomEvent<boolean>).detail ? this.spec.widget : null;
    if (fault === this.faceFault) return;
    this.faceFault = fault;
    this.requestUpdate();
  };

  /** It says that something went wrong, or that what it shows is of a while ago: own CSS could hide that, so then the plain widget says it. */
  private get saysFault(): boolean {
    const { widget } = this.spec;
    if (['weather', 'calendar', 'energy'].includes(widget)) {
      const { value, error } = this.read ?? { value: null, error: null };
      if (value === null) return error !== null;
      return widget === 'weather' ? weatherAge(value as Weather, Date.now()) !== 'fresh' : widget === 'calendar' && (value as Calendar).calendars.some(({ problem }) => problem !== null);
    }
    return this.faceFault === widget;
  }

  private followInside(): void {
    this.inner?.follow(this.spec && this.ctx?.box && this.isFree ? {
      box: this.ctx.box, whole: this.whole, editing: this.editing, states: this.innerStates, state: this.statePart, key: this.insideKey, kind: this.spec.kind,
    } : null);
  }

  /** Whether own CSS can name it: nobody could reach a widget in version 1, and what was written then keeps doing what it did. One that fills the screen is no tile. */
  private get named(): boolean {
    return (this.ctx.box?.version ?? 0) >= FREES_FROM && !this.full;
  }

  /** Own CSS draws all of it, or only what lies behind it and its head. */
  private get whole(): boolean {
    return widgetFreedom(this.spec.widget) === 'whole';
  }

  /** Under what is kept what measuring its inside found: all that makes it lie another way. */
  private get insideKey(): string {
    const size = this.panel ? 'panel' : this.density === 'phone' ? (this.wide ? 'wide' : 'single') : `${this.currentCols()}x${this.currentRows()}`;
    return checkKey({ css: this.ctx.box?.cssKey ?? '', density: this.density, kind: this.spec.kind, size: `${this.spec.widget}:${size}` });
  }

  /** Own CSS draws of it now. */
  private get isFree(): boolean {
    return this.inner !== null && this.asksFree;
  }

  /** Own CSS is to draw of it: not while it is hidden, nor when what it shows is gone, nor where it was measured to go wrong. */
  private get asksFree(): boolean {
    const box = this.ctx.box;
    if (!box || !this.named || this.concealed || this.isGone || this.saysFault) return false;
    const { free: { tile }, fell } = box;
    return (tile === 'all' || tile.includes(this.spec.kind)) && (fell.size === 0 || !fell.has(this.insideKey));
  }

  /** The state it says of itself, whoever draws it. */
  private get statePart(): string {
    return tileStatePart(this.spec.widget === 'care' && this.care.length > 0 ? 'warn' : this.state);
  }

  /** What its box is for own CSS. */
  private get ownPart(): string | typeof nothing {
    return this.named ? ['tile', this.statePart, this.wide ? 'wide' : '', `kind-${this.spec.kind}`].filter(Boolean).join(' ') : nothing;
  }

  /** What a part of its inside can be told apart by, after its name. */
  private get innerStates(): string {
    return [this.statePart, this.wide ? 'wide' : '', FREE_STATE, `kind-${this.spec.kind}`].filter(Boolean).join(' ');
  }

  /** The same for the head of a widget that stays what it is. */
  private get behindStates(): string {
    return this.isFree ? this.innerStates : '';
  }

  /** What a face in a shadow tree of its own passes up: its own names always, and those of what own CSS draws of it only then. */
  private passes(own: string): string {
    return this.isFree ? alsoParts(own, FACE_INSIDE) : own;
  }

  /**
   * A number of energy too wide for a narrow tile lets the bolt go, then is set smaller: measured, as the browser lays it
   * out. A wide tile has its chart and its line to give way.
   */
  private fitEnergy(): void {
    const face = this.spec?.widget === 'energy' && !this.wide ? this.shadowRoot?.querySelector<HTMLElement>('.face.energy') : null;
    const number = face?.querySelector('.kwh')?.textContent ?? null;
    const unit = face?.querySelector('.unit') ?? null;
    if (!face || number === null || !unit) {
      // wide, loading or gone: when a narrow number is back, it is tried whole again
      this.energyFitFor = null;
      return;
    }
    this.watchLayout();
    const fitFor = `${this.density} ${number}`;
    if (fitFor !== this.energyFitFor) {
      this.energyFitFor = fitFor;
      if (this.energyFit !== 0) {
        this.energyFit = 0;
        this.requestUpdate();
        return;
      }
    }
    // it sticks out sideways; on one line its kWh is cut short instead
    const over = face.scrollWidth > face.clientWidth + 1 || unit.scrollWidth > unit.clientWidth + 1;
    if (this.energyFit < 2 && over) {
      this.energyFit = this.energyFit === 0 ? 1 : 2;
      this.requestUpdate();
    }
  }

  protected override layoutChanged(): void {
    this.energyFit = 0;
  }

  /** What it shows is no longer there: the dashboard it leads to, or its own file. */
  private get isGone(): boolean {
    return this.spec.widget === 'board' ? this.target() === undefined : ownWidgetId(this.spec.widget) !== null && this.ownWidget() === undefined;
  }

  /** The dashboard a link leads to, when it is there. */
  private target() {
    const id = text(this.spec.settings['board']);
    return this.ctx.widgets?.boards().find((board) => board.id === id);
  }

  private get name(): string {
    return widgetName(this.spec, this.ctx.t, ownNames(this.ctx.widgets?.own?.(), this.ctx.t.language));
  }

  protected shownName(): string {
    return this.name;
  }

  protected override hasSecondRow(): boolean {
    return this.effectiveRows > 1 || this.grew || this.spec.widget === 'list';
  }

  /** While editing: one button that opens the menu of the tile. `drawn`: what lies in it for own CSS to draw. */
  private editFace(content: TemplateResult, extraClass = '', drawn: TemplateResult = content): TemplateResult {
    return this.renderBox(html`<button class="face" aria-label=${this.editLabel(this.name)} @click=${() => this.openMenu()}>${content}</button>`, extraClass, drawn, html`
      ${this.concealed ? html`<span class="why">${this.renderConcealed()}</span>` : nothing}
      ${this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`}
      ${this.renderResizeHandle()}`);
  }

  /**
   * The box of the tile with the widget in it. Where own CSS draws: `drawn`, what the widget shows without anything to touch,
   * lies under the widget itself; of one that stays what it is only the backdrop does.
   */
  private renderBox(content: TemplateResult, extraClass: string, drawn: TemplateResult, more: TemplateResult | typeof nothing = nothing): TemplateResult {
    const { isFree, whole } = this;
    const kind = ['tile', extraClass, isFree ? 'free' : ''].filter(Boolean).join(' ');
    // one that stays what it is goes on where it was, with what is typed in it, when own CSS comes or goes
    if (!isFree || !whole) return html`<div class=${kind} part=${this.ownPart}>${content}${more}${isFree ? this.inner!.behind(this.innerStates) : nothing}</div>`;
    const says = { warned: this.spec.widget === 'care' && this.care.length > 0 ? html`<div class="face ${this.careKind}">${this.careContent()}</div>` : null, veiled: this.spec.widget === 'group' && !this.editing && this.isIdle };
    return html`<div class=${kind} part=${this.ownPart}>${this.inner!.around(content, more, drawn, this.innerStates, says)}</div>`;
  }

  private renderClock(): TemplateResult {
    const { t } = this.ctx;
    const view = clockView(this.now, t.locale, this.choice);
    // what is shown, not what is stored: on a phone only as wide as its width there says
    const wide = this.wide;
    const body = wide
      ? html`<div class="face clock clock-wide" role="group" aria-label=${t('widget.clockLabel', { name: this.name, time: view.label })}>
          <span class="time" aria-hidden="true">${view.time}</span>${view.weekday ? html`<span class="days" aria-hidden="true"><span class="weekday">${view.weekday}</span><span class="date">${view.long}</span></span>` : nothing}</div>`
      : html`<div class="face clock" role="group" aria-label=${t('widget.clockLabel', { name: this.name, time: view.label })}>
          <span class="time" aria-hidden="true">${view.time}</span>${view.short ? html`<span class="date" aria-hidden="true">${view.short}</span>` : nothing}</div>`;
    return this.editing ? this.editFace(body) : this.renderBox(body, '', body);
  }

  private renderNote(): TemplateResult {
    const accent = this.spec.settings['accent'] === true;
    const typed = text(this.spec.settings['text']);
    const said = this.texts.fill(noteUse(this.spec), typed);
    const body = html`<div class="face note" role="group" aria-label=${this.name}>
      <div class="head"><span class="icon"><mh-icon name=${widgetIcon(this.spec)} ?filled=${accent}></mh-icon></span><span class="name">${this.name}</span></div>
      ${said ? html`<div class="text">${said}</div>` : nothing}
    </div>`;
    const kind = accent ? 'accent' : '';
    return this.editing ? this.editFace(body, kind) : this.renderBox(body, kind, body);
  }

  private renderLink(): TemplateResult {
    const { t } = this.ctx;
    const board = this.target();
    const name = this.spec.label ?? board?.name ?? t('widget.boardGone');
    const icon: IconName = this.spec.icon && Object.hasOwn(ICONS, this.spec.icon) ? this.spec.icon as IconName
      : board && Object.hasOwn(ICONS, board.icon) ? board.icon as IconName : 'dashboard';
    const content = html`<span class="icon"><mh-icon name=${icon}></mh-icon></span>
      <span class="bottom"><span class="text"><span class="name">${name}</span><span class="state">${t('widget.boardKind')}</span></span><span class="arrow"><mh-icon name="arrow_forward"></mh-icon></span></span>`;
    const drawn = html`<span class="link face">${content}</span>`;
    if (this.editing) return this.editFace(drawn, board ? '' : 'missing');
    return this.renderBox(html`<button class="face link" aria-label=${t('widget.openBoard', { name })} @click=${() => { if (board) this.ctx.widgets?.openBoard(board.id); }}>${content}</button>`, '', drawn);
  }

  /** The file of the own widget this tile shows, when the house has it. */
  private ownWidget(): WidgetFile | undefined {
    const id = ownWidgetId(this.spec.widget);
    return id === null ? undefined : this.ctx.widgets?.own?.().find((widget) => widget.id === id);
  }

  /** A widget of another maker, in a frame of its own: own CSS only draws what lies behind that. */
  private renderFrame(frame: TemplateResult): TemplateResult {
    const { isFree } = this;
    return html`<div class="tile own${isFree ? ' free' : ''}" part=${this.ownPart} tabindex="-1">${frame}
      ${this.editing && !this.sizing && !this.panel ? html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>` : nothing}${this.editing ? this.renderResizeHandle() : nothing}
      ${isFree ? this.inner!.behind(this.innerStates) : nothing}</div>`;
  }

  private renderOwn(): TemplateResult {
    const fill = this.panel || this.chosenRows >= 2;
    if (this.spec.widget.startsWith('app:')) {
      return this.renderFrame(html`<mh-app-widget .spec=${this.spec} .ctx=${this.ctx} ?editing=${this.editing} ?fill=${fill} .coverLabel=${this.sizing ? this.editLabel(this.name) : null} @cover-tap=${() => this.openMenu()}></mh-app-widget>`);
    }
    const widget = this.ownWidget();
    const { t } = this.ctx;
    if (!widget) {
      // only while editing, so it can be taken away
      return this.editFace(html`<span class="face"><span class="head"><span class="icon"><mh-icon name="widgets"></mh-icon></span>
        <span class="text"><span class="name">${widgetName(this.spec, t)}</span><span class="state">${t('widget.missing')}</span></span></span></span>`, 'missing');
    }
    const { cols, rows } = this.place;
    return this.renderFrame(html`<mh-own-widget .spec=${this.spec} .ctx=${this.ctx} .widget=${widget} .cols=${cols} .rows=${rows} .panel=${this.panel} ?full=${this.full} .insets=${this.insets} .proof=${this.proof} ?editing=${this.editing} ?fill=${fill} .coverLabel=${this.sizing ? this.editLabel(this.name) : null}
      @cover-tap=${() => this.openMenu()} @widget-leave=${() => this.renderRoot.querySelector<HTMLElement>('.own')?.focus()}></mh-own-widget>`);
  }

  private renderGauge(): TemplateResult {
    const { t } = this.ctx;
    const { settings } = this.spec;
    const device = typeof settings['device'] === 'string' ? this.ctx.store.getDevice(settings['device']) : undefined;
    const cap = device && typeof settings['capability'] === 'string' && Object.hasOwn(device.capabilities, settings['capability']) ? device.capabilities[settings['capability']] : undefined;
    const value = typeof cap?.value === 'number' ? cap.value : null;
    const min = typeof settings['min'] === 'number' ? settings['min'] : 0;
    const max = typeof settings['max'] === 'number' ? settings['max'] : 100;
    const share = gaugeShare(value, min, max) ?? 0;
    const shown = formatValue(cap, 'tile', t);
    const number = value === null ? '–' : shown.text;
    const name = this.spec.label ?? device?.name ?? t('widget.gauge.none');
    const label = value === null ? name : `${name}, ${number}${shown.unit ? ` ${shown.unit}` : ''}`;
    const body = html`<div class="face gauge" role="img" aria-label=${label}>
      <svg viewBox="0 0 150 84" aria-hidden="true">${svg`<path class="track" d="M11 76 A64 64 0 0 1 139 76"/><path class="fill" d="M11 76 A64 64 0 0 1 139 76" stroke-dasharray=${ARC} stroke-dashoffset=${ARC * (1 - share)}/>`}</svg>
      <span class="reading" aria-hidden="true"><span class="number">${number}</span>${value !== null && shown.unit ? html`<span class="unit">${shown.unit}</span>` : nothing}</span>
      <span class="date" aria-hidden="true">${name}</span></div>`;
    return this.editing ? this.editFace(body) : this.renderBox(body, '', body);
  }

  private renderCountdown(): TemplateResult {
    const { t } = this.ctx;
    const days = daysUntil(this.spec.settings['date'], this.now);
    const big = days === null ? '–' : days === 0 ? t('widget.countdown.today') : String(Math.abs(days));
    const line = days === null ? t('widget.countdown.none') : days === 0 ? '' : days === 1 ? t('widget.countdown.day') : days === -1 ? t('widget.countdown.agoOne')
      : days > 0 ? t('widget.countdown.days', { n: days }) : t('widget.countdown.ago', { n: -days });
    const body = html`<div class="face countdown" role="group" aria-label=${[this.name, days === 0 ? big : line].filter(Boolean).join(', ')}>
      <div class="head"><span class="icon"><mh-icon name="hourglass_top"></mh-icon></span><span class="name">${this.name}</span></div>
      <span class="days" aria-hidden="true"><span class="time">${days === null || days === 0 || Math.abs(days) <= 1 ? big : String(Math.abs(days))}</span>${line ? html`<span class="date">${line}</span>` : nothing}</span></div>`;
    return this.editing ? this.editFace(body) : this.renderBox(body, '', body);
  }

  private renderWeather(): TemplateResult {
    const body = weatherFace(this.read as ReadState<Weather> | null, this.ctx.t, { wide: this.wide, days: this.autoRows > 1, compact: this.compactFace, now: Date.now() });
    return this.editing ? this.editFace(body) : this.renderBox(body, '', body);
  }

  private renderCalendar(): TemplateResult {
    const body = calendarFace(this.read as ReadState<Calendar> | null, this.ctx.t, { wide: this.wide, days: this.autoRows > 1, compact: this.compactFace, now: Date.now(), show: calendarShow(this.spec) });
    if (this.editing) return this.editFace(body);
    const open = this.ctx.widgets?.openCalendar;
    return this.renderBox(html`${body}${open ? html`<button class="open" aria-label=${this.ctx.t('calendar.open')} @click=${() => open(this.spec)}></button>` : nothing}`, '', body);
  }

  private renderEnergy(): TemplateResult {
    const body = energyFace(this.read as ReadState<EnergyReport> | null, this.ctx.t, {
      period: periodOf(this.spec), wide: this.wide, devices: this.autoRows > 1, compact: this.compactFace, fit: this.energyFit,
      nameOf: (id) => this.ctx.store.getDevice(id)?.name,
    });
    return this.editing ? this.editFace(body) : this.renderBox(body, '', body);
  }

  private careContent(): TemplateResult {
    return careFace(this.care, this.ctx.t, { name: this.name, wide: this.wide, compact: this.compactFace });
  }

  private get careKind(): string {
    return `care${this.compactFace ? ' line' : ''}`;
  }

  private renderCare(): TemplateResult {
    const content = this.careContent();
    const drawn = html`<span class="face ${this.careKind}">${content}</span>`;
    if (this.editing) return this.editFace(drawn);
    return this.renderBox(html`<button class="face ${this.careKind}" aria-label=${careLabel(this.care, this.ctx.t, this.name)}
      @click=${() => this.ctx.widgets?.openCare?.(this.spec)}>${content}</button>`, '', drawn);
  }

  private renderChart(): TemplateResult {
    const face = html`<mh-chart-face exportparts=${this.passes(`chart-strip, ${CHART_PARTS}`)} .ownStates=${this.behindStates} .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-chart-face>`;
    return this.editing ? this.editFace(face) : this.renderBox(face, '', face);
  }

  private renderLogic(): TemplateResult {
    const face = html`<mh-logic-face exportparts=${this.passes('variable')} .ownStates=${this.behindStates} .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-logic-face>`;
    return this.editing ? this.editFace(face) : this.renderBox(face, '', face);
  }

  private renderList(): TemplateResult {
    const fill = this.panel || this.chosenRows >= 2;
    const cols = this.density === 'phone' ? 2 : this.panel ? 4 : this.currentCols();
    const face = html`<mh-list-face exportparts=${this.passes('list, list-item')} .ownStates=${this.behindStates} .ctx=${this.ctx} .spec=${this.spec} .cols=${cols} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing} ?fill=${fill}></mh-list-face>`;
    const kind = `list${fill ? ' fill' : ''}`;
    return this.editing ? this.editFace(face, kind) : this.renderBox(face, kind, face);
  }

  /** Who is home: the whole tile is one button that opens the window with everyone, also when all of them fit. */
  private renderPeople(): TemplateResult {
    const face = (drawn = '') => html`<mh-people-face exportparts=${drawn ? this.passes('person') : 'person'} .ownStates=${drawn} .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide} ?compact=${this.compactFace}></mh-people-face>`;
    const inside = html`<div class="face people">${face(this.innerStates)}</div>`;
    if (this.editing) return this.editFace(face(), '', inside);
    return this.renderBox(html`<button class="face people" @click=${() => this.ctx.widgets?.openPeople?.(this.spec)}>${face()}</button>`, '', inside);
  }

  /** The timeline: the whole tile is one button that opens the window with the last fifty. */
  private renderTimeline(): TemplateResult {
    const face = (drawn = '') => html`<mh-timeline-face exportparts=${drawn ? this.passes('timeline-item') : 'timeline-item'} .ownStates=${drawn} .ctx=${this.ctx} .spec=${this.spec} .now=${this.now.getTime()} ?wide=${this.wide}
      ?more=${this.autoRows > 1} ?compact=${this.compactFace}></mh-timeline-face>`;
    const inside = html`<div class="face timeline">${face(this.innerStates)}</div>`;
    if (this.editing) return this.editFace(face(), '', inside);
    return this.renderBox(html`<button class="face timeline" @click=${() => this.ctx.widgets?.openTimeline?.(this.spec)}>${face()}</button>`, '', inside);
  }

  private renderMood(): TemplateResult {
    const face = html`<mh-mood-face exportparts=${this.passes('mood')} .ownStates=${this.behindStates} .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-mood-face>`;
    return this.editing ? this.editFace(face) : this.renderBox(face, '', face);
  }

  /** Nothing can be switched: none of its lamps is there, or the dashboard may not. */
  private get isIdle(): boolean {
    return !groupIds(this.spec.settings['devices']).some((id) => this.ctx.store.getDevice(id)) || !this.ctx.status().canControl;
  }

  private renderGroup(): TemplateResult {
    const { t } = this.ctx;
    const ids = groupIds(this.spec.settings['devices']);
    const devices = ids.flatMap((id) => this.ctx.store.getDevice(id) ?? []);
    const on = devices.filter(lampOn).length;
    const anyOn = on > 0;
    const state = devices.length === 0 ? t('widget.group.none') : t('widget.group.count', { on, all: devices.length });
    const content = html`<div class="head"><span class="icon"><mh-icon name="light_group" ?filled=${anyOn}></mh-icon></span>
      <span class="text"><span class="name">${this.name}</span><span class="state">${state}</span></span></div>`;
    const drawn = html`<span class="face">${content}</span>`;
    if (this.editing) return this.editFace(drawn);
    return this.renderBox(html`<button class="face" ?disabled=${this.isIdle} aria-pressed=${anyOn ? 'true' : 'false'}
      aria-label=${t('widget.group.label', { name: this.name, state, to: (anyOn ? t('tile.off') : t('tile.on')).toLowerCase() })}
      @click=${() => this.ctx.actions.lamps(devices.map((device) => device.id), !anyOn)}>${content}</button>`, '', drawn);
  }

  override render() {
    // hidden by its rules, a widget that reads from the hub has no face, so it asks nothing meanwhile
    if (this.byRules && READS_FROM_HUB.has(this.spec.widget)) return nothing;
    switch (this.spec.widget) {
      case 'clock': return this.renderClock();
      case 'gauge': return this.renderGauge();
      case 'countdown': return this.renderCountdown();
      case 'group': return this.renderGroup();
      case 'note': return this.renderNote();
      case 'board': return this.renderLink();
      case 'weather': return this.renderWeather();
      case 'calendar': return this.renderCalendar();
      case 'energy': return this.renderEnergy();
      case 'care': return this.renderCare();
      case 'chart': return this.renderChart();
      case 'mood': return this.renderMood();
      case 'logic': return this.renderLogic();
      case 'list': return this.renderList();
      case 'people': return this.renderPeople();
      case 'timeline': return this.renderTimeline();
      default: return this.renderOwn();
    }
  }
}

if (!customElements.get('mh-widget-tile')) customElements.define('mh-widget-tile', MhWidgetTile);
