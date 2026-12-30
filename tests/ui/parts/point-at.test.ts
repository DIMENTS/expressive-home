// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhPointAt } from '../../../src/ui/parts/point-at';
import '../../../src/ui/parts/point-at';
import { inside, key, mount, record } from '../../helpers/mount';

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

/** Where the plane lies on the screen, and how large its label is. */
const PLANE = { left: 100, top: 50, width: 400, height: 300 };
const LABEL = { width: 160, height: 60 };
const PIECE = { x: 120, y: 80, width: 60, height: 40 };

function measured(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measure(this: HTMLElement) {
    if (this.localName === 'mh-point-at') return new DOMRect(PLANE.left, PLANE.top, PLANE.width, PLANE.height);
    return this.classList.contains('label') ? new DOMRect(0, 0, LABEL.width, LABEL.height) : new DOMRect();
  });
}

async function show(props: Partial<MhPointAt> = {}, around: HTMLElement = document.body) {
  measured();
  const element = await mount<MhPointAt>('mh-point-at', props);
  if (around !== document.body) around.append(element);
  await element.updateComplete;
  const numbers = (selector: string, names: string[]): number[] => {
    const { style } = inside(element, selector);
    return names.map((name) => Number.parseFloat(style.getPropertyValue(name)));
  };
  return {
    element, plane: inside(element, '.plane'),
    /** The edge around the piece: left, top, right and bottom. */
    edge: () => { const [x, y, w, h] = numbers('.edge', ['--_x', '--_y', '--_w', '--_h']) as [number, number, number, number]; return [x, y, x + w, y + h] as const; },
    label: () => numbers('.label', ['--_x', '--_y']) as [number, number],
    said: () => [...inside(element, '[aria-live]').children].map((one) => one.textContent!.trim()),
    set: async (more: Partial<MhPointAt>) => { Object.assign(element, more); await element.updateComplete; },
  };
}

test('a tap is a place in the plane, and nobody else gets it', async () => {
  const house = document.createElement('div');
  document.body.append(house);
  const heard = ['click', 'pointerdown', 'contextmenu'].map((type) => record(house, type));
  const { element, plane } = await show({}, house);
  const seen = record<{ x: number; y: number }>(element, 'point');
  for (const type of ['pointerdown', 'contextmenu', 'click']) plane.dispatchEvent(new MouseEvent(type, { clientX: 130, clientY: 90, bubbles: true, composed: true }));
  expect([seen, heard.flat()]).toEqual([[{ x: 30, y: 40 }], []]);
});

test('it lies over the whole of what is around it', async () => {
  const { element } = await show();
  const css = (element.constructor as typeof MhPointAt).styles.map(({ cssText }) => cssText).join('\n');
  expect(css).toMatch(/:host \{[^}]*position: absolute; inset: 0;/);
  expect(css).toMatch(/\.plane \{[^}]*position: absolute; inset: 0;/);
});

test('it has the keyboard as soon as it is there, and says what can be done', async () => {
  const { element, plane } = await show();
  expect(deepActiveElement()).toBe(plane);
  expect([plane.getAttribute('role'), plane.getAttribute('aria-label'), plane.tabIndex]).toEqual(['application', 'Aanwijzen', 0]);
  expect(inside(element, `#${plane.getAttribute('aria-describedby')}`).textContent).toBe(t('pointAt.lead'));
});

test('without a piece there is no edge and no label, and the explanation can be seen', async () => {
  const { element, set } = await show({ label: 'span.temp', rect: null });
  const lead = (): boolean => inside(element, '#lead').classList.contains('unseen');
  expect([element.shadowRoot!.querySelector('.edge, .label'), lead()]).toEqual([null, false]);
  await set({ rect: PIECE });
  expect([element.shadowRoot!.querySelectorAll('.edge, .label').length, lead()]).toEqual([2, true]);
  await set({ rect: null });
  expect([element.shadowRoot!.querySelector('.edge, .label'), lead()]).toEqual([null, false]);
});

test('a piece has an edge around it and a label under it that says what it is', async () => {
  const { element, edge, label } = await show({ label: 'span.temp in .kaart › h3', detail: 'JS 8 en CSS 12', rect: PIECE });
  const [left, top, right, bottom] = edge();
  // a little room between the piece and its edge, the same on every side
  const room = PIECE.x - left;
  expect(room).toBeGreaterThan(0);
  expect([top, right, bottom]).toEqual([PIECE.y - room, PIECE.x + PIECE.width + room, PIECE.y + PIECE.height + room]);
  expect([...inside(element, '.label').children].map((one) => one.textContent)).toEqual(['span.temp in .kaart › h3', 'JS 8 en CSS 12']);
  expect([label()[0], label()[1] > bottom, label()[1] < bottom + 20]).toEqual([left, true, true]);
  // nothing in it is a part of the dashboard that own CSS can reach
  expect(element.shadowRoot!.querySelector('[part]')).toBeNull();
});

test('the label stays in the plane: above a piece at the bottom, and never past a side', async () => {
  const { edge, label, set } = await show({ label: 'p', rect: { x: 380, y: 240, width: 15, height: 30 } });
  expect(label()[0]).toBe(PLANE.width - LABEL.width);
  expect([label()[1] + LABEL.height < edge()[1], label()[1] >= 0]).toEqual([true, true]);
  // as large as the plane: there is no room beside it
  await set({ rect: { x: 0, y: 0, width: 400, height: 300 } });
  expect(label()).toEqual([0, PLANE.height - LABEL.height]);
  await set({ rect: { x: 10, y: 40, width: 100, height: 255 } });
  expect([label()[1] >= 0, label()[1] + LABEL.height <= PLANE.height]).toEqual([true, true]);
});

test('the edge stays in the plane, wherever the piece is', async () => {
  const { edge, set } = await show({ label: 'p', rect: { x: -50, y: -20, width: 100, height: 1000 } });
  const [left, top, right, bottom] = edge();
  expect([left, top, right > 50, right < 70, bottom]).toEqual([0, 0, true, true, PLANE.height]);
  for (const rect of [{ x: 900, y: 900, width: 10, height: 10 }, { x: -900, y: -900, width: 10, height: 10 }]) {
    await set({ rect });
    const at = edge();
    expect([Math.min(...at) >= 0, at[2] <= PLANE.width, at[3] <= PLANE.height, at[2] >= at[0], at[3] >= at[1]]).toEqual([true, true, true, true, true]);
  }
});

test('the arrows go to another piece, Enter chooses it, and nobody around it hears of a key it knows', async () => {
  const house = document.createElement('div');
  document.body.append(house);
  const heard = record(house, 'keydown');
  const { element, plane, set } = await show({}, house);
  const moves = record<{ to: string }>(element, 'move');
  const chosen = record(element, 'choose');
  const events = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].map((name) => key(plane, name));
  expect(moves.map(({ to }) => to)).toEqual(['next', 'next', 'previous', 'previous']);
  // there is nothing to choose yet
  events.push(key(plane, 'Enter'));
  expect(chosen.length).toBe(0);
  await set({ label: 'p', rect: PIECE });
  events.push(key(plane, 'Enter'));
  expect([chosen.length, events.every(({ defaultPrevented }) => defaultPrevented), heard.length]).toEqual([1, true, 0]);
  key(plane, 'Tab');
  key(plane, 'ArrowLeft', { altKey: true });
  expect([moves.length, heard.length]).toEqual([4, 2]);
});

test('Escape stops it, and not the window around it', async () => {
  const { element, plane } = await show();
  const heard = record(document.body, 'keydown');
  const stopped = record(element, 'stop');
  expect(key(plane, 'Escape').defaultPrevented).toBe(true);
  expect([stopped.length, heard.length]).toEqual([1, 0]);
});

test('a tap on the label chooses, and is no tap on what lies under it', async () => {
  const { element } = await show({ label: 'p', detail: 'JS 8', rect: PIECE });
  const chosen = record(element, 'choose');
  const points = record(element, 'point');
  const button = inside<HTMLButtonElement>(element, '.label');
  expect([button.localName, button.tabIndex]).toEqual(['button', -1]);
  button.click();
  expect([chosen.length, points.length]).toEqual([1, 0]);
  // with the focus on it, the keys go on as they did
  const moves = record(element, 'move');
  expect(key(button, 'Enter').defaultPrevented).toBe(true);
  key(button, 'ArrowRight');
  expect([chosen.length, moves.length]).toEqual([2, 1]);
});

test('every piece is said once, also one that is called the same as the one before', async () => {
  const { element, plane, said, set } = await show();
  const live = inside(element, '[aria-live]');
  expect([live.getAttribute('aria-live'), said()]).toEqual(['polite', []]);
  await set({ label: 'li in ul', detail: 'HTML 3', rect: PIECE });
  expect(said()).toEqual(['li in ul · HTML 3']);
  const first = live.firstElementChild;
  // the same piece on another place, as when what it stands in scrolls
  await set({ rect: { ...PIECE, y: 60 } });
  expect(live.firstElementChild).toBe(first);
  key(plane, 'ArrowDown');
  await set({ rect: { ...PIECE, y: 60 } });
  expect(live.firstElementChild).toBe(first);
  key(plane, 'ArrowDown');
  await set({ rect: { ...PIECE, y: 130 } });
  expect([said(), live.firstElementChild === first]).toEqual([['li in ul · HTML 3'], false]);
  await set({ label: 'ul', detail: '' });
  expect(said()).toEqual(['ul']);
  await set({ rect: null });
  expect(said()).toEqual([]);
});
