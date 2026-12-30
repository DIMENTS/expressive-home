// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import { OVERVIEW_ID } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { generateDashboard } from '../../../src/dashboard/generate';
import { findPopup } from '../../../src/ui/model/popup-view';
import type { MhChip } from '../../../src/ui/parts/chip';
import type { MhPopupScreen } from '../../../src/ui/screens/popup-screen';
import '../../../src/ui/screens/popup-screen';
import '../../../src/ui/tiles/index';
import '../../helpers/shadow-focus';
import { hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { key, mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test('a label the keys go to comes into the row whole, also one that was seen in part; one that is tapped stays where the finger is', async () => {
  const snapshot = toSnapshot(houseRaw('nl'));
  const fake = fakeContext(Object.values(snapshot.devices), {}, snapshot.flows);
  const lamp = tileLayout({ kind: 'light', id: 't-1', deviceId: 'living-ceiling', size: 'wide' } as DeviceTileSpec);
  const layout = hubLayout([overview([ownSection('own:lamps', [lamp], { name: 'Lampen' })])]);
  fake.store.load(snapshot);
  for (const [deviceId, capabilityId] of [['kitchen-smoke', 'alarm_smoke'], ['kitchen-leak', 'alarm_water'], ['hall-alarm', 'alarm_burglar']] as const) fake.store.apply({ type: 'capability', deviceId, capabilityId, value: true, at: null });
  fake.flush();
  const screen = await mount<MhPopupScreen>('mh-popup-screen', { ctx: fake.ctx, view: findPopup({ snapshot, layout, dashboard: generateDashboard(snapshot, { grouping: 'type', locale: 'nl-NL' }), t: fake.ctx.t }, { boardId: OVERVIEW_ID, sectionId: 'own:lamps' }) });
  const labels = [...screen.shadowRoot!.querySelectorAll<MhChip>('.alarms mh-chip')];
  expect(labels).toHaveLength(3);
  const names = labels.map((label) => label.textContent!.trim());
  const moved: [string, unknown][] = [];
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, how) { moved.push([this.textContent!.trim(), how]); });
  // whether the browser shows where the focus is
  let keys = true;
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) { return selector === ':focus-visible' ? keys : matches.call(this, selector); });
  const button = (at: number) => labels[at]!.shadowRoot!.querySelector('button')!;
  const whole = { block: 'nearest', inline: 'nearest' };

  // with Tab, and from there with the arrows
  button(0).focus();
  key(button(0), 'ArrowRight');
  key(button(1), 'End');
  expect(moved).toEqual(names.map((name) => [name, whole]));

  // a finger or a mouse gives it the focus too, but not to be seen
  moved.length = 0;
  keys = false;
  button(1).focus();
  expect(moved).toEqual([]);
});
