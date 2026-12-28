// What the example hubs have for the widgets of moods, Logic, who is home and the timeline: invented, in the shapes a
// hub gives them. The house has a bit of everything; the camper has the shapes a real camper has.

import type { Language } from '../i18n/index';

/** In Dutch and in English. */
type Words = readonly [nl: string, en: string];

/** What a made-up hub answers, per manager, as the hub would. */
export interface ExampleWidgets {
  moods: Record<string, unknown>;
  variables: Record<string, unknown>;
  users: Record<string, unknown>;
  notifications: Record<string, unknown>;
  owners: Record<string, unknown>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface MoodSeed { id: string; name: Words; zone: string; devices: Record<string, Record<string, boolean | number | string>> }
interface VariableSeed { id: string; name: Words; type: 'boolean' | 'number' | 'string'; value: boolean | number | Words }
interface UserSeed { id: string; name: string; enabled?: boolean; present: boolean | null; asleep?: boolean | null }
interface NoticeSeed { id: string; owner: string; ago: number; text: Words }

const HOUSE_MOODS: readonly MoodSeed[] = [
  { id: 'mood-evening', name: ['Avond', 'Evening'], zone: 'living', devices: { 'living-ceiling': { onoff: true, dim: 0.4 }, 'living-reading': { onoff: true, dim: 0.6 }, 'living-mood': { onoff: true, dim: 0.3 } } },
  { id: 'mood-movie', name: ['Film', 'Movie'], zone: 'living', devices: { 'living-ceiling': { onoff: false }, 'living-reading': { onoff: false }, 'living-mood': { onoff: true, dim: 0.15 }, 'living-tv': { onoff: true } } },
  { id: 'mood-reading', name: ['Lezen', 'Reading'], zone: 'living', devices: { 'living-reading': { onoff: true, dim: 1 } } },
  { id: 'mood-off', name: ['Alles uit', 'All off'], zone: 'living', devices: { 'living-ceiling': { onoff: false }, 'living-reading': { onoff: false }, 'living-mood': { onoff: false } } },
  { id: 'mood-night', name: ['Nacht', 'Night'], zone: 'hall', devices: { 'hall-lamp': { onoff: false }, 'hall-lock': { locked: true }, 'hall-alarm': { homealarm_state: 'armed' } } },
  { id: 'mood-sleep', name: ['Slapen', 'Sleep'], zone: 'bedroom', devices: { 'bedroom-ceiling': { onoff: false }, 'bedroom-night': { onoff: true, dim: 0.1 } } },
];

const HOUSE_VARIABLES: readonly VariableSeed[] = [
  { id: 'var-holiday', name: ['Vakantiestand', 'Holiday mode'], type: 'boolean', value: false },
  { id: 'var-guests', name: ['Gasten', 'Guests'], type: 'boolean', value: true },
  { id: 'var-target', name: ['Streeftemperatuur', 'Target temperature'], type: 'number', value: 20.5 },
  { id: 'var-washes', name: ['Wasbeurten deze week', 'Washes this week'], type: 'number', value: 3 },
  { id: 'var-status', name: ['Status', 'Status'], type: 'string', value: ['Iedereen thuis', 'Everyone home'] },
];

const HOUSE_USERS: readonly UserSeed[] = [
  { id: 'user-1', name: 'Sanne', present: true, asleep: false },
  { id: 'user-2', name: 'Joris', present: false, asleep: false },
  { id: 'user-3', name: 'Mila', present: true, asleep: true },
  { id: 'user-4', name: 'Oma Wil', present: null, asleep: null },
  { id: 'user-5', name: 'Logé', enabled: false, present: false, asleep: false },
];

const FLOW = 'homey:manager:flow';
const WEATHER_APP = 'homey:app:com.example.weather';
const ENERGY = 'homey:manager:energy';

const HOUSE_NOTICES: readonly NoticeSeed[] = [
  { id: 'note-1', owner: FLOW, ago: 3 * MINUTE, text: ['De **wasmachine** is klaar', 'The **washing machine** has finished'] },
  { id: 'note-2', owner: FLOW, ago: 40 * MINUTE, text: ['Het raam in de slaapkamer staat open', 'The bedroom window is open'] },
  { id: 'note-3', owner: WEATHER_APP, ago: 2 * HOUR, text: ['Morgen kans op vorst', 'Chance of frost tomorrow'] },
  { id: 'note-4', owner: FLOW, ago: 17 * HOUR, text: ['Iedereen is weg, het alarm staat aan', 'Everyone has left, the alarm is on'] },
  { id: 'note-5', owner: ENERGY, ago: 26 * HOUR, text: ['Je verbruik was gisteren 12% lager', 'Your use was 12% lower yesterday'] },
  { id: 'note-6', owner: FLOW, ago: 50 * HOUR, text: ['De vaatwasser is klaar', 'The dishwasher has finished'] },
];

const OWNERS: readonly { id: string; name: Words }[] = [
  { id: FLOW, name: ['Flows', 'Flows'] },
  { id: WEATHER_APP, name: ['Weerbericht', 'Weather report'] },
  { id: ENERGY, name: ['Energie', 'Energy'] },
];

const CAMPER_VARIABLES: readonly VariableSeed[] = [
  { id: 'var-pump', name: ['Waterpomp', 'Water pump'], type: 'boolean', value: true },
  { id: 'var-night', name: ['Nachtverwarming', 'Night heating'], type: 'boolean', value: false },
  { id: 'var-driving', name: ['Onderweg', 'Travelling'], type: 'boolean', value: false },
  { id: 'var-shore', name: ['Walstroom', 'Shore power'], type: 'boolean', value: true },
  { id: 'var-trips', name: ['Ritten deze maand', 'Trips this month'], type: 'number', value: 4 },
  { id: 'var-heat', name: ['Doeltemperatuur', 'Target temperature'], type: 'number', value: 19.5 },
  { id: 'var-water', name: ['Grens water', 'Water limit'], type: 'number', value: 20 },
];

const CAMPER_USERS: readonly UserSeed[] = [
  { id: 'user-1', name: 'Robin', present: true, asleep: false },
  { id: 'user-2', name: 'Sam', present: false, asleep: false },
];

const CAMPER_NOTICES: readonly NoticeSeed[] = [
  { id: 'note-1', owner: FLOW, ago: 12 * MINUTE, text: ['Walstroom aangesloten', 'Shore power connected'] },
  { id: 'note-2', owner: FLOW, ago: 5 * HOUR, text: ['Schoon water onder de 20%', 'Fresh water below 20%'] },
  { id: 'note-3', owner: FLOW, ago: 30 * HOUR, text: ['De accu is vol', 'The battery is full'] },
];

const byId = <T extends { id: string }>(items: readonly T[], shape: (item: T) => unknown): Record<string, unknown> =>
  Object.fromEntries(items.map((item) => [item.id, shape(item)]));

/** What the example house or camper has for these widgets at a moment, in a language. */
export function exampleWidgets(which: 'house' | 'camper', language: Language, now: number): ExampleWidgets {
  const say = (words: Words): string => words[language === 'en' ? 1 : 0];
  const house = which === 'house';
  const notices = house ? HOUSE_NOTICES : CAMPER_NOTICES;
  return {
    moods: house ? byId(HOUSE_MOODS, (mood) => ({ id: mood.id, name: say(mood.name), zone: mood.zone, preset: null,
      devices: Object.fromEntries(Object.entries(mood.devices).map(([id, state]) => [id, { state: { ...state } }])) })) : {},
    variables: byId(house ? HOUSE_VARIABLES : CAMPER_VARIABLES, (variable) => ({ id: variable.id, name: say(variable.name), type: variable.type,
      value: Array.isArray(variable.value) ? say(variable.value as Words) : variable.value })),
    users: byId(house ? HOUSE_USERS : CAMPER_USERS, (user) => ({ id: user.id, name: user.name, role: 'user', enabled: user.enabled ?? true, present: user.present, asleep: user.asleep ?? null })),
    notifications: byId(notices, (notice) => ({ id: notice.id, ownerUri: notice.owner, ownerName: say(OWNERS.find((owner) => owner.id === notice.owner)!.name),
      dateCreated: new Date(now - notice.ago).toISOString(), excerpt: say(notice.text) })),
    owners: Object.fromEntries(OWNERS.filter((owner) => notices.some((notice) => notice.owner === owner.id)).map((owner) => [owner.id, { id: owner.id, name: say(owner.name), enabled: true }])),
  };
}
