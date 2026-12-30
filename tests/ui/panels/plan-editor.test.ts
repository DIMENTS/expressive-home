// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { applyEdit, type LayoutEdit } from '../../../src/layout/edit';
import type { TileLayout } from '../../../src/layout/types';
import { planBytes } from '../../../src/plan/size';
import { PLAN_LIMITS, type PlanFloor, type PlanPoint } from '../../../src/plan/types';
import { TOOLS } from '../../../src/ui/panels/plan-editor';
import type { MhPlanDrawing } from '../../../src/ui/parts/plan-drawing';
import { cap, device } from '../../helpers/build';
import { fakeFiles, filesContext } from '../../helpers/files';
import { flowTile, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { aFloor, aSpot, biggestPlan } from '../../helpers/plans';
import { DEVICES, FLOOR, lamp, lampTile, nearlyFull, planEditor, TILES, type EditorWay } from '../../helpers/plan-editor';

// Changing a floor plan with a finger or the mouse: what is chosen, what it jumps to while it is dragged, and what is told of it.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const TOUCH: PointerEventInit = { pointerType: 'touch' };
const RIGHT: PlanPoint = [400, 300];

describe('the bar', () => {
  test('does not call a plan that has no name but that a plan twice', async () => {
    const s = await planEditor();
    s.element.section = { ...s.element.section!, name: 'Plattegrond' };
    await s.element.updateComplete;
    expect(s.one<HTMLElement & { heading: string }>('mh-edit-bar').heading).toBe('Plattegrond bewerken');
  });

  test('says which plan is changed and how, and reports going back and being ready as of the plan', async () => {
    const s = await planEditor();
    expect(s.bar()).toBe('Plattegrond Camper bewerken Sleep punten en kamers; ze springen naar het raster en naar elkaar. Ongedaan maken Klaar');
    const undo = () => s.one<HTMLElement & { canUndo: boolean }>('mh-edit-bar').canUndo;
    expect(undo()).toBe(false);
    s.element.canUndo = true;
    await s.settled();
    expect(undo()).toBe(true);
    await s.click(s.button('Ongedaan maken'));
    await s.click(s.button('Klaar'));
    // the dashboard around it has a bar of its own, and never hears this one
    expect(s.happened).toEqual(['plan-undo', 'plan-done']);
  });

  test('has the tools in a row, and one more is only a line in the list', async () => {
    const s = await planEditor();
    expect(TOOLS.map(({ id }) => id)).toEqual(['select', 'room', 'shape', 'door', 'item', 'text', 'ground']);
    expect(s.all('.tools button').map((button) => [button.textContent!.trim(), button.getAttribute('aria-pressed')])).toEqual([['Kiezen', 'true'], ['Kamer', 'false'], ['Vrije vorm', 'false'], ['Deur', 'false'], ['Meubel', 'false'], ['Tekst', 'false'], ['Ondergrond', 'false']]);
    expect(s.one('.tools').getAttribute('aria-label')).toBe('Gereedschap');
    await s.click(s.button('Kamer'));
    expect(s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim())).toEqual(['Kamer']);
  });
});

describe('the rows around the plan', () => {
  test('hold nothing but tools above it, of which the last has the line that sets it apart, and the buttons to zoom below it', async () => {
    for (const props of [{}, { phone: true }]) {
      const s = await planEditor({ props });
      const tools = [...s.one('.tools').children];
      expect(tools.map(({ localName }) => localName)).toEqual(TOOLS.map(() => 'button'));
      expect(tools.map((tool) => tool.classList.contains('apart'))).toEqual(TOOLS.map(({ id }) => id === 'ground'));
      expect(s.all('.zooms')).toHaveLength(1);
      expect(s.one('.zooms').closest('.under')).not.toBeNull();
    }
  });
});

describe('choosing', () => {
  test('a tap takes the smallest of what lies there, and one beside everything lets go', async () => {
    const s = await planEditor();
    const taps: [PlanPoint, string[]][] = [
      [[232, 64], ['t-left@0']], [[270, 200], ['i-1']], [[350, 200], ['r-1']], [[500, 190], ['o-1']], [[820, 200], ['x-1']], [[900, 300], ['s-1']], [[980, 390], []],
    ];
    for (const [at, id] of taps) {
      await s.tap(at);
      expect([at, s.chosen()]).toEqual([at, id]);
    }
    expect(s.edits).toEqual([]);
  });

  test('a point never does what its tile does: not on a tap, not when it is held, not twice', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    await s.tap([228, 60]);
    s.finger('pointerdown', [228, 60], TOUCH);
    await vi.advanceTimersByTimeAsync(2000);
    s.finger('pointerup', [228, 60], TOUCH);
    s.thing('t-left@0').click();
    s.thing('t-left@0').dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
    await s.settled();
    expect(Object.values(s.actions).every((action) => action.mock.calls.length === 0)).toBe(true);
    expect([s.chosen(), s.edits]).toEqual([['t-left@0'], []]);
  });

  test('says what it is beside the plan, and that can be closed', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    expect(s.one('.head').textContent!.replace(/\s+/g, ' ').trim()).toContain('Leeslamp links');
    await s.click(s.button('Sluiten'));
    expect([s.chosen(), s.all('.head')]).toEqual([[], []]);
  });

  test('taking it off the plan leaves the tile, and takes a part of the drawing away', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    await s.click(s.button('Van de plattegrond halen'));
    expect([s.spots('t-left'), s.stored().tiles.length, s.chosen()]).toEqual([undefined, 3, []]);
    await s.tap([270, 200]);
    await s.click(s.button('Weghalen'));
    expect([s.floor().items, s.edits.length]).toEqual([[], 2]);
  });

  test('what is chosen is let go of when it is gone, such as after going back', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    s.element.section = { ...s.element.section!, plan: { ...s.element.section!.plan!, spots: {} } };
    s.element.layout = { ...s.element.layout!, dashboards: s.element.layout!.dashboards.map((d) => ({ ...d, sections: d.sections!.map((one) => ({ ...one, tiles: one.tiles.map(({ at: _at, ...tile }) => tile as TileLayout) })) })) };
    await s.settled();
    expect([s.chosen(), s.all('.head')]).toEqual([[], []]);
  });
});

describe('dragging', () => {
  test('jumps to the line of another and says where it stands; letting go is one change', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [231, 301]);
    expect([s.bubble(), s.guides(), s.edits]).toEqual(['x 228 · y 300 · onder Leeslamp links', 1, []]);
    await s.drop([231, 301]);
    expect([s.spots('t-right'), s.bubble(), s.guides()]).toEqual([[[228, 300]], undefined, 0]);
    expect(s.edits).toEqual([{ edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', at: { 't-right': [aSpot({ x: 228, y: 300, look: 'dot' })] } } }]);
    expect([s.chosen(), s.said()]).toEqual([['t-right@0'], 'Leeslamp rechts staat op 228, 300.']);
  });

  test('Alt, or aligning turned off, leaves it exactly where it is', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [231, 301], { altKey: true });
    expect([s.bubble(), s.guides()]).toEqual(['x 231 · y 301', 0]);
    await s.drop([231, 301], { altKey: true });
    expect(s.spots('t-right')).toEqual([[231, 301]]);
    const align = () => s.button('Uitlijnen')!;
    expect(align().getAttribute('aria-pressed')).toBe('true');
    await s.click(align());
    expect(align().getAttribute('aria-pressed')).toBe('false');
    await s.drag([231, 301], [226, 297]);
    await s.drop([226, 297]);
    expect(s.spots('t-right')).toEqual([[226, 297]]);
  });

  test('Alt counts from the moment that it is pressed', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [231, 301]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }));
    await s.settled();
    expect(s.bubble()).toBe('x 231 · y 301');
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    await s.settled();
    expect(s.bubble()).toBe('x 228 · y 300 · onder Leeslamp links');
  });

  test('Escape puts it back where it stood, and letting go after that changes nothing', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [231, 301]);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(escape);
    await s.settled();
    expect([escape.defaultPrevented, s.bubble(), s.edits]).toEqual([true, undefined, []]);
    await s.drop([231, 301]);
    expect([s.edits, s.spots('t-right')]).toEqual([[], [[400, 300]]]);
  });

  test('with a finger too, and with a second one it is of the plan', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [300, 240], TOUCH);
    await s.drop([300, 240], TOUCH);
    expect(s.spots('t-right')).toEqual([[300, 240]]);
    await s.drag([300, 240], [400, 100], TOUCH);
    s.finger('pointerdown', [600, 300], { ...TOUCH, pointerId: 2, isPrimary: false });
    await s.settled();
    expect(s.bubble()).toBeUndefined();
    s.finger('pointerup', [400, 100], TOUCH);
    s.finger('pointerup', [600, 300], { ...TOUCH, pointerId: 2, isPrimary: false });
    await s.settled();
    expect([s.spots('t-right'), s.edits.length]).toEqual([[[300, 240]], 1]);
  });

  test('what the browser takes over, such as for scrolling, is no change', async () => {
    const s = await planEditor();
    await s.drag(RIGHT, [300, 240], TOUCH);
    s.finger('pointercancel', [300, 240], TOUCH);
    await s.settled();
    expect([s.edits, s.bubble()]).toEqual([[], undefined]);
  });

  test('changes nothing of what another screen did meanwhile, and that is seen at once', async () => {
    const others: LayoutEdit = { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [FLOOR({ rooms: [...FLOOR().rooms, { id: 'r-other', name: 'Kamer 3', shape: { x: 720, y: 40, w: 100, h: 100 } }] })] } };
    const s = await planEditor();
    await s.drag(RIGHT, [300, 240]);
    await s.elsewhere(others);
    expect([s.one<MhPlanDrawing>('mh-plan-drawing').floor!.rooms.length, s.bubble()]).toEqual([3, 'x 300 · y 240 · midden van Slaapkamer']);
    await s.drop([300, 240]);
    expect([s.edits.map(({ edit }) => Object.keys(edit)), s.spots('t-right'), s.floor().rooms.length]).toEqual([[['type', 'dashboardId', 'sectionId', 'at']], [[300, 240]], 3]);
    // a room that is drawn comes beside it, with a name of its own
    const drawn = await planEditor();
    await drawn.click(drawn.button('Kamer'));
    await drawn.drag([720, 200], [800, 280]);
    await drawn.elsewhere(others);
    await drawn.drop([800, 280]);
    expect(drawn.floor().rooms.map(({ name }) => name)).toEqual(['Slaapkamer', 'Hal', 'Kamer 3', 'Kamer 4']);
  });

  test('a finger moves a room only when it is chosen: before that the finger is of the page', async () => {
    const s = await planEditor();
    await s.drag([350, 330], [390, 330], TOUCH);
    await s.drop([390, 330], TOUCH);
    expect([s.edits, s.chosen()]).toEqual([[], []]);
    await s.tap([350, 330], TOUCH);
    await s.drag([350, 330], [330, 330], TOUCH);
    await s.drop([330, 330], TOUCH);
    expect(s.floor().rooms[0]!.shape).toMatchObject({ x: 80, y: 40, w: 400, h: 320 });
  });

  test('a room takes the doors in its walls along, also in the picture, in one change', async () => {
    const s = await planEditor({ plan: { floors: [FLOOR({ rooms: [FLOOR().rooms[0]!], shapes: [] })] } });
    await s.drag([350, 330], [390, 330]);
    const drawn = s.one<MhPlanDrawing>('mh-plan-drawing').floor!;
    expect([drawn.rooms[0]!.shape, drawn.doors[0]]).toMatchObject([{ x: 140 }, { x1: 540, x2: 540 }]);
    expect(s.floor().doors[0]!.x1).toBe(500);
    await s.drop([390, 330]);
    expect([s.edits.length, s.floor().rooms[0]!.shape, s.floor().doors[0]]).toMatchObject([1, { x: 140 }, { x1: 540, x2: 540 }]);
  });

  test('a door goes along its wall, and one in no wall says why it stays', async () => {
    const s = await planEditor();
    await s.drag([500, 190], [560, 240]);
    await s.drop([560, 240]);
    expect(s.floor().doors[0]).toMatchObject({ x1: 500, y1: 210, x2: 500, y2: 270 });
    const loose = await planEditor({ plan: { floors: [FLOOR({ rooms: [], shapes: [] })] } });
    await loose.drag([500, 190], [560, 240]);
    await loose.drop([560, 240]);
    expect(loose.edits).toEqual([]);
    expect([loose.bar(), loose.said()].every((text) => text.includes('Hier is geen muur.'))).toBe(true);
  });

  test('goes over the plan as it is seen: turned on an upright phone, and zoomed in', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait') || query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await planEditor({ props: { phone: true }, room: { w: 200, h: 500 } });
    const drawing = () => s.one<MhPlanDrawing>('mh-plan-drawing');
    expect(drawing().fit).toMatchObject({ turned: true, unit: 0.5 });
    // half a pixel a unit, and what was at the left is at the top: 400, 300 is at 50, 200
    await s.drag([50, 200], [50, 150], { altKey: true });
    await s.drop([50, 150], { altKey: true });
    expect(s.spots('t-right')).toEqual([[300, 300]]);
    await s.click(s.button('Inzoomen'));
    expect(drawing().sight.zoom).toBe(1.5);
    const { dx, dy } = drawing().sight;
    const at: PlanPoint = [50 * 1.5 + dx, 150 * 1.5 + dy];
    await s.drag(at, [at[0], at[1] + 30], { altKey: true });
    await s.drop([at[0], at[1] + 30], { altKey: true });
    expect(s.spots('t-right')).toEqual([[340, 300]]);
  });
});

describe('drawing a room', () => {
  test('the button that loses the focus as the press begins does not end it, and a window that does', async () => {
    const s = await planEditor();
    const button = s.button('Kamer')!;
    button.focus();
    await s.click(button);
    s.finger('pointerdown', [500, 300]);
    button.blur();
    s.finger('pointermove', [700, 380]);
    await s.element.updateComplete;
    expect(s.bubble()).toContain('x 700');
    window.dispatchEvent(new Event('blur'));
    await s.element.updateComplete;
    expect([s.bubble(), s.edits]).toEqual([undefined, []]);
  });

  test('goes from corner to corner, is large enough to be one, and has the next number', async () => {
    const s = await planEditor();
    await s.click(s.button('Kamer'));
    await s.drag([720, 60], [735, 70]);
    expect(s.edits).toEqual([]);
    // its edge is seen while it is drawn
    expect(s.element.renderRoot.querySelectorAll('.lines .outline')).toHaveLength(1);
    await s.drop([735, 70]);
    expect(s.floor().rooms[2]).toMatchObject({ name: 'Kamer 3', shape: { x: 720, y: 60, w: 40, h: 40 } });
    expect([s.edits.length, s.chosen(), s.said()]).toEqual([1, [s.floor().rooms[2]!.id], 'Kamer 3 toegevoegd.']);
    // then there is one to choose again
    expect(s.button('Kiezen')!.getAttribute('aria-pressed')).toBe('true');
  });

  test('the corners make it larger and smaller, on the grid', async () => {
    const s = await planEditor();
    await s.tap([350, 330]);
    expect(s.all('.corner')).toHaveLength(4);
    const [, , low] = s.all('.corner');
    s.finger('pointerdown', [500, 360], {}, low);
    s.finger('pointermove', [443, 302]);
    await s.settled();
    expect(s.edits).toEqual([]);
    await s.drop([443, 302]);
    expect([s.edits.length, s.floor().rooms[0]!.shape]).toEqual([1, { x: 100, y: 40, w: 340, h: 260 }]);
    expect(s.said()).toBe('Slaapkamer: 340 bij 260.');
  });

  test('each corner says which way it goes, however much there is on the floor', async () => {
    for (const items of [FLOOR().items, []]) {
      const s = await planEditor({ plan: { floors: [FLOOR({ items })] } });
      await s.tap([350, 330]);
      expect([items.length, s.all('.corner').map((corner) => getComputedStyle(corner).cursor)]).toEqual([items.length, ['nwse-resize', 'nesw-resize', 'nwse-resize', 'nesw-resize']]);
    }
  });

  test('a tap draws nothing, and Escape stops drawing', async () => {
    const s = await planEditor();
    await s.click(s.button('Kamer'));
    await s.tap([720, 60]);
    await s.drag([720, 60], [900, 200]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await s.drop([900, 200]);
    expect([s.edits, s.floor().rooms.length]).toEqual([[], 2]);
  });

  test('a floor has no more rooms than it can have, and says so', async () => {
    const rooms = Array.from({ length: PLAN_LIMITS.rooms }, (_, i) => ({ id: `r-${i}`, name: `Kamer ${i + 1}`, shape: { x: (i % 20) * 40, y: Math.floor(i / 20) * 40, w: 40, h: 40 } }));
    const s = await planEditor({ plan: { floors: [aFloor('f-in', { rooms })] } });
    await s.click(s.button('Kamer'));
    await s.drag([300, 200], [500, 300]);
    await s.drop([500, 300]);
    expect([s.edits, s.said()]).toEqual([[], `Op één verdieping passen hooguit ${PLAN_LIMITS.rooms} kamers.`]);
    expect(s.bar()).toContain(`Op één verdieping passen hooguit ${PLAN_LIMITS.rooms} kamers.`);
  });
});

describe('the corners of everything else', () => {
  const L: PlanPoint[] = [[300, 100], [600, 100], [600, 180], [440, 180], [440, 300], [300, 300]];
  const withShape = (points = L) => ({ plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points }, line: 'wall' }] })] } });
  const pull = async (s: Awaited<ReturnType<typeof planEditor>>, corner: number, from: PlanPoint, to: PlanPoint, init: PointerEventInit = {}) => {
    s.finger('pointerdown', from, init, s.all('.corner')[corner]);
    s.finger('pointermove', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], init);
    s.finger('pointermove', to, init);
    await s.settled();
  };

  test('furniture has four, that jump to the grid unless Alt is held; one pull is one step back', async () => {
    const s = await planEditor({ plan: { floors: [FLOOR({ rooms: [], shapes: [], doors: [], texts: [] })] }, tiles: [] });
    await s.tap([200, 170]);
    expect(s.all('.corner').map((corner) => corner.getAttribute('aria-label'))).toEqual(['Hoek 1: x 120, y 120.', 'Hoek 2: x 280, y 120.', 'Hoek 3: x 280, y 220.', 'Hoek 4: x 120, y 220.']);
    // as much to touch as anything else has
    expect(s.all('.corner').map((corner) => corner.style.getPropertyValue('--_reach'))).toEqual(Array.from({ length: 4 }, () => '48px'));
    await pull(s, 2, [280, 220], [322, 263]);
    expect([s.bubble(), s.edits]).toEqual(['x 320 · y 260', []]);
    await s.drop([322, 263]);
    expect([s.edits.length, s.floor().items[0], s.said(), s.chosen()]).toMatchObject([1, { x: 120, y: 120, w: 200, h: 140 }, 'Bed: 200 bij 140.', ['i-1']]);
    await pull(s, 0, [120, 120], [133, 127], { altKey: true });
    await s.drop([133, 127], { altKey: true });
    expect([s.edits.length, s.floor().items[0]]).toMatchObject([2, { x: 133, y: 127, w: 187, h: 133 }]);
    // and it stays something to see
    await pull(s, 0, [133, 127], [400, 400]);
    await s.drop([400, 400]);
    const { w, h } = s.floor().items[0]!;
    expect([w, h]).toEqual([20, 20]);
  });

  test('a shape has as many as it has, each to be pulled by itself', async () => {
    const s = await planEditor(withShape());
    await s.tap([400, 140]);
    expect(s.all('.corner')).toHaveLength(6);
    await pull(s, 3, [440, 180], [481, 219]);
    await s.drop([481, 219]);
    expect([s.edits.length, s.floor().shapes[0]!.shape]).toEqual([1, { points: [[300, 100], [600, 100], [600, 180], [480, 220], [440, 300], [300, 300]] }]);
    expect(s.said()).toBe('Vorm 1: 300 bij 200.');
  });

  test('where two lie over each other the nearest one is pulled, whichever is on top', async () => {
    const s = await planEditor(withShape([[300, 100], [330, 100], [600, 300]]));
    await s.tap([400, 170]);
    await pull(s, 1, [304, 104], [304, 204]);
    await s.drop([304, 204]);
    expect(s.floor().shapes[0]!.shape).toEqual({ points: [[300, 200], [330, 100], [600, 300]] });
  });

  test('of something small there is a middle left to move it by', async () => {
    const chair = { id: 'i-2', kind: 'chair' as const, x: 300, y: 200, w: 30, h: 30, turn: 0 as const };
    const s = await planEditor({ plan: { floors: [aFloor('f-in', { items: [chair] })] } });
    await s.tap([315, 215]);
    await pull(s, 2, [320, 220], [420, 220], { altKey: true });
    await s.drop([420, 220], { altKey: true });
    expect(s.floor().items[0]).toMatchObject({ x: 400, y: 200, w: 30, h: 30 });
    await pull(s, 2, [438, 238], [448, 248], { altKey: true });
    await s.drop([448, 248], { altKey: true });
    expect(s.floor().items[0]).toMatchObject({ x: 400, y: 200, w: 40, h: 40 });
  });

  test('of something very small as well, and what is seen of a corner is still that corner', async () => {
    const chair = { id: 'i-2', kind: 'chair' as const, x: 300, y: 200, w: 16, h: 16, turn: 0 as const };
    const s = await planEditor({ plan: { floors: [aFloor('f-in', { items: [chair] })] } });
    await s.tap([308, 208]);
    await pull(s, 2, [309, 209], [409, 209], { altKey: true });
    await s.drop([409, 209], { altKey: true });
    expect(s.floor().items[0]).toMatchObject({ x: 400, y: 200, w: 16, h: 16 });
    await pull(s, 2, [412, 212], [436, 236], { altKey: true });
    await s.drop([436, 236], { altKey: true });
    expect(s.floor().items[0]).toMatchObject({ x: 400, y: 200, w: 40, h: 40 });
  });

  test('one that lies near the middle of all of it is pulled by its whole knob, when that is not small', async () => {
    const kitchen: PlanPoint[] = [[436, 30], [650, 30], [650, 390], [266, 390], [266, 206], [436, 206]];
    // the middle of what lies around it is at 458, 210
    for (const from of [[450, 209], [452, 212]] as PlanPoint[]) {
      const s = await planEditor({ plan: { floors: [aFloor('f-in', { rooms: [{ id: 'r-9', name: 'Keuken', shape: { points: kitchen } }] })] }, tiles: [] });
      await s.tap([550, 100]);
      const to: PlanPoint = [from[0] - 36, from[1] - 6];
      await pull(s, 5, from, to, { pointerType: 'touch', altKey: true });
      await s.drop(to, { pointerType: 'touch', altKey: true });
      expect([from, s.floor().rooms[0]!.shape]).toEqual([from, { points: [...kitchen.slice(0, 5), [400, 200]] }]);
      document.body.replaceChildren();
    }
  });

  test('one of something small is pulled too, where its middle is not in it', async () => {
    const small: PlanPoint[] = [[300, 100], [380, 100], [380, 130], [330, 130], [330, 180], [300, 180]];
    const s = await planEditor({ plan: { floors: [aFloor('f-in', { rooms: [{ id: 'r-9', name: 'Kast', shape: { points: small } }] })] }, tiles: [] });
    await s.tap([315, 115]);
    expect(s.chosen()).toEqual(['r-9']);
    await pull(s, 3, [343, 143], [353, 153], { altKey: true });
    await s.drop([353, 153], { altKey: true });
    expect(s.floor().rooms[0]!.shape).toEqual({ points: [...small.slice(0, 3), [340, 140], ...small.slice(4)] });
  });

  test('one that cannot go there says so, and nothing changes', async () => {
    const s = await planEditor(withShape([[300, 100], [600, 100], [450, 300]]));
    await s.tap([450, 150]);
    s.finger('pointerdown', [450, 300], {}, s.all('.corner')[2]);
    s.finger('pointermove', [450, 100]);
    await s.settled();
    const why = 'Zet minstens drie hoeken die niet op één lijn liggen.';
    expect([s.bar().includes(why), s.said()]).toEqual([true, why]);
    await s.drop([450, 100]);
    expect([s.edits, s.bar().includes(why)]).toEqual([[], true]);
    s.finger('pointerdown', [450, 300], {}, s.all('.corner')[2]);
    s.finger('pointermove', [450, 100]);
    s.finger('pointermove', [450, 200], { altKey: true });
    await s.drop([450, 200], { altKey: true });
    expect([s.floor().shapes[0]!.shape, s.bar().includes(why)]).toEqual([{ points: [[300, 100], [600, 100], [450, 200]] }, false]);
  });

  test('doors in its walls and what takes its colour go along, in one change, counted from where the pull began', async () => {
    const shape = { x: 100, y: 40, w: 400, h: 320 };
    const plan = { floors: [aFloor('f-in', { shapes: [{ id: 's-1', shape, line: 'wall' }], doors: FLOOR().doors })] };
    const s = await planEditor({ plan, tiles: [lampTile('t-left', 'left', [aSpot({ x: 200, y: 200, look: 'area', area: shape })])] });
    await s.tap([300, 340]);
    // on the way the wall is too short for the door, and after that it is not
    s.finger('pointerdown', [500, 360], { altKey: true }, s.all('.corner')[2]);
    s.finger('pointermove', [520, 80], { altKey: true });
    await s.settled();
    s.finger('pointermove', [600, 300], { altKey: true });
    await s.drop([600, 300], { altKey: true });
    const area = { x: 100, y: 40, w: 500, h: 260 };
    expect(s.edits.map(({ edit }) => Object.keys(edit).sort())).toEqual([['at', 'dashboardId', 'plan', 'sectionId', 'type']]);
    expect([s.floor().shapes[0]!.shape, s.stored().tiles[0]!.at![0]!.area]).toEqual([area, area]);
    const { x1, y1, x2, y2 } = s.floor().doors[0]!;
    expect([x1, x2, y2 - y1]).toEqual([600, 600, 60]);
  });

  test('they lie over the points, in a layer of their own', async () => {
    const s = await planEditor();
    await s.tap([270, 200]);
    const corner = s.all('.corner')[0]!;
    const things = s.one('.things');
    expect([things.contains(corner), !!(things.compareDocumentPosition(corner) & Node.DOCUMENT_POSITION_FOLLOWING)]).toEqual([false, true]);
  });

  test('a shape is taken by its line, from just beside it too', async () => {
    const s = await planEditor(withShape());
    for (const [at, id] of [[[280, 200], ['s-2']], [[460, 240], ['s-2']], [[520, 240], []], [[270, 200], []]] as [PlanPoint, string[]][]) {
      await s.tap(at);
      expect([at, s.chosen()]).toEqual([at, id]);
    }
  });
});

describe('what is not on the plan yet', () => {
  const chip = (s: Awaited<ReturnType<typeof planEditor>>, name: string) => s.all('.chip').find((one) => one.textContent!.trim() === name);

  test('a tap puts it in the middle and says so; the next one goes beside it', async () => {
    const s = await planEditor({ tiles: [...TILES(), flowTile('t-flow', 'f1'), sensorTile('t-lock', 'lock', 'locked'), tileLayout({ kind: 'widget', id: 't-clock', size: 'wide', widget: 'clock', settings: {} })] });
    expect([s.one('.count').textContent!.trim(), s.all('.chip').map((one) => one.textContent!.trim())]).toEqual(['2', ['Boiler', 'Voordeur']]);
    await s.click(chip(s, 'Boiler'));
    expect([s.spots('t-boiler'), s.said(), s.chosen()]).toEqual([[[500, 200]], 'Boiler staat in het midden.', ['t-boiler@0']]);
    // what is measured is a value there
    expect(s.stored().tiles.find(({ id }) => id === 't-boiler')!.at).toEqual([{ floor: 'f-in', x: 500, y: 200, look: 'value' }]);
    await s.click(chip(s, 'Voordeur'));
    expect(s.spots('t-lock')).toEqual([[548, 200]]);
    expect([s.edits.length, s.all('.count'), s.says().includes('Alle apparaten van deze sectie staan erop.')]).toEqual([2, [], true]);
  });

  test('a section without devices says how they get there, not that all of them are on it', async () => {
    const s = await planEditor({ tiles: [] });
    expect([s.all('.chip'), s.one('.todo p').textContent]).toEqual([[], 'Deze sectie heeft nog geen apparaten. Je voegt ze toe met Tegel toevoegen, als je het dashboard bewerkt.']);
  });

  test('dragging puts it where it is let go of, on the lines of the others', async () => {
    const s = await planEditor();
    s.finger('pointerdown', [1100, 300], {}, chip(s, 'Boiler'));
    s.finger('pointermove', [600, 350]);
    s.finger('pointermove', [230, 289]);
    await s.settled();
    expect([s.bubble(), s.one('.lifted').textContent!.trim(), s.edits]).toEqual(['x 228 · y 280 · onder Leeslamp links', 'Boiler', []]);
    await s.drop([230, 289]);
    expect([s.spots('t-boiler'), s.all('.lifted'), s.edits.length]).toEqual([[[228, 280]], [], 1]);
    // the click that the browser makes of it is no tap
    await s.click(s.all('.chip')[0] ?? s.stage());
    expect(s.edits.length).toBe(1);
  });

  test('let go of beside the plan it stays where it was', async () => {
    const s = await planEditor();
    s.finger('pointerdown', [1100, 300], {}, chip(s, 'Boiler'));
    s.finger('pointermove', [1100, 380]);
    await s.drop([1100, 380]);
    expect([s.edits, s.all('.lifted')]).toEqual([[], []]);
    expect(chip(s, 'Boiler')).toBeDefined();
  });

  test('put back where it was taken from it is not there, whatever click a browser makes of that', async () => {
    const s = await planEditor();
    for (const way of ['put back', 'Escape'] as const) {
      s.finger('pointerdown', [1100, 300], {}, chip(s, 'Boiler'));
      s.finger('pointermove', [1100, 380]);
      s.finger('pointermove', [1100, 300]);
      if (way === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      await s.drop([1100, 300]);
      await s.click(chip(s, 'Boiler'));
      expect([way, s.edits]).toEqual([way, []]);
    }
    // the next tap is one
    s.finger('pointerdown', [1100, 300], {}, chip(s, 'Boiler'));
    await s.drop([1100, 300]);
    await s.click(chip(s, 'Boiler'));
    expect(s.spots('t-boiler')).toEqual([[500, 200]]);
  });

  test('a finger holds it first, so that the page can still be scrolled there', async () => {
    const s = await planEditor();
    s.finger('pointerdown', [1100, 300], TOUCH, chip(s, 'Boiler'));
    s.finger('pointermove', [600, 350], TOUCH);
    await s.settled();
    expect(s.all('.lifted')).toEqual([]);
    s.finger('pointerup', [600, 350], TOUCH);
    s.finger('pointerdown', [1100, 300], TOUCH, chip(s, 'Boiler'));
    await vi.advanceTimersByTimeAsync(300);
    s.finger('pointermove', [600, 120], TOUCH);
    await s.settled();
    expect(s.all('.lifted')).toHaveLength(1);
    await s.drop([600, 120], TOUCH);
    expect(s.spots('t-boiler')).toEqual([[600, 120]]);
  });

  test('of many only the first are shown, with how many more there are', async () => {
    const devices = Array.from({ length: 14 }, (_, i) => lamp(`l-${i}`, `Lamp ${i + 1}`));
    const s = await planEditor({ devices, tiles: devices.map(({ id }) => lampTile(`t-${id}`, id)) });
    expect([s.one('.count').textContent!.trim(), s.all('.chip').length, s.all('.chip').at(-1)!.textContent!.trim()]).toEqual(['14', 9, '+6']);
    await s.click(s.all('.chip').at(-1));
    expect([s.all('.chip').length, s.focused()]).toEqual([14, 'Lamp 9']);
  });

  test('one on another floor is on the plan, and one whose device is gone keeps its place and can be taken off', async () => {
    const s = await planEditor({ plan: { floors: [FLOOR(), aFloor('f-up', { name: 'Dak' })] }, tiles: [...TILES().slice(0, 2), sensorTile('t-boiler', 'boiler', 'measure_temperature', { at: [aSpot({ floor: 'f-up' })] }), sensorTile('t-gone', 'gone', 'measure_temperature', { at: [aSpot({ x: 700, y: 300 })] })] });
    expect(s.all('.chip')).toEqual([]);
    await s.drag([700, 300], [700, 200], { altKey: true });
    await s.drop([700, 200], { altKey: true });
    expect(s.spots('t-gone')).toEqual([[700, 200]]);
    await s.click(s.button('Van de plattegrond halen'));
    expect(s.spots('t-gone')).toBeUndefined();
  });
});

describe('how full it is', () => {
  test('is in the bar from nine tenths on', async () => {
    const s = await planEditor(nearlyFull(3000));
    expect(s.bar()).toContain(`De plattegrond is bijna vol (62 van ${PLAN_LIMITS.bytes / 1024} kB)`);
    const free = await planEditor();
    expect(free.bar()).not.toContain('vol');
  });

  test('nothing is added to a full one, and it says why; what takes less still goes', async () => {
    const s = await planEditor(nearlyFull(10));
    const full = 'De plattegrond is vol. Haal vormen, meubels of tekst weg.';
    await s.click(s.all('.chip')[0]);
    expect([s.edits, s.bar().includes(full), s.said(), s.chosen()]).toEqual([[], true, full, []]);
    await s.click(s.button('Kamer'));
    await s.drag([300, 200], [500, 300]);
    await s.drop([500, 300]);
    await s.click(s.button('Verdieping toevoegen'));
    await s.click(s.button('Opnieuw beginnen'));
    s.all('mh-plan-starters button').find((card) => card.textContent!.includes('Huis'))!.click();
    await s.settled();
    // adding a floor, and beginning again with more than fits
    expect([s.edits, s.asks, s.said(), s.floor().id]).toEqual([[], [], full, 'f-in']);
    await s.click(s.button('Kiezen'));
    await s.tap([228, 60]);
    await s.click(s.button('Van de plattegrond halen'));
    expect([s.edits.length, s.bar().includes(full)]).toEqual([1, false]);
  });

  test('all plans of the house together too, when there are more of them than there can be', async () => {
    const others = Array.from({ length: PLAN_LIMITS.plans }, (_, i) => ownSection(`own:${i}`, [], { plan: biggestPlan() }));
    const plan = { floors: [aFloor('f-in')] };
    const free = () => PLAN_LIMITS.houseBytes - [...others.map((section) => planBytes(section.plan!, [])), planBytes(plan, TILES().map(({ at }) => at ?? []))].reduce((sum, bytes) => sum + bytes, 0);
    for (let i = 0; free() > 150; i += 1) plan.floors[0]!.texts.push({ id: `x-${i}`, x: 1000, y: 400, text: 'n'.repeat(PLAN_LIMITS.text) });
    expect(free()).toBeGreaterThan(0);
    const s = await planEditor({ plan, others });
    await s.click(s.button('Verdieping toevoegen'));
    expect([s.edits, s.said(), s.one<MhPlanDrawing>('mh-plan-drawing').floor!.id]).toEqual([[], 'De plattegronden in huis zijn samen vol (512 kB).', 'f-in']);
  });
});

describe('what lies under it', () => {
  const GROUND: PlanFloor['ground'] = { file: 'asset:camper', fit: 'contain', opacity: 1, dark: 'keep' };
  const withFiles = (names: string[]) => (ctx: Parameters<NonNullable<EditorWay['context']>>[0]) => ({ ...ctx, files: filesContext(fakeFiles(names.map((name) => ({ name }))), () => false) });

  test('says when its file is not there, and nothing when it is', async () => {
    const missing = await planEditor({ plan: { floors: [FLOOR({ ground: GROUND })] }, context: withFiles(['strand']) });
    expect(missing.says()).toContain('De ondergrond ontbreekt in Bestanden');
    const there = await planEditor({ plan: { floors: [FLOOR({ ground: GROUND })] }, context: withFiles(['camper']) });
    expect(there.says()).not.toContain('De ondergrond ontbreekt in Bestanden');
    expect(there.one<MhPlanDrawing>('mh-plan-drawing').ground).not.toBeNull();
  });

  test('from the button to a photo on this floor', async () => {
    const s = await planEditor({ context: withFiles(['camper']) });
    s.element.addEventListener('pick-file', (event) => { event.preventDefault(); (event as CustomEvent<{ done(ref: string): void }>).detail.done('asset:camper'); });
    await s.click(s.button('Ondergrond'));
    expect(s.all('mh-plan-ground')).toHaveLength(1);
    await s.click(s.button('Foto kiezen'));
    expect([s.edits.length, s.floor().ground]).toMatchObject([1, { file: 'asset:camper' }]);
    // the focus goes back to what opened it
    s.button('Sluiten')!.focus();
    await s.click(s.button('Sluiten'));
    expect([s.all('mh-plan-ground'), s.focused()]).toEqual([[], 'Ondergrond']);
  });
});

describe('its floors, and beginning again', () => {
  test('one more floor is made and shown, with nothing chosen', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    await s.click(s.button('Verdieping toevoegen'));
    expect([s.edits.length, s.stored().plan!.floors.map(({ name }) => name)]).toEqual([1, ['Binnen', 'Verdieping 2']]);
    expect([s.one<MhPlanDrawing>('mh-plan-drawing').floor!.name, s.chosen(), s.all('.thing')]).toEqual(['Verdieping 2', [], []]);
    s.all('[role="tab"]')[0]!.click();
    await s.settled();
    expect(s.one<MhPlanDrawing>('mh-plan-drawing').floor!.id).toBe('f-in');
  });

  test('a floor with nothing on it shows what it can begin with, which is put down at once', async () => {
    const s = await planEditor({ plan: { floors: [aFloor('f-in')] } });
    expect(s.all('mh-plan-starters')).toHaveLength(1);
    s.all('mh-plan-starters button').find((card) => card.textContent!.includes('Bus'))!.click();
    await s.settled();
    expect([s.edits.length, s.asks, s.floor().id, s.floor().rooms.length > 0]).toEqual([1, [], 'f-in', true]);
  });

  test('says of a floor with nothing on it that this is a beginning, and only later that it begins again', async () => {
    const s = await planEditor({ plan: { floors: [aFloor('f-in')] } });
    const named = () => s.one<HTMLElement & { label: string }>('.again > mh-button').label;
    expect(named()).toBe('Begin met een voorbeeld');
    s.all('mh-plan-starters button').find((card) => card.textContent!.includes('Bus'))!.click();
    await s.settled();
    expect(named()).toBe('Opnieuw beginnen');
  });

  test.each([
    ['half under the bar', -200, 1000, ['frame']], ['wholly in sight', 120, 1000, []], ['under the bar with the dashboards of a phone', 420, 844, ['frame']],
  ])('puts the plan in sight that was begun with one of them when it lies %s', async (_what, top, height, scrolled) => {
    const seen: string[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value(this: Element) { seen.push(this.className); } });
    vi.stubGlobal('innerHeight', height);
    try {
      const s = await planEditor({ plan: { floors: [aFloor('f-in')] }, props: { start: 'starters', phone: height === 844 } });
      await new Promise((done) => { requestAnimationFrame(done); });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) { return this.matches('.stage, .frame') ? new DOMRect(0, top, 1000, 400) : new DOMRect(); });
      seen.length = 0;
      s.all('mh-plan-starters button').find((card) => card.textContent!.includes('Bus'))!.click();
      await s.settled();
      await new Promise((done) => { requestAnimationFrame(done); });
      expect(seen).toEqual(scrolled);
      // once, and not again with every change
      s.element.requestUpdate();
      await s.settled();
      await new Promise((done) => { requestAnimationFrame(done); });
      expect(seen).toEqual(scrolled);
    } finally { delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; }
  });

  test('puts it in sight too when something was there, once that may go', async () => {
    const seen: string[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value(this: Element) { seen.push(this.className); } });
    try {
      const s = await planEditor();
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) { return this.matches('.stage, .frame') ? new DOMRect(0, -200, 1000, 400) : new DOMRect(); });
      const edit = s.element.answer({ what: 'start-over', floorId: 'f-in', starter: 'van' })!;
      s.element.layout = applyEdit(s.element.layout!, edit);
      await s.settled();
      await new Promise((done) => { requestAnimationFrame(done); });
      expect(seen).toEqual(['frame']);
    } finally { delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; }
  });

  test('where something would be lost it is asked first, and it is closed until somebody wants it', async () => {
    const s = await planEditor();
    expect(s.all('mh-plan-starters')).toEqual([]);
    await s.click(s.button('Opnieuw beginnen'));
    s.all('mh-plan-starters button').find((card) => card.textContent!.includes('Bus'))!.click();
    await s.settled();
    expect([s.edits, s.asks]).toMatchObject([[], [{ what: 'start-over', floorId: 'f-in', starter: 'van', question: { ok: 'Opnieuw beginnen' } }]]);
  });

  test('can be what it opens with', async () => {
    const s = await planEditor({ props: { start: 'starters' } });
    expect(s.all('mh-plan-starters')).toHaveLength(1);
    await s.click(s.button('Opnieuw beginnen'));
    expect(s.all('mh-plan-starters')).toEqual([]);
  });

  test('of a new plan comes into sight once: it lies under a plan that can fill the screen', async () => {
    const seen: Element[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value(this: Element) { seen.push(this); } });
    try {
      const s = await planEditor({ props: { start: 'starters' } });
      await new Promise((done) => { requestAnimationFrame(done); });
      expect(seen.map(({ className }) => className)).toEqual(['again open']);
      s.element.requestUpdate();
      await s.element.updateComplete;
      await planEditor();
      await new Promise((done) => { requestAnimationFrame(done); });
      expect(seen).toHaveLength(1);
    } finally { delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; }
  });

  test.each([
    ['above what is seen', -600, 1], ['in sight', 100, 0],
  ])('what is put on a plan that is %s without a place of its own is shown there, with the focus on it', async (_what, top, times) => {
    const seen: string[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value(this: Element) { seen.push(this.className); } });
    try {
      const s = await planEditor();
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) { return this.matches('.stage, .frame') ? new DOMRect(0, top, 1000, 400) : new DOMRect(); });
      for (const more of [() => s.all('.chip').find((one) => one.textContent!.trim() === 'Boiler'), () => s.all('mh-button').find((one) => one.textContent!.trim() === 'Nog een plek')]) {
        seen.length = 0;
        await s.click(more());
        const at = s.focused();
        expect(at).toMatch(/^t-boiler@/);
        await new Promise((done) => { requestAnimationFrame(done); });
        expect([seen, s.focused()]).toEqual([Array.from({ length: times }, () => 'frame'), at]);
      }
    } finally { delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; }
  });

  test('a photo of ones own begins at what lies under the floor', async () => {
    const s = await planEditor({ props: { start: 'starters' } });
    s.all('mh-plan-starters button').at(-1)!.click();
    await s.settled();
    expect(s.all('mh-plan-ground')).toHaveLength(1);
  });
});

describe('on a phone', () => {
  test('says that it is easier on a larger screen, and has what is chosen in a sheet from below that leaves the plan free', async () => {
    const s = await planEditor({ props: { phone: true } });
    expect(s.says()).toContain('Op een groter scherm gaat dit makkelijker.');
    expect(s.all('.panel.sheet')).toEqual([]);
    await s.tap([228, 60], TOUCH);
    const head = () => s.one('.panel.sheet .head button[aria-expanded]');
    expect([head().getAttribute('aria-expanded'), s.button('Van de plattegrond halen')]).toEqual(['false', undefined]);
    // it can be dragged while its sheet is there
    await s.drag([228, 60], [300, 100], TOUCH);
    await s.drop([300, 100], TOUCH);
    expect(s.spots('t-left')).toEqual([[300, 100]]);
    await s.click(head());
    expect([head().getAttribute('aria-expanded'), s.button('Van de plattegrond halen') !== undefined]).toEqual(['true', true]);
    await s.click(s.button('Sluiten'));
    expect([s.all('.panel.sheet'), s.chosen()]).toEqual([[], []]);
    expect((await planEditor()).says()).not.toContain('Op een groter scherm');
  });
});

describe('how things look', () => {
  test('while it is hidden there is no room at all, and then it stays as it was', async () => {
    const s = await planEditor();
    const unit = () => s.one<MhPlanDrawing>('mh-plan-drawing').fit!.unit;
    await s.resize({ w: 0, h: 0 });
    expect(unit()).toBe(1);
    await s.resize({ w: 500, h: 640 });
    expect(unit()).toBe(0.5);
  });

  test('a lamp has its own colour, a value its number, and a lock says its real state', async () => {
    const colour = device({ id: 'colour', name: 'Strip', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: true, setable: true }), cap('dim', { value: 1, min: 0, max: 1 }), cap('light_hue', { value: 0.5, min: 0, max: 1 }), cap('light_saturation', { value: 1, min: 0, max: 1 })] });
    const s = await planEditor({
      devices: [...DEVICES, colour],
      tiles: [lampTile('t-strip', 'colour', [aSpot({ x: 200, y: 100, look: 'dot', strip: { length: 100, turn: 0 } })]), sensorTile('t-boiler', 'boiler', 'measure_temperature', { at: [aSpot({ x: 300, y: 200, look: 'value' })] }),
        tileLayout({ kind: 'guard', id: 't-lock', deviceId: 'lock', size: 'single' }, { at: [aSpot({ x: 600, y: 200 })] })],
    });
    expect(s.all('.thing[data-id="t-strip@0"] .strip')).toHaveLength(1);
    expect(s.one('.thing[data-id="t-strip@0"]').style.getPropertyValue('--_colour')).toContain('hsl(180');
    expect(s.one('mh-plan-drawing').shadowRoot!.querySelector('.pill .number')!.textContent).toContain('48');
    expect(s.one('.thing[data-id="t-lock@0"] .real').textContent!.trim()).toBe('Op slot');
  });

  test('a value without room for its number is only its icon, and all of it once it is chosen', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function wide(this: HTMLElement) { return this.matches('.label.value') ? 80 : this.matches('.dot, .sign') ? 30 : 0; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function high(this: HTMLElement) { return this.matches('.label.value') ? 32 : this.matches('.dot, .sign') ? 30 : 0; });
    const value = (id: string, x: number, y: number) => sensorTile(id, 'boiler', 'measure_temperature', { at: [aSpot({ x, y, look: 'value', text: 'none' })] });
    const s = await planEditor({ tiles: [lampTile('t-lamp', 'left', [aSpot({ x: 400, y: 200, look: 'dot' })]), value('t-near', 440, 200), value('t-far', 700, 200), value('t-beside', 740, 200)] });
    const looks = (id: string) => [s.all(`.thing[data-id="${id}@0"] .sign`).length, s.one<MhPlanDrawing>('mh-plan-drawing').renderRoot.querySelector(`.label.value[data-id="value:${id}@0"]`)!.classList.contains('unplaced')];
    expect([looks('t-near'), looks('t-far'), looks('t-beside')]).toEqual([[1, true], [0, false], [1, true]]);
    s.one('.thing[data-id="t-near@0"]').dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    await s.settled();
    expect(looks('t-near')).toEqual([0, false]);
  });

  test('the name of a point without a place for it is there once it is chosen', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function wide(this: HTMLElement) { return this.matches('.label') ? 100 : 30; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function high(this: HTMLElement) { return this.matches('.label') ? 20 : 30; });
    const s = await planEditor({ tiles: [lampTile('t-a', 'left', [aSpot({ x: 400, y: 200, look: 'dot' })]), lampTile('t-b', 'right', [aSpot({ x: 400, y: 240, look: 'dot' })])] });
    const named = () => s.one<MhPlanDrawing>('mh-plan-drawing').names.has('t-a@0');
    expect(named()).toBe(false);
    s.one('.thing[data-id="t-a@0"]').dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    await s.settled();
    expect(named()).toBe(true);
  });

  describe('the words of a real state', () => {
    const lock = (id: string, x: number, y: number) => tileLayout({ kind: 'guard', id, deviceId: 'lock', size: 'single' }, { at: [aSpot({ x, y })] });
    async function states(tiles: TileLayout[], floor: Partial<PlanFloor> = {}) {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function wide(this: HTMLElement) { return this.classList.contains('real') ? 80 : 0; });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function high(this: HTMLElement) { return this.classList.contains('real') ? 20 : 0; });
      const s = await planEditor({ plan: { floors: [aFloor('f-in', floor)] }, tiles });
      return { ...s, of: (id: string) => {
        const { style, classList } = s.one(`.thing[data-id="${id}@0"] .real`);
        return { aside: style.getPropertyValue('--_aside'), down: style.getPropertyValue('--_down'), out: classList.contains('out') };
      } };
    }

    test('stay within the walls of their room', async () => {
      const s = await states([lock('t-a', 220, 200), lock('t-b', 500, 200)], { rooms: [{ id: 'r-1', name: '', shape: { x: 200, y: 100, w: 400, h: 200 } }] });
      expect(parseFloat(s.of('t-a').aside)).toBeGreaterThanOrEqual(20);
      expect([s.of('t-a').down, s.of('t-b')]).toEqual(['0px', { aside: '0px', down: '0px', out: false }]);
    });

    test('never lie over another point or its words: without a place they are only there while their point is chosen', async () => {
      const s = await states([lock('t-a', 400, 200), lock('t-b', 450, 200), lock('t-c', 425, 150), lock('t-d', 425, 250)]);
      const out = ['t-a', 't-b', 't-c', 't-d'].filter((id) => s.of(id).out);
      expect(out.length).toBeGreaterThan(0);
      s.one(`.thing[data-id="${out[0]!}@0"]`).dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
      await s.settled();
      expect(s.of(out[0]!)).toEqual({ aside: '0px', down: '0px', out: false });
    });
  });

  test('a text of somebody\'s own is seen as it will be, with its values', async () => {
    const s = await planEditor({ tiles: [sensorTile('t-boiler', 'boiler', 'measure_temperature', { at: [aSpot({ x: 300, y: 200, text: 'name', label: { text: 'Nu {measure_temperature}' } })] })] });
    expect(s.one('mh-plan-drawing').shadowRoot!.querySelector('.label[data-id="t-boiler@0"]')!.textContent!.trim()).toMatch(/^Nu 48/);
  });

  test('a lamp that is a line lies along with a plan that is on its side', async () => {
    const tiles = [lampTile('t-strip', 'left', [aSpot({ x: 200, y: 100, look: 'dot', strip: { length: 100, turn: 0 } })])];
    const upright = (s: Awaited<ReturnType<typeof planEditor>>) => s.one('.strip').classList.contains('upright');
    expect(upright(await planEditor({ tiles }))).toBe(false);
    document.body.replaceChildren();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    expect(upright(await planEditor({ tiles, props: { phone: true }, room: { w: 200, h: 500 } }))).toBe(true);
  });

  test('a ring for the keyboard is only there for the keyboard', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    expect([s.focused(), s.stage().classList.contains('byhand')]).toEqual(['t-left@0', true]);
    await s.press('ArrowLeft');
    expect(s.stage().classList.contains('byhand')).toBe(false);
  });

  test('a lamp that changes is seen while the plan is being changed', async () => {
    const s = await planEditor();
    const lit = () => s.one('.thing[data-id="t-left@0"] .dot').classList.contains('on');
    expect(lit()).toBe(true);
    s.store.apply({ type: 'capability', deviceId: 'left', capabilityId: 'onoff', value: false, at: null });
    s.flush();
    await s.settled();
    expect(lit()).toBe(false);
  });
});
