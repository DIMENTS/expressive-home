import type { Smart } from '../dashboard/types';
import { drawnTiles } from '../layout/board';
import { sectionShow } from '../layout/smart';
import type { HubLayout } from '../layout/types';
import type { HomeySnapshot } from '../homey/types';
import type { Watch } from './clock';

/** Whether something is not always there: by its conditions, or on some screens only. */
const chosen = ({ show, screens }: Pick<Smart, 'show' | 'screens'>): boolean => show !== undefined || screens !== undefined;

/**
 * What the clock looks at in a house: every tile as it is drawn now with conditions, a choice of screens or limits, and
 * every section with conditions or a choice of screens of its own or of a tile, with all its tiles (an alarm in it keeps
 * it). Tiles that are not drawn are not.
 */
export function smartWatch(layout: HubLayout, snapshot: HomeySnapshot | null): Watch {
  const watch: Watch = { tiles: [], sections: [] };
  if (!snapshot) return watch;
  for (const dashboard of layout.dashboards) {
    for (const section of dashboard.sections ?? []) {
      if (section.kind === 'hero') continue;
      const specs = drawnTiles(section.tiles, snapshot).map(({ spec }) => spec);
      const watched = chosen(section) || specs.some(chosen);
      for (const spec of specs) if (watched || spec.limits !== undefined) watch.tiles.push({ spec, sectionId: section.id });
      if (watched) watch.sections.push({ id: section.id, ...sectionShow(section), tileIds: specs.map((spec) => spec.id) });
    }
  }
  return watch;
}
