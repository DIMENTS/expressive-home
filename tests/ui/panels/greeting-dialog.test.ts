// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Slots, ValueText } from '../../../src/value-text/types';
import { createTranslate } from '../../../src/i18n';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { MhGreetingDialog } from '../../../src/ui/panels/greeting-dialog';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';
import { buttonIn, pickDevice, textHouse, words } from '../../helpers/text-house';

const EVENING = new Date(2026, 10, 24, 19, 8);
const SLOTS: Slots = { buiten: { deviceId: 'out' }, accu: { deviceId: 'accu' } };
const OWN: ValueText = { text: '{greeting}. Buiten {buiten:number}°, accu {accu}', slots: SLOTS };

beforeEach(() => { vi.useFakeTimers({ now: EVENING, toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

/** Lets everything inside draw, also what only then puts the focus somewhere. */
const drawn = async (element: MhGreetingDialog): Promise<void> => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };

async function show(props: Partial<MhGreetingDialog> = {}, house = textHouse(), open = true) {
  const element = await mount<MhGreetingDialog>('mh-greeting-dialog', { ctx: house.ctx, ...props });
  const [confirms, cancels] = [record<ValueText | null>(element, 'confirm'), record(element, 'cancel')];
  if (open) element.open = true;
  await drawn(element);
  const dialog = deep(element, 'mh-dialog') as MhDialog;
  // there once it has been open
  const fieldOf = () => deep(element, 'mh-value-text-field') as MhValueTextField;
  const areaOf = () => fieldOf().shadowRoot!.querySelector('textarea')!;
  return {
    ...house, element, confirms, cancels, dialog,
    get field() { return fieldOf(); },
    get area() { return areaOf(); },
    type: async (marked: string) => {
      const area = areaOf();
      const caret = marked.indexOf('|');
      area.focus();
      area.value = marked.replace('|', '');
      area.setSelectionRange(caret === -1 ? area.value.length : caret, caret === -1 ? area.value.length : caret);
      area.dispatchEvent(new Event('input', { bubbles: true }));
      await drawn(element);
    },
    push: async (name: string) => { buttonIn(element, name).click(); await drawn(element); },
    pick: async (deviceId: string, capabilityId?: string) => { await pickDevice(element, deviceId, capabilityId); await drawn(element); },
    preview: () => [...element.shadowRoot!.querySelectorAll('.preview p')].map(words),
    slots: () => deepAll(deep(element, 'mh-value-slots'), '[data-slot] .text').map(words),
    picker: () => deepAll(element, 'mh-slot-picker')[0],
    /** The text with a | where the caret is. */
    shown: () => { const area = areaOf(); return `${area.value.slice(0, area.selectionStart)}|${area.value.slice(area.selectionStart)}`; },
  };
}
const focused = (): Element | undefined => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

describe('the text', () => {
  test('is the own one of the dashboard, with its devices', async () => {
    const { dialog, field, slots, element } = await show({ greeting: OWN });
    expect([dialog.open, dialog.form, dialog.wide, dialog.heading]).toEqual([true, true, true, 'Begroeting']);
    expect([field.label, field.text, field.place]).toEqual(['Tekst', OWN.text, 'greeting']);
    expect(field.help).toBe('Op het dashboard hooguit twee regels; de voorlezer hoort de hele tekst.');
    expect(slots()).toEqual(['buiten: Buitensensor Tuin', 'accu: Accu Garage']);
    expect(words(element.shadowRoot!.querySelector('.lead'))).toContain('Wat er boven het dashboard staat.');
  });

  test('is empty without one, with what stands there now as its example', async () => {
    const { field, preview } = await show();
    expect([field.text, field.placeholder]).toEqual(['', 'Goedenavond']);
    expect(preview()).toEqual(['Goedenavond', 'Om 8 uur: Goedemorgen']);
  });

  test('another dashboard follows the Overview, and shows what stands there', async () => {
    const { field, preview, confirms, push } = await show({ follows: true, overview: OWN });
    expect([field.text, field.placeholder]).toEqual(['', 'Goedenavond. Buiten 11,4°, accu 76%']);
    expect(field.help).toBe('Zonder eigen begroeting volgt dit dashboard het Overzicht. Op het dashboard hooguit twee regels; de voorlezer hoort de hele tekst.');
    expect(preview()[0]).toBe('Goedenavond. Buiten 11,4°, accu 76%');
    // its devices are not those of the text that is written here
    await push('Bewaren');
    expect(confirms).toEqual([null]);
  });

  test('has the focus when it opens, also when it was never drawn before', async () => {
    const { area } = await show();
    expect(deepActiveElement()).toBe(area);
    document.body.replaceChildren();
    const { ctx } = textHouse();
    const element = await mount<MhGreetingDialog>('mh-greeting-dialog', { ctx, open: true });
    await drawn(element);
    expect(focused()).toBe(deep(element, 'mh-value-text-field'));
  });

  test('begins afresh each time it opens, and fades out as it was', async () => {
    const { element, field, type } = await show({ greeting: OWN });
    await type('Hallo');
    element.open = false;
    element.greeting = null;
    await drawn(element);
    expect(field.text).toBe('Hallo');
    element.open = true;
    await drawn(element);
    expect(field.text).toBe('');
  });
});

describe('done', () => {
  test('gives the text and its devices, and only those it names', async () => {
    const { confirms, type, push, field } = await show({ greeting: OWN });
    await push('Bewaren');
    await type('Hallo, {accu}');
    // Enter does the same
    key(field.shadowRoot!.querySelector('textarea')!, 'Enter');
    await type('Hallo {{jij}}');
    await push('Bewaren');
    expect(confirms).toEqual([OWN, { text: 'Hallo, {accu}', slots: { accu: SLOTS['accu'] } }, { text: 'Hallo {{jij}}' }]);
  });

  test('with nothing written is no greeting of its own', async () => {
    const { confirms, type, push } = await show({ greeting: OWN });
    await type('  ');
    await push('Bewaren');
    expect(confirms).toEqual([null]);
  });

  test('is not possible with a text that cannot be read or is too long, but with one that is not known yet it is', async () => {
    const { confirms, element, type, push, area } = await show();
    const save = () => buttonIn(element, 'Bewaren').disabled;
    expect(save()).toBe(false);
    for (const wrong of ['Hallo }', '{if day}x', 'x'.repeat(161)]) {
      await type(wrong);
      expect([wrong, save()]).toEqual([wrong, true]);
      key(area, 'Enter');
      await push('Bewaren');
    }
    expect(confirms).toEqual([]);
    await type('Hallo {kelder}');
    expect(save()).toBe(false);
    await push('Bewaren');
    expect(confirms).toEqual([{ text: 'Hallo {kelder}' }]);
  });

  test('is judged afresh when the window opens again, also with a stored text that cannot be read', async () => {
    const { element, type, preview } = await show({ greeting: OWN });
    const save = () => buttonIn(element, 'Bewaren').disabled;
    const again = async (greeting: ValueText | null) => {
      element.open = false;
      element.greeting = greeting;
      await drawn(element);
      element.open = true;
      await drawn(element);
      return save();
    };
    await type('Hallo }');
    expect(save()).toBe(true);
    expect(await again(OWN)).toBe(false);
    expect(await again({ text: 'Hallo }' })).toBe(true);
    expect(preview()[0]).toBe('Goedenavond');
    expect(await again({ text: 'Hallo }' })).toBe(true);
    expect(await again(null)).toBe(false);
  });

  test('back to default is null', async () => {
    const { confirms, push } = await show({ greeting: OWN });
    await push('Standaard terugzetten');
    expect(confirms).toEqual([null]);
  });

  test('cancelling and Escape change nothing', async () => {
    const { confirms, cancels, push, area } = await show({ greeting: OWN });
    await push('Annuleren');
    expect(cancels).toHaveLength(1);
    key(area, 'Escape');
    expect([cancels.length, confirms.length]).toEqual([2, 0]);
  });

  test('Escape in the list of what can be filled in only closes that', async () => {
    const { cancels, type, area } = await show();
    await type('Hallo {');
    key(area, 'Escape');
    expect(cancels).toEqual([]);
  });
});

describe('the example', () => {
  test('is the text now, at eight, and while its first device cannot be reached', async () => {
    const { preview, element } = await show({ greeting: OWN });
    expect(words(element.shadowRoot!.querySelector('.preview h3'))).toBe('Voorbeeld');
    expect(preview()).toEqual(['Goedenavond. Buiten 11,4°, accu 76%', 'Om 8 uur: Goedemorgen. Buiten 11,4°, accu 76%', 'Buitensensor onbereikbaar: Goedenavond. Buiten –°, accu 76%']);
  });

  test('goes along with what is typed and with the values', async () => {
    const { preview, type, change, element } = await show({ greeting: OWN });
    change('accu', 'measure_battery', 42);
    await drawn(element);
    expect(preview()[0]).toBe('Goedenavond. Buiten 11,4°, accu 42%');
    await type('Accu {accu}');
    expect(preview()).toEqual(['Accu 42%', 'Om 8 uur: Accu 42%', 'Accu onbereikbaar: Accu –']);
    await type('Hallo');
    expect(preview()).toEqual(['Hallo', 'Om 8 uur: Hallo']);
  });

  test('stays what it was while the text cannot be read, and is the usual one when nothing comes out', async () => {
    const { preview, type } = await show({ greeting: OWN });
    await type('Accu {accu}');
    await type('Accu {accu} {bui');
    expect(preview()[0]).toBe('Accu 76%');
    await type('{if hour > 22}Welterusten{end}');
    expect(preview()).toEqual(['Goedenavond', 'Om 8 uur: Goedemorgen']);
  });

  test('passes the hour', async () => {
    const { preview, element } = await show({ greeting: { text: 'Het is {time}' } });
    expect(preview()).toEqual(['Het is 19:08', 'Om 8 uur: Het is 08:00']);
    await vi.advanceTimersByTimeAsync(60_000);
    await drawn(element);
    expect(preview()[0]).toBe('Het is 19:09');
  });

  test('hears of nothing while it is closed', async () => {
    const house = textHouse();
    const listen = vi.spyOn(house.store, 'subscribeDevice');
    const { element } = await show({ greeting: OWN }, house, false);
    expect(listen).not.toHaveBeenCalled();
    element.open = true;
    await drawn(element);
    expect(listen).toHaveBeenCalled();
  });
});

describe('a device', () => {
  test('is added where the caret was, in the same window, and typing goes on behind it', async () => {
    const { type, push, pick, picker, shown, area, dialog, slots } = await show();
    await type('Buiten |°, dag');
    await push('Apparaat toevoegen');
    expect([dialog.heading, deepAll(document, 'mh-dialog').length]).toEqual(['Kies een apparaat', 1]);
    expect(deepAll(dialog, 'mh-button[slot="actions"]').map(words)).toEqual(['Terug']);
    // the text itself waits out of sight, for the keyboard and the screen reader too
    expect(['mh-value-text-field', 'mh-value-slots', '.preview'].map((part) => deep(dialog, part).closest('[hidden]') !== null)).toEqual([true, true, true]);
    expect(focused()).toBe(deep(picker()!, 'mh-text-field.search'));
    await pick('out');
    expect(picker()).toBeUndefined();
    expect(shown()).toBe('Buiten {buitensensor}|°, dag');
    expect(deepActiveElement()).toBe(area);
    expect(slots()).toEqual(['buitensensor: Buitensensor Tuin']);
  });

  test('can be chosen from the list of what can be filled in', async () => {
    const { type, area, pick, picker, shown, confirms, push, element } = await show();
    await type('Accu {ac');
    key(area, 'ArrowUp');
    await drawn(element);
    key(area, 'Enter');
    await drawn(element);
    expect(picker()).toBeDefined();
    await pick('accu');
    expect(shown()).toBe('Accu {accu}|');
    await push('Bewaren');
    expect(confirms).toEqual([{ text: 'Accu {accu}', slots: { accu: { deviceId: 'accu' } } }]);
  });

  test('is chosen for a name that was typed', async () => {
    const { type, push, pick, slots, area, preview } = await show();
    await type('Buiten {buiten:number}°');
    expect(slots()).toEqual(['buiten: Nog geen apparaat gekozen']);
    await push('Kiezen · buiten');
    await pick('out');
    expect([area.value, slots(), preview()[0]]).toEqual(['Buiten {buiten:number}°', ['buiten: Buitensensor Tuin'], 'Buiten 11,4°']);
    // back in the row it was about
    expect(focused()).toBe(buttonIn(document.body, 'buiten wijzigen'));
  });

  test('gets another name in the text too', async () => {
    const { push, picker, area, element, slots } = await show({ greeting: OWN });
    await push('buiten wijzigen');
    deep(picker()!, '.name').dispatchEvent(new CustomEvent('input', { detail: { value: 'tuin' }, bubbles: true, composed: true }));
    await drawn(element);
    await push('Terug');
    expect([area.value, slots()[0]]).toEqual(['{greeting}. Buiten {tuin:number}°, accu {accu}', 'tuin: Buitensensor Tuin']);
    expect(focused()).toBe(buttonIn(element, 'tuin wijzigen'));
  });

  test('that goes leaves the focus on what adds one', async () => {
    const { push, element, slots } = await show({ greeting: OWN });
    await push('accu wijzigen');
    await push('Weghalen');
    expect(slots()).toEqual(['buiten: Buitensensor Tuin']);
    expect(focused()).toBe(buttonIn(element, 'Apparaat toevoegen'));
  });

  test('is not needed after all: back to the row it was about, with Escape too, and to the text it came from', async () => {
    const { push, picker, type, area, element, cancels, shown } = await show({ greeting: OWN });
    await push('accu wijzigen');
    await push('Terug');
    expect(focused()).toBe(buttonIn(element, 'accu wijzigen'));
    await push('accu wijzigen');
    key(deep(picker()!, 'mh-text-field.search').shadowRoot!.querySelector('input')!, 'Escape');
    await drawn(element);
    expect([picker(), cancels]).toEqual([undefined, []]);
    expect(focused()).toBe(buttonIn(element, 'accu wijzigen'));
    await push('Apparaat toevoegen');
    await push('Terug');
    expect(focused()).toBe(buttonIn(element, 'Apparaat toevoegen'));

    await type('Hallo { daar|');
    await type('Hallo {| daar');
    key(area, 'ArrowUp');
    await drawn(element);
    key(area, 'Enter');
    await drawn(element);
    await push('Terug');
    expect([deepActiveElement(), shown()]).toEqual([area, 'Hallo {| daar']);
  });

  test('a tap beside the window closes it, also while a device is chosen; and it opens with the text', async () => {
    const { push, dialog, cancels, element, picker, field } = await show({ greeting: OWN });
    await push('Apparaat toevoegen');
    dialog.shadowRoot!.querySelector<HTMLElement>('.scrim')!.click();
    expect(cancels).toHaveLength(1);
    element.open = false;
    await drawn(element);
    element.open = true;
    await drawn(element);
    expect([picker(), focused()]).toEqual([undefined, field]);
  });
});

test('what lies on the window has another colour than it, and so has what lies on that', () => {
  const css = MhGreetingDialog.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  const rule = /\.stand, mh-slot-picker\s*\{([^}]*)\}/.exec(css)![1]!;
  const colours = Object.fromEntries([...rule.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)/g)].map(([, name, value]) => [name, value]));
  expect(colours).toEqual({ 'field-bg': 'c-surface', 'sheet-row-bg': 'c-surface', 'sheet-bg': 'dialog-bg', 'tile-icon-bg': 'dialog-bg' });
});

test('follows the language of the page', async () => {
  const house = textHouse();
  const { dialog, field, preview } = await show({ greeting: OWN }, { ...house, ctx: { ...house.ctx, t: createTranslate('en') } });
  expect([dialog.heading, field.label, preview()[1]]).toEqual(['Greeting', 'Text', 'At 8 o’clock: Good morning. Buiten 11.4°, accu 76%']);
});
