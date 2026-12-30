import { describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, DrawnPlan, Section, TileSpec } from '../../../src/dashboard/types';
import type { Capability, Device, HomeySnapshot } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { roomBoardId, ROOMS_ID } from '../../../src/layout/types';
import { fitOf, toScreen } from '../../../src/plan/geometry';
import type { PlanFloor, PlanOutline, PlanRoom, PlanSpot } from '../../../src/plan/types';
import { createSmartClock } from '../../../src/smart/clock';
import { limitView } from '../../../src/smart/limit-view';
import type { UiContext } from '../../../src/ui/app/context';
import { alarmMarks, drawsPlan, floorName, lookFor, PlanModel, shownFloor, type PointView } from '../../../src/ui/model/plan-view';
import { tileView } from '../../../src/ui/model/tile-view';
import { cap, device, snapshot } from '../../helpers/build';
import { covers, guards, heating, media, vacuums } from '../../helpers/devices';
import { fakeFiles, filesContext } from '../../helpers/files';
import { aFloor, aSpot } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

const flag = (id: string, value: boolean | null, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'boolean', value, ...partial });
const lamp = (id = 'lamp', values: { onoff?: boolean; dim?: number; warm?: number } = {}, partial: Partial<Device> = {}): Device => device({
  id, name: 'Plafond', deviceClass: 'light',
  caps: [flag('onoff', values.onoff ?? true, { setable: true }), cap('dim', { min: 0, max: 1, setable: true, value: values.dim ?? 0.03 }), ...(values.warm === undefined ? [] : [cap('light_temperature', { min: 0, max: 1, value: values.warm })])],
  ...partial,
});
const lampTile = (deviceId = 'lamp', partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec =>
  ({ kind: 'light', id: `t-${deviceId}`, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...partial }) as DeviceTileSpec;
const valueTile = (d: Device, capabilityId = d.capabilityOrder[0]!, partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec =>
  ({ kind: d.capabilities[capabilityId]?.type === 'number' ? 'sensor' : 'generic', id: `t-${d.id}`, deviceId: d.id, size: 'single', capabilityId, showCapabilityTitle: false, ...partial }) as DeviceTileSpec;
const houseTile = (kind: string, d: Device, partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec => ({ kind, id: `t-${d.id}`, deviceId: d.id, size: 'single', ...partial }) as DeviceTileSpec;

const AREA: PlanOutline = { x: 400, y: 100, w: 300, h: 200 };
const LIVING: PlanRoom = { id: 'r-1', name: 'Woonkamer', shape: { x: 400, y: 100, w: 300, h: 200 } };

/** A section with that plan: every tile in the living room, or where it is said. */
function planned(tiles: readonly TileSpec[], { spots = {}, floors = [aFloor('f-in', { rooms: [LIVING] })], gone = [], ...partial }: Partial<Pick<DrawnPlan, 'spots' | 'gone'> & Section> & { floors?: PlanFloor[] } = {}): Section {
  const places = Object.fromEntries(tiles.map((spec) => [spec.id, spots[spec.id] ?? [aSpot({ look: 'icon' })]]));
  return { id: 'own:plan', kind: 'own', titleKey: 'section.own', tiles: [...tiles], plan: { view: { floors }, spots: places, gone }, ...partial };
}

/** The points of these tiles on the first floor. */
const pointsOf = (tiles: readonly TileSpec[], ctx: UiContext, how: Parameters<typeof planned>[1] = {}, floor = 'f-in'): readonly PointView[] => new PlanModel().points(planned(tiles, how), floor, ctx);
function pointOf(spec: TileSpec, ctx: UiContext, spot: Partial<PlanSpot> = {}): PointView {
  const [found] = pointsOf([spec], ctx, { spots: { [spec.id]: [aSpot(spot)] } });
  return found!;
}
/** The point of one tile in a house with only its device. */
const one = (spec: DeviceTileSpec, d: Device, spot: Partial<PlanSpot> = {}): PointView => pointOf(spec, fakeContext([d]).ctx, spot);

describe('how something is shown to begin with', () => {
  const looks = (list: [TileSpec, Device | undefined][]): string[] => list.map(([spec, d]) => lookFor(spec, d));

  test('a lamp is a dot, also one that only goes on and off', () => {
    const plain = device({ id: 'plain', deviceClass: 'light', caps: [flag('onoff', true, { setable: true })] });
    const plug = device({ id: 'plug', deviceClass: 'socket', caps: [flag('onoff', true, { setable: true })] });
    const onOff = (d: Device): DeviceTileSpec => houseTile('switch', d, { onoffCapabilityId: 'onoff', detailCapabilityId: null } as Partial<DeviceTileSpec>);
    expect(looks([[lampTile(), lamp()], [onOff(plain), plain], [onOff(plug), plug]])).toEqual(['dot', 'dot', 'icon']);
  });

  test('what is measured is a value; what is only yes or no, and what has more to it, is its icon', () => {
    const measured = ['measure_temperature', 'measure_humidity', 'measure_battery', 'measure_power', 'meter_power'].map((id) => device({ caps: [cap(id, { value: 20 })] }));
    expect(looks(measured.map((d) => [valueTile(d), d]))).toEqual(measured.map(() => 'value'));
    const tank = device({ caps: [cap('measure_water', { value: 48 })] });
    const both = device({ caps: [cap('measure_temperature', { value: 22.4 }), cap('measure_humidity', { value: 33 })] });
    expect(looks([
      [houseTile('tank', tank, { levelCapabilityId: 'measure_water', volumeCapabilityId: null, capacityCapabilityId: null } as Partial<DeviceTileSpec>), tank],
      [houseTile('multi', both, { capabilityIds: ['measure_temperature', 'measure_humidity'] } as Partial<DeviceTileSpec>), both],
      [houseTile('climate', heating.ownMode), heating.ownMode],
    ])).toEqual(['value', 'value', 'value']);
    const contact = device({ caps: [flag('alarm_contact', false)] });
    expect(looks([
      [valueTile(contact), contact], [houseTile('media', media.full), media.full], [houseTile('cover', Object.values(covers)[0]!), Object.values(covers)[0]], [houseTile('guard', guards.lock), guards.lock],
      [{ kind: 'camera', id: 'c', deviceId: 'cam', size: 'wide' }, undefined], [{ kind: 'flow', id: 'f', flowId: 'f1', flowKind: 'flow', size: 'single' }, undefined],
    ])).toEqual(['icon', 'icon', 'icon', 'icon', 'icon', 'icon']);
  });

  test('of a device that is not there now the name of its value tells', () => {
    expect(looks([
      [{ kind: 'sensor', id: 's', deviceId: 'x', size: 'single', capabilityId: 'measure_temperature.outside', showCapabilityTitle: false }, undefined],
      [{ kind: 'generic', id: 's', deviceId: 'x', size: 'single', capabilityId: 'alarm_motion' }, undefined],
    ])).toEqual(['value', 'icon']);
  });
});

describe('the state of a point', () => {
  test('off, on, attention, away', () => {
    const flat = lamp('flat', { onoff: true });
    const withBattery = { ...flat, capabilityOrder: [...flat.capabilityOrder, 'measure_battery'], capabilities: { ...flat.capabilities, measure_battery: cap('measure_battery', { value: 6, units: '%' }) } };
    expect([one(lampTile(), lamp()), one(lampTile(), lamp('lamp', { onoff: false })), one(lampTile('flat'), withBattery), one(lampTile(), lamp('lamp', {}, { available: false }))].map(({ tone }) => tone))
      .toEqual(['on', 'off', 'warn', 'away']);
  });

  test('a limit that asks attention is attention, one that is an alarm is an alarm', () => {
    const air = device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', value: 1200, units: 'ppm' })] });
    const tone = (limits: DeviceTileSpec['limits']): string => {
      const { ctx, smart } = fakeContext([air]);
      const spec = valueTile(air, 'measure_co2', { limits });
      smart.watch({ tiles: [{ spec, sectionId: 'own:plan' }], sections: [] });
      return pointOf(spec, ctx).tone;
    };
    expect([tone({ measure_co2: { warn: { above: 1000 } } }), tone({ measure_co2: { alarm: { above: 1000 } } }), tone({ measure_co2: { warn: { above: 2000 } } })]).toEqual(['warn', 'alarm', 'off']);
  });

  test('without a connection it says what its tile says: what was known last', () => {
    const { ctx, state } = fakeContext([lamp()]);
    state.route = null;
    expect(pointOf(lampTile(), ctx, { look: 'dot' })).toMatchObject({ tone: 'on', glow: true });
  });

  test('a device that is gone is grey, by the name that was kept of it, on the places it had', () => {
    const { ctx } = fakeContext([]);
    const model = new PlanModel();
    const section = planned([], { gone: [
      { tileId: 't-old', ref: 'old', label: null, spots: [aSpot({ x: 10, look: 'value' }), aSpot({ x: 20, look: 'dot', size: 'large' })] },
      { tileId: 't-own', ref: 'other', label: 'Eigen naam', spots: [aSpot({ floor: 'f-up' })] },
      { tileId: 't-none', ref: 'nobody', label: null, spots: [aSpot({ x: 30, text: 'none' })] },
    ] });
    const points = model.points(section, 'f-in', { ...ctx, names: () => ({ old: 'Oude lamp', other: 'Iets' }) });
    expect(points.map(({ id, spec, tone, look, size, name, said }) => ({ id, spec, tone, look, size, name, said }))).toEqual([
      { id: 't-old@0', spec: null, tone: 'gone', look: 'icon', size: 'normal', name: 'Oude lamp', said: 'Oude lamp, niet meer op je Homey' },
      { id: 't-old@1', spec: null, tone: 'gone', look: 'dot', size: 'large', name: 'Oude lamp', said: 'Oude lamp, niet meer op je Homey' },
      { id: 't-none@0', spec: null, tone: 'gone', look: 'icon', size: 'normal', name: 'Apparaat verdwenen', said: 'Apparaat verdwenen, niet meer op je Homey' },
    ]);
    expect(points.map(({ under, light, glow, real, alarms, icon }) => ({ under, light, glow, real, alarms, icon }))[2]).toEqual({ under: { name: 'Apparaat verdwenen', value: null }, light: null, glow: false, real: null, alarms: [], icon: 'link_off' });
  });

  test('of a value that is gone the device is named when the value has no name', () => {
    const { ctx } = fakeContext([]);
    const section = planned([], { gone: [{ tileId: 't', ref: 'd1/measure_temperature', label: null, spots: [aSpot()] }] });
    const name = (names: Record<string, string>): string => new PlanModel().points(section, 'f-in', { ...ctx, names: () => names })[0]!.name;
    expect([name({ d1: 'Buiten', 'd1/measure_temperature': 'Temperatuur' }), name({ d1: 'Buiten' })]).toEqual(['Temperatuur', 'Buiten']);
  });
});

describe('the light of a lamp', () => {
  test('glows as it shines; at 0 percent it has its colour and no glow, and so has one that may not glow', () => {
    const [bright, none, quiet] = [one(lampTile(), lamp('lamp', { dim: 0.25, warm: 0.5 }), { look: 'dot' }), one(lampTile(), lamp('lamp', { dim: 0 }), { look: 'dot' }), one(lampTile(), lamp(), { look: 'dot', glow: false })];
    expect([bright.light, bright.glow]).toEqual([{ on: true, colour: { kind: 'white', warmth: 0.5 }, strength: 0.5 }, true]);
    expect([none.tone, none.light, none.glow]).toEqual(['on', { on: true, colour: { kind: 'white', warmth: 1 }, strength: 0 }, false]);
    expect([quiet.light?.on, quiet.glow]).toEqual([true, false]);
  });

  test('a lamp that only goes on and off shines at its strongest; something else that is on gives no light', () => {
    const plain = (deviceClass: string): Device => device({ id: 'plain', name: 'Luifel', deviceClass, caps: [flag('onoff', true, { setable: true })] });
    const spec = houseTile('switch', plain('light'), { onoffCapabilityId: 'onoff', detailCapabilityId: null } as Partial<DeviceTileSpec>);
    expect([one(spec, plain('light'), { look: 'dot' }), one(spec, plain('socket'), { look: 'dot' })].map(({ light, glow }) => [light?.strength ?? null, glow])).toEqual([[1, true], [null, false]]);
  });

  test('nothing is known of the light of a lamp that cannot be reached', () => {
    expect(one(lampTile(), lamp('lamp', {}, { available: false }), { look: 'dot' })).toMatchObject({ light: null, glow: false });
  });

  test('a lamp that is a line stays one, but not beside a shape that takes its colour: then it is a small dot without a glow', () => {
    const strip = { length: 220, turn: 90 } as const;
    expect(one(lampTile(), lamp(), { look: 'dot', strip })).toMatchObject({ strip, glow: true, area: null });
    expect(one(lampTile(), lamp(), { look: 'area', area: AREA, strip, size: 'large' })).toMatchObject({ look: 'dot', size: 'small', strip: null, glow: false, light: { on: true }, area: AREA });
  });

  test('at most thirty glow, the strongest', () => {
    const lamps = Array.from({ length: 33 }, (_, i) => lamp(`l${i}`, { dim: (i + 1) / 100 }));
    const tiles = lamps.map((d) => lampTile(d.id));
    const points = pointsOf(tiles, fakeContext(lamps).ctx, { spots: Object.fromEntries(tiles.map((spec, i) => [spec.id, [aSpot({ x: i * 20, look: 'dot' })]])) });
    expect(points.filter(({ glow }) => !glow).map(({ tileId }) => tileId)).toEqual(['t-l0', 't-l1', 't-l2']);
    expect(points.every(({ light }) => light?.on)).toBe(true);
  });
});

describe('a value', () => {
  const temperature = cap('measure_temperature', { title: 'Temperatuur', value: 22.43, units: '°C', decimals: 2 });
  const humidity = cap('measure_humidity', { title: 'Vocht', value: 33.2, units: '%' });

  test('has the letters of its tile, with the second one behind it', () => {
    const both = device({ id: 'air', name: 'Lucht', caps: [temperature, humidity, cap('measure_co2', { value: 600, units: 'ppm' })] });
    const multi = houseTile('multi', both, { capabilityIds: ['measure_temperature', 'measure_humidity', 'measure_co2'] } as Partial<DeviceTileSpec>);
    expect(one(multi, both, { look: 'value' }).value).toEqual({ text: '22,4 °C', more: '33%' });
    const single = valueTile(both, 'measure_temperature');
    expect(one(single, both, { look: 'value' }).value).toEqual({ text: tileView(single, both, t).value!.text + ' °C', more: '' });
    const tank = device({ id: 'tank', name: 'Schoon', caps: [cap('measure_water', { value: 48, units: '%', min: 0, max: 100 })] });
    expect(one(houseTile('tank', tank, { levelCapabilityId: 'measure_water', volumeCapabilityId: null, capacityCapabilityId: null } as Partial<DeviceTileSpec>), tank, { look: 'value' }).value).toEqual({ text: '48%', more: '' });
    // what goes away on a plan that lies on its side is all but the number
    expect(one(houseTile('climate', heating.ownMode), heating.ownMode, { look: 'value' }).value).toEqual({ text: '20,5°', more: 'naar 21°' });
  });

  test('is drawn in its pill only, and is there only when it is shown as a value', () => {
    const air = device({ id: 'air', name: 'Lucht', caps: [temperature] });
    const spec = valueTile(air);
    expect(one(spec, air, { look: 'value', text: 'both' })).toMatchObject({ value: { text: '22,4 °C' }, under: { name: 'Lucht', value: null } });
    expect(one(spec, air, { look: 'icon', text: 'both' })).toMatchObject({ value: null, under: { name: 'Lucht', value: '22,4 °C' } });
  });

  test('is a dash when nothing is known of it, and an icon when the tile has nothing to say', () => {
    const air = device({ id: 'air', caps: [{ ...temperature, value: null }] });
    expect(one(valueTile(air), air, { look: 'value' })).toMatchObject({ look: 'value', value: { text: '–', more: '' } });
    const scene = device({ id: 'scene', caps: [cap('button', { type: 'boolean', getable: false, setable: true })] });
    expect(pointOf({ kind: 'flow', id: 'f', flowId: 'f1', flowKind: 'flow', size: 'single' }, fakeContext([scene], {}, [{ id: 'f1', name: 'Avond', kind: 'flow', startable: true }]).ctx, { look: 'value' })).toMatchObject({ look: 'icon', value: null, name: 'Avond', tone: 'off', icon: 'play_arrow' });
  });

  test('of a device that cannot be reached is the last one, as on its tile; under a point it says that it cannot be', () => {
    const air = device({ id: 'air', name: 'Lucht', available: false, caps: [temperature] });
    expect(one(valueTile(air), air, { look: 'value', text: 'both' })).toMatchObject({ tone: 'away', look: 'value', value: { text: '22,4 °C', more: '' } });
    expect(one(valueTile(air), air, { look: 'icon', text: 'value' }).under).toEqual({ name: null, value: 'Niet bereikbaar' });
  });
});

test('what stands under a point', () => {
  const under = (text?: PlanSpot['text']): PointView['under'] => one(lampTile(), lamp('lamp', { dim: 0.4 }), { look: 'dot', ...(text ? { text } : {}) }).under;
  expect([under(), under('name'), under('value'), under('both'), under('none')]).toEqual([
    { name: 'Plafond', value: null }, { name: 'Plafond', value: null }, { name: null, value: 'Aan · 40%' }, { name: 'Plafond', value: 'Aan · 40%' }, { name: null, value: null },
  ]);
  expect(one(lampTile('lamp', { label: 'Boven de tafel' }), lamp())).toMatchObject({ name: 'Boven de tafel', size: 'normal' });
  expect(one(lampTile(), lamp(), { size: 'small' }).size).toBe('small');
});

test('its icon and its photo are those of the tile', () => {
  const { ctx } = fakeContext([lamp()]);
  const files = filesContext(fakeFiles([{ name: 'lamp' }, { name: 'red', noTile: true }]));
  const photo = (spec: Partial<DeviceTileSpec>): string | null => pointOf(lampTile('lamp', spec), { ...ctx, files }).photo;
  expect(files.find('asset:lamp', 'photo')!.address('small')).toEqual(expect.any(String));
  expect([photo({ photo: 'asset:lamp' }), photo({ photo: 'asset:red' }), photo({ photo: 'asset:not-there' }), photo({})]).toEqual([files.find('asset:lamp', 'photo')!.address('small'), null, null, null]);
  expect(pointOf(lampTile('lamp', { icon: 'chair' }), ctx).icon).toBe('chair');
  expect([one(lampTile(), lamp()).icon, one(lampTile(), lamp('lamp', {}, { available: false })).icon]).toEqual(['lightbulb', 'link_off']);
});

describe('a shape that takes the colour', () => {
  const contact = (value: boolean, partial: Partial<Device> = {}): Device => device({ id: 'contact', name: 'Raam', caps: [flag('alarm_contact', value)], ...partial });
  const plug = (on: boolean, partial: Partial<Device> = {}): Device => device({ id: 'plug', name: 'Pomp', deviceClass: 'socket', caps: [flag('onoff', on, { setable: true })], ...partial });
  const plugTile: DeviceTileSpec = houseTile('switch', plug(true), { onoffCapabilityId: 'onoff', detailCapabilityId: null } as Partial<DeviceTileSpec>);
  const filled = (spec: DeviceTileSpec, d: Device, spot: Partial<PlanSpot> = {}): PointView => one(spec, d, { look: 'area', area: AREA, ...spot });

  test('is there only for who chose it, and leaves a small point on its place that says what it always says', () => {
    expect([one(plugTile, plug(true)), one(plugTile, plug(true), { look: 'dot' })].map(({ area, fills }) => [area, fills])).toEqual([[null, false], [null, false]]);
    const [icon, area] = [one(plugTile, plug(true)), filled(plugTile, plug(true), { size: 'large' })];
    expect(area).toEqual({ ...icon, size: 'small', area: AREA, fills: true });
    // what is measured has the text below it for its value, and a lamp is a dot as it is without one
    expect(filled(houseTile('climate', heating.ownMode), heating.ownMode, { text: 'value' })).toMatchObject({ look: 'icon', value: null, under: { value: expect.any(String) } });
    expect(filled(lampTile(), lamp()).look).toBe('dot');
  });

  test('is filled for as long as it is on or open, and not when it cannot be reached', () => {
    expect([plug(true), plug(false), plug(true, { available: false })].map((d) => filled(plugTile, d).fills)).toEqual([true, false, false]);
    expect([true, false].map((value) => filled(valueTile(contact(value)), contact(value)).fills)).toEqual([true, false]);
  });

  test('of a tile with more values is filled when its contact is open, though the tile itself is as ever', () => {
    const many = (open: boolean): Device => device({ id: 'many', name: 'Schuur', caps: [cap('measure_temperature', { value: 8 }), flag('alarm_contact', open)] });
    const spec = houseTile('multi', many(true), { capabilityIds: ['measure_temperature', 'alarm_contact'] } as Partial<DeviceTileSpec>);
    expect([true, false].map((open) => { const { tone, fills } = filled(spec, many(open)); return [tone, fills]; })).toEqual([['off', true], ['off', false]]);
  });

  test('is not there for what is gone', () => {
    const { ctx } = fakeContext([]);
    const [gone] = new PlanModel().points(planned([], { gone: [{ tileId: 't', ref: 'x', label: null, spots: [aSpot({ look: 'area', area: AREA })] }] }), 'f-in', ctx);
    expect(gone).toMatchObject({ tone: 'gone', look: 'icon', area: null, fills: false });
  });
});

describe('a text of somebody\'s own', () => {
  const warm = device({ id: 'warm', name: 'Buiten', caps: [cap('measure_temperature', { value: 21.4, units: '°C' }), cap('measure_humidity', { value: 48, units: '%' })] });
  const label = { text: '{measure_temperature}, vocht {measure_humidity}' };

  test('goes with what was chosen from the list, which stays for when it cannot be filled in', () => {
    const point = one(valueTile(warm), warm, { text: 'name', label });
    expect(point).toMatchObject({ own: { value: label, place: 'plan' }, under: { name: 'Buiten', value: null } });
    expect(point.own!.own!(fakeContext([warm]).ctx)).toMatchObject({ spec: { deviceId: 'warm' }, device: { id: 'warm' }, view: { name: 'Buiten' } });
    expect(one(valueTile(warm), warm).own).toBeNull();
    // what is heard first is what the tile says
    expect(point.said).toBe(one(valueTile(warm), warm).said);
  });

  test('at a flow has no device to ask', () => {
    const flow: TileSpec = { kind: 'flow', id: 't-flow', flowId: 'f1', flowKind: 'flow', size: 'single' };
    const { ctx } = fakeContext([], {}, [{ id: 'f1', name: 'Welterusten', kind: 'flow', startable: true }]);
    const { own } = pointOf(flow, ctx, { label: { text: 'Om {time}' } });
    expect([own?.value, own?.own]).toEqual([{ text: 'Om {time}' }, undefined]);
  });

  test('is not there for what is gone: that is known by the last name there was of it', () => {
    const { ctx } = fakeContext([]);
    const said = { text: 'Op slot' };
    const [gone] = new PlanModel().points(planned([], { gone: [{ tileId: 't', ref: 'x', label: 'Voordeur', spots: [aSpot({ text: 'none', label: said })] }] }), 'f-in', ctx);
    for (const point of [gone!, pointOf(valueTile(warm, undefined, { label: 'Voordeur' }), ctx, { text: 'none', label: said })]) expect(point).toMatchObject({ tone: 'gone', own: null, under: { name: 'Voordeur', value: null } });
  });

  test('is another point only when somebody wrote another text', () => {
    const { ctx } = fakeContext([warm]);
    const model = new PlanModel();
    const make = (text: string) => model.points(planned([valueTile(warm)], { spots: { 't-warm': [aSpot({ label: { text } })] } }), 'f-in', ctx);
    const before = make('Een');
    expect([make('Een') === before, make('Twee') === before]).toEqual([true, false]);
  });
});

describe('movement', () => {
  const sensor = (id: string, value: boolean, partial: Partial<Device> = {}): Device => device({ id, name: id, caps: [flag('alarm_motion', value)], ...partial });

  test('pulses as long as it is there, in the first six by the order of reading', () => {
    const all = Array.from({ length: 8 }, (_, i) => sensor(`m${i}`, i !== 2));
    const tiles = all.map((d) => valueTile(d));
    // the last ones stand at the top
    const points = pointsOf(tiles, fakeContext(all).ctx, { spots: Object.fromEntries(tiles.map((spec, i) => [spec.id, [aSpot({ x: 100, y: 400 - i * 50 })]])) });
    expect(points.map(({ tileId, pulse }) => [tileId, pulse])).toEqual([['t-m7', true], ['t-m6', true], ['t-m5', true], ['t-m4', true], ['t-m3', true], ['t-m2', false], ['t-m1', true], ['t-m0', false]]);
  });

  test('of a sensor that cannot be reached does not, and neither does something else that is on', () => {
    expect([one(valueTile(sensor('m', true, { available: false })), sensor('m', true, { available: false })), one(lampTile(), lamp())].map(({ pulse }) => pulse)).toEqual([false, false]);
  });

  test('is what a camera sees too', () => {
    const seen = (value: boolean): boolean => { const d = device({ id: 'cam', deviceClass: 'camera', caps: [flag('alarm_motion', value)], images: [{ id: 'i', title: 'Beeld' } as never] }); return one(houseTile('camera', d, { size: 'wide' }), d).pulse; };
    expect([seen(true), seen(false)]).toEqual([true, false]);
  });
});

describe('alarms', () => {
  const smoke = device({ id: 'smoke', name: 'Rookmelder', caps: [flag('alarm_smoke', true, { title: 'Rook' })] });
  const door = { ...guards.lock, capabilityOrder: [...guards.lock.capabilityOrder, 'alarm_tamper'], capabilities: { ...guards.lock.capabilities, alarm_tamper: flag('alarm_tamper', true, { title: 'Sabotage' }) } };
  const freezer = device({ id: 'fr', name: 'Vriezer', caps: [cap('measure_temperature', { title: 'Temperatuur', value: -3, units: '°C' })] });
  const floors = [aFloor('f-in', { rooms: [LIVING] }), aFloor('f-up', { name: 'Boven' }), aFloor('f-roof', { name: 'Dak' })];

  test('a point is red for what its tile is red for, and each floor has the words of the header', () => {
    const { ctx, smart } = fakeContext([smoke, door, freezer, lamp()]);
    const tiles = [valueTile(smoke), houseTile('guard', door), valueTile(freezer, 'measure_temperature', { limits: { measure_temperature: { alarm: { above: -12 } } } }), lampTile()];
    smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:plan' })), sections: [] });
    const section = planned(tiles, { floors, spots: { 't-smoke': [aSpot({ x: 1 }), aSpot({ floor: 'f-up' })], 't-lock': [aSpot({ x: 2 }), aSpot({ x: 3 })], 't-fr': [aSpot({ floor: 'f-up' })], 't-lamp': [aSpot({ floor: 'f-roof' })] } });
    const model = new PlanModel();
    expect(model.points(section, 'f-in', ctx).map(({ id, tone, alarms }) => [id, tone, alarms])).toEqual([['t-smoke@0', 'alarm', ['smoke/alarm_smoke']], ['t-lock@0', 'alarm', ['lock/alarm_tamper']], ['t-lock@1', 'alarm', ['lock/alarm_tamper']]]);
    expect([...model.alarmsPerFloor(section, ctx)].map(([floor, chips]) => [floor, chips.map(({ id, text }) => [id, text])])).toEqual([
      ['f-in', [['smoke/alarm_smoke', 'Rookmelder · Rook'], ['lock/alarm_tamper', 'Voordeur · Sabotage']]],
      ['f-up', [['smoke/alarm_smoke', 'Rookmelder · Rook'], ['limit:fr/measure_temperature', 'Vriezer · boven -12 °C']]],
    ]);
  });

  test('the name and the alarm are there apart too, also when the name has the same sign in it', () => {
    const dotted = device({ id: 'smoke', name: 'Hal · boven', caps: [flag('alarm_smoke', true, { title: 'Rook' })] });
    const { ctx, smart } = fakeContext([dotted, freezer]);
    const tiles = [valueTile(dotted), valueTile(freezer, 'measure_temperature', { label: 'Diepvries', limits: { measure_temperature: { alarm: { above: -12 } } } })];
    smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:plan' })), sections: [] });
    expect(new PlanModel().alarmsPerFloor(planned(tiles), ctx).get('f-in')!.map(({ name, alarm }) => [name, alarm])).toEqual([['Hal · boven', 'Rook'], ['Diepvries', 'boven -12 °C']]);
  });

  test('each point has a mark for each of its alarms, where it is on the screen now', () => {
    const { ctx } = fakeContext([smoke, door, lamp()]);
    const tiles = [valueTile(smoke), houseTile('guard', door), lampTile()];
    const section = planned(tiles, { spots: { 't-smoke': [aSpot({ x: 100, y: 50 }), aSpot({ x: 200, y: 50 })], 't-lock': [aSpot({ x: 0, y: 200 })] } });
    const model = new PlanModel();
    const fit = fitOf({ w: 1000, h: 400 }, { w: 500, h: 400 }, false);
    const marks = alarmMarks(model.points(section, 'f-in', ctx), model.alarmsPerFloor(section, ctx).get('f-in')!, fit, { zoom: 2, dx: -10, dy: 0 });
    expect(marks.map(({ id, point, alarm, at }) => [id, point, alarm.text, at])).toEqual([
      ['t-smoke@0 smoke/alarm_smoke', 't-smoke@0', 'Rookmelder · Rook', toScreen([100, 50], fit, { zoom: 2, dx: -10, dy: 0 })],
      ['t-smoke@1 smoke/alarm_smoke', 't-smoke@1', 'Rookmelder · Rook', toScreen([200, 50], fit, { zoom: 2, dx: -10, dy: 0 })],
      ['t-lock@0 lock/alarm_tamper', 't-lock@0', 'Voordeur · Sabotage', toScreen([0, 200], fit, { zoom: 2, dx: -10, dy: 0 })],
    ]);
    expect(marks[0]!.at).toEqual({ x: 90, y: 50 });
  });

  test('a flat battery is none', () => {
    const flat = device({ id: 'flat', caps: [flag('alarm_contact', false), flag('alarm_battery', true)] });
    const { ctx } = fakeContext([flat]);
    expect([pointOf(valueTile(flat), ctx).alarms, new PlanModel().alarmsPerFloor(planned([valueTile(flat)]), ctx).size]).toEqual([[], 0]);
  });

  test('nor is one on a tile of its own: that asks attention, for no label is there to say why it is red', () => {
    const flat = (partial: Partial<Device> = {}): Device => device({ id: 'flat', name: 'Rookmelder', caps: [flag('alarm_battery', true, { title: 'Batterij-alarm' })], ...partial });
    const { ctx } = fakeContext([flat()]);
    const spec = valueTile(flat());
    expect(pointOf(spec, ctx)).toMatchObject({ tone: 'warn', alarms: [], said: 'Rookmelder, let op, Batterij bijna leeg, Woonkamer' });
    expect(new PlanModel().alarmsPerFloor(planned([spec]), ctx).size).toBe(0);
    // of the battery of a home nothing else says that it is almost flat
    expect(one(spec, flat({ deviceClass: 'battery' }))).toMatchObject({ tone: 'warn', alarms: [], said: 'Rookmelder, let op, Batterij bijna leeg, Woonkamer' });
    const [fine, away] = [device({ id: 'flat', name: 'Rookmelder', caps: [flag('alarm_battery', false)] }), flat({ available: false })];
    expect([one(spec, fine), one(spec, away)].map(({ tone, said }) => [tone, said])).toEqual([['off', 'Rookmelder, Batterij in orde, Woonkamer'], ['away', 'Rookmelder, Niet bereikbaar, Woonkamer']]);
  });

  test('a flat battery beside other values is told once too', () => {
    const d = device({ id: 'flat', name: 'Raam', caps: [flag('alarm_contact', true, { title: 'Contact' }), flag('alarm_battery', true, { title: 'Batterij' })] });
    const { said } = one({ kind: 'multi', id: 't', deviceId: 'flat', size: 'wide', capabilityIds: ['alarm_contact', 'alarm_battery'] }, d);
    expect(said.split('Batterij bijna leeg')).toHaveLength(2);
    expect(said).toContain('Open, let op, Batterij bijna leeg');
  });
});

describe('what is not there now', () => {
  const wet = (value: boolean): Device => device({ id: 'wet', name: 'Lekmelder', caps: [flag('alarm_water', value, { title: 'Water' })] });
  const onlyInAlarm = valueTile(wet(false), 'alarm_water', { show: [{ self: 'alarm' }] });

  test('a tile that is hidden by its own condition has no point, unless it is in alarm; whoever arranges sees all', () => {
    const ids = (value: boolean, all?: boolean): string[] => {
      const { ctx, smart } = fakeContext([wet(value), lamp()]);
      smart.watch({ tiles: [{ spec: onlyInAlarm, sectionId: 'own:plan' }], sections: [] });
      return new PlanModel().points(planned([onlyInAlarm, lampTile()]), 'f-in', ctx, all).map(({ tileId }) => tileId);
    };
    expect([ids(false), ids(true), ids(false, true)]).toEqual([['t-lamp'], ['t-lamp', 't-wet'], ['t-lamp', 't-wet']]);
  });

  test('of a section that is not for this screen only what is in alarm is there', () => {
    const { ctx, store } = fakeContext([wet(true), lamp()]);
    const smart = createSmartClock({ store, t: () => t, screen: () => 'phone' });
    const tiles = [valueTile(wet(true)), lampTile()];
    smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:plan' })), sections: [{ id: 'own:plan', screens: ['wall'], tileIds: tiles.map(({ id }) => id) }] });
    expect(pointsOf(tiles, { ...ctx, smart }).map(({ tileId }) => tileId)).toEqual(['t-wet']);
  });

  test('a tile without a place, a widget and a floor that is not there have no points', () => {
    const { ctx } = fakeContext([lamp()]);
    const clock: TileSpec = { kind: 'widget', id: 'w', size: 'wide', widget: 'clock', settings: {} };
    expect(pointsOf([clock], ctx)).toEqual([]);
    expect(new PlanModel().points(planned([lampTile()]), 'f-other', ctx)).toEqual([]);
    const section = planned([lampTile()]);
    expect(new PlanModel().points({ ...section, plan: { ...section.plan!, spots: {} } }, 'f-in', ctx)).toEqual([]);
    const { plan: _plan, ...plain } = section;
    expect([new PlanModel().points(plain, 'f-in', ctx), new PlanModel().rooms(plain, 'f-in', ctx), new PlanModel().ways(plain, 'f-in', ctx), new PlanModel().alarmsPerFloor(plain, ctx).size]).toEqual([[], [], [], 0]);
  });
});

describe('what a screen reader hears', () => {
  test('of a lamp what it is, how strong it is and in what room it stands', () => {
    expect(one(lampTile(), lamp()).said).toBe('Plafond, lamp, aan, 3 procent, Woonkamer');
    expect(one(lampTile(), lamp('lamp', { onoff: false })).said).toBe('Plafond, lamp, uit, Woonkamer');
    expect(one(lampTile(), lamp(), { x: 10 }).said).toBe('Plafond, lamp, aan, 3 procent');
    expect(pointOf(lampTile(), { ...fakeContext([lamp()]).ctx, t: createTranslate('en') }).said).toBe('Plafond, light, on, 3 per cent, Woonkamer');
  });

  test('of anything else what its tile says; attention, being away and a limit too', () => {
    const plug = (battery: number): Device => device({ id: 'plug', name: 'Pomp', deviceClass: 'socket', caps: [flag('onoff', true, { setable: true }), cap('measure_power', { value: 45, units: 'W' }), cap('measure_battery', { value: battery })] });
    const spec = houseTile('switch', plug(90), { onoffCapabilityId: 'onoff', detailCapabilityId: 'measure_power' } as Partial<DeviceTileSpec>);
    expect([one(spec, plug(90)).said, one(spec, plug(4)).said]).toEqual(['Pomp, Aan · 45 W, Woonkamer', 'Pomp, Aan · 45 W, let op, Batterij bijna leeg, Woonkamer']);
    expect(one(lampTile(), lamp('lamp', {}, { available: false })).said).toBe('Plafond, Niet bereikbaar, Woonkamer');
    const robot = Object.values(vacuums)[0]!;
    expect(one(houseTile('vacuum', robot), robot).said).toBe(`${tileView(houseTile('vacuum', robot), robot, t).ariaLabel}, Woonkamer`);

    const air = device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', value: 1200, units: 'ppm' })] });
    const limited = valueTile(air, 'measure_co2', { limits: { measure_co2: { warn: { above: 1000 } } } });
    const { ctx, smart } = fakeContext([air]);
    smart.watch({ tiles: [{ spec: limited, sectionId: 'own:plan' }], sections: [] });
    const tile = limitView(tileView(limited, air, t), limited, air, smart.tile(limited.id), t);
    expect(tile.ariaLabel).toContain('let op, CO₂');
    expect(pointOf(limited, ctx).said).toBe(`${tile.ariaLabel}, Woonkamer`);
  });

  test('a real state by the word of the dashboard, with what the tile says beside it', () => {
    const smoke = device({ id: 'smoke', name: 'Rookmelder', caps: [flag('alarm_smoke', false)] });
    expect(one(valueTile(smoke), smoke).said).toBe('Rookmelder, Geen rook, Woonkamer');
    const { ctx, busy } = fakeContext([guards.lock]);
    expect(pointOf(houseTile('guard', guards.lock), ctx).said).toBe('Voordeur, Op slot, Woonkamer');
    busy.set('lock', { capabilityId: 'locked', value: false });
    expect(pointOf(houseTile('guard', guards.lock), ctx).said).toBe('Voordeur, Ontgrendelt…, Woonkamer');
  });

  test('a tile on two floors says on which one; two places on one floor do not', () => {
    const floors = [aFloor('f-in', { rooms: [LIVING] }), aFloor('f-up', { name: 'Boven' })];
    const { ctx } = fakeContext([lamp()]);
    const said = (spots: PlanSpot[], floor: string): string[] => pointsOf([lampTile()], ctx, { floors, spots: { 't-lamp': spots } }, floor).map((point) => point.said);
    expect(said([aSpot(), aSpot({ floor: 'f-up' })], 'f-in')).toEqual(['Plafond, lamp, aan, 3 procent, Woonkamer, Binnen']);
    expect(said([aSpot(), aSpot({ floor: 'f-up' })], 'f-up')).toEqual(['Plafond, lamp, aan, 3 procent, Boven']);
    expect(said([aSpot(), aSpot({ x: 520 })], 'f-in')).toEqual(['Plafond, lamp, aan, 3 procent, Woonkamer', 'Plafond, lamp, aan, 3 procent, Woonkamer']);
  });
});

describe('rooms, stairs and doors', () => {
  const ZONES: HomeySnapshot['zones'] = { 'z-1': { id: 'z-1', name: 'Woonkamer', parentId: null } };
  const inZone = [lamp('l1', {}, { zoneId: 'z-1' }), lamp('l2', {}, { zoneId: 'z-1' }), lamp('l3', { onoff: false }, { zoneId: 'z-1' }), lamp('l4', {}, { zoneId: null })];
  function house(partial: Partial<UiContext> = {}): UiContext {
    const { ctx, store } = fakeContext([]);
    store.load(snapshot(inZone, { zones: ZONES }));
    const boards = [{ id: ROOMS_ID, name: 'Kamers', icon: 'home' }, { id: 'd-2', name: 'Boven', icon: 'home' }];
    return { ...ctx, widgets: { boards: () => boards, openBoard: vi.fn() }, popups: { name: (target) => ('boardId' in target && target.boardId === 'd-2' ? 'Boven' : null), open: vi.fn() }, ...partial };
  }
  const roomsOf = (rooms: Partial<PlanRoom>[], ctx = house(), tiles: TileSpec[] = []) =>
    new PlanModel().rooms(planned(tiles, { floors: [aFloor('f-in', { rooms: rooms.map((room, i) => ({ ...LIVING, id: `r-${i}`, ...room })) })] }), 'f-in', ctx);

  test('the name of a room opens its room when it has a zone, and does nothing otherwise', () => {
    expect(roomsOf([{ zone: 'z-1' }, {}, { zone: 'z-1', tap: { do: 'nothing' } }, { zone: 'z-1', tap: { do: 'room' } }]).map(({ tap }) => tap))
      .toEqual([{ do: 'board', boardId: roomBoardId('z-1') }, { do: 'nothing' }, { do: 'nothing' }, { do: 'board', boardId: roomBoardId('z-1') }]);
    expect(roomsOf([{ tap: { do: 'board', boardId: 'd-2' } }, { tap: { do: 'popup', boardId: 'd-2' } }]).map(({ tap }) => tap)).toEqual([{ do: 'board', boardId: 'd-2' }, { do: 'popup', target: { boardId: 'd-2' } }]);
  });

  test('a dashboard, a pop-up or a zone that is gone does nothing', () => {
    expect(roomsOf([{ zone: 'z-9' }, { tap: { do: 'board', boardId: 'd-9' } }, { tap: { do: 'popup', boardId: 'd-9' } }, { tap: { do: 'room' } }]).map(({ tap }) => tap.do)).toEqual(['nothing', 'nothing', 'nothing', 'nothing']);
    const { popups: _popups, widgets: _widgets, ...bare } = house();
    expect(roomsOf([{ zone: 'z-1' }, { tap: { do: 'popup', boardId: 'd-2' } }], bare).map(({ tap }) => tap.do)).toEqual(['nothing', 'nothing']);
  });

  test('it says how many lamps are on: those of its zone, or those that stand in it', () => {
    expect(roomsOf([{ zone: 'z-1' }, { zone: 'z-1', tap: { do: 'nothing' } }]).map(({ said }) => said)).toEqual(['Woonkamer, kamer, 2 lampen aan, openen', 'Woonkamer, kamer, 2 lampen aan']);
    const standing = (count: number): string => roomsOf([{}], house(), ['l1', 'l3', 'l4'].slice(0, count).map((id) => lampTile(id)))[0]!.said;
    expect([standing(0), standing(1), standing(2), standing(3)]).toEqual(['Woonkamer, kamer, geen lampen aan', 'Woonkamer, kamer, 1 lamp aan', 'Woonkamer, kamer, 1 lamp aan', 'Woonkamer, kamer, 2 lampen aan']);
  });

  test('it has its shape, its middle, and whether it is outside and its floor can be tapped', () => {
    const points = { points: [[0, 0], [100, 0], [100, 60], [0, 60]] } as PlanRoom['shape'];
    expect(roomsOf([{}, { shape: points, dash: true, floorTap: true, tap: { do: 'board', boardId: 'd-2' } }, { floorTap: true }]).map(({ x, y, shape, dash, floorTap }) => ({ x, y, shape, dash, floorTap }))).toEqual([
      { x: 550, y: 200, shape: LIVING.shape, dash: false, floorTap: false }, { x: 50, y: 30, shape: points, dash: true, floorTap: true },
      // a floor does what the name does: nothing
      { x: 550, y: 200, shape: LIVING.shape, dash: false, floorTap: false },
    ]);
  });

  test('stairs and a door that lead to a floor are a way there', () => {
    const floors = [
      aFloor('f-in', {
        items: [{ id: 'i-1', kind: 'stairs', x: 700, y: 20, w: 60, h: 120, turn: 0, to: 'f-up' }, { id: 'i-2', kind: 'stairs', x: 0, y: 0, w: 60, h: 120, turn: 0 }, { id: 'i-3', kind: 'stairs', x: 0, y: 0, w: 60, h: 120, turn: 0, to: 'f-gone' }, { id: 'i-4', kind: 'stairs', x: 0, y: 0, w: 60, h: 120, turn: 0, to: 'f-in' }],
        doors: [{ id: 'o-1', kind: 'door', x1: 300, y1: 100, x2: 300, y2: 160, hinge: 'start', side: 1, to: 'f-up' }, { id: 'o-2', kind: 'door', x1: 0, y1: 0, x2: 40, y2: 0, hinge: 'start', side: 1 }],
      }),
      aFloor('f-up', { name: 'Boven' }),
    ];
    expect(new PlanModel().ways(planned([], { floors }), 'f-in', house())).toEqual([
      { id: 'i-1', to: 'f-up', x: 730, y: 80, icon: 'stairs', name: 'Naar Boven', said: 'Naar Boven, verdieping' },
      { id: 'o-1', to: 'f-up', x: 300, y: 130, icon: 'door_front', name: 'Naar Boven', said: 'Naar Boven, verdieping' },
    ]);
  });

  test('a floor without a name is called by its place, also where a way leads to it', () => {
    const floors = [aFloor('f-in', { items: [{ id: 'i-1', kind: 'stairs', x: 700, y: 20, w: 60, h: 120, turn: 0, to: 'f-up' }] }), aFloor('f-up', { name: '' })];
    expect(floors.map((floor) => floorName({ floors }, floor, t))).toEqual([floors[0]!.name, 'Verdieping 2']);
    expect(new PlanModel().ways(planned([], { floors }), 'f-in', house())).toMatchObject([{ name: 'Naar Verdieping 2', said: 'Naar Verdieping 2, verdieping' }]);
    expect([shownFloor({ floors }, 'f-up'), shownFloor({ floors }, 'f-gone'), shownFloor({ floors }, ''), shownFloor(null, 'f-up')]).toEqual([floors[1], floors[0], floors[0], undefined]);
  });

  test('a door is open when its contact says so, and nobody knows without news', () => {
    const contact = (value: boolean | null, partial: Partial<Device> = {}): Device => device({ id: 'c', caps: [flag('alarm_contact', value)], ...partial });
    const open = (d: Device | null, own = { deviceId: 'c', capabilityId: 'alarm_contact' }): boolean | null =>
      new PlanModel().doorOpen({ id: 'o', kind: 'door', x1: 0, y1: 0, x2: 9, y2: 0, hinge: 'start', side: 1, contact: own }, fakeContext(d ? [d] : []).ctx);
    expect([open(contact(true)), open(contact(false)), open(contact(null)), open(contact(true, { available: false })), open(null), open(contact(true), { deviceId: 'c', capabilityId: 'toString' })]).toEqual([true, false, null, null, null, null]);
    expect(new PlanModel().doorOpen({ id: 'o', kind: 'window', x1: 0, y1: 0, x2: 9, y2: 0, hinge: 'start', side: 1 }, fakeContext([contact(true)]).ctx)).toBeNull();
  });
});

describe('what stays the same', () => {
  const patch = (context: ReturnType<typeof fakeContext>, deviceId: string, capabilityId: string, value: number | boolean): void => {
    context.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    context.flush();
  };

  test('when one device changes every other point is the same object, and the order is that of reading', () => {
    const context = fakeContext([lamp('l1'), lamp('l2'), lamp('l3')]);
    const section = planned(['l1', 'l2', 'l3'].map((id) => lampTile(id)), { spots: { 't-l1': [aSpot({ y: 300 })], 't-l2': [aSpot({ y: 100 })], 't-l3': [aSpot({ x: 20, y: 105 })] } });
    const model = new PlanModel();
    const before = model.points(section, 'f-in', context.ctx);
    expect(before.map(({ tileId }) => tileId)).toEqual(['t-l3', 't-l2', 't-l1']);
    expect(model.points(section, 'f-in', context.ctx)).toBe(before);
    patch(context, 'l2', 'dim', 0.5);
    const after = model.points(section, 'f-in', context.ctx);
    expect(after.map((point, i) => point === before[i])).toEqual([true, false, true]);
    expect(after[1]!.light!.strength).toBeCloseTo(Math.sqrt(0.5));
  });

  test('a change that is not to be seen gives the same point, and so does a section that was made anew', () => {
    const withPower = lamp('l1');
    const d = { ...withPower, capabilityOrder: [...withPower.capabilityOrder, 'measure_power'], capabilities: { ...withPower.capabilities, measure_power: cap('measure_power', { value: 4 }) } };
    const context = fakeContext([d]);
    const make = (): Section => planned([lampTile('l1')]);
    const model = new PlanModel();
    const before = model.points(make(), 'f-in', context.ctx);
    patch(context, 'l1', 'measure_power', 9);
    expect(model.points(make(), 'f-in', context.ctx)).toBe(before);
    expect([model.rooms(make(), 'f-in', context.ctx) === model.rooms(make(), 'f-in', context.ctx), model.ways(make(), 'f-in', context.ctx) === model.ways(make(), 'f-in', context.ctx)]).toEqual([true, true]);
  });

  test('another language, a room that is renamed and what a lock was told are seen at once', () => {
    const context = fakeContext([guards.lock]);
    const spec = houseTile('guard', guards.lock);
    const model = new PlanModel();
    const said = (ctx = context.ctx, name = 'Hal'): string => model.points(planned([spec], { floors: [aFloor('f-in', { rooms: [{ ...LIVING, name }] })] }), 'f-in', ctx)[0]!.said;
    expect(said()).toBe('Voordeur, Op slot, Hal');
    expect(said(context.ctx, 'Gang')).toBe('Voordeur, Op slot, Gang');
    context.busy.set('lock', { capabilityId: 'locked', value: false });
    expect(said()).toBe('Voordeur, Ontgrendelt…, Hal');
    expect(said({ ...context.ctx, t: createTranslate('en') })).toBe('Voordeur, Unlocking…, Hal');
  });

  test('each floor is remembered apart', () => {
    const context = fakeContext([lamp()]);
    const section = planned([lampTile()], { floors: [aFloor('f-in'), aFloor('f-up', { name: 'Boven' })], spots: { 't-lamp': [aSpot(), aSpot({ floor: 'f-up' })] } });
    const model = new PlanModel();
    const [inside, up] = [model.points(section, 'f-in', context.ctx), model.points(section, 'f-up', context.ctx)];
    expect([model.points(section, 'f-in', context.ctx) === inside, model.points(section, 'f-up', context.ctx) === up, up[0]!.id]).toEqual([true, true, 't-lamp@1']);
  });
});

test('a plan is drawn, but not in the safe look, as a list or while widths are chosen on a phone', () => {
  const { ctx } = fakeContext([]);
  const plan = planned([]);
  const { plan: _plan, ...plain } = plan;
  const how = { list: false, sizing: false };
  const safe: UiContext = { ...ctx, widgets: { boards: () => [], openBoard: vi.fn(), safe: () => true } };
  expect([drawsPlan(plan, ctx, how), drawsPlan(plain, ctx, how), drawsPlan(plan, safe, how), drawsPlan(plan, ctx, { ...how, list: true }), drawsPlan(plan, ctx, { ...how, sizing: true })]).toEqual([true, false, false, false, false]);
  // not for a shape that takes the colour of something either
  const coloured = planned([lampTile()], { spots: { 't-lamp': [aSpot({ look: 'area', area: AREA })] } });
  expect([drawsPlan(coloured, ctx, how), drawsPlan(coloured, safe, how)]).toEqual([true, false]);
});
