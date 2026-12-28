import { expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { filledOrder, phoneWide } from '../../../src/ui/model/phone-tiles';

const switchTile = (partial: Partial<Extract<TileSpec, { kind: 'switch' }>> = {}): TileSpec =>
  ({ kind: 'switch', id: 's', deviceId: 'd', size: 'wide', onoffCapabilityId: 'onoff', detailCapabilityId: null, ...partial });
const flow: TileSpec = { kind: 'flow', id: 'f', flowId: 'f-1', flowKind: 'flow', size: 'single', phoneSize: 'wide' };
const multi: TileSpec = { kind: 'multi', id: 'm', deviceId: 'd', size: 'wide', capabilityIds: ['a'], phoneSize: 'single' };

test('on a phone a tile is wide with three values, alone in its section, or when it says so; a flow only alone', () => {
  expect(phoneWide(multi, false)).toBe(true);
  expect(phoneWide(switchTile({ phoneSize: 'single' }), true)).toBe(true);
  expect(phoneWide(flow, true)).toBe(true);
  expect(phoneWide(flow, false)).toBe(false);
  expect(phoneWide(switchTile({ phoneSize: 'wide' }), false)).toBe(true);
  expect(phoneWide(switchTile({ phoneSize: 'single' }), false)).toBe(false);
  // a tile that does not say how wide it is on a phone is single there, as before
  expect(phoneWide(switchTile(), false)).toBe(false);
});

type Item = { id: string; wide?: boolean; hidden?: boolean };
const order = (items: Item[]) => filledOrder(items, (item) => item.wide === true, (item) => item.hidden !== true).map((item) => item.id);

test('a single tile further on moves up into the gap before a wide one', () => {
  expect(order([{ id: 'a' }, { id: 'B', wide: true }, { id: 'c' }, { id: 'd' }])).toEqual(['a', 'c', 'B', 'd']);
  // the next single one, past more wide ones
  expect(order([{ id: 'a' }, { id: 'B', wide: true }, { id: 'C', wide: true }, { id: 'd' }, { id: 'e' }])).toEqual(['a', 'd', 'B', 'C', 'e']);
  // two in a row leave no gap
  expect(order([{ id: 'a' }, { id: 'b' }, { id: 'C', wide: true }, { id: 'd' }])).toEqual(['a', 'b', 'C', 'd']);
});

test('without a single tile further on the gap stays; a hidden tile takes no place', () => {
  expect(order([{ id: 'a' }, { id: 'B', wide: true }, { id: 'C', wide: true }])).toEqual(['a', 'B', 'C']);
  expect(order([{ id: 'a' }, { id: 'x', hidden: true }, { id: 'b' }, { id: 'C', wide: true }, { id: 'd' }])).toEqual(['a', 'x', 'b', 'C', 'd']);
  expect(order([{ id: 'a' }, { id: 'B', wide: true }, { id: 'x', hidden: true }, { id: 'c' }])).toEqual(['a', 'c', 'B', 'x']);
});

test('the same order stays the same list', () => {
  const items: Item[] = [{ id: 'a' }, { id: 'b' }];
  expect(filledOrder(items, () => false, () => true)).toEqual(items);
});

test('moods, the timeline and the chart get a second row as the weather, the energy and the calendar do: when wide and asked for, never in compact', async () => {
  const { SECOND_ROW, secondRow } = await import('../../../src/ui/model/phone-tiles');
  expect(SECOND_ROW).toEqual({ weather: 'days', energy: 'devices', calendar: 'days', mood: 'more', timeline: 'more', chart: 'taller' });
  const widget = (name: string, size: 'single' | 'wide', settings: Record<string, boolean>) => ({ kind: 'widget' as const, id: 'w-1', size, widget: name, settings });
  expect(secondRow(widget('mood', 'wide', { more: true }), 'comfortable')).toBe(true);
  expect(secondRow(widget('timeline', 'wide', { more: true }), 'comfortable')).toBe(true);
  expect(secondRow(widget('chart', 'wide', { taller: true }), 'comfortable')).toBe(true);
  expect(secondRow(widget('chart', 'single', { taller: true }), 'comfortable')).toBe(false);
  expect(secondRow(widget('mood', 'wide', { more: false }), 'comfortable')).toBe(false);
  expect(secondRow(widget('timeline', 'wide', { more: true }), 'compact')).toBe(false);
  // Logic, maintenance and who is home have no second row
  expect(['logic', 'care', 'people'].map((name) => secondRow(widget(name, 'wide', { more: true, taller: true }), 'comfortable'))).toEqual([false, false, false]);
});
