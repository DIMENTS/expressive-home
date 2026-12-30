// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetFile } from '../../../src/widgets/widget-file';

const form = vi.hoisted(() => ({ ready: true }));
vi.mock('../../../src/app/links', async (original) => {
  const real = await original<typeof import('../../../src/app/links')>();
  return { ...real, get WIDGET_FORM_READY() { return form.ready; } };
});
// a code of one that draws a tile reads, whatever this version takes in
const codes = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../../src/widgets/widget-file', async (original) => {
  const real = await original<typeof import('../../../src/widgets/widget-file')>();
  return { ...real, fromWidgetCode: (code: string) => (codes.has(code) ? { ok: true, widget: codes.get(code) } : real.fromWidgetCode(code)) };
});

import '../../../src/ui/panels/add-panel';
import { GALLERY_WIDGETS_URL, WIDGET_GALLERY_CODE_LIMIT, widgetForm } from '../../../src/app/links';
import { t } from '../../../src/i18n';
import { boardFromDashboard } from '../../../src/layout/board';
import type { TileLayout } from '../../../src/layout/types';
import type { WidgetContext } from '../../../src/ui/app/context';
import { guardsDrawnBy, tilesDrawnBy } from '../../../src/ui/model/face-view';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import type { ChooseFace, MhOwnWidgets, OwnStand } from '../../../src/ui/panels/own-widgets';
import { parseWidgetFile, toWidgetCode } from '../../../src/widgets/widget-file';
import { camper } from '../../helpers/camper';
import { deep, deepText } from '../../helpers/deep';
import { drawing } from '../../helpers/drawing-widgets';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { inside, mount, record, settle } from '../../helpers/mount';
import '../../helpers/shadow-focus';

// The own widgets of the house that draw a kind of tile: they are chosen in Theme instead of placed. And the way to the gallery.

beforeEach(() => { form.ready = true; codes.clear(); });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const RING = drawing('ring', 'Thermostaatring', ['climate']);
const plain = (more: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'note', name: 'Briefje', widgetVersion: '1.0', permissions: [], sizes: { cols: [1, 2], rows: [1, 2] }, settings: [], html: '<p></p>', css: '', js: '', ...more });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const NOTE = plain();
const part = (props: Record<string, unknown> = {}) => mount<MhOwnWidgets>('mh-own-widgets', { t, widgets: [RING, NOTE], faces: {}, stand: { kind: 'list' }, ...props });
const text = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = (element: Element): string => text(element.shadowRoot as unknown as Element);
type Named = HTMLElement & { label: string };
const buttons = (root: ParentNode): Named[] => [...root.querySelectorAll<Named>('mh-button')];
const button = (root: ParentNode, name: string): Named | undefined => buttons(root).find((one) => text(one) === name);
const row = (element: Element, id: string): HTMLElement => inside(element, `[data-own="${id}"]`);
const CHOOSE = 'Kiezen in Thema';
const drawn = (element: Element): string => element.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '');
async function taking(widget: WidgetFile, props: Record<string, unknown> = {}): Promise<MhOwnWidgets> {
  codes.set('EW2.test', widget);
  const element = await part({ widgets: [NOTE], stand: { kind: 'import', given: 'EW2.test' }, ...props });
  await settle(element);
  return element;
}

describe('in the list', () => {
  test('it has the kinds it draws and the way to Theme, and no plus', async () => {
    const element = await part();
    expect(text(row(element, 'ring'))).toContain('Tekent een soort tegel: Klimaat');
    expect(row(element, 'ring').querySelector('.add')).toBeNull();
    expect(row(element, 'note').querySelector('.add')).not.toBeNull();
    expect(button(row(element, 'note'), CHOOSE)).toBeUndefined();
    const asked = record<ChooseFace>(element, 'choose-face');
    expect(button(row(element, 'ring'), CHOOSE)!.label).toBe('Kiezen in Thema · Thermostaatring');
    button(row(element, 'ring'), CHOOSE)!.click();
    expect(asked).toEqual([{ kind: 'climate' }]);
  });

  test('without the app for it the list is what it was', async () => {
    const element = await part({ faces: null });
    expect(all(element)).not.toContain('Tekent een soort tegel');
    expect(button(row(element, 'ring'), CHOOSE)).toBeUndefined();
    expect(drawn(await part({ faces: null, widgets: [NOTE] }))).toBe(drawn(await part({ widgets: [NOTE] })));
  });

  test('where widgets are only read there is no way to choose one', async () => {
    const element = await part({ workbench: 'read' });
    expect(button(row(element, 'ring'), CHOOSE)).toBeUndefined();
  });

  test('one that was just added has the focus on the way to Theme', async () => {
    const element = await part({ stand: { kind: 'list', added: 'ring' } });
    await vi.waitFor(() => { expect(text(element.shadowRoot!.activeElement!)).toBe(CHOOSE); });
  });
});

describe('taking one in', () => {
  test('it says what it draws, the one thing it wants, and where to choose it', async () => {
    const element = await taking(RING);
    expect(text(inside(element, '.checked .text'))).toContain('Tekent een soort tegel: Klimaat');
    expect([...element.shadowRoot!.querySelectorAll('.wants li:not(.no) b')].map(text)).toEqual(['Alleen het apparaat van de tegel die hij tekent']);
    expect(all(element)).toContain('Hij komt in de lijst en tekent nog niets. Kies hem in Thema, onder Sjablonen, of bij Tegel instellen.');
    expect(all(element)).not.toContain(t('ownWidgets.runsLater'));
  });

  test('it says that a drawing comes from its maker, also of a newer version, and only of one that draws tiles', async () => {
    expect(all(await taking(RING))).toContain(t('tileWidget.maker'));
    expect(all(await taking(drawing('ring', 'Thermostaatring', ['climate'], { widgetVersion: '1.3' }), { widgets: [RING] }))).toContain(t('tileWidget.maker'));
    expect(all(await taking(NOTE, { widgets: [] }))).not.toContain(t('tileWidget.maker'));
    expect(all(await taking(RING, { faces: null }))).not.toContain(t('tileWidget.maker'));
  });

  test('a tile that still names it begins with it at once, and that is said', async () => {
    expect(all(await taking(RING, { named: () => 2 }))).toContain('Er staan nog 2 tegels van een widget met hetzelfde kenmerk (ring).');
  });

  const NEW = '.wants.more li';
  const news = (element: Element): [string, boolean][] => [...element.shadowRoot!.querySelectorAll(NEW)].map((one) => [text(one.querySelector('b')!), one.classList.contains('marked')]);
  const answer = (element: Element): string => text([...element.shadowRoot!.querySelectorAll('.actions mh-button')].at(-1)!);

  test('of a newer version a kind that came is new, but nothing to allow', async () => {
    const element = await taking(drawing('ring', 'Thermostaatring', ['light', 'climate'], { widgetVersion: '1.3' }), { widgets: [RING] });
    expect(news(element)).toEqual([['Tekent een soort tegel: Lamp', false]]);
    expect(answer(element)).toBe('Bijwerken');
  });

  test('a kind that went is told only while the widget draws it', async () => {
    const less = drawing('ring', 'Thermostaatring', ['light'], { widgetVersion: '1.3' });
    const both = drawing('ring', 'Thermostaatring', ['light', 'climate']);
    const LESS = 'Deze versie tekent dit niet meer: Klimaat. Die tegels zien er weer uit zoals het thema.';
    expect(all(await taking(less, { widgets: [both], faces: { climate: 'ring' } }))).toContain(LESS);
    expect(all(await taking(less, { widgets: [both], drawn: (_id: string, kind?: string) => (kind === 'climate' ? 1 : 0) }))).toContain(LESS);
    expect(all(await taking(less, { widgets: [both], faces: { climate: 'other' } }))).not.toContain('Deze versie tekent dit niet meer');
  });

  test('one that becomes a widget without permissions wants nothing new, and one that begins to draw does', async () => {
    const becomes = await taking(plain({ id: 'ring', name: 'Thermostaatring', widgetVersion: '2.0' }), { widgets: [RING] });
    expect([news(becomes), answer(becomes)]).toEqual([[], 'Bijwerken']);
    const begins = await taking(RING, { widgets: [plain({ id: 'ring' })] });
    expect(news(begins)).toEqual([['Alleen het apparaat van de tegel die hij tekent', true], ['Tekent een soort tegel: Klimaat', false]]);
    expect(answer(begins)).toBe('Toestaan en bijwerken');
  });
});

describe('taking one away', () => {
  test('says how many tiles it draws now', async () => {
    const share = (n: number) => part({ stand: { kind: 'share', id: 'ring' }, drawn: () => n });
    expect(all(await share(3))).toContain('Hij tekent nu 3 tegels. Die zien er daarna weer uit zoals het thema.');
    expect(all(await share(1))).toContain('Hij tekent nu één tegel.');
    expect(all(await share(0))).not.toContain('Hij tekent nu');
  });

  test('the ones of their kind and the ones chosen for themselves count together, and the ones it cannot draw do not', () => {
    const { ctx, dashboard: _dashboard } = camper();
    const lamp = ctx.store.getSnapshot()!;
    const device = Object.values(lamp.devices).find((one) => typeof one.capabilities['dim']?.value === 'number')!;
    const light = (id: string, more: Partial<TileLayout> = {}): TileLayout => tileLayout({ kind: 'light', id, deviceId: device.id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, more);
    const ring = drawing('ring', 'Lampring', ['light'], { sizes: { cols: [1, 1], rows: [1, 1] } });
    const layout = hubLayout([overview([ownSection('own:a', [light('t-1'), light('t-2', { template: { use: 'widget:ring' } }), light('t-3', { template: { use: false } }), light('t-4', { size: 'wide' })])]),
      board('own:b', [ownSection('own:c', [light('t-5')])])]);
    const count = (faces: Record<string, string>): number => tilesDrawnBy({ ...ctx, widgets: { ...ctx.widgets, faces: () => faces, own: () => [ring] } as WidgetContext }, layout, lamp, 'ring');
    expect([count({ light: 'ring' }), count({})]).toEqual([3, 1]);
  });
});

describe('another version of one that draws a lock, a door or an alarm', () => {
  const GUARD = drawing('ring', 'Wacht', ['guard', 'climate']);

  test('names them in the question, and no more than a few', async () => {
    const guards = vi.fn((): string[] => ['Voordeur', 'Garage']);
    const note = (element: Element): string | undefined => [...element.shadowRoot!.querySelectorAll('mh-note.guards')].map(text)[0];
    const said = await taking(GUARD, { widgets: [GUARD], guards });
    expect(note(said)).toBe('Hij tekent ook: Voordeur en Garage. Een nieuwe versie doet dat meteen. De echte stand zegt het dashboard zelf.');
    expect(guards).toHaveBeenCalledWith('ring', ['climate', 'guard']);
    expect(note(await taking(GUARD, { widgets: [GUARD], guards: () => ['A', 'B', 'C', 'D', 'E', 'F'] }))).toContain('A, B, C, D en nog 2.');
    expect(note(await taking(GUARD, { widgets: [GUARD], guards: () => [] }))).toBeUndefined();
    // one that is new here draws nothing yet
    expect(note(await taking(GUARD, { guards }))).toBeUndefined();
  });

  test('they are the devices of the tiles it draws whose state the dashboard says, once each', () => {
    const { ctx } = camper();
    const real = ctx.store.getSnapshot()!;
    const cap = (id: string, value: boolean) => ({ ...Object.values(Object.values(real.devices)[0]!.capabilities)[0]!, id, baseId: id, type: 'boolean' as const, value, getable: true, setable: id === 'locked' });
    const device = (id: string, name: string, deviceClass: string, one: string) => ({ ...Object.values(real.devices)[0]!, id, name, deviceClass, capabilityOrder: [one], capabilities: { [one]: cap(one, false) } });
    const devices = Object.fromEntries([device('l', 'Voordeur', 'lock', 'locked'), device('w', 'Raam', 'sensor', 'alarm_contact'), device('m', 'Gang', 'sensor', 'alarm_motion'), device('s', 'Rook', 'sensor', 'alarm_smoke')].map((one) => [one.id, one]));
    const sensor = (id: string, deviceId: string, capabilityId: string) => tileLayout({ kind: 'sensor', id, deviceId, size: 'single', capabilityId, showCapabilityTitle: false });
    const lock = (id: string) => tileLayout({ kind: 'guard', id, deviceId: 'l', size: 'single' });
    const layout = hubLayout([overview([ownSection('own:a', [lock('t-1'), lock('t-2'), sensor('t-3', 'w', 'alarm_contact'), sensor('t-4', 'm', 'alarm_motion'), sensor('t-5', 's', 'alarm_smoke')])])]);
    const widget = drawing('ring', 'Wacht', ['guard', 'sensor']);
    const names = (kinds: ('guard' | 'sensor')[]) => guardsDrawnBy({ ...ctx, widgets: { ...ctx.widgets, faces: () => ({ guard: 'ring', sensor: 'ring' }), own: () => [widget] } as WidgetContext }, layout, { ...real, devices }, 'ring', kinds);
    expect(names(['guard', 'sensor'])).toEqual(['Voordeur', 'Raam', 'Rook']);
    expect(names(['sensor'])).toEqual(['Raam', 'Rook']);
  });
});

describe('the gallery', () => {
  test('under the list there is a way to more widgets, in a new tab', async () => {
    const element = await part();
    const link = inside<HTMLAnchorElement>(element, '.more-widgets a');
    expect([link.getAttribute('href'), link.target, link.rel]).toEqual([GALLERY_WIDGETS_URL, '_blank', 'noopener noreferrer']);
    expect(GALLERY_WIDGETS_URL).toBe('https://diments.github.io/expressive-home-themes/?type=widgets');
    expect(text(link)).toBe('Meer widgets, opent in een nieuw tabblad');
    expect(all(element)).toContain('In de galerij staan widgets van anderen, nagekeken.');
  });

  test('not while the gallery takes no widgets, and not where none can be added', async () => {
    for (const props of [{ workbench: 'read' }, { atHomeOnly: true }]) expect((await part(props)).shadowRoot!.querySelector('.more-widgets')).toBeNull();
    form.ready = false;
    expect((await part()).shadowRoot!.querySelector('.more-widgets')).toBeNull();
  });

  const SUBMIT = 'Insturen';
  const share = (props: Record<string, unknown> = {}, id = 'note') => part({ from: (one: string) => (one === 'note' ? 'house' : 'other'), stand: { kind: 'share', id }, ...props });

  test('one that was made here can be sent in: the code is copied and the form opens', async () => {
    const [opened, write] = [vi.spyOn(window, 'open').mockReturnValue(null), vi.fn(async () => {})];
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } });
    const element = await share();
    const told = record<string>(element, 'told');
    expect(button(element.shadowRoot!, SUBMIT)!.label).toBe('Insturen · Kopieert de code en opent het formulier van de galerij');
    button(element.shadowRoot!, SUBMIT)!.click();
    const code = toWidgetCode(NOTE);
    expect(opened.mock.calls).toEqual([[(widgetForm('Briefje', code) as { url: string }).url, '_blank', 'noopener']]);
    await vi.waitFor(() => { expect(told).toEqual([t('ownWidgets.copied')]); });
    expect(write.mock.calls).toEqual([[code]]);
    vi.unstubAllGlobals();
  });

  test('one that is too big says so, and no form opens', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    let [seed, noise] = [7, ''];
    while (noise.length < WIDGET_GALLERY_CODE_LIMIT * 1.5) { seed = (seed * 48271) % 2147483647; noise += seed.toString(36); }
    const element = await share({ widgets: [plain({ js: `/*${noise}*/` })] });
    button(element.shadowRoot!, SUBMIT)!.click();
    await settle(element);
    expect(text(inside(element, '[role="alert"]'))).toBe('Te groot om in te sturen; maak de plaatjes kleiner of zet ze in Bestanden.');
    expect(opened).not.toHaveBeenCalled();
  });

  test('never one of somebody else, or of whom nobody knows, or while there is no form', async () => {
    expect(button((await share({}, 'ring')).shadowRoot!, SUBMIT)).toBeUndefined();
    expect(button((await share({ from: () => null })).shadowRoot!, SUBMIT)).toBeUndefined();
    form.ready = false;
    expect(button((await share()).shadowRoot!, SUBMIT)).toBeUndefined();
  });
});

test('the window for adding gives all of it to the list, once the app does', async () => {
  const fake = camper();
  const panel = async (widgets: Partial<WidgetContext>) => {
    const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: { ...fake.ctx, widgets: { ...fake.ctx.widgets, own: () => [RING], ...widgets } }, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1',
      at: { kind: 'list' } satisfies OwnStand, layout: hubLayout([overview([ownSection('own:a', [])])]) });
    for (let i = 0; i < 3; i += 1) await settle(element);
    return element;
  };
  const without = await panel({});
  expect([(deep(without, 'mh-own-widgets') as MhOwnWidgets).faces, deepText(without).includes(CHOOSE)]).toEqual([null, false]);
  document.body.replaceChildren();
  const element = await panel({ faces: () => ({ climate: 'ring' }) });
  const list = deep(element, 'mh-own-widgets') as MhOwnWidgets;
  expect([list.faces, list.drawn('ring'), list.named('ring')]).toEqual([{ climate: 'ring' }, 0, 0]);
  expect(deepText(element)).toContain(CHOOSE);
});
