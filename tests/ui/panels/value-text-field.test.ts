// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { VALUE_TEXT_LIMITS, type Slots } from '../../../src/value-text/types';
import { createScope, type ScopeFacts, type ValueScope } from '../../../src/value-text/scope';
import '../../../src/ui/panels/value-text-field';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import { cap, device, snapshot } from '../../helpers/build';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { inside, key, mount, record, settle } from '../../helpers/mount';

const nl = createTranslate('nl');
const en = createTranslate('en');
const NOW = new Date(2026, 10, 24, 19, 8);
const outside = (value: number): Device => device({ id: 'out', name: 'Buitensensor', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value, decimals: 1 }), cap('measure_humidity', { title: 'Vochtigheid', units: '%', value: 78 })] });
const SLOTS: Slots = { buiten: { deviceId: 'out' } };
const scopeOf = (partial: Partial<ScopeFacts> = {}, value = 11.4): ValueScope => {
  const hub = snapshot([outside(value)]);
  return createScope({ place: 'greeting', slots: SLOTS, now: NOW, t: nl, snapshot: hub, getDevice: (id) => hub.devices[id], net: null, ...partial });
};

type Field = MhValueTextField & { updateComplete: Promise<unknown> };
const show = (props: Partial<MhValueTextField> = {}): Promise<Field> => mount<Field>('mh-value-text-field', { label: 'Tekst', scope: scopeOf(), place: 'greeting', ...props });
const area = (field: Field): HTMLTextAreaElement => inside<HTMLTextAreaElement>(field, 'textarea');
const all = (field: Field, selector: string): HTMLElement[] => [...field.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const options = (field: Field): string[] => all(field, '[role="option"]').map(words);
const active = (field: Field): string => words(all(field, '[role="option"][aria-selected="true"]')[0]);
const list = (field: Field): Element | null => field.shadowRoot!.querySelector('[role="listbox"]');
/** What the text beside the field says of it, as its description. */
const described = (field: Field): string => area(field).getAttribute('aria-describedby')!.split(' ').map((id) => words(field.shadowRoot!.getElementById(id))).filter(Boolean).join(' ');

/** Types a text, with the caret at the | in it or at the end. */
async function type(field: Field, marked: string): Promise<void> {
  const caret = marked.indexOf('|');
  const text = marked.replace('|', '');
  const input = area(field);
  input.focus();
  input.value = text;
  input.setSelectionRange(caret === -1 ? text.length : caret, caret === -1 ? text.length : caret);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(field);
}
const press = async (field: Field, name: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> => {
  const event = key(area(field), name, init);
  await settle(field);
  return event;
};
const openWithKeys = (field: Field) => press(field, 'ArrowDown', { altKey: true });
/** The text with a | where the caret is. */
const shown = (field: Field): string => { const { value, selectionStart } = area(field); return `${value.slice(0, selectionStart)}|${value.slice(selectionStart)}`; };

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

describe('the field', () => {
  test('is one text area with its label', async () => {
    const field = await show({ text: 'Hallo', placeholder: 'Goedenavond' });
    expect(all(field, 'textarea, input')).toHaveLength(1);
    const input = area(field);
    expect([input.value, input.placeholder]).toEqual(['Hallo', 'Goedenavond']);
    expect(words(inside(field, `label[for="${input.id}"]`))).toBe('Tekst');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    field.focus();
    expect(deepActiveElement()).toBe(input);
  });

  test('has its name without a label too, under a heading that says the same', async () => {
    const field = await show({ hideLabel: true });
    expect([all(field, 'label').length, area(field).getAttribute('aria-label')]).toEqual([0, 'Tekst']);
    expect(area(await show()).hasAttribute('aria-label')).toBe(false);
  });

  test('can have an icon before its text, and has none by itself', async () => {
    const field = await show({ icon: 'edit' });
    expect(all(field, '.box > mh-icon').map((icon) => icon.getAttribute('name'))).toEqual(['edit']);
    expect(all(await show(), '.box > mh-icon')).toEqual([]);
  });

  test('says what is typed', async () => {
    const field = await show();
    const seen = record<{ text: string }>(field, 'input');
    await type(field, 'Hallo {time}');
    expect(seen).toEqual([{ text: 'Hallo {time}' }]);
    expect(field.text).toBe('Hallo {time}');
  });

  test('has one line of text, unless it may have paragraphs', async () => {
    const field = await show();
    await type(field, 'a\nb|\nc');
    expect([field.text, shown(field)]).toEqual(['a b c', 'a b| c']);
    const note = await show({ place: 'note', paragraphs: true });
    await type(note, 'a\nb');
    expect(note.text).toBe('a\nb');
  });

  test('Enter is done, or a new line where there are paragraphs', async () => {
    const field = await show({ text: 'Hallo' });
    const done = record(field, 'submit');
    expect((await press(field, 'Enter')).defaultPrevented).toBe(true);
    expect(done).toHaveLength(1);
    // while letters are put together it is the keyboard that hears it
    expect((await press(field, 'Enter', { isComposing: true })).defaultPrevented).toBe(false);
    expect(done).toHaveLength(1);

    const note = await show({ place: 'note', paragraphs: true });
    const never = record(note, 'submit');
    expect((await press(note, 'Enter')).defaultPrevented).toBe(false);
    expect(never).toEqual([]);
  });
});

describe('the colours behind the letters', () => {
  const layer = (field: Field): HTMLElement => inside(field, '.layer');
  test('hold the same text, and are not read out', async () => {
    for (const text of ['', 'Hallo', '{greeting}. Buiten {buiten:number}°, {{zo}} {if day}x{end} {ac', '  twee  \n\n{time}\n', '<b>&amp;</b>']) {
      const field = await show({ text, paragraphs: true, place: 'note' });
      expect([layer(field).textContent, layer(field).getAttribute('aria-hidden')]).toEqual([text, 'true']);
    }
  });

  test('stand behind what is between braces', async () => {
    const field = await show({ text: '{greeting}. Buiten {buiten:number}°, {{zo}} {if day}x{end} {ac' });
    expect(all(field, '.layer .value').map((one) => one.textContent)).toEqual(['{greeting}', '{buiten:number}', '{if day}', '{end}']);
  });

  test('keep their text while the list is open', async () => {
    const field = await show();
    await type(field, 'Buiten {bui|ten:number}°');
    expect(list(field)).not.toBeNull();
    expect(layer(field).textContent).toBe('Buiten {buiten:number}°');
    expect(all(field, '.layer .value').map((one) => one.textContent).join('')).toBe('{buiten:number}');
  });

  test('take the room of the example while nothing is typed', async () => {
    const field = await show({ placeholder: 'Goedenavond' });
    expect(layer(field).getAttribute('data-behind')).toBe('Goedenavond');
    await type(field, 'x');
    expect(layer(field).getAttribute('data-behind')).toBe('');
  });
});

describe('the list', () => {
  test('opens after a brace, and closes behind it', async () => {
    const field = await show();
    await type(field, 'Hallo');
    expect(list(field)).toBeNull();
    await type(field, 'Hallo {');
    expect(options(field)).toEqual(expect.arrayContaining(['greeting} de gewone begroeting Goedenavond', 'buiten} Buitensensor 11,4 °C', 'Apparaat kiezen…']));
    await type(field, 'Hallo {buiten');
    expect(options(field)).toEqual([':number} alleen het getal 11,4', '} hoofdwaarde 11,4 °C', '.measure_humidity} Vochtigheid 78%', '.name} de naam Buitensensor', 'Apparaat kiezen…']);
    expect(active(field)).toBe(':number} alleen het getal 11,4');
    await type(field, 'Hallo {buiten}');
    expect(list(field)).toBeNull();
  });

  test('tells who cannot see it what it is, which one is chosen and how many there are', async () => {
    const field = await show();
    const input = area(field);
    expect([input.getAttribute('aria-autocomplete'), input.getAttribute('aria-haspopup'), input.hasAttribute('aria-controls'), input.hasAttribute('aria-activedescendant')]).toEqual(['list', 'listbox', false, false]);
    const count = inside(field, '[role="status"]');
    expect(words(count)).toBe('');
    await type(field, '{buiten');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(field.shadowRoot!.getElementById(input.getAttribute('aria-controls')!)).toBe(list(field));
    expect(list(field)!.getAttribute('aria-label')).toBe('Keuzes voor {buiten …}');
    const current = () => field.shadowRoot!.getElementById(input.getAttribute('aria-activedescendant')!);
    expect(current()?.getAttribute('aria-selected')).toBe('true');
    expect(words(count)).toBe('5 keuzes');
    await press(field, 'ArrowDown');
    expect(words(current())).toBe('} hoofdwaarde 11,4 °C');
    await type(field, '{buiten.na');
    expect(words(count)).toBe('1 keuze');
    await press(field, 'Escape');
    expect([input.getAttribute('aria-expanded'), input.hasAttribute('aria-controls'), input.hasAttribute('aria-activedescendant'), words(count)]).toEqual(['false', false, false, '']);
  });

  test('is walked with the arrows, round and round, and Enter takes one', async () => {
    const field = await show();
    const seen = record<{ text: string }>(field, 'input');
    const done = record(field, 'submit');
    await type(field, 'Buiten {buiten|°');
    expect((await press(field, 'ArrowDown')).defaultPrevented).toBe(true);
    await press(field, 'ArrowDown');
    expect(active(field)).toBe('.measure_humidity} Vochtigheid 78%');
    await press(field, 'ArrowUp');
    await press(field, 'ArrowUp');
    await press(field, 'ArrowUp');
    expect(active(field)).toBe('Apparaat kiezen…');
    await press(field, 'ArrowDown');
    expect((await press(field, 'Enter')).defaultPrevented).toBe(true);
    expect(shown(field)).toBe('Buiten {buiten:number}|°');
    expect(seen.at(-1)).toEqual({ text: 'Buiten {buiten:number}°' });
    expect(list(field)).toBeNull();
    expect(done).toEqual([]);
    // without a list the arrows are those of the text
    expect((await press(field, 'ArrowDown')).defaultPrevented).toBe(false);
  });

  test('Escape closes only the list, and it stays away until another value begins', async () => {
    const field = await show();
    const outer: string[] = [];
    document.body.addEventListener('keydown', (event) => outer.push(event.key), { once: false });
    await type(field, '{b');
    await press(field, 'Escape');
    expect([list(field), outer]).toEqual([null, []]);
    await type(field, '{bu');
    expect(list(field)).toBeNull();
    await type(field, '{bu} {');
    expect(list(field)).not.toBeNull();
    await press(field, 'Escape');
    await openWithKeys(field);
    expect(list(field)).not.toBeNull();
    await press(field, 'Escape');
    // the next one is for the window around it
    outer.length = 0;
    await press(field, 'Escape');
    expect(outer).toEqual(['Escape']);
  });

  test('Tab closes it and goes on', async () => {
    const field = await show();
    await type(field, '{b');
    expect((await press(field, 'Tab')).defaultPrevented).toBe(false);
    expect(list(field)).toBeNull();
  });

  test('opens on request, also outside the braces', async () => {
    const field = await show({ text: 'Hallo ' });
    area(field).focus();
    area(field).setSelectionRange(6, 6);
    expect((await openWithKeys(field)).defaultPrevented).toBe(true);
    expect(options(field)[0]).toBe('{greeting} de gewone begroeting Goedenavond');
    await press(field, 'Enter');
    expect(shown(field)).toBe('Hallo {greeting}|');
    await openWithKeys(field);
    // typing on is not about the list
    await type(field, 'Hallo {greeting}!');
    expect(list(field)).toBeNull();
  });

  test('a tap takes one, and leaves the focus in the text', async () => {
    const field = await show();
    await type(field, '{buiten');
    const row = all(field, '[role="option"]')[3]!;
    for (const name of ['pointerdown', 'mousedown']) {
      const down = new MouseEvent(name, { bubbles: true, cancelable: true, composed: true });
      row.dispatchEvent(down);
      expect([name, down.defaultPrevented]).toEqual([name, true]);
    }
    row.click();
    await settle(field);
    expect(shown(field)).toBe('{buiten.name}|');
    expect(deepActiveElement()).toBe(area(field));
  });

  test('goes on by itself in a condition', async () => {
    const field = await show();
    await type(field, '{if ho|}ja{end}');
    await press(field, 'Enter');
    expect(shown(field)).toBe('{if hour |}ja{end}');
    expect(options(field)[0]).toBe('> groter dan');
    await press(field, 'Enter');
    expect(shown(field)).toBe('{if hour > |}ja{end}');
    expect(options(field)).toEqual(['19} 19']);
    await press(field, 'Enter');
    expect(shown(field)).toBe('{if hour > 19}|ja{end}');
    expect(list(field)).toBeNull();
  });

  test('does not go on in a condition that has more behind it, so Enter is done with the text', async () => {
    const field = await show();
    const done = record(field, 'submit');
    for (const [typed, left] of [
      ['{if ho| > 0}a{else}b{end}', '{if hour |> 0}a{else}b{end}'], ['{if ho|}a{end}', null], ['{if (ho|) and net}a{end}', '{if (hour |) and net}a{end}'], ['{if hour <| 12}a{end}', '{if hour < |12}a{end}'],
    ] as const) {
      await type(field, typed);
      await press(field, 'Enter');
      if (left === null) { expect(list(field)).not.toBeNull(); continue; }
      expect([shown(field), list(field)]).toEqual([left, null]);
      const before = done.length;
      await press(field, 'Enter');
      expect([shown(field), done.length]).toEqual([left, before + 1]);
    }
    // a space that is typed there opens nothing either
    await type(field, '{if hour | > 0}a{end}');
    expect(list(field)).toBeNull();
  });

  test('asks for another device where it has to come', async () => {
    const field = await show();
    const asked = record<{ at: { from: number; to: number } }>(field, 'pick-device');
    const seen = record(field, 'input');
    await type(field, 'In {zol| is het');
    expect(options(field)).toEqual(['Apparaat kiezen…']);
    await press(field, 'Enter');
    expect(asked).toEqual([{ at: { from: 3, to: 7 } }]);
    expect([list(field), field.text, seen.length]).toEqual([null, 'In {zol is het', 1]);
  });

  test('closes when the text is left, by keys, by a tap beside it and when it changes from outside', async () => {
    const field = await show();
    await type(field, '{b');
    area(field).dispatchEvent(new FocusEvent('blur'));
    await settle(field);
    expect(list(field)).toBeNull();
    await type(field, '{b|');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await settle(field);
    expect(list(field)).toBeNull();
    await type(field, '{');
    area(field).dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await settle(field);
    expect(list(field)).not.toBeNull();
    field.text = 'iets anders';
    await settle(field);
    expect(list(field)).toBeNull();
  });

  test('follows the caret', async () => {
    const field = await show();
    await type(field, 'x {da| {time}');
    area(field).setSelectionRange(1, 1);
    area(field).dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
    await settle(field);
    expect(list(field)).toBeNull();
    // a caret that comes between braces does not open it by itself
    area(field).setSelectionRange(4, 4);
    area(field).click();
    await settle(field);
    expect(list(field)).toBeNull();
  });

  test('shows what the values are now, and keeps the one that was chosen', async () => {
    const field = await show();
    await type(field, '{buiten');
    await press(field, 'ArrowDown');
    field.scope = scopeOf({}, 12.8);
    await settle(field);
    expect(active(field)).toBe('} hoofdwaarde 12,8 °C');
  });

  test('comes into sight when it opens and when another one is chosen, not when a value changes', async () => {
    const seen: string[] = [];
    const into = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { seen.push(this.getAttribute('role') ?? this.className); });
    try {
      const field = await show();
      await type(field, '{buiten');
      expect(seen).toEqual(['list', 'option']);
      await press(field, 'ArrowDown');
      expect(seen).toEqual(['list', 'option', 'option']);
      field.scope = scopeOf({}, 12.8);
      await settle(field);
      expect([active(field), seen.length]).toEqual(['} hoofdwaarde 12,8 °C', 3]);
      // a window that draws itself again for every letter hands over new values at the same moment
      field.addEventListener('input', () => { field.scope = scopeOf(); });
      seen.length = 0;
      await type(field, '{buiten.');
      expect(seen).toEqual(['list', 'option']);
    } finally { into.mockRestore(); }
  });

  test('is not there without anything to fill in from', async () => {
    const field = await show({ scope: null });
    await type(field, '{b');
    await openWithKeys(field);
    expect([list(field), all(field, '.tools button')]).toEqual([null, []]);
  });
});

describe('the buttons under it', () => {
  const tool = (field: Field, label: string): HTMLButtonElement => all(field, '.tools button').find((one) => (one.getAttribute('aria-label') ?? words(one)).startsWith(label)) as HTMLButtonElement;
  const push = async (field: Field, label: string): Promise<void> => { tool(field, label).click(); await settle(field); };

  test('fill in what is used most, where the caret was', async () => {
    const field = await show({ text: 'Hallo ' });
    // two fields in one window have the same buttons: each row says which text it is for
    const row = inside(field, '.tools');
    expect([row.getAttribute('role'), row.getAttribute('aria-label')]).toEqual(['group', 'Tekst']);
    expect(all(field, '.tools button').map((one) => one.getAttribute('aria-label') ?? words(one))).toEqual(['Aanvullen Alt+↓', '{greeting} invoegen', '{time} invoegen', '{date} invoegen', 'Keuze invoegen: {if …}…{end}']);
    // without a caret of its own the text is carried on
    await push(field, '{greeting}');
    expect(shown(field)).toBe('Hallo {greeting}|');
    area(field).setSelectionRange(0, 0);
    await push(field, '{time}');
    expect(shown(field)).toBe('{time}|Hallo {greeting}');
    // never in the middle of another value
    area(field).setSelectionRange(3, 3);
    await push(field, '{date}');
    expect(shown(field)).toBe('{time}{date}|Hallo {greeting}');
    expect(deepActiveElement()).toBe(area(field));
  });

  test('a choice begins with its condition', async () => {
    const field = await show();
    await push(field, 'Keuze invoegen');
    expect(shown(field)).toBe('{if |}{else}{end}');
    expect(options(field)[0]).toBe('greeting de gewone begroeting Goedenavond');
  });

  test('open the list', async () => {
    const field = await show({ text: 'Hallo {buiten}' });
    area(field).focus();
    area(field).setSelectionRange(13, 13);
    await push(field, 'Aanvullen');
    expect(options(field)[0]).toBe(':number} alleen het getal 11,4');
    expect(deepActiveElement()).toBe(area(field));
  });

  test('only what is known at this place', async () => {
    const field = await show({ place: 'title', scope: scopeOf({ place: 'title' }) });
    expect(all(field, '.tools button').map((one) => one.getAttribute('aria-label') ?? words(one)).slice(1, 3)).toEqual(['{time} invoegen', '{date} invoegen']);
  });

  test('explain with seven examples how it works, with what they say now', async () => {
    const field = await show();
    const help = inside(field, 'details');
    expect(words(help.querySelector('summary'))).toBe('Uitleg');
    expect([...help.querySelectorAll('p')].map(words)).toEqual(['Tussen accolades staat een waarde, die vanzelf bijwerkt.', 'Na een dubbele punt kies je hoe hij eruitziet.', 'Met {if} toont de tekst alleen wat nu klopt.', 'Een apparaat zelf is waar zolang het bereikbaar is; met een waarde erachter weet je of het aan is.', 'Een accolade zelf typ je dubbel.']);
    expect([...help.querySelectorAll('li')].map(words)).toEqual(['{time} 19:08', '{net} –', '{net:number} –', '{day:upper} DINSDAG', '{if hour < 12}{day}{else}{time}{end} 19:08', '{if lamp.onoff}{lamp}{end}', '{{day}} {day}']);
  });
});

describe('what is chosen beside it', () => {
  test('comes where the caret was, behind the value it was in, or instead of what was being typed', async () => {
    const field = await show({ text: 'Hallo {time}, ' });
    // without a caret of its own the text is carried on
    expect(field.spot).toEqual({ from: 14, to: 14 });
    await type(field, 'Ha|llo {time}');
    expect(field.spot).toEqual({ from: 2, to: 2 });
    await type(field, 'Hallo {ti|me}!');
    expect(field.spot).toEqual({ from: 12, to: 12 });
    await type(field, 'Hallo {bui| en verder');
    expect(field.spot).toEqual({ from: 6, to: 10 });
    // a condition goes on with another word
    await type(field, 'Hallo {if | en verder');
    expect(field.spot).toEqual({ from: 10, to: 10 });
  });

  test('and typing goes on behind it', async () => {
    const field = await show({ text: 'Hallo' });
    field.text = 'Hallo {buiten} daar';
    await settle(field);
    field.focusAt(14);
    expect([deepActiveElement(), shown(field)]).toEqual([area(field), 'Hallo {buiten}| daar']);
    expect(field.spot).toEqual({ from: 14, to: 14 });
  });

  test('a button takes the place of a value that was only begun', async () => {
    const field = await show();
    await type(field, 'Hallo {');
    all(field, '.tools button').find((one) => one.getAttribute('aria-label') === '{time} invoegen')!.click();
    await settle(field);
    expect(shown(field)).toBe('Hallo {time}|');
  });
});

describe('what is wrong', () => {
  test('stands as text in what describes the field', async () => {
    const field = await show({ text: 'Hallo }', help: 'Hooguit twee regels.' });
    const said = 'Regel 1, teken 7: Deze accolade sluit niets. Wil je een accolade laten zien, typ hem dan dubbel.';
    expect(described(field)).toBe(`${said} Hooguit twee regels.`);
    expect(area(field).getAttribute('aria-invalid')).toBe('true');
    expect(inside(field, '#problem').getAttribute('aria-live')).toBe('polite');
    await type(field, 'Hallo');
    expect([described(field), area(field).getAttribute('aria-invalid')]).toEqual(['Hooguit twee regels.', 'false']);
  });

  test('comes before what is only unknown, and that does not make the text invalid', async () => {
    const field = await show({ text: '{gretting} }' });
    expect(described(field)).toContain('Deze accolade sluit niets.');
    await type(field, '{gretting} en {kelder}!');
    expect(described(field)).toBe('Regel 1, teken 2: gretting is hier geen waarde. Bedoelde je greeting?');
    expect(area(field).getAttribute('aria-invalid')).toBe('false');
  });

  test('is also a number that counts as a thousand times less than it looks', async () => {
    const field = await show({ text: '{if buiten > 6.000}boven{end}' });
    expect(described(field)).toContain('Regel 1, teken 14: 6.000 telt hier als 6. Bedoelde je 6000?');
    expect([area(field).getAttribute('aria-invalid'), inside(field, '#problem mh-icon').getAttribute('name')]).toEqual(['false', 'info']);
    // a name that is not there comes first
    field.text = '{if buitn > 6.000}boven{end}';
    await settle(field);
    expect(described(field)).toContain('buitn is hier geen waarde. Bedoelde je buiten?');
  });

  test('is also a word that only holds in the language of this screen', async () => {
    const field = await show({ text: '{if day = "dinsdag"}vuilnis{end}' });
    expect(described(field)).toContain('Regel 1, teken 11: "dinsdag" klopt alleen op een scherm in deze taal. Vergelijk liever weekday.');
    expect(area(field).getAttribute('aria-invalid')).toBe('false');
  });

  test('is a text that is too long, of its place or as a plain name', async () => {
    const field = await show({ place: 'title', plainMax: 60, text: 'a'.repeat(61) });
    expect(described(field)).toContain('Zonder waarden hooguit 60 tekens; dit zijn er 61.');
    await type(field, `{time}${'a'.repeat(VALUE_TEXT_LIMITS.length.title)}`);
    expect(described(field)).toContain('Hooguit 120 tekens; dit zijn er 126.');
  });

  test('waits a second while a value is being typed', async () => {
    const field = await show();
    await type(field, 'Hallo {ac');
    expect(described(field)).toBe('');
    expect(area(field).getAttribute('aria-invalid')).toBe('false');
    vi.advanceTimersByTime(900);
    await type(field, 'Hallo {acc');
    vi.advanceTimersByTime(900);
    await settle(field);
    expect(described(field)).toBe('');
    vi.advanceTimersByTime(100);
    await settle(field);
    expect(described(field)).toContain('de accolade aan het eind ontbreekt');
    // what is wrong somewhere else does not come and go with it
    await type(field, '} {ac');
    expect(described(field)).toContain('Deze accolade sluit niets.');
  });

  test('does not wait once the field is left', async () => {
    const field = await show();
    await type(field, 'Hallo {ac');
    area(field).dispatchEvent(new FocusEvent('blur'));
    await settle(field);
    expect(described(field)).toContain('de accolade aan het eind ontbreekt');
  });

  test('tells the window at once whether the text can be stored', async () => {
    const field = await show();
    const seen = record<{ blocks: boolean }>(field, 'check');
    await type(field, 'Hallo {ac');
    await type(field, 'Hallo {acc');
    expect(seen).toEqual([{ blocks: true }]);
    await type(field, 'Hallo {acc}');
    expect(seen).toEqual([{ blocks: true }, { blocks: false }]);
    const holder = document.createElement('div');
    const first = record<{ blocks: boolean }>(holder, 'check');
    const wrong = document.createElement('mh-value-text-field') as Field;
    wrong.text = '}';
    holder.append(wrong);
    document.body.append(holder);
    await settle(wrong);
    expect(first).toEqual([{ blocks: true }]);
  });

  test('says that the text is not stored yet, where every letter is', async () => {
    const field = await show({ text: '}', direct: true });
    expect(described(field)).toMatch(/dubbel\. De tekst wordt bewaard zodra hij klopt\.$/);
    await type(field, '{gretting}!');
    expect(described(field)).toBe('Regel 1, teken 2: gretting is hier geen waarde. Bedoelde je greeting?');
  });

  test('what is unknown in a condition is told as soon as there is one', async () => {
    const unknown = 'Is een waarde onbekend, dan geldt hier {else}. (Bij ‘Tonen als’ blijft een tegel dan staan.)';
    const field = await show({ text: '{time} {{if}}' });
    expect(words(field.shadowRoot!.querySelector('.unknown'))).toBe('');
    for (const text of ['{if ', '{if day}x{end}|', 'x{elif }']) {
      await type(field, text);
      expect([text, words(field.shadowRoot!.querySelector('.unknown'))]).toEqual([text, unknown]);
    }
  });
});

test('in English', async () => {
  const field = await show({ t: en, scope: scopeOf({ t: en }), text: '{gretting}' });
  expect(described(field)).toBe('Line 1, character 2: gretting is not a value here. Did you mean greeting?');
  await type(field, '{buiten');
  expect([words(all(field, '[role="option"]')[0]), words(inside(field, '[role="status"]'))]).toEqual([':number} number only 11.4', '5 choices']);
  expect(words(inside(field, '.tools button'))).toBe('Complete Alt+↓');
});

test('every control has a name and every row and button a target of its own', async () => {
  const field = await show();
  await type(field, '{');
  for (const control of all(field, 'button, summary, [role="option"], [role="listbox"]')) expect((control.getAttribute('aria-label') ?? words(control)).length).toBeGreaterThan(0);
  expect(all(field, '.tools button').every((one) => one.classList.contains('hit'))).toBe(true);
});

test('no timer and no listener is left behind', async () => {
  const field = await show();
  await type(field, '{b');
  const before = vi.getTimerCount();
  expect(before).toBe(1);
  field.remove();
  expect(vi.getTimerCount()).toBe(0);
  expect(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))).not.toThrow();
});

describe('a condition by itself', () => {
  const asked = (text = ''): Promise<Field> => show({ text, condition: true });

  test('is written without braces, with the button to fill in and nothing else beside it', async () => {
    const field = await asked('hour > 9');
    expect(area(field).value).toBe('hour > 9');
    expect(all(field, '.tools button').map(words)).toEqual(['Aanvullen Alt+↓']);
    expect(field.shadowRoot!.querySelector('details')).toBeNull();
    expect(described(field)).toBe('');
  });

  test('offers what goes in a condition, and goes on after a space', async () => {
    const field = await asked();
    const texts = record<{ text: string }>(field, 'input');
    await type(field, 'hou');
    expect(options(field)[0]).toMatch(/^hour /);
    await press(field, 'Enter');
    expect(area(field).value).toMatch(/^hour/);
    expect(texts.at(-1)!.text).toBe(area(field).value);
    await type(field, 'hour |');
    expect(options(field)[0]).toMatch(/^> /);
    await press(field, 'Escape');
    expect(list(field)).toBeNull();
    await type(field, '');
    await openWithKeys(field);
    expect(options(field).some((option) => option.startsWith('hour '))).toBe(true);
  });

  test('says at which letter it cannot be read, once it is not being typed any more', async () => {
    const field = await asked();
    const blocks = record<{ blocks: boolean }>(field, 'check');
    await type(field, 'hour > ');
    expect(described(field)).toBe('');
    expect(blocks).toEqual([{ blocks: true }]);
    vi.advanceTimersByTime(1000);
    await settle(field);
    expect(described(field)).toMatch(/^Regel 1, teken \d: /);
    expect(area(field).getAttribute('aria-invalid')).toBe('true');
    await type(field, '');
    expect([described(field), blocks.at(-1)]).toEqual(['', { blocks: false }]);
  });

  test('says what is not there, at the word itself', async () => {
    const field = await asked('huor > 9');
    expect(described(field)).toBe('Regel 1, teken 1: huor is hier geen waarde. Bedoelde je hour?');
    expect(area(field).getAttribute('aria-invalid')).toBe('false');
  });
});
