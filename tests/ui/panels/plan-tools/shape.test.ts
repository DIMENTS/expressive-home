// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PLAN_LIMITS, type PlanFloor, type PlanPoint } from '../../../../src/plan/types';
import type { PlanOutlineDetail } from '../../../../src/ui/panels/plan-parts/part';
import type { MhPlanDrawing } from '../../../../src/ui/parts/plan-drawing';
import { aFloor } from '../../../helpers/plans';
import { FLOOR, nearlyFull, planEditor, type EditorWay } from '../../../helpers/plan-editor';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HOVER: PointerEventInit = { buttons: 0 };
const TOUCH: PointerEventInit = { pointerType: 'touch' };
const EMPTY = (partial: Partial<PlanFloor> = {}): EditorWay => ({ plan: { floors: [aFloor('f-in', partial)] } });
/** An editor of a floor with nothing on it, with the tool taken by the mouse or a finger, or with `keys` by the keyboard. */
async function drawing(way: EditorWay = EMPTY(), keys = false) {
  const s = await planEditor(way);
  const tool = s.button('Vrije vorm')!;
  if (keys) { tool.focus(); tool.click(); await s.settled(); } else await s.click(tool);
  const marks = (looks: readonly string[]) => s.all('.mark').filter(({ dataset }) => looks.includes(dataset['look']!)).map(({ style }) => ['--_x', '--_y'].map((name) => parseFloat(style.getPropertyValue(name))));
  return {
    ...s,
    /** Where the corners are that were put down, and the cross, in pixels; and what is drawn between them. */
    corners: () => marks(['first', 'corner']), cross: () => marks(['cross'])[0],
    line: () => s.all('.hand path.outline').map((path) => path.getAttribute('d'))[0],
    taps: async (...places: PlanPoint[]) => { for (const at of places) await s.tap(at); },
    hover: async (at: PlanPoint, init: PointerEventInit = {}) => { s.finger('pointermove', at, { ...HOVER, ...init }); await s.settled(); },
    keys: async (...names: string[]) => { for (const name of names) await s.press(name.replace('Shift+', ''), { shiftKey: name.startsWith('Shift+') }); },
    pressed: () => s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim()),
  };
}
const times = (n: number, name: string): string[] => Array.from({ length: n }, () => name);

describe('with a finger or the mouse', () => {
  test('a corner comes where it is tapped, on the grid, and the first one closes the shape', async () => {
    const s = await drawing();
    expect([s.bar().includes('Tik de hoeken aan. Tik op de eerste hoek of druk op Enter om te sluiten.'), s.corners(), s.line(), s.cross()]).toEqual([true, [], undefined, undefined]);
    await s.taps([102, 97]);
    expect([s.corners(), s.said()]).toEqual([[[100, 100]], 'Hoek 1: x 100, y 100.']);
    await s.taps([398, 101], [401, 303]);
    expect([s.corners(), s.said(), s.all('.mark').map(({ dataset }) => dataset['look']), s.edits]).toEqual([[[100, 100], [400, 100], [400, 300]], 'Hoek 3: x 400, y 300.', ['first', 'corner', 'corner'], []]);
    await s.taps([118, 110]);
    expect([s.floor().shapes, s.edits.length, s.said()]).toEqual([[{ id: 'shape-1', shape: { points: [[100, 100], [400, 100], [400, 300]] }, line: 'thin' }], 1, 'Vorm met 3 hoeken toegevoegd.']);
    // it is what is chosen now, and the next tap chooses something else
    expect([s.pressed(), s.chosen(), s.focused(), s.all('.mark')]).toEqual([['Kiezen'], ['shape-1'], 'shape-1', []]);
  });

  test('a line goes from the last corner to the mouse, and to the first corner where a tap would close it', async () => {
    const s = await drawing();
    await s.hover([300, 200]);
    expect([s.line(), s.bubble()]).toEqual([undefined, 'x 300 · y 200']);
    await s.taps([100, 100], [400, 100]);
    expect(s.line()).toBe('M100 100L400 100L400 100');
    await s.hover([411, 288]);
    expect(s.line()).toBe('M100 100L400 100L420 280');
    await s.hover([120, 112]);
    expect([s.line(), s.bubble()]).toEqual(['M100 100L400 100L100 100', 'x 100 · y 100']);
    s.stage().dispatchEvent(new PointerEvent('pointerleave'));
    await s.settled();
    expect(s.line()).toBe('M100 100L400 100');
  });

  test('a corner jumps to the edges of rooms and shapes, and with Alt it stays where it is', async () => {
    const s = await drawing({ plan: { floors: [FLOOR()] } });
    await s.taps([503, 43]);
    s.finger('pointerdown', [713, 57], { altKey: true });
    await s.drop([713, 57], { altKey: true });
    expect(s.corners()).toEqual([[500, 40], [713, 57]]);
  });

  test('the first corner closes it wherever it is, also where it is not on the grid and the plan is large', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await drawing();
    for (let i = 0; i < 6; i += 1) await s.click(s.button('Inzoomen'));
    const { zoom, dx, dy } = s.one<MhPlanDrawing>('mh-plan-drawing').sight;
    expect(zoom).toBeGreaterThan(3);
    const on = ([x, y]: PlanPoint): PlanPoint => [x * zoom + dx, y * zoom + dy];
    for (const at of [[489, 189], [560, 200], [540, 222], [489, 189]] as PlanPoint[]) await s.tap(on(at), { altKey: s.corners().length === 0 });
    expect(s.floor().shapes[0]!.shape).toEqual({ points: [[489, 189], [560, 200], [540, 220]] });
  });

  test('Enter closes it too, although the mouse went on after the last corner', async () => {
    const s = await drawing();
    await s.taps([100, 100], [400, 100], [400, 300]);
    await s.hover([700, 300]);
    await s.keys('Enter');
    expect(s.floor().shapes[0]!.shape).toEqual({ points: [[100, 100], [400, 100], [400, 300]] });
  });

  test('the line goes with a finger that slides, and is gone with the finger', async () => {
    const s = await drawing();
    await s.tap([100, 100], TOUCH);
    expect([s.corners(), s.bubble()]).toEqual([[[100, 100]], undefined]);
    s.finger('pointerdown', [300, 100], TOUCH);
    await s.settled();
    expect([s.line(), s.bubble()]).toEqual([undefined, 'x 300 · y 100']);
    s.finger('pointermove', [340, 140], TOUCH);
    await s.settled();
    expect(s.line()).toBe('M100 100L340 140');
    await s.drop([400, 200], TOUCH);
    expect([s.corners(), s.line(), s.bubble()]).toEqual([[[100, 100], [400, 200]], 'M100 100L400 200', undefined]);
  });

  test('two fingers that zoom put nothing down, and no line stays behind', async () => {
    const s = await drawing();
    await s.tap([100, 100], TOUCH);
    s.finger('pointerdown', [300, 100], TOUCH);
    s.finger('pointermove', [303, 100], TOUCH);
    s.finger('pointerdown', [500, 100], { ...TOUCH, pointerId: 2, isPrimary: false });
    s.finger('pointerup', [500, 100], { ...TOUCH, pointerId: 2, isPrimary: false });
    await s.drop([303, 100], TOUCH);
    expect([s.corners(), s.line()]).toEqual([[[100, 100]], undefined]);
  });
});

describe('with only the keyboard', () => {
  test('a cross begins in the middle, and Enter puts a corner and then closes; every step is said', async () => {
    const s = await drawing(EMPTY(), true);
    expect([s.cross(), s.focused()]).toEqual([[500, 200], 'Vrije vorm']);
    expect(s.bar()).toContain('Pijltjes verplaatsen het kruisje, Enter zet een hoek. Nog een keer Enter sluit de vorm, Escape stopt.');
    const heard: string[] = [];
    const steps = async (...names: string[]) => { for (const name of names) { await s.keys(name); heard.push(s.said()); } };
    await steps('Enter', 'Shift+ArrowRight', 'ArrowRight', 'Enter', 'Shift+ArrowDown', 'ArrowLeft', 'ArrowUp');
    expect(heard).toEqual(['Hoek 1: x 500, y 200.', 'x 510, y 200', 'x 511, y 200', 'Hoek 2: x 511, y 200.', 'x 511, y 210', 'x 510, y 210', 'x 510, y 209']);
    expect([s.cross(), s.bubble(), s.line(), s.corners()]).toEqual([[510, 209], 'x 510 · y 209', 'M500 200L511 200L510 209', [[500, 200], [511, 200]]]);
    await s.keys('Enter');
    expect(s.edits).toEqual([]);
    await s.keys('Enter');
    expect([s.floor().shapes, s.said(), s.focused()]).toEqual([[{ id: 'shape-1', shape: { points: [[500, 200], [511, 200], [510, 209]] }, line: 'thin' }], 'Vorm met 3 hoeken toegevoegd.', 'shape-1']);
  });

  test('a shape with six corners is made, and closed by going back to the first', async () => {
    const s = await drawing(EMPTY(), true);
    const go = async (way: string, tens: number) => { await s.keys(...times(tens, `Shift+Arrow${way}`), 'Enter'); };
    await s.keys('Enter');
    for (const [way, tens] of [['Right', 10], ['Down', 4], ['Left', 6], ['Down', 6], ['Left', 4], ['Up', 10]] as const) await go(way, tens);
    expect(s.floor().shapes[0]!.shape).toEqual({ points: [[500, 200], [600, 200], [600, 240], [540, 240], [540, 300], [500, 300]] });
    expect(s.edits).toHaveLength(1);
  });

  test('a key that is held puts down no more than one corner', async () => {
    const s = await drawing(EMPTY(), true);
    await s.keys('Enter');
    expect((await s.press('Enter', { repeat: true })).defaultPrevented).toBe(true);
    expect([s.corners(), s.said()]).toEqual([[[500, 200]], 'Hoek 1: x 500, y 200.']);
  });

  test('the cross stays on the floor, and goes as the plan is seen when that lies on its side', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait') || query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await drawing({ ...EMPTY(), props: { phone: true }, room: { w: 200, h: 500 } }, true);
    const [x, y] = s.cross()!;
    await s.keys('Shift+ArrowRight');
    // up in units, and to the right on the screen
    expect([s.said(), s.cross()]).toEqual(['x 500, y 190', [x! + 5, y]]);
    await s.keys('ArrowDown', ...times(30, 'Shift+ArrowRight'));
    expect(s.said()).toBe('x 501, y 0');
  });

  test('the keys go on from the last corner of the mouse, and the cross is only there for them', async () => {
    const s = await drawing();
    await s.taps([100, 100], [400, 100]);
    await s.hover([600, 300]);
    expect(s.cross()).toBeUndefined();
    await s.keys('Shift+ArrowDown');
    expect([s.cross(), s.line()]).toEqual([[400, 110], 'M100 100L400 100L400 110']);
    await s.hover([620, 300]);
    expect([s.cross(), s.line()]).toEqual([undefined, 'M100 100L400 100L620 300']);
  });
});

describe('what is not finished', () => {
  test('is gone with Escape, which says so; with nothing drawn there is nothing to say', async () => {
    const s = await drawing(EMPTY(), true);
    await s.keys('Enter', 'ArrowRight', 'Enter', 'Escape');
    expect([s.said(), s.pressed(), s.focused(), s.edits, s.happened]).toEqual(['Gestopt. De vorm is niet bewaard.', ['Kiezen'], 'Vrije vorm', [], []]);
    await s.click(s.button('Vrije vorm'));
    expect(s.corners()).toEqual([]);
    const other = await drawing(EMPTY(), true);
    await other.keys('Escape');
    expect([other.said(), other.pressed()]).toEqual(['', ['Kiezen']]);
  });

  test('is gone with Escape while a finger is down as well, and with another tool', async () => {
    const s = await drawing();
    await s.taps([100, 100], [400, 100]);
    s.finger('pointerdown', [400, 300]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await s.settled();
    expect([s.said(), s.pressed()]).toEqual(['Gestopt. De vorm is niet bewaard.', ['Kiezen']]);
    const other = await drawing();
    await other.taps([100, 100]);
    await other.click(other.button('Kamer'));
    expect(other.said()).toBe('Gestopt. De vorm is niet bewaard.');
  });

  test('loses its last corner with the button to go back and with Backspace, and once it is finished it goes back whole', async () => {
    const s = await drawing();
    await s.taps([100, 100], [400, 100], [400, 300], [100, 300]);
    await s.click(s.button('Ongedaan maken'));
    expect([s.corners(), s.said(), s.happened]).toEqual([[[100, 100], [400, 100], [400, 300]], 'Hoek 4 weggehaald.', []]);
    s.one('.hand').focus();
    await s.keys('Backspace');
    // from there it can be put somewhere else
    expect([s.corners(), s.said(), s.cross()]).toEqual([[[100, 100], [400, 100]], 'Hoek 3 weggehaald.', [400, 300]]);
    await s.keys('Shift+ArrowLeft', 'Enter', 'Enter');
    expect([s.floor().shapes[0]!.shape, s.edits.length]).toEqual([{ points: [[100, 100], [400, 100], [390, 300]] }, 1]);
    await s.click(s.button('Ongedaan maken'));
    expect(s.happened).toEqual(['plan-edit', 'plan-undo']);
  });

  test('has nothing to take away before the first corner', async () => {
    const s = await drawing(EMPTY(), true);
    expect((await s.press('Backspace')).defaultPrevented).toBe(false);
    expect(s.one<HTMLElement & { canUndo: boolean }>('mh-edit-bar').canUndo).toBe(false);
  });
});

describe('what cannot be', () => {
  test('is said, and what was drawn is still there', async () => {
    const s = await drawing(EMPTY(), true);
    const small = 'Zet minstens drie hoeken die niet op één lijn liggen.';
    await s.keys('Enter', 'Enter');
    expect([s.corners(), s.said(), s.bar().includes(small)]).toEqual([[[500, 200]], small, true]);
    await s.keys('Shift+ArrowRight', 'Enter', 'Shift+ArrowRight', 'Enter', 'Enter');
    expect([s.corners().length, s.said(), s.edits]).toEqual([3, small, []]);
    await s.keys('Shift+ArrowDown');
    // what there is to do is said again once something is done
    expect(s.bar()).toContain('Pijltjes verplaatsen het kruisje');
  });

  test('is a corner more than a shape can have', async () => {
    const s = await drawing();
    for (let i = 0; i < PLAN_LIMITS.corners; i += 1) await s.tap([40 + (i % 22) * 40, 40 + Math.floor(i / 22) * 100]);
    expect(s.corners()).toHaveLength(PLAN_LIMITS.corners);
    await s.tap([800, 300]);
    expect([s.corners().length, s.said()]).toEqual([PLAN_LIMITS.corners, `Een vorm heeft hooguit ${PLAN_LIMITS.corners} hoeken.`]);
  }, 20_000);

  test('is a shape on a plan that is full, and its corners stay to be made less', async () => {
    const s = await drawing(nearlyFull(10, aFloor('f-in'), []));
    await s.taps([100, 100], [400, 100], [400, 300], [100, 100]);
    expect([s.corners().length, s.said(), s.edits]).toEqual([3, 'De plattegrond is vol. Haal vormen, meubels of tekst weg.', []]);
  });
});

describe('the line of a new shape', () => {
  const triangle = async (s: Awaited<ReturnType<typeof drawing>>, left: number) => {
    await s.click(s.button('Vrije vorm'));
    await s.taps([left, 100], [left + 100, 100], [left + 100, 200], [left, 100]);
  };
  const pick = (s: Awaited<ReturnType<typeof drawing>>, line: string) => s.click(s.all('[role="radio"]').find((one) => one.getAttribute('aria-label') === line));

  test('is a thin one, and the one that was chosen last until the plan is ready', async () => {
    const s = await drawing(EMPTY({ shapes: [{ id: 's-1', shape: { points: [[900, 300], [990, 300], [990, 390]] }, line: 'dash' }] }));
    const lines = () => s.floor().shapes.map(({ line }) => line);
    await triangle(s, 40);
    expect(lines()).toEqual(['dash', 'thin']);
    await pick(s, 'Muur');
    await triangle(s, 200);
    expect(lines()).toEqual(['dash', 'wall', 'wall']);
    // one that was only looked at chooses nothing
    await s.click(s.button('Kiezen'));
    await s.tap([970, 320]);
    expect(s.chosen()).toEqual(['s-1']);
    await triangle(s, 400);
    expect(lines().at(-1)).toBe('wall');
    await s.click(s.button('Klaar'));
    await triangle(s, 600);
    expect(lines().at(-1)).toBe('thin');
  });

  test('is also the one that was chosen before the first shape was drawn', async () => {
    const s = await planEditor(EMPTY({ shapes: [{ id: 's-1', shape: { points: [[900, 300], [990, 300], [990, 390]] }, line: 'thin' }] })) as Awaited<ReturnType<typeof drawing>>;
    await s.tap([970, 320]);
    await pick(s, 'Stippellijn');
    await s.click(s.button('Vrije vorm'));
    for (const at of [[100, 100], [200, 100], [200, 200], [100, 100]] as PlanPoint[]) await s.tap(at);
    expect(s.floor().shapes.map(({ line }) => line)).toEqual(['dash', 'dash']);
    await s.click(s.button('Klaar'));
  });
});

describe('an outline that somebody asked for', () => {
  const asked = async () => {
    const s = await drawing({ plan: { floors: [FLOOR()] } });
    await s.click(s.button('Kiezen'));
    await s.tap([228, 60]);
    const answers: (readonly PlanPoint[] | null)[] = [];
    s.one('.page').dispatchEvent(new CustomEvent<PlanOutlineDetail>('plan-outline', { detail: { done: (points) => { answers.push(points); } } }));
    await s.settled();
    return { ...s, answers };
  };

  test('is given back and not stored', async () => {
    const s = await asked();
    expect(s.bar()).toContain('Teken het vlak: tik de hoeken aan.');
    await s.taps([200, 200], [300, 200], [300, 300], [200, 200]);
    expect([s.answers, s.edits, s.chosen(), s.pressed()]).toEqual([[[[200, 200], [300, 200], [300, 300]]], [], ['t-left@0'], ['Kiezen']]);
  });

  test('is none when it is stopped', async () => {
    const s = await asked();
    await s.taps([200, 200], [300, 200]);
    await s.keys('Escape');
    expect([s.answers, s.said(), s.chosen()]).toEqual([[null], 'Gestopt. De vorm is niet bewaard.', ['t-left@0']]);
  });
});
