// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PLAN_LIMITS, type PlanFloor } from '../../../../src/plan/types';
import type { MhPlanDrawing } from '../../../../src/ui/parts/plan-drawing';
import { deepActiveElement } from '../../../../src/ui/parts/focus-trap';
import { aFloor } from '../../../helpers/plans';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// Words on the plan: a tap puts them down, and then they are typed at once.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const EMPTY = (partial: Partial<PlanFloor> = {}): PlanFloor => aFloor('f-in', { name: 'Binnen', ...partial });
const ALONE: PointerEventInit = { altKey: true };

/** An editor with the tool for words in the hand, taken with the mouse or a finger; or with the keyboard. */
async function writing({ keys = false, ...way }: EditorWay & { keys?: boolean } = {}) {
  const s = await planEditor({ plan: { floors: [EMPTY()] }, tiles: [], ...way });
  const take = async (): Promise<void> => {
    if (!keys) { await s.click(s.button('Tekst')); return; }
    s.button('Tekst')!.focus();
    await s.press('Tab');
    s.button('Tekst')!.click();
    await s.settled();
  };
  await take();
  return {
    ...s, take, texts: () => s.floor().texts, pressed: () => s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim()),
    /** The field that has the keys, with what is selected in it. */
    field: () => { const input = deepActiveElement(); return input instanceof HTMLInputElement ? [input.value, input.selectionStart, input.selectionEnd] : null; },
  };
}

describe('a tap', () => {
  test('puts a word there, that is typed over at once', async () => {
    const s = await writing();
    expect([s.pressed(), s.bar().includes('Tik waar de tekst moet komen.')]).toEqual([['Tekst'], true]);
    await s.tap([313, 147], ALONE);
    expect(s.texts()).toEqual([{ id: 'text-1', x: 313, y: 147, text: 'Tekst' }]);
    expect([s.chosen(), s.pressed(), s.field(), s.edits.length, s.said()]).toEqual([['text-1'], ['Kiezen'], ['Tekst', 0, 5], 1, 'Tekst toegevoegd.']);
  });

  test('on a phone too, where the panel opens for it', async () => {
    const s = await writing({ props: { phone: true } });
    // a browser clicks where a finger was, unless it is told not to: the field would lose the focus to the plan
    const down = s.finger('pointerdown', [313, 147], { pointerType: 'touch' });
    await s.drop([313, 147], { pointerType: 'touch' });
    expect([down.defaultPrevented, s.texts().length, s.field()]).toEqual([true, 1, ['Tekst', 0, 5]]);
  });

  test('goes to the lines, and says where it is while it is still down', async () => {
    const s = await writing({ plan: { floors: [FLOOR()] } });
    s.finger('pointermove', [303, 143], { buttons: 0 });
    await s.settled();
    // the grid, and the middle of the room
    expect([s.bubble()?.startsWith('x 300 · y 140'), s.edits]).toEqual([true, []]);
    expect(s.finger('pointerdown', [303, 143]).defaultPrevented).toBe(false);
    s.finger('pointermove', [363, 243]);
    await s.settled();
    expect(s.bubble()).toContain('x 360 · y 240');
    await s.drop([363, 243]);
    expect([s.texts().at(-1), s.bubble()]).toMatchObject([{ x: 360, y: 240 }, undefined]);
  });

  test('that is let go of beside the floor puts nothing down', async () => {
    const s = await writing();
    s.finger('pointerdown', [500, 380]);
    s.finger('pointermove', [500, 430]);
    await s.drop([500, 430]);
    expect([s.edits, s.pressed(), s.bubble()]).toEqual([[], ['Tekst'], undefined]);
    // and neither does one that something else ended
    s.finger('pointerdown', [500, 200]);
    s.finger('pointercancel', [500, 200]);
    await s.settled();
    expect(s.edits).toEqual([]);
  });

  test('can be one too many: then it is said why, and the tool stays', async () => {
    const texts = Array.from({ length: PLAN_LIMITS.parts }, (_, i) => ({ id: `x-${i}`, x: 0, y: 0, text: 'a' }));
    const s = await writing({ plan: { floors: [EMPTY({ texts })] } });
    await s.tap([500, 200]);
    expect([s.edits, s.pressed()]).toEqual([[], ['Tekst']]);
    expect(s.bar()).toContain('hooguit 200 vormen, meubels, deuren en teksten');
  });
});

describe('with the keyboard', () => {
  test('Enter puts it in the middle, which the bar says, and one more beside it', async () => {
    const s = await writing({ keys: true });
    expect([s.focused(), s.bar().includes('Enter zet de tekst in het midden')]).toEqual(['Tekst', true]);
    // the key that took the tool and is still held does nothing yet
    await s.press('Enter', { repeat: true });
    expect(s.edits).toEqual([]);
    expect((await s.press('Enter')).defaultPrevented).toBe(true);
    expect([s.texts(), s.field()]).toEqual([[{ id: 'text-1', x: 500, y: 200, text: 'Tekst' }], ['Tekst', 0, 5]]);
    await s.take();
    await s.press(' ');
    expect(s.texts()[1]).toMatchObject({ x: 548, y: 200 });
    await s.take();
    expect((await s.press('a')).defaultPrevented).toBe(false);
    await s.press('Escape');
    expect([s.texts().length, s.focused(), s.pressed()]).toEqual([2, 'Tekst', ['Kiezen']]);
  });
});

describe('what it is on the plan', () => {
  test('stays upright when the plan lies on its side, and is never what is touched', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('portrait') || query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await writing({ props: { phone: true }, room: { w: 200, h: 500 } });
    await s.tap([50, 200], ALONE);
    const drawing = s.one<MhPlanDrawing>('.stage > mh-plan-drawing');
    expect(drawing.fit!.turned).toBe(true);
    const label = drawing.shadowRoot!.querySelector<HTMLElement>('.label.text')!;
    expect([s.texts()[0], label.textContent!.trim(), label.style.getPropertyValue('--_x'), label.style.getPropertyValue('--_y')]).toMatchObject([{ x: 400, y: 300 }, 'Tekst', '50px', '200px']);
    // beside what turns, and through it goes every tap
    expect([label.closest('svg, .ground, .whole'), getComputedStyle(label).rotate, getComputedStyle(drawing).pointerEvents]).toEqual([null, '', 'none']);
  });
});
