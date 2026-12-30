import { assetName } from '../files/resolve';
import { tokenize } from './css/tokens';
import type { ThemeCss, ThemeFile } from './look';
import type { BundledLetter } from './picks';
import { rustigExpressive } from './rustig-expressive';

const GOOGLE_SANS = rustigExpressive.system['font-family']!;
/** The others have the letters of Europe alone: what they lack, such as an arrow, comes from the letter of the dashboard. */
const before = (family: string): string => `"${family} Variable", ${GOOGLE_SANS}`;

/** Each letter that comes with the app, with what shows where it is not there. */
export const LETTER_STACKS: Readonly<Record<BundledLetter, string>> = Object.freeze({
  sans: GOOGLE_SANS,
  system: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  classic: before('Fraunces'),
  mono: before('JetBrains Mono'),
  sleek: before('Outfit'),
  legible: before('Atkinson Hyperlegible Next'),
  rounded: before('Nunito'),
  narrow: before('Oswald'),
});

/** The name under which a letter of the house is on the page. */
export const ownFamily = (name: string): string => `own-${name}`;
/** What to show without the letter of the house in front of it: whoever may not know of the file gets only the letter behind. */
export const withoutOwnLetter = (letters: string): string => letters.replace(/^\s*"own-[^"]*"\s*,\s*/, '');

/** What was found in the CSS of a theme, which can be long and is asked for each time that its look is worked out. */
const read = new WeakMap<ThemeCss, readonly string[]>();

/** The letters of the house in `font-family` of own CSS, which only CSS of version 2 can use. */
export function lettersInCss({ css }: ThemeFile): readonly string[] {
  if (!css || css.version < 2) return [];
  // a name can be written with codes, which only the reader of CSS knows
  if (!/asset:|\\/.test(css.text)) return [];
  const known = read.get(css);
  if (known) return known;
  const found: string[] = [];
  let reading: 'name' | 'letters' | null = null;
  for (const { type, value } of tokenize(css.text)) {
    if (type === 'space') continue;
    if (type === 'ident' && reading === null) reading = value.toLowerCase() === 'font-family' ? 'name' : null;
    else if (reading === 'name') reading = type === 'colon' ? 'letters' : null;
    else if (type === 'semicolon' || type === '}') reading = null;
    else if (reading === 'letters' && type === 'string') found.push(...[assetName(value)].filter((name) => name !== null));
  }
  read.set(css, found);
  return found;
}

/** The letters of the house that a theme shows, by the name of their file, each once: those of the text, of headings, and of its CSS. */
export function lettersOf(file: ThemeFile): readonly string[] {
  const modes = (['light', 'dark'] as const).map((mode) => ({ ...file.values?.both, ...file.values?.[mode] }));
  const inValues = ['font-family', 'font-display'].flatMap((name) => modes.flatMap((values) => assetName((values[name] ?? '').trim()) ?? []));
  return [...new Set([...inValues, ...lettersInCss(file)])];
}

/**
 * The letters of the house under the names they have on the page, each with the letter behind it that the theme has without
 * it (`system`). As soon as one is used, what is touched and what always has to be read says itself that it keeps that letter.
 */
export function withOwnLetters(tokens: Record<string, string>, system: Readonly<Record<string, string>>, inCss: boolean): Record<string, string> {
  const named = (name: string, behind: string): Record<string, string> | null => {
    const file = assetName(tokens[name] ?? '');
    return file === null ? null : { [name]: `"${ownFamily(file)}", ${behind}` };
  };
  const plain = system['font-family'] ?? GOOGLE_SANS;
  const text = named('--font-family', plain);
  const kept = text ? plain : tokens['--font-family']!;
  const display = named('--font-display', system['font-display'] ?? kept);
  return text || display || inCss ? { ...tokens, ...text, ...display, '--font-family-safe': kept, '--font-family-control': kept } : tokens;
}
