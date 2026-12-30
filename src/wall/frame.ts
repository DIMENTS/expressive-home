import { textHash } from '../theme/css/text-hash';
import type { FrameSettings } from './settings';

// Which photos of an album a wall tablet shows, and until when. It follows from the clock alone and nothing of it is kept:
// two tablets with the same album change at the same moment to the same photo, and after a reload it goes on where it was.

export interface FramePhoto { file: string; upright: boolean }
/** What is shown at one time: one photo or two side by side, and the place of the first in the album, from 1. */
export interface Slide { photos: readonly string[]; place: number }

/** An album in its own order. Two after each other that both stand across the screen are shown together, where `pairs` allows it. */
export function slidesOf(photos: readonly FramePhoto[], screen: { upright: boolean; pairs: boolean }): Slide[] {
  const slides: Slide[] = [];
  const across = (photo: FramePhoto | undefined): boolean => photo !== undefined && photo.upright !== screen.upright;
  for (let at = 0; at < photos.length;) {
    const count = screen.pairs && across(photos[at]) && across(photos[at + 1]) ? 2 : 1;
    slides.push({ photos: photos.slice(at, at + count).map(({ file }) => file), place: at + 1 });
    at += count;
  }
  return slides;
}

/** The order of a round: all of them once, by a lot that follows from the seed and the round. Never the same one twice in a row. */
function shuffled(count: number, round: number, seed: string): number[] {
  const drawn = (of: number): number[] => Array.from({ length: count }, (_, at) => ({ at, lot: textHash(`${seed} ${of} ${at}`) }))
    .sort((a, b) => (a.lot < b.lot ? -1 : 1)).map(({ at }) => at);
  // two can only take turns
  if (count < 3) return drawn(0);
  const [first, second, ...rest] = drawn(round) as [number, number, ...number[]];
  // what the round before ended with does not start this one; the end of a round is never changed here
  return first === drawn(round - 1).at(-1) ? [second, first, ...rest] : [first, second, ...rest];
}

/**
 * What is shown at a moment, what comes after it and when that is; null with nothing to show, and no next with only one.
 * `every`: minutes, on the border of the clock. `skip`: so many further than the clock says.
 */
export function slideAt(now: number, slides: readonly Slide[], how: { every: number; order: FrameSettings['order']; seed: string; skip?: number }): { now: Slide; next: Slide | null; until: number } | null {
  const count = slides.length;
  const step = how.every * 60_000;
  const turn = Math.floor(now / step);
  const slide = (at: number): Slide | null => {
    const round = Math.floor(at / count);
    const place = at - round * count;
    return slides[how.order === 'order' ? place : shuffled(count, round, how.seed)[place]!] ?? null;
  };
  const shown = count > 0 ? slide(turn + (how.skip ?? 0)) : null;
  return shown && { now: shown, next: count > 1 ? slide(turn + (how.skip ?? 0) + 1) : null, until: (turn + 1) * step };
}
