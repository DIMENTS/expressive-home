import { describe, expect, test } from 'vitest';
import type { HeroSpec } from '../../../src/dashboard/types';
import type { Capability, CapabilityValue, Device } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { hasLongWord, heroFacts, heroView, isWords, netOf } from '../../../src/ui/model/hero-view';
import { fillText } from '../../../src/value-text/evaluate';
import { parseValueText } from '../../../src/value-text/parse';
import { createScope } from '../../../src/value-text/scope';
import { cap, device } from '../../helpers/build';
import { cars, guards } from '../../helpers/devices';

const victron = (soc: number | null, timeToGo: number | null, consumption: number) => device({ id: 'v', name: 'Victron-systeem', caps: [
  cap('battery_soc', { units: '%', value: soc }), cap('time_to_go', { units: 'min', value: timeToGo }), cap('measure_power', { units: 'W', value: consumption }),
  cap('ac_input_source', { type: 'enum', value: 'none', options: [{ id: 'none', title: 'Niet aangesloten' }, { id: 'grid', title: 'Net' }] }),
] });
const panel = (power: number) => device({ id: 'z', name: 'Zonnepanelen', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value: power })] });

const batteryHero: HeroSpec = {
  kind: 'battery', deviceIds: ['v', 'z'], primary: { deviceId: 'v', capabilityId: 'battery_soc' }, timeToGo: { deviceId: 'v', capabilityId: 'time_to_go' },
  stats: [
    { role: 'solar', ref: { deviceId: 'z', capabilityId: 'measure_power' } }, { role: 'consumption', ref: { deviceId: 'v', capabilityId: 'measure_power' } },
    { role: 'shore', ref: { deviceId: 'v', capabilityId: 'ac_input_source' } }, { role: 'net' },
  ],
};
const lookup = (...devices: Device[]) => (id: string) => devices.find((d) => d.id === id);

test('the battery hero', () => {
  const view = heroView(batteryHero, lookup(victron(78.4, 3124, 186), panel(412)), t);
  expect(view).toMatchObject({ kind: 'battery', title: 'Accu', icon: 'battery_5_bar', number: { text: '78', unit: '%' }, progress: 78, line: 'Nog ongeveer 2 dagen en 4 uur', primaryDeviceId: 'v' });
  expect(view.stats).toEqual([
    { role: 'solar', icon: 'solar_power', value: '412 W', word: false, label: 'Zon', deviceId: 'z' },
    { role: 'consumption', icon: 'bolt', value: '186 W', word: false, label: 'Verbruik', deviceId: 'v' },
    { role: 'shore', icon: 'power', value: 'Off-grid', word: true, label: 'Walstroom', deviceId: 'v' },
    { role: 'net', icon: 'trending_up', value: '+226 W', word: false, label: 'Netto laden', deviceId: null },
  ]);
});

test('without a time to go the line is empty', () => {
  expect(heroView(batteryHero, lookup(victron(78, null, 186), panel(412)), t).line).toBe('');
  expect(heroView({ ...batteryHero, timeToGo: null }, lookup(victron(78, 3124, 186), panel(412)), t).line).toBe('');
});

test('solar below consumption is net discharging, with a real minus sign', () => {
  const net = heroView(batteryHero, lookup(victron(78, 3124, 186), panel(146)), t).stats.find((s) => s.role === 'net');
  expect(net).toEqual({ role: 'net', icon: 'trending_down', value: '−40 W', word: false, label: 'Netto ontladen', deviceId: null });
});

test('a stat whose device or value is missing is left out, and the net needs both', () => {
  const view = heroView(batteryHero, lookup(victron(78, 3124, 186)), t);
  expect(view.stats.map((s) => s.role)).toEqual(['consumption', 'shore']);
});

test('a missing state of charge shows a dash and no progress', () => {
  expect(heroView(batteryHero, lookup(victron(null, null, 186), panel(412)), t)).toMatchObject({ number: { text: '–', unit: '' }, progress: null });
});

test('the solar and the consumption hero', () => {
  const solar = heroView({ kind: 'solar', deviceIds: ['z'], primary: { deviceId: 'z', capabilityId: 'measure_power' }, timeToGo: null, stats: [] }, lookup(panel(412)), t);
  expect(solar).toMatchObject({ title: 'Zon', icon: 'solar_power', number: { text: '412', unit: 'W' }, line: 'Zon nu', progress: null, stats: [] });
  const meter = device({ id: 'm', name: 'Meter', caps: [cap('measure_power', { units: 'W', value: 186 })] });
  const use = heroView({ kind: 'consumption', deviceIds: [], primary: { deviceId: 'm', capabilityId: 'measure_power' }, timeToGo: null, stats: [] }, lookup(meter), t);
  expect(use).toMatchObject({ title: 'Verbruik', icon: 'bolt', number: { text: '186', unit: 'W' }, line: 'Verbruik nu', progress: null, stats: [] });
});

test('a net that rounds to zero has no sign', () => {
  const net = heroView(batteryHero, lookup(victron(78, 3124, 100.4), panel(100.2)), t).stats.find((s) => s.role === 'net');
  expect(net).toMatchObject({ value: '0 W', icon: 'trending_up', label: 'Netto laden' });
});

test('a word, and not a number however long', () => {
  expect(['Niet aangesloten', 'Generator', 'Net', '–', '12.345,6 kWh', '−1,1 kW', '0 W', ''].map(isWords)).toEqual([true, true, false, false, false, false, false, false]);
});

test('a label with a long word needs more room than one with short ones', () => {
  for (const long of ['Consumption', 'Net discharging', 'Netto ontladen en opladen-tegelijk']) expect([long, hasLongWord(long)]).toEqual([long, true]);
  expect([hasLongWord('Walstroom', 9), hasLongWord('Verbruik', 9)]).toEqual([true, false]);
  for (const short of ['Verbruik', 'Walstroom', 'Netto ontladen', 'Solar', '']) expect([short, hasLongWord(short)]).toEqual([short, false]);
});

test('without power from outside the shore power says off-grid, or inverting when the inverter really inverts', () => {
  const options = [{ id: 'none', title: 'Niet aangesloten' }, { id: 'grid', title: 'Net' }, { id: 'inverting', title: 'Omvormen (eiland)' }];
  const states = [{ id: 'off', title: 'Uit' }, { id: 'inverting', title: 'Omvormen' }, { id: 'bulk', title: 'Bulk' }];
  const system = (source: string, state: string | null) => device({ id: 'v', name: 'Victron-systeem', caps: [
    cap('battery_soc', { units: '%', value: 80 }), cap('measure_power', { units: 'W', value: 100 }),
    cap('ac_input_source', { type: 'enum', value: source, options }),
    ...(state === null ? [] : [cap('victron_state', { type: 'enum', value: state, options: states })]),
  ] });
  const shore = (source: string, state: string | null) => heroView(batteryHero, lookup(system(source, state), panel(0)), t).stats.find((s) => s.role === 'shore')!.value;
  expect(shore('inverting', 'off')).toBe('Off-grid');
  expect(shore('none', null)).toBe('Off-grid');
  expect(shore('inverting', 'inverting')).toBe('Omvormen');
  expect(shore('none', 'inverting')).toBe('Omvormen');
  expect(shore('grid', 'bulk')).toBe('Net');
  expect(heroView(batteryHero, lookup(system('inverting', 'off'), panel(0)), createTranslate('en')).stats.find((s) => s.role === 'shore')!.value).toBe('Off-grid');
  expect(heroView(batteryHero, lookup(system('inverting', 'inverting'), panel(0)), createTranslate('en')).stats.find((s) => s.role === 'shore')!.value).toBe('Inverting');
});

test('the net by itself: the number a text can compare, and how it is written', () => {
  const refs = { solar: { deviceId: 'z', capabilityId: 'measure_power' }, consumption: { deviceId: 'v', capabilityId: 'measure_power' } };
  const of = (solar: number, consumption: number, language: 'nl' | 'en' = 'nl') => {
    const get = lookup(victron(78, 3124, consumption), panel(solar));
    return netOf(refs, (ref) => get(ref.deviceId)?.capabilities[ref.capabilityId], createTranslate(language));
  };
  expect(of(1840, 640)).toEqual({ value: 1200, shown: { text: '+1,2', unit: 'kW' } });
  expect(of(1840, 640, 'en')).toEqual({ value: 1200, shown: { text: '+1.2', unit: 'kW' } });
  expect(of(100, 400)).toEqual({ value: -300, shown: { text: '−300', unit: 'W' } });
  // what is shown as nothing is nothing
  expect([of(100.4, 100.2), of(100.2, 100.4)]).toEqual([{ value: 0, shown: { text: '0', unit: 'W' } }, { value: 0, shown: { text: '0', unit: 'W' } }]);
  expect(netOf(refs, () => undefined, t)).toBeNull();
  expect(netOf(null, () => undefined, t)).toBeNull();
});

const ownHero: HeroSpec = { kind: 'own', deviceIds: ['v'], primary: { deviceId: 'v', capabilityId: 'battery_soc' }, timeToGo: null, stats: [], name: 'Boordaccu', line: { deviceId: 'v', capabilityId: 'measure_power' } };

test('texts with values take the place of the title and the line; the plain title stays for what is named after the hero', () => {
  const get = lookup(victron(78, 3124, 186));
  expect(heroView(ownHero, get, t)).toMatchObject({ title: 'Boordaccu', plainTitle: 'Boordaccu', line: '186 W' });
  expect(heroView(ownHero, get, t, { title: 'Accu 78%', line: 'Nu 186 W' })).toMatchObject({ title: 'Accu 78%', plainTitle: 'Boordaccu', line: 'Nu 186 W' });
  // nothing under the number is something to say too
  expect(heroView(ownHero, get, t, { line: '' })).toMatchObject({ title: 'Boordaccu', line: '' });
  expect(heroView(batteryHero, get, t)).toMatchObject({ title: 'Accu', plainTitle: 'Accu' });
});

test('what a text of a hero knows: its big number, and the line that stands under it by itself', () => {
  const get = lookup(victron(78, 3124, 186));
  const caps = get('v')!.capabilities;
  expect(heroFacts(ownHero, get, t)).toEqual({ value: { kind: 'cap', cap: caps['battery_soc'] }, line: { kind: 'cap', cap: caps['measure_power'] } });
  // time that is left is in words
  expect(heroFacts({ ...ownHero, line: { deviceId: 'v', capabilityId: 'time_to_go' } }, get, t).line).toEqual({ kind: 'words', text: 'Nog ongeveer 2 dagen en 4 uur', since: caps['time_to_go']!.lastUpdated });
  expect(heroFacts({ ...batteryHero, kind: 'solar' }, get, t).line).toEqual({ kind: 'words', text: heroView({ ...batteryHero, kind: 'solar' }, get, t).line });
  // no line, a line without a value, and a device that is gone
  expect([heroFacts({ ...ownHero, line: null }, get, t).line, heroFacts(batteryHero, lookup(victron(78, null, 1)), t).line]).toEqual([{ kind: 'empty' }, { kind: 'empty' }]);
  expect(heroFacts(ownHero, lookup(), t)).toEqual({ value: { kind: 'unknown' }, line: { kind: 'empty' } });
});

test('while a device cannot be reached its big number and its line keep what they said last, and a text beside them says the same', () => {
  const now = victron(78, 3124, 186);
  const [here, away] = [lookup(now), lookup({ ...now, available: false })];
  expect(heroView(ownHero, away, t)).toMatchObject({ number: { text: '78', unit: '%' }, line: '186 W' });
  expect(heroFacts(ownHero, away, t)).toEqual(heroFacts(ownHero, here, t));
});

describe('a yes or a no in a hero', () => {
  const en = createTranslate('en');
  const flag = (id: string, value: boolean | null, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'boolean', value, ...partial });
  const withValue = (d: Device, id: string, value: CapabilityValue, lastUpdated: string | null = null): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value, lastUpdated } } });
  const away = (d: Device): Device => ({ ...d, available: false });
  const one = (c: Capability, deviceClass = 'sensor'): Device => device({ id: 'one', name: 'Een', deviceClass, caps: [c] });
  /** With this value everywhere it can stand: as the big number, in the line under it and in a box. */
  const everywhere = (d: Device, id: string): HeroSpec => {
    const ref = { deviceId: d.id, capabilityId: id };
    return { kind: 'own', deviceIds: [d.id], primary: ref, timeToGo: null, stats: [{ role: 'value', ref }], name: null, line: ref };
  };
  /** What stands in the three places, and the two icons. */
  const shown = (d: Device, id: string, language = t) => {
    const { number, line, stats: [box], icon } = heroView(everywhere(d, id), lookup(d), language);
    return { said: [number.text, line, box!.value], icons: [icon, box!.icon] };
  };
  const all = (word: string, icon: string) => ({ said: [word, word, word], icons: [icon, icon] });

  test('a lock without words of its own has the words of its tile, and looks open or locked as it is', () => {
    const locks: [Device, string][] = [
      [guards.lock, 'locked'], [guards.custom, 'locked.custom'], [guards.asSensor, 'locked'], [guards.readOnly, 'locked'], [cars.tesla, 'locked'], [cars.kia, 'locked'],
    ];
    for (const [d, id] of locks) {
      const [open, shut] = [withValue(d, id, false), withValue(d, id, true)];
      expect([d.name, shown(open, id), shown(shut, id)]).toEqual([d.name, all('Van slot', 'lock_open'), all('Op slot', 'lock')]);
      expect([d.name, shown(open, id, en), shown(shut, id, en)]).toEqual([d.name, all('Unlocked', 'lock_open'), all('Locked', 'lock')]);
    }
  });

  test('a lock with words of its own keeps those, each of the two by itself', () => {
    const own = (value: boolean, partial: Partial<Capability>) => shown(one(flag('locked', value, partial), 'lock'), 'locked');
    const both = { titleTrue: 'Vergrendeld', titleFalse: 'Ontgrendeld' };
    expect([own(true, both), own(false, both)]).toEqual([all('Vergrendeld', 'lock'), all('Ontgrendeld', 'lock_open')]);
    expect([own(true, { titleFalse: 'Ontgrendeld' }), own(false, { titleFalse: 'Ontgrendeld' })]).toEqual([all('Op slot', 'lock'), all('Ontgrendeld', 'lock_open')]);
    // nothing but spaces is no word
    expect(own(false, { titleFalse: ' ' })).toEqual(all('Van slot', 'lock_open'));
  });

  test('a lock that does not tell has a dash and no line, and looks neither open nor locked', () => {
    for (const d of [guards.lock, guards.asSensor, cars.tesla]) {
      expect([d.name, shown(withValue(d, 'locked', null), 'locked')]).toEqual([d.name, { said: ['–', '', '–'], icons: ['info', 'info'] }]);
    }
  });

  test('a garage door without words of its own has the words and the icon of its tile', () => {
    const doors: [Device, string][] = [[guards.garage, 'garagedoor_closed'], [guards.garageBusy, 'garagedoor_closed'], [one(flag('garagedoor_closed.left', false)), 'garagedoor_closed.left']];
    for (const [d, id] of doors) {
      const [open, shut, silent] = [withValue(d, id, false), withValue(d, id, true), withValue(d, id, null)];
      expect([d.name, shown(open, id), shown(shut, id)]).toEqual([d.name, all('Open', 'garage_home'), all('Dicht', 'garage_home')]);
      expect([d.name, shown(open, id, en), shown(shut, id, en)]).toEqual([d.name, all('Open', 'garage_home'), all('Closed', 'garage_home')]);
      // one that does not tell is neither open nor shut
      expect([d.name, shown(silent, id)]).toEqual([d.name, { said: ['–', '', '–'], icons: ['info', 'info'] }]);
    }
  });

  test('a garage door with words of its own keeps those, each of the two by itself', () => {
    const own = (value: boolean, partial: Partial<Capability>) => shown(one(flag('garagedoor_closed', value, partial), 'garagedoor'), 'garagedoor_closed');
    const both = { titleTrue: 'Gesloten', titleFalse: 'Geopend' };
    expect([own(true, both), own(false, both)]).toEqual([all('Gesloten', 'garage_home'), all('Geopend', 'garage_home')]);
    expect([own(true, { titleFalse: 'Geopend' }), own(false, { titleFalse: 'Geopend' })]).toEqual([all('Dicht', 'garage_home'), all('Geopend', 'garage_home')]);
  });

  test('a lock and a garage door that cannot be reached say that, and nothing of what they said last', () => {
    const last = { titleTrue: 'Vergrendeld', titleFalse: 'Ontgrendeld' };
    const guarded: [Device, string][] = [
      [guards.lock, 'locked'], [guards.custom, 'locked.custom'], [guards.asSensor, 'locked'], [cars.tesla, 'locked'], [one(flag('locked', true, last), 'lock'), 'locked'],
      [guards.garage, 'garagedoor_closed'], [one(flag('garagedoor_closed', true, last), 'garagedoor'), 'garagedoor_closed'],
    ];
    for (const [d, id] of guarded) for (const value of [true, false, null]) {
      const gone = away(withValue(d, id, value));
      expect([d.name, value, shown(gone, id), shown(gone, id, en)]).toEqual([d.name, value, all('Niet bereikbaar', 'link_off'), all('Unreachable', 'link_off')]);
    }
  });

  test('what the tile calls a lock or a garage door is a word however short, and any other value is one or not as it was', () => {
    const words = (d: Device, id: string, language = t) => { const { number, stats: [box] } = heroView(everywhere(d, id), lookup(d), language); return [number.word, box!.word]; };
    const both = (word: boolean) => [word, word];
    for (const language of [t, en]) for (const [d, id] of [[guards.lock, 'locked'], [guards.garage, 'garagedoor_closed']] as const) {
      expect([d.name, ...[true, false, null].map((value) => words(withValue(d, id, value), id, language)), words(away(d), id, language)]).toEqual([d.name, both(true), both(true), both(false), both(true)]);
    }
    const others: [Capability, string, boolean][] = [
      [flag('locked', false, { titleFalse: 'Open' }), 'Open', false], [flag('alarm_contact', true, { titleTrue: 'Open' }), 'Open', false], [flag('alarm_contact', true, { titleTrue: 'Geopend' }), 'Geopend', true],
      [flag('windowcoverings_closed', false), 'Nee', false], [cap('state', { type: 'string', value: 'Bulk' }), 'Bulk', false], [cap('measure_power', { units: 'W', value: 12_345 }), '12,3', false],
    ];
    for (const [c, said, word] of others) expect([c.id, heroView(everywhere(one(c), c.id), lookup(one(c)), t).number.text, words(one(c), c.id)]).toEqual([c.id, said, both(word)]);
  });

  test('any other value of a device that cannot be reached is the last one', () => {
    const others: [Device, string][] = [
      [one(cap('measure_temperature', { units: '°C', decimals: 1, value: 11.4 })), 'measure_temperature'], [cars.tesla, 'measure_battery'], [one(flag('alarm_contact', true)), 'alarm_contact'],
      [one(flag('alarm_smoke', false)), 'alarm_smoke'], [one(flag('windowcoverings_closed', true), 'blinds'), 'windowcoverings_closed'], [one(flag('onoff', false), 'lock'), 'onoff'], [guards.alarm, 'homealarm_state'],
      [one(cap('measure_power', { units: 'W', value: null })), 'measure_power'],
    ];
    for (const [d, id] of others) expect([id, shown(away(d), id)]).toEqual([id, shown(d, id)]);
    expect(heroView(batteryHero, lookup(away(victron(78, 3124, 186)), away(panel(412))), t)).toEqual(heroView(batteryHero, lookup(victron(78, 3124, 186), panel(412)), t));
  });

  /** A text under the number of a hero that has this value everywhere. */
  const fillAt = (id: string) => (text: string, d: Device, language = t): string => {
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error(text);
    return fillText(parsed, createScope({ place: 'heroLine', slots: undefined, now: new Date(2026, 5, 15), t: language, snapshot: null, getDevice: lookup(d), net: null, ...heroFacts(everywhere(d, id), lookup(d), language) }));
  };

  test('a text that fills in the big number or the line of a lock says the same as they do by themselves', () => {
    const fill = fillAt('locked');
    const [open, shut] = [withValue(guards.lock, 'locked', false), guards.lock];
    const own = one(flag('locked', false, { titleTrue: 'Vergrendeld', titleFalse: 'Ontgrendeld' }), 'lock');
    for (const d of [open, shut, own]) for (const language of [t, en]) {
      const { number, line } = heroView(everywhere(d, 'locked'), lookup(d), language);
      expect([fill('{value}', d, language), fill('{line}', d, language)]).toEqual([number.text, line]);
    }
    expect([fill('Voordeur: {line}', open), fill('Voordeur: {line:lower}', shut)]).toEqual(['Voordeur: Van slot', 'Voordeur: op slot']);
    // it is still a yes or a no to ask for
    expect([open, shut].map((d) => fill('{if line}dicht{else}open{end}, {if value = false}open{else}dicht{end}', d))).toEqual(['open, open', 'dicht, dicht']);
  });

  test('a text that fills in the big number or the line of a garage door says the same as they do by themselves', () => {
    const fill = fillAt('garagedoor_closed');
    const [open, shut] = [withValue(guards.garage, 'garagedoor_closed', false), guards.garage];
    for (const language of [t, en]) for (const d of [open, shut]) {
      const { number, line } = heroView(everywhere(d, 'garagedoor_closed'), lookup(d), language);
      expect([fill('{value}', d, language), fill('{line}', d, language)]).toEqual([number.text, line]);
    }
    expect([open, shut].map((d) => fill('Garage: {line:lower}, {if line}dicht{else}open{end}, {if value = false}open{else}dicht{end}', d))).toEqual(['Garage: open, open, open', 'Garage: dicht, dicht, dicht']);
  });

  test('a text knows nothing of a lock or a garage door that cannot be reached but that', () => {
    for (const [d, id] of [[guards.lock, 'locked'], [guards.garage, 'garagedoor_closed']] as const) for (const value of [true, false, null]) {
      const gone = away(withValue(d, id, value, '2026-06-14T10:00:00Z'));
      const fill = fillAt(id);
      for (const [language, word] of [[t, 'Niet bereikbaar'], [en, 'Unreachable']] as const) expect([fill('{value}', gone, language), fill('{line}', gone, language)]).toEqual([word, word]);
      expect(fill('Deur: {line:lower}', gone)).toBe('Deur: niet bereikbaar');
      // when it changed last says nothing now, as with any device that is not there
      expect(fill('{value:age} {line:age}', gone)).toBe('– –');
      const asked = ['value', 'line'].flatMap((name) => [name, `not ${name}`, `${name} = true`, `${name} = false`, `${name} != true`, `${name} != false`]);
      for (const condition of asked) expect([d.name, value, condition, fill(`{if ${condition}}zeker{else}niet bekend{end}`, gone)]).toEqual([d.name, value, condition, 'niet bekend']);
    }
  });

  test('a box with the lock of a device is named after the device: what the hub calls that value says that it is locked', () => {
    const titles = { nl: 'Op slot', en: 'Locked', de: 'Verriegelt' };
    const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
    /** A car with its charge as the big number, and in the boxes its lock, a door with its lock and charge, and the lock of the boot. */
    const boxes = (value: boolean | null, title: string, language = t) => {
      const lock = flag('locked', value, { title });
      const charge = (percent: number) => cap('measure_battery', { title: 'Batterij', units: '%', value: percent });
      const [car, door] = [
        device({ id: 'car', name: 'Auto', deviceClass: 'car', caps: [charge(64), lock, flag('locked.boot', true, { title: 'Kofferbak' })] }),
        device({ id: 'door', name: 'Voordeur', deviceClass: 'lock', caps: [lock, charge(80)] }),
      ];
      const refs = [ref('car', 'locked'), ref('door', 'locked'), ref('door', 'measure_battery'), ref('car', 'locked.boot')];
      const hero: HeroSpec = { kind: 'own', deviceIds: ['car'], primary: ref('car', 'measure_battery'), timeToGo: null, stats: refs.map((one) => ({ role: 'value', ref: one })), name: null, line: null };
      return heroView(hero, lookup(car, door), language).stats.map(({ value: said, label }) => `${said} | ${label}`);
    };
    // one of more locks of a device keeps the name that tells it apart, and any other value stays what it was
    expect(boxes(false, titles.nl)).toEqual(['Van slot | Auto', 'Van slot | Voordeur', '80% | Batterij', 'Op slot | Kofferbak']);
    expect(boxes(true, titles.nl)).toEqual(['Op slot | Auto', 'Op slot | Voordeur', '80% | Batterij', 'Op slot | Kofferbak']);
    expect(boxes(null, titles.nl)).toEqual(['– | Auto', '– | Voordeur', '80% | Batterij', 'Op slot | Kofferbak']);
    // the hub has a language of its own
    for (const title of [titles.en, titles.de]) expect(boxes(false, title, en)).toEqual(['Unlocked | Auto', 'Unlocked | Voordeur', '80% | Batterij', 'Locked | Kofferbak']);
  });

  test('a box with the garage door of a device is named after the device, and a second door after itself', () => {
    const ref = (capabilityId: string) => ({ deviceId: 'garage', capabilityId });
    const boxes = (value: boolean | null, available = true) => {
      const garage = device({ id: 'garage', name: 'Garage', deviceClass: 'garagedoor', available, caps: [
        flag('garagedoor_closed', value, { title: 'Gesloten' }), flag('garagedoor_closed.side', true, { title: 'Zijdeur' }), cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 12 }),
      ] });
      const refs = ['garagedoor_closed', 'garagedoor_closed.side', 'measure_temperature'].map(ref);
      const hero: HeroSpec = { kind: 'own', deviceIds: ['garage'], primary: ref('measure_temperature'), timeToGo: null, stats: refs.map((one) => ({ role: 'value', ref: one })), name: null, line: null };
      return heroView(hero, lookup(garage), t).stats.map(({ value: said, label }) => `${said} | ${label}`);
    };
    expect(boxes(false)).toEqual(['Open | Garage', 'Dicht | Zijdeur', '12 °C | Temperatuur']);
    expect(boxes(true)).toEqual(['Dicht | Garage', 'Dicht | Zijdeur', '12 °C | Temperatuur']);
    expect(boxes(null)).toEqual(['– | Garage', 'Dicht | Zijdeur', '12 °C | Temperatuur']);
    expect(boxes(true, false)).toEqual(['Niet bereikbaar | Garage', 'Niet bereikbaar | Zijdeur', '12 °C | Temperatuur']);
  });

  test('a contact, an alarm and a cover stay what they were', () => {
    const cover = one(flag('windowcoverings_closed', false), 'blinds');
    expect([shown(cover, 'windowcoverings_closed'), shown(withValue(cover, 'windowcoverings_closed', true), 'windowcoverings_closed')]).toEqual([all('Nee', 'category'), all('Ja', 'category')]);
    expect([shown(one(flag('alarm_contact', true)), 'alarm_contact'), shown(one(flag('alarm_smoke', false)), 'alarm_smoke')]).toEqual([all('Ja', 'door_front'), all('Nee', 'detector_smoke')]);
    expect([shown(one(flag('onoff', false), 'lock'), 'onoff'), shown(one(flag('charging', false), 'lock'), 'charging')]).toEqual([all('Uit', 'toggle_on'), all('Nee', 'lock')]);
  });
});
