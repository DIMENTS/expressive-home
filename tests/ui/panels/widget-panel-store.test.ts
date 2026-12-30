// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { WidgetSettingValue, WidgetTileSpec } from '../../../src/dashboard/types';
import { t } from '../../../src/i18n';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import type { DashboardStatus } from '../../../src/ui/app/context';
import '../../../src/ui/panels/widget-panel';
import type { WidgetPicks } from '../../../src/ui/panels/widget-panel';
import type { ChoiceOption } from '../../../src/ui/parts/choice-group';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { ownSettings } from '../../../src/widgets/settings';
import { STORE_ID, type StoreInfo } from '../../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { fakeInfos } from '../../helpers/fake-stores';
import { board, hubLayout, ownSection, tileLayout } from '../../helpers/layout';
import { OTHER_STORE, STORE } from '../../helpers/lists';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// Setting up an own widget that keeps something: which store it is, and whether a phone away from home may write in it.

const CLOSED = '3'.repeat(32);

afterEach(() => { document.body.replaceChildren(); });

const file = (permissions: string[] = ['storage']): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'notes', name: 'Notitieblok', html: '', css: '', js: '', permissions,
    settings: [{ id: 'title', type: 'text', title: 'Titel' }, { id: 'store', type: 'store', title: 'Notitie bewaren in' }],
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const AWAY = ['storage', 'storage-away'];
const info = (partial: Partial<StoreInfo> = {}): StoreInfo => ({ id: STORE, widget: 'own:notes', name: 'Notities', bytes: 300, changed: 1, boards: 1, away: false, ...partial });
const OTHER = info({ id: OTHER_STORE, name: '', boards: 0 });
const OLD = info({ id: CLOSED, name: 'Oude notities', boards: 0, closed: true });

type Panel = HTMLElement & { tile: TileLayout; open: boolean; updateComplete: Promise<unknown> };
type Choice = HTMLElement & { options: ChoiceOption[]; value: string; label: string };
const text = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

async function open(at: ReturnType<typeof fakeInfos>, { widget = file(), store = STORE, status = { served: true }, layout, ...more }: { widget?: WidgetFile; store?: string; status?: Partial<DashboardStatus>; layout?: HubLayout; away?: boolean } = {}) {
  const spec: WidgetTileSpec = { kind: 'widget', id: 't-1', size: 'single', widget: 'own:notes', settings: { title: 'Keuken', store } };
  const picks: WidgetPicks = { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [], stores: at.client, ...(layout ? { layout } : {}) };
  const panel = await mount<Panel>('mh-widget-panel', {
    open: true, t, ctx: fakeContext([], status).ctx, tile: { id: 't-1', spec, size: 'single', label: null, icon: null, source: 'device' }, settings: ownSettings(widget, 'nl'),
    sectionName: 'Keuken', widgetTitle: 'Notitieblok', widget, picks, ...more,
  });
  const [tiles, titles] = [record<{ patch: Partial<TileLayout> }>(panel, 'set-tile'), record(panel, 'set-store-title')];
  const [later, told] = [record(panel, 'set-store'), record(panel, 'told')];
  panel.addEventListener('set-tile', (event) => { panel.tile = { ...panel.tile, ...(event as CustomEvent<{ patch: Partial<TileLayout> }>).detail.patch }; });
  const wait = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await settle(panel); };
  await wait();
  const row = () => panel.shadowRoot!.querySelector<MhFoldRow>('[data-fold="store"]')!;
  const list = () => row().querySelector<Choice>('mh-radio-list')!;
  const unfold = async (): Promise<void> => { if (!row().open) { inside(row(), 'summary').click(); await wait(); } };
  const radio = (label: string): HTMLElement => inside(list(), `[data-id="${CSS.escape(list().options.find((one) => one.label === label)!.id)}"]`);
  const away = () => [...panel.shadowRoot!.querySelectorAll('section')].find((one) => text(one.querySelector('h3')) === 'Onderweg') ?? null;
  return {
    panel, tiles, titles, later, told, wait, row, list, unfold, radio, away,
    /** What is marked as chosen, or null; and what has the focus. */
    chosen: (): string | null => list().options.find(({ id }) => id === list().value)?.label ?? null,
    focused: (): string | null => list().shadowRoot!.activeElement?.getAttribute('aria-label') ?? null,
    settings: (): Record<string, WidgetSettingValue> => (panel.tile.spec as WidgetTileSpec).settings,
    options: async (): Promise<string[]> => { await unfold(); return list().options.map(({ label, disabled }) => (disabled ? `${label} (uit)` : label)); },
    choose: async (label: string): Promise<void> => { await unfold(); radio(label).click(); await wait(); },
    group: () => away()?.querySelector<Choice>('mh-choice-group') ?? null,
    note: () => { const note = panel.shadowRoot!.querySelector('mh-note'); return note && text(note); },
  };
}

describe('which store', () => {
  test('is asked with the words of the widget: a new one, or one of the same widget with where it stands', async () => {
    const p = await open(fakeInfos([info(), OTHER, info({ id: '4'.repeat(32), widget: 'own:other' }), info({ id: '5'.repeat(32), widget: 'list' })]));
    expect([p.row().label, p.row().heading]).toEqual(['Notitie bewaren in', 'Notities, op 1 dashboard']);
    // one without a name goes by that of the widget
    expect(await p.options()).toEqual(['Nieuwe opslag', 'Notitieblok, niet in gebruik', 'Notities, op 1 dashboard']);
  });

  test('choosing one changes that alone: the texts of the widget stay as they are', async () => {
    const p = await open(fakeInfos([info(), OTHER]));
    await p.choose('Notitieblok, niet in gebruik');
    expect(p.settings()).toEqual({ title: 'Keuken', store: OTHER_STORE });
    await p.choose('Nieuwe opslag');
    const fresh = p.settings()['store'] as string;
    expect([STORE_ID.test(fresh), [STORE, OTHER_STORE].includes(fresh), p.settings()['title']]).toEqual([true, false, 'Keuken']);
    await p.choose('Notities, op 1 dashboard');
    await p.choose('Nieuwe opslag');
    expect(p.settings()).toEqual({ title: 'Keuken', store: fresh });
    // a title of an own widget is a text of the tile
    inside(p.panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: 'Gang' } }));
    await p.wait();
    expect([p.settings()['title'], p.titles]).toEqual(['Gang', []]);
  });
});

test('one that another tile has is offered before the widget kept something in it, by the widget and the dashboard', async () => {
  const tile = (id: string, store: string) => tileLayout({ kind: 'widget', id, size: 'single', widget: 'own:notes', settings: { store } });
  const layout = hubLayout([board('d-1', [ownSection('s-1', [tile('t-1', STORE)])]), board('d-2', [ownSection('s-2', [tile('t-2', OTHER_STORE)])], { name: 'Keuken' })]);
  const p = await open(fakeInfos([OLD]), { layout });
  expect([p.row().heading, p.row().sub]).toEqual(['Nieuwe opslag', 'Of dezelfde als Notitieblok op Keuken']);
  await p.choose('Notitieblok, op 1 dashboard');
  expect(p.settings()).toEqual({ title: 'Keuken', store: OTHER_STORE });
});

describe('one that was closed', () => {
  test('stands in the list as such; it is opened first, and only then on the tile', async () => {
    const at = fakeInfos([info(), OLD]);
    let done = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((ready) => { done = () => ready('ok'); }));
    const p = await open(at);
    expect(await p.options()).toEqual(['Nieuwe opslag', 'Notities, op 1 dashboard', 'Oude notities, afgesloten bij een nieuwe versie']);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    expect([at.manage.mock.calls, p.settings()['store'], p.row().open]).toEqual([[[{ open: CLOSED }]], STORE, false]);
    done();
    await p.wait();
    expect(p.settings()).toEqual({ title: 'Keuken', store: CLOSED });
    expect(p.note()).toBeNull();
  });

  test.each([['refused', 'Niet gelukt: dat mag hier niet, of de opslag is er niet meer.'], ['unreachable', 'Niet gelukt: je Homey is niet bereikbaar.']] as const)('stays closed when that does not work, and the tile as it was: %s', async (answer, why) => {
    const at = fakeInfos([info(), OLD]);
    at.state.answer = answer;
    const p = await open(at);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    expect([p.settings()['store'], p.tiles, p.note(), p.row().heading]).toEqual([STORE, [], why, 'Notities, op 1 dashboard']);
  });

  test('going past it with the arrows opens nothing; Enter does', async () => {
    const at = fakeInfos([info({ boards: 0, name: 'Notities' }), OLD]);
    const p = await open(at);
    await p.unfold();
    p.radio('Notities, niet in gebruik').focus();
    key(p.radio('Notities, niet in gebruik'), 'ArrowDown');
    await p.wait();
    // it is pointed at, and until it is opened the tile has what it had
    expect([p.focused(), p.chosen(), at.manage.mock.calls, p.settings()['store']]).toEqual(['Oude notities, afgesloten bij een nieuwe versie', 'Notities, niet in gebruik', [], STORE]);
    expect(inside(p.list(), '[aria-checked="true"]').getAttribute('aria-label')).toBe('Notities, niet in gebruik');
    key(p.radio('Oude notities, afgesloten bij een nieuwe versie'), 'ArrowUp');
    await p.wait();
    expect([p.list().value, at.manage.mock.calls]).toEqual([STORE, []]);
    key(p.radio('Notities, niet in gebruik'), 'ArrowDown');
    await p.wait();
    key(p.radio('Oude notities, afgesloten bij een nieuwe versie'), 'Enter');
    await p.wait();
    expect([at.manage.mock.calls, p.settings()['store']]).toEqual([[[{ open: CLOSED }]], CLOSED]);
  });

  test.each([['a tap', (radio: HTMLElement) => radio.click()], ['Enter', (radio: HTMLElement) => key(radio, 'Enter')], ['space', (radio: HTMLElement) => key(radio, ' ')]])('that an old layout put on the tile is not shown as chosen, and opens with %s', async (_, act) => {
    const at = fakeInfos([info(), { ...OLD, boards: 1 }]);
    const p = await open(at, { store: CLOSED });
    expect(p.row().heading).toBe('Oude notities, afgesloten bij een nieuwe versie');
    await p.unfold();
    expect(p.chosen()).toBeNull();
    act(p.radio('Oude notities, afgesloten bij een nieuwe versie'));
    await p.wait();
    // the tile has it already, so there is nothing to change there
    expect([at.manage.mock.calls, p.tiles, p.row().open, p.note()]).toEqual([[[{ open: CLOSED }]], [], false, null]);
    at.say([info(), { ...OLD, boards: 1, closed: undefined }]);
    await p.wait();
    await p.unfold();
    expect([p.row().heading, p.chosen()]).toEqual(['Oude notities, op 1 dashboard', 'Oude notities, op 1 dashboard']);
  });

  test('from there another one can be chosen, and nothing is opened', async () => {
    const at = fakeInfos([info(), OLD]);
    const p = await open(at, { store: CLOSED });
    await p.choose('Notities, op 1 dashboard');
    expect([at.manage.mock.calls, p.settings()['store']]).toEqual([[], STORE]);
  });

  test('is asked once, however often it is chosen while it opens; and a new one of before stays that', async () => {
    const at = fakeInfos([OLD]);
    let done = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((ready) => { done = () => ready('ok'); }));
    // nobody wrote in the one of the tile yet
    const p = await open(at);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    done();
    await p.wait();
    expect([at.manage.mock.calls.length, p.tiles.length, p.settings()['store']]).toEqual([1, 1, CLOSED]);
    await p.choose('Nieuwe opslag');
    expect(p.settings()['store']).toBe(STORE);
  });

  test.each([['closed', false], ['of another tile', true]])('with the window %s by the time it is open, the tile it was chosen for still gets it', async (_, other) => {
    const at = fakeInfos([info(), OLD]);
    let done = (_answer: 'ok' | 'unreachable'): void => {};
    at.manage.mockImplementation(() => new Promise((ready) => { done = ready; }));
    for (const answer of ['ok', 'unreachable'] as const) {
      const p = await open(at);
      await p.choose('Oude notities, afgesloten bij een nieuwe versie');
      if (other) p.panel.tile = { ...p.panel.tile, id: 't-2', spec: { ...p.panel.tile.spec, id: 't-2' } as WidgetTileSpec };
      else p.panel.open = false;
      await p.wait();
      done(answer);
      await p.wait();
      expect([p.tiles, p.later, p.told, p.note()]).toEqual([[], answer === 'ok' ? [{ tileId: 't-1', store: CLOSED }] : [], answer === 'ok' ? [] : ['Niet gelukt: je Homey is niet bereikbaar.'], null]);
    }
  });

  test('what was chosen meanwhile counts, also with the window closed since', async () => {
    const at = fakeInfos([info(), OTHER, OLD]);
    let done = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((ready) => { done = () => ready('ok'); }));
    const p = await open(at);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    await p.choose('Notitieblok, niet in gebruik');
    p.panel.open = false;
    await p.wait();
    done();
    await p.wait();
    expect([p.settings()['store'], p.later, p.told]).toEqual([OTHER_STORE, [], []]);
  });

  test('choosing what the tile has while it opens is a choice as well', async () => {
    const at = fakeInfos([info(), OLD]);
    let done = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((ready) => { done = () => ready('ok'); }));
    const p = await open(at);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    await p.choose('Notities, op 1 dashboard');
    done();
    await p.wait();
    expect([p.settings()['store'], p.tiles]).toEqual([STORE, []]);
  });

  test('on a page without an app on the hub it is the browser that could not do it', async () => {
    const at = fakeInfos([info(), OLD]);
    at.state.answer = 'unreachable';
    const p = await open(at, { status: {} });
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    expect(p.note()).toBe('Niet gelukt: deze browser kon het niet bewaren.');
  });

  test('what was chosen meanwhile stays', async () => {
    const at = fakeInfos([info(), OTHER, OLD]);
    let done = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((ready) => { done = () => ready('ok'); }));
    const p = await open(at);
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    await p.choose('Notitieblok, niet in gebruik');
    done();
    await p.wait();
    expect(p.settings()['store']).toBe(OTHER_STORE);
  });

  test.each([['on a page paired from outside', { away: true, status: {} }], ['on a device that may not edit', { status: { served: true, canArrange: false } }]])('is only there to see %s', async (_, how) => {
    const at = fakeInfos([info(), OLD]);
    const p = await open(at, how);
    expect((await p.options()).at(-1)).toBe('Oude notities, afgesloten bij een nieuwe versie (uit)');
    await p.choose('Oude notities, afgesloten bij een nieuwe versie');
    expect([at.manage.mock.calls, p.tiles]).toEqual([[], []]);
  });
});

describe('away from home', () => {
  test('is only asked of a widget that wants to be written in there, and starts with looking', async () => {
    expect((await open(fakeInfos([info()]))).away()).toBeNull();
    const at = fakeInfos([]);
    const p = await open(at, { widget: file(AWAY) });
    expect([p.group()!.options.map(({ label }) => label), p.group()!.value, p.group()!.label]).toEqual([['Alleen kijken', 'Ook bijwerken'], 'read', 'Onderweg']);
    inside(p.group()!, '[data-id="write"]').click();
    await p.wait();
    expect([at.manage.mock.calls, p.group()!.value]).toEqual([[[{ away: STORE, widget: 'own:notes', on: true }]], 'write']);
    at.say([info({ away: true })]);
    await p.wait();
    expect([p.group()!.value, p.tiles]).toEqual(['write', []]);
  });

  test('goes back when that does not work, and says why', async () => {
    const at = fakeInfos([info()]);
    at.state.answer = 'unreachable';
    const p = await open(at, { widget: file(AWAY) });
    inside(p.group()!, '[data-id="write"]').click();
    await p.wait();
    expect([p.group()!.value, p.note()]).toEqual(['read', 'Niet omgezet: je Homey is niet bereikbaar.']);
  });

  test('is set at home, and only where there is an app on the hub', async () => {
    const outside = await open(fakeInfos([info()]), { widget: file(AWAY), away: true, status: {} });
    expect([outside.group(), text(outside.away()!.querySelector('.help'))]).toEqual([null, 'Dit stel je thuis in.']);
    expect((await open(fakeInfos([info()]), { widget: file(AWAY), status: {} })).away()).toBeNull();
  });
});
