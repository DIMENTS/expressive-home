import { describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../src/i18n/index';
import { readTemplate } from '../../src/templates/check';
import { createTemplateSheets, linesOf, partsOf, sayCssProblem, templateCss, type TemplateCssOptions } from '../../src/templates/css';
import { BLOCK_KINDS } from '../../src/templates/types';
import { NAMED_ASSETS } from '../../src/theme/css/sanitize';
import { BUILT_IN } from '../../src/theme/look';
import { computeLook, styleOf } from '../../src/theme/styles';

const look = (mode: 'light' | 'dark') => computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode, density: 'comfortable' }, false);
const looks = [look('light'), look('dark')];
const [light, dark] = looks.map((tokens) => tokens['--c-error-container']!) as [string, string];

/** A template with a named text in a row, a dial and this CSS, from its third line on. */
const withCss = (css: string): string => `<template name="Proef" for="light">
  <face size="small"><row part="rij"><text part="kop">Hoi</text><dial/></row><name part="kop"/></face>
  <css>${css}</css>
</template>`;
const read = (css: string) => {
  const own = readTemplate(withCss(css));
  expect(own.problems.filter(({ level }) => level === 'error')).toEqual([]);
  return own;
};
const cssOf = (css: string, more: Partial<TemplateCssOptions> = {}) => {
  const { template, markup } = read(css);
  return templateCss(template!.css, partsOf(template!), { list: 'wide', prefix: 'tpl-a', looks, line: linesOf(markup), ...more });
};
const said = (css: string, more?: Partial<TemplateCssOptions>) => cssOf(css, more).problems.map(({ line, kind }) => [line, kind]);

describe('the names in a template', () => {
  test('are its own and the fixed ones of what it uses, each with the kinds of blocks it is on', () => {
    expect(new Map([...partsOf(read('').template!)].map(([name, kinds]) => [name, [...kinds].sort()]))).toEqual(new Map([
      ['tpl', ['tpl']], ['block', ['block-dial', 'block-name', 'block-row', 'block-text']], ['block-row', ['block-row']], ['rij', ['block-row']], ['block-text', ['block-text']],
      ['kop', ['block-name', 'block-text']], ['block-dial', ['block-dial']], ['block-name', ['block-name']],
    ]));
  });

  test('of every face, and of what is in a block', () => {
    const { template } = readTemplate('<template name="A" for="any"><face size="small"><ring of="dim"><icon part="teken"/></ring></face><face size="wide"><layer><text part="onder">x</text></layer></face></template>');
    expect([...partsOf(template!).keys()].sort()).toEqual(['block', 'block-icon', 'block-layer', 'block-ring', 'block-text', 'onder', 'teken', 'tpl']);
  });
});

describe('the CSS of a template', () => {
  test('reaches its own blocks', () => {
    expect(cssOf('::part(kop) { color: red }')).toEqual({ css: '[part~="kop"]{color:red}', problems: [] });
    expect(cssOf('::part(tpl) { display: grid } ::part(block-dial) { margin: 4px }').css).toBe('[part~="tpl"]{display:grid}\n[part~="block-dial"]{margin:4px}');
    expect(cssOf('')).toEqual({ css: '', problems: [] });
  });

  test('and says of the rest on which line of the template it stands', () => {
    expect(said('\n::part(kop) { color: red }\n::part(weg) { color: red }\n::part(tile) { color: red }\n:host { color: red }\n::part(kop) { position: fixed }\n')).toEqual([[5, 'selector'], [6, 'selector'], [7, 'selector'], [8, 'never-inside']]);
    expect(said('::part(weg) { color: red }')).toEqual([[3, 'selector']]);
    const { template, markup } = readTemplate('<template name="A" for="any">\n<css>::part(tpl) { color: red }\n</css>\n<face size="small"><name/></face>\n<css>\n::part(weg) { color: red }</css></template>');
    expect(templateCss(template!.css, partsOf(template!), { list: 'wide', prefix: 'a', looks, line: linesOf(markup) }).problems.map(({ line }) => line)).toEqual([6]);
    // without a template around it: its own lines
    expect(templateCss('\n::part(weg) { color: red }', new Map(), { list: 'wide', prefix: 'a', looks }).problems.map(({ line }) => line)).toEqual([2]);
  });

  test('comes to nothing when it hides everything and paints it green', () => {
    expect(cssOf('* { display: none !important; background: green !important }').css).toBe('');
  });

  test('of somebody else only does what the narrow list has, until it is allowed', () => {
    const css = '::part(kop) { color: #fff; display: none; filter: blur(2px) }';
    expect(cssOf(css, { list: 'narrow' }).css).toBe('[part~="kop"]{color:#fff}');
    expect(said(css, { list: 'narrow' })).toEqual([[3, 'not-allowed'], [3, 'not-allowed']]);
    expect(cssOf(css)).toEqual({ css: '[part~="kop"]{color:#fff}\n[part~="kop"]{display:none}\n[part~="kop"]{filter:blur(2px)}', problems: [] });
  });

  test('keeps its motions apart from those of another template', () => {
    const css = '@keyframes draai { to { rotate: 1turn } } ::part(kop) { animation: draai 2s 3 }';
    const [one, other] = ['tpl-a', 'tpl-b'].map((prefix) => cssOf(css, { prefix }).css) as [string, string];
    expect(one).toContain('@keyframes tpl-a_draai{');
    expect(one).toContain('animation:tpl-a_draai 2s 3');
    expect(other).toBe(one.replaceAll('tpl-a_', 'tpl-b_'));
  });

  test('leaves out glass, filters and what keeps moving on a device that draws sparingly', () => {
    const css = '@keyframes draai { to { rotate: 1turn } } ::part(kop) { color: #fff; animation: draai 2s infinite; filter: blur(2px) }';
    expect(cssOf(css).css).toMatch(/infinite.*filter|filter.*infinite/s);
    const calm = cssOf(css, { calm: true }).css;
    expect(calm).toContain('[part~="kop"]{color:#fff}');
    expect(calm).not.toMatch(/animation|filter/);
    expect(cssOf('::part(kop) { backdrop-filter: blur(4px) }', { calm: true }).css).toBe('[part~="kop"]{background:var(--_bg,var(--tile-bg))}');
  });

  test('can lay a file of the house in a decoration, and says so when it is not there', () => {
    const css = '::part(kop)::before { content: ""; background-image: url("asset:strand") }';
    expect(said(css)).toEqual([[3, 'asset']]);
    expect(cssOf(css, { assets: NAMED_ASSETS })).toMatchObject({ css: expect.stringContaining('url("asset:strand")'), problems: [] });
  });
});

describe('CSS that makes a block look like an alarm', () => {
  test('counts for nothing at all, in light and in dark, and says so once', () => {
    for (const css of [`::part(rij) { color: #fff }\n::part(kop) { background: ${light} }`, `::part(kop) { background: ${dark} }`, `::part(rij) { --c-primary-container: ${light} } ::part(kop) { background: var(--c-primary-container) }`]) {
      for (const list of ['wide', 'narrow'] as const) {
        const out = cssOf(css, { list });
        expect([css, list, out.css, out.problems.filter(({ kind }) => kind === 'alarm')]).toEqual([css, list, '', [{ kind: 'alarm', line: 3, detail: '' }]]);
      }
    }
    expect(cssOf(`::part(kop) { background: ${light} }`, { looks: [looks[1]!] }).css).not.toBe('');
  });

  test('also a bar, which is filled in the colour of its letters', () => {
    const { template } = readTemplate('<template name="A" for="light"><face size="small"><stack part="om"><name part="kop"/><bar of="dim" min="-1" max="0" part="vol"/></stack></face></template>');
    const kinds = (css: string, list: 'wide' | 'narrow') => templateCss(css, partsOf(template!), { list, prefix: 'a', looks });
    for (const css of [`::part(block-bar) { color: ${light}; position: absolute; inset: -40px; width: 900px; height: 400px; border-radius: 0 }`, `::part(vol) { color: ${dark} }`, `::part(tpl) { color: ${light} } ::part(block-bar) { height: 400px }`, `::part(om) { color: ${light} }`]) {
      for (const list of ['wide', 'narrow'] as const) expect([css, list, kinds(css, list).css, kinds(css, list).problems[0]?.kind]).toEqual([css, list, '', 'alarm']);
    }
    expect(kinds(`::part(kop) { color: ${light} }`, 'wide')).toEqual({ css: `[part~="kop"]{color:${light}}`, problems: [] });
  });

  test('also with the colours of a file', () => {
    const css = '::part(kop)::before { content: ""; background-image: url("asset:rood") }';
    const pictures = (name: string) => (name === 'rood' ? ['#204060', light] : []);
    expect(cssOf(css, { assets: NAMED_ASSETS, pictures }).css).toBe('');
    expect(cssOf(css, { assets: NAMED_ASSETS }).css).not.toBe('');
  });

  test('is told in words, as is everything else', () => {
    const t = createTranslate('nl');
    const words = (css: string) => cssOf(css).problems.map((problem) => sayCssProblem(problem, t));
    expect(words(`::part(kop) { background: ${light} }`)).toEqual([t('template.alarm')]);
    // letters of the house are only there for the CSS of a theme
    for (const more of [{}, { assets: NAMED_ASSETS }, { assets: NAMED_ASSETS, list: 'narrow' as const }]) {
      const { css, problems } = cssOf('::part(kop) { font-family: "asset:retro", serif; color: #fff }', more);
      expect([css, problems.map((problem) => sayCssProblem(problem, t))]).toEqual(['[part~="kop"]{color:#fff}', ['Regel 3: asset:retro, een lettertype uit Bestanden kan in een sjabloon nog niet']]);
    }
    expect(words('::part(weg) { color: red }')).toEqual([t('css.line', { line: 3, detail: '::part(weg)', reason: t('css.reason.selector') })]);
  });
});

describe('the sheets of templates', () => {
  const made = () => {
    const sheets: { text: string; replaceSync: (text: string) => void }[] = [];
    const make = vi.fn(() => {
      const sheet = { text: '', replaceSync: (text: string) => { if (text === 'stuk') throw new Error('no'); sheet.text = text; } };
      sheets.push(sheet);
      return sheet as unknown as CSSStyleSheet;
    });
    return { make, sheets };
  };

  test('are one for every tile with the same version', () => {
    const { make, sheets } = made();
    const own = createTemplateSheets(make);
    const first = own.of('tpl-a 1', 'a{}');
    expect(first).toBe(sheets[0]);
    expect(sheets[0]!.text).toBe('a{}');
    for (let at = 0; at < 100; at += 1) expect(own.of('tpl-a 1', 'a{}')).toBe(first);
    expect(own.of('tpl-b 1', 'a{}')).not.toBe(first);
    expect(make).toHaveBeenCalledTimes(2);
  });

  test('are none without CSS, and none where a browser cannot make one', () => {
    const { make } = made();
    const own = createTemplateSheets(make);
    expect([own.of('tpl-a 1', ''), own.of('tpl-a 1', ' \n')]).toEqual([null, null]);
    expect(make).not.toHaveBeenCalled();
    expect(own.of('tpl-a 1', 'stuk')).toBeNull();
    expect(createTemplateSheets(() => { throw new TypeError('no'); }).of('tpl-a 1', 'a{}')).toBeNull();
  });

  test('of a version that is not asked for any more are let go in the end', () => {
    const { make } = made();
    const own = createTemplateSheets(make);
    const first = own.of('tpl-a 1', 'a{}');
    const stays = own.of('tpl-b 1', 'a{}');
    for (let rev = 2; rev < 200; rev += 1) { own.of(`tpl-a ${rev}`, 'a{}'); expect(own.of('tpl-b 1', 'a{}')).toBe(stays); }
    expect(own.of('tpl-a 1', 'a{}')).not.toBe(first);
  });
});

test('every kind of block has a name for CSS', async () => {
  const { BLOCK_PARTS } = await import('../../src/theme/css/parts');
  expect([...BLOCK_PARTS]).toEqual(BLOCK_KINDS.map((kind) => `block-${kind}`));
});
