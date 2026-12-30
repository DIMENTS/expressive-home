// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { blockRules } from '../../../src/templates/block-rules';
import { BLOCK_KINDS, type BlockKind } from '../../../src/templates/types';
import '../../../src/ui/panels/block-props';
import type { MhBlockProps } from '../../../src/ui/panels/block-props';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import type { MhTextField } from '../../../src/ui/parts/text-field';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import { editing, type Editing } from '../../helpers/editing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, mount, settle } from '../../helpers/mount';
import { inFace } from '../../helpers/template-texts';

type Props = MhBlockProps & { updateComplete: Promise<unknown> };
type Options = NonNullable<Parameters<typeof editing>[1]>;
interface Shown extends Editing { props: Props }

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = <E extends HTMLElement>(props: Props, selector: string): E[] => [...props.shadowRoot!.querySelectorAll<E>(selector)];

/** What the first block of a face says, in a template for lamps unless said otherwise. */
async function show(blocks: string, { before, files, ...options }: Options & { before?: string; files?: Editing['ctx']['files'] } = {}): Promise<Shown> {
  const edited = editing(inFace(blocks, { for: options.kind ?? 'light', ...(before ? { before } : {}) }), options);
  const ctx = files ? { ...edited.ctx, files } : edited.ctx;
  return { ...edited, ctx, props: await mount<Props>('mh-block-props', { ...edited, ctx, path: [0, 0] }) };
}
const said = ({ editor }: Shown): string => /<face size="small">([^]*)<\/face>/.exec(editor.draft().text.replace(/\n\s*/g, ''))![1]!;

/** What sets a property, by the words beside it. */
const labelOf = (field: HTMLElement): string => words(field.querySelector('label, .label')) || (field.querySelector<HTMLElement & { label: string }>('mh-text-field, mh-value-text-field, mh-switch')?.label ?? '');
const fieldOf = (props: Props, label: string): HTMLElement => {
  const found = all(props, '.field').find((field) => labelOf(field) === label);
  if (!found) throw new Error(`${label} is not among ${all(props, '.field').map(labelOf).join(', ')}`);
  return found;
};
const selectOf = (props: Props, label: string): HTMLSelectElement => fieldOf(props, label).querySelector('select')!;
const optionsOf = (props: Props, label: string): string[] => [...selectOf(props, label).options].map(words);
const chosen = (props: Props, label: string): string => { const { options, selectedIndex } = selectOf(props, label); return words(options[selectedIndex]); };
async function choose(props: Props, label: string, option: string): Promise<void> {
  const select = selectOf(props, label);
  select.value = [...select.options].find((one) => words(one) === option)!.value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(props);
}
async function type(props: Props, label: string, text: string): Promise<void> {
  const host = fieldOf(props, label).querySelector<MhTextField | MhValueTextField>('mh-text-field, mh-value-text-field')!;
  const input = inside<HTMLInputElement | HTMLTextAreaElement>(host, 'input, textarea');
  input.focus();
  input.value = text;
  input.setSelectionRange(text.length, text.length);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(props);
  await host.updateComplete;
}

afterEach(() => { document.body.replaceChildren(); });

describe('what a block can say', () => {
  const PROPS: Record<string, string> = {
    of: 'Waarde', size: 'Grootte', colour: 'Kleur', when: 'Tonen', align: 'Uitlijnen', part: 'Naam voor eigen CSS', gap: 'Ruimte ertussen', justify: 'Verdelen', wrap: 'Op een volgende regel als het niet past',
    columns: 'Kolommen', unit: 'Eenheid', places: 'Cijfers achter de komma', lines: 'Regels', src: 'Foto', fit: 'Passend maken', ratio: 'Verhouding', range: 'Periode', fill: 'Vlak onder de lijn', min: 'Vanaf', max: 'Tot', icon: 'Icoon',
  };
  /** These say nothing about one value: they hold others, or say what they are about in their text. */
  const WITHOUT_VALUE: BlockKind[] = ['stack', 'row', 'grid', 'layer', 'spacer', 'text', 'image', 'chip'];

  test.each(BLOCK_KINDS)('of a %s all of it is there, under its name in words', async (kind) => {
    const { props } = await show(`<${kind}/>`, { before: '<slot name="buiten" label="Buiten"/>' });
    // an icon has one place for the one it is, from the dashboard or from the house
    const names = Object.keys(blockRules(kind)).filter((name) => !(name === 'of' && WITHOUT_VALUE.includes(kind)) && !(kind === 'icon' && name === 'src'));
    const expected = names.map((name) => (kind === 'icon' && name === 'name' ? 'Icoon' : PROPS[name]));
    expect(all(props, '.field').map(labelOf).sort()).toEqual([...expected, ...(kind === 'text' || kind === 'chip' ? ['Tekst'] : [])].sort());
  });

  test('comes under what it is, in the language of the app', async () => {
    const { props } = await show('<dial of="dim" size="l"/>');
    expect(words(inside(props, 'h3'))).toBe('Draaiknop');
    expect(all(props, '.field').map(labelOf)).toEqual(['Waarde', 'Grootte', 'Kleur', 'Uitlijnen', 'Tonen', 'Naam voor eigen CSS']);
    const english = await show('<dial of="dim"/>', { translate: createTranslate('en') });
    expect([words(inside(english.props, 'h3')), labelOf(all(english.props, '.field')[0]!)]).toEqual(['Dial', 'Value']);
  });

  test('stays what it was while the text of the template cannot be read', async () => {
    const shown = await show('<row gap="m"><text size="l">Warm</text></row><state/>');
    const { props, editor } = shown;
    props.path = [0, 0, 0];
    await settle(props);
    const right = editor.draft().text;
    for (const broken of [right.replace('</row>', ''), right.replace(/<row[^>]*>/, '<row gap="m"><dial of="dim"/>').replace('</row>', '')]) {
      editor.type(broken);
      await settle(props);
      expect([editor.readable(), words(inside(props, 'h3')), fieldOf(props, 'Tekst').querySelector('mh-value-text-field')!.text, fieldOf(props, 'Grootte').querySelector('mh-choice-group')!.value]).toEqual([false, 'Tekst', 'Warm', 'l']);
    }
    editor.type(right.replace('Warm', 'Koud'));
    await settle(props);
    expect(fieldOf(props, 'Tekst').querySelector('mh-value-text-field')!.text).toBe('Koud');
  });

  test('is nothing where there is no block', async () => {
    const { props } = await show('<name/>');
    props.path = [0, 4];
    await settle(props);
    expect(words(props.shadowRoot!.querySelector('.field, h3'))).toBe('');
  });
});

describe('a choice', () => {
  test('is in words, and the usual one takes the property away', async () => {
    const shown = await show('<row gap="m"><name/></row>');
    const { props } = shown;
    expect(optionsOf(props, 'Ruimte ertussen')).toEqual(['Standaard', 'Geen', 'S', 'M', 'L']);
    expect(chosen(props, 'Ruimte ertussen')).toBe('M');
    await choose(props, 'Ruimte ertussen', 'Geen');
    expect(said(shown)).toBe('<row gap="none"><name/></row>');
    await choose(props, 'Verdelen', 'Uit elkaar');
    expect(said(shown)).toBe('<row gap="none" justify="between"><name/></row>');
    await choose(props, 'Ruimte ertussen', 'Standaard');
    expect(said(shown)).toBe('<row justify="between"><name/></row>');
  });

  test('that is there of itself has its own words', async () => {
    const shown = await show('<value/>');
    expect([chosen(shown.props, 'Kleur'), chosen(shown.props, 'Eenheid')]).toEqual(['Volgt de stand', 'Gewoon']);
    expect(optionsOf(shown.props, 'Kleur')).toEqual(['Volgt de stand', 'Hoofdkleur', 'Tweede kleur', 'Derde kleur', 'Als tekst', 'Rustig']);
    await choose(shown.props, 'Kleur', 'Rustig');
    await choose(shown.props, 'Eenheid', 'Klein');
    expect(said(shown)).toBe('<value colour="muted" unit="small"/>');
    await choose(shown.props, 'Kleur', 'Volgt de stand');
    expect(said(shown)).toBe('<value unit="small"/>');
  });

  test('that it cannot be stands there as it is written, until there is another', async () => {
    const shown = await show('<row gap="xxl"><name/></row>');
    expect([chosen(shown.props, 'Ruimte ertussen'), optionsOf(shown.props, 'Ruimte ertussen').length]).toEqual(['xxl', 6]);
    await choose(shown.props, 'Ruimte ertussen', 'L');
    expect(optionsOf(shown.props, 'Ruimte ertussen')).not.toContain('xxl');
  });

  test('of a size is one of four beside each other', async () => {
    const shown = await show('<dial size="l"/>');
    const group = fieldOf(shown.props, 'Grootte').querySelector('mh-choice-group')!;
    expect([group.label, group.value, group.options.map(({ label }) => label)]).toEqual(['Grootte', 'l', ['S', 'M', 'L', 'XL']]);
    inside(group, '[data-id="s"]').click();
    expect(said(shown)).toBe('<dial size="s"/>');
  });

  test('of yes or no is a switch', async () => {
    const shown = await show('<row wrap><name/></row>');
    const toggle = fieldOf(shown.props, 'Op een volgende regel als het niet past').querySelector('mh-switch')!;
    expect(toggle.checked).toBe(true);
    inside(toggle, '[role="switch"]').click();
    expect(said(shown)).toBe('<row><name/></row>');
    inside(toggle, '[role="switch"]').click();
    expect(said(shown)).toMatch(/^<row wrap(="true")?>/);
  });

  test('changes with the template, also when that is done somewhere else', async () => {
    const shown = await show('<row gap="m"><name/></row>');
    await choose(shown.props, 'Ruimte ertussen', 'L');
    shown.editor.undo();
    await settle(shown.props);
    expect(chosen(shown.props, 'Ruimte ertussen')).toBe('M');
    shown.props.remove();
    shown.editor.set([0, 0], 'gap', 's');
    document.body.append(shown.props);
    await settle(shown.props);
    expect(chosen(shown.props, 'Ruimte ertussen')).toBe('S');
  });
});

describe('the value', () => {
  test('is one of what fits, with its name and what it is now', async () => {
    const shown = await show('<dial/>');
    expect(optionsOf(shown.props, 'Waarde')).toEqual(['Hoofdwaarde (dim)', 'dim (dim) · 60%']);
    await choose(shown.props, 'Waarde', 'dim (dim) · 60%');
    expect(said(shown)).toBe('<dial of="dim"/>');
    await choose(shown.props, 'Waarde', 'Hoofdwaarde (dim)');
    expect(said(shown)).toBe('<dial/>');
  });

  test('of a device it asks for is among them, also before there is one', async () => {
    const before = '<slot name="buiten" label="Ter vergelijking"/>';
    const waiting = await show('<value/>', { kind: 'sensor', before });
    expect(optionsOf(waiting.props, 'Waarde')).toContain('Ter vergelijking (buiten)');
    const given = await show('<name/>', { kind: 'sensor', before, slots: { buiten: { deviceId: 'garden' } } });
    expect(optionsOf(given.props, 'Waarde').map((option) => option.replace(/ · .*/, ''))).toEqual(['Naam van de tegel', 'Tuinhuis (buiten)']);
  });

  test('that is not on this device stays as it is written', async () => {
    const { props } = await show('<value of="measure_co2"/>');
    expect(chosen(props, 'Waarde')).toBe('measure_co2');
    expect(selectOf(props, 'Waarde').value).toBe('measure_co2');
  });

  test('is there without a device too', async () => {
    const { props } = await show('<value/>');
    props.device = null;
    await settle(props);
    expect(chosen(props, 'Waarde')).toBe('Hoofdwaarde');
  });
});

describe('when it is there', () => {
  const field = (props: Props): MhValueTextField | null => fieldOf(props, 'Tonen').querySelector('mh-value-text-field');

  test('is always, or a condition that is typed', async () => {
    const shown = await show('<name/>');
    const { props } = shown;
    expect([optionsOf(props, 'Tonen'), chosen(props, 'Tonen'), field(props)]).toEqual([['Altijd', 'Alleen als…'], 'Altijd', null]);
    await choose(props, 'Tonen', 'Alleen als…');
    expect(field(props)).toMatchObject({ condition: true, direct: true, text: '', label: 'Alleen als…', help: 'Is een waarde onbekend, dan staat het blok er niet.' });
    expect(said(shown)).toBe('<name/>');
    await type(props, 'Tonen', 'dim > 0.5');
    expect(said(shown)).toBe('<name when="dim &gt; 0.5"/>'.replace('&gt;', '>'));
    await type(props, 'Tonen', '');
    expect([said(shown), field(props) !== null]).toEqual(['<name/>', true]);
    await type(props, 'Tonen', 'active');
    await choose(props, 'Tonen', 'Altijd');
    expect([said(shown), field(props)]).toEqual(['<name/>', null]);
  });

  test('is not taken over while it cannot be read, and stays as it is typed', async () => {
    const shown = await show('<name when="active"/>');
    expect([chosen(shown.props, 'Tonen'), field(shown.props)!.text]).toEqual(['Alleen als…', 'active']);
    await type(shown.props, 'Tonen', 'active and ');
    expect([said(shown), field(shown.props)!.text]).toEqual(['<name when="active"/>', 'active and ']);
    await type(shown.props, 'Tonen', 'active and dim > 0.5');
    expect(said(shown)).toBe('<name when="active and dim > 0.5"/>');
    shown.editor.undo();
    await settle(shown.props);
    expect([said(shown), field(shown.props)!.text]).toEqual(['<name when="active"/>', 'active']);
  });
});

describe('a text', () => {
  const field = (props: Props): MhValueTextField => fieldOf(props, 'Tekst').querySelector('mh-value-text-field')!;

  test('is typed with values in it, as one step to undo', async () => {
    const shown = await show('<text size="l">a</text>');
    expect(field(shown.props)).toMatchObject({ text: 'a', condition: false, scope: shown.scope });
    for (const typed of ['a ', 'a {di', 'a {dim}', 'a {dim} ', 'a {dim} <b>']) await type(shown.props, 'Tekst', typed);
    expect(field(shown.props).text).toBe('a {dim} <b>');
    expect(shown.editor.draft().read.draft!.faces[0]!.blocks[0]!.text).toBe('a {dim} <b>');
    shown.editor.undo();
    await settle(shown.props);
    expect([said(shown), field(shown.props).text]).toEqual(['<text size="l">a</text>', 'a']);
  });

  test('that cannot be read waits, and the block goes on as it was', async () => {
    const shown = await show('<chip>a</chip>');
    await type(shown.props, 'Tekst', 'a {if active}b');
    expect([said(shown), field(shown.props).text]).toEqual(['<chip>a</chip>', 'a {if active}b']);
    shown.props.path = [0];
    await settle(shown.props);
    shown.props.path = [0, 0];
    await settle(shown.props);
    expect(field(shown.props).text).toBe('a');
  });

  test('has no length of its own, and neither has a condition: the template has', async () => {
    const shown = await show('<text>a</text>');
    const long = 'woord '.repeat(120).trim();
    await type(shown.props, 'Tekst', long);
    expect([shown.editor.draft().read.draft!.faces[0]!.blocks[0]!.text, words(inside(field(shown.props), '#problem'))]).toEqual([long, '']);
    const condition = `state = "${long}"`;
    await choose(shown.props, 'Tonen', 'Alleen als…');
    await type(shown.props, 'Tonen', condition);
    expect(shown.editor.draft().read.draft!.faces[0]!.blocks[0]!.when).toBe(condition);
    expect(words(inside(fieldOf(shown.props, 'Tonen').querySelector('mh-value-text-field')!, '#problem'))).toBe('');
  });

  test('lets the template ask for a device, there and in a condition', async () => {
    const shown = await show('<text when="active">Buiten </text>');
    const outside = vi.fn();
    document.body.addEventListener('pick-device', outside);
    const pick = (host: MhValueTextField, at: number): boolean => host.dispatchEvent(new CustomEvent('pick-device', { detail: { at: { from: at, to: at } }, bubbles: true, composed: true }));
    pick(field(shown.props), 7);
    await settle(shown.props);
    expect(said(shown)).toBe('<text when="active">Buiten {apparaat}</text>');
    expect(shown.editor.draft().read.draft!.slots).toMatchObject([{ name: 'apparaat', label: 'Apparaat' }]);
    await type(shown.props, 'Tonen', 'active and ');
    pick(fieldOf(shown.props, 'Tonen').querySelector('mh-value-text-field')!, 11);
    await settle(shown.props);
    expect(said(shown)).toBe('<text when="active and apparaat2">Buiten {apparaat}</text>');
    expect(outside).not.toHaveBeenCalled();
    document.body.removeEventListener('pick-device', outside);
  });
});

describe('what is typed', () => {
  const field = (props: Props, label: string): MhTextField => fieldOf(props, label).querySelector('mh-text-field')!;

  test('a name for CSS is told when it cannot be one, and is not taken over', async () => {
    const shown = await show('<name part="kop"/>');
    expect(field(shown.props, 'Naam voor eigen CSS').value).toBe('kop');
    await type(shown.props, 'Naam voor eigen CSS', 'Kop 1');
    expect(field(shown.props, 'Naam voor eigen CSS')).toMatchObject({ state: 'error', value: 'Kop 1', help: 'Een naam voor CSS begint met een kleine letter; daarna kleine letters, cijfers en -.' });
    expect(said(shown)).toBe('<name part="kop"/>');
    await type(shown.props, 'Naam voor eigen CSS', 'kop-1');
    expect([said(shown), field(shown.props, 'Naam voor eigen CSS').state]).toEqual(['<name part="kop-1"/>', 'idle']);
    await type(shown.props, 'Naam voor eigen CSS', '');
    expect(said(shown)).toBe('<name/>');
  });

  test('a number can have a comma', async () => {
    const shown = await show('<bar/>');
    expect(field(shown.props, 'Vanaf').decimals).toBe(true);
    await type(shown.props, 'Vanaf', '-1,5');
    await type(shown.props, 'Tot', '40');
    expect([said(shown), field(shown.props, 'Vanaf').value]).toEqual(['<bar max="40" min="-1.5"/>', '-1,5']);
    await type(shown.props, 'Tot', 'veel');
    expect([said(shown), field(shown.props, 'Tot').state, field(shown.props, 'Tot').help]).toEqual(['<bar max="40" min="-1.5"/>', 'error', 'Vul een getal in, zoals 21,5.']);
  });
});

describe('a picture', () => {
  const button = (props: Props, label: string, name: string): HTMLElement => {
    const found = [...fieldOf(props, label).querySelectorAll<HTMLElement>('mh-button')].find((one) => words(one) === name);
    if (!found) throw new Error(`no button ${name}`);
    return found;
  };
  const buttons = (props: Props, label: string): string[] => [...fieldOf(props, label).querySelectorAll<HTMLElement>('mh-button')].map(words);
  /** Answers the question for a file, as the window of the files does. */
  function answering(props: Props, ref: string | null): string[] {
    const asked: string[] = [];
    props.addEventListener('pick-file', (event) => {
      event.preventDefault();
      const { kind, done } = (event as CustomEvent<PickFileDetail>).detail;
      asked.push(kind);
      done(ref);
    });
    return asked;
  }
  const files = () => filesContext(fakeFiles([{ name: 'avondmeer' }, { name: 'boot', kind: 'icon' }]));

  test('of a photo is one of the house', async () => {
    const shown = await show('<image src="asset:avondmeer"/>', { files: files() });
    expect(words(fieldOf(shown.props, 'Foto'))).toContain('avondmeer');
    const asked = answering(shown.props, 'asset:strand');
    button(shown.props, 'Foto', 'Andere').click();
    await vi.waitFor(() => expect(said(shown)).toBe('<image src="asset:strand"/>'));
    await settle(shown.props);
    expect([asked, words(fieldOf(shown.props, 'Foto'))]).toEqual([['photo'], expect.stringContaining('Deze foto staat niet meer in Bestanden.')]);
  });

  test('that is not chosen changes nothing', async () => {
    const shown = await show('<image src="asset:avondmeer"/>', { files: files() });
    const asked = answering(shown.props, null);
    button(shown.props, 'Foto', 'Andere').click();
    await vi.waitFor(() => expect(asked).toEqual(['photo']));
    await settle(shown.props);
    expect(said(shown)).toBe('<image src="asset:avondmeer"/>');
  });

  test('of an icon comes from the library, or from the house', async () => {
    const shown = await show('<icon/>', { files: files() });
    const { props } = shown;
    expect(words(fieldOf(props, 'Icoon'))).toContain('Icoon van het apparaat');
    expect(props.shadowRoot!.querySelector('mh-icon-picker')).toBeNull();
    button(props, 'Icoon', 'Wijzigen').click();
    await settle(props);
    const picker = inside<HTMLElementTagNameMap['mh-icon-picker']>(props, 'mh-icon-picker');
    expect([picker.value, picker.auto]).toEqual([null, 'lightbulb']);
    picker.dispatchEvent(new CustomEvent('change', { detail: { icon: 'pets' }, bubbles: true, composed: true }));
    await settle(props);
    expect([said(shown), words(fieldOf(props, 'Icoon'))]).toEqual(['<icon name="pets"/>', expect.stringContaining('huisdier')]);
    const asked = answering(props, 'asset:boot');
    button(props, 'Icoon', 'Bestanden').click();
    await vi.waitFor(() => expect(said(shown)).toBe('<icon src="asset:boot"/>'));
    await settle(props);
    expect([asked, words(fieldOf(props, 'Icoon'))]).toEqual([['icon'], expect.stringContaining('boot')]);
    picker.dispatchEvent(new CustomEvent('change', { detail: { icon: null }, bubbles: true, composed: true }));
    expect(said(shown)).toBe('<icon/>');
  });

  test('of someone else that looks like an alarm is not for a tile, and says so', async () => {
    const red = filesContext(fakeFiles([{ name: 'avondmeer' }, { name: 'rood', noTile: true }, { name: 'boot', kind: 'icon' }, { name: 'sirene', kind: 'icon', noTile: true }]));
    const note = (props: Props, label: string): string => words(fieldOf(props, label).querySelector('mh-note'));
    for (const [block, label, way, no, yes, why] of [
      ['<image src="asset:avondmeer"/>', 'Foto', 'Andere', 'rood', 'avondmeer', 'Deze foto is van een ander en lijkt op een alarm; hij kan niet op een tegel.'],
      ['<icon src="asset:boot"/>', 'Icoon', 'Bestanden', 'sirene', 'boot', 'Dit icoon is van een ander en lijkt op een alarm; het kan niet op een tegel.'],
    ] as const) {
      const shown = await show(block, { files: red });
      const { props } = shown;
      expect(note(props, label)).toBe('');
      const answers = [`asset:${no}`, `asset:${yes}`];
      props.addEventListener('pick-file', (event) => { event.preventDefault(); (event as CustomEvent<PickFileDetail>).detail.done(answers.shift()!); });
      button(props, label, way).click();
      await vi.waitFor(() => expect(note(props, label)).toBe(`${no} ${why}`));
      expect([said(shown), shown.editor.draft().canUndo, fieldOf(props, label).querySelector('mh-note')!.getAttribute('role')]).toEqual([block, false, 'alert']);
      button(props, label, way).click();
      await vi.waitFor(() => expect(note(props, label)).toBe(''));
      // one that stands there already is not shown either
      shown.editor.set([0, 0], 'src', `asset:${no}`);
      await settle(props);
      expect([note(props, label), words(fieldOf(props, label).querySelector('.what')), fieldOf(props, label).querySelector('mh-photo')]).toEqual([why, no, null]);
      expect(fieldOf(props, label).querySelector<HTMLElement & { file?: unknown }>('.picture > mh-icon')?.file ?? null).toBeNull();
      props.remove();
    }
  });

  test('that is chosen is a step to undo by itself, on the same block and on the next', async () => {
    const shown = await show('<chip>a</chip><chip>b</chip>', { files: files() });
    const { props, editor } = shown;
    const take = async (icon: string): Promise<void> => {
      if (!props.shadowRoot!.querySelector('mh-icon-picker')) button(props, 'Icoon', 'Wijzigen').click();
      await settle(props);
      inside(props, 'mh-icon-picker').dispatchEvent(new CustomEvent('change', { detail: { icon }, bubbles: true, composed: true }));
      await settle(props);
    };
    await take('pets');
    await take('bolt');
    props.path = [0, 1];
    await settle(props);
    await take('air');
    const steps = [said(shown)];
    while (editor.draft().canUndo) { editor.undo(); steps.push(said(shown)); }
    expect(steps).toEqual([
      '<chip icon="bolt">a</chip><chip icon="air">b</chip>', '<chip icon="bolt">a</chip><chip>b</chip>', '<chip icon="pets">a</chip><chip>b</chip>', '<chip>a</chip><chip>b</chip>',
    ]);
  });

  test('in a pill is only of the dashboard, and can go', async () => {
    const shown = await show('<chip icon="pets">a</chip>', { files: files() });
    expect(buttons(shown.props, 'Icoon')).toEqual(['Wijzigen', 'Weghalen']);
    button(shown.props, 'Icoon', 'Weghalen').click();
    await settle(shown.props);
    expect([said(shown), buttons(shown.props, 'Icoon'), words(fieldOf(shown.props, 'Icoon'))]).toEqual(['<chip>a</chip>', ['Wijzigen'], expect.stringContaining('Geen')]);
  });

  test('has no way to files that are not there', async () => {
    const { props } = await show('<icon/>');
    expect(buttons(props, 'Icoon')).toEqual(['Wijzigen']);
  });
});

test('what sets something says how, and that a lock is held', async () => {
  const helpOf = async (blocks: string, kind?: Options['kind']): Promise<string> => words((await show(blocks, kind ? { kind } : {})).props.shadowRoot!.querySelector('.help'));
  expect(await helpOf('<dial/>')).toBe('Draaien doe je vanaf het bolletje; een tik in het midden is de tik van de tegel. Alleen op het apparaat van de tegel zelf.');
  expect(await helpOf('<slider/>')).toBe('Alleen op het apparaat van de tegel zelf.');
  expect(await helpOf('<buttons/>', 'guard')).toBe('Alleen op het apparaat van de tegel zelf. Een slot, garage of alarm bedien je hier door vast te houden, zoals altijd.');
  expect(await helpOf('<name/>')).toBe('');
});
