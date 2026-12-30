import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import { createTranslate, t } from '../../src/i18n';
import { blockRules, propsOf } from '../../src/templates/block-rules';
import { checkOn, readTemplate } from '../../src/templates/check';
import { completeTemplate, valueWords, type TemplateFacts } from '../../src/templates/complete';
import { createTemplateScope } from '../../src/templates/scope';
import { BLOCK_KINDS } from '../../src/templates/types';
import { tileView } from '../../src/ui/model/tile-view';
import { complete, type Completion, type CompletionItem } from '../../src/value-text/complete';
import { cap, device } from '../helpers/build';
import { tileOf, type TileKind } from '../helpers/every-tile';
import { inFace } from '../helpers/template-texts';

const outside = device({ id: 'garden', name: 'Tuinhuis', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 7.5, units: '°C' }), cap('alarm_motion', { title: 'Beweging', type: 'boolean', value: false })] });

function factsOf(kind: TileKind, more: Partial<TemplateFacts> = {}, translate = t): TemplateFacts {
  const { device: own, spec } = tileOf(kind);
  if (!own) throw new Error('no device');
  const on = { spec: spec as DeviceTileSpec, device: own };
  const devices = [own, outside];
  const scope = createTemplateScope({
    ...on, view: tileView(on.spec, own, translate), slots: { outside: { deviceId: 'garden', capabilityId: 'measure_temperature' } }, now: new Date('2026-06-01T12:00:00'), t: translate, snapshot: null, net: null,
    getDevice: (id) => devices.find((one) => one.id === id),
  });
  return { scope, on, ...more };
}
const SENSOR = factsOf('sensor');
const LAMP = factsOf('light');

/** What can be filled in where `|` stands in a text. */
function at(marked: string, facts = SENSOR, force = false): { found: Completion | null; text: string; caret: number } {
  const caret = marked.indexOf('|');
  const text = marked.replace('|', '');
  return { found: completeTemplate(text, caret, facts, force), text, caret };
}
const labels = (marked: string, facts?: TemplateFacts, force?: boolean): string[] => at(marked, facts, force).found?.items.map(({ label }) => label) ?? [];
const itemsOf = (marked: string, facts?: TemplateFacts, force?: boolean): CompletionItem[] => at(marked, facts, force).found?.items ?? [];
/** The text with one of them in it, and the caret as `|`. */
function taken(marked: string, label: string, facts?: TemplateFacts, force?: boolean): string {
  const { found, text } = at(marked, facts, force);
  const item = found?.items.find((one) => one.label === label);
  if (!found || !item) throw new Error(`${label} is not among ${found?.items.map((one) => one.label).join(' ')}`);
  const caret = item.caret ?? item.insert.length;
  return text.slice(0, found.from) + item.insert.slice(0, caret) + '|' + item.insert.slice(caret) + text.slice(found.to);
}
const inRow = (inside: string, kind = 'any'): string => inFace(`<row>${inside}</row>`, { for: kind });

describe('a block', () => {
  test('the ones that can stand there, each with its name in words', () => {
    const { found } = at(inRow('<|'), LAMP);
    expect(found!.heading).toBe('Blokken');
    expect(found!.items.map(({ label }) => label)).toEqual(BLOCK_KINDS.map((kind) => `<${kind}>`));
    expect(found!.items.slice(0, 3).map(({ about, now }) => [about, now])).toEqual([['Stapel', ''], ['Rij', ''], ['Raster', '']]);
    expect(itemsOf(inRow('<|'), factsOf('light', {}, createTranslate('en'))).map(({ about }) => about)).toContain('Row');
    expect(labels(inRow('<|', 'sensor'))).not.toContain('<dial>');
    expect(labels(inRow('<|', 'sensor light'))).toContain('<dial>');
  });

  test('what begins as it is typed', () => {
    expect(labels(inRow('<te|'))).toEqual(['<text>']);
    expect(labels(inRow('<icon/><s|<name/>'))).toEqual(['<stack>', '<spacer>', '<state>', '<slider>']);
    expect(labels(inRow('<S|'))).toContain('<stack>');
    expect(at(inRow('<x|')).found).toBeNull();
  });

  test('comes with its end, and with the caret where one goes on', () => {
    expect(taken(inRow('<te|'), '<text>')).toBe(inRow('<text>|</text>'));
    expect(taken(inRow('<|<name/>'), '<stack>')).toBe(inRow('<stack>|</stack><name/>'));
    expect(taken(inRow('<ic|'), '<icon>')).toBe(inRow('<icon/>|'));
    expect(taken(inRow('<d|', 'light'), '<dial>')).toBe(inRow('<dial/>|', 'light'));
    expect(taken(inRow('<im|'), '<image>')).toBe(inRow('<image src="|"/>'));
  });

  test('another name for one that is there leaves the rest of it', () => {
    expect(taken(inRow('<te|xt size="l">a</text>'), '<text>')).toBe(inRow('<text| size="l">a</text>'));
    expect(taken(inRow('<ro|>'), '<row>')).toBe(inRow('<row|>'));
    expect(taken(inRow('<ba|c fill/>'), '<bar>')).toBe(inRow('<bar| fill/>'));
  });

  test('in a dial one, and none that is set', () => {
    expect(labels(inFace('<dial><|</dial>'), LAMP)).toEqual(BLOCK_KINDS.filter((kind) => !['slider', 'dial', 'toggle', 'buttons'].includes(kind)).map((kind) => `<${kind}>`));
    expect(labels(inFace('<dial><stack><icon/><|</stack></dial>'), LAMP)).not.toContain('<toggle>');
    expect(at(inFace('<dial><icon/><|</dial>'), LAMP).found).toBeNull();
    expect(labels(inFace('<dial><icon/></dial><t|'), LAMP)).toEqual(['<text>', '<toggle>']);
  });

  test('behind one that was not closed as right', () => {
    expect(labels(inRow('<name><te|'))).toEqual(['<text>']);
    expect(labels('<template name="A" for="any"><face size="small"><row><te|')).toEqual(['<text>']);
  });

  test('in the template itself a face for a size that has none, a device to ask for and CSS', () => {
    const text = (inside: string): string => `<template name="A" for="any">${inside}<face size="small wide"/></template>`;
    expect(itemsOf(text('<|')).map(({ label, about }) => [label, about])).toEqual([
      ['<face size="tall">', 'Vlak voor Hoog'], ['<face size="large">', 'Vlak voor Groot'], ['<slot>', 'Apparaat vragen'], ['<css>', 'Eigen CSS'],
    ]);
    expect(labels(text('<c|'))).toEqual(['<css>']);
    expect(labels(text('<css>a</css><|'))).not.toContain('<css>');
    expect(taken(text('<f|'), '<face size="tall">')).toBe(text('<face size="tall">|</face>'));
    expect(taken(text('<sl|'), '<slot>')).toBe(text('<slot name="|" label=""/>'));
    expect(at('<|').found).toBeNull();
    expect(at(`${text('')}<|`).found).toBeNull();
  });

  test('not in a text, and not in the end of one', () => {
    for (const none of ['<text>a <|</text>', '<text>a <b|</text>', '<text>a</|text>', '<text>a</te|xt>', '<row></row|>']) expect(at(inRow(none)).found).toBeNull();
  });
});

describe('a property', () => {
  test('those that are not there yet, with what they are in words', () => {
    const { found } = at(inRow('<text size="l" | when="dim">a</text>'));
    expect(found!.heading).toBe('Eigenschappen');
    expect(found!.items.map(({ label, about }) => [label, about])).toEqual([['lines', 'Regels'], ['of', 'Waarde'], ['align', 'Uitlijnen'], ['colour', 'Kleur'], ['part', 'Naam voor eigen CSS']]);
    expect(labels(inRow('<chart fi|/>'))).toEqual(['fill']);
    expect(at(inRow('<chart zz|/>')).found).toBeNull();
  });

  test('of the template, a face and a device it asks for too', () => {
    expect(itemsOf('<template | />').map(({ label, about }) => [label, about])).toEqual([['name', 'Naam van het sjabloon'], ['for', 'Voor welke tegels']]);
    expect(itemsOf('<template name="A" for="any"><slot | /></template>').map(({ label, about }) => [label, about])).toEqual([
      ['name', 'Naam in de tekst'], ['label', 'Wat het huis ziet'], ['for', 'Soort'], ['optional', 'Mag leeg blijven'],
    ]);
    expect(labels('<template name="A" for="any"><face |></template>')).toEqual(['size']);
    expect(at('<template name="A" for="any"><css |></template>').found).toBeNull();
  });

  test('has words for each of them', () => {
    for (const tag of [...BLOCK_KINDS, 'template', 'face', 'slot']) {
      const items = itemsOf(tag === 'template' ? '<template |' : `<template name="A" for="any"><${tag} |`);
      expect(items.map(({ label }) => label)).toEqual(Object.keys(propsOf(tag)!));
      expect(items.every(({ about }) => about !== '' && !about.startsWith('template'))).toBe(true);
    }
  });

  test('comes with its quotes and the caret between them, or by itself when it is a yes', () => {
    expect(taken(inRow('<text s|>a</text>'), 'size')).toBe(inRow('<text size="|">a</text>'));
    expect(taken(inRow('<chart f|/>'), 'fill')).toBe(inRow('<chart fill|/>'));
    // apart from what stands behind it
    expect(taken(inRow('<chart |size="s"/>'), 'fill')).toBe(inRow('<chart fill| size="s"/>'));
    expect(taken(inRow('<text |size="s"/>'), 'lines')).toBe(inRow('<text lines="|" size="s"/>'));
    // another name for one that is there
    expect(taken(inRow('<text si|="l">a</text>'), 'size')).toBe(inRow('<text size|="l">a</text>'));
    expect(taken(inRow('<text si|ze = "l">a</text>'), 'size')).toBe(inRow('<text size| = "l">a</text>'));
  });

  test('right behind another one only for who asks, with a space', () => {
    expect(at(inRow('<text size="l"|>a</text>')).found).toBeNull();
    expect(taken(inRow('<text size="l"|>a</text>'), 'lines', SENSOR, true)).toBe(inRow('<text size="l" lines="|">a</text>'));
    expect(at(inRow('<text size=|>a</text>')).found).toBeNull();
  });
});

describe('what a property says', () => {
  test('one of its words, with what that is', () => {
    const { found } = at(inRow('<text size="|">a</text>'));
    expect(found!.heading).toBe('Keuzes');
    expect(found!.items.map(({ label }) => label)).toEqual(['s', 'm', 'l', 'xl']);
    expect(itemsOf(inRow('<value unit="|"/>')).map(({ label, about }) => [label, about])).toEqual([['normal', 'Gewoon'], ['small', 'Klein'], ['none', 'Geen']]);
    expect(itemsOf(inRow('<image ratio="a|"/>')).map(({ about }) => about)).toEqual(['Zoals de foto']);
    expect(itemsOf(inRow('<name colour="a|"/>')).map(({ about }) => about)).toEqual(['Volgt de stand']);
    expect(itemsOf(inRow('<chart fill="|"/>')).map(({ label, about }) => [label, about])).toEqual([['true', 'Ja'], ['false', 'Nee']]);
    expect(labels(inRow('<name size="x|"/>'))).toEqual(['xl']);
  });

  test('every word that has a name has it here', () => {
    for (const kind of BLOCK_KINDS) {
      for (const [prop, rule] of Object.entries(blockRules(kind))) {
        if (rule.is !== 'option') continue;
        const abouts = itemsOf(inRow(`<${kind} ${prop}="|"`)).map(({ about }) => about);
        expect(abouts).toHaveLength(rule.options.length);
        expect(abouts.some((about) => about.startsWith('template'))).toBe(false);
      }
    }
  });

  test('takes the place of what is there, and one that is there has the others behind it', () => {
    expect(taken(inRow('<text size="|">a</text>'), 'l')).toBe(inRow('<text size="l"|>a</text>'));
    expect(labels(inRow('<text size="l|">a</text>'))).toEqual(['l', 's', 'm', 'xl']);
    expect(taken(inRow('<text align="ce|nter">a</text>'), 'center')).toBe(inRow('<text align="center"|>a</text>'));
    expect(taken(inRow("<text size='|'>a</text>"), 'l')).toBe(inRow("<text size='l'|>a</text>"));
  });

  test('also when nothing ends it yet', () => {
    expect(taken(inRow('<text size="|>a</text>'), 'l')).toBe(inRow('<text size="l"|>a</text>'));
    expect(taken(inRow('<name size="|/><value size="l"/>'), 'xl')).toBe(inRow('<name size="xl"|/><value size="l"/>'));
    expect(taken(inRow('<text size="x|\n'), 'xl')).toBe(inRow('<text size="xl"|\n'));
    expect(at(inRow('<text size="x\n|')).found).toBeNull();
  });

  test('the sizes of a face and the kinds of a template, more than one', () => {
    const text = (sizes: string, kinds = 'any'): string => `<template name="A" for="${kinds}"><face size="tall"/><face size="${sizes}"/></template>`;
    expect(itemsOf(text('|')).map(({ label, about }) => [label, about])).toEqual([['small', 'Klein'], ['wide', 'Breed'], ['large', 'Groot']]);
    expect(taken(text('small w|'), 'wide')).toBe(text('small wide|'));
    expect(labels(text('small |'))).toEqual(['wide', 'large']);
    expect(itemsOf(text('small', 'sensor c|')).map(({ label, about }) => [label, about])).toEqual([['climate', 'Klimaat'], ['cover', 'Zonwering'], ['charger', 'Laadpaal'], ['car', 'Auto'], ['cooking', 'Koken']]);
    expect(itemsOf(text('small', 'a|')).map(({ label, about }) => [label, about])).toEqual([['appliance', 'Huishoudelijk apparaat'], ['any', 'Elke andere soort']]);
    expect(labels(text('small', 'sensor |'))).not.toContain('sensor');
  });

  test('an icon, by its name or what it looks like', () => {
    expect(labels(inRow('<icon name="bol|"/>'))).toContain('bolt');
    expect(labels(inRow('<chip icon="slaap|">a</chip>'))).toContain('bed');
    expect(itemsOf(inRow('<icon name="|"/>')).length).toBeLessThanOrEqual(50);
    expect(itemsOf(inRow('<icon name="bed|"/>'))[0]).toMatchObject({ label: 'bed', about: 'slaapkamer bed' });
  });

  test('a photo or an icon of the house, whose names are given', () => {
    const files = { photo: ['car', 'camper'], icon: ['van'] };
    const facts = factsOf('sensor', { files });
    expect(labels(inRow('<image src="|"/>'), facts)).toEqual(['asset:car', 'asset:camper']);
    expect(labels(inRow('<image src="asset:cam|"/>'), facts)).toEqual(['asset:camper']);
    expect(labels(inRow('<image src="car|"/>'), facts)).toEqual(['asset:car']);
    expect(taken(inRow('<icon src="|"/>'), 'asset:van', facts)).toBe(inRow('<icon src="asset:van"|/>'));
    expect(at(inRow('<image src="|"/>')).found).toBeNull();
  });

  test('nothing where anything can stand', () => {
    for (const any of ['<name part="k|"/>', '<bar max="1|"/>', '<nothing size="|"/>', '<name nothing="|"/>']) expect(at(inRow(any)).found).toBeNull();
    expect(at('<template name="|" for="any"/>').found).toBeNull();
  });
});

describe('which value', () => {
  test('those of the device and of the devices that were given, with what they are now', () => {
    const { found } = at(inRow('<value of="|"/>'));
    expect(found!.heading).toBe('Wat je kunt invoegen');
    expect(found!.items.map(({ label, now }) => [label, now])).toEqual([
      ['value', '11,4 °C'], ['measure_temperature', '11,4 °C'], ['measure_humidity', '61%'], ['measure_pressure', expect.any(String)],
      ['outside', '7,5 °C'], ['outside.measure_temperature', '7,5 °C'], ['outside.alarm_motion', expect.any(String)],
    ]);
    expect(taken(inRow('<value of="measure_h|"/>'), 'measure_humidity')).toBe(inRow('<value of="measure_humidity"|/>'));
    expect(labels(inRow('<value of="outside.|"/>'))).toEqual(['outside.measure_temperature', 'outside.alarm_motion']);
  });

  test('of a device that the template asks for and nobody chose yet, its name', () => {
    const text = inFace('<value of="|"/>', { before: '<slot name="attic" label="Zolder"/><slot name="outside" label="Buiten"/>' });
    expect(itemsOf(text).filter(({ label }) => !label.includes('.')).map(({ label, about }) => [label, about]).slice(-2)).toEqual([['outside', 'Tuinhuis'], ['attic', 'Zolder']]);
  });

  test('for what draws a number the numbers', () => {
    for (const kind of ['chart', 'bar', 'ring']) expect(labels(inRow(`<${kind} of="outsi|"/>`))).toEqual(['outside', 'outside.measure_temperature']);
    expect(labels(inRow('<bar of="|"/>'), LAMP)).toEqual(['value', 'level', 'dim', 'outside', 'outside.measure_temperature']);
  });

  test('for a name, a state and an icon the devices', () => {
    for (const kind of ['name', 'state', 'icon']) expect(labels(inRow(`<${kind} of="|"/>`))).toEqual(['outside']);
  });

  test.each(['light', 'climate', 'guard', 'fan', 'cooking', 'car', 'sensor'] as const)('for what sets one those that can be set that way: %s', (kind) => {
    const facts = factsOf(kind);
    for (const control of ['slider', 'dial', 'toggle', 'buttons']) {
      for (const label of labels(inRow(`<${control} of="|"/>`), facts)) {
        expect(checkOn(readTemplate(inRow(`<${control} of="${label}"/>`)), { ...facts.on!, slots: {}, names: facts.scope.names() })).toEqual([]);
      }
    }
    if (kind === 'light') expect([labels(inRow('<dial of="|"/>'), facts), labels(inRow('<toggle of="|"/>'), facts)]).toEqual([['dim'], ['onoff']]);
    if (kind === 'sensor') expect(at(inRow('<dial of="|"/>'), facts).found).toBeNull();
    if (kind === 'guard') expect(at(inRow('<toggle of="|"/>'), facts).found).toBeNull();
  });

  test('without a device there is still what every tile says', () => {
    const facts = { ...SENSOR, on: undefined };
    expect(labels(inRow('<value of="v|"/>'), facts)).toEqual(['value']);
  });
});

describe('when it is shown', () => {
  /** What the language of values itself offers there, in the places of a condition. */
  const asCondition = (marked: string): Completion | null => complete(`{if ${marked.replace('|', '')}}`, 4 + marked.indexOf('|'), SENSOR.scope, t);

  test('names and ways to compare, as in a text with values', () => {
    for (const condition of ['|', 'mea|', 'measure_temperature |', 'measure_temperature > |', 'measure_temperature > 5 a|', 'not |', '(out|']) {
      const { found, text } = at(inRow(`<name when="${condition}"/>`));
      const asked = asCondition(condition)!;
      const front = text.indexOf('when="') + 6;
      expect(found!.from).toBe(asked.from - 4 + front);
      expect(found!.heading).toBe(asked.heading);
      expect(found!.items.map(({ now, about, label }) => [label, about, now])).toEqual(asked.items.filter(({ insert }) => insert !== '}').map(({ now, about, label }) => [label.replace('}', ''), about, now]));
      expect(found!.items.every(({ insert }) => !insert.includes('}'))).toBe(true);
    }
  });

  test('goes in its place, and the quotation marks stay around it', () => {
    expect(taken(inRow('<name when="mea|"/>'), 'measure_temperature')).toBe(inRow('<name when="measure_temperature |"/>'));
    expect(taken(inRow('<name when="measure_temperature |"/>'), '>')).toBe(inRow('<name when="measure_temperature > |"/>'));
    expect(taken(inRow('<name when="measure_temperature > |"/>'), '11,4')).toBe(inRow('<name when="measure_temperature > 11,4|"/>'));
    expect(taken(inRow('<name when="measure_temperature > |/>'), '11,4')).toBe(inRow('<name when="measure_temperature > 11,4|"/>'));
    expect(taken(inRow('<name when="mea| > 5 and active"/>'), 'measure_temperature')).toBe(inRow('<name when="measure_temperature |> 5 and active"/>'));
  });

  test('a word in quotes gets other ones around the condition', () => {
    const facts = factsOf('climate');
    const mode = facts.on!.device.capabilities.thermostat_mode!;
    const word = `"${mode.options[0]!.id}"`;
    const other = `"${mode.options[1]!.id}"`;
    expect(taken(inRow('<name when="active and thermostat_mode = |"/>'), word, facts)).toBe(inRow(`<name when='active and thermostat_mode = ${word}|'/>`));
    expect(taken(inRow('<name when="thermostat_mode = | and active" size="s"/>'), word, facts)).toBe(inRow(`<name when='thermostat_mode = ${word}| and active' size="s"/>`));
    expect(taken(inRow("<name when='thermostat_mode = |'/>"), other, facts)).toBe(inRow(`<name when='thermostat_mode = ${other}|'/>`));
    const { text, found } = at(inRow('<name when="thermostat_mode = |"/>'), facts);
    const item = found!.items[0]!;
    expect(readTemplate(text.slice(0, found!.from) + item.insert + text.slice(found!.to)).problems).toEqual([]);
  });
});

describe('a text with values', () => {
  test.each(['Nu {|', 'Nu {mea|', 'Nu {measure_temperature:|}', '{outside.|', '{if |}a{end}', '{if measure_temperature > |}a{end}', 'a|', ''])('gets what it gets anywhere else: %s', (marked) => {
    for (const force of [false, true]) {
      const text = marked.includes('|') ? marked : '|';
      const { found, text: whole } = at(inRow(`<text size="s">${text}</text><name/>`), SENSOR, force);
      const asked = complete(text.replace('|', ''), text.indexOf('|'), SENSOR.scope, t, force);
      const front = whole.indexOf('<text size="s">') + 15;
      expect(found).toEqual(asked && { ...asked, from: asked.from + front, to: asked.to + front });
    }
  });

  test('also in a pill, behind a comment and while nothing ends it', () => {
    expect(labels(inRow('<chip>{measure_h|</chip>'))).toEqual(['measure_humidity}', 'Apparaat kiezen…']);
    expect(taken(inRow('<text><!-- {a --> {measure_h|</text>'), 'measure_humidity}')).toBe(inRow('<text><!-- {a --> {measure_humidity}|</text>'));
    expect(taken(inRow('<text>{measure_h|\n<name/>'), 'measure_humidity}')).toBe(inRow('<text>{measure_humidity}|\n<name/>'));
    expect(at(inRow('{measure_h|')).found).toBeNull();
  });
});

describe('for who asks', () => {
  test('there is a list without the begin of a word', () => {
    expect(at(inRow('<icon/> |<name/>')).found).toBeNull();
    expect(labels(inRow('<icon/> |<name/>', 'sensor'), SENSOR, true)).toEqual(labels(inRow('<icon/> <|<name/>', 'sensor')));
    expect(taken(inRow('<icon/>|<name/>'), '<text>', SENSOR, true)).toBe(inRow('<icon/><text>|</text><name/>'));
    expect(labels(inRow('<text>a|</text>'), SENSOR, true)).toContain('{measure_temperature}');
    expect(labels('<template name="A" for="any">|</template>', SENSOR, true)).toContain('<face size="small">');
  });

  test('and nothing in CSS, in a comment and around the template', () => {
    const text = (css: string): string => inFace('<name/>', { before: css });
    for (const none of ['<css>::part(a) { | }</css>', '<css>|</css>', '<css>a <r|ow</css>', '<!-- | -->', '<!-- <| -->', '<!-- {| -->', '<!-- <row | -->']) {
      expect([at(text(none)).found, at(text(none), SENSOR, true).found]).toEqual([null, null]);
    }
    for (const none of ['| <template name="A" for="any"/>', '<template name="A" for="any"/> |', '<!-- a |', '|']) expect(at(none, SENSOR, true).found).toBeNull();
  });
});

test('no place of a text makes it fail, and what comes is always at the caret', () => {
  const text = inFace('<row gap="m"><!-- x --><text when="dim > 5" size=\'s\'>Nu {dim:0} {if dim < 5}a{end}</text><dial of="dim"><icon/></dial></row>', { before: '<slot name="a" label="A" optional/><css>a{}</css>' });
  for (let caret = 0; caret <= text.length; caret += 1) {
    for (const force of [false, true]) {
      for (const one of [text, text.slice(0, caret), `${text.slice(0, caret)}<${text.slice(caret)}`]) {
        const found = completeTemplate(one, caret, LAMP, force);
        if (found) expect(found.from <= caret && found.to >= caret && found.items.length > 0).toBe(true);
      }
    }
  }
});

describe('the values a kind of block can be about', () => {
  test('are the ones its text offers, with what they are called and what they are now', () => {
    for (const kind of BLOCK_KINDS) expect([kind, valueWords(kind, LAMP).map(({ word }) => word)]).toEqual([kind, labels(inRow(`<${kind} of="|"/>`, 'light'), LAMP)]);
    expect(valueWords('dial', LAMP)).toEqual([{ word: 'dim', about: 'dim', now: expect.stringMatching(/%$/) }]);
  });

  test('with those of a device it asks for, that has none yet', () => {
    const asked = [{ name: 'binnen', label: 'Binnen' }];
    expect(valueWords('name', SENSOR, asked)).toEqual([{ word: 'outside', about: 'Tuinhuis', now: '7,5 °C' }, { word: 'binnen', about: 'Binnen', now: '' }]);
    expect(valueWords('toggle', LAMP, asked).map(({ word }) => word)).toEqual(['onoff']);
  });
});
