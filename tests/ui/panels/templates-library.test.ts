// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { createTranslate, t } from '../../../src/i18n';
import { readTemplate } from '../../../src/templates/check';
import { partsOf, templateCss } from '../../../src/templates/css';
import { works } from '../../../src/templates/library';
import type { TemplateLibrary, TemplatesRefusal } from '../../../src/templates/source';
import { STARTERS, starterText } from '../../../src/templates/starters';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateOp, type ThemeTemplates } from '../../../src/templates/types';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import { templatesRow, type MhTemplates, type OpenTemplate, type TemplateCssDetail } from '../../../src/ui/panels/templates-library';
import '../../../src/ui/panels/templates-library';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { deepAll, renderedText } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { key, mount, record } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';

// The templates of the house, where they are added, copied, renamed, thrown away and allowed.

afterEach(() => {
  document.body.replaceChildren();
  // a listener on the body would hear the next test as well
  document.body.replaceWith(document.createElement('body'));
});

const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();
const text = (name: string, kinds = 'any', before = ''): string => `<template name="${name}" for="${kinds}">${before}<face size="small"><name/></face></template>`;
const ID = (n: number): string => `tpl-${String(n).padStart(16, '0')}`;
const CSS = '<css>::part(block) { color: #ffffff; display: none; }</css>';
const THEME = 't-mijnthema0001';
const chosenFor = (kinds: ThemeTemplates['kinds']) => ({ [THEME]: { kinds, items: [], files: [] } });

type Entries = Partial<TemplateEntry>[];
async function open(entries: Entries = [], props: Partial<MhTemplates> = {}, themes: Record<string, ThemeTemplates> = {}, begin: (library: ReturnType<typeof fakeTemplates>) => void = () => {}) {
  const library = fakeTemplates(entries, themes);
  begin(library);
  const element = await mount<MhTemplates>('mh-templates', { library, uses: new Map(), ...props });
  const settled = async (): Promise<void> => { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); await element.updateComplete; } };
  await settled();
  const buttons = (label: string) => deepAll(element, 'mh-button, button').filter((one) => says(one).includes(label) || (one as { label?: string }).label === label || one.getAttribute('aria-label') === label);
  const button = (label: string): HTMLElement | undefined => buttons(label)[0];
  const press = async (label: string): Promise<void> => {
    const found = button(label);
    if (!found) throw new Error(`no button ${label}`);
    found.focus();
    found.click();
    await settled();
  };
  const items = async (name: string): Promise<HTMLElement[]> => {
    await press(`Meer voor ${name}`);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    return deepAll(document.body, '[role="menuitem"]');
  };
  return {
    library, element, settled, button, press, items,
    rows: () => deepAll(element, '[data-id] .row-main').map(says),
    menu: async (name: string, label: string): Promise<void> => {
      const item = (await items(name)).find((one) => says(one).includes(label));
      if (!item) throw new Error(`no ${label} for ${name}`);
      item.click();
      await settled();
    },
    type: async (value: string): Promise<void> => {
      deepAll(element, 'mh-text-field')[0]!.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true }));
      await settled();
    },
    ops: () => library.change.mock.calls.map(([ops]) => ops) as TemplateOp[][],
    entry: (name: string) => library.list().items.find((one) => one.text.includes(`name="${name}"`)),
    told: () => deepAll(element, '.told').map(says).join(' '),
    title: () => deepAll(element, '.head h3').map(says)[0],
    at: () => { const active = deepActiveElement(); return active && active !== document.body ? says(active) || active.getAttribute('aria-label') : null; },
    edits: record<OpenTemplate>(element, 'template-edit'), css: record<TemplateCssDetail>(element, 'template-css'),
  };
}
const answer = (element: HTMLElement, ref: string | null): void => {
  element.addEventListener('pick-file', (event) => {
    event.preventDefault();
    expect((event as CustomEvent<PickFileDetail>).detail.kind).toBe('photo');
    (event as CustomEvent<PickFileDetail>).detail.done(ref);
  });
};

describe('the list', () => {
  test('without templates it offers one to start from, before anything else', async () => {
    const { element, rows } = await open();
    expect([says(element).includes('Nog geen sjablonen.'), rows()]).toEqual([true, []]);
    const first = deepAll(element, 'button, mh-button')[0]!;
    expect(says(first)).toBe('Ronde dimmer voor Lamp');
    expect(deepAll(element, '[data-starter]')).toHaveLength(STARTERS.length);
  });

  test('says of each in one button what it is called, what it is for, on how many tiles it is and whose it is', async () => {
    const { element, rows } = await open([
      { id: ID(1), text: text('Ronde dimmer', 'light') }, { id: ID(2), text: text('Chips', 'multi climate'), from: 'other', consent: 1 }, { id: ID(3), text: text('Alles') },
    ], { uses: new Map([[ID(1), 3], [ID(2), 1]]) });
    expect(rows()).toEqual([
      'Alles voor alle soorten · op geen tegel · van het huis', 'Chips voor Meer waarden en Klimaat · op 1 tegel · van een ander', 'Ronde dimmer voor Lamp · op 3 tegels · van het huis',
    ]);
    expect(says(element)).toContain('3 sjablonen');
  });

  test('says nothing of tiles where nobody knows, and at least so many where a theme chose it', async () => {
    const entries: Entries = [{ id: ID(1), text: text('A') }, { id: ID(2), text: text('B') }, { id: ID(3), text: text('C') }];
    expect((await open(entries, { uses: null })).rows()[0]).toBe('A voor alle soorten · van het huis');
    const { rows } = await open(entries, { uses: new Map([[ID(1), 1], [ID(2), 4]]) }, chosenFor({ light: ID(1), any: ID(2), cover: ID(3) }));
    expect(rows().map((row) => row.split(' · ')[1])).toEqual(['op minstens 1 tegel', 'op minstens 4 tegels', 'gekozen bij een thema']);
  });

  test('one with an error is there under what can be read of it, and says so', async () => {
    const { rows } = await open([{ id: ID(1), text: text('Kapot').replace('<name/>', '<nam/>') }, { id: ID(2), text: '<template' }]);
    expect(rows()[0]).toContain('Kapot');
    for (const row of rows()) expect(row).toContain('Heeft een fout: de tegels tonen de gewone tegel.');
  });

  test('follows what changes elsewhere, for as long as it is on the page', async () => {
    const { library, element, rows, settled } = await open([{ id: ID(1), text: text('Een') }]);
    library.put([{ id: ID(1), text: text('Twee') }]);
    await settled();
    expect(rows()[0]).toContain('Twee');
    expect(library.heard()).toBe(1);
    element.remove();
    expect(library.heard()).toBe(0);
  });

  test('says where they are kept when that is only here', async () => {
    const [house, browser, demo] = await Promise.all((['house', 'browser', 'demo'] as const).map((where) => open([], {}, {}, (library) => { library.say({ where }); })));
    expect(says(house!.element)).not.toMatch(/browser|voorbeeldhuis/);
    expect(says(browser!.element)).toContain('Deze sjablonen staan alleen in deze browser.');
    expect(says(demo!.element)).toContain('In het voorbeeldhuis: ze worden niet bewaard.');
  });

  test('while they are not there, or the app on the hub is too old, only that is said', async () => {
    for (const [why, sentence] of [['wait', 'De sjablonen worden opgehaald…'], ['update', 'Werk de app op de Homey bij om sjablonen te gebruiken.']] as const) {
      const { element, button, library, settled, rows } = await open([{ text: text('Strak') }], {}, {}, (one) => { one.say({ why }); });
      expect([says(element), button('Toevoegen')]).toEqual([sentence, undefined]);
      library.say({ why: null });
      await settled();
      expect(rows()).toHaveLength(1);
    }
    expect(says((await open([], {}, {}, (one) => { one.say({ why: 'none' }); })).element)).toBe('');
  });

  test('in the safe look it says so, and everything can still be looked at', async () => {
    const { element, press, title } = await open([{ text: text('Strak') }], { safe: true });
    expect(says(element)).toContain('Dit is de veilige weergave: alle tegels zijn gewone tegels.');
    await press('Strak');
    expect(title()).toBe('Strak');
  });

  test('a device that only uses sees nothing of it, nor the way to it', async () => {
    const entries: Entries = [{ text: text('Strak') }];
    expect(says((await open(entries, { useOnly: true })).element)).toBe('');
    const library = fakeTemplates(entries);
    expect([templatesRow(library, true, t), templatesRow(undefined, false, t)]).toEqual([null, null]);
    expect(templatesRow(library, false, t)).toBe('1 sjabloon');
    library.put([{ text: text('Strak') }, { text: text('Ruim') }]);
    expect(templatesRow(library, false, t)).toBe('2 sjablonen');
    library.put([{ text: text('Strak'), from: 'other', waiting: true }, { text: text('Ruim') }]);
    expect(templatesRow(library, false, t)).toBe('1 sjabloon wacht op je ja');
    library.put([]);
    expect(templatesRow(library, false, t)).toBe('Nog geen sjablonen.');
    library.say({ why: 'update' });
    expect(templatesRow(library, false, t)).toBe('Werk de app op de Homey bij om sjablonen te gebruiken.');
    library.say({ why: 'none' });
    expect(templatesRow(library, false, t)).toBeNull();
  });

  test('a tap opens the editor where there is one, and shows what is in it where there is none', async () => {
    const own = text('Strak');
    const without = await open([{ id: ID(1), text: own }]);
    await without.press('Strak');
    expect([without.title(), without.edits]).toEqual(['Strak', []]);
    expect(deepAll(without.element, 'pre')[0]!.textContent).toBe(own);
    const { press, edits, menu, title } = await open([{ id: ID(1), text: own }], { editor: true });
    await press('Strak');
    await menu('Strak', 'Bewerken');
    expect(edits).toEqual([{ id: ID(1), text: own }, { id: ID(1), text: own }]);
    await menu('Strak', 'Bekijken');
    expect(title()).toBe('Strak');
  });

  test('without an editor nothing leads to one', async () => {
    const { items, press, element } = await open([{ text: text('Strak') }]);
    expect((await items('Strak')).map(says)).toEqual(['Bekijken', 'Kopie maken', 'Hernoemen', 'Weggooien']);
    await press('Toevoegen');
    expect(says(element)).not.toContain('Leeg sjabloon');
    await press('Uit een tekst');
    expect(says(element)).not.toContain('editor');
  });

  test('in English', async () => {
    const { element } = await open([{ text: text('A', 'light sensor'), from: 'other', waiting: true }, { text: text('B') }], { t: createTranslate('en'), safe: true });
    expect(says(element)).not.toMatch(/sjablo|tegel|voor|wacht|van het/i);
  });
});

describe('adding one', () => {
  test('one to start from is added once, in the language of the house, and has the focus then', async () => {
    const { press, ops, told, at, element, library } = await open([{ text: text('Iets') }]);
    await press('Toevoegen');
    await press('Strak');
    expect(ops()).toEqual([[{ save: { id: 'tpl-start-plain', text: starterText('tpl-start-plain', t)! } }]]);
    expect(told()).toBe('Strak is bewaard.');
    expect(at()).toContain('Strak voor alle soorten');
    await press('Toevoegen');
    const there = deepAll(element, '[data-starter="tpl-start-plain"]')[0]!;
    expect([there.getAttribute('aria-disabled'), says(there)]).toEqual(['true', 'Strak Staat al in de lijst']);
    there.click();
    expect(library.change).toHaveBeenCalledTimes(1);
  });

  test('one of another name when that name is there already', async () => {
    const { press, ops } = await open([{ text: text('Strak') }]);
    await press('Toevoegen');
    await press('Strak');
    expect(readTemplate((ops()[0]![0] as { save: { text: string } }).save.text).template!.name).toBe('Strak 2');
  });

  test('the one with a photo asks for that first, and goes without as well', async () => {
    const files = filesContext(fakeFiles([{ name: 'auto' }, { name: 'rood', noTile: true }]));
    const withPhoto = await open([], { files });
    answer(withPhoto.element, 'asset:auto');
    await withPhoto.press('Foto met balk');
    expect(withPhoto.ops()).toEqual([[{ save: { id: 'tpl-start-photo', text: starterText('tpl-start-photo', t, 'asset:auto')! } }]]);
    for (const nobody of [false, true]) {
      const without = await open([], { files });
      if (!nobody) answer(without.element, null);
      await without.press('Foto met balk');
      expect(without.ops()).toEqual([[{ save: { id: 'tpl-start-photo', text: starterText('tpl-start-photo', t)! } }]]);
    }
  });

  test('a photo that cannot lie on a tile is not taken, and says why', async () => {
    const { element, press, ops, told } = await open([], { files: filesContext(fakeFiles([{ name: 'rood', noTile: true, aliases: ['brand'] }])) });
    answer(element, 'asset:brand');
    await press('Foto met balk');
    expect(ops()).toEqual([]);
    expect(told()).toBe('rood Deze foto is van een ander en lijkt op een alarm; hij kan niet op een tegel.');
  });

  test('an empty one begins in the editor, under a name that is free, and can be read', async () => {
    const { press, edits, ops } = await open([{ text: text('Nieuw sjabloon') }], { editor: true });
    await press('Toevoegen');
    await press('Leeg sjabloon');
    const { template } = readTemplate(edits[0]!.text);
    expect([template!.name, template!.kinds, Object.keys(edits[0]!)]).toEqual(['Nieuw sjabloon 2', ['any'], ['id', 'text']]);
    expect(ops()).toEqual([]);
  });

  test('as many as there can be: nothing can be added or copied, and it says so', async () => {
    const { element, button, items, press } = await open(Array.from({ length: TEMPLATE_LIMITS.templates }, (_, i) => ({ text: text(`Nummer ${i}`) })));
    expect(says(element)).toContain('Er passen hooguit 50 sjablonen. Gooi er eerst een weg.');
    expect((button('Toevoegen') as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    const copy = (await items('Nummer 0')).find((one) => says(one).includes('Kopie maken'))!;
    expect([copy.getAttribute('aria-disabled'), says(copy)]).toEqual(['true', expect.stringContaining('hooguit 50')]);
    await press('Nummer 1');
  });
});

describe('a text of somebody else', () => {
  const OTHER = text('Van buiten', 'light', CSS);

  test('says under it what is wrong, line by line, and cannot be used then', async () => {
    const { press, type, element, button, ops, edits } = await open([], { editor: true });
    await press('Uit een tekst');
    await type('<template name="Kapot" for="any">\n  <face size="small"><nam/></face>\n</template>');
    expect(deepAll(element, '.wrong li').map(says)).toEqual(['Regel 2: Het blok nam bestaat niet. Bedoelde je name?']);
    expect((button('Bekijken') as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    await press('Openen in de editor');
    expect([edits, ops()]).toEqual([[{ id: expect.stringMatching(/^tpl-[a-z0-9]{16}$/), text: expect.stringContaining('<nam/>'), pasted: true }], []]);
  });

  test('that is too large is not even read', async () => {
    const { press, type, element } = await open();
    await press('Uit een tekst');
    await type(text('x'.repeat(TEMPLATE_LIMITS.textBytes)));
    expect(says(element)).toContain('De tekst is te groot.');
    expect(deepAll(element, '.wrong li')).toEqual([]);
  });

  test('is shown with everything in it, and is in the library only after a yes', async () => {
    const { press, type, element, ops, library, told, title, edits } = await open([], { editor: true });
    await press('Uit een tekst');
    await type(`\n${OTHER}\n`);
    await press('Bekijken');
    expect(title()).toBe('Van buiten');
    expect(says(element)).toContain('Kijk wat erin staat, en zeg alleen ja als je weet van wie het is.');
    expect([deepAll(element, 'pre')[0]!.textContent, library.list().items]).toEqual([OTHER, []]);
    await press('Openen in de editor');
    expect(edits[0]).toMatchObject({ text: OTHER, pasted: true });
    await press('Ja, gebruiken');
    const [entry] = library.list().items;
    expect(ops()).toEqual([[{ save: { id: entry!.id, text: OTHER, pasted: true } }], [{ consent: { id: entry!.id, rev: entry!.rev } }]]);
    expect([entry!.from, works(entry!), told()]).toEqual(['other', true, 'Van buiten is bewaard.']);
  });

  test('its CSS does everything only once that was ticked on this device', async () => {
    for (const ticks of [false, true]) {
      const { press, type, element, css, library, settled } = await open();
      // as whoever keeps what this device allows
      const allowed = new Map<string, string>();
      element.addEventListener('template-css', (event) => { const { id, css: own, on } = (event as CustomEvent<TemplateCssDetail>).detail; if (on) allowed.set(id, own); else allowed.delete(id); });
      await press('Uit een tekst');
      await type(OTHER);
      await press('Bekijken');
      if (ticks) deepAll(element, '[role="checkbox"]')[0]!.click();
      await settled();
      await press('Ja, gebruiken');
      const [entry] = library.list().items;
      const template = readTemplate(entry!.text).template!;
      const drawn = templateCss(template.css, partsOf(template), { list: allowed.get(entry!.id) === template.css ? 'wide' : 'narrow', prefix: entry!.id, looks: [] }).css;
      expect([ticks, drawn.includes('color'), drawn.includes('display')]).toEqual([ticks, true, ticks]);
      expect(css).toEqual([{ id: entry!.id, css: template.css, on: ticks }]);
    }
  });

  test('away from home it is kept, and waits there for a yes at home', async () => {
    const { press, type, ops, library, told } = await open([], {}, {}, (one) => { one.say({ where: 'away' }); });
    await press('Uit een tekst');
    await type(OTHER);
    await press('Bekijken');
    await press('Ja, gebruiken');
    expect(ops()).toHaveLength(1);
    expect(library.list().items).toMatchObject([{ from: 'other', waiting: true }]);
    expect(told()).toBe('Van buiten is bewaard. Op de andere schermen werkt het na een ja thuis.');
  });

  test('that was kept without the yes coming through waits above the others, and says why', async () => {
    const { press, type, library, told, element } = await open();
    await press('Uit een tekst');
    await type(OTHER);
    await press('Bekijken');
    library.change.mockImplementationOnce(async () => { library.put([{ id: ID(9), text: text('Iets') }]); return { ok: false, error: 'unreachable' }; });
    await press('Ja, gebruiken');
    expect(told()).toBe('De Homey is nu niet te bereiken. Er is niets veranderd.');
    // nothing of what was pasted is lost, and the second time it is the same one
    const first = (library.change.mock.calls[0]![0][0] as { save: { id: string } }).save.id;
    const real = library.change.getMockImplementation()!;
    library.change.mockImplementationOnce(real).mockImplementationOnce(async () => ({ ok: false, error: 'busy' }));
    await press('Ja, gebruiken');
    expect((library.change.mock.calls[1]![0][0] as { save: { id: string } }).save.id).toBe(first);
    expect(says(element)).toContain('1 sjabloon wacht op je ja');
    expect(told()).toBe('Even te veel tegelijk. Probeer het zo nog eens.');
  });

  test('under a name that is there already it gets another one, and that is what is shown and kept', async () => {
    const { press, type, element, library, title } = await open([{ id: ID(1), text: text('Van buiten') }]);
    await press('Toevoegen');
    await press('Uit een tekst');
    await type(OTHER);
    await press('Bekijken');
    const shown = deepAll(element, 'pre')[0]!.textContent;
    expect([title(), readTemplate(shown).template!.name]).toEqual(['Van buiten 2', 'Van buiten 2']);
    await press('Ja, gebruiken');
    expect(library.list().items[1]!.text).toBe(shown);
  });

  test('gets that other name in the editor as well, and capitals do not make another name', async () => {
    const nameIn = (text: string): string | undefined => readTemplate(text).draft?.name;
    for (const [there, pasted, free] of [['Van buiten', 'Van buiten', 'Van buiten 2'], ['Strak', 'strak', 'strak 2'], ['Ruim', 'Van buiten', 'Van buiten']] as const) {
      const { press, type, element, edits } = await open([{ id: ID(1), text: text(there) }], { editor: true });
      await press('Toevoegen');
      await press('Uit een tekst');
      await type(text(pasted));
      await press('Openen in de editor');
      await press('Bekijken');
      expect([nameIn(edits[0]!.text), nameIn(deepAll(element, 'pre')[0]!.textContent)]).toEqual([free, free]);
      element.remove();
    }
    // one with an error in it goes there too, and one that cannot be read at all goes as it is
    const { press, type, edits } = await open([{ id: ID(1), text: text('Kapot') }], { editor: true });
    await press('Toevoegen');
    await press('Uit een tekst');
    await type(text('Kapot').replace('<name/>', '<nam/>'));
    await press('Openen in de editor');
    await type('<template name="Kapot" for="any"><face');
    await press('Openen in de editor');
    expect([nameIn(edits[0]!.text), edits[0]!.text.includes('<nam/>'), edits[1]!.text]).toEqual(['Kapot 2', true, '<template name="Kapot" for="any"><face']);
  });

  test('that the editor kept is no longer waiting in the field', async () => {
    const { press, type, library, settled, title, rows, edits } = await open([], { editor: true });
    await press('Uit een tekst');
    await type(OTHER);
    await press('Openen in de editor');
    const { id, text: own } = edits[0]!;
    await library.change([{ save: { id, text: own, pasted: true } }]);
    await settled();
    expect([title(), rows()]).toEqual([undefined, [expect.stringContaining('wacht op je ja')]]);
    await press('Toevoegen');
    await press('Uit een tekst');
    await press('Openen in de editor');
    expect(edits).toHaveLength(1);
  });

  test('stays in the field for who goes back', async () => {
    const { press, type, element, title } = await open();
    await press('Uit een tekst');
    await type(OTHER);
    await press('Bekijken');
    await press('Terug');
    expect(title()).toBe('Uit een tekst');
    expect((deepAll(element, 'mh-text-field')[0] as HTMLElement & { value: string }).value).toBe(OTHER);
  });
});

describe('copying and renaming', () => {
  test('a copy has a number of its own and a name that is free', async () => {
    const { menu, library, told, at } = await open([{ id: ID(1), text: text('Strak', 'light') }]);
    await menu('Strak', 'Kopie maken');
    await menu('Strak', 'Kopie maken');
    const { items } = library.list();
    expect(items.map((one) => readTemplate(one.text).template!.name)).toEqual(['Strak', 'Strak kopie', 'Strak kopie 2']);
    expect(new Set(items.map(({ id }) => id)).size).toBe(3);
    expect(items.every(({ from }) => from === 'house')).toBe(true);
    expect([told(), at()]).toEqual(['Strak kopie 2 is bewaard.', expect.stringContaining('Strak kopie 2')]);
  });

  test('another name', async () => {
    const { menu, type, press, ops, element, at, rows } = await open([{ id: ID(1), text: text('Strak') }]);
    await menu('Strak', 'Hernoemen');
    const field = deepAll(element, 'mh-text-field')[0] as HTMLElement & { value: string; label: string };
    expect([field.value, field.label, deepActiveElement()?.localName]).toEqual(['Strak', 'Naam van het sjabloon', 'input']);
    await type('  Rustig aan ');
    await press('Hernoemen');
    expect(readTemplate((ops()[0]![0] as { save: { id: string; text: string } }).save.text).template!.name).toBe('Rustig aan');
    expect([rows()[0], at()]).toEqual([expect.stringContaining('Rustig aan'), expect.stringContaining('Rustig aan')]);
  });

  test('a name that is there already, or none, is said once and changes nothing', async () => {
    const { menu, type, press, ops, element, at } = await open([{ id: ID(1), text: text('Strak') }, { id: ID(2), text: text('Ruim') }]);
    await menu('Strak', 'Hernoemen');
    const field = () => deepAll(element, 'mh-text-field')[0] as HTMLElement & { help: string; state: string };
    for (const [typed, sentence] of [['ruim', 'Er is al een sjabloon met deze naam.'], ['  ', 'Geef het sjabloon een naam.']] as const) {
      await type(typed);
      expect(field().state).toBe('idle');
      field().dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
      await Promise.resolve();
      await element.updateComplete;
      expect([field().state, field().help, says(element).split(sentence).length - 1]).toEqual(['error', sentence, 1]);
    }
    await press('Annuleren');
    expect([ops(), deepAll(element, 'mh-text-field'), at()]).toEqual([[], [], 'Meer voor Strak']);
  });

  test('the same name again is nothing', async () => {
    const { menu, press, ops, element } = await open([{ id: ID(1), text: text('Strak') }]);
    await menu('Strak', 'Hernoemen');
    await press('Hernoemen');
    expect([ops(), deepAll(element, 'mh-text-field')]).toEqual([[], []]);
  });

  test('one that was allowed stays of somebody else, with the yes it had', async () => {
    const { menu, type, press, ops, library } = await open([{ id: ID(1), text: text('Strak'), from: 'other', consent: 1 }]);
    await menu('Strak', 'Kopie maken');
    await menu('Strak kopie', 'Hernoemen');
    await type('Ruim');
    await press('Hernoemen');
    expect(library.list().items.map((one) => [one.from, works(one)])).toEqual([['other', true], ['other', true]]);
    expect(ops().flat().map((op) => Object.keys(op)[0])).toEqual(['save', 'consent', 'save', 'consent']);
  });

  test('one that waits cannot come in by a copy, another name or the editor', async () => {
    const { items, press, element, edits, settled } = await open([{ id: ID(1), text: text('Strak'), from: 'other', waiting: true }], { editor: true });
    expect((await items('Strak')).map(says)).toEqual(['Bekijken', 'Weggooien']);
    key(document.body, 'Escape');
    await settled();
    await press('Strak');
    deepAll(element, 'mh-button').find((one) => says(one).includes('Openen in de editor'))!.click();
    expect(edits).toEqual([{ id: ID(1), text: text('Strak'), pasted: true }]);
  });

  describe('one that starts to wait for a yes while somebody is busy with it', () => {
    const allowed: Entries = [{ id: ID(1), text: text('Strak'), from: 'other', consent: 1 }];
    // from the house or allowed before: either way the text that is there now is one that nobody here saw
    const changed: Entries = [{ id: ID(1), text: text('Strak', 'any', CSS), from: 'other', waiting: true, rev: 3 }];
    const taken: Entries = [{ id: ID(1), text: text('Strak'), from: 'other', waiting: true }];
    const CHANGED = 'De tekst is intussen veranderd. Kijk nog een keer.';

    test.each([
      ['the text of one of the house changed', [{ id: ID(1), text: text('Strak') }], changed, CHANGED],
      ['the text of an allowed one changed', allowed, changed, CHANGED],
      ['the yes was taken back', allowed, taken, 'Strak wacht weer op je ja.'],
    ] as [string, Entries, Entries, string][])('is not given another name any more: %s', async (_what, before, after, sentence) => {
      const { menu, type, element, library, settled, ops, told, at, rows } = await open(before);
      await menu('Strak', 'Hernoemen');
      await type('Rustig');
      library.put(after);
      await settled();
      expect([deepAll(element, 'mh-text-field'), told(), rows(), at()]).toEqual([[], sentence, [expect.stringContaining('wacht op je ja')], expect.stringContaining('wacht op je ja')]);
      expect([ops(), works(library.list().items[0]!)]).toEqual([[], false]);
    });

    test.each([['Kopie maken'], ['Hernoemen'], ['Bewerken']])('%s in a menu that was open already does nothing then, and says why', async (label) => {
      for (const [after, sentence] of [[changed, CHANGED], [taken, 'Strak wacht weer op je ja.']] as const) {
        const { items, element, library, settled, ops, told, edits } = await open(allowed, { editor: true });
        const item = (await items('Strak')).find((one) => says(one).includes(label))!;
        library.put(after);
        await settled();
        item.click();
        await settled();
        expect([ops(), edits, deepAll(element, 'mh-text-field'), told()]).toEqual([[], [], [], sentence]);
        expect(library.list().items.map(works)).toEqual([false]);
        element.remove();
      }
    });

    test('and one that still works keeps its new name in the field, whatever else changed', async () => {
      const { menu, type, press, element, library, settled } = await open([{ id: ID(1), text: text('Strak') }]);
      await menu('Strak', 'Hernoemen');
      await type('Rustig');
      library.put([{ id: ID(1), text: text('Strak', 'light'), rev: 2 }, { id: ID(2), text: text('Nieuw') }]);
      await settled();
      expect((deepAll(element, 'mh-text-field')[0] as HTMLElement & { value: string }).value).toBe('Rustig');
      await press('Hernoemen');
      expect(readTemplate(library.list().items[0]!.text).template).toMatchObject({ name: 'Rustig', kinds: ['light'] });
    });
  });

  test('away from home whoever keeps them can: everything waits there', async () => {
    const { items } = await open([{ id: ID(1), text: text('Strak'), from: 'other', waiting: true }], {}, {}, (one) => { one.say({ where: 'away' }); });
    expect((await items('Strak')).map(says)).toEqual(['Bekijken', 'Kopie maken', 'Hernoemen', 'Weggooien']);
  });

  test('one that cannot be read cannot be given a name', async () => {
    const { items } = await open([{ id: ID(1), text: '<template name="Strak" for="any"><face' }]);
    const off = (await items('Strak')).filter((one) => one.getAttribute('aria-disabled') === 'true');
    expect(off.map(says)).toEqual(['Kopie maken', 'Hernoemen'].map((what) => `${what}Heeft een fout: de tegels tonen de gewone tegel.`));
  });
});

describe('throwing one away', () => {
  test('says first how many tiles it is on, and nothing goes without an answer', async () => {
    const entries: Entries = [{ id: ID(1), text: text('A') }, { id: ID(2), text: text('B') }, { id: ID(3), text: text('C') }, { id: ID(4), text: text('D') }, { id: ID(5), text: text('E') }];
    const uses = new Map([[ID(2), 1], [ID(3), 4], [ID(4), 2]]);
    const { menu, press, element, ops, at } = await open(entries, { uses }, chosenFor({ light: ID(4), any: ID(5) }));
    const question = async (name: string): Promise<string> => {
      await menu(name, 'Weggooien');
      const said = says(deepAll(element, '.question mh-note')[0]!);
      expect(at()).toBe('Annuleren');
      await press('Annuleren');
      expect(at()).toBe(`Meer voor ${name}`);
      return said;
    };
    expect([await question('A'), await question('B'), await question('C'), await question('D'), await question('E')]).toEqual([
      'A weggooien? Geen tegel gebruikt het.', 'B weggooien? 1 tegel krijgt dan de gewone tegel.', 'C weggooien? 4 tegels krijgen dan de gewone tegel.',
      'D weggooien? Minstens 2 tegels krijgen dan de gewone tegel.', 'E weggooien? Een thema koos het: de tegels ervan krijgen dan de gewone tegel.',
    ]);
    expect(ops()).toEqual([]);
  });

  test('can be undone, with the yes it had, and the focus goes on somewhere', async () => {
    const was: Entries = [{ id: ID(1), text: text('A') }, { id: ID(2), text: text('B'), from: 'other', consent: 1 }, { id: ID(3), text: text('C') }];
    const { menu, press, library, told, at, button } = await open(was);
    const before = library.list().items.find(({ id }) => id === ID(2));
    await menu('B', 'Weggooien');
    await press('Weggooien');
    expect([library.list().items.map(({ id }) => id), at()]).toEqual([[ID(1), ID(3)], expect.stringContaining('C')]);
    expect(told()).toContain('B is weggegooid.');
    await press('Ongedaan maken');
    expect(library.list().items.find(({ id }) => id === ID(2))).toEqual(before);
    expect([at(), button('Ongedaan maken')]).toEqual([expect.stringContaining('B'), undefined]);
  });

  test('of the last one the focus is on what is there then', async () => {
    const { menu, press, at } = await open([{ id: ID(1), text: text('A') }]);
    await menu('A', 'Weggooien');
    await press('Weggooien');
    expect(at()).not.toBeNull();
  });
});

describe('waiting for a yes', () => {
  const OTHER = text('Van buiten', 'light', CSS);
  const waiting: Entries = [{ id: ID(1), text: text('Strak') }, { id: ID(2), text: OTHER, from: 'other', waiting: true, rev: 7 }];

  test('they are above the others, and a yes is for the text that was seen', async () => {
    const { element, rows, press, ops, css, library, at } = await open(waiting);
    expect(says(element)).toContain('1 sjabloon wacht op je ja');
    expect(rows()).toEqual(['Van buiten voor Lamp · op geen tegel · wacht op je ja', 'Strak voor alle soorten · op geen tegel · van het huis']);
    await press('Van buiten');
    expect(deepAll(element, 'h3').map(says)).toEqual(['Van buiten', 'De hele tekst']);
    await press('Ja, gebruiken');
    expect(ops()).toEqual([[{ consent: { id: ID(2), rev: 7 } }]]);
    expect(css).toEqual([{ id: ID(2), css: '::part(block) { color: #ffffff; display: none; }', on: false }]);
    expect([works(library.list().items[1]!), at()]).toEqual([true, 'Van buiten voor Lamp · op geen tegel · van een ander']);
  });

  test('with another text by now it says so, and asks again', async () => {
    const { element, press, ops, library, css, title } = await open(waiting);
    await press('Van buiten');
    deepAll(element, '[role="checkbox"]')[0]!.click();
    library.put([{ id: ID(2), text: OTHER.replace('Van buiten', 'Anders'), from: 'other', waiting: true, rev: 9 }]);
    await element.updateComplete;
    // what is read stays what it was until somebody answers
    expect(deepAll(element, 'pre')[0]!.textContent).toBe(OTHER);
    await press('Ja, gebruiken');
    expect([ops(), css]).toEqual([[[{ consent: { id: ID(2), rev: 7 } }]], []]);
    expect([title(), says(deepAll(element, '[role="alert"]')[0]!)]).toEqual(['Anders', 'De tekst is intussen veranderd. Kijk nog een keer.']);
    expect(deepAll(element, '[role="checkbox"]')[0]!.getAttribute('aria-checked')).toBe('false');
    await press('Ja, gebruiken');
    expect(ops().at(-1)).toEqual([{ consent: { id: ID(2), rev: 9 } }]);
    expect(works(library.list().items[0]!)).toBe(true);
  });

  test('with another text that this page does not know yet it says so at once, and shows it when it is here', async () => {
    const { element, press, library, css, title, told, settled, at } = await open(waiting);
    await press('Van buiten');
    library.change.mockImplementationOnce(async () => ({ ok: false, error: 'bad' }));
    await press('Ja, gebruiken');
    expect([title(), told(), css]).toEqual(['Van buiten', 'De tekst is intussen veranderd. Kijk nog een keer.', []]);
    library.put([{ id: ID(2), text: OTHER.replace('Van buiten', 'Anders'), from: 'other', waiting: true, rev: 9 }]);
    await settled();
    expect([title(), at(), told()]).toEqual(['Anders', 'Anders', '']);
    expect(deepAll(element, '[role="alert"]').map(says)).toEqual(['De tekst is intussen veranderd. Kijk nog een keer.']);
  });

  test('one that is thrown away elsewhere is no longer asked for', async () => {
    const { press, library, settled, title, at } = await open(waiting);
    await press('Van buiten');
    library.put([{ id: ID(1), text: text('Strak') }]);
    await settled();
    expect([title(), at()]).toEqual([undefined, expect.anything()]);
  });

  test('away from home there is no yes; the device that kept it says that it works there', async () => {
    const { element, press, button, library, settled } = await open(waiting, {}, {}, (one) => { one.say({ where: 'away' }); });
    expect(says(element)).toContain('Ja zeggen kan alleen thuis.');
    expect(says(element)).not.toContain('Werkt op dit apparaat');
    await press('Van buiten');
    expect(button('Ja, gebruiken')).toBeUndefined();
    await press('Terug');
    await library.change([{ save: { id: ID(3), text: text('Zelf gemaakt') } }]);
    await settled();
    expect(says(deepAll(element, `[data-id="${ID(3)}"]`)[0]!)).toContain('Werkt op dit apparaat; op de andere schermen na een ja thuis.');
  });

  test('more than one', async () => {
    const { element } = await open([...waiting, { id: ID(3), text: text('Nog een'), from: 'other', waiting: true }]);
    expect(says(element)).toContain('2 sjablonen wachten op je ja');
  });

  test('a yes can be taken back, after a question', async () => {
    const { items, menu, press, element, ops, css, library, told, settled } = await open([{ id: ID(1), text: text('Strak') }, { id: ID(2), text: OTHER, from: 'other', consent: 1 }]);
    expect((await items('Strak')).map(says)).not.toContain('Toestemming intrekken');
    key(document.body, 'Escape');
    await settled();
    await menu('Van buiten', 'Toestemming intrekken');
    expect(says(deepAll(element, '.question mh-note')[0]!)).toBe('De tegels met Van buiten tonen dan de gewone tegel, tot je weer ja zegt.');
    expect(ops()).toEqual([]);
    await press('Toestemming intrekken');
    expect([ops(), works(library.list().items[1]!)]).toEqual([[[{ revoke: ID(2) }]], false]);
    expect([told(), css.map(({ on }) => on)]).toEqual(['Van buiten wacht weer op je ja.', [false]]);
  });

  test('away from home a yes cannot be taken back', async () => {
    const { items } = await open([{ id: ID(2), text: OTHER, from: 'other', consent: 1 }], {}, {}, (one) => { one.say({ where: 'away' }); });
    expect((await items('Van buiten')).map(says)).not.toContain('Toestemming intrekken');
  });

  test('what the CSS of an allowed one may do on this device can be changed where that is known', async () => {
    const { press, element, css, settled } = await open([{ id: ID(2), text: OTHER, from: 'other', consent: 1 }], { cssAllowed: (id, own) => id === ID(2) && own.includes('display') });
    await press('Van buiten');
    const tick = deepAll(element, '[role="checkbox"]')[0]!;
    expect(tick.getAttribute('aria-checked')).toBe('true');
    tick.click();
    await settled();
    expect(css).toEqual([{ id: ID(2), css: '::part(block) { color: #ffffff; display: none; }', on: false }]);
  });

  test('all of them put out of work are put back at home only', async () => {
    const paused = (library: ReturnType<typeof fakeTemplates>) => { library.put([{ text: text('Strak') }], {}, true); };
    const { element, press, ops } = await open([], {}, {}, paused);
    expect(says(element)).toContain('Alle sjablonen staan stil, omdat alle apparaten terug naar Rustig zijn gezet.');
    await press('Weer aanzetten');
    expect(ops()).toEqual([[{ resume: true }]]);
    expect(says(element)).not.toContain('staan stil');
    // also when all of them are gone by now, for what is added would not work either
    const empty = await open([], {}, {}, (library) => { library.put([], {}, true); });
    await empty.press('Weer aanzetten');
    expect(empty.ops()).toEqual([[{ resume: true }]]);
    const away = await open([], {}, {}, (library) => { paused(library); library.say({ where: 'away' }); });
    expect([says(away.element).includes('Weer aanzetten kan alleen thuis.'), deepAll(away.element, 'mh-button').some((one) => says(one) === 'Weer aanzetten')]).toEqual([true, false]);
  });
});

describe('what goes wrong', () => {
  const SENTENCES: Record<TemplatesRefusal, string> = {
    'at-home': 'Dit kan alleen thuis.', role: 'Op dit apparaat mag je alleen gebruiken, niet bewerken.', bad: 'De Homey kan deze tekst niet lezen.',
    'too-big': 'De tekst is te groot. Een sjabloon mag hooguit 16 kB zijn, en alles samen 512 kB.', full: 'Er passen hooguit 50 sjablonen. Gooi er eerst een weg.',
    unreachable: 'De Homey is nu niet te bereiken. Er is niets veranderd.', busy: 'Even te veel tegelijk. Probeer het zo nog eens.',
  };

  test('every refusal has a sentence and changes nothing', async () => {
    const { menu, press, library, told, element, type } = await open([{ id: ID(1), text: text('Strak') }]);
    const before = library.list();
    for (const [error, sentence] of Object.entries(SENTENCES) as [TemplatesRefusal, string][]) {
      library.refuse(error);
      await menu('Strak', 'Kopie maken');
      expect([error, told(), deepAll(element, '.told [role="alert"]').length]).toEqual([error, sentence, 1]);
    }
    await menu('Strak', 'Weggooien');
    await press('Weggooien');
    expect(told()).toBe(SENTENCES.busy);
    await menu('Strak', 'Hernoemen');
    await type('Anders');
    await press('Hernoemen');
    // what was typed is still there
    expect([told(), (deepAll(element, 'mh-text-field')[0] as HTMLElement & { value: string }).value]).toEqual([SENTENCES.busy, 'Anders']);
    expect(library.list()).toEqual(before);
  });

  test('what could not be put back can be tried again', async () => {
    const { menu, press, library, told, button } = await open([{ id: ID(1), text: text('A') }, { id: ID(2), text: text('B') }]);
    await menu('A', 'Weggooien');
    await press('Weggooien');
    library.refuse('unreachable');
    await press('Ongedaan maken');
    expect(told()).toContain(SENTENCES.unreachable);
    library.refuse(null);
    expect(button('Ongedaan maken')).toBeDefined();
    await press('Ongedaan maken');
    expect(library.list().items).toHaveLength(2);
  });

  test('a second tap before the first is answered does nothing', async () => {
    const { menu, library, settled, button } = await open([{ id: ID(1), text: text('A') }]);
    await menu('A', 'Weggooien');
    let answered: (value: Awaited<ReturnType<TemplateLibrary['change']>>) => void = () => {};
    library.change.mockImplementationOnce(() => new Promise((resolve) => { answered = resolve; }));
    const yes = button('Weggooien')!;
    yes.click();
    yes.click();
    await settled();
    expect(library.change).toHaveBeenCalledTimes(1);
    answered({ ok: true });
    await settled();
  });
});

describe('with the keyboard', () => {
  test('Escape goes one step back each time, and leaves the window alone until there is none', async () => {
    const { element, press, type, title, at, settled } = await open([{ id: ID(1), text: text('Strak') }]);
    const left = record(document.body, 'keydown');
    await press('Toevoegen');
    expect([title(), at()]).toEqual(['Toevoegen', 'Toevoegen']);
    await press('Uit een tekst');
    await type(text('Ruim'));
    await press('Bekijken');
    const titles = [title()];
    for (let i = 0; i < 3; i += 1) {
      key(deepActiveElement()!, 'Escape');
      await settled();
      titles.push(title());
    }
    expect([titles, at(), left]).toEqual([['Ruim', 'Uit een tekst', 'Toevoegen', undefined], 'Toevoegen', []]);
    key(deepActiveElement()!, 'Escape');
    expect([left.length, element.back()]).toEqual([1, false]);
  });

  test('Escape also ends a question and typing a name', async () => {
    const { menu, element, at, settled } = await open([{ id: ID(1), text: text('Strak') }]);
    for (const what of ['Weggooien', 'Hernoemen']) {
      await menu('Strak', what);
      key(deepActiveElement()!, 'Escape');
      await settled();
      expect([deepAll(element, '.question, mh-text-field'), at()]).toEqual([[], 'Meer voor Strak']);
    }
  });

  test('who comes back from a page is where it was opened', async () => {
    const { press, at } = await open([{ id: ID(1), text: text('Strak') }, { id: ID(2), text: text('Ruim') }]);
    await press('Strak');
    expect(at()).toBe('Strak');
    await press('Terug');
    expect(at()).toContain('Strak voor alle soorten');
  });
});
