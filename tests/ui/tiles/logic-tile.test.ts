// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhLogicFace } from '../../../src/ui/tiles/logic-face';
import type { DashboardStatus } from '../../../src/ui/app/context';
import type { Density } from '../../../src/theme/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Variable } from '../../../src/widgets/logic';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const VARIABLES: Variable[] = [
  { id: 'holiday', name: 'Vakantie', type: 'boolean', value: false },
  { id: 'guests', name: 'Gasten', type: 'boolean', value: true },
  { id: 'washes', name: 'Wasbeurten', type: 'number', value: 3 },
  { id: 'target', name: 'Streeftemperatuur', type: 'number', value: 20.5 },
  { id: 'status', name: 'Status', type: 'string', value: 'Iedereen thuis' },
];
const spec = (size: 'single' | 'wide', variables: string, adjust = false, label?: string): WidgetTileSpec =>
  ({ kind: 'widget', id: 'l-1', size, widget: 'logic', settings: { variables, adjust }, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec, state: ReadState<Variable[]> = { value: VARIABLES, at: 1, error: null }, { density = 'comfortable' as Density, editing = false, status = {} as Partial<DashboardStatus> } = {}) {
  const fake = fakeContext([], status);
  const listeners = new Set<(s: ReadState<Variable[]>) => void>();
  let now = state;
  const source = {
    get: () => now, refresh: vi.fn(), clear: () => {},
    listen: vi.fn((listener: (s: ReadState<Variable[]>) => void) => { listeners.add(listener); listener(now); return () => listeners.delete(listener); }),
    tell(next: ReadState<Variable[]>) { now = next; for (const listener of listeners) listener(next); },
  };
  const setVariable = vi.fn(async (_variable: Variable, _value: boolean | number) => true);
  const askNumber = vi.fn(async (_variable: Variable): Promise<number | null> => 4);
  const openLogic = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, variables: source as never, setVariable, askNumber, openLogic };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  tile.editing = editing;
  document.body.append(tile);
  await tile.updateComplete;
  const face = inside(tile, 'mh-logic-face') as MhLogicFace;
  await face.updateComplete;
  const root = face.shadowRoot!;
  // a row or cell as its name and value, each read apart
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((node) => {
    const parts = [...node.querySelectorAll('.what, .value')];
    return (parts.length > 0 ? parts.map((part) => part.textContent!).join(' ') : node.textContent!).replace(/\s+/g, ' ').trim();
  });
  const switches = () => [...root.querySelectorAll<HTMLElement & { checked: boolean; disabled: boolean; label: string }>('mh-switch')];
  const pencils = () => [...root.querySelectorAll<HTMLButtonElement>('button.edit')];
  const settle = async () => { await vi.advanceTimersByTimeAsync(0); await face.updateComplete; };
  return { tile, face, root, texts, switches, pencils, setVariable, askNumber, openLogic, source, settle, ...fake };
}

test('narrow with one: the value large and its name under it, as a sensor; the head says Logic', async () => {
  const s = await setup(spec('single', 'target'));
  expect(s.texts('.head .name')).toEqual(['Logic']);
  expect(inside(s.face, '.head mh-icon').getAttribute('name')).toBe('tune');
  expect([s.texts('.one .value'), s.texts('.one .what')]).toEqual([['20,5'], ['Streeftemperatuur']]);
  expect(inside(s.face, '.one').getAttribute('part')).toBe('variable');
});

test('narrow with two: one under the other, the name and the value; with more, the first and "More +N"', async () => {
  const s = await setup(spec('single', 'holiday,washes'));
  expect(s.texts('.rows .row')).toEqual(['Vakantie Nee', 'Wasbeurten 3']);
  const more = await setup(spec('single', 'holiday,washes,guests,status'));
  expect(more.texts('.rows .row:not(.more)')).toEqual(['Vakantie Nee']);
  const button = inside<HTMLButtonElement>(more.face, 'button.more');
  expect(more.texts('button.more')).toEqual(['Meer +3']);
  expect(button.getAttribute('aria-label')).toBe('Alle 4 variabelen');
  button.click();
  expect(more.openLogic).toHaveBeenCalledWith(more.tile.spec);
});

test('wide: up to three in cells, the name above the value, in the order chosen; with more, two and "More +N"', async () => {
  const s = await setup(spec('wide', 'washes,holiday,status', false, 'Huis'));
  expect(s.texts('.head .name')).toEqual(['Huis']);
  expect(s.texts('.cells .cell')).toEqual(['Wasbeurten 3', 'Vakantie Nee', 'Status Iedereen thuis']);
  expect([...s.root.querySelectorAll('.cell')].every((cell) => cell.getAttribute('part') === 'variable')).toBe(true);
  const more = await setup(spec('wide', 'holiday,guests,washes,target,status,gone'));
  expect(more.texts('.cells .cell:not(.more)')).toEqual(['Vakantie Nee', 'Gasten Ja']);
  expect(more.texts('.cells .more')).toEqual(['Meer +3']);
});

test('only to look at unless changing is on: no switch, no pencil', async () => {
  const s = await setup(spec('wide', 'holiday,guests,washes'));
  expect([s.switches().length, s.pencils().length]).toEqual([0, 0]);
});

test('changing on: a yes/no is a switch; a tap changes it at once, and back when the hub would not', async () => {
  const s = await setup(spec('wide', 'holiday,guests,washes', true));
  expect(s.switches().map((sw) => [sw.label, sw.checked, sw.disabled])).toEqual([['Vakantie', false, false], ['Gasten', true, false]]);
  s.switches()[0]!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  expect(s.setVariable.mock.calls[0]).toEqual([VARIABLES[0], true]);
  await s.face.updateComplete;
  expect(s.switches()[0]!.checked).toBe(true);
  // the hub would not: as it was
  s.setVariable.mockResolvedValueOnce(false);
  s.switches()[1]!.dispatchEvent(new CustomEvent('change', { detail: { checked: false } }));
  await s.settle();
  expect(s.switches()[1]!.checked).toBe(true);
  // what the hub says next counts again
  s.source.tell({ value: VARIABLES.map((v) => (v.id === 'holiday' ? { ...v, value: true } : v)), at: 2, error: null });
  await s.face.updateComplete;
  expect(s.switches().map((sw) => sw.checked)).toEqual([true, true]);
});

test('a read that began before the hub took a change does not put it back; one that began after says what the hub has', async () => {
  const s = await setup(spec('wide', 'holiday,guests', true));
  const began = Date.now();
  await vi.advanceTimersByTimeAsync(1_000);
  s.switches()[0]!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  await s.settle();
  // asked before the change, so still as it was
  s.source.tell({ value: VARIABLES, at: Date.now(), asked: began, error: null });
  await s.settle();
  expect(s.switches()[0]!.checked).toBe(true);
  // asked after it: someone set it back meanwhile
  await vi.advanceTimersByTimeAsync(1_000);
  s.source.tell({ value: VARIABLES, at: Date.now(), asked: Date.now(), error: null });
  await s.settle();
  expect(s.switches()[0]!.checked).toBe(false);
});

test('changing on: a number has a pencil that asks for the new one; only what comes back is sent', async () => {
  const s = await setup(spec('wide', 'washes,status', true));
  const [pencil] = s.pencils();
  expect(pencil!.getAttribute('aria-label')).toBe('Wasbeurten aanpassen');
  pencil!.click();
  await s.settle();
  expect(s.askNumber).toHaveBeenCalledWith(VARIABLES[2]);
  expect(s.setVariable.mock.calls[0]).toEqual([VARIABLES[2], 4]);
  expect(s.texts('.cell .value')[0]).toBe('4');
  s.askNumber.mockResolvedValueOnce(null);
  pencil!.click();
  await s.settle();
  expect(s.setVariable).toHaveBeenCalledTimes(1);
  // text stays only to read
  expect(s.pencils()).toHaveLength(1);
});

test('a key that may read but not change Logic: the switch grey, no pencil to tap, and it says why', async () => {
  const s = await setup(spec('wide', 'holiday,washes', true), undefined, { status: { missingWidgets: ['changeLogic'] } });
  expect(s.switches().map((sw) => sw.disabled)).toEqual([true]);
  expect(s.pencils().every((pencil) => pencil.disabled)).toBe(true);
  expect(s.texts('.note')).toEqual(['Deze sleutel mag Logic niet aanpassen']);
});

test('while editing nothing changes: the values only', async () => {
  const s = await setup(spec('wide', 'holiday,washes', true), undefined, { editing: true });
  expect([s.switches().length, s.pencils().length]).toEqual([0, 0]);
  expect(s.texts('.cell .value')).toEqual(['Nee', '3']);
});

test('what it says when there is nothing to show', async () => {
  const say = async (state: ReadState<Variable[]>, variables = 'holiday') => {
    const s = await setup(spec('single', variables), state);
    const said = s.texts('.say');
    const loading = s.root.querySelector('.loading') !== null;
    s.tile.remove();
    return [said, loading];
  };
  expect(await say({ value: null, at: null, error: null })).toEqual([[], true]);
  expect(await say({ value: VARIABLES, at: 1, error: null }, '')).toEqual([['Kies variabelen'], false]);
  expect(await say({ value: VARIABLES, at: 1, error: null }, 'gone')).toEqual([['Kies variabelen'], false]);
  expect(await say({ value: [], at: 1, error: null })).toEqual([['Je Homey heeft nog geen variabelen.'], false]);
  expect(await say({ value: null, at: null, error: 'no-right' })).toEqual([['Geen recht op Logic'], false]);
  expect(await say({ value: null, at: null, error: 'update' })).toEqual([['Werk het appje op je Homey bij'], false]);
  expect(await say({ value: null, at: null, error: 'home-only' })).toEqual([['Alleen thuis te zien'], false]);
  // a hub without Logic at all, as one without variables
  expect(await say({ value: null, at: null, error: 'none' })).toEqual([['Je Homey heeft nog geen variabelen.'], false]);
  expect(await say({ value: null, at: null, error: 'failed' })).toEqual([['Geen verbinding'], false]);
  const refused = await setup(spec('single', 'holiday'), { value: null, at: null, error: 'no-right' });
  expect([refused.texts('.say'), refused.texts('.unseen')]).toEqual([['Geen recht op Logic'], ['Deze sleutel mag Logic niet zien.']]);
  refused.tile.remove();
  // the page of the app on the hub has no key: the app may not
  const app = await setup(spec('single', 'holiday'), { value: null, at: null, error: 'no-right' }, { status: { served: true } });
  expect([app.texts('.say'), app.texts('.unseen')]).toEqual([['Het appje mag dit niet'], ['Het appje op je Homey mag dit niet lezen.']]);
});

test('the hub out of reach after a read: the last values, faded', async () => {
  const s = await setup(spec('wide', 'holiday,washes'), { value: VARIABLES, at: 1, error: 'failed' });
  expect(s.texts('.cell .value')).toEqual(['Nee', '3']);
  expect(inside(s.face, '.cells').classList.contains('stale')).toBe(true);
});

test('compact: one is a line with its name and value side by side, as two are, so it fits a compact tile', async () => {
  const s = await setup(spec('single', 'target'), undefined, { density: 'compact' });
  expect(s.root.querySelector('.one')).toBeNull();
  expect(s.texts('.rows .row')).toEqual(['Streeftemperatuur 20,5']);
  expect(inside(s.face, '.rows .row').getAttribute('part')).toBe('variable');
});

test('compact: no head', async () => {
  const s = await setup(spec('wide', 'holiday,washes'), undefined, { density: 'compact' });
  expect(s.root.querySelector('.head')).toBeNull();
  expect(s.texts('.cell .value')).toEqual(['Nee', '3']);
});

test('while editing "More" is no button of its own: the tile is the one button, and the count stays to read', async () => {
  for (const size of ['single', 'wide'] as const) {
    const s = await setup(spec(size, 'holiday,guests,washes,target'), undefined, { editing: true });
    expect(s.root.querySelector('button.more')).toBeNull();
    expect(s.texts('.more')).toEqual([size === 'wide' ? 'Meer +2' : 'Meer +3']);
    s.tile.remove();
  }
});

test('"More" is as large to touch as any button, also in a cell of a compact tile', async () => {
  for (const [size, density] of [['single', 'comfortable'], ['wide', 'comfortable'], ['wide', 'compact']] as const) {
    const s = await setup(spec(size, 'holiday,guests,washes,target'), undefined, { density });
    expect(inside(s.face, 'button.more').classList.contains('hit')).toBe(true);
    s.tile.remove();
  }
});
