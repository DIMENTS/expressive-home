import { describe, expect, test } from 'vitest';
import { readTemplate } from '../../src/templates/check';
import { hardToRead } from '../../src/templates/legible';
import { BUILT_IN } from '../../src/theme/look';
import { computeLook, styleOf } from '../../src/theme/styles';
import type { Mode } from '../../src/theme/types';
import { inFace } from '../helpers/template-texts';

const look = (mode: Mode, at = 0) => computeLook(styleOf(BUILT_IN[at]!), { seed: '#3b6939', mode, density: 'comfortable' }, false);
/** Every colour of a block the colour of the tile, so that all that is drawn is named. */
const gone = (mode: Mode): Record<string, string> => {
  const tokens = look(mode);
  return Object.fromEntries(Object.entries(tokens).map(([name, value]) => [name, /^--block-on-.*(fg|fill)$|^--dial-track-on$/.test(name) ? tokens['--tile-on-bg']! : /^--block-.*(fg|fill)$|^--dial-track-off$/.test(name) ? tokens['--tile-bg']! : value]));
};
const GONE = { light: gone('light'), dark: gone('dark') };
const facesOf = (blocks: string) => { const { template, problems } = readTemplate(inFace(blocks)); if (!template) throw new Error(problems.map(({ code }) => code).join()); return template; };
const drawnWith = (blocks: string, css = ''): string[] | null => { const hard = hardToRead(facesOf(blocks), css, GONE); return hard && [...new Set(hard.map(({ what }) => what))]; };

describe('the colours of a template', () => {
  test('are those of its letters and marks, off and on, by day and at night', () => {
    expect(drawnWith('<text colour="primary">a</text><chip colour="secondary">b</chip><value of="dim"/>')).toEqual(['primary', 'secondary', 'auto']);
    expect(hardToRead(facesOf('<name/>'), '', GONE)!.map(({ on, mode }) => [on, mode])).toEqual([[false, 'light'], [false, 'dark'], [true, 'light'], [true, 'dark']]);
  });

  test('of an icon in a ring are those of the disc it lies on, and the line of a ring has its own', () => {
    expect(drawnWith('<ring of="dim"><icon/></ring>')).toEqual(['auto']);
    expect(drawnWith('<stack colour="primary"><ring of="dim"><icon/></ring></stack>')).toEqual(['auto', 'primary']);
    expect(drawnWith('<icon colour="tertiary"/>')).toEqual(['tertiary']);
  });

  test('are not known on a photo, with CSS that colours them itself, or without anything that has one', () => {
    expect(drawnWith('<layer><image src="asset:meer"/><name/></layer>')).toBeNull();
    expect(drawnWith('<row><image src="asset:meer"/><name/></row>')).toEqual(['auto']);
    expect(drawnWith('<name/>', '[part~="block"]{gap:4px}\n[part~="block-name"]:hover{letter-spacing:.1em;color:red}')).toBeNull();
    expect(drawnWith('<name/>', '@keyframes k-w{from{opacity:.2}}')).toBeNull();
    expect(drawnWith('<name/>', '[part~="block"]{background-size:cover;border-radius:4px}')).toEqual(['auto']);
    expect(drawnWith('<toggle of="onoff"/>')).toBeNull();
  });

  test('are not known either when the photo lies deeper in what lies on top of each other', () => {
    expect(drawnWith('<layer><stack><image src="asset:meer"/></stack><name/></layer>')).toBeNull();
    expect(drawnWith('<layer><grid columns="2"><image src="asset:meer"/><image src="asset:duin"/></grid><name colour="primary"/></layer>')).toBeNull();
  });

  /** What is hard to read by day, with this CSS for all blocks at once. */
  const byDay = (blocks: string, own: string, looks = GONE): string[] => hardToRead(facesOf(blocks), `[part~="tpl"]{gap:4px;${own}}`, looks)!
    .filter(({ mode }) => mode === 'light').map(({ what, on }) => `${what} ${on ? 'on' : 'off'}`);
  const PLAIN = { light: look('light'), dark: look('dark') };
  const { '--tile-fg': ink, '--tile-on-fg': inkOn, '--tile-bg': paper } = look('light');

  test('count as the CSS says them for all blocks, not as it says them for some', () => {
    const own = `--block-primary-fg:${ink};--block-on-primary-fg:${inkOn}`;
    expect(byDay('<name colour="primary"/>', '')).toEqual(['primary off', 'primary on']);
    expect(byDay('<name colour="primary"/>', own)).toEqual([]);
    expect(byDay('<stack colour="primary"><name/></stack>', own)).toEqual([]);
    expect(byDay('<chip colour="primary">a</chip>', `--block-primary-fill:${paper};--block-primary-on-fill:${ink}`)).toEqual(['primary on']);
    expect(drawnWith('<name colour="primary"/>', `[part~="block"]{${own}}`)).toBeNull();
    expect(drawnWith('<name colour="primary"/>', `@media (min-width:1px){[part~="tpl"]{${own}}}`)).toBeNull();
  });

  test('stay as they are where the CSS says something that only counts above the blocks', () => {
    // the face has worked these out before its CSS begins, and the tile lies outside it
    for (const name of ['--block-auto-fg', '--block-muted-fg', '--c-primary', '--c-on-surface']) {
      expect([name, byDay('<name/><text size="s">a</text><text colour="primary">b</text>', `${name}:${paper}`, PLAIN)]).toEqual([name, []]);
    }
    expect(byDay('<name/><text colour="primary">b</text>', `--tile-bg:${ink};--tile-on-bg:${inkOn}`, PLAIN)).toEqual([]);
    expect(byDay('<chip>a</chip>', `--block-auto-fill:${ink};--block-auto-on-fill:${ink}`, PLAIN)).toEqual([]);
    // so nothing gets better by it either
    expect(byDay('<name/>', `--block-auto-fg:${ink};--block-on-auto-fg:${inkOn};--c-on-surface:${ink}`)).toEqual(['auto off', 'auto on']);
    expect(byDay('<text size="s">a</text>', `--block-muted-fg:${ink};--block-on-muted-fg:${inkOn}`)).toEqual(['muted off', 'muted on']);
  });

  test('of a block that asks for the quiet colour itself, and of the line of a ring, are those the CSS says', () => {
    const quiet = `--block-muted-fg:${ink};--block-on-muted-fg:${inkOn}`;
    expect(byDay('<text colour="muted">a</text>', quiet)).toEqual([]);
    expect(byDay('<stack colour="muted"><text size="s">a</text></stack>', quiet)).toEqual([]);
    expect(byDay('<text colour="muted">a</text><text size="s">b</text>', quiet)).toEqual(['muted off', 'muted on']);
    const plain = `--block-auto-fg:${ink};--block-on-auto-fg:${inkOn}`;
    expect(byDay('<ring of="dim"/>', plain)).toEqual([]);
    // what can be set lies over the face, and not in it
    expect(byDay('<dial of="dim" colour="primary"/>', `${plain};--block-primary-fg:${ink};--block-on-primary-fg:${inkOn};--dial-track-off:${ink};--dial-track-on:${inkOn}`))
      .toEqual(['dial off', 'dial on', 'primary off', 'primary on']);
  });

  test('that follow another one follow what the CSS says of that, and else what the look says', () => {
    const { '--c-primary': primary } = look('light');
    expect(primary).not.toBe(paper);
    expect(byDay('<text colour="primary">a</text>', '--block-primary-fg:var(--c-primary)')).toEqual(['primary on']);
    expect(byDay('<text colour="primary">a</text>', `--block-primary-fg:var(--c-primary);--c-primary:${paper}`)).toEqual(['primary off', 'primary on']);
    // of the look nothing follows it: that was worked out above it
    expect(byDay('<text colour="primary">a</text>', `--c-primary:${paper}`, { ...PLAIN, light: { ...PLAIN.light, '--block-primary-fg': 'var(--c-primary)' } })).toEqual([]);
  });

  test('are said once, however many blocks have them', () => {
    expect(byDay('<text colour="muted">a</text><text size="s">b</text>', '')).toEqual(['muted off', 'muted on']);
  });

  test('are all easy to read in every theme of the dashboard itself', () => {
    const roles = ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'];
    const every = facesOf(`${roles.map((role) => `<text colour="${role}">a</text><chip colour="${role}">b</chip>`).join('')}<dial of="dim"/>`);
    BUILT_IN.forEach((_, at) => { expect([at, hardToRead(every, '', { light: look('light', at), dark: look('dark', at) })]).toEqual([at, []]); });
  });
});
