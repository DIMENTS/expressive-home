// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { boardFromLayout } from '../../../../src/layout/board';
import { ITEM_KINDS, PLAN_LIMITS, type PlanFloor, type PlanItem, type PlanPoint } from '../../../../src/plan/types';
import { PlanModel } from '../../../../src/ui/model/plan-view';
import { MhPlanItems } from '../../../../src/ui/panels/plan-tools/item';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import type { MhPlanDrawing } from '../../../../src/ui/parts/plan-drawing';
import { renderedText } from '../../../helpers/deep';
import { aFloor } from '../../../helpers/plans';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// Furniture and stairs: choosing a piece from the row puts it on the plan, where it is moved, turned and made larger.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NAMES = ['Bed', 'Bank', 'Tafel', 'Stoel', 'Aanrecht', 'Kookplaat', 'Koelkast', 'Wc', 'Douche', 'Bad', 'Bureau', 'Kast', 'Trap'];
const EMPTY = (partial: Partial<PlanFloor> = {}): PlanFloor => aFloor('f-in', { name: 'Binnen', ...partial });
const UP: PlanFloor = aFloor('f-up', { name: 'Boven' });
const middle = ({ x, y, w, h }: PlanItem): PlanPoint => [x + w / 2, y + h / 2];

/** An editor with the furniture shown, taken with the mouse or a finger; or with the keyboard. */
async function choosing({ keys = false, ...way }: EditorWay & { keys?: boolean } = {}) {
  const s = await planEditor({ plan: { floors: [EMPTY(), UP] }, tiles: [], ...way });
  const take = async (): Promise<void> => {
    if (!keys) { await s.click(s.button('Meubel')); return; }
    s.button('Meubel')!.focus();
    await s.press('Enter');
    s.button('Meubel')!.click();
    await s.settled();
  };
  await take();
  const offered = () => s.all('mh-plan-items button');
  const choose = async (name: string): Promise<void> => {
    const button = offered().find((one) => one.textContent!.trim() === name)!;
    if (keys) { button.click(); await s.settled(); } else await s.click(button);
  };
  return {
    ...s, take, offered, choose, items: () => s.floor().items, pressed: () => s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim()),
    /** Takes the tool again for one more. */
    another: async (name: string) => { await take(); await choose(name); },
    input: (label: string) => s.all('mh-text-field').find((field) => (field as unknown as { label: string }).label === label)!.shadowRoot!.querySelector('input')!,
  };
}

describe('the row of furniture', () => {
  test('has all thirteen, each with its own drawing and its name, between the tools and the plan', async () => {
    const s = await choosing();
    expect(s.bar()).toContain('Kies een meubel. Het komt midden in beeld; sleep het naar zijn plek.');
    expect(s.offered().map((button) => button.textContent!.trim())).toEqual(NAMES);
    const row = s.one('mh-plan-items').shadowRoot!.querySelector('[role="toolbar"]')!;
    expect([row.getAttribute('aria-label'), s.offered().map((button) => button.getAttribute('aria-label')).filter(Boolean)]).toEqual(['Een meubel kiezen', []]);
    const drawings = s.offered().map((button) => button.querySelector<MhPlanDrawing>('mh-plan-drawing')!);
    expect(drawings.map(({ mini, floor }) => [mini, floor!.items.map(({ kind, turn }) => [kind, turn])])).toEqual(ITEM_KINDS.map((kind) => [true, [[kind, 0]]]));
    expect(new Set(drawings.map((drawing) => drawing.shadowRoot!.querySelector('.item')!.innerHTML.replace(/<!--.*?-->/g, ''))).size).toBe(13);
    // the drawing is no news for a screen reader, and lies within its box with its lines
    for (const { floor } of drawings) for (const { x, y, w, h } of floor!.items) expect([x > 0, y > 0, x + w < floor!.w, y + h < floor!.h]).toEqual([true, true, true, true]);
    const css = MhPlanItems.styles.map(({ cssText }) => cssText).join('\n');
    expect(css).toMatch(/button \{[^}]*min-height: var\(--target-min\)/);
    // a whole plan has round corners: as small as this they would cut off those of a piece that fills it
    expect(css).toMatch(/\.picture \{[^}]*--plan-radius: 0;/);
  });

  test('is one row for the arrows, and one stop for Tab', async () => {
    const s = await choosing({ keys: true });
    const stops = () => s.offered().flatMap((button) => (button.tabIndex === 0 ? [button.textContent!.trim()] : []));
    expect([s.focused(), stops()]).toEqual(['Bed', ['Bed']]);
    for (const [name, to] of [['ArrowRight', 'Bank'], ['ArrowDown', 'Tafel'], ['ArrowLeft', 'Bank'], ['ArrowUp', 'Bed'], ['ArrowLeft', 'Trap'], ['ArrowRight', 'Bed'], ['End', 'Trap'], ['Home', 'Bed']] as const) {
      expect((await s.press(name)).defaultPrevented).toBe(true);
      expect([name, s.focused(), stops()]).toEqual([name, to, [to]]);
    }
    expect((await s.press('a')).defaultPrevented).toBe(false);
    expect(s.edits).toEqual([]);
  });

  test('does nothing yet for Enter that took the tool and is still held', async () => {
    const s = await choosing({ keys: true });
    // a browser clicks with every Enter that it is not told to leave alone
    expect([(await s.press('Enter', { repeat: true })).defaultPrevented, (await s.press('Enter')).defaultPrevented]).toEqual([true, false]);
    // an arrow that is held goes on
    await s.press('ArrowRight', { repeat: true });
    expect([s.focused(), s.edits]).toEqual(['Bank', []]);
  });

  test('has the keys again when its button is pressed once more', async () => {
    const s = await choosing({ keys: true });
    await s.press('ArrowRight');
    await s.take();
    expect([s.focused(), s.offered().length, s.pressed()]).toEqual(['Bank', 13, ['Meubel']]);
  });

  test('goes with Escape, back to the button of the tool', async () => {
    const s = await choosing({ keys: true });
    await s.press('Escape');
    expect([s.offered(), s.focused(), s.pressed()]).toEqual([[], 'Meubel', ['Kiezen']]);
  });

  test('begins at what was chosen in it last', async () => {
    const s = await choosing();
    await s.choose('Stoel');
    await s.take();
    expect([s.focused(), s.offered().filter((button) => button.tabIndex === 0).length]).toEqual(['Stoel', 1]);
  });

  test('stays there for another floor, and leaves the focus where that was chosen', async () => {
    const s = await choosing();
    const tab = s.button('Boven')!;
    tab.focus();
    await s.click(tab);
    expect([s.offered().length, s.focused()]).toEqual([13, 'Boven']);
    await s.choose('Kast');
    expect(s.stored().plan!.floors.map(({ items }) => items.map(({ kind }) => kind))).toEqual([[], ['cupboard']]);
  });
});

describe('a piece that was chosen', () => {
  test('stands in the middle, chosen, with the focus on the plan', async () => {
    const s = await choosing();
    await s.choose('Bed');
    expect(s.items()).toEqual([{ id: 'item-1', kind: 'bed', x: 380, y: 50, w: 240, h: 300, turn: 0 }]);
    expect([s.chosen(), s.focused(), s.pressed(), s.offered(), s.said()]).toEqual([['item-1'], 'item-1', ['Kiezen'], [], 'Bed toegevoegd.']);
    expect([s.edits.length, s.all('.corner').length]).toEqual([1, 4]);
  });

  test('stands in the middle of what is seen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await choosing();
    await s.click(s.button('Kiezen'));
    for (let i = 0; i < 2; i += 1) await s.click(s.button('Inzoomen'));
    await s.drag([800, 200], [500, 200], { pointerType: 'touch' });
    await s.drop([500, 200], { pointerType: 'touch' });
    const { zoom, dx } = s.one<MhPlanDrawing>('.stage > mh-plan-drawing').sight;
    await s.another('Stoel');
    const seen = (500 - dx) / zoom;
    expect([zoom, seen > 600, Math.abs(middle(s.items()[0]!)[0] - seen) <= 1, middle(s.items()[0]!)[1]]).toEqual([2, true, true, 200]);
  });

  test('stands beside what is on that very place already, also at the edge of the floor', async () => {
    const s = await choosing();
    await s.choose('Bed');
    await s.another('Trap');
    await s.another('Stoel');
    expect(s.items().map(middle)).toEqual([[500, 200], [520, 200], [480, 200]]);
    // stairs as high as the floor have only one place across from each other
    const low = await choosing({ plan: { floors: [EMPTY({ w: 1000, h: 240 })] } });
    await low.choose('Trap');
    await low.another('Trap');
    expect(low.items().map(middle)).toEqual([[500, 120], [520, 120]]);
  });

  test('is as large as what stands there already', async () => {
    const s = await choosing({ plan: { floors: [EMPTY({ items: [{ id: 'i-1', kind: 'bed', x: 0, y: 0, w: 80, h: 100, turn: 0 }] })] } });
    await s.choose('Tafel');
    expect(s.items()[1]).toMatchObject({ w: 80, h: 50 });
  });

  test('can be one too many: then it is said why, and the row stays', async () => {
    const texts = Array.from({ length: PLAN_LIMITS.parts }, (_, i) => ({ id: `x-${i}`, x: 0, y: 0, text: 'a' }));
    const s = await choosing({ plan: { floors: [EMPTY({ texts })] } });
    await s.choose('Bed');
    expect([s.items(), s.edits, s.offered().length]).toEqual([[], [], 13]);
    expect(s.bar()).toContain('hooguit 200 vormen, meubels, deuren en teksten');
  });
});

describe('how it is changed', () => {
  test('its corners and its fields give the same sizes, and never less than 20', async () => {
    const pulled = await choosing();
    await pulled.choose('Bed');
    const pull = async (to: PlanPoint, corner = 2): Promise<void> => {
      const { x, y, w, h } = pulled.items()[0]!;
      const from: PlanPoint = [corner === 0 || corner === 3 ? x : x + w, corner < 2 ? y : y + h];
      pulled.finger('pointerdown', from, { altKey: true }, pulled.all('.corner')[corner]);
      pulled.finger('pointermove', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], { altKey: true });
      pulled.finger('pointermove', to, { altKey: true });
      await pulled.drop(to, { altKey: true });
    };
    await pull([713, 251]);
    expect(pulled.items()[0]).toMatchObject({ x: 380, y: 50, w: 333, h: 201 });

    const typed = await choosing();
    await typed.choose('Bed');
    const type = async (label: string, text: string): Promise<void> => {
      const field = typed.input(label);
      field.focus();
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await typed.settled();
      field.blur();
      await typed.settled();
    };
    await type('Breedte', '333');
    await type('Hoogte', '201');
    expect(typed.items()).toEqual(pulled.items());

    await pull([380, 50]);
    await type('Breedte', '3');
    await type('Hoogte', '0');
    expect([pulled.items(), typed.input('Breedte').value]).toEqual([typed.items(), '20']);
    expect(typed.items()[0]).toMatchObject({ x: 380, y: 50, w: 20, h: 20 });
  });

  test('R turns it a quarter as the button does, and beside a wall it stays on the floor', async () => {
    const beside = { floors: [EMPTY({ items: [{ id: 'i-1', kind: 'counter' as const, x: 0, y: 340, w: 240, h: 60, turn: 0 as const }] })] };
    const turned = async (turn: (s: Awaited<ReturnType<typeof planEditor>>) => Promise<unknown>) => {
      const s = await planEditor({ plan: structuredClone(beside), tiles: [] });
      await s.tap([120, 370]);
      await turn(s);
      return [s.floor().items[0], s.chosen()];
    };
    const byKey = await turned((s) => s.press('R'));
    expect(byKey).toEqual([{ id: 'i-1', kind: 'counter', x: 90, y: 160, w: 60, h: 240, turn: 90 }, ['i-1']]);
    expect(await turned((s) => s.click(s.button('Een kwartslag draaien')))).toEqual(byKey);
  });
});

describe('what it is on the plan', () => {
  test('stairs that lead to a floor are a button there, and without one only a drawing, as all other furniture is', async () => {
    const s = await choosing();
    await s.choose('Bed');
    await s.another('Trap');
    const ways = () => {
      const { ctx } = s.element;
      const section = boardFromLayout(s.element.layout!.dashboards[0]!, { ...s.store.getSnapshot()!, scopes: ['homey'] }, 'nl').left.flatMap((block) => (block.type === 'section' ? [block.section] : []))[0]!;
      return new PlanModel().ways(section, 'f-in', ctx!).map(({ id, to, name }) => [id, to, name]);
    };
    expect(ways()).toEqual([]);
    const lead = s.all('mh-choice-group, mh-radio-list').find((group) => (group as ChoiceBase).label === 'Naar verdieping') as ChoiceBase;
    await s.click([...lead.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === 'Boven'));
    expect([s.items()[1]!.to, ways()]).toEqual(['f-up', [['item-2', 'f-up', 'Naar Boven']]]);
    // nothing in the drawing itself can be touched
    expect(getComputedStyle(s.one('.stage > mh-plan-drawing')).pointerEvents).toBe('none');
  });

  test('it lies under every point: a tap there is for that', async () => {
    const s = await planEditor({ plan: { floors: [FLOOR()] } });
    await s.click(s.button('Meubel'));
    await s.click(s.all('mh-plan-items button').find((one) => one.textContent!.trim() === 'Bad'));
    const { id } = s.floor().items[1]!;
    await s.tap([980, 390]);
    await s.drag([500, 200], [400, 300]);
    await s.drop([400, 300]);
    const order = s.all('.thing').map((thing) => thing.dataset['kind']);
    expect(order.lastIndexOf('item')).toBeLessThan(order.indexOf('point'));
    await s.tap([400, 300]);
    expect([s.chosen(), id]).toEqual([['t-right@0'], 'item-1']);
  });
});
