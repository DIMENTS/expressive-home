import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { codeLines, flagText, notesOf, noteText, type WidgetNote } from '../../src/widgets/flag-notes';
import { RED_FLAGS, redFlags, type FoundFlag } from '../../src/widgets/flags';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { busyFor } from '../helpers/busy-for';

const nl = createTranslate('nl');
const en = createTranslate('en');
function widget(over: Partial<Pick<WidgetFile, 'html' | 'css' | 'js'>>): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'x', name: 'X', html: '', css: '', js: '', permissions: [], ...over });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const notes = (js: string): WidgetNote[] => notesOf(widget({ js }));
const ticks = (ms: number | null): WidgetNote => ({ id: 'ticks', ms });

// ----- what is good to know -----

test('a clock says how often it goes, as far as the code says it itself', () => {
  const written: [string, number | null][] = [
    ['setInterval(f, 60000);', 60_000],
    ['window.setInterval (() => { draw(a, [b, c]); }, 1000);', 1000],
    ['setInterval(f, 60 * 1000)', 60_000],
    ['setInterval(f, 5 * 60_000, a, b)', 300_000],
    ['setInterval(f, 6e4 /* a minute */)', 60_000],
    ['setInterval(\n  f,\n  1000 / 50,\n)', 20],
    ['setInterval(f, 0.5 * 1000)', 500],
    ["setInterval(() => say('a, b)', `(${c}`), 250)", 250],
    // without a time it goes as fast as it can
    ['setInterval(f)', 0],
    ['setInterval(f,)', 0],
    ['setInterval(f, every)', null],
    ['setInterval(f, 60 * SECOND)', null],
    ['setInterval(f, 1000 + a)', null],
    ["setInterval(f, '1000')", null],
    ['setInterval(f, 1 / 0)', null],
    ['setInterval(f, 1e999)', null],
    ['setInterval(f, 1000', null],
  ];
  for (const [js, ms] of written) expect(notes(js), js).toEqual([ticks(ms)]);
});

test('one in another is told as well, and the same thing once', () => {
  expect(notes('setInterval(() => { setInterval(a, 10); }, 20); setInterval(b, 10); setInterval(c, d); setInterval(e, f);')).toEqual([ticks(20), ticks(10), ticks(null)]);
  expect(notes(Array.from({ length: 50 }, (_, i) => `setInterval(f, ${i + 1});`).join('\n'))).toHaveLength(20);
});

test('drawing over and over', () => {
  expect(notes('const next = () => { draw(); requestAnimationFrame(next); }; requestAnimationFrame(next);')).toEqual([{ id: 'animates' }]);
  expect(notes('requestAnimationFrame(f); setInterval(f, 1000);')).toEqual([ticks(1000), { id: 'animates' }]);
});

test('what only looks like it says nothing: a note, a text, or a longer name', () => {
  for (const js of ['// setInterval(f, 1000)', '/* requestAnimationFrame(f) */', "a.title = 'setInterval(f, 1000)';", 'a = `requestAnimationFrame(f)`;', 'mySetInterval(f, 1000); setIntervals(f, 1000); a.requestAnimationFrames(f)', 'setTimeout(f, 1000)', 'const a = setInterval;', '']) {
    expect(notes(js), js).toEqual([]);
  }
  // code within a text is code
  expect(notes('a = `b ${setInterval(f, 1000)}`;')).toEqual([ticks(1000)]);
  // and only a script can do such a thing: one in the HTML never runs
  expect(notesOf(widget({ html: '<script>setInterval(f, 1000)</script>', css: '.setInterval { }' }))).toEqual([]);
});

test('how many lines there are to read', () => {
  expect(codeLines(widget({}))).toBe(0);
  expect(codeLines(widget({ js: 'a();' }))).toBe(1);
  // the break at the end begins no line
  expect(codeLines(widget({ html: '<p>\n</p>\n', css: '.a { }\r\n.b { }\r\n\r\n', js: 'a();\n\nb();' }))).toBe(7);
});

// ----- in words -----

test('a flag is said in the words of the workbench, with where it stands', () => {
  const flag: FoundFlag = { flag: 'password', part: 'html', line: 12, text: 'type="password"' };
  expect(flagText(flag, nl)).toBe('Een wachtwoordveld. Vraag in een widget nooit om iets geheims. (HTML, regel 12)');
  expect(flagText(flag, en)).toBe('A password field. Never ask for anything secret in a widget. (HTML, line 12)');
  expect((['css', 'js', 'settings'] as const).map((part) => flagText({ flag: 'address', part, line: 3, text: '//a.nl' }, nl).split('(').at(-1))).toEqual(['CSS, regel 3)', 'JS, regel 3)', 'Instellingen, regel 3)']);
  expect(flagText({ flag: 'photo-data', part: 'file', line: 2, text: 'data:' }, en)).toBe('A picture with data about the camera or the place (File, line 2)');
});

test('every flag says something, and what a maker should do about a picture is not for whoever reads it', () => {
  for (const t of [nl, en]) {
    for (const flag of RED_FLAGS) {
      const said = flagText({ flag, part: 'js', line: 1, text: 'a' }, t);
      expect(said.startsWith(flag === 'photo-data' ? t('flagNote.photo') : t(`workbench.flag.${flag}`)), flag).toBe(true);
    }
  }
  expect(flagText({ flag: 'photo-data', part: 'html', line: 4, text: 'data:' }, nl)).toBe('Een plaatje met gegevens van de camera of de plek (HTML, regel 4)');
});

test('how often a clock goes, in the words of the language', () => {
  const said = (ms: number | null, t = nl): string => noteText({ id: 'ticks', ms }, t);
  expect([60_000, 300_000, 3_600_000, 1000, 30_000, 90_000, 1500, 500, 1, 1000 / 60].map((ms) => /elke (.*) bij/.exec(said(ms))?.[1])).toEqual([
    'minuut', '5 minuten', '60 minuten', 'seconde', '30 seconden', '90 seconden', '1,5 seconden', '500 milliseconden', 'milliseconde', '16,7 milliseconden',
  ]);
  expect([60_000, 300_000, 1000, 1500, 20].map((ms) => said(ms, en))).toEqual(['minute', '5 minutes', 'second', '1.5 seconds', '20 milliseconds'].map((time) => `Updates every ${time} with a timer (setInterval)`));
  expect(said(60_000)).toBe('Werkt elke minuut bij met een klok (setInterval)');
  // when the code does not say it, or gives no time at all
  for (const ms of [null, 0, -5]) expect([said(ms), said(ms, en)]).toEqual(['Werkt vanzelf bij met een klok (setInterval)', 'Updates by itself with a timer (setInterval)']);
  expect([noteText({ id: 'animates' }, nl), noteText({ id: 'animates' }, en)]).toEqual(['Tekent steeds opnieuw (requestAnimationFrame)', 'Keeps drawing (requestAnimationFrame)']);
});

// ----- the widgets that come along, and time -----

test('the widgets that come along have no flag', () => {
  const files = readdirSync('docs/widgets').filter((name) => name.endsWith('.widget.json'));
  expect(files.length).toBeGreaterThan(1);
  for (const name of files) {
    const parsed = parseWidgetFile(JSON.parse(readFileSync(`docs/widgets/${name}`, 'utf8')));
    if (!parsed.ok) throw new Error(name);
    expect(redFlags(parsed.widget), name).toEqual([]);
    expect(codeLines(parsed.widget), name).toBeGreaterThan(5);
  }
});

test('code made to be slow is read within 100 ms', () => {
  const many = (piece: string): string => piece.repeat(95_000 / piece.length);
  const codes = ['setInterval(', 'setInterval ', 'setInterval(a,', 'setInterval(a, 1 * ', '(', ')', ',', '1 * ', 'requestAnimationFrame(a);', 'setInterval(a, 1000);'].map(many);
  codes.push(`setInterval(a, ${many('1*')}1)`, `setInterval(a, ${many('1 ')}1)`, `${'setInterval(a,'.repeat(6000)}${')'.repeat(6000)}`);
  for (const js of codes) {
    const code = widget({ js });
    expect(busyFor(() => notesOf(code), 100), js.slice(0, 40)).toBeLessThan(100);
  }
});

test('neither of the two looks at anything of the screen, but for a type', () => {
  for (const name of ['flags', 'flag-notes']) {
    const source = readFileSync(`src/widgets/${name}.ts`, 'utf8');
    expect(source.split('\n').filter((line) => /from '[^']*\/ui\//.test(line) && !line.startsWith('import type'))).toEqual([]);
  }
});

test('a note ends where a script says it does: what runs behind such an end is seen', () => {
  for (const end of ['\u2028', '\u2029']) expect(notes(`// only on a tap${end}setInterval(a, 1000)`)).toEqual([{ id: 'ticks', ms: 1000 }]);
});
