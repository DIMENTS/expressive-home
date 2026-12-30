import { expect, test } from 'vitest';
import { chooseLook, type DeviceLook, type HouseLook, type LookRole } from '../../src/theme/choose';
import { LAMP_SLOT, followOf, liveBytes, normalizeLive, withThemeLive, type DeviceFollow, type LooksLive } from '../../src/theme/live-doc';
import { LIVE_LIMITS, SKY_FILLED, type LiveValue } from '../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import type { Slots } from '../../src/value-text/types';

const LUCHT = 't-lucht00000000000';
const LAMP = 't-lamp000000000000';
const OPEN = 't-open000000000000';
const theme = (id: string, more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 1, id, name: id, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '', ...more });
/** Two themes that keep their own colour, and one that leaves it to the device or the house. */
const themes = [...BUILT_IN, theme(LUCHT, { seed: '#5aa9e6', userSeed: false }), theme(LAMP, { seed: '#6750a4', userSeed: false }), theme(OPEN, { seed: '#a03b6c' })];

const bySky: LiveValue = { source: 'sky', colours: { night: '#2b4c8c' } };
const byLamp = (slot: string): LiveValue => ({ source: 'lamp', colours: {}, slot });

test('a document is read line by line; of a theme that is not here the line stays', () => {
  const raw = {
    house: { seed: SKY_FILLED, south: true, more: 1 },
    themes: { [LUCHT]: { seed: bySky, both: { 'page-bg': { source: 'sky', colours: { day: '#9fcbee' } } } }, 't-gone000000000000': { seed: byLamp('lamp') }, rustig: { seed: bySky }, nonsense: { seed: bySky }, [OPEN]: { seed: { source: 'moon' } } },
  };
  expect(normalizeLive(raw)).toEqual({ house: { seed: SKY_FILLED, south: true }, themes: { [LUCHT]: raw.themes[LUCHT], 't-gone000000000000': { seed: byLamp('lamp') } } });
  // whoever knows which themes there are changes nothing about that
  expect(normalizeLive(raw, [LUCHT])).toEqual(normalizeLive(raw));
});

test('an empty document is none', () => {
  for (const raw of [undefined, null, 7, 'x', [], {}, { house: {} }, { themes: {} }, { house: { south: 'yes', seed: 'sky' }, themes: { [LUCHT]: {} } }, { themes: 'x' }]) expect(normalizeLive(raw), JSON.stringify(raw)).toBeUndefined();
  const inherited = Object.create({ house: { south: true } }) as object;
  expect(normalizeLive(inherited)).toBeUndefined();
  expect(liveBytes(undefined)).toBe(0);
});

test('its size is that of the whole document, in bytes', () => {
  const live = normalizeLive({ house: { seed: bySky }, themes: { [LUCHT]: { seed: byLamp('lamp') } } })!;
  expect(liveBytes(live)).toBe(new TextEncoder().encode(JSON.stringify(live)).length);
});

test('a document that is too large first loses the lines of themes that are not here, and of those only what it must', () => {
  const colour = 'color-mix(in srgb, var(--c-on-secondary-container) 45%, var(--c-on-secondary-container))';
  const names = ['page-bg', 'page-fg', 'tile-bg', 'tile-fg', 'section-bg', 'section-fg', 'chip-bg', 'chip-fg', 'sheet-bg', 'sheet-fg', 'dialog-bg', 'field-bg', 'field-fg', 'flow-bg', 'flow-fg', 'rest-bg', 'rest-fg', 'chart-line', 'chart-area', 'note-bg', 'note-fg', 'switch-on-bg', 'choice-bg', 'choice-fg'];
  const full = { both: Object.fromEntries(names.map((name) => [name, { source: 'sky', colours: { night: colour, morning: colour, day: colour, evening: colour } }])) };
  const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
  const all = Array.from({ length: 40 }, (_, i) => id(i));
  const raw = { house: { seed: bySky }, themes: Object.fromEntries(all.map((key) => [key, full])) };
  expect(liveBytes(raw as LooksLive)).toBeGreaterThan(LIVE_LIMITS.docBytes);
  const here = all.filter((_, i) => i % 2 === 0);
  const kept = normalizeLive(raw, here)!;
  expect(liveBytes(kept)).toBeLessThanOrEqual(LIVE_LIMITS.docBytes);
  expect(here.every((key) => Object.hasOwn(kept.themes!, key))).toBe(true);
  expect(kept.house).toEqual({ seed: bySky });
  // one more would not have fitted
  expect(liveBytes({ ...kept, themes: { ...kept.themes, 't-zzzzzzzzzzzzzzzz': full } } as LooksLive)).toBeGreaterThan(LIVE_LIMITS.docBytes);
  // also when nothing is known of the themes, or when they are all here
  for (const known of [undefined, all]) {
    const cut = normalizeLive(raw, known)!;
    expect(liveBytes(cut)).toBeLessThanOrEqual(LIVE_LIMITS.docBytes);
    expect(Object.keys(cut.themes!).length).toBe(Object.keys(kept.themes!).length);
  }
});

test('what a theme follows is put in and taken out, and an empty document is none again', () => {
  const one = withThemeLive(undefined, LUCHT, { seed: bySky });
  expect(one).toEqual({ themes: { [LUCHT]: { seed: bySky } } });
  const two = withThemeLive({ ...one, house: { south: true } }, LAMP, { seed: byLamp('lamp') })!;
  expect(Object.keys(two.themes!)).toEqual([LUCHT, LAMP]);
  expect(withThemeLive(two, LUCHT, null)).toEqual({ house: { south: true }, themes: { [LAMP]: { seed: byLamp('lamp') } } });
  expect(withThemeLive(withThemeLive(two, LUCHT, null), LAMP, null)).toEqual({ house: { south: true } });
  expect(withThemeLive(one, LUCHT, null)).toBeUndefined();
  expect(withThemeLive(one, LUCHT, {})).toBeUndefined();
  expect(withThemeLive(undefined, LUCHT, null)).toBeUndefined();
});

const house: HouseLook = { theme: 'rustig', seed: null, mode: 'auto' };
const device = (more: Partial<DeviceLook> = {}): DeviceLook => ({ followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false, ...more });
const houseSlots: Slots = { [LAMP_SLOT]: { deviceId: 'lamp-of-house' } };
const themeSlots: Record<string, Slots> = { [LAMP]: { sfeerlamp: { deviceId: 'lamp-of-theme' } } };
const deviceLamp = { deviceId: 'lamp-of-device' };

interface Asked { role?: LookRole; look?: Partial<DeviceLook>; house?: Partial<HouseLook> | null; board?: string; live?: LooksLive; device?: DeviceFollow; slots?: { themeSlots?: Record<string, Slots>; houseSlots?: Slots } }
const follows = ({ role = 'edit', look = {}, house: said = {}, board, live, device: own, slots = { themeSlots, houseSlots } }: Asked) => followOf({
  chosen: chooseLook({ role, device: device(look), house: said === null ? null : { ...house, ...said }, board: board ?? null, themes }), live, device: own ?? null, slots,
});

const live: LooksLive = { house: { seed: byLamp(LAMP_SLOT) }, themes: { [LUCHT]: { seed: bySky }, [LAMP]: { seed: byLamp('sfeerlamp') }, [OPEN]: { seed: bySky } } };

test('a theme that keeps its own colour follows only what it says itself, whatever the device or the house follows', () => {
  expect(follows({ board: LUCHT, live, device: { seed: byLamp(LAMP_SLOT), lamp: deviceLamp }, look: { followStyle: false } })).toEqual({ value: bySky, lamp: null, place: 'theme' });
  expect(follows({ house: { theme: LAMP }, live })).toEqual({ value: byLamp('sfeerlamp'), lamp: { deviceId: 'lamp-of-theme' }, place: 'theme' });
  // it follows nothing itself: then nothing is followed
  expect(follows({ board: LUCHT, live: { house: { seed: bySky } } })).toBeNull();
});

test('otherwise what the device or the house chose counts, from the same place as the colour it would have had', () => {
  expect(follows({ live })).toEqual({ value: byLamp(LAMP_SLOT), lamp: { deviceId: 'lamp-of-house' }, place: 'house' });
  // the device follows the house, whatever is still kept of its own
  expect(follows({ live, device: { seed: bySky } })?.place).toBe('house');
  expect(follows({ live, look: { followStyle: false }, device: { seed: byLamp(LAMP_SLOT), lamp: deviceLamp } })).toEqual({ value: byLamp(LAMP_SLOT), lamp: deviceLamp, place: 'device' });
  // a device that may only use has nothing of its own, one without a house nothing else
  expect(follows({ live, role: 'use', look: { followStyle: false }, device: { seed: bySky } })?.place).toBe('house');
  expect(follows({ live, role: 'own', house: null, device: { seed: bySky } })?.place).toBe('device');
  // on a dashboard with a theme that leaves the colour open as well
  expect(follows({ live, board: OPEN })?.place).toBe('house');
  expect(follows({ live, board: OPEN, look: { followStyle: false }, device: { seed: bySky } })?.place).toBe('device');
});

test('a fixed colour of the device or the house follows nothing, also over a theme that would', () => {
  expect(follows({ live, board: OPEN, look: { followStyle: false, seed: '#3a5ba9' } })).toBeNull();
  // also when it is the very colour of the theme
  expect(follows({ live, board: OPEN, look: { followStyle: false, seed: '#a03b6c' } })).toBeNull();
  expect(follows({ live: { themes: live.themes }, house: { theme: OPEN, seed: '#3a5ba9' } })).toBeNull();
  // what follows something keeps its fixed colour below it
  expect(follows({ live, house: { theme: OPEN, seed: '#3a5ba9' } })?.place).toBe('house');
});

test('where neither chose anything the theme counts', () => {
  expect(follows({ live: { themes: live.themes }, house: { theme: OPEN } })).toEqual({ value: bySky, lamp: null, place: 'theme' });
  expect(follows({ live, board: OPEN, look: { followStyle: false } })).toEqual({ value: bySky, lamp: null, place: 'theme' });
  expect(follows({ live: undefined })).toBeNull();
});

test('a lamp that nobody chose yet is known to be missing, never taken from another place', () => {
  expect(follows({ live, slots: {} })).toEqual({ value: byLamp(LAMP_SLOT), lamp: null, place: 'house' });
  expect(follows({ live, look: { followStyle: false }, device: { seed: byLamp(LAMP_SLOT) } })?.lamp).toBeNull();
  expect(follows({ live, house: { theme: LAMP }, slots: { houseSlots: { sfeerlamp: { deviceId: 'lamp-of-house' } }, themeSlots: { [LUCHT]: { sfeerlamp: { deviceId: 'other' } } } } })?.lamp).toBeNull();
  expect(follows({ live, house: { theme: LAMP }, slots: { themeSlots: Object.create({ [LAMP]: { sfeerlamp: { deviceId: 'x' } } }) as Record<string, Slots> } })?.lamp).toBeNull();
});

test('a theme that is gone follows nothing: what is shown in its place counts', () => {
  const gone = 't-gone000000000000';
  const kept: LooksLive = { themes: { [gone]: { seed: bySky } } };
  expect(follows({ live: kept, board: gone })).toBeNull();
  expect(follows({ live: kept, house: { theme: gone } })).toBeNull();
  expect(follows({ live: { ...kept, house: { seed: bySky } }, house: { theme: gone } })?.place).toBe('house');
});
