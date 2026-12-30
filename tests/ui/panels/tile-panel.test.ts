// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import { createNoFiles } from '../../../src/files/source';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import type { Device } from '../../../src/homey/types';
import type { TileLayout } from '../../../src/layout/types';
import { chooseTemplate } from '../../../src/templates/choose';
import { createPreparer } from '../../../src/templates/prepare';
import { createNoTemplates } from '../../../src/templates/source';
import '../../../src/ui/tiles/index';
import '../../../src/ui/panels/tile-panel';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import type { MhTileLook } from '../../../src/ui/panels/tile-look';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { climate, dimLamp, dish, motion, plug, tank } from '../../dashboard/samples';
import { deep, deepAll, deepText, renderedText } from '../../helpers/deep';
import { covers, guards, vacuums } from '../../helpers/devices';
import { camperSnapshot } from '../../helpers/fake-hub';
import { fakeFiles, filesContext } from '../../helpers/files';
import { tileLayout } from '../../helpers/layout';
import { mount, record, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeTemplates, templatesContext } from '../../helpers/templates';
import { buttonIn } from '../../helpers/text-house';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const rgbw = () => camperSnapshot().devices['device-1']!;
const tileOf = (device: Device, partial: Partial<TileLayout> = {}) => tileLayout(tilesFor(device)[0]!, { id: 't-1', ...partial });
type Patch = { patch: Partial<TileLayout>; typing?: boolean };

async function panel(device: Device, tile = tileOf(device), props: Record<string, unknown> = {}) {
  const element = await mount<MhTilePanel>('mh-tile-panel', { open: true, tile, device, sectionName: 'Verlichting', ...props });
  await settle(element);
  const patches = record<Patch>(element, 'set-tile');
  const group = (title: string) => [...element.shadowRoot!.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent === title);
  const titles = () => [...element.shadowRoot!.querySelectorAll('h3')].map((h) => h.textContent);
  const choose = (host: Element, value: string) => host.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
  const options = (title: string) => (group(title)!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; label: string }[]; value: string });
  const apply = async (patch: Partial<TileLayout>) => { element.tile = { ...element.tile!, ...patch }; await settle(element); };
  return { element, patches, group, titles, choose, options, apply };
}
const sheet = (element: MhTilePanel) => deep(element, 'mh-sheet') as HTMLElement & { heading: string; subheading: string; back: boolean };

test('the RGBW lamp lets the slider take the white dim level', async () => {
  const p = await panel(rgbw());
  expect(p.options('De schuif regelt').options.map((o) => o.id)).toEqual(['dim', 'dim.white']);
  expect(p.options('De schuif regelt').options[1]!.label).toMatch(new RegExp(`^${rgbw().capabilities['dim.white']!.title} · `));
  expect(p.options('De schuif regelt').value).toBe('dim');
  p.choose(p.options('De schuif regelt'), 'dim.white');
  expect(p.patches).toEqual([{ patch: { spec: { ...tileOf(rgbw()).spec, dimCapabilityId: 'dim.white' } } }]);
});

test('a tap can switch the white mode instead', async () => {
  const p = await panel(rgbw());
  expect(p.options('Een tik op de tegel').options.map((o) => o.label)).toEqual(['Zet aan of uit', `${rgbw().capabilities['onoff.whitemode']!.title} aan of uit`]);
  p.choose(p.options('Een tik op de tegel'), 'onoff.whitemode');
  expect(p.patches).toEqual([{ patch: { spec: { ...tileOf(rgbw()).spec, onoffCapabilityId: 'onoff.whitemode' } } }]);
});

test('a sensor with two values lets you choose the big one', async () => {
  const p = await panel(climate);
  expect(p.options('Grote waarde').options.map((o) => o.id)).toEqual(['measure_temperature', 'measure_humidity']);
  p.choose(p.options('Grote waarde'), 'measure_humidity');
  expect(p.patches).toEqual([{ patch: { spec: { ...tileOf(climate).spec, capabilityId: 'measure_humidity' } } }]);
});

test('a sensor tile can have its history behind the value, narrow or wide', async () => {
  const narrow = await panel(climate);
  expect(narrow.titles()).toContain('Verloop');
  const p = await panel(climate, tileOf(climate, { size: 'wide' }));
  const toggle = p.group('Verloop')!.querySelector('mh-switch') as HTMLElement & { checked: boolean; label: string };
  expect([toggle.label, toggle.checked]).toEqual(['Verloop achter de waarde', false]);
  toggle.dispatchEvent(new CustomEvent('change', { detail: { checked: true }, bubbles: true, composed: true }));
  expect(p.patches).toEqual([{ patch: { spec: { ...tileOf(climate).spec, trend: true } } }]);
});

test('a switch can show another side value, or none', async () => {
  const p = await panel(plug);
  expect(p.options('Bijwaarde').options.map((o) => o.label)).toEqual(['measure_power · 45', 'Geen']);
  expect(p.options('Bijwaarde').value).toBe('measure_power');
  p.choose(p.options('Bijwaarde'), 'none');
  expect(p.patches).toEqual([{ patch: { spec: { ...tileOf(plug).spec, detailCapabilityId: null } } }]);
});

test('a multi-value tile takes three values in the order they are ticked', async () => {
  const p = await panel(dish);
  const boxes = () => [...p.group('Waarden op de tegel (drie)')!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  expect(boxes().map((b) => [b.getAttribute('aria-checked'), b.getAttribute('aria-disabled')])).toEqual([['true', null], ['true', null], ['true', null], ['false', 'true']]);
  boxes()[3]!.click();
  expect(p.patches).toEqual([]);
  boxes()[0]!.click();
  const two = { ...tileOf(dish).spec, capabilityIds: ['measure_upload', 'measure_latency'] } as TileLayout['spec'];
  expect(p.patches).toEqual([{ patch: { spec: two } }]);
  await p.apply({ spec: two });
  boxes()[3]!.click();
  const three = { ...two, capabilityIds: ['measure_upload', 'measure_latency', 'measure_obstruction'] } as TileLayout['spec'];
  expect(p.patches.at(-1)).toEqual({ patch: { spec: three } });
  // the last one cannot be taken away: a tile needs a value
  await p.apply({ spec: { ...two, capabilityIds: ['measure_upload'] } as TileLayout['spec'] });
  expect(boxes().find((b) => b.getAttribute('aria-checked') === 'true')!.getAttribute('aria-disabled')).toBe('true');
  expect(deepText(p.element)).toContain('Altijd breed: drie waarden passen niet in een smalle tegel.');
});

test('a plain lamp shows no slider group', async () => {
  const p = await panel(dimLamp);
  expect(p.titles()).toEqual(['Naam op de tegel', 'Icoon', 'Breedte', 'Hoogte']);
  expect((await panel(tank)).titles()).toEqual(['Naam op de tegel', 'Icoon', 'Breedte', 'Hoogte']);
});

test('an own name shows on the tile at once; empty goes back to the Homey name', async () => {
  const p = await panel(dimLamp);
  const field = p.group('Naam op de tegel')!.querySelector('mh-text-field') as HTMLElement & { value: string; placeholder: string; help: string };
  expect([field.value, field.placeholder, field.help]).toEqual(['', 'Plafond', 'Leeg laten volgt de naam in je Homey (Plafond).']);
  expect([sheet(p.element).heading, sheet(p.element).subheading]).toEqual(['Plafond', 'Tegel in Verlichting']);
  field.dispatchEvent(new CustomEvent('input', { detail: { value: 'Boven' }, bubbles: true, composed: true }));
  field.dispatchEvent(new CustomEvent('input', { detail: { value: '' }, bubbles: true, composed: true }));
  expect(p.patches).toEqual([{ patch: { label: 'Boven' }, typing: true }, { patch: { label: null }, typing: true }]);
  await p.apply({ label: 'Boven' });
  expect(sheet(p.element).heading).toBe('Boven');
});

test('choosing an icon and going back to Automatisch', async () => {
  const p = await panel(dimLamp);
  const row = () => p.group('Icoon')!;
  expect(deepText(row())).toContain('Automatisch');
  expect(deepText(row())).toContain('Het icoon dat de app bij dit apparaat kiest');
  row().querySelector<HTMLElement>('mh-button')!.click();
  await settle(p.element);
  expect([sheet(p.element).heading, sheet(p.element).back]).toEqual(['Icoon kiezen', true]);
  const picker = deep(p.element, 'mh-icon-picker') as HTMLElement & { value: string | null; auto: string };
  expect([picker.value, picker.auto]).toEqual([null, 'lightbulb']);
  picker.dispatchEvent(new CustomEvent('change', { detail: { icon: 'bed' }, bubbles: true, composed: true }));
  expect(p.patches).toEqual([{ patch: { icon: 'bed' } }]);
  await p.apply({ icon: 'bed' });
  sheet(p.element).dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
  await settle(p.element);
  expect(deepText(row())).toContain('Eigen icoon');
  expect(deepText(row())).toContain('Zelf gekozen uit de bibliotheek');
  row().querySelector<HTMLElement>('mh-button')!.click();
  await settle(p.element);
  deep(p.element, 'mh-icon-picker').dispatchEvent(new CustomEvent('change', { detail: { icon: null }, bubbles: true, composed: true }));
  expect(p.patches.at(-1)).toEqual({ patch: { icon: null } });
});

test('the width and height, and removing the tile', async () => {
  const p = await panel(dimLamp);
  const width = p.group('Breedte')!.querySelector('mh-choice-group') as HTMLElement & { value: string; options: { id: string; label: string; disabled?: boolean }[] };
  expect([width.value, width.options.map((o) => [o.id, o.disabled ?? false])]).toEqual([
    '2', [['1', false], ['2', false], ['3', false], ['4', false]],
  ]);
  expect(deepText(p.group('Breedte')!)).toContain('Breed, met schuif');
  p.choose(width, '1');
  p.choose(width, '3');
  const height = p.group('Hoogte')!.querySelector('mh-choice-group') as HTMLElement & { value: string; options: { id: string; label: string }[] };
  expect([height.value, height.options.map((o) => [o.id, o.label])]).toEqual([
    '1', [['1', '1 rij'], ['2', '2 rijen'], ['3', '3 rijen']],
  ]);
  p.choose(height, '2');
  expect(p.patches).toEqual([{ patch: { cols: 1 } }, { patch: { cols: 3 } }, { patch: { rows: 2 } }]);
  const removes = record(p.element, 'remove');
  deepAll(p.element, 'mh-button').find((b) => b.textContent!.includes('Tegel weghalen'))!.click();
  expect(removes).toHaveLength(1);
});

test('a multi-value tile disables width 1 and still offers widths 2..4 and heights 1..3', async () => {
  const p = await panel(dish);
  const width = p.group('Breedte')!.querySelector('mh-choice-group') as HTMLElement & { value: string; options: { id: string; disabled?: boolean }[] };
  expect(width.value).toBe('2');
  expect(width.options.map((o) => [o.id, o.disabled ?? false])).toEqual([['1', true], ['2', false], ['3', false], ['4', false]]);
  p.choose(width, '4');
  expect(p.patches).toEqual([{ patch: { cols: 4 } }]);
});

test('in panel mode the tile panel uses Panel as subheading and hides width and height', async () => {
  const p = await panel(dimLamp, tileOf(dimLamp), { inPanel: true });
  expect(sheet(p.element).subheading).toBe('Paneel');
  expect(p.titles()).toEqual(['Naam op de tegel', 'Icoon']);
});

test('switching the language keeps the panel open', async () => {
  const p = await panel(rgbw());
  p.element.t = createTranslate('en');
  await settle(p.element);
  expect(p.element.open).toBe(true);
  expect(p.titles()).toEqual(['Name on the tile', 'Icon', 'The slider controls', 'A tap on the tile', 'Width', 'Height']);
});

test('opening the panel again starts at the settings, not at the icons', async () => {
  const p = await panel(dimLamp);
  p.group('Icoon')!.querySelector<HTMLElement>('mh-button')!.click();
  await settle(p.element);
  p.element.open = false;
  await settle(p.element);
  p.element.open = true;
  await settle(p.element);
  expect(sheet(p.element).back).toBe(false);
  expect(p.titles()).toContain('Naam op de tegel');
});

test('camera tile settings show lens for multi-lens, refresh mode, fit, and up to 3 quick actions', async () => {
  const { cameras } = await import('../../helpers/cameras');
  const { guards } = await import('../../helpers/devices');
  const dual = cameras.doorbellDual();
  const snapshot = {
    ...camperSnapshot(),
    devices: { ...camperSnapshot().devices, [dual.id]: dual, [guards.lock.id]: guards.lock },
    flows: [{ id: 'flow-porch', name: 'Voordeurlicht', kind: 'flow' as const, startable: true }],
  };
  const baseSpec = tilesFor(dual)[0]! as Extract<TileLayout['spec'], { kind: 'camera' }>;
  const p = await panel(dual, tileLayout(baseSpec, { id: 'cam-1' }), { snapshot, sectionName: 'Camera’s' });
  expect(p.titles()).toContain('Lens');
  expect(p.titles()).toContain('Verversen');
  expect(p.titles()).toContain('Passend beeld');
  expect(p.titles()).toContain('Gekoppelde snelacties');

  // Choosing another lens emits spec.imageId.
  p.choose(p.options('Lens'), 'img-package');
  expect(p.patches.at(-1)).toEqual({ patch: { spec: { ...baseSpec, imageId: 'img-package' } } });

  // Choosing passive refresh mode sets refreshMode; auto omits it.
  p.choose(p.options('Verversen'), 'passive');
  expect(p.patches.at(-1)).toEqual({ patch: { spec: { ...baseSpec, refreshMode: 'passive' } } });
  await p.apply({ spec: { ...baseSpec, refreshMode: 'passive' } });
  p.choose(p.options('Verversen'), 'auto');
  expect(p.patches.at(-1)).toEqual({ patch: { spec: { ...baseSpec } } });
  await p.apply({ spec: { ...baseSpec } });

  // Choosing fit sets spec.fit.
  p.choose(p.group('Passend beeld')!.querySelector('mh-choice-group')!, 'contain');
  expect(p.patches.at(-1)).toEqual({ patch: { spec: { ...baseSpec, fit: 'contain' } } });

  // Adding a quick action opens the second stand and appends the chosen item.
  const addButton = p.group('Gekoppelde snelacties')!.querySelector<HTMLElement>('mh-button')!;
  addButton.click();
  await settle(p.element);
  expect([sheet(p.element).heading, sheet(p.element).back]).toEqual(['Snelactie toevoegen', true]);
  const lockRow = [...p.element.shadowRoot!.querySelectorAll<HTMLButtonElement>('button.quick-pick')].find((b) => b.textContent?.includes(guards.lock.name));
  expect(lockRow).not.toBeUndefined();
  lockRow!.click();
  expect(p.patches.at(-1)).toEqual({ patch: { spec: { ...baseSpec, quickActions: [{ kind: 'device', deviceId: guards.lock.id }] } } });

  // At 3 quick actions, add button is disabled and remove deletes one item.
  const fullSpec: Extract<TileLayout['spec'], { kind: 'camera' }> = {
    ...baseSpec,
    quickActions: [
      { kind: 'device', deviceId: guards.lock.id },
      { kind: 'device', deviceId: 'device-1' },
      { kind: 'flow', flowId: 'flow-porch', flowKind: 'flow' },
    ],
  };
  await p.apply({ spec: fullSpec });
  const addWhenFull = p.group('Gekoppelde snelacties')!.querySelector<HTMLElement & { disabled: boolean }>('mh-button.add-quick')!;
  expect(addWhenFull.disabled).toBe(true);
  const removeFirst = p.group('Gekoppelde snelacties')!.querySelector<HTMLButtonElement>('button.remove-quick')!;
  removeFirst.click();
  expect(p.patches.at(-1)).toEqual({
    patch: {
      spec: {
        ...baseSpec,
        quickActions: [
          { kind: 'device', deviceId: 'device-1' },
          { kind: 'flow', flowId: 'flow-porch', flowKind: 'flow' },
        ],
      },
    },
  });
});

test('single-lens camera hides lens selector in tile panel', async () => {
  const { cameras } = await import('../../helpers/cameras');
  const cam = cameras.mains();
  const p = await panel(cam, tileOf(cam), { sectionName: 'Camera’s' });
  expect(p.titles()).not.toContain('Lens');
  expect(p.titles()).toContain('Verversen');
});


type Choice = HTMLElement & { label: string; value: string; options: { id: string; label: string }[]; updateComplete: Promise<unknown> };

/** The panel in a house with these files, and the window that a photo or an icon is asked for in. */
async function withFiles(files: Partial<SeenFile>[], partial: Partial<TileLayout> = {}, { device = dimLamp, off = false, ...props }: { device?: Device; off?: boolean; ownIcons?: boolean } = {}) {
  const source = fakeFiles(files);
  const p = await panel(device, tileOf(device, partial), { files: filesContext(source, () => off), ...props });
  const asked: PickFileDetail[] = [];
  p.element.addEventListener('pick-file', (event) => {
    event.preventDefault();
    asked.push((event as CustomEvent<PickFileDetail>).detail);
  });
  const section = () => p.group('Icoon')!;
  const face = () => section().querySelector<Choice>('mh-choice-group');
  /** A tap on one of the choices, as somebody gives it. */
  const tap = async (id: string) => {
    face()!.shadowRoot!.querySelector<HTMLElement>(`[data-id="${id}"]`)!.click();
    await settle(p.element);
  };
  /** What comes back from the window, with the focus where it goes after that. */
  const answer = async (ref: string | null) => {
    asked.at(-1)!.done(ref);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    await settle(p.element);
    await new Promise((resolve) => { requestAnimationFrame(resolve); });
  };
  const notes = () => [...section().querySelectorAll('mh-note')].map((note) => note.textContent!.trim());
  const shown = () => section().querySelector<HTMLElement & { src: string | null }>('mh-photo');
  const row = () => section().querySelector('.row')!;
  return { ...p, source, asked, section, face, tap, answer, notes, shown, row };
}

describe('a photo in the place of the icon', () => {
  test('every device can have one, but not a camera or a tank', async () => {
    const { cameras } = await import('../../helpers/cameras');
    const offers = async (device: Device) => {
      const p = await withFiles([{ name: 'eettafel' }], {}, { device });
      return p.face() !== null;
    };
    for (const device of [dimLamp, rgbw(), plug, climate, motion, dish, guards.lock, Object.values(covers)[0]!, Object.values(vacuums)[0]!]) expect([device.name, await offers(device)]).toEqual([device.name, true]);
    for (const device of [cameras.mains(), tank]) expect([device.name, await offers(device)]).toEqual([device.name, false]);
  });

  test('the icon is chosen until there is a photo, and its row is the one there always was', async () => {
    const p = await withFiles([{ name: 'eettafel' }]);
    const { label, value, options } = p.face()!;
    expect([label, value, options.map((option) => [option.id, option.label])]).toEqual(['Op de plek van het icoon', 'icon', [['icon', 'Icoon'], ['photo', 'Foto']]]);
    const without = await panel(dimLamp);
    expect(p.row().outerHTML.replace(/<!--.*?-->/g, '')).toBe(without.group('Icoon')!.querySelector('.row')!.outerHTML.replace(/<!--.*?-->/g, ''));
    p.row().querySelector<HTMLElement>('mh-button')!.click();
    await settle(p.element);
    expect(sheet(p.element).heading).toBe('Icoon kiezen');
  });

  test('Foto asks for a photo of the house and puts it on the tile', async () => {
    const p = await withFiles([{ name: 'eettafel' }], { icon: 'bed' });
    await p.tap('photo');
    expect(p.asked.map(({ kind }) => kind)).toEqual(['photo']);
    expect(p.patches).toEqual([]);
    await p.answer('asset:eettafel');
    // the icon stays for when the photo is not there
    expect(p.patches).toEqual([{ patch: { photo: 'asset:eettafel' } }]);
    await p.apply({ photo: 'asset:eettafel' });
    expect(p.face()!.value).toBe('photo');
    expect(p.shown()!.src).toBe(p.source.address(p.source.view().files[0]!.id, 'small'));
    expect(deepText(p.row())).toContain('eettafel');
    expect(p.notes()).toEqual([]);
  });

  test('without a choice in that window the icon stays, and the focus is back on the choice', async () => {
    const p = await withFiles([{ name: 'eettafel' }]);
    await p.tap('photo');
    await p.answer(null);
    expect(p.patches).toEqual([]);
    expect(p.face()!.value).toBe('icon');
    expect(deepActiveElement()).toBe(p.face()!.shadowRoot!.querySelector('[data-id="icon"]'));
    // and it can be asked for once more
    await p.tap('photo');
    expect(p.asked).toHaveLength(2);
    // the app has it on the tile at once
    p.element.addEventListener('set-tile', () => { p.element.tile = tileOf(dimLamp, { photo: 'asset:eettafel' }); });
    await p.answer('asset:eettafel');
    expect(deepActiveElement()).toBe(p.face()!.shadowRoot!.querySelector('[data-id="photo"]'));
  });

  test('where nothing opens to choose in, the icon stays too', async () => {
    const element = await mount<MhTilePanel>('mh-tile-panel', { open: true, tile: tileOf(dimLamp), device: dimLamp, files: filesContext(fakeFiles([])) });
    const patches = record<Patch>(element, 'set-tile');
    const face = element.shadowRoot!.querySelector<Choice>('mh-choice-group')!;
    face.shadowRoot!.querySelector<HTMLElement>('[data-id="photo"]')!.click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    await settle(element);
    expect([face.value, patches]).toEqual(['icon', []]);
  });

  test('Icoon takes the photo away and leaves the icon that was chosen', async () => {
    const p = await withFiles([{ name: 'eettafel' }], { icon: 'bed', photo: 'asset:eettafel' });
    expect(p.face()!.value).toBe('photo');
    await p.tap('icon');
    expect(p.patches).toEqual([{ patch: { photo: null } }]);
    expect(p.asked).toEqual([]);
    p.element.tile = tileOf(dimLamp, { icon: 'bed' });
    await settle(p.element);
    expect(p.shown()).toBeNull();
    expect(p.row().querySelector('mh-icon')!.getAttribute('name')).toBe('bed');
    expect(deepText(p.row())).toContain('Eigen icoon');
  });

  test('Andere asks for another one, and has the focus again after that', async () => {
    const p = await withFiles([{ name: 'eettafel' }, { name: 'strand' }], { photo: 'asset:eettafel' });
    const other = () => p.row().querySelector<HTMLElement>('mh-button')!;
    expect(other().textContent).toBe('Andere');
    other().click();
    expect(p.asked.map(({ kind }) => kind)).toEqual(['photo']);
    await p.answer('asset:strand');
    expect(p.patches).toEqual([{ patch: { photo: 'asset:strand' } }]);
    expect(deepActiveElement()).toBe(other().shadowRoot!.querySelector('button'));
    await p.apply({ photo: 'asset:strand' });
    expect(deepText(p.row())).toContain('strand');
  });

  test('a photo with another name since then is called as it is now', async () => {
    const p = await withFiles([{ name: 'zithoek', aliases: ['eettafel'] }], { photo: 'asset:eettafel' });
    expect(deepText(p.row())).toContain('zithoek');
    expect(p.shown()!.src).toMatch(/size=small$/);
    expect(p.notes()).toEqual([]);
  });

  test('one that looks like an alarm by day or at night can be chosen, with a warning', async () => {
    for (const red of ['#ba1a1a', '#ffdad6', '#93000a']) {
      const p = await withFiles([{ name: 'tulpen', colours: [red, '#2050a0'], average: '#8090c0' }], { photo: 'asset:tulpen' });
      expect([red, p.notes()]).toEqual([red, ['Deze foto lijkt op een alarm.']]);
      expect(p.shown()).not.toBeNull();
    }
    const blue = await withFiles([{ name: 'meer', colours: ['#2050a0', '#ba1a1a'], average: '#8090c0' }], { photo: 'asset:meer' });
    expect(blue.notes()).toEqual([]);
  });

  test('one from someone else that looks like an alarm is not taken, and it says which and why', async () => {
    const p = await withFiles([{ name: 'eettafel' }, { name: 'zonnestraal', noTile: true }], { photo: 'asset:eettafel' });
    const seen: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { seen.push(this); });
    p.row().querySelector<HTMLElement>('mh-button')!.click();
    await p.answer('asset:zonnestraal');
    expect(p.patches).toEqual([]);
    expect(deepText(p.row())).toContain('eettafel');
    expect(p.notes()).toEqual(['zonnestraal Deze foto is van een ander en lijkt op een alarm; hij kan niet op een tegel.']);
    expect(p.section().querySelector('mh-note')!.getAttribute('role')).toBe('alert');
    // on a low window too
    expect(seen).toEqual([p.section().querySelector('mh-note')]);
    // it goes with the next choice
    p.row().querySelector<HTMLElement>('mh-button')!.click();
    await settle(p.element);
    expect(p.notes()).toEqual([]);
    // from the icon too: then that stays
    const q = await withFiles([{ name: 'zonnestraal', noTile: true }]);
    await q.tap('photo');
    await q.answer('asset:zonnestraal');
    expect([q.patches, q.face()!.value, q.notes().length]).toEqual([[], 'icon', 1]);
    await q.apply({ id: 't-2' });
    expect(q.notes()).toEqual([]);
    // and one that is on the tile already is not drawn there either
    const r = await withFiles([{ name: 'zonnestraal', noTile: true }], { photo: 'asset:zonnestraal' });
    expect([r.shown(), r.notes()]).toEqual([null, ['Deze foto is van een ander en lijkt op een alarm; hij kan niet op een tegel.']]);
  });

  test('of one that is not there it says so, with the icon that the tile shows', async () => {
    const about = async (files: Partial<SeenFile>[], off = false) => {
      const p = await withFiles(files, { icon: 'bed', photo: 'asset:eettafel' }, { off });
      expect([p.face()!.value, p.shown(), p.row().querySelector('mh-icon')!.getAttribute('name')]).toEqual(['photo', null, 'bed']);
      expect(deepText(p.row())).toContain('eettafel');
      expect(deepText(p.row())).toContain('Andere');
      return p.notes();
    };
    expect(await about([])).toEqual(['Deze foto staat niet meer in Bestanden.']);
    // the name is that of an icon now
    expect(await about([{ name: 'eettafel', kind: 'icon' }])).toEqual(['Deze foto staat niet meer in Bestanden.']);
    // it is in the list, but what is in it is gone
    expect(await about([{ name: 'eettafel', lost: 'missing' }])).toEqual(['De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.']);
    expect(await about([{ name: 'eettafel' }], true)).toEqual(['In de veilige stand zijn foto’s niet te zien.']);
  });

  test('while the list is not here yet it says nothing of a photo that is not in it', async () => {
    const p = await withFiles([], { photo: 'asset:eettafel' });
    p.source.say({ why: 'wait' });
    p.element.files = filesContext(p.source);
    await settle(p.element);
    expect([p.face()!.value, p.notes()]).toEqual(['photo', []]);
    expect(deepText(p.row())).toContain('eettafel');
  });

  test('what comes in for another tile, or after the window closed, is not used', async () => {
    const p = await withFiles([{ name: 'eettafel' }]);
    await p.tap('photo');
    await p.apply({ id: 't-2' });
    await p.answer('asset:eettafel');
    await p.tap('photo');
    p.element.open = false;
    await settle(p.element);
    await p.answer('asset:eettafel');
    expect(p.patches).toEqual([]);
  });

  test('without files the window is as it always was, also on a tile with a photo', async () => {
    const plain = structure((await panel(dimLamp)).element);
    for (const files of [undefined, filesContext(createNoFiles())]) {
      const p = await panel(dimLamp, tileOf(dimLamp, { photo: 'asset:eettafel' }), { files });
      expect(structure(p.element)).toBe(plain);
      expect([...p.group('Icoon')!.children].map((child) => `${child.localName} ${child.className}`.trim())).toEqual(['h3', 'div row']);
    }
  });
});

describe('an icon out of the files in the place of the icon', () => {
  type Switch = HTMLElement & { checked: boolean; label: string };
  const icons = (files: Partial<SeenFile>[], partial: Partial<TileLayout> = {}, how: { device?: Device; off?: boolean } = {}) =>
    withFiles(files.map((file) => ({ kind: 'icon', ...file })), partial, { ownIcons: true, ...how });
  const colours = (p: { section(): Element }) => p.section().querySelector<Switch>('mh-switch');
  const drawnFile = (p: { row(): Element }) => (p.row().querySelector('mh-icon') as HTMLElement & { file: { address: string; colours: boolean } | null }).file;
  const OTHER = 'Dit icoon is van een ander en kan hier niet. Op een slot, garagedeur, alarm en alarmsensor staat alleen een icoon uit dit huis.';

  test('there are three choices then, but not on a camera or a tank', async () => {
    const p = await icons([]);
    expect(p.face()!.options.map(({ id, label }) => [id, label])).toEqual([['icon', 'Icoon'], ['photo', 'Foto'], ['file', 'Uit Bestanden']]);
    const { cameras } = await import('../../helpers/cameras');
    for (const device of [cameras.mains(), tank]) expect([device.name, (await icons([], {}, { device })).face()]).toEqual([device.name, null]);
    for (const device of [guards.lock, plug, dish]) expect([device.name, (await icons([], {}, { device })).face()!.options.length]).toEqual([device.name, 3]);
  });

  test('until the app draws them, and without files, the window is as it always was', async () => {
    const [plain, photo] = [await panel(dimLamp), await withFiles([])];
    for (const files of [undefined, filesContext(createNoFiles())]) {
      expect(structure((await panel(dimLamp, tileOf(dimLamp, { iconFile: { file: 'asset:kap' } }), { files, ownIcons: true })).element)).toBe(structure(plain.element));
    }
    const p = await withFiles([{ name: 'kap', kind: 'icon' }], { iconFile: { file: 'asset:kap', colours: true } });
    expect(p.face()!.options.map(({ id }) => id)).toEqual(['icon', 'photo']);
    expect(structure(p.element)).toBe(structure(photo.element));
  });

  test('Eigen icoon asks for an icon of the house and puts it on the tile', async () => {
    const p = await icons([{ name: 'kap' }], { icon: 'bed' });
    await p.tap('file');
    expect([p.asked.map(({ kind }) => kind), p.patches]).toEqual([['icon'], []]);
    await p.answer('asset:kap');
    expect(p.patches).toEqual([{ patch: { iconFile: { file: 'asset:kap' } } }]);
    await p.apply({ iconFile: { file: 'asset:kap' } });
    expect(p.face()!.value).toBe('file');
    expect(drawnFile(p)).toEqual({ address: p.source.address(p.source.view().files[0]!.id), colours: false });
    expect(deepText(p.row())).toContain('kap');
    expect(p.notes()).toEqual([]);
  });

  test('without a choice in that window everything stays, and the focus is back on the choice', async () => {
    const p = await icons([{ name: 'eettafel', kind: 'photo' }], { photo: 'asset:eettafel' });
    await p.tap('file');
    await p.answer(null);
    expect([p.patches, p.face()!.value]).toEqual([[], 'photo']);
    expect(deepActiveElement()).toBe(p.face()!.shadowRoot!.querySelector('[data-id="photo"]'));
  });

  test('its own colours are a choice, and stay one when another icon comes in its place', async () => {
    const p = await icons([{ name: 'kap' }, { name: 'bol' }], { iconFile: { file: 'asset:kap' } });
    expect([colours(p)!.label, colours(p)!.checked]).toEqual(['Eigen kleuren', false]);
    expect(deepText(p.section())).toContain('Uit: het icoon krijgt één kleur en volgt aan en uit');
    const turn = (checked: boolean) => colours(p)!.dispatchEvent(new CustomEvent('change', { detail: { checked }, bubbles: true, composed: true }));
    turn(true);
    expect(p.patches).toEqual([{ patch: { iconFile: { file: 'asset:kap', colours: true } } }]);
    await p.apply({ iconFile: { file: 'asset:kap', colours: true } });
    expect([colours(p)!.checked, drawnFile(p)!.colours]).toEqual([true, true]);
    p.row().querySelector<HTMLElement>('mh-button')!.click();
    await p.answer('asset:bol');
    expect(p.patches.at(-1)).toEqual({ patch: { iconFile: { file: 'asset:bol', colours: true } } });
    expect(deepActiveElement()).toBe(p.row().querySelector('mh-button')!.shadowRoot!.querySelector('button'));
    turn(false);
    expect(p.patches.at(-1)).toEqual({ patch: { iconFile: { file: 'asset:kap' } } });
  });

  test('where a real state is said it has one colour, whatever was chosen, and says so', async () => {
    for (const device of [guards.lock, motion]) {
      const p = await icons([{ name: 'kap', colours: ['#ba1a1a'], average: '#ba1a1a' }], { iconFile: { file: 'asset:kap', colours: true } }, { device });
      expect([colours(p), drawnFile(p)!.colours, p.notes()]).toEqual([null, false, []]);
      expect(deepText(p.section())).toContain('Op een slot, garagedeur, alarm en alarmsensor heeft een icoon altijd één kleur.');
    }
  });

  test('one of somebody else is not taken there, and is not drawn there either', async () => {
    for (const other of [{ from: 'package' }, { other: true }] as const) {
      const p = await icons([{ name: 'kap', ...other }], {}, { device: guards.lock });
      await p.tap('file');
      await p.answer('asset:kap');
      expect([p.patches, p.face()!.value, p.notes()]).toEqual([[], 'icon', [`kap ${OTHER}`]]);
      expect(p.section().querySelector('mh-note')!.getAttribute('role')).toBe('alert');
      const q = await icons([{ name: 'kap', ...other }], { iconFile: { file: 'asset:kap' } }, { device: guards.lock });
      expect([drawnFile(q), q.notes()]).toEqual([null, [OTHER]]);
      // on an ordinary tile it can be chosen
      const r = await icons([{ name: 'kap', ...other }]);
      await r.tap('file');
      await r.answer('asset:kap');
      expect(r.patches).toEqual([{ patch: { iconFile: { file: 'asset:kap' } } }]);
    }
  });

  test('one that looks like an alarm gets a warning once it has its own colours', async () => {
    const red = { name: 'tulp', colours: ['#ba1a1a', '#2050a0'], average: '#8090c0' };
    expect((await icons([red], { iconFile: { file: 'asset:tulp', colours: true } })).notes()).toEqual(['Dit icoon lijkt op een alarm.']);
    expect((await icons([red], { iconFile: { file: 'asset:tulp' } })).notes()).toEqual([]);
    expect((await icons([{ name: 'meer', colours: ['#2050a0'] }], { iconFile: { file: 'asset:meer', colours: true } })).notes()).toEqual([]);
  });

  test('one from someone else that looks like an alarm cannot be chosen', async () => {
    const no = 'Dit icoon is van een ander en lijkt op een alarm; het kan niet op een tegel.';
    const p = await icons([{ name: 'tulp', noTile: true }]);
    await p.tap('file');
    await p.answer('asset:tulp');
    expect([p.patches, p.face()!.value, p.notes()]).toEqual([[], 'icon', [`tulp ${no}`]]);
    const q = await icons([{ name: 'tulp', noTile: true }], { iconFile: { file: 'asset:tulp' } });
    expect([drawnFile(q), q.notes()]).toEqual([null, [no]]);
  });

  test('of one that is not there it says so, with the icon that the tile shows', async () => {
    const about = async (files: Partial<SeenFile>[], off = false) => {
      const p = await icons(files, { icon: 'bed', iconFile: { file: 'asset:kap' } }, { off });
      expect([p.face()!.value, drawnFile(p), p.row().querySelector('mh-icon')!.getAttribute('name')]).toEqual(['file', null, 'bed']);
      expect(deepText(p.row())).toContain('kap');
      return p.notes();
    };
    expect(await about([])).toEqual(['Dit icoon staat niet meer in Bestanden. Je ziet het gewone icoon.']);
    expect(await about([{ name: 'kap', kind: 'photo' }])).toEqual(['Dit icoon staat niet meer in Bestanden. Je ziet het gewone icoon.']);
    expect(await about([{ name: 'kap', lost: 'missing' }])).toEqual(['De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.']);
    expect(await about([{ name: 'kap' }], true)).toEqual(['In de veilige stand zijn eigen iconen niet te zien.']);
  });

  test('Icoon takes it away and leaves the icon that was chosen', async () => {
    const p = await icons([{ name: 'kap' }], { icon: 'bed', iconFile: { file: 'asset:kap' } });
    await p.tap('icon');
    expect([p.patches, p.asked]).toEqual([[{ patch: { iconFile: null } }], []]);
    p.element.tile = tileOf(dimLamp, { icon: 'bed' });
    await settle(p.element);
    expect(p.row().querySelector('mh-icon')!.getAttribute('name')).toBe('bed');
    expect(deepText(p.row())).toContain('Zelf gekozen uit de bibliotheek');
  });
});

describe('what a tile is drawn with', () => {
  const slot = '<slot name="buiten" label="Buiten" for="sensor"/>';
  const text = (name: string, before = '') => `<template name="${name}" for="light">${before}<face size="small"><name/></face></template>`;
  const [ROUND, PLACES] = ['tpl-0000000000000001', 'tpl-0000000000000002'] as const;
  /** The panel in a house with templates; `theme` draws lamps with that one. */
  async function withTemplates(device: Device = dimLamp, partial: Partial<TileLayout> = {}, theme: string | false = false, props: Record<string, unknown> = {}) {
    const library = fakeTemplates([{ id: ROUND, text: text('Ronde dimmer') }, { id: PLACES, text: text('Met buiten', slot) }], { 't-1': { kinds: { light: theme }, items: [], files: [] } });
    const { ctx } = fakeContext([device, climate]);
    const prepare = createPreparer();
    const templates = templatesContext(library, { choose: (spec, on) => chooseTemplate(spec, on, {
      doc: library.list(), theme: 't-1', prepare, getDevice: (id) => ctx.store.getDevice(id), writtenHere: library.writtenHere, safe: false, contrast: false,
    }) });
    const p = await panel(device, tileOf(device, partial), { ctx: { ...ctx, templates }, library, ...props });
    const look = () => p.element.shadowRoot!.querySelector<MhTileLook>('mh-tile-look');
    const rest = async () => { for (let i = 0; i < 8; i += 1) { await settle(p.element); await look()?.updateComplete; } };
    await rest();
    return { ...p, library, look, rest, press: async (name: string) => { buttonIn(p.element.shadowRoot!, name).click(); await rest(); } };
  }

  test('without the templates of the app the window is as it always was', async () => {
    const plain = structure((await panel(dimLamp)).element);
    const { ctx } = fakeContext([dimLamp]);
    for (const props of [{ ctx }, { ctx: { ...ctx, templates: templatesContext() } }, { library: fakeTemplates() }, { ctx: { ...ctx, templates: templatesContext() }, library: createNoTemplates() }]) {
      expect(structure((await panel(dimLamp, tileOf(dimLamp), props)).element)).toBe(plain);
    }
    const camera = (await import('../../helpers/cameras')).cameras.mains();
    expect((await withTemplates(camera)).look()).toBeNull();
  });

  test('it stands in the settings, and its choices open in their place', async () => {
    const p = await withTemplates(dimLamp, {}, ROUND, { editor: true });
    expect(renderedText(p.look()!).replace(/\s+/g, ' ')).toContain('Zoals het thema Nu Ronde dimmer');
    await p.press('Uiterlijk wijzigen');
    expect([sheet(p.element).heading, sheet(p.element).subheading, sheet(p.element).back]).toEqual(['Uiterlijk', dimLamp.name, true]);
    expect(deepText(p.element)).toContain('Sjabloon bewerken');
    const list = p.look()!.shadowRoot!.querySelector<HTMLElement>('mh-radio-list')!;
    list.shadowRoot!.querySelector<HTMLElement>(`[data-id="${PLACES}"]`)!.click();
    expect(p.patches).toEqual([{ patch: { template: { use: PLACES } } }]);
    // the choices stay: the devices that it asks for come next
    await p.apply({ template: { use: PLACES } });
    await p.rest();
    await p.press('Kiezen · Buiten');
    const back = async () => { sheet(p.element).dispatchEvent(new CustomEvent('back')); await p.rest(); };
    await back();
    expect([sheet(p.element).heading, p.look()!.shadowRoot!.querySelector('mh-radio-list') !== null]).toEqual(['Uiterlijk', true]);
    await back();
    expect([sheet(p.element).heading, sheet(p.element).back]).toEqual([dimLamp.name, false]);
    expect(p.look()!.whole).toBe(false);
  });

  test('with a template the icon says who decides where it stands, and can still be chosen', async () => {
    const hint = 'Ronde dimmer bepaalt waar het icoon staat.';
    for (const [tile, theme, there] of [[{ template: { use: ROUND } }, false, true], [{}, ROUND, true], [{}, false, false], [{ template: { use: false } }, ROUND, false], [{ template: { use: PLACES } }, false, false]] as [Partial<TileLayout>, string | false, boolean][]) {
      const p = await withTemplates(dimLamp, tile, theme);
      expect([tile, theme, deepText(p.group('Icoon')!).includes(hint)]).toEqual([tile, theme, there]);
    }
    const p = await withTemplates(dimLamp, { template: { use: ROUND } });
    p.group('Icoon')!.querySelector<HTMLElement>('.row mh-button')!.click();
    await p.rest();
    expect(sheet(p.element).heading).toBe('Icoon kiezen');
    p.element.shadowRoot!.querySelector('mh-icon-picker')!.dispatchEvent(new CustomEvent('change', { detail: { icon: 'bed' }, bubbles: true, composed: true }));
    expect(p.patches).toEqual([{ patch: { icon: 'bed' } }]);
  });

  test('it hears of the templates only while it is open', async () => {
    const p = await withTemplates(dimLamp, { template: { use: ROUND } });
    expect(p.library.heard()).toBeGreaterThan(1);
    p.library.put([{ id: ROUND, text: text('Halve dimmer'), rev: 2 }]);
    await p.rest();
    expect(deepText(p.group('Icoon')!)).toContain('Halve dimmer bepaalt');
    p.element.open = false;
    await p.rest();
    // only what the app gave listens then
    expect(p.library.heard()).toBe(1);
  });
});

test('how many decimals a number has is chosen for each of them, for the whole house', async () => {
  const p = await panel(climate);
  const sets = record<unknown>(p.element, 'set-places');
  const choice = () => p.group('Cijfers achter de komma')!.querySelector('mh-choice-group') as HTMLElement & { value: string; options: { id: string; label: string }[] };
  expect(choice().options.map(({ label }) => label)).toEqual(['Automatisch', '0', '1', '2', '3', '4']);
  expect(choice().value).toBe('auto');
  p.choose(choice(), '3');
  p.choose(choice(), '0');
  p.choose(choice(), 'auto');
  const ref = { deviceId: climate.id, capabilityId: 'measure_temperature' };
  expect([sets, p.patches]).toEqual([[{ ref, places: 3 }, { ref, places: 0 }, { ref, places: null }], []]);
  const cap = climate.capabilities['measure_temperature']!;
  p.element.device = { ...climate, capabilities: { ...climate.capabilities, measure_temperature: { ...cap, value: 20.5, places: 2 } } };
  await settle(p.element);
  expect(choice().value).toBe('2');
  expect(p.group('Cijfers achter de komma')!.textContent).toContain('20,50');
});

test('a tile without a number has no decimals to choose', async () => {
  for (const device of [dimLamp, motion]) expect((await panel(device)).titles()).not.toContain('Cijfers achter de komma');
});
