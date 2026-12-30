// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MhPlanDrawing } from '../../../../src/ui/parts/plan-drawing';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// Putting a door or a window in a wall: where it would come, where it cannot, and along its wall once it is there.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HOVER: PointerEventInit = { buttons: 0 };
const TOUCH: PointerEventInit = { pointerType: 'touch' };
/** One room, with room beside it, and nothing in its walls: 100 to 500 across and 40 to 360 down. */
const ONE: EditorWay = { plan: { floors: [FLOOR({ rooms: [FLOOR().rooms[0]!], shapes: [], items: [], doors: [], texts: [] })] }, tiles: [] };

/** The editor with this tool in the hand, taken with the mouse or a finger, or with the keyboard. */
async function drawing(way: EditorWay = ONE, by: 'hand' | 'keys' = 'hand') {
  const s = await planEditor(way);
  const button = s.button('Deur')!;
  if (by === 'keys') { button.focus(); await s.press('Enter'); button.click(); await s.settled(); } else await s.click(button);
  const door = () => s.floor().doors.at(-1)!;
  return {
    ...s, door,
    ends: () => { const { x1, y1, x2, y2 } = door(); return [x1, y1, x2, y2]; },
    /** What is seen of a door that is not there yet. */
    shown: () => s.all('.hand path.outline.line').map((path) => path.getAttribute('d')),
    pressed: () => s.all('.tools [aria-pressed="true"]').map((one) => one.textContent!.trim()),
    /** So many arrows, and then the moment of rest after which they are told. */
    arrows: async (...names: [name: string, init?: KeyboardEventInit][]) => { for (const [name, init] of names) await s.press(name, init); await vi.advanceTimersByTimeAsync(500); await s.settled(); },
  };
}

describe('with the mouse', () => {
  test('what moves over the plan shows in which wall the door comes, as large as it will be', async () => {
    const s = await drawing();
    expect([s.shown(), s.bar().includes('Tik op een muur.')]).toEqual([[], true]);
    const at = async (x: number, y: number) => { s.finger('pointermove', [x, y], HOVER); await s.settled(); return s.shown(); };
    expect(await at(300, 55)).toEqual(['M255 40L345 40']);
    expect(await at(490, 200)).toEqual(['M500 155L500 245']);
    // no further than the corner
    expect(await at(490, 60)).toEqual(['M500 40L500 130']);
    expect(await at(300, 200)).toEqual([]);
    await at(300, 55);
    s.stage().dispatchEvent(new PointerEvent('pointerleave'));
    await s.settled();
    expect([s.shown(), s.edits]).toEqual([[], []]);
  });

  test('a tap on a wall puts it there, opening into the room, and it is chosen', async () => {
    const s = await drawing();
    await s.tap([300, 55]);
    expect(s.floor().doors).toEqual([{ id: 'door-1', kind: 'door', x1: 255, y1: 40, x2: 345, y2: 40, hinge: 'start', side: 1 }]);
    expect([s.edits.length, s.chosen(), s.focused(), s.pressed(), s.said()]).toEqual([1, ['door-1'], 'door-1', ['Kiezen'], 'Deur 1 toegevoegd.']);
    expect(s.shown()).toEqual([]);
  });

  test('it comes where it was let go of, and is called after those that are there', async () => {
    const s = await drawing({ ...ONE, plan: { floors: [FLOOR()] } });
    s.finger('pointerdown', [300, 200]);
    s.finger('pointermove', [600, 350]);
    await s.drop([600, 350]);
    expect([s.ends(), s.said()]).toEqual([[645, 360, 555, 360], 'Deur 2 toegevoegd.']);
  });

  test('is there again for the next one', async () => {
    const s = await drawing();
    await s.tap([300, 55]);
    await s.click(s.button('Deur'));
    expect([s.pressed(), s.chosen(), s.shown()]).toEqual([['Deur'], [], []]);
    await s.tap([110, 200]);
    expect(s.floor().doors.map(({ x1, y1 }) => [x1, y1])).toEqual([[255, 40], [100, 245]]);
  });
});

describe('where it cannot be', () => {
  test('away from every wall it is said, and it can be tried again', async () => {
    const s = await drawing();
    await s.tap([300, 200]);
    const text = 'Hier is geen muur. Een deur of raam staat altijd in een muur.';
    expect([s.edits, s.said(), s.bar().includes(text), s.pressed()]).toEqual([[], text, true, ['Deur']]);
    await s.tap([300, 40]);
    expect([s.edits.length, s.bar().includes(text)]).toEqual([1, false]);
  });

  test('neither in a wall that is too short, nor in the dashed line of what is outside', async () => {
    const rooms = [{ id: 'r-1', name: 'Nis', shape: { x: 100, y: 40, w: 25, h: 200 } }, { id: 'r-2', name: 'Luifel', shape: { x: 400, y: 40, w: 300, h: 200 }, dash: true as const }];
    const s = await drawing({ ...ONE, plan: { floors: [FLOOR({ rooms, shapes: [], items: [], doors: [], texts: [] })] } });
    s.finger('pointermove', [112, 38], HOVER);
    await s.settled();
    expect(s.shown()).toEqual([]);
    await s.tap([112, 38]);
    expect([s.edits, s.said()]).toEqual([[], 'Deze muur is te kort voor een deur of raam.']);
    await s.tap([550, 42]);
    expect([s.edits, s.said()]).toEqual([[], 'Hier is geen muur. Een deur of raam staat altijd in een muur.']);
  });
});

describe('with a finger', () => {
  test('a wall is as near as it is on the screen, however far the plan is zoomed', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    // half as large on the screen, so as many pixels are twice as many units
    const s = await drawing({ ...ONE, room: { w: 500, h: 640 } });
    await s.tap([150, 42], TOUCH);
    expect(s.ends()).toEqual([255, 40, 345, 40]);
    const large = await drawing();
    await large.click(large.button('Inzoomen'));
    const { zoom, dx, dy } = large.one<MhPlanDrawing>('mh-plan-drawing').sight;
    const on = (x: number, y: number): [number, number] => [x * zoom + dx, y * zoom + dy];
    await large.tap(on(300, 340), TOUCH);
    expect(large.edits).toEqual([]);
    await large.tap(on(300, 350), TOUCH);
    expect(large.ends()).toEqual([345, 360, 255, 360]);
  });

  test('shows where it comes only while it moves: one that a second finger joins leaves nothing behind', async () => {
    const s = await drawing();
    const other = { ...TOUCH, pointerId: 2, isPrimary: false };
    s.finger('pointerdown', [300, 55], TOUCH);
    s.finger('pointerdown', [600, 55], other);
    for (const [at, init] of [[[300, 55], TOUCH], [[600, 55], other]] as const) await s.drop([...at], init);
    expect([s.shown(), s.edits]).toEqual([[], []]);
    s.finger('pointerdown', [300, 55], TOUCH);
    await s.settled();
    expect(s.shown()).toEqual([]);
    s.finger('pointermove', [310, 55], TOUCH);
    await s.settled();
    expect(s.shown()).toEqual(['M265 40L355 40']);
    await s.drop([300, 200], TOUCH);
    expect([s.shown(), s.said()]).toEqual([[], 'Hier is geen muur. Een deur of raam staat altijd in een muur.']);
  });
});

describe('with the keyboard', () => {
  test('Enter puts it in the wall nearest to the middle of what is seen, which is shown before', async () => {
    const s = await drawing(ONE, 'keys');
    expect(s.element.shadowRoot!.activeElement).toBe(s.one('.hand'));
    expect([s.shown(), s.bar().includes('Enter zet een deur in de muur die het dichtst bij het midden van het beeld ligt.')]).toEqual([['M500 155L500 245'], true]);
    expect((await s.press('Enter')).defaultPrevented).toBe(true);
    expect([s.ends(), s.chosen(), s.focused(), s.said()]).toEqual([[500, 155, 500, 245], ['door-1'], 'door-1', 'Deur 1 toegevoegd.']);
  });

  test('the arrows bring it along its wall in their own way, and the others do nothing', async () => {
    const s = await drawing(ONE, 'keys');
    await s.press('Enter');
    await s.arrows(['ArrowDown'], ['ArrowDown', { shiftKey: true }], ['ArrowRight']);
    expect([s.ends(), s.edits.length]).toEqual([[500, 166, 500, 256], 2]);
    await s.arrows(['ArrowUp', { shiftKey: true }]);
    expect(s.ends()).toEqual([500, 156, 500, 246]);
    // the wall under a room goes from right to left, and so does a door in it
    document.body.replaceChildren();
    const low = await drawing({ ...ONE, plan: { floors: [FLOOR({ rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 100, y: 0, w: 800, h: 180 } }], shapes: [], items: [], doors: [], texts: [] })] } }, 'keys');
    await low.press('Enter');
    expect(low.ends()).toEqual([545, 180, 455, 180]);
    await low.arrows(['ArrowRight', { shiftKey: true }], ['ArrowLeft']);
    expect(low.ends()).toEqual([554, 180, 464, 180]);
  });

  test('a key that is held puts down one, and without a wall anywhere it is said', async () => {
    const s = await drawing(ONE, 'keys');
    expect((await s.press('Enter', { repeat: true })).defaultPrevented).toBe(true);
    expect(s.edits).toEqual([]);
    await s.press(' ');
    expect(s.edits.length).toBe(1);
    document.body.replaceChildren();
    const none = await drawing({ ...ONE, plan: { floors: [FLOOR({ rooms: [], shapes: [], items: [], doors: [], texts: [] })] } }, 'keys');
    expect(none.shown()).toEqual([]);
    await none.press('Enter');
    expect([none.edits, none.said()]).toEqual([[], 'Hier is geen muur. Een deur of raam staat altijd in een muur.']);
  });

  test('comes into sight on a plan that is zoomed in, however far away the wall is', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await planEditor({ ...ONE, plan: { floors: [FLOOR({ rooms: [{ id: 'r-1', name: 'Hoek', shape: { x: 0, y: 0, w: 100, h: 100 } }], shapes: [], items: [], doors: [], texts: [] })] } });
    for (let i = 0; i < 3; i += 1) await s.click(s.button('Inzoomen'));
    const dx = () => s.one<MhPlanDrawing>('mh-plan-drawing').sight.dx;
    const stood = dx();
    s.button('Deur')!.focus();
    await s.press('Enter');
    s.button('Deur')!.click();
    await s.settled();
    expect(dx()).toBe(stood);
    await s.press('Enter');
    expect([s.floor().doors.length, dx() > stood]).toEqual([1, true]);
  });
});
