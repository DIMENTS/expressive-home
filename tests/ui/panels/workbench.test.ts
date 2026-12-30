// @vitest-environment happy-dom
import { html, render } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslate, t, type MessageKey } from '../../../src/i18n';
import { COLUMNS_MIN_PX, PHONE_MAX_PX } from '../../../src/ui/breakpoints';
import type { MhWorkbench, WorkbenchDraft, WorkbenchStarter } from '../../../src/ui/panels/workbench';
import '../../../src/ui/panels/workbench';
import type { MhCodeArea } from '../../../src/ui/parts/code-area';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { RED_FLAGS } from '../../../src/widgets/flags';
import { parseWidgetFile, toWidgetCode, type WidgetFile } from '../../../src/widgets/widget-file';
import { problemsOf, type Problem } from '../../../src/widgets/workbench/problems';
import { fileOf, openWork, setAbout, setCode, setFile, type Work, type WorkTab } from '../../../src/widgets/workbench/work';
import { deepAll, deepText, renderedText } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';

const form = vi.hoisted(() => ({ ready: true }));
vi.mock('../../../src/app/links', async (original) => {
  const real = await original<typeof import('../../../src/app/links')>();
  return { ...real, get WIDGET_FORM_READY() { return form.ready; } };
});

/** What the page answers when it is asked how it is shown. */
const media = new Map<string, { matches: boolean; heard: Set<() => void> }>();
const NARROW = `(width < ${COLUMNS_MIN_PX}px)`;
const PHONE = `(width < ${PHONE_MAX_PX}px)`;
const asked = (query: string): { matches: boolean; heard: Set<() => void> } => {
  if (!media.has(query)) media.set(query, { matches: false, heard: new Set() });
  return media.get(query)!;
};
const turns = (query: string, matches: boolean): void => {
  asked(query).matches = matches;
  for (const heard of asked(query).heard) heard();
};

beforeEach(() => {
  form.ready = true;
  media.clear();
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 12) });
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return asked(query).matches; },
    addEventListener: (_: string, heard: () => void) => { asked(query).heard.add(heard); },
    removeEventListener: (_: string, heard: () => void) => { asked(query).heard.delete(heard); },
  }));
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Raw = Record<string, unknown>;
const raw = (over: Raw = {}): Raw => ({
  format: 'expressive-home-widget', version: 2, id: 'room-card', name: { en: 'Room card', nl: 'Kamerkaart' }, description: { en: 'A room' }, icon: null, widgetVersion: '2.0.9',
  permissions: ['devices'], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: false }, settings: [{ id: 'lamp', type: 'device', title: { en: 'Lamp' } }],
  html: '<p></p>\n<b></b>', css: 'p { margin: 0 }', js: 'Homey.ready();\n// two\n// three', texts: {}, ...over,
});
const widget = (over: Raw = {}): WidgetFile => {
  const parsed = parseWidgetFile(raw(over));
  if (!parsed.ok) throw new Error(parsed.field);
  return parsed.widget;
};
const work = (over: Raw = {}): Work => openWork(widget(over), 'house');
const STARTERS: WorkbenchStarter[] = (['empty', 'one-device', 'room', 'list', 'full'] as const).map((id) => ({ id, widget: widget({ id: `my-${id}` }) }));
const draft = (name: string, over: Partial<WorkbenchDraft> = {}): WorkbenchDraft => ({ key: `key-${name}`, raw: { ...raw(), name: { nl: name }, html: '', css: '', js: '' }, changed: new Date(2026, 11, 6, 22, 15).getTime(), ...over });
const problem = (over: Partial<Problem> = {}): Problem => ({ tone: 'error', part: 'js', line: 2, what: 'unclosed', mark: '(', ...over }) as Problem;

const words = (element: Element | null | undefined): string => (element ? renderedText(element) : '').replace(/\s+/g, ' ').trim();

async function show(from: Work | null, props: Partial<MhWorkbench> = {}, inner = '') {
  const element = await mount<MhWorkbench>('mh-workbench', { work: from, starters: STARTERS, atHome: true, ...props }, inner);
  const root = element.shadowRoot!;
  const rest = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await element.updateComplete; };
  await rest();
  const names = ['work', 'begin', 'open-draft', 'remove-draft', 'open-file', 'install', 'save-file', 'submit', 'close'];
  const told: [string, unknown][] = [];
  for (const name of names) element.addEventListener(name, (event) => told.push([name, (event as CustomEvent<unknown>).detail]));
  const nameOf = (button: HTMLElement): string => button.getAttribute('aria-label') ?? words((button.getRootNode() as ShadowRoot).host?.localName === 'mh-button' ? (button.getRootNode() as ShadowRoot).host : button);
  const buttons = (): HTMLElement[] => deepAll(root, 'button').filter((one) => !one.closest('[inert]') && !(one.getRootNode() as ShadowRoot).host.closest('[inert]') && one.getAttribute('aria-disabled') !== 'true');
  const button = (name: string): HTMLButtonElement | undefined => buttons().find((one) => nameOf(one) === name) as HTMLButtonElement | undefined;
  const press = async (name: string): Promise<void> => {
    const found = button(name);
    if (!found) throw new Error(`no ${name} among ${buttons().map(nameOf).join(', ')}`);
    found.focus();
    found.click();
    await rest();
  };
  const tabs = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[role="tab"]')];
  const tab = (id: WorkTab): HTMLElement => root.querySelector<HTMLElement>(`#tab-${id}`)!;
  const code = (id: Exclude<WorkTab, 'settings'>): MhCodeArea => root.querySelector<MhCodeArea>(`#panel-${id} mh-code-area`)!;
  const area = (id: Exclude<WorkTab, 'settings'>): HTMLTextAreaElement => code(id).shadowRoot!.querySelector('textarea')!;
  return {
    element, root, rest, told, tabs, tab, code, area, button, press, nameOf, names: () => buttons().map(nameOf),
    /** What was told of one kind. */
    heard: <D = unknown>(name: string): D[] => told.filter(([one]) => one === name).map(([, detail]) => detail as D),
    works: (): Work[] => told.filter(([one]) => one === 'work').map(([, detail]) => (detail as { work: Work }).work),
    open: async (id: WorkTab): Promise<void> => { tab(id).focus(); tab(id).click(); await rest(); },
    /** Types a whole new text in the part that is open. */
    type: async (id: Exclude<WorkTab, 'settings'>, text: string): Promise<void> => {
      area(id).value = text;
      area(id).dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      await rest();
    },
    set: async (more: Partial<MhWorkbench>): Promise<void> => { Object.assign(element, more); await rest(); },
    wait: async (ms: number): Promise<void> => { vi.advanceTimersByTime(ms); await rest(); },
    head: () => words(root.querySelector('header')),
    text: () => words(root.querySelector('.window')),
    says: (id: MessageKey, params?: Record<string, string | number>) => words(root.querySelector('.window')).includes(t(id, params)),
    rows: () => [...root.querySelectorAll<HTMLElement>('.problems li')],
    shown: () => root.querySelector<HTMLElement>('[role="tabpanel"]:not([inert])')!,
    status: (className: string) => words(root.querySelector(`.${className}[role="status"]`)),
    at: () => deepActiveElement(),
  };
}

// ----- what to begin with -----

describe('what to begin with', () => {
  test('without a widget there are five to begin with, each with what it is, and pressing one asks for it', async () => {
    const { root, heard, press, says, button } = await show(null);
    const cards = [...root.querySelectorAll<HTMLElement>('.starters button')];
    expect(cards.map(words)).toEqual(STARTERS.map(({ id }) => `${t(`workbench.starter.${id}`)} ${t(`workbench.starter.${id}About`)}`));
    expect(says('workbench.start')).toBe(true);
    expect(root.querySelector('[role="tablist"]')).toBeNull();
    // there is nothing to install or to keep yet
    expect([button(t('workbench.install')), button(t('workbench.saveFileSay'))]).toEqual([undefined, undefined]);
    await press(words(cards[2]));
    expect(heard<{ starter: WorkbenchStarter }>('begin').map(({ starter }) => starter.id)).toEqual(['room']);
  });

  test('what was made before can be gone on with, and one is called what it is called, also without a name', async () => {
    const { root, heard, press, says } = await show(null, { drafts: [draft('Klok'), { ...draft('x'), key: 'bare', raw: { html: '', css: '', js: '' } }] });
    expect(says('workbench.drafts')).toBe(true);
    expect([...root.querySelectorAll('.drafts li button:first-child')].map(words)).toEqual(['Klok Bewaard 6 december 22:15', 'Naamloos Bewaard 6 december 22:15']);
    await press('Klok Bewaard 6 december 22:15');
    expect(heard('open-draft')).toEqual([{ key: 'key-Klok' }]);
  });

  test('one of another year says which', async () => {
    const { root } = await show(null, { drafts: [draft('Klok', { changed: new Date(2025, 11, 6, 9, 5).getTime() })] });
    expect(words(root.querySelector('.drafts small'))).toBe('Bewaard 6 december 2025 09:05');
  });

  test('once it is there the focus is on its parts, but never taken from elsewhere', async () => {
    const { root, set, at, tab } = await show(null);
    root.querySelector<HTMLElement>('.starters button')!.focus();
    await set({ work: work() });
    expect(at()).toBe(tab('html'));
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    await set({ work: work({ id: 'other' }) });
    expect(at()).toBe(elsewhere);
  });

  test('without anything made before there is no such list', async () => {
    const { says } = await show(null);
    expect(says('workbench.drafts')).toBe(false);
  });

  test('what is thrown away can be had back, and only goes when that is over', async () => {
    const bench = await show(null, { drafts: [draft('Klok'), draft('Weer')] });
    const { heard, press, root, at, nameOf, says, status } = bench;
    await press('Klok weggooien');
    expect([says('workbench.draftRemoved', { name: 'Klok' }), heard('remove-draft'), nameOf(at()!)]).toEqual([true, [], 'Ongedaan maken']);
    expect(status('thrown')).toBe('Klok is weggegooid.');
    await press('Ongedaan maken');
    expect([says('workbench.draftRemoved', { name: 'Klok' }), heard('remove-draft'), nameOf(at()!)]).toEqual([false, [], 'Klok weggooien']);
    // the next one ends it for the one before
    await press('Klok weggooien');
    await press('Weer weggooien');
    expect(heard('remove-draft')).toEqual([{ key: 'key-Klok' }]);
    expect(root.querySelectorAll('.drafts li')).toHaveLength(1);
    // and so does whatever is done next, before it is told itself
    await press(words(root.querySelector('.starters button')));
    expect(bench.told.map(([name]) => name)).toEqual(['remove-draft', 'remove-draft', 'begin']);
    expect(says('workbench.drafts')).toBe(false);
  });

  test('closing the window ends it too, also when nobody asked', async () => {
    const one = await show(null, { drafts: [draft('Klok')] });
    await one.press('Klok weggooien');
    key(one.root.querySelector('.window')!, 'Escape');
    expect(one.told.map(([name]) => name)).toEqual(['remove-draft', 'close']);
    const other = await show(null, { drafts: [draft('Klok')] });
    await other.press('Klok weggooien');
    other.element.remove();
    expect(other.heard('remove-draft')).toEqual([{ key: 'key-Klok' }]);
  });

  test('a code or a file opens as a widget, and what is none says so', async () => {
    const { root, rest, heard, says, element } = await show(null);
    const field = root.querySelector('mh-text-field')!;
    const paste = async (value: string): Promise<void> => { field.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await rest(); };
    await paste('hallo');
    expect([says('ownWidgets.notWidget'), heard('open-file')]).toEqual([true, []]);
    await paste('EW9.abc.def');
    expect(says('ownWidgets.tooNew')).toBe(true);
    await paste('');
    expect(says('ownWidgets.tooNew')).toBe(false);
    const code = toWidgetCode(widget());
    await paste(code);
    expect(heard('open-file')).toEqual([{ text: code }]);

    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {});
    const button = deepAll(root, 'mh-button').find((one) => words(one) === t('ownWidgets.file'))!;
    button.click();
    expect(opened).toHaveBeenCalledTimes(1);
    const text = JSON.stringify(raw());
    const choose = async (file: File, until: () => boolean): Promise<void> => {
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      vi.useRealTimers();
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(async () => { await element.updateComplete; expect(until()).toBe(true); });
      vi.useFakeTimers();
    };
    await choose(new File([text], 'room.widget.json'), () => heard('open-file').length === 2);
    expect(heard('open-file')[1]).toEqual({ text });
    await choose(new File(['x'.repeat(210_000)], 'large.json'), () => says('ownWidgets.tooBig'));
    await choose(new File(['{"half":'], 'half.json'), () => says('ownWidgets.damaged'));
    expect(heard('open-file')).toHaveLength(2);
  });

  test('another widget goes back to it, and the one that was open is still there', async () => {
    const from = work();
    const { press, root, says, heard, button, nameOf, at, set } = await show(from, { drafts: [draft('Klok'), { ...draft('Kamerkaart'), key: from.key }] });
    await press(t('workbench.another'));
    expect([says('workbench.start'), root.querySelector('[role="tablist"]'), button(t('workbench.install'))]).toEqual([true, null, undefined]);
    expect(words(at())).toBe(t('workbench.start'));
    // the one that is open is not one to go on with
    expect([...root.querySelectorAll('.drafts li')].map((one) => words(one.querySelector('button')))).toEqual(['Klok Bewaard 6 december 22:15']);
    await press('Terug');
    expect([says('workbench.start'), root.querySelectorAll('[role="tab"]').length, nameOf(at()!), heard('work')]).toEqual([false, 5, t('workbench.another'), []]);
    // a widget that comes in opens
    await press(t('workbench.another'));
    await set({ work: work({ id: 'other', name: { nl: 'Andere' } }) });
    expect([says('workbench.start'), says('workbench.about', { name: 'Andere', version: '2.0.10' })]).toEqual([false, true]);
  });
});

// ----- the head -----

describe('the head', () => {
  test('says what is made, and that it is only on this device', async () => {
    const { head, press, told, root, element } = await show(work());
    expect(head()).toContain('Werkbank Kamerkaart · 2.0.10 in de maak · alleen op dit apparaat bewaard');
    for (const name of [t('workbench.saveFileSay'), `${t('workbench.submit')} · ${t('workbench.submitSay')}`, t('workbench.install'), t('workbench.close')]) await press(name);
    expect(told.map(([name]) => name)).toEqual(['save-file', 'submit', 'install', 'close']);
    const dialog = root.querySelector('[role="dialog"]')!;
    expect([dialog.getAttribute('aria-modal'), words(root.querySelector(`#${dialog.getAttribute('aria-labelledby')}`))]).toEqual(['true', 'Werkbank']);
    expect(element.shadowRoot!.querySelectorAll('[part], [style]')).toHaveLength(0);
  });

  test('says it when it is not kept, and what to do then', async () => {
    const { head, says, set } = await show(setAbout(work({ widgetVersion: '' }), { name: { en: '' } }), { kept: false });
    expect([head().includes('Naamloos · 1.0.0 in de maak · niet bewaard'), says('workbench.notKept')]).toEqual([true, false]);
    expect(says('workbench.noRoom', { n: 30 })).toBe(true);
    await set({ lasting: false });
    expect([says('workbench.notKept'), says('workbench.noRoom', { n: 30 })]).toEqual([true, false]);
    await set({ kept: true, lasting: true });
    expect([says('workbench.notKept'), says('workbench.noRoom', { n: 30 })]).toEqual([false, false]);
  });

  test('sending in is only there once the gallery takes widgets, and never for what somebody else made', async () => {
    const submit = `${t('workbench.submit')} · ${t('workbench.submitSay')}`;
    const { button, set, says } = await show(work());
    expect([button(submit) !== undefined, says('workbench.fromOther')]).toEqual([true, false]);
    await set({ work: { ...work(), from: 'other' } });
    expect([button(submit), says('workbench.fromOther'), button(t('workbench.install')) !== undefined]).toEqual([undefined, true, true]);
    form.ready = false;
    await set({ work: work() });
    expect(button(submit)).toBeUndefined();
  });

  test('installing says where to, and why it cannot be', async () => {
    const { button, set, says, told } = await show(work(), { keyOnly: true, atHome: false });
    expect([button(t('workbench.installHere'))?.disabled, button(t('workbench.install')), says('workbench.installHome')]).toEqual([false, undefined, false]);
    await set({ keyOnly: false });
    expect([button(t('workbench.install'))?.disabled, says('workbench.installHome')]).toEqual([true, true]);
    await set({ atHome: true, can: ['stores'] });
    expect([button(t('workbench.install'))?.disabled, says('ownWidgets.oldApp')]).toEqual([true, true]);
    // an older app takes a widget of the first version
    await set({ work: work({ version: 1, sizes: ['single'], permissions: undefined }) });
    expect([button(t('workbench.install'))?.disabled, says('ownWidgets.oldApp')]).toEqual([false, false]);
    await set({ work: work(), can: ['widgets-2'] });
    expect([button(t('workbench.install'))?.disabled, told]).toEqual([false, []]);
  });

  test('installing is only for a page at home, which says that it is, also as an attribute', async () => {
    for (const [page, isOff] of [
      [html`<mh-workbench .work=${work()}></mh-workbench>`, true], [html`<mh-workbench .work=${work()} ?atHome=${false}></mh-workbench>`, true],
      [html`<mh-workbench .work=${work()} ?atHome=${true}></mh-workbench>`, false], [html`<mh-workbench .work=${work()} .atHome=${true}></mh-workbench>`, false],
    ] as const) {
      const place = document.body.appendChild(document.createElement('div'));
      render(page, place);
      const { shadowRoot, updateComplete } = place.querySelector('mh-workbench')!;
      await updateComplete;
      const install = [...shadowRoot!.querySelectorAll('header mh-button')].find((one) => words(one) === t('workbench.install'))!;
      expect([install.hasAttribute('disabled'), words(shadowRoot!.querySelector('.window')).includes(t('workbench.installHome'))]).toEqual([isOff, isOff]);
      place.remove();
    }
  });

  test('with something wrong in the file nothing is installed, and it says so until that is changed', async () => {
    const { press, heard, says, open, type } = await show(setCode(work({ id: 'room-card' }), 'html', 'x'.repeat(120_000)));
    await press(t('workbench.install'));
    expect([heard('install'), says('workbench.installFirst')]).toEqual([[], true]);
    await open('html');
    await type('html', '<p></p>');
    expect(says('workbench.installFirst')).toBe(true);
    // what was typed a moment ago counts
    await press(t('workbench.install'));
    expect([heard('install').length, says('workbench.installFirst')]).toEqual([1, false]);
  });
});

// ----- who made it -----

describe('a widget of which nobody knows who made it', () => {
  const unknown = (): Work => openWork(widget(), null);

  test('asks it above the parts, and until there is an answer it is somebody else’s', async () => {
    const { root, says, button, heard, press } = await show(unknown());
    const group = root.querySelector<HTMLElement>('[role="group"][aria-labelledby="who"]')!;
    expect(words(root.querySelector('#who'))).toBe('Wie heeft deze widget gemaakt?');
    expect(group.compareDocumentPosition(root.querySelector('[role="tablist"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([button(`${t('workbench.submit')} · ${t('workbench.submitSay')}`), says('workbench.fromOther')]).toEqual([undefined, false]);
    await press(t('workbench.install'));
    expect(heard('install')).toHaveLength(1);
  });

  test('the answer is told as a new piece of work, and the question is gone', async () => {
    for (const [answer, from] of [['workbench.whoMadeMe', 'house'], ['workbench.whoMadeOther', 'other']] as const) {
      const { works, press, says, button, at, tab, element } = await show(unknown());
      await press(t(answer));
      expect(works()).toHaveLength(1);
      expect([works()[0]!.from, 'ask' in works()[0]!, says('workbench.whoMade'), at() === tab('html')]).toEqual([from, false, false, true]);
      expect([button(`${t('workbench.submit')} · ${t('workbench.submitSay')}`) !== undefined, says('workbench.fromOther')]).toEqual([from === 'house', from === 'other']);
      element.remove();
    }
  });

  test('who closes without an answer is asked again', async () => {
    const { press, works, element } = await show(unknown());
    await press(t('workbench.close'));
    expect([works(), element.work?.ask]).toEqual([[], true]);
  });
});

// ----- the parts -----

describe('the parts of a widget', () => {
  test('are tabs that the arrows go along', async () => {
    const { root, tabs, tab, shown, rest, at } = await show(work());
    expect([words(root.querySelector('[role="tablist"]')).split(' '), root.querySelector('[role="tablist"]')!.getAttribute('aria-label')]).toEqual([['HTML', 'CSS', 'JS', 'Instellingen', 'Bestand'], 'Delen van de widget']);
    const stand = (): unknown[] => [tabs().findIndex((one) => one.getAttribute('aria-selected') === 'true'), tabs().findIndex((one) => one.tabIndex === 0), shown().id, at()?.id];
    tab('html').focus();
    for (const [name, index, id] of [['ArrowRight', 1, 'css'], ['ArrowLeft', 0, 'html'], ['ArrowLeft', 4, 'file'], ['ArrowRight', 0, 'html'], ['End', 4, 'file'], ['Home', 0, 'html'], ['ArrowRight', 1, 'css'], ['ArrowRight', 2, 'js'], ['ArrowRight', 3, 'settings']] as const) {
      key(at()!, name);
      await rest();
      expect(stand()).toEqual([index, index, `panel-${id}`, `tab-${id}`]);
      expect([tab(id).getAttribute('aria-controls'), shown().getAttribute('aria-labelledby')]).toEqual([`panel-${id}`, `tab-${id}`]);
    }
    expect(root.querySelectorAll('[role="tabpanel"]')).toHaveLength(5);
    expect(root.querySelector('#panel-settings mh-widget-form')).not.toBeNull();
  });

  test('how much is wrong in a part stands in its name and as a sign', async () => {
    const { tab } = await show(work(), { problems: [problem(), problem({ tone: 'tip', line: 3 }), problem({ part: 'css', tone: 'tip' }), problem({ part: 'file', line: null })] });
    const signs = (['html', 'css', 'js', 'settings', 'file'] as const).map((id) => [tab(id).getAttribute('aria-label'), tab(id).querySelector('.count')?.textContent, tab(id).querySelector('.count')?.classList.contains('error')]);
    expect(signs).toEqual([[null, undefined, undefined], ['CSS, 1 probleem', '1', false], ['JS, 2 problemen', '2', true], [null, undefined, undefined], ['Bestand, 1 probleem', '1', true]]);
  });

  test('each part keeps its place and its caret', async () => {
    const { open, area, code } = await show(work());
    const field = area('html');
    field.focus();
    field.setSelectionRange(3, 5);
    field.scrollTop = 40;
    await open('css');
    expect([code('html').closest('[role="tabpanel"]')!.hasAttribute('inert'), area('css').value]).toEqual([true, 'p { margin: 0 }']);
    await open('html');
    expect([area('html') === field, field.selectionStart, field.selectionEnd, field.scrollTop]).toEqual([true, 3, 5, 40]);
  });

  test('each code is read as what it is, under its own name, and is offered the values of the theme', async () => {
    document.documentElement.style.setProperty('--tile-fg', 'red');
    document.documentElement.style.setProperty('--page-photo', 'asset:one');
    const { open, code } = await show(work());
    const seen: unknown[] = [];
    for (const [id, kind] of [['html', 'html'], ['css', 'css'], ['js', 'js'], ['file', 'json']] as const) {
      await open(id);
      seen.push([code(id).kind, code(id).label, code(id).tokens.includes('--tile-fg'), code(id).readonly]);
      // which file of the house it shows is not for a widget
      expect(code(id).tokens).not.toContain('--page-photo');
      expect(code(id).kind).toBe(kind);
    }
    expect(seen).toEqual([['html', 'De code: HTML', true, false], ['css', 'De code: CSS', true, false], ['js', 'De code: JS', true, false], ['json', 'De code: Bestand', true, false]]);
    document.documentElement.removeAttribute('style');
  });
});

// ----- typing -----

describe('typing', () => {
  test('is told together, once in 150 ms', async () => {
    const from = work();
    const { type, wait, works, element } = await show(from);
    await type('html', 'a');
    await wait(100);
    await type('html', 'ab');
    expect(works()).toEqual([]);
    await wait(50);
    expect(works().map(({ raw: { html } }) => html)).toEqual(['ab']);
    expect([works()[0]!.key, element.work === works()[0], from.raw.html]).toEqual([from.key, true, '<p></p>\n<b></b>']);
    await wait(1000);
    expect(works()).toHaveLength(1);
  });

  test('nothing is lost by another tab, by closing, by a button of the head, or by leaving the page within that time', async () => {
    const leave: ((bench: Awaited<ReturnType<typeof show>>) => unknown)[] = [
      (bench) => bench.open('css'), (bench) => bench.press(t('workbench.close')), (bench) => key(bench.area('html'), 'Escape'), (bench) => bench.press(t('workbench.saveFileSay')),
      (bench) => bench.press(t('workbench.install')), (bench) => bench.press(t('workbench.another')), (bench) => bench.element.remove(), () => window.dispatchEvent(new Event('pagehide')),
      () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    ];
    for (const go of leave) {
      const bench = await show(work());
      await bench.type('html', '<i></i>');
      expect(bench.told).toEqual([]);
      await go(bench);
      // before what was done is told itself
      expect([bench.told[0]?.[0], bench.works().map(({ raw: { html } }) => html)]).toEqual(['work', ['<i></i>']]);
      await bench.wait(1000);
      expect(bench.works()).toHaveLength(1);
      bench.element.remove();
    }
  });

  test('what comes from elsewhere is shown, and what is being typed stays', async () => {
    const from = work();
    const { set, area, type, wait, works } = await show(from);
    await set({ work: setCode(from, 'html', 'from elsewhere') });
    expect(area('html').value).toBe('from elsewhere');
    await type('html', 'typed');
    await set({ work: { ...setCode(from, 'html', 'from elsewhere'), from: 'other' } });
    expect(area('html').value).toBe('typed');
    await wait(150);
    expect(works().map((one) => [one.raw.html, one.from])).toEqual([['typed', 'other']]);
    // another widget is another widget
    await type('html', 'typed again');
    await set({ work: work({ id: 'other', html: 'another' }) });
    await wait(1000);
    expect([area('html').value, works().length]).toEqual(['another', 1]);
  });

  test('a change in the form is told once, with the text of the file as it is now', async () => {
    const { open, root, rest, heard, element } = await show(work());
    await open('settings');
    const next = setCode(element.work!, 'css', '');
    root.querySelector('mh-widget-form')!.dispatchEvent(new CustomEvent('work', { detail: { work: next }, bubbles: true, composed: true }));
    await rest();
    expect(heard('work')).toEqual([{ work: next, file: fileOf(next) }]);
  });
});

// ----- the whole file -----

describe('the whole file', () => {
  test('keeps the way it was typed, for the lines of its problems too', async () => {
    const { open, area, type, wait, heard, set, element } = await show(work());
    await open('file');
    expect(area('file').value).toBe(fileOf(element.work!));
    const mine = JSON.stringify({ ...raw(), id: 'mine' });
    await type('file', mine);
    await wait(150);
    expect(heard<{ work: Work; file: string }>('work').map(({ work: { raw: { id }, from }, file }) => [id, from, file === mine])).toEqual([['mine', 'house', true]]);
    await open('html');
    await open('file');
    expect(area('file').value).toBe(mine);
    // only the way it is written: the lines of its problems are others
    await type('file', `\n${mine}`);
    await wait(150);
    expect(heard<{ file: string }>('work').at(-1)!.file).toBe(`\n${mine}`);
    // once something else changes it, it is the neat one again
    await set({ work: setCode(element.work!, 'html', 'new') });
    expect(area('file').value).toBe(fileOf(element.work!));
  });

  test('as long as it cannot be read, the code can only be read and says why', async () => {
    const { open, type, code, area, says, works, root, wait } = await show(work());
    await open('html');
    expect([code('html').readonly, says('workbench.codeBroken')]).toEqual([false, false]);
    await open('file');
    await type('file', '{ "half": ');
    await open('html');
    expect([works().at(-1)!.broken, code('html').readonly, says('workbench.codeBroken')]).toEqual(['{ "half": ', true, true]);
    await open('settings');
    expect(deepText(root.querySelector('mh-widget-form')!)).toContain(t('workbench.form.broken'));
    await open('file');
    expect([area('file').value, code('file').readonly, says('workbench.codeBroken')]).toEqual(['{ "half": ', false, false]);
    await type('file', JSON.stringify(raw()));
    await wait(150);
    await open('html');
    expect([works().at(-1)!.broken, code('html').readonly]).toEqual([null, false]);
  });

  test('a whole other widget that is pasted there opens as one, and does not become this one', async () => {
    const { open, area, told, rest, type } = await show(work());
    await open('file');
    const paste = async (text: string): Promise<Event> => {
      const event = new Event('paste', { bubbles: true, composed: true, cancelable: true });
      Object.assign(event, { clipboardData: { getData: () => text, items: [] } });
      area('file').dispatchEvent(event);
      await rest();
      return event;
    };
    const mine = area('file').value;
    // a piece of a file, and the file it is already, are just text
    expect([(await paste('"id": "x"')).defaultPrevented, (await paste(mine)).defaultPrevented]).toEqual([false, false]);
    await type('file', `${mine} `);
    const other = JSON.stringify(raw({ id: 'of-another' }));
    const code = toWidgetCode(widget({ id: 'by-code' }));
    expect([(await paste(other)).defaultPrevented, (await paste(code)).defaultPrevented]).toEqual([true, true]);
    expect(told.map(([name]) => name)).toEqual(['work', 'open-file', 'open-file']);
    expect(told.slice(1).map(([, detail]) => detail)).toEqual([{ text: other }, { text: code }]);
  });

  test('one that is dropped there does as well', async () => {
    const { open, area, told } = await show(work());
    await open('file');
    const drop = (text: string): Event => {
      const event = Object.assign(new Event('drop', { bubbles: true, composed: true, cancelable: true }), { dataTransfer: { getData: () => text } });
      area('file').dispatchEvent(event);
      return event;
    };
    expect(drop('"id": "x"').defaultPrevented).toBe(false);
    const other = JSON.stringify(raw({ id: 'of-another' }));
    expect(drop(other).defaultPrevented).toBe(true);
    expect(told).toEqual([['open-file', { text: other }]]);
  });

  test('a file in the code of a part is text there', async () => {
    const { area, heard } = await show(work());
    const event = new Event('paste', { bubbles: true, composed: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => JSON.stringify(raw({ id: 'x' })), items: [] } });
    area('html').dispatchEvent(event);
    expect([event.defaultPrevented, heard('open-file')]).toEqual([false, []]);
  });
});

// ----- what is wrong -----

describe('the problems', () => {
  test('each says what it is in words, with its part, its line and how bad it is', async () => {
    const at = { part: 'js', line: 16 } as const;
    const flags = Object.fromEntries(RED_FLAGS.map((flag) => [flag, t(`workbench.flag.${flag}`)]));
    const CASES: [Problem, string][] = [
      [{ tone: 'error', ...at, what: 'syntax', message: 'bad' }, 'Fout · JS 16 Schrijffout in JS: bad'],
      [{ tone: 'error', part: 'js', line: null, what: 'syntax', message: 'bad' }, 'Fout · JS Schrijffout in JS (regel onbekend): bad'],
      [{ tone: 'error', ...at, what: 'run', message: 'x is not defined' }, 'Fout · JS 16 Fout tijdens het draaien: x is not defined'],
      [{ tone: 'error', ...at, what: 'unclosed', mark: '${' }, 'Fout · JS 16 ${ wordt nergens gesloten.'],
      [{ tone: 'error', ...at, what: 'extra', mark: ')' }, 'Fout · JS 16 ) sluit iets dat niet open is.'],
      [{ tone: 'error', part: 'css', line: 3, what: 'text' }, 'Fout · CSS 3 Deze tekst mist zijn laatste aanhalingsteken.'],
      [{ tone: 'error', part: 'css', line: 3, what: 'comment' }, 'Fout · CSS 3 Dit commentaar wordt nergens gesloten.'],
      [{ tone: 'error', part: 'file', line: 1, what: 'json', message: 'oops' }, 'Fout · Bestand 1 Het bestand is niet te lezen: oops'],
      [{ tone: 'error', part: 'file', line: 9, what: 'field', field: 'settings[2].title' }, 'Fout · Bestand 9 Er klopt iets niet bij settings[2].title.'],
      [{ tone: 'error', part: 'file', line: null, what: 'too-big', size: 100_001 }, 'Fout · Bestand De widget is 101 kB; hooguit 100 kB mag. Maak de plaatjes kleiner of laat ze kiezen uit Bestanden.'],
      [{ tone: 'error', ...at, what: 'permission', permission: 'history', call: 'Homey.history.get(x)' }, 'Fout · JS 16 Homey.history.get(x) vraagt het recht Geschiedenis. Dat staat niet in het bestand, dus het dashboard weigert het.'],
      [{ tone: 'error', ...at, what: 'format', call: 'Homey.zones.get()' }, 'Fout · JS 16 Homey.zones.get() hoort bij formaat 2. Zet de widget om bij Instellingen.'],
      [{ tone: 'error', ...at, what: 'unknown', name: 'store.gett', near: 'store.get' }, 'Fout · JS 16 Homey.store.gett bestaat niet. Bedoel je Homey.store.get?'],
      [{ tone: 'error', ...at, what: 'unknown', name: 'foo', near: null }, 'Fout · JS 16 Homey.foo bestaat niet.'],
      [{ tone: 'tip', part: 'css', line: 8, what: 'colour', colour: '#ffffff', token: '--tile-fg' }, 'Tip · CSS 8 Vaste kleur #ffffff. Met var(--tile-fg) volgt hij het thema, ook in het donker.'],
      [{ tone: 'tip', part: 'css', line: 8, what: 'colour', colour: '#ffffff', token: '--tile-fg', on: '--tile-on-fg' }, 'Tip · CSS 8 Vaste kleur #ffffff. Met var(--tile-fg) volgt hij het thema, ook in het donker; op een tegel die aan is met var(--tile-on-fg).'],
      [{ tone: 'error', part: 'js', line: null, what: 'not-ready' }, `Fout · JS ${t('workbench.problem.notReady')}`],
      ...RED_FLAGS.map((flag): [Problem, string] => [{ tone: 'warning', part: 'html', line: 2, what: 'flag', flag }, `Let op · HTML 2 ${flags[flag]}`]),
    ];
    const { rows, root, status } = await show(work(), { problems: CASES.map(([one]) => one) });
    expect(rows().map((row) => words(row.querySelector('.what')))).toEqual(CASES.map(([, text]) => text));
    expect([words(root.querySelector('.problems h3')), status('counted')]).toEqual([`Problemen (${CASES.length})`, `Problemen (${CASES.length})`]);
    const icons = new Map(CASES.map(([{ tone }], index) => [tone, rows()[index]!.querySelector('mh-icon')!.getAttribute('name')]));
    expect(new Set(icons.values()).size).toBe(3);
  });

  test('without any it says that', async () => {
    const { says, rows, status } = await show(work());
    expect([says('workbench.problemsNone'), rows(), status('counted')]).toEqual([true, [], t('workbench.problemsNone')]);
  });

  test('one with a line leads to it, in its own tab', async () => {
    const { press, tab, area, at, names } = await show(work(), { problems: [problem({ line: 3, column: 4 }), problem({ part: 'html', line: null })] });
    expect(names().filter((name) => name.startsWith('Naar '))).toEqual(['Naar JS, regel 3']);
    await press('Naar JS, regel 3');
    expect([tab('js').getAttribute('aria-selected'), at() === area('js'), area('js').selectionStart]).toEqual(['true', true, 'Homey.ready();\n// two\n'.length + 3]);
  });

  test('one of a setting leads to that setting', async () => {
    const { press, at, tab } = await show(work(), { problems: [{ tone: 'warning', part: 'settings', line: 1, what: 'flag', flag: 'address' }] });
    await press('Naar Instellingen, regel 1');
    const card = (at()!.getRootNode() as ShadowRoot).host.closest('[data-setting]');
    expect([tab('settings').getAttribute('aria-selected'), card?.getAttribute('data-setting')]).toEqual(['true', '0']);
  });

  test('a permission that is missing can be given there', async () => {
    const from = work({ js: 'Homey.history.get("a");\nHomey.ready();' });
    const { press, works, at } = await show(from, { problems: problemsOf({ work: from, faults: [], ready: null }) });
    await press(t('workbench.problem.permissionAdd'));
    expect([works().map(({ raw: { permissions } }) => permissions), words(at())]).toEqual([[['devices', 'history']], 'Problemen (1)']);
  });

  test('the list does not move while somebody types, and a screen reader hears only how many there are', async () => {
    const { type, wait, set, rows, status, root } = await show(work(), { problems: [problem()] });
    expect(root.querySelector('.problems ul')!.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    for (let i = 0; i < 4; i += 1) {
      await type('html', 'x'.repeat(i + 1));
      await wait(150);
      await set({ problems: [problem(), problem({ part: 'css' })] });
      await wait(250);
      expect([rows().length, status('counted')]).toEqual([1, 'Problemen (1)']);
    }
    await wait(99);
    expect(rows()).toHaveLength(1);
    await wait(1);
    expect([rows().length, status('counted')]).toEqual([2, 'Problemen (2)']);
    // nobody types: what the trial says comes at once
    await set({ problems: [] });
    expect(rows()).toEqual([]);
  });

  test('the lines with a problem are marked in the code, and the mark goes along with its line', async () => {
    const js = 'one\ntwo\nthree\nfour';
    const { open, code, type, press, area } = await show(work({ js }), { problems: [problem({ line: 2 }), problem({ line: 4, tone: 'tip' }), problem({ part: 'css', line: 1 })] });
    await open('js');
    const marks = (): unknown[] => code('js').marks.map(({ line, tone }) => [line, tone]);
    expect(marks()).toEqual([[2, 'error'], [4, 'tip']]);
    const same = code('js').marks;
    await type('js', 'one\ntwo\nnew\nthree\nfour');
    expect(marks()).toEqual([[2, 'error'], [5, 'tip']]);
    await press('Naar JS, regel 4');
    expect(area('js').value.slice(0, area('js').selectionStart).split('\n')).toHaveLength(5);
    // the line itself is being changed
    await type('js', 'one\ntwo!\nnew\nthree\nfour');
    expect(marks()).toEqual([[5, 'tip']]);
    expect(same).toHaveLength(2);
  });

  test('the word that is wrong is marked with it, wherever its line goes', async () => {
    const js = "a();\nHomey.store.gett('a');";
    const wrong: Problem = { tone: 'error', part: 'js', line: 2, column: 1, what: 'unknown', name: 'store.gett', near: 'store.get' };
    const { open, code, type } = await show(work({ js }), { problems: [wrong] });
    await open('js');
    expect(code('js').marks).toEqual([{ line: 2, tone: 'error', word: { at: 12, length: 4 } }]);
    await type('js', `b();\n${js}`);
    expect(code('js').marks).toEqual([{ line: 3, tone: 'error', word: { at: 12, length: 4 } }]);
  });

  test('a mark stays with its line when nothing new is said of it once somebody stopped typing', async () => {
    const { open, code, type, wait, set } = await show(work({ js: 'one\ntwo' }), { problems: [problem({ line: 2 })] });
    await open('js');
    await type('js', 'new\none\ntwo');
    await wait(1000);
    expect(code('js').marks.map(({ line }) => line)).toEqual([3]);
    await set({ problems: [problem({ line: 1 })] });
    expect(code('js').marks.map(({ line }) => line)).toEqual([1]);
  });
});

// ----- a picture -----

describe('a picture that is pasted', () => {
  type Answer = Awaited<ReturnType<MhWorkbench['paste']>>;
  const paste = (area: HTMLTextAreaElement, data: unknown): void => { area.dispatchEvent(new CustomEvent('paste-image', { detail: { data }, bubbles: true, composed: true })); };
  const asking = (): { paste: MhWorkbench['paste']; answer(with_: Answer): void; asked: unknown[] } => {
    const answers: ((one: Answer) => void)[] = [];
    const given: unknown[] = [];
    return { asked: given, answer: (one) => answers.shift()!(one), paste: (data) => { given.push(data); return new Promise((resolve) => { answers.push(resolve); }); } };
  };

  test('is made ready, and its address comes at the caret', async () => {
    const { paste: ask, answer, asked: given } = asking();
    const { area, rest, status, wait, works } = await show(work({ html: '<img src="">' }), { paste: ask });
    area('html').focus();
    area('html').setSelectionRange(10, 10);
    const data = {};
    paste(area('html'), data);
    // what is pasted can only be read at once
    expect(given).toEqual([data]);
    await rest();
    expect(status('picture')).toBe(t('workbench.pasting'));
    const address = `data:image/webp;base64,${'A'.repeat(1478)}`;
    answer({ ok: true, address });
    await rest();
    expect([area('html').value, status('picture')]).toEqual([`<img src="${address}">`, 'Plaatje geplakt, zonder plaatsgegevens: 2 kB.']);
    await wait(150);
    expect(works().at(-1)!.raw.html).toBe(`<img src="${address}">`);
  });

  test('comes in the part it was pasted in, also when somebody went on to another', async () => {
    const { paste: ask, answer } = asking();
    const { area, rest, status, works, open, type, at } = await show(work({ html: '<img src="">' }), { paste: ask });
    area('html').focus();
    area('html').setSelectionRange(10, 10);
    paste(area('html'), {});
    await open('css');
    expect(status('picture')).toBe(t('workbench.pasting'));
    await type('css', 'typed');
    area('css').focus();
    area('html').focus = () => {};
    answer({ ok: true, address: 'data:image/webp;base64,AAAA' });
    await rest();
    expect([works().at(-1)!.raw.css, area('html').value, area('css').value, at() === area('css')]).toEqual(['typed', '<img src="data:image/webp;base64,AAAA">', 'typed', true]);
    await open('js');
    expect([works().at(-1)!.raw.html, status('picture')]).toEqual(['<img src="data:image/webp;base64,AAAA">', '']);
  });

  test('says nothing when its part cannot be changed by the time it is ready, as nothing is put there', async () => {
    const { paste: ask, answer } = asking();
    const { area, rest, status, open, type } = await show(work({ html: '' }), { paste: ask });
    paste(area('html'), {});
    await open('file');
    await type('file', '{ "format"');
    await open('html');
    expect([area('html').readOnly, status('picture')]).toEqual([true, t('workbench.pasting')]);
    answer({ ok: true, address: 'data:image/webp;base64,AAAA' });
    await rest();
    expect([area('html').value, status('picture')]).toEqual(['', '']);
    // the file may only just have been typed
    const typing = asking();
    const third = await show(work({ html: '' }), { paste: typing.paste });
    paste(third.area('html'), {});
    await third.open('file');
    await third.type('file', '{ "format"');
    typing.answer({ ok: true, address: 'data:image/webp;base64,AAAA' });
    await third.rest();
    expect([third.area('html').value, third.area('file').value, third.status('picture')]).toEqual(['', '{ "format"', '']);
    // on a screen that became too small as well
    const small = asking();
    const other = await show(work({ html: '' }), { paste: small.paste });
    paste(other.area('html'), {});
    turns(PHONE, true);
    await other.rest();
    small.answer({ ok: true, address: 'data:image/webp;base64,AAAA' });
    await other.rest();
    expect([other.area('html').value, other.status('picture')]).toEqual(['', '']);
  });

  test('that does not fit says so, and what is no picture says nothing', async () => {
    const { paste: ask, answer } = asking();
    const { area, rest, status } = await show(work(), { paste: ask });
    for (const [why, text] of [['too-big', t('workbench.pasteNot')], ['not-a-picture', t('workbench.pasteNot')], ['none', '']] as const) {
      paste(area('html'), {});
      answer({ ok: false, why });
      await rest();
      expect([status('picture'), area('html').value]).toEqual([text, '<p></p>\n<b></b>']);
    }
  });

  test('that cannot be read says so too, and one that comes too late does nothing', async () => {
    const { area, rest, status, set } = await show(work(), { paste: () => Promise.reject(new Error('no')) });
    paste(area('html'), {});
    await rest();
    expect(status('picture')).toBe(t('workbench.pasteNot'));
    const { paste: ask, answer } = asking();
    await set({ paste: ask });
    paste(area('html'), {});
    await set({ work: work({ html: 'another' }) });
    answer({ ok: true, address: 'data:image/webp;base64,AAAA' });
    await rest();
    expect([area('html').value, status('picture')]).toEqual(['another', '']);
  });
});

// ----- reading, and a smaller screen -----

describe('reading', () => {
  test('shows everything and changes nothing', async () => {
    const { names, open, code, root, head, says, press, tabs, wait, told } = await show({ ...openWork(widget(), null) }, {
      readonly: true, problems: [problem(), { tone: 'error', part: 'js', line: 1, what: 'permission', permission: 'history', call: 'x' }],
    }, '<div slot="proof"></div>');
    expect(head()).toContain('Kamerkaart · 2.0.10 · alleen lezen');
    expect(tabs()).toHaveLength(5);
    for (const id of ['html', 'css', 'js', 'file'] as const) {
      await open(id);
      expect(code(id).readonly).toBe(true);
    }
    await open('settings');
    expect(root.querySelector('mh-widget-form')!.readonly).toBe(true);
    // only to go about in it
    expect(names().filter((name) => !name.startsWith('Naar JS'))).toEqual([t('workbench.close'), 'HTML', 'CSS', 'JS, 2 problemen', 'Instellingen', 'Bestand'].sort((a, b) => names().indexOf(a) - names().indexOf(b)));
    expect([root.querySelector('slot[name="proof"]'), says('workbench.whoMade'), says('ownWidgets.bigger')]).toEqual([null, false, false]);
    await press('Naar JS, regel 2');
    await wait(1000);
    expect(told).toEqual([]);
  });

  test('is all there is on a phone, which says so', async () => {
    turns(PHONE, true);
    const { code, says, root, names, set } = await show(work());
    expect([code('html').readonly, says('ownWidgets.bigger'), root.querySelector('slot[name="proof"]'), names().includes(t('workbench.install'))]).toEqual([true, true, null, false]);
    await set({ work: null });
    expect([says('workbench.start'), says('ownWidgets.bigger')]).toEqual([false, true]);
  });

  test('a window that becomes that narrow keeps what was typed', async () => {
    const { type, wait, works, code, rest } = await show(work());
    await type('html', 'typed');
    turns(PHONE, true);
    await rest();
    await wait(150);
    expect([works().map(({ raw: { html } }) => html), code('html').readonly, code('html').value]).toEqual([['typed'], true, 'typed']);
  });
});

describe('the code and the trial', () => {
  const sides = (root: ShadowRoot): boolean[] => [...root.querySelectorAll('.side')].map((side) => side.hasAttribute('inert'));

  test('stand beside each other where there is room for two', async () => {
    const { root } = await show(work(), {}, '<div slot="proof">the trial</div>');
    expect([root.querySelector('mh-choice-group'), sides(root)]).toEqual([null, [false, false]]);
    expect(root.querySelector<HTMLSlotElement>('slot[name="proof"]')!.assignedElements()).toHaveLength(1);
  });

  test('take turns where there is not, with a choice between them', async () => {
    turns(NARROW, true);
    const { root, rest, element, area, at } = await show(work(), {}, '<button slot="proof"></button>');
    const choice = root.querySelector('mh-choice-group')!;
    expect([choice.label, choice.options.map(({ label }) => label), choice.value, sides(root)]).toEqual(['Wat je ziet', ['Code', 'Proef'], 'code', [false, true]]);
    choice.shadowRoot!.querySelector<HTMLElement>('[data-id="proof"]')!.click();
    await rest();
    expect(sides(root)).toEqual([true, false]);
    // a piece that was pointed at in the trial
    element.querySelector('button')!.dispatchEvent(new CustomEvent('go', { detail: { part: 'css', line: 1 }, bubbles: true, composed: true }));
    await rest();
    expect([sides(root), at() === area('css')]).toEqual([[false, true], true]);
    turns(NARROW, false);
    await rest();
    expect([sides(root), root.querySelector('mh-choice-group')]).toEqual([[false, false], null]);
  });
});

// ----- the window -----

describe('the window', () => {
  test('takes the focus, keeps Tab inside, and gives the focus back', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { root, at, element, button, rest } = await show(work(), {}, '<button slot="proof" id="last"></button>');
    expect(at()).toBe(root.querySelector('.window'));
    const last = element.querySelector<HTMLElement>('#last')!;
    last.focus();
    expect(key(last, 'Tab').defaultPrevented).toBe(true);
    await rest();
    const first = at()!;
    expect(root.querySelector('header')!.contains((first.getRootNode() as ShadowRoot).host)).toBe(true);
    key(first, 'Tab', { shiftKey: true });
    expect(at()).toBe(last);
    expect(button(t('workbench.close'))).toBeDefined();
    element.remove();
    expect(at()).toBe(opener);
  });

  test('Escape closes it, but not when a list, a menu or something else took it, or while a letter is put together', async () => {
    const { area, heard, type, code, rest, open, root } = await show(work(), {}, '<div slot="proof"></div>');
    await open('js');
    area('js').focus();
    await type('js', 'Homey.');
    expect(code('js').shadowRoot!.querySelector('[role="listbox"]')).not.toBeNull();
    key(area('js'), 'Escape');
    await rest();
    expect([code('js').shadowRoot!.querySelector('[role="listbox"]'), heard('close')]).toEqual([null, []]);
    key(area('js'), 'Escape', { isComposing: true });
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    taken.preventDefault();
    root.querySelector('.window')!.dispatchEvent(taken);
    await open('settings');
    const formRoot = root.querySelector('mh-widget-form')!.shadowRoot!;
    deepAll(formRoot, 'button').find((one) => words((one.getRootNode() as ShadowRoot).host) === t('workbench.form.add'))!.click();
    await rest();
    const [item] = deepAll(formRoot, '[role="menuitem"]');
    key(item!, 'Escape');
    await rest();
    expect([deepAll(formRoot, '[role="menuitem"]'), heard('close')]).toEqual([[], []]);
    key(area('js'), 'Escape');
    expect(heard('close')).toEqual([null]);
  });

  test('nothing of what is in it is taken for what the window says itself', async () => {
    const { told, root, element, heard } = await show(work(), {}, '<div slot="proof"></div>');
    const inside = [root.querySelector('mh-code-area')!, element.querySelector('div')!];
    for (const one of inside) for (const name of ['work', 'begin', 'open-draft', 'remove-draft', 'open-file', 'install', 'save-file', 'submit', 'close']) one.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
    expect(told).toEqual([]);
    const ready = record(element, 'ready');
    // what the trial says is for whoever holds both
    element.querySelector('div')!.dispatchEvent(new CustomEvent('ready', { detail: { ready: true }, bubbles: true, composed: true }));
    expect([ready.length, heard('work')]).toEqual([1, []]);
  });

  test('always says that nothing secret goes in a widget, and in Safari alone that it forgets', async () => {
    const { says, press, element } = await show(work());
    expect([says('workbench.secret'), says('workbench.safari')]).toEqual([true, false]);
    await press(t('workbench.another'));
    expect(says('workbench.secret')).toBe(true);
    element.remove();
    vi.stubGlobal('navigator', new Proxy(navigator, { get: (own, name) => (name === 'vendor' ? 'Apple Computer, Inc.' : Reflect.get(own, name) as unknown) }));
    const safari = await show(work());
    expect(safari.says('workbench.safari')).toBe(true);
    safari.element.remove();
    asked('(display-mode: standalone)').matches = true;
    expect((await show(work())).says('workbench.safari')).toBe(false);
  });

  test('ends above the keyboard of a touch screen', async () => {
    const view = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
    vi.stubGlobal('visualViewport', view);
    vi.stubGlobal('innerHeight', 800);
    const { root, element } = await show(work());
    view.height = 500;
    view.dispatchEvent(new Event('resize'));
    const { style } = root.querySelector<HTMLElement>('.window')!;
    expect(style.getPropertyValue('--_keyboard')).toBe('300px');
    element.remove();
    expect(style.getPropertyValue('--_keyboard')).toBe('');
  });

  test('speaks the language it is given', async () => {
    const { head, says, tabs } = await show(work(), { t: createTranslate('en') });
    expect(head()).toContain('Workbench Room card · 2.0.10 in progress · only saved on this device');
    expect([says('workbench.title'), words(tabs()[3])]).toEqual([false, 'Settings']);
  });

  test('a file that was broken comes back as it was', async () => {
    const { open, area } = await show(setFile(work(), '{ half'));
    await open('file');
    expect(area('file').value).toBe('{ half');
  });
});
