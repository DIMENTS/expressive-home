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

// ----- over the whole screen -----

type Radios = HTMLElement & { value: string; label: string; options: { id: string; label: string }[] };
const HIDE = 'Kop verbergen';
const FULL = 'Heel scherm';
const switches = (panel: MhBoardLayoutPanel) => [...panel.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean; label: string }>('mh-switch')];
const switchOf = (panel: MhBoardLayoutPanel, label: string) => switches(panel).find((one) => one.label === label)!;
const cornersOf = (panel: MhBoardLayoutPanel) => panel.shadowRoot!.querySelector<Radios>('mh-radio-list');
const arrangements = (panel: MhBoardLayoutPanel) => record<{ arrangement: BoardArrangement | null }>(panel, 'set-arrangement');

test('where the whole screen cannot be, nothing of it is there', async () => {
  const usual = await openPanel({ arrangement: { kind: 'panel', hideHeader: true } });
  const plain = usual.shadowRoot!.innerHTML;
  const none = await openPanel({ arrangement: { kind: 'panel', hideHeader: true }, full: 'none' });
  expect(none.shadowRoot!.innerHTML).toBe(plain);
  expect([switches(none).map(({ label }) => label), cornersOf(none)]).toEqual([[HIDE], null]);
  // something that cannot be, and is not on either, is not offered
  expect(switches(await openPanel({ arrangement: { kind: 'panel' }, full: 'tile' })).map(({ label }) => label)).toEqual([HIDE]);
  for (const arrangement of [null, { kind: 'grid', columns: 3 }] as const) expect(switches(await openPanel({ arrangement, full: 'yes' }))).toEqual([]);
});

test('the switch says what goes, on a phone too; turned on, a corner can be chosen', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel' }, full: 'yes' });
  expect(switches(panel).map(({ label, checked }) => [label, checked])).toEqual([[HIDE, false], [FULL, false]]);
  const text = deepText(panel);
  expect(text).toContain('De zijbalk en de kop verdwijnen; de hoekknop brengt je naar de rest.');
  expect(text).toContain('Op een telefoon gaat ook de balk onderin weg, en veeg je niet naar een ander dashboard.');
  expect(cornersOf(panel)).toBeNull();
  const events = arrangements(panel);
  change(switchOf(panel, FULL), { checked: true });
  expect(events).toEqual([{ arrangement: { kind: 'panel', full: true } }]);

  panel.arrangement = { kind: 'panel', full: true };
  await settle(panel);
  expect(switchOf(panel, FULL).checked).toBe(true);
  const corners = cornersOf(panel)!;
  expect([corners.label, corners.value, corners.options.map(({ id, label }) => [id, label])]).toEqual(['Hoekknop', 'br', [
    ['br', 'Rechtsonder'], ['bl', 'Linksonder'], ['tr', 'Rechtsboven'], ['tl', 'Linksboven'],
  ]]);
});

test('another corner is reported, the usual one is not written down', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', full: true }, full: 'yes' });
  const events = arrangements(panel);
  change(cornersOf(panel)!, { value: 'tl' });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', full: true, corner: 'tl' } });
  panel.arrangement = { kind: 'panel', full: true, corner: 'tl' };
  await settle(panel);
  expect(cornersOf(panel)!.value).toBe('tl');
  change(cornersOf(panel)!, { value: 'br' });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', full: true } });
});

test('each choice keeps the others; a corner goes with the whole screen', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', hideHeader: true, full: true, corner: 'bl' }, full: 'yes' });
  const events = arrangements(panel);
  change(switchOf(panel, HIDE), { checked: false });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', full: true, corner: 'bl' } });
  change(cornersOf(panel)!, { value: 'tr' });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', hideHeader: true, full: true, corner: 'tr' } });
  change(switchOf(panel, FULL), { checked: false });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', hideHeader: true } });
  panel.arrangement = { kind: 'panel', hideHeader: true };
  await settle(panel);
  change(switchOf(panel, FULL), { checked: true });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', hideHeader: true, full: true } });
  // also where the switch is not there: nobody turned it off
  panel.full = 'none';
  panel.arrangement = { kind: 'panel', full: true, corner: 'bl' };
  await settle(panel);
  change(switchOf(panel, HIDE), { checked: true });
  expect(events.at(-1)).toEqual({ arrangement: { kind: 'panel', hideHeader: true, full: true, corner: 'bl' } });
});

test('from a panel to a grid and back begins without it', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', full: true, corner: 'bl' }, full: 'yes' });
  const events = arrangements(panel);
  change(panel.shadowRoot!.querySelector('mh-choice-group')!, { value: 'grid' });
  panel.arrangement = { kind: 'grid', columns: 3 };
  await settle(panel);
  change(panel.shadowRoot!.querySelector('mh-choice-group')!, { value: 'panel' });
  expect(events).toEqual([{ arrangement: { kind: 'grid', columns: 3 } }, { arrangement: { kind: 'panel' } }]);
});

test('when what stands on it cannot fill the screen any more it says so, and it can be turned off', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', full: true, corner: 'bl' }, full: 'tile' });
  expect(switchOf(panel, FULL).checked).toBe(true);
  expect(deepText(panel)).toContain('Dit paneel toont nu iets dat het hele scherm niet kan vullen. Je ziet het gewone paneel.');
  // there is no button to put in a corner now
  expect(cornersOf(panel)).toBeNull();
  const events = arrangements(panel);
  change(switchOf(panel, FULL), { checked: false });
  expect(events).toEqual([{ arrangement: { kind: 'panel' } }]);
});

test('on a tablet with the kiosk app it can be chosen for the other screens, and it says so', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', full: true }, full: 'fully' });
  expect(deepText(panel)).toContain('Op deze tablet met Fully Kiosk zie je het gewone paneel; op andere schermen het hele scherm.');
  expect(cornersOf(panel)!.value).toBe('br');
  const events = arrangements(panel);
  change(switchOf(panel, FULL), { checked: false });
  expect(events).toEqual([{ arrangement: { kind: 'panel' } }]);
});

test('with the keyboard, and with names a screen reader says', async () => {
  const panel = await openPanel({ arrangement: { kind: 'panel', full: true }, full: 'yes', t: createTranslate('en') });
  const events = arrangements(panel);
  const toggle = deepAll(panel, '[role="switch"]').find((one) => one.getAttribute('aria-label') === 'Full screen')!;
  expect([toggle.tabIndex, toggle.getAttribute('aria-checked')]).toEqual([0, 'true']);
  const group = deepAll(panel, '[role="radiogroup"]').find((one) => one.getAttribute('aria-label') === 'Corner button')!;
  const radios = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  expect(radios.map((radio) => [radio.getAttribute('aria-label'), radio.getAttribute('aria-checked'), radio.tabIndex])).toEqual([
    ['Bottom right', 'true', 0], ['Bottom left', 'false', -1], ['Top right', 'false', -1], ['Top left', 'false', -1],
  ]);
  radios[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true }));
  toggle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true }));
  expect(events).toEqual([{ arrangement: { kind: 'panel', full: true, corner: 'bl' } }, { arrangement: { kind: 'panel' } }]);
});
