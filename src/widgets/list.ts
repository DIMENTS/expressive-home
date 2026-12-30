import { newStoreId, STORE_MAX, storeBytes, type GivenEntry, type Json, type StoreOp, type StoreSight } from './stores';

// A list of lines to tick off, as it is kept in a store. Every line has a key of its own, so that two devices that add
// something at the same time never touch the same line. The words that were on it before are one key together, of which the
// last one sent stays: what is lost there is found again from the lines. Everything here gives the changes to send.

/** The most lines, letters of a line, words from before, letters of such a word, and words that are offered at a time. */
export const LIST_LIMITS = { rows: 300, text: 200, words: 150, word: 40, offered: 3 } as const;
/** How long a line that was made elsewhere is new. */
export const FRESH_MS = 10 * 60_000;

type Fields = { [key: string]: Json };
type SetOp = Extract<StoreOp, { set: string }>;
export interface ListRow {
  id: string; text: string; done: boolean;
  /** Where it stands: the lines are sorted by this text, and there is always another one between two of them. */
  order: string;
  rev: number; made: number; at: number; own: boolean; waiting: boolean;
  /** All that is kept of it, when that is more than this version knows. */
  whole?: Fields;
}
export interface ListView {
  open: ListRow[]; done: ListRow[];
  /** What was on it before, the last one first. */
  words: string[];
  full: boolean;
  /** The bytes there are for more lines, as the words give way to them. */
  room: number;
}

const ROW = 'item:';
const WORDS = 'words';
/** The key a line is kept under. */
export const rowKey = (id: string): string => `${ROW}${id}`;

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Never a zero at the end: there would be nothing before it. */
const ORDER = /^[0-9a-z]*[1-9a-z]$/;
/** An order that would become longer gives every line a new one. */
const LONGEST = 40;
/** What a line can take, with its key. As much is left free by the words, and twice that by the lines, so that on a full list a line can still be opened again, moved and changed. */
const LINE = 1024;

const sizeOf = (key: string, value: Json): number => storeBytes({ version: 1, rev: 0, entries: { [key]: { value, rev: 0, made: 0, at: 0 } } });
const cleaned = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
/** What somebody typed as the text of a line, or nothing. */
const textOf = (typed: string): string => [...cleaned(typed)].slice(0, LIST_LIMITS.text).join('').trim();
/** The same word, however its capitals are typed and whatever the language of a device. */
const folded = (text: string): string => text.toLowerCase();

/** From the top down. Lines that were given the same order at the same time stand alike on every device: the last one made first. */
const byPlace = (a: ListRow, b: ListRow): number =>
  (a.order === b.order ? b.made - a.made || (a.id < b.id ? -1 : 1) : a.order < b.order ? -1 : 1);

/** A line as it is kept, or null for what is no line. */
function rowOf(id: string, { value, rev, made, at, own }: GivenEntry, waiting: boolean): ListRow | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { text, done, order } = value;
  if (id === '' || typeof text !== 'string' || text.trim() === '' || typeof done !== 'boolean' || typeof order !== 'string' || !ORDER.test(order)) return null;
  return { id, text, done, order, rev, made, at, own: own === true, waiting, ...(Object.keys(value).length > 3 ? { whole: value } : {}) };
}
/** With all that was kept of it, each in its own place: what did not change is then the same value again. */
const valueOf = ({ whole, text, done, order }: ListRow): Json => ({ ...whole, text, done, order });
const setRow = (row: ListRow, seen?: number): SetOp => ({ set: rowKey(row.id), value: valueOf(row), ...(seen === undefined ? {} : { if: seen }) });

/** Each word once, as it came first, and none that is empty or too long to offer. */
function wordsOf(value: unknown): string[] {
  const found = new Map<string, string>();
  for (const word of Array.isArray(value) ? value as unknown[] : []) {
    if (typeof word !== 'string' || word.trim() === '' || [...word].length > LIST_LIMITS.word || found.has(folded(word))) continue;
    found.set(folded(word), word);
  }
  return [...found.values()].slice(0, LIST_LIMITS.words);
}

/** A store read as a list. What is broken, or is something else, is left out. */
export function listView(sight: Pick<StoreSight, 'entries' | 'bytes'>): ListView {
  const rows: ListRow[] = [];
  for (const [key, entry] of sight.entries) {
    const row = key.startsWith(ROW) ? rowOf(key.slice(ROW.length), entry, entry.waiting) : null;
    if (row) rows.push(row);
  }
  rows.sort(byPlace);
  const words = wordsOf(sight.entries.get(WORDS)?.value);
  const room = STORE_MAX.bytes - sight.bytes + (words.length > 0 ? sizeOf(WORDS, words) : 0);
  return {
    open: rows.filter(({ done }) => !done), done: rows.filter(({ done }) => done), words,
    full: rows.length >= LIST_LIMITS.rows || room < 2 * LINE, room,
  };
}

/** Whether somebody else put it there just now; `now` on the clock of who keeps it, as `made` is. */
export function isFresh(row: ListRow, now: number): boolean {
  // one from later than now was made while that clock was wrong
  return !row.own && !row.done && Math.abs(now - row.made) < FRESH_MS;
}

/** An order after `before` and before `after`, of which the first is the lowest; null is the end of the list on that side. */
export function between(before: string | null, after: string | null): string {
  const [low, high] = [before ?? '', after ?? ''];
  // at an end one step is enough: that is where most lines are added, and halving would use it up soon
  const [onTop, below] = [before === null && after !== null, before !== null && after === null];
  let order = '';
  for (let at = 0; ; at += 1) {
    const from = at < low.length ? DIGITS.indexOf(low[at]!) : 0;
    const to = at < high.length ? DIGITS.indexOf(high[at]!) : DIGITS.length;
    if (to - from > 1) return order + DIGITS[onTop ? to - 1 : below ? from + 1 : Math.floor((from + to) / 2)]!;
    // what is shorter than the highest comes before it
    if (to > from && at + 1 < high.length) return order + DIGITS[to]!;
    order += DIGITS[from]!;
  }
}

/** New orders for as many lines, with the same room between all of them. */
function spread(count: number): string[] {
  const step = DIGITS.length ** 3 / (count + 1);
  return Array.from({ length: count }, (_, index) => Math.round(step * (index + 1)).toString(DIGITS.length).padStart(3, '0').replace(/0+$/, ''));
}

/** All lines from the top down, with another order for the one at `index`, so that it stands there. That is one line, as long as there is room. */
function settled(rows: readonly ListRow[], index: number): ListRow[] {
  const before = rows[index - 1]?.order ?? null;
  // between two with the same order there is nothing: what follows with that one moves along
  let end = index + 1;
  while (before !== null && rows[end]?.order === before) end += 1;
  const after = rows[end]?.order ?? null;
  const orders: string[] = [];
  while (orders.length < end - index) orders.push(between(orders.at(-1) ?? before, after));

  const crowded = orders.some((order) => order.length > LONGEST);
  const [first, given] = crowded ? [0, spread(rows.length)] : [index, orders];
  return rows.map((row, at) => (given[at - first] === undefined ? row : { ...row, order: given[at - first]! }));
}
/** The changes for that. Of another line only the place changes: one that changed elsewhere meanwhile stays as it is there. */
const placed = (rows: readonly ListRow[], index: number): SetOp[] =>
  settled(rows, index).flatMap((row, at) => (row === rows[at] ? [] : [setRow(row, at === index ? undefined : row.rev)]));
const allOf = (view: ListView): ListRow[] => [...view.open, ...view.done].sort(byPlace);

/** The words, with those of the lines that are not among them: each one behind that of the line that was made after it. */
function allWords(view: ListView): string[] {
  const words = [...view.words];
  let next = 0;
  for (const text of wordsOf(allOf(view).sort((a, b) => b.made - a.made).map((row) => row.text))) {
    const found = words.findIndex((word) => folded(word) === folded(text));
    if (found < 0) words.splice(next, 0, text);
    next = (found < 0 ? next : found) + 1;
  }
  return words.slice(0, LIST_LIMITS.words);
}

/** The change to these words, if it is one, as far as they fit beside lines that take this much more: the oldest goes first. */
function keep(view: ListView, words: readonly string[], more: number): StoreOp[] {
  const most = Math.min(view.room - more - LINE, STORE_MAX.value);
  const kept = [...words];
  while (kept.length > 0 && sizeOf(WORDS, kept) > most) kept.pop();
  const same = kept.length === view.words.length && kept.every((word, index) => word === view.words[index]);
  return same ? [] : [{ set: WORDS, value: kept }];
}
/** Changes of lines, with that of the words before them, as those may have to make room. */
function fitted(view: ListView, ops: readonly SetOp[], words: readonly string[] = view.words): StoreOp[] {
  const before = new Map(allOf(view).map((row) => [rowKey(row.id), sizeOf(rowKey(row.id), valueOf(row))]));
  return [...keep(view, words, ops.reduce((sum, { set, value }) => sum + sizeOf(set, value) - (before.get(set) ?? 0), 0)), ...ops];
}

/** A new line on top; null when the list is full, or nothing was typed. */
export function addRow(view: ListView, text: string): { id: string; ops: StoreOp[] } | null {
  const typed = textOf(text);
  if (typed === '' || view.full) return null;
  const id = newStoreId().slice(0, 16);
  const row: ListRow = { id, text: typed, done: false, order: '', rev: 0, made: 0, at: 0, own: true, waiting: true };
  return { id, ops: fitted(view, placed([row, ...allOf(view)], 0), wordsOf([typed, ...allWords(view)])) };
}

export const tickRow = (row: ListRow, done: boolean): StoreOp[] => (row.done === done ? [] : [setRow({ ...row, done })]);

/** Without a text nothing changes. */
export function renameRow(view: ListView, row: ListRow, text: string): StoreOp[] {
  const typed = textOf(text);
  return typed === '' || typed === row.text ? [] : fitted(view, [setRow({ ...row, text: typed })]);
}

/** One step past the next line of the same group; null at the end. `place`: which line of its group it is then, from 1. */
export function moveRow(view: ListView, id: string, to: 'up' | 'down'): { ops: StoreOp[]; place: number } | null {
  const group = view.open.some((row) => row.id === id) ? view.open : view.done;
  const from = group.findIndex((row) => row.id === id);
  const next = from + (to === 'up' ? -1 : 1);
  const [row, other] = [group[from], group[next]];
  if (!row || !other) return null;
  // directly beside that line, also when one of the other group stands in between
  const rows = allOf(view).filter((entry) => entry !== row);
  const index = rows.indexOf(other) + (to === 'up' ? 0 : 1);
  rows.splice(index, 0, row);
  return { ops: placed(rows, index), place: next + 1 };
}

export const removeRow = (row: ListRow): StoreOp[] => [{ remove: rowKey(row.id) }];

/**
 * Every line that is ticked off, in the order of the changes; behind those that of the words, when one of a line was lost.
 * One that was opened again elsewhere meanwhile stays.
 */
export const clearDone = (view: ListView): { ops: StoreOp[]; rows: ListRow[] } =>
  ({ ops: [...view.done.map(({ id, rev }) => ({ remove: rowKey(id), if: rev })), ...keep(view, allWords(view), 0)], rows: view.done });

/**
 * Lines that were taken away, back in their place, and what has to move along for that. One that is there after all stays as
 * it is.
 */
export function putBack(view: ListView, rows: readonly ListRow[]): StoreOp[] {
  const now = allOf(view);
  const here = new Set(now.map(({ id }) => id));
  let all = [...now, ...rows.filter(({ id }) => !here.has(id))].sort(byPlace);
  for (const { id } of rows) {
    const index = all.findIndex((row) => row.id === id);
    const { order } = all[index]!;
    // to who keeps it, it is made anew: beside a line with the same order it would come to stand elsewhere
    if (!here.has(id) && (all[index - 1]?.order === order || all[index + 1]?.order === order)) all = settled(all, index);
  }
  const orders = new Map(all.map(({ id, order }) => [id, order]));
  const at = (row: ListRow): ListRow => ({ ...row, order: orders.get(row.id)! });
  return fitted(view, [...rows.map((row) => setRow(at(row), 0)), ...now.filter((row) => row.order !== at(row).order).map((row) => setRow(at(row), row.rev))]);
}

/**
 * The lines of other lists below the ones that are here, each with its own mark and list after list, with the words of all of
 * them. What is here already stays as it is. Null when it does not fit.
 */
export function joinRows(view: ListView, others: readonly ListView[]): StoreOp[] | null {
  const here = allOf(view);
  const marks = new Set(here.map(({ id }) => id));
  const more = others.flatMap(allOf).filter(({ id }) => !marks.has(id));
  let last = here.at(-1)?.order ?? null;
  // where there is nothing yet the lines of one list stay in the very place they have
  const kept = last === null && others.length === 1;
  const ops = more.map((row) => {
    last = kept ? row.order : between(last, null);
    return setRow({ ...row, order: last }, 0);
  });
  const size = ops.reduce((sum, { set, value }) => sum + sizeOf(set, value), 0);
  if (here.length + more.length > LIST_LIMITS.rows || (size > 0 && size > view.room - (here.length > 0 ? LINE : 0))) return null;
  return fitted(view, ops, wordsOf([view, ...others].flatMap(allWords)));
}

/** What was on the list before and starts with what is typed; never what is open now. */
export function offeredWords(view: ListView, typed: string): string[] {
  const start = folded(cleaned(typed));
  if (start === '') return [];
  const open = new Set(view.open.map(({ text }) => folded(text)));
  return view.words.filter((word) => folded(word).startsWith(start) && folded(word) !== start && !open.has(folded(word))).slice(0, LIST_LIMITS.offered);
}
