import { applyTemplateOps, arrivedTemplates, normalizeComing, normalizeTemplates, parseTemplateOps, withoutTheme, type AllComing, type AppliedTemplates, type PackageBefore } from './library';
import type { TemplateLibrary } from './source';
import type { TemplateEntry, TemplateOp, TemplatesDoc } from './types';

/**
 * One of the two places where templates are kept. `save`: undefined takes away what is there; gives how to put back what was
 * there, exactly, and throws when it takes nothing.
 */
export interface TemplateShelf { load(): unknown; save(value: unknown): () => void }

export type KeptChange = { ok: true } | Extract<AppliedTemplates, { ok: false }>;

/**
 * The templates where they are kept: on the hub, or in a browser on its own. The library and what the themes chose lie apart.
 * Every rule about who made one and whether it waits is in the library; this keeps what comes of a change, and beside it
 * what was thrown away and can still come back, which no restart outlives. A next version of a package that waits for its
 * theme is kept with the library, and is in none of what is told of it.
 */
export function createKeptTemplates(deps: {
  library: TemplateShelf; chosen: TemplateShelf;
  /** Those that are there. */
  themes(): readonly string[];
  /** The mark of a theme as it is there (`lookMark`), null when it is not; without this nothing waits for a theme. */
  lookOf?(theme: string): string | null;
  /** The templates that a tile has itself; without this those of a theme that is thrown away stay. */
  used?(): ReadonlySet<string>;
}) {
  interface Read { doc: TemplatesDoc; coming: AllComing }
  const read = (): Read => {
    const library = deps.library.load();
    const kept = typeof library === 'object' ? library as { coming?: unknown } | null : null;
    return { doc: normalizeTemplates({ ...kept, themes: deps.chosen.load() }, deps.themes()), coming: normalizeComing(kept?.coming) };
  };
  let { doc, coming } = read();
  /** All of them were stopped when that could not be kept. */
  let stopped = false;
  let undone: readonly TemplateEntry[] = [];
  let was: PackageBefore | undefined;
  const listeners = new Set<(revision: number) => void>();

  function lay(next: TemplatesDoc): void {
    if (next === doc) return;
    doc = next;
    for (const listener of [...listeners]) listener(doc.revision);
  }

  /** Both places or none; false when there is no room. */
  function write(next: TemplatesDoc, waits: AllComing): boolean {
    const { themes, ...library } = next;
    let back = (): void => {};
    try {
      // first what a library without it can do without: one that stops halfway leaves a choice that does nothing yet
      if (JSON.stringify(themes) !== JSON.stringify(doc.themes)) back = deps.chosen.save(Object.keys(themes).length > 0 ? themes : undefined);
      deps.library.save({ ...library, ...(Object.keys(waits).length > 0 ? { coming: waits } : {}) });
      coming = waits;
      stopped = false;
      return true;
    } catch {
      try { back(); } catch { /* a choice of a template that is not there does nothing */ }
      return false;
    }
  }

  /** What waited for a theme that is there now counts from now on; without room for it, it waits on. */
  function looksChanged(): void {
    if (!deps.lookOf || Object.keys(coming).length === 0) return;
    const next = arrivedTemplates(doc, coming, deps.lookOf);
    if (next.doc !== doc && write(next.doc, next.coming)) lay(next.doc);
  }

  /** All of them or none. */
  function apply(ops: readonly TemplateOp[], { away }: { away: boolean }): KeptChange {
    const result = applyTemplateOps(doc, ops, { away, undone, themes: deps.themes(), forgets: true, coming, was, ...(deps.used ? { used: deps.used } : {}), ...(deps.lookOf ? { lookOf: deps.lookOf } : {}) });
    if (!result.ok) return result;
    const waits = result.coming ?? {};
    if ((result.doc !== doc || JSON.stringify(waits) !== JSON.stringify(coming)) && !write(result.doc, waits)) return { ok: false, error: 'too-big' };
    // also when the library stayed as it is: what was thrown away can have lost its yes
    ({ undone, was } = result);
    lay(result.doc);
    return { ok: true };
  }

  looksChanged();
  return {
    get: (): TemplatesDoc => doc,
    /** `away`: they come from a page away from home. */
    apply,
    /** The themes that are there are other ones, or have changed. */
    looksChanged,
    /** A theme was thrown away: what it chose goes with it, and so does what came along with it. */
    withoutTheme(id: string): void {
      if (deps.used) {
        apply([{ dropPackage: id }], { away: false });
        return;
      }
      const next = withoutTheme(doc, id);
      if (next !== doc && write(next, coming)) lay(next);
    },
    /**
     * Nothing of anybody is drawn any more, until somebody at home puts it on again; also when that cannot be kept now.
     * Where there are none there is nothing to stop: the first one made after it works, and one thrown away before it does
     * not come back with its yes.
     */
    pause(): void {
      if (doc.items.length === 0) {
        [undone, was] = [[], undefined];
        const waits = Object.fromEntries(Object.entries(coming).map(([theme, one]) => [theme, { ...one, allow: false }]));
        // also when that cannot be kept now
        if (Object.keys(waits).length > 0 && !write(doc, waits)) coming = waits;
      }
      if (doc.paused || doc.items.length === 0) return;
      const next: TemplatesDoc = { ...doc, revision: doc.revision + 1, paused: true };
      stopped = !write(next, coming);
      lay(next);
    },
    /** Something else can have changed what is kept. */
    reread(): void {
      const now = read();
      const next: TemplatesDoc = stopped ? { ...now.doc, paused: true } : now.doc;
      ({ coming } = now);
      if (JSON.stringify(next) !== JSON.stringify(doc)) lay(next);
      looksChanged();
    },
    subscribe(listener: (revision: number) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type KeptTemplates = ReturnType<typeof createKeptTemplates>;

/** The templates of a page that keeps them itself. `pause`, `withoutTheme` and `looksChanged`: what the hub does by itself where it keeps them. */
export type PageTemplates = TemplateLibrary & Pick<KeptTemplates, 'pause' | 'withoutTheme' | 'looksChanged'>;

/** What a page has of templates that it keeps itself: everybody there is at home. */
export function pageTemplates(kept: KeptTemplates, where: 'browser' | 'demo'): PageTemplates {
  return {
    list: kept.get,
    why: () => null,
    where: () => where,
    writtenHere: () => false,
    async change(raw) {
      const ops = parseTemplateOps(raw);
      if (!ops) return { ok: false, error: 'bad' };
      // another tab can have changed them, and its word comes later
      kept.reread();
      return kept.apply(ops, { away: false });
    },
    subscribe: (run) => kept.subscribe(() => run()),
    pause() {
      kept.reread();
      kept.pause();
    },
    withoutTheme(id) {
      kept.reread();
      kept.withoutTheme(id);
    },
    looksChanged: kept.reread,
  };
}
