import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { calendarDays, type Calendar } from '../../widgets/calendar';
import type { ReadState } from '../../widgets/live-reads';
import type { UiContext } from '../app/context';
import { calendarStyles, dayName, eventRow, wholeDays, type CalendarShow } from '../tiles/calendar-face';
import { calendarShow } from '../tiles/calendar-show';
import '../parts/sheet';

/** How many days the window shows. */
export const WINDOW_DAYS = 7;

/**
 * The window of a calendar widget: the coming days, each with what lasts all day and its appointments, today with
 * what is over dimmed. The calendars of the widget can be left out here, for this window only.
 */
export class MhCalendarPanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  /** The calendars left out in this window. */
  private leftOut = new Set<string>();
  private read: ReadState<Calendar> | null = null;
  private stop: (() => void) | null = null;
  private watched: WidgetTileSpec | null = null;

  static override styles = [calendarStyles, css`
    :host { display: contents; }
    .calendar { display: grid; }
    /* from and until: a column of their own */
    .calendar li.event { grid-template-columns: var(--widget-calendar-range-width) auto minmax(0, 1fr); }
    .filters { display: flex; flex-wrap: wrap; gap: var(--space-8); margin-bottom: var(--space-8); }
    .filters button { display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--choice-height); padding: 0 var(--space-16); border: 0; border-radius: var(--choice-radius);
      background: var(--choice-bg); color: var(--choice-fg); font: inherit; font-weight: var(--weight-medium); cursor: pointer; }
    .filters button[aria-pressed="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); border-radius: var(--choice-radius-on); }
    .filters button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = null;
  }

  protected override willUpdate(): void {
    if (this.spec === this.watched) return;
    this.watched = this.spec;
    this.stop?.();
    this.stop = null;
    this.leftOut = new Set();
    const source = this.spec ? this.ctx?.widgets?.calendar : undefined;
    if (source) this.stop = source.listen((state) => { this.read = state; this.requestUpdate(); });
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private toggle(id: string): void {
    if (this.leftOut.has(id)) this.leftOut.delete(id);
    else this.leftOut.add(id);
    this.requestUpdate();
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const calendar = this.read?.value ?? null;
    const show: CalendarShow | null = this.spec ? calendarShow(this.spec) : null;
    const mine = calendar && show ? calendar.calendars.filter((info) => !show.calendars?.length || show.calendars.includes(info.id)) : [];
    const kept = mine.filter((info) => !this.leftOut.has(info.id)).map((info) => info.id);
    const days = calendar && show ? calendarDays(calendar, Date.now(), { calendars: kept.length > 0 ? kept : ['-'], count: WINDOW_DAYS, past: true }) : [];
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} heading=${t('widget.calendar')} icon="calendar_month" @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${calendar && show ? html`<div class="calendar">
        ${mine.length > 1 && mine.every((info) => info.name !== '') ? html`<div class="filters" role="group" aria-label=${t('calendar.which')}>${mine.map((info) => html`<button type="button" aria-pressed=${this.leftOut.has(info.id) ? 'false' : 'true'}
          @click=${() => this.toggle(info.id)}><i class="dot c${info.colour}" aria-hidden="true"></i>${info.name}</button>`)}</div>` : nothing}
        ${days.map((day) => html`<span class="day">${dayName(t, day, true)}</span>${wholeDays(calendar, day.allDay, t, show)}
          ${day.timed.length > 0 ? html`<ul aria-label=${dayName(t, day, true)}>${day.timed.map((event) => eventRow(calendar, event, t, show, { range: true }))}</ul>`
            : day.allDay.length === 0 ? html`<span class="none">${t('calendar.nothing')}</span>` : nothing}`)}
      </div>` : html`<p class="none">${this.read?.error === 'none' || this.read?.error === 'app-may-not' ? t('widget.homeOnly') : this.read?.error === 'update' ? t('widget.updateApp') : t('calendar.loading')}</p>`}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-calendar-panel')) customElements.define('mh-calendar-panel', MhCalendarPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-calendar-panel': MhCalendarPanel }
}
