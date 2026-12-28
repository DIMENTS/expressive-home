import { drawnTiles } from '../layout/board';
import type { HubLayout } from '../layout/types';
import type { HomeySnapshot } from '../homey/types';
import type { Watch } from './clock';

/**
 * What the clock looks at in a house: every tile as it is drawn now with conditions or limits, and every section with
 * conditions of its own or of a tile, with all its tiles (an alarm in it keeps it). Tiles that are not drawn are not.
 */
export function smartWatch(layout: HubLayout, snapshot: HomeySnapshot | null): Watch {
  const watch: Watch = { tiles: [], sections: [] };
  if (!snapshot) return watch;
  for (const dashboard of layout.dashboards) {
    for (const section of dashboard.sections ?? []) {
      if (section.kind === 'hero') continue;
      const specs = drawnTiles(section.tiles, snapshot).map(({ spec }) => spec);
      const watched = section.show !== undefined || specs.some((spec) => spec.show !== undefined);
      for (const spec of specs) if (watched || spec.limits !== undefined) watch.tiles.push({ spec, sectionId: section.id });
      if (watched) watch.sections.push({ id: section.id, ...(section.show ? { show: section.show } : {}), tileIds: specs.map((spec) => spec.id) });
    }
  }
  return watch;
}
