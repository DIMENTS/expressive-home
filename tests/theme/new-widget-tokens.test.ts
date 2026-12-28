import { expect, test } from 'vitest';
import { computeTokens } from '../../src/theme/engine';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { CONTAINER_PARTS, PART_NAMES, PICTURE_PARTS } from '../../src/theme/css/parts';
import { TILE_PARTS } from '../../src/ui/part-names';

const NAMES = [
  'widget-mood-pill-bg', 'widget-mood-pill-fg', 'widget-mood-done-bg', 'widget-mood-done-fg',
  'widget-person-bg', 'widget-person-fg', 'widget-person-away-ring', 'widget-timeline-time-fg', 'widget-chart-strip-height',
  'chart-line-3', 'chart-line-4', 'chart-line-dash-2', 'chart-line-dash-3', 'chart-line-dash-4',
];

test('the new widgets have their own names for what they look like, all made of the roles there are', () => {
  for (const name of NAMES) expect([name, Object.hasOwn(rustigExpressive.components, name)]).toEqual([name, true]);
  for (const name of ['widget-mood-pill-bg', 'widget-mood-pill-fg', 'widget-mood-done-bg', 'widget-mood-done-fg', 'widget-person-bg', 'widget-person-fg', 'widget-person-away-ring', 'chart-line-3', 'chart-line-4']) {
    expect([name, rustigExpressive.components[name]]).toEqual([name, expect.stringContaining('var(--c-')]);
  }
});

test('the time of a line of the timeline is the second colour of a tile: a theme that colours the tiles colours it too', () => {
  expect(rustigExpressive.components['widget-timeline-time-fg']).toBe('var(--tile-state-fg)');
});

test('a mood does not look like a flow, and four lines of a chart are four colours and three kinds of dashes', () => {
  for (const mode of ['light', 'dark'] as const) {
    const tokens = computeTokens(rustigExpressive, { seed: '#3b6939', mode, density: 'comfortable' }, false);
    expect(tokens['--widget-mood-pill-bg']).not.toBe(tokens['--flow-bg']);
    expect(new Set(['--chart-line', '--chart-line-2', '--chart-line-3', '--chart-line-4'].map((name) => tokens[name])).size).toBe(4);
    expect(new Set(['--chart-line-dash-2', '--chart-line-dash-3', '--chart-line-dash-4'].map((name) => tokens[name])).size).toBe(3);
  }
});

test('own CSS can reach a mood, a person, a variable, a line of the timeline and a strip of a chart, passed up with the tiles', () => {
  const parts = ['mood', 'person', 'variable', 'timeline-item', 'chart-strip'];
  expect(PART_NAMES).toEqual(expect.arrayContaining(parts));
  const passed = TILE_PARTS.split(',').map((name) => name.trim());
  for (const part of parts) expect([part, passed.includes(part)]).toEqual([part, true]);
  // small parts: no picture, and they hold nothing
  for (const part of parts) expect([part, CONTAINER_PARTS.includes(part) || PICTURE_PARTS.includes(part)]).toEqual([part, false]);
});
