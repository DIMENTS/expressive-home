// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import '../../../src/ui/parts/choice-group';
import '../../../src/ui/parts/hold-button';
import '../../../src/ui/parts/stepper';
import { controlStyles } from '../../../src/ui/tiles/control-styles';
import { variableStyles } from '../../../src/ui/tiles/logic-face';
import { moodPillStyles } from '../../../src/ui/tiles/mood-face';
import { templateControlStyles } from '../../../src/ui/tiles/template-styles';
import { deviceTileStyles } from '../../../src/ui/tiles/tile-base';

const plain = (css: string): string => css.replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
const of = (tag: string): string =>
  plain([(customElements.get(tag) as unknown as { styles: unknown }).styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n'));
/** All that is said for exactly this selector. */
const said = (css: string, selector: string): string => css.split('}').map((rule) => rule.split('{')).filter(([own]) => own?.trim() === selector).map(([, body]) => body!.trim()).join(' ');

const GROUND = 'background: var(--_control, var(--control-bg));';
const EDGE = 'box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-control-edge);';
const HOVER = 'background: color-mix(in srgb, currentColor var(--control-hover), var(--_control, transparent));';

test('over a photo the buttons on a tile stand on the ground of that tile once more; only there, for elsewhere it is no value at all', () => {
  expect(said(plain(deviceTileStyles.cssText), '.tile')).toContain('--_control: color-mix(in srgb, var(--_bg) var(--photo-control-ground), transparent);');
});

test.each([
  ['a button to hold', of('mh-hold-button'), 'button', null],
  ['the steps beside a number', of('mh-stepper'), 'button', 'button:not([aria-disabled="true"]):hover'],
  ['a row of buttons', plain(controlStyles.cssText), '.b', '.b:hover'],
  ['a choice out of a menu', plain(templateControlStyles.cssText), '.laid .pick', '.laid .pick:hover'],
] as const)('%s has that ground, a line of its own around it, and keeps it under the pointer', (_what, css, selector, hover) => {
  expect(said(css, selector)).toContain(GROUND);
  expect(said(css, selector)).toContain(EDGE);
  if (hover) expect(said(css, hover)).toContain(HOVER);
});

test('so do the choices beside each other and the pencil beside a variable', () => {
  expect(said(plain(templateControlStyles.cssText), '.laid mh-choice-group')).toContain('--choice-bg: var(--_control, var(--control-bg));');
  expect(said(of('mh-choice-group'), '.option')).toContain(EDGE);
  const pencil = plain(variableStyles.cssText);
  expect(said(pencil, '.edit')).toContain(GROUND);
  expect(said(pencil, '.edit')).toContain(EDGE);
  expect(said(pencil, '.edit:hover:not(:disabled)')).toContain('background: color-mix(in srgb, currentColor var(--control-hover), var(--_control, var(--control-bg)));');
});

test('what has a colour of its own keeps that, without a line: the button that matters most, a choice that is made, and a mood', () => {
  for (const [css, selector] of [
    [of('mh-hold-button'), ':host([main]) button'], [of('mh-stepper'), ':host([large]) .more'], [plain(controlStyles.cssText), '.b.main'], [of('mh-choice-group'), '.option[aria-checked="true"]'],
  ] as const) expect([selector, said(css, selector).includes('box-shadow: none;')]).toEqual([selector, true]);
  const held = of('mh-hold-button');
  expect(said(held, '.fill::before')).toContain('background: var(--photo-control-fill, var(--control-fill));');
  expect(said(held, ':host([main]) .fill::before')).toBe('background: var(--control-fill);');
  expect(said(plain(moodPillStyles.cssText), 'mh-hold-button.pill')).toContain('--_control: initial; --photo-control-fill: initial; --photo-control-edge: transparent;');
});
