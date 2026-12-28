import type { TileSpec } from '../../dashboard/types';
import type { ShownDensity } from '../../theme/types';

/** The widgets that can be taller, and the setting that gives them a second row. */
export const SECOND_ROW: Readonly<Record<string, string>> = { weather: 'days', energy: 'devices', calendar: 'days', mood: 'more', timeline: 'more', chart: 'taller' };

/** Whether a widget has a second row by its settings: when wide and asked for; never when every tile is one line. */
export function secondRow(spec: TileSpec, density: ShownDensity): boolean {
  if (spec.kind !== 'widget') return false;
  const setting = SECOND_ROW[spec.widget];
  return setting !== undefined && spec.size === 'wide' && density !== 'compact' && spec.settings[setting] === true;
}

/**
 * Whether a tile is wide on a phone: three values always are, and a tile alone in its section; a flow is single
 * otherwise; any other tile as its width on a phone says, and single when it says nothing. A widget with a second row
 * is wide as well; the widget knows that itself.
 */
export function phoneWide(spec: TileSpec, alone: boolean): boolean {
  if (spec.kind === 'multi' || alone) return true;
  if (spec.kind === 'flow') return false;
  return spec.phoneSize === 'wide';
}

/**
 * The tiles of a section in rows of two, as a phone shows them: where a wide tile would leave a gap after a single
 * one, the next single tile further on moves up into it; without one the gap stays. A tile that is not shown takes no
 * place and keeps its own. The same order is the same list.
 */
export function filledOrder<T>(items: readonly T[], wide: (item: T) => boolean, shown: (item: T) => boolean): T[] {
  const rest = [...items];
  const order: T[] = [];
  // a single tile stands on the left of its row: the next one fills the row
  let open = false;
  while (rest.length > 0) {
    const item = rest.shift()!;
    if (!shown(item)) {
      order.push(item);
      continue;
    }
    if (!wide(item)) {
      order.push(item);
      open = !open;
      continue;
    }
    if (open) {
      const at = rest.findIndex((other) => shown(other) && !wide(other));
      if (at >= 0) order.push(...rest.splice(at, 1));
    }
    order.push(item);
    open = false;
  }
  return order.every((item, index) => item === items[index]) ? (items as T[]) : order;
}
