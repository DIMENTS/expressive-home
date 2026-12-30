import { expect, test } from 'vitest';
import { createTranslate, t } from '../../../src/i18n';
import type { DeviceLook } from '../../../src/theme/choose';
import { SKY_FILLED, type LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { lightMapOf } from '../../../src/theme/photo-light';
import { SKY_THEME } from '../../../src/theme/starters';
import { poorList } from '../../../src/ui/model/all-values';
import { asksForSun, followSpot, lampWords, poorPlaces, skyWords, themeFollows, themeNote, withStarter } from '../../../src/ui/model/look-view';
import type { LookOption } from '../../../src/ui/parts/look-picker';
import { cap, device as deviceOf } from '../../helpers/build';
import { drawn, eveningLake } from '../../helpers/light-photos';

const { pixels, width, height } = drawn(eveningLake);
const LAKE = lightMapOf(pixels, width, height);
const light = (ref: string) => (ref === 'asset:avondmeer' ? LAKE : null);
const GREEN = '#3b6939';

test('a place counts once, in light and in dark, and so does the veil over the photo of a theme', () => {
  const colours = { 'tile-on-bg': '#ffffff', 'tile-on-fg': '#eeeeee' };
  const file: ThemeFile = { ...BUILT_IN[0]!, id: 'mine', values: { both: colours } };
  const places = poorPlaces(file, GREEN);
  expect(places).toBeGreaterThan(0);
  expect(places).toBe(new Set(poorList(file, GREEN).map(({ id }) => id)).size);
  const pictured: ThemeFile = { ...file, values: { both: { ...colours, 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } } };
  expect([poorPlaces(pictured, GREEN), poorPlaces(pictured, GREEN, light)]).toEqual([places, places + 1]);
  expect(poorPlaces({ ...pictured, values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '5%' } } }, GREEN, light)).toBe(1);
  for (const style of BUILT_IN) expect(poorPlaces(style, GREEN, light)).toBe(0);
});

const MINE: ThemeFile = { ...BUILT_IN[0]!, id: 't-mine000000001', name: 'Avond' };
const LAMP: LiveValue = { source: 'lamp', colours: {}, slot: 'lamp' };
const en = createTranslate('en');

test('a theme that follows something says so under its name, and still who made it', () => {
  const live = { themes: { [MINE.id]: { seed: SKY_FILLED } } };
  expect(themeFollows(MINE.id, live)).toBe('sky');
  expect(themeNote(MINE, 'edit', t, live)).toBe('Volgt de lucht');
  expect(themeNote({ ...MINE, maker: 'Sam' }, 'edit', t, live)).toBe('Van Sam · Volgt de lucht');
  expect(themeNote(MINE, 'own', en, { themes: { [MINE.id]: { seed: LAMP } } })).toBe('Follows a light');
});

test('a value that follows counts as well, after the base colour', () => {
  const page = { 'page-bg': { source: 'sky', colours: { night: '#0b1d45' } } } as const;
  expect(themeFollows(MINE.id, { themes: { [MINE.id]: { both: page } } })).toBe('sky');
  expect(themeFollows(MINE.id, { themes: { [MINE.id]: { seed: LAMP, light: page } } })).toBe('lamp');
  expect(themeFollows(MINE.id, { themes: { [MINE.id]: { dark: { 'page-bg': { source: 'weather', colours: { sun: '#0b1d45' } } } } } })).toBeNull();
});

test('a theme that follows nothing keeps the line it had, also when the house follows something', () => {
  for (const live of [undefined, { house: { seed: SKY_FILLED } }, { themes: { 't-other00000001': { seed: SKY_FILLED } } }]) {
    expect(themeFollows(MINE.id, live)).toBeNull();
    expect([themeNote(MINE, 'edit', t, live), themeNote(MINE, 'own', t, live), themeNote({ ...MINE, maker: 'Sam' }, 'edit', t, live), themeNote(BUILT_IN[0]!, 'edit', t, live)])
      .toEqual(['Thema van het huis', 'Zelf gemaakt', 'Van Sam', 'Ingebouwd']);
  }
});

test('what the base colour follows is kept where the base colour is, or with a theme that keeps its own', () => {
  const device: DeviceLook = { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };
  const keeps: ThemeFile = { ...MINE, seed: '#5aa9e6', userSeed: false };
  expect(followSpot('edit', device, MINE)).toEqual({ place: 'house' });
  expect(followSpot('edit', { ...device, followStyle: false }, MINE)).toEqual({ place: 'device' });
  expect(followSpot('own', device, MINE)).toEqual({ place: 'device' });
  expect(followSpot('edit', device, keeps)).toEqual({ place: 'theme', themeId: MINE.id });
  expect(followSpot('own', device, keeps)).toEqual({ place: 'theme', themeId: MINE.id });
  expect(followSpot('edit', device, { ...keeps, userSeed: true })).toEqual({ place: 'house' });
});

test('the sky as it is now, in words', () => {
  expect(skyWords({ from: 'night', to: 'night', share: 0 }, t)).toBe('Nu: nacht.');
  expect(skyWords({ from: 'day', to: 'evening', share: 4 / 9 }, t)).toBe('Nu: tussen dag en avond.');
  expect(skyWords({ from: 'night', to: 'morning', share: 1 / 9 }, en)).toBe('Now: between night and morning.');
  expect(skyWords(null, t)).toBe('Je Homey geeft nu geen weer: de basiskleur hierboven geldt.');
});

test('the lamp as it is now, in words', () => {
  const lamp = (on: boolean, hue: number, saturation = 1) => deviceOf({ caps: [cap('onoff', { value: on }), cap('light_hue', { value: hue }), cap('light_saturation', { value: saturation })] });
  expect(lampWords(lamp(true, 0.08), t)).toBe('Nu oranje. Uit of wit licht: de basiskleur hierboven.');
  expect(lampWords(lamp(true, 0.78), en)).toBe('Now purple. Off or white light: the base colour above.');
  expect([lampWords(lamp(false, 0.08), t), lampWords(lamp(true, 0.08, 0.05), t)]).toEqual(Array(2).fill('Nu uit of wit licht: de basiskleur hierboven.'));
  expect([lampWords(undefined, t), lampWords({ ...lamp(true, 0.08), available: false }, t)]).toEqual(Array(2).fill('Deze lamp is er niet meer of is niet bereikbaar: de basiskleur hierboven geldt.'));
  expect(lampWords(deviceOf({ caps: [cap('onoff', { value: true })] }), t)).toBe('Deze lamp kan geen kleur geven.');
  expect(lampWords(null, t)).toBe('Nog geen lamp gekozen: de basiskleur hierboven geldt.');
});

const card = (file: ThemeFile): LookOption => ({ id: file.id, label: file.name, note: '', file, seed: GREEN, mode: 'dark' });
const mine = (n: number): LookOption[] => Array.from({ length: n }, (_, i) => card({ ...MINE, id: `t-mine${String(i).padStart(12, '0')}` }));
const SKY = SKY_THEME.file.id;

test('a theme to begin with has a card after the built-in styles, with the sky by day in it', () => {
  const cards = withStarter([...BUILT_IN.map(card), ...mine(2)], 'edit', t);
  expect(cards.map(({ id }) => id)).toEqual(['rustig', 'uitbundig', 'glas', 'helder', SKY, 't-mine000000000000', 't-mine000000000001']);
  expect(cards[4]).toEqual({
    id: SKY, label: 'Lucht', note: 'Volgt de lucht', file: SKY_THEME.file, seed: '#5aa9e6', mode: 'light', starter: true,
    live: { values: { 'page-bg': 'linear-gradient(180deg, #9fcbee 0%, var(--c-surface-container) 100%)' } },
  });
  expect(withStarter(BUILT_IN.map(card), 'own', en).at(-1)).toMatchObject({ label: 'Sky', note: 'Follows the sky', starter: true });
});

test('it is not there once it is a theme of the house, and is there again when that is gone', () => {
  const kept = [...BUILT_IN.map(card), card(SKY_THEME.file)];
  expect(withStarter(kept, 'edit', t)).toEqual(kept);
  expect(withStarter(kept.slice(0, -1), 'edit', t)).toHaveLength(5);
});

test('it is not there on a device that may only use', () => {
  const only = [card(MINE)];
  expect(withStarter(only, 'use', t)).toEqual(only);
});

test('with as many themes as there may be it cannot be chosen, and says why', () => {
  const full = withStarter([...BUILT_IN.map(card), ...mine(50)], 'edit', t)[4]!;
  expect([full.starter, full.disabled, full.reason]).toEqual([true, true, 'Er zijn al 50 thema’s. Verwijder er eerst een.']);
  const last = withStarter([...BUILT_IN.map(card), ...mine(49)], 'edit', t)[4]!;
  expect([last.disabled, last.reason]).toEqual([undefined, undefined]);
});

test('that theme asks for light and dark with the sun, and no other does', () => {
  const choice = { theme: SKY, seed: '#5aa9e6' };
  expect((['auto', 'light', 'dark', 'sun'] as const).map((mode) => asksForSun({ ...choice, mode }))).toEqual([true, true, true, false]);
  expect(asksForSun({ ...choice, theme: 'rustig', mode: 'auto' })).toBe(false);
});
