// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/all-values';
import '../../../src/ui/panels/theme-panel';
import type { MhAllValues, ValuesSave } from '../../../src/ui/panels/all-values';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import type { MhThemePanel, PanelLook } from '../../../src/ui/panels/theme-panel';
import type { MhFileThumb } from '../../../src/ui/parts/file-thumb';
import type { MhVeilSlider } from '../../../src/ui/parts/veil-slider';
import { createNoFiles } from '../../../src/files/source';
import { KIND_STATES, PART_NAMES, PART_NAMES_1 } from '../../../src/theme/css/parts';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { CATALOGUE, GROUPS } from '../../../src/theme/values/catalogue';
import { t, type MessageKey } from '../../../src/i18n';
import { fakeFiles, filesContext } from '../../helpers/files';
import { renderedText } from '../../helpers/deep';
import { atPlaces, type Drawn } from '../../helpers/at-places';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { inside, key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const glas = BUILT_IN.find((file) => file.id === 'glas')!;
const editor = (more: Record<string, unknown> = {}) => mount<MhAllValues>('mh-all-values', { file: glas, seed: '#3b6939', mode: 'light', ...more });
const all = (root: Element, selector: string) => [...root.shadowRoot!.querySelectorAll(selector)] as HTMLElement[];
const byText = (root: Element, selector: string, text: string) => all(root, selector).find((element) => element.textContent!.trim().startsWith(text))!;
const change = (element: Element, detail: unknown) => element.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));
const input = (element: Element, value: string) => element.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true }));
const rowOf = (panel: MhAllValues, words: string) => all(panel, 'li.row').find((row) => row.querySelector('.label span')!.textContent === words)!;
const fieldIn = (row: HTMLElement) => row.querySelector('mh-text-field')!;
const withCss = (text: string, version = 1): ThemeFile => ({ ...glas, format: 2, css: { version, text } });

test('it opens on the colours of the theme, with words and the technical name', async () => {
  const panel = await editor();
  expect(byText(panel, '.group', 'Kleur').getAttribute('aria-pressed')).toBe('true');
  const row = rowOf(panel, 'Kleur: primair');
  expect(row.querySelector('code')!.textContent).toBe('c-primary');
  expect(all(panel, 'li.row').every((item) => item.querySelector('code'))).toBe(true);
});

test('the letter of the text is a choice of the letters there are, also while a letter of the house is chosen', async () => {
  const panel = await editor({ file: { ...glas, format: 2, values: { both: { 'font-family': 'asset:retro-letter' } } } });
  byText(panel, '.group', 'Letter').click();
  await settle(panel);
  const options = () => [...rowOf(panel, 'Letter: lettertype').querySelectorAll<HTMLElement>('.option')];
  expect([options().map((option) => option.textContent), rowOf(panel, 'Letter: lettertype').querySelector('mh-text-field')]).toEqual([['Google Sans Flex Variable', 'system-ui', 'Georgia'], null]);
  expect(options().filter((option) => option.getAttribute('aria-pressed') === 'true')).toEqual([]);
  options()[2]!.click();
  await settle(panel);
  expect(options().map((option) => option.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
});

test('a letter is said by its name, whichever it is; that of headings can be the same as that of the text', async () => {
  const saidOf = async (values: ThemeFile['values'], words: string, layer?: string) => {
    const panel = await editor({ file: { ...glas, format: 2, values } });
    byText(panel, '.group', 'Letter').click();
    if (layer) panel.layer = layer as MhAllValues['layer'];
    await settle(panel);
    const row = rowOf(panel, words);
    return [row.querySelector('.value')!.textContent, [...row.querySelectorAll('.option')].filter((option) => option.getAttribute('aria-pressed') === 'true').map((option) => option.textContent)];
  };
  const [TEXT, HEADINGS] = ['Letter: lettertype', 'Letter: koppen en getallen'];
  for (const [letter, name] of [['mono', 'Vaste breedte'], ['classic', 'Klassiek'], ['narrow', 'Smal']] as const) {
    expect(await saidOf({ both: { 'pick-letter': letter } }, TEXT)).toEqual([name, []]);
    expect(await saidOf({ both: { 'pick-display': letter } }, HEADINGS)).toEqual([name, []]);
  }
  expect(await saidOf({ both: { 'font-family': 'asset:retro-letter' } }, TEXT)).toEqual(['retro-letter', []]);
  // in light alone it is the one of both
  expect(await saidOf({ both: { 'font-family': 'asset:retro-letter' } }, TEXT, 'light')).toEqual(['retro-letter', []]);
  expect(await saidOf({}, TEXT)).toEqual(['Google Sans', ['Google Sans Flex Variable']]);
  expect(await saidOf({}, HEADINGS)).toEqual(['Zelfde als tekst', ['Zelfde als tekst']]);
});

test('a choice of the theme is no value that this version does not know', async () => {
  const unused = async (both: Record<string, string>) => all(await editor({ file: { ...glas, format: 2, values: { both } } }), 'mh-note').map((note) => note.textContent!.trim()).filter((text) => text.includes('kent deze versie nog niet'));
  expect(await unused({ 'pick-letter': 'mono', 'pick-tile-shape': 'cookie-9', 'pick-later': 'x', 'icon-file-door': 'asset:deur' })).toEqual([]);
  expect(await unused({ 'pick-letter': 'mono', 'iets-nieuws': '1' })).toEqual(['1 waarden kent deze versie nog niet; ze blijven bewaard.']);
});

test('a group shows its values; a search finds by words across groups', async () => {
  const panel = await editor();
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  expect(rowOf(panel, 'Tegel aan: achtergrond')).toBeTruthy();
  input(inside(panel, 'mh-text-field'), 'blikvanger');
  await settle(panel);
  expect(all(panel, 'li.row').length).toBeGreaterThan(0);
  expect(all(panel, 'li.row').every((row) => row.textContent!.toLowerCase().includes('blikvanger') || row.textContent!.includes('hero'))).toBe(true);
});

test('a group has a button once a value in it can be chosen, or when the rest is shown as well', async () => {
  const buttons = () => all(panel, '.group').map((button) => button.textContent!.trim());
  const listed = new Set(CATALOGUE.filter((entry) => entry.listed).map((entry) => entry.group));
  const panel = await editor();
  expect(buttons()).toEqual(GROUPS.filter((group) => group !== 'other' && listed.has(group)).map((group) => t(`values.group.${group}` as MessageKey)));
  expect(buttons().includes('Plattegrond')).toBe(listed.has('plan'));
  change(all(panel, 'mh-switch').find((item) => (item as HTMLElement & { label: string }).label === 'Ook de rest tonen (zonder belofte)')!, { checked: true });
  await settle(panel);
  expect(buttons()).toEqual(GROUPS.map((group) => t(`values.group.${group}` as MessageKey)));
  byText(panel, '.group', 'Plattegrond').click();
  await settle(panel);
  expect(all(panel, 'li.row').length).toBe(CATALOGUE.filter((entry) => entry.group === 'plan').length);
});

test('a value typed in the chosen layer goes to the try-out, is marked and can be put back; a wrong one changes nothing', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel: rand')), '3');
  await settle(panel);
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-outline-width': '3px' } });
  expect(rowOf(panel, 'Tegel: rand').classList.contains('changed')).toBe(true);
  input(fieldIn(rowOf(panel, 'Tegel: rand')), 'url(x)');
  await settle(panel);
  expect(previews).toHaveLength(1);
  (rowOf(panel, 'Tegel: rand').querySelector('mh-button') as HTMLElement).click();
  await settle(panel);
  expect(previews.at(-1)!.file.values).toEqual({});
});

test('light, dark or both: the layer that changes', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  change(all(panel, 'mh-choice-group').find((group) => group.getAttribute('label') === 'Je verandert')!, { value: 'dark' });
  await settle(panel);
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel: rand')), '2px');
  expect(previews.at(-1)!.file.values).toEqual({ dark: { 'tile-outline-width': '2px' } });
});

test('a colour: the colours of the theme, an own colour, see-through; a colour role takes only a colour of its own', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  (rowOf(panel, 'Tegel aan: achtergrond').querySelector('.swatch') as HTMLElement).click();
  await settle(panel);
  const roles = [...rowOf(panel, 'Tegel aan: achtergrond').querySelectorAll('.role')] as HTMLElement[];
  expect(roles.map((role) => role.textContent!.trim())).toContain('tertiair');
  roles.find((role) => role.textContent!.trim() === 'tertiair')!.click();
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-on-bg': 'var(--c-tertiary)' } });
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel aan: achtergrond')), '#7D4CFF');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-on-bg': '#7d4cff' } });
  byText(panel, '.group', 'Kleur').click();
  await settle(panel);
  (rowOf(panel, 'Kleur: primair').querySelector('.swatch') as HTMLElement).click();
  await settle(panel);
  expect(rowOf(panel, 'Kleur: primair').querySelectorAll('.role')).toHaveLength(0);
});

test('undo and redo step by step, with the buttons and with the keyboard', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel: rand')), '2px');
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel: hoeken')), '4px');
  await settle(panel);
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, composed: true }));
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-outline-width': '2px' } });
  await settle(panel);
  (all(panel, '.steps mh-button')[0]!).click();
  expect(previews.at(-1)!.file.values).toEqual({});
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, composed: true }));
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-outline-width': '2px' } });
});

test('the empty base can be the start, and the rest of the names can be shown without promise', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  change(all(panel, 'mh-choice-group').find((group) => group.getAttribute('label') === 'Begin bij')!, { value: 'leeg' });
  expect(previews.at(-1)!.file.base).toBe('leeg');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  const before = all(panel, 'li.row').length;
  expect(inside(panel, 'mh-switch').closest('.row')!.textContent).toContain('Ook de rest tonen (zonder belofte)');
  change(inside(panel, 'mh-switch'), { checked: true });
  await settle(panel);
  expect(all(panel, 'li.row').length).toBeGreaterThan(before);
  expect(panel.shadowRoot!.textContent).toContain('Zonder belofte');
});

test('saving gives a theme of format 2 with a name; nothing of its own gives format 1; discarding is reported', async () => {
  const panel = await editor();
  const saved = record<ValuesSave>(panel, 'look-save');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel: rand')), '2px');
  await settle(panel);
  byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
  expect(saved[0]!.file).toMatchObject({ format: 2, base: 'glas', name: 'Mijn thema', values: { both: { 'tile-outline-width': '2px' } } });
  const plain = await editor();
  const plainSaved = record<ValuesSave>(plain, 'look-save');
  byText(plain, 'mh-button', 'Bewaren als mijn thema').click();
  expect(plainSaved[0]!.file.format).toBe(1);
  const gone = record(plain, 'values-discard');
  byText(plain, 'mh-button', 'Weggooien').click();
  expect(gone).toHaveLength(1);
});

test('a colour of a block that is hard to read is named by its value, and can be mended', async () => {
  const panel = await editor({ file: { ...glas, base: 'rustig', format: 2, values: { light: { 'block-primary-fg': '#e0f0e0' } } } });
  const note = () => all(panel, 'mh-note').find((element) => element.textContent!.includes('slecht te lezen'));
  expect(note()!.textContent).toContain('block-primary-fg');
  byText(panel, 'mh-button', 'Kleur aanpassen').click();
  await settle(panel);
  expect(note()).toBeUndefined();
});

test('hard to read is named with a fix, and too big cannot be saved', async () => {
  const panel = await editor({ otherBytes: 1_048_500 });
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  (rowOf(panel, 'Tegel aan: tekst').querySelector('.swatch') as HTMLElement).click();
  await settle(panel);
  input(fieldIn(rowOf(panel, 'Tegel aan: tekst')), '#e0e0e0');
  await settle(panel);
  expect(panel.shadowRoot!.textContent).toMatch(/slecht te lezen/);
  expect(panel.shadowRoot!.textContent).toMatch(/Te groot om te bewaren/);
  expect(all(panel, 'mh-button').some((button) => button.textContent!.includes('Bewaren als mijn thema'))).toBe(false);
  byText(panel, 'mh-button', 'Kleur aanpassen').click();
  await settle(panel);
  expect(panel.shadowRoot!.textContent).not.toMatch(/slecht te lezen/);
});

// ----- the photo behind the page -----

const { pixels, width, height } = drawn(eveningLake);
const LAKE = lightText(lightMapOf(pixels, width, height));
const house = () => filesContext(fakeFiles([{ name: 'avondmeer' }], {}, { avondmeer: LAKE }));
const RUSTIG = BUILT_IN.find((file) => file.id === 'rustig')!;
const pictured = (values: Record<string, string>, base = RUSTIG): ThemeFile => ({ ...base, format: 2, values: { both: { 'page-photo': 'asset:avondmeer', ...values } } });
/** How light the photo is comes in after the first drawing. */
const measured = async (panel: MhAllValues): Promise<void> => { await settle(panel); await new Promise((next) => setTimeout(next)); await settle(panel); };
const words = (panel: MhAllValues): string => panel.shadowRoot!.textContent!.replace(/\s+/g, ' ');
const TOO_WEAK = 'De sluier over de foto is te zwak: tekst is slecht te lezen.';

test('a veil that is too weak over the photo is named once, and Leesbaar maken takes the number away', async () => {
  const panel = await editor({ file: pictured({ 'page-veil': '10%', 'tile-outline-width': '2px' }), files: house() });
  const [previews, saves] = [record<{ file: ThemeFile }>(panel, 'values-preview'), record<ValuesSave>(panel, 'look-save')];
  await measured(panel);
  expect(words(panel)).toContain(TOO_WEAK);
  byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
  expect(saves.at(-1)!.poor).toBe(1);
  byText(panel, 'mh-button', 'Leesbaar maken').click();
  await measured(panel);
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer', 'tile-outline-width': '2px' } });
  expect(words(panel)).not.toContain('slecht te lezen');
});

test('a photo that no veil is enough for is told as that, without a button that mends nothing', async () => {
  const files = house();
  // Glass is drawn in another way over a photo, and says nothing
  const plain = await editor({ file: pictured({}, glas), files });
  await measured(plain);
  expect(words(plain)).not.toContain('slecht te lezen');
  expect(words(plain)).not.toContain('niet overal te lezen');
  // a grey that is only just to be read on the page
  const file = pictured({});
  const panel = await editor({ file: { ...file, values: { ...file.values, light: { 'header-eyebrow-fg': '#666666' } } }, files });
  await measured(panel);
  expect(words(panel)).toContain('Ook met 90% is tekst op deze foto niet overal te lezen: de kleuren van dit thema liggen te dicht bij elkaar. Kies andere kleuren of een andere foto.');
  expect([byText(panel, 'mh-button', 'Leesbaar maken'), byText(panel, 'mh-button', 'Kleur aanpassen')]).toEqual([undefined, undefined]);
});

test('without the files of the house, or as long as it is not known how light the photo is, nothing is said of it', async () => {
  const panel = await editor({ file: pictured({ 'page-veil': '10%' }) });
  await measured(panel);
  expect(words(panel)).not.toContain('slecht te lezen');
  const files = house();
  vi.mocked(files.source.light).mockRejectedValueOnce(new Error('the hub is away'));
  panel.files = files;
  await measured(panel);
  expect(words(panel)).not.toContain('slecht te lezen');
  panel.files = { ...files };
  await measured(panel);
  expect(words(panel)).toContain(TOO_WEAK);
});

const PHOTO = 'Pagina: foto';
const VEIL_ROW = 'Pagina: sluier';
const layerTo = async (panel: MhAllValues, value: 'light' | 'dark' | 'both') => {
  change(all(panel, 'mh-choice-group').find((group) => group.getAttribute('label') === 'Je verandert')!, { value });
  await settle(panel);
};
/** The values of the page, with what is said by the photo and the veil there. */
const pageValues = async (more: Record<string, unknown>) => {
  const panel = await editor(more);
  byText(panel, '.group', 'Balk').click();
  await measured(panel);
  const buttons = (row: string) => [...rowOf(panel, row).querySelectorAll('mh-button')].map((button) => button.textContent!.trim());
  const press = async (row: string, text: string) => {
    [...rowOf(panel, row).querySelectorAll<HTMLElement>('mh-button, .option')].find((button) => button.textContent!.trim() === text)!.click();
    await measured(panel);
  };
  return { panel, buttons, press, previews: record<{ file: ThemeFile }>(panel, 'values-preview') };
};
/** The window with the files, as the page would open it: what it was asked for, and what is chosen in it. */
const filesWindow = (panel: MhAllValues) => {
  const asked: PickFileDetail[] = [];
  panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
  return { kinds: () => asked.map(({ kind }) => kind), choose: async (ref: string | null) => { asked.at(-1)!.done(ref); await measured(panel); } };
};
const undo = async (panel: MhAllValues) => { all(panel, '.steps mh-button')[0]!.click(); await measured(panel); };
const two = () => filesContext(fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'strand' }], {}, { avondmeer: LAKE, strand: LAKE }));

test('a photo for behind the page is chosen from the files, for light, for dark or for both; one choice is one step', async () => {
  const { panel, buttons, press, previews } = await pageValues({ file: RUSTIG, files: two() });
  const files = filesWindow(panel);
  expect([rowOf(panel, PHOTO).querySelector('.value')!.textContent, buttons(PHOTO), rowOf(panel, PHOTO).querySelector('mh-file-thumb')]).toEqual(['Geen foto', ['Foto kiezen'], null]);
  await press(PHOTO, 'Foto kiezen');
  await files.choose('asset:avondmeer');
  expect(files.kinds()).toEqual(['photo']);
  expect(previews.map(({ file }) => file.values)).toEqual([{ both: { 'page-photo': 'asset:avondmeer' } }]);
  // its small picture, which says nothing itself, beside its name
  const thumb = rowOf(panel, PHOTO).querySelector<MhFileThumb>('mh-file-thumb')!;
  expect([thumb.info.name, thumb.getAttribute('aria-hidden'), thumb.off]).toEqual(['avondmeer', 'true', false]);
  expect([rowOf(panel, PHOTO).querySelector('.value')!.textContent, buttons(PHOTO)]).toEqual(['avondmeer', ['Foto kiezen', 'Geen foto']]);
  expect(words(panel)).toContain('Pagina: foto: avondmeer');
  // at night another one, over the one for both
  await layerTo(panel, 'dark');
  expect(rowOf(panel, PHOTO).querySelector('.value')!.textContent).toBe('avondmeer');
  await press(PHOTO, 'Foto kiezen');
  await files.choose('asset:strand');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' }, dark: { 'page-photo': 'asset:strand' } });
  await undo(panel);
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' } });
  await undo(panel);
  expect([previews.at(-1)!.file.values, (all(panel, '.steps mh-button')[0] as HTMLElement & { disabled: boolean }).disabled]).toEqual([{}, true]);
});

test('no photo takes it out, and is said where the one for both would show; closing the window or the same photo again changes nothing', async () => {
  const { panel, press, previews, buttons } = await pageValues({ file: pictured({}), files: two() });
  const files = filesWindow(panel);
  for (const ref of [null, 'asset:avondmeer']) {
    await press(PHOTO, 'Foto kiezen');
    await files.choose(ref);
  }
  expect(previews).toEqual([]);
  await layerTo(panel, 'light');
  await press(PHOTO, 'Geen foto');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' }, light: { 'page-photo': 'none' } });
  // the button that was pressed is gone: the focus goes to the one beside it
  expect([buttons(PHOTO), panel.shadowRoot!.activeElement]).toEqual([['Terug', 'Foto kiezen'], byText(panel, 'mh-button', 'Foto kiezen')]);
  await press(PHOTO, 'Terug');
  await layerTo(panel, 'both');
  await press(PHOTO, 'Geen foto');
  expect(previews.at(-1)!.file.values).toEqual({});
});

test('a choice of a photo that comes after the editor went on to another theme is not put into that one', async () => {
  const { panel, press, previews } = await pageValues({ file: RUSTIG, files: two() });
  const files = filesWindow(panel);
  await press(PHOTO, 'Foto kiezen');
  panel.file = glas;
  await settle(panel);
  await files.choose('asset:avondmeer');
  expect(previews).toEqual([]);
});

test('the veil over the photo is a slider that knows from where text can be read, with a button for by itself', async () => {
  const { panel, press, previews, buttons } = await pageValues({ file: pictured({}), files: two() });
  const slider = () => rowOf(panel, VEIL_ROW).querySelector<MhVeilSlider>('mh-veil-slider')!;
  const byItself = () => rowOf(panel, VEIL_ROW).querySelector('.option')!;
  const send = async (type: string, detail: unknown = null) => { slider().dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await measured(panel); };
  expect([slider().value, slider().mode, Object.keys(slider().least)]).toEqual([null, 'light', ['light', 'dark']]);
  expect([byItself().textContent!.trim(), byItself().getAttribute('aria-pressed'), rowOf(panel, VEIL_ROW).querySelector('mh-text-field')]).toEqual(['Vanzelf', 'true', null]);
  // while it is dragged nothing is kept
  for (const value of [20, 25]) await send('slide', { value });
  expect(previews).toEqual([]);
  await send('commit', { value: 30 });
  expect(previews.map(({ file }) => file.values)).toEqual([{ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '30%' } }]);
  expect([slider().value, byItself().getAttribute('aria-pressed'), buttons(VEIL_ROW)]).toEqual([30, 'false', []]);
  await press(VEIL_ROW, 'Vanzelf');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer' } });
  await undo(panel);
  expect([slider().value, previews.at(-1)!.file.values!.both!['page-veil']]).toEqual([30, '30%']);
  // for the night alone: about the night, and by itself is said over the number for both
  await layerTo(panel, 'dark');
  expect([slider().value, slider().mode, Object.keys(slider().least)]).toEqual([30, 'dark', ['dark']]);
  await send('auto');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'page-photo': 'asset:avondmeer', 'page-veil': '30%' }, dark: { 'page-veil': 'auto' } });
  // what is chosen for both says nothing of a night with a veil of its own
  await layerTo(panel, 'both');
  expect(Object.keys(slider().least)).toEqual(['light']);
});

test('the veil for both is judged where it counts: where there is a photo and no veil of light or dark alone', async () => {
  const MEASURED = /gemeten|leesbaar|te lezen/;
  const PHOTO_FOR_BOTH = { 'page-photo': 'asset:avondmeer' };
  const judged = async (values: ThemeFile['values'], mode: 'light' | 'dark') => {
    const { panel } = await pageValues({ file: { ...RUSTIG, format: 2, values }, files: two(), mode });
    const slider = rowOf(panel, VEIL_ROW).querySelector<MhVeilSlider>('mh-veil-slider')!;
    return { slider, about: [slider.mode, Object.keys(slider.least)], text: renderedText(slider).replace(/\s+/g, ' ').trim() };
  };
  const cases: [ThemeFile['values'], 'light' | 'dark', 'light' | 'dark'][] = [
    // no photo there, as the device is now
    [{ both: PHOTO_FOR_BOTH, light: { 'page-photo': 'none' } }, 'light', 'dark'],
    [{ both: PHOTO_FOR_BOTH, dark: { 'page-photo': 'none' } }, 'dark', 'light'],
    [{ dark: PHOTO_FOR_BOTH }, 'light', 'dark'],
    // a veil of its own there, be it that of by itself
    [{ both: { ...PHOTO_FOR_BOTH, 'page-veil': '10%' }, light: { 'page-veil': '80%' } }, 'light', 'dark'],
    [{ both: { ...PHOTO_FOR_BOTH, 'page-veil': '10%' }, dark: { 'page-veil': 'auto' } }, 'dark', 'light'],
  ];
  for (const [values, mode, counts] of cases) {
    const { slider, about, text } = await judged(values, mode);
    expect([values, about]).toEqual([values, [counts, [counts]]]);
    expect(text).toContain(`Onder ${slider.least[counts]}%`);
    expect(text).not.toContain('gemeten');
  }
  // nowhere: the number that was chosen and no more, or that it goes by itself
  const own = { light: { 'page-veil': '80%' }, dark: { 'page-photo': 'none' } };
  const chosen = await judged({ both: { ...PHOTO_FOR_BOTH, 'page-veil': '10%' }, ...own }, 'light');
  expect([chosen.about[1], chosen.text.includes('10%'), MEASURED.test(chosen.text)]).toEqual([[], true, false]);
  const byItself = await judged({ both: PHOTO_FOR_BOTH, ...own }, 'light');
  expect([byItself.about[1], byItself.text.includes('Vanzelf'), byItself.text.includes('%'), MEASURED.test(byItself.text)]).toEqual([[], true, false, false]);
});

test('without a photo by day and at night there is no veil to choose for both, also when one is said for both', async () => {
  const none = { 'page-photo': 'none' };
  const { panel, buttons } = await pageValues({ file: { ...pictured({}), values: { ...pictured({}).values, light: none, dark: none } }, files: two() });
  expect([buttons(PHOTO), rowOf(panel, VEIL_ROW)]).toEqual([['Foto kiezen', 'Geen foto'], undefined]);
});

test('a screen reader hears what is there after a choice of a photo or a veil, also when that takes out what was said', async () => {
  const { panel, press } = await pageValues({ file: pictured({ 'page-veil': '30%' }), files: two() });
  const told = () => all(panel, '.unseen')[0]!.textContent;
  await press(VEIL_ROW, 'Vanzelf');
  expect(told()).toBe('Pagina: sluier: Vanzelf');
  await layerTo(panel, 'light');
  await press(PHOTO, 'Geen foto');
  expect(told()).toBe('Pagina: foto: Geen foto');
  // back to the one for both
  await press(PHOTO, 'Terug');
  expect(told()).toBe('Pagina: foto: avondmeer');
  await layerTo(panel, 'both');
  await press(PHOTO, 'Geen foto');
  expect(told()).toBe('Pagina: foto: Geen foto');
});

test('what is said of light alone stands there as long as light alone is changed, and is not taken away for both', async () => {
  const light = { 'page-photo': 'asset:strand', 'page-veil': '45%' };
  const { panel, buttons } = await pageValues({ file: { ...RUSTIG, format: 2, values: { light } }, files: two() });
  const veil = () => rowOf(panel, VEIL_ROW).querySelector<MhVeilSlider>('mh-veil-slider')!.value;
  const shown = () => [rowOf(panel, PHOTO).querySelector('.value')!.textContent, buttons(PHOTO), veil()];
  expect(shown()).toEqual(['strand', ['Foto kiezen'], null]);
  await layerTo(panel, 'light');
  expect(shown()).toEqual(['strand', ['Foto kiezen', 'Geen foto'], 45]);
  await layerTo(panel, 'dark');
  expect([buttons(PHOTO), rowOf(panel, VEIL_ROW)]).toEqual([['Foto kiezen'], undefined]);
});

test('the photo can only be chosen on a page with files, and its veil once there is a photo to be seen; what a theme says of them can always be taken away', async () => {
  const names = (panel: MhAllValues) => [PHOTO, VEIL_ROW].filter((name) => rowOf(panel, name) !== undefined);
  expect(names((await pageValues({ file: RUSTIG })).panel)).toEqual([]);
  expect(names((await pageValues({ file: RUSTIG, files: filesContext(createNoFiles()) })).panel)).toEqual([]);
  expect(names((await pageValues({ file: RUSTIG, files: two() })).panel)).toEqual([PHOTO]);
  const { panel, buttons, press, previews } = await pageValues({ file: pictured({ 'page-veil': '40%' }) });
  expect([buttons(PHOTO), buttons(VEIL_ROW), rowOf(panel, VEIL_ROW).querySelector('mh-veil-slider')]).toEqual([['Geen foto'], ['Terug'], null]);
  await press(VEIL_ROW, 'Terug');
  await press(PHOTO, 'Geen foto');
  expect([previews.at(-1)!.file.values, names(panel)]).toEqual([{}, []]);
});

test('a photo by a name of before goes by its name of now; one that is gone or lost is said to be, not while the files are on their way', async () => {
  const GONE = 'Deze foto staat niet meer in Bestanden.';
  const source = fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }]);
  const files = filesContext(source);
  const { panel } = await pageValues({ file: pictured({ 'page-photo': 'asset:meer' }), files });
  const now = async () => { panel.files = { ...files }; await measured(panel); return [rowOf(panel, PHOTO).querySelector('.value')!.textContent, words(panel).includes(GONE)]; };
  expect(await now()).toEqual(['avondmeer', false]);
  source.put([{ name: 'avondmeer', aliases: ['meer'], lost: 'missing' }]);
  expect(await now()).toEqual(['avondmeer', false]);
  expect(words(panel)).toContain('De inhoud van dit bestand is weg van de Homey.');
  source.put([]);
  expect(await now()).toEqual(['meer', true]);
  source.say({ why: 'wait' });
  expect(await now()).toEqual(['meer', false]);
});

const panelLook = (role: PanelLook['role']): PanelLook => ({
  role, device: { followStyle: false, followMode: false, theme: 'glas', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false },
  house: role === 'own' ? null : { theme: 'glas', seed: null, mode: 'auto' }, themes: [...BUILT_IN],
});

describe('the photo behind the open dashboard, with a veil that is too weak in this theme', () => {
  const LINE = 'Achtergrondfoto van Woonkamer: sluier te zwak';
  const board = { name: 'Woonkamer', reachable: true };

  test('it is a line of its own, with the way to that photo; nothing of the theme is changed or counted for it', async () => {
    const panel = await editor({ poorBackdrop: board });
    const [previews, saves, ways] = [record(panel, 'values-preview'), record<ValuesSave>(panel, 'look-save'), record(panel, 'open-backdrop')];
    expect(words(panel)).toContain(LINE);
    byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
    expect(saves.at(-1)!.poor).toBe(0);
    byText(panel, 'mh-button', 'Naar de achtergrond').click();
    expect([ways, previews]).toEqual([[{ kind: 'board' }], []]);
  });

  test('mending the colours leaves the line where it is', async () => {
    const panel = await editor({ poorBackdrop: board, file: { ...glas, format: 2, values: { both: { 'tile-on-bg': '#ffffff', 'tile-on-fg': '#e0e0e0' } } } });
    byText(panel, 'mh-button', 'Kleur aanpassen').click();
    await settle(panel);
    expect([words(panel).includes('slecht te lezen'), words(panel).includes(LINE)]).toEqual([false, true]);
  });

  test('without a way there it is only said', async () => {
    const panel = await editor({ poorBackdrop: { ...board, reachable: false } });
    expect([words(panel).includes(LINE), byText(panel, 'mh-button', 'Naar de achtergrond')]).toEqual([true, undefined]);
  });

  test('the theme panel says it at the themes, while one is adjusted and in Alle waarden, once each', async () => {
    const look: PanelLook = { role: 'edit', device: { followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false }, house: null, themes: [...BUILT_IN] };
    const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look, presets: rustigExpressive.color.presets, poorBackdrop: board });
    const told = () => renderedText(panel).split(LINE).length - 1;
    expect(told()).toBe(1);
    byText(panel, 'mh-button', 'Bijstellen').click();
    await settle(panel);
    expect(told()).toBe(1);
    byText(panel, 'mh-button', 'Weggooien').click();
    await settle(panel);
    byText(panel, 'mh-button', 'Alle waarden').click();
    await settle(panel);
    expect(told()).toBe(1);
    panel.poorBackdrop = null;
    await settle(panel);
    expect(told()).toBe(0);
    // who may only use it has nothing to do with it
    const use = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: { ...look, role: 'use' }, presets: rustigExpressive.color.presets, poorBackdrop: board });
    expect(renderedText(use)).not.toContain(LINE);
  });
});

test('the theme panel offers Alle waarden to a device that may edit, never to one that may only use', async () => {
  const use = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('use'), presets: rustigExpressive.color.presets });
  expect(all(use, 'mh-button').some((button) => button.textContent!.includes('Alle waarden'))).toBe(false);
  const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
  const previews = record<{ file: ThemeFile | null }>(edit, 'look-preview');
  byText(edit, 'mh-button', 'Alle waarden').click();
  await settle(edit);
  const values = inside(edit, 'mh-all-values') as MhAllValues;
  expect(values.file.base).toBe('glas');
  expect(previews.at(-1)!.file!.base).toBe('glas');
  values.dispatchEvent(new CustomEvent('values-preview', { detail: { file: { ...values.file, values: { both: { 'tile-bg': '#ffffff' } } } }, bubbles: true, composed: true }));
  expect(previews.at(-1)!.file!.values).toEqual({ both: { 'tile-bg': '#ffffff' } });
  values.dispatchEvent(new CustomEvent('values-discard', { bubbles: true, composed: true }));
  await settle(edit);
  expect(previews.at(-1)!.file).toBeNull();
  expect(edit.shadowRoot!.querySelector('mh-all-values')).toBeNull();
});

test('typing a number keeps what is typed in the field, counts it with its unit, and is one step to undo', async () => {
  const panel = await editor();
  const previews = record<{ file: ThemeFile }>(panel, 'values-preview');
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  for (const text of ['1', '12']) {
    input(fieldIn(rowOf(panel, 'Tegel: rand')), text);
    await settle(panel);
  }
  expect((fieldIn(rowOf(panel, 'Tegel: rand')) as HTMLElement & { value: string }).value).toBe('12');
  expect(previews.at(-1)!.file.values).toEqual({ both: { 'tile-outline-width': '12px' } });
  (all(panel, '.steps mh-button')[0]!).click();
  expect(previews.at(-1)!.file.values).toEqual({});
});

test('the editor says what it starts from', async () => {
  const panel = await editor({ file: { ...glas, name: '' }, startName: 'Glas' });
  expect(panel.shadowRoot!.querySelector('.lead')!.textContent).toContain('Begint bij Glas');
});

test('a colour of the theme is a toggle button in a group, reachable with Tab', async () => {
  const panel = await editor();
  byText(panel, '.group', 'Tegels').click();
  await settle(panel);
  (rowOf(panel, 'Tegel aan: achtergrond').querySelector('.swatch') as HTMLElement).click();
  await settle(panel);
  const role = rowOf(panel, 'Tegel aan: achtergrond').querySelector('.role')!;
  expect([role.getAttribute('role'), role.hasAttribute('aria-pressed')]).toEqual([null, true]);
  expect(role.closest('[role="group"]')).not.toBeNull();
});

test('a theme taken in from another whose plain tiles look like an alarm is said to be so', async () => {
  const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
  byText(edit, 'mh-button', 'Thema van een ander').click();
  await settle(edit);
  const { toShareCode } = await import('../../../src/theme/share-code');
  const { computeLook, styleOf } = await import('../../../src/theme/styles');
  const errorBg = computeLook(styleOf(BUILT_IN[0]!), { seed: rustigExpressive.color.defaultSeed, mode: 'light', density: 'comfortable' }, false)['--c-error-container']!;
  const alike: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-0000000000000077', name: 'Alarm', values: { light: { 'tile-bg': errorBg } } };
  input(edit.shadowRoot!.querySelector('mh-text-field')!, toShareCode(alike));
  await settle(edit);
  expect(edit.shadowRoot!.textContent).toContain('lijkt nu te veel op een gewone tegel');
});

test('own CSS: a step of its own, typed with a pause, what was left out per line, parts to insert, and saved as from the house', async () => {
  vi.useFakeTimers();
  try {
    const panel = await editor({ file: withCss('::part(tile) { color: red }') });
    const previews = record<{ file: ThemeFile; cssFrom?: string }>(panel, 'values-preview');
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    const area = panel.shadowRoot!.querySelector('textarea')!;
    expect(area.getAttribute('aria-label')).toBe('Eigen CSS');
    area.value = '::part(tile) { border-radius: 0;\n  position: fixed }';
    area.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect(previews).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(300);
    await settle(panel);
    expect(previews.at(-1)).toMatchObject({ file: { css: { version: 1, text: '::part(tile) { border-radius: 0;\n  position: fixed }' } }, cssFrom: 'house' });
    expect(panel.shadowRoot!.textContent).toContain('Regel 2: position, kan niet; weggelaten');
    all(panel, 'mh-button').find((button) => button.getAttribute('label') === 'Invoegen: hero-number')!.click();
    await vi.advanceTimersByTimeAsync(300);
    expect(previews.at(-1)!.file.css!.text).toContain('::part(hero-number) {');
    byText(panel, 'mh-button', 'Terug naar alle waarden').click();
    await settle(panel);
    const saved = record<{ file: ThemeFile; cssFrom: string }>(panel, 'look-save');
    byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
    expect(saved[0]).toMatchObject({ file: { format: 2, css: { version: 1 } }, cssFrom: 'house' });
  } finally {
    vi.useRealTimers();
  }
});

test('own CSS: the parts to choose from are those of the version the editor writes', async () => {
  const panel = await editor({ file: withCss('::part(tile) { color: red }') });
  byText(panel, 'mh-button', 'Eigen CSS').click();
  await settle(panel);
  expect(all(panel, 'li.row code').map((code) => code.textContent)).toEqual([...PART_NAMES_1]);
});

test('whether plain tiles look like an alarm is worked out once the typing stops, not at every key', async () => {
  vi.useFakeTimers();
  try {
    const panel = await editor();
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    const says = (): boolean => panel.shadowRoot!.textContent!.includes('Gewone tegels lijken nu op een alarm');
    const type = async (text: string): Promise<void> => {
      const area = panel.shadowRoot!.querySelector('textarea')!;
      area.value = text;
      area.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await settle(panel);
    };
    await type('::part(tile) { background: #ffdad6 }');
    expect(says()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    await settle(panel);
    expect(says()).toBe(true);
    await type('::part(tile) { background: #062010 }');
    expect(says()).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    await settle(panel);
    expect(says()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test('own CSS that makes plain tiles look like an alarm is said to', async () => {
  vi.useFakeTimers();
  try {
    const panel = await editor({ file: { ...glas, format: 2, css: { version: 1, text: '::part(tile) { background: #ffdad6 }' } } });
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    expect(panel.shadowRoot!.textContent).toContain('Gewone tegels lijken nu op een alarm');
  } finally {
    vi.useRealTimers();
  }
});

test('a file of the house counts by its colours: on a tile in own CSS, and behind tiles that can be seen through', async () => {
  const CSS = 'Gewone tegels lijken nu op een alarm';
  const PHOTO = 'Een tegel met alarm lijkt nu te veel op een gewone tegel';
  const source = fakeFiles([{ name: 'gloed', aliases: ['vuur'], colours: ['#ffdad6', '#2050a0'], average: '#8f9bbb' }]);
  const files = filesContext(source);
  const see = { 'section-bg': 'transparent', 'tile-bg': 'transparent' };
  const panel = await editor({ files, file: { ...withCss('::part(tile-backdrop) { background-image: url("asset:vuur") }', 2), values: { both: { ...see, 'page-photo': 'asset:gloed', 'page-veil': '0%' } } } });
  const says = async (words: string): Promise<boolean> => { await settle(panel); return panel.shadowRoot!.textContent!.includes(words); };
  expect(await says(PHOTO)).toBe(true);
  byText(panel, 'mh-button', 'Eigen CSS').click();
  expect(await says(CSS)).toBe(true);
  // the same name with other colours: nothing of the theme changed, and it is worked out again
  source.put([{ name: 'gloed', aliases: ['vuur'], colours: ['#2050a0'], average: '#2050a0' }]);
  panel.files = { ...files };
  expect(await says(CSS)).toBe(false);
  byText(panel, 'mh-button', 'Terug naar alle waarden').click();
  expect(await says(PHOTO)).toBe(false);
});

test('a theme of someone else with CSS: the code shown, what is not allowed struck through, and the switch only on a device that may edit', async () => {
  const { toShareCode } = await import('../../../src/theme/share-code');
  const terminal: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-00000000000000c3', name: 'Terminal', css: { version: 1, text: '::part(tile) {\n  border-radius: 0;\n  box-shadow: 0 0 4px #3f3;\n  opacity: .5;\n}' } };
  for (const role of ['edit', 'use'] as const) {
    const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook(role === 'use' ? 'own' : 'edit'), presets: rustigExpressive.color.presets });
    byText(edit, 'mh-button', 'Thema van een ander').click();
    await settle(edit);
    input(edit.shadowRoot!.querySelector('mh-text-field')!, toShareCode(terminal));
    await settle(edit);
    expect(edit.shadowRoot!.textContent).toContain('Dit thema heeft eigen CSS (5 regels)');
    const lines = [...edit.shadowRoot!.querySelectorAll('.css-line')] as HTMLElement[];
    expect(lines.map((line) => line.className.replace('css-line', '').trim())).toEqual(['', '', 'not-yet', 'never', '']);
    const saved = record<{ file: ThemeFile; cssFrom: string }>(edit, 'look-save');
    byText(edit, 'mh-button', 'Bewaren en gebruiken').click();
    expect(saved[0]).toMatchObject({ file: { css: terminal.css }, cssFrom: 'other' });
  }
});

test('a theme of someone else with CSS of version 2: what only the inside may do waits for permission as well', async () => {
  const { toShareCode } = await import('../../../src/theme/share-code');
  const free: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-00000000000000c6', name: 'Vrij', css: { version: 2, text: '::part(tile-state) {\n  color: red;\n  opacity: 0;\n  position: fixed;\n}\n::part(tile-backdrop) { background: red }' } };
  const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
  byText(edit, 'mh-button', 'Thema van een ander').click();
  await settle(edit);
  input(edit.shadowRoot!.querySelector('mh-text-field')!, toShareCode(free));
  await settle(edit);
  const lines = [...edit.shadowRoot!.querySelectorAll('.css-line')];
  expect(lines.map((line) => line.className.replace('css-line', '').trim())).toEqual(['', '', 'not-yet', 'never', '', 'not-yet']);
});

test('a theme of someone else stays someone else’s when it is adjusted or tried out: only writing its CSS here makes it the house’s', async () => {
  const other: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-00000000000000c4', name: 'Van een ander', css: { version: 1, text: '::part(tile) { border-radius: 0 }' } };
  const look: PanelLook = { ...panelLook('edit'), device: { ...panelLook('edit').device, theme: other.id }, themes: [...BUILT_IN, other], cssFrom: { [other.id]: 'other' } };
  const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look, presets: rustigExpressive.color.presets });
  const previews = record<{ file: ThemeFile | null; cssFrom?: string }>(panel, 'look-preview');
  byText(panel, 'mh-button', 'Bijstellen').click();
  await settle(panel);
  expect(previews.at(-1)).toMatchObject({ cssFrom: 'other' });
  const saved = record<{ file: ThemeFile; cssFrom?: string }>(panel, 'look-save');
  byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
  expect(saved[0]).toMatchObject({ file: { css: other.css }, cssFrom: 'other' });
  await settle(panel);
  byText(panel, 'mh-button', 'Alle waarden').click();
  await settle(panel);
  expect(previews.at(-1)).toMatchObject({ cssFrom: 'other' });
});

test('own CSS of version 2 that makes the inside of plain tiles look like an alarm is said to, written here or taken in', async () => {
  const { toShareCode } = await import('../../../src/theme/share-code');
  const SAYS = 'Gewone tegels lijken nu op een alarm';
  for (const [version, says] of [[2, true], [1, false]] as const) {
    const css = { version, text: '::part(tile-backdrop) { background: #ffdad6 }' };
    const panel = await editor({ file: { ...glas, format: 2, css } });
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    expect(panel.shadowRoot!.textContent!.includes(SAYS), `written ${version}`).toBe(says);
    const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
    byText(edit, 'mh-button', 'Thema van een ander').click();
    await settle(edit);
    input(edit.shadowRoot!.querySelector('mh-text-field')!, toShareCode({ ...BUILT_IN[0]!, format: 2, id: 't-00000000000000c7', name: 'Nep', css }));
    await settle(edit);
    expect(edit.shadowRoot!.textContent!.includes(SAYS), `taken in ${version}`).toBe(says);
    document.body.replaceChildren();
  }
});

test('taking in CSS that fakes an alarm says so; a line with only !important dropped still works', async () => {
  const { toShareCode } = await import('../../../src/theme/share-code');
  const fake: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-00000000000000c5', name: 'Nep', css: { version: 1, text: '::part(tile) {\n  background: #ffdad6 !important;\n}' } };
  const edit = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
  byText(edit, 'mh-button', 'Thema van een ander').click();
  await settle(edit);
  input(edit.shadowRoot!.querySelector('mh-text-field')!, toShareCode(fake));
  await settle(edit);
  expect(edit.shadowRoot!.textContent).toContain('Gewone tegels lijken nu op een alarm');
  expect([...edit.shadowRoot!.querySelectorAll('.css-line')].map((line) => line.className)).toEqual(['css-line', 'css-line', 'css-line']);
});

// ----- the version of own CSS -----

describe('the version own CSS is written in', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const MOVE = 'Overzetten naar versie 2';
  const said = (panel: Element) => panel.shadowRoot!.textContent!.replace(/\s+/g, ' ');
  const area = (panel: Element) => panel.shadowRoot!.querySelector('textarea')!;
  const css = async (more: Record<string, unknown> = {}) => {
    const panel = await editor(more);
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    return panel;
  };
  const typed = async (panel: MhAllValues, text: string) => {
    area(panel).value = text;
    area(panel).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await vi.advanceTimersByTimeAsync(300);
    await settle(panel);
  };
  const click = async (panel: MhAllValues, text: string) => {
    byText(panel, 'mh-button', text).click();
    await settle(panel);
    await settle(panel);
  };
  const steps = (panel: MhAllValues) => all(panel, '.steps mh-button') as (HTMLElement & { disabled: boolean })[];
  const step = async (panel: MhAllValues, which: 'undo' | 'redo') => { steps(panel)[which === 'undo' ? 0 : 1]!.click(); await settle(panel); };
  const messages = (panel: MhAllValues) => all(panel, '.messages li').map((line) => line.textContent!.trim());
  const previewsOf = (panel: MhAllValues) => record<{ file: ThemeFile; cssFrom?: string }>(panel, 'values-preview');

  /** Line 2 works already, line 3 from version 2 on, line 4 never. */
  const OLD = '::part(tile-name) {\n  color: red;\n  opacity: .5;\n  position: fixed;\n}';

  test('a theme without CSS gets the newest version with the first letter, with its messages', async () => {
    const panel = await css();
    const previews = previewsOf(panel);
    expect(byText(panel, 'mh-button', MOVE)).toBeUndefined();
    await typed(panel, ':');
    expect(previews.at(-1)).toMatchObject({ file: { format: 2, css: { version: 2, text: ':' } }, cssFrom: 'house' });
    await typed(panel, '::part(tile-backdrop) { background: red }\n::part(tile) {\n  position: fixed }');
    expect(previews.at(-1)!.file.css!.version).toBe(2);
    expect(messages(panel)).toEqual(['Regel 3: position: fixed, kan niet, ook niet binnen de doos']);
    expect(byText(panel, 'mh-button', MOVE)).toBeUndefined();
    await click(panel, 'Terug naar alle waarden');
    const saved = record<ValuesSave>(panel, 'look-save');
    byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
    expect(saved[0]).toMatchObject({ file: { css: { version: 2 } }, cssFrom: 'house' });
  });

  test('here, where all of it counts, nothing is said to wait until it is allowed', async () => {
    for (const version of [1, 2]) {
      const panel = await css({ file: withCss('::part(section) { padding: 8px }\n::part(chart) { font-size: 1.2em }', version) });
      expect([version, ...messages(panel)]).toEqual([version, 'Regel 1: padding, kan niet; weggelaten', 'Regel 2: font-size, kan niet; weggelaten']);
    }
  });

  test('a theme with CSS of version 1 stays in version 1, whatever is typed', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    expect(messages(panel)).toEqual(['Regel 3: opacity, kan niet; weggelaten', 'Regel 4: position, kan niet; weggelaten']);
    await typed(panel, `${OLD}\n::part(tile-backdrop) { background: red }`);
    expect(previews.at(-1)!.file.css!.version).toBe(1);
    expect(messages(panel).at(-1)).toBe('Regel 6: ::parttile-backdrop), alleen ::part() met een onderdeel van de lijst');
  });

  test('CSS that is cut and put back, or taken away and undone in the field, keeps its version; what is written in its place is new', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    await typed(panel, '');
    expect(previews.at(-1)!.file.css).toBeUndefined();
    await typed(panel, OLD);
    expect(previews.at(-1)!.file.css).toEqual({ version: 1, text: OLD });
    await typed(panel, '');
    await typed(panel, '::part(tile) { color: red }');
    expect(previews.at(-1)!.file.css!.version).toBe(2);
    await typed(panel, '');
    await typed(panel, OLD);
    expect(previews.at(-1)!.file.css).toEqual({ version: 1, text: OLD });
  });

  test('moving to version 2 first shows which lines start to work, and tries it on the dashboard', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    expect(said(panel)).toContain('In versie 2 kan er binnen een tegel, sectie, blikvanger en rustbeeld veel meer. De tekst blijft gelijk.');
    await click(panel, MOVE);
    expect(previews).toEqual([{ file: { ...withCss(OLD, 2), values: {} }, cssFrom: 'house' }]);
    expect(said(panel)).toContain('Deze regels gaan dan werken:');
    expect(all(panel, '.new-lines li').map((line) => [...line.children].map((part) => part.textContent))).toEqual([['3', '  opacity: .5;']]);
    // what the newest version still leaves out is said of the try-out
    expect(messages(panel)).toEqual(['Regel 4: position: fixed, kan niet, ook niet binnen de doos']);
    // nothing changes under the question
    expect(area(panel).readOnly).toBe(true);
    expect(steps(panel).map((button) => button.disabled)).toEqual([true, true]);
    expect(all(panel, 'li.row mh-button').every((button) => (button as HTMLElement & { disabled: boolean }).disabled)).toBe(true);
    const group = inside(panel, '[role="group"][aria-labelledby]');
    const name = group.getAttribute('aria-labelledby')!.split(' ').map((id) => group.querySelector(`#${id}`)!.textContent!.trim());
    expect(name).toEqual(['In versie 2 kan er binnen een tegel, sectie, blikvanger en rustbeeld veel meer. De tekst blijft gelijk.', 'Deze regels gaan dan werken:']);
  });

  test('not moving puts everything back as it was; going back to all values is not moving either', async () => {
    const file = withCss(OLD);
    for (const no of ['Niet overzetten', 'Terug naar alle waarden']) {
      const panel = await css({ file });
      const previews = previewsOf(panel);
      await click(panel, MOVE);
      await click(panel, no);
      expect(previews.at(-1)).toEqual({ file: { ...file, values: {} }, cssFrom: 'house' });
      if (no === 'Terug naar alle waarden') await click(panel, 'Eigen CSS');
      expect([area(panel).value, area(panel).readOnly, byText(panel, 'mh-button', MOVE) !== undefined, steps(panel)[0]!.disabled]).toEqual([OLD, false, true, true]);
      expect(messages(panel)).toHaveLength(2);
      panel.remove();
    }
  });

  test('moving changes the number and not one letter of the text; it can be undone and done again', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    await click(panel, MOVE);
    await click(panel, 'Overzetten');
    expect(previews.at(-1)!.file.css).toEqual({ version: 2, text: OLD });
    expect([area(panel).value, area(panel).readOnly, byText(panel, 'mh-button', MOVE)]).toEqual([OLD, false, undefined]);
    await step(panel, 'undo');
    expect(previews.at(-1)!.file.css).toEqual({ version: 1, text: OLD });
    expect(byText(panel, 'mh-button', MOVE)).toBeDefined();
    await step(panel, 'redo');
    expect(previews.at(-1)!.file.css).toEqual({ version: 2, text: OLD });
    // what is typed after it is a step of its own
    await typed(panel, `${OLD} `);
    await step(panel, 'undo');
    expect(previews.at(-1)!.file.css).toEqual({ version: 2, text: OLD });
  });

  test('a text of version 1 that has nothing more to gain says so', async () => {
    const panel = await css({ file: withCss('::part(tile) { color: red }') });
    await click(panel, MOVE);
    expect(said(panel)).toContain('Er gaan geen regels bij werken.');
    expect([said(panel).includes('Deze regels gaan dan werken:'), all(panel, '.new-lines li')]).toEqual([false, []]);
  });

  test('a line that starts to work for one of its parts is shown, also where it is still left out for another', async () => {
    const panel = await css({ file: withCss('::part(tile),\n::part(tile-icon) {\n  opacity: .5;\n}') });
    await click(panel, MOVE);
    expect(said(panel)).not.toContain('Er gaan geen regels bij werken.');
    expect(all(panel, '.new-lines li').map((line) => [...line.children].map((part) => part.textContent))).toEqual([['3', '  opacity: .5;']]);
    expect(messages(panel)).toHaveLength(1);
  });

  test('what was typed just before counts before it is moved', async () => {
    const panel = await css({ file: withCss('::part(tile) { color: red }') });
    const previews = previewsOf(panel);
    area(panel).value = OLD;
    area(panel).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await click(panel, MOVE);
    await click(panel, 'Overzetten');
    expect(previews.at(-1)!.file.css).toEqual({ version: 2, text: OLD });
    await vi.advanceTimersByTimeAsync(300);
    expect(previews.at(-1)!.file.css).toEqual({ version: 2, text: OLD });
  });

  test('undo and redo show the text that holds then, also what was typed just before', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    await typed(panel, '::part(tile) { color: red }');
    await step(panel, 'undo');
    expect([area(panel).value, previews.at(-1)!.file.css!.text]).toEqual([OLD, OLD]);
    await step(panel, 'redo');
    expect([area(panel).value, previews.at(-1)!.file.css!.text]).toEqual(['::part(tile) { color: red }', '::part(tile) { color: red }']);
    await step(panel, 'undo');
    area(panel).value = 'body {}';
    area(panel).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await settle(panel);
    await step(panel, 'undo');
    await vi.advanceTimersByTimeAsync(300);
    await settle(panel);
    expect([area(panel).value, previews.at(-1)!.file.css!.text]).toEqual([OLD, OLD]);
    await step(panel, 'redo');
    expect(area(panel).value).toBe('body {}');
  });

  test('the keyboard goes to the question, back to where it was asked, and after a yes to undoing it', async () => {
    const panel = await css({ file: withCss(OLD) });
    await click(panel, MOVE);
    expect(panel.shadowRoot!.activeElement).toBe(byText(panel, 'mh-button', 'Niet overzetten'));
    await click(panel, 'Niet overzetten');
    expect(panel.shadowRoot!.activeElement).toBe(byText(panel, 'mh-button', MOVE));
    await click(panel, MOVE);
    await click(panel, 'Overzetten');
    expect(panel.shadowRoot!.activeElement).toBe(steps(panel)[0]);
  });

  test('the keyboard comes along to the step for own CSS, at its beginning, and goes back to where it came from', async () => {
    const panel = await css({ file: withCss(OLD) });
    await settle(panel);
    expect(panel.shadowRoot!.activeElement).toBe(byText(panel, 'mh-button', 'Terug naar alle waarden'));
    await click(panel, 'Terug naar alle waarden');
    expect(panel.shadowRoot!.activeElement).toBe(byText(panel, 'mh-button', 'Eigen CSS'));
  });

  test('what was typed just before the step is left is kept with the theme', async () => {
    const panel = await css();
    area(panel).value = '::part(tile) { color: red }';
    area(panel).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await click(panel, 'Terug naar alle waarden');
    const saved = record<ValuesSave>(panel, 'look-save');
    byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
    expect(saved[0]!.file.css).toEqual({ version: 2, text: '::part(tile) { color: red }' });
  });

  test('undoing with the keyboard while it is asked is not moving', async () => {
    const panel = await css({ file: withCss(OLD) });
    const previews = previewsOf(panel);
    await click(panel, MOVE);
    byText(panel, 'mh-button', 'Niet overzetten').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, composed: true, cancelable: true }));
    await settle(panel);
    expect([previews.at(-1)!.file.css, byText(panel, 'mh-button', MOVE) !== undefined]).toEqual([{ version: 1, text: OLD }, true]);
  });

  // ----- files of the house in it -----

  const INSERT = 'Invoegen uit Bestanden';
  const seen = async (panel: MhAllValues) => { await vi.advanceTimersByTimeAsync(20); await settle(panel); };
  /** Chooses this in the window with the files, opened by the button. */
  const insert = async (panel: MhAllValues, ref: string | null, button = INSERT) => {
    const asked: PickFileDetail[] = [];
    panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); }, { once: true });
    byText(panel, 'mh-button', button).click();
    asked[0]!.done(ref);
    await seen(panel);
    return asked.map(({ kind }) => kind);
  };
  const pictures = () => fakeFiles([{ name: 'zon', kind: 'icon' }, { name: 'meer', aliases: ['avondmeer'] }, { name: 'strand' }, { name: 'gloed', noTile: true }]);

  test('a picture from the files comes where the cursor is, in place of what is selected; without a cursor at the end', async () => {
    const panel = await css({ file: withCss('::part(page) { background:  }', 2), files: filesContext(pictures()) });
    const previews = previewsOf(panel);
    expect(await insert(panel, null)).toEqual(['picture']);
    expect(previews).toEqual([]);
    area(panel).focus();
    area(panel).setSelectionRange(27, 27);
    byText(panel, 'mh-button', INSERT).focus();
    await insert(panel, 'asset:zon');
    const text = '::part(page) { background: url("asset:zon") }';
    expect([area(panel).value, previews.at(-1)!.file.css]).toEqual([text, { version: 2, text }]);
    // on with typing, behind what came in
    expect([panel.shadowRoot!.activeElement, area(panel).selectionStart, area(panel).selectionEnd]).toEqual([area(panel), 43, 43]);
    area(panel).setSelectionRange(27, 43);
    await insert(panel, 'asset:meer');
    expect(area(panel).value).toBe('::part(page) { background: url("asset:meer") }');
    const untouched = await css({ file: withCss('::part(page) { background:', 2), files: filesContext(pictures()) });
    area(untouched).setSelectionRange(0, 0);
    await insert(untouched, 'asset:zon');
    expect(area(untouched).value).toBe('::part(page) { background:url("asset:zon")');
  });

  test('a picture that comes in is one step to undo, apart from what was typed before and after it', async () => {
    const panel = await css({ files: filesContext(pictures()) });
    area(panel).value = '/* sun */ ';
    area(panel).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await insert(panel, 'asset:zon');
    await typed(panel, `${area(panel).value};`);
    const texts: string[] = [];
    for (let i = 0; i < 3; i += 1) { await step(panel, 'undo'); texts.push(area(panel).value); }
    expect(texts).toEqual(['/* sun */ url("asset:zon")', '/* sun */ ', '']);
    expect(steps(panel)[0]!.disabled).toBe(true);
  });

  test('a picture chosen after the step for own CSS was left changes nothing', async () => {
    const panel = await css({ file: withCss('::part(page) { background: red }', 2), files: filesContext(pictures()) });
    const previews = previewsOf(panel);
    const asked: PickFileDetail[] = [];
    panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
    byText(panel, 'mh-button', INSERT).click();
    await click(panel, 'Terug naar alle waarden');
    asked[0]!.done('asset:zon');
    await seen(panel);
    expect(previews).toEqual([]);
  });

  const LETTER = 'Kies een letter';
  const withLetters = () => filesContext(fakeFiles([{ name: 'zon', kind: 'icon' }, { name: 'retro', kind: 'font', aliases: ['oud'] }, { name: 'krul', kind: 'font' }]));

  test('a letter from the files comes in the fonts the cursor is in, or as a line of its own anywhere else', async () => {
    const panel = await css({ file: withCss('::part(hero-title) {  }', 2), files: withLetters() });
    area(panel).focus();
    area(panel).setSelectionRange(21, 21);
    expect(await insert(panel, 'asset:retro', LETTER)).toEqual(['font']);
    expect([area(panel).value, area(panel).selectionStart, messages(panel)]).toEqual(['::part(hero-title) { font-family: "asset:retro"; }', 48, ['Alles wordt gebruikt.']]);
    area(panel).setSelectionRange(47, 47);
    await typed(panel, area(panel).value.replace('"asset:retro"', '"asset:retro", , serif'));
    area(panel).setSelectionRange(49, 49);
    await insert(panel, 'asset:krul', LETTER);
    expect([area(panel).value, messages(panel)]).toEqual(['::part(hero-title) { font-family: "asset:retro", "asset:krul", serif; }', ['Alles wordt gebruikt.']]);
    await step(panel, 'undo');
    expect(area(panel).value).toBe('::part(hero-title) { font-family: "asset:retro", , serif; }');
  });

  test('a letter can be chosen where a picture can, and one that is not in the files is named with its line', async () => {
    const has = (panel: MhAllValues) => byText(panel, 'mh-button', LETTER) !== undefined;
    const files = withLetters();
    expect([has(await css({ file: withCss(OLD), files })), has(await css({ files })), has(await css({ file: withCss(OLD, 3), files })), has(await css())]).toEqual([false, true, false, false]);
    const panel = await css({ file: withCss('::part(hero-title) {\n  font-family: "asset:oud", serif;\n}\n::part(tile-name) { font-family: "asset:zon" }', 2), files });
    expect(messages(panel)).toEqual(['Regel 4: asset:zon, dit lettertype staat niet in Bestanden']);
  });

  test('files are for CSS of version 2: with the first there is a word of that above moving it, and nothing where the CSS is of a newer app or the page has no files', async () => {
    const WORD = 'Bestanden werken in CSS van versie 2.';
    const says = (panel: MhAllValues) => [byText(panel, 'mh-button', INSERT) !== undefined, said(panel).includes(WORD)];
    const files = filesContext(pictures());
    const old = await css({ file: withCss(OLD), files });
    expect(says(old)).toEqual([false, true]);
    expect(byText(old, 'mh-button', MOVE).parentElement!.textContent).toContain(WORD);
    await click(old, MOVE);
    expect(says(old)).toEqual([false, false]);
    await click(old, 'Overzetten');
    expect(says(old)).toEqual([true, false]);
    expect(says(await css({ files }))).toEqual([true, false]);
    expect(says(await css({ file: withCss(OLD, 3), files }))).toEqual([false, false]);
    for (const none of [undefined, filesContext(createNoFiles())]) {
      expect(says(await css({ file: withCss(OLD), files: none }))).toEqual([false, false]);
      expect(says(await css({ files: none }))).toEqual([false, false]);
    }
  });

  test('a file that is not there is named with its line; one that may not lie on a tile only there, and one that is on its way, or that the safe look keeps off, is there', async () => {
    const text = '::part(page) { background: url("asset:avondmeer") }\n::part(tile-backdrop) {\n  background-image: url("asset:gloed");\n  mask-image: url("asset:zon") }\n::part(section) { background: url("asset:gloed") }\n::part(hero) { background: url("asset:weg") }';
    const source = pictures();
    source.address.mockReturnValue(null);
    const files = filesContext(source, () => true);
    const panel = await css({ file: withCss(text, 2), files });
    const missing = () => messages(panel).filter((line) => line.includes('asset:'));
    expect(missing()).toEqual(['Regel 3: asset:gloed, dit bestand is er niet', 'Regel 6: asset:weg, dit bestand is er niet']);
    // not known yet what there is: then nothing is missing
    source.put([]);
    source.say({ why: 'wait' });
    panel.files = { ...files };
    await settle(panel);
    expect(missing()).toEqual([]);
    source.say({ why: null });
    panel.files = { ...files };
    await settle(panel);
    expect(missing()).toHaveLength(5);
  });

  test('more than one large photo at once is advised against, with how many; one, icons and the small ones on tiles are fine', async () => {
    const many = (panel: MhAllValues) => messages(panel).filter((line) => line.includes('grote foto')).map((line) => Number(/\d+/.exec(line)![0]));
    const on = (part: string, name: string) => `::part(${part}) { background-image: url("asset:${name}") }`;
    const own = (photos: Record<string, Record<string, string>>, ...rules: string[]) => ({ ...withCss(rules.join('\n'), 2), values: photos });
    const cases: [ThemeFile, number[]][] = [
      [own({}, on('page', 'meer')), []],
      [own({}, on('page', 'meer'), on('section', 'zon'), on('tile-backdrop', 'strand')), []],
      // the same one twice, also by a name of before
      [own({}, on('page', 'meer'), on('rest', 'avondmeer')), []],
      [own({}, on('page', 'meer'), on('section-backdrop', 'strand')), [2]],
      [own({}, on('page', 'meer'), on('hero', 'strand'), on('rest', 'gloed'), on('section', 'weg')), [3]],
      [own({ both: { 'page-photo': 'asset:strand' } }, on('section', 'meer')), [2]],
      [own({ both: { 'page-photo': 'asset:avondmeer' } }, on('section', 'meer')), []],
      // never both at once: by day this one, at night that one
      [own({ light: { 'page-photo': 'asset:strand' }, dark: { 'page-photo': 'asset:gloed' } }, on('section', 'meer')), [2]],
      [own({ both: { 'page-photo': 'asset:weg' } }, on('section', 'meer')), []],
      [own({ both: { 'page-photo': 'asset:strand' } }, on('section', 'zon')), []],
    ];
    for (const [file, wanted] of cases) expect([file.css!.text, file.values, many(await css({ file, files: filesContext(pictures()) }))]).toEqual([file.css!.text, file.values, wanted]);
    // it holds nothing back
    const panel = await css({ file: cases[3]![0], files: filesContext(pictures()) });
    await click(panel, 'Terug naar alle waarden');
    expect(byText(panel, 'mh-button', 'Bewaren als mijn thema')).toBeDefined();
  });

  test('a whole style is made with a sun out of the files in place of the ones written into it', async () => {
    // as it was before its sun was a file
    const retro = readFileSync('smoke/fixtures/box/retro.css', 'utf8').replaceAll('url("asset:sunburst")', 'url("data:image/svg+xml,%3Csvg%20xmlns=%22http%3A//www.w3.org/2000/svg%22/%3E")');
    expect(retro.match(/url\("data:/g)!.length).toBeGreaterThan(2);
    const panel = await css({ file: withCss(retro, 2), files: filesContext(pictures()) });
    const before = messages(panel);
    area(panel).focus();
    for (;;) {
      const written = /url\("data:[^"]*"\)/.exec(area(panel).value);
      if (!written) break;
      area(panel).setSelectionRange(written.index, written.index + written[0].length);
      await insert(panel, 'asset:zon');
    }
    const text = area(panel).value;
    expect([text.match(/url\("asset:zon"\)/g)!.length, text.replaceAll('url("asset:zon")', '')]).toEqual([retro.match(/url\("data:/g)!.length, retro.replace(/url\("data:[^"]*"\)/g, '')]);
    expect(messages(panel)).toEqual(before);
  });

  test('CSS that makes plain tiles look like an alarm in version 2 is said to while it is tried', async () => {
    const FAKE = 'Gewone tegels lijken nu op een alarm';
    const panel = await css({ file: withCss('::part(tile-backdrop) { background: #ffdad6 }') });
    expect(said(panel)).not.toContain(FAKE);
    await click(panel, MOVE);
    // with the question itself, for the eye and for a screen reader; not once more below it
    const group = inside(panel, '[role="group"][aria-labelledby]');
    expect(group.getAttribute('aria-labelledby')!.split(' ').map((id) => group.querySelector(`#${id}`)!.textContent!.trim())[1]).toBe(`${FAKE}, of iets op een plattegrond. Kies daar een andere kleur.`);
    expect(said(panel).split(FAKE)).toHaveLength(2);
    await click(panel, 'Niet overzetten');
    expect(said(panel)).not.toContain(FAKE);
  });

  test('CSS of someone else stays theirs when it is moved, and only what works without permission is said to start; once changed here it is the house’s, and undone theirs again', async () => {
    const text = '::part(tile) { box-shadow: 0 0 4px red }\n::part(tile kind-light) { color: red }\n::part(tile-name) { opacity: .5 }';
    const numbers = (panel: MhAllValues) => all(panel, '.new-lines li').map((line) => line.children[0]!.textContent);
    const panel = await css({ file: withCss(text), cssFrom: 'other' });
    const previews = previewsOf(panel);
    await click(panel, MOVE);
    expect([previews.at(-1)!.file.css!.version, previews.at(-1)!.cssFrom, numbers(panel)]).toEqual([2, 'other', ['2']]);
    await click(panel, 'Overzetten');
    expect([previews.at(-1)!.file.css!.version, previews.at(-1)!.cssFrom]).toEqual([2, 'other']);
    await step(panel, 'undo');
    await typed(panel, `${text} `);
    expect(previews.at(-1)!.cssFrom).toBe('house');
    await click(panel, MOVE);
    expect([previews.at(-1)!.cssFrom, numbers(panel)]).toEqual(['house', ['2', '3']]);
    await click(panel, 'Niet overzetten');
    await step(panel, 'undo');
    expect([previews.at(-1)!.file.css, previews.at(-1)!.cssFrom]).toEqual([{ version: 1, text }, 'other']);
  });

  test('CSS of a newer app is only read: its text and its number stay, also when something else of the theme changes', async () => {
    const newer = withCss(OLD, 3);
    const panel = await css({ file: newer });
    const previews = previewsOf(panel);
    expect(said(panel)).toContain('Deze CSS is gemaakt met een nieuwere versie en is hier alleen te lezen.');
    expect([area(panel).value, area(panel).readOnly, byText(panel, 'mh-button', MOVE), byText(panel, 'mh-button', 'Invoegen')]).toEqual([OLD, true, undefined, undefined]);
    await typed(panel, 'body {}');
    expect(previews).toEqual([]);
    await click(panel, 'Terug naar alle waarden');
    change(all(panel, 'mh-choice-group')[0]!, { value: 'leeg' });
    expect(previews.at(-1)!.file).toMatchObject({ base: 'leeg', css: { version: 3, text: OLD } });
    const saved = record<ValuesSave>(panel, 'look-save');
    byText(panel, 'mh-button', 'Bewaren als mijn thema').click();
    expect(saved[0]!.file.css).toEqual({ version: 3, text: OLD });
  });

  test('the parts of version 2: which are inside the box, and the kinds of tiles there are', async () => {
    const panel = await css();
    const listed = (heading: string) => [...byText(panel, 'section', heading).querySelectorAll('li.row')].map((row) => [row.querySelector('.label span')!.textContent, row.querySelector('code')!.textContent] as const);
    const [boxes, inner] = [listed('Onderdelen'), listed('Binnen de doos')];
    expect([...boxes, ...inner].map(([, name]) => name).sort()).toEqual([...PART_NAMES].sort());
    for (const name of ['page', 'tile', 'section', 'hero', 'rest', 'greeting', 'slider', 'flow']) expect([name, boxes.some((row) => row[1] === name)]).toEqual([name, true]);
    expect(inner.slice(0, 9)).toEqual([
      ['Het pictogram van een tegel', 'tile-icon'], ['De naam op een tegel', 'tile-name'], ['De staat op een tegel', 'tile-state'], ['De waarde op een tegel', 'tile-value'],
      ['De binnenkant van een tegel', 'tile-inside'], ['De achtergrond binnen een tegel', 'tile-backdrop'], ['Pictogram en tekst van een tegel samen', 'tile-head'],
      ['De tekst van een tegel', 'tile-text'], ['De plek van de schuif en knoppen op een tegel', 'tile-controls'],
    ]);
    for (const [words, name] of [...boxes, ...inner]) expect([name, words!.startsWith('css.')]).toEqual([name, false]);
    expect(said(panel)).toContain('Soorten tegels: kind-light (Lamp), kind-switch (Schakelaar), ');
    expect(said(panel)).toContain('Van een widget (kind-widget) die iets laat zien, tekent eigen CSS de hele binnenkant; ');
    for (const name of KIND_STATES) expect(said(panel)).toContain(`${name} (`);
    expect([said(panel).includes('css.kind.'), said(panel).includes('Blikvanger')]).toEqual([false, false]);
    all(panel, 'mh-button').find((button) => button.getAttribute('label') === 'Invoegen: tile-backdrop')!.click();
    await settle(panel);
    expect(area(panel).value).toBe('::part(tile-backdrop) {\n  \n}\n');
  });

  test('the colour of a light the theme has a place for is among them, to read and not to dress', async () => {
    const named = (panel: HTMLElement): (string | null)[] => all(panel, 'li.row code').map((code) => code.textContent).filter((name) => name!.startsWith('--'));
    const panel = await css();
    expect(named(panel)).toEqual([]);
    const plain = panel.shadowRoot!.innerHTML;
    panel.lamps = [];
    await settle(panel);
    expect(panel.shadowRoot!.innerHTML).toBe(plain);
    panel.lamps = ['sfeerlamp', 'lamp_bij_bank'];
    await settle(panel);
    expect(named(panel)).toEqual(['--live-lamp-sfeerlamp', '--live-lamp-lamp-bij-bank']);
    const row = all(panel, 'li.row').find((one) => one.textContent!.includes('--live-lamp-sfeerlamp'))!;
    expect(row.textContent).toContain('De kleur van een lamp in dit thema; alleen om te lezen');
    expect(row.querySelector('mh-button')).toBeNull();
    // the first version cannot read it
    const old = await css({ file: withCss(OLD) });
    old.lamps = ['sfeerlamp'];
    await settle(old);
    expect(named(old)).toEqual([]);
  });

  test('of version 1 there is one list, and no word of a box or of kinds', async () => {
    const panel = await css({ file: withCss(OLD) });
    expect(said(panel)).not.toContain('Binnen de doos');
    expect(said(panel)).not.toContain('Soorten tegels');
    await click(panel, MOVE);
    expect(said(panel)).toContain('Binnen de doos');
    await click(panel, 'Niet overzetten');
    expect(all(panel, 'li.row code').map((code) => code.textContent)).toEqual([...PART_NAMES_1]);
  });

  // ----- what was found when the insides were measured -----

  test('what did not fit inside a box is told per kind, once, also of the hero and of text that is only hard to read', async () => {
    const found = [
      { kind: 'light', found: 'outside' }, { kind: 'light', found: 'outside' }, { kind: 'hero', found: 'small' }, { kind: 'sensor', found: 'low' }, { kind: 'cover', found: 'ok' },
    ];
    const panel = await css({ file: withCss('::part(tile-backdrop) { background: red }\n::part(tile) { position: fixed }', 2), found });
    expect(messages(panel)).toEqual([
      'Regel 2: position: fixed, kan niet, ook niet binnen de doos',
      'Bij Lamp valt de bediening buiten de doos; die doos blijft gewoon',
      'Bij Blikvanger is de bediening te klein om te raken; die doos blijft gewoon',
      'Bij Sensor is de tekst slecht te lezen',
    ]);
    expect(said(panel)).not.toContain('Alles wordt gebruikt.');
    panel.found = [];
    await typed(panel, '::part(tile-backdrop) { background: red }');
    expect(messages(panel)).toEqual(['Alles wordt gebruikt.']);
    panel.found = [{ kind: 'guard', found: 'over-state' }, { kind: 'media', found: 'over-control' }, { kind: 'tank', found: 'unreadable' }];
    await settle(panel);
    expect(messages(panel)).toEqual([
      'Bij Slot, garagedeur of alarm ligt bediening over de echte stand; die doos blijft gewoon',
      'Bij Muziek en tv ligt bediening over andere bediening; die doos blijft gewoon',
      'Bij Tank is de tekst niet te lezen; die doos blijft gewoon',
    ]);
  });

  test('a kind a newer version measured is told by its own name', async () => {
    const panel = await css({ file: withCss('::part(tile) { color: red }', 2), found: [{ kind: 'sauna', found: 'small' }] });
    expect(messages(panel)).toEqual(['Bij sauna is de bediening te klein om te raken; die doos blijft gewoon']);
  });

  // ----- the line around every box -----

  test('showing the boxes is asked with a switch, and ends with the step for own CSS', async () => {
    const panel = await css();
    const shown = record<{ on: boolean }>(panel, 'values-boxes');
    const toggle = () => all(panel, 'mh-switch').find((item) => (item as HTMLElement & { label: string }).label === 'Toon de dozen') as HTMLElement & { checked: boolean };
    expect([toggle().checked, said(panel).includes('Een stippellijn om elke doos, alleen op dit scherm')]).toEqual([false, true]);
    change(toggle(), { checked: true });
    await settle(panel);
    expect([toggle().checked, shown]).toEqual([true, [{ on: true }]]);
    change(toggle(), { checked: false });
    change(toggle(), { checked: true });
    await click(panel, 'Terug naar alle waarden');
    expect(shown.map(({ on }) => on)).toEqual([true, false, true, false]);
    await click(panel, 'Eigen CSS');
    expect(toggle().checked).toBe(false);
    await click(panel, 'Terug naar alle waarden');
    expect(shown).toHaveLength(4);
  });
});

// ----- the panel around it -----

test('the panel passes on what was found and whether the boxes are shown, and hides them when the editor goes away', async () => {
  const ways: [string, (panel: MhThemePanel, editor: MhAllValues) => void][] = [
    ['back', (panel) => inside(panel, 'mh-sheet').dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }))],
    ['closed', (panel) => { panel.open = false; }],
    ['saved', (_panel, own) => own.dispatchEvent(new CustomEvent('look-save', { detail: {}, bubbles: true, composed: true }))],
    ['discarded', (_panel, own) => own.dispatchEvent(new CustomEvent('values-discard', { bubbles: true, composed: true }))],
  ];
  for (const [way, go] of ways) {
    const found = [{ kind: 'light', found: 'small' }] as const;
    const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets, found });
    const shown = record<{ on: boolean }>(panel, 'look-boxes');
    const outside = record(panel, 'values-boxes');
    byText(panel, 'mh-button', 'Alle waarden').click();
    await settle(panel);
    const own = inside(panel, 'mh-all-values') as MhAllValues;
    expect(own.found).toBe(found);
    own.dispatchEvent(new CustomEvent('values-boxes', { detail: { on: true }, bubbles: true, composed: true }));
    expect([way, shown]).toEqual([way, [{ on: true }]]);
    go(panel, own);
    await settle(panel);
    await settle(panel);
    expect([way, shown, outside]).toEqual([way, [{ on: true }, { on: false }], []]);
    panel.remove();
  }
});

test('a panel whose editor never showed the boxes says nothing of them', async () => {
  const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook('edit'), presets: rustigExpressive.color.presets });
  const shown = record(panel, 'look-boxes');
  byText(panel, 'mh-button', 'Alle waarden').click();
  await settle(panel);
  panel.open = false;
  await settle(panel);
  await settle(panel);
  expect(shown).toEqual([]);
});

test('a try-out of version 2 goes to the dashboard as it is', async () => {
  const panel = await mount<MhThemePanel>('mh-theme-panel', { open: true, look: { ...panelLook('edit'), themes: [withCss('::part(tile-name) { opacity: .5 }'), ...BUILT_IN] }, presets: rustigExpressive.color.presets });
  const previews = record<{ file: ThemeFile | null; cssFrom?: string }>(panel, 'look-preview');
  byText(panel, 'mh-button', 'Alle waarden').click();
  await settle(panel);
  const own = inside(panel, 'mh-all-values') as MhAllValues;
  await settle(own);
  byText(own, 'mh-button', 'Eigen CSS').click();
  await settle(own);
  byText(own, 'mh-button', 'Overzetten naar versie 2').click();
  expect(previews.at(-1)).toMatchObject({ file: { css: { version: 2, text: '::part(tile-name) { opacity: .5 }' } }, cssFrom: 'house' });
});

describe('pointing at the dashboard while own CSS is written', () => {
  let page: Drawn;
  let narrow = false;
  beforeEach(() => {
    page = atPlaces();
    narrow = false;
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: narrow && query === '(width < 600px)', addEventListener: () => {}, removeEventListener: () => {} }));
  });
  afterEach(() => { page.stop(); vi.unstubAllGlobals(); });

  const byName = (panel: Element, name: string) => panel.shadowRoot!.querySelector<HTMLElement>(name);
  const words = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

  /** The page of an app: a section with a tile that is on and one that is off, and beside it the window of the theme at its own CSS. */
  async function open(text = '', version = 2) {
    const app = page.box(null, 'x-app', [0, 0, 1000, 800], { shadow: true });
    const board = page.box(app, 'x-board', [0, 0, 1000, 800], { shadow: true });
    const ground = page.box(board, 'div', [0, 0, 1000, 800]);
    const section = page.box(ground, 'section', [20, 100, 600, 400], { part: 'section' });
    const lamp = page.box(section, 'div', [40, 140, 200, 80], { part: 'tile on wide kind-light' });
    const name = page.box(lamp, 'span', [100, 160, 80, 20], { part: 'tile-name on' });
    const plug = page.box(section, 'div', [260, 140, 200, 80], { part: 'tile off kind-switch' });
    const own: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-00000000000000d1', name: 'Mijn', ...(text ? { css: { version, text } } : {}) };
    const look = { ...panelLook('edit'), device: { ...panelLook('edit').device, theme: own.id }, themes: [...BUILT_IN, own] };
    const theme = document.createElement('mh-theme-panel') as MhThemePanel;
    Object.assign(theme, { open: true, look, presets: rustigExpressive.color.presets });
    app.shadowRoot!.append(theme);
    await settle(theme);
    page.place(theme, [0, 0, 1000, 800]);
    byText(theme, 'mh-button', 'Alle waarden').click();
    await settle(theme);
    const panel = theme.shadowRoot!.querySelector('mh-all-values')!;
    await settle(panel);
    byText(panel, 'mh-button', 'Eigen CSS').click();
    await settle(panel);
    page.place(theme.shadowRoot!.querySelector('mh-sheet')!.panel!, [700, 0, 300, 800]);
    const point = () => byName(panel, 'mh-point-at') as HTMLElement & { label: string; detail: string; rect: unknown; updateComplete: Promise<unknown> } | null;
    const button = () => byName(panel, '.point');
    return {
      app, theme, panel, lamp, name, plug, ground, section, point, button,
      field: () => inside<HTMLTextAreaElement>(panel, 'textarea'),
      start: async () => { button()!.click(); await settle(panel); page.place(byName(panel, '.over')!, [0, 0, 700, 800]); await point()!.updateComplete; },
      tap: async (x: number, y: number) => { inside(point()!, '.plane').dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, composed: true })); await settle(panel); await point()?.updateComplete; },
      press: async (name: string) => { key(inside(point()!, '.plane'), name); await settle(panel); await settle(panel); await point()?.updateComplete; },
    };
  }
  const shown = (point: { label: string; detail: string } | null) => point && [point.label, point.detail];

  test('a tap says what a piece is called and what it is now, and nothing on the dashboard hears of it', async () => {
    const { app, theme, panel, lamp, ground, point, start, tap, button } = await open();
    expect(words(button()!)).toBe('Aanwijzen');
    await start();
    const house = ['click', 'pointerdown'].flatMap((type) => [record(lamp, type), record(ground, type)]);
    const out = ['point', 'move', 'choose', 'stop', 'click'].map((type) => record(app, type));
    expect(inside(panel, '.over').style.getPropertyValue('--_to')).toBe('700px');
    await tap(50, 150);
    expect(shown(point())).toEqual(['Onderdeel tile', 'nu ook: on, wide']);
    expect(point()!.rect).toEqual({ x: 40, y: 140, width: 200, height: 80 });
    await tap(300, 150);
    expect(shown(point())).toEqual(['Onderdeel tile', 'nu ook: off']);
    await tap(30, 480);
    expect(shown(point())).toEqual(['Onderdeel section', '']);
    // the page itself has no name here
    await tap(5, 5);
    expect(shown(point())).toEqual(['Dit stuk heeft geen naam in eigen CSS.', '']);
    await tap(5, 5);
    expect([point() !== null, theme.open, house.flat(), out.flat()]).toEqual([true, true, [], []]);
  });

  test('choosing goes to the rule there is, with the cursor in it, and the pointing is over', async () => {
    const text = '::part(tile on) { color: red }\n::part(tile) { border-radius: 0 }\n::part(tile) {}';
    const { panel, point, start, tap, field } = await open(text);
    await start();
    await tap(50, 150);
    inside(point()!, '.label').click();
    await settle(panel);
    await settle(panel);
    const at = text.indexOf('::part(tile) {') + '::part(tile) {'.length;
    expect([point(), field().value, field().selectionStart, field().selectionEnd, panel.shadowRoot!.activeElement]).toEqual([null, text, at, at, field()]);
  });

  test('without a rule for it an empty one is added, with the cursor in it, and a second tap on the same piece chooses it as well', async () => {
    const { panel, point, start, tap, press, field } = await open('::part(section) { color: red }');
    await start();
    await tap(50, 150);
    await tap(60, 155);
    await settle(panel);
    expect([point(), field().value]).toEqual([null, '::part(section) { color: red }\n\n::part(tile) {\n  \n}\n']);
    expect([field().selectionStart, field().value.slice(field().selectionStart), panel.shadowRoot!.activeElement]).toEqual([field().selectionEnd, '\n}\n', field()]);
    await start();
    await tap(110, 165);
    await press('Enter');
    expect(field().value.slice(0, field().selectionStart).split('\n').slice(-2)).toEqual(['::part(tile-name) {', '  ']);
    // one without a name adds nothing
    await start();
    await tap(5, 5);
    const before = field().value;
    await press('Enter');
    expect([point() !== null, field().value]).toEqual([true, before]);
  });

  test('the arrows go along the pieces with a name that are in view, in the order of the page', async () => {
    const { panel, plug, point, start, press } = await open();
    await start();
    const seen: string[] = [];
    for (const name of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowLeft']) {
      await press(name);
      seen.push(point()!.label.replace('Onderdeel ', ''));
    }
    expect(seen).toEqual(['section', 'tile', 'tile-name', 'tile', 'tile', 'tile-name', 'tile', 'section', 'section']);
    // under the window it is not in view
    page.place(plug, [750, 140, 200, 80]);
    for (let step = 0; step < 4; step += 1) await press('ArrowRight');
    expect(point()!.label).toBe('Onderdeel tile-name');
    // a piece that moves, as the page is scrolled, keeps its edge; one that goes has none
    page.place(plug, [260, 40, 200, 80]);
    await press('ArrowRight');
    page.place(plug, [260, 10, 200, 80]);
    window.dispatchEvent(new Event('scroll'));
    await settle(panel);
    expect(point()!.rect).toMatchObject({ x: 260, y: 10 });
    plug.remove();
    window.dispatchEvent(new Event('resize'));
    await settle(panel);
    expect(point()!.rect).toBeNull();
  });

  test('CSS of the first version only hears the names that it knows', async () => {
    const { section, point, start, tap } = await open('::part(tile) { color: red }', 1);
    page.box(section, 'div', [20, 400, 200, 80], { part: 'list' });
    await start();
    await tap(30, 410);
    expect(point()!.label).toBe('Onderdeel section');
  });

  test('Escape and its own button stop, with the focus on that button; the window stays open', async () => {
    const { theme, panel, point, start, press, button } = await open();
    const closed = record(theme, 'close');
    await start();
    expect([words(button()!), inside(panel, '.point mh-icon').getAttribute('name')]).toEqual(['Stoppen met aanwijzen', 'close']);
    await press('Escape');
    expect([point(), panel.shadowRoot!.activeElement, words(button()!), closed]).toEqual([null, button(), 'Aanwijzen', []]);
    await start();
    button()!.click();
    await settle(panel);
    await settle(panel);
    expect([point(), panel.shadowRoot!.activeElement]).toEqual([null, button()]);
  });

  test('it is over with the window, with the step for own CSS, and while a newer version is looked at', async () => {
    const { theme, panel, point, start, button } = await open('::part(tile) { color: red }', 1);
    await start();
    byText(panel, 'mh-button', 'Overzetten naar versie 2').click();
    await settle(panel);
    expect([point(), button()]).toEqual([null, null]);
    byName(panel, '.move-no')!.click();
    await settle(panel);
    await start();
    byName(panel, '.css-back')!.click();
    await settle(panel);
    byName(panel, '.css-open')!.click();
    await settle(panel);
    expect(point()).toBeNull();
    await start();
    theme.open = false;
    await settle(theme);
    await settle(theme);
    expect(theme.shadowRoot!.querySelector('mh-all-values')).toBeNull();
    const again = vi.spyOn(panel, 'requestUpdate');
    window.dispatchEvent(new Event('scroll'));
    expect(again).not.toHaveBeenCalled();
  });

  test('there is no pointing where the window lies over the dashboard, without a dashboard beside it, or where nothing can be written', async () => {
    narrow = true;
    const { panel, button } = await open();
    expect(button()).toBeNull();
    narrow = false;
    panel.requestUpdate();
    await settle(panel);
    expect(button()).not.toBeNull();
    narrow = true;
    button()!.click();
    window.dispatchEvent(new Event('resize'));
    await settle(panel);
    expect([button(), byName(panel, 'mh-point-at')]).toEqual([null, null]);
    narrow = false;
    const alone = await editor();
    byText(alone, 'mh-button', 'Eigen CSS').click();
    await settle(alone);
    expect(byName(alone, '.point')).toBeNull();
    expect((await open('::part(tile) { color: red }', 3)).button()).toBeNull();
  });
});
