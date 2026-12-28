import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import type { ReadState } from '../../widgets/live-reads';
import { noticeDay, noticeMeta, TIMELINE_MAX, timelineItems, type Notice } from '../../widgets/timeline';
import { timeText } from '../../i18n/format';
import type { UiContext } from '../app/context';
import { timelineItem, timelineItemStyles } from '../tiles/timeline-face';
import { panelStyles } from './panel-styles';
import { readSay } from '../tiles/read-say';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';

/** How often the window is drawn again while open, so how long ago each notification came moves on. */
const TICK_MS = 15_000;

/**
 * The window of a timeline: the last fifty notifications of the widget, in today and earlier, each its text, from whom
 * and when; and when that was read. It reads the timeline only while it is open. Clearing is done in the Homey app.
 */
export class MhTimelinePanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, read: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare read: ReadState<Notice[]> | null;
  private stops: (() => void)[] = [];

  static override styles = [sharedStyles, panelStyles, timelineItemStyles, css`
    :host { display: contents; }
    .groups { display: grid; gap: var(--space-16); }
    .item { gap: var(--space-2); padding: var(--space-10) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .item .text { display: block; font-weight: var(--weight-strong); }
    .item .meta { color: var(--c-on-surface-variant); white-space: normal; }
    .stale { opacity: var(--state-disabled-content); }
    .say { margin: 0; color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .help { margin: var(--space-16) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.read = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  /** While open, "3 min" moves on: drawn again every so often. */
  private ticking(): () => void {
    const timer = setInterval(() => { this.requestUpdate(); }, TICK_MS);
    return () => { clearInterval(timer); };
  }

  protected override willUpdate(): void {
    const open = this.spec !== null && this.ctx !== undefined && this.isConnected;
    if (!open) { this.stopListening(); this.read = null; return; }
    const source = this.ctx.widgets?.timeline;
    if (this.stops.length > 0 || !source) return;
    this.stops = [source.listen((state) => { this.read = state; }), this.ticking()];
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  /** What the window says when there is nothing to show. */
  private said(items: readonly Notice[]): string | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return t('widget.reading');
    if (read.value === null) return readSay(read.error, 'timelineWidget', t, this.ctx.status().served ?? false)?.long ?? t('chip.offline');
    return items.length === 0 ? t('timelineWidget.empty') : null;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const items = this.spec && this.read?.value ? timelineItems(this.read.value, this.spec.settings) : [];
    const said = this.said(items);
    const at = this.read?.value ? this.read.at : null;
    const now = Date.now();
    const groups = [
      { title: t('timelineWidget.today'), items: items.filter((item) => noticeDay(item.at, now) === 'today') },
      { title: t('timelineWidget.earlier'), items: items.filter((item) => noticeDay(item.at, now) === 'earlier') },
    ].filter((group) => group.items.length > 0);
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="notifications" heading=${this.spec ? this.spec.label ?? widgetName(this.spec, t) : t('widget.timeline')}
        subheading=${at !== null ? t('timelineWidget.updated', { time: timeText(new Date(at), t) }) : ''}
        @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${said !== null ? html`<p class="say">${said}</p>` : html`<div class="groups${this.read?.error ? ' stale' : ''}">${groups.map((group) => html`<section aria-label=${group.title}>
        <h3>${group.title}</h3><div class="rows">${group.items.map((item) => timelineItem(item, noticeMeta(item, now, t).join(' · ')))}</div></section>`)}</div>`}
      ${items.length > 0 ? html`<p class="help">${t('timelineWidget.note', { n: TIMELINE_MAX })}</p>` : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-timeline-panel')) customElements.define('mh-timeline-panel', MhTimelinePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-timeline-panel': MhTimelinePanel }
}
