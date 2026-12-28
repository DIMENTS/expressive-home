import { expect, test } from 'vitest';
import { MOOD_ALL_ROOMS, chosenRoom, moodRooms, moodSettings, pillsThatFit, shownMoods, type Mood } from '../../src/widgets/moods';
import { createTranslate } from '../../src/i18n';

const t = createTranslate('nl');
const mood = (id: string, name: string, zone: string | null): Mood => ({ id, name, zone, devices: {} });
const moods = [mood('evening', 'Avond', 'living'), mood('night', 'Nacht', 'hall'), mood('movie', 'Film', 'living'), mood('dinner', 'Diner', 'kitchen'), mood('reading', 'Lezen', 'living'), mood('loose', 'Los', null)];
const names = (list: Mood[]) => list.map((m) => m.name);

test('the moods of the chosen room, in the order of Homey; the first room with moods when none is chosen; all rooms', () => {
  expect(names(shownMoods(moods, { zone: 'living' }))).toEqual(['Avond', 'Film', 'Lezen']);
  expect(names(shownMoods(moods, {}))).toEqual(['Avond', 'Film', 'Lezen']);
  expect(names(shownMoods(moods, { zone: MOOD_ALL_ROOMS }))).toEqual(['Avond', 'Nacht', 'Film', 'Diner', 'Lezen', 'Los']);
  expect(names(shownMoods(moods, { zone: 'attic' }))).toEqual([]);
  expect(shownMoods([], {})).toEqual([]);
  // the room shown: chosen, or the first with moods, or none yet
  expect([chosenRoom(moods, { zone: 'hall' }), chosenRoom(moods, {}), chosenRoom(moods, { zone: MOOD_ALL_ROOMS }), chosenRoom([], {})]).toEqual(['hall', 'living', MOOD_ALL_ROOMS, null]);
});

test('the chosen moods only, still in the order of Homey; one that is gone is left out; an empty choice is all', () => {
  expect(names(shownMoods(moods, { zone: 'living', moods: 'reading,evening,gone' }))).toEqual(['Avond', 'Lezen']);
  expect(names(shownMoods(moods, { zone: 'living', moods: '' }))).toEqual(['Avond', 'Film', 'Lezen']);
  // chosen in another room: not here
  expect(names(shownMoods(moods, { zone: 'living', moods: 'night' }))).toEqual([]);
});

test('the rooms that have moods, in the order of their first mood', () => {
  expect(moodRooms(moods)).toEqual(['living', 'hall', 'kitchen']);
});

test('the settings: the rooms with moods by name and all rooms, the moods of that room to tick, and more moods', () => {
  const defs = moodSettings(moods, [{ id: 'living', name: 'Woonkamer' }, { id: 'hall', name: 'Gang' }], 'living', t);
  expect(defs.map((def) => [def.id, def.type])).toEqual([['zone', 'dropdown'], ['moods', 'pick'], ['more', 'checkbox']]);
  // a room the page does not know keeps its place, without a name of its own
  expect(defs[0]!.values).toEqual([{ id: 'living', title: 'Woonkamer' }, { id: 'hall', title: 'Gang' }, { id: 'kitchen', title: 'Onbekende kamer' }, { id: MOOD_ALL_ROOMS, title: 'Alle kamers' }]);
  expect(defs[0]!.default).toBe('living');
  expect(defs[1]!.values).toEqual([{ id: 'evening', title: 'Avond' }, { id: 'movie', title: 'Film' }, { id: 'reading', title: 'Lezen' }]);
  expect(defs[1]!.none).toBe('Nog geen moods in deze kamer.');
  expect(moodSettings([], [], undefined, t)[1]!.none).toBe('Nog geen moods. Maak ze in de Homey-app.');
});

test('as many pills as fit on the rows there are, with room for "+N" when not all do', () => {
  // all fit on one row of 300: 80 + 8 + 80 + 8 + 80
  expect(pillsThatFit([80, 80, 80], 300, 8, 1, 48)).toBe(3);
  // four do not: three and "+1" would be 80·3 + 48 + 3 gaps = 312; two and "+2" do
  expect(pillsThatFit([80, 80, 80, 80], 300, 8, 1, 48)).toBe(2);
  // two rows
  expect(pillsThatFit([80, 80, 80, 80, 80, 80, 80], 300, 8, 2, 48)).toBe(5);
  // one wider than the row takes a row of its own, cut short
  expect(pillsThatFit([400, 80], 300, 8, 2, 48)).toBe(2);
  // one wider than the row with others after it: still that one, cut short beside "+N", never "+N" alone
  expect(pillsThatFit([400, 80, 80], 300, 8, 1, 48)).toBe(1);
  expect(pillsThatFit([280, 80], 300, 8, 1, 48)).toBe(1);
  // not measured yet: all
  expect(pillsThatFit([0, 0, 0], 0, 8, 1, 48)).toBe(3);
  expect(pillsThatFit([], 300, 8, 1, 48)).toBe(0);
});

test('another room starts the choice of moods over: those of the old room are not chosen in the new one', () => {
  const [zone] = moodSettings(moods, [{ id: 'living', name: 'Woonkamer' }], 'living', t);
  expect(zone!.resets).toEqual(['moods']);
});
