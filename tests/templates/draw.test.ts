import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec, TileSpec } from '../../src/dashboard/types';
import type { CapabilityValue, Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { ALARM_ACTIVITY, ALARM_DANGER } from '../../src/recognition/table';
import { checkOn, readTemplate } from '../../src/templates/check';
import { drawFace, type DrawFacts, type DrawnBlock, type DrawnControl, type DrawnFace } from '../../src/templates/draw';
import { createPreparer } from '../../src/templates/prepare';
import { createTemplateScope, flowTile } from '../../src/templates/scope';
import { TEMPLATE_KINDS, type FaceSize, type PreparedTemplate } from '../../src/templates/types';
import { coverNames, coverText } from '../../src/ui/model/cover-view';
import { mediaNames } from '../../src/ui/model/media-view';
import { degrees, tileView } from '../../src/ui/model/tile-view';
import { coverOf, coverState } from '../../src/controls/cover';
import { mediaOf, mediaState } from '../../src/controls/media';
import type { Slots } from '../../src/value-text/types';
import { cap, device } from '../helpers/build';
import { busyFor } from '../helpers/busy-for';
import { appliances, cars, chargers, cookers, covers, fridges, guards, heating, humidifiers, media, mowers } from '../helpers/devices';
import { tileOf, TILE_KINDS, type TileKind } from '../helpers/every-tile';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

const [nl, en] = [createTranslate('nl'), createTranslate('en')];

function prepared(text: string): PreparedTemplate {
  const made = createPreparer().of({ id: 'tpl', rev: 1, text });
  if (!made) throw new Error(`${text}: ${JSON.stringify(readTemplate(text).problems.map(({ code, with: about }) => [code, about]))}`);
  return made;
}

type More = Partial<Omit<DrawFacts, 'spec' | 'device'>> & { size?: FaceSize; before?: string; others?: readonly Device[] };
const specOf = (own: Device, spec: Record<string, unknown>): DeviceTileSpec => ({ id: 'tile', size: 'single', deviceId: own.id, ...spec }) as unknown as DeviceTileSpec;

function face(own: Device, spec: Record<string, unknown>, text: string, { size = 'small', others = [], before: _before, ...more }: More = {}): DrawnFace {
  const of = specOf(own, spec);
  const drawn = drawFace(prepared(text), size, {
    spec: of, device: own, view: tileView(of, own, more.t ?? nl), slots: {}, now: new Date(2026, 10, 24, 19, 8), t: nl, snapshot: null, net: null,
    getDevice: (id) => [own, ...others].find((one) => one.id === id), canControl: true, editing: false, house: true, ...more,
  });
  if (!drawn) throw new Error('no face');
  return drawn;
}
const draw = (own: Device, spec: Record<string, unknown>, blocks: string, more: More = {}): DrawnFace => face(own, spec, inFace(blocks, more.before === undefined ? {} : { before: more.before }), more);
const onKind = (kind: TileKind, blocks: string, more: More = {}): DrawnFace => { const { device: own, spec } = tileOf(kind); return draw(own!, spec as unknown as Record<string, unknown>, blocks, more); };

const all = (blocks: readonly DrawnBlock[]): DrawnBlock[] => blocks.flatMap((block) => [block, ...all(block.children)]);
const kinds = ({ blocks }: DrawnFace): string[] => all(blocks).map(({ kind }) => kind);
/** Every word there is, with its unit behind it. */
const words = ({ blocks }: DrawnFace): string[] => all(blocks).flatMap(({ text, unit }) => (text === undefined ? [] : [`${text}${unit ?? ''}`]));
const why = ({ fell }: DrawnFace): string[] => fell.map((one) => one.why);
const only = (drawn: DrawnFace): DrawnBlock => { expect(drawn.blocks).toHaveLength(1); return drawn.blocks[0]!; };
const control = (drawn: DrawnFace): DrawnControl => { expect(drawn.controls).toHaveLength(1); return drawn.controls[0]!; };
const withValues = (own: Device, values: Readonly<Record<string, CapabilityValue>>): Device => {
  const copy = structuredClone(own);
  for (const [id, value] of Object.entries(values)) copy.capabilities[id]!.value = value;
  return copy;
};
const gone = (own: Device): Device => ({ ...structuredClone(own), available: false });
const flag = (id: string, value: boolean | null, setable = false) => cap(id, { type: 'boolean', value, setable, title: id });

const LIGHT = { kind: 'light', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
const lamp = tileOf('light').device!;
const weather = tileOf('sensor').device!;
const WARM = { kind: 'sensor', capabilityId: 'measure_temperature' };

describe('a lamp with a dial', () => {
  const dimmer = (own: Device, size: FaceSize, more: More = {}): DrawnFace => face(own, LIGHT, ROUND_DIMMER, { size, ...more });

  test('that is on', () => {
    const drawn = dimmer(lamp, 'wide');
    expect(kinds(drawn)).toEqual(['row', 'dial', 'icon', 'stack', 'text', 'name', 'text']);
    expect(words(drawn)).toEqual(['60%', 'Leeslamp', 'Aan']);
    expect(drawn).toMatchObject({ size: 'wide', said: '60%, Aan', fell: [] });
    expect(control(drawn)).toEqual({
      key: '0.0.0', kind: 'dial', deviceId: 'lamp', capabilityId: 'dim', label: 'Helderheid Leeslamp', valueText: '60%', fraction: 0.6, on: true,
      range: { min: 0, max: 1, step: null }, guarded: false, disabled: false, size: 'l',
    });
    expect(drawn.blocks[0]!.children[0]!.control).toBe(drawn.controls[0]);
    expect(drawn.blocks[0]!.children[0]!.children[0]).toMatchObject({ kind: 'icon', icon: 'lightbulb' });
  });

  test('that is off, with how bright it was', () => {
    const drawn = dimmer(withValues(lamp, { onoff: false, dim: 0.9 }), 'wide');
    expect(words(drawn)).toEqual(['Uit', 'Leeslamp', 'was 90%']);
    expect(control(drawn)).toMatchObject({ fraction: 0.9, on: false, valueText: '90%', disabled: false });
    expect(drawn.said).toBe('Uit, was 90%');
  });

  test('that cannot be reached: it is not said to be off, and nothing can be turned', () => {
    const drawn = dimmer(gone(lamp), 'wide');
    expect(words(drawn)).toEqual(['–', 'Leeslamp', '–']);
    expect(control(drawn)).toMatchObject({ disabled: true, valueText: '–' });
    expect(control(drawn)).not.toHaveProperty('fraction');
    expect(control(drawn)).not.toHaveProperty('on');
    expect(drawn.said).toBe('');
  });

  test('on a small tile its other face, on a tall one that of a smaller', () => {
    expect(kinds(dimmer(lamp, 'small'))).toEqual(['stack', 'row', 'dial', 'icon', 'text', 'name']);
    expect(kinds(dimmer(lamp, 'tall'))).toEqual(['stack', 'row', 'dial', 'icon', 'text', 'name']);
    expect(kinds(dimmer(lamp, 'large'))).toEqual(['row', 'dial', 'icon', 'stack', 'text', 'name', 'text']);
    const { device: own, spec } = tileOf('light');
    const facts: DrawFacts = { spec, device: own!, view: tileView(spec as DeviceTileSpec, own!, nl), slots: {}, now: new Date(), t: nl, snapshot: null, net: null, getDevice: () => undefined, canControl: true, editing: false, house: true };
    expect(drawFace(prepared(inFace('<name/>', { size: 'wide' })), 'small', facts)).toBeNull();
  });
});

describe('what each block gets', () => {
  test('its place in the tree, its names, and how it is drawn', () => {
    const drawn = draw(lamp, LIGHT, '<stack gap="m" align="center"><text size="xl" colour="primary" part="kop" lines="2">Hoi</text><spacer/></stack>');
    expect(only(drawn)).toEqual({
      key: '0.0', kind: 'stack', parts: ['block', 'block-stack'], align: 'center', role: 'auto', own: { gap: 'm' },
      children: [
        { key: '0.0.0', kind: 'text', parts: ['block', 'block-text', 'kop'], size: 'xl', role: 'primary', own: { lines: '2' }, text: 'Hoi', children: [] },
        { key: '0.0.1', kind: 'spacer', parts: ['block', 'block-spacer'], role: 'auto', own: {}, children: [] },
      ],
    });
  });

  test('the name, the state and the value as the tile shows them', () => {
    expect(words(draw(lamp, { ...LIGHT, label: 'Boven' }, '<name/><state/><value/>'))).toEqual(['Boven', 'Aan · 60%', '60%']);
    expect(only(draw(weather, WARM, '<value/>'))).toMatchObject({ text: '11,4', unit: '°C' });
    expect(only(draw(weather, WARM, '<value unit="none" places="0"/>'))).toMatchObject({ text: '11' });
    expect(only(draw(weather, WARM, '<value unit="none"/>'))).not.toHaveProperty('unit');
    expect(only(draw(weather, WARM, '<value places="2" unit="small"/>'))).toMatchObject({ text: '11,40', unit: '°C', own: { places: '2', unit: 'small' } });
    // what is off says so, however many decimals are asked for
    expect(words(draw(withValues(lamp, { onoff: false }), LIGHT, '<value/><value places="1"/>'))).toEqual(['Uit', 'Uit']);
    expect(draw(weather, WARM, '<value/>').said).toBe('11,4 °C');
  });

  test('text stays text, and one that comes to nothing is not there', () => {
    expect(words(draw({ ...lamp, name: '<b>Lamp</b>' }, LIGHT, '<name/><text>&lt;i&gt; {name}</text>'))).toEqual(['<b>Lamp</b>', '<i> <b>Lamp</b>']);
    const drawn = draw(withValues(lamp, { onoff: false }), LIGHT, '<text>{if active}Aan{end}</text><chip icon="bolt">{if active}Aan{end}</chip><chip icon="bolt"></chip>');
    expect(drawn.blocks).toHaveLength(1);
    expect(drawn.blocks[0]).toMatchObject({ kind: 'chip', icon: 'bolt', text: '' });
    expect(why(drawn)).toEqual(['when', 'when']);
  });

  test('an icon: one of the dashboard, one of the house, or that of its device', () => {
    expect(draw(lamp, LIGHT, '<icon/><icon name="bolt"/><icon src="asset:ster"/>').blocks).toMatchObject([
      { icon: 'lightbulb' }, { icon: 'bolt' }, { icon: 'lightbulb', asset: 'asset:ster' },
    ]);
    expect(draw(lamp, { ...LIGHT, icon: 'star' }, '<icon/>').blocks[0]!.icon).toBe(tileView(specOf(lamp, { ...LIGHT, icon: 'star' }), lamp, nl).icon);
    // of a device it was given, that of that one, as it is now
    const given: More = { before: '<slot name="deur" label="Deur"/>', slots: { deur: { deviceId: 'lock' } }, others: [withValues(guards.lock, { locked: false })] };
    expect(draw(lamp, LIGHT, '<icon of="deur"/>', given).blocks[0]!.icon).toBe('lock_open');
  });

  test('an icon says whether it is about the device of the tile: another one can have the same', () => {
    const before = '<slot name="buiten" label="Buiten"/>';
    const blocks = '<icon/><icon of="onoff"/><icon name="bolt"/><icon of="buiten"/><icon of="buiten" name="bolt"/>';
    const about = (deviceId: string): (true | undefined)[] => draw(lamp, LIGHT, blocks, { before, slots: { buiten: { deviceId } }, others: [{ ...lamp, id: 'other' }] }).blocks.map(({ ofTile }) => ofTile);
    expect(about('other')).toEqual([true, true, true, undefined, undefined]);
    expect(about('lamp')).toEqual([true, true, true, true, true]);
  });

  test('a photo has the icon of the device for when it is not there', () => {
    expect(only(draw(lamp, LIGHT, '<image src="asset:foto" fit="contain"/>'))).toMatchObject({ kind: 'image', asset: 'asset:foto', icon: 'lightbulb', own: { fit: 'contain' } });
  });

  test('a chart is of the number of the tile, or of another, with that number', () => {
    expect(only(draw(weather, WARM, '<chart fill="true"/>'))).toMatchObject({ chart: { deviceId: 'weather', capabilityId: 'measure_temperature', fill: true }, text: '11,4', unit: '°C' });
    expect(only(draw(weather, WARM, '<chart of="measure_humidity"/>'))).toMatchObject({ chart: { deviceId: 'weather', capabilityId: 'measure_humidity', fill: false } });
    const given: More = { before: '<slot name="buiten" label="x"/>', slots: { buiten: { deviceId: 'weather', capabilityId: 'measure_pressure' } }, others: [weather] };
    expect(draw(lamp, LIGHT, '<chart of="buiten"/><chart of="buiten.measure_humidity"/>', given).blocks.map(({ chart }) => chart?.capabilityId)).toEqual(['measure_pressure', 'measure_humidity']);
    expect(why(draw(lamp, LIGHT, '<chart of="onoff"/>'))).toEqual(['missing']);
    // what it says is said by the text beside it, a chart is only looked at
    expect(draw(weather, WARM, '<chart/>').said).toBe('');
  });
});

describe('what is only there sometimes', () => {
  test('a condition that holds; one that does not, or of which nobody knows, takes what is in the block with it', () => {
    const inside = (when: string): DrawnFace => draw(withValues(lamp, { dim: null }), LIGHT, `<stack when="${when}"><name/><text>{state}</text></stack><icon/>`);
    expect(kinds(inside('active'))).toEqual(['stack', 'name', 'text', 'icon']);
    expect(kinds(inside('not active'))).toEqual(['icon']);
    expect(kinds(inside('dim &gt; 5'))).toEqual(['icon']);
    expect(kinds(inside('not (dim &gt; 5)'))).toEqual(['icon']);
    expect(inside('dim &gt; 5').fell).toEqual([{ key: '0.0', why: 'when' }]);
  });

  test('a value the device does not have takes only its own block', () => {
    const drawn = draw(lamp, LIGHT, '<name/><value of="measure_power"/><text>{measure_power}</text><chip>{measure_humidity}</chip><bar of="measure_power"/><chart of="measure_power"/><dial of="volume_set"/><state/>');
    expect(kinds(drawn)).toEqual(['name', 'state']);
    expect(why(drawn)).toEqual(['missing', 'missing', 'missing', 'missing', 'missing', 'missing']);
    // a text that asks for it by itself says something else
    expect(words(draw(lamp, LIGHT, '<text>{if measure_power}{measure_power}{else}Geen meter{end}</text>'))).toEqual(['Geen meter']);
  });

  test('a device it was not given', () => {
    const before = '<slot name="buiten" label="Buiten" optional="true"/>';
    const blocks = '<text>{if buiten}{buiten.measure_temperature}{else}Alleen binnen{end}</text><value of="buiten"/><value of="buiten.measure_temperature"/><text>{buiten}</text><state of="buiten"/><name of="buiten"/><icon of="buiten"/><chart of="buiten.measure_temperature"/><bar of="buiten"/>';
    const empty = draw(lamp, LIGHT, blocks, { before });
    expect(words(empty)).toEqual(['Alleen binnen']);
    expect(why(empty)).toEqual(Array(8).fill('slot'));
    // of one that is gone just the same
    expect(why(draw(lamp, LIGHT, blocks, { before, slots: { buiten: { deviceId: 'weg' } } }))).toEqual(Array(8).fill('slot'));
    const slots: Slots = { buiten: { deviceId: 'weather', capabilityId: 'measure_temperature' } };
    expect(words(draw(lamp, LIGHT, '<text>{if buiten}{buiten}{end}</text><value of="buiten"/><name of="buiten"/>', { before, slots, others: [weather] }))).toEqual(['11,4 °C', '11,4°C', 'Buiten']);
    expect(why(draw(lamp, LIGHT, '<value of="buiten.dim"/>', { before, slots, others: [weather] }))).toEqual(['missing']);
    // one the template does not ask for does nothing
    expect(words(draw(lamp, LIGHT, '<name/>', { slots: { vreemd: { deviceId: 'weather' } }, others: [weather] }))).toEqual(['Leeslamp']);
  });

  test('of a device it was given that cannot be reached there is a dash', () => {
    const given: More = { before: '<slot name="buiten" label="x"/>', slots: { buiten: { deviceId: 'weather', capabilityId: 'measure_temperature' } }, others: [gone(weather)] };
    expect(words(draw(lamp, LIGHT, '<value of="buiten"/><text>{if buiten}{buiten}{else}weg{end}</text>', given))).toEqual(['–', 'weg']);
  });

  test('what holds others goes when all of them do', () => {
    const drawn = draw(lamp, LIGHT, '<stack><row><value of="measure_power"/><spacer/></row><text when="not active">x</text></stack><name/>');
    expect(kinds(drawn)).toEqual(['name']);
    expect(drawn.fell).toEqual([{ key: '0.0.0.0', why: 'missing' }, { key: '0.0.1', why: 'when' }]);
    // one that never held anything stays: it may be a line of the own CSS
    expect(kinds(draw(lamp, LIGHT, '<stack part="lijn"></stack><row><spacer/></row>'))).toEqual(['stack', 'row', 'spacer']);
    // and a ring without what was in the middle of it is still a ring
    expect(kinds(draw(lamp, LIGHT, '<ring><value of="measure_power"/></ring>'))).toEqual(['ring']);
  });

  test('nothing is guessed of a device that cannot be reached', () => {
    const drawn = draw(gone(lamp), LIGHT, '<text>{if active}Aan{else}Uit{end}</text><text>{if unavailable}Weg{else}Er{end}</text><text>{if dim < 50}laag{end}</text><text>Vast</text><text>{if hour > 12}middag{else}ochtend{end}</text><value/><state/><chip when="active">Aan</chip>');
    expect(words(drawn)).toEqual(['–', 'Weg', 'Vast', 'middag', '–', '–']);
    expect(drawn.said).toBe('Weg, Vast, middag');
  });
});

describe('where the dashboard says how it really is', () => {
  const one = (id: string, setable = false): Device => device({ id: 'own', name: 'Een', deviceClass: 'sensor', caps: [flag(id, true, setable), cap('measure_battery', { value: 80, units: '%' }), cap('measure_luminance', { value: 40, units: 'lx' })] });
  const loose = (id: string): Record<string, unknown> => ({ kind: 'generic', capabilityId: id });
  const REAL: readonly [string, Device, Record<string, unknown>, string][] = [
    ['a lock', guards.lock, { kind: 'guard' }, 'locked'],
    ['one that only tells', guards.readOnly, { kind: 'guard' }, 'locked'],
    ['a garage door', guards.garage, { kind: 'guard' }, 'garagedoor_closed'],
    ['an alarm', guards.alarm, { kind: 'guard' }, 'homealarm_state'],
    ['a loose lock', one('locked', true), loose('locked'), 'locked'],
    ['a loose lock that only tells', one('locked'), loose('locked'), 'locked'],
    ['the way it locks', guards.lockMode, loose('lock_mode'), 'lock_mode'],
    ['a loose garage door', guards.garage, loose('garagedoor_closed'), 'garagedoor_closed'],
    ['a loose alarm', guards.alarmAsSensor, loose('homealarm_state'), 'homealarm_state'],
    ...[...ALARM_DANGER, ...ALARM_ACTIVITY].map((id): [string, Device, Record<string, unknown>, string] => [id, one(id), loose(id), id]),
  ];

  test.each(REAL)('%s: nothing that reads it is drawn', (_name, own, spec, id) => {
    const blocks = ['<state/>', '<value/>', `<value of="${id}"/>`, '<value of="state"/>', '<state of="value"/>', '<text>{state}</text>', '<text>{value}</text>', `<text>Nu {${id}}</text>`, `<chip>{${id}}</chip>`,
      '<text>{if state}Veilig{else}Open{end}</text>', `<text>{if ${id}}Veilig{else}Open{end}</text>`, `<chip>{if not ${id}}Open{end}</chip>`, `<text when="${id}">Veilig</text>`, `<chip when="not ${id}">Open</chip>`,
      '<text when="active">Aan</text>', '<text>{if active}Aan{else}Uit{end}</text>', '<text>{if alarm}Alarm{else}Rustig{end}</text>', '<text>{level}</text>', '<text when="level &gt; 5">Vol</text>'];
    for (const block of blocks) {
      const drawn = draw(own, spec, `${block}<name/>`);
      expect(kinds(drawn), block).toEqual(['name']);
      expect(why(drawn), block).toEqual(['real-state']);
    }
    // neither when it cannot be reached
    expect(kinds(draw(gone(own), spec, '<state/><value/><text>{state}</text><name/>'))).toEqual(['name']);
  });

  test('a car with a lock, whose charge stays; the power of a charger stays as well', () => {
    const car = draw(cars.tesla, { kind: 'car' }, '<value/><text>{level} {measure_battery}</text><bar/><value of="measure_distance.range"/><state/><value of="locked"/><text>{if locked}dicht{end}</text><text>{if active}x{end}</text>');
    expect(words(car)).toEqual(['64%', '64 64%', '240km']);
    expect(kinds(car)).toEqual(['value', 'text', 'bar', 'value']);
    expect(why(car)).toEqual(Array(4).fill('real-state'));
    const charger = draw(chargers.full, { kind: 'charger' }, '<value of="measure_power"/><text>{measure_power}</text><chart/><value/><state/><text>{evcharger_charging}</text><text>{evcharger_charging_state}</text>');
    expect(words(charger)).toEqual(['11kW', '11 kW', '11kW']);
    expect(why(charger)).toEqual(Array(4).fill('real-state'));
  });

  test('a bar, a ring and a chart of it are left out too', () => {
    const garage = device({ id: 'garage', name: 'Garage', deviceClass: 'garagedoor', caps: [cap('windowcoverings_set', { setable: true, min: 0, max: 1, value: 0 })] });
    expect(why(draw(garage, { kind: 'guard' }, '<bar of="windowcoverings_set"/><ring/><chart/>'))).toEqual(['real-state', 'real-state', 'real-state']);
  });

  test('the same value of another device stays, but not when that is this one', () => {
    const before = '<slot name="deur" label="x"/>';
    const contact = one('alarm_contact');
    const blocks = '<text>{deur.locked}</text><value of="deur"/><state of="deur"/><text>{if deur.state}dicht{else}open{end}</text>';
    const other = draw(contact, loose('alarm_contact'), blocks, { before, slots: { deur: { deviceId: 'lock' } }, others: [guards.lock] });
    expect(other.fell).toEqual([]);
    expect(kinds(other)).toEqual(['text', 'value', 'state', 'text']);
    const itself = draw(guards.lock, { kind: 'guard' }, blocks, { before, slots: { deur: { deviceId: 'lock' } } });
    expect(why(itself)).toEqual(Array(4).fill('real-state'));
  });

  test('a device that is asked for under the name of a value of the tile does not take its place', () => {
    const before = '<slot name="lock_mode" label="x"/><slot name="evcharger_charging" label="y" optional="true"/>';
    const own = withValues(guards.lockMode, { lock_mode: 'always_unlocked' });
    const given: More = { before, slots: { lock_mode: { deviceId: 'lock' }, evcharger_charging: { deviceId: 'lock' } }, others: [guards.lock] };
    const reads = ['<value of="lock_mode"/>', '<text>{lock_mode}</text>', '<text>{if lock_mode = "always_unlocked"}Dicht{else}Open{end}</text>', '<chip when="lock_mode">Dicht</chip>'];
    for (const block of reads) {
      for (const more of [given, { before }]) expect(why(draw(own, loose('lock_mode'), `${block}<name/>`, more)), block).toEqual(['real-state']);
    }
    expect(why(draw(chargers.full, { kind: 'charger' }, '<value of="evcharger_charging"/><text>{evcharger_charging}</text>', given))).toEqual(['real-state', 'real-state']);
    // of the device that was given there is all that is said to be of that one
    const other = draw(own, loose('lock_mode'), '<name of="lock_mode"/><state of="lock_mode"/><icon of="lock_mode"/><value of="lock_mode.locked"/><text>{lock_mode.name}: {lock_mode.state}</text>', given);
    expect(other.fell).toEqual([]);
    expect(words(other)).toEqual(['Voordeur', 'Op slot', 'Ja', 'Voordeur: Op slot']);
    expect(why(draw(own, loose('lock_mode'), '<name of="lock_mode"/><state of="lock_mode"/><icon of="lock_mode"/><value of="lock_mode.locked"/>', { before }))).toEqual(Array(4).fill('slot'));
    // a number of the tile goes first in a bar and a chart as well, whether or not the device was given
    const dims = '<slot name="tank" label="x"/>';
    const barrel = device({ id: 'vat', name: 'Vat', caps: [cap('tank', { value: 30, min: 10, max: 50 })] });
    for (const slots of [{}, { tank: { deviceId: 'lamp' } }] as Slots[]) {
      const drawn = draw(barrel, { kind: 'sensor', capabilityId: 'tank' }, '<bar of="tank"/><chart of="tank"/><value of="tank"/>', { before: dims, slots, others: [lamp] });
      expect(drawn.fell).toEqual([]);
      expect([drawn.blocks[0]!.fraction, drawn.blocks[1]!.chart?.deviceId, drawn.blocks[2]!.text]).toEqual([0.5, 'vat', '30']);
    }
  });

  test('a car that is asked for on its own tile does not tell of its lock either', () => {
    const before = '<slot name="ik" label="x"/>';
    const given: More = { before, slots: { ik: { deviceId: 'tesla' } } };
    const blocks = '<text>{ik}</text><value of="ik"/><chip>{if ik}ja{end}</chip>';
    expect(words(draw(cars.tesla, { kind: 'car' }, blocks, given))).toEqual(['64%', '64%', 'ja']);
    for (const locked of [true, false]) {
      const empty = withValues(cars.tesla, { measure_battery: null, locked });
      expect(why(draw(empty, { kind: 'car' }, blocks, given))).toEqual(Array(3).fill('real-state'));
      // the charge that was asked for by its name says nothing else
      expect(words(draw(empty, { kind: 'car' }, '<value of="ik"/>', { before, slots: { ik: { deviceId: 'tesla', capabilityId: 'measure_battery' } } }))).toEqual(['–']);
      // and the lock of another car is not on this tile
      expect(why(draw({ ...cars.kia }, { kind: 'car' }, blocks, { ...given, others: [empty] }))).toEqual([]);
    }
  });

  test('words that say otherwise stay, and are told as what the template says', () => {
    const open = withValues(guards.lock, { locked: false });
    const drawn = draw(open, { kind: 'guard' }, '<text>Op slot</text><icon name="lock"/><chip icon="lock">Veilig</chip><value of="measure_battery"/>');
    expect(words(drawn)).toEqual(['Op slot', 'Veilig']);
    expect(drawn.said).toBe('Op slot, Veilig');
    // the name of the tile for a screen reader is that of the dashboard, which goes before
    expect(tileView(specOf(open, { kind: 'guard' }), open, nl).ariaLabel).toContain('Van slot');
  });

  test('an icon of the house is in one colour there, one of somebody else is not there at all', () => {
    const blocks = '<icon src="asset:ster"/>';
    expect(only(draw(guards.lock, { kind: 'guard' }, blocks))).toMatchObject({ asset: 'asset:ster', oneColour: true });
    const others = draw(guards.lock, { kind: 'guard' }, blocks, { house: false });
    expect(only(others)).toMatchObject({ kind: 'icon', icon: 'lock' });
    expect(only(others)).not.toHaveProperty('asset');
    expect(others.fell).toEqual([{ key: '0.0', why: 'other-icon' }]);
    for (const house of [true, false]) {
      const free = draw(lamp, LIGHT, blocks, { house });
      expect(only(free)).toMatchObject({ asset: 'asset:ster' });
      expect(only(free)).not.toHaveProperty('oneColour');
      expect(free.fell).toEqual([]);
    }
  });
});

describe('what can be set', () => {
  test('never what asks first, but with buttons that say so', () => {
    const asks: readonly [Device, Record<string, unknown>, string][] = [
      [guards.lock, { kind: 'guard' }, 'locked'], [guards.garage, { kind: 'guard' }, 'garagedoor_closed'], [guards.alarm, { kind: 'guard' }, 'homealarm_state'], [guards.garageBusy, { kind: 'guard' }, 'onoff.light'],
      [chargers.full, { kind: 'charger' }, 'evcharger_charging'], [cookers.oven, { kind: 'cooking' }, 'onoff'], [mowers.full, { kind: 'mower' }, 'mower_state'],
      [guards.lock, { kind: 'generic', capabilityId: 'locked' }, 'locked'],
    ];
    for (const [own, spec, id] of asks) {
      if (!own.capabilities[id]) throw new Error(`${own.name} has no ${id}`);
      for (const kind of ['slider', 'dial', 'toggle']) {
        const drawn = draw(own, spec, `<${kind} of="${id}"/>`);
        expect([drawn.controls, drawn.blocks, why(drawn)], `${kind} ${own.name} ${id}`).toEqual([[], [], ['guarded']]);
      }
      expect(control(draw(own, spec, `<buttons of="${id}"/>`)), `${own.name} ${id}`).toMatchObject({ kind: 'buttons', capabilityId: id, guarded: true });
    }
    expect(control(onKind('climate', '<buttons/>')).guarded).toBe(false);
  });

  test('what can only be read is not there', () => {
    expect(why(draw(weather, WARM, '<dial/><slider of="measure_humidity"/>'))).toEqual(['read-only', 'read-only']);
    expect(why(draw(guards.readOnly, { kind: 'guard' }, '<buttons/><toggle of="locked"/>'))).toEqual(['read-only', 'read-only']);
    // nor what goes with another control, or a button that is only pressed
    expect(why(draw(lamp, LIGHT, '<dial of="onoff"/><toggle of="dim"/>'))).toEqual(['missing', 'missing']);
    expect(why(onKind('button', '<toggle of="button"/><dial/>'))).toEqual(['missing', 'missing']);
    // nor a number of which nobody knows how far it goes
    const pump = device({ id: 'pump', name: 'Pomp', caps: [cap('pump_speed', { setable: true, value: 1400 })] });
    expect(why(draw(pump, { kind: 'generic', capabilityId: 'pump_speed' }, '<dial/>'))).toEqual(['missing']);
  });

  test('where nothing may be changed now it stands there, turned off', () => {
    for (const more of [{ canControl: false }, { editing: true }]) {
      expect(control(draw(lamp, LIGHT, '<dial/>', more))).toMatchObject({ disabled: true, fraction: 0.6, valueText: '60%' });
      expect(control(draw(guards.lock, { kind: 'guard' }, '<buttons/>', more))).toMatchObject({ disabled: true, guarded: true });
    }
  });

  test('a switch is that of the tile, or the one it names', () => {
    expect(control(draw(lamp, LIGHT, '<toggle/>'))).toEqual({ key: '0.0', kind: 'toggle', deviceId: 'lamp', capabilityId: 'onoff', label: 'Leeslamp aan of uit', valueText: 'Aan', on: true, guarded: false, disabled: false, size: 'm' });
    expect(control(onKind('switch', '<toggle size="s"/>'))).toMatchObject({ capabilityId: 'onoff', on: false, valueText: 'Uit', size: 's' });
    const strip = device({ id: 'strip', name: 'Strip', deviceClass: 'socket', caps: [flag('onoff', true, true), flag('onoff.usb', null, true)] });
    const usb = control(draw(strip, { kind: 'switch', onoffCapabilityId: 'onoff', detailCapabilityId: null }, '<toggle of="onoff.usb"/>'));
    expect(usb).toMatchObject({ capabilityId: 'onoff.usb', valueText: '–', label: 'Strip · onoff.usb' });
    // what nobody knows is not off
    expect(usb).not.toHaveProperty('on');
  });

  test('a lamp that can only be dimmed is switched that way, as on its own tile', () => {
    const dimmed = (value: number | null, more: Partial<Parameters<typeof cap>[1]> = {}): Device => device({ id: 'bol', name: 'Bol', deviceClass: 'light', caps: [cap('dim', { setable: true, value, min: 0, max: 1, title: 'Dim', ...more })] });
    const ONLY_DIM = { kind: 'light', onoffCapabilityId: null, dimCapabilityId: 'dim' };
    const switched = (own: Device, block = '<toggle/>'): DrawnControl => control(draw(own, ONLY_DIM, block));
    expect(switched(dimmed(0.4))).toEqual({ key: '0.0', kind: 'toggle', deviceId: 'bol', capabilityId: 'dim', label: 'Bol aan of uit', valueText: 'Aan', on: true, sends: { on: 1, off: 0 }, guarded: false, disabled: false, size: 'm' });
    expect(switched(dimmed(0), '<toggle of="dim"/>')).toMatchObject({ valueText: 'Uit', on: false, sends: { on: 1, off: 0 } });
    expect(switched(dimmed(40, { max: 100 })).sends).toEqual({ on: 100, off: 0 });
    // its lowest is off, as its tile says
    expect(switched(dimmed(1, { min: 1, max: 100 }))).toMatchObject({ on: false, valueText: 'Uit', sends: { on: 100, off: 1 } });
    expect(switched(dimmed(null))).not.toHaveProperty('on');
    expect(switched(gone(dimmed(0.4)))).toMatchObject({ valueText: '–', disabled: true });
    expect(why(draw(dimmed(0.4, { setable: false }), ONLY_DIM, '<toggle/>'))).toEqual(['read-only']);
    // one that does have a switch is only switched with that
    expect(control(draw(lamp, LIGHT, '<toggle/>'))).not.toHaveProperty('sends');
  });

  test('a target temperature, a volume and a curtain as on their own tiles', () => {
    const aim = control(draw(heating.oddModes, { kind: 'climate' }, '<dial of="target_temperature"/>'));
    expect(aim).toMatchObject({ label: 'Doel van Vloer', valueText: degrees(23, nl), on: true });
    // without a range of its own it is that of the hub, in steps somebody feels
    expect(control(draw(heating.zone, { kind: 'climate' }, '<slider/>'))).toMatchObject({ range: { min: 4, max: 35, step: 0.5 }, });
    expect(control(draw(heating.zone, { kind: 'climate' }, '<slider/>')).fraction).toBeCloseTo((18 - 4) / 31, 6);
    expect(control(draw(heating.tenths, { kind: 'climate' }, '<dial/>')).range).toEqual({ min: 4, max: 30, step: 0.5 });
    expect(control(draw(withValues(heating.zone, { target_temperature: null }), { kind: 'climate' }, '<dial/>'))).toMatchObject({ valueText: '' });

    const speaker = media.full;
    const [loud, names] = [mediaState(mediaOf(speaker)!).volume!, mediaNames(speaker, mediaOf(speaker)!, nl)];
    const volume = control(draw(speaker, { kind: 'media' }, '<dial of="volume_set"/>'));
    expect(volume).toMatchObject({ label: names.volume, valueText: names.volumeText, range: { min: 0, max: 1 } });
    expect(volume.fraction).toBeCloseTo(loud, 3);

    for (const own of [covers.both, covers.hundred, covers.setOnly, covers.noState, covers.awning]) {
      const cover = coverOf(own)!;
      const { part } = coverState(cover);
      const turned = control(draw(own, { kind: 'cover' }, '<slider/>'));
      expect(turned, own.name).toMatchObject({ capabilityId: cover.set!.id, label: coverNames(own, cover, nl).position, valueText: coverText(part, cover.awning, nl), range: { min: 0, max: cover.set!.max, step: cover.set!.step } });
      if (part === null) expect(turned, own.name).not.toHaveProperty('fraction');
      else expect(turned.fraction, own.name).toBeCloseTo(part, 3);
      // an awning is out at the lowest value
      expect(turned.turned ?? false, own.name).toBe(cover.awning);
      expect(turned.on ?? false, own.name).toBe((part ?? 0) > 0);
    }
  });

  test('what else has steps of its own: the food, the cold and the air', () => {
    expect(control(draw(cookers.oven, { kind: 'cooking' }, '<dial/>')).range!.step).toBeGreaterThanOrEqual(5);
    const cold = control(draw(fridges.plain, { kind: 'fridge' }, '<dial/>'));
    expect(cold.range!.step).toBeGreaterThanOrEqual(1);
    const air = control(draw(humidifiers.dry, { kind: 'humidity' }, '<dial/>'));
    expect(air.range!.step! / (air.range!.max - air.range!.min)).toBeGreaterThanOrEqual(0.04);
  });

  test('a choice in the words of the dashboard, with the one it has', () => {
    const { controls: [mode] } = onKind('climate', '<buttons of="thermostat_mode"/>');
    expect(mode).toMatchObject({ options: heating.oddModes.capabilities.thermostat_mode!.options.map(({ id, title }) => ({ id, label: title })), chosen: 'eco', label: `Vloer · ${heating.oddModes.capabilities.thermostat_mode!.title}` });
    expect(mode).not.toHaveProperty('on');
    expect(control(draw(lamp, LIGHT, '<buttons of="onoff"/>'))).toMatchObject({ options: [{ id: 'true', label: 'Aan' }, { id: 'false', label: 'Uit' }], chosen: 'true', valueText: 'Aan' });
    // a lock is told the other way than it is, an alarm everything it knows
    expect(control(draw(guards.lock, { kind: 'guard' }, '<buttons/>'))).toMatchObject({ options: [{ id: 'false', label: 'Ontgrendelen' }], chosen: 'true', valueText: 'Op slot' });
    expect(control(draw(guards.alarm, { kind: 'guard' }, '<buttons/>'))).toMatchObject({ options: [{ id: 'disarmed', label: 'Uit' }, { id: 'partially_armed', label: 'Deels' }, { id: 'armed', label: 'Aan' }], chosen: 'disarmed' });
    expect(control(onKind('button', '<buttons of="button"/>'))).toMatchObject({ options: [{ id: 'true' }] });
    expect(control(draw(gone(guards.lock), { kind: 'guard' }, '<buttons/>'))).toMatchObject({ valueText: '–', disabled: true });
    expect(control(draw(gone(guards.lock), { kind: 'guard' }, '<buttons/>'))).not.toHaveProperty('chosen');
  });

  test('in the order they are read, also in the middle of something else', () => {
    const drawn = draw(lamp, LIGHT, '<row><stack><toggle/></stack><slider/></row><buttons of="onoff"/>');
    expect(drawn.controls.map(({ key, kind }) => [key, kind])).toEqual([['0.0.0.0', 'toggle'], ['0.0.1', 'slider'], ['0.1', 'buttons']]);
  });
});

describe('a bar and a ring', () => {
  const part = (own: Device, spec: Record<string, unknown>, block: string): number | undefined => only(draw(own, spec, block)).fraction;
  const room = device({ id: 'room', name: 'Kamer', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20, units: '°C' }), cap('measure_humidity', { value: 55, units: '%' }), cap('tank', { value: 30, min: 10, max: 50 }), cap('dim', { value: 0.4, min: 0, max: 1 })] });
  const ROOM = { kind: 'sensor', capabilityId: 'measure_temperature' };

  test('fill the range of the value, or the one that was written', () => {
    expect(part(room, ROOM, '<bar of="tank"/>')).toBe(0.5);
    expect(part(room, ROOM, '<ring of="measure_humidity"/>')).toBe(0.55);
    expect(part(room, ROOM, '<bar of="measure_temperature" min="10" max="30"/>')).toBe(0.5);
    expect(part(room, ROOM, '<bar max="40"/>')).toBe(0.5);
    expect(part(room, ROOM, '<bar of="tank" min="20"/>')).toBeCloseTo(1 / 3);
    expect(part(room, ROOM, '<bar min="-20" max="60,0"/>')).toBe(0.5);
    // what goes from nothing to one is counted in percent, as in a condition
    expect(part(room, ROOM, '<bar of="dim" max="80"/>')).toBe(0.5);
  });

  test('outside of it they are full or empty', () => {
    expect([part(room, ROOM, '<bar min="0" max="10"/>'), part(room, ROOM, '<ring min="30" max="40"/>')]).toEqual([1, 0]);
  });

  test('without a number, or without knowing how far it goes, they are not there', () => {
    expect(why(draw(room, ROOM, '<bar/><ring/><bar min="5"/><bar min="30" max="10"/>'))).toEqual(['missing', 'missing', 'missing', 'missing']);
    expect(why(draw(withValues(room, { tank: null }), ROOM, '<bar of="tank"/>'))).toEqual(['missing']);
    expect(why(draw(lamp, LIGHT, '<bar of="onoff"/>'))).toEqual(['missing']);
    // of what cannot be reached the line stays, with nothing on it
    expect(only(draw(gone(room), ROOM, '<bar of="tank"/>'))).not.toHaveProperty('fraction');
    expect(only(draw(gone(lamp), LIGHT, '<bar/>'))).not.toHaveProperty('fraction');
  });

  test('by themselves they show how far the tile says it is', () => {
    expect(part(lamp, LIGHT, '<bar/>')).toBe(0.6);
    expect(part(withValues(lamp, { onoff: false }), LIGHT, '<bar/>')).toBe(0);
    expect(part(withValues(lamp, { onoff: false }), LIGHT, '<bar of="dim"/>')).toBe(0.6);
    expect(part(withValues(lamp, { onoff: false }), LIGHT, '<bar of="level"/>')).toBe(0.6);
    expect(part(cars.tesla, { kind: 'car' }, '<ring/>')).toBe(0.64);
    expect(part(covers.awning, { kind: 'cover' }, '<bar/>')).toBe(0);
    const { device: tank, spec } = tileOf('tank');
    expect(part(tank!, spec as unknown as Record<string, unknown>, '<bar/>')).toBe(0.64);
    // that of another device too
    const given: More = { before: '<slot name="lamp" label="x"/>', slots: { lamp: { deviceId: 'lamp' } }, others: [lamp] };
    expect(only(draw(room, ROOM, '<bar of="lamp"/>', given)).fraction).toBe(0.6);
    expect(only(draw(room, ROOM, '<bar of="lamp.dim"/>', given)).fraction).toBe(0.6);
    expect(why(draw(room, ROOM, '<bar of="lamp.onoff"/>', given))).toEqual(['missing']);
    // one that cannot be reached keeps its line, as the tile itself does
    for (const of of ['lamp', 'lamp.dim']) expect(only(draw(room, ROOM, `<bar of="${of}"/>`, { ...given, others: [gone(lamp)] })), of).not.toHaveProperty('fraction');
  });
});

describe('out of reach nothing comes that was not there', () => {
  const amounts = '<bar/><ring/><bar of="value"/><bar of="level"/><bar max="5000"/><chart/><name/>';
  const missing = (drawn: DrawnFace): string[] => drawn.fell.map(({ key, why: because }) => `${key} ${because}`);

  test('a dishwasher on a plug has no bar, whether or not it can be reached', () => {
    const PLUG = { kind: 'appliance' };
    expect(kinds(draw(appliances.plug, PLUG, '<bar/><ring/><name/>'))).toEqual(['name']);
    expect(kinds(draw(gone(appliances.plug), PLUG, '<bar/><ring/><name/>'))).toEqual(['name']);
    // how far a program is stays a line with nothing on it
    expect(kinds(draw(appliances.washer, PLUG, '<bar/>'))).toEqual(['bar']);
    expect(only(draw(gone(appliances.washer), PLUG, '<bar/>'))).not.toHaveProperty('fraction');
  });

  test('on any tile', () => {
    const more: readonly [Device, Record<string, unknown>][] = [
      ...Object.values(appliances).map((own): [Device, Record<string, unknown>] => [own, { kind: 'appliance' }]), ...Object.values(covers).map((own): [Device, Record<string, unknown>] => [own, { kind: 'cover' }]),
      ...Object.values(media).map((own): [Device, Record<string, unknown>] => [own, { kind: 'media' }]), ...Object.values(cars).map((own): [Device, Record<string, unknown>] => [own, { kind: 'car' }]),
      [withValues(lamp, { dim: null }), LIGHT],
    ];
    const every = TEMPLATE_KINDS.filter((kind) => kind !== 'flow').map((kind): [Device, Record<string, unknown>] => [tileOf(kind).device!, tileOf(kind).spec as unknown as Record<string, unknown>]);
    for (const [own, spec] of [...every, ...more]) {
      const there = draw(own, spec, amounts);
      const away = draw(gone(own), spec, amounts);
      expect(missing(away), own.name).toEqual(missing(there));
      for (const { kind, fraction } of all(away.blocks)) expect([kind, fraction]).toEqual([kind, undefined]);
    }
  });

  test('of any device it was given', () => {
    const before = '<slot name="x" label="x"/>';
    for (const own of [weather, lamp, tileOf('switch').device!, guards.lock, cars.tesla, appliances.plug, covers.stateOnly, covers.setOnly, fridges.plain]) {
      const drawn = (other: Device): DrawnFace => draw({ ...lamp, id: 'own' }, LIGHT, '<bar of="x"/><ring of="x" max="50"/><chart of="x"/><bar of="x.state"/>', { before, slots: { x: { deviceId: own.id } }, others: [other] });
      expect(missing(drawn(gone(own))), own.name).toEqual(missing(drawn(own)));
      for (const block of drawn(gone(own)).blocks) expect(block).not.toHaveProperty('fraction');
    }
    expect(why(draw(lamp, LIGHT, '<bar of="x"/>', { before, slots: { x: { deviceId: 'plugdish' } }, others: [gone(appliances.plug)] }))).toEqual(['missing']);
  });
});

test('what is told of it is what its texts say, in the order they are read', () => {
  const drawn = draw(lamp, LIGHT, '<row><chip>Eerst</chip><stack><name/><value/></stack></row><text>{measure_power}</text><state/><text>{if active}daarna{end}</text><icon/>');
  expect(drawn.said).toBe('Eerst, 60%, daarna');
  expect(draw(lamp, LIGHT, '<name/><state/>').said).toBe('');
});

describe('a flow button', () => {
  test('has its name and what a tap does, and nothing of a device', () => {
    const spec = { kind: 'flow', id: 'f', size: 'single', flowId: 'flow', flowKind: 'flow' } as TileSpec & { kind: 'flow' };
    const text = inFace('<name/><state/><value/><icon/><text>{value}</text><chart/><bar/><dial/><toggle/><buttons/><text>{time}</text>');
    const drawn = drawFace(prepared(text), 'small', {
      spec, device: undefined, view: flowTile(spec, { id: 'flow', name: 'Welterusten' } as never, false, nl), slots: {}, now: new Date(2026, 10, 24, 19, 8), t: nl, snapshot: null, net: null, getDevice: () => undefined, canControl: true, editing: false, house: true,
    })!;
    expect(kinds(drawn)).toEqual(['name', 'state', 'icon', 'text']);
    expect(words(drawn)).toEqual(['Welterusten', nl('smart.tap.start'), '19:08']);
    expect(why(drawn)).toEqual(Array(7).fill('missing'));
    expect(drawn.controls).toEqual([]);
  });
});

test('every kind of tile takes every block, in both languages', () => {
  const everything = '<stack><row wrap="true"><icon/><name/><state/><value/></row><grid columns="2"><text>{name} {if active}x{end}</text><chip icon="bolt">{state}</chip></grid><layer><image src="asset:foto"/><chart/></layer><bar/><ring><value/></ring></stack><slider/><dial><icon/></dial><toggle/>';
  const buttons = '<name/><buttons/>';
  for (const kind of TILE_KINDS.filter((one) => (TEMPLATE_KINDS as readonly string[]).includes(one) && one !== 'flow')) {
    for (const t of [nl, en]) {
      for (const own of [tileOf(kind).device!, gone(tileOf(kind).device!)]) {
        const spec = tileOf(kind).spec as unknown as Record<string, unknown>;
        for (const text of [everything, buttons]) {
          const drawn = draw(own, spec, text, { t });
          expect(kinds(drawn), kind).toContain('name');
          // nothing is there twice: not a block that is drawn and fell as well
          const keys = [...all(drawn.blocks).map(({ key }) => key), ...drawn.fell.map(({ key }) => key)];
          expect(new Set(keys).size, kind).toBe(keys.length);
          for (const block of all(drawn.blocks)) expect(block.fraction === undefined || (block.fraction >= 0 && block.fraction <= 1), kind).toBe(true);
        }
      }
    }
  }
});

test('a tile without its device draws only what is not about it', () => {
  const { spec } = tileOf('light');
  const drawn = drawFace(prepared(inFace('<name/><value/><text>Vast</text><text>{dim}</text><dial/><bar/><state/>')), 'small', {
    spec, device: undefined, view: tileView(spec as DeviceTileSpec, undefined, nl), slots: {}, now: new Date(), t: nl, snapshot: null, net: null, getDevice: () => undefined, canControl: true, editing: false, house: true,
  })!;
  expect(drawn.controls).toEqual([]);
  expect(words(drawn)).toContain('Vast');
});

test('a full template on a hundred tiles is worked out within a few frames', () => {
  const block = '<row><icon/><text>{if active}{dim}{else}was {dim}{end}</text><value/></row>';
  const made = prepared(inFace(`${block.repeat(9)}<stack><name/><state/><bar/></stack>`));
  const lamps = Array.from({ length: 100 }, (_, at) => ({ ...structuredClone(lamp), id: `lamp-${at}` }));
  const facts = lamps.map((own): DrawFacts => {
    const spec = specOf(own, LIGHT);
    return { spec, device: own, view: tileView(spec, own, nl), slots: {}, now: new Date(), t: nl, snapshot: null, net: null, getDevice: () => own, canControl: true, editing: false, house: true };
  });
  expect(all(drawFace(made, 'small', facts[0]!)!.blocks)).toHaveLength(40);
  expect(busyFor(() => { for (const of of facts) drawFace(made, 'small', of); }, 40, 12)).toBeLessThan(40);
});

test('nothing is left out that was not said beforehand while the template was written', () => {
  const values = [undefined, 'value', 'level', 'state', 'onoff', 'dim', 'measure_temperature', 'measure_battery', 'measure_power', 'locked', 'homealarm_state', 'target_temperature', 'volume_set', 'button', 'windowcoverings_set', 'pump_mode', 'tank_level'];
  const silent: string[] = [];
  for (const kind of TEMPLATE_KINDS.filter((one) => one !== 'flow')) {
    const { device: own, spec } = tileOf(kind);
    for (const block of ['name', 'state', 'value', 'chart', 'bar', 'ring', 'slider', 'dial', 'toggle', 'buttons', 'text', 'chip']) {
      for (const of of values) {
        if (block === 'text' || block === 'chip') { if (of === undefined || of === 'state') continue; }
        const written = block === 'text' || block === 'chip' ? `<${block}>x {${of}}</${block}>` : `<${block}${of === undefined ? '' : ` of="${of}"`}/>`;
        const read = readTemplate(inFace(written));
        if (!read.template) continue;
        const view = tileView(spec as DeviceTileSpec, own!, nl);
        const facts: DrawFacts = { spec, device: own!, view, slots: {}, now: new Date(), t: nl, snapshot: null, net: null, getDevice: () => own!, canControl: true, editing: false, house: true };
        const { fell } = drawFace(prepared(inFace(written)), 'small', facts)!;
        const said = checkOn(read, { spec: spec as DeviceTileSpec, device: own!, slots: {}, names: createTemplateScope(facts).names() });
        if (fell.length > 0 && said.length === 0) silent.push(`${kind}: ${written} ${fell[0]!.why}`);
      }
    }
  }
  // but for the words of a tile that has none now: it may have them later on
  expect(silent.filter((one) => !/<state|of="state"/.test(one))).toEqual([]);
});
