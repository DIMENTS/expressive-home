import { expect, test } from 'vitest';
import type { Section } from '../../../src/dashboard/types';
import { boardFromLayout } from '../../../src/layout/board';
import type { DashboardLayout, SectionLayout } from '../../../src/layout/types';
import type { Room } from '../../../src/rooms/rooms';
import { boardSketch, roomsSketch, SKETCH_HEADS_MAX } from '../../../src/ui/model/board-sketch';
import { snapshot } from '../../helpers/build';
import { board, heroSection, ownSection } from '../../helpers/layout';

const nowhere = (): boolean => false;
const named = (section: Section): string => section.name ?? section.id;
/** The sketch of a dashboard with these sections. */
const sketch = (sections: SectionLayout[] | null, partial: Partial<DashboardLayout> = {}, hidden: (id: string) => boolean = nowhere, title = named) =>
  boardSketch(boardFromLayout(board('d', sections, partial), snapshot([]), 'nl'), 'Beneden', hidden, title);
const titles = (made: { heads: { title: string }[] }): string[] => made.heads.map((head) => head.title);

test('the name, and the heads of the sections as they stand under each other on a phone: the left column, then the right', () => {
  const sections = [ownSection('a', [], { column: 'right' }), ownSection('b'), ownSection('c', [], { column: 'right' }), ownSection('d')];
  const made = sketch(sections);
  expect(made.name).toBe('Beneden');
  expect(titles(made)).toEqual(['b', 'd', 'a', 'c']);
});

test('a dashboard in a grid keeps the order of its sections', () => {
  const sections = [ownSection('a', [], { column: 'right' }), ownSection('b'), ownSection('c', [], { column: 'right' }), ownSection('d')];
  expect(titles(sketch(sections, { arrangement: { kind: 'grid', columns: 3 } }))).toEqual(['a', 'b', 'c', 'd']);
});

test('a head has the icon its section shows: its own, otherwise that of its kind', () => {
  const made = sketch([ownSection('a', [], { icon: 'weekend' }), ownSection('b', [], { kind: 'lights' }), ownSection('c', [], { icon: 'not-an-icon' })]);
  expect(made.heads.map((head) => head.icon)).toEqual(['weekend', 'lightbulb', 'view_agenda']);
});

test('what has no head once it is open has none here: a hidden section, one without its heading, and the hero', () => {
  const sections = [heroSection(), ownSection('a'), ownSection('b', [], { heading: false }), ownSection('c'), ownSection('d')];
  expect(titles(sketch(sections, {}, (id) => id === 'c'))).toEqual(['a', 'd']);
});

test('a section that is folded to its head shows it, whatever was chosen for the heading', () => {
  expect(titles(sketch([ownSection('a', [], { heading: false, folded: true }), ownSection('b', [], { folded: true })]))).toEqual(['a', 'b']);
});

test('as many heads as a screen has room for at most, not counting what is not shown', () => {
  expect(SKETCH_HEADS_MAX).toBe(8);
  const sections = Array.from({ length: 12 }, (_, i) => ownSection(`s${i}`));
  expect(titles(sketch(sections, {}, (id) => id === 's0'))).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']);
});

test('only the name of a dashboard with one tile, of an empty one, and of one that is not known', () => {
  const only = { name: 'Beneden', heads: [] };
  expect(sketch([ownSection('a')], { arrangement: { kind: 'panel' } })).toEqual(only);
  expect(sketch([])).toEqual(only);
  expect(boardSketch(null, 'Beneden', nowhere, named)).toEqual(only);
});

test('the title is the one it is given, such as a text with its values filled in', () => {
  const sections = [ownSection('a', [], { title: { text: 'Buiten {buiten}' } }), ownSection('b')];
  expect(titles(sketch(sections, {}, nowhere, (section) => section.title?.text.replace('{buiten}', '11,4°') ?? named(section)))).toEqual(['Buiten 11,4°', 'b']);
});

test('a title that says a real state is marked, and no other', () => {
  const made = boardSketch(boardFromLayout(board('d', [ownSection('a'), ownSection('b')]), snapshot([]), 'nl'), 'Beneden', nowhere, named, (section) => section.id === 'b');
  expect(made.heads.map((head) => [head.title, head.real])).toEqual([['a', undefined], ['b', true]]);
});

test('of the rooms: their names and icons in their order', () => {
  const room = (name: string, icon: Room['icon']): Room => ({ id: name, name, icon, deviceIds: [] });
  expect(roomsSketch([room('Woonkamer', 'weekend'), room('Keuken', 'kitchen')], 'Kamers')).toEqual({
    name: 'Kamers', heads: [{ icon: 'weekend', title: 'Woonkamer' }, { icon: 'kitchen', title: 'Keuken' }], rooms: true,
  });
  expect(roomsSketch(Array.from({ length: 20 }, (_, i) => room(`k${i}`, 'category')), 'Kamers').heads).toHaveLength(SKETCH_HEADS_MAX);
});
