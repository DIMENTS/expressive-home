// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { WidgetSettingValue, WidgetTileSpec } from '../../../src/dashboard/types';
import { t } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import type { DashboardStatus } from '../../../src/ui/app/context';
import '../../../src/ui/panels/widget-panel';
import type { WidgetPicks } from '../../../src/ui/panels/widget-panel';
import type { ChoiceOption } from '../../../src/ui/parts/choice-group';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { builtInSettings, type SettingDef } from '../../../src/widgets/settings';
import { STORE_ID, type StoreInfo } from '../../../src/widgets/stores';
import { fakeInfos } from '../../helpers/fake-stores';
import { board, hubLayout, ownSection } from '../../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../../helpers/lists';
import { inside, mount, record, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// Setting up a list: its name, which list it is, and whether a phone away from home may update it.

const THIRD = '3'.repeat(32);

afterEach(() => { document.body.replaceChildren(); });

const info = (partial: Partial<StoreInfo> = {}): StoreInfo => ({ id: STORE, widget: 'list', name: 'Boodschappen', bytes: 300, changed: 1, boards: 1, away: true, ...partial });
const CHORES = info({ id: OTHER_STORE, name: 'Klussen', boards: 2 });

type Panel = HTMLElement & { tile: TileLayout; open: boolean; picks: WidgetPicks; updateComplete: Promise<unknown> };
type Switch = HTMLElement & { checked: boolean; label: string };
const text = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The window of a list as the app has it: what it reports is done to the dashboards, and given back. */
async function open(at: ReturnType<typeof fakeInfos>, { store = STORE, title = 'Boodschappen', status = { served: true }, layout = null, ...more }: { store?: string | null; title?: string; status?: Partial<DashboardStatus>; layout?: HubLayout | null; settings?: SettingDef[]; away?: boolean } = {}) {
  let now = layout ?? hubLayout([board('d-1', [ownSection('s-1', [listTile('t-1', store ?? '', title)])])]);
  const tileNow = (): TileLayout => now.dashboards.flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles).find(({ id }) => id === 't-1')!;
  const picks = (): WidgetPicks => ({ boards: [], devices: [], switchable: [], capabilities: () => [], flows: [], stores: at.client, layout: now });
  const panel = await mount<Panel>('mh-widget-panel', {
    open: true, t, ctx: fakeContext([], status).ctx, tile: tileNow(), settings: builtInSettings('list', t), sectionName: 'Keuken', picks: picks(), ...more,
  });
  const [tiles, titles] = [record<{ patch: Partial<TileLayout>; typing?: boolean }>(panel, 'set-tile'), record<{ store: string; title: string; typing: boolean }>(panel, 'set-store-title')];
  const follow = (): void => { panel.tile = tileNow(); panel.picks = picks(); };
  panel.addEventListener('set-tile', (event) => { now = applyEdit(now, { type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: (event as CustomEvent).detail.patch }); follow(); });
  panel.addEventListener('set-store-title', (event) => { const { store: id, title: name } = (event as CustomEvent).detail; now = applyEdit(now, { type: 'set-store-title', store: id, title: name }); follow(); });
  const wait = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await settle(panel); };
  await wait();
  const row = () => panel.shadowRoot!.querySelector<MhFoldRow>('[data-fold="store"]')!;
  const list = () => row().querySelector<HTMLElement & { options: ChoiceOption[]; value: string }>('mh-radio-list')!;
  const field = () => panel.shadowRoot!.querySelector<HTMLElement & { value: string; label: string }>('mh-text-field')!;
  return {
    panel, tiles, titles, wait, row, field,
    layout: () => now,
    settings: (): Record<string, WidgetSettingValue> => (tileNow().spec as WidgetTileSpec).settings,
    said: () => [...panel.shadowRoot!.querySelectorAll('.fields :is(h3, .help, .label)')].map(text).join(' | '),
    away: () => panel.shadowRoot!.querySelector<Switch>('.fields mh-switch'),
    turn: async (): Promise<void> => { inside(panel.shadowRoot!.querySelector('.fields mh-switch')!, '[role="switch"]').click(); await wait(); },
    options: async (): Promise<string[]> => { if (!row().open) { inside(row(), 'summary').click(); await wait(); } return list().options.map(({ label }) => label); },
    /** What is marked as chosen, or null. */
    chosen: (): string | null => list().options.find(({ id }) => id === list().value)?.label ?? null,
    choose: async (label: string): Promise<void> => {
      if (!row().open) { inside(row(), 'summary').click(); await wait(); }
      const { id } = list().options.find((one) => one.label === label)!;
      inside(list(), `[data-id="${CSS.escape(id)}"]`).click();
      await wait();
    },
    type: async (value: string): Promise<void> => { field().dispatchEvent(new CustomEvent('input', { detail: { value } })); await wait(); },
  };
}

describe('which list', () => {
  test('offers a new one and every list there is, with where it stands: none of another widget, and none that was taken away', async () => {
    const at = fakeInfos([info(), CHORES, info({ id: THIRD, name: 'Vakantie', boards: 0 }), info({ id: '4'.repeat(32), widget: 'own:notes', name: 'Notities' }), info({ id: '5'.repeat(32), name: 'Oud', removed: 1 })]);
    const p = await open(at);
    p.panel.picks = { ...p.panel.picks, layout: undefined };
    await p.wait();
    expect([p.row().label, p.row().heading, p.row().icon]).toEqual(['Welke lijst', 'Boodschappen, op 1 dashboard', 'checklist']);
    expect(await p.options()).toEqual(['Nieuwe lijst', 'Boodschappen, op 1 dashboard', 'Klussen, op 2 dashboards', 'Vakantie, niet in gebruik']);
    expect(p.chosen()).toBe('Boodschappen, op 1 dashboard');
  });

  test('one that was chosen a moment ago says where it stands now, and by the name it has now', async () => {
    const p = await open(fakeInfos([info(), info({ id: OTHER_STORE, name: 'Klussen', boards: 0 })]));
    await p.choose('Klussen, niet in gebruik');
    expect(p.row().heading).toBe('Klussen, op 1 dashboard');
    expect(await p.options()).toEqual(['Nieuwe lijst', 'Boodschappen, niet in gebruik', 'Klussen, op 1 dashboard']);
    await p.type('Tuin');
    expect(p.row().heading).toBe('Tuin, op 1 dashboard');
  });

  test('without a name of its own it is called a list; two that say the same also say when they were changed', async () => {
    const day = new Date(new Date().getFullYear(), 2, 6, 12).getTime();
    const p = await open(fakeInfos([info({ name: '', changed: day }), info({ id: OTHER_STORE, name: 'Klussen', boards: 0, changed: day }), info({ id: THIRD, name: 'Klussen', boards: 0, changed: day + 86_400_000 })]), { title: '' });
    expect(await p.options()).toEqual(['Nieuwe lijst', 'Klussen, niet in gebruik · bijgewerkt op 6 maart', 'Klussen, niet in gebruik · bijgewerkt op 7 maart', 'Lijstje, op 1 dashboard']);
  });

  test('choosing one takes its mark and its name at once, and folds the row', async () => {
    const p = await open(fakeInfos([info(), CHORES]));
    await p.choose('Klussen, niet in gebruik');
    expect(p.tiles).toHaveLength(1);
    expect([p.settings(), p.row().open, p.panel.shadowRoot!.activeElement]).toEqual([{ title: 'Klussen', store: OTHER_STORE }, false, p.row()]);
  });

  test('back to a new one gives the mark of before with its name, never a third', async () => {
    // nobody wrote on it yet, so the hub does not know it
    const p = await open(fakeInfos([CHORES, info({ id: THIRD, name: 'Vakantie', boards: 0 })]), { title: 'Feest' });
    expect([p.row().heading, (await p.options())[0], p.chosen()]).toEqual(['Nieuwe lijst', 'Nieuwe lijst', 'Nieuwe lijst']);
    await p.choose('Klussen, niet in gebruik');
    await p.choose('Vakantie, niet in gebruik');
    expect(p.settings()).toEqual({ title: 'Vakantie', store: THIRD });
    await p.choose('Nieuwe lijst');
    expect(p.settings()).toEqual({ title: 'Feest', store: STORE });
  });

  test('from a list that was there a new one gets a mark of its own, without a name, and keeps it', async () => {
    const p = await open(fakeInfos([info(), CHORES]));
    await p.choose('Nieuwe lijst');
    const fresh = p.settings()['store'] as string;
    expect([fresh, STORE_ID.test(fresh), p.settings()['title']]).toEqual([expect.not.stringMatching(new RegExp(`${STORE}|${OTHER_STORE}`)), true, '']);
    await p.choose('Klussen, niet in gebruik');
    await p.choose('Nieuwe lijst');
    expect(p.settings()).toEqual({ title: '', store: fresh });
  });

  test('once somebody wrote on the new one it is a list like the others, and a new one is another', async () => {
    const at = fakeInfos([CHORES]);
    const p = await open(at, { title: 'Feest' });
    await p.choose('Klussen, niet in gebruik');
    at.say([info({ name: 'Feest', boards: 0 }), CHORES]);
    await p.wait();
    await p.choose('Nieuwe lijst');
    expect(p.settings()).toEqual({ title: '', store: expect.stringMatching(STORE_ID) });
    expect([STORE, OTHER_STORE]).not.toContain(p.settings()['store']);
  });

  test('one on another tile is offered before anybody wrote on it, and the row says that there is one', async () => {
    const at = fakeInfos([]);
    const p = await open(at, { layout: hubLayout([board('d-1', [ownSection('s-1', [listTile('t-1', THIRD, 'Feest')])]), board('d-2', [ownSection('s-2', [listTile('t-9')])], { name: 'Keuken' })]) });
    expect([p.row().heading, p.row().sub]).toEqual(['Nieuwe lijst', 'Of dezelfde als Boodschappen op Keuken']);
    expect([await p.options(), p.chosen()]).toEqual([['Nieuwe lijst', 'Boodschappen, op 1 dashboard'], 'Nieuwe lijst']);
    await p.choose('Boodschappen, op 1 dashboard');
    expect(p.settings()).toEqual({ title: 'Boodschappen', store: STORE });
    expect([p.row().heading, p.row().sub, await p.options(), p.chosen()]).toEqual(['Boodschappen, op 2 dashboards', '', ['Nieuwe lijst', 'Boodschappen, op 2 dashboards'], 'Boodschappen, op 2 dashboards']);
    expect(p.away()!.checked).toBe(true);
    // the list of the other tile is no new one of this tile
    await p.choose('Nieuwe lijst');
    expect(p.settings()).toEqual({ title: 'Feest', store: THIRD });
    // and it stays the same one once somebody wrote on it
    at.say([info()]);
    await p.wait();
    expect(await p.options()).toEqual(['Nieuwe lijst', 'Boodschappen, op 1 dashboard']);
  });

  test('two tiles with it on one dashboard are enough for that', async () => {
    const p = await open(fakeInfos([]), { layout: hubLayout([board('d-1', [ownSection('s-1', [listTile('t-1', THIRD, ''), listTile('t-9')])])]) });
    await p.choose('Boodschappen, op 1 dashboard');
    expect(p.row().heading).toBe('Boodschappen, op 1 dashboard');
    expect([await p.options(), p.chosen()]).toEqual([['Nieuwe lijst', 'Boodschappen, op 1 dashboard'], 'Boodschappen, op 1 dashboard']);
  });

  test('what stands on another tile and is something else for the hub is not offered', async () => {
    const [taken, other] = ['4'.repeat(32), '5'.repeat(32)] as [string, string];
    const layout = hubLayout([board('d-1', [ownSection('s-1', [listTile('t-1'), listTile('t-2', taken, 'Weg'), listTile('t-3', other, 'Notities')])])]);
    const p = await open(fakeInfos([info({ id: taken, name: 'Weg', removed: 1 }), info({ id: other, widget: 'own:notes' })]), { layout });
    expect([await p.options(), p.row().sub]).toEqual([['Nieuwe lijst'], '']);
  });

  test('those that say the same also say on which dashboard, then in which section, and then when they were changed', async () => {
    const [a, b, c, d] = ['4', '5', '6', '7'].map((digit) => digit.repeat(32)) as [string, string, string, string];
    const layout = hubLayout([
      board('d-1', [ownSection('s-1', [listTile('t-1', STORE, 'Feest')])], { name: 'Thuis' }),
      board('d-2', [ownSection('s-2', [listTile('t-2', a, 'Klussen')], { name: 'Links' }), ownSection('s-3', [listTile('t-3', b, 'Klussen')], { name: 'Rechts' })], { name: 'Keuken' }),
      board('d-3', [ownSection('s-4', [listTile('t-4', c, 'Klussen')])], { name: 'Hal' }),
    ]);
    const now = new Date(new Date().getFullYear(), 11, 24, 9, 5).getTime();
    const gone = (id: string, changed: number | null) => info({ id, name: 'Oud', boards: 0, changed });
    const p = await open(fakeInfos([gone(d, now), gone('8'.repeat(32), now + 3 * 3_600_000), gone('9'.repeat(32), now - 86_400_000)]), { layout });
    expect(await p.options()).toEqual([
      'Nieuwe lijst', 'Klussen, op 1 dashboard · Hal', 'Klussen, op 1 dashboard · Keuken · Links', 'Klussen, op 1 dashboard · Keuken · Rechts',
      'Oud, niet in gebruik · bijgewerkt op 23 december', 'Oud, niet in gebruik · bijgewerkt op 24 december · 09:05', 'Oud, niet in gebruik · bijgewerkt op 24 december · 12:05',
    ]);
  });

  test('another tile starts with nothing of the one before', async () => {
    const at = fakeInfos([CHORES]);
    const p = await open(at, { title: 'Feest' });
    await p.choose('Klussen, niet in gebruik');
    p.panel.tile = { ...listTile('t-2', OTHER_STORE, 'Klussen') };
    await p.wait();
    const patches = p.tiles.length;
    await p.options();
    inside(p.row().querySelector('mh-radio-list')!, '[role="radio"]').click();
    await p.wait();
    const { spec } = p.tiles[patches]!.patch as { spec: WidgetTileSpec };
    expect([spec.id, spec.settings['store'] === STORE, spec.settings['title']]).toEqual(['t-2', false, '']);
  });

  test('one that was taken away says so, and is not taken for a new one', async () => {
    const p = await open(fakeInfos([info({ removed: 1 }), CHORES]));
    expect(p.row().heading).toBe('(weg)');
    expect([await p.options(), p.chosen()]).toEqual([['Nieuwe lijst', 'Klussen, niet in gebruik'], null]);
    await p.choose('Nieuwe lijst');
    expect(p.settings()['store']).not.toBe(STORE);
  });

  test('a tile without a list has nothing chosen yet', async () => {
    const p = await open(fakeInfos([CHORES]), { store: null, title: '' });
    expect([p.row().heading, await p.options(), p.chosen()]).toEqual(['Nog niets gekozen', ['Nieuwe lijst', 'Klussen, niet in gebruik'], null]);
    expect(p.away()).toBeNull();
  });

  test('says that the lists are being read until they are, and asks for them when it opens', async () => {
    const at = fakeInfos(null);
    const p = await open(at);
    expect([p.row(), at.state.refreshed]).toEqual([null, 1]);
    expect(p.said()).toContain('Welke lijst | De lijst wordt gelezen…');
    expect(p.away()).toBeNull();
    at.say([info()]);
    await p.wait();
    expect(p.row().heading).toBe('Boodschappen, op 1 dashboard');
    // and hears no more of them once it is closed
    p.panel.open = false;
    await p.wait();
    expect(at.listeners.size).toBe(0);
  });

  test('an app on the hub that has no lists says that it is too old', async () => {
    const p = await open(fakeInfos(null, { offered: 'no' }));
    expect(p.said()).toContain('Welke lijst | Werk het appje op je Homey bij');
    expect(p.away()).toBeNull();
  });

  test('the window of another widget asks for nothing', async () => {
    const at = fakeInfos([info()]);
    await open(at, { settings: builtInSettings('clock', t) });
    expect([at.state.refreshed, at.listeners.size]).toEqual([0, 0]);
  });
});

describe('the name', () => {
  test('is that of the list: on two dashboards it changes at once, and the letters together are one step', async () => {
    const layout = hubLayout([board('d-1', [ownSection('s-1', [listTile('t-1')])]), board('d-2', [ownSection('s-2', [listTile('t-9'), listTile('t-8', OTHER_STORE, 'Klussen')])])]);
    const p = await open(fakeInfos([info({ boards: 2 })]), { layout });
    expect([p.field().label, p.field().value]).toEqual(['Naam van de lijst', 'Boodschappen']);
    await p.type('Weekend');
    expect(p.titles).toEqual([{ store: STORE, title: 'Weekend', typing: true }]);
    expect(p.tiles).toEqual([]);
    expect(p.layout().dashboards.flatMap(({ sections }) => sections!).flatMap(({ tiles }) => tiles).map(({ spec }) => (spec as WidgetTileSpec).settings['title'])).toEqual(['Weekend', 'Weekend', 'Klussen']);
    expect(p.field().value).toBe('Weekend');
  });

  test('of a tile without a list is kept with that tile', async () => {
    const p = await open(fakeInfos([]), { store: null, title: '' });
    await p.type('Feest');
    expect([p.titles, p.settings()['title']]).toEqual([[], 'Feest']);
  });
});

describe('away from home', () => {
  test('is on for a list that is not there yet, and as it is for one that is', async () => {
    expect((await open(fakeInfos([]))).away()!.checked).toBe(true);
    const p = await open(fakeInfos([info({ away: false })]));
    expect([p.away()!.checked, p.away()!.label]).toEqual([false, 'Onderweg ook bijwerken']);
    expect(p.said()).toContain('Geldt overal waar deze lijst staat.');
  });

  test('is changed on the hub, and never kept with the tile', async () => {
    const at = fakeInfos([info()]);
    const p = await open(at);
    await p.turn();
    expect(at.manage.mock.calls).toEqual([[{ away: STORE, widget: 'list', on: false }]]);
    // what comes back can still be from before it
    at.say([info()]);
    await p.wait();
    expect(p.away()!.checked).toBe(false);
    at.say([info({ away: false })]);
    await p.wait();
    expect(p.away()!.checked).toBe(false);
    // and from then on it is as the hub says
    at.say([info({ away: true })]);
    await p.wait();
    expect([p.away()!.checked, p.tiles, p.settings()]).toEqual([true, [], { title: 'Boodschappen', store: STORE }]);
  });

  test.each([['unreachable', 'Niet omgezet: je Homey is niet bereikbaar.'], ['refused', 'Niet gelukt: dat mag hier niet, of de opslag is er niet meer.']] as const)('goes back when that does not work, and says why: %s', async (answer, why) => {
    const at = fakeInfos([info()]);
    at.state.answer = answer;
    const p = await open(at);
    await p.turn();
    expect(p.away()!.checked).toBe(true);
    const note = p.panel.shadowRoot!.querySelector('mh-note')!;
    expect([text(note), note.getAttribute('role')]).toEqual([why, 'alert']);
    at.state.answer = 'ok';
    await p.turn();
    expect([p.away()!.checked, p.panel.shadowRoot!.querySelector('mh-note')]).toEqual([false, null]);
  });

  test('two changes shortly after each other arrive in that order, and the last one counts', async () => {
    const at = fakeInfos([info()]);
    let release = (): void => {};
    at.manage.mockImplementationOnce(() => new Promise((done) => { release = () => done('unreachable'); }));
    const p = await open(at);
    await p.turn();
    await p.turn();
    expect([at.manage.mock.calls.length, p.away()!.checked]).toEqual([1, true]);
    release();
    await p.wait();
    expect(at.manage.mock.calls.map(([op]) => (op as { on: boolean }).on)).toEqual([false, true]);
    expect([p.away()!.checked, p.panel.shadowRoot!.querySelector('mh-note')]).toEqual([true, null]);
  });

  test('of another list says how that one is', async () => {
    const p = await open(fakeInfos([info(), { ...CHORES, away: false }]));
    expect(p.away()!.checked).toBe(true);
    await p.choose('Klussen, niet in gebruik');
    expect(p.away()!.checked).toBe(false);
  });

  test('a page paired from outside says that it is set at home, and still chooses which list', async () => {
    const at = fakeInfos([info(), CHORES]);
    const p = await open(at, { status: {}, away: true });
    expect(p.away()).toBeNull();
    expect(p.said()).toContain('Onderweg ook bijwerken | Dit stel je thuis in.');
    await p.choose('Klussen, niet in gebruik');
    expect(p.settings()).toEqual({ title: 'Klussen', store: OTHER_STORE });
  });

  test('a page without the app on the hub does not ask: its lists never leave the browser', async () => {
    const p = await open(fakeInfos([info()]), { status: {} });
    expect([p.away(), p.said()]).toEqual([null, expect.not.stringContaining('Onderweg')]);
    expect(p.row().heading).toBe('Boodschappen, op 1 dashboard');
  });
});
