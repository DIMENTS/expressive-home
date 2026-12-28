import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { HistorySeries } from '../../homey/client';
import type { MessageKey } from '../../i18n';
import { widgetName } from '../../widgets/catalog';
import { CHART_PERIODS, chartChoice, shownValues, type ChartPeriod, type ChartValue } from '../../widgets/chart';
import { VALUES_MAX, PERIOD_NAME } from '../../widgets/settings';
import type { UiContext } from '../app/context';
import { HISTORY_FRESH_MS } from '../app/history';
import { ChartReads, drawnTogether, HOUR_FRESH_MS, rangeText, valueText } from '../tiles/chart-face';
import type { ChartLine } from '../parts/chart';
import { panelStyles } from './panel-styles';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';
import '../parts/chart';
import '../parts/choice-group';

/** Periods with an area under the line, as in the window of a device. */
const WITH_AREA: readonly ChartPeriod[] = ['lastHour', 'last24Hours', 'last7Days'];

const numberOf = (value: ChartValue): number | null => (typeof value.cap.value === 'number' && Number.isFinite(value.cap.value) ? value.cap.value : null);
const measured = (series: HistorySeries | null | undefined): number[] => (series?.points ?? []).flatMap((point) => (point.value === null ? [] : [point.value]));

/**
 * The window of a chart widget: every chosen value large, to read with a finger, a mouse or the keys, in the form of the
 * widget; and the periods to choose from. It opens on the period of the widget; another one here is not kept. It reads
 * when it opens and when the period changes, and follows the values of now while it is open.
 */
export class MhChartPanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, period: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare period: ChartPeriod;

  private readonly reads = new ChartReads(() => this.requestUpdate());
  private stops: (() => void)[] = [];
  private listenedIds: string | null = null;
  private readKey = '';
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Stops hearing that the hub is back. */
  private stopBack: (() => void) | null = null;

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: contents; }
    .cards { display: grid; gap: var(--space-8); }
    .card { display: grid; gap: var(--space-12); padding: var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .card .line { display: flex; align-items: baseline; gap: var(--space-8); flex-wrap: wrap; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .card .now { font-weight: var(--weight-strong); font-variant-numeric: tabular-nums; }
    .card .what { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .card .range { color: var(--chart-label-fg); font-size: var(--type-label-m-size); font-variant-numeric: tabular-nums; }
    .card mh-chart { margin-top: var(--space-16); }
    .note { margin: 0; color: var(--c-on-surface-variant); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    mh-choice-group { margin-top: var(--space-16); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.period = 'last24Hours';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
    this.stopTimer();
    this.readKey = '';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    this.listenedIds = null;
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.stopBack?.();
    this.stopBack = null;
  }

  private values(): ChartValue[] {
    if (!this.spec) return [];
    return shownValues(chartChoice(this.spec.settings).values, (id) => this.ctx.store.getDevice(id), this.reads.sources, VALUES_MAX, this.ctx.t);
  }

  private read(): void {
    if (!this.spec) return;
    const { values } = chartChoice(this.spec.settings);
    if (values.length === 0) return;
    this.reads.read(this.ctx.history, this.period, (sources) =>
      shownValues(values, (id) => this.ctx.store.getDevice(id), sources, VALUES_MAX, this.ctx.t).flatMap((value) => value.source ?? []));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // every opening starts at the period of the widget
    if (changed.has('spec') && this.spec && changed.get('spec') == null) this.period = chartChoice(this.spec.settings).period;
  }

  protected override updated(): void {
    const open = this.spec !== null && this.ctx !== undefined && this.isConnected;
    if (!open) {
      this.stopListening();
      this.stopTimer();
      this.readKey = '';
      return;
    }
    const { values } = chartChoice(this.spec!.settings);
    const ids = [...new Set(values.map((ref) => ref.deviceId))];
    if (ids.join('\n') !== this.listenedIds) {
      this.stopListening();
      const redraw = () => this.requestUpdate();
      this.stops = [this.ctx.store.subscribeStructure(redraw), ...ids.map((id) => this.ctx.store.subscribeDevice(id, redraw))];
      this.listenedIds = ids.join('\n');
    }
    const key = `${this.period}\n${values.map((ref) => `${ref.deviceId}/${ref.capabilityId}`).join(',')}`;
    if (key !== this.readKey) {
      this.readKey = key;
      this.read();
      this.stopTimer();
      this.timer = setInterval(() => { if (document.visibilityState !== 'hidden') this.read(); }, this.period === 'lastHour' ? HOUR_FRESH_MS : HISTORY_FRESH_MS);
      // the hub back after a while without: read again at once
      this.stopBack = this.ctx.history?.onBack?.(() => this.read()) ?? null;
    }
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private seriesOf(value: ChartValue): HistorySeries | null | undefined {
    return value.source ? this.reads.seriesOf(value.source, this.period) : undefined;
  }

  /** Why there is nothing to show, or null when there is. */
  private message(values: readonly ChartValue[]): string | null {
    const { t } = this.ctx;
    if (!this.spec || chartChoice(this.spec.settings).values.length === 0) return t('chartWidget.choose');
    if (this.reads.old) return t('widget.updateApp');
    return values.length === 0 ? t('chartWidget.noHistory') : null;
  }

  private card(value: ChartValue): TemplateResult {
    const { t } = this.ctx;
    const series = this.seriesOf(value);
    const live = numberOf(value);
    const range = rangeText(value.cap, live === null ? measured(series) : [...measured(series), live], t);
    const nothingMeasured = series !== undefined && measured(series).length === 0;
    return html`<div class="card">
      <div class="line"><span class="now">${live === null ? '–' : valueText(value.cap, live, t)}</span><span class="what">${value.name}</span>${range ? html`<span class="range">${range}</span>` : nothing}</div>
      ${nothingMeasured ? html`<p class="note">${t('chart.noneInPeriod')}</p>` : nothing}
      <mh-chart .variant=${'window'} .steady=${true} .series=${nothingMeasured ? null : series ?? null} .loading=${series === undefined} .kind=${{ baseId: value.cap.baseId, units: value.cap.units }}
        .format=${(n: number) => valueText(value.cap, n, t)} .t=${t} .period=${this.period} .name=${value.name} .now=${Date.now()} .nowValue=${live}
        .area=${WITH_AREA.includes(this.period)}></mh-chart>
    </div>`;
  }

  private together(values: readonly ChartValue[]): TemplateResult {
    const { t } = this.ctx;
    const first = values[0]!.cap;
    const lines: ChartLine[] = values.flatMap((value) => {
      const series = this.seriesOf(value);
      const live = numberOf(value);
      return series ? [{ name: value.name, series, nowValue: live, ...(live === null ? {} : { value: valueText(value.cap, live, t) }) }] : [];
    });
    return html`<div class="card"><mh-chart .variant=${'window'} .lines=${lines} .loading=${lines.length === 0} .guides=${true} .area=${false}
      .kind=${{ baseId: first.baseId, units: first.units }} .format=${(n: number) => valueText(first, n, t)} .t=${t} .period=${this.period}
      .name=${this.spec ? widgetName(this.spec, t) : ''} .now=${Date.now()}></mh-chart></div>`;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const values = this.values();
    const message = this.spec ? this.message(values) : null;
    const together = this.spec !== null && drawnTogether({ ...chartChoice(this.spec.settings), period: this.period }, values);
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="show_chart" heading=${this.spec ? widgetName(this.spec, t) : t('widget.chart')}
        subheading=${t(`chartWidget.past.${this.period}` as MessageKey)} @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${message ? html`<p class="note">${message}</p>` : html`<div class="cards">${together ? this.together(values) : values.map((value) => this.card(value))}</div>`}
      <mh-choice-group label=${t('chart.periods')} .options=${CHART_PERIODS.map((id) => ({ id, label: t(PERIOD_NAME[id]) }))} .value=${this.period}
        @change=${(event: CustomEvent<{ value: ChartPeriod }>) => { event.stopPropagation(); this.period = event.detail.value; }}></mh-choice-group>
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-chart-panel')) customElements.define('mh-chart-panel', MhChartPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-chart-panel': MhChartPanel }
}
