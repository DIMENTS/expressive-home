import { CHOICE_WORD, parseValueText, tagsOf, type Parsed } from './parse';
import { slotNameProblem, VALUE_TEXT_LIMITS, type Slots, type ValueText } from './types';

/** A text as it stands in the field where it is written, with the devices it can name. */
export interface FieldText { text: string; slots: Slots }

/** What is written in the field for a stored text: its values, or else the plain name, whose braces are only braces. */
export function toField(plain: string | null, value: ValueText | undefined): FieldText {
  return value ? { text: value.text, slots: { ...value.slots } } : { text: (plain ?? '').replace(/[{}]/g, '$&$&'), slots: {} };
}

/**
 * What to store of the text in the field: a plain name without values, or null when nothing is written; or a text with
 * values, next to which the plain name stays what it was. Null when it cannot be read, so that nothing is stored.
 */
export function fromField(text: string, slots: Slots): { plain: string | null; value: ValueText | null } | null {
  const parsed = parseValueText(text);
  if (!parsed.ok) return null;
  if (parsed.plain !== null) return { plain: parsed.plain.trim() === '' ? null : parsed.plain, value: null };
  const used = usedSlots(parsed, slots);
  return { plain: null, value: { text, ...(Object.keys(used).length > 0 ? { slots: used } : {}) } };
}

const beforeDot = (name: string): string => name.split('.', 1)[0]!;
/** The names in a text without what is asked of them, each once. */
const basesOf = (parsed: Parsed & { ok: true }): string[] => [...new Set(parsed.names.map(({ name }) => beforeDot(name)))];

/** The devices that the text names; all of them while it cannot be read. */
export function usedSlots(parsed: Parsed, slots: Slots): Slots {
  if (!parsed.ok) return { ...slots };
  const bases = basesOf(parsed);
  return Object.fromEntries(Object.entries(slots).filter(([name]) => bases.includes(name)));
}

/** The names in a text for which a device is still to be chosen. */
export function openSlots(parsed: Parsed, slots: Slots): string[] {
  return parsed.ok ? basesOf(parsed).filter((name) => slotNameProblem(name) === null && !Object.hasOwn(slots, name)) : [];
}

/** What stands between quotation marks, or a word of a condition. */
const WORDS = /["“”„][^"“”„]*["“”„]?|[^\s(){}<>=!"“”„]+/gu;
/** The name of a value: what stands before the first colon. */
const NAME = /[^\s:{}]+/u;

/** Gives a device another name everywhere in its text, also while the rest cannot be read. */
export function renameSlot(text: string, from: string, to: string): string {
  const renamed = (word: string): string => (beforeDot(word) === from ? to + word.slice(from.length) : word);
  let written = '';
  let done = 0;
  for (const tag of tagsOf(text)) {
    const inside = text.slice(tag.from + 1, tag.to);
    written += text.slice(done, tag.from + 1) + (CHOICE_WORD.test(inside) ? inside.replace(WORDS, renamed) : inside.replace(NAME, renamed));
    done = tag.to;
  }
  return written + text.slice(done);
}

/** The words before the first value of a text, which can serve as its plain name; empty when it begins with one. */
export function leadOf(parsed: Parsed): string {
  const first = parsed.ok ? parsed.nodes[0] : undefined;
  return first?.type === 'text' ? first.text.replace(/[\s:,.\-–·(]+$/u, '').trimStart() : '';
}

/** A name for a device in a text, made of its own; `fallback` is for one without a letter to use. */
export function suggestSlotName(deviceName: string, taken: readonly string[] = [], fallback = 'device'): string {
  const word = deviceName.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '');
  const short = (text: string, room: number): string => text.slice(0, room).replace(/_+$/, '');
  const whole = short(word, VALUE_TEXT_LIMITS.slotName) || fallback;
  // what begins as a value of a device does would still be one with a number behind it
  const base = slotNameProblem(`${whole}2`) === 'capability' ? whole.replaceAll('_', '') : whole;
  const usable = (name: string): boolean => slotNameProblem(name, taken) === null;
  if (usable(base)) return base;
  for (let count = 2; ; count += 1) {
    const name = `${short(base, VALUE_TEXT_LIMITS.slotName - String(count).length)}${count}`;
    if (usable(name)) return name;
  }
}
