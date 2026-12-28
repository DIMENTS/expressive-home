// Small checks for what a hub or the app on it answers: a list may come as an array or as an object by id.

type Obj = Record<string, unknown>;

export const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The objects of a list as the hub gives it, in its order; anything else in it is left out. */
export function itemsOf(raw: unknown, most = 500): Obj[] {
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? Object.values(raw) : [];
  return list.slice(0, most).filter(isRecord);
}

/** An id: text of a sane length, and never a name every object has, such as `__proto__`. */
export const rawId = (value: unknown, longest = 200): string | null =>
  (typeof value === 'string' && value !== '' && value.length <= longest && !(value in Object.prototype) ? value : null);

/** Text of at most `longest` characters, never cut in the middle of a character; null when it is no text. */
export const rawText = (value: unknown, longest: number): string | null => (typeof value === 'string' ? [...value].slice(0, longest).join('') : null);

/** True, false, or null when it is neither. */
export const rawYesNo = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
