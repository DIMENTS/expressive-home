// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { LETTER_STACKS } from '../../../src/theme/letters';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, overPhoto, styleOf } from '../../../src/theme/styles';
import { applyThemeTo } from '../../../src/ui/apply-theme';
import { MhLookPicker, type LookOption } from '../../../src/ui/parts/look-picker';
import type { SeenFile } from '../../../src/files/types';
import { lightMapOf, lightText, shownVeil } from '../../../src/theme/photo-light';
import type { MhBackdrop } from '../../../src/ui/backdrop';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { fakeFiles, filesContext } from '../../helpers/files';
import { SKY_THEME } from '../../../src/theme/starters';
import { key, record } from '../../helpers/mount';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { structure } from '../../helpers/structure';

afterEach(() => { document.body.innerHTML = ''; });

const options = (): LookOption[] => BUILT_IN.map((file) => ({ id: file.id, label: file.name, note: 'Ingebouwd', file, seed: '#3a5ba9', mode: 'light' }));

async function picker(value = 'rustig') {
  applyThemeTo(document.documentElement, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
  const element = document.createElement('mh-look-picker') as MhLookPicker;
  element.options = options();
  element.value = value;
  element.label = 'Stijl';
  document.body.append(element);
  await element.updateComplete;
  return element;
}

const radios = (element: MhLookPicker) => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')];

test('one radio per theme, with its name and note, in a group with a name', async () => {
  const element = await picker('glas');
  expect(element.shadowRoot!.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Stijl');
  expect(radios(element).map((radio) => [radio.getAttribute('aria-label'), radio.getAttribute('aria-checked'), radio.tabIndex])).toEqual([
    ['Rustig, Ingebouwd', 'false', -1], ['Uitbundig, Ingebouwd', 'false', -1], ['Glas, Ingebouwd', 'true', 0], ['Helder, Ingebouwd', 'false', -1],
  ]);
});

test('each little dashboard is drawn with the values of its own theme, not those of the page', async () => {
  const element = await picker();
  const previews = [...element.shadowRoot!.querySelectorAll<HTMLElement>('.preview')];
  expect(previews).toHaveLength(4);
  for (const [index, file] of BUILT_IN.entries()) {
    const tokens = computeLook(styleOf(file), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false);
    for (const name of ['--tile-on-bg', '--page-bg', '--c-primary', '--shape-md', '--section-outline-width']) expect([file.id, name, previews[index]!.style.getPropertyValue(name)]).toEqual([file.id, name, tokens[name]]);
    expect(previews[index]!.getAttribute('aria-hidden')).toBe('true');
  }
  expect(document.documentElement.style.getPropertyValue('--tile-on-bg')).toBe('var(--c-primary-container)');
});

test('a little dashboard carries only the values its parts read, each from its own theme', async () => {
  const element = await picker();
  const readIn = (text: string) => [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]!);
  const styles = MhLookPicker.styles.map((sheet) => sheet.cssText).join('\n');
  for (const [index, file] of BUILT_IN.entries()) {
    const tokens = computeLook(styleOf(file), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false);
    const preview = element.shadowRoot!.querySelectorAll<HTMLElement>('.preview')[index]!;
    const carried = Array.from({ length: preview.style.length }, (_, at) => preview.style.item(at));
    // what its parts read, and what those values read in turn, is there, with the value of its own theme
    const read = readIn(styles).concat(carried.flatMap((name) => readIn(preview.style.getPropertyValue(name)))).filter((name) => name in tokens);
    expect(read.filter((name) => preview.style.getPropertyValue(name) !== tokens[name])).toEqual([]);
    // and not the whole look: setting hundreds of values on every card made the panel slow with many themes
    expect(carried.length).toBeLessThan(Object.keys(tokens).length / 4);
  }
});

test('a card has the letter that comes with the app, and never one of the house', async () => {
  const element = await picker();
  const letterOf = async (both: Record<string, string>): Promise<string> => {
    element.options = [{ ...options()[0]!, file: { ...BUILT_IN[0]!, id: 't-letter', values: { both } } }];
    await element.updateComplete;
    return element.shadowRoot!.querySelector<HTMLElement>('.preview')!.style.getPropertyValue('--font-family');
  };
  expect(await letterOf({})).toBe(LETTER_STACKS.sans);
  expect(await letterOf({ 'pick-letter': 'mono' })).toBe(LETTER_STACKS.mono);
  expect(await letterOf({ 'font-family': 'asset:retro' })).toBe(LETTER_STACKS.sans);
  // the one that is behind it on the page
  expect(await letterOf({ 'pick-letter': 'mono', 'font-family': 'asset:retro', 'font-display': 'asset:uithangbord' })).toBe(LETTER_STACKS.mono);
});

test('arrow keys move and choose, a click chooses, and the choice is told', async () => {
  const element = await picker();
  const told: string[] = [];
  element.addEventListener('change', (event) => told.push((event as CustomEvent<{ value: string }>).detail.value));
  radios(element)[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await element.updateComplete;
  radios(element)[3]!.click();
  await element.updateComplete;
  expect(told).toEqual(['uitbundig', 'helder']);
  expect(radios(element)[3]!.getAttribute('aria-checked')).toBe('true');
});

test('a new colour or light and dark redraws the little dashboards', async () => {
  const element = await picker();
  element.options = options().map((option) => ({ ...option, mode: 'dark' }));
  await element.updateComplete;
  const dark = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3a5ba9', mode: 'dark', density: 'comfortable' }, false);
  expect(element.shadowRoot!.querySelector<HTMLElement>('.preview')!.style.getPropertyValue('--c-surface')).toBe(dark['--c-surface']);
});

// ----- a theme with a photo -----

const { pixels, width, height } = drawn(eveningLake);
const LAKE = lightMapOf(pixels, width, height);
const withPhoto = (values: Record<string, string>): LookOption => ({ ...options()[2]!, id: 'meer', label: 'Meer', file: { ...BUILT_IN[2]!, id: 'meer', values: { both: values } } });
async function pictured(list: LookOption[], files: Partial<SeenFile>[] = [{ name: 'avondmeer' }]) {
  const source = fakeFiles(files, {}, { avondmeer: lightText(LAKE) });
  const element = await picker();
  element.files = filesContext(source);
  element.options = list;
  const settled = async (): Promise<void> => { await new Promise((next) => setTimeout(next)); await element.updateComplete; };
  await element.updateComplete;
  await settled();
  const cards = () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('.preview')];
  return { element, source, settled, cards, behind: (at: number) => cards()[at]!.querySelector('mh-backdrop') as MhBackdrop | null };
}

test('a theme with a photo shows it in its card: the small version, under a veil as strong as on the page', async () => {
  const s = await pictured([...options(), withPhoto({ 'page-photo': 'asset:avondmeer' })]);
  expect(s.cards().map((card) => [card.className, card.querySelector('mh-backdrop') !== null])).toEqual([...Array.from({ length: 4 }, () => ['preview', false]), ['preview pictured over-photo', true]]);
  const own = s.behind(4)!;
  expect([own.free, own.photo, own === s.cards()[4]!.firstElementChild]).toEqual([false, { src: s.source.address(s.source.view().files[0]!.id, 'small'), focus: [50, 50], from: 'theme' }, true]);
  expect(own.photo!.src).toContain('size=small');
  const colours = coloursOn(overPhoto(styleOf(withPhoto({ 'page-photo': 'asset:avondmeer' }).file)), '#3a5ba9', 'light');
  expect(own.veil).toBe(shownVeil(undefined, veilUnder(LAKE, colours, 'page')));
  // in the card itself, and not over the window
  const text = MhLookPicker.styles.map((sheet) => sheet.cssText).join('\n').replace(/\s+/g, ' ');
  expect(text).toMatch(/ \.pictured \{ position: relative; isolation: isolate; \}/);
  expect(text).toMatch(/ \.pictured > mh-backdrop \{ position: absolute; \}/);
});

test('the card of Glass over a photo is drawn as the page is there, and as without one while the house has not that photo', async () => {
  const s = await pictured([withPhoto({ 'page-photo': 'asset:avondmeer' })]);
  const tile = () => s.cards()[0]!.style.getPropertyValue('--tile-bg');
  const [plain, over] = [styleOf(s.element.options[0]!.file), overPhoto(styleOf(s.element.options[0]!.file))].map((style) => coloursOn(style, '#3a5ba9', 'light')['--tile-bg']!) as [string, string];
  expect([plain === over, tile()]).toEqual([false, over]);
  s.element.files = undefined;
  await s.settled();
  expect([tile(), s.cards()[0]!.className]).toEqual([plain, 'preview']);
});

test('a card goes along with light and dark, and with a veil that somebody chose', async () => {
  const s = await pictured([withPhoto({ 'page-photo': 'asset:avondmeer', 'page-veil': '35%' })]);
  expect(s.behind(0)!.veil).toBe(35);
  const auto = withPhoto({ 'page-photo': 'asset:avondmeer' });
  for (const mode of ['light', 'dark'] as const) {
    s.element.options = [{ ...auto, mode }];
    await s.settled();
    expect(s.behind(0)!.veil).toBe(shownVeil(undefined, veilUnder(LAKE, coloursOn(overPhoto(styleOf(auto.file)), '#3a5ba9', mode), 'page')));
  }
  expect(s.source.light).toHaveBeenCalledTimes(1);
});

test('without its photo a card is the plain one', async () => {
  const plain = structure((await pictured([withPhoto({})])).element);
  expect(plain).not.toContain('mh-backdrop');
  expect(structure((await pictured([withPhoto({ 'page-photo': 'asset:avondmeer' })], [])).element)).toBe(plain);
  const s = await pictured([withPhoto({ 'page-photo': 'asset:avondmeer' })]);
  s.element.files = undefined;
  await s.settled();
  expect(structure(s.element)).toBe(plain);
});

test('a photo of which it did not come how light it is, is asked about again when the files are looked at again', async () => {
  const s = await pictured([]);
  s.source.light.mockRejectedValueOnce(new Error('the hub is away'));
  s.element.options = [withPhoto({ 'page-photo': 'asset:avondmeer' })];
  await s.settled();
  expect(s.behind(0)!.veil).toBe(shownVeil(undefined, null));
  s.element.files = { ...s.element.files! };
  await s.settled();
  expect(s.behind(0)!.veil).toBeLessThan(shownVeil(undefined, null));
});

// ----- a theme to begin with -----

const DAY = { values: { 'page-bg': SKY_THEME.live.light!['page-bg']!.colours['day']! } };
const STARTER: LookOption = { id: SKY_THEME.file.id, label: 'Lucht', note: 'Volgt de lucht', file: SKY_THEME.file, seed: '#5aa9e6', mode: 'light', starter: true, live: DAY };
const mine: LookOption = { ...options()[0]!, id: 't-mine000000001', label: 'Avond', note: 'Zelf gemaakt' };
async function withStarter(over: Partial<LookOption> = {}, value = 'rustig') {
  const element = await picker(value);
  element.options = [...options(), { ...STARTER, ...over }, mine];
  await element.updateComplete;
  return { element, told: record<{ id: string }>(element, 'look-starter'), changed: record<{ value: string }>(element, 'change'), card: () => radios(element)[4]! };
}

test('a theme to begin with is a card like the others, marked as one, with what it shows of the sky', async () => {
  const { element, card } = await withStarter();
  expect(radios(element).map((radio) => radio.classList.contains('starter'))).toEqual([false, false, false, false, true, false]);
  expect([card().getAttribute('aria-label'), card().getAttribute('aria-checked')]).toEqual(['Lucht, Volgt de lucht', 'false']);
  const shown = computeLook(styleOf(SKY_THEME.file), { seed: '#5aa9e6', mode: 'light', density: 'comfortable' }, false, DAY);
  const preview = card().querySelector<HTMLElement>('.preview')!;
  for (const name of ['--page-bg', '--tile-on-bg', '--c-primary-container']) expect([name, preview.style.getPropertyValue(name)]).toEqual([name, shown[name]]);
  expect(preview.style.getPropertyValue('--page-bg')).toContain('#9fcbee');
  // the same card without that one is no longer marked
  element.options = [...options(), mine];
  await element.updateComplete;
  expect(element.shadowRoot!.querySelector('.starter')).toBeNull();
});

test('choosing it is told as that, and what is chosen stays until somebody keeps it', async () => {
  const { element, told, changed, card } = await withStarter();
  card().click();
  await element.updateComplete;
  expect([told, changed, element.value, card().getAttribute('aria-checked')]).toEqual([[{ id: SKY_THEME.file.id }], [], 'rustig', 'false']);
  key(card(), 'Enter');
  key(card(), ' ');
  expect(told).toHaveLength(3);
});

test('the arrows go past it without choosing it, for that would keep a theme nobody asked for', async () => {
  const { element, told, changed, card } = await withStarter({}, 'helder');
  key(radios(element)[3]!, 'ArrowRight');
  await element.updateComplete;
  await element.updateComplete;
  expect([told, changed, element.shadowRoot!.activeElement === card()]).toEqual([[], [], true]);
  key(card(), 'ArrowRight');
  await element.updateComplete;
  expect([told, changed]).toEqual([[], [{ value: mine.id }]]);
});

test('one that cannot be chosen says why in its card, and does nothing', async () => {
  const { element, told, card } = await withStarter({ disabled: true, reason: 'Er zijn al 50 thema’s. Verwijder er eerst een.' });
  expect([card().getAttribute('aria-disabled'), card().getAttribute('aria-label')]).toEqual(['true', 'Lucht, Er zijn al 50 thema’s. Verwijder er eerst een.']);
  expect(card().querySelector('.reason')!.textContent).toBe('Er zijn al 50 thema’s. Verwijder er eerst een.');
  expect(card().querySelector('.note')).toBeNull();
  card().click();
  key(card(), 'Enter');
  await element.updateComplete;
  expect([told, element.value]).toEqual([[], 'rustig']);
});

test('without one the cards are built as they were', async () => {
  const element = await picker();
  const plain = structure(element);
  element.options = options().map((option) => ({ ...option, starter: undefined, live: undefined, reason: undefined }));
  await element.updateComplete;
  expect(structure(element)).toBe(plain);
  expect(plain).not.toContain('starter');
});
