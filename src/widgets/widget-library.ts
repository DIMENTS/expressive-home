import { TEMPLATE_KINDS, type TemplateKind } from '../templates/types';
import { drawsKinds, parseWidgetFile, type WidgetFile } from './widget-file';

/** Where a widget is from: made in this house, or brought in from somebody else. */
export type WidgetFrom = 'house' | 'other';

/** Which widget draws the tiles of a kind, by its id. */
export type Faces = Partial<Record<TemplateKind, string>>;

/**
 * The own widgets of one house, with a number that goes up with every change. `from`: where each is from, as far as that is
 * known: a widget that was there before this was kept has no mark, nor has one that an app or a page of before put in the
 * list itself; without any mark there is no such field. `faces`: which of them draws a kind of tile in the whole house, there
 * only when one was chosen.
 */
export interface WidgetsDoc { revision: number; widgets: WidgetFile[]; from?: Record<string, WidgetFrom>; faces?: Faces }

/**
 * `fresh`: every tile of the widget begins with new storage, and what an earlier widget with its id kept is closed.
 * `made`: it was made in this house; without it, it is from somebody else.
 * `face`: that widget draws every tile of the kind from now on; null: none does.
 */
export type WidgetOp = { add: WidgetFile; fresh?: true; made?: true } | { remove: string } | { face: { kind: TemplateKind; widget: string | null } };

/** How many own widgets a house can have; only what was put back (`keepLaterWidgets`) can stand above it. */
export const MAX_WIDGETS = 12;
/** The most that is read of a list: as many as a house can have, and as many put back beside them. */
const MAX_READ = MAX_WIDGETS * 2;
const MAX_OPS = 20;
/** What can be said beside a widget that is added: with true, or not at all. */
const SAID = ['fresh', 'made'] as const;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const emptyWidgetsDoc = (): WidgetsDoc => ({ revision: 0, widgets: [] });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Where a widget is from; null for one that came in where that is not kept, and for one that is not there. */
export const widgetFrom = (doc: WidgetsDoc, id: string): WidgetFrom | null => (doc.from && Object.hasOwn(doc.from, id) ? doc.from[id]! : null);

const isKind = (value: unknown): value is TemplateKind => (TEMPLATE_KINDS as readonly unknown[]).includes(value);

const canDraw = (widgets: readonly WidgetFile[], kind: TemplateKind, id: unknown): boolean => widgets.some((widget) => widget.id === id && drawsKinds(widget).includes(kind));

/** Of the choices given those of a widget in the list that draws that kind, always in the same order. */
function facesOf(widgets: readonly WidgetFile[], given: unknown): Faces {
  return Object.fromEntries(TEMPLATE_KINDS.flatMap((kind) => {
    const chosen = isRecord(given) && Object.hasOwn(given, kind) ? given[kind] : null;
    return canDraw(widgets, kind, chosen) ? [[kind, chosen]] : [];
  }));
}

/** A list with, of the marks and the choices given, only those of a widget that is in it. */
function docOf(revision: number, widgets: WidgetFile[], given: { from: unknown; faces: unknown }): WidgetsDoc {
  const from = widgets.flatMap(({ id }): [string, WidgetFrom][] => {
    const mark = isRecord(given.from) && Object.hasOwn(given.from, id) ? given.from[id] : null;
    return mark === 'house' || mark === 'other' ? [[id, mark]] : [];
  });
  const faces = facesOf(widgets, given.faces);
  return { revision, widgets, ...(from.length > 0 ? { from: Object.fromEntries(from) } : {}), ...(Object.keys(faces).length > 0 ? { faces } : {}) };
}

/**
 * The list after the operations: an added widget replaces one with its id in its place, or comes last while there is room.
 * What is added is from somebody else unless the operation says that it was made here, also when it replaces one that was.
 * A widget that goes or draws a kind no more is no longer chosen for it, and nothing is ever chosen by itself.
 */
export function applyWidgetOps(doc: WidgetsDoc, ops: readonly WidgetOp[]): WidgetsDoc {
  let widgets = doc.widgets;
  let faces: { [K in TemplateKind]?: string | null } = doc.faces ?? {};
  const from: Record<string, WidgetFrom> = { ...doc.from };
  for (const op of ops) {
    if ('face' in op) {
      const { kind, widget } = op.face;
      if (widget === null || canDraw(widgets, kind, widget)) faces = { ...faces, [kind]: widget };
      continue;
    }
    if ('add' in op) from[op.add.id] = op.made ? 'house' : 'other';
    if ('remove' in op) {
      widgets = widgets.filter((widget) => widget.id !== op.remove);
    } else if (widgets.some((widget) => widget.id === op.add.id)) {
      widgets = widgets.map((widget) => (widget.id === op.add.id ? op.add : widget));
    } else if (widgets.length < MAX_WIDGETS) {
      widgets = [...widgets, op.add];
    }
    faces = facesOf(widgets, faces);
  }
  const next = docOf(doc.revision, widgets, { from, faces });
  return widgets === doc.widgets && JSON.stringify(next.faces) === JSON.stringify(doc.faces) ? doc : next;
}

/**
 * Operations as they come from a device, every widget checked like a file; null when any of them is wrong. Whether a widget
 * draws what it is chosen for only the list can say.
 */
export function parseWidgetOps(raw: unknown): WidgetOp[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_OPS) return null;
  const ops: WidgetOp[] = [];
  for (const entry of raw) {
    if (isRecord(entry) && typeof entry['remove'] === 'string' && ID.test(entry['remove'])) {
      ops.push({ remove: entry['remove'] });
      continue;
    }
    if (isRecord(entry) && entry['face'] !== undefined) {
      const { kind, widget } = isRecord(entry['face']) ? entry['face'] : {};
      if (!isKind(kind) || (widget !== null && (typeof widget !== 'string' || !ID.test(widget)))) return null;
      ops.push({ face: { kind, widget } });
      continue;
    }
    if (!isRecord(entry) || !SAID.every((word) => entry[word] === undefined || entry[word] === true)) return null;
    const parsed = parseWidgetFile(entry['add']);
    if (!parsed.ok) return null;
    ops.push({ add: parsed.widget, ...(entry['fresh'] === true ? { fresh: true } : {}), ...(entry['made'] === true ? { made: true } : {}) });
  }
  return ops;
}

/** A stored list, every widget checked again; a broken or second one falls away. It can be above twelve (`keepLaterWidgets`). */
export function normalizeWidgetsDoc(raw: unknown): WidgetsDoc {
  if (!isRecord(raw)) return emptyWidgetsDoc();
  const revision = typeof raw['revision'] === 'number' && Number.isSafeInteger(raw['revision']) && raw['revision'] >= 0 ? raw['revision'] : 0;
  const seen = new Set<string>();
  const widgets = (Array.isArray(raw['widgets']) ? raw['widgets'] : []).flatMap((entry) => {
    const parsed = parseWidgetFile(entry);
    if (!parsed.ok || seen.has(parsed.widget.id)) return [];
    seen.add(parsed.widget.id);
    return [parsed.widget];
  }).slice(0, MAX_READ);
  return docOf(revision, widgets, { from: raw['from'], faces: raw['faces'] });
}

/**
 * What an app or a page of before version 2 does not know of a list and so leaves out when it saves it: the widgets of
 * version 2 with what they were chosen for, and the marks. Null when there is nothing of it. One that was made here comes
 * along whatever its version, to tell it later from another that took its id.
 */
export function laterWidgets(doc: WidgetsDoc): WidgetsDoc | null {
  const widgets = doc.widgets.filter((widget) => widget.version === 2 || widgetFrom(doc, widget.id) === 'house');
  return widgets.length > 0 || doc.from ? { ...doc, widgets } : null;
}

/**
 * A list with what was left out of it put back from a copy (`laterWidgets`); what was taken away or replaced there stays so.
 * Who saw only a part of the list may have filled it up: what is put back then stands above twelve, and nothing new is
 * taken in until there is room again. A list that says itself which widget draws a kind of tile was saved by this version, so
 * then the copy says nothing about that. The same list when nothing was missing. The copy has to be from the last time that
 * this version saved: an older one would bring back what was taken away since.
 */
export function keepLaterWidgets(doc: WidgetsDoc, copy: unknown): WidgetsDoc {
  const { widgets: kept, faces } = normalizeWidgetsDoc(copy);
  const marks = isRecord(copy) && isRecord(copy['from']) ? copy['from'] : {};
  const missing = kept.filter(({ version, id }) => version === 2 && !doc.widgets.some((widget) => widget.id === id));
  const widgets = [...doc.widgets, ...missing].slice(0, MAX_READ);
  const from = Object.fromEntries(widgets.map((widget) => {
    const was = kept.find(({ id }) => id === widget.id);
    const replaced = was !== undefined && JSON.stringify(was) !== JSON.stringify(widget);
    return [widget.id, widgetFrom(doc, widget.id) ?? (replaced ? 'other' : Object.hasOwn(marks, widget.id) ? marks[widget.id] : null)];
  }));
  const next = docOf(doc.revision, widgets, { from, faces: doc.faces ?? faces });
  return widgets.length === doc.widgets.length && JSON.stringify([next.from, next.faces]) === JSON.stringify([doc.from, doc.faces]) ? doc : next;
}
