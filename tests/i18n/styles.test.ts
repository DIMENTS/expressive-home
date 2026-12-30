import { expect, test } from 'vitest';
import { both, keysOf, without, wrongTexts } from '../helpers/texts';
import { NAMED_ASSETS, sanitizeCss } from '../../src/theme/css/sanitize';

const LETTERS = ['sans', 'system', 'serif', 'classic', 'mono', 'sleek', 'legible', 'rounded', 'narrow'];
/** The outlines somebody can choose, for a tile and for an icon. */
const SHAPES = [
  'circle', 'square', 'slanted', 'arch', 'semicircle', 'oval', 'pill', 'triangle', 'arrow', 'fan', 'diamond', 'clamshell', 'pentagon', 'gem', 'sunny', 'very-sunny',
  'cookie-4', 'cookie-6', 'cookie-7', 'cookie-9', 'cookie-12', 'clover-4', 'clover-8', 'burst', 'soft-burst', 'boom', 'soft-boom', 'flower', 'puffy', 'puffy-diamond',
  'ghostish', 'pixel-circle', 'pixel-triangle', 'bun', 'heart',
];
/** A tile keeps its plain outline as well: with round corners, or square ones. */
const PLAIN = ['round', 'square-corners'];

/** Every text of fonts, icons, shapes and motion, and of the devices a theme asks for, by the start of its key. */
const TEXTS = keysOf({
  style: `
    title undo openFiles asNow text textNote display same sample fromFiles pickFont fontMissing fontBroken letterRule icons iconsNote iconsCount iconsWait iconsFailed
    kinds kindsHelp kindsAdd kindsWhich kindsTiles.one kindsTiles.other kindsRemove ownColours ownColoursHelp ownColoursNever iconAlarm tileShape tileShapeNote
    tileShapePlain moreShapes iconShape iconShape.off iconShape.on ownShape ownShapeSmall motion motion.springy motion.calm motion.calmNote motion.none motion.noneNote
    motion.spring motion.springNote spring.bounce spring.damping spring.value spring.try motionStill`,
  'style.letter': LETTERS.join(' '),
  'style.shape': [...PLAIN, ...SHAPES].join(' '),
  'values.role': 'display',
  tileSettings: 'faceFile iconFilePick iconFileMissing iconFileOther iconFileSafe',
  settings: 'iconsMissing.one iconsMissing.other',
  'files.use': 'letter display icon shape tileIcon noName',
  'css.reason': 'asset-font',
  'flow.face': 'done failed',
  slots: 'themeTitle houseTitle themeLead open.one open.other empty choose clear clearShort fits others full elsewhere elsewhereLead',
});

test('fonts, icons, shapes and motion: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(129);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('every font and every shape has a name, and no two the same', () => {
  expect(SHAPES).toHaveLength(35);
  for (const names of [LETTERS.map((name) => `style.letter.${name}`), [...PLAIN, ...SHAPES].map((name) => `style.shape.${name}`), ['springy', 'calm', 'none', 'spring'].map((name) => `style.motion.${name}`)]) {
    expect(without(names)).toEqual([]);
    for (const language of [0, 1] as const) expect(new Set(names.map((name) => both(name)[language])).size).toBe(names.length);
  }
  // the three that were there have the names they have where a theme is adjusted
  for (const name of ['sans', 'system', 'serif']) expect(both(`style.letter.${name}`)).toEqual(both(`adjust.letter.${name}`));
});

test('how many fonts, icons or shapes there are is counted, never written in a text', () => {
  const written = TEXTS.filter((key) => key.startsWith('style.') && both(key).some((text) => /\d/.test(text)));
  expect(written.sort()).toEqual([
    ...['cookie-4', 'cookie-6', 'cookie-7', 'cookie-9', 'clover-8'].map((name) => `style.shape.${name}`), 'style.kindsTiles.one', 'style.sample',
  ].sort());
  expect(both('style.iconsCount', { count: 212, total: 250 })).toEqual(['212 van 250', '212 of 250']);
});

test('one is not many', () => {
  const ones = TEXTS.filter((key) => key.endsWith('.one'));
  expect(ones).toEqual(['style.kindsTiles.one', 'settings.iconsMissing.one', 'slots.open.one']);
  for (const one of ones) {
    const many = one.replace(/\.one$/, '.other');
    for (const text of both(one)) expect([one, /\b1\b/.test(text), text.includes('{n}')]).toEqual([one, true, false]);
    for (const text of both(many)) expect([many, text.includes('{n}')]).toEqual([many, true]);
  }
});

test('the line that shows a font has letters with accents and a euro, which a font of somebody can miss', () => {
  for (const text of both('style.sample')) expect([text, /ë/.test(text), /€/.test(text), /\d/.test(text)]).toEqual([text, true, true, true]);
});

test('own CSS with a font from Files says what is so: not yet as long as every one of them is refused, then that it is not there', () => {
  // here every file is there
  const { messages } = sanitizeCss('::part(tile-name) { font-family: "asset:retro" }', { list: 'wide', keyframes: 'k', version: 2, assets: NAMED_ASSETS });
  const never = messages.some(({ kind }) => kind === 'asset-font');
  expect(both('css.reason.asset-font')).toEqual(never
    ? ['een letter uit Bestanden kan hier nog niet', 'a font from Files cannot be used here yet']
    : ['dit lettertype staat niet in Bestanden', 'this font is not in Files']);
});
