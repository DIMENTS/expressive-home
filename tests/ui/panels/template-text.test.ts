// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { TEMPLATE_LIMITS } from '../../../src/templates/types';
import '../../../src/ui/panels/template-text';
import type { MhTemplateText } from '../../../src/ui/panels/template-text';
import { editing, type Editing } from '../../helpers/editing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record } from '../../helpers/mount';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';
import '../../helpers/shadow-focus';

type View = MhTemplateText & { updateComplete: Promise<unknown> };
interface Shown extends Editing { view: View; area: HTMLTextAreaElement }

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = ({ view }: Shown, selector: string): HTMLElement[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>(selector)];

async function show(text: string, { tiles = 0, files, ...options }: Parameters<typeof editing>[1] & { tiles?: number; files?: Editing['ctx']['files'] } = {}): Promise<Shown> {
  const edited = editing(text, options);
  const ctx = files ? { ...edited.ctx, files } : edited.ctx;
  const view = await mount<View>('mh-template-text', { ...edited, ctx, tiles });
  return { ...edited, ctx, view, area: inside<HTMLTextAreaElement>(view, 'textarea') };
}

/** The next picture of the screen has been drawn. */
const drawn = async ({ view }: Pick<Shown, 'view'>): Promise<void> => { await new Promise((done) => { requestAnimationFrame(done); }); await view.updateComplete; };
/** Puts a text in the field as typing it would, with the caret at the bar in it. */
function enter({ area }: Shown, marked: string): void {
  const caret = marked.indexOf('|');
  area.value = marked.replace('|', '');
  area.setSelectionRange(caret, caret);
  area.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}
const type = async (shown: Shown, marked: string): Promise<void> => { enter(shown, marked); await drawn(shown); };
/** What stands in the field, with a bar where the caret is. */
const marked = ({ area }: Shown): string => `${area.value.slice(0, area.selectionEnd)}|${area.value.slice(area.selectionEnd)}`;
const options = (shown: Shown): string[] => all(shown, '[role="option"] code, [role="option"] .what > span:only-child').map(words);
const list = (shown: Shown): HTMLElement | undefined => all(shown, '[role="listbox"]')[0];
const problems = (shown: Shown): string[] => all(shown, '.problems li .said').map(words);
const buttonIn = (element: Element, name: string): HTMLElement | undefined => [...element.querySelectorAll<HTMLElement>('button')].find((one) => words(one) === name);
const button = (shown: Shown, name: string): HTMLElement => {
  const found = all(shown, 'button').find((one) => words(one).startsWith(name));
  if (!found) throw new Error(`no ${name} among ${all(shown, 'button').map(words).join(', ')}`);
  return found;
};

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.restoreAllMocks(); });

const WRONG = '<template name="A" for="light">\n  <face size="small">\n    <value size="xl">\n  </face>\n</template>';
const LACKS = '<template name="A" for="light">\n  <face size="small">\n    <text when="levl > 25">Warm</text>\n  </face>\n</template>';

describe('the field', () => {
  test('is one to type in, with the name of the template', async () => {
    const shown = await show(ROUND_DIMMER);
    expect([shown.area.tagName, shown.area.getAttribute('aria-label'), shown.area.value, shown.area.getAttribute('wrap')]).toEqual(['TEXTAREA', 'De tekst van Ronde dimmer', ROUND_DIMMER, 'off']);
    expect([shown.area.getAttribute('spellcheck'), shown.area.getAttribute('autocapitalize'), shown.area.getAttribute('aria-invalid')]).toEqual(['false', 'off', 'false']);
    const english = await show(ROUND_DIMMER, { translate: createTranslate('en') });
    expect(english.area.getAttribute('aria-label')).toBe('The text of Ronde dimmer');
  });

  test('has the same text behind it in colours, which is not read out', async () => {
    const text = inFace('<!-- een -->\n\n  <text size="s">{if active}aan{end} &amp; uit</text>\n\n');
    const shown = await show(text);
    const layer = inside(shown.view, '.layer');
    expect([layer.getAttribute('aria-hidden'), layer.textContent]).toEqual(['true', text]);
    const of = (kind: string): string[] => all(shown, `.layer .${kind}`).map((one) => one.textContent!);
    expect([of('comment'), of('value'), of('tag').slice(0, 3), of('prop')]).toEqual([['<!-- een -->'], ['{if active}', '{end}'], ['<template', '>', '<face'], ['name', 'for', 'size', 'size']]);
    await type(shown, `${text.replace('uit', 'weg')}|`);
    expect(inside(shown.view, '.layer').textContent).toBe(shown.area.value);
  });

  test('has the number of every line beside it, which is not read out either', async () => {
    const shown = await show(WRONG);
    const numbers = inside(shown.view, '.numbers');
    expect([numbers.getAttribute('aria-hidden'), all(shown, '.numbers > *').map(words), all(shown, '.layer .line')]).toMatchObject(['true', ['1', '2', '3', '4', '5'], { length: 5 }]);
    expect(all(shown, '.numbers .error').map(words)).toEqual(['3']);
    expect(all(shown, '.layer .line').findIndex((line) => line.classList.contains('error'))).toBe(2);
  });

  test('takes what lies behind it along when it scrolls', async () => {
    const shown = await show(ROUND_DIMMER);
    shown.area.scrollTop = 40;
    shown.area.scrollLeft = 12;
    shown.area.dispatchEvent(new Event('scroll'));
    const box = inside(shown.view, '.code');
    expect([box.style.getPropertyValue('--_x'), box.style.getPropertyValue('--_y')]).toEqual(['-12px', '-40px']);
  });

  test('changes the template, once for every picture that is drawn', async () => {
    const shown = await show(ROUND_DIMMER);
    const told = vi.fn();
    shown.editor.subscribe(told);
    const bubbled = record(document.body, 'input');
    let text = shown.area.value;
    for (const letter of 'Avond') { text = text.replace(' dimmer', `${letter} dimmer`); enter(shown, `${text}|`); }
    expect(told).not.toHaveBeenCalled();
    await drawn(shown);
    expect([told.mock.calls.length, shown.editor.draft().read.template?.name, bubbled]).toEqual([1, 'RondeAvond dimmer', []]);
    expect(shown.area.value).toBe(text);
  });

  test('keeps what was typed when it is left before that', async () => {
    const shown = await show(inFace('<name/>'));
    enter(shown, `${inFace('<state/>')}|`);
    shown.area.dispatchEvent(new Event('blur'));
    expect(shown.editor.draft().text).toBe(inFace('<state/>'));
    enter(shown, `${inFace('<icon/>')}|`);
    shown.view.remove();
    expect(shown.editor.draft().text).toBe(inFace('<icon/>'));
  });

  test('does not lose a letter when something else is drawn in between', async () => {
    const shown = await show(inFace('<name/>'));
    enter(shown, `${inFace('<state/>')}|`);
    shown.view.tiles = 3;
    await shown.view.updateComplete;
    expect(shown.area.value).toBe(inFace('<state/>'));
  });

  test('takes over what is changed elsewhere, with the caret where that is', async () => {
    const shown = await show(inFace('<name/><state/>'));
    shown.area.focus();
    shown.area.setSelectionRange(0, 0);
    shown.editor.type(inFace('<name/><icon/><state/>'));
    await shown.view.updateComplete;
    expect(marked(shown)).toBe(inFace('<name/><icon/><|state/>'));
  });
});

describe('undoing', () => {
  test('goes in steps of what was typed without resting, with the keys for it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const shown = await show(inFace('<name/>'));
    const { area, editor } = shown;
    area.focus();
    await type(shown, `${inFace('<name/>')}\n|`);
    await type(shown, `${inFace('<name/>')}\n\n|`);
    vi.advanceTimersByTime(1000);
    await type(shown, `${inFace('<name/>')}\n\n\n|`);
    const back = key(area, 'z', { ctrlKey: true });
    await shown.view.updateComplete;
    expect([back.defaultPrevented, area.value]).toEqual([true, `${inFace('<name/>')}\n\n`]);
    key(area, 'z', { metaKey: true });
    await shown.view.updateComplete;
    expect([area.value, editor.draft().canUndo]).toEqual([inFace('<name/>'), false]);
    key(area, 'Z', { metaKey: true, shiftKey: true });
    key(area, 'y', { ctrlKey: true });
    await shown.view.updateComplete;
    expect([area.value, editor.draft().canRedo]).toEqual([`${inFace('<name/>')}\n\n\n`, false]);
  });

  test('goes along when a tablet asks for it in its own way', async () => {
    const shown = await show(inFace('<name/>'));
    await type(shown, `${inFace('<state/>')}|`);
    const ask = new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true });
    shown.area.dispatchEvent(ask);
    await shown.view.updateComplete;
    expect([ask.defaultPrevented, shown.area.value]).toEqual([true, inFace('<name/>')]);
  });
});

describe('what is wrong', () => {
  test('is a list, with its line and in words how bad it is', async () => {
    const shown = await show(WRONG);
    const found = inside(shown.view, '.problems ul');
    expect(found.getAttribute('aria-label')).toBe('Fouten en waarschuwingen');
    expect(problems(shown)).toEqual([expect.stringMatching(/^Fout Regel 3: <value>/)]);
    expect(all(shown, '.problems li mh-icon').map((one) => one.getAttribute('name'))).toEqual(['error']);
    expect([shown.area.getAttribute('aria-invalid'), all(shown, '.layer .error .under').map((one) => one.textContent).join('')]).toEqual(['true', '<value size="xl">']);
    const lacks = await show(LACKS);
    expect(problems(lacks)).toEqual([expect.stringMatching(/^Let op Regel 3: levl heeft /)]);
    expect([all(lacks, '.problems li mh-icon').map((one) => one.getAttribute('name')), lacks.area.getAttribute('aria-invalid')]).toEqual([['warning'], 'false']);
    expect(all(lacks, '.layer .warning .under').map((one) => one.textContent).join('')).toBe('levl');
  });

  test('is nothing when it is right', async () => {
    const shown = await show(ROUND_DIMMER);
    expect([problems(shown), words(inside(shown.view, '.problems'))]).toEqual([[], 'Geen fouten.']);
  });

  test('takes you to where it stands', async () => {
    const shown = await show(LACKS);
    button(shown, 'Ga naar regel 3').click();
    await shown.view.updateComplete;
    expect([shown.view.shadowRoot!.activeElement, marked(shown)]).toEqual([shown.area, LACKS.replace('levl', '|levl')]);
  });

  test('is put right where that is sure, as one step to undo', async () => {
    const shown = await show(LACKS);
    expect(buttonIn(inside(shown.view, '.problems'), 'Verbeteren')).toBeUndefined();
    button(shown, 'Vervangen').click();
    await shown.view.updateComplete;
    expect([shown.area.value, problems(shown)]).toEqual([LACKS.replace('levl', 'level'), []]);
    expect(shown.view.shadowRoot!.activeElement).toBe(inside(shown.view, '.problems [tabindex]'));
    shown.editor.undo();
    await shown.view.updateComplete;
    expect([shown.area.value, problems(shown).length, shown.editor.draft().canUndo]).toEqual([LACKS, 1, false]);
    const sign = await show(inFace('<text>1 < 2</text>'));
    button(sign, 'Verbeteren').click();
    await sign.view.updateComplete;
    expect([sign.area.value, problems(sign)]).toEqual([inFace('<text>1 &lt; 2</text>'), []]);
    const none = await show(inFace('<row gap="xyz"><name/></row>'));
    expect([problems(none).length, buttonIn(inside(none.view, '.problems'), 'Verbeteren'), buttonIn(inside(none.view, '.problems'), 'Vervangen')]).toEqual([1, undefined, undefined]);
  });

  test('waits until somebody rests for a second, and what is known goes along with what is typed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const shown = await show(LACKS);
    await type(shown, `\n\n|${LACKS}`);
    expect(problems(shown)).toEqual([expect.stringMatching(/^Let op Regel 5: /)]);
    await type(shown, `\n\n|${LACKS.replace('Warm', 'Warm <')}`);
    vi.advanceTimersByTime(900);
    await type(shown, `\n\n|${LACKS.replace('Warm', 'Warm < ')}`);
    vi.advanceTimersByTime(900);
    await shown.view.updateComplete;
    expect([problems(shown).length, all(shown, '.layer .under').map((one) => one.textContent).join('')]).toEqual([1, 'levl']);
    // putting it right goes by where it is now
    button(shown, 'Vervangen').click();
    await shown.view.updateComplete;
    expect(shown.area.value).toBe(`\n\n${LACKS.replace('Warm', 'Warm < ').replace('levl', 'level')}`);
    expect(problems(shown)).toEqual([expect.stringMatching(/^Fout Regel 5: /)]);
    await type(shown, `|${LACKS}`);
    vi.advanceTimersByTime(1000);
    await shown.view.updateComplete;
    expect(problems(shown)).toEqual([expect.stringMatching(/^Let op Regel 3: /)]);
    // what is typed in itself is no longer what was meant
    await type(shown, LACKS.replace('levl', 'leve|l'));
    expect(problems(shown)).toEqual([]);
  });

  test('makes the tiles the plain ones, and says how many', async () => {
    const shown = await show(WRONG, { tiles: 6 });
    const status = (): string => words(inside(shown.view, '.plain'));
    expect([status(), inside(shown.view, '.plain').getAttribute('role')]).toEqual(['De 6 tegels op het dashboard tonen nu ook de gewone tegel. Bewaar je zo, dan blijft dat tot de fout weg is. Er gaat niets kapot.', 'status']);
    shown.view.tiles = 1;
    await shown.view.updateComplete;
    expect(status()).toMatch(/^De tegel op het dashboard toont nu ook de gewone tegel\./);
    shown.view.tiles = 0;
    await shown.view.updateComplete;
    expect(status()).toBe('');
    const lacks = await show(LACKS, { tiles: 6 });
    expect(words(inside(lacks.view, '.plain'))).toBe('');
  });

  test('is only that of the text when there is no device to show it on', async () => {
    const shown = await show(LACKS);
    shown.view.device = null;
    await shown.view.updateComplete;
    expect(problems(shown)).toEqual([]);
  });
});

describe('filling in', () => {
  test('begins by itself with a sign for it', async () => {
    const shown = await show(inFace('<name/>'));
    await type(shown, inFace('<|'));
    expect(options(shown).slice(0, 3)).toEqual(['<stack>', '<row>', '<grid>']);
    await type(shown, inFace('<text>{|</text>'));
    expect(options(shown)).toContain('name}');
    await type(shown, inFace('<text>{dim:|</text>'));
    expect(options(shown).length).toBeGreaterThan(1);
    const slot = await show(inFace('<name/>'), { slots: { buiten: { deviceId: 'garden' } } });
    await type(slot, inFace('<text>{buiten.|</text>'));
    expect(options(slot).length).toBeGreaterThan(1);
    await type(slot, inFace('<text>gewoon |</text>'));
    expect([options(slot), slot.area.getAttribute('aria-expanded')]).toEqual([[], 'false']);
  });

  test('is there for who asks: with the button and with Alt and the arrow, not with Ctrl and space', async () => {
    const shown = await show(inFace('\n'));
    shown.area.focus();
    const at = inFace('|').indexOf('|');
    shown.area.setSelectionRange(at, at);
    expect(key(shown.area, ' ', { ctrlKey: true }).defaultPrevented).toBe(false);
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
    expect(key(shown.area, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
    await shown.view.updateComplete;
    expect([list(shown)!.getAttribute('aria-label'), options(shown)[0]]).toEqual(['Blokken', '<stack>']);
    key(shown.area, 'Escape');
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
    button(shown, 'Aanvullen').click();
    await shown.view.updateComplete;
    expect([options(shown)[0], shown.view.shadowRoot!.activeElement]).toEqual(['<stack>', shown.area]);
  });

  test('has the arrow keys, Enter and Tab, and Escape, which goes no further', async () => {
    const shown = await show(inFace('<name/>'));
    shown.area.focus();
    const active = (): string => words(all(shown, '[aria-selected="true"] code')[0]);
    const keys = record(document.body, 'keydown');
    await type(shown, inFace('<|'));
    expect([active(), shown.area.getAttribute('aria-activedescendant'), shown.area.getAttribute('aria-controls')]).toEqual(['<stack>', 'option-0', 'list']);
    key(shown.area, 'ArrowUp');
    await shown.view.updateComplete;
    expect(shown.area.getAttribute('aria-activedescendant')).toBe(`option-${options(shown).length - 1}`);
    key(shown.area, 'ArrowDown');
    key(shown.area, 'ArrowDown');
    await shown.view.updateComplete;
    expect(active()).toBe('<row>');
    expect(key(shown.area, 'Enter').defaultPrevented).toBe(true);
    await shown.view.updateComplete;
    expect([marked(shown), list(shown), shown.editor.draft().text]).toEqual([inFace('<row>|</row>'), undefined, inFace('<row></row>')]);
    await type(shown, inFace('<row><na|</row>'));
    expect(key(shown.area, 'Tab').defaultPrevented).toBe(true);
    await shown.view.updateComplete;
    expect(marked(shown)).toBe(inFace('<row><name/>|</row>'));
    // without a list it is an ordinary key, which leaves the field
    expect(key(shown.area, 'Tab').defaultPrevented).toBe(false);
    expect(key(shown.area, 'Enter').defaultPrevented).toBe(false);
    const before = keys.length;
    await type(shown, inFace('<|'));
    key(shown.area, 'Escape');
    await shown.view.updateComplete;
    expect([list(shown), keys.length]).toEqual([undefined, before]);
    // it was closed, so it stays away while the same is typed
    await type(shown, inFace('<n|'));
    expect(list(shown)).toBeUndefined();
    await type(shown, inFace('<name/><|'));
    expect(list(shown)).toBeDefined();
    key(shown.area, 'Tab', { shiftKey: true });
    await shown.view.updateComplete;
    expect([list(shown), marked(shown)]).toEqual([undefined, inFace('<name/><|')]);
  });

  test('goes by what was just typed, also when that is not drawn yet', async () => {
    const shown = await show(inFace('<name/>'));
    await type(shown, inFace('<|'));
    enter(shown, inFace('<sta|'));
    key(shown.area, 'ArrowDown');
    key(shown.area, 'Enter');
    await shown.view.updateComplete;
    expect(marked(shown)).toBe(inFace('<state/>|'));
  });

  test('goes on where there is more to say', async () => {
    const shown = await show(inFace('<name />').replace('<name />', '<name si|/>').replace('|', ''));
    shown.area.focus();
    await type(shown, inFace('<name si|/>'));
    key(shown.area, 'Enter');
    await shown.view.updateComplete;
    expect([marked(shown), options(shown)]).toEqual([inFace('<name size="|"/>'), ['s', 'm', 'l', 'xl']]);
    key(shown.area, 'Enter');
    await shown.view.updateComplete;
    expect([marked(shown), list(shown)]).toEqual([inFace('<name size="s"|/>'), undefined]);
  });

  test('is one step to undo by itself', async () => {
    const shown = await show(inFace('<name/>'));
    await type(shown, inFace('<sta|'));
    key(shown.area, 'Enter');
    shown.editor.undo();
    expect(shown.editor.draft().text).toBe(inFace('<sta'));
  });

  test('knows the photos of the house', async () => {
    const shown = await show(inFace('<image src=""/>'), { files: filesContext(fakeFiles([{ name: 'avondmeer' }, { name: 'ster', kind: 'icon' }])) });
    await type(shown, inFace('<image src="|"/>'));
    expect(options(shown)).toEqual(['asset:avondmeer']);
  });

  test('does not offer a file that may not lie on a tile', async () => {
    const shown = await show(inFace('<image src=""/>'), { files: filesContext(fakeFiles([{ name: 'rood', noTile: true }, { name: 'avondmeer' }])) });
    await type(shown, inFace('<image src="|"/>'));
    expect(options(shown)).toEqual(['asset:avondmeer']);
  });

  test('begins a value and a block with a button, for who does not have those signs at hand', async () => {
    const shown = await show(inFace('<text></text>'));
    shown.area.focus();
    const at = inFace('<text>|</text>').indexOf('|');
    shown.area.setSelectionRange(at, at);
    button(shown, '{ voor een waarde').click();
    await shown.view.updateComplete;
    expect([marked(shown), options(shown).length > 1]).toEqual([inFace('<text>{|</text>'), true]);
    await type(shown, inFace('|'));
    button(shown, '< voor een blok').click();
    await shown.view.updateComplete;
    expect([marked(shown), options(shown)[0]]).toEqual([inFace('<|'), '<stack>']);
  });

  test('closes when the field is left, and is not there without a tile to know things from', async () => {
    const shown = await show(inFace('<name/>'));
    await type(shown, inFace('<|'));
    shown.area.dispatchEvent(new Event('blur'));
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
    shown.view.scope = null;
    await type(shown, inFace('<n|'));
    expect([list(shown), all(shown, '.tools button')]).toEqual([undefined, []]);
  });
});

describe('a device that has to come from the house', () => {
  const pick = async (shown: Shown): Promise<void> => {
    all(shown, '[role="option"]').find((one) => words(one) === 'Apparaat kiezen…')!.click();
    await shown.view.updateComplete;
  };
  const own = (text: string): string => `<template name="A" for="light">\n  <face size="small">\n    ${text}\n  </face>\n</template>`;

  test('is asked for by the template, under a name that comes where the caret is', async () => {
    const shown = await show(own('<text></text>'));
    await type(shown, own('<text>{|</text>'));
    await pick(shown);
    const [begin, rest] = own('<text>{apparaat}|</text>').split('\n  <face') as [string, string];
    expect(marked(shown)).toBe(`${begin}\n  <slot name="apparaat" label="Apparaat"/>\n  <face${rest}`);
    expect(shown.editor.draft().read.problems).toEqual([]);
    await type(shown, marked(shown).replace('|', ' {|'));
    await pick(shown);
    expect(marked(shown)).toContain('  <slot name="apparaat" label="Apparaat"/>\n  <slot name="apparaat2" label="Apparaat"/>\n  <face');
    expect(marked(shown)).toContain('{apparaat} {apparaat2}|</text>');
    shown.editor.undo();
    expect(shown.editor.draft().text).toContain('{apparaat} {<');
  });

  test('stands without braces in a condition', async () => {
    const shown = await show(own('<text>a</text>'));
    await type(shown, own('<text when="|">a</text>'));
    await pick(shown);
    expect(marked(shown)).toContain('<text when="apparaat|">a</text>');
    expect(shown.editor.draft().read.template?.slots.map(({ name }) => name)).toEqual(['apparaat']);
    await type(shown, own('<text>{if |}a{end}</text>'));
    await pick(shown);
    expect(marked(shown)).toContain('{if apparaat |}a{end}');
  });

  test('stands without braces in a condition whose end is still to be typed', async () => {
    for (const [typed, taken] of [
      ['when="|>a', 'when="apparaat|>a'], ['when="active and |>a', 'when="active and apparaat|>a'], ['when="level > 20 and |>a', 'when="level > 20 and apparaat|>a'], ["when='active and |>a", "when='active and apparaat|>a"],
    ] as const) {
      const shown = await show(own('<text>a</text>'));
      await type(shown, own(`<text ${typed}</text>`));
      await pick(shown);
      expect(marked(shown)).toContain(`<text ${taken}</text>`);
      shown.view.remove();
    }
  });

  test('comes behind the last one that is there, also when that stands behind the faces', async () => {
    const behind = (text: string): string => own(text).replace('</template>', '  <slot name="buiten" label="Ter vergelijking" optional="true"/>\n</template>');
    for (const [typed, taken] of [
      ['<text>Buiten is het {|</text>', '<text>Buiten is het {apparaat}|</text>'], ['<text when="|">a</text>', '<text when="apparaat|">a</text>'], ['<text when="active and |">a</text>', '<text when="active and apparaat|">a</text>'],
    ] as const) {
      const shown = await show(behind('<text>a</text>'));
      await type(shown, behind(typed));
      await pick(shown);
      expect(marked(shown)).toBe(behind(taken).replace('</template>', '  <slot name="apparaat" label="Apparaat"/>\n</template>'));
      expect(shown.editor.draft().read.problems).toEqual([]);
      shown.view.remove();
    }
  });

  test('is not to choose when there are as many as there can be', async () => {
    const slots = Array.from({ length: TEMPLATE_LIMITS.slots }, (_, at) => `<slot name="s${at}" label="S"/>`).join('');
    const shown = await show(inFace('<text></text>', { before: slots }));
    await type(shown, inFace('<text>{|</text>', { before: slots }));
    expect(all(shown, '[role="option"]').map(words)).not.toContain('Apparaat kiezen…');
    expect(options(shown).length).toBeGreaterThan(1);
  });
});

describe('a text of sixteen kilobytes', () => {
  test('is looked over once for every picture, and what is wrong with it when somebody rests', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const line = '    <text size="s" when="dim > 10">Nu {dim} van honderd</text>\n';
    const long = `<template name="Lang" for="light">\n  <face size="small">\n${line.repeat(Math.floor((TEMPLATE_LIMITS.textBytes - 200) / line.length))}  </face>\n</template>`;
    const shown = await show(inFace('<name/>'));
    const told = vi.fn();
    shown.editor.subscribe(told);
    for (let i = 0; i < 40; i += 1) enter(shown, `${long}${'\n'.repeat(i)}|`);
    expect(told).toHaveBeenCalledTimes(0);
    await drawn(shown);
    expect([told.mock.calls.length, inside(shown.view, '.layer').textContent === shown.area.value, problems(shown)]).toEqual([1, true, []]);
    vi.advanceTimersByTime(1000);
    await shown.view.updateComplete;
    expect([told.mock.calls.length, problems(shown).length]).toEqual([1, 1]);
  });
});
