import { expect, test } from 'vitest';
import type { ScreenKind } from '../../src/smart/screens';
import { both, keysOf, without, wrongTexts } from '../helpers/texts';

/** Every text of what a tile does, where it is shown and what the base colour follows, by the start of its key. */
const TEXTS = keysOf({
  'smart.tap': 'title guardedHelp asksHelp',
  gesture: 'tap hold double item sentence menu which noDim waits flowHelp',
  'gesture.what': 'toggle press window windowDim nothing flow open popupGone',
  'gesture.hold': 'asNow asNowDim asNowFlow window',
  'gesture.double': 'asNow',
  'gesture.guarded': 'lock door alarm other',
  screens: 'title phone tablet wall laptop now.phone now.tablet now.wall now.laptop all help helpSection last notHere',
  settings: 'screen screenHelp screenAuto.phone screenAuto.tablet screenAuto.laptop screenWall live liveHelp',
  follow: `
    title none lamp sky moments night morning day evening pick base toBase skyHelp skyNow skyBetween skyNone lampChoose lampTitle lampNone lampNow lampOff
    lampGone lampPlain lampEmpty inTheme off helder share noteSky noteLamp failed`,
  colour: 'red orange yellow green turquoise blue purple pink',
  starter: 'sky skyMode',
});
/** What stands between quotes in a text. */
const quoted = (text: string): string[] => [...text.matchAll(/“([^”]+)”/g)].map((found) => found[1]!);
const SCREENS: readonly ScreenKind[] = ['phone', 'tablet', 'wall', 'laptop'];

test('gestures, screens and living colours: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(93);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('the part of the settings of a tile is about all that the tile does, no longer about a tap alone', () => {
  expect(both('smart.tap.title')).toEqual(['Wat de tegel doet', 'What the tile does']);
  expect(both('smart.tap.guardedHelp')).toEqual([
    'Op dit apparaat vraagt een flow eerst: vasthouden start hem meteen, een tik of dubbeltik stelt de vraag.',
    'On this device a flow asks first: holding starts it at once, a tap or double tap asks the question.',
  ]);
  // where holding does something else, nothing is said of it
  expect(both('smart.tap.asksHelp')).toEqual(['Op dit apparaat vraagt een flow eerst of hij mag starten.', 'On this device a flow asks before it starts.']);
});

test('a flow says of every gesture that it also opens a lock, in the same words', () => {
  const [tap, others] = [both('smart.tap.flowHelp'), both('gesture.flowHelp')];
  expect(others).toEqual(['Een flow start meteen, ook als hij een slot opent.', 'A flow starts at once, even if it unlocks a door.']);
  others.forEach((text, language) => expect(tap[language]!.split(', ')[1]).toBe(text.split(', ')[1]));
});

test('what a gesture does reads as one sentence, with the name of what it opens or starts', () => {
  const says = (gesture: string, what: string, name = ''): [string, string] => {
    const [first, second] = [both(gesture), both(what, { name })];
    return [both('gesture.sentence', { gesture: first[0], what: second[0] })[0], both('gesture.sentence', { gesture: first[1], what: second[1] })[1]];
  };
  expect(says('gesture.hold', 'gesture.what.open', 'Verlichting')).toEqual(['Vasthouden: Verlichting openen.', 'Hold: open Verlichting.']);
  expect(says('gesture.double', 'gesture.what.nothing')).toEqual(['Dubbeltik: niets.', 'Double tap: nothing.']);
  expect(says('gesture.tap', 'gesture.what.flow', 'Welterusten')).toEqual(['Tik: Welterusten starten.', 'Tap: start Welterusten.']);
});

test('on a lock, a garage door and an alarm the settings say that only holding a button switches it, in the words of that button', () => {
  for (const kind of ['lock', 'door', 'alarm', 'other']) {
    const [dutch, english] = both(`gesture.guarded.${kind}`);
    expect([kind, quoted(dutch), quoted(english)]).toEqual([kind, ['Houd vast'], ['Hold']]);
    expect([kind, / nooit /.test(dutch), /\bnever\b/.test(english)]).toEqual([kind, true, true]);
  }
  const [dutch, english] = both('guard.hold.unlock');
  expect([dutch.startsWith('Houd vast'), english.startsWith('Hold')]).toEqual([true, true]);
});

test('every kind of screen has its name, and says which one this device is now; a wall tablet is not a guess but the setting of that name', () => {
  for (const kind of SCREENS) {
    const [dutch, english] = both(`screens.${kind}`);
    const [now, nowEnglish] = both(`screens.now.${kind}`);
    expect([now, nowEnglish]).toEqual([`Dit apparaat is nu een ${dutch.toLowerCase()}.`, `This device is a ${english.toLowerCase()} now.`]);
    if (kind === 'wall') continue;
    expect(both(`settings.screenAuto.${kind}`)).toEqual([`Automatisch (nu: ${dutch.toLowerCase()})`, `Automatic (now: ${english.toLowerCase()})`]);
  }
  expect(without(['settings.screenAuto.wall'])).toHaveLength(1);
  both('settings.screenWall').forEach((text, language) => expect(text.startsWith(both('settings.wall')[language]!)).toBe(true));
  both('settings.screenHelp').forEach((text, language) => expect(quoted(text)).toEqual([both('screens.title')[language]]));
});

test('names of a style and of the ready-made theme read the same as where they are chosen', () => {
  both('follow.helder').forEach((text, language) => expect(text).toContain(both('theme.style.helder')[language]));
  both('starter.skyMode').forEach((text, language) => expect(text.startsWith(`${both('starter.sky')[language]} `)).toBe(true));
});
