// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/panels/add-panel';
import '../../../src/ui/panels/workbench';
import type { WidgetContext } from '../../../src/ui/app/context';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import type { MhOwnWidgets, OpenWorkbench, OwnStand } from '../../../src/ui/panels/own-widgets';
import { createTranslate, t } from '../../../src/i18n';
import { boardFromDashboard } from '../../../src/layout/board';
import { parseWidgetFile, toWidgetCode, toWidgetFileText, type WidgetFile } from '../../../src/widgets/widget-file';
import { camper } from '../../helpers/camper';
import { deep, deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';
import '../../helpers/shadow-focus';

// The ways from the own widgets of the house to the workbench: a new one, one that is here, and the code of one that is not.

afterEach(() => { document.body.replaceChildren(); });

const read = (raw: Record<string, unknown>): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'card', name: 'Kamerkaart', permissions: ['devices'], settings: [{ id: 'lamp', type: 'device', title: 'Lamp' }], html: '<p>hoi</p>', css: 'p { color: red }', js: 'Homey.ready();', ...raw });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const card = (more: Record<string, unknown> = {}): WidgetFile => read(more);
const clock = read({ id: 'clock', name: 'Klok', permissions: [], settings: [] });
const old = read({ id: 'old', name: 'Van vroeger', permissions: [], settings: [] });
const HOUSE = [card(), clock, old];
const from = (id: string) => (id === 'card' ? 'house' : id === 'clock' ? 'other' : null);

const part = (props: Record<string, unknown> = {}) => mount<MhOwnWidgets>('mh-own-widgets', { t, widgets: HOUSE, from, stand: { kind: 'list' }, ...props });
const text = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = (element: Element): string => text(element.shadowRoot as unknown as Element);
type Named = HTMLElement & { label: string };
const buttons = (root: ParentNode): Named[] => [...root.querySelectorAll<Named>('mh-button')];
const button = (root: ParentNode, name: string): Named | undefined => buttons(root).find((one) => text(one) === name);
const row = (element: Element, id: string): HTMLElement => inside(element, `[data-own="${id}"]`);
const focused = (element: Element): Element | null => element.shadowRoot!.activeElement;
/** Everything that is drawn, without the marks that the drawing itself leaves in between. */
const drawn = (element: Element): string => element.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '');

const NEW = 'Nieuwe widget maken';
const OPEN = 'Openen in de werkbank';
const CODE = 'Code bekijken';
const MADE = 'Gemaakt in dit huis';
const OTHER = 'Van een ander';

// ----- where widgets can be made -----

test('a new widget begins above the list, and each one there opens in the workbench', async () => {
  const element = await part({ workbench: 'yes' });
  const opens = record<OpenWorkbench>(element, 'open-workbench');
  const begin = button(element.shadowRoot!, NEW)!;
  expect(begin.compareDocumentPosition(inside(element, '.list')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  begin.click();
  for (const { id } of HOUSE) button(row(element, id), OPEN)!.click();
  expect(opens).toEqual([{ new: true }, { id: 'card' }, { id: 'clock' }, { id: 'old' }]);
  // heard one after another they are told apart
  expect(HOUSE.map(({ id }) => button(row(element, id), OPEN)!.label)).toEqual(['Kamerkaart openen in de werkbank', 'Klok openen in de werkbank', 'Van vroeger openen in de werkbank']);
  expect(text(inside(element, 'mh-note'))).toBe('Zelf een widget maken kan hier, op een laptop of tablet. Hoe een widget werkt, staat met voorbeelden in docs/widgets.md bij de broncode.');
  // placing, sharing and taking one in stay
  expect(buttons(row(element, 'card')).map(({ label }) => label)).toEqual(expect.arrayContaining(['Kamerkaart delen of weghalen', 'Kamerkaart toevoegen']));
  expect(button(element.shadowRoot!, 'Widget toevoegen')).toBeDefined();
});

test('a house without own widgets can begin one, also from a page that is paired away from home', async () => {
  for (const atHomeOnly of [false, true]) {
    const element = await part({ workbench: 'yes', widgets: [], atHomeOnly });
    const opens = record(element, 'open-workbench');
    button(element.shadowRoot!, NEW)!.click();
    expect(opens).toEqual([{ new: true }]);
    document.body.replaceChildren();
  }
});

test('each widget says where it is from as far as that is known', async () => {
  for (const workbench of ['yes', 'read']) {
    const element = await part({ workbench });
    expect(HOUSE.map(({ id }) => [MADE, OTHER].filter((mark) => text(row(element, id)).includes(mark)))).toEqual([[MADE], [OTHER], []]);
    document.body.replaceChildren();
  }
});

test('in English the same stands there', async () => {
  const element = await part({ workbench: 'yes', t: createTranslate('en') });
  for (const word of ['Make a new widget', 'Open in the workbench', 'Made in this house', 'From someone else', 'You can make a widget yourself here, on a laptop or tablet. How a widget works is in docs/widgets.md with the source code, with examples.']) expect(all(element)).toContain(word);
});

// ----- where they can only be read -----

test('where widgets can only be read it says to make them on a larger screen, and nothing can be added or changed', async () => {
  const element = await part({ workbench: 'read' });
  const opens = record<OpenWorkbench>(element, 'open-workbench');
  expect(text(inside(element, 'mh-note'))).toBe('Maak widgets op een groter scherm. Hier kun je de code lezen.');
  for (const word of [NEW, OPEN, t('ownWidgets.add'), t('ownWidgets.makeHere')]) expect(all(element)).not.toContain(word);
  for (const { id } of HOUSE) button(row(element, id), CODE)!.click();
  expect(opens).toEqual([{ id: 'card', read: true }, { id: 'clock', read: true }, { id: 'old', read: true }]);
  expect(button(row(element, 'card'), CODE)!.label).toContain('Kamerkaart');
  expect(element.shadowRoot!.querySelector('.add')).toBeNull();
  // giving one to somebody else changes nothing here
  expect(buttons(row(element, 'card')).map(({ label }) => label)).toContain('Kamerkaart delen');

  const share = await part({ workbench: 'read', stand: { kind: 'share', id: 'card' } });
  expect([button(share.shadowRoot!, 'Code kopiëren'), button(share.shadowRoot!, t('ownWidgets.remove'))].map(Boolean)).toEqual([true, false]);
  expect((await part({ workbench: 'read', stand: { kind: 'import' } })).shadowRoot!.querySelector('mh-text-field, input')).toBeNull();
});

// ----- one that is not in the house yet -----

test('the code of a widget that is not here yet opens in the workbench to read, and the way back leads to the button that had the focus', async () => {
  const element = await part({ workbench: 'yes', widgets: [], stand: { kind: 'import', given: toWidgetCode(card()) } });
  await settle(element);
  const [stands, opens] = [record<OwnStand>(element, 'stand'), record<OpenWorkbench>(element, 'open-workbench')];
  const see = button(element.shadowRoot!, CODE)!;
  see.focus();
  see.click();
  expect([stands, opens]).toEqual([[], [{ widget: card(), read: true }]]);

  const bench = await mount('mh-workbench', { t, readonly: true });
  expect(document.activeElement).toBe(bench);
  bench.remove();
  await settle(element);
  expect(focused(element)).toBe(see);
  expect(all(element)).toContain('Wat deze widget wil');
});

test('it opens with a code that is given along already read, and shows what that wants before it comes in', async () => {
  for (const given of [toWidgetCode(card()), toWidgetFileText(card())]) {
    const element = await part({ workbench: 'yes', widgets: [], stand: { kind: 'import', given } });
    await settle(element);
    await settle(element);
    expect(element.shadowRoot!.querySelector('mh-text-field')).toBeNull();
    expect(all(element)).toContain('Wat deze widget wil');
    expect(text(inside(element, '.checked .other'))).toBe(OTHER);
    expect(focused(element)).toBe(inside(element, '.checked'));
    const installs = record<{ widget: WidgetFile }>(element, 'install-widget');
    button(element.shadowRoot!, 'Toevoegen')!.click();
    expect(installs).toEqual([{ widget: card() }]);
    document.body.replaceChildren();
  }
});

test('a code that is given along and cannot be read stands in the field, with why', async () => {
  const element = await part({ workbench: 'yes', stand: { kind: 'import', given: 'EW2.abc.def' } });
  expect(inside<HTMLElement & { value: string }>(element, 'mh-text-field').value).toBe('EW2.abc.def');
  expect(text(inside(element, 'mh-note[tone="error"]'))).toBe(t('ownWidgets.damaged'));
});

test('another code that is given along takes the place of the one before it, and drawing again reads nothing anew', async () => {
  const element = await part({ workbench: 'yes', widgets: [], stand: { kind: 'import', given: toWidgetCode(card()) } });
  element.stand = { kind: 'import', given: toWidgetCode(clock) };
  await settle(element);
  expect(inside(element, '.checked').getAttribute('aria-label')).toBe('Klok');
  button(element.shadowRoot!, 'Andere code')!.click();
  await settle(element);
  element.requestUpdate();
  await settle(element);
  expect(inside<HTMLElement & { value: string }>(element, 'mh-text-field').value).toBe('');
});

// ----- the window around it -----

async function addPanel(props: Record<string, unknown> = {}, more: Partial<WidgetContext> = {}) {
  const fake = camper();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => HOUSE, ownLatest: () => 2, ownPlaced: () => 0, ...more };
  const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, from, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1', ...props });
  const own = (): MhOwnWidgets => deep(element, 'mh-own-widgets') as MhOwnWidgets;
  const sheet = () => deep(element, 'mh-sheet') as HTMLElement & { heading: string; subheading: string; back: boolean };
  const wait = async (): Promise<void> => { for (let i = 0; i < 3; i += 1) { await settle(element); await settle(own()); } };
  return { element, own, sheet, wait };
}
const choose = (element: Element, value: string): void => { deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true })); };

test('the window for adding tells its own widgets what the workbench is for, and without a word widgets can be made there', async () => {
  const plain = await addPanel();
  choose(plain.element, 'widgets');
  await plain.wait();
  expect([plain.element.workbench, plain.own().workbench]).toEqual(['yes', 'yes']);
  expect(deepText(plain.element)).toContain(NEW);
  document.body.replaceChildren();

  const p = await addPanel({ workbench: 'yes' });
  // it still begins with the devices
  expect(p.element.tab).toBe('devices');
  choose(p.element, 'widgets');
  await p.wait();
  const opens = record<OpenWorkbench>(p.element, 'open-workbench');
  button(p.own().shadowRoot!, NEW)!.click();
  expect(opens).toEqual([{ new: true }]);
});

test('from the workbench the window goes at once to a widget that still has to be taken in, open or not', async () => {
  const at: OwnStand = { kind: 'import', given: toWidgetCode(clock) };
  const p = await addPanel({ workbench: 'yes', at }, { own: () => [] });
  await p.wait();
  expect([p.element.tab, p.sheet().heading, p.sheet().back]).toEqual(['widgets', 'Widget toevoegen', true]);
  expect(inside(p.own(), '.checked').getAttribute('aria-label')).toBe('Klok');
  p.sheet().dispatchEvent(new CustomEvent('back'));
  await p.wait();
  // it was gone to once: drawing again does not go there again
  p.element.requestUpdate();
  await p.wait();
  expect(p.element.own).toEqual({ kind: 'list' });
  p.element.at = { kind: 'import', given: toWidgetCode(card()) };
  await p.wait();
  expect(inside(p.own(), '.checked').getAttribute('aria-label')).toBe('Kamerkaart');
});

test('where widgets can only be read the window shows them and nothing else', async () => {
  const p = await addPanel({ workbench: 'read', board: null }, { apps: async () => ({ state: 'ok', widgets: [{ ref: 'app:x:y', app: 'X', name: 'Y' }] }) as never });
  await p.wait();
  // nothing goes on a dashboard from here, so none is named, and what they are stands there once
  expect([p.sheet().heading, p.sheet().subheading]).toEqual(['Eigen widgets', '']);
  expect(deepText(p.element).match(/Eigen widgets/g) ?? []).toHaveLength(1);
  expect(p.element.shadowRoot!.querySelector('mh-choice-group, mh-device-list, .add, [data-widget], [data-app-widget]')).toBeNull();
  expect(deepText(p.element)).toContain('Maak widgets op een groter scherm.');
  button(row(p.own(), 'card'), '')!.click();
  await p.wait();
  expect([p.sheet().heading, p.sheet().back]).toEqual(['Kamerkaart delen', true]);
  p.sheet().dispatchEvent(new CustomEvent('back'));
  await p.wait();
  expect(p.sheet().heading).toBe('Eigen widgets');
});
