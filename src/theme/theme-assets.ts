import { assetName } from '../files/resolve';
import type { SeenFile } from '../files/types';
import { tokenize } from './css/tokens';
import { VALUE_LAYERS, type ThemeFile, type ThemeValues } from './look';

// The files of the house that a theme names, in its values and in its CSS. A theme never holds a file itself. What a text names
// is found here for everybody, and changed here to another name.

/**
 * 'asset:' and a name, wherever it stands: not the end of another word, and not the start of what is no name. A letter or a
 * digit of any script goes on with it; every other sign ends it, such as the curly quotes that a keyboard or a chat makes.
 */
const NAMED = /(?:^|[^\w-])(asset:[a-z][a-z0-9-]*)(?![\w\\\-\p{L}\p{M}\p{N}]|\.\w)/gu;

/**
 * Every file that a text names, each once, whatever the text does with it: what stands in a comment or in a rule that does
 * nothing counts as well, since it works again as soon as somebody puts it back.
 */
export function assetsIn(text: string): string[] {
  const found = [...text.matchAll(NAMED)].map((match) => match[1]!);
  // a letter can be written as a code, which only the reader of CSS knows: once without the comments, once with what is in them
  if (text.includes('\\')) for (const part of [text, text.replace(/\/\*|\*\//g, ' ')]) found.push(...tokenize(part).filter(({ type }) => type === 'string' || type === 'url').map(({ value }) => value));
  return [...new Set(found.flatMap((value) => assetName(value) ?? []))];
}

/** What a file is called instead, by the name it has now; the same name when that stays. */
export type NewName = (name: string) => string;

/**
 * A text that names its files by their other names wherever it does, also in a comment; every other sign stays as it was
 * written. A name that is written in a code of CSS stays as it is: a name of before goes on working.
 */
export const mapAssets = (text: string, nameFor: NewName): string => text.replace(NAMED, (whole: string, ref: string) => {
  const name = assetName(ref);
  const to = name === null ? name : nameFor(name);
  return to === name ? whole : `${whole.slice(0, -ref.length)}asset:${to}`;
});
const oneName = (names: readonly string[], to: string): NewName => (name) => (names.includes(name) ? to : name);
/** The same, where one file has another name now. */
export const renamedAssets = (text: string, names: readonly string[], to: string): string => mapAssets(text, oneName(names, to));

/** Every value of a theme with what it is called, light and dark apart, also one that this version does not know. */
const valuesOf = (file: ThemeFile): [name: string, value: string][] => VALUE_LAYERS.flatMap((layer) => Object.entries(file.values?.[layer] ?? {}));

/** Where a theme names each of its files: by the names of the values, and whether its CSS does. */
export function themeAssetPlaces(file: ThemeFile): Map<string, { values: string[]; css: boolean }> {
  const places = new Map<string, { values: string[]; css: boolean }>();
  const at = (name: string) => places.get(name) ?? places.set(name, { values: [], css: false }).get(name)!;
  for (const [value, text] of valuesOf(file)) for (const name of assetsIn(text)) at(name).values.push(value);
  for (const name of file.css ? assetsIn(file.css.text) : []) at(name).css = true;
  return places;
}

/** The files of a theme, each once: those of its values first, then those of its CSS. */
export const themeAssets = (file: ThemeFile): string[] => [...themeAssetPlaces(file).keys()];

/** A theme that names its files by their other names wherever it does; the same object when all of them stay. */
export function mapThemeAssets(file: ThemeFile, nameFor: NewName): ThemeFile {
  const renamed = (text: string): string => mapAssets(text, nameFor);
  const values = valuesOf(file).some(([, text]) => renamed(text) !== text)
    ? Object.fromEntries(Object.entries(file.values!).map(([layer, own]) => [layer, Object.fromEntries(Object.entries<string>(own ?? {}).map(([name, text]) => [name, renamed(text)]))])) as ThemeValues : null;
  const text = file.css && renamed(file.css.text);
  if (!values && text === file.css?.text) return file;
  return { ...file, ...(values ? { values } : {}), ...(file.css ? { css: { ...file.css, text: text! } } : {}) };
}
/** The same, where one file has another name now. */
export const renameAssets = (file: ThemeFile, names: readonly string[], to: string): ThemeFile => mapThemeAssets(file, oneName(names, to));

/**
 * A theme as it can go to somebody without its files, or without those that are `gone`: without the values that name one, and
 * for the rest exactly what it was. Its CSS stays as it is written, as a rule whose file is not there does nothing. The same
 * object when no value names one.
 */
export function withoutAssets(file: ThemeFile, gone: (name: string) => boolean = () => true): ThemeFile {
  const names = (text: string): boolean => assetsIn(text).some(gone);
  if (!valuesOf(file).some(([, text]) => names(text))) return file;
  const { values: before, ...rest } = file;
  const values: ThemeValues = {};
  for (const layer of VALUE_LAYERS) {
    const kept = Object.entries(before?.[layer] ?? {}).filter(([, text]) => !names(text));
    if (kept.length > 0) values[layer] = Object.fromEntries(kept);
  }
  return Object.keys(values).length > 0 ? { ...file, values } : rest;
}

/** What is known of the colours of the files of a house, by their names: `#rrggbb` each, and none for a file that is not there. */
export type Pictures = (name: string) => readonly string[];

/** Of these files the colours each has most of and what they are together, by a name of now or of before; a file whose contents are lost is not to be seen. */
export function picturesOf(files: readonly SeenFile[]): Pictures {
  return (name) => {
    const file = files.find((own) => own.name === name || own.aliases.includes(name));
    if (!file || file.lost) return [];
    const { colours = [], average } = file;
    return average === undefined ? colours : [...colours, average];
  };
}
