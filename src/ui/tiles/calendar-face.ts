import { css, html, nothing, type TemplateResult } from 'lit';
import type { Translate } from '../../i18n/index';
import { calendarDays, calendarNext, type Calendar, type CalendarChoice, type CalendarDay, type CalendarEvent } from '../../widgets/calendar';
import type { ReadState } from '../../widgets/live-reads';
import '../parts/icon';

/** How many days a wide widget with a second row shows at most, and how many appointments of a day a wide widget shows. */
export const CALENDAR_DAYS = 4;
export const CALENDAR_ROWS = 4;

/** What a calendar widget shows: of which calendars, the place, or only that one is busy. */
export interface CalendarShow extends CalendarChoice { location: boolean; busy: boolean }

export interface CalendarFaceOptions {
  /** As it is shown: on a phone as wide as it is there. */
  wide: boolean;
  /** The second row with the coming days. */
  days: boolean;
  /** One line, as every tile is when compact. */
  compact: boolean;
  now: number;
  show: CalendarShow;
}

export const calendarStyles = css`
  .calendar { gap: var(--space-2); min-width: 0; }
  .calendar .when, .calendar .more, .calendar .none, .calendar .day { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); color: var(--_state); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .calendar .what { font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-medium); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .calendar .narrow { display: grid; gap: var(--space-2); margin-top: auto; min-width: 0; }
  .calendar.line { flex-direction: row; align-items: center; gap: var(--space-8); }
  .calendar.line .what { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
  .calendar ul { list-style: none; margin: 0; padding: 0; display: grid; min-width: 0; }
  .calendar .day { margin-top: var(--space-8); font-weight: var(--weight-strong); }
  .calendar .whole { display: flex; flex-wrap: wrap; gap: var(--space-6); margin: var(--space-4) 0; }
  .calendar .chip { display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--widget-calendar-chip-height); padding: 0 var(--space-10); border-radius: var(--shape-md);
    background: var(--widget-calendar-chip-bg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-medium); max-width: 100%;
    --icon-size: var(--widget-calendar-chip-icon-size); }
  .calendar .chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .calendar .unseen { position: absolute; width: 0; height: 0; margin: 0; overflow: hidden; white-space: nowrap; clip-path: inset(50%); }
  .calendar li.event { display: grid; grid-template-columns: var(--widget-calendar-time-width) auto minmax(0, 1fr); align-items: baseline; gap: var(--space-8);
    padding: var(--space-6) 0; border-top: var(--widget-calendar-rule-width) solid var(--widget-calendar-rule); }
  .calendar li.event:first-child { border-top-color: transparent; }
  .calendar li.event.first { background: var(--widget-calendar-now-bg); border-radius: var(--shape-md); margin: 0 calc(-1 * var(--space-10)); padding-inline: var(--space-10); border-top-color: transparent; }
  .calendar li.event.first + li { border-top-color: transparent; }
  .calendar li.event.over { opacity: var(--state-disabled-content); }
  .calendar .time { font-size: var(--type-label-l-size); color: var(--_state); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .calendar .title { font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-medium); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .calendar .title small { font-weight: var(--weight-regular); color: var(--_state); font-size: var(--type-label-m-size); margin-inline-start: var(--space-6); }
  .calendar .dot { width: var(--widget-calendar-dot-size); height: var(--widget-calendar-dot-size); border-radius: var(--shape-full); background: var(--c-outline); align-self: center; }
  @supports (color: oklch(from red l c h)) {
    .calendar .dot.c4 { background: var(--calendar-4); } .calendar .dot.c5 { background: var(--calendar-5); } .calendar .dot.c6 { background: var(--calendar-6); }
  }
  .calendar .dot.c1 { background: var(--calendar-1); } .calendar .dot.c2 { background: var(--calendar-2); } .calendar .dot.c3 { background: var(--calendar-3); }
`;

/** "14:30" in the time zone of the hub. */
export const clockOf = (t: Translate, ms: number, timeZone: string): string => new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(ms);

/** "Vandaag", "Morgen", "Woensdag 2 december". */
export function dayName(t: Translate, day: CalendarDay | { day: number; date: string }, long = false): string {
  if (day.day === 0) return long ? t('calendar.todayLong', { date: dateText(t, day.date) }) : t('calendar.today');
  if (day.day === 1) return long ? t('calendar.tomorrowLong', { date: dateText(t, day.date) }) : t('calendar.tomorrow');
  return dateText(t, day.date);
}

const dateText = (t: Translate, date: string): string => {
  const text = new Intl.DateTimeFormat(t.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.parse(`${date}T12:00:00Z`));
  return text.charAt(0).toLocaleUpperCase(t.locale) + text.slice(1);
};

const colourOf = (calendar: Calendar, id: string): number => calendar.calendars.find((info) => info.id === id)?.colour ?? 1;
const nameOf = (calendar: Calendar, id: string): string => calendar.calendars.find((info) => info.id === id)?.name ?? '';
export const titleOf = (event: CalendarEvent, show: CalendarShow, t: Translate): string => (show.busy ? t('calendar.busy') : event.title);

/** One appointment with a time: when, the colour of its calendar, what, and maybe where. Read out as one sentence. */
export function eventRow(calendar: Calendar, event: CalendarEvent & { over?: boolean }, t: Translate, show: CalendarShow, options: { first?: boolean; range?: boolean } = {}): TemplateResult {
  const start = clockOf(t, event.start!, calendar.timeZone);
  const when = options.range ? `${start} – ${clockOf(t, event.end!, calendar.timeZone)}` : start;
  const title = titleOf(event, show, t);
  const where = show.location && !show.busy && event.location ? event.location : '';
  const said = [when, title, where, nameOf(calendar, event.calendar)].filter(Boolean).join(', ');
  return html`<li class="event${options.first ? ' first' : ''}${event.over ? ' over' : ''}" aria-label=${said}>
    <span class="time" aria-hidden="true">${when}</span><i class="dot c${colourOf(calendar, event.calendar)}" aria-hidden="true"></i>
    <span class="title" aria-hidden="true">${title}${where ? html`<small>${where}</small>` : nothing}</span></li>`;
}

/** What lasts the whole day, as labels. */
export function wholeDays(calendar: Calendar, events: readonly CalendarEvent[], t: Translate, show: CalendarShow): TemplateResult | typeof nothing {
  if (events.length === 0) return nothing;
  return html`<div class="whole" role="list">${events.map((event) => html`<span class="chip" role="listitem">
    <i class="dot c${colourOf(calendar, event.calendar)}" aria-hidden="true"></i><span><span class="unseen">${t('calendar.wholeDayPrefix')} </span>${titleOf(event, show, t)}</span></span>`)}</div>`;
}

/** Why there is nothing to show, in short and in full. */
function emptyText(state: ReadState<Calendar> | null, t: Translate): { short: string; full: string; loading: boolean } {
  const loading = !state || (state.at === null && state.error === null);
  if (loading) return { short: '', full: t('calendar.loading'), loading };
  if (!state.value) {
    const said = state.error === 'none' || state.error === 'app-may-not' ? t('widget.homeOnly') : state.error === 'update' ? t('widget.updateApp') : t('calendar.failed');
    return { short: said, full: said, loading };
  }
  return { short: t('calendar.add'), full: t('calendar.add'), loading };
}

/** The calendar on a tile: narrow the next appointment, wide today from now, with days a second row of the days after it. */
export function calendarFace(state: ReadState<Calendar> | null, t: Translate, options: CalendarFaceOptions): TemplateResult {
  const calendar = state?.value ?? null;
  if (!calendar || calendar.calendars.length === 0) {
    const { short, full, loading } = emptyText(state, t);
    return html`<div class="face calendar${options.compact ? ' line' : ''}" role="img" aria-label=${full}>
      <mh-icon name=${calendar ? 'calendar_add_on' : 'calendar_month'} aria-hidden="true"></mh-icon>${loading ? nothing : html`<span class="none" aria-hidden="true">${short}</span>`}</div>`;
  }
  const { now, show } = options;
  const old = calendar.calendars.some((info) => info.problem !== null) ? calendar.calendars.map((info) => info.updatedAt ?? 0).reduce((a, b) => Math.min(a, b), now) : null;
  const oldLine = old !== null && old > 0 ? html`<span class="more">${t('calendar.old', { time: clockOf(t, old, calendar.timeZone) })}</span>` : nothing;
  if (!options.wide || options.compact) {
    const { event, day, laterToday } = calendarNext(calendar, now, show);
    // nothing with a time this week, but something all day today: that
    const whole = event ? undefined : calendarDays(calendar, now, { ...show, count: 1 })[0]!.allDay[0];
    if (whole && !options.compact) {
      const said = `${t('calendar.today')}, ${titleOf(whole, show, t)}`;
      return html`<div class="face calendar" role="img" aria-label=${said}><mh-icon name="calendar_month" aria-hidden="true"></mh-icon>
        <div class="narrow" aria-hidden="true"><span class="when">${t('calendar.today')}</span><span class="what">${titleOf(whole, show, t)}</span>${oldLine}</div></div>`;
    }
    const when = event ? `${day === 0 ? t('calendar.today') : day === 1 ? t('calendar.tomorrow') : dateText(t, calendarDays(calendar, now, { count: day + 1 })[day]!.date)} ${clockOf(t, event.start!, calendar.timeZone)}` : '';
    const more = !event ? '' : day > 0 ? t('calendar.nothingToday') : laterToday > 0 ? t('calendar.later', { n: laterToday }) : '';
    const said = event ? [when, titleOf(event, show, t), more].filter(Boolean).join(', ') : t('calendar.nothingWeek');
    if (options.compact) {
      return html`<div class="face calendar line" role="img" aria-label=${said}><mh-icon name="calendar_month" aria-hidden="true"></mh-icon>
        ${event ? html`<span class="when" aria-hidden="true">${when}</span><span class="what" aria-hidden="true">${titleOf(event, show, t)}</span>` : html`<span class="none" aria-hidden="true">${said}</span>`}</div>`;
    }
    return html`<div class="face calendar" role="img" aria-label=${said}><mh-icon name="calendar_month" aria-hidden="true"></mh-icon>
      <div class="narrow" aria-hidden="true">${event ? html`<span class="when">${when}</span><span class="what">${titleOf(event, show, t)}</span>${more ? html`<span class="more">${more}</span>` : nothing}`
        : html`<span class="none">${said}</span>`}${oldLine}</div></div>`;
  }
  const days = calendarDays(calendar, now, { ...show, count: options.days ? CALENDAR_DAYS : 2 });
  const [today, tomorrow] = days;
  // wide without days: today, or tomorrow when nothing is left of today
  const shown = options.days ? days.filter((day) => day.day === 0 || day.allDay.length + day.timed.length > 0)
    : today!.timed.length + today!.allDay.length > 0 ? [today!] : [today!, tomorrow!];
  const firstId = shown.flatMap((day) => day.timed)[0];
  return html`<div class="face calendar" role="group" aria-label=${t('widget.calendar')}>
    ${shown.map((day) => html`<span class="day">${dayName(t, day)}</span>
      ${wholeDays(calendar, day.allDay, t, show)}
      ${day.timed.length > 0 ? html`<ul aria-label=${dayName(t, day)}>${day.timed.slice(0, CALENDAR_ROWS).map((event) => eventRow(calendar, event, t, show, { first: event === firstId }))}</ul>`
        : day.allDay.length === 0 ? html`<span class="none">${day.day === 0 ? t('calendar.nothingToday') : t('calendar.nothing')}</span>` : nothing}`)}
    ${oldLine}</div>`;
}
