// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { t } from '../../../src/i18n';
import type { BoardView } from '../../../src/layout/board';
import { deviceList } from '../../../src/ui/model/device-list';
import '../../../src/ui/panels/device-list';
import type { MhDeviceList } from '../../../src/ui/panels/device-list';
import { cap, device, snapshot } from '../../helpers/build';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const BOARD: BoardView = { id: 'x', left: [], right: [] };
const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { title: 'Aan', type: 'boolean', value: true }), cap('dim', { title: 'Dimmen', min: 0, max: 1, value: 0.8 })] });
const words = (element: Element): string => element.textContent!.replace(/\s+/g, ' ').trim();

async function list(props: Partial<MhDeviceList> = {}) {
  const element = await mount<MhDeviceList>('mh-device-list', { groups: deviceList(snapshot([lamp]), BOARD, '', t), mode: 'choose', ...props });
  const chosen = record<{ deviceId: string; capabilityId: string | null }>(element, 'choose');
  element.shadowRoot!.querySelector<HTMLElement>('[data-device="lamp"] .row-main')!.click();
  await settle(element);
  const rows = () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('.value')];
  return { element, chosen, rows };
}

test('with whole, the device by itself can be chosen before each of its values', async () => {
  const { chosen, rows } = await list({ whole: true });
  expect(rows().map(words)).toEqual(['Hoofdwaarde Kiezen', 'Aan · Aan Kiezen', 'Dimmen · 80% Kiezen']);
  rows()[0]!.querySelector('mh-button')!.click();
  expect(chosen).toEqual([{ deviceId: 'lamp', capabilityId: null }]);
  rows()[2]!.querySelector('mh-button')!.click();
  expect(chosen[1]).toEqual({ deviceId: 'lamp', capabilityId: 'dim' });
});

test('the main value says what it is now, when that is known', async () => {
  const groups = deviceList(snapshot([lamp]), BOARD, '', t).map((group) => ({ ...group, devices: group.devices.map((one) => ({ ...one, main: '80%' })) }));
  const { rows } = await list({ whole: true, groups });
  expect(words(rows()[0]!)).toBe('Hoofdwaarde · 80% Kiezen');
});

test('a device without a value to read still has its main one', async () => {
  const button = device({ id: 'lamp', name: 'Knop', caps: [cap('button.go', { title: 'Start', type: 'boolean', getable: false, setable: true })] });
  const { element, rows } = await list({ whole: true, groups: deviceList(snapshot([button]), BOARD, '', t) });
  expect(rows().map(words)).toEqual(['Hoofdwaarde Kiezen']);
  expect(element.shadowRoot!.querySelector('.none')).toBeNull();
});

test('without whole there are only the values', async () => {
  expect((await list()).rows().map(words)).toEqual(['Aan · Aan Kiezen', 'Dimmen · 80% Kiezen']);
});
