import { createTranslate, t } from '../../src/i18n';
import type { MessageKey } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { nl } from '../../src/i18n/nl';

type Params = Record<string, string | number>;

/** Keys written short: the start they share, and what comes after it, with spaces between. */
export const keysOf = (short: Readonly<Record<string, string>>): MessageKey[] =>
  Object.entries(short).flatMap(([start, ends]) => ends.trim().split(/\s+/).map((end) => `${start}.${end}` as MessageKey));

/** The text of a key in Dutch and in English. */
export const both = (key: string, params?: Params): [string, string] => [t(key as MessageKey, params), createTranslate('en')(key as MessageKey, params)];

/** The keys in a list that miss a text in one of the languages. */
export const without = (keys: readonly string[]): string[] => keys.filter((key) => !(key in nl) || !(key in en));

const places = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]!).sort();

/** What is wrong with a list of texts: one that is not there, has other places to fill in, begins or ends with a space, or has a straight quote. */
export function wrongTexts(keys: readonly MessageKey[]): string[] {
  const missing = without(keys);
  const wrong = keys.filter((key) => !missing.includes(key) && (
    places(nl[key]).join() !== places(en[key]).join() || [nl[key], en[key]].some((text) => text.trim() === '' || text !== text.trim() || /['"]/.test(text))));
  return [...missing, ...wrong, ...keys.filter((key, at) => keys.indexOf(key) !== at)];
}
