// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import type { BoardArrangement } from '../../../src/layout/types';
import '../../../src/ui/panels/board-layout-panel';
import type { MhBoardLayoutPanel } from '../../../src/ui/panels/board-layout-panel';
import '../../../src/ui/panels/name-icon-dialog';
import type { MhNameIconDialog } from '../../../src/ui/panels/name-icon-dialog';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const openPanel = (props: Record<string, unknown> = {}) => mount<MhBoardLayoutPanel>('mh-board-layout-panel', {
  open: true, boardName: 'Woonkamer', arrangement: null, isOverview: false, automatic: false, ...props,
});
const change = (element: Element, detail: unknown) => element.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));

test('standard arrangement shows kind choices only and switching to grid defaults to 3 columns', async () => {
  const panel = await openPanel();
  const sheet = inside<HTMLElement & { heading: string; subheading: string }>(panel, 'mh-sheet');
  expect([sheet.heading, sheet.subheading]).toEqual(['Dashboard-indeling', 'Woonkamer']);
  const groups = [...panel.shadowRoot!.querySelectorAll<HTMLElement & { value: string; options: { id: string; label: string }[] }>('mh-choice-group')];
  expect(groups).toHaveLength(1);
  expect(groups[0]!.value).toBe('standard');
  expect(groups[0]!.options.map((o) => [o.id, o.label])).toEqual([
    ['standard', 'Standaard'],
    ['grid', 'Raster'],
    ['panel', 'Paneel'],
  ]);
  expect(panel.shadowRoot!.querySelector('mh-switch')).toBeNull();
  expect(panel.shadowRoot!.querySelector('mh-note')).toBeNull();

  const events = record<{ arrangement: BoardArrangement | null }>(panel, 'set-arrangement');
  change(groups[0]!, { value: 'grid' });
  expect(events).toEqual([{ arrangement: { kind: 'grid', columns: 3 } }]);
});

test('grid arrangement shows columns 1..4 and help text, and emits column changes', async () => {
  const panel = await openPanel({ arrangement: { kind: 'grid', columns: 2 } });
  const groups = [...panel.shadowRoot!.querySelectorAll<HTMLElement & { value: string; options: { id: string; label: string }[] }>('mh-choice-group')];
  expect(groups).toHaveLength(2);
  expect(groups[0]!.value).toBe('grid');
  expect(groups[1]!.value).toBe('2');
  expect(groups[1]!.options.map((o) => o.id)).toEqual(['1', '2', '3', '4']);
  expect(deepText(panel)).toContain('Op smallere schermen schaalt het aantal kolommen vanzelf terug.');

  const events = record<{ arrangement: BoardArrangement | null }>(panel, 'set-arrangement');
  change(groups[1]!, { value: '4' });
  change(groups[0]!, { value: 'standard' });
  expect(events).toEqual([
    { arrangement: { kind: 'grid', columns: 4 } },
    { arrangement: null },
  ]);
});

test('panel arrangement shows hideHeader switch and emits toggled arrangement', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel' } });
  const groups = [...panel.shadowRoot!.querySelectorAll<HTMLElement & { value: string }>('mh-choice-group')];
  expect(groups).toHaveLength(1);
  expect(groups[0]!.value).toBe('panel');
  const toggle = inside<HTMLElement & { checked: boolean; label: string }>(panel, 'mh-switch');
  expect(toggle.checked).toBe(false);
  expect(toggle.label).toBe('Kop verbergen');
  expect(deepText(panel)).toContain('Alarmen blijven altijd zichtbaar.');

  const events = record<{ arrangement: BoardArrangement | null }>(panel, 'set-arrangement');
  change(toggle, { checked: true });
  expect(events).toEqual([{ arrangement: { kind: 'panel', hideHeader: true } }]);

  panel.arrangement = { kind: 'panel', hideHeader: true };
  await settle(panel);
  expect(inside<HTMLElement & { checked: boolean }>(panel, 'mh-switch').checked).toBe(true);
  change(inside(panel, 'mh-switch'), { checked: false });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel' } });
});

test('overview note appears only when isOverview and automatic are both true', async () => {
  const auto = await openPanel({ isOverview: true, automatic: true });
  expect(auto.shadowRoot!.querySelector('mh-note')!.textContent).toContain('Terug naar automatisch kan altijd.');
  auto.automatic = false;
  await settle(auto);
  expect(auto.shadowRoot!.querySelector('mh-note')).toBeNull();
});

test('board-layout-panel forwards close and follows the language', async () => {
  const panel = await openPanel({ t: createTranslate('en') });
  expect(inside<HTMLElement & { heading: string }>(panel, 'mh-sheet').heading).toBe('Dashboard layout');
  const closes = record(panel, 'close');
  inside(panel, 'mh-sheet').dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  expect(closes).toHaveLength(1);
});

test('name-icon-dialog with chooseArrangement lets the user pick Standard, Grid or Panel', async () => {
  const dialog = await mount<MhNameIconDialog>('mh-name-icon-dialog', {
    heading: 'Nieuw dashboard', confirmLabel: 'Maken', name: '', namePlaceholder: 'Buiten', icon: 'dashboard',
    kindChoice: 'none', chooseArrangement: true,
  });
  dialog.open = true;
  await settle(dialog);
  const confirms = record<{ kind: string; name: string | null; icon: string | null; arrangement?: BoardArrangement | null }>(dialog, 'confirm');
  const choice = deep(dialog, 'mh-choice-group') as HTMLElement & { value: string; options: { id: string; label: string }[] };
  expect(choice.value).toBe('standard');
  expect(choice.options.map((o) => [o.id, o.label])).toEqual([
    ['standard', 'Standaard'],
    ['grid', 'Raster'],
    ['panel', 'Paneel'],
  ]);
  const save = () => deepAll(dialog, 'mh-button').find((b) => b.textContent!.trim() === 'Maken')!.click();
  save();
  expect(confirms.at(-1)).toEqual({ kind: 'own', name: null, icon: 'dashboard', arrangement: null });

  change(choice, { value: 'grid' });
  await settle(dialog);
  save();
  expect(confirms.at(-1)).toEqual({ kind: 'own', name: null, icon: 'dashboard', arrangement: { kind: 'grid', columns: 3 } });

  change(choice, { value: 'panel' });
  await settle(dialog);
  save();
  expect(confirms.at(-1)).toEqual({ kind: 'own', name: null, icon: 'dashboard', arrangement: { kind: 'panel' } });

  // reopening resets arrangement back to standard
  dialog.open = false;
  await settle(dialog);
  dialog.open = true;
  await settle(dialog);
  expect((deep(dialog, 'mh-choice-group') as HTMLElement & { value: string }).value).toBe('standard');
});
