// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../../src/files/limits';
import type { SeenFile, SeenTrash } from '../../../src/files/types';
import type { FoundUse } from '../../../src/files/uses';
import { createTranslate } from '../../../src/i18n';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import type { MhFilePage } from '../../../src/ui/panels/file-page';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import type { MhFilesList } from '../../../src/ui/panels/files-list';
import type { MhFilesPanel } from '../../../src/ui/panels/files-panel';
import '../../../src/ui/panels/files-panel';
import type { PanelLook } from '../../../src/ui/panels/theme-panel';
import type { MhTextField } from '../../../src/ui/parts/text-field';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { changing, fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';

// The window with the files of the house: what is in it, what is found, and what it says when it cannot do something.

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const KB = 1024;
const LAKE: Partial<SeenFile> = { name: 'avondmeer', id: '0a', aliases: ['meer-oud'], bytes: 400 * KB, small: 40 * KB };
const LIVING: Partial<SeenFile> = { name: 'woonkamer', id: '0b', bytes: 600 * KB, small: 60 * KB };
const RETRO: Partial<SeenFile> = { name: 'retro-letter', id: '0c', kind: 'font', bytes: 30 * KB };
const FAN: Partial<SeenFile> = { name: 'ventilator', id: '0d', kind: 'icon', bytes: 3 * KB };
const ALL = [LAKE, LIVING, RETRO, FAN];
const theme = (ref: string, name: string, id = `t-${name}`): FoundUse => ({ ref, use: { what: 'theme', id, name, how: ['files.how.css'] } });
const FOUND = [theme('asset:avondmeer', 'Avondmeer'), theme('asset:meer-oud', 'Retro'), theme('retro-letter', 'Retro')];

async function open(files: Partial<SeenFile>[], props: Partial<MhFilesPanel> = {}, trash: Partial<SeenTrash>[] = []) {
  const source = fakeFiles(files);
  if (trash.length > 0) source.put(files, trash);
  const panel = await mount<MhFilesPanel>('mh-files-panel', { request: { kind: null, start: 'list' }, files: filesContext(source), found: FOUND, ...props });
  const update = async (more: Partial<MhFilesPanel> = {}) => { Object.assign(panel, { files: filesContext(source), ...more }); await settled(panel); };
  await settled(panel);
  return { source, panel, update, closes: record<{ ref: string | null }>(panel, 'close') };
}
async function settled(panel: MhFilesPanel): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) {
    await settle(panel);
    for (const list of deepAll(panel, 'mh-files-list') as MhFilesList[]) await list.updateComplete;
    await Promise.resolve();
  }
}
const texts = (elements: HTMLElement[]): string[] => elements.map((element) => element.textContent!.replace(/\s+/g, ' ').trim());
const cards = (panel: MhFilesPanel): HTMLElement[] => deepAll(panel, '.card');
const labels = (panel: MhFilesPanel): string[] => cards(panel).map((card) => card.getAttribute('aria-label')!);
const names = (panel: MhFilesPanel): string[] => cards(panel).map((card) => card.querySelector('.name')!.textContent!);
const filters = (panel: MhFilesPanel): HTMLElement[] => deepAll(panel, '.filter');
const filter = async (panel: MhFilesPanel, label: string): Promise<void> => { filters(panel).find((one) => one.textContent!.includes(label))!.click(); await settled(panel); };
const button = (panel: MhFilesPanel, label: string): HTMLElement | undefined => deepAll(panel, 'mh-button').find((one) => (one.getAttribute('label') || one.textContent!.trim()) === label);
const says = (panel: MhFilesPanel): string => deepText(panel).replace(/\s+/g, ' ');

const warnings = (panel: MhFilesPanel): string[] => texts(deepAll(panel, '.warns'));
/** What the browser says of itself: whether it keeps what is there for good, and whether it is an iPhone or an iPad, on the home screen or not. */
function browser({ persisted = true as boolean | 'fails', apple = false, home = false }) {
  const storage = { persisted: vi.fn(async () => { if (persisted === 'fails') throw new TypeError('no'); return persisted; }) };
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as object, {}));
  for (const [name, value] of Object.entries({ storage, vendor: apple ? 'Apple Computer, Inc.' : 'Google Inc.', maxTouchPoints: apple ? 5 : 0, standalone: home || undefined })) Object.defineProperty(navigator, name, { value, configurable: true });
  return storage;
}

describe('whether a browser keeps them', () => {
  const KEEP = 'Deze browser kan ze weggooien als hij ruimte nodig heeft. Bewaar wat je wilt houden als bestand.';
  const APPLE = 'Safari kan ze wissen als je hier zeven dagen niet komt. Zet de pagina op het beginscherm, of bewaar ze als bestand.';
  async function own(files: Partial<SeenFile>[], props: Partial<MhFilesPanel> = {}) {
    const s = await open(files, props);
    s.source.say({ where: 'browser' });
    await s.update();
    return s;
  }

  test('is said from the first file on, when the browser will not promise it', async () => {
    const storage = browser({ persisted: false });
    const { source, panel, update } = await own([]);
    expect([warnings(panel), storage.persisted.mock.calls]).toEqual([[], []]);
    source.put([LAKE]);
    await update();
    expect([warnings(panel), says(panel).includes('alleen in deze browser')]).toEqual([[KEEP], true]);
  });

  test('is not said when it does, and it is asked again when something changed: the answer can come later than the file', async () => {
    const storage = browser({ persisted: false });
    const { panel, update } = await own([LAKE]);
    expect(warnings(panel)).toEqual([KEEP]);
    storage.persisted.mockResolvedValue(true);
    await update();
    expect(warnings(panel)).toEqual([]);
  });

  test.each([['answers with an error', { persisted: 'fails' as const }], ['is an iPhone with the page on the home screen, and keeps it', { apple: true, home: true }]])('nothing is said by a browser that %s', async (_what, of) => {
    browser(of);
    expect(warnings((await own([LAKE])).panel)).toEqual([]);
  });

  test('an iPhone or an iPad forgets sooner, unless the page is on the home screen', async () => {
    browser({ persisted: false, apple: true });
    expect(warnings((await own([LAKE])).panel)).toEqual([APPLE]);
    expect(warnings((await own([])).panel)).toEqual([]);
    browser({ persisted: false, apple: true, home: true });
    expect(warnings((await own([LAKE])).panel)).toEqual([KEEP]);
  });

  test('the files of the hub are never in danger, and where one is chosen nothing is said of it', async () => {
    const storage = browser({ persisted: false, apple: true });
    expect(warnings((await open(ALL)).panel)).toEqual([]);
    expect(storage.persisted).not.toHaveBeenCalled();
    expect(warnings((await own([LAKE], { request: { kind: 'photo', start: 'list' } })).panel)).toEqual([]);
  });
});

describe('own files of this browser from before it was paired', () => {
  const LEFT = 'In deze browser staan nog eigen bestanden van vóór het koppelen. Ontkoppel om ze te bewaren als bestand, en voeg ze thuis toe op de pagina van het appje.';

  test('are spoken of on the page that has those of the house, and looked for once each time the window opens', async () => {
    const leftHere = vi.fn(async () => true);
    const { source, panel, update } = await open(ALL, { leftHere });
    source.say({ where: 'door', mayChange: false });
    await update();
    expect([warnings(panel), leftHere.mock.calls.length]).toEqual([[LEFT], 1]);
    await update({ request: null });
    leftHere.mockResolvedValue(false);
    await update({ request: { kind: null, start: 'list' } });
    expect([warnings(panel), leftHere.mock.calls.length]).toEqual([[], 2]);
  });

  test('are not there on any other page, and an answer that comes after the window was closed says nothing in the next one', async () => {
    expect(warnings((await open(ALL)).panel)).toEqual([]);
    let answer: (left: boolean) => void = () => {};
    const leftHere = vi.fn(() => new Promise<boolean>((done) => { answer = done; }));
    const { panel, update } = await open(ALL, { leftHere });
    const first = answer;
    await update({ request: null });
    await update({ request: { kind: null, start: 'list' } });
    first(true);
    await update();
    expect(warnings(panel)).toEqual([]);
    answer(true);
    await update();
    expect(warnings(panel)).toEqual([LEFT]);
  });
});

describe('what is in it', () => {
  test('how much there is and how much of what, in words beside the colours', async () => {
    const { panel } = await open(ALL);
    expect(inside(panel, 'mh-sheet')).toMatchObject({ open: true, heading: 'Bestanden' });
    expect(says(panel)).toContain('Foto’s, letters en iconen van dit huis. Ze staan op de Homey en komen nooit van internet.');
    expect(texts(deepAll(panel, '.room'))[0]).toContain('Op de Homey 1,1 MB van 50 MB · 4 van 500');
    expect(texts(deepAll(panel, '.legend li'))).toEqual(['Foto’s 1,1 MB', 'Letters 30 kB', 'Iconen 3 kB']);
    const bar = deep(panel, '.bar');
    expect([bar.getAttribute('aria-hidden'), [...bar.children].map((part) => part.className)]).toEqual(['true', ['photo', 'font', 'icon']]);
    expect((bar.children[0] as HTMLElement).style.getPropertyValue('--_part')).toMatch(/^2\.1\d*%$/);
  });

  test('a library of this browser says so', async () => {
    const { source, panel, update } = await open(ALL);
    source.say({ where: 'browser' });
    await update();
    expect(says(panel)).toContain('Deze bestanden staan alleen in deze browser.');
    expect(texts(deepAll(panel, '.room'))[0]).toContain('In deze browser');
  });

  test('in the example house it says that nothing stays, and nothing about keeping it', async () => {
    browser({ persisted: false, apple: true });
    const source = fakeFiles(ALL);
    source.say({ where: 'browser' });
    const { panel } = await open([], { files: filesContext(Object.assign(source, { demo: true as const })), leftHere: async () => true });
    expect(says(panel)).toContain('Om te proberen: wat je hier toevoegt, is weg als je het voorbeeldhuis verlaat.');
    expect([says(panel).includes('alleen in deze browser'), warnings(panel)]).toEqual([false, []]);
  });

  test('every file is one button that says it all: its name, what it is and where it is used', async () => {
    const { panel } = await open(ALL);
    expect(labels(panel)).toEqual(['avondmeer, foto, in thema Avondmeer, en nog 1', 'woonkamer, foto, niet in gebruik', 'retro-letter, letter, in thema Retro', 'ventilator, icoon, niet in gebruik']);
    expect(cards(panel).map((card) => [card.localName, card.closest('li') !== null])).toEqual(Array.from({ length: 4 }, () => ['button', true]));
    expect(texts(cards(panel))[0]).toBe('Foto avondmeer In thema Avondmeer, en nog 1');
    expect(cards(panel).flatMap((card) => [...card.children].filter((child) => child.localName === 'mh-file-thumb'))).toHaveLength(4);
  });

  test('in English', async () => {
    const { panel } = await open([LAKE, FAN], { t: createTranslate('en') });
    expect(labels(panel)).toEqual(['avondmeer, photo, in theme Avondmeer, and 1 more', 'ventilator, icon, not in use']);
  });

  test('a widget is named by its own name, and a theme without one is still something', async () => {
    const { panel } = await open([LAKE, LIVING], { found: [{ ref: 'asset:avondmeer', use: { what: 'widget', id: 't-1', name: 'Kamerkaart', how: ['files.how.widget'] } }, theme('woonkamer', '')] });
    expect(labels(panel)).toEqual(['avondmeer, foto, Kamerkaart', 'woonkamer, foto, naamloos thema']);
  });

  test('a place on a dashboard is named by itself', async () => {
    const [place, tile] = [{ what: 'album', id: 'a-1', name: 'album Zomer', how: [] }, { what: 'tile', id: 't-1', name: 'Eettafel op Woonkamer', how: [] }] satisfies [FoundUse['use'], FoundUse['use']];
    const { panel } = await open([LAKE, LIVING], { found: [{ ref: 'asset:avondmeer', use: place }, { ref: 'asset:woonkamer', use: tile }] });
    expect(labels(panel)).toEqual(['avondmeer, foto, album Zomer', 'woonkamer, foto, Eettafel op Woonkamer']);
    expect(texts(cards(panel))).toEqual(['Foto avondmeer Album Zomer', 'Foto woonkamer Eettafel op Woonkamer']);
  });

  test('what came last is first', async () => {
    const { panel } = await open([LAKE, { ...LIVING, added: '2026-02-01T00:00:00.000Z' }, { ...FAN, added: '2026-01-15T00:00:00.000Z' }]);
    expect(names(panel)).toEqual(['woonkamer', 'ventilator', 'avondmeer']);
  });

  test('of very many files the first are there at once, and all of them soon after', async () => {
    const { panel } = await open(Array.from({ length: 100 }, (_, number) => ({ name: `foto-${number}` })));
    expect(cards(panel).length).toBeLessThan(100);
    expect(cards(panel).length).toBeGreaterThanOrEqual(30);
    await vi.waitFor(() => { expect(names(panel)).toHaveLength(100); });
    expect(new Set(names(panel)).size).toBe(100);
  });

  test('a file that comes in or goes is there or gone at once', async () => {
    const { source, panel, update } = await open([LAKE]);
    source.put([LAKE, LIVING]);
    await update();
    expect(names(panel)).toEqual(['avondmeer', 'woonkamer']);
    source.put([LIVING]);
    await update();
    expect(names(panel)).toEqual(['woonkamer']);
  });
});

describe('what is found', () => {
  test('a filter says how many it has and whether it is on, and shows only those', async () => {
    const { panel } = await open(ALL, {}, [{ name: 'strand', id: '0e' }]);
    const group = deep(panel, '.filters');
    expect([group.getAttribute('role'), group.getAttribute('aria-label')]).toEqual(['group', 'Wat je ziet']);
    expect(texts(filters(panel))).toEqual(['Alles · 4', 'Foto’s · 2', 'Letters · 1', 'Iconen · 1', 'Niet in gebruik · 2', 'Net weggegooid · 1']);
    const on = () => filters(panel).map((one) => one.getAttribute('aria-pressed'));
    expect(on()).toEqual(['true', 'false', 'false', 'false', 'false', 'false']);
    const shown: string[][] = [];
    for (const label of ['Foto’s', 'Letters', 'Iconen', 'Niet in gebruik', 'Net weggegooid', 'Alles']) {
      await filter(panel, label);
      shown.push(names(panel));
    }
    expect(shown).toEqual([['avondmeer', 'woonkamer'], ['retro-letter'], ['ventilator'], ['woonkamer', 'ventilator'], ['strand'], ['avondmeer', 'woonkamer', 'retro-letter', 'ventilator']]);
    await filter(panel, 'Letters');
    expect(on()).toEqual(['false', 'false', 'true', 'false', 'false', 'false']);
  });

  test('what was thrown away says how long it stays', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-05T12:00:00Z') });
    const gone = (day: number) => `2026-01-0${day}T11:00:00.000Z`;
    const { panel } = await open([LAKE], {}, [{ name: 'strand', gone: gone(5) }, { name: 'bos', gone: '2025-12-30T11:00:00.000Z' }, { name: 'zee', gone: gone(4) }]);
    await filter(panel, 'Net weggegooid');
    expect(labels(panel)).toEqual(['strand, foto, nog 7 dagen', 'zee, foto, nog 6 dagen', 'bos, foto, nog 1 dag']);
  });

  test('what was thrown away just now by a clock that is a little ahead does not stay longer than anything else', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-05T12:00:00Z') });
    const { panel } = await open([LAKE], {}, [{ name: 'strand', gone: '2026-01-05T12:00:02.000Z' }]);
    await filter(panel, 'Net weggegooid');
    expect(labels(panel)).toEqual(['strand, foto, nog 7 dagen']);
  });

  test('searching by its name and by one of before, whatever is typed between the words', async () => {
    const { panel } = await open(ALL);
    const search = button(panel, 'Zoek een bestand') as HTMLElement & { expanded: string };
    expect([deepAll(panel, 'mh-text-field').length, search.expanded]).toEqual([0, 'false']);
    search.click();
    await settled(panel);
    const field = deep(panel, 'mh-text-field') as MhTextField;
    expect([field.label, search.expanded, field.shadowRoot!.activeElement?.localName]).toEqual(['Zoek een bestand', 'true', 'input']);
    const type = async (value: string) => { field.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await settled(panel); };
    const found: string[][] = [];
    for (const words of ['Avond', 'meer oud', ' RETRO letter ', 'véntilator', '!', 'zzz', '']) { await type(words); found.push(names(panel)); }
    expect(found).toEqual([['avondmeer'], ['avondmeer'], ['retro-letter'], ['ventilator'], [], [], ['avondmeer', 'woonkamer', 'retro-letter', 'ventilator']]);
    await type('zzz');
    expect(deep(panel, '[role="status"]').textContent!.trim()).toBe('Geen bestand gevonden.');
    // away again: nothing stays hidden by words that nobody sees any more
    search.click();
    await settled(panel);
    expect([deepAll(panel, 'mh-text-field').length, names(panel).length]).toEqual([0, 4]);
  });

  test('a filter with nothing in it says so', async () => {
    const { panel } = await open([LAKE]);
    await filter(panel, 'Letters');
    expect(says(panel)).toContain('Geen bestand gevonden.');
    await filter(panel, 'Net weggegooid');
    expect(says(panel)).toContain('Er is niets weggegooid.');
  });
});

describe('when there is nothing to see', () => {
  test('nobody added anything yet: only what to do', async () => {
    const { panel } = await open([]);
    expect(says(panel)).toContain('Nog geen bestanden. Voeg een foto, letter of icoon toe.');
    expect([filters(panel).length, deepAll(panel, '.room').length, button(panel, 'Zoek een bestand')]).toEqual([0, 0, undefined]);
    expect(button(panel, 'Toevoegen')).toBeDefined();
  });

  test('everything was thrown away: that is still to be found', async () => {
    const { panel } = await open([], {}, [LAKE]);
    expect(says(panel)).toContain('Geen bestand gevonden.');
    await filter(panel, 'Net weggegooid');
    expect(names(panel)).toEqual(['avondmeer']);
  });

  test('the list is not here yet, the app on the Homey does not know files, or there can be none here', async () => {
    for (const [why, words] of [['wait', 'Bestanden laden'], ['update', 'Werk het appje op je Homey bij om eigen foto’s en letters te zien.'], ['none', 'Hier zijn geen bestanden te bewaren.']] as const) {
      const { source, panel, update } = await open([]);
      source.say({ why });
      await update();
      expect(says(panel)).toContain(words);
      expect(says(panel)).not.toContain('Nog geen bestanden');
      expect([filters(panel).length, button(panel, 'Toevoegen')]).toEqual([0, undefined]);
      // as soon as it is here
      source.say({ why: null });
      await update();
      expect(says(panel)).not.toContain(words);
    }
  });
});

describe('when something cannot be done', () => {
  test('away from home everything can be looked at, and it says where adding is done', async () => {
    const { source, panel, update } = await open(ALL);
    source.say({ where: 'door', mayChange: false });
    await update();
    expect(names(panel)).toHaveLength(4);
    expect(says(panel)).toContain('Onderweg kun je bestanden alleen bekijken. Toevoegen en weggooien kan thuis.');
    expect([button(panel, 'Toevoegen'), button(panel, 'Opruimen')]).toEqual([undefined, undefined]);
    expect(texts(filters(panel)).some((text) => text.startsWith('Net weggegooid'))).toBe(false);
    source.put([]);
    await update();
    expect(says(panel)).not.toContain('Voeg een foto');
  });

  test('a device at home that only uses the dashboard is told so', async () => {
    const { source, panel, update } = await open(ALL);
    source.say({ mayChange: false });
    await update();
    expect(says(panel)).toContain('Dit apparaat mag alleen kijken. Toevoegen en weggooien kan op een apparaat dat mag bewerken.');
  });

  test('full, or nearly: how much is left, with tidying up above everything else', async () => {
    const most = FILE_LIMITS.bytes;
    const { source, panel, update } = await open([{ ...LAKE, bytes: most - 1300 * KB, small: 0 }, FAN]);
    const order = () => deepAll(panel, '.tidy, .filters').map((one) => one.className);
    expect(order()).toEqual(['filters', 'row tidy']);
    source.put([{ ...LAKE, bytes: most, small: 0 }, FAN]);
    await update();
    expect(order()).toEqual(['row tidy', 'filters']);
    expect(texts(deepAll(panel, '.tidy'))[0]).toContain('Opruimen Nog 0 kB vrij');
    source.put(Array.from({ length: FILE_LIMITS.files }, (_, number) => ({ name: `foto-${number}`, bytes: 1000, small: 0 })));
    await update();
    expect(texts(deepAll(panel, '.tidy'))[0]).toContain('Er staan al 500 bestanden; meer past niet. Ruim eerst op.');
  });

  test('what nothing uses can be tidied up, and says how much that is; nothing of it when all is in use', async () => {
    const { panel } = await open(ALL);
    expect(texts(deepAll(panel, '.tidy'))[0]).toContain('Niet in gebruik: 2 · 663 kB. Niets gaat vanzelf weg.');
    button(panel, 'Opruimen')!.click();
    await settled(panel);
    expect(names(panel)).toEqual(['woonkamer', 'ventilator']);
    const used = await open([LAKE]);
    expect(deepAll(used.panel, '.tidy')).toEqual([]);
  });

  test('files that can no longer be read, and one whose contents are gone, each say what to do', async () => {
    const { panel } = await open([{ ...LAKE, lost: 'key' }, { ...LIVING, lost: 'missing' }, FAN]);
    const key = 'Deze bestanden zijn niet meer te lezen. Zet ze terug uit een bestand (Bewaar als bestand) of voeg ze opnieuw toe.';
    const missing = 'De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.';
    expect(labels(panel)).toEqual([`avondmeer, foto, in thema Avondmeer, en nog 1, ${key}`, `woonkamer, foto, niet in gebruik, ${missing}`, 'ventilator, icoon, niet in gebruik']);
    expect(texts(deepAll(panel, 'mh-note'))).toEqual([key]);
    expect(texts(cards(panel))[1]).toBe(`Foto woonkamer ${missing}`);
  });

  test('in the safe look there are no examples, also not of what was thrown away, and everything else is there', async () => {
    const { source, panel } = await open([LAKE, FAN], { safe: true }, [LIVING]);
    const off = () => deepAll(panel, 'mh-file-thumb').map((thumb) => (thumb as HTMLElement & { off: boolean }).off);
    expect(off()).toEqual([true, true]);
    await filter(panel, 'Net weggegooid');
    expect([names(panel), off()]).toEqual([['woonkamer'], [true]]);
    for (const asked of [source.address, source.bytes, source.light]) expect(asked).not.toHaveBeenCalled();
  });
});

describe('the window itself', () => {
  test('closed there is nothing in it, and nothing is asked for', async () => {
    const { source, panel, update } = await open(ALL, { request: null });
    expect([inside<HTMLElement & { open: boolean }>(panel, 'mh-sheet').open, deepAll(panel, 'mh-files-list')]).toEqual([false, []]);
    for (const asked of [source.address, source.bytes, source.light]) expect(asked).not.toHaveBeenCalled();
    await update({ request: { kind: null, start: 'list' } });
    expect(names(panel)).toHaveLength(4);
  });

  test('closing it, and going back where it lies over another window, tells that nothing was chosen', async () => {
    const { panel, closes, update } = await open(ALL);
    const sheet = inside<HTMLElement & { back: boolean }>(panel, 'mh-sheet');
    expect(sheet.back).toBe(false);
    key(deep(panel, '[role="dialog"]'), 'Escape');
    expect(closes).toEqual([{ ref: null }]);
    await update({ under: true });
    expect(sheet.back).toBe(true);
    button(panel, 'Terug')!.click();
    expect(closes).toEqual([{ ref: null }, { ref: null }]);
  });

  test('a tap on a file shows it large, and back goes to the list as it was', async () => {
    const { panel, closes } = await open(ALL);
    await filter(panel, 'Letters');
    cards(panel)[0]!.click();
    await settled(panel);
    const sheet = inside<HTMLElement & { heading: string; back: boolean }>(panel, 'mh-sheet');
    expect([sheet.heading, sheet.back, says(panel).includes('Letter · 30 kB')]).toEqual(['retro-letter', true, true]);
    button(panel, 'Terug')!.click();
    await settled(panel);
    expect([sheet.heading, names(panel), closes]).toEqual(['Bestanden', ['retro-letter'], []]);
    // and whoever goes on with the keyboard is where they were
    expect(deep(panel, 'mh-files-list').shadowRoot!.activeElement).toBe(cards(panel)[0]);
  });

  test('it can begin with the photos alone, or with what can go', async () => {
    expect(names((await open(ALL, { request: { kind: null, start: 'photo' } })).panel)).toEqual(['avondmeer', 'woonkamer']);
    expect(names((await open(ALL, { request: { kind: null, start: 'tidy' } })).panel)).toEqual(['woonkamer', 'ventilator']);
  });

  test('on a phone adding is a round button of its own, with its name; elsewhere it stands in the head', async () => {
    const { panel, update } = await open(ALL);
    expect(button(panel, 'Toevoegen')!.getAttribute('slot')).toBe('action');
    expect(deepAll(panel, '.add')).toEqual([]);
    await update({ phone: true });
    expect(button(panel, 'Toevoegen')).toBeUndefined();
    expect(deep(panel, 'button.add').getAttribute('aria-label')).toBe('Toevoegen');
  });
});

describe('a theme out of a photo', () => {
  const look: PanelLook = { role: 'edit', device: { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false }, house: null, themes: BUILT_IN };
  const show = async (panel: MhFilesPanel, name: string) => { cards(panel).find((card) => card.querySelector('.name')!.textContent === name)!.click(); await settled(panel); };
  const colours = (panel: MhFilesPanel) => deepAll(panel, 'mh-file-colours')[0];

  test('is on the page of a photo, for who may choose a theme', async () => {
    const { panel } = await open(ALL, { look, mode: 'dark' });
    await show(panel, 'avondmeer');
    expect(colours(panel)).toMatchObject({ mode: 'dark', look, file: { name: 'avondmeer' } });
    for (const [what, name, props] of [
      ['a font', 'retro-letter', {}], ['an icon', 'ventilator', {}], ['a phone that may only use', 'avondmeer', { look: { ...look, role: 'use' } }], ['no themes known', 'avondmeer', { look: undefined }],
      ['over a theme that is half made', 'avondmeer', { half: true }], ['the safe look', 'avondmeer', { safe: true }],
    ] as [string, string, Partial<MhFilesPanel>][]) {
      document.body.replaceChildren();
      const other = await open(ALL, { look, ...props });
      await show(other.panel, name);
      expect([deepAll(other.panel, 'mh-file-page').length, colours(other.panel)], what).toEqual([1, undefined]);
    }
  });

  test('is not there for a photo that was thrown away, or of which the contents are lost', async () => {
    const lost = await open([{ ...LAKE, lost: 'missing' }], { look });
    await show(lost.panel, 'avondmeer');
    expect(colours(lost.panel)).toBeUndefined();
    document.body.replaceChildren();
    const gone = await open(ALL, { look }, [{ ...LIVING, key: 'k' }]);
    await filter(gone.panel, 'Net weggegooid');
    await show(gone.panel, 'woonkamer');
    expect([deepAll(gone.panel, 'mh-file-page').length, colours(gone.panel)]).toEqual([1, undefined]);
  });

  test('who came for a colour out of a photo sees that part of the page at once', async () => {
    const seen: string[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function into(this: Element) { seen.push(this.localName); });
    for (const start of ['list', 'photo'] as const) {
      const { panel } = await open(ALL, { look, request: { kind: null, start } });
      await show(panel, 'avondmeer');
      expect([start, seen]).toEqual([start, start === 'photo' ? ['mh-file-colours'] : []]);
      document.body.replaceChildren();
    }
    vi.restoreAllMocks();
  });

  test('what is tried out ends when somebody leaves the page, once', async () => {
    const { panel, update } = await open(ALL, { look });
    const previews = record<{ file: ThemeFile | null }>(panel, 'look-preview');
    await show(panel, 'avondmeer');
    button(panel, 'Terug')!.click();
    await settled(panel);
    expect(previews).toEqual([]);
    await show(panel, 'avondmeer');
    colours(panel)!.dispatchEvent(new CustomEvent('look-preview', { detail: { file: BUILT_IN[0], cssFrom: 'house' }, bubbles: true, composed: true }));
    await settled(panel);
    expect(panel.hasAttribute('trying')).toBe(true);
    // anything else that changes is no reason
    await update();
    expect(previews).toHaveLength(1);
    button(panel, 'Terug')!.click();
    await settled(panel);
    expect([previews, panel.hasAttribute('trying')]).toEqual([[{ file: BUILT_IN[0], cssFrom: 'house' }, { file: null }], false]);
  });
});

describe('the page of one file, and tidying up', () => {
  /** A library in which something really changes, and that is drawn again each time. */
  async function lively(files: Partial<SeenFile>[] = ALL, props: Partial<MhFilesPanel> = {}, trash: Partial<SeenTrash>[] = [], later = (tell: () => void) => tell()) {
    const s = await open(files, { found: [], ...props }, trash);
    changing(s.source);
    s.source.onChange(() => later(() => { s.panel.files = filesContext(s.source); }));
    const press = async (label: string) => { button(s.panel, label)!.click(); await settled(s.panel); };
    const tap = async (name: string) => { cards(s.panel).find((card) => card.querySelector('.name')!.textContent === name)!.click(); await settled(s.panel); };
    const sheet = inside<HTMLElement & { heading: string; back: boolean }>(s.panel, 'mh-sheet');
    return { ...s, press, tap, sheet, focused: () => deep(s.panel, 'mh-files-list').shadowRoot!.activeElement, told: () => deep(s.panel, '.told').textContent!.replace(/\s+/g, ' ').trim() };
  }
  const throwAway = async (s: Awaited<ReturnType<typeof lively>>, name: string) => {
    await s.tap(name);
    button(s.panel, 'Weggooien')!.click();
    await settled(s.panel);
    deepAll(s.panel, '.question mh-button')[0]!.click();
    await settled(s.panel);
  };

  test('after throwing one away the next has the focus, and it can be put back in one tap', async () => {
    const s = await lively();
    await throwAway(s, 'woonkamer');
    expect([names(s.panel), s.sheet.heading, s.told()]).toEqual([['avondmeer', 'retro-letter', 'ventilator'], 'Bestanden', 'woonkamer weggegooid Terugzetten']);
    expect(s.focused()).toBe(cards(s.panel)[1]);
    deepAll(s.panel, '.told mh-button')[0]!.click();
    await settled(s.panel);
    expect([names(s.panel).includes('woonkamer'), s.told()]).toEqual([true, 'Teruggezet als woonkamer']);
    expect((s.focused() as HTMLElement).querySelector('.name')!.textContent).toBe('woonkamer');
  });

  test('of the last one the one before it has the focus, and of the only one the window', async () => {
    const s = await lively([LAKE, LIVING]);
    await throwAway(s, 'woonkamer');
    expect(s.focused()).toBe(cards(s.panel)[0]);
    await throwAway(s, 'avondmeer');
    expect([names(s.panel), deep(s.panel, 'mh-sheet').shadowRoot!.activeElement]).toEqual([[], deep(s.panel, '[role="dialog"]')]);
  });

  test('what was done is no longer said once somebody goes on', async () => {
    const s = await lively();
    await throwAway(s, 'woonkamer');
    await s.tap('avondmeer');
    expect(s.told()).toBe('');
  });

  test('putting back that does not work says why', async () => {
    const s = await lively();
    await throwAway(s, 'woonkamer');
    s.source.change.mockResolvedValue({ no: 'unreachable' });
    deepAll(s.panel, '.told mh-button')[0]!.click();
    await settled(s.panel);
    expect(s.told()).toBe('De Homey antwoordt niet; er is niets bewaard.');
  });

  test('back with the focus on it as well when the page around the window draws a moment later', async () => {
    const s = await lively(ALL, {}, [], (tell) => { setTimeout(tell, 0); });
    await throwAway(s, 'woonkamer');
    await s.press('Terugzetten');
    expect((s.focused() as HTMLElement | null)?.querySelector('.name')!.textContent).toBe('woonkamer');
  });

  test('among what was thrown away the focus stays there as well, also with two of one name', async () => {
    const s = await lively([LAKE], {}, [{ name: 'strand', key: 'k1', gone: '2026-01-03T00:00:00.000Z' }, { name: 'strand', key: 'k2', id: '0f', gone: '2026-01-02T00:00:00.000Z' }, { name: 'zee', key: 'k3', gone: '2026-01-01T00:00:00.000Z' }]);
    await filter(s.panel, 'Net weggegooid');
    cards(s.panel)[1]!.click();
    await settled(s.panel);
    await s.press('Terug');
    expect(s.focused()).toBe(cards(s.panel)[1]);
    cards(s.panel)[1]!.click();
    await settled(s.panel);
    await s.press('Terugzetten');
    expect([names(s.panel), s.told(), s.source.view().files.map(({ name }) => name)]).toEqual([['strand', 'zee'], 'Teruggezet als strand', ['avondmeer', 'strand']]);
    expect(s.focused()).toBe(cards(s.panel)[1]);
  });

  test('a file that gets another name, also somewhere else, keeps its page', async () => {
    const s = await lively();
    await s.tap('avondmeer');
    await s.source.change([{ do: 'rename', name: 'avondmeer', to: 'meer-nu' }]);
    await settled(s.panel);
    expect(s.sheet.heading).toBe('meer-nu');
    await s.press('Terug');
    expect((s.focused() as HTMLElement).querySelector('.name')!.textContent).toBe('meer-nu');
  });

  test('one that is thrown away somewhere else has no page any more', async () => {
    const s = await lively();
    await s.tap('avondmeer');
    await s.source.change([{ do: 'remove', name: 'avondmeer' }]);
    await settled(s.panel);
    expect([s.sheet.heading, deepAll(s.panel, 'mh-file-page')]).toEqual(['Bestanden', []]);
  });

  test('tidying up is a page of its own, and going back shows what nothing uses', async () => {
    const s = await lively(ALL, { found: FOUND });
    await s.press('Opruimen');
    expect([s.sheet.heading, s.sheet.back, deepAll(s.panel, 'mh-files-tidy').length, button(s.panel, 'Toevoegen')]).toEqual(['Opruimen', true, 1, undefined]);
    await s.press('Terug');
    expect([s.sheet.heading, names(s.panel)]).toEqual(['Bestanden', ['woonkamer', 'ventilator']]);
  });

  test('names of before that nothing has any more can go also when every file is in use, and all files are still in the list', async () => {
    const s = await lively([LAKE, RETRO], { found: [theme('asset:avondmeer', 'Avondmeer'), theme('retro-letter', 'Retro')] });
    expect(texts(deepAll(s.panel, '.tidy'))).toEqual([expect.stringContaining('Opruimen Oude namen die niets meer noemt: meer-oud')]);
    await s.tap('avondmeer');
    deep(s.panel, 'mh-file-page').dispatchEvent(new CustomEvent('tidy'));
    await settled(s.panel);
    expect(texts(deepAll(s.panel, '[role="checkbox"]'))).toEqual(['Oude namen die niets meer noemt: meer-oud']);
    await s.press('Terug');
    expect(names(s.panel)).toEqual(['avondmeer', 'retro-letter']);
    await s.press('Opruimen');
    deepAll(s.panel, '[role="checkbox"]')[0]!.click();
    await settled(s.panel);
    await s.press('Weggooien wat is aangevinkt');
    expect([names(s.panel), s.told(), deepAll(s.panel, '.tidy')]).toEqual([['avondmeer', 'retro-letter'], 'meer-oud weggegooid', []]);
  });

  test('what was tidied up is told in the list, with a way back', async () => {
    const s = await lively(ALL, { found: FOUND, request: { kind: null, start: 'tidy' } });
    expect(s.sheet.heading).toBe('Opruimen');
    for (const box of deepAll(deep(s.panel, 'mh-files-tidy'), '[role="checkbox"]')) box.click();
    await settled(s.panel);
    await s.press('Weggooien wat is aangevinkt');
    expect([s.sheet.heading, s.told()]).toEqual(['Bestanden', 'woonkamer, ventilator weggegooid Terugzetten']);
    deepAll(s.panel, '.told mh-button')[0]!.click();
    await settled(s.panel);
    expect(s.told()).toBe('Teruggezet als woonkamer, ventilator');
  });

  test('of many that come back only the first are named, as of many old names in the list', async () => {
    const s = await lively(Array.from({ length: 6 }, (_, number) => ({ name: `foto-${number}`, aliases: [`oud-${number}`] })), { request: { kind: null, start: 'tidy' } });
    for (const box of deepAll(s.panel, '[role="checkbox"]')) box.click();
    await settled(s.panel);
    await s.press('Weggooien wat is aangevinkt');
    deepAll(s.panel, '.told mh-button')[0]!.click();
    await settled(s.panel);
    expect(s.told()).toBe('Teruggezet als foto-0, foto-1, en nog 4');
    s.panel.found = Array.from({ length: 6 }, (_, number) => theme(`foto-${number}`, 'Retro'));
    await settled(s.panel);
    expect(texts(deepAll(s.panel, '.tidy'))[0]).toContain('Oude namen die niets meer noemt: oud-0, oud-1, en nog 4');
  });

  test('where nothing may be changed, or nobody knows what is used, there is only the list', async () => {
    const source = fakeFiles(ALL);
    source.say({ where: 'door', mayChange: false });
    const { panel } = await open(ALL, { files: filesContext(source), request: { kind: null, start: 'tidy' } });
    expect([inside<HTMLElement & { heading: string }>(panel, 'mh-sheet').heading, deepAll(panel, 'mh-files-tidy')]).toEqual(['Bestanden', []]);
  });

  test('contents that are being replaced count as adding, for whoever waits until that is done', async () => {
    const s = await lively();
    await s.tap('avondmeer');
    expect(s.panel.busy).toBe(false);
    vi.spyOn(deep(deep(s.panel, 'mh-file-page'), 'mh-files-adding') as HTMLElement & { busy: boolean }, 'busy', 'get').mockReturnValue(true);
    expect(s.panel.busy).toBe(true);
  });
});

describe('choosing one', () => {
  test.each([['photo', 'Kies een foto', ['avondmeer', 'woonkamer']], ['font', 'Kies een letter', ['retro-letter']], ['icon', 'Kies een icoon', ['ventilator']], ['picture', 'Kies een plaatje', ['avondmeer', 'woonkamer', 'ventilator']]] as const)('of %s there is only that', async (kind, heading, there) => {
    const { panel, closes } = await open(ALL, { request: { kind, start: 'list' } }, [{ name: 'strand' }]);
    expect(inside(panel, 'mh-sheet')).toMatchObject({ heading });
    expect(names(panel)).toEqual(there);
    expect(texts(filters(panel))).toEqual(kind === 'picture' ? ['Alles · 3', 'Foto’s · 2', 'Iconen · 1'] : []);
    expect([deepAll(panel, '.room').length, deepAll(panel, '.tidy').length, deepAll(panel, 'mh-text-field').length]).toEqual([0, 0, 1]);
    cards(panel)[0]!.click();
    expect(closes).toEqual([{ ref: `asset:${there[0]}` }]);
  });

  test.each(['photo', 'picture'] as const)('tidying up for room leaves everything there is to choose from: %s', async (kind) => {
    const { source, panel } = await open([LAKE, LIVING], { request: { kind, start: 'list' } });
    changing(source);
    source.onChange(() => { panel.files = filesContext(source); });
    const tidy = async () => { deep(panel, 'mh-files-adding').dispatchEvent(new CustomEvent('tidy')); await settled(panel); };
    const on = () => texts(filters(panel).filter((one) => one.getAttribute('aria-pressed') === 'true'));
    await tidy();
    expect(deepAll(panel, 'mh-files-tidy')).toHaveLength(1);
    button(panel, 'Terug')!.click();
    await settled(panel);
    expect([names(panel), on()]).toEqual([['avondmeer', 'woonkamer'], kind === 'picture' ? ['Alles · 2'] : []]);
    await tidy();
    deepAll(deep(panel, 'mh-files-tidy'), '[role="checkbox"]')[0]!.click();
    await settled(panel);
    button(panel, 'Weggooien wat is aangevinkt')!.click();
    await settled(panel);
    expect(names(panel)).toEqual(['avondmeer']);
  });

  test('one that is added for it is chosen, but not before somebody could read that its name was in use already', async () => {
    const { panel, closes } = await open([LAKE], { request: { kind: 'photo', start: 'list' } });
    const adding = deep(panel, 'mh-files-adding') as MhFilesAdding;
    expect(adding.found).toBe(FOUND);
    const came = (more: object): void => { adding.dispatchEvent(new CustomEvent('files-added', { detail: { refs: ['asset:strand'], asked: 1, failed: 0, no: null, ...more } })); };
    came({ used: true });
    expect(closes).toEqual([]);
    came({});
    expect(closes).toEqual([{ ref: 'asset:strand' }]);
  });

  test('the page of one file knows what is in use as well', async () => {
    const { panel } = await open([LAKE]);
    cards(panel)[0]!.click();
    await settled(panel);
    expect((deep(panel, 'mh-file-page') as MhFilePage).found).toBe(FOUND);
  });

  test('it gets the templates of the house, that can name it as well, also when they change', async () => {
    const [before, after] = [fakeTemplates([{}]).list().items, fakeTemplates([{}, {}]).list().items];
    const { panel, update } = await open(ALL, { templates: before });
    cards(panel)[0]!.click();
    await settled(panel);
    const page = (): MhFilePage => deep(panel, 'mh-file-page') as MhFilePage;
    expect(page().templates).toBe(before);
    await update({ templates: after });
    expect(page().templates).toBe(after);
  });

  test('what cannot be shown cannot be chosen, and says why', async () => {
    const { panel, closes } = await open([{ ...LAKE, lost: 'missing' }], { request: { kind: 'photo', start: 'list' } });
    expect(cards(panel)[0]!.getAttribute('aria-disabled')).toBe('true');
    cards(panel)[0]!.click();
    expect(closes).toEqual([]);
  });
});

test('for what lies under a floor plan it says so, and what that can be when there is nothing yet', async () => {
  for (const [lang, title, none] of [['nl', 'Kies een ondergrond', 'Nog geen bestanden. Voeg een foto of tekening toe.'], ['en', 'Choose an underlay', 'No files yet. Add a photo or drawing.']] as const) {
    for (const kind of ['photo', 'icon', 'picture'] as const) {
      const { panel } = await open([], { t: createTranslate(lang), request: { kind, start: 'list', use: 'ground' } });
      expect(deepAll(panel, 'mh-sheet')[0]!.getAttribute('heading')).toBe(title);
      expect(says(panel)).toContain(none);
      panel.remove();
    }
  }
});
