// The users of a hub, as far as who is home goes: a name, and whether they are present and asleep. Never a picture,
// an account or a role.

import type { WidgetSettingValue } from '../dashboard/types';
import type { Translate } from '../i18n/index';
import { cleanName } from '../layout/refs';
import { groupIds } from './more';
import { itemsOf, rawId, rawYesNo } from './raw';
import type { SettingDef } from './settings';

export interface Person {
  id: string;
  /** Empty when the hub gave none. */
  name: string;
  enabled: boolean;
  /** Null when the hub does not know. */
  present: boolean | null;
  asleep: boolean | null;
}

/** What the app on the hub passes on instead of present and asleep. */
const STATES: Readonly<Record<string, Pick<Person, 'present' | 'asleep'>>> = {
  home: { present: true, asleep: false }, away: { present: false, asleep: false }, asleep: { present: true, asleep: true },
};

/** The users as the hub (`GET /api/manager/users/user`) or the app on it (`{ id, name, state }`) gives them. */
export function usersFrom(raw: unknown): Person[] {
  return usersOf(raw, true);
}

/** The users as only the hub gives them: switched off and present as it says, whatever word a user might carry. */
export const hubUsersFrom = (raw: unknown): Person[] => usersOf(raw, false);

function usersOf(raw: unknown, slimmed: boolean): Person[] {
  return itemsOf(raw).flatMap((item): Person[] => {
    const id = rawId(item['id']);
    if (id === null) return [];
    const name = cleanName(typeof item['name'] === 'string' ? item['name'] : null) ?? '';
    if (slimmed && 'state' in item) {
      const state = typeof item['state'] === 'string' && Object.hasOwn(STATES, item['state']) ? STATES[item['state']]! : { present: null, asleep: null };
      return [{ id, name, enabled: true, ...state }];
    }
    return [{ id, name, enabled: item['enabled'] !== false, present: rawYesNo(item['present']), asleep: rawYesNo(item['asleep']) }];
  });
}

/** The word for someone: home, away, asleep, or unknown while the hub does not say whether they are present. */
export type PersonState = 'home' | 'away' | 'asleep' | 'unknown';

/** Present or not first; asleep only for who is present, and only shown when asleep is to be shown (else it is home). */
export function personState(person: Pick<Person, 'present' | 'asleep'>, showSleep: boolean): PersonState {
  if (person.present === null) return 'unknown';
  if (!person.present) return 'away';
  return showSleep && person.asleep === true ? 'asleep' : 'home';
}

/** Who a widget shows: those chosen in the order chosen, or everyone in the order of the hub; never who is switched off. */
export function shownPeople(people: readonly Person[], settings: Readonly<Record<string, WidgetSettingValue>>): Person[] {
  const enabled = people.filter((person) => person.enabled);
  const chosen = groupIds(settings['who']);
  return chosen.length === 0 ? enabled : chosen.flatMap((id) => enabled.filter((person) => person.id === id));
}

/** Who is home, asleep included: "3 of 5 home". */
export const homeCount = (states: readonly PersonState[]): number => states.filter((state) => state === 'home' || state === 'asleep').length;

/** The letter or two in someone's circle: of the first word, and of the last if there is more than one. */
export function initials(name: string, locale: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) return '?';
  const first = (word: string): string => Array.from(word)[0]!;
  const letters = words.length === 1 ? first(words[0]!) : first(words[0]!) + first(words[words.length - 1]!);
  return letters.toLocaleUpperCase(locale);
}

export const personName = (person: Person, t: Translate): string => person.name || t('peopleWidget.unnamed');

const STATE_WORDS = { home: 'peopleWidget.home', away: 'peopleWidget.away', asleep: 'peopleWidget.asleep', unknown: 'peopleWidget.unknown' } as const;

/** The word for a state, as on the tile: Home, Away, Asleep, Unknown. */
export const stateWord = (state: PersonState, t: Translate): string => t(STATE_WORDS[state]);

/** Everyone on a tile in one sentence, for a screen reader: "Who’s home: Sanne home, Joris away". */
export function peopleLabel(rows: readonly { person: Person; state: PersonState }[], t: Translate, name: string): string {
  const list = rows.map(({ person, state }) => `${personName(person, t)} ${stateWord(state, t).toLocaleLowerCase(t.locale)}`).join(', ');
  return `${name}: ${list}`;
}

/** The settings of a Who's home widget: whom to show, by name (none: everyone), and whether asleep is shown. */
export function peopleSettings(people: readonly Person[], t: Translate): SettingDef[] {
  const values = people.filter((person) => person.enabled).map((person) => ({ id: person.id, title: personName(person, t) }))
    .sort((a, b) => a.title.localeCompare(b.title, t.locale));
  return [
    { id: 'who', type: 'pick', title: t('widget.setting.who'), none: t('peopleWidget.none'), help: t('peopleWidget.everyone'), values },
    { id: 'sleep', type: 'checkbox', title: t('widget.setting.sleep'), default: true },
  ];
}
