// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test } from 'vitest';
import { partAt, pathBeside, pieceAt, piecesBeside, ruleAt } from '../../../src/ui/model/part-at';
import { atPlaces, type Drawn } from '../../helpers/at-places';

let page: Drawn;
beforeEach(() => { page = atPlaces(); });
afterEach(() => { page.stop(); document.body.replaceChildren(); });

/** The path of an event on an element, as the page itself has it. */
const pathOf = (element: Element): EventTarget[] => {
  let path: EventTarget[] = [];
  document.addEventListener('ping', (event) => { path = event.composedPath(); }, { once: true });
  element.dispatchEvent(new Event('ping', { bubbles: true, composed: true }));
  return path;
};
const nameOf = (at: ReturnType<typeof partAt>) => at && [at.name, at.states];

/** An app with a window beside its dashboard: one section with two tiles, of which one is drawn by own CSS, under a button in the corner. */
function house() {
  const { box } = page;
  const app = box(null, 'x-app', [0, 0, 1000, 800], { shadow: true });
  const panel = box(app, 'x-panel', [700, 0, 300, 800], { shadow: true });
  const board = box(app, 'x-board', [0, 0, 1000, 800], { shadow: true });
  const ground = box(board, 'div', [0, 0, 1000, 800], { part: 'page' });
  const section = box(ground, 'section', [20, 100, 600, 400], { part: 'section own-colour' });
  const lamp = box(section, 'x-tile', [40, 140, 200, 80], { shadow: true });
  const tile = box(lamp, 'div', [40, 140, 200, 80], { part: 'tile on wide kind-light' });
  const name = box(tile, 'span', [100, 160, 80, 20], { part: 'tile-name on' });
  const words = box(name, 'b', [100, 160, 40, 20]);
  const drawn = box(section, 'x-tile', [260, 140, 200, 80], { shadow: true });
  const other = box(drawn, 'div', [260, 140, 200, 80], { part: 'tile off kind-switch' });
  const inside = box(other, 'div', [260, 140, 200, 80], { part: 'tile-inside free off kind-switch', under: true });
  const icon = box(inside, 'span', [270, 150, 40, 40], { part: 'tile-icon free off', under: true });
  const corner = box(board, 'mh-corner-button', [940, 740, 56, 56], { shadow: true });
  const button = box(corner, 'button', [940, 740, 56, 56]);
  return { app, panel, board, ground, section, tile, name, words, other, inside, icon, corner, button };
}

test('a place has the name of the innermost piece that has one, with the states it has now', () => {
  const { words, tile, section, ground } = house();
  expect([words, tile, section, ground].map((one) => nameOf(partAt(pathOf(one))))).toEqual([
    ['tile-name', ['on']], ['tile', ['on', 'wide']], ['section', ['own-colour']], ['page', []],
  ]);
  expect(partAt(pathOf(words))!.element).toBe(words.parentElement);
});

test('a name that own CSS does not know is passed over, also one that only a later version knows', () => {
  const { box } = page;
  const list = box(null, 'div', [0, 0, 10, 10], { part: 'tile alert' });
  const inner = box(list, 'div', [0, 0, 10, 10], { part: 'list panel' });
  const strange = box(inner, 'i', [0, 0, 10, 10], { part: 'grip free' });
  expect(nameOf(partAt(pathOf(strange)))).toEqual(['list', ['panel']]);
  expect(nameOf(partAt(pathOf(strange), 1))).toEqual(['tile', ['alert']]);
});

test('a piece with two names has that of its kind, and the other one is said beside its states', () => {
  const camera = page.box(null, 'div', [0, 0, 10, 10], { part: 'tile camera off wide kind-camera' });
  expect(nameOf(partAt(pathOf(camera)))).toEqual(['camera', ['tile', 'off', 'wide']]);
});

test('nothing with a name is nothing, and so is what the dashboard draws over everything and the workbench, whatever is in it', () => {
  const { box } = page;
  const { button } = house();
  expect([partAt([]), partAt(pathOf(button)), partAt(pathOf(document.body))]).toEqual([null, null, null]);
  const named = ['mh-corner-button', 'mh-full-alarm', 'mh-workbench'].map((tag) => box(box(box(null, 'div', [0, 0, 9, 9], { part: 'page' }), tag, [0, 0, 9, 9], { shadow: true }), 'div', [0, 0, 9, 9], { part: 'tile on' }));
  expect(named.map((one) => partAt(pathOf(one)))).toEqual([null, null, null]);
});

test('what lies under a window is found through every shadow, from the innermost out, and never something of that window', () => {
  const { panel, words, app } = house();
  // the whole window lies over it there
  const over = page.box(panel, 'div', [0, 0, 1000, 800]);
  const path = pathBeside(panel, 110, 165);
  expect(path[0]).toBe(words);
  expect(path).toContain(app);
  expect(path).not.toContain(over);
  expect(path.filter((one) => one instanceof Element)).toEqual(pathOf(words).filter((one) => one instanceof Element));
  expect(pathBeside(panel, 2000, 165)).toEqual([]);
});

test('a slotted piece is in what its slot is in', () => {
  const { box } = page;
  const app = box(null, 'x-app', [0, 0, 100, 100], { shadow: true });
  const panel = box(app, 'x-panel', [90, 0, 10, 100], { shadow: true });
  const host = box(app, 'x-frame', [0, 0, 80, 100], { shadow: true });
  const frame = box(host, 'div', [0, 0, 80, 100], { part: 'section' });
  const slot = box(frame, 'slot', [0, 0, 0, 0]);
  const child = document.createElement('p');
  // happy-dom does not say it
  Object.defineProperty(child, 'assignedSlot', { value: slot });
  page.place(child, [10, 10, 20, 20]);
  host.append(child);
  expect(nameOf(partAt(pathBeside(panel, 15, 15)))).toEqual(['section', []]);
});

test('what own CSS draws lets a tap through to what is under it, and is found all the same', () => {
  const { panel, icon, inside, tile, name } = house();
  expect(pieceAt(panel, 280, 160)).toEqual({ element: icon, name: 'tile-icon', states: ['off'] });
  expect(pieceAt(panel, 400, 200)!.element).toBe(inside);
  expect(pieceAt(panel, 50, 150)!.element).toBe(tile);
  expect(pieceAt(panel, 110, 165)!.element).toBe(name);
  expect(pieceAt(panel, 960, 760)).toBeNull();
});

test('the pieces with a name that are in view, in the order of the page', () => {
  const { panel, tile, name, ground, section } = house();
  const all = { left: 0, top: 0, right: 700, bottom: 800 };
  const names = (area: typeof all, version?: number) => piecesBeside(panel, area, version).map((one) => one.name);
  expect(names(all)).toEqual(['page', 'section', 'tile', 'tile-name', 'tile', 'tile-inside', 'tile-icon']);
  expect(names(all, 1)).toEqual(['page', 'section', 'tile', 'tile-name', 'tile', 'tile-icon']);
  expect(names({ ...all, right: 250 })).toEqual(['page', 'section', 'tile', 'tile-name']);
  // without a size, or hidden
  page.place(name, [100, 160, 0, 20]);
  tile.style.visibility = 'hidden';
  section.hidden = true;
  expect(piecesBeside(panel, all).map((one) => one.element)).toEqual([ground]);
});

test('the first rule for a piece alone, with the cursor where something can be added to it', () => {
  const at = (css: string, name = 'tile') => { const place = ruleAt(css, name); return place === null ? null : `${css.slice(0, place)}|${css.slice(place)}`; };
  expect(at('')).toBeNull();
  expect(at('::part(tile-name) { color: red }\n::part(tile on) { color: red }')).toBeNull();
  expect(at('/* ::part(tile) {} */\n::part( tile ) { color: red }\n::part(tile) {}')).toBe('/* ::part(tile) {} */\n::part( tile ) {| color: red }\n::part(tile) {}');
  // the rule opens on another line: then behind its name
  expect(at('::part(tile),\n::part(section) {}')).toBe('::part(tile)|,\n::part(section) {}');
  expect(at('::part(tile):hover {\n  color: red\n}')).toBe('::part(tile):hover {|\n  color: red\n}');
});
