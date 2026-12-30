// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { Slots } from '../../../src/value-text/types';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/panels/value-slots';
import type { MhSlotPicker, MhValueSlots } from '../../../src/ui/panels/value-slots';
import { device } from '../../helpers/build';
import { deep, deepAll } from '../../helpers/deep';
import { mount, record, settle } from '../../helpers/mount';
import { buttonIn, offered, pickDevice, textHouse, words } from '../../helpers/text-house';

afterEach(() => { document.body.replaceChildren(); });

const OUT: Slots = { buiten: { deviceId: 'out' } };
const BOTH: Slots = { accu: { deviceId: 'accu' }, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' } };
const EIGHT = [...'abcdefgh'];
const eight: Slots = Object.fromEntries(EIGHT.map((name) => [name, { deviceId: 'out' }]));
const textOf = (names: readonly string[]): string => names.map((name) => `{${name}}`).join(' ');

/** The button inside one of ours that really has the focus. */
const focused = (): Element | undefined => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

describe('the devices in a text', () => {
  const show = async (text: string, slots: Slots, props: Partial<MhValueSlots> = {}, more = textHouse()) => {
    const element = await mount<MhValueSlots>('mh-value-slots', { ctx: more.ctx, text, slots, ...props });
    const rows = () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[data-slot]')];
    return { ...more, element, rows, said: () => rows().map((row) => words(row.querySelector('.text'))), picks: record<{ name: string | null }>(element, 'pick-slot') };
  };

  test('stand there by the name they have in it, with their own name and room, in the order of the text', async () => {
    const { element, said } = await show('Buiten {buiten:number}°, accu {accu}', BOTH);
    expect(said()).toEqual(['buiten: Buitensensor · Vochtigheid Tuin', 'accu: Accu Garage']);
    expect(words(element.shadowRoot!.querySelector('h3'))).toBe('Apparaten in deze tekst');
  });

  test('one that is in no room says so, and one without a name of its own too', async () => {
    const { said } = await show('{lamp} {x}', { lamp: { deviceId: 'lamp' }, x: { deviceId: 'nameless' } }, {}, textHouse([device({ id: 'nameless', name: ' ' })]));
    expect(said()).toEqual(['lamp: Leeslamp Zonder ruimte', 'x: Naamloos apparaat Zonder ruimte']);
  });

  test('a name without a device stands there too', async () => {
    const { said, rows, picks } = await show('{kelder} {buiten}', OUT);
    expect(said()).toEqual(['kelder: Nog geen apparaat gekozen', 'buiten: Buitensensor Tuin']);
    expect(words(rows()[0]!.querySelector('mh-button'))).toBe('Kiezen');
    rows()[0]!.querySelector('mh-button')!.click();
    expect(picks).toEqual([{ name: 'kelder' }]);
  });

  test('what the text no longer names is gone, but nothing goes while the text cannot be read', async () => {
    expect((await show('{accu}', BOTH)).said()).toEqual(['accu: Accu Garage']);
    expect((await show('Hallo', BOTH)).said()).toEqual([]);
    expect((await show('{accu} {bui', BOTH)).said()).toEqual(['accu: Accu Garage', 'buiten: Buitensensor · Vochtigheid Tuin']);
  });

  test('a device that is gone keeps the name it had', async () => {
    const house = textHouse();
    house.ctx.names = () => ({ old: 'Weerstation', 'old/measure_rain': 'Regen' });
    const { said } = await show('{weer} {weg}', { weer: { deviceId: 'old', capabilityId: 'measure_rain' }, weg: { deviceId: 'older' } }, {}, house);
    expect(said()).toEqual(['weer: Weerstation · Regen Apparaat verdwenen', 'weg: Apparaat verdwenen']);
  });

  test('each can be changed, and one can be added', async () => {
    const { element, rows, picks } = await show('{buiten} {accu}', BOTH);
    expect(rows().map((row) => [words(row.querySelector('mh-button')), row.querySelector('mh-button')!.getAttribute('label')])).toEqual([['Wijzigen', 'buiten wijzigen'], ['Wijzigen', 'accu wijzigen']]);
    buttonIn(element, 'accu wijzigen').click();
    buttonIn(element, 'Apparaat toevoegen').click();
    expect(picks).toEqual([{ name: 'accu' }, { name: null }]);
  });

  test('with eight there is no room for another, and it says so', async () => {
    const seven = EIGHT.slice(1);
    const less = await show(textOf(seven), eight);
    expect(buttonIn(less.element, 'Apparaat toevoegen').disabled).toBe(false);
    expect(words(less.element.shadowRoot!)).not.toContain('Hooguit');

    const { element, picks } = await show(textOf(EIGHT), eight);
    expect(buttonIn(element, 'Apparaat toevoegen').disabled).toBe(true);
    expect(words(element.shadowRoot!)).toContain('Hooguit 8 apparaten in één tekst.');
    buttonIn(element, 'Apparaat toevoegen').click();
    expect(picks).toEqual([]);

    // a ninth name can be typed, but would not be stored with a device
    const more = await show(textOf([...EIGHT, 'kelder']), eight);
    expect(more.rows().map((row) => row.querySelector<HTMLElement & { disabled: boolean }>('mh-button')!.disabled)).toEqual([...EIGHT.map(() => false), true]);
    // and a name that waits for its device takes the last place
    const waits = await show(textOf([...seven, 'kelder']), eight);
    expect(waits.rows().at(-1)!.querySelector<HTMLElement & { disabled: boolean }>('mh-button')!.disabled).toBe(false);
    expect(buttonIn(waits.element, 'Apparaat toevoegen').disabled).toBe(true);
  });

  test('the focus goes to the row of a name, or to what adds one', async () => {
    const { element } = await show('{buiten} {accu}', BOTH);
    await element.focusOn('accu');
    expect(focused()).toBe(buttonIn(element, 'accu wijzigen'));
    await element.focusOn('weg');
    expect(focused()).toBe(buttonIn(element, 'Apparaat toevoegen'));
    element.text = '{buiten} {nieuw}';
    void element.focusOn('nieuw');
    await settle(element);
    await settle(element);
    expect(focused()?.closest('[data-slot]')?.getAttribute('data-slot')).toBe('nieuw');
  });

  test('another name of a device shows at once', async () => {
    const { element, said, store, flush } = await show('{buiten}', OUT);
    const now = store.getSnapshot()!;
    store.load({ ...now, devices: { ...now.devices, out: { ...now.devices['out']!, name: 'Tuinsensor' } } });
    flush();
    await settle(element);
    expect(said()).toEqual(['buiten: Tuinsensor Tuin']);
  });
});

describe('choosing a device', () => {
  const show = async (props: Partial<MhSlotPicker> = {}, house = textHouse()) => {
    const element = await mount<MhSlotPicker>('mh-slot-picker', { ctx: house.ctx, text: 'Buiten {buiten:number}°', slots: OUT, ...props });
    const set = record<{ text: string; slots: Slots }>(element, 'slots');
    const back = record<{ name: string | null; caret?: number }>(element, 'back');
    const field = () => element.shadowRoot!.querySelector('.name') as HTMLElement & { value: string; state: string; help: string } | null;
    const type = async (value: string) => { field()!.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await settle(element); };
    return { ...house, element, set, back, field, type };
  };

  test('for a new one puts it in the text, with a name made of its own', async () => {
    const { element, set, back, field } = await show({ name: null, at: { from: 6, to: 6 } });
    expect(field()).toBeNull();
    await pickDevice(element, 'accu');
    expect(set).toEqual([{ text: 'Buiten{accu} {buiten:number}°', slots: { ...OUT, accu: { deviceId: 'accu' } } }]);
    // typing goes on behind it
    expect(back).toEqual([{ name: 'accu', caret: 12 }]);
  });

  test('takes the place of what was being typed, and in a condition is a word', async () => {
    const value = await show({ name: null, text: 'Hallo {ac', slots: {}, at: { from: 6, to: 9 } });
    await pickDevice(value.element, 'accu');
    expect([value.set[0]!.text, value.back[0]!.caret]).toEqual(['Hallo {accu}', 12]);
    const condition = await show({ name: null, text: '{if ac}x{end}', slots: {}, at: { from: 4, to: 6 } });
    await pickDevice(condition.element, 'accu');
    expect(condition.set[0]!.text).toBe('{if accu }x{end}');
  });

  test('without a place it comes at the end', async () => {
    const { element, set } = await show({ name: null });
    await pickDevice(element, 'lamp');
    expect(set[0]!.text).toBe('Buiten {buiten:number}°{leeslamp}');
  });

  test('can be about one of its values', async () => {
    const { element, set } = await show({ name: null });
    await pickDevice(element, 'lamp', 'dim');
    expect(set[0]!.slots['leeslamp']).toEqual({ deviceId: 'lamp', capabilityId: 'dim' });
  });

  test('the name is never one that is in the text already, and what the text no longer names makes room', async () => {
    const { element, set } = await show({ name: null, text: '{accu} {leeslamp}', slots: { accu: { deviceId: 'out' }, oud: { deviceId: 'out' } } });
    await pickDevice(element, 'accu');
    expect(set[0]).toEqual({ text: '{accu} {leeslamp}{accu2}', slots: { accu: { deviceId: 'out' }, accu2: { deviceId: 'accu' } } });
  });

  test('for a name that was typed only gives it a device', async () => {
    const { element, set, back } = await show({ name: 'kelder', text: '{kelder} {buiten}' });
    await pickDevice(element, 'lamp');
    expect(set).toEqual([{ text: '{kelder} {buiten}', slots: { ...OUT, kelder: { deviceId: 'lamp' } } }]);
    expect(back).toEqual([{ name: 'kelder' }]);
  });

  test('another device keeps the name', async () => {
    const { element, set, back } = await show({ name: 'buiten' });
    expect(words(element.shadowRoot!.querySelector('.row .text'))).toBe('buiten: Buitensensor Tuin');
    await pickDevice(element, 'lamp');
    expect(set).toEqual([{ text: 'Buiten {buiten:number}°', slots: { buiten: { deviceId: 'lamp' } } }]);
    expect(back).toEqual([{ name: 'buiten' }]);
  });

  test('another name goes along in the text, as it is typed', async () => {
    const { element, set, field, type, back } = await show({ name: 'buiten', text: '{if buiten.measure_temperature < 5}Koud{end} {buiten} buiten {accu}', slots: BOTH });
    expect([field()!.value, field()!.help]).toEqual(['buiten', 'Kleine letters, cijfers en _. In de tekst staat dan {buiten}.']);
    await type('tuin');
    expect(set).toEqual([{ text: '{if tuin.measure_temperature < 5}Koud{end} {tuin} buiten {accu}', slots: { accu: BOTH['accu'], tuin: BOTH['buiten'] } }]);
    expect([field()!.value, field()!.help]).toEqual(['tuin', 'Kleine letters, cijfers en _. In de tekst staat dan {tuin}.']);
    await type('tuin2');
    expect(set[1]!.text).toContain('{tuin2} buiten {accu}');
    // going back is about the name it has now
    element.back();
    expect(back).toEqual([{ name: 'tuin2' }]);
  });

  test('a name that cannot be says why, and leaves the text as it was', async () => {
    const { set, field, type } = await show({ name: 'buiten', text: '{buiten} {accu} {kelder}', slots: BOTH });
    for (const [name, why] of [
      ['', 'Geef een naam.'], ['Tuin', 'Begin met een kleine letter; daarna kleine letters, cijfers en _.'], ['time', 'Deze naam heeft al een vaste betekenis.'],
      ['dim', 'Zo heet al een waarde van een apparaat.'], ['accu', 'Deze naam staat al in de tekst.'], ['kelder', 'Deze naam staat al in de tekst.'],
    ]) {
      await type(name!);
      expect([name, field()!.state, field()!.help]).toEqual([name, 'error', why]);
      expect(field()!.value).toBe(name);
    }
    expect(set).toEqual([]);
    await type('buiten');
    expect([field()!.state, set]).toEqual(['idle', []]);
  });

  test('Enter behind the name is done, unless it cannot be one', async () => {
    const { field, type, back } = await show({ name: 'buiten' });
    const enter = () => field()!.dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
    await type('Tuin');
    enter();
    expect(back).toEqual([]);
    await type('tuin');
    enter();
    expect(back).toEqual([{ name: 'tuin' }]);
  });

  test('a device that goes takes its values out of the text', async () => {
    const { element, set, back } = await show({ name: 'buiten', text: 'Buiten {buiten:number}° en { buiten.measure_humidity }, accu {accu} {{buiten}}', slots: BOTH });
    buttonIn(element, 'Weghalen').click();
    expect(set).toEqual([{ text: 'Buiten ° en , accu {accu} {{buiten}}', slots: { accu: BOTH['accu'] } }]);
    expect(back).toEqual([{ name: 'buiten' }]);
  });

  test('but not out of a condition, for the rest depends on it', async () => {
    const { element, set } = await show({ name: 'buiten', text: '{if buiten}{buiten}{end}' });
    buttonIn(element, 'Weghalen').click();
    expect(set).toEqual([{ text: '{if buiten}{end}', slots: {} }]);
    const nothing = await show({ name: 'buiten', text: '{if buiten}ja{end}', slots: {} });
    expect(buttonIn(nothing.element, 'Weghalen').disabled).toBe(true);
  });

  test('the devices can be searched, and say what they show now', async () => {
    const { element, change } = await show({ name: null });
    expect(offered(element)).toEqual(['Accu', 'Buitensensor', 'Leeslamp']);
    const list = deep(element, 'mh-device-list') as HTMLElement & { updateComplete: Promise<unknown> };
    list.shadowRoot!.querySelector<HTMLElement>('[data-device="out"] .row-main')!.click();
    await settle(element);
    await settle(list);
    const values = () => deepAll(list, '.value .grow').map(words);
    expect(values()).toEqual(['Hoofdwaarde · 11,4 °C', 'Temperatuur · 11,4 °C', 'Vochtigheid · 78%']);
    change('out', 'measure_temperature', 12);
    await settle(element);
    await settle(list);
    expect(values()[0]).toBe('Hoofdwaarde · 12 °C');

    deep(element, 'mh-text-field[type="search"]').dispatchEvent(new CustomEvent('input', { detail: { value: 'lees' }, bubbles: true, composed: true }));
    await settle(element);
    expect(offered(element)).toEqual(['Leeslamp']);
  });

  test('begins with the search, or with the name of what is there', async () => {
    const fresh = await show({ name: null });
    await fresh.element.focusFirst();
    expect(focused()).toBe(deep(fresh.element, 'mh-text-field[type="search"]'));
    const there = await show({ name: 'buiten' });
    await there.element.focusFirst();
    expect(focused()).toBe(there.field());
    const typed = await show({ name: 'kelder', text: '{kelder}' });
    await typed.element.focusFirst();
    expect(focused()).toBe(deep(typed.element, 'mh-text-field[type="search"]'));
  });

  test('nothing it does itself leaks out as the event of something else', async () => {
    const { element, type } = await show({ name: 'buiten' });
    const leaked = [...['input', 'expand', 'choose'].map((name) => record(element, name))];
    await type('tuin');
    deep(element, 'mh-text-field[type="search"]').dispatchEvent(new CustomEvent('input', { detail: { value: 'l' }, bubbles: true, composed: true }));
    await settle(element);
    await pickDevice(element, 'lamp');
    expect(leaked).toEqual([[], [], []]);
  });
});
