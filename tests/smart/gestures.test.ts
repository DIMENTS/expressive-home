import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec, GestureAction, TapAction } from '../../src/dashboard/types';
import type { Device, Flow } from '../../src/homey/types';
import { createTranslate, t } from '../../src/i18n';
import { ROOMS_ID } from '../../src/layout/types';
import { carriedOut, dimsByHolding, gestureHelp, gestureMenu, gestureWords, gesturesOf, holdMs, type Gesture, type GestureDecision, type Gestures, type How } from '../../src/smart/gestures';
import { guardedDevice, tapDecision, type Places } from '../../src/smart/tap';
import { tileView, type TileView } from '../../src/ui/model/tile-view';
import { HOLD_GO_MS } from '../../src/ui/parts/hold-button';
import { LONG_PRESS_MS } from '../../src/ui/parts/long-press';
import { cap, device } from '../helpers/build';
import { guards } from '../helpers/devices';

const en = createTranslate('en');

const onoff = cap('onoff', { type: 'boolean', setable: true, value: true });
const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [onoff, cap('dim', { setable: true, min: 0, max: 1, value: 0.4 })] });
const plug = device({ id: 'plug', name: 'Radio', deviceClass: 'socket', caps: [onoff] });
const scene = device({ id: 'scene', name: 'Filmavond', deviceClass: 'button', caps: [cap('button', { type: 'boolean', getable: false, setable: true })] });
const air = device({ id: 'air', name: 'Lucht', deviceClass: 'sensor', caps: [cap('measure_co2', { units: 'ppm', value: 700 })] });

/** One of each kind of tile, with its device. */
const TILES: Record<string, { spec: DeviceTileSpec; device: Device }> = {
  lamp: { spec: { kind: 'light', id: 't', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, device: lamp },
  switch: { spec: { kind: 'switch', id: 't', deviceId: 'plug', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null }, device: plug },
  button: { spec: { kind: 'button', id: 't', deviceId: 'scene', size: 'single', capabilityId: 'button' }, device: scene },
  sensor: { spec: { kind: 'sensor', id: 't', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false }, device: air },
  lock: { spec: { kind: 'guard', id: 't', deviceId: 'lock', size: 'single' }, device: guards.lock },
  'garage door': { spec: { kind: 'guard', id: 't', deviceId: 'garage', size: 'single' }, device: guards.garage },
  // the button of an alarm: a tile that is pressed, of a device that is guarded
  'button of an alarm': { spec: { kind: 'button', id: 't', deviceId: 'alarm2', size: 'single', capabilityId: 'button' }, device: guards.alarmAsSensor },
};
const GUARDED = ['lock', 'garage door', 'button of an alarm'];

const flow: Flow = { id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true };
const places: Places = {
  boards: [{ id: 'own:living', name: 'Woonkamer' }, { id: ROOMS_ID, name: 'Kamers' }], flows: [flow], zones: { kitchen: 'Keuken' },
  popup: (target) => ('boardId' in target && target.boardId === 'own:living' ? (target.sectionId === undefined ? 'Woonkamer' : 'Verlichting') : null),
};
const withoutRooms: Places = { ...places, boards: places.boards.filter(({ id }) => id !== ROOMS_ID) };

const CHOICES = {
  self: { do: 'self' }, open: { do: 'open' }, nothing: { do: 'nothing' },
  flow: { do: 'flow', flowId: 'f-1', flowKind: 'flow' }, 'flow gone': { do: 'flow', flowId: 'f-9', flowKind: 'flow' },
  board: { do: 'board', boardId: 'own:living' }, 'board gone': { do: 'board', boardId: 'own:gone' },
  rooms: { do: 'rooms' }, 'rooms gone': { do: 'rooms' }, room: { do: 'room', zoneId: 'kitchen' }, 'room gone': { do: 'room', zoneId: 'attic' },
  popup: { do: 'popup', boardId: 'own:living', sectionId: 'own:lamps' }, 'popup gone': { do: 'popup', boardId: 'own:gone' },
} as const satisfies Record<string, GestureAction>;
type Choice = keyof typeof CHOICES;

interface Own { tap?: Choice; hold?: Choice; double?: Choice }
/** The gestures of one of the tiles with these choices. */
function gestures(tile: string, own: Own = {}, red = false): Gestures {
  const { spec, device: of } = TILES[tile]!;
  const chosen: DeviceTileSpec = {
    ...spec, ...(own.tap ? { tap: CHOICES[own.tap] as TapAction } : {}), ...(own.hold ? { hold: CHOICES[own.hold] } : {}), ...(own.double ? { double: CHOICES[own.double] } : {}),
  };
  const view: TileView = { ...tileView(chosen, of, t), ...(red ? { state: 'danger' as const } : {}) };
  return gesturesOf(chosen, view, of, Object.values(own).includes('rooms gone') ? withoutRooms : places);
}

/** What happens, in a word or two: "go flow", "ask flow", "window", "none". */
function happens(all: Gestures, gesture: Gesture, how: How): string {
  const done = carriedOut(gesture, how, all);
  if (done.do === 'window' || done.do === 'none') return done.do;
  return `${done.do} ${done.what.do === 'self' ? done.what.what : done.what.do === 'board' ? done.what.kind : done.what.do}`;
}

/**
 * What a choice does, one row each, for the gesture it is made for: a tap, holding, a right click, a double tap, that of
 * holding chosen in the menu, that of a double tap chosen there; and how long holding takes.
 */
function row(tile: string, choice: Choice | null, red: boolean): string {
  const tap = choice === 'self' ? '-' : happens(gestures(tile, choice ? { tap: choice } : {}, red), 'tap', 'press');
  const hold = gestures(tile, choice ? { hold: choice } : {}, red);
  const double = gestures(tile, choice ? { double: choice } : {}, red);
  return [tap, happens(hold, 'hold', 'press'), happens(hold, 'hold', 'menu'), happens(double, 'double', 'press'), happens(hold, 'hold', 'choice'), happens(double, 'double', 'choice'), holdMs(hold)].join(' | ');
}

/** What is the same on every tile: what switches and starts nothing, and what is gone. */
const EVERYWHERE: Partial<Record<Choice | 'none', string>> = {
  none: 'go default | window | window | none | window | none | 500',
  open: 'window | window | window | window | window | window | 500',
  nothing: 'none | none | none | none | none | none | 500',
  'flow gone': 'window | window | window | window | window | window | 500',
  board: 'go board | go board | go board | go board | go board | go board | 500',
  'board gone': 'go default | window | window | none | window | none | 500',
  rooms: 'go rooms | go rooms | go rooms | go rooms | go rooms | go rooms | 500',
  'rooms gone': 'go default | window | window | none | window | none | 500',
  room: 'go room | go room | go room | go room | go room | go room | 500',
  'room gone': 'go default | window | window | none | window | none | 500',
  popup: 'go popup | go popup | go popup | go popup | go popup | go popup | 500',
  'popup gone': 'go popup-gone | go popup-gone | go popup-gone | go popup-gone | go popup-gone | go popup-gone | 500',
};
const FLOW = 'go flow | go flow | go flow | go flow | go flow | go flow | 500';
/** On a guarded device holding it to the end starts a flow; a right click is no holding, and the rest asks. */
const GUARDED_FLOW = 'ask flow | go flow | window | ask flow | ask flow | ask flow | 800';
const always = (what: string): string => `- | ${`${what} | `.repeat(5)}500`;
const SELF: Record<string, string> = {
  lamp: always('go toggle'), switch: always('go toggle'), button: always('go press'), sensor: always('window'),
  lock: always('window'), 'garage door': always('window'), 'button of an alarm': always('window'),
};
/** A red tile: every gesture with a choice of its own opens the window, one without does what it did. */
const RED = 'window | window | window | window | window | window | 500';

describe.each(Object.keys(TILES))('%s', (tile) => {
  test.each(['none', ...Object.keys(CHOICES)] as (Choice | 'none')[])('%s', (choice) => {
    const own = choice === 'none' ? null : choice;
    const expected = choice === 'self' ? SELF[tile] : choice === 'flow' ? (GUARDED.includes(tile) ? GUARDED_FLOW : FLOW) : EVERYWHERE[choice];
    expect([choice, row(tile, own, false)]).toEqual([choice, expected]);
    expect([choice, 'red', row(tile, own, true)]).toEqual([choice, 'red', own === null ? EVERYWHERE.none : choice === 'self' ? always('window') : RED]);
  });
});

test('the tap is the tap there was, and without a choice nothing is the tile’s own', () => {
  for (const [name, { spec, device: of }] of Object.entries(TILES)) {
    const all = gesturesOf(spec, tileView(spec, of, t), of, places);
    expect([name, all]).toEqual([name, { tap: { do: 'default' }, hold: { do: 'default' }, double: { do: 'nothing' }, own: false, self: tileView(spec, of, t).tap, dims: name === 'lamp' }]);
    for (const tap of Object.values(CHOICES)) {
      if (tap.do === 'self') continue;
      const tapped: DeviceTileSpec = { ...spec, tap };
      const found = gesturesOf(tapped, tileView(tapped, of, t), of, places);
      expect([name, tap, found.tap, found.own]).toEqual([name, tap, tapDecision(tapped, tileView(tapped, of, t), of, places), false]);
    }
  }
  expect([gestures('lamp', { hold: 'nothing' }).own, gestures('lamp', { double: 'popup' }).own, gestures('lamp', { hold: 'board gone' }).own]).toEqual([true, true, true]);
});

test('on a lamp a tap, holding and a double tap can each do something else', () => {
  const all = gestures('lamp', { tap: 'board', hold: 'popup', double: 'self' });
  expect([happens(all, 'tap', 'press'), happens(all, 'hold', 'press'), happens(all, 'double', 'press')]).toEqual(['go board', 'go popup', 'go toggle']);
});

test('a flow under the tap of a lock starts by holding it, as long as holding has no choice of its own', () => {
  for (const tile of GUARDED) {
    const asNow = gestures(tile, { tap: 'flow' });
    expect([happens(asNow, 'tap', 'press'), happens(asNow, 'hold', 'press'), happens(asNow, 'hold', 'menu'), happens(asNow, 'hold', 'choice'), happens(asNow, 'double', 'press'), holdMs(asNow)])
      .toEqual(['ask flow', 'go flow', 'window', 'ask flow', 'none', HOLD_GO_MS]);
    // neither does a double tap of its own, or a dashboard that is gone, take that away
    for (const own of [{ double: 'popup' }, { hold: 'board gone' }] as Own[]) {
      const all = gestures(tile, { tap: 'flow', ...own });
      expect([own, happens(all, 'hold', 'press'), happens(all, 'hold', 'menu'), holdMs(all)]).toEqual([own, 'go flow', 'window', HOLD_GO_MS]);
    }
    const none = gestures(tile, { tap: 'flow', hold: 'nothing' });
    expect([happens(none, 'tap', 'press'), happens(none, 'hold', 'press'), happens(none, 'hold', 'menu'), holdMs(none)]).toEqual(['ask flow', 'none', 'none', LONG_PRESS_MS]);
    const window = gestures(tile, { tap: 'flow', hold: 'open' });
    expect([happens(window, 'hold', 'press'), holdMs(window)]).toEqual(['window', LONG_PRESS_MS]);
    // in alarm holding shows the alarm
    const red = gestures(tile, { tap: 'flow' }, true);
    expect([happens(red, 'tap', 'press'), happens(red, 'hold', 'press'), holdMs(red)]).toEqual(['window', 'window', LONG_PRESS_MS]);
  }
  // an ordinary lamp with a flow under its tap opens its window by holding, as it did
  const lampFlow = gestures('lamp', { tap: 'flow' });
  expect([happens(lampFlow, 'tap', 'press'), happens(lampFlow, 'hold', 'press'), holdMs(lampFlow)]).toEqual(['go flow', 'window', LONG_PRESS_MS]);
});

test('nothing of a guarded device switches, and no flow on it starts, without holding it to the end or a question', () => {
  const some = [undefined, ...Object.keys(CHOICES)] as (Choice | undefined)[];
  const wrong: unknown[] = [];
  let seen = 0;
  for (const tile of GUARDED) {
    expect([tile, guardedDevice(TILES[tile]!.device)]).toEqual([tile, true]);
    for (const red of [false, true]) for (const tap of some) for (const hold of some) for (const double of some) {
      if (tap === 'self') continue;
      const all = gestures(tile, { ...(tap ? { tap } : {}), ...(hold ? { hold } : {}), ...(double ? { double } : {}) }, red);
      if ([all.hold.do, all.double.do].includes('self')) wrong.push([tile, red, tap, hold, double]);
      for (const gesture of ['tap', 'hold', 'double'] as const) for (const how of ['press', 'menu', 'choice'] as const) {
        const done = carriedOut(gesture, how, all);
        seen += 1;
        if (done.do !== 'go') continue;
        const starts = done.what.do === 'self' || done.what.do === 'flow';
        if (starts && !(gesture === 'hold' && how === 'press' && done.what.do === 'flow' && holdMs(all) === HOLD_GO_MS)) wrong.push([tile, red, tap, hold, double, gesture, how]);
      }
    }
  }
  expect(wrong).toEqual([]);
  expect(seen).toBe(3 * 2 * 13 * 14 * 14 * 9);
});

test('a lamp that cannot be switched now opens its window, whatever gesture would switch it', () => {
  const { spec } = TILES.lamp!;
  const away = { ...lamp, available: false };
  const chosen: DeviceTileSpec = { ...spec, hold: { do: 'self' }, double: { do: 'self' } };
  expect(gesturesOf(chosen, tileView(chosen, away, t), away, places)).toMatchObject({ hold: { do: 'open' }, double: { do: 'open' }, self: 'open' });
  expect(gesturesOf(chosen, tileView(chosen, undefined, t), undefined, places)).toMatchObject({ hold: { do: 'open' }, double: { do: 'open' }, dims: false });
});

test('holding dims a lamp of which the brightness can be set, and nothing else', () => {
  const { spec } = TILES.lamp!;
  const fixed = device({ id: 'lamp', deviceClass: 'light', caps: [onoff, cap('dim', { value: 0.4 })] });
  expect([dimsByHolding(spec, lamp), dimsByHolding(spec, fixed), dimsByHolding(spec, undefined)]).toEqual([true, false, false]);
  expect(Object.entries(TILES).filter(([, one]) => dimsByHolding(one.spec, one.device)).map(([name]) => name)).toEqual(['lamp']);
});

// ----- in words -----

test('what a gesture does, in the middle of a sentence and as a line of the menu', () => {
  const words = (what: GestureDecision) => [gestureWords(what, t, 'line'), gestureWords(what, t, 'menu'), gestureWords(what, en, 'line'), gestureWords(what, en, 'menu')];
  const { hold: popup } = gestures('lamp', { hold: 'popup' });
  const { hold: start } = gestures('lamp', { hold: 'flow' });
  expect(words({ do: 'self', what: 'toggle' })).toEqual(['aan of uit', 'Aan of uit', 'on or off', 'On or off']);
  expect(words({ do: 'self', what: 'press' })).toEqual(['indrukken', 'Indrukken', 'press', 'Press']);
  expect(words({ do: 'open' })).toEqual(['het venster openen', 'Het venster openen', 'open the window', 'Open the window']);
  expect(words({ do: 'default' })).toEqual(words({ do: 'open' }));
  expect(words({ do: 'nothing' })).toEqual(['niets', 'Niets', 'nothing', 'Nothing']);
  expect(words(popup)).toEqual(['Verlichting openen', 'Verlichting openen', 'open Verlichting', 'open Verlichting']);
  expect(words(start)).toEqual(['Avondsfeer starten', 'Avondsfeer starten', 'start Avondsfeer', 'start Avondsfeer']);
  expect(words(gestures('lamp', { hold: 'room' }).hold)[0]).toBe('Keuken openen');
  expect(words({ do: 'popup-gone', target: { boardId: 'own:gone' } })[0]).toBe('een pop-up die er niet meer is');
});

test('a sentence for the other two gestures', () => {
  const popup = gestures('lamp', { hold: 'popup' });
  expect(gestureHelp(popup, t)).toBe('Vasthouden: Verlichting openen. Dubbeltik: niets.');
  expect(gestureHelp(popup, en)).toBe('Hold: open Verlichting. Double tap: nothing.');
  expect(gestureHelp(popup, t, 'hold')).toBe('Tik: aan of uit. Dubbeltik: niets.');
  expect(gestureHelp(popup, en, 'hold')).toBe('Tap: on or off. Double tap: nothing.');
  expect(gestureHelp(popup, t, 'double')).toBe('Tik: aan of uit. Vasthouden: Verlichting openen.');
  expect(gestureHelp(gestures('button'), t, 'double')).toBe('Tik: indrukken. Vasthouden: het venster openen.');
  expect(gestureHelp(gestures('lock', { double: 'popup' }), t, 'double')).toBe('Tik: het venster openen. Vasthouden: het venster openen.');
});

test('a flow without a name is called that, in a sentence and in a menu', () => {
  for (const name of ['', ' ']) {
    const what: GestureDecision = { do: 'flow', flowId: 'f-1', flowKind: 'flow', name, guarded: false };
    expect([gestureWords(what, t, 'line'), gestureWords(what, en, 'menu')]).toEqual(['Naamloze flow starten', 'start Unnamed flow']);
  }
});

test('what is said of holding is what it does: dimming a lamp as well, and the flow under the tap of a lock', () => {
  expect(gestureHelp(gestures('lamp'), t)).toBe('Vasthouden: het venster openen; op de telefoon dimt hij. Dubbeltik: niets.');
  expect(gestureHelp(gestures('lamp', { hold: 'board gone' }), t)).toBe('Vasthouden: het venster openen; op de telefoon dimt hij. Dubbeltik: niets.');
  // with the window chosen it no longer dims
  expect(gestureHelp(gestures('lamp', { hold: 'open' }), t)).toBe('Vasthouden: het venster openen. Dubbeltik: niets.');
  expect(gestureHelp(gestures('switch'), t)).toBe('Vasthouden: het venster openen. Dubbeltik: niets.');
  expect(gestureHelp(gestures('lock', { tap: 'flow', double: 'board' }), t)).toBe('Vasthouden: Avondsfeer starten. Dubbeltik: Woonkamer openen.');
  expect(gestureHelp(gestures('lock', { tap: 'flow', hold: 'nothing' }), t)).toBe('Vasthouden: niets. Dubbeltik: niets.');
  expect(gestureHelp(gestures('lamp', { tap: 'flow' }), t)).toBe('Vasthouden: het venster openen; op de telefoon dimt hij. Dubbeltik: niets.');
});

test('the menu has the window, and what holding and a double tap do besides', () => {
  const lines = (all: Gestures, language = t) => gestureMenu(all, language).map(({ id, label }) => [id, label]);
  expect(lines(gestures('lamp', { hold: 'popup', double: 'self' }))).toEqual([['window', 'Het venster openen'], ['hold', 'Vasthouden: Verlichting openen'], ['double', 'Dubbeltik: Aan of uit']]);
  expect(lines(gestures('lamp', { hold: 'popup', double: 'self' }), en)).toEqual([['window', 'Open the window'], ['hold', 'Hold: open Verlichting'], ['double', 'Double tap: On or off']]);
  // what does nothing is not in it, nor the window a second time
  expect(lines(gestures('lamp', { hold: 'nothing' }))).toEqual([['window', 'Het venster openen']]);
  expect(lines(gestures('lamp', { hold: 'open', double: 'open' }))).toEqual([['window', 'Het venster openen']]);
  expect(lines(gestures('lamp', { double: 'board' }))).toEqual([['window', 'Het venster openen'], ['double', 'Dubbeltik: Woonkamer openen']]);
  expect(lines(gestures('lamp', { hold: 'popup', double: 'self' }, true))).toEqual([['window', 'Het venster openen']]);
  expect(lines(gestures('lock', { hold: 'self', double: 'self' }))).toEqual([['window', 'Het venster openen']]);
  // a pop-up that is gone is in it: choosing it says so
  expect(lines(gestures('lamp', { double: 'popup gone' }))).toEqual([['window', 'Het venster openen'], ['double', 'Dubbeltik: een pop-up die er niet meer is']]);
  // the flow that holding a lock starts is in it: chosen here it asks
  const lock = gestures('lock', { tap: 'flow', double: 'popup' });
  expect(lines(lock)).toEqual([['window', 'Het venster openen'], ['hold', 'Vasthouden: Avondsfeer starten'], ['double', 'Dubbeltik: Verlichting openen']]);
  expect(happens(lock, 'hold', 'choice')).toBe('ask flow');
});
