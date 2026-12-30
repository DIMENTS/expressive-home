import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import { createTranslate } from '../../../src/i18n';
import type { Device } from '../../../src/homey/types';
import type { TileLayout } from '../../../src/layout/types';
import { ICON_NAMES } from '../../../src/ui/icons/icons';
import { iconName, iconsInUse, iconWords, MOST_ICONS } from '../../../src/ui/model/icons-in-use';
import { climate, dimLamp, motion, plainLamp, plug, tank } from '../../dashboard/samples';
import { cap, device } from '../../helpers/build';
import { cameras } from '../../helpers/cameras';
import { appliances, guards } from '../../helpers/devices';
import { board, flowTile, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { fakeContext } from '../../helpers/ui-context';

const t = createTranslate('nl');
const FLOW = { id: 'f1', name: 'Alles uit', kind: 'flow' as const, startable: true };
let last = 0;
const tileOf = (of: Device, partial: Partial<TileLayout> = {}): TileLayout => tileLayout(tilesFor(of)[0]!, { id: `t-${last += 1}`, ...partial });
const storeOf = (...devices: Device[]) => fakeContext(devices, {}, [FLOW]).ctx.store;
const short = (found: ReturnType<typeof iconsInUse>) => found.map(({ icon, name, count }) => [icon, name, count]);

test('every icon that tiles show, the most first, on all dashboards together', () => {
  const layout = hubLayout([
    overview([ownSection('own:a', [tileOf(plug), tileOf(dimLamp), tileOf(climate)]), ownSection('own:b', [tileOf(plainLamp)])]),
    board('b-2', [ownSection('own:c', [tileOf(dimLamp), flowTile('t-f', 'f1')])]),
  ]);
  expect(short(iconsInUse(layout, storeOf(dimLamp, plainLamp, plug, climate), t))).toEqual([
    ['lightbulb', 'Lamp licht', 3], ['play_arrow', 'Flowknop', 1], ['power', 'Stekker stopcontact', 1], ['thermostat', 'Temperatuur thermostaat', 1],
  ]);
});

test('the icon that somebody chose for a tile counts, and what stands in the place of it does not', () => {
  const layout = hubLayout([overview([ownSection('own:a', [
    tileOf(dimLamp, { icon: 'bed' }), tileOf(dimLamp, { icon: 'no_such_icon' }), tileOf(plainLamp, { photo: 'asset:eettafel' }), tileOf(plainLamp, { iconFile: { file: 'asset:kap' } }),
    // a level, a picture and what a widget draws itself
    tileOf(tank), tileOf(cameras.mains()), tileLayout({ kind: 'widget', id: 't-w', ref: 'app:clock', size: 'single', settings: {} } as unknown as TileLayout['spec']),
  ])])]);
  expect(short(iconsInUse(layout, storeOf(dimLamp, plainLamp, tank, cameras.mains()), t))).toEqual([['lightbulb', 'Lamp licht', 1], ['bed', 'Slaapkamer bed', 1]]);
});

test('a tile whose device is gone shows nothing', () => {
  const layout = hubLayout([overview([ownSection('own:a', [tileOf(dimLamp), tileOf(plug)])])]);
  expect(short(iconsInUse(layout, storeOf(plug), t))).toEqual([['power', 'Stekker stopcontact', 1]]);
});

test('a dashboard that fills itself counts with what the app puts on it', () => {
  expect(iconsInUse(hubLayout([overview(null)]), storeOf(dimLamp, plainLamp, plug), t).find(({ icon }) => icon === 'lightbulb')?.count).toBe(2);
});

test('one that is not in the list to choose from is called after the value or the kind of tile it stands for', () => {
  const sun = device({ id: 'zon', deviceClass: 'sensor', caps: [cap('measure_luminance', { title: 'Lichtsterkte', value: 12 })] });
  const layout = hubLayout([overview([ownSection('own:a', [tileOf(sun), tileOf(appliances.plug)])])]);
  expect(short(iconsInUse(layout, storeOf(sun, appliances.plug), t))).toEqual([['dishwasher', 'Huishoudelijk apparaat', 1], ['light_mode', 'Lichtsterkte', 1]]);
  expect(short(iconsInUse(layout, storeOf(sun, appliances.plug), createTranslate('en'))).map(([, name]) => name)).toEqual(['Appliance', 'Lichtsterkte']);
  expect([iconName('lightbulb', t), iconName('lightbulb', createTranslate('en')), iconName('light_mode', t)]).toEqual(['Lamp licht', 'Lamp light bulb', null]);
});

test('it tells on how many of them a real state is said', () => {
  const layout = hubLayout([overview([ownSection('own:a', [tileOf(guards.lock), tileOf(motion), tileOf(dimLamp), tileOf(guards.lock, { icon: 'lightbulb' })])])]);
  expect(iconsInUse(layout, storeOf(guards.lock, motion, dimLamp), t).map(({ icon, count, real }) => [icon, count, real])).toEqual([['lightbulb', 2, 1], ['sensors', 1, 1], ['lock', 1, 1]]);
});

test('there are no more than fit in a list, and none before the house is known', () => {
  const names = ['home', 'weekend', 'bed', 'kitchen', 'bathtub', 'shower', 'countertops', 'garage', 'deck', 'yard', 'roofing', 'stairs', 'door_front', 'meeting_room', 'chair', 'table_restaurant', 'cottage'];
  const layout = hubLayout([overview([ownSection('own:a', names.map((icon) => tileOf(dimLamp, { icon })))])]);
  expect(MOST_ICONS).toBe(60);
  expect(iconsInUse(layout, storeOf(dimLamp), t)).toHaveLength(names.length);
  expect(iconsInUse(layout, storeOf(dimLamp), t, 5)).toHaveLength(5);
  expect(iconsInUse(layout, { getSnapshot: () => null }, t)).toEqual([]);
});

test('every icon that the app can put on a tile by itself has words in both languages, also when no tile shows it now', () => {
  const source = readFileSync('src/ui/model/icon-for.ts', 'utf8');
  const own = ICON_NAMES.filter((name) => source.includes(`'${name}'`));
  expect(own.length).toBeGreaterThan(40);
  const en = createTranslate('en');
  expect(own.filter((name) => iconWords(name, t) === 'Ander icoon' || iconWords(name, en) === 'Other icon')).toEqual([]);
  expect(['mode_heat', 'oven_gen', 'door_open', 'lightbulb'].map((name) => [iconWords(name, t), iconWords(name, en)])).toEqual([
    ['Klimaat', 'Climate'], ['Koken', 'Cooking'], ['Koelkast', 'Fridge'], ['Lamp licht', 'Lamp light bulb'],
  ]);
  // a theme of somebody else can name one that nobody here knows, and that is no reason to show its technical name
  expect(['one_0', 'constructor', 'no_such_icon'].map((name) => iconWords(name, t))).toEqual(['Ander icoon', 'Ander icoon', 'Ander icoon']);
});
