import { expect, test } from 'vitest';
import type { DeviceTileSpec, TapAction } from '../../src/dashboard/types';
import type { Flow } from '../../src/homey/types';
import { t } from '../../src/i18n';
import { ROOMS_ID, roomBoardId } from '../../src/layout/types';
import { tapDecision, tapText, type Places } from '../../src/smart/tap';
import { tileView } from '../../src/ui/model/tile-view';
import { cap, device } from '../helpers/build';
import { guards } from '../helpers/devices';

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const lampTile = (tap?: TapAction): DeviceTileSpec => ({ kind: 'light', id: 't-1', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'onoff', ...(tap ? { tap } : {}) });
const lockTile = (tap?: TapAction): DeviceTileSpec => ({ kind: 'guard', id: 't-2', deviceId: 'lock', size: 'single', ...(tap ? { tap } : {}) });
const evening: Flow = { id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true };
const places: Places = {
  boards: [{ id: 'own:living', name: 'Woonkamer' }, { id: ROOMS_ID, name: 'Kamers' }],
  flows: [evening],
  zones: { kitchen: 'Keuken' },
};
const decide = (spec: DeviceTileSpec, dev = lamp, where = places) => tapDecision(spec, tileView(spec, dev, t), dev, where);

test('without a tap of its own a tile does what it does now', () => {
  expect(decide(lampTile())).toEqual({ do: 'default' });
});

test('the window, nothing, a flow, a dashboard, the rooms and one room', () => {
  expect(decide(lampTile({ do: 'open' }))).toEqual({ do: 'open' });
  expect(decide(lampTile({ do: 'nothing' }))).toEqual({ do: 'nothing' });
  expect(decide(lampTile({ do: 'flow', flowId: 'f-1', flowKind: 'flow' }))).toEqual({ do: 'flow', flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guarded: false });
  expect(decide(lampTile({ do: 'board', boardId: 'own:living' }))).toEqual({ do: 'board', boardId: 'own:living', name: 'Woonkamer', kind: 'board' });
  expect(decide(lampTile({ do: 'rooms' }))).toEqual({ do: 'board', boardId: ROOMS_ID, name: 'Kamers', kind: 'rooms' });
  expect(decide(lampTile({ do: 'room', zoneId: 'kitchen' }))).toEqual({ do: 'board', boardId: roomBoardId('kitchen'), name: 'Keuken', kind: 'room' });
});

test('a flow on a lock, a garage door or an alarm is guarded as the device is', () => {
  expect(decide(lockTile({ do: 'flow', flowId: 'f-1', flowKind: 'flow' }), guards.lock)).toMatchObject({ do: 'flow', guarded: true });
});

test('what is gone falls back: a flow to the window, a dashboard or room to what the tile does now', () => {
  expect(decide(lampTile({ do: 'flow', flowId: 'f-gone', flowKind: 'flow' }))).toEqual({ do: 'open' });
  expect(decide(lampTile({ do: 'board', boardId: 'own:gone' }))).toEqual({ do: 'default' });
  expect(decide(lampTile({ do: 'room', zoneId: 'attic' }))).toEqual({ do: 'default' });
  const noRooms: Places = { ...places, boards: places.boards.filter((board) => board.id !== ROOMS_ID) };
  expect(decide(lampTile({ do: 'rooms' }), lamp, noRooms)).toEqual({ do: 'default' });
  expect(decide(lampTile({ do: 'room', zoneId: 'kitchen' }), lamp, noRooms)).toEqual({ do: 'default' });
});

test('a red tile opens its window, whatever its own tap', () => {
  const smoke = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true }), cap('alarm_tamper', { type: 'boolean', value: true })] });
  const spec = lockTile({ do: 'board', boardId: 'own:living' });
  expect(tileView(spec, smoke, t).state).toBe('danger');
  expect(decide(spec, smoke)).toEqual({ do: 'open' });
});

test('a screen reader hears what a tap does', () => {
  expect(tapText({ do: 'flow', flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guarded: false }, t)).toBe('tik: start Avondsfeer');
  for (const name of ['', '  ']) expect(tapText({ do: 'flow', flowId: 'f-1', flowKind: 'flow', name, guarded: false }, t)).toBe('tik: start Naamloze flow');
  expect(tapText({ do: 'board', boardId: 'own:living', name: 'Woonkamer', kind: 'board' }, t)).toBe('tik: opent dashboard Woonkamer');
  expect(tapText({ do: 'board', boardId: ROOMS_ID, name: 'Kamers', kind: 'rooms' }, t)).toBe('tik: opent Kamers');
  expect(tapText({ do: 'board', boardId: roomBoardId('kitchen'), name: 'Keuken', kind: 'room' }, t)).toBe('tik: opent kamer Keuken');
  expect(tapText({ do: 'open' }, t)).toBe('tik: opent het venster');
  expect(tapText({ do: 'nothing' }, t)).toBe('tik doet niets');
  expect(tapText({ do: 'default' }, t)).toBe('');
});

test('a tap that opens a pop-up is never the tap of the tile itself, so a lamp does not switch', () => {
  for (const target of [{ boardId: 'own:living' }, { boardId: 'own:living', sectionId: 'own:lamps' }, { boardId: 'own:gone' }, { zoneId: 'kitchen' }, { zoneId: 'attic' }]) {
    const decision = decide(lampTile({ do: 'popup', ...target }));
    expect([target, decision.do === 'default']).toEqual([target, false]);
  }
});

// ----- a pop-up -----

const named: Places = { ...places, popup: (target) => ('zoneId' in target ? (target.zoneId === 'kitchen' ? 'Keuken' : null) : target.boardId === 'own:living' ? (target.sectionId === undefined ? 'Woonkamer' : 'Lampen') : null) };

test('a tap opens a pop-up by its name, with nothing but what it shows', () => {
  expect(decide(lampTile({ do: 'popup', boardId: 'own:living', sectionId: 'own:lamps' }), lamp, named)).toEqual({ do: 'popup', target: { boardId: 'own:living', sectionId: 'own:lamps' }, name: 'Lampen' });
  const whole = decide(lampTile({ do: 'popup', boardId: 'own:living' }), lamp, named);
  expect(whole).toEqual({ do: 'popup', target: { boardId: 'own:living' }, name: 'Woonkamer' });
  expect(whole.do === 'popup' && Object.keys(whole.target)).toEqual(['boardId']);
  expect(decide(lampTile({ do: 'popup', zoneId: 'kitchen' }), lamp, named)).toEqual({ do: 'popup', target: { zoneId: 'kitchen' }, name: 'Keuken' });
});

test('a pop-up that is gone, or that nothing here can open, is never the tap of the tile itself', () => {
  const gone = { do: 'popup', boardId: 'own:gone' } as const;
  expect(decide(lampTile(gone), lamp, named)).toEqual({ do: 'popup-gone', target: { boardId: 'own:gone' } });
  expect(decide(lampTile({ do: 'popup', boardId: 'own:living' }))).toEqual({ do: 'popup-gone', target: { boardId: 'own:living' } });
});

test('a red tile opens its window instead of a pop-up, and without a tap of its own does what it did', () => {
  const smoke = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true }), cap('alarm_tamper', { type: 'boolean', value: true })] });
  expect(decide(lockTile({ do: 'popup', boardId: 'own:living' }), smoke, named)).toEqual({ do: 'open' });
  expect(decide(lockTile({ do: 'popup', boardId: 'own:gone' }), smoke, named)).toEqual({ do: 'open' });
  expect(decide(lockTile(), smoke, named)).toEqual({ do: 'default' });
});

test('a screen reader hears which pop-up opens, or that it is gone', () => {
  expect(tapText({ do: 'popup', target: { zoneId: 'kitchen' }, name: 'Keuken' }, t)).toBe('tik: opent pop-up Keuken');
  expect(tapText({ do: 'popup-gone', target: { zoneId: 'kitchen' } }, t)).toBe('tik: deze pop-up bestaat niet meer');
});
