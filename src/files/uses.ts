import type { MessageKey, Translate } from '../i18n';
import type { HubLayout } from '../layout/types';
import { templateAssets } from '../templates/assets';
import type { TemplateEntry } from '../templates/types';
import { lettersInCss } from '../theme/letters';
import type { ThemeFile } from '../theme/look';
import { themeAssetPlaces } from '../theme/theme-assets';
import { widgetName, type OwnLookup } from '../widgets/catalog';
import { pickedWord } from '../widgets/picked';
import { takenNames } from './names';
import { assetName } from './resolve';
import type { FilesView, SeenFile } from './types';

// Where the files of the house are used. Whoever knows a place that can name a file gives a list of what it names there;
// `usesOf()` puts those lists beside the files. A use too many keeps a file, one too few throws away what somebody still has.

/**
 * `name`: of what uses it, '' for a theme that has none. `part`: what of a theme or of a tile it is there, which has a line
 * of its own. `how`: what it does there, each reason once; none where the name or the part says it.
 */
export interface FileUse {
  what: 'theme' | 'board' | 'all' | 'section' | 'plan' | 'tile' | 'room' | 'album' | 'widget' | 'template';
  id: string; part?: 'letter' | 'display' | 'icon' | 'shape'; name: string; how: readonly MessageKey[];
}
/**
 * `ref`: the name as it stands there, with or without 'asset:' before it; it can be one of before. `held`: the file was chosen
 * there by hand, so no other one gets that name.
 */
export type FoundUse = { ref: string; use: FileUse; held?: true };

/** What a file is that this value of a theme names, where that has a line of its own. */
function partOf(value: string): FileUse['part'] {
  switch (value) {
    case 'font-family': return 'letter';
    case 'font-display': return 'display';
    case 'pick-tile-shape': case 'pick-icon-off': case 'pick-icon-on': return 'shape';
    default: return value.startsWith('icon-file-') ? 'icon' : undefined;
  }
}

/** What themes name, in their values and in their CSS: a theme is there once for every file and what that is there. */
export function themeUses(themes: readonly ThemeFile[]): FoundUse[] {
  return themes.flatMap((file) => {
    const letters = lettersInCss(file);
    return [...themeAssetPlaces(file)].flatMap(([ref, { values, css }]): FoundUse[] => {
      const lines = new Map<FileUse['part'], Set<MessageKey>>();
      const add = (part: FileUse['part'], ...how: MessageKey[]): void => { lines.set(part, new Set([...lines.get(part) ?? [], ...how])); };
      for (const name of values) {
        const part = partOf(name);
        add(part, ...(part ? [] : [name === 'page-photo' ? 'files.how.backdrop' : 'files.how.value'] as const));
      }
      // a letter of a value and of CSS says both, or it would seem to be of CSS alone
      if (css && letters.includes(ref)) add('letter', ...(lines.has('letter') ? ['files.how.value'] as const : []), 'files.how.css');
      else if (css) add(undefined, 'files.how.css');
      return [...lines].map(([part, how]) => ({ ref, use: { what: 'theme', id: file.id, ...(part ? { part } : {}), name: file.name, how: [...how] } }));
    });
  });
}

/** What widgets name in their settings, on every dashboard of these layouts. `ownName`: of an own widget, which else is just a widget. */
export function widgetUses(layouts: readonly HubLayout[], t: Translate, ownName?: OwnLookup): FoundUse[] {
  const tiles = layouts.flatMap(({ dashboards }) => dashboards).flatMap(({ sections }) => sections ?? []).flatMap((section) => section.tiles);
  return tiles.flatMap(({ id, spec, label }) => {
    if (spec.kind !== 'widget') return [];
    const values = Object.values(spec.settings).filter((value) => typeof value === 'string');
    const chosen = new Set(values.flatMap((value) => assetName(pickedWord('asset', value) ?? '') ?? []));
    const refs = new Set(values.flatMap((value) => assetName(pickedWord('asset', value) ?? value) ?? []));
    return [...refs].map((ref): FoundUse => ({
      ref, ...(chosen.has(ref) ? { held: true } : {}), use: { what: 'widget', id, name: label ?? widgetName(spec, t, ownName), how: ['files.how.widget'] },
    }));
  });
}

/** What templates name, each a place of its own: also one with a mistake in it or that waits for a yes, for that can still come right. `nameOf`: of a text. */
export const templateFileUses = (items: readonly Pick<TemplateEntry, 'id' | 'text'>[], nameOf: (text: string) => string, t: Translate): FoundUse[] =>
  items.flatMap(({ id, text }) => templateAssets(text).map((ref): FoundUse => ({ ref, use: { what: 'template', id, name: t('files.use.template', { name: nameOf(text) }), how: [] } })));

/** One place that is found twice, such as by a name of now and by one of before, is one use with all its reasons. */
function together(uses: readonly FileUse[]): FileUse[] {
  const places = new Map<string, FileUse>();
  for (const use of uses) {
    const key = `${use.what} ${use.id} ${use.part ?? ''}`;
    const before = places.get(key);
    places.set(key, before ? { ...before, how: [...new Set([...before.how, ...use.how])] } : use);
  }
  return [...places.values()];
}

/**
 * The uses of every file by its name of now, with an empty list for one that nothing names; the names that are `missing`
 * here; and per file the names of before that nothing names any more.
 */
export function usesOf(files: readonly SeenFile[], found: readonly FoundUse[]): {
  byName: ReadonlyMap<string, readonly FileUse[]>; missing: readonly string[]; idleAliases: ReadonlyMap<string, readonly string[]>;
} {
  const named = found.map(({ ref, use }) => ({ name: assetName(ref) ?? ref, use }));
  const names = new Set(named.map(({ name }) => name));
  const taken = takenNames({ files });
  const idle = files.map((file) => [file.name, file.aliases.filter((name) => !names.has(name))] as const);
  return {
    byName: new Map(files.map((file) => [file.name, together(named.filter(({ name }) => name === file.name || file.aliases.includes(name)).map(({ use }) => use))])),
    missing: [...names].filter((name) => !taken.has(name)),
    idleAliases: new Map(idle.filter(([, unused]) => unused.length > 0)),
  };
}

/** Where a name is in use that no file has: whatever gets that name is shown there at once. */
export const usesOfName = (files: readonly SeenFile[], found: readonly FoundUse[], name: string): FileUse[] => (
  takenNames({ files }).has(name) ? [] : together(found.filter(({ ref }) => (assetName(ref) ?? ref) === name).map(({ use }) => use))
);

/** Where a name was chosen by hand that no file has, so that this file cannot get it: not for the one that had it last. */
export function usesThatHold({ files, trash }: Pick<FilesView, 'files' | 'trash'>, found: readonly FoundUse[], { id }: Pick<SeenFile, 'id'>, name: string): FileUse[] {
  const last = trash.filter((line) => line.name === name || line.aliases.includes(name)).at(-1);
  return last?.id === id ? [] : usesOfName(files, found.filter(({ held }) => held), name);
}
