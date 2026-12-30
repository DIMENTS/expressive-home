import { applyWidgetOps, keepLaterWidgets, laterWidgets, normalizeWidgetsDoc, type WidgetOp, type WidgetsDoc } from '../widgets/widget-library';

/**
 * The own widgets of the house on the hub, apart from the layouts and with a number of their own: a page that saves
 * layouts never touches them, and their code does not travel with every change of a layout.
 *
 * `kept` holds a copy of what an app of before does not know. Who goes back to such an app and later on again gets those
 * widgets and marks back at the start; saving null takes the copy away.
 */
export function createSharedWidgets(deps: { load(): unknown; save(doc: WidgetsDoc): void; kept?: { load(): unknown; save(doc: WidgetsDoc | null): void } }) {
  let doc: WidgetsDoc = normalizeWidgetsDoc(deps.load());
  const listeners = new Set<(revision: number) => void>();

  const copy = deps.kept?.load() ?? null;
  let copied = copy !== null;
  const save = (next: WidgetsDoc): void => {
    doc = { ...next, revision: doc.revision + 1 };
    const later = laterWidgets(doc);
    // the copy first: an app that stops halfway leaves one that still has everything
    if (later || copied) deps.kept?.save(later);
    copied = later !== null;
    deps.save(doc);
  };
  const whole = keepLaterWidgets(doc, copy);
  if (whole !== doc) save(whole);

  return {
    get: (): WidgetsDoc => doc,
    apply(ops: readonly WidgetOp[]): WidgetsDoc {
      const next = applyWidgetOps(doc, ops);
      if (next === doc) return doc;
      save(next);
      for (const listener of [...listeners]) listener(doc.revision);
      return doc;
    },
    subscribe(listener: (revision: number) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type SharedWidgets = ReturnType<typeof createSharedWidgets>;
