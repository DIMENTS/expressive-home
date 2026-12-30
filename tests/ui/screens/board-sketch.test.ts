// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { generateDashboard } from '../../../src/dashboard/generate';
import { toSnapshot } from '../../../src/homey/map';
import type { HomeySnapshot, RawHomey } from '../../../src/homey/types';
import { t } from '../../../src/i18n';
import { boardFromDashboard, boardFromLayout, type BoardView } from '../../../src/layout/board';
import { OVERVIEW_ID, ROOMS_ID, roomBoardId } from '../../../src/layout/types';
import camperRaw from '../../../src/mock/fixtures/camper.raw.json';
import { houseRaw } from '../../../src/mock/house';
import { roomDashboard, roomsOf } from '../../../src/rooms/rooms';
import { boardSketch, roomsSketch, SKETCH_HEADS_MAX, type BoardSketch } from '../../../src/ui/model/board-sketch';
import { sectionTitle } from '../../../src/ui/model/layout';
import type { MhIcon } from '../../../src/ui/parts/icon';
import { SWIPE_PART } from '../../../src/ui/parts/swipe-boards';
import { MhBoardSketch } from '../../../src/ui/screens/board-sketch';
import '../../../src/ui/screens/dashboard-screen';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import '../../../src/ui/tiles/index';
import { deepAll } from '../../helpers/deep';
import { board, heroSection, ownSection } from '../../helpers/layout';
import { inside, mount, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const rooms: BoardSketch = { name: 'Kamers', heads: [{ icon: 'weekend', title: 'Woonkamer' }, { icon: 'countertops', title: 'Keuken' }] };
const sketch = (props: Partial<MhBoardSketch> = {}) => mount<MhBoardSketch>('mh-board-sketch', { sketch: rooms, side: 'next', label: 'Kamers', ready: false, ...props });
/** The heads as they are drawn: icon and title. */
const drawn = (element: MhBoardSketch) => [...element.shadowRoot!.querySelectorAll('.card')].map((card) => [(card.querySelector('mh-icon') as MhIcon).name, card.querySelector('.title')!.textContent]);

test('the name of the dashboard and a card for each head, and nothing else', async () => {
  const element = await sketch();
  expect(inside(element, '.name').textContent).toBe('Kamers');
  expect(drawn(element)).toEqual([['weekend', 'Woonkamer'], ['countertops', 'Keuken']]);
  element.sketch = { name: 'Paneel', heads: [] };
  await settle(element);
  expect([inside(element, '.name').textContent, drawn(element)]).toEqual(['Paneel', []]);
});

test('a title that says a real state says so itself, for the letters it keeps to', async () => {
  const element = await sketch({ sketch: { name: 'Hal', heads: [{ icon: 'home', title: 'De deur is op slot', real: true }, { icon: 'weekend', title: 'Zitten' }] } });
  expect([...element.shadowRoot!.querySelectorAll('.title')].map((title) => [title.textContent, title.hasAttribute('kept-letter')])).toEqual([['De deur is op slot', true], ['Zitten', false]]);
});

test('the cards of the rooms are marked, for their names are no headings as the titles of sections are', async () => {
  const element = await sketch({ sketch: roomsSketch([{ id: 'r', name: 'Woonkamer', icon: 'weekend', deviceIds: [] }], 'Kamers') });
  expect(inside(element, '.cards').classList.contains('rooms')).toBe(true);
  element.sketch = { name: 'Hal', heads: [{ icon: 'weekend', title: 'Zitten' }] };
  await settle(element);
  expect(inside(element, '.cards').classList.contains('rooms')).toBe(false);
});

test('a screen reader hears nothing of it, there is nothing in it to use, and own CSS does not reach it', async () => {
  const element = await sketch();
  expect(element.getAttribute('aria-hidden')).toBe('true');
  expect(element.shadowRoot!.querySelectorAll('button, a, input, [tabindex], [role], h1, h2, h3')).toHaveLength(0);
  expect([element.hasAttribute('part'), element.hasAttribute('exportparts'), element.shadowRoot!.querySelectorAll('[part]').length]).toEqual([false, false, 0]);
});

test('the label says where it goes, with the arrow on that side', async () => {
  const element = await sketch();
  /** What stands in the label, from left to right. */
  const label = () => [...inside(element, '.label').children].map((child) => (child.localName === 'mh-icon' ? (child as MhIcon).name : child.textContent));
  expect([label(), element.getAttribute('side')]).toEqual([['Kamers', 'chevron_right'], 'next']);
  element.side = 'previous';
  element.label = 'Overzicht';
  await settle(element);
  expect([label(), element.getAttribute('side')]).toEqual([['chevron_left', 'Overzicht'], 'previous']);
});

test('a long name is cut short: once a finger has gone far enough, the label is still whole on the page', () => {
  const css = MhBoardSketch.styles.map((part) => part.cssText).join('');
  expect(css).toMatch(new RegExp(`\\.label \\{[^}]*max-width: calc\\(${100 - SWIPE_PART * 100}% - 2 \\* var\\(--page-pad\\)\\)`));
  expect(css).toMatch(/\.label > span \{[^}]*text-overflow: ellipsis/);
});

test('the cards begin where the sections of the dashboard will, under the name, which stays where it is; also under a name of many lines', async () => {
  const element = await sketch({ start: 172.5 });
  expect(element.style.getPropertyValue('--_start')).toBe('172.5px');
  element.start = 0;
  await settle(element);
  expect(element.style.getPropertyValue('--_start')).toBe('0px');
  expect([inside(element, '.head').nextElementSibling, inside(element, '.name').parentElement]).toEqual([inside(element, '.cards'), inside(element, '.head')]);
  const css = MhBoardSketch.styles.map((part) => part.cssText).join('');
  // no height of its own: a name that needs more pushes the cards down, and nothing lies over it
  expect(css).toMatch(/\.head \{ display: flow-root; min-height: calc\(var\(--_start\) - var\(--_top\)\); \}/);
  expect(css).toMatch(/\.page \{[^}]*padding: var\(--_top\) var\(--page-pad\) 0;/);
});

test('over a photo that is seen well its name has a small ground, as the greeting has, and stands as high as without', async () => {
  const element = await sketch();
  expect(element.hasAttribute('over-photo')).toBe(false);
  element.overPhoto = true;
  await settle(element);
  expect(element.hasAttribute('over-photo')).toBe(true);
  const css = MhBoardSketch.styles.map((part) => part.cssText).join('').replace(/\s+/g, ' ');
  expect(css).toMatch(/:host\(\[over-photo\]\) \.name \{ [^}]*background: var\(--photo-text-bg\); box-shadow: inset 0 0 0 var\(--photo-edge-width\) var\(--photo-edge\);/);
  // what is added above the letters goes off the room there
  expect(css).toContain('margin-top: calc(var(--space-6) + var(--type-label-m-size) * var(--type-label-m-line) + var(--space-4) - var(--space-8)); padding: var(--space-8) var(--space-16) var(--space-10);');
});

test('it tells on itself whether a finger lifted now goes there', async () => {
  const element = await sketch();
  expect(element.hasAttribute('ready')).toBe(false);
  element.ready = true;
  await settle(element);
  expect(element.hasAttribute('ready')).toBe(true);
});

describe('the heads are those that stand there once the dashboard is open', () => {
  const camper = toSnapshot(camperRaw as unknown as RawHomey);
  const house = toSnapshot(houseRaw('nl'));
  const own = boardFromLayout(board('d', [
    heroSection('hero:d'), ownSection('Rechts', [], { column: 'right', icon: 'weekend' }), ownSection('Zonder kop', [], { heading: false }), ownSection('Links'), ownSection('Leeg', [], { name: null }),
  ]), house, 'nl');
  const grid = boardFromLayout(board('d', [ownSection('Een', [], { column: 'right' }), ownSection('Twee'), ownSection('Drie', [], { heading: false })], { arrangement: { kind: 'grid', columns: 2 } }), house, 'nl');

  const context = (snapshot: HomeySnapshot) => {
    const fake = fakeContext(Object.values(snapshot.devices), {}, snapshot.flows);
    fake.store.apply({ type: 'structure', zones: snapshot.zones, flows: snapshot.flows });
    fake.flush();
    return fake.ctx;
  };
  /** A dashboard as it stands on a phone. */
  const open = (snapshot: HomeySnapshot, view: BoardView, extra: Partial<MhDashboard> = {}) =>
    mount<MhDashboard>('mh-dashboard', { ctx: context(snapshot), board: view, phase: 'ready', density: 'phone', ...extra });

  const overview = (snapshot: HomeySnapshot, grouping: 'type' | 'zone') => boardFromDashboard(generateDashboard(snapshot, { grouping }), OVERVIEW_ID);
  const every: [string, HomeySnapshot, BoardView][] = [
    ['the camper', camper, overview(camper, 'type')], ['the camper by room', camper, overview(camper, 'zone')],
    ['the example house', house, overview(house, 'type')], ['the example house by room', house, overview(house, 'zone')],
    ['a dashboard of its own', house, own], ['a dashboard in a grid', house, grid],
    ...roomsOf(house, t).map((room): [string, HomeySnapshot, BoardView] => [`the room ${room.name}`, house, boardFromDashboard(roomDashboard(room, house, 'nl'), roomBoardId(room.id))]),
  ];

  test.each(every)('%s', async (_name, snapshot, view) => {
    const element = await open(snapshot, view);
    const heads = deepAll(element, 'mh-section').filter((section) => !section.hidden).flatMap((section) => {
      const head = section.shadowRoot!.querySelector('.head');
      return head ? [{ icon: (head.querySelector('mh-icon') as MhIcon).name, title: head.querySelector('.title')!.textContent }] : [];
    });
    expect(heads.length).toBeGreaterThan(0);
    expect(boardSketch(view, 'Naam', () => false, (section) => sectionTitle(section, t)).heads).toEqual(heads.slice(0, SKETCH_HEADS_MAX));
  });

  test.each([['the camper', camper], ['the example house', house]])('the rooms of %s', async (_name, snapshot) => {
    const all = roomsOf(snapshot, t);
    const element = await open(snapshot, { id: ROOMS_ID, left: [], right: [] }, { rooms: all });
    const cards = deepAll(element, 'mh-room-card').map((card) => ({ icon: (card.shadowRoot!.querySelector('.icon mh-icon') as MhIcon).name, title: card.shadowRoot!.querySelector('b')!.textContent }));
    expect(cards.length).toBeGreaterThan(0);
    expect(roomsSketch(all, 'Kamers').heads).toEqual(cards.slice(0, SKETCH_HEADS_MAX));
  });
});
