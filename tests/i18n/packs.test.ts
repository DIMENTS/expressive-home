import { expect, test } from 'vitest';
import { both, keysOf, without, wrongTexts } from '../helpers/texts';

/** Every text of style packs, of values that follow the home and of icons that move, by the start of its key. */
const TEXTS = keysOf({
  'pack.out': `
    title as asCode asFile inside look lookPlain css live liveCount liveCountOne template for asks asksMany perTile icons iconsOne font photo photoLook larger
    showText hideText showCss names.comment names.text names.file comments commentsHelp never size codeSize left tooBig save galleryFiles`,
  'pack.what': 'room device zone dashboard',
  'pack.in': `
    title maker noMaker fromFile fromCode without with withFiles narrow inside safe ask device look lookCount lookCountOne live liveOne css cssLines cssLinesOne
    cssSafe templates template texts textsHide says falls files filesOne filesWait filesWaitOne filesAway filesAwayOne asks asksMany slotIn slotNone slotNeed
    ok.legible no.legible no.legibleOne ok.alarm no.alarm ok.net ok.fits no.fits over.templates over.templatesOne over.size over.files over.themes over.look
    broken renamed update allow allowHelp allowAway allowAwayHelp allowCss allowCssHelp only go done doneAway failed.files failed.templates failed.look failed.left
    unmeasured noName`,
  pack: 'remove removeAsk removeAskOne removeAskNone removeFiles removeFilesOne removed',
  live: `
    this fixed follows what perMoment change changeName try tryName trying now nowNone never tooDark tooLight lamp lampNow lampNoColour valueOf valueNet from to
    sameLimits full.values full.size south southHelp`,
  'live.source': 'sky weather season lamp value',
  'live.row': 'sky weather season lamp value',
  'live.sky': 'night morning day evening',
  'live.weather': 'sun partly cloud rain snow storm fog',
  'live.season': 'spring summer autumn winter',
  'live.value': 'low high',
  css: 'liveLamp',
  adjust: 'living living.off living.on livingHelp livingSet',
});

test('style packs, values that follow the home and icons that move: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(180);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('a pack has one name in English, also in what is said of its files', () => {
  const said = keysOf({ incoming: 'title tooMany tooMuch', 'pack.in': 'failed.left' }).map((key) => both(key)[1]);
  expect(said.filter((text) => /package/i.test(text))).toEqual([]);
});

test('one template, file, icon, colour or place is not many', () => {
  const ones = TEXTS.filter((key) => key.endsWith('One'));
  expect(ones).toHaveLength(12);
  const pairs = [...ones.map((one) => [one, one.replace(/One$/, '')] as const), ['pack.in.template', 'pack.in.templates'] as const];
  for (const [one, many] of pairs) {
    expect([many, without([many])]).toEqual([many, []]);
    for (const text of both(one)) expect([one, /\{(count|templates)\}/.test(text)]).toEqual([one, false]);
  }
  expect(both('pack.removeAskOne')).toEqual(['Dit haalt het thema weg, met 1 sjabloon dat nergens anders staat.', 'This removes the theme, with 1 template that is used nowhere else.']);
});

test('a moment of the sky, the weather and the season has one name wherever it is chosen', () => {
  for (const moment of ['night', 'morning', 'day', 'evening']) expect([moment, both(`live.sky.${moment}`)]).toEqual([moment, both(`follow.${moment}`)]);
  for (const group of ['live.source', 'live.sky', 'live.weather', 'live.season', 'live.value']) {
    const names = TEXTS.filter((key) => key.startsWith(`${group}.`));
    for (const language of [0, 1] as const) expect([group, new Set(names.map((name) => both(name)[language])).size]).toEqual([group, names.length]);
  }
});

test('what a sentence calls by its name has that name on the button', () => {
  const says = (sentence: string, name: string): void => {
    for (const language of [0, 1] as const) expect([sentence, both(sentence)[language].toLowerCase().includes(both(name)[language].toLowerCase())]).toEqual([sentence, true]);
  };
  says('live.now', 'live.try');
  says('live.tooDark', 'theme.mode');
  says('live.tooDark', 'theme.mode.sun');
  says('adjust.livingHelp', 'calm.title');
  // the address that puts everything home-made off, in the word of each language
  expect(both('pack.in.allowCssHelp').map((text) => /#\w+/.exec(text)?.[0])).toEqual(['#veilig', '#safe']);
});
