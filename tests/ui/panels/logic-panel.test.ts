// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/logic-panel';
import type { MhLogicPanel } from '../../../src/ui/panels/logic-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Variable } from '../../../src/widgets/logic';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const VARIABLES: Variable[] = [
  { id: 'holiday', name: 'Vakantie', type: 'boolean', value: false },
  { id: 'washes', name: 'Wasbeurten', type: 'number', value: 3 },
  { id: 'status', name: 'Status', type: 'string', value: 'Iedereen thuis' },
  { id: 'guests', name: 'Gasten', type: 'boolean', value: true },
];
const spec = (adjust: boolean, label?: string): WidgetTileSpec => ({ kind: 'widget', id: 'l-1', size: 'wide', widget: 'logic', settings: { variables: 'guests,holiday,washes,status', adjust }, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec | null) {
  const fake = fakeContext([]);
  const listeners = new Set<(s: ReadState<Variable[]>) => void>();
  const state: ReadState<Variable[]> = { value: VARIABLES, at: 1, error: null };
  const source = { get: () => state, refresh: () => {}, clear: () => {}, listen: vi.fn((listener: (s: ReadState<Variable[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  const setVariable = vi.fn(async (_variable: Variable, _value: boolean | number) => true);
  const askNumber = vi.fn(async (_variable: Variable): Promise<number | null> => 8);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, variables: source as never, setVariable, askNumber };
  const panel = document.createElement('mh-logic-panel') as MhLogicPanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  await panel.updateComplete;
  const rows = () => [...panel.shadowRoot!.querySelectorAll('.row')].map((row) => [...row.querySelectorAll('.what, .value')].map((node) => node.textContent!.trim()).join(' '));
  return { panel, rows, setVariable, askNumber, listeners };
}
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string };

test('closed while no widget asks for it, and then it reads nothing', async () => {
  const s = await setup(null);
  expect(sheet(s.panel).open).toBe(false);
  expect(s.listeners.size).toBe(0);
});

test('all variables of the widget, in the order chosen, each a row with its name and value', async () => {
  const s = await setup(spec(false, 'Huis'));
  expect([sheet(s.panel).open, sheet(s.panel).heading]).toEqual([true, 'Huis']);
  expect(s.rows()).toEqual(['Gasten Ja', 'Vakantie Nee', 'Wasbeurten 3', 'Status Iedereen thuis']);
  expect(s.panel.shadowRoot!.querySelectorAll('mh-switch, button.edit')).toHaveLength(0);
});

test('with changing on, the same switch and pencil as on the tile', async () => {
  const s = await setup(spec(true));
  const switches = [...s.panel.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean }>('mh-switch')];
  expect(switches.map((sw) => sw.checked)).toEqual([true, false]);
  switches[1]!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  expect(s.setVariable.mock.calls[0]).toEqual([VARIABLES[0], true]);
  s.panel.shadowRoot!.querySelector<HTMLButtonElement>('button.edit')!.click();
  await new Promise((r) => setTimeout(r, 0));
  expect(s.setVariable.mock.calls[1]).toEqual([VARIABLES[1], 8]);
});

test('closing stops reading', async () => {
  const s = await setup(spec(false));
  expect(s.listeners.size).toBe(1);
  s.panel.spec = null;
  await s.panel.updateComplete;
  expect(s.listeners.size).toBe(0);
});
