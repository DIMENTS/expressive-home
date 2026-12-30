import { expect, test } from 'vitest';
import type { DeviceTileSpec, TileSpec } from '../../../src/dashboard/types';
import { createTranslate, t } from '../../../src/i18n';
import {
  draftOf, gestureChoices, limitRows, numberText, parseNumber, popupLabel, ruleKind, ruleOfDraft, selfChoices, setLimit,
} from '../../../src/ui/model/smart-settings';
import type { PopupGroup } from '../../../src/ui/model/popup-view';
import { cap, device } from '../../helpers/build';

const ref = { deviceId: 'air', capabilityId: 'measure_co2' };
const co2 = cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 });
const contact = cap('alarm_contact', { type: 'boolean', title: 'Contact', value: false });
const program = cap('operational_state', { type: 'enum', title: 'Programma', value: 'done', options: [{ id: 'running', title: 'Bezig' }, { id: 'done', title: 'Klaar' }] });

test('a condition can look at a yes or no, a number or a choice that can be read', () => {
  expect([ruleKind(co2), ruleKind(contact), ruleKind(program)]).toEqual(['number', 'boolean', 'enum']);
  expect(ruleKind(cap('button', { type: 'boolean', getable: false, setable: true }))).toBeNull();
  expect(ruleKind(cap('label', { type: 'string', value: 'x' }))).toBeNull();
  expect(ruleKind(undefined)).toBeNull();
});

test('of the tile itself: active and alarm for a tile with a state, only alarm for one with limits, nothing else', () => {
  const lamp: TileSpec = { kind: 'light', id: 't', deviceId: 'd', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
  const sensor: DeviceTileSpec = { kind: 'sensor', id: 't', deviceId: 'd', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false };
  const flow: TileSpec = { kind: 'flow', id: 't', flowId: 'f', flowKind: 'flow', size: 'single' };
  expect(selfChoices(lamp)).toEqual(['active', 'alarm']);
  expect(selfChoices(sensor)).toEqual([]);
  expect(selfChoices({ ...sensor, limits: { measure_co2: { alarm: { above: 2000 } } } })).toEqual(['alarm']);
  expect(selfChoices(flow)).toEqual([]);
});

test('a number is typed the way the language writes it; empty is no number, the rest is wrong', () => {
  expect([parseNumber(''), parseNumber('  '), parseNumber('1000'), parseNumber('21,5'), parseNumber('−12'), parseNumber('-3.5'), parseNumber('abc'), parseNumber('1.000,5')])
    .toEqual([undefined, undefined, 1000, 21.5, -12, -3.5, null, null]);
  // three digits after one mark: a thousand, as people write it
  expect([parseNumber('1.000'), parseNumber('1,000'), parseNumber('0,125')]).toEqual([1000, 1000, 0.125]);
  expect([numberText(21.5, t), numberText(-12, t), numberText(1000, t), numberText(undefined, t)]).toEqual(['21,5', '−12', '1000', '']);
  expect(numberText(21.5, createTranslate('en'))).toBe('21.5');
});

test('a draft becomes a condition only when it is whole', () => {
  expect(ruleOfDraft({ kind: 'number', ref, how: 'above', from: '1000', to: '' })).toEqual({ value: ref, above: 1000 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'below', from: '', to: '400' })).toEqual({ value: ref, below: 400 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'between', from: '18', to: '24' })).toEqual({ value: ref, above: 18, below: 24 });
  expect(ruleOfDraft({ kind: 'number', ref, how: 'between', from: '24', to: '18' })).toBeNull();
  expect(ruleOfDraft({ kind: 'number', ref, how: 'above', from: 'x', to: '' })).toBeNull();
  expect(ruleOfDraft({ kind: 'boolean', ref, is: false })).toEqual({ value: ref, is: false });
  expect(ruleOfDraft({ kind: 'enum', ref, oneOf: [] })).toBeNull();
  expect(ruleOfDraft({ kind: 'enum', ref, oneOf: ['done'] })).toEqual({ value: ref, oneOf: ['done'] });
});

test('a condition back into a draft, and a new one starting from the value of now', () => {
  expect(draftOf({ value: ref, above: 18, below: 24 }, co2, t)).toEqual({ kind: 'number', ref, how: 'between', from: '18', to: '24' });
  expect(draftOf(null, co2, t, ref)).toEqual({ kind: 'number', ref, how: 'above', from: '1200', to: '' });
  expect(draftOf(null, contact, t, ref)).toEqual({ kind: 'boolean', ref, is: true });
  expect(draftOf(null, program, t, ref)).toEqual({ kind: 'enum', ref, oneOf: ['done'] });
});

test('what a tap can do, with what the tile does now named as such', () => {
  const tapChoices = (now: 'toggle' | 'press' | 'open', canFlows: boolean) => gestureChoices('tap', { now, canFlows, dims: false, guarded: false }, t);
  const ids = (list: ReturnType<typeof gestureChoices>) => list.map((choice) => [choice.id, choice.label, choice.disabled ?? false]);
  expect(ids(tapChoices('toggle', true))).toEqual([
    ['default', 'Aan of uit (zoals nu)', false], ['open', 'Het venster openen', false], ['flow', 'Een flow starten', false],
    ['place', 'Naar een dashboard of kamer', false], ['popup', 'Een pop-up openen', false], ['nothing', 'Niets', false],
  ]);
  // a pop-up starts nothing: it can be chosen without the right to start flows
  expect(ids(tapChoices('open', false)).map(([id, , disabled]) => [id, disabled])).toEqual([['default', false], ['flow', true], ['place', false], ['popup', false], ['nothing', false]]);
  expect(tapChoices('press', true)[0]!.label).toBe('Indrukken (zoals nu)');
});

const said = (gesture: Parameters<typeof gestureChoices>[0], options: Partial<Parameters<typeof gestureChoices>[1]> = {}, language = t) =>
  gestureChoices(gesture, { now: 'open', dims: false, guarded: false, canFlows: true, ...options }, language);
const lines = (...from: Parameters<typeof said>) => said(...from).map(({ id, label }) => [id, label]);

test('what a tap can do is the list there was, whatever holding does', () => {
  for (const more of [{}, { dims: true }, { guarded: true }, { flow: 'Avondsfeer' }]) {
    expect(said('tap', { now: 'toggle', ...more })).toEqual([
      { id: 'default', label: 'Aan of uit (zoals nu)' }, { id: 'open', label: 'Het venster openen' }, { id: 'flow', label: 'Een flow starten' },
      { id: 'place', label: 'Naar een dashboard of kamer' }, { id: 'popup', label: 'Een pop-up openen' }, { id: 'nothing', label: 'Niets' },
    ]);
    expect(said('tap', { now: 'open', canFlows: false, ...more })).toEqual([
      { id: 'default', label: 'Het venster openen (zoals nu)' }, { id: 'flow', label: 'Een flow starten', disabled: true },
      { id: 'place', label: 'Naar een dashboard of kamer' }, { id: 'popup', label: 'Een pop-up openen' }, { id: 'nothing', label: 'Niets' },
    ]);
  }
  expect(said('tap', { now: 'press' })[0]).toEqual({ id: 'default', label: 'Indrukken (zoals nu)' });
});

const REST = [['popup', 'Een pop-up openen'], ['flow', 'Een flow starten'], ['place', 'Naar een dashboard of kamer']];

test('what holding can do: as now, what the tile does of itself, and a window that does not dim only for a lamp that dims', () => {
  expect(lines('hold', { now: 'toggle', dims: true })).toEqual([
    ['default', 'Zoals nu: het venster; op de telefoon dimt hij'], ['open', 'Het venster openen, niet dimmen'], ['self', 'Aan of uit'], ...REST, ['nothing', 'Niets'],
  ]);
  expect(lines('hold', { now: 'toggle' })).toEqual([['default', 'Zoals nu: het venster'], ['self', 'Aan of uit'], ...REST, ['nothing', 'Niets']]);
  expect(lines('hold', { now: 'press' })).toEqual([['default', 'Zoals nu: het venster'], ['self', 'Indrukken'], ...REST, ['nothing', 'Niets']]);
  expect(lines('hold')).toEqual([['default', 'Zoals nu: het venster'], ...REST, ['nothing', 'Niets']]);
  expect(lines('hold', { now: 'toggle', dims: true }, createTranslate('en')).slice(0, 3)).toEqual([
    ['default', 'As now: the window; on a phone it dims'], ['open', 'Open the window, don’t dim'], ['self', 'On or off'],
  ]);
});

test('where holding starts the flow under the tap of a lock, that is what it does now, and the window is a choice', () => {
  const choices = said('hold', { guarded: true, flow: 'Avondsfeer' });
  expect(choices.map(({ id, label }) => [id, label])).toEqual([['default', 'Avondsfeer starten (zoals nu)'], ['open', 'Het venster openen'], ...REST, ['nothing', 'Niets']]);
  expect(lines('hold', { guarded: true, flow: 'Evening' }, createTranslate('en')).slice(0, 2)).toEqual([['default', 'Start Evening (as now)'], ['open', 'Open the window']]);
  expect(choices.map(({ note }) => note)).toEqual([t('smart.tap.guardedHelp'), undefined, undefined, undefined, undefined, undefined]);
  // of what is not guarded holding opens the window, also with a flow under the tap
  expect(lines('hold', { flow: 'Avondsfeer' })[0]).toEqual(['default', 'Zoals nu: het venster']);
  expect(said('double', { guarded: true, flow: 'Avondsfeer' }).some(({ note }) => note !== undefined)).toBe(false);
});

test('every choice of every gesture begins with a capital, in both languages', () => {
  const small = (['nl', 'en'] as const).flatMap((language) => (['tap', 'hold', 'double'] as const).flatMap((gesture) => (['toggle', 'press', 'open'] as const).flatMap((now) =>
    [{}, { dims: true }, { guarded: true }, { guarded: true, flow: 'Evening' }].flatMap((more) => said(gesture, { now, ...more }, createTranslate(language)))))).filter(({ label }) => /^\p{Ll}/u.test(label));
  expect(small).toEqual([]);
});

test('what a double tap can do: nothing as now, and no second nothing', () => {
  expect(lines('double', { now: 'toggle', dims: true })).toEqual([['default', 'Niets (zoals nu)'], ['open', 'Het venster openen'], ['self', 'Aan of uit'], ...REST]);
  expect(lines('double', { now: 'press' })[2]).toEqual(['self', 'Indrukken']);
  expect(lines('double')).toEqual([['default', 'Niets (zoals nu)'], ['open', 'Het venster openen'], ...REST]);
});

test('of a guarded device no gesture has on or off in its list, and without the right no gesture starts a flow', () => {
  for (const gesture of ['hold', 'double'] as const) for (const now of ['toggle', 'press', 'open'] as const) {
    const choices = said(gesture, { now, guarded: true, canFlows: false });
    expect([gesture, now, choices.some(({ id }) => id === 'self'), choices.some(({ label }) => /aan of uit|indrukken/i.test(label))]).toEqual([gesture, now, false, false]);
    expect(choices.filter(({ disabled }) => disabled).map(({ id }) => id)).toEqual(['flow']);
  }
  expect(lines('tap', { guarded: true }).some(([, label]) => /aan of uit|indrukken/i.test(label!))).toBe(false);
});

test('the pop-up a tap opens: where it is from and what it is, and nothing once it is gone', () => {
  const groups: PopupGroup[] = [
    { id: 'd-1', name: 'Overzicht', choices: [
      { target: { boardId: 'd-1' }, name: 'Het hele dashboard', icon: 'dashboard', tooDeep: false },
      { target: { boardId: 'd-1', sectionId: 'lights' }, name: 'Verlichting', icon: 'lightbulb', tooDeep: true },
    ] },
    { id: 'view:rooms', name: 'Kamers', choices: [{ target: { zoneId: 'z-1' }, name: 'Keuken', icon: 'countertops', tooDeep: false }] },
  ];
  const zones = { 'z-1': { name: 'Keuken' }, 'z-2': { name: 'Zolder' }, 'z-3': { name: ' ' } };
  const label = (target: Parameters<typeof popupLabel>[0]) => popupLabel(target, groups, zones, t);
  expect([label({ boardId: 'd-1' }), label({ boardId: 'd-1', sectionId: 'lights' }), label({ zoneId: 'z-1' })])
    .toEqual(['Overzicht · Het hele dashboard', 'Overzicht · Verlichting', 'Kamers · Keuken']);
  expect([label({ boardId: 'd-9' }), label({ boardId: 'd-1', sectionId: 'gone' }), label({ zoneId: 'z-9' }), label({ zoneId: 'constructor' })]).toEqual([null, null, null, null]);
  // a room nothing is in now is not in the list, but it still opens
  expect([label({ zoneId: 'z-2' }), label({ zoneId: 'z-3' })]).toEqual(['Kamers · Zolder', 'Kamers · Kamer zonder naam']);
});

test('the values with limits of a tile, with their unit', () => {
  const air = device({ id: 'air', caps: [co2, cap('measure_humidity', { title: 'Vocht', units: '%', value: 0.5, min: 0, max: 1 })] });
  const multi: DeviceTileSpec = { kind: 'multi', id: 't', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'] };
  expect(limitRows(multi, air, t)).toEqual([{ key: 'measure_co2', title: 'CO₂', unit: 'ppm' }, { key: 'measure_humidity', title: 'Vocht', unit: '%' }]);
  const tank: DeviceTileSpec = { kind: 'tank', id: 't', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'v', capacityCapabilityId: 'c' };
  expect(limitRows(tank, device({ id: 'w' }), t)).toEqual([{ key: 'level', title: 'Niveau', unit: '%' }]);
});

test('a limit set, changed or cleared; nothing left is no limits at all', () => {
  const one = setLimit(undefined, 'measure_co2', 'warn', 'above', 1000);
  expect(one).toEqual({ measure_co2: { warn: { above: 1000 } } });
  const two = setLimit(one, 'measure_co2', 'alarm', 'above', 2000);
  expect(two).toEqual({ measure_co2: { warn: { above: 1000 }, alarm: { above: 2000 } } });
  expect(setLimit(two, 'measure_co2', 'warn', 'above', undefined)).toEqual({ measure_co2: { alarm: { above: 2000 } } });
  expect(setLimit(one, 'measure_co2', 'warn', 'above', undefined)).toBeNull();
});
