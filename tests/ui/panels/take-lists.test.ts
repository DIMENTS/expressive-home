// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createWidgetStores } from '../../../src/home-server/widget-stores';
import type { UserdataPath } from '../../../src/home-server/userdata';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import { OVERVIEW_ID, type HubLayout } from '../../../src/layout/types';
import { memoryDisk, type PageDisk } from '../../../src/storage/page-disk';
import '../../../src/ui/panels/take-lists';
import { takeable, type MhTakeLists, type TakeFrom } from '../../../src/ui/panels/take-lists';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { MhRadioList } from '../../../src/ui/parts/radio-list';
import { rowKey } from '../../../src/widgets/list';
import { createStoreClient } from '../../../src/widgets/store-client';
import { createLocalStores, keptStores, type KeptStore } from '../../../src/widgets/store-local';
import { emptyStore, applyStoreOps, placedStores, StoreNo, type StoreInfo, type StoreOp, type StoreTransport } from '../../../src/widgets/stores';
import { board, heroSection, hubLayout, overview, ownSection, tileIds, tileLayout } from '../../helpers/layout';
import { listTile, OTHER_STORE, STORE } from '../../helpers/lists';
import { key, mount, record } from '../../helpers/mount';

// Once after a browser was paired: whether the lists that it kept by itself go along to the hub. Against the real stores of
// the hub and of the browser, over a connection that comes and goes.

const NOON = Date.UTC(2026, 11, 23, 11, 0);
const HUB = 'hub-one';
const ON_HUB = '1'.repeat(32);

beforeEach(() => { vi.useFakeTimers({ now: NOON }); });
afterEach(async () => {
  document.body.replaceChildren();
  await after();
  vi.useRealTimers();
});
/** The app itself gives an answer in milliseconds; what waits for a reason takes longer. */
const after = (ms = 100): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

const line = (id: string, text: string, order: string, done = false): StoreOp => ({ set: rowKey(id), value: { text, done, order } });
const words = (...value: string[]): StoreOp => ({ set: 'words', value });
const many = (count: number, text = 'Regel'): StoreOp[] =>
  Array.from({ length: count }, (_, n) => line(`${text.toLowerCase()}${n}`, `${text} ${n} ${'x'.repeat(40)}`, `${String.fromCharCode(98 + Math.floor(n / 24))}${String.fromCharCode(98 + (n % 24))}`));

/** The dashboards of the hub: one list on the Overzicht, unless told otherwise. */
const withList = (): HubLayout => hubLayout([overview([heroSection(), ownSection('own:s1', [listTile('t-1', ON_HUB, 'Huis')])]), board('d-1', [ownSection('own:s2')], { name: 'Buiten' })]);
const withoutList = (): HubLayout => hubLayout([overview([heroSection(), ownSection('own:s1', [])]), board('d-1', [ownSection('own:s2')], { name: 'Buiten' })]);

/** A hub, and a browser that was paired with it after it had lists of its own. */
async function house(options: { layout?: HubLayout; hub?: Record<string, StoreOp[]>; kept?: Record<string, { name: string; ops: StoreOp[] }> } = {}) {
  const files = new Map<string, string>();
  const nameOf = (path: UserdataPath): string => path.slice('stores/'.length);
  /** `full`: nothing can be written; `writeMs`: how long that takes. */
  const hub = { layout: options.layout ?? withList(), full: false, writeMs: 0 };
  let index: unknown;
  let starts = 0;
  const heard = new Set<(id: string) => void>();
  const start = () => {
    const own = starts += 1;
    const started = createWidgetStores({
      load: () => index, save: (next) => { index = structuredClone(next); }, boot: `boot${own}`, placed: () => placedStores(hub.layout), rights: (widget) => ({ store: widget === 'list', away: widget === 'list' }),
      disk: {
        ready: async () => true, counts: () => {},
        read: async (path) => { const text = files.get(nameOf(path)); return text === undefined ? null : Buffer.from(text); },
        write: async (path, bytes) => {
          if (hub.writeMs > 0) await new Promise((done) => { setTimeout(done, hub.writeMs); });
          // one that was cut off writes nothing any more
          if (hub.full || own !== starts) return 'disk';
          files.set(nameOf(path), Buffer.from(bytes).toString());
          return 'ok';
        },
        remove: async (path) => { files.delete(nameOf(path)); },
        names: async () => [...files].map(([name]) => ({ name, at: Date.now() })),
      },
      now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
    started.subscribe((id) => { if (own === starts) for (const listener of [...heard]) listener(id); });
    return started;
  };
  let stores = start();
  await after(2000);
  const elsewhere = { device: 'tablet', away: false };
  for (const [id, ops] of Object.entries(options.hub ?? {})) stores.write({ id, widget: 'list' }, ops, elsewhere);

  // what the browser had before it was paired
  const disk = memoryDisk();
  const lists = options.kept ?? { [STORE]: { name: 'Boodschappen', ops: [line('kaas', 'Kaas', 'm'), line('rijst', 'Rijst', 'p', true), words('Kaas', 'Thee')] } };
  const own = createLocalStores({
    disk, hub: () => HUB, where: 'here', now: () => Date.now(), rights: () => ({ store: true, away: false }),
    layout: () => hubLayout([overview([ownSection('own:old', Object.entries(lists).map(([id, { name }], n) => listTile(`t-old${n}`, id, name)))])]),
  });
  for (const [id, { ops }] of Object.entries(lists)) await own.write({ id, widget: 'list' }, ops);

  const rowsOn = (id: string): string[] => {
    const answer = stores.read({ id, widget: 'list' }, elsewhere);
    if ('error' in answer) return [answer.error];
    return Object.entries(answer.entries).flatMap(([name, { value }]) => (name === 'words' ? [] : [value as { text: string; order: string; done: boolean }]))
      .sort((a, b) => (a.order < b.order ? -1 : 1)).map(({ text, done }) => (done ? `(${text})` : text));
  };
  const wordsOn = (id: string): unknown => {
    const answer = stores.read({ id, widget: 'list' }, elsewhere);
    return 'error' in answer ? answer.error : answer.entries['words']?.value;
  };

  /** A page of that browser; `layoutMs`: how long the hub takes to know of a change of the dashboards. While it `refuses` them, what the hub has comes back. */
  async function page(props: Record<string, unknown> = {}, more: { disk?: PageDisk; away?: boolean; layoutMs?: number; refuses?: boolean; drawMs?: number; online?: boolean } = {}) {
    const net = { refuses: more.refuses ?? false, up: more.online ?? true, lose: null as 'before' | 'after' | null, ms: 5, most: 256 * 1024, can: true as boolean | null, reads: 0, lists: 0, writes: [] as StoreOp[][] };
    const [news, ups] = [new Set<(id: string | null) => void>(), new Set<(up: boolean) => void>()];
    const pass = async <T>(answer: () => T): Promise<T> => {
      const { lose } = net;
      if (!net.up) throw new StoreNo('lost');
      await new Promise((done) => { setTimeout(done, net.ms); });
      if (lose === 'before' || !net.up) throw new StoreNo('lost');
      const given = JSON.parse(JSON.stringify(answer() ?? null)) as T;
      if (lose === 'after') throw new StoreNo('lost');
      return given;
    };
    const who = { device: 'phone', away: more.away ?? false };
    const way: StoreTransport = {
      where: more.away ? 'away' : 'home', get most() { return net.most; }, lookMs: 0,
      read: (asks) => { net.reads += 1; return pass(() => asks.map((ask) => stores.read(ask, who))); },
      write: (ask, ops) => { net.writes.push([...ops]); return pass(() => stores.write(ask, ops, who)); },
      list: () => { net.lists += 1; return pass(() => stores.infos(who.away)); },
      manage: async (op) => { await pass(() => stores.manage(op)); },
      onNews: (listener) => { news.add(listener); return () => { news.delete(listener); }; },
      onUp: (listener) => { ups.add(listener); return () => { ups.delete(listener); }; },
      up: () => net.up, can: () => net.can,
    };
    const hears = (id: string): void => { if (net.up) for (const listener of [...news]) listener(id); };
    heard.add(hears);
    const here = more.disk ?? disk;
    const client = createStoreClient({
      way, disk: here, hub: HUB, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), visible: () => true, onVisible: () => () => {},
    });
    const edits: unknown[] = [];
    let layout = hub.layout;
    const from: TakeFrom = {
      hub: HUB, disk: here, stores: client, away: more.away ?? false,
      edit(edit) {
        edits.push(edit);
        const next = applyEdit(layout, edit);
        if (next === layout) return false;
        layout = next;
        if (more.drawMs) setTimeout(() => { element.layout = next; }, more.drawMs);
        else element.layout = next;
        setTimeout(() => {
          if (net.refuses) {
            layout = element.layout = hub.layout;
            return;
          }
          hub.layout = next;
          stores.layoutsChanged();
          for (const listener of [...news]) listener(null);
        }, more.layoutMs ?? 10);
        return true;
      },
    };
    const element = await mount<MhTakeLists>('mh-take-lists', { from, layout, boardId: OVERVIEW_ID, mayArrange: true, ...props });
    const told = record<string>(element, 'told');
    await after();
    const dialog = () => element.shadowRoot!.querySelector('mh-dialog');
    const choices = () => [...element.shadowRoot!.querySelectorAll<MhRadioList>('mh-radio-list')];
    return {
      element, net, client, from, edits, dialog, choices, layout: () => layout,
      told: () => told,
      asked: () => element.open,
      options: () => choices().map(({ label, options: all, value }) => ({ label, options: all.map((one) => (one.id === value ? `> ${one.label}` : one.label)) })),
      async choose(n: number, label: string): Promise<void> {
        const list = choices()[n]!;
        const id = list.options.find((one) => one.label === label)!.id;
        list.shadowRoot!.querySelector<HTMLElement>(`[data-id="${id}"]`)!.click();
        await after();
      },
      async press(label: string): Promise<void> {
        const button = [...element.shadowRoot!.querySelectorAll('mh-button')].find((each) => each.textContent!.trim() === label)!;
        button.shadowRoot!.querySelector('button')!.click();
        await after();
      },
      /** What another device made of the dashboards, as this page hears it. */
      shows(next: HubLayout): void { layout = element.layout = next; },
      connect(up: boolean): void { net.up = up; for (const listener of [...ups]) listener(up); },
      /** Closed without a word, as a browser does. */
      async close(): Promise<void> {
        element.remove();
        heard.delete(hears);
        client.stop();
        await after();
      },
    };
  }
  return {
    /** Another device changes the dashboards. */
    arrange(next: HubLayout): void { hub.layout = next; stores.layoutsChanged(); },
    hub, stores, disk, page, rowsOn, wordsOn, elsewhere,
    /** The app on the hub starts again, after it stopped as it should or was cut off. */
    async restart(how: 'closed' | 'cut off'): Promise<void> {
      if (how === 'closed') await stores.close();
      stores = start();
      await after(2000);
    },
    kept: async () => (await keptStores(disk, HUB, Date.now())).map(({ id }) => id),
    marker: () => disk.get(`asked:${HUB}`),
  };
}

describe('what can be taken along', () => {
  const doc = applyStoreOps(emptyStore(), [line('a', 'Kaas', 'm')], { now: NOON }).doc;
  const one = (partial: Partial<KeptStore> = {}): KeptStore => ({ id: STORE, widget: 'list', name: 'Boodschappen', doc, ...partial });
  const info = (partial: Partial<StoreInfo> = {}): StoreInfo => ({ id: ON_HUB, widget: 'list', name: 'Huis', bytes: 10, changed: NOON, boards: 1, away: true, ...partial });
  const ask = (partial: Partial<Parameters<typeof takeable>[0]> = {}) => takeable({ kept: [one()], layout: withList(), infos: [info()], boardId: OVERVIEW_ID, mayArrange: true, away: false, ...partial });

  test('a list with lines, to one on the dashboards or to a new one on the dashboard that is open', () => {
    const found = ask({ boardId: 'd-1' })!;
    expect([found.lists.map(({ name }) => name), found.into, found.fresh!.id]).toEqual([['Boodschappen'], [{ id: ON_HUB, name: 'Huis' }], 'd-1']);
  });

  test('what is no list, or has no lines, is not asked about', () => {
    expect(ask({ kept: [] })).toBeNull();
    expect(ask({ kept: [one({ widget: 'own:notes' })] })).toBeNull();
    expect(ask({ kept: [one({ doc: applyStoreOps(emptyStore(), [words('Kaas')], { now: NOON }).doc })] })).toBeNull();
    expect(ask({ kept: [one({ doc: emptyStore() }), one({ id: OTHER_STORE, name: 'Klussen' })] })!.lists.map(({ name }) => name)).toEqual(['Klussen']);
  });

  test('without the right to arrange only to a list that is there; is there none, then nothing is asked', () => {
    expect(ask({ mayArrange: false })).toMatchObject({ into: [{ id: ON_HUB }], fresh: null });
    expect(ask({ mayArrange: false, layout: withoutList() })).toBeNull();
    expect(ask({ layout: withoutList() })).toMatchObject({ into: [], fresh: { id: OVERVIEW_ID } });
  });

  test.each<[string, Partial<StoreInfo>, boolean]>([
    ['taken away', { removed: NOON }, false], ['not to be read', { unreadable: true }, false], ['without its contents', { missing: true }, false], ['of another widget', { widget: 'own:notes' }, false], ['only to be read away from home', { away: false }, true],
  ])('a list on the hub that can take nothing is no choice: %s', (_, partial, away) => {
    expect(ask({ infos: [info(partial)], away })!.into).toEqual([]);
  });

  test('one that nobody wrote on yet can, and so can one that is only to be read away from home, at home', () => {
    expect(ask({ infos: [] })!.into).toHaveLength(1);
    expect(ask({ infos: [info({ away: false })] })!.into).toHaveLength(1);
  });

  test('a new one never comes on a panel, as there is no place there', () => {
    const panel = board('d-2', [ownSection('own:s3')], { arrangement: { kind: 'panel' } as never });
    expect(ask({ layout: hubLayout([panel, overview([])]), boardId: 'd-2' })!.fresh!.id).toBe(OVERVIEW_ID);
    expect(ask({ layout: hubLayout([panel]), boardId: 'd-2' })).toBeNull();
  });
});

describe('the question', () => {
  test('comes when the hub answered, with every list and what can be done with it', async () => {
    const { page } = await house({ kept: { [STORE]: { name: 'Boodschappen', ops: [line('a', 'Kaas', 'm'), line('b', 'Rijst', 'p')] }, [OTHER_STORE]: { name: 'huis', ops: [line('c', 'Verf', 'm')] } } });
    const { asked, dialog, options } = await page();
    expect([asked(), dialog()!.open, dialog()!.heading]).toEqual([true, true, 'Lijsten meenemen naar je Homey?']);
    expect(dialog()!.textContent!.replace(/\s+/g, ' ')).toContain('Neem je hem mee, dan is hij daarna op elk scherm gelijk.');
    expect(dialog()!.textContent).toContain('Wat je niet meeneemt, blijft op dit apparaat bewaard. Wil je het na het ontkoppelen terug, voeg dan een Lijstje toe en kies het bij ‘Welke lijst’.');
    expect(options()).toEqual([
      { label: 'Boodschappen, 2 regels', options: ['Bij Huis', '> Een nieuwe lijst op Overzicht', 'Niet meenemen'] },
      // one of the same name is most likely the same list
      { label: 'huis, 1 regel', options: ['> Bij Huis', 'Een nieuwe lijst op Overzicht', 'Niet meenemen'] },
    ]);
  });

  // the dashboards stay those of the hub after unpairing, so no tile shows the list by itself then
  test.each(['nl', 'en'] as const)('says where a list that stays is found again, by the names that has there: %s', (lang) => {
    const t = createTranslate(lang);
    for (const name of [t('widget.list'), t('list.setting.which')]) expect(t('stores.take.kept')).toContain(name);
  });

  describe('lists that are called the same are told apart by where they stand', () => {
    const THIRD = '3'.repeat(32);
    const intoOf = async (layout: HubLayout): Promise<string[]> => (await (await house({ layout })).page()).options()[0]!.options.map((label) => label.replace('> ', '')).slice(0, -2);

    test('by the dashboard, however the name is written; one of another name says only that', async () => {
      const here = [listTile('t-1', ON_HUB, 'Boodschappen'), listTile('t-2', THIRD, 'Klussen')];
      expect(await intoOf(hubLayout([overview([ownSection('own:s1', here)]), board('d-1', [ownSection('own:s2', [listTile('t-3', OTHER_STORE, 'boodschappen')])], { name: 'Buiten' })])))
        .toEqual(['Bij Boodschappen · Overzicht', 'Bij Klussen', 'Bij boodschappen · Buiten']);
    });

    test('on one dashboard by the section, and in one section by which it is; also without a name', async () => {
      const [first, second, third] = [ON_HUB, OTHER_STORE, THIRD].map((id, n) => listTile(`t-${n}`, id, n === 1 ? 'Lijstje' : ''));
      expect(await intoOf(hubLayout([overview([ownSection('own:s1', [first!], { name: 'Keuken' }), ownSection('own:s2', [second!, third!], { kind: 'other', name: null })])])))
        .toEqual(['Bij Lijstje · Overzicht · Keuken', 'Bij Lijstje · Overzicht · Overig · 1', 'Bij Lijstje · Overzicht · Overig · 2']);
    });

    test('and two of this browser by the first line', async () => {
      const { page } = await house({ kept: { [STORE]: { name: '', ops: [line('a', 'Kaas', 'm'), line('b', 'Rijst', 'p')] }, [OTHER_STORE]: { name: 'Lijstje', ops: [line('c', 'Verf', 'm', true)] }, [THIRD]: { name: 'Klussen', ops: [line('d', 'Heg', 'm')] } } });
      expect((await page()).options().map(({ label }) => label).sort()).toEqual(['Klussen, 1 regel', 'Lijstje · Kaas, 2 regels', 'Lijstje · Verf, 1 regel']);
    });
  });

  test('that a new list ends an Overzicht that arranges itself is said, as long as one is chosen', async () => {
    const automatic = hubLayout([overview(null), board('d-1', [ownSection('own:s2', [listTile('t-1', ON_HUB, 'Huis')])], { name: 'Buiten' })]);
    const { page } = await house({ layout: automatic });
    const { element, dialog, choose, options } = await page();
    const note = (): string | null => dialog()!.querySelector('mh-note')?.textContent ?? null;
    const said = 'Met een nieuwe lijst wordt Overzicht je eigen indeling: de app deelt het dan niet meer zelf in. Terug naar automatisch kan altijd.';
    expect([options()[0]!.options, note()]).toEqual([['Bij Huis', '> Een nieuwe lijst op Overzicht', 'Niet meenemen'], said]);
    await choose(0, 'Bij Huis');
    expect(note()).toBeNull();
    await choose(0, 'Een nieuwe lijst op Overzicht');
    expect(note()).toBe(said);
    // a dashboard that somebody arranged stays as it is
    element.boardId = 'd-1';
    await after();
    expect([options()[0]!.options[1], note()]).toEqual(['> Een nieuwe lijst op Buiten', null]);
  });

  test('in English', async () => {
    const { page } = await house();
    const { dialog, options } = await page({ t: createTranslate('en') });
    expect([dialog()!.heading, options()]).toEqual(['Take lists along to your Homey?', [{ label: 'Boodschappen, 2 lines', options: ['Into Huis', '> A new list on Overview', 'Do not take along'] }]]);
  });

  test('not before the hub answered and its dashboards are there; then by itself', async () => {
    const { page } = await house();
    const { element, asked, from } = await page({ layout: null });
    expect(asked()).toBe(false);
    element.layout = withList();
    await after();
    expect(asked()).toBe(true);
    element.from = null;
    await after();
    expect(asked()).toBe(false);
    element.from = { ...from, stores: { ...from.stores, infos: { get: () => null, refresh: () => {}, listen: () => () => {} } } };
    await after();
    expect(asked()).toBe(false);
  });

  test('waits as long as something else asks for attention', async () => {
    const { page } = await house();
    const { element, asked } = await page({ held: true });
    expect(asked()).toBe(false);
    element.held = false;
    await after();
    expect(asked()).toBe(true);
    // the app counts it among what is open: that does not take it away again
    element.held = true;
    await after();
    expect(asked()).toBe(true);
  });

  test('a browser that kept nothing asks nothing: the hub not, and its own database not either', async () => {
    const { page } = await house();
    const gets: string[] = [];
    const empty = memoryDisk();
    const { asked, net } = await page({}, { disk: { ...empty, get: (name) => { gets.push(name); return empty.get(name); } } });
    expect([asked(), net.lists, gets]).toEqual([false, 0, []]);
  });

  test('with no list to add to and no right to arrange nothing is asked, and everything stays', async () => {
    const { page, kept, marker } = await house({ layout: withoutList() });
    const { asked, close } = await page({ mayArrange: false });
    expect([asked(), await kept(), await marker()]).toEqual([false, [STORE], undefined]);
    await close();
    // somebody who may arrange is asked the next time
    expect((await page()).asked()).toBe(true);
  });

  test('begins on the first choice, so that Enter or a space typed elsewhere answers nothing; the arrows choose', async () => {
    const { page, marker } = await house();
    const { asked, choices, options } = await page();
    const radio = () => choices()[0]!.shadowRoot!.querySelector<HTMLElement>('[aria-checked="true"]')!;
    expect(deepActiveElement()).toBe(radio());
    key(radio(), 'Enter');
    key(radio(), ' ');
    await after();
    expect([asked(), await marker()]).toEqual([true, undefined]);
    key(radio(), 'ArrowUp');
    await after();
    expect([options()[0]!.options[0], deepActiveElement()]).toEqual(['> Bij Huis', radio()]);
  });

  test('the focus goes there as well when the choices are drawn after the dialog, as a browser does', async () => {
    const drawn = vi.spyOn(MhRadioList.prototype as unknown as { scheduleUpdate(): void | Promise<unknown> }, 'scheduleUpdate').mockImplementation(async function (this: MhRadioList) {
      await new Promise((done) => { setTimeout(done, 5); });
      (this as unknown as { performUpdate(): void }).performUpdate();
    });
    try {
      const { page } = await house();
      const opener = document.body.appendChild(document.createElement('button'));
      opener.focus();
      const { choices, press } = await page();
      expect(deepActiveElement()).toBe(choices()[0]!.shadowRoot!.querySelector('[aria-checked="true"]'));
      await press('Niet meenemen');
      expect(deepActiveElement()).toBe(opener);
    } finally {
      drawn.mockRestore();
    }
  });

  test('a tap beside it is no answer, as it is asked only once; Escape is that nothing goes along', async () => {
    const { page, kept, marker } = await house();
    const { asked, dialog, close } = await page();
    dialog()!.shadowRoot!.querySelector<HTMLElement>('.scrim')!.click();
    await after();
    expect([asked(), await marker()]).toEqual([true, undefined]);
    key(dialog()!, 'Escape');
    await after();
    expect([asked(), await kept()]).toEqual([false, [STORE]]);
    await close();
    expect((await page()).asked()).toBe(false);
  });

  test('what changes on the dashboards meanwhile changes the choices; when nothing is left to choose it goes, without an answer', async () => {
    const { page, marker } = await house();
    const { element, asked, options, choose } = await page({ mayArrange: false });
    await choose(0, 'Bij Huis');
    element.layout = hubLayout([overview([ownSection('own:s1', [listTile('t-1', ON_HUB, 'Winkel')])])]);
    await after();
    expect(options()[0]!.options).toEqual(['> Bij Winkel', 'Niet meenemen']);
    element.layout = withoutList();
    await after();
    expect([asked(), await marker()]).toEqual([false, undefined]);
  });
});

describe('once', () => {
  test('not taking along keeps everything, and the question does not come back, until the browser was unpaired', async () => {
    const { page, kept, rowsOn } = await house();
    const first = await page();
    await first.press('Niet meenemen');
    expect([first.asked(), await kept(), first.told(), first.edits, rowsOn(ON_HUB)]).toEqual([false, [STORE], [], [], []]);
    await first.close();
    const second = await page();
    expect(second.asked()).toBe(false);
    await second.client.forget();
    await second.close();
    expect(await kept()).toEqual([STORE]);
    const third = await page();
    expect(third.asked()).toBe(true);
    await third.choose(0, 'Bij Huis');
    await third.press('Meenemen');
    expect(rowsOn(ON_HUB)).toEqual(['Kaas', '(Rijst)']);
    await third.close();
    expect((await page()).asked()).toBe(false);
  });

  test('also when everything was left at not taking along', async () => {
    const { page, kept } = await house();
    const { choose, press, asked, told, close } = await page();
    await choose(0, 'Niet meenemen');
    await press('Meenemen');
    expect([asked(), await kept(), told()]).toEqual([false, [STORE], []]);
    await close();
    expect((await page()).asked()).toBe(false);
  });

  test('two pages of one browser: the answer in the other one counts', async () => {
    const { page, rowsOn, kept } = await house();
    const [one, other] = [await page(), await page()];
    expect([one.asked(), other.asked()]).toEqual([true, true]);
    await one.press('Niet meenemen');
    await other.press('Meenemen');
    expect([other.asked(), other.edits, rowsOn(ON_HUB), await kept()]).toEqual([false, [], [], [STORE]]);
  });

  test('also when both are answered at the very same moment', async () => {
    const { page, rowsOn, kept, disk } = await house({ layout: hubLayout([overview([ownSection('own:s1', [listTile('t-1', ON_HUB, 'Huis'), listTile('t-2', OTHER_STORE, 'Klussen')])])]) });
    // both look whether there was an answer before either of them notes one
    const slow = { ...disk, get: async (name: string) => { const found = await disk.get(name); await new Promise((done) => { setTimeout(done, 50); }); return found; } };
    const [one, other] = [await page({}, { disk: slow }), await page({}, { disk: slow })];
    await after();
    await one.choose(0, 'Bij Huis');
    await other.choose(0, 'Bij Klussen');
    const press = (element: MhTakeLists) => [...element.shadowRoot!.querySelectorAll('mh-button')].at(-1)!.shadowRoot!.querySelector('button')!.click();
    press(one.element);
    press(other.element);
    await after(1000);
    expect([rowsOn(ON_HUB), rowsOn(OTHER_STORE), await kept()]).toEqual([['Kaas', '(Rijst)'], [], []]);
  });
});

test('off the page it stops, and back on it it begins again', async () => {
  const { page } = await house();
  const { element, asked } = await page();
  element.remove();
  expect(asked()).toBe(false);
  document.body.append(element);
  await after();
  expect(asked()).toBe(true);
});

test('taken off the page while the browser still reads what it kept, it asks nothing', async () => {
  const { page, disk } = await house();
  const { element, asked, net } = await page({}, { disk: { ...disk, get: async (name) => { await new Promise((done) => { setTimeout(done, 500); }); return disk.get(name); } } });
  element.remove();
  await after(1000);
  expect([asked(), net.lists]).toEqual([false, 0]);
  document.body.append(element);
  await after(1000);
  expect([asked(), net.lists]).toEqual([true, 1]);
});

describe('taking along', () => {
  test('to a list that is there: below its lines, each with its own mark, and the words of both; then the old one goes', async () => {
    const { page, rowsOn, wordsOn, kept, marker, stores, elsewhere } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c'), line('brood', 'Brood', 'x', true), words('Melk', 'Brood')] } });
    const { choose, press, asked, told, edits } = await page();
    await choose(0, 'Bij Huis');
    await press('Meenemen');
    expect([asked(), rowsOn(ON_HUB), wordsOn(ON_HUB)]).toEqual([false, ['Melk', '(Brood)', 'Kaas', '(Rijst)'], ['Melk', 'Brood', 'Kaas', 'Rijst', 'Thee']]);
    const answer = stores.read({ id: ON_HUB, widget: 'list' }, elsewhere);
    expect('entries' in answer && Object.keys(answer.entries).filter((name) => name !== 'words').sort()).toEqual(['brood', 'kaas', 'melk', 'rijst'].map(rowKey));
    expect([edits, told(), await kept(), await marker()]).toEqual([[], ['De lijst staat op je Homey.'], [], { version: 1, takes: {} }]);
  });

  test('to a new one: a tile in the last section of the dashboard that is open, with its name; the lines go when the hub knows of it', async () => {
    const layout = hubLayout([overview([heroSection(), ownSection('own:s1', [listTile('t-1', ON_HUB, 'Huis')]), ownSection('own:s4'), ownSection('own:folded', [], { folded: true }), ownSection('own:sometimes', [], { show: [{}] as never }), heroSection('hero:2')])]);
    const { page, rowsOn, kept, hub } = await house({ layout });
    const { press, told, layout: now, client } = await page({}, { layoutMs: 4000 });
    await press('Meenemen');
    const [id] = tileIds(now(), OVERVIEW_ID, 'own:s4');
    const tile = now().dashboards[0]!.sections![2]!.tiles[0]!;
    const store = placedStores(now()).at(-1)!.id;
    expect(tile).toEqual({ id, spec: { kind: 'widget', id, size: 'wide', widget: 'list', settings: { title: 'Boodschappen', store } }, size: 'wide', label: null, icon: null, source: 'device' });
    expect([store.length, store === STORE]).toEqual([32, false]);
    // on this page they stand there already
    expect([client.open('list', store).get().entries.size, rowsOn(store), told(), await kept()]).toEqual([3, ['none'], [], [STORE]]);
    await after(60_000);
    expect(hub.layout).toEqual(now());
    expect([rowsOn(store), told(), await kept()]).toEqual([['Kaas', '(Rijst)'], ['De lijst staat op je Homey.'], []]);
  });

  test('without a section that everybody sees whole there comes one for lists', async () => {
    const { page } = await house({ layout: hubLayout([overview([heroSection()])]) });
    const { press, layout } = await page();
    await press('Meenemen');
    expect(layout().dashboards[0]!.sections!.at(-1)).toMatchObject({ kind: 'own', column: 'right', name: 'Lijstjes', icon: 'checklist', tiles: [{ spec: { widget: 'list' } }] });
  });

  test('every list goes its own way, two to the same one below each other, and two new ones at once', async () => {
    const THIRD = '3'.repeat(32);
    const FOURTH = '4'.repeat(32);
    const { page, rowsOn, kept } = await house({ kept: {
      [THIRD]: { name: 'Een', ops: [line('a', 'Een', 'm')] }, [FOURTH]: { name: 'Twee', ops: [line('b', 'Twee', 'c')] },
      [STORE]: { name: 'Drie', ops: [line('c', 'Drie', 'm')] }, [OTHER_STORE]: { name: '', ops: [line('d', 'Vier', 'm')] },
    } });
    const { choose, press, options, layout, edits, told } = await page();
    expect(options().map(({ label }) => label).sort()).toEqual(['Drie, 1 regel', 'Een, 1 regel', 'Lijstje, 1 regel', 'Twee, 1 regel']);
    const at = (label: string): number => options().findIndex((each) => each.label.startsWith(label));
    await choose(at('Een'), 'Bij Huis');
    await choose(at('Twee'), 'Bij Huis');
    await press('Meenemen');
    expect(rowsOn(ON_HUB)).toEqual(['Een', 'Twee']);
    const fresh = placedStores(layout()).filter(({ id }) => id !== ON_HUB);
    expect([edits.length, fresh.map(({ title }) => title).sort(), fresh.flatMap(({ id }) => rowsOn(id)).sort()]).toEqual([1, ['', 'Drie'], ['Drie', 'Vier']]);
    expect([told(), await kept()]).toEqual([['De lijst staat op je Homey.'], []]);
  });

  test('a list that the hub took over with the dashboards of this device goes into itself', async () => {
    const { page, rowsOn, kept } = await house({ layout: hubLayout([overview([ownSection('own:s1', [listTile('t-0', ON_HUB, 'Boodschappen'), listTile('t-1', STORE, 'Boodschappen')])])]) });
    const { press } = await page();
    await press('Meenemen');
    expect([rowsOn(STORE), rowsOn(ON_HUB), await kept()]).toEqual([['Kaas', '(Rijst)'], [], []]);
  });
});

describe('when it does not go at once', () => {
  const long = { [STORE]: { name: 'Boodschappen', ops: [...many(120), words('Thee')] } };
  const ordered = (start: string[] = []): string[] => [...start, ...many(120).map((op) => ('set' in op ? (op.value as { text: string }).text : ''))];

  test('what is larger than one request goes in pieces, and the old one goes after the last of them', async () => {
    const { page, rowsOn, kept } = await house({ kept: long, hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const { choose, press, net, told } = await page();
    net.most = 4 * 1024;
    net.ms = 200;
    await choose(0, 'Bij Huis');
    await press('Meenemen');
    await after(500);
    expect([rowsOn(ON_HUB).length > 1, rowsOn(ON_HUB).length < 121, await kept(), told()]).toEqual([true, true, [STORE], []]);
    await after(5000);
    expect([rowsOn(ON_HUB), await kept(), told()]).toEqual([ordered(['Melk']), [], ['De lijst staat op je Homey.']]);
    expect(net.writes.length).toBeGreaterThan(2);
  });

  test.each(['before', 'after'] as const)('the connection goes halfway (%s the hub took it), the page closes and somebody else goes on: nothing is lost, and nothing is there twice', async (lose) => {
    const { page, rowsOn, kept, stores, elsewhere, marker } = await house({ kept: long, hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page();
    first.net.most = 2 * 1024;
    first.net.ms = 200;
    await first.choose(0, 'Bij Huis');
    await first.press('Meenemen');
    await after(500);
    first.net.lose = lose;
    await after(300);
    first.connect(false);
    await after(500);
    const arrived = rowsOn(ON_HUB).length - 1;
    expect([arrived > 0, arrived < 120]).toEqual([true, true]);
    await first.close();
    expect([await kept(), Object.keys((await marker() as { takes: object }).takes)]).toEqual([[STORE], [STORE]]);
    // one that arrived is taken off, and another ticked off
    stores.write({ id: ON_HUB, widget: 'list' }, [{ remove: rowKey('regel0') }, line('regel1', 'Regel 1 klaar', '01', true)], elsewhere);

    const second = await page();
    second.net.most = 4 * 1024;
    expect(second.asked()).toBe(false);
    await after(60_000);
    const all = ordered();
    expect(rowsOn(ON_HUB)).toEqual(['(Regel 1 klaar)', 'Melk', ...all.slice(2)]);
    expect([await kept(), second.told(), await marker()]).toEqual([[], ['De lijst staat op je Homey.'], { version: 1, takes: {} }]);
  });

  test.each(['before', 'after'] as const)('at whatever moment the connection goes (%s the hub took it), and whether the page stays or closes: every line arrives, once', async (lose) => {
    for (let cut = 50; cut < 1700; cut += 150) {
      for (const closes of [false, true]) {
        document.body.replaceChildren();
        const { page, rowsOn, wordsOn, kept, marker } = await house({ kept: long, hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
        const first = await page();
        Object.assign(first.net, { most: 2 * 1024, ms: 200 });
        await first.choose(0, 'Bij Huis');
        await first.press('Meenemen');
        await after(cut);
        first.net.lose = lose;
        await after(250);
        first.connect(false);
        await after(20_000);
        if (closes) await first.close();
        else {
          first.net.lose = null;
          first.connect(true);
        }
        const last = closes ? await page() : first;
        await after(120_000);
        expect([cut, closes, rowsOn(ON_HUB)]).toEqual([cut, closes, ordered(['Melk'])]);
        expect([wordsOn(ON_HUB), await kept(), [...new Set([first, last])].flatMap(({ told }) => told()), await marker()]).toEqual([expect.arrayContaining(['Melk', 'Thee']), [], ['De lijst staat op je Homey.'], { version: 1, takes: {} }]);
        await last.close();
      }
    }
  }, 60_000);

  test('a page that closed before anything went, goes on with it the next time', async () => {
    const { page, rowsOn, kept } = await house();
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    expect([first.asked(), rowsOn(ON_HUB), await kept(), first.told()]).toEqual([false, [], [STORE], []]);
    await first.close();
    const second = await page();
    await after(10_000);
    expect([second.asked(), rowsOn(ON_HUB), await kept()]).toEqual([false, ['Kaas', '(Rijst)'], []]);
  });

  test('without the disk of the browser a page that closed asks again, and what went already is not there twice', async () => {
    const { page, rowsOn, disk } = await house();
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.net.most = 60;
    first.net.ms = 200;
    await first.press('Meenemen');
    await after(150);
    await first.close();
    expect(rowsOn(ON_HUB).length).toBeLessThan(2);
    for (const what of ['asked:', 'wait:', 'seen:']) await disk.remove(what);
    const second = await page();
    expect(second.asked()).toBe(true);
    await second.choose(0, 'Bij Huis');
    await second.press('Meenemen');
    expect(rowsOn(ON_HUB)).toEqual(['Kaas', '(Rijst)']);
  });

  test('somebody who takes a line off again on this page before it arrived is not given it back', async () => {
    const { page, rowsOn, kept } = await house();
    const { choose, press, connect, client } = await page();
    await choose(0, 'Bij Huis');
    connect(false);
    await press('Meenemen');
    void client.open('list', ON_HUB).change([{ remove: rowKey('kaas') }]);
    await after();
    connect(true);
    await after(10_000);
    expect([rowsOn(ON_HUB), await kept()]).toEqual([['(Rijst)'], []]);
  });

  test('words that changed elsewhere meanwhile go once more, with those', async () => {
    const { page, wordsOn, stores, elsewhere } = await house({ hub: { [ON_HUB]: [words('Melk')] } });
    const { choose, press, connect } = await page();
    await choose(0, 'Bij Huis');
    connect(false);
    await press('Meenemen');
    stores.write({ id: ON_HUB, widget: 'list' }, [words('Brood', 'Melk')], elsewhere);
    connect(true);
    await after(10_000);
    expect(wordsOn(ON_HUB)).toEqual(expect.arrayContaining(['Brood', 'Melk', 'Kaas', 'Rijst', 'Thee']));
  });
});

describe('what the hub took and does not have on its disk yet', () => {
  const [NEW, THERE] = ['Een nieuwe lijst op Overzicht', 'Bij Huis'];
  const done = 'De lijst staat op je Homey.';
  const long = { [STORE]: { name: 'Boodschappen', ops: many(80) } };
  const full = 'Te weinig ruimte op je Homey · 80 wachten';

  test.each([
    [NEW, 'stays', 'closed'], [NEW, 'closes', 'closed'], [NEW, 'stays', 'cut off'], [THERE, 'stays', 'closed'], [THERE, 'closes', 'closed'], [THERE, 'closes', 'cut off'],
  ] as const)('stays here too when it cannot be written, and goes once more when the hub lost it: %s, the page %s, the hub was %s', async (into, page2, how) => {
    const { hub, page, kept, rowsOn, restart } = await house({ kept: long, hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page();
    hub.full = true;
    await first.choose(0, into);
    await first.press('Meenemen');
    await after(5000);
    const target = into === THERE ? ON_HUB : placedStores(first.layout()).at(-1)!.id;
    const before = into === THERE ? 1 : 0;
    expect([rowsOn(target).length, first.told(), await kept()]).toEqual([before + 80, [full], [STORE]]);

    if (page2 === 'closes') await first.close();
    else first.connect(false);
    await restart(how);
    expect(rowsOn(target).length).toBe(before);
    hub.full = false;
    if (page2 === 'stays') first.connect(true);
    const last = page2 === 'closes' ? await page() : first;
    await after(120_000);
    expect([rowsOn(target).length, last.told().at(-1), last.asked(), await kept()]).toEqual([before + 80, done, false, []]);
    // and now it is there after a start as well
    last.connect(false);
    await restart('cut off');
    expect(rowsOn(target).length).toBe(before + 80);
  });

  test('is told as soon as it is written, and not before', async () => {
    const { hub, page, kept, rowsOn } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const { choose, press, told } = await page();
    hub.writeMs = 4000;
    await choose(0, THERE);
    await press('Meenemen');
    await after(3000);
    expect([rowsOn(ON_HUB), told(), await kept()]).toEqual([['Melk', 'Kaas', '(Rijst)'], [], [STORE]]);
    await after(6000);
    expect([told(), await kept()]).toEqual([[done], []]);
  });

  test('has no room there for a while: it is said once, and the old one goes when there is', async () => {
    const { hub, page, kept, rowsOn } = await house({ kept: long });
    const { press, choose, told, layout } = await page({}, { away: true });
    hub.full = true;
    await choose(0, NEW);
    await press('Meenemen');
    await after(150_000);
    expect([told(), await kept()]).toEqual([[full], [STORE]]);
    hub.full = false;
    await after(120_000);
    expect([told(), await kept(), rowsOn(placedStores(layout()).at(-1)!.id).length]).toEqual([[full, done], [], 80]);
  });

  test.each(['stays', 'closes'] as const)('a line that somebody took off before it was written does not come back, and what came in pieces does when the hub was cut off (the page %s)', async (page2) => {
    const { hub, page, kept, rowsOn, stores, elsewhere, restart } = await house({ kept: long, hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page();
    Object.assign(first.net, { most: 2 * 1024, ms: 200 });
    hub.writeMs = 10_000;
    await first.choose(0, THERE);
    await first.press('Meenemen');
    await after(700);
    const arrived = rowsOn(ON_HUB).length - 1;
    expect([arrived > 0, arrived < 80]).toEqual([true, true]);
    stores.write({ id: ON_HUB, widget: 'list' }, [{ remove: rowKey('regel0') }], elsewhere);
    await after(10_000);
    expect([rowsOn(ON_HUB).length, rowsOn(ON_HUB).some((text) => text.startsWith('Regel 0 ')), await kept()]).toEqual([80, false, [STORE]]);
    if (page2 === 'closes') await first.close();
    else first.connect(false);
    hub.writeMs = 0;
    // cut off before anything of the last pieces was written
    await restart('cut off');
    expect(rowsOn(ON_HUB).length).toBeLessThan(80);
    if (page2 === 'stays') first.connect(true);
    else await page();
    await after(120_000);
    expect([rowsOn(ON_HUB).filter((text) => !text.startsWith('Regel 0 ')).length, await kept()]).toEqual([80, []]);
  });
});

describe('when it cannot be', () => {
  test('more than fits: the question stays, with why, and nothing went; another choice goes', async () => {
    const { page, rowsOn, kept, marker } = await house({ kept: { [STORE]: { name: 'Boodschappen', ops: many(200) } }, hub: { [ON_HUB]: many(150, 'Ander') } });
    const { choose, press, asked, dialog, element, layout } = await page();
    await choose(0, 'Bij Huis');
    await press('Meenemen');
    const why = () => dialog()!.querySelector('[role="alert"]')?.textContent!.trim() ?? null;
    expect([asked(), why(), rowsOn(ON_HUB).length, await kept(), await marker()]).toEqual([true, 'De lijst is vol. Wis wat afgevinkt is.', 150, [STORE], undefined]);
    await choose(0, 'Een nieuwe lijst op Overzicht');
    expect(why()).toBeNull();
    await press('Meenemen');
    expect([element.open, rowsOn(placedStores(layout()).find(({ id }) => id !== ON_HUB)!.id).length, await kept()]).toEqual([false, 200, []]);
  });

  test('a dashboard with no place for one more: the question stays, with why', async () => {
    const full = hubLayout([overview([ownSection('own:s1', Array.from({ length: 1000 }, (_, n) => tileLayout({ kind: 'widget', id: `t${n}`, size: 'single', widget: 'clock', settings: {} })))])]);
    const { page, marker, kept } = await house({ layout: full });
    const { press, asked, dialog, layout } = await page();
    await press('Meenemen');
    expect([asked(), dialog()!.querySelector('[role="alert"]')!.textContent!.trim(), await marker(), await kept(), layout() === full]).toEqual([true, createTranslate('nl')('edit.full'), undefined, [STORE], true]);
  });

  test('no room in the house for another list: that is said, the list stays here, and it goes the next time when there is', async () => {
    const stores = Array.from({ length: 50 }, (_, n) => (n + 16).toString(16).padStart(32, '0'));
    const layout = hubLayout([overview([ownSection('own:s1', stores.map((id, n) => listTile(`t-${n}`, id, `Lijst ${n}`)))])]);
    const { page, kept, stores: onHub, rowsOn, marker } = await house({ layout, hub: Object.fromEntries(stores.map((id) => [id, [line('a', 'Vol', 'm')]])) });
    const first = await page();
    await first.press('Meenemen');
    await after(5000);
    const fresh = placedStores(first.layout()).find(({ title }) => title === 'Boodschappen')!.id;
    expect([first.told(), await kept(), Object.keys((await marker() as { takes: object }).takes)]).toEqual([['Er is op je Homey geen plek meer voor nog een lijst. Haal er een weg bij Instellingen.'], [STORE], [STORE]]);
    await first.close();

    // nobody waits for it now: it says nothing
    const second = await page();
    await after(5000);
    expect([second.asked(), second.told(), await kept()]).toEqual([false, [], [STORE]]);
    await second.close();
    onHub.manage({ remove: stores[0]! });
    await after(8 * 86_400_000);
    const third = await page();
    await after(5000);
    expect([rowsOn(fresh), third.told(), await kept()]).toEqual([['Kaas', '(Rijst)'], ['De lijst staat op je Homey.'], []]);
  });

  // without a connection for a moment, or while the hub is asked
  test.each([true, false])('a list that is taken away while the lines are on their way: that is said, and they stay here until it is back (the connection goes: %s)', async (goes) => {
    const { page, kept, stores, rowsOn } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const { choose, press, connect, told, net } = await page();
    await choose(0, 'Bij Huis');
    if (goes) connect(false);
    net.ms = 500;
    await press('Meenemen');
    stores.manage({ remove: ON_HUB });
    if (goes) connect(true);
    await after(10_000);
    expect([told(), await kept()]).toEqual([['Deze lijst is weggehaald. Zet hem terug bij Instellingen.'], [STORE]]);
    stores.manage({ restore: ON_HUB });
    await after(60_000);
    expect([rowsOn(ON_HUB), told().slice(1), await kept()]).toEqual([['Melk', 'Kaas', '(Rijst)'], ['De lijst staat op je Homey.'], []]);
  });

  test('a later page that hears that the list was taken away says so, once', async () => {
    const { page, kept, stores } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    await first.close();
    stores.manage({ remove: ON_HUB });
    const said: string[][] = [first.told()];
    for (let n = 0; n < 2; n += 1) {
      const next = await page();
      await after(10_000);
      said.push([...next.told()]);
      expect([next.asked(), await kept()]).toEqual([false, [STORE]]);
      await next.close();
    }
    expect(said).toEqual([[], ['Deze lijst is weggehaald. Zet hem terug bij Instellingen.'], []]);
  });

  test('and so does one that hears that the list is only to be read away from home; who heard it on the page before is not told again', async () => {
    const { page, kept, stores } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page({}, { away: true });
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    await first.close();
    stores.manage({ away: ON_HUB, widget: 'list', on: false });
    const said: string[][] = [first.told()];
    for (let n = 0; n < 2; n += 1) {
      const next = await page({}, { away: true });
      await after(10_000);
      said.push([...next.told()]);
      expect([next.asked(), await kept()]).toEqual([false, [STORE]]);
      await next.close();
    }
    expect(said).toEqual([[], [createTranslate('nl')('list.refused')], []]);
  });

  // whether they were on their way already, or waited until there was a connection
  test.each([['missing', 0], ['missing', 10_000], ['unreadable', 0], ['unreadable', 10_000]] as const)('what the hub cannot read any more by then takes nothing, and that is said: %s, %i ms without a connection', async (error, ms) => {
    const { page, kept, stores } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const { choose, press, connect, told, asked } = await page();
    await choose(0, 'Bij Huis');
    connect(false);
    await after(ms);
    await press('Meenemen');
    for (const spy of [vi.spyOn(stores, 'read'), vi.spyOn(stores, 'write')]) spy.mockImplementation(({ id }) => ({ id, error }));
    connect(true);
    await after(120_000);
    expect([told(), asked(), await kept()]).toEqual([[createTranslate('nl')(`list.${error}`)], false, [STORE]]);
  });

  test('unpaired halfway: it stops, and what this browser kept is still whole', async () => {
    const { page, kept, marker, disk } = await house({ kept: { [STORE]: { name: 'Boodschappen', ops: many(120) } } });
    const { element, choose, press, client, net } = await page();
    net.most = 4 * 1024;
    net.ms = 200;
    await choose(0, 'Bij Huis');
    await press('Meenemen');
    await after(500);
    element.from = null;
    await client.forget();
    await after(5000);
    expect([await kept(), await marker(), Object.keys((await keptStores(disk, HUB, Date.now()))[0]!.doc.entries).length]).toEqual([[STORE], undefined, 120]);
  });
});

describe('where they would go is on no dashboard any more, and so nothing can arrive there: it is asked again', () => {
  const done = 'De lijst staat op je Homey.';
  const more = (layout: HubLayout, ...tiles: ReturnType<typeof listTile>[]): HubLayout => ({
    ...layout, dashboards: layout.dashboards.map((each) => (each.id === 'd-1' ? { ...each, sections: [ownSection('own:s2', tiles)] } : each)),
  });

  test('a new list whose tile did not make it, as somebody else changed the dashboards first', async () => {
    const { page, kept, rowsOn, marker } = await house();
    const { press, asked, options, told, net, layout } = await page({}, { refuses: true });
    await press('Meenemen');
    expect([asked(), options(), told(), await kept()]).toEqual([true, [{ label: 'Boodschappen, 2 regels', options: ['Bij Huis', '> Een nieuwe lijst op Overzicht', 'Niet meenemen'] }], [], [STORE]]);
    net.refuses = false;
    await press('Meenemen');
    await after(10_000);
    expect([asked(), rowsOn(placedStores(layout()).at(-1)!.id), told(), await kept(), await marker()]).toEqual([false, ['Kaas', '(Rijst)'], [done], [], { version: 1, takes: {} }]);
  });

  test('also on the next page, when this one closed before it knew', async () => {
    const { page, kept, rowsOn } = await house();
    const first = await page({}, { refuses: true, layoutMs: 5000 });
    await first.press('Meenemen');
    expect(first.asked()).toBe(false);
    await first.close();
    const second = await page();
    expect([second.asked(), await kept()]).toEqual([true, [STORE]]);
    // it stays asked until there is an answer
    await second.close();
    const third = await page();
    await third.press('Niet meenemen');
    expect([third.asked(), await kept(), rowsOn(ON_HUB)]).toEqual([false, [STORE], []]);
    await third.close();
    expect((await page()).asked()).toBe(false);
  });

  test('as long as the page still shows the dashboards from before the new list, nothing is wrong', async () => {
    const { page, rowsOn } = await house();
    const { element, press, asked, layout, told } = await page({}, { drawMs: 500 });
    await press('Meenemen');
    element.layout = structuredClone(element.layout);
    await after();
    expect(asked()).toBe(false);
    await after(10_000);
    expect([asked(), rowsOn(placedStores(layout()).at(-1)!.id), told()]).toEqual([false, ['Kaas', '(Rijst)'], [done]]);
  });

  test.each([true, false])('at whatever moment the page with a new list closes, the next one brings the lines or asks again: each is there once in the end (the tile makes it: %s)', async (makes) => {
    for (const cut of [0, 50, 200, 350, 1000, 3000]) {
      document.body.replaceChildren();
      const { page, kept, rowsOn, hub } = await house();
      const first = await page({}, { refuses: !makes, layoutMs: 300 });
      first.net.ms = 200;
      await first.press('Meenemen');
      await after(cut);
      await first.close();
      const second = await page();
      await after(120_000);
      if (second.asked()) await second.press('Meenemen');
      await after(120_000);
      expect([cut, second.asked(), await kept(), placedStores(hub.layout).flatMap(({ id }) => rowsOn(id))]).toEqual([cut, false, [], ['Kaas', '(Rijst)']]);
      await second.close();
    }
  });

  test('a list that was taken off the dashboards: the lines go where it is said now, and not there as well when it is back', async () => {
    const { page, kept, rowsOn, arrange, hub } = await house({ hub: { [ON_HUB]: [line('melk', 'Melk', 'c')] } });
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    await first.close();
    const before = hub.layout;
    arrange(more(withoutList(), listTile('t-9', OTHER_STORE, 'Klussen')));
    const second = await page();
    expect([second.asked(), second.told(), second.options()[0]!.options]).toEqual([true, [], ['Bij Klussen', '> Een nieuwe lijst op Overzicht', 'Niet meenemen']]);
    await second.choose(0, 'Bij Klussen');
    await second.press('Meenemen');
    await after(10_000);
    expect([rowsOn(OTHER_STORE), second.told(), await kept()]).toEqual([['Kaas', '(Rijst)'], [done], []]);
    arrange(more(before, listTile('t-9', OTHER_STORE, 'Klussen')));
    second.shows(hub.layout);
    await after(120_000);
    expect([rowsOn(ON_HUB), rowsOn(OTHER_STORE), second.asked()]).toEqual([['Melk'], ['Kaas', '(Rijst)'], false]);
  });

  test('on the page itself as well, also halfway; what was on that list before stays there', async () => {
    const lines = many(120);
    const { page, kept, rowsOn, arrange, hub } = await house({
      layout: more(hubLayout([overview([ownSection('own:s1', [listTile('t-1', STORE, 'Boodschappen')])]), board('d-1', [], { name: 'Buiten' })]), listTile('t-9', OTHER_STORE, 'Klussen')),
      kept: { [STORE]: { name: 'Boodschappen', ops: lines } }, hub: { [STORE]: lines.slice(0, 1) },
    });
    const { choose, press, net, asked, told, shows } = await page();
    Object.assign(net, { most: 2 * 1024, ms: 200 });
    await choose(0, 'Bij Boodschappen');
    await press('Meenemen');
    await after(500);
    const before = hub.layout;
    arrange({ ...before, dashboards: before.dashboards.slice(1) });
    shows(hub.layout);
    await after(1000);
    expect([asked(), told(), await kept()]).toEqual([true, [], [STORE]]);
    await choose(0, 'Bij Klussen');
    await press('Meenemen');
    await after(60_000);
    expect([rowsOn(OTHER_STORE).length, told(), await kept()]).toEqual([120, [done], []]);
    arrange(before);
    shows(before);
    await after(120_000);
    expect(rowsOn(STORE)[0]).toMatch(/^Regel 0 /);
    expect(rowsOn(STORE).length).toBeLessThan(120);
  });

  test('only about what would go there: what goes elsewhere goes on, and what was left here is not asked about', async () => {
    const THIRD = '3'.repeat(32);
    const { page, kept, rowsOn, arrange } = await house({
      layout: more(withList(), listTile('t-9', OTHER_STORE, 'Klussen')),
      kept: { [STORE]: { name: 'Een', ops: [line('a', 'Een', 'm')] }, [OTHER_STORE]: { name: 'Klussen', ops: [line('b', 'Twee', 'm')] }, [THIRD]: { name: 'Drie', ops: [line('c', 'Drie', 'm')] } },
    });
    const first = await page();
    const at = (label: string): number => first.options().findIndex((each) => each.label.startsWith(label));
    await first.choose(at('Een'), 'Bij Huis');
    await first.choose(at('Drie'), 'Niet meenemen');
    first.connect(false);
    await first.press('Meenemen');
    await first.close();
    arrange(more(withoutList(), listTile('t-9', OTHER_STORE, 'Klussen')));
    const second = await page();
    await after(5000);
    expect([second.options().map(({ label }) => label), rowsOn(OTHER_STORE), (await kept()).sort(), second.told()]).toEqual([['Een, 1 regel'], ['Twee'], [STORE, THIRD].sort(), [done]]);
  });

  test('with nowhere to go and no right to arrange nothing is asked; somebody who may is, the next time', async () => {
    const { page, kept, arrange } = await house();
    const first = await page({ mayArrange: false });
    first.connect(false);
    await first.press('Meenemen');
    arrange(withoutList());
    first.shows(withoutList());
    await after();
    expect([first.asked(), first.told(), await kept()]).toEqual([false, [], [STORE]]);
    await first.close();
    const second = await page({ mayArrange: false });
    expect(second.asked()).toBe(false);
    await second.close();
    expect((await page()).asked()).toBe(true);
  });

  test('two tabs that both had it on its way: once there was an answer in one, the other does not ask when it hears of it', async () => {
    const { page, kept, marker } = await house();
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    const other = await page({}, { online: false });
    first.shows(withoutList());
    await after();
    await first.press('Niet meenemen');
    other.shows(withoutList());
    await after();
    expect([first.asked(), other.asked(), await kept(), await marker()]).toEqual([false, false, [STORE], { version: 1, takes: {} }]);
  });

  test('it waits as long as something else asks for attention, and an answer in another tab counts', async () => {
    const { page, arrange } = await house();
    const first = await page();
    await first.choose(0, 'Bij Huis');
    first.connect(false);
    await first.press('Meenemen');
    await first.close();
    arrange(withoutList());
    const [one, other] = [await page({ held: true }), await page()];
    expect([one.asked(), other.asked()]).toEqual([false, true]);
    one.element.held = false;
    await after();
    expect(one.asked()).toBe(true);
    await other.press('Niet meenemen');
    await one.press('Meenemen');
    expect([one.asked(), one.edits]).toEqual([false, []]);
  });
});
