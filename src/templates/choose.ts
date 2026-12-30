import { mayBeFree } from '../controls/real-state';
import { isDeviceTile, type TileSpec } from '../dashboard/types';
import type { Device } from '../homey/types';
import type { HubLayout } from '../layout/types';
import type { Slots } from '../value-text/types';
import { readTemplate } from './check';
import { WIDGET_USE } from './ids';
import { works } from './library';
import type { createPreparer } from './prepare';
import { canTemplate, type ChosenTemplate, type TemplateEntry, type TemplateKind, type TemplatesDoc, type TileTemplate } from './types';

/** What decides, beside the tile itself, what a tile is drawn with. */
export interface ChooseFacts {
  doc: TemplatesDoc;
  /** The theme that is shown now where the tile stands; null: none that can choose. */
  theme: string | null;
  /** The devices of the themes in this house. */
  themeSlots?: HubLayout['themeSlots'];
  prepare: ReturnType<typeof createPreparer>;
  getDevice(id: string): Device | undefined;
  /** Whether this device kept exactly this text away from home. */
  writtenHere(id: string, text: string): boolean;
  /** The safe page, and high contrast on this device: every tile is the plain one. */
  safe: boolean; contrast: boolean;
  /** What is being written on this device now: it is on every tile with that template. Its `rev` is another one for every text. */
  preview?: Pick<TemplateEntry, 'id' | 'rev' | 'text'>;
}

type Wanted = { use: string; by: 'tile' | 'theme' } | 'none' | 'plain';

const isWidget = (own: TileTemplate | undefined): boolean => own !== undefined && own.use !== false && own.use.startsWith(WIDGET_USE);

/** What was chosen for a tile: for the tile itself, or else for its kind by the theme. A widget says nothing of a template. */
function wantedOf(own: TileTemplate | undefined, kind: TemplateKind, theme: string | null, { themes }: TemplatesDoc): Wanted {
  if (own && !isWidget(own)) return own.use === false ? 'plain' : { use: own.use, by: 'tile' };
  const kinds = theme !== null && Object.hasOwn(themes, theme) ? themes[theme]!.kinds : {};
  // the plain tile is a choice as well, so another kind has no say then
  const use = kinds[kind] ?? kinds.any;
  return use === undefined ? 'none' : use === false ? 'plain' : { use, by: 'theme' };
}

/** The names of templates that cannot be drawn, by what was read: every tile that has one asks for it. */
const names = new WeakMap<object, string>();
function nameOf(entry: Pick<TemplateEntry, 'text'>): string {
  const name = names.get(entry) ?? readTemplate(entry.text).draft?.name ?? '';
  names.set(entry, name);
  return name;
}

/**
 * What a tile is drawn with, or why it is the plain one. The choice for the tile goes first, then that of the theme that
 * is shown there; when that one cannot be drawn it is the plain tile, never another template. This is also what a tile with
 * a widget in its place looks like while that one does not draw it.
 */
export function chooseTemplate(spec: TileSpec, device: Device | undefined, facts: ChooseFacts): ChosenTemplate {
  if (!canTemplate(spec) || (isDeviceTile(spec) && !mayBeFree(spec, device))) return { prepared: null, why: 'cannot' };
  const { doc, theme, themeSlots = {}, preview } = facts;
  const kind = spec.kind as TemplateKind;
  const wanted = wantedOf(spec.template, kind, theme, doc);
  if (typeof wanted === 'string') return { prepared: null, why: wanted };
  if (facts.safe) return { prepared: null, why: 'safe' };
  if (facts.contrast) return { prepared: null, why: 'contrast' };

  const { use, by } = wanted;
  const kept = doc.items.find(({ id }) => id === use);
  const written = preview?.id === use ? preview : undefined;
  if (!written && doc.paused) return { prepared: null, why: 'paused' };
  const entry = written ?? kept;
  if (!entry) return { prepared: null, why: 'gone' };
  if (!written && !works(kept!) && !facts.writtenHere(kept!.id, kept!.text)) return { prepared: null, why: 'waiting', name: nameOf(entry) };
  const prepared = facts.prepare.of(entry);
  if (!prepared) return { prepared: null, why: 'error', name: nameOf(entry) };

  const { name, kinds, slots: asked } = prepared.template;
  if (!kinds.includes('any') && !kinds.includes(kind)) return { prepared: null, why: 'kind', name };
  const given: Slots = (by === 'tile' ? spec.template && spec.template.use !== false && spec.template.slots : themeSlots[theme!]) || {};
  const slots: Slots = Object.fromEntries(asked.flatMap((slot) => (Object.hasOwn(given, slot.name) ? [[slot.name, given[slot.name]!]] : [])));
  const missing = asked.find((slot) => !slot.optional && !(slots[slot.name] && facts.getDevice(slots[slot.name]!.deviceId)));
  if (missing) return { prepared: null, why: 'slot', name, label: missing.label };
  return { prepared, slots, by, house: kept?.from === 'house' };
}

/**
 * How many tiles have each template, chosen for the tile or by the theme of its dashboard, whether or not it can be drawn
 * there now. A tile with a widget in its place has none. Only of what is in a layout: the tiles the app puts on a dashboard
 * by itself are not in there.
 */
export function templateUses(layouts: readonly HubLayout[], doc: TemplatesDoc, themeOf: (dashboardId: string) => string | null): ReadonlyMap<string, number> {
  const uses = new Map<string, number>();
  for (const { id, sections } of layouts.flatMap(({ dashboards }) => dashboards)) {
    const theme = themeOf(id);
    for (const { spec, template } of (sections ?? []).flatMap(({ tiles }) => tiles)) {
      const wanted = canTemplate(spec) && !isWidget(template) ? wantedOf(template, spec.kind as TemplateKind, theme, doc) : 'none';
      if (typeof wanted !== 'string') uses.set(wanted.use, (uses.get(wanted.use) ?? 0) + 1);
    }
  }
  return uses;
}
