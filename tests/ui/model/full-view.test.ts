import { describe, expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device, Zone } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import type { PanelView } from '../../../src/layout/board';
import { ROOMS_ID } from '../../../src/layout/types';
import type { LimitNote } from '../../../src/smart/past';
import { canFull, cornerItems, fullAlarms, fullView, insetsOf, sameInsets, type CornerItem, type FullAsk, type FullMeasures } from '../../../src/ui/model/full-view';
import { alarmChips } from '../../../src/ui/model/header-view';
import type { RailBoard } from '../../../src/ui/screens/rail';
import type { WidgetFile, WidgetFile1, WidgetFile2 } from '../../../src/widgets/widget-file';
import { cap, device } from '../../helpers/build';

const base = {
  format: 'expressive-home-widget' as const, id: 'night', name: { nl: 'Nachtpaneel' }, description: {}, icon: null, widgetVersion: '1.0',
  settings: [], html: '', css: '', js: '', texts: {},
};
const wide: WidgetFile2 = { ...base, version: 2, sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true }, permissions: [] };
const noFull: WidgetFile2 = { ...wide, sizes: { ...wide.sizes, full: false } };
const first: WidgetFile1 = { ...base, version: 1, sizes: ['single', 'wide'] };
const widgetTile = (widget: string): TileSpec => ({ kind: 'widget', id: 'w1', size: 'wide', widget, settings: {} }) as TileSpec;
const own = widgetTile('own:night');

describe('which tile can be over the whole screen', () => {
  test('an own widget that says it can', () => {
    expect(canFull(own, wide)).toBe(true);
  });

  test('not one that does not say so, and never one of version 1', () => {
    expect(canFull(own, noFull)).toBe(false);
    expect(canFull(own, first)).toBe(false);
  });

  test('not an own widget that this house does not have, nor with the file of another one', () => {
    expect(canFull(own, null)).toBe(false);
    expect(canFull(own, { ...wide, id: 'other' })).toBe(false);
  });

  test.each<[string, TileSpec | null]>([
    ['a widget of the dashboard itself', widgetTile('weather')],
    ['a camera', widgetTile('camera')],
    ['a widget of an app', widgetTile('homey:app:clock')],
    ['a tile of a device', { kind: 'light', id: 'l1', size: 'single', deviceId: 'lamp', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }],
    ['a flow button', { kind: 'flow', id: 'f1', size: 'single', flowId: 'f', flowKind: 'flow' }],
    ['an empty place, or a floor plan', null],
  ])('not %s', (_what, spec) => {
    expect(canFull(spec, wide)).toBe(false);
  });
});

describe('whether the whole screen is drawn', () => {
  const panel: PanelView = { hideHeader: false, sectionId: 's1', tile: own, missing: false, full: true, corner: 'tl' };
  const ask: FullAsk = { panel, widget: wide, safe: false, editing: false, popup: false, fully: false, framesFully: 'unknown' };

  test('with all of it right it is, with its corner', () => {
    expect(fullView(ask)).toEqual({ full: true, corner: 'tl' });
  });

  test.each<[string, Partial<FullAsk>]>([
    ['off', { panel: null }],
    ['off', { panel: { hideHeader: true, sectionId: 's1', tile: own, missing: false } }],
    ['tile', { widget: noFull }],
    ['tile', { panel: { ...panel, tile: null, missing: true } as PanelView }],
    ['safe', { safe: true }],
    ['editing', { editing: true }],
    ['popup', { popup: true }],
    ['fully', { fully: true }],
  ])('not because of "%s"', (why, change) => {
    expect(fullView({ ...ask, ...change })).toEqual({ full: false, why });
  });

  test('of more reasons it tells the first', () => {
    const all: FullAsk = { ...ask, panel: null, widget: null, safe: true, editing: true, popup: true, fully: true };
    const why = (change: Partial<FullAsk>) => { const view = fullView({ ...all, ...change }); return view.full ? null : view.why; };
    expect(why({})).toBe('off');
    expect(why({ panel })).toBe('tile');
    expect(why({ panel, widget: wide })).toBe('safe');
    expect(why({ panel, widget: wide, safe: false })).toBe('editing');
    expect(why({ panel, widget: wide, safe: false, editing: false })).toBe('popup');
    expect(why({ panel, widget: wide, safe: false, editing: false, popup: false })).toBe('fully');
  });

  test('on a tablet with the kiosk app only when its frames are known to be without its interface', () => {
    expect(fullView({ ...ask, fully: true, framesFully: 'yes' })).toEqual({ full: false, why: 'fully' });
    expect(fullView({ ...ask, fully: true, framesFully: 'no' })).toEqual({ full: true, corner: 'tl' });
    // without that app it does not matter what is known of its frames
    for (const framesFully of ['unknown', 'yes', 'no'] as const) expect(fullView({ ...ask, framesFully }).full).toBe(true);
  });
});

describe('the room a widget has to leave', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  const corner = { at: 'br', size: 56, gap: 16 } as const;
  const at = (change: Partial<FullMeasures> = {}) => insetsOf({ ring: 6, safe: none, strip: 0, corner, ...change });

  test('without an alarm only the corner: the button and the gap on both its sides', () => {
    expect(at()).toEqual({ top: 0, right: 0, bottom: 0, left: 0, corner: { at: 'br', size: 88 } });
  });

  test('with an alarm the measured height of what stands at the top, less the edge the widget never reaches', () => {
    expect(at({ strip: 78 }).top).toBe(72);
  });

  test('the safe edges of the screen, less the edge the widget never reaches', () => {
    expect(at({ safe: { top: 47, right: 4, bottom: 34, left: 6 } })).toMatchObject({ top: 41, right: 0, bottom: 28, left: 0 });
    // what stands at the top is measured from the edge of the screen, so the safe edge is in it already
    expect(at({ safe: { ...none, top: 47 }, strip: 125 }).top).toBe(119);
  });

  test('where a safe edge pushes the button inwards, its corner is as much larger', () => {
    expect(at({ safe: { ...none, bottom: 34 } }).corner).toEqual({ at: 'br', size: 106 });
    expect(at({ safe: { ...none, right: 20, bottom: 34 } }).corner).toEqual({ at: 'br', size: 106 });
    expect(at({ safe: { ...none, left: 47, top: 40 } }).corner).toEqual({ at: 'br', size: 88 });
    expect(at({ safe: { ...none, left: 47, top: 40 }, corner: { ...corner, at: 'tl' } }).corner).toEqual({ at: 'tl', size: 119 });
  });

  test('whole pixels, never below nothing', () => {
    expect(at({ strip: 77.2, safe: { ...none, bottom: 33.4 }, corner: { at: 'tr', size: 56.3, gap: 16 } })).toEqual({ top: 72, right: 0, bottom: 28, left: 0, corner: { at: 'tr', size: 89 } });
    expect(at({ strip: 3 }).top).toBe(0);
    expect(at({ strip: Number.NaN, safe: { ...none, left: Number.NaN } })).toMatchObject({ top: 0, left: 0 });
  });

  test('without the button there is no corner', () => {
    expect(at({ corner: null })).toEqual(none);
  });

  test('the same numbers are the same', () => {
    const some = at({ strip: 78 });
    expect(sameInsets(some, at({ strip: 78 }))).toBe(true);
    expect(sameInsets(null, null)).toBe(true);
    expect(sameInsets(some, null)).toBe(false);
    expect(sameInsets(null, some)).toBe(false);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) expect(sameInsets(some, { ...some, [side]: some[side] + 1 })).toBe(false);
    expect(sameInsets(some, at({ strip: 78, corner: null }))).toBe(false);
    expect(sameInsets(some, at({ strip: 78, corner: { ...corner, at: 'bl' } }))).toBe(false);
    expect(sameInsets(some, at({ strip: 78, corner: { ...corner, size: 60 } }))).toBe(false);
  });
});

describe('the alarms over the whole screen', () => {
  const zones: Record<string, Zone> = { kitchen: { id: 'kitchen', name: 'Keuken', parentId: null } };
  const at = (time: string) => `2026-12-24T${time}:00.000Z`;
  const alarm = (id: string, name: string, lastUpdated: string | null, partial: Partial<Device> = {}, title = 'Rook', capability = 'alarm_smoke') =>
    device({ id, name, ...partial, caps: [cap(capability, { type: 'boolean', title, value: true, lastUpdated })] });
  const freezer: LimitNote = { id: 'limit:fr/measure_temperature', deviceId: 'fr', level: 'alarm', name: 'Vriezer', what: 'boven -12 °C', full: 'Temperatuur boven -12 °C' };

  test('smoke in a room', () => {
    expect(fullAlarms([alarm('s', 'Rookmelder keuken', at('19:08'), { zoneId: 'kitchen' })], zones, [], t)).toEqual([
      { id: 's/alarm_smoke', deviceId: 's', device: 'Rookmelder keuken', alarm: 'Rook', room: 'Keuken', since: Date.parse(at('19:08')) },
    ]);
  });

  test('a detector in no room, or in one that is not there, and with no time that can be read', () => {
    const [one, two] = [alarm('a', 'Melder A', null), alarm('b', 'Melder B', 'ooit', { zoneId: 'gone' })];
    expect(fullAlarms([one, two], zones, [], t).map(({ room, since }) => [room, since])).toEqual([[null, null], [null, null]]);
  });

  test('a limit that somebody made an alarm says in full what it is; since when is not known of a value that keeps changing', () => {
    const cold = device({ id: 'fr', name: 'Vriezer', zoneId: 'kitchen', caps: [cap('measure_temperature', { value: -8, lastUpdated: at('19:08') })] });
    expect(fullAlarms([cold], zones, [freezer], t)).toEqual([
      { id: freezer.id, deviceId: 'fr', device: 'Vriezer', alarm: 'Temperatuur boven -12 °C', room: 'Keuken', since: null },
    ]);
  });

  test('of more alarms the newest first; at the same time by name; without a time last', () => {
    const devices = [
      alarm('old', 'Alfa', at('18:00')), alarm('new', 'Zulu', at('19:00'), {}, 'Water', 'alarm_water'), alarm('c', 'Charlie', at('18:30')), alarm('b', 'Bravo', at('18:30')), alarm('q', 'Quebec', null),
    ];
    expect(fullAlarms(devices, zones, [freezer], t).map(({ device: name }) => name)).toEqual(['Zulu', 'Bravo', 'Charlie', 'Alfa', 'Quebec', 'Vriezer']);
  });

  test('with room for one the worst first, and the newest of the same', () => {
    const devices = [alarm('w', 'Lek', at('19:00'), {}, 'Water', 'alarm_water'), alarm('s', 'Rook oud', at('18:00')), alarm('n', 'Rook nieuw', at('18:30'))];
    expect(fullAlarms(devices, zones, [freezer], t, 'worst').map(({ device: name }) => name)).toEqual(['Rook nieuw', 'Rook oud', 'Lek', 'Vriezer']);
  });

  test('a flat battery, attention of a limit and what only moves are none', () => {
    const quiet = device({ id: 'm', name: 'Melder', caps: ['alarm_battery', 'alarm_motion'].map((id) => cap(id, { type: 'boolean', title: id, value: true, lastUpdated: at('19:00') })) });
    expect(fullAlarms([quiet], zones, [{ ...freezer, level: 'warn' }], t)).toEqual([]);
  });

  test('exactly the alarms that a usual panel shows', () => {
    const both = device({ id: 'x', name: 'Melder', caps: ['alarm_smoke', 'alarm_co', 'alarm_battery', 'measure_temperature'].map((id) => cap(id, id === 'measure_temperature' ? { value: 21 } : { type: 'boolean', title: id, value: true })) });
    const devices = [both, alarm('s', 'Rookmelder', at('19:08')), device({ id: 'fr', name: 'Vriezer', caps: [cap('measure_temperature', { value: -8 })] })];
    for (const language of ['nl', 'en'] as const) {
      const say = createTranslate(language);
      const ids = (list: readonly { id: string; deviceId: string }[]) => list.map(({ id, deviceId }) => `${id} ${deviceId}`).sort();
      expect(ids(fullAlarms(devices, zones, [freezer], say))).toEqual(ids(alarmChips(devices, [freezer], say)));
      expect(fullAlarms(devices, zones, [freezer], say)).toHaveLength(4);
    }
  });
});

describe('what the button in the corner leads to', () => {
  const board = (id: string, more: Partial<RailBoard> = {}): RailBoard => ({ id, name: id.toUpperCase(), icon: 'dashboard', badge: false, ...more });
  const rooms = board(ROOMS_ID, { name: 'Kamers', icon: 'meeting_room' });
  const ask = { boards: [board('one'), board('two', { hidden: true }), board('three'), rooms], active: 'three', rooms: true, kiosk: false, canArrange: true, phone: false };
  const go = (items: CornerItem[]) => items.map((item) => (typeof item.go === 'object' ? item.go.board : item.go));

  test('the dashboards in the order of the bar and then the rooms; then theme, settings and edit', () => {
    const items = cornerItems(ask);
    expect(items.boards).toEqual([
      { go: { board: 'one' }, name: 'ONE', icon: 'dashboard', current: false, seeThrough: false },
      { go: { board: 'three' }, name: 'THREE', icon: 'dashboard', current: true, seeThrough: false },
      { go: 'rooms', name: '', icon: 'meeting_room', current: false, seeThrough: false },
    ]);
    // only a dashboard has a name of its own: the button says the others in the language of the app
    expect(items.rest).toEqual([
      { go: 'theme', name: '', icon: 'palette', current: false, seeThrough: false },
      { go: 'settings', name: '', icon: 'settings', current: false, seeThrough: false },
      { go: 'edit', name: '', icon: 'edit', current: false, seeThrough: false },
    ]);
  });

  test('a dashboard outside the bar stands there only while it is open, see-through', () => {
    const { boards } = cornerItems({ ...ask, active: 'two' });
    expect(go(boards)).toEqual(['one', 'two', 'three', 'rooms']);
    expect(boards.map(({ current, seeThrough }) => [current, seeThrough])).toEqual([[false, false], [true, true], [false, false], [false, false]]);
  });

  test('the rooms only when the bar shows them too, and once', () => {
    expect(go(cornerItems({ ...ask, rooms: false }).boards)).toEqual(['one', 'three']);
    expect(go(cornerItems({ ...ask, boards: [board('one')] }).boards)).toEqual(['one', 'rooms']);
    expect(cornerItems({ ...ask, active: ROOMS_ID }).boards.map(({ current }) => current)).toEqual([false, false, true]);
  });

  test('in kiosk mode only the lock stands in the place of the rest, whoever may arrange', () => {
    const items = cornerItems({ ...ask, kiosk: true });
    expect(go(items.boards)).toEqual(['one', 'three', 'rooms']);
    expect(items.rest.map(({ go: to, icon }) => [to, icon])).toEqual([['lock', 'lock']]);
  });

  test('no editing on a phone, nor for a device that may not arrange', () => {
    expect(go(cornerItems({ ...ask, phone: true }).rest)).toEqual(['theme', 'settings']);
    expect(go(cornerItems({ ...ask, canArrange: false }).rest)).toEqual(['theme', 'settings']);
  });
});
