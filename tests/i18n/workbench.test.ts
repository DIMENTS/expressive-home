import { expect, test } from 'vitest';
import type { NoReason } from '../../src/widgets/host';
import { WIDGET_PERMISSIONS } from '../../src/widgets/permissions';
import { STORE_MAX } from '../../src/widgets/stores';
import { WIDGET_FILE_LIMIT } from '../../src/widgets/widget-file';
import { both, keysOf, without, wrongTexts } from '../helpers/texts';

/** Every text of a widget over the whole screen and of the workbench where one is made, by the start of its key. */
const TEXTS = keysOf({
  boardLayout: 'full fullHelp fullPhone fullNotTile fullNotFully corner corner.br corner.bl corner.tr corner.tl',
  corner: 'open openAlarm close boards starting alarmIn now since moreSay.one moreSay.other view viewSay',
  ownWidgets: 'new openIn openInSay made bigger',
  workbench: `
    title about aboutUnsaved aboutRead close loading loadFailed view viewCode noName start drafts draftAt draftRemove draftRemoved openFile another notKept safari
    secret parts code codeHelp indent outdent suggestions token pasting pasted pasteNot problems problemsNone toLine toLineSay at proof log wants wantsHelp wantsNot
    install installHere installHome installFirst installedNew installedAgain replaceTitle saveFile saveFileSay submit submitSay submitBig fromOther whoMade
    whoMadeHelp whoMadeMe whoMadeOther`,
  'workbench.starter': 'empty emptyAbout one-device one-deviceAbout room roomAbout list listAbout full fullAbout',
  'workbench.tab': 'html css js settings file',
  'workbench.tabProblems': 'one other',
  'workbench.suggested': 'one other',
  'workbench.form': `
    about nameNl nameEn descriptionNl descriptionEn id idHelp version sizes colsFrom colsTo rowsFrom rowsTo panel full rights settings none add remove up down type
    settingId titleNl titleEn default min max most choices choicesHelp of only any fileKind.image fileKind.font fileKind.icon format1 convert broken`,
  'workbench.form.right': WIDGET_PERMISSIONS.join(' '),
  'workbench.type': 'text textarea number checkbox dropdown device devices capability zone class flow board asset store',
  'workbench.tone': 'error warning tip',
  'workbench.problem': `
    syntax syntaxNoLine run unclosed extra text comment json field tooBig permission permissionAdd format unknown unknownNear colour notReady`,
  'workbench.flag': 'fetch xhr socket events peer import eval function frame content-window fully location address encoded long-line password photo-data',
  'workbench.proof': 'example mine mineNot mineNoTile mineOther safe safeExample size sizeName panel full sizeNot alarm look choices start restart stopped waits off',
  'workbench.log': 'none clear ready call points.one points.other done declined refused notAllowed tooOften tooBig notFound bad unavailable conflict full gone store keys.one keys.other seen unseen',
  pointAt: 'start stop lead in lines and nowhere part partState noPart',
  'workbench.api': `
    ready language text instance settings settingsNews deviceIds device deviceNews devicesNews setValue openDevice flow openBoard zones zone history weather
    weatherNews energy energyNews asset theme themeNews setHeight size sizeNews insets insetsNews visibility storeGet storeKeys storeSet storeUpdate storeRemove
    storeBatch storeNews`,
  'workbench.group': 'start settings look size devices control flows zones history weather energy boards assets store token',
});

test('full screen and the workbench: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(311);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('one alarm, one problem or one suggestion is not many', () => {
  const ones = TEXTS.filter((key) => key.endsWith('.one'));
  expect(ones).toEqual(['corner.moreSay.one', 'workbench.tabProblems.one', 'workbench.suggested.one', 'workbench.log.points.one', 'workbench.log.keys.one']);
  for (const one of ones) {
    const many = one.replace(/\.one$/, '.other');
    for (const text of both(one)) expect([one, /\b1\b/.test(text), text.includes('{n}')]).toEqual([one, true, false]);
    for (const text of both(many)) expect([many, text.includes('{n}')]).toEqual([many, true]);
  }
});

test('an alarm on the whole screen says what it is and where, and pointing says where the piece stands', () => {
  expect(both('corner.alarmIn', { alarm: 'Rook', room: 'Keuken' })).toEqual(['Rook in Keuken', 'Rook in Keuken']);
  expect(both('corner.since', { device: 'Rookmelder', time: '20:08' })).toEqual(['Rookmelder · sinds 20:08', 'Rookmelder · since 20:08']);
  expect(both('pointAt.lines', { where: 'CSS 12' })).toEqual(['CSS 12 · tik of Enter om erheen te gaan · pijltjes: een ander stuk', 'CSS 12 · tap or Enter to go there · arrows: another piece']);
});

test('the limits a text names are the ones the dashboard keeps', () => {
  for (const text of both('workbench.problem.tooBig', { size: 120 })) expect(text).toContain(` ${WIDGET_FILE_LIMIT / 1000} kB`);
  for (const text of both('workbench.log.store', { bytes: 1, keys: 1 })) expect(text).toContain(` ${STORE_MAX.bytes / 1024} kB`);
});

test('every reason a question of a widget gets no answer has words of its own, and none of them reads as an empty log', () => {
  const words: Record<NoReason, string> = { 'not-allowed': 'notAllowed', none: 'notFound', unavailable: 'unavailable', 'too-often': 'tooOften', 'too-big': 'tooBig', bad: 'bad', conflict: 'conflict', full: 'full', gone: 'gone' };
  const keys = Object.values(words).map((word) => `workbench.log.${word}`);
  expect(without(keys)).toEqual([]);
  for (const language of [0, 1] as const) expect(new Set([...keys, 'workbench.log.none'].map((key) => both(key)[language])).size).toBe(keys.length + 1);
});

test('a text of the workbench names a word of the code as it is, without marks around it', () => {
  expect(TEXTS.filter((key) => without([key]).length === 0 && both(key).some((text) => text.includes('`')))).toEqual([]);
  for (const text of both('workbench.problem.notReady')) expect(text).toContain('Homey.ready()');
  // the address that puts everything home-made off, in the word of each language
  expect(both('workbench.proof.off').map((text) => /#\w+/.exec(text)?.[0])).toEqual(['#veilig', '#safe']);
});
