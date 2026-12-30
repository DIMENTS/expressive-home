// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PrepareTools } from '../../../src/files/prepare';
import type { FileOp, FilesNo, SeenFile, SeenTrash } from '../../../src/files/types';
import type { FileUse, FoundUse } from '../../../src/files/uses';
import { createTranslate } from '../../../src/i18n';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { PHONE_MAX_PX } from '../../../src/ui/breakpoints';
import { MhFilePage, type FileLeftDetail } from '../../../src/ui/panels/file-page';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import '../../../src/ui/parts/sheet';
import type { MhTextField } from '../../../src/ui/parts/text-field';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { jpegOf, woff2Of } from '../../helpers/file-bytes';
import { changing, fakeFiles, filesContext } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { mount, record } from '../../helpers/mount';
import { backdrop } from '../../helpers/photos';
import { inFace } from '../../helpers/template-texts';
import { fakeTemplates } from '../../helpers/templates';

// The page of one file: what it is, another name for it, other contents, throwing it away and keeping it as a file.

const stops: (() => void)[] = [];
beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })); });
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const KB = 1024;
const LAKE: Partial<SeenFile> = { name: 'avondmeer', id: '0a', aliases: [], bytes: 400 * KB, small: 40 * KB, width: 1920, height: 1280 };
const BEACH: Partial<SeenFile> = { name: 'strand', id: '0b' };
const FONT: Partial<SeenFile> = { name: 'retro-letter', id: '0c', kind: 'font', bytes: 30 * KB, variable: true };
const FAN: Partial<SeenFile> = { name: 'ventilator', id: '0d', kind: 'icon', bytes: 3 * KB };
const inTheme = (name: string, how: FileUse['how'] = ['files.how.css']): FileUse => ({ what: 'theme', id: `t-${name}`, name, how });
const theme = (id: string, name: string, text: string, more: Partial<ThemeFile> = {}): ThemeFile => ({ format: 2, id, name, maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version: 2, text }, ...more });
const lookOf = (themes: ThemeFile[], more: Partial<MhFilePage['look'] & object> = {}): MhFilePage['look'] => ({
  role: 'edit', device: { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false },
  house: { theme: 'rustig', seed: null, mode: 'auto' }, themes: [...BUILT_IN, ...themes], ...more,
});

type Source = ReturnType<typeof fakeFiles>;
/** The page of the first file, or of the first line of what was thrown away, in a window; it is drawn again at each change, as the window does. */
async function open(files: Partial<SeenFile>[], props: Partial<MhFilePage> = {}, trash: Partial<SeenTrash>[] = [], source: Source = changing(fakeFiles(files))) {
  if (trash.length > 0) source.put(files, trash);
  const sheet = document.createElement('mh-sheet');
  sheet.open = true;
  const page = document.createElement('mh-file-page');
  const { key, id } = trash.length > 0 ? source.view().trash[0]! : { key: undefined, id: source.view().files[0]!.id };
  const at = source.view().files.findIndex((file) => file.id === id);
  const now = () => (key !== undefined ? source.view().trash.find((line) => line.key === key) : source.view().files[at]);
  Object.assign(page, { files: filesContext(source), file: now(), uses: [], ...props });
  sheet.append(page);
  document.body.append(sheet);
  source.onChange(() => { const file = now(); if (file) Object.assign(page, { files: filesContext(source), file }); });
  const settled = async () => { for (let turn = 0; turn < 6; turn += 1) { await sheet.updateComplete; await page.updateComplete; await Promise.resolve(); } };
  await settled();
  const all = (selector: string) => deepAll(page, selector);
  const button = (label: string) => all('mh-button').filter((one) => one.textContent!.trim() === label).at(-1);
  const says = () => deepText(page).replace(/\s+/g, ' ');
  const asked = (): FileOp[] => source.change.mock.calls.flatMap(([ops]) => ops);
  const press = async (label: string) => { button(label)!.click(); await settled(); };
  return { source, sheet, page, settled, all, button, says, asked, press, left: record<FileLeftDetail>(page, 'file-left'), focused: () => page.shadowRoot!.activeElement };
}
type Page = Awaited<ReturnType<typeof open>>;
const field = (s: Page) => s.all('mh-text-field')[0] as MhTextField | undefined;
async function type(s: Page, name: string, sendIt = true): Promise<void> {
  field(s)!.dispatchEvent(new CustomEvent('input', { detail: { value: name }, bubbles: true, composed: true }));
  if (sendIt) field(s)!.dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
  await s.settled();
}

describe('what it is', () => {
  test('a photo: how large it is, what was done with it and how CSS names it', async () => {
    const s = await open([LAKE]);
    expect(s.says()).toContain('Foto · 1920 × 1280 · 400 kB · ook klein');
    expect(s.says()).toContain('Opnieuw gemaakt: rechtop, zonder plaats, camera en datum');
    expect(s.says()).toContain('Naam · in CSS url("asset:avondmeer")');
    expect(deep(s.page, 'mh-file-thumb')).toMatchObject({ info: s.page.file, off: false });
  });

  test('how large it is never breaks in the middle of a line', async () => {
    for (const photo of [LAKE, { ...LAKE, small: 0 }]) expect(deepText((await open([photo])).page)).toContain('1920\u00a0×\u00a01280');
  });

  test('a photo without a small version does not say that there is one', async () => {
    const s = await open([{ ...LAKE, small: 0 }]);
    expect(s.says()).toContain('Foto · 1920 × 1280 · 400 kB');
    expect(s.says()).not.toContain('ook klein');
  });

  test('an icon was cleaned; a font says whether its weight can be chosen, and how CSS chooses it', async () => {
    const icon = await open([FAN]);
    expect(icon.says()).toContain('Icoon · 3 kB');
    expect(icon.says()).toContain('Schoongemaakt: zonder scripts en verwijzingen naar buiten');
    expect(icon.says()).toContain('url("asset:ventilator")');
    const font = await open([FONT]);
    expect(font.says()).toContain('Letter · 30 kB');
    expect(font.says()).toContain('Met een dikte die te kiezen is');
    expect(font.says()).toContain('Naam · in CSS font-family: "asset:');
    expect(font.says()).not.toContain('url(');
    expect(font.says()).not.toContain('Opnieuw gemaakt');
  });

  test('its name never gets a hyphen of its own where it goes on on the next line, which would be another name', () => {
    const css = [MhFilePage.styles].flat(3).map(({ cssText }) => cssText).join('\n');
    expect(css).toMatch(/\.naming \.label \{[^}]*hyphens: none;/);
  });

  test('the names it had before, and where it is used and what it does there', async () => {
    const uses = [inTheme('Avondmeer', ['files.how.backdrop', 'files.how.css']), inTheme(''), { what: 'widget', id: 'x', name: 'Kamerkaart', how: ['files.how.widget'] } satisfies FileUse];
    const s = await open([{ ...LAKE, aliases: ['meer', 'img-2041'] }], { uses });
    expect(s.says()).toContain('Ook nog te vinden als meer, img-2041');
    expect(s.all('h3').map((one) => one.textContent)).toContain('Gebruikt in');
    expect(s.all('.uses li').map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['In thema Avondmeer achtergrond van de pagina, eigen CSS', 'Naamloos thema eigen CSS', 'Kamerkaart widget']);
    const none = await open([LAKE]);
    expect([none.says().includes('Niet in gebruik'), none.says().includes('Ook nog te vinden')]).toEqual([true, false]);
    // where nothing is known of it, nothing is said
    expect((await open([LAKE], { uses: null })).says()).not.toContain('gebruik');
  });

  test('a place on a dashboard is a line of its own, that begins as a line does; a name stays as it is written', async () => {
    const uses = [
      { what: 'board', id: 'd-1', name: 'achtergrond van Woonkamer', how: [] }, { what: 'album', id: 'a-1', name: 'album Zomer', how: [] }, { what: 'tile', id: 't-1', name: 'iPad op Woonkamer', how: [] },
      { what: 'plan', id: 'f-1', name: 'plattegrond Huis, ondergrond van Begane grond', how: [] },
    ] satisfies FileUse[];
    const s = await open([LAKE], { uses });
    expect(s.all('.uses li').map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Achtergrond van Woonkamer', 'Album Zomer', 'iPad op Woonkamer', 'Plattegrond Huis, ondergrond van Begane grond']);
    expect([s.all('.uses small'), s.all('.uses mh-icon').map((icon) => icon.getAttribute('name'))]).toEqual([[], ['dashboard', 'photo_library', 'grid_view', 'map']]);
    await s.press('Weggooien');
    expect(deep(s.page, '.question').textContent!.replace(/\s+/g, ' ')).toContain('in gebruik: achtergrond van Woonkamer, album Zomer, iPad op Woonkamer, plattegrond Huis, ondergrond van Begane grond. Daar valt het weg.');
  });

  test('a letter, the headings, a shape and an icon are said as what they are, also of a theme without a name', async () => {
    const part = (what: NonNullable<FileUse['part']>, name = 'Retro', how: FileUse['how'] = []): FileUse => ({ ...inTheme(name, how), part: what });
    const uses = [
      part('letter'), part('display'), part('letter', 'Zee', ['files.how.css']), part('shape', 'Retro'), part('icon', ''),
      { what: 'tile', id: 't-1', part: 'icon', name: 'icoon van iPad op Woonkamer', how: [] } satisfies FileUse,
    ];
    const s = await open([FONT], { uses });
    expect(s.all('.uses li').map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Letter van thema Retro', 'Koppen van thema Retro', 'Letter van thema Zee eigen CSS', 'Vorm in thema Retro', 'Icoon in thema zonder naam', 'Icoon van iPad op Woonkamer',
    ]);
    // throwing it away names every one of them first
    await s.press('Weggooien');
    expect(deep(s.page, '.question').textContent!.replace(/\s+/g, ' ')).toContain(
      'retro-letter is nog in gebruik: letter van thema Retro, koppen van thema Retro, letter van thema Zee, vorm in thema Retro, icoon in thema zonder naam, icoon van iPad op Woonkamer. Daar valt het weg.',
    );
    expect(s.asked()).toEqual([]);
    const english = await open([FONT], { t: createTranslate('en'), uses: [part('letter', 'Lake'), part('icon', '')] });
    expect(english.all('.uses li').map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Font of theme Lake', 'Icon in theme without a name']);
  });

  test('a template is said by its name, with the sign that templates have', async () => {
    const uses = [{ what: 'template', id: 'tpl-0000000000000001', name: 'sjabloon Garage', how: [] }] satisfies FileUse[];
    const s = await open([FAN], { uses });
    expect(s.all('.uses li').map((row) => [row.querySelector('mh-icon')!.getAttribute('name'), row.textContent!.replace(/\s+/g, ' ').trim()])).toEqual([['view_quilt', 'Sjabloon Garage']]);
    await s.press('Weggooien');
    expect(deep(s.page, '.question').textContent).toContain('ventilator is nog in gebruik: sjabloon Garage. Daar valt het weg.');
  });

  test('in English', async () => {
    const s = await open([LAKE], { t: createTranslate('en'), uses: [inTheme('Lake')] });
    expect(s.says()).toContain('Made again: upright, without place, camera and date');
    expect(s.all('.uses li').map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['In theme Lake own CSS']);
  });

  test('whoever may only look can keep it as a file, and change nothing', async () => {
    const source = fakeFiles([LAKE]);
    source.say({ where: 'door', mayChange: false });
    const s = await open([LAKE], {}, [], source);
    expect(s.all('mh-button').map((one) => one.textContent!.trim())).toEqual(['Bewaar als bestand']);
    expect(s.all('input')).toEqual([]);
  });

  test('of one whose contents are gone it says so, and there is nothing to keep as a file', async () => {
    const s = await open([{ ...LAKE, lost: 'missing' }]);
    expect(s.says()).toContain('De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.');
    expect([s.button('Bewaar als bestand'), s.button('Vervangen') !== undefined]).toEqual([undefined, true]);
  });

  test('in the safe look there is no example', async () => {
    expect(deep((await open([LAKE], { safe: true })).page, 'mh-file-thumb')).toMatchObject({ off: true });
  });
});

describe('another name', () => {
  test('is asked for in its place, with the name of now in it, and is there after it', async () => {
    const s = await open([LAKE, BEACH]);
    await s.press('Hernoemen');
    expect(field(s)).toMatchObject({ label: 'Nieuwe naam', value: 'avondmeer', help: 'Kleine letters, cijfers en streepjes; begint met een letter', state: 'idle' });
    expect(s.focused()).toBe(field(s));
    await type(s, ' meer-bij-avond ');
    expect(s.asked()).toEqual([{ do: 'rename', name: 'avondmeer', to: 'meer-bij-avond' }]);
    expect([field(s), s.page.file.name, s.page.file.aliases]).toEqual([undefined, 'meer-bij-avond', ['avondmeer']]);
    expect(s.focused()).toBe(s.button('Hernoemen'));
  });

  test('the button does the same as Enter, and somebody can think better of it', async () => {
    const s = await open([LAKE]);
    await s.press('Hernoemen');
    await type(s, 'meer', false);
    await s.press('Annuleren');
    expect([field(s), s.asked(), s.focused()]).toEqual([undefined, [], s.button('Hernoemen')]);
    await s.press('Hernoemen');
    expect(field(s)!.value).toBe('avondmeer');
    await type(s, 'meer', false);
    await s.press('Hernoemen');
    expect(s.asked()).toEqual([{ do: 'rename', name: 'avondmeer', to: 'meer' }]);
  });

  test('that is in use where no file has it any more, says beforehand where the file will show', async () => {
    const found: FoundUse[] = [{ ref: 'asset:keuken', use: inTheme('Zee') }, { ref: 'keuken', use: { what: 'widget', id: 'w-1', name: 'Kamerkaart', how: ['files.how.widget'] } }, { ref: 'avondmeer', use: inTheme('Retro') }];
    const s = await open([LAKE], { found });
    await s.press('Hernoemen');
    expect(field(s)!.help).toContain('Kleine letters');
    await type(s, ' keuken ', false);
    expect(field(s)).toMatchObject({ help: 'Deze naam is al in gebruik: in thema Zee, Kamerkaart. Daar komt dan dit bestand.', state: 'idle' });
    await type(s, 'keukentje', false);
    expect(field(s)!.help).toContain('Kleine letters');
    await type(s, 'keuken');
    expect(s.asked()).toEqual([{ do: 'rename', name: 'avondmeer', to: 'keuken' }]);
  });

  test('that a widget still has of another file, says beforehand that it cannot be had and why, and is not asked for', async () => {
    const chosen = (ref: string, name: string): FoundUse => ({ ref, held: true, use: { what: 'widget', id: `w-${name}`, name, how: ['files.how.widget'] } });
    const found: FoundUse[] = [{ ref: 'keuken', use: inTheme('Zee') }, chosen('keuken', 'Kamerkaart'), chosen('meer', 'Weer')];
    const source = changing(fakeFiles([]));
    source.put([LAKE], [{ name: 'keuken', id: '0b' }, { name: 'meer', id: '0a' }]);
    for (const [lang, cannot, shows] of [
      ['nl', 'Deze naam kan niet: zo heette een ander bestand, dat nog gekozen is voor Kamerkaart. Kies daar eerst iets anders.', 'Deze naam is al in gebruik: Weer. Daar komt dan dit bestand.'],
      ['en', 'This name cannot be used: another file had it, and that is still chosen for Kamerkaart. Choose something else there first.', 'This name is in use already: Weer. This file will show there.'],
    ] as const) {
      const s = await open([LAKE], { found, t: createTranslate(lang) }, [], source);
      await s.press(lang === 'nl' ? 'Hernoemen' : 'Rename');
      await type(s, ' keuken ', false);
      expect(field(s)).toMatchObject({ help: cannot, state: 'idle' });
      await type(s, 'keuken');
      expect([field(s)!.help, field(s)!.state, s.asked(), s.focused()]).toEqual([cannot, 'error', [], field(s)]);
      // the name that this very file had before it was thrown away is its own
      await type(s, 'meer', false);
      expect(field(s)).toMatchObject({ help: shows, state: 'idle' });
      s.sheet.remove();
    }
  });

  test('the same name changes nothing', async () => {
    const s = await open([LAKE]);
    await s.press('Hernoemen');
    await type(s, 'avondmeer');
    expect([field(s), s.asked()]).toEqual([undefined, []]);
  });

  test.each([
    ['one that cannot be a name', [LAKE], '2 meren', 'Kleine letters, cijfers en streepjes; begint met een letter'],
    ['nothing at all', [LAKE], ' ', 'Kleine letters, cijfers en streepjes; begint met een letter'],
    ['the name of another', [LAKE, BEACH], 'strand', 'Deze naam is al in gebruik.'],
    ['a name that another had before', [LAKE, { ...BEACH, aliases: ['kust'] }], 'kust', 'Deze naam is al in gebruik.'],
    ['one too many', [{ ...LAKE, aliases: ['a', 'b', 'c', 'd', 'e'] }], 'meer', 'Dit bestand heeft al 5 oude namen. Ruim eerst op.'],
  ] as const)('%s is not asked for, and says why', async (_what, files, typed, sentence) => {
    const s = await open([...files] as Partial<SeenFile>[]);
    await s.press('Hernoemen');
    await type(s, typed);
    expect([field(s)!.help, field(s)!.state, s.asked()]).toEqual([sentence, 'error', []]);
    expect(s.focused()).toBe(field(s));
    // and as soon as something else is typed it is a question again
    await type(s, 'goed', false);
    expect(field(s)!.state).toBe('idle');
  });

  test('with five names of before the way to tidy up stands beside it, where it is known what is used', async () => {
    const FIVE = { ...LAKE, aliases: ['a', 'b', 'c', 'd', 'e'] };
    const s = await open([FIVE, BEACH]);
    const tidies = record(s.page, 'tidy');
    await s.press('Hernoemen');
    await type(s, 'strand');
    expect(s.button('Opruimen')).toBeUndefined();
    await type(s, 'meer');
    await s.press('Opruimen');
    expect(tidies).toHaveLength(1);
    await type(s, 'goed', false);
    expect(s.button('Opruimen')).toBeUndefined();
    const unknown = await open([FIVE], { uses: null });
    await unknown.press('Hernoemen');
    await type(unknown, 'meer');
    expect([field(unknown)!.state, unknown.button('Opruimen')]).toEqual(['error', undefined]);
  });

  test('with five names of before it can go back to one of those', async () => {
    const s = await open([{ ...LAKE, aliases: ['a', 'b', 'c', 'd', 'e'] }]);
    await s.press('Hernoemen');
    await type(s, 'c');
    expect([s.page.file.name, s.page.file.aliases]).toEqual(['c', ['a', 'b', 'd', 'e', 'avondmeer']]);
  });

  test('what the hub says against it stands under what was typed', async () => {
    const source = fakeFiles([LAKE]);
    source.refuse('unreachable');
    const s = await open([LAKE], {}, [], source);
    await s.press('Hernoemen');
    await type(s, 'meer');
    expect([field(s)!.help, field(s)!.value, field(s)!.state]).toEqual(['De Homey antwoordt niet; er is niets bewaard.', 'meer', 'error']);
  });
});

describe('the new name everywhere', () => {
  const [OURS, OTHERS] = [theme('t-0000000000000001', 'Retro', 'hero { background: url("asset:meer") }'), theme('t-0000000000000002', 'Van Noor', 'hero { background: url("asset:meer") }')];
  const NAMED = { ...LAKE, aliases: ['meer'] };

  test('is offered when a theme of the house still has a name of before, and says what became of it', async () => {
    const s = await open([NAMED], { look: lookOf([OURS, theme('t-0000000000000003', 'Nieuw', 'hero { background: url("asset:avondmeer") }')]) });
    const asked = record<{ name: string; done(names: string[]): void }>(s.page, 'use-name');
    await s.press('Overal de nieuwe naam gebruiken');
    expect(asked.map(({ name }) => name)).toEqual(['avondmeer']);
    s.page.look = lookOf([{ ...OURS, css: { version: 2, text: 'hero { background: url("asset:avondmeer") }' } }]);
    asked[0]!.done(['Retro']);
    await s.settled();
    expect([s.button('Overal de nieuwe naam gebruiken'), deep(s.page, '[role="status"]').textContent!.trim()]).toEqual([undefined, 'Bijgewerkt: Retro']);
    // the button that had the focus is gone: whoever goes on with the keyboard is still in the window
    expect(document.activeElement).toBe(s.sheet);
  });

  test('is offered as well when only a dashboard has it, and of many places the first are named', async () => {
    const layout = hubLayout([overview(null), board('d-1', [], { backdrop: backdrop('meer') })]);
    const s = await open([NAMED], { look: lookOf([]), layout });
    const asked = record<{ name: string; done(names: string[]): void }>(s.page, 'use-name');
    await s.press('Overal de nieuwe naam gebruiken');
    s.page.layout = hubLayout([overview(null), board('d-1', [], { backdrop: backdrop('avondmeer') })]);
    asked[0]!.done(['achtergrond van Woonkamer', 'album Zomer', 'album Winter', 'kamer Keuken']);
    await s.settled();
    expect([s.button('Overal de nieuwe naam gebruiken'), deep(s.page, '[role="status"]').textContent!.trim()]).toEqual([undefined, 'Bijgewerkt: achtergrond van Woonkamer, album Zomer, en nog 2']);
  });

  test('is offered as well when only the icon of a tile, or only a choice of a theme, has it', async () => {
    const icon = { ...FAN, aliases: ['meer'] };
    const layout = hubLayout([overview(null), board('d-1', [ownSection('own:a', [sensorTile('t-1', 'd1', 'measure_temperature', { iconFile: { file: 'asset:meer', colours: true } })])])]);
    expect((await open([icon], { look: lookOf([]), layout })).button('Overal de nieuwe naam gebruiken')).toBeDefined();
    const chosen: ThemeFile = { ...OURS, css: undefined, values: { both: { 'icon-file-bolt': 'asset:meer colours' } } } as ThemeFile;
    expect((await open([icon], { look: lookOf([chosen]), layout: hubLayout([overview(null)]) })).button('Overal de nieuwe naam gebruiken')).toBeDefined();
  });

  test('is offered as well when only a template of the house has it, where the page is given those', async () => {
    const icon = { ...FAN, aliases: ['meer'] };
    const { items } = fakeTemplates([{ text: inFace('<icon src="asset:meer"/>') }]).list();
    const [given, without, others] = [{ templates: items }, {}, { templates: items.map((one) => ({ ...one, from: 'other', consent: one.rev }) as const) }];
    for (const [props, offered] of [[given, true], [without, false], [others, false]] as const) {
      expect((await open([icon], { look: lookOf([]), layout: hubLayout([overview(null)]), ...props })).button('Overal de nieuwe naam gebruiken') !== undefined).toBe(offered);
    }
  });

  test.each([
    ['nothing has it', NAMED, lookOf([])],
    ['it never had another name', LAKE, lookOf([OURS])],
    ['only somebody else’s theme has it', NAMED, lookOf([{ ...OTHERS, maker: 'Noor' }])],
    ['only a theme that was taken in has it', NAMED, lookOf([OTHERS], { takenIn: [OTHERS.id] })],
    ['only CSS of somebody else has it', NAMED, lookOf([OTHERS], { cssFrom: { [OTHERS.id]: 'other' } })],
  ])('is not offered when %s', async (_what, file, look) => {
    expect((await open([file], { look, layout: hubLayout([overview(null)], { backdrop: backdrop('strand') }) })).button('Overal de nieuwe naam gebruiken')).toBeUndefined();
  });
});

describe('other contents', () => {
  const photo = (name = 'IMG_7.JPG'): File => new File([jpegOf(1600, 1000) as BlobPart], name);
  const tools = (): PrepareTools => {
    const fake = fakeDrawing({ width: 1600, height: 1000 });
    stops.push(fake.stop);
    return { drawing: fake.drawing, colours: async () => ({ colours: ['#c81e28'], average: '#aa1111' }), font: async () => {} };
  };
  async function replacing(s: Page, ...files: File[]): Promise<MhFilesAdding> {
    const adding = s.all('mh-files-adding')[0] as MhFilesAdding;
    adding.tools = tools();
    adding.add(files);
    await vi.waitFor(() => { if (adding.busy) throw new Error('still busy'); });
    await s.settled();
    return adding;
  }

  test('are asked for of the same kind, one at a time', async () => {
    const s = await open([LAKE]);
    const input = deep(s.page, 'input[type="file"]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    await s.press('Vervangen');
    expect(click).toHaveBeenCalledTimes(1);
    expect([input.accept, input.multiple]).toEqual(['image/jpeg,image/png,image/webp,image/gif', false]);
    expect((deep((await open([FONT])).page, 'input[type="file"]') as HTMLInputElement).accept).toBe('.woff2');
  });

  test('take the place of the old ones under the same name, and the old ones can be put back', async () => {
    const s = await open([LAKE]);
    await replacing(s, photo());
    expect(s.source.add.mock.calls[0]![0]).toMatchObject({ kind: 'photo', replace: 'avondmeer' });
    const { files, trash } = s.source.view();
    expect([files.map(({ name }) => name), files[0]!.id === '0a', trash.map(({ name, why, id }) => [name, why, id])]).toEqual([['avondmeer'], false, [['avondmeer', 'replaced', '0a']]]);
    expect(s.says()).toContain('Uit IMG_7.JPG');
    expect(s.says()).toContain('Vervangen. De vorige versie staat bij Net weggegooid.');
  });

  test('that are of another kind are not kept, and say so', async () => {
    const s = await open([LAKE]);
    await replacing(s, new File([woff2Of([1, 2, 3, 4, 5, 6, 7, 8, 10, 11]) as BlobPart], 'Retro.woff2'));
    expect(s.source.add).not.toHaveBeenCalled();
    expect(s.says()).toContain('Kies weer een foto; er is niets veranderd.');
    expect(s.says()).not.toContain('Vervangen. De vorige versie');
  });

  test('that were lost, or that are the same, leave nothing behind to put back', async () => {
    const lost = await open([{ ...LAKE, lost: 'key' }]);
    await replacing(lost, photo());
    expect(lost.source.view().files[0]!.lost).toBeUndefined();
    expect(lost.says()).not.toContain('De vorige versie');
    const same = await open([LAKE]);
    await replacing(same, photo());
    await replacing(same, photo('nog-eens.jpg'));
    expect(same.says()).toContain('Dit bestand was er al, als avondmeer');
    expect(same.says()).not.toContain('De vorige versie');
  });

  test('are not taken from what is dropped or pasted: that is something new', async () => {
    const s = await open([LAKE]);
    const event = Object.assign(new Event('paste', { bubbles: true, composed: true, cancelable: true }), { clipboardData: { files: [photo()], types: ['Files'] } });
    s.page.dispatchEvent(event);
    await s.settled();
    expect([event.defaultPrevented, s.source.add.mock.calls.length]).toEqual([false, 0]);
  });
});

describe('throwing it away', () => {
  test('is red as everywhere, also for good, and on a phone what can be done with it stands under each other over the whole width', async () => {
    const does = (s: Page) => s.all('.does mh-button').map((one) => [one.textContent!.trim(), one.getAttribute('variant')]);
    expect(does(await open([LAKE]))).toEqual([['Vervangen', 'tonal'], ['Bewaar als bestand', 'text'], ['Weggooien', 'danger']]);
    expect(does(await open([BEACH], {}, [{ ...LAKE, key: 'k1', gone: new Date().toISOString() }]))).toEqual([['Terugzetten', 'tonal'], ['Bewaar als bestand', 'text'], ['Nu echt weg', 'danger']]);
    const css = [MhFilePage.styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n').replace(/\s+/g, ' ');
    // where they do not fit beside each other either, the ones on a line fill it together
    expect(css).toContain('.does mh-button { flex: 1 0 auto; }');
    expect(css).toMatch(new RegExp(`@media \\(width < ${PHONE_MAX_PX}px\\) \\{ \\.does \\{ display: grid; gap: var\\(--space-4\\); \\}`));
  });

  test('is asked first, and what nothing uses goes with a way back', async () => {
    const s = await open([LAKE, BEACH]);
    await s.press('Weggooien');
    const group = deep(s.page, '[role="group"].question');
    expect(deep(s.page, `#${group.getAttribute('aria-labelledby')}`).textContent!.trim()).toBe('avondmeer weggooien? Het blijft zeven dagen bij Net weggegooid.');
    expect([s.asked(), s.focused()]).toEqual([[], s.button('Annuleren')]);
    await s.press('Annuleren');
    expect([s.all('.question').length, s.focused()]).toEqual([0, s.button('Weggooien')]);
    await s.press('Weggooien');
    await s.press('Weggooien');
    expect(s.asked()).toEqual([{ do: 'remove', name: 'avondmeer' }]);
    expect(s.left).toEqual([{ text: 'avondmeer weggegooid', back: [s.source.view().trash[0]!.key] }]);
  });

  test('names every place that still uses it before anything else', async () => {
    const s = await open([LAKE], { uses: [inTheme('Avondmeer'), inTheme('Retro'), { what: 'widget', id: 'x', name: 'Kamerkaart', how: ['files.how.widget'] }] });
    await s.press('Weggooien');
    expect(deep(s.page, '.question').textContent!.replace(/\s+/g, ' ')).toContain('avondmeer is nog in gebruik: in thema Avondmeer, in thema Retro, Kamerkaart. Daar valt het weg.');
  });

  test('that does not work says why, and it is still there', async () => {
    const source = fakeFiles([LAKE]);
    source.refuse('busy');
    const s = await open([LAKE], {}, [], source);
    await s.press('Weggooien');
    await s.press('Weggooien');
    expect([s.left, deep(s.page, '[role="alert"]').textContent!.trim()]).toEqual([[], 'De Homey is nog bezig. Probeer het zo nog eens.']);
    expect(document.activeElement).toBe(s.sheet);
  });
});

describe('what was thrown away', () => {
  const GONE: Partial<SeenTrash> = { ...LAKE, key: 'k1', gone: new Date(Date.now() - 2.5 * 86_400_000).toISOString() };

  test('says how long it can come back, and has nothing of a file that is there', async () => {
    const s = await open([BEACH], {}, [GONE]);
    expect(s.says()).toContain('Nog 5 dagen');
    expect(s.all('mh-button').map((one) => one.textContent!.trim())).toEqual(['Terugzetten', 'Bewaar als bestand', 'Nu echt weg']);
    expect(s.says()).not.toContain('gebruik');
  });

  test('comes back under its own name', async () => {
    const s = await open([BEACH], {}, [GONE]);
    await s.press('Terugzetten');
    expect(s.asked()).toEqual([{ do: 'restore', key: 'k1' }]);
    expect(s.left).toEqual([{ text: 'Teruggezet als avondmeer', back: [] }]);
  });

  test('comes back under the name it gets when its own was taken meanwhile, and where it was replaced in its place', async () => {
    const taken = await open([{ ...BEACH, name: 'avondmeer', kind: 'icon' }], {}, [GONE]);
    await taken.press('Terugzetten');
    expect(taken.left).toEqual([{ text: 'Teruggezet als avondmeer-2', back: [] }]);
    const replaced = await open([{ ...BEACH, name: 'meer-nu', aliases: ['avondmeer'] }], {}, [{ ...GONE, why: 'replaced' }]);
    await replaced.press('Terugzetten');
    expect(replaced.left).toEqual([{ text: 'Teruggezet als meer-nu', back: [] }]);
  });

  test('goes for good only after a question', async () => {
    const s = await open([BEACH], {}, [GONE]);
    await s.press('Nu echt weg');
    expect(deep(s.page, '.question').textContent).toContain('avondmeer voorgoed weggooien? Dit is niet terug te draaien.');
    expect([s.asked(), s.focused()]).toEqual([[], s.button('Annuleren')]);
    await s.press('Nu echt weg');
    expect([s.asked(), s.left]).toEqual([[{ do: 'forget', key: 'k1' }], [{ text: 'avondmeer weggegooid', back: [] }]]);
  });

  test('that cannot be read any more never takes the place of what can', async () => {
    const s = await open([BEACH], {}, [{ ...GONE, lost: 'key', why: 'replaced' }]);
    expect([s.button('Terugzetten'), s.button('Bewaar als bestand'), s.button('Nu echt weg') !== undefined]).toEqual([undefined, undefined, true]);
    expect(s.says()).toContain('Deze bestanden zijn niet meer te lezen.');
  });
});

describe('keeping it as a file', () => {
  test.each([[LAKE, 'image/webp', 'avondmeer.webp'], [{ ...LAKE, type: 'image/jpeg' }, 'image/jpeg', 'avondmeer.jpg'], [{ ...LAKE, type: 'image/png' }, 'image/png', 'avondmeer.png'], [FAN, 'image/svg+xml', 'ventilator.svg'], [FONT, 'font/woff2', 'retro-letter.woff2']] as const)('gives exactly the bytes that are kept', async (file, type, name) => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:x'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const links: [string, string][] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) { links.push([this.download, this.getAttribute('href')!]); });
    const s = await open([file as Partial<SeenFile>]);
    await s.press('Bewaar als bestand');
    expect(links).toEqual([[name, 'blob:x']]);
    expect([blobs[0]!.type, new TextDecoder().decode(await blobs[0]!.arrayBuffer())]).toEqual([type, `${file.name} whole`]);
  });

  test('says so when they do not come', async () => {
    const s = await open([LAKE]);
    s.source.bytes.mockResolvedValue(null);
    await s.press('Bewaar als bestand');
    expect(deep(s.page, '[role="alert"]').textContent!.trim()).toBe('Dit lukte niet; er is niets veranderd.' satisfies string);
  });
});

test('every reason why something was not changed has its sentence here', async () => {
  for (const no of ['role', 'away', 'bad', 'kind', 'too-big', 'full', 'count', 'disk', 'name', 'aliases', 'gone', 'busy', 'unreachable', 'update'] satisfies FilesNo[]) {
    const source = fakeFiles([LAKE]);
    source.refuse(no);
    const s = await open([LAKE], {}, [], source);
    await s.press('Weggooien');
    await s.press('Weggooien');
    const said = deep(s.page, '[role="alert"]').textContent!.trim();
    expect(said).toMatch(/\.$/);
    expect(said).not.toMatch(/[{}]|files\./);
    s.sheet.remove();
  }
});
