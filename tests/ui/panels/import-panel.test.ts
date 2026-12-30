// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/theme-panel';
import type { FileSource } from '../../../src/files/source';
import type { FileKind, SeenFile } from '../../../src/files/types';
import { t } from '../../../src/i18n';
import { fileSize } from '../../../src/i18n/format';
import { allowedCss } from '../../../src/storage/looks-store';
import type { TemplateEntry, TemplateKinds, ThemeTemplates } from '../../../src/templates/types';
import { TEMPLATE_LIMITS } from '../../../src/templates/types';
import type { DeviceLook } from '../../../src/theme/choose';
import type { LiveTheme } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { onlyColours } from '../../../src/theme/package-in';
import { PACK_LIMITS, packText, type PackTemplate, type StylePack } from '../../../src/theme/package-file';
import { toFileText, toPackCode, toShareCode } from '../../../src/theme/share-code';
import { LIMITS_LOOKS } from '../../../src/theme/theme-file';
import type { MhImportPanel, PackColours, PackTake } from '../../../src/ui/panels/import-panel';
import type { PanelPacks } from '../../../src/ui/panels/share-panel';
import type { MhThemePanel, PanelLook } from '../../../src/ui/panels/theme-panel';
import type { PanelTemplates } from '../../../src/ui/panels/theme-templates';
import type { MhPackPreview } from '../../../src/ui/parts/pack-preview';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import type { Slots } from '../../../src/value-text/types';
import { cap, device as aDevice } from '../../helpers/build';
import { deep, deepAll, renderedText } from '../../helpers/deep';
import { woff2Of } from '../../helpers/file-bytes';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { ICON, lineOf, packOfTheme, plainTheme } from '../../helpers/style-packs';
import { fakeTemplates } from '../../helpers/templates';
import { buttonIn, offered, pickDevice, textHouse } from '../../helpers/text-house';
import '../../helpers/shadow-focus';

// A package of somebody else, before anybody says yes to it: what it is, how it looks and what it asks for. Nothing of it is anywhere yet.

const stops: (() => void)[] = [];
beforeEach(() => { localStorage.clear(); vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const [A, B] = ['tpl-aaaaaaaaaaaaaaaa', 'tpl-bbbbbbbbbbbbbbbb'];
const LETTERS = woff2Of([1, 47]);
const tpl = (name: string, inside = '<name/>', { slots = '', kinds = 'light', css = '' } = {}): string =>
  `<template name="${name}" for="${kinds}">${slots}<face size="small wide">${inside}</face>${css ? `<css>${css}</css>` : ''}</template>`;
const RING: PackTemplate = { id: A, text: tpl('Maanring', '<icon src="asset:maan"/><name/><text>Maan</text>') };
const NIGHT = plainTheme({ id: 't-4k2p9x0q7m1c8z3r', name: 'Nachtzwaluw', maker: 'voorbeeldmaker', format: 2, app: '1.9.0', values: { light: { 'page-bg': '#f4f1ff' }, dark: { 'page-bg': '#12101c' } } });
const STYLED: ThemeFile = { ...NIGHT, css: { version: 2, text: '::part(tile) { border-radius: 4px; }\n::part(tile) { animation: glow 2s infinite; }\n@keyframes glow { to { opacity: 0.5; } }\n' } };
const withFiles = (files: Record<string, [FileKind, Uint8Array]>): Pick<StylePack, 'files' | 'bytes'> => ({
  files: Object.entries(files).map(([name, [kind, bytes]]) => lineOf(name, kind, bytes)), bytes: new Map(Object.entries(files).map(([name, [, bytes]]) => [name, bytes])),
});
const pack = (items: PackTemplate[] = [RING], kinds: TemplateKinds = { light: A }, more: Partial<StylePack> = {}, theme = NIGHT): StylePack =>
  packOfTheme(theme, { ...(items.length + Object.keys(kinds).length > 0 ? { templates: { items, kinds } } : {}), ...more });
const MOON = withFiles({ maan: ['icon', ICON] });
const LIVE: LiveTheme = { seed: { source: 'sky', colours: { night: '#2b4c8c' } }, both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'sfeerlamp' } } };

const THIS_DEVICE: DeviceLook = { followStyle: false, followMode: false, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };
const PACKS: PanelPacks = { names: () => ({ rooms: [], devices: [], zones: [] }), tiles: () => null };

interface Given {
  packs?: PanelPacks | undefined; role?: PanelLook['role']; takenIn?: string[]; away?: boolean; themes?: ThemeFile[]; entries?: Partial<TemplateEntry>[]; came?: Record<string, ThemeTemplates>;
  source?: ReturnType<typeof fakeFiles>; house?: ReturnType<typeof textHouse>; slots?: Record<string, Slots>; colours?: string[]; safe?: boolean; seed?: string | null;
}

/** The theme panel on its page for a theme of somebody else. */
async function page(given: Given = {}) {
  const { role = 'own', away = false, themes = [], entries = [], came = {}, source = fakeFiles([]), house = textHouse(), slots, colours = ['#c0c0c0', '#8080ff'], safe = false, seed = null, takenIn } = given;
  const library = fakeTemplates(entries, came);
  const files = filesContext(source as FileSource);
  const templates: PanelTemplates = { library, ctx: { ...house.ctx, files }, uses: () => null, used: () => new Set(), ...(slots ? { slots } : {}) };
  const look: PanelLook = { role, device: { ...THIS_DEVICE, seed }, house: role === 'own' ? null : { theme: 'rustig', seed: null, mode: 'auto' }, themes: [...BUILT_IN, ...themes], ...(takenIn ? { takenIn } : {}) };
  const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look, templates, files, away, safe, packs: 'packs' in given ? given.packs : PACKS });
  const drawing = fakeDrawing({ width: 1600, height: 1000 });
  stops.push(drawing.stop);
  (panel as unknown as { importTools: object }).importTools = { drawing: drawing.drawing, colours: async () => ({ colours, average: colours[0]! }), font: async () => {} };
  (panel as unknown as { view: object }).view = { kind: 'import' };
  await settle(panel);
  const paste = async (code: string): Promise<void> => {
    inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: code }, bubbles: true, composed: true }));
    await settle(panel);
  };
  const choose = async (text: string, name = 'nachtzwaluw.json', size?: number): Promise<File> => {
    const file = new File([text], name, { type: 'application/json' });
    if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
    const input = inside<HTMLInputElement>(panel, 'input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    const state = panel as unknown as { imported: unknown; pack: unknown };
    [state.imported, state.pack] = [null, null];
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => { expect(state.imported ?? state.pack).not.toBeNull(); }, { interval: 5, timeout: 5000 });
    await settle(panel);
    return file;
  };
  return { panel, library, source, house, paste, choose, sheet: inside<MhSheet>(panel, 'mh-sheet') };
}

const words = (element: Element | null | undefined): string => (element ? renderedText(element) : '').replace(/\s+/g, ' ').trim();

/** What the tile in one of its pictures says; nobody but somebody who looks at it gets it. */
const tileIn = (preview: Element | undefined): string => words(preview!.shadowRoot!.querySelector('.shown'));

/** The window with a package in it, once all that comes with it was looked at. */
async function shown(coming: StylePack | string, given: Given = {}, as: 'file' | 'code' = 'file') {
  const p = await page(given);
  if (typeof coming === 'string') await p.choose(coming);
  else if (as === 'file') await p.choose(packText(coming));
  else await p.paste(toPackCode(coming));
  const view = inside(p.panel, 'mh-import-panel') as MhImportPanel & { updateComplete: Promise<unknown> };
  const root = view.shadowRoot!;
  const rest = async (): Promise<void> => {
    for (let i = 0; i < 6; i += 1) { await view.updateComplete; await Promise.resolve(); }
    await vi.waitFor(() => { expect(deepAll(view, 'section[aria-busy="true"]')).toEqual([]); }, { interval: 5, timeout: 5000 });
    for (let i = 0; i < 6; i += 1) { await view.updateComplete; await Promise.resolve(); }
  };
  await rest();
  const button = (name: string) => [...root.querySelectorAll<HTMLElement & { disabled: boolean; busy: boolean }>('mh-button')].find((one) => words(one) === name)!;
  const tick = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')].find((one) => words(one).startsWith(name));
  return {
    ...p, view, root, rest, button, tick,
    text: () => words(view),
    parts: () => [...root.querySelectorAll('.part')].map((one) => [one.querySelector('.label'), one.querySelector('.mark')].map(words)),
    part: (name: string) => [...root.querySelectorAll<HTMLElement>('.part')].find((one) => words(one).includes(name)),
    checks: () => [...root.querySelectorAll('.check-line')].map((one) => [one.querySelector('mh-icon')!.getAttribute('name'), words(one.querySelector('.said'))]),
    notes: () => [...root.querySelectorAll('mh-note')].map(words),
    previews: () => [...root.querySelectorAll<MhPackPreview>('mh-pack-preview')],
    captions: () => [...root.querySelectorAll('.look h3')].map(words),
    taken: record<PackTake>(p.panel, 'pack-take'),
    coloured: record<PackColours>(p.panel, 'pack-colours'),
    press: async (name: string): Promise<void> => { button(name).click(); await rest(); },
    set: async (name: string): Promise<void> => { tick(name)!.click(); await rest(); },
  };
}
const [GO, ONLY, ALLOW, CSS] = [t('pack.in.go'), t('pack.in.only'), t('pack.in.allow'), t('pack.in.allowCss')];

// ----- which window it is -----

describe('a theme by itself', () => {
  test('is taken in as it always was, with the app offering packages or not, from a code and from a file', async () => {
    const lines: string[] = [];
    for (const packs of [undefined, PACKS]) {
      for (const theme of [plainTheme(), STYLED]) {
        const p = await page({ packs });
        await p.paste(toShareCode(theme));
        lines.push(words(p.panel));
        await p.choose(toFileText(theme));
        expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
        expect(words(p.panel)).toContain(t('import.save'));
        lines.push(words(p.panel));
        p.panel.remove();
      }
    }
    expect(lines.slice(4)).toEqual(lines.slice(0, 4));
  });

  test('says of what is no theme what it always said', async () => {
    const said: string[][] = [];
    for (const packs of [undefined, PACKS]) {
      const p = await page({ packs });
      const all: string[] = [];
      for (const code of ['hallo', 'EH9.abc.00000000', 'EH1.abc.00000000']) { await p.paste(code); all.push(words(p.panel.shadowRoot!.querySelector('mh-note[tone="error"]'))); }
      await p.choose('{"format": 9}');
      all.push(words(p.panel.shadowRoot!.querySelector('mh-note[tone="error"]')));
      said.push(all);
      p.panel.remove();
    }
    expect(said[1]).toEqual(said[0]);
    expect(said[0]!.every((line) => line !== '')).toBe(true);
  });
});

describe('a package', () => {
  test('is no theme for a page of which the app offers no packages: nothing of the window is there', async () => {
    const p = await page({ packs: undefined });
    await p.paste(toPackCode(pack()));
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
    expect(words(p.panel)).toContain(t('import.tooNew'));
    await p.choose(packText(pack()));
    expect(words(p.panel)).toContain(t('import.tooNew'));
    expect(p.sheet.heading).toBe(t('theme.fromOther'));
  });

  test('has a window of its own: whose it is, where it is from and how large, with its title said', async () => {
    const p = await shown(pack());
    expect(p.sheet.heading).toBe('Stijlpakket van een ander: Nachtzwaluw');
    expect(p.sheet.wide).toBe(true);
    // a wide window is a low one on a phone, for the dashboard above it, and here is nothing to see of that
    p.panel.phone = true;
    await settle(p.panel);
    expect(p.sheet.wide).toBe(false);
    const size = new TextEncoder().encode(packText(pack())).length;
    expect(p.sheet.subheading).toBe(`Gemaakt door voorbeeldmaker · uit het bestand nachtzwaluw.json (${fileSize(size, t)})`);
    // the window itself, which says its title, has the focus
    expect((deepActiveElement() as HTMLElement).getAttribute('role')).toBe('dialog');
    p.panel.remove();
    const q = await shown(pack(undefined, undefined, {}, { ...NIGHT, maker: '' }), {}, 'code');
    expect(q.sheet.subheading).toMatch(/^Niet bekend wie het maakte · uit een code van \d+ tekens$/);
  });

  test('that was still being read when somebody left is not there the next time', async () => {
    const p = await page();
    const input = inside<HTMLInputElement>(p.panel, 'input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([packText(pack())], 'laat.json')] });
    const read = new Promise((done) => { vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader) { done(this); }); });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const reader = await read as FileReader;
    p.panel.open = false;
    await settle(p.panel);
    Object.defineProperty(reader, 'result', { value: packText(pack()) });
    reader.onload!(new ProgressEvent('load') as ProgressEvent<FileReader>);
    p.panel.open = true;
    (p.panel as unknown as { view: object }).view = { kind: 'import' };
    await settle(p.panel);
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
    expect(p.sheet.heading).toBe(t('theme.fromOther'));
  });

  test('of more than twelve megabytes is not read', async () => {
    const p = await page();
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    await p.choose('{}', 'groot.json', PACK_LIMITS.fileLength + 1);
    expect(read).not.toHaveBeenCalled();
    expect(words(p.panel)).toContain(t('import.tooBig'));
    await p.choose(packText(pack()), 'past.json', PACK_LIMITS.fileLength);
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).not.toBeNull();
  });

  test('is nothing for a device that may only use the dashboard: that has the sentence it always had', async () => {
    const p = await page({ role: 'edit' });
    await p.paste(toPackCode(pack()));
    p.panel.look = { ...p.panel.look, role: 'use' };
    await settle(p.panel);
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
    expect(words(p.panel)).toContain(t('theme.useOnly'));
  });
});

// ----- before the yes -----

test('before a yes nothing of it is anywhere: no request, nothing kept and no file in the library, also not when the window closes', async () => {
  const p = await shown(pack([RING], { light: A }, MOON, STYLED));
  await p.set(ALLOW);
  await p.set(CSS);
  const quiet = (): void => {
    expect(vi.mocked(fetch).mock.calls).toEqual([]);
    expect([p.source.add.mock.calls, p.source.change.mock.calls, p.library.change.mock.calls]).toEqual([[], [], []]);
    expect(localStorage.length).toBe(0);
    expect([p.taken, p.coloured]).toEqual([[], []]);
  };
  quiet();
  p.panel.open = false;
  await settle(p.panel);
  await new Promise((done) => { setTimeout(done, 20); });
  expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
  quiet();
  for (const spy of Object.values(p.house.actions)) expect(spy).not.toHaveBeenCalled();
});

// ----- how it looks -----

describe('the two pictures of it', () => {
  test('are the same tile: without a yes in the colours alone, and after one with its templates and files', async () => {
    const p = await shown(pack([RING], { light: A }, MOON));
    const [left, right] = p.previews();
    expect(p.captions()).toEqual(['Zonder ja: kleuren, gewone tegels', 'Na ja: met sjablonen']);
    expect(left!.example).toBe(right!.example);
    expect(tileIn(left)).toContain('Leeslamp');
    expect(tileIn(left)).not.toContain('Maan');
    expect(tileIn(right)).toContain('Maan');
    expect([left!.waiting, right!.waiting.map(({ asked }) => asked)]).toEqual([[], ['maan']]);
    expect(left!.file).toEqual(onlyColours(pack([RING], { light: A }, MOON), NIGHT.id));
    for (const preview of [left!, right!]) expect([preview.getAttribute('aria-hidden'), preview.inert]).toEqual(['true', true]);
  });

  test('are in the base colour that the theme will show here: its own when it keeps that, else that of the house, if there is one', async () => {
    const primary = (file: ThemeFile, seed: string): string => computeLook(styleOf(file), { seed, mode: 'light', density: 'comfortable' }, false)['--c-primary']!;
    for (const [userSeed, seed, shows] of [[false, null, NIGHT.seed!], [false, '#8c4a2f', NIGHT.seed!], [true, null, NIGHT.seed!], [true, '#8c4a2f', '#8c4a2f']] as const) {
      const theme: ThemeFile = { ...NIGHT, userSeed };
      const p = await shown(pack([RING], { light: A }, {}, theme), { seed });
      expect(p.previews().map((one) => one.style.getPropertyValue('--c-primary'))).toEqual([primary(theme, shows), primary(theme, shows)]);
      p.panel.remove();
    }
  });

  test('the tick for its CSS changes the one after a yes alone, and says until then what is not to be seen', async () => {
    const p = await shown(pack([RING], { light: A }, {}, STYLED));
    const allowed = (): boolean[] => p.previews().map((one) => one.allowed);
    expect(allowed()).toEqual([false, false]);
    expect(p.text()).toContain('nog zonder wat buiten de veilige lijst valt.');
    await p.set(CSS);
    expect(allowed()).toEqual([false, true]);
    expect(p.text()).not.toContain('veilige lijst valt');
    p.panel.remove();
    // letters that only the CSS names wait for that yes as well
    const q = await shown(pack([RING], { light: A }, withFiles({ krul: ['font', LETTERS] }), { ...NIGHT, css: { version: 2, text: '::part(tile) { font-family: "asset:krul"; }' } }));
    expect(q.text()).toContain(t('pack.in.narrow'));
  });

  test('without templates it says what else comes', async () => {
    const p = await shown(pack([], {}, MOON, { ...NIGHT, values: { both: { 'page-bg': '#f4f1ff' } } }));
    expect(p.captions()).toEqual(['Zonder ja: kleuren, gewone tegels', 'Na ja: met bestanden']);
  });

  test('of a theme with only what is live are the same twice, without a title over the second', async () => {
    const p = await shown(pack([], {}, { live: LIVE }));
    const [left, right] = p.previews();
    expect(tileIn(left)).toBe(tileIn(right));
    expect(p.captions()).toEqual(['Zonder ja: kleuren, gewone tegels']);
    expect(p.root.querySelectorAll('.look')).toHaveLength(2);
  });

  test('on the safe page nothing of its own is drawn', async () => {
    const p = await shown(pack(), { safe: true });
    expect(p.previews().map((one) => one.off)).toEqual([true, true]);
    expect(tileIn(p.previews()[1])).not.toContain('Maan');
  });
});

// ----- what is in it -----

describe('what is in it', () => {
  test('stands there part by part, each with what it asks in words', async () => {
    const strak: PackTemplate = { id: B, text: tpl('Strak', '<value/>', { kinds: 'any' }) };
    const p = await shown(pack([RING, strak], { light: A, any: B }, { ...withFiles({ maan: ['icon', ICON], krul: ['font', LETTERS] }), live: LIVE }, STYLED));
    expect(p.parts()).toEqual([
      ['Kleuren en waarden 4 waarden, licht en donker · 2 kleuren volgen het huis: de lucht en een lamp', 'Altijd veilig'],
      [expect.stringMatching(/^Eigen CSS, 1\skB 2 regels buiten de veilige lijst\. Geldt ook binnen de sjablonen\.$/), 'Per apparaat'],
      ['2 sjablonen Maanring (lampen) en Strak (alle soorten)', 'Vraagt toestemming'],
      [expect.stringMatching(/^2 bestanden, 1\skB 1 icoon en 1 letter\. Ze blijven in deze browser tot je ja zegt, en gaan pas daarna naar Bestanden\.$/), 'Vraagt toestemming'],
      ['Vraagt 1 apparaat: ‘sfeerlamp’', ''],
    ]);
    expect(p.root.querySelectorAll('.mark mh-icon, .mark[aria-hidden]')).toHaveLength(0);
  });

  test('is only what there is', async () => {
    const p = await shown(pack([], { guard: false }));
    expect(p.parts().map(([name]) => name)).toEqual(['Kleuren en waarden 4 waarden, licht en donker']);
    p.panel.remove();
    const safe: ThemeFile = { ...NIGHT, css: { version: 2, text: '::part(tile) { border-radius: 4px; }' } };
    const q = await shown(pack([RING], { light: A }, {}, safe));
    expect(q.part('Eigen CSS')!.textContent).toContain(t('pack.in.cssSafe'));
  });

  const warned = (p: Awaited<ReturnType<typeof shown>>): string[] => [...p.root.querySelectorAll('mh-note.warn')].map(words).filter((said) => said.includes('schrijft zelf'));

  test('a word that stands for a state is no matter in a template that never comes on a tile with one', async () => {
    const says = '<name/><text>Uit</text><text>Aan</text>';
    for (const [more, warns] of [
      [{ kinds: 'light' }, false], [{ kinds: 'cover climate' }, false], [{ kinds: 'light guard' }, true], [{ kinds: 'sensor' }, true], [{ kinds: 'any' }, true],
    ] as const) {
      const p = await shown(pack([{ id: A, text: tpl('Ring', says, more) }], { light: A }));
      expect([more.kinds, warned(p).length]).toEqual([more.kinds, warns ? 1 : 0]);
      expect(p.button('Vaste teksten bekijken')).toBeTruthy();
      p.panel.remove();
    }
    // a lock beside it in a place of its own is one all the same
    const beside = await shown(pack([{ id: A, text: tpl('Ring', says, { kinds: 'light', slots: '<slot name="deur" label="Deur" for="guard" optional="true"/>' }) }], { light: A }));
    expect(warned(beside)).toHaveLength(1);
  });

  test('every fixed text can be read, and a word that stands for a state or an alarm is warned for', async () => {
    const door: PackTemplate = { id: A, text: tpl('Nachtdeur', '<name/><text>Dicht</text><text>De tuin in</text><text>Rook</text>', { kinds: 'guard' }) };
    const p = await shown(pack([door], { guard: A }));
    const texts = (): string[] => [...p.root.querySelectorAll('.texts li')].map(words);
    expect(texts()).toEqual([]);
    expect(warned(p)).toEqual(['Nachtdeur schrijft zelf ‘Dicht’ en ‘Rook’. Op een slot, garagedeur, alarm of melder zet het dashboard daar altijd leesbaar de echte stand bij, boven het sjabloon.']);
    const toggle = p.button('Vaste teksten bekijken');
    expect(toggle.getAttribute('expanded')).toBe('false');
    await p.press('Vaste teksten bekijken');
    expect(texts()).toEqual(['Dicht', 'De tuin in', 'Rook']);
    await p.press('Vaste teksten verbergen');
    expect(texts()).toEqual([]);
  });

  test('a block that no device here has anything for is said, and so is a template with a mistake in it', async () => {
    const power: PackTemplate = { id: A, text: tpl('Vermogen', '<name/><value of="measure_power"/>') };
    const wrong: PackTemplate = { id: B, text: tpl('Kapot', '<nam/>') };
    const p = await shown(pack([power, wrong], { light: A, any: B }));
    expect(p.text()).toContain('In Vermogen valt waarde ‘measure_power’ weg: geen apparaat hier heeft dat.');
    expect(p.checks()).toContainEqual(['warning', 'Kapot heeft een fout; die tegels tonen de gewone tegel.']);
  });

  test('its files are shown as they wait, with what each is for; a file it names that is nowhere is said', async () => {
    const theme: ThemeFile = { ...NIGHT, values: { light: { 'page-photo': 'asset:weg' } } };
    const p = await shown(pack([RING], { light: A }, MOON, theme));
    const waiting = p.root.querySelector('mh-incoming-files')!;
    expect(words(waiting)).toContain('maan');
    expect(words(waiting)).toContain('Voor sjabloon Maanring');
    // the window around them says that they wait
    expect(p.text()).not.toContain(t('incoming.lead'));
    expect(p.notes()).toContain('Deze bestanden zijn hier niet: weg. Die plekken blijven leeg.');
  });
});

// ----- the checks -----

describe('the checks', () => {
  const NET = ['check', 'Haalt niets van internet'];

  test('that went well each have a tick and words', async () => {
    const p = await shown(pack([RING], { light: A }, MOON));
    expect(p.checks()).toEqual([['check', 'Goed leesbaar'], ['check', 'Geen nagemaakt alarm, ook niet op de plaatjes'], NET, ['check', 'Past: 1 van 50 sjablonen']]);
  });

  test('say nothing of room for templates when none come along', async () => {
    const p = await shown(pack([], {}, { live: LIVE }));
    expect(p.checks()).toEqual([['check', 'Goed leesbaar'], ['check', 'Geen nagemaakt alarm, ook niet op de plaatjes'], NET]);
  });

  test('that did not have a triangle and words', async () => {
    const poor: ThemeFile = { ...NIGHT, values: { both: { 'tile-bg': '#101010', 'tile-fg': '#181818' } } };
    const p = await shown(pack([RING], { light: A }, MOON, poor), { colours: ['#ba1a1a'] });
    const [legible, alarm, ...more] = p.checks();
    expect(legible).toEqual(['warning', expect.stringMatching(/^Op \d+ plekken slecht te lezen$/)]);
    expect(alarm).toEqual(['warning', 'Gewone tegels of een plattegrond kunnen op een alarm lijken']);
    expect(more).toEqual([NET, ['check', 'Past: 1 van 50 sjablonen']]);
  });

  test('say that an alarm is still looked for until every moment of what own CSS uses was seen, which goes on in spare time', async () => {
    const idle: ((spare: { timeRemaining(): number }) => void)[] = [];
    vi.stubGlobal('requestIdleCallback', (run: typeof idle[number]) => idle.push(run));
    vi.stubGlobal('cancelIdleCallback', (handle: number) => { idle[handle - 1] = () => {}; });
    const over = (): void => { for (let at = 0; at < idle.length; at += 1) idle[at]!({ timeRemaining: () => 1 }); };
    const through: ThemeFile = { ...NIGHT, css: { version: 2, text: '::part(tile) { background-color: var(--page-bg); }' }, values: {} };
    for (const [colour, said] of [['#93000a', ['warning', 'Gewone tegels of een plattegrond kunnen op een alarm lijken']], ['#1a2a4a', ['check', 'Geen nagemaakt alarm, ook niet op de plaatjes']]] as const) {
      idle.length = 0;
      const p = await shown(pack([], {}, { live: { dark: { 'page-bg': { source: 'sky', colours: { night: colour } } } } }, through));
      expect(p.checks()).toEqual([['check', 'Goed leesbaar'], ['schedule', 'Alarm wordt nog nagekeken'], NET]);
      // who listens hears it with the other lines, and it is not said by itself again and again
      const told = (): string => words(p.root.querySelector('.found'));
      expect([p.root.querySelector('.checks')!.closest('[aria-live], [role="status"], [role="alert"]'), told(), p.root.querySelector('.found')!.getAttribute('role')]).toEqual([null, '', 'status']);
      // whoever does not want to wait does not have to
      await p.set(CSS);
      expect(p.button(GO).disabled).toBe(false);
      over();
      await p.rest();
      expect(p.checks()).toEqual([['check', 'Goed leesbaar'], said, NET]);
      // a warning that comes later than the window is said, once
      expect(told()).toBe(said[0] === 'warning' ? said[1] : '');
      // drawn again for something else it is still known
      const asked = idle.length;
      p.view.requestUpdate();
      await p.rest();
      expect([p.checks()[1], idle.length]).toEqual([said, asked]);
      document.body.replaceChildren();
    }
  });

  test('stop looking for an alarm when the window goes, and begin again when it is back', async () => {
    const asked: number[] = [];
    const stopped: number[] = [];
    vi.stubGlobal('requestIdleCallback', () => asked.push(asked.length + 1));
    vi.stubGlobal('cancelIdleCallback', (handle: number) => { stopped.push(handle); });
    const own: ThemeFile = { ...NIGHT, css: { version: 2, text: '::part(tile) { background-color: var(--page-bg); }' } };
    const p = await shown(pack([], {}, { live: LIVE }, own));
    const { parentNode } = p.view;
    p.view.remove();
    expect(stopped).toEqual([asked.at(-1)]);
    const before = asked.length;
    parentNode!.appendChild(p.view);
    await p.rest();
    expect(asked.length).toBe(before + 1);
  });

  test('name what fell away as it was read, by what it was', async () => {
    const whole = JSON.parse(packText(pack([RING], { light: A }, { ...MOON, live: LIVE }, { ...NIGHT, css: { version: 2, text: '::part(tile) { border-radius: 4px; }' } })));
    const coming = JSON.stringify({
      ...whole, note: 'later', knobs: { ...whole.knobs, roundness: 'square-ish' }, css: 'no css', values: { ...whole.values, dark: { ...whole.values.dark, 'tile-bg': 12 } },
      templates: { ...whole.templates, items: [...whole.templates.items.map((one: object) => ({ ...one, note: 'later' })), { id: B, text: tpl('Te groot', `<text>${'a'.repeat(17 * 1024)}</text>`) }, { id: A, text: tpl('Nog een') }], kinds: { ...whole.templates.kinds, climate: B, any: 'tpl-cccccccccccccccc' } },
      live: { ...whole.live, both: { ...whole.live.both, 'tile-bg': { source: 'moon', colours: {} } }, dark: { 'tile-bg': { source: 'season', colours: { winter: 'url(x)', sometimes: '#ffffff' } } } },
      files: [...whole.files, { name: 'Weg' }], embedded: { ...whole.embedded, maan: 'AAAA' },
    });
    const p = await shown(coming);
    expect(p.checks()[0]).toEqual(['warning', 'Weggelaten, want onleesbaar, te groot of hier onbekend: 2 sjablonen, 2 keuzes voor soorten tegels, 2 levende kleuren, 2 bestanden, 2 waarden, de eigen CSS en 2 andere onderdelen']);
    p.panel.remove();
    const one = await shown(JSON.stringify({ ...whole, note: 'later', knobs: { roundness: 'square-ish' }, templates: { ...whole.templates, kinds: { ...whole.templates.kinds, climate: B } }, live: { ...whole.live, seed: { source: 'sky', colours: { night: 'dark', noon: '#ffffff' } } }, embedded: { maan: 'AAAA' } }));
    expect(one.checks()[0]).toEqual(['warning', 'Weggelaten, want onleesbaar, te groot of hier onbekend: 1 keuze voor een soort tegel, 1 levende kleur, 1 bestand, 1 waarde en 1 ander onderdeel']);
  });

  test('of what nobody can measure it is never said that it reads well', async () => {
    const styled: PackTemplate = { id: A, text: tpl('Maanring', '<layer><image src="asset:maan"/><name/></layer>') };
    const p = await shown(pack([styled], { light: A }, withFiles({ maan: ['icon', ICON] })));
    expect(p.checks().map(([, said]) => said)).not.toContain('Goed leesbaar');
    expect(p.checks()[0]).toEqual(['warning', 'Leesbaarheid niet te meten in Maanring: eigen kleuren, of letters op een foto']);
  });

  test('say what gets another name, and what is brought up to date', async () => {
    const strak: PackTemplate = { id: B, text: tpl('Strak') };
    const p = await shown(pack([RING, strak], { light: A, any: B }), {
      themes: [{ ...NIGHT, name: 'Nachtzwaluw' }], entries: [{ id: A, text: tpl('Maanring'), from: 'other', consent: 1 }, { text: tpl('Strak') }],
      came: { [NIGHT.id]: { kinds: { light: A }, items: [A], files: [] } },
    });
    expect(p.checks().slice(4)).toEqual([['warning', '‘Strak’ bestaat al: erbij als ‘Strak 2’'], ['check', 'Nachtzwaluw en Maanring: bijgewerkt']]);
  });

  test('a theme that was made here stays beside the one that comes in under its id, all of it and its colours alone; one that was taken in is brought up to date', async () => {
    const mine = { ...NIGHT, maker: '', name: 'Van mij' };
    const coming = pack([RING], { light: A }, MOON, { ...NIGHT, maker: '' });
    const p = await shown(coming, { themes: [mine] });
    expect(p.text()).not.toContain('bijgewerkt');
    await p.press(ONLY);
    expect(p.coloured[0]!.file.id).not.toBe(NIGHT.id);
    const again = await shown(coming, { themes: [mine], takenIn: [NIGHT.id] });
    expect(again.checks().at(-1)).toEqual(['check', 'Van mij: bijgewerkt']);
  });

  test('a yes for a library that only this browser has promises nothing for the other screens', async () => {
    const p = await shown(pack());
    expect(words(p.tick(ALLOW))).toContain('Voor alle schermen van dit huis');
    p.library.say({ where: 'browser' });
    p.view.requestUpdate();
    await p.rest();
    expect(words(p.tick(ALLOW))).toContain('Ze werken alleen in deze browser.');
    expect(words(p.tick(ALLOW))).not.toContain('alle schermen');
  });

  test('one of the app that only waited for a yes here is not called brought up to date', async () => {
    const { starterText, STARTERS } = await import('../../../src/templates/starters');
    const { id } = STARTERS[0]!;
    const p = await shown(pack([], { light: id }), { entries: [{ id, text: starterText(id, t)!, from: 'other', waiting: true }] });
    expect(p.text()).not.toContain('bijgewerkt');
  });
});

// ----- the devices it asks for -----

describe('the devices it asks for', () => {
  const asks = (optional: boolean): PackTemplate => ({ id: A, text: tpl('Nachtgetal', '<name/><text>Maan</text>', { slots: `<slot name="buiten" label="Ter vergelijking" for="light"${optional ? ' optional="true"' : ''}/>` }) });

  test('are chosen in the list for that, what fits first; one that it needs may stay empty, and then that is said', async () => {
    const p = await shown(pack([asks(false)], { light: A }));
    const list = p.root.querySelector('mh-slot-list')!;
    expect(p.part('Vraagt 1 apparaat')!.textContent).toContain('‘buiten’');
    expect(words(list)).toContain('Ter vergelijking, in Nachtgetal Nog niet gekozen');
    const need = 'Kies eerst een apparaat voor Ter vergelijking, anders tonen die tegels de gewone tegel.';
    expect(p.notes()).toContain(need);
    expect(tileIn(p.previews()[1])).not.toContain('Maan');
    await p.set(ALLOW);
    expect(p.button(GO).disabled).toBe(false);

    list.shadowRoot!.querySelector<HTMLElement>('[data-slot="buiten"] mh-button')!.click();
    await p.rest();
    expect(offered(list)[0]).toBe('Leeslamp');
    await pickDevice(list, 'lamp');
    await p.rest();
    expect(p.notes()).not.toContain(need);
    expect(tileIn(p.previews()[1])).toContain('Maan');
    await p.press(GO);
    expect(p.taken[0]!.answers.slots).toEqual({ buiten: { deviceId: 'lamp' } });
  });

  test('that it can do without say so, and what was chosen for this very theme before is there already', async () => {
    const p = await shown(pack([asks(true)], { light: A }));
    expect(words(p.root.querySelector('mh-slot-list'))).toContain('Geen');
    expect(p.notes().join()).not.toContain('Kies eerst');
    p.panel.remove();
    const q = await shown(pack([asks(false)], { light: A }), { slots: { [NIGHT.id]: { buiten: { deviceId: 'out' } } }, themes: [NIGHT], came: { [NIGHT.id]: { kinds: {}, items: [], files: [] } } });
    expect(words(q.root.querySelector('mh-slot-list'))).toContain('Buitensensor');
  });

  test('can be let go of, also when nothing is chosen any more then', async () => {
    const p = await shown(pack([asks(true)], { light: A }), { slots: { [NIGHT.id]: { buiten: { deviceId: 'out' } } }, themes: [NIGHT], came: { [NIGHT.id]: { kinds: {}, items: [], files: [] } } });
    const list = p.root.querySelector('mh-slot-list')!;
    list.shadowRoot!.querySelector<HTMLElement>('[data-slot="buiten"] mh-button')!.click();
    await p.rest();
    buttonIn(list, 'Loslaten').click();
    await p.rest();
    expect(words(list)).toContain('Geen');
    await p.set(ALLOW);
    await p.press(GO);
    expect(p.taken[0]!.answers).toEqual({ allow: true, allowCss: false, slots: {}, letGo: true });
  });

  test('for a colour that follows a lamp begin with the lamps that have one', async () => {
    const colour = aDevice({ id: 'sfeer', name: 'Vloerlamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('light_hue', { setable: true, min: 0, max: 1, value: 0.5 })] });
    const p = await shown(pack([], {}, { live: LIVE }), { house: textHouse([colour]) });
    const list = p.root.querySelector('mh-slot-list')!;
    expect(words(list)).toContain('sfeerlamp Geen');
    list.shadowRoot!.querySelector<HTMLElement>('[data-slot="sfeerlamp"] mh-button')!.click();
    await p.rest();
    expect(offered(list)[0]).toBe('Vloerlamp');
    // Escape is one step back in the list, and the window stays
    key(deep(list, 'mh-device-list'), 'Escape');
    await p.rest();
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).not.toBeNull();
  });
});

// ----- what does not fit -----

describe('what does not fit', () => {
  test('cannot come in as a whole, which says why; its colours can', async () => {
    const full = Array.from({ length: TEMPLATE_LIMITS.templates }, (): Partial<TemplateEntry> => ({}));
    const p = await shown(pack(), { entries: full });
    expect(p.checks().at(-1)).toEqual(['warning', 'Past niet: 1 sjabloon te veel. Alleen de kleuren kan wel.']);
    await p.set(ALLOW);
    expect([p.button(GO).disabled, p.button(ONLY).disabled]).toEqual([true, false]);
    p.button(GO).click();
    expect(p.taken).toEqual([]);
    await p.press(ONLY);
    expect(p.coloured).toEqual([{ file: onlyColours(pack(), NIGHT.id), poor: 0 }]);
  });

  test('of its files is said by how much, and the other way it cannot come in with them', async () => {
    const source = fakeFiles([{ name: 'vol', bytes: 400_000_000, small: 0 }]);
    source.put([{ name: 'vol', bytes: source.view().limit.bytes, small: 0 }]);
    const p = await shown(pack([RING], { light: A }, MOON), { source });
    expect(p.checks().at(-1)![1]).toMatch(/^Past niet: .*te weinig ruimte in Bestanden\. Alleen de kleuren kan wel\.$/);
    await p.set(ALLOW);
    expect([p.button(GO).disabled, p.button(ONLY).disabled]).toEqual([true, false]);
  });

  test('of a library with no room for as many files is said how many are too much', async () => {
    const source = fakeFiles([]);
    const { limit } = source.view();
    vi.spyOn(source, 'view').mockReturnValue({ ...source.view(), used: { ...source.view().used, files: limit.files - 1 } });
    const p = await shown(pack([RING], { light: A }, withFiles({ maan: ['icon', ICON], krul: ['font', LETTERS] })), { source });
    expect(p.checks().at(-1)).toEqual(['warning', 'Past niet: 1 bestand te veel. Alleen de kleuren kan wel.']);
  });

  test('where there is no room for another theme its colours cannot come in either', async () => {
    const themes = Array.from({ length: LIMITS_LOOKS.themes }, (_, at) => plainTheme({ id: `t-${String(at).padStart(16, '0')}`, name: `Thema ${at}` }));
    const p = await shown(pack(), { themes });
    await p.set(ALLOW);
    expect([p.button(GO).disabled, p.button(ONLY).disabled]).toEqual([true, true]);
    expect(p.text()).toContain(t('import.full'));
    expect(p.text()).not.toContain('Alleen de kleuren kan wel');
  });
});

// ----- the yes -----

describe('the yes', () => {
  test('is not given until somebody sets the tick for it; without it only the colours come in', async () => {
    const p = await shown(pack([RING], { light: A }, MOON));
    expect(p.tick(ALLOW)!.getAttribute('aria-checked')).toBe('false');
    expect([p.button(ONLY).disabled, p.button(GO).disabled]).toEqual([false, true]);
    await p.set(ALLOW);
    expect(p.tick(ALLOW)!.getAttribute('aria-checked')).toBe('true');
    expect(p.button(GO).disabled).toBe(false);
    await p.press(GO);
    const [{ plan, answers, files }] = p.taken as [PackTake];
    expect(answers).toEqual({ allow: true, allowCss: false, slots: {} });
    expect(plan).toMatchObject({ theme: { id: NIGHT.id }, kinds: { light: A }, add: [{ id: A }], files: ['maan'] });
    expect([...files!.renamed()]).toEqual([]);
    expect((await files!.accept()).added).toEqual(['maan']);
    expect(p.source.add).toHaveBeenCalledTimes(1);
  });

  test('is busy until the app told what came of it, and then goes, or says what went wrong', async () => {
    const p = await shown(pack([RING], { light: A }, MOON));
    await p.set(ALLOW);
    const ends: [Parameters<PackTake['done']>[0], string | null][] = [
      [{ ok: false, at: 'templates', reason: 'full' }, 'De sjablonen konden niet worden bewaard. Er is niets veranderd.'],
      [{ ok: false, at: 'files', reason: 'disk' }, 'De bestanden konden niet worden bewaard. Er is niets veranderd.'],
      [{ ok: false, at: 'look', reason: 'too-big', left: true }, 'Het pakket kwam niet helemaal binnen. Wat al binnen was, gaat vanzelf weer weg zodra je Homey bereikbaar is; laat deze pagina open.'],
      [null, null],
    ];
    for (const [result, said] of ends) {
      await p.press(GO);
      expect([p.button(GO).busy, p.button(ONLY).disabled]).toEqual([true, true]);
      p.button(GO).click();
      p.taken.at(-1)!.done(result);
      await p.rest();
      expect(p.button(GO).busy).toBe(false);
      expect(words(p.root.querySelector('mh-note[role="alert"]'))).toBe(said ?? '');
    }
    expect(p.taken).toHaveLength(ends.length);
    await p.press(GO);
    p.taken.at(-1)!.done({ ok: true });
    await settle(p.panel);
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
    expect(p.sheet.heading).toBe(t('theme.title'));
  });

  test('counts to the end: the window can close and nobody can go back meanwhile, and its files stay until all of it is in', async () => {
    const p = await shown(pack([RING], { light: A }, MOON));
    await p.set(ALLOW);
    await p.press(GO);
    p.sheet.dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
    p.panel.open = false;
    await settle(p.panel);
    const { files, done } = p.taken[0]!;
    expect((await files!.accept()).added).toEqual(['maan']);
    done({ ok: true });
    await settle(p.panel);
    expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
    expect(p.source.change).not.toHaveBeenCalled();
    p.panel.remove();
    // what did not come in is not there when the panel opens again
    const q = await shown(pack());
    await q.set(ALLOW);
    await q.press(GO);
    q.panel.open = false;
    await settle(q.panel);
    q.taken[0]!.done({ ok: false, at: 'look', reason: 'too-big' });
    await settle(q.panel);
    expect(q.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
  });

  test('is not asked for what needs none: a theme with only what is live can be used at once', async () => {
    const p = await shown(pack([], {}, { live: LIVE }));
    expect(p.tick(ALLOW)).toBeUndefined();
    expect(p.button(GO).disabled).toBe(false);
    await p.press(GO);
    expect(p.taken[0]!.plan.live).toEqual(LIVE);
  });

  test('for its CSS is one for this device, and goes along with the colours alone as well', async () => {
    for (const allowed of [true, false]) {
      const p = await shown(pack([RING], { light: A }, {}, STYLED));
      if (allowed) await p.set(CSS);
      expect(allowedCss(localStorage, NIGHT.id, STYLED.css!.text, STYLED.css!.version)).toBe(false);
      await p.press(ONLY);
      expect(p.coloured).toEqual([{ file: onlyColours(pack([RING], { light: A }, {}, STYLED), NIGHT.id), poor: 0 }]);
      expect(allowedCss(localStorage, NIGHT.id, STYLED.css!.text, STYLED.css!.version)).toBe(allowed);
      expect(p.panel.shadowRoot!.querySelector('mh-import-panel')).toBeNull();
      p.panel.remove();
      localStorage.clear();
    }
    // there is no tick where there is no CSS
    expect((await shown(pack())).tick(CSS)).toBeUndefined();
  });

  test('the colours come in under the id that the theme gets here, when somebody else has that of the package', async () => {
    const p = await shown(pack(), { themes: [{ ...NIGHT, maker: 'iemand anders' }] });
    await p.press(ONLY);
    expect(p.coloured[0]!.file.id).toMatch(/^t-/);
    expect(p.coloured[0]!.file.id).not.toBe(NIGHT.id);
  });
});

test('away from home the tick is one for this device, and the files say that they can only come in at home', async () => {
  const source = fakeFiles([]);
  source.say({ where: 'door', mayChange: false });
  const p = await shown(pack([RING], { light: A }, withFiles({ maan: ['icon', ICON], krul: ['font', LETTERS] })), { away: true, source });
  expect(p.tick(ALLOW)).toBeUndefined();
  const tick = p.tick('Sjablonen toestaan op dit apparaat')!;
  expect(words(tick)).toContain('Op de andere schermen werken ze pas na een ja thuis.');
  expect(p.text()).toContain('2 bestanden kun je alleen thuis toevoegen. Het pakket komt binnen zonder die bestanden.');
  expect(p.root.querySelector('mh-incoming-files')).toBeNull();
  await p.set('Sjablonen toestaan op dit apparaat');
  await p.press(GO);
  expect(p.taken[0]).toMatchObject({ files: null, plan: { files: [], without: ['maan', 'krul'] }, answers: { allow: true } });
});

// ----- in and out -----

describe('leaving it', () => {
  test('Cancel goes back to the panel with nothing taken in, and Escape closes the window likewise', async () => {
    const p = await shown(pack());
    await p.press(t('section.dialog.cancel'));
    expect(p.sheet.heading).toBe(t('theme.title'));
    expect([p.taken, p.coloured]).toEqual([[], []]);
    p.panel.remove();
    const q = await shown(pack());
    const closed = record(q.panel, 'close');
    key(deepActiveElement()!, 'Escape');
    expect(closed).toHaveLength(1);
    expect([q.taken, q.coloured]).toEqual([[], []]);
  });

  test('Tab stays in the window: the pictures of it take no focus, and everything else does', async () => {
    const p = await shown(pack([RING], { light: A }, MOON, STYLED));
    for (const preview of p.previews()) expect(preview.closest('[inert]')).toBe(preview);
    const stops = [...p.root.querySelectorAll<HTMLElement>('button, mh-button')].filter((one) => !one.closest('[inert]'));
    expect(stops.map(words)).toEqual([t('pack.in.texts'), expect.stringContaining(ALLOW), expect.stringContaining(CSS), t('section.dialog.cancel'), ONLY, GO]);
    const last = p.button(GO);
    await p.set(ALLOW);
    last.focus();
    const inLast = deepActiveElement()!;
    const tab = key(inLast, 'Tab');
    const after = deepActiveElement()!;
    let around: Node | null = after;
    while (around && around !== p.panel) around = around.parentNode ?? (around as ShadowRoot).host ?? null;
    expect([tab.defaultPrevented, after === inLast, around]).toEqual([true, false, p.panel]);
  });
});
