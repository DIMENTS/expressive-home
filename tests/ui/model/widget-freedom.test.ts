import { expect, test } from 'vitest';
import { WIDGET_FREEDOMS, widgetFreedom } from '../../../src/ui/model/widget-freedom';
import { BUILT_IN_WIDGETS } from '../../../src/widgets/catalog';

test('of every widget that comes along it is said how much of it can be drawn', () => {
  expect(Object.keys(WIDGET_FREEDOMS).sort()).toEqual(BUILT_IN_WIDGETS.map(({ id }) => id).sort());
});

test('a widget that only shows something can be drawn whole; one with a control or a picture of its own only behind it', () => {
  const whole = BUILT_IN_WIDGETS.map(({ id }) => id).filter((id) => widgetFreedom(id) === 'whole');
  expect(whole.sort()).toEqual(['board', 'calendar', 'care', 'clock', 'countdown', 'energy', 'gauge', 'group', 'note', 'people', 'timeline', 'weather']);
  for (const ref of ['chart', 'mood', 'logic', 'list']) expect(widgetFreedom(ref), ref).toBe('behind');
});

test('of any other text the answer is the careful one', () => {
  for (const ref of ['own:clock', 'own:', 'app:nl.example:clock', 'later', '', 'Clock', 'clock ', 'constructor', '__proto__', 'toString']) expect(widgetFreedom(ref), ref).toBe('behind');
});
