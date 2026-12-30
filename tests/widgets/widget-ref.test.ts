import { expect, test } from 'vitest';
import { isWidgetRef, normalizeWidgetSettings, WIDGET_LIMITS, widgetSpecOf } from '../../src/widgets/widget-ref';
import { STORE } from '../helpers/lists';

const ZONE = '7f000000-0000-4000-8000-000000000001';

test('a list is a widget of the app, with the mark of its store among its settings', () => {
  expect(['list', 'lists', 'List', 'list/x'].map(isWidgetRef)).toEqual([true, false, false, false]);
  const settings = { title: 'Boodschappen', store: STORE };
  expect(widgetSpecOf({ widget: 'list', settings }, 't-1', 'wide')).toEqual({ kind: 'widget', id: 't-1', size: 'wide', widget: 'list', settings });
  // only a note has a text with values
  expect(widgetSpecOf({ widget: 'list', settings: {}, values: { text: 'Hoi {time}' } }, 't-1', 'wide')).not.toHaveProperty('values');
});

test('what a setting names stays to the letter: devices, a whole room, a kind of device in the room of the tile, a file and a store', () => {
  const settings = { some: 'a,b,c', room: `${ZONE}/*`, kind: 'lights@here', one: 'b-3', photo: 'asset:avondmeer', store: STORE };
  for (const widget of ['list', 'own:meter']) expect(widgetSpecOf({ widget, settings }, 't-1', 'single')?.settings).toEqual(settings);
  expect(JSON.stringify(normalizeWidgetSettings(settings))).toBe(JSON.stringify(settings));
});

test('twelve settings, and twelve devices in one of them, are kept whole', () => {
  const devices = Array.from({ length: 12 }, (_, i) => `7f000000-0000-4000-8000-${String(i).padStart(12, '0')}`).join(',');
  const settings = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, devices]));
  expect(normalizeWidgetSettings(settings)).toEqual(settings);
  expect([WIDGET_LIMITS.settings, devices.length <= WIDGET_LIMITS.text]).toEqual([12, true]);
  expect(Object.keys(normalizeWidgetSettings({ ...settings, more: true }))).toEqual(Object.keys(settings));
});
