// @vitest-environment happy-dom
import type { CSSResult } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { legibility, type Pair } from '../../../src/theme/legible';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import '../../../src/ui/parts/code-area';
import type { MhCodeArea } from '../../../src/ui/parts/code-area';
import { inside, key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';

type View = MhCodeArea & { updateComplete: Promise<unknown> };
interface Shown { view: View; area: HTMLTextAreaElement; changes: { value: string }[] }

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = ({ view }: Shown, selector: string): HTMLElement[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const drawn = (shown: Shown): string => all(shown, '.line').map((line) => line.textContent).join('');
const numbers = (shown: Shown): number[] => all(shown, '.numbers .nr').map((one) => Number(words(one)));

/** A code in the field, with the caret at the bar in it, or what is between two of them chosen. */
async function show(marked: string, props: Partial<MhCodeArea> = {}): Promise<Shown> {
  const view = await mount<View>('mh-code-area', { value: marked.replaceAll('|', ''), kind: 'js', label: 'De code: JS', ...props });
  const shown = { view, area: inside<HTMLTextAreaElement>(view, 'textarea'), changes: record<{ value: string }>(view, 'change') };
  shown.area.focus();
  choose(shown, marked);
  return shown;
}
function choose({ area }: Shown, marked: string): void {
  const from = marked.indexOf('|');
  const to = marked.lastIndexOf('|');
  if (from >= 0) area.setSelectionRange(from, to > from ? to - 1 : from);
}
/** What stands in the field, with a bar where the caret is, or two around what is chosen. */
function now({ area }: Shown): string {
  const { value, selectionStart: from, selectionEnd: to } = area;
  return `${value.slice(0, from)}|${from === to ? '' : `${value.slice(from, to)}|`}${value.slice(to)}`;
}
/** Puts a text in the field as typing it would. */
async function type(shown: Shown, marked: string, init: InputEventInit = {}): Promise<void> {
  shown.area.value = marked.replaceAll('|', '');
  choose(shown, marked.includes('|') ? marked : `${marked}|`);
  shown.area.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, ...init }));
  await shown.view.updateComplete;
}
async function press(shown: Shown, name: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const event = key(shown.area, name, init);
  await shown.view.updateComplete;
  return event;
}
const rest = async ({ view }: Shown): Promise<void> => { vi.advanceTimersByTime(150); await view.updateComplete; };
const list = (shown: Shown): HTMLElement | undefined => all(shown, '[role="listbox"]')[0];
const options = (shown: Shown): string[] => all(shown, '[role="option"] code').map(words);
const chosen = (shown: Shown): string => words(all(shown, '[role="option"][aria-selected="true"]')[0]);

/** The field is so high, and a line in it 20. */
function laidOut(height = 200): void {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('line') ? 20 : 0; });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'TEXTAREA' ? height : 0; });
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); Reflect.deleteProperty(document, 'execCommand'); });

describe('the field', () => {
  test('is an ordinary text area with a name, in which nothing is put right by itself', async () => {
    const { area } = await show('let a;');
    expect(area.tagName).toBe('TEXTAREA');
    expect(['aria-label', 'autocapitalize', 'autocorrect', 'spellcheck', 'autocomplete', 'wrap'].map((name) => area.getAttribute(name))).toEqual(['De code: JS', 'off', 'off', 'false', 'off', 'off']);
    expect(area.value).toBe('let a;');
  });

  test('has the same text behind it in colours, with the number of every line beside it; neither is read out', async () => {
    const code = "// een\nconst a = 'ß 🙂';\n\nHomey.ready(1);\n";
    const shown = await show(code);
    expect(drawn(shown)).toBe(code);
    expect([inside(shown.view, '.layer').getAttribute('aria-hidden'), inside(shown.view, '.numbers').getAttribute('aria-hidden')]).toEqual(['true', 'true']);
    const of = (ink: string): string[] => all(shown, `.layer .${ink}`).map((one) => one.textContent!);
    expect([of('comment'), of('word'), of('text'), of('name'), of('number')]).toEqual([['// een'], ['const'], ["'ß 🙂'"], ['Homey'], ['1']]);
    expect(numbers(shown)).toEqual([1, 2, 3, 4, 5]);
  });

  test('knows how each kind of code is read', async () => {
    const shown = await show('.a { color: red }', { kind: 'css' });
    expect(all(shown, '.layer .name').map(words)).toEqual(['a']);
    shown.view.kind = 'html';
    shown.view.value = '<b>a</b>';
    await shown.view.updateComplete;
    expect([drawn(shown), all(shown, '.layer .name').map(words)]).toEqual(['<b>a</b>', ['b', 'b']]);
  });

  test('tells what is typed, and nothing else of the field goes further', async () => {
    const shown = await show('a');
    const typed = record(document.body, 'input');
    await type(shown, 'ab');
    expect([shown.changes, shown.view.value, typed]).toEqual([[{ value: 'ab' }], 'ab', []]);
  });

  test('shows what is typed at once, and its colours when somebody rests', async () => {
    const shown = await show("let a = 'een';\nlet b;\n");
    await type(shown, "let a = 'een';\nconst c = 2;\nlet b;\n");
    expect(drawn(shown)).toBe(shown.area.value);
    // what was there keeps its colours, and what is new waits for them
    expect([all(shown, '.layer .word').map(words), all(shown, '.layer .number')]).toEqual([['let', 'let'], []]);
    vi.advanceTimersByTime(100);
    await type(shown, "let a = 'een';\nconst c = 23;\nlet b;\n");
    vi.advanceTimersByTime(100);
    await shown.view.updateComplete;
    expect(all(shown, '.layer .number')).toEqual([]);
    await rest(shown);
    expect([all(shown, '.layer .word').map(words), all(shown, '.layer .number').map(words)]).toEqual([['let', 'const', 'let'], ['23']]);
    expect(drawn(shown)).toBe(shown.area.value);
  });

  test('always has exactly its text behind it, whatever is changed in it', async () => {
    const shown = await show('een\ntwee\ndrie\nvier\n');
    for (const text of ['een\ndrie\nvier\n', 'een\ndrievier\n', '', '\n', 'a\n\n\nb', 'a\nb', '`${a}\n${b}`', '`${a}\n\t${b}` ', '`${b}` ']) {
      await type(shown, text);
      expect(drawn(shown)).toBe(text);
      expect(numbers(shown)).toHaveLength(text.split('\n').length);
      await rest(shown);
      expect(drawn(shown)).toBe(text);
    }
  });

  test('takes over what is changed elsewhere, in its colours, with the caret where it was', async () => {
    const shown = await show('let a;\nlet b|;\n');
    shown.view.value = 'let a;\n// c\nlet b;\n';
    await shown.view.updateComplete;
    expect([now(shown), all(shown, '.layer .comment').map(words), shown.changes]).toEqual(['let a;\n// c\nlet b|;\n', ['// c'], []]);
  });

  test('has one kind of end for its lines, as every text area', async () => {
    const shown = await show('a\r\nb\rc');
    expect([shown.area.value, drawn(shown), numbers(shown), shown.changes]).toEqual(['a\nb\nc', 'a\nb\nc', [1, 2, 3], []]);
    shown.area.setSelectionRange(1, 1);
    shown.view.label = 'Anders';
    await shown.view.updateComplete;
    expect(now(shown)).toBe('a|\nb\nc');
  });

  test('keeps its colours right when it is taken away and put back while somebody types', async () => {
    const shown = await show('');
    await type(shown, 'let a;');
    shown.view.remove();
    document.body.append(shown.view);
    await shown.view.updateComplete;
    expect(all(shown, '.layer .word').map(words)).toEqual(['let']);
  });
});

describe('a long code', () => {
  const LONG = Array.from({ length: 5000 }, (_, at) => `let a${at + 1};`).join('\n');

  test('has only the lines that are in sight behind it, with forty above and under them', async () => {
    laidOut();
    const shown = await show(LONG);
    await shown.view.updateComplete;
    expect([numbers(shown)[0], numbers(shown).length <= 12 + 40, all(shown, '.line').length]).toEqual([1, true, numbers(shown).length]);
    shown.area.scrollTop = 2000 * 20;
    shown.area.dispatchEvent(new Event('scroll'));
    await shown.view.updateComplete;
    const there = numbers(shown);
    expect([there[0], there.at(-1)! >= 2010 + 40, there.at(-1)! <= 2012 + 40]).toEqual([1961, true, true]);
    expect(drawn(shown)).toBe(`${LONG.split('\n').slice(1960, there.at(-1)).join('\n')}\n`);
    expect(all(shown, '.layer .word')).toHaveLength(there.length);
    shown.area.scrollTop = 4990 * 20;
    shown.area.dispatchEvent(new Event('scroll'));
    await shown.view.updateComplete;
    expect([numbers(shown)[0], numbers(shown).at(-1), drawn(shown).endsWith('let a5000;')]).toEqual([4951, 5000, true]);
  });

  test('says how long it is and where its lines begin, and they go along when it scrolls', async () => {
    laidOut();
    const shown = await show(LONG);
    const { style } = inside(shown.view, '.code');
    const set = (...names: string[]): string[] => names.map((name) => style.getPropertyValue(name));
    expect([...set('--_count', '--_first'), words(inside(shown.view, '.numbers .widest'))]).toEqual(['5000', '0', '5000']);
    shown.area.scrollTop = 2000 * 20;
    shown.area.scrollLeft = 12;
    shown.area.dispatchEvent(new Event('scroll'));
    expect(set('--_x', '--_y')).toEqual(['-12px', '-40000px']);
    await shown.view.updateComplete;
    expect(set('--_first')).toEqual(['1960']);
    expect(shown.view.shadowRoot!.querySelectorAll('[style]').length).toBe(1);
  });

  test('is still there after most of it is thrown away', async () => {
    laidOut();
    const shown = await show(LONG);
    shown.area.scrollTop = 4000 * 20;
    shown.area.dispatchEvent(new Event('scroll'));
    await shown.view.updateComplete;
    await type(shown, 'let a;\nlet b;');
    shown.area.scrollTop = 0;
    shown.area.dispatchEvent(new Event('scroll'));
    await shown.view.updateComplete;
    expect(drawn(shown)).toBe('let a;\nlet b;');
  });
});

describe('the keys', () => {
  test('Tab goes on and changes nothing', async () => {
    const shown = await show('a|');
    const event = await press(shown, 'Tab');
    expect([event.defaultPrevented, now(shown), shown.changes]).toEqual([false, 'a|', []]);
  });

  test('Ctrl and a bracket moves a line in and back, and on a Mac so does Cmd', async () => {
    const shown = await show('een\ntw|ee\n');
    expect((await press(shown, ']', { ctrlKey: true })).defaultPrevented).toBe(true);
    expect([now(shown), shown.changes]).toEqual(['een\n  tw|ee\n', [{ value: 'een\n  twee\n' }]]);
    await press(shown, ']', { metaKey: true });
    expect(now(shown)).toBe('een\n    tw|ee\n');
    await press(shown, '[', { metaKey: true });
    await press(shown, '[', { ctrlKey: true });
    expect(now(shown)).toBe('een\ntw|ee\n');
    // there is nothing left to take off, and the browser does not go to the page before this one
    expect((await press(shown, '[', { metaKey: true })).defaultPrevented).toBe(true);
    expect([now(shown), shown.changes.length]).toEqual(['een\ntw|ee\n', 4]);
    // with Alt it is how some keyboards type a bracket
    expect((await press(shown, ']', { ctrlKey: true, altKey: true })).defaultPrevented).toBe(false);
  });

  test('does that for all the lines that are chosen, which stay chosen', async () => {
    const shown = await show('een\nt|wee\n\ndr|ie\nvier');
    await press(shown, ']', { ctrlKey: true });
    // an empty line stays empty
    expect(now(shown)).toBe('een\n  t|wee\n\n  dr|ie\nvier');
    await press(shown, '[', { ctrlKey: true });
    expect(now(shown)).toBe('een\nt|wee\n\ndr|ie\nvier');
    // up to the start of a line that line is not one of them
    choose(shown, 'een\n|twee\n\ndrie\n|vier');
    await press(shown, ']', { ctrlKey: true });
    expect(now(shown)).toBe('een\n|  twee\n\n  drie\n|vier');
  });

  test('takes off what there is, and goes in with a tab where the code has those', async () => {
    const shown = await show('| een\n\ttwee\n   drie\n|');
    await press(shown, '[', { ctrlKey: true });
    expect(now(shown)).toBe('|een\ntwee\n drie\n|');
    const tabs = await show('{\n\ta|\n}');
    await press(tabs, ']', { ctrlKey: true });
    expect(now(tabs)).toBe('{\n\t\ta|\n}');
  });

  test('Enter begins the next line as far in as this one', async () => {
    const shown = await show('  if (a) {|');
    expect((await press(shown, 'Enter')).defaultPrevented).toBe(true);
    expect([now(shown), shown.changes]).toEqual(['  if (a) {\n  |', [{ value: '  if (a) {\n  ' }]]);
    const chosenPart = await show('\tee|n\ntw|ee');
    await press(chosenPart, 'Enter');
    expect(now(chosenPart)).toBe('\tee\n\t|ee');
    // before what a line begins with there is less of that to take along
    const early = await show(' |   een');
    await press(early, 'Enter');
    expect(now(early)).toBe(' \n |   een');
  });

  test('writes as somebody who types, so that the browser can undo it', async () => {
    const shown = await show('een\n  tw|ee');
    const asked: unknown[][] = [];
    Object.defineProperty(document, 'execCommand', { configurable: true, value: (...call: [string, boolean, string?]) => {
      asked.push(call);
      const { area } = shown;
      area.setRangeText(call[2] ?? '', area.selectionStart, area.selectionEnd);
      area.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      return true;
    } });
    await press(shown, 'Enter');
    await press(shown, '[', { ctrlKey: true });
    expect(asked.map(([command]) => command)).toEqual(['insertText', 'insertText']);
    expect([shown.area.value, shown.changes.map(({ value }) => value)]).toEqual(['een\n  tw\nee', ['een\n  tw\n  ee', 'een\n  tw\nee']]);
    // a line that becomes empty
    const { changes } = shown;
    changes.length = 0;
    await type(shown, 'een\n  |');
    await press(shown, '[', { ctrlKey: true });
    expect([asked.at(-1)![0], shown.area.value]).toEqual(['delete', 'een\n']);
  });

  test('while a letter is put together they are for that', async () => {
    const shown = await show('');
    await type(shown, 'Homey.|');
    const before = [list(shown)?.id, chosen(shown)];
    for (const name of ['Enter', 'Escape', 'ArrowDown']) expect((await press(shown, name, { isComposing: true })).defaultPrevented).toBe(false);
    expect([list(shown)?.id, chosen(shown), now(shown)]).toEqual([...before, 'Homey.|']);
    const other = await show('');
    await type(other, 'Homey.|', { isComposing: true });
    expect([drawn(other), list(other)]).toEqual(['Homey.', undefined]);
    other.area.dispatchEvent(new CompositionEvent('compositionend'));
    await other.view.updateComplete;
    expect(list(other)).toBeDefined();
  });

  test('a list that is there goes along with a word that is put together, as the keyboard of a tablet does with every one', async () => {
    const shown = await show('');
    await type(shown, 'Homey.|');
    const all = options(shown).length;
    await type(shown, 'Homey.s|', { isComposing: true });
    const some = options(shown);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(all);
    await type(shown, 'Homey.store.k|', { isComposing: true });
    expect(options(shown)).toEqual(['Homey.store.keys(prefix)']);
    // Enter is for the word
    expect((await press(shown, 'Enter', { isComposing: true })).defaultPrevented).toBe(false);
    shown.area.dispatchEvent(new CompositionEvent('compositionend'));
    await shown.view.updateComplete;
    expect([options(shown), now(shown)]).toEqual([['Homey.store.keys(prefix)'], 'Homey.store.k|']);
  });

  test('what is tapped takes the place of a word that is still put together, and the list goes', async () => {
    const shown = await show('');
    await type(shown, 'Homey.|');
    await type(shown, 'Homey.store.k|', { isComposing: true });
    // another place for the caret ends the word
    const { setSelectionRange } = HTMLTextAreaElement.prototype;
    vi.spyOn(shown.area, 'setSelectionRange').mockImplementation(function (this: HTMLTextAreaElement, ...place) {
      setSelectionRange.apply(this, place);
      this.dispatchEvent(new CompositionEvent('compositionend'));
    });
    all(shown, '[role="option"]')[0]!.click();
    await shown.view.updateComplete;
    expect([now(shown), list(shown)]).toEqual(['Homey.store.keys(|', undefined]);
  });

  test('what is typed with a key comes in sight, and nothing moves when it is there already', async () => {
    laidOut();
    const lines = (caret: number): string => Array.from({ length: 100 }, (_, at) => (at === caret ? 'regel|' : 'regel')).join('\n');
    const high = await show(lines(3));
    await press(high, 'Enter');
    expect(high.area.scrollTop).toBe(0);
    // the tenth line is the first that is not all there
    const shown = await show(lines(8));
    await press(shown, 'Enter');
    expect(shown.area.scrollTop).toBe(20);
    await press(shown, 'Enter');
    expect(shown.area.scrollTop).toBe(40);
    // and back to a caret that was scrolled away from
    shown.area.scrollTop = 1000;
    await press(shown, 'Enter');
    expect([shown.area.scrollTop, numbers(shown)[0]]).toEqual([11 * 20, 1]);
    // lines that are chosen are moved in where somebody looks at them
    shown.area.setSelectionRange(0, shown.area.value.length);
    await press(shown, ']', { ctrlKey: true });
    expect(shown.area.scrollTop).toBe(11 * 20);
  });

  test('has buttons to go in and back, for who does not have those keys', async () => {
    const shown = await show('een|');
    const [into, back] = all(shown, 'button');
    expect([into, back].map(words)).toEqual(['Inspringen', 'Terugspringen']);
    expect(words(shown.view.shadowRoot!.getElementById(shown.area.getAttribute('aria-describedby')!))).toBe('Tab gaat naar de volgende knop. Inspringen met Ctrl+] en Ctrl+[.');
    // the text keeps the focus
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    into!.dispatchEvent(down);
    into!.click();
    expect([down.defaultPrevented, now(shown), shown.view.shadowRoot!.activeElement]).toEqual([true, '  een|', shown.area]);
    // who got to the button with the keyboard stays there
    back!.focus();
    back!.click();
    expect([now(shown), shown.view.shadowRoot!.activeElement]).toEqual(['een|', back]);
  });
});

describe('the list to fill in from', () => {
  test('opens where there is something to offer, and is one for a screen reader', async () => {
    const shown = await show('', { tokens: ['--c-primary', '--tile-bg', '--tile-fg'] });
    const { area } = shown;
    expect([area.getAttribute('role'), area.getAttribute('aria-autocomplete'), area.getAttribute('aria-expanded'), area.hasAttribute('aria-controls'), area.hasAttribute('aria-activedescendant')])
      .toEqual(['combobox', 'list', 'false', false, false]);
    await type(shown, 'Homey.s|');
    expect([area.getAttribute('aria-expanded'), list(shown)?.id, list(shown)?.getAttribute('aria-label')]).toEqual(['true', area.getAttribute('aria-controls'), 'Voorstellen']);
    expect(shown.view.shadowRoot!.getElementById(area.getAttribute('aria-activedescendant')!)?.getAttribute('aria-selected')).toBe('true');
    expect(options(shown)).toContain('Homey.store.set(key, value)');
    await type(shown, 'Homey.s; |');
    expect([list(shown), area.getAttribute('aria-expanded')]).toEqual([undefined, 'false']);
    await type(shown, "a.style.color = 'var(--t|'");
    expect([options(shown), words(all(shown, '[role="option"] .group')[0])]).toEqual([['--tile-bg', '--tile-fg'], 'thema']);
  });

  test('says of every one what it belongs to, and of the chosen one what it does', async () => {
    const shown = await show('');
    await type(shown, 'Homey.store.|');
    expect(all(shown, '[role="option"] .group').map(words).every((group) => group === 'opslag')).toBe(true);
    expect(all(shown, '[role="option"] .about').map(words)).toEqual(['Bewaart een waarde in de eigen opslag; op elk apparaat gelijk.']);
    await press(shown, 'ArrowDown');
    expect(chosen(shown)).toMatch(/^Homey\.store\.update\(key, revision, value\) .+ opslag$/);
    expect(all(shown, '[role="option"] .about')).toHaveLength(1);
    const token = await show('', { kind: 'css', tokens: ['--tile-bg'], t: createTranslate('en') });
    await type(token, '.a { color: var(--|');
    expect([chosen(token), list(token)?.getAttribute('aria-label')]).toEqual(['--tile-bg A value of the theme theme', 'Suggestions']);
  });

  test('says how many there are, and not again while somebody chooses', async () => {
    const shown = await show('');
    const said = inside(shown.view, '[role="status"]');
    expect(words(said)).toBe('');
    await type(shown, 'Homey.store.|');
    const count = options(shown).length;
    expect(words(said)).toBe(`${count} voorstellen`);
    const told = vi.fn();
    const watch = new MutationObserver(told);
    watch.observe(said, { childList: true, characterData: true, subtree: true });
    await press(shown, 'ArrowDown');
    await press(shown, 'ArrowUp');
    await Promise.resolve();
    expect(told).not.toHaveBeenCalled();
    watch.disconnect();
    await type(shown, 'Homey.openB|');
    expect(words(said)).toBe('1 voorstel');
  });

  test('has the arrow keys and Enter', async () => {
    const shown = await show('');
    await type(shown, 'Homey.|');
    const all = options(shown);
    for (const at of [1, 2]) { expect((await press(shown, 'ArrowDown')).defaultPrevented).toBe(true); expect(chosen(shown)).toContain(all[at]!); }
    await press(shown, 'ArrowUp');
    await press(shown, 'ArrowUp');
    await press(shown, 'ArrowUp');
    expect(chosen(shown)).toContain(all.at(-1)!);
    await type(shown, '  Homey.store.s| // a');
    shown.changes.length = 0;
    expect((await press(shown, 'Enter')).defaultPrevented).toBe(true);
    expect([now(shown), shown.changes, list(shown)]).toEqual(['  Homey.store.set(| // a', [{ value: '  Homey.store.set( // a' }], undefined]);
  });

  test('takes what is tapped, while the text keeps the focus', async () => {
    const shown = await show('');
    await type(shown, 'Homey.store.|');
    const row = all(shown, '[role="option"]').find((one) => words(one).startsWith('Homey.store.keys'))!;
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    row.dispatchEvent(down);
    row.click();
    await shown.view.updateComplete;
    expect([down.defaultPrevented, now(shown), list(shown), shown.view.shadowRoot!.activeElement]).toEqual([true, 'Homey.store.keys(|', undefined, shown.area]);
  });

  test('what is taken comes in sight sideways as well', async () => {
    const shown = await show('');
    let left = 700;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'TEXTAREA' ? 728 : 0; });
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('here') ? left : 0; });
    await type(shown, 'Homey.store.u|');
    await press(shown, 'Enter');
    expect([now(shown), shown.area.scrollLeft]).toEqual(['Homey.store.update(|', 0]);
    left = 759;
    await type(shown, 'Homey.store.update(1, Homey.store.u|');
    await press(shown, 'Enter');
    await shown.view.updateComplete;
    expect(shown.area.scrollLeft).toBe(759 - 364);
    // the start of the next line is at the other side
    left = 4;
    await press(shown, 'Enter');
    await shown.view.updateComplete;
    expect(shown.area.scrollLeft).toBe(0);
  });

  test('goes when something is put in the code from elsewhere', async () => {
    const shown = await show('');
    await type(shown, 'Homey.|');
    shown.view.insert('data:,');
    await shown.view.updateComplete;
    expect([now(shown), list(shown)]).toEqual(['Homey.data:,|', undefined]);
  });

  test('closes with Tab, which goes to the next button as everywhere', async () => {
    const shown = await show('');
    await type(shown, 'Homey.s|');
    expect((await press(shown, 'Tab')).defaultPrevented).toBe(false);
    expect([list(shown), now(shown)]).toEqual([undefined, 'Homey.s|']);
  });

  test('closes with Escape, which is not about the window around it, and stays away for as long as the same is typed', async () => {
    const shown = await show('');
    await type(shown, 'Homey.s|');
    const further = vi.fn();
    document.body.addEventListener('keydown', further);
    await press(shown, 'Escape');
    expect([list(shown), further.mock.calls.length]).toEqual([undefined, 0]);
    await type(shown, 'Homey.st|');
    expect(list(shown)).toBeUndefined();
    await press(shown, 'Escape');
    expect(further).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('keydown', further);
    // who asks gets it back
    await press(shown, 'ArrowDown', { altKey: true });
    expect(list(shown)).toBeDefined();
    await press(shown, 'Escape');
    await type(shown, 'Homey.st; Homey.|');
    expect(list(shown)).toBeDefined();
  });

  test('goes along with the caret, and closes when the field is left', async () => {
    const shown = await show('');
    await type(shown, 'Homey.store|');
    choose(shown, 'Ho|mey.store');
    shown.area.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
    await type(shown, 'Homey.store|');
    choose(shown, 'Homey.sto|re');
    shown.area.click();
    await shown.view.updateComplete;
    expect(options(shown).length).toBeGreaterThan(0);
    shown.area.dispatchEvent(new Event('blur'));
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
  });

  test('lies under the line of the caret, or above it where there is no room', async () => {
    const shown = await show('');
    const box = (left: number, top: number, width: number, height: number): DOMRect => new DOMRect(left, top, width, height);
    let line = 100;
    vi.stubGlobal('innerHeight', 600);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('box')) return box(50, 50, 500, 500);
      if (this.classList.contains('here')) return box(400, line, 0, 20);
      return this.classList.contains('list') ? box(0, 0, 300, 200) : box(0, 0, 0, 0);
    });
    await type(shown, 'Homey.|');
    const place = (): string[] => { const { style } = all(shown, '.list')[0]!; return ['--_x', '--_y'].map((name) => style.getPropertyValue(name)); };
    // as far to the right as it fits in the field
    expect(place()).toEqual(['200px', '70px']);
    line = 500;
    await type(shown, 'Homey.s|');
    expect(place()).toEqual(['200px', '250px']);
    // what scrolls out of the field takes the list along
    line = 20;
    shown.area.dispatchEvent(new Event('scroll'));
    await shown.view.updateComplete;
    expect(list(shown)).toBeUndefined();
  });
});

describe('going to a line', () => {
  test('puts the caret at its start, shows it and takes the focus', async () => {
    laidOut();
    const shown = await show(Array.from({ length: 100 }, (_, at) => `regel ${at + 1}`).join('\n'));
    shown.area.blur();
    await shown.view.goTo(12);
    const at = (): [number, string] => [shown.area.value.slice(0, shown.area.selectionStart).split('\n').length, shown.area.value.slice(shown.area.selectionEnd).split('\n')[0]!];
    expect([at(), shown.view.shadowRoot!.activeElement, shown.area.scrollTop > 0 && shown.area.scrollTop < 11 * 20]).toEqual([[12, 'regel 12'], shown.area, true]);
    // what is in sight stays where it is
    const before = shown.area.scrollTop;
    await shown.view.goTo(13, 7);
    expect([at(), shown.area.scrollTop]).toEqual([[13, '13'], before]);
    await shown.view.goTo(80);
    expect(numbers(shown)).toContain(80);
    await shown.view.goTo(1);
    expect([at(), shown.area.scrollTop]).toEqual([[1, 'regel 1'], 0]);
    // past the end is at the end
    await shown.view.goTo(1000, 1000);
    expect(at()).toEqual([100, '']);
  });

  test('also when its text only just came', async () => {
    const shown = await show('een');
    shown.view.value = 'een\ntwee\ndrie';
    await shown.view.goTo(3, 2);
    expect(now(shown)).toBe('een\ntwee\nd|rie');
  });

  test('goes sideways to a place far in the line', async () => {
    const shown = await show(`${'a'.repeat(500)}\nb`);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'TEXTAREA' ? 300 : 0; });
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('here') ? 2000 : 0; });
    await shown.view.goTo(1, 400);
    expect(shown.area.scrollLeft).toBe(1850);
  });
});

describe('lines with a problem', () => {
  test('have another colour and a sign beside their number', async () => {
    const shown = await show('een\ntwee\ndrie\nvier', { marks: [{ line: 3, tone: 'tip' }, { line: 2, tone: 'warning' }, { line: 2, tone: 'error' }, { line: null, tone: 'error' }, { line: 9, tone: 'error' }] });
    const looks = (selector: string): string[] => all(shown, selector).map((one) => ['error', 'warning', 'tip'].filter((tone) => one.classList.contains(tone)).join());
    expect([looks('.line'), looks('.numbers .nr')]).toEqual([['', 'error', 'tip', ''], ['', 'error', 'tip', '']]);
    expect(all(shown, '.numbers .nr').map((one) => one.querySelector('mh-icon')?.getAttribute('name') ?? '')).toEqual(['', 'error', 'lightbulb', '']);
    expect(shown.area.getAttribute('aria-invalid')).toBe('true');
    shown.view.marks = [{ line: 1, tone: 'warning' }];
    await shown.view.updateComplete;
    expect([looks('.line'), shown.area.getAttribute('aria-invalid')]).toEqual([['warning', '', '', ''], 'false']);
  });
});

describe('the word that is wrong', () => {
  const wrong = (shown: Shown): string[] => all(shown, '.line').map((line) => [...line.querySelectorAll('.wrong')].map((one) => one.textContent).join(''));

  test('has a line under it, and no letter moves for that', async () => {
    const shown = await show("Homey.store.gett('a');\nlet a = 1;\nb();", { marks: [{ line: 1, tone: 'error', word: { at: 12, length: 4 } }, { line: 3, tone: 'error' }, { line: 9, tone: 'error', word: { at: 0, length: 1 } }] });
    expect(wrong(shown)).toEqual(['gett', '', '']);
    expect(drawn(shown)).toBe(shown.area.value);
    // over pieces of more than one colour, and more than one in a line
    shown.view.marks = [{ line: 1, tone: 'error', word: { at: 12, length: 6 } }, { line: 1, tone: 'error', word: { at: 0, length: 5 } }, { line: 2, tone: 'error', word: { at: 8, length: 2 } }];
    await shown.view.updateComplete;
    expect(wrong(shown)).toEqual(["Homeygett('", '1;', '']);
    expect(drawn(shown)).toBe(shown.area.value);
  });

  test('keeps it while there is a place to find in the same word', async () => {
    const shown = await show('Homey.s|', { marks: [{ line: 1, tone: 'error', word: { at: 6, length: 1 } }] });
    await type(shown, 'Homey.s|');
    await press(shown, 'ArrowDown', { altKey: true });
    expect(list(shown)).toBeDefined();
    expect([wrong(shown), drawn(shown), all(shown, '.here').length]).toEqual([['s'], 'Homey.s', 1]);
  });
});

describe('the line of the caret', () => {
  /** On which line the bands lie, behind the code and behind its numbers; null while they are away. */
  const band = (shown: Shown): (number | null)[] => all(shown, '.current').map((one) => (one.hidden ? null : Number(inside<HTMLElement>(shown.view, '.code').style.getPropertyValue('--_here')) + 1));

  test('has a band as long as somebody is in the field, wherever the caret goes', async () => {
    const shown = await show('een\ntwee|\ndrie');
    shown.area.dispatchEvent(new Event('focus'));
    expect(band(shown)).toEqual([2, 2]);
    choose(shown, 'een\ntwee\nd|rie');
    document.dispatchEvent(new Event('selectionchange'));
    expect(band(shown)).toEqual([3, 3]);
    await type(shown, 'een\ntwee\ndrie\n|');
    expect(band(shown)).toEqual([4, 4]);
    shown.area.blur();
    expect(band(shown)).toEqual([null, null]);
  });

  test('has none where there is a colour already: on a line with a problem, and while something is chosen', async () => {
    const shown = await show('een\ntwee|\ndrie', { marks: [{ line: 2, tone: 'warning' }] });
    document.dispatchEvent(new Event('selectionchange'));
    expect(band(shown)).toEqual([null, null]);
    shown.view.marks = [];
    await shown.view.updateComplete;
    expect(band(shown)).toEqual([2, 2]);
    shown.area.setSelectionRange(1, 6);
    document.dispatchEvent(new Event('selectionchange'));
    expect(band(shown)).toEqual([null, null]);
  });

  test('goes along without drawing the code anew', async () => {
    laidOut();
    const shown = await show(Array.from({ length: 500 }, (_, n) => `const a${n} = ${n};`).join('\n'));
    const draw = vi.spyOn(shown.view as unknown as { render(): unknown }, 'render');
    for (let n = 0; n < 50; n += 1) {
      shown.area.setSelectionRange(n * 20, n * 20);
      document.dispatchEvent(new Event('selectionchange'));
    }
    await shown.view.updateComplete;
    expect(draw).not.toHaveBeenCalled();
    expect(band(shown)[0]).toBeGreaterThan(40);
  });
});

describe('only to read', () => {
  test('choosing and copying work, changing does not, and nothing is offered', async () => {
    const shown = await show('  ee|n\nHomey.', { readonly: true });
    expect([shown.area.readOnly, shown.area.disabled, shown.area.hasAttribute('role'), all(shown, 'button')]).toEqual([true, false, false, []]);
    for (const [name, init] of [['Enter', {}], [']', { ctrlKey: true }], ['ArrowDown', { altKey: true }]] as const) expect((await press(shown, name, init)).defaultPrevented).toBe(false);
    choose(shown, '  een\nHomey.|');
    shown.area.click();
    await press(shown, 'ArrowDown', { altKey: true });
    expect([shown.area.value, shown.changes, list(shown)]).toEqual(['  een\nHomey.', [], undefined]);
    const pasted = record(shown.view, 'paste-image');
    paste(shown, { files: [new File(['a'], 'a.png', { type: 'image/png' })] });
    expect(pasted).toEqual([]);
  });
});

function paste({ area }: Shown, { files = [], text = '' }: { files?: File[]; text?: string }): { event: Event; data: DataTransfer } {
  const data = { files, items: files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })), getData: (type: string) => (type === 'text/plain' ? text : '') } as unknown as DataTransfer;
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true, composed: true }), { clipboardData: data });
  area.dispatchEvent(event);
  return { event, data };
}

describe('pasting', () => {
  test('a picture is told, and nothing is put in the text', async () => {
    const shown = await show('a|');
    const told = record(shown.view, 'paste-image');
    const { event, data } = paste(shown, { files: [new File(['a'], 'a.png', { type: 'image/png' })] });
    expect([event.defaultPrevented, told, now(shown), shown.changes]).toEqual([true, [{ data }], 'a|', []]);
  });

  test('a text goes as everywhere, also when there is a picture of it or another file', async () => {
    const shown = await show('a|');
    const told = record(shown.view, 'paste-image');
    for (const given of [{ text: 'b' }, { text: 'b', files: [new File(['a'], 'a.png', { type: 'image/png' })] }, { files: [new File(['a'], 'a.pdf', { type: 'application/pdf' })] }]) {
      expect(paste(shown, given).event.defaultPrevented).toBe(false);
    }
    expect(told).toEqual([]);
  });

  test('something can be put where the caret is, as typing it would', async () => {
    const shown = await show("a = '|x|';");
    shown.area.blur();
    shown.view.insert('data:image/png;base64,AAAA');
    expect([now(shown), shown.changes]).toEqual(["a = 'data:image/png;base64,AAAA|';", [{ value: "a = 'data:image/png;base64,AAAA';" }]]);
  });

  test('and it says whether that was done, as it is not in a field that is only to read', async () => {
    const shown = await show("a = '|';");
    expect(shown.view.insert('b')).toBe(true);
    shown.view.readonly = true;
    await shown.view.updateComplete;
    expect([shown.view.insert('c'), shown.area.value, shown.changes]).toEqual([false, "a = 'b';", [{ value: "a = 'b';" }]]);
  });

  test('also in a field that cannot take the focus now, and then nothing is put in the one that has it', async () => {
    const shown = await show("a = '|'");
    const other = document.createElement('textarea');
    document.body.append(other);
    // as inside something inert
    shown.area.focus = () => {};
    other.focus();
    const typed = vi.fn(() => { other.value = 'typed here'; return true; });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: typed });
    shown.view.insert('picture');
    await shown.view.updateComplete;
    expect([now(shown), shown.changes, typed.mock.calls, other.value]).toEqual(["a = 'picture|'", [{ value: "a = 'picture'" }], [], '']);
  });
});

test('every colour can be read on the code, on a line with a problem and on what is chosen, in light and dark', () => {
  const inks = ['--code-fg', '--code-number-fg', '--code-word', '--code-text', '--code-comment', '--code-name'];
  const lines = ['--c-error', '--c-warn'];
  const under = ['--code-bg', '--page-bg'];
  const pairs: Pair[] = [
    ...inks.flatMap((fg): Pair[] => [
      { id: fg, fg, stack: ['--code-bg', '--page-bg'], min: 4.5 },
      ...lines.map((line) => ({ id: `${fg} ${line}`, fg, stack: [`tint ${line}`, '--code-bg', '--page-bg'], min: 4.5 })),
      // what is chosen has a tint over its letters too
      { id: `${fg} chosen`, fg: `chosen ${fg}`, stack: ['tint --c-primary', '--code-bg', '--page-bg'], min: 4.5 },
      { id: `${fg} caret`, fg, stack: ['--code-line-bg', ...under], min: 4.5 },
    ]),
    { id: 'line under a word', fg: '--code-wrong', stack: ['tint --c-error', ...under], min: 3 },
    { id: 'number error', fg: '--c-on-error-container', stack: ['--code-mark-bg', '--page-bg'], min: 4.5 }, { id: 'number warning', fg: '--c-on-warn-container', stack: ['--c-warn-container', '--page-bg'], min: 4.5 },
  ];
  const own = (customElements.get('mh-code-area') as typeof MhCodeArea).styles.map((sheet) => (sheet as CSSResult).cssText).join('');
  for (const tint of [...lines, '--c-primary']) expect(own).toContain(`background: color-mix(in srgb, var(${tint}) var(--state-dragged), transparent)`);
  for (const file of BUILT_IN) {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = computeLook(styleOf(file), { seed: '#3b6939', mode, density: 'comfortable' }, false);
      const mixed = (tint: string, under: string): string => `color-mix(in srgb, var(${tint}) ${tokens['--state-dragged']!}, ${under})`;
      for (const tint of [...lines, '--c-primary']) tokens[`tint ${tint}`] = mixed(tint, 'transparent');
      for (const ink of inks) tokens[`chosen ${ink}`] = mixed('--c-primary', `var(${ink})`);
      expect([file.id, mode, legibility(tokens, pairs).filter(({ ok }) => !ok)]).toEqual([file.id, mode, []]);
    }
  }
});
