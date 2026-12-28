import { expect, test } from 'vitest';
import { homeCount, initials, peopleLabel, peopleSettings, personState, shownPeople, type Person } from '../../src/widgets/people';
import { createTranslate, t } from '../../src/i18n';

const person = (id: string, name: string, present: boolean | null, asleep: boolean | null = false, enabled = true): Person => ({ id, name, enabled, present, asleep });
const PEOPLE: Person[] = [
  person('u1', 'Sanne', true),
  person('u2', 'Joris', false),
  person('u3', 'Mila', true, true),
  person('u4', 'Oma Wil', null, null),
  person('u5', 'Logé', false, false, false),
];

test('the word for each: away, asleep, home, and unknown when the hub does not say', () => {
  expect([true, false].flatMap((showSleep) => [
    personState({ present: false, asleep: false }, showSleep),
    personState({ present: false, asleep: true }, showSleep),
    personState({ present: true, asleep: true }, showSleep),
    personState({ present: true, asleep: false }, showSleep),
    personState({ present: true, asleep: null }, showSleep),
    personState({ present: null, asleep: true }, showSleep),
    personState({ present: null, asleep: null }, showSleep),
  ])).toEqual([
    'away', 'away', 'asleep', 'home', 'home', 'unknown', 'unknown',
    // without asleep shown, asleep is home
    'away', 'away', 'home', 'home', 'home', 'unknown', 'unknown',
  ]);
});

test('who is shown: everyone who is not switched off, in the order of the hub; or those chosen, in the order chosen', () => {
  expect(shownPeople(PEOPLE, {}).map((p) => p.id)).toEqual(['u1', 'u2', 'u3', 'u4']);
  expect(shownPeople(PEOPLE, { who: '' }).map((p) => p.id)).toEqual(['u1', 'u2', 'u3', 'u4']);
  expect(shownPeople(PEOPLE, { who: 'u3,u1' }).map((p) => p.id)).toEqual(['u3', 'u1']);
  // switched off, or gone: not there
  expect(shownPeople(PEOPLE, { who: 'u5,gone,u2' }).map((p) => p.id)).toEqual(['u2']);
  expect(shownPeople(PEOPLE, { who: 'gone' })).toEqual([]);
});

test('home counts who sleeps too', () => {
  expect(homeCount(['home', 'away', 'asleep', 'unknown', 'home'])).toBe(3);
  expect(homeCount(['away', 'unknown'])).toBe(0);
});

test('initials: the first letter, or of the first and last word; a question mark without a name', () => {
  expect(['Sanne', 'Oma Wil', 'jan de vries', '  Mila  ', 'Ölaf', '😀 Bob', ''].map((name) => initials(name, 'nl-NL')))
    .toEqual(['S', 'OW', 'JV', 'M', 'Ö', '😀B', '?']);
});

test('the sentence for a screen reader: the name of the widget, then each with their word', () => {
  const rows = shownPeople(PEOPLE, {}).map((p) => ({ person: p, state: personState(p, true) }));
  expect(peopleLabel(rows, t, 'Wie is thuis')).toBe('Wie is thuis: Sanne thuis, Joris weg, Mila slaapt, Oma Wil onbekend');
  const en = createTranslate('en');
  expect(peopleLabel(rows.slice(0, 2), en, 'Who’s home')).toBe('Who’s home: Sanne home, Joris away');
  expect(peopleLabel([{ person: person('x', '', true), state: 'home' }], t, 'Wie is thuis')).toBe('Wie is thuis: Iemand zonder naam thuis');
});

test('the settings: who, from the users who are not switched off, by name; and showing asleep, on', () => {
  const defs = peopleSettings(PEOPLE, t);
  expect(defs.map((def) => [def.id, def.type, def.title, def.default])).toEqual([
    ['who', 'pick', 'Wie', undefined],
    ['sleep', 'checkbox', 'Slapen tonen', true],
  ]);
  expect(defs[0]!.values!.map((value) => value.title)).toEqual(['Joris', 'Mila', 'Oma Wil', 'Sanne']);
  expect(defs[0]!.none).toBe('Je Homey heeft nog geen gebruikers.');
  expect(defs[0]!.help).toBe('Niemand gekozen: iedereen.');
});
