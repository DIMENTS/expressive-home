import { NO_ROOM, type PopupTarget } from '../dashboard/types';
import { missingFeatures } from '../homey/permissions';
import type { HomeySnapshot } from '../homey/types';
import type { PlanFloor, PlanRoom } from '../plan/types';
import { hubChoices, normalizeDashboards, withPanelThatFits } from '../storage/layout-normalize';
import { normalizeSectionSeeds, normalizeTheme } from '../storage/local-store';
import type { ThemeSettings } from '../theme/types';
import type { Slots } from '../value-text/types';
import { goneTiles } from './board';
import { withoutPlans } from './keep-widgets';
import { each, withFields } from './slots';
import type { Album, Backdrop, DashboardLayout, HubLayout, RoomPhoto, SectionLayout } from './types';

export const LAYOUT_FILE_FORMAT = 'expressive-home-layout';
/** Under the name the app had before; still read. */
const EARLIER_FORMAT = 'material-homey-indeling';

/** What a layout file holds: never the connection or the key, and not what the app knows of one hub. Of a photo only its name. */
export interface LayoutFile {
  format: typeof LAYOUT_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  homeyId: string;
  theme: ThemeSettings;
  sectionSeeds: Record<string, string>;
  dashboards: DashboardLayout[];
  grouping?: 'zone';
  rooms?: false;
  roomsOpen?: 'popup';
  themeSlots?: Record<string, Slots>;
  houseSlots?: Slots;
  backdrop?: Backdrop;
  roomPhotos?: Record<string, RoomPhoto>;
  albums?: Album[];
  places?: Record<string, number>;
}

/** `plans`: whether the floor plans go along, which they do when it is absent; without them their sections are as any other, with every tile, also when one was a panel by itself. */
export function writeLayoutFile(
  input: { homeyId: string; theme: ThemeSettings; sectionSeeds: Record<string, string>; layout: HubLayout }, now: Date, { plans = true }: { plans?: boolean } = {},
): string {
  const { seed, mode, density } = input.theme;
  const { layout } = plans ? input : withoutPlans({ layout: input.layout }) as { layout: HubLayout };
  const dashboards = plans ? layout.dashboards : each(layout.dashboards, withPanelThatFits);
  const file: LayoutFile = {
    format: LAYOUT_FILE_FORMAT, version: 1, exportedAt: now.toISOString(), homeyId: input.homeyId,
    theme: { seed, mode, density }, sectionSeeds: { ...input.sectionSeeds }, dashboards, ...hubChoices({ ...layout }),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The file checked like stored data, or null when it is not a layout of this app. */
export function readLayoutFile(content: string): LayoutFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if ((file['format'] !== LAYOUT_FILE_FORMAT && file['format'] !== EARLIER_FORMAT) || file['version'] !== 1) return null;
  const dashboards = normalizeDashboards(file['dashboards']);
  if (dashboards === null) return null;
  return {
    format: LAYOUT_FILE_FORMAT, version: 1, exportedAt: text(file['exportedAt']), homeyId: text(file['homeyId']),
    theme: normalizeTheme(file['theme']), sectionSeeds: normalizeSectionSeeds(file['sectionSeeds'], 3), dashboards, ...hubChoices(file),
  };
}

/** "expressive-home-layout-2026-11-23.json", in local time. */
export function layoutFileName(now: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `expressive-home-layout-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}

/** How many tiles of these dashboards this hub does not have; what the key may not read is not counted. */
export function countDropped(dashboards: DashboardLayout[], snapshot: HomeySnapshot): number {
  return goneTiles(dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles), snapshot).length;
}

/**
 * The dashboards of a file in this house: a room of a floor plan stays, without a zone that is not here and without a tap
 * that leads to a dashboard, section or room that is not there. What the key may not read is not taken for gone. The same
 * list when nothing goes.
 */
export function plansHere(dashboards: DashboardLayout[], snapshot: HomeySnapshot): DashboardLayout[] {
  const blind = missingFeatures(snapshot.scopes).includes('readZones');
  const hasZone = (zoneId: string): boolean => blind || zoneId === NO_ROOM || Object.hasOwn(snapshot.zones, zoneId);
  const leads = (target: PopupTarget): boolean => {
    if ('zoneId' in target) return hasZone(target.zoneId);
    const board = dashboards.find(({ id }) => id === target.boardId);
    // the sections of one that fills itself are not in the file
    return board !== undefined && (target.sectionId === undefined || board.sections === null || board.sections.some(({ id }) => id === target.sectionId));
  };
  const roomHere = (room: PlanRoom): PlanRoom => withFields(room, {
    zone: room.zone !== undefined && hasZone(room.zone) ? room.zone : undefined,
    tap: (room.tap?.do === 'board' || room.tap?.do === 'popup') && !leads(room.tap) ? undefined : room.tap,
  });
  const floorHere = (floor: PlanFloor): PlanFloor => withFields(floor, { rooms: each(floor.rooms, roomHere) });
  const sectionHere = (section: SectionLayout): SectionLayout => withFields(section, { plan: section.plan && withFields(section.plan, { floors: each(section.plan.floors, floorHere) }) });
  return each(dashboards, (dashboard) => withFields(dashboard, { sections: dashboard.sections && each(dashboard.sections, sectionHere) }));
}
