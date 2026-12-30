// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Device } from '../../../src/homey/types';
import type { HubLayout } from '../../../src/layout/types';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import { deepActiveElement, focusables } from '../../../src/ui/parts/focus-trap';
import type { MhGreetingDialog } from '../../../src/ui/panels/greeting-dialog';
import type { MhNameIconDialog } from '../../../src/ui/panels/name-icon-dialog';
import type { ValueText } from '../../../src/value-text/types';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import '../../helpers/shadow-focus';
import { cap, device, snapshot } from '../../helpers/build';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, heroSection, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { key } from '../../helpers/mount';
import { buttonIn, pickDevice, words } from '../../helpers/text-house';
import '../../helpers/quick-style';

// Texts with values in the whole app: written in a window, seen on the dashboard, stored and undone.

const EVENING = new Date(2026, 10, 24, 19, 8);

const phoneListeners = new Set<() => void>();
const phoneMedia = {
  matches: false,
  addEventListener: (_type: string, listener: () => void) => { phoneListeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { phoneListeners.delete(listener); },
};
const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-greeting-dialog', 'mh-name-icon-dialog', 'mh-name-icon-dialog:board'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ now: EVENING, toFake: ['Date'] });
  phoneMedia.matches = false;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phoneMedia : media));
  window.localStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const zone = (id: string, name: string) => ({ id, name, parentId: null });
const lamp = (id: string, name: string, on: boolean) => device({ id, name, deviceClass: 'light', caps: [cap('onoff', { title: 'Aan', type: 'boolean', setable: true, value: on })] });
const devices = (): Device[] => [
  lamp('desk', 'Bureaulamp', true), lamp('hall', 'Hanglamp', false),
  device({ id: 'out', name: 'Buiten', zoneId: 'garden', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 11.4, decimals: 1 })] }),
  device({ id: 'accu', name: 'Accu', zoneId: 'garage', deviceClass: 'battery', energy: { cumulative: false, homeBattery: true }, caps: [cap('measure_battery', { title: 'Lading', units: '%', value: 76 })] }),
];
const KNOWN = ['desk', 'hall', 'out', 'accu'];
const light = (id: string, deviceId: string) => tileLayout({ kind: 'switch', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null });
const note = (id: string, settings: Record<string, string>) => tileLayout({ kind: 'widget', id, size: 'wide', widget: 'note', settings });
const house = (): HubLayout => hubLayout([
  overview([
    ownSection('own:a', [light('t-desk', 'desk'), light('t-hall', 'hall')], { name: 'Lampen' }),
    heroSection('hero:main', { main: { deviceId: 'accu', capabilityId: 'measure_battery' }, line: { deviceId: 'out', capabilityId: 'measure_temperature' }, stats: [], name: null }),
    ownSection('own:b', [note('t-note', { text: 'Vuilnis buiten' })], { name: 'Briefje', column: 'right' }),
  ]),
  board('d-1', [], { name: 'Boven' }),
], { known: KNOWN });

async function start({ layout = house(), phone = false, role = 'edit' }: { layout?: HubLayout; phone?: boolean; role?: 'use' | 'edit' } = {}) {
  phoneMedia.matches = phone;
  const hub = fakeHub(snapshot(devices(), { homeyId: HOMEY_ID, scopes: ['homey'], zones: { garden: zone('garden', 'Tuin'), garage: zone('garage', 'Garage') } }));
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout };
  let fromOutside: () => void = () => {};
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: (changed) => { fromOutside = changed; return () => {}; },
    served: {
      pair: async () => 'ok' as const, mayArrange: () => role !== 'use', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const,
    },
  };
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const root = app.shadowRoot!;
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const tap = async (element: HTMLElement) => { element.focus(); element.click(); await settle(app); };
  const press = async (name: string, init: KeyboardEventInit = {}) => { hit(name, init); await settle(app); };
  const trigger = () => deep(app, 'mh-edit-bar').shadowRoot!.querySelector('mh-section-menu')!.shadowRoot!.querySelector<HTMLElement>('.trigger')!;
  return {
    app, hub, config, send, tap, press, trigger,
    settle: () => settle(app),
    /** Goes on with Tab until the focus is on what has that name. */
    tabTo: async (name: string) => {
      for (let i = 0; i < 60 && nameOf(deepActiveElement()) !== name; i += 1) await press('Tab');
      expect(nameOf(deepActiveElement())).toBe(name);
    },
    /** Types a text, without what its letters bring up. */
    write: async (typed: string) => { type(deepActiveElement() as HTMLTextAreaElement, typed); await settle(app); },
    /** Another device stored another layout. */
    outside: async (next: HubLayout) => { config.stored().layouts = { [HOMEY_ID]: next }; fromOutside(); await settle(app); },
    dashboard: () => deep(app, 'mh-dashboard'),
    /** What stands above the dashboard. */
    heading: () => words(deep(app, 'mh-header').shadowRoot!.querySelector('h1')),
    stored: () => config.stored().layouts[HOMEY_ID]!.dashboards,
    edit: () => send(deep(app, 'mh-rail'), 'toggle-edit'), done: () => send(deep(app, 'mh-edit-bar'), 'done'), undo: () => send(deep(app, 'mh-edit-bar'), 'undo'),
    go: (id: string) => send(deep(app, 'mh-dashboard'), 'navigate', { to: `board:${id}` }),
    /** One of the menu of the dashboard, chosen in it. */
    choose: async (name: string) => {
      await tap(trigger());
      await tap(deepAll(deep(app, 'mh-edit-bar'), '[role="menuitem"]').find((one) => words(one) === name)!);
    },
    greeting: () => root.querySelector('mh-greeting-dialog') as MhGreetingDialog,
    /** The window for the name of a section, not that of a dashboard. */
    naming: () => root.querySelector('mh-name-icon-dialog:not(.board)') as MhNameIconDialog,
    /** The title of every section on the page, with what stands beside it. */
    titles: () => deepAll(deep(app, 'mh-dashboard'), 'mh-section').map((section) => ['.title', '.count'].map((part) => words(section.shadowRoot!.querySelector(part)))),
    openSection: (sectionId: string | null) => send(deep(app, 'mh-dashboard'), 'open-section-dialog', { sectionId, column: 'left' }),
    openHero: () => send(deep(app, 'mh-dashboard'), 'open-hero', { sectionId: 'hero:main' }),
    hero: () => deep(app, 'mh-hero').shadowRoot!,
    openNote: () => send(deep(app, 'mh-dashboard'), 'open-tile', { tileId: 't-note' }),
    note: () => words(deep(app, 'mh-widget-tile').shadowRoot!.querySelector('.text')),
    panel: (name: 'hero' | 'widget') => root.querySelector<HTMLElement>(`mh-${name}-panel`)!,
    narrow: async (phone: boolean) => { phoneMedia.matches = phone; for (const listener of [...phoneListeners]) listener(); await settle(app); },
  };
}

/** Types behind what is there, or where the caret is. */
function type(field: HTMLTextAreaElement | HTMLInputElement, typed: string): void {
  const [from, to] = [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length];
  field.value = field.value.slice(0, from) + typed + field.value.slice(to);
  field.setSelectionRange(from + typed.length, from + typed.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
/** What a screen reader calls it. */
const nameOf = (element: HTMLElement | null): string => element?.getAttribute('aria-label') ?? (words(element) || words((element?.getRootNode() as ShadowRoot | undefined)?.host));
/** A key on what has the focus, with what a browser does of itself when nothing takes it. */
function hit(name: string, init: KeyboardEventInit): void {
  const at = deepActiveElement()!;
  if (key(at, name, init).defaultPrevented) return;
  if (name === 'Enter' && at.localName === 'button') at.click();
  if (name !== 'Tab') return;
  const all = focusables(document.body);
  all[all.indexOf(at) + (init.shiftKey ? -1 : 1)]?.focus();
}
const areaOf = (dialog: HTMLElement): HTMLTextAreaElement => deep(dialog, 'mh-value-text-field').shadowRoot!.querySelector('textarea')!;

const WRITTEN: ValueText = { text: '{greeting}. Buiten {buiten:number}°, accu {accu}', slots: { buiten: { deviceId: 'out' }, accu: { deviceId: 'accu' } } };
const SHOWN = 'Goedenavond. Buiten 11,4°, accu 76%';

describe('the greeting', () => {
  test('is made from the menu of the dashboard by tapping what is in it, with only the words typed, and undone in one step', async () => {
    const s = await start();
    await s.edit();
    await s.choose('Begroeting…');
    const dialog = s.greeting();
    expect([dialog.open, dialog.greeting, dialog.follows]).toEqual([true, null, false]);
    const area = areaOf(dialog);
    const field = deep(dialog, 'mh-value-text-field');
    expect(deepActiveElement()).toBe(area);
    const tool = async (name: string) => { await s.tap(deepAll(field, '.tools button').find((one) => words(one).startsWith(name))!); };
    const write = async (typed: string) => { type(area, typed); await s.settle(); };
    await tool('{greeting}');
    await write('. Buiten ');
    await s.tap(buttonIn(dialog, 'Apparaat toevoegen'));
    await pickDevice(dialog, 'out');
    await s.settle();
    // only the number of it: the choices for the value the caret is put in
    area.setSelectionRange(area.value.length - 1, area.value.length - 1);
    await tool('Aanvullen');
    deepAll(field, '[role="option"]').find((one) => words(one).startsWith(':number}'))!.click();
    await s.settle();
    await write('°, accu ');
    await s.tap(buttonIn(dialog, 'Apparaat toevoegen'));
    await pickDevice(dialog, 'accu');
    await s.settle();
    expect(area.value).toBe(WRITTEN.text);
    await s.tap(buttonIn(dialog, 'Bewaren'));
    expect([dialog.open, s.stored()[0]!.greeting, s.heading()]).toEqual([false, WRITTEN, SHOWN]);
    // back where it was asked for
    expect(deepActiveElement()).toBe(s.trigger());
    await s.undo();
    expect([s.stored()[0]!.greeting, s.heading()]).toEqual([undefined, 'Goedenavond']);
  });

  test('is made with only the keys', async () => {
    const s = await start();
    await s.tabTo('Bewerken');
    await s.press('Enter');
    await s.tabTo('Menu van Overzicht');
    await s.press('Enter');
    await s.press('ArrowDown');
    expect(nameOf(deepActiveElement())).toBe('Begroeting…');
    await s.press('Enter');
    const dialog = s.greeting();
    const area = areaOf(dialog);
    expect([dialog.open, deepActiveElement()]).toEqual([true, area]);
    /** Goes down in the list that is open to the choice that begins so, and takes it. */
    const take = async (begin: string) => {
      const chosen = () => words(deepAll(dialog, '[role="option"][aria-selected="true"]')[0]);
      for (let i = 0; i < 40 && !chosen().startsWith(begin); i += 1) await s.press('ArrowDown');
      expect(chosen()).toContain(begin);
      await s.press('Enter');
    };
    /** The device by itself: the first thing to choose in what its row unfolds. */
    const pick = async (row: string) => {
      await take('Apparaat kiezen…');
      expect(nameOf(deepActiveElement())).toBe('Zoek een apparaat');
      await s.tabTo(row);
      await s.press('Enter');
      await s.press('Tab');
      await s.press('Enter');
      expect(deepActiveElement()).toBe(area);
    };
    await s.write('{gre');
    await take('greeting}');
    await s.write('. Buiten {');
    await pick('BuitenTuin');
    // the arrow of a browser, back in the braces
    area.setSelectionRange(area.value.length - 1, area.value.length - 1);
    await s.press('ArrowDown', { altKey: true });
    await take(':number}');
    await s.write('°, accu {');
    await pick('AccuGarage');
    expect(area.value).toBe(WRITTEN.text);
    await s.tabTo('Bewaren');
    await s.press('Enter');
    expect([dialog.open, s.stored()[0]!.greeting, s.heading(), deepActiveElement()]).toEqual([false, WRITTEN, SHOWN, s.trigger()]);
    await s.press('ArrowLeft');
    expect(nameOf(deepActiveElement())).toBe('Ongedaan maken');
    await s.press('Enter');
    expect([s.stored()[0]!.greeting, s.heading()]).toEqual([undefined, 'Goedenavond']);
  });

  test('of another dashboard says that it follows the Overzicht, and goes back to that', async () => {
    const [first, second] = house().dashboards;
    const s = await start({ layout: hubLayout([{ ...first!, greeting: WRITTEN }, { ...second!, greeting: { text: 'Welterusten' } }], { known: KNOWN }) });
    await s.go('d-1');
    await s.edit();
    await s.choose('Begroeting…');
    const dialog = s.greeting();
    expect([s.heading(), dialog.open, dialog.greeting, dialog.follows, dialog.overview]).toEqual(['Welterusten', true, { text: 'Welterusten' }, true, WRITTEN]);
    await s.tap(buttonIn(dialog, 'Standaard terugzetten'));
    expect([dialog.open, s.stored()[1]!.greeting, s.stored()[0]!.greeting, s.heading()]).toEqual([false, undefined, WRITTEN, SHOWN]);
    await s.undo();
    expect(s.heading()).toBe('Welterusten');
  });

  test('stays what it was when the window is left', async () => {
    const s = await start();
    await s.edit();
    await s.choose('Begroeting…');
    await s.write('Hallo');
    await s.press('Escape');
    expect([s.greeting().open, s.stored()[0]!.greeting, s.heading(), deepActiveElement()]).toEqual([false, undefined, 'Goedenavond', s.trigger()]);
  });

  test('its window goes with the edit mode, and with its dashboard', async () => {
    const s = await start();
    // who only looks at the dashboard has no window in the page
    expect(s.greeting()).toBeNull();
    await s.edit();
    await s.choose('Begroeting…');
    await s.done();
    expect(s.greeting()).toBeNull();
    await s.edit();
    expect(s.greeting()?.open ?? false).toBe(false);
    await s.done();

    await s.go('d-1');
    await s.edit();
    await s.choose('Begroeting…');
    await s.write('Boven');
    // another device takes the dashboard away: what was typed is not for the one that is there now
    await s.outside(hubLayout([house().dashboards[0]!], { known: KNOWN }));
    expect([s.app.state.boardId, s.app.state.editing, s.greeting().open, s.stored()[0]!.greeting]).toEqual(['overview', true, false, undefined]);
  });

  test('is not made on a phone, nor on a device that may only use the dashboard', async () => {
    const s = await start();
    await s.edit();
    await s.choose('Begroeting…');
    await s.write('Hallo');
    // a window that is narrow for a moment puts it aside
    await s.narrow(true);
    expect([s.greeting().hidden, deepAll(s.app, 'mh-edit-bar')]).toEqual([true, []]);
    await s.narrow(false);
    expect([s.greeting().hidden, s.greeting().open, areaOf(s.greeting()).value]).toEqual([false, true, 'Hallo']);
    s.app.remove();
    const user = await start({ role: 'use' });
    await user.edit();
    expect([deepAll(user.app, 'mh-edit-bar'), user.greeting()]).toEqual([[], null]);
  });
});

describe('the name of a dashboard', () => {
  const KNOWN_FIRST = () => hubLayout([house().dashboards[0]!], { known: KNOWN });
  /** The window with what was typed in it, and what keeps it. */
  const typed = async (name: string, dashboard = 'd-1') => {
    const s = await start();
    await s.go(dashboard);
    await s.edit();
    await s.choose('Naam en icoon…');
    const dialog = deep(s.app, 'mh-name-icon-dialog.board') as MhNameIconDialog;
    await s.send(deep(dialog, 'mh-text-field'), 'input', { value: name });
    return { ...s, dialog, keep: () => s.tap(buttonIn(dialog, 'Bewaren')) };
  };

  test('is kept for the dashboard it was typed for', async () => {
    const s = await typed('Zolder');
    // another device adds one meanwhile: that changes nothing here
    await s.outside(hubLayout([...house().dashboards, board('d-2', [], { name: 'Kelder' })], { known: KNOWN }));
    expect([s.dialog.open, s.dialog.heading]).toEqual([true, 'Naam en icoon']);
    await s.keep();
    expect([s.dialog.open, s.stored().map(({ name }) => name)]).toEqual([false, [null, 'Zolder', 'Kelder']]);
  });

  test('that another device takes away meanwhile is for none: the window closes, and the Overzicht keeps its own', async () => {
    const s = await typed('Zolder');
    await s.outside(KNOWN_FIRST());
    expect([s.app.state.boardId, s.app.state.editing, s.dialog.open]).toEqual(['overview', true, false]);
    // also when it was pressed at that very moment
    s.dialog.dispatchEvent(new CustomEvent('confirm', { detail: { kind: 'own', name: 'Zolder', icon: null }, bubbles: true, composed: true }));
    await s.settle();
    expect(s.stored().map(({ name }) => name)).toEqual([null]);
    // the window works again for the one that is there
    await s.choose('Naam en icoon…');
    expect([s.dialog.open, s.dialog.name, s.dialog.namePlaceholder]).toEqual([true, '', 'Overzicht']);
  });

  test('a new one can go on when the dashboard that was open goes', async () => {
    const s = await start();
    await s.go('d-1');
    await s.edit();
    await s.send(deep(s.app, 'mh-rail'), 'new-board');
    const dialog = deep(s.app, 'mh-name-icon-dialog.board') as MhNameIconDialog;
    await s.outside(KNOWN_FIRST());
    expect([dialog.open, dialog.heading]).toEqual([true, 'Nieuw dashboard']);
  });
});

describe('the title of a section', () => {
  const COUNTS = 'Licht: {on} van {count} aan';
  const section = (s: Awaited<ReturnType<typeof start>>) => s.stored()[0]!.sections!.find(({ id }) => id === 'own:a')!;
  const counter = (s: Awaited<ReturnType<typeof start>>) => deepAll(s.naming(), 'mh-switch').find((one) => one.getAttribute('label') === 'Tellertje tonen') as (HTMLElement & { checked: boolean }) | undefined;
  const flip = (s: Awaited<ReturnType<typeof start>>) => s.tap(counter(s)!.shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!);

  test('can have values in it; the name stays for the menus, the counter goes, and all of it is undone in one step', async () => {
    const s = await start();
    expect(s.titles()[0]).toEqual(['Lampen', '1 aan']);
    await s.edit();
    await s.openSection('own:a');
    expect([s.naming().open, areaOf(s.naming()).value]).toEqual([true, 'Lampen']);
    areaOf(s.naming()).select();
    await s.write(COUNTS);
    await s.tap(buttonIn(s.naming(), 'Bewaren'));
    expect([s.naming().open, section(s).name, section(s).title, section(s).counter]).toEqual([false, 'Lampen', { text: COUNTS }, false]);
    expect(s.titles()[0]).toEqual(['Licht: 1 van 2 aan', '']);
    await s.undo();
    expect([section(s).title, section(s).counter, s.titles()[0], s.app.state.canUndo]).toEqual([undefined, undefined, ['Lampen', '1 aan'], false]);
  });

  test('keeps the counter when it is asked for, and can lose it again', async () => {
    const s = await start();
    await s.edit();
    await s.openSection('own:a');
    areaOf(s.naming()).select();
    await s.write(COUNTS);
    expect(counter(s)!.checked).toBe(false);
    await flip(s);
    await s.tap(buttonIn(s.naming(), 'Bewaren'));
    expect([section(s).counter, s.titles()[0]]).toEqual([undefined, ['Licht: 1 van 2 aan', '1 aan']]);
    await s.openSection('own:a');
    expect([areaOf(s.naming()).value, counter(s)!.checked]).toEqual([COUNTS, true]);
    await flip(s);
    await s.tap(buttonIn(s.naming(), 'Bewaren'));
    expect([section(s).counter, s.titles()[0]]).toEqual([false, ['Licht: 1 van 2 aan', '']]);
    await s.openSection('own:a');
    expect(counter(s)!.checked).toBe(false);
    await flip(s);
    await s.tap(buttonIn(s.naming(), 'Bewaren'));
    expect([section(s).counter, s.titles()[0]]).toEqual([undefined, ['Licht: 1 van 2 aan', '1 aan']]);
  });

  test('goes back to a plain name, and the counter comes back with it', async () => {
    const [first, ...rest] = house().dashboards;
    const [own, ...others] = first!.sections!;
    const s = await start({ layout: hubLayout([{ ...first!, sections: [{ ...own!, title: { text: COUNTS }, counter: false }, ...others] }, ...rest], { known: KNOWN }) });
    await s.edit();
    await s.openSection('own:a');
    areaOf(s.naming()).select();
    await s.write('Licht');
    // as many steps as a name took before: what is typed, and Enter
    await s.press('Enter');
    expect(section(s)).toEqual({ ...own!, name: 'Licht', icon: expect.anything() as unknown });
    expect(s.titles()[0]).toEqual(['Licht', '1 aan']);
  });

  test('of a new section can have values at once', async () => {
    const s = await start();
    await s.edit();
    await s.openSection(null);
    await s.write(COUNTS);
    await s.tap(buttonIn(s.naming(), 'Toevoegen'));
    const added = s.stored()[0]!.sections!.at(-1)!;
    expect([added.name, added.title, added.counter]).toEqual(['Licht', { text: COUNTS }, false]);
    expect(s.titles()).toContainEqual(['Licht: 0 van 0 aan', '']);
  });

  test('is only asked so for a section: a dashboard keeps its plain name', async () => {
    const s = await start();
    await s.edit();
    await s.choose('Naam en icoon…');
    const dialog = deep(s.app, 'mh-name-icon-dialog.board');
    expect([deepAll(dialog, 'mh-value-text-field'), deepAll(dialog, 'mh-text-field').some((one) => one.getAttribute('label') === 'Naam')]).toEqual([[], true]);
  });
});

describe('the hero', () => {
  const field = (s: Awaited<ReturnType<typeof start>>, label: string) => deepAll(s.panel('hero'), 'mh-value-text-field').find((one) => one.getAttribute('label') === label)!.shadowRoot!.querySelector('textarea')!;
  const hero = (s: Awaited<ReturnType<typeof start>>) => s.stored()[0]!.sections![1]!.hero!;
  const shown = (s: Awaited<ReturnType<typeof start>>) => ['.title', '.line'].map((part) => words(s.hero().querySelector(part)));
  /** Letter by letter, as somebody types. */
  const spell = async (s: Awaited<ReturnType<typeof start>>, area: HTMLTextAreaElement, typed: string) => { area.focus(); for (const letter of typed) await s.write(letter); await s.press('Tab'); };

  test('has values in its name and its line; what is typed in each of them is one step to undo', async () => {
    const s = await start();
    await s.edit();
    await s.openHero();
    const before = hero(s);
    const usual = shown(s);
    await spell(s, field(s, 'Naam van de blikvanger'), 'Accu om {time}');
    await spell(s, field(s, 'Tekst van de regel'), 'Buiten {line}');
    // up to its first value it was a plain name, which stays for whoever knows no values
    const named = { ...before, name: 'Accu om', nameText: { text: 'Accu om {time}' } };
    expect(hero(s)).toEqual({ ...named, lineText: { text: 'Buiten {line}' } });
    expect(shown(s)).toEqual(['Accu om 19:08', `Buiten ${usual[1]}`]);
    await s.undo();
    expect([hero(s), shown(s)]).toEqual([named, ['Accu om 19:08', usual[1]]]);
    await s.undo();
    expect([hero(s), shown(s), s.app.state.canUndo]).toEqual([before, usual, false]);
  });

  test('loses them when they are cleared', async () => {
    const s = await start();
    await s.edit();
    await s.openHero();
    const before = hero(s);
    for (const label of ['Naam van de blikvanger', 'Tekst van de regel']) {
      await spell(s, field(s, label), 'Om {time}');
      field(s, label).focus();
      field(s, label).select();
      await s.write('');
    }
    expect(hero(s)).toEqual(before);
  });
});

describe('a note', () => {
  const area = (s: Awaited<ReturnType<typeof start>>) => areaOf(s.panel('widget'));
  const spec = (s: Awaited<ReturnType<typeof start>>) => s.stored()[0]!.sections![2]!.tiles[0]!.spec;

  test('has values in its text, also after the page is loaded again; undone in one step, and plain again', async () => {
    const s = await start();
    const plain = spec(s);
    await s.edit();
    await s.openNote();
    expect(area(s).value).toBe('Vuilnis buiten');
    area(s).focus();
    area(s).setSelectionRange(14, 14);
    for (const letter of ' om {time}') await s.write(letter);
    const typed = 'Vuilnis buiten om {time}';
    expect([spec(s), s.note()]).toEqual([{ ...plain, settings: { text: typed }, values: { text: typed } }, 'Vuilnis buiten om 19:08']);
    const layout = s.config.stored().layouts[HOMEY_ID]!;
    await s.undo();
    expect([spec(s), s.note(), s.app.state.canUndo]).toEqual([plain, 'Vuilnis buiten', false]);
    s.app.remove();

    const again = await start({ layout });
    expect(again.note()).toBe('Vuilnis buiten om 19:08');
    await again.edit();
    await again.openNote();
    expect(area(again).value).toBe(typed);
    area(again).focus();
    area(again).select();
    await again.write('Melk halen');
    expect([spec(again), again.note()]).toEqual([{ ...plain, settings: { text: 'Melk halen' } }, 'Melk halen']);
  });
});
