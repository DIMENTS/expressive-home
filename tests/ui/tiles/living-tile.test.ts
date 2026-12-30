// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { CapabilityValue, Device } from '../../../src/homey/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ShownDensity } from '../../../src/theme/types';
import type { UiContext } from '../../../src/ui/app/context';
import { ICONS } from '../../../src/ui/icons/icons';
import { livingStyles } from '../../../src/ui/icons/living/drawings';
import { livingNow, setLiving } from '../../../src/ui/icons/living/state';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import type { MhIcon } from '../../../src/ui/parts/icon';
import type { MhRestScreen } from '../../../src/ui/screens/rest-screen';
import '../../../src/ui/screens/rest-screen';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { defaultWall, emptyWallHub } from '../../../src/wall/settings';
import { readWeather } from '../../../src/widgets/weather';
import { cap, device } from '../../helpers/build';
import { appliances, cars, chargers, covers, fans, guards, media, vacuums } from '../../helpers/devices';
import { everyTile, type TileCase, type TileKind } from '../../helpers/every-tile';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { inFace } from '../../helpers/template-texts';
import { templatesOf } from '../../helpers/templates-context';
import { fakeContext } from '../../helpers/ui-context';

// The icons on a tile, in the weather and on the rest screen that move while what they stand for runs.

const NOW = new Date(2026, 5, 15, 12, 34);
beforeAll(async () => {
  setLiving(true);
  await vi.waitFor(() => { expect(livingNow()).not.toBeNull(); });
});
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); setLiving(true); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); setLiving(false); });

const of = (kind: TileKind, own: Device, extra: Record<string, unknown> = {}): TileCase => ({ kind, device: structuredClone(own), spec: { kind, id: `t-${own.id}`, deviceId: own.id, size: 'single', ...extra } as TileSpec });
const flag = (id: string, value: boolean): Device => device({ id: 'one', name: 'Achter', deviceClass: 'sensor', caps: [cap(id, { type: 'boolean', value })] });
const number = (id: string, value: number): Device => device({ id: 'one', name: 'Achter', deviceClass: 'sensor', caps: [cap(id, { value })] });
const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const LAMP = of('light', lamp, { onoffCapabilityId: 'onoff', dimCapabilityId: null });
const FAN = of('fan', fans.standing);
/** The same tile with an icon that somebody chose. */
const chosen = ({ spec, ...own }: TileCase, icon = 'mode_fan'): TileCase => ({ ...own, spec: { ...spec, icon } as TileSpec });
const says = ({ device: own, ...tile }: TileCase, id: string, value: CapabilityValue): TileCase => (
  { ...tile, device: { ...own!, capabilities: { ...own!.capabilities, [id]: { ...own!.capabilities[id]!, value } } } });

interface More { density?: ShownDensity; props?: Partial<TileElement>; ctx?: Partial<UiContext>; text?: string; others?: readonly Device[] }
async function drawn({ device: own, spec }: TileCase, { density = 'comfortable', props = {}, ctx = {}, text, others = [] }: More = {}) {
  const fake = fakeContext(own ? [own, ...others] : [], {}, [{ id: 'flow', name: 'Alles uit', kind: 'flow', startable: true }]);
  Object.assign(fake.ctx, ctx, text === undefined ? {} : { templates: templatesOf((id) => fake.store.getDevice(id), { tpl: text }, { kinds: { any: 'tpl' } }) });
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  await settled(tile);
  return { tile, ...fake, reports: async (capabilityId: string, value: CapabilityValue) => {
    fake.store.apply({ type: 'capability', deviceId: own!.id, capabilityId, value, at: null });
    fake.flush();
    await settled(tile);
  } };
}
const settled = async (within: Element): Promise<void> => {
  for (let i = 0; i < 3; i += 1) for (const own of [within, ...elements(within)]) await (own as Partial<TileElement>).updateComplete;
};
/** Everything in an element, also what stands in the shadow trees in it. */
const elements = (within: Element): Element[] => [...within.shadowRoot?.querySelectorAll('*') ?? []].flatMap((own) => [own, ...elements(own)]);
const moves = (icon: Element): boolean => icon.shadowRoot!.adoptedStyleSheets.includes(livingStyles.styleSheet!);
/** The icons in an element that move now. */
const moving = (within: Element): string[] => elements(within).filter((own): own is MhIcon => own.matches('mh-icon') && moves(own)).map(({ name }) => name);
const isFilled = (tile: Element): boolean => tile.shadowRoot!.querySelector<MhIcon>('.icon > mh-icon')!.filled;

describe('on a tile', () => {
  test.each([
    ['a fan', FAN, 'mode_fan'],
    ['a washing machine', of('appliance', appliances.washer), 'local_laundry_service'],
    ['a dishwasher', says(of('appliance', appliances.running), 'alarm_running', true), 'dishwasher'],
    ['a vacuum cleaner', says(of('vacuum', vacuums.full), 'vacuumcleaner_state', 'cleaning'), 'cleaning_services'],
    ['a lamp', LAMP, 'lightbulb'],
    ['a charge point', says(of('charger', chargers.full), 'evcharger_charging_state', 'plugged_in_charging'), 'ev_station'],
    ['a speaker', of('media', media.loudOnly), 'speaker'],
    ['a plug with an icon that somebody chose', chosen(of('switch', { ...lamp, deviceClass: 'socket' }, { onoffCapabilityId: 'onoff', detailCapabilityId: null })), 'mode_fan'],
  ] as const)('the icon of %s moves while that is on', async (_, own, icon) => {
    expect(moving((await drawn(own)).tile)).toEqual([icon]);
  });

  test('it stands still while its device is off, does not answer or says nothing, and moves again when it is on', async () => {
    const { tile, reports } = await drawn(FAN);
    await reports('onoff', false);
    expect(moving(tile)).toEqual([]);
    await reports('onoff', true);
    expect(moving(tile)).toEqual(['mode_fan']);
    const silent = device({ id: 'silent', name: 'Ventilator', deviceClass: 'fan', caps: [cap('onoff', { type: 'boolean', setable: true, value: null }), cap('fan_speed', { setable: true, min: 0, max: 1, value: null })] });
    expect(moving((await drawn(of('fan', silent))).tile)).toEqual([]);
    // a plug does not say whether what is on it runs, only that it is on
    expect([(await drawn(of('appliance', appliances.plug))).tile].map((plug) => [plug.getAttribute('state'), moving(plug)])).toEqual([['on', []]]);
    expect(moving((await drawn({ ...FAN, device: { ...FAN.device!, available: false } })).tile)).toEqual([]);
    expect(moving((await drawn({ ...FAN, device: null })).tile)).toEqual([]);
  });

  test('it stands still while the hub does not answer: what is on now is not known', async () => {
    const { tile, state } = await drawn(FAN);
    state.route = null;
    tile.ctx = { ...tile.ctx };
    await settled(tile);
    expect([tile.stale, moving(tile)]).toEqual([true, []]);
    state.route = 'local';
    tile.ctx = { ...tile.ctx };
    await settled(tile);
    expect(moving(tile)).toEqual(['mode_fan']);
  });

  test('in alarm and with attention it is the ordinary icon, filled', async () => {
    const smoke = cap('alarm_smoke', { type: 'boolean', value: false });
    const guarded: TileCase = { ...FAN, device: { ...FAN.device!, capabilities: { ...FAN.device!.capabilities, alarm_smoke: smoke }, capabilityOrder: [...FAN.device!.capabilityOrder, 'alarm_smoke'] } };
    const { tile, reports } = await drawn(guarded);
    expect(moving(tile)).toEqual(['mode_fan']);
    await reports('alarm_smoke', true);
    expect([tile.getAttribute('state'), moving(tile), isFilled(tile)]).toEqual(['danger', [], true]);
    await reports('alarm_smoke', false);
    expect(moving(tile)).toEqual(['mode_fan']);

    for (const [past, state] of [['warn', 'warn'], ['alarm', 'danger']] as const) {
      const smart = { ...tile.ctx.smart!, tile: () => ({ hidden: false, level: past, levels: { measure_temperature: past } }) } as unknown as NonNullable<UiContext['smart']>;
      const limited = { ...FAN, spec: { ...FAN.spec, limits: { measure_temperature: { [past]: { above: 20 } } } } as unknown as TileSpec };
      const over = (await drawn(limited, { ctx: { smart } })).tile;
      expect([over.getAttribute('state'), moving(over), isFilled(over)]).toEqual([state, [], true]);
    }
  });

  test('a battery that is almost empty asks for attention too, on the plain tile and on one with a template', async () => {
    const withBattery = (own: TileCase, id: string, value: CapabilityValue): TileCase => {
      const { capabilities, capabilityOrder } = own.device!;
      return { ...own, device: { ...own.device!, capabilities: { ...capabilities, [id]: cap(id, { type: typeof value === 'boolean' ? 'boolean' : 'number', value }) }, capabilityOrder: [...capabilityOrder, id] } };
    };
    for (const text of [undefined, inFace('<stack gap="s"><icon/><name/></stack>')]) {
      for (const [own, icon] of [[FAN, 'mode_fan'], [LAMP, 'lightbulb']] as const) {
        const { tile, reports } = await drawn(withBattery(own, 'alarm_battery', false), text === undefined ? {} : { text });
        expect([tile.hasAttribute('templated'), moving(tile)]).toEqual([text !== undefined, [icon]]);
        await reports('alarm_battery', true);
        expect([icon, tile.getAttribute('state'), moving(tile)]).toEqual([icon, 'on', []]);
        if (text === undefined) expect(isFilled(tile)).toBe(true);
      }
      expect(moving((await drawn(withBattery(FAN, 'measure_battery', 4), text === undefined ? {} : { text })).tile)).toEqual([]);
      expect(moving((await drawn(withBattery(FAN, 'measure_battery', 80), text === undefined ? {} : { text })).tile)).toEqual(['mode_fan']);
    }
  });

  test('what says a real state never has one, whichever icon somebody chose for it', async () => {
    const real: [string, TileCase][] = [
      ['a lock', of('guard', guards.lock)], ['an open lock', says(of('guard', guards.lock), 'locked', false)], ['an alarm', of('guard', guards.alarm)],
      ['a value of a lock', of('generic', { ...guards.lock, id: 'value' }, { capabilityId: 'locked' })],
      ['a switch of a lock', of('switch', { ...guards.lock, id: 'switch' }, { onoffCapabilityId: 'locked', detailCapabilityId: null })],
      ['a switch on a lock', of('switch', { ...lamp, id: 'motor', deviceClass: 'garagedoor' }, { onoffCapabilityId: 'onoff', detailCapabilityId: null })],
      ['a car that is open', says(of('car', cars.kia), 'evcharger_charging', true)],
      ['a detector of movement', of('generic', flag('alarm_motion', true), { capabilityId: 'alarm_motion' })], ['a door that is open', of('generic', flag('alarm_contact', true), { capabilityId: 'alarm_contact' })],
    ];
    for (const [what, own] of real) for (const density of ['comfortable', 'compact', 'phone'] as const) expect([what, moving((await drawn(chosen(own), { density })).tile)]).toEqual([what, []]);
  });

  test('a value is nothing that runs, nor is a cover that is open or somebody who is there', async () => {
    const values: [string, TileCase][] = [
      ['wind', of('sensor', number('measure_wind_strength', 21), { capabilityId: 'measure_wind_strength', showCapabilityTitle: false })],
      ['the air', of('sensor', number('measure_pm25', 8), { capabilityId: 'measure_pm25', showCapabilityTitle: false })],
      ['a chosen icon', chosen(of('sensor', number('measure_power', 800), { capabilityId: 'measure_power', showCapabilityTitle: false }))],
      ['a cover', chosen(of('cover', covers.awning), 'sunny')], ['somebody', chosen(of('generic', flag('presence', true), { capabilityId: 'presence' }))],
    ];
    for (const [what, own] of values) expect([what, moving((await drawn(own)).tile)]).toEqual([what, []]);
  });

  test('an icon out of the files of the house stands still', async () => {
    const files = filesContext(fakeFiles([{ name: 'kap', kind: 'icon' }]));
    const own = { ...FAN, spec: { ...FAN.spec, iconFile: { file: 'asset:kap' } } as TileSpec };
    const { tile } = await drawn(own, { ctx: { files } });
    expect(tile.shadowRoot!.querySelector<MhIcon>('.icon > mh-icon')!.file).not.toBeNull();
    expect(moving(tile)).toEqual([]);
  });

  test('where own CSS draws the tile only the icon that is seen moves, not the one that is drawn unseen for its size', async () => {
    const box = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' as const } };
    const { tile } = await drawn(FAN, { ctx: { box } });
    expect(tile.shadowRoot!.querySelectorAll('.icon > mh-icon').length).toBeGreaterThan(1);
    expect(elements(tile).filter((own) => own.matches('mh-icon') && moves(own)).map((icon) => icon.closest('.inside') !== null)).toEqual([true]);
  });

  test('in a template the icon of its device moves as on the plain tile, and any other stands still', async () => {
    const text = inFace('<stack gap="s"><icon/><icon name="sunny"/><chip icon="mode_fan">Aan</chip><name/></stack>');
    const { tile, reports } = await drawn(FAN, { text });
    expect([tile.hasAttribute('templated'), moving(tile)]).toEqual([true, ['mode_fan']]);
    await reports('onoff', false);
    expect(moving(tile)).toEqual([]);
    const lock = await drawn(chosen(says(of('guard', guards.lock), 'locked', false)), { text });
    expect([lock.tile.hasAttribute('templated'), moving(lock.tile)]).toEqual([true, []]);
  });

  test('in a template the icon of another device stands still, also when it is the same one', async () => {
    const before = '<slot name="buiten" label="Buiten"/>';
    const text = inFace('<stack gap="s"><icon/><row><icon of="buiten"/><icon of="buiten" name="lightbulb"/></row><name/></stack>', { before });
    const given = (deviceId: string): TileCase => ({ ...LAMP, spec: { ...LAMP.spec, template: { use: 'tpl', slots: { buiten: { deviceId } } } } as TileSpec });
    const turned = (value: boolean): Device => device({ id: 'other', name: 'Buitenlamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value })] });
    for (const other of [turned(false), turned(true), { ...turned(true), available: false }]) {
      const { tile } = await drawn(given('other'), { text, others: [other] });
      const icons = [...tile.shadowRoot!.querySelector('mh-template-face')!.shadowRoot!.querySelectorAll('mh-icon')];
      expect(icons.map((icon) => [icon.name, moves(icon)])).toEqual([['lightbulb', true], ['lightbulb', false], ['lightbulb', false]]);
    }
    // the place can be filled with the device of the tile itself
    expect(moving((await drawn(given('lamp'), { text: inFace('<icon of="buiten"/>', { before }) })).tile)).toEqual(['lightbulb']);
  });
});

test('as long as nobody chose it, forty tiles are built of exactly as much as they always were', async () => {
  const forty = [...everyTile(), ...everyTile()].slice(0, 40);
  setLiving(false);
  const tiles = await Promise.all(forty.map(async (own) => (await drawn(own)).tile));
  const icons = tiles.flatMap(elements).filter((own): own is MhIcon => own.matches('mh-icon'));
  expect(icons.length).toBeGreaterThan(40);
  for (const { name, shadowRoot, style } of icons) {
    const { outline, fill } = ICONS[name as keyof typeof ICONS];
    const box = document.createElement('div');
    box.innerHTML = `<span class="outline">${outline}</span><span class="fill">${fill}</span>`;
    expect([name, shadowRoot!.innerHTML.replace(/<!--.*?-->/g, ''), style.length]).toEqual([name, box.innerHTML, 0]);
  }
  expect(tiles.flatMap(moving)).toEqual([]);
  // with icons that move nothing is other but the inside of those
  const still = tiles.map(structure);
  setLiving(true);
  await Promise.all(tiles.map(settled));
  expect(tiles.flatMap(moving)).toContain('mode_fan');
  expect(tiles.map(structure)).toEqual(still);
});

describe('in the weather', () => {
  const at = (hour: number, days = 0): number => new Date(2026, 5, 15 + days, hour).getTime() / 1000;
  const weather = (iconId: string, when = NOW) => readWeather({
    when: when.toISOString(), iconId, state: 'x', temperature: 18, temperatureMax: 21, temperatureMin: 12, temperatureUnits: '°C',
    forecastHourly: [12, 13, 14, 15, 16, 17].map((hour) => ({ time: at(hour), iconId: 'clear_day', temperature: 18, temperatureMax: 18, temperatureMin: 17 })),
    forecast: [1, 2, 3, 4, 5].map((day) => ({ time: at(12, day), iconId: 'rain_heavy_day', temperature: 18, temperatureMax: 20, temperatureMin: 11 })),
  });
  const heard = (value: ReturnType<typeof weather>): Partial<UiContext> => {
    const state = { value, at: NOW.getTime(), error: null };
    return { widgets: { boards: () => [], openBoard: () => {}, weather: { get: () => state, refresh: () => {}, listen: (tell: (now: unknown) => void) => { tell(state); return () => {}; } } } as never };
  };
  const widget = (more: Record<string, unknown> = {}): TileCase => ({ kind: 'widget', device: null, spec: { kind: 'widget', id: 'w', size: 'wide', widget: 'weather', settings: {}, ...more } as unknown as TileSpec });

  test('the icon of now moves on a tile; the hours and days to come stand still, and so does weather that is old', async () => {
    const { tile } = await drawn(widget({ rows: 2 }), { ctx: heard(weather('clear_day')) });
    expect(elements(tile).filter((own) => own.matches('mh-icon')).length).toBeGreaterThan(4);
    expect(elements(tile).filter((own) => own.matches('mh-icon') && moves(own)).map((icon) => [(icon as MhIcon).name, icon.closest('.now') !== null])).toEqual([['sunny', true]]);
    expect(moving((await drawn(widget({ size: 'single' }), { density: 'compact', ctx: heard(weather('clear_day')) })).tile)).toEqual(['sunny']);
    expect(moving((await drawn(widget(), { ctx: heard(weather('clouds_heavy_day')) })).tile)).toEqual([]);
    const old = await drawn(widget(), { ctx: heard(weather('clear_day', new Date(2026, 5, 15, 7, 0))) });
    expect([old.tile.shadowRoot!.querySelector('.when-old') !== null, moving(old.tile)]).toEqual([true, []]);
  });

  test('by day it moves on the rest screen, once; not at night, nor while the hub does not answer', async () => {
    const rest = async (props: Partial<MhRestScreen> = {}, more: Partial<UiContext> = {}): Promise<string[]> => {
      const fake = fakeContext([]);
      Object.assign(fake.ctx, heard(weather('rain_heavy_day')), more);
      const screen = await mount<MhRestScreen>('mh-rest-screen', { ctx: fake.ctx, hero: null, battery: null, wall: { ...defaultWall(), on: true }, hub: emptyWallHub(), now: NOW, ...props });
      await settled(screen);
      const found = moving(screen);
      screen.remove();
      return found;
    };
    expect(await rest()).toEqual(['rainy']);
    expect(await rest({ night: true })).toEqual([]);
    expect(await rest({ away: true })).toEqual([]);
    // drawn a second time, unseen, where own CSS draws the picture
    expect(await rest({}, { box: { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, rest: true } } })).toEqual(['rainy']);
  });
});
