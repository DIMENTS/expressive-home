// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/panels/number-dialog';
import type { MhNumberDialog } from '../../../src/ui/panels/number-dialog';
import { t } from '../../../src/i18n';
import { inside, mount, record } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const open = (value: number) => mount<MhNumberDialog>('mh-number-dialog', { t, open: true, heading: 'Wasbeurten', value });
type Stepper = HTMLElement & { value: string; less: string; more: string; large: boolean };
type Field = HTMLElement & { value: string; state: string; help: string; decimals: boolean; label: string };
const stepper = (dialog: HTMLElement) => inside<Stepper>(dialog, 'mh-stepper');
const field = (dialog: HTMLElement) => inside<Field>(dialog, 'mh-text-field');
const buttons = (dialog: HTMLElement) => [...dialog.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>('mh-button')];
const step = async (dialog: MhNumberDialog, steps: -1 | 1) => { stepper(dialog).dispatchEvent(new CustomEvent('step', { detail: { steps } })); await dialog.updateComplete; };
const type = async (dialog: MhNumberDialog, value: string) => { field(dialog).dispatchEvent(new CustomEvent('input', { detail: { value } })); await dialog.updateComplete; };

test('the number large between less and more, a field to type it, what a change does, and only Done keeps it', async () => {
  const dialog = await open(3);
  expect(inside<HTMLElement & { heading: string }>(dialog, 'mh-dialog').heading).toBe('Wasbeurten');
  expect([stepper(dialog).value, stepper(dialog).large, field(dialog).value, field(dialog).label, field(dialog).decimals]).toEqual(['3', true, '3', 'Of typ een getal', true]);
  expect(dialog.shadowRoot!.querySelector('.help')!.textContent).toBe('Een flow die op deze variabele wacht, start meteen, ook als hij een slot opent.');
  const done = record<{ value: number }>(dialog, 'done');
  await step(dialog, 1);
  expect([stepper(dialog).value, field(dialog).value]).toEqual(['4', '4']);
  expect(done).toEqual([]);
  buttons(dialog)[1]!.click();
  expect(done).toEqual([{ value: 4 }]);
});

test('a number with decimals steps by a tenth, shown with a comma', async () => {
  const dialog = await open(20.5);
  await step(dialog, 1);
  expect([stepper(dialog).value, field(dialog).value]).toEqual(['20,6', '20,6']);
  await step(dialog, -1);
  await step(dialog, -1);
  expect(stepper(dialog).value).toBe('20,4');
});

test('typed with a comma or a point; anything else is said, and Done waits for a number', async () => {
  const dialog = await open(3);
  const done = record<{ value: number }>(dialog, 'done');
  await type(dialog, '2,5');
  expect(stepper(dialog).value).toBe('2,5');
  await type(dialog, 'drie');
  expect([field(dialog).state, field(dialog).help, buttons(dialog)[1]!.disabled]).toEqual(['error', 'Typ een getal, zoals 3 of 2,5', true]);
  field(dialog).dispatchEvent(new CustomEvent('submit'));
  expect(done).toEqual([]);
  await type(dialog, '7.25');
  expect([field(dialog).state, buttons(dialog)[1]!.disabled]).toEqual(['idle', false]);
  field(dialog).dispatchEvent(new CustomEvent('submit'));
  expect(done).toEqual([{ value: 7.25 }]);
});

test('Cancel keeps nothing; opened again it starts from the number it is given', async () => {
  const dialog = await open(3);
  const done = record<{ value: number }>(dialog, 'done');
  const cancelled = record(dialog, 'cancel');
  await type(dialog, '9');
  buttons(dialog)[0]!.click();
  expect([done.length, cancelled.length]).toEqual([0, 1]);
  dialog.open = false;
  await dialog.updateComplete;
  dialog.value = 5;
  dialog.open = true;
  await dialog.updateComplete;
  expect([stepper(dialog).value, field(dialog).value]).toEqual(['5', '5']);
});

test('a point or comma before three digits could mean thousands: it is not guessed, and how to type it is said', async () => {
  const dialog = await open(3);
  await type(dialog, '1.000');
  expect([field(dialog).state, field(dialog).help, buttons(dialog)[1]!.disabled]).toEqual(['error', 'Zonder punt of komma voor duizendtallen, zoals 1000', true]);
  await type(dialog, '1000');
  expect([field(dialog).state, buttons(dialog)[1]!.disabled]).toEqual(['idle', false]);
});

test('a number with three decimals that the dialog shows itself is read as it is, also a step further', async () => {
  const dialog = await open(1.125);
  expect([field(dialog).value, field(dialog).state, buttons(dialog)[1]!.disabled]).toEqual(['1,125', 'idle', false]);
  await step(dialog, 1);
  expect([stepper(dialog).value, field(dialog).state]).toEqual(['1,225', 'idle']);
  const done = record<{ value: number }>(dialog, 'done');
  field(dialog).dispatchEvent(new CustomEvent('submit'));
  expect(done).toEqual([{ value: 1.225 }]);
});
