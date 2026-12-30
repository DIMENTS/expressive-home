// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/theme-panel';
import type { LookChoose, LookPreview, LookSave, MhThemePanel, PanelLook } from '../../../src/ui/panels/theme-panel';
import type { PanelTemplates } from '../../../src/ui/panels/theme-templates';
import type { MhAllValues } from '../../../src/ui/panels/all-values';
import type { MhStyleStep } from '../../../src/ui/panels/style-step';
import type { MhTemplateKinds } from '../../../src/ui/panels/template-kinds';
import type { MhTemplates } from '../../../src/ui/panels/templates-library';
import { SKY_THEME } from '../../../src/theme/starters';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/parts/dialog';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import type { DeviceLook } from '../../../src/theme/choose';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { fromFileText, fromShareCode, toShareCode } from '../../../src/theme/share-code';
import type { FoundUse } from '../../../src/files/uses';
import { allowCss, noteWrittenCss } from '../../../src/storage/looks-store';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { deep, deepAll, renderedText } from '../../helpers/deep';
import { BY_SKY } from '../../helpers/live-themes';
import { inside, key, mount, record, settle as settled } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';
import { textHouse } from '../../helpers/text-house';
import '../../helpers/shadow-focus';

afterEach(() => { document.body.replaceChildren(); window.localStorage.clear(); });

const avond: ThemeFile = { format: 1, id: 't-aaaaaaaaaaaaaaaa', name: 'Avondlicht', maker: 'noorderlicht', base: 'glas', seed: null, userSeed: true, knobs: { roundness: 'very-round' }, app: '1.1.0' };
const device = (more: Partial<DeviceLook> = {}): DeviceLook => ({ followStyle: true, followMode: true, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false, ...more });
const look = (role: PanelLook['role'], more: Partial<DeviceLook> = {}): PanelLook => ({
  role, device: device(role === 'own' ? { followStyle: false, followMode: false, ...more } : more),
  house: role === 'own' ? null : { theme: 'glas', seed: '#3a5ba9', mode: 'dark' }, themes: [...BUILT_IN, avond],
});
const open = (panelLook: PanelLook, more: Record<string, unknown> = {}) => mount<MhThemePanel>('mh-theme-panel', { open: true, look: panelLook, density: 'comfortable', presets: rustigExpressive.color.presets, ...more });
const picker = (panel: MhThemePanel) => inside(panel, 'mh-look-picker') as HTMLElement & { value: string; disabled: boolean; options: { id: string; label: string }[] };
const groups = (panel: MhThemePanel) => [...panel.shadowRoot!.querySelectorAll('mh-choice-group')] as (HTMLElement & { label: string; value: string })[];
const group = (panel: MhThemePanel, label: string) => groups(panel).find((g) => g.label === label)!;
const change = (element: HTMLElement, detail: unknown) => element.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));
/** What is shown now: the page of one theme has a root of its own. */
const sharing = (panel: HTMLElement) => panel.shadowRoot!.querySelector('mh-share-panel');
const shown = (panel: MhThemePanel): ShadowRoot => sharing(panel)?.shadowRoot ?? panel.shadowRoot!;
const settle = async (panel: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> => {
  await settled(panel);
  await sharing(panel)?.updateComplete;
};
const buttons = (panel: MhThemePanel) => [...shown(panel).querySelectorAll('mh-button')] as HTMLElement[];
const button = (panel: MhThemePanel, text: string) => buttons(panel).find((b) => b.textContent!.trim() === text)!;

test('a device that may edit and follows the house: the house is shown, and what is chosen goes to the house', async () => {
  const panel = await open(look('edit'));
  expect(picker(panel).options.map((o) => o.label)).toEqual(['Rustig', 'Uitbundig', 'Glas', 'Helder', 'Avondlicht']);
  expect(picker(panel).value).toBe('glas');
  expect(group(panel, 'Licht of donker').value).toBe('dark');
  expect(group(panel, 'Voor wie').value).toBe('house');
  const chosen = record<LookChoose>(panel, 'look-choose');
  change(picker(panel), { value: 'uitbundig' });
  change(group(panel, 'Licht of donker'), { value: 'light' });
  change(inside(panel, 'mh-swatch-group'), { seed: '#a6422a' });
  expect(chosen).toEqual([{ target: 'house', theme: 'uitbundig' }, { target: 'house', mode: 'light' }, { target: 'house', seed: '#a6422a' }]);
});

test('a device that may edit with its own choice: it is shown, changes stay on this device, and it can follow the house again', async () => {
  const panel = await open(look('edit', { followStyle: false, followMode: false, theme: 'helder', seed: '#a03b6c', mode: 'light' }));
  expect([picker(panel).value, group(panel, 'Voor wie').value, group(panel, 'Licht of donker').value]).toEqual(['helder', 'device', 'light']);
  expect(panel.shadowRoot!.textContent).toContain('Het huis heeft Glas, donker.');
  const chosen = record<LookChoose>(panel, 'look-choose');
  change(picker(panel), { value: 't-aaaaaaaaaaaaaaaa' });
  expect(chosen).toEqual([{ target: 'device', theme: 't-aaaaaaaaaaaaaaaa' }]);
  const follow = record(panel, 'follow-house');
  button(panel, 'Weer het huis volgen').click();
  expect(follow).toHaveLength(1);
  const targets = record(panel, 'look-target');
  change(group(panel, 'Voor wie'), { value: 'house' });
  expect(targets).toEqual([{ target: 'house' }]);
});

test('a device that may only use: what the house shows, its own roominess and high contrast, nothing more', async () => {
  const panel = await open(look('use'));
  expect(panel.shadowRoot!.textContent).toContain('Dit apparaat volgt het huis.');
  expect([picker(panel).disabled, picker(panel).options.map((o) => o.id)]).toEqual([true, ['glas']]);
  expect(groups(panel).map((g) => g.label)).toEqual(['Weergave']);
  expect(buttons(panel).map((b) => b.textContent!.trim())).toEqual([]);
  const looks = record(panel, 'device-look');
  change(inside(panel, 'mh-switch'), { checked: true });
  expect(looks).toEqual([{ helder: true }]);
});

const helderSwitch = (panel: MhThemePanel) => ([...panel.shadowRoot!.querySelectorAll('mh-switch')] as (HTMLElement & { label: string; checked: boolean })[]).find((s) => s.label === 'Helder: hoog contrast');

test('high contrast can be switched on and off on every device: also when it was switched on while the device could only use', async () => {
  for (const role of ['edit', 'own', 'use'] as const) {
    for (const on of [true, false]) {
      const panel = await open(look(role, { helder: on }));
      const toggle = helderSwitch(panel);
      expect(toggle?.checked, `${role}, ${on ? 'on' : 'off'}`).toBe(on);
      const looks = record(panel, 'device-look');
      change(toggle!, { checked: !on });
      expect(looks, `${role}, ${on ? 'on' : 'off'}`).toEqual([{ helder: !on }]);
      panel.remove();
    }
  }
});

test('a device that may only use, with its own choice from before the update: it says so, and offers to follow the house', async () => {
  const panel = await open(look('use', { fromBefore: true, followStyle: false, followMode: false, seed: '#a6422a', mode: 'dark' }));
  expect(panel.shadowRoot!.textContent).toContain('Eigen keuze van vóór de update: Rustig, donker.');
  expect(picker(panel).options.map((o) => o.id)).toEqual(['rustig']);
  const follow = record(panel, 'follow-house');
  button(panel, 'Voortaan het huis volgen').click();
  expect(follow).toHaveLength(1);
});

test('a browser with its own key, and the example house: everything, without "voor wie"', async () => {
  const panel = await open(look('own', { theme: 'uitbundig', seed: '#6750a4', mode: 'light' }));
  expect(groups(panel).map((g) => g.label)).toEqual(['Licht of donker', 'Weergave']);
  const chosen = record<LookChoose>(panel, 'look-choose');
  change(picker(panel), { value: 'glas' });
  expect(chosen).toEqual([{ target: 'device', theme: 'glas' }]);
});

test('on a phone there is no choice between roomy and compact; elsewhere it is told as density', async () => {
  expect(groups(await open(look('own'), { phone: true })).map((g) => g.label)).toEqual(['Licht of donker', 'Automatisch volgt']);
  const panel = await open(look('own'));
  const told = record(panel, 'density');
  change(group(panel, 'Weergave'), { value: 'compact' });
  expect(told).toEqual([{ density: 'compact' }]);
});

test('adjusting: every knob changes the dashboard at once; save asks a name and keeps it, discard leaves nothing', async () => {
  const panel = await open(look('edit'));
  const previews = record<{ file: ThemeFile | null }>(panel, 'look-preview');
  button(panel, 'Bijstellen').click();
  await settle(panel);
  expect(groups(panel).map((g) => g.label)).toEqual(['Rondheid', 'Kleurkracht', 'Contrast', 'Letter', 'Letterdikte', 'Vlakken', 'Achtergrond']);
  expect(previews.at(-1)!.file).toMatchObject({ base: 'glas', knobs: { surfaces: 'see-through', background: 'gradient' } });
  change(group(panel, 'Rondheid'), { value: 'square' });
  change(group(panel, 'Letterdikte'), { value: '800' });
  expect(previews.at(-1)!.file!.knobs).toMatchObject({ roundness: 'square', weight: 800 });
  const saved = record<{ file: ThemeFile }>(panel, 'look-save');
  const field = inside(panel, 'mh-text-field');
  field.dispatchEvent(new CustomEvent('input', { detail: { value: 'Zee' }, bubbles: true, composed: true }));
  button(panel, 'Bewaren als mijn thema').click();
  expect(saved.map(({ file }) => [file.name, file.base, file.knobs.roundness, file.knobs.weight, /^t-[0-9a-z]{16}$/.test(file.id)])).toEqual([['Zee', 'glas', 'square', 800, true]]);
  expect(previews.at(-1)).toEqual({ file: null });
  await settle(panel);
  button(panel, 'Bijstellen').click();
  await settle(panel);
  button(panel, 'Weggooien').click();
  expect(previews.at(-1)).toEqual({ file: null });
  expect(saved).toHaveLength(1);
});

test('closing the panel while adjusting throws the adjustment away', async () => {
  const panel = await open(look('own'));
  const previews = record<{ file: ThemeFile | null }>(panel, 'look-preview');
  button(panel, 'Bijstellen').click();
  await settle(panel);
  panel.open = false;
  await settle(panel);
  expect(previews.at(-1)).toEqual({ file: null });
});

test('beside the colours there is one out of a photo, for whoever may change something', async () => {
  for (const role of ['own', 'edit'] as const) {
    const panel = await open(look(role));
    const asked = record<{ start: string }>(document.body, 'open-files');
    const photo = button(panel, 'Uit een foto…');
    expect([photo.className, photo.previousElementSibling!.localName]).toEqual(['from-photo', 'mh-swatch-group']);
    photo.click();
    expect(asked).toEqual([{ start: 'photo' }]);
    panel.remove();
  }
  expect((await open(look('use'))).shadowRoot!.querySelector('.from-photo')).toBeNull();
});

test('in the safe look, where no photo is shown, there is no colour out of one, and the files stay in reach', async () => {
  const panel = await open(look('edit'), { safe: true });
  expect(['.from-photo', '.files-open'].map((part) => panel.shadowRoot!.querySelectorAll(part).length)).toEqual([0, 1]);
});

test('the files of the house are a tap away at every step for whoever may change something, and not for who may only use', async () => {
  for (const role of ['own', 'edit'] as const) {
    const panel = await open(look(role));
    const asked = record<{ start: string }>(document.body, 'open-files');
    const files = () => panel.shadowRoot!.querySelector<HTMLElement & { label: string }>('mh-sheet > .files-open');
    for (const step of ['Bijstellen', null, 'Alle waarden']) {
      if (step === null) inside(panel, 'mh-sheet').dispatchEvent(new CustomEvent('back'));
      else button(panel, step).click();
      await settle(panel);
      expect([files()!.label, files()!.slot]).toEqual(['Bestanden', 'action']);
    }
    files()!.click();
    expect(asked).toEqual([{ start: 'list' }]);
    panel.remove();
  }
  expect((await open(look('use'))).shadowRoot!.querySelector('.files-open')).toBeNull();
});

test('sharing shows the code of the theme; taking it in elsewhere gives the same theme', async () => {
  const panel = await open(look('edit'));
  (panel.shadowRoot!.querySelector('.theme-row') as HTMLElement).click();
  await settle(panel);
  expect(shown(panel).querySelector('.code')!.textContent).toBe(toShareCode(avond));
  const other = await open({ ...look('own'), themes: BUILT_IN });
  button(other, 'Thema van een ander').click();
  await settle(other);
  inside(other, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(avond) }, bubbles: true, composed: true }));
  await settle(other);
  expect(other.shadowRoot!.textContent).toContain('Nagekeken: 1 waarden, 0 weggevallen.');
  const saved = record<{ file: ThemeFile }>(other, 'look-save');
  button(other, 'Bewaren en gebruiken').click();
  expect(saved.map(({ file }) => file)).toEqual([avond]);
});

test('half a code is refused with a clear reason, and nothing can be saved', async () => {
  const panel = await open(look('own'));
  button(panel, 'Thema van een ander').click();
  await settle(panel);
  inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(avond).slice(0, 30) }, bubbles: true, composed: true }));
  await settle(panel);
  expect(panel.shadowRoot!.textContent).toContain('Deze code is niet compleet of veranderd.');
  expect(button(panel, 'Bewaren en gebruiken')).toBeUndefined();
});

test('a theme that is there already: replace it, or add it as a new one', async () => {
  const panel = await open(look('edit'));
  button(panel, 'Thema van een ander').click();
  await settle(panel);
  inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode({ ...avond, name: 'Avond 2' }) }, bubbles: true, composed: true }));
  await settle(panel);
  expect(panel.shadowRoot!.textContent).toContain('Dit thema heb je al.');
  change(group(panel, 'Dit thema heb je al.'), { value: 'add' });
  await settle(panel);
  const saved = record<{ file: ThemeFile }>(panel, 'look-save');
  button(panel, 'Bewaren en gebruiken').click();
  expect(saved[0]!.file.id).not.toBe(avond.id);
  expect(saved[0]!.file.name).toBe('Avond 2');
});

test('removing a theme asks first', async () => {
  const panel = await open(look('edit'));
  (panel.shadowRoot!.querySelector('.theme-row') as HTMLElement).click();
  await settle(panel);
  const removed = record(panel, 'look-remove');
  button(panel, 'Verwijderen').click();
  await settle(panel);
  expect(removed).toEqual([]);
  button(panel, 'Ja, verwijderen').click();
  expect(removed).toEqual([{ id: avond.id }]);
});

test('the theme panel is a sheet named Thema', async () => {
  const panel = await open(look('own'));
  const sheet = inside(panel, 'mh-sheet') as HTMLElement & { heading: string; open: boolean };
  expect([sheet.heading, sheet.open]).toEqual(['Thema', true]);
  const closes = record(panel, 'close');
  sheet.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  expect(closes).toHaveLength(1);
});

/** Hard to read in the dark only: in two places, with every colour. */
const grijs: ThemeFile = { format: 1, id: 't-gggggggggggggggg', name: 'Grijs', maker: '', base: 'uitbundig', seed: null, userSeed: true, knobs: { strength: 'grey', surfaces: 'solid', background: 'plain', contrast: 'high' }, app: '' };

test('how hard a theme is to read counts light and dark, and goes along when it is saved', async () => {
  const panel = await open({ ...look('edit'), house: { theme: grijs.id, seed: null, mode: 'light' }, themes: [...BUILT_IN, grijs] });
  button(panel, 'Bijstellen').click();
  await settle(panel);
  expect(panel.shadowRoot!.textContent).toContain('Op 2 plekken is tekst slecht te lezen.');
  const saved = record<{ file: ThemeFile; poor?: number }>(panel, 'look-save');
  button(panel, 'Bewaren als mijn thema').click();
  expect(saved.map(({ poor }) => poor)).toEqual([2]);
});

/** With a colour of its own, easy to read in it; with the colour of the house it is not everywhere. */
const paars: ThemeFile = { format: 1, id: 't-pppppppppppppppp', name: 'Paars', maker: '', base: 'helder', seed: '#6750a4', userSeed: false, knobs: { strength: 'vivid', surfaces: 'see-through', background: 'plain', contrast: 'highest' }, app: '' };

test('a theme with a colour of its own is shown and measured in that colour', async () => {
  const panel = await open({ ...look('edit'), themes: [...BUILT_IN, paars] });
  const options = picker(panel).options as unknown as { id: string; seed: string }[];
  expect([options.find((o) => o.id === 'glas')!.seed, options.find((o) => o.id === paars.id)!.seed]).toEqual(['#3a5ba9', '#6750a4']);
  const other = await open({ ...look('edit'), themes: BUILT_IN });
  button(other, 'Thema van een ander').click();
  await settle(other);
  inside(other, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(paars) }, bubbles: true, composed: true }));
  await settle(other);
  expect(other.shadowRoot!.textContent).toContain('Overal goed te lezen.');
});

test('on a dashboard with a theme of its own the panel says so, and where that is changed', async () => {
  const told = 'Dit dashboard heeft een eigen thema: Avondlicht. Dat verander je bij Bewerken → Uiterlijk.';
  expect((await open(look('edit'), { boardTheme: avond.id })).shadowRoot!.textContent).toContain(told);
  expect((await open(look('own'), { boardTheme: avond.id })).shadowRoot!.textContent).toContain(told);
  expect((await open(look('edit'))).shadowRoot!.textContent).not.toContain('eigen thema:');
});

test('with as many themes as there may be, nothing new is offered to save, and that is said', async () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ ...avond, id: `t-${String(i).padStart(16, '0')}` }));
  const panel = await open({ ...look('edit'), themes: [...BUILT_IN, ...many] });
  button(panel, 'Bijstellen').click();
  await settle(panel);
  expect(button(panel, 'Bewaren als mijn thema')).toBeUndefined();
  expect(panel.shadowRoot!.textContent).toContain('Er zijn al 50 thema’s. Verwijder er eerst een.');
  button(panel, 'Weggooien').click();
  await settle(panel);
  button(panel, 'Thema van een ander').click();
  await settle(panel);
  inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode({ ...avond, id: 't-zzzzzzzzzzzzzzzz' }) }, bubbles: true, composed: true }));
  await settle(panel);
  expect([button(panel, 'Bewaren en gebruiken'), panel.shadowRoot!.textContent!.includes('Er zijn al 50 thema’s.')]).toEqual([undefined, true]);
});

test('automatic can follow this device or the sun, in a row of its own; without the weather of the Homey the panel says it follows this device', async () => {
  const panel = await open(look('own', { mode: 'sun' }));
  type Group = HTMLElement & { value: string; options: { id: string; label: string }[] };
  const mode = group(panel, 'Licht of donker') as unknown as Group;
  const follows = group(panel, 'Automatisch volgt') as unknown as Group;
  // three options side by side, as always: the sun is a kind of automatic
  expect([mode.options.map((o) => o.label), mode.value]).toEqual([['Licht', 'Donker', 'Automatisch'], 'auto']);
  expect([follows.options.map((o) => o.label), follows.value]).toEqual([['Dit apparaat', 'De zon'], 'sun']);
  const chosen = record<LookChoose>(panel, 'look-choose');
  change(follows, { value: 'auto' });
  expect(chosen).toEqual([{ target: 'device', mode: 'auto' }]);
  expect(panel.shadowRoot!.textContent).toContain('Zonder het weer van de Homey volgt het dit apparaat.');
  // light or dark has no row of what it follows
  expect(groups(await open(look('own', { mode: 'light' }))).map((g) => g.label)).not.toContain('Automatisch volgt');
  panel.sunDark = true;
  await settle(panel);
  expect(panel.shadowRoot!.textContent).not.toContain('Zonder het weer van de Homey');
});

// ----- own CSS that counts as someone else's -----

describe('removing a theme that has files of the house', () => {
  const lakeTheme: ThemeFile = { format: 2, id: 't-cccccccccccccccc', name: 'Meer', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', values: { both: { 'page-photo': 'asset:meer-oud' } }, css: { version: 2, text: 'hero { background: url("asset:strand") } rest { background: url("asset:zee") }' } };
  const FILES = [{ name: 'avondmeer', aliases: ['meer-oud'] }, { name: 'strand' }, { name: 'zee' }, { name: 'bos' }];
  const use = (ref: string, id: string): FoundUse => ({ ref, use: { what: 'theme', id, name: '', how: ['files.how.css'] } });
  const USED = [...['asset:meer-oud', 'asset:strand', 'asset:zee', 'asset:weg'].map((ref) => use(ref, lakeTheme.id)), use('asset:zee', 't-other')];

  async function removing(used: FoundUse[] | null, source = fakeFiles(FILES)) {
    const panel = await open({ ...look('edit'), themes: [...BUILT_IN, lakeTheme] }, { files: filesContext(source), used: used && (() => used) });
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>('.theme-row')].find((row) => row.textContent!.includes('Meer'))!.click();
    await settle(panel);
    button(panel, 'Verwijderen').click();
    await settle(panel);
    return { panel, removed: record<{ id: string; files?: string[] }>(panel, 'look-remove'), tick: () => shown(panel).querySelector<HTMLElement>('[role="checkbox"]'), yes: () => { [...shown(panel).querySelectorAll('mh-button')].find((one) => one.getAttribute('variant') === 'danger')!.click(); } };
  }

  test('asks whether the files that only it uses go as well, which they do not by themselves', async () => {
    const s = await removing(USED);
    expect([s.tick()!.textContent!.trim(), s.tick()!.getAttribute('aria-checked')]).toEqual(['Ook de bestanden weggooien die alleen dit thema gebruikt: avondmeer, strand', 'false']);
    s.yes();
    expect(s.removed).toEqual([{ id: lakeTheme.id }]);
    const both = await removing(USED);
    both.tick()!.click();
    await settle(both.panel);
    expect(both.tick()!.getAttribute('aria-checked')).toBe('true');
    both.yes();
    expect(both.removed).toEqual([{ id: lakeTheme.id, files: ['avondmeer', 'strand'] }]);
  });

  test('the next time it is not ticked again', async () => {
    const s = await removing(USED);
    s.tick()!.click();
    await settle(s.panel);
    button(s.panel, 'Annuleren').click();
    await settle(s.panel);
    button(s.panel, 'Verwijderen').click();
    await settle(s.panel);
    expect(s.tick()!.getAttribute('aria-checked')).toBe('false');
  });

  test('is as it was when it has no files of its own, when nobody knows, and where files cannot be thrown away', async () => {
    const away = fakeFiles(FILES);
    away.say({ mayChange: false });
    for (const s of [await removing([use('asset:zee', lakeTheme.id), use('asset:zee', 't-other')]), await removing(null), await removing(USED, away)]) {
      expect(s.tick()).toBeNull();
      s.yes();
      expect(s.removed).toEqual([{ id: lakeTheme.id }]);
    }
  });
});

describe('a theme that names files of the house', () => {
  const css = { version: 2, text: '::part(hero) { background: url("asset:zon") }' };
  const pictured: ThemeFile = { ...avond, format: 2, app: '1.9.0', values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '40%' }, dark: { 'page-photo': 'asset:nacht' } }, css };
  const { css: _css, ...photosOnly } = pictured;
  const cssOnly: ThemeFile = { ...avond, format: 2, css };
  const text = (panel: MhThemePanel) => shown(panel).textContent!.replace(/\s+/g, ' ');
  const share = async (file: ThemeFile) => {
    const panel = await open({ ...look('own'), themes: [...BUILT_IN, { ...file, maker: '' }], cssFrom: { [file.id]: 'house' } });
    (panel.shadowRoot!.querySelector('.theme-row') as HTMLElement).click();
    await settle(panel);
    return panel;
  };
  const takeIn = async (file: ThemeFile, source: ReturnType<typeof fakeFiles>, mode: DeviceLook['mode'] = 'auto') => {
    const panel = await open(look('own', { mode }), { files: filesContext(source) });
    button(panel, 'Thema van een ander').click();
    await settle(panel);
    inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode(file) }, bubbles: true, composed: true }));
    await settle(panel);
    return panel;
  };

  const lake = () => { const { pixels, width, height } = drawn(eveningLake); return fakeFiles([{ name: 'avondmeer' }], {}, { avondmeer: lightText(lightMapOf(pixels, width, height)) }); };
  const measured = async (panel: MhThemePanel): Promise<void> => { await new Promise((next) => setTimeout(next)); await settle(panel); };
  /** Easy to read by itself, with a veil that somebody chose. */
  const weak: ThemeFile = { ...BUILT_IN[0]!, id: 't-weeeeeeeeeeeeeek', name: 'Meer', format: 2, app: '1.9.0', values: { both: { 'page-photo': 'asset:avondmeer', 'page-veil': '10%' } } };

  test('a veil that is too weak over its photo is one place, and Bijstellen can have it measured again', async () => {
    const panel = await open({ ...look('own', { theme: weak.id }), themes: [...BUILT_IN, weak] }, { files: filesContext(lake()) });
    button(panel, 'Bijstellen').click();
    await measured(panel);
    expect(text(panel)).toContain('De sluier over de foto is te zwak: tekst is slecht te lezen.');
    const [previews, saved] = [record<{ file: ThemeFile }>(panel, 'look-preview'), record<{ file: ThemeFile; poor?: number }>(panel, 'look-save')];
    button(panel, 'Leesbaar maken').click();
    await measured(panel);
    // no colour changes for it
    expect([previews.at(-1)!.file.values, previews.at(-1)!.file.knobs.contrast]).toEqual([{ both: { 'page-photo': 'asset:avondmeer' } }, 'normal']);
    expect(text(panel)).not.toContain('slecht te lezen');
    button(panel, 'Bewaren als mijn thema').click();
    expect(saved.map(({ poor }) => poor)).toEqual([0]);
  });

  test('where other places are hard to read as well, one button mends both', async () => {
    const both: ThemeFile = { ...grijs, format: 2, app: '1.9.0', values: weak.values! };
    const panel = await open({ ...look('own', { theme: both.id }), themes: [...BUILT_IN, both] }, { files: filesContext(lake()) });
    button(panel, 'Bijstellen').click();
    await measured(panel);
    expect(text(panel)).toContain('Op 3 plekken is tekst slecht te lezen.');
    const previews = record<{ file: ThemeFile }>(panel, 'look-preview');
    button(panel, 'Leesbaar maken').click();
    await measured(panel);
    expect([previews.at(-1)!.file.values, previews.at(-1)!.file.knobs.contrast]).toEqual([{ both: { 'page-photo': 'asset:avondmeer' } }, 'highest']);
  });

  test('of a theme of someone else it counts as one place too', async () => {
    const source = lake();
    source.light.mockRejectedValue(new Error('the hub is away'));
    const panel = await takeIn(weak, source);
    await measured(panel);
    expect(text(panel)).toContain('Overal goed te lezen.');
    // it is asked about again when the files are looked at again
    source.light.mockRestore();
    source.light.mockImplementation(lake().light);
    panel.files = { ...panel.files! };
    await measured(panel);
    expect(text(panel)).toContain('Op 1 plek slecht te lezen.');
    expect(text(await takeIn(weak, fakeFiles([])))).toContain('Overal goed te lezen.');
  });

  test('its code and its file go without the values that name one, with its CSS as it is, and the window says which stay behind', async () => {
    const panel = await share(pictured);
    const without = { ...pictured, maker: '', values: { both: { 'page-veil': '40%' } } };
    expect(fromShareCode(shown(panel).querySelector('.code')!.textContent!)).toEqual({ ok: true, file: without, dropped: [] });
    expect(text(panel)).toContain('Deze bestanden gaan niet mee: avondmeer, nacht, zon');
    let blob: Blob | null = null;
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((made) => { blob = made as Blob; return 'blob:x'; });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      button(panel, 'Als bestand bewaren').click();
    } finally {
      create.mockRestore();
      click.mockRestore();
    }
    expect(fromFileText(await blob!.text())).toEqual({ ok: true, file: without, dropped: [] });
  });

  test.each<[string, ThemeFile, string | null]>([
    ['with a photo behind the page', photosOnly, 'avondmeer, nacht'],
    ['with a file in its CSS', cssOnly, 'zon'],
    ['with neither', avond, null],
  ])('a theme %s: what stays behind, and whether it can go to the gallery', async (_, file, names) => {
    const panel = await share(file);
    expect(text(panel).includes('Deze bestanden gaan niet mee')).toBe(names !== null);
    if (names) expect(text(panel)).toContain(`Deze bestanden gaan niet mee: ${names}`);
    expect(text(panel).includes('Insturen bij de galerij')).toBe(names === null);
  });

  test('of a file that its CSS names the window says that the name does go along', async () => {
    const said = 'Wat wel meegaat, is hun naam in de CSS: zon';
    const panel = await share(pictured);
    expect(text(panel)).toContain(said);
    expect(text(panel).split('hun naam in de CSS')).toHaveLength(2);
    expect(text(await share(cssOnly))).toContain(said);
    for (const file of [photosOnly, avond]) expect(text(await share(file))).not.toContain('hun naam in de CSS');
  });

  test('one of someone else: the window names the files that are not here, also those whose contents are lost', async () => {
    const source = fakeFiles([{ name: 'meer', aliases: ['avondmeer'] }, { name: 'nacht', lost: 'missing' }]);
    const panel = await takeIn(pictured, source);
    expect(text(panel)).toContain('Deze bestanden zijn hier niet: nacht, zon. Die plekken blijven leeg.');
    source.put([{ name: 'avondmeer' }, { name: 'nacht' }, { name: 'zon', kind: 'icon' }]);
    panel.files = { ...panel.files! };
    await settle(panel);
    expect(text(panel)).not.toContain('Deze bestanden zijn hier niet');
  });

  test('one of someone else, or its CSS that becomes that of the house: a file here in the red of an alarm is warned for', async () => {
    const [CSS, PHOTO] = ['Gewone tegels lijken nu op een alarm', 'Een tegel met alarm lijkt nu te veel op een gewone tegel'];
    const source = fakeFiles([{ name: 'vuur', colours: ['#ffdad6'], average: '#ffdad6' }, { name: 'zee', colours: ['#2050a0'], average: '#2050a0' }]);
    const see = { 'section-bg': 'transparent', 'tile-bg': 'transparent', 'page-veil': '0%' };
    for (const [name, warns] of [['vuur', true], ['zee', false]] as const) {
      const onTile: ThemeFile = { ...avond, format: 2, css: { version: 2, text: `::part(tile-backdrop) { background-image: url("asset:${name}") }` } };
      expect([name, text(await takeIn(onTile, source, 'light')).includes(CSS)]).toEqual([name, warns]);
      const behind: ThemeFile = { ...avond, format: 2, values: { both: { ...see, 'page-photo': `asset:${name}` } } };
      expect([name, text(await takeIn(behind, source)).includes(PHOTO)]).toEqual([name, warns]);
      const panel = await open({ ...look('edit'), themes: [...BUILT_IN, onTile], cssFrom: { [onTile.id]: 'other' } }, { files: filesContext(source) });
      (panel.shadowRoot!.querySelector('.theme-row') as HTMLElement).click();
      await settle(panel);
      button(panel, 'Als CSS van het huis bewaren').click();
      await settle(panel);
      expect([name, text(panel).includes(CSS)]).toEqual([name, warns]);
    }
  });

  test('all values of a theme are shown with the files as well', async () => {
    const files = filesContext(fakeFiles([]));
    const panel = await open(look('own'), { files });
    button(panel, 'Alle waarden').click();
    await settle(panel);
    expect((inside(panel, 'mh-all-values') as MhAllValues).files).toBe(files);
  });

  test('as long as the files are not known yet nothing is said to be missing; a page without files of its own has none of them', async () => {
    const source = fakeFiles([]);
    source.say({ why: 'wait' });
    expect(text(await takeIn(pictured, source))).not.toContain('Deze bestanden zijn hier niet');
    source.say({ why: 'none' });
    expect(text(await takeIn(pictured, source))).toContain('Deze bestanden zijn hier niet: avondmeer, nacht, zon.');
    expect(text(await takeIn(avond, source))).not.toContain('Deze bestanden zijn hier niet');
  });
});

describe('CSS that counts as someone else’s', () => {
  const SAVE = 'Als CSS van het huis bewaren';
  const NARROW = 'De CSS van dit thema telt als CSS van een ander';
  const AT_HOME = 'Als CSS van het huis bewaren kan alleen thuis.';
  const FAKE = 'Gewone tegels lijken nu op een alarm';
  /** Made in this house, with CSS that came in from a page away from home. */
  const gloed: ThemeFile = { format: 2, id: 't-00000000000000c1', name: 'Gloed', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.4.0', css: { version: 1, text: '::part(tile) { box-shadow: 0 0 4px #33ff33 }' } };
  const withGloed = (role: PanelLook['role'], file: ThemeFile = gloed, more: Partial<PanelLook> = {}): PanelLook => ({ ...look(role), themes: [...BUILT_IN, file], cssFrom: { [file.id]: 'other' }, ...more });
  const share = async (panelLook: PanelLook, more: Record<string, unknown> = {}, id = gloed.id) => {
    const panel = await open(panelLook, more);
    (panel as unknown as { view: object }).view = { kind: 'share', id };
    await settle(panel);
    return panel;
  };
  const text = (panel: MhThemePanel) => shown(panel).textContent!.replace(/\s+/g, ' ');

  test('at home a device that may edit can keep it as the CSS of the house, after a question', async () => {
    const panel = await share(withGloed('edit'));
    const asked = record<{ id: string }>(panel, 'look-house-css');
    expect(text(panel)).toContain(NARROW);
    button(panel, SAVE).click();
    await settle(panel);
    expect(asked).toEqual([]);
    expect(text(panel)).toContain('Dan gebruiken alle schermen in huis deze CSS helemaal. Alarmen blijven altijd zichtbaar.');
    expect(text(panel)).not.toContain(FAKE);
    button(panel, 'Annuleren').click();
    await settle(panel);
    expect([asked, button(panel, 'Ja, bewaren') === undefined, button(panel, SAVE) !== undefined]).toEqual([[], true, true]);
    button(panel, SAVE).click();
    await settle(panel);
    button(panel, 'Ja, bewaren').click();
    expect(asked).toEqual([{ id: gloed.id }]);
    // what the house has comes back, and there is nothing left to ask
    panel.look = withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' } });
    await settle(panel);
    expect(text(panel)).toContain('Bewaard als CSS van het huis');
    expect([text(panel).includes(NARROW), button(panel, SAVE)]).toEqual([false, undefined]);
  });

  test('one question at a time: asking about the CSS and asking to remove the theme', async () => {
    const panel = await share(withGloed('edit'));
    button(panel, SAVE).click();
    await settle(panel);
    expect(button(panel, 'Ja, verwijderen')).toBeUndefined();
    button(panel, 'Verwijderen').click();
    await settle(panel);
    expect([button(panel, 'Ja, bewaren'), button(panel, 'Ja, verwijderen') !== undefined, button(panel, SAVE) !== undefined]).toEqual([undefined, true, true]);
  });

  test('the keyboard stays with the question, and goes back to where it was asked', async () => {
    const panel = await share(withGloed('edit'));
    button(panel, SAVE).click();
    await settle(panel);
    await settle(panel);
    expect(shown(panel).activeElement).toBe(button(panel, 'Annuleren'));
    button(panel, 'Annuleren').click();
    await settle(panel);
    await settle(panel);
    expect(shown(panel).activeElement).toBe(button(panel, SAVE));
    // after a yes there is nothing left of the question: the focus stays in the panel
    button(panel, SAVE).click();
    await settle(panel);
    await settle(panel);
    const yes = button(panel, 'Ja, bewaren');
    yes.focus();
    expect(shown(panel).activeElement).toBe(yes);
    panel.addEventListener('look-house-css', () => { panel.look = withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' } }); });
    yes.click();
    await settle(panel);
    await settle(panel);
    const sheet = inside(panel, 'mh-sheet');
    expect([yes.isConnected, text(panel).includes('Bewaard als CSS van het huis')]).toEqual([false, true]);
    expect(panel.shadowRoot!.activeElement).toBe(sheet);
    expect(sheet.shadowRoot!.activeElement).toBe(inside(sheet, '.panel'));
  });

  test('CSS that makes plain tiles look like an alarm says so with the question, in light and in dark', async () => {
    const { computeLook, styleOf } = await import('../../../src/theme/styles');
    for (const mode of ['light', 'dark'] as const) {
      const alarm = computeLook(styleOf(gloed), { seed: '#3a5ba9', mode, density: 'comfortable' }, false)['--c-error-container']!;
      const panel = await share(withGloed('edit', { ...gloed, css: { version: 1, text: `::part(tile) { background: ${alarm} }` } }));
      button(panel, SAVE).click();
      await settle(panel);
      expect([mode, text(panel).includes(FAKE)]).toEqual([mode, true]);
      panel.remove();
    }
  });

  test('CSS of version 2 that does so inside a tile says so with the question as well', async () => {
    const { computeLook, styleOf } = await import('../../../src/theme/styles');
    const alarm = computeLook(styleOf(gloed), { seed: '#3a5ba9', mode: 'dark', density: 'comfortable' }, false)['--c-error-container']!;
    for (const [version, says] of [[2, true], [1, false]] as const) {
      const panel = await share(withGloed('edit', { ...gloed, css: { version, text: `::part(tile-backdrop) { background: ${alarm} }` } }));
      button(panel, SAVE).click();
      await settle(panel);
      expect([version, text(panel).includes(FAKE)]).toEqual([version, says]);
      panel.remove();
    }
  });

  const TERRACOTTA = '#a6422a';
  const BLUE = '#3a5ba9';
  const inPrimary: ThemeFile = { ...gloed, css: { version: 1, text: '::part(tile) { background: var(--c-primary-container) }' } };
  test.each<[string, { house: string | null; own?: string | null; file?: ThemeFile }, boolean]>([
    ['the colour of the house, on a device that follows it', { house: TERRACOTTA }, true],
    ['the colour of the house, on a device with a colour of its own', { house: TERRACOTTA, own: BLUE }, true],
    ['the colour this device has of its own', { house: BLUE, own: TERRACOTTA }, true],
    ['neither', { house: BLUE, own: BLUE }, false],
    ['a house without a colour: that of the theme', { house: null, own: BLUE, file: { ...inPrimary, seed: TERRACOTTA } }, true],
    ['the colour a theme keeps, whatever is chosen', { house: TERRACOTTA, own: TERRACOTTA, file: { ...inPrimary, seed: BLUE, userSeed: false } }, false],
  ])('plain tiles that look like an alarm are measured in every colour known here: %s', async (_what, { house, own, file = inPrimary }, fake) => {
    const more = { house: { theme: 'rustig', seed: house, mode: 'auto' as const }, device: device(own === undefined ? {} : { followStyle: false, seed: own }) };
    const panel = await share(withGloed('edit', file, more));
    button(panel, SAVE).click();
    await settle(panel);
    expect(text(panel).includes(FAKE)).toBe(fake);
  });

  test('a screen reader hears that plain tiles look like an alarm together with the question', async () => {
    const said = (panel: MhThemePanel) => {
      const group = inside(sharing(panel)!, '[role="group"][aria-labelledby]');
      return group.getAttribute('aria-labelledby')!.split(' ').map((id) => group.querySelector(`#${id}`)!.textContent!.trim());
    };
    const ASK = 'Dan gebruiken alle schermen in huis deze CSS helemaal. Alarmen blijven altijd zichtbaar.';
    for (const [file, wanted] of [[gloed, [ASK]], [inPrimary, [`${FAKE}, of iets op een plattegrond. Kies daar een andere kleur.`, ASK]]] as const) {
      const panel = await share(withGloed('edit', file, { house: { theme: 'rustig', seed: TERRACOTTA, mode: 'auto' } }));
      button(panel, SAVE).click();
      await settle(panel);
      expect(said(panel)).toEqual(wanted);
      panel.remove();
    }
  });

  test('away from home there is only the line that it can be done at home', async () => {
    const panel = await share(withGloed('edit'), { away: true });
    expect(text(panel)).toContain(AT_HOME);
    expect([button(panel, SAVE), text(panel).includes(NARROW)]).toEqual([undefined, false]);
  });

  test.each<[string, PanelLook, boolean]>([
    ['a device that may only use', withGloed('use'), false],
    ['a browser with a key of its own', withGloed('own'), false],
    ['CSS of the house', withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' } }), false],
    ['a theme without CSS', withGloed('edit', { ...gloed, format: 1, css: undefined }), false],
    ['a theme with empty CSS', withGloed('edit', { ...gloed, css: { version: 1, text: '  \n' } }), false],
    ['a device that may only use, away from home', withGloed('use'), true],
    ['CSS of the house, away from home', withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' } }), true],
  ])('nothing of it for %s', async (_what, panelLook, away) => {
    const panel = await share(panelLook, { away });
    expect([text(panel).includes(NARROW), text(panel).includes(SAVE)]).toEqual([false, false]);
  });

  test.each<[string, PanelLook, boolean]>([
    ['CSS from a page away from home', withGloed('edit'), false],
    ['the same theme, once it is the CSS of the house', withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' } }), true],
    ['a theme with a maker, also with the CSS of the house', withGloed('edit', { ...gloed, maker: 'noorderlicht' }, { cssFrom: { [gloed.id]: 'house' } }), false],
    ['a theme taken in, also with the CSS of the house', withGloed('edit', gloed, { cssFrom: { [gloed.id]: 'house' }, takenIn: [gloed.id] }), false],
  ])('sending in to the gallery: %s', async (_what, panelLook, offered) => {
    const panel = await share(panelLook);
    expect(text(panel).includes('Insturen bij de galerij')).toBe(offered);
  });

  const shownNow = (more: Partial<PanelLook> = {}): PanelLook => withGloed('edit', gloed, { device: device({ followStyle: false, theme: gloed.id }), ...more });
  test.each<[string, { panelLook: PanelLook; allowed: boolean; written: boolean; away: boolean }, { cssFrom: string; takenIn: boolean }]>([
    ['the CSS written on this very page away from home', { panelLook: shownNow(), allowed: true, written: true, away: true }, { cssFrom: 'house', takenIn: false }],
    ['CSS this device never allowed', { panelLook: shownNow(), allowed: false, written: false, away: true }, { cssFrom: 'other', takenIn: true }],
    ['a theme taken in, with its CSS allowed here', { panelLook: shownNow({ takenIn: [gloed.id] }), allowed: true, written: false, away: true }, { cssFrom: 'other', takenIn: true }],
    ['a theme taken in, with its CSS allowed here, of which the mark is lost', { panelLook: shownNow(), allowed: true, written: false, away: true }, { cssFrom: 'other', takenIn: true }],
    ['CSS allowed on a page at home', { panelLook: shownNow(), allowed: true, written: true, away: false }, { cssFrom: 'other', takenIn: true }],
  ])('a copy of a theme, adjusted or in Alle waarden, starts from %s', async (_what, { panelLook, allowed, written, away }, wanted) => {
    if (allowed) allowCss(window.localStorage, gloed.id, gloed.css!.text, true, 1);
    if (written) noteWrittenCss(window.localStorage, gloed.id, gloed.css!.text, true);
    const panel = await open(panelLook, { away });
    const previews = record<{ cssFrom?: string }>(panel, 'look-preview');
    const saved = record<{ cssFrom?: string; takenIn?: boolean }>(panel, 'look-save');
    button(panel, 'Bijstellen').click();
    await settle(panel);
    expect(previews.at(-1)!.cssFrom).toBe(wanted.cssFrom);
    button(panel, 'Bewaren als mijn thema').click();
    expect(saved).toMatchObject([wanted]);
    await settle(panel);
    button(panel, 'Alle waarden').click();
    await settle(panel);
    expect(previews.at(-1)!.cssFrom).toBe(wanted.cssFrom);
    expect(inside(panel, 'mh-all-values')).toMatchObject(wanted);
  });
});

/** The templates of a house as the app gives them, with two of them unless a test has its own. */
const houseTemplates = (more: Partial<PanelTemplates> = {}): PanelTemplates => ({
  library: fakeTemplates([{ text: '<template name="Strak" for="any"><face size="small"><name/></face></template>' }, { text: '<template name="Rond" for="light"><face size="small"><name/></face></template>' }]),
  ctx: textHouse().ctx, uses: () => null, used: () => new Set(['light'] as const), slots: {}, ...more,
});
/** Everything the app can give the panel to do more with. */
const EVERYTHING = (): Partial<MhThemePanel> => ({ picks: {}, follow: null, starters: true, templates: houseTemplates() });
const mijn: ThemeFile = { format: 1, id: 't-mmmmmmmmmmmmmmmm', name: 'Mijn', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0' };

describe('what the panel only has where the app can carry it out', () => {
  const NEW = { letters: '.style-open', follow: 'mh-follow-part', templates: '.templates-open' } as const;
  const there = (panel: MhThemePanel): string[] => [
    ...Object.entries(NEW).filter(([, part]) => panel.shadowRoot!.querySelector(part)).map(([name]) => name),
    ...(picker(panel).options.some(({ id }) => id === SKY_THEME.file.id) ? ['sky'] : []),
  ];
  const calm = async (panel: MhThemePanel): Promise<void> => { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); await settle(panel); } };
  const sheet = (panel: MhThemePanel) => inside<MhSheet>(panel, 'mh-sheet');
  const goBack = async (panel: MhThemePanel): Promise<void> => { buttonOf(sheet(panel), 'Terug').click(); await calm(panel); };
  const buttonOf = (element: Element, label: string) => [...element.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => one.getAttribute('label') === label)!;
  /** Taps what opens a page, as somebody with the keys does: with the focus on it. */
  const enter = async (panel: MhThemePanel, part: string): Promise<void> => {
    const opener = inside(panel, part);
    opener.focus();
    opener.click();
    await calm(panel);
  };
  const focused = (): Element | null => { let at: Element | null = deepActiveElement(); while (at && !at.className && at.getRootNode() instanceof ShadowRoot) at = (at.getRootNode() as ShadowRoot).host; return at; };
  const hasFocus = (element: Element | null): boolean => { for (let at: Node | null = deepActiveElement(); at; at = at.parentNode ?? (at as ShadowRoot).host ?? null) if (at === element) return true; return false; };
  const markup = (panel: MhThemePanel): string => panel.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ');

  test.each(['own', 'edit'] as const)('without any of it the panel is what it was; with it nothing else changes (%s)', async (role) => {
    const plain = await open(look(role));
    expect(there(plain)).toEqual([]);
    const full = await open(look(role), EVERYTHING());
    expect(there(full)).toEqual(['letters', 'follow', 'templates', 'sky']);
    for (const part of Object.values(NEW)) inside(full, part).remove();
    expect(markup(full)).toBe(markup(plain));
    expect(picker(full).options.filter(({ id }) => id !== SKY_THEME.file.id).map(({ label }) => label)).toEqual(picker(plain).options.map(({ label }) => label));
  });

  test.each<[string, () => Partial<MhThemePanel>, string[]]>([
    ['the choices of the theme step', () => ({ picks: {} }), ['letters']],
    ['nothing that is followed', () => ({ follow: null }), ['follow']],
    ['the themes to begin with', () => ({ starters: true }), ['sky']],
    ['the templates', () => ({ templates: houseTemplates() }), ['templates']],
    ['a library that this page does not have', () => { const library = fakeTemplates(); library.say({ why: 'none' }); return { templates: houseTemplates({ library }) }; }, []],
  ])('each stands by itself: %s', async (_what, given, shown) => {
    expect(there(await open(look('edit'), given()))).toEqual(shown);
  });

  test('a device that only uses sees none of it', async () => {
    const panel = await open(look('use'), EVERYTHING());
    expect(there(panel)).toEqual([]);
    expect(markup(panel)).toBe(markup(await open(look('use'))));
  });

  test('letters, icons and shapes stand between adjusting and all values, with the way back to that button', async () => {
    const icons = [{ icon: 'lightbulb', name: 'Lamp', count: 2, real: 0 }] as const;
    const files = filesContext(fakeFiles([{ name: 'ster', kind: 'icon' }]));
    const panel = await open({ ...look('edit'), house: { theme: mijn.id, seed: '#a6422a', mode: 'auto' }, themes: [...BUILT_IN, mijn] }, { ...EVERYTHING(), picks: { iconsInUse: icons }, files });
    const opener = button(panel, 'Letters, iconen en vormen');
    expect([opener.previousElementSibling!.textContent!.trim(), opener.nextElementSibling!.textContent!.trim()]).toEqual(['Bijstellen', 'Alle waarden']);
    const previews = record<LookPreview>(panel, 'look-preview');
    await enter(panel, '.style-open');
    expect([sheet(panel).heading, sheet(panel).back, sheet(panel).wide, sheet(panel).longHeading]).toEqual(['Letters, iconen en vormen', true, true, true]);
    // the window says its title
    expect(focused()).toBe(sheet(panel).panel);
    expect(sheet(panel).panel!.getAttribute('aria-labelledby')).toBe('title');
    expect(inside(panel, 'mh-style-step')).toMatchObject({ base: mijn, startName: 'Mijn', seed: '#a6422a', cssFrom: 'house', takenIn: false, full: false, useOnly: false, livingIcons: false, iconsInUse: icons, files });
    expect(previews.at(-1)!.file).toMatchObject({ base: 'rustig', name: '' });
    await goBack(panel);
    expect([sheet(panel).heading, sheet(panel).longHeading, panel.shadowRoot!.querySelector('mh-style-step')]).toEqual(['Thema', false, null]);
    expect(previews.at(-1)).toEqual({ file: null });
    expect(hasFocus(inside(panel, '.style-open'))).toBe(true);
    await enter(panel, '.style-open');
    deepAll(inside(panel, 'mh-style-step'), '.discard')[0]!.click();
    await calm(panel);
    expect([sheet(panel).heading, previews.at(-1), hasFocus(inside(panel, '.style-open'))]).toEqual(['Thema', { file: null }, true]);
    panel.picks = { livingIcons: true };
    await enter(panel, '.style-open');
    expect(inside<MhStyleStep>(panel, 'mh-style-step').livingIcons).toBe(true);
    panel.open = false;
    await calm(panel);
    expect([previews.at(-1), panel.shadowRoot!.querySelector('mh-style-step')]).toEqual([{ file: null }, null]);
  });

  test('the files open while letters, icons and shapes are open: the step is there after it with what was tried out, and the focus is back', async () => {
    const panel = await open(look('edit'), EVERYTHING());
    const asked = record(panel, 'open-files');
    const previews = record<LookPreview>(panel, 'look-preview');
    await enter(panel, '.style-open');
    change(deep(inside(panel, 'mh-style-step'), 'mh-letter-cards.text'), { value: 'mono' });
    await calm(panel);
    const tried = previews.at(-1)!.file;
    expect(tried!.values!.both).toMatchObject({ 'pick-letter': 'mono' });
    const folder = inside(panel, '.files-open');
    folder.focus();
    folder.click();
    expect(asked).toEqual([{ start: 'list' }]);
    const over = await mount<MhSheet>('mh-sheet', { heading: 'Bestanden' });
    over.open = true;
    await settle(over);
    expect(hasFocus(over)).toBe(true);
    over.open = false;
    await settle(over);
    expect(hasFocus(folder)).toBe(true);
    expect((inside(panel, 'mh-style-step') as unknown as { draft: ThemeFile }).draft).toBe(tried);
    expect(deepAll(panel, 'mh-button').filter((one) => one.getAttribute('label') === 'Bestanden')).toEqual([folder]);
  });

  test('opened safely, or with high contrast, everything can still be chosen, and what does nothing meanwhile says so', async () => {
    const panel = await open(look('edit'), { ...EVERYTHING(), safe: true });
    expect(there(panel)).toEqual(['letters', 'follow', 'templates', 'sky']);
    expect(inside(panel, 'mh-note').textContent).toContain('Veilig geopend: dit apparaat toont nu Rustig.');
    await enter(panel, '.templates-open');
    expect(inside<MhTemplates>(panel, 'mh-templates').safe).toBe(true);
    const contrast = await open(look('edit', { helder: true }), EVERYTHING());
    expect(there(contrast)).toEqual(['letters', 'follow', 'templates', 'sky']);
    await calm(contrast);
    expect(renderedText(inside(contrast, 'mh-follow-part'))).toContain('Met Helder aan gelden de vaste kleuren.');
  });

  test('what the base colour follows stands under the colours, only while the panel is open', async () => {
    const { store } = textHouse();
    const snapshot = store.getSnapshot();
    const stand = { from: 'day', to: 'day', share: 0 } as const;
    const live = { house: { seed: BY_SKY } };
    const panelLook = look('edit');
    const follow = { value: BY_SKY, lamp: null, place: 'house' } as const;
    const panel = await open(panelLook, { follow, live, stand, snapshot, liveOff: true });
    const part = inside(panel, 'mh-follow-part');
    expect(part).toMatchObject({ look: panelLook, follow, live, stand, snapshot, presets: rustigExpressive.color.presets, off: true });
    expect(part.parentElement!.querySelector('mh-swatch-group')!.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    panel.open = false;
    await settle(panel);
    expect(panel.shadowRoot!.querySelector('mh-follow-part')).toBeNull();
  });

  test('a theme that follows something says so under its name, and when it is shared', async () => {
    const live = { themes: { [mijn.id]: { seed: BY_SKY } } };
    const themes = [...BUILT_IN, mijn];
    const panel = await open({ ...look('own'), themes }, { live });
    const noted = () => (picker(panel).options as unknown as { id: string; note: string }[]).find(({ id }) => id === mijn.id)!.note;
    expect([noted(), inside(panel, '.theme-row small').textContent]).toEqual(['Volgt de lucht', 'Volgt de lucht']);
    inside(panel, '.theme-row').click();
    await settle(panel);
    const told = 'Dit thema volgt de lucht of een lamp. In de code en het bestand staan alleen de vaste kleuren.';
    expect(shown(panel).textContent).toContain(told);
    panel.live = undefined;
    await settle(panel);
    expect(shown(panel).textContent).not.toContain(told);
  });

  test('the sky among the styles is asked for, and once it is chosen the panel says what suits it', async () => {
    const panel = await open(look('own'), { starters: true });
    const asked = record(panel, 'look-starter');
    const chosen = record(panel, 'look-choose');
    await settle(picker(panel) as never);
    deep(picker(panel), '.starter').click();
    expect([asked, chosen]).toEqual([[{ id: SKY_THEME.file.id }], []]);
    const told = 'Lucht is het mooist als licht en donker de zon volgen.';
    expect(panel.shadowRoot!.textContent).not.toContain(told);
    const themes = [...BUILT_IN, { ...SKY_THEME.file, name: 'Lucht' }];
    panel.look = { ...look('own', { theme: SKY_THEME.file.id }), themes };
    await settle(panel);
    expect(group(panel, 'Licht of donker').parentElement!.textContent).toContain(told);
    expect(picker(panel).options.filter(({ id }) => id === SKY_THEME.file.id)).toHaveLength(1);
    panel.look = { ...look('own', { theme: SKY_THEME.file.id, mode: 'sun' }), themes };
    await settle(panel);
    expect(panel.shadowRoot!.textContent).not.toContain(told);
  });

  test('the templates have a row that says how many there are, and a page with the library', async () => {
    const uses = new Map([['tpl-0000000000000001', 3]]);
    const cssAllowed = () => true;
    const files = filesContext(fakeFiles([]));
    const templates = houseTemplates({ uses: () => uses, cssAllowed, editor: true });
    const panel = await open(look('edit'), { templates, files });
    expect(inside(panel, '.templates-open .label').textContent).toBe('Sjablonen2 sjablonen');
    await enter(panel, '.templates-open');
    expect([sheet(panel).heading, sheet(panel).back, focused()]).toEqual(['Sjablonen', true, sheet(panel).panel]);
    const page = inside<MhTemplates>(panel, 'mh-templates');
    expect(page).toMatchObject({ library: templates.library, uses, files, cssAllowed, editor: true, safe: false, useOnly: false });
    // the arrow of the window goes back within the page first
    deep(page, '#add').click();
    await calm(panel);
    expect(renderedText(page)).toContain('Beginsjabloon');
    await goBack(panel);
    expect(panel.shadowRoot!.querySelector('mh-templates')).toBe(page);
    expect(renderedText(page)).not.toContain('Beginsjabloon');
    await goBack(panel);
    expect([sheet(panel).heading, panel.shadowRoot!.querySelector('mh-templates'), hasFocus(inside(panel, '.templates-open'))]).toEqual(['Thema', null, true]);
  });

  test('what each kind of tile is drawn with is a page behind the library', async () => {
    const templates = houseTemplates({ slots: { [mijn.id]: { buiten: { deviceId: 'out' } }, 't-other': {} } });
    const themes = [...BUILT_IN, mijn, avond];
    const panel = await open({ ...look('own', { theme: mijn.id, seed: '#6750a4' }), themes }, { templates });
    await enter(panel, '.templates-open');
    await enter(panel, '.kinds-open');
    expect([sheet(panel).heading, sheet(panel).back, focused()]).toEqual(['Per soort tegel', true, sheet(panel).panel]);
    const page = inside<MhTemplateKinds>(panel, 'mh-template-kinds');
    expect(page).toMatchObject({ ctx: templates.ctx, library: templates.library, file: mijn, slots: { buiten: { deviceId: 'out' } }, seed: '#6750a4', full: false });
    expect([[...page.used], page.names]).toEqual([['light'], ['Rustig', 'Uitbundig', 'Glas', 'Helder', 'Mijn', 'Avondlicht']]);
    await goBack(panel);
    expect([sheet(panel).heading, hasFocus(inside(panel, '.kinds-open'))]).toEqual(['Sjablonen', true]);
    // while something lies over the library, that is all there is
    const place = () => inside(panel, 'mh-templates').shadowRoot!.querySelector('slot[name="kinds"]');
    expect([inside(panel, '.kinds-open').slot, place() === null]).toEqual(['kinds', false]);
    deep(inside(panel, 'mh-templates'), '#add').click();
    await calm(panel);
    expect(place()).toBeNull();
    await goBack(panel);
    await goBack(panel);
    expect(sheet(panel).heading).toBe('Thema');
    // a theme without a device of its own, and a page that cannot keep any
    for (const [slots, wanted] of [[{}, {}], [undefined, undefined]] as const) {
      panel.templates = houseTemplates({ slots });
      await settle(panel);
      await enter(panel, '.templates-open');
      await enter(panel, '.kinds-open');
      expect(inside<MhTemplateKinds>(panel, 'mh-template-kinds').slots).toEqual(wanted);
      await goBack(panel);
      await goBack(panel);
    }
  });

  test('a style of the app becomes a theme of its own on that page, which stays open for it', async () => {
    const templates = houseTemplates();
    const panel = await open(look('own'), { templates });
    await enter(panel, '.templates-open');
    await enter(panel, '.kinds-open');
    const saved = record<LookSave>(panel, 'look-save');
    button(inside(panel, 'mh-template-kinds') as never, 'Eigen thema maken').click();
    expect(saved.map(({ file, from }) => [file.name, from])).toEqual([['Rustig kopie', undefined]]);
    await calm(panel);
    expect(sheet(panel).heading).toBe('Per soort tegel');
    panel.look = { ...look('own', { theme: saved[0]!.file.id }), themes: [...BUILT_IN, saved[0]!.file] };
    await calm(panel);
    expect(hasFocus(deep(inside(panel, 'mh-template-kinds'), 'mh-fold-row'))).toBe(true);
  });

  test('somebody who only uses from now on, and a page without templates, has nothing on those pages', async () => {
    for (const gone of [{ look: look('use') }, { templates: undefined }]) {
      const panel = await open(look('edit'), { templates: houseTemplates() });
      await enter(panel, '.templates-open');
      await enter(panel, '.kinds-open');
      Object.assign(panel, gone);
      await settle(panel);
      expect(panel.shadowRoot!.querySelector('mh-template-kinds')).toBeNull();
      await goBack(panel);
      expect(renderedText(sheet(panel)).includes('Per soort tegel')).toBe(false);
      panel.remove();
    }
  });

  test('Escape closes no more than what lies over the library, and then the panel', async () => {
    const panel = await open(look('edit'), { templates: houseTemplates() });
    const closes = record(panel, 'close');
    await enter(panel, '.templates-open');
    const page = inside<MhTemplates>(panel, 'mh-templates');
    deep(page, '#add').click();
    await calm(panel);
    key(deepActiveElement()!, 'Escape');
    await calm(panel);
    expect(closes).toEqual([]);
    key(deepActiveElement()!, 'Escape');
    expect(closes).toHaveLength(1);
  });

  test('what the parts tell reaches the app as it is', async () => {
    const panel = await open(look('edit'), EVERYTHING());
    const heard = (type: string) => { const seen = record(document.body, type); return () => seen.splice(0); };
    const parts: [string | null, string, string[]][] = [
      [null, 'mh-follow-part', ['look-follow', 'look-lamp', 'look-choose']],
      [null, 'mh-look-picker', ['look-starter']],
      ['.style-open', 'mh-style-step', ['look-preview', 'pick-file']],
      ['.templates-open', 'mh-templates', ['template-edit', 'template-css', 'pick-file']],
      ['.kinds-open', 'mh-template-kinds', ['theme-slots', 'look-save']],
    ];
    for (const [opener, part, types] of parts) {
      if (opener === '.templates-open') await goBack(panel);
      if (opener) await enter(panel, opener);
      for (const type of types) {
        const seen = heard(type);
        const detail = { of: part };
        inside(panel, part).dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
        expect(seen(), `${type} of ${part}`).toEqual([detail]);
      }
    }
  });
});

describe('which theme a copy began with', () => {
  const themes = [...BUILT_IN, mijn, avond];
  const mine = (): PanelLook => ({ ...look('own', { theme: mijn.id }), themes });
  const saves = (panel: MhThemePanel) => record<LookSave>(panel, 'look-save');

  /** Each page that begins with the theme shown, and the button on it that keeps what was made. */
  const PAGES = [
    ['Bijstellen', (panel: MhThemePanel) => button(panel, 'Bewaren als mijn thema')],
    ['Alle waarden', (panel: MhThemePanel) => deepAll(inside(panel, 'mh-all-values'), 'mh-button').find((one) => one.textContent!.trim() === 'Bewaren als mijn thema')!],
    ['Letters, iconen en vormen', (panel: MhThemePanel) => deep(inside(panel, 'mh-style-step'), '.save')],
  ] as const;
  const calm = async (panel: MhThemePanel): Promise<void> => { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); await settle(panel); } };

  test.each(PAGES)('goes along from "%s", also when another one is shown meanwhile', async (name, save) => {
    const panel = await open(mine(), { picks: {} });
    const saved = saves(panel);
    button(panel, name).click();
    await calm(panel);
    panel.look = { ...mine(), device: { ...mine().device, theme: 'glas' } };
    await calm(panel);
    save(panel).click();
    expect(saved.map(({ from, file }) => [from, file.id === mijn.id])).toEqual([[mijn.id, false]]);
    expect(saved[0]).toMatchObject({ poor: 0, cssFrom: 'house', takenIn: false });
  });

  test.each(PAGES)('"%s" goes on with the CSS of somebody else as such, and names its theme, also when another one is shown meanwhile', async (name, save) => {
    const theirs: ThemeFile = { ...avond, format: 2, css: { version: 1, text: '::part(tile) { box-shadow: 0 0 4px #33ff33 }' } };
    const shows = (theme: string): PanelLook => ({ ...look('edit'), house: { theme, seed: null, mode: 'light' }, themes: [...BUILT_IN, theirs], cssFrom: { [theirs.id]: 'other' }, takenIn: [theirs.id] });
    const panel = await open(shows(theirs.id), { picks: {} });
    const saved = saves(panel);
    button(panel, name).click();
    await calm(panel);
    const lead = () => /Begint bij ([^.,]*)[.,]/.exec(renderedText(inside(panel, 'mh-sheet')))?.[1];
    expect(lead()).toBe('Avondlicht');
    panel.look = shows('glas');
    await calm(panel);
    expect(lead()).toBe('Avondlicht');
    save(panel).click();
    expect(saved.map(({ cssFrom, takenIn, from, file }) => [cssFrom, takenIn, from, file.css])).toEqual([['other', true, theirs.id, theirs.css]]);
  });

  // the app asks before the whole house gets what is hard to read: at once, or once it has drawn what was kept
  test.each(PAGES.flatMap(([name, save]) => [[name, 'at once', save], [name, 'a moment later', save]] as const))('a question about what "%s" keeps has the focus, asked %s', async (name, when, save) => {
    const panel = await open(mine(), { picks: {} });
    const question = await mount<MhDialog>('mh-dialog', { heading: 'Heel het huis' }, '<mh-button slot="actions" data-autofocus>Annuleren</mh-button>');
    const no = question.querySelector('mh-button')!;
    const ask = (): void => { question.open = true; };
    panel.addEventListener('look-save', () => { if (when === 'at once') ask(); else queueMicrotask(ask); });
    button(panel, name).click();
    await calm(panel);
    save(panel).focus();
    save(panel).click();
    await calm(panel);
    expect([question.open, inside<MhSheet>(panel, 'mh-sheet').back]).toEqual([true, false]);
    expect(document.activeElement).toBe(no);
    question.open = false;
    await calm(panel);
    expect(deepActiveElement()).toBe(inside<MhSheet>(panel, 'mh-sheet').panel);
  });

  test('stays out of what was taken in from somebody else', async () => {
    const panel = await open(mine());
    const saved = saves(panel);
    button(panel, 'Thema van een ander').click();
    await settle(panel);
    inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toShareCode({ ...avond, id: 't-zzzzzzzzzzzzzzzz' }) }, bubbles: true, composed: true }));
    await settle(panel);
    button(panel, 'Bewaren en gebruiken').click();
    expect(saved.map((one) => 'from' in one)).toEqual([false]);
  });
});

test('as long as nobody chose a base colour, that of a theme that brings one along is the chosen one', async () => {
  const swatches = async (theme: ThemeFile, seed: string | null) => {
    const own = await open({ ...look('own', { theme: theme.id, seed }), themes: [...BUILT_IN, theme] });
    const house = await open({ ...look('edit'), house: { theme: theme.id, seed, mode: 'auto' }, themes: [...BUILT_IN, theme] });
    return [own, house].map((panel) => (inside(panel, 'mh-swatch-group') as HTMLElement & { value: string }).value);
  };
  const DEFAULT = rustigExpressive.color.defaultSeed;
  expect(await swatches({ ...mijn, seed: '#6750a4' }, null)).toEqual(['#6750a4', '#6750a4']);
  expect(await swatches({ ...mijn, seed: '#6750a4' }, '#a6422a')).toEqual(['#a6422a', '#a6422a']);
  expect(await swatches(mijn, null)).toEqual([DEFAULT, DEFAULT]);
  // one that keeps its own colour goes on as it was: what is chosen here is for the themes that take it
  expect(await swatches({ ...mijn, seed: '#6750a4', userSeed: false }, null)).toEqual([DEFAULT, DEFAULT]);
});

describe('colours of a theme that follow the house, in Alle waarden', () => {
  const by: ThemeFile = { ...avond, id: 't-bbbbbbbbbbbbbbbb', name: 'Strand' };
  const live = { house: { south: true as const }, themes: { [by.id]: { seed: BY_SKY, both: { 'page-bg': BY_SKY } } } };
  const shown: PanelLook = { ...look('own', { theme: by.id, mode: 'sun' }), themes: [...BUILT_IN, by] };
  const night = { from: 'night', to: 'night', share: 0 } as const;
  const all = async (more: Record<string, unknown>) => {
    const panel = await open(shown, { live, stand: night, ...more });
    const previews = record<LookPreview>(panel, 'look-preview');
    const saves = record<LookSave>(panel, 'look-save');
    button(panel, 'Alle waarden').click();
    await settle(panel);
    return { panel, previews, saves, values: inside<MhAllValues>(panel, 'mh-all-values') };
  };
  const say = (values: MhAllValues, type: string, detail: unknown) => values.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

  test('as long as the app gives no house all is as it was', async () => {
    const { panel, previews, saves, values } = await all({});
    expect(values.house).toBeUndefined();
    say(values, 'values-preview', { file: by, cssFrom: 'house' });
    expect(previews.at(-1)).toStrictEqual({ file: by, cssFrom: 'house', from: by.id });
    say(values, 'look-save', { file: by, poor: 0, cssFrom: 'house', takenIn: false });
    expect(Object.keys(saves[0]!)).toEqual(['file', 'poor', 'cssFrom', 'takenIn', 'from']);
    await settle(panel);
  });

  test('with one: what the theme follows it began with, its devices, the sky and the seasons, and how much room is left', async () => {
    const { ctx } = textHouse();
    const slots = { [by.id]: { mood: { deviceId: 'lamp' } } };
    const house = { ctx, weather: null, slots, lamps: (id: string) => (id === by.id ? ['mood'] : []) };
    const { panel, previews, saves, values } = await all({ house, sunDark: true });
    expect(values.house).toEqual({ ctx, live: live.themes[by.id], slots: slots[by.id], sky: night, weather: null, south: true, bySun: true, room: expect.any(Number), still: undefined });
    expect(values.house!.room).toBeLessThan(262_144);
    expect(values.lamps).toEqual(['mood']);
    // a try-out goes on with what is followed, and with the one moment that is looked at
    const trial = { layer: 'both', name: 'page-bg', moment: 'night' } as const;
    say(values, 'values-preview', { file: by, cssFrom: 'house', live: live.themes[by.id], trial });
    expect(previews.at(-1)).toStrictEqual({ file: by, cssFrom: 'house', live: live.themes[by.id], trial, from: by.id });
    say(values, 'look-save', { file: by, poor: 0, cssFrom: 'house', takenIn: false, live: null, slots: {} });
    expect(previews.at(-1)).toStrictEqual({ file: null });
    expect(saves).toMatchObject([{ live: null, slots: {}, from: by.id }]);
    // light and dark go with the device as long as nobody knows of the sun
    panel.sunDark = null;
    await settle(panel);
    button(panel, 'Alle waarden').click();
    await settle(panel);
    expect(inside<MhAllValues>(panel, 'mh-all-values').house!.bySun).toBe(false);
    // another theme has no devices yet, and where nobody can keep them there are none at all
    panel.house = { ...house, slots: {} };
    panel.liveOff = true;
    await settle(panel);
    expect(inside<MhAllValues>(panel, 'mh-all-values').house).toMatchObject({ slots: {}, still: 'follow.off' });
    panel.house = { ctx, weather: null };
    panel.liveOff = false;
    panel.look = { ...shown, device: { ...shown.device, helder: true } };
    await settle(panel);
    expect(inside<MhAllValues>(panel, 'mh-all-values').house).toMatchObject({ slots: undefined, still: 'follow.helder' });
    // closing the window ends it all, with the moment that was looked at
    say(inside(panel, 'mh-all-values'), 'values-preview', { file: by, cssFrom: 'house', live: undefined, trial });
    panel.open = false;
    await settle(panel);
    expect(previews.at(-1)).toStrictEqual({ file: null });
  });
});
