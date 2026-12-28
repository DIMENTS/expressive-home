import { css, html, nothing, svg, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { TileRows, WidgetTileSpec } from '../../dashboard/types';
import { clockView, nextTick } from '../../widgets/clock';
import { widgetIcon, widgetName } from '../../widgets/catalog';
import type { WidgetFile } from '../../widgets/widget-file';
import { ownWidgetId } from '../../widgets/widget-ref';
import './own-widget';
import { lampOn } from '../../rooms/rooms';
import { daysUntil, gaugeShare, groupIds } from '../../widgets/more';
import { formatValue } from '../../i18n/format';
import type { ReadState } from '../../widgets/live-reads';
import type { Weather } from '../../widgets/weather';
import type { EnergyPeriod } from '../../widgets/energy';
import { weatherFace, weatherStyles } from './weather-face';
import { energyFace, energyStyles, type EnergyFit } from './energy-face';
import { calendarFace, calendarStyles } from './calendar-face';
import { calendarShow } from './calendar-show';
import { careFace, careLabel, careStyles } from './care-face';
import { careList, careOptions, type CareItem } from '../../widgets/care';
import './chart-face';
import { CHART_PARTS } from '../part-names';
import type { Calendar } from '../../widgets/calendar';
import type { EnergyReport } from '../../widgets/energy';

/** The length of the arc of the gauge, in its own units: half a circle of radius 64. */
const ARC = Math.PI * 64;
/** How much of a row a widget may need beyond its rows before it gets another one. */
const ROW_SLACK = 0.25;
/** The widgets whose face keeps asking the hub while it is there. */
const READS_FROM_HUB: ReadonlySet<string> = new Set(['chart', 'mood', 'logic', 'people', 'timeline']);
import './app-widget';
import './mood-face';
import './logic-face';
import './people-face';
import './timeline-face';
import { ICONS, type IconName } from '../icons/icons';
import { deviceTileStyles, TileElement } from './tile-base';
import { SECOND_ROW, secondRow } from '../model/phone-tiles';
import '../parts/icon';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** The period an energy widget shows; today unless another is chosen. */
const periodOf = (spec: WidgetTileSpec): EnergyPeriod => (spec.settings['period'] === 'week' || spec.settings['period'] === 'month' ? spec.settings['period'] : 'day');

/**
 * A widget on a dashboard: the clock, a note, a link to another dashboard, an own widget or one of another app.
 * It is a tile like the others: same shape, colours and sizes. While editing a tap opens its menu and does nothing else.
 */
export class MhWidgetTile extends TileElement<WidgetTileSpec> {
  static override properties: PropertyDeclarations = { now: { state: true } };

  declare now: Date;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    this.now = new Date();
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
    button.open:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }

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
    .own:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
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
    /* the clock and the countdown; the times of a calendar keep their own size */
    :host([density="phone"]) :is(.clock, .countdown) .time { font-size: var(--type-value-size); }
    :host([density="phone"]) .date, :host([density="phone"]) .name { font-size: var(--type-label-m-size); }
    :host([density="phone"]) .gauge .reading { font-size: var(--type-title-size); margin-top: calc(-1 * var(--widget-gauge-lift) / 2); }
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
  }

  /**
   * A widget that asks for more height than a tile spans as many rows as it needs, so the tiles beside it stand under
   * each other instead of stretching. A little more than a row is still one row; from a quarter on, it is the next.
   * A widget that measured what lies inside the padding of the tile (`inside`) gets that padding added.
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
    const rows = Math.max(1, Math.ceil((px + pad + gap) / (row + gap) - ROW_SLACK));
    this.autoRows = rows;
    this.applyRowSpan();
    this.requestUpdate();
  };

  /** How many rows of tiles the widget content itself asked for. */
  private autoRows = 1;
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

  protected override currentRows(): TileRows {
    return Math.min(3, Math.max(1, this.resizePreview?.rows ?? this.effectiveRows)) as TileRows;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener('widget-height', this.onHeight);
    this.watching?.stop();
    this.watching = null;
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
    super.willUpdate(changed);
    this.watch();
    // on a phone a tall widget takes the whole width, as Homey shows widgets there; everything else follows under it
    if (this.spec && this.density === 'phone' && this.effectiveRows > 1) this.wide = true;
    if (changed.has('spec')) this.tick();
    if (this.spec && this.ctx && this.spec.widget === 'group') {
      const devices = groupIds(this.spec.settings['devices']).flatMap((id) => this.ctx.store.getDevice(id) ?? []);
      this.state = devices.some(lampOn) ? 'on' : 'neutral';
    }
    if (this.spec && this.ctx && this.spec.widget === 'care') {
      this.care = careList(this.ctx.store.getDevices(), careOptions(this.spec.settings));
      // attention, never alarm: a flat battery is no danger
      this.state = this.care.length > 0 ? 'warn' : 'neutral';
    }
    if (this.spec && this.ctx) {
      const gone = this.spec.widget === 'board' ? this.target() === undefined : ownWidgetId(this.spec.widget) !== null && this.ownWidget() === undefined;
      // while sizing it stays away: it takes no place on the phone
      this.hidden = this.byRules || ((!this.editing || this.sizing) && gone);
    }
  }

  /** What a maintenance widget lists now. */
  private care: CareItem[] = [];

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.fitEnergy();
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

  /** The dashboard a link leads to, when it is there. */
  private target() {
    const id = text(this.spec.settings['board']);
    return this.ctx.widgets?.boards().find((board) => board.id === id);
  }

  private get name(): string {
    return widgetName(this.spec, this.ctx.t);
  }

  protected shownName(): string {
    return this.name;
  }

  protected override hasSecondRow(): boolean {
    return this.effectiveRows > 1;
  }

  private editFace(content: TemplateResult, extraClass = ''): TemplateResult {
    return html`<div class="tile ${extraClass}"><button class="face" aria-label=${this.editLabel(this.name)} @click=${() => this.openMenu()}>${content}</button>
      ${this.concealed ? html`<span class="why">${this.renderConcealed()}</span>` : nothing}
      ${this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`}
      ${this.renderResizeHandle()}</div>`;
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
    return this.editing ? this.editFace(body) : html`<div class="tile">${body}</div>`;
  }

  private renderNote(): TemplateResult {
    const accent = this.spec.settings['accent'] === true;
    const body = html`<div class="face note" role="group" aria-label=${this.name}>
      <div class="head"><span class="icon"><mh-icon name=${widgetIcon(this.spec)} ?filled=${accent}></mh-icon></span><span class="name">${this.name}</span></div>
      ${text(this.spec.settings['text']) ? html`<div class="text">${text(this.spec.settings['text'])}</div>` : nothing}
    </div>`;
    return this.editing ? this.editFace(body, accent ? 'accent' : '') : html`<div class="tile ${accent ? 'accent' : ''}">${body}</div>`;
  }

  private renderLink(): TemplateResult {
    const { t } = this.ctx;
    const board = this.target();
    const name = this.spec.label ?? board?.name ?? t('widget.boardGone');
    const icon: IconName = this.spec.icon && Object.hasOwn(ICONS, this.spec.icon) ? this.spec.icon as IconName
      : board && Object.hasOwn(ICONS, board.icon) ? board.icon as IconName : 'dashboard';
    const content = html`<span class="icon"><mh-icon name=${icon}></mh-icon></span>
      <span class="bottom"><span class="text"><span class="name">${name}</span><span class="state">${t('widget.boardKind')}</span></span><span class="arrow"><mh-icon name="arrow_forward"></mh-icon></span></span>`;
    if (this.editing) return this.editFace(html`<span class="link face">${content}</span>`, board ? '' : 'missing');
    return html`<div class="tile"><button class="face link" aria-label=${t('widget.openBoard', { name })} @click=${() => { if (board) this.ctx.widgets?.openBoard(board.id); }}>${content}</button></div>`;
  }

  /** The file of the own widget this tile shows, when the house has it. */
  private ownWidget(): WidgetFile | undefined {
    const id = ownWidgetId(this.spec.widget);
    return id === null ? undefined : this.ctx.widgets?.own?.().find((widget) => widget.id === id);
  }

  private renderOwn(): TemplateResult {
    const fill = this.panel || this.chosenRows >= 2;
    if (this.spec.widget.startsWith('app:')) {
      return html`<div class="tile own" tabindex="-1"><mh-app-widget .spec=${this.spec} .ctx=${this.ctx} ?editing=${this.editing} ?fill=${fill} .coverLabel=${this.sizing ? this.editLabel(this.name) : null} @cover-tap=${() => this.openMenu()}></mh-app-widget>
        ${this.editing && !this.sizing && !this.panel ? html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>` : nothing}${this.editing ? this.renderResizeHandle() : nothing}</div>`;
    }
    const widget = this.ownWidget();
    const { t } = this.ctx;
    if (!widget) {
      // only while editing, so it can be taken away
      return this.editFace(html`<span class="face"><span class="head"><span class="icon"><mh-icon name="widgets"></mh-icon></span>
        <span class="text"><span class="name">${widgetName(this.spec, t)}</span><span class="state">${t('widget.missing')}</span></span></span></span>`, 'missing');
    }
    return html`<div class="tile own" tabindex="-1"><mh-own-widget .spec=${this.spec} .ctx=${this.ctx} .widget=${widget} ?editing=${this.editing} ?fill=${fill} .coverLabel=${this.sizing ? this.editLabel(this.name) : null}
      @cover-tap=${() => this.openMenu()} @widget-leave=${() => this.renderRoot.querySelector<HTMLElement>('.own')?.focus()}></mh-own-widget>
      ${this.editing && !this.sizing && !this.panel ? html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>` : nothing}${this.editing ? this.renderResizeHandle() : nothing}</div>`;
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
    return this.editing ? this.editFace(body) : html`<div class="tile">${body}</div>`;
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
    return this.editing ? this.editFace(body) : html`<div class="tile">${body}</div>`;
  }

  private renderWeather(): TemplateResult {
    const body = weatherFace(this.read as ReadState<Weather> | null, this.ctx.t, { wide: this.wide, days: this.autoRows > 1, compact: this.compactFace, now: Date.now() });
    return this.editing ? this.editFace(body) : html`<div class="tile">${body}</div>`;
  }

  private renderCalendar(): TemplateResult {
    const body = calendarFace(this.read as ReadState<Calendar> | null, this.ctx.t, { wide: this.wide, days: this.autoRows > 1, compact: this.compactFace, now: Date.now(), show: calendarShow(this.spec) });
    if (this.editing) return this.editFace(body);
    const open = this.ctx.widgets?.openCalendar;
    return html`<div class="tile">${body}${open ? html`<button class="open" aria-label=${this.ctx.t('calendar.open')} @click=${() => open(this.spec)}></button>` : nothing}</div>`;
  }

  private renderEnergy(): TemplateResult {
    const body = energyFace(this.read as ReadState<EnergyReport> | null, this.ctx.t, {
      period: periodOf(this.spec), wide: this.wide, devices: this.autoRows > 1, compact: this.compactFace, fit: this.energyFit,
      nameOf: (id) => this.ctx.store.getDevice(id)?.name,
    });
    return this.editing ? this.editFace(body) : html`<div class="tile">${body}</div>`;
  }

  private renderCare(): TemplateResult {
    const compact = this.compactFace;
    const content = careFace(this.care, this.ctx.t, { name: this.name, wide: this.wide, compact });
    const kind = `care${compact ? ' line' : ''}`;
    if (this.editing) return this.editFace(html`<span class="face ${kind}">${content}</span>`);
    return html`<div class="tile"><button class="face ${kind}" aria-label=${careLabel(this.care, this.ctx.t, this.name)}
      @click=${() => this.ctx.widgets?.openCare?.(this.spec)}>${content}</button></div>`;
  }

  private renderChart(): TemplateResult {
    const face = html`<mh-chart-face exportparts=${`chart-strip, ${CHART_PARTS}`} .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-chart-face>`;
    return this.editing ? this.editFace(face) : html`<div class="tile">${face}</div>`;
  }

  private renderLogic(): TemplateResult {
    const face = html`<mh-logic-face exportparts="variable" .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-logic-face>`;
    return this.editing ? this.editFace(face) : html`<div class="tile">${face}</div>`;
  }

  /** Who is home: the whole tile is one button that opens the window with everyone, also when all of them fit. */
  private renderPeople(): TemplateResult {
    const face = html`<mh-people-face exportparts="person" .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide} ?compact=${this.compactFace}></mh-people-face>`;
    if (this.editing) return this.editFace(face);
    return html`<div class="tile"><button class="face people" @click=${() => this.ctx.widgets?.openPeople?.(this.spec)}>${face}</button></div>`;
  }

  /** The timeline: the whole tile is one button that opens the window with the last fifty. */
  private renderTimeline(): TemplateResult {
    const face = html`<mh-timeline-face exportparts="timeline-item" .ctx=${this.ctx} .spec=${this.spec} .now=${this.now.getTime()} ?wide=${this.wide}
      ?more=${this.autoRows > 1} ?compact=${this.compactFace}></mh-timeline-face>`;
    if (this.editing) return this.editFace(face);
    return html`<div class="tile"><button class="face timeline" @click=${() => this.ctx.widgets?.openTimeline?.(this.spec)}>${face}</button></div>`;
  }

  private renderMood(): TemplateResult {
    const face = html`<mh-mood-face exportparts="mood" .ctx=${this.ctx} .spec=${this.spec} ?wide=${this.wide}
      ?compact=${this.compactFace} ?editing=${this.editing}></mh-mood-face>`;
    return this.editing ? this.editFace(face) : html`<div class="tile">${face}</div>`;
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
    if (this.editing) return this.editFace(html`<span class="face">${content}</span>`);
    const disabled = devices.length === 0 || !this.ctx.status().canControl;
    return html`<div class="tile"><button class="face" ?disabled=${disabled} aria-pressed=${anyOn ? 'true' : 'false'}
      aria-label=${t('widget.group.label', { name: this.name, state, to: (anyOn ? t('tile.off') : t('tile.on')).toLowerCase() })}
      @click=${() => this.ctx.actions.lamps(devices.map((device) => device.id), !anyOn)}>${content}</button></div>`;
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
      case 'people': return this.renderPeople();
      case 'timeline': return this.renderTimeline();
      default: return this.renderOwn();
    }
  }
}

if (!customElements.get('mh-widget-tile')) customElements.define('mh-widget-tile', MhWidgetTile);
