// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { DeviceTileSpec, GestureAction, TapAction } from '../../../src/dashboard/types';
import type { Device, Flow } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { gesturesOf, type Gesture } from '../../../src/smart/gestures';
import type { Places } from '../../../src/smart/tap';
import { tileView } from '../../../src/ui/model/tile-view';
import '../../../src/ui/panels/smart-parts';
import { guardKind, type MhGesturePart } from '../../../src/ui/panels/smart-parts';
import { cap, device } from '../../helpers/build';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { guards, heating } from '../../helpers/devices';
import { key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const onoff = cap('onoff', { type: 'boolean', setable: true, value: true });
const lamp = device({ id: 'lamp', deviceClass: 'light', caps: [onoff, cap('dim', { setable: true, min: 0, max: 1, value: 0.4 })] });
const plug = device({ id: 'plug', deviceClass: 'socket', caps: [onoff] });
const oven = device({ id: 'oven', deviceClass: 'oven', caps: [onoff] });
const LAMP: DeviceTileSpec = { kind: 'light', id: 't', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
const PLUG: DeviceTileSpec = { kind: 'switch', id: 't', deviceId: 'plug', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null };
const LOCK: DeviceTileSpec = { kind: 'guard', id: 't', deviceId: 'lock', size: 'single' };

const flow: Flow = { id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true };
const places: Places = {
  boards: [{ id: 'own:living', name: 'Woonkamer' }], flows: [flow], zones: {},
  popup: (target) => ('sectionId' in target && target.sectionId === 'lights' ? 'Verlichting' : null),
};
const FLOW = { do: 'flow', flowId: 'f-1', flowKind: 'flow' } as const;
const POPUP = { do: 'popup', boardId: 'view:overview', sectionId: 'lights' } as const;

/** The button that is on many devices to keep children from the rest. */
const childLock = cap('locked', { type: 'boolean', setable: true, value: false });

interface Actions { tap?: TapAction; hold?: GestureAction; double?: GestureAction }
interface Reported { gesture: Gesture; action: GestureAction | null }

/** The part for a tile with these choices, as a window that knows all of its gestures shows it. */
async function part(spec: DeviceTileSpec, of: Device, actions: Actions = {}, props: Record<string, unknown> = {}) {
  const chosen: DeviceTileSpec = { ...spec, ...actions };
  const language = (props.t as typeof t | undefined) ?? t;
  const element = await mount<MhGesturePart>('mh-gesture-part', {
    gestures: gesturesOf(chosen, tileView(chosen, of, language), of, places), actions, guard: guardKind(of), flowName: 'Avondsfeer', popupName: 'Overzicht · Verlichting', ...props,
  });
  const radios = () => element.shadowRoot!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; label: string; disabled?: boolean }[]; value: string };
  const which = () => element.shadowRoot!.querySelector('mh-choice-group') as HTMLElement & { options: { id: string; label: string }[]; value: string; label: string };
  const help = () => [...element.shadowRoot!.querySelectorAll('.help')].map((p) => p.textContent).join(' ').trim();
  const guard = () => element.shadowRoot!.querySelector('mh-note');
  const flush = async () => { for (let i = 0; i < 2; i += 1) { await settle(element); for (const el of deepAll(element, '*')) if ('updateComplete' in el) await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete; } };
  await flush();
  return { element, radios, which, help, guard, flush, set: record<Reported>(element, 'set-gesture'), show: record<{ gesture: Gesture }>(element, 'show-gesture'), pick: record<{ gesture: Gesture; what: string }>(element, 'pick-gesture') };
}
const labels = (p: Awaited<ReturnType<typeof part>>) => p.radios().options.map(({ label }) => label);
const choose = (host: Element, value: string) => host.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));

test('above the list is the choice of the gesture, which begins at the tap and is asked of the window', async () => {
  const p = await part(LAMP, lamp);
  expect([p.which().label, p.which().value, p.which().options]).toEqual(['Welk gebaar', 'tap', [{ id: 'tap', label: 'Tik' }, { id: 'hold', label: 'Vasthouden' }, { id: 'double', label: 'Dubbeltik' }]]);
  // what is above the list comes first for Tab as well
  expect(p.which().compareDocumentPosition(p.radios()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const changes = record(p.element, 'change');
  choose(p.which(), 'hold');
  expect([p.show, changes, p.set]).toEqual([[{ gesture: 'hold' }], [], []]);
});

test('each gesture has its own list, with what it does now first', async () => {
  const p = await part(LAMP, lamp);
  expect(labels(p)).toEqual(['Aan of uit (zoals nu)', 'Het venster openen', 'Een flow starten', 'Naar een dashboard of kamer', 'Een pop-up openen', 'Niets']);
  p.element.gesture = 'hold';
  await p.flush();
  expect(labels(p)).toEqual(['Zoals nu: het venster; op de telefoon dimt hij', 'Het venster openen, niet dimmen', 'Aan of uit', 'Een pop-up openen', 'Een flow starten', 'Naar een dashboard of kamer', 'Niets']);
  p.element.gesture = 'double';
  await p.flush();
  expect(labels(p)).toEqual(['Niets (zoals nu)', 'Het venster openen', 'Aan of uit', 'Een pop-up openen', 'Een flow starten', 'Naar een dashboard of kamer']);
  expect(p.radios().value).toBe('default');
});

test('a choice is reported with its gesture, as now as nothing stored, and a choice with a list of its own is asked for', async () => {
  const p = await part(LAMP, lamp, { hold: { do: 'nothing' }, double: { do: 'self' } }, { gesture: 'hold' });
  expect(p.radios().value).toBe('nothing');
  choose(p.radios(), 'self');
  choose(p.radios(), 'open');
  choose(p.radios(), 'default');
  p.element.gesture = 'double';
  await p.flush();
  expect(p.radios().value).toBe('self');
  choose(p.radios(), 'default');
  p.element.gesture = 'tap';
  await p.flush();
  choose(p.radios(), 'nothing');
  expect(p.set).toEqual([
    { gesture: 'hold', action: { do: 'self' } }, { gesture: 'hold', action: { do: 'open' } }, { gesture: 'hold', action: null },
    { gesture: 'double', action: null }, { gesture: 'tap', action: { do: 'nothing' } },
  ]);
  for (const what of ['flow', 'place', 'popup']) choose(p.radios(), what);
  expect(p.pick).toEqual([{ gesture: 'tap', what: 'flow' }, { gesture: 'tap', what: 'place' }, { gesture: 'tap', what: 'popup' }]);
  expect(p.set).toHaveLength(5);
});

test('what is chosen out of a list stands under it and can be changed, for the gesture that is shown', async () => {
  const p = await part(LAMP, lamp, { hold: POPUP }, { gesture: 'hold' });
  expect(p.radios().value).toBe('popup');
  expect(deepText(deep(p.element, '.chosen .grow'))).toBe('Overzicht · Verlichting');
  deep(p.element, '.chosen mh-button').click();
  expect(p.pick).toEqual([{ gesture: 'hold', what: 'popup' }]);
  p.element.gesture = 'tap';
  await p.flush();
  expect(p.element.shadowRoot!.querySelector('.chosen')).toBeNull();
});

test('one sentence each says what the other two gestures do', async () => {
  const p = await part(PLUG, plug, { hold: POPUP });
  expect(p.help()).toBe('Vasthouden: Verlichting openen. Dubbeltik: niets.');
  p.element.gesture = 'hold';
  await p.flush();
  expect(p.help()).toBe('Tik: aan of uit. Dubbeltik: niets.');
  p.element.gesture = 'double';
  await p.flush();
  expect(p.help()).toBe('Tik: aan of uit. Vasthouden: Verlichting openen.');
  const english = await part(PLUG, plug, { hold: POPUP }, { t: createTranslate('en') });
  expect(english.help()).toBe('Hold: open Verlichting. Double tap: nothing.');
});

test('a lamp says that holding no longer dims it as soon as holding does something else, and not while it still does', async () => {
  const says = async (spec: DeviceTileSpec, of: Device, hold?: GestureAction, gesture: Gesture = 'hold') => {
    const p = await part(spec, of, hold ? { hold } : {}, { gesture });
    const found = p.help().includes(t('gesture.noDim'));
    document.body.replaceChildren();
    return found;
  };
  expect(await says(LAMP, lamp)).toBe(false);
  for (const hold of [{ do: 'open' }, { do: 'self' }, { do: 'nothing' }, POPUP, FLOW] as const) expect([hold.do, await says(LAMP, lamp, hold)]).toEqual([hold.do, true]);
  // what is gone leaves holding as it was, and so it dims
  expect(await says(LAMP, lamp, { do: 'board', boardId: 'own:gone' })).toBe(false);
  // it is said where holding is chosen, and of a lamp that dims only
  expect(await says(LAMP, lamp, { do: 'nothing' }, 'double')).toBe(false);
  expect(await says(PLUG, plug, { do: 'nothing' })).toBe(false);
});

test('a double tap says that a tap waits for it, as long as there is one', async () => {
  const p = await part(PLUG, plug, { double: { do: 'self' } }, { gesture: 'double' });
  expect(p.help()).toBe('Tik: aan of uit. Vasthouden: het venster openen. Met een dubbeltik wacht een gewone tik heel even.');
  const none = await part(PLUG, plug, {}, { gesture: 'double' });
  expect(none.help()).not.toContain('wacht');
});

test('a stored choice that has no line of its own is shown as what it does', async () => {
  const shown = async (spec: DeviceTileSpec, of: Device, actions: Actions, gesture: Gesture) => (await part(spec, of, actions, { gesture })).radios().value;
  // holding opens the window by itself, so of a tile that does not dim that is no other choice
  expect(await shown(PLUG, plug, { hold: { do: 'open' } }, 'hold')).toBe('default');
  expect(await shown(LAMP, lamp, { hold: { do: 'open' } }, 'hold')).toBe('open');
  expect(await shown(PLUG, plug, { double: { do: 'nothing' } }, 'double')).toBe('default');
  // on or off is never there for a lock, however it came to be stored: then the window opens
  expect(await shown(LOCK, guards.lock, { hold: { do: 'self' } }, 'hold')).toBe('default');
  expect(await shown(LOCK, guards.lock, { double: { do: 'self' } }, 'double')).toBe('open');
  expect(await shown(LOCK, guards.lock, { tap: { do: 'open' } }, 'tap')).toBe('default');
});

test('of what is guarded no gesture has on or off in its list, and a note with a lock on it says why', async () => {
  const kinds: [Device, string, string][] = [
    [guards.lock, 'lock', 'Een slot gaat nooit open of dicht'], [guards.garage, 'door', 'Een garagedeur gaat nooit open of dicht'],
    [guards.alarm, 'alarm', 'Een alarm gaat nooit aan of uit'], [oven, 'other', 'Dit apparaat schakelt nooit'],
  ];
  for (const [of, kind, text] of kinds) {
    expect(guardKind(of)).toBe(kind);
    for (const gesture of ['tap', 'hold', 'double'] as const) {
      const p = await part({ ...LOCK, deviceId: of.id }, of, {}, { gesture });
      expect([kind, gesture, (p.guard() as unknown as { icon: string }).icon]).toEqual([kind, gesture, 'lock']);
      expect(p.guard()!.textContent).toContain(text);
      expect(labels(p).some((label) => /aan of uit|indrukken/i.test(label))).toBe(false);
      document.body.replaceChildren();
    }
  }
  expect([guardKind(lamp), guardKind(undefined)]).toEqual([null, null]);
  expect((await part(LAMP, lamp)).guard()).toBeNull();
});

test('a car with a lock is no lock: whatever of it switches, no gesture does', () => {
  expect(guardKind(guards.car)).toBe('other');
});

test('a device with a lock against children is no lock: it is what it is without it, and a flow on it still asks', async () => {
  const kinds = { washer: 'other', oven: 'other', fridge: 'other', evcharger: 'other', heater: 'child', thermostat: 'child', socket: 'child', light: 'child' } as const;
  for (const [deviceClass, kind] of Object.entries(kinds)) {
    expect([deviceClass, guardKind(device({ id: deviceClass, deviceClass, caps: [onoff, childLock] }))]).toEqual([deviceClass, kind]);
  }
  expect(guardKind(heating.childLock)).toBe('child');
  // also where nobody says what it is but what it can do: the dashboard shows this as a washing machine
  const wash = ['operational_state', 'laundry_washer_program'].map((id) => cap(id, { type: 'enum', value: null, options: [{ id: 'a', title: 'A' }] }));
  expect(guardKind(device({ id: 'wash', deviceClass: 'other', caps: [onoff, childLock, ...wash] }))).toBe('other');
  // what does let somebody in stays what it is, whatever the class and the value
  expect([guards.asSensor, guards.custom, guards.lockMode, guards.garageBusy, guards.garageAsCover, guards.alarmAsSensor].map(guardKind)).toEqual(['lock', 'lock', 'lock', 'door', 'door', 'alarm']);
  const relay = device({ id: 'relay', deviceClass: 'socket', caps: [cap('garagedoor_closed', { type: 'boolean', setable: true, value: true })] });
  const mode = device({ id: 'mode', deviceClass: 'other', caps: [cap('lock_mode', { type: 'enum', setable: true, value: null })] });
  expect([relay, mode].map(guardKind)).toEqual(['door', 'lock']);

  const washer = device({ id: 'washer', deviceClass: 'washer', caps: [onoff, childLock] });
  expect((await part({ ...LOCK, kind: 'appliance', deviceId: 'washer' }, washer)).guard()!.textContent).toBe(t('gesture.guarded.other'));
  document.body.replaceChildren();
  // a tap on this plug switches it, so it is not said that nothing does; holding and a double tap never do
  const safe = device({ ...plug, caps: [onoff, childLock] });
  for (const gesture of ['tap', 'hold', 'double'] as const) {
    const p = await part(PLUG, safe, { [gesture]: FLOW }, { gesture });
    expect([gesture, p.guard(), p.radios().options.some(({ id }) => id === 'self')]).toEqual([gesture, null, false]);
    expect(p.help()).not.toContain(t('smart.tap.flowHelp'));
    document.body.replaceChildren();
  }
  expect(labels(await part(PLUG, safe))[0]).toBe('Aan of uit (zoals nu)');
  document.body.replaceChildren();
  expect((await part({ kind: 'climate', id: 't', deviceId: 'child', size: 'single' }, heating.childLock)).guard()).toBeNull();
});

test('a tile that presses a button of a guarded device is not said never to do that', async () => {
  const charger = device({ id: 'charger', deviceClass: 'evcharger', caps: [cap('evcharger_charging', { type: 'boolean', setable: true, value: true }), cap('button.light', { type: 'boolean', getable: false, setable: true })] });
  const p = await part({ kind: 'button', id: 't', deviceId: 'charger', size: 'single', capabilityId: 'button.light' }, charger);
  expect([guardKind(charger), labels(p)[0], p.guard()]).toEqual(['other', 'Indrukken (zoals nu)', null]);
});

test('a tile that switches something else of an alarm is not said never to go on or off with a tap', async () => {
  const state = cap('homealarm_state', { type: 'enum', setable: true, value: 'disarmed', options: ['armed', 'disarmed'].map((id) => ({ id, title: id })) });
  const siren = device({ id: 'siren', deviceClass: 'siren', caps: [state, onoff] });
  const p = await part({ ...PLUG, deviceId: 'siren' }, siren);
  expect([guardKind(siren), labels(p)[0], p.guard()]).toEqual(['alarm', 'Aan of uit (zoals nu)', null]);
  document.body.replaceChildren();
  expect((await part({ ...LOCK, deviceId: 'siren' }, siren)).guard()!.textContent).toBe(t('gesture.guarded.alarm'));
});

test('a flow on a guarded device says that holding starts it at once where holding does, and otherwise only that it asks', async () => {
  const [held, asks] = [t('smart.tap.guardedHelp'), t('smart.tap.asksHelp')];
  const OTHER = { ...FLOW, flowId: 'f-2' } as const;
  const more: Places = { ...places, flows: [flow, { ...flow, id: 'f-2', name: 'Welterusten' }] };
  const said = async (actions: Actions, gesture: Gesture, props: Record<string, unknown> = {}) => {
    const chosen = { ...LOCK, ...actions };
    const p = await part(LOCK, guards.lock, actions, { gesture, gestures: gesturesOf(chosen, tileView(chosen, guards.lock, t), guards.lock, more), ...props });
    const text = p.help();
    document.body.replaceChildren();
    expect(text).not.toContain(t('smart.tap.flowHelp'));
    return [held, asks].map((sentence) => text.split(sentence).length - 1);
  };
  const ONLY_HELD = [1, 0];
  const ONLY_ASKS = [0, 1];
  expect(await said({ tap: FLOW }, 'tap')).toEqual(ONLY_HELD);
  expect(await said({ hold: FLOW }, 'hold')).toEqual(ONLY_HELD);
  expect(await said({ tap: FLOW, hold: FLOW }, 'tap')).toEqual(ONLY_HELD);
  expect(await said({ tap: FLOW, double: FLOW }, 'double')).toEqual(ONLY_HELD);
  // holding opens the window, does nothing or starts another one
  expect(await said({ double: FLOW }, 'double')).toEqual(ONLY_ASKS);
  for (const hold of [{ do: 'nothing' }, { do: 'open' }, POPUP, OTHER] as const) for (const gesture of ['tap', 'double'] as const) {
    expect([hold.do, gesture, await said({ [gesture]: FLOW, hold }, gesture)]).toEqual([hold.do, gesture, ONLY_ASKS]);
  }
  expect(await said({ tap: OTHER, double: FLOW }, 'double')).toEqual(ONLY_ASKS);
  // of a flow that is gone holding opens the window
  const gone = { ...FLOW, flowId: 'f-9' } as const;
  expect(await said({ tap: gone }, 'tap')).toEqual(ONLY_ASKS);
  expect(await said({ tap: gone }, 'tap', { tapOnly: true })).toEqual(ONLY_ASKS);
  expect(await said({ hold: gone }, 'hold')).toEqual(ONLY_ASKS);
});

test('holding a guarded device starts the flow under its tap, and of what is not guarded a tap starts it at once', async () => {
  const asks = t('smart.tap.guardedHelp');
  // holding starts the flow under the tap of a lock, also without a choice of its own
  const held = await part(LOCK, guards.lock, { tap: FLOW }, { gesture: 'hold' });
  expect(held.radios().options[0]!.label).toBe('Avondsfeer starten (zoals nu)');
  expect([held.radios().value, held.help().includes(asks)]).toEqual(['default', true]);
  document.body.replaceChildren();
  expect((await part(LOCK, guards.lock, { tap: { do: 'nothing' } })).help()).not.toContain(asks);
  document.body.replaceChildren();
  // of what is not guarded a tap starts it at once
  const free = await part(PLUG, plug, { tap: FLOW });
  expect(free.help()).toContain(t('smart.tap.flowHelp'));
  expect(free.help()).not.toContain(asks);
});

test('of what is not guarded it is said for holding and a double tap too that a flow starts at once, also one that opens a lock', async () => {
  const [once, tap] = [t('gesture.flowHelp'), t('smart.tap.flowHelp')];
  for (const gesture of ['hold', 'double'] as const) {
    const help = (await part(PLUG, plug, { [gesture]: FLOW }, { gesture })).help();
    expect([gesture, help.split(once).length - 1, help.includes(tap)]).toEqual([gesture, 1, false]);
    // of another choice, and of a flow under the tap, it is not said here
    for (const actions of [{ [gesture]: POPUP }, { tap: FLOW }]) expect((await part(PLUG, plug, actions, { gesture })).help()).not.toContain(once);
    // a lock asks first, and says so
    expect((await part(LOCK, guards.lock, { [gesture]: FLOW }, { gesture })).help()).not.toContain(once);
    document.body.replaceChildren();
  }
  expect((await part(PLUG, plug, { tap: FLOW })).help()).not.toContain(once);
});

test('a flow without a name under the tap of a lock is still what holding starts', async () => {
  for (const name of ['', '  ']) {
    const chosen = { ...LOCK, tap: FLOW };
    const all = gesturesOf(chosen, tileView(chosen, guards.lock, t), guards.lock, { ...places, flows: [{ ...flow, name }] });
    const p = await part(LOCK, guards.lock, { tap: FLOW }, { gesture: 'hold', gestures: all });
    expect([name, labels(p)[0], p.help().includes(t('smart.tap.guardedHelp'))]).toEqual([name, 'Naamloze flow starten (zoals nu)', true]);
    document.body.replaceChildren();
  }
});

test('without the right to start flows no gesture can start one, and why is said', async () => {
  for (const gesture of ['tap', 'hold', 'double'] as const) {
    const p = await part(LAMP, lamp, {}, { gesture, canFlows: false, flowsNote: 'Deze sleutel mag geen flows starten.' });
    expect(p.radios().options.filter(({ disabled }) => disabled).map(({ id }) => id)).toEqual(['flow']);
    expect(p.help()).toContain('Deze sleutel mag geen flows starten.');
    document.body.replaceChildren();
  }
});

test('where only the tap can be chosen there is no choice of a gesture, and nothing is said of a double tap', async () => {
  const p = await part(LAMP, lamp, {}, { tapOnly: true, gesture: 'hold' });
  expect(p.element.shadowRoot!.querySelector('mh-choice-group')).toBeNull();
  expect(labels(p)[0]).toBe('Aan of uit (zoals nu)');
  expect(p.help()).toBe('Vasthouden: het venster openen.');
  const lock = await part(LOCK, guards.lock, { tap: FLOW }, { tapOnly: true });
  expect(lock.guard()).toBeNull();
  // there holding starts the flow, so it does not open the window
  expect(lock.help()).toBe(t('smart.tap.guardedHelp'));
});

test('the arrow keys go through the gestures and keep the focus, so the list is one Tab further', async () => {
  const p = await part(PLUG, plug);
  p.element.addEventListener('show-gesture', (event) => { p.element.gesture = (event as CustomEvent<{ gesture: Gesture }>).detail.gesture; });
  const at = () => (p.which().shadowRoot!.activeElement as HTMLElement | null)?.dataset.id;
  deep(p.which(), '[data-id="tap"]').focus();
  const seen: unknown[] = [];
  for (let i = 0; i < 3; i += 1) {
    key(p.which().shadowRoot!.activeElement!, 'ArrowRight');
    await p.flush();
    seen.push([at(), p.element.gesture, labels(p)[0]]);
  }
  expect(seen).toEqual([['hold', 'hold', 'Zoals nu: het venster'], ['double', 'double', 'Niets (zoals nu)'], ['tap', 'tap', 'Aan of uit (zoals nu)']]);
});
