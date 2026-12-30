import { PARTS_VERSION } from './parts';
import { NAMED_ASSETS, sanitizeCss, traceCss, type CssMessage, type CssTrace, type CssTyped, type CssUse } from './sanitize';
import { tokenize, type Token } from './tokens';

/** The lines of someone else's CSS that never work, and those that work only once it is allowed (1-based). */
export interface CssLines { never: Set<number>; notYet: Set<number> }

/** Whose CSS it is: all of the list is used of the house's, or once it was allowed; of someone else's only the narrow one. */
type List = 'wide' | 'narrow';

/** From this version on a block that is left out counts with every line in it; before, only the line it begins on. */
const WHOLE_BLOCKS_FROM = 2;

/** Of CSS of this version of own CSS; without one, of the first. */
export function cssLines(text: string, version = 1): CssLines {
  const without = (list: List): Set<number> => linesWithout(text, list, version, version >= WHOLE_BLOCKS_FROM);
  const never = without('wide');
  const notYet = new Set([...without('narrow')].filter((line) => !never.has(line)));
  return { never, notYet };
}

const nameOf = ({ text, lines }: CssTyped): string => `${lines[0]} ${text}`;
const nameOfUse = ({ around, typed }: CssUse): string => [...around, typed].map(nameOf).join('\n');

/**
 * The lines of CSS of the first version on which more works when it becomes one of the newest, in order (1-based). Held
 * against each other are what the two make of it, one part and one declaration at a time: of a line on which something
 * is left out in both, another part or declaration may still start to work.
 */
export function newLines(text: string, list: List = 'wide'): number[] {
  const [before, after] = [1, PARTS_VERSION].map((version) => traceCss(text, { list, keyframes: 'k', version, assets: NAMED_ASSETS })) as [CssTrace, CssTrace];
  const known = new Set(before.heads.map(nameOf));
  const working = new Set(before.uses.map(({ typed }) => nameOf(typed)));
  const used = new Set(before.uses.map(nameOfUse));
  return [...new Set(after.uses.filter((use) => !used.has(nameOfUse(use))).flatMap(({ around, typed }) => {
    const heads = around.filter((head) => !known.has(nameOf(head)));
    // what works already for another part is no new line for one the first version does not know: that part is
    return [...heads, ...(heads.length > 0 && working.has(nameOf(typed)) ? [] : [typed])].flatMap(({ lines }) => lines);
  }))].sort((a, b) => a - b);
}

/** The lines with something on them that is left out. */
function linesWithout(text: string, list: List, version: number, blocks: boolean): Set<number> {
  // a dropped !important leaves the rest of its line working, and a file that is not here can come
  const messages = sanitizeCss(text, { list, keyframes: 'k', version, assets: NAMED_ASSETS }).messages.filter((message) => message.kind !== 'important');
  return new Set([...messages.map((message) => message.line), ...(blocks ? inBlocksLeftOut(text, messages) : [])]);
}

const BETWEEN: readonly Token['type'][] = ['space', 'semicolon', '{', '}'];
/** A selector without its spaces and signs: a message names it another way than it was typed, and not all of a long one. */
const bare = (typed: string): string => typed.replace(/[^\w-]+/g, '');

/** The lines in the blocks nothing is read of: a message only says where such a block begins. */
function inBlocksLeftOut(text: string, messages: readonly CssMessage[]): number[] {
  const refused = new Map<number, string[]>();
  for (const { line, detail } of messages) {
    if (!/^[:@]/.test(detail)) continue;
    const own = detail[0] + bare(detail);
    const known = refused.get(line);
    if (known) known.push(own);
    else refused.set(line, [own]);
  }
  const isRefused = (line: number, name: string): boolean => refused.get(line)?.some((detail) => name.startsWith(detail)) === true;
  /** Whether nothing is read of the block this stands before: an at-rule that cannot be used, or not one selector that can. */
  const leftOut = (head: readonly Token[], inKeyframes: boolean): boolean => {
    const first = head.find((token) => token.type !== 'space');
    if (!first || inKeyframes) return false;
    if (first.type === 'at') return isRefused(first.line, `@${bare(first.value.toLowerCase())}`);
    const selectors: Token[][] = [[]];
    for (const token of head) {
      if (token.type === 'comma') selectors.push([]);
      else if (token.type !== 'space' || selectors.at(-1)!.length > 0) selectors.at(-1)!.push(token);
    }
    return selectors.every((own) => own[0]?.type !== 'colon' || isRefused(own[0].line, `:${bare(own.map((token) => token.value).join(''))}`));
  };
  const lines: number[] = [];
  const open: { out: boolean; keyframes: boolean }[] = [];
  let head: Token[] = [];
  for (const token of tokenize(text)) {
    const around = open.at(-1);
    if (around?.out && !BETWEEN.includes(token.type)) lines.push(token.line);
    if (token.type === '{') {
      open.push({ out: around?.out === true || leftOut(head, around?.keyframes === true), keyframes: head.some(({ type, value }) => type === 'at' && value.toLowerCase() === 'keyframes') });
      head = [];
    } else if (token.type === '}' || token.type === 'semicolon') {
      if (token.type === '}') open.pop();
      head = [];
    } else {
      head.push(token);
    }
  }
  return lines;
}
