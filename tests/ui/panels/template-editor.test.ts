// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { t } from '../../../src/i18n';
import type { TemplateEditor } from '../../../src/templates/edit';
import type { TemplatesRefusal } from '../../../src/templates/source';
import type { TemplateEntry } from '../../../src/templates/types';
import { createTemplates } from '../../../src/ui/app/templates';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import '../../../src/ui/panels/template-editor';
import type { MhTemplateEditor } from '../../../src/ui/panels/template-editor';
import type { MhTemplatePreview } from '../../../src/ui/panels/template-preview';
import type { OpenTemplate } from '../../../src/ui/panels/templates-library';
import type { ValueScope } from '../../../src/value-text/scope';
import { cap, device as deviceOf } from '../../helpers/build';
import { tileOf } from '../../helpers/every-tile';
import { hubLayout } from '../../helpers/layout';
import { inside, key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';
import { fakeTemplates } from '../../helpers/templates';
import { fakeContext } from '../../helpers/ui-context';

// what the tiles look like is of the preview, and a thousand values are slow here
vi.mock('../../../src/theme/engine', async (real) => ({ ...await real<object>(), applyTokens: () => {} }));

type Window = MhTemplateEditor & { updateComplete: Promise<unknown> };
type View = HTMLElement & { editor: TemplateEditor; scope: ValueScope | null; device: { device: { id: string }; slots?: unknown; history?: unknown[] } | null; tiles?: number; list?: string; looks?: { light: Record<string, string>; dark: Record<string, string> }; updateComplete: Promise<unknown> };

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const ID = 'tpl-00000000000000aa';
const OTHER = 'tpl-00000000000000bb';
const textOf = (name = 'Leeshoek', body = '<name/>', more = ''): string => `<template name="${name}" for="light">\n  <face size="small">\n    ${body}\n  </face>${more}\n</template>`;
const TEXT = textOf();
const LAMP = tileOf('light').device!;
const lamp = (id: string, name: string) => ({ ...structuredClone(LAMP), id, name });
const GARDEN = deviceOf({ id: 'garden', name: 'Tuinhuis', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 7.5, units: '°C' })] });

async function show({ entries = [{ id: ID, text: TEXT }], opened = { id: ID, text: TEXT }, devices = [lamp('lamp', 'Leeslamp'), lamp('b', 'Bureaulamp'), GARDEN], context = {}, ...props }: {
  entries?: Partial<TemplateEntry>[]; opened?: OpenTemplate; devices?: ReturnType<typeof lamp>[]; context?: object;
} & Partial<Pick<MhTemplateEditor, 'tiles' | 'look' | 'cssAllowed' | 'useOnly'>> = {}) {
  const library = fakeTemplates(entries);
  const made = fakeContext(devices);
  const ctx = { ...made.ctx, ...context };
  const heard: { draft: unknown }[] = [];
  const closed = vi.fn();
  document.addEventListener('template-draft', onDraft);
  document.addEventListener('close', closed);
  stops.push(() => { document.removeEventListener('template-draft', onDraft); document.removeEventListener('close', closed); });
  function onDraft(event: Event): void { heard.push((event as CustomEvent<{ draft: unknown }>).detail); }
  const view = await mount<Window>('mh-template-editor', { ctx, library, opened, open: true, look: { style: RUSTIG_STYLE, seed: '#3f6837', mode: 'light' }, ...props });
  await drawn(view);
  return { ...made, ctx, library, view, heard, closed };
}
const stops: (() => void)[] = [];

/** The window with the view in it, which is loaded once it is asked for. */
async function drawn(view: Window): Promise<void> {
  await view.updateComplete;
  if (view.shadowRoot!.querySelector('[role="tabpanel"]')) await vi.waitFor(() => { if (!viewOf(view)?.shadowRoot) throw new Error('no view yet'); });
  await viewOf(view)?.updateComplete;
  await view.updateComplete;
}
const frame = (): Promise<unknown> => new Promise((done) => { requestAnimationFrame(done); });
const viewOf = (view: Window): View | null => view.shadowRoot!.querySelector<View>('mh-template-blocks, mh-template-text, mh-template-css');
const sheet = (view: Window) => inside<HTMLElement & { heading: string; subheading: string; open: boolean }>(view, 'mh-sheet');
const preview = (view: Window) => inside<MhTemplatePreview>(view, 'mh-template-preview');
const buttonOf = (view: Window, label: string): HTMLElement & { disabled: boolean; busy: boolean; variant: string } => {
  const found = [...view.shadowRoot!.querySelectorAll<HTMLElement & { label: string; disabled: boolean; busy: boolean; variant: string }>('mh-button')].find((one) => one.label === label || words(one) === label);
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
const tabs = (view: Window): HTMLElement[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>('[role="tab"]')];
const said = (view: Window): string => words(view.shadowRoot!.querySelector('.told'));
const dialog = (view: Window) => inside<HTMLElement & { open: boolean }>(view, 'mh-dialog');
async function press(view: Window, label: string): Promise<void> {
  buttonOf(view, label).click();
  await frame();
  await frame();
  await drawn(view);
}
async function open(view: Window, name: string): Promise<void> {
  tabs(view).find((tab) => words(tab) === name)!.click();
  await drawn(view);
}
/** Does something with the template itself, as a view does. */
async function edit(view: Window, run: (editor: TemplateEditor) => void): Promise<void> {
  run(viewOf(view)!.editor);
  await drawn(view);
}
const nameNow = (view: Window): string => viewOf(view)!.editor.draft().read.draft!.name;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { for (const stop of stops.splice(0)) stop(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('the window', () => {
  test('says which template it is, whose, what it is for and where it is', async () => {
    const { view } = await show({ tiles: 9 });
    expect([sheet(view).heading, sheet(view).subheading, sheet(view).open]).toEqual(['Leeshoek', 'Sjabloon van het huis · voor Lamp · op 9 tegels', true]);
    view.tiles = 1;
    await drawn(view);
    expect(sheet(view).subheading).toBe('Sjabloon van het huis · voor Lamp · op 1 tegel');
    view.tiles = null;
    await edit(view, (editor) => { editor.kinds(['any']); });
    expect(sheet(view).subheading).toBe('Sjabloon van het huis · voor alle soorten');
  });

  test('is of somebody else as long as nobody said yes to it', async () => {
    const { view } = await show({ entries: [{ id: ID, text: TEXT, from: 'other', waiting: true }], tiles: 0 });
    expect(sheet(view).subheading).toBe('Sjabloon van een ander · voor Lamp · op geen tegel');
  });

  test('says of one of somebody else that it is, also with a yes, until it is kept as one of the house', async () => {
    const { view } = await show({ entries: [{ id: ID, text: TEXT, from: 'other', rev: 4, consent: 4 }] });
    expect([sheet(view).subheading, preview(view).house]).toEqual(['Sjabloon van een ander · voor Lamp', false]);
    await edit(view, (editor) => editor.rename('Zithoek'));
    expect([sheet(view).subheading, preview(view).house]).toEqual(['Sjabloon van een ander · voor Lamp', false]);
    await press(view, 'Bewaren');
    expect([sheet(view).subheading, preview(view).house]).toEqual(['Sjabloon van het huis · voor Lamp', true]);
  });

  test('has the tiles above, and a word about those of the dashboard', async () => {
    const { view } = await show({ tiles: 2 });
    expect(preview(view).draft).toBe(viewOf(view)!.editor.draft());
    expect([words(view.shadowRoot!.querySelector('.live')), view.shadowRoot!.querySelector('.phone')]).toEqual([t('template.live'), null]);
    // with a mistake the preview says what those tiles are
    await edit(view, (editor) => editor.type(textOf('Leeshoek', '<nmae/>')));
    expect(view.shadowRoot!.querySelector('.live')).toBeNull();
    await edit(view, (editor) => editor.undo());
    expect(view.shadowRoot!.querySelector('.live')).not.toBeNull();
    view.tiles = 0;
    await drawn(view);
    expect(view.shadowRoot!.querySelector('.live')).toBeNull();
  });

  test('is not there for a device that only uses, nor when it is closed', async () => {
    const { view } = await show({ useOnly: true });
    expect([sheet(view).open, view.shadowRoot!.querySelector('mh-template-preview')]).toEqual([false, null]);
    view.useOnly = false;
    await drawn(view);
    expect(sheet(view).open).toBe(true);
    view.open = false;
    await view.updateComplete;
    expect([sheet(view).open, view.shadowRoot!.querySelector('mh-template-preview, [role="tablist"]')]).toEqual([false, null]);
  });

  test('leaves its name the room on a phone: the whole name is there with the pencil right under it, and the buttons are small', async () => {
    const listeners = new Set<() => void>();
    const media = { matches: true, addEventListener: (_: string, run: () => void) => { listeners.add(run); }, removeEventListener: (_: string, run: () => void) => { listeners.delete(run); } };
    vi.spyOn(window, 'matchMedia').mockImplementation(() => media as unknown as MediaQueryList);
    const { view } = await show();
    const place = (): [string, boolean] => [buttonOf(view, 'Hernoemen').slot, (buttonOf(view, 'Bewaren') as unknown as { small: boolean }).small];
    expect([place(), words(view.shadowRoot!.querySelector('p.phone'))]).toEqual([['', true], t('template.phone')]);
    const first = (): Element | null => view.shadowRoot!.querySelector('.all')!.firstElementChild;
    expect([first()!.contains(buttonOf(view, 'Hernoemen')), view.shadowRoot!.querySelector('mh-sheet')!.longHeading]).toEqual([true, true]);
    await press(view, 'Hernoemen');
    await press(view, 'Annuleren');
    expect(words(view.shadowRoot!.activeElement)).toBe('Hernoemen');
    media.matches = false;
    for (const run of [...listeners]) run();
    await drawn(view);
    expect(place()).toEqual(['action', false]);
  });

  test('begins anew with another template', async () => {
    const { view } = await show();
    await edit(view, (editor) => editor.rename('Anders'));
    view.open = false;
    await view.updateComplete;
    Object.assign(view, { open: true, opened: { id: OTHER, text: textOf('Keuken') } });
    await drawn(view);
    expect([sheet(view).heading, viewOf(view)!.editor.draft().changed, viewOf(view)!.editor.draft().id]).toEqual(['Keuken', false, OTHER]);
  });
});

describe('what was written', () => {
  test('stays when the page tells the same template once more', async () => {
    const { view } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    view.opened = { id: ID, text: TEXT };
    await drawn(view);
    expect(nameNow(view)).toBe('Zithoek');
  });
});

describe('the views', () => {
  test('are three, one at a time, and go with the arrow keys', async () => {
    const { view } = await show();
    const list = inside(view, '[role="tablist"]');
    expect(list.getAttribute('aria-label')).toBe('Weergave');
    const now = () => tabs(view).map((tab) => [words(tab), tab.getAttribute('aria-selected'), tab.tabIndex]);
    expect(now()).toEqual([['Blokken', 'true', 0], ['Tekst', 'false', -1], ['Eigen CSS', 'false', -1]]);
    const shown = () => [viewOf(view)!.localName, view.shadowRoot!.activeElement?.id, inside(view, '[role="tabpanel"]').getAttribute('aria-labelledby')];
    tabs(view)[0]!.focus();
    const go = async (name: string): Promise<void> => { key(view.shadowRoot!.activeElement!, name); await drawn(view); };
    await go('ArrowRight');
    expect(shown()).toEqual(['mh-template-text', 'tab-text', 'tab-text']);
    expect(tabs(view)[1]!.getAttribute('aria-controls')).toBe(inside(view, '[role="tabpanel"]').id);
    await go('ArrowRight');
    expect(shown()).toEqual(['mh-template-css', 'tab-css', 'tab-css']);
    await go('ArrowRight');
    expect(shown()).toEqual(['mh-template-blocks', 'tab-blocks', 'tab-blocks']);
    await go('ArrowLeft');
    expect(shown()[0]).toBe('mh-template-css');
    await go('Home');
    expect(shown()[0]).toBe('mh-template-blocks');
    await go('End');
    expect(shown()[0]).toBe('mh-template-css');
    expect(view.shadowRoot!.querySelectorAll('mh-template-blocks, mh-template-text, mh-template-css')).toHaveLength(1);
  });

  test('have the same template, and what it is shown on', async () => {
    const history = { listed: async () => [{ deviceId: 'lamp', capabilityId: 'dim', log: 'a', kind: 'device', type: 'number' }, { deviceId: 'b', capabilityId: 'dim', log: 'b', kind: 'device', type: 'number' }] };
    const { view, ctx } = await show({ opened: { id: ID, text: TEXT, deviceId: 'lamp' }, tiles: 3, context: { history } });
    const first = viewOf(view)!;
    expect([first.device!.device.id, first.scope!.read('name')]).toEqual(['lamp', expect.objectContaining({ kind: 'words', text: 'Leeslamp' })]);
    expect((first as unknown as { ctx: unknown }).ctx).toBe(ctx);
    await open(view, 'Tekst');
    const second = viewOf(view)!;
    expect([second.editor === first.editor, second.tiles, second.device]).toEqual([true, 3, expect.objectContaining({ slots: {}, history: [expect.objectContaining({ deviceId: 'lamp', capabilityId: 'dim' }), expect.objectContaining({ deviceId: 'b' })] })]);
    await open(view, 'Eigen CSS');
    const third = viewOf(view)!;
    expect([third.editor === first.editor, third.list, third.looks!.light['--c-surface'] === third.looks!.dark['--c-surface']]).toEqual([true, 'wide', false]);
  });

  test('begin with the text while that cannot be read', async () => {
    const { view } = await show({ opened: { id: ID, text: '<template name="Stuk"><face>' } });
    expect([viewOf(view)!.localName, sheet(view).heading]).toEqual(['mh-template-text', 'Stuk']);
  });

  test('go to the place in the text that a block asks for', async () => {
    // as it was typed, for it is about that text
    const typed = '<template for="light"   name="Leeshoek"><face size="small"><name/></face></template>';
    const { view } = await show({ opened: { id: ID, text: typed } });
    const blocks = viewOf(view)!;
    const at = { from: typed.indexOf('<name/>'), to: typed.indexOf('<name/>') + 7 };
    const heard = record(document, 'show-text');
    blocks.dispatchEvent(new CustomEvent('show-text', { detail: { at }, bubbles: true, composed: true }));
    await vi.waitFor(() => { expect(viewOf(view)?.localName).toBe('mh-template-text'); expect(viewOf(view)!.shadowRoot!.activeElement?.localName).toBe('textarea'); });
    expect([(viewOf(view)!.shadowRoot!.activeElement as HTMLTextAreaElement).selectionStart, heard]).toEqual([at.from, []]);
  });

  test('write the text the way it is kept when another one comes, which is no step', async () => {
    const { view } = await show({ opened: { id: ID, text: '<template for="light" name="Leeshoek"><face size="small"><name/></face></template>' } });
    await open(view, 'Tekst');
    expect([viewOf(view)!.editor.draft().text, viewOf(view)!.editor.draft().canUndo, viewOf(view)!.editor.draft().changed]).toEqual([TEXT, false, false]);
  });

  test('ask for a file as they do elsewhere', async () => {
    const { view } = await show();
    const heard = record(document, 'pick-file');
    viewOf(view)!.dispatchEvent(new CustomEvent('pick-file', { detail: { kind: 'photo' }, bubbles: true, composed: true }));
    expect(heard).toEqual([{ kind: 'photo' }]);
  });
});

describe('undo and redo', () => {
  test('are buttons that can be used when there is something', async () => {
    const { view } = await show();
    const both = () => [buttonOf(view, 'Ongedaan maken').disabled, buttonOf(view, 'Opnieuw').disabled];
    expect(both()).toEqual([true, true]);
    await edit(view, (editor) => editor.rename('Anders'));
    expect(both()).toEqual([false, true]);
    await press(view, 'Ongedaan maken');
    expect([nameNow(view), both()]).toEqual(['Leeshoek', [true, false]]);
    await press(view, 'Opnieuw');
    expect([nameNow(view), both()]).toEqual(['Anders', [false, true]]);
  });

  test('go with the keys of every keyboard, from wherever', async () => {
    const { view } = await show();
    await edit(view, (editor) => { editor.rename('Een'); editor.rename('Twee'); });
    const from = viewOf(view)!;
    const go = async (name: string, init: KeyboardEventInit): Promise<string> => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true, ...init });
      from.dispatchEvent(event);
      await drawn(view);
      return `${nameNow(view)} ${event.defaultPrevented}`;
    };
    expect(await go('z', { ctrlKey: true })).toBe('Een true');
    expect(await go('z', { metaKey: true })).toBe('Leeshoek true');
    expect(await go('Z', { metaKey: true, shiftKey: true })).toBe('Een true');
    expect(await go('y', { ctrlKey: true })).toBe('Twee true');
    expect(await go('z', {})).toBe('Twee false');
    expect(await go('z', { ctrlKey: true, altKey: true })).toBe('Twee false');
  });

  test('take what was just typed with them', async () => {
    const { view } = await show();
    await open(view, 'Tekst');
    const area = viewOf(view)!.shadowRoot!.querySelector('textarea')!;
    area.value = TEXT.replace('Leeshoek', 'Zithoek');
    area.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    buttonOf(view, 'Ongedaan maken').disabled = false;
    buttonOf(view, 'Ongedaan maken').click();
    await drawn(view);
    expect([nameNow(view), viewOf(view)!.editor.draft().canRedo]).toEqual(['Leeshoek', true]);
  });
});

describe('its name', () => {
  const field = (view: Window) => inside<HTMLElement & { value: string; state: string; help: string }>(view, '.naming mh-text-field');
  async function type(view: Window, name: string): Promise<void> {
    const box = field(view);
    box.value = name;
    box.dispatchEvent(new CustomEvent('input', { detail: { value: name }, bubbles: true, composed: true }));
    box.dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
    await drawn(view);
  }
  const NAMES = [{ id: ID, text: TEXT }, { id: OTHER, text: textOf('Keuken') }];

  test('is another one after the pencil, as a step', async () => {
    const { view } = await show({ entries: NAMES });
    await press(view, 'Hernoemen');
    expect([field(view).value, view.shadowRoot!.activeElement?.localName]).toEqual(['Leeshoek', 'mh-text-field']);
    await type(view, ' Zithoek ');
    expect([sheet(view).heading, view.shadowRoot!.querySelector('.naming'), viewOf(view)!.editor.draft().canUndo]).toEqual(['Zithoek', null, true]);
    await frame();
    expect((view.shadowRoot!.activeElement as unknown as { label: string }).label).toBe('Hernoemen');
  });

  test('is never none, nor that of another template', async () => {
    const { view } = await show({ entries: NAMES });
    await press(view, 'Hernoemen');
    await type(view, ' ');
    expect([field(view).state, field(view).help]).toEqual(['error', t('templates.nameEmpty')]);
    await type(view, 'KEUKEN');
    expect([field(view).state, field(view).help, sheet(view).heading]).toEqual(['error', t('templates.nameTaken'), 'Leeshoek']);
    // its own is fine
    await type(view, 'leeshoek');
    expect(sheet(view).heading).toBe('leeshoek');
  });

  test('stays as it was with Escape or the other button, and the window stays open', async () => {
    const { view, closed } = await show({ entries: NAMES });
    await press(view, 'Hernoemen');
    key(field(view), 'Escape');
    await drawn(view);
    expect([view.shadowRoot!.querySelector('.naming'), closed.mock.calls.length, dialog(view).open]).toEqual([null, 0, false]);
    await press(view, 'Hernoemen');
    await press(view, 'Annuleren');
    expect([view.shadowRoot!.querySelector('.naming'), sheet(view).heading]).toEqual([null, 'Leeshoek']);
  });

  test('cannot be changed while the text cannot be read', async () => {
    const { view } = await show({ opened: { id: ID, text: '<template name="Stuk"><face>' } });
    expect(buttonOf(view, 'Hernoemen').disabled).toBe(true);
  });
});

describe('closing', () => {
  const ways = [
    ['the cross or Escape', (view: Window) => { sheet(view).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }],
    ['the button', (view: Window) => { buttonOf(view, 'Weggooien').click(); }],
  ] as const;

  test.each(ways)('with %s goes at once without changes', async (_way, close) => {
    const { view, closed } = await show();
    close(view);
    await drawn(view);
    expect([closed.mock.calls.length, dialog(view).open]).toEqual([1, false]);
  });

  test.each(ways)('with %s asks when there are changes, and a no goes on with them', async (_way, close) => {
    const { view, closed, library } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    close(view);
    await drawn(view);
    expect([dialog(view).open, words(dialog(view).querySelector('p')), closed.mock.calls.length]).toEqual([true, t('template.discardAsk', { name: 'Zithoek' }), 0]);
    const [no, yes] = [...dialog(view).querySelectorAll<HTMLElement>('mh-button')];
    expect([words(no), words(yes)]).toEqual(['Annuleren', 'Weggooien']);
    no!.click();
    await drawn(view);
    expect([dialog(view).open, closed.mock.calls.length, nameNow(view)]).toEqual([false, 0, 'Zithoek']);
    close(view);
    await drawn(view);
    dialog(view).querySelectorAll<HTMLElement>('mh-button')[1]!.click();
    await drawn(view);
    expect([dialog(view).open, closed.mock.calls.length, library.change.mock.calls.length]).toEqual([false, 1, 0]);
  });

  test('is not a yes with a tap beside the question', async () => {
    const { view, closed } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    const gone = view.leave();
    await drawn(view);
    dialog(view).dispatchEvent(new CustomEvent('cancel', { detail: { by: 'scrim' }, bubbles: true, composed: true }));
    expect(await gone).toBe(false);
    await drawn(view);
    expect([dialog(view).open, closed.mock.calls.length]).toEqual([false, 0]);
  });

  test('can be asked by the page as well, which hears whether it may go on', async () => {
    const { view, closed } = await show();
    expect(await view.leave()).toBe(true);
    await edit(view, (editor) => editor.rename('Zithoek'));
    const [one, two] = [view.leave(), view.leave()];
    await drawn(view);
    dialog(view).querySelectorAll<HTMLElement>('mh-button')[1]!.click();
    expect(await Promise.all([one, two])).toEqual([true, true]);
    expect(closed).not.toHaveBeenCalled();
    view.open = false;
    await view.updateComplete;
    expect(await view.leave()).toBe(true);
  });

  test('knows of what was typed a moment ago', async () => {
    const { view, closed } = await show();
    await open(view, 'Tekst');
    const area = viewOf(view)!.shadowRoot!.querySelector('textarea')!;
    area.value = TEXT.replace('Leeshoek', 'Zithoek');
    area.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    sheet(view).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    await drawn(view);
    expect([dialog(view).open, closed.mock.calls.length]).toEqual([true, 0]);
  });
});

describe('saving', () => {
  test('keeps it under its own number, and goes on with it', async () => {
    const { view, library, closed } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect(library.change.mock.calls).toEqual([[[{ save: { id: ID, text: textOf('Zithoek') } }]]]);
    expect([said(view), viewOf(view)!.editor.draft().changed, closed.mock.calls.length]).toEqual([t('template.saved', { name: 'Zithoek' }), false, 0]);
    expect(inside(view, '.told').getAttribute('aria-live')).toBe('polite');
    // what was done can still be undone, and that is a change again
    await press(view, 'Ongedaan maken');
    expect([nameNow(view), viewOf(view)!.editor.draft().changed, said(view)]).toEqual(['Leeshoek', true, '']);
    expect(library.list().items[0]!.text).toBe(textOf('Zithoek'));
  });

  test('keeps the text the way it is written', async () => {
    const { view, library } = await show({ entries: [], opened: { id: OTHER, text: '<template for="light" name="Leeshoek"><face size="small"><name/></face></template>' } });
    await press(view, 'Bewaren');
    expect(library.list().items).toMatchObject([{ id: OTHER, text: TEXT, from: 'house' }]);
    expect(sheet(view).subheading).toContain(t('template.of'));
  });

  test('can be done with a mistake, and says what comes of it', async () => {
    const { view, library } = await show({ tiles: 6 });
    await edit(view, (editor) => editor.type(textOf('Leeshoek', '<nmae/>')));
    await press(view, 'Bewaren');
    expect([library.list().items[0]!.text, said(view)]).toEqual([textOf('Leeshoek', '<nmae/>'), `${t('template.saved', { name: 'Leeshoek' })} ${t('template.plain.one')}`]);
  });

  test('of a text that cannot even be read does the same', async () => {
    const { view, library } = await show();
    const broken = '<template name="Leeshoek" for="light">\n<face size="small">';
    await edit(view, (editor) => editor.type(broken));
    await press(view, 'Bewaren');
    expect([library.list().items[0]!.text, said(view)]).toEqual([broken, expect.stringContaining(t('template.saved', { name: 'Leeshoek' }))]);
  });

  test('away from home says that the other screens wait', async () => {
    const { view, library } = await show();
    library.say({ where: 'away' });
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect([said(view), library.change.mock.calls[0]]).toEqual([t('template.savedAway', { name: 'Zithoek' }), [[{ save: { id: ID, text: textOf('Zithoek') } }]]]);
    // it is still what this device wrote
    await edit(view, (editor) => editor.rename('Hoek'));
    await press(view, 'Bewaren');
    expect(library.change.mock.calls[1]).toEqual([[{ save: { id: ID, text: textOf('Hoek') } }]]);
  });

  test('says of a text of somebody else that it is, also when it was changed here', async () => {
    const { view, library } = await show({ entries: [], opened: { id: OTHER, text: TEXT, pasted: true } });
    expect(sheet(view).subheading).toContain(t('template.ofOther'));
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect(library.change.mock.calls[0]).toEqual([[{ save: { id: OTHER, text: textOf('Zithoek'), pasted: true } }]]);
    expect(said(view)).toBe(`${t('template.saved', { name: 'Zithoek' })} ${t('template.waits')}`);
    // nobody said yes to it, so the next one waits as well
    await edit(view, (editor) => editor.rename('Hoek'));
    await press(view, 'Bewaren');
    expect(library.list().items).toMatchObject([{ id: OTHER, text: textOf('Hoek'), from: 'other', waiting: true }]);
  });

  test('of one that waits here for a yes lets it wait', async () => {
    const { view, library } = await show({ entries: [{ id: ID, text: TEXT, from: 'other', waiting: true }] });
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect(library.change.mock.calls[0]).toEqual([[{ save: { id: ID, text: textOf('Zithoek'), pasted: true } }]]);
  });

  test('of one that somebody said yes to makes it one of the house', async () => {
    const { view, library } = await show({ entries: [{ id: ID, text: TEXT, from: 'other', rev: 4, consent: 4 }] });
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect(library.list().items).toMatchObject([{ from: 'house', text: textOf('Zithoek') }]);
  });

  test.each<[TemplatesRefusal, string]>([
    ['at-home', t('templates.no.at-home')], ['role', t('templates.no.role')], ['bad', t('templates.no.bad')], ['too-big', t('templates.no.too-big')],
    ['full', t('templates.full', { max: 64 })], ['unreachable', t('templates.no.unreachable')], ['busy', t('templates.no.busy')],
  ])('that is refused (%s) says why, and leaves everything as it is', async (why, sentence) => {
    const { view, library, closed } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    library.refuse(why);
    await press(view, 'Bewaren');
    expect([said(view).replace(/\d+ sjablonen/, 'N sjablonen'), inside(view, '.told mh-note').getAttribute('role')]).toEqual([sentence.replace(/\d+ sjablonen/, 'N sjablonen'), 'alert']);
    expect([nameNow(view), viewOf(view)!.editor.draft().changed, viewOf(view)!.editor.draft().canUndo, sheet(view).open, closed.mock.calls.length]).toEqual(['Zithoek', true, true, true, 0]);
    library.refuse(null);
    await press(view, 'Bewaren');
    expect(said(view)).toBe(t('template.saved', { name: 'Zithoek' }));
  });

  test('goes once at a time, and what is done meanwhile is still a change', async () => {
    const { view, library } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    let done = (_: { ok: true }): void => {};
    library.change.mockImplementationOnce(() => new Promise((resolve) => { done = resolve; }));
    await press(view, 'Bewaren');
    expect(buttonOf(view, 'Bewaren').busy).toBe(true);
    buttonOf(view, 'Bewaren').click();
    await edit(view, (editor) => editor.rename('Hoek'));
    done({ ok: true });
    await vi.waitFor(() => { expect(buttonOf(view, 'Bewaren').busy).toBe(false); });
    expect([library.change.mock.calls.length, viewOf(view)!.editor.draft().changed]).toEqual([1, true]);
  });
});

describe('what happens elsewhere', () => {
  const note = (view: Window): string => words(view.shadowRoot!.querySelector('.elsewhere'));

  test('to this template is said, and saving goes over it', async () => {
    const { view, library } = await show();
    expect(note(view)).toBe('');
    library.put([{ id: ID, text: textOf('Keuken'), rev: 5 }]);
    await drawn(view);
    expect([note(view), inside(view, '.elsewhere').getAttribute('role'), sheet(view).heading]).toEqual([t('template.elsewhere'), 'status', 'Leeshoek']);
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect([note(view), library.list().items[0]!.text]).toEqual(['', textOf('Zithoek')]);
  });

  test('when it was thrown away is that saving brings it back', async () => {
    const { view, library } = await show();
    library.put([]);
    await drawn(view);
    expect(note(view)).toBe(t('template.gone'));
    await press(view, 'Bewaren');
    expect([note(view), library.list().items.map(({ id }) => id)]).toEqual(['', [ID]]);
  });

  test('is that it is kept when only the answer got lost on its way', async () => {
    const { view, library } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    // the hub did it, and the page reads what is there now
    library.change.mockImplementationOnce(async ([op]) => { queueMicrotask(() => { library.put([{ id: ID, text: (op as { save: { text: string } }).save.text, rev: 5 }]); }); return { ok: false, error: 'unreachable' }; });
    await press(view, 'Bewaren');
    expect([note(view), said(view), viewOf(view)!.editor.draft().changed]).toEqual(['', t('template.saved', { name: 'Zithoek' }), false]);
    expect(await view.leave()).toBe(true);
  });

  test('is that too for one that is new here, and what was done since then is still a change', async () => {
    const { view, library } = await show({ entries: [], opened: { id: OTHER, text: TEXT } });
    library.refuse('unreachable');
    await press(view, 'Bewaren');
    expect(said(view)).toBe(t('templates.no.unreachable'));
    await edit(view, (editor) => editor.rename('Hoek'));
    library.put([{ id: OTHER, text: TEXT, rev: 5 }]);
    await drawn(view);
    expect([note(view), said(view), viewOf(view)!.editor.draft().changed]).toEqual(['', '', true]);
    await edit(view, (editor) => editor.undo());
    expect(viewOf(view)!.editor.draft().changed).toBe(false);
  });

  test('is nothing when it is just what is written here', async () => {
    const { view, library } = await show();
    await edit(view, (editor) => editor.rename('Zithoek'));
    library.put([{ id: ID, text: textOf('Zithoek'), rev: 5 }]);
    await drawn(view);
    expect([note(view), viewOf(view)!.editor.draft().changed]).toEqual(['', false]);
    library.put([{ id: ID, text: textOf('Keuken'), rev: 6 }]);
    await drawn(view);
    expect(note(view)).toBe(t('template.elsewhere'));
  });

  test('is not known while the templates are not there', async () => {
    const { view, library } = await show();
    library.say({ why: 'wait' });
    library.put([]);
    await drawn(view);
    expect(note(view)).toBe('');
  });

  test('to another template, or back to what it was, is nothing', async () => {
    const { view, library } = await show();
    library.put([{ id: ID, text: TEXT, rev: 9 }, { id: OTHER, text: textOf('Keuken') }]);
    await drawn(view);
    expect(note(view)).toBe('');
  });

  test('is nothing for one that is new here', async () => {
    const { view } = await show({ entries: [], opened: { id: OTHER, text: TEXT } });
    expect(note(view)).toBe('');
  });
});

describe('a copy', () => {
  test('goes on with what is there, under a name of its own, and leaves the other one as it was kept', async () => {
    const { view, library, heard } = await show({ entries: [{ id: ID, text: TEXT }, { id: OTHER, text: textOf('Leeshoek kopie') }] });
    await edit(view, (editor) => editor.setText([0, 0], 'x'));
    await edit(view, (editor) => editor.add([0], 'icon'));
    await press(view, 'Kopie maken');
    const { id, text } = viewOf(view)!.editor.draft();
    expect([id === ID, /^tpl-[0-9a-z-]{16,}$/.test(id), text]).toEqual([false, true, textOf('Leeshoek kopie 2', '<name/>\n    <icon/>')]);
    expect([sheet(view).heading, said(view), library.change.mock.calls.length]).toEqual(['Leeshoek kopie 2', t('template.copied', { name: 'Leeshoek kopie 2' }), 0]);
    await vi.waitFor(() => { expect((heard.at(-1)!.draft as { id: string }).id).toBe(id); });
    // nobody has it yet, so it is not left without a question
    void view.leave();
    await drawn(view);
    expect(dialog(view).open).toBe(true);
    dialog(view).querySelector<HTMLElement>('mh-button')!.click();
    await press(view, 'Bewaren');
    expect(library.list().items.map((entry) => entry.id)).toEqual([ID, OTHER, id]);
    expect(await view.leave()).toBe(true);
  });

  test('can be made while the other one is still being kept', async () => {
    const { view, library } = await show();
    let done = (_: { ok: true }): void => {};
    library.change.mockImplementationOnce(() => new Promise((resolve) => { done = resolve; }));
    await press(view, 'Bewaren');
    await press(view, 'Kopie maken');
    expect(buttonOf(view, 'Bewaren').busy).toBe(false);
    done({ ok: true });
    await drawn(view);
    // that the other one is kept says nothing about this one
    expect(said(view)).toBe(t('template.copied', { name: 'Leeshoek kopie' }));
    void view.leave();
    await drawn(view);
    expect(dialog(view).open).toBe(true);
  });

  test('is on no tile, whatever the other one is on', async () => {
    const { view } = await show({ tiles: 9 });
    expect([viewOf(view)!.editor.draft().id, preview(view).tiles]).toEqual([ID, 9]);
    await press(view, 'Kopie maken');
    expect([sheet(view).subheading, preview(view).tiles, view.shadowRoot!.querySelector('.live')]).toEqual(['Sjabloon van het huis · voor Lamp · op geen tegel', 0, null]);
    await open(view, 'Tekst');
    expect(viewOf(view)!.tiles).toBe(0);
    await press(view, 'Bewaren');
    expect(sheet(view).subheading).toBe('Sjabloon van het huis · voor Lamp · op geen tegel');
  });

  test('of a text of somebody else is that too', async () => {
    const { view, library } = await show({ entries: [], opened: { id: OTHER, text: TEXT, pasted: true } });
    await press(view, 'Kopie maken');
    await press(view, 'Bewaren');
    expect(library.change.mock.calls[0]![0][0]).toMatchObject({ save: { pasted: true } });
  });
});

describe('a copy of one of somebody else that has a yes', () => {
  const CSS = '::part(tpl) { position: relative; opacity: 0 }';
  const STYLED = textOf('Leeshoek', '<name/>', `\n  <css>\n${CSS}\n  </css>`);
  const theirs = { id: ID, text: STYLED, from: 'other' as const, rev: 4, consent: 4 };

  /** The window in a page that draws with the same templates, which hears what the window tells. */
  async function inPage({ text = STYLED, entries = [{ ...theirs, text }], allowed = false }: { text?: string; entries?: Partial<TemplateEntry>[]; allowed?: boolean } = {}) {
    const library = fakeTemplates(entries);
    const values = new Map<string, string>();
    const templates = createTemplates({
      library, storage: { getItem: (name) => values.get(name) ?? null, setItem: (name, value) => { values.set(name, value); }, removeItem: (name) => { values.delete(name); } },
      layout: () => hubLayout([]), themeOf: () => null, getDevice: () => LAMP, changed: () => {},
    });
    const shown = { theme: 't', style: RUSTIG_STYLE, seed: '#3f6837', safe: false, contrast: false, calm: false, useOnly: false, demo: false };
    templates.show(shown);
    if (allowed) templates.allowCss(ID, `\n${CSS}\n  `, true);
    const hear = (type: string, run: (detail: never) => void): void => {
      const listener = (event: Event): void => run((event as CustomEvent<never>).detail);
      document.addEventListener(type, listener);
      stops.push(() => document.removeEventListener(type, listener));
    };
    hear('template-draft', ({ draft }: { draft: Parameters<typeof templates.tryOut>[0] }) => templates.tryOut(draft));
    hear('template-css', ({ id, css, on }: { id: string; css: string; on: boolean }) => templates.allowCss(id, css, on));
    stops.push(() => templates.stop());
    const { view } = await show({ opened: { id: ID, text }, cssAllowed: templates.cssAllowed });
    view.library = templates.library;
    await drawn(view);
    /** What the CSS of a template does on a tile here, or on a tablet that may only use the dashboard. */
    const does = (id: string, useOnly = false): string => {
      const now = templates.show({ ...shown, useOnly });
      const { prepared } = now.choose({ ...tileOf('light').spec, template: { use: id } } as never, LAMP);
      return prepared ? [...now.sheet(prepared)?.cssRules ?? []].map((rule) => rule.cssText).join(' ') : 'nothing';
    };
    return { view, library, templates, does, id: () => viewOf(view)!.editor.draft().id };
  }

  test('is of somebody else too when it is kept, with the same yes, and its CSS does no more than in the preview', async () => {
    const { view, library, does, id } = await inPage();
    await press(view, 'Kopie maken');
    expect([preview(view).list, sheet(view).subheading]).toEqual(['narrow', 'Sjabloon van een ander · voor Lamp · op geen tegel']);
    expect(does(id())).not.toContain('opacity');
    await press(view, 'Bewaren');
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), from: 'other', consent: library.list().items.at(-1)!.rev });
    expect(said(view)).toBe(t('template.saved', { name: 'Leeshoek kopie' }));
    expect([preview(view).list, preview(view).house, sheet(view).subheading]).toEqual(['narrow', false, 'Sjabloon van een ander · voor Lamp · op geen tegel']);
    expect([does(id()), does(id(), true)].filter((css) => css.includes('opacity'))).toEqual([]);
  });

  test('is of somebody else too when that one was written with other ends of lines than the editor has', async () => {
    const { view, library, does, id } = await inPage({ text: STYLED.replace(/\n/g, '\r\n') });
    await press(view, 'Kopie maken');
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['narrow', false]);
    await press(view, 'Bewaren');
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), from: 'other' });
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['narrow', false]);
  });

  test('keeps on this device what its CSS may do here, and only here', async () => {
    const { view, library, does, id } = await inPage({ allowed: true });
    await press(view, 'Kopie maken');
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['wide', true]);
    await press(view, 'Bewaren');
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), from: 'other' });
    expect([preview(view).list, does(id()).includes('opacity'), does(id(), true).includes('opacity')]).toEqual(['wide', true, false]);
  });

  test('is of somebody else still when the other one is thrown away meanwhile', async () => {
    const { view, library, does, id } = await inPage();
    await press(view, 'Kopie maken');
    library.put([]);
    await drawn(view);
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['narrow', false]);
    await press(view, 'Bewaren');
    expect(library.list().items).toMatchObject([{ id: id(), from: 'other' }]);
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['narrow', false]);
  });

  test('may do what the other one may on this device by then, not what that was when it was made', async () => {
    const { view, templates, does, id } = await inPage();
    await press(view, 'Kopie maken');
    templates.allowCss(ID, `\n${CSS}\n  `, true);
    await press(view, 'Bewaren');
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['wide', true]);
  });

  test('is of the house once its CSS is that of who writes here', async () => {
    const { view, library, does, id } = await inPage();
    await press(view, 'Kopie maken');
    await edit(view, (editor) => editor.css('::part(tpl) { opacity: 0.5 }'));
    expect(sheet(view).subheading).toContain(t('template.of'));
    await press(view, 'Bewaren');
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), from: 'house' });
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['wide', true]);
  });

  test('stays one of somebody else while its text cannot be read', async () => {
    const { view, library, id } = await inPage();
    await press(view, 'Kopie maken');
    await edit(view, (editor) => editor.type('<template name="Leeshoek kopie" for="light">\n<face size="small">'));
    await press(view, 'Bewaren');
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), from: 'other' });
  });

  test('waits when the yes does not get there, and saving once more gives it', async () => {
    const { view, library, does, id } = await inPage({ allowed: true });
    await press(view, 'Kopie maken');
    const change = library.change.getMockImplementation()!;
    library.change.mockImplementationOnce(change).mockImplementationOnce(async () => ({ ok: false, error: 'busy' }));
    await press(view, 'Bewaren');
    expect(said(view)).toBe(`${t('template.saved', { name: 'Leeshoek kopie' })} ${t('template.waits')}`);
    expect(library.list().items.at(-1)).toMatchObject({ id: id(), waiting: true });
    await press(view, 'Bewaren');
    expect([said(view), library.list().items.at(-1)!.waiting]).toEqual([t('template.saved', { name: 'Leeshoek kopie' }), undefined]);
    expect([preview(view).list, does(id()).includes('opacity')]).toEqual(['wide', true]);
  });

  test('away from home waits for a yes there, and is not made one of this device', async () => {
    const { view, library, does, id } = await inPage();
    library.say({ where: 'away' });
    await press(view, 'Kopie maken');
    await press(view, 'Bewaren');
    expect(library.change.mock.calls).toEqual([[[{ save: { id: id(), text: STYLED.replace('Leeshoek', 'Leeshoek kopie'), pasted: true } }]]]);
    expect(said(view)).toBe(t('template.savedAway', { name: 'Leeshoek kopie' }));
    expect(does(id())).not.toContain('opacity');
  });

  test('leaves the other one what it is: changed here it is one of the house, and the preview says so', async () => {
    const copied = { ...theirs, id: OTHER, text: STYLED.replace('Leeshoek', 'Leeshoek kopie') };
    const { view, does } = await inPage({ entries: [theirs, copied] });
    expect([preview(view).list, does(ID).includes('opacity')]).toEqual(['narrow', false]);
    await edit(view, (editor) => editor.rename('Zithoek'));
    await press(view, 'Bewaren');
    expect([preview(view).list, does(ID).includes('opacity')]).toEqual(['wide', true]);
  });
});

describe('the tiles of the dashboard', () => {
  test('hear of what is written at most once for every picture, and of nothing when it is what is kept', async () => {
    const { view, heard } = await show();
    await frame();
    await frame();
    expect(heard).toEqual([]);
    const { editor } = viewOf(view)!;
    editor.rename('Een');
    editor.rename('Twee');
    await view.updateComplete;
    editor.rename('Drie');
    await view.updateComplete;
    await frame();
    await frame();
    expect(heard).toEqual([{ draft: { id: ID, text: textOf('Drie') } }]);
    editor.undo();
    editor.undo();
    editor.undo();
    await view.updateComplete;
    await frame();
    await frame();
    expect(heard).toEqual([expect.anything(), { draft: null }]);
  });

  test('are as they were when it closes', async () => {
    const { view, heard } = await show();
    await edit(view, (editor) => editor.rename('Een'));
    await frame();
    await frame();
    view.open = false;
    await view.updateComplete;
    expect(heard.at(-1)).toEqual({ draft: null });
    await frame();
    await frame();
    expect(heard).toHaveLength(2);
  });

  test('try one that is new or waits, although nothing was changed', async () => {
    const { heard } = await show({ entries: [], opened: { id: OTHER, text: TEXT, pasted: true } });
    await frame();
    await frame();
    expect(heard).toEqual([{ draft: { id: OTHER, text: TEXT, pasted: true } }]);
  });
});

describe('without saving', () => {
  test('nothing is kept or sent, whatever is done', async () => {
    const kept = vi.spyOn(Storage.prototype, 'setItem');
    const { view, library, actions, store } = await show({ tiles: 3 });
    const control = vi.spyOn(store, 'control');
    await edit(view, (editor) => { editor.rename('Zithoek'); editor.add([0], 'icon'); });
    await open(view, 'Tekst');
    const area = viewOf(view)!.shadowRoot!.querySelector('textarea')!;
    area.value = textOf('Hoek', '<toggle/><dial/>');
    area.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    await frame();
    await open(view, 'Eigen CSS');
    await edit(view, (editor) => editor.css('::part(tpl) { color: blue }'));
    await press(view, 'Ongedaan maken');
    await press(view, 'Kopie maken');
    sheet(view).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    await drawn(view);
    dialog(view).querySelectorAll<HTMLElement>('mh-button')[1]!.click();
    await drawn(view);
    expect([library.change.mock.calls, kept.mock.calls, control.mock.calls, Object.values(actions).flatMap((spy) => spy.mock.calls)]).toEqual([[], [], [], []]);
  });
});

describe('the example', () => {
  test('is the device it was opened for, another one, or one for what it is for now', async () => {
    const { view, ctx } = await show({ opened: { id: ID, text: TEXT, deviceId: 'lamp' } });
    expect(preview(view).example.device!.id).toBe('lamp');
    const select = inside<HTMLSelectElement>(preview(view), 'select');
    select.value = '0';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await drawn(view);
    expect([preview(view).example.device!.id, viewOf(view)!.device!.device.id, viewOf(view)!.scope!.read('name')]).toEqual(['b', 'b', expect.objectContaining({ text: 'Bureaulamp' })]);
    await edit(view, (editor) => editor.kinds(['sensor']));
    expect([preview(view).example.device!.id, preview(view).example.spec.kind]).toEqual(['garden', 'sensor']);
    // back at a lamp it is a lamp again
    await edit(view, (editor) => editor.kinds(['light', 'sensor']));
    expect(preview(view).example.device!.id).toBe('garden');
    expect(ctx.store.getDevices()).toHaveLength(3);
  });

  test('has the devices that the template asks for, and lets them be others', async () => {
    const slot = '\n  <slot name="buiten" label="Buiten" for="sensor"/>';
    const { view } = await show({ opened: { id: ID, text: textOf('Leeshoek', '<text>{buiten}</text>', slot), deviceId: 'lamp' } });
    expect([preview(view).slots, viewOf(view)!.scope!.read('buiten')]).toEqual([{ buiten: { deviceId: 'garden', capabilityId: 'measure_temperature' } }, expect.objectContaining({ kind: 'cap' })]);
    const { slots } = preview(view);
    await edit(view, (editor) => editor.rename('Anders'));
    expect(preview(view).slots).toBe(slots);
    const heard = record(document, 'slots');
    preview(view).dispatchEvent(new CustomEvent('slots', { detail: { slots: { buiten: { deviceId: 'b', capabilityId: 'dim' } } }, bubbles: true, composed: true }));
    await drawn(view);
    expect([preview(view).slots, heard]).toEqual([{ buiten: { deviceId: 'b', capabilityId: 'dim' } }, []]);
  });

  test('says of a device that it lacks something once somebody chose that, and not while it only stands in as an example', async () => {
    const slot = '\n  <slot name="buiten" label="Buiten" optional="true"/>';
    const { view } = await show({ opened: { id: ID, text: textOf('Leeshoek', '<text>{buiten.flauwekul}</text>', slot), deviceId: 'lamp' } });
    await open(view, 'Tekst');
    const said = (): string => words(viewOf(view)!.shadowRoot!.querySelector('.problems'));
    expect(Object.keys(preview(view).slots)).toEqual(['buiten']);
    expect(said()).not.toContain('buiten.flauwekul');
    preview(view).dispatchEvent(new CustomEvent('slots', { detail: { slots: { buiten: { deviceId: 'garden' } } }, bubbles: true, composed: true }));
    await drawn(view);
    await drawn(view);
    expect(said()).toContain('buiten.flauwekul');
  });
});

describe('its own CSS', () => {
  const STYLED = textOf('Leeshoek', '<name/>', '\n  <css>\n::part(tpl) { color: blue }\n  </css>');
  const css = '::part(tpl) { color: blue }';
  const listOf = async (view: Window): Promise<string[]> => { await open(view, 'Eigen CSS'); return [viewOf(view)!.list!, preview(view).list]; };

  test('may do what the device allows it, the same in the text and on the tiles', async () => {
    expect(await listOf((await show({ opened: { id: ID, text: STYLED } })).view)).toEqual(['wide', 'wide']);
    expect(await listOf((await show({ entries: [], opened: { id: ID, text: STYLED, pasted: true } })).view)).toEqual(['narrow', 'narrow']);
    const cssAllowed = vi.fn((_id: string, own: string) => own.trim() === css);
    expect(await listOf((await show({ entries: [], opened: { id: ID, text: STYLED, pasted: true }, cssAllowed })).view)).toEqual(['wide', 'wide']);
    expect(cssAllowed.mock.calls.every(([id]) => id === ID)).toBe(true);
  });

  test('of another one that is not allowed here is not of the house in a copy either', async () => {
    const entries = [{ id: OTHER, text: STYLED, from: 'other' as const, rev: 3, consent: 3 }];
    expect(await listOf((await show({ entries, opened: { id: ID, text: STYLED } })).view)).toEqual(['narrow', 'narrow']);
    expect(await listOf((await show({ entries, opened: { id: ID, text: STYLED }, cssAllowed: (id) => id === OTHER })).view)).toEqual(['wide', 'wide']);
  });
});
