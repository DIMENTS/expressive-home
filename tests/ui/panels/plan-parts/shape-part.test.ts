// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { planBytes } from '../../../../src/plan/size';
import { PLAN_LIMITS, type PlanFloor, type PlanPoint } from '../../../../src/plan/types';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { deepActiveElement } from '../../../../src/ui/parts/focus-trap';
import { renderedText } from '../../../helpers/deep';
import { ownSection } from '../../../helpers/layout';
import { aFloor, biggestPlan } from '../../../helpers/plans';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  // the line that was chosen last is forgotten
  window.dispatchEvent(new CustomEvent('plan-done'));
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** In the shape of an L, with its inner corner the fourth. */
const L: PlanPoint[] = [[300, 100], [600, 100], [600, 180], [440, 180], [440, 300], [300, 300]];
const SHAPE = { id: 's-2', shape: { points: L }, line: 'thin' as const };
const HALL = { id: 'r-1', name: 'Hal', shape: { x: 100, y: 40, w: 400, h: 320, round: 12 } };
/** Of a floor with only what is said, and what is there at that place chosen. */
async function chosen(partial: Partial<PlanFloor> = { shapes: [SHAPE] }, on: PlanPoint = [350, 150], way: EditorWay = {}) {
  const s = await planEditor({ plan: { floors: [aFloor('f-in', partial)] }, tiles: [], ...way });
  await s.tap(on);
  const part = () => s.all('mh-plan-shape-part')[0]!;
  const inside = (selector: string) => [...part()?.shadowRoot!.querySelectorAll<HTMLElement>(selector) ?? []];
  const labelled = (tag: string, label: string) => inside(tag).find((one) => (one as ChoiceBase).label === label);
  const input = (label: string) => labelled('mh-text-field', label)!.shadowRoot!.querySelector('input')!;
  return {
    ...s, part, inside, input,
    heading: () => inside('[role="group"] h3').map((heading) => heading.textContent!.trim())[0],
    line: () => labelled('mh-choice-group', 'Lijn') as ChoiceBase | undefined,
    fill: () => labelled('mh-switch', 'Gevuld als een vloer')?.shadowRoot!.querySelector<HTMLElement>('[role="switch"]') ?? undefined,
    pick: (option: string) => s.click([...labelled('mh-choice-group', 'Lijn')!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === option)),
    corner: () => ['x', 'y'].map((label) => Number(input(label).value)),
    /** The corner that lights up in the drawing, counted from one. */
    lit: () => s.all('.corner.marked').map(({ dataset }) => Number(dataset['corner']) + 1),
    type: async (label: string, ...texts: string[]) => {
      input(label).focus();
      for (const text of texts) { input(label).value = text; input(label).dispatchEvent(new Event('input', { bubbles: true, composed: true })); await s.settled(); }
    },
    hears: () => inside('[role="status"]').map((said) => said.textContent!.trim())[0],
    points: () => (s.floor().shapes[0]!.shape as { points: PlanPoint[] }).points,
    /** The words on the button that has the focus. */
    onButton: () => { const { host } = deepActiveElement()!.getRootNode() as ShadowRoot; return host.textContent!.trim(); },
    go: async (label: string) => { const button = s.button(label)!; button.focus(); await s.click(button); },
  };
}

describe('how a shape looks', () => {
  test('is a line out of three and a floor within it or not, each told at once', async () => {
    const s = await chosen();
    expect([s.line()!.options.map(({ label }) => label), s.line()!.value, s.fill()!.getAttribute('aria-checked')]).toEqual([['Muur', 'Dunne lijn', 'Stippellijn'], 'thin', 'false']);
    await s.pick('Stippellijn');
    await s.click(s.fill());
    expect([s.floor().shapes[0], s.edits.length, s.line()!.value, s.fill()!.getAttribute('aria-checked')]).toEqual([{ ...SHAPE, line: 'dash', fill: true }, 2, 'dash', 'true']);
    await s.click(s.fill());
    expect(s.floor().shapes[0]).toEqual({ ...SHAPE, line: 'dash' });
  });

  test('is not there for a room, which has walls, and nothing at all for what has no corners', async () => {
    const s = await chosen({ rooms: [HALL] });
    expect([s.line(), s.fill(), s.heading()]).toEqual([undefined, undefined, 'Hoek 1 van 4']);
    const words = await chosen(FLOOR(), [820, 200]);
    expect(words.all('mh-plan-shape-part')).toEqual([]);
  });
});

describe('the corners', () => {
  test('are gone past one by one, round and round, and the one that it is about lights up and is said', async () => {
    const s = await chosen();
    expect([s.heading(), s.corner(), s.lit()]).toEqual(['Hoek 1 van 6', [300, 100], [1]]);
    await s.go('Volgende hoek');
    await s.go('Volgende hoek');
    expect([s.heading(), s.corner(), s.lit(), s.hears(), s.focused()]).toEqual(['Hoek 3 van 6', [600, 180], [3], 'Hoek 3: x 600, y 180.', 'Volgende hoek']);
    for (let i = 0; i < 3; i += 1) await s.go('Vorige hoek');
    expect([s.heading(), s.lit(), s.hears()]).toEqual(['Hoek 6 van 6', [6], 'Hoek 6: x 300, y 300.']);
    await s.go('Volgende hoek');
    expect([s.heading(), s.edits]).toEqual(['Hoek 1 van 6', []]);
    // what the fields are of has a name of its own, for there is an x of the whole as well
    const [group] = s.inside('[role="group"]');
    expect(group!.getAttribute('aria-label') ?? s.part().shadowRoot!.getElementById(group!.getAttribute('aria-labelledby')!)?.textContent!.trim()).toBe('Hoek 1 van 6');
  });

  test('begin with the first again when something else is chosen', async () => {
    const other = { id: 's-3', shape: { points: [[700, 100], [900, 100], [900, 300]] as PlanPoint[] }, line: 'wall' as const };
    const s = await chosen({ shapes: [SHAPE, other] });
    await s.go('Volgende hoek');
    await s.tap([850, 120]);
    expect([s.chosen(), s.heading(), s.lit(), s.corner(), s.hears()]).toEqual([['s-3'], 'Hoek 1 van 3', [1], [700, 100], '']);
    await s.tap([350, 150]);
    expect([s.chosen(), s.heading(), s.lit()]).toEqual([['s-2'], 'Hoek 1 van 6', [1]]);
  });

  test('are put somewhere else in a field: one step back for what is typed, and another one for another corner', async () => {
    const s = await chosen();
    await s.type('x', '2', '24', '240');
    await s.type('y', '80');
    expect(s.points()).toEqual([[240, 80], ...L.slice(1)]);
    await s.go('Volgende hoek');
    expect(s.corner()).toEqual([600, 100]);
    await s.type('x', '640');
    expect(s.points().slice(0, 2)).toEqual([[240, 80], [640, 100]]);
    const groups = s.edits.map(({ group }) => group);
    expect([groups.length, new Set(groups).size]).toEqual([5, 3]);
    // what is typed of the whole is a step of its own too
    const place = s.all('mh-text-field').find((field) => (field as ChoiceBase).label === 'x' && field.getRootNode() !== s.part().shadowRoot)!.shadowRoot!.querySelector('input')!;
    place.value = '260';
    place.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await s.settled();
    expect(new Set(s.edits.map(({ group }) => group)).size).toBe(4);
  });

  test('a new one comes in the middle of the side after it and is the one it is about, also at the end', async () => {
    const s = await chosen();
    await s.go('Volgende hoek');
    await s.go('Hoek erbij');
    expect([s.points().slice(1, 4), s.heading(), s.corner(), s.lit(), s.said(), s.onButton()]).toEqual([[[600, 100], [600, 140], [600, 180]], 'Hoek 3 van 7', [600, 140], [3], 'Hoek 3: x 600, y 140.', 'Hoek erbij']);
    for (let i = 0; i < 4; i += 1) await s.go('Volgende hoek');
    await s.go('Hoek erbij');
    expect([s.points().at(-1), s.heading(), s.edits.length]).toEqual([[300, 200], 'Hoek 8 van 8', 2]);
  });

  test('one is taken away, and the next takes its place; of three none can go', async () => {
    const s = await chosen();
    for (let i = 0; i < 3; i += 1) await s.go('Volgende hoek');
    await s.go('Hoek weghalen');
    expect([s.points(), s.heading(), s.corner(), s.said()]).toEqual([L.filter((_, i) => i !== 3), 'Hoek 4 van 5', [440, 300], 'Hoek 4 weggehaald.']);
    await s.go('Volgende hoek');
    await s.go('Hoek weghalen');
    expect([s.heading(), s.lit()]).toEqual(['Hoek 4 van 4', [4]]);
    await s.go('Hoek weghalen');
    const why = 'Zet minstens drie hoeken die niet op één lijn liggen.';
    await s.go('Hoek weghalen');
    expect([s.points().length, s.heading(), s.said(), s.bar().includes(why), s.onButton()]).toEqual([3, 'Hoek 3 van 3', why, true, 'Hoek weghalen']);
  });

  test('are no more than a shape can have', async () => {
    const points = Array.from({ length: PLAN_LIMITS.corners }, (_, i): PlanPoint => (i < 32 ? [100 + i * 10, 100] : [410 - (i - 32) * 10, 300]));
    const s = await chosen({ shapes: [{ ...SHAPE, shape: { points } }] }, [200, 200]);
    await s.go('Hoek erbij');
    expect([s.points().length, s.heading(), s.said(), s.edits]).toEqual([PLAN_LIMITS.corners, `Hoek 1 van ${PLAN_LIMITS.corners}`, `Een vorm heeft hooguit ${PLAN_LIMITS.corners} hoeken.`, []]);
  });

  test('stay the one that it is about when a new one cannot be kept, because all plans of the house together are full', async () => {
    const others = Array.from({ length: PLAN_LIMITS.plans }, (_, i) => ownSection(`own:${i}`, [], { plan: biggestPlan() }));
    const partial = { shapes: [SHAPE], texts: [] as PlanFloor['texts'], name: 'n' };
    const free = () => PLAN_LIMITS.houseBytes - [...others.map(({ plan }) => plan!), { floors: [aFloor('f-in', partial)] }].reduce((sum, plan) => sum + planBytes(plan, []), 0);
    for (let i = 0; free() > 150; i += 1) partial.texts.push({ id: `x-${i}`, x: 1000, y: 400, text: 'n'.repeat(PLAN_LIMITS.text) });
    partial.name += 'n'.repeat(free());
    const s = await chosen(partial, [350, 150], { others });
    await s.go('Hoek erbij');
    expect([s.points().length, s.edits, s.said(), s.heading(), s.lit()]).toEqual([6, [], 'De plattegronden in huis zijn samen vol (512 kB).', 'Hoek 1 van 6', [1]]);
  });

  test('make a room with rounded corners one with corners of its own, so that it can be an L; a door in a wall that went stays', async () => {
    const door = { id: 'o-1', kind: 'door' as const, x1: 160, y1: 40, x2: 220, y2: 40, hinge: 'start' as const, side: 1 as const };
    const s = await chosen({ rooms: [HALL], doors: [door] });
    // pulled in a field it stays a rectangle
    await s.type('x', '120');
    expect(s.floor().rooms[0]!.shape).toEqual({ x: 120, y: 40, w: 380, h: 320, round: 12 });
    await s.go('Hoek erbij');
    expect([s.floor().rooms[0]!.shape, s.heading()]).toEqual([{ points: [[120, 40], [310, 40], [500, 40], [500, 360], [120, 360]] }, 'Hoek 2 van 5']);
    const { doors } = s.floor();
    expect(doors).toMatchObject([{ id: 'o-1', y1: 40, y2: 40 }]);
    await s.go('Vorige hoek');
    await s.go('Hoek weghalen');
    expect([s.floor().rooms[0]!.shape, s.floor().doors]).toEqual([{ points: [[310, 40], [500, 40], [500, 360], [120, 360]] }, doors]);
  });
});

describe('making the one of the other', () => {
  test('a shape becomes a room with the first name that is free, and that is what is chosen', async () => {
    const s = await chosen({ shapes: [SHAPE], rooms: [{ ...HALL, name: 'Kamer 2', shape: { x: 700, y: 40, w: 100, h: 100 } }, { ...HALL, id: 'r-2', shape: { x: 800, y: 40, w: 100, h: 100 } }] });
    await s.click(s.button('Er een kamer van maken'));
    expect([s.floor().shapes, s.floor().rooms.at(-1)]).toEqual([[], { id: 's-2', name: 'Kamer 3', shape: { points: L } }]);
    expect([s.edits.length, s.chosen(), s.said(), s.heading(), s.focused()]).toEqual([1, ['s-2'], 'Kamer 3 toegevoegd.', 'Hoek 1 van 6', 's-2']);
    const other = await chosen({ shapes: [SHAPE], rooms: [{ ...HALL, name: 'Kamer 2', shape: { x: 700, y: 40, w: 100, h: 100 } }] });
    await other.click(other.button('Er een kamer van maken'));
    expect(other.floor().rooms.at(-1)!.name).toBe('Kamer 3');
  });

  test('a room becomes a shape, and it is said what goes', async () => {
    const s = await chosen({ rooms: [{ ...HALL, tap: { do: 'nothing' } }] });
    expect(renderedText(s.part())).toContain('De naam en wat een tik doet gaan dan weg.');
    await s.click(s.button('Er een gewone vorm van maken'));
    expect([s.floor().rooms, s.floor().shapes]).toEqual([[], [{ id: 'r-1', shape: HALL.shape, line: 'wall', fill: true }]]);
    expect([s.chosen(), s.said(), s.all('mh-text-field').some((field) => (field as ChoiceBase).label === 'Naam')]).toEqual([['r-1'], 'Vorm 1 toegevoegd.', false]);
    expect(renderedText(s.part())).not.toContain('De naam en wat een tik doet');
  });

  test('on a phone the sheet stays open, for the name of the room is asked for in it', async () => {
    const s = await chosen(undefined, undefined, { props: { phone: true } });
    await s.click(s.one('.peek'));
    await s.click(s.button('Er een kamer van maken'));
    expect([s.chosen(), s.one('.peek').getAttribute('aria-expanded'), s.all('mh-text-field').some((field) => (field as ChoiceBase).label === 'Naam')]).toEqual([['s-2'], 'true', true]);
  });

  test('a floor with as many rooms as it can have takes no more, and says so', async () => {
    const rooms = Array.from({ length: PLAN_LIMITS.rooms }, (_, i) => ({ id: `r-${i}`, name: `Kamer ${i}`, shape: { x: i * 20, y: 380, w: 20, h: 20 } }));
    const s = await chosen({ shapes: [SHAPE], rooms });
    await s.click(s.button('Er een kamer van maken'));
    expect([s.edits, s.chosen(), s.said()]).toEqual([[], ['s-2'], `Op één verdieping passen hooguit ${PLAN_LIMITS.rooms} kamers.`]);
  });
});

test('a shape with six corners is made and made better with only the keyboard', async () => {
  const s = await chosen({}, [990, 390]);
  const enter = async (button: HTMLElement) => { button.focus(); button.click(); await s.settled(); };
  await enter(s.button('Vrije vorm')!);
  await s.press('Enter');
  for (const [way, tens] of [['Right', 10], ['Down', 4], ['Left', 6], ['Down', 6], ['Left', 4]] as const) {
    for (let i = 0; i < tens; i += 1) await s.press(`Arrow${way}`, { shiftKey: true });
    await s.press('Enter');
  }
  await s.press('Enter');
  expect([s.points().length, s.focused()]).toEqual([6, 'shape-1']);
  // on the plan itself
  s.all('.corner')[1]!.focus();
  await s.press('ArrowRight', { shiftKey: true });
  await vi.advanceTimersByTimeAsync(1000);
  await s.settled();
  expect(s.points()[1]).toEqual([610, 200]);
  // and in the panel
  await enter(s.button('Volgende hoek')!);
  await s.type('y', '180');
  await enter(s.button('Volgende hoek')!);
  await enter(s.button('Hoek weghalen')!);
  await enter(s.button('Er een kamer van maken')!);
  expect(s.floor().rooms).toEqual([{ id: 'shape-1', name: 'Kamer 1', shape: { points: [[500, 200], [610, 180], [540, 240], [540, 300], [500, 300]] } }]);
});
