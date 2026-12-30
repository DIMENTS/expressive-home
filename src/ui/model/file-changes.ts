import { FILE_LIMITS } from '../../files/limits';
import type { FileSource } from '../../files/source';
import type { FileOp, FilesNo, SeenFile } from '../../files/types';
import type { Translate } from '../../i18n';
import { applyEdit, type LayoutEdit } from '../../layout/edit';
import type { HubLayout } from '../../layout/types';
import { works } from '../../templates/library';
import { TEMPLATE_LIMITS, type TemplateEntry } from '../../templates/types';
import type { ThemeFile } from '../../theme/look';
import { renameAssets, renamedAssets } from '../../theme/theme-assets';
import { isOfOther } from './look-view';

// for the windows only: the app gets it when one of them asks it for something
export { missingText } from './missing-files';

/** Why the files of the house were not changed, as a sentence. */
export const whyNot = (no: FilesNo, source: FileSource, t: Translate): string => t(`files.no.${no}`, { n: no === 'count' ? source.view().limit.files : FILE_LIMITS.aliases });

/** So many names at most in a message, that lies over what is under it and is read out as a whole. */
const NAMED = 3;
/** Names for in a message: of many only the first, and how many more there are. */
export function someNames(names: readonly string[], t: Translate): string {
  if (names.length <= NAMED) return names.join(', ');
  const first = names.slice(0, NAMED - 1);
  return t('files.andMore', { first: first.join(', '), count: names.length - first.length });
}

/** Throws files away, and names that other files had before; gives the lines the files can be put back from. */
export async function throwAway(source: FileSource, names: readonly string[], aliases: readonly (readonly [name: string, alias: string])[] = []): Promise<{ no: FilesNo } | { back: string[] }> {
  const before = new Set(source.view().trash.map(({ key }) => key));
  const no = await source.change([...names.map((name): FileOp => ({ do: 'remove', name })), ...aliases.map(([name, alias]): FileOp => ({ do: 'drop-alias', name, alias }))]);
  return no ?? { back: source.view().trash.filter(({ key, name, why }) => !before.has(key) && why === 'removed' && names.includes(name)).map(({ key }) => key) };
}

/** Puts back what was thrown away; gives the names it has now, which can be others when its own was taken meanwhile. */
export async function putBack(source: FileSource, keys: readonly string[]): Promise<{ no: FilesNo } | { names: string[] }> {
  const { files, trash } = source.view();
  const [before, lines] = [new Set(files.map(({ id, name }) => `${id} ${name}`)), trash.filter(({ key }) => keys.includes(key))];
  const no = await source.change(keys.map((key) => ({ do: 'restore', key })));
  if (no) return no;
  const ids = new Set(lines.map(({ id }) => id));
  const names = source.view().files.filter(({ id, name }) => ids.has(id) && !before.has(`${id} ${name}`)).map(({ name }) => name);
  return { names: names.length > 0 ? names : lines.map(({ name }) => name) };
}

/** What is known of the themes: which there are, and which of them somebody else made. */
type Themes = { themes: readonly ThemeFile[] } & Parameters<typeof isOfOther>[1];

/**
 * The themes of this house that have a name of before for a file, each with the name of now. Not those of somebody else:
 * whoever allowed their CSS allowed that very text.
 */
export function themesWithNewName(look: Themes, file: Pick<SeenFile, 'name' | 'aliases'>): ThemeFile[] {
  if (file.aliases.length === 0) return [];
  return look.themes.flatMap((theme) => {
    const next = isOfOther(theme, look) ? theme : renameAssets(theme, file.aliases, file.name);
    return next === theme ? [] : [next];
  });
}

/**
 * The templates that name a file by a name of before, each with its text with the name of now, to be saved as it is. Not one
 * of somebody else, for a yes is for one very text, nor one that waits, which a new text would let work. One that has no
 * room for the longer name keeps the old one, that goes on working.
 */
export function templatesWithNewName(items: readonly TemplateEntry[], { name, aliases }: Pick<SeenFile, 'name' | 'aliases'>): { id: string; text: string }[] {
  if (aliases.length === 0) return [];
  return items.filter((entry) => entry.from === 'house' && works(entry)).flatMap(({ id, text: before }) => {
    const text = renamedAssets(before, aliases, name);
    return text === before || new TextEncoder().encode(text).length > TEMPLATE_LIMITS.textBytes ? [] : [{ id, text }];
  });
}

/** What gives a file its name of now wherever a layout has one of before, its photos as well as the icons on its tiles. */
export const newNameEdits = ({ name, aliases }: Pick<SeenFile, 'name' | 'aliases'>): LayoutEdit[] =>
  aliases.flatMap((from) => (['rename-photo', 'rename-icon-file'] as const).map((type) => ({ type, from: `asset:${from}`, to: `asset:${name}` })));

/** The layout with the name of now for a file wherever it has one of before; the same object when it has none. */
export const layoutWithNewName = (layout: HubLayout, file: Pick<SeenFile, 'name' | 'aliases'>): HubLayout => newNameEdits(file).reduce(applyEdit, layout);
