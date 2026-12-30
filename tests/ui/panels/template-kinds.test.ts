// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { Device } from '../../../src/homey/types';
import type { LayoutEdit } from '../../../src/layout/edit';
import type { TemplateLibrary } from '../../../src/templates/source';
import type { ForKind, TemplateEntry, TemplateKinds, TemplateOp } from '../../../src/templates/types';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhRadioList } from '../../../src/ui/parts/radio-list';
import { kindsOn } from '../../../src/ui/model/template-summary';
import { askedSlot, type MhTemplateKinds } from '../../../src/ui/panels/template-kinds';
import '../../../src/ui/panels/template-kinds';
import type { LookSave } from '../../../src/ui/panels/theme-panel';
import type { Slots } from '../../../src/value-text/types';
import { dimLamp, tank } from '../../dashboard/samples';
import { cap, device } from '../../helpers/build';
import { deepAll, renderedText } from '../../helpers/deep';
import { humidifiers } from '../../helpers/devices';
import { hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { key, mount, record } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';
import { buttonIn, offered, pickDevice, textHouse } from '../../helpers/text-house';

// What a theme draws each kind of tile with, and the devices that its templates ask for.

afterEach(() => { document.body.replaceChildren(); });

const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();
const ID = (n: number): string => `tpl-${String(n).padStart(16, '0')}`;
const THEME = 't-0123456789abcdef';
const OWN: ThemeFile = { ...BUILT_IN[0]!, id: THEME, name: 'Mijn thema' };
const RUSTIG = BUILT_IN.find(({ id }) => id === 'rustig')!;
const slot = (name: string, label: string, kinds = 'any', optional = false): string => `<slot name="${name}" label="${label}" for="${kinds}"${optional ? ' optional="true"' : ''}/>`;
const text = (name: string, kinds = 'any', before = ''): string => `<template name="${name}" for="${kinds}">${before}<face size="small"><name/></face></template>`;

const ENTRIES: Partial<TemplateEntry>[] = [
  { id: ID(1), text: text('Ronde dimmer', 'light', slot('buiten', 'Buiten', 'sensor multi')) },
  { id: ID(2), text: text('Strak') },
  { id: ID(3), text: text('Ring', 'climate', slot('buiten', 'De buitenlucht', 'sensor', true) + slot('accu', 'De accu')) },
  { id: ID(4), text: text('Van buiten', 'light'), from: 'other', waiting: true },
  { id: ID(5), text: text('Kapot', 'light').replace('<name/>', '<nam/>') },
];

async function show(props: Partial<MhTemplateKinds> = {}, kinds: TemplateKinds = {}, entries = ENTRIES, begin: (library: ReturnType<typeof fakeTemplates>) => void = () => {}) {
  const house = textHouse();
  const library = fakeTemplates(entries, Object.keys(kinds).length > 0 ? { [THEME]: { kinds, items: [], files: [] } } : {});
  begin(library);
  const element = await mount<MhTemplateKinds>('mh-template-kinds', { ctx: house.ctx, library, file: OWN, used: new Set(['light', 'climate'] as const), slots: {}, ...props });
  const rest = async (): Promise<void> => { for (let i = 0; i < 16; i += 1) { await Promise.resolve(); await element.updateComplete; } };
  await rest();
  const row = (kind: ForKind) => deepAll(element, `[data-kind="${kind}"]`)[0] as MhFoldRow | undefined;
  const list = (kind: ForKind) => row(kind)?.querySelector('mh-radio-list') as MhRadioList | null | undefined;
  const open = async (kind: ForKind): Promise<MhRadioList> => {
    if (!row(kind)!.open) {
      row(kind)!.open = true;
      row(kind)!.dispatchEvent(new CustomEvent('toggle', { detail: { open: true }, bubbles: true, composed: true }));
    }
    await rest();
    await list(kind)!.updateComplete;
    return list(kind)!;
  };
  const sent = record<{ edit: Extract<LayoutEdit, { type: 'set-theme-slots' }> }>(element, 'theme-slots');
  return {
    house, library, element, rest, row, list, open, sent,
    saves: record<LookSave>(element, 'look-save'),
    options: async (kind: ForKind) => (await open(kind)).options.map(({ label }) => label),
    choose: async (kind: ForKind, label: string): Promise<void> => {
      const radios = await open(kind);
      const { id } = radios.options.find((one) => one.label === label)!;
      radios.shadowRoot!.querySelector<HTMLElement>(`[data-id="${id}"]`)!.click();
      await rest();
    },
    press: async (label: string): Promise<void> => { buttonIn(element, label).focus(); buttonIn(element, label).click(); await rest(); },
    chosen: (kind: ForKind) => { const radios = list(kind)!; return radios.options.find(({ id }) => id === radios.value)?.label; },
    ops: () => library.change.mock.calls.map(([ops]) => ops) as TemplateOp[][],
    kinds: () => library.list().themes[THEME]?.kinds,
    told: () => deepAll(element, '.told').map(says).join(' '),
    places: () => deepAll(element, 'button.place').map(says),
    place: async (name: string): Promise<void> => { const found = deepAll(element, 'button.place').find((one) => one.dataset['slot'] === name)!; found.focus(); found.click(); await rest(); await rest(); },
    slotList: () => deepAll(element, 'mh-slot-list')[0],
    at: () => deepActiveElement(),
  };
}

describe('per kind of tile', () => {
  test('the kinds that are on a dashboard are at the top, and the others under all of them', async () => {
    const { element } = await show();
    const kinds = (within: string) => deepAll(element, `${within} > mh-fold-row`).map((row) => row.dataset['kind']);
    expect(kinds('.used')).toEqual(['light', 'climate', 'any']);
    const rest = deepAll(element, 'details').find((one) => says(one).startsWith('Alle soorten'))!;
    expect((rest as HTMLDetailsElement).open).toBe(false);
    expect(kinds('.others')).toHaveLength(21 - 2);
    expect(kinds('.others')).not.toContain('light');
    expect(says(element)).toContain('Hoort bij het thema Mijn thema. Een tegel met een eigen keuze houdt die.');
  });

  test('which kinds are on a dashboard is counted from its tiles', () => {
    const layout = hubLayout([overview([ownSection('own:a', [
      sensorTile('t-1', 'd1'), sensorTile('t-2', 'd2'), tileLayout({ kind: 'light', id: 't-3', deviceId: 'd3', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }),
      tileLayout({ kind: 'camera', id: 't-4', deviceId: 'd4', size: 'wide', rows: 2 }),
    ])])]);
    const specs = layout.dashboards.flatMap(({ sections }) => (sections ?? []).flatMap(({ tiles }) => tiles.map(({ spec }) => spec)));
    expect([...kindsOn(specs)].sort()).toEqual(['light', 'sensor']);
  });

  test('of each can be chosen the plain tile, what any other kind has, and the templates that are for it', async () => {
    const { options, row, chosen } = await show();
    expect([row('light')!.heading, row('light')!.sub]).toEqual(['Lamp', 'Zoals elke andere soort']);
    expect(await options('light')).toEqual([
      'Zoals elke andere soort', 'Gewone tegel', 'Kapot · heeft een fout: de tegels tonen de gewone tegel.', 'Ronde dimmer', 'Strak', 'Van buiten · wacht op je ja',
    ]);
    expect(chosen('light')).toBe('Zoals elke andere soort');
    expect(await options('climate')).toEqual(['Zoals elke andere soort', 'Gewone tegel', 'Ring', 'Strak']);
    expect([row('any')!.heading, row('any')!.sub]).toEqual(['Elke andere soort', 'Gewone tegel']);
    expect(await options('any')).toEqual(['Gewone tegel', 'Strak']);
    expect([chosen('any'), (await options('any')).length]).toEqual(['Gewone tegel', 2]);
  });

  test('the row says what was chosen, also when that cannot be drawn', async () => {
    const { row, open } = await show({}, { light: ID(4), climate: ID(5), sensor: ID(9), cover: false, any: ID(2) });
    expect(row('light')!.sub).toBe('Van buiten · wacht op je ja');
    expect(row('climate')!.sub).toBe('Kapot is niet voor deze soort tegel.');
    expect(row('sensor')!.sub).toBe('Dit sjabloon is weggegooid. Het is nu de gewone tegel.');
    expect([row('cover')!.sub, row('any')!.sub]).toEqual(['Gewone tegel', 'Strak']);
    // what was chosen is among the choices
    for (const kind of ['light', 'climate', 'sensor'] as const) {
      const radios = await open(kind);
      expect([kind, radios.options.some(({ id }) => id === radios.value)]).toEqual([kind, true]);
    }
  });

  test('a choice is one change, with what the theme chose for the other kinds in it', async () => {
    const { choose, ops, row, chosen, told, kinds } = await show({}, { any: ID(2), cover: false });
    await choose('light', 'Ronde dimmer');
    expect(ops()).toEqual([[{ kinds: { theme: THEME, kinds: { any: ID(2), cover: false, light: ID(1) } } }]]);
    expect([row('light')!.sub, chosen('light'), told()]).toEqual(['Ronde dimmer', 'Ronde dimmer', 'Lamp · Ronde dimmer Ongedaan maken']);
    await choose('light', 'Gewone tegel');
    expect(kinds()).toEqual({ any: ID(2), cover: false, light: false });
    await choose('light', 'Zoals elke andere soort');
    expect(kinds()).toEqual({ any: ID(2), cover: false });
    await choose('any', 'Gewone tegel');
    expect(kinds()).toEqual({ cover: false });
    expect(ops()).toHaveLength(4);
  });

  test('can be undone, and only that', async () => {
    const { choose, press, kinds, library, told, at, row } = await show({}, { light: ID(2) });
    await choose('light', 'Ronde dimmer');
    await library.change([{ kinds: { theme: THEME, kinds: { ...kinds(), cover: false } } }]);
    await press('Ongedaan maken');
    expect([kinds(), told()]).toEqual([{ light: ID(2), cover: false }, '']);
    expect((at()!.getRootNode() as ShadowRoot).host).toBe(row('light'));
  });

  test('the arrow keys go through them without losing a choice', async () => {
    const { open, rest, kinds, ops } = await show();
    const radios = await open('light');
    const on = () => radios.shadowRoot!.querySelector<HTMLElement>('[aria-checked="true"]')!;
    key(on(), 'ArrowDown');
    await radios.updateComplete;
    key(on(), 'ArrowDown');
    await radios.updateComplete;
    key(on(), 'ArrowDown');
    await rest();
    expect([kinds(), ops().length]).toEqual([{ light: ID(1) }, 3]);
  });

  test('what is refused says why, and shows what it was', async () => {
    const { choose, library, told, chosen, element } = await show({}, { light: ID(2) });
    library.refuse('unreachable');
    await choose('light', 'Ronde dimmer');
    expect([told(), deepAll(element, '.told [role="alert"]').length]).toEqual(['De Homey is nu niet te bereiken. Er is niets veranderd.', 1]);
    expect([chosen('light'), deepAll(element, 'mh-radio-list [aria-checked="true"]').length]).toEqual(['Strak', 1]);
  });

  test('follows the library and the theme that is shown', async () => {
    const { element, library, row, rest } = await show({}, { light: ID(2) });
    library.put([{ id: ID(2), text: text('Anders') }], { [THEME]: { kinds: { light: ID(2) }, items: [], files: [] } });
    await rest();
    expect(row('light')!.sub).toBe('Anders');
    element.file = { ...OWN, id: 't-fedcba9876543210', name: 'Een ander' };
    await rest();
    expect([row('light')!.sub, says(element).includes('het thema Een ander')]).toEqual(['Zoals elke andere soort', true]);
    element.remove();
    expect(library.heard()).toBe(0);
  });

  test('without the templates nothing of it is there, and while they are fetched only that is said', async () => {
    const none = await show({ library: undefined });
    expect(says(none.element)).toBe('');
    const waiting = await show({}, {}, ENTRIES, (library) => { library.say({ why: 'wait' }); });
    expect(says(waiting.element)).toBe('De sjablonen worden opgehaald…');
    const nowhere = await show({}, {}, ENTRIES, (library) => { library.say({ why: 'none' }); });
    expect(says(nowhere.element)).toBe('');
  });
});

describe('a style of the app', () => {
  test('says that a theme of your own is needed, makes one, and is here again with it', async () => {
    const { element, press, saves, row, rest, at } = await show({ file: RUSTIG, seed: '#386a3a' });
    expect(says(element)).toContain('Maak een eigen thema van Rustig om per soort te kiezen.');
    expect(row('light')).toBeUndefined();
    await press('Eigen thema maken');
    const { file, poor } = saves[0]!;
    expect([file.id, file.name, file.maker, typeof poor]).toEqual([expect.stringMatching(/^t-[0-9a-z]{16}$/), 'Rustig kopie', '', 'number']);
    expect({ ...file, id: RUSTIG.id, name: RUSTIG.name, maker: RUSTIG.maker, app: RUSTIG.app }).toEqual(RUSTIG);
    element.file = file;
    await rest();
    expect(row('light')).toBeDefined();
    expect((at()!.getRootNode() as ShadowRoot).host).toBe(row('light'));
  });

  test('its name is one that is free', async () => {
    const { press, saves } = await show({ file: RUSTIG, names: ['Rustig kopie'] });
    await press('Eigen thema maken');
    expect(saves[0]!.file.name).toBe('Rustig kopie 2');
  });

  test('with as many themes as there can be it says so', async () => {
    const { element, saves } = await show({ file: RUSTIG, full: true });
    expect(says(element)).toContain('Er zijn al 50 thema’s. Verwijder er eerst een.');
    expect(buttonIn(element, 'Eigen thema maken').disabled).toBe(true);
    buttonIn(element, 'Eigen thema maken').click();
    expect(saves).toEqual([]);
  });
});

describe('the devices of a theme', () => {
  const LAMP: Slots = { lamp: { deviceId: 'lamp' } };

  test('one line for each that its templates ask for, also when two of them do, with which ones', async () => {
    const { places, element } = await show({ slots: { buiten: { deviceId: 'out' } } }, { light: ID(1), climate: ID(3), cover: ID(1), any: false });
    expect(places()).toEqual(['Buiten is Buitensensor voor Ronde dimmer en Ring', 'De accu: nog geen apparaat gekozen voor Ring']);
    expect([deepAll(element, '.places h3').map(says), says(element)]).toEqual([['Bij dit thema'], expect.stringContaining('Dit geldt in dit huis en gaat nooit mee als je het thema deelt.')]);
  });

  test('is not there when nothing asks for one, nor where nobody can keep it', async () => {
    expect(says((await show({}, { light: ID(2) })).element)).not.toContain('Bij dit thema');
    const without = await show({ slots: undefined }, { light: ID(1) });
    expect([without.places(), says(without.element).includes('Bij dit thema')]).toEqual([[], false]);
  });

  test('away from home what one that this device kept asks for is there as well, for it works here already', async () => {
    const own = { id: ID(1), text: text('Buitenlamp', 'light', slot('buiten', 'Buiten', 'sensor')) };
    const { places, library, rest } = await show({}, { light: ID(1) }, [], (one) => { one.say({ where: 'away' }); });
    // of somebody else it waits here too, and asks for nothing yet
    library.put([{ ...own, from: 'other', waiting: true }], library.list().themes);
    await rest();
    expect(places()).toEqual([]);
    library.put([], library.list().themes);
    await library.change([{ save: own }]);
    await rest();
    expect(places()).toEqual(['Buiten: nog geen apparaat gekozen voor Buitenlamp']);
  });

  test('a choice sends all devices of the theme, also the lamp that no template asks for', async () => {
    const { element, place, slotList, sent, rest, places, told, at } = await show({ slots: LAMP }, { light: ID(1) });
    await place('buiten');
    expect(slotList()).toBeDefined();
    expect(offered(element)).toContain('Buitensensor');
    await pickDevice(element, 'out', 'measure_humidity');
    await rest();
    await rest();
    expect(sent).toEqual([{ edit: { type: 'set-theme-slots', themeId: THEME, slots: { ...LAMP, buiten: { deviceId: 'out', capabilityId: 'measure_humidity' } } } }]);
    // the kinds again, on the line that it was about
    expect([slotList(), places(), told()]).toEqual([undefined, [expect.stringMatching(/^Buiten is Buitensensor/)], expect.stringMatching(/^Buiten is Buitensensor.*Ongedaan maken$/)]);
    expect(at()?.dataset['slot']).toBe('buiten');
  });

  test('undoing gives back that one device, and keeps the others', async () => {
    const { element, place, sent, rest, press, places } = await show({ slots: { ...LAMP, buiten: { deviceId: 'accu' } } }, { light: ID(1) });
    await place('buiten');
    await pickDevice(element, 'out', 'measure_humidity');
    await rest();
    await rest();
    // meanwhile somebody chose another lamp elsewhere
    element.slots = { ...sent[0]!.edit.slots, lamp: { deviceId: 'lamp', capabilityId: 'dim' } };
    await rest();
    await press('Ongedaan maken');
    expect(sent[1]!.edit.slots).toEqual({ lamp: { deviceId: 'lamp', capabilityId: 'dim' }, buiten: { deviceId: 'accu' } });
    expect(places()[0]).toContain('Accu');
  });

  test('letting go of one keeps the others as well', async () => {
    const { place, press, sent, places, rest, told } = await show({ slots: { ...LAMP, buiten: { deviceId: 'out' } } }, { light: ID(1) });
    await place('buiten');
    await press('Buiten loslaten');
    await rest();
    expect(sent.at(-1)!.edit.slots).toEqual(LAMP);
    expect([places()[0], told()]).toEqual([expect.stringContaining('nog geen apparaat gekozen'), expect.stringContaining('Buiten: nog geen apparaat gekozen')]);
  });

  test('going back without a choice sends nothing and has the focus where it was', async () => {
    const { place, press, sent, slotList, at, rest, element } = await show({}, { light: ID(1) });
    await place('buiten');
    await press('Terug');
    expect([sent, slotList(), at()?.dataset['slot']]).toEqual([[], undefined, 'buiten']);
    await place('buiten');
    key(at()!, 'Escape');
    await rest();
    await rest();
    expect([slotList(), at()?.dataset['slot'], element.back()]).toEqual([undefined, 'buiten', false]);
  });

  test('when there is no room for another, the list says which can go and stays there', async () => {
    const full: Slots = Object.fromEntries(['lamp', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => [name, { deviceId: 'lamp' }]));
    const { place, slotList, element, sent, press, rest, at } = await show({ slots: full }, { light: ID(1) });
    await place('buiten');
    expect(says(slotList()!)).toContain('Hooguit 8 apparaten tegelijk. Laat er eerst een los.');
    expect(deepAll(element, '.head h3').map(says)).toEqual(['Bij dit thema']);
    buttonIn(element, 'g · Leeslamp loslaten').click();
    await rest();
    expect(Object.keys(sent[0]!.edit.slots!)).toEqual(['lamp', 'a', 'b', 'c', 'd', 'e', 'f']);
    await press('Terug');
    expect([slotList(), at()?.dataset['slot']]).toEqual([undefined, 'buiten']);
  });

  test('a place asks for one value where what it is for is a value, and for a device otherwise', () => {
    const asked = (kinds: ForKind[], optional = false) => askedSlot({ name: 'x', label: '', kinds, optional, at: { from: 0, to: 0 } });
    expect(asked(['sensor', 'multi'])).toMatchObject({ name: 'x', label: 'x', value: 'value', optional: false });
    expect(asked(['any'], true)).toMatchObject({ value: 'device', optional: true });
    expect([asked(['light', 'sensor']).value, asked(['any']).fits]).toEqual(['device', undefined]);
    const lamp = device({ id: 'l', name: 'L', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, value: 1 })] });
    expect([asked(['light']).fits!(lamp), asked(['climate']).fits!(lamp)]).toEqual([true, false]);
  });

  test('a value fits where it is asked for: a sensor also from what has more values or a loose one, water and moisture only from their own kind', () => {
    const house: Record<string, Device> = {
      thermometer: device({ id: 't', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 })] }),
      weather: device({ id: 'w', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20 }), cap('measure_humidity', { value: 60 }), cap('measure_co2', { value: 600 })] }),
      smoke: device({ id: 's', deviceClass: 'other', caps: [cap('alarm_smoke', { type: 'boolean', value: false })] }),
      tank, dehumidifier: humidifiers.dry, lamp: dimLamp,
    };
    const kindOf = Object.fromEntries(Object.entries(house).map(([name, one]) => [name, tilesFor(one).map(({ kind }) => kind).join()]));
    expect(kindOf).toEqual({ thermometer: 'sensor', weather: 'multi', smoke: 'generic', tank: 'tank', dehumidifier: 'humidity', lamp: 'light' });
    const fitting = (...kinds: ForKind[]): string[] => {
      const { fits, value } = askedSlot({ name: 'x', label: '', kinds, optional: false, at: { from: 0, to: 0 } });
      expect([kinds, value]).toEqual([kinds, 'value']);
      return Object.keys(house).filter((name) => fits!(house[name]!));
    };
    expect([fitting('sensor'), fitting('multi'), fitting('generic')]).toEqual([['thermometer', 'weather', 'smoke'], ['weather'], ['smoke']]);
    expect([fitting('tank'), fitting('humidity'), fitting('sensor', 'tank')]).toEqual([['tank'], ['dehumidifier'], ['thermometer', 'weather', 'smoke', 'tank']]);
  });

  test('a theme that goes while a device is chosen for it takes that along', async () => {
    const { element, place, slotList, rest } = await show({}, { light: ID(1) });
    await place('buiten');
    element.file = RUSTIG;
    await rest();
    expect([slotList(), says(element).includes('Maak een eigen thema')]).toEqual([undefined, true]);
  });
});

test('a library that is not there yet can come later', async () => {
  const { element, library, rest, row } = await show({ library: undefined });
  element.library = library as TemplateLibrary;
  await rest();
  expect(row('light')).toBeDefined();
});
