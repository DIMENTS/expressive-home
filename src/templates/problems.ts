import type { MessageKey, Translate } from '../i18n/index';
import { sayError } from '../value-text/errors';
import type { ParseError, Place } from '../value-text/parse';

/**
 * What can be wrong with a template. As it is written: up to `value`. On the device it is shown with: from `notOnDevice` on.
 * As it is drawn, which only a screen can tell: from `corner` on.
 */
export type ProblemCode =
  | 'noTemplate' | 'notClosed' | 'closedOnly' | 'badSign' | 'quote' | 'twice'
  | 'unknownBlock' | 'unknownProp' | 'badOption' | 'needs' | 'address'
  | 'nameEmpty' | 'nameLong' | 'kindEmpty' | 'kindUnknown' | 'kindNever'
  | 'noFace' | 'faceTwice' | 'tooManyFaces' | 'tooManyBlocks' | 'tooDeep' | 'tooManyControls' | 'tooManyCharts' | 'tooManyImages'
  | 'inside' | 'oneInside' | 'strayText'
  | 'slotName' | 'slotTwice' | 'tooManySlots' | 'slotLabel' | 'partName' | 'controlSlot' | 'tooBig' | 'css' | 'value'
  | 'notOnDevice' | 'notSettable' | 'guarded' | 'realState' | 'noHistory'
  | 'corner' | 'small' | 'outside' | 'over-control' | 'over-state' | 'manyShown.charts' | 'manyShown.images' | 'noFile';

/**
 * Something that is wrong, and where; lines and characters count from 1. With an error the tile is the plain one, a warning
 * is only said. `with`: what the sentence is about. `fix`: a piece of the text that makes it right: `fix` when nothing else
 * can have been meant, `replace` for the word it is most like. `value`: the text with values or the condition that cannot
 * be read, and why.
 */
export interface TemplateProblem {
  code: ProblemCode; level: 'error' | 'warning'; at: Place; line: number; column: number;
  with?: Readonly<Record<string, string | number>>; fix?: { at: Place; text: string; how: 'fix' | 'replace' };
  value?: { text: string; error: ParseError };
}

/** The line and the character a place begins at, as somebody counts them who reads the text. */
export function placeOf(text: string, at: Place): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let i = 0; i < at.from; i += 1) {
    const sign = text.charCodeAt(i);
    if (sign === 0x0a || (sign === 0x0d && text.charCodeAt(i + 1) !== 0x0a)) { line += 1; column = 1; }
    // a sign that takes two places in the text is one sign to see
    else if ((sign & 0xfc00) !== 0xdc00) column += 1;
  }
  return { line, column };
}

/** Something wrong at a place of a text; an error, unless `more` says otherwise. */
export const problemAt = (text: string, code: ProblemCode, at: Place, more: Partial<Omit<TemplateProblem, 'code' | 'at' | 'line' | 'column'>> = {}): TemplateProblem =>
  ({ code, level: 'error', at, ...placeOf(text, at), ...more });

/** The problems with another sentence when there is a word that somebody may have meant. */
const NEAR: ReadonlySet<ProblemCode> = new Set(['unknownBlock', 'unknownProp', 'badOption', 'notOnDevice']);
/** The problems of how it is drawn: they name a block as it is called, not as it is written. */
const DRAWN: ReadonlySet<ProblemCode> = new Set(['corner', 'small', 'outside', 'over-control', 'over-state']);

/** What is wrong, in a sentence. */
export function sayProblem({ code, with: about = {}, value }: TemplateProblem, t: Translate): string {
  if (value) return t('template.problem.value', { text: sayError(value.text, value.error, t).text });
  const said = Object.entries(about).map(([name, word]): [string, string] => [name,
    typeof word === 'number' ? new Intl.NumberFormat(t.locale).format(word)
      : name === 'size' ? t(`template.size.${word}` as MessageKey)
        : name === 'block' && DRAWN.has(code) ? t(`template.block.${word}` as MessageKey)
          : name === 'device' ? word.trim() || t('tile.unnamed') : word]);
  return t(`template.problem.${code}${NEAR.has(code) && about.near !== undefined ? 'Near' : ''}` as MessageKey, Object.fromEntries(said));
}
