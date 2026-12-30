import { describe, expect, test } from 'vitest';
import { templateAssets } from '../../src/templates/assets';
import { readTemplate } from '../../src/templates/check';
import { STARTERS, starterText } from '../../src/templates/starters';
import { createTranslate } from '../../src/i18n';
import { renamedAssets } from '../../src/theme/theme-assets';
import { inFace } from '../helpers/template-texts';

const styled = (css: string): string => inFace('<name/>', { before: `<css>${css}</css>` });

describe('the files a template names', () => {
  test('are its photos and its icons, and what its CSS draws, each once', () => {
    const text = inFace('<layer><image src="asset:avondmeer"/><icon src="asset:kachel"/><icon name="bolt"/><image src="asset:avondmeer" fit="contain"/></layer>', { before: '<css>tpl { background: url("asset:zon") } icon { mask-image: url(asset:kachel) }</css>' });
    expect(templateAssets(text)).toEqual(['zon', 'kachel', 'avondmeer']);
    expect(templateAssets(inFace('<name/><icon name="bolt"/>'))).toEqual([]);
  });

  test.each([
    ['a tag that is not closed', '<template name="Proef" for="any"><face size="small"><image src="asset:auto"/>'],
    ['a block there is not', inFace('<nowhere src="asset:auto"/>')],
    ['a quotation mark that is missing', '<template name="Proef" for="any"><face size="small"><image src="asset:auto/></face></template>'],
    ['curly quotation marks', inFace('<image src=“asset:auto”/>')],
    ['a property at the wrong block', inFace('<name src="asset:auto"/>')],
    ['no face at all', '<template name="Proef" for="any"><!-- <image src="asset:auto"/> --></template>'],
    ['CSS that stops halfway', '<template name="Proef" for="any"><css>tpl { background: url("asset:auto'],
  ])('count in a text with %s as well: what was thrown away would be missed as soon as somebody mends it', (_what, text) => {
    expect(templateAssets(text)).toEqual(['auto']);
  });

  test('count in its CSS however that writes them, whatever stands in the rest of the text', () => {
    expect(templateAssets(styled('tpl { background: url("\\61sset:auto") }'))).toEqual(['auto']);
    const quoted = `<template name="Noor's tegel" for="any"><css>tpl { background: url("\\61sset:auto") }</css><face size="small"><text>it's "{name}</text></face></template>`;
    expect(templateAssets(quoted)).toEqual(['auto']);
    expect(templateAssets(quoted.replace('</css><face', '<face'))).toEqual(['auto']);
  });

  test('are that of a template to start from with a photo of the house in it', () => {
    const t = createTranslate('nl');
    const named = STARTERS.map(({ id }) => templateAssets(starterText(id, t, 'asset:auto')!));
    expect(named.filter((files) => files.length > 0)).toEqual([['auto']]);
    expect(STARTERS.flatMap(({ id }) => templateAssets(starterText(id, t)!))).toEqual([]);
  });
});

test('another name for a file changes that name alone, and leaves every other sign as it was typed', () => {
  const text = `<!-- asset:meer hoort hier -->\n<template  name="Meer" for="any" >\n\t<css>tpl { background: url( 'asset:meer' ) } /* asset:meerkat */</css>
  <face size="small"><image   src="asset:meer"/><icon src='asset:meer-2'/><text>{name} aan zee</text></face></template>\n`;
  const next = renamedAssets(text, ['meer', 'plas'], 'avondmeer');
  expect(next).toBe(text.replace('asset:meer hoort', 'asset:avondmeer hoort').replace("'asset:meer'", "'asset:avondmeer'").replace('"asset:meer"', '"asset:avondmeer"'));
  expect(templateAssets(next)).toEqual(['avondmeer', 'meerkat', 'meer-2']);
  expect(readTemplate(next).template?.name).toBe('Meer');
  expect(renamedAssets(text, ['zee'], 'avondmeer')).toBe(text);
});
