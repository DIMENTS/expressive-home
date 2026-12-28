// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { HomeySnapshot } from '../../../src/homey/types';
import type { BoardView } from '../../../src/layout/board';
import type { TileLayout } from '../../../src/layout/types';
import '../../../src/ui/panels/show-panel';
import '../../../src/ui/panels/widget-panel';
import { builtInSettings } from '../../../src/widgets/settings';
import { t } from '../../../src/i18n';
import { cap, device } from '../../helpers/build';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const door = device({ id: 'door', name: 'Achterdeur', caps: [cap('alarm_contact', { type: 'boolean', title: 'Contact', value: true, titleTrue: 'Open', titleFalse: 'Dicht' })] });
const snapshot = { devices: { door }, zones: {}, flows: [], flowAccess: 'works' } as unknown as HomeySnapshot;
const board: BoardView = { id: 'own:home', left: [], right: [] };
const rule = { value: { deviceId: 'door', capabilityId: 'alarm_contact' }, is: true };

async function flush(element: HTMLElement & { updateComplete: Promise<unknown> }) {
  for (let i = 0; i < 3; i += 1) {
    await settle(element);
    for (const el of deepAll(element, '*')) if ('updateComplete' in el) await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  }
}
const choose = (host: Element, value: string) => host.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));

/** Picks the contact of the back door as "open" in the picker that is open now. */
async function pickDoor(element: HTMLElement & { updateComplete: Promise<unknown> }) {
  const picker = deep(element, 'mh-rule-picker');
  deep(picker, '[data-device="door"] .row-main').click();
  await flush(element);
  deep(picker, '[data-value="alarm_contact"] mh-button').click();
  await flush(element);
  deepAll(picker, 'mh-button').find((b) => deepText(b).trim() === 'Toevoegen')!.click();
  await flush(element);
}

test('a section: only conditions on devices, its own help, and the condition reported for the section', async () => {
  const panel = await mount<HTMLElement>('mh-show-panel', { open: true, t, name: 'Buiten', section: true, rules: [], snapshot, board });
  await flush(panel);
  const sheet = deep(panel, 'mh-sheet') as HTMLElement & { heading: string; subheading: string; back: boolean };
  expect([sheet.heading, sheet.subheading]).toEqual(['Buiten', 'Tonen als']);
  expect(deepText(panel)).toContain('Een sectie met een alarm is altijd te zien.');
  const shows = record<{ show: unknown }>(panel, 'set-show');
  choose(deep(panel, 'mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await flush(panel);
  expect(sheet.back).toBe(true);
  expect(deepText(deep(panel, 'mh-rule-picker'))).not.toContain('Van deze tegel');
  await pickDoor(panel);
  expect(shows).toEqual([{ show: [rule] }]);
  expect(sheet.back).toBe(false);
});

test('a flow button: a tile’s help, and a condition taken away is always again', async () => {
  const panel = await mount<HTMLElement & { rules: unknown[] }>('mh-show-panel', { open: true, t, name: 'Avondsfeer', section: false, rules: [rule], snapshot, board });
  await flush(panel);
  expect(deepText(panel)).toContain('Een tegel met een alarm is altijd te zien.');
  expect(deepText(panel)).toContain('alleen als Achterdeur · Contact: Open');
  const shows = record<{ show: unknown }>(panel, 'set-show');
  deep(deep(panel, 'mh-show-rules'), '.rule mh-button').click();
  expect(shows).toEqual([{ show: null }]);
});

test('a widget has the part Tonen above its size, with the picker as a second stand', async () => {
  const tile: TileLayout = { id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'clock', settings: {} }, size: 'single', label: null, icon: null, source: 'device' };
  const panel = await mount<HTMLElement & { updateComplete: Promise<unknown> }>('mh-widget-panel', {
    open: true, t, tile, settings: builtInSettings('clock', t), sectionName: 'Woonkamer', snapshot, board,
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  await flush(panel);
  const order = [...panel.shadowRoot!.querySelectorAll('section > h3, mh-show-rules')].map((el) => (el.localName === 'h3' ? el.textContent : el.localName));
  expect(order.slice(-3)).toEqual(['mh-show-rules', 'Breedte', 'Hoogte']);
  const seen = record<{ patch: unknown }>(panel, 'set-tile');
  choose(deep(panel, 'mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await flush(panel);
  expect((deep(panel, 'mh-sheet') as HTMLElement & { heading: string }).heading).toBe('Voorwaarde toevoegen');
  await pickDoor(panel);
  expect(seen).toEqual([{ patch: { show: [rule] } }]);
});
