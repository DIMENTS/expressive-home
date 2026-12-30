import { expect, test } from 'vitest';
import { both, keysOf, wrongTexts } from '../helpers/texts';

/** Every text of drawing on a floor plan: shapes, doors, furniture, words, areas and rooms linked to the hub, by the start of its key. */
const TEXTS = keysOf({
  'plan.tool': 'shape door item text',
  'plan.draw': 'shape shapeKeys door item text area',
  'plan.no': 'count rooms corners small wall wallShort',
  'plan.drew': 'corner cross cornerBack closed stopped added sized turned',
  'plan.shape': 'name line line.wall line.thin line.dash fill corner cornerPrev cornerNext cornerAdd cornerRemove toRoom toShape toShapeText',
  'plan.door': 'name kind hinge swing along',
  'plan.window': 'name',
  'plan.item': 'choose',
  'plan.words': 'label size',
  'plan.look': 'area',
  'plan.area': 'which text draw own cannot',
  'plan.text': 'own',
  'plan.own': 'label text real',
  'plan.link': 'found.one found.other open title text fits do done.one done.other',
  'valueText.about': 'ownAlarm',
});

test('drawing on a floor plan: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(67);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('one room is not many', () => {
  const ones = TEXTS.filter((key) => key.endsWith('.one'));
  expect(ones).toEqual(['plan.link.found.one', 'plan.link.done.one']);
  for (const one of ones) {
    const many = one.replace(/\.one$/, '.other');
    for (const text of both(one)) expect([one, /\b1\b/.test(text), text.includes('{n}')]).toEqual([one, true, false]);
    for (const text of both(many)) expect([many, text.includes('{n}')]).toEqual([many, true]);
  }
});

test('the example of a text with a value shows how it is typed, braces and all', () => {
  expect(both('plan.own.text')).toEqual(['Zet een waarde tussen accolades, bijvoorbeeld {value}.', 'Put a value between braces, for example {value}.']);
});

test('what is drawn is called the same by its tool, in its panel and by a screen reader', () => {
  for (const what of ['shape', 'door', 'window'] as const) {
    for (const language of [0, 1] as const) expect(both(`plan.${what}.name`, { n: 2 })[language]).toBe(`${both(`plan.kind.${what}`)[language]} 2`);
  }
  expect(both('plan.tool.door')).toEqual(both('plan.kind.door'));
  expect(both('plan.tool.text')).toEqual(both('plan.kind.text'));
  // an alarm of one device is no number, as it is for a section
  expect(both('valueText.about.ownAlarm')).not.toEqual(both('valueText.about.alarm'));
});
