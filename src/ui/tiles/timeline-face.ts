import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import type { ReadState } from '../../widgets/live-reads';
import { noticeMeta, noticeWhen, timelineItems, timelineLabel, type Notice } from '../../widgets/timeline';
import type { UiContext } from '../app/context';
import { keptLetters, pulseStyles, sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import { drawnPart } from '../parts/drawn-head';
import { readSay, sameSaid, sayFace, tellFault, wentWrong, type Said } from './read-say';

/** How many notifications a tile shows: narrow the newest, wide two, wide with more lines five. */
export const TIMELINE_NARROW = 1;
export const TIMELINE_WIDE = 2;
export const TIMELINE_MORE = 5;

/** A notification as a line of the timeline: its text, and from whom and when under it. */
export const timelineItemStyles = css`
  .item { display: grid; min-width: 0; }
  .item .text { overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2;
    font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); ${keptLetters} }
  .item .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--widget-timeline-time-fg); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
`;

/** A notification as a line: its text, and from whom and when. */
export const timelineItem = (notice: Notice, meta: string): TemplateResult =>
  html`<div class="item" part="timeline-item"><span class="text">${notice.text}</span><span class="meta">${meta}</span></div>`;

/**
 * The timeline: the newest notifications of the hub, each its text, from whom and when; "3 min" moves on with the minute
 * the tile gives. The tile around it is one button that opens the window with the last fifty; a screen reader hears one
 * sentence, and no new notification is announced. It reads the timeline while it is on the page.
 */
export class MhTimelineFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false },
    wide: { type: Boolean, reflect: true }, compact: { type: Boolean, reflect: true }, more: { type: Boolean, reflect: true },
    now: { type: Number }, read: { state: true },
  };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its inside, after the name of each part; empty when it does not. */
  declare ownStates: string;
  /** The second row, when wide and asked for. */
  declare more: boolean;
  /** The minute the tile gives, in ms. */
  declare now: number;
  declare read: ReadState<Notice[]> | null;

  private stops: (() => void)[] = [];

  static override styles = [sharedStyles, pulseStyles, timelineItemStyles, css`
    :host { display: flex; flex-direction: column; gap: var(--space-8); flex: 1; min-width: 0; height: 100%; text-align: start; }
    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
    .head mh-icon { flex: none; }
    .head .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--weight-strong); }
    .say { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .loading { height: var(--type-label-l-line); border-radius: var(--tile-cell-radius); background: var(--chart-area); animation: pulse var(--motion-pulse) var(--easing-pulse) infinite; }
    .stale { opacity: var(--state-disabled-content); }
    .items { display: grid; align-content: end; flex: 1; min-height: 0; overflow: hidden; }
    .items .item + .item { margin-top: var(--space-6); padding-top: var(--space-6); border-top: var(--widget-timeline-rule-width) solid var(--widget-timeline-rule); }
    /* wide and compact: each one line, from whom and when beside the text, so the tile keeps the height of a tile */
    :host([wide]) .item, :host([compact]) .item { display: flex; align-items: baseline; gap: var(--space-12); }
    :host([wide]) .item .text, :host([compact]) .item .text { flex: 1; min-width: 0; display: block; white-space: nowrap; text-overflow: ellipsis; }
    :host([wide]) .item .meta, :host([compact]) .item .meta { flex: none; }
    :host([compact]) { flex-direction: row; align-items: center; gap: var(--space-12); }
    :host([compact]) .items { align-content: center; }
    :host([compact]) mh-icon.lead { flex: none; --icon-size: var(--icon-m); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = undefined as unknown as WidgetTileSpec;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.more = false;
    this.now = Date.now();
    this.read = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  private listen(): void {
    if (!this.ctx || this.stops.length > 0) return;
    const source = this.ctx.widgets?.timeline;
    if (source) this.stops = [source.listen((state) => { this.read = state; })];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') && this.isConnected) this.listen();
  }

  protected override updated(): void {
    // a read that has not come yet says neither
    if (this.read && (this.read.value !== null || this.read.error !== null)) tellFault(this, wentWrong(this.read));
  }

  /** What the widget says instead of notifications, or null when it shows them (or reads). */
  private message(items: readonly Notice[]): Said | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return null;
    if (read.value === null) return readSay(read.error, 'timelineWidget', t, this.ctx.status().served ?? false) ?? sameSaid(t('chip.offline'));
    return items.length === 0 ? sameSaid(t('timelineWidget.empty')) : null;
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { ownStates: drawn } = this;
    const { t } = this.ctx;
    const name = this.spec.label ?? widgetName(this.spec, t);
    const items = this.read?.value ? timelineItems(this.read.value, this.spec.settings) : [];
    const message = this.message(items);
    const quiet = message === null && items.length > 0;
    const head = this.compact ? html`<mh-icon class="lead" part=${drawnPart('tile-icon', drawn)} name="notifications" aria-hidden="true"></mh-icon>`
      : html`<div class="head" part=${drawnPart('tile-head', drawn)} aria-hidden=${quiet ? 'true' : nothing}><mh-icon part=${drawnPart('tile-icon', drawn)} name="notifications"></mh-icon><span class="name" part=${drawnPart('tile-name', drawn)}>${name}</span></div>`;
    if (message !== null) return html`${head}${sayFace(message)}`;
    if (items.length === 0) return html`${head}<div class="loading" aria-hidden="true"></div>`;
    const most = this.compact ? 1 : this.more ? TIMELINE_MORE : this.wide ? TIMELINE_WIDE : TIMELINE_NARROW;
    const shown = items.slice(0, most);
    // compact and narrow there is room for when alone
    const meta = (notice: Notice): string => (this.compact && !this.wide ? noticeWhen(notice.at, this.now, t) : noticeMeta(notice, this.now, t).join(' · '));
    return html`${head}<span class="unseen">${timelineLabel(shown, this.now, t, name)}</span>
      <div class="items${this.read?.error ? ' stale' : ''}" aria-hidden="true">${shown.map((notice) => timelineItem(notice, meta(notice)))}</div>`;
  }
}

if (!customElements.get('mh-timeline-face')) customElements.define('mh-timeline-face', MhTimelineFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-timeline-face': MhTimelineFace }
}
