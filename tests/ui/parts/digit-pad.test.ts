// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/parts/digit-pad';
import type { MhDigitPad } from '../../../src/ui/parts/digit-pad';
import { mount, record } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const pad = () => mount<MhDigitPad>('mh-digit-pad', { label: 'Cijfers', eraseLabel: 'Laatste cijfer wissen', closeLabel: 'Uitleg tonen' });
const keys = (host: MhDigitPad) => [...host.shadowRoot!.querySelectorAll('button')];

test('the keys stand as on a telephone, with closing and erasing beside the zero', async () => {
  const host = await pad();
  expect(keys(host).map((one) => one.getAttribute('aria-label') ?? one.textContent!.trim())).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Uitleg tonen', '0', 'Laatste cijfer wissen']);
  const group = host.shadowRoot!.querySelector('[role="group"]')!;
  expect(group.getAttribute('aria-label')).toBe('Cijfers');
});

test('it reports which digit, erasing and closing', async () => {
  const host = await pad();
  const digits = record<{ digit: string }>(host, 'digit');
  const [erased, closed] = [record(host, 'erase'), record(host, 'close')];
  for (const one of keys(host)) one.click();
  expect(digits.map(({ digit }) => digit)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  expect([erased.length, closed.length]).toEqual([1, 1]);
});

test('a tap on a key leaves the focus in the field that is filled in', async () => {
  const host = await pad();
  const press = new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true });
  keys(host)[0]!.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
});
