// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { applyEdit } from '../../../../src/layout/edit';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { renderedText } from '../../../helpers/deep';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// The words of a text that is chosen on the plan, and how large they are.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What a browser does once the focus is where it was on its way to. */
const after = async (s: { settled: () => Promise<void> }): Promise<void> => { await s.settled(); vi.advanceTimersByTime(1); await s.settled(); };
const LABEL = 'Tekst op de plattegrond';
const SIZE = 'Grootte van de tekst';

/** An editor with the word in the garden chosen. */
async function chosen(way: EditorWay = {}) {
  const s = await planEditor(way);
  const before = s.element.layout!;
  await s.tap([820, 200]);
  const labelled = (tag: string, label: string) => s.all(tag).find((part) => (part as ChoiceBase).label === label);
  const input = () => labelled('mh-text-field', LABEL)?.shadowRoot?.querySelector('input') ?? null;
  const size = () => labelled('mh-choice-group', SIZE) as ChoiceBase;
  return {
    ...s, input, size, words: () => s.floor().texts.find(({ id }) => id === 'x-1'), panel: () => s.all('mh-plan-words-part').length > 0,
    type: async (...texts: string[]) => {
      input()!.focus();
      for (const text of texts) { input()!.value = text; input()!.dispatchEvent(new Event('input', { bubbles: true, composed: true })); await s.settled(); }
    },
    pick: (label: string) => s.click([...size().shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === label)),
    /** How the plan is after the last step was taken back. */
    back: () => { const groups = s.edits.map(({ group }) => group); const last = groups.at(-1); let steps = s.edits.length - 1; while (last !== undefined && steps > 0 && groups[steps - 1] === last) steps -= 1;
      return s.edits.slice(0, steps).reduce((layout, { edit }) => applyEdit(layout, edit), before).dashboards[0]!.sections![0]!.plan!.floors[0]!.texts.map(({ text }) => text); },
  };
}

describe('the words', () => {
  test('are in a field, and what is typed there is on the plan at once, as one step back', async () => {
    const s = await chosen();
    expect([s.input()!.value, s.input()!.maxLength]).toEqual(['Tuin', 60]);
    await s.type('K', 'Ke', 'Kelderluik');
    expect([s.words(), s.input()!.value, s.chosen()]).toEqual([{ id: 'x-1', x: 820, y: 200, text: 'Kelderluik' }, 'Kelderluik', ['x-1']]);
    expect([s.edits.length, s.back()]).toEqual([3, ['Tuin']]);
  });

  test('are ordinary letters, whatever they are, and never more than 60', async () => {
    const s = await chosen();
    await s.type('{value} {{x}} <b>');
    expect([s.words()!.text, s.one('.stage > mh-plan-drawing').shadowRoot!.querySelector('.label.text')!.textContent!.trim()]).toEqual(['{value} {{x}} <b>', '{value} {{x}} <b>']);
    await s.type('é'.repeat(70));
    expect([...s.words()!.text]).toHaveLength(60);
  });

  test('stay as they were typed until the field is left', async () => {
    const s = await chosen();
    await s.type('Trap ');
    expect([s.words()!.text, s.input()!.value]).toEqual(['Trap', 'Trap ']);
    s.input()!.blur();
    await s.settled();
    expect(s.input()!.value).toBe('Trap');
  });
});

describe('a field that is empty', () => {
  test('keeps the text for as long as somebody types in it', async () => {
    const s = await chosen();
    await s.type('', '  ');
    expect([s.words()!.text, s.input()!.value, s.edits]).toEqual(['Tuin', '  ', []]);
    await s.type('Kas');
    expect([s.words()!.text, s.back()]).toEqual(['Kas', ['Tuin']]);
  });

  test('takes the text away when it is left, as one step back with what was typed', async () => {
    const s = await chosen();
    await s.type('Tu', 'T', '');
    s.input()!.blur();
    await s.settled();
    expect([s.words(), s.chosen(), s.panel(), s.back()]).toEqual([undefined, [], false, ['Tuin']]);
  });

  test('does so with Enter as well, and the keys go on with what is on the plan', async () => {
    const s = await chosen();
    await s.type('');
    await s.press('Enter');
    await after(s);
    expect([s.words(), s.panel(), s.all('.thing').map((thing) => thing.dataset['id']).includes(s.focused())]).toEqual([undefined, false, true]);
  });

  test('that is left for something else beside it does not lose the keys, and one left for something elsewhere leaves them there', async () => {
    const beside = await chosen();
    await beside.type('');
    beside.size().focus();
    await after(beside);
    expect([beside.panel(), beside.all('.thing').map((thing) => thing.dataset['id']).includes(beside.focused())]).toEqual([false, true]);
    const elsewhere = await chosen();
    await elsewhere.type('');
    elsewhere.button('Kamer')!.focus();
    await after(elsewhere);
    expect([elsewhere.panel(), elsewhere.focused()]).toEqual([false, 'Kamer']);
  });

  test('on a plan with nothing else the keys go back to the tools', async () => {
    const s = await chosen({ plan: { floors: [FLOOR({ rooms: [], shapes: [], items: [], doors: [] })] }, tiles: [] });
    await s.type('');
    await s.press('Enter');
    await after(s);
    expect([s.floor().texts, s.focused()]).toEqual([[], 'Kiezen']);
  });

  test('is still there when another window had the keys for a while', async () => {
    const s = await chosen();
    await s.type('');
    // the field is what the keys come back to, so it was not left
    s.input()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    await s.settled();
    expect([s.words()!.text, s.input()!.value]).toEqual(['Tuin', '']);
  });
});

describe('a field that is empty and goes with its panel, which not every browser tells it,', () => {
  const FINGER: PointerEventInit = { pointerType: 'touch' };
  const TWO = { floors: [FLOOR({ texts: [{ id: 'x-1', x: 820, y: 200, text: 'Tuin' }, { id: 'x-2', x: 820, y: 320, text: 'Pad' }] })] };
  const emptied = async (way: EditorWay = {}) => {
    const s = await chosen(way);
    await s.type('Tu', 'T', '');
    return { ...s, texts: () => s.floor().texts.map(({ id }) => id) };
  };

  test('takes the text away for a tap beside everything, as one step back with what was typed', async () => {
    const s = await emptied();
    await s.tap([980, 390], FINGER);
    expect([s.words(), s.chosen(), s.panel(), s.edits.length, s.back()]).toEqual([undefined, [], false, 3, ['Tuin']]);
  });

  test('takes it away for another one that a finger drags, which goes where that lets go of it', async () => {
    const s = await emptied({ plan: TWO });
    await s.drag([820, 320], [620, 300], { ...FINGER, altKey: true });
    expect([s.texts(), s.chosen(), s.input()!.value]).toEqual([['x-2'], ['x-2'], 'Pad']);
    await s.drop([620, 300], { ...FINGER, altKey: true });
    expect(s.floor().texts).toEqual([{ id: 'x-2', x: 620, y: 300, text: 'Pad' }]);
    // what is typed from then on is for that one
    await s.type('');
    expect(s.texts()).toEqual(['x-2']);
  });

  test('stays for a finger that only slides the page', async () => {
    const s = await emptied();
    s.finger('pointerdown', [980, 390], FINGER);
    s.finger('pointercancel', [980, 390], FINGER);
    await s.settled();
    expect([s.words()!.text, s.input()!.value]).toEqual(['T', '']);
  });

  test('takes nothing else with it: not a room that was just drawn, and not what is on another floor', async () => {
    const s = await emptied();
    await s.click(s.button('Kamer'));
    await s.drag([720, 60], [900, 180], { ...FINGER, altKey: true });
    await s.drop([900, 180], { ...FINGER, altKey: true });
    expect([s.texts(), s.floor().rooms.length, s.chosen()]).toEqual([[], 3, [s.floor().rooms[2]!.id]]);
    const above = await emptied({ plan: { floors: [FLOOR(), FLOOR({ id: 'f-up', name: 'Boven' })] } });
    await above.click(above.button('Boven'));
    expect(above.stored().plan!.floors.map(({ texts }) => texts.length)).toEqual([0, 1]);
  });

  test('takes the text away for the ground, for another tool, and on a phone for its panel that is folded', async () => {
    for (const name of ['Ondergrond', 'Meubel']) {
      const s = await emptied();
      await s.click(s.button(name));
      expect([name, s.texts()]).toEqual([name, []]);
    }
    const phone = async () => { const s = await planEditor({ props: { phone: true } }); await s.tap([820, 200], FINGER); return s; };
    for (const fold of [(s: Awaited<ReturnType<typeof phone>>) => s.tap([820, 200], FINGER), (s: Awaited<ReturnType<typeof phone>>) => s.click(s.one('.peek'))]) {
      const s = await phone();
      await s.tap([820, 200], FINGER);
      const input = s.all('mh-text-field').find((field) => (field as unknown as { label: string }).label === LABEL)!.shadowRoot!.querySelector('input')!;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await s.settled();
      expect(s.floor().texts).toHaveLength(1);
      await fold(s);
      expect([s.floor().texts, s.chosen()]).toEqual([[], []]);
    }
  });

  test('takes it away before the plan is ready or a step is taken back, and when the editor or the page goes', async () => {
    const ready = await emptied();
    await ready.click(ready.button('Klaar'));
    expect([ready.happened.slice(-2), ready.texts()]).toEqual([['plan-edit', 'plan-done'], []]);
    const back = await emptied();
    await back.click(back.button('Ongedaan maken'));
    expect([back.happened.slice(-2), back.edits.length, back.back()]).toEqual([['plan-edit', 'plan-undo'], 3, ['Tuin']]);
    const closed = await emptied();
    closed.element.remove();
    expect(closed.texts()).toEqual([]);
    const page = await emptied();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    // somebody can come back to it
    expect(page.texts()).toEqual(['x-1']);
    window.dispatchEvent(new Event('pagehide'));
    expect(page.texts()).toEqual([]);
  });
});

describe('how large they are', () => {
  test('is one of three', async () => {
    const s = await chosen();
    const now = () => s.size().options.find(({ id }) => id === s.size().value)?.label;
    expect([s.size().options.map(({ label }) => label), now()]).toEqual([['Klein', 'Gewoon', 'Groot'], 'Gewoon']);
    await s.pick('Groot');
    expect([s.words(), now()]).toMatchObject([{ size: 'large' }, 'Groot']);
    await s.pick('Klein');
    expect(s.words()).toMatchObject({ size: 'small' });
    expect(s.one('.stage > mh-plan-drawing').shadowRoot!.querySelector('.label.text .plate')!.classList.contains('small')).toBe(true);
    // what is as it was without a choice is not kept
    await s.pick('Gewoon');
    expect([s.words(), s.edits.map(({ group }) => group)]).toEqual([{ id: 'x-1', x: 820, y: 200, text: 'Tuin' }, [undefined, undefined, undefined]]);
  });
});
