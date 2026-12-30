import { FILE_LIMITS, INCOMING_LIMITS } from '../files/limits';
import { isFileName } from '../files/names';
import type { HubLayout } from '../layout/types';
import type { PackTemplate } from '../theme/package-file';
import { isOwnThemeId } from '../theme/theme-file';
import { isTemplateId, WIDGET_USE } from './ids';
import { canTemplate, TEMPLATE_KINDS, TEMPLATE_LIMITS, type ForKind, type PackageParts, type TemplateEntry, type TemplateKinds, type TemplateOp, type TemplatesDoc, type ThemeTemplates } from './types';

// The templates of a house as data, with every rule about who made one, which number its text has and whether it waits for a
// yes. The hub, a page and a browser on its own all apply these: none of them says anything about that itself.

export type TakeIn = Extract<TemplateOp, { takeIn: unknown }>;
export type RestorePackage = Extract<TemplateOp, { restorePackage: unknown }>;

/**
 * A next version of a package that is there already: nothing of it counts before the theme with the mark `look` is there.
 * `had`: the files the one before had. No page hears of it.
 */
export interface Coming { look: string; items: readonly PackTemplate[]; kinds: TemplateKinds; files: readonly string[]; had: readonly string[]; allow: boolean }
export type AllComing = Readonly<Record<string, Coming>>;
/** The package that went last, or that another version came for: what is no longer there of it, as it was, and its line. */
export interface PackageBefore { theme: string; line: ThemeTemplates; back: readonly TemplateEntry[] }

/** `coming` and `was`: only when there are any. */
export type AppliedTemplates = { ok: true; doc: TemplatesDoc; undone: readonly TemplateEntry[]; coming?: AllComing; was?: PackageBefore } | { ok: false; error: 'at-home' | 'bad' | 'too-big' | 'full' };

/** Room for a whole library in one change, and for what goes with it. */
const MAX_OPS = 2 * TEMPLATE_LIMITS.templates;
/** The mark of a theme, as `lookMark` makes it. */
const MARK = /^[0-9a-f]{8}$/;
const FOR_KINDS: readonly string[] = [...TEMPLATE_KINDS, 'any'] satisfies ForKind[];
/** What a page away from home never decides. */
const AT_HOME: readonly string[] = ['consent', 'revoke', 'resume'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const listOf = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : []);
const entriesOf = (raw: unknown): [string, unknown][] => (isRecord(raw) ? Object.entries(raw) : []);
const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** Whether a text is about a template: before that there is nothing but space and comments. Any other is never kept. */
export function beginsAsTemplate(text: string): boolean {
  let rest = text.trimStart();
  while (rest.startsWith('<!--')) {
    const end = rest.indexOf('-->', 4);
    if (end === -1) return false;
    rest = rest.slice(end + 3).trimStart();
  }
  return /^<template\b/.test(rest);
}

/** Why a text is not kept; null when it is. One with an error in it is: whoever is writing it may stop halfway. */
const refusalOf = (text: string): 'bad' | 'too-big' | null => (bytes(text) > TEMPLATE_LIMITS.textBytes ? 'too-big' : beginsAsTemplate(text) ? null : 'bad');

/** What counts for the limit of all together, as it is kept: the texts, and what the themes chose. */
export const templatesBytes = ({ items, themes }: Pick<TemplatesDoc, 'items' | 'themes'>): number => bytes(JSON.stringify([items.map(({ text }) => text), themes]));

/** Every choice that is one. A widget is never chosen for a kind here. */
const kindsOf = (raw: unknown): TemplateKinds => Object.fromEntries(entriesOf(raw).filter(([kind, use]) => FOR_KINDS.includes(kind) && (use === false || isTemplateId(use))));
const isEmpty = ({ kinds, items, files }: ThemeTemplates): boolean => Object.keys(kinds).length + items.length + files.length === 0;

/** Whether everybody in the house sees a template at work. */
export const works = ({ from, rev, waiting, consent }: TemplateEntry): boolean => !waiting && (from === 'house' || consent === rev);

/** A template as it was kept. Of whom nobody knows is of somebody else, and without a yes to this very text that waits. */
function entryOf(raw: unknown, revision: number): TemplateEntry | null {
  if (!isRecord(raw)) return null;
  const { id, text, waiting, consent } = raw;
  if (!isTemplateId(id) || typeof text !== 'string' || refusalOf(text)) return null;
  const from = raw['from'] === 'house' ? 'house' : 'other';
  const known = isNumber(raw['rev']);
  const rev = known ? raw['rev'] as number : revision;
  const allowed = known && waiting !== true && consent === rev;
  return { id, text, from, rev, ...(waiting === true || (from === 'other' && !allowed) ? { waiting: true } : {}), ...(allowed ? { consent: rev } : {}) };
}

/** The document while it is too large without the lines of themes that are not there, the first of them first. */
function lightened(doc: TemplatesDoc, there: readonly string[]): TemplatesDoc {
  let over = templatesBytes(doc) - TEMPLATE_LIMITS.totalBytes;
  if (over <= 0) return doc;
  return {
    ...doc,
    themes: Object.fromEntries(Object.entries(doc.themes).filter(([id, line]) => {
      if (over <= 0 || there.includes(id)) return true;
      over -= bytes(JSON.stringify({ [id]: line })) - 2;
      return false;
    })),
  };
}

/**
 * What was kept, read so that it is always a good library: what is right of it stays. A theme that is not there keeps what
 * it chose, for it may only be missing for now; `themes`, those that are there, only says what goes first from a library
 * that is too large.
 */
export function normalizeTemplates(raw: unknown, themes?: readonly string[]): TemplatesDoc {
  const kept = isRecord(raw) ? raw : {};
  const said = isNumber(kept['revision']) ? kept['revision'] : 0;
  const items: TemplateEntry[] = [];
  for (const one of listOf(kept['items'])) {
    const entry = entryOf(one, said);
    if (entry && items.length < TEMPLATE_LIMITS.templates && !items.some(({ id }) => id === entry.id)) items.push(entry);
  }
  const lines = entriesOf(kept['themes']).flatMap(([id, line]): [string, ThemeTemplates][] => {
    if (!isOwnThemeId(id) || !isRecord(line)) return [];
    const read = { kinds: kindsOf(line['kinds']), items: [...new Set(listOf(line['items']).filter(isTemplateId))], files: [...new Set(listOf(line['files']).filter(isFileName))] };
    return isEmpty(read) ? [] : [[id, read]];
  });
  // no text to come may get a number that one of these has
  const revision = Math.max(said, ...items.map(({ rev }) => rev));
  let doc: TemplatesDoc = { revision, ...(kept['paused'] === true ? { paused: true } : {}), items, themes: Object.fromEntries(lines) };
  if (themes) doc = lightened(doc, themes);
  while (doc.items.length > 0 && templatesBytes(doc) > TEMPLATE_LIMITS.totalBytes) doc = { ...doc, items: doc.items.slice(0, -1) };
  return lightened(doc, []);
}

/** What still waited for its theme when it was kept. One with anything wrong in it is none: it can be taken in again. */
export function normalizeComing(raw: unknown): AllComing {
  return Object.fromEntries(entriesOf(raw).flatMap(([theme, one]): [string, Coming][] => {
    if (!isRecord(one)) return [];
    const { look, had, allow, items, kinds, files } = one;
    const parts = partsOf({ theme, items, kinds, files });
    if (!parts || typeof look !== 'string' || !MARK.test(look) || !Array.isArray(had) || parts.items.some(({ text }) => refusalOf(text))) return [];
    return [[theme, { look, items: parts.items, kinds: parts.kinds, files: parts.files, had: had.filter(isFileName), allow: allow === true }]];
  }));
}

const isChoice = ([kind, use]: [string, unknown]): boolean => FOR_KINDS.includes(kind) && (use === false || isTemplateId(use) || (typeof use === 'string' && use.startsWith(WIDGET_USE)));

/** The parts of a package as a page sends them, with no more names of files than `most`; null when they are not that. */
function partsOf({ theme, items, kinds, files }: Record<string, unknown>, most: number = INCOMING_LIMITS.files): PackageParts | null {
  const isItem = (one: unknown): one is PackTemplate => isRecord(one) && Object.keys(one).sort().join(',') === 'id,text' && isTemplateId(one['id']) && typeof one['text'] === 'string';
  if (!isOwnThemeId(theme) || !isRecord(kinds) || !Object.entries(kinds).every(isChoice)) return null;
  if (!Array.isArray(items) || items.length > MAX_OPS || !items.every(isItem)) return null;
  if (!Array.isArray(files) || files.length > most || !files.every(isFileName)) return null;
  return { theme, items: items.map(({ id, text }) => ({ id, text })), kinds: kindsOf(kinds), files: [...new Set(files)] };
}

/** One change as a page sends it, with nothing in it that a page has no say in; null when it is none. */
function opOf(raw: unknown): TemplateOp | null {
  if (!isRecord(raw)) return null;
  const [name, ...more] = Object.keys(raw);
  if (name === undefined || more.length > 0) return null;
  const given = raw[name];
  const fields = isRecord(given) ? Object.keys(given).sort().join(',') : null;
  const { id, text, rev, theme, kinds } = isRecord(given) ? given : {};
  switch (name) {
    case 'save': case 'restore': {
      // a page can only be stricter than it has to be
      const pasted = name === 'save' && fields === 'id,pasted,text' && (given as Record<string, unknown>)['pasted'] === true;
      if ((fields !== 'id,text' && !pasted) || !isTemplateId(id) || typeof text !== 'string') return null;
      return name === 'restore' ? { restore: { id, text } } : { save: { id, text, ...(pasted ? { pasted } : {}) } };
    }
    case 'consent': return fields === 'id,rev' && isTemplateId(id) && isNumber(rev) ? { consent: { id, rev } } : null;
    case 'remove': return isTemplateId(given) ? { remove: given } : null;
    case 'revoke': return isTemplateId(given) ? { revoke: given } : null;
    case 'resume': return given === true ? { resume: true } : null;
    case 'kinds': {
      return fields === 'kinds,theme' && isOwnThemeId(theme) && isRecord(kinds) && Object.entries(kinds).every(isChoice) ? { kinds: { theme, kinds: kindsOf(kinds) } } : null;
    }
    case 'dropPackage': return isOwnThemeId(given) ? { dropPackage: given } : null;
    case 'takeIn': {
      if (!isRecord(given) || (fields !== 'allow,files,items,kinds,theme' && fields !== 'allow,files,items,kinds,look,theme')) return null;
      const [parts, { allow, look }] = [partsOf(given), given];
      if (!parts || typeof allow !== 'boolean' || ('look' in given && !(typeof look === 'string' && MARK.test(look)))) return null;
      return { takeIn: { ...parts, allow, ...(typeof look === 'string' ? { look } : {}) } };
    }
    case 'restorePackage': {
      const parts = isRecord(given) && fields === 'files,items,kinds,theme' ? partsOf(given, FILE_LIMITS.files) : null;
      return parts ? { restorePackage: parts } : null;
    }
    default: return null;
  }
}

/** The changes a page sent; null when any of them is not one. What is wrong with a text the library says when it is applied. */
export function parseTemplateOps(raw: unknown): TemplateOp[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_OPS) return null;
  const ops = raw.map(opOf);
  return ops.every((op) => op !== null) ? ops : null;
}

type Refusal = Extract<AppliedTemplates, { ok: false }>['error'];

/** A template of which nobody sees anything until somebody at home allows it. */
const held = ({ consent: _yes, ...rest }: TemplateEntry): TemplateEntry => ({ ...rest, waiting: true });

const sameSet = (one: readonly string[], other: readonly string[]): boolean => new Set(one).size === new Set(other).size && one.every((item) => other.includes(item));
/** Whether two themes chose the same for every kind. */
export const sameKinds = (one: TemplateKinds, other: TemplateKinds): boolean => FOR_KINDS.every((kind) => one[kind as ForKind] === other[kind as ForKind]);
const NOTHING: ThemeTemplates = { kinds: {}, items: [], files: [] };
const union = (...lists: (readonly string[])[]): string[] => [...new Set(lists.flat())];
/** The files of a package with those of the versions before it, the newest first: never more than a house can have, so that all of it can come back. */
const filesOf = (now: readonly string[], had: readonly string[]): string[] => union(now, had).slice(0, FILE_LIMITS.files);

/** What a library is changed with, beside the document itself. */
interface ChangeFacts {
  away: boolean;
  undone: readonly TemplateEntry[];
  themes?: readonly string[];
  forgets?: boolean;
  used?: () => ReadonlySet<string>;
  lookOf?: (theme: string) => string | null;
  coming?: AllComing | undefined;
  was?: PackageBefore | undefined;
}

/** A library while it is being changed. */
class Changing {
  thrown: readonly TemplateEntry[] = [];
  /** The themes something was chosen for now: one that is taken in comes right after what it draws with. */
  readonly chosen: string[] = [];
  items: readonly TemplateEntry[];
  themes: Readonly<Record<string, ThemeTemplates>>;
  paused: boolean;
  undone: readonly TemplateEntry[];
  coming: AllComing;
  was: PackageBefore | undefined;
  /** The themes that something came for in this change that waits for them. */
  readonly staged: string[] = [];
  private readonly away: boolean;

  constructor(doc: TemplatesDoc, private readonly rev: number, private readonly facts: ChangeFacts) {
    ({ items: this.items, themes: this.themes } = doc);
    ({ undone: this.undone, was: this.was, away: this.away } = facts);
    this.coming = facts.coming ?? {};
    this.paused = doc.paused === true;
  }

  apply(op: TemplateOp): Refusal | null {
    if ('save' in op) return this.save(op.save);
    if ('restore' in op) return this.restore(op.restore);
    if ('remove' in op) return this.remove([op.remove]);
    if ('consent' in op) return this.consent(op.consent);
    if ('revoke' in op) return this.revoke(op.revoke);
    if ('kinds' in op) return this.choose(op.kinds);
    if ('dropPackage' in op) return this.drop(op.dropPackage);
    if ('takeIn' in op) return this.takeIn(op.takeIn);
    if ('restorePackage' in op) return this.restorePackage(op.restorePackage);
    this.paused = false;
    return null;
  }

  private there(id: string): TemplateEntry | undefined {
    return this.items.find((entry) => entry.id === id);
  }

  private put(entry: TemplateEntry): null {
    this.items = this.there(entry.id) ? this.items.map((one) => (one.id === entry.id ? entry : one)) : [...this.items, entry];
    return null;
  }

  /** A text that is new here: from away and out of somebody else's hands it waits for a yes, whatever stood in its place. */
  private save({ id, text, pasted }: { id: string; text: string; pasted?: true }): Refusal | null {
    const refusal = refusalOf(text);
    if (refusal || this.there(id)?.text === text) return refusal;
    const waits = this.away || pasted;
    return this.put({ id, text, from: waits ? 'other' : 'house', rev: this.rev, ...(waits ? { waiting: true } : {}) });
  }

  /**
   * Exactly what was thrown away comes back as it was, with the yes it had. Anything else is a text as any other, of
   * somebody else unless it is known to be of the house.
   */
  private restore(given: { id: string; text: string }): Refusal | null {
    const isIt = (one: TemplateEntry): boolean => one.id === given.id && one.text === given.text;
    const old = [...this.undone, ...this.thrown].reverse().find(isIt);
    if (!old || this.there(given.id)) return this.save(this.facts.forgets && old?.from !== 'house' ? { ...given, pasted: true } : given);
    this.undone = this.undone.filter((one) => !isIt(one));
    this.thrown = this.thrown.filter((one) => !isIt(one));
    return this.put(old);
  }

  private remove(ids: readonly string[]): null {
    this.thrown = [...this.thrown, ...this.items.filter(({ id }) => ids.includes(id))];
    this.items = this.items.filter(({ id }) => !ids.includes(id));
    return null;
  }

  /** Only for the text that was seen: with another text it has another number. */
  private consent({ id, rev }: { id: string; rev: number }): Refusal | null {
    const entry = this.there(id);
    if (entry?.rev !== rev) return 'bad';
    if (works(entry)) return null;
    const { waiting: _waits, ...rest } = entry;
    return this.put({ ...rest, consent: rev });
  }

  /** Also for what was thrown away under this name: a yes that was taken back never comes back with an old text. */
  private revoke(id: string): Refusal | null {
    const entry = this.there(id);
    if (!entry) return 'bad';
    const waits = (gone: readonly TemplateEntry[]): TemplateEntry[] => gone.map((one) => (one.id === id ? held(one) : one));
    this.undone = waits(this.undone);
    this.thrown = waits(this.thrown);
    if (this.was) this.was = { ...this.was, back: waits(this.was.back) };
    this.coming = Object.fromEntries(Object.entries(this.coming).map(([theme, one]) => [theme, one.items.some((item) => item.id === id) ? { ...one, allow: false } : one]));
    return this.put(held(entry));
  }

  private choose({ theme, kinds }: { theme: string; kinds: TemplateKinds }): null {
    const { items = [], files = [] } = this.themes[theme] ?? {};
    const line: ThemeTemplates = { kinds: kindsOf(kinds), items, files };
    this.themes = isEmpty(line) ? without(this.themes, theme) : { ...this.themes, [theme]: line };
    this.chosen.push(theme);
    return null;
  }

  private lineOf(theme: string): ThemeTemplates {
    return Object.hasOwn(this.themes, theme) ? this.themes[theme]! : NOTHING;
  }

  private setLine(theme: string, line: ThemeTemplates): void {
    this.themes = isEmpty(line) ? without(this.themes, theme) : { ...this.themes, [theme]: line };
    this.chosen.push(theme);
  }

  /** Those of them that no tile and no other theme than this one has, and that the house did not write itself. */
  private loose(ids: readonly string[], theme: string): string[] {
    const needed = neededBeside(this.themes, theme);
    const tiles = this.facts.used?.();
    return ids.filter((id) => this.there(id)?.from !== 'house' && !needed.has(id) && !tiles?.has(id));
  }

  /** What came along with a theme, but for what the house wrote anew itself, and what a tile or another theme has or draws with. */
  private drop(theme: string): null {
    const line = this.lineOf(theme);
    const goes = this.loose(line.items, theme);
    if (line.items.length > 0) this.was = { theme, line: { ...line, files: this.coming[theme]?.had ?? line.files }, back: this.items.filter(({ id }) => goes.includes(id)) };
    this.coming = without(this.coming, theme);
    this.themes = without(this.themes, theme);
    return this.remove(goes);
  }

  /** The templates of a package that comes in, each with its yes or waiting for one. What was allowed already stays that. */
  private bring(items: readonly PackTemplate[], allow: boolean): void {
    for (const { id, text } of items) {
      const here = this.there(id);
      if (here?.text !== text) this.put({ id, text, from: 'other', rev: this.rev, ...(allow ? { consent: this.rev } : { waiting: true }) });
      else if (allow) this.consent(here);
    }
  }

  /**
   * All of a package of somebody else. What there was of the one before stays of it, so that it goes with it. While another
   * version of its theme is there, or something of it without its theme, it waits for the theme it goes with. The very text
   * that came with something else of somebody else is that one.
   */
  private takeIn({ theme, items, kinds, files, allow: said, look }: TakeIn['takeIn']): Refusal | null {
    const line = this.lineOf(theme);
    if (new Set(items.map(({ id }) => id)).size < items.length) return 'bad';
    for (const { id, text } of items) {
      const refusal = refusalOf(text);
      if (refusal) return refusal;
      const here = this.there(id);
      if (here && (here.from === 'house' || (!line.items.includes(id) && here.text !== text))) return 'bad';
    }
    const allow = said && !this.away;
    const before = this.coming[theme];
    const had = before?.had ?? line.files;
    this.coming = without(this.coming, theme);
    const now = { items: this.items, line: { ...line, files: had } };
    this.bring(items, allow);
    const next: ThemeTemplates = { kinds: kindsOf(kinds), items: union(items.map(({ id }) => id), line.items), files: filesOf(files, had) };
    const shown = this.facts.lookOf?.(theme);
    // of a theme that is not there nothing is seen yet, unless a tile has a template that is in it
    const there = shown === undefined || shown === look || (shown === null && isEmpty(line) && !items.some(({ id }) => now.items.some((one) => one.id === id)));
    if (look === undefined || there || JSON.stringify([this.items, next]) === JSON.stringify([now.items, now.line])) {
      if (!isEmpty(line) && this.items !== now.items) this.was = { theme, line: now.line, back: now.items.filter((one) => this.there(one.id) !== one) };
      this.setLine(theme, next);
      return null;
    }
    this.items = now.items;
    this.coming = { ...this.coming, [theme]: { look, items: items.map(({ id, text }) => ({ id, text })), kinds: next.kinds, files: [...files], had, allow } };
    this.staged.push(theme);
    // a file that came in for it is there now, whatever becomes of the rest
    this.setLine(theme, { ...line, files: next.files });
    return null;
  }

  /** The theme that this waited for is there. What the house wrote itself meanwhile stays, and so does what is no longer of this package. */
  arrive(theme: string): void {
    const { items, kinds, files, had, allow } = this.coming[theme]!;
    const line = this.lineOf(theme);
    this.coming = without(this.coming, theme);
    this.bring(items.filter(({ id, text }) => { const here = this.there(id); return !here || here.text === text || (here.from !== 'house' && line.items.includes(id)); }), allow);
    this.setLine(theme, { kinds, items: union(items.map(({ id }) => id), line.items), files: filesOf(files, had) });
  }

  /**
   * Exactly the package that went, or that another version came for, comes back as it was, with the yes it had; from away
   * that is no yes. With anything else in it all that is not there now waits for one.
   */
  private restorePackage({ theme, items, kinds, files }: PackageParts): Refusal | null {
    if (new Set(items.map(({ id }) => id)).size < items.length) return 'bad';
    // what waited for its theme never counted
    const line = { ...this.lineOf(theme), files: this.coming[theme]?.had ?? this.lineOf(theme).files };
    this.coming = without(this.coming, theme);
    const isIt = (one: PackTemplate) => (other: PackTemplate): boolean => one.id === other.id && one.text === other.text;
    const { was } = this;
    const exact = was !== undefined && was.theme === theme && sameKinds(was.line.kinds, kinds) && sameSet(was.line.files, files)
      && was.back.every((one) => items.some(isIt(one))) && items.every((one) => was.back.some(isIt(one)) || (was.line.items.includes(one.id) && this.items.some(isIt(one))));
    for (const { id, text } of items) {
      const here = this.there(id);
      const refusal = refusalOf(text);
      if (refusal) return refusal;
      if (here && here.text !== text && (here.from === 'house' || !line.items.includes(id))) return 'bad';
    }
    const [back, own] = exact ? [was.back, was.line] : [[], { kinds: kindsOf(kinds), items: items.map(({ id }) => id), files: [...files] }];
    for (const one of back) {
      const here = this.there(one.id);
      if (here?.text !== one.text) this.put(this.away ? held(one) : one);
      else if (here.from === 'other' && !this.away) this.put(one);
    }
    this.bring(items, false);
    const extra = line.items.filter((id) => !own.items.includes(id));
    const goes = this.loose(extra, theme);
    this.remove(goes);
    this.setLine(theme, { ...own, items: union(own.items, extra.filter((id) => !goes.includes(id) && this.there(id) !== undefined)) });
    if (exact) {
      this.was = undefined;
      this.undone = this.undone.filter((one) => !back.some(isIt(one)));
    }
    return null;
  }
}

const without = <T>(themes: Readonly<Record<string, T>>, theme: string): Readonly<Record<string, T>> => Object.fromEntries(Object.entries(themes).filter(([id]) => id !== theme));
/** What another theme than this one has, or draws with. */
const neededBeside = (themes: TemplatesDoc['themes'], theme: string): ReadonlySet<string | false> => new Set(Object.values(without(themes, theme)).flatMap(({ kinds, items }) => [...items, ...Object.values(kinds)]));

/** Why so much is not kept; null when it is. */
const overOf = (doc: Pick<TemplatesDoc, 'items' | 'themes'>): 'full' | 'too-big' | null =>
  (doc.items.length > TEMPLATE_LIMITS.templates ? 'full' : templatesBytes(doc) > TEMPLATE_LIMITS.totalBytes ? 'too-big' : null);

/** The library with everything in it that waits for its theme, were that there. */
function withAll(doc: TemplatesDoc, coming: AllComing): TemplatesDoc {
  const changing = new Changing(doc, doc.revision + 1, { away: false, undone: [], coming });
  for (const theme of Object.keys(coming)) changing.arrive(theme);
  return { ...doc, items: changing.items, themes: changing.themes };
}

/**
 * The library after a change: all of it or nothing, and the same document when nothing is different. `away`: it comes from a
 * page away from home; `undone`, `coming` and `was`: what was thrown away before and can still come back, and what waits for
 * its theme, as the last change gave them, also when the document stayed the same; `themes`: those that are there, for what
 * another one chose makes room when there is none; `forgets`: `undone` is not everything that ever went, so a text that comes
 * back without being in it can be of anybody; `used`: the templates that a tile has itself; `lookOf`: the mark of a theme as
 * it is there, null when it is not. Without `lookOf` nothing waits for a theme.
 */
export function applyTemplateOps(doc: TemplatesDoc, ops: readonly TemplateOp[], how: ChangeFacts): AppliedTemplates {
  if (how.away && ops.some((op) => Object.keys(op).some((name) => AT_HOME.includes(name)))) return { ok: false, error: 'at-home' };
  const changing = new Changing(doc, doc.revision + 1, how);
  for (const op of ops) {
    const error = changing.apply(op);
    if (error) return { ok: false, error };
  }
  const { items, themes, paused, chosen, undone, staged } = changing;
  let { coming, was } = changing;
  // a text that came and went in this one change nobody saw: its number is for the text that did stay, or for the next one
  const thrown = changing.thrown.filter(({ rev }) => rev <= doc.revision);
  if (was?.back.some(({ rev }) => rev > doc.revision)) was = undefined;
  if (items.length > TEMPLATE_LIMITS.templates) return { ok: false, error: 'full' };
  let next: TemplatesDoc = { revision: doc.revision, ...(paused ? { paused } : {}), items, themes };
  if (how.themes) next = lightened(next, [...how.themes, ...chosen]);
  const over = overOf(next);
  if (over) return { ok: false, error: over };
  if (Object.keys(coming).length > 0 && overOf(withAll(next, coming))) {
    // what somebody began before and did not finish makes room
    coming = Object.fromEntries(Object.entries(coming).filter(([theme]) => staged.includes(theme)));
    const still = overOf(withAll(next, coming));
    if (still) return { ok: false, error: still };
  }
  return {
    ok: true,
    doc: JSON.stringify(next) === JSON.stringify(doc) ? doc : { ...next, revision: doc.revision + 1 },
    // all that went in one change can come back, also when that was more than is remembered otherwise
    undone: thrown.length > 0 ? [...undone, ...thrown].slice(-Math.max(TEMPLATE_LIMITS.undone, thrown.length)) : undone,
    ...(Object.keys(coming).length > 0 ? { coming } : {}), ...(was ? { was } : {}),
  };
}

/** The library when the themes that something waited for are there, and what still waits; the same when none of them is. */
export function arrivedTemplates(doc: TemplatesDoc, coming: AllComing, lookOf: (theme: string) => string | null): { doc: TemplatesDoc; coming: AllComing } {
  const there = Object.keys(coming).filter((theme) => lookOf(theme) === coming[theme]!.look);
  if (there.length === 0) return { doc, coming };
  const changing = new Changing(doc, doc.revision + 1, { away: false, undone: [], coming });
  for (const theme of there) changing.arrive(theme);
  return { doc: { ...doc, revision: doc.revision + 1, items: changing.items, themes: changing.themes }, coming: changing.coming };
}

/** What `dropPackage` would take, never what the house wrote itself; `uses`: how often a tile has one itself, whatever the themes draw with. */
export function packageOf(doc: TemplatesDoc, theme: string, uses: ReadonlyMap<string, number>): { items: TemplateEntry[]; kinds: TemplateKinds; files: string[] } {
  const line = Object.hasOwn(doc.themes, theme) ? doc.themes[theme]! : NOTHING;
  const needed = neededBeside(doc.themes, theme);
  return { items: doc.items.filter(({ id, from }) => from !== 'house' && line.items.includes(id) && !needed.has(id) && !uses.get(id)), kinds: line.kinds, files: [...line.files] };
}

/** The templates that a tile of these dashboards has itself. */
export const usedByTiles = (layouts: readonly HubLayout[]): ReadonlySet<string> => new Set(layouts.flatMap(({ dashboards }) => dashboards)
  .flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles)
  .flatMap(({ spec, template }) => (template?.use && !template.use.startsWith(WIDGET_USE) && canTemplate(spec) ? [template.use] : [])));

/** The library when a theme was thrown away: what it chose goes with it, the templates that came along stay. */
export function withoutTheme(doc: TemplatesDoc, theme: string): TemplatesDoc {
  return Object.hasOwn(doc.themes, theme) ? { ...doc, revision: doc.revision + 1, themes: without(doc.themes, theme) } : doc;
}

/** Whether two names are the same to whoever reads them, whatever is written in capitals. */
export const isSameName = (one: string, other: string): boolean => one.trim().toLowerCase() === other.trim().toLowerCase();

/** The name, or else that name with the first number that is free; never longer than a name may be. */
export function freeTemplateName(name: string, taken: readonly string[], limit: number = TEMPLATE_LIMITS.name): string {
  const cut = (length: number): string => [...name].slice(0, length).join('').trimEnd();
  let free = cut(limit);
  for (let number = 2; taken.some((name) => isSameName(name, free)); number += 1) free = `${cut(limit - ` ${number}`.length)} ${number}`;
  return free;
}
