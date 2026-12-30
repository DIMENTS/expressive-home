// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import type { Mode } from '../../../src/theme/types';
import { cssFieldStyles } from '../../../src/ui/panels/css-field';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import '../../../src/ui/panels/template-css';
import type { MhTemplateCss } from '../../../src/ui/panels/template-css';
import '../../../src/ui/panels/template-text';
import { editing, type Editing } from '../../helpers/editing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record } from '../../helpers/mount';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';
import '../../helpers/shadow-focus';

type View = MhTemplateCss & { updateComplete: Promise<unknown> };
interface Shown extends Editing { view: View }
type Looks = Record<Mode, Record<string, string>>;

const look = (mode: Mode) => computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode, density: 'comfortable' }, false);
const LOOKS: Looks = { light: look('light'), dark: look('dark') };

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = ({ view }: Shown, selector: string): HTMLElement[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const button = ({ view }: Shown, name: string): HTMLElement | undefined => [...view.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => words(one) === name);
const area = ({ view }: Shown): HTMLTextAreaElement => inside<HTMLTextAreaElement>(view, 'textarea');
const messages = (shown: Shown): string[] => all(shown, '.messages li').map(words);
const notes = (shown: Shown): string[] => all(shown, 'mh-note').map(words);
const legible = (shown: Shown): string[] => all(shown, '.legible li, p.legible').map(words);
const names = (shown: Shown): string[] => all(shown, '.rows .row').map((row) => `${words(row.querySelector('code'))}: ${words(row.querySelector('.label > span'))}`);
const cssNow = ({ editor }: Shown): string | undefined => editor.draft().read.draft?.css;

/** A template with these blocks and this CSS. */
const withCss = (css: string, blocks = '<row part="rij"><text part="kop">Hoi</text></row><name part="kop"/>'): string => inFace(blocks, { before: `<css>${css}</css>` });

interface Options { looks?: Looks | null; list?: 'wide' | 'narrow'; files?: Editing['ctx']['files']; translate?: ReturnType<typeof createTranslate> }
async function show(text: string, { looks = LOOKS, list = 'wide', files, translate }: Options = {}): Promise<Shown> {
  const edited = editing(text, translate ? { translate } : {});
  const ctx = files ? { ...edited.ctx, files } : edited.ctx;
  return { ...edited, ctx, view: await mount<View>('mh-template-css', { editor: edited.editor, ctx, looks, list }) };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.restoreAllMocks(); });

function enter(shown: Shown, text: string): void {
  area(shown).value = text;
  area(shown).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}
/** Types a text and rests for so long; it counts after 300 ms. */
async function type(shown: Shown, text: string, rest = 300): Promise<void> {
  enter(shown, text);
  await vi.advanceTimersByTimeAsync(rest);
  await shown.view.updateComplete;
}

describe('the CSS of a template', () => {
  test('stands in a field of its own, under what CSS is for and what a template is for', async () => {
    const shown = await show(withCss('::part(kop) { color: red }'));
    expect(words(inside(shown.view, 'p'))).toBe('CSS verandert hoe de tegel eruitziet; een sjabloon bepaalt wat erin staat.');
    expect([area(shown).value, area(shown).getAttribute('aria-label'), area(shown).getAttribute('spellcheck')]).toEqual(['::part(kop) { color: red }', 'Eigen CSS', 'false']);
    expect(messages(shown)).toEqual(['Alles wordt gebruikt.']);
    expect(notes(shown)).toEqual([]);
    expect(area(await show(ROUND_DIMMER)).value).toBe('');
  });

  test('can use the names that are in this template: the face, the blocks there are and what they are called here', async () => {
    const shown = await show(withCss('', '<row part="rij"><dial of="dim"><icon/></dial><text part="kop">Hoi</text></row><name part="kop"/>'));
    expect(names(shown)).toEqual([
      'tpl: Alles wat een sjabloon op een tegel zet', 'block: Elk blok van een sjabloon', 'block-row: Een rij in een sjabloon', 'block-dial: De plek van een draaiknop in een sjabloon',
      'block-icon: Een icoon in een sjabloon', 'block-text: Een tekst in een sjabloon', 'block-name: De naam in een sjabloon', 'rij: Rij', 'kop: Tekst, Naam',
    ]);
    // of what is made in another view as well
    shown.editor.add([0], 'bar', { props: { part: 'peil' } });
    await shown.view.updateComplete;
    expect(names(shown)).toEqual(expect.arrayContaining(['block-bar: Een balk in een sjabloon', 'peil: Balk']));
  });

  test('says of a name that only looks like that of a kind of block which blocks have it', async () => {
    const shown = await show(withCss('', '<row><text part="block-foo">Hoi</text><text part="block-name">Hoi</text></row>'));
    expect(names(shown).slice(-3)).toEqual(['block-text: Een tekst in een sjabloon', 'block-foo: Tekst', 'block-name: Tekst']);
    const both = await show(withCss('', '<row><text part="block-name">Hoi</text><name/></row>'), { translate: createTranslate('en') });
    expect(names(both).filter((row) => row.startsWith('block-name'))).toEqual(['block-name: The name in a template']);
  });

  test('never gets a hyphen in a name that goes on on the next line', () => {
    expect(cssFieldStyles.cssText).toMatch(/\.row \.label code \{[^}]*hyphens: none;/);
  });

  test('gets an empty rule for a name at the end', async () => {
    const shown = await show(withCss('::part(tpl) { gap: 4px }'));
    const row = all(shown, '.rows .row').find((one) => words(one.querySelector('code')) === 'kop')!;
    row.querySelector<HTMLElement>('mh-button')!.click();
    await vi.advanceTimersByTimeAsync(300);
    expect(cssNow(shown)).toBe('::part(tpl) { gap: 4px }\n\n::part(kop) {\n  \n}\n');
    expect(row.querySelector('mh-button')!.getAttribute('label')).toBe('Invoegen: kop');
  });

  test('names what of it does not work, with its line in this field and why', async () => {
    const shown = await show(withCss('::part(kop) {\n  color: red;\n  position: fixed;\n}\n::part(weg) { color: red }\n::part(tile) { color: red }'));
    expect(messages(shown)).toEqual([
      'Regel 3: position: fixed, kan niet, ook niet binnen de doos', 'Regel 5: ::part(weg), alleen ::part() met een onderdeel van de lijst', 'Regel 6: ::part(tile), alleen ::part() met een onderdeel van de lijst',
    ]);
    // what is written here is not waiting for anybody
    await type(shown, '::part(tpl) { font-size: 60px }');
    expect(messages(shown).every((line) => !line.includes('werkt pas'))).toBe(true);
    expect(messages(shown)).toHaveLength(1);
  });

  test('is said not to work at all as soon as it looks like an alarm, by day or at night', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const shown = await show(withCss(`::part(tpl) { background: ${LOOKS[mode]['--c-error-container']} }`));
      expect([mode, notes(shown), messages(shown)]).toEqual([mode, ['Deze CSS lijkt te veel op een alarm en werkt daarom niet.'], []]);
      await type(shown, '::part(tpl) { background: #3355aa }');
      expect([mode, notes(shown), messages(shown)]).toEqual([mode, [], ['Alles wordt gebruikt.']]);
    }
  });

  test('of somebody else that was not allowed on this device is read by the short list, and says so', async () => {
    const css = '::part(kop) { color: red }\n::part(kop) { transform: rotate(4deg) }\n@keyframes wiebel { to { opacity: 0 } }';
    const SAID = 'Deze CSS is van een ander en op dit apparaat niet toegestaan. Alleen kleuren en vormen die niets kunnen verstoppen werken, ook in het voorbeeld.';
    const shown = await show(withCss(css), { list: 'narrow' });
    expect(notes(shown)).toEqual([SAID]);
    expect(messages(shown)).toEqual(['Regel 2: transform, werkt pas als je het toestaat', 'Regel 3: @keyframes, kan niet; weggelaten']);
    shown.view.list = 'wide';
    await shown.view.updateComplete;
    expect([notes(shown), messages(shown)]).toEqual([[], ['Alles wordt gebruikt.']]);
    // without any CSS there is nothing to allow
    expect(notes(await show(ROUND_DIMMER, { list: 'narrow' }))).toEqual([]);
  });

  test('reads in English too', async () => {
    const shown = await show(withCss('::part(weg) { color: red }'), { translate: createTranslate('en'), list: 'narrow' });
    expect([messages(shown), notes(shown), legible(shown)]).toEqual([
      ['Line 1: ::part(weg), only ::part() with a part from the list'],
      ['This CSS is by somebody else and is not allowed on this device. Only colours and shapes that cannot hide anything work, in the example as well.'], ['Easy to read'],
    ]);
  });
});

describe('how well it reads', () => {
  const dim = (over: Partial<Record<Mode, Record<string, string>>>): Looks => ({ light: { ...LOOKS.light, ...over.light }, dark: { ...LOOKS.dark, ...over.dark } });
  const BLOCKS = '<text colour="primary">a</text><chip colour="tertiary">b</chip>';

  test('is said of the colours its blocks have, on and off, by day and at night', async () => {
    expect(legible(await show(withCss('', BLOCKS)))).toEqual(['Goed leesbaar']);
    const looks = dim({ light: { '--block-primary-fg': LOOKS.light['--tile-bg']! }, dark: { '--block-on-tertiary-on-fill': '#777777', '--block-on-tertiary-fill': '#777777' } });
    expect(legible(await show(withCss('', BLOCKS), { looks }))).toEqual([
      expect.stringMatching(/^Hoofdkleur · Uit · Licht: te weinig verschil met de tegel \(1,\d op 1\)$/), 'Derde kleur · Aan · Donker: te weinig verschil met de tegel (1,0 op 1)',
    ]);
  });

  test('is not said of a colour that it does not have, nor of a tint only a pill or only letters have', async () => {
    const grey = '#777777';
    const looks = dim({ light: { '--block-secondary-fg': grey, '--block-secondary-fill': grey, '--block-secondary-on-fill': grey, '--block-primary-fill': grey, '--block-primary-on-fill': grey, '--block-tertiary-fg': grey } });
    expect(legible(await show(withCss('', BLOCKS), { looks }))).toEqual(['Goed leesbaar']);
  });

  test('a colour of what holds a block is that of the block, and small words without one are quiet', async () => {
    const looks = dim({ light: { '--block-primary-fg': LOOKS.light['--tile-bg']! } });
    expect(legible(await show(withCss('', '<stack colour="primary"><row><name/></row></stack>'), { looks }))).toEqual([expect.stringContaining('Hoofdkleur · Uit · Licht')]);
    expect(legible(await show(withCss('', '<stack colour="primary"><name colour="secondary"/></stack>'), { looks }))).toEqual(['Goed leesbaar']);
    const quiet = dim({ dark: { '--block-muted-fg': LOOKS.dark['--tile-bg']! } });
    expect(legible(await show(withCss('', '<text size="s">a</text>'), { looks: quiet }))).toEqual([expect.stringContaining('Rustig · Uit · Donker')]);
    expect(legible(await show(withCss('', '<text size="m">a</text>'), { looks: quiet }))).toEqual(['Goed leesbaar']);
  });

  test('a line and a mark have to stand out less than letters, and so has the track under them', async () => {
    // 3 to 1 is enough for a bar, and not for a text
    const looks = dim({ light: { '--tile-bg': '#ffffff', '--block-primary-fg': '#8a8a8a', '--dial-track-off': '#8a8a8a' } });
    expect(legible(await show(withCss('', '<bar of="dim" colour="primary"/>'), { looks }))).toEqual(['Goed leesbaar']);
    expect(legible(await show(withCss('', '<text colour="primary">a</text>'), { looks }))).toEqual(['Hoofdkleur · Uit · Licht: te weinig verschil met de tegel (3,4 op 1)']);
    const track = dim({ dark: { '--dial-track-on': LOOKS.dark['--tile-on-bg']! } });
    expect(legible(await show(withCss('', '<dial of="dim"/>'), { looks: track }))).toEqual(['Draaiknop · Aan · Donker: te weinig verschil met de tegel (1,0 op 1)']);
    expect(legible(await show(withCss('', '<name/>'), { looks: track }))).toEqual(['Goed leesbaar']);
  });

  test('a colour that the CSS says of all blocks counts, and of one that it paints itself nothing is promised', async () => {
    const shown = await show(withCss('', BLOCKS));
    await type(shown, `::part(tpl) { --block-primary-fg: ${LOOKS.light['--tile-bg']} }`);
    expect(legible(shown)).toEqual(expect.arrayContaining([expect.stringContaining('Hoofdkleur · Uit · Licht')]));
    await type(shown, '::part(block-text) { color: #eeeeee }');
    expect(legible(shown)).toEqual([]);
    await type(shown, '::part(block-text) { letter-spacing: .1em }');
    expect(legible(shown)).toEqual(['Goed leesbaar']);
  });

  test('is not said without a look to measure in, nor of a template that draws nothing with a colour', async () => {
    expect(legible(await show(withCss('', BLOCKS), { looks: null }))).toEqual([]);
    expect(legible(await show(withCss('', '<spacer/>')))).toEqual([]);
  });
});

describe('writing it', () => {
  test('changes the template after a pause, and nobody outside hears the typing', async () => {
    const shown = await show(withCss('::part(kop) { color: red }'));
    const told = vi.fn();
    shown.editor.subscribe(told);
    const bubbled = record(document.body, 'input');
    enter(shown, '::part(kop) { color: blu');
    await vi.advanceTimersByTimeAsync(200);
    enter(shown, '::part(kop) { color: blue }');
    await vi.advanceTimersByTimeAsync(200);
    expect([told.mock.calls.length, cssNow(shown)]).toEqual([0, '::part(kop) { color: red }']);
    await vi.advanceTimersByTimeAsync(100);
    expect([told.mock.calls.length, cssNow(shown), area(shown).value, bubbled]).toEqual([1, '::part(kop) { color: blue }', '::part(kop) { color: blue }', []]);
  });

  test('counts at once when the field or the view is left', async () => {
    const shown = await show(withCss('a'));
    enter(shown, 'b');
    area(shown).dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    expect(cssNow(shown)).toBe('b');
    enter(shown, 'c');
    shown.view.remove();
    expect(cssNow(shown)).toBe('c');
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown.editor.draft().canUndo).toBe(true);
  });

  test('keeps what is typed as it is typed, also where the template keeps it another way', async () => {
    const shown = await show(withCss('a'));
    await type(shown, '  ');
    expect([cssNow(shown), area(shown).value]).toEqual(['', '  ']);
    await type(shown, '::part(kop)::after { content: "</css>" }');
    expect(area(shown).value).toBe('::part(kop)::after { content: "</css>" }');
    expect(shown.editor.draft().read.problems).toEqual([]);
  });

  test('is a step to undo in every view, and what is undone elsewhere stands here again', async () => {
    const shown = await show(withCss('::part(kop) { color: red }'));
    const text = await mount<HTMLElement & { updateComplete: Promise<unknown> }>('mh-template-text', { editor: shown.editor, ctx: shown.ctx, scope: shown.scope, device: shown.device });
    const inText = (): string => inside<HTMLTextAreaElement>(text, 'textarea').value;
    await type(shown, '::part(kop) { color: blue }');
    await text.updateComplete;
    expect(inText()).toContain('<css>::part(kop) { color: blue }</css>');
    shown.editor.add([0], 'spacer');
    shown.editor.undo();
    shown.editor.undo();
    await Promise.all([shown.view.updateComplete, text.updateComplete]);
    expect([area(shown).value, inText().includes('color: red')]).toEqual(['::part(kop) { color: red }', true]);
    shown.editor.redo();
    await shown.view.updateComplete;
    expect(area(shown).value).toBe('::part(kop) { color: blue }');
  });

  test('typing without a rest is one step, and after a rest another one', async () => {
    const shown = await show(withCss('a'));
    await type(shown, 'ab');
    await type(shown, 'abc', 1300);
    await type(shown, 'abcd');
    const seen: string[] = [];
    while (shown.editor.draft().canUndo) { shown.editor.undo(); seen.push(cssNow(shown)!); }
    expect(seen).toEqual(['abc', 'a']);
  });

  test('the keys for undoing are those of the template, also for what does not count yet', async () => {
    const shown = await show(withCss('a'));
    enter(shown, 'b');
    const undo = key(area(shown), 'z', { ctrlKey: true });
    await shown.view.updateComplete;
    expect([undo.defaultPrevented, area(shown).value, cssNow(shown)]).toEqual([true, 'a', 'a']);
    key(area(shown), 'z', { metaKey: true, shiftKey: true });
    await shown.view.updateComplete;
    expect(area(shown).value).toBe('b');
    const native = new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, composed: true, cancelable: true });
    area(shown).dispatchEvent(native);
    await shown.view.updateComplete;
    expect([native.defaultPrevented, area(shown).value]).toEqual([true, 'a']);
    expect(key(area(shown), 'z').defaultPrevented).toBe(false);
  });

  test('another template begins with its own', async () => {
    const shown = await show(withCss('a'));
    const { editor } = editing(withCss('b'));
    enter(shown, 'typed');
    shown.view.editor = editor;
    await shown.view.updateComplete;
    await vi.advanceTimersByTimeAsync(300);
    expect([area(shown).value, editor.draft().read.draft!.css, cssNow(shown)]).toEqual(['b', 'b', 'typed']);
  });

  test('waits while the text of the template cannot be read, and leads to where that is', async () => {
    const shown = await show(withCss('a'));
    shown.editor.type(shown.editor.draft().text.replace('</row>', ''));
    await shown.view.updateComplete;
    expect([area(shown).readOnly, notes(shown)]).toEqual([true, [expect.stringMatching(/^Regel 1: /)]]);
    expect(all(shown, '.rows mh-button').every((one) => (one as HTMLElement & { disabled: boolean }).disabled)).toBe(true);
    const asked = record<{ at: { from: number } }>(document.body, 'show-text');
    button(shown, 'Tekst')!.click();
    expect(asked).toEqual([{ at: expect.objectContaining({ from: expect.any(Number) }) }]);
    shown.editor.undo();
    await shown.view.updateComplete;
    expect([area(shown).readOnly, area(shown).value]).toEqual([false, 'a']);
  });
});

describe('a template that does nothing as it is', () => {
  const LONG = Array.from({ length: 300 }, () => `::part(kop) { color: #334455; letter-spacing: ${'0'.repeat(20)}.1em }`).join('\n');

  test('is not said to use all of its CSS while its text cannot be read', async () => {
    const shown = await show(withCss('::part(kop) { color: red }'));
    shown.editor.type(shown.editor.draft().text.replace('</row>', ''));
    await shown.view.updateComplete;
    expect(messages(shown)).toEqual([]);
    shown.editor.undo();
    await shown.view.updateComplete;
    expect(messages(shown)).toEqual(['Alles wordt gebruikt.']);
  });

  test('is said to have become too big here, where most of it is written, and not that all of its CSS is used', async () => {
    const shown = await show(withCss('::part(kop) { color: red }'));
    await type(shown, LONG);
    expect(shown.editor.draft().read.template).toBeNull();
    expect([notes(shown), messages(shown)]).toEqual([[expect.stringMatching(/^De tekst is \d+(,\d)? kB; hooguit 16 kB kan\.$/)], []]);
    expect(all(shown, 'mh-note[role="status"][tone="error"]')).toHaveLength(1);
    // nobody has to go anywhere else for it
    expect([button(shown, 'Tekst'), area(shown).readOnly]).toEqual([undefined, false]);
    await type(shown, `${LONG}\n::part(weg) { color: red }`);
    expect(messages(shown)).toEqual(['Regel 301: ::part(weg), alleen ::part() met een onderdeel van de lijst']);
    await type(shown, '::part(kop) { color: blue }');
    expect([notes(shown), messages(shown)]).toEqual([[], ['Alles wordt gebruikt.']]);
  });

  test('says both when it is too big and cannot be read, and leads to what cannot be read', async () => {
    const shown = await show(withCss(LONG));
    shown.editor.type(shown.editor.draft().text.replace('</row>', ''));
    await shown.view.updateComplete;
    expect(notes(shown)).toEqual([expect.stringMatching(/^Regel \d+: (?!De tekst is)/), expect.stringMatching(/^De tekst is/)]);
    const asked = record<{ at: { from: number } }>(document.body, 'show-text');
    button(shown, 'Tekst')!.click();
    expect(asked[0]!.at.from).toBeGreaterThan(0);
  });
});

describe('files of the house in it', () => {
  const files = () => filesContext(fakeFiles([{ name: 'zon', kind: 'icon' }, { name: 'meer' }, { name: 'gloed', noTile: true }]));

  test('come where the cursor is, as a step of their own', async () => {
    const shown = await show(withCss('::part(tpl) { background:  }'), { files: files() });
    const asked: PickFileDetail[] = [];
    shown.view.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
    area(shown).focus();
    area(shown).setSelectionRange(26, 26);
    button(shown, 'Invoegen uit Bestanden')!.click();
    asked[0]!.done('asset:meer');
    await vi.advanceTimersByTimeAsync(20);
    expect([asked[0]!.kind, cssNow(shown), area(shown).value]).toEqual(['picture', '::part(tpl) { background: url("asset:meer") }', '::part(tpl) { background: url("asset:meer") }']);
    shown.editor.undo();
    expect(cssNow(shown)).toBe('::part(tpl) { background:  }');
  });

  test('are not offered where there are none, and one that is not there or may not lie on a tile is named', async () => {
    expect(button(await show(withCss('a')), 'Invoegen uit Bestanden')).toBeUndefined();
const behind = (part: string, name: string): string => `::part(${part})::before { content: ""; background-image: url("asset:${name}") }`;
    const shown = await show(withCss([behind('tpl', 'weg'), behind('rij', 'gloed'), behind('kop', 'zon')].join('\n')), { files: files() });
    expect(messages(shown)).toEqual(['Regel 1: asset:weg, dit bestand is er niet', 'Regel 2: asset:gloed, dit bestand is er niet']);
  });
});
