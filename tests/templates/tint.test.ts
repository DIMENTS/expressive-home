import { describe, expect, test } from 'vitest';
import { t } from '../../src/i18n';
import { readMarkup, type MarkupNode } from '../../src/templates/markup';
import { STARTERS, starterText } from '../../src/templates/starters';
import { tint, type TintKind } from '../../src/templates/tint';
import { busyFor } from '../helpers/busy-for';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

const joined = (text: string): string => tint(text).map((line) => line.map((piece) => piece.text).join('')).join('\n');
/** The pieces that are something, as `kind:text`. */
const seen = (text: string): string[] => tint(text).flat().flatMap(({ kind, text: said }) => (kind === null ? [] : [`${kind}:${said}`]));
const allOf = (text: string, kind: TintKind): string[] => seen(text).flatMap((one) => (one.startsWith(`${kind}:`) ? [one.slice(kind.length + 1)] : []));

const FULL = '<!-- Mine -->\n<template name="A" for="sensor climate">\n  <css>::part(kop) { color: red; }\n  /* <row> {x} */</css>\n  <slot name="outside" label="Buiten" optional/>\n'
  + '  <face size="small"><text size="s" when="dim &lt; 5">Nu {dim:0}, {{ of }} {if dim < 50}laag{end}<!-- {no} --></text>\n    <value/>{none}</face>\n</template>';

describe('what every piece of a template is', () => {
  test('tags, properties, what they say, values, comments and CSS', () => {
    expect(seen(FULL)).toEqual([
      'comment:<!-- Mine -->',
      'tag:<template', 'prop:name', 'string:"A"', 'prop:for', 'string:"sensor climate"', 'tag:>',
      'tag:<css', 'tag:>', 'css:::part(kop) { color: red; }', 'css:  /* <row> {x} */', 'tag:</css>',
      'tag:<slot', 'prop:name', 'string:"outside"', 'prop:label', 'string:"Buiten"', 'prop:optional', 'tag:/>',
      'tag:<face', 'prop:size', 'string:"small"', 'tag:>',
      'tag:<text', 'prop:size', 'string:"s"', 'prop:when', 'string:"dim &lt; 5"', 'tag:>', 'value:{dim:0}', 'value:{if dim < 50}', 'value:{end}', 'comment:<!-- {no} -->', 'tag:</text>',
      'tag:<value', 'tag:/>', 'tag:</face>', 'tag:</template>',
    ]);
  });

  test('line by line, and all of it is the text', () => {
    const lines = tint(FULL);
    expect(lines).toHaveLength(FULL.split('\n').length);
    expect(lines.map((line) => line.map((piece) => piece.text).join(''))).toEqual(FULL.split('\n'));
    expect(tint('')).toEqual([[]]);
    expect(tint('a\n\nb')).toEqual([[{ kind: null, text: 'a' }], [], [{ kind: null, text: 'b' }]]);
  });

  test('something over more than one line is so on each', () => {
    expect(tint('<!-- a\nb -->')).toEqual([[{ kind: 'comment', text: '<!-- a' }], [{ kind: 'comment', text: 'b -->' }]]);
  });

  test.each(STARTERS.map(({ id }) => id))('the same tags as those that are read: %s', (id) => {
    const text = starterText(id, t, 'asset:auto')!;
    const heads: string[] = [];
    const walk = (node: MarkupNode): void => { if (node.type === 'tag') { heads.push(`<${node.tag}`); node.children.forEach(walk); } };
    walk(readMarkup(text).root!);
    expect(allOf(text, 'tag').filter((tag) => /^<\w/.test(tag))).toEqual(heads);
    expect(joined(text)).toBe(text);
  });
});

describe('a text with mistakes', () => {
  test('what does not end does not take the rest along, but a comment and CSS', () => {
    expect(allOf(inFace('<name size="s/><value size="l"/>'), 'string')).toEqual(['"Proef"', '"any"', '"small"', '"s', '"l"']);
    expect(allOf(inFace('<text>{dim</text><name/>'), 'value')).toEqual([]);
    expect(allOf(inFace('<text>{dim</text><name/>'), 'tag')).toContain('<name');
    expect(allOf('<row <name/>', 'tag')).toEqual(['<row', '<name', '/>']);
    expect(seen('<name/><!-- a <row/>')).toEqual(['tag:<name', 'tag:/>', 'comment:<!-- a <row/>']);
    expect(seen('<css>a <row/>')).toEqual(['tag:<css', 'tag:>', 'css:a <row/>']);
  });

  test('a sign by itself is a sign, and a value without quotes is one', () => {
    expect(seen('<text>a < b & {dim}</text>')).toEqual(['tag:<text', 'tag:>', 'value:{dim}', 'tag:</text>']);
    expect(seen('<name size=s =x "y" />')).toEqual(['tag:<name', 'prop:size', 'string:s', 'tag:/>']);
    expect(seen('<name size=“s” part=\'a"b\'/>')).toEqual(['tag:<name', 'prop:size', 'string:“s”', 'prop:part', 'string:\'a"b\'', 'tag:/>']);
  });

  test('is all there wherever it is cut off, and with any sign in it', () => {
    for (let at = 0; at <= FULL.length; at += 1) {
      for (const text of [FULL.slice(0, at), FULL.slice(at), ...['<', '"', '{', '}', '-->', '</', '\n'].map((sign) => FULL.slice(0, at) + sign + FULL.slice(at))]) {
        if (joined(text) !== text) expect(joined(text)).toBe(text);
      }
    }
  });

  test.each([
    ['a long template', ROUND_DIMMER.replace('<name/>', '<text size="s">{if dim > 50}hoog{else}laag{end}</text><name/>'.repeat(230))],
    ['only the begin of tags', '<row '.repeat(3300)], ['only quotes', `<row ${'"'.repeat(16_000)}`], ['only braces', `<text>${'{'.repeat(16_000)}`], ['one long value', `<text>{${'a'.repeat(16_000)}`],
    ['only comments that do not end', '<!-'.repeat(5400)], ['CSS that does not end', '<css>'.repeat(3200)], ['quotes that do not end', '<a b=\'x" '.repeat(1800)], ['spaces', `<row${' '.repeat(16_000)}`],
  ])('16 kB is done in no time: %s', (_what, text) => {
    const long = text.slice(0, 16_384);
    expect(joined(long)).toBe(long);
    expect(busyFor(() => tint(long), 10, 20)).toBeLessThan(10);
  });
});
