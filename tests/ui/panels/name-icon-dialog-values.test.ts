// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { Section } from '../../../src/dashboard/types';
import { createTranslate } from '../../../src/i18n';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import type { MhSwitch } from '../../../src/ui/parts/switch';
import { MhNameIconDialog } from '../../../src/ui/panels/name-icon-dialog';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import type { ValueText } from '../../../src/value-text/types';
import { cap, device } from '../../helpers/build';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';
import { buttonIn, pickDevice, textHouse, words } from '../../helpers/text-house';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 24, 19, 8), toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const drawn = async (element: MhNameIconDialog): Promise<void> => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };
const COUNTED: ValueText = { text: 'Licht: {on} van {count} aan' };

/** The lights of the house, one of the two on, as the app calls that section. */
const lamp = device({ id: 'dark', name: 'Hanglamp', deviceClass: 'light', caps: [cap('onoff', { title: 'Aan', type: 'boolean', setable: true, value: false })] });
const house = () => textHouse([lamp]);
function lights({ store }: ReturnType<typeof house>, partial: Partial<Section> = {}): Section {
  return { id: 'type:lights', kind: 'lights', titleKey: 'section.lights', tiles: ['lamp', 'dark'].flatMap((id) => tilesFor(store.getDevice(id)!)), name: null, icon: null, ...partial };
}

async function show(partial: Partial<Section> | null = {}, props: Partial<MhNameIconDialog> = {}, home = house()) {
  const section = partial && lights(home, partial);
  const element = await mount<MhNameIconDialog>('mh-name-icon-dialog', {
    ctx: home.ctx, heading: 'Naam en icoon', confirmLabel: 'Bewaren', namePlaceholder: section && section.kind !== 'own' ? 'Verlichting' : 'Bijvoorbeeld Buiten', icon: null, autoIcon: 'lightbulb',
    section, name: section?.name ?? '', value: section?.title ?? null, counter: section?.counter !== false, kindChoice: section ? 'none' : 'section', ...props,
  });
  const [confirms, cancels] = [record(element, 'confirm'), record(element, 'cancel')];
  element.open = true;
  await drawn(element);
  const field = () => deepAll(element, 'mh-value-text-field')[0] as MhValueTextField | undefined;
  const area = () => deep(element, 'textarea') as HTMLTextAreaElement;
  return {
    ...home, element, confirms, cancels, field, area,
    dialog: deep(element, 'mh-dialog') as MhDialog,
    type: async (text: string) => {
      area().focus();
      area().value = text;
      area().setSelectionRange(text.length, text.length);
      area().dispatchEvent(new Event('input', { bubbles: true }));
      await drawn(element);
    },
    push: async (name: string) => { buttonIn(element, name).click(); await drawn(element); },
    pick: async (deviceId: string, capabilityId?: string) => { await pickDevice(element, deviceId, capabilityId); await drawn(element); },
    counter: () => element.shadowRoot!.querySelector<MhSwitch>('mh-switch'),
    flip: async (checked: boolean) => { deep(element, 'mh-switch').dispatchEvent(new CustomEvent('change', { detail: { checked }, bubbles: true, composed: true })); await drawn(element); },
    slots: () => deepAll(element, '[data-slot] .text').map(words),
    again: async (next: Partial<MhNameIconDialog>) => { element.open = false; await drawn(element); Object.assign(element, next, { open: true }); await drawn(element); },
  };
}
const focused = (): Element | undefined => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

describe('the field', () => {
  test('is the one that fills in, only where there is a house to fill it in from', async () => {
    const { field, element, dialog, slots } = await show({ name: 'Buiten' });
    expect([field()!.label, field()!.icon, field()!.text, field()!.placeholder, field()!.place, field()!.plainMax, field()!.help]).toEqual(['Naam', 'edit', 'Buiten', 'Verlichting', 'title', 60, '']);
    expect(deepAll(element, 'mh-text-field').filter((one) => !one.closest('mh-icon-picker') && one.getAttribute('label') === 'Naam')).toEqual([]);
    // as small as for a name alone, with nothing but the buttons under the field beside it
    expect([dialog.wide, slots(), deepAll(element, 'mh-value-slots').length]).toEqual([false, [], 0]);
    const plain = await show({ name: 'Buiten' }, { ctx: null });
    expect([plain.field(), deep(plain.element, 'mh-text-field').getAttribute('label')]).toEqual([undefined, 'Naam']);
  });

  test('has the focus when the window opens, and begins afresh', async () => {
    const { area, type, again, field } = await show({ name: 'Buiten' });
    expect(deepActiveElement()).toBe(area());
    await type('Anders {time}');
    await again({ name: 'Buiten' });
    expect([field()!.text, focused()]).toEqual(['Buiten', field()]);
  });

  test('knows what the section counts, and follows the devices in the text', async () => {
    const { field, change, element, type } = await show({ title: { text: '{on}, {buiten}', slots: { buiten: { deviceId: 'out' } } } });
    const said = (name: string) => { const read = field()!.scope!.read(name); return read.kind === 'number' ? read.value : read.kind === 'cap' ? read.cap.value : read.kind; };
    expect(['on', 'count', 'alarm', 'buiten'].map(said)).toEqual([1, 2, 0, 11.4]);
    change('out', 'measure_temperature', 12.5);
    await drawn(element);
    expect(said('buiten')).toBe(12.5);
    await type('{greeting}');
    expect(words(deep(element, '#problem'))).not.toBe('');
  });
});

describe('without values', () => {
  test('the answer is that of a name alone', async () => {
    const { confirms, type, push, area } = await show({ name: 'Buiten' });
    await push('Bewaren');
    await type('Tuin ');
    key(area(), 'Enter');
    await type('   ');
    await push('Bewaren');
    expect(confirms).toEqual(['Buiten', 'Tuin', null].map((name) => ({ kind: 'own', name, icon: null })));
  });

  test('a brace in a name is a brace', async () => {
    const { confirms, field, push, type } = await show({ name: 'Rek {links}' });
    expect(field()!.text).toBe('Rek {{links}}');
    await push('Bewaren');
    await type('Rek {{rechts}}');
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Rek {links}', icon: null }, { kind: 'own', name: 'Rek {rechts}', icon: null }]);
  });

  test('a title that had them loses them, and what it hid comes back', async () => {
    const { confirms, type, push } = await show({ name: 'Licht', title: COUNTED, counter: false });
    await type('Lampen');
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Lampen', icon: null, title: null, counter: null }]);
  });
});

describe('with values', () => {
  test('the title goes along, and the name stays what it was', async () => {
    const { confirms, type, push } = await show({ name: 'Beneden' });
    await type('Beneden, {time}');
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Beneden', icon: null, title: { text: 'Beneden, {time}' } }]);
  });

  test('a section of the app stays without a name of its own', async () => {
    const { confirms, type, push, field } = await show();
    await type('Lampen {time}');
    expect(field()!.help).toBe('In menu’s en op oudere schermen staat: Verlichting');
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: null, icon: null, title: { text: 'Lampen {time}' } }]);
  });

  test('an own section without a name gets the words before the first value', async () => {
    const { confirms, type, push, field } = await show(null);
    await type(COUNTED.text);
    expect(field()!.help).toBe('In menu’s en op oudere schermen staat: Licht');
    await push('Bewaren');
    await type(`${'x'.repeat(61)} {on}`);
    await push('Bewaren');
    await type('{on} lampen aan');
    expect(field()!.help).toBe('In menu’s en op oudere schermen staat: Nieuwe sectie');
    await push('Bewaren');
    expect(confirms.map((one) => (one as { name: unknown }).name)).toEqual(['Licht', 'x'.repeat(60), null]);
    const old = await show({ kind: 'own', titleKey: 'section.own', name: null });
    await old.type(COUNTED.text);
    await old.push('Bewaren');
    expect(old.confirms).toMatchObject([{ name: 'Licht' }]);
  });

  test('the window is broad from the first value until the last is gone', async () => {
    const { type, dialog, element } = await show({ name: 'Licht' });
    const seen: boolean[] = [];
    for (const text of ['Licht {', 'Licht {on', 'Licht {on}', 'Licht {on', 'Licht', 'Licht {{on}}']) {
      await type(text);
      seen.push(dialog.wide);
    }
    expect(seen).toEqual([false, false, true, true, false, false]);
    await type('{on}');
    element.open = false;
    element.value = null;
    await drawn(element);
    // it goes as it was
    expect(dialog.wide).toBe(true);
  });

  test('a text that cannot be stored cannot be saved, but a big number can still be added', async () => {
    const { confirms, type, push, element, area } = await show(null);
    const save = () => buttonIn(element, 'Bewaren').disabled;
    for (const wrong of ['{if on > 1}Licht', 'x'.repeat(61), `${'x'.repeat(120)}{on}`]) {
      await type(wrong);
      key(area(), 'Enter');
      await push('Bewaren');
      expect([wrong, save()]).toEqual([wrong, true]);
    }
    expect(confirms).toEqual([]);
    deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'hero' }, bubbles: true, composed: true }));
    await drawn(element);
    expect([save(), deep(element, 'mh-value-text-field').closest('[hidden]') !== null]).toEqual([false, true]);
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'hero', name: null, icon: null }]);
  });
});

describe('the counter beside the title', () => {
  test('can go once the title says how many, and is off then for a start', async () => {
    const { confirms, type, push, counter, flip, element } = await show({ name: 'Licht' });
    expect(counter()).toBeNull();
    await type(COUNTED.text);
    expect([counter()!.label, counter()!.checked]).toEqual(['Tellertje tonen', false]);
    expect(words(element.shadowRoot!.querySelector('.counter'))).toBe('Tellertje tonen Wat rechts naast de titel staat, zoals "2 aan".');
    await push('Bewaren');
    await flip(true);
    expect(counter()!.checked).toBe(true);
    // a choice stays while the text is written on
    await type('{on} aan');
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Licht', icon: null, title: COUNTED, counter: false }, { kind: 'own', name: 'Licht', icon: null, title: { text: '{on} aan' }, counter: null }]);
  });

  test('is what it was for a title that said so before', async () => {
    const { counter, again, confirms, push } = await show({ name: 'Licht', title: COUNTED });
    expect(counter()!.checked).toBe(true);
    await push('Bewaren');
    await again({ counter: false });
    expect(counter()!.checked).toBe(false);
    await push('Bewaren');
    expect(confirms).toMatchObject([{ counter: null }, { counter: false }]);
  });

  test('stays out of it for a title that only looks at the count or says something else', async () => {
    const { counter, type, confirms, push } = await show({ name: 'Licht' });
    for (const text of ['{alarm}', '{if on = 0}Donker{else}Licht{end}', '{time}']) {
      await type(text);
      expect([text, counter()]).toEqual([text, null]);
    }
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Licht', icon: null, title: { text: '{time}' } }]);
  });
});

describe('a device', () => {
  test('is chosen from the list of what can be filled in, in the same window', async () => {
    const { type, area, element, dialog, pick, push, confirms, slots } = await show({ name: 'Licht' });
    await type('Licht {');
    key(area(), 'ArrowUp');
    await drawn(element);
    key(area(), 'Enter');
    await drawn(element);
    expect([dialog.heading, dialog.wide, deepAll(dialog, 'mh-button[slot="actions"]').map(words)]).toEqual(['Kies een apparaat', true, ['Terug']]);
    expect(deep(element, 'mh-icon-picker').closest('[hidden]')).not.toBeNull();
    await pick('out');
    expect([area().value, dialog.heading, slots()]).toEqual(['Licht {buitensensor}', 'Naam en icoon', ['buitensensor: Buitensensor Tuin']]);
    expect(deepActiveElement()).toBe(area());
    await push('Bewaren');
    expect(confirms).toEqual([{ kind: 'own', name: 'Licht', icon: null, title: { text: 'Licht {buitensensor}', slots: { buitensensor: { deviceId: 'out' } } } }]);
  });

  test('is changed in its row, and Escape goes back one step', async () => {
    const { push, pick, element, slots, cancels } = await show({ name: 'Licht', title: { text: '{x}', slots: { x: { deviceId: 'out' } } } });
    await push('x wijzigen');
    key(deep(element, 'mh-slot-picker'), 'Escape');
    await drawn(element);
    expect([deepAll(element, 'mh-slot-picker'), cancels, focused()]).toEqual([[], [], buttonIn(element, 'x wijzigen')]);
    await push('x wijzigen');
    await pick('accu');
    expect(slots()).toEqual(['x: Accu Garage']);
    // the last one goes, and with it what lists them
    await push('x wijzigen');
    await push('Weghalen');
    expect([slots(), focused()]).toEqual([[], deep(element, 'mh-value-text-field')]);
    key(deepActiveElement()!, 'Escape');
    expect(cancels).toHaveLength(1);
  });
});

test('the icon that was chosen stays while a device is', async () => {
  const { element, push, pick, confirms } = await show({ title: { text: '{x}', slots: { x: { deviceId: 'out' } } } });
  deep(element, 'mh-icon-picker').dispatchEvent(new CustomEvent('change', { detail: { icon: 'park' }, bubbles: true, composed: true }));
  await push('x wijzigen');
  await pick('accu');
  await push('Bewaren');
  expect(confirms).toMatchObject([{ icon: 'park', title: { slots: { x: { deviceId: 'accu' } } } }]);
});

test('what lies on the window has another colour than it, and what is out of sight takes no room', () => {
  const css = MhNameIconDialog.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  const rule = /\.form, mh-slot-picker\s*\{([^}]*)\}/.exec(css)![1]!;
  const colours = Object.fromEntries([...rule.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)/g)].map(([, name, value]) => [name, value]));
  expect(colours).toMatchObject({ 'field-bg': 'c-surface', 'sheet-row-bg': 'c-surface', 'sheet-bg': 'dialog-bg', 'tile-icon-bg': 'dialog-bg' });
  expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
});

test('follows the language of the page', async () => {
  const home = house();
  const t = createTranslate('en');
  const { field, counter } = await show({ name: 'Lights', title: COUNTED }, { t }, { ...home, ctx: { ...home.ctx, t } });
  expect([field()!.label, field()!.help, counter()!.label]).toEqual(['Name', 'Menus and older screens show: Lights', 'Show the counter']);
});
