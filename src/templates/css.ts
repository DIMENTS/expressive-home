import type { MessageKey, Translate } from '../i18n/index';
import { cssFakesAlarm } from '../theme/css/fake-alarm';
import { sanitizeCss, type CssAssets, type CssMessage, type ScopeNames } from '../theme/css/sanitize';
import type { Pictures } from '../theme/theme-assets';
import type { Markup, TagNode } from './markup';
import { placeOf } from './problems';
import { TEMPLATE_LIMITS, type Block, type Template } from './types';

// The CSS a template has of its own. It hangs in a sheet of the drawing of that template alone: it reaches the blocks in
// there by their names, and nothing of the tile around them.

/** The version of own CSS it is written in: names inside a tile, and everything the inside may do. */
export const TEMPLATE_CSS_VERSION = 2;
/** So many sheets are kept: of all templates a house can have, and of some that are being written. */
const KEPT = TEMPLATE_LIMITS.templates + 10;

/** Something of it that does not count, and why; `alarm`: none of it does. The line is one of the template when that is known. */
export interface CssProblem { kind: CssMessage['kind'] | 'alarm'; line: number; detail: string }

export interface TemplateCssOptions {
  /** `wide` for a template of the house, or once its CSS was allowed on this device; `narrow` for that of somebody else. */
  list: 'wide' | 'narrow';
  /** What its keyframes begin with, so that those of two templates never meet: its id. */
  prefix: string;
  /** The values of every look it is held against: when a block looks like an alarm in one of them, nothing of the CSS counts. */
  looks: readonly Record<string, string>[];
  /** The colours of the files of the house, for the same. */
  pictures?: Pictures;
  /** Where the files are that it names; without it none is there. */
  assets?: CssAssets;
  /** This device draws sparingly: without glass, filters and what keeps moving. */
  calm?: boolean;
  /** The line of the template that a line of its CSS is on (`linesOf`); without it lines count in the CSS itself. */
  line?: (line: number) => number;
}

/** Every name in a template that its CSS can say: its face, any block, a kind of block and what it calls them itself, each with the kinds of blocks it is on. */
export function partsOf({ faces }: Pick<Template, 'faces'>): ScopeNames {
  const parts = new Map<string, Set<string>>([['tpl', new Set(['tpl'])]]);
  const visit = ({ kind, part, children }: Block): void => {
    const own = `block-${kind}`;
    for (const name of ['block', own, ...(part === undefined ? [] : [part])]) parts.set(name, (parts.get(name) ?? new Set()).add(own));
    children.forEach(visit);
  };
  for (const { blocks } of faces) blocks.forEach(visit);
  return new Map([...parts].map(([name, kinds]) => [name, [...kinds]]));
}

/** On which line of a template a line of its CSS is; both count from 1. */
export function linesOf({ text, root }: Markup): (line: number) => number {
  const pieces = (root?.children ?? []).filter((node): node is TagNode => node.type === 'tag' && node.tag === 'css').flatMap((node) => node.children)
    .map((node) => ({ first: placeOf(text, node.at).line, many: text.slice(node.at.from, node.at.to).split('\n').length }));
  return (line) => {
    let before = 0;
    for (const { first, many } of pieces) {
      if (line <= before + many) return first + line - before - 1;
      before += many;
    }
    return line;
  };
}

/** The CSS of a template as its own sheet can have it, and what of it does not count. `parts`: the names there are in it. */
export function templateCss(css: string, parts: ScopeNames, { list, prefix, looks, pictures, assets, calm = false, line = (own) => own }: TemplateCssOptions): { css: string; problems: readonly CssProblem[] } {
  if (css.trim() === '') return { css: '', problems: [] };
  const own = sanitizeCss(css, { list, keyframes: prefix, version: TEMPLATE_CSS_VERSION, ends: true, scope: parts,
    // nobody asks for the letters of the house that only a template names
    ...(assets ? { assets: { picture: assets.picture } } : {}),
  });
  const problems = own.messages.map(({ kind, line: at, detail }): CssProblem => ({ kind, line: line(at), detail }));
  if (looks.some((tokens) => cssFakesAlarm(css, tokens, TEMPLATE_CSS_VERSION, pictures, parts))) return { css: '', problems: [{ kind: 'alarm', line: line(1), detail: '' }, ...problems] };
  return { css: [own, calm ? own.plain : own.effects].map(({ dashboard }) => dashboard).filter((text) => text !== '').join('\n'), problems };
}

/** What does not count of it, in a sentence. */
export const sayCssProblem = ({ kind, line, detail }: CssProblem, t: Translate): string => (
  kind === 'alarm' ? t('template.alarm') : t('css.line', { line, detail, reason: t(kind === 'asset-font' ? 'template.cssLetter' : `css.reason.${kind}` as MessageKey) }));

/**
 * One sheet for every tile that has the same version of a template, by a key that is another one when its CSS is. Null
 * without CSS, and where the browser cannot make a sheet: the blocks are then as the dashboard draws them.
 */
export function createTemplateSheets(make: () => CSSStyleSheet = () => new CSSStyleSheet()): { of(key: string, css: string): CSSStyleSheet | null } {
  const kept = new Map<string, CSSStyleSheet | null>();
  const written = (css: string): CSSStyleSheet | null => {
    try {
      const sheet = make();
      sheet.replaceSync(css);
      return sheet;
    } catch {
      return null;
    }
  };
  return {
    of(key, css) {
      if (css.trim() === '') return null;
      const sheet = kept.has(key) ? kept.get(key)! : written(css);
      // the one that was asked for last stands at the end
      kept.delete(key);
      kept.set(key, sheet);
      if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
      return sheet;
    },
  };
}
