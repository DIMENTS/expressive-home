import { describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../src/dashboard/types';
import { chooseTemplate, templateUses, type ChooseFacts } from '../../src/templates/choose';
import { createPreparer } from '../../src/templates/prepare';
import type { ChosenTemplate, TemplateEntry, TemplateKinds, TemplatesDoc, TileTemplate } from '../../src/templates/types';
import type { Device } from '../../src/homey/types';
import { cap, device } from '../helpers/build';
import { guards } from '../helpers/devices';
import { tileOf, type TileKind } from '../helpers/every-tile';
import { board, deepFreeze, flowTile, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../helpers/layout';
import { withEveryTemplate, ROUND_DIAL, BIG_NUMBER } from '../helpers/templates';

const A = 'tpl-aaaaaaaaaaaaaaaa';
const B = 'tpl-bbbbbbbbbbbbbbbb';
const DARK = 't-darkdarkdarkdark';
const SOFT = 't-softsoftsoftsoft';
const outside = device({ id: 'outside', name: 'Tuin', caps: [cap('measure_temperature', { value: 11 })] });

const text = (name: string, forKinds = 'any', slots = ''): string => `<template name="${name}" for="${forKinds}">${slots}<face size="small"><name/></face></template>`;
const entry = (id: string, name: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text: text(name), from: 'house', rev: 1, ...more });
const library = (items: TemplateEntry[] = [entry(A, 'Strak'), entry(B, 'Rond')], kinds: Record<string, TemplateKinds> = {}, more: Partial<TemplatesDoc> = {}): TemplatesDoc =>
  deepFreeze({ revision: 1, items, themes: Object.fromEntries(Object.entries(kinds).map(([id, chosen]) => [id, { kinds: chosen, items: [], files: [] }])), ...more });

const facts = (more: Partial<ChooseFacts> = {}): ChooseFacts => ({
  doc: library(), theme: null, prepare: createPreparer(), getDevice: (id) => (id === outside.id ? outside : undefined), writtenHere: () => false, safe: false, contrast: false, ...more,
});
function choose(kind: TileKind, template: TileTemplate | undefined, more: Partial<ChooseFacts> = {}, own?: Device): ChosenTemplate {
  const tile = tileOf(kind, (template ? { template } : {}) as Partial<TileSpec>);
  return chooseTemplate(tile.spec, own ?? tile.device ?? undefined, facts(more));
}
/** What is chosen in a word: the template with who chose it, or why there is none. */
const said = (chosen: ChosenTemplate): string => (chosen.prepared ? `${chosen.prepared.template.name} ${chosen.by}` : chosen.why);

describe('who chooses', () => {
  const doc = library(undefined, { [DARK]: { light: B, sensor: false, any: A }, [SOFT]: { light: A } });

  test('the tile before the theme, and the plain tile when nobody does', () => {
    expect(said(choose('light', undefined))).toBe('none');
    expect(said(choose('light', undefined, { doc, theme: DARK }))).toBe('Rond theme');
    expect(said(choose('light', { use: A }, { doc, theme: DARK }))).toBe('Strak tile');
    expect(said(choose('light', { use: A }))).toBe('Strak tile');
  });

  test('the plain tile is a choice too, of a tile and of a theme', () => {
    expect(said(choose('light', { use: false }, { doc, theme: DARK }))).toBe('plain');
    expect(said(choose('sensor', undefined, { doc, theme: DARK }))).toBe('plain');
    expect(said(choose('sensor', { use: A }, { doc, theme: DARK }))).toBe('Strak tile');
  });

  test('what a theme has for every other kind is for those without a choice of their own', () => {
    expect(said(choose('fan', undefined, { doc, theme: DARK }))).toBe('Strak theme');
    expect(said(choose('flow', undefined, { doc, theme: DARK }))).toBe('Strak theme');
    expect(said(choose('fan', undefined, { doc, theme: SOFT }))).toBe('none');
  });

  test('another theme has another choice, and a built-in style or one without a line has none', () => {
    expect(said(choose('light', undefined, { doc, theme: SOFT }))).toBe('Strak theme');
    for (const theme of ['rustig', 't-0000000000000000', 'constructor']) expect(said(choose('light', undefined, { doc, theme })), theme).toBe('none');
  });

  test('whether it is of the house', () => {
    const others = library([entry(A, 'Strak', { from: 'other', consent: 1 })]);
    expect(choose('light', { use: A })).toMatchObject({ by: 'tile', house: true, prepared: { id: A, rev: 1 } });
    expect(choose('light', { use: A }, { doc: others })).toMatchObject({ house: false });
  });

  test('a template is read once for all tiles', () => {
    const { of } = createPreparer();
    const prepare = { of: vi.fn(of) };
    const [one, two] = [choose('light', { use: A }, { prepare }), choose('sensor', { use: A }, { prepare })];
    expect(one.prepared).toBe(two.prepared);
  });
});

describe('why it is the plain tile', () => {
  test('a template that is not there', () => {
    expect(choose('light', { use: 'tpl-0000000000000000' })).toEqual({ prepared: null, why: 'gone' });
    expect(said(choose('light', undefined, { doc: library([], { [DARK]: { light: A } }), theme: DARK }))).toBe('gone');
  });

  test('one with an error, by the name it has', () => {
    const wrong = (words: string): Partial<ChooseFacts> => ({ doc: library([entry(A, '', { text: words })]) });
    expect(choose('light', { use: A }, wrong('<template name="Fout" for="any"><face size="small"><nonsense/></face></template>'))).toEqual({ prepared: null, why: 'error', name: 'Fout' });
    expect(choose('light', { use: A }, wrong('<template'))).toEqual({ prepared: null, why: 'error', name: '' });
  });

  test('one that waits for a yes, or whose yes was for another text', () => {
    for (const more of [{ waiting: true }, { from: 'other', waiting: true }, { from: 'other' }, { from: 'other', consent: 2 }] as const) {
      expect(choose('light', { use: A }, { doc: library([entry(A, 'Strak', more)]) }), JSON.stringify(more)).toEqual({ prepared: null, why: 'waiting', name: 'Strak' });
    }
  });

  test('all of them paused, the safe page, and a device that shows high contrast', () => {
    const paused = library(undefined, { [DARK]: { light: A } }, { paused: true });
    expect(choose('light', { use: A }, { doc: paused })).toEqual({ prepared: null, why: 'paused' });
    expect(said(choose('light', undefined, { doc: paused, theme: DARK }))).toBe('paused');
    expect(choose('light', { use: A }, { safe: true, doc: paused })).toEqual({ prepared: null, why: 'safe' });
    expect(choose('light', { use: A }, { contrast: true, doc: paused })).toEqual({ prepared: null, why: 'contrast' });
    // where nothing was chosen that is not why
    for (const more of [{ safe: true }, { contrast: true }, { doc: library([], {}, { paused: true }) }]) {
      expect(said(choose('light', undefined, more))).toBe('none');
      expect(said(choose('light', { use: false }, more))).toBe('plain');
    }
  });

  test('nothing is read on the safe page', () => {
    const prepare = { of: vi.fn(() => null) };
    choose('light', { use: A }, { safe: true, prepare });
    choose('light', { use: A }, { contrast: true, prepare });
    expect(prepare.of).not.toHaveBeenCalled();
  });

  test('one for another kind of tile', () => {
    const doc = library([entry(A, '', { text: text('Dimmer', 'light fan') })], { [DARK]: { any: A } });
    expect(said(choose('light', { use: A }, { doc }))).toBe('Dimmer tile');
    expect(said(choose('fan', { use: A }, { doc }))).toBe('Dimmer tile');
    expect(choose('sensor', { use: A }, { doc })).toEqual({ prepared: null, why: 'kind', name: 'Dimmer' });
    expect(said(choose('sensor', undefined, { doc, theme: DARK }))).toBe('kind');
  });

  test('a tile that has to say itself how something really is, or has nothing to draw', () => {
    for (const kind of ['camera', 'widget'] as const) expect(choose(kind, { use: A })).toEqual({ prepared: null, why: 'cannot' });
    const locked = tileOf('multi', { capabilityIds: ['locked', 'measure_battery'] } as Partial<TileSpec>).spec;
    expect(said(chooseTemplate({ ...locked, template: { use: A } } as TileSpec, guards.lock, facts()))).toBe('cannot');
    // a device that is not there
    expect(said(chooseTemplate({ ...tileOf('light').spec, template: { use: A } } as TileSpec, undefined, facts()))).toBe('cannot');
    // a lock itself has room for it, and a button for a flow has no device
    expect(said(choose('guard', { use: A }))).toBe('Strak tile');
    expect(said(choose('flow', { use: A }))).toBe('Strak tile');
  });

  test('a widget in its place: here it is as if nothing was chosen for the tile', () => {
    const ring = { use: 'widget:ring', slots: { buiten: { deviceId: 'outside' } } };
    const doc = library(undefined, { [DARK]: { light: A, sensor: false } });
    for (const kind of ['light', 'sensor', 'fan'] as const) {
      for (const more of [{ doc, theme: DARK }, { doc }, { doc, theme: DARK, safe: true }, { doc: { ...doc, paused: true as const }, theme: DARK }]) {
        expect(said(choose(kind, ring, more))).toBe(said(choose(kind, undefined, more)));
      }
    }
    expect(said(choose('light', ring, { doc, theme: DARK }))).toBe('Strak theme');
    // the devices it was given are for something else
    const asks = library([entry(A, '', { text: text('Weer', 'any', '<slot name="buiten" label="Sensor buiten"/>') })], { [DARK]: { light: A } });
    expect(said(choose('light', ring, { doc: asks, theme: DARK }))).toBe('slot');
  });
});

describe('the devices it asks for', () => {
  const asks = (more = ''): Partial<ChooseFacts> => ({ doc: library([entry(A, '', { text: text('Weer', 'any', `<slot name="buiten" label="Sensor buiten"${more}/>`) })], { [DARK]: { light: A } }) });
  const bound = { buiten: { deviceId: 'outside', capabilityId: 'measure_temperature' } };
  const slotsOf = (chosen: ChosenTemplate): unknown => (chosen.prepared ? chosen.slots : said(chosen));

  test('one that was not given, or is gone, by what it is called', () => {
    const missing = { prepared: null, why: 'slot', name: 'Weer', label: 'Sensor buiten' };
    expect(choose('light', { use: A }, asks())).toEqual(missing);
    expect(choose('light', { use: A, slots: { buiten: { deviceId: 'lost' } } }, asks())).toEqual(missing);
    expect(choose('light', { use: A, slots: { ander: bound.buiten } }, asks())).toEqual(missing);
  });

  test('one that may be left out is no reason', () => {
    expect(slotsOf(choose('light', { use: A }, asks(' optional="true"')))).toEqual({});
    // it may come back, and until then its blocks are not there
    expect(slotsOf(choose('light', { use: A, slots: { buiten: { deviceId: 'lost' } } }, asks(' optional="true"')))).toEqual({ buiten: { deviceId: 'lost' } });
  });

  test('those of a tile for its own choice, those of the theme for that of the theme', () => {
    const themeSlots = { [DARK]: bound, [SOFT]: {} };
    expect(slotsOf(choose('light', { use: A, slots: bound }, asks()))).toEqual(bound);
    expect(slotsOf(choose('light', { use: A }, { ...asks(), theme: DARK, themeSlots }))).toBe('slot');
    expect(slotsOf(choose('light', undefined, { ...asks(), theme: DARK, themeSlots }))).toEqual(bound);
    expect(slotsOf(choose('light', undefined, { ...asks(), theme: DARK, themeSlots: { [SOFT]: bound } }))).toBe('slot');
    expect(slotsOf(choose('light', undefined, { ...asks(), theme: DARK }))).toBe('slot');
  });

  test('one that it does not ask for does nothing', () => {
    expect(slotsOf(choose('light', { use: A, slots: { ...bound, meter: { deviceId: 'outside' } } }, asks()))).toEqual(bound);
    expect(slotsOf(choose('light', { use: A, slots: bound }))).toEqual({});
  });
});

describe('on the device where it was written', () => {
  const waits = entry(A, 'Strak', { from: 'other', waiting: true });
  const here = (id: string, words: string): boolean => id === A && words === waits.text;

  test('it works while it waits, until somebody else changes it', () => {
    expect(choose('light', { use: A }, { doc: library([waits]), writtenHere: here })).toMatchObject({ prepared: { id: A }, house: false });
    expect(said(choose('light', { use: A }, { doc: library([{ ...waits, text: text('Anders'), rev: 2 }]), writtenHere: here }))).toBe('waiting');
  });

  test('not when all of them are paused, nor on the safe page', () => {
    expect(said(choose('light', { use: A }, { doc: library([waits], {}, { paused: true }), writtenHere: here }))).toBe('paused');
    expect(said(choose('light', { use: A }, { doc: library([waits]), writtenHere: here, safe: true }))).toBe('safe');
  });
});

describe('what is being written on this device', () => {
  const preview = { id: A, rev: -1, text: text('Proef') };

  test('is on every tile with that template, before anything else', () => {
    const paused = library([entry(A, 'Strak', { from: 'other', waiting: true })], { [DARK]: { fan: A } }, { paused: true });
    for (const doc of [library(), paused]) expect(choose('light', { use: A }, { doc, preview })).toMatchObject({ prepared: { id: A, rev: -1, template: { name: 'Proef' } }, by: 'tile' });
    expect(said(choose('fan', undefined, { doc: paused, theme: DARK, preview }))).toBe('Proef theme');
    // also one that was not kept yet
    expect(said(choose('light', { use: A }, { doc: library([]), preview }))).toBe('Proef tile');
    expect(said(choose('light', { use: B }, { preview }))).toBe('Rond tile');
    expect(said(choose('light', { use: false }, { preview }))).toBe('plain');
  });

  test('is of the house only where what it changes is', () => {
    expect(choose('light', { use: A }, { preview })).toMatchObject({ house: true });
    expect(choose('light', { use: A }, { preview, doc: library([entry(A, 'Strak', { from: 'other', consent: 1 })]) })).toMatchObject({ house: false });
    expect(choose('light', { use: A }, { preview, doc: library([]) })).toMatchObject({ house: false });
  });

  test('is not on the safe page or with high contrast, and with an error it is the plain tile', () => {
    expect(said(choose('light', { use: A }, { preview, safe: true }))).toBe('safe');
    expect(said(choose('light', { use: A }, { preview, contrast: true }))).toBe('contrast');
    expect(choose('light', { use: A }, { preview: { ...preview, text: '<template name="Half" for="any"><face size="small"><na' } })).toMatchObject({ prepared: null, why: 'error' });
  });
});

describe('where templates are used', () => {
  const light = (id: string, template?: TileTemplate) => tileLayout({ ...tileOf('light').spec, id } as TileSpec, template ? { template } : {});
  const doc = library(undefined, { [DARK]: { light: B, sensor: false, any: A }, [SOFT]: { light: A } });

  test('per tile and per kind, over every dashboard with its own theme', () => {
    const layout = deepFreeze(hubLayout([
      overview([heroSection(), ownSection('own:a', [light('1'), light('2', { use: A }), light('3', { use: false }), light('4', { use: 'widget:ring' }), sensorTile('5', 'x'), flowTile('6', 'f')])]),
      board('d-2', [ownSection('own:b', [light('7'), light('8', { use: B }), sensorTile('9', 'x')]), ownSection('own:c', [light('10')], { folded: true })]),
      board('d-3', [ownSection('own:d', [light('11'), sensorTile('12', 'x', 'measure_temperature', { template: { use: B } })])]),
      board('d-4', null),
    ]));
    const themes: Record<string, string | null> = { [layout.dashboards[0]!.id]: DARK, 'd-2': SOFT, 'd-3': null, 'd-4': DARK };
    const uses = templateUses([layout], doc, (id) => themes[id] ?? null);
    // of the first: 2 and 6 have one and 1 the other; of the second: 7 and 10, and 8; of the third: 12
    expect(Object.fromEntries(uses)).toEqual({ [A]: 4, [B]: 3 });
    expect(Object.fromEntries(templateUses([layout, layout], doc, () => null))).toEqual({ [A]: 2, [B]: 4 });
  });

  test('never a camera or a widget, and also what is not in the library', () => {
    const none = tileLayout(tileOf('camera').spec);
    const clock = tileLayout(tileOf('widget').spec);
    expect(templateUses([hubLayout([overview([ownSection('own:a', [none, clock])])])], doc, () => DARK).size).toBe(0);
    expect(Object.fromEntries(templateUses([withEveryTemplate()], doc, () => null))).toEqual({ [ROUND_DIAL]: 1, 'tpl-start-round-button': 1, [BIG_NUMBER]: 1 });
    expect(templateUses([], doc, () => DARK).size).toBe(0);
  });
});
