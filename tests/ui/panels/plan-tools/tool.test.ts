// @vitest-environment happy-dom
import { html, nothing, svg } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { LayoutEdit } from '../../../../src/layout/edit';
import { addDoor, addShape, addText, setPart, type Drawn } from '../../../../src/plan/draw';
import { PLAN_LIMITS, type PlanPoint } from '../../../../src/plan/types';
import { MhPlanEditor } from '../../../../src/ui/panels/plan-editor';
import type { PlanOutlineDetail } from '../../../../src/ui/panels/plan-parts/part';
import type { PlanTool, ToolHost } from '../../../../src/ui/panels/plan-tools/tool';
import type { MhPlanDrawing } from '../../../../src/ui/parts/plan-drawing';
import { cap, device } from '../../../helpers/build';
import { aFloor, aSpot } from '../../../helpers/plans';
import { DEVICES, FLOOR, lampTile, nearlyFull, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// What every tool that draws can rely on, with one that only notes what it is given.

interface Trial extends PlanTool { heard: [what: string, ...at: number[]][]; host: ToolHost; keysUsed: string[]; unfinished: boolean; back: number }
const trials = vi.hoisted(() => ({ made: [] as unknown[], offers: false }));
const last = (): Trial => trials.made.at(-1) as Trial;
const make = (): Trial => {
  const note = (what: string) => ([x, y]: PlanPoint): void => { tool.heard.push([what, Math.round(x * 100) / 100, Math.round(y * 100) / 100]); };
  const tool: Trial = {
    heard: [], host: null as unknown as ToolHost, keysUsed: ['Enter', 'ArrowLeft'], unfinished: false, back: 0,
    hint: (host) => (host.keys() ? 'plan.draw.shapeKeys' : 'plan.draw.shape'),
    begin: (host) => { tool.host = host; tool.heard.push(['begin']); }, stop: () => { tool.unfinished = false; tool.heard.push(['stop']); },
    down: note('down'), move: note('move'), up: note('up'), leave: () => { tool.heard.push(['leave']); },
    key: ({ key }) => { tool.heard.push([`key ${key}`]); return tool.keysUsed.includes(key); },
    busy: () => tool.unfinished, undo: () => { tool.back += 1; tool.unfinished = false; },
    render: () => svg`<path class="outline" d="M0 0H100"></path>`, marks: () => [{ at: [300, 100], look: 'corner' }, { at: [500, 200], look: 'cross' }],
    ...(trials.offers ? { offer: () => html`<button id="offered">Bed</button>` } : {}),
  };
  trials.made.push(tool);
  return tool;
};
vi.mock('../../../../src/ui/panels/plan-tools/shape', () => ({ shapeTool: () => make() }));
vi.mock('../../../../src/ui/panels/plan-tools/door', () => ({ doorTool: null }));
vi.mock('../../../../src/ui/panels/plan-tools/item', () => ({ itemTool: null }));
vi.mock('../../../../src/ui/panels/plan-tools/text', () => ({ textTool: () => ({ ...make(), render: () => nothing }) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  trials.made.length = 0;
  trials.offers = false;
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HOVER: PointerEventInit = { buttons: 0 };
const TOUCH: PointerEventInit = { pointerType: 'touch' };
const pressed = (s: Awaited<ReturnType<typeof planEditor>>) => s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim());
/** An editor with that tool in the hand, taken with the mouse or a finger. */
async function drawing(way: EditorWay = {}) {
  const s = await planEditor(way);
  await s.click(s.button('Vrije vorm'));
  const tool = last();
  tool.heard.length = 0;
  return { ...s, tool };
}

describe('a tool in the row', () => {
  test('has a button in its own place as soon as something makes it, and none before that', async () => {
    const s = await planEditor();
    expect(s.all('.tools button').map((button) => button.textContent!.trim())).toEqual(['Kiezen', 'Kamer', 'Vrije vorm', 'Tekst', 'Ondergrond']);
    expect(trials.made).toEqual([]);
    await s.click(s.button('Vrije vorm'));
    expect([pressed(s), last().heard, s.bar().includes('Tik de hoeken aan.')]).toEqual([['Vrije vorm'], [['begin']], true]);
  });

  test('is made once for an editor, so that it knows what was chosen in it last', async () => {
    const s = await drawing();
    await s.click(s.button('Kiezen'));
    await s.click(s.button('Vrije vorm'));
    expect([trials.made.length, s.tool.heard]).toEqual([1, [['stop'], ['begin']]]);
    // the same button again takes nothing away
    await s.click(s.button('Vrije vorm'));
    expect(s.tool.heard).toHaveLength(2);
  });
});

describe('what else there is', () => {
  test('is out of the way: what lies under the floor is closed, and then its button is the one that is pressed', async () => {
    const s = await planEditor();
    await s.click(s.button('Ondergrond'));
    await s.click(s.button('Vrije vorm'));
    expect([pressed(s), s.all('mh-plan-ground')]).toEqual([['Vrije vorm'], []]);
  });

  test('is let go of, so that only what is drawn has an edge and no sheet lies over the plan', async () => {
    for (const phone of [false, true]) {
      const s = await planEditor({ props: { phone } });
      await s.tap([228, 60]);
      expect([s.chosen(), s.all('mh-plan-props').length + s.all('.sheet').length > 0]).toEqual([['t-left@0'], true]);
      await s.click(s.button('Vrije vorm'));
      expect([phone, s.chosen(), s.all('mh-plan-props'), s.all('.sheet'), pressed(s)]).toEqual([phone, [], [], [], ['Vrije vorm']]);
      document.body.replaceChildren();
    }
  });

  test('is forgotten when the plan is ready: after that it begins as new', async () => {
    const s = await drawing();
    await s.click(s.button('Klaar'));
    await s.click(s.button('Vrije vorm'));
    expect([trials.made.length, last().heard]).toEqual([2, [['begin']]]);
  });
});

describe('where it is', () => {
  test('is told in units, of a press and of a mouse that only moves', async () => {
    const s = await drawing();
    s.finger('pointermove', [100, 50], HOVER);
    s.finger('pointerdown', [100, 50]);
    s.finger('pointermove', [120, 60]);
    await s.drop([140, 70]);
    expect(s.tool.heard).toEqual([['move', 100, 50], ['down', 100, 50], ['move', 120, 60], ['up', 140, 70]]);
    s.stage().dispatchEvent(new PointerEvent('pointerleave'));
    expect(s.tool.heard.at(-1)).toEqual(['leave']);
    expect([s.edits, s.chosen()]).toEqual([[], []]);
  });

  test('is that too on a plan that is zoomed in, and on its side', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait') || query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await drawing({ props: { phone: true }, room: { w: 200, h: 500 } });
    s.finger('pointerdown', [50, 200], TOUCH);
    expect(s.tool.heard).toEqual([['down', 400, 300]]);
    await s.drop([50, 200], TOUCH);
    await s.click(s.button('Inzoomen'));
    const { dx, dy } = s.one<MhPlanDrawing>('mh-plan-drawing').sight;
    s.finger('pointerdown', [50 * 1.5 + dx, 200 * 1.5 + dy], TOUCH);
    expect(s.tool.heard.at(-1)).toEqual(['down', 400, 300]);
    expect(s.tool.host.reach()).toBe(24 / (0.5 * 1.5));
    // what it draws is seen there as well
    const [corner] = s.all('.mark');
    expect([corner!.style.getPropertyValue('--_x'), corner!.style.getPropertyValue('--_y')]).toEqual([(400 - 100) * 0.5 * 1.5 + dx, 300 * 0.5 * 1.5 + dy].map((at) => `${at}px`));
    expect(s.one('.hand g').getAttribute('transform')).toBe(`matrix(0 0.75 -0.75 0 ${0.75 * 400 + dx} ${dy})`);
  });

  test('a press that a second finger, the browser or Escape ends has no end for the tool', async () => {
    const s = await drawing();
    s.tool.keysUsed.push('Escape');
    for (const way of ['finger', 'browser', 'Escape'] as const) {
      s.tool.heard.length = 0;
      s.finger('pointerdown', [100, 50], TOUCH);
      if (way === 'finger') { s.finger('pointerdown', [300, 50], { ...TOUCH, pointerId: 2, isPrimary: false }); s.finger('pointerup', [300, 50], { ...TOUCH, pointerId: 2, isPrimary: false }); }
      if (way === 'browser') s.finger('pointercancel', [100, 50], TOUCH);
      if (way === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      await s.drop([100, 50], TOUCH);
      expect([way, s.tool.heard.filter(([what]) => what === 'up')]).toEqual([way, []]);
    }
  });

  test('nothing that is still down after that is a mouse that only moves', async () => {
    const s = await drawing();
    const other = { ...TOUCH, pointerId: 2, isPrimary: false };
    s.finger('pointerdown', [100, 50], TOUCH);
    s.finger('pointerdown', [300, 50], other);
    s.finger('pointermove', [90, 50], TOUCH);
    s.finger('pointermove', [60, 50], TOUCH);
    s.finger('pointerup', [60, 50], TOUCH);
    s.finger('pointerup', [300, 50], other);
    expect(s.tool.heard).toEqual([['down', 100, 50]]);
    const mouse = await drawing();
    mouse.tool.keysUsed.push('Escape');
    mouse.finger('pointerdown', [400, 50]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    mouse.tool.heard.length = 0;
    mouse.finger('pointermove', [420, 50]);
    expect(mouse.tool.heard).toEqual([]);
    mouse.finger('pointermove', [430, 50], HOVER);
    expect(mouse.tool.heard).toEqual([['move', 430, 50]]);
  });

  test('is nowhere any more once the mouse is let go of beside the plan, and nothing is said of a place there', async () => {
    const s = await drawing();
    s.tool.up = (at, event) => { s.tool.host.snap(at, event); s.tool.heard.push(['up']); };
    for (const [way, heard] of [['up', ['down', 'move', 'up', 'leave']], ['lost', ['down', 'leave']]] as const) {
      s.tool.heard.length = 0;
      s.finger('pointerdown', [300, 50]);
      s.stage().dispatchEvent(new PointerEvent('pointerleave'));
      if (way === 'up') { s.finger('pointermove', [300, -40]); await s.drop([300, -40]); }
      // of what was let go of beside the window nobody tells anything but where the mouse is after it
      else s.finger('pointermove', [300, -40], HOVER, window);
      await s.settled();
      expect([way, s.tool.heard.map(([what]) => what), s.bubble(), s.guides()]).toEqual([way, heard, undefined, 0]);
    }
    s.finger('pointerdown', [300, 50]);
    await s.drop([320, 60]);
    expect([s.tool.heard.at(-1), s.bubble()]).toEqual([['up'], 'x 320 · y 60']);
  });

  test('jumps to the grid and to edges, says where that is, and stays with Alt or without aligning', async () => {
    const s = await drawing();
    const at = (altKey = false) => s.tool.host.snap([123.4, 57.6], new PointerEvent('pointermove', { altKey }));
    expect(at()).toEqual([120, 60]);
    await s.settled();
    expect([s.bubble(), s.guides() > 0 || s.bubble() === 'x 120 · y 60']).toEqual(['x 120 · y 60', true]);
    expect(s.tool.host.snap([497, 203])).toEqual([500, 200]);
    await s.settled();
    expect(s.guides()).toBeGreaterThan(0);
    expect(at(true)).toEqual([123, 58]);
    // never beside the floor
    expect(s.tool.host.snap([-40, 900])).toEqual([0, 400]);
    s.tool.host.show([10, 20]);
    await s.settled();
    expect([s.bubble(), s.guides()]).toEqual(['x 10 · y 20', 0]);
    s.tool.host.show(null);
    await s.settled();
    expect(s.bubble()).toBeUndefined();
    await s.click(s.button('Uitlijnen'));
    expect(at()).toEqual([123, 58]);
  });
});

describe('a place that the keys go to', () => {
  test('is slid into sight on a plan that is zoomed in, and one of the mouse is there already', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await drawing();
    await s.click(s.button('Inzoomen'));
    const { host } = s.tool;
    const left = () => s.one<MhPlanDrawing>('mh-plan-drawing').sight.dx;
    const stood = left();
    expect(stood).toBeLessThan(-100);
    host.show([20, 200]);
    host.snap([20, 200], new PointerEvent('pointermove'));
    await s.settled();
    expect(left()).toBe(stood);
    await s.press('ArrowLeft');
    host.show([400, 200]);
    await s.settled();
    expect(left()).toBe(stood);
    host.show([20, 200]);
    await s.settled();
    expect(left()).toBeCloseTo(0);
    host.snap([990, 200]);
    await s.settled();
    expect(left()).toBeLessThan(stood);
  });
});

describe('what is not finished', () => {
  test('is stopped by another tool, by Escape, by being ready and by all else that takes its place', async () => {
    const ways: Record<string, (s: Awaited<ReturnType<typeof drawing>>) => unknown> = {
      room: (s) => s.click(s.button('Kamer')), text: (s) => s.click(s.button('Tekst')), ground: (s) => s.click(s.button('Ondergrond')), Escape: (s) => s.press('Escape'),
      ready: (s) => s.click(s.button('Klaar')), device: (s) => s.click(s.all('.chip')[0]), floor: (s) => s.click(s.all('[role="tab"]')[1]), away: (s) => { s.element.remove(); },
    };
    for (const [way, go] of Object.entries(ways)) {
      const s = await drawing({ plan: { floors: [FLOOR(), aFloor('f-up', { name: 'Dak' })] } });
      s.tool.unfinished = true;
      await go(s);
      await s.settled();
      expect([way, s.tool.heard.filter(([what]) => !what.startsWith('key')), s.edits.length]).toEqual([way, way === 'floor' ? [['stop'], ['begin']] : [['stop']], way === 'device' ? 1 : 0]);
      document.body.replaceChildren();
    }
  });

  test('Escape gives the focus back to the button of the tool', async () => {
    const s = await drawing();
    expect(s.focused()).toBe('Vrije vorm');
    expect(s.one('.hand')).toBe(s.element.shadowRoot!.activeElement);
    expect((await s.press('Escape')).defaultPrevented).toBe(true);
    expect([pressed(s), s.all('.hand'), s.element.shadowRoot!.activeElement]).toEqual([['Kiezen'], [], s.button('Vrije vorm')]);
  });

  test('going back takes the last of it, and after that what was stored', async () => {
    const s = await drawing();
    const can = () => s.one<HTMLElement & { canUndo: boolean }>('mh-edit-bar').canUndo;
    expect(can()).toBe(false);
    s.tool.unfinished = true;
    s.tool.host.redraw();
    await s.settled();
    expect(can()).toBe(true);
    await s.click(s.button('Ongedaan maken'));
    expect([s.tool.back, s.happened, can()]).toEqual([1, [], false]);
    Object.assign(s.element, { canUndo: true });
    await s.settled();
    await s.click(s.button('Ongedaan maken'));
    expect([s.tool.back, s.happened]).toEqual([1, ['plan-undo']]);
  });

  test('begins again on a floor that is there when the one it was on goes', async () => {
    const s = await drawing({ plan: { floors: [FLOOR(), aFloor('f-up', { name: 'Dak' })] } });
    const others: LayoutEdit = { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [aFloor('f-up', { name: 'Dak' })] } };
    await s.elsewhere(others);
    expect([s.tool.heard, s.tool.host.floor().id]).toEqual([[['stop'], ['begin']], 'f-up']);
  });
});

describe('another floor', () => {
  test('taken with the keys leaves the focus on its tab, and on the plan when it was there', async () => {
    const plan = { floors: [FLOOR(), aFloor('f-up', { name: 'Dak' })] };
    const s = await drawing({ plan });
    const tab = s.all('[role="tab"]')[1]!;
    tab.focus();
    tab.click();
    await s.settled();
    expect([s.tool.heard, s.focused()]).toEqual([[['stop'], ['begin']], 'Dak']);
    const other = await drawing({ plan });
    await other.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [plan.floors[1]!] } });
    expect(other.element.shadowRoot!.activeElement).toBe(other.one('.hand'));
  });
});

describe('the keys', () => {
  test('are for the tool first, and what it does not use is for the plan', async () => {
    const s = await planEditor();
    await s.tap([228, 60]);
    s.button('Vrije vorm')!.focus();
    s.button('Vrije vorm')!.click();
    await s.settled();
    const tool = last();
    tool.heard.length = 0;
    expect([tool.host.keys(), s.bar().includes('Pijltjes verplaatsen het kruisje'), s.one('.hand')]).toEqual([true, true, s.element.shadowRoot!.activeElement]);
    for (const [name, used] of [['Enter', true], ['ArrowLeft', true], ['ArrowRight', false], ['x', false]] as const) expect([name, (await s.press(name)).defaultPrevented]).toEqual([name, used]);
    await vi.advanceTimersByTimeAsync(1000);
    // what was chosen before does not move meanwhile
    expect([tool.heard, s.edits, s.spots('t-left')]).toEqual([[['key Enter'], ['key ArrowLeft'], ['key ArrowRight'], ['key x']], [], [[228, 60]]]);
    s.finger('pointermove', [100, 50], HOVER);
    expect(tool.host.keys()).toBe(false);
  });

  test('a mouse that lies still does not take over from them', async () => {
    const s = await drawing();
    s.finger('pointermove', [100, 50], HOVER);
    await s.press('ArrowLeft');
    s.finger('pointermove', [100, 50], HOVER);
    expect([s.tool.host.keys(), s.tool.heard.filter(([what]) => what === 'move')]).toEqual([true, [['move', 100, 50]]]);
  });

  test('are not what draws while one is only held beside the mouse, such as Alt', async () => {
    const s = await drawing();
    const seen: [what: string, keys: boolean][] = [];
    for (const what of ['down', 'move', 'up'] as const) s.tool[what] = () => { seen.push([what, s.tool.host.keys()]); };
    s.finger('pointermove', [100, 50], HOVER);
    for (const name of ['Alt', 'Shift', 'Control', 'Meta', 'AltGraph']) await s.press(name);
    expect([s.tool.host.keys(), s.bar().includes('Tik de hoeken aan.')]).toEqual([false, true]);
    s.finger('pointerdown', [100, 50], { altKey: true });
    await s.press('Alt', { altKey: true });
    s.finger('pointermove', [120, 60], { altKey: true });
    await s.press('x');
    await s.drop([120, 60], { altKey: true });
    expect(seen).toEqual([['move', false], ['down', false], ['move', false], ['up', false]]);
    await s.press('ArrowLeft', { shiftKey: true });
    expect(s.tool.host.keys()).toBe(true);
  });

  test('the plan has a name and says what to do while a tool is in the hand', async () => {
    const s = await drawing();
    const hand = s.one('.hand');
    expect([hand.getAttribute('role'), hand.getAttribute('aria-label'), s.element.shadowRoot!.getElementById(hand.getAttribute('aria-describedby')!)!.textContent]).toEqual(
      ['application', 'Vrije vorm', 'Tik de hoeken aan. Tik op de eerste hoek of druk op Enter om te sluiten.']);
  });
});

describe('what it makes', () => {
  test('is stored with all that goes along, as one step, and then it is chosen', async () => {
    const wall = { x: 100, y: 40, w: 400, h: 320 };
    const s = await drawing({
      plan: { floors: [FLOOR({ rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: wall }], shapes: [] })] }, tiles: [lampTile('t-left', 'left', [aSpot({ x: 200, y: 200, look: 'area', area: wall })])],
    });
    const { host } = s.tool;
    const drawn = addShape(host.view(), host.floor().id, [[600, 100], [700, 100], [700, 200]], 'thin', host.spots());
    expect(host.commit(drawn, 'Vorm met 3 hoeken toegevoegd.')).toBe(true);
    host.choose(drawn.ok ? drawn.part! : null);
    await s.settled();
    expect([s.edits.length, s.floor().shapes, s.said()]).toEqual([1, [{ id: 'shape-1', shape: { points: [[600, 100], [700, 100], [700, 200]] }, line: 'thin' }], 'Vorm met 3 hoeken toegevoegd.']);
    expect([pressed(s), s.chosen(), s.focused(), s.tool.heard]).toEqual([['Kiezen'], ['shape-1'], 'shape-1', [['stop']]]);
    // a room that is another one takes its door and its colour with it, whoever changed it
    const moved: Drawn = { ok: true, view: { floors: [{ ...s.floor(), rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: { ...wall, w: 440 } }] }] } };
    host.commit(moved);
    await s.settled();
    expect([Object.keys(s.edits[1]!.edit).sort(), s.floor().doors[0]!.x1, s.stored().tiles[0]!.at![0]!.area]).toEqual([['at', 'dashboardId', 'plan', 'sectionId', 'type'], 540, { ...wall, w: 440 }]);
  });

  test('knows the places of every tile, also of one whose device is gone, so that full is full', async () => {
    const s = await drawing({ devices: [...DEVICES, device({ id: 'x', caps: [cap('onoff', { type: 'boolean', value: true })] })], tiles: [lampTile('t-left', 'left', [aSpot({ x: 1, y: 2 })]), lampTile('t-gone', 'gone', [aSpot({ x: 3, y: 4 })])] });
    expect(s.tool.host.spots()).toEqual({ 't-left': [aSpot({ x: 1, y: 2 })], 't-gone': [aSpot({ x: 3, y: 4 })] });
    const full = await drawing(nearlyFull(10));
    const { host } = full.tool;
    expect(host.commit(addText(host.view(), host.floor().id, [10, 10], 'Een heel lange tekst', host.spots()))).toBe(false);
    await full.settled();
    expect([full.edits, full.said()]).toEqual([[], 'De plattegrond is vol. Haal vormen, meubels of tekst weg.']);
  });

  test('that cannot be is refused in the bar and aloud, and nothing changes', async () => {
    const s = await drawing();
    const { host } = s.tool;
    const max = { count: PLAN_LIMITS.parts, rooms: PLAN_LIMITS.rooms, corners: PLAN_LIMITS.corners };
    const words = {
      full: 'De plattegrond is vol. Haal vormen, meubels of tekst weg.', count: `Op één verdieping passen hooguit ${max.count} vormen, meubels, deuren en teksten.`, rooms: `Op één verdieping passen hooguit ${max.rooms} kamers.`,
      corners: `Een vorm heeft hooguit ${max.corners} hoeken.`, small: 'Zet minstens drie hoeken die niet op één lijn liggen.', wall: 'Hier is geen muur. Een deur of raam staat altijd in een muur.', 'wall-short': 'Deze muur is te kort voor een deur of raam.',
    } as const;
    for (const [no, text] of Object.entries(words)) {
      expect([no, host.commit({ ok: false, no: no as keyof typeof words })]).toEqual([no, false]);
      await s.settled();
      expect([no, s.said(), s.bar().includes(text)]).toEqual([no, text, true]);
    }
    expect([s.edits, pressed(s)]).toEqual([[], ['Vrije vorm']]);
    // the next thing that is done makes room for what there is to do again
    await s.tap([10, 10]);
    expect(s.bar()).toContain('Tik de hoeken aan.');
    // there are walls here, only not so near
    expect(host.commit(addDoor(host.view(), host.floor().id, [980, 390], 'door', host.spots(), 5))).toBe(false);
  });

  test('of the same group is one step back', async () => {
    const s = await drawing();
    const { host } = s.tool;
    for (const line of ['thin', 'dash'] as const) host.commit(setPart(host.view(), host.floor().id, { kind: 'shape', id: 's-1' }, { line }, host.spots()), undefined, 'line');
    expect(s.edits.map(({ group }) => group)).toEqual(['line', 'line']);
  });

  test('can have the focus in the first field of its panel, with everything in it selected', async () => {
    for (const phone of [false, true]) {
      const s = await drawing({ props: { phone } });
      s.tool.host.choose({ kind: 'text', id: 'x-1' }, true);
      await s.settled();
      const input = s.all('mh-plan-words-part')[0]!.shadowRoot!.querySelector('mh-text-field')!.shadowRoot!.querySelector('input')!;
      expect([phone, s.chosen(), input.getRootNode() instanceof ShadowRoot && (input.getRootNode() as ShadowRoot).activeElement === input]).toEqual([phone, ['x-1'], true]);
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Tuin', 0, 4]);
      document.body.replaceChildren();
    }
  });
});

describe('how it is drawn', () => {
  test('lies over the points, and stays as large as it is', async () => {
    const s = await drawing();
    const [things, hand] = [s.one('.things'), s.one('.hand')];
    expect(!!(things.compareDocumentPosition(hand) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(s.all('.hand path.outline').map((path) => path.getAttribute('d'))).toEqual(['M0 0H100']);
    expect(s.all('.mark').map((mark) => [mark.dataset['look'], mark.style.getPropertyValue('--_x'), mark.style.getPropertyValue('--_y')])).toEqual([['corner', '300px', '100px'], ['cross', '500px', '200px']]);
    expect(s.all('.corner')).toEqual([]);
  });

  test('what there is to choose from stands above the plan, keeps the focus, and Escape goes out of it', async () => {
    trials.offers = true;
    const s = await drawing();
    const offered = s.one('#offered');
    expect([!!(offered.compareDocumentPosition(s.one('.frame')) & Node.DOCUMENT_POSITION_FOLLOWING), s.element.shadowRoot!.activeElement]).toEqual([true, null]);
    offered.focus();
    await s.press('Escape');
    expect([pressed(s), s.all('#offered'), s.focused()]).toEqual([['Kiezen'], [], 'Vrije vorm']);
  });

  test('takes no room as long as there is nothing to choose from', async () => {
    const s = await drawing();
    Object.assign(s.tool, { offer: () => nothing });
    s.tool.host.redraw();
    await s.settled();
    expect(s.all('.offer')).toEqual([]);
  });
});

describe('in the colours of the system', () => {
  test('what is only seen by its colour keeps that: the cross, the first corner and one that is pointed at', () => {
    const css = MhPlanEditor.styles.map(({ cssText }) => cssText).join('\n');
    const forced = [...css.matchAll(/@media \(forced-colors: active\) \{([^{]*)\{ forced-color-adjust: none; \}/g)].flatMap(([, names]) => names!.split(',').map((name) => name.trim()));
    expect(forced).toEqual(expect.arrayContaining(['.mark', '.corner.marked::before']));
  });
});

describe('an outline that a panel asks for', () => {
  const asked = async (way: EditorWay = {}) => {
    const s = await planEditor(way);
    await s.tap([228, 60]);
    const answers: (readonly PlanPoint[] | null)[] = [];
    const ask = async () => {
      s.one('.page').dispatchEvent(new CustomEvent<PlanOutlineDetail>('plan-outline', { detail: { done: (points) => { answers.push(points); } } }));
      await s.settled();
    };
    await ask();
    return { ...s, answers, ask, tool: last() };
  };
  const CORNERS: PlanPoint[] = [[0, 0], [100, 0], [100, 100]];

  test('is given to it and not stored, and what was chosen still is', async () => {
    const s = await asked();
    expect([pressed(s), s.chosen(), s.tool.host.give === null]).toEqual([['Vrije vorm'], ['t-left@0'], false]);
    s.tool.host.give!(CORNERS);
    await s.settled();
    expect([s.answers, s.edits, pressed(s), s.chosen(), s.focused()]).toEqual([[CORNERS], [], ['Kiezen'], ['t-left@0'], 't-left@0']);
    await s.click(s.button('Vrije vorm'));
    expect(s.tool.host.give).toBeNull();
  });

  test('that is stopped is none, however it was stopped', async () => {
    const s = await asked();
    await s.press('Escape');
    expect([s.answers, s.chosen()]).toEqual([[null], ['t-left@0']]);
    await s.ask();
    // who takes the tool there goes on for something else
    await s.click(s.button('Vrije vorm'));
    expect([s.answers, s.tool.host.give, s.chosen()]).toEqual([[null, null], null, []]);
    await s.click(s.button('Kiezen'));
    await s.tap([228, 60]);
    await s.ask();
    await s.click(s.button('Sluiten'));
    expect([s.answers.length, pressed(s), s.chosen()]).toEqual([3, ['Kiezen'], []]);
  });

  test('leaves the plan free on a phone, with the panel still there', async () => {
    const s = await asked({ props: { phone: true } });
    expect([s.one('.sheet').classList.contains('aside'), s.all('.sheet .head').length]).toEqual([true, 1]);
    await s.press('Escape');
    expect(s.one('.sheet').classList.contains('aside')).toBe(false);
  });
});
