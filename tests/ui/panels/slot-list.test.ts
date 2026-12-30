// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { Device } from '../../../src/homey/types';
import { applyEdit } from '../../../src/layout/edit';
import { slotNameProblem, type Slots } from '../../../src/value-text/types';
import type { ZoneGroup } from '../../../src/ui/model/device-list';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/parts/sheet';
import type { MhDeviceList } from '../../../src/ui/panels/device-list';
import '../../../src/ui/panels/slot-list';
import type { AskedSlot, MhSlotList } from '../../../src/ui/panels/slot-list';
import { cap, device } from '../../helpers/build';
import { deep, deepAll } from '../../helpers/deep';
import { hubLayout } from '../../helpers/layout';
import { key, mount, record, settle } from '../../helpers/mount';
import { buttonIn, offered, pickDevice, textHouse, words } from '../../helpers/text-house';

afterEach(() => { document.body.replaceChildren(); });

const isLamp = (one: Device): boolean => one.deviceClass === 'light';
const LAMP: AskedSlot = { name: 'sfeer', label: 'De lamp van de sfeer', value: 'device', fits: isLamp };
const OUTSIDE: AskedSlot = { name: 'buiten', label: 'Ter vergelijking', value: 'value' };
const POWER: AskedSlot = { name: 'stroom', label: 'De accu', value: 'device' };

const focused = (): Element | undefined => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

/** What the list shows and says, of a house with a few devices. */
function around(element: MhSlotList & { updateComplete: Promise<unknown> }, house: ReturnType<typeof textHouse>) {
  const root = element.shadowRoot!;
  const row = (name: string) => root.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
  return {
    ...house, element, row,
    said: () => [...root.querySelectorAll('[data-slot] .text')].map(words),
    button: (name: string) => row(name).querySelector('mh-button')!,
    left: () => words(root.querySelector('.left')),
    heading: () => words(root.querySelector('h3')),
    groups: () => (deep(element, 'mh-device-list') as MhDeviceList).groups.map((group: ZoneGroup) => [group.name, ...group.devices.map(({ name }) => name)]),
    seen: record<{ slots: Slots }>(element, 'slots'),
    /** Everything has been drawn, and the focus is where it goes. */
    rest: async () => { for (let i = 0; i < 8; i += 1) await settle(element); },
    choose: async (name: string) => {
      row(name).querySelector('mh-button')!.click();
      for (let i = 0; i < 8; i += 1) await settle(element);
    },
  };
}

async function show(props: Partial<MhSlotList> = {}, house = textHouse()) {
  return around(await mount<MhSlotList>('mh-slot-list', { ctx: house.ctx, asked: [LAMP, OUTSIDE, POWER], ...props }), house);
}

const searchIn = async (element: MhSlotList, value: string): Promise<void> => {
  deep(element, 'mh-text-field[type="search"]').dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true }));
  await settle(deep(element, 'mh-slot-picker') as HTMLElement & { updateComplete: Promise<unknown> });
};

describe('the places a theme asks a device for', () => {
  test('each stand there in their own words, with what is chosen and what it shows now', async () => {
    const { said, button } = await show({ slots: { sfeer: { deviceId: 'lamp' }, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' } } });
    expect(said()).toEqual(['De lamp van de sfeer Leeslamp · 80%', 'Ter vergelijking Buitensensor · Vochtigheid · 78%', 'De accu Nog niet gekozen']);
    expect(['sfeer', 'stroom'].map((name) => [words(button(name)), button(name).label])).toEqual([
      ['Wijzigen', 'De lamp van de sfeer wijzigen'], ['Kiezen', 'Kiezen · De accu'],
    ]);
  });

  test('what they show changes with the devices', async () => {
    const { said, change, element } = await show({ slots: { sfeer: { deviceId: 'lamp' }, buiten: { deviceId: 'out', capabilityId: 'measure_temperature' } } });
    change('out', 'measure_temperature', 12);
    change('lamp', 'dim', 0.4);
    await settle(element);
    expect(said().slice(0, 2)).toEqual(['De lamp van de sfeer Leeslamp · 40%', 'Ter vergelijking Buitensensor · Temperatuur · 12 °C']);
  });

  test('above them stands how many are left to choose', async () => {
    const { left, element } = await show();
    expect(left()).toBe('Nog 3 te kiezen');
    element.slots = { sfeer: { deviceId: 'lamp' }, stroom: { deviceId: 'accu' } };
    await settle(element);
    expect(left()).toBe('Nog 1 te kiezen');
    element.slots = { ...element.slots, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' } };
    await settle(element);
    expect(left()).toBe('');
  });

  test('one that may stay empty says so, and is not left to choose', async () => {
    const { said, left } = await show({ asked: [{ ...OUTSIDE, optional: true }, POWER] });
    expect(said()[0]).toBe('Ter vergelijking Nog niet gekozen · Mag leeg blijven');
    expect(left()).toBe('Nog 1 te kiezen');
  });

  test('one that may stay empty can say in other words that nothing is chosen for it; one that is needed never does', async () => {
    const { said } = await show({ asked: [{ ...OUTSIDE, optional: true, none: 'Geen' }, { ...POWER, none: 'Geen' }] });
    expect(said()).toEqual(['Ter vergelijking Geen', 'De accu Nog niet gekozen']);
  });

  test('say whether they are of the theme or of the house, and nothing when the window around them does', async () => {
    const { heading, element } = await show({ for: 'theme' });
    expect([heading(), words(element.shadowRoot!.querySelector('.lead'))]).toEqual([
      'Apparaten van dit thema', 'Dit thema toont iets van apparaten in huis. Kies hier welke. Ze gaan nooit mee als je het thema deelt.',
    ]);
    element.for = 'house';
    await settle(element);
    expect([heading(), element.shadowRoot!.querySelector('.lead')]).toEqual(['Apparaten van het huis', null]);
    expect((await show()).heading()).toBe('');
  });

  test('a device that is gone stands there with the name it had last, and is not left to choose', async () => {
    const house = textHouse();
    house.ctx.names = () => ({ old: 'Weerstation', 'old/measure_rain': 'Regen' });
    const { said, left } = await show({ asked: [OUTSIDE, POWER], slots: { buiten: { deviceId: 'old', capabilityId: 'measure_rain' }, stroom: { deviceId: 'older' } } }, house);
    expect(said()).toEqual(['Ter vergelijking Weerstation · Regen · Apparaat verdwenen', 'De accu Apparaat verdwenen']);
    expect(left()).toBe('');
  });

  test('what the theme no longer asks for is not shown', async () => {
    const { said } = await show({ asked: [POWER], slots: { sfeer: { deviceId: 'lamp' }, stroom: { deviceId: 'accu' } } });
    expect(said()).toEqual(['De accu Accu · 76%']);
  });

  test('without a place there is nothing at all', async () => {
    const { element } = await show({ asked: [], for: 'theme' });
    expect(words(element.shadowRoot)).toBe('');
  });
});

describe('choosing a device for a place', () => {
  test('offers what fits first and the others below it, each with its room', async () => {
    const { choose, heading, groups, element } = await show();
    await choose('sfeer');
    expect(heading()).toBe('Kies een apparaat voor De lamp van de sfeer');
    expect(groups()).toEqual([['Past hier', 'Leeslamp'], ['Andere apparaten', 'Accu', 'Buitensensor']]);
    const list = deep(element, 'mh-device-list') as HTMLElement & { updateComplete: Promise<unknown> };
    await settle(list);
    expect(deepAll(list, '.row .text small').map(words)).toEqual(['Zonder ruimte', 'Garage', 'Tuin']);
    await searchIn(element, 'accu');
    expect(groups()).toEqual([['Andere apparaten', 'Accu']]);
  });

  test('where anything fits, the devices stand by room', async () => {
    const { choose, groups } = await show();
    await choose('stroom');
    expect(groups()).toEqual([['Garage', 'Accu'], ['Tuin', 'Buitensensor'], ['Zonder ruimte', 'Leeslamp']]);
  });

  test('begins with the search, in a group that says for which place', async () => {
    const { choose, element } = await show();
    await choose('sfeer');
    expect(focused()).toBe(deep(element, 'mh-text-field[type="search"]'));
    const group = deep(element, 'mh-slot-picker').closest('[role="group"]')!;
    expect(words(element.shadowRoot!.getElementById(group.getAttribute('aria-labelledby')!))).toBe('Kies een apparaat voor De lamp van de sfeer');
  });

  test('reports all places at once, also those the theme no longer asks for, and goes back to the place', async () => {
    const { choose, element, seen, rest, said, button } = await show({ slots: { oud: { deviceId: 'accu' }, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' } } });
    await choose('sfeer');
    await pickDevice(element, 'lamp');
    await rest();
    expect(seen).toEqual([{ slots: { oud: { deviceId: 'accu' }, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' }, sfeer: { deviceId: 'lamp' } } }]);
    expect(said()[0]).toBe('De lamp van de sfeer Leeslamp · 80%');
    expect(focused()).toBe(button('sfeer'));
  });

  test('a device that does not fit can be chosen too', async () => {
    const { choose, element, seen } = await show();
    await choose('sfeer');
    await pickDevice(element, 'accu');
    expect(seen).toEqual([{ slots: { sfeer: { deviceId: 'accu' } } }]);
  });

  test('a place for a device takes no value of it, and one for a value takes nothing else', async () => {
    const { choose, element, rest } = await show({}, textHouse([device({ id: 'bell', name: 'Bel', caps: [cap('button', { title: 'Bel', type: 'boolean', getable: false, setable: true })] })]));
    const values = async (id: string) => {
      const list = deep(element, 'mh-device-list') as MhDeviceList & { updateComplete: Promise<unknown> };
      list.shadowRoot!.querySelector<HTMLElement>(`[data-device="${id}"] .row-main`)!.click();
      await rest();
      await settle(list);
      return deepAll(list, '.value .grow').map(words);
    };
    await choose('stroom');
    expect(offered(element)).toContain('Bel');
    expect(await values('out')).toEqual(['Hoofdwaarde · 11,4 °C']);
    buttonIn(element, 'Terug').click();
    await rest();
    await choose('buiten');
    expect(offered(element)).not.toContain('Bel');
    expect(await values('out')).toEqual(['Temperatuur · 11,4 °C', 'Vochtigheid · 78%']);
  });

  test('a value is reported with the device it is of', async () => {
    const { choose, element, seen } = await show({ asked: [OUTSIDE] });
    await choose('buiten');
    await pickDevice(element, 'out', 'measure_temperature');
    expect(seen).toEqual([{ slots: { buiten: { deviceId: 'out', capabilityId: 'measure_temperature' } } }]);
  });

  test('another device takes the place of the one that is there', async () => {
    const { choose, element, seen } = await show({ slots: { sfeer: { deviceId: 'lamp' }, stroom: { deviceId: 'accu' } } });
    await choose('sfeer');
    expect(words(deep(element, 'mh-slot-picker').shadowRoot!.querySelector('.row .text'))).toBe('Leeslamp Zonder ruimte');
    await pickDevice(element, 'out');
    expect(seen).toEqual([{ slots: { sfeer: { deviceId: 'out' }, stroom: { deviceId: 'accu' } } }]);
  });

  test('the place can be cleared, and the others stay', async () => {
    const { choose, element, seen, rest, said, button } = await show({ slots: { sfeer: { deviceId: 'lamp' }, stroom: { deviceId: 'accu' }, oud: { deviceId: 'out' } } });
    await choose('sfeer');
    const clear = buttonIn(element, 'De lamp van de sfeer loslaten');
    expect(words(clear)).toBe('Loslaten');
    clear.click();
    await rest();
    expect(seen).toEqual([{ slots: { stroom: { deviceId: 'accu' }, oud: { deviceId: 'out' } } }]);
    expect(said()[0]).toBe('De lamp van de sfeer Nog niet gekozen');
    expect(focused()).toBe(button('sfeer'));
  });

  test('an empty place has nothing to clear, and no place has another name to type', async () => {
    const { choose, element, rest } = await show({ slots: { sfeer: { deviceId: 'lamp' } } });
    await choose('stroom');
    expect(deepAll(element, 'mh-button').map(words)).not.toContain('Loslaten');
    buttonIn(element, 'Terug').click();
    await rest();
    await choose('sfeer');
    expect(deepAll(element, 'mh-text-field')).toHaveLength(1);
  });

  test.each([
    ['its own button', (element: MhSlotList) => buttonIn(element, 'Terug').click()],
    ['Escape', (element: MhSlotList) => { key(deep(element, 'mh-text-field[type="search"]'), 'Escape'); }],
    ['the window around it', (element: MhSlotList) => { expect(element.back()).toBe(true); }],
  ])('going back with %s changes nothing, and puts the focus on the place', async (_how, back) => {
    const { choose, element, seen, rest, button } = await show();
    await choose('stroom');
    back(element);
    await rest();
    expect(deepAll(element, 'mh-slot-picker')).toEqual([]);
    expect([seen, focused() === button('stroom')]).toEqual([[], true]);
    // there is nothing left to go back from
    expect(element.back()).toBe(false);
  });

  test('Escape goes back one step in a window, and only then closes it', async () => {
    const house = textHouse();
    const sheet = await mount<HTMLElementTagNameMap['mh-sheet']>('mh-sheet', { open: true, heading: 'Thema' });
    const element = document.createElement('mh-slot-list') as MhSlotList & { updateComplete: Promise<unknown> };
    Object.assign(element, { ctx: house.ctx, asked: [POWER] });
    sheet.append(element);
    await settle(element);
    const closes = record(sheet, 'close');
    const { choose, rest, button } = around(element, house);
    await choose('stroom');
    expect(key(deep(element, 'mh-text-field[type="search"]'), 'Escape').defaultPrevented).toBe(true);
    await rest();
    expect([closes, focused() === button('stroom')]).toEqual([[], true]);
    key(button('stroom'), 'Escape');
    expect(closes).toHaveLength(1);
  });

  test('a place that goes while it is being chosen for leaves the list', async () => {
    const { choose, element, said } = await show();
    await choose('stroom');
    element.asked = [LAMP];
    await settle(element);
    expect(said()).toEqual(['De lamp van de sfeer Nog niet gekozen']);
    // and when it is asked for again, nobody is choosing any more
    element.asked = [LAMP, POWER];
    await settle(element);
    expect(said()).toHaveLength(2);
  });

  test('never does anything to a device, and nothing but the places leaks out', async () => {
    const { choose, element, actions, rest } = await show({ asked: [LAMP, OUTSIDE], slots: { sfeer: { deviceId: 'lamp' } } });
    const leaked = ['back', 'choose', 'expand', 'input', 'pick-slot'].map((type) => record(element, type));
    await choose('sfeer');
    await searchIn(element, 'lees');
    await pickDevice(element, 'lamp');
    await rest();
    await choose('sfeer');
    buttonIn(element, 'De lamp van de sfeer loslaten').click();
    await rest();
    expect(leaked).toEqual([[], [], [], [], []]);
    expect(Object.values(actions).flatMap((action) => action.mock.calls)).toEqual([]);
  });
});

describe('more places than can be kept', () => {
  const many = (count: number, start = 'plek'): AskedSlot[] => Array.from({ length: count }, (_, i) => ({ name: `${start}_${i + 1}`, label: `Plek ${i + 1}`, value: 'device' }));
  const filled = (asked: readonly AskedSlot[]): Slots => Object.fromEntries(asked.map(({ name }) => [name, { deviceId: 'out' }]));

  const LIVING: Slots = { lamp: { deviceId: 'lamp' } };
  const elsewhere = (element: MhSlotList) => [...element.shadowRoot!.querySelectorAll('.elsewhere :is(h3, p, .text)')].map(words);

  test('one that is not asked for is kept with the last choice there is room for', async () => {
    const asked = many(7);
    const { choose, element, seen, said } = await show({ asked, slots: { ...LIVING, ...filled(asked.slice(0, 6)) } });
    expect([said().length, elsewhere(element)]).toEqual([7, []]);
    await choose('plek_7');
    await pickDevice(element, 'accu');
    expect(seen).toEqual([{ slots: { ...LIVING, ...filled(asked.slice(0, 6)), plek_7: { deviceId: 'accu' } } }]);
    expect(Object.keys(seen[0]!.slots).map((name) => slotNameProblem(name))).toEqual(Array(8).fill(null));
    expect(applyEdit(hubLayout([]), { type: 'set-theme-slots', themeId: 'glas', slots: seen[0]!.slots }).themeSlots).toEqual({ glas: seen[0]!.slots });
  });

  test('one that is not asked for never makes way by itself: a choice waits, and the list says what takes the room', async () => {
    const asked = many(8);
    const { button, element, seen } = await show({ asked, slots: { ...LIVING, ...filled(asked.slice(0, 7)) } });
    expect([button('plek_8').disabled, button('plek_1').disabled, words(element.shadowRoot!.querySelector('.full'))]).toEqual([true, false, 'Hooguit 8 apparaten tegelijk. Laat er eerst een los.']);
    expect(elsewhere(element)).toEqual([
      'Ook gekozen, maar niet in deze lijst', 'Deze horen bij iets anders, zoals een kleur die een lamp volgt, of worden niet meer gevraagd.', 'lamp: Leeslamp Zonder ruimte',
    ]);
    expect(seen).toEqual([]);
  });

  test('one that is not asked for can be let go of there, and then the choice that waited is next', async () => {
    const asked = many(8);
    const { button, choose, element, rest, seen } = await show({ asked, slots: { ...LIVING, ...filled(asked.slice(0, 7)) } });
    const clear = buttonIn(element, 'lamp · Leeslamp loslaten');
    expect(words(clear)).toBe('Loslaten');
    clear.click();
    await rest();
    expect(seen).toEqual([{ slots: filled(asked.slice(0, 7)) }]);
    expect([elsewhere(element), button('plek_8').disabled, focused() === button('plek_8')]).toEqual([[], false, true]);
    await choose('plek_8');
    await pickDevice(element, 'lamp');
    expect(seen[1]).toEqual({ slots: { ...filled(asked.slice(0, 7)), plek_8: { deviceId: 'lamp' } } });
  });

  test('with nothing left to choose there is no need for room, and what is not asked for stays out of sight', async () => {
    const asked = many(7);
    const { element, said } = await show({ asked, slots: { ...LIVING, ...filled(asked) } });
    expect([said().length, elsewhere(element), element.shadowRoot!.querySelector('.full')]).toEqual([7, [], null]);
  });

  test('when the room is taken elsewhere while a device is being chosen, the list comes back and says so', async () => {
    const asked = many(8);
    const { button, choose, element, seen } = await show({ asked, slots: filled(asked.slice(0, 7)) });
    await choose('plek_8');
    element.slots = { ...element.slots, ...LIVING };
    await settle(element);
    expect([deepAll(element, 'mh-slot-picker'), button('plek_8').disabled, elsewhere(element).length, seen]).toEqual([[], true, 3, []]);
  });

  test('when all of them are chosen, another one waits until one is cleared, and says so', async () => {
    const asked = many(9);
    const { button, choose, element, rest } = await show({ asked, slots: filled(asked.slice(0, 8)) });
    const full = () => words(element.shadowRoot!.querySelector('.full'));
    expect([button('plek_9').disabled, button('plek_1').disabled, full()]).toEqual([true, false, 'Hooguit 8 apparaten tegelijk. Laat er eerst een los.']);
    await choose('plek_1');
    buttonIn(element, 'Plek 1 loslaten').click();
    await rest();
    expect([button('plek_9').disabled, full()]).toEqual([false, '']);
  });
});
