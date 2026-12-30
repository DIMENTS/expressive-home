// The shared documents of the house without any way of transport: the layouts, the looks, the own widgets and the templates,
// with the right to arrange and the limits. The server at home and the door from outside both go through this, so both keep to the
// same rules; how a request comes in, and how an answer goes back, is theirs.
import { parseLookOps } from '../theme/look-ops';
import type { LooksDoc } from '../theme/looks-doc';
import { applyWidgetOps, parseWidgetOps } from '../widgets/widget-library';
import type { WidgetsDoc } from '../widgets/widget-library';
import type { HubLayout } from '../layout/types';
import { normalizeLayouts } from '../storage/layout-normalize';
import { WIDGET_USE } from '../templates/ids';
import { parseTemplateOps } from '../templates/library';
import type { TemplatesDoc } from '../templates/types';
import { groupIds } from '../widgets/more';
import type { SharedFiles } from './files';
import type { Role } from './pairing';
import type { SharedDocument, SharedLayouts } from './shared-layouts';
import type { SharedLooks } from './shared-looks';
import type { SharedTemplates } from './shared-templates';
import type { SharedWidgets } from './shared-widgets';
import type { WidgetStores } from './widget-stores';

/**
 * Why a change was not made: no right to arrange, something that is only done at home, not a change that can be read,
 * too much in all, or too many.
 */
export type Refusal = { error: 'role' | 'at-home' | 'bad' | 'too-big' | 'full' };

/** `files`: the list of the files of the house, only where there are files; `templates`: only where templates are kept. */
export interface Revisions { layouts: number; looks: number; rescue: number; widgets: number; files?: number; templates?: number }

/** The ids in a setting of a group, as a set: the same people or variables in another order are the same. */
const sameIds = (value: unknown): string => [...new Set(groupIds(value))].sort().join(',');

/**
 * Every tile that a device away from home may not put on a dashboard itself, as what it is. A widget of an app runs at home
 * with the key that may do everything, as its settings say: its hub, id, widget and settings. A Who's home gives through
 * the door whom it shows: its hub, id and those people. A Logic that may change variables lets every tablet at home change
 * them: its hub, id and those variables. A widget that draws a tile is code on that tile: its hub, id, that
 * widget, and the kind of tile with its device or flow, for one that was allowed on a lamp was not on a lock.
 * Where such a tile stands, and how wide, is only arranging.
 */
function guardedTiles(layouts: Record<string, HubLayout>): Set<string> {
  const found = new Set<string>();
  for (const [hub, layout] of Object.entries(layouts)) {
    for (const board of layout.dashboards) {
      for (const section of board.sections ?? []) {
        for (const { spec, template } of section.tiles) {
          if (template?.use && template.use.startsWith(WIDGET_USE)) {
            found.add(JSON.stringify([hub, spec.id, template.use, spec.kind, 'deviceId' in spec ? spec.deviceId : 'flowId' in spec ? spec.flowId : null]));
          }
          if (spec.kind !== 'widget') continue;
          if (spec.widget.startsWith('app:')) {
            const settings = Object.entries(spec.settings).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
            found.add(JSON.stringify([hub, spec.id, spec.widget, settings]));
          } else if (spec.widget === 'people') {
            found.add(JSON.stringify([hub, spec.id, spec.widget, sameIds(spec.settings['who'])]));
          } else if (spec.widget === 'logic' && spec.settings['adjust'] === true) {
            found.add(JSON.stringify([hub, spec.id, spec.widget, sameIds(spec.settings['variables'])]));
          }
        }
      }
    }
  }
  return found;
}

/** `stores`: what the widgets of the house keep, only where something can be kept; `templates`: absent where they are not kept. */
export function createDocuments(deps: {
  layouts: SharedLayouts; looks: SharedLooks; widgets: SharedWidgets; templates?: Pick<SharedTemplates, 'get' | 'apply' | 'withoutTheme' | 'looksChanged'>;
  files?: Pick<SharedFiles, 'revision'>; stores?: Pick<WidgetStores, 'claim' | 'manage'>;
}) {
  return {
    revisions(): Revisions {
      const looks = deps.looks.get();
      return { layouts: deps.layouts.get().revision, looks: looks.revision, rescue: looks.rescue, widgets: deps.widgets.get().revision, ...(deps.files ? { files: deps.files.revision() } : {}), ...(deps.templates ? { templates: deps.templates.get().revision } : {}) };
    },
    layouts: (): SharedDocument => deps.layouts.get(),
    looks: (): LooksDoc => deps.looks.get(),
    widgets: (): WidgetsDoc => deps.widgets.get(),
    /** Null: this app keeps none. */
    templates: (): TemplatesDoc | null => deps.templates?.get() ?? null,
    /**
     * Saves the layouts of a page that knew `base`; when another saved in between, the document of now comes back. A device
     * away from home arranges, but puts no widget of an app, Who's home or Logic that changes variables on a dashboard, has
     * no widget draw a tile, and gives none another of what makes it so (`guardedTiles`).
     */
    putLayouts(role: Role, body: Record<string, unknown>, away = false): { ok: boolean; doc: SharedDocument } | Refusal {
      if (role !== 'edit') return { error: 'role' };
      const base = typeof body['base'] === 'number' ? body['base'] : -1;
      const now = deps.layouts.get();
      if (away && base === now.revision) {
        const before = guardedTiles(now.layouts);
        for (const tile of guardedTiles(normalizeLayouts(body['layouts']))) if (!before.has(tile)) return { error: 'at-home' };
      }
      return deps.layouts.put(base, body);
    },
    /**
     * Changes the looks. Of a device away from home the hub decides itself where CSS comes from (`applyLookOps`). A theme
     * that is thrown away takes with it what it draws with templates.
     */
    looksOps(role: Role, raw: unknown, away = false): { doc: LooksDoc } | Refusal {
      if (role !== 'edit') return { error: 'role' };
      const ops = parseLookOps(raw);
      if (!ops) return { error: 'bad' };
      if (!deps.looks.fits(ops, { away })) return { error: 'too-big' };
      const doc = deps.looks.apply(ops, { away });
      for (const op of ops) if ('remove' in op && !doc.themes.some(({ id }) => id === op.remove)) deps.templates?.withoutTheme(op.remove);
      deps.templates?.looksChanged();
      return { doc };
    },
    /** Changes the templates. Who made one, and whether it waits for a yes, the library says of itself. */
    templatesOps(role: Role, raw: unknown, away = false): { doc: TemplatesDoc } | Refusal {
      if (!deps.templates) return { error: 'bad' };
      if (role !== 'edit') return { error: 'role' };
      const ops = parseTemplateOps(raw);
      if (!ops) return { error: 'bad' };
      const done = deps.templates.apply(ops, { away });
      return done.ok ? { doc: deps.templates.get() } : { error: done.error };
    },
    /**
     * Changes the own widgets. For one that begins with new storage the tiles get theirs first, then what was there is
     * closed, and only then the widget comes: nobody ever sees the new one with the old storage. That goes for storage that
     * nobody wrote in yet as well, and one that goes leaves it behind, so that the next one with its id is asked about it.
     */
    widgetsOps(role: Role, raw: unknown): { doc: WidgetsDoc } | Refusal {
      if (role !== 'edit') return { error: 'role' };
      const ops = parseWidgetOps(raw);
      if (!ops) return { error: 'bad' };
      const before = deps.widgets.get();
      const { widgets } = applyWidgetOps(before, ops);
      for (const op of ops) {
        if ('remove' in op && before.widgets.some(({ id }) => id === op.remove)) deps.stores?.claim(`own:${op.remove}`);
        // one that finds no room changes nothing
        if (!('add' in op) || !op.fresh || !widgets.some(({ id }) => id === op.add.id)) continue;
        deps.stores?.claim(`own:${op.add.id}`);
        deps.layouts.freshStores(`own:${op.add.id}`);
        deps.stores?.manage({ close: `own:${op.add.id}` });
      }
      return { doc: deps.widgets.apply(ops) };
    },
  };
}

export type Documents = ReturnType<typeof createDocuments>;
