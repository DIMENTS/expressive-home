import { expect, test } from 'vitest';
import { WIDE } from '../../../src/theme/css/allowed';
import { cssFakesAlarm } from '../../../src/theme/css/fake-alarm';
import { cssLines } from '../../../src/theme/css/lines';
import { sanitizeCss, type CssMessage } from '../../../src/theme/css/sanitize';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { EXAMPLES, type Example } from './fixtures/version-1';

// Own CSS of version 1 stands in houses now: what the page makes of it stays the same to the letter. The file beside
// this test holds that. When this test fails, the code changed what somebody sees; do not write the file anew.

const tokensOf = (mode: 'light' | 'dark') => computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode, density: 'comfortable' }, false);
const LIGHT = tokensOf('light');
const DARK = tokensOf('dark');

/** The same character a hundred times or more is written as how often it is there. */
const short = (text: string): string => text.replace(/(.)\1{99,}/gu, (run, character: string) => `[${character} x ${run.length}]`);
const linesOf = (lines: Iterable<number>): string => [...lines].join(' ') || '-';

/** What was left out, one line for the same reason on lines that follow one another. */
function leftOut(messages: readonly CssMessage[]): string[] {
  const runs: { from: number; to: number; why: string }[] = [];
  for (const { line, kind, detail } of messages) {
    const why = `${kind} ${JSON.stringify(detail)}`;
    const last = runs.at(-1);
    if (last?.why === why && last.to + 1 === line) last.to = line;
    else runs.push({ from: line, to: line, why });
  }
  return runs.map(({ from, to, why }) => `${from === to ? from : `${from}-${to}`} ${why}`);
}

function report({ name, css }: Example): string {
  const { never, notYet } = cssLines(css);
  const out = [`===== ${name} =====`];
  for (const list of ['wide', 'narrow'] as const) {
    const { dashboard, rest, messages } = sanitizeCss(css, { list, keyframes: 'k' });
    out.push(`--- ${list}, dashboard`, ...(dashboard ? [dashboard] : []), `--- ${list}, rest screen`, ...(rest ? [rest] : []));
    out.push(`--- ${list}, left out`, ...leftOut(messages));
  }
  out.push(`--- lines never: ${linesOf(never)}`, `--- lines not yet: ${linesOf(notYet)}`);
  out.push(`--- a false alarm: by day ${cssFakesAlarm(css, LIGHT) ? 'yes' : 'no'}, by night ${cssFakesAlarm(css, DARK) ? 'yes' : 'no'}`);
  return short(out.join('\n'));
}

test('own CSS of version 1 gives what it always gave, to the letter', async () => {
  await expect(`${EXAMPLES.map(report).join('\n\n')}\n`).toMatchFileSnapshot('fixtures/version-1.snap.txt');
});

test('the examples cover the list: every property is written and is left out, and every reason is given', () => {
  const kinds = new Set<CssMessage['kind']>();
  for (const { name, css } of EXAMPLES) {
    const { dashboard, messages } = sanitizeCss(css, { list: 'wide', keyframes: 'k' });
    for (const message of [...messages, ...sanitizeCss(css, { list: 'narrow', keyframes: 'k' }).messages]) kinds.add(message.kind);
    if (!name.startsWith('property ')) continue;
    const property = name.slice('property '.length);
    expect([property, dashboard.includes(`${property}:`), messages.some((message) => message.kind === 'value' && message.detail === property)]).toEqual([property, true, true]);
  }
  expect(EXAMPLES.filter(({ name }) => name.startsWith('property ')).map(({ name }) => name.slice('property '.length))).toEqual(Object.keys(WIDE));
  expect([...kinds].sort()).toEqual(['at-rule', 'important', 'never', 'not-allowed', 'selector', 'syntax', 'too-many', 'value']);
});
