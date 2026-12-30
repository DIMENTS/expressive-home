import type { Place } from '../value-text/parse';
import { insideOf } from './block-rules';

// What the pieces of a text of tags are, for its colours and for what can be filled in. Unlike the reader it never gives up:
// somebody is still typing, so a mistake may only touch what it stands in.

/** `tag`: its begin with its name, and its end; `string`: what a property says, with its quotation marks; `value`: one in a text, with its braces. */
export type TintKind = 'tag' | 'prop' | 'string' | 'value' | 'comment' | 'css';
/** `kind` is null for what is only words, signs and spaces. */
export interface TintPiece { text: string; kind: TintKind | null }
/** A piece with its place in the text. */
export interface PlacedPiece extends Place { kind: TintKind | null }

/** A value or a choice with all that is in it, or two braces that show one. */
const VALUE = /\{\{|\{[^{}<]*(?:<(?!\/)[^{}<]*)*\}/y;
/** What a value of a property is between; a tablet makes both curly while somebody types. */
const STRING = /"[^"]*"|'[^']*'|[“”„][^"“”„]*["“”„]/y;
/** Behind such a value; a letter or another quotation mark there is of the next one, so this one misses its end. */
const NOT_BEHIND = /[\p{L}\p{N}_"“”„']/u;
/** What there is of a value that has no end, or no begin. */
const LOOSE = /["'“”„]?(?:[^\s<>/"'“”„]|\/(?!\s*>))*/y;

/** All of the text in pieces, one behind the other. */
export function piecesOf(text: string): PlacedPiece[] {
  const pieces: PlacedPiece[] = [];
  let at = 0;
  const put = (kind: TintKind | null, to: number): void => {
    if (to <= at) return;
    const last = pieces.at(-1);
    if (kind === null && last?.kind === null) last.to = to;
    else pieces.push({ from: at, to, kind });
    at = to;
  };
  /** Where what is asked for ends when it stands right here, and else here. */
  const past = (what: RegExp): number => {
    what.lastIndex = at;
    return at + (what.exec(text)?.[0].length ?? 0);
  };
  const stringEnd = (): number => {
    const end = past(STRING);
    return end > at && !NOT_BEHIND.test(text[end] ?? '') ? end : past(LOOSE);
  };

  /** Between the begin and the end of a text with values. */
  let inText = false;
  while (at < text.length) {
    if (text[at] !== '<') {
      const stop = past(inText ? /[^<{]+/y : /[^<]+/y);
      if (stop > at) { put(null, stop); continue; }
      const end = past(VALUE);
      put(end - at > 2 ? 'value' : null, Math.max(end, at + 1));
      continue;
    }
    if (text.startsWith('<!--', at)) {
      const end = text.indexOf('-->', at + 4);
      put('comment', end === -1 ? text.length : end + 3);
      continue;
    }
    const close = past(/<\/[A-Za-z][\w-]*(?:\s*>)?/y);
    if (close > at) { put('tag', close); inText = false; continue; }
    const name = past(/<[A-Za-z][\w-]*/y);
    if (name === at) { put(null, at + 1); continue; }

    const tag = text.slice(at + 1, name);
    put('tag', name);
    let end = '';
    while (at < text.length && text[at] !== '<') {
      put(null, past(/\s+/y));
      const last = past(/\/?\s*>/y);
      if (last > at) { end = text[at]!; put('tag', last); break; }
      const prop = past(/[A-Za-z][\w-]*/y);
      if (prop > at) {
        put('prop', prop);
        const is = past(/\s*=\s*/y);
        if (is > at) { put(null, is); put('string', stringEnd()); }
      } else if (at < text.length && text[at] !== '<') put(null, Math.max(past(/[^\s<>/]+/y), at + 1));
    }
    // what closes itself leaves everything as it was
    if (end !== '>') continue;
    const inside = insideOf(tag);
    inText = inside === 'text';
    if (inside !== 'css') continue;
    const css = /<\/css(?![\w-])/g;
    css.lastIndex = at;
    put('css', css.exec(text)?.index ?? text.length);
  }
  return pieces;
}

/** The pieces of every line of a text; one behind the other, with the ends of the lines between them, they are the text. */
export function tint(text: string): TintPiece[][] {
  const lines: TintPiece[][] = [[]];
  for (const { from, to, kind } of piecesOf(text)) {
    text.slice(from, to).split('\n').forEach((said, index) => {
      if (index > 0) lines.push([]);
      if (said !== '') lines.at(-1)!.push({ text: said, kind });
    });
  }
  return lines;
}
