// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WIDGET_GALLERY_CODE_LIMIT } from '../../../src/app/links';
import { createTranslate } from '../../../src/i18n';
import { BUILT_IN } from '../../../src/theme/look';
import { styleOf } from '../../../src/theme/styles';
import type { WidgetContext } from '../../../src/ui/app/context';
import '../../../src/ui/panels/workbench-host';
import type { MhWorkbenchHost, TakeMade, WorkbenchNotice } from '../../../src/ui/panels/workbench-host';
import type { MhWorkbench, WorkDetail } from '../../../src/ui/panels/workbench';
import type { MhWidgetProof, ProofLook } from '../../../src/ui/panels/widget-proof';
import type { MhButton } from '../../../src/ui/parts/button';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { createLocalWidgets } from '../../../src/widgets/library-source';
import type { StoreClient, StoreInfo } from '../../../src/widgets/stores';
import { fromWidgetCode, parseWidgetFile, toWidgetCode, toWidgetFileText, type WidgetFile } from '../../../src/widgets/widget-file';
import { MAX_WIDGETS, type WidgetFrom } from '../../../src/widgets/widget-library';
import { MAX_DRAFTS, openDrafts } from '../../../src/widgets/workbench/drafts';
import { claimWork, fileOf, openWork, setCode, setFile, setPermission, type Work } from '../../../src/widgets/workbench/work';
import { deepAll, renderedText } from '../../helpers/deep';
import { fakeIdb } from '../../helpers/fake-idb';
import { key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';
import { fakeContext } from '../../helpers/ui-context';

// What stands behind the workbench: the piece of work that is open, what is kept of it, what is wrong with it, and every way
// out of it. The page around it is only what is asked of it here.

const form = vi.hoisted(() => ({ ready: true }));
vi.mock('../../../src/app/links', async (original) => {
  const links = await original<typeof import('../../../src/app/links')>();
  return { ...links, get WIDGET_FORM_READY() { return form.ready; } };
});

const nl = createTranslate('nl');
const KEEP = 500;
const REST = 800;

const read = (over: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'card', name: { nl: 'Kaart' }, widgetVersion: '1.2.0', permissions: [], html: '<p>hoi</p>', css: '', js: 'Homey.ready();', ...over });
  if (!parsed.ok) throw new Error(`${parsed.reason} ${parsed.field ?? ''}`);
  return parsed.widget;
};
const keeper = (over: Record<string, unknown> = {}): WidgetFile => read({ permissions: ['storage'], settings: [{ id: 'store', type: 'store', title: 'Opslag' }], ...over });
const kept = (over: Partial<StoreInfo> = {}): StoreInfo => ({ id: 'store-1', widget: 'own:card', name: '', bytes: 4096, changed: null, boards: 1, away: false, ...over });

let disk: ReturnType<typeof fakeIdb>;
let copied: string[];
let opened: string[];
let files: { name: string; text: string }[];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 19, 41, 12) });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  form.ready = true;
  disk = fakeIdb();
  vi.stubGlobal('indexedDB', disk.idb);
  copied = [];
  opened = [];
  files = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } });
  vi.spyOn(window, 'open').mockImplementation((url) => { opened.push(String(url)); return null; });
  const blobs = new Map<string, Blob>();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.set(`blob:${blobs.size}`, blob as Blob); return `blob:${blobs.size - 1}`; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    const name = this.download;
    void blobs.get(this.href)!.text().then((text) => { files.push({ name, text }); });
  });
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page around the workbench: what it has of the house, and what it was asked to do. */
function page(own: { widget: WidgetFile; from: WidgetFrom | null }[] = []) {
  const { ctx } = fakeContext([]);
  const house = {
    own, infos: [] as readonly StoreInfo[] | null, offered: 'yes' as ReturnType<StoreClient['offered']>, safe: false,
    /** What the page was asked to install, and whether that works. */
    asked: [] as Parameters<TakeMade>[0][], works: true,
  };
  const ears = new Set<() => void>();
  const infos: StoreClient['infos'] = { get: () => house.infos, refresh: vi.fn(), listen: (ear) => { ears.add(ear); return () => { ears.delete(ear); }; } };
  const widgets: Partial<WidgetContext> = { boards: () => [], openBoard: () => {}, own: () => house.own.map(({ widget }) => widget), safe: () => house.safe, stores: { infos, offered: () => house.offered } as StoreClient };
  const install: TakeMade = async (asked) => {
    house.asked.push(asked);
    await null;
    if (!house.works) return false;
    house.own = [...house.own.filter(({ widget }) => widget.id !== asked.widget.id), { widget: asked.widget, from: 'house' }];
    return true;
  };
  return {
    house, tell: () => { for (const ear of [...ears]) ear(); }, ears,
    props: { ctx: { ...ctx, t: nl, widgets: widgets as WidgetContext }, from: (id: string) => house.own.find(({ widget }) => widget.id === id)?.from ?? null, look: null, atHome: true, can: ['widgets-2'], install },
  };
}

async function setup(props: Partial<MhWorkbenchHost> = {}, at = page()) {
  const { ask = { new: true }, ...rest } = props;
  const host = await mount<MhWorkbenchHost>('mh-workbench-host', { ...at.props, ...rest });
  const said = { close: record(host, 'close'), notice: record<WorkbenchNotice>(host, 'notice'), takeIn: record<{ code: string }>(host, 'take-in') };
  // as the page does
  host.addEventListener('close', () => { host.ask = null; });
  const root = host.shadowRoot!;
  host.ask = ask;
  await host.updateComplete;
  const settle = async (ms = 0): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) {
      await vi.advanceTimersByTimeAsync(turn === 0 ? ms : 0);
      await host.updateComplete;
    }
  };
  const bench = (): MhWorkbench | null => root.querySelector<MhWorkbench>('mh-workbench');
  const proof = (): MhWidgetProof | null => root.querySelector<MhWidgetProof>('mh-widget-proof');
  const dialog = (): MhDialog | null => root.querySelector<MhDialog>('mh-dialog[open]');
  const say = async (type: string, detail: unknown = null, from: EventTarget = bench()!): Promise<void> => {
    from.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await settle();
  };
  /** Work as it is after a change in the workbench. */
  const change = (work: Work, file = fileOf(work)): Promise<void> => say('work', { work, file } satisfies WorkDetail);
  const press = async (text: string, within: Element = bench()!): Promise<void> => {
    const button = deepAll(within, 'mh-button, button').find((one) => renderedText(one).trim() === text);
    if (!button) throw new Error(`no button says ${text}`);
    button.click();
    await settle();
  };
  const begin = async (id = 'empty'): Promise<Work> => {
    await say('begin', { starter: bench()!.starters.find((one) => one.id === id)! });
    return bench()!.work!;
  };
  return { ...at, host, said, root, settle, bench, proof, dialog, say, change, press, begin };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** The workbench with what this device keeps read. */
async function open(props: Partial<MhWorkbenchHost> = {}, at = page()): Promise<Setup> {
  const made = await setup(props, at);
  await made.settle();
  return made;
}
/** One widget of the house, to go on with. */
const openOne = (widget: WidgetFile, from: WidgetFrom | null, props: Partial<MhWorkbenchHost> = {}): Promise<Setup> => open({ ask: { id: widget.id }, ...props }, page([{ widget, from }]));

const drafts = async (): Promise<{ key: string; js: string }[]> => {
  const list = (await openDrafts()).list();
  await vi.advanceTimersByTimeAsync(0);
  return (await list).map(({ key: at, raw }) => ({ key: at, js: raw.js }));
};
const hide = (state: DocumentVisibilityState): void => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
};

describe('opening', () => {
  test('takes the page and the focus as soon as it is asked for, and gives both back', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { host, root, bench } = await setup();
    expect(bench()).not.toBeNull();
    await bench()!.updateComplete;
    expect(root.activeElement).toBe(bench());
    expect(bench()!.starters.map(({ id }) => id)).toEqual(['empty', 'one-device', 'room', 'list', 'full']);
    host.ask = null;
    await host.updateComplete;
    expect(bench()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  test('is nothing at all until it is asked for: the page draws it before that', async () => {
    const { host, root } = await setup({ ask: null });
    expect([root.textContent!.trim(), root.childElementCount]).toEqual(['', 0]);
    expect(disk.state.names()).toEqual([]);
    host.ask = { new: true };
    await host.updateComplete;
    expect(root.querySelector('mh-workbench')).not.toBeNull();
  });

  test('a new widget gets a name that neither the house nor another draft has', async () => {
    const at = page([{ widget: read({ id: 'mijn-widget' }), from: 'house' }]);
    const { begin, change, settle } = await open({}, at);
    const first = await begin();
    expect([first.raw['id'], first.from]).toEqual(['mijn-widget-2', 'house']);
    await change(setCode(first, 'js', 'Homey.ready(1);'));
    await settle(KEEP);
    expect((await begin('room')).raw['id']).toBe('mijn-widget-3');
  });

  test('one of the house to go on with has the mark that the house has of it, and what nobody knows is asked', async () => {
    const mine = await openOne(read(), 'house');
    expect(mine.bench()!.work).toMatchObject({ from: 'house', raw: { id: 'card', widgetVersion: '1.2.1' } });
    expect(mine.bench()!.work!.ask).toBeUndefined();
    expect((await openOne(read(), 'other')).bench()!.work).toMatchObject({ from: 'other' });
    expect((await openOne(read(), null)).bench()!.work).toMatchObject({ from: 'other', ask: true });
  });

  test('a code or a file from outside is of somebody else', async () => {
    const { say, bench } = await open();
    await say('open-file', { text: toWidgetCode(read()) });
    expect(bench()!.work).toMatchObject({ from: 'other', raw: { id: 'card', widgetVersion: '1.2.0' } });
  });

  test('to read, there is only the code as it is: no trial, no question, and nothing is kept or goes out', async () => {
    for (const props of [{ ask: { widget: read(), read: true } }, { ask: { id: 'card', read: true } }, { ask: { id: 'card' }, readonly: true }] as const) {
      const { bench, proof, say, change, said, settle, house } = await open(props, page([{ widget: read(), from: null }]));
      expect(bench()!.readonly).toBe(true);
      expect(bench()!.work!.raw['widgetVersion']).toBe('1.2.0');
      expect(bench()!.work!.ask).toBeUndefined();
      expect(proof()).toBeNull();
      await change(setCode(claimWork({ ...bench()!.work!, ask: true }, true), 'js', 'Homey.ready(2);'));
      for (const type of ['install', 'submit', 'save-file']) await say(type);
      await settle(KEEP);
      expect(house.asked).toEqual([]);
      expect([copied, opened, files, said.takeIn]).toEqual([[], [], [], []]);
      expect(await drafts()).toEqual([]);
    }
  });

  test('a widget that the house has no more cannot be read', async () => {
    const { bench, said, settle } = await setup({ ask: { id: 'gone', read: true } });
    await vi.waitFor(() => { if (said.close.length === 0) throw new Error('still open'); });
    await settle();
    expect(bench()).toBeNull();
  });
});

describe('the trial and what is wrong', () => {
  test('the trial gets the widget as it can be read, whose it is, and the house and the look of now', async () => {
    const look: ProofLook = { style: styleOf(BUILT_IN[0]!), seed: '#4c6b4f', mode: 'light', density: 'comfortable' };
    const { bench, proof, change, host } = await openOne(read(), 'house', { look });
    expect(proof()!.slot).toBe('proof');
    expect(proof()!.widget).toMatchObject({ id: 'card', js: 'Homey.ready();' });
    expect([proof()!.from, proof()!.real, proof()!.look, proof()!.language]).toEqual(['house', host.ctx, look, 'nl']);
    const before = proof()!.widget;
    host.requestUpdate();
    await host.updateComplete;
    expect(proof()!.widget).toBe(before);
    await change(setFile(bench()!.work!, '{ "format": '));
    expect(proof()!.widget).toBeNull();
  });

  test('there is no trial while there is only something to begin with', async () => {
    const { proof, begin } = await open();
    expect(proof()).toBeNull();
    await begin();
    expect(proof()).not.toBeNull();
  });

  test('what the trial says is wrong stands with the rest, until it starts anew', async () => {
    const { bench, proof, say, change } = await openOne(read({ js: 'nope();' }), 'house');
    expect(bench()!.problems.map(({ what }) => what)).toEqual([]);
    await say('ready', { ready: false }, proof()!);
    expect(bench()!.problems.map(({ what }) => what)).toEqual(['not-ready']);
    await say('fault', { fault: { kind: 'run', message: 'nope is not defined', line: 1, column: 1 } }, proof()!);
    expect(bench()!.problems.map(({ what }) => what)).toEqual(['run']);
    // a change alone takes nothing back
    await change(setCode(bench()!.work!, 'css', '.a { color: red; }'));
    expect(bench()!.problems.map(({ what }) => what)).toContain('run');
    await say('ready', { ready: null }, proof()!);
    expect(bench()!.problems.map(({ what }) => what)).toEqual(['colour']);
  });

  test('what the trial of one widget said does not stand with another', async () => {
    const { bench, proof, say, begin } = await openOne(read({ js: 'nope();' }), 'house');
    await say('fault', { fault: { kind: 'run', message: 'nope is not defined', line: 1, column: 1 } }, proof()!);
    await begin();
    expect(bench()!.problems.map(({ what }) => what)).not.toContain('run');
  });

  test('the lines of a problem are those of the file as it was typed', async () => {
    const { bench, change } = await openOne(read(), 'house');
    const typed = `\n\n\n${JSON.stringify({ ...bench()!.work!.raw, sizes: 'big' })}`;
    await change(setFile(bench()!.work!, typed), typed);
    expect(bench()!.problems).toMatchObject([{ part: 'file', what: 'field', line: 4 }]);
  });

  test('with own widgets off the workbench opens, and nothing of the widget runs', async () => {
    const at = page([{ widget: read(), from: 'house' }]);
    at.house.safe = true;
    const { bench, root, settle } = await open({ ask: { id: 'card' } }, at);
    await settle(REST);
    expect(bench()!.work).not.toBeNull();
    expect(deepAll(root, 'iframe')).toEqual([]);
    expect(renderedText(root.host)).toContain('Eigen widgets staan uit door #veilig');
  });

  test('nothing the workbench or its trial says to it comes out', async () => {
    const { host, say, proof, begin } = await open();
    const out = (['work', 'begin', 'open-draft', 'remove-draft', 'open-file', 'install', 'save-file', 'submit', 'fault', 'ready'] as const).map((type) => record(host, type));
    const work = await begin();
    await say('work', { work, file: fileOf(work) });
    await say('ready', { ready: null }, proof()!);
    await say('open-draft', { key: 'gone' });
    await say('remove-draft', { key: 'gone' });
    await say('save-file');
    expect(out.flat()).toEqual([]);
  });
});

describe('keeping', () => {
  const typed = (work: Work, n: number): Work => setCode(work, 'js', `Homey.ready(${n});`);

  test('waits half a second after the last change, and what only opened is not kept', async () => {
    const { bench, change, settle } = await openOne(read(), 'house');
    await settle(KEEP * 4);
    expect(await drafts()).toEqual([]);
    await change(typed(bench()!.work!, 1));
    await settle(KEEP - 100);
    await change(typed(bench()!.work!, 2));
    await settle(KEEP - 100);
    expect(await drafts()).toEqual([]);
    await settle(100);
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(2);']);
  });

  test('does it at once when the workbench closes', async () => {
    const { bench, change, said, settle } = await openOne(read(), 'house');
    await change(typed(bench()!.work!, 1));
    bench()!.shadowRoot!.querySelector<MhButton>('mh-button[label="Werkbank sluiten"]')!.click();
    expect(said.close).toHaveLength(1);
    await settle();
    expect(bench()).toBeNull();
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(1);']);
  });

  test('keeps what was typed a moment before the page takes the workbench away', async () => {
    const { host, bench, settle } = await openOne(read(), 'house');
    const last = bench()!;
    const work = typed(last.work!, 3);
    host.ask = null;
    await host.updateComplete;
    // the workbench tells it on its way out
    last.dispatchEvent(new CustomEvent('work', { detail: { work, file: fileOf(work) }, bubbles: true, composed: true }));
    await settle();
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(3);']);
  });

  test('does it at once when the page goes out of sight, also for what is told then', async () => {
    const { bench, change, settle } = await openOne(read(), 'house');
    await change(typed(bench()!.work!, 1));
    hide('hidden');
    await settle();
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(1);']);
    await change(typed(bench()!.work!, 2));
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(2);']);
  });

  test('does it before a trial starts: the widget can hang the page', async () => {
    const { bench, proof, change, say } = await openOne(read(), 'house');
    await change(typed(bench()!.work!, 1));
    await say('ready', { ready: null }, proof()!);
    expect((await drafts()).map(({ js }) => js)).toEqual(['Homey.ready(1);']);
  });

  test('keeps one widget before another takes its place, and goes on with a draft as it was', async () => {
    const { bench, change, begin, say } = await openOne(read(), null);
    const first = typed(bench()!.work!, 1);
    await change(first);
    await begin();
    expect(bench()!.drafts.map(({ key: at }) => at)).toEqual([first.key]);
    await say('open-draft', { key: first.key });
    expect(bench()!.work).toEqual(first);
  });

  test('a draft goes only when a hand takes it away', async () => {
    const { bench, change, begin, say } = await openOne(read(), 'house');
    await change(typed(bench()!.work!, 1));
    const { key: at } = bench()!.work!;
    await begin();
    await say('remove-draft', { key: at });
    expect(bench()!.drafts).toEqual([]);
    expect(await drafts()).toEqual([]);
  });

  test('asks the browser once not to clear it by itself, when there is something to keep', async () => {
    const persist = vi.fn(async () => true);
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist, persisted: async () => false } });
    const { bench, change, settle } = await openOne(read(), 'house');
    expect(persist).not.toHaveBeenCalled();
    for (const n of [1, 2]) {
      await change(typed(bench()!.work!, n));
      await settle(KEEP);
    }
    expect(persist).toHaveBeenCalledTimes(1);
  });

  test('says at the top that it was not kept, and goes on with it while the page is there', async () => {
    const { bench, change, settle, begin, say } = await openOne(read(), 'house');
    disk.state.refuses = 'write';
    const work = typed(bench()!.work!, 1);
    await change(work);
    await settle(KEEP);
    expect([bench()!.kept, bench()!.lasting]).toEqual([false, false]);
    await begin();
    await say('open-draft', { key: work.key });
    expect(bench()!.work).toEqual(work);
    // the page of the next test is this one
    await say('remove-draft', { key: work.key });
  });

  test('keeps it after all when something else was thrown away to make room', async () => {
    const before = await openDrafts();
    for (let n = 0; n < MAX_DRAFTS; n += 1) await before.keep(typed(openWork(read({ id: `card-${n}` }), 'house'), n));
    const { bench, change, settle, say } = await openOne(read(), 'house');
    await change(typed(bench()!.work!, 99));
    await settle(KEEP);
    expect([bench()!.kept, bench()!.lasting]).toEqual([false, true]);
    await say('remove-draft', { key: bench()!.drafts[0]!.key });
    await settle();
    expect(bench()!.kept).toBe(true);
    expect((await drafts()).map(({ js }) => js)).toContain('Homey.ready(99);');
  });

  test('what could not be kept is there for as long as the page is, also after the workbench closed, and until it is thrown away', async () => {
    for (const no of ['database', 'room'] as const) {
      disk = fakeIdb();
      vi.stubGlobal('indexedDB', disk.idb);
      if (no === 'database') disk.state.refuses = 'open';
      else {
        const before = await openDrafts();
        for (let n = 0; n < MAX_DRAFTS; n += 1) await before.keep(typed(openWork(read({ id: `card-${n}` }), 'house'), n));
      }
      // what somebody else made leaves the workbench to be taken in, and that can be refused
      const one = await openOne(read(), 'other');
      const work = typed(one.bench()!.work!, 77);
      await one.change(work);
      await one.press('Installeren in dit huis');
      await one.settle();
      expect(one.bench()).toBeNull();
      one.host.remove();

      const again = await open();
      expect(again.bench()!.drafts[0]).toMatchObject({ key: work.key, from: 'other' });
      await again.say('open-draft', { key: work.key });
      expect(again.bench()!.work).toEqual(work);
      await again.begin();
      await again.say('remove-draft', { key: work.key });
      again.host.remove();
      const last = await open();
      expect(last.bench()!.drafts.map(({ key: at }) => at)).not.toContain(work.key);
      last.host.remove();
    }
  });

  test('says beforehand that this browser keeps nothing', async () => {
    disk.state.refuses = 'open';
    const { bench } = await open();
    expect(bench()!.lasting).toBe(false);
  });
});

describe('into the house', () => {
  test('a new one is made in this house, and gets that mark in the list', async () => {
    const library = createLocalWidgets(window.localStorage, () => 'hub');
    const { begin, press, said, bench } = await open({ install: async ({ widget, made }) => (await library.change([{ add: widget, made }])) === 'ok' });
    const work = await begin();
    await press('Installeren in dit huis');
    expect(library.list().map(({ id }) => id)).toEqual(['mijn-widget']);
    expect(library.from('mijn-widget')).toBe('house');
    expect(said.notice).toEqual([{ text: 'Lege widget staat bij de eigen widgets. Zet hem met de plus op een dashboard.', icon: 'check_circle' }]);
    // the workbench stays, with the same work in it
    expect(bench()!.work).toBe(work);
    expect(said.close).toEqual([]);
    window.localStorage.clear();
  });

  test('one with an error in its file does not come in', async () => {
    const { bench, change, say, said, house } = await openOne(read(), 'house');
    await change(setFile(bench()!.work!, '{ "format": '));
    await say('install');
    expect(house.asked).toEqual([]);
    expect(said.notice).toEqual([{ text: 'Los eerst de fouten in het bestand op.', icon: 'error' }]);
  });

  test('another problem stops nothing', async () => {
    const at = page();
    const { begin, change, press, bench, house } = await open({}, at);
    await change(setCode(await begin(), 'js', "Homey.devices.setCapabilityValue('a', 'onoff', true); Homey.ready();"));
    expect(bench()!.problems.map(({ what }) => what)).toContain('permission');
    await press('Installeren in dit huis');
    expect(house.asked).toHaveLength(1);
  });

  test('one that is there already is replaced after a question, and keeps what it kept when it is of this house', async () => {
    const { press, dialog, house, said, bench, proof } = await openOne(keeper(), 'house');
    house.infos = [kept()];
    const running = proof();
    await press('Installeren in dit huis');
    expect(house.asked).toEqual([]);
    expect(dialog()!.heading).toBe('Kaart vervangen?');
    expect(dialog()!.textContent).toContain('Dit huis heeft deze widget al. Hij wordt vervangen door deze versie, ook waar hij al staat.');
    expect(dialog()!.querySelector('mh-radio-list')).toBeNull();
    await press('Vervangen', dialog()!);
    expect(dialog()).toBeNull();
    expect(house.asked).toEqual([{ widget: expect.objectContaining({ id: 'card', widgetVersion: '1.2.1' }) as WidgetFile, made: true }]);
    expect(said.notice).toEqual([{ text: 'Kaart is bijgewerkt, ook waar hij al staat.', icon: 'check_circle' }]);
    expect(bench()).not.toBeNull();
    expect(proof()).toBe(running);
  });

  test('is not replaced without a yes', async () => {
    const { press, dialog, house, root, settle } = await openOne(read(), 'house');
    await press('Installeren in dit huis');
    await press('Annuleren', dialog()!);
    expect(dialog()).toBeNull();
    await press('Installeren in dit huis');
    key(dialog()!, 'Escape');
    await settle();
    expect(dialog()).toBeNull();
    expect(root.querySelector('mh-workbench')).not.toBeNull();
    expect(house.asked).toEqual([]);
  });

  test('the question has the focus, so that Escape answers that and closes nothing else', async () => {
    const { press, dialog, bench, settle, said, root } = await openOne(read(), 'house');
    // it is there before it opens: a browser gives the focus only to a button that was drawn
    const ready = root.querySelector('mh-dialog');
    const button = [...deepAll(bench()!, 'mh-button')].find((one) => renderedText(one).includes('Installeren in dit huis'))!;
    button.focus();
    await press('Installeren in dit huis');
    expect(dialog()).toBe(ready);
    const active = deepActiveElement()!;
    // the button itself: a browser gives the focus to nothing around it
    expect([active.localName, (active.getRootNode() as ShadowRoot).host.textContent]).toEqual(['button', 'Annuleren']);
    key(active, 'Escape');
    await settle();
    expect(dialog()).toBeNull();
    expect([bench() === null, said.close]).toEqual([false, []]);
    expect(renderedText(deepActiveElement()!)).toContain('Installeren in dit huis');
  });

  test('one that takes the place of a widget of somebody else asks whether it may read what that kept', async () => {
    for (const [chosen, label] of [['keep', 'Opslag houden'], ['new', 'Nieuwe opslag beginnen']] as const) {
      const at = page([{ widget: keeper(), from: 'other' }]);
      at.house.infos = [kept()];
      const { say, begin, change, press, dialog, house } = await open({}, at);
      const work = await begin();
      await change(setFile(work, fileOf({ ...work, raw: { ...work.raw, ...keeper() } as Work['raw'] })));
      await press('Installeren in dit huis');
      expect(dialog()!.querySelector('mh-radio-list')!.label).toBe('Deze versie kan bij de opslag van Kaart (4 kB)');
      // it is another widget than the one that kept it
      expect(dialog()!.querySelector('mh-radio-list')!.value).toBe('new');
      await say('change', { value: chosen }, dialog()!.querySelector('mh-radio-list')!);
      expect(renderedText(dialog()!.querySelector('mh-radio-list')!)).toContain(label);
      await press('Vervangen', dialog()!);
      expect(house.asked).toMatchObject([{ stores: chosen, made: true, widget: { id: 'card' } }]);
    }
  });

  test('of one that nobody knew the maker of the storage is kept, unless somebody says otherwise', async () => {
    const at = page([{ widget: keeper(), from: null }]);
    at.house.infos = [kept(), kept({ id: 'store-2', closed: true })];
    const { bench, change, press, dialog, house } = await open({ ask: { id: 'card' } }, at);
    await change(claimWork(bench()!.work!, true));
    await press('Installeren in dit huis');
    expect(dialog()!.querySelector('mh-radio-list')!.value).toBe('keep');
    await press('Vervangen', dialog()!);
    expect(house.asked).toMatchObject([{ stores: 'keep' }]);
  });

  test('a new one asks it too of what an earlier widget with its name left', async () => {
    const at = page();
    at.house.infos = [kept({ widget: 'own:mijn-widget' })];
    const { begin, change, press, dialog, house, said } = await open({}, at);
    await change(setPermission(await begin(), 'storage', true));
    await press('Installeren in dit huis');
    expect(dialog()!.heading).toBe('Lege widget toevoegen');
    expect(dialog()!.querySelector('mh-radio-list')!.label).toContain('Er is nog een opslag van een eerdere widget');
    expect(renderedText(dialog()!)).not.toContain('Dit huis heeft deze widget al');
    await press('Toevoegen', dialog()!);
    expect(house.asked).toMatchObject([{ stores: 'new', made: true }]);
    expect(said.notice[0]!.text).toContain('Zet hem met de plus op een dashboard');
  });

  test('the answer waits until the hub said what is kept there', async () => {
    const at = page([{ widget: keeper(), from: null }]);
    at.house.infos = null;
    const { bench, change, press, dialog, house, tell, settle } = await open({ ask: { id: 'card' } }, at);
    await change(claimWork(bench()!.work!, true));
    await press('Installeren in dit huis');
    expect(renderedText(dialog()!)).toContain('Even geduld');
    const yes = [...dialog()!.querySelectorAll<MhButton>('mh-button')].at(-1)!;
    expect(yes.disabled).toBe(true);
    house.infos = [];
    tell();
    await settle();
    expect(yes.disabled).toBe(false);
    await press('Vervangen', dialog()!);
    expect(house.asked).toHaveLength(1);
    expect(house.asked[0]!.stores).toBeUndefined();
  });

  test('one that keeps something does not come in while the hub cannot keep anything', async () => {
    const at = page([{ widget: keeper(), from: 'house' }]);
    at.house.offered = 'no';
    const { press, dialog, house, said } = await open({ ask: { id: 'card' } }, at);
    await press('Installeren in dit huis');
    expect([dialog(), house.asked]).toEqual([null, []]);
    expect(said.notice).toEqual([{ text: nl('ownWidgets.noStores'), icon: 'error' }]);
  });

  test('a full house takes no new one, but still a new version', async () => {
    const own = Array.from({ length: MAX_WIDGETS }, (_, n) => ({ widget: read({ id: `card-${n}` }), from: 'house' as const }));
    const { begin, press, house, said, bench } = await open({}, page(own));
    const work = await begin();
    await press('Installeren in dit huis');
    expect(house.asked).toEqual([]);
    expect(said.notice).toEqual([{ text: 'Dit huis heeft al twaalf eigen widgets. Haal er eerst een weg.', icon: 'error' }]);
    expect(bench()!.work).toBe(work);
    const again = await open({ ask: { id: 'card-3' } }, page(own));
    await again.press('Installeren in dit huis');
    await again.press('Vervangen', again.dialog()!);
    expect(again.house.asked).toHaveLength(1);
  });

  test('when it does not come in the work stays, and the page that tried says why', async () => {
    const at = page();
    at.house.works = false;
    const { begin, press, said, bench, house } = await open({}, at);
    const work = await begin();
    await press('Installeren in dit huis');
    expect(house.asked).toHaveLength(1);
    expect(said.notice).toEqual([]);
    expect(bench()!.work).toBe(work);
    house.works = true;
    await press('Installeren in dit huis');
    expect(said.notice).toHaveLength(1);
  });

  test('an impatient second press asks nothing twice', async () => {
    let done = (_: boolean): void => {};
    const install = vi.fn(() => new Promise<boolean>((resolve) => { done = resolve; }));
    const { begin, press } = await open({ install });
    await begin();
    await press('Installeren in dit huis');
    await press('Installeren in dit huis');
    expect(install).toHaveBeenCalledTimes(1);
    done(true);
  });

  test('work of somebody else goes to where widgets are taken in, without a mark, also while nobody said who made it', async () => {
    for (const from of ['other', null] as const) {
      const { press, said, house, dialog, bench, change, settle } = await openOne(read(), from);
      await change(setCode(bench()!.work!, 'js', 'Homey.ready(7);'));
      await press('Installeren in dit huis');
      expect([house.asked, dialog()]).toEqual([[], null]);
      expect(said.close).toHaveLength(1);
      expect(said.takeIn).toHaveLength(1);
      expect(fromWidgetCode(said.takeIn[0]!.code)).toMatchObject({ ok: true, widget: { id: 'card', js: 'Homey.ready(7);' } });
      await settle();
      expect((await drafts()).map(({ js }) => js)).toContain('Homey.ready(7);');
    }
  });

  test('from outside a widget can be made and tried, and the house is asked nothing', async () => {
    const { bench, begin, proof, say, house, said, change, settle } = await open({ atHome: false });
    await change(setCode(await begin(), 'js', 'Homey.ready(8);'));
    await settle(KEEP);
    expect(await drafts()).toHaveLength(1);
    expect(proof()).not.toBeNull();
    expect(renderedText(bench()!)).toContain('Installeren in dit huis kan alleen thuis');
    await say('install');
    expect([house.asked, said.takeIn, said.notice]).toEqual([[], [], []]);
  });

  test('with a key alone it is installed on this device', async () => {
    const { begin, press, house } = await open({ atHome: false, keyOnly: true, can: null });
    await begin();
    await press('Installeren op dit apparaat');
    expect(house.asked).toHaveLength(1);
  });

  test('an app of before cannot take one of the second version', async () => {
    const { bench, begin, say, house, said } = await open({ can: ['stores'] });
    await begin();
    expect(renderedText(bench()!)).toContain('Deze widget vraagt een nieuwere versie van het appje');
    await say('install');
    expect(house.asked).toEqual([]);
    expect(said.notice).toEqual([{ text: nl('ownWidgets.oldApp'), icon: 'error' }]);
  });
});

describe('as a file', () => {
  test('is exactly what the house gives of a widget', async () => {
    const { bench, press, said, settle } = await openOne(read(), 'house');
    await press('Bestand');
    await settle();
    expect(files).toEqual([{ name: 'card.widget.json', text: toWidgetFileText(read({ widgetVersion: '1.2.1' })) }]);
    expect(said.notice).toEqual([{ text: 'Bewaard als card.widget.json.', icon: 'check_circle' }]);
    expect(bench()).not.toBeNull();
  });

  test('is what was typed while there is an error in it, under a name that can be one', async () => {
    const { bench, change, say, settle } = await openOne(read(), 'house');
    await change(setFile(bench()!.work!, '{ "format": '), '{ "format": ');
    await say('save-file');
    const typed = JSON.stringify({ ...read(), id: '../Kaart', sizes: 3 });
    await change(setFile(bench()!.work!, typed), typed);
    await say('save-file');
    await settle();
    expect(files).toEqual([{ name: 'card.widget.json', text: '{ "format": ' }, { name: 'widget.widget.json', text: typed }]);
  });
});

describe('to the gallery', () => {
  test('copies the code and opens the form in a new tab, and only when somebody presses it', async () => {
    const { bench, press, said, settle } = await openOne(read(), 'house');
    await settle(KEEP);
    expect([copied, opened]).toEqual([[], []]);
    await press('Insturen');
    const code = toWidgetCode(read({ widgetVersion: '1.2.1' }));
    expect(copied).toEqual([code]);
    expect(opened).toHaveLength(1);
    const url = new URL(opened[0]!);
    expect([url.hostname, url.searchParams.get('template'), url.searchParams.get('code')]).toEqual(['github.com', 'widget.yml', code]);
    expect(vi.mocked(window.open).mock.calls[0]!.slice(1)).toEqual(['_blank', 'noopener']);
    expect(said.notice).toEqual([{ text: 'De code staat op het klembord.', icon: 'check_circle' }]);
    expect(bench()).not.toBeNull();
  });

  test('copies where the browser gives a page without https no clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    let text = '';
    const command = vi.fn((what: string) => {
      const active = deepAll(document.body, 'textarea').find((one) => one.classList.contains('unseen')) as HTMLTextAreaElement | undefined;
      text = active?.value.slice(active.selectionStart, active.selectionEnd) ?? '';
      return what === 'copy';
    });
    Object.assign(document, { execCommand: command });
    const { press, said, root } = await openOne(read(), 'house');
    await press('Insturen');
    expect(text).toBe(toWidgetCode(read({ widgetVersion: '1.2.1' })));
    expect(opened).toHaveLength(1);
    expect(said.notice).toEqual([{ text: 'De code staat op het klembord.', icon: 'check_circle' }]);
    expect(root.querySelector('textarea')).toBeNull();
    Reflect.deleteProperty(document, 'execCommand');
  });

  test('says when a long code was not copied, as the form does not have it then; a short one is in it', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
    const short = await openOne(read(), 'house');
    await short.press('Insturen');
    expect([opened.length, short.said.notice]).toEqual([1, []]);
    let seed = 7;
    const noise = Array.from({ length: 12_000 }, () => { seed = (seed * 16807) % 2147483647; return (seed % 36).toString(36); }).join('');
    const long = await openOne(read({ js: `// ${noise}` }), 'house');
    await long.press('Insturen');
    expect(opened).toHaveLength(2);
    expect(long.said.notice).toEqual([{ text: 'Kopiëren lukte niet, dus de code staat nog niet in het formulier. Probeer het nog eens.', icon: 'error' }]);
  });

  test('says of one that is too big what helps, and opens nothing', async () => {
    let seed = 7;
    const noise = Array.from({ length: WIDGET_GALLERY_CODE_LIMIT }, () => { seed = (seed * 16807) % 2147483647; return (seed % 36).toString(36); }).join('');
    const { press, said } = await openOne(read({ js: `// ${noise}` }), 'house');
    await press('Insturen');
    expect([copied, opened]).toEqual([[], []]);
    expect(said.notice).toEqual([{ text: 'Te groot om in te sturen; maak de plaatjes kleiner of zet ze in Bestanden.', icon: 'error' }]);
  });

  test('one with an error in its file does not go', async () => {
    const { bench, change, say, said } = await openOne(read(), 'house');
    await change(setFile(bench()!.work!, '{ "format": '));
    await say('submit');
    expect(opened).toEqual([]);
    expect(said.notice).toEqual([{ text: 'Los eerst de fouten in het bestand op.', icon: 'error' }]);
  });

  test('the work of somebody else never goes, and that of nobody only once somebody said that it is theirs', async () => {
    const theirs = await openOne(read(), 'other');
    expect(renderedText(theirs.bench()!)).not.toContain('Insturen');
    await theirs.say('submit');
    expect([copied, opened]).toEqual([[], []]);
    const { bench, change, say, press } = await openOne(read(), null);
    await say('submit');
    expect([copied, opened]).toEqual([[], []]);
    await change(claimWork(bench()!.work!, true));
    await press('Insturen');
    expect(opened).toHaveLength(1);
  });

  test('nothing goes while the form of the gallery is not there', async () => {
    form.ready = false;
    const { bench, say } = await openOne(read(), 'house');
    expect(renderedText(bench()!)).not.toContain('Insturen');
    await say('submit');
    expect([copied, opened]).toEqual([[], []]);
  });
});
