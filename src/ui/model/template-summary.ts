import type { TileSpec } from '../../dashboard/types';
import type { Translate } from '../../i18n';
import { readTemplate } from '../../templates/check';
import { canTemplate, TEMPLATE_LIMITS, type ForKind, type TemplateKind } from '../../templates/types';

// What is said of templates outside the window they are made in. The app needs it before any window is there.

interface Summary { name: string; kinds: readonly ForKind[]; css: string; broken: boolean }
const summaries = new Map<string, Summary>();
/** What the list says of a text. It is read once, for as long as there are not many more than a library holds. */
export function summaryOf(text: string): Summary {
  let known = summaries.get(text);
  if (!known) {
    const { template, draft } = readTemplate(text);
    known = { name: draft?.name ?? '', kinds: draft?.kinds ?? [], css: draft?.css ?? '', broken: !template };
    if (summaries.size > 2 * TEMPLATE_LIMITS.templates) summaries.clear();
    summaries.set(text, known);
  }
  return known;
}

/** What a template is called; one without a name is a new one. */
export const templateName = (text: string, t: Translate): string => summaryOf(text).name.trim() || t('templates.newName');

/** The kinds of tiles that a template can draw, of the tiles that are somewhere. */
export const kindsOn = (specs: Iterable<TileSpec>): ReadonlySet<TemplateKind> => new Set([...specs].filter(canTemplate).map(({ kind }) => kind as TemplateKind));
