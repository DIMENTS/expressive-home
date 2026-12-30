import { imageHead } from './image-head';
import { FILE_LIMITS } from './limits';
import { cleanSvg } from './svg-clean';
import type { FileKind, FileType, NewFile } from './types';
import { withoutHidden } from './without-hidden';
import { woff2Info } from './woff2-check';

// Whoever keeps files looks at each once more, whatever the page that made it says of it: the bytes themselves tell what
// they are. A page makes every photo and every drawing anew, so one that is not as such a page makes it is not taken.

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const isLight = (text: string): boolean => text.length <= FILE_LIMITS.light && text.length % 4 === 0 && BASE64.test(text);

/** One size of a photo without anything hidden in it; null when it is none, too wide or high, moves, or still lies on its side. */
function photo(bytes: Uint8Array, side: number) {
  const head = imageHead(bytes);
  if (!head || head.type === 'image/gif' || head.moves || head.turned || Math.max(head.width, head.height) > side) return null;
  const clean = withoutHidden(bytes);
  return clean && { type: head.type, bytes: clean, width: head.width, height: head.height };
}

/** A drawing is only taken as it comes out of cleaning, down to every byte. */
function isClean(bytes: Uint8Array): boolean {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  return cleanSvg(text) === text;
}

export type CheckedFile = { type: FileType; whole: Uint8Array; small?: Uint8Array; width?: number; height?: number; variable?: true };

/** What a file is and what of it is kept, or why it is not taken. A photo comes back without anything hidden in it. */
export function checkFile(file: Pick<NewFile, 'kind' | 'whole' | 'small' | 'light'>): CheckedFile | { no: 'kind' | 'too-big' } {
  const { kind, whole, small, light } = file;
  if (!(['photo', 'font', 'icon'] satisfies FileKind[]).includes(kind)) return { no: 'kind' };
  if (whole.length > FILE_LIMITS[kind] || (small && small.length > FILE_LIMITS.small)) return { no: 'too-big' };
  if (kind === 'photo') {
    const [large, little] = [photo(whole, FILE_LIMITS.photoSide), small && photo(small, FILE_LIMITS.smallSide)];
    if (!large || little === null || (light !== undefined && !isLight(light))) return { no: 'kind' };
    return { type: large.type, whole: large.bytes, ...(little ? { small: little.bytes } : {}), width: large.width, height: large.height };
  }
  if (small || light !== undefined) return { no: 'kind' };
  if (kind === 'icon') return isClean(whole) ? { type: 'image/svg+xml', whole } : { no: 'kind' };
  const font = woff2Info(whole);
  return font ? { type: 'font/woff2', whole, ...(font.variable ? { variable: true } : {}) } : { no: 'kind' };
}
