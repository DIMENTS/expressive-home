import { pixels } from '../pixels';
import { cutOff, isTurned } from './inside-measure';
import { hearConditions } from './own-conditions';

/** The smallest that letters of own CSS are made for a name, of those of the plain tile: own CSS cannot make them smaller itself either. */
const LEAST = 0.75;
/** How often half of what is between too large and small enough is tried: within a hundredth of the size. */
const TRIES = 5;
/** What makes a name need more room or have less: not its colour, nor what moves it to another place. */
const SIZED = /font|spacing|width|height|padding|margin/;

/** What own CSS lets change slowly of the size of its letters, and of the room for them, is as it will be at once; all else goes on. */
function settled(name: HTMLElement): HTMLElement {
  for (const own of name.getAnimations()) if (SIZED.test((own as Partial<CSSTransition>).transitionProperty ?? '')) own.cancel();
  return name;
}

/** The letters a text is written in. */
function lettersOf(text: HTMLElement): string {
  const { fontFamily, fontSize, fontWeight, fontStyle, letterSpacing, wordSpacing, textTransform } = getComputedStyle(text);
  return [fontFamily, fontSize, fontWeight, fontStyle, letterSpacing, wordSpacing, textTransform].join('|');
}

/**
 * Whether all of the name is to be there: where the plain tile has all of it, and where that has not enough with two lines
 * either, but own CSS chose the letters. On a single line such names would each get letters of another size.
 */
const wanted = (name: HTMLElement, plain: HTMLElement): boolean => !cutOff(plain) || (getComputedStyle(plain).whiteSpace !== 'nowrap' && lettersOf(name) !== lettersOf(plain));

/**
 * Own CSS can write a name in wider letters than the dashboard does: where not all of it is there then, they are as much
 * smaller as that takes (`smaller`). Where they would be too small to read, it has the letters of the dashboard, if all of
 * it is there in those (`safe`). A name that is too long for either stays as own CSS has it.
 */
export function fitName(name: HTMLElement, plain: HTMLElement): void {
  name.classList.remove('smaller', 'safe');
  if (!cutOff(settled(name)) || !wanted(name, plain)) return;
  const [own, usual] = [name, plain].map((text) => Number.parseFloat(getComputedStyle(text).fontSize)) as [number, number];
  const fits = (size: number): boolean => {
    name.style.setProperty('--_letters', pixels(size));
    return !cutOff(settled(name));
  };
  let [least, most] = [usual * LEAST, own];
  name.classList.add('smaller');
  if (least < most && fits(least)) {
    for (let at = 0; at < TRIES; at += 1) {
      const size = (least + most) / 2;
      if (fits(size)) least = size;
      else most = size;
    }
    // of a name that is turned less than a pixel too much is not seen, and there would be dots for it
    fits(isTurned(name) ? Math.max(usual * LEAST, least - least / name.clientWidth) : least);
    return;
  }
  name.classList.replace('smaller', 'safe');
  if (fits(usual)) return;
  name.classList.remove('safe');
  settled(name);
}

/** Keeps the name whole on a tile that own CSS draws: before every picture in which it can be another one, or have other letters or another width. */
export class NameFit {
  private box: HTMLElement | null = null;
  private around: Element | null = null;
  private sizes: ResizeObserver | null = null;
  private stopHearing: (() => void) | null = null;

  /** After every drawing: the tile that own CSS draws, or null when there is none to look at. `around` is what its width goes with. */
  follow(box: HTMLElement | null, around: Element | null = box): void {
    if (typeof ResizeObserver === 'undefined') return;
    if (around !== this.around) this.sizes?.disconnect();
    [this.box, this.around] = [box, around];
    if (!box) {
      this.stopHearing?.();
      this.stopHearing = null;
      return;
    }
    this.stopHearing ??= this.hear(box.ownerDocument.fonts);
    if (!around) return;
    // it tells of what it begins to watch once that is laid out and before it is seen
    this.sizes ??= new ResizeObserver(this.fit);
    this.sizes.unobserve(around);
    this.sizes.observe(around);
  }

  readonly fit = (): void => {
    const [name, plain] = ['.inside .name', '.keep .name'].map((which) => this.box?.querySelector<HTMLElement>(which));
    if (name && plain) fitName(name, plain);
  };

  /** The letters of the page can come in later, and own CSS can ask for others in another window. Returns how to stop. */
  private hear(fonts: FontFaceSet | undefined): () => void {
    const stop = hearConditions(this.fit);
    fonts?.addEventListener('loadingdone', this.fit);
    return () => {
      stop();
      fonts?.removeEventListener('loadingdone', this.fit);
    };
  }
}
