import { CONTAINER_ASKS } from './allowed';
import { LENGTH_UNITS, trim, unitOf } from './pieces';
import type { Token } from './tokens';

/** The largest size a rule can ask about, in the unit it is written in. */
const MOST = 10_000;
const PREFIXES = ['min-', 'max-', ''];

const size = (token: Token | undefined): string | null => {
  const n = token?.number ?? -1;
  if (token?.type === 'number') return n === 0 ? '0' : null;
  return token?.type === 'dimension' && unitOf(LENGTH_UNITS, token.unit) !== undefined && n >= 0 && n <= MOST ? token.value.toLowerCase() : null;
};
const asked = (token: Token | undefined, prefixes: readonly string[]): string | null => {
  const name = token?.type === 'ident' ? token.value.toLowerCase() : '';
  return CONTAINER_ASKS.some((own) => prefixes.some((prefix) => name === `${prefix}${own}`)) ? name : null;
};

/** One question, between its brackets: `min-width: 200px`, `width >= 200px` or `100px < width <= 200px`. */
function question(tokens: Token[]): string | null {
  const parts: Token[] = [];
  tokens.forEach((token, at) => {
    const before = tokens[at - 1];
    // < and = without a space between them are one sign
    if (token.type === 'delim' && token.value === '=' && before?.type === 'delim' && ['<', '>'].includes(before.value)) parts[parts.length - 1] = { ...before, value: `${before.value}=` };
    else if (token.type !== 'space') parts.push(token);
  });
  const sign = (at: number): string => (parts[at]?.type === 'delim' && /^([<>]=?|=)$/.test(parts[at]!.value) ? parts[at]!.value : '');
  const [first, second, third] = parts;
  const written = (...pieces: (string | null)[]): string | null => (pieces.includes(null) || pieces.includes('') ? null : `(${pieces.join('')})`);
  if (parts.length === 3 && second!.type === 'colon') return written(asked(first, PREFIXES), ':', size(third));
  if (parts.length === 3) return written(asked(first, ['']), sign(1), size(third)) ?? written(size(first), sign(1), asked(third, ['']));
  if (parts.length !== 5 || sign(1) === '=' || sign(1)[0] !== sign(3)[0]) return null;
  return written(size(first), sign(1), asked(third, ['']), sign(3), size(parts[4]));
}

/** What `@container` asks, written anew: only for a width or a height of the box something is in; null for a name, a style and anything else. */
export function containerCondition(prelude: Token[]): string | null {
  const parts = trim(prelude);
  const questions: string[] = [];
  const words: string[] = [];
  let at = 0;
  const skip = (): void => { while (parts[at]?.type === 'space') at += 1; };
  do {
    let word = '';
    if (parts[at]?.type === 'ident') {
      word = parts[at]!.value.toLowerCase();
      at += 1;
      skip();
    }
    const end = parts.findIndex((token, index) => index > at && token.type === ')');
    const own = parts[at]?.type === '(' && end > 0 ? question(parts.slice(at + 1, end)) : null;
    if (own === null) return null;
    words.push(word);
    questions.push(own);
    at = end + 1;
    skip();
  } while (at < parts.length);
  const [first, ...rest] = words;
  if (!(first === '' || (first === 'not' && rest.length === 0)) || !(rest.every((word) => word === 'and') || rest.every((word) => word === 'or'))) return null;
  return questions.map((own, index) => (words[index] === '' ? own : `${words[index]} ${own}`)).join(' ');
}
