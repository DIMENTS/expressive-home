// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { Device } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { chooseLook, type DeviceLook, type LookRole } from '../../../src/theme/choose';
import { followOf, type Follow, type LooksLive } from '../../../src/theme/live-doc';
import { SKY_FILLED, type LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { ChoiceBase } from '../../../src/ui/parts/choice-group';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/parts/sheet';
import type { MhDeviceList } from '../../../src/ui/panels/device-list';
import { MhFollowPart } from '../../../src/ui/panels/follow-part';
import type { PanelLook } from '../../../src/ui/panels/theme-panel';
import { cap, device, snapshot } from '../../helpers/build';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record, settle } from '../../helpers/mount';
import { buttonIn, offered, pickDevice, words } from '../../helpers/text-house';

afterEach(() => { document.body.replaceChildren(); });

const coloured = (id: string, name: string, zoneId: string, hue: number, rest: Partial<Device> = {}): Device => device({
  id, name, zoneId, deviceClass: 'light', ...rest,
  caps: [cap('onoff', { type: 'boolean', value: true }), cap('light_hue', { value: hue }), cap('light_saturation', { value: 1 }), cap('dim', { value: 0.4 })],
});
const MOOD = coloured('mood', 'Sfeerlamp', 'living', 0.08);
const STRIP = coloured('strip', 'Ledstrip', 'kitchen', 0.6);
const PLAIN = device({ id: 'plain', name: 'Leeslamp', zoneId: 'living', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: true })] });
const zones = Object.fromEntries([['living', 'Woonkamer'], ['kitchen', 'Keuken']].map(([id, name]) => [id!, { id: id!, name: name!, parentId: null }]));
const house = (...devices: Device[]) => snapshot(devices, { zones });

const SKY: Follow = { value: SKY_FILLED, lamp: null, place: 'house' };
const lamp = (deviceId: string | null, place: Follow['place'] = 'house'): Follow => ({ value: { source: 'lamp', colours: {}, slot: 'lamp' }, lamp: deviceId === null ? null : { deviceId }, place });
const LUCHT: ThemeFile = { ...BUILT_IN[0]!, id: 't-keeps00000001', name: 'Mijn lucht', seed: '#5aa9e6', userSeed: false };
const DEVICE: DeviceLook = { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };
const look = (theme = 'rustig', role: LookRole = 'edit', own: Partial<DeviceLook> = {}): PanelLook =>
  ({ role, device: { ...DEVICE, theme, ...own }, house: role === 'own' ? null : { theme, seed: '#3355aa', mode: 'auto' }, themes: [...BUILT_IN, LUCHT] });

interface LookFollow { place: string; themeId?: string; seed: LiveValue | null }

async function part(props: Partial<MhFollowPart> = {}) {
  const element = await mount<MhFollowPart>('mh-follow-part', { look: look(), snapshot: house(MOOD, STRIP, PLAIN), presets: rustigExpressive.color.presets, ...props });
  const root = element.shadowRoot!;
  const group = () => root.querySelector<ChoiceBase>('mh-choice-group')!;
  const flush = async () => { for (let i = 0; i < 8; i += 1) await settle(element); };
  return {
    element, root, group, flush,
    follow: record<LookFollow>(element, 'look-follow'), lamp: record(element, 'look-lamp'), chosen: record(element, 'look-choose'),
    text: () => words(root),
    row: () => root.querySelector<HTMLElement>('.row'),
    choose: async (value: string) => {
      group().value = value;
      group().dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
      await flush();
    },
    moments: () => [...root.querySelectorAll<HTMLElement>('.moment')],
    open: async (moment: string) => { root.querySelector<HTMLElement>(`.moment[data-moment="${moment}"]`)!.click(); await flush(); },
    colours: () => root.querySelector<ChoiceBase>('mh-swatch-group'),
    pick: async (seed: string) => { root.querySelector('mh-swatch-group')!.dispatchEvent(new CustomEvent('change', { detail: { seed }, bubbles: true, composed: true })); await flush(); },
  };
}
type Part = Awaited<ReturnType<typeof part>>;
const seedOf = (moment: HTMLElement): string => moment.querySelector<HTMLElement>('i')!.style.getPropertyValue('--_seed');
const focused = (): string => { const host = (deepActiveElement()?.getRootNode() as ShadowRoot).host; return host.getAttribute('label') || words(host); };

describe('what the base colour follows', () => {
  test('nothing, a lamp or the sky: one group, with nothing under it as long as it is nothing', async () => {
    const { group, text, row, moments } = await part({ follow: null });
    expect(group().label).toBe('Basiskleur volgt');
    expect(group().options.map(({ id, label }) => [id, label])).toEqual([['none', 'Niets'], ['lamp', 'Een lamp'], ['sky', 'De lucht']]);
    expect([group().value, row(), moments()]).toEqual(['none', null, []]);
    expect(text()).toBe('Basiskleur volgt');
  });

  test('a choice is reported with where it goes: the house, this device, or a theme that keeps its own colour', async () => {
    const at = async (looked: PanelLook): Promise<LookFollow> => {
      const p = await part({ follow: null, look: looked });
      await p.choose('sky');
      return p.follow[0]!;
    };
    expect(await at(look())).toEqual({ place: 'house', seed: SKY_FILLED });
    expect(await at(look('rustig', 'edit', { followStyle: false }))).toEqual({ place: 'device', seed: SKY_FILLED });
    expect(await at(look('rustig', 'own'))).toEqual({ place: 'device', seed: SKY_FILLED });
    expect(await at(look(LUCHT.id))).toEqual({ place: 'theme', themeId: LUCHT.id, seed: SKY_FILLED });
  });

  test('a lamp is a place of its own, and nothing takes away what was followed', async () => {
    const p = await part({ follow: SKY });
    expect(p.group().value).toBe('sky');
    await p.choose('lamp');
    await p.choose('none');
    expect(p.follow).toEqual([{ place: 'house', seed: { source: 'lamp', colours: {}, slot: 'lamp' } }, { place: 'house', seed: null }]);
  });

  test('what is shown is what is followed, also when a choice was not taken', async () => {
    const p = await part({ follow: SKY });
    await p.choose('lamp');
    expect([p.group().value, p.moments().length]).toEqual(['sky', 4]);
    p.element.follow = lamp(null);
    await p.flush();
    expect([p.group().value, p.moments().length]).toEqual(['lamp', 0]);
  });

  test('what stood there before comes back with its own colours and its own place', async () => {
    const own: LiveValue = { source: 'sky', colours: { night: '#111133' } };
    const p = await part({ follow: { ...SKY, value: own } });
    p.element.follow = { value: { source: 'lamp', colours: {}, slot: 'sfeer' }, lamp: null, place: 'house' };
    await p.flush();
    await p.choose('sky');
    p.element.follow = null;
    await p.flush();
    await p.choose('lamp');
    expect(p.follow.map(({ seed }) => seed)).toEqual([own, { source: 'lamp', colours: {}, slot: 'sfeer' }]);
    // of another theme nothing is remembered here
    p.element.look = look(LUCHT.id);
    await p.flush();
    await p.choose('sky');
    expect(p.follow.at(-1)!.seed).toEqual(SKY_FILLED);
  });

  test('a theme that follows by itself is held to its base colour with that colour chosen: the theme stays as it is', async () => {
    const p = await part({ follow: { ...SKY, place: 'theme' } });
    await p.choose('none');
    expect([p.follow, p.chosen]).toEqual([[], [{ target: 'house', seed: '#3355aa' }]]);
  });

  test('when nobody chose a colour, following nothing chooses the one that is shown where the theme follows by itself', async () => {
    const plain: ThemeFile = { ...LUCHT, id: 't-gives00000001', userSeed: true };
    const at = (theme: ThemeFile, seed: string | null): PanelLook => ({ ...look(theme.id), house: { theme: theme.id, seed, mode: 'auto' }, themes: [...BUILT_IN, theme] });
    const none = async (looked: PanelLook, follow: Follow, live?: LooksLive) => {
      const p = await part({ follow, look: looked, live });
      await p.choose('none');
      return [p.chosen, p.follow];
    };
    const byItself: LooksLive = { house: { seed: SKY_FILLED }, themes: { [plain.id]: { seed: SKY_FILLED } } };
    const gone = [{ place: 'house', seed: null }];
    expect(await none(at(plain, null), SKY, byItself)).toEqual([[{ target: 'house', seed: '#5aa9e6' }], gone]);
    // the same rule that says what is followed agrees: the house has a colour now, and it stays
    const chosen = chooseLook({ role: 'edit', device: DEVICE, house: { theme: plain.id, seed: '#5aa9e6', mode: 'auto' }, board: null, themes: [plain] });
    expect(followOf({ chosen, live: { themes: byItself.themes! }, device: null, slots: {} })).toBeNull();
    // with a colour that was chosen, or a theme that follows nothing itself, there is nothing more to choose
    expect(await none(at(plain, '#3355aa'), SKY, byItself)).toEqual([[], gone]);
    expect(await none(at(plain, null), SKY, { house: { seed: SKY_FILLED } })).toEqual([[], gone]);
    expect(await none(at(plain, null), SKY)).toEqual([[], gone]);
    expect(await none(at({ ...plain, seed: null }, null), { ...SKY, place: 'theme' }, { themes: byItself.themes! })).toEqual([[{ target: 'house', seed: rustigExpressive.color.defaultSeed }], []]);
  });

  test('a theme that keeps its own colour says that the choice is of the theme', async () => {
    const p = await part({ follow: { ...SKY, place: 'theme' }, look: look(LUCHT.id) });
    expect(p.text()).toContain('Mijn lucht houdt zijn eigen kleur. Wat je hier kiest, hoort bij het thema.');
    await p.choose('none');
    expect(p.follow).toEqual([{ place: 'theme', themeId: LUCHT.id, seed: null }]);
    expect((await part()).text()).not.toContain('hoort bij het thema');
  });

  test('a device that may only use sees nothing', async () => {
    const { root } = await part({ follow: SKY, look: look('rustig', 'use') });
    expect(root.querySelector('*:not(style)')).toBeNull();
  });

  test('with high contrast, or with living colours off on this device, it stays there and says why nothing moves', async () => {
    const off = await part({ follow: SKY, off: true });
    expect(off.text()).toContain('Levende kleuren staan op dit apparaat uit: hier geldt de vaste kleur.');
    const clear = await part({ follow: SKY, look: look('rustig', 'edit', { helder: true }) });
    expect(clear.text()).toContain('Met Helder aan gelden de vaste kleuren.');
    await clear.choose('none');
    expect(clear.follow).toHaveLength(1);
  });
});

describe('a lamp', () => {
  test('its name, what it is now and a way to another one', async () => {
    const p = await part({ follow: lamp('mood') });
    expect(words(p.row()!.querySelector('.label'))).toBe('Sfeerlamp Nu oranje. Uit of wit licht: de basiskleur hierboven.');
    expect(words(p.row()!.querySelector('mh-button'))).toBe('Wijzigen');
    p.element.snapshot = house(coloured('mood', 'Sfeerlamp', 'living', 0.78));
    await p.flush();
    expect(words(p.row())).toContain('Nu paars.');
  });

  test('one that is off, gone, or without colours, and none yet', async () => {
    const line = async (follow: Follow, ...devices: Device[]): Promise<string> => words((await part({ follow, snapshot: house(...devices) })).row()!.querySelector('.label'));
    const off = { ...MOOD, capabilities: { ...MOOD.capabilities, onoff: cap('onoff', { type: 'boolean', value: false }) } };
    expect(await line(lamp('mood'), off)).toBe('Sfeerlamp Nu uit of wit licht: de basiskleur hierboven.');
    expect(await line(lamp('mood'), { ...MOOD, available: false })).toBe('Sfeerlamp Deze lamp is er niet meer of is niet bereikbaar: de basiskleur hierboven geldt.');
    expect(await line(lamp('mood'))).toBe('Apparaat verdwenen Deze lamp is er niet meer of is niet bereikbaar: de basiskleur hierboven geldt.');
    expect(await line(lamp('plain'), PLAIN)).toBe('Leeslamp Deze lamp kan geen kleur geven.');
    const none = await part({ follow: lamp(null) });
    expect(words(none.row())).toBe('Nog geen lamp gekozen: de basiskleur hierboven geldt. Lamp kiezen');
  });

  const choosing = async (p: Part, button = 'Wijzigen'): Promise<void> => { [...p.root.querySelectorAll('mh-button')].find((one) => words(one) === button)!.click(); await p.flush(); };

  test('only lamps with colours can be chosen, each with its room and the colour it has', async () => {
    const p = await part({ follow: lamp(null) });
    await choosing(p, 'Lamp kiezen');
    expect(words(p.root.querySelector('h3'))).toBe('Welke lamp volgt de basiskleur?');
    expect(p.root.querySelector('mh-choice-group')).toBeNull();
    const list = deep(p.element, 'mh-device-list') as MhDeviceList;
    expect(list.mode).toBe('choose');
    expect(list.groups.map(({ name, devices }) => [name, devices.map((row) => row.name)])).toEqual([['Keuken', ['Ledstrip']], ['Woonkamer', ['Sfeerlamp']]]);
    expect(list.groups.flatMap(({ devices }) => devices.map(({ values }) => values.map(({ title, value }) => [title, value])))).toEqual([[['Kleur', 'blauw']], [['Kleur', 'oranje']]]);
  });

  test('choosing one reports it with the same place, and puts the focus back', async () => {
    const p = await part({ follow: lamp('mood') });
    await choosing(p);
    await pickDevice(p.element, 'strip', 'light_hue');
    await p.flush();
    expect(p.lamp).toEqual([{ place: 'house', deviceId: 'strip' }]);
    expect([p.root.querySelector('mh-lamp-picker'), focused()]).toEqual([null, 'Een lamp wijzigen']);
    const own = await part({ follow: lamp(null, 'theme'), look: look(LUCHT.id) });
    await choosing(own, 'Lamp kiezen');
    await pickDevice(own.element, 'mood', 'light_hue');
    expect(own.lamp).toEqual([{ place: 'theme', themeId: LUCHT.id, deviceId: 'mood' }]);
  });

  test('for a theme that follows a lamp by itself the lamp goes with that theme, also where anyone may choose its colour', async () => {
    const free: ThemeFile = { ...LUCHT, id: 't-gives00000001', userSeed: true };
    for (const own of [{}, { followStyle: false }]) {
      const p = await part({ follow: lamp(null, 'theme'), look: { ...look(free.id, 'edit', own), themes: [...BUILT_IN, free] } });
      await choosing(p, 'Lamp kiezen');
      await pickDevice(p.element, 'mood', 'light_hue');
      expect(p.lamp).toEqual([{ place: 'theme', themeId: free.id, deviceId: 'mood' }]);
    }
    // where it is looked for
    const chosen = chooseLook({ role: 'edit', device: DEVICE, house: { theme: free.id, seed: null, mode: 'auto' }, board: null, themes: [free] });
    const live: LooksLive = { themes: { [free.id]: { seed: lamp(null).value } } };
    expect(followOf({ chosen, live, device: null, slots: { themeSlots: { [free.id]: { lamp: { deviceId: 'mood' } } } } })).toEqual(lamp('mood', 'theme'));
  });

  test('a device that chose light or dark itself and has its style from the house takes what is followed along with a lamp of its own', async () => {
    const p = await part({ follow: lamp('mood'), look: look('rustig', 'edit', { followMode: false }) });
    await choosing(p);
    await pickDevice(p.element, 'strip', 'light_hue');
    expect([p.follow, p.lamp]).toEqual([[{ place: 'device', seed: lamp(null).value }], [{ place: 'device', deviceId: 'strip' }]]);
    // once that is so, there is only the lamp to report
    p.element.look = look('rustig', 'edit', { followStyle: false, followMode: false });
    p.element.follow = lamp('strip', 'device');
    await p.flush();
    await choosing(p);
    await pickDevice(p.element, 'mood', 'light_hue');
    expect([p.follow.length, p.lamp.at(-1)]).toEqual([1, { place: 'device', deviceId: 'mood' }]);
  });

  test('nothing of the list reaches the window around it', async () => {
    const p = await part({ follow: lamp('mood') });
    const seen = ['choose', 'expand', 'input', 'change', 'back', 'lamp'].flatMap((type) => record(p.element, type) as unknown[][]);
    await choosing(p);
    await pickDevice(p.element, 'strip', 'light_hue');
    expect(seen).toEqual([]);
  });

  test('a lamp can be looked for by its name', async () => {
    const p = await part({ follow: lamp(null) });
    await choosing(p, 'Lamp kiezen');
    expect(focused()).toBe('Zoek een apparaat');
    deep(p.element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: 'sfeer' }, bubbles: true, composed: true }));
    await settle(deep(p.element, 'mh-lamp-picker') as HTMLElement & { updateComplete: Promise<unknown> });
    expect(offered(p.element)).toEqual(['Sfeerlamp']);
  });

  test('a lamp that is off or cannot be reached can be chosen as well', async () => {
    const off = { ...STRIP, capabilities: { ...STRIP.capabilities, onoff: cap('onoff', { type: 'boolean', value: false }) } };
    const p = await part({ follow: lamp(null), snapshot: house(off, { ...MOOD, available: false }) });
    await choosing(p, 'Lamp kiezen');
    const list = deep(p.element, 'mh-device-list') as MhDeviceList;
    expect(list.groups.flatMap(({ devices }) => devices.map(({ values }) => values[0]!.value))).toEqual(['uit of wit licht', 'niet bereikbaar']);
  });

  test('a house without such a lamp says so, and there is a way back', async () => {
    const p = await part({ follow: lamp(null), snapshot: house(PLAIN) });
    await choosing(p, 'Lamp kiezen');
    expect(words(deep(p.element, 'mh-lamp-picker').shadowRoot)).toBe('Er is hier geen lamp die kleur kan geven.');
    expect([deepAll(p.element, 'mh-device-list, mh-text-field'), focused()]).toEqual([[], 'Terug']);
  });

  test('going back puts the focus on the button, with the arrow and with Escape, and the window stays open', async () => {
    const p = await part({ follow: lamp('mood') });
    await choosing(p);
    buttonIn(p.element, 'Terug').click();
    await p.flush();
    expect([p.lamp, focused()]).toEqual([[], 'Een lamp wijzigen']);
    await choosing(p);
    const outside = record(document.body, 'keydown');
    key(deep(p.element, 'mh-device-list'), 'Escape');
    await p.flush();
    expect([outside, p.root.querySelector('mh-lamp-picker'), focused()]).toEqual([[], null, 'Een lamp wijzigen']);
    key(p.row()!, 'Escape');
    expect(outside).toHaveLength(1);
  });

  test('when no lamp is followed any more, none is chosen either', async () => {
    const p = await part({ follow: lamp('mood') });
    await choosing(p);
    p.element.follow = SKY;
    await p.flush();
    expect([p.root.querySelector('mh-lamp-picker'), p.group().value]).toEqual([null, 'sky']);
  });
});

describe('the sky', () => {
  test('a colour for each moment, by day the base colour itself, and what it is now', async () => {
    const p = await part({ follow: SKY, stand: { from: 'night', to: 'morning', share: 1 / 3 } });
    expect(p.moments().map((moment) => [words(moment), moment.getAttribute('aria-label'), seedOf(moment)])).toEqual([
      ['Nacht', 'Nacht: kleur kiezen', '#2b4c8c'], ['Ochtend', 'Ochtend: kleur kiezen', '#e08a4f'], ['Dag', 'Dag: de basiskleur', '#3355aa'], ['Avond', 'Avond: kleur kiezen', '#a4588c'],
    ]);
    expect(p.text()).toContain('Nu: tussen nacht en ochtend. De lucht komt uit het weer van je Homey');
    p.element.stand = null;
    await p.flush();
    expect(p.text()).toContain('Je Homey geeft nu geen weer: de basiskleur hierboven geldt.');
  });

  test('a moment is as large as a finger by itself, so none lies over another', async () => {
    const p = await part({ follow: SKY });
    // the wider target of a small button would cover all of them, for these keep no place of their own
    expect(p.moments().filter((moment) => moment.classList.contains('hit'))).toEqual([]);
    expect(MhFollowPart.styles.map((sheet) => sheet.cssText).join('\n')).toMatch(/\.spot \{[^}]*height: var\(--target-min\)/);
  });

  test('the base colour of a day is that of a theme that keeps its own', async () => {
    const p = await part({ follow: { ...SKY, place: 'theme' }, look: look(LUCHT.id) });
    expect(seedOf(p.moments()[2]!)).toBe('#5aa9e6');
  });

  test('a moment opens its colours, one at a time, and says so', async () => {
    const p = await part({ follow: SKY });
    const open = () => p.moments().map((moment) => moment.getAttribute('aria-expanded'));
    expect([open(), p.colours()]).toEqual([['false', 'false', 'false', 'false'], null]);
    await p.open('night');
    expect([open(), p.colours()!.label, p.colours()!.value]).toEqual([['true', 'false', 'false', 'false'], 'Nacht: kleur kiezen', '#2b4c8c']);
    expect(p.root.getElementById(p.moments()[0]!.getAttribute('aria-controls')!)).not.toBeNull();
    await p.open('day');
    expect([open(), p.colours()!.label, p.colours()!.value]).toEqual([['false', 'false', 'true', 'false'], 'Dag: kleur kiezen', '#3355aa']);
    await p.open('day');
    expect([open(), p.colours()]).toEqual([['false', 'false', 'false', 'false'], null]);
  });

  test('a colour for a moment leaves the other moments as they are', async () => {
    const p = await part({ follow: SKY });
    await p.open('evening');
    await p.pick('#aa3322');
    expect(p.follow).toEqual([{ place: 'house', seed: { source: 'sky', colours: { ...SKY_FILLED.colours, evening: '#aa3322' } } }]);
    expect(SKY_FILLED.colours['evening']).toBe('#a4588c');
  });

  test('a day with a colour of its own can go back to the base colour, and the focus stays with that day', async () => {
    const p = await part({ follow: { ...SKY, value: { source: 'sky', colours: { ...SKY_FILLED.colours, day: '#ffcc00' } } } });
    expect([p.moments()[2]!.getAttribute('aria-label'), seedOf(p.moments()[2]!)]).toEqual(['Dag: kleur kiezen', '#ffcc00']);
    await p.open('day');
    buttonIn(p.element, 'Dag weer met de basiskleur').click();
    p.element.follow = SKY;
    await p.flush();
    expect(p.follow).toEqual([{ place: 'house', seed: SKY_FILLED }]);
    expect(deepAll(p.element, 'mh-button')).toEqual([]);
    expect(p.root.activeElement).toBe(p.moments()[2]);
  });

  test('another language', async () => {
    const p = await part({ follow: SKY, t: createTranslate('en'), stand: { from: 'day', to: 'day', share: 0 } });
    expect(p.text()).toContain('Base colour follows');
    expect(p.text()).toContain('Now: day.');
  });
});

test('Dutch is what it says until the app gives its language', async () => {
  expect((await part()).element.t).toBe(t);
});
