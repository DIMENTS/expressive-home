import { describe, expect, test } from 'vitest';
import { isDeviceTile, type DeviceTileSpec, type FlowTileSpec } from '../../src/dashboard/types';
import { tilesFor } from '../../src/dashboard/classify';
import { toSnapshot } from '../../src/homey/map';
import type { Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { houseRaw } from '../../src/mock/house';
import { checkOn, readTemplate, writeTemplate } from '../../src/templates/check';
import { drawFace, type DrawnBlock, type DrawnFace } from '../../src/templates/draw';
import { faceFor } from '../../src/templates/faces';
import { isStarterId, isTemplateId } from '../../src/templates/ids';
import { createPreparer } from '../../src/templates/prepare';
import { createTemplateScope, flowTile } from '../../src/templates/scope';
import { STARTERS, starterText } from '../../src/templates/starters';
import { TEMPLATE_KINDS, TEMPLATE_LIMITS, type Block, type FaceSize, type ForKind } from '../../src/templates/types';
import { tileView } from '../../src/ui/model/tile-view';
import { tileOf } from '../helpers/every-tile';
import { ROUND_DIMMER } from '../helpers/template-texts';

const [nl, en] = [createTranslate('nl'), createTranslate('en')];
const LANGUAGES = [['nl', nl], ['en', en]] as const;
const PHOTO = 'asset:auto';
const NOW = new Date(2026, 10, 24, 19, 8);
const SIZES: readonly FaceSize[] = ['small', 'wide', 'tall', 'large'];
const [DIMMER, CHART, RING, CHIPS, PHOTO_BAR, PLAIN] = ['tpl-start-dimmer', 'tpl-start-chart', 'tpl-start-ring', 'tpl-start-chips', 'tpl-start-photo', 'tpl-start-plain'] as const;

const textOf = (id: string, t = nl, photo?: string): string => starterText(id, t, photo)!;
const blocksOf = (blocks: readonly Block[]): Block[] => blocks.flatMap((block) => [block, ...blocksOf(block.children)]);
const allBlocks = (id: string): Block[] => blocksOf(readTemplate(textOf(id)).template!.faces.flatMap((face) => face.blocks));

/** What a starter shows on a tile. */
function drawn(id: string, device: Device, spec: DeviceTileSpec, size: FaceSize = 'small', photo?: string): DrawnFace {
  const prepared = createPreparer().of({ id, rev: 1, text: textOf(id, nl, photo) })!;
  return drawFace(prepared, size, {
    spec, device, view: tileView(spec, device, nl), slots: {}, now: NOW, t: nl, snapshot: null, net: null, getDevice: () => device, canControl: true, editing: false, house: true,
  })!;
}
const all = (blocks: readonly DrawnBlock[]): DrawnBlock[] => blocks.flatMap((block) => [block, ...all(block.children)]);
const words = (face: DrawnFace): string[] => all(face.blocks).flatMap(({ text, unit }) => (text === undefined ? [] : [`${text}${unit ?? ''}`]));
const pills = (face: DrawnFace): [string | undefined, string | undefined][] => all(face.blocks).filter(({ kind }) => kind === 'chip').map(({ icon, text }) => [icon, text]);

/** The devices of the example house by their id, with the tile they get by themselves. */
const house = toSnapshot(houseRaw('nl')).devices;
function ofHouse(id: string, values: Readonly<Record<string, unknown>> = {}): [Device, DeviceTileSpec] {
  const device = structuredClone(house[id]!);
  for (const [cap, value] of Object.entries(values)) device.capabilities[cap]!.value = value as never;
  return [device, tilesFor(device)[0] as DeviceTileSpec];
}

test('six of them, under an id that never changes', () => {
  expect(STARTERS.map(({ id, kinds }) => [id, kinds])).toEqual([
    ['tpl-start-dimmer', ['light']], ['tpl-start-chart', ['sensor']], ['tpl-start-ring', ['climate']], ['tpl-start-chips', ['multi', 'climate']],
    ['tpl-start-photo', ['car', 'charger', 'tank']], ['tpl-start-plain', ['any']],
  ]);
  expect(STARTERS.every(({ id }) => isTemplateId(id) && isStarterId(id))).toBe(true);
  expect(STARTERS.map(({ name }) => nl(name))).toEqual(['Ronde dimmer', 'Groot getal met grafiek', 'Ring', 'Waarden als chips', 'Foto met balk', 'Strak']);
  for (const id of ['tpl-start-none', 'constructor', '', 'tpl-0123456789abcdef']) expect(starterText(id, nl)).toBeNull();
});

describe.each(LANGUAGES)('in %s', (_language, t) => {
  test.each(STARTERS.flatMap((starter) => [undefined, PHOTO].map((photo) => [starter.id, photo ?? 'no photo', starter, photo] as const)))('%s with %s is right, and written as it is kept', (id, _with, starter, photo) => {
    const text = starterText(id, t, photo)!;
    const read = readTemplate(text);
    expect(read.problems).toEqual([]);
    expect(read.template).toMatchObject({ name: t(starter.name), kinds: starter.kinds, slots: [], css: '' });
    expect(writeTemplate(read)).toBe(text);
    // every size a tile can have gets a face of it
    for (const size of SIZES) expect(faceFor(read.template!, size)).not.toBeNull();
    expect(new TextEncoder().encode(text).length).toBeLessThan(TEMPLATE_LIMITS.textBytes / 4);
  });
});

test('the words are those of the language, and only a photo makes a difference', () => {
  expect(textOf(DIMMER)).toBe(ROUND_DIMMER);
  expect(textOf(DIMMER, en)).toContain('{if active}{dim}{else}Off{end}');
  expect(textOf(RING, en)).toMatch(/now.*to \{target_temperature/s);
  for (const { id } of STARTERS) expect(textOf(id, nl, PHOTO) === textOf(id)).toBe(id !== PHOTO_BAR);
});

describe('what a device of its kind cannot show of it', () => {
  const kindsOf = (kinds: readonly ForKind[]) => (kinds.includes('any') ? TEMPLATE_KINDS : kinds) as readonly (typeof TEMPLATE_KINDS)[number][];
  /** What is left to the dashboard, or is not there: every other kind of tile shows all of it. */
  const EXPECTED: Readonly<Record<string, readonly string[]>> = {
    'tpl-start-chips multi': ['target_temperature', 'measure_co2', 'measure_pm25', 'measure_luminance', 'measure_wind_strength', 'measure_rain', 'measure_power', 'meter_power', 'measure_battery'],
    'tpl-start-chips climate': ['measure_humidity', 'measure_co2', 'measure_pm25', 'measure_pressure', 'measure_luminance', 'measure_wind_strength', 'measure_rain', 'measure_power', 'meter_power', 'measure_battery'],
    // its number is how much it charges with, and its state is said below
    'tpl-start-photo charger': ['real state', 'level', 'real state'], 'tpl-start-photo car': ['measure_power'], 'tpl-start-photo tank': ['measure_power'],
    'tpl-start-plain button': ['value'], 'tpl-start-plain guard': ['real state'], 'tpl-start-plain charger': ['real state'], 'tpl-start-plain mower': ['real state'], 'tpl-start-plain cooking': ['real state'],
    'tpl-start-plain appliance': ['real state'], 'tpl-start-plain fridge': ['real state'],
  };

  test.each(STARTERS.flatMap(({ id, kinds }) => kindsOf(kinds).filter((kind) => kind !== 'flow').map((kind) => [id, kind] as const)))('%s on a %s', (id, kind) => {
    const { device, spec } = tileOf(kind);
    if (!device || !isDeviceTile(spec)) throw new Error('no device');
    const names = createTemplateScope({ spec, device, view: tileView(spec, device, nl), slots: {}, now: NOW, t: nl, snapshot: null, getDevice: () => device, net: null }).names();
    const said = checkOn(readTemplate(textOf(id)), { spec, device, slots: {}, names });
    expect(said.every(({ code }) => ['notOnDevice', 'realState'].includes(code))).toBe(true);
    const about = said.map(({ code, with: about }) => (code === 'realState' ? 'real state' : String(about?.word)));
    // each face says it
    const once = about.slice(0, about.length / readTemplate(textOf(id)).template!.faces.length);
    expect(once).toEqual(EXPECTED[`${id} ${kind}`] ?? []);
  });
});

test('a large number has its unit small behind it, and the last day below', () => {
  const [device, spec] = ofHouse('garden-outside');
  const face = drawn(CHART, device, spec);
  expect(words(face)).toEqual(['Buitensensor', '11,4°C', '11,4°C']);
  expect(all(face.blocks).find(({ kind }) => kind === 'value')).toMatchObject({ size: 'xl', own: { unit: 'small' } });
  expect(all(face.blocks).find(({ kind }) => kind === 'chart')?.chart).toEqual({ deviceId: 'garden-outside', capabilityId: 'measure_temperature', fill: true });
});

test('the number beside a dial is the largest thing on a wide tile, and the icon of a tile of pills is in the main colour', () => {
  const [lamp, spec] = ofHouse('living-ceiling');
  expect(all(drawn(DIMMER, lamp, spec, 'wide').blocks).filter(({ kind }) => kind === 'text').map(({ size }) => size)).toEqual(['xl', 's']);
  expect(all(drawn(CHIPS, ...ofHouse('study-air')).blocks).find(({ kind }) => kind === 'icon')).toMatchObject({ size: 's', role: 'primary' });
});

test('what stands under the bar beside a photo stays clear of what the dashboard says below it: on a small tile nothing is between the lines', () => {
  const gaps = (photo?: string) => ['small', 'wide'].map((size) => blocksOf(readTemplate(textOf(PHOTO_BAR, nl, photo)).template!.faces.find(({ sizes }) => sizes.includes(size as FaceSize))!.blocks).find(({ kind }) => kind === 'stack')!.own.gap);
  expect(gaps(PHOTO)).toEqual(['none', 's']);
});

describe('the ring', () => {
  const ring = (id: string, values?: Readonly<Record<string, unknown>>, size?: FaceSize): DrawnFace => drawn(RING, ...ofHouse(id, values), size);

  test('has how warm it is in the middle and where it goes to on the ring, on every size', () => {
    for (const size of SIZES) {
      const face = ring('living-thermostat', {}, size);
      expect(words(face)).toEqual([...(size === 'small' || size === 'tall' ? ['Thermostaat', '20,5°'] : ['20,5°', 'nu', 'Thermostaat']), 'naar 21°', 'Verwarmt']);
      expect(face.controls).toEqual([expect.objectContaining({ kind: 'dial', capabilityId: 'target_temperature', guarded: false })]);
    }
  });

  test('says what it does, as far as anybody knows, with one pill at a time', () => {
    expect(pills(ring('living-thermostat', {}, 'wide'))).toEqual([['local_fire_department', 'Verwarmt']]);
    expect(pills(ring('study-airco', {}, 'wide'))).toEqual([['ac_unit', 'Koelt']]);
    expect(pills(ring('study-airco', { thermostat_mode: 'heat', target_temperature: 28 }, 'wide'))).toEqual([['local_fire_department', 'Verwarmt']]);
    // whether it heats or cools by itself is not said
    expect(pills(ring('study-airco', { thermostat_mode: 'auto' }, 'wide'))).toEqual([['tune', 'Automatisch']]);
    expect(pills(ring('bathroom-zone', {}, 'wide'))).toEqual([['spa', 'Rust']]);
    expect(pills(ring('bathroom-zone', { onoff: false }, 'wide'))).toEqual([['power_settings_new', 'Uit']]);
    expect(pills(ring('study-airco', { thermostat_mode: 'off' }, 'wide'))).toEqual([['power_settings_new', 'Uit']]);
  });

  test('has a temperature of nothing in the middle like any other', () => {
    for (const size of SIZES) {
      expect(words(ring('living-thermostat', { measure_temperature: 0 }, size))).toEqual(expect.arrayContaining(['0°', 'naar 21°']));
      expect(words(ring('living-thermostat', { measure_temperature: -0.5 }, size))).toContain('-0,5°');
    }
    // one that did not measure yet is not at nothing
    expect(words(ring('living-thermostat', { measure_temperature: null }))).toEqual(['Thermostaat', '21°', 'naar 21°', 'Verwarmt']);
    expect(words(ring('living-thermostat', { measure_temperature: null }, 'wide'))).toEqual(['21°', 'doel', 'Thermostaat', 'naar 21°', 'Verwarmt']);
  });

  test('of what does not measure says where it goes to', () => {
    expect(words(ring('bedroom-valve'))).toEqual(['Radiator', '17°', 'naar 17°', 'Verwarmt']);
    expect(words(ring('bedroom-valve', {}, 'wide'))).toEqual(['17°', 'doel', 'Radiator', 'naar 17°', 'Verwarmt']);
  });

  test('of what cannot be reached guesses nothing', () => {
    const [device, spec] = ofHouse('living-thermostat');
    const face = drawn(RING, { ...device, available: false }, spec);
    expect(words(face)).toEqual(['Thermostaat', '–']);
    expect(face.controls[0]!.disabled).toBe(true);
  });

  test('of a single tile says what it does in as little room as there is beside the ring on a phone', () => {
    const small = (id: string, values?: Readonly<Record<string, unknown>>): string | undefined => words(ring(id, values)).at(-1);
    for (const size of ['small', 'tall'] as const) {
      const face = ring('living-thermostat', {}, size);
      expect([pills(face), face.controls.map((control) => control.size)]).toEqual([[], ['s']]);
    }
    expect([small('living-thermostat'), small('study-airco'), small('study-airco', { thermostat_mode: 'auto' }), small('bathroom-zone'), small('bathroom-zone', { onoff: false })]).toEqual(['Verwarmt', 'Koelt', 'Automatisch', 'Rust', 'Uit']);
  });
});

test('a pill for every value there is, and none for the rest', () => {
  expect(allBlocks(CHIPS).filter(({ kind }) => kind === 'chip')).toHaveLength(12);
  const face = drawn(CHIPS, ...ofHouse('study-air'), 'wide');
  expect(words(face)).toEqual(['Luchtkwaliteit', '23,8 °C', '46%', '640 ppm']);
  expect(words(drawn(CHIPS, ...ofHouse('study-airco')))).toEqual(['Airco', '24,1 °C', '22 °C', '47%']);
  // nothing is as good a value as any other
  expect(words(drawn(CHIPS, ...ofHouse('study-air', { measure_co2: 0 }), 'wide'))).toContain('0 ppm');
});

describe('a photo with a bar', () => {
  const kinds = (face: DrawnFace): string[] => all(face.blocks).map(({ kind }) => kind);

  test('has the photo that was chosen, or else the icon of the device, large', () => {
    for (const size of SIZES) {
      const [device, spec] = ofHouse('garage-car');
      expect(all(drawn(PHOTO_BAR, device, spec, size, PHOTO).blocks).find(({ kind }) => kind === 'image')).toMatchObject({ asset: PHOTO });
      const without = drawn(PHOTO_BAR, device, spec, size);
      expect(kinds(without)).not.toContain('image');
      expect(all(without.blocks).find(({ kind }) => kind === 'icon')).toMatchObject({ size: 'xl', icon: 'electric_car' });
    }
    // what is no photo of the house is none
    for (const photo of ['', 'auto', 'https://example.com/a.jpg', 'asset:', 'asset:a"/><b']) expect(textOf(PHOTO_BAR, nl, photo)).toBe(textOf(PHOTO_BAR));
  });

  test('of a car: how full it is, and how far it goes', () => {
    const face = drawn(PHOTO_BAR, ...ofHouse('garage-car'), 'small', PHOTO);
    expect(words(face)).toEqual(['Auto', '64%', '240 km']);
    expect(all(face.blocks).find(({ kind }) => kind === 'bar')?.fraction).toBe(0.64);
  });

  test('of a charge point: how much it charges with, and no bar', () => {
    const [device, spec] = ofHouse('garage-charger');
    expect(words(drawn(PHOTO_BAR, device, spec))).toEqual(['Laadpaal', '0W']);
    expect(kinds(drawn(PHOTO_BAR, device, spec))).not.toContain('bar');
    // the dashboard says its state itself, but not of one that only tells
    const tells = structuredClone(device);
    for (const cap of Object.values(tells.capabilities)) cap.setable = false;
    expect(words(drawn(PHOTO_BAR, tells, spec))).toContain('Auto aangesloten');
    tells.capabilities.evcharger_charging_state!.value = 'plugged_out';
    expect(words(drawn(PHOTO_BAR, tells, spec))).toContain('Geen auto');
  });

  test('of a tank: how full it is', () => {
    const { device, spec } = tileOf('tank');
    const face = drawn(PHOTO_BAR, device!, spec as DeviceTileSpec);
    expect(words(face)).toEqual(['Schoon water', '64%']);
    expect(all(face.blocks).find(({ kind }) => kind === 'bar')?.fraction).toBe(0.64);
  });
});

test('the plain one is a name and a value: no icon, and no word of its own', () => {
  expect(new Set(allBlocks(PLAIN).map(({ kind }) => kind))).toEqual(new Set(['stack', 'name', 'value']));
  expect(textOf(PLAIN).replace(nl('templateStart.plain'), '')).toBe(textOf(PLAIN, en).replace(en('templateStart.plain'), ''));
  expect(words(drawn(PLAIN, ...ofHouse('living-ceiling')))).toEqual(['Eettafel', '80%']);
  // of a lock its name is left: the dashboard says below whether it is locked
  expect(words(drawn(PLAIN, ...ofHouse('hall-lock')))).toEqual(['Voordeur']);
  // a flow has no value either
  const { spec } = tileOf('flow');
  const flow = { id: 'flow', name: 'Welterusten', kind: 'flow', startable: true } as const;
  const face = drawFace(createPreparer().of({ id: PLAIN, rev: 1, text: textOf(PLAIN) })!, 'small', {
    spec, view: flowTile(spec as FlowTileSpec, flow, false, nl), slots: {}, now: NOW, t: nl, snapshot: null, net: null, getDevice: () => undefined, canControl: true, editing: false, house: true,
  })!;
  expect(words(face)).toEqual(['Welterusten']);
});
