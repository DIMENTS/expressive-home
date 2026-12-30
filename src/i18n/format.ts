import type { Capability } from '../homey/types';
import type { MessageKey, Translate } from './index';

/** A value as text, with its unit apart: the interface may set the unit smaller. */
export interface Formatted { text: string; unit: string }

const NONE = (t: Translate): Formatted => ({ text: t('value.none'), unit: '' });

/** Making one costs far more than using it, and there are only a few. */
const WRITERS = new Map<string, Intl.NumberFormat>();
function writerOf(locale: string, places: number, exact: boolean): Intl.NumberFormat {
  const key = `${locale} ${places} ${exact}`;
  const writer = WRITERS.get(key) ?? new Intl.NumberFormat(locale, { maximumFractionDigits: places, minimumFractionDigits: exact ? places : 0 });
  WRITERS.set(key, writer);
  return writer;
}

/** At most `decimals` decimals, or with `exact` precisely that many; otherwise trailing zeros drop. In the locale of the language. */
function number(value: number, decimals: number, locale: string, exact = false): string {
  return writerOf(locale, Math.max(0, Math.min(20, decimals)), exact).format(value);
}

/** A bare number with at most so many decimals, as numbers are written in the language of the page. */
export const atMost = (value: number, decimals: number, t: Translate): string => number(value, decimals, t.locale);

/** Without a number from the hub: none from 100, otherwise at most one. */
const defaultDecimals = (value: number): number => (Math.abs(value) >= 100 ? 0 : 1);

/** An amount of money, or a price of something: "€", "EUR/kWh". Cents are none: 23.4 of them says enough. */
const MONEY = /^(?:[€$£¥]|EUR|USD|GBP|CHF|SEK|NOK|DKK|PLN|CZK|kr\.?|zł|Kč)(\s?\/\s?\S.*)?$/i;
/** The most decimals of money on a tile, where there is not much room. */
const MONEY_TILE = 3;

/**
 * How many decimals money has, also when they are zero; null when it is no money. What the hub says counts, otherwise it is
 * told to the cent and a price per unit to a tenth of one. On a tile a hundred or more goes without, as any number there.
 */
function moneyPlaces({ units, decimals }: Pick<Capability, 'units' | 'decimals'>, value: number, mode: 'tile' | 'full'): number | null {
  const money = units === null ? null : MONEY.exec(units.trim());
  if (!money) return null;
  const places = decimals ?? (money[1] === undefined ? 2 : 3);
  return mode === 'full' ? places : Math.abs(value) >= 100 ? 0 : Math.min(places, MONEY_TILE);
}

/** Rounds half away from zero, as the number format does; a result of minus zero becomes zero. */
function round(value: number, places: number): number {
  const factor = 10 ** Math.max(0, Math.min(20, places));
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** A range of 0 to 1 reads as a percentage, whatever unit the hub gives. */
export const inPercent = (cap: Pick<Capability, 'min' | 'max'>): boolean => cap.min === 0 && cap.max === 1;

/** The number as it will be shown: in its shown unit, rounded to the shown places or to the `chosen` ones. */
function shownNumber(cap: Capability, value: number, mode: 'tile' | 'full', chosen?: number): { value: number; unit: string; places: number; exact: boolean } {
  let shown = value;
  let unit = cap.units ?? '';
  let decimals = cap.decimals;
  if (inPercent(cap)) {
    // a range of 0 to 1 reads as a percentage, whatever unit the hub gives
    shown = value * 100;
    unit = '%';
    decimals = decimals === null ? null : Math.max(0, decimals - 2);
  }
  let places = decimals ?? defaultDecimals(shown);
  if (mode === 'tile') {
    places = Math.min(places, 1);
    if (unit === '%' || unit === 'W' || Math.abs(shown) >= 100) places = 0;
  }
  const asked = chosen ?? cap.places;
  const sure = asked ?? moneyPlaces(cap, shown, mode);
  const exact = sure !== null;
  places = sure ?? places;
  // Decided after rounding, so 999.6 W shows as 1 kW and never as 1000 W.
  if (unit === 'W' && Math.abs(round(shown, places)) >= 1000) {
    const kilo = asked ?? 1;
    return { value: round(value / 1000, kilo), unit: 'kW', places: kilo, exact };
  }
  return { value: round(shown, places), unit, places, exact };
}

function formatNumber(cap: Capability, value: number, mode: 'tile' | 'full', locale: string, places?: number): Formatted {
  const shown = shownNumber(cap, value, mode, places);
  return { text: number(shown.value, shown.places, locale, shown.exact), unit: shown.unit };
}

/** Whether a number capability shows as zero once rounded, so a sign in front of it would mislead. */
export function showsAsZero(cap: Capability, value: number, mode: 'tile' | 'full'): boolean {
  return shownNumber(cap, value, mode).value === 0;
}

function formatBoolean(cap: Capability, value: boolean, t: Translate): Formatted {
  if (cap.baseId === 'onoff') return { text: t(value ? 'tile.on' : 'tile.off'), unit: '' };
  const own = value ? cap.titleTrue : cap.titleFalse;
  return { text: own ?? t(value ? 'value.yes' : 'value.no'), unit: '' };
}

/**
 * A capability's value as text: short on tiles, in the hub's own precision in the device window.
 * With `places`, or those chosen for the value itself, a number gets exactly that many decimals, in the unit it is shown in,
 * so its width does not jump.
 * Never throws and never shows NaN or undefined: a missing or odd value becomes a dash.
 */
export function formatValue(cap: Capability | undefined, mode: 'tile' | 'full', t: Translate, places?: number): Formatted {
  if (!cap) return NONE(t);
  const { value } = cap;
  if (value === null || value === undefined) return NONE(t);
  if (typeof value === 'boolean') return formatBoolean(cap, value, t);
  if (cap.type === 'enum' || cap.options.length > 0) {
    const option = cap.options.find((o) => o.id === String(value));
    if (option) return { text: option.title, unit: '' };
  }
  if (typeof value === 'number') return Number.isFinite(value) ? formatNumber(cap, value, mode, t.locale, places) : NONE(t);
  // Text where a number belongs is a broken value, not something to show.
  if (typeof value === 'string') return value.trim() === '' || cap.type === 'number' ? NONE(t) : { text: value, unit: '' };
  return NONE(t);
}

/** "45 W", "80%", "–": a space before the unit, except before the percent sign. */
export function joinValue(f: Formatted): string {
  if (!f.unit) return f.text;
  return f.unit === '%' ? `${f.text}%` : `${f.text} ${f.unit}`;
}

/** "1920 × 1440": how wide and how high, never on two lines. */
export const across = (width: number, height: number): string => `${width}\u00a0×\u00a0${height}`;

/** "386 kB", "6,1 MB": decided after rounding, so nothing shows as 1024 kB; what there is, is never nothing. */
export function fileSize(bytes: number, t: Translate): string {
  const kilo = bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0;
  return kilo < 1024 ? `${number(kilo, 0, t.locale)} kB` : `${number(bytes / 1024 ** 2, 1, t.locale)} MB`;
}

/** "4,9": how well something stands out, with one decimal, and never better than it is. */
export const ratioText = (ratio: number, t: Translate): string => number(Math.floor(ratio * 10) / 10, 1, t.locale, true);

/** "2 dagen en 4 uur": at most two adjacent units, the largest first. Empty for a negative or odd number. */
export function formatDuration(minutes: number, t: Translate): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '';
  const whole = Math.floor(minutes);
  if (whole < 1) return t('duration.short');
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const mins = whole % 60;
  const day = (n: number) => t(n === 1 ? 'duration.day' : 'duration.days', { n });
  const hour = (n: number) => t(n === 1 ? 'duration.hour' : 'duration.hours', { n });
  const minute = (n: number) => t(n === 1 ? 'duration.minute' : 'duration.minutes', { n });
  const pair = (a: string, b: string | null) => (b ? t('duration.and', { a, b }) : a);
  if (days > 0) return pair(day(days), hours > 0 ? hour(hours) : null);
  if (hours > 0) return pair(hour(hours), mins > 0 ? minute(mins) : null);
  return minute(mins);
}

/** Goedemorgen from 6 to 12, Goedemiddag to 18, Goedenavond to 24, Goedenacht from 0 to 6. */
export function greetingKey(date: Date): Extract<MessageKey, 'greeting.night' | 'greeting.morning' | 'greeting.afternoon' | 'greeting.evening'> {
  const hour = date.getHours();
  if (hour < 6) return 'greeting.night';
  if (hour < 12) return 'greeting.morning';
  if (hour < 18) return 'greeting.afternoon';
  return 'greeting.evening';
}

/** "Zondag 22 november · 14:32", "Sunday 22 November · 14:32": the time is 24-hour in both languages. */
export function dateLine(date: Date, t: Translate): string {
  return `${dayText(date, t)} · ${timeText(date, t)}`;
}

/** "zondag 22 november", "Sunday 22 November": as it stands within a sentence. */
export function dayWithin(date: Date, t: Translate): string {
  return new Intl.DateTimeFormat(t.locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

/** "Zondag 22 november", "Sunday 22 November". */
export function dayText(date: Date, t: Translate): string {
  const day = dayWithin(date, t);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}`;
}

/** "6 december", "6 December". */
export function dateText(date: Date, t: Translate): string {
  return new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long' }).format(date);
}

/** "14:32", 24-hour in both languages. */
export function timeText(date: Date, t: Translate): string {
  return new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}
