// The notifications of a hub, as its timeline shows them: who sent it, when, and the text.

import type { WidgetSettingValue } from '../dashboard/types';
import type { Translate } from '../i18n/index';
import { timeText } from '../i18n/format';
import { cleanName } from '../layout/refs';
import { groupIds } from './more';
import { isRecord, itemsOf, rawId, rawText } from './raw';
import type { SettingDef } from './settings';

export interface Notice {
  id: string;
  /** Who sent it, such as `homey:manager:flow`. */
  owner: string;
  /** Its name as the hub gives it; empty when it gives none. */
  ownerName: string;
  /** When, in ms. */
  at: number;
  /** As the hub gives it, marks and all. */
  text: string;
}

/** The longest text of a notification that is kept. */
const TEXT_MAX = 1000;
/** The longest id of a sender that is read; one longer is never cut. */
const OWNER_MAX = 1000;

/** The notifications as the hub (`GET /api/manager/notifications/notification`) or the app on it gives them; broken ones are left out. */
export function notificationsFrom(raw: unknown): Notice[] {
  // all of them: the hub may give the oldest first, and the newest are what is shown
  return itemsOf(raw, Number.POSITIVE_INFINITY).flatMap((item): Notice[] => {
    const id = rawId(item['id']);
    const owner = rawId(item['ownerUri'], OWNER_MAX);
    const at = typeof item['dateCreated'] === 'string' ? Date.parse(item['dateCreated']) : Number.NaN;
    const text = rawText(item['excerpt'], TEXT_MAX);
    if (id === null || owner === null || !Number.isFinite(at) || text === null) return [];
    return [{ id, owner, ownerName: cleanName(typeof item['ownerName'] === 'string' ? item['ownerName'] : null) ?? '', at, text }];
  });
}

/** The senders the hub knows (`GET /api/manager/notifications/owner`), by id and name. */
export function ownersFrom(raw: unknown): { id: string; name: string }[] {
  const entries = Array.isArray(raw) ? raw.map((item) => [null, item] as const) : isRecord(raw) ? Object.entries(raw) : [];
  return entries.flatMap(([key, item]) => {
    if (!isRecord(item)) return [];
    const id = rawId(item['id'], OWNER_MAX) ?? rawId(key, OWNER_MAX);
    if (id === null) return [];
    return [{ id, name: cleanName(typeof item['name'] === 'string' ? item['name'] : null) ?? id }];
  });
}

/** The most notifications a timeline shows, in its window too. */
export const TIMELINE_MAX = 50;

/** What the hub may put in a text to make a word bold; it is left out, as the text is shown as plain text. */
const MARKS = /\*\*/g;
/** Characters that do not show or steer the direction of the text. */
const UNSEEN = /[\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/** A text as the timeline shows it: without marks and characters that do not show, on one line, trimmed. */
export function plainText(text: string): string {
  return text.replace(/\s+/g, ' ').replace(UNSEEN, '').replace(MARKS, '').replace(/ {2,}/g, ' ').trim();
}

/** What a timeline shows: from those chosen (none chosen is everyone), newest first, at most fifty, as plain text. */
export function timelineItems(notices: readonly Notice[], settings: Readonly<Record<string, WidgetSettingValue>>): Notice[] {
  const from = groupIds(settings['from']);
  return notices
    .filter((notice) => from.length === 0 || from.includes(notice.owner))
    .map((notice) => ({ ...notice, text: plainText(notice.text) }))
    .filter((notice) => notice.text !== '')
    // a sort that keeps the order of the hub for the same moment
    .sort((a, b) => b.at - a.at)
    .slice(0, TIMELINE_MAX);
}

const midnight = (ms: number): number => { const day = new Date(ms); return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(); };
/** How many days of the device lie between two moments: 0 the same day, 1 the day before. */
const daysBetween = (at: number, now: number): number => Math.round((midnight(now) - midnight(at)) / 86_400_000);

/** Whether a notification is of today or earlier, by the day of the device. */
export const noticeDay = (at: number, now: number): 'today' | 'earlier' => (daysBetween(at, now) <= 0 ? 'today' : 'earlier');

/** When: "Zojuist", "3 min", "11:02" today, "gisteren 21:30", "vrijdag 18:40" this week, "20 november 09:05" before. */
export function noticeWhen(at: number, now: number, t: Translate): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t('timelineWidget.now');
  if (minutes < 60) return t('timelineWidget.minutes', { n: minutes });
  const time = timeText(new Date(at), t);
  const days = daysBetween(at, now);
  if (days <= 0) return time;
  if (days === 1) return t('timelineWidget.yesterday', { time });
  const day = new Intl.DateTimeFormat(t.locale, days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }).format(at);
  return `${day} ${time}`;
}

/** From whom and when, as the line under a notification says it: "Flows · 3 min". */
export const noticeMeta = (notice: Notice, now: number, t: Translate): string[] => [notice.ownerName, noticeWhen(notice.at, now, t)].filter((part) => part !== '');

/** The sentence a screen reader hears: the name of the widget, then each notification with from whom and when. */
export function timelineLabel(items: readonly Notice[], now: number, t: Translate, name: string): string {
  if (items.length === 0) return `${name}: ${t('timelineWidget.empty')}`;
  return `${name}: ${items.map((item) => `${item.text} (${noticeMeta(item, now, t).join(', ')})`).join('; ')}`;
}

/** The settings of a timeline: from whom, from the senders the hub knows, by name; and more lines when wide. */
export function timelineSettings(owners: readonly { id: string; name: string }[], t: Translate): SettingDef[] {
  const values = [...owners].sort((a, b) => a.name.localeCompare(b.name, t.locale)).map(({ id, name }) => ({ id, title: name }));
  return [
    { id: 'from', type: 'pick', title: t('widget.setting.from'), none: t('timelineWidget.empty'), help: t('timelineWidget.everyone'), values },
    { id: 'more', type: 'checkbox', title: t('widget.setting.moreLines'), default: false },
  ];
}
