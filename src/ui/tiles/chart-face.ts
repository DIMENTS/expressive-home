import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { UpdateNeededError, type HistoryPeriod, type HistorySeries, type HistorySource } from '../../homey/client';
import type { Capability } from '../../homey/types';
import type { MessageKey, Translate } from '../../i18n';
import { formatValue, joinValue } from '../../i18n/format';
import { fewerTimes, timesFor } from '../../charts/times';
import { widgetName } from '../../widgets/catalog';
import { chartChoice, chartRoom, sameUnits, shownValues, type ChartChoice, type ChartPeriod, type ChartValue } from '../../widgets/chart';
import { PERIOD_NAME } from '../../widgets/settings';
import type { UiContext } from '../app/context';
import { HISTORY_FRESH_MS, type HistoryAccess } from '../app/history';
import { CHART_PARTS } from '../part-names';
import type { ChartLine } from '../parts/chart';
import { drawnHead, drawnPart } from '../parts/drawn-head';
import '../parts/icon';
import { tellFault } from './read-say';

/** An hour has a point every five seconds: read again every minute; the other periods as the history keeps them. */
export const HOUR_FRESH_MS = 60_000;
/** How many times fit under a narrow chart; a wide one has room for all. */
const TIMES_NARROW = 3;
/** A time this close to an edge, in percent of the width, is held to it, so it does not stick out. */
const EDGE_PCT = 10;

/**
 * What a chart has read of the hub: the logs with history, and per log and period what came. A failure takes nothing
 * away; an app on the hub too old for what was asked is remembered until another period is read.
 */
export class ChartReads {
  /** The logs with history; null until read. */
  sources: HistorySource[] | null = null;
  /** The app on the hub does not know the period asked. */
  old = false;
  private readonly got = new Map<string, HistorySeries | null>();
  private asked = 0;
  private period: HistoryPeriod | null = null;

  constructor(private readonly changed: () => void) {}

  /** What came for a log over a period: undefined while nothing came yet, null for nothing to show. */
  seriesOf(source: HistorySource, period: HistoryPeriod): HistorySeries | null | undefined {
    return this.got.get(`${source.log}\n${period}`);
  }

  /** Reads the logs, then the series of those `pick` takes of them; without history there is nothing to read. */
  read(history: HistoryAccess | undefined, period: HistoryPeriod, pick: (sources: HistorySource[]) => HistorySource[]): void {
    const mine = ++this.asked;
    if (period !== this.period) this.old = false;
    this.period = period;
    if (!history) {
      this.sources = [];
      this.changed();
      return;
    }
    // without a connection the logs are not known: what is shown stays
    (history.listed ? history.listed() : history.sources()).then((sources) => {
      if (mine !== this.asked || sources === null) return;
      this.sources = sources;
      this.changed();
      for (const source of pick(sources)) {
        history.series(source, period).then((series) => {
          this.got.set(`${source.log}\n${period}`, series);
          if (this.period === period) this.old = false;
          this.changed();
        }, (error: unknown) => {
          if (error instanceof UpdateNeededError && this.period === period) {
            this.old = true;
            this.changed();
          }
        });
      }
    }, () => {});
  }
}

const numberOf = (cap: Capability): number | null => (typeof cap.value === 'number' && Number.isFinite(cap.value) ? cap.value : null);
const measured = (series: HistorySeries | null | undefined): number[] => (series?.points ?? []).flatMap((point) => (point.value === null ? [] : [point.value]));

/** A value as written in full: "21,2 °C". */
export const valueText = (cap: Capability, value: number, t: Translate): string => joinValue(formatValue({ ...cap, value }, 'full', t));

/** From low to high, with the unit once: "19,4 – 21,6 °C", or without it where there is little room; null without anything measured. */
export function rangeText(cap: Capability, values: readonly number[], t: Translate, unit = true): string | null {
  if (values.length === 0) return null;
  const high = formatValue({ ...cap, value: Math.max(...values) }, 'full', t);
  return t('chart.range', { low: formatValue({ ...cap, value: Math.min(...values) }, 'full', t).text, high: unit ? joinValue(high) : high.text });
}

/** What a screen reader hears of one value: "Woonkamer 21,2 °C, tussen 19,4 °C en 21,6 °C". */
export function saidValue(value: ChartValue, series: HistorySeries | null | undefined, t: Translate): string {
  const live = numberOf(value.cap);
  const now = live === null ? '–' : valueText(value.cap, live, t);
  const all = live === null ? measured(series) : [...measured(series), live];
  if (all.length === 0) return t('chartWidget.saidNow', { name: value.name, now });
  return t('chartWidget.said', { name: value.name, now, low: valueText(value.cap, Math.min(...all), t), high: valueText(value.cap, Math.max(...all), t) });
}

/** Whether these values can be drawn together: asked, and all of one unit. */
export const drawnTogether = (choice: ChartChoice, values: readonly ChartValue[]): boolean =>
  choice.form === 'together' && sameUnits(values.map((value) => value.cap.units));

/**
 * The inside of a chart widget: its name and period, then each value with its value of now, from low to high and a
 * strip with its own scale, with one time axis under all; or all as lines in one chart with one scale, when asked and
 * of one unit. It reads the history only while it can be seen, follows the values of now live, and tells the tile how
 * high it is. A tap anywhere opens the window of the chart; while editing the tile handles taps.
 */
export class MhChartFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false }, wide: { type: Boolean }, compact: { type: Boolean }, editing: { type: Boolean },
  };

  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its head, after the name of each part; empty when it does not. */
  declare ownStates: string;
  declare editing: boolean;

  private readonly reads = new ChartReads(() => this.requestUpdate());
  private visible = false;
  private watcher: IntersectionObserver | null = null;
  /** Stops hearing that the hub is back. */
  private stopBack: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private timerPeriod: ChartPeriod | null = null;
  private readKey = '';
  private stops: (() => void)[] = [];
  private listenedIds: string | null = null;
  private resize: ResizeObserver | null = null;
  private told = 0;

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.editing = false;
  }

  static override styles = [css`
    :host { display: flex; flex-direction: column; gap: var(--space-6); flex: 1; min-width: 0; min-height: 0; }
    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-s); }
    .head mh-icon { flex: none; color: var(--tile-state-fg); }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .period { flex: none; color: var(--tile-state-fg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    /* where the tile gives more room than it needs, the strips take it */
    .values { display: flex; flex-direction: column; gap: var(--space-8); flex: 1 1 auto; min-height: 0; }
    .value { display: flex; flex-direction: column; gap: var(--space-2); flex: 1 1 auto; min-width: 0; }
    .line { display: flex; align-items: baseline; gap: var(--space-8); min-width: 0; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .line .now { flex: none; font-weight: var(--weight-strong); font-variant-numeric: tabular-nums; }
    .line .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .line .range { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-inline-start: auto;
      color: var(--tile-state-fg); font-size: var(--type-label-m-size); font-variant-numeric: tabular-nums; }
    .strip { flex: 1 0 var(--widget-chart-strip-height); min-height: var(--widget-chart-strip-height); }
    .strip mh-chart { height: 100%; }
    mh-chart.together { margin-block: auto; --chart-window-height: calc(2 * var(--widget-chart-strip-height)); --sheet-row-bg: var(--tile-bg); }
    mh-chart.together.many { --chart-window-height: calc(4 * var(--widget-chart-strip-height)); }
    .times { position: relative; flex: none; height: calc(var(--type-label-s-size) * var(--type-label-s-line)); color: var(--chart-label-fg);
      font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-variant-numeric: tabular-nums; }
    .times span { position: absolute; left: var(--_x); transform: translateX(-50%); white-space: nowrap; }
    .times span[data-edge='start'] { transform: none; }
    .times span[data-edge='end'] { transform: translateX(-100%); }
    .say { margin: auto 0; color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    button.open { all: unset; position: absolute; inset: 0; border-radius: var(--tile-radius); cursor: pointer; }
    button.open:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    // the chart itself is only loaded where a chart is shown
    if (!customElements.get('mh-chart')) void import('../parts/chart').catch(() => {});
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.watcher?.disconnect();
    this.watcher = null;
    this.stopBack?.();
    this.stopBack = null;
    this.visible = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.timerPeriod = null;
    this.readKey = '';
    this.stopListening();
    this.resize?.disconnect();
    this.resize = null;
  }

  private get choice(): ChartChoice {
    return chartChoice(this.spec?.settings ?? {});
  }

  private get room(): number {
    return chartRoom({ wide: this.wide, taller: this.choice.taller, compact: this.compact });
  }

  private values(): ChartValue[] {
    return shownValues(this.choice.values, (id) => this.ctx.store.getDevice(id), this.reads.sources, this.room, this.ctx.t);
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    this.listenedIds = null;
  }

  /** The devices of the chosen values, live, and the list of devices for one that comes or goes. */
  private listen(): void {
    const ids = [...new Set(this.choice.values.map((ref) => ref.deviceId))];
    const key = ids.join('\n');
    if (key === this.listenedIds) return;
    this.stopListening();
    const redraw = () => this.requestUpdate();
    this.stops = [this.ctx.store.subscribeStructure(redraw), ...ids.map((id) => this.ctx.store.subscribeDevice(id, redraw))];
    this.listenedIds = key;
  }

  private read(): void {
    const { period } = this.choice;
    if (this.choice.values.length === 0) return;
    this.reads.read(this.ctx.history, period, (sources) =>
      shownValues(this.choice.values, (id) => this.ctx.store.getDevice(id), sources, this.room, this.ctx.t).flatMap((value) => value.source ?? []));
  }

  /** Reads when it comes into view, when what it shows changes, when the hub is back, and again after a while while it is seen. */
  private follow(): void {
    const { period, values } = this.choice;
    const key = `${period}\n${values.map((ref) => `${ref.deviceId}/${ref.capabilityId}`).join(',')}\n${this.room}`;
    this.stopBack ??= this.ctx.history?.onBack?.(() => { if (this.visible && document.visibilityState !== 'hidden') this.read(); }) ?? null;
    if (!this.watcher) {
      if (typeof IntersectionObserver !== 'function') this.visible = true;
      else {
        this.watcher = new IntersectionObserver((entries) => {
          const before = this.visible;
          this.visible = entries.some((entry) => entry.isIntersecting);
          if (this.visible && !before) this.read();
        });
        this.watcher.observe(this);
      }
    }
    if (key !== this.readKey) {
      this.readKey = key;
      if (this.visible) this.read();
    }
    if (period !== this.timerPeriod) {
      if (this.timer !== null) clearInterval(this.timer);
      this.timerPeriod = period;
      this.timer = setInterval(() => { if (this.visible && document.visibilityState !== 'hidden') this.read(); }, period === 'lastHour' ? HOUR_FRESH_MS : HISTORY_FRESH_MS);
    }
  }

  /**
   * Tells the tile how high its content is: what it holds, with each strip as high as the theme says, not as high as
   * the room the tile gives it beyond that.
   */
  private tell(): void {
    const parts = [...this.renderRoot.children].filter((child): child is HTMLElement => child instanceof HTMLElement && !child.matches('button.open, style'));
    if (parts.length === 0) return;
    const style = getComputedStyle(this);
    const gap = parseFloat(style.rowGap) || 0;
    const strip = parseFloat(style.getPropertyValue('--widget-chart-strip-height')) || 0;
    const stretched = [...this.renderRoot.querySelectorAll<HTMLElement>('.strip')].reduce((sum, one) => sum + Math.max(0, one.offsetHeight - strip), 0);
    const px = Math.ceil(parts.reduce((sum, part) => sum + part.offsetHeight, 0) + gap * (parts.length - 1) - stretched);
    if (px === this.told) return;
    this.told = px;
    this.dispatchEvent(new CustomEvent('widget-height', { detail: { px, inside: true }, bubbles: true, composed: true }));
  }

  private measure(): void {
    if (this.resize || typeof ResizeObserver !== 'function') return;
    this.resize = new ResizeObserver(() => this.tell());
    this.resize.observe(this);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.ctx && this.spec) tellFault(this, this.reads.old);
    for (const element of this.renderRoot.querySelectorAll<HTMLElement>('[data-x]')) element.style.setProperty('--_x', `${element.dataset['x']}%`);
    if (!this.ctx || !this.spec || !this.isConnected) return;
    this.listen();
    this.follow();
    this.measure();
    // what it holds may have changed without the tile changing
    for (const part of this.renderRoot.children) if (part instanceof HTMLElement) this.resize?.observe(part);
    if (this.resize) this.tell();
  }

  /** Why there is no chart to show, or null when there is one. */
  private message(values: readonly ChartValue[]): string | null {
    const { t } = this.ctx;
    const { choice } = this;
    if (choice.values.length === 0) return t('chartWidget.choose');
    if (this.reads.old) return t('widget.updateApp');
    if (values.length === 0) return t('chartWidget.noHistory');
    const got = values.map((value) => (value.source ? this.reads.seriesOf(value.source, choice.period) : undefined));
    const none = got.every((series, i) => series !== undefined && measured(series).length === 0 && numberOf(values[i]!.cap) === null);
    return none ? t('chart.noneInPeriod') : null;
  }

  private seriesOf(value: ChartValue): HistorySeries | null | undefined {
    return value.source ? this.reads.seriesOf(value.source, this.choice.period) : undefined;
  }

  private renderTimes(values: readonly ChartValue[], now: number): TemplateResult {
    const base = values.map((value) => this.seriesOf(value)).find((series): series is HistorySeries => !!series);
    if (!base) return html`<div class="times" aria-hidden="true"></div>`;
    const end = Math.max(now, base.end);
    const span = end - base.start;
    const x = (at: number): number => Math.round((span > 0 ? Math.min(1, Math.max(0, (at - base.start) / span)) : 0) * 10000) / 100;
    const all = timesFor(this.choice.period, base.start, end, undefined, this.ctx.t);
    const ticks = this.wide ? all : fewerTimes(all, TIMES_NARROW, base.start, end);
    // a time in the middle stands centred on its place; one at an edge is held to it
    const edge = (at: number): string | typeof nothing => (x(at) < EDGE_PCT ? 'start' : x(at) > 100 - EDGE_PCT ? 'end' : nothing);
    return html`<div class="times" aria-hidden="true">${ticks.map((tick) => html`<span data-x=${x(tick.at)} data-edge=${edge(tick.at)}>${tick.label}</span>`)}</div>`;
  }

  private renderApart(values: readonly ChartValue[], now: number): TemplateResult {
    const { t } = this.ctx;
    const period = this.choice.period;
    return html`<div class="values" aria-hidden="true">${values.map((value) => {
      const series = this.seriesOf(value);
      const live = numberOf(value.cap);
      const range = rangeText(value.cap, live === null ? measured(series) : [...measured(series), live], t, this.wide);
      return html`<div class="value">
        <div class="line"><span class="now">${live === null ? '–' : valueText(value.cap, live, t)}</span>${this.wide ? html`<span class="what">${value.name}</span>` : nothing}${range ? html`<span class="range">${range}</span>` : nothing}</div>
        <div class="strip" data-own-swipe part="chart-strip"><mh-chart exportparts=${CHART_PARTS} .variant=${'tile'} .steady=${true} .series=${series ?? null} .loading=${series === undefined}
          .kind=${{ baseId: value.cap.baseId, units: value.cap.units }} .t=${t} .period=${period} .now=${now} .nowValue=${live}
          .format=${(n: number) => valueText(value.cap, n, t)} .readable=${false} .times=${false}></mh-chart></div>
      </div>`;
    })}</div>${this.renderTimes(values, now)}`;
  }

  private renderTogether(values: readonly ChartValue[], now: number): TemplateResult {
    const { t } = this.ctx;
    const first = values[0]!.cap;
    const lines: ChartLine[] = values.flatMap((value) => {
      const series = this.seriesOf(value);
      const live = numberOf(value.cap);
      return series ? [{ name: value.name, series, nowValue: live, ...(live === null ? {} : { value: valueText(value.cap, live, t) }) }] : [];
    });
    return html`<mh-chart class="together ${values.length > 2 ? 'many' : ''}" data-own-swipe exportparts=${CHART_PARTS} aria-hidden="true" .variant=${'window'} .lines=${lines}
      .loading=${lines.length === 0} .guides=${true} .area=${false} .readable=${false} .kind=${{ baseId: first.baseId, units: first.units }} .t=${t}
      .period=${this.choice.period} .now=${now} .format=${(n: number) => valueText(first, n, t)}></mh-chart>`;
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { t } = this.ctx;
    const { choice } = this;
    const values = this.values();
    const name = this.wide || values.length !== 1 ? widgetName(this.spec, t) : this.spec.label ?? values[0]!.name;
    const message = this.message(values);
    const now = Date.now();
    const label = message ? `${name}, ${message}`
      : t('chartWidget.label', { name, period: t(`chart.period.${choice.period}` as MessageKey), values: values.map((value) => saidValue(value, this.seriesOf(value), t)).join('; ') });
    const body = message ? html`<p class="say" aria-hidden="true">${message}</p>`
      : drawnTogether(choice, values) ? this.renderTogether(values, now) : this.renderApart(values, now);
    const words = (drawn: string) => html`<mh-icon part=${drawnPart('tile-icon', drawn)} name="show_chart"></mh-icon><span class="name" part=${drawnPart('tile-name', drawn)}>${name}</span>
        <span class="period" part=${drawnPart('tile-state', drawn)}>${this.wide ? t(`chartWidget.past.${choice.period}` as MessageKey) : t(PERIOD_NAME[choice.period])}</span>`;
    return html`<div class="head" aria-hidden="true">${words('')}${drawnHead(this.ownStates, 'head', words(this.ownStates))}</div>
      ${body}
      ${this.editing ? nothing : html`<button class="open" data-own-swipe aria-label=${label} @click=${() => this.ctx.widgets?.openChart?.(this.spec!)}></button>`}`;
  }
}

if (!customElements.get('mh-chart-face')) customElements.define('mh-chart-face', MhChartFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-chart-face': MhChartFace }
}
