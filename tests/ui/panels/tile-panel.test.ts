// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import { createTranslate } from '../../../src/i18n';
import type { Device } from '../../../src/homey/types';
import type { TileLayout } from '../../../src/layout/types';
import '../../../src/ui/tiles/index';
import '../../../src/ui/panels/tile-panel';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { climate, dimLamp, dish, plug, tank } from '../../dashboard/samples';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { camperSnapshot } from '../../helpers/fake-hub';
import { tileLayout } from '../../helpers/layout';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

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

