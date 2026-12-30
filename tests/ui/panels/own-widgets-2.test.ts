// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import '../../../src/ui/panels/add-panel';
import type { WidgetContext } from '../../../src/ui/app/context';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import { MhOwnWidgets, type OpenWorkbench, type OwnStand } from '../../../src/ui/panels/own-widgets';
import { createTranslate, t } from '../../../src/i18n';
import { boardFromDashboard } from '../../../src/layout/board';
import { NOT_YET, describePermissions, type WidgetPermission } from '../../../src/widgets/permissions';
import { WIDGET_FILE_LIMIT, parseWidgetFile, toWidgetCode, toWidgetFileText, type WidgetFile } from '../../../src/widgets/widget-file';
import { camper } from '../../helpers/camper';
import { deep, deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';
import '../../helpers/shadow-focus';

// Taking in a widget: what it wants, its code and where it will run stand there before it is added.

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });
/** As if this is something the dashboard cannot give yet, until the test is over. */
const later = (permission: WidgetPermission): void => {
  const list = NOT_YET as Set<WidgetPermission>;
  if (list.has(permission)) return;
  list.add(permission);
  onTestFinished(() => { list.delete(permission); });
};

const read = (raw: Record<string, unknown>): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', id: 'card', name: 'Kamerkaart', html: '<p id="p">hoi</p>', css: 'p { color: red }', js: 'Homey.ready();', ...raw });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const ROOM = { id: 'room', type: 'zone', title: 'Kamer' };
const card = (more: Record<string, unknown> = {}): WidgetFile =>
  read({ version: 2, widgetVersion: '2.0.0', permissions: ['devices', 'zones', 'history', 'weather'], sizes: { cols: [1, 4], rows: [1, 3], panel: true }, settings: [ROOM], ...more });
const gauge = (): WidgetFile => read(JSON.parse(readFileSync('docs/widgets/gauge.widget.json', 'utf8')) as Record<string, unknown>);

const part = (props: Record<string, unknown> = {}) => mount<MhOwnWidgets>('mh-own-widgets', { t, widgets: [], stand: { kind: 'import' }, ...props });
const text = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = (element: Element): string => text(element.shadowRoot as unknown as Element);
const button = (element: Element, name: string): HTMLElement | undefined => [...element.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => text(one) === name);
const focused = (element: Element): Element | null => element.shadowRoot!.activeElement;

async function paste(element: MhOwnWidgets, code: string): Promise<void> {
  inside(element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: code } }));
  await settle(element);
  await settle(element);
}
async function pasted(widget: WidgetFile, props: Record<string, unknown> = {}): Promise<MhOwnWidgets> {
  const element = await part(props);
  await paste(element, toWidgetCode(widget));
  return element;
}
async function chooseFile(element: MhOwnWidgets, name: string, content: string): Promise<void> {
  const input = inside<HTMLInputElement>(element, 'input[type="file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([content], name)] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => { expect(element.shadowRoot!.querySelector('.given')).not.toBeNull(); });
}

test('a good code folds the field into one row with how it begins; another code brings the empty field back, with the focus in it', async () => {
  const code = toWidgetCode(card());
  const element = await pasted(card());
  expect(element.shadowRoot!.querySelector('mh-text-field')).toBeNull();
  const shown = text(inside(element, '.given .start'));
  expect(shown.length).toBeGreaterThan(12);
  expect(code.startsWith(shown)).toBe(true);
  // whoever pasted it with the keyboard is not left nowhere
  expect(focused(element)).toBe(inside(element, '.checked'));
  expect(inside(element, '.checked').getAttribute('aria-label')).toBe('Kamerkaart');
  button(element, 'Andere code')!.click();
  await settle(element);
  await settle(element);
  const field = inside<HTMLElement & { value: string }>(element, 'mh-text-field');
  expect(field.value).toBe('');
  expect(focused(element)).toBe(field);
  expect(element.shadowRoot!.querySelector('.given')).toBeNull();
  expect(button(element, 'Toevoegen')).toBeUndefined();
});

test('of a file its name stands there', async () => {
  const element = await part();
  await chooseFile(element, 'mijn-kaart.widget.json', toWidgetFileText(card()));
  await settle(element);
  expect(text(inside(element, '.given .start'))).toBe('mijn-kaart.widget.json');
  expect(focused(element)).toBe(inside(element, '.checked'));
  button(element, 'Andere code')!.click();
  await settle(element);
  await paste(element, toWidgetCode(card()));
  expect(text(inside(element, '.given .start'))).toMatch(/^EW2\./);
});

test('a code that is not right keeps the field and says why at once', async () => {
  const element = await part();
  await paste(element, 'EW2.abc.def');
  expect(inside<HTMLElement & { value: string }>(element, 'mh-text-field').value).toBe('EW2.abc.def');
  const note = inside(element, 'mh-note[tone="error"]');
  expect([text(note), note.getAttribute('role')]).toEqual(['De code is beschadigd. Kopieer hem nog eens helemaal.', 'alert']);
});

test('under the name stand its version, how large it is and the sizes it can have, and that it is from somebody else', async () => {
  const about = async (widget: WidgetFile): Promise<string> => text(inside(await pasted(widget), '.about'));
  const large = card({ js: `Homey.ready(); // ${'x'.repeat(13_400)}` });
  expect(await about(large)).toBe('Versie 2.0.0 · 14 kB · 1 × 1 tot 4 × 3, ook als paneel');
  // none of them breaks in the middle of a line
  expect(inside(await pasted(large), '.about').textContent).toContain('1\u00a0×\u00a01 tot 4\u00a0×\u00a03');
  expect(await about(card({ sizes: { cols: [2, 2], rows: [2, 2] } }))).toBe('Versie 2.0.0 · 1 kB · 2 × 2');
  expect(await about(card({ sizes: { cols: [2, 3], rows: [1, 1] }, widgetVersion: undefined }))).toBe('Versie – · 1 kB · 2 × 1 tot 3 × 1');
  expect(text(inside(await pasted(card()), '.other'))).toBe('Van een ander');
  expect(text(inside(await pasted(gauge()), '.other'))).toBe('Van een ander');
});

test('every line of what it wants stands there in its order, what it may never do after it', async () => {
  const widget = card({ permissions: ['weather', 'control', 'devices', 'flows', 'zones'], settings: [ROOM, { id: 'flow', type: 'flow', title: 'Flow' }] });
  const element = await pasted(widget);
  const view = describePermissions(widget, t);
  expect(text(inside(element, '.checked h3'))).toBe('Wat deze widget wil');
  const lines = [...element.shadowRoot!.querySelectorAll('.wants li')];
  const wants = lines.filter((line) => !line.classList.contains('no'));
  expect(wants.map((line) => [text(line.querySelector('b')!), text(line.querySelector('small')!)])).toEqual(view.wants.map((line) => [line.text, line.help]));
  expect(lines.slice(wants.length).map(text)).toEqual(view.never.map((line) => `Mag niet: ${line}`));
  // seen it is a sign, heard it are words
  expect(lines.slice(wants.length).every((line) => line.querySelector('mh-icon')?.getAttribute('name') === 'block' && line.querySelector('.unseen')?.textContent === 'Mag niet: ')).toBe(true);
  // what can make something happen stands out by its colour, and by its icon for who does not see that
  const icon = (line: Element): string => line.querySelector('mh-icon')!.getAttribute('name')!;
  const marked = wants.filter((line) => line.classList.contains('marked'));
  expect(marked.map((line) => text(line.querySelector('b')!))).toEqual(['Bedient de apparaten die je kiest', 'Start de flows die je kiest']);
  const others = wants.filter((line) => !marked.includes(line)).map(icon);
  for (const line of marked) expect(others).not.toContain(icon(line));
  expect(new Set(marked.map(icon)).size).toBe(1);
});

test('a line without more to say has no empty line under it', async () => {
  const element = await pasted(card({ permissions: ['devices', 'control'], settings: [{ id: 'lamps', type: 'devices', title: 'Lampen', max: 4 }] }));
  const first = inside(element, '.wants li');
  expect(text(first)).toBe('Tot 4 apparaten die jij kiest');
  expect(first.querySelector('small')).toBeNull();
});

test('a widget of the first version keeps the heading and the lines it always had', async () => {
  const element = await pasted(gauge());
  expect(text(inside(element, '.checked h3'))).toBe('Wat deze widget mag');
  expect([...element.shadowRoot!.querySelectorAll('.may li')].map(text)).toEqual([
    'De waarden lezen van de apparaten die je bij het plaatsen kiest (1).', 'Die apparaten bedienen zoals een tegel. Een slot, deur of alarm vraagt altijd eerst in het dashboard.', t('ownWidgets.mayNot'),
  ]);
  expect(element.shadowRoot!.querySelector('.wants')).toBeNull();
  expect(button(element, 'Toevoegen')).toBeDefined();
});

test('it says where the widget will run: nowhere yet, or at once on the tiles that are still there', async () => {
  const note = async (widget: WidgetFile, placed?: number): Promise<string> => {
    const asked: string[] = [];
    const element = await pasted(widget, placed === undefined ? {} : { placed: (id: string) => { asked.push(id); return placed; } });
    if (placed !== undefined) expect(new Set(asked)).toEqual(new Set([widget.id]));
    return text(inside(element, 'mh-note'));
  };
  const trust = 'Deze widget is niet in dit huis gemaakt. Twijfel je, bekijk dan eerst de code. ';
  expect(await note(card())).toBe(`${trust}Toevoegen zet hem in de lijst; hij draait pas als je hem met de plus neerzet.`);
  expect(await note(card(), 0)).toBe(`${trust}Toevoegen zet hem in de lijst; hij draait pas als je hem met de plus neerzet.`);
  expect(await note(card(), 1)).toBe(`${trust}Er staat nog 1 tegel van een widget met hetzelfde kenmerk (card). Daar gaat hij meteen draaien, met wat er toen gekozen is.`);
  expect(await note(card(), 3)).toBe(`${trust}Er staan nog 3 tegels van een widget met hetzelfde kenmerk (card). Daar gaat hij meteen draaien, met wat er toen gekozen is.`);
  expect(await note(gauge(), 2)).toBe(`${trust}Er staan nog 2 tegels van een widget met hetzelfde kenmerk (gauge). Daar gaat hij meteen draaien, met wat er toen gekozen is.`);
});

test('a widget the house has already is replaced, as it always was', async () => {
  const element = await pasted(card(), { widgets: [card()], placed: () => 2 });
  expect(text(inside(element, 'mh-note'))).toBe(t('ownWidgets.replaces'));
  const installs = record<{ widget: WidgetFile }>(element, 'install-widget');
  button(element, 'Vervangen')!.click();
  expect(installs.map(({ widget }) => widget.id)).toEqual(['card']);
});

test('a widget of the second version is taken in; without an app on the hub that knows it, it is not, and it says what to do', async () => {
  const element = await pasted(card(), { latest: 2 });
  const installs = record<{ widget: WidgetFile }>(element, 'install-widget');
  button(element, 'Toevoegen')!.click();
  expect(installs.map(({ widget }) => widget)).toEqual([card()]);

  const old = await pasted(card(), { latest: 1 });
  expect(button(old, 'Toevoegen')).toBeUndefined();
  expect(text(inside(old, 'mh-note[tone="error"]'))).toBe('Deze widget vraagt een nieuwere versie van het appje. Werk het appje op je Homey bij.');
  // it can be looked at all the same
  expect(old.shadowRoot!.querySelectorAll('.wants li').length).toBeGreaterThan(3);
  expect(button(old, 'Code bekijken')).toBeDefined();
  expect(button(await pasted(gauge(), { latest: 1 }), 'Toevoegen')).toBeDefined();
});

test('a widget that asks for something the dashboard cannot give yet is not taken in', async () => {
  later('assets');
  for (const latest of [1, 2]) {
    const element = await pasted(card({ permissions: ['assets'], settings: [] }), { latest });
    expect(button(element, 'Toevoegen')).toBeUndefined();
    expect(text(inside(element, 'mh-note[tone="error"]'))).toBe('Deze widget is voor een nieuwere versie van Expressive Home.');
    document.body.replaceChildren();
  }
});

test('a widget that shows a file of the house can be taken in, and says so before that', async () => {
  for (const [file, want] of [['image', 'Een foto uit Bestanden die je kiest'], ['font', 'Een lettertype uit Bestanden dat je kiest']]) {
    const element = await pasted(card({ permissions: ['assets'], settings: [{ id: 'photo', type: 'asset', title: 'Achtergrond', file }] }));
    expect(button(element, 'Toevoegen')).toBeDefined();
    expect(all(element)).toContain(want);
    document.body.replaceChildren();
  }
});

test('a widget that keeps something can be taken in, and says so before that', async () => {
  for (const [permissions, wants] of [[['storage'], ['Een eigen opslag op je Homey']], [['storage', 'storage-away'], ['Een eigen opslag op je Homey', 'Ook onderweg bij te werken']]]) {
    const element = await pasted(card({ permissions, settings: [{ id: 'store', type: 'store', title: 'Opslag' }] }));
    expect(button(element, 'Toevoegen')).toBeDefined();
    for (const want of wants!) expect(all(element)).toContain(want);
    document.body.replaceChildren();
  }
});

test('on a screen where a widget from somebody else does not start, that stands there before it is added, and adding it can', async () => {
  const HELD = 'Op deze tablet start hij niet, op andere schermen wel.';
  const notes = (element: Element): string[] => [...element.shadowRoot!.querySelectorAll('mh-note')].map(text);
  for (const widget of [card(), gauge()]) {
    const element = await pasted(widget, { heldHere: true });
    expect(notes(element).filter((note) => note === HELD)).toHaveLength(1);
    // where it runs elsewhere stands there as well
    expect(notes(element).some((note) => note.includes('hij draait pas als je hem met de plus neerzet'))).toBe(true);
    const installs = record<{ widget: WidgetFile }>(element, 'install-widget');
    button(element, 'Toevoegen')!.click();
    expect(installs.map((one) => one.widget)).toEqual([widget]);
    expect(notes(await pasted(widget))).not.toContain(HELD);
  }
  // a new version of a widget that is here already comes from somebody else as well
  const again = await pasted(card(), { heldHere: true, widgets: [card()] });
  expect(notes(again)).toContain(HELD);
  expect(button(again, 'Vervangen')).toBeDefined();
  // one that cannot come in at all says only that
  expect(notes(await pasted(card(), { heldHere: true, latest: 1 }))).not.toContain(HELD);
  expect(notes(await pasted(card(), { heldHere: true, t: createTranslate('en') }))).toContain('It does not start on this tablet, but it does on other screens.');
});

test('the window asks the app whether a widget that comes in now would start on this screen', async () => {
  const asked: (string | undefined)[] = [];
  const said = async (more: Partial<WidgetContext>): Promise<boolean> => {
    document.body.replaceChildren();
    return all((await addPanel(card(), more)).own()).includes('Op deze tablet start hij niet');
  };
  expect(await said({ held: (id) => { asked.push(id); return id === undefined; } })).toBe(true);
  // not of a widget that is here already: this one is still to come
  expect(new Set(asked)).toEqual(new Set([undefined]));
  expect([await said({ held: () => false }), await said({})]).toEqual([false, false]);
});

test('sharing a widget of the second version shows what it wants as well', async () => {
  const element = await part({ widgets: [card()], stand: { kind: 'share', id: 'card' } });
  expect(all(element)).toContain('Wat deze widget wil');
  expect(all(element)).toContain('Eén kamer die jij kiest');
});

// ----- a newer version of one the house has -----

const MORE = 'Nieuw: wil ook';
const headings = (element: Element): string[] => [...element.shadowRoot!.querySelectorAll('.checked h3')].map(text);
const said = (lines: Iterable<Element>): string[] => [...lines].map((line) => text(line.querySelector('b')!));
const added = (element: Element): string[] => said(element.shadowRoot!.querySelectorAll('.wants.more li'));
const answer = (element: Element): string => text([...element.shadowRoot!.querySelectorAll('.actions mh-button')].at(-1)!);
const DEVICE = { id: 'device', type: 'device', title: 'Apparaat' };
/** What the window shows of a version that comes in where the house has another one. */
async function update(was: WidgetFile, now: WidgetFile, props: Record<string, unknown> = {}): Promise<MhOwnWidgets> {
  document.body.replaceChildren();
  return pasted(now, { widgets: [gauge(), was], ...props });
}

test('of a newer version both numbers stand under the name; without two different numbers it says what it always did', async () => {
  const about = async (from?: string, to?: string): Promise<string> => text(inside(await update(card({ widgetVersion: from }), card({ widgetVersion: to })), '.about'));
  expect(await about('2.0.0', '2.1.0')).toBe('Versie 2.0.0 → 2.1.0 · 1 kB · 1 × 1 tot 4 × 3, ook als paneel');
  expect(await about('2.1.0', '2.1.0')).toBe('Versie 2.1.0 · 1 kB · 1 × 1 tot 4 × 3, ook als paneel');
  expect(await about(undefined, '2.1.0')).toBe('Versie 2.1.0 · 1 kB · 1 × 1 tot 4 × 3, ook als paneel');
  expect(await about('2.0.0', undefined)).toBe('Versie – · 1 kB · 1 × 1 tot 4 × 3, ook als paneel');
  // a number of another widget is of no concern
  expect(text(inside(await pasted(card({ widgetVersion: '2.1.0' }), { widgets: [gauge()] }), '.about'))).toMatch(/^Versie 2\.1\.0 ·/);
});

test('what a newer version may do that this one may not stands at the top, marked, and is allowed by the button', async () => {
  const now = card({ widgetVersion: '2.1.0', permissions: ['devices', 'zones', 'history', 'weather', 'control', 'energy'] });
  const element = await update(card(), now);
  expect(headings(element)).toEqual([MORE, 'Wat deze widget wil']);
  expect(added(element)).toEqual(['Bedient de apparaten die je kiest', 'Energie van het huis']);
  const lines = [...element.shadowRoot!.querySelectorAll('.wants.more li')];
  expect(lines.map((line) => [line.classList.contains('marked'), line.querySelector('mh-icon')!.getAttribute('name')])).toEqual([[true, 'warning'], [true, 'warning']]);
  expect(text(lines[0]!.querySelector('small')!)).toBe('Een slot, deur of alarm vraagt altijd eerst in het dashboard.');
  // everything it wants stands below, as when it would be new to the house
  const view = describePermissions(now, t);
  expect(said(element.shadowRoot!.querySelectorAll('.wants:not(.more) li:not(.no)'))).toEqual(view.wants.map((line) => line.text));
  expect(element.shadowRoot!.querySelectorAll('.wants .no')).toHaveLength(view.never.length);
  expect(answer(element)).toBe('Toestaan en bijwerken');
  expect(text(inside(element, 'mh-note'))).toBe(t('ownWidgets.replaces'));
});

test('a newer version that wants no more is an update without a heading of its own', async () => {
  const less = await update(card({ permissions: ['devices', 'control', 'zones', 'history', 'weather'] }), card({ widgetVersion: '2.1.0', permissions: ['devices'] }));
  for (const element of [await update(card(), card({ widgetVersion: '2.1.0', js: 'Homey.ready(1);' })), less]) {
    expect(headings(element)).toEqual(['Wat deze widget wil']);
    expect(added(element)).toEqual([]);
    expect(answer(element)).toBe('Bijwerken');
    expect(text(inside(element, 'mh-note'))).toBe(t('ownWidgets.replaces'));
  }
});

test('more to read with the same permissions is new as well', async () => {
  const PHOTO = { id: 'photo', type: 'asset', title: 'Foto' };
  const cases: [was: Record<string, unknown>, now: Record<string, unknown>, lines: string[]][] = [
    [{ settings: [DEVICE] }, { settings: [ROOM] }, ['Eén kamer die jij kiest']],
    [{ settings: [ROOM] }, { settings: [ROOM, { ...ROOM, id: 'other' }] }, ['2 kamers die jij kiest']],
    // from a room to the whole house
    [{ settings: [ROOM, { id: 'lamps', type: 'class', title: 'Lampen', kind: 'lights', zone: 'room' }] }, { settings: [ROOM, { id: 'lamps', type: 'class', title: 'Lampen', kind: 'lights' }] }, ['Alle lampen in huis']],
    // the same words, and only what stands under them says more
    [{ settings: [ROOM, { id: 'kind', type: 'class', title: 'Soort', zone: 'room' }] }, { settings: [ROOM, { id: 'kind', type: 'class', title: 'Soort' }] }, ['Eén soort apparaten die jij kiest']],
    [{ settings: [{ id: 'some', type: 'devices', title: 'Lampen', kind: 'lights' }] }, { settings: [{ id: 'some', type: 'devices', title: 'Lampen' }] }, ['Tot 12 apparaten die jij kiest']],
    [{ permissions: ['assets'], settings: [PHOTO] }, { permissions: ['assets'], settings: [{ ...PHOTO, file: 'font' }] }, ['Een lettertype uit Bestanden dat je kiest']],
  ];
  for (const [was, now, lines] of cases) {
    const element = await update(card(was), card({ widgetVersion: '2.1.0', ...now }));
    expect([headings(element)[0], added(element)], JSON.stringify(now)).toEqual([MORE, lines]);
    expect(answer(element), JSON.stringify(now)).toBe('Toestaan en bijwerken');
  }
  // one that needs what the dashboard cannot give yet is not taken in, whatever it wants
  later('assets');
  expect(answer(await update(card({ permissions: ['assets'], settings: [PHOTO] }), card({ widgetVersion: '2.1.0', permissions: ['assets'], settings: [{ ...PHOTO, file: 'font' }] })))).toBe('Code bekijken');
});

test('with the same number, or none, what is new is asked all the same', async () => {
  for (const widgetVersion of ['2.0.0', undefined]) {
    const element = await update(card({ widgetVersion, settings: [DEVICE] }), card({ widgetVersion }));
    expect(added(element)).toEqual(['Eén kamer die jij kiest']);
    expect(answer(element)).toBe('Toestaan en bijwerken');
  }
});

test('a setting that becomes another kind of setting keeps its choice, so what it reads with that is new', async () => {
  const KINDS = ['lights', 'security'].map((id) => ({ id, title: id }));
  const was = card({ settings: [{ id: 'a', type: 'class', title: 'Soort' }, { id: 'b', type: 'dropdown', title: 'Stijl', values: KINDS }] });
  const now = card({ widgetVersion: '2.1.0', settings: [{ id: 'a', type: 'dropdown', title: 'Stijl', values: KINDS }, { id: 'b', type: 'class', title: 'Soort' }] });
  const element = await update(was, now);
  expect(added(element)).toEqual(['Eén soort apparaten die jij kiest']);
  expect(answer(element)).toBe('Toestaan en bijwerken');
});

test('a setting the version before did not have, or had as another kind of setting, is new also where its line says the same of one as of more', async () => {
  const KINDS = [{ id: 'security', title: 'A' }, { id: 'x', title: 'B' }];
  const style = (id: string) => ({ id, type: 'dropdown', title: 'Stijl', values: KINDS });
  const kind = (id: string, more: Record<string, unknown> = {}) => ({ id, type: 'class', title: 'Soort', ...more });
  const few = (id: string, max: number) => ({ id, type: 'devices', title: 'Apparaten', max });
  const flow = (id: string) => ({ id, type: 'flow', title: 'Flow' });
  const HERE = kind('a', { kind: 'security', zone: 'room' });
  const LAMPS = kind('lamps', { kind: 'lights', zone: 'room' });
  const SECURITY = 'De sloten, deuren en melders die je kiest';
  const cases: [was: Record<string, unknown>[], now: Record<string, unknown>[], lines: string[]][] = [
    [[ROOM, LAMPS, HERE, style('b')], [ROOM, LAMPS, HERE, kind('b', { kind: 'security' })], [SECURITY]],
    // what was chosen under a name stays with a tile, also through a version that does not have it
    [[ROOM, LAMPS, HERE], [ROOM, LAMPS, HERE, kind('b', { kind: 'security', zone: 'room' })], [SECURITY]],
    // as many as before, and not the same ones
    [[kind('a'), kind('gone'), style('b')], [kind('a'), kind('b')], ['2 soorten apparaten die jij kiest']],
    [[DEVICE, style('b')], [{ ...DEVICE, id: 'b' }], ['Eén apparaat dat jij kiest']],
    // as many as before, because another setting asks for less now
    [[kind('a'), kind('c'), kind('d', { kind: 'security' }), style('b')], [kind('a'), kind('c', { kind: 'security' }), kind('d', { kind: 'security' }), kind('b')], ['2 soorten apparaten die jij kiest']],
    [[few('a', 4), style('b')], [few('a', 2), few('b', 2)], ['Tot 4 apparaten die jij kiest']],
    [[flow('f'), style('b')], [flow('f'), flow('b')], ['Start de flows die je kiest']],
    // nothing more to read or to start
    [[DEVICE, { ...DEVICE, id: 'other' }], [DEVICE], []],
    [[DEVICE], [DEVICE, { id: 'value', type: 'capability', title: 'Waarde', device: 'device' }], []],
    [[DEVICE, flow('f'), style('b')], [DEVICE, flow('f'), { id: 'b', type: 'text', title: 'Tekst' }, style('c')], []],
  ];
  const permissions = ['devices', 'control', 'flows', 'weather'];
  for (const [was, now, lines] of cases) {
    const element = await update(card({ permissions, settings: was }), card({ permissions, settings: now, widgetVersion: '2.1.0' }));
    expect(added(element), JSON.stringify(now)).toEqual(lines);
    expect(answer(element), JSON.stringify(now)).toBe(lines.length > 0 ? 'Toestaan en bijwerken' : 'Bijwerken');
  }
  // a widget that reads nothing has nothing to ask for
  expect(added(await update(card({ permissions: [], settings: [] }), card({ permissions: [], settings: [style('b')], widgetVersion: '2.1.0' })))).toEqual([]);
});

test('from the first version of the file to the second only what is really more is new, and the other way as well', async () => {
  const first = (settings: Record<string, unknown>[], widgetVersion = '1.0.0'): WidgetFile => read({ version: 1, widgetVersion, settings });
  const FLOW = { id: 'flow', type: 'flow', title: 'Flow' };
  const cases: [was: WidgetFile, now: WidgetFile, lines: string[]][] = [
    [first([DEVICE]), card({ permissions: ['devices', 'control'], settings: [DEVICE] }), []],
    // only reading from now on is no more than it was
    [first([DEVICE]), card({ permissions: ['devices'], settings: [DEVICE] }), []],
    [first([DEVICE, FLOW]), card({ permissions: ['devices', 'control', 'flows'], settings: [DEVICE, FLOW] }), []],
    [first([]), card({ permissions: [], settings: [] }), []],
    [first([DEVICE]), card({ permissions: ['devices', 'control', 'weather'], settings: [DEVICE] }), ['Het weer']],
    [first([DEVICE]), card({ permissions: ['devices', 'control'] }), ['Eén kamer die jij kiest']],
    [card({ permissions: ['devices'], settings: [DEVICE] }), first([DEVICE]), ['Bedient de apparaten die je kiest']],
    [first([DEVICE]), first([DEVICE], '1.1.0'), []],
    [first([DEVICE]), first([DEVICE, { ...DEVICE, id: 'other' }], '1.1.0'), ['2 apparaten die jij kiest']],
  ];
  for (const [was, now, lines] of cases) {
    const element = await update(was, now);
    const name = `${was.version} ${now.version} ${JSON.stringify(lines)}`;
    expect(added(element), name).toEqual(lines);
    expect(headings(element), name).toEqual([...(lines.length > 0 ? [MORE] : []), now.version === 1 ? 'Wat deze widget mag' : 'Wat deze widget wil']);
    expect(answer(element), name).toBe(lines.length > 0 ? 'Toestaan en bijwerken' : 'Bijwerken');
  }
});

test('a version that no longer updates its storage away from home says so, and why when it controls something now', async () => {
  const AWAY = ['Deze versie werkt onderweg niets meer bij.', 'Onderweg bijwerken gaat uit, omdat deze versie ook iets bedient.'];
  const was = card({ permissions: ['devices', 'storage', 'storage-away'] });
  const notes = async (old: WidgetFile, permissions: string[]): Promise<string[]> => {
    const settings = permissions.includes('flows') ? [{ id: 'flow', type: 'flow', title: 'Flow' }] : [ROOM];
    const element = await update(old, card({ widgetVersion: '2.1.0', permissions, settings }));
    return [...element.shadowRoot!.querySelectorAll('mh-note')].map(text).filter((note) => AWAY.includes(note));
  };
  expect(await notes(was, ['devices'])).toEqual([AWAY[0]]);
  expect(await notes(was, ['devices', 'control'])).toEqual([AWAY[1]]);
  expect(await notes(was, ['flows'])).toEqual([AWAY[1]]);
  expect(await notes(card({ permissions: ['devices', 'storage'] }), ['devices', 'control'])).toEqual([]);
  expect(await notes(card(), ['devices', 'control'])).toEqual([]);
});

test('nothing goes to the house before the button is used, and then it is what stood there', async () => {
  const now = card({ widgetVersion: '2.1.0', permissions: ['devices', 'control'] });
  const element = await part({ widgets: [card()] });
  const installs = record<{ widget: WidgetFile }>(element, 'install-widget');
  await paste(element, toWidgetCode(now));
  button(element, 'Code bekijken')!.click();
  element.stand = { kind: 'import' };
  await settle(element);
  expect(installs).toEqual([]);
  button(element, 'Toestaan en bijwerken')!.click();
  expect(installs).toEqual([{ widget: now }]);
});

test('what is new is measured by the version the house has at that moment', async () => {
  const now = card({ widgetVersion: '2.1.0' });
  const element = await update(now, now);
  expect(answer(element)).toBe('Vervangen');
  // another device puts the version of before back
  element.widgets = [card({ settings: [DEVICE] })];
  await settle(element);
  expect([added(element), answer(element)]).toEqual([['Eén kamer die jij kiest'], 'Toestaan en bijwerken']);
  element.widgets = [];
  await settle(element);
  expect([added(element), answer(element)]).toEqual([[], 'Toevoegen']);
});

test('a newer version that cannot come in shows what it wants and no button for it', async () => {
  const element = await update(card({ permissions: ['devices'] }), card({ widgetVersion: '2.1.0' }), { latest: 1 });
  expect(added(element)).toEqual(['Kent de namen van je kamers', 'De geschiedenis van die apparaten', 'Het weer']);
  expect(answer(element)).toBe('Code bekijken');
  expect([...element.shadowRoot!.querySelectorAll('mh-note')].map(text)).toEqual(['Deze widget vraagt een nieuwere versie van het appje. Werk het appje op je Homey bij.']);
});

test('a newer version in English', async () => {
  const element = await update(card({ settings: [DEVICE] }), card({ widgetVersion: '2.1.0' }), { t: createTranslate('en') });
  expect(headings(element)[0]).toBe('New: also wants');
  expect(answer(element)).toBe('Allow and update');
  expect(text(inside(element, '.about'))).toMatch(/^Version 2\.0\.0 → 2\.1\.0 · /);
});

// ----- its code -----

const SPY = { html: '<img id="spy" src="x" onerror="window.spied = true"><script>window.spied = true</script>', css: 'body { display: none }', js: 'window.spied = true;' };

async function addPanel(widget: WidgetFile, more: Partial<WidgetContext> = {}) {
  const fake = camper();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => [], ownLatest: () => 2, ownPlaced: () => 2, ...more };
  const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1' });
  const own = () => deep(element, 'mh-own-widgets') as MhOwnWidgets;
  const wait = async () => { for (let i = 0; i < 3; i += 1) { await settle(element); await settle(own()); } };
  deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
  await wait();
  button(own(), 'Widget toevoegen')!.click();
  await wait();
  await paste(own(), toWidgetCode(widget));
  const back = async () => { deep(element, 'mh-sheet').dispatchEvent(new CustomEvent('back')); await wait(); };
  return { element, own, wait, back };
}

test('its code opens in the workbench, to read, and nothing of the window goes away for it', async () => {
  const p = await addPanel(card(SPY));
  expect(all(p.own())).toContain('Er staan nog 2 tegels');
  const opens = record<OpenWorkbench>(p.element, 'open-workbench');
  button(p.own(), 'Code bekijken')!.click();
  await p.wait();
  expect(opens).toEqual([{ widget: card(SPY), read: true }]);
  // nothing of it became a part of the page, and nothing of it ran
  expect(p.own().shadowRoot!.querySelector('img, script, #spy, iframe')).toBeNull();
  expect((window as unknown as { spied?: boolean }).spied).toBeUndefined();
  expect(button(p.own(), 'Toevoegen')).toBeDefined();
  expect(text(inside(p.own(), '.given .start'))).toMatch(/^EW2\./);
  await p.back();
  expect(p.element.own).toEqual({ kind: 'list' });
});

test('in English the same stands there', async () => {
  const element = await pasted(card(), { t: createTranslate('en') });
  expect(text(inside(element, '.about'))).toBe('Version 2.0.0 · 1 kB · 1 × 1 to 4 × 3, also as a panel');
  expect(text(inside(element, 'mh-note'))).toBe('This widget was not made in this house. If in doubt, look at the code first. Adding puts it in the list; it only runs once you place it with the plus.');
});

test('a long code or name does not make the window wider than it is', () => {
  const css = [MhOwnWidgets.styles].flat(9).map((one) => (one as { cssText?: string }).cssText ?? '').join('\n').replace(/\s+/g, ' ');
  // a column by itself is as wide as the longest line that may not break
  expect(css).toMatch(/:host \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
});

test('after a long code was pasted, the window begins at the top again', async () => {
  const shown: string[] = [];
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, how) { shown.push(`${this.className} ${JSON.stringify(how)}`); });
  const element = await part();
  inside(element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toWidgetFileText(card()) } }));
  for (let i = 0; i < 3; i += 1) await settle(element);
  expect(element.shadowRoot!.activeElement).toBe(inside(element, '.checked'));
  // the focus alone would leave the row with the code above the edge
  expect(focus.mock.calls.at(-1)).toEqual([{ preventScroll: true }]);
  expect(shown).toEqual(['row given {"block":"nearest"}']);
});

/** What is brought into sight from here on. */
function shownFromNow(): string[] {
  const shown: string[] = [];
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, how) { shown.push(`${text(this)} ${JSON.stringify(how)}`); });
  return shown;
}

test('why a code cannot be read is in sight at once, also under a field as tall as what was pasted; correcting it letter by letter moves nothing', async () => {
  const DAMAGED = 'De code is beschadigd. Kopieer hem nog eens helemaal. {"block":"nearest"}';
  const element = await part();
  const shown = shownFromNow();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  await paste(element, 'EW2.abc.def');
  expect(shown).toEqual([DAMAGED]);
  // whoever corrects it stays with the letters
  await paste(element, 'EW2.abc.de');
  expect(shown).toHaveLength(1);
  // pasting over it is no correcting
  inside(element, 'mh-text-field').dispatchEvent(new Event('paste', { bubbles: true, composed: true }));
  await paste(element, 'EW2.abc.d');
  expect(shown).toEqual([DAMAGED, DAMAGED]);
  await paste(element, 'EW2.abc.');
  expect(shown).toHaveLength(2);
  expect(focus).not.toHaveBeenCalled();
});

test('of a file that cannot be read, or is too large, the reason is brought into sight as well', async () => {
  const choose = (element: MhOwnWidgets, file: File): void => {
    const input = inside<HTMLInputElement>(element, 'input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change'));
  };
  const element = await part();
  await paste(element, 'EW2.abc.def');
  const shown = shownFromNow();
  choose(element, new File(['{"a":1}'], 'other.json'));
  await vi.waitFor(() => { expect(shown).toHaveLength(1); });
  choose(element, new File(['x'.repeat(WIDGET_FILE_LIMIT * 2 + 1)], 'large.json'));
  await vi.waitFor(() => { expect(shown).toHaveLength(2); });
  expect(shown).toEqual([`${t('ownWidgets.notWidget')} {"block":"nearest"}`, `${t('ownWidgets.tooBig')} {"block":"nearest"}`]);
});

// ----- after it was added -----

describe('the widget that was just added', () => {
  /** The house with `there` in it, and the window in which the card is added to that; `house` changes what is there. */
  async function adding(there: WidgetFile[]) {
    let list = there;
    const p = await addPanel(card(), { own: () => list });
    const shown: string[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, how) { shown.push(`${(this as HTMLElement).dataset.own ?? text(this)} ${JSON.stringify(how)}`); });
    const house = async (now: WidgetFile[]) => { list = now; p.element.requestUpdate(); await p.wait(); };
    const has = () => { const at = focused(p.own()); return at?.localName === 'mh-button' ? (at as HTMLElement & { label: string }).label : at && text(at); };
    const tab = async (value: string) => { deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true })); await settle(p.element); };
    return { ...p, shown, house, has, tab };
  }
  const HEADING = 'Eigen widgets';

  test('comes into sight with the focus on its button once the house has it; until then the focus is at the list it comes in', async () => {
    const s = await adding([gauge()]);
    button(s.own(), 'Toevoegen')!.click();
    await s.wait();
    expect([s.has(), s.shown]).toEqual([HEADING, [`${HEADING} {"block":"nearest"}`]]);
    await s.house([gauge(), card()]);
    // at once and not slowly: nothing moves
    expect([s.has(), s.shown.slice(1)]).toEqual(['Kamerkaart toevoegen', ['card {"block":"center"}']]);
    // that is once: what the house has later moves nothing, and neither does coming back to the list
    await s.house([card(), gauge()]);
    await s.tab('flows');
    await s.tab('widgets');
    await s.wait();
    expect(s.shown).toHaveLength(2);
  });

  test('that takes the place of one the house has is there at once', async () => {
    const s = await adding([gauge(), card({ widgetVersion: '1.0.0' })]);
    s.own().shadowRoot!.querySelector<HTMLElement>('.checked .actions mh-button:last-child')!.click();
    await s.wait();
    expect([s.has(), s.shown]).toEqual(['Kamerkaart toevoegen', ['card {"block":"center"}']]);
  });

  test('moves nothing for whoever went on with something else before the house had it', async () => {
    const s = await adding([gauge()]);
    button(s.own(), 'Toevoegen')!.click();
    await s.wait();
    button(s.own(), 'Widget toevoegen')!.focus();
    await s.house([gauge(), card()]);
    expect([text(focused(s.own())!), s.shown]).toEqual(['Widget toevoegen', [`${HEADING} {"block":"nearest"}`]]);
  });
});
