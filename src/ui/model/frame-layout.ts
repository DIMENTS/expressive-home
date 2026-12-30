import type { Focus } from '../../layout/types';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { scaleIn, type Size } from './photo-math';

// Where the photos of a photo frame and the text in its corners stand, so that a text lies wholly on a photo or wholly
// beside it. Only then its letters need nothing behind them that a photo of that colour does not ask for by itself.

const { system } = rustigExpressive;
const units = (name: string): number => Number(system[name]);
/** How wide and high the screen is that a unit of the rest screen was made for, lying and upright, as the style sheet has it. */
const madeFor = (name: 'rest-unit' | 'rest-unit-portrait'): Size => {
  const [width, height] = [...system[name]!.matchAll(/\/ (\d+)/g)].map(([, size]) => Number(size)) as [number, number];
  return { width, height };
};
const [LYING, UPRIGHT] = [madeFor('rest-unit'), madeFor('rest-unit-portrait')];
/** So far everything on the rest screen moves to each side, in pixels. */
export const REST_STEP = Number.parseFloat(system['rest-shift']!);

const isUpright = ({ width, height }: Size): boolean => height >= width;
const isKnown = ({ width, height }: Size): boolean => width > 0 && height > 0;

/** How many pixels a unit of the rest screen is. */
export function restUnit(screen: Size): number {
  const { width, height } = isUpright(screen) ? UPRIGHT : LYING;
  return Math.min(screen.width / width, screen.height / height);
}

/** The half of the screen that one of two photos gets. */
const halfOf = (screen: Size): Size => (isUpright(screen) ? { width: screen.width, height: screen.height / 2 } : { width: screen.width / 2, height: screen.height });
/** How large a photo is that is seen whole in a place. */
const drawnIn = (photo: Size, place: Size): Size => {
  const scale = scaleIn(photo, place, 'contain');
  return { width: photo.width * scale, height: photo.height * scale };
};
/** The most that may be black between a side of the screen and one of two photos: then the text in the corner begins on it. */
const mostBeside = (pad: string, screen: Size): number => (units(pad) - units('frame-inside')) * restUnit(screen);

/** Where one of two photos stands in its half of the screen: in the middle, or as much to its own side as the text in the corners asks. */
export function focusBeside(photo: Size, screen: Size, last: boolean): Focus {
  if (!isKnown(photo)) return [50, 50];
  const [half, upright] = [halfOf(screen), isUpright(screen)];
  const drawn = drawnIn(photo, half);
  const free = upright ? half.height - drawn.height : half.width - drawn.width;
  const pad = upright ? (last ? 'rest-pad-bottom' : 'rest-pad-top') : 'rest-pad-x';
  const first = free > 0 ? Math.min(50, (mostBeside(pad, screen) / free) * 100) : 50;
  const place = last ? 100 - first : first;
  return upright ? [50, place] : [place, 50];
}

/**
 * How wide the text in a corner can be to stay beside a photo that is seen whole in the middle of the screen, or on the
 * outer one of two; null when these photos hold nothing in.
 */
export function roomForText(photos: readonly Size[], screen: Size): number | null {
  if (isUpright(screen) || photos.length === 0 || !photos.every(isKnown)) return null;
  const unit = restUnit(screen);
  const ends = photos.length > 1
    ? photos.map((photo) => {
      const { width } = drawnIn(photo, halfOf(screen));
      return Math.min((screen.width / 2 - width) / 2, mostBeside('rest-pad-x', screen)) + width;
    })
    : photos.map((photo) => (screen.width - drawnIn(photo, screen).width) / 2).filter((beside) => beside > 0);
  return ends.length > 0 ? Math.min(...ends) - (units('rest-pad-x') + units('frame-beside')) * unit - REST_STEP : null;
}

/** How long a shade takes to go out, in pixels: as long as the furthest of its letters asks, `far` from where it begins. */
export const fadeOf = (far: number, unit: number): number =>
  Math.min(units('frame-shade-fade-most') * unit, Math.max(units('frame-shade-fade-least') * unit, far * units('frame-shade-fade')));
