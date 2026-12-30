import { expect, test } from 'vitest';
import { inBar } from '../../src/layout/bar';
import { defaultHubLayout } from '../../src/layout/types';
import { board, hubLayout, overview } from '../helpers/layout';

test('every dashboard is in the bar as long as nothing is said about it', () => {
  expect(hubLayout([board('d-1', []), overview(null), board('d-2', [])]).dashboards.map(inBar)).toEqual([true, true, true]);
  expect(defaultHubLayout().dashboards.map(inBar)).toEqual([true]);
});

test('a dashboard that only opens as a pop-up is not in the bar', () => {
  const layout = hubLayout([board('d-1', [], { inBar: false }), overview(null), board('d-2', []), board('d-3', [], { inBar: false })]);
  expect(layout.dashboards.map(inBar)).toEqual([false, true, true, false]);
});

test('the Overzicht is always in the bar, wherever it stands and whatever is stored of it', () => {
  const layout = hubLayout([board('d-1', []), { ...overview(null), inBar: false }]);
  expect(layout.dashboards.map(inBar)).toEqual([true, true]);
});
