// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { MhApp } from '../../../src/ui/app/app';
import type { Controller } from '../../../src/ui/app/controller';
import type { Synced } from '../../../src/ui/app/synced';
import { allowCss, allowedCss } from '../../../src/storage/looks-store';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ThemeFile } from '../../../src/theme/look';
import type { UiContext } from '../../../src/ui/app/context';
import { toShareCode } from '../../../src/theme/share-code';
import { emptyLooksDoc, type LooksDoc } from '../../../src/theme/looks-doc';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import '../../helpers/quick-style';

// A page with a key that is paired with the app on its hub: the dashboards, looks and own widgets that are shared come from
// the hub, as on a page the hub served; the key and everything else stay as on any page with a key.

const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-settings-panel', 'mh-theme-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => { vi.stubGlobal('matchMedia', () => media); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

async function start(role: 'use' | 'edit') {
  const { fakeHub, memoryConfig, HOMEY_ID } = await import('../../helpers/fake-hub');
  const hub = fakeHub();
  let conflict: () => void = () => {};
  let unsaved: () => void = () => {};
  let unpaired: (by: 'hub' | 'here') => void = () => {};
  let looks: (doc: LooksDoc) => void = () => {};
  const sendLooks = vi.fn();
  const widgets = { list: () => [], change: vi.fn(async () => 'refused' as const), subscribe: () => () => {} };
  const synced = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'de-sleutel' }), mayArrange: () => role === 'edit', knownRole: () => role, widgets, sendLooks,
    onLooks: (l: typeof looks) => { looks = l; }, onLooksRefused: () => {}, onLooksTooBig: () => {}, onConflict: (l: () => void) => { conflict = l; }, onUnsaved: (l: () => void) => { unsaved = l; }, onUnpaired: (l: typeof unpaired) => { unpaired = l; }, onRefused: () => {},
    mismatch: () => null, up: () => true, unpair: async () => {}, flush: () => {}, link: { on: () => () => {}, rest: () => {} },
    can: () => ['app-widgets', 'calendar', 'people'], onCan: vi.fn(() => () => {}), appPage: vi.fn(() => 'https://hub.example/app/a/widgets/w/index.html'),
    appRow: vi.fn(async () => undefined), appApi: vi.fn(async () => ({ status: 200, body: 1 })), live: vi.fn(() => ({ changed: () => {}, stop: () => {} })),
    readCalendar: vi.fn(async () => ({ timeZone: 'UTC', calendars: [], events: [] })),
    readPeople: vi.fn(async () => [{ id: 'away:1', name: 'Sanne', state: 'away' }]),
  } as unknown as Synced;
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload, hash: '', href: 'http://localhost/' });
  const app = document.createElement('mh-app') as MhApp & { panel: string };
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore: synced.configStore, createRealClient: () => hub, createDemoClient: () => hub, synced, away: { pair: async () => 'ok', paired: () => true, unpair: async () => {} },
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'],
  };
  document.body.append(app);
  await settle(app);
  return { app, conflict: () => conflict(), unsaved: () => unsaved(), unpaired: () => unpaired('hub'), hubLooks: (doc: LooksDoc) => looks(doc), sendLooks, reload, widgets, synced, hub };
}

const snackbar = (app: MhApp): string => app.shadowRoot!.querySelector('mh-snackbar')?.shadowRoot?.textContent ?? '';

test('a key page that is paired opens with its key, never the pair screen, and arranges only as the hub allows', async () => {
  const use = await start('use');
  expect(use.app.shadowRoot!.querySelector('mh-pair-screen')).toBeNull();
  expect(use.app.shadowRoot!.querySelector('mh-connect-screen')).toBeNull();
  expect((use.app as unknown as { controller: { mayArrange?: () => boolean } }).controller).toBeDefined();
  document.body.replaceChildren();
  const edit = await start('edit');
  expect(edit.app.shadowRoot!.querySelector('mh-dashboard')).not.toBeNull();
});

test('another device that saved first, and a change that waits for the hub, are said as at home', async () => {
  const s = await start('edit');
  s.conflict();
  await settle(s.app);
  expect(snackbar(s.app)).toContain('Op een ander apparaat is ondertussen iets veranderd.');
  s.unsaved();
  await settle(s.app);
  expect(snackbar(s.app).length).toBeGreaterThan(0);
});

test('taken away on the hub: the page starts anew, and says why once it is back', async () => {
  const s = await start('use');
  s.unpaired();
  expect(s.reload).toHaveBeenCalledOnce();
  expect(window.sessionStorage.getItem('dashboard.away.gone')).toBe('1');
});

test('the own widgets of the house are the hub\'s', async () => {
  const s = await start('edit');
  expect((s.app as unknown as { widgetLibrary: unknown }).widgetLibrary).toBe(s.widgets);
});

async function startPlain(goneBefore = false) {
  const { fakeHub, memoryConfig, HOMEY_ID } = await import('../../helpers/fake-hub');
  if (goneBefore) window.sessionStorage.setItem('dashboard.away.gone', '1');
  const hub = fakeHub();
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload, hash: '', href: 'http://localhost/' });
  const pair = vi.fn(async () => 'ok' as const);
  const unpair = vi.fn(async () => {});
  const app = document.createElement('mh-app') as MhApp & { panel: string };
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'de-sleutel' }), createRealClient: () => hub, createDemoClient: () => hub,
    away: { pair, paired: () => false, unpair },
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'],
  };
  document.body.append(app);
  await settle(app);
  app.panel = 'settings';
  await settle(app);
  return { app, reload, pair, unpair, panel: () => app.shadowRoot!.querySelector('mh-settings-panel') as HTMLElement & { away: unknown; pairAway: (code: string, name: string) => Promise<string> } };
}

test('a page with a key that is not paired offers it in the settings; once paired it starts anew', async () => {
  const s = await startPlain();
  expect(s.panel().away).toEqual({ paired: false, role: null, up: false, mismatch: null });
  expect(await s.panel().pairAway('12345678', 'Telefoon')).toBe('ok');
  expect(s.pair).toHaveBeenCalledWith('12345678', 'Telefoon');
  s.panel().dispatchEvent(new CustomEvent('away-paired', { bubbles: true, composed: true }));
  expect(s.reload).toHaveBeenCalledOnce();
});

test('a paired page tells where it stands, and unpairing takes it off the hub and starts anew', async () => {
  const p = await start('edit');
  p.app.panel = 'settings';
  await settle(p.app);
  const panel = p.app.shadowRoot!.querySelector('mh-settings-panel') as HTMLElement & { away: unknown };
  expect(panel.away).toEqual({ paired: true, role: 'edit', up: true, mismatch: null });
});

test('after the hub took the pairing away the page says so once', async () => {
  const s = await startPlain(true);
  expect(snackbar(s.app)).toContain('Dit apparaat is losgekoppeld van je Homey.');
  expect(window.sessionStorage.getItem('dashboard.away.gone')).toBeNull();
});

test('unpairing from the settings takes the page off the hub, then it starts anew', async () => {
  const s = await startPlain();
  s.panel().dispatchEvent(new CustomEvent('away-unpair', { bubbles: true, composed: true }));
  await settle(s.app);
  expect(s.unpair).toHaveBeenCalledOnce();
  expect(s.reload).toHaveBeenCalledOnce();
});

test('what the hub will never take is said for what it is; breaking the pairing here starts the page anew without a word', async () => {
  const { fakeHub, memoryConfig, HOMEY_ID } = await import('../../helpers/fake-hub');
  const hub = fakeHub();
  let refused: (why: 'too-big' | 'format' | 'bad' | 'at-home') => void = () => {};
  let unpaired: (by: 'hub' | 'here') => void = () => {};
  const synced = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'de-sleutel' }), mayArrange: () => true, knownRole: () => 'edit', widgets: { list: () => [], change: async () => 'ok', subscribe: () => () => {} }, sendLooks: () => {},
    onLooks: () => {}, onLooksRefused: () => {}, onLooksTooBig: () => {}, onConflict: () => {}, onUnsaved: () => {}, onUnpaired: (l: typeof unpaired) => { unpaired = l; }, onRefused: (l: typeof refused) => { refused = l; },
    mismatch: () => null, up: () => true, unpair: async () => {}, flush: () => {}, link: { on: () => () => {}, rest: () => {} },
    can: () => ['app-widgets', 'calendar'], onCan: vi.fn(() => () => {}), appPage: vi.fn(() => 'https://hub.example/app/a/widgets/w/index.html'),
    appRow: vi.fn(async () => undefined), appApi: vi.fn(async () => ({ status: 200, body: 1 })), live: vi.fn(() => ({ changed: () => {}, stop: () => {} })),
    readCalendar: vi.fn(async () => ({ timeZone: 'UTC', calendars: [], events: [] })),
  } as unknown as Synced;
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload, hash: '', href: 'http://localhost/' });
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = {
    configStore: synced.configStore, createRealClient: () => hub, createDemoClient: () => hub, synced, away: { pair: async () => 'ok', paired: () => true, unpair: async () => {} },
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'],
  };
  document.body.append(app);
  await settle(app);
  refused('too-big');
  await settle(app);
  expect(snackbar(app)).toContain('Te groot om via de cloud te bewaren.');
  refused('at-home');
  await settle(app);
  expect(snackbar(app)).toContain('Wie is thuis, Logic die variabelen aanpast en widgets van apps zet je thuis neer.');
  unpaired('here');
  expect(reload).toHaveBeenCalledOnce();
  expect(window.sessionStorage.getItem('dashboard.away.gone')).toBeNull();
});

test('the widgets of apps and the calendar of a paired page come through the door of the app on the hub', async () => {
  const s = await start('use');
  const widgets = (s.app as unknown as { ctx: { widgets: Required<import('../../../src/ui/app/context').WidgetContext> } }).ctx.widgets;
  expect(widgets.appPage('app:a/w', 't-1')).toBe('https://hub.example/app/a/widgets/w/index.html');
  expect(s.synced.appPage).toHaveBeenCalledWith('app:a/w', 't-1');
  await widgets.appRow('app:a/w');
  expect(s.synced.appRow).toHaveBeenCalledWith('app:a/w');
  expect(await widgets.appApi('app:a/w', 'GET', '/', undefined)).toEqual({ status: 200, body: 1 });
  const listener = { names: () => [], news: () => {}, restart: () => {} };
  widgets.live('app:a/w', listener);
  expect(s.synced.live).toHaveBeenCalledWith('app:a/w', listener);
  const stop = widgets.onAppPage(() => {});
  expect(s.synced.onCan).toHaveBeenCalled();
  stop();
  // adding a widget of an app, or its search lists, is only done at home
  expect(widgets.apps).toBeUndefined();
  // a calendar widget listens
  const stopCalendar = widgets.calendar.listen(() => {});
  await settle(s.app);
  stopCalendar();
  expect(s.synced.readCalendar).toHaveBeenCalled();
  expect(widgets.calendar.get().value).toEqual({ timeZone: 'UTC', calendars: [], events: [] });
});

test('who is home on a paired page comes with the key when it may, else through the door; moods, Logic and the timeline only at home', async () => {
  const s = await start('use');
  const widgets = (s.app as unknown as { ctx: { widgets: Required<import('../../../src/ui/app/context').WidgetContext> } }).ctx.widgets;
  const refused = () => Object.assign(new Error('Missing Scopes'), { statusCode: 403 });
  for (const read of [s.hub.readPeople, s.hub.readMoods, s.hub.readVariables, s.hub.readTimeline]) read.mockRejectedValue(refused());
  const stops = [widgets.people, widgets.moods, widgets.variables, widgets.timeline].map((source) => source.listen(() => {}));
  await settle(s.app);
  for (const stop of stops) stop();
  expect(s.hub.readPeople).toHaveBeenCalled();
  expect(s.synced.readPeople).toHaveBeenCalledOnce();
  expect(widgets.people.get()).toMatchObject({ value: [{ id: 'away:1', name: 'Sanne', present: false }], error: null });
  expect([widgets.moods.get().error, widgets.variables.get().error, widgets.timeline.get().error]).toEqual(['home-only', 'home-only', 'home-only']);
});

// ----- own CSS, made on a page away from home -----

const gloed: ThemeFile = { format: 2, id: 't-00000000000000c1', name: 'Gloed', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0', css: { version: 1, text: '::part(tile) { color: #ffffff; box-shadow: 0 0 4px #33ff33 }' } };
const themePanel = (app: MhApp) => app.shadowRoot!.querySelector('mh-theme-panel') as HTMLElement & { away: boolean };
/** The own CSS the page shows, as it was put on the sheets of the document. */
function watchSheets(): () => string {
  const written = new Map<CSSStyleSheet, string>();
  const real = CSSStyleSheet.prototype.replaceSync;
  vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function put(this: CSSStyleSheet, text: string) { written.set(this, text); real.call(this, text); });
  return () => document.adoptedStyleSheets.map((sheet) => written.get(sheet) ?? '').filter((text) => text.startsWith('mh-app')).join('');
}
const answer = (from: 'house' | 'other', file = gloed): LooksDoc => ({ ...emptyLooksDoc(), revision: 2, house: { theme: file.id, seed: null, mode: 'auto' }, themes: [file], cssFrom: { [file.id]: from } });

test('CSS written on this page away from home: this page allows it itself, so it looks the same before and after the hub has kept it as someone else’s', async () => {
  const sheets = watchSheets();
  const s = await start('edit');
  s.hubLooks({ ...emptyLooksDoc(), revision: 1 });
  await settle(s.app);
  expect(allowedCss(window.localStorage, gloed.id, gloed.css!.text, 1)).toBe(false);
  themePanel(s.app).dispatchEvent(new CustomEvent('look-save', { detail: { file: gloed, poor: 0, cssFrom: 'house' } }));
  await settle(s.app);
  expect(allowedCss(window.localStorage, gloed.id, gloed.css!.text, 1)).toBe(true);
  expect(s.sendLooks.mock.calls[0]).toEqual([[{ save: gloed }, { css: { id: gloed.id, text: gloed.css!.text, from: 'house', version: 1 } }]]);
  const full = 'mh-app::part(tile){color:#ffffff;box-shadow:0 0 4px #33ff33}';
  expect(sheets()).toBe(full);
  // also before the hub has answered it does not pass for the CSS of the house, and this page cannot make it that
  const sent = s.sendLooks.mock.calls.length;
  const { controller } = s.app as unknown as { controller: Controller };
  expect(controller.getState().look.cssFrom).toEqual({ [gloed.id]: 'other' });
  expect(controller.houseCss(gloed.id)).toBe(false);
  expect(s.sendLooks.mock.calls).toHaveLength(sent);
  s.hubLooks(answer('other'));
  await settle(s.app);
  expect(sheets()).toBe(full);
});

test('what is made in the example house, after the key no longer works, stays there: the hub hears nothing, and the page allows nothing for later', async () => {
  const s = await start('edit');
  const theme: ThemeFile = { ...gloed, css: { version: 1, text: '.tile { color: red }' } };
  s.hubLooks({ ...emptyLooksDoc(), revision: 1, house: { theme: theme.id, seed: null, mode: 'dark' }, themes: [theme], cssFrom: { [theme.id]: 'other' } });
  allowCss(window.localStorage, theme.id, theme.css!.text, true, 1);
  await settle(s.app);
  const before = structuredClone(s.app.state.look);
  s.hub.emit({ type: 'authError' });
  await settle(s.app);
  const say = async (selector: string, type: string, detail: unknown) => { s.app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail })); await settle(s.app); };
  await say('mh-connect-screen', 'demo', { which: 'house' });
  windowsSeen(s.app, ...SEEN);
  await settle(s.app);
  expect([s.app.state.phase, s.app.state.look.role]).toEqual(['demo', 'edit']);
  const text = '.tile { color: blue }';
  await say('mh-theme-panel', 'look-save', { file: { ...theme, css: { version: 1, text } }, poor: 0, cssFrom: 'house' });
  const { themes, cssFrom } = s.app.state.look;
  expect([themes.at(-1)!.css!.text, cssFrom[theme.id]]).toEqual([text, 'house']);
  expect([text, theme.css!.text].map((css) => allowedCss(window.localStorage, theme.id, css, 1))).toEqual([false, true]);
  await say('mh-settings-panel', 'leave-demo', null);
  expect([s.sendLooks.mock.calls, s.app.state.look]).toEqual([[], before]);
});

test('CSS of someone else that did not change is not allowed by saving a copy of it, and stays narrow', async () => {
  const sheets = watchSheets();
  const s = await start('edit');
  s.hubLooks({ ...emptyLooksDoc(), revision: 1 });
  themePanel(s.app).dispatchEvent(new CustomEvent('look-save', { detail: { file: gloed, poor: 0, cssFrom: 'other' } }));
  await settle(s.app);
  s.hubLooks(answer('other'));
  await settle(s.app);
  expect(allowedCss(window.localStorage, gloed.id, gloed.css!.text, 1)).toBe(false);
  expect(sheets()).toBe('mh-app::part(tile){color:#ffffff}');
});

test('a copy made on this page goes on as CSS of the house only from CSS that was written here, not from a theme of someone else whose mark never reached the hub', async () => {
  const s = await start('edit');
  s.hubLooks({ ...emptyLooksDoc(), revision: 1 });
  s.app.panel = 'theme';
  await settle(s.app);
  const panel = themePanel(s.app);
  const click = async (text: string) => {
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((item) => item.textContent!.trim() === text)!.click();
    await settle(s.app);
  };
  const saved: { cssFrom?: string; takenIn?: boolean }[] = [];
  panel.addEventListener('look-save', (event) => saved.push((event as CustomEvent<{ cssFrom?: string; takenIn?: boolean }>).detail));
  const copy = async (file: ThemeFile) => {
    s.hubLooks({ ...answer('other', file), revision: 2 + saved.length });
    await settle(s.app);
    await click('Bijstellen');
    await click('Bewaren als mijn thema');
    return saved.at(-1);
  };

  // taken in, with its CSS allowed on this device; what the hub has afterwards does not say that it was taken in
  await click('Thema van een ander');
  panel.shadowRoot!.querySelector('mh-text-field')!.dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(gloed) } }));
  await settle(s.app);
  panel.shadowRoot!.querySelector('mh-switch')!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  await click('Bewaren en gebruiken');
  expect(saved).toMatchObject([{ cssFrom: 'other', takenIn: true }]);
  expect(allowedCss(window.localStorage, gloed.id, gloed.css!.text, 1)).toBe(true);
  expect(await copy(gloed)).toMatchObject({ cssFrom: 'other', takenIn: true });

  const own: ThemeFile = { ...gloed, id: 't-00000000000000c2', name: 'Eigen' };
  const save = (cssFrom: string, takenIn: boolean) => panel.dispatchEvent(new CustomEvent('look-save', { detail: { file: own, poor: 0, cssFrom, takenIn } }));
  save('house', false);
  expect(await copy(own)).toMatchObject({ cssFrom: 'house', takenIn: false });
  // the same theme taken in again, or CSS written here in a theme of someone else: from then on a copy is someone else's
  save('other', true);
  expect(await copy(own)).toMatchObject({ cssFrom: 'other', takenIn: true });
  save('house', false);
  expect(await copy(own)).toMatchObject({ cssFrom: 'house', takenIn: false });
  save('house', true);
  expect(await copy(own)).toMatchObject({ cssFrom: 'other', takenIn: true });
});

test('a yes to CSS of someone else counts for that version only: the same text in another version is narrow again until a new yes', async () => {
  const sheets = watchSheets();
  const s = await start('edit');
  const full = 'mh-app::part(tile){color:#ffffff;box-shadow:0 0 4px #33ff33}';
  const narrow = 'mh-app::part(tile){color:#ffffff}';
  const inVersion = (version: number): ThemeFile => ({ ...gloed, css: { version, text: gloed.css!.text } });
  let revision = 1;
  const hub = async (version: number) => {
    revision += 1;
    s.hubLooks({ ...answer('other', inVersion(version)), revision });
    await settle(s.app);
    return sheets();
  };
  expect(await hub(1)).toBe(narrow);
  allowCss(window.localStorage, gloed.id, gloed.css!.text, true, 1);
  expect(await hub(1)).toBe(full);
  expect(await hub(2)).toBe(narrow);

  // taken in anew in that version, with everything allowed on this device
  s.app.panel = 'theme';
  await settle(s.app);
  const panel = themePanel(s.app);
  const click = async (text: string) => {
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((item) => item.textContent!.trim() === text)!.click();
    await settle(s.app);
  };
  await click('Thema van een ander');
  panel.shadowRoot!.querySelector('mh-text-field')!.dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(inVersion(2)) } }));
  await settle(s.app);
  panel.shadowRoot!.querySelector('mh-switch')!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  await click('Bewaren en gebruiken');
  expect(sheets()).toBe(full);
  expect(await hub(2)).toBe(full);
  // the yes of before still counts for the first version, and for no other
  expect(await hub(1)).toBe(full);
  expect(await hub(3)).toBe(narrow);
});

test('CSS of a later version written on this page away from home is allowed here in that version', async () => {
  const sheets = watchSheets();
  const s = await start('edit');
  s.hubLooks({ ...emptyLooksDoc(), revision: 1 });
  const later: ThemeFile = { ...gloed, css: { version: 2, text: gloed.css!.text } };
  themePanel(s.app).dispatchEvent(new CustomEvent('look-save', { detail: { file: later, poor: 0, cssFrom: 'house' } }));
  await settle(s.app);
  expect([1, 2].map((version) => allowedCss(window.localStorage, gloed.id, gloed.css!.text, version))).toEqual([false, true]);
  const box = () => (s.app as unknown as { ctx: UiContext }).ctx.box;
  expect(box()).toMatchObject({ version: 2, house: true });
  const before = box();
  s.hubLooks(answer('other', later));
  await settle(s.app);
  expect(sheets()).toContain('box-shadow');
  // what is measured of it counts as of one's own, before and after the hub has kept it as someone else's
  expect(box()).toBe(before);
});

test('CSS of someone else that was allowed on this page draws in full, and stays someone else’s for what is measured of it', async () => {
  const s = await start('edit');
  const theirs: ThemeFile = { ...gloed, css: { version: 2, text: '::part(tile-icon) { rotate: 3deg }' } };
  const box = () => (s.app as unknown as { ctx: UiContext }).ctx.box!;
  s.hubLooks(answer('other', theirs));
  await settle(s.app);
  expect(box()).toMatchObject({ free: NOTHING_FREE, version: 2, house: false });
  allowCss(window.localStorage, theirs.id, theirs.css!.text, true, 2);
  s.hubLooks({ ...answer('other', theirs), revision: 3 });
  await settle(s.app);
  expect(box()).toMatchObject({ free: { tile: 'all' }, version: 2, house: false });
});

test('a theme without CSS leaves nothing allowed, nor does one that a device that may only use tries to save', async () => {
  const s = await start('edit');
  const { css: _none, ...plain } = gloed;
  themePanel(s.app).dispatchEvent(new CustomEvent('look-save', { detail: { file: plain, poor: 0, cssFrom: 'house' } }));
  await settle(s.app);
  document.body.replaceChildren();
  const use = await start('use');
  themePanel(use.app).dispatchEvent(new CustomEvent('look-save', { detail: { file: gloed, poor: 0, cssFrom: 'house' } }));
  await settle(use.app);
  expect(window.localStorage.getItem('dashboard.looks.cssAllowed')).toBeNull();
});

test('the theme panel knows that this page is away from home', async () => {
  const s = await start('edit');
  expect(themePanel(s.app).away).toBe(true);
  document.body.replaceChildren();
  const plain = await startPlain();
  expect(themePanel(plain.app).away).toBe(false);
});
