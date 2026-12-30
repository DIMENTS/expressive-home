import type { Translate } from '../i18n/index';
import type { FoundFlag } from './flags';
import type { WidgetFile } from './widget-file';
import { readCode } from './workbench/read-code';

// What there is to say about the code of a widget beside its flags, and all of it in words: for whoever decides about a widget
// without having made it.

/** What is good to know. `ticks`: a clock that goes off every `ms`; null when the code does not say it as a number. */
export type WidgetNote = { id: 'ticks'; ms: number | null } | { id: 'animates' };

/** The most clocks that are told apart: more say nothing new. */
const MOST = 20;

/** The script without its comments, and of its texts only that they are there: what it does. */
const doing = (js: string): string => readCode(js, 'js').lines.flat().map(({ text, ink }) => (ink === 'comment' ? ' ' : ink === 'text' ? '"' : text)).join('');

const NUMBER = /\d[\d_]*(?:\.\d+)?(?:e\d+)?/;
const SUM = new RegExp(String.raw`^${NUMBER.source}(?:\s*[*/]\s*${NUMBER.source})*$`, 'i');

/** What a number comes to, or numbers multiplied and divided. */
function numberOf(written: string): number | null {
  if (!SUM.test(written)) return null;
  let all = 1;
  for (const [, sign, digits = ''] of written.matchAll(/([*/]?)\s*([^\s*/]+)/g)) {
    const one = Number(digits.replaceAll('_', ''));
    all = sign === '/' ? all / one : all * one;
  }
  return Number.isFinite(all) ? all : null;
}

/** How often each clock goes, in the order of the code. */
function clocksIn(code: string): (number | null)[] {
  const clocks: { at: number; ms: number | null }[] = [];
  /** The brackets that are open here, with what stands in a clock: where it begins, and its first commas. */
  const open: { clock: number | null; commas: number[] }[] = [];
  for (const { index, 0: mark } of code.matchAll(/(?<![\w$])setInterval\s*\(|[([{}\]),]/g)) {
    if (mark === ',') {
      const { clock, commas } = open.at(-1) ?? { clock: null, commas: [] };
      if (clock !== null && commas.length < 2) commas.push(index);
    } else if (/[([{]$/.test(mark)) {
      open.push({ clock: mark.length > 1 ? index : null, commas: [] });
    } else {
      const done = open.pop();
      if (!done || done.clock === null) continue;
      const [from = index, to = index] = done.commas;
      const written = code.slice(from + 1, to).trim();
      // without a time it goes as fast as it can
      clocks.push({ at: done.clock, ms: written === '' ? 0 : numberOf(written) });
    }
  }
  // one that never ends
  for (const { clock } of open) if (clock !== null) clocks.push({ at: clock, ms: null });
  return clocks.sort((a, b) => a.at - b.at).map(({ ms }) => ms);
}

/** What the script of a widget does by itself, each once. The other parts can do no such thing: a script in the HTML never runs. */
export function notesOf(widget: WidgetFile): WidgetNote[] {
  const code = doing(widget.js);
  const ticks = [...new Set(clocksIn(code))].slice(0, MOST).map((ms): WidgetNote => ({ id: 'ticks', ms }));
  return [...ticks, ...(/(?<![\w$])requestAnimationFrame(?![\w$])/.test(code) ? [{ id: 'animates' } as const] : [])];
}

/** How many lines of code there are to read. */
export function codeLines(widget: WidgetFile): number {
  return [widget.html, widget.css, widget.js].reduce((all, code) => all + (code.trim() === '' ? 0 : code.trimEnd().split(/\r\n|\r|\n/).length), 0);
}

/** A flag in the words of the workbench, with where it stands. What a maker can do about it is left out. */
export const flagText = ({ flag, part, line }: FoundFlag, t: Translate): string =>
  t('flagNote.at', { text: flag === 'photo-data' ? t('flagNote.photo') : t(`workbench.flag.${flag}`), where: t(`workbench.tab.${part}`), line });

/** "minuut", "5 minuten", "1,5 seconden": a time that comes back, so of one there is no number. */
function everyText(ms: number, locale: string): string {
  const [unit, size] = ms % 60_000 === 0 ? ['minute', 60_000] as const : ms >= 1000 ? ['second', 1000] as const : ['millisecond', 1] as const;
  const parts = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 1 }).formatToParts(ms / size);
  const digits = parts.filter(({ type }) => type !== 'unit' && type !== 'literal').map(({ value }) => value).join('');
  return (digits === '1' ? parts.filter(({ type }) => type === 'unit') : parts).map(({ value }) => value).join('');
}

export function noteText(note: WidgetNote, t: Translate): string {
  if (note.id === 'animates') return t('flagNote.animates');
  return note.ms !== null && note.ms > 0 ? t('flagNote.ticks', { time: everyText(note.ms, t.locale) }) : t('flagNote.ticksUnknown');
}
