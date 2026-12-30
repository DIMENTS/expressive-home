// @vitest-environment happy-dom
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDocuments } from '../../../src/home-server/documents';
import { createDoor } from '../../../src/home-server/door';
import { createPairing } from '../../../src/home-server/pairing';
import { createSharedLayouts } from '../../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../../src/home-server/shared-looks';
import { createSharedTemplates } from '../../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../../src/home-server/shared-widgets';
import { toSnapshot } from '../../../src/homey/map';
import { KNOWN_KINDS } from '../../../src/layout/keep-widgets';
import { OVERVIEW_ID, type HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createLooksStore, emptyStoredLooks } from '../../../src/storage/looks-store';
import { createLocalConfigStore } from '../../../src/storage/local-store';
import { usedByTiles, works } from '../../../src/templates/library';
import { createKeptTemplates, pageTemplates } from '../../../src/templates/kept';
import type { TemplateLibrary } from '../../../src/templates/source';
import type { LiveTheme } from '../../../src/theme/live-file';
import { coloursOf, contrastOf } from '../../../src/theme/legible';
import { lookMark } from '../../../src/theme/look-mark';
import { applyLookOps, type LookOp } from '../../../src/theme/look-ops';
import { emptyLooksDoc, type LooksDoc } from '../../../src/theme/looks-doc';
import { packText, type StylePack } from '../../../src/theme/package-file';
import type { ThemeFile } from '../../../src/theme/look';
import { computeLook } from '../../../src/theme/styles';
import type { LookRole } from '../../../src/theme/choose';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import { createSynced, keepAwayPairing } from '../../../src/ui/app/synced';
import type { MhImportPanel } from '../../../src/ui/panels/import-panel';
import type { MhThemePanel } from '../../../src/ui/panels/theme-panel';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll, deepText, renderedText } from '../../helpers/deep';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { changing, fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { plainStorage } from '../../helpers/memory-files';
import { asOlderPage, KNOWS_1_8_1 } from '../../helpers/older-page';
import '../../helpers/quick-style';
import { ICON, lineOf, packOfTheme, plainTheme } from '../../helpers/style-packs';
import { templateShelves } from '../../helpers/template-shelves';

// A theme with its templates, its files and what it follows, in the whole app: it comes in after a yes and goes again, for a
// browser of its own and for a house on a hub, and each time all of it does or nothing.

const stops: (() => void)[] = [];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  document.documentElement.removeAttribute('style');
  window.location.hash = '';
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const RING = 'tpl-aaaaaaaaaaaaaaaa';
const LIVE: LiveTheme = { both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'sfeer' } } };
const NIGHT = plainTheme({ id: 't-4k2p9x0q7m1c8z3r', name: 'Nachtzwaluw', format: 2, app: '1.9.0', base: 'rustig' });
const text = (name: string): string => `<template name="${name}" for="light"><face size="small wide"><icon src="asset:maan"/><name part="blok"/></face><css>::part(blok) { animation: glim 2s infinite } @keyframes glim { to { opacity: .5 } }</css></template>`;
const PACK: StylePack = packOfTheme(NIGHT, {
  templates: { items: [{ id: RING, text: text('Maanring') }], kinds: { light: RING } }, live: LIVE,
  files: [lineOf('maan', 'icon', ICON)], bytes: new Map([['maan', ICON]]),
});
/** So little contrast that it is asked about first. */
const POOR: StylePack = { ...PACK, theme: { ...NIGHT, values: { both: { 'tile-bg': '#ffffff', 'tile-fg': '#f8f8f8' } } } };
const OTHER = plainTheme({ id: 't-bbbbbbbbbbbbbbbb', name: 'Anders', base: 'rustig' });

const layout = (): HubLayout => hubLayout([
  overview([ownSection('own:a', [tileLayout({ kind: 'light', id: 't-lamp', deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }), sensorTile('t-heat', 'garden-outside')])]),
  board('d-2', [ownSection('own:b', [sensorTile('t-there', 'garden-outside')])], { name: 'Boven' }),
]);

/** What a hub keeps of looks and templates, with the rules that it has for them; `says`: what it answers to a change of looks. */
function house(themes: ThemeFile[] = []) {
  let doc: LooksDoc = { ...emptyLooksDoc(), revision: 1, themes };
  let hear: (now: LooksDoc) => void = () => {};
  const state = { takes: true, layout: layout() };
  const kept = createKeptTemplates({
    ...templateShelves(), themes: () => doc.themes.map(({ id }) => id), used: () => usedByTiles([state.layout]),
    lookOf: (id) => { const file = doc.themes.find((one) => one.id === id); return file ? lookMark(file) : null; },
  });
  const { withoutTheme: _own, looksChanged: _too, pause: _still, ...library } = pageTemplates(kept, 'browser');
  return {
    state, doc: () => doc, library: { ...library, where: () => 'house' } as TemplateLibrary,
    onLooks: (listener: (now: LooksDoc) => void) => { hear = listener; listener(doc); },
    sendLooks: vi.fn(async (ops: LookOp[]): Promise<boolean> => {
      await Promise.resolve();
      if (state.takes) {
        doc = { ...applyLookOps(doc, ops), revision: doc.revision + 1 };
        for (const op of ops) if ('remove' in op) kept.withoutTheme(op.remove);
        kept.looksChanged();
      }
      hear(doc);
      return state.takes;
    }),
  };
}

interface Inside { ctx: UiContext; controller: Controller }
interface Options { hub?: Pick<ReturnType<typeof house>, 'doc' | 'library' | 'onLooks' | 'sendLooks'>; role?: Exclude<LookRole, 'own'>; files?: ReturnType<typeof fakeFiles>; library?: TemplateLibrary; more?: Partial<AppEnvironment>; config?: ReturnType<typeof memoryConfig> }

async function start({ hub, role = 'edit', files = changing(fakeFiles([])), library, more = {}, config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' }) }: Options = {}) {
  const homey = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  if (!config.stored().layouts[HOMEY_ID]) Object.assign(config.stored(), { layouts: { [HOMEY_ID]: layout() } });
  const looksStore = createLooksStore(window.localStorage);
  if (hub) looksStore.save({ ...emptyStoredLooks(), role, hub: hub.doc(), rescue: 0 });
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    ...(hub ? { templates: library ?? hub.library, served: {
      pair: async () => 'ok' as const, mayArrange: () => role === 'edit', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, canViewCameras: () => true, onCameras: () => () => {},
      sendLooks: hub.sendLooks, onLooks: hub.onLooks, wall: { set: () => {}, onAction: () => {}, tryOff: async () => null, onName: () => {} },
    } } : {}),
    configStore: config, looksStore, createRealClient: () => homey, createDemoClient: () => homey, files,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {}, ...more,
  };
  document.body.append(app);
  windowsSeen(app, 'mh-theme-panel');
  await settle(app);
  const inside = app as unknown as Inside;
  const act = async (run: () => unknown) => { run(); await settle(app); };
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const panel = () => deep(app, 'mh-theme-panel') as MhThemePanel;
  const button = (root: Element, name: string) => deepAll(root, 'mh-button').find((one) => renderedText(one).replace(/\s+/g, ' ').trim() === name) as HTMLElement;
  const t = inside.ctx.t;
  return {
    app, inside, files, act, send, panel, config, t,
    state: () => inside.controller.getState(),
    press: (root: Element, name: string) => act(() => button(root, name).click()),
    /** The window with this package in it, read from a file as somebody has one. */
    async open(pack: StylePack) {
      const drawing = fakeDrawing({ width: 1600, height: 1000 });
      stops.push(drawing.stop);
      await act(() => { app.panel = 'theme'; });
      Object.assign(panel(), { importTools: { drawing: drawing.drawing, colours: async () => ({ colours: ['#c0c0c0'], average: '#c0c0c0' }), font: async () => {} }, view: { kind: 'import' } });
      await settle(app);
      const input = panel().shadowRoot!.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([packText(pack)], 'nachtzwaluw.json', { type: 'application/json' })] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => { expect(deepAll(app, 'mh-import-panel')).toHaveLength(1); });
      await vi.waitFor(() => { expect(deepAll(deep(app, 'mh-import-panel'), 'section[aria-busy="true"]')).toEqual([]); });
      await settle(app);
      return deep(app, 'mh-import-panel') as MhImportPanel;
    },
    /** Everything is allowed, and it is taken in. */
    async take(pack: StylePack) {
      const view = await this.open(pack);
      for (const name of [t('pack.in.allow'), t('pack.in.allowAway'), t('pack.in.allowCss')]) deepAll(view, '[role="checkbox"]').filter((one) => renderedText(one).replace(/\s+/g, ' ').trim().startsWith(`${name} `)).forEach((one) => (one as HTMLElement).click());
      await settle(app);
      await this.press(view, t('pack.in.go'));
      await settle(app);
    },
    drawn: (id = 't-lamp'): string => {
      const tile = deepAll(app, '*').find((one) => (one as unknown as { spec?: { id?: string } }).spec?.id === id && one.localName.endsWith('-tile')) as unknown as { spec: Parameters<NonNullable<UiContext['templates']>['choose']>[0]; device?: never };
      const chosen = inside.ctx.templates!.choose(tile.spec, tile.device ?? inside.ctx.store.getDevice('living-ceiling'));
      return chosen.prepared ? chosen.prepared.template.name : chosen.why;
    },
    told: () => deepText(deep(app, 'mh-snackbar')),
    question: () => deep(app, 'mh-dialog.confirm') as HTMLElement & { open: boolean },
    names: () => files.view().files.map(({ name }) => name),
  };
}
const theme = (s: { state(): ReturnType<Controller['getState']> }) => s.state().look.themes.find(({ id }) => id === NIGHT.id);

describe('a package that comes in', () => {
  test('for the whole house is there and used after one yes, with all that it brought', async () => {
    const hub = house();
    const s = await start({ hub });
    await s.take(PACK);
    expect(s.told()).toContain(s.t('pack.in.done', { name: 'Nachtzwaluw' }));
    expect([s.state().look.house!.theme, s.drawn(), s.names(), s.state().look.live!.themes]).toEqual([NIGHT.id, 'Maanring', ['maan'], { [NIGHT.id]: LIVE }]);
    // the hub has it as that of somebody else, allowed by a person of the house
    expect([hub.doc().cssFrom, hub.doc().takenIn, hub.library.list().items.map((one) => [one.from, works(one)])]).toEqual([undefined, [NIGHT.id], [['other', true]]]);
    expect(deepAll(s.app, 'mh-import-panel')).toEqual([]);
    // this device allowed what its CSS does beyond the few things that anybody may
    const [item] = hub.library.list().items;
    expect(s.panel().templates!.cssAllowed!(RING, /<css>(.*)<\/css>/s.exec(item!.text)![1]!)).toBe(true);
  });

  test('is asked about first where it is hard to read for the whole house, and without a yes nothing of it comes', async () => {
    const hub = house();
    const s = await start({ hub });
    await s.take(POOR);
    expect([s.question().open, deepText(s.question())]).toEqual([true, expect.stringContaining('slecht te lezen')]);
    await s.send(s.question(), 'cancel');
    expect([hub.sendLooks.mock.calls, s.names(), hub.library.list().items]).toEqual([[], [], []]);
    // the window waits for nothing any more: the same yes can be given again
    await s.press(deep(s.app, 'mh-import-panel'), s.t('pack.in.go'));
    await s.press(s.question(), s.t('import.save'));
    await settle(s.app);
    expect([s.state().look.house!.theme, s.drawn()]).toEqual([NIGHT.id, 'Maanring']);
  });

  test.each(['light', 'dark'] as const)('is told of in a window that can be read, while the pictures in it have the colours of the package (%s)', async (mode) => {
    const poor: StylePack = { ...POOR, theme: { ...POOR.theme, values: { both: { ...POOR.theme.values!.both, 'sheet-bg': '#ffffff', 'sheet-row-bg': '#ffffff', 'sheet-fg': '#f8f8f8' } } } };
    const s = await start({ hub: house([poor.theme]) });
    // even with a page that can hardly be read itself
    await s.act(() => s.inside.controller.setHouse({ theme: NIGHT.id, mode }));
    const view = await s.open(poor);
    /** The colours that are in force on an element, by whoever around it said them last. */
    const inForce = (from: Element) => {
      const tokens: Record<string, string> = {};
      for (let node: Node | null = from; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) {
        const { style } = node as HTMLElement;
        for (const name of Array.from({ length: style?.length ?? 0 }, (_, at) => style.item(at)).filter((one) => one.startsWith('--'))) tokens[name] ??= style.getPropertyValue(name);
      }
      return tokens;
    };
    const reads = (tokens: Record<string, string>, text: string, ground: string): number => contrastOf(coloursOf(`var(${text})`, tokens)![0]!, coloursOf(`var(${ground})`, tokens)![0]!);
    const line = deepAll(view, '.check-line')[0]!;
    // in the base colour of the page, as every window here
    const rustig = computeLook(RUSTIG_STYLE, { seed: NIGHT.seed!, mode, density: 'comfortable' }, false);
    for (const at of [line, deepAll(view, '.part')[0]!, deepAll(view, '[role="checkbox"]')[0]!, s.panel()]) {
      const tokens = inForce(at);
      for (const [text, ground] of [['--sheet-fg', '--sheet-bg'], ['--c-on-surface-variant', '--sheet-bg'], ['--c-on-surface-variant', '--sheet-row-bg'], ['--sheet-fg', '--sheet-row-bg'], ['--pack-mark-ask-fg', '--pack-mark-ask-bg'], ['--pack-mark-safe-fg', '--pack-mark-safe-bg']] as const) {
        expect([text, tokens[text], tokens[ground]]).toEqual([text, rustig[text], rustig[ground]]);
        expect(reads(tokens, text, ground)).toBeGreaterThanOrEqual(4.5);
      }
    }
    const pictures = deepAll(view, 'mh-pack-preview');
    expect(pictures.map((one) => [inForce(one)['--tile-bg'], inForce(one)['--sheet-fg']])).toEqual([['#ffffff', '#f8f8f8'], ['#ffffff', '#f8f8f8']]);
    expect(reads(inForce(pictures[1]!), '--tile-fg', '--tile-bg')).toBeLessThan(1.2);
  });

  test('that the house has no room for leaves nothing behind, and the window says so once', async () => {
    const hub = house([OTHER]);
    const s = await start({ hub });
    hub.state.takes = false;
    await s.take(PACK);
    expect(deepText(deep(s.app, 'mh-import-panel'))).toContain(s.t('pack.in.failed.look'));
    expect([theme(s), hub.library.list(), s.names(), s.files.view().trash]).toEqual([undefined, expect.objectContaining({ items: [], themes: {} }), [], []]);
    expect(s.told()).not.toContain(s.t('pack.in.failed.look'));
  });

  test('that did not come in after its window was closed is told of', async () => {
    const hub = house();
    const s = await start({ hub });
    let answer: (kept: boolean) => void = () => {};
    hub.sendLooks.mockImplementationOnce(() => new Promise((done) => { answer = done; }));
    await s.take(PACK);
    await s.act(() => { s.app.panel = 'none'; });
    await s.act(() => answer(false));
    await settle(s.app);
    expect(s.told()).toContain(s.t('pack.in.failed.look'));
  });

  test('in a browser of its own is kept there, also for the next page', async () => {
    const s = await start();
    await s.take(PACK);
    const now = () => [theme(s)?.name, s.state().look.device.theme, s.drawn(), s.names(), s.state().look.live!.themes![NIGHT.id]];
    expect(now()).toEqual(['Nachtzwaluw', NIGHT.id, 'Maanring', ['maan'], LIVE]);
    s.app.remove();
    const again = await start({ files: s.files, config: s.config });
    expect([theme(again)?.name, again.state().look.device.theme, again.drawn()]).toEqual(['Nachtzwaluw', NIGHT.id, 'Maanring']);
  });

  test('from the example house is gone with it', async () => {
    const s = await start();
    await s.act(() => s.inside.controller.startDemo());
    await s.take({ ...PACK, files: [], bytes: new Map(), templates: { items: [{ id: RING, text: text('Maanring').replace('<icon src="asset:maan"/>', '') }], kinds: { light: RING } } });
    expect(theme(s)?.name).toBe('Nachtzwaluw');
    await s.act(() => s.inside.controller.leaveDemo());
    expect([theme(s), (s.app as unknown as { templates: { library: TemplateLibrary } }).templates.library.list().items]).toEqual([undefined, []]);
  });

  test('brings its colours alone where only those are wanted', async () => {
    const hub = house();
    const s = await start({ hub });
    const view = await s.open(PACK);
    await s.press(view, s.t('pack.in.only'));
    expect([theme(s)?.name, s.state().look.house!.theme, s.names(), hub.library.list().items, s.state().look.live, hub.doc().takenIn]).toEqual(['Nachtzwaluw', NIGHT.id, [], [], undefined, [NIGHT.id]]);
  });

  test.each(['in a house', 'in a browser of its own'])('its colours alone let go of what the one that was here followed, and keep its templates (%s)', async (where) => {
    const hub = where === 'in a house' ? house() : undefined;
    const s = await start(hub ? { hub } : {});
    await s.take(PACK);
    expect(s.state().look.live?.themes).toEqual({ [NIGHT.id]: LIVE });
    const view = await s.open(PACK);
    await s.press(view, s.t('pack.in.only'));
    expect(s.state().look.live).toBeUndefined();
    expect([theme(s)?.name, s.drawn(), s.names()]).toEqual(['Nachtzwaluw', 'Maanring', ['maan']]);
  });

  test('through the door says that the other screens wait for a yes at home', async () => {
    const hub = house();
    const s = await start({ hub, library: { ...hub.library, where: () => 'away' } });
    await s.take({ ...PACK, files: [], bytes: new Map() });
    expect(s.told()).toContain(s.t('pack.in.doneAway', { name: 'Nachtzwaluw' }));
  });
});

describe('a package that goes', () => {
  const slots = { sfeer: { deviceId: 'living-mood' } };
  async function used(hub?: ReturnType<typeof house>, more: Partial<AppEnvironment> = {}) {
    const s = await start({ ...(hub ? { hub } : {}), more });
    await s.take(PACK);
    await s.act(() => s.inside.controller.setBoardTheme('d-2', NIGHT.id));
    await s.act(() => s.inside.controller.edit({ type: 'set-theme-slots', themeId: NIGHT.id, slots }));
    return s;
  }
  const all = (s: Awaited<ReturnType<typeof start>>, hub?: ReturnType<typeof house>) => {
    const { look, layout: { themeSlots } } = s.state();
    const { items, themes } = s.panel().templates!.library.list();
    return structuredClone({ theme: theme(s), house: look.house, device: look.device, boards: look.boards, live: look.live, cssFrom: look.cssFrom, takenIn: look.takenIn, items: items.map(({ rev: _n, consent, ...one }) => ({ ...one, yes: consent !== undefined })), themes, slots: themeSlots?.[NIGHT.id], files: s.names(), hub: hub?.doc().themes });
  };

  test.each(['in a house', 'in a browser of its own'])('takes along its templates and the files that are ticked, and comes back as it was (%s)', async (where) => {
    const hub = where === 'in a house' ? house() : undefined;
    const s = await used(hub);
    const before = all(s, hub);
    expect(before).toMatchObject({ boards: { 'd-2': NIGHT.id }, slots, items: [{ id: RING, yes: true }], files: ['maan'] });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    expect(s.told()).toContain(s.t('pack.removed', { name: 'Nachtzwaluw' }));
    expect(all(s, hub)).toMatchObject({ theme: undefined, boards: {}, live: undefined, items: [], themes: {}, files: [] });
    expect(s.drawn()).not.toBe('Maanring');
    // the devices in its places go at the next change of the page
    await s.act(() => s.inside.controller.edit({ type: 'set-house-slots', slots: {} }));
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect(all(s, hub)).toEqual(before);
    expect(s.drawn()).toBe('Maanring');
  });

  test('leaves its files where they are when they were not ticked', async () => {
    const s = await used(house());
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: [] });
    expect([theme(s), s.names()]).toEqual([undefined, ['maan']]);
  });

  test('stays whole when the house does not take it', async () => {
    const hub = house();
    const s = await used(hub);
    const before = all(s, hub);
    vi.spyOn(hub.library, 'change').mockResolvedValue({ ok: false, error: 'unreachable' });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    expect([all(s, hub), s.told()]).toEqual([before, expect.stringContaining(s.t('files.no.bad'))]);
  });

  test('is whole again when its templates had gone after all, though the answer to that got lost', async () => {
    const hub = house();
    const s = await used(hub, { setTimeout: (fn, ms) => setTimeout(fn, ms / 200) });
    const before = all(s, hub);
    const { change } = hub.library;
    vi.spyOn(hub.library, 'change').mockImplementationOnce(async (ops) => { await change(ops); return { ok: false, error: 'unreachable' }; });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    expect([theme(s)?.name, s.told()]).toEqual(['Nachtzwaluw', expect.stringContaining(s.t('files.no.bad'))]);
    await vi.waitFor(() => { expect(all(s, hub)).toEqual(before); });
    expect(s.drawn()).toBe('Maanring');
  });

  test('and asked again before that, it goes with all of it, and comes back with all of it', async () => {
    const hub = house();
    const s = await used(hub);
    const before = all(s, hub);
    const { change } = hub.library;
    vi.spyOn(hub.library, 'change').mockImplementationOnce(async (ops) => { await change(ops); return { ok: false, error: 'unreachable' }; });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    expect(all(s, hub)).toMatchObject({ theme: undefined, items: [], themes: {}, files: [] });
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect(all(s, hub)).toEqual(before);
  });

  test('a next version that comes in before that is not undone by it', async () => {
    const hub = house();
    const s = await used(hub, { setTimeout: (fn, ms) => setTimeout(fn, ms / 50) });
    const { change } = hub.library;
    vi.spyOn(hub.library, 'change').mockImplementationOnce(async (ops) => { await change(ops); return { ok: false, error: 'unreachable' }; });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: [] });
    await s.take({ ...PACK, templates: { items: [{ id: RING, text: text('Zonring') }], kinds: { light: RING } } });
    await new Promise((done) => setTimeout(done, 250));
    await settle(s.app);
    expect(s.drawn()).toBe('Zonring');
  });

  test('can be put back once more when the house could not be reached for that', async () => {
    const hub = house();
    const s = await used(hub);
    const before = all(s, hub);
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    const no = vi.spyOn(hub.library, 'change').mockResolvedValue({ ok: false, error: 'unreachable' });
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect([s.told(), theme(s)]).toEqual([expect.stringContaining(s.t('pack.backFailed')), undefined]);
    no.mockRestore();
    await s.press(deep(s.app, 'mh-snackbar'), s.t('files.again'));
    await settle(s.app);
    expect(all(s, hub)).toEqual(before);
  });

  test('leaves no templates by themselves when the house does not take its theme back', async () => {
    const hub = house();
    const s = await used(hub);
    const before = all(s, hub);
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: [] });
    hub.state.takes = false;
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect(all(s, hub)).toMatchObject({ theme: undefined, items: [], themes: {} });
    hub.state.takes = true;
    await s.press(deep(s.app, 'mh-snackbar'), s.t('files.again'));
    await settle(s.app);
    expect(all(s, hub)).toEqual(before);
  });

  test('takes nothing from whoever chose another theme meanwhile', async () => {
    const hub = house([OTHER]);
    const s = await used(hub);
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: [] });
    await s.act(() => { s.inside.controller.setHouse({ theme: OTHER.id }); s.inside.controller.setBoardTheme('d-2', OTHER.id); });
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect([theme(s)?.name, s.state().look.house!.theme, s.state().look.boards]).toEqual(['Nachtzwaluw', OTHER.id, { 'd-2': OTHER.id }]);
  });
});

describe('a copy of a theme that came as a package', () => {
  const slots = { sfeer: { deviceId: 'living-mood' } };
  /** The package is used here, and somebody begins a theme out of it. */
  async function begun(hub: ReturnType<typeof house> | undefined, icon = 'tune') {
    const s = await start(hub ? { hub } : {});
    await s.take(PACK);
    await s.act(() => s.inside.controller.edit({ type: 'set-theme-slots', themeId: NIGHT.id, slots }));
    await s.act(() => { s.app.panel = 'theme'; });
    await s.act(() => (deepAll(s.panel(), `mh-icon[name="${icon}"]`)[0]!.closest('mh-button') as HTMLElement).click());
    return s;
  }
  const copyOf = (s: Awaited<ReturnType<typeof start>>) => s.state().look.themes.find(({ id }) => id !== NIGHT.id && id.startsWith('t-'));
  const save = async (s: Awaited<ReturnType<typeof start>>) => { await s.press(s.panel(), s.t('adjust.save')); return copyOf(s)!.id; };

  test.each(['tune', 'category', 'code'])('draws its tiles as that theme does from the first moment it is tried out (%s)', async (icon) => {
    const s = await begun(house(), icon);
    expect([(s.app as unknown as { draftLook: ThemeFile }).draftLook.id === NIGHT.id, s.drawn()]).toEqual([false, 'Maanring']);
    await s.act(() => { s.app.panel = 'none'; });
    expect([copyOf(s), s.drawn()]).toEqual([undefined, 'Maanring']);
  });

  test.each(['in a house', 'in a browser of its own'])('keeps what that chose for its tiles, what it follows and its devices (%s)', async (where) => {
    const s = await begun(where === 'in a house' ? house() : undefined);
    const id = await save(s);
    const { look, layout: { themeSlots } } = s.state();
    const { items, themes } = s.panel().templates!.library.list();
    expect([s.drawn(), themes[id], look.live!.themes![id], themeSlots![id]]).toEqual(['Maanring', { kinds: { light: RING }, items: [], files: [] }, LIVE, slots]);
    // the template itself is there once
    expect(items.map((one) => one.id)).toEqual([RING]);
  });

  test('is never without them on the page while the house has not said yes to it', async () => {
    const hub = house();
    const s = await begun(hub);
    const { change } = hub.library;
    let answer = (): void => {};
    vi.spyOn(hub.library, 'change').mockImplementation(async (ops) => { await new Promise<void>((done) => { answer = done; }); return change(ops); });
    const id = await save(s);
    expect([s.panel().templates!.library.list().themes[id], s.drawn()]).toEqual([undefined, 'Maanring']);
    await s.act(answer);
    expect([s.panel().templates!.library.list().themes[id]?.kinds, s.drawn()]).toEqual([{ light: RING }, 'Maanring']);
  });

  test('says so when the house does not take them, and can try again', async () => {
    const hub = house();
    const s = await begun(hub);
    const no = vi.spyOn(hub.library, 'change').mockResolvedValue({ ok: false, error: 'unreachable' });
    const id = await save(s);
    expect([s.told(), s.drawn()]).toEqual([expect.stringContaining(s.t('theme.copyTemplates')), 'none']);
    no.mockRestore();
    await s.press(deep(s.app, 'mh-snackbar'), s.t('files.again'));
    expect([s.panel().templates!.library.list().themes[id]?.kinds, s.drawn()]).toEqual([{ light: RING }, 'Maanring']);
  });

  test('allows nothing that waits for a yes', async () => {
    const hub = house();
    const s = await begun(hub);
    await s.act(() => hub.library.change([{ revoke: RING }]));
    expect(s.drawn()).toBe('waiting');
    await save(s);
    expect([s.drawn(), hub.library.list().items[0]!.waiting]).toEqual(['waiting', true]);
  });

  test('stays whole when that theme goes, and when it comes back', async () => {
    const hub = house();
    const s = await begun(hub);
    const id = await save(s);
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: [] });
    expect([theme(s), s.drawn(), hub.library.list().themes[id]?.kinds]).toEqual([undefined, 'Maanring', { light: RING }]);
    await s.press(deep(s.app, 'mh-snackbar'), s.t('edit.undo'));
    await settle(s.app);
    expect([theme(s)?.name, s.drawn(), hub.library.list().themes]).toEqual(['Nachtzwaluw', 'Maanring', {
      [id]: { kinds: { light: RING }, items: [], files: [] }, [NIGHT.id]: { kinds: { light: RING }, items: [RING], files: ['maan'] },
    }]);
    // and with the copy gone the package goes as it did
    await s.send(s.panel(), 'look-remove', { id });
    await s.send(s.panel(), 'pack-remove', { id: NIGHT.id, files: ['maan'] });
    expect([hub.library.list().items, hub.library.list().themes, s.names()]).toEqual([[], {}, []]);
  });
});

test('to share a theme the panel can ask what this house calls things, and which templates a tile has itself', async () => {
  const s = await start({ hub: house() });
  await s.act(() => { s.app.panel = 'theme'; });
  const { packs } = s.panel();
  const { rooms, devices, zones } = packs!.names();
  expect([rooms.length > 0, devices.includes(s.inside.ctx.store.getDevice('living-ceiling')!.name), zones.length >= rooms.length, rooms.includes(s.t('rooms.none'))]).toEqual([true, true, true, false]);
  // of the dashboards only what somebody called them: the names of the app itself stand in any text
  expect(packs!.names().dashboards).toEqual(['Boven']);
  await s.act(() => s.inside.controller.edit({ type: 'set-dashboard', dashboardId: 'd-2', name: ' overzicht', icon: null }));
  expect(packs!.names().dashboards).toEqual([]);
  expect(packs!.tiles()).toEqual(new Map());
  await s.act(() => s.inside.controller.edit({ type: 'set-tile', dashboardId: OVERVIEW_ID, tileId: 't-lamp', patch: { template: { use: RING } } }));
  expect(packs!.tiles()!.get(RING)).toBe(1);
});

/** The documents of a real hub, with a tablet at home that has them at once and phones that come through the door; `door`: what went through it. */
function hubOf() {
  const pairing = createPairing({ load: () => [], save: () => {}, now: () => Date.now(), token: () => randomBytes(32).toString('base64url'), code: () => '100001', fingerprint: (token) => createHash('sha256').update(token).digest('hex') });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  layouts.put(0, { layouts: { [HOMEY_ID]: layout() }, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const templates = createSharedTemplates({
    ...templateShelves(), themes: () => looks.get().themes.map(({ id }) => id), used: () => usedByTiles(Object.values(layouts.get().layouts)),
    lookOf: (id) => { const file = looks.get().themes.find((one) => one.id === id); return file ? lookMark(file) : null; },
  });
  const documents = createDocuments({ layouts, looks, widgets: createSharedWidgets({ load: () => undefined, save: () => {} }), templates });
  const door = createDoor({ pairing, documents, now: () => Date.now(), boot: 'b-1' });
  const went: string[] = [];
  let hear: (now: LooksDoc) => void = () => {};
  looks.subscribe(() => hear(looks.get()));
  const { withoutTheme: _own, looksChanged: _too, pause: _still, ...library } = pageTemplates({ ...templates, reread: () => {} }, 'browser');
  const tablet = {
    state: { takes: true, layout: layout() }, doc: () => looks.get(), library: { ...library, where: () => 'house' } as TemplateLibrary,
    onLooks: (listener: (now: LooksDoc) => void) => { hear = listener; listener(looks.get()); },
    sendLooks: vi.fn(async (ops: LookOp[]): Promise<boolean> => 'doc' in documents.looksOps('edit', ops)),
  };
  /** The page of a phone away, with a browser of its own. */
  async function phone() {
    const paired = pairing.redeemAway(pairing.openAwayCode('edit').code, 'Telefoon');
    if (!paired.ok) throw new Error('not paired');
    const storage = plainStorage();
    keepAwayPairing(storage as unknown as Storage, HOMEY_ID, paired.token);
    createLocalConfigStore(storage as unknown as Storage).save({ ...memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' }).stored() });
    const synced = createSynced(storage as unknown as Storage, HOMEY_ID, {
      fetch: async (_url, init) => { went.push(init!.body as string); return new Response(JSON.stringify(await door.handle(JSON.parse(init!.body as string)))); },
      setTimeout: (fn, ms) => setTimeout(fn, ms / 200), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(),
    });
    stops.push(() => synced.link.sleep());
    const files = fakeFiles([]);
    files.say({ mayChange: false });
    const s = await start({ files, library: synced.templates, more: { synced, configStore: synced.configStore, looksStore: createLooksStore(storage) } });
    await vi.waitFor(async () => { await settle(s.app); expect([synced.templates.why(), s.state().look.role]).toEqual([null, 'edit']); });
    return s;
  }
  return { layouts, looks, templates, documents, went, tablet, phone };
}

describe('a real house', () => {
  test('through the door: the phone that took it in shows it at once, the tablet at home after a yes there, and no file went along', async () => {
    const hub = hubOf();
    const tablet = await start({ hub: hub.tablet });
    const phone = await hub.phone();
    await phone.take(PACK);
    await vi.waitFor(() => { expect(phone.told()).toContain(phone.t('pack.in.doneAway', { name: 'Nachtzwaluw' })); });
    await settle(tablet.app);
    expect([phone.state().look.house!.theme, tablet.state().look.house!.theme]).toEqual([NIGHT.id, NIGHT.id]);
    expect([phone.drawn(), tablet.drawn()]).toEqual(['Maanring', 'waiting']);
    expect([phone.names(), phone.files.add.mock.calls, hub.went.filter((body) => body.includes('"bytes"') || body.includes('<svg'))]).toEqual([[], [], []]);
    const { id, rev } = hub.templates.get().items[0]!;
    expect(await hub.tablet.library.change([{ consent: { id, rev } }])).toEqual({ ok: true });
    await settle(tablet.app);
    await vi.waitFor(async () => { await settle(phone.app); expect(works(phone.panel().templates!.library.list().items[0]!)).toBe(true); });
    expect([phone.drawn(), tablet.drawn()]).toEqual(['Maanring', 'Maanring']);
  });

  test('that a page of 1.8.1 changes something in keeps the package, what it follows and its places', async () => {
    const hub = hubOf();
    const tablet = await start({ hub: hub.tablet });
    await tablet.take(PACK);
    const now = hub.layouts.get();
    const house = { ...now.layouts[HOMEY_ID]!, themeSlots: { [NIGHT.id]: { sfeer: { deviceId: 'living-mood' } } } };
    hub.layouts.put(now.revision, { layouts: { [HOMEY_ID]: house }, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
    const before = structuredClone(hub.templates.get());
    expect(before.themes[NIGHT.id]).toMatchObject({ items: [RING], files: ['maan'] });
    // it gives a dashboard another name, and changes a colour of the theme
    const older = asOlderPage(hub.layouts.get().layouts[HOMEY_ID]!);
    older.dashboards[1]!.name = 'Zolder';
    expect(hub.documents.putLayouts('edit', { base: hub.layouts.get().revision, layouts: { [HOMEY_ID]: older }, sectionSeeds: {}, knows: KNOWS_1_8_1 })).toMatchObject({ ok: true });
    const { format: _format, app: _app, ...plain } = NIGHT;
    expect(hub.documents.looksOps('edit', [{ save: { ...plain, format: 1, values: { both: { 'page-bg': '#f6d5d5' } } } }, { house: { theme: NIGHT.id } }])).toHaveProperty('doc');
    await settle(tablet.app);
    const layoutNow = hub.layouts.get().layouts[HOMEY_ID]!;
    expect([layoutNow.dashboards[1]!.name, layoutNow.themeSlots, hub.looks.get().live, hub.looks.get().takenIn]).toEqual(['Zolder', house.themeSlots, { themes: { [NIGHT.id]: LIVE } }, [NIGHT.id]]);
    expect([hub.templates.get(), tablet.drawn()]).toEqual([before, 'Maanring']);
  });
});

describe('on the safe page', () => {
  test('nothing of a package is to be seen: no template, nothing that follows the house, no file and nothing that moves', async () => {
    const s = await start();
    await s.take(PACK);
    expect([s.drawn(), s.inside.ctx.files!.find('asset:maan', 'icon') !== null, document.documentElement.style.getPropertyValue('--page-bg')]).toEqual(['Maanring', true, expect.any(String)]);
    s.app.remove();
    window.location.hash = '#veilig';
    const safe = await start({ files: s.files, config: s.config });
    expect([safe.drawn(), safe.inside.ctx.files!.find('asset:maan', 'icon'), safe.app.style.getPropertyValue('--own-play'), (safe.app as unknown as { live: { shown(): unknown } }).live.shown()]).toEqual(['safe', null, '', null]);
  });

  test('the rescue of the hub puts the house in the plain look and holds every template', async () => {
    const hub = house();
    const s = await start({ hub });
    await s.take(PACK);
    await s.act(() => s.inside.controller.adoptHubLooks({ ...hub.doc(), rescue: 1, house: { theme: 'rustig', seed: null, mode: 'auto' } }));
    expect([s.state().look.house!.theme, s.drawn() === 'Maanring']).toEqual(['rustig', false]);
  });
});
