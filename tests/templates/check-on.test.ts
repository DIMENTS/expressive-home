import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { t } from '../../src/i18n';
import { checkOn, readTemplate, type OnDevice } from '../../src/templates/check';
import type { TemplateProblem } from '../../src/templates/problems';
import { createTemplateScope } from '../../src/templates/scope';
import { TEMPLATE_KINDS } from '../../src/templates/types';
import { tileView } from '../../src/ui/model/tile-view';
import type { ScopeName } from '../../src/value-text/scope';
import type { Slots } from '../../src/value-text/types';
import { cap, device } from '../helpers/build';
import { appliances, cars, chargers, guards, heating } from '../helpers/devices';
import { tileOf, type TileKind } from '../helpers/every-tile';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

/** What a template can name on a device, and of the devices it was given. */
function names(own: Device, spec: DeviceTileSpec, slots: Slots = {}, given: Readonly<Record<string, Device | null>> = {}): readonly ScopeName[] {
  const devices = [own, ...Object.values(given)].flatMap((one) => one ?? []);
  return createTemplateScope({ spec, device: own, view: tileView(spec, own, t), slots, now: new Date(2026, 10, 24, 19, 8), t, snapshot: null, getDevice: (id) => devices.find((one) => one.id === id), net: null }).names();
}

interface Given { slots?: Slots; devices?: Readonly<Record<string, Device | null>>; before?: string; history?: OnDevice['history'] }
const whole = (own: Device, spec: Record<string, unknown>): DeviceTileSpec => ({ id: 'tile', size: 'single', deviceId: own.id, ...spec }) as unknown as DeviceTileSpec;
const on = (own: Device, spec: Record<string, unknown>, blocks: string, { slots = {}, devices = {}, before = '', history }: Given = {}): readonly TemplateProblem[] =>
  checkOn(readTemplate(inFace(blocks, { before })), {
    device: own, spec: whole(own, spec), slots, names: names(own, whole(own, spec), slots, devices), ...(history ? { history } : {}),
  });
const onKind = (kind: TileKind, blocks: string, given?: Given): readonly TemplateProblem[] => {
  const { device: own, spec } = tileOf(kind);
  return on(own!, spec as unknown as Record<string, unknown>, blocks, given);
};
const short = (problems: readonly TemplateProblem[]) => problems.map(({ code, with: about }) => (about ? [code, about] : [code]));

const contact = device({ id: 'contact', name: 'Raam', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: true }), cap('measure_battery', { value: 80, units: '%' })] });
const CONTACT = { kind: 'generic', capabilityId: 'alarm_contact' };
const lock = device({ id: 'lock', name: 'Voordeur', deviceClass: 'other', caps: [cap('locked', { type: 'boolean', setable: true, value: true }), cap('measure_battery', { value: 80, units: '%' })] });

describe('a value that the device does not have', () => {
  test('is said where it stands, with the one it is most like', () => {
    const text = '<template name="A" for="any">\n  <face size="small">\n    <value of="measure_temp" size="l"/>\n  </face>\n</template>';
    const { device: own, spec } = tileOf('sensor');
    const read = readTemplate(text);
    const [problem, ...rest] = checkOn(read, { device: own!, spec: spec as DeviceTileSpec, slots: {}, names: names(own!, spec as DeviceTileSpec) });
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({ code: 'notOnDevice', level: 'warning', line: 3, with: { word: 'measure_temp', device: 'Buiten', near: 'measure_temperature' }, fix: { text: 'measure_temperature', how: 'replace' } });
    expect(text.slice(problem!.at.from, problem!.at.to)).toBe('measure_temp');
    expect(problem!.fix!.at).toEqual(problem!.at);
    expect(short(onKind('sensor', '<value of="flauwekul"/>'))).toEqual([['notOnDevice', { word: 'flauwekul', device: 'Buiten' }]]);
    // it is no mistake in the template itself
    expect(read.template).not.toBeNull();
  });

  test.each(['value', 'chart', 'bar', 'ring', 'slider', 'dial', 'toggle', 'buttons', 'state', 'name'])('under a %s', (kind) => {
    expect(short(onKind('light', `<${kind} of="xyzzy"/>`))).toEqual([['notOnDevice', { word: 'xyzzy', device: 'Leeslamp' }]]);
  });

  test('in a condition and in a text, at its own place', () => {
    const blocks = '<icon when="dimm &gt; 5 and onoff"/><text>a &lt; b {measure_humidty}</text><chip>{if onof = true}aan{end}</chip>';
    const problems = onKind('light', blocks);
    expect(short(problems)).toEqual([
      ['notOnDevice', { word: 'dimm', device: 'Leeslamp', near: 'dim' }], ['notOnDevice', { word: 'measure_humidty', device: 'Leeslamp' }], ['notOnDevice', { word: 'onof', device: 'Leeslamp', near: 'onoff' }],
    ]);
    for (const { at, with: about } of problems) expect(inFace(blocks).slice(at.from, at.to)).toBe(about!.word);
  });

  test('a text that asks by itself whether it is there does not need it', () => {
    expect(onKind('light', '<text>{name}{if measure_power} {measure_power}{end}</text>')).toEqual([]);
    expect(onKind('light', '<text>{if not measure_power}?{else}{measure_power}{end}</text>')).toEqual([]);
    expect(short(onKind('light', '<text when="measure_power">{name}</text>'))).toEqual([['notOnDevice', { word: 'measure_power', device: 'Leeslamp' }]]);
  });

  test('is said once for a block, and for every block', () => {
    expect(short(onKind('light', '<value of="xyzzy" when="xyzzy"/><text>{xyzzy}{xyzzy}</text>'))).toHaveLength(2);
  });

  test('is known for every value it does have, also in an error', () => {
    expect(onKind('light', '<value of="dim"/><value of="level"/><value of="value"/><text>{state} {onoff} {time} {net}</text><name when="active"/>')).toEqual([]);
    // what is said of the device stays while something else is still to be made right
    expect(short(onKind('light', '<value of="dimm"/><name size="xxl"/>'))).toEqual([['notOnDevice', { word: 'dimm', device: 'Leeslamp', near: 'dim' }]]);
    expect(checkOn(readTemplate(''), { device: contact, spec: tileOf('light').spec as DeviceTileSpec, slots: {}, names: [] })).toEqual([]);
  });

  test('of a device that was asked for: what that has, and nothing as long as there is none', () => {
    const before = '<slot name="buiten" label="x"/>';
    const { device: weather } = tileOf('sensor');
    const given: Given = { before, slots: { buiten: { deviceId: 'weather' } }, devices: { buiten: weather } };
    const blocks = '<value of="buiten"/><value of="buiten.measure_temp"/><text>{buiten.measure_humidity} {buiten.dim}</text>';
    const problems = onKind('light', blocks, given);
    expect(short(problems)).toEqual([
      ['notOnDevice', { word: 'buiten.measure_temp', device: 'Buiten', near: 'buiten.measure_temperature' }], ['notOnDevice', { word: 'buiten.dim', device: 'Buiten' }],
    ]);
    expect(problems[0]!.fix!.text).toBe('buiten.measure_temperature');
    expect(onKind('light', blocks, { before })).toEqual([]);
    // and of one that is gone nobody knows what it had
    expect(onKind('light', blocks, { before, slots: { buiten: { deviceId: 'weg' } }, devices: { buiten: null } })).toEqual([]);
  });
});

describe('what cannot be set', () => {
  test('a value that can only be read, or is none to turn', () => {
    expect(short(onKind('sensor', '<dial of="measure_temperature"/>'))).toEqual([['notSettable', { word: 'measure_temperature', device: 'Buiten' }]]);
    expect(short(onKind('sensor', '<dial/><toggle/><buttons/>'))).toEqual([['notSettable', { word: 'measure_temperature', device: 'Buiten' }], ['notSettable', { word: 'value', device: 'Buiten' }], ['notSettable', { word: 'value', device: 'Buiten' }]]);
    expect(short(onKind('light', '<dial of="onoff"/><toggle of="dim"/><buttons of="dim"/>'))).toEqual([
      ['badOption', { prop: 'of', word: 'onoff', options: 'dim' }], ['badOption', { prop: 'of', word: 'dim', options: 'onoff' }], ['badOption', { prop: 'of', word: 'dim', options: 'onoff' }],
    ]);
    expect(onKind('light', '<dial of="onoff"/>')[0]!.level).toBe('warning');
  });

  test('a button that is pressed is no switch, and a number without an end is not turned', () => {
    expect(short(onKind('button', '<toggle of="button"/>'))).toEqual([['notSettable', { word: 'button', device: 'Gong' }]]);
    const pump = device({ id: 'pump', name: 'Pomp', caps: [cap('pump_speed', { setable: true, value: 1400 }), cap('pump_flow', { setable: true, value: 4, min: 0, max: 9 })] });
    expect(short(on(pump, { kind: 'generic', capabilityId: 'pump_speed' }, '<dial/><dial of="pump_flow"/>'))).toEqual([['notSettable', { word: 'pump_speed', device: 'Pomp' }]]);
  });

  test('a button has no value of its own', () => {
    for (const block of ['<value/>', '<text>{value}</text>']) expect(short(onKind('button', block)), block).toEqual([['notOnDevice', { word: 'value', device: 'Gong' }]]);
  });

  test('the word that is meant is one that goes there', () => {
    const near = device({ id: 'near', name: 'Lamp', caps: [cap('dim.a', { value: 1 }), cap('dim.b', { value: 1, setable: true })] });
    expect(short(on(near, { kind: 'generic', capabilityId: null }, '<dial of="dim.c"/>'))).toEqual([['notOnDevice', { word: 'dim.c', device: 'Lamp', near: 'dim.b' }]]);
  });

  test('a lock, a garage door, an alarm and what else asks first: buttons and nothing else', () => {
    for (const kind of ['slider', 'dial', 'toggle']) expect(short(on(lock, { kind: 'guard' }, `<${kind} of="locked"/>`)), kind).toEqual([['guarded', { word: 'locked' }]]);
    expect(short(on(chargers.full, { kind: 'charger' }, '<toggle/>'))).toMatchObject([['guarded', {}]]);
    expect(on(guards.alarm, { kind: 'guard' }, '<buttons/><buttons of="homealarm_state"/>')).toEqual([]);
    expect(on(lock, { kind: 'guard' }, '<buttons/>')).toEqual([]);
  });

  test('what asks first is not offered in place of another', () => {
    const both = device({ id: 'both', name: 'Poort', caps: [cap('locked', { type: 'boolean', setable: true, value: true }), cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, value: 1 })] });
    const spec = { kind: 'generic', capabilityId: 'onoff' };
    expect(short(on(both, spec, '<toggle of="dim"/>'))).toEqual([['badOption', { prop: 'of', word: 'dim', options: 'onoff' }]]);
    expect(short(on(both, spec, '<toggle of="lockd"/>'))).toEqual([['notOnDevice', { word: 'lockd', device: 'Poort' }]]);
    expect(short(on(both, spec, '<buttons of="lockd"/>'))).toEqual([['notOnDevice', { word: 'lockd', device: 'Poort', near: 'locked' }]]);
  });

  test('every kind of tile has by itself what there is to turn, to switch and to choose', () => {
    const without = (control: string) => TEMPLATE_KINDS.filter((kind) => kind !== 'flow' && onKind(kind, `<${control}/>`).length > 0);
    const fine = (control: string) => TEMPLATE_KINDS.filter((kind) => kind !== 'flow' && !without(control).includes(kind));
    expect(fine('dial')).toEqual(fine('slider'));
    expect(fine('dial')).toEqual(expect.arrayContaining(['light', 'climate', 'cover', 'media', 'fan', 'humidity']));
    expect(fine('toggle')).toEqual(expect.arrayContaining(['light', 'switch', 'fan', 'humidity']));
    expect(fine('buttons')).toEqual(expect.arrayContaining(['climate', 'cover', 'guard']));
    expect(fine('toggle')).not.toEqual(expect.arrayContaining(['guard']));
    for (const never of ['sensor', 'multi', 'tank', 'button']) for (const control of ['dial', 'toggle', 'buttons']) expect(without(control), `${control} ${never}`).toContain(never);
  });
});

describe('where the dashboard says how it really is', () => {
  const real = (problems: readonly TemplateProblem[]): string[] => problems.map(({ code }) => code);

  test('the state and the value of a contact are left to it, in whatever way they are read', () => {
    for (const block of ['<state/>', '<value/>', '<value of="alarm_contact"/>', '<text>{state}</text>', '<text>{value}</text>', '<chip>{alarm_contact}</chip>', '<text>{if active}open{else}dicht{end}</text>',
      '<text>{if alarm_contact = true}open{end}</text>', '<text when="active">Open</text>', '<chip when="alarm">Open</chip>', '<value of="state"/>']) {
      expect(real(on(contact, CONTACT, block)), block).toEqual(['realState']);
    }
    // how far it is, it does not even have
    expect(real(on(contact, CONTACT, '<text>{level}</text>')).sort()).toEqual(['notOnDevice', 'realState']);
  });

  test('all else stays: words, a picture, another value, and the same of another device', () => {
    const before = '<slot name="deur" label="x"/>';
    const given: Given = { before, slots: { deur: { deviceId: 'lock' } }, devices: { deur: lock } };
    for (const block of ['<name/>', '<icon when="active"/>', '<text>Raam</text>', '<text>{name} {measure_battery}</text>', '<value of="measure_battery"/>', '<bar of="measure_battery"/>', '<text>{deur.locked} {deur.state} {deur}</text>', '<state of="deur"/>', '<value of="deur"/>']) {
      expect(real(on(contact, CONTACT, block, given)), block).toEqual([]);
    }
    // the tile itself, asked for a second time, is no other device
    const itself: Given = { before, slots: { deur: { deviceId: 'contact' } }, devices: { deur: contact } };
    for (const block of ['<text>{deur}</text>', '<text>{deur.state}</text>', '<value of="deur.alarm_contact"/>', '<state of="deur"/>']) expect(real(on(contact, CONTACT, block, itself)), block).toEqual(['realState']);
    expect(real(on(contact, CONTACT, '<value of="deur.measure_battery"/><value of="deur"/>', { ...itself, slots: { deur: { deviceId: 'contact', capabilityId: 'measure_battery' } } }))).toEqual([]);
  });

  test('one that is asked for under the name of a value of the tile does not hide it', () => {
    const before = '<slot name="lock_mode" label="x"/>';
    const MODE = { kind: 'generic', capabilityId: 'lock_mode' };
    for (const given of [{ before }, { before, slots: { lock_mode: { deviceId: 'lock' } }, devices: { lock_mode: lock } }] satisfies Given[]) {
      for (const block of ['<value of="lock_mode"/>', '<text>{lock_mode}</text>', '<text>{if lock_mode = "always_unlocked"}Dicht{end}</text>', '<text when="lock_mode">Dicht</text>']) {
        expect(real(on(guards.lockMode, MODE, block, given)), block).toEqual(['realState']);
      }
      expect(real(on(guards.lockMode, MODE, '<name of="lock_mode"/><state of="lock_mode"/><icon of="lock_mode"/><text>{lock_mode.name}</text>', given))).toEqual([]);
    }
    // the state of a device is the same one whatever stands behind its name
    const itself: Given = { before: '<slot name="deur" label="x"/>', slots: { deur: { deviceId: 'contact' } }, devices: { deur: contact } };
    expect(real(on(contact, CONTACT, '<state of="deur.measure_battery"/>', itself))).toEqual(['realState']);
    // a number of the tile is looked over as its own
    const pump = device({ id: 'pump', name: 'Pomp', caps: [cap('flow_rate', { value: 4 })] });
    expect(short(on(pump, { kind: 'sensor', capabilityId: 'flow_rate' }, '<bar of="flow_rate"/>', { before: '<slot name="flow_rate" label="x"/>' }))).toEqual([['needs', { block: 'bar', prop: 'max' }]]);
  });

  test('a car that does not say how full it is, asked for on its own tile', () => {
    const empty = structuredClone(cars.tesla);
    empty.capabilities.measure_battery!.value = null;
    const given = (own: Device): Given => ({ before: '<slot name="ik" label="x"/>', slots: { ik: { deviceId: own.id } }, devices: { ik: own } });
    expect(real(on(empty, { kind: 'car' }, '<text>{ik}</text><value of="ik"/>', given(empty)))).toEqual(['realState', 'realState']);
    expect(real(on(cars.tesla, { kind: 'car' }, '<text>{ik}</text><value of="ik"/>', given(cars.tesla)))).toEqual([]);
  });

  test('the power of a charger and the charge of a car are no state', () => {
    expect(real(on(chargers.full, { kind: 'charger' }, '<value of="measure_power"/><chart/>'))).toEqual([]);
    expect(real(on(chargers.full, { kind: 'charger' }, '<value/><state/>'))).toEqual(['realState', 'realState']);
    expect(real(on(cars.tesla, { kind: 'car' }, '<value/><bar/><text>{value} {level}</text>'))).toEqual([]);
    expect(real(on(cars.tesla, { kind: 'car' }, '<state/><text>{if active}x{end}</text><text>{locked}</text>'))).toEqual(['realState', 'realState', 'realState']);
  });

  test('a garage door that tells it as a part of the way is not drawn as a bar', () => {
    const garage = device({ id: 'garage', name: 'Garage', deviceClass: 'garagedoor', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value: 0 })] });
    expect(real(on(garage, { kind: 'guard' }, '<bar of="windowcoverings_set"/><ring/><chart/>'))).toEqual(['realState', 'realState', 'realState']);
  });

  test('a lamp has none', () => {
    expect(onKind('light', '<state/><value/><text>{state} {if active}aan{end}</text>')).toEqual([]);
  });
});

describe('a chart, a bar and a ring', () => {
  test('a chart is of a number that is kept', () => {
    expect(onKind('sensor', '<chart/><chart of="measure_humidity"/>')).toEqual([]);
    expect(short(onKind('light', '<chart of="onoff"/>'))).toEqual([['noHistory', { word: 'onoff' }]]);
    expect(short(onKind('button', '<chart/>'))).toEqual([['noHistory', { word: 'value' }]]);
  });

  test('where it is known which are kept, only those', () => {
    const history = [{ deviceId: 'weather', capabilityId: 'measure_temperature' }];
    const given: Given = { history, before: '<slot name="buiten" label="x"/>', slots: { buiten: { deviceId: 'weather', capabilityId: 'measure_humidity' } }, devices: { buiten: tileOf('sensor').device } };
    expect(short(onKind('sensor', '<chart/><chart of="measure_humidity"/>', given))).toEqual([['noHistory', { word: 'measure_humidity' }]]);
    expect(short(onKind('light', '<chart/><chart of="buiten.measure_temperature"/><chart of="buiten"/><chart of="buiten.measure_pressure"/>', given))).toEqual([['noHistory', { word: 'dim' }], ['noHistory', { word: 'buiten' }], ['noHistory', { word: 'buiten.measure_pressure' }]]);
  });

  test('a bar and a ring are of a number', () => {
    expect(short(onKind('light', '<bar of="onoff"/>'))).toEqual([['badOption', { prop: 'of', word: 'onoff', options: 'dim' }]]);
    expect(short(onKind('button', '<ring/>'))).toEqual([['needs', { block: 'ring', prop: 'of' }]]);
    const without = TEMPLATE_KINDS.filter((kind) => kind !== 'flow' && onKind(kind, '<bar/>').some(({ code }) => code === 'needs'));
    expect(without).toEqual(['button', 'generic']);
    // of an alarm it would be how it really is
    expect(short(onKind('guard', '<bar/>'))).toEqual([['realState']]);
  });

  test('of a number without an end it has to be said where that is', () => {
    expect(short(onKind('sensor', '<bar of="value"/><ring of="measure_pressure" min="900"/>'))).toEqual([['needs', { block: 'bar', prop: 'max' }], ['needs', { block: 'ring', prop: 'max' }]]);
    // by itself it is how far the tile is, which not every tile can tell
    for (const kind of ['switch', 'sensor', 'multi', 'climate', 'charger', 'fridge', 'cooking'] as const) expect(short(onKind(kind, '<bar/>')), kind).toEqual([['notOnDevice', expect.objectContaining({ word: 'level' })]]);
    expect(onKind('sensor', '<bar min="-10" max="40"/><bar of="measure_humidity"/>')).toEqual([]);
    for (const kind of ['light', 'tank', 'cover', 'media', 'fan', 'vacuum', 'car', 'mower', 'humidity'] as const) expect(short(onKind(kind, '<bar/>')), kind).toEqual([]);
  });
});

test('how far it is, is said of the device itself and not of tiles like it', () => {
  const PLUG = { kind: 'appliance' };
  expect(short(on(appliances.plug, PLUG, '<bar/><ring/>'))).toEqual(Array(2).fill(['notOnDevice', expect.objectContaining({ word: 'level', device: 'Vaatwasser' })]));
  expect(on(appliances.plug, PLUG, '<bar max="3000"/>')).toEqual([]);
  expect(on(appliances.washer, PLUG, '<bar/><ring/>')).toEqual([]);
  // out of reach it is the same device
  expect(on({ ...appliances.washer, available: false }, PLUG, '<bar/>')).toEqual([]);
});

test('a lamp that can only be dimmed has a switch', () => {
  const bulb = device({ id: 'bol', name: 'Bol', deviceClass: 'light', caps: [cap('dim', { setable: true, value: 0.4, min: 0, max: 1 })] });
  expect(on(bulb, { kind: 'light', onoffCapabilityId: null, dimCapabilityId: 'dim' }, '<toggle/><toggle of="dim"/>')).toEqual([]);
});

test('a template that goes with its tile has nothing said of it', () => {
  const { device: own, spec } = tileOf('light');
  expect(checkOn(readTemplate(ROUND_DIMMER), { device: own!, spec: spec as DeviceTileSpec, slots: {}, names: names(own!, spec as DeviceTileSpec) })).toEqual([]);
  expect(on(heating.oddModes, { kind: 'climate' }, '<dial of="target_temperature"><stack><value of="measure_temperature"/><state/></stack></dial><buttons of="thermostat_mode"/>')).toEqual([]);
});

test('in the order of the text', () => {
  const problems = onKind('light', '<stack><value of="x1x1"/><row><text>{y2y2}</text></row></stack><dial of="z3z3"><icon when="q4q4"/></dial>');
  expect(problems.map(({ with: about }) => about!.word)).toEqual(['x1x1', 'y2y2', 'z3z3', 'q4q4']);
});
