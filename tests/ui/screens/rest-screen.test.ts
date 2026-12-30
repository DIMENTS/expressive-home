// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/screens/rest-screen';
import type { MhRestScreen } from '../../../src/ui/screens/rest-screen';
import type { DeviceTileSpec, HeroSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { colorTokens } from '../../../src/theme/engine';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { defaultFrame, defaultWall, emptyWallHub } from '../../../src/wall/settings';
import { cap, device } from '../../helpers/build';
import { camper } from '../../helpers/camper';
import { guards } from '../../helpers/devices';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const NOW = new Date(2026, 10, 23, 20, 41);
const BATTERY = { deviceId: 'accu', capabilityId: 'battery_soc' };

function home(): Device[] {
  return [
    device({ id: 'accu', name: 'Accu', deviceClass: 'battery', caps: [cap('battery_soc', { units: '%', value: 78 }), cap('time_to_go', { units: 'min', value: 840 })] }),
    device({ id: 'sun', name: 'Zon', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value: 412 })] }),
    device({ id: 'room', name: 'Kamer', caps: [cap('measure_temperature', { units: '°C', value: 21.4 })] }),
    device({ id: 'yard', name: 'Tuin', caps: [cap('measure_temperature', { units: '°C', value: 8.2 })] }),
    device({ id: 'tank', name: 'Schoon water', caps: [cap('tank_level', { units: '%', value: 50 })] }),
    device({ id: 'leak', name: 'Badkamer', caps: [cap('alarm_water', { type: 'boolean', value: false, title: 'Wateralarm' })] }),
    device({ id: 'smoke', name: 'Keuken', caps: [cap('alarm_smoke', { type: 'boolean', value: false, title: 'Rook' })] }),
    device({ id: 'remote', name: 'Zender', caps: [cap('alarm_battery', { type: 'boolean', value: false, title: 'Batterij' })] }),
  ];
}
const HERO: HeroSpec = {
  kind: 'battery', deviceIds: ['accu', 'sun'], primary: BATTERY, timeToGo: { deviceId: 'accu', capabilityId: 'time_to_go' },
  stats: [{ role: 'solar', ref: { deviceId: 'sun', capabilityId: 'measure_power' } }],
};
const HUB = { inside: { deviceId: 'room', capabilityId: 'measure_temperature' }, outside: { deviceId: 'yard', capabilityId: 'measure_temperature' }, tanks: { tank: 'low' as const } };

async function setup(props: Partial<MhRestScreen> = {}, devices = home()) {
  const fake = fakeContext(devices);
  const element = await mount<MhRestScreen>('mh-rest-screen', { ctx: fake.ctx, hero: HERO, battery: BATTERY, wall: { ...defaultWall(), on: true }, hub: HUB, now: NOW, ...props });
  const all = (selector: string) => [...element.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
  const text = (selector: string) => all(selector).map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
  const report = async (deviceId: string, capabilityId: string, value: unknown) => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value: value as number, at: null });
    fake.flush();
    await settle(element);
  };
  return { ...fake, element, all, text, report };
}

test('a value past a limit of a tile is told, as soon as it is past', async () => {
  const s = await setup();
  const spec: DeviceTileSpec = { kind: 'sensor', id: 't-room', deviceId: 'room', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { alarm: { above: 25 } } } };
  s.smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [] });
  await settle(s.element);
  expect(s.text('.pill')).toEqual([]);
  await s.report('room', 'measure_temperature', 26);
  expect(s.text('.pill')).toEqual(['Kamer · boven 25 °C']);
  expect(s.all('.pill.alarm mh-icon').map((icon) => icon.getAttribute('name'))).toEqual(['error']);
});

test('with a maintenance widget in the house: one pill of attention by day, none at night', async () => {
  const devices = [...home(), device({ id: 'door', name: 'Deur', caps: [cap('measure_battery', { units: '%', value: 9 })] })];
  const care = { below: 20, unresponsive: true, skip: [] };
  const s = await setup({ care }, devices);
  expect(s.text('.pill.warn')).toEqual(['Onderhoud · 1 batterij bijna leeg']);
  s.element.night = true;
  await settle(s.element);
  expect(s.text('.faint')).toEqual([]);
  document.body.replaceChildren();
  expect((await setup({}, devices)).text('.pill')).toEqual([]);
});

test('by day it shows the time, the day, the temperatures and the battery', async () => {
  const s = await setup();
  expect([s.text('.clock'), s.text('.date')]).toEqual([['20:41'], ['Maandag 23 november']]);
  expect(s.text('.temp')).toEqual(['21,4° Binnen', '8,2° Buiten']);
  expect([s.text('.number'), s.text('.line'), s.text('.stat')]).toEqual([['78%'], ['Nog ongeveer 14 uur'], ['412 W Zon']]);
  expect(s.all('svg.wave path')).toHaveLength(2);
  expect(s.text('.pill')).toEqual([]);
  expect(s.all('.title')).toHaveLength(0);
});

test('the time goes on', async () => {
  const s = await setup();
  s.element.now = new Date(2026, 10, 24, 0, 0);
  await settle(s.element);
  expect([s.text('.clock'), s.text('.date')]).toEqual([['00:00'], ['Dinsdag 24 november']]);
});

test('only what was chosen and has a value is shown', async () => {
  const s = await setup({ hub: { ...emptyWallHub(), outside: HUB.outside } });
  expect(s.text('.temp')).toEqual(['8,2° Buiten']);
  await s.report('yard', 'measure_temperature', null);
  expect(s.text('.temp')).toEqual([]);
  expect((await setup({ hub: emptyWallHub() })).text('.temp')).toEqual([]);
});

test('without a hero the bottom is empty; another hero says what it is', async () => {
  expect((await setup({ hero: null })).all('.hero')).toHaveLength(0);
  const solar: HeroSpec = { kind: 'solar', deviceIds: ['sun'], primary: { deviceId: 'sun', capabilityId: 'measure_power' }, timeToGo: null, stats: [] };
  const s = await setup({ hero: solar });
  expect([s.text('.title'), s.text('.number'), s.all('svg.wave').length]).toEqual([['Zon'], ['412W'], 0]);
});

test('the wave: nothing to the left of it when empty, nothing to the right of it when full', async () => {
  const s = await setup();
  await s.report('accu', 'battery_soc', 0);
  expect(s.all('svg.wave path').map((p) => p.getAttribute('class'))).toEqual(['rest']);
  await s.report('accu', 'battery_soc', 100);
  expect(s.all('svg.wave path').map((p) => p.getAttribute('class'))).toEqual(['active']);
});

test('what changes on the hub changes here', async () => {
  const s = await setup();
  await s.report('accu', 'battery_soc', 77);
  await s.report('sun', 'measure_power', 0);
  await s.report('room', 'measure_temperature', 20);
  expect([s.text('.number'), s.text('.stat'), s.text('.temp')]).toEqual([['77%'], ['0 W Zon'], ['20° Binnen', '8,2° Buiten']]);
  await s.report('leak', 'alarm_water', true);
  await s.report('tank', 'tank_level', 12);
  expect(s.all('.pill').map((p) => [p.className, p.textContent!.trim()])).toEqual([['pill alarm', 'Badkamer · Wateralarm'], ['pill warn', 'Schoon water bijna leeg · 12%']]);
});

test('what was told stays until it is well past its limit', async () => {
  const s = await setup();
  const told: boolean[] = [];
  for (const value of [20, 19, 21, 22, 21]) {
    await s.report('accu', 'battery_soc', value);
    told.push(s.all('.pill').length > 0);
  }
  expect(told).toEqual([false, true, true, false, false]);
});

test('more than three things to tell are counted', async () => {
  const s = await setup();
  for (const [id, alarm] of [['leak', 'alarm_water'], ['smoke', 'alarm_smoke'], ['remote', 'alarm_battery']] as const) await s.report(id, alarm, true);
  await s.report('tank', 'tank_level', 2);
  expect(s.text('.pill')).toEqual(['Badkamer · Wateralarm', 'Keuken · Rook', 'Zender · Batterij', '+1']);
});

test('a device that goes takes its things along, and what comes back is there again', async () => {
  const s = await setup();
  s.store.apply({ type: 'deviceRemoved', deviceId: 'accu' });
  s.store.apply({ type: 'deviceRemoved', deviceId: 'room' });
  s.flush();
  await settle(s.element);
  expect([s.text('.temp'), s.text('.pill')]).toEqual([['8,2° Buiten'], []]);
  expect(s.text('.number').join()).not.toContain('78');
  const fresh = home().find((d) => d.id === 'room')!;
  s.store.apply({ type: 'device', device: fresh });
  s.flush();
  await settle(s.element);
  expect(s.text('.clock')).toEqual(['20:41']);
});

test('a hub that does not answer: what is known stays, without its colour', async () => {
  const s = await setup({ away: true });
  expect(s.all('.pill').map((p) => p.textContent!.trim())).toEqual(['Je Homey antwoordt niet']);
  expect([s.all('.screen.stale').length, s.text('.number')]).toEqual([1, ['78%']]);
  s.element.away = false;
  await settle(s.element);
  expect([s.all('.screen.stale').length, s.text('.pill')]).toEqual([0, []]);
});

test('without anything known yet there is the clock', async () => {
  const s = await setup({ hero: null, battery: null, hub: emptyWallHub() }, []);
  expect([s.text('.clock'), s.text('.temp'), s.text('.pill'), s.all('.hero').length]).toEqual([['20:41'], [], [], 0]);
});

test('at night there is a clock, and alarms that matter', async () => {
  const s = await setup({ night: true, away: true });
  expect([s.text('.clock'), s.all('.date').length, s.all('.temp').length, s.all('.hero').length, s.all('.pill').length]).toEqual([['20:41'], 0, 0, 0, 0]);
  expect(s.all('.screen.night')).toHaveLength(1);
  await s.report('remote', 'alarm_battery', true);
  await s.report('tank', 'tank_level', 2);
  expect(s.text('.faint')).toEqual([]);
  await s.report('leak', 'alarm_water', true);
  await s.report('smoke', 'alarm_smoke', true);
  expect(s.text('.faint')).toEqual(['Badkamer · Wateralarm', 'Keuken · Rook']);
  // the morning comes
  s.element.night = false;
  await settle(s.element);
  expect([s.all('.screen.night').length, s.all('.hero').length, s.text('.pill').length]).toEqual([0, 1, 4]);
});

test('it moves a little every minute, against burning in', async () => {
  const s = await setup();
  const place = () => ['--_x', '--_y'].map((name) => s.element.style.getPropertyValue(name)).join();
  const places = new Set<string>();
  for (let minute = 0; minute < 8; minute += 1) {
    s.element.now = new Date(2026, 10, 23, 20, minute);
    await settle(s.element);
    places.add(place());
  }
  expect(places.size).toBe(8);
});

test('the battery has the colour of its hero', async () => {
  const s = await setup({ heroSeed: '#a6422a', mode: 'dark' });
  const hero = s.all('.hero')[0]!;
  expect(hero.style.getPropertyValue('--c-primary')).toBe(colorTokens('#a6422a', 'dark', 0)['--c-primary']);
  s.element.heroSeed = null;
  await settle(s.element);
  expect(s.all('.hero')[0]!.style.getPropertyValue('--c-primary')).toBe('');
});

test('a hero that comes later gets its colour too', async () => {
  const s = await setup({ hero: null, heroSeed: '#a6422a' });
  s.element.hero = HERO;
  await settle(s.element);
  expect(s.all('.hero')[0]!.style.getPropertyValue('--c-primary')).not.toBe('');
});

test('a message from a flow stands where attention is, outside of what is hidden, and takes its own touches', async () => {
  const message = { text: 'Er staat iemand aan de voordeur.', at: NOW.getTime(), until: NOW.getTime() + 30_000 };
  const s = await setup({ message });
  await s.report('remote', 'alarm_battery', true);
  const card = s.element.shadowRoot!.querySelector<HTMLElement & { look: string; message: unknown }>('mh-wall-message')!;
  expect([card.look, card.message, card.hasAttribute('data-rest-through'), card.parentElement!.classList.contains('attention')]).toEqual(['rest', message, true, true]);
  // what needs attention stays, after it
  expect(s.text('.pill')).toEqual(['Zender · Batterij']);
  // a screen reader reads it, and nothing else of the picture
  expect(card.closest('[aria-hidden="true"]')).toBeNull();
  for (const hidden of [...s.all('.top'), ...s.all('.pill'), ...s.all('.hero')]) expect(hidden.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(card.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain('Er staat iemand aan de voordeur.');
  // at night: under the clock, in the colours of the night
  s.element.night = true;
  await settle(s.element);
  const night = s.element.shadowRoot!.querySelector<HTMLElement & { look: string }>('mh-wall-message')!;
  expect([night.look, night.previousElementSibling!.className]).toEqual(['night', 'clock']);
  for (const hidden of s.all('.clock')) expect(hidden.closest('[aria-hidden="true"]')).not.toBeNull();
  // gone: nothing of it is seen, and what reads out the next one stays
  const region = night.shadowRoot!.querySelector('[role="status"]');
  s.element.message = null;
  await settle(s.element);
  const gone = s.element.shadowRoot!.querySelector<HTMLElement & { message: unknown }>('mh-wall-message')!;
  expect([gone.message, gone.shadowRoot!.querySelector('.card'), gone.shadowRoot!.querySelector('[role="status"]')]).toEqual([null, null, region]);
  expect([region!.textContent!.trim(), s.all('.attention.message')]).toEqual(['', []]);
});

test('a message that comes while it is there is read out: what reads it out is there before it comes, and not hidden', async () => {
  const s = await setup();
  const card = () => s.element.shadowRoot!.querySelector<HTMLElement & { message: unknown }>('mh-wall-message');
  const status = () => card()?.shadowRoot?.querySelector('[role="status"]') ?? null;
  const region = status();
  expect(region).not.toBeNull();
  expect([region!.textContent!.trim(), card()!.message, card()!.closest('[aria-hidden="true"]')]).toEqual(['', null, null]);
  // nothing of it is seen yet
  expect(card()!.shadowRoot!.querySelector('.card')).toBeNull();
  expect(region!.closest('.unseen')).not.toBeNull();
  s.element.message = { text: 'Er staat iemand aan de voordeur.', at: NOW.getTime(), until: null };
  await settle(s.element);
  // the same region, so it is read out
  expect(status()).toBe(region);
  expect([region!.isConnected, card()!.closest('[aria-hidden="true"]')]).toEqual([true, null]);
  expect(region!.textContent).toContain('Er staat iemand aan de voordeur.');
  // at night too
  s.element.message = null;
  s.element.night = true;
  await settle(s.element);
  const night = status();
  expect([night?.textContent?.trim(), card()!.closest('[aria-hidden="true"]')]).toEqual(['', null]);
  s.element.message = { text: 'Het tuinhek staat nog open.', at: NOW.getTime(), until: null };
  await settle(s.element);
  expect(status()).toBe(night);
  expect(night!.textContent).toContain('Het tuinhek staat nog open.');
});

test('for a screen reader and the keyboard it is one button', async () => {
  const s = await setup();
  const buttons = s.all('button');
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Rustbeeld. Tik om het dashboard te openen.']);
  // of the picture a screen reader finds only where a message will be read out, and that is empty; by day and at night
  await s.report('remote', 'alarm_battery', true);
  await s.report('leak', 'alarm_water', true);
  for (const night of [false, true]) {
    s.element.night = night;
    await settle(s.element);
    expect(s.all('.pill, .faint').length).toBeGreaterThan(0);
    const found = s.all('.picture *').filter((e) => e.localName !== 'mh-wall-message' && !e.querySelector('mh-wall-message') && !e.closest('[aria-hidden="true"]'));
    expect([night, found]).toEqual([night, []]);
    expect(s.element.shadowRoot!.querySelectorAll('[aria-live], [role="status"], [role="alert"]')).toHaveLength(0);
    const regions = [...s.element.shadowRoot!.querySelectorAll('mh-wall-message')].map((card) => card.shadowRoot!.querySelector('[role="status"]')!.textContent!.trim());
    expect(regions).toEqual(['']);
  }
  s.element.night = false;
  await settle(s.element);
  s.element.focus();
  expect(s.element.shadowRoot!.activeElement).toBe(buttons[0]);
});

test('in English', async () => {
  const s = await setup();
  s.element.ctx = { ...s.ctx, t: createTranslate('en') };
  await settle(s.element);
  expect([s.text('.date'), s.text('.temp')]).toEqual([['Monday 23 November'], ['21.4° Inside', '8.2° Outside']]);
});

test('it stops listening when it goes', async () => {
  const s = await setup();
  let redraws = 0;
  const update = s.element.requestUpdate.bind(s.element);
  s.element.requestUpdate = (...args) => { redraws += 1; return update(...args); };
  s.element.remove();
  s.store.apply({ type: 'capability', deviceId: 'accu', capabilityId: 'battery_soc', value: 5, at: null });
  s.flush();
  expect(redraws).toBe(0);
});

test('a device that has nothing to do with it does not draw it again', async () => {
  const s = await setup({}, [...home(), device({ id: 'lamp', name: 'Lamp', caps: [cap('dim', { value: 0 })] })]);
  let redraws = 0;
  const update = s.element.requestUpdate.bind(s.element);
  s.element.requestUpdate = (...args) => { redraws += 1; return update(...args); };
  await s.report('lamp', 'dim', 1);
  expect(redraws).toBe(0);
  await s.report('accu', 'battery_soc', 5);
  expect(redraws).toBeGreaterThan(0);
});

test('the camper, as it is', async () => {
  const fake = camper();
  const element = await mount<MhRestScreen>('mh-rest-screen', { ctx: fake.ctx, hero: fake.dashboard.hero, battery: fake.dashboard.hero!.primary, wall: defaultWall(), hub: emptyWallHub(), now: NOW });
  expect(element.shadowRoot!.querySelectorAll('.stat')).toHaveLength(4);
});

test('nothing moves by itself', async () => {
  const { MhRestScreen } = await import('../../../src/ui/screens/rest-screen');
  const css = MhRestScreen.styles.slice(1).map((s) => ('cssText' in s ? s.cssText : '')).join('\n');
  expect([...css.matchAll(/animation:\s*([^;]+);/g)].map((m) => m[1]!.trim()).filter((value) => value !== 'none')).toEqual(['show var(--motion-effects)']);
  expect(css).not.toContain('infinite');
});

test('the texts can be read: 4.5 to 1, large ones 3 to 1', () => {
  const luminance = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
  const { components } = rustigExpressive;
  const failures: string[] = [];
  for (const preset of rustigExpressive.color.presets) {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = colorTokens(preset.seed, mode, 0);
      const colour = (name: string): string => tokens[/^var\((--c-[\w-]+)\)$/.exec(components[name]!)![1]!]!;
      for (const [fg, bg, least] of [
        ['rest-fg', 'rest-bg', 4.5], ['rest-fg-muted', 'rest-bg', 4.5], ['rest-accent', 'rest-bg', 3], ['rest-stale-wave', 'rest-bg', 3],
        ['rest-alarm-fg', 'rest-alarm-bg', 4.5], ['rest-warn-fg', 'rest-warn-bg', 4.5],
      ] as const) {
        const ratio = contrast(colour(fg), colour(bg));
        if (ratio < least) failures.push(`${preset.id} ${mode} ${fg}: ${ratio.toFixed(2)}`);
      }
    }
  }
  expect(failures).toEqual([]);
  expect(contrast(components['rest-night-alarm']!, components['rest-night-bg']!)).toBeGreaterThanOrEqual(3);
  // the clock of the night is faint on purpose
  expect(contrast(components['rest-night-fg']!, components['rest-night-bg']!)).toBeLessThan(3);
});

// ----- found by the review -----

const shore = (value: string): Device => device({ id: 'shore', name: 'Walstroom', caps: [cap('ac_input_source', { type: 'string', value })] });
const withShore: HeroSpec = { ...HERO, stats: [{ role: 'solar', ref: { deviceId: 'sun', capabilityId: 'measure_power' } }, { role: 'shore', ref: { deviceId: 'shore', capabilityId: 'ac_input_source' } }] };

test('a value that is a text stands smaller, over two lines; a number stays large', async () => {
  const s = await setup({ hero: withShore }, [...home(), shore('Niet aangesloten')]);
  expect(s.all('.stat').map((stat) => [stat.querySelector('b')!.textContent, stat.classList.contains('long')])).toEqual([['412 W', false], ['Niet aangesloten', true]]);
  await s.report('shore', 'ac_input_source', 'Net');
  expect(s.all('.stat.long')).toHaveLength(0);
  await s.report('sun', 'measure_power', -12_345);
  expect(s.all('.stat.long')).toHaveLength(0);
});

test('an own hero whose value is a text', async () => {
  const own: HeroSpec = { kind: 'own', deviceIds: ['shore'], primary: { deviceId: 'shore', capabilityId: 'ac_input_source' }, timeToGo: null, stats: [], name: 'Stroom' };
  const s = await setup({ hero: own }, [...home(), shore('Niet aangesloten')]);
  expect([s.text('.number'), s.all('.number.long').length]).toEqual([['Niet aangesloten'], 1]);
  await s.report('shore', 'ac_input_source', 'Net');
  expect(s.all('.number.long')).toHaveLength(0);
});

test('a garage door that opens or shuts keeps its size', async () => {
  const door = { deviceId: guards.garage.id, capabilityId: 'garagedoor_closed' };
  const s = await setup({ hero: { kind: 'own', deviceIds: [door.deviceId], primary: door, timeToGo: null, stats: [{ role: 'value', ref: door }], name: null, line: null } }, [...home(), guards.garage]);
  for (const [shut, word] of [[true, 'Dicht'], [false, 'Open']] as const) {
    await s.report(door.deviceId, door.capabilityId, shut);
    expect([s.text('.number.long'), s.text('.stat.long')]).toEqual([[word], [`${word} Garage`]]);
  }
});

const OWN: HeroSpec = { kind: 'own', deviceIds: ['accu'], primary: BATTERY, timeToGo: null, stats: [], name: 'Boordaccu', line: { deviceId: 'accu', capabilityId: 'time_to_go' } };

test('the name and the line of an own hero are filled in, as on its dashboard', async () => {
  const s = await setup({ hero: { ...OWN, nameText: { text: 'Accu, tuin {out}', slots: { out: { deviceId: 'yard' } } }, lineText: { text: '{value} · {line}' } }, hub: emptyWallHub() });
  expect([s.text('.title'), s.text('.line')]).toEqual([['Accu, tuin 8,2 °C'], ['78% · Nog ongeveer 14 uur']]);
  await s.report('yard', 'measure_temperature', 7);
  await s.report('accu', 'battery_soc', 60);
  expect([s.text('.title'), s.text('.line')]).toEqual([['Accu, tuin 7 °C'], ['60% · Nog ongeveer 14 uur']]);
});

test('a text of the hero tells the same time as the clock above it', async () => {
  const s = await setup({ hero: { ...OWN, lineText: { text: 'Stand van {time}' } } });
  expect([s.text('.clock'), s.text('.line')]).toEqual([['20:41'], ['Stand van 20:41']]);
  s.element.now = new Date(2026, 10, 23, 20, 42);
  await settle(s.element);
  expect(s.text('.line')).toEqual(['Stand van 20:42']);
});

test('a line of the hero that says nothing now is not there', async () => {
  const s = await setup({ hero: { ...OWN, nameText: { text: '{if value < 20}Leeg{end}' }, lineText: { text: '{if value < 20}Zuinig aan{end}' } } });
  expect([s.text('.title'), s.text('.line')]).toEqual([['Boordaccu'], []]);
});

test('the name and what is the matter are apart, with a dot between them for an alarm', async () => {
  const s = await setup();
  await s.report('leak', 'alarm_water', true);
  await s.report('tank', 'tank_level', 3);
  expect(s.all('.pill .cut').map((e) => e.textContent)).toEqual(['Badkamer', 'Schoon water']);
  expect(s.all('.pill .what').map((e) => e.textContent)).toEqual(['Wateralarm', 'bijna leeg · 3%']);
  expect(s.text('.pill')).toEqual(['Badkamer · Wateralarm', 'Schoon water bijna leeg · 3%']);
});

test('the colours of the night are its own, also with forced colours', async () => {
  const { MhRestScreen } = await import('../../../src/ui/screens/rest-screen');
  const css = MhRestScreen.styles.slice(1).map((s) => ('cssText' in s ? s.cssText : '')).join('\n');
  expect(css).toMatch(/\.screen\.night \{[^}]*forced-color-adjust: none/);
});

// ----- the weather -----

async function withWeather(props: Partial<MhRestScreen>, when: Date) {
  const { readWeather } = await import('../../../src/widgets/weather');
  const fake = fakeContext(home());
  const weather = readWeather({ when: when.toISOString(), iconId: 'clouds_light_night', state: 'x', temperature: 7.6, temperatureMax: 12.4, temperatureMin: 3, forecast: [], forecastHourly: [] });
  let active = 0;
  let listened = 0;
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, weather: { get: () => ({ value: weather, at: Date.now(), error: null }), refresh: () => {}, listen: (fn: (s: unknown) => void) => { active += 1; listened += 1; fn({ value: weather, at: Date.now(), error: null }); return () => { active -= 1; }; } } as never };
  const element = await mount<MhRestScreen>('mh-rest-screen', { ctx: fake.ctx, hero: HERO, battery: BATTERY, wall: { ...defaultWall(), on: true }, hub: { ...emptyWallHub(), inside: HUB.inside }, now: NOW, ...props });
  const text = (selector: string) => [...element.shadowRoot!.querySelectorAll<HTMLElement>(selector)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
  return { element, text, active: () => active, listened: () => listened };
}

test('by day the weather stands under the date: its icon, the temperature, the state and the highest of today', async () => {
  const s = await withWeather({}, new Date(2026, 10, 23, 20, 0));
  expect(s.text('.weather')).toEqual(['8° · half bewolkt · ↑ 12°']);
  expect(s.element.shadowRoot!.querySelector('.weather')!.getAttribute('part')).toBe('rest-weather');
  expect(s.element.shadowRoot!.querySelector('.weather mh-icon')!.getAttribute('name')).toBe('partly_cloudy_night');
  expect(s.active()).toBe(1);
  s.element.remove();
  expect(s.active()).toBe(0);
});

test('with an outside sensor the weather leaves out its own temperature; at night, or older than three hours, there is no weather', async () => {
  const outside = await withWeather({ hub: { ...emptyWallHub(), inside: HUB.inside, outside: HUB.outside } }, new Date(2026, 10, 23, 20, 0));
  expect(outside.text('.weather')).toEqual(['half bewolkt · ↑ 12°']);
  document.body.replaceChildren();
  const night = await withWeather({ night: true }, new Date(2026, 10, 23, 20, 0));
  expect(night.text('.weather')).toEqual([]);
  document.body.replaceChildren();
  const old = await withWeather({}, new Date(2026, 10, 23, 17, 40));
  expect(old.text('.weather')).toEqual([]);
});

test('the rest screen without weather is as it was', async () => {
  const s = await setup();
  expect(s.text('.weather')).toEqual([]);
});

test('the weather is a part own CSS reaches, as every other part of the rest screen', async () => {
  const { REST_PARTS } = await import('../../../src/ui/part-names');
  const s = await withWeather({}, new Date(2026, 10, 23, 20, 0));
  const listed = REST_PARTS.split(',').map((name) => name.trim());
  const used = [...s.element.shadowRoot!.querySelectorAll('[part]')].flatMap((element) => element.getAttribute('part')!.split(/\s+/));
  expect(used).toContain('rest-weather');
  expect(used.filter((name) => !listed.includes(name))).toEqual([]);
});

test('the same hub told anew does not listen to the weather anew', async () => {
  const s = await withWeather({}, new Date(2026, 10, 23, 20, 0));
  s.element.hub = { ...emptyWallHub(), inside: HUB.inside };
  await s.element.updateComplete;
  s.element.hub = { ...emptyWallHub(), inside: HUB.inside };
  await s.element.updateComplete;
  expect([s.listened(), s.active()]).toEqual([1, 1]);
});

// ----- how it is built -----

const LEAK = ['leak', 'alarm_water', true] as const;
const SAID = { text: 'Er staat iemand aan de voordeur.', at: NOW.getTime(), until: null };
const OWN_NAMED: HeroSpec = { ...OWN, stats: [{ role: 'value', ref: { deviceId: 'sun', capabilityId: 'measure_power' } }, { role: 'value', ref: { deviceId: 'yard', capabilityId: 'measure_temperature' } }], nameText: { text: 'Accu, tuin {out}', slots: { out: { deviceId: 'yard' } } } };
/** Every way the rest screen can stand there, by name: what it is given, and what the house reports then. */
const STANDS: readonly (readonly [name: string, props: Partial<MhRestScreen>, ...reports: (readonly [string, string, unknown])[]])[] = [
  ['by day', {}],
  ['with alarms and more', {}, LEAK, ['smoke', 'alarm_smoke', true], ['tank', 'tank_level', 2], ['remote', 'alarm_battery', true]],
  ['with a message', { message: SAID }, LEAK],
  ['with an own hero', { hero: OWN_NAMED }],
  ['with a hero in a colour of its own', { heroSeed: '#a6422a' }],
  ['without a hero', { hero: null }],
  ['with nothing but the clock', { hero: null, battery: null, hub: emptyWallHub() }],
  ['away from the hub', { away: true }],
  ['at night', { night: true }],
  ['at night, with alarms', { night: true }, LEAK, ['smoke', 'alarm_smoke', true]],
  ['at night, with a message', { night: true, message: SAID }],
];

test('without own CSS the rest screen is built as it always was', async () => {
  const lines: string[] = [];
  for (const [name, props, ...reports] of STANDS) {
    const s = await setup(props);
    for (const [deviceId, capabilityId, value] of reports) await s.report(deviceId, capabilityId, value);
    // the place against burning in and the colours are set on it, and are no part of how it is built
    for (const hero of s.all('.hero')) hero.removeAttribute('style');
    lines.push(`${name}: ${structure(s.element)}`);
    s.element.remove();
  }
  const { element } = await withWeather({}, new Date(2026, 10, 23, 20, 0));
  for (const hero of element.shadowRoot!.querySelectorAll('.hero')) hero.removeAttribute('style');
  lines.push(`with the weather: ${structure(element)}`);
  // the file beside this test holds what stands on every wall now: when it differs, the code changed that; do not write it anew
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/plain-rest.snap.txt');
});

test('without a photo frame, and with one that has nothing to show, it is built the same; at night with photos as well', async () => {
  const drawn = async (props: Partial<MhRestScreen>, reports: readonly (readonly [string, string, unknown])[], frame: MhRestScreen['frame']) => {
    const s = await setup({ ...props, frame, ctx: { ...fakeContext(home()).ctx } });
    s.element.ctx = { ...s.ctx, files: filesContext(fakeFiles([{ name: 'duin' }])) };
    for (const [deviceId, capabilityId, value] of reports) await s.report(deviceId, capabilityId, value);
    await settle(s.element);
    for (const hero of s.all('.hero')) hero.removeAttribute('style');
    const built = structure(s.element);
    s.element.remove();
    return built;
  };
  const album = (file: string): MhRestScreen['frame'] => ({ name: 'Zomer', photos: [{ file, upright: false }], seed: 'album-1', settings: defaultFrame(), pairs: true });
  for (const [name, props, ...reports] of STANDS) {
    const plain = await drawn(props, reports, null);
    expect([name, await drawn(props, reports, album('asset:gone'))]).toEqual([name, plain]);
    if (props.night) expect([name, await drawn(props, reports, album('asset:duin'))]).toEqual([name, plain]);
  }
});

// ----- what own CSS draws -----

/** What own CSS of version 2 frees; by itself the inside of the rest screen. */
const freeing = (places: Partial<FreePlaces> = { rest: true }) => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, ...places } });
/** The rest screen twice: as own CSS draws it, and as it always was. */
async function bothRests(props: Partial<MhRestScreen> = {}, reports: readonly (readonly [string, string, unknown])[] = [], devices = home()) {
  const [free, plain] = [await setup(props, devices), await setup(props, devices)];
  free.element.ctx = { ...free.ctx, box: freeing() };
  await settle(free.element);
  for (const { report } of [free, plain]) for (const one of reports) await report(...one);
  return { ...free, plain };
}
const partsOf = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const cssText = (): string => (customElements.get('mh-rest-screen') as unknown as { styles: { cssText?: string }[] }).styles.map((own) => own.cssText ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

test('a free rest screen: its backdrop under everything, its inside, and over that what needs attention', async () => {
  const s = await bothRests({}, [LEAK]);
  const screen = s.all('.screen')[0]!;
  expect([partsOf(screen), [...screen.children].map((child) => [child.className, partsOf(child)])]).toEqual([['rest'], [['outer', ['rest-backdrop', 'free']], ['picture', []]]]);
  const [first, ...rest] = s.all('.picture > *');
  expect([first!.className, partsOf(first!), first!.getAttribute('aria-hidden')]).toEqual(['outer', ['rest-inside', 'free'], 'true']);
  expect(rest.map((child) => child.className.trim())).toEqual(['top', 'attention', 'hero kept']);
  // straight in it, so that a grid on it is one of them
  expect([...first!.children].map((child) => [child.className, partsOf(child)])).toEqual([['clock', ['rest-clock', 'free']], ['date', ['rest-date', 'free']], ['temps', []], ['hero', []]]);
  expect([...first!.querySelectorAll('.stat')].map(partsOf)).toEqual([['rest-stat', 'free']]);
  // what is the matter is not in it, and neither is the camera
  expect(s.all('.pill').map((pill) => [pill.closest('.outer'), pill.parentElement!.className.trim()])).toEqual([[null, 'attention']]);
  expect(s.all('.screen ~ mh-wall-camera')).toHaveLength(1);
  // the shift against burning in goes round all of it but the backdrop, which would leave an edge bare
  expect(cssText()).toMatch(/\.picture \{[^}]*transform: translate\(/);
});

test('the weather is free as well', async () => {
  const s = await withWeather({}, new Date(2026, 10, 23, 20, 0));
  s.element.ctx = { ...s.element.ctx, box: freeing() };
  await settle(s.element);
  expect([...s.element.shadowRoot!.querySelectorAll('.outer .weather')].map(partsOf)).toEqual([['rest-weather', 'free']]);
});

test('own CSS that draws only the dashboard or a pop-up leaves the rest screen as it is', async () => {
  const s = await setup();
  const before = structure(s.element);
  s.element.ctx = { ...s.ctx, box: freeing({ tile: 'all', section: true, hero: true, page: true, popup: true }) };
  await settle(s.element);
  expect(structure(s.element)).toBe(before);
});

test('what own CSS draws is all that is new: the rest is built as the plain one, which keeps the place of everything', async () => {
  for (const [name, props, ...reports] of STANDS) {
    const { element, plain, all } = await bothRests(props, reports);
    expect(all('.outer').length, name).toBe(2);
    // the unseen hero has no wave to draw
    for (const kept of all('.kept')) kept.className = 'hero';
    for (const layer of all('.outer')) layer.remove();
    for (const front of all('.front')) front.replaceWith(...front.childNodes);
    all('.screen')[0]!.classList.remove('free');
    const built = structure(plain.element).replace(/(<svg [^>]*class="wave")[\s\S]*?<\/svg>/, '<svg aria-hidden="true" class="wave"></svg>');
    expect(structure(element), name).toBe(built);
    document.body.replaceChildren();
  }
});

test('the plain drawing under it cannot be seen, and gives its place to nothing own CSS does', () => {
  const css = cssText();
  expect(css).toMatch(/\.free > \.picture > :is\(\.top, \.kept, \.clock\) \{ visibility: hidden; \}/);
  // the inside is as large as the screen, with the same room at its edges
  expect(css).toMatch(/\.free:not\(\.night\) > \.picture \{ inset: 0; padding: /);
  expect(css).toMatch(/\.picture > \.outer \{ padding: inherit;/);
});

test('what needs attention, a message, and a hero that says a real state lie over all own CSS draws', () => {
  const css = cssText();
  expect(css).toMatch(/\.free > \.picture > :is\(\.attention, \.front, \.hero\) \{ z-index: var\(--layer-box-controls\); \}/);
  expect(css).toMatch(/\.screen\.free \{ isolation: isolate; \}/);
  expect(css).toMatch(/\.outer \{[^}]*z-index: var\(--layer-box-inside\) !important;[^}]*overflow: clip !important;[^}]*pointer-events: none !important/);
});

test('a hero that says whether something is locked stands in the layer of what needs attention, as it always was; the clock and the day stay free', async () => {
  const lock = { deviceId: guards.lock.id, capabilityId: 'locked' };
  const slots = { lock: { deviceId: guards.lock.id } };
  const { line: _line, ...bare } = OWN;
  for (const [partial, real] of [
    [{}, false], [{ primary: lock }, true], [{ line: lock }, true], [{ stats: [{ role: 'value', ref: lock }] }, true],
    [{ nameText: { text: 'Deur {lock}', slots } }, true], [{ lineText: { text: '{if lock.locked}Dicht{end}', slots } }, true],
  ] as [Partial<HeroSpec>, boolean][]) {
    const s = await bothRests({ hero: { ...bare, ...partial } }, [], [...home(), guards.lock]);
    const seen = s.all('.hero:not(.kept)');
    expect([seen.length, seen[0]!.parentElement!.className, s.all('.kept').length], JSON.stringify(partial)).toEqual([1, real ? 'picture' : 'outer', real ? 0 : 1]);
    if (real) {
      expect(seen[0]!.outerHTML.replace(/<!--.*?-->/g, '')).toBe(s.plain.all('.hero')[0]!.outerHTML.replace(/<!--.*?-->/g, ''));
      expect(seen[0]!.querySelector('[part~="free"]')).toBeNull();
    }
    expect([...s.all('.picture > .outer')[0]!.children].map((child) => child.className).slice(0, 3)).toEqual(['clock', 'date', 'temps']);
    document.body.replaceChildren();
  }
});

test('at night only the clock is free; alarms and a message lie over it', async () => {
  const s = await bothRests({ night: true });
  const inside = () => s.all('.picture > .outer');
  expect([s.all('.screen > .outer').map(partsOf), inside().map(partsOf)]).toEqual([[['rest-backdrop', 'night', 'free']], [['rest-inside', 'night', 'free']]]);
  expect([...inside()[0]!.children].map((child) => [child.className, partsOf(child), child.textContent])).toEqual([['clock', ['rest-clock', 'night', 'free'], '20:41']]);
  // with nothing under it the clock stands in the middle
  expect([s.all('.picture > *').map((child) => child.className.trim()), inside()[0]!.className.trim()]).toEqual([['outer', 'clock', 'front bare'], 'outer']);
  await s.report(...LEAK);
  expect([s.all('.picture > *').map((child) => child.className.trim()), s.all('.front > .faint').length]).toEqual([['outer above', 'clock', 'front'], 1]);
  await s.report('leak', 'alarm_water', false);
  s.element.message = SAID;
  await settle(s.element);
  expect(s.all('.front:not(.bare) > mh-wall-message[data-rest-through]')).toHaveLength(1);
  // an alarm at night has no colour under it of its own: over a picture it keeps the one its letters are made for
  expect(cssText()).toMatch(/\.free :is\(\.faint, \.pill\.more\) \{ background: var\(--_ground\);/);
});

test('at night the free clock stands as high as the plain one: over what is under it', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private readonly own: (typeof observers)[number];
    constructor(callback: ResizeObserverCallback) { observers.push(this.own = { callback, targets: new Set() }); }
    observe(target: Element) { this.own.targets.add(target); }
    disconnect() { this.own.targets.clear(); }
  });
  try {
    const { element, all } = await bothRests({ night: true }, [LEAK]);
    const tell = (target: Element, width: number, height: number) => { for (const { callback, targets } of observers) if (targets.has(target)) callback([{ target, contentRect: { width, height } } as unknown as ResizeObserverEntry], {} as ResizeObserver); };
    tell(all('.front')[0]!, 900, 64.5);
    expect(element.style.getPropertyValue('--_below')).toBe('64.5px');
    expect(cssText()).toMatch(/\.night \.outer\.above \{[^}]*grid-template-rows: auto var\(--_below, 0px\)/);
    // by day the wave that is seen says how wide it is, not the unseen one
    element.night = false;
    await settle(element);
    tell(all('.kept svg.wave')[0]!, 100, 44);
    tell(all('.outer svg.wave')[0]!, 640, 44);
    await settle(element);
    expect(all('.outer svg.wave')[0]!.getAttribute('viewBox')).toBe('0 0 640 44');
  } finally { vi.unstubAllGlobals(); }
});

test('a free rest screen is touched, heard and read out as the plain one', async () => {
  const s = await bothRests({}, [LEAK]);
  for (const night of [false, true]) {
    s.element.night = night;
    await settle(s.element);
    // one button, under all of it: whatever is touched, the window hears it
    expect(s.element.shadowRoot!.firstElementChild!.className).toBe('wake');
    expect(s.all('button, a, input, [tabindex]')).toHaveLength(1);
    const found = s.all('.screen *').filter((e) => e.localName !== 'mh-wall-message' && !e.querySelector('mh-wall-message') && !e.closest('[aria-hidden="true"]'));
    expect([night, found]).toEqual([night, []]);
    // a message that comes is read out, by what was there before it
    const region = () => s.element.shadowRoot!.querySelector('mh-wall-message')!.shadowRoot!.querySelector('[role="status"]')!;
    const before = region();
    s.element.message = SAID;
    await settle(s.element);
    expect([region() === before, region().textContent!.includes(SAID.text)]).toEqual([true, true]);
    // its touches are its own
    const paths: EventTarget[][] = [];
    s.element.addEventListener('pointerdown', (event) => paths.push(event.composedPath()), { once: true });
    region().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(paths[0]!.some((node) => node instanceof Element && node.hasAttribute('data-rest-through'))).toBe(true);
    s.element.message = null;
    await settle(s.element);
  }
});

test('a hero that own CSS draws keeps the colour of its own', async () => {
  const s = await bothRests({ heroSeed: '#a6422a', mode: 'dark' });
  expect(s.all('.outer .hero')[0]!.style.getPropertyValue('--c-primary')).toBe(colorTokens('#a6422a', 'dark', 0)['--c-primary']);
  s.element.heroSeed = null;
  await settle(s.element);
  expect(s.all('.outer .hero')[0]!.style.getPropertyValue('--c-primary')).toBe('');
});
