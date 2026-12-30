// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { Controller } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import type { MhWorkbench } from '../../../src/ui/panels/workbench';
import type { MhWorkbenchHost } from '../../../src/ui/panels/workbench-host';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { WallAction } from '../../../src/wall/message';
import { defaultWall } from '../../../src/wall/settings';
import type { WidgetChange, WidgetLibrary } from '../../../src/widgets/library-source';
import { parseWidgetFile, toWidgetCode, type WidgetFile } from '../../../src/widgets/widget-file';
import { applyWidgetOps, MAX_WIDGETS, widgetFrom, type WidgetOp, type WidgetsDoc } from '../../../src/widgets/widget-library';
import { setCode, type Work } from '../../../src/widgets/workbench/work';
import { loadApp } from '../../helpers/app';
import { deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeIdb } from '../../helpers/fake-idb';
import { hubLayout, overview, ownSection } from '../../helpers/layout';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// The workbench in the whole app: the way to it and back, what it is told of this page, and what a widget that was made there
// goes through before it is in the house.

const sees = { narrow: false };
const listeners = new Set<() => void>();
const PHONE = '(width < 600px)';
beforeAll(loadApp, 60_000);
beforeEach(() => {
  sees.narrow = false;
  listeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query, get matches() { return query === PHONE && sees.narrow; },
    addEventListener: (_type: string, listener: () => void) => { if (query === PHONE) listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
  }));
  vi.stubGlobal('indexedDB', fakeIdb().idb);
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const read = (id: string, over: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name: { nl: `Kaart ${id}` }, widgetVersion: '1.0.0', permissions: [], html: '<p>hoi</p>', css: '', js: 'Homey.ready();', ...over });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};

function libraryOf(widgets: WidgetFile[], from: WidgetsDoc['from'] = {}) {
  const house = { doc: { revision: 1, widgets, from } as WidgetsDoc, answer: 'ok' as WidgetChange, asked: [] as WidgetOp[][] };
  const heard = new Set<() => void>();
  const library: WidgetLibrary = {
    list: () => house.doc.widgets, from: (id) => widgetFrom(house.doc, id), faces: () => ({}), subscribe: (listener) => { heard.add(listener); return () => { heard.delete(listener); }; },
    change: async (ops) => {
      house.asked.push([...ops]);
      if (house.answer === 'ok') { house.doc = applyWidgetOps(house.doc, ops); for (const listener of [...heard]) listener(); }
      return house.answer;
    },
  };
  return { house, library };
}

interface Options { widgets?: WidgetFile[]; from?: WidgetsDoc['from']; home?: boolean; role?: 'edit' | 'use'; phone?: boolean; can?: readonly string[] | null; wall?: boolean; more?: Partial<AppEnvironment> }

async function launch({ widgets = [read('card')], from = { card: 'house' }, home = true, role = 'edit', phone = false, can = ['widgets-2'], wall = false, more = {} }: Options = {}) {
  sees.narrow = phone;
  const { house, library } = libraryOf(widgets, from);
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview([ownSection('own:a', []), ownSection('own:b', [])])]) };
  if (wall) config.stored().wall = { ...defaultWall(), on: true };
  const hub = fakeHub();
  const rights = { role };
  let act: (action: WallAction) => boolean = () => false;
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    ...(home ? { served: {
      pair: async () => 'ok' as const, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, mayArrange: () => rights.role !== 'use', knownRole: () => rights.role,
      onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {}, settled: () => true, reload: () => {}, can: () => can as never, widgets: library,
      wall: { set: () => {}, onAction: (listener: (action: WallAction) => boolean) => { act = listener; }, tryOff: async () => null, onName: () => {} },
    } } : {}),
    ...more,
  };
  document.body.append(app);
  await settle(app);
  const one = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag): HTMLElementTagNameMap[Tag] | undefined => deepAll(app, tag)[0] as HTMLElementTagNameMap[Tag] | undefined;
  const send = async (element: Element | undefined, type: string, detail: unknown = null): Promise<void> => {
    element!.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await settle(app);
  };
  const { controller, wall: rest } = app as unknown as { controller: Controller; wall: Wall };
  return {
    app, house, one, send, controller, rest, rights, act: (action: WallAction) => act(action),
    panel: () => one('mh-add-panel') as MhAddPanel, host: () => one('mh-workbench-host') as MhWorkbenchHost, bench: () => one('mh-workbench') as MhWorkbench | undefined,
    said: () => deepText(one('mh-snackbar')!).trim(),
    /** The window with the own widgets, from a section that is being arranged. */
    async add() {
      controller.setEditing(true);
      await settle(app);
      await send(one('mh-dashboard'), 'open-add', { sectionId: 'own:a' });
      const group = deepAll(app, 'mh-choice-group').find((each) => each.getRootNode() === one('mh-add-panel')!.shadowRoot)!;
      await send(group, 'change', { value: 'widgets' });
    },
    button: (text: string) => deepAll(app, 'mh-button').find((each) => each.textContent!.includes(text) && !each.closest('[inert]'))!,
    async press(text: string) {
      const button = this.button(text).shadowRoot!.querySelector('button')!;
      button.focus();
      button.click();
      await settle(app);
    },
    /** What was made in the workbench, as if somebody typed it. */
    async type(change: (work: Work) => Work) {
      const work = change(this.bench()!.work!);
      await send(this.bench(), 'work', { work, file: '' });
    },
  };
}
const ops = (house: { asked: WidgetOp[][] }) => house.asked.flat();

describe('the way there and back', () => {
  test('it opens over the window with the own widgets, which is there again with the focus on what was pressed', async () => {
    const s = await launch();
    await s.add();
    expect(s.panel().workbench).toBe('yes');
    await s.press('Openen in de werkbank');
    expect([s.bench()?.work?.raw['id'], s.bench()?.readonly, s.panel().open]).toEqual(['card', false, true]);
    await s.send(s.bench(), 'close');
    expect([s.bench(), s.panel().open, deepActiveElement()?.closest('button') !== null]).toEqual([undefined, true, true]);
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host.textContent).toContain('Openen in de werkbank');
  });

  test('one that is new begins with the starters, and Escape leaves only the workbench', async () => {
    const s = await launch();
    await s.add();
    await s.press('Nieuwe widget maken');
    expect([s.bench()?.work, s.bench()!.starters.length > 0]).toEqual([null, true]);
    s.bench()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    await settle(s.app);
    expect([s.bench(), s.panel().open]).toEqual([undefined, true]);
  });

  test('it is told how the dashboard looks and what this page can do, at home and with only a key', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    expect(Object.keys(s.host().look!).sort()).toEqual(['density', 'mode', 'seed', 'style']);
    expect([s.host().atHome, s.host().keyOnly, s.host().can, s.host().from('card')]).toEqual([true, false, ['widgets-2'], 'house']);
    document.body.replaceChildren();
    const alone = await launch({ home: false });
    await alone.add();
    await alone.press('Nieuwe widget maken');
    expect([alone.host().atHome, alone.host().keyOnly, alone.host().can]).toEqual([false, true, null]);
  });

  test('on a phone it is only to read, from the settings, and nothing can be added or changed', async () => {
    const s = await launch({ phone: true });
    await s.send(s.one('mh-dashboard'), 'navigate', { to: 'settings' });
    await s.press('Code bekijken');
    expect([s.app.panel, s.panel().open, s.panel().hidden, s.panel().workbench]).toEqual(['none', true, false, 'read']);
    await s.press('Code bekijken');
    expect([s.bench()?.work?.raw['id'], s.bench()?.readonly]).toEqual(['card', true]);
    expect(s.one('mh-widget-proof')).toBeUndefined();
    await s.send(s.bench(), 'close');
    expect([s.bench(), s.panel().open]).toEqual([undefined, true]);
    await s.send(s.panel(), 'close');
    expect(s.panel().open).toBe(false);
  });

  test('a device that may not arrange reads them as well; one that may has them where it adds', async () => {
    const s = await launch({ role: 'use' });
    await s.send(s.one('mh-dashboard'), 'navigate', { to: 'settings' });
    await s.press('Code bekijken');
    await s.press('Code bekijken');
    expect([s.bench()?.readonly, s.host().readonly]).toEqual([true, true]);
    document.body.replaceChildren();
    const may = await launch();
    await may.send(may.one('mh-dashboard'), 'navigate', { to: 'settings' });
    expect(may.one('mh-settings-panel')!.readsWidgets).toBe(false);
  });

  test('without own widgets there is nothing to read, and no way to it', async () => {
    const s = await launch({ phone: true, widgets: [] });
    await s.send(s.one('mh-dashboard'), 'navigate', { to: 'settings' });
    expect(s.one('mh-settings-panel')!.readsWidgets).toBe(false);
  });

  test('a window with own widgets to add stays away while the window is narrow, and is not one to read', async () => {
    const s = await launch();
    await s.add();
    sees.narrow = true;
    for (const listener of [...listeners]) listener();
    await settle(s.app);
    expect([s.panel().hidden, s.panel().workbench]).toEqual([true, 'yes']);
  });
});

describe('what closes it, and what does not', () => {
  test('a tablet that is locked, also from another tab, has no workbench', async () => {
    const s = await launch();
    await s.add();
    await s.press('Nieuwe widget maken');
    s.controller.setWall({ ...defaultWall(), on: true, kiosk: true });
    await settle(s.app);
    expect(s.bench()).toBeUndefined();
  });

  test('nor has one without a house', async () => {
    const s = await launch({ home: false });
    await s.add();
    await s.press('Nieuwe widget maken');
    await s.controller.disconnect();
    await settle(s.app);
    expect(s.bench()).toBeUndefined();
  });

  test('the section it was opened from can go: what is being made stays', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    s.controller.setEditing(false);
    await settle(s.app);
    expect([s.panel().open, s.bench()?.work?.raw['id']]).toEqual([false, 'card']);
  });

  test('the rest screen leaves it open and closes the window under it; whoever wakes it is in the workbench again', async () => {
    const s = await launch({ role: 'use', wall: true });
    await s.send(s.one('mh-dashboard'), 'navigate', { to: 'settings' });
    await s.press('Code bekijken');
    await s.press('Code bekijken');
    s.rest.restNow();
    await settle(s.app);
    expect([s.rest.shown, s.panel().open, s.bench()?.work?.raw['id']]).toEqual(['rest', false, 'card']);
    s.rest.wake();
    await settle(s.app);
    let host: Node | null = deepActiveElement();
    while (host && !(host instanceof HTMLElement && host.localName === 'mh-workbench')) host = host.parentNode ?? (host as ShadowRoot).host ?? null;
    expect(host).toBe(s.bench());
  });

  test('a flow that asks for another dashboard wakes the tablet, and leaves who makes something where they are', async () => {
    const s = await launch({ role: 'use', wall: true });
    await s.send(s.one('mh-dashboard'), 'navigate', { to: 'settings' });
    await s.press('Code bekijken');
    await s.press('Code bekijken');
    expect(s.act({ do: 'show', board: 'overview' })).toBe(true);
    await settle(s.app);
    expect([s.bench()?.work?.raw['id'], s.panel().open]).toEqual(['card', true]);
  });
});

describe('installing', () => {
  const change = (work: Work) => setCode(work, 'js', 'better();');

  test('one that is new comes in as made here, and it is told once', async () => {
    const s = await launch({ widgets: [], from: {} });
    await s.add();
    await s.press('Nieuwe widget maken');
    await s.send(s.bench(), 'begin', { starter: s.bench()!.starters[0] });
    await s.send(s.bench(), 'install');
    const [op] = ops(s.house);
    expect([ops(s.house).length, op && 'add' in op && op.made, widgetFrom(s.house.doc, s.house.doc.widgets[0]!.id)]).toEqual([1, true, 'house']);
    expect(s.said()).toContain('staat bij de eigen widgets. Zet hem');
    expect(s.said()).not.toContain('staat nu bij');
  });

  test('one that takes the place of another asks first, and only then comes', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    await s.type(change);
    await s.send(s.bench(), 'install');
    expect(ops(s.house)).toEqual([]);
    await s.press('Vervangen');
    expect(ops(s.house)).toEqual([{ add: read('card', { js: 'better();', widgetVersion: '1.0.1' }), made: true }]);
    expect(s.bench()?.work?.raw['js']).toBe('better();');
  });

  test('what goes wrong is told by the page, the work stays, and nothing says that it worked', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    await s.type(change);
    for (const [answer, says] of [['refused', 'Dat mag dit apparaat niet.'], ['unreachable', 'niet bereikbaar']] as const) {
      s.house.answer = answer;
      await s.send(s.bench(), 'install');
      await s.press('Vervangen');
      expect(s.said()).toContain(says);
    }
    expect([s.house.doc.widgets[0]!.js, s.bench()?.work?.raw['js']]).toEqual(['Homey.ready();', 'better();']);
  });

  test('a full house takes nothing in', async () => {
    const s = await launch({ widgets: Array.from({ length: MAX_WIDGETS }, (_, n) => read(`w-${n}`)), from: {} });
    await s.add();
    await s.press('Nieuwe widget maken');
    await s.send(s.bench(), 'begin', { starter: s.bench()!.starters[0] });
    await s.send(s.bench(), 'install');
    expect([ops(s.house), s.house.doc.widgets.length]).toEqual([[], MAX_WIDGETS]);
  });

  test('a device that lost the right to arrange while the question was open installs nothing', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    await s.type(change);
    await s.send(s.bench(), 'install');
    const yes = s.button('Vervangen');
    s.rights.role = 'use';
    yes.shadowRoot!.querySelector('button')!.click();
    await settle(s.app);
    expect([ops(s.house), s.said()]).toEqual([[], expect.stringContaining('Dat mag dit apparaat niet.')]);
  });

  test('from outside, on a page that is paired, nothing is asked of the house', async () => {
    const s = await launch();
    await s.add();
    await s.press('Openen in de werkbank');
    (s.app.environment as { synced?: unknown }).synced = { mayArrange: () => true };
    expect(await s.host().install({ widget: read('card'), made: true })).toBe(false);
    expect([ops(s.house), s.said()]).toEqual([[], expect.stringContaining('Eigen widgets verander je alleen thuis.')]);
  });

  test('the work of somebody else goes the way of any code: into the window that says what it wants, and never as made here', async () => {
    const s = await launch({ from: { card: 'other' } });
    await s.add();
    await s.press('Openen in de werkbank');
    await s.type(change);
    await s.send(s.bench(), 'install');
    expect([s.bench(), ops(s.house), s.panel().open]).toEqual([undefined, [], true]);
    const own = s.one('mh-own-widgets')!;
    expect(own.stand).toEqual({ kind: 'import', given: toWidgetCode(read('card', { js: 'better();', widgetVersion: '1.0.1' })) });
    await s.press('Bijwerken');
    expect([ops(s.house), widgetFrom(s.house.doc, 'card')]).toEqual([[{ add: read('card', { js: 'better();', widgetVersion: '1.0.1' }) }], 'other']);
  });

  test('that window opens for it when it went away meanwhile, and the next time it opens as it always does', async () => {
    const s = await launch({ from: { card: 'other' } });
    await s.add();
    await s.press('Openen in de werkbank');
    s.controller.setEditing(false);
    await settle(s.app);
    await s.send(s.bench(), 'install');
    expect([s.panel().open, s.one('mh-own-widgets')?.stand.kind]).toEqual([true, 'import']);
    await s.send(s.panel(), 'close');
    await s.send(s.one('mh-dashboard'), 'open-add', { sectionId: 'own:b' });
    expect([s.panel().open, s.panel().tab, s.panel().at]).toEqual([true, 'devices', null]);
  });

  test('the window with codes cannot say that something was made here', async () => {
    const s = await launch({ widgets: [], from: {} });
    await s.add();
    await s.send(s.panel(), 'install-widget', { widget: read('sly'), made: true });
    expect([ops(s.house), widgetFrom(s.house.doc, 'sly')]).toEqual([[{ add: read('sly') }], 'other']);
    expect(s.said()).toContain('staat nu bij de eigen widgets');
  });
});
