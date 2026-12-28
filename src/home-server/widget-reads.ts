// What the app on the hub passes on to the pages for the widgets of moods, Logic, who is home and the timeline: only
// what those widgets show, in shapes the page reads as it reads the hub.

import type { WidgetSettingValue, WidgetTileSpec } from '../dashboard/types';
import { groupIds } from '../widgets/more';
import { moodsFrom, shownMoods, type Mood } from '../widgets/moods';
import { variablesFrom, type Variable } from '../widgets/logic';
import { hubUsersFrom, personState, type PersonState } from '../widgets/people';
import { notificationsFrom, ownersFrom, TIMELINE_MAX } from '../widgets/timeline';
import type { SharedDocument } from './shared-layouts';

/** Each mood with its room and per device the names of the states it sets; never their values. */
export const slimMoods = (raw: unknown): Mood[] => moodsFrom(raw);

/** Each variable with its name, kind and value. */
export const slimVariables = (raw: unknown): Variable[] => variablesFrom(raw);

/** Everyone who is not switched off, with a name and a word: home, away, asleep or unknown. Never an account or a picture. */
export const slimPeople = (raw: unknown): { id: string; name: string; state: PersonState }[] =>
  hubUsersFrom(raw).filter((person) => person.enabled).map((person) => ({ id: person.id, name: person.name, state: personState(person, true) }));

/** The longest name of someone that goes out through the door. */
export const AWAY_NAME_MAX = 40;

/**
 * Who is home as the door gives it away from home: only who a Who's home widget on a dashboard of the hub shows, and who
 * is switched on; each only a name and a word, asleep only for who a widget that shows asleep shows. Someone keeps their
 * own id only when a widget chose them (the layouts name them anyway); anyone else gets a number.
 */
export function awayPeople(raw: unknown, placed: readonly Readonly<Record<string, WidgetSettingValue>>[]): { id: string; name: string; state: PersonState }[] {
  const shows = (settings: Readonly<Record<string, WidgetSettingValue>>, id: string): boolean => {
    const who = groupIds(settings['who']);
    return who.length === 0 || who.includes(id);
  };
  const chosen = new Set(placed.flatMap((settings) => groupIds(settings['who'])));
  let hidden = 0;
  return hubUsersFrom(raw).filter((person) => person.enabled && placed.some((settings) => shows(settings, person.id))).map((person) => ({
    id: chosen.has(person.id) ? person.id : `away:${hidden += 1}`,
    name: Array.from(person.name).slice(0, AWAY_NAME_MAX).join(''),
    state: personState(person, placed.some((settings) => settings['sleep'] !== false && shows(settings, person.id))),
  }));
}

/**
 * The newest fifty notifications of every sender, newest first, as the hub gives them, so that a timeline of one sender
 * shows fifty too; and who sends them.
 */
export function slimTimeline(notifications: unknown, owners: unknown): { notifications: unknown[]; owners: { id: string; name: string }[] } {
  const of = new Map<string, number>();
  const kept = notificationsFrom(notifications).sort((a, b) => b.at - a.at).filter((notice) => {
    const count = (of.get(notice.owner) ?? 0) + 1;
    of.set(notice.owner, count);
    return count <= TIMELINE_MAX;
  });
  return {
    notifications: kept
      .map((notice) => ({ id: notice.id, ownerUri: notice.owner, ownerName: notice.ownerName, dateCreated: new Date(notice.at).toISOString(), excerpt: notice.text })),
    owners: ownersFrom(owners),
  };
}

/** The settings of every widget of a kind on the dashboards of one hub. */
export function placedSettings(doc: SharedDocument, homeyId: string | null, widget: string): WidgetTileSpec['settings'][] {
  const layout = homeyId !== null && Object.hasOwn(doc.layouts, homeyId) ? doc.layouts[homeyId] : undefined;
  return (layout?.dashboards ?? []).flatMap((board) => (board.sections ?? []).flatMap((section) => section.tiles.flatMap((tile) =>
    (tile.spec.kind === 'widget' && tile.spec.widget === widget ? [tile.spec.settings] : []))));
}

/** Whether a mood can stand in a moods widget on a dashboard of the hub: its room fits, and it is chosen or nothing is. */
export const moodPlaced = (doc: SharedDocument, homeyId: string | null, moods: readonly Mood[], id: string): boolean =>
  placedSettings(doc, homeyId, 'mood').some((settings) => shownMoods(moods, settings).some((mood) => mood.id === id));

/** Whether a variable stands in a Logic widget on a dashboard of the hub that may change it. */
export const variablePlaced = (doc: SharedDocument, homeyId: string | null, id: string): boolean =>
  placedSettings(doc, homeyId, 'logic').some((settings) => settings['adjust'] === true && groupIds(settings['variables']).includes(id));
