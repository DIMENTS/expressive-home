import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec, FlowTileSpec, TileSpec } from '../../src/dashboard/types';
import type { Device, Flow } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { formatValue, joinValue } from '../../src/i18n/format';
import { createTemplateScope, flowTile, type TemplateFacts } from '../../src/templates/scope';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { tileView, type TileView } from '../../src/ui/model/tile-view';
import { checkNames } from '../../src/value-text/errors';
import { fillText, isTrue, truthOf, valueOf } from '../../src/value-text/evaluate';
import { parseValueText, type Parsed } from '../../src/value-text/parse';
import { createScope, slotMain } from '../../src/value-text/scope';
import type { Slots } from '../../src/value-text/types';
import { cap, device, snapshot } from '../helpers/build';
import { appliances, cars, chargers, cookers, covers, fans, fridges, guards, heating, humidifiers, media, mowers, vacuums } from '../helpers/devices';
import { tileOf } from '../helpers/every-tile';

const NOW = new Date(2026, 10, 24, 19, 8);
const [nl, en] = [createTranslate('nl'), createTranslate('en')];
const KINDS = TEMPLATE_KINDS.filter((kind) => kind !== 'flow');
const solar = device({ id: 'solar', name: 'Zonnepanelen', caps: [cap('measure_power', { units: 'W', value: 1500 })] });
const meter = device({ id: 'meter', name: 'Meter', caps: [cap('measure_power', { units: 'W', value: 300 })] });

interface Given { t?: typeof nl; slots?: Slots; others?: Device[]; view?: Partial<TileView> }
/** What a template knows on a tile, with its device in a room. */
function facts(spec: TileSpec, own: Device | undefined, { t = nl, slots = {}, others = [], view = {} }: Given = {}): TemplateFacts {
  const devices = [...(own ? [{ ...own, zoneId: 'living' }] : []), solar, meter, ...others];
  const house = snapshot(devices, { zones: { living: { id: 'living', name: 'Woonkamer', parentId: null } } });
  return {
    spec, ...(own ? { device: devices[0]! } : {}), view: { ...tileView(spec as DeviceTileSpec, own, t), ...view }, slots, now: NOW, t, snapshot: house, getDevice: (id) => house.devices[id],
    net: { solar: { deviceId: 'solar', capabilityId: 'measure_power' }, consumption: { deviceId: 'meter', capabilityId: 'measure_power' } },
  };
}
const read = (text: string): Parsed & { ok: true } => { const parsed = parseValueText(text); if (!parsed.ok) throw new Error(`${text}: ${parsed.error.code}`); return parsed; };
const fill = (text: string, of: TemplateFacts): string => fillText(read(text), createTemplateScope(of));
const holds = (name: string, of: TemplateFacts): boolean | null => truthOf({ op: 'is', name, at: { from: 0, to: 0 } }, createTemplateScope(of));

describe('the tile itself', () => {
  test.each(KINDS)('%s says what its tile says, in both languages', (kind) => {
    for (const t of [nl, en]) {
      const { device: own, spec } = tileOf(kind);
      const of = facts(spec, own!, { t });
      const { view } = of;
      expect(fill('{name}|{room}', of)).toBe(`${own!.name}|Woonkamer`);
      expect(fill('{state}', of)).toBe(view.stateText);
      expect(fill('{level}', of)).toBe(view.level === null ? '–' : String(view.level));
      expect([holds('alarm', of), holds('warn', of), holds('unavailable', of)]).toEqual([view.state === 'danger', view.state === 'warn', false]);
      // what is on looks on, and what is neither on nor off is not said to be
      expect(holds('active', of) === true).toBe(view.state === 'on');
      if (view.state === 'off') expect(holds('active', of)).toBe(false);
      if (view.value) expect(fill('{value}', of)).toBe(joinValue(view.value));
    }
  });

  test('its value is the one its tile is about', () => {
    const value = (kind: (typeof KINDS)[number]) => { const { device: own, spec } = tileOf(kind); return fill('{value}', facts(spec, own!)); };
    expect(Object.fromEntries(KINDS.map((kind) => [kind, value(kind)]))).toMatchObject({
      light: '60%', switch: 'Uit', sensor: '11,4 °C', multi: '11,4 °C', tank: '64%', button: '–', generic: 'Zuinig',
    });
    // and for the kinds of the house the same as for a device that is asked for
    for (const kind of ['climate', 'cover', 'media', 'guard', 'fan', 'vacuum', 'appliance', 'charger', 'car', 'mower', 'fridge', 'cooking', 'humidity'] as const) {
      const { device: own, spec } = tileOf(kind);
      const of = facts(spec, own!);
      const asked = createScope({ ...of, place: 'note', slots: { x: { deviceId: own!.id } } });
      expect(fill('{value}', of), kind).toBe(fillText(read('{x}'), asked));
      expect(createTemplateScope(of).read('value')).toMatchObject({ kind: slotMain(own!, undefined, nl).kind });
    }
  });

  test('a lamp that is off says so, and still tells how bright it was', () => {
    const { device: lamp, spec } = tileOf('light');
    lamp!.capabilities.onoff!.value = false;
    const of = facts(spec, lamp!);
    expect(fill('{value}|{level}|{if active}aan{else}was {dim}{end}|{value:number}', of)).toBe('Uit|60|was 60%|0');
    expect([holds('value', of), holds('state', of)]).toEqual([false, false]);
    lamp!.capabilities.onoff!.value = null;
    expect(holds('active', facts(spec, lamp!))).toBeNull();
  });

  test('the name the owner gave it, and a device without a name', () => {
    const { device: lamp, spec } = tileOf('light', { label: 'Boven de tafel' });
    expect(fill('{name}', facts(spec, lamp!))).toBe('Boven de tafel');
    expect(fill('{name}', facts(tileOf('light').spec, { ...lamp!, name: ' ' }))).toBe(nl('tile.unnamed'));
  });

  test('past a limit it is still on, and an alarm is one', () => {
    const { device: lamp, spec } = tileOf('light');
    const past = facts(spec, lamp!, { view: { state: 'warn', limit: { level: 'warn', text: 'x', past: 'x' } } });
    expect([holds('warn', past), holds('active', past), holds('alarm', past)]).toEqual([true, true, false]);
    const smoke = device({ id: 'smoke', caps: [cap('alarm_smoke', { type: 'boolean', value: true })] });
    const alarm = facts({ kind: 'generic', id: 'a', size: 'single', deviceId: 'smoke', capabilityId: 'alarm_smoke' }, smoke);
    expect([holds('alarm', alarm), holds('active', alarm), holds('value', alarm)]).toEqual([true, true, true]);
    const calm = { ...smoke, capabilities: { alarm_smoke: { ...smoke.capabilities.alarm_smoke!, value: false } } };
    expect([holds('alarm', facts(alarm.spec, calm)), holds('active', facts(alarm.spec, calm))]).toEqual([false, false]);
  });

  test('a car that does not say how full it is does not tell of its lock instead', () => {
    const car = structuredClone(cars.tesla);
    car.capabilities.measure_battery!.value = null;
    const of = facts({ kind: 'car', id: 'c', size: 'single', deviceId: car.id }, car);
    expect(of.view.level).toBeNull();
    expect(fill('{value}', of)).toBe('–');
  });

  test('how long ago it changed, as of any other device', () => {
    const own = structuredClone(covers.closedOnly);
    own.capabilities.windowcoverings_closed!.lastUpdated = new Date(NOW.getTime() - 5 * 60_000).toISOString();
    const of = facts({ kind: 'cover', id: 'c', size: 'single', deviceId: own.id }, own);
    const asked = createScope({ ...of, place: 'note', slots: { x: { deviceId: own.id } } });
    expect(fill('{state:age}', of)).toBe(fillText(read('{x.state:age}'), asked));
    expect(fill('{state:age}', of)).toContain('5');
  });
});

describe('the values of its device', () => {
  test('each by its own name, also one with a dot', () => {
    const { device: weather, spec } = tileOf('multi');
    weather!.capabilities['measure_power.l1'] = cap('measure_power.l1', { units: 'W', value: 12 });
    weather!.capabilityOrder.push('measure_power.l1');
    const of = facts(spec, weather!);
    for (const id of weather!.capabilityOrder) {
      expect(createTemplateScope(of).read(id)).toEqual({ kind: 'cap', cap: weather!.capabilities[id] });
      expect(fill(`{${id}}`, of)).toBe(joinValue(formatValue(weather!.capabilities[id], 'tile', nl)));
    }
    expect(fill('{measure_humidity}', of)).toBe('61%');
  });

  test('one that only another device has is not there', () => {
    const { device: lamp, spec } = tileOf('light');
    const scope = createTemplateScope(facts(spec, lamp!));
    expect(['measure_temperature', 'measure_power.l1', 'greeting', 'count'].map((name) => scope.read(name).kind)).toEqual(['missing', 'missing', 'missing', 'missing']);
    expect(['constructor', 'toString', '__proto__'].map((name) => scope.read(name).kind)).not.toContain('cap');
  });
});

describe('the devices it was given', () => {
  const { device: weather } = tileOf('sensor');
  const { device: lamp, spec } = tileOf('light');
  const given = (slots: Slots, others: Device[] = [weather!]): TemplateFacts => facts(spec, lamp!, { slots, others });

  test('one that was filled in, with a value or without', () => {
    expect(fill('{buiten}|{buiten.measure_humidity}|{buiten.name}', given({ buiten: { deviceId: 'weather', capabilityId: 'measure_pressure' } }))).toMatch(/^[\d.]+ hPa\|61%\|Buiten$/);
    const main = given({ buiten: { deviceId: 'weather' } });
    expect(createTemplateScope(main).read('buiten')).toMatchObject(slotMain(weather!, undefined, nl));
    expect(createTemplateScope(main).read('buiten.dim').kind).toBe('missing');
  });

  test('one that is empty, gone or out of reach: a dash, and not there in a condition', () => {
    for (const of of [given({}), given({ buiten: { deviceId: 'weg' } }), given({ buiten: { deviceId: 'weather' } }, [{ ...weather!, available: false }])]) {
      expect(fill('{buiten}|{if buiten}ja{else}nee{end}|{buiten.measure_temperature}', of)).toBe('–|nee|–');
    }
  });

  test('a name that both have is of the device of the tile', () => {
    const of = given({ dim: { deviceId: 'weather' }, value: { deviceId: 'weather' } });
    expect(fill('{dim}|{value}', of)).toBe('60%|60%');
  });
});

describe('a flow', () => {
  const spec = tileOf('flow').spec as FlowTileSpec;
  const flow = { id: 'flow', name: 'Welterusten' } as Flow;

  test('its name and what it does; no values', () => {
    const at = (busy: boolean, t = nl): TemplateFacts => ({ ...facts(tileOf('light').spec, undefined, { t }), spec, view: flowTile(spec, flow, busy, t) });
    expect(fill('{name}|{state}|{value}|{if active}x{end}', at(false))).toBe('Welterusten|Starten|–|');
    expect(fill('{name}|{state}|{value}|{if active}x{end}', at(true))).toBe('Welterusten|Bezig|–|x');
    expect(fill('{state}', at(true, en))).toBe('Running');
    const scope = createTemplateScope(at(false));
    expect([scope.read('room').kind, scope.read('dim').kind, scope.read('unavailable')]).toEqual(['empty', 'missing', { kind: 'truth', value: false }]);
    expect(scope.names().filter(({ group }) => group === 'tile').map(({ name }) => name)).toEqual(['state', 'name', 'active']);
  });
});

test('out of reach nothing is known of a device but its name, its room and that', () => {
  for (const kind of KINDS) {
    const { device: own, spec } = tileOf(kind);
    const of = facts(spec, { ...own!, available: false }, { slots: { zelf: { deviceId: own!.id } } });
    const values = ['value', 'state', 'level', ...own!.capabilityOrder];
    expect(fill(values.map((name) => `{${name}}`).join(''), of), kind).toBe('–'.repeat(values.length));
    expect(fill('{name}|{room}', of)).toBe(`${own!.name}|Woonkamer`);
    expect([holds('unavailable', of), holds('active', of), holds('alarm', of), holds('warn', of), holds('state', of), holds('value', of)]).toEqual([true, null, null, null, null, null]);
  }
});

test('the clock and the net power of the house are the same as anywhere', () => {
  const { device: lamp, spec } = tileOf('light');
  const of = facts(spec, lamp!);
  const elsewhere = createScope({ ...of, place: 'note' });
  for (const name of ['time', 'date', 'day', 'net', 'hour', 'minute', 'weekday']) expect(createTemplateScope(of).read(name)).toEqual(elsewhere.read(name));
  expect(fill('{net}', of)).toBe('+1,2 kW');
  expect(createTemplateScope(of)).toMatchObject({ t: nl, now: NOW });
});

describe('what it knows by name', () => {
  test('first its own device, then those it was given, then the rest, each with what it is', () => {
    const { device: lamp, spec } = tileOf('light');
    const { device: weather } = tileOf('sensor');
    for (const t of [nl, en]) {
      const scope = createTemplateScope(facts(spec, lamp!, { t, slots: { buiten: { deviceId: 'weather' } }, others: [weather!] }));
      const names = scope.names();
      expect(names.map(({ group }) => group).filter((group, at, all) => group !== all[at - 1])).toEqual(['tile', 'slot', 'time', 'house', 'time']);
      expect(names.filter(({ group }) => group === 'tile').map(({ name }) => name)).toEqual(['value', 'state', 'level', 'name', 'room', 'active', 'alarm', 'warn', 'unavailable', 'onoff', 'dim']);
      expect(new Set(names.map(({ name }) => name)).size).toBe(names.length);
      for (const { name, about } of names) {
        expect(about, name).toMatch(/\S/);
        expect(about, name).not.toMatch(/^valueText/);
        expect(scope.read(name).kind, name).not.toBe('missing');
      }
    }
  });

  test('how far is only offered of what has it, and nothing that cannot be read', () => {
    const own = (kind: (typeof KINDS)[number]): string[] => { const { device: of, spec } = tileOf(kind); return createTemplateScope(facts(spec, of!)).names().map(({ name }) => name); };
    expect(KINDS.filter((kind) => own(kind).includes('level'))).toEqual(['light', 'tank', 'cover', 'media', 'fan', 'vacuum', 'appliance', 'car', 'mower', 'humidity']);
    expect(own('button')).not.toContain('button');
  });

  test('how far is offered of every device that tells it, and not of one like it that cannot', () => {
    const house = { climate: heating, cover: covers, media, guard: guards, fan: fans, vacuum: vacuums, appliance: appliances, charger: chargers, car: cars, mower: mowers, fridge: fridges, cooking: cookers, humidity: humidifiers };
    const offers = (kind: string, own: Device): boolean => createTemplateScope(facts({ kind, id: 'x', size: 'single', deviceId: own.id } as unknown as DeviceTileSpec, own)).names().some(({ name }) => name === 'level');
    for (const [kind, all] of Object.entries(house)) {
      for (const own of Object.values(all) as Device[]) {
        const { level } = tileView({ kind, id: 'x', size: 'single', deviceId: own.id } as unknown as DeviceTileSpec, own, nl);
        if (level !== null) expect(offers(kind, own), `${kind} ${own.name}`).toBe(true);
        expect(offers(kind, { ...own, available: false }), `${kind} ${own.name}`).toBe(offers(kind, own));
      }
    }
    expect([offers('appliance', appliances.plug), offers('appliance', appliances.washer), offers('cover', covers.tiltOnly), offers('cover', covers.noState)]).toEqual([false, true, false, true]);
    // a tank that only says how much there is in it tells it with how much there can be
    const tank = (...ids: string[]): Device => device({ id: 'tank', caps: ids.map((id) => cap(id, { value: 50 })) });
    const TANK = { kind: 'tank', id: 't', size: 'single', deviceId: 'tank', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity' } as DeviceTileSpec;
    const known = (own: Device): boolean => createTemplateScope(facts(TANK, own)).names().some(({ name }) => name === 'level');
    expect([known(tank('volume', 'capacity')), known(tank('volume'))]).toEqual([true, false]);
  });

  test('what is said of a name that is wrong is the same as in any text', () => {
    const { device: lamp, spec } = tileOf('light');
    const scope = createTemplateScope(facts(spec, lamp!));
    const text = '{dim} {onoff} {state} {measure_temperature}';
    expect(checkNames(read(text), scope, text, nl).map((problem) => problem.text)).toEqual(['measure_temperature heeft Leeslamp niet.']);
  });
});

test('what a condition compares with is in the unit of the hub', () => {
  const { device: lamp, spec } = tileOf('light');
  const scope = createTemplateScope(facts(spec, lamp!));
  expect([valueOf(scope.read('value')), valueOf(scope.read('level')), valueOf(scope.read('dim')), isTrue(scope.read('value'))]).toEqual([60, 60, 60, true]);
});
