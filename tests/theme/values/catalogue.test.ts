import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { en } from '../../../src/i18n/en';
import { nl } from '../../../src/i18n/nl';
import { BASE_COMPONENTS, PROTECTED_NAMES, isProtectedName } from '../../../src/theme/bases';
import { KNOB_VALUES, RUSTIG_KNOBS, type Knobs } from '../../../src/theme/look';
import { knobComponents, knobSystem } from '../../../src/theme/knobs';
import { ownLayers } from '../../../src/theme/own-values';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { CATALOGUE, GROUPS, LISTED_NAMES, entryOf, kindOf } from '../../../src/theme/values/catalogue';
import { checkValue } from '../../../src/theme/values/kinds';

test('the catalogue knows every value of the dashboard, once', () => {
  const names = CATALOGUE.map((entry) => entry.name);
  expect(new Set(names).size).toBe(names.length);
  for (const name of [...Object.keys(rustigExpressive.system), ...Object.keys(rustigExpressive.components), ...Object.keys(rustigExpressive.density.phone)]) {
    expect(names).toContain(name);
  }
  expect(names.filter((name) => name.startsWith('c-'))).toHaveLength(29);
});

test('the list holds about 160 names, none of them fixed, each with words in both languages', () => {
  expect(LISTED_NAMES.length).toBeGreaterThanOrEqual(140);
  expect(LISTED_NAMES.length).toBeLessThanOrEqual(170);
  const texts = [nl, en] as Record<string, string>[];
  for (const name of LISTED_NAMES) {
    const entry = entryOf(name)!;
    expect([name, entry.listed, entry.kind.kind === 'fixed']).toEqual([name, true, false]);
    for (const language of texts) {
      expect([name, typeof language[`values.part.${entry.words![0]}`]]).toEqual([name, 'string']);
      expect([name, typeof language[`values.role.${entry.words![1]}`]]).toEqual([name, 'string']);
    }
  }
  for (const group of GROUPS) for (const language of texts) expect([group, typeof language[`values.group.${group}`]]).toEqual([group, 'string']);
});

test('nothing protected, no error or attention role and nothing against burn-in can be set', () => {
  for (const name of [...PROTECTED_NAMES.map((full) => full.slice(2)), 'c-error', 'c-on-error', 'c-error-container', 'c-on-error-container', 'c-warn', 'c-on-warn', 'c-warn-container', 'c-on-warn-container', 'rest-night-shift-x', 'rest-night-shift-y', 'motion-drift', 'ramp-hue', 'ramp-temperature', 'rest-warn-bg', 'rest-warn-fg']) {
    expect([name, entryOf(name)?.kind.kind ?? 'fixed']).toEqual([name, 'fixed']);
  }
});

test('the room beside a name for its button and the time a living colour takes are the dashboard’s own', () => {
  expect(entryOf('tile-more-room')).toMatchObject({ kind: { kind: 'fixed' }, group: 'tiles', listed: false });
  expect(entryOf('motion-live')).toMatchObject({ kind: { kind: 'fixed' }, group: 'motion', listed: false });
});

test('no theme sets a name that starts with live-: the dashboard says there what follows the house', () => {
  for (const name of ['live-lamp', 'live-lamp-woonkamer', 'live-']) {
    expect([name, isProtectedName(`--${name}`), kindOf(name, '#ff8800', [], {}).kind, entryOf(name)]).toEqual([name, true, 'fixed', undefined]);
    expect(ownLayers({ both: { [name]: '#ff8800' } }, 'light').components).toEqual({});
  }
  for (const name of PROTECTED_NAMES) expect([name, isProtectedName(name)]).toEqual([name, true]);
  for (const name of ['--tile-bg', '--c-primary', '--alive-lamp', '--live', 'live-lamp', '']) expect([name, isProtectedName(name)]).toEqual([name, false]);
});

test('a value referring to a density value is not set on its own, the density value is', () => {
  expect(entryOf('tile-pad')!.kind.kind).toBe('fixed');
  expect(entryOf('density-tile-pad')!.kind.kind).toBe('sizes');
});

test('every text the built-in styles and their knobs write is accepted by its own kind', () => {
  const written: [string, string][] = [];
  const add = (values: Record<string, string>): void => { for (const entry of Object.entries(values)) written.push(entry); };
  add(rustigExpressive.system);
  add(rustigExpressive.components);
  for (const density of Object.values(rustigExpressive.density)) add(density);
  for (const values of Object.values(BASE_COMPONENTS)) add(values);
  for (const knob of Object.keys(KNOB_VALUES) as (keyof Knobs)[]) {
    for (const value of KNOB_VALUES[knob]) {
      const knobs = { ...RUSTIG_KNOBS, [knob]: value } as Knobs;
      add(knobSystem(knobs));
      add(knobComponents(knobs));
    }
  }
  for (const [name, value] of written) {
    const entry = entryOf(name)!;
    if (entry.kind.kind === 'fixed') continue;
    expect([name, checkValue(entry.kind, value)]).toEqual([name, value]);
  }
});

test('the ranges hold the large and small values Rustig has itself', () => {
  expect(checkValue(entryOf('page-max-width')!.kind, '1560px')).toBe('1560px');
  expect(checkValue(entryOf('sheet-width')!.kind, '420px')).toBe('420px');
  expect(checkValue(entryOf('connect-art-offset')!.kind, '-56px')).toBe('-56px');
  expect(checkValue(entryOf('rest-pad-x')!.kind, '64')).toBe('64');
  expect(checkValue(entryOf('motion-wave')!.kind, '1.8s')).toBe('1.8s');
  expect(checkValue(entryOf('press-scale')!.kind, '0.5')).toBeNull();
});

test('the groups of names', () => {
  expect(entryOf('c-primary')!.group).toBe('colour');
  expect(entryOf('tile-on-bg')!.group).toBe('tiles');
  expect(entryOf('section-hero-bg')!.group).toBe('hero');
  expect(entryOf('density-tile-pad')!.group).toBe('space');
  expect(entryOf('chart-line')!.group).toBe('charts');
  expect(entryOf('button-filled-bg')!.group).toBe('buttons');
  expect(entryOf('popup-scrim')!.group).toBe('sheets');
  expect(entryOf('box-veil-bg')!.group).toBe('tiles');
  expect(entryOf('swipe-label-bg')!.group).toBe('other');
  expect(entryOf('plan-room')!.group).toBe('plan');
});

test('the sizes of a pop-up are the dashboard’s own', () => {
  expect(entryOf('popup-max-width')).toMatchObject({ kind: { kind: 'fixed' }, group: 'sheets', listed: false });
});

test('of a free box only how far in the real state starts can be set, up to half the tile', () => {
  const inset = entryOf('box-state-inset')!;
  expect(inset).toMatchObject({ listed: true, group: 'tiles', words: ['box-state', 'inset'] });
  for (const text of ['0%', '12.5%', '50%']) expect([text, checkValue(inset.kind, text)]).toEqual([text, text]);
  for (const text of ['51%', '-1%', '20px']) expect([text, checkValue(inset.kind, text)]).toEqual([text, null]);
  const others = CATALOGUE.filter((entry) => entry.name.startsWith('box-') && entry.name !== 'box-state-inset');
  expect(others).toHaveLength(25);
  expect(others.filter((entry) => entry.kind.kind !== 'fixed' || entry.listed)).toEqual([]);
});

test('the empty base writes its own values with kinds that hold them, so any theme can choose them', () => {
  expect(checkValue(entryOf('hero-wave-scale')!.kind, '0')).toBe('0');
  expect(checkValue(entryOf('font-family')!.kind, 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", sans-serif')).not.toBeNull();
  expect(checkValue(entryOf('shape-xl')!.kind, '0px')).toBe('0px');
});

test('the photo behind the page is a file of the house by its name, or none: never an address', () => {
  const photo = entryOf('page-photo')!;
  expect(photo).toMatchObject({ kind: { kind: 'asset' }, listed: true, group: 'bar', words: ['page', 'photo'] });
  for (const text of ['none', 'asset:avondmeer', 'asset:img-2041']) expect([text, checkValue(photo.kind, text)]).toEqual([text, text]);
  expect(checkValue(photo.kind, ' asset:avondmeer ')).toBe('asset:avondmeer');
  for (const text of ['asset:Avond', 'asset:', 'asset:../avond', 'asset:avond meer', 'asset:avondmeer)', 'avondmeer', 'url(x)', 'url("asset:avondmeer")', 'data:image/png;base64,AAAA', 'https://example.com/a.png', '']) {
    expect([text, checkValue(photo.kind, text)]).toEqual([text, null]);
  }
});

test('the veil over that photo is measured, or chosen up to 90%', () => {
  const veil = entryOf('page-veil')!;
  expect(veil).toMatchObject({ kind: { kind: 'size', unit: '%', min: 0, max: 90 }, listed: true, group: 'bar', words: ['page', 'veil'] });
  for (const text of ['auto', '0%', '34%', '90%']) expect([text, checkValue(veil.kind, text)]).toEqual([text, text]);
  for (const text of ['91%', '-1%', '34px', '34', 'none']) expect([text, checkValue(veil.kind, text)]).toEqual([text, null]);
});

test('the windows of files and albums, the veil and the photo frame are the dashboard’s own', () => {
  const groups = { files: 'sheets', veil: 'sheets', album: 'sheets', photo: 'bar', frame: 'rest' } as const;
  for (const [start, group] of Object.entries(groups)) {
    const own = CATALOGUE.filter((entry) => entry.name.startsWith(`${start}-`));
    expect([start, own.length > 0]).toEqual([start, true]);
    for (const entry of own) expect([entry.name, entry.kind.kind, entry.listed, entry.group]).toEqual([entry.name, 'fixed', false, group]);
  }
});

/** Whether a style of the page is drawn with this value. */
const drawn = (name: string): boolean => readdirSync('src/ui', { recursive: true }).map(String).some((path) => path.endsWith('.ts') && readFileSync(`src/ui/${path}`, 'utf8').includes(`var(--${name}`));

test('the font of headings and large numbers can be none of its own, or any font there is; it is on the list once they are drawn in it, never before', () => {
  const display = entryOf('font-display')!;
  expect(display).toMatchObject({ kind: { kind: 'letter' }, group: 'letter' });
  // whoever chooses one sees it change
  expect([drawn('font-family'), entryOf('font-family')!.listed]).toEqual([true, true]);
  expect(display.listed).toBe(drawn('font-display'));
  const fonts = (entryOf('font-family')!.kind as { also: readonly string[] }).also;
  expect(fonts.length).toBeGreaterThan(2);
  expect((display.kind as { also: readonly string[] }).also).toEqual(['initial', ...fonts]);
  for (const text of ['initial', ...fonts]) expect([text, checkValue(display.kind, text)]).toEqual([text, text]);
  for (const text of ['Comic Sans', 'inherit', '', 'url(x)']) expect([text, checkValue(display.kind, text)]).toEqual([text, null]);
  // the text always has a font of its own
  expect(checkValue(entryOf('font-family')!.kind, 'initial')).toBeNull();
});

test('the font of controls and the shapes of an icon are chosen elsewhere, never as a value', () => {
  expect(entryOf('font-family-control')).toMatchObject({ kind: { kind: 'fixed' }, group: 'letter', listed: false });
  for (const name of ['shape-icon-off', 'shape-icon-on', 'shape-icon-still']) expect(entryOf(name)).toMatchObject({ name, kind: { kind: 'fixed' }, group: 'shape', listed: false });
});

test('the sizes of the cards of fonts and shapes go with the windows; a theme cannot count on them', () => {
  const own = CATALOGUE.filter((entry) => entry.name.startsWith('style-'));
  expect(own.map((entry) => [entry.name, entry.group, entry.listed, entry.kind.kind])).toEqual(
    ['style-card-min', 'style-sample-size', 'style-shape-size', 'style-graph-height', 'style-graph-stroke'].map((name) => [name, 'sheets', false, 'size']));
});

test('the values of style packs, of what follows the home and of icons that move are the dashboard’s own', () => {
  const groups = { living: 'motion', pack: 'sheets', live: 'sheets' } as const;
  for (const [start, group] of Object.entries(groups)) {
    const own = CATALOGUE.filter((entry) => entry.name.startsWith(`${start}-`));
    expect([start, own.length > 0]).toEqual([start, true]);
    for (const entry of own) expect([entry.name, entry.kind.kind, entry.listed, entry.group]).toEqual([entry.name, 'fixed', false, group]);
  }
});

test('the values of a widget over the whole screen and of the workbench go with the windows, and none can be set', () => {
  const own = CATALOGUE.filter((entry) => /^(corner|full-alarm|point-at|code|workbench)-/.test(entry.name));
  expect(own).toHaveLength(45);
  for (const entry of own) expect([entry.name, entry.kind.kind, entry.listed, entry.group]).toEqual([entry.name, 'fixed', false, 'sheets']);
});

test('the values of a list go with the tiles; a theme can set them, and cannot count on them yet', () => {
  const own = CATALOGUE.filter((entry) => entry.name.startsWith('list-'));
  expect(own.filter((entry) => entry.group !== 'tiles' || entry.listed)).toEqual([]);
  expect(own.filter((entry) => entry.kind.kind === 'fixed').map((entry) => entry.name)).toEqual(['list-row-height', 'list-row-height-wall']);
  expect(checkValue(entryOf('list-rule')!.kind, 'var(--c-primary)')).toBe('var(--c-primary)');
  expect(checkValue(entryOf('list-rule-width')!.kind, '2px')).toBe('2px');
});

test('the values of the blocks of a template: a theme can set each one, and none is on the list', () => {
  const own = CATALOGUE.filter((entry) => /^(block|dial|ring)-/.test(entry.name));
  expect(own).toHaveLength(62);
  expect(own.filter((entry) => entry.listed || entry.group !== 'tiles' || entry.kind.kind === 'fixed').map((entry) => entry.name)).toEqual([]);
  expect(LISTED_NAMES.filter((name) => own.some((entry) => entry.name === name))).toEqual([]);
  for (const name of ['block-auto-fg', 'block-primary-fg', 'block-muted-fill', 'block-on-auto-fg', 'block-on-secondary-fill', 'dial-track-off', 'dial-track-on']) {
    expect([name, checkValue(entryOf(name)!.kind, '#204060'), checkValue(entryOf(name)!.kind, 'var(--c-tertiary)'), checkValue(entryOf(name)!.kind, '4px')]).toEqual([name, '#204060', 'var(--c-tertiary)', null]);
  }
});

test('a size of a block starts as one of the theme and can be one of its own: letters stay readable, and a dial keeps room for a finger', () => {
  const allowed = (name: string, texts: readonly string[]) => texts.filter((text) => checkValue(entryOf(name)!.kind, text) === text);
  expect(allowed('block-text-s', ['var(--type-label-s-size)', '12px', '18px', '11px', '0px', '2em', 'var(--type-title-size)', 'red'])).toEqual(['var(--type-label-s-size)', '12px', '18px']);
  expect(allowed('block-text-xl', ['var(--type-value-size)', '40px', '8px'])).toEqual(['var(--type-value-size)', '40px']);
  expect(allowed('block-gap-m', ['var(--space-12)', '0px', '16px', '-4px'])).toEqual(['var(--space-12)', '0px', '16px']);
  expect(allowed('block-icon-s', ['var(--icon-s)', '22px', '32px'])).toEqual(['var(--icon-s)', '22px', '32px']);
  expect(allowed('dial-size-s', ['56px', '80px', '55px', '0px'])).toEqual(['56px', '80px']);
  expect(allowed('dial-size-xl', ['132px', '200px', '40px'])).toEqual(['132px', '200px']);
  expect(allowed('block-image-radius', ['var(--shape-md)', 'var(--shape-full)', '6px'])).toEqual(['var(--shape-md)', 'var(--shape-full)', '6px']);
  // any other value that follows a size of the theme keeps following it
  expect([entryOf('control-gap')!.kind.kind, entryOf('drag-shadow')!.kind.kind]).toEqual(['fixed', 'fixed']);
});

test('the values of a floor plan are a group of their own: a theme can set each one that is not the dashboard’s, and none is on the list before a plan is drawn', () => {
  const own = CATALOGUE.filter((entry) => entry.name.startsWith('plan-'));
  expect(own).toHaveLength(51);
  expect(own.filter((entry) => entry.group !== 'plan')).toEqual([]);
  expect(own.filter((entry) => entry.kind.kind === 'fixed').map((entry) => entry.name).sort()).toEqual(
    ['plan-alarm-line', 'plan-alarm-mark', 'plan-alarm-ring', 'plan-corner-bg', 'plan-corner-size', 'plan-cross-size', 'plan-guide', 'plan-pen-line', 'plan-pen-width', 'plan-real-bg', 'plan-real-fg']);
  expect(own.filter((entry) => entry.listed && !drawn(entry.name)).map((entry) => entry.name)).toEqual([]);
  expect(CATALOGUE.filter((entry) => entry.group === 'plan')).toEqual(own);
});

test('a value of a floor plan holds what can be seen: a name that reads, a drawing that is not gone, a light no stronger than full, and nothing that flashes', () => {
  const allowed = (name: string, texts: readonly string[]) => texts.filter((text) => checkValue(entryOf(name)!.kind, text) === text);
  for (const name of ['plan-floor', 'plan-room', 'plan-ring', 'plan-item', 'plan-plate', 'plan-glow-warm', 'plan-area-on']) expect([name, allowed(name, ['#204060', 'var(--c-tertiary)', '4px'])]).toEqual([name, ['#204060', 'var(--c-tertiary)']]);
  expect(allowed('plan-name-size', ['var(--type-body-s-size)', '12px', '20px', '11px', '0px'])).toEqual(['var(--type-body-s-size)', '12px', '20px']);
  expect(allowed('plan-room-name-size', ['var(--type-label-l-size)', '12px', '11px'])).toEqual(['var(--type-label-l-size)', '12px']);
  // what stands for a device is never gone: the icon of a lock, the dot of a light, the line of a strip
  for (const name of ['plan-icon', 'plan-icon-small', 'plan-icon-large']) expect([name, allowed(name, ['20px', '40px', '19px', '0px', '-20px'])]).toEqual([name, ['20px', '40px']]);
  for (const name of ['plan-dot', 'plan-dot-small', 'plan-dot-large']) expect([name, allowed(name, ['8px', '30px', '7px', '0px'])]).toEqual([name, ['8px', '30px']]);
  expect(allowed('plan-strip', ['2px', '6px', '1px', '0px'])).toEqual(['2px', '6px']);
  expect(allowed('plan-height', ['64dvh', '30dvh', '100dvh', '29dvh', '0dvh', '101dvh', '400px'])).toEqual(['64dvh', '30dvh', '100dvh']);
  expect(allowed('plan-height-phone', ['70dvh', '10dvh'])).toEqual(['70dvh']);
  for (const name of ['plan-glow-strength', 'plan-glow-strength-dark', 'plan-area-least', 'plan-area-most']) expect([name, checkValue(entryOf(name)!.kind, '.5'), allowed(name, ['0', '1', '1.1', '2', '-1'])]).toEqual([name, '0.5', ['0', '1']]);
  // how far a light reaches is a size, not the corner of something
  expect(allowed('plan-glow-radius', ['120px', '0px', '480px', 'var(--shape-full)', '999px'])).toEqual(['120px', '0px', '480px']);
  expect(allowed('plan-radius', ['var(--shape-lg)', '4px'])).toEqual(['var(--shape-lg)', '4px']);
  expect(allowed('plan-area-away-width', ['2px', '0px', '4px', '-1px', '2em'])).toEqual(['2px', '0px', '4px']);
  expect(allowed('plan-pill-width', ['168px', '0px', '320px', '-1px', '50%'])).toEqual(['168px', '0px', '320px']);
  expect(allowed('plan-ground-dim', ['72%', '0%', '100%', '101%', '-1%', '.72'])).toEqual(['72%', '0%', '100%']);
  expect(allowed('plan-dash', ['12px 8px', '4px 4px', '0px 4px', 'red'])).toEqual(['12px 8px', '4px 4px', '0px 4px']);
  // at most three times a second
  expect(allowed('plan-pulse', ['2.4s ease-out', '334ms', '1s linear', '333ms', '0.1s ease-out', '0s'])).toEqual(['2.4s ease-out', '334ms', '1s linear']);
  // the other times are what they were
  expect(allowed('motion-pulse', ['0s', '100ms', '1.4s'])).toEqual(['0s', '100ms', '1.4s']);
});
