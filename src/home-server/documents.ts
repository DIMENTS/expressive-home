// The shared documents of the house without any way of transport: the layouts, the looks and the own widgets, with the
// right to arrange and the limits. The server at home and the door from outside both go through this, so both keep to the
// same rules; how a request comes in, and how an answer goes back, is theirs.
import { parseLookOps } from '../theme/look-ops';
import type { LooksDoc } from '../theme/looks-doc';
import { parseWidgetOps } from '../widgets/widget-library';
import type { WidgetsDoc } from '../widgets/widget-library';
import type { HubLayout } from '../layout/types';
import { normalizeLayouts } from '../storage/layout-normalize';
import { groupIds } from '../widgets/more';
import type { Role } from './pairing';
import type { SharedDocument, SharedLayouts } from './shared-layouts';
import type { SharedLooks } from './shared-looks';
import type { SharedWidgets } from './shared-widgets';

/**
 * Why a change was not made: no right to arrange, something that is only placed at home, not a change that can be read,
 * or too much in all.
 */
export type Refusal = { error: 'role' | 'at-home' | 'bad' | 'too-big' };

export interface Revisions { layouts: number; looks: number; rescue: number; widgets: number }

/** The ids in a setting of a group, as a set: the same people or variables in another order are the same. */
const sameIds = (value: unknown): string => [...new Set(groupIds(value))].sort().join(',');

/**
 * Every tile that a device away from home may not put on a dashboard itself, as what it is. A widget of an app runs at home
 * with the key that may do everything, as its settings say: its hub, id, widget and settings. A Who's home gives through
 * the door whom it shows: its hub, id and those people. A Logic that may change variables lets every tablet at home change
 * them: its hub, id and those variables. Where such a tile stands, and how wide, is only arranging.
 */
function guardedTiles(layouts: Record<string, HubLayout>): Set<string> {
  const found = new Set<string>();
  for (const [hub, layout] of Object.entries(layouts)) {
    for (const board of layout.dashboards) {
      for (const section of board.sections ?? []) {
        for (const { spec } of section.tiles) {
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

export function createDocuments(deps: { layouts: SharedLayouts; looks: SharedLooks; widgets: SharedWidgets }) {
  return {
    revisions(): Revisions {
      const looks = deps.looks.get();
      return { layouts: deps.layouts.get().revision, looks: looks.revision, rescue: looks.rescue, widgets: deps.widgets.get().revision };
    },
    layouts: (): SharedDocument => deps.layouts.get(),
    looks: (): LooksDoc => deps.looks.get(),
    widgets: (): WidgetsDoc => deps.widgets.get(),
    /**
     * Saves the layouts of a page that knew `base`; when another saved in between, the document of now comes back. A device
     * away from home arranges, but puts no widget of an app, Who's home or Logic that changes variables on a dashboard, and
     * gives none another of what makes it so (`guardedTiles`).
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
    looksOps(role: Role, raw: unknown): { doc: LooksDoc } | Refusal {
      if (role !== 'edit') return { error: 'role' };
      const ops = parseLookOps(raw);
      if (!ops) return { error: 'bad' };
      if (!deps.looks.fits(ops)) return { error: 'too-big' };
      return { doc: deps.looks.apply(ops) };
    },
    widgetsOps(role: Role, raw: unknown): { doc: WidgetsDoc } | Refusal {
      if (role !== 'edit') return { error: 'role' };
      const ops = parseWidgetOps(raw);
      if (!ops) return { error: 'bad' };
      return { doc: deps.widgets.apply(ops) };
    },
  };
}

export type Documents = ReturnType<typeof createDocuments>;
