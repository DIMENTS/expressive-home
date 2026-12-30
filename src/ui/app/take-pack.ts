import { ofOneFile, type IncomingFiles } from '../../files/incoming';
import { sameKinds } from '../../templates/library';
import type { PackageParts, TemplateOp, TemplatesDoc } from '../../templates/types';
import type { LiveTheme } from '../../theme/live-file';
import type { ThemeFile } from '../../theme/look';
import { lookMark } from '../../theme/look-mark';
import type { PackTemplate } from '../../theme/package-file';
import type { InPlan } from '../../theme/package-in';
import { mapAssets, mapThemeAssets } from '../../theme/theme-assets';
import type { Slots } from '../../value-text/types';

// A package of somebody else comes in as a whole or not at all: first its files, then its templates, and its theme last, as
// nobody sees anything of it before that. What came in before something went wrong goes out again.

/** What the house had of a package before another version of it came in. */
export type PackBefore = Omit<PackageParts, 'theme'>;

/** `left`: part of it came in, and goes out by itself as soon as the house can be reached again and takes that. */
export type TakeResult = { ok: true } | { ok: false; at: 'files' | 'templates' | 'look'; reason: string; left?: true };

/**
 * What somebody said yes to. `slots`: the devices that were chosen for it, with those that this theme had already; `letGo`: it
 * had some, and all of them were let go of.
 */
export interface PackAnswers { allow: boolean; allowCss: boolean; slots: Slots; letGo?: true }

type Told = { ok: true } | { ok: false; error: string };
type Step = () => Promise<boolean>;

export interface TakePackDeps {
  /** The files that wait for this yes; null away from home. */
  files: Pick<IncomingFiles, 'renamed' | 'accept'> | null;
  /** Takes out what a yes brought in, as if it never came; one that is no longer there is no matter. Rejects when the house cannot be reached. */
  removeFiles(names: readonly string[]): Promise<void>;
  templates(ops: readonly TemplateOp[]): Promise<Told>;
  /** What the house has of templates, as the last answer to a change told it (`TemplateLibrary.list`). */
  library(): TemplatesDoc;
  /**
   * The theme with what follows something in it, in one change, and the library told of it where this page keeps that itself
   * (`looksChanged`). True as soon as the house has it, false when it does not take it and nothing changed; rejects when
   * nobody knows, and then it is asked again.
   */
  look(file: ThemeFile, live: LiveTheme | null, css: 'other'): Promise<boolean>;
  /**
   * The theme, with what follows something in it and whose CSS it has, as it was before `look`; taken out when it was not
   * there. Rejects when the house cannot be reached. Also a while later, and a second time.
   */
  lookBack(theme: string): Promise<void>;
  /** On this device all the CSS of this theme works, and of these templates. */
  allowCss(file: ThemeFile, items: readonly PackTemplate[]): void;
  /** Somebody on this device said yes to these texts. */
  written(items: readonly PackTemplate[]): void;
  /** The devices of this theme from now on; without any it has none any more. */
  slots(theme: string, slots: Slots): void;
  use(theme: string): void;
  before: PackBefore | null;
  /** Resolves when it makes sense to ask again: as soon as a house that was lost can be reached, else after a while. Never at once: nothing else waits in between. */
  reached(): Promise<void>;
}

/** What the house has of the package of a theme, whole; null when there is nothing. */
export function packBefore(doc: TemplatesDoc, theme: string): PackBefore | null {
  if (!Object.hasOwn(doc.themes, theme)) return null;
  const { items, kinds, files } = doc.themes[theme]!;
  return { items: doc.items.filter(({ id }) => items.includes(id)).map(({ id, text }) => ({ id, text })), kinds, files };
}

/** Whether the house has a template of the package of a theme that it did not have before, but for what it wrote itself. */
function hasMore({ items, themes }: TemplatesDoc, theme: string, before: PackBefore): boolean {
  const own = Object.hasOwn(themes, theme) ? themes[theme]!.items : [];
  return items.some((one) => one.from !== 'house' && own.includes(one.id) && !before.items.some(({ id, text }) => id === one.id && text === one.text));
}

/** Without an answer it can be done or not; what is only busy can be asked again. */
export const NO_ANSWER: readonly string[] = ['unreachable', 'busy'];
const NO_ROOM: readonly string[] = ['full', 'count', 'disk'];

/**
 * What still has to go out of the house of a package that did not come in. `before`: what there was of it before the first
 * try; `lookBack`: puts its theme back, when that came; `asking`: what is being asked now.
 */
interface Owed { steps: Step[]; before: PackBefore | null; lookBack: Step | null; files: ReadonlySet<string>; off: boolean; asking: Promise<unknown> }
/** By theme, and as long as the page is there. */
const owed = new Map<string, Owed>();
const running = new Map<string, Promise<TakeResult>>();
/** The files that a yes brought in, until all of the package is there or they went out again. */
const brought = new WeakMap<object, Set<string>>();

/** Takes the steps, each of them once it can be taken; true when that was all of them. */
async function clearUp(theme: string, work: Owed): Promise<boolean> {
  while (work.steps.length > 0) {
    if (work.off) return true;
    if (!await work.steps[0]!()) return false;
    work.steps.shift();
  }
  if (!work.off) owed.delete(theme);
  return true;
}

/** Leaves the house as it was; what cannot go now goes later. */
async function leave(theme: string, owes: Pick<Owed, 'steps' | 'before' | 'lookBack' | 'files'>, deps: TakePackDeps): Promise<{ left?: true }> {
  const work: Owed = { ...owes, off: false, asking: Promise.resolve() };
  owed.set(theme, work);
  const now = clearUp(theme, work);
  work.asking = now;
  if (await now) return {};
  void (async () => {
    let done = false;
    while (!done) {
      await deps.reached();
      if (work.off) return;
      const next = clearUp(theme, work);
      work.asking = next;
      done = await next;
    }
  })();
  return { left: true };
}

async function take(plan: InPlan, answers: PackAnswers, deps: TakePackDeps): Promise<TakeResult> {
  const { id } = plan.theme;
  // what is still owed of a try before this one is wanted now, and when this one fails too the house is as before that one
  const earlier = owed.get(id);
  if (earlier) {
    earlier.off = true;
    await earlier.asking;
    owed.delete(id);
  }
  const before = earlier ? earlier.before : deps.before;
  let lookBack = earlier?.lookBack ?? null;
  const came = (deps.files && brought.get(deps.files)) ?? new Set<string>();
  for (const name of earlier?.files ?? []) came.add(name);
  if (deps.files) brought.set(deps.files, came);

  const takeOutFiles = async (): Promise<boolean> => {
    if (came.size === 0) return true;
    try {
      await deps.removeFiles([...came]);
    } catch {
      return false;
    }
    came.clear();
    return true;
  };
  const takeOutTemplates = async (): Promise<boolean> => {
    const done = await deps.templates([before ? { restorePackage: { theme: id, ...before } } : { dropPackage: id }]);
    if (done.ok || !before || NO_ANSWER.includes(done.error)) return done.ok;
    // something in it is another one here since then: what only waited for its theme goes all the same
    const rest = await deps.templates([{ takeIn: { theme: id, items: [], kinds: before.kinds, files: [], allow: false } }]);
    return rest.ok && !hasMore(deps.library(), id, before);
  };

  /** The end of a yes that did not work out. `templates`: some of these can be there. */
  const fail = async (at: 'files' | 'templates' | 'look', reason: string, templates = earlier !== undefined): Promise<TakeResult> =>
    ({ ok: false, at, reason, ...await leave(id, { steps: [...(lookBack ? [lookBack] : []), ...(templates ? [takeOutTemplates] : []), takeOutFiles], before, lookBack, files: came }, deps) });

  if (deps.files) {
    const { added, failed } = await deps.files.accept();
    for (const name of added) came.add(name);
    const stop = failed.find(({ no }) => !ofOneFile(no));
    if (stop && !earlier) {
      // these are held for another yes, and go out when nobody holds them any more; without room for all of them none is there
      if (added.length === 0 && NO_ROOM.includes(stop.no)) came.clear();
      return { ok: false, at: 'files', reason: stop.no, ...(came.size > 0 ? { left: true } : {}) };
    }
    if (failed.length > 0) return fail('files', (stop ?? failed[0]!).no);
  }

  // a name can have been taken since the plan was made
  const asked = new Map([...plan.names].map(([name, here]) => [here, name]));
  const names = deps.files?.renamed();
  const nameOf = (here: string): string => { const name = asked.get(here) ?? here; return names?.get(name) ?? name; };
  const theme = names ? mapThemeAssets(plan.theme, nameOf) : plan.theme;
  const items = [...plan.add, ...plan.update].map((one) => ({ id: one.id, text: names ? mapAssets(one.text, nameOf) : one.text }));
  const files = plan.files.map(nameOf);

  /** Those of these templates that the house does not have now; one that it wrote anew itself since is its own. */
  const missing = (): PackTemplate[] => {
    const { items: all } = deps.library();
    return items.filter((item) => !all.some((one) => one.id === item.id && (one.text === item.text || one.from === 'house')));
  };
  /** Whether all of the package but its theme is in the house now. */
  const isIn = (): boolean => {
    const { themes } = deps.library();
    return missing().length === 0 && sameKinds(Object.hasOwn(themes, id) ? themes[id]!.kinds : {}, plan.kinds);
  };
  /** Asks until the house answers. */
  const told = async (ops: readonly TemplateOp[]): Promise<Told> => {
    for (;;) {
      const done = await deps.templates(ops);
      if (done.ok || !NO_ANSWER.includes(done.error)) return done;
      await deps.reached();
    }
  };

  const takeIn = { theme: id, items, kinds: plan.kinds, files, allow: answers.allow };
  const brings = items.length + files.length + Object.keys(plan.kinds).length > 0 || before !== null;
  if (brings) {
    const done = await deps.templates([{ takeIn: { ...takeIn, look: lookMark(theme) } }]);
    // without an answer it can have been done all the same
    if (!done.ok) return done.error === 'unreachable' ? fail('templates', done.error, true) : fail('templates', done.error);
  }

  const waits = brings && !isIn();
  let there: boolean | null = null;
  while (there === null) {
    try {
      there = await deps.look(theme, plan.live ?? null, 'other');
    } catch {
      await deps.reached();
    }
  }
  if (!there) return fail('look', 'too-big', brings);

  if (waits) {
    // another screen can have needed the room of what waited here. The choices of the theme are what they are to be, so saying
    // them again only makes the house tell what it has; what is missing then comes in now
    let done = await told([{ kinds: { theme: id, kinds: plan.kinds } }]);
    if (done.ok && !isIn()) done = await told([{ takeIn: { ...takeIn, items: missing() } }]);
    if (!done.ok) {
      lookBack ??= async () => deps.lookBack(id).then(() => true, () => false);
      return fail('templates', done.error, true);
    }
  }

  // from now on all of it is of the house
  came.clear();
  if (answers.allowCss) deps.allowCss(theme, answers.allow ? items : []);
  if (answers.allow && items.length > 0) deps.written(items);
  if (answers.letGo || Object.keys(answers.slots).length > 0) deps.slots(id, answers.slots);
  deps.use(id);
  return { ok: true };
}

/**
 * Brings in what was planned, after a yes: all of it, or nothing of it stays. Asked again while it is busy with this theme it
 * is still the same yes.
 */
export function takePack(plan: InPlan, answers: PackAnswers, deps: TakePackDeps): Promise<TakeResult> {
  const { id } = plan.theme;
  const busy = running.get(id);
  if (busy) return busy;
  const done = take(plan, answers, deps).finally(() => { running.delete(id); });
  running.set(id, done);
  return done;
}
