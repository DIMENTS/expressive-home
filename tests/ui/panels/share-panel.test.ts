// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/theme-panel';
import type { MhSharePanel, PackRemove, PanelPacks } from '../../../src/ui/panels/share-panel';
import type { MhThemePanel, PanelLook } from '../../../src/ui/panels/theme-panel';
import type { PanelTemplates } from '../../../src/ui/panels/theme-templates';
import { FORM_CODE_LIMIT } from '../../../src/app/links';
import type { FoundUse } from '../../../src/files/uses';
import type { FileKind, SeenFile } from '../../../src/files/types';
import { fileSize } from '../../../src/i18n/format';
import { createTranslate, t } from '../../../src/i18n';
import { starterText } from '../../../src/templates/starters';
import type { TemplateEntry, TemplateKinds, ThemeTemplates } from '../../../src/templates/types';
import type { DeviceLook } from '../../../src/theme/choose';
import type { LooksLive } from '../../../src/theme/live-doc';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { fromPackText, type StylePack } from '../../../src/theme/package-file';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { fromPackCode, toShareCode } from '../../../src/theme/share-code';
import { fakeFiles, filesContext } from '../../helpers/files';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { inside, mount, record, settle } from '../../helpers/mount';
import { DIAL, FONT, ICON, LIVE, PHOTO, RING, plainTheme, someBytes } from '../../helpers/style-packs';
import { fakeTemplates } from '../../helpers/templates';
import '../../helpers/shadow-focus';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const ringText = '<!-- naast de Woonkamer -->\n<template name="Maanring" for="light"><face size="small"><name/></face></template>';
const dialText = '<template name="Strak" for="any"><slot name="buiten" label="Buiten" for="sensor"/><face size="small"><icon src="asset:maan"/><value/></face></template>';
const entry = (id: string, text: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text, from: 'house', rev: 3, ...more });
const ENTRIES = [entry(RING, ringText), entry(DIAL, dialText)];

const CONTENTS: Record<string, Uint8Array> = { nachtletter: FONT, maan: ICON, auto: PHOTO, 'keuken-licht': ICON };
const fileOf = (name: string, kind: FileKind, more: Partial<SeenFile> = {}): Partial<SeenFile> => ({ name, kind, bytes: CONTENTS[name]?.length ?? 500, ...more });
const FILES = [fileOf('nachtletter', 'font'), fileOf('maan', 'icon'), fileOf('auto', 'photo'), fileOf('keuken-licht', 'icon')];

/** Made in this house, with nothing that goes along beside it. */
const plain = plainTheme({ maker: '' });
const withFiles = plainTheme({
  maker: '', format: 2, app: '1.9.0', values: { both: { 'font-family': 'asset:nachtletter' }, light: { 'page-photo': 'asset:auto' } }, css: { version: 2, text: '/* voor de Leeslamp */ ::part(tile) { color: #111111 }\n' },
});
const device: DeviceLook = { followStyle: false, followMode: false, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false };

interface Given {
  file?: ThemeFile; role?: PanelLook['role']; takenIn?: boolean; items?: TemplateEntry[]; kinds?: TemplateKinds; came?: Partial<ThemeTemplates>; live?: LooksLive;
  source?: ReturnType<typeof fakeFiles>; used?: FoundUse[] | null; tiles?: Record<string, number>; packs?: PanelPacks | undefined; safe?: boolean;
}
const NAMES = { rooms: ['Woonkamer', 'Keuken'], devices: ['Leeslamp'], zones: ['Beneden'] };
const packsWith = (tiles: Record<string, number> = {}): PanelPacks => ({ names: () => NAMES, tiles: () => new Map(Object.entries(tiles)) });

const page = (panel: Element): MhSharePanel => inside(panel, 'mh-share-panel') as MhSharePanel;
const text = (panel: Element): string => page(panel).shadowRoot!.textContent!.replace(/\s+/g, ' ').trim();
const buttons = (panel: Element): HTMLElement[] => [...page(panel).shadowRoot!.querySelectorAll<HTMLElement>('mh-button')];
const button = (panel: Element, words: string): HTMLElement & { disabled: boolean; busy: boolean; expanded: string } =>
  buttons(panel).find((one) => one.textContent!.trim() === words) as HTMLElement & { disabled: boolean; busy: boolean; expanded: string };
const ticks = (panel: Element): HTMLButtonElement[] => [...page(panel).shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
const words = (element: Element): string => element.textContent!.replace(/\s+/g, ' ').trim();
const tick = (panel: Element, name: string): HTMLButtonElement => ticks(panel).find((one) => words(one).includes(name))!;
const isOn = (one: Element): boolean => one.getAttribute('aria-checked') === 'true';
const part = (panel: Element, name: string): HTMLElement => [...page(panel).shadowRoot!.querySelectorAll<HTMLElement>('.part')].find((one) => words(one).includes(name))!;
/** Until what goes along was made. */
const ready = async (panel: Element): Promise<void> => {
  await vi.waitFor(async () => {
    await settle(page(panel));
    expect(buttons(panel).some((one) => (one as HTMLElement & { busy: boolean }).busy)).toBe(false);
  });
};
const press = async (panel: Element, element: HTMLElement): Promise<void> => {
  element.click();
  await ready(panel);
};
const choose = async (panel: Element, as: 'code' | 'file'): Promise<void> => {
  inside(page(panel), 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: as }, bubbles: true, composed: true }));
  await ready(panel);
};
const codeOf = (panel: Element): string => inside(page(panel), '.code').textContent!;
const packIn = (panel: Element): StylePack => {
  const parsed = fromPackCode(codeOf(panel));
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.pack;
};

async function share(given: Given = {}): Promise<MhThemePanel & { updateComplete: Promise<unknown> }> {
  const { file = plain, role = 'own', takenIn = false, items = ENTRIES, kinds = {}, came = {}, live, source = fakeFiles(FILES, CONTENTS), used = null, tiles, safe = false } = given;
  const library = fakeTemplates(items, { [file.id]: { kinds, items: [], files: [], ...came } });
  const templates = { library, ctx: undefined, uses: () => null, used: () => new Set() } as unknown as PanelTemplates;
  const look: PanelLook = {
    role, device, house: role === 'own' ? null : { theme: 'rustig', seed: null, mode: 'auto' }, themes: [...BUILT_IN, file],
    ...(file.css ? { cssFrom: { [file.id]: 'house' as const } } : {}), ...(takenIn ? { takenIn: [file.id] } : {}),
  };
  const panel = await mount<MhThemePanel>('mh-theme-panel', {
    open: true, look, density: 'comfortable', presets: rustigExpressive.color.presets, files: filesContext(source), used: used && (() => used), templates, safe,
    ...(live ? { live } : {}), packs: 'packs' in given ? given.packs : packsWith(tiles),
  });
  (panel as unknown as { view: object }).view = { kind: 'share', id: file.id };
  await settle(panel);
  await ready(panel);
  return panel;
}
const EVERYTHING: Given = { file: withFiles, kinds: { light: RING, any: DIAL }, live: { themes: { [withFiles.id]: LIVE } } };
const only = (kinds: TemplateKinds, more: Given = {}): Given => ({ kinds, ...more });

// ----- a theme by itself -----

const plainLines = [
  'Een thema is alleen uiterlijk: geen apparaten, namen, foto’s of sleutels.', 'Deelcode', toShareCode(plain), 'Code kopiëren', 'Als bestand bewaren',
  'Insturen bij de galerij, opent in een nieuw tabblad', 'Opent het formulier met de naam en de code al ingevuld. Insturen doe je daar, met je eigen GitHub-account.', 'Verwijderen',
];

describe('a theme with nothing beside it', () => {
  test('is shared as it always was, line by line, whether the app can share more or not', async () => {
    const lines = plainLines.join(' ').replace(/\s+/g, '');
    for (const packs of [undefined, packsWith()]) {
      const panel = await share({ packs });
      expect(text(panel).replace(/\s+/g, '')).toBe(lines);
      expect(inside<HTMLElement & { heading: string }>(panel, 'mh-sheet').heading).toBe('Avondlicht delen');
      expect(inside<HTMLElement & { wide: boolean }>(panel, 'mh-sheet').wide).toBe(false);
    }
  });

  test('a name of the house in its CSS or in its own name is said as well', async () => {
    const panel = await share({ file: plainTheme({ maker: 'Beneden', name: 'Keuken in de avond', format: 2, css: { version: 2, text: '/* zoals de Leeslamp */ ::part(tile) { color: red; }' } }) });
    expect(ticks(panel)).toEqual([]);
    expect([...page(panel).shadowRoot!.querySelectorAll('mh-note.warn')].map(words)).toEqual([
      'De naam ‘Keuken in de avond’ noemt ‘Keuken’, een kamer van dit huis.', 'De naam ‘Beneden’ noemt ‘Beneden’, een zone van dit huis.', 'De tekst noemt ‘Leeslamp’, een apparaat van dit huis.',
    ]);
  });

  test('where the app cannot share more, one with all of that goes out by itself as before', async () => {
    const panel = await share({ ...EVERYTHING, packs: undefined });
    expect(text(panel)).toContain('Deze bestanden gaan niet mee: nachtletter, auto');
    expect(text(panel)).toContain('Dit thema volgt de lucht of een lamp.');
    expect(codeOf(panel)).toMatch(/^EH2\./);
    expect([ticks(panel), page(panel).shadowRoot!.querySelector('mh-choice-group')]).toEqual([[], null]);
  });

  test('one that names a file which is not here is no more than itself, and says so', async () => {
    const panel = await share({ file: withFiles, source: fakeFiles([fileOf('auto', 'photo', { lost: 'missing' })]) });
    expect(text(panel)).toContain('Deze bestanden gaan niet mee: nachtletter, auto');
    expect(ticks(panel)).toEqual([]);
  });
});

// ----- what goes in -----

describe('a theme with more', () => {
  test('what its page still says after somebody left it does not bring it back', async () => {
    const panel = await share(EVERYTHING);
    const left = page(panel);
    inside(panel, 'mh-sheet').dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
    await settle(panel);
    left.dispatchEvent(new CustomEvent('share-more', { detail: { more: false } }));
    await settle(panel);
    expect(panel.shadowRoot!.querySelector('mh-share-panel')).toBeNull();
  });

  test('begins as a file when a photo or a letter comes along, and as a code when all of it fits in one', async () => {
    const group = (panel: Element) => inside<HTMLElement & { value: string; label: string; options: { label: string }[] }>(page(panel), 'mh-choice-group');
    const panel = await share(EVERYTHING);
    expect([group(panel).value, group(panel).label, group(panel).options.map(({ label }) => label)]).toEqual(['file', 'Hoe', ['Als code', 'Als bestand']]);
    const sheet = inside<HTMLElement & { heading: string; wide: boolean }>(panel, 'mh-sheet');
    expect([sheet.heading, sheet.wide]).toEqual(['Delen: Avondlicht', true]);
    Object.assign(panel, { phone: true });
    await settle(panel);
    expect(sheet.wide).toBe(false);
    expect(group(await share(only({ light: RING }))).value).toBe('code');
  });

  test('as long as the files are not known yet nothing is chosen for good', async () => {
    const source = fakeFiles([], CONTENTS);
    source.say({ why: 'wait' });
    const panel = await share({ ...EVERYTHING, source });
    const how = () => inside<HTMLElement & { value: string }>(page(panel), 'mh-choice-group').value;
    expect(how()).toBe('code');
    source.say({ why: null });
    source.put(FILES);
    panel.files = filesContext(source);
    await settle(panel);
    await ready(panel);
    expect([how(), part(panel, 'Foto') !== undefined]).toEqual(['file', true]);
  });

  test('shows every part with what it is, each with a tick of its own', async () => {
    const panel = await share(EVERYTHING);
    expect(ticks(panel).map((one) => [words(one), isOn(one)])).toEqual([
      ['Kleuren, waarden en eigen CSS 1 kB CSS', true],
      ['Kleuren die het huis volgen 3 levende kleuren · Vraagt 2 apparaten: sfeerlamp, buiten (welke het hier zijn, gaat niet mee)', true],
      ['Sjabloon ‘Maanring’ Voor lampen', true],
      ['Sjabloon ‘Strak’ Voor alle soorten · Vraagt 1 apparaat: Buiten (welke het hier is, gaat niet mee)', true],
      ['1 icoon, 1 kB', true],
      ['Lettertype ‘nachtletter’, 1 kB', true],
      ['Foto ‘auto’, 5 kB Staat uit. Kijk eerst wat erop staat, zoals een kenteken of het huis; de verborgen gegevens zijn er al af.', false],
      ['Commentaar weglaten De sjablonen gaan mee zonder <!-- … -->', false],
    ]);
    // each is as large as a finger, and is a button that the keyboard reaches
    expect(ticks(panel).every((one) => one.localName === 'button' && !one.disabled)).toBe(true);
    expect((page(panel).constructor as typeof MhSharePanel).elementStyles.map(String).join(' ')).toMatch(/\.tick\s*\{[^}]*min-height: var\(--target-min\)/);
  });

  test('what is left out is not in the file', async () => {
    const saved = await saving(EVERYTHING, async (panel) => {
      await press(panel, tick(panel, 'Sjabloon ‘Maanring’'));
      await press(panel, tick(panel, 'Kleuren die het huis volgen'));
      await press(panel, tick(panel, 'Foto ‘auto’'));
    });
    expect(saved.templates!.items.map(({ id }) => id)).toEqual([DIAL]);
    expect(saved.templates!.kinds).toEqual({ any: DIAL });
    expect(saved.live).toBeUndefined();
    expect([...saved.bytes.keys()].sort()).toEqual(['auto', 'maan', 'nachtletter']);
  });

  test('a file that nothing names any more that goes along cannot be ticked', async () => {
    const panel = await share(EVERYTHING);
    await press(panel, tick(panel, 'Kleuren, waarden'));
    expect(['Lettertype', 'Foto', '1 icoon'].map((name) => [tick(panel, name).disabled, isOn(tick(panel, name))])).toEqual([[true, false], [true, false], [false, true]]);
    await press(panel, tick(panel, 'Kleuren, waarden'));
    expect([tick(panel, 'Lettertype').disabled, isOn(tick(panel, 'Lettertype'))]).toEqual([false, true]);
  });

  test('templates of the dashboard itself go along as a choice, and that is said', async () => {
    const own = entry('tpl-start-ring', starterText('tpl-start-ring', t)!);
    const panel = await share({ items: [own], kinds: { climate: 'tpl-start-ring' } });
    expect(text(panel)).toContain('Ook deze keuze gaat mee: Ring. Dit sjabloon staat in elk dashboard.');
    expect(packIn(panel).templates).toEqual({ items: [], kinds: { climate: 'tpl-start-ring' } });
  });

  test('templates of single tiles go along when somebody asks for them', async () => {
    const panel = await share(only({ light: RING }, { tiles: { [DIAL]: 2, 'tpl-gonegonegonegone': 1 } }));
    expect([ticks(panel).some((one) => words(one).includes('Strak')), isOn(tick(panel, 'Ook sjablonen van losse tegels'))]).toEqual([false, false]);
    await press(panel, tick(panel, 'Ook sjablonen van losse tegels'));
    expect(isOn(tick(panel, 'Sjabloon ‘Strak’'))).toBe(true);
    expect(packIn(panel).templates!.items.map(({ id }) => id)).toEqual([RING, DIAL]);
    // that is nothing to choose where the theme has them already
    const same = await share(only({ light: RING, any: DIAL }, { tiles: { [DIAL]: 2 } }));
    expect(tick(same, 'losse tegels')).toBeUndefined();
  });

  test('what never goes along is always said', async () => {
    for (const given of [EVERYTHING, only({ light: RING })]) {
      const panel = await share(given);
      for (const as of ['code', 'file'] as const) {
        await choose(panel, as);
        expect(text(panel)).toContain('Gaat nooit mee: welke apparaten in de plekken staan, de namen van je apparaten (behalve wat je zelf typte), de naam en het adres van je Homey.');
      }
    }
  });
});

// ----- the text of a template, and names of the house in it -----

describe('the text of a part', () => {
  const COMMENT = 'Het commentaar noemt ‘Woonkamer’, een kamer van dit huis. Weglaten kan hieronder.';

  test('is shown whole, with its comment, as text, and with the name of the house marked', async () => {
    const panel = await share(EVERYTHING);
    const show = button(panel, 'Tekst bekijken');
    expect([part(panel, 'Maanring').querySelector('pre'), show.expanded]).toEqual([null, 'false']);
    await press(panel, show);
    const shown = part(panel, 'Maanring').querySelector('pre')!;
    expect(shown.textContent).toBe(ringText);
    expect([...shown.children].map(({ localName, textContent }) => [localName, textContent])).toEqual([['mark', 'Woonkamer']]);
    expect(button(panel, 'Tekst verbergen').expanded).toBe('true');
    await press(panel, button(panel, 'Tekst verbergen'));
    expect(part(panel, 'Maanring').querySelector('pre')).toBeNull();
  });

  test('the warning says where the name stands, also as long as the text is not shown', async () => {
    const panel = await share(EVERYTHING);
    expect(words(part(panel, 'Maanring').querySelector('mh-note')!)).toBe(COMMENT);
    expect(words(part(panel, 'eigen CSS').querySelector('mh-note')!)).toBe('De tekst noemt ‘Leeslamp’, een apparaat van dit huis.');
    expect(part(panel, 'Strak').querySelector('mh-note')).toBeNull();
    await press(panel, button(panel, 'CSS bekijken'));
    expect(part(panel, 'eigen CSS').querySelector('mark')!.textContent).toBe('Leeslamp');
    // what does not go along needs no warning
    await press(panel, tick(panel, 'Maanring'));
    expect(part(panel, 'Maanring').querySelector('mh-note')).toBeNull();
  });

  test('a name that stands in more places has one warning, at the first of them, with every place that goes along', async () => {
    const both = '<!-- Woonkamer --><template name="Dubbel" for="light sensor"><face size="small"><text>Woonkamer</text><icon src="asset:woonkamer"/></face></template>';
    const source = fakeFiles([fileOf('woonkamer', 'photo'), ...FILES], CONTENTS);
    const panel = await share({
      ...EVERYTHING, items: [entry(RING, ringText), entry(DIAL, both)], source,
      file: { ...withFiles, values: { both: { 'page-photo': 'asset:woonkamer' } } },
    });
    const notes = () => [...page(panel).shadowRoot!.querySelectorAll('.parts mh-note')].map(words);
    const LAMP = 'De tekst noemt ‘Leeslamp’, een apparaat van dit huis.';
    expect(notes()).toEqual([LAMP, '‘Woonkamer’, een kamer van dit huis, staat in het commentaar van sjabloon ‘Maanring’, het commentaar en de tekst van sjabloon ‘Dubbel’ en de naam ‘woonkamer’. Commentaar weglaten kan hieronder.']);
    expect(part(panel, 'Maanring').querySelector('mh-note')).not.toBeNull();
    // it goes to the next place when the first does not go along
    await press(panel, tick(panel, 'Maanring'));
    expect(words(part(panel, 'Dubbel').querySelector('mh-note')!)).toBe('‘Woonkamer’, een kamer van dit huis, staat in het commentaar en de tekst van sjabloon ‘Dubbel’ en de naam ‘woonkamer’. Commentaar weglaten kan hieronder.');
    await press(panel, tick(panel, 'Commentaar weglaten'));
    expect(notes()).toEqual([LAMP, '‘Woonkamer’, een kamer van dit huis, staat in de tekst van sjabloon ‘Dubbel’ en de naam ‘woonkamer’.']);
    await press(panel, tick(panel, 'Dubbel'));
    expect(notes()).toEqual([LAMP, 'De naam ‘woonkamer’ noemt ‘Woonkamer’, een kamer van dit huis.']);
  });

  test('for which kinds a template is, is said of more than one', async () => {
    const of = async (kinds: string, language: 'nl' | 'en' = 'nl') => {
      const panel = await share(only({ light: RING }, { items: [entry(RING, `<template name="Maanring" for="${kinds}"><face size="small"><name/></face></template>`)] }));
      panel.t = createTranslate(language);
      await settle(page(panel));
      return words(tick(panel, 'Maanring'));
    };
    expect(await of('sensor')).toBe('Sjabloon ‘Maanring’ Voor sensoren');
    expect(await of('light switch car')).toBe('Sjabloon ‘Maanring’ Voor lampen, schakelaars en auto’s');
    expect(await of('guard sensor', 'en')).toBe('Template ‘Maanring’ For locks, garage doors and alarms and sensors');
  });

  test('the title of the window goes on on a next line where it does not fit', async () => {
    for (const given of [{}, EVERYTHING]) expect(inside<HTMLElement & { longHeading: boolean }>(await share(given), 'mh-sheet').longHeading).toBe(true);
  });

  test('the name of the theme goes along whatever is ticked, and so does the warning about it', async () => {
    const panel = await share({ ...EVERYTHING, file: { ...withFiles, name: 'Keuken' } });
    const NAME = 'De naam ‘Keuken’ noemt ‘Keuken’, een kamer van dit huis.';
    expect([...part(panel, 'eigen CSS').querySelectorAll('mh-note')].map(words)).toEqual([NAME, 'De tekst noemt ‘Leeslamp’, een apparaat van dit huis.']);
    await press(panel, button(panel, 'CSS bekijken'));
    expect([...part(panel, 'eigen CSS').querySelectorAll('mark')].map(words)).toEqual(['Leeslamp']);
    await press(panel, tick(panel, 'eigen CSS'));
    expect([...part(panel, 'eigen CSS').querySelectorAll('mh-note')].map(words)).toEqual([NAME]);
    await choose(panel, 'code');
    expect(packIn(panel).theme.name).toBe('Keuken');
  });

  test('without the comments that warning is gone, and the text is what goes along', async () => {
    const panel = await share(only({ light: RING }));
    await press(panel, button(panel, 'Tekst bekijken'));
    await press(panel, tick(panel, 'Commentaar weglaten'));
    expect(text(panel)).not.toContain('Woonkamer');
    expect(part(panel, 'Maanring').querySelector('pre')!.textContent).not.toContain('<!--');
    expect(packIn(panel).templates!.items[0]!.text).not.toContain('<!--');
    await press(panel, tick(panel, 'Commentaar weglaten'));
    expect(text(panel)).toContain(COMMENT);
  });

  test('a name of the house in the name of a file is said, for that goes along as well when the file does not', async () => {
    const source = fakeFiles([fileOf('foto-keuken', 'photo'), ...FILES], CONTENTS);
    const panel = await share({ file: plainTheme({ format: 2, values: { both: { 'page-photo': 'asset:foto-keuken' } } }), source });
    expect(isOn(tick(panel, 'foto-keuken'))).toBe(false);
    expect(words(part(panel, 'foto-keuken').querySelector('mh-note')!)).toBe('De naam ‘foto-keuken’ noemt ‘Keuken’, een kamer van dit huis.');
  });
});

// ----- photos -----

describe('a photo', () => {
  test('has a small picture, and can be seen larger, the whole of it', async () => {
    const panel = await share(EVERYTHING);
    const row = part(panel, 'Foto ‘auto’');
    expect(row.querySelector('mh-file-thumb')).not.toBeNull();
    expect(row.querySelector('.large')).toBeNull();
    const larger = button(panel, 'Groter');
    expect(larger.expanded).toBe('false');
    await press(panel, larger);
    const large = part(panel, 'Foto ‘auto’').querySelector<HTMLElement & { src: string; fit: string }>('.large mh-photo')!;
    expect([large.src, large.fit, larger.expanded]).toEqual([expect.stringMatching(/^\/api\/file\/[0-9a-f]+$/), 'contain', 'true']);
    // in the safe look no picture is shown at all
    const safe = await share({ ...EVERYTHING, safe: true });
    expect([button(safe, 'Groter'), part(safe, 'Foto ‘auto’').querySelector<HTMLElement & { off: boolean }>('mh-file-thumb')!.off]).toEqual([undefined, true]);
  });

  test('once it is ticked nothing says any more that it is off', async () => {
    const panel = await share(EVERYTHING);
    await press(panel, tick(panel, 'Foto ‘auto’'));
    expect([isOn(tick(panel, 'Foto ‘auto’')), text(panel).includes('Staat uit.')]).toEqual([true, false]);
  });
});

// ----- how large it is -----

/** What is saved as a file, after somebody did something with the page. */
async function saving(given: Given, first: (panel: MhThemePanel) => Promise<void> = async () => {}): Promise<StylePack & { name: string; size: number }> {
  const panel = await share(given);
  await choose(panel, 'file');
  await first(panel);
  let blob: Blob | null = null;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((made) => { blob = made as Blob; return 'blob:x'; });
  let name = '';
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) { name = this.download; });
  await press(panel, button(panel, 'Bewaren als bestand'));
  expect(text(panel)).toContain(`Bewaard als ${name}.`);
  const parsed = fromPackText(await blob!.text());
  if (!parsed.ok) throw new Error(parsed.reason);
  expect(text(panel)).toContain(`Bestand van ${fileSize(blob!.size, t)}.`);
  return { ...parsed.pack, name, size: blob!.size };
}

describe('how large it is', () => {
  test('of a file, as it is saved', async () => {
    const without = await saving(EVERYTHING);
    expect([without.name, [...without.bytes.keys()].sort()]).toEqual(['avondlicht.expressive-theme.json', ['maan', 'nachtletter']]);
    const all = await saving(EVERYTHING, async (panel) => { await press(panel, tick(panel, 'Foto ‘auto’')); });
    expect(all.size).toBeGreaterThan(without.size + PHOTO.length);
  });

  test('of a code, in characters; it is copied as it is shown', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (code: string) => { copied.push(code); } } });
    const panel = await share(only({ light: RING }));
    const code = codeOf(panel);
    expect(code).toMatch(/^EH3\./);
    expect(text(panel)).toContain(`Code van ${code.length} tekens.`);
    await press(panel, button(panel, 'Code kopiëren'));
    await vi.waitFor(() => { expect(text(panel)).toContain('De code is gekopieerd.'); });
    expect(copied).toEqual([code]);
  });

  test('that it was copied or saved is no longer said once something else would go out', async () => {
    const writeText = vi.fn(async (_code: string) => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    for (const [as, act, said] of [['code', 'Code kopiëren', 'De code is gekopieerd.'], ['file', 'Bewaren als bestand', 'Bewaard als avondlicht.expressive-theme.json.']] as const) {
      for (const other of ['Commentaar weglaten', 'Ook sjablonen van losse tegels', 'Sjabloon ‘Maanring’']) {
        const panel = await share(only({ light: RING }, { tiles: { [DIAL]: 1 } }));
        await choose(panel, as);
        await press(panel, button(panel, act));
        await vi.waitFor(() => { expect(text(panel)).toContain(said); });
        await press(panel, tick(panel, other));
        expect(text(panel)).not.toContain(said);
      }
      const panel = await share(only({ light: RING }));
      await choose(panel, as);
      await press(panel, button(panel, act));
      await vi.waitFor(() => { expect(text(panel)).toContain(said); });
      await choose(panel, as === 'code' ? 'file' : 'code');
      expect(text(panel)).not.toContain(said);
    }
    // nor when the clipboard was only ready after that
    let copied = (): void => {};
    writeText.mockImplementationOnce(() => new Promise((done) => { copied = done; }));
    const panel = await share(only({ light: RING }));
    await press(panel, button(panel, 'Code kopiëren'));
    await press(panel, tick(panel, 'Commentaar weglaten'));
    copied();
    await ready(panel);
    expect(text(panel)).not.toContain('De code is gekopieerd.');
  });

  test('photos and letters cannot go in a code, and what stays behind is said', async () => {
    const panel = await share(EVERYTHING);
    await press(panel, tick(panel, 'Foto ‘auto’'));
    expect(text(panel)).not.toContain('Gaat niet mee in een code');
    await choose(panel, 'code');
    expect(['Lettertype', 'Foto', '1 icoon'].map((name) => [tick(panel, name).disabled, isOn(tick(panel, name))])).toEqual([[true, false], [true, false], [false, true]]);
    expect(text(panel)).toContain('Gaat niet mee in een code: nachtletter, auto. Deel als bestand om ze mee te geven.');
    expect([...packIn(panel).bytes.keys()]).toEqual(['maan']);
    // what was chosen for the file is still chosen
    await choose(panel, 'file');
    expect([isOn(tick(panel, 'Lettertype')), isOn(tick(panel, 'Foto'))]).toEqual([true, true]);
  });

  test('of a photo or a letter that stays behind the name goes along all the same, and that is said', async () => {
    const panel = await share(EVERYTHING);
    const said = () => [...page(panel).shadowRoot!.querySelectorAll('mh-note')].map(words).filter((one) => one.startsWith('Alleen de naam'));
    // it is off until somebody ticks it
    expect(said()).toEqual(['Alleen de naam gaat mee: auto']);
    await press(panel, tick(panel, 'Foto ‘auto’'));
    expect(said()).toEqual([]);
    await choose(panel, 'code');
    expect(said()).toEqual(['Alleen de naam gaat mee: nachtletter, auto']);
    expect(packIn(panel).files.map(({ name }) => name)).toEqual(['nachtletter', 'auto', 'maan']);
  });

  test('a file that cannot be read now, or is not here, stays behind and is said in either', async () => {
    const source = fakeFiles(FILES.filter(({ name }) => name !== 'auto'), CONTENTS);
    source.bytes.mockImplementation(async () => null);
    const panel = await share({ ...EVERYTHING, source });
    expect(text(panel)).toContain('Deze bestanden gaan niet mee: auto, maan, nachtletter');
    source.bytes.mockRejectedValue(new Error('the hub is away'));
    const other = await share({ ...EVERYTHING, source });
    expect(text(other)).toContain('Deze bestanden gaan niet mee: auto, maan, nachtletter');
  });

  test('of more templates than a package holds the others are named', async () => {
    const many = Array.from({ length: 22 }, (_, at) => entry(`tpl-${String(at).padStart(16, '0')}`, `<template name="Nummer ${at + 1}" for="light"><face size="small"><name/></face></template>`));
    const panel = await share({ items: [...ENTRIES, ...many], kinds: { light: RING }, tiles: Object.fromEntries(many.map(({ id }) => [id, 1])) });
    await press(panel, tick(panel, 'losse tegels'));
    expect(text(panel)).toContain('In een pakket passen 20 sjablonen. Gaat niet mee: Nummer 20, Nummer 21, Nummer 22.');
  });

  test('one that is too large says so, and cannot be shared until something is off', async () => {
    const big = { ...CONTENTS, ...Object.fromEntries(Array.from({ length: 9 }, (_, at) => [`foto-${at}`, someBytes(1024 * 1000, at + 3)])) };
    const names = Array.from({ length: 9 }, (_, at) => `foto-${at}`);
    const file = plainTheme({ maker: '', format: 2, css: { version: 2, text: names.map((name, at) => `::part(tile-${at}) { background-image: url("asset:${name}") }`).join('\n') } });
    const panel = await share({ file, source: fakeFiles(names.map((name) => ({ name, kind: 'photo', bytes: 1024 * 1000 })), big) });
    expect(button(panel, 'Bewaren als bestand').disabled).toBe(false);
    for (const name of names) await press(panel, tick(panel, `‘${name}’`));
    expect(text(panel)).toContain('Dit pakket is te groot (8,8 MB van 8 MB). Zet iets uit.');
    expect(button(panel, 'Bewaren als bestand').disabled).toBe(true);
    await press(panel, tick(panel, '‘foto-3’'));
    expect([text(panel).includes('te groot'), button(panel, 'Bewaren als bestand').disabled]).toEqual([false, false]);
  });

  test('it is made again only when something of it changed, and the contents of a file are asked for once', async () => {
    const source = fakeFiles(FILES, CONTENTS);
    const panel = await share({ ...EVERYTHING, source });
    const asked = source.bytes.mock.calls.length;
    expect(asked).toBe(3);
    // the app draws again, with new objects that say the same
    panel.templates = { ...panel.templates! };
    panel.files = { ...panel.files! };
    panel.used = () => [];
    await settle(panel);
    page(panel).requestUpdate();
    await settle(page(panel));
    expect(button(panel, 'Bewaren als bestand').busy).toBe(false);
    page(panel).shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')[0]!.click();
    await settle(page(panel));
    expect(button(panel, 'Bewaren als bestand').busy).toBe(true);
    await ready(panel);
    expect(source.bytes.mock.calls.length).toBe(asked);
  });

  test('what was asked for last is what is shared, however long the first took', async () => {
    const source = fakeFiles(FILES, CONTENTS);
    let let_go = (): void => {};
    source.bytes.mockImplementationOnce(() => new Promise((done) => { let_go = () => { done(CONTENTS['maan']!); }; }));
    const file = plainTheme({ maker: '', format: 2, css: { version: 2, text: '::part(tile) { background-image: url("asset:maan") }' } });
    const opened = share({ file, source });
    await vi.waitFor(() => { expect(document.querySelector('mh-theme-panel')?.shadowRoot?.querySelector('mh-share-panel')?.shadowRoot?.querySelector('[role="checkbox"]')).toBeTruthy(); });
    const panel = document.querySelector('mh-theme-panel')!;
    tick(panel, '1 icoon').click();
    await settle(page(panel));
    let_go();
    await opened;
    expect([...packIn(panel).bytes.keys()]).toEqual([]);
  });
});

// ----- the gallery -----

const SEND = 'Insturen bij de galerij';
const FOR_FILE = 'Foto’s en eigen lettertypen kunnen niet in de galerij; deel het pakket als bestand.';

describe('sending a package in to the gallery', () => {
  const link = (panel: Element): HTMLAnchorElement | undefined => [...page(panel).shadowRoot!.querySelectorAll('a')].find((one) => one.textContent!.includes(SEND));

  test('one with templates, CSS, live values and icons can go there, as its code', async () => {
    const panel = await share({ ...EVERYTHING, file: plainTheme({ maker: '', format: 2, css: { version: 2, text: '::part(tile) { color: #111111 }' } }) });
    expect(new URL(link(panel)!.href).searchParams.get('code')).toBe(codeOf(panel));
    // that is about a code
    await choose(panel, 'file');
    expect(link(panel)).toBeUndefined();
  });

  test('one that names a photo or a letter cannot, also when that stays behind', async () => {
    const panel = await share(EVERYTHING);
    await choose(panel, 'code');
    expect([link(panel), text(panel).includes(FOR_FILE)]).toEqual([undefined, true]);
    // without what names them it can
    await press(panel, tick(panel, 'Kleuren, waarden'));
    expect([link(panel) !== undefined, text(panel).includes(FOR_FILE)]).toEqual([true, false]);
  });

  test('nor can a theme of somebody else, or one with a template of somebody else in it', async () => {
    for (const given of [{ takenIn: true }, { file: { ...plain, maker: 'noorderlicht' } }, { role: 'use' as const }]) {
      const panel = await share(only({ light: RING }, given));
      expect([codeOf(panel).startsWith('EH3.'), text(panel).includes(SEND)]).toEqual([true, false]);
    }
    const panel = await share({ kinds: { light: RING, any: DIAL }, items: [ENTRIES[0]!, entry(DIAL, dialText, { from: 'other', consent: 3 })] });
    expect([link(panel), text(panel).includes('Een sjabloon van een ander kan niet mee naar de galerij: Strak. Zet het uit om de rest in te sturen.')]).toEqual([undefined, true]);
    await press(panel, tick(panel, 'Strak'));
    expect(link(panel)).toBeDefined();
  });

  test('one that is too long for it says so', async () => {
    const noise = [...someBytes(70_000, 3)].map((byte) => (byte % 36).toString(36)).join('');
    const items = [0, 1, 2, 3].map((at) => entry(`tpl-${String(at).padStart(16, '0')}`, `<template name="Lang ${at}" for="light"><!-- ${noise.slice(at * 15_000, (at + 1) * 15_000)} --><face size="small"><name/></face></template>`));
    const kinds = { light: items[0]!.id, sensor: items[1]!.id, tank: items[2]!.id, any: items[3]!.id };
    const long = await share({ items: items.slice(0, 2), kinds: { light: kinds.light, sensor: kinds.sensor } });
    expect(codeOf(long).length).toBeGreaterThan(FORM_CODE_LIMIT);
    expect(new URL(link(long)!.href).searchParams.get('code')).toBeNull();
    const file = plainTheme({ maker: '', format: 2, css: { version: 2, text: `/* ${[...someBytes(40_000, 5)].map((byte) => (byte % 36).toString(36)).join('')} */` } });
    const panel = await share({ file, items, kinds });
    expect(codeOf(panel).length).toBeGreaterThan(60_000);
    expect([link(panel), text(panel).includes('Dit thema is te groot voor de galerij.')]).toEqual([undefined, true]);
  });
});

// ----- taking a package away -----

describe('removing a theme that came as a package', () => {
  const uses = (ref: string, what: FoundUse['use']['what'], id: string): FoundUse => ({ ref, use: { what, id, name: '', how: [] } });
  const USED = [uses('nachtletter', 'theme', withFiles.id), uses('auto', 'theme', withFiles.id), uses('auto', 'board', 'b-1')];
  const CAME: Given = {
    ...EVERYTHING, items: [entry(RING, ringText, { from: 'other', consent: 3 }), entry(DIAL, dialText, { from: 'other', consent: 3 })],
    came: { items: [RING, DIAL], files: ['nachtletter', 'auto', 'maan'] }, used: USED,
  };
  const removing = async (given: Given) => {
    const panel = await share(given);
    const gone = { pack: record<PackRemove>(panel, 'pack-remove'), look: record<unknown>(panel, 'look-remove') };
    return { panel, gone };
  };
  const boxes = (panel: Element) => ticks(panel).filter((one) => words(one).includes('weggooien'));

  test('says how many templates go with it, and asks for its files, which stay by themselves', async () => {
    const { panel, gone } = await removing(CAME);
    expect(button(panel, 'Verwijderen')).toBeUndefined();
    await press(panel, button(panel, 'Pakket verwijderen'));
    expect(text(panel)).toContain('Dit haalt het thema weg, met 2 sjablonen die nergens anders staan.');
    // the photo is on a dashboard as well
    expect(boxes(panel).map((one) => [words(one), isOn(one)])).toEqual([['Ook de 2 bestanden van dit pakket weggooien', false]]);
    await press(panel, button(panel, 'Annuleren'));
    await press(panel, button(panel, 'Pakket verwijderen'));
    button(panel, 'Ja, verwijderen').click();
    expect(gone).toEqual({ pack: [{ id: withFiles.id, files: [] }], look: [] });
    await settle(panel);
    expect(panel.shadowRoot!.querySelector('mh-share-panel')).toBeNull();
  });

  test('with the tick its files go as well: only what nothing else has', async () => {
    const { panel, gone } = await removing({ ...CAME, tiles: { [DIAL]: 1 } });
    await press(panel, button(panel, 'Pakket verwijderen'));
    // a tile has the other template, so that stays, with its icon
    expect(text(panel)).toContain('Dit haalt het thema weg, met 1 sjabloon dat nergens anders staat.');
    await press(panel, boxes(panel)[0]!);
    expect(boxes(panel).map((one) => [words(one), isOn(one)])).toEqual([['Ook het bestand van dit pakket weggooien', true]]);
    button(panel, 'Ja, verwijderen').click();
    expect(gone.pack).toEqual([{ id: withFiles.id, files: ['nachtletter'] }]);
  });

  test('has no tick for files where nobody knows who has them, or where they cannot be thrown away', async () => {
    const away = fakeFiles(FILES, CONTENTS);
    away.say({ mayChange: false });
    for (const given of [{ ...CAME, used: null }, { ...CAME, source: away }]) {
      const { panel } = await removing(given);
      await press(panel, button(panel, 'Pakket verwijderen'));
      expect(boxes(panel)).toEqual([]);
    }
    const { panel } = await removing({ ...CAME, came: { items: [], files: ['weg'] } });
    await press(panel, button(panel, 'Pakket verwijderen'));
    expect([text(panel).includes('Dit haalt het thema weg.'), boxes(panel)]).toEqual([true, []]);
  });

  test('any other theme, and an app that cannot do it, has the button of before', async () => {
    for (const given of [EVERYTHING, { ...CAME, packs: undefined }]) {
      const { panel, gone } = await removing({ ...given, used: null });
      expect(button(panel, 'Pakket verwijderen')).toBeUndefined();
      await press(panel, button(panel, 'Verwijderen'));
      expect(text(panel)).toContain('Thema verwijderen? Wie het gebruikt, krijgt weer het thema van het huis.');
      button(panel, 'Ja, verwijderen').click();
      expect(gone).toEqual({ pack: [], look: [{ id: withFiles.id }] });
    }
  });

  test('a device that may only use can share, and takes nothing away', async () => {
    const { panel } = await removing({ ...CAME, role: 'use' });
    expect([button(panel, 'Bewaren als bestand').disabled, text(panel).includes('erwijderen')]).toEqual([false, false]);
  });
});

test('what has the focus keeps it while the page changes under it', async () => {
  const panel = await share(EVERYTHING);
  const one = tick(panel, 'Maanring');
  one.focus();
  await press(panel, one);
  expect([deepActiveElement(), one.isConnected, isOn(one)]).toEqual([one, true, false]);
});
