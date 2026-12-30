// @vitest-environment happy-dom
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { TemplateEntry, TemplateKinds, TemplatesDoc } from '../../../src/templates/types';
import type { ThemeFile } from '../../../src/theme/look';
import { withPicks } from '../../../src/theme/picks';
import { computeLook, styleOf } from '../../../src/theme/styles';
import type { UiContext } from '../../../src/ui/app/context';
import { previewTile, TILE_EVENTS, type MhPackPreview, type PackWaiting } from '../../../src/ui/parts/pack-preview';
import '../../../src/ui/parts/pack-preview';
import { cap, device } from '../../helpers/build';
import { deep, renderedText } from '../../helpers/deep';
import { mount } from '../../helpers/mount';
import { plainTheme } from '../../helpers/style-packs';
import { fakeFiles, filesContext } from '../../helpers/files';
import { textHouse } from '../../helpers/text-house';

// One tile as a package draws it, for in the window where it is taken in: it is only to look at.

/** What was written in each sheet last: not every name in it is known to a page without a browser. */
const written = new Map<CSSStyleSheet, string>();
const replace = CSSStyleSheet.prototype.replaceSync;
beforeEach(() => { vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function (this: CSSStyleSheet, text) { written.set(this, text); replace.call(this, text); }); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const writtenOn = (root: ShadowRoot): string => root.adoptedStyleSheets.map((sheet) => written.get(sheet) ?? '').join('\n');

const RING = 'tpl-aaaaaaaaaaaaaaaa';
const SUN = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>')}`;
const ring = (inside = '<name/><text>Maan</text>', more = '', kinds = 'light'): string => `<template name="Maanring" for="${kinds}">${more}<face size="small wide">${inside}</face></template>`;
const docOf = (text: string, kinds: TemplateKinds = { light: RING }): TemplatesDoc => ({
  revision: 0, items: [{ id: RING, text, rev: 1, from: 'other', consent: 1 } satisfies TemplateEntry], themes: { [THEME.id]: { kinds, items: [RING], files: [] } },
});
const CSS = '::part(tile) { border-radius: 4px; }\n::part(tile) { animation: glow 2s infinite; }\n::part(tile-backdrop) { background-image: url("asset:maan"); filter: blur(2px); }\n@keyframes glow { to { opacity: 0.5; } }\n';
const THEME: ThemeFile = plainTheme({ format: 2, app: '1.9.0', values: { light: { 'tile-bg': '#101820' } }, css: { version: 2, text: CSS } });
const MOON: PackWaiting = { asked: 'maan', name: 'maan', kind: 'icon', bytes: 90, for: [], preview: SUN, colours: ['#c0c0c0', '#8080ff'], why: null };

type Shown = MhPackPreview & { updateComplete: Promise<unknown> };
type Tile = HTMLElement & { spec: TileSpec; ctx: UiContext; updateComplete: Promise<unknown> };

async function show(props: Partial<MhPackPreview> = {}, house = textHouse()) {
  const example = previewTile(props.doc?.themes[THEME.id]?.kinds ?? {}, house.ctx);
  const view: Shown = await mount<MhPackPreview>('mh-pack-preview', { ctx: house.ctx, file: THEME, seed: '#3a5ba9', mode: 'light', example, ...props });
  const tile = (): Tile => view.shadowRoot!.querySelector<Tile>('.shown')!;
  const rest = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) { await view.updateComplete; await tile().updateComplete; } };
  await rest();
  return {
    house, view, tile, rest,
    words: () => renderedText(tile()).replace(/\s+/g, ' ').trim(),
    css: () => written.get(view.shadowRoot!.adoptedStyleSheets.at(-1)!) ?? '',
  };
}

describe('what it is shown on', () => {
  test('a tile of the first kind that the package draws and this house has', () => {
    const { ctx } = textHouse();
    expect(previewTile({ climate: RING, sensor: RING, light: RING }, ctx)).toMatchObject({ spec: { kind: 'sensor', deviceId: 'out' }, samples: [] });
    expect(previewTile({ light: RING }, ctx)).toMatchObject({ spec: { kind: 'light', deviceId: 'lamp' }, samples: [] });
    expect(previewTile({}, ctx)).toMatchObject({ spec: { kind: 'light', deviceId: 'lamp' } });
    // a kind that stays the plain tile has nothing to show
    expect(previewTile({ sensor: false, light: RING }, ctx).spec.kind).toBe('light');
  });

  test('one of the example house where nobody has any', () => {
    const { ctx } = textHouse();
    const made = previewTile({ climate: RING }, ctx);
    expect(made.spec.kind).toBe('climate');
    expect(made.samples.map(({ id }) => id)).toEqual([(made.spec as { deviceId: string }).deviceId]);
    expect(ctx.store.getDevice(made.samples[0]!.id)).toBeUndefined();
  });

  test('never one that cannot be reached now', () => {
    const lock = device({ id: 'door', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { title: 'Op slot', type: 'boolean', setable: true, value: true })] });
    expect(previewTile({ guard: RING }, textHouse([lock]).ctx)).toMatchObject({ spec: { deviceId: 'door' }, samples: [] });
    expect(previewTile({ guard: RING }, textHouse([{ ...lock, available: false }]).ctx).samples).toHaveLength(1);
  });
});

describe('the tile', () => {
  test('has the colours of the package on itself, and nothing of them gets on the page', async () => {
    const before = document.documentElement.getAttribute('style');
    const { view } = await show();
    const tokens = computeLook(styleOf(THEME), { seed: '#3a5ba9', mode: 'light', density: 'comfortable' }, false);
    expect(view.style.getPropertyValue('--tile-bg')).toBe('#101820');
    expect(view.style.getPropertyValue('--c-primary')).toBe(tokens['--c-primary']);
    expect(document.documentElement.getAttribute('style')).toBe(before);
    view.mode = 'dark';
    await view.updateComplete;
    expect(view.style.getPropertyValue('--tile-bg')).not.toBe('#101820');
  });

  test.each([['keeps its own base colour', false, '#3a5ba9'], ['leaves the base colour to the house', true, '#3b6939']])('of a theme that %s is in that colour', async (_what, userSeed, shows) => {
    const file: ThemeFile = { ...THEME, seed: '#3a5ba9', userSeed };
    const { view, rest } = await show({ file, seed: '#3b6939' });
    for (const mode of ['light', 'dark'] as const) {
      view.mode = mode;
      await rest();
      const tokens = computeLook(styleOf(file), { seed: shows, mode, density: 'comfortable' }, false);
      expect(view.style.getPropertyValue('--c-primary')).toBe(tokens['--c-primary']);
    }
  });

  test('is the plain one until it is given templates, and then that of the package', async () => {
    const { view, words, rest } = await show();
    expect(words()).toContain('Leeslamp');
    expect(words()).not.toContain('Maan');
    view.doc = docOf(ring());
    await rest();
    expect(words()).toContain('Maan');
  });

  test('is the plain one as long as a device that the template needs is not chosen', async () => {
    const { view, words, rest } = await show({ doc: docOf(ring(undefined, '<slot name="buiten" label="Buiten" for="sensor"/>')) });
    expect(words()).not.toContain('Maan');
    view.slots = { buiten: { deviceId: 'out' } };
    await rest();
    expect(words()).toContain('Maan');
  });

  test('says what the device of this house says now', async () => {
    const { house, words, rest } = await show();
    expect(words()).toContain('80%');
    house.change('lamp', 'dim', 0.4);
    await rest();
    expect(words()).toContain('40%');
  });
});

describe('own CSS', () => {
  const pageSheets = (): number => document.adoptedStyleSheets.length;

  test('reaches this tile alone, and only the narrow list until it is allowed', async () => {
    const before = pageSheets();
    const { view, css, rest } = await show();
    expect(css()).toContain('.shown::part(tile)');
    expect(css()).not.toContain('mh-app');
    expect(css()).not.toMatch(/blur|keyframes|animation/);
    view.allowed = true;
    await rest();
    expect(css()).toContain('blur(2px)');
    expect(pageSheets()).toBe(before);
    view.off = true;
    await rest();
    expect(css()).toBe('');
  });

  test('shows the pictures that wait here, without an address of the house', async () => {
    const { view, css, rest } = await show({ allowed: true });
    expect(css()).not.toContain('data:');
    view.waiting = [MOON];
    await rest();
    expect(css()).toContain(`url("${SUN}")`);
    // one that does not come in is not shown either
    view.waiting = [{ ...MOON, why: 'svg' }];
    await rest();
    expect(css()).not.toContain('data:');
  });

  test('of a template is as narrow as that of the theme', async () => {
    const styled = ring().replace('</template>', '<css>::part(tpl) { color: #ffffff; } ::part(block-name) { filter: blur(3px); }</css></template>');
    const { view, tile, rest } = await show({ doc: docOf(styled) });
    const inTemplate = (): string => writtenOn(deep(tile(), 'mh-template-face').shadowRoot!);
    expect(inTemplate()).not.toContain('blur(3px)');
    view.allowed = true;
    await rest();
    expect(inTemplate()).toContain('blur(3px)');
  });
});

describe('the files that wait', () => {
  test('are in the template by the name they get, and those of the house by theirs', async () => {
    const source = fakeFiles([{ name: 'ster', kind: 'icon' }]);
    const files = filesContext(source);
    const { tile } = await show({ doc: docOf(ring('<icon src="asset:maan"/><icon src="asset:ster"/><name/>')), files, waiting: [MOON] });
    const { files: given } = tile().ctx;
    expect(given!.find('asset:maan', 'icon')).toMatchObject({ info: { name: 'maan', kind: 'icon' } });
    expect(given!.find('asset:maan', 'icon')!.address()).toBe(SUN);
    expect(given!.find('asset:maan', 'photo')).toBeNull();
    expect(given!.find('asset:ster', 'icon')!.address()).toBe(files.find('asset:ster', 'icon')!.address());
    expect(source.add).not.toHaveBeenCalled();
  });

  test('in the red of an alarm lie on no tile, as they will not on the dashboard', async () => {
    const { tile } = await show({ waiting: [{ ...MOON, colours: ['#ba1a1a'], average: '#ba1a1a' }] });
    expect(tile().ctx.files!.find('maan', 'icon')!.info.noTile).toBe(true);
  });

  test('stand for the icons that the theme chose them for', async () => {
    const file = withPicks(THEME, { iconFile: { icon: 'lightbulb', ref: { file: 'asset:maan', colours: false } } });
    const { tile } = await show({ file, waiting: [MOON] });
    expect(tile().ctx.style!.iconFiles).toMatchObject({ lightbulb: { file: 'asset:maan' } });
  });
});

describe('nothing comes of whatever is done with it', () => {
  /** Every event that something a tile imports can send. */
  function sentByTiles(): string[] {
    const files = new Map<string, string>();
    const visit = (file: string): void => {
      if (files.has(file) || !existsSync(file)) return;
      const text = readFileSync(file, 'utf8');
      files.set(file, text);
      for (const [, path] of [...text.matchAll(/^(?:import|export)(?! type)[^;]*?'(\.[^']+)';/gm), ...text.matchAll(/import\('(\.[^']+)'\)/g)]) visit(`${join(dirname(file), path!)}.ts`);
    };
    visit(join(__dirname, '../../../src/ui/tiles/index.ts'));
    const names = new Set<string>();
    for (const [file, text] of files) {
      if (!file.includes('/src/ui/')) continue;
      for (const [, name] of text.matchAll(/new CustomEvent(?:<[^(]*>)?\('([a-z-]+)'/g)) names.add(name!);
      for (const [, one, other] of text.matchAll(/new CustomEvent\(\w+ \? '([a-z-]+)' : '([a-z-]+)'/g)) { names.add(one!); names.add(other!); }
      for (const [, told] of text.matchAll(/new CustomEvent(?:<[^(]*>)?\((\w+)[,)]/g)) {
        for (const [, all] of text.matchAll(new RegExp(`\\(${told}: ((?:'[a-z-]+'(?: \\| )?)+)`, 'g'))) for (const [, one] of all!.matchAll(/'([a-z-]+)'/g)) names.add(one!);
      }
    }
    return [...names].sort();
  }

  test('of all that a tile can tell the page hears nothing', async () => {
    const sent = sentByTiles();
    expect(sent.length).toBeGreaterThan(15);
    expect(sent.filter((name) => !TILE_EVENTS.includes(name))).toEqual([]);
    const { tile } = await show({ doc: docOf(ring()) });
    const heard: string[] = [];
    for (const name of TILE_EVENTS) document.addEventListener(name, () => heard.push(name));
    for (const name of TILE_EVENTS) tile().dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail: {} }));
    expect(heard).toEqual([]);
  });

  test('it cannot be reached by touch, by keyboard or by a screen reader, and its actions are empty', async () => {
    const { house, view, tile } = await show();
    expect([view.getAttribute('aria-hidden'), view.hasAttribute('inert')]).toEqual(['true', true]);
    const { actions, store } = tile().ctx;
    actions.toggle(tile().spec as Parameters<typeof actions.toggle>[0]);
    actions.slide('lamp', 'dim', 0.1, true);
    const send = vi.fn(async () => {});
    await store.control('lamp', 'dim', 0.1, send);
    expect(send).not.toHaveBeenCalled();
    for (const spy of Object.values(house.actions)) expect(spy).not.toHaveBeenCalled();
    expect(house.store.getDevice('lamp')!.capabilities['dim']!.value).toBe(0.8);
  });

  test('it is gone with everything it hung on the page', async () => {
    const add = vi.fn();
    const taken = vi.fn();
    vi.stubGlobal('FontFace', class { constructor(readonly family: string) {} load = async () => this; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: Object.assign(new EventTarget(), { add, delete: taken }) });
    const letters: PackWaiting = { asked: 'krul', name: 'krul', kind: 'font', bytes: 9, for: [], preview: null, why: null, contents: new Uint8Array(9) };
    const file = plainTheme({ format: 2, app: '1.9.0', values: { both: { 'font-family': 'asset:krul' } } });
    const { view } = await show({ file, waiting: [letters] });
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(view.style.getPropertyValue('--font-family')).toContain('"own-krul"');
    view.remove();
    expect(taken.mock.calls).toEqual(add.mock.calls);
    Reflect.deleteProperty(document, 'fonts');
  });

  test('also when something of it changed just before it went', async () => {
    const there = new Set<unknown>();
    vi.stubGlobal('FontFace', class { constructor(readonly family: string) {} load = async () => this; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: Object.assign(new EventTarget(), { add: (face: unknown) => { there.add(face); }, delete: (face: unknown) => there.delete(face) }) });
    const letters: PackWaiting = { asked: 'krul', name: 'krul', kind: 'font', bytes: 9, for: [], preview: null, why: null, contents: new Uint8Array(9) };
    const file = plainTheme({ format: 2, app: '1.9.0', values: { both: { 'font-family': 'asset:krul' } } });
    const { view } = await show({ file, waiting: [letters] });
    await vi.waitFor(() => expect(there.size).toBe(1));
    view.mode = 'dark';
    view.remove();
    await view.updateComplete;
    await new Promise((done) => { setTimeout(done); });
    expect(there.size).toBe(0);
    // and it is there again with the preview
    document.body.append(view);
    await vi.waitFor(() => expect(there.size).toBe(1));
    view.remove();
    expect(there.size).toBe(0);
    Reflect.deleteProperty(document, 'fonts');
  });
});
