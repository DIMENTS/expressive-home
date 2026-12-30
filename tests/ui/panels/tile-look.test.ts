// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import type { TilePatch } from '../../../src/layout/edit';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import { chooseTemplate } from '../../../src/templates/choose';
import { createPreparer } from '../../../src/templates/prepare';
import type { TemplateLibrary } from '../../../src/templates/source';
import type { TemplateEntry, TemplateKinds } from '../../../src/templates/types';
import type { Slots } from '../../../src/value-text/types';
import type { UiContext } from '../../../src/ui/app/context';
import { createLayouts } from '../../../src/ui/app/layouts';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhRadioList } from '../../../src/ui/parts/radio-list';
import type { OpenTemplate } from '../../../src/ui/panels/templates-library';
import '../../../src/ui/panels/tile-look';
import { drawnBy, hasLook, type MhTileLook } from '../../../src/ui/panels/tile-look';
import { createNoTemplates } from '../../../src/templates/source';
import type { StyleContext, WidgetContext } from '../../../src/ui/app/context';
import type { WidgetFile } from '../../../src/widgets/widget-file';
import { drawing } from '../../helpers/drawing-widgets';
import { cameras } from '../../helpers/cameras';
import { deepAll, renderedText } from '../../helpers/deep';
import { guards } from '../../helpers/devices';
import { hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { key, mount, record } from '../../helpers/mount';
import { fakeTemplates, templatesContext } from '../../helpers/templates';
import { buttonIn, offered, pickDevice, textHouse } from '../../helpers/text-house';

// What a tile is drawn with, chosen for that tile, and the devices that its template asks for.

afterEach(() => { document.body.replaceChildren(); });

const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();
const ID = (n: number): string => `tpl-${String(n).padStart(16, '0')}`;
const THEME = 't-0123456789abcdef';
const slot = (name: string, label: string, kinds = 'any', optional = false): string => `<slot name="${name}" label="${label}" for="${kinds}"${optional ? ' optional="true"' : ''}/>`;
const text = (name: string, kinds = 'any', before = ''): string => `<template name="${name}" for="${kinds}">${before}<face size="small"><name/></face></template>`;
const [ROUND, STRAK, RING, WAITS, BROKEN, PLACES, GONE] = [1, 2, 3, 4, 5, 6, 7].map(ID) as [string, string, string, string, string, string, string];
const ENTRIES: Partial<TemplateEntry>[] = [
  { id: ROUND, text: text('Ronde dimmer', 'light') },
  { id: STRAK, text: text('Strak') },
  { id: RING, text: text('Ring', 'climate') },
  { id: WAITS, text: text('Van buiten', 'light'), from: 'other', waiting: true },
  { id: BROKEN, text: text('Kapot', 'light').replace('<name/>', '<nam/>') },
  { id: PLACES, text: text('Met buiten', 'light', slot('buiten', 'Buiten', 'sensor multi') + slot('accu', 'De accu', 'any', true)) },
];
const LAMP: Slots = { buiten: { deviceId: 'out', capabilityId: 'measure_temperature' } };

interface How {
  template?: TileLayout['template']; device?: Device; spec?: TileSpec; kinds?: TemplateKinds; themeSlots?: Slots; entries?: Partial<TemplateEntry>[];
  safe?: boolean; contrast?: boolean; paused?: boolean; names?: Record<string, string>; props?: Partial<MhTileLook>;
  widgets?: Partial<WidgetContext>; style?: Partial<StyleContext>;
}

/** A house with templates, and a tile in it, as the app gives them to the panel. */
async function look({ template, device, spec, kinds = {}, themeSlots, entries = ENTRIES, safe = false, contrast = false, paused = false, names, props = {}, widgets, style }: How = {}) {
  const house = textHouse(device ? [device] : []);
  const library = fakeTemplates();
  library.put(entries, Object.keys(kinds).length > 0 ? { [THEME]: { kinds, items: [], files: [] } } : {}, paused);
  const prepare = createPreparer();
  const ctx: UiContext = {
    ...house.ctx, ...(names ? { names: () => names } : {}), ...(style ? { style: style as StyleContext } : {}),
    ...(widgets ? { widgets: { boards: () => [], openBoard: () => {}, ...widgets } } : {}),
    templates: templatesContext(library, { choose: (of, on) => chooseTemplate(of, on, {
      doc: library.list(), theme: THEME, themeSlots: themeSlots ? { [THEME]: themeSlots } : {}, prepare, getDevice: (id) => house.ctx.store.getDevice(id), writtenHere: library.writtenHere, safe, contrast,
    }) }),
  };
  const on = device ?? house.ctx.store.getDevice('lamp')!;
  const tile = tileLayout(spec ?? tilesFor(on)[0]!, { id: 't-1', ...(template ? { template } : {}) });
  const element = await mount<MhTileLook>('mh-tile-look', { ctx, library, tile, device: on, whole: true, ...props });
  const rest = async (): Promise<void> => { for (let i = 0; i < 16; i += 1) { await Promise.resolve(); await element.updateComplete; } };
  await rest();
  const patches = record<{ patch: TilePatch }>(document.body, 'set-tile');
  const list = () => element.shadowRoot!.querySelector<MhRadioList>('mh-radio-list');
  return {
    house, library, ctx, tile, element, rest, patches, list,
    options: () => list()!.options.map(({ label }) => label),
    chosen: () => list()!.options.find(({ id }) => id === list()!.value)?.label,
    /** Somebody takes a choice, and the dashboard follows. */
    choose: async (label: string): Promise<void> => {
      const { id } = list()!.options.find((one) => one.label === label)!;
      list()!.shadowRoot!.querySelector<HTMLElement>(`[data-id="${id}"]`)!.click();
      await rest();
    },
    apply: async (next: TileLayout['template'] | null): Promise<void> => {
      const { template: _was, ...plain } = element.tile!;
      element.tile = next ? { ...plain, template: next } : plain;
      await rest();
    },
    row: async (): Promise<string> => {
      element.whole = false;
      await rest();
      return ['h3', '.row'].map((part) => says(element.shadowRoot!.querySelector(part)!)).join(' ');
    },
    note: () => element.shadowRoot!.querySelector('mh-note')?.textContent!.trim() ?? null,
    press: async (label: string): Promise<void> => { buttonIn(element.shadowRoot!, label).focus(); buttonIn(element.shadowRoot!, label).click(); await rest(); },
  };
}

describe('where there is a choice', () => {
  test('not without templates, not on a camera or a widget, and not in a house that has none', async () => {
    const { ctx, library, tile, element, rest } = await look();
    const { templates: _none, ...without } = ctx;
    expect(hasLook(ctx, library, tile.spec)).toBe(true);
    const camera = tilesFor(cameras.mains())[0]!;
    const widget = { kind: 'widget', id: 't-w', ref: 'app:clock', size: 'single', settings: {} } as unknown as TileSpec;
    const cases: [UiContext | undefined, TemplateLibrary | undefined, TileSpec][] = [[undefined, library, tile.spec], [without, library, tile.spec], [ctx, undefined, tile.spec], [ctx, createNoTemplates(), tile.spec], [ctx, library, camera], [ctx, library, widget]];
    expect(camera.kind).toBe('camera');
    for (const [at, [given, from, spec]] of cases.entries()) {
      expect([at, hasLook(given, from, spec)]).toEqual([at, false]);
      Object.assign(element, { ctx: given, library: from, tile: tileLayout(spec) });
      await rest();
      expect([at, says(element)]).toEqual([at, '']);
    }
  });

  test('while the templates are on their way, or the app is too old, it says so and nothing can be chosen', async () => {
    const shown = await look({ template: { use: ROUND } });
    for (const [why, sentence] of [['wait', 'De sjablonen worden opgehaald…'], ['update', 'Werk de app op de Homey bij om sjablonen te gebruiken.']] as const) {
      shown.library.say({ why });
      shown.element.whole = true;
      await shown.rest();
      expect([why, shown.list(), says(shown.element)]).toEqual([why, null, sentence]);
      expect(await shown.row()).toBe(`Uiterlijk ${sentence}`);
      expect(shown.element.shadowRoot!.querySelector('mh-button')).toBeNull();
    }
  });
});

describe('the row in the settings of a tile', () => {
  test('it says what the tile has, and leads to the choices', async () => {
    expect(await (await look({ kinds: { light: ROUND } })).row()).toBe('Uiterlijk Zoals het thema Nu Ronde dimmer Wijzigen');
    expect(await (await look()).row()).toBe('Uiterlijk Zoals het thema Nu Gewone tegel Wijzigen');
    expect(await (await look({ template: { use: STRAK } })).row()).toBe('Uiterlijk Strak Wijzigen');
    const plain = await look({ template: { use: false }, kinds: { light: ROUND } });
    expect(await plain.row()).toBe('Uiterlijk Gewone tegel Wijzigen');
    const asked = record(plain.element, 'pick-look');
    await plain.press('Uiterlijk wijzigen');
    expect(asked).toHaveLength(1);
  });

  test('of one that is not drawn it says why', async () => {
    expect(await (await look({ template: { use: PLACES } })).row()).toBe('Uiterlijk Met buiten Kies Buiten. Tot die tijd is het de gewone tegel. Wijzigen');
    expect(await (await look({ template: { use: GONE } })).row()).toBe('Uiterlijk Gewone tegel Dit sjabloon is weggegooid. Het is nu de gewone tegel. Wijzigen');
  });
});

describe('the choices', () => {
  test('as the theme, the plain tile, and only the templates that are for this kind of tile', async () => {
    const shown = await look({ kinds: { light: ROUND } });
    expect(shown.list()!.label).toBe('Kies een sjabloon');
    expect(shown.options()).toEqual(['Zoals het thema · Nu Ronde dimmer', 'Gewone tegel', 'Kapot · heeft een fout: de tegels tonen de gewone tegel.', 'Met buiten', 'Ronde dimmer', 'Strak', 'Van buiten · wacht op je ja']);
    expect(shown.chosen()).toBe('Zoals het thema · Nu Ronde dimmer');
    expect((await look({ device: guards.lock })).options()).toEqual(['Zoals het thema · Nu Gewone tegel', 'Gewone tegel', 'Strak']);
  });

  test('each of them is one change of the tile, and the dashboard shows it', async () => {
    const shown = await look({ kinds: { light: ROUND } });
    for (const [label, template] of [['Strak', { use: STRAK }], ['Gewone tegel', { use: false }], ['Zoals het thema · Nu Ronde dimmer', null]] as const) {
      const before = shown.patches.length;
      await shown.choose(label);
      expect(shown.patches.slice(before)).toEqual([{ patch: { template } }]);
      await shown.apply(template);
      expect(shown.chosen()).toBe(label);
    }
    expect(shown.library.change).not.toHaveBeenCalled();
  });

  test('what was thrown away or is no longer for this kind stays in sight, and nothing changes by itself', async () => {
    const gone = await look({ template: { use: GONE } });
    expect([gone.options().at(-1), gone.chosen(), gone.note()]).toEqual(['Dit sjabloon is weggegooid. Het is nu de gewone tegel.', 'Dit sjabloon is weggegooid. Het is nu de gewone tegel.', null]);
    const other = await look({ template: { use: RING } });
    expect([other.options().at(-1), other.chosen(), other.note()]).toEqual(['Ring', 'Ring', 'Ring is niet voor deze soort tegel.']);
    const widget = await look({ template: { use: 'widget:ring' } });
    expect([widget.chosen(), widget.note()]).toEqual(['Hier staat een tegelwidget. Deze versie tekent hem niet.', null]);
    expect(await widget.row()).toBe('Uiterlijk Gewone tegel Hier staat een tegelwidget. Deze versie tekent hem niet. Wijzigen');
    // such a tile looks as the theme says for as long as its widget does not draw it
    const under = await look({ template: { use: 'widget:ring' }, kinds: { light: ROUND } });
    expect([under.chosen(), under.note()]).toEqual(['Hier staat een tegelwidget. Deze versie tekent hem niet.', null]);
    expect(await under.row()).toBe('Uiterlijk Ronde dimmer Hier staat een tegelwidget. Deze versie tekent hem niet. Wijzigen');
    expect([gone.patches, other.patches, widget.patches, under.patches]).toEqual([[], [], [], []]);
  });

  test('it hears of every change of the templates, and of none once it is gone', async () => {
    const shown = await look({ template: { use: GONE } });
    shown.library.put([...ENTRIES, { id: GONE, text: text('Weer terug') }]);
    await shown.rest();
    expect(shown.chosen()).toBe('Weer terug');
    const heard = shown.library.heard();
    shown.element.remove();
    expect(shown.library.heard()).toBe(heard - 1);
    document.body.append(shown.element);
    await shown.rest();
    expect(shown.library.heard()).toBe(heard);
  });
});

describe('why a tile is the plain one', () => {
  test('every reason has its sentence', async () => {
    const cases: [string, How, string | null][] = [
      ['drawn', { template: { use: STRAK } }, null],
      ['nothing chosen', {}, null],
      ['plain', { template: { use: false } }, null],
      ['plain by the theme', { kinds: { light: false } }, null],
      ['error', { template: { use: BROKEN } }, 'Kapot heeft een fout. Het is nu de gewone tegel.'],
      ['error by the theme', { kinds: { light: BROKEN } }, 'Kapot heeft een fout. Het is nu de gewone tegel.'],
      ['waiting', { template: { use: WAITS } }, 'Van buiten wacht op een ja thuis. Het is nu de gewone tegel.'],
      ['gone by the theme', { kinds: { light: GONE } }, 'Dit sjabloon is weggegooid. Het is nu de gewone tegel.'],
      ['paused', { template: { use: STRAK }, paused: true }, 'De sjablonen staan stil. Zet ze weer aan bij Thema, Sjablonen.'],
      ['safe', { template: { use: STRAK }, safe: true }, 'In de veilige weergave zijn alle tegels gewone tegels.'],
      ['contrast', { template: { use: STRAK }, contrast: true }, 'Met Helder zijn alle tegels gewone tegels.'],
      ['slot', { template: { use: PLACES } }, 'Kies Buiten. Tot die tijd is het de gewone tegel.'],
      ['slot of the theme', { kinds: { light: PLACES } }, 'Kies Buiten bij Thema, Sjablonen. Tot die tijd is het de gewone tegel.'],
    ];
    for (const [what, how, sentence] of cases) expect([what, (await look(how)).note()]).toEqual([what, sentence]);
    // several values, and one of them is that of a lock
    const spec = { kind: 'multi', id: 't-1', deviceId: guards.lock.id, size: 'wide', capabilityIds: ['locked', 'measure_battery'] } as TileSpec;
    const no = await look({ device: guards.lock, spec });
    const cannot = 'Op deze tegel kan geen sjabloon: het dashboard moet de echte stand van het slot of het alarm laten zien.';
    expect([no.list(), says(no.element)]).toEqual([null, cannot]);
    expect(await no.row()).toBe(`Uiterlijk Gewone tegel ${cannot}`);
  });

  test('of a device that is gone it does not say that a lock has to show its state', async () => {
    const shown = await look({ template: { use: STRAK }, props: { device: undefined } });
    expect([shown.note(), shown.chosen()]).toEqual([null, 'Strak']);
    expect(await shown.row()).toBe('Uiterlijk Strak Wijzigen');
  });
});

describe('the devices that a template asks for', () => {
  const heading = (element: MhTileLook) => [...element.shadowRoot!.querySelectorAll('h3')].map((h) => h.textContent);
  const rows = (element: MhTileLook) => deepAll(element, 'mh-slot-list [data-slot], [data-slot]').map(says);

  test('they are chosen for this tile, and one may stay empty', async () => {
    const shown = await look({ template: { use: PLACES } });
    expect(heading(shown.element)).toContain('Apparaten in dit sjabloon');
    expect(rows(shown.element)).toEqual(['Buiten Nog niet gekozen Kiezen', 'De accu Nog niet gekozen · Mag leeg blijven Kiezen']);
    buttonIn(shown.element, 'Kiezen · Buiten').click();
    await shown.rest();
    // the other choices make room for the list with devices
    expect([shown.list(), heading(shown.element)]).toEqual([null, []]);
    await pickDevice(shown.element, 'out', 'measure_temperature');
    await shown.rest();
    expect(shown.patches).toEqual([{ patch: { template: { use: PLACES, slots: LAMP } } }]);
    await shown.apply({ use: PLACES, slots: LAMP });
    expect([shown.note(), shown.chosen()]).toEqual([null, 'Met buiten']);
    expect(rows(shown.element)[0]).toMatch(/^Buiten Buitensensor · Temperatuur/);
  });

  test('the devices that fit come first, and the others can be chosen as well', async () => {
    const entries = [{ id: ID(8), text: text('Volgt', 'light', slot('ander', 'Andere lamp', 'light')) }];
    const shown = await look({ template: { use: ID(8) }, entries });
    buttonIn(shown.element, 'Kiezen · Andere lamp').click();
    await shown.rest();
    expect(offered(shown.element)).toEqual(['Leeslamp', 'Accu', 'Buitensensor']);
  });

  test('one that is gone is called by the name it had', async () => {
    const shown = await look({ template: { use: PLACES, slots: { buiten: { deviceId: 'weg' } } }, names: { weg: 'De oude meter' } });
    expect(rows(shown.element)[0]).toContain('De oude meter');
    expect(shown.note()).toBe('Kies Buiten. Tot die tijd is het de gewone tegel.');
  });

  test('there are none where the tile follows the theme, where a template asks for nothing, or where it cannot be used yet', async () => {
    const asks = text('Van ver', 'light', slot('buiten', 'Buiten'));
    for (const how of [{ kinds: { light: PLACES } }, { template: { use: STRAK } }, { template: { use: false as const } }, { template: { use: ID(8) }, entries: [{ id: ID(8), text: asks, from: 'other' as const, waiting: true as const }] }]) {
      expect(heading((await look(how)).element)).toEqual([]);
    }
  });

  test('another template that asks for the same one keeps the device', async () => {
    const other = { id: ID(8), text: text('Ook buiten', 'light', slot('buiten', 'Buitenlucht', 'sensor')) };
    const shown = await look({ template: { use: PLACES, slots: { ...LAMP, accu: { deviceId: 'accu' } } }, entries: [...ENTRIES, other] });
    await shown.choose('Ook buiten');
    expect(shown.patches).toEqual([{ patch: { template: { use: ID(8), slots: LAMP } } }]);
    await shown.apply({ use: ID(8), slots: LAMP });
    await shown.choose('Strak');
    expect(shown.patches.at(-1)).toEqual({ patch: { template: { use: STRAK } } });
  });

  test('one step back leaves the list with devices, with the focus on what opened it', async () => {
    const shown = await look({ template: { use: PLACES } });
    expect(shown.element.back()).toBe(false);
    buttonIn(shown.element, 'Kiezen · Buiten').click();
    await shown.rest();
    expect(shown.element.back()).toBe(true);
    await shown.rest();
    expect(shown.list()).not.toBeNull();
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host).toBe(buttonIn(shown.element, 'Kiezen · Buiten'));
    // Escape does the same, and does not close the window
    buttonIn(shown.element, 'Kiezen · Buiten').click();
    await shown.rest();
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    key(deepAll(shown.element, 'mh-slot-picker')[0]!, 'Escape');
    await shown.rest();
    document.body.removeEventListener('keydown', outside);
    expect([shown.list() === null, outside.mock.calls.length]).toEqual([false, 0]);
  });
});

describe('the editor', () => {
  const button = (element: MhTileLook) => element.shadowRoot!.querySelector<HTMLElement>('.edit');

  test('nothing leads to it until there is one, and then it opens with this device as the example', async () => {
    expect(button((await look({ template: { use: ROUND } })).element)).toBeNull();
    const shown = await look({ template: { use: ROUND }, props: { editor: true } });
    const opened = record<OpenTemplate>(document.body, 'template-edit');
    expect(button(shown.element)!.textContent!.trim()).toBe('Sjabloon bewerken');
    button(shown.element)!.click();
    expect(opened).toEqual([{ id: ROUND, text: text('Ronde dimmer', 'light'), deviceId: 'lamp' }]);
  });

  test('also for the template of the theme and one with an error, but not for the plain tile', async () => {
    const props = { editor: true };
    for (const [how, there] of [[{ kinds: { light: ROUND } }, true], [{ template: { use: BROKEN } }, true], [{}, false], [{ template: { use: false } }, false], [{ template: { use: GONE } }, false], [{ template: { use: 'widget:ring' } }, false]] as [How, boolean][]) {
      expect([how, button((await look({ ...how, props })).element) !== null]).toEqual([how, there]);
    }
  });

  test('one of somebody else goes past the yes nowhere: at home it cannot be opened here while it waits', async () => {
    const shown = await look({ template: { use: WAITS }, props: { editor: true } });
    expect(button(shown.element)).toBeNull();
    shown.library.say({ where: 'away' });
    await shown.rest();
    expect(button(shown.element)).not.toBeNull();
  });
});

test('what a tile is drawn with, for whatever else has to say something about it', async () => {
  const { ctx, tile, house } = await look({ kinds: { light: ROUND } });
  const lamp = house.ctx.store.getDevice('lamp');
  expect(drawnBy(ctx, tile, lamp)).toBe('Ronde dimmer');
  expect(drawnBy(ctx, { ...tile, template: { use: STRAK } }, lamp)).toBe('Strak');
  expect(drawnBy(ctx, { ...tile, template: { use: false } }, lamp)).toBeNull();
  expect(drawnBy(undefined, tile, lamp)).toBeNull();
});

test('undoing takes back every choice of the dashboard', async () => {
  const HUB = '5f2a00000000000000000c81';
  const shown = await look({ kinds: { light: ROUND } });
  const kept: Record<string, HubLayout> = { [HUB]: hubLayout([overview([ownSection('own:a', [shown.tile])])]) };
  const layouts = createLayouts({
    snapshot: () => shown.ctx.store.getSnapshot(), locale: () => 'nl', appearance: () => ({ theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, sectionSeeds: {} }), setAppearance: vi.fn(),
    stored: (id) => kept[id], store: (id, layout) => { kept[id] = structuredClone(layout); }, startBoard: () => null, lostThemes: () => [], publish: vi.fn(),
  });
  layouts.use(HUB);
  const now = () => kept[HUB]!.dashboards[0]!.sections![0]!.tiles[0]!.template;
  shown.element.addEventListener('set-tile', (event) => {
    layouts.edit({ type: 'set-tile', dashboardId: kept[HUB]!.dashboards[0]!.id, tileId: 't-1', patch: (event as CustomEvent<{ patch: TilePatch }>).detail.patch });
  });
  const seen: (TileLayout['template'] | undefined)[] = [now()];
  for (const label of ['Met buiten', 'Strak', 'Gewone tegel', 'Zoals het thema · Nu Ronde dimmer']) {
    await shown.choose(label);
    seen.push(now());
    await shown.apply(now());
  }
  expect(seen).toEqual([undefined, { use: PLACES }, { use: STRAK }, { use: false }, undefined]);
  for (const before of seen.slice(0, -1).reverse()) {
    layouts.undo();
    expect(now()).toEqual(before);
  }
});

describe('an own widget that draws the tile', () => {
  const RINGS = drawing('ring', 'Lampring', ['light'], { sizes: { cols: [1, 2], rows: [1, 1] } });
  const CLIMATE = drawing('heat', 'Thermostaatring', ['climate']);
  const OF_HOUSE = 'Zoals het thema · Nu Widget: Lampring, zoals in dit hele huis';
  const own = (more: Partial<WidgetContext> = {}, list: WidgetFile[] = [RINGS, CLIMATE]): Partial<WidgetContext> => ({ own: () => list, faces: () => ({}), canDraw: () => true, ...more });

  test('without the app for it the window is what it was', async () => {
    const plain = await look();
    const [before, row] = [says(plain.element), await plain.row()];
    const shown = await look({ widgets: { own: () => [RINGS] } });
    expect([says(shown.element), await shown.row()]).toEqual([before, row]);
    const kept = await look({ widgets: { own: () => [RINGS] }, template: { use: 'widget:ring' } });
    expect(kept.chosen()).toBe('Hier staat een tegelwidget. Deze versie tekent hem niet.');
  });

  test('only the ones for this kind are among the choices, and one is chosen as a template is', async () => {
    const { options, choose, patches, apply, chosen, note, row } = await look({ widgets: own() });
    expect(options()).toEqual(['Zoals het thema · Nu Gewone tegel', 'Gewone tegel', 'Kapot · heeft een fout: de tegels tonen de gewone tegel.', 'Met buiten', 'Ronde dimmer', 'Strak', 'Van buiten · wacht op je ja', 'Widget: Lampring']);
    await choose('Widget: Lampring');
    expect(patches).toEqual([{ patch: { template: { use: 'widget:ring' } } }]);
    await apply({ use: 'widget:ring' });
    expect([chosen(), note()]).toEqual(['Widget: Lampring', null]);
    expect(await row()).toBe('Uiterlijk Widget: Lampring Wijzigen');
  });

  test('where one can be chosen it is said that a drawing comes from its maker', async () => {
    const MAKER = 'Wat een widget tekent, komt van de maker';
    expect(says((await look({ widgets: own() })).element)).toContain(MAKER);
    expect(says((await look({ widgets: own({}, [CLIMATE]) })).element)).not.toContain(MAKER);
    expect(says((await look()).element)).not.toContain(MAKER);
  });

  test('with one for the whole house a tile without a choice says so, and its icon is not its own', async () => {
    const shown = await look({ widgets: own({ faces: () => ({ light: 'ring' }) }), kinds: { light: ROUND } });
    expect([shown.options()[0], shown.note()]).toEqual([OF_HOUSE, null]);
    expect(drawnBy(shown.ctx, shown.tile, shown.house.ctx.store.getDevice('lamp'))).toBe('Lampring');
    expect(await shown.row()).toBe('Uiterlijk Zoals het thema Nu Widget: Lampring, zoals in dit hele huis Wijzigen');
    const plain = await look({ widgets: own({ faces: () => ({ light: 'ring' }) }), template: { use: false } });
    expect(drawnBy(plain.ctx, plain.tile, plain.house.ctx.store.getDevice('lamp'))).toBeNull();
  });

  const pool = (off: boolean, again = vi.fn()) => ({ off: () => off, again }) as unknown as NonNullable<WidgetContext['pool']>;
  test.each<[string, How, string]>([
    ['the size', { widgets: own({}, [drawing('ring', 'Lampring', ['light'], { sizes: { cols: [3, 4], rows: [1, 2] } })]) }, 'Lampring past niet op deze maat; de tegel ziet eruit zoals het thema.'],
    ['stuck', { widgets: own({ pool: pool(true) }) }, 'Lampring liep hier vast; de tegel ziet eruit zoals het thema.'],
    ['another kind', { widgets: own({}, [drawing('ring', 'Lampring', ['climate'])]) }, 'Lampring tekent deze soort tegel niet meer; de tegel ziet eruit zoals het thema.'],
    ['the safe page', { widgets: own({ safe: () => true }), safe: true }, 'Eigen widgets staan nu uit; de tegel ziet eruit zoals het thema.'],
    ['Fully Kiosk', { widgets: own({ facesHeld: () => true }) }, 'Op deze tablet tekenen widgets geen tegels, omdat Fully Kiosk ze te veel kan laten doen. De tegels zien eruit zoals het thema.'],
    ['high contrast', { widgets: own(), style: { plain: true }, contrast: true }, 'Met Helder zijn alle tegels gewone tegels.'],
  ])('one that was chosen and does not draw it says why: %s', async (_name, how, sentence) => {
    const shown = await look({ ...how, template: { use: 'widget:ring' } });
    expect([shown.chosen(), shown.note()]).toEqual(['Widget: Lampring', sentence]);
    expect(await shown.row()).toBe(`Uiterlijk Widget: Lampring ${sentence} Wijzigen`);
  });

  test('one that is gone, and a tile that only the dashboard draws', async () => {
    const gone = await look({ widgets: own({}, []), template: { use: 'widget:ring' } });
    expect([gone.chosen(), gone.note()]).toEqual(['Deze widget is niet meer in dit huis; de tegel ziet eruit zoals het thema.', null]);
    const spec = { kind: 'multi', id: 't-1', deviceId: guards.lock.id, size: 'wide', capabilityIds: ['locked', 'measure_battery'] } as TileSpec;
    const never = await look({ device: guards.lock, spec, widgets: own({}, [drawing('ring', 'Slotring', ['multi'])]), template: { use: 'widget:ring' } });
    expect([never.list(), never.note()]).toEqual([null, 'Op deze tegel kan geen widget tekenen: het dashboard moet de echte stand van het slot of het alarm laten zien.']);
  });

  test('one that got stuck can be tried again', async () => {
    const again = vi.fn();
    const shown = await look({ widgets: own({ faces: () => ({ light: 'ring' }), pool: pool(true, again) }) });
    expect(shown.note()).toContain('Lampring liep hier vast');
    await shown.press('Opnieuw');
    expect(again.mock.calls).toEqual([['ring']]);
    const fine = await look({ widgets: own(), template: { use: 'widget:ring' } });
    expect(fine.element.shadowRoot!.querySelector('mh-button')).toBeNull();
  });

  test('where it cannot be chosen it stands there with the reason', async () => {
    const shown = await look({ widgets: own({ ownAtHomeOnly: () => true }) });
    expect(shown.list()!.options.filter(({ disabled }) => disabled).map(({ label }) => label)).toEqual(['Widget: Lampring']);
    expect(shown.note()).toBe('Eigen widgets verander je alleen thuis.');
    // one that is there already stays, and that is no reason to say it
    const has = await look({ widgets: own({ ownAtHomeOnly: () => true }), template: { use: 'widget:ring' } });
    expect([has.chosen(), has.note()]).toEqual(['Widget: Lampring', null]);
  });

  test('in a panel only one that can fill it draws', async () => {
    const shown = await look({ widgets: own(), template: { use: 'widget:ring' }, props: { panel: true } });
    expect(shown.note()).toBe('Lampring past niet op deze maat; de tegel ziet eruit zoals het thema.');
  });
});
