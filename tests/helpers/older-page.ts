import type { HubLayout, TileLayout } from '../../src/layout/types';
import { layoutSlotRefs } from '../../src/layout/slots';

/** What a page of before texts with values, pop-ups, lists, photos, own gestures, a choice of screens, templates, icons of the library, panels over the whole screen and floor plans does not know of a layout. */
const LATER = [
  'greeting', 'title', 'counter', 'nameText', 'lineText', 'values', 'themeSlots', 'houseSlots', 'folded', 'inBar', 'roomsOpen',
  'backdrop', 'photo', 'roomPhotos', 'albums',
  'hold', 'double', 'screens',
  'template', 'iconFile',
  'full', 'corner',
  'plan', 'at',
];

/** What a page of 1.8.1 says it knows. */
export const KNOWS_1_8_1 = [
  'widget', 'widget:weather', 'widget:energy', 'widget:calendar', 'widget:mood', 'widget:logic', 'widget:care', 'widget:people', 'widget:timeline', 'widget:chart',
  'house:mower', 'house:fridge', 'house:cooking', 'house:humidity', 'house:camera', 'phone-size', 'smart', 'free-layout',
];

const isPopup = (value: unknown): boolean => typeof value === 'object' && value !== null && (value as { do?: unknown }).do === 'popup';
/** A widget it does not know: it leaves out the whole tile. */
const isLater = ({ spec }: TileLayout): boolean => spec.kind === 'widget' && spec.widget === 'list';

/** A layout as such a page saves it: read without what it does not know, and without the names it has no use for. */
export function asOlderPage(layout: HubLayout): HubLayout {
  // what a widget calls its settings is its own affair: those it keeps, whatever their names
  const settings = new Set<unknown>(layout.dashboards.flatMap((d) => (d.sections ?? []).flatMap((s) => s.tiles.map(({ spec }) => (spec.kind === 'widget' ? spec.settings : null)))));
  const read = JSON.parse(JSON.stringify(layout, function (this: unknown, key: string, value: unknown) {
    return !settings.has(this) && (LATER.includes(key) || (key === 'tap' && isPopup(value))) ? undefined : value;
  })) as HubLayout;
  for (const { sections, arrangement } of read.dashboards) {
    // a panel has one tile there, the first it knows
    for (const section of sections ?? []) section.tiles = section.tiles.filter((tile) => !isLater(tile)).slice(0, arrangement?.kind === 'panel' ? 1 : undefined);
  }
  const unused = layoutSlotRefs(layout);
  return { ...read, names: Object.fromEntries(Object.entries(read.names).filter(([ref]) => !unused.includes(ref))) };
}
