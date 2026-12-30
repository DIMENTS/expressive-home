// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { applyEdit, type LayoutEdit } from '../../../src/layout/edit';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import type { LinkEvents } from '../../../src/served/link';
import { allowedTemplateCss, createLocalTemplates, LOOKS_TEMPLATES_KEY, TEMPLATES_CSS_KEY, TEMPLATES_KEY } from '../../../src/storage/templates-store';
import { createServedTemplates } from '../../../src/templates/library-source';
import type { TemplateLibrary, TemplatesContext } from '../../../src/templates/source';
import type { TemplateEntry, TemplateKinds, ThemeTemplates } from '../../../src/templates/types';
import { cssFakesAlarm } from '../../../src/theme/css/fake-alarm';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, overPhoto, styleOf, type Style } from '../../../src/theme/styles';
import { createTemplates, type TemplatesShown } from '../../../src/ui/app/templates';
import { cap, device } from '../../helpers/build';
import { fakeFiles, filesContext } from '../../helpers/files';
import { board, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { fakeTemplates } from '../../helpers/templates';

// What the app gives every tile and window of the templates of the house: which one a tile is drawn with now, its own CSS as
// this device may have it, and when all of that is another one.

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const [THEME, OTHER] = ['t-darkdarkdarkdark', 't-lichtlichtlicht1'] as const;
const RUSTIG = styleOf(BUILT_IN[0]!);
const text = (css = '', name = 'Strak', kinds = 'any'): string => `<template name="${name}" for="${kinds}"><face size="small"><name part="kop"/></face>${css && `<css>${css}</css>`}</template>`;
const COLOUR = '::part(kop) { color: #fff }';
const BLURRED = '::part(kop) { color: #fff; filter: blur(2px) }';
const line = (kinds: TemplateKinds): ThemeTemplates => ({ kinds, items: [], files: [] });

const lamp = (id: string, more: Partial<TileLayout> = {}): TileLayout =>
  tileLayout({ kind: 'light', id, deviceId: `device-${id}`, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, more);
const house = (more: Partial<HubLayout> = {}): HubLayout => hubLayout([
  overview([ownSection('own:a', [lamp('t-1', { template: { use: A } }), lamp('t-2'), sensorTile('t-3', 'd3')])]),
  board('d-2', [ownSection('own:b', [lamp('t-4'), flowTile('t-5', 'f1')])]),
], more);

/** What stands behind every one of these tiles. */
const DEVICE = device({ id: 'any', name: 'Lamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, value: 0.4 }), cap('measure_temperature', { value: 20 })] });

function memory(kept: Record<string, string> = {}) {
  const values = new Map(Object.entries(kept));
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}
const settle = async (): Promise<void> => { for (let n = 0; n < 20; n += 1) await Promise.resolve(); };

const quiet: (() => void)[] = [];
afterEach(() => { for (const stop of quiet.splice(0)) stop(); });

/** The app around them: a layout that is changed with every edit it is given, and what is shown now. */
function page(library: TemplateLibrary = fakeTemplates([{ id: A, text: text() }]), { storage = memory(), layout = house(), here }: { storage?: ReturnType<typeof memory>; layout?: HubLayout; here?: (address: string) => boolean } = {}) {
  const shown: TemplatesShown = { theme: THEME, style: RUSTIG, seed: '#3b6939', safe: false, contrast: false, calm: false, useOnly: false, demo: false };
  const devices = new Map<string, Device>();
  const changed = vi.fn();
  const before: HubLayout[] = [];
  const templates = createTemplates({
    library, storage, layout: () => layout, themeOf: (id) => (id === 'd-2' ? OTHER : THEME), getDevice: (id) => devices.get(id), changed, ...(here ? { here } : {}),
  });
  quiet.push(() => templates.stop());
  const show = (next: Partial<TemplatesShown> = {}): TemplatesContext => templates.show(Object.assign(shown, next));
  const tile = (id: string): TileLayout => layout.dashboards.flatMap(({ sections }) => sections!).flatMap(({ tiles }) => tiles).find((one) => one.id === id)!;
  const choose = (id = 't-1') => { const { spec, template } = tile(id); return show().choose({ ...spec, ...(template ? { template } : {}) } as TileSpec, DEVICE); };
  const edit = (next: LayoutEdit): void => { before.push(layout); layout = applyEdit(layout, templates.tidied(next)); };
  return {
    templates, storage, changed, show, tile, choose, edit, devices,
    lay: (next: HubLayout) => { layout = next; },
    undo: () => { layout = before.pop()!; },
    /** The name of the template that draws a tile, or why none does. */
    drawn: (id?: string) => { const chosen = choose(id); return chosen.prepared ? chosen.prepared.template.name : chosen.why; },
    /** The CSS that a tile has of its own, as the page has it. */
    css: (id?: string) => { const chosen = choose(id); const sheet = chosen.prepared && show().sheet(chosen.prepared); return sheet ? [...sheet.cssRules].map((rule) => rule.cssText).join(' ') : null; },
    sheet: (id?: string) => { const chosen = choose(id); return chosen.prepared && show().sheet(chosen.prepared); },
    label: (id = 't-1', name = 'Leeslamp') => edit({ type: 'set-tile', dashboardId: tile(id) === undefined ? '' : (id === 't-4' ? 'd-2' : 'overview'), tileId: id, patch: { label: name } }),
  };
}

/** A way to the hub that answers with a library, and that can be cut off. */
function hub(items: Partial<TemplateEntry>[] | 'silent', themes: Record<string, ThemeTemplates> = {}) {
  const listeners = new Map<string, Set<(value: never) => void>>();
  let doc = { revision: 1, items: items === 'silent' ? [] : items.map((one) => ({ text: text(), from: 'house', rev: 1, ...one })), themes };
  const link = {
    on<K extends keyof LinkEvents>(type: K, listener: (value: LinkEvents[K]) => void): () => void {
      const all = listeners.get(type) ?? new Set();
      listeners.set(type, all.add(listener as (value: never) => void));
      return () => { all.delete(listener as (value: never) => void); };
    },
    request: async (method: string, _path: string, body?: unknown): Promise<unknown> => {
      if (items === 'silent') return new Promise(() => {});
      if (method === 'POST') {
        const revision = doc.revision + 1;
        for (const op of (body as { ops: { save: { id: string; text: string } }[] }).ops) doc = { ...doc, revision, items: [...doc.items.filter(({ id }) => id !== op.save.id), { ...op.save, from: 'other', rev: revision, waiting: true } as never] };
      }
      return JSON.parse(JSON.stringify(doc));
    },
    later: () => () => {},
  };
  const say = async <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]): Promise<void> => { for (const listener of [...(listeners.get(type) ?? [])]) (listener as (value: LinkEvents[K]) => void)(value); await settle(); };
  return {
    link, say,
    open: () => say('open', { revision: 0, role: 'edit', looks: 0, templates: doc.revision }),
    put: async (next: Partial<TemplateEntry>[], revision = doc.revision + 1) => { doc = { ...doc, revision, items: next.map((one) => ({ text: text(), from: 'house', rev: 1, ...one })) }; await say('templates', { revision }); },
  };
}

describe('what tiles are given', () => {
  test('stays the same object, with the same number, for as long as nothing of it is different for this page', () => {
    const library = fakeTemplates([{ id: A, text: text() }, { id: B, text: text() }]);
    const own = page(library);
    const first = own.show();
    expect(first.version).toBe(0);
    expect(own.show()).toBe(first);
    // another base colour, and drawing sparingly, say nothing of a template without CSS
    expect(own.show({ seed: '#a6422a', calm: true, style: styleOf(BUILT_IN[1]!) })).toBe(first);
    // one that no tile here has
    library.put([{ id: A, text: text() }, { id: B, text: text(COLOUR), rev: 2 }]);
    expect(own.show()).toBe(first);
    // what another theme chooses
    library.put([{ id: A, text: text() }, { id: B, text: text(COLOUR), rev: 2 }], { [OTHER]: line({ light: B }) });
    expect(own.show()).toBe(first);
    expect(own.changed).toHaveBeenCalledTimes(2);
  });

  test('is another one, one number up, as soon as a tile can be drawn another way', () => {
    const library = fakeTemplates([{ id: A, text: text() }, { id: B, text: text() }]);
    const own = page(library);
    const versions = [own.show()];
    const next = (context: TemplatesContext): void => {
      expect(context).not.toBe(versions.at(-1));
      expect(context.version).toBe(versions.at(-1)!.version + 1);
      versions.push(context);
    };
    library.put([{ id: A, text: text('', 'Rond'), rev: 2 }, { id: B, text: text() }]);
    next(own.show());
    library.put([{ id: A, text: text('', 'Rond'), rev: 2 }, { id: B, text: text() }], { [THEME]: line({ sensor: B }) });
    next(own.show());
    own.lay(house({ themeSlots: { [THEME]: { buiten: { deviceId: 'out' } } } }));
    next(own.show());
    library.put([{ id: A, text: text('', 'Rond'), rev: 2, waiting: true }, { id: B, text: text() }], { [THEME]: line({ sensor: B }) });
    next(own.show());
    library.put([{ id: B, text: text() }], { [THEME]: line({ sensor: B }) });
    next(own.show());
    library.put([{ id: B, text: text() }], { [THEME]: line({ sensor: B }) }, true);
    next(own.show());
    library.put([{ id: B, text: text() }], { [THEME]: line({ sensor: B }) });
    next(own.show());
    next(own.show({ contrast: true }));
    next(own.show({ contrast: false }));
    next(own.show({ theme: OTHER }));
  });

  test('a tile that is given a template draws itself: the others do not', () => {
    const own = page(fakeTemplates([{ id: A, text: text() }, { id: B, text: text('', 'Rond') }]));
    const first = own.show();
    own.edit({ type: 'set-tile', dashboardId: 'overview', tileId: 't-2', patch: { template: { use: B } } });
    expect(own.show()).toBe(first);
    expect(own.drawn('t-2')).toBe('Rond');
  });

  test('the theme that is shown chooses for a kind of tile, and one that is tried out brings its own choices', () => {
    const library = fakeTemplates([{ id: A, text: text() }, { id: B, text: text('', 'Rond') }, { id: C, text: text('', 'Ring') }], { [THEME]: line({ light: B }), [OTHER]: line({ light: C, sensor: false }) });
    const own = page(library);
    expect(['t-1', 't-2', 't-3', 't-5'].map(own.drawn)).toEqual(['Strak', 'Rond', 'none', 'none']);
    own.show({ theme: OTHER });
    expect(['t-1', 't-2', 't-3'].map(own.drawn)).toEqual(['Strak', 'Ring', 'plain']);
    own.show({ theme: 'rustig' });
    expect(['t-1', 't-2', 't-3'].map(own.drawn)).toEqual(['Strak', 'none', 'none']);
  });

  test('on the safe page no template is drawn, and the library can still be looked at', () => {
    const own = page(fakeTemplates([{ id: A, text: text() }], { [THEME]: line({ any: A }) }));
    own.show({ safe: true });
    expect(['t-1', 't-2', 't-3'].map(own.drawn)).toEqual(['safe', 'safe', 'safe']);
    expect(own.templates.library.list().items).toHaveLength(1);
  });

  test('with high contrast on this device neither, until that is off again', () => {
    const own = page();
    own.show({ contrast: true });
    expect(own.drawn()).toBe('contrast');
    own.show({ contrast: false });
    expect(own.drawn()).toBe('Strak');
  });

  test('while all of them are stopped every tile is the plain one', async () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library);
    library.put([{ id: A, text: text() }], {}, true);
    expect(own.drawn()).toBe('paused');
    await own.templates.change([{ resume: true }]);
    expect(own.drawn()).toBe('Strak');
  });

  test('a device for a place comes from the house, by the theme that is shown', () => {
    const asks = '<template name="Buiten" for="any"><slot name="buiten" label="Buiten" for="sensor"/><face size="small"><value of="buiten"/></face></template>';
    const own = page(fakeTemplates([{ id: A, text: asks }], { [THEME]: line({ light: A }) }), { layout: house({ themeSlots: { [THEME]: { buiten: { deviceId: 'out' } } } }) });
    expect(own.drawn('t-2')).toBe('slot');
    own.devices.set('out', { id: 'out' } as Device);
    expect(own.choose('t-2')).toMatchObject({ slots: { buiten: { deviceId: 'out' } }, by: 'theme' });
  });

  test('a dashboard shows twelve charts and twelve photos, those of a window over it included, also after a change', () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library);
    const { room } = own.show();
    const charts = Array.from({ length: 10 }, () => room.chart(() => {}));
    const photos = Array.from({ length: 11 }, (_, at) => room.photo(`foto-${at}`, () => {}));
    library.put([{ id: A, text: text('', 'Rond'), rev: 2 }]);
    const over = own.show({ theme: OTHER }).room;
    charts.push(...Array.from({ length: 3 }, () => over.chart(() => {})));
    photos.push(over.photo('foto-0', () => {}), over.photo('foto-11', () => {}), over.photo('foto-12', () => {}));
    expect(charts.filter((seat) => seat.has())).toHaveLength(12);
    expect(photos.filter((seat) => seat.has())).toHaveLength(13);
    expect(photos.at(-1)!.has()).toBe(false);
    charts[0]!.leave();
    expect(charts.at(-1)!.has()).toBe(true);
  });
});

describe('a template that is gone', () => {
  const kept = (own: ReturnType<typeof page>, id = 't-1') => own.tile(id).template;

  test('is taken off a tile with the next change of that tile, once, in one step to undo', () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library, { layout: hubLayout([overview([ownSection('own:a', [lamp('t-1', { template: { use: A } }), lamp('t-2', { template: { use: A } })])])]) });
    library.put([]);
    expect(own.drawn()).toBe('gone');
    expect(kept(own)).toEqual({ use: A });
    own.label();
    expect([kept(own), kept(own, 't-2'), own.tile('t-1').label]).toEqual([undefined, { use: A }, 'Leeslamp']);
    const again: LayoutEdit = { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { label: 'Lamp' } };
    expect(own.templates.tidied(again)).toBe(again);
    own.undo();
    expect([kept(own), own.tile('t-1').label]).toEqual([{ use: A }, null]);
  });

  test('is back on every tile when throwing it away is undone before that', async () => {
    const own = page(fakeTemplates([{ id: A, text: text() }]));
    await own.templates.change([{ remove: A }]);
    expect(own.drawn()).toBe('gone');
    await own.templates.change([{ restore: { id: A, text: text() } }]);
    own.label();
    expect([kept(own), own.drawn()]).toEqual([{ use: A }, 'Strak']);
  });

  test.each(['wait', 'update', 'none'] as const)('is not known to be gone while the library says %s', (why) => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library);
    library.put([]);
    library.say({ why });
    own.label();
    expect(kept(own)).toEqual({ use: A });
  });

  test('nor through a door that does not answer', async () => {
    const door = hub('silent');
    const own = page(createServedTemplates(door.link, memory(), { away: true }));
    await door.open();
    own.label();
    expect(kept(own)).toEqual({ use: A });
  });

  test('one that this page never saw stays: the tile is the plain one', () => {
    const own = page(fakeTemplates([{ id: B, text: text() }]));
    expect(own.drawn()).toBe('gone');
    own.label();
    expect(kept(own)).toEqual({ use: A });
  });

  test('nor is one gone that was seen in the library of a house that is no longer there', async () => {
    const door = hub([{ id: A }]);
    const own = page(createServedTemplates(door.link, memory(), { away: true }));
    await door.open();
    expect(own.drawn()).toBe('Strak');
    await door.say('unpaired', null);
    // another library, in the same place
    await door.put([{ id: B }], 7);
    await door.open();
    expect(own.templates.library.list().items.map(({ id }) => id)).toEqual([B]);
    own.label();
    expect(kept(own)).toEqual({ use: A });
  });

  test('nor in one that began anew', async () => {
    const door = hub([{ id: A }]);
    await door.put([{ id: A }], 9);
    const own = page(createServedTemplates(door.link, memory()));
    await door.open();
    await door.put([{ id: B }], 2);
    await door.open();
    expect(own.templates.library.list()).toMatchObject({ revision: 2, items: [{ id: B }] });
    own.label();
    expect(kept(own)).toEqual({ use: A });
  });

  test('a widget in its place, an icon of the library and the choice for the plain tile are never touched', () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library, { layout: hubLayout([overview([ownSection('own:a', [
      lamp('t-1', { template: { use: 'widget:ring' }, iconFile: { file: 'asset:lampje' } as never }), lamp('t-2', { template: { use: false } }), lamp('t-3', { template: { use: A }, iconFile: { file: 'asset:lampje' } as never }),
    ])])]) });
    library.put([]);
    for (const id of ['t-1', 't-2', 't-3']) own.label(id);
    expect(['t-1', 't-2', 't-3'].map((id) => [kept(own, id), own.tile(id).iconFile])).toEqual([[{ use: 'widget:ring' }, { file: 'asset:lampje' }], [{ use: false }, undefined], [undefined, { file: 'asset:lampje' }]]);
  });

  test('a change that says itself what the tile is drawn with, and any other change, goes on as it is', () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library);
    library.put([]);
    for (const edit of [
      { type: 'set-tile', dashboardId: 'overview', tileId: 't-1', patch: { template: { use: B } } },
      { type: 'set-tile', dashboardId: 'overview', tileId: 'not-there', patch: { label: 'x' } },
      { type: 'remove-tile', dashboardId: 'overview', tileId: 't-1' },
    ] satisfies LayoutEdit[]) expect(own.templates.tidied(edit)).toBe(edit);
  });
});

describe('what is being written on this device', () => {
  test('is on every tile with that template at once, with another number for every text, and never one of the library', () => {
    const library = fakeTemplates([{ id: A, text: text(), waiting: true }], { [THEME]: line({ sensor: A }) });
    const own = page(library);
    const first = own.show();
    expect([own.drawn('t-1'), own.drawn('t-3'), first.preview]).toEqual(['waiting', 'waiting', undefined]);
    const revs: number[] = [];
    for (const name of ['Een', 'Twee', 'Een']) {
      own.templates.tryOut({ id: A, text: text('', name) });
      expect([own.drawn('t-1'), own.drawn('t-3')]).toEqual([name, name]);
      const { preview } = own.show();
      expect(preview?.id).toBe(A);
      revs.push(preview!.rev);
    }
    expect(own.show().version).toBe(3);
    expect(new Set(revs).size).toBe(3);
    expect(revs.every((rev) => rev < 0)).toBe(true);
    expect(own.changed).toHaveBeenCalledTimes(3);
    own.templates.tryOut(null);
    expect([own.drawn(), own.show().preview, own.show().version]).toEqual(['waiting', undefined, 4]);
    expect(library.change).not.toHaveBeenCalled();
  });

  test('a letter that is written beside the CSS leaves the sheet of every tile the one it was; another part or another line of CSS makes another', () => {
    const own = page(fakeTemplates([{ id: A, text: text(COLOUR) }]));
    own.templates.tryOut({ id: A, text: text(COLOUR, 'Een') });
    const [sheet, { version }] = [own.sheet(), own.show()];
    expect(sheet).not.toBeNull();
    own.templates.tryOut({ id: A, text: text(COLOUR, 'Eens') });
    // each tile is drawn anew all the same
    expect([own.drawn(), own.show().version > version]).toEqual(['Eens', true]);
    expect(own.sheet()).toBe(sheet);
    own.templates.tryOut({ id: A, text: text(COLOUR, 'Eens').replace('<name part="kop"/>', '<text part="kop">Hal</text>') });
    expect(own.sheet()).not.toBe(sheet);
    own.templates.tryOut({ id: A, text: text(BLURRED, 'Eens') });
    expect(own.css()).toContain('blur');
  });

  test('the same text again is no news, and neither is an end where there was none', () => {
    const own = page();
    own.templates.tryOut(null);
    own.templates.tryOut({ id: A, text: text('', 'Een') });
    const { version } = own.show();
    own.templates.tryOut({ id: A, text: text('', 'Een') });
    expect([own.show().version, own.changed.mock.calls.length]).toEqual([version, 1]);
  });

  test('a new one is there before it is kept, and one with a mistake gives the plain tile', () => {
    const own = page(fakeTemplates());
    own.templates.tryOut({ id: A, text: text('', 'Nieuw') });
    expect(own.drawn()).toBe('Nieuw');
    own.templates.tryOut({ id: A, text: '<template name="Stuk" for="any"><face' });
    expect(own.drawn()).toBe('error');
    // one that no tile has yet, also when it is over
    own.templates.tryOut({ id: C, text: text() });
    expect(own.show().preview).toMatchObject({ id: C });
    own.templates.tryOut(null);
    expect(own.show().preview).toBeUndefined();
  });

  test('on the safe page it is not drawn either', () => {
    const own = page();
    own.templates.tryOut({ id: A, text: text('', 'Een') });
    own.show({ safe: true });
    expect(own.drawn()).toBe('safe');
  });
});

describe('its own CSS', () => {
  test('hangs in one sheet for every tile with it, and that is the same one until something of it is different', () => {
    const library = fakeTemplates([{ id: A, text: text(COLOUR) }], { [THEME]: line({ light: A }) });
    const own = page(library);
    const sheet = own.sheet('t-1');
    expect(own.css()).toContain('color: #fff');
    expect(own.sheet('t-2')).toBe(sheet);
    library.put([{ id: A, text: text('::part(kop) { color: #000 }'), rev: 2 }], { [THEME]: line({ light: A }) });
    expect(own.sheet()).not.toBe(sheet);
    expect(own.css()).toContain('color: #000');
    library.put([{ id: A, text: text(), rev: 3 }]);
    expect(own.sheet()).toBeNull();
  });

  test('is held against the colours of light and of dark: what looks like an alarm in one of them has none', () => {
    const seed = '#3b6939';
    const alarm = (mode: 'light' | 'dark') => computeLook(RUSTIG, { seed, mode, density: 'comfortable' }, false)['--c-error-container']!;
    for (const mode of ['light', 'dark'] as const) {
      const own = page(fakeTemplates([{ id: A, text: text(`::part(kop) { background: ${alarm(mode)} }`) }]));
      expect([mode, own.drawn(), own.sheet()]).toEqual([mode, 'Strak', null]);
    }
  });

  test('and in Glass against how that is drawn over a photo, for one can lie behind any section', () => {
    // no alarm on a tile as it is without a photo, and one on a pane over it
    const [blush, glas] = ['rgb(255 180 171 / 60%)', styleOf(BUILT_IN.find(({ id }) => id === 'glas')!)];
    const fakes = (style: Style): boolean => (['light', 'dark'] as const).some((mode) => cssFakesAlarm(`::part(tile) { background: ${blush} }`, computeLook(style, { seed: '#3b6939', mode, density: 'comfortable' }, false), 2));
    expect([fakes(glas), fakes(overPhoto(glas))]).toEqual([false, true]);
    const own = page(fakeTemplates([{ id: A, text: text(`::part(tpl) { background: ${blush} }`) }]));
    expect(own.sheet()).not.toBeNull();
    own.show({ style: glas });
    expect([own.drawn(), own.sheet()]).toEqual(['Strak', null]);
  });

  test('is judged anew with other colours, and drawn another way on a device that draws sparingly', () => {
    const own = page(fakeTemplates([{ id: A, text: text(BLURRED) }]));
    const { version } = own.show();
    const [before, css] = [own.sheet(), own.css()];
    expect(css).toContain('blur');
    own.show({ calm: true });
    expect(own.css()).not.toContain('blur');
    expect(own.show().version).toBe(version + 1);
    own.show({ calm: false });
    expect(own.sheet()).toBe(before);
    own.show({ seed: '#a6422a' });
    expect(own.show().version).toBe(version + 3);
    expect(own.sheet()).not.toBe(before);
    expect(own.css()).toBe(css);
  });

  test('of somebody else does only what is always allowed, until this device allows exactly that CSS', () => {
    const library = fakeTemplates([{ id: A, text: text(BLURRED), from: 'other', consent: 1 }]);
    const own = page(library);
    expect(own.css()).toContain('color: #fff');
    expect(own.css()).not.toContain('blur');
    expect(own.templates.cssAllowed(A, BLURRED)).toBe(false);
    const { version } = own.show();
    own.templates.allowCss(A, BLURRED, true);
    expect([own.show().version, own.changed.mock.calls.length]).toEqual([version + 1, 1]);
    expect(own.css()).toContain('blur');
    // a tablet that may only use the dashboard has no say in it
    own.show({ useOnly: true });
    expect(own.css()).not.toContain('blur');
    own.show({ useOnly: false });
    library.put([{ id: A, text: text(`${BLURRED} ::part(tpl) { filter: blur(9px) }`), from: 'other', rev: 2, consent: 2 }]);
    expect(own.css()).not.toContain('blur');
    own.templates.allowCss(A, BLURRED, false);
    expect(own.storage.values.has(TEMPLATES_CSS_KEY)).toBe(false);
  });

  test('of what is written here does everything; of what was pasted only once it is allowed', () => {
    const own = page(fakeTemplates());
    own.templates.tryOut({ id: A, text: text(BLURRED) });
    expect(own.css()).toContain('blur');
    own.templates.tryOut({ id: A, text: text(BLURRED), pasted: true });
    expect(own.css()).not.toContain('blur');
    own.templates.allowCss(A, BLURRED, true);
    expect(own.css()).toContain('blur');
  });

  test('of somebody else stays so in the editor, until it is written anew there', () => {
    const own = page(fakeTemplates([{ id: B, text: text(BLURRED), from: 'other', consent: 1 }]));
    own.templates.tryOut({ id: A, text: text(BLURRED, 'Kopie') });
    expect(own.css()).not.toContain('blur');
    own.templates.tryOut({ id: A, text: text('::part(kop) { filter: blur(5px) }', 'Kopie') });
    expect(own.css()).toContain('blur');
  });

  test('has the files it names, follows when one is replaced, and waits for one that cuts', () => {
    const css = '::part(kop)::before { content: ""; background-image: url("asset:strand") } ::part(tpl) { mask-image: url("asset:rand") }';
    const source = fakeFiles([{ name: 'strand' }, { name: 'rand' }, { name: 'los' }]);
    const came = new Set<string>();
    const own = page(fakeTemplates([{ id: A, text: text(css) }]), { here: (address) => came.has(address) });
    const files = filesContext(source);
    const { version } = own.show({ files });
    const address = (name: string) => new URL(source.address(source.view().files.find((file) => file.name === name)!.id, 'small')!, document.baseURI).href;
    expect(own.css()).toContain(address('strand'));
    expect(own.css()).not.toContain(address('rand'));
    expect(own.show().version).toBe(version);
    came.add(address('rand'));
    expect(own.show().version).toBe(version + 1);
    // told once, also when no tile draws it meanwhile
    expect(own.show().version).toBe(version + 1);
    expect(own.css()).toContain(address('rand'));
    const [before, sheet] = [address('strand'), own.sheet()];
    source.put([{ name: 'strand', id: 'f'.repeat(32) }, { name: 'rand' }, { name: 'los' }]);
    expect(own.css()).not.toContain(before);
    expect(own.css()).toContain(address('strand'));
    expect(own.sheet()).not.toBe(sheet);
  });

  test('counts for nothing with a file in it that is as red as an alarm', () => {
    const css = '::part(kop)::before { content: ""; background-image: url("asset:strand") }';
    const red = computeLook(RUSTIG, { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false)['--c-error-container']!;
    const source = fakeFiles([{ name: 'strand', colours: ['#204060'] }]);
    const own = page(fakeTemplates([{ id: A, text: text(css) }]));
    own.show({ files: filesContext(source) });
    expect(own.sheet()).not.toBeNull();
    source.put([{ name: 'strand', colours: [red] }]);
    expect(own.sheet()).toBeNull();
  });

  test('says when something of it can move, so that it stands still with the rest', () => {
    const moving = '@keyframes draai { to { rotate: 1turn } } ::part(kop) { animation: draai 2s infinite }';
    const library = fakeTemplates([{ id: A, text: text(COLOUR) }, { id: B, text: text(moving) }]);
    const own = page(library);
    own.show();
    expect(own.templates.moves()).toBe(false);
    library.put([{ id: A, text: text(moving), rev: 2 }]);
    own.show();
    expect(own.templates.moves()).toBe(true);
    own.show({ safe: true });
    expect(own.templates.moves()).toBe(false);
  });
});

describe('the library behind it', () => {
  test('of a browser of its own: what is kept there, and what another part of the page changes', async () => {
    const storage = memory();
    const own = page(createLocalTemplates(storage), { storage });
    expect([own.templates.library.where(), own.drawn()]).toEqual(['browser', 'gone']);
    await own.templates.change([{ save: { id: A, text: text() } }, { kinds: { theme: THEME, kinds: { sensor: A } } }]);
    expect([own.drawn('t-1'), own.drawn('t-3'), own.changed.mock.calls.length]).toEqual(['Strak', 'Strak', 1]);
    expect(storage.values.has(TEMPLATES_KEY)).toBe(true);
    // a theme that is thrown away in the browser takes its choices along
    own.templates.withoutTheme(THEME);
    expect([own.drawn('t-3'), storage.values.has(LOOKS_TEMPLATES_KEY)]).toEqual(['none', false]);
  });

  test('that is broken gives the plain tile, on the safe page and off it, and takes a new template again', async () => {
    const broken = ['', '{', 'null', '7', '[]', '{"items":7}', '{"items":[null,7,{"id":"__proto__","text":1}],"revision":"x","themes":[]}', `{"items":[{"id":"${A}"}],"paused":"ja","themes":{"${THEME}":7}}`];
    for (const kept of broken) {
      const storage = memory({ [TEMPLATES_KEY]: kept, [LOOKS_TEMPLATES_KEY]: kept, [TEMPLATES_CSS_KEY]: kept });
      const own = page(createLocalTemplates(storage), { storage });
      own.show({ safe: true });
      expect([own.drawn('t-1'), own.templates.library.list().items], kept).toEqual(['safe', []]);
      own.show({ safe: false });
      expect([own.drawn('t-1'), own.drawn('t-3')], kept).toEqual(['gone', 'none']);
      expect(await own.templates.change([{ save: { id: A, text: text() } }]), kept).toEqual({ ok: true });
      expect(own.drawn('t-1'), kept).toBe('Strak');
    }
  });

  test('that the hub answers with rubbish draws nothing of it, on the safe page and off it', async () => {
    for (const answer of [null, 7, 'x', [], { items: 7 }, { revision: 'x', items: [null, { id: A }, { id: A, text: 7 }, { id: '__proto__', text: text() }], themes: 7 }, { revision: 3, items: [{ id: A, text: text(), from: 'nobody', rev: 'x' }] }]) {
      const door = hub([]);
      const own = page(createServedTemplates({ ...door.link, request: async () => answer }, memory()));
      await door.open();
      own.show({ safe: true });
      expect(own.drawn(), JSON.stringify(answer)).toBe('safe');
      own.show({ safe: false });
      expect(['gone', 'wait', 'waiting'], JSON.stringify(answer)).toContain(own.drawn());
      own.templates.stop();
    }
  });

  test('of a paired page: what it keeps itself works here at once, with all of its CSS, before anybody at home says yes', async () => {
    const door = hub([{ id: B, text: text(BLURRED), from: 'other', consent: 1 }]);
    const storage = memory();
    const own = page(createServedTemplates(door.link, storage, { away: true }), { storage });
    await door.open();
    expect(await own.templates.change([{ save: { id: A, text: text('::part(kop) { filter: blur(5px) }', 'Onderweg') } }])).toEqual({ ok: true });
    expect(own.templates.library.list().items.find(({ id }) => id === A)).toMatchObject({ from: 'other', waiting: true });
    expect([own.drawn(), own.css()]).toEqual(['Onderweg', expect.stringContaining('blur')]);
    const { version } = own.show();
    expect(own.show({ calm: true }).version).toBe(version + 1);
    expect(own.css()).toBeNull();
  });

  test('but not what was pasted, nor a copy of what somebody else made', async () => {
    const door = hub([{ id: B, text: text(BLURRED), from: 'other', consent: 1 }]);
    const storage = memory();
    const own = page(createServedTemplates(door.link, storage, { away: true }), { storage });
    await door.open();
    await own.templates.change([{ save: { id: A, text: text('::part(kop) { filter: blur(5px) }'), pasted: true } }]);
    await own.templates.change([{ save: { id: C, text: text(BLURRED, 'Kopie') } }]);
    expect([allowedTemplateCss(storage, A, '::part(kop) { filter: blur(5px) }'), allowedTemplateCss(storage, C, BLURRED)]).toEqual([false, false]);
    expect(own.css()).toBeNull();
  });

  test('is told when it is unpaired: nothing of the house is drawn any more, and the tiles keep what they were given', async () => {
    const door = hub([{ id: A }], { [THEME]: line({ sensor: A }) });
    const own = page(createServedTemplates(door.link, memory(), { away: true }));
    await door.open();
    expect([own.drawn('t-1'), own.drawn('t-3')]).toEqual(['Strak', 'Strak']);
    const { version } = own.show();
    await door.say('unpaired', null);
    expect([own.templates.library.why(), own.drawn('t-1'), own.drawn('t-3')]).toEqual(['none', 'gone', 'none']);
    expect(own.show().version).toBe(version + 1);
    own.label();
    expect(own.tile('t-1').template).toEqual({ use: A });
  });

  test('of the example house: it begins with those of this browser, and nothing of it is left after', async () => {
    const storage = memory();
    await createLocalTemplates(storage).change([{ save: { id: A, text: text('', 'Van hier') } }]);
    const kept = [...storage.values];
    // a page of the hub, whose templates the example house has nothing to do with
    const own = page(fakeTemplates([{ id: A, text: text('', 'Van huis') }]), { storage });
    expect(own.drawn()).toBe('Van huis');
    const heard = vi.fn();
    own.templates.library.subscribe(heard);
    own.show({ demo: true });
    expect([own.drawn(), own.templates.library.where(), heard.mock.calls.length]).toEqual(['Van hier', 'demo', 1]);
    await own.templates.change([{ save: { id: A, text: text(BLURRED, 'Probeersel') } }, { save: { id: B, text: text(BLURRED), pasted: true } }]);
    own.templates.allowCss(B, BLURRED, true);
    expect([own.drawn(), own.templates.cssAllowed(B, BLURRED)]).toEqual(['Probeersel', true]);
    await own.templates.change([{ remove: A }]);
    own.label();
    expect(own.tile('t-1').template).toBeUndefined();
    own.undo();
    own.show({ demo: false });
    expect([own.drawn(), own.templates.library.where(), own.templates.cssAllowed(B, BLURRED)]).toEqual(['Van huis', 'house', false]);
    expect([...storage.values]).toEqual(kept);
    own.label();
    expect(own.tile('t-1').template).toEqual({ use: A });
  });

  test('two texts under the same number, in the example house and in the house, are never taken for each other', async () => {
    const storage = memory();
    await createLocalTemplates(storage).change([{ save: { id: A, text: text('', 'Van hier') } }]);
    const own = page(fakeTemplates([{ id: A, text: text(COLOUR, 'Van huis') }]), { storage });
    expect([own.drawn(), own.css()]).toEqual(['Van huis', expect.stringContaining('#fff')]);
    own.show({ demo: true });
    expect([own.drawn(), own.css()]).toEqual(['Van hier', null]);
    own.show({ demo: false });
    expect([own.drawn(), own.css()]).toEqual(['Van huis', expect.stringContaining('#fff')]);
  });

  test('nor in a house whose app began anew', async () => {
    const door = hub([{ id: A, text: text('', 'Eerst'), rev: 1 }]);
    await door.put([{ id: A, text: text('', 'Eerst'), rev: 1 }], 9);
    const own = page(createServedTemplates(door.link, memory()));
    await door.open();
    expect(own.drawn()).toBe('Eerst');
    await door.put([{ id: A, text: text('', 'Daarna'), rev: 1 }], 2);
    await door.open();
    expect(own.drawn()).toBe('Daarna');
  });

  test('says on how many tiles each of them is, with the theme of each dashboard', () => {
    const own = page(fakeTemplates([{ id: A, text: text() }, { id: B, text: text() }], { [THEME]: line({ light: B }), [OTHER]: line({ any: A }) }));
    expect([...own.templates.uses()].sort()).toEqual([[A, 3], [B, 1]]);
  });

  test('tells the windows of every change after the page heard it, and nobody once the page is gone', () => {
    const library = fakeTemplates([{ id: A, text: text() }]);
    const own = page(library);
    const order: string[] = [];
    own.changed.mockImplementation(() => { order.push('page'); });
    const stop = own.templates.library.subscribe(() => { order.push('window'); });
    library.put([]);
    expect(order).toEqual(['page', 'window']);
    stop();
    library.put([{ id: A, text: text() }]);
    expect(order).toEqual(['page', 'window', 'page']);
    own.show({ demo: true });
    own.templates.stop();
    expect(library.heard()).toBe(0);
    library.put([]);
    expect(order).toHaveLength(3);
  });
});
