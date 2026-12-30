// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlanRoom, PlanSpot } from '../../../src/plan/types';
import { deepActiveElement, focusables } from '../../../src/ui/parts/focus-trap';
import { aFloor, aSpot } from '../../helpers/plans';
import { FLOOR, lampTile, planEditor } from '../../helpers/plan-editor';

// Changing a floor plan with the keyboard, and when what it did is told.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Shown = Awaited<ReturnType<typeof planEditor>>;
const stops = (s: Shown) => s.all('.thing').filter((thing) => thing.tabIndex === 0).map((thing) => thing.dataset['id']);
const begin = async (s: Shown, id: string) => { s.thing(id).focus(); await s.settled(); };
/** Long enough after the last key. */
const rest = async (s: Shown) => { await vi.advanceTimersByTimeAsync(1000); await s.settled(); };

describe('going over the plan', () => {
  test('it is one stop for Tab, and the arrows go to what is nearest that way', async () => {
    const s = await planEditor();
    expect(stops(s)).toHaveLength(1);
    await begin(s, 't-left@0');
    await s.press('ArrowRight');
    const next = s.focused();
    expect([next === 't-left@0', stops(s)]).toEqual([false, [next]]);
    const seen = new Set<string | undefined>();
    await s.press('Home');
    for (const way of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'End']) { await s.press(way); seen.add(s.focused()); }
    expect(seen.size).toBeGreaterThan(2);
    expect([s.edits, s.chosen()]).toEqual([[], []]);
  });

  test('everything has a name, with what it is', async () => {
    const s = await planEditor();
    const names = Object.fromEntries(s.all('.thing').map((thing) => [thing.dataset['id'], thing.getAttribute('aria-label')]));
    expect(names).toMatchObject({ 'r-1': 'Slaapkamer, Kamer', 's-1': 'Vorm 1', 'i-1': 'Bed', 'o-1': 'Deur 1', 'x-1': 'Tuin, Tekst' });
    expect(names['t-left@0']).toMatch(/^Leeslamp links, lamp, aan/);
    expect(s.stage().getAttribute('aria-label')).toBe('Camper, plattegrond, Binnen');
  });

  test('Enter and Space choose, and Escape lets go again, one step at a time', async () => {
    const s = await planEditor();
    await begin(s, 't-right@0');
    for (const name of ['Enter', ' ']) {
      expect((await s.press(name)).defaultPrevented).toBe(true);
      expect([name, s.chosen()]).toEqual([name, ['t-right@0']]);
      expect((await s.press('Escape')).defaultPrevented).toBe(true);
      expect([name, s.chosen(), s.focused()]).toEqual([name, [], 't-right@0']);
    }
    // there is nothing left to let go of, so the key is of what is around it
    expect((await s.press('Escape')).defaultPrevented).toBe(false);
    s.thing('i-1').click();
    await s.settled();
    expect(s.chosen()).toEqual(['i-1']);
  });
});

describe('from what is chosen to its panel and back', () => {
  const HINT = 'Pijltjes verplaatsen het, Enter gaat naar de instellingen, Escape laat het los.';

  /** What it is drawn by, the nearest first. */
  const hostsOf = (element: Element): string[] => { const { host } = element.getRootNode() as ShadowRoot; return host ? [host.localName, ...hostsOf(host)] : []; };

  test('Enter on what is chosen goes to what comes first in its panel, and Escape there goes back to it', async () => {
    for (const [id, first] of [['t-right@0', 'mh-choice-group'], ['r-1', 'mh-text-field']] as const) {
      const s = await planEditor();
      expect(s.bar()).not.toContain(HINT);
      await begin(s, id);
      await s.press('Enter');
      // the key that chose it can still be down
      await s.press('Enter', { repeat: true });
      expect([s.focused(), s.bar().includes(HINT)]).toEqual([id, true]);
      expect((await s.press('Enter')).defaultPrevented).toBe(true);
      expect([hostsOf(deepActiveElement()!).slice(0, 2).includes(first), deepActiveElement() === focusables(s.one('mh-plan-props').shadowRoot!)[0], s.chosen()]).toEqual([true, true, [id]]);
      // in a field for text the keys are for that
      if (first === 'mh-text-field') {
        expect((await s.press('Escape')).defaultPrevented).toBe(false);
        s.button('Er een gewone vorm van maken')!.focus();
      }
      expect((await s.press('Escape')).defaultPrevented).toBe(true);
      expect([s.focused(), s.chosen(), s.edits]).toEqual([id, [id], []]);
      await s.press('Escape');
      expect(s.chosen()).toEqual([]);
    }
  });

  test('on a phone it opens the sheet', async () => {
    const s = await planEditor({ props: { phone: true } });
    await begin(s, 't-right@0');
    await s.press('Enter');
    expect(s.one('.peek').getAttribute('aria-expanded')).toBe('false');
    await s.press('Enter');
    expect([s.one('.peek').getAttribute('aria-expanded'), s.focused() === 't-right@0']).toEqual(['true', false]);
  });

  test('the bar says nothing of keys to who chose it with the mouse', async () => {
    const s = await planEditor();
    s.stage().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    s.thing('i-1').click();
    await s.settled();
    expect([s.chosen(), s.bar().includes(HINT)]).toEqual([['i-1'], false]);
  });
});

describe('moving what is chosen', () => {
  const OTHER: PlanRoom = { id: 'r-other', name: 'Van een ander', shape: { x: 720, y: 40, w: 100, h: 100 } };
  const chosen = async (id = 't-right@0', way: Parameters<typeof planEditor>[0] = {}) => {
    const s = await planEditor(way);
    await begin(s, id);
    await s.press('Enter');
    return s;
  };

  test('goes one, and with Shift ten; a row of them is one step back, and the new place is said', async () => {
    const s = await chosen();
    for (let i = 0; i < 3; i += 1) await s.press('ArrowLeft');
    await s.press('ArrowDown', { shiftKey: true });
    await s.press('ArrowUp');
    expect([s.edits, s.bubble()]).toEqual([[], 'x 397 · y 309']);
    await rest(s);
    expect([s.edits.length, s.edits[0]!.group, s.spots('t-right'), s.said(), s.bubble()]).toEqual([1, 'plan:move:t-right@0', [[397, 309]], 'Leeslamp rechts staat op 397, 309.', undefined]);
    // later in the same row it is still the same step
    await s.press('ArrowLeft');
    await rest(s);
    expect([s.edits.length, s.edits[1]!.group, s.focused()]).toEqual([2, 'plan:move:t-right@0', 't-right@0']);
  });

  test('stops at the edge of the floor, and a room takes its doors along', async () => {
    const s = await chosen('r-1', { plan: { floors: [FLOOR({ shapes: [], rooms: [FLOOR().rooms[0]!] })] } });
    for (let i = 0; i < 6; i += 1) await s.press('ArrowUp', { shiftKey: true });
    await s.press('ArrowRight', { shiftKey: true });
    await rest(s);
    expect([s.edits.length, s.floor().rooms[0]!.shape, s.floor().doors[0]]).toMatchObject([1, { x: 110, y: 0, w: 400, h: 320 }, { x1: 510, y1: 120, x2: 510, y2: 180 }]);
  });

  test('a door goes along its wall and no further', async () => {
    const s = await chosen('o-1');
    await s.press('ArrowDown');
    await s.press('ArrowRight');
    await rest(s);
    expect(s.floor().doors[0]).toMatchObject({ x1: 500, y1: 161, x2: 500, y2: 221 });
    for (let i = 0; i < 40; i += 1) await s.press('ArrowDown', { shiftKey: true });
    const low = 360;
    await rest(s);
    expect(s.floor().doors[0]!.y2).toBeLessThanOrEqual(low);
    const { y1 } = s.floor().doors[0]!;
    await s.press('ArrowUp');
    await rest(s);
    // what it was pressed too often is not first undone
    expect(s.floor().doors[0]!.y1).toBe(y1 - 1);
  });

  test('goes the way that it is seen: turned on an upright phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await chosen('t-right@0', { props: { phone: true }, room: { w: 200, h: 500 } });
    await s.press('ArrowDown', { shiftKey: true });
    await s.press('ArrowRight');
    await rest(s);
    // down there is to the right here, and right there is up
    expect(s.spots('t-right')).toEqual([[410, 299]]);
  });

  test('its button stays where it is in the document, or a browser takes the focus away from it', async () => {
    const s = await planEditor({ tiles: [lampTile('t-left', 'left', [aSpot({ x: 200, y: 200, look: 'dot' })]), lampTile('t-right', 'right', [aSpot({ x: 260, y: 200, look: 'dot' })])] });
    const points = () => s.all('.thing.point').map((thing) => thing.dataset['id']);
    await begin(s, 't-left@0');
    await s.press('Enter');
    // past the other one, also once that is told
    for (let i = 0; i < 12; i += 1) await s.press('ArrowRight', { shiftKey: true });
    expect([points(), s.focused()]).toEqual([['t-left@0', 't-right@0'], 't-left@0']);
    await rest(s);
    expect([s.spots('t-left'), points(), s.focused()]).toEqual([[[320, 200]], ['t-left@0', 't-right@0'], 't-left@0']);
    // the document follows once nobody is there any more
    s.button('Kiezen')!.focus();
    await s.settled();
    expect([points(), s.focused()]).toEqual([['t-right@0', 't-left@0'], 'Kiezen']);
  });

  test('goes on from what was told in the same moment', async () => {
    const s = await chosen('r-1');
    await s.press('ArrowRight', { shiftKey: true });
    s.all('.corner')[0]!.focus();
    await s.press('ArrowLeft', { shiftKey: true });
    await rest(s);
    expect([s.edits.length, s.floor().rooms[0]!.shape]).toEqual([2, { x: 100, y: 40, w: 410, h: 320 }]);
    // with the tool for a room Enter makes one, and what was moved stays moved
    await s.click(s.button('Kamer'));
    await begin(s, 'r-1');
    await s.press('ArrowRight', { shiftKey: true });
    await s.press('Enter');
    await rest(s);
    expect([s.floor().rooms.length, s.floor().rooms[0]!.shape]).toEqual([3, { x: 110, y: 40, w: 410, h: 320 }]);
  });

  test('leaves alone what is changed elsewhere meanwhile', async () => {
    const s = await chosen();
    await s.press('ArrowLeft', { shiftKey: true });
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [FLOOR({ rooms: [...FLOOR().rooms, OTHER] })] } });
    await s.press('ArrowLeft');
    await rest(s);
    expect([s.spots('t-right'), s.floor().rooms.map(({ name }) => name), Object.keys(s.edits[0]!.edit)]).toEqual([[[389, 300]], ['Slaapkamer', 'Hal', 'Van een ander'], ['type', 'dashboardId', 'sectionId', 'at']]);
    // and lets go of what is taken away there
    await s.press('ArrowLeft');
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', at: { 't-right': [] } });
    expect([s.bubble(), s.chosen()]).toEqual([undefined, []]);
    await rest(s);
    expect([s.edits.length, s.spots('t-right')]).toEqual([1, undefined]);
  });

  test('Delete and Backspace take it away, and the focus stays on the plan', async () => {
    const s = await chosen();
    expect((await s.press('Delete')).defaultPrevented).toBe(true);
    expect([s.spots('t-right'), s.stored().tiles.length, s.chosen(), s.all('.thing').some((thing) => thing.dataset['id'] === s.focused())]).toEqual([undefined, 3, [], true]);
    await begin(s, 'i-1');
    await s.press('Delete');
    // only what is chosen goes
    expect(s.floor().items).toHaveLength(1);
    await s.press('Enter');
    await s.press('Backspace');
    expect(s.floor().items).toEqual([]);
  });

  test('without the last thing of a floor the focus is on the tools', async () => {
    const s = await chosen('x-1', { plan: { floors: [aFloor('f-in', { texts: FLOOR().texts })] }, tiles: [] });
    await s.press('Delete');
    expect([s.all('.thing'), s.focused()]).toEqual([[], 'Kiezen']);
  });

  test('keys in a field, on a slider or on a tab are not for the plan', async () => {
    const s = await chosen();
    for (const from of [s.button('Ongedaan maken')!, s.all('[role="tab"]')[0]!, s.all('.chip')[0]!, s.button('Uitlijnen')!]) {
      for (const name of ['ArrowLeft', 'Delete', 'Backspace']) s.key(from, name);
    }
    await rest(s);
    expect([s.edits, s.spots('t-right')]).toEqual([[], [[400, 300]]]);
  });
});

describe('the corners of a room', () => {
  test('are buttons after it, and the arrows make it larger and smaller', async () => {
    const s = await planEditor();
    await begin(s, 'r-1');
    await s.press('Enter');
    const corners = () => s.all('.corner');
    expect(corners().map((corner) => corner.getAttribute('aria-label'))).toEqual(['Hoek 1: x 100, y 40.', 'Hoek 2: x 500, y 40.', 'Hoek 3: x 500, y 360.', 'Hoek 4: x 100, y 360.']);
    corners()[2]!.focus();
    await s.press('ArrowLeft', { shiftKey: true });
    await s.press('ArrowUp');
    expect([s.edits, corners()[2]!.getAttribute('aria-label')]).toEqual([[], 'Hoek 3: x 490, y 359.']);
    await rest(s);
    expect([s.edits.length, s.edits[0]!.group, s.floor().rooms[0]!.shape, s.said()]).toEqual([1, 'plan:size:r-1', { x: 100, y: 40, w: 390, h: 319 }, 'Slaapkamer: 390 bij 319.']);
    // it takes no room away
    await s.press('Delete');
    expect(s.floor().rooms).toHaveLength(2);
  });
});

describe('the corners of a shape, and turning furniture', () => {
  test('a corner of a shape goes with the arrows, and says when it cannot go there', async () => {
    const s = await planEditor({ plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: [[300, 100], [600, 100], [450, 110]] }, line: 'thin' }] })] } });
    await begin(s, 's-2');
    await s.press('Enter');
    s.all('.corner')[2]!.focus();
    await s.press('ArrowDown', { shiftKey: true });
    await rest(s);
    expect([s.floor().shapes[0]!.shape, s.edits.map(({ group }) => group)]).toEqual([{ points: [[300, 100], [600, 100], [450, 120]] }, ['plan:size:s-2']]);
    await s.press('ArrowUp', { shiftKey: true });
    await s.press('ArrowUp', { shiftKey: true });
    expect(s.said()).toBe('Zet minstens drie hoeken die niet op één lijn liggen.');
    await rest(s);
    expect(s.floor().shapes[0]!.shape).toEqual({ points: [[300, 100], [600, 100], [450, 110]] });
  });

  test('R turns furniture a quarter, each a step of its own, and nothing else', async () => {
    const s = await planEditor();
    await begin(s, 'i-1');
    expect((await s.press('r')).defaultPrevented).toBe(false);
    await s.press('Enter');
    expect((await s.press('r')).defaultPrevented).toBe(true);
    expect([s.floor().items[0], s.said(), s.focused()]).toMatchObject([{ x: 150, y: 90, w: 100, h: 160, turn: 90 }, 'Bed: 90 graden gedraaid.', 'i-1']);
    await s.press('ArrowRight');
    await s.press('R');
    expect([s.floor().items[0], s.edits.map(({ group }) => group)]).toMatchObject([{ x: 121, y: 120, w: 160, h: 100, turn: 180 }, [undefined, 'plan:move:i-1', undefined]]);
    await begin(s, 'r-1');
    await s.press('Enter');
    expect([(await s.press('r')).defaultPrevented, s.edits.length]).toEqual([false, 3]);
  });
});

describe('what is new', () => {
  test('a room comes in the middle with Enter on its tool, and is chosen', async () => {
    const s = await planEditor();
    s.button('Kamer')!.focus();
    expect((await s.press('Enter')).defaultPrevented).toBe(true);
    const room = s.floor().rooms[2]!;
    expect(room).toMatchObject({ name: 'Kamer 3' });
    expect([s.chosen(), s.focused(), s.said()]).toEqual([[room.id], room.id, 'Kamer 3 toegevoegd.']);
    // where nobody has one yet it is in the very middle
    const empty = await planEditor({ plan: { floors: [aFloor('f-in')] } });
    empty.button('Kamer')!.focus();
    await empty.press(' ');
    const { x, y, w, h } = empty.floor().rooms[0]!.shape as { x: number; y: number; w: number; h: number };
    expect([x + w / 2, y + h / 2, empty.floor().rooms[0]!.name]).toEqual([500, 200, 'Kamer 1']);
  });

  test('a device comes in the middle with Enter, with the focus on it', async () => {
    const s = await planEditor();
    s.all('.chip')[0]!.focus();
    s.all('.chip')[0]!.click();
    await s.settled();
    expect([s.spots('t-boiler'), s.focused(), s.said()]).toEqual([[[500, 200]], 't-boiler@0', 'Boiler staat in het midden.']);
    await s.press('ArrowLeft');
    await rest(s);
    expect(s.spots('t-boiler')).toEqual([[499, 200]]);
  });
});

describe('what was done is kept', () => {
  const moved = async (props: Parameters<typeof planEditor>[0] = {}) => {
    const s = await planEditor(props);
    await begin(s, 't-right@0');
    await s.press('Enter');
    for (let i = 0; i < 20; i += 1) await s.press('ArrowLeft');
    return s;
  };
  const LAST = [[380, 300]];

  test('twenty keys in a row are told once', async () => {
    const s = await moved();
    expect(s.edits).toEqual([]);
    await rest(s);
    expect([s.edits.length, s.spots('t-right')]).toEqual([1, LAST]);
    await rest(s);
    expect(s.edits.length).toBe(1);
  });

  test('ready tells the last of it first, and so does going back', async () => {
    const s = await moved();
    await s.click(s.button('Klaar'));
    expect([s.happened, s.spots('t-right')]).toEqual([['plan-edit', 'plan-done'], LAST]);
    const back = await moved();
    expect(back.one<HTMLElement & { canUndo: boolean }>('mh-edit-bar').canUndo).toBe(true);
    await back.click(back.button('Ongedaan maken'));
    expect(back.happened).toEqual(['plan-edit', 'plan-undo']);
  });

  test.each([['Control', { ctrlKey: true }], ['Command', { metaKey: true }]])('%s and Z go back as the button does, from the plan and when nothing has the focus', async (_, held) => {
    const s = await moved();
    expect((await s.press('z', held)).defaultPrevented).toBe(true);
    expect(s.happened).toEqual(['plan-edit', 'plan-undo']);
    s.element.canUndo = true;
    (deepActiveElement() as HTMLElement).blur();
    await s.press('z', held);
    expect(s.happened).toEqual(['plan-edit', 'plan-undo', 'plan-undo']);
    // there is nothing to put back again, and with Alt it is another key
    for (const more of [{ shiftKey: true }, { altKey: true }]) expect((await s.press('z', { ...held, ...more })).defaultPrevented).toBe(false);
    expect(s.happened).toHaveLength(3);
  });

  test('those keys do nothing with nothing to undo, while something is typed, or in another window', async () => {
    const s = await planEditor();
    await begin(s, 't-left@0');
    expect((await s.press('z', { ctrlKey: true })).defaultPrevented).toBe(false);
    s.element.canUndo = true;
    s.thing('i-1').click();
    await s.settled();
    const field = (s.all('input') as HTMLInputElement[]).find(({ type }) => type === 'text')!;
    field.focus();
    expect((await s.press('z', { ctrlKey: true })).defaultPrevented).toBe(false);
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    expect((await s.press('z', { ctrlKey: true })).defaultPrevented).toBe(false);
    expect(s.happened).toEqual([]);
  });

  test('closing it, and a page that goes to the background, do too', async () => {
    const s = await moved();
    expect(s.watching()).toBe(1);
    s.element.remove();
    expect(s.spots('t-right')).toEqual(LAST);
    // what is drawn once more after that does not begin to look at the page again
    await s.settled();
    expect(s.watching()).toBe(0);
    const behind = await moved();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    expect(behind.spots('t-right')).toEqual(LAST);
    vi.restoreAllMocks();
    const leaving = await moved();
    window.dispatchEvent(new Event('pagehide'));
    expect(leaving.spots('t-right')).toEqual(LAST);
  });

  test('before whoever saves the layout looks at it', async () => {
    const seen: (PlanSpot[] | number[][] | undefined)[] = [];
    let s: Shown | null = null;
    const save = () => { seen.push(s!.spots('t-right')); };
    window.addEventListener('pagehide', save);
    s = await moved();
    window.dispatchEvent(new Event('pagehide'));
    window.removeEventListener('pagehide', save);
    expect(seen).toEqual([LAST]);
  });

  test('something else that is done comes after it', async () => {
    const s = await moved();
    await s.click(s.button('Verdieping toevoegen'));
    expect([s.edits.length, s.spots('t-right'), s.stored().plan!.floors.length]).toEqual([2, LAST, 2]);
    const other = await moved();
    await other.tap([228, 60]);
    expect([other.edits.length, other.spots('t-right'), other.chosen()]).toEqual([1, LAST, ['t-left@0']]);
  });

  test('a change that is not taken is not shown either', async () => {
    const s = await planEditor();
    s.refuse();
    await begin(s, 't-right@0');
    await s.press('Enter');
    await s.press('ArrowLeft');
    await rest(s);
    expect([s.edits.length, s.bubble(), s.thing('t-right@0').style.getPropertyValue('--_x')]).toEqual([1, undefined, '400px']);
  });
});
